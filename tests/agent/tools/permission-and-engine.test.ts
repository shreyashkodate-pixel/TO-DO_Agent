import { describe, expect, it, vi } from "vitest";
import { asAgentRunId, asOwnerId, asProjectId } from "@/domain/ids";
import { ConflictError, ERROR_CODES, ForbiddenError } from "@/infrastructure/errors";
import { InMemoryAgentRunRepository } from "@/repositories/in-memory/in-memory-agent-run-repository";
import { InMemoryConversationRepository } from "@/repositories/in-memory/in-memory-conversation-repository";
import { InMemoryPendingActionRepository } from "@/repositories/in-memory/in-memory-pending-action-repository";
import { InMemoryStore, InMemoryUnitOfWork } from "@/repositories/in-memory/in-memory-store";
import { InMemoryTaskRepository } from "@/repositories/in-memory/in-memory-task-repository";
import { createConfirmationService } from "@/services/confirmation-service";
import { createExecutionTraceService } from "@/services/execution-trace-service";
import { createServiceContext } from "@/services/service-context";
import { createTaskService } from "@/services/task-service";
import { createToolExecutionEngine } from "@/agent/tools/execution-engine";
import { createP0TaskTools } from "@/agent/tools/p0-task-tools";
import { createPermissionManager } from "@/agent/tools/permission-manager";
import { createToolRegistry } from "@/agent/tools/tool-registry";
import {
  AGENT_CAPABILITIES,
  AGENT_ROLE_IDS,
  type AgentCapability,
  type AgentRoleId,
  type TrustedToolContext,
} from "@/agent/tools/types";

const OWNER_A = asOwnerId("owner-a");
const OWNER_B = asOwnerId("owner-b");

function makeHarness() {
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

  const permissionManager = createPermissionManager();
  const registry = createToolRegistry(createP0TaskTools({ taskService, confirmationService }));
  const engine = createToolExecutionEngine({ registry, permissionManager });

  const ctxA = createServiceContext({
    identity: { ownerId: OWNER_A, source: "synthetic_test", isSynthetic: true },
    requestId: "req-tool-a",
    timezone: "UTC",
  });
  const ctxB = createServiceContext({
    identity: { ownerId: OWNER_B, source: "synthetic_test", isSynthetic: true },
    requestId: "req-tool-b",
    timezone: "UTC",
  });

  return {
    store,
    conversationRepository,
    pendingActionRepository,
    taskService,
    confirmationService,
    executionTraceService,
    permissionManager,
    registry,
    engine,
    ctxA,
    ctxB,
  };
}

