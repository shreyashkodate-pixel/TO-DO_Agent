import { describe, expect, it } from "vitest";
import { createAgentRegistry } from "@/agent/agents/agent-registry";
import { createSpecialistRunner } from "@/agent/agents/specialist-runner";
import { createModelFactory } from "@/agent/models/model-factory";
import type { MockModelScenario } from "@/agent/models/types";
import { defaultClassifyIntent } from "@/agent/orchestrator/intent-router";
import { createMainOrchestrator } from "@/agent/orchestrator/main-orchestrator";
import type { AppUIMessageChunk } from "@/agent/orchestrator/stream-events";
import { createToolExecutionEngine } from "@/agent/tools/execution-engine";
import { createP0TaskTools } from "@/agent/tools/p0-task-tools";
import { createPermissionManager } from "@/agent/tools/permission-manager";
import { createToolRegistry } from "@/agent/tools/tool-registry";
import { asOwnerId } from "@/domain/ids";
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

function makeDeleteHarness(scenarios: readonly MockModelScenario[], runTimeoutMs = 250) {
  let tick = 0;
  const clock = {
    nowIso: () => new Date(Date.parse("2026-12-21T10:00:00.000Z") + tick++ * 1000).toISOString(),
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
    limits: { runTimeoutMs },
  });

  const trustedContext = {
    identity: {
      ownerId: asOwnerId("owner-del-timeout"),
      source: "synthetic_test" as const,
      isSynthetic: true,
    },
    requestId: "req-del-timeout",
    timezone: "Asia/Kolkata",
  };
  const serviceContext = createServiceContext(trustedContext);

  return {
    taskService,
    conversationService,
    confirmationService,
    orchestrator,
    trustedContext,
    serviceContext,
  };
}

describe("OD-028 — Hinglish deletion confirmation & timeout recovery", () => {
  it("routes Hinglish deletion intent to task-agent, preserves pending confirmationId on post-tool timeout, and only deletes after explicit confirm", async () => {
    const plan = defaultClassifyIntent("Mera client presentation task delete kar do", {
      maxHopsPerRequest: 3,
      maxDelegationDepth: 2,
    });
    expect(plan.hops[0]?.agentId).toBe("task-agent");

    let targetTaskId = "";
    const timeoutAfterDeleteScenario: MockModelScenario = {
      id: "delete-then-timeout",
      steps: [
        {
          type: "tool-calls",
          calls: [{ toolName: "getAllTasks", input: {} }],
        },
        {
          type: "tool-calls",
          calls: [
            {
              toolName: "deleteTask",
              get input() {
                return { taskId: targetTaskId };
              },
            },
          ],
        },
        {
          type: "wait-abort",
          maxWaitMs: 5_000,
        },
      ],
    };

    const {
      taskService,
      conversationService,
      confirmationService,
      orchestrator,
      trustedContext,
      serviceContext,
    } = makeDeleteHarness([timeoutAfterDeleteScenario], 300);

    const seededTask = await taskService.create(serviceContext, {
      title: "client presentation finish karna",
      priority: "HIGH",
    });
    targetTaskId = seededTask.id;

    const seededConv = await conversationService.createConversation(serviceContext, {
      title: "Delete Timeout Recovery",
    });

    const chunks: AppUIMessageChunk[] = [];
    const { stream, outcome: outcomePromise } = orchestrator.stream({
      trustedContext,
      request: {
        conversationId: seededConv.id,
        message: "Mera client presentation task delete kar do",
      },
    });
    const reader = stream.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
    const outcome = await outcomePromise;

    // Must NOT lose the pending confirmation on timeout
    expect(outcome.status).toBe("PARTIAL");
    expect(outcome.pendingConfirmations).toHaveLength(1);
    const confirmationId = outcome.pendingConfirmations[0]!;
    expect(confirmationId).toBeTruthy();

    // Stream must contain the confirmationId recovery text chunk
    const emittedText = chunks
      .filter(
        (c): c is { type: "text-delta"; id: string; delta: string } => c.type === "text-delta",
      )
      .map((c) => c.delta)
      .join("");
    expect(emittedText).toContain("NOT been executed");
    expect(emittedText).toContain(confirmationId);

    // Task must NOT be deleted before explicit confirmation
    const beforeConfirm = await taskService.getById(serviceContext, seededTask.id);
    expect(beforeConfirm.deletedAt).toBeNull();

    // Explicit confirmation executes the soft delete safely
    const confirmed = await confirmationService.confirm(serviceContext, confirmationId);
    expect(confirmed.action.status).toBe("CONFIRMED");
    const afterConfirm = await taskService.getById(serviceContext, seededTask.id, {
      includeDeleted: true,
    });
    expect(afterConfirm.deletedAt).not.toBeNull();
  });
});
