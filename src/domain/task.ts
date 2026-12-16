import {
  assertValidIsoTimestamp,
  DomainInvariantError,
  type OwnerId,
  type ProjectId,
  type TaskId,
} from "./ids";

export const TASK_STATUSES = ["TODO", "IN_PROGRESS", "BLOCKED", "COMPLETED"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export const DEFAULT_TASK_PRIORITY: TaskPriority = "MEDIUM";

export const TASK_VIEW_FILTERS = [
  "inbox",
  "today",
  "upcoming",
  "all",
  "completed",
  "trash",
] as const;
export type TaskViewFilter = (typeof TASK_VIEW_FILTERS)[number];

export const TASK_SORT_FIELDS = ["createdAt", "updatedAt", "dueAt", "priority", "title"] as const;
export type TaskSortField = (typeof TASK_SORT_FIELDS)[number];

export const MAX_TASK_TITLE_LENGTH = 200;
export const MAX_TASK_DESCRIPTION_LENGTH = 10_000;

export interface Task {
  readonly id: TaskId;
  readonly ownerId: OwnerId;
  readonly parentTaskId: TaskId | null;
  readonly projectId: ProjectId | null;
  readonly title: string;
  readonly description: string | null;
  readonly status: TaskStatus;
  readonly priority: TaskPriority;
  readonly dueAt: string | null;
  readonly scheduledStartAt: string | null;
  readonly scheduledEndAt: string | null;
  readonly completedAt: string | null;
  readonly deletedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly version: number;
}

export interface CreateTaskEntityInput {
  readonly id: TaskId;
  readonly ownerId: OwnerId;
  readonly parentTaskId?: TaskId | null;
  readonly projectId?: ProjectId | null;
  readonly title: string;
  readonly description?: string | null;
  readonly status?: TaskStatus;
  readonly priority?: TaskPriority;
  readonly dueAt?: string | null;
  readonly scheduledStartAt?: string | null;
  readonly scheduledEndAt?: string | null;
  readonly nowIso: string;
}

export interface UpdateTaskEntityPatch {
  readonly parentTaskId?: TaskId | null;
  readonly projectId?: ProjectId | null;
  readonly title?: string;
  readonly description?: string | null;
  readonly status?: TaskStatus;
  readonly priority?: TaskPriority;
  readonly dueAt?: string | null;
  readonly scheduledStartAt?: string | null;
  readonly scheduledEndAt?: string | null;
}

function normalizeTaskTitle(title: string): string {
  if (typeof title !== "string") {
    throw new DomainInvariantError("VALIDATION_ERROR", "Task title must be a string.");
  }
  const trimmed = title.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_TASK_TITLE_LENGTH) {
    throw new DomainInvariantError(
      "VALIDATION_ERROR",
      `Task title must be between 1 and ${MAX_TASK_TITLE_LENGTH} characters.`,
    );
  }
  return trimmed;
}

function normalizeTaskDescription(description: string | null | undefined): string | null {
  if (description === undefined || description === null) {
    return null;
  }
  if (typeof description !== "string") {
    throw new DomainInvariantError("VALIDATION_ERROR", "Task description must be a string.");
  }
  if (description.length > MAX_TASK_DESCRIPTION_LENGTH) {
    throw new DomainInvariantError(
      "VALIDATION_ERROR",
      `Task description must not exceed ${MAX_TASK_DESCRIPTION_LENGTH} characters.`,
    );
  }
  return description;
}

function assertValidTaskStatus(status: TaskStatus): TaskStatus {
  if (!TASK_STATUSES.includes(status)) {
    throw new DomainInvariantError(
      "VALIDATION_ERROR",
      `Unsupported task status: ${String(status)}.`,
    );
  }
  return status;
}

function assertValidTaskPriority(priority: TaskPriority): TaskPriority {
  if (!TASK_PRIORITIES.includes(priority)) {
    throw new DomainInvariantError(
      "VALIDATION_ERROR",
      `Unsupported task priority: ${String(priority)}.`,
    );
  }
  return priority;
}

function assertNonSelfParent(taskId: TaskId, parentTaskId: TaskId | null): void {
  if (parentTaskId !== null && parentTaskId === taskId) {
    throw new DomainInvariantError("VALIDATION_ERROR", "A task cannot be its own parent.");
  }
}

function normalizeOptionalIso(value: string | null | undefined, fieldName: string): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  return assertValidIsoTimestamp(value, fieldName);
}

function assertScheduledRangeOrder(
  scheduledStartAt: string | null,
  scheduledEndAt: string | null,
): void {
  if (
    scheduledStartAt !== null &&
    scheduledEndAt !== null &&
    Date.parse(scheduledStartAt) > Date.parse(scheduledEndAt)
  ) {
    throw new DomainInvariantError(
      "VALIDATION_ERROR",
      "scheduledStartAt must be less than or equal to scheduledEndAt.",
    );
  }
}

/**
 * Constructs a validated Task domain entity enforcing status, priority, parentTaskId, and schedule invariants.
 */
