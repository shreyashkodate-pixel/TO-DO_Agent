import { describe, expect, it } from "vitest";
import { asOwnerId, asProjectId } from "@/domain/ids";
import { ConflictError, ForbiddenError, NotFoundError } from "@/infrastructure/errors";
import { InMemoryPendingActionRepository } from "@/repositories/in-memory/in-memory-pending-action-repository";
import { InMemoryStore, InMemoryUnitOfWork } from "@/repositories/in-memory/in-memory-store";
import { InMemoryTaskRepository } from "@/repositories/in-memory/in-memory-task-repository";
import { createConfirmationService } from "@/services/confirmation-service";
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
  const pendingActionRepository = new InMemoryPendingActionRepository(store);
  const taskService = createTaskService({ taskRepository, unitOfWork, clock });
  const confirmationService = createConfirmationService({
    pendingActionRepository,
    taskRepository,
    unitOfWork,
    clock,
  });

  const ctxA = createServiceContext({
    identity: { ownerId: OWNER_A, source: "synthetic_test", isSynthetic: true },
    requestId: "req-a",
    timezone: "Asia/Kolkata",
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
    pendingActionRepository,
    taskService,
    confirmationService,
    clock,
    ctxA,
    ctxB,
  };
}

describe("services/TaskService (integration with InMemoryStore & UnitOfWork)", () => {
  it("enforces two-owner isolation, parentTaskId ownership, and nullable projectId slot", async () => {
    const { taskService, ctxA, ctxB } = makeHarness();

    const parentA = await taskService.create(ctxA, {
      title: "Parent A",
      projectId: asProjectId("proj-1"),
    });
    expect(parentA.projectId).toBe("proj-1");
    expect(parentA.priority).toBe("MEDIUM");

    const childA = await taskService.create(ctxA, {
      title: "Child A",
      parentTaskId: parentA.id,
      dueAtExpression: "tomorrow",
    });
    expect(childA.parentTaskId).toBe(parentA.id);

    // Owner B cannot read, update, complete, reopen, softDelete, restore, or use Owner A's task as parent
    await expect(taskService.getById(ctxB, parentA.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(taskService.update(ctxB, parentA.id, { title: "Hijack" })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(taskService.complete(ctxB, parentA.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(taskService.reopen(ctxB, parentA.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(taskService.softDelete(ctxB, parentA.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(taskService.restore(ctxB, parentA.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      taskService.create(ctxB, { title: "Cross-owner child", parentTaskId: parentA.id }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("enforces OD-WP1C-01 excludeCompleted in getPending across cursor pages and preserves PredicateWatch", async () => {
    const { taskService, unitOfWork, clock, ctxA } = makeHarness();

    // Create 3 pending tasks and 2 completed tasks interleaved by timestamp
    for (let i = 1; i <= 5; i++) {
      clock.setNow(`2026-12-16T10:0${i}:00.000Z`);
      await taskService.create(ctxA, {
        title: `Item ${i}`,
        status: i === 2 || i === 4 ? "COMPLETED" : "TODO",
      });
    }

    const page1 = await taskService.getPending(ctxA, {
      sortBy: "createdAt",
      sortOrder: "asc",
      limit: 2,
    });
    expect(page1.totalCount).toBe(3);
    expect(page1.items.map((t) => t.title)).toEqual(["Item 1", "Item 3"]);
    expect(page1.nextCursor).not.toBeNull();

    const page2 = await taskService.getPending(ctxA, {
      sortBy: "createdAt",
      sortOrder: "asc",
      limit: 2,
      cursor: page1.nextCursor!,
    });
    expect(page2.totalCount).toBe(3);
    expect(page2.items.map((t) => t.title)).toEqual(["Item 5"]);
    expect(page2.nextCursor).toBeNull();

    // MVCC PredicateWatch still detects phantom pending insertion inside nested transaction
    await unitOfWork.runInTransaction(async () => {
      let resolveScan!: () => void;
      const scanned = new Promise<void>((r) => {
        resolveScan = r;
      });
      let resolveInsert!: () => void;
      const inserted = new Promise<void>((r) => {
        resolveInsert = r;
      });

      const reader = unitOfWork.runInTransaction(async () => {
        await taskService.getPending(ctxA);
        resolveScan();
        await inserted;
        await taskService.create(ctxA, { title: "Writer dependent" });
      });

      await scanned;
      await unitOfWork.runInTransaction(async () => {
        await taskService.create(ctxA, { title: "Phantom pending", status: "TODO" });
      });
      resolveInsert();

      await expect(reader).rejects.toBeInstanceOf(ConflictError);
    });
  });

  it("enforces OD-WP1C-02 idempotent complete/reopen, expectedVersion concurrency, and Trash/purge lifecycle", async () => {
    const { taskService, confirmationService, clock, ctxA } = makeHarness();

    const t = await taskService.create(ctxA, { title: "Lifecycle task" });
    expect(t.version).toBe(1);

    // Idempotent reopen on active TODO keeps version 1
    const reopenedActive = await taskService.reopen(ctxA, t.id);
    expect(reopenedActive.version).toBe(1);
    expect(reopenedActive.completedAt).toBeNull();

    clock.setNow("2026-12-16T10:05:00.000Z");
    const completed = await taskService.complete(ctxA, t.id, { expectedVersion: 1 });
    expect(completed.status).toBe("COMPLETED");
    expect(completed.completedAt).toBe("2026-12-16T10:05:00.000Z");
    expect(completed.version).toBe(2);

    // Idempotent complete at later time preserves completedAt and version
    clock.setNow("2026-12-16T10:06:00.000Z");
    const completedAgain = await taskService.complete(ctxA, t.id);
    expect(completedAgain.completedAt).toBe("2026-12-16T10:05:00.000Z");
    expect(completedAgain.version).toBe(2);

    // Stale expectedVersion on update fails with ConflictError
    await expect(
      taskService.update(ctxA, t.id, { title: "Stale" }, { expectedVersion: 1 }),
    ).rejects.toBeInstanceOf(ConflictError);

    const reopened = await taskService.reopen(ctxA, t.id, { expectedVersion: 2 });
    expect(reopened.status).toBe("TODO");
    expect(reopened.completedAt).toBeNull();
    expect(reopened.version).toBe(3);

    // Soft-delete -> Trash -> Restore -> Soft-delete -> Confirmed Purge
    await taskService.softDelete(ctxA, t.id);
    await expect(taskService.getById(ctxA, t.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(
      (await taskService.getById(ctxA, t.id, { includeDeleted: true })).deletedAt,
    ).not.toBeNull();

    const restored = await taskService.restore(ctxA, t.id);
    expect(restored.deletedAt).toBeNull();

    await taskService.softDelete(ctxA, t.id);
    const purgeAction = await confirmationService.createPendingAction(ctxA, {
      actionType: "TASK_PURGE",
      resourceId: t.id,
    });

    // Unconfirmed action fails purge
    await expect(
      taskService.purge(ctxA, t.id, { confirmedActionId: purgeAction.id }),
    ).rejects.toBeInstanceOf(ConflictError);

    // Confirming TASK_PURGE via ConfirmationService purges permanently
    const confirmed = await confirmationService.confirm(ctxA, purgeAction.id);
    expect(confirmed.status).toBe("CONFIRMED");
    expect(confirmed.task).toBeNull();
    await expect(taskService.getById(ctxA, t.id, { includeDeleted: true })).rejects.toBeInstanceOf(
      NotFoundError,
    );

    // Direct purge with forged/missing confirmation fails closed
    const t2 = await taskService.create(ctxA, { title: "Protected" });
    await taskService.softDelete(ctxA, t2.id);
    await expect(
      taskService.purge(ctxA, t2.id, { confirmedActionId: purgeAction.id }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("enforces trashed-task rejections, stale reopen version, list/purge owner isolation, direct purge success, and rollback", async () => {
    const {
      unitOfWork,
      pendingActionRepository,
      taskService,
      confirmationService,
      clock,
      ctxA,
      ctxB,
    } = makeHarness();

    const task = await taskService.create(ctxA, {
      title: "Lifecycle & Rollback",
      dueAtExpression: "today",
    });
    expect(task.dueAt).not.toBeNull();

    // Clear dueAt via dueAtExpression: null
    const cleared = await taskService.update(ctxA, task.id, { dueAtExpression: null });
    expect(cleared.dueAt).toBeNull();
    expect(cleared.isOverdue).toBe(false);

    // Complete -> reopen stale expectedVersion rejects cleanly
    await taskService.complete(ctxA, task.id, { expectedVersion: cleared.version }); // v3
    await expect(taskService.reopen(ctxA, task.id, { expectedVersion: 1 })).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect((await taskService.getById(ctxA, task.id)).status).toBe("COMPLETED");

    // Restore on non-trashed task fails with ConflictError
    await expect(taskService.restore(ctxA, task.id)).rejects.toBeInstanceOf(ConflictError);

    // Owner B cannot list, getPending, or purge Owner A's task
    expect((await taskService.list(ctxB)).totalCount).toBe(0);
    expect((await taskService.getPending(ctxB)).totalCount).toBe(0);

    // Transaction rollback when softDelete/restore throws downstream inside UnitOfWork
    await expect(
      unitOfWork.runInTransaction(async () => {
        await taskService.softDelete(ctxA, task.id);
        throw new Error("Simulated post-delete failure");
      }),
    ).rejects.toThrow("Simulated post-delete failure");
    expect((await taskService.getById(ctxA, task.id)).deletedAt).toBeNull();

    // Soft-delete -> verify trashed guards (update, double softDelete, complete, reopen, active purge)
    await taskService.softDelete(ctxA, task.id);
    await expect(
      taskService.update(ctxA, task.id, { title: "Edit in trash" }),
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(taskService.softDelete(ctxA, task.id)).rejects.toBeInstanceOf(ConflictError);
    await expect(taskService.complete(ctxA, task.id)).rejects.toBeInstanceOf(ConflictError);
    await expect(taskService.reopen(ctxA, task.id)).rejects.toBeInstanceOf(ConflictError);

    // Rollback restore failure
    await expect(
      unitOfWork.runInTransaction(async () => {
        await taskService.restore(ctxA, task.id);
        throw new Error("Simulated post-restore failure");
      }),
    ).rejects.toThrow("Simulated post-restore failure");
    expect(
      (await taskService.getById(ctxA, task.id, { includeDeleted: true })).deletedAt,
    ).not.toBeNull();

    // Direct TaskService.purge() with confirmed authorization proof succeeds and enforces owner scope
    const purgeAction = await confirmationService.createPendingAction(ctxA, {
      actionType: "TASK_PURGE",
      resourceId: task.id,
    });
    await unitOfWork.runInTransaction(async () => {
      await pendingActionRepository.consumeAndConfirm(OWNER_A, purgeAction.id, clock.nowIso());
    });

    // Foreign owner purge rejected with NotFoundError and task stays intact
    await expect(
      taskService.purge(ctxB, task.id, { confirmedActionId: purgeAction.id }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect((await taskService.getById(ctxA, task.id, { includeDeleted: true })).id).toBe(task.id);

    // Transaction rollback when purge throws after executing
    await expect(
      unitOfWork.runInTransaction(async () => {
        await taskService.purge(ctxA, task.id, { confirmedActionId: purgeAction.id });
        throw new Error("Simulated post-purge failure");
      }),
    ).rejects.toThrow("Simulated post-purge failure");
    expect((await taskService.getById(ctxA, task.id, { includeDeleted: true })).id).toBe(task.id);

    // Direct purge commits permanently
    const purged = await taskService.purge(ctxA, task.id, { confirmedActionId: purgeAction.id });
    expect(purged).toEqual({ purged: true, taskId: task.id });
    await expect(
      taskService.getById(ctxA, task.id, { includeDeleted: true }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
