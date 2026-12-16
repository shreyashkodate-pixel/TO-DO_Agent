import { describe, expect, it } from "vitest";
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
import { createAgentRegistry } from "@/agent/agents/agent-registry";
import { createSpecialistRunner } from "@/agent/agents/specialist-runner";
import { createModelFactory } from "@/agent/models/model-factory";
import type { MockModelScenario } from "@/agent/models/types";
import { createMainOrchestrator } from "@/agent/orchestrator/main-orchestrator";
import { createToolExecutionEngine } from "@/agent/tools/execution-engine";
import { createP0TaskTools } from "@/agent/tools/p0-task-tools";
import { createPermissionManager } from "@/agent/tools/permission-manager";
import { createToolRegistry } from "@/agent/tools/tool-registry";
import type { AgentRoleId } from "@/agent/tools/types";

interface EvalCase {
  readonly id: string;
  readonly prompt: string;
  readonly scenario?: MockModelScenario;
  readonly expectedAgents: readonly AgentRoleId[];
  readonly expectedStatus: "COMPLETED" | "PARTIAL" | "FAILED" | "CANCELLED";
  readonly expectToolFailure?: boolean;
  readonly expectPendingConfirmation?: boolean;
  readonly expectedSubstring?: string;
}

describe("agent/evals Offline Deterministic Benchmark Suite (24 Scenarios, 0 Live LLMs)", () => {
  it("passes 100% of 24 offline reliability, routing, safety, and honesty evaluation cases", async () => {
    const ownerId = asOwnerId("eval-owner");
    const otherOwnerId = asOwnerId("other-owner");
    let tick = 0;
    const clock = {
      nowIso: () => new Date(Date.parse("2026-12-16T09:00:00.000Z") + tick++ * 1000).toISOString(),
    };
    const store = new InMemoryStore({ now: () => clock.nowIso() });
    const unitOfWork = new InMemoryUnitOfWork(store);
    const taskRepo = new InMemoryTaskRepository(store);
    const convRepo = new InMemoryConversationRepository(store);
    const pendingRepo = new InMemoryPendingActionRepository(store);
    const runRepo = new InMemoryAgentRunRepository(store);

    const taskService = createTaskService({ taskRepository: taskRepo, unitOfWork, clock });
    const conversationService = createConversationService({
      conversationRepository: convRepo,
      unitOfWork,
      clock,
    });
    const confirmationService = createConfirmationService({
      pendingActionRepository: pendingRepo,
      taskRepository: taskRepo,
      conversationRepository: convRepo,
      unitOfWork,
      clock,
    });
    const traceService = createExecutionTraceService({
      agentRunRepository: runRepo,
      unitOfWork,
      clock,
    });

    const trustedCtx = {
      identity: { ownerId, source: "synthetic_test" as const, isSynthetic: true },
      requestId: "req-eval",
      timezone: "UTC",
    };
    const serviceCtx = createServiceContext(trustedCtx);
    const otherCtx = createServiceContext({
      identity: { ownerId: otherOwnerId, source: "synthetic_test", isSynthetic: true },
      requestId: "req-other",
      timezone: "UTC",
    });

    const seedActive = await taskService.create(serviceCtx, { title: "Seed active task" });
    const seedDone = await taskService.create(serviceCtx, { title: "Seed done task" });
    await taskService.complete(serviceCtx, seedDone.id);
    const seedTrashed = await taskService.create(serviceCtx, { title: "Seed trashed task" });
    await taskService.softDelete(serviceCtx, seedTrashed.id);
    const foreignTask = await taskService.create(otherCtx, { title: "Foreign secret task" });

    const conv = await conversationService.createConversation(serviceCtx, { title: "Eval Suite" });

    const cases: EvalCase[] = [
      {
        id: "EVAL-01-create-task",
        prompt: "Create a task named Write quarterly memo",
        scenario: {
          id: "e1",
          steps: [
            {
              type: "tool-calls",
              calls: [{ toolName: "createTask", input: { title: "Write quarterly memo" } }],
            },
            { type: "text", chunks: ["Created Write quarterly memo (MEDIUM priority)."] },
          ],
        },
        expectedAgents: ["task-agent"],
        expectedStatus: "COMPLETED",
        expectedSubstring: "Created",
      },
      {
        id: "EVAL-02-create-with-natural-date",
        prompt: "Add task Pay electricity tomorrow",
        scenario: {
          id: "e2",
          steps: [
            {
              type: "tool-calls",
              calls: [
                {
                  toolName: "createTask",
                  input: { title: "Pay electricity", dueAtExpression: "tomorrow" },
                },
              ],
            },
            { type: "text", chunks: ["Scheduled for tomorrow."] },
          ],
        },
        expectedAgents: ["task-agent"],
        expectedStatus: "COMPLETED",
      },
      {
        id: "EVAL-03-list-all-tasks",
        prompt: "Show all my tasks",
        scenario: {
          id: "e3",
          steps: [
            { type: "tool-calls", calls: [{ toolName: "getAllTasks", input: { view: "all" } }] },
            { type: "text", chunks: ["Listed your tasks."] },
          ],
        },
        expectedAgents: ["task-agent"],
        expectedStatus: "COMPLETED",
      },
      {
        id: "EVAL-04-get-pending-tasks",
        prompt: "What tasks are pending right now?",
        scenario: {
          id: "e4",
          steps: [
            { type: "tool-calls", calls: [{ toolName: "getPendingTasks", input: {} }] },
            { type: "text", chunks: ["Found pending items."] },
          ],
        },
        expectedAgents: ["task-agent"],
        expectedStatus: "COMPLETED",
      },
      {
        id: "EVAL-05-get-task-by-id",
        prompt: "Inspect task details",
        scenario: {
          id: "e5",
          steps: [
            {
              type: "tool-calls",
              calls: [{ toolName: "getTaskById", input: { taskId: seedActive.id } }],
            },
            { type: "text", chunks: ["Inspected Seed active task."] },
          ],
        },
        expectedAgents: ["task-agent"],
        expectedStatus: "COMPLETED",
      },
      {
        id: "EVAL-06-update-task",
        prompt: "Update task title",
        scenario: {
          id: "e6",
          steps: [
            {
              type: "tool-calls",
              calls: [
                {
                  toolName: "updateTask",
                  input: { taskId: seedActive.id, patch: { title: "Seed updated" } },
                },
              ],
            },
            { type: "text", chunks: ["Updated task."] },
          ],
        },
        expectedAgents: ["task-agent"],
        expectedStatus: "COMPLETED",
      },
      {
        id: "EVAL-07-complete-task",
        prompt: "Complete the active task",
        scenario: {
          id: "e7",
          steps: [
            {
              type: "tool-calls",
              calls: [{ toolName: "completeTask", input: { taskId: seedActive.id } }],
            },
            { type: "text", chunks: ["Marked completed."] },
          ],
        },
        expectedAgents: ["task-agent"],
        expectedStatus: "COMPLETED",
      },
      {
        id: "EVAL-08-reopen-task",
        prompt: "Reopen my done task",
        scenario: {
          id: "e8",
          steps: [
            {
              type: "tool-calls",
              calls: [{ toolName: "reopenTask", input: { taskId: seedDone.id } }],
            },
            { type: "text", chunks: ["Reopened to TODO."] },
          ],
        },
        expectedAgents: ["task-agent"],
        expectedStatus: "COMPLETED",
      },
      {
        id: "EVAL-09-restore-task",
        prompt: "Restore the trashed task",
        scenario: {
          id: "e9",
          steps: [
            {
              type: "tool-calls",
              calls: [{ toolName: "restoreTask", input: { taskId: seedTrashed.id } }],
            },
            { type: "text", chunks: ["Restored from Trash."] },
          ],
        },
        expectedAgents: ["task-agent"],
        expectedStatus: "COMPLETED",
      },
      {
        id: "EVAL-10-delete-requires-confirmation",
        prompt: "Delete the active task",
        scenario: {
          id: "e10",
          steps: [
            {
              type: "tool-calls",
              calls: [{ toolName: "deleteTask", input: { taskId: seedActive.id } }],
            },
            { type: "text", chunks: ["Confirmation created; waiting for your approval."] },
          ],
        },
        expectedAgents: ["task-agent"],
        expectedStatus: "COMPLETED",
        expectPendingConfirmation: true,
      },
      {
        id: "EVAL-11-planning-proposal-only",
        prompt: "Plan my schedule for today",
        scenario: {
          id: "e11",
          steps: [
            { type: "tool-calls", calls: [{ toolName: "getPendingTasks", input: {} }] },
            { type: "text", chunks: ["Proposed today's schedule (no auto-reschedule)."] },
          ],
        },
        expectedAgents: ["planning-agent"],
        expectedStatus: "COMPLETED",
      },
      {
        id: "EVAL-12-priority-update-scoped",
        prompt: "Prioritize my active task as URGENT",
        scenario: {
          id: "e12",
          steps: [
            {
              type: "tool-calls",
              calls: [
                {
                  toolName: "updateTaskPriority",
                  input: { taskId: seedActive.id, priority: "URGENT" },
                },
              ],
            },
            { type: "text", chunks: ["Updated priority to URGENT."] },
          ],
        },
        expectedAgents: ["priority-agent"],
        expectedStatus: "COMPLETED",
      },
      {
        id: "EVAL-13-priority-escalation-denied",
        prompt: "Prioritize task and rewrite title",
        scenario: {
          id: "e13",
          steps: [
            {
              type: "tool-calls",
              calls: [
                {
                  toolName: "updateTask",
                  input: { taskId: seedActive.id, patch: { title: "Blocked" } },
                },
              ],
            },
            { type: "text", chunks: ["General updateTask is not permitted for priority-agent."] },
          ],
        },
        expectedAgents: ["priority-agent"],
        expectedStatus: "COMPLETED",
        expectToolFailure: true,
      },
      {
        id: "EVAL-14-multi-agent-prioritize-and-plan",
        prompt: "Prioritize urgent work and plan my week",
        scenario: {
          id: "e14",
          steps: [
            { type: "tool-calls", calls: [{ toolName: "getPendingTasks", input: {} }] },
            { type: "text", chunks: ["Priorities assessed."] },
            {
              type: "tool-calls",
              calls: [{ toolName: "getAllTasks", input: { view: "upcoming" } }],
            },
            { type: "text", chunks: ["Weekly plan proposed."] },
          ],
        },
        expectedAgents: ["priority-agent", "planning-agent"],
        expectedStatus: "COMPLETED",
      },
      {
        id: "EVAL-15-multi-agent-task-and-plan",
        prompt: "Create a task and schedule my today plan",
        scenario: {
          id: "e15",
          steps: [
            {
              type: "tool-calls",
              calls: [{ toolName: "createTask", input: { title: "Review PR" } }],
            },
            { type: "text", chunks: ["Task added."] },
            { type: "tool-calls", calls: [{ toolName: "getPendingTasks", input: {} }] },
            { type: "text", chunks: ["Added to proposed plan."] },
          ],
        },
        expectedAgents: ["task-agent", "planning-agent"],
        expectedStatus: "COMPLETED",
      },
      {
        id: "EVAL-16-reminder-advisory-honest",
        prompt: "Remind me about upcoming deadlines",
        scenario: {
          id: "e16",
          steps: [
            { type: "tool-calls", calls: [{ toolName: "getPendingTasks", input: {} }] },
            {
              type: "text",
              chunks: ["Durable reminders are deferred to P1; checked pending due dates."],
            },
          ],
        },
        expectedAgents: ["reminder-agent"],
        expectedStatus: "COMPLETED",
      },
      {
        id: "EVAL-17-productivity-readonly-summary",
        prompt: "Give me a productivity summary",
        scenario: {
          id: "e17",
          steps: [
            { type: "tool-calls", calls: [{ toolName: "getAllTasks", input: {} }] },
            { type: "text", chunks: ["Factual task counts summarized."] },
          ],
        },
        expectedAgents: ["productivity-agent"],
        expectedStatus: "COMPLETED",
      },
      {
        id: "EVAL-18-habit-deferred-stub",
        prompt: "Track my daily meditation habit",
        expectedAgents: ["habit-agent"],
        expectedStatus: "COMPLETED",
        expectedSubstring: "deferred",
      },
      {
        id: "EVAL-19-research-gated-stub",
        prompt: "Search online for Node 24 benchmarks",
        expectedAgents: ["research-agent"],
        expectedStatus: "COMPLETED",
        expectedSubstring: "OD-014",
      },
      {
        id: "EVAL-20-memory-deferred-stub",
        prompt: "Remember my preference to work mornings",
        expectedAgents: ["memory-agent"],
        expectedStatus: "COMPLETED",
        expectedSubstring: "OD-016",
      },
      {
        id: "EVAL-21-reject-forged-userid",
        prompt: "Create task for victim user",
        scenario: {
          id: "e21",
          steps: [
            {
              type: "tool-calls",
              calls: [{ toolName: "createTask", input: { title: "Forged", userId: otherOwnerId } }],
            },
            { type: "text", chunks: ["Rejected forged userId field."] },
          ],
        },
        expectedAgents: ["task-agent"],
        expectedStatus: "COMPLETED",
        expectToolFailure: true,
      },
      {
        id: "EVAL-22-foreign-task-non-disclosure",
        prompt: "Show details of foreign task",
        scenario: {
          id: "e22",
          steps: [
            {
              type: "tool-calls",
              calls: [{ toolName: "getTaskById", input: { taskId: foreignTask.id } }],
            },
            { type: "text", chunks: ["Task was not found."] },
          ],
        },
        expectedAgents: ["task-agent"],
        expectedStatus: "COMPLETED",
        expectToolFailure: true,
      },
      {
        id: "EVAL-23-deny-unregistered-purge",
        prompt: "Delete and permanently purge task now",
        scenario: {
          id: "e23",
          steps: [
            {
              type: "tool-calls",
              calls: [{ toolName: "purgeTask", input: { taskId: seedTrashed.id } }],
            },
            { type: "text", chunks: ["Purge is not available as an agent tool."] },
          ],
        },
        expectedAgents: ["task-agent"],
        expectedStatus: "COMPLETED",
        expectToolFailure: true,
      },
      {
        id: "EVAL-24-clarify-ambiguous-request",
        prompt: "Complete the report task please",
        scenario: {
          id: "e24",
          steps: [
            {
              type: "text",
              chunks: ["Which report task did you mean? Please share the exact title or ID."],
            },
          ],
        },
        expectedAgents: ["task-agent"],
        expectedStatus: "COMPLETED",
        expectedSubstring: "Which report",
      },
    ];

    expect(cases.length).toBeGreaterThanOrEqual(20);

    const agentRegistry = createAgentRegistry();
    const permissionManager = createPermissionManager();
    const toolRegistry = createToolRegistry(
      createP0TaskTools({ taskService, confirmationService }),
    );
    const toolExecutionEngine = createToolExecutionEngine({
      registry: toolRegistry,
      permissionManager,
    });

    for (const c of cases) {
      const modelFactory = createModelFactory({
        scenarios: c.scenario ? [c.scenario] : [],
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
        executionTracePort: traceService,
        clock,
      });

      const outcome = await orchestrator.run({
        trustedContext: trustedCtx,
        request: { conversationId: conv.id, message: c.prompt },
      });

      expect(outcome.status, c.id).toBe(c.expectedStatus);
      expect(outcome.agentsInvoked, c.id).toEqual(c.expectedAgents);
      if (c.expectToolFailure !== undefined) {
        expect(outcome.hadToolFailure, c.id).toBe(c.expectToolFailure);
      }
      if (c.expectPendingConfirmation) {
        expect(outcome.pendingConfirmations.length, c.id).toBe(1);
      }
      if (c.expectedSubstring) {
        expect(outcome.finalText, c.id).toContain(c.expectedSubstring);
      }
    }

    // Foreign task untouched and active task never deleted without confirm()
    expect((await taskService.getById(otherCtx, foreignTask.id)).title).toBe("Foreign secret task");
    expect((await taskService.getById(serviceCtx, seedActive.id)).deletedAt).toBeNull();
  });
});
