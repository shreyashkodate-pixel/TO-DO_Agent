import type { OwnerId, PendingActionId, ProjectId, TaskId } from "@/domain/ids";
import type { TaskCountsSummary } from "@/domain/organization";
import type { Task, TaskPriority, TaskSortField, TaskStatus, TaskViewFilter } from "@/domain/task";

export interface CreateTaskRecordInput {
  readonly title: string;
  readonly description?: string | null;
  readonly status?: TaskStatus;
  readonly priority?: TaskPriority;
  readonly parentTaskId?: TaskId | null;
  readonly projectId?: ProjectId | null;
  readonly dueAt?: string | null;
  readonly scheduledStartAt?: string | null;
  readonly scheduledEndAt?: string | null;
  readonly nowIso?: string;
}

export interface UpdateTaskRecordInput {
  readonly parentTaskId?: TaskId | null;
  readonly projectId?: ProjectId | null;
  readonly title?: string;
  readonly description?: string | null;
  readonly status?: TaskStatus;
  readonly priority?: TaskPriority;
  readonly dueAt?: string | null;
  readonly scheduledStartAt?: string | null;
  readonly scheduledEndAt?: string | null;
  readonly updatedAt?: string;
}

export interface TaskListQuery {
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
  readonly nowIso?: string;
  readonly timezone?: string;
}

export interface TaskListPage {
  readonly items: Task[];
  readonly nextCursor: string | null;
  readonly totalCount: number;
}

export interface PurgeAuthorization {
  readonly confirmedActionId: PendingActionId;
}

/**
 * Owner-scoped Task persistence contract with MVCC snapshot queries, soft-delete/restore, and confirmation-protected purge.
 */
export interface TaskRepository {
  create(ownerId: OwnerId, input: CreateTaskRecordInput): Promise<Task>;
  findById(
    ownerId: OwnerId,
    taskId: TaskId,
    options?: { readonly includeDeleted?: boolean },
  ): Promise<Task | null>;
  list(ownerId: OwnerId, query?: TaskListQuery): Promise<TaskListPage>;
  countSummary(
    ownerId: OwnerId,
    options?: { readonly nowIso?: string; readonly timezone?: string },
  ): Promise<TaskCountsSummary>;
  update(
    ownerId: OwnerId,
    taskId: TaskId,
    patch: UpdateTaskRecordInput,
    options?: { readonly expectedVersion?: number },
  ): Promise<Task | null>;
  softDelete(ownerId: OwnerId, taskId: TaskId, deletedAt: string): Promise<Task | null>;
  restore(ownerId: OwnerId, taskId: TaskId, updatedAt: string): Promise<Task | null>;
  purge(ownerId: OwnerId, taskId: TaskId, authorization: PurgeAuthorization): Promise<boolean>;
}
