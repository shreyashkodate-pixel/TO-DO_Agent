import { describe, expect, it } from "vitest";
import {
  createAgentRunEntity,
  createToolExecutionTraceEntity,
  DEFAULT_AGENT_MAX_STEPS,
  transitionAgentRun,
} from "@/domain/agent-run";
import {
  createConversationEntity,
  createConversationMessageEntity,
  DEFAULT_CONVERSATION_MAX_MESSAGES,
  DEFAULT_PARTS_SCHEMA_VERSION,
} from "@/domain/conversation";
import {
  asAgentRunId,
  asConversationId,
  asMessageId,
  asOwnerId,
  asToolExecutionId,
  DomainInvariantError,
} from "@/domain/ids";

const OWNER = asOwnerId("owner-1");
const CONV_ID = asConversationId("conv-1");
const NOW = "2026-12-16T10:00:00.000Z";

describe("domain/conversation & domain/agent-run (WP-1B)", () => {
  it("validates Conversation and structured MessagePart unions", () => {
    expect(DEFAULT_PARTS_SCHEMA_VERSION).toBe(1);
    expect(DEFAULT_CONVERSATION_MAX_MESSAGES).toBe(30);

    const conv = createConversationEntity({
      id: CONV_ID,
      ownerId: OWNER,
      title: "  Planning session  ",
      nowIso: NOW,
    });
    expect(conv.title).toBe("Planning session");

    const emptyTitleConv = createConversationEntity({
      id: CONV_ID,
      ownerId: OWNER,
      title: "   ",
      nowIso: NOW,
    });
    expect(emptyTitleConv.title).toBeNull();

    const argsInput = { taskId: "task-1", nested: { ok: true } };
    const msg = createConversationMessageEntity({
      id: asMessageId("msg-1"),
      conversationId: CONV_ID,
      ownerId: OWNER,
      role: "assistant",
      parts: [
        { type: "text", text: "Calling tool" },
        { type: "tool-call", toolCallId: "tc-1", toolName: "updateTask", args: argsInput },
        {
          type: "tool-result",
          toolCallId: "tc-1",
          toolName: "updateTask",
          ok: true,
          result: { id: "task-1" },
        },
        {
          type: "agent-event",
          eventType: "agent.completed",
          agentId: "task-agent",
          summary: "Done",
        },
      ],
      clientRequestId: "  req-1  ",
      nowIso: NOW,
    });

    argsInput.nested.ok = false;
    expect(msg.partsSchemaVersion).toBe(1);
    expect(msg.clientRequestId).toBe("req-1");
    const toolCallPart = msg.parts[1];
    expect(toolCallPart?.type).toBe("tool-call");
    if (toolCallPart?.type === "tool-call") {
      expect((toolCallPart.args as { nested: { ok: boolean } }).nested.ok).toBe(true);
    }

    expect(() =>
      createConversationMessageEntity({
        id: asMessageId("msg-empty"),
        conversationId: CONV_ID,
        ownerId: OWNER,
        role: "user",
        parts: [],
        nowIso: NOW,
      }),
    ).toThrow(DomainInvariantError);

    expect(() =>
      createConversationMessageEntity({
        id: asMessageId("msg-bad-ver"),
        conversationId: CONV_ID,
        ownerId: OWNER,
        role: "user",
        parts: [{ type: "text", text: "hi" }],
        partsSchemaVersion: 0,
        nowIso: NOW,
      }),
    ).toThrow(DomainInvariantError);

    expect(() =>
      createConversationEntity({
        id: CONV_ID,
        ownerId: OWNER,
        title: "x".repeat(201),
        nowIso: NOW,
      }),
    ).toThrow(DomainInvariantError);

    expect(() =>
      createConversationMessageEntity({
        id: asMessageId("msg-bad-role"),
        conversationId: CONV_ID,
        ownerId: OWNER,
        role: "unknown" as "user",
        parts: [{ type: "text", text: "hi" }],
        nowIso: NOW,
      }),
    ).toThrow(DomainInvariantError);

    expect(() =>
      createConversationMessageEntity({
        id: asMessageId("msg-bad-part"),
        conversationId: CONV_ID,
        ownerId: OWNER,
        role: "assistant",
        parts: [{ type: "tool-call", toolCallId: "", toolName: "t", args: {} }],
        nowIso: NOW,
      }),
    ).toThrow(DomainInvariantError);

    expect(() =>
      createConversationMessageEntity({
        id: asMessageId("msg-bad-res"),
        conversationId: CONV_ID,
        ownerId: OWNER,
        role: "tool",
        parts: [{ type: "tool-result", toolCallId: "", toolName: "t", ok: true, result: null }],
        nowIso: NOW,
      }),
    ).toThrow(DomainInvariantError);

    expect(() =>
      createConversationMessageEntity({
        id: asMessageId("msg-bad-evt"),
        conversationId: CONV_ID,
        ownerId: OWNER,
        role: "system",
        parts: [{ type: "agent-event", eventType: "", agentId: "a1" }],
        nowIso: NOW,
      }),
    ).toThrow(DomainInvariantError);

    expect(() =>
      createConversationMessageEntity({
        id: asMessageId("msg-bad-req"),
        conversationId: CONV_ID,
        ownerId: OWNER,
        role: "user",
        parts: [{ type: "text", text: "hi" }],
        clientRequestId: "   ",
        nowIso: NOW,
      }),
    ).toThrow(DomainInvariantError);

    const noSummaryEventMsg = createConversationMessageEntity({
      id: asMessageId("msg-evt"),
      conversationId: CONV_ID,
      ownerId: OWNER,
      role: "system",
      parts: [{ type: "agent-event", eventType: "agent.started", agentId: "orchestrator" }],
      nowIso: NOW,
    });
    expect(noSummaryEventMsg.parts[0]?.type).toBe("agent-event");
  });

  it("enforces AgentRun step bounds, terminal timestamps, and ToolExecutionTrace invariants", () => {
    expect(DEFAULT_AGENT_MAX_STEPS).toBe(8);

    const run = createAgentRunEntity({
      id: asAgentRunId("run-1"),
      ownerId: OWNER,
      conversationId: CONV_ID,
      requestId: "req-1",
      nowIso: NOW,
    });
    expect(run.status).toBe("RUNNING");
    expect(run.stepCount).toBe(0);
    expect(run.completedAt).toBeNull();

    expect(() =>
      transitionAgentRun(run, {
        status: "COMPLETED",
        stepCount: 9,
        completedAt: "2026-12-16T10:00:05Z",
      }),
    ).toThrow(DomainInvariantError);

    expect(() =>
      transitionAgentRun(run, {
        status: "FAILED",
        stepCount: 2,
        completedAt: null,
      }),
    ).toThrow(DomainInvariantError);

    expect(() =>
      transitionAgentRun(run, {
        status: "RUNNING",
        stepCount: 1,
        completedAt: "2026-12-16T10:00:05Z",
      }),
    ).toThrow(DomainInvariantError);

    const finished = transitionAgentRun(run, {
      status: "COMPLETED",
      stepCount: 8,
      completedAt: "2026-12-16T10:00:05Z",
      usageSummary: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
    });
    expect(finished.status).toBe("COMPLETED");
    expect(finished.stepCount).toBe(8);

    expect(() =>
      transitionAgentRun(finished, {
        status: "CANCELLED",
        completedAt: "2026-12-16T10:00:06Z",
      }),
    ).toThrow(DomainInvariantError);

    const trace = createToolExecutionTraceEntity({
      id: asToolExecutionId("exec-1"),
      runId: run.id,
      ownerId: OWNER,
      agentId: "task-agent",
      agentVersion: "1.0.0",
      toolId: "createTask",
      toolVersion: "1.0.0",
      stepIndex: 1,
      status: "COMPLETED",
      redactedArgsSummary: { title: "Buy milk" },
      resultSummary: { ok: true },
      durationMs: 12,
      nowIso: NOW,
    });
    expect(trace.stepIndex).toBe(1);

    expect(() =>
      createToolExecutionTraceEntity({
        id: asToolExecutionId("exec-bad"),
        runId: run.id,
        ownerId: OWNER,
        agentId: "task-agent",
        agentVersion: "1.0.0",
        toolId: "createTask",
        toolVersion: "1.0.0",
        stepIndex: 9,
        status: "STARTED",
        redactedArgsSummary: {},
        nowIso: NOW,
      }),
    ).toThrow(DomainInvariantError);
  });
});
