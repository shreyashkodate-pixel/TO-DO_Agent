import { asProjectId, asTaskId, type PendingActionId, type TaskId } from "@/domain/ids";
import type { ConfirmationService } from "@/services/confirmation-service";
import { createServiceContext } from "@/services/service-context";
import type { TaskService } from "@/services/task-service";
import {
  completeTaskToolSchema,
  createTaskToolSchema,
  DEFAULT_TOOL_SCHEMA_VERSION,
  deleteTaskToolSchema,
  getAllTasksToolSchema,
  getPendingTasksToolSchema,
  getTaskByIdToolSchema,
  reopenTaskToolSchema,
  restoreTaskToolSchema,
  updateTaskPriorityToolSchema,
  updateTaskToolSchema,
} from "@/validation/agent";
import type { ToolDefinition } from "./types";

export interface P0TaskToolsDependencies {
  readonly taskService: TaskService;
  readonly confirmationService: ConfirmationService;
}

export interface DeleteConfirmationRequiredPayload {
  readonly status: "confirmation_required";
  readonly confirmationId: PendingActionId;
  readonly actionType: "TASK_DELETE";
  readonly resourceId: TaskId;
  readonly summary: string;
  readonly expiresAt: string;
}

/**
 * Builds the 10 approved Phase 1 P0 task tools as thin wrappers around WP-1C services:
 * 7 foundation tools + reopened/restore (OD-WP1D-02) + exclusive Priority Agent updateTaskPriority (OD-013 Option A).
 */
