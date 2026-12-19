import { and, asc, eq, sql } from "drizzle-orm";
import { asOwnerId, asTaskId, type OwnerId, type TaskId } from "@/domain/ids";
import type {
  PastelColorToken,
  StickyNoteEntity,
  TagEntity,
  TaskListEntity,
} from "@/domain/organization";
import { ConflictError, NotFoundError } from "@/infrastructure/errors";
import type {
  CreateListRecordInput,
  CreateStickyNoteRecordInput,
  CreateTagRecordInput,
  ListRepository,
  StickyNoteRepository,
  TagRepository,
  UpdateListRecordInput,
  UpdateStickyNoteRecordInput,
  UpdateTagRecordInput,
} from "../organization-repository";
import { isValidUuid, mapPostgresErrorToAppError, PostgresOwnerScope, toUtcIso } from "./pg-scope";
import { lists, stickyNotes, tags, tasks, taskTags } from "./schema";

function toListEntity(row: typeof lists.$inferSelect): TaskListEntity {
  return {
    id: row.id,
    ownerId: asOwnerId(row.ownerId),
    name: row.name,
    color: row.color as PastelColorToken,
    sortOrder: row.sortOrder,
    createdAt: toUtcIso(row.createdAt),
    updatedAt: toUtcIso(row.updatedAt),
  };
}

function toTagEntity(row: typeof tags.$inferSelect): TagEntity {
  return {
    id: row.id,
    ownerId: asOwnerId(row.ownerId),
    name: row.name,
    color: row.color as PastelColorToken,
    createdAt: toUtcIso(row.createdAt),
    updatedAt: toUtcIso(row.updatedAt),
  };
}

function toStickyNoteEntity(row: typeof stickyNotes.$inferSelect): StickyNoteEntity {
  return {
    id: row.id,
    ownerId: asOwnerId(row.ownerId),
    title: row.title,
    content: row.content,
    color: row.color as PastelColorToken,
    sortOrder: row.sortOrder,
    createdAt: toUtcIso(row.createdAt),
    updatedAt: toUtcIso(row.updatedAt),
  };
}

export class DrizzleListRepository implements ListRepository {
  constructor(private readonly scope: PostgresOwnerScope) {}

  async listAll(ownerId: OwnerId): Promise<TaskListEntity[]> {
    return this.scope.withOwner(ownerId, async (db) => {
      const rows = await db
        .select()
        .from(lists)
        .where(eq(lists.ownerId, ownerId))
        .orderBy(asc(lists.sortOrder), asc(lists.createdAt), asc(lists.id));
      return rows.map(toListEntity);
    });
  }

  async findById(ownerId: OwnerId, listId: string): Promise<TaskListEntity | null> {
    return this.scope.withOwner(ownerId, async (db) => {
      const rows = await db
        .select()
        .from(lists)
        .where(and(eq(lists.ownerId, ownerId), eq(lists.id, listId)))
        .limit(1);
      return rows[0] ? toListEntity(rows[0]) : null;
    });
  }

  async create(ownerId: OwnerId, input: CreateListRecordInput): Promise<TaskListEntity> {
    return this.scope.withOwner(ownerId, async (db) => {
      try {
        const now = new Date(input.nowIso);
        const inserted = await db
          .insert(lists)
          .values({
            id: input.id,
            ownerId,
            name: input.name,
            color: input.color,
            sortOrder: input.sortOrder,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        return toListEntity(inserted[0]!);
      } catch (err) {
        if ((err as { code?: string } | null)?.code === "23505") {
          throw new ConflictError("A list with this identifier already exists.");
        }
        throw mapPostgresErrorToAppError(err);
      }
    });
  }

  async update(
    ownerId: OwnerId,
    listId: string,
    patch: UpdateListRecordInput,
  ): Promise<TaskListEntity | null> {
    return this.scope.withOwner(ownerId, async (db) => {
      const updated = await db
        .update(lists)
        .set({
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.color !== undefined ? { color: patch.color } : {}),
          ...(patch.sortOrder !== undefined ? { sortOrder: patch.sortOrder } : {}),
          updatedAt: new Date(patch.updatedAt),
        })
        .where(and(eq(lists.ownerId, ownerId), eq(lists.id, listId)))
        .returning();
      return updated[0] ? toListEntity(updated[0]) : null;
    });
  }

  async deleteAndClearTasks(ownerId: OwnerId, listId: string, updatedAt: string): Promise<boolean> {
    return this.scope.withOwner(ownerId, async (db) => {
      const deleted = await db
        .delete(lists)
        .where(and(eq(lists.ownerId, ownerId), eq(lists.id, listId)))
        .returning({ id: lists.id });
      if (deleted.length === 0) {
        return false;
      }
      await db
        .update(tasks)
        .set({
          projectId: null,
          updatedAt: new Date(updatedAt),
        })
        .where(and(eq(tasks.ownerId, ownerId), eq(tasks.projectId, listId)));
      return true;
    });
  }
}

export class DrizzleTagRepository implements TagRepository {
  constructor(private readonly scope: PostgresOwnerScope) {}