export function createTaskEntity(input: CreateTaskEntityInput): Task {
  const nowIso = assertValidIsoTimestamp(input.nowIso, "nowIso");
  const parentTaskId = input.parentTaskId ?? null;
  assertNonSelfParent(input.id, parentTaskId);

  const status = assertValidTaskStatus(input.status ?? "TODO");
  const priority = assertValidTaskPriority(input.priority ?? DEFAULT_TASK_PRIORITY);
  const dueAt = normalizeOptionalIso(input.dueAt, "dueAt");
  const scheduledStartAt = normalizeOptionalIso(input.scheduledStartAt, "scheduledStartAt");
  const scheduledEndAt = normalizeOptionalIso(input.scheduledEndAt, "scheduledEndAt");
  assertScheduledRangeOrder(scheduledStartAt, scheduledEndAt);

  return {
    id: input.id,
    ownerId: input.ownerId,
    parentTaskId,
    projectId: input.projectId ?? null,
    title: normalizeTaskTitle(input.title),
    description: normalizeTaskDescription(input.description),
    status,
    priority,
    dueAt,
    scheduledStartAt,
    scheduledEndAt,
    completedAt: status === "COMPLETED" ? nowIso : null,
    deletedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    version: 1,
  };
}

/**
 * Applies a lifecycle status transition on an active (non-trashed) task and maintains completedAt.
 */
export function transitionTaskStatus(task: Task, nextStatus: TaskStatus, nowIso: string): Task {
  if (task.deletedAt !== null) {
    throw new DomainInvariantError(
      "CONFLICT",
      "Cannot change status of a trashed task; restore it first.",
    );
  }
  const validNow = assertValidIsoTimestamp(nowIso, "nowIso");
  const validStatus = assertValidTaskStatus(nextStatus);
  const completedAt =
    validStatus === "COMPLETED"
      ? task.status === "COMPLETED" && task.completedAt !== null
        ? task.completedAt
        : validNow
      : null;

  return {
    ...task,
    status: validStatus,
    completedAt,
    updatedAt: validNow,
    version: task.version + 1,
  };
}

/**
 * Applies validated field updates to an active (non-trashed) task.
 */
export function updateTaskDetails(task: Task, patch: UpdateTaskEntityPatch, nowIso: string): Task {
  if (task.deletedAt !== null) {
    throw new DomainInvariantError("CONFLICT", "Cannot modify a trashed task; restore it first.");
  }
  const validNow = assertValidIsoTimestamp(nowIso, "nowIso");

  const nextParentTaskId =
    patch.parentTaskId !== undefined ? patch.parentTaskId : task.parentTaskId;
  assertNonSelfParent(task.id, nextParentTaskId);

  const nextScheduledStartAt =
    patch.scheduledStartAt !== undefined
      ? normalizeOptionalIso(patch.scheduledStartAt, "scheduledStartAt")
      : task.scheduledStartAt;
  const nextScheduledEndAt =
    patch.scheduledEndAt !== undefined
      ? normalizeOptionalIso(patch.scheduledEndAt, "scheduledEndAt")
      : task.scheduledEndAt;
  assertScheduledRangeOrder(nextScheduledStartAt, nextScheduledEndAt);

  const nextStatus = patch.status !== undefined ? assertValidTaskStatus(patch.status) : task.status;
  const nextCompletedAt =
    nextStatus === "COMPLETED"
      ? task.status === "COMPLETED" && task.completedAt !== null
        ? task.completedAt
        : validNow
      : null;

  return {
    ...task,
    parentTaskId: nextParentTaskId,
    projectId: patch.projectId !== undefined ? patch.projectId : task.projectId,
    title: patch.title !== undefined ? normalizeTaskTitle(patch.title) : task.title,
    description:
      patch.description !== undefined
        ? normalizeTaskDescription(patch.description)
        : task.description,
    status: nextStatus,
    priority:
      patch.priority !== undefined ? assertValidTaskPriority(patch.priority) : task.priority,
    dueAt: patch.dueAt !== undefined ? normalizeOptionalIso(patch.dueAt, "dueAt") : task.dueAt,
    scheduledStartAt: nextScheduledStartAt,
    scheduledEndAt: nextScheduledEndAt,
    completedAt: nextCompletedAt,
    updatedAt: validNow,
    version: task.version + 1,
  };
}

/**
 * Soft-deletes an active task into Trash while preserving its prior status and completedAt.
 */
export function softDeleteTask(task: Task, deletedAtIso: string): Task {
  if (task.deletedAt !== null) {
    throw new DomainInvariantError("CONFLICT", "Task is already in Trash.");
  }
  const validDeletedAt = assertValidIsoTimestamp(deletedAtIso, "deletedAtIso");
  return {
    ...task,
    deletedAt: validDeletedAt,
    updatedAt: validDeletedAt,
    version: task.version + 1,
  };
}

/**
 * Restores a trashed task back to active status.
 */
export function restoreTask(task: Task, updatedAtIso: string): Task {
  if (task.deletedAt === null) {
    throw new DomainInvariantError("CONFLICT", "Only trashed tasks can be restored.");
  }
  const validUpdatedAt = assertValidIsoTimestamp(updatedAtIso, "updatedAtIso");
  return {
    ...task,
    deletedAt: null,
    updatedAt: validUpdatedAt,
    version: task.version + 1,
  };
}

/**
 * Evaluates whether a task is overdue at `nowIso` per SRS FR-TASK-008.
 */
export function isTaskOverdue(task: Task, nowIso: string): boolean {
  const validNow = assertValidIsoTimestamp(nowIso, "nowIso");
  return (
    task.deletedAt === null &&
    task.status !== "COMPLETED" &&
    task.dueAt !== null &&
    Date.parse(task.dueAt) < Date.parse(validNow)
  );
}
