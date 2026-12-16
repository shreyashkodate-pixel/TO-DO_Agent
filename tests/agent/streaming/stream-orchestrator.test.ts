import { readUIMessageStream } from "ai";
import { describe, expect, it, vi } from "vitest";
import { asOwnerId } from "@/domain/ids";
import { ERROR_CODES } from "@/infrastructure/errors";
import { AGENT_CAPABILITIES, type AgentCapability } from "@/agent/tools/types";
import { InMemoryAgentRunRepository } from "@/repositories/in-memory/in-memory-agent-run-repository";
import { InMemoryConversationRepository } from "@/repositories/in-memory/in-memory-conversation-repository";
import { InMemoryPendingActionRepository } from "@/repositories/in-memory/in-memory-pending-action-repository";
import { InMemoryStore, InMemoryUnitOfWork } from "@/repositories/in-memory/in-memory-store";
import { InMemoryTaskRepository } from "@/repositories/in-memory/in-memory-task-repository";
import { createConfirmationService } from "@/services/confirmation-service";
import { createConversationService } from "@/services/conversation-service";
import { createExecutionTraceService } from "@/services/execution-trace-service";
import { createServiceContext } from "@/services/service-context";
import { createTaskService } from "@/services/task-service";
import { createAgentRegistry } from "@/agent/agents/agent-registry";
import { createSpecialistRunner } from "@/agent/agents/specialist-runner";
import { createModelFactory } from "@/agent/models/model-factory";
import type { MockModelScenario } from "@/agent/models/types";
import { createMainOrchestrator } from "@/agent/orchestrator/main-orchestrator";
import type { AppUIMessage, AppUIMessageChunk } from "@/agent/orchestrator/stream-events";
import { createToolExecutionEngine } from "@/agent/tools/execution-engine";
import { createP0TaskTools } from "@/agent/tools/p0-task-tools";
import { createPermissionManager } from "@/agent/tools/permission-manager";
import { createToolRegistry } from "@/agent/tools/tool-registry";

const OWNER_A = asOwnerId("owner-a");

function makeHarness(
  scenarios: readonly MockModelScenario[],
  limitsOverrides?: { readonly runTimeoutMs?: number },
) {
  let tick = 0;
  const clock = {
    nowIso: () => new Date(Date.parse("2026-12-16T10:00:00.000Z") + tick++ * 1000).toISOString(),
  };
  const store = new InMemoryStore({ now: () => clock.nowIso() });
  const unitOfWork = new InMemoryUnitOfWork(store);
  const taskRepository = new InMemoryTaskRepository(store);
  const conversationRepository = new InMemoryConversationRepository(store);
  const pendingActionRepository = new InMemoryPendingActionRepository(store);
  const agentRunRepository = new InMemoryAgentRunRepository(store);

  const taskService = createTaskService({ taskRepository, unitOfWork, clock });
  const conversationService = createConversationService({
    conversationRepository,
    unitOfWork,
    clock,
  });
  const confirmationService = createConfirmationService({
    pendingActionRepository,
    taskRepository,
    conversationRepository,
    unitOfWork,
    clock,
  });
  const executionTraceService = createExecutionTraceService({
    agentRunRepository,
    unitOfWork,
    clock,
  });

  const modelFactory = createModelFactory({ scenarios });
  const agentRegistry = createAgentRegistry();
  const permissionManager = createPermissionManager();
  const toolRegistry = createToolRegistry(createP0TaskTools({ taskService, confirmationService }));
  const toolExecutionEngine = createToolExecutionEngine({
    registry: toolRegistry,
    permissionManager,
  });
  const specialistRunner = createSpecialistRunner({
    modelFactory,
    toolRegistry,
    permissionManager,
    toolExecutionEngine,
  });

  const orchestrator = createMainOrchestrator({
    modelFactory,
    agentRegistry,
    toolRegistry,
    permissionManager,
    toolExecutionEngine,
    specialistRunner,
    conversationHistoryPort: conversationService,
    executionTracePort: executionTraceService,
    clock,
    limits: limitsOverrides,
  });

  const trustedContext = {
    identity: { ownerId: OWNER_A, source: "synthetic_test" as const, isSynthetic: true },
    requestId: "req-stream-1",
    timezone: "UTC",
  };
  const serviceContext = createServiceContext(trustedContext);

  return {
    conversationService,
    executionTraceService,
    specialistRunner,
    agentRegistry,
    orchestrator,
    trustedContext,
    serviceContext,
  };
}

async function collectRawChunks(
  stream: ReadableStream<AppUIMessageChunk>,
): Promise<AppUIMessageChunk[]> {
  const chunks: AppUIMessageChunk[] = [];
  const reader = stream.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return chunks;
}

