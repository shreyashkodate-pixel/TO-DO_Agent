import { describe, expect, it, vi } from "vitest";
import { asOwnerId, asPendingActionId } from "@/domain/ids";
import { ConflictError, NotFoundError } from "@/infrastructure/errors";
import { InMemoryConversationRepository } from "@/repositories/in-memory/in-memory-conversation-repository";
import { InMemoryPendingActionRepository } from "@/repositories/in-memory/in-memory-pending-action-repository";
import { InMemoryStore, InMemoryUnitOfWork } from "@/repositories/in-memory/in-memory-store";
import { InMemoryTaskRepository } from "@/repositories/in-memory/in-memory-task-repository";
import { createConfirmationService } from "@/services/confirmation-service";
import { createConversationService } from "@/services/conversation-service";
import { createServiceContext } from "@/services/service-context";
import { createTaskService } from "@/services/task-service";

const OWNER_A = asOwnerId("owner-a");
const OWNER_B = asOwnerId("owner-b");

function makeHarness(initialIso = "2026-12-16T10:00:00.000Z") {
  let currentIso = initialIso;
  const clock = {
    nowIso: () => currentIso,
    setNow: (nextIso: string) => {
      currentIso = nextIso;
    },
  };
  const store = new InMemoryStore({ now: () => currentIso });
  const unitOfWork = new InMemoryUnitOfWork(store);
  const taskRepository = new InMemoryTaskRepository(store);
  const conversationRepository = new InMemoryConversationRepository(store);
  const pendingActionRepository = new InMemoryPendingActionRepository(store);
  const taskService = createTaskService({ taskRepository, unitOfWork, clock });
  const conversationService = createConversationService({
    conversationRepository,
    unitOfWork,
    clock,
  });
  const confirmationService = createConfirmationService({
    pendingActionRepository,
    taskRepository,
    conversationRepository,
    unitOfWork,
    clock,
    expiryMinutes: 10,
  });

  const ctxA = createServiceContext({
    identity: { ownerId: OWNER_A, source: "synthetic_test", isSynthetic: true },
    requestId: "req-a",
    timezone: "UTC",
  });
  const ctxB = createServiceContext({
    identity: { ownerId: OWNER_B, source: "synthetic_test", isSynthetic: true },
    requestId: "req-b",
    timezone: "UTC",
  });

  return {
    store,
    unitOfWork,
    taskRepository,
    conversationRepository,
    pendingActionRepository,
    taskService,
    conversationService,
    confirmationService,
    clock,
    ctxA,
    ctxB,
  };
}

