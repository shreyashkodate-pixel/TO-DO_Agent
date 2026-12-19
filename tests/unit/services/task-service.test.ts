import { describe, expect, it, vi } from "vitest";
import type { PendingActionId, TaskId } from "@/domain/ids";
import { asOwnerId, asPendingActionId, asProjectId, asTaskId } from "@/domain/ids";
import { createTaskEntity, type Task } from "@/domain/task";
import { ConflictError, NotFoundError, ValidationError } from "@/infrastructure/errors";
import { createLogger } from "@/infrastructure/logger";
import type { TaskRepository } from "@/repositories/task-repository";
import type { UnitOfWork } from "@/repositories/unit-of-work";
import { createServiceContext, toTaskView, type ServiceContext } from "@/services/service-context";
import { createTaskService } from "@/services/task-service";

const OWNER_A = asOwnerId("owner-a");
const NOW = "2026-12-16T20:00:00.000Z";

function makeCtx(timezone = "Asia/Kolkata", ownerId = OWNER_A): ServiceContext {
  return createServiceContext({
    identity: { ownerId, source: "synthetic_test", isSynthetic: true },
    requestId: "req-1",
    timezone,
  });
}

function makeTask(overrides: Partial<Task> = {}): Task {
  const base = createTaskEntity({
    id: asTaskId("task-1"),
    ownerId: OWNER_A,
    title: "Base task",
    nowIso: NOW,
  });
  return { ...base, ...overrides };
}

function makeMockDeps(overrides: Partial<TaskRepository> = {}) {
  const unitOfWork: UnitOfWork = {
    runInTransaction: vi.fn(async (work) => work()),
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
    ...overrides,
  };
  const clock = { nowIso: () => NOW };
  const logLines: string[] = [];
  const logger = createLogger({
    level: "info",
    sink: (line) => logLines.push(line),
  });
  return { unitOfWork, taskRepository, clock, logger, logLines };
}