describe("agent/orchestrator 3-Layer Vercel AI SDK Streaming, Cancellation & Partial Persistence", () => {
  it("emits ordered 3-layer stream chunks with monotonic sequence and deduplicates reconnects", async () => {
    const scenario: MockModelScenario = {
      id: "create-and-summarize",
      steps: [
        {
          type: "tool-calls",
          calls: [
            { toolCallId: "tc-1", toolName: "createTask", input: { title: "Streamed Task" } },
          ],
        },
        { type: "text", chunks: ["Task ", "created ", "cleanly."] },
      ],
    };

    const {
      conversationService,
      executionTraceService,
      orchestrator,
      trustedContext,
      serviceContext,
    } = makeHarness([scenario]);
    const conv = await conversationService.createConversation(serviceContext, {
      title: "3-layer stream",
    });

    // Tee stream to inspect BOTH raw AppUIMessageChunk sequence AND readUIMessageStream hydration
    const { stream, outcome: outcomePromise } = orchestrator.stream({
      trustedContext,
      request: {
        conversationId: conv.id,
        message: "Create a task named Streamed Task",
        clientRequestId: "client-req-1",
      },
    });
    const [rawBranch, uiBranch] = stream.tee();

    const rawChunks = await collectRawChunks(rawBranch);
    const uiMessages: AppUIMessage[] = [];
    for await (const msg of readUIMessageStream<AppUIMessage>({ stream: uiBranch })) {
      uiMessages.push(msg);
    }
    const outcome = await outcomePromise;

    expect(outcome.status).toBe("COMPLETED");
    expect(outcome.finalText).toBe("Task created cleanly.");

    // Verify Layer 1 + Layer 2 + Layer 3 presence & zero duplicate text
    const textDeltas = rawChunks.filter((c) => c.type === "text-delta");
    expect(textDeltas.map((c) => c.delta).join("")).toBe("Task created cleanly.");

    const sequencedEvents = rawChunks.filter(
      (
        c,
      ): c is Extract<AppUIMessageChunk, { type: "data-agent-activity" | "data-tool-lifecycle" }> =>
        c.type === "data-agent-activity" || c.type === "data-tool-lifecycle",
    );
    expect(sequencedEvents.map((e) => e.data.eventType)).toEqual([
      "agent.started",
      "tool.started",
      "tool.completed",
      "agent.completed",
    ]);
    expect(sequencedEvents.map((e) => e.data.sequence)).toEqual([1, 2, 3, 4]);

    const finalUiMsg = uiMessages[uiMessages.length - 1];
    expect(finalUiMsg?.parts.some((p) => p.type === "text")).toBe(true);
    expect((await executionTraceService.getRunById(serviceContext, outcome.runId)).status).toBe(
      "COMPLETED",
    );

    // Reconnect with same clientRequestId deduplicates user/assistant messages in conversation
    await orchestrator.run({
      trustedContext,
      request: {
        conversationId: conv.id,
        message: "Create a task named Streamed Task",
        clientRequestId: "client-req-1",
      },
    });
    const persisted = await conversationService.listMessages(serviceContext, conv.id);
    expect(persisted.length).toBe(2);
  });

  it("handles AbortSignal mid-stream preserving partial output and handles partial-error & run timeout", async () => {
    const abortScenario: MockModelScenario = {
      id: "hang-on-task",
      match: (ctx) => ctx.latestUserText.includes("cancel me"),
      steps: [{ type: "wait-abort", chunksBeforeWait: ["Partial ", "answer..."], maxWaitMs: 5000 }],
    };
    const partialErrScenario: MockModelScenario = {
      id: "partial-err",
      match: (ctx) => ctx.latestUserText.includes("midstream crash"),
      steps: [
        {
          type: "partial-then-error",
          chunks: ["Half ", "done"],
          errorMessage: "Upstream stream dropped",
        },
      ],
    };

    const {
      conversationService,
      executionTraceService,
      orchestrator,
      trustedContext,
      serviceContext,
    } = makeHarness([abortScenario, partialErrScenario], { runTimeoutMs: 5000 });
    const conv = await conversationService.createConversation(serviceContext, {
      title: "Cancel & timeout",
    });

    // 1. Mid-stream AbortSignal preserves partial text and closes AgentRun as CANCELLED
    const ac = new AbortController();
    const { stream: cancelStream, outcome: cancelOutcomePromise } = orchestrator.stream({
      trustedContext,
      request: {
        conversationId: conv.id,
        message: "Create task and cancel me",
      },
      abortSignal: ac.signal,
    });
    const reader = cancelStream.getReader();
    let seenPartial = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (value.type === "text-delta") {
        seenPartial += value.delta;
        if (seenPartial.includes("Partial")) {
          ac.abort(new Error("Stop requested"));
        }
      }
    }
    reader.releaseLock();
    const cancelOutcome = await cancelOutcomePromise;
    expect(cancelOutcome.status).toBe("CANCELLED");
    expect(cancelOutcome.finalText).toContain("Partial");
    expect(
      (await executionTraceService.getRunById(serviceContext, cancelOutcome.runId)).status,
    ).toBe("CANCELLED");

    // 2. Partial error emits safe error chunk + persists partial output cleanly (status PARTIAL)
    const partialResult = await orchestrator.run({
      trustedContext,
      request: {
        conversationId: conv.id,
        message: "Create task with midstream crash",
      },
    });
    expect(partialResult.status).toBe("PARTIAL");
    expect(partialResult.finalText).toBe("Half done");
    expect(partialResult.errorCode).toBe(ERROR_CODES.MODEL_UNAVAILABLE);

    // 3. Orchestration timeout closes run cleanly as FAILED with MODEL_UNAVAILABLE
    const fastTimeoutHarness = makeHarness(
      [
        {
          id: "slow-hang",
          steps: [{ type: "wait-abort", chunksBeforeWait: [], maxWaitMs: 5000 }],
        },
      ],
      { runTimeoutMs: 60 },
    );
    const timeoutConv = await fastTimeoutHarness.conversationService.createConversation(
      fastTimeoutHarness.serviceContext,
      { title: "Timeout conv" },
    );
    const timeoutOutcome = await fastTimeoutHarness.orchestrator.run({
      trustedContext: fastTimeoutHarness.trustedContext,
      request: {
        conversationId: timeoutConv.id,
        message: "Create a very slow task",
      },
    });
    expect(timeoutOutcome.status).toBe("FAILED");
    expect(timeoutOutcome.errorCode).toBe(ERROR_CODES.MODEL_UNAVAILABLE);

    // 4. Pre-aborted AbortSignal before orchestrator.run starts resolves CANCELLED without invoking model
    const preAborted = new AbortController();
    preAborted.abort(new Error("Pre-cancelled"));
    const preAbortedOutcome = await orchestrator.run({
      trustedContext,
      request: { conversationId: conv.id, message: "Create a task" },
      abortSignal: preAborted.signal,
    });
    expect(preAbortedOutcome.status).toBe("CANCELLED");

    // 5. finishRun & persistTurnMessages fault isolation must NOT crash completed stream
    const h5 = makeHarness([{ id: "ok", steps: [{ type: "text", chunks: ["Resilient finish"] }] }]);
    const c5 = await h5.conversationService.createConversation(h5.serviceContext, {
      title: "Finish fault",
    });
    const finishSpy = vi
      .spyOn(h5.executionTraceService, "finishRun")
      .mockRejectedValueOnce(new Error("Trace finish DB outage"));
    const persistSpy = vi
      .spyOn(h5.conversationService, "persistTurnMessages")
      .mockRejectedValueOnce(new Error("Turn persist outage"));
    const resilientOutcome = await h5.orchestrator.run({
      trustedContext: h5.trustedContext,
      request: { conversationId: c5.id, message: "Create task" },
    });
    finishSpy.mockRestore();
    persistSpy.mockRestore();
    expect(resilientOutcome.status).toBe("COMPLETED");
    expect(resilientOutcome.finalText).toBe("Resilient finish");

    // 6. Direct SpecialistRunner standalone execution without writer + zero remainingStepBudget + pre-aborted
    const taskAgent = h5.agentRegistry.getById("task-agent")!;
    const allCaps = new Set<AgentCapability>(AGENT_CAPABILITIES);
    const directRes = await h5.specialistRunner.run({
      agent: taskAgent,
      goal: "Say hello directly",
      identity: h5.trustedContext.identity,
      ownerId: OWNER_A,
      conversationId: c5.id,
      requestId: "req-direct",
      runId: null,
      timezone: "UTC",
      nowIso: "2026-12-16T10:00:00.000Z",
      grantedPermissions: allCaps,
      historyMessages: [],
      remainingStepBudget: 2,
      startingStepIndex: 0,
    });
    expect(directRes.text.length).toBeGreaterThan(0);

    const exhaustedRes = await h5.specialistRunner.run({
      agent: taskAgent,
      goal: "Out of steps",
      identity: h5.trustedContext.identity,
      ownerId: OWNER_A,
      conversationId: c5.id,
      requestId: "req-exhausted",
      runId: null,
      timezone: "UTC",
      nowIso: "2026-12-16T10:00:00.000Z",
      grantedPermissions: allCaps,
      historyMessages: [],
      remainingStepBudget: 0,
      startingStepIndex: 0,
    });
    expect(exhaustedRes.partial).toBe(true);
    expect(exhaustedRes.error).not.toBeNull();

    const abortedRunnerRes = await h5.specialistRunner.run({
      agent: taskAgent,
      goal: "Pre-aborted",
      identity: h5.trustedContext.identity,
      ownerId: OWNER_A,
      conversationId: c5.id,
      requestId: "req-aborted-direct",
      runId: null,
      timezone: "UTC",
      nowIso: "2026-12-16T10:00:00.000Z",
      grantedPermissions: allCaps,
      historyMessages: [],
      remainingStepBudget: 2,
      startingStepIndex: 0,
      abortSignal: preAborted.signal,
    });
    expect(abortedRunnerRes.aborted).toBe(true);
  });
});
