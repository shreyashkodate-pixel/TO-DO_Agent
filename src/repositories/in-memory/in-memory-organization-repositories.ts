import { randomUUID } from "node:crypto";
import type { OwnerId, TaskId } from "@/domain/ids";
import type {
  StickyNoteEntity,
  TagEntity,
  TaskListEntity,
  TaskTagLink,
} from "@/domain/organization";
import type { Task } from "@/domain/task";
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
import { InMemoryStore } from "./in-memory-store";

function listKey(ownerId: OwnerId, listId: string): string {
  return `${ownerId}::${listId}`;
}

function taskTagKey(ownerId: OwnerId, taskId: TaskId, tagId: string): string {
  return `${ownerId}::${taskId}::${tagId}`;
}

export class InMemoryListRepository implements ListRepository {
  constructor(private readonly store: InMemoryStore) {}

  async listAll(ownerId: OwnerId): Promise<TaskListEntity[]> {
    return this.store.executeScoped((ctx) => {
      const items = ctx.listRecords<TaskListEntity>("lists", (r) => r.ownerId === ownerId);
      return items.sort(
        (a, b) =>
          a.sortOrder - b.sortOrder ||
          a.createdAt.localeCompare(b.createdAt) ||
          a.id.localeCompare(b.id),
      );
    });
  }

  async findById(ownerId: OwnerId, listId: string): Promise<TaskListEntity | null> {
    return this.store.executeScoped((ctx) => {
      const found = ctx.getRecord<TaskListEntity>("lists", listKey(ownerId, listId));
      return found !== null && found.ownerId === ownerId ? found : null;
    });
  }

  async create(ownerId: OwnerId, input: CreateListRecordInput): Promise<TaskListEntity> {
    return this.store.executeScoped((ctx) => {
      const key = listKey(ownerId, input.id);
      if (ctx.getRecord<TaskListEntity>("lists", key) !== null) {
        throw new ConflictError("A list with this identifier already exists.");
      }
      const entity: TaskListEntity = {
        id: input.id,
        ownerId,
        name: input.name,
        color: input.color,
        sortOrder: input.sortOrder,
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
      };
      ctx.setRecord("lists", key, entity);
      return entity;
    });
  }

  async update(
    ownerId: OwnerId,
    listId: string,
    patch: UpdateListRecordInput,
  ): Promise<TaskListEntity | null> {
    return this.store.executeScoped((ctx) => {
      const key = listKey(ownerId, listId);
      const existing = ctx.getRecord<TaskListEntity>("lists", key);
      if (existing === null || existing.ownerId !== ownerId) {
        return null;
      }
      const updated: TaskListEntity = {
        ...existing,
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.color !== undefined ? { color: patch.color } : {}),
        ...(patch.sortOrder !== undefined ? { sortOrder: patch.sortOrder } : {}),
        updatedAt: patch.updatedAt,
      };
      ctx.setRecord("lists", key, updated);
      return updated;
    });
  }

  async deleteAndClearTasks(ownerId: OwnerId, listId: string, updatedAt: string): Promise<boolean> {
    return this.store.executeScoped((ctx) => {
      const key = listKey(ownerId, listId);
      const existing = ctx.getRecord<TaskListEntity>("lists", key);
      if (existing === null || existing.ownerId !== ownerId) {
        return false;
      }
      ctx.deleteRecord("lists", key);
      const matchingTasks = ctx.listRecords<Task>(
        "tasks",
        (t) => t.ownerId === ownerId && t.projectId === listId,
      );
      for (const task of matchingTasks) {
        ctx.setRecord("tasks", task.id, {
          ...task,
          projectId: null,
          updatedAt,
        });
      }
      return true;
    });
  }
}

export class InMemoryTagRepository implements TagRepository {
  constructor(private readonly store: InMemoryStore) {}

  async listAll(ownerId: OwnerId): Promise<TagEntity[]> {
    return this.store.executeScoped((ctx) => {
      const items = ctx.listRecords<TagEntity>("tags", (r) => r.ownerId === ownerId);
      return items.sort(
        (a, b) =>
          a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id.localeCompare(b.id),
      );
    });
  }

  async findById(ownerId: OwnerId, tagId: string): Promise<TagEntity | null> {
    return this.store.executeScoped((ctx) => {
      const found = ctx.getRecord<TagEntity>("tags", tagId);
      return found !== null && found.ownerId === ownerId ? found : null;
    });
  }

  async create(ownerId: OwnerId, input: CreateTagRecordInput): Promise<TagEntity> {
    return this.store.executeScoped((ctx) => {
      const normalized = input.name.trim().toLowerCase();
      const dup = ctx.listRecords<TagEntity>(
        "tags",
        (t) => t.ownerId === ownerId && t.name.trim().toLowerCase() === normalized,
      );
      if (dup.length > 0) {
        throw new ConflictError("A tag with this name already exists.");
      }
      const entity: TagEntity = {
        id: randomUUID(),
        ownerId,
        name: input.name.trim(),
        color: input.color,
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
      };
      ctx.setRecord("tags", entity.id, entity);
      return entity;
    });
  }

  async update(
    ownerId: OwnerId,
    tagId: string,
    patch: UpdateTagRecordInput,
  ): Promise<TagEntity | null> {
    return this.store.executeScoped((ctx) => {
      const existing = ctx.getRecord<TagEntity>("tags", tagId);
      if (existing === null || existing.ownerId !== ownerId) {
        return null;
      }
      if (patch.name !== undefined) {
        const normalized = patch.name.trim().toLowerCase();
        const dup = ctx.listRecords<TagEntity>(
          "tags",
          (t) =>
            t.ownerId === ownerId && t.id !== tagId && t.name.trim().toLowerCase() === normalized,
        );
        if (dup.length > 0) {
          throw new ConflictError("A tag with this name already exists.");
        }
      }
      const updated: TagEntity = {
        ...existing,
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
        ...(patch.color !== undefined ? { color: patch.color } : {}),
        updatedAt: patch.updatedAt,
      };
      ctx.setRecord("tags", tagId, updated);
      return updated;
    });
  }