  async listAll(ownerId: OwnerId): Promise<TagEntity[]> {
    return this.scope.withOwner(ownerId, async (db) => {
      const rows = await db
        .select()
        .from(tags)
        .where(eq(tags.ownerId, ownerId))
        .orderBy(sql`lower(${tags.name}) ASC`, asc(tags.id));
      return rows.map(toTagEntity);
    });
  }

  async findById(ownerId: OwnerId, tagId: string): Promise<TagEntity | null> {
    if (!isValidUuid(tagId)) {
      return null;
    }
    return this.scope.withOwner(ownerId, async (db) => {
      const rows = await db
        .select()
        .from(tags)
        .where(and(eq(tags.ownerId, ownerId), eq(tags.id, tagId)))
        .limit(1);
      return rows[0] ? toTagEntity(rows[0]) : null;
    });
  }

  async create(ownerId: OwnerId, input: CreateTagRecordInput): Promise<TagEntity> {
    return this.scope.withOwner(ownerId, async (db) => {
      try {
        const now = new Date(input.nowIso);
        const inserted = await db
          .insert(tags)
          .values({
            ownerId,
            name: input.name.trim(),
            color: input.color,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        return toTagEntity(inserted[0]!);
      } catch (err) {
        if ((err as { code?: string } | null)?.code === "23505") {
          throw new ConflictError("A tag with this name already exists.");
        }
        throw mapPostgresErrorToAppError(err);
      }
    });
  }

  async update(
    ownerId: OwnerId,
    tagId: string,
    patch: UpdateTagRecordInput,
  ): Promise<TagEntity | null> {
    if (!isValidUuid(tagId)) {
      return null;
    }
    return this.scope.withOwner(ownerId, async (db) => {
      try {
        const updated = await db
          .update(tags)
          .set({
            ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
            ...(patch.color !== undefined ? { color: patch.color } : {}),
            updatedAt: new Date(patch.updatedAt),
          })
          .where(and(eq(tags.ownerId, ownerId), eq(tags.id, tagId)))
          .returning();
        return updated[0] ? toTagEntity(updated[0]) : null;
      } catch (err) {
        if ((err as { code?: string } | null)?.code === "23505") {
          throw new ConflictError("A tag with this name already exists.");
        }
        throw mapPostgresErrorToAppError(err);
      }
    });
  }

  async delete(ownerId: OwnerId, tagId: string): Promise<boolean> {
    if (!isValidUuid(tagId)) {
      return false;
    }
    return this.scope.withOwner(ownerId, async (db) => {
      const deleted = await db
        .delete(tags)
        .where(and(eq(tags.ownerId, ownerId), eq(tags.id, tagId)))
        .returning({ id: tags.id });
      return deleted.length > 0;
    });
  }

  async listByTaskId(ownerId: OwnerId, taskId: TaskId): Promise<TagEntity[]> {
    if (!isValidUuid(taskId)) {
      throw new NotFoundError("Task was not found.");
    }
    return this.scope.withOwner(ownerId, async (db) => {
      const existingTask = await db
        .select({ id: tasks.id })
        .from(tasks)
        .where(and(eq(tasks.ownerId, ownerId), eq(tasks.id, asTaskId(taskId))))
        .limit(1);
      if (existingTask.length === 0) {
        throw new NotFoundError("Task was not found.");
      }

      const rows = await db
        .select({
          id: tags.id,
          ownerId: tags.ownerId,
          name: tags.name,
          color: tags.color,
          createdAt: tags.createdAt,
          updatedAt: tags.updatedAt,
        })
        .from(taskTags)
        .innerJoin(tags, and(eq(tags.ownerId, taskTags.ownerId), eq(tags.id, taskTags.tagId)))
        .where(and(eq(taskTags.ownerId, ownerId), eq(taskTags.taskId, taskId)))
        .orderBy(sql`lower(${tags.name}) ASC`, asc(tags.id));
      return rows.map(toTagEntity);
    });
  }

  async attachToTask(
    ownerId: OwnerId,
    taskId: TaskId,
    tagId: string,
    nowIso: string,
  ): Promise<void> {
    if (!isValidUuid(taskId)) {
      throw new NotFoundError("Task was not found.");
    }
    if (!isValidUuid(tagId)) {
      throw new NotFoundError("Tag was not found.");
    }
    return this.scope.withOwner(ownerId, async (db) => {
      const existingTask = await db
        .select({ id: tasks.id })
        .from(tasks)
        .where(and(eq(tasks.ownerId, ownerId), eq(tasks.id, taskId)))
        .limit(1);
      if (existingTask.length === 0) {
        throw new NotFoundError("Task was not found.");
      }

      const existingTag = await db
        .select({ id: tags.id })
        .from(tags)
        .where(and(eq(tags.ownerId, ownerId), eq(tags.id, tagId)))
        .limit(1);
      if (existingTag.length === 0) {
        throw new NotFoundError("Tag was not found.");
      }

      await db
        .insert(taskTags)
        .values({
          ownerId,
          taskId,
          tagId,
          createdAt: new Date(nowIso),
        })
        .onConflictDoNothing();
    });
  }

  async detachFromTask(ownerId: OwnerId, taskId: TaskId, tagId: string): Promise<boolean> {
    if (!isValidUuid(taskId) || !isValidUuid(tagId)) {
      return false;
    }
    return this.scope.withOwner(ownerId, async (db) => {
      const deleted = await db
        .delete(taskTags)
        .where(
          and(
            eq(taskTags.ownerId, ownerId),
            eq(taskTags.taskId, taskId),
            eq(taskTags.tagId, tagId),
          ),
        )
        .returning({ tagId: taskTags.tagId });
      return deleted.length > 0;
    });
  }
}

export class DrizzleStickyNoteRepository implements StickyNoteRepository {
  constructor(private readonly scope: PostgresOwnerScope) {}

  async listAll(ownerId: OwnerId): Promise<StickyNoteEntity[]> {
    return this.scope.withOwner(ownerId, async (db) => {
      const rows = await db
        .select()
        .from(stickyNotes)
        .where(eq(stickyNotes.ownerId, ownerId))
        .orderBy(asc(stickyNotes.sortOrder), asc(stickyNotes.createdAt), asc(stickyNotes.id));
      return rows.map(toStickyNoteEntity);
    });
  }

  async findById(ownerId: OwnerId, noteId: string): Promise<StickyNoteEntity | null> {
    if (!isValidUuid(noteId)) {
      return null;
    }
    return this.scope.withOwner(ownerId, async (db) => {
      const rows = await db
        .select()
        .from(stickyNotes)
        .where(and(eq(stickyNotes.ownerId, ownerId), eq(stickyNotes.id, noteId)))
        .limit(1);
      return rows[0] ? toStickyNoteEntity(rows[0]) : null;
    });
  }

  async create(ownerId: OwnerId, input: CreateStickyNoteRecordInput): Promise<StickyNoteEntity> {
    return this.scope.withOwner(ownerId, async (db) => {
      const now = new Date(input.nowIso);
      const inserted = await db
        .insert(stickyNotes)
        .values({
          ownerId,
          title: input.title,
          content: input.content,
          color: input.color,
          sortOrder: input.sortOrder,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      return toStickyNoteEntity(inserted[0]!);
    });
  }

  async update(
    ownerId: OwnerId,
    noteId: string,
    patch: UpdateStickyNoteRecordInput,
  ): Promise<StickyNoteEntity | null> {
    if (!isValidUuid(noteId)) {
      return null;
    }
    return this.scope.withOwner(ownerId, async (db) => {
      const updated = await db
        .update(stickyNotes)
        .set({
          ...(patch.title !== undefined ? { title: patch.title } : {}),
          ...(patch.content !== undefined ? { content: patch.content } : {}),
          ...(patch.color !== undefined ? { color: patch.color } : {}),
          ...(patch.sortOrder !== undefined ? { sortOrder: patch.sortOrder } : {}),
          updatedAt: new Date(patch.updatedAt),
        })
        .where(and(eq(stickyNotes.ownerId, ownerId), eq(stickyNotes.id, noteId)))
        .returning();
      return updated[0] ? toStickyNoteEntity(updated[0]) : null;
    });
  }

  async delete(ownerId: OwnerId, noteId: string): Promise<boolean> {
    if (!isValidUuid(noteId)) {
      return false;
    }
    return this.scope.withOwner(ownerId, async (db) => {
      const deleted = await db
        .delete(stickyNotes)
        .where(and(eq(stickyNotes.ownerId, ownerId), eq(stickyNotes.id, noteId)))
        .returning({ id: stickyNotes.id });
      return deleted.length > 0;
    });
  }
}
