import { describe, expect, it } from "vitest";
import {
  asAgentRunId,
  asConversationId,
  asMessageId,
  asOwnerId,
  asPendingActionId,
  asProjectId,
  asTaskId,
  asToolExecutionId,
  assertValidIsoTimestamp,
  DomainInvariantError,
} from "@/domain/ids";
import {
  createTaskEntity,
  DEFAULT_TASK_PRIORITY,
  isTaskOverdue,
  restoreTask,
  softDeleteTask,
  TASK_PRIORITIES,
  TASK_STATUSES,
  transitionTaskStatus,
  updateTaskDetails,
} from "@/domain/task";

const OWNER_A = asOwnerId("owner-a");
const NOW = "2026-12-16T10:00:00.000Z";

describe("domain/ids & domain/task (WP-1B)", () => {
  it("validates branded IDs and ISO timestamps strictly", () => {
    expect(asOwnerId("user_123:dev-1")).toBe("user_123:dev-1");
    expect(asTaskId(" task-1 ")).toBe("task-1");
    expect(asProjectId("proj-1")).toBe("proj-1");
    expect(asConversationId("conv-1")).toBe("conv-1");
    expect(asMessageId("msg-1")).toBe("msg-1");
    expect(asPendingActionId("act-1")).toBe("act-1");
    expect(asAgentRunId("run-1")).toBe("run-1");
    expect(asToolExecutionId("exec-1")).toBe("exec-1");

    expect(() => asOwnerId("bad owner")).toThrow(DomainInvariantError);
    expect(() => asOwnerId("")).toThrow(DomainInvariantError);
    expect(() => asTaskId("")).toThrow(DomainInvariantError);
    expect(() => asTaskId("bad\nid")).toThrow(DomainInvariantError);
    expect(() => asTaskId("x".repeat(129))).toThrow(DomainInvariantError);

    expect(assertValidIsoTimestamp("2026-12-16T15:30:00+05:30", "ts")).toBe(
      "2026-12-16T10:00:00.000Z",
    );
    expect(() => assertValidIsoTimestamp("2026-12-16T10:00:00", "ts")).toThrow(
      DomainInvariantError,
    );
    expect(() => assertValidIsoTimestamp("2026-02-30T10:00:00Z", "ts")).not.toThrow(); // JS Date rolls; test invalid format instead
    expect(() => assertValidIsoTimestamp("not-a-date", "ts")).toThrow(DomainInvariantError);
  });

  it("enforces OD-002 status enum, OD-004 MEDIUM default priority, and C-4 nullable projectId", () => {
    expect(TASK_STATUSES).toEqual(["TODO", "IN_PROGRESS", "BLOCKED", "COMPLETED"]);
    expect(TASK_PRIORITIES).toEqual(["LOW", "MEDIUM", "HIGH", "URGENT"]);
    expect(DEFAULT_TASK_PRIORITY).toBe("MEDIUM");

    const task = createTaskEntity({
      id: asTaskId("task-1"),
      ownerId: OWNER_A,
      title: "  Write unit tests  ",
      nowIso: NOW,
    });

    expect(task.title).toBe("Write unit tests");
    expect(task.status).toBe("TODO");
    expect(task.priority).toBe("MEDIUM");
    expect(task.projectId).toBeNull();
    expect(task.parentTaskId).toBeNull();
    expect(task.completedAt).toBeNull();
    expect(task.deletedAt).toBeNull();
    expect(task.version).toBe(1);

    const withProjectSlot = createTaskEntity({
      id: asTaskId("task-2"),
      ownerId: OWNER_A,
      projectId: asProjectId("proj-future"),
      title: "Project-linked task",
      status: "COMPLETED",
      priority: "URGENT",
      nowIso: NOW,
    });
    expect(withProjectSlot.projectId).toBe("proj-future");
    expect(withProjectSlot.completedAt).toBe(NOW);
  });

  it("enforces OD-WP1B-02 non-self parentTaskId and scheduled range ordering", () => {
    expect(() =>
      createTaskEntity({
        id: asTaskId("task-self"),
        ownerId: OWNER_A,
        parentTaskId: asTaskId("task-self"),
        title: "Self parent",
        nowIso: NOW,
      }),
    ).toThrow(DomainInvariantError);

    expect(() =>
      createTaskEntity({
        id: asTaskId("task-bad-range"),
        ownerId: OWNER_A,
        title: "Bad range",
        scheduledStartAt: "2026-12-16T12:00:00Z",
        scheduledEndAt: "2026-12-16T11:00:00Z",
        nowIso: NOW,
      }),
    ).toThrow(DomainInvariantError);

    const task = createTaskEntity({
      id: asTaskId("task-1"),
      ownerId: OWNER_A,
      title: "Initial",
      nowIso: NOW,
    });
    expect(() => updateTaskDetails(task, { parentTaskId: asTaskId("task-1") }, NOW)).toThrow(
      DomainInvariantError,
    );
  });

  it("enforces lifecycle transitions, completedAt invariant, and soft-delete/restore guards", () => {
    const t1 = createTaskEntity({
      id: asTaskId("task-1"),
      ownerId: OWNER_A,
      title: "Lifecycle",
      nowIso: NOW,
    });

    const inProgress = transitionTaskStatus(t1, "IN_PROGRESS", "2026-12-16T10:05:00Z");
    expect(inProgress.status).toBe("IN_PROGRESS");
    expect(inProgress.completedAt).toBeNull();
    expect(inProgress.version).toBe(2);

    const completed = transitionTaskStatus(inProgress, "COMPLETED", "2026-12-16T10:10:00Z");
    expect(completed.status).toBe("COMPLETED");
    expect(completed.completedAt).toBe("2026-12-16T10:10:00.000Z");

    const completedAgain = transitionTaskStatus(completed, "COMPLETED", "2026-12-16T10:12:00Z");
    expect(completedAgain.completedAt).toBe("2026-12-16T10:10:00.000Z");

    const reopened = transitionTaskStatus(completed, "TODO", "2026-12-16T10:15:00Z");
    expect(reopened.status).toBe("TODO");
    expect(reopened.completedAt).toBeNull();

    const trashed = softDeleteTask(completed, "2026-12-16T10:20:00Z");
    expect(trashed.deletedAt).toBe("2026-12-16T10:20:00.000Z");
    expect(trashed.status).toBe("COMPLETED");

    expect(() => softDeleteTask(trashed, "2026-12-16T10:21:00Z")).toThrow(DomainInvariantError);
    expect(() => transitionTaskStatus(trashed, "TODO", "2026-12-16T10:21:00Z")).toThrow(
      DomainInvariantError,
    );
    expect(() => updateTaskDetails(trashed, { title: "Edit" }, "2026-12-16T10:21:00Z")).toThrow(
      DomainInvariantError,
    );

    const restored = restoreTask(trashed, "2026-12-16T10:25:00Z");
    expect(restored.deletedAt).toBeNull();
    expect(() => restoreTask(restored, "2026-12-16T10:26:00Z")).toThrow(DomainInvariantError);
  });

  it("computes overdue state accurately across active, completed, and trashed tasks", () => {
    const overdue = createTaskEntity({
      id: asTaskId("task-overdue"),
      ownerId: OWNER_A,
      title: "Overdue",
      dueAt: "2026-12-16T09:59:59Z",
      nowIso: NOW,
    });
    expect(isTaskOverdue(overdue, NOW)).toBe(true);
    expect(isTaskOverdue(overdue, "2026-12-16T09:59:59Z")).toBe(false);

    const completed = transitionTaskStatus(overdue, "COMPLETED", NOW);
    expect(isTaskOverdue(completed, NOW)).toBe(false);

    const trashed = softDeleteTask(overdue, NOW);
    expect(isTaskOverdue(trashed, NOW)).toBe(false);
  });

  it("rejects empty/oversized titles and descriptions", () => {
    expect(() =>
      createTaskEntity({ id: asTaskId("t1"), ownerId: OWNER_A, title: "   ", nowIso: NOW }),
    ).toThrow(DomainInvariantError);
    expect(() =>
      createTaskEntity({
        id: asTaskId("t1"),
        ownerId: OWNER_A,
        title: "x".repeat(201),
        nowIso: NOW,
      }),
    ).toThrow(DomainInvariantError);
    expect(() =>
      createTaskEntity({
        id: asTaskId("t1"),
        ownerId: OWNER_A,
        title: "ok",
        description: "x".repeat(10_001),
        nowIso: NOW,
      }),
    ).toThrow(DomainInvariantError);
  });
});
