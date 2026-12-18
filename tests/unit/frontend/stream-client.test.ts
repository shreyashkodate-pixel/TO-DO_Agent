// @vitest-environment jsdom
import { createUIMessageStream, createUIMessageStreamResponse } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { streamChatTurn } from "@/lib/frontend/chat/stream-client";

describe("Phase 3C direct AI SDK 7.1.5 SSE stream client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parses 3-layer SSE events (text, agent-activity, tool-lifecycle, confirmation) and captures x-conversation-id", async () => {
    const stream = createUIMessageStream({
      execute: ({ writer }) => {
        writer.write({ type: "start" });
        writer.write({
          type: "data-agent-activity",
          data: {
            schemaVersion: 1,
            eventType: "agent.started",
            runId: "run-1",
            sequence: 1,
            timestamp: "2026-12-17T08:00:00.000Z",
            agentId: "task-agent",
            agentVersion: "1.0.0",
            stepIndex: 0,
            summary: "Planning task deletion",
          },
        });
        writer.write({
          type: "data-tool-lifecycle",
          data: {
            schemaVersion: 1,
            eventType: "tool.completed",
            runId: "run-1",
            sequence: 2,
            timestamp: "2026-12-17T08:00:01.000Z",
            agentId: "task-agent",
            toolId: "deleteTask",
            toolVersion: 1,
            stepIndex: 0,
            ok: true,
            durationMs: 4,
            summary: "Prepared single-use confirmation",
          },
        });
        writer.write({
          type: "tool-input-available",
          toolCallId: "tc-1",
          toolName: "deleteTask",
          input: { taskId: "t-1" },
        });
        writer.write({
          type: "tool-output-available",
          toolCallId: "tc-1",
          output: {
            ok: true,
            data: {
              status: "confirmation_required",
              confirmationId: "conf-1",
              action: {
                id: "conf-1",
                ownerId: "user-1",
                conversationId: "conv-created-1",
                actionType: "TASK_DELETE",
                resourceType: "task",
                resourceId: "t-1",
                summary: "Move task to Trash",
                payload: {},
                status: "PENDING",
                createdAt: "2026-12-17T08:00:00.000Z",
                expiresAt: "2026-12-17T08:10:00.000Z",
                resolvedAt: null,
              },
            },
          },
        });
        writer.write({ type: "text-start", id: "txt-1" });
        writer.write({ type: "text-delta", id: "txt-1", delta: "Please confirm deletion " });
        writer.write({ type: "text-delta", id: "txt-1", delta: "using the card below." });
        writer.write({ type: "text-end", id: "txt-1" });
        writer.write({ type: "finish" });
      },
    });

    const sseResponse = createUIMessageStreamResponse({
      stream,
      status: 200,
      headers: { "x-conversation-id": "conv-created-1" },
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValue(sseResponse);
    const receivedCid = vi.fn();

    const finalSnap = await streamChatTurn({
      conversationId: null,
      message: "Delete task t-1",
      onConversationId: receivedCid,
    });

    expect(receivedCid).toHaveBeenCalledWith("conv-created-1");
    expect(finalSnap.conversationId).toBe("conv-created-1");
    expect(finalSnap.text).toBe("Please confirm deletion using the card below.");
    expect(finalSnap.activities).toHaveLength(1);
    expect(finalSnap.tools).toHaveLength(1);
    expect(finalSnap.confirmations).toHaveLength(1);
    expect(finalSnap.confirmations[0]?.actionType).toBe("TASK_DELETE");
    expect(finalSnap.phase).toBe("awaiting_confirmation");
  });

  it("normalizes HTTP error responses cleanly without crashing", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: "VALIDATION_ERROR", message: "Message must not be empty" },
        }),
        { status: 400, headers: { "content-type": "application/json" } },
      ),
    );

    const finalSnap = await streamChatTurn({
      conversationId: "conv-1",
      message: "bad",
    });

    expect(finalSnap.phase).toBe("failed");
    expect(finalSnap.error?.statusCode).toBe(400);
    expect(finalSnap.error?.message).toBe("Message must not be empty");
  });
});
