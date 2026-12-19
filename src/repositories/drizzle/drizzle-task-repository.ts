import { randomUUID } from "node:crypto";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  asOwnerId,
  asProjectId,
  asTaskId,
  assertValidIsoTimestamp,
  type OwnerId,
  type TaskId,
} from "@/domain/ids";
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
import {
  isValidUuid,
  mapDomainErrorToAppError,
  PostgresOwnerScope,
  toNullableUtcIso,
  toUtcIso,
} from "./pg-scope";
import type { TaskCountsSummary } from "@/domain/organization";
import { pendingActions, tasks, taskTags } from "./schema";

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

type TaskRow = typeof tasks.$inferSelect;

function toDomainTask(row: TaskRow): Task {
  return {
    id: asTaskId(row.id),
    ownerId: asOwnerId(row.ownerId),
    parentTaskId: row.parentTaskId !== null ? asTaskId(row.parentTaskId) : null,
    projectId: row.projectId !== null ? asProjectId(row.projectId) : null,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    dueAt: toNullableUtcIso(row.dueAt),
    scheduledStartAt: toNullableUtcIso(row.scheduledStartAt),
    scheduledEndAt: toNullableUtcIso(row.scheduledEndAt),
    completedAt: toNullableUtcIso(row.completedAt),
    deletedAt: toNullableUtcIso(row.deletedAt),
    createdAt: toUtcIso(row.createdAt),
    updatedAt: toUtcIso(row.updatedAt),
    version: row.version,
  };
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

function priorityRankExpr(): SQL<number> {
  return sql<number>`CASE ${tasks.priority}
    WHEN 'LOW' THEN 1
    WHEN 'MEDIUM' THEN 2
    WHEN 'HIGH' THEN 3
    WHEN 'URGENT' THEN 4
  END`;
}

function normalizedTitleExpr(): SQL<string> {
  return sql<string>`LOWER(${tasks.title}) COLLATE "C"`;
}

function buildOrderByClauses(sortBy: TaskSortField, sortOrder: "asc" | "desc") {
  const dir = sortOrder === "asc" ? asc : desc;
  switch (sortBy) {
    case "createdAt":
      return [dir(tasks.createdAt), asc(tasks.id)];
    case "updatedAt":
      return [dir(tasks.updatedAt), asc(tasks.id)];
    case "dueAt":
      return [
        sortOrder === "asc"
          ? sql`${tasks.dueAt} ASC NULLS LAST`
          : sql`${tasks.dueAt} DESC NULLS LAST`,
        asc(tasks.id),
      ];
    case "priority": {
      const rank = priorityRankExpr();
      return [sortOrder === "asc" ? asc(rank) : desc(rank), asc(tasks.id)];
    }
    case "title": {
      const titleLower = normalizedTitleExpr();
      return [sortOrder === "asc" ? asc(titleLower) : desc(titleLower), asc(tasks.id)];
    }
  }
}

function buildTimestampCursorCondition(
  column: typeof tasks.createdAt | typeof tasks.updatedAt | typeof tasks.dueAt,
  lastSortValue: string | number | null,
  lastId: string,
  sortOrder: "asc" | "desc",
  nullable: boolean,
): SQL | undefined {
  if (!isValidUuid(lastId)) {
    throw new ValidationError("Invalid pagination cursor task identifier.");
  }

  if (lastSortValue === null) {
    if (!nullable) {
      throw new ValidationError("Invalid null cursor value for non-nullable timestamp column.");
    }
    return and(isNull(column), gt(tasks.id, lastId));
  }

  if (typeof lastSortValue !== "string") {
    throw new ValidationError("Invalid timestamp cursor value.");
  }
  const cursorDate = new Date(assertValidIsoTimestamp(lastSortValue, "cursor.lastSortValue"));
  const cmpOp = sortOrder === "asc" ? gt : lt;

  if (nullable) {
    return or(
      isNull(column),
      cmpOp(column, cursorDate),
      and(eq(column, cursorDate), gt(tasks.id, lastId)),
    );
  }
  return or(cmpOp(column, cursorDate), and(eq(column, cursorDate), gt(tasks.id, lastId)));
}

function buildTaskCursorCondition(cursor: TaskCursorPayload): SQL | undefined {
  if (!isValidUuid(cursor.lastId)) {
    throw new ValidationError("Invalid pagination cursor task identifier.");
  }

  switch (cursor.sortBy) {
    case "createdAt":
      return buildTimestampCursorCondition(
        tasks.createdAt,
        cursor.lastSortValue,
        cursor.lastId,
        cursor.sortOrder,
        false,
      );
    case "updatedAt":
      return buildTimestampCursorCondition(
        tasks.updatedAt,
        cursor.lastSortValue,
        cursor.lastId,
        cursor.sortOrder,
        false,
      );
    case "dueAt":
      return buildTimestampCursorCondition(
        tasks.dueAt,
        cursor.lastSortValue,
        cursor.lastId,
        cursor.sortOrder,
        true,
      );
    case "priority": {
      if (typeof cursor.lastSortValue !== "number" || !Number.isInteger(cursor.lastSortValue)) {
        throw new ValidationError("Invalid priority cursor value.");
      }
      const rank = priorityRankExpr();
      const cmp =
        cursor.sortOrder === "asc"
          ? gt(rank, cursor.lastSortValue)
          : lt(rank, cursor.lastSortValue);
      return or(cmp, and(eq(rank, cursor.lastSortValue), gt(tasks.id, cursor.lastId)));
    }
    case "title": {
      if (typeof cursor.lastSortValue !== "string") {
        throw new ValidationError("Invalid title cursor value.");
      }
      const titleLower = normalizedTitleExpr();
      const cmp =
        cursor.sortOrder === "asc"
          ? sql`${titleLower} > ${cursor.lastSortValue} COLLATE "C"`
          : sql`${titleLower} < ${cursor.lastSortValue} COLLATE "C"`;
      return or(
        cmp,
        and(sql`${titleLower} = ${cursor.lastSortValue} COLLATE "C"`, gt(tasks.id, cursor.lastId)),
      );
    }
  }
}

function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, "\\$&");
}

