import { afterEach, describe, expect, it } from "vitest";
import type { MockModelScenario } from "@/agent/models/types";
import { POST as postChat } from "@/app/api/chat/route";
import { POST as confirmAction } from "@/app/api/confirmations/[confirmationId]/confirm/route";
import { GET as getConversation } from "@/app/api/conversations/[conversationId]/route";
import { GET as listTasks, POST as createTask } from "@/app/api/tasks/route";
import { CONVERSATION_ID_HEADER } from "@/app/api/_lib/route-handler";
import { createApiRuntime, resetApiRuntime, setTestApiRuntime } from "@/app/api/_lib/runtime";
import { parseEnv } from "@/infrastructure/env";
import { ERROR_CODES } from "@/infrastructure/errors";
import { createTestIdentityResolver } from "@/infrastructure/identity-resolver";

function makeStreamingHarness(options: { scenarios: MockModelScenario[]; runTimeoutMs?: number }) {
  const env = parseEnv({
    NODE_ENV: "test",
    IDENTITY_MODE: "synthetic",
    ENABLE_SYNTHETIC_IDENTITY: "true",
    AI_MODE: "mock",
  });

  let activeOwner: string | undefined = "owner-a";
  const runtime = createApiRuntime({
    env,
    clock: { nowIso: () => "2026-12-16T10:00:00.000Z" },
    identityResolver: {
      async resolve() {
        return createTestIdentityResolver({ env, testOverrideOwnerId: activeOwner }).resolve();
      },
    },
    orchestratorOverrides: {
      mockScenarios: options.scenarios,
      limits:
        options.runTimeoutMs !== undefined ? { runTimeoutMs: options.runTimeoutMs } : undefined,
    },
  });
  setTestApiRuntime(runtime);

  return {
    runtime,
    asOwner(owner: string | undefined) {
      activeOwner = owner;
    },
  };
}

interface ParsedSseChunk {
  type: string;
  delta?: string;
  errorText?: string;
  data?: { sequence?: number; eventType?: string };
  messageMetadata?: { conversationId?: string; runId?: string; requestId?: string };
  output?: { ok?: boolean; data?: { status?: string; confirmationId?: string } };
}

async function parseSseChunks(response: Response): Promise<ParsedSseChunk[]> {
  const rawText = await response.text();
  return rawText
    .split("\n")
    .filter((line) => line.startsWith("data: ") && line !== "data: [DONE]")
    .map((line) => JSON.parse(line.slice(6)) as ParsedSseChunk);
}

