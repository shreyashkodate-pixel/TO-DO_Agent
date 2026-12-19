import {
  asPendingActionId,
  asProjectId,
  asTaskId,
  DomainInvariantError,
  type OwnerId,
  type ProjectId,
  type TaskId,
} from "@/domain/ids";
import type { TaskCountsSummary } from "@/domain/organization";
import type { TaskPriority, TaskSortField, TaskStatus, TaskViewFilter } from "@/domain/task";
import { ConflictError, NotFoundError, ValidationError } from "@/infrastructure/errors";
import type { Logger } from "@/infrastructure/logger";
import { interpretNaturalDate } from "@/lib/date-time";
import type { PurgeAuthorization, TaskRepository } from "@/repositories/task-repository";
import type { UnitOfWork } from "@/repositories/unit-of-work";
import {
  createTaskInputSchema,
  expectedVersionOptionSchema,
  getPendingTasksQuerySchema,
  taskListQuerySchema,
  updateTaskInputSchema,
} from "@/validation/task";
import {
  assertValidServiceContext,
  parseServiceInput,
  toTaskView,
  type ServiceClock,
  type ServiceContext,
  type TaskView,
} from "./service-context";

export interface TaskServiceDependencies {
  readonly taskRepository: TaskRepository;
  readonly unitOfWork: UnitOfWork;
  readonly clock: ServiceClock;
  readonly logger?: Logger;
}

export interface CreateTaskServiceInput {
  readonly title: string;
  readonly description?: string | null;
  readonly status?: TaskStatus;
  readonly priority?: TaskPriority;
  readonly parentTaskId?: TaskId | null;
  readonly projectId?: ProjectId | null;
  readonly dueAt?: string | null;
  readonly dueAtExpression?: string | null;
  readonly scheduledStartAt?: string | null;
  readonly scheduledEndAt?: string | null;
}

export interface UpdateTaskServiceInput {
  readonly title?: string;
  readonly description?: string | null;
  readonly status?: TaskStatus;
  readonly priority?: TaskPriority;
  readonly parentTaskId?: TaskId | null;
  readonly projectId?: ProjectId | null;
  readonly dueAt?: string | null;
  readonly dueAtExpression?: string | null;
  readonly scheduledStartAt?: string | null;
  readonly scheduledEndAt?: string | null;
}

export interface ListTasksServiceQuery {
  readonly view?: TaskViewFilter;
  readonly status?: TaskStatus;
  readonly excludeCompleted?: boolean;
  readonly priority?: TaskPriority;
  readonly search?: string;
  readonly dueBefore?: string;
  readonly dueAfter?: string;
  readonly parentTaskId?: TaskId | null;
  readonly projectId?: ProjectId | null;
  readonly tagId?: string;
  readonly sortBy?: TaskSortField;
  readonly sortOrder?: "asc" | "desc";
  readonly cursor?: string;
  readonly limit?: number;
}

export interface GetPendingTasksServiceQuery {
  readonly priority?: TaskPriority;
  readonly search?: string;
  readonly dueBefore?: string;
  readonly dueAfter?: string;
  readonly parentTaskId?: TaskId | null;
  readonly projectId?: ProjectId | null;
  readonly tagId?: string;
  readonly sortBy?: TaskSortField;
  readonly sortOrder?: "asc" | "desc";
  readonly cursor?: string;
  readonly limit?: number;
}

export interface TaskViewPage {
  readonly items: TaskView[];
  readonly nextCursor: string | null;
  readonly totalCount: number;
}

export interface TaskServiceOptions {
  readonly expectedVersion?: number;
}

function parseTaskId(rawId: TaskId): TaskId {
  try {
    return asTaskId(rawId);
  } catch (err) {
    if (err instanceof DomainInvariantError) {
      throw new ValidationError(err.message, err.details, err);
    }
    throw err;
  }
}

