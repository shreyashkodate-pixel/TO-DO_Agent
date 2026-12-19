import { asTaskId, type TaskId } from "@/domain/ids";
import {
  normalizeListSlug,
  type PastelColorToken,
  type StickyNoteEntity,
  type TagEntity,
  type TaskListEntity,
} from "@/domain/organization";
import { NotFoundError } from "@/infrastructure/errors";
import type {
  ListRepository,
  StickyNoteRepository,
  TagRepository,
} from "@/repositories/organization-repository";
import type { UnitOfWork } from "@/repositories/unit-of-work";
import {
  createListInputSchema,
  createStickyNoteInputSchema,
  createTagInputSchema,
  updateListInputSchema,
  updateStickyNoteInputSchema,
  updateTagInputSchema,
} from "@/validation/organization";
import {
  assertValidServiceContext,
  parseServiceInput,
  type ServiceClock,
  type ServiceContext,
} from "./service-context";

export interface OrganizationServiceDependencies {
  readonly listRepository: ListRepository;
  readonly tagRepository: TagRepository;
  readonly stickyNoteRepository: StickyNoteRepository;
  readonly unitOfWork: UnitOfWork;
  readonly clock: ServiceClock;
}

/**
 * Shared owner-scoped application service for persistent Lists, Tags, Task-Tag associations,
 * and Sticky Wall notes (WP-4C). Never auto-seeds lists on read (PO approved decision).
 */
export class ListService {
  constructor(
    private readonly listRepository: ListRepository,
    private readonly unitOfWork: UnitOfWork,
    private readonly clock: ServiceClock,
  ) {}

  async listAll(ctx: ServiceContext): Promise<TaskListEntity[]> {
    const { ownerId } = assertValidServiceContext(ctx);
    return this.listRepository.listAll(ownerId);
  }

  async create(
    ctx: ServiceContext,
    input: {
      readonly id?: string;
      readonly name: string;
      readonly color?: PastelColorToken;
      readonly sortOrder?: number;
    },
  ): Promise<TaskListEntity> {
    const { ownerId } = assertValidServiceContext(ctx);
    const parsed = parseServiceInput(createListInputSchema, input, "Invalid list payload.");
    const nowIso = this.clock.nowIso();
    const id = parsed.id ?? normalizeListSlug(parsed.name);

    return this.unitOfWork.runInTransaction(async () => {
      const existing = await this.listRepository.listAll(ownerId);
      const sortOrder = parsed.sortOrder ?? existing.length;
      return this.listRepository.create(ownerId, {
        id,
        name: parsed.name,
        color: parsed.color ?? "cyan",
        sortOrder,
        nowIso,
      });
    });
  }

  async update(
    ctx: ServiceContext,
    listId: string,
    patch: {
      readonly name?: string;
      readonly color?: PastelColorToken;
      readonly sortOrder?: number;
    },
  ): Promise<TaskListEntity> {
    const { ownerId } = assertValidServiceContext(ctx);
    const parsed = parseServiceInput(updateListInputSchema, patch, "Invalid list update payload.");
    const updated = await this.listRepository.update(ownerId, listId, {
      ...parsed,
      updatedAt: this.clock.nowIso(),
    });
    if (updated === null) {
      throw new NotFoundError("List was not found.");
    }
    return updated;
  }

  /**
   * Deletes a list and atomically clears `tasks.project_id` to NULL for this owner's tasks.
   */
  async delete(ctx: ServiceContext, listId: string): Promise<void> {
    const { ownerId } = assertValidServiceContext(ctx);
    const deleted = await this.unitOfWork.runInTransaction(() =>
      this.listRepository.deleteAndClearTasks(ownerId, listId, this.clock.nowIso()),
    );
    if (!deleted) {
      throw new NotFoundError("List was not found.");
    }
  }
}

export class TagService {
  constructor(
    private readonly tagRepository: TagRepository,
    private readonly unitOfWork: UnitOfWork,
    private readonly clock: ServiceClock,
  ) {}

  async listAll(ctx: ServiceContext): Promise<TagEntity[]> {
    const { ownerId } = assertValidServiceContext(ctx);
    return this.tagRepository.listAll(ownerId);
  }

  async create(
    ctx: ServiceContext,
    input: { readonly name: string; readonly color?: PastelColorToken },
  ): Promise<TagEntity> {
    const { ownerId } = assertValidServiceContext(ctx);
    const parsed = parseServiceInput(createTagInputSchema, input, "Invalid tag payload.");
    return this.tagRepository.create(ownerId, {
      name: parsed.name,
      color: parsed.color ?? "cyan",
      nowIso: this.clock.nowIso(),
    });
  }

