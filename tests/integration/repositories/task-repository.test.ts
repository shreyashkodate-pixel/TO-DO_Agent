import { describe, expect, it } from "vitest";
import { asOwnerId, asPendingActionId, asProjectId, asTaskId } from "@/domain/ids";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/infrastructure/errors";
import { InMemoryPendingActionRepository } from "@/repositories/in-memory/in-memory-pending-action-repository";
import { InMemoryStore } from "@/repositories/in-memory/in-memory-store";
import { InMemoryTaskRepository } from "@/repositories/in-memory/in-memory-task-repository";

const OWNER_A = asOwnerId("owner-a");
const OWNER_B = asOwnerId("owner-b");

describe("repositories/in-memory/InMemoryTaskRepository (WP-1B)", () => {
  it("enforces two-owner isolation and defensive deep-clone immutability", async () => {
    const store = new InMemoryStore({ now: () => "2026-12-16T10:00:00.000Z" });
    const repo = new InMemoryTaskRepository(store);

    const created = await repo.create(OWNER_A, {
      title: "Owner A task",
      projectId: asProjectId("proj-slot-1"),
    });
    expect(created.projectId).toBe("proj-slot-1");
    expect(created.priority).toBe("MEDIUM");

    // Mutate returned object; stored copy must remain untouched
    (created as { title: string }).title = "Mutated externally";
    const fetchedA = await repo.findById(OWNER_A, created.id);
    expect(fetchedA?.title).toBe("Owner A task");

    // Owner B cannot find, list, update, softDelete, restore, or purge Owner A's task
    expect(await repo.findById(OWNER_B, created.id)).toBeNull();
    expect((await repo.list(OWNER_B)).items).toEqual([]);
    expect(await repo.update(OWNER_B, created.id, { title: "Hijack" })).toBeNull();
    expect(await repo.softDelete(OWNER_B, created.id, "2026-12-16T10:05:00Z")).toBeNull();
    expect(await repo.restore(OWNER_B, created.id, "2026-12-16T10:06:00Z")).toBeNull();
    expect(
      await repo.purge(OWNER_B, created.id, { confirmedActionId: asPendingActionId("act-any") }),
    ).toBe(false);
  });

  it("enforces OD-WP1B-02 same-owner parentTaskId and non-self-parent checks plus optimistic version", async () => {
    const store = new InMemoryStore({ now: () => "2026-12-16T10:00:00.000Z" });
    const repo = new InMemoryTaskRepository(store);

    const parentA = await repo.create(OWNER_A, { title: "Parent A" });
    const foreignParentB = await repo.create(OWNER_B, { title: "Parent B" });

    const childA = await repo.create(OWNER_A, {
      title: "Child A",
      parentTaskId: parentA.id,
    });
    expect(childA.parentTaskId).toBe(parentA.id);

    await expect(
      repo.create(OWNER_A, { title: "Cross-owner child", parentTaskId: foreignParentB.id }),
    ).rejects.toBeInstanceOf(NotFoundError);

    await expect(
      repo.update(OWNER_A, childA.id, { parentTaskId: childA.id }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      repo.update(OWNER_A, childA.id, { parentTaskId: foreignParentB.id }),
    ).rejects.toBeInstanceOf(NotFoundError);

    const updated = await repo.update(
      OWNER_A,
      childA.id,
      { title: "Updated child" },
      { expectedVersion: 1 },
    );
    expect(updated?.version).toBe(2);

    await expect(
      repo.update(OWNER_A, childA.id, { title: "Stale" }, { expectedVersion: 1 }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("supports view filters (inbox, today, upcoming, completed, trash), search, sorting, and cursor pagination", async () => {
    const store = new InMemoryStore({ now: () => "2026-12-16T10:00:00.000Z" });
    const repo = new InMemoryTaskRepository(store);

    const inboxTask = await repo.create(OWNER_A, {
      title: "Inbox alpha",
      priority: "LOW",
      nowIso: "2026-12-16T10:00:00.000Z",
    });
    const todayTask = await repo.create(OWNER_A, {
      title: "Today beta",
      priority: "URGENT",
      dueAt: "2026-12-16T18:00:00.000Z", // 23:30 IST on Dec 16
      nowIso: "2026-12-16T10:01:00.000Z",
    });
    const upcomingTask = await repo.create(OWNER_A, {
      title: "Upcoming gamma",
      priority: "HIGH",
      dueAt: "2026-12-19T12:00:00.000Z",
      nowIso: "2026-12-16T10:02:00.000Z",
    });
    const completedTask = await repo.create(OWNER_A, {
      title: "Done delta",
      status: "COMPLETED",
      nowIso: "2026-12-16T10:03:00.000Z",
    });
    const trashedTask = await repo.create(OWNER_A, {
      title: "Trash epsilon",
      nowIso: "2026-12-16T10:04:00.000Z",
    });
    await repo.softDelete(OWNER_A, trashedTask.id, "2026-12-16T10:05:00.000Z");

    expect((await repo.list(OWNER_A, { view: "inbox" })).items.map((t) => t.id)).toEqual([
      inboxTask.id,
    ]);
    expect(
      (
        await repo.list(OWNER_A, {
          view: "today",
          nowIso: "2026-12-16T10:00:00.000Z",
          timezone: "Asia/Kolkata",
        })
      ).items.map((t) => t.id),
    ).toEqual([todayTask.id]);
    expect(
      (
        await repo.list(OWNER_A, {
          view: "upcoming",
          nowIso: "2026-12-16T10:00:00.000Z",
          timezone: "UTC",
        })
      ).items.map((t) => t.id),
    ).toEqual([upcomingTask.id, todayTask.id]);
    expect((await repo.list(OWNER_A, { view: "completed" })).items.map((t) => t.id)).toEqual([
      completedTask.id,
    ]);
    expect((await repo.list(OWNER_A, { view: "trash" })).items.map((t) => t.id)).toEqual([
      trashedTask.id,
    ]);

    // Search + priority sorting + cursor pagination
    const page1 = await repo.list(OWNER_A, {
      view: "all",
      sortBy: "priority",
      sortOrder: "desc",
      limit: 2,
    });
    expect(page1.totalCount).toBe(4);
    expect(page1.items.map((t) => t.id)).toEqual([todayTask.id, upcomingTask.id]);
    expect(page1.nextCursor).not.toBeNull();

    const page2 = await repo.list(OWNER_A, {
      view: "all",
      sortBy: "priority",
      sortOrder: "desc",
      limit: 2,
      cursor: page1.nextCursor!,
    });
    expect(page2.items.length).toBe(2);
    expect(page2.nextCursor).toBeNull();
    expect(page2.items.map((t) => t.id)).toContain(inboxTask.id);
    expect(page2.items.map((t) => t.id)).toContain(completedTask.id);

    // Search filter
    const searchRes = await repo.list(OWNER_A, { search: "GAMMA" });
    expect(searchRes.items.map((t) => t.id)).toEqual([upcomingTask.id]);

    // dueAfter, dueBefore, parentTaskId, title/dueAt sort, restore, and invalid query guards
    const dueRange = await repo.list(OWNER_A, {
      dueAfter: "2026-12-16T12:00:00.000Z",
      dueBefore: "2026-12-18T00:00:00.000Z",
      sortBy: "dueAt",
      sortOrder: "asc",
    });
    expect(dueRange.items.map((t) => t.id)).toEqual([todayTask.id]);

    const byTitle = await repo.list(OWNER_A, { sortBy: "title", sortOrder: "asc" });
    expect(byTitle.items[0]?.title).toBe("Done delta");

    const restored = await repo.restore(OWNER_A, trashedTask.id, "2026-12-16T10:06:00.000Z");
    expect(restored?.deletedAt).toBeNull();
    await expect(
      repo.restore(OWNER_A, trashedTask.id, "2026-12-16T10:07:00.000Z"),
    ).rejects.toBeInstanceOf(ConflictError);

    await expect(repo.list(OWNER_A, { limit: 101 })).rejects.toBeInstanceOf(ValidationError);
    await expect(repo.list(OWNER_A, { cursor: "not-valid-base64" })).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(
      repo.list(OWNER_A, { sortBy: "title", sortOrder: "asc", cursor: page1.nextCursor! }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("enforces C-5 Trash-gated, confirmation-protected permanent purge", async () => {
    const store = new InMemoryStore({ now: () => "2026-12-16T10:00:00.000Z" });
    const taskRepo = new InMemoryTaskRepository(store);
    const pendingRepo = new InMemoryPendingActionRepository(store);

    const activeTask = await taskRepo.create(OWNER_A, { title: "Active task" });
    const otherTask = await taskRepo.create(OWNER_A, { title: "Other task" });

    const purgeActionForActive = await pendingRepo.create(OWNER_A, {
      actionType: "TASK_PURGE",
      resourceId: activeTask.id,
      summary: "Purge active",
      payload: { taskId: activeTask.id },
      nowIso: "2026-12-16T10:00:00.000Z",
    });
    await pendingRepo.consumeAndConfirm(
      OWNER_A,
      purgeActionForActive.id,
      "2026-12-16T10:01:00.000Z",
    );

    // 1. Active (non-trashed) task cannot be purged even with a CONFIRMED TASK_PURGE action
    await expect(
      taskRepo.purge(OWNER_A, activeTask.id, { confirmedActionId: purgeActionForActive.id }),
    ).rejects.toBeInstanceOf(ConflictError);

    // Move to Trash
    await taskRepo.softDelete(OWNER_A, activeTask.id, "2026-12-16T10:02:00.000Z");
    expect(await taskRepo.findById(OWNER_A, activeTask.id)).toBeNull();
    expect(
      await taskRepo.findById(OWNER_A, activeTask.id, { includeDeleted: true }),
    ).not.toBeNull();

    // 2. Missing/invalid proof fails closed
    await expect(
      taskRepo.purge(OWNER_A, activeTask.id, { confirmedActionId: asPendingActionId("missing") }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    // 3. PENDING TASK_PURGE action fails closed
    const pendingPurge = await pendingRepo.create(OWNER_A, {
      actionType: "TASK_PURGE",
      resourceId: activeTask.id,
      summary: "Pending purge",
      payload: {},
      nowIso: "2026-12-16T10:02:30.000Z",
    });
    await expect(
      taskRepo.purge(OWNER_A, activeTask.id, { confirmedActionId: pendingPurge.id }),
    ).rejects.toBeInstanceOf(ConflictError);

    // 4. CONFIRMED TASK_DELETE action cannot authorize purge
    const deleteAction = await pendingRepo.create(OWNER_A, {
      actionType: "TASK_DELETE",
      resourceId: activeTask.id,
      summary: "Delete only",
      payload: {},
      nowIso: "2026-12-16T10:02:30.000Z",
    });
    await pendingRepo.consumeAndConfirm(OWNER_A, deleteAction.id, "2026-12-16T10:03:00.000Z");
    await expect(
      taskRepo.purge(OWNER_A, activeTask.id, { confirmedActionId: deleteAction.id }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    // 5. CONFIRMED TASK_PURGE targeting a different taskId fails closed
    const otherPurge = await pendingRepo.create(OWNER_A, {
      actionType: "TASK_PURGE",
      resourceId: otherTask.id,
      summary: "Wrong resource",
      payload: {},
      nowIso: "2026-12-16T10:02:30.000Z",
    });
    await pendingRepo.consumeAndConfirm(OWNER_A, otherPurge.id, "2026-12-16T10:03:00.000Z");
    await expect(
      taskRepo.purge(OWNER_A, activeTask.id, { confirmedActionId: otherPurge.id }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    // 6. Foreign-owned CONFIRMED TASK_PURGE fails closed
    const foreignTask = await taskRepo.create(OWNER_B, { title: "Foreign" });
    const foreignPurge = await pendingRepo.create(OWNER_B, {
      actionType: "TASK_PURGE",
      resourceId: foreignTask.id,
      summary: "Foreign purge",
      payload: {},
      nowIso: "2026-12-16T10:02:30.000Z",
    });
    await pendingRepo.consumeAndConfirm(OWNER_B, foreignPurge.id, "2026-12-16T10:03:00.000Z");
    await expect(
      taskRepo.purge(OWNER_A, activeTask.id, { confirmedActionId: foreignPurge.id }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    // Task is still intact in Trash
    expect(
      await taskRepo.findById(OWNER_A, activeTask.id, { includeDeleted: true }),
    ).not.toBeNull();

    // 7. Valid CONFIRMED TASK_PURGE permanently deletes trashed task
    const purged = await taskRepo.purge(OWNER_A, activeTask.id, {
      confirmedActionId: purgeActionForActive.id,
    });
    expect(purged).toBe(true);
    expect(await taskRepo.findById(OWNER_A, activeTask.id, { includeDeleted: true })).toBeNull();
    expect(await taskRepo.findById(OWNER_A, asTaskId(activeTask.id))).toBeNull();
  });
});
