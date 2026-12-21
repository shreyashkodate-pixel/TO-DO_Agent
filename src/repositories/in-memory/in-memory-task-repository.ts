import {
  asTaskId,
  assertValidIsoTimestamp,
  DomainInvariantError,
  type OwnerId,
  type TaskId,
} from "@/domain/ids";
import type { TaskCountsSummary, TaskTagLink } from "@/domain/organization";
import type { PendingAction } from "@/domain/pending-action";
import {
  createTaskEntity,
  restoreTask,
  softDeleteTask,
  TASK_SORT_FIELDS,
  TASK_VIEW_FILTERS,
  updateTaskDetails,
  type Task,
  type TaskPriority,
  type TaskSortField,
  type TaskViewFilter,
} from "@/domain/task";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/infrastructure/errors";
import {
  assertValidIanaTimezone,
  getTimezoneDayRange,
  getUpcomingRange,
  type UtcDateRange,
} from "@/lib/date-time";
import type {
  CreateTaskRecordInput,
  PurgeAuthorization,
  TaskListPage,
  TaskListQuery,
  TaskRepository,
  UpdateTaskRecordInput,
} from "../task-repository";
import type { InMemoryStore, StoreOperationContext } from "./in-memory-store";

const PRIORITY_RANK: Record<TaskPriority, number> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  URGENT: 4,
};

interface TaskCursorPayload {
  readonly v: 1;
  readonly sortBy: TaskSortField;
  readonly sortOrder: "asc" | "desc";
  readonly lastSortValue: string | number | null;
  readonly lastId: string;
}

export function mapDomainErrorToAppError(err: unknown): never {
  if (err instanceof DomainInvariantError) {
    if (err.code === "CONFLICT") {
      throw new ConflictError(err.message, err.details, err);
    }
    throw new ValidationError(err.message, err.details, err);
  }
  throw err;
}

function getTaskSortValue(task: Task, sortBy: TaskSortField): string | number | null {
  switch (sortBy) {
    case "createdAt":
      return task.createdAt;
    case "updatedAt":
      return task.updatedAt;
    case "dueAt":
      return task.dueAt;
    case "priority":
      return PRIORITY_RANK[task.priority];
    case "title":
      return task.title.toLowerCase();
  }
}

function compareSortValues(
  aVal: string | number | null,
  bVal: string | number | null,
  sortOrder: "asc" | "desc",
): number {
  if (aVal === null && bVal === null) {
    return 0;
  }
  if (aVal === null) {
    return 1;
  }
  if (bVal === null) {
    return -1;
  }

  let baseCmp = 0;
  if (typeof aVal === "number" && typeof bVal === "number") {
    baseCmp = aVal - bVal;
  } else {
    const aStr = String(aVal);
    const bStr = String(bVal);
    baseCmp = aStr < bStr ? -1 : aStr > bStr ? 1 : 0;
  }

  return sortOrder === "asc" ? baseCmp : -baseCmp;
}

