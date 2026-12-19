import { describe, expect, it, vi } from "vitest";
import { createConversationEntity } from "@/domain/conversation";
import type { PendingActionId } from "@/domain/ids";
import { asConversationId, asOwnerId, asPendingActionId, asTaskId } from "@/domain/ids";
import { createPendingActionEntity, type PendingAction } from "@/domain/pending-action";
import { createTaskEntity, type Task } from "@/domain/task";
import { ConflictError, NotFoundError, ValidationError } from "@/infrastructure/errors";
import type { ConversationRepository } from "@/repositories/conversation-repository";
import type { PendingActionRepository } from "@/repositories/pending-action-repository";
import type { TaskRepository } from "@/repositories/task-repository";
import type { UnitOfWork } from "@/repositories/unit-of-work";
import { createConfirmationService } from "@/services/confirmation-service";
import { createServiceContext, type ServiceContext } from "@/services/service-context";

const OWNER_A = asOwnerId("owner-a");
const TASK_ID = asTaskId("task-1");
const ACTION_ID = asPendingActionId("act-1");
const NOW = "2026-12-16T10:00:00.000Z";

function makeCtx(ownerId = OWNER_A): ServiceContext {
  return createServiceContext({
    identity: { ownerId, source: "synthetic_test", isSynthetic: true },
    requestId: "req-conf-1",
    timezone: "UTC",
  });
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    ...createTaskEntity({ id: TASK_ID, ownerId: OWNER_A, title: "Target", nowIso: NOW }),
    ...overrides,
  };
}

function makeAction(overrides: Partial<PendingAction> = {}): PendingAction {
  return {
    ...createPendingActionEntity({
      id: ACTION_ID,
      ownerId: OWNER_A,
      actionType: "TASK_DELETE",
      resourceId: TASK_ID,
      summary: 'Move task "Target" to Trash',
      payload: { taskId: TASK_ID, actionType: "TASK_DELETE", expectedVersion: 1 },
      nowIso: NOW,
    }),
    ...overrides,
  };
}

function makeDeps(
  pendingOverrides: Partial<PendingActionRepository> = {},
  taskOverrides: Partial<TaskRepository> = {},
) {
  const unitOfWork: UnitOfWork = {
    runInTransaction: vi.fn(async (work) => work()),
  };
  const pendingActionRepository: PendingActionRepository = {
    create: vi.fn(),
    findById: vi.fn(),
    consumeAndConfirm: vi.fn(),
    cancel: vi.fn(),
    markExpired: vi.fn(),
    ...pendingOverrides,
  };
  const taskRepository: TaskRepository = {
    create: vi.fn(),
    findById: vi.fn(),
    list: vi.fn(),
    countSummary: vi.fn(),
    update: vi.fn(),
    softDelete: vi.fn(),
    restore: vi.fn(),
    purge: vi.fn(),
    ...taskOverrides,
  };
  const clock = { nowIso: () => NOW };
  return { unitOfWork, pendingActionRepository, taskRepository, clock };
}

