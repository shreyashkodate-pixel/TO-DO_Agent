// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClientError, karyaApi } from "@/lib/frontend/api-client";
import { useTaskMutations } from "@/lib/frontend/hooks/use-tasks";
import { buildTimelineBuckets, getTimeOfDayGreeting } from "@/lib/frontend/tasks/task-formatting";
import type { TaskDto } from "@/lib/frontend/types";

function makeTask(overrides: Partial<TaskDto> = {}): TaskDto {
  return {
    id: overrides.id ?? "task-1",
    ownerId: "user-1",
    parentTaskId: null,
    projectId: null,
    title: "Test task",
    description: null,
    status: "TODO",
    priority: "MEDIUM",
    dueAt: null,
    scheduledStartAt: null,
    scheduledEndAt: null,
    completedAt: null,
    deletedAt: null,
    createdAt: "2026-12-17T08:00:00.000Z",
    updatedAt: "2026-12-17T08:00:00.000Z",
    version: 1,
    ...overrides,
  };
}

describe("Phase 3B task formatting & SWR mutation hooks", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("groups active tasks chronologically into timeline buckets and excludes deleted items", () => {
    const now = new Date("2026-12-17T12:00:00");
    const tasks: TaskDto[] = [
      makeTask({ id: "overdue-1", title: "Overdue item", dueAt: "2026-12-16T09:00:00" }),
      makeTask({
        id: "today-1",
        title: "Today block",
        scheduledStartAt: "2026-12-17T15:00:00",
        scheduledEndAt: "2026-12-17T16:00:00",
      }),
      makeTask({ id: "future-1", title: "Tomorrow task", dueAt: "2026-12-18T11:00:00" }),
      makeTask({ id: "unsched-1", title: "Unscheduled task" }),
      makeTask({
        id: "done-1",
        title: "Finished task",
        status: "COMPLETED",
        completedAt: "2026-12-17T10:00:00",
      }),
      makeTask({
        id: "trashed-1",
        title: "Deleted task",
        deletedAt: "2026-12-17T09:00:00",
      }),
    ];

    const buckets = buildTimelineBuckets(tasks, now);
    expect(buckets.map((b) => b.id)).toEqual([
      "overdue",
      "today",
      "upcoming-2026-12-18",
      "unscheduled",
      "completed",
    ]);
    expect(buckets.flatMap((b) => b.items.map((t) => t.id))).not.toContain("trashed-1");
  });

  it("provides calm time-of-day greetings without fabricated stats", () => {
    expect(getTimeOfDayGreeting("morning").heading).toBe("Good morning");
    expect(getTimeOfDayGreeting("night").heading).toBe("Quiet hours");
  });

  it("preserves expectedVersion and normalizes HTTP 409 conflicts in useTaskMutations", async () => {
    const updateSpy = vi
      .spyOn(karyaApi, "updateTask")
      .mockRejectedValueOnce(
        new ApiClientError({
          code: "CONFLICT",
          statusCode: 409,
          message: "Version mismatch",
        }),
      )
      .mockResolvedValueOnce(makeTask({ id: "t-1", version: 4, title: "Updated" }));

    const wrapper = ({ children }: { readonly children: React.ReactNode }) => (
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>
    );

    const { result } = renderHook(() => useTaskMutations(), { wrapper });

    let conflictRes: Awaited<ReturnType<typeof result.current.updateTask>> | undefined;
    await act(async () => {
      conflictRes = await result.current.updateTask("t-1", {
        title: "Stale edit",
        expectedVersion: 2,
      });
    });

    expect(updateSpy).toHaveBeenCalledWith("t-1", {
      title: "Stale edit",
      expectedVersion: 2,
    });
    expect(conflictRes?.ok).toBe(false);
    if (conflictRes && !conflictRes.ok) {
      expect(conflictRes.isConflict).toBe(true);
    }

    let okRes: Awaited<ReturnType<typeof result.current.updateTask>> | undefined;
    await act(async () => {
      okRes = await result.current.updateTask("t-1", {
        title: "Updated",
        expectedVersion: 3,
      });
    });
    expect(okRes?.ok).toBe(true);
  });
});
