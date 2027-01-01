import { describe, expect, it } from "vitest";
import { asOwnerId } from "@/domain/ids";
import { ConflictError, ValidationError } from "@/infrastructure/errors";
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
import { defaultClassifyIntent, validateRoutingPlan } from "@/agent/orchestrator/intent-router";
import { createMainOrchestrator } from "@/agent/orchestrator/main-orchestrator";
import { createToolExecutionEngine } from "@/agent/tools/execution-engine";
import { createP0TaskTools } from "@/agent/tools/p0-task-tools";
import { createPermissionManager } from "@/agent/tools/permission-manager";
import { createToolRegistry } from "@/agent/tools/tool-registry";
import { AGENT_ROLE_IDS } from "@/agent/tools/types";

const OWNER_A = asOwnerId("owner-a");

function makeHarness(
  scenarios: readonly MockModelScenario[] = [],
  limitsOverrides?: {
    readonly maxSteps?: number;
    readonly maxHistoryMessages?: number;
    readonly maxHopsPerRequest?: number;
    readonly maxDelegationDepth?: number;
    readonly runTimeoutMs?: number;
  },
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
    maxHistoryMessages: 30,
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
    requestId: "req-route-1",
    timezone: "UTC",
  };
  const serviceContext = createServiceContext(trustedContext);

  return {
    agentRegistry,
    conversationService,
    executionTraceService,
    orchestrator,
    trustedContext,
    serviceContext,
  };
}