function resolveDueAtFromInputs(
  explicitDueAt: string | null | undefined,
  dueAtExpression: string | null | undefined,
  nowIso: string,
  timezone: string,
): string | null | undefined {
  if (dueAtExpression !== undefined) {
    if (dueAtExpression === null) {
      return null;
    }
    const interpreted = interpretNaturalDate(dueAtExpression, { nowIso, timezone });
    if (interpreted === null) {
      throw new ValidationError(
        `Unable to interpret natural-language due date expression: "${dueAtExpression}".`,
      );
    }
    return interpreted;
  }
  return explicitDueAt;
}

/**
 * Shared application service for P0 Task operations consumed by Traditional API routes and Agent tools.
 */
export class TaskService {
  private readonly taskRepository: TaskRepository;
  private readonly unitOfWork: UnitOfWork;
  private readonly clock: ServiceClock;
  private readonly logger: Logger | undefined;

  constructor(deps: TaskServiceDependencies) {
    this.taskRepository = deps.taskRepository;
    this.unitOfWork = deps.unitOfWork;
    this.clock = deps.clock;
    this.logger = deps.logger;
  }

  async create(ctx: ServiceContext, input: CreateTaskServiceInput): Promise<TaskView> {
    const { ownerId, timezone } = assertValidServiceContext(ctx);
    const parsed = parseServiceInput(
      createTaskInputSchema,
      input,
      "Invalid task creation payload.",
    );
    const nowIso = this.clock.nowIso();
    const resolvedDueAt = resolveDueAtFromInputs(
      parsed.dueAt,
      parsed.dueAtExpression,
      nowIso,
      timezone,
    );

    const created = await this.unitOfWork.runInTransaction(async () =>
      this.taskRepository.create(ownerId, {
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
        dueAt: resolvedDueAt,
        scheduledStartAt: parsed.scheduledStartAt,
        scheduledEndAt: parsed.scheduledEndAt,
        nowIso,
      }),
    );

    this.logger?.info("task.created", { ownerId, taskId: created.id });
    return toTaskView(created, nowIso);
  }

  async getById(
    ctx: ServiceContext,
    taskId: TaskId,
    options?: { readonly includeDeleted?: boolean },
  ): Promise<TaskView> {
    const { ownerId } = assertValidServiceContext(ctx);
    const validId = parseTaskId(taskId);
    const task = await this.taskRepository.findById(ownerId, validId, options);
    if (task === null) {
      throw new NotFoundError("Task was not found.");
    }
    return toTaskView(task, this.clock.nowIso());
  }

  async list(ctx: ServiceContext, query: ListTasksServiceQuery = {}): Promise<TaskViewPage> {
    const { ownerId, timezone } = assertValidServiceContext(ctx);
    const parsed = parseServiceInput(taskListQuerySchema, query, "Invalid task list query.");
    const nowIso = this.clock.nowIso();

    const page = await this.taskRepository.list(ownerId, {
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
      tagId: parsed.tagId,
      nowIso,
      timezone,
    });

    return {
      items: page.items.map((item) => toTaskView(item, nowIso)),
      nextCursor: page.nextCursor,
      totalCount: page.totalCount,
    };
  }

  async countSummary(ctx: ServiceContext): Promise<TaskCountsSummary> {
    const { ownerId, timezone } = assertValidServiceContext(ctx);
    return this.taskRepository.countSummary(ownerId, {
      nowIso: this.clock.nowIso(),
      timezone,
    });
  }

  async getPending(
    ctx: ServiceContext,
    query: GetPendingTasksServiceQuery = {},
  ): Promise<TaskViewPage> {
    const { ownerId, timezone } = assertValidServiceContext(ctx);
    const parsed = parseServiceInput(
      getPendingTasksQuerySchema,
      query,
      "Invalid pending tasks query.",
    );
    const nowIso = this.clock.nowIso();

    const page = await this.taskRepository.list(ownerId, {
      ...parsed,
      view: "all",
      excludeCompleted: true,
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
      tagId: parsed.tagId,
      nowIso,
      timezone,
    });

    return {
      items: page.items.map((item) => toTaskView(item, nowIso)),
      nextCursor: page.nextCursor,
      totalCount: page.totalCount,
    };
  }

