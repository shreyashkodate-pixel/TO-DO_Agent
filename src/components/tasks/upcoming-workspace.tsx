"use client";

import React, { useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useTaskList } from "@/lib/frontend/hooks/use-tasks";
import type { TaskDto } from "@/lib/frontend/types";
import { InlineAddTaskRow } from "./inline-add-task-row";
import { TaskDetailPanel } from "./task-detail-panel";
import { TaskRow } from "./task-row";

function getLocalDayBounds(offsetDays: number): { start: number; end: number; iso: string } {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays, 0, 0, 0, 0);
  const end = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + offsetDays,
    23,
    59,
    59,
    999,
  );
  const noon = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays, 12, 0, 0, 0);
  return { start: start.getTime(), end: end.getTime(), iso: noon.toISOString() };
}

export function UpcomingWorkspace() {
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);

  const todayQuery = useTaskList({ view: "today", limit: 50, sortBy: "dueAt", sortOrder: "asc" });
  const upcomingQuery = useTaskList({
    view: "upcoming",
    limit: 50,
    sortBy: "dueAt",
    sortOrder: "asc",
  });

  const todayTasks = useMemo(() => todayQuery.data?.items ?? [], [todayQuery.data]);
  const upcomingTasks = useMemo(() => upcomingQuery.data?.items ?? [], [upcomingQuery.data]);

  const { tomorrowTasks, thisWeekTasks, tomorrowIso, weekIso } = useMemo(() => {
    const tomorrow = getLocalDayBounds(1);
    const weekPlus = getLocalDayBounds(3);
    const tmr: TaskDto[] = [];
    const wk: TaskDto[] = [];

    for (const task of upcomingTasks) {
      if (!task.dueAt) {
        wk.push(task);
        continue;
      }
      const dueMs = Date.parse(task.dueAt);
      if (dueMs >= tomorrow.start && dueMs <= tomorrow.end) {
        tmr.push(task);
      } else {
        wk.push(task);
      }
    }

    return {
      tomorrowTasks: tmr,
      thisWeekTasks: wk,
      tomorrowIso: tomorrow.iso,
      weekIso: weekPlus.iso,
    };
  }, [upcomingTasks]);

  const allVisible = useMemo(
    () => [...todayTasks, ...tomorrowTasks, ...thisWeekTasks],
    [todayTasks, tomorrowTasks, thisWeekTasks],
  );
  const totalCount = todayTasks.length + upcomingTasks.length;

  const selectedTask = useMemo(
    () => allVisible.find((t) => t.id === selectedTaskId) ?? null,
    [allVisible, selectedTaskId],
  );

  const isLoading = todayQuery.isLoading || upcomingQuery.isLoading;
  const error = todayQuery.error ?? upcomingQuery.error;

  return (
    <div className="flex min-h-0 flex-1 gap-6">
      <div className="flex min-w-0 flex-1 flex-col gap-5">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h1 className="text-[29px] font-bold tracking-[-0.03em] text-[var(--fg-primary)]">
              Upcoming
            </h1>
            {!isLoading ? (
              <span className="inline-flex h-8 min-w-[32px] items-center justify-center rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-2 text-[16px] font-semibold text-[var(--fg-primary)] tabular-nums">
                {totalCount}
              </span>
            ) : null}
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void todayQuery.mutate();
              void upcomingQuery.mutate();
            }}
            aria-label="Refresh Upcoming tasks"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Refresh</span>
          </Button>
        </header>

        {error ? (
          <Alert variant="destructive" title="Could not load upcoming tasks">
            {error.message}
          </Alert>
        ) : null}

        {isLoading ? (
          <div className="flex flex-col gap-4" aria-busy="true">
            <Skeleton className="h-48 w-full rounded-[12px]" />
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <Skeleton className="h-48 w-full rounded-[12px]" />
              <Skeleton className="h-48 w-full rounded-[12px]" />
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {/* Full-Width Today Card */}
            <section
              aria-label="Today tasks"
              className="flex flex-col gap-3 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-[17px] font-bold text-[var(--fg-primary)]">Today</h2>
                <span className="rounded-[5px] bg-[var(--pastel-cyan-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--pastel-cyan-fg)] tabular-nums">
                  {todayTasks.length}
                </span>
              </div>
              <InlineAddTaskRow
                placeholder="Add New Task"
                defaultDueAt={getLocalDayBounds(0).iso}
                onCreated={() => void todayQuery.mutate()}
              />
              {todayTasks.length === 0 ? (
                <p className="py-2 text-[12.5px] text-[var(--fg-muted)]">No tasks due today.</p>
              ) : (
                <div className="flex flex-col border-t border-[var(--border-hairline)]">
                  {todayTasks.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      isSelected={task.id === selectedTaskId}
                      onSelect={(t) => setSelectedTaskId(t.id)}
                    />
                  ))}
                </div>
              )}
            </section>

            {/* 2-Column Tomorrow + This Week Cards */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <section
                aria-label="Tomorrow tasks"
                className="flex flex-col gap-3 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-[17px] font-bold text-[var(--fg-primary)]">Tomorrow</h2>
                  <span className="rounded-[5px] bg-[var(--pastel-yellow-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--pastel-yellow-fg)] tabular-nums">
                    {tomorrowTasks.length}
                  </span>
                </div>
                <InlineAddTaskRow
                  placeholder="Add New Task"
                  defaultDueAt={tomorrowIso}
                  onCreated={() => void upcomingQuery.mutate()}
                />
                {tomorrowTasks.length === 0 ? (
                  <p className="py-2 text-[12.5px] text-[var(--fg-muted)]">
                    Nothing scheduled for tomorrow.
                  </p>
                ) : (
                  <div className="flex flex-col border-t border-[var(--border-hairline)]">
                    {tomorrowTasks.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        isSelected={task.id === selectedTaskId}
                        onSelect={(t) => setSelectedTaskId(t.id)}
                      />
                    ))}
                  </div>
                )}
              </section>

              <section
                aria-label="This Week tasks"
                className="flex flex-col gap-3 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-[17px] font-bold text-[var(--fg-primary)]">This Week</h2>
                  <span className="rounded-[5px] bg-[var(--pastel-lavender-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--pastel-lavender-fg)] tabular-nums">
                    {thisWeekTasks.length}
                  </span>
                </div>
                <InlineAddTaskRow
                  placeholder="Add New Task"
                  defaultDueAt={weekIso}
                  onCreated={() => void upcomingQuery.mutate()}
                />
                {thisWeekTasks.length === 0 ? (
                  <p className="py-2 text-[12.5px] text-[var(--fg-muted)]">
                    No other upcoming tasks this week.
                  </p>
                ) : (
                  <div className="flex flex-col border-t border-[var(--border-hairline)]">
                    {thisWeekTasks.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        isSelected={task.id === selectedTaskId}
                        onSelect={(t) => setSelectedTaskId(t.id)}
                      />
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        )}
      </div>

      {/* Contextual Right-Side Task Details Panel (300px) */}
      {selectedTask ? (
        <TaskDetailPanel
          task={selectedTask}
          onClose={() => setSelectedTaskId(null)}
          onTaskDeleted={() => setSelectedTaskId(null)}
        />
      ) : null}
    </div>
  );
}
