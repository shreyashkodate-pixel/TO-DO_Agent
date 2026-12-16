import { describe, expect, it } from "vitest";
import { asAgentRunId, asOwnerId } from "@/domain/ids";
import { NotFoundError, ValidationError } from "@/infrastructure/errors";
import { InMemoryAgentRunRepository } from "@/repositories/in-memory/in-memory-agent-run-repository";
import { InMemoryConversationRepository } from "@/repositories/in-memory/in-memory-conversation-repository";
import { InMemoryStore } from "@/repositories/in-memory/in-memory-store";

const OWNER_A = asOwnerId("owner-a");
const OWNER_B = asOwnerId("owner-b");

describe("repositories/in-memory/InMemoryAgentRunRepository (WP-1B)", () => {
  it("tracks AgentRun lifecycle and ToolExecutionTrace records with strict owner isolation", async () => {
    const store = new InMemoryStore({ now: () => "2026-12-16T10:00:00.000Z" });
    const convRepo = new InMemoryConversationRepository(store);
    const runRepo = new InMemoryAgentRunRepository(store);

    const convA = await convRepo.createConversation(OWNER_A, { title: "Run conv" });

    await expect(
      runRepo.createRun(OWNER_B, { conversationId: convA.id, requestId: "req-hijack" }),
    ).rejects.toBeInstanceOf(NotFoundError);

    const run = await runRepo.createRun(OWNER_A, {
      conversationId: convA.id,
      requestId: "req-1",
    });
    expect(run.status).toBe("RUNNING");
    expect(await runRepo.findRunById(OWNER_B, run.id)).toBeNull();
    expect(
      await runRepo.updateRun(OWNER_B, run.id, {
        status: "CANCELLED",
        completedAt: "2026-12-16T10:00:05.000Z",
      }),
    ).toBeNull();

    await expect(
      runRepo.recordToolExecution(OWNER_B, {
        runId: run.id,
        agentId: "task-agent",
        agentVersion: "1.0.0",
        toolId: "createTask",
        toolVersion: "1.0.0",
        stepIndex: 1,
        status: "STARTED",
        redactedArgsSummary: {},
      }),
    ).rejects.toBeInstanceOf(NotFoundError);

    await runRepo.recordToolExecution(OWNER_A, {
      runId: run.id,
      agentId: "task-agent",
      agentVersion: "1.0.0",
      toolId: "listTasks",
      toolVersion: "1.0.0",
      stepIndex: 2,
      status: "COMPLETED",
      redactedArgsSummary: { view: "today" },
      resultSummary: { count: 2 },
      durationMs: 15,
      nowIso: "2026-12-16T10:00:02.000Z",
    });
    await runRepo.recordToolExecution(OWNER_A, {
      runId: run.id,
      agentId: "task-agent",
      agentVersion: "1.0.0",
      toolId: "createTask",
      toolVersion: "1.0.0",
      stepIndex: 1,
      status: "COMPLETED",
      redactedArgsSummary: { title: "Draft" },
      resultSummary: { ok: true },
      durationMs: 10,
      nowIso: "2026-12-16T10:00:01.000Z",
    });

    const traces = await runRepo.listToolExecutionsByRun(OWNER_A, run.id);
    expect(traces.map((t) => t.stepIndex)).toEqual([1, 2]);
    expect(await runRepo.listToolExecutionsByRun(OWNER_B, run.id)).toEqual([]);
    expect(await runRepo.listToolExecutionsByRun(OWNER_A, asAgentRunId("missing"))).toEqual([]);

    await expect(
      runRepo.updateRun(OWNER_A, run.id, {
        status: "COMPLETED",
        stepCount: 9,
        completedAt: "2026-12-16T10:00:05.000Z",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const completed = await runRepo.updateRun(OWNER_A, run.id, {
      status: "COMPLETED",
      stepCount: 2,
      completedAt: "2026-12-16T10:00:05.000Z",
      usageSummary: { totalTokens: 42 },
    });
    expect(completed?.status).toBe("COMPLETED");
    expect(completed?.completedAt).toBe("2026-12-16T10:00:05.000Z");
  });
});