describe("services/ConfirmationService (unit)", () => {
  it("enforces preconditions and expectedVersion binding on createPendingAction", async () => {
    const activeTask = makeTask({ version: 4, deletedAt: null });
    const trashedTask = makeTask({ version: 5, deletedAt: NOW });
    const findTask = vi.fn();
    const createAction = vi.fn(async (_owner, input) =>
      makeAction({ actionType: input.actionType, payload: input.payload }),
    );
    const { unitOfWork, pendingActionRepository, taskRepository, clock } = makeDeps(
      { create: createAction },
      { findById: findTask },
    );
    const service = createConfirmationService({
      pendingActionRepository,
      taskRepository,
      unitOfWork,
      clock,
    });
    const ctx = makeCtx();

    // Missing task -> NotFoundError
    findTask.mockResolvedValueOnce(null);
    await expect(
      service.createPendingAction(ctx, { actionType: "TASK_DELETE", resourceId: TASK_ID }),
    ).rejects.toBeInstanceOf(NotFoundError);

    // TASK_DELETE on trashed task -> ConflictError
    findTask.mockResolvedValueOnce(trashedTask);
    await expect(
      service.createPendingAction(ctx, { actionType: "TASK_DELETE", resourceId: TASK_ID }),
    ).rejects.toBeInstanceOf(ConflictError);

    // TASK_PURGE on active task -> ConflictError
    findTask.mockResolvedValueOnce(activeTask);
    await expect(
      service.createPendingAction(ctx, { actionType: "TASK_PURGE", resourceId: TASK_ID }),
    ).rejects.toBeInstanceOf(ConflictError);

    // Valid TASK_DELETE binds expectedVersion = 4
    findTask.mockResolvedValueOnce(activeTask);
    const createdDelete = await service.createPendingAction(ctx, {
      actionType: "TASK_DELETE",
      resourceId: TASK_ID,
    });
    expect(createdDelete.payload.expectedVersion).toBe(4);

    // Valid TASK_PURGE binds expectedVersion = 5
    findTask.mockResolvedValueOnce(trashedTask);
    const createdPurge = await service.createPendingAction(ctx, {
      actionType: "TASK_PURGE",
      resourceId: TASK_ID,
    });
    expect(createdPurge.payload.expectedVersion).toBe(5);
  });

  it("rejects stale confirmations when task version changed before confirm", async () => {
    const staleAction = makeAction({
      payload: { taskId: TASK_ID, actionType: "TASK_DELETE", expectedVersion: 1 },
    });
    const modifiedTask = makeTask({ version: 2 });
    const softDeleteSpy = vi.fn();

    const { unitOfWork, pendingActionRepository, taskRepository, clock } = makeDeps(
      {
        consumeAndConfirm: vi.fn(async () => ({
          outcome: "confirmed" as const,
          action: { ...staleAction, status: "CONFIRMED" as const },
        })),
      },
      {
        findById: vi.fn(async () => modifiedTask),
        softDelete: softDeleteSpy,
      },
    );

    const service = createConfirmationService({
      pendingActionRepository,
      taskRepository,
      unitOfWork,
      clock,
    });

    await expect(service.confirm(makeCtx(), ACTION_ID)).rejects.toBeInstanceOf(ConflictError);
    expect(softDeleteSpy).not.toHaveBeenCalled();
  });

  it("handles C-2 expired outcomes outside tx, not_found, already_resolved, and expire()", async () => {
    const expiredAction = makeAction({ status: "EXPIRED", resolvedAt: NOW });
    const { unitOfWork, pendingActionRepository, taskRepository, clock } = makeDeps({
      consumeAndConfirm: vi
        .fn()
        .mockResolvedValueOnce({ outcome: "expired", action: expiredAction })
        .mockResolvedValueOnce({ outcome: "already_resolved", action: expiredAction })
        .mockResolvedValueOnce({ outcome: "not_found" }),
      cancel: vi
        .fn()
        .mockResolvedValueOnce({ outcome: "expired", action: expiredAction })
        .mockResolvedValueOnce({ outcome: "already_resolved", action: expiredAction })
        .mockResolvedValueOnce({ outcome: "not_found" }),
      findById: vi
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(makeAction({ status: "CONFIRMED", resolvedAt: NOW }))
        .mockResolvedValueOnce(expiredAction),
    });

    expect(() =>
      createConfirmationService({
        pendingActionRepository,
        taskRepository,
        unitOfWork,
        clock,
        expiryMinutes: 0,
      }),
    ).toThrow(ValidationError);

    const service = createConfirmationService({
      pendingActionRepository,
      taskRepository,
      unitOfWork,
      clock,
    });
    const ctx = makeCtx();

    await expect(service.confirm(ctx, ACTION_ID)).rejects.toBeInstanceOf(ConflictError);
    await expect(service.confirm(ctx, ACTION_ID)).rejects.toBeInstanceOf(ConflictError);
    await expect(service.confirm(ctx, ACTION_ID)).rejects.toBeInstanceOf(NotFoundError);

    await expect(service.cancel(ctx, ACTION_ID)).rejects.toBeInstanceOf(ConflictError);
    await expect(service.cancel(ctx, ACTION_ID)).rejects.toBeInstanceOf(ConflictError);
    await expect(service.cancel(ctx, ACTION_ID)).rejects.toBeInstanceOf(NotFoundError);

    await expect(service.getById(ctx, ACTION_ID)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.expire(ctx, ACTION_ID)).rejects.toBeInstanceOf(ConflictError);
    expect((await service.expire(ctx, ACTION_ID)).status).toBe("EXPIRED");
  });

  it("covers conversation validation, missing/changed target states, and expire() PENDING transition", async () => {
    const activeTask = makeTask({ version: 2, deletedAt: null });
    const trashedTask = makeTask({ version: 2, deletedAt: NOW });
    const conv = createConversationEntity({
      id: asConversationId("conv-1"),
      ownerId: OWNER_A,
      nowIso: NOW,
    });

    const findConv = vi.fn(async () => conv);
    const conversationRepository = {
      findConversationById: findConv,
    } as unknown as ConversationRepository;

    const { unitOfWork, pendingActionRepository, taskRepository, clock } = makeDeps(
      {
        create: vi.fn(async (_o, input) => makeAction({ payload: input.payload })),
        consumeAndConfirm: vi
          .fn()
          .mockResolvedValueOnce({
            outcome: "confirmed",
            action: makeAction({ payload: {} }), // missing expectedVersion
          })
          .mockResolvedValueOnce({
            outcome: "confirmed",
            action: makeAction({ payload: { expectedVersion: 2 } }), // task missing
          })
          .mockResolvedValueOnce({
            outcome: "confirmed",
            action: makeAction({ actionType: "TASK_DELETE", payload: { expectedVersion: 2 } }), // already trashed
          })
          .mockResolvedValueOnce({
            outcome: "confirmed",
            action: makeAction({ actionType: "TASK_DELETE", payload: { expectedVersion: 2 } }), // softDelete returns null
          })
          .mockResolvedValueOnce({
            outcome: "confirmed",
            action: makeAction({ actionType: "TASK_PURGE", payload: { expectedVersion: 2 } }), // active instead of trashed
          })
          .mockResolvedValueOnce({
            outcome: "confirmed",
            action: makeAction({ actionType: "TASK_PURGE", payload: { expectedVersion: 1 } }), // stale purge version
          })
          .mockResolvedValueOnce({
            outcome: "confirmed",
            action: makeAction({ actionType: "TASK_PURGE", payload: { expectedVersion: 2 } }), // purge returns false
          }),
        findById: vi
          .fn()
          .mockResolvedValueOnce(makeAction({ status: "PENDING" }))
          .mockResolvedValueOnce(makeAction({ status: "PENDING" })),
        markExpired: vi
          .fn()
          .mockResolvedValueOnce(makeAction({ status: "EXPIRED", resolvedAt: NOW }))
          .mockResolvedValueOnce(null),
      },
      {
        findById: vi
          .fn()
          .mockResolvedValueOnce(activeTask) // createPendingAction foreign conv check
          .mockResolvedValueOnce(activeTask) // createPendingAction valid conv check
          .mockResolvedValueOnce(null) // confirm task missing
          .mockResolvedValueOnce(trashedTask) // confirm TASK_DELETE already trashed
          .mockResolvedValueOnce(activeTask) // confirm TASK_DELETE softDelete null
          .mockResolvedValueOnce(activeTask) // confirm TASK_PURGE active
          .mockResolvedValueOnce(trashedTask) // confirm TASK_PURGE stale version
          .mockResolvedValueOnce(trashedTask), // confirm TASK_PURGE purge false
        softDelete: vi.fn(async () => null),
        purge: vi.fn(async () => false),
      },
    );

    const service = createConfirmationService({
      pendingActionRepository,
      taskRepository,
      conversationRepository,
      unitOfWork,
      clock,
    });
    const ctx = makeCtx();

    // Missing/foreign conversationId
    findConv.mockResolvedValueOnce(null as unknown as typeof conv);
    await expect(
      service.createPendingAction(ctx, {
        actionType: "TASK_DELETE",
        resourceId: TASK_ID,
        conversationId: asConversationId("conv-missing"),
      }),
    ).rejects.toBeInstanceOf(NotFoundError);

    // Valid conversationId
    const createdWithConv = await service.createPendingAction(ctx, {
      actionType: "TASK_DELETE",
      resourceId: TASK_ID,
      conversationId: conv.id,
    });
    expect(createdWithConv.payload.expectedVersion).toBe(2);

    // Invalid actionId
    await expect(service.getById(ctx, "   " as PendingActionId)).rejects.toBeInstanceOf(
      ValidationError,
    );

    // Confirm edge cases
    await expect(service.confirm(ctx, ACTION_ID)).rejects.toBeInstanceOf(ConflictError); // missing expectedVersion
    await expect(service.confirm(ctx, ACTION_ID)).rejects.toBeInstanceOf(NotFoundError); // task missing
    await expect(service.confirm(ctx, ACTION_ID)).rejects.toBeInstanceOf(ConflictError); // TASK_DELETE already trashed
    await expect(service.confirm(ctx, ACTION_ID)).rejects.toBeInstanceOf(NotFoundError); // softDelete null
    await expect(service.confirm(ctx, ACTION_ID)).rejects.toBeInstanceOf(ConflictError); // TASK_PURGE active
    await expect(service.confirm(ctx, ACTION_ID)).rejects.toBeInstanceOf(ConflictError); // TASK_PURGE stale version
    await expect(service.confirm(ctx, ACTION_ID)).rejects.toBeInstanceOf(NotFoundError); // purge false

    // expire() on PENDING and null markExpired
    expect((await service.expire(ctx, ACTION_ID)).status).toBe("EXPIRED");
    await expect(service.expire(ctx, ACTION_ID)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("covers standalone cancel success, unsupported actionType rollback, missing/CANCELLED expire, and upper expiry bound", async () => {
    const activeAction = makeAction({ status: "PENDING" });
    const cancelledAction = makeAction({ status: "CANCELLED", resolvedAt: NOW });
    const softDeleteSpy = vi.fn();
    const purgeSpy = vi.fn();

    const { unitOfWork, pendingActionRepository, taskRepository, clock } = makeDeps(
      {
        cancel: vi.fn(async () => ({ outcome: "cancelled" as const, action: cancelledAction })),
        consumeAndConfirm: vi.fn(async () => ({
          outcome: "confirmed" as const,
          action: makeAction({
            actionType: "UNSUPPORTED_TYPE" as never,
            payload: { expectedVersion: 1 },
          }),
        })),
        findById: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(cancelledAction),
      },
      {
        findById: vi.fn(async () => makeTask({ version: 1 })),
        softDelete: softDeleteSpy,
        purge: purgeSpy,
      },
    );

    expect(() =>
      createConfirmationService({
        pendingActionRepository,
        taskRepository,
        unitOfWork,
        clock,
        expiryMinutes: 1441,
      }),
    ).toThrow(ValidationError);

    const service = createConfirmationService({
      pendingActionRepository,
      taskRepository,
      unitOfWork,
      clock,
    });
    const ctx = makeCtx();

    // Standalone cancel returns CANCELLED result without touching task mutations
    const cancelled = await service.cancel(ctx, ACTION_ID);
    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.action.status).toBe("CANCELLED");

    // Unsupported actionType throws ConflictError inside transaction without mutating task
    await expect(service.confirm(ctx, ACTION_ID)).rejects.toBeInstanceOf(ConflictError);
    expect(softDeleteSpy).not.toHaveBeenCalled();
    expect(purgeSpy).not.toHaveBeenCalled();

    // expire() on missing/foreign confirmation -> NotFoundError
    await expect(service.expire(ctx, ACTION_ID)).rejects.toBeInstanceOf(NotFoundError);

    // expire() on CANCELLED confirmation -> ConflictError
    await expect(service.expire(ctx, cancelledAction.id)).rejects.toBeInstanceOf(ConflictError);

    // Invalid pendingActionId rejected cleanly on cancel and expire
    await expect(service.cancel(ctx, "   " as PendingActionId)).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(service.expire(ctx, "   " as PendingActionId)).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(activeAction.status).toBe("PENDING");
  });
});
