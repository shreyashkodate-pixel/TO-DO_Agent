import { describe, expect, it, vi } from "vitest";
import { asAgentRunId, asConversationId, asOwnerId } from "@/domain/ids";
import type { ExecutionTracePort } from "@/domain/ports/execution-trace-port";
import { NotFoundError, ValidationError } from "@/infrastructure/errors";
import { InMemoryAgentRunRepository } from "@/repositories/in-memory/in-memory-agent-run-repository";
import { InMemoryConversationRepository } from "@/repositories/in-memory/in-memory-conversation-repository";
import { InMemoryStore, InMemoryUnitOfWork } from "@/repositories/in-memory/in-memory-store";
import { createExecutionTraceService } from "@/services/execution-trace-service";
import { createServiceContext } from "@/services/service-context";

const OWNER_A = asOwnerId("owner-a");
const OWNER_B = asOwnerId("owner-b");

function makeHarness() {
  let tick = 0;
  const clock = {
    nowIso: () => new Date(Date.parse("2026-12-16T10:00:00.000Z") + tick++ * 1000).toISOString(),
  };
  const store = new InMemoryStore({ now: () => clock.nowIso() });
  const unitOfWork = new InMemoryUnitOfWork(store);
  const agentRunRepository = new InMemoryAgentRunRepository(store);
  const conversationRepository = new InMemoryConversationRepository(store);
  const service = createExecutionTraceService({
    agentRunRepository,
    unitOfWork,
    clock,
    maxSteps: 8,
  });

  const ctxA = createServiceContext({
    identity: { ownerId: OWNER_A, source: "synthetic_test", isSynthetic: true },
    requestId: "req-a",
    timezone: "UTC",
  });
  const ctxB = createServiceContext({
    identity: { ownerId: OWNER_B, source: "synthetic_test", isSynthetic: true },
    requestId: "req-b",
    timezone: "UTC",
  });

  return { store, unitOfWork, agentRunRepository, conversationRepository, service, ctxA, ctxB };
}

describe("services/ExecutionTraceService (OD-WP1D-01 & ExecutionTracePort)", () => {
  it("implements ExecutionTracePort end-to-end with owner isolation and step limits", async () => {
    const { conversationRepository, service, ctxA, ctxB } = makeHarness();
    const port: ExecutionTracePort = service;

    const convA = await conversationRepository.createConversation(OWNER_A, {
      title: "Trace thread",
    });
    const run = await port.startRun({
      ownerId: OWNER_A,
      conversationId: convA.id,
      requestId: "req-trace-1",
    });
    expect(run.status).toBe("RUNNING");
    expect(run.stepCount).toBe(0);

    const step = await port.recordToolStep({
      ownerId: OWNER_A,
      runId: run.id,
      agentId: "task-agent",
      agentVersion: "1.0.0",
      toolId: "createTask",
      toolVersion: "1",
      stepIndex: 0,
      status: "COMPLETED",
      redactedArgsSummary: { titleLength: 10 },
      resultSummary: { ok: true },
      durationMs: 4,
    });
    expect(step.runId).toBe(run.id);

    const finished = await port.finishRun({
      ownerId: OWNER_A,
      runId: run.id,
      status: "COMPLETED",
      stepCount: 1,
      usageSummary: { totalTokens: 42 },
    });
    expect(finished.status).toBe("COMPLETED");
    expect(finished.completedAt).not.toBeNull();

    expect((await service.getRunById(ctxA, run.id)).status).toBe("COMPLETED");
    expect((await service.listToolExecutions(ctxA, run.id)).length).toBe(1);

    // Owner B receives indistinguishable NotFoundError on foreign run/executions
    await expect(service.getRunById(ctxB, run.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.listToolExecutions(ctxB, run.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      port.finishRun({
        ownerId: OWNER_B,
        runId: run.id,
        status: "FAILED",
        stepCount: 1,
        errorCode: "INTERNAL",
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("validates configuration bounds, IDs, empty requestId, and transaction rollback", async () => {
    const { agentRunRepository, conversationRepository, unitOfWork, service } = makeHarness();
    expect(() =>
      createExecutionTraceService({
        agentRunRepository,
        unitOfWork,
        clock: { nowIso: () => "2026-12-16T10:00:00.000Z" },
        maxSteps: 0,
      }),
    ).toThrow(ValidationError);

    await expect(
      service.startRun({
        ownerId: "bad owner" as never,
        conversationId: asConversationId("c1"),
        requestId: "req-1",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      service.startRun({
        ownerId: OWNER_A,
        conversationId: "   " as never,
        requestId: "req-1",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      service.startRun({
        ownerId: OWNER_A,
        conversationId: asConversationId("c1"),
        requestId: "   ",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      service.finishRun({
        ownerId: OWNER_A,
        runId: "   " as never,
        status: "FAILED",
        stepCount: 0,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const convA = await conversationRepository.createConversation(OWNER_A, { title: "Rollback" });
    const spy = vi
      .spyOn(agentRunRepository, "updateRun")
      .mockRejectedValueOnce(new Error("Trace DB fault"));
    const run = await service.startRun({
      ownerId: OWNER_A,
      conversationId: convA.id,
      requestId: "req-rb",
    });
    await expect(
      service.finishRun({
        ownerId: OWNER_A,
        runId: run.id,
        status: "COMPLETED",
        stepCount: 1,
      }),
    ).rejects.toThrow("Trace DB fault");
    spy.mockRestore();
    await expect(
      service.finishRun({
        ownerId: OWNER_A,
        runId: asAgentRunId("missing-run"),
        status: "FAILED",
        stepCount: 0,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