describe("services/ConfirmationService (integration C-2, C-7 & expectedVersion binding)", () => {
  it("executes TASK_DELETE and TASK_PURGE end-to-end with owner isolation and replay protection", async () => {
    const { taskService, confirmationService, ctxA, ctxB } = makeHarness();

    const task = await taskService.create(ctxA, { title: "Confirm target" });
    const delAction = await confirmationService.createPendingAction(ctxA, {
      actionType: "TASK_DELETE",
      resourceId: task.id,
    });
    expect(delAction.payload.expectedVersion).toBe(1);

    // Foreign owner cannot view, confirm, or cancel
    await expect(confirmationService.getById(ctxB, delAction.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(confirmationService.confirm(ctxB, delAction.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(confirmationService.cancel(ctxB, delAction.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );

    const confirmedDel = await confirmationService.confirm(ctxA, delAction.id);
    expect(confirmedDel.status).toBe("CONFIRMED");
    expect(confirmedDel.task?.deletedAt).not.toBeNull();

    // Replay rejected
    await expect(confirmationService.confirm(ctxA, delAction.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
    await expect(confirmationService.cancel(ctxA, delAction.id)).rejects.toBeInstanceOf(
      ConflictError,
    );

    // Now create and confirm TASK_PURGE on trashed task
    const purgeAction = await confirmationService.createPendingAction(ctxA, {
      actionType: "TASK_PURGE",
      resourceId: task.id,
    });
    expect(purgeAction.payload.expectedVersion).toBe(2);

    const confirmedPurge = await confirmationService.confirm(ctxA, purgeAction.id);
    expect(confirmedPurge.status).toBe("CONFIRMED");
    expect(confirmedPurge.task).toBeNull();
    await expect(
      taskService.getById(ctxA, task.id, { includeDeleted: true }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("rejects stale confirmation when task version changed between creation and confirm", async () => {
    const { taskService, confirmationService, ctxA } = makeHarness();

    const task = await taskService.create(ctxA, { title: "Original" });
    const action = await confirmationService.createPendingAction(ctxA, {
      actionType: "TASK_DELETE",
      resourceId: task.id,
    });

    // Task is updated before confirmation is approved (version 1 -> 2)
    await taskService.update(ctxA, task.id, { title: "Modified unexpectedly" });

    await expect(confirmationService.confirm(ctxA, action.id)).rejects.toBeInstanceOf(
      ConflictError,
    );

    // Task remains active and confirmation rolled back cleanly from CONFIRMED to PENDING
    expect((await taskService.getById(ctxA, task.id)).deletedAt).toBeNull();
    expect((await confirmationService.getById(ctxA, action.id)).status).toBe("PENDING");
  });

  it("persists EXPIRED on expired confirm and cancel while throwing ConflictError and rejecting repeated attempts (C-2)", async () => {
    const { taskService, confirmationService, clock, ctxA } = makeHarness();

    const task1 = await taskService.create(ctxA, { title: "Expire confirm" });
    const action1 = await confirmationService.createPendingAction(ctxA, {
      actionType: "TASK_DELETE",
      resourceId: task1.id,
    });

    const task2 = await taskService.create(ctxA, { title: "Expire cancel" });
    const action2 = await confirmationService.createPendingAction(ctxA, {
      actionType: "TASK_DELETE",
      resourceId: task2.id,
    });

    // Advance past 10-minute TTL
    clock.setNow("2026-12-16T10:10:00.000Z");

    await expect(confirmationService.confirm(ctxA, action1.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect((await confirmationService.getById(ctxA, action1.id)).status).toBe("EXPIRED");
    expect((await taskService.getById(ctxA, task1.id)).deletedAt).toBeNull();

    // Repeated attempts after expiry reject deterministically
    await expect(confirmationService.confirm(ctxA, action1.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
    await expect(confirmationService.cancel(ctxA, action1.id)).rejects.toBeInstanceOf(
      ConflictError,
    );

    await expect(confirmationService.cancel(ctxA, action2.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect((await confirmationService.getById(ctxA, action2.id)).status).toBe("EXPIRED");
  });

  it("rolls back CONFIRMED -> PENDING on mutation failure and succeeds on valid retry before expiry (C-7)", async () => {
    const { taskRepository, taskService, confirmationService, clock, ctxA } = makeHarness();

    const task = await taskService.create(ctxA, { title: "Retryable delete" });
    const action = await confirmationService.createPendingAction(ctxA, {
      actionType: "TASK_DELETE",
      resourceId: task.id,
    });

    const spy = vi
      .spyOn(taskRepository, "softDelete")
      .mockRejectedValueOnce(new Error("Transient repository fault"));

    await expect(confirmationService.confirm(ctxA, action.id)).rejects.toThrow(
      "Transient repository fault",
    );
    spy.mockRestore();

    // Confirmation rolled back to PENDING and task remains active
    expect((await confirmationService.getById(ctxA, action.id)).status).toBe("PENDING");
    expect((await taskService.getById(ctxA, task.id)).deletedAt).toBeNull();

    // Valid retry before expiry succeeds once
    clock.setNow("2026-12-16T10:05:00.000Z");
    const retried = await confirmationService.confirm(ctxA, action.id);
    expect(retried.status).toBe("CONFIRMED");
    expect(retried.task?.deletedAt).toBe("2026-12-16T10:05:00.000Z");
  });

  it("allows at most one winner across concurrent confirm and cancel/confirm races", async () => {
    const { taskService, confirmationService, ctxA } = makeHarness();

    const t1 = await taskService.create(ctxA, { title: "Concurrent confirms" });
    const a1 = await confirmationService.createPendingAction(ctxA, {
      actionType: "TASK_DELETE",
      resourceId: t1.id,
    });

    const confirmSettled = await Promise.allSettled([
      confirmationService.confirm(ctxA, a1.id),
      confirmationService.confirm(ctxA, a1.id),
      confirmationService.confirm(ctxA, a1.id),
    ]);
    expect(confirmSettled.filter((r) => r.status === "fulfilled").length).toBe(1);
    const rejectedConfirms = confirmSettled.filter((r) => r.status === "rejected");
    expect(rejectedConfirms.length).toBe(2);
    for (const rejection of rejectedConfirms) {
      expect(rejection.reason).toBeInstanceOf(ConflictError);
    }
    expect((await confirmationService.getById(ctxA, a1.id)).status).toBe("CONFIRMED");
    expect(
      (await taskService.getById(ctxA, t1.id, { includeDeleted: true })).deletedAt,
    ).not.toBeNull();

    const t2 = await taskService.create(ctxA, { title: "Confirm vs Cancel race" });
    const a2 = await confirmationService.createPendingAction(ctxA, {
      actionType: "TASK_DELETE",
      resourceId: t2.id,
    });

    const raceSettled = await Promise.allSettled([
      confirmationService.cancel(ctxA, a2.id),
      confirmationService.confirm(ctxA, a2.id),
    ]);
    expect(raceSettled.filter((r) => r.status === "fulfilled").length).toBe(1);
    expect(raceSettled.filter((r) => r.status === "rejected").length).toBe(1);
  });

  it("enforces standalone cancel, expire ownership/state guards, and TASK_PURGE stale version & retry rollback", async () => {
    const {
      taskRepository,
      taskService,
      conversationService,
      confirmationService,
      clock,
      ctxA,
      ctxB,
    } = makeHarness();

    const task = await taskService.create(ctxA, { title: "Cancel & Purge Guard Target" });
    const convB = await conversationService.createConversation(ctxB, { title: "Foreign Conv" });

    // Ownership checks on createPendingAction (foreign task and foreign conversation)
    await expect(
      confirmationService.createPendingAction(ctxB, {
        actionType: "TASK_DELETE",
        resourceId: task.id,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      confirmationService.createPendingAction(ctxA, {
        actionType: "TASK_DELETE",
        resourceId: task.id,
        conversationId: convB.id,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);

    const action = await confirmationService.createPendingAction(ctxA, {
      actionType: "TASK_DELETE",
      resourceId: task.id,
    });

    // Foreign or missing expire() returns NotFoundError and leaves PENDING intact
    await expect(confirmationService.expire(ctxB, action.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      confirmationService.expire(ctxA, asPendingActionId("act-missing")),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect((await confirmationService.getById(ctxA, action.id)).status).toBe("PENDING");

    // Standalone cancel transitions to CANCELLED and leaves task active
    const cancelled = await confirmationService.cancel(ctxA, action.id);
    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.action.status).toBe("CANCELLED");
    expect((await taskService.getById(ctxA, task.id)).deletedAt).toBeNull();
    await expect(confirmationService.confirm(ctxA, action.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
    await expect(confirmationService.cancel(ctxA, action.id)).rejects.toBeInstanceOf(ConflictError);
    await expect(confirmationService.expire(ctxA, action.id)).rejects.toBeInstanceOf(ConflictError);

    // Explicit expire() rejects subsequent confirm/cancel and is idempotent on EXPIRED
    const actionForExpire = await confirmationService.createPendingAction(ctxA, {
      actionType: "TASK_DELETE",
      resourceId: task.id,
    });
    const expired = await confirmationService.expire(ctxA, actionForExpire.id);
    expect(expired.status).toBe("EXPIRED");
    expect((await confirmationService.expire(ctxA, actionForExpire.id)).status).toBe("EXPIRED");
    await expect(confirmationService.confirm(ctxA, actionForExpire.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
    await expect(confirmationService.cancel(ctxA, actionForExpire.id)).rejects.toBeInstanceOf(
      ConflictError,
    );

    // Move task to Trash and test TASK_PURGE stale expectedVersion rollback
    await taskService.softDelete(ctxA, task.id); // v2
    const stalePurgeAction = await confirmationService.createPendingAction(ctxA, {
      actionType: "TASK_PURGE",
      resourceId: task.id,
    });
    expect(stalePurgeAction.payload.expectedVersion).toBe(2);
    await taskService.restore(ctxA, task.id); // v3
    await taskService.softDelete(ctxA, task.id); // v4

    await expect(confirmationService.confirm(ctxA, stalePurgeAction.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect((await confirmationService.getById(ctxA, stalePurgeAction.id)).status).toBe("PENDING");
    expect(
      (await taskService.getById(ctxA, task.id, { includeDeleted: true })).deletedAt,
    ).not.toBeNull();

    // Fresh TASK_PURGE action: inject purge failure -> rolls back CONFIRMED -> PENDING -> retry succeeds
    const validPurgeAction = await confirmationService.createPendingAction(ctxA, {
      actionType: "TASK_PURGE",
      resourceId: task.id,
    });
    const purgeSpy = vi
      .spyOn(taskRepository, "purge")
      .mockRejectedValueOnce(new Error("Transient purge fault"));

    await expect(confirmationService.confirm(ctxA, validPurgeAction.id)).rejects.toThrow(
      "Transient purge fault",
    );
    purgeSpy.mockRestore();

    expect((await confirmationService.getById(ctxA, validPurgeAction.id)).status).toBe("PENDING");
    expect(
      (await taskService.getById(ctxA, task.id, { includeDeleted: true })).deletedAt,
    ).not.toBeNull();

    clock.setNow("2026-12-16T10:04:00.000Z");
    const retriedPurge = await confirmationService.confirm(ctxA, validPurgeAction.id);
    expect(retriedPurge.status).toBe("CONFIRMED");
    expect(retriedPurge.task).toBeNull();
    await expect(
      taskService.getById(ctxA, task.id, { includeDeleted: true }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(confirmationService.confirm(ctxA, validPurgeAction.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
  });
});