describe("agent/tools PermissionManager, ToolRegistry, ToolExecutionEngine & P0 Tools", () => {
  it("enforces complete least-privilege agent x tool matrix and rejects dangerous/forged operations", async () => {
    const { conversationRepository, engine, permissionManager, registry, ctxA } = makeHarness();
    const conv = await conversationRepository.createConversation(OWNER_A, { title: "Perms" });

    // Confirm no direct purge, confirm, cancel, or P1 tools exist
    expect(registry.getById("purgeTask")).toBeUndefined();
    expect(registry.getById("confirmAction")).toBeUndefined();
    expect(registry.getById("createProject")).toBeUndefined();
    expect(
      registry
        .listAll()
        .map((t) => t.id)
        .sort(),
    ).toEqual([
      "completeTask",
      "createTask",
      "deleteTask",
      "getAllTasks",
      "getPendingTasks",
      "getTaskById",
      "reopenTask",
      "restoreTask",
      "updateTask",
      "updateTaskPriority",
    ]);

    const allCaps = new Set<AgentCapability>(AGENT_CAPABILITIES);
    const agentGrantMap: Record<AgentRoleId, Set<AgentCapability>> = {
      "task-agent": new Set([
        "task:read",
        "task:create",
        "task:update",
        "task:complete",
        "task:reopen",
        "task:restore",
        "task:delete:request",
      ]),
      "planning-agent": new Set(["task:read"]),
      "priority-agent": new Set(["task:read", "task:priority:update"]),
      "reminder-agent": new Set(["task:read"]),
      "productivity-agent": new Set(["task:read"]),
      "habit-agent": new Set(),
      "research-agent": new Set(),
      "memory-agent": new Set(),
    };

    // Priority Agent must NEVER have updateTask or deleteTask; Task Agent must NEVER have updateTaskPriority
    for (const role of AGENT_ROLE_IDS) {
      const permittedIds = registry
        .listPermittedForAgent({
          agentId: role,
          agentPermissions: agentGrantMap[role],
          requestPermissions: allCaps,
          permissionManager,
        })
        .map((t) => t.id)
        .sort();

      if (role === "task-agent") {
        expect(permittedIds).not.toContain("updateTaskPriority");
        expect(permittedIds).toContain("deleteTask");
      } else if (role === "priority-agent") {
        expect(permittedIds).toEqual([
          "getAllTasks",
          "getPendingTasks",
          "getTaskById",
          "updateTaskPriority",
        ]);
      } else if (role === "habit-agent" || role === "research-agent" || role === "memory-agent") {
        expect(permittedIds).toEqual([]);
      } else if (role === "productivity-agent") {
        expect(permittedIds).toEqual(["getAllTasks", "getPendingTasks"]);
      } else {
        expect(permittedIds).toEqual(["getAllTasks", "getPendingTasks", "getTaskById"]);
      }
    }

    const baseCtx: TrustedToolContext = {
      identity: ctxA.identity,
      ownerId: OWNER_A,
      conversationId: conv.id,
      requestId: "req-1",
      runId: null,
      timezone: "UTC",
      agentId: "productivity-agent",
      agentVersion: "1.0.0",
      stepIndex: 0,
      grantedPermissions: allCaps,
    };

    // Unregistered tool fails closed
    const unregRes = await engine.execute({
      toolId: "purgeTask",
      rawInput: { taskId: "t1" },
      agentPermissions: allCaps,
      context: baseCtx,
    });
    expect(unregRes.ok).toBe(false);
    if (!unregRes.ok) {
      expect(unregRes.error.code).toBe(ERROR_CODES.FORBIDDEN);
    }

    // Productivity agent denied createTask & Priority agent denied updateTask
    const esc1 = await engine.execute({
      toolId: "createTask",
      rawInput: { title: "Escalated create" },
      agentPermissions: agentGrantMap["productivity-agent"],
      context: baseCtx,
    });
    expect(esc1.ok).toBe(false);
    if (!esc1.ok) {
      expect(esc1.error.code).toBe(ERROR_CODES.FORBIDDEN);
    }

    const esc2 = await engine.execute({
      toolId: "updateTask",
      rawInput: { taskId: "t1", patch: { title: "Changed title" } },
      agentPermissions: agentGrantMap["priority-agent"],
      context: { ...baseCtx, agentId: "priority-agent" },
    });
    expect(esc2.ok).toBe(false);
    if (!esc2.ok) {
      expect(esc2.error.code).toBe(ERROR_CODES.FORBIDDEN);
    }

    // Duplicate tool registration rejects with ConflictError
    expect(() => createToolRegistry([...registry.listAll(), registry.listAll()[0]!])).toThrow(
      ConflictError,
    );

    // Direct assertToolAccess & agent-capability deficit checks
    const createToolDef = registry.getById("createTask")!;
    expect(() =>
      permissionManager.assertToolAccess({
        agentId: "task-agent",
        agentPermissions: agentGrantMap["task-agent"],
        requestPermissions: allCaps,
        tool: createToolDef,
      }),
    ).not.toThrow();
    expect(() =>
      permissionManager.assertToolAccess({
        agentId: "task-agent",
        agentPermissions: new Set(["task:read"]), // lacks task:create
        requestPermissions: allCaps,
        tool: createToolDef,
      }),
    ).toThrow(ForbiddenError);

    // Non-AppError thrown inside tool.execute maps safely to TOOL_FAILED without leaking raw crash
    const explodingRegistry = createToolRegistry([
      {
        ...createToolDef,
        id: "explodingTool",
        async execute() {
          throw new Error("Raw secret connection details");
        },
      },
    ]);
    const explodingEngine = createToolExecutionEngine({
      registry: explodingRegistry,
      permissionManager,
    });
    const exploded = await explodingEngine.execute({
      toolId: "explodingTool",
      rawInput: { title: "Valid title" },
      agentPermissions: agentGrantMap["task-agent"],
      context: { ...baseCtx, agentId: "task-agent" },
    });
    expect(exploded.ok).toBe(false);
    if (!exploded.ok) {
      expect(exploded.error.code).toBe(ERROR_CODES.TOOL_FAILED);
      expect(exploded.error.message).not.toContain("Raw secret");
    }

    // Exercise nullable/explicit parentTaskId, projectId, and expectedVersion branches across tools
    const nullTaskRes = await engine.execute({
      toolId: "createTask",
      rawInput: { title: "With nulls", parentTaskId: null, projectId: null },
      agentPermissions: allCaps,
      context: { ...baseCtx, agentId: "task-agent" },
    });
    expect(nullTaskRes.ok).toBe(true);
    if (!nullTaskRes.ok) throw new Error("Expected nullTaskRes ok");
    const parentId = (nullTaskRes.data as { id: string }).id;

    const childRes = await engine.execute({
      toolId: "createTask",
      rawInput: { title: "Child", parentTaskId: parentId, projectId: asProjectId("proj-1") },
      agentPermissions: allCaps,
      context: { ...baseCtx, agentId: "task-agent" },
    });
    expect(childRes.ok).toBe(true);
    if (!childRes.ok) throw new Error("Expected childRes ok");
    const childId = (childRes.data as { id: string }).id;

    await engine.execute({
      toolId: "getAllTasks",
      rawInput: { parentTaskId: null },
      agentPermissions: allCaps,
      context: { ...baseCtx, agentId: "task-agent" },
    });
    await engine.execute({
      toolId: "getAllTasks",
      rawInput: { parentTaskId: parentId },
      agentPermissions: allCaps,
      context: { ...baseCtx, agentId: "task-agent" },
    });
    await engine.execute({
      toolId: "getPendingTasks",
      rawInput: { parentTaskId: null },
      agentPermissions: allCaps,
      context: { ...baseCtx, agentId: "task-agent" },
    });
    await engine.execute({
      toolId: "getPendingTasks",
      rawInput: { parentTaskId: parentId },
      agentPermissions: allCaps,
      context: { ...baseCtx, agentId: "task-agent" },
    });
    await engine.execute({
      toolId: "updateTask",
      rawInput: {
        taskId: childId,
        expectedVersion: 1,
        patch: { parentTaskId: null, projectId: null },
      },
      agentPermissions: allCaps,
      context: { ...baseCtx, agentId: "task-agent" },
    });
    await engine.execute({
      toolId: "updateTask",
      rawInput: {
        taskId: childId,
        patch: { parentTaskId: parentId, projectId: asProjectId("proj-2") },
      },
      agentPermissions: allCaps,
      context: { ...baseCtx, agentId: "task-agent" },
    });

    // Request context lacking capability denies execution even on task-agent
    const reqDenied = await engine.execute({
      toolId: "createTask",
      rawInput: { title: "Missing request cap" },
      agentPermissions: agentGrantMap["task-agent"],
      context: {
        ...baseCtx,
        agentId: "task-agent",
        grantedPermissions: new Set(["task:read"]),
      },
    });
    expect(reqDenied.ok).toBe(false);
    if (!reqDenied.ok) {
      expect(reqDenied.error.code).toBe(ERROR_CODES.FORBIDDEN);
    }

    // Forged userId / ownerId fails Zod strict check
    const forged = await engine.execute({
      toolId: "createTask",
      rawInput: { title: "Spoofed owner", userId: OWNER_B },
      agentPermissions: agentGrantMap["task-agent"],
      context: { ...baseCtx, agentId: "task-agent" },
    });
    expect(forged.ok).toBe(false);
    if (!forged.ok) {
      expect(forged.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
    }
  });

  it("executes all 10 P0 tools through WP-1C services, protects deleteTask via PendingAction, enforces ownership & traces", async () => {
    const {
      conversationRepository,
      engine,
      executionTraceService,
      pendingActionRepository,
      taskService,
      ctxA,
      ctxB,
    } = makeHarness();

    const convA = await conversationRepository.createConversation(OWNER_A, { title: "Tool flow" });
    const run = await executionTraceService.startRun({
      ownerId: OWNER_A,
      conversationId: convA.id,
      requestId: "req-tools-run",
    });

    const allCaps = new Set<AgentCapability>(AGENT_CAPABILITIES);
    const taskAgentCtx: TrustedToolContext = {
      identity: ctxA.identity,
      ownerId: OWNER_A,
      conversationId: convA.id,
      requestId: "req-tools-run",
      runId: run.id,
      timezone: "UTC",
      agentId: "task-agent",
      agentVersion: "1.0.0",
      stepIndex: 0,
      grantedPermissions: allCaps,
      executionTracePort: executionTraceService,
    };

    const createdRes = await engine.execute({
      toolId: "createTask",
      rawInput: { title: "Quarterly Filing Secret Token", description: "Private body text" },
      agentPermissions: allCaps,
      context: taskAgentCtx,
    });
    expect(createdRes.ok).toBe(true);
    if (!createdRes.ok) {
      throw new Error("Expected createTask success");
    }
    const createdTask = createdRes.data as { id: string; priority: string; version: number };
    expect(createdTask.priority).toBe("MEDIUM");

    // Priority Agent executes OD-013 updateTaskPriority updating ONLY priority
    const prioRes = await engine.execute({
      toolId: "updateTaskPriority",
      rawInput: { taskId: createdTask.id, priority: "URGENT", expectedVersion: 1 },
      agentPermissions: new Set(["task:read", "task:priority:update"]),
      context: { ...taskAgentCtx, agentId: "priority-agent", stepIndex: 1 },
    });
    expect(prioRes.ok).toBe(true);
    expect((await taskService.getById(ctxA, createdTask.id as never)).priority).toBe("URGENT");

    // completeTask -> reopenTask -> deleteTask (PendingAction only!) -> restore check
    const compRes = await engine.execute({
      toolId: "completeTask",
      rawInput: { taskId: createdTask.id },
      agentPermissions: allCaps,
      context: { ...taskAgentCtx, stepIndex: 2 },
    });
    expect(compRes.ok).toBe(true);

    const reopenRes = await engine.execute({
      toolId: "reopenTask",
      rawInput: { taskId: createdTask.id },
      agentPermissions: allCaps,
      context: { ...taskAgentCtx, stepIndex: 3 },
    });
    expect(reopenRes.ok).toBe(true);

    const delRes = await engine.execute({
      toolId: "deleteTask",
      rawInput: { taskId: createdTask.id, reason: "Duplicate entry" },
      agentPermissions: allCaps,
      context: { ...taskAgentCtx, stepIndex: 4 },
    });
    expect(delRes.ok).toBe(true);
    if (!delRes.ok) {
      throw new Error("Expected deleteTask pending confirmation");
    }
    const delPayload = delRes.data as {
      status: string;
      confirmationId: string;
      actionType: string;
    };
    expect(delPayload.status).toBe("confirmation_required");
    expect(delPayload.actionType).toBe("TASK_DELETE");

    // Critical safety check: task is STILL ACTIVE (deletedAt === null) before user confirms!
    expect((await taskService.getById(ctxA, createdTask.id as never)).deletedAt).toBeNull();
    expect(
      (await pendingActionRepository.findById(OWNER_A, delPayload.confirmationId as never))?.status,
    ).toBe("PENDING");

    // Soft delete via service then restore via restoreTask tool
    await taskService.softDelete(ctxA, createdTask.id as never);
    const restoreRes = await engine.execute({
      toolId: "restoreTask",
      rawInput: { taskId: createdTask.id },
      agentPermissions: allCaps,
      context: { ...taskAgentCtx, stepIndex: 5 },
    });
    expect(restoreRes.ok).toBe(true);
    expect((await taskService.getById(ctxA, createdTask.id as never)).deletedAt).toBeNull();

    // Two-owner isolation: Owner B calling getTaskById on Owner A's task returns NOT_FOUND
    const convB = await conversationRepository.createConversation(OWNER_B, { title: "B conv" });
    const runB = await executionTraceService.startRun({
      ownerId: OWNER_B,
      conversationId: convB.id,
      requestId: "req-b",
    });
    const ownerBFetch = await engine.execute({
      toolId: "getTaskById",
      rawInput: { taskId: createdTask.id },
      agentPermissions: allCaps,
      context: {
        ...taskAgentCtx,
        identity: ctxB.identity,
        ownerId: OWNER_B,
        conversationId: convB.id,
        runId: runB.id,
        stepIndex: 0,
      },
    });
    expect(ownerBFetch.ok).toBe(false);
    if (!ownerBFetch.ok) {
      expect(ownerBFetch.error.code).toBe(ERROR_CODES.NOT_FOUND);
      expect(ownerBFetch.error.retryable).toBe(false);
    }

    // Verify redacted execution traces never leak raw private description/title strings
    const traces = await executionTraceService.listToolExecutions(ctxA, run.id);
    expect(traces.length).toBe(6);
    expect(JSON.stringify(traces)).not.toContain("Private body text");
    expect(JSON.stringify(traces)).not.toContain("Quarterly Filing Secret Token");
    expect(traces[0]?.redactedArgsSummary.descriptionLength).toBe(17);

    // Non-masking trace fault inside recordToolStep must NOT break valid tool execution
    const traceSpy = vi
      .spyOn(executionTraceService, "recordToolStep")
      .mockRejectedValueOnce(new Error("Trace outage"));
    const pendingRes = await engine.execute({
      toolId: "getPendingTasks",
      rawInput: {},
      agentPermissions: allCaps,
      context: { ...taskAgentCtx, stepIndex: 6, runId: asAgentRunId(run.id) },
    });
    expect(pendingRes.ok).toBe(true);
    traceSpy.mockRestore();
  });
});