  /**
   * Canonical Task update method accepting `expectedVersion` solely via `options`.
   */
  async update(
    ctx: ServiceContext,
    taskId: TaskId,
    patch: UpdateTaskServiceInput,
    options?: TaskServiceOptions,
  ): Promise<TaskView> {
    const { ownerId, timezone } = assertValidServiceContext(ctx);
    const validId = parseTaskId(taskId);
    const parsedPatch = parseServiceInput(
      updateTaskInputSchema,
      patch,
      "Invalid task update patch.",
    );
    const parsedOptions =
      options !== undefined
        ? parseServiceInput(expectedVersionOptionSchema, options, "Invalid task update options.")
        : undefined;

    const nowIso = this.clock.nowIso();
    const resolvedDueAt = resolveDueAtFromInputs(
      parsedPatch.dueAt,
      parsedPatch.dueAtExpression,
      nowIso,
      timezone,
    );

    const updated = await this.unitOfWork.runInTransaction(async () => {
      const result = await this.taskRepository.update(
        ownerId,
        validId,
        {
          title: parsedPatch.title,
          description: parsedPatch.description,
          status: parsedPatch.status,
          priority: parsedPatch.priority,
          parentTaskId:
            parsedPatch.parentTaskId === undefined
              ? undefined
              : parsedPatch.parentTaskId === null
                ? null
                : asTaskId(parsedPatch.parentTaskId),
          projectId:
            parsedPatch.projectId === undefined
              ? undefined
              : parsedPatch.projectId === null
                ? null
                : asProjectId(parsedPatch.projectId),
          dueAt: resolvedDueAt,
          scheduledStartAt: parsedPatch.scheduledStartAt,
          scheduledEndAt: parsedPatch.scheduledEndAt,
          updatedAt: nowIso,
        },
        parsedOptions,
      );
      if (result === null) {
        throw new NotFoundError("Task was not found.");
      }
      return result;
    });

    this.logger?.info("task.updated", { ownerId, taskId: updated.id, version: updated.version });
    return toTaskView(updated, nowIso);
  }

  /**
   * Idempotently marks a non-trashed task COMPLETED (OD-WP1C-02).
   */
  async complete(
    ctx: ServiceContext,
    taskId: TaskId,
    options?: TaskServiceOptions,
  ): Promise<TaskView> {
    const { ownerId } = assertValidServiceContext(ctx);
    const validId = parseTaskId(taskId);
    const parsedOptions =
      options !== undefined
        ? parseServiceInput(expectedVersionOptionSchema, options, "Invalid complete options.")
        : undefined;
    const nowIso = this.clock.nowIso();

    const completed = await this.unitOfWork.runInTransaction(async () => {
      const existing = await this.taskRepository.findById(ownerId, validId, {
        includeDeleted: true,
      });
      if (existing === null) {
        throw new NotFoundError("Task was not found.");
      }
      if (existing.deletedAt !== null) {
        throw new ConflictError("Cannot complete a trashed task; restore it first.");
      }
      if (
        parsedOptions?.expectedVersion !== undefined &&
        existing.version !== parsedOptions.expectedVersion
      ) {
        throw new ConflictError(
          `Optimistic concurrency conflict: expected version ${parsedOptions.expectedVersion}, found ${existing.version}.`,
        );
      }
      if (existing.status === "COMPLETED") {
        return existing;
      }

      const updated = await this.taskRepository.update(
        ownerId,
        validId,
        { status: "COMPLETED", updatedAt: nowIso },
        { expectedVersion: existing.version },
      );
      if (updated === null) {
        throw new NotFoundError("Task was not found.");
      }
      return updated;
    });

    return toTaskView(completed, nowIso);
  }