  async delete(ownerId: OwnerId, tagId: string): Promise<boolean> {
    return this.store.executeScoped((ctx) => {
      const existing = ctx.getRecord<TagEntity>("tags", tagId);
      if (existing === null || existing.ownerId !== ownerId) {
        return false;
      }
      ctx.deleteRecord("tags", tagId);
      const links = ctx.listRecords<TaskTagLink>(
        "taskTags",
        (l) => l.ownerId === ownerId && l.tagId === tagId,
      );
      for (const link of links) {
        ctx.deleteRecord("taskTags", taskTagKey(ownerId, link.taskId, link.tagId));
      }
      return true;
    });
  }

  async listByTaskId(ownerId: OwnerId, taskId: TaskId): Promise<TagEntity[]> {
    return this.store.executeScoped((ctx) => {
      const task = ctx.getRecord<Task>("tasks", taskId);
      if (task === null || task.ownerId !== ownerId) {
        throw new NotFoundError("Task was not found.");
      }
      const links = ctx.listRecords<TaskTagLink>(
        "taskTags",
        (l) => l.ownerId === ownerId && l.taskId === taskId,
      );
      const result: TagEntity[] = [];
      for (const link of links) {
        const tag = ctx.getRecord<TagEntity>("tags", link.tagId);
        if (tag !== null && tag.ownerId === ownerId) {
          result.push(tag);
        }
      }
      return result.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    });
  }

  async attachToTask(
    ownerId: OwnerId,
    taskId: TaskId,
    tagId: string,
    nowIso: string,
  ): Promise<void> {
    await this.store.executeScoped((ctx) => {
      const task = ctx.getRecord<Task>("tasks", taskId);
      if (task === null || task.ownerId !== ownerId) {
        throw new NotFoundError("Task was not found.");
      }
      const tag = ctx.getRecord<TagEntity>("tags", tagId);
      if (tag === null || tag.ownerId !== ownerId) {
        throw new NotFoundError("Tag was not found.");
      }
      const key = taskTagKey(ownerId, taskId, tagId);
      if (ctx.getRecord<TaskTagLink>("taskTags", key) !== null) {
        return;
      }
      const link: TaskTagLink = { ownerId, taskId, tagId, createdAt: nowIso };
      ctx.setRecord("taskTags", key, link);
    });
  }

  async detachFromTask(ownerId: OwnerId, taskId: TaskId, tagId: string): Promise<boolean> {
    return this.store.executeScoped((ctx) => {
      const key = taskTagKey(ownerId, taskId, tagId);
      const existing = ctx.getRecord<TaskTagLink>("taskTags", key);
      if (existing === null || existing.ownerId !== ownerId) {
        return false;
      }
      ctx.deleteRecord("taskTags", key);
      return true;
    });
  }
}

export class InMemoryStickyNoteRepository implements StickyNoteRepository {
  constructor(private readonly store: InMemoryStore) {}

  async listAll(ownerId: OwnerId): Promise<StickyNoteEntity[]> {
    return this.store.executeScoped((ctx) => {
      const items = ctx.listRecords<StickyNoteEntity>("stickyNotes", (r) => r.ownerId === ownerId);
      return items.sort(
        (a, b) =>
          a.sortOrder - b.sortOrder ||
          a.createdAt.localeCompare(b.createdAt) ||
          a.id.localeCompare(b.id),
      );
    });
  }

  async findById(ownerId: OwnerId, noteId: string): Promise<StickyNoteEntity | null> {
    return this.store.executeScoped((ctx) => {
      const found = ctx.getRecord<StickyNoteEntity>("stickyNotes", noteId);
      return found !== null && found.ownerId === ownerId ? found : null;
    });
  }

  async create(ownerId: OwnerId, input: CreateStickyNoteRecordInput): Promise<StickyNoteEntity> {
    return this.store.executeScoped((ctx) => {
      const entity: StickyNoteEntity = {
        id: randomUUID(),
        ownerId,
        title: input.title,
        content: input.content,
        color: input.color,
        sortOrder: input.sortOrder,
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
      };
      ctx.setRecord("stickyNotes", entity.id, entity);
      return entity;
    });
  }

  async update(
    ownerId: OwnerId,
    noteId: string,
    patch: UpdateStickyNoteRecordInput,
  ): Promise<StickyNoteEntity | null> {
    return this.store.executeScoped((ctx) => {
      const existing = ctx.getRecord<StickyNoteEntity>("stickyNotes", noteId);
      if (existing === null || existing.ownerId !== ownerId) {
        return null;
      }
      const updated: StickyNoteEntity = {
        ...existing,
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.content !== undefined ? { content: patch.content } : {}),
        ...(patch.color !== undefined ? { color: patch.color } : {}),
        ...(patch.sortOrder !== undefined ? { sortOrder: patch.sortOrder } : {}),
        updatedAt: patch.updatedAt,
      };
      ctx.setRecord("stickyNotes", noteId, updated);
      return updated;
    });
  }

  async delete(ownerId: OwnerId, noteId: string): Promise<boolean> {
    return this.store.executeScoped((ctx) => {
      const existing = ctx.getRecord<StickyNoteEntity>("stickyNotes", noteId);
      if (existing === null || existing.ownerId !== ownerId) {
        return false;
      }
      ctx.deleteRecord("stickyNotes", noteId);
      return true;
    });
  }
}