describe("API POST /api/chat SSE streaming, auto-conversation (OD-017-02), cancellation & safety", () => {
  afterEach(() => {
    resetApiRuntime();
  });

  it("auto-creates conversation on null/omitted conversationId, streams 3-layer ordered UI chunks, reflects mutations in Traditional tasks, and deduplicates clientRequestId", async () => {
    const scenarios: MockModelScenario[] = [
      {
        id: "create-task-scenario",
        match: (ctx) => ctx.latestUserText.includes("Create streamed task"),
        steps: [
          {
            type: "tool-calls",
            calls: [
              {
                toolCallId: "tc-create-1",
                toolName: "createTask",
                input: { title: "Streamed via Chat", priority: "HIGH" },
              },
            ],
          },
          { type: "text", chunks: ["Created your ", "HIGH priority task."] },
        ],
      },
    ];

    makeStreamingHarness({ scenarios });

    const seededTaskRes = await createTask(
      new Request("http://localhost/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "To delete via chat" }),
      }),
    );
    const seededTaskId = ((await seededTaskRes.json()) as { data: { id: string } }).data.id;

    scenarios.push({
      id: "delete-task-scenario",
      match: (ctx) => ctx.latestUserText.includes("Delete task"),
      steps: [
        {
          type: "tool-calls",
          calls: [
            {
              toolCallId: "tc-del-1",
              toolName: "deleteTask",
              input: { taskId: seededTaskId, reason: "User cleanup" },
            },
          ],
        },
        { type: "text", chunks: ["Please confirm deletion."] },
      ],
    });

    // 1. Call POST /api/chat with conversationId: null -> auto-creates owner-scoped conversation (OD-017-02)
    const chatRes = await postChat(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          conversationId: null,
          message: "Create streamed task",
          clientRequestId: "chat-dedup-1",
        }),
      }),
    );

    expect(chatRes.status).toBe(200);
    expect(chatRes.headers.get("content-type")).toContain("text/event-stream");
    expect(chatRes.headers.get("x-vercel-ai-ui-message-stream")).toBe("v1");
    const autoConvId = chatRes.headers.get(CONVERSATION_ID_HEADER);
    expect(autoConvId).toBeTruthy();

    const ssePayloads = await parseSseChunks(chatRes);
    const lifecycleEvents = ssePayloads.filter(
      (chunk) => chunk.type === "data-agent-activity" || chunk.type === "data-tool-lifecycle",
    );
    expect(lifecycleEvents.map((e) => e.data?.eventType)).toEqual([
      "agent.started",
      "tool.started",
      "tool.completed",
      "agent.completed",
    ]);
    expect(lifecycleEvents.map((e) => e.data?.sequence)).toEqual([1, 2, 3, 4]);

    const startChunk = ssePayloads.find((c) => c.type === "start");
    const finishChunk = ssePayloads.find((c) => c.type === "finish");
    expect(startChunk?.messageMetadata?.conversationId).toBe(autoConvId);
    expect(finishChunk?.messageMetadata?.conversationId).toBe(autoConvId);
    expect(
      ssePayloads
        .filter((c) => c.type === "text-delta")
        .map((c) => c.delta)
        .join(""),
    ).toBe("Created your HIGH priority task.");

    // Traditional GET /api/tasks sees the agent-created task (FR-TRAD-004)
    const tasksRes = await listTasks(new Request("http://localhost/api/tasks"));
    const tasksBody = (await tasksRes.json()) as {
      data: Array<{ id: string; title: string }>;
    };
    expect(tasksBody.data.some((t) => t.title === "Streamed via Chat")).toBe(true);

    // 2. Reconnect with same clientRequestId reuses conversation without duplicating persisted turns
    const dupRes = await postChat(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          conversationId: autoConvId,
          message: "Create streamed task",
          clientRequestId: "chat-dedup-1",
        }),
      }),
    );
    await dupRes.text();

    const convAfterDup = await getConversation(
      new Request(`http://localhost/api/conversations/${autoConvId}`),
      { params: Promise.resolve({ conversationId: autoConvId! }) },
    );
    const convDupBody = (await convAfterDup.json()) as { data: { messages: unknown[] } };
    expect(convDupBody.data.messages.length).toBe(2);

    // 3. Agent deleteTask creates pending confirmation, never deletes directly; HTTP /confirm completes soft delete
    const delChatRes = await postChat(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          message: `Delete task ${seededTaskId}`,
        }),
      }),
    );
    const delChunks = await parseSseChunks(delChatRes);
    const toolOutChunk = delChunks.find((c) => c.type === "tool-output-available");
    expect(toolOutChunk?.output?.data?.status).toBe("confirmation_required");

    const beforeConfirm = await listTasks(new Request("http://localhost/api/tasks"));
    expect(
      ((await beforeConfirm.json()) as { data: Array<{ id: string }> }).data.some(
        (t) => t.id === seededTaskId,
      ),
    ).toBe(true);

    const confirmationId = toolOutChunk?.output?.data?.confirmationId;
    expect(confirmationId).toBeTruthy();

    const confRes = await confirmAction(
      new Request(`http://localhost/api/confirmations/${confirmationId}/confirm`, {
        method: "POST",
      }),
      { params: Promise.resolve({ confirmationId: confirmationId! }) },
    );
    expect(confRes.status).toBe(200);

    const afterConfirm = await listTasks(new Request("http://localhost/api/tasks"));
    expect(
      ((await afterConfirm.json()) as { data: Array<{ id: string }> }).data.some(
        (t) => t.id === seededTaskId,
      ),
    ).toBe(false);
  });

  it("enforces pre-stream JSON 400/401/404 checks, client AbortSignal partial preservation, and timeout/error safety", async () => {
    const h = makeStreamingHarness({
      scenarios: [
        {
          id: "slow-abort",
          match: (ctx) => ctx.latestUserText.includes("abort me"),
          steps: [{ type: "wait-abort", chunksBeforeWait: ["Partial ", "text"], maxWaitMs: 5000 }],
        },
        {
          id: "hang-timeout",
          match: (ctx) => ctx.latestUserText.includes("time out now"),
          steps: [{ type: "wait-abort", chunksBeforeWait: [], maxWaitMs: 5000 }],
        },
        {
          id: "model-err",
          match: (ctx) => ctx.latestUserText.includes("trigger error"),
          steps: [{ type: "error", code: "MODEL_UNAVAILABLE", message: "Mock model failed" }],
        },
      ],
      runTimeoutMs: 80,
    });

    // 1. Pre-stream invalid JSON & forged userId/ownerId return 400 JSON before SSE opens
    const forgedChat = await postChat(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: "Hi", userId: "owner-b" }),
      }),
    );
    expect(forgedChat.status).toBe(400);
    expect(forgedChat.headers.get("content-type")).toContain("application/json");
    expect(((await forgedChat.json()) as { error: { code: string } }).error.code).toBe(
      ERROR_CODES.VALIDATION_ERROR,
    );

    // 2. Pre-stream missing identity returns 401 JSON before SSE opens
    h.asOwner(undefined);
    const unauthChat = await postChat(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: "Hi" }),
      }),
    );
    expect(unauthChat.status).toBe(401);
    expect(((await unauthChat.json()) as { error: { code: string } }).error.code).toBe(
      ERROR_CODES.UNAUTHORIZED,
    );

    // 3. Owner A creates conversation; Owner B gets pre-stream 404 JSON BEFORE any SSE stream opens
    h.asOwner("owner-a");
    const convA = await postChat(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: "Hello" }),
      }),
    );
    const convAId = convA.headers.get(CONVERSATION_ID_HEADER)!;
    await convA.text();

    h.asOwner("owner-b");
    const foreignChat = await postChat(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ conversationId: convAId, message: "Sneaky read" }),
      }),
    );
    expect(foreignChat.status).toBe(404);
    expect(foreignChat.headers.get("content-type")).toContain("application/json");
    expect(((await foreignChat.json()) as { error: { code: string } }).error.code).toBe(
      ERROR_CODES.NOT_FOUND,
    );

    // 4. Client AbortSignal preserves partial text cleanly
    h.asOwner("owner-a");
    const ac = new AbortController();
    const cancelRes = await postChat(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ conversationId: convAId, message: "Create task and abort me" }),
        signal: ac.signal,
      }),
    );
    expect(cancelRes.status).toBe(200);
    const reader = cancelRes.body!.getReader();
    const decoder = new TextDecoder();
    let seen = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      seen += decoder.decode(value, { stream: true });
      if (seen.includes("Partial ")) {
        ac.abort(new Error("Client disconnected"));
      }
    }
    reader.releaseLock();

    const afterAbort = await getConversation(
      new Request(`http://localhost/api/conversations/${convAId}`),
      { params: Promise.resolve({ conversationId: convAId }) },
    );
    const abortMsgs = (
      (await afterAbort.json()) as {
        data: { messages: Array<{ parts: Array<{ type: string; text?: string }> }> };
      }
    ).data.messages;
    expect(
      abortMsgs.some((m) => m.parts.some((p) => p.type === "text" && p.text?.includes("Partial"))),
    ).toBe(true);

    // 5. Upstream model error emits safe SSE error chunk cleanly without uncaught exceptions
    const errRes = await postChat(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ conversationId: convAId, message: "Create task trigger error" }),
      }),
    );
    expect(errRes.status).toBe(200);
    const errChunks = await parseSseChunks(errRes);
    expect(errChunks.some((c) => c.type === "error")).toBe(true);

    // 6. Orchestrator timeout emits safe timeout error cleanly
    const timeoutRes = await postChat(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ conversationId: convAId, message: "Create task time out now" }),
      }),
    );
    expect(timeoutRes.status).toBe(200);
    const timeoutChunks = await parseSseChunks(timeoutRes);
    expect(
      timeoutChunks.some((c) => c.type === "error" && c.errorText?.includes("timed out")),
    ).toBe(true);
  });
});