  /**
   * Idempotently reopens a non-trashed COMPLETED task to TODO (OD-WP1C-02).
   */
  async reopen(
    ctx: ServiceContext,
    taskId: TaskId,
    options?: TaskServiceOptions,
  ): Promise<TaskView> {
    const { ownerId } = assertValidServiceContext(ctx);
    const validId = parseTaskId(taskId);
    const parsedOptions =
      options !== undefined
        ? parseServiceInput(expectedVersionOptionSchema, options, "Invalid reopen options.")
        : undefined;
    const nowIso = this.clock.nowIso();

    const reopened = await this.unitOfWork.runInTransaction(async () => {
      const existing = await this.taskRepository.findById(ownerId, validId, {
        includeDeleted: true,
      });
      if (existing === null) {
        throw new NotFoundError("Task was not found.");
      }
      if (existing.deletedAt !== null) {
        throw new ConflictError("Cannot reopen a trashed task; restore it first.");
      }
      if (
        parsedOptions?.expectedVersion !== undefined &&
        existing.version !== parsedOptions.expectedVersion
      ) {
        throw new ConflictError(
          `Optimistic concurrency conflict: expected version ${parsedOptions.expectedVersion}, found ${existing.version}.`,
        );
      }
      if (existing.status !== "COMPLETED") {
        return existing;
      }

      const updated = await this.taskRepository.update(
        ownerId,
        validId,
        { status: "TODO", updatedAt: nowIso },
        { expectedVersion: existing.version },
      );
      if (updated === null) {
        throw new NotFoundError("Task was not found.");
      }
      return updated;
    });

    return toTaskView(reopened, nowIso);
  }

  async softDelete(ctx: ServiceContext, taskId: TaskId): Promise<TaskView> {
    const { ownerId } = assertValidServiceContext(ctx);
    const validId = parseTaskId(taskId);
    const nowIso = this.clock.nowIso();

    const deleted = await this.unitOfWork.runInTransaction(async () => {
      const result = await this.taskRepository.softDelete(ownerId, validId, nowIso);
      if (result === null) {
        throw new NotFoundError("Task was not found.");
      }
      return result;
    });

    this.logger?.info("task.soft_deleted", { ownerId, taskId: deleted.id });
    return toTaskView(deleted, nowIso);
  }

  async restore(ctx: ServiceContext, taskId: TaskId): Promise<TaskView> {
    const { ownerId } = assertValidServiceContext(ctx);
    const validId = parseTaskId(taskId);
    const nowIso = this.clock.nowIso();

    const restored = await this.unitOfWork.runInTransaction(async () => {
      const result = await this.taskRepository.restore(ownerId, validId, nowIso);
      if (result === null) {
        throw new NotFoundError("Task was not found.");
      }
      return result;
    });

    this.logger?.info("task.restored", { ownerId, taskId: restored.id });
    return toTaskView(restored, nowIso);
  }

  async purge(
    ctx: ServiceContext,
    taskId: TaskId,
    authorization: PurgeAuthorization,
  ): Promise<{ readonly purged: true; readonly taskId: TaskId }> {
    const { ownerId } = assertValidServiceContext(ctx);
    const validId = parseTaskId(taskId);
    let confirmedActionId;
    try {
      confirmedActionId = asPendingActionId(authorization?.confirmedActionId);
    } catch (err) {
      if (err instanceof DomainInvariantError) {
        throw new ValidationError(err.message, err.details, err);
      }
      throw err;
    }

    await this.unitOfWork.runInTransaction(async () => {
      const purged = await this.taskRepository.purge(ownerId, validId, {
        confirmedActionId,
      });
      if (!purged) {
        throw new NotFoundError("Task was not found.");
      }
    });

    this.logger?.info("task.purged", { ownerId, taskId: validId });
    return { purged: true, taskId: validId };
  }
}

export function createTaskService(deps: TaskServiceDependencies): TaskService {
  return new TaskService(deps);
}

export type TaskOwnerScope = OwnerId;