function compareTasks(a: Task, b: Task, sortBy: TaskSortField, sortOrder: "asc" | "desc"): number {
  const primary = compareSortValues(
    getTaskSortValue(a, sortBy),
    getTaskSortValue(b, sortBy),
    sortOrder,
  );
  if (primary !== 0) {
    return primary;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function encodeTaskCursor(payload: TaskCursorPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function decodeTaskCursor(
  rawCursor: string,
  expectedSortBy: TaskSortField,
  expectedSortOrder: "asc" | "desc",
): TaskCursorPayload {
  try {
    const decoded = JSON.parse(Buffer.from(rawCursor, "base64url").toString("utf8")) as unknown;
    if (typeof decoded !== "object" || decoded === null) {
      throw new ValidationError("Invalid pagination cursor.");
    }
    const obj = decoded as Record<string, unknown>;
    if (
      obj.v !== 1 ||
      obj.sortBy !== expectedSortBy ||
      obj.sortOrder !== expectedSortOrder ||
      typeof obj.lastId !== "string" ||
      obj.lastId.length === 0
    ) {
      throw new ValidationError("Pagination cursor does not match query sort parameters.");
    }
    const lastSortValue = obj.lastSortValue;
    if (
      lastSortValue !== null &&
      typeof lastSortValue !== "string" &&
      typeof lastSortValue !== "number"
    ) {
      throw new ValidationError("Invalid pagination cursor value.");
    }
    return {
      v: 1,
      sortBy: expectedSortBy,
      sortOrder: expectedSortOrder,
      lastSortValue,
      lastId: obj.lastId,
    };
  } catch (err) {
    if (err instanceof ValidationError) {
      throw err;
    }
    throw new ValidationError("Malformed pagination cursor.");
  }
}

function isIsoInRange(iso: string | null, range: UtcDateRange): boolean {
  if (iso === null) {
    return false;
  }
  const ms = Date.parse(iso);
  return ms >= Date.parse(range.startUtcIso) && ms < Date.parse(range.endExclusiveUtcIso);
}

function assertOwnedParentTask(
  ctx: StoreOperationContext,
  ownerId: OwnerId,
  parentTaskId: TaskId | null | undefined,
  selfTaskId?: TaskId,
): void {
  if (parentTaskId === undefined || parentTaskId === null) {
    return;
  }
  if (selfTaskId !== undefined && parentTaskId === selfTaskId) {
    throw new ValidationError("A task cannot be its own parent.");
  }
  const parent = ctx.getRecord<Task>("tasks", parentTaskId);
  if (parent === null || parent.ownerId !== ownerId) {
    throw new NotFoundError("Parent task was not found.");
  }
}

/**
 * Deterministic owner-scoped in-memory TaskRepository with MVCC snapshot queries and confirmation-protected purge.
 */
export class InMemoryTaskRepository implements TaskRepository {
  private readonly store: InMemoryStore;

  constructor(store: InMemoryStore) {
    this.store = store;
  }

  async create(ownerId: OwnerId, input: CreateTaskRecordInput): Promise<Task> {
    return this.store.executeScoped((ctx) => {
      assertOwnedParentTask(ctx, ownerId, input.parentTaskId);
      const taskId = asTaskId(this.store.nextId());
      const nowIso = input.nowIso ?? this.store.nowIso();

      let task: Task;
      try {
        task = createTaskEntity({
          id: taskId,
          ownerId,
          parentTaskId: input.parentTaskId,
          projectId: input.projectId,
          title: input.title,
          description: input.description,
          status: input.status,
          priority: input.priority,
          dueAt: input.dueAt,
          scheduledStartAt: input.scheduledStartAt,
          scheduledEndAt: input.scheduledEndAt,
          nowIso,
        });
      } catch (err) {
        mapDomainErrorToAppError(err);
      }

      ctx.setRecord("tasks", task.id, task);
      return structuredClone(task);
    });
  }

  async countSummary(
    ownerId: OwnerId,
    options: { readonly nowIso?: string; readonly timezone?: string } = {},
  ): Promise<TaskCountsSummary> {
    const timezone = options.timezone ?? "UTC";
    try {
      assertValidIanaTimezone(timezone);
    } catch (err) {
      throw new ValidationError(err instanceof Error ? err.message : "Invalid timezone.");
    }
    const nowIso = options.nowIso ?? this.store.nowIso();
    const todayRange = getTimezoneDayRange(nowIso, timezone);
    const upcomingRange = getUpcomingRange(nowIso, timezone, 7);

    return this.store.executeScoped((ctx) => {
      const ownerTasks = ctx.listRecords<Task>("tasks", (t) => t.ownerId === ownerId);
      let today = 0;
      let upcoming = 0;
      let inbox = 0;
      let activeTotal = 0;
      let completed = 0;
      let trash = 0;
      const byList: Record<string, number> = {};

      for (const t of ownerTasks) {
        if (t.deletedAt !== null) {
          trash += 1;
          continue;
        }
        activeTotal += 1;
        if (t.status === "COMPLETED") {
          completed += 1;
          continue;
        }
        if (t.dueAt === null && t.scheduledStartAt === null) {
          inbox += 1;
        }
        if (isIsoInRange(t.dueAt, todayRange) || isIsoInRange(t.scheduledStartAt, todayRange)) {
          today += 1;
        }
        if (
          isIsoInRange(t.dueAt, upcomingRange) ||
          isIsoInRange(t.scheduledStartAt, upcomingRange)
        ) {
          upcoming += 1;
        }
        if (t.projectId !== null) {
          byList[t.projectId] = (byList[t.projectId] ?? 0) + 1;
        }
      }

      return {
        today,
        upcoming,
        inbox,
        tasks: activeTotal,
        completed,
        trash,
        byList,
      };
    });
  }

  async findById(
    ownerId: OwnerId,
    taskId: TaskId,
    options?: { readonly includeDeleted?: boolean },
  ): Promise<Task | null> {
    return this.store.executeScoped((ctx) => {
      const task = ctx.getRecord<Task>("tasks", taskId);
      if (task === null || task.ownerId !== ownerId) {
        return null;
      }
      if (!options?.includeDeleted && task.deletedAt !== null) {
        return null;
      }
      return task;
    });
  }

  async list(ownerId: OwnerId, query: TaskListQuery = {}): Promise<TaskListPage> {
    const view: TaskViewFilter = query.view ?? "all";
    if (!TASK_VIEW_FILTERS.includes(view)) {
      throw new ValidationError(`Unsupported task view filter: ${String(view)}.`);
    }

    const sortBy: TaskSortField = query.sortBy ?? "createdAt";
    if (!TASK_SORT_FIELDS.includes(sortBy)) {
      throw new ValidationError(`Unsupported task sort field: ${String(sortBy)}.`);
    }

    const sortOrder: "asc" | "desc" = query.sortOrder ?? "desc";
    if (sortOrder !== "asc" && sortOrder !== "desc") {
      throw new ValidationError(`Unsupported sortOrder: ${String(sortOrder)}.`);
    }

    const limit = query.limit ?? 20;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new ValidationError("Pagination limit must be an integer between 1 and 100.");
    }

    let dueBeforeMs: number | null = null;
    let dueAfterMs: number | null = null;
    let todayRange: UtcDateRange | null = null;
    let upcomingRange: UtcDateRange | null = null;

    try {
      if (query.dueBefore !== undefined) {
        dueBeforeMs = Date.parse(assertValidIsoTimestamp(query.dueBefore, "dueBefore"));
      }
      if (query.dueAfter !== undefined) {
        dueAfterMs = Date.parse(assertValidIsoTimestamp(query.dueAfter, "dueAfter"));
      }
      if (view === "today" || view === "upcoming") {
        const tz = assertValidIanaTimezone(query.timezone ?? "UTC");
        const nowIso = assertValidIsoTimestamp(query.nowIso ?? this.store.nowIso(), "nowIso");
        if (view === "today") {
          todayRange = getTimezoneDayRange(nowIso, tz);
        } else {
          upcomingRange = getUpcomingRange(nowIso, tz, 7);
        }
      }
    } catch (err) {
      mapDomainErrorToAppError(err);
    }

    const cursorPayload =
      query.cursor !== undefined ? decodeTaskCursor(query.cursor, sortBy, sortOrder) : null;

    const searchNormalized =
      query.search !== undefined && query.search.trim().length > 0
        ? query.search.trim().toLowerCase()
        : null;

    const predicate = (record: Task): boolean => {
      if (record.ownerId !== ownerId) {
        return false;
      }

      if (view === "trash") {
        if (record.deletedAt === null) {
          return false;
        }
      } else {
        if (record.deletedAt !== null) {
          return false;
        }
        if (view === "completed" && record.status !== "COMPLETED") {
          return false;
        }
        if (
          view === "inbox" &&
          (record.status === "COMPLETED" ||
            record.dueAt !== null ||
            record.scheduledStartAt !== null)
        ) {
          return false;
        }
        if (view === "today" && todayRange !== null) {
          if (
            record.status === "COMPLETED" ||
            (!isIsoInRange(record.dueAt, todayRange) &&
              !isIsoInRange(record.scheduledStartAt, todayRange))
          ) {
            return false;
          }
        }
        if (view === "upcoming" && upcomingRange !== null) {
          if (
            record.status === "COMPLETED" ||
            (!isIsoInRange(record.dueAt, upcomingRange) &&
              !isIsoInRange(record.scheduledStartAt, upcomingRange))
          ) {
            return false;
          }
        }
      }

      if (query.status !== undefined && record.status !== query.status) {
        return false;
      }
      if (query.excludeCompleted === true && record.status === "COMPLETED") {
        return false;
      }
      if (query.priority !== undefined && record.priority !== query.priority) {
        return false;
      }
      if (query.parentTaskId !== undefined && record.parentTaskId !== query.parentTaskId) {
        return false;
      }
      if (query.projectId !== undefined && record.projectId !== query.projectId) {
        return false;
      }
      if (dueBeforeMs !== null) {
        if (record.dueAt === null || Date.parse(record.dueAt) > dueBeforeMs) {
          return false;
        }
      }
      if (dueAfterMs !== null) {
        if (record.dueAt === null || Date.parse(record.dueAt) < dueAfterMs) {
          return false;
        }
      }
      if (searchNormalized !== null) {
        const titleMatches = record.title.toLowerCase().includes(searchNormalized);
        const descMatches =
          record.description !== null &&
          record.description.toLowerCase().includes(searchNormalized);
        if (!titleMatches && !descMatches) {
          return false;
        }
      }
      return true;
    };

    return this.store.executeScoped((ctx) => {
      let taggedTaskIds: Set<string> | null = null;
      if (query.tagId !== undefined) {
        const links = ctx.listRecords<TaskTagLink>(
          "taskTags",
          (l) => l.ownerId === ownerId && l.tagId === query.tagId,
        );
        taggedTaskIds = new Set(links.map((l) => l.taskId));
      }
      const matched = ctx.listRecords<Task>(
        "tasks",
        (record) => predicate(record) && (taggedTaskIds === null || taggedTaskIds.has(record.id)),
      );
      matched.sort((a, b) => compareTasks(a, b, sortBy, sortOrder));

      let afterCursor = matched;
      if (cursorPayload !== null) {
        afterCursor = matched.filter((item) => {
          const primaryCmp = compareSortValues(
            getTaskSortValue(item, sortBy),
            cursorPayload.lastSortValue,
            sortOrder,
          );
          if (primaryCmp !== 0) {
            return primaryCmp > 0;
          }
          return item.id > cursorPayload.lastId;
        });
      }

      const items = afterCursor.slice(0, limit);
      const hasMore = afterCursor.length > limit;
      const lastItem = items[items.length - 1];
      const nextCursor =
        hasMore && lastItem !== undefined
          ? encodeTaskCursor({
              v: 1,
              sortBy,
              sortOrder,
              lastSortValue: getTaskSortValue(lastItem, sortBy),
              lastId: lastItem.id,
            })
          : null;

      return {
        items,
        nextCursor,
        totalCount: matched.length,
      };
    });
  }

  async update(
    ownerId: OwnerId,
    taskId: TaskId,
    patch: UpdateTaskRecordInput,
    options?: { readonly expectedVersion?: number },
  ): Promise<Task | null> {
    return this.store.executeScoped((ctx) => {
      const existing = ctx.getRecord<Task>("tasks", taskId);
      if (existing === null || existing.ownerId !== ownerId) {
        return null;
      }

      if (options?.expectedVersion !== undefined && existing.version !== options.expectedVersion) {
        throw new ConflictError(
          `Optimistic concurrency conflict: expected version ${options.expectedVersion}, found ${existing.version}.`,
        );
      }

      if (patch.parentTaskId !== undefined) {
        assertOwnedParentTask(ctx, ownerId, patch.parentTaskId, taskId);
      }

      let updated: Task;
      try {
        updated = updateTaskDetails(existing, patch, patch.updatedAt ?? this.store.nowIso());
      } catch (err) {
        mapDomainErrorToAppError(err);
      }

      ctx.setRecord("tasks", taskId, updated);
      return structuredClone(updated);
    });
  }

  async softDelete(ownerId: OwnerId, taskId: TaskId, deletedAt: string): Promise<Task | null> {
    return this.store.executeScoped((ctx) => {
      const existing = ctx.getRecord<Task>("tasks", taskId);
      if (existing === null || existing.ownerId !== ownerId) {
        return null;
      }

      let updated: Task;
      try {
        updated = softDeleteTask(existing, deletedAt);
      } catch (err) {
        mapDomainErrorToAppError(err);
      }

      ctx.setRecord("tasks", taskId, updated);
      return structuredClone(updated);
    });
  }

  async restore(ownerId: OwnerId, taskId: TaskId, updatedAt: string): Promise<Task | null> {
    return this.store.executeScoped((ctx) => {
      const existing = ctx.getRecord<Task>("tasks", taskId);
      if (existing === null || existing.ownerId !== ownerId) {
        return null;
      }

      let updated: Task;
      try {
        updated = restoreTask(existing, updatedAt);
      } catch (err) {
        mapDomainErrorToAppError(err);
      }

      ctx.setRecord("tasks", taskId, updated);
      return structuredClone(updated);
    });
  }

  async purge(
    ownerId: OwnerId,
    taskId: TaskId,
    authorization: PurgeAuthorization,
  ): Promise<boolean> {
    return this.store.executeScoped((ctx) => {
      const existing = ctx.getRecord<Task>("tasks", taskId);
      if (existing === null || existing.ownerId !== ownerId) {
        return false;
      }

      if (existing.deletedAt === null) {
        throw new ConflictError(
          "Permanent purge requires the task to be soft-deleted in Trash first.",
        );
      }

      if (
        authorization === undefined ||
        authorization === null ||
        typeof authorization.confirmedActionId !== "string" ||
        authorization.confirmedActionId.trim().length === 0
      ) {
        throw new ForbiddenError("Permanent purge requires a verified TASK_PURGE confirmation.");
      }

      const action = ctx.getRecord<PendingAction>(
        "pendingActions",
        authorization.confirmedActionId,
      );
      if (action === null || action.ownerId !== ownerId) {
        throw new ForbiddenError(
          "Purge authorization does not match an owned TASK_PURGE confirmation.",
        );
      }
      if (
        action.actionType !== "TASK_PURGE" ||
        action.resourceType !== "task" ||
        action.resourceId !== taskId
      ) {
        throw new ForbiddenError(
          "Confirmation proof does not authorize permanent purge of this task.",
        );
      }
      if (action.status !== "CONFIRMED") {
        throw new ConflictError(
          `Purge confirmation must be in CONFIRMED status (found ${action.status}).`,
        );
      }

      ctx.deleteRecord("tasks", taskId);
      return true;
    });
  }
}