function buildRangeOverlapClause(range: UtcDateRange): SQL | undefined {
  const start = new Date(range.startUtcIso);
  const end = new Date(range.endExclusiveUtcIso);
  return or(
    and(gte(tasks.dueAt, start), lt(tasks.dueAt, end)),
    and(gte(tasks.scheduledStartAt, start), lt(tasks.scheduledStartAt, end)),
  );
}

/**
 * Persistent PostgreSQL/Drizzle TaskRepository preserving Phase 1 views, NULLS LAST sorting,
 * IANA timezone boundaries, keyset cursor pagination, optimistic locking, and purge proof verification.
 */
export class DrizzleTaskRepository implements TaskRepository {
  private readonly scope: PostgresOwnerScope;

  constructor(scope: PostgresOwnerScope) {
    this.scope = scope;
  }

  async create(ownerId: OwnerId, input: CreateTaskRecordInput): Promise<Task> {
    if (
      input.parentTaskId !== undefined &&
      input.parentTaskId !== null &&
      !isValidUuid(input.parentTaskId)
    ) {
      throw new NotFoundError("Parent task was not found.");
    }

    const nowIso = input.nowIso ?? new Date().toISOString();
    const taskId = asTaskId(randomUUID());

    let entity: Task;
    try {
      entity = createTaskEntity({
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

    return this.scope.withOwner(ownerId, async (db) => {
      const [inserted] = await db
        .insert(tasks)
        .values({
          id: entity.id,
          ownerId: entity.ownerId,
          parentTaskId: entity.parentTaskId,
          projectId: entity.projectId,
          title: entity.title,
          description: entity.description,
          status: entity.status,
          priority: entity.priority,
          dueAt: entity.dueAt !== null ? new Date(entity.dueAt) : null,
          scheduledStartAt:
            entity.scheduledStartAt !== null ? new Date(entity.scheduledStartAt) : null,
          scheduledEndAt: entity.scheduledEndAt !== null ? new Date(entity.scheduledEndAt) : null,
          completedAt: entity.completedAt !== null ? new Date(entity.completedAt) : null,
          deletedAt: null,
          createdAt: new Date(entity.createdAt),
          updatedAt: new Date(entity.updatedAt),
          version: entity.version,
        })
        .returning();

      return toDomainTask(inserted!);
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
      throw mapDomainErrorToAppError(err);
    }
    const nowIso = options.nowIso ?? new Date().toISOString();
    const todayRange = getTimezoneDayRange(nowIso, timezone);
    const todayEndDate = new Date(todayRange.endExclusiveUtcIso);

    return this.scope.withOwner(ownerId, async (db) => {
      const [totals] = await db
        .select({
          today: sql<number>`count(*) FILTER (WHERE ${tasks.deletedAt} IS NULL AND ${tasks.status} <> 'COMPLETED' AND coalesce(${tasks.scheduledStartAt}, ${tasks.dueAt}) IS NOT NULL AND coalesce(${tasks.scheduledStartAt}, ${tasks.dueAt}) < ${todayEndDate})::integer`,
          upcoming: sql<number>`count(*) FILTER (WHERE ${tasks.deletedAt} IS NULL AND ${tasks.status} <> 'COMPLETED' AND coalesce(${tasks.scheduledStartAt}, ${tasks.dueAt}) IS NOT NULL)::integer`,
          inbox: sql<number>`count(*) FILTER (WHERE ${tasks.deletedAt} IS NULL AND ${tasks.status} <> 'COMPLETED' AND coalesce(${tasks.scheduledStartAt}, ${tasks.dueAt}) IS NULL)::integer`,
          tasks: sql<number>`count(*) FILTER (WHERE ${tasks.deletedAt} IS NULL)::integer`,
          completed: sql<number>`count(*) FILTER (WHERE ${tasks.deletedAt} IS NULL AND ${tasks.status} = 'COMPLETED')::integer`,
          trash: sql<number>`count(*) FILTER (WHERE ${tasks.deletedAt} IS NOT NULL)::integer`,
        })
        .from(tasks)
        .where(eq(tasks.ownerId, ownerId));

      const listRows = await db
        .select({
          projectId: tasks.projectId,
          count: sql<number>`count(*)::integer`,
        })
        .from(tasks)
        .where(
          and(
            eq(tasks.ownerId, ownerId),
            isNull(tasks.deletedAt),
            ne(tasks.status, "COMPLETED"),
            isNotNull(tasks.projectId),
          ),
        )
        .groupBy(tasks.projectId);

      const byList: Record<string, number> = {};
      for (const row of listRows) {
        if (row.projectId !== null) {
          byList[row.projectId] = row.count;
        }
      }

      return {
        today: totals?.today ?? 0,
        upcoming: totals?.upcoming ?? 0,
        inbox: totals?.inbox ?? 0,
        tasks: totals?.tasks ?? 0,
        completed: totals?.completed ?? 0,
        trash: totals?.trash ?? 0,
        byList,
      };
    });
  }

  async findById(
    ownerId: OwnerId,
    taskId: TaskId,
    options?: { readonly includeDeleted?: boolean },
  ): Promise<Task | null> {
    return this.scope.withOwner(ownerId, async (db, validOwnerId) => {
      if (!isValidUuid(taskId)) {
        return null;
      }

      const conditions: SQL[] = [eq(tasks.ownerId, validOwnerId), eq(tasks.id, taskId)];
      if (!options?.includeDeleted) {
        conditions.push(isNull(tasks.deletedAt));
      }

      const [row] = await db
        .select()
        .from(tasks)
        .where(and(...conditions))
        .limit(1);

      return row !== undefined ? toDomainTask(row) : null;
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

    let dueBeforeDate: Date | null = null;
    let dueAfterDate: Date | null = null;
    let todayRange: UtcDateRange | null = null;
    let upcomingRange: UtcDateRange | null = null;

    try {
      if (query.dueBefore !== undefined) {
        dueBeforeDate = new Date(assertValidIsoTimestamp(query.dueBefore, "dueBefore"));
      }
      if (query.dueAfter !== undefined) {
        dueAfterDate = new Date(assertValidIsoTimestamp(query.dueAfter, "dueAfter"));
      }
      if (view === "today" || view === "upcoming") {
        const tz = assertValidIanaTimezone(query.timezone ?? "UTC");
        const nowIso = assertValidIsoTimestamp(query.nowIso ?? new Date().toISOString(), "nowIso");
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
    const cursorCondition =
      cursorPayload !== null ? buildTaskCursorCondition(cursorPayload) : undefined;

    const searchNormalized =
      query.search !== undefined && query.search.trim().length > 0 ? query.search.trim() : null;

    return this.scope.withOwner(ownerId, async (db, validOwnerId) => {
      if (
        query.parentTaskId !== undefined &&
        query.parentTaskId !== null &&
        !isValidUuid(query.parentTaskId)
      ) {
        return { items: [], nextCursor: null, totalCount: 0 };
      }

      const baseConditions: SQL[] = [eq(tasks.ownerId, validOwnerId)];

      if (view === "trash") {
        baseConditions.push(isNotNull(tasks.deletedAt));
      } else {
        baseConditions.push(isNull(tasks.deletedAt));
        if (view === "completed") {
          baseConditions.push(eq(tasks.status, "COMPLETED"));
        } else if (view === "inbox") {
          baseConditions.push(
            ne(tasks.status, "COMPLETED"),
            isNull(tasks.dueAt),
            isNull(tasks.scheduledStartAt),
          );
        } else if (view === "today" && todayRange !== null) {
          const overlap = buildRangeOverlapClause(todayRange);
          baseConditions.push(ne(tasks.status, "COMPLETED"));
          if (overlap !== undefined) {
            baseConditions.push(overlap);
          }
        } else if (view === "upcoming" && upcomingRange !== null) {
          const overlap = buildRangeOverlapClause(upcomingRange);
          baseConditions.push(ne(tasks.status, "COMPLETED"));
          if (overlap !== undefined) {
            baseConditions.push(overlap);
          }
        }
      }

      if (query.status !== undefined) {
        baseConditions.push(eq(tasks.status, query.status));
      }
      if (query.excludeCompleted === true) {
        baseConditions.push(ne(tasks.status, "COMPLETED"));
      }
      if (query.priority !== undefined) {
        baseConditions.push(eq(tasks.priority, query.priority));
      }
      if (query.parentTaskId !== undefined) {
        baseConditions.push(
          query.parentTaskId === null
            ? isNull(tasks.parentTaskId)
            : eq(tasks.parentTaskId, query.parentTaskId),
        );
      }
      if (query.projectId !== undefined) {
        baseConditions.push(
          query.projectId === null ? isNull(tasks.projectId) : eq(tasks.projectId, query.projectId),
        );
      }
      if (query.tagId !== undefined) {
        if (!isValidUuid(query.tagId)) {
          return { items: [], nextCursor: null, totalCount: 0 };
        }
        baseConditions.push(
          sql`EXISTS (SELECT 1 FROM ${taskTags} WHERE ${taskTags.ownerId} = ${ownerId} AND ${taskTags.taskId} = ${tasks.id} AND ${taskTags.tagId} = ${query.tagId})`,
        );
      }
      if (dueBeforeDate !== null) {
        baseConditions.push(isNotNull(tasks.dueAt), lte(tasks.dueAt, dueBeforeDate));
      }
      if (dueAfterDate !== null) {
        baseConditions.push(isNotNull(tasks.dueAt), gte(tasks.dueAt, dueAfterDate));
      }
      if (searchNormalized !== null) {
        const pattern = `%${escapeLikePattern(searchNormalized)}%`;
        const searchCond = or(
          sql`${tasks.title} ILIKE ${pattern} ESCAPE '\\'`,
          and(isNotNull(tasks.description), sql`${tasks.description} ILIKE ${pattern} ESCAPE '\\'`),
        );
        if (searchCond !== undefined) {
          baseConditions.push(searchCond);
        }
      }

      const [countRow] = await db
        .select({ count: sql<number>`count(*)::integer` })
        .from(tasks)
        .where(and(...baseConditions));

      const pageConditions =
        cursorCondition !== undefined ? [...baseConditions, cursorCondition] : baseConditions;

      const rows = await db
        .select()
        .from(tasks)
        .where(and(...pageConditions))
        .orderBy(...buildOrderByClauses(sortBy, sortOrder))
        .limit(limit + 1);

      const hasMore = rows.length > limit;
      const items = rows.slice(0, limit).map(toDomainTask);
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
        totalCount: countRow?.count ?? 0,
      };
    });
  }

  async update(
    ownerId: OwnerId,
    taskId: TaskId,
    patch: UpdateTaskRecordInput,
    options?: { readonly expectedVersion?: number },
  ): Promise<Task | null> {
    return this.scope.withOwner(ownerId, async (db, validOwnerId) => {
      if (!isValidUuid(taskId)) {
        return null;
      }

      const [existingRow] = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.ownerId, validOwnerId), eq(tasks.id, taskId)))
        .for("update")
        .limit(1);

      if (existingRow === undefined) {
        return null;
      }

      const existing = toDomainTask(existingRow);

      if (options?.expectedVersion !== undefined && existing.version !== options.expectedVersion) {
        throw new ConflictError(
          `Optimistic concurrency conflict: expected version ${options.expectedVersion}, found ${existing.version}.`,
        );
      }

      if (patch.parentTaskId !== undefined && patch.parentTaskId !== null) {
        if (patch.parentTaskId === taskId) {
          throw new ValidationError("A task cannot be its own parent.");
        }
        if (!isValidUuid(patch.parentTaskId)) {
          throw new NotFoundError("Parent task was not found.");
        }
      }

      let updated: Task;
      try {
        updated = updateTaskDetails(existing, patch, patch.updatedAt ?? new Date().toISOString());
      } catch (err) {
        mapDomainErrorToAppError(err);
      }

      const [saved] = await db
        .update(tasks)
        .set({
          parentTaskId: updated.parentTaskId,
          projectId: updated.projectId,
          title: updated.title,
          description: updated.description,
          status: updated.status,
          priority: updated.priority,
          dueAt: updated.dueAt !== null ? new Date(updated.dueAt) : null,
          scheduledStartAt:
            updated.scheduledStartAt !== null ? new Date(updated.scheduledStartAt) : null,
          scheduledEndAt: updated.scheduledEndAt !== null ? new Date(updated.scheduledEndAt) : null,
          completedAt: updated.completedAt !== null ? new Date(updated.completedAt) : null,
          updatedAt: new Date(updated.updatedAt),
          version: updated.version,
        })
        .where(
          and(
            eq(tasks.ownerId, validOwnerId),
            eq(tasks.id, taskId),
            eq(tasks.version, existing.version),
          ),
        )
        .returning();

      if (saved === undefined) {
        throw new ConflictError("Concurrent modification detected while updating task.");
      }

      return toDomainTask(saved);
    });
  }

  async softDelete(ownerId: OwnerId, taskId: TaskId, deletedAt: string): Promise<Task | null> {
    return this.scope.withOwner(ownerId, async (db, validOwnerId) => {
      if (!isValidUuid(taskId)) {
        return null;
      }

      const [existingRow] = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.ownerId, validOwnerId), eq(tasks.id, taskId)))
        .for("update")
        .limit(1);

      if (existingRow === undefined) {
        return null;
      }

      const existing = toDomainTask(existingRow);
      let updated: Task;
      try {
        updated = softDeleteTask(existing, deletedAt);
      } catch (err) {
        mapDomainErrorToAppError(err);
      }

      const [saved] = await db
        .update(tasks)
        .set({
          deletedAt: updated.deletedAt !== null ? new Date(updated.deletedAt) : null,
          updatedAt: new Date(updated.updatedAt),
          version: updated.version,
        })
        .where(
          and(
            eq(tasks.ownerId, validOwnerId),
            eq(tasks.id, taskId),
            eq(tasks.version, existing.version),
          ),
        )
        .returning();

      if (saved === undefined) {
        throw new ConflictError("Concurrent modification detected while soft-deleting task.");
      }

      return toDomainTask(saved);
    });
  }

  async restore(ownerId: OwnerId, taskId: TaskId, updatedAt: string): Promise<Task | null> {
    return this.scope.withOwner(ownerId, async (db, validOwnerId) => {
      if (!isValidUuid(taskId)) {
        return null;
      }

      const [existingRow] = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.ownerId, validOwnerId), eq(tasks.id, taskId)))
        .for("update")
        .limit(1);

      if (existingRow === undefined) {
        return null;
      }

      const existing = toDomainTask(existingRow);
      let updated: Task;
      try {
        updated = restoreTask(existing, updatedAt);
      } catch (err) {
        mapDomainErrorToAppError(err);
      }

      const [saved] = await db
        .update(tasks)
        .set({
          deletedAt: null,
          updatedAt: new Date(updated.updatedAt),
          version: updated.version,
        })
        .where(
          and(
            eq(tasks.ownerId, validOwnerId),
            eq(tasks.id, taskId),
            eq(tasks.version, existing.version),
          ),
        )
        .returning();

      if (saved === undefined) {
        throw new ConflictError("Concurrent modification detected while restoring task.");
      }

      return toDomainTask(saved);
    });
  }

  async purge(
    ownerId: OwnerId,
    taskId: TaskId,
    authorization: PurgeAuthorization,
  ): Promise<boolean> {
    return this.scope.withOwner(ownerId, async (db, validOwnerId) => {
      if (!isValidUuid(taskId)) {
        return false;
      }

      const [existingRow] = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.ownerId, validOwnerId), eq(tasks.id, taskId)))
        .for("update")
        .limit(1);

      if (existingRow === undefined) {
        return false;
      }

      if (existingRow.deletedAt === null) {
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

      if (!isValidUuid(authorization.confirmedActionId)) {
        throw new ForbiddenError(
          "Purge authorization does not match an owned TASK_PURGE confirmation.",
        );
      }

      const [action] = await db
        .select()
        .from(pendingActions)
        .where(
          and(
            eq(pendingActions.ownerId, validOwnerId),
            eq(pendingActions.id, authorization.confirmedActionId),
          ),
        )
        .limit(1);

      if (action === undefined) {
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

      const deleted = await db
        .delete(tasks)
        .where(and(eq(tasks.ownerId, validOwnerId), eq(tasks.id, taskId)))
        .returning({ id: tasks.id });

      return deleted.length > 0;
    });
  }
}