describe("services/TaskService (unit)", () => {
  it("validates ServiceContext and rejects invalid timezone/requestId", () => {
    expect(() =>
      createServiceContext({
        identity: { ownerId: OWNER_A, source: "synthetic_test", isSynthetic: true },
        requestId: "   ",
        timezone: "UTC",
      }),
    ).toThrow(ValidationError);

    expect(() =>
      createServiceContext({
        identity: { ownerId: OWNER_A, source: "synthetic_test", isSynthetic: true },
        requestId: "req-1",
        timezone: "Invalid/Zone",
      }),
    ).toThrow(ValidationError);
  });

  it("creates tasks with natural-language dueAtExpression in explicit timezone and computes isOverdue", async () => {
    const { unitOfWork, taskRepository, clock, logger, logLines } = makeMockDeps({
      create: vi.fn(async (ownerId, input) =>
        makeTask({
          ownerId,
          title: input.title,
          dueAt: input.dueAt ?? null,
          projectId: input.projectId ?? null,
        }),
      ),
    });
    const service = createTaskService({ taskRepository, unitOfWork, clock, logger });
    const ctx = makeCtx("Asia/Kolkata");

    const created = await service.create(ctx, {
      title: "Pay utilities",
      dueAtExpression: "today",
      projectId: asProjectId("proj-slot"),
    });

    // 2026-12-16T20:00Z is 2026-12-17 01:30 IST -> "today" in IST is 2026-12-17 23:59:59 IST = 2026-12-17T18:29:59Z
    expect(created.dueAt).toBe("2026-12-17T18:29:59.000Z");
    expect(created.projectId).toBe("proj-slot");
    expect(created.isOverdue).toBe(false);
    expect(logLines[0]).toContain("task.created");
    expect(logLines[0]).not.toContain("Pay utilities");

    await expect(
      service.create(ctx, { title: "Bad expr", dueAtExpression: "someday" }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("throws NotFoundError when getById/update/softDelete/restore/purge targets missing or foreign record", async () => {
    const { unitOfWork, taskRepository, clock } = makeMockDeps({
      findById: vi.fn(async () => null),
      update: vi.fn(async () => null),
      softDelete: vi.fn(async () => null),
      restore: vi.fn(async () => null),
      purge: vi.fn(async () => false),
    });
    const service = createTaskService({ taskRepository, unitOfWork, clock });
    const ctx = makeCtx("UTC");

    await expect(service.getById(ctx, asTaskId("missing"))).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.update(ctx, asTaskId("missing"), { title: "X" })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(service.softDelete(ctx, asTaskId("missing"))).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(service.restore(ctx, asTaskId("missing"))).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      service.purge(ctx, asTaskId("missing"), { confirmedActionId: asPendingActionId("act-1") }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("delegates list and getPending (OD-WP1C-01 excludeCompleted) with clock & timezone", async () => {
    const overdueTask = makeTask({ dueAt: "2026-12-16T19:00:00.000Z" });
    const listMock = vi.fn(async () => ({
      items: [overdueTask],
      nextCursor: null,
      totalCount: 1,
    }));
    const { unitOfWork, taskRepository, clock } = makeMockDeps({ list: listMock });
    const service = createTaskService({ taskRepository, unitOfWork, clock });
    const ctx = makeCtx("America/New_York");

    const listPage = await service.list(ctx, { view: "today", limit: 10 });
    expect(listPage.items[0]?.isOverdue).toBe(true);
    expect(listMock).toHaveBeenCalledWith(
      OWNER_A,
      expect.objectContaining({
        view: "today",
        nowIso: NOW,
        timezone: "America/New_York",
        limit: 10,
      }),
    );

    await service.getPending(ctx, { priority: "HIGH" });
    expect(listMock).toHaveBeenLastCalledWith(
      OWNER_A,
      expect.objectContaining({
        view: "all",
        excludeCompleted: true,
        priority: "HIGH",
        nowIso: NOW,
        timezone: "America/New_York",
      }),
    );
  });

  it("enforces OD-WP1C-02 idempotent complete and reopen semantics and version/trashed guards", async () => {
    const completedTask = makeTask({
      status: "COMPLETED",
      completedAt: "2026-12-16T15:00:00.000Z",
      version: 3,
    });
    const activeTask = makeTask({ status: "IN_PROGRESS", completedAt: null, version: 2 });
    const trashedTask = makeTask({ deletedAt: "2026-12-16T19:00:00.000Z" });

    const updateSpy = vi.fn(async (_owner, _id, patch) =>
      makeTask({
        status: patch.status,
        completedAt: patch.status === "COMPLETED" ? NOW : null,
        version: 4,
      }),
    );
    const findByIdMock = vi.fn();
    const { unitOfWork, taskRepository, clock } = makeMockDeps({
      findById: findByIdMock,
      update: updateSpy,
    });
    const service = createTaskService({ taskRepository, unitOfWork, clock });
    const ctx = makeCtx("UTC");

    // Idempotent complete on already COMPLETED task does not call update
    findByIdMock.mockResolvedValueOnce(completedTask);
    const sameCompleted = await service.complete(ctx, completedTask.id);
    expect(sameCompleted.completedAt).toBe("2026-12-16T15:00:00.000Z");
    expect(sameCompleted.version).toBe(3);
    expect(updateSpy).not.toHaveBeenCalled();

    // Idempotent reopen on already non-COMPLETED active task does not call update
    findByIdMock.mockResolvedValueOnce(activeTask);
    const sameActive = await service.reopen(ctx, activeTask.id);
    expect(sameActive.status).toBe("IN_PROGRESS");
    expect(sameActive.version).toBe(2);
    expect(updateSpy).not.toHaveBeenCalled();

    // Reopen on COMPLETED task transitions to TODO
    findByIdMock.mockResolvedValueOnce(completedTask);
    const reopened = await service.reopen(ctx, completedTask.id);
    expect(reopened.status).toBe("TODO");
    expect(updateSpy).toHaveBeenCalledTimes(1);

    // Complete/reopen on trashed task rejects with ConflictError
    findByIdMock.mockResolvedValueOnce(trashedTask);
    await expect(service.complete(ctx, trashedTask.id)).rejects.toBeInstanceOf(ConflictError);
    findByIdMock.mockResolvedValueOnce(trashedTask);
    await expect(service.reopen(ctx, trashedTask.id)).rejects.toBeInstanceOf(ConflictError);

    // Version mismatch on complete/reopen rejects with ConflictError
    findByIdMock.mockResolvedValueOnce(activeTask);
    await expect(
      service.complete(ctx, activeTask.id, { expectedVersion: 99 }),
    ).rejects.toBeInstanceOf(ConflictError);
    findByIdMock.mockResolvedValueOnce(completedTask);
    await expect(
      service.reopen(ctx, completedTask.id, { expectedVersion: 99 }),
    ).rejects.toBeInstanceOf(ConflictError);

    // Matching expectedVersion succeeds idempotently on already-completed / already-active tasks
    findByIdMock.mockResolvedValueOnce(completedTask);
    expect((await service.complete(ctx, completedTask.id, { expectedVersion: 3 })).version).toBe(3);
    findByIdMock.mockResolvedValueOnce(activeTask);
    expect((await service.reopen(ctx, activeTask.id, { expectedVersion: 2 })).version).toBe(2);

    // Defensive null update during complete/reopen throws NotFoundError
    findByIdMock.mockResolvedValueOnce(activeTask);
    updateSpy.mockResolvedValueOnce(null as unknown as Task);
    await expect(service.complete(ctx, activeTask.id)).rejects.toBeInstanceOf(NotFoundError);
    findByIdMock.mockResolvedValueOnce(completedTask);
    updateSpy.mockResolvedValueOnce(null as unknown as Task);
    await expect(service.reopen(ctx, completedTask.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("handles direct purge success, nullable parent/project/dueAtExpression fields, and repository faults", async () => {
    const createMock = vi.fn(async (ownerId, input) =>
      makeTask({
        ownerId,
        title: input.title,
        parentTaskId: input.parentTaskId ?? null,
        projectId: input.projectId ?? null,
        dueAt: input.dueAt ?? null,
      }),
    );
    const updateMock = vi.fn(async (_owner, _id, patch) =>
      makeTask({
        parentTaskId: patch.parentTaskId ?? null,
        projectId: patch.projectId ?? null,
        dueAt: patch.dueAt ?? null,
        version: 2,
      }),
    );
    const listMock = vi.fn(async () => ({ items: [], nextCursor: null, totalCount: 0 }));
    const purgeMock = vi.fn(async () => true);
    const softDeleteMock = vi.fn().mockRejectedValueOnce(new Error("Delete write fault"));
    const { unitOfWork, taskRepository, clock, logger, logLines } = makeMockDeps({
      create: createMock,
      update: updateMock,
      list: listMock,
      purge: purgeMock,
      softDelete: softDeleteMock,
    });
    const service = createTaskService({ taskRepository, unitOfWork, clock, logger });
    const ctx = makeCtx("UTC");
    const taskId = asTaskId("task-1");
    const projId = asProjectId("proj-1");

    const createdNulls = await service.create(ctx, {
      title: "Explicit nulls",
      parentTaskId: null,
      projectId: null,
      dueAtExpression: null,
    });
    expect(createdNulls.parentTaskId).toBeNull();
    expect(createdNulls.projectId).toBeNull();
    expect(createdNulls.dueAt).toBeNull();

    await service.list(ctx, { parentTaskId: null });
    await service.list(ctx, { parentTaskId: taskId });
    await service.getPending(ctx, { parentTaskId: null });
    await service.getPending(ctx, { parentTaskId: taskId });
    expect(listMock).toHaveBeenCalledTimes(4);

    await service.update(ctx, taskId, {
      parentTaskId: taskId,
      projectId: projId,
      dueAtExpression: null,
    });
    await service.update(ctx, taskId, {
      parentTaskId: null,
      projectId: null,
    });
    expect(updateMock).toHaveBeenCalledTimes(2);

    const purged = await service.purge(ctx, taskId, {
      confirmedActionId: asPendingActionId("act-confirmed"),
    });
    expect(purged).toEqual({ purged: true, taskId });
    expect(logLines.some((line) => line.includes("task.purged"))).toBe(true);

    await expect(service.softDelete(ctx, taskId)).rejects.toThrow("Delete write fault");
  });

  it("rejects canonical update contract misuse when expectedVersion is passed inside patch", async () => {
    const { unitOfWork, taskRepository, clock } = makeMockDeps();
    const service = createTaskService({ taskRepository, unitOfWork, clock });
    const ctx = makeCtx("UTC");

    await expect(
      service.update(ctx, asTaskId("task-1"), {
        title: "Hack",
        expectedVersion: 1,
      } as never),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(service.getById(ctx, "   " as TaskId)).rejects.toBeInstanceOf(ValidationError);
    await expect(
      service.purge(ctx, asTaskId("task-1"), { confirmedActionId: "   " as PendingActionId }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(() => toTaskView(makeTask(), "not-iso")).toThrow(ValidationError);
  });
});