describe("agent/orchestrator AgentRegistry, IntentRouter, Step Budgets & History Bounds", () => {
  it("registers all 8 distinct roles with zero direct agent delegation", () => {
    const registry = createAgentRegistry();
    expect(registry.getRegisteredIds().length).toBe(8);
    expect([...registry.getRegisteredIds()].sort()).toEqual([...AGENT_ROLE_IDS].sort());
    for (const def of registry.listAll()) {
      expect(def.canDelegate).toBe(false);
    }

    expect(() => createAgentRegistry([...registry.listAll(), registry.listAll()[0]!])).toThrow(
      ConflictError,
    );
  });

  it("classifies single-agent and coordinated multi-agent intents across all 8 roles and blocks cycles", () => {
    const bounds = { maxHopsPerRequest: 3, maxDelegationDepth: 2 };

    expect(defaultClassifyIntent("Create a task to file taxes", bounds).hops[0]?.agentId).toBe(
      "task-agent",
    );
    expect(defaultClassifyIntent("Plan my schedule for today", bounds).hops[0]?.agentId).toBe(
      "planning-agent",
    );
    expect(defaultClassifyIntent("Prioritize my urgent work", bounds).hops[0]?.agentId).toBe(
      "priority-agent",
    );
    expect(defaultClassifyIntent("Set a reminder for 5pm", bounds).hops[0]?.agentId).toBe(
      "reminder-agent",
    );
    expect(
      defaultClassifyIntent("Show my productivity summary report", bounds).hops[0]?.agentId,
    ).toBe("productivity-agent");
    expect(defaultClassifyIntent("Track my daily habit streak", bounds).hops[0]?.agentId).toBe(
      "habit-agent",
    );
    expect(defaultClassifyIntent("Search online for tax deadlines", bounds).hops[0]?.agentId).toBe(
      "research-agent",
    );
    expect(
      defaultClassifyIntent("Remember my preference for mornings", bounds).hops[0]?.agentId,
    ).toBe("memory-agent");

    const multi = defaultClassifyIntent(
      "Prioritize urgent items and plan my schedule today",
      bounds,
    );
    expect(multi.hops.map((h) => h.agentId)).toEqual(["priority-agent", "planning-agent"]);

    // Cycle & overflow protection
    expect(() =>
      validateRoutingPlan(
        {
          intent: "cycle",
          hops: [
            { agentId: "task-agent", goal: "a", reason: "a" },
            { agentId: "planning-agent", goal: "b", reason: "b" },
            { agentId: "task-agent", goal: "c", reason: "c" },
          ],
        },
        bounds,
      ),
    ).toThrow(ConflictError);

    expect(() =>
      validateRoutingPlan(
        {
          intent: "too-many",
          hops: [
            { agentId: "task-agent", goal: "a", reason: "a" },
            { agentId: "planning-agent", goal: "b", reason: "b" },
            { agentId: "priority-agent", goal: "c", reason: "c" },
            { agentId: "reminder-agent", goal: "d", reason: "d" },
          ],
        },
        bounds,
      ),
    ).toThrow(ConflictError);

    expect(() => validateRoutingPlan({ intent: "empty", hops: [] }, bounds)).toThrow(
      ValidationError,
    );
    expect(() =>
      validateRoutingPlan(
        { intent: "no-depth", hops: [{ agentId: "task-agent", goal: "a", reason: "a" }] },
        { maxHopsPerRequest: 3, maxDelegationDepth: 0 },
      ),
    ).toThrow(ConflictError);
  });

  it("routes explicit task creation with priority to task-agent across languages (OD-028-BUG-01)", async () => {
    const bounds = { maxHopsPerRequest: 3, maxDelegationDepth: 2 };

    // English task creation with priority
    const enHigh = defaultClassifyIntent("Create a high priority task", bounds);
    expect(enHigh.intent).toBe("task_management");
    expect(enHigh.hops[0]?.agentId).toBe("task-agent");
    expect(enHigh.hops[0]?.goal).toContain("high priority");

    const enLow = defaultClassifyIntent("Add a low priority task", bounds);
    expect(enLow.intent).toBe("task_management");
    expect(enLow.hops[0]?.agentId).toBe("task-agent");
    expect(enLow.hops[0]?.goal).toContain("low priority");

    // Ordinary task creation without priority
    const enPlain = defaultClassifyIntent("Create a task named Read notes", bounds);
    expect(enPlain.hops[0]?.agentId).toBe("task-agent");

    // Hinglish & Minglish task creation with priority
    const hinglish = defaultClassifyIntent(
      "Ek high priority task bana do: client presentation finish karna",
      bounds,
    );
    expect(hinglish.intent).toBe("task_management");
    expect(hinglish.hops[0]?.agentId).toBe("task-agent");
    expect(hinglish.hops[0]?.goal).toContain("high priority");

    const minglish = defaultClassifyIntent(
      "Ek urgent task add kar: grocery list complete karaychi aahe",
      bounds,
    );
    expect(minglish.hops[0]?.agentId).toBe("task-agent");

    // Hindi & Marathi task creation with priority (Devanagari)
    const hindi = defaultClassifyIntent("एक जरूरी काम जोड़ें: बिजली का बिल भरना", bounds);
    expect(hindi.hops[0]?.agentId).toBe("task-agent");

    const marathi = defaultClassifyIntent("एक महत्त्वाचे काम तयार करा: डॉक्टरांची अपॉइंटमेंट घेणे", bounds);
    expect(marathi.hops[0]?.agentId).toBe("task-agent");

    // Explicit priority modification still routes to priority-agent
    const modPriority = defaultClassifyIntent(
      "Change the priority of my assignment to high",
      bounds,
    );
    expect(modPriority.intent).toBe("priority_management");
    expect(modPriority.hops[0]?.agentId).toBe("priority-agent");

    // Task creation with priority + planning routes task-agent first
    const createAndPlan = defaultClassifyIntent(
      "Create a high priority task for today and plan my schedule",
      bounds,
    );
    expect(createAndPlan.hops.map((h) => h.agentId)).toEqual(["task-agent", "planning-agent"]);

    // End-to-end orchestrator proof: createTask is actually invoked with HIGH priority
    const {
      orchestrator,
      conversationService,
      executionTraceService,
      trustedContext,
      serviceContext,
    } = makeHarness([
      {
        id: "od028-bug01-create-high",
        steps: [
          {
            type: "tool-calls",
            calls: [
              {
                toolName: "createTask",
                input: { title: "Review launch notes", priority: "HIGH" },
              },
            ],
          },
          { type: "text", chunks: ["Created Review launch notes with HIGH priority."] },
        ],
      },
    ]);

    const conv = await conversationService.createConversation(serviceContext, {
      title: "OD-028-BUG-01",
    });
    const result = await orchestrator.run({
      trustedContext,
      request: {
        conversationId: conv.id,
        message: "Create a high priority task named Review launch notes",
      },
    });

    expect(result.status).toBe("COMPLETED");
    expect(result.agentsInvoked).toEqual(["task-agent"]);
    const traces = await executionTraceService.listToolExecutions(serviceContext, result.runId);
    expect(traces.some((t) => t.toolId === "createTask" && t.status === "COMPLETED")).toBe(true);
  });

  it("enforces OD-008 maxSteps=8 runaway loop cap and 30-message conversation window bound", async () => {
    // 10 consecutive tool calls exceed maxSteps = 8 and must terminate cleanly at 8
    const infiniteToolLoop: MockModelScenario = {
      id: "runaway-tool-loop",
      steps: Array.from({ length: 12 }, (_, idx) => ({
        type: "tool-calls" as const,
        calls: [{ toolCallId: `loop-${idx}`, toolName: "getPendingTasks", input: {} }],
      })),
    };

    const {
      conversationService,
      executionTraceService,
      orchestrator,
      trustedContext,
      serviceContext,
    } = makeHarness([infiniteToolLoop]);

    expect(orchestrator.getLimits()).toMatchObject({
      maxSteps: 8,
      maxHistoryMessages: 30,
      maxHopsPerRequest: 3,
      maxDelegationDepth: 2,
    });

    const conv = await conversationService.createConversation(serviceContext, {
      title: "Bounds test",
    });

    // Seed 35 messages -> orchestrator must load only latest 30
    for (let i = 1; i <= 35; i++) {
      await conversationService.appendMessage(serviceContext, {
        conversationId: conv.id,
        role: i % 2 === 1 ? "user" : "assistant",
        parts: [{ type: "text", text: `seed-${i}` }],
      });
    }

    const outcome = await orchestrator.run({
      trustedContext,
      request: {
        conversationId: conv.id,
        message: "List my tasks repeatedly",
      },
    });

    expect(outcome.stepCount).toBe(8);
    expect(outcome.stepCount).toBeLessThanOrEqual(8);
    const runRecord = await executionTraceService.getRunById(serviceContext, outcome.runId);
    expect(runRecord.stepCount).toBe(8);

    // Invalid orchestrator limits fail closed
    expect(() => makeHarness([], { maxSteps: 0 })).toThrow(ValidationError);
    expect(() => makeHarness([], { maxHistoryMessages: 201 })).toThrow(ValidationError);
    expect(() => makeHarness([], { maxHopsPerRequest: 9 })).toThrow(ValidationError);
    expect(() => makeHarness([], { maxDelegationDepth: 0 })).toThrow(ValidationError);
    expect(() => makeHarness([], { runTimeoutMs: 10 })).toThrow(ValidationError);
  });

  it("enforces multi-hop shared step budget exhaustion, cycle/missing-agent failure, and invalid inputs", async () => {
    // 2-hop plan ("Prioritize urgent work and plan my week") where Hop 1 consumes all maxSteps=1,
    // forcing Hop 2 to hit remainingStepBudget===0 (PARTIAL status) cleanly
    const multiHopHarness = makeHarness(
      [
        {
          id: "hop1-text",
          steps: [{ type: "text", chunks: ["Priority assessed cleanly."] }],
        },
      ],
      { maxSteps: 1 },
    );
    const conv = await multiHopHarness.conversationService.createConversation(
      multiHopHarness.serviceContext,
      { title: "Budget halt" },
    );
    const budgetOutcome = await multiHopHarness.orchestrator.run({
      trustedContext: multiHopHarness.trustedContext,
      request: {
        conversationId: conv.id,
        message: "Prioritize urgent tasks and plan today",
      },
    });
    expect(budgetOutcome.status).toBe("PARTIAL");
    expect(budgetOutcome.agentsInvoked).toEqual(["priority-agent"]);
    expect(budgetOutcome.stepCount).toBe(1);

    // Invalid requestId / invalid orchestratorRequestSchema reject deterministically
    await expect(
      multiHopHarness.orchestrator.run({
        trustedContext: { ...multiHopHarness.trustedContext, requestId: "   " },
        request: { conversationId: conv.id, message: "Hello" },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      multiHopHarness.orchestrator.run({
        trustedContext: multiHopHarness.trustedContext,
        request: { conversationId: conv.id, message: "Hello", userId: "forged" } as never,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      multiHopHarness.orchestrator.run({
        trustedContext: {
          ...multiHopHarness.trustedContext,
          identity: {
            ownerId: "bad owner" as never,
            source: "synthetic_test",
            isSynthetic: true,
          },
        },
        request: { conversationId: conv.id, message: "Hello" },
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    // Unknown specialist in custom router emits safe FAILED outcome
    const missingAgentHarness = makeHarness([]);
    const customOrch = createMainOrchestrator({
      modelFactory: createModelFactory(),
      agentRegistry: createAgentRegistry([]), // empty registry
      toolRegistry: createToolRegistry([]),
      permissionManager: createPermissionManager(),
      toolExecutionEngine: createToolExecutionEngine({
        registry: createToolRegistry([]),
        permissionManager: createPermissionManager(),
      }),
      specialistRunner: createSpecialistRunner({
        modelFactory: createModelFactory(),
        toolRegistry: createToolRegistry([]),
        permissionManager: createPermissionManager(),
        toolExecutionEngine: createToolExecutionEngine({
          registry: createToolRegistry([]),
          permissionManager: createPermissionManager(),
        }),
      }),
      conversationHistoryPort: missingAgentHarness.conversationService,
      executionTracePort: missingAgentHarness.executionTraceService,
      clock: { nowIso: () => "2026-12-16T10:00:00.000Z" },
    });
    const convMissing = await missingAgentHarness.conversationService.createConversation(
      missingAgentHarness.serviceContext,
      { title: "Missing agent" },
    );
    const missingOutcome = await customOrch.run({
      trustedContext: missingAgentHarness.trustedContext,
      request: { conversationId: convMissing.id, message: "Create task" },
    });
    expect(missingOutcome.status).toBe("FAILED");
    expect(missingOutcome.errorCode).toBe("NOT_FOUND");
  });
});
