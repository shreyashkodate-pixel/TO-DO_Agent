import type { OwnerId, TaskId } from "@/domain/ids";
import type {
  PastelColorToken,
  StickyNoteEntity,
  TagEntity,
  TaskListEntity,
} from "@/domain/organization";

export interface CreateListRecordInput {
  readonly id: string;
  readonly name: string;
  readonly color: PastelColorToken;
  readonly sortOrder: number;
  readonly nowIso: string;
}

export interface UpdateListRecordInput {
  readonly name?: string;
  readonly color?: PastelColorToken;
  readonly sortOrder?: number;
  readonly updatedAt: string;
}

export interface ListRepository {
  listAll(ownerId: OwnerId): Promise<TaskListEntity[]>;
  findById(ownerId: OwnerId, listId: string): Promise<TaskListEntity | null>;
  create(ownerId: OwnerId, input: CreateListRecordInput): Promise<TaskListEntity>;
  update(
    ownerId: OwnerId,
    listId: string,
    patch: UpdateListRecordInput,
  ): Promise<TaskListEntity | null>;
  /**
   * Deletes the list AND atomically clears `tasks.project_id` to NULL for that owner inside a tx.
   */
  deleteAndClearTasks(ownerId: OwnerId, listId: string, updatedAt: string): Promise<boolean>;
}

export interface CreateTagRecordInput {
  readonly name: string;
  readonly color: PastelColorToken;
  readonly nowIso: string;
}

export interface UpdateTagRecordInput {
  readonly name?: string;
  readonly color?: PastelColorToken;
  readonly updatedAt: string;
}

export interface TagRepository {
  listAll(ownerId: OwnerId): Promise<TagEntity[]>;
  findById(ownerId: OwnerId, tagId: string): Promise<TagEntity | null>;
  create(ownerId: OwnerId, input: CreateTagRecordInput): Promise<TagEntity>;
  update(ownerId: OwnerId, tagId: string, patch: UpdateTagRecordInput): Promise<TagEntity | null>;
  delete(ownerId: OwnerId, tagId: string): Promise<boolean>;
  listByTaskId(ownerId: OwnerId, taskId: TaskId): Promise<TagEntity[]>;
  attachToTask(ownerId: OwnerId, taskId: TaskId, tagId: string, nowIso: string): Promise<void>;
  detachFromTask(ownerId: OwnerId, taskId: TaskId, tagId: string): Promise<boolean>;
}

export interface CreateStickyNoteRecordInput {
  readonly title: string;
  readonly content: string;
  readonly color: PastelColorToken;
  readonly sortOrder: number;
  readonly nowIso: string;
}

export interface UpdateStickyNoteRecordInput {
  readonly title?: string;
  readonly content?: string;
  readonly color?: PastelColorToken;
  readonly sortOrder?: number;
  readonly updatedAt: string;
}

export interface StickyNoteRepository {
  listAll(ownerId: OwnerId): Promise<StickyNoteEntity[]>;
  findById(ownerId: OwnerId, noteId: string): Promise<StickyNoteEntity | null>;
  create(ownerId: OwnerId, input: CreateStickyNoteRecordInput): Promise<StickyNoteEntity>;
  update(
    ownerId: OwnerId,
    noteId: string,
    patch: UpdateStickyNoteRecordInput,
  ): Promise<StickyNoteEntity | null>;
  delete(ownerId: OwnerId, noteId: string): Promise<boolean>;
}