  async update(
    ctx: ServiceContext,
    tagId: string,
    patch: { readonly name?: string; readonly color?: PastelColorToken },
  ): Promise<TagEntity> {
    const { ownerId } = assertValidServiceContext(ctx);
    const parsed = parseServiceInput(updateTagInputSchema, patch, "Invalid tag update payload.");
    const updated = await this.tagRepository.update(ownerId, tagId, {
      ...parsed,
      updatedAt: this.clock.nowIso(),
    });
    if (updated === null) {
      throw new NotFoundError("Tag was not found.");
    }
    return updated;
  }

  async delete(ctx: ServiceContext, tagId: string): Promise<void> {
    const { ownerId } = assertValidServiceContext(ctx);
    const deleted = await this.tagRepository.delete(ownerId, tagId);
    if (!deleted) {
      throw new NotFoundError("Tag was not found.");
    }
  }

  async listByTaskId(ctx: ServiceContext, taskId: TaskId): Promise<TagEntity[]> {
    const { ownerId } = assertValidServiceContext(ctx);
    return this.tagRepository.listByTaskId(ownerId, asTaskId(taskId));
  }

  async attachToTask(ctx: ServiceContext, taskId: TaskId, tagId: string): Promise<TagEntity[]> {
    const { ownerId } = assertValidServiceContext(ctx);
    const validTaskId = asTaskId(taskId);
    return this.unitOfWork.runInTransaction(async () => {
      await this.tagRepository.attachToTask(ownerId, validTaskId, tagId, this.clock.nowIso());
      return this.tagRepository.listByTaskId(ownerId, validTaskId);
    });
  }

  async detachFromTask(ctx: ServiceContext, taskId: TaskId, tagId: string): Promise<void> {
    const { ownerId } = assertValidServiceContext(ctx);
    const removed = await this.tagRepository.detachFromTask(ownerId, asTaskId(taskId), tagId);
    if (!removed) {
      throw new NotFoundError("Task-tag association was not found.");
    }
  }
}

export class StickyNoteService {
  constructor(
    private readonly stickyNoteRepository: StickyNoteRepository,
    private readonly unitOfWork: UnitOfWork,
    private readonly clock: ServiceClock,
  ) {}

  async listAll(ctx: ServiceContext): Promise<StickyNoteEntity[]> {
    const { ownerId } = assertValidServiceContext(ctx);
    return this.stickyNoteRepository.listAll(ownerId);
  }

  async create(
    ctx: ServiceContext,
    input: {
      readonly title: string;
      readonly content?: string;
      readonly color?: PastelColorToken;
      readonly sortOrder?: number;
    },
  ): Promise<StickyNoteEntity> {
    const { ownerId } = assertValidServiceContext(ctx);
    const parsed = parseServiceInput(
      createStickyNoteInputSchema,
      input,
      "Invalid sticky note payload.",
    );
    const nowIso = this.clock.nowIso();
    return this.unitOfWork.runInTransaction(async () => {
      const existing = await this.stickyNoteRepository.listAll(ownerId);
      return this.stickyNoteRepository.create(ownerId, {
        title: parsed.title,
        content: parsed.content ?? "",
        color: parsed.color ?? "yellow",
        sortOrder: parsed.sortOrder ?? existing.length,
        nowIso,
      });
    });
  }

  async update(
    ctx: ServiceContext,
    noteId: string,
    patch: {
      readonly title?: string;
      readonly content?: string;
      readonly color?: PastelColorToken;
      readonly sortOrder?: number;
    },
  ): Promise<StickyNoteEntity> {
    const { ownerId } = assertValidServiceContext(ctx);
    const parsed = parseServiceInput(
      updateStickyNoteInputSchema,
      patch,
      "Invalid sticky note update payload.",
    );
    const updated = await this.stickyNoteRepository.update(ownerId, noteId, {
      ...parsed,
      updatedAt: this.clock.nowIso(),
    });
    if (updated === null) {
      throw new NotFoundError("Sticky note was not found.");
    }
    return updated;
  }

  async delete(ctx: ServiceContext, noteId: string): Promise<void> {
    const { ownerId } = assertValidServiceContext(ctx);
    const deleted = await this.stickyNoteRepository.delete(ownerId, noteId);
    if (!deleted) {
      throw new NotFoundError("Sticky note was not found.");
    }
  }
}

export function createListService(
  listRepository: ListRepository,
  unitOfWork: UnitOfWork,
  clock: ServiceClock,
): ListService {
  return new ListService(listRepository, unitOfWork, clock);
}

export function createTagService(
  tagRepository: TagRepository,
  unitOfWork: UnitOfWork,
  clock: ServiceClock,
): TagService {
  return new TagService(tagRepository, unitOfWork, clock);
}

export function createStickyNoteService(
  stickyNoteRepository: StickyNoteRepository,
  unitOfWork: UnitOfWork,
  clock: ServiceClock,
): StickyNoteService {
  return new StickyNoteService(stickyNoteRepository, unitOfWork, clock);
}