export function createP0TaskTools(deps: P0TaskToolsDependencies): readonly ToolDefinition[] {
  const createTask: ToolDefinition = {
    id: "createTask",
    version: DEFAULT_TOOL_SCHEMA_VERSION,
    description: "Create a new task for the authenticated owner.",
    inputSchema: createTaskToolSchema,
    requiredPermissions: ["task:create"],
    allowedAgents: ["task-agent"],
    isMutating: true,
    isDestructive: false,
    idempotent: false,
    async execute(input, ctx) {
      const serviceContext = createServiceContext({
        identity: ctx.identity,
        requestId: ctx.requestId,
        timezone: ctx.timezone,
      });
      const parsed = createTaskToolSchema.parse(input);
      return deps.taskService.create(serviceContext, {
        title: parsed.title,
        description: parsed.description,
        status: parsed.status,
        priority: parsed.priority,
        parentTaskId:
          parsed.parentTaskId === undefined
            ? undefined
            : parsed.parentTaskId === null
              ? null
              : asTaskId(parsed.parentTaskId),
        projectId:
          parsed.projectId === undefined
            ? undefined
            : parsed.projectId === null
              ? null
              : asProjectId(parsed.projectId),
        dueAt: parsed.dueAt,
        dueAtExpression: parsed.dueAtExpression,
        scheduledStartAt: parsed.scheduledStartAt,
        scheduledEndAt: parsed.scheduledEndAt,
      });
    },
  };

  const getAllTasks: ToolDefinition = {
    id: "getAllTasks",
    version: DEFAULT_TOOL_SCHEMA_VERSION,
    description:
      "List tasks for the authenticated owner with optional filters, sorting, and cursor.",
    inputSchema: getAllTasksToolSchema,
    requiredPermissions: ["task:read"],
    allowedAgents: [
      "task-agent",
      "planning-agent",
      "priority-agent",
      "reminder-agent",
      "productivity-agent",
    ],
    isMutating: false,
    isDestructive: false,
    idempotent: true,
    async execute(input, ctx) {
      const serviceContext = createServiceContext({
        identity: ctx.identity,
        requestId: ctx.requestId,
        timezone: ctx.timezone,
      });
      const parsed = getAllTasksToolSchema.parse(input);
      return deps.taskService.list(serviceContext, {
        ...parsed,
        parentTaskId:
          parsed.parentTaskId === undefined
            ? undefined
            : parsed.parentTaskId === null
              ? null
              : asTaskId(parsed.parentTaskId),
        projectId:
          parsed.projectId === undefined
            ? undefined
            : parsed.projectId === null
              ? null
              : asProjectId(parsed.projectId),
      });
    },
  };

  const getTaskById: ToolDefinition = {
    id: "getTaskById",
    version: DEFAULT_TOOL_SCHEMA_VERSION,
    description: "Retrieve a single task owned by the authenticated owner.",
    inputSchema: getTaskByIdToolSchema,
    requiredPermissions: ["task:read"],
    allowedAgents: ["task-agent", "planning-agent", "priority-agent", "reminder-agent"],
    isMutating: false,
    isDestructive: false,
    idempotent: true,
    async execute(input, ctx) {
      const serviceContext = createServiceContext({
        identity: ctx.identity,
        requestId: ctx.requestId,
        timezone: ctx.timezone,
      });
      const parsed = getTaskByIdToolSchema.parse(input);
      return deps.taskService.getById(serviceContext, asTaskId(parsed.taskId), {
        includeDeleted: parsed.includeDeleted,
      });
    },
  };

  const updateTask: ToolDefinition = {
    id: "updateTask",
    version: DEFAULT_TOOL_SCHEMA_VERSION,
    description: "Update permitted fields on an existing task owned by the authenticated owner.",
    inputSchema: updateTaskToolSchema,
    requiredPermissions: ["task:update"],
    allowedAgents: ["task-agent"],
    isMutating: true,
    isDestructive: false,
    idempotent: false,
    async execute(input, ctx) {
      const serviceContext = createServiceContext({
        identity: ctx.identity,
        requestId: ctx.requestId,
        timezone: ctx.timezone,
      });
      const parsed = updateTaskToolSchema.parse(input);
      return deps.taskService.update(
        serviceContext,
        asTaskId(parsed.taskId),
        {
          title: parsed.patch.title,
          description: parsed.patch.description,
          status: parsed.patch.status,
          priority: parsed.patch.priority,
          parentTaskId:
            parsed.patch.parentTaskId === undefined
              ? undefined
              : parsed.patch.parentTaskId === null
                ? null
                : asTaskId(parsed.patch.parentTaskId),
          projectId:
            parsed.patch.projectId === undefined
              ? undefined
              : parsed.patch.projectId === null
                ? null
                : asProjectId(parsed.patch.projectId),
          dueAt: parsed.patch.dueAt,
          dueAtExpression: parsed.patch.dueAtExpression,
          scheduledStartAt: parsed.patch.scheduledStartAt,
          scheduledEndAt: parsed.patch.scheduledEndAt,
        },
        parsed.expectedVersion !== undefined
          ? { expectedVersion: parsed.expectedVersion }
          : undefined,
      );
    },
  };

  const deleteTask: ToolDefinition<unknown, DeleteConfirmationRequiredPayload> = {
    id: "deleteTask",
    version: DEFAULT_TOOL_SCHEMA_VERSION,
    description:
      "Request deletion of a task. Creates a single-use pending confirmation action without deleting the task.",
    inputSchema: deleteTaskToolSchema,
    requiredPermissions: ["task:delete:request"],
    allowedAgents: ["task-agent"],
    isMutating: true,
    isDestructive: true,
    idempotent: false,
    async execute(input, ctx) {
      const serviceContext = createServiceContext({
        identity: ctx.identity,
        requestId: ctx.requestId,
        timezone: ctx.timezone,
      });
      const parsed = deleteTaskToolSchema.parse(input);
      const pendingAction = await deps.confirmationService.createPendingAction(serviceContext, {
        actionType: "TASK_DELETE",
        resourceId: asTaskId(parsed.taskId),
        conversationId: ctx.conversationId,
        payload: parsed.reason ? { reason: parsed.reason } : undefined,
      });
      return {
        status: "confirmation_required",
        confirmationId: pendingAction.id,
        actionType: "TASK_DELETE",
        resourceId: pendingAction.resourceId,
        summary: pendingAction.summary,
        expiresAt: pendingAction.expiresAt,
      };
    },
  };

  const completeTask: ToolDefinition = {
    id: "completeTask",
    version: DEFAULT_TOOL_SCHEMA_VERSION,
    description: "Mark an active task as COMPLETED.",
    inputSchema: completeTaskToolSchema,
    requiredPermissions: ["task:complete"],
    allowedAgents: ["task-agent"],
    isMutating: true,
    isDestructive: false,
    idempotent: true,
    async execute(input, ctx) {
      const serviceContext = createServiceContext({
        identity: ctx.identity,
        requestId: ctx.requestId,
        timezone: ctx.timezone,
      });
      const parsed = completeTaskToolSchema.parse(input);
      return deps.taskService.complete(
        serviceContext,
        asTaskId(parsed.taskId),
        parsed.expectedVersion !== undefined
          ? { expectedVersion: parsed.expectedVersion }
          : undefined,
      );
    },
  };

  const getPendingTasks: ToolDefinition = {
    id: "getPendingTasks",
    version: DEFAULT_TOOL_SCHEMA_VERSION,
    description: "List incomplete, non-trashed tasks for the authenticated owner.",
    inputSchema: getPendingTasksToolSchema,
    requiredPermissions: ["task:read"],
    allowedAgents: [
      "task-agent",
      "planning-agent",
      "priority-agent",
      "reminder-agent",
      "productivity-agent",
    ],
    isMutating: false,
    isDestructive: false,
    idempotent: true,
    async execute(input, ctx) {
      const serviceContext = createServiceContext({
        identity: ctx.identity,
        requestId: ctx.requestId,
        timezone: ctx.timezone,
      });
      const parsed = getPendingTasksToolSchema.parse(input);
      return deps.taskService.getPending(serviceContext, {
        ...parsed,
        parentTaskId:
          parsed.parentTaskId === undefined
            ? undefined
            : parsed.parentTaskId === null
              ? null
              : asTaskId(parsed.parentTaskId),
        projectId:
          parsed.projectId === undefined
            ? undefined
            : parsed.projectId === null
              ? null
              : asProjectId(parsed.projectId),
      });
    },
  };

  const reopenTask: ToolDefinition = {
    id: "reopenTask",
    version: DEFAULT_TOOL_SCHEMA_VERSION,
    description: "Reopen a completed, non-trashed task back to TODO status.",
    inputSchema: reopenTaskToolSchema,
    requiredPermissions: ["task:reopen"],
    allowedAgents: ["task-agent"],
    isMutating: true,
    isDestructive: false,
    idempotent: true,
    async execute(input, ctx) {
      const serviceContext = createServiceContext({
        identity: ctx.identity,
        requestId: ctx.requestId,
        timezone: ctx.timezone,
      });
      const parsed = reopenTaskToolSchema.parse(input);
      return deps.taskService.reopen(
        serviceContext,
        asTaskId(parsed.taskId),
        parsed.expectedVersion !== undefined
          ? { expectedVersion: parsed.expectedVersion }
          : undefined,
      );
    },
  };

  const restoreTask: ToolDefinition = {
    id: "restoreTask",
    version: DEFAULT_TOOL_SCHEMA_VERSION,
    description: "Restore a soft-deleted task from Trash back to active state.",
    inputSchema: restoreTaskToolSchema,
    requiredPermissions: ["task:restore"],
    allowedAgents: ["task-agent"],
    isMutating: true,
    isDestructive: false,
    idempotent: false,
    async execute(input, ctx) {
      const serviceContext = createServiceContext({
        identity: ctx.identity,
        requestId: ctx.requestId,
        timezone: ctx.timezone,
      });
      const parsed = restoreTaskToolSchema.parse(input);
      return deps.taskService.restore(serviceContext, asTaskId(parsed.taskId));
    },
  };

  /**
   * OD-013 (Option A): Exclusively registered to priority-agent, scoped solely to priority (+ optional expectedVersion).
   */
  const updateTaskPriority: ToolDefinition = {
    id: "updateTaskPriority",
    version: DEFAULT_TOOL_SCHEMA_VERSION,
    description: "Update only the priority level (LOW, MEDIUM, HIGH, URGENT) of a task.",
    inputSchema: updateTaskPriorityToolSchema,
    requiredPermissions: ["task:priority:update"],
    allowedAgents: ["priority-agent"],
    isMutating: true,
    isDestructive: false,
    idempotent: false,
    async execute(input, ctx) {
      const serviceContext = createServiceContext({
        identity: ctx.identity,
        requestId: ctx.requestId,
        timezone: ctx.timezone,
      });
      const parsed = updateTaskPriorityToolSchema.parse(input);
      return deps.taskService.update(
        serviceContext,
        asTaskId(parsed.taskId),
        { priority: parsed.priority },
        parsed.expectedVersion !== undefined
          ? { expectedVersion: parsed.expectedVersion }
          : undefined,
      );
    },
  };

  return [
    createTask,
    getAllTasks,
    getTaskById,
    updateTask,
    deleteTask,
    completeTask,
    getPendingTasks,
    reopenTask,
    restoreTask,
    updateTaskPriority,
  ];
}
