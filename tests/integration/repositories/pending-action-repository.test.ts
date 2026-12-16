import { describe, expect, it } from "vitest";
import { asOwnerId, asPendingActionId } from "@/domain/ids";
import { ConflictError, NotFoundError } from "@/infrastructure/errors";
import { InMemoryConversationRepository } from "@/repositories/in-memory/in-memory-conversation-repository";
import { InMemoryPendingActionRepository } from "@/repositories/in-memory/in-memory-pending-action-repository";
import { InMemoryStore, InMemoryUnitOfWork } from "@/repositories/in-memory/in-memory-store";
import { InMemoryTaskRepository } from "@/repositories/in-memory/in-memory-task-repository";

const OWNER_A = asOwnerId("owner-a");
const OWNER_B = asOwnerId("owner-b");

describe("repositories/in-memory/InMemoryPendingActionRepository (C-2, C-7)", () => {
  it("persists EXPIRED status when confirming or cancelling an expired action while rejecting operation (C-2)", async () => {
    const store = new InMemoryStore({ now: () => "2026-12-16T10:00:00.000Z" });
    const uow = new InMemoryUnitOfWork(store);
    const taskRepo = new InMemoryTaskRepository(store);
    const pendingRepo = new InMemoryPendingActionRepository(store);

    const task = await taskRepo.create(OWNER_A, { title: "Target task" });
    const action = await pendingRepo.create(OWNER_A, {
      actionType: "TASK_DELETE",
      resourceId: task.id,
      summary: "Delete task",
      payload: { taskId: task.id },
      nowIso: "2026-12-16T10:00:00.000Z",
    });

    // Simulate WP-1C ConfirmationService contract inside runInTransaction
    const invokeConfirmContract = async (resolvedAt: string) => {
      const outcomeResult = await uow.runInTransaction(async () => {
        const res = await pendingRepo.consumeAndConfirm(OWNER_A, action.id, resolvedAt);
        if (res.outcome === "confirmed") {
          await taskRepo.softDelete(OWNER_A, task.id, resolvedAt);
        }
        return res;
      });
      if (outcomeResult.outcome === "expired") {
        throw new ConflictError("Pending action has expired.");
      }
      if (outcomeResult.outcome === "already_resolved") {
        throw new ConflictError("Pending action is already resolved.");
      }
      return outcomeResult;
    };

    // Confirm after 10-minute expiry: rejects with ConflictError, leaves task active, persists EXPIRED
    await expect(invokeConfirmContract("2026-12-16T10:10:00.000Z")).rejects.toBeInstanceOf(
      ConflictError,
    );
    const persistedAfterExpiry = await pendingRepo.findById(OWNER_A, action.id);
    expect(persistedAfterExpiry?.status).toBe("EXPIRED");
    expect((await taskRepo.findById(OWNER_A, task.id))?.deletedAt).toBeNull();

    // Retries observe already_resolved
    const retry = await pendingRepo.consumeAndConfirm(
      OWNER_A,
      action.id,
      "2026-12-16T10:11:00.000Z",
    );
    expect(retry.outcome).toBe("already_resolved");

    // Cancel on another expired action also persists EXPIRED
    const action2 = await pendingRepo.create(OWNER_A, {
      actionType: "TASK_DELETE",
      resourceId: task.id,
      summary: "Cancel expired",
      payload: {},
      nowIso: "2026-12-16T10:00:00.000Z",
    });
    const cancelRes = await pendingRepo.cancel(OWNER_A, action2.id, "2026-12-16T10:15:00.000Z");
    expect(cancelRes.outcome).toBe("expired");
    expect((await pendingRepo.findById(OWNER_A, action2.id))?.status).toBe("EXPIRED");
  });

  it("rolls back confirmation + mutation together on failure and allows valid retry before expiry (C-7)", async () => {
    const store = new InMemoryStore({ now: () => "2026-12-16T10:00:00.000Z" });
    const uow = new InMemoryUnitOfWork(store);
    const taskRepo = new InMemoryTaskRepository(store);
    const pendingRepo = new InMemoryPendingActionRepository(store);

    const task = await taskRepo.create(OWNER_A, { title: "Retryable task" });
    const action = await pendingRepo.create(OWNER_A, {
      actionType: "TASK_DELETE",
      resourceId: task.id,
      summary: "Delete task",
      payload: { taskId: task.id },
      nowIso: "2026-12-16T10:00:00.000Z",
    });

    // Valid consumeAndConfirm followed by failing task mutation rolls back BOTH
    await expect(
      uow.runInTransaction(async () => {
        const res = await pendingRepo.consumeAndConfirm(
          OWNER_A,
          action.id,
          "2026-12-16T10:02:00.000Z",
        );
        expect(res.outcome).toBe("confirmed");
        await taskRepo.softDelete(OWNER_A, task.id, "2026-12-16T10:02:00.000Z");
        throw new Error("Simulated downstream mutation failure");
      }),
    ).rejects.toThrow("Simulated downstream mutation failure");

    expect((await pendingRepo.findById(OWNER_A, action.id))?.status).toBe("PENDING");
    expect(await taskRepo.findById(OWNER_A, task.id)).not.toBeNull();

    // Valid retry before expiry succeeds once
    const retryRes = await uow.runInTransaction(async () => {
      const res = await pendingRepo.consumeAndConfirm(
        OWNER_A,
        action.id,
        "2026-12-16T10:03:00.000Z",
      );
      if (res.outcome === "confirmed") {
        await taskRepo.softDelete(OWNER_A, task.id, "2026-12-16T10:03:00.000Z");
      }
      return res;
    });
    expect(retryRes.outcome).toBe("confirmed");
    expect((await pendingRepo.findById(OWNER_A, action.id))?.status).toBe("CONFIRMED");
    expect(await taskRepo.findById(OWNER_A, task.id)).toBeNull();
  });

  it("enforces concurrent replay protection (at-most-once confirmation) and owner isolation", async () => {
    const store = new InMemoryStore({ now: () => "2026-12-16T10:00:00.000Z" });
    const taskRepo = new InMemoryTaskRepository(store);
    const pendingRepo = new InMemoryPendingActionRepository(store);

    const task = await taskRepo.create(OWNER_A, { title: "Concurrent confirm target" });
    const action = await pendingRepo.create(OWNER_A, {
      actionType: "TASK_DELETE",
      resourceId: task.id,
      summary: "Delete once",
      payload: {},
      nowIso: "2026-12-16T10:00:00.000Z",
    });

    // Foreign owner cannot see, create for foreign task, or confirm
    await expect(
      pendingRepo.create(OWNER_B, {
        actionType: "TASK_DELETE",
        resourceId: task.id,
        summary: "Hijack",
        payload: {},
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await pendingRepo.findById(OWNER_B, action.id)).toBeNull();
    expect(
      (await pendingRepo.consumeAndConfirm(OWNER_B, action.id, "2026-12-16T10:01:00.000Z")).outcome,
    ).toBe("not_found");

    // Concurrent Promise.all confirmations allow exactly one confirmed outcome
    const results = await Promise.all([
      pendingRepo.consumeAndConfirm(OWNER_A, action.id, "2026-12-16T10:01:00.000Z"),
      pendingRepo.consumeAndConfirm(OWNER_A, action.id, "2026-12-16T10:01:00.000Z"),
      pendingRepo.consumeAndConfirm(OWNER_A, action.id, "2026-12-16T10:01:00.000Z"),
    ]);

    const confirmedCount = results.filter((r) => r.outcome === "confirmed").length;
    const alreadyResolvedCount = results.filter((r) => r.outcome === "already_resolved").length;
    expect(confirmedCount).toBe(1);
    expect(alreadyResolvedCount).toBe(2);

    // Cancel and markExpired coverage across active, already-resolved, and missing actions
    const convRepo = new InMemoryConversationRepository(store);
    const convB = await convRepo.createConversation(OWNER_B, { title: "B conv" });
    await expect(
      pendingRepo.create(OWNER_A, {
        conversationId: convB.id,
        actionType: "TASK_DELETE",
        resourceId: task.id,
        summary: "Foreign conv",
        payload: {},
      }),
    ).rejects.toBeInstanceOf(NotFoundError);

    const cancelable = await pendingRepo.create(OWNER_A, {
      actionType: "TASK_DELETE",
      resourceId: task.id,
      summary: "Cancelable",
      payload: {},
      nowIso: "2026-12-16T10:00:00.000Z",
    });
    expect(
      (await pendingRepo.cancel(OWNER_A, cancelable.id, "2026-12-16T10:01:00.000Z")).outcome,
    ).toBe("cancelled");
    expect(
      (await pendingRepo.cancel(OWNER_A, cancelable.id, "2026-12-16T10:02:00.000Z")).outcome,
    ).toBe("already_resolved");
    expect(
      (await pendingRepo.cancel(OWNER_A, asPendingActionId("missing"), "2026-12-16T10:02:00.000Z"))
        .outcome,
    ).toBe("not_found");
    expect(await pendingRepo.markExpired(OWNER_A, cancelable.id)).toBeNull();
    expect(await pendingRepo.markExpired(OWNER_B, action.id)).toBeNull();

    const expirable = await pendingRepo.create(OWNER_A, {
      actionType: "TASK_DELETE",
      resourceId: task.id,
      summary: "Mark expired",
      payload: {},
      nowIso: "2026-12-16T10:00:00.000Z",
    });
    const marked = await pendingRepo.markExpired(OWNER_A, expirable.id, "2026-12-16T10:12:00.000Z");
    expect(marked?.status).toBe("EXPIRED");
    expect((await pendingRepo.markExpired(OWNER_A, expirable.id))?.status).toBe("EXPIRED");
  });
});
