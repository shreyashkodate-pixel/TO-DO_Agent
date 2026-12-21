"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ChevronDown,
  ChevronRight,
  Inbox,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useOptionalConversationSession } from "@/lib/frontend/chat/conversation-session";
import { cn } from "@/lib/frontend/cn";
import { useLists } from "@/lib/frontend/hooks/use-organization";
import { useTaskList } from "@/lib/frontend/hooks/use-tasks";
import { isTaskOverdue } from "@/lib/frontend/tasks/task-formatting";
import type { TaskDto, TaskPriority, TaskViewFilter } from "@/lib/frontend/types";
import { LIST_COLOR_SWATCHES } from "@/lib/frontend/v2-presentation-state";
import { InlineAddTaskRow } from "./inline-add-task-row";
import { PurgeConfirmationModal } from "./purge-confirmation-modal";
import { TaskDetailPanel } from "./task-detail-panel";
import { TaskFiltersBar, type TaskFilterState } from "./task-filters-bar";
import { TaskRow } from "./task-row";
import { TodayBriefPanel } from "./today-brief-panel";

export interface TaskListWorkspaceProps {
  readonly view: TaskViewFilter;
  readonly title: string;
  readonly description: string;
  readonly emptyTitle: string;
  readonly emptyDescription: string;
}

type GroupByMode = "flat" | "priority" | "list";

const DEFAULT_FILTERS: TaskFilterState = {
  search: "",
  priority: "",
  status: "",
  sortBy: "createdAt",
  sortOrder: "desc",
};

const PRIORITY_GROUPS: readonly {
  readonly key: TaskPriority;
  readonly label: string;
  readonly bg: string;
  readonly fg: string;
}[] = [
  { key: "URGENT", label: "Urgent", bg: "var(--pastel-coral-bg)", fg: "var(--pastel-coral-fg)" },
  { key: "HIGH", label: "High", bg: "var(--pastel-yellow-bg)", fg: "var(--pastel-yellow-fg)" },
  { key: "MEDIUM", label: "Medium", bg: "var(--pastel-cyan-bg)", fg: "var(--pastel-cyan-fg)" },
  { key: "LOW", label: "Low", bg: "var(--bg-subtle)", fg: "var(--fg-secondary)" },
];

export function TaskListWorkspace({
  view,
  title,
  description,
  emptyTitle,
  emptyDescription,
}: TaskListWorkspaceProps) {
  const [filters, setFilters] = useState<TaskFilterState>(DEFAULT_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [groupBy, setGroupBy] = useState<GroupByMode>("flat");
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({
    completedToday: true,
  });
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [purgeTarget, setPurgeTarget] = useState<TaskDto | null>(null);

  const session = useOptionalConversationSession();
  const listsQuery = useLists();
  const availableLists = useMemo(() => listsQuery.data ?? [], [listsQuery.data]);

  const queryParams = useMemo(
    () => ({
      view,
      search: filters.search.trim() || undefined,
      priority: filters.priority || undefined,
      status:
        view !== "completed" && view !== "trash" && filters.status ? filters.status : undefined,
      sortBy: filters.sortBy,
      sortOrder: filters.sortOrder,
      limit: 50,
    }),
    [view, filters],
  );

  const { data, error, isLoading, mutate } = useTaskList(queryParams);
  const completedTodayQuery = useTaskList(
    { view: "completed", limit: 20 },
    { paused: view !== "today" },
  );

  const tasks = useMemo(() => data?.items ?? [], [data]);
  const totalCount = data?.pagination.totalCount ?? 0;

  const isTodayView = view === "today";
  const isAllTasksView = view === "all";
  const hasActiveFilters = Boolean(filters.search || filters.priority || filters.status);

  const completedTodayTasks = useMemo(() => {
    if (!isTodayView) return [];
    const items = completedTodayQuery.data?.items ?? [];
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const startMs = todayStart.getTime();
    return items.filter((t) => {
      const doneMs = t.completedAt ? Date.parse(t.completedAt) : Date.parse(t.updatedAt);
      return !Number.isNaN(doneMs) && doneMs >= startMs;
    });
  }, [isTodayView, completedTodayQuery.data]);

  const { overdueTasks, dueTodayTasks } = useMemo(() => {
    const overdue: TaskDto[] = [];
    const due: TaskDto[] = [];
    for (const t of tasks) {
      if (t.status !== "COMPLETED" && isTaskOverdue(t)) {
        overdue.push(t);
      } else {
        due.push(t);
      }
    }
    return { overdueTasks: overdue, dueTodayTasks: due };
  }, [tasks]);

  const todayStats = useMemo(() => {
    const remaining = tasks.filter((t) => t.status !== "COMPLETED").length;
    const overdue = overdueTasks.length;
    const done = completedTodayTasks.length;
    const total = remaining + done;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    return { remaining, overdue, done, pct };
  }, [tasks, overdueTasks.length, completedTodayTasks.length]);

  const groupedSections = useMemo(() => {
    if (!isAllTasksView || groupBy === "flat") {
      return null;
    }
    if (groupBy === "priority") {
      return PRIORITY_GROUPS.map((pg) => ({
        id: `priority-${pg.key}`,
        label: pg.label,
        bg: pg.bg,
        fg: pg.fg,
        items: tasks.filter((t) => t.priority === pg.key),
      })).filter((g) => g.items.length > 0);
    }
    const listGroups = availableLists
      .map((l) => {
        const swatch = LIST_COLOR_SWATCHES.find((s) => s.id === l.color) ?? LIST_COLOR_SWATCHES[0]!;
        return {
          id: `list-${l.id}`,
          label: l.name,
          bg: swatch.pillBg,
          fg: swatch.pillFg,
          items: tasks.filter((t) => t.projectId === l.id),
        };
      })
      .filter((g) => g.items.length > 0);
    const unassigned = tasks.filter(
      (t) => !t.projectId || !availableLists.some((l) => l.id === t.projectId),
    );
    if (unassigned.length > 0) {
      listGroups.push({
        id: "list-unassigned",
        label: "Unassigned",
        bg: "var(--bg-subtle)",
        fg: "var(--fg-secondary)",
        items: unassigned,
      });
    }
    return listGroups;
  }, [isAllTasksView, groupBy, tasks, availableLists]);

  const selectedTask = useMemo(
    () =>
      tasks.find((t) => t.id === selectedTaskId) ??
      completedTodayTasks.find((t) => t.id === selectedTaskId) ??
      null,
    [tasks, completedTodayTasks, selectedTaskId],
  );

  const toggleSection = (key: string) => {
    setCollapsedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const canCreateHere = view !== "completed" && view !== "trash";
  const hideStatusFilter = view === "completed" || view === "trash";
  const isTrashView = view === "trash";

  const renderTaskList = (items: readonly TaskDto[]) => (
    <div className="flex flex-col border-t border-[var(--border-hairline)]">
      {items.map((task) => (
        <TaskRow
          key={task.id}
          task={task}
          isSelected={task.id === selectedTaskId}
          isTrashView={isTrashView}
          onSelect={(t) => setSelectedTaskId(t.id)}
          onRequestPurge={(t) => setPurgeTarget(t)}
        />
      ))}
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 gap-6">
      {/* Main Task List Column */}
      <div className="flex min-w-0 flex-1 flex-col gap-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h1 className="text-[29px] font-bold tracking-[-0.03em] text-[var(--fg-primary)] [text-wrap:balance]">
              {title}
            </h1>
            {!isLoading && data ? (
              <span className="inline-flex h-8 min-w-[32px] items-center justify-center rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-2 text-[16px] font-semibold text-[var(--fg-primary)] tabular-nums">
                {totalCount}
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAllTasksView ? (
              <div
                role="radiogroup"
                aria-label="Group tasks by"
                className="inline-flex items-center rounded-[8px] bg-[var(--bg-subtle)] p-[3px]"
              >
                {(
                  [
                    { id: "flat", label: "Flat" },
                    { id: "priority", label: "By Priority" },
                    { id: "list", label: "By List" },
                  ] as const
                ).map((opt) => {
                  const active = groupBy === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setGroupBy(opt.id)}
                      className={cn(
                        "min-h-[28px] cursor-pointer rounded-[6px] px-2.5 text-[11px] font-medium transition-[background-color,color,box-shadow] duration-150",
                        active
                          ? "bg-[var(--bg-surface)] text-[var(--fg-primary)] shadow-[var(--elev-1)]"
                          : "text-[var(--fg-muted)] hover:text-[var(--fg-primary)]",
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            ) : null}

            <Button
              variant={showFilters ? "secondary" : "outline"}
              size="sm"
              onClick={() => setShowFilters((prev) => !prev)}
              aria-expanded={showFilters}
            >
              <SlidersHorizontal className="size-3.5" aria-hidden="true" />
              <span>Filter &amp; Sort</span>
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={() => void mutate()}
              aria-label={`Refresh ${title} tasks`}
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Refresh</span>
            </Button>
          </div>
        </header>

        <p className="-mt-3 text-[12.5px] text-[var(--fg-muted)]">{description}</p>

        {/* Today Compact Progress Strip */}
        {isTodayView && !isLoading && data ? (
          <div className="flex flex-col gap-2 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-3.5 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[12px] text-[var(--fg-secondary)] tabular-nums">
                <strong className="font-semibold text-[var(--fg-primary)]">
                  {todayStats.remaining} remaining
                </strong>
                {" · "}
                <span
                  className={
                    todayStats.overdue > 0 ? "font-medium text-[var(--status-danger)]" : ""
                  }
                >
                  {todayStats.overdue} overdue
                </span>
                {" · "}
                <span>{todayStats.done} done</span>
              </p>

              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] font-medium text-[var(--fg-muted)] tabular-nums">
                  {todayStats.pct}%
                </span>
                {session?.triggerAssistant ? (
                  <button
                    type="button"
                    onClick={() =>
                      session.triggerAssistant?.("Help me plan and prioritize today's tasks")
                    }
                    className="inline-flex min-h-[28px] cursor-pointer items-center gap-1.5 rounded-[7px] bg-[var(--pastel-cyan-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--pastel-cyan-fg)] transition-opacity hover:opacity-90"
                  >
                    <Sparkles className="size-3 shrink-0" aria-hidden="true" />
                    <span>Plan with Karya</span>
                  </button>
                ) : null}
              </div>
            </div>

            <div
              role="progressbar"
              aria-label="Today's completion progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={todayStats.pct}
              className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]"
            >
              <div
                className="h-full rounded-full bg-[var(--pastel-green-check)] transition-[width] duration-300"
                style={{ width: `${todayStats.pct}%` }}
              />
            </div>
          </div>
        ) : null}

        {showFilters ? (
          <TaskFiltersBar
            filters={filters}
            onChange={setFilters}
            onReset={() => setFilters(DEFAULT_FILTERS)}
            hideStatusFilter={hideStatusFilter}
          />
        ) : null}

        {canCreateHere ? <InlineAddTaskRow placeholder="Add New Task" /> : null}

        {error ? (
          <Alert variant="destructive" title="Could not load tasks">
            {error.message}
          </Alert>
        ) : null}

        {isLoading ? (
          <div
            role="status"
            className="flex flex-col gap-2"
            aria-busy="true"
            aria-label="Loading tasks"
          >
            <Skeleton className="h-[52px] w-full" />
            <Skeleton className="h-[52px] w-full" />
            <Skeleton className="h-[52px] w-full" />
          </div>
        ) : tasks.length === 0 && (!isTodayView || completedTodayTasks.length === 0) ? (
          <div className="flex flex-col gap-3">
            <EmptyState
              title={hasActiveFilters ? "No tasks match these filters" : emptyTitle}
              description={
                hasActiveFilters
                  ? "Try clearing your search or filter selections."
                  : emptyDescription
              }
            />
            {isTodayView && !hasActiveFilters ? (
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Link
                  href="/inbox"
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--fg-primary)] transition-colors hover:border-[var(--border-strong)]"
                >
                  <Inbox className="size-3.5" aria-hidden="true" />
                  <span>Pull from Inbox</span>
                </Link>
                {session?.triggerAssistant ? (
                  <button
                    type="button"
                    onClick={() =>
                      session.triggerAssistant?.("Propose a schedule for my pending tasks today")
                    }
                    className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--pastel-cyan-bg)] px-3 text-[12px] font-semibold text-[var(--pastel-cyan-fg)] transition-opacity hover:opacity-90"
                  >
                    <Sparkles className="size-3.5" aria-hidden="true" />
                    <span>Plan with Karya</span>
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : isTodayView && !hasActiveFilters ? (
          <div className="flex flex-col gap-4">
            {/* Overdue Section */}
            {overdueTasks.length > 0 ? (
              <section aria-label="Overdue tasks" className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => toggleSection("overdue")}
                  aria-expanded={!collapsedSections.overdue}
                  className="flex cursor-pointer items-center gap-2 py-1 text-left"
                >
                  {collapsedSections.overdue ? (
                    <ChevronRight className="size-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="size-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                  )}
                  <span className="text-[11px] font-bold tracking-[0.06em] text-[var(--fg-secondary)] uppercase">
                    Overdue
                  </span>
                  <span className="rounded-[5px] bg-[var(--pastel-coral-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--pastel-coral-fg)] tabular-nums">
                    {overdueTasks.length}
                  </span>
                </button>
                {!collapsedSections.overdue ? renderTaskList(overdueTasks) : null}
              </section>
            ) : null}

            {/* Due Today Section */}
            {dueTodayTasks.length > 0 ? (
              <section aria-label="Due today" className="flex flex-col gap-1.5">
                {overdueTasks.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => toggleSection("dueToday")}
                    aria-expanded={!collapsedSections.dueToday}
                    className="flex cursor-pointer items-center gap-2 py-1 text-left"
                  >
                    {collapsedSections.dueToday ? (
                      <ChevronRight
                        className="size-3.5 text-[var(--fg-muted)]"
                        aria-hidden="true"
                      />
                    ) : (
                      <ChevronDown className="size-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                    )}
                    <span className="text-[11px] font-bold tracking-[0.06em] text-[var(--fg-secondary)] uppercase">
                      Due Today
                    </span>
                    <span className="rounded-[5px] bg-[var(--pastel-cyan-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--pastel-cyan-fg)] tabular-nums">
                      {dueTodayTasks.length}
                    </span>
                  </button>
                ) : null}
                {!collapsedSections.dueToday ? renderTaskList(dueTodayTasks) : null}
              </section>
            ) : null}

            {/* Completed Today (Collapsed by default) */}
            {completedTodayTasks.length > 0 ? (
              <section aria-label="Completed today" className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => toggleSection("completedToday")}
                  aria-expanded={!collapsedSections.completedToday}
                  className="flex cursor-pointer items-center gap-2 py-1 text-left"
                >
                  {collapsedSections.completedToday ? (
                    <ChevronRight className="size-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="size-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                  )}
                  <span className="text-[11px] font-bold tracking-[0.06em] text-[var(--fg-secondary)] uppercase">
                    Completed Today
                  </span>
                  <span className="rounded-[5px] bg-[var(--pastel-green-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--pastel-green-fg)] tabular-nums">
                    {completedTodayTasks.length}
                  </span>
                </button>
                {!collapsedSections.completedToday ? renderTaskList(completedTodayTasks) : null}
              </section>
            ) : null}
          </div>
        ) : groupedSections ? (
          <div className="flex flex-col gap-4">
            {groupedSections.map((group) => {
              const isCollapsed = Boolean(collapsedSections[group.id]);
              return (
                <section key={group.id} aria-label={group.label} className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleSection(group.id)}
                    aria-expanded={!isCollapsed}
                    className="flex cursor-pointer items-center gap-2 py-1 text-left"
                  >
                    {isCollapsed ? (
                      <ChevronRight
                        className="size-3.5 text-[var(--fg-muted)]"
                        aria-hidden="true"
                      />
                    ) : (
                      <ChevronDown className="size-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                    )}
                    <span
                      className="rounded-[5px] px-2 py-0.5 text-[11px] font-semibold"
                      style={{ backgroundColor: group.bg, color: group.fg }}
                    >
                      {group.label}
                    </span>
                    <span className="text-[11px] font-medium text-[var(--fg-muted)] tabular-nums">
                      {group.items.length}
                    </span>
                  </button>
                  {!isCollapsed ? renderTaskList(group.items) : null}
                </section>
              );
            })}
          </div>
        ) : (
          renderTaskList(tasks)
        )}
      </div>

      {/* Contextual Right-Side Panel: TaskDetailPanel when selected, or Today's Brief on Today */}
      {selectedTask ? (
        <TaskDetailPanel
          task={selectedTask}
          isTrashView={isTrashView}
          onClose={() => setSelectedTaskId(null)}
          onTaskDeleted={() => setSelectedTaskId(null)}
          onRequestPurge={(t) => setPurgeTarget(t)}
        />
      ) : isTodayView ? (
        <TodayBriefPanel
          tasks={tasks}
          onSelectTask={(t) => setSelectedTaskId(t.id)}
          onTriggerAssistant={session?.triggerAssistant}
        />
      ) : null}

      <PurgeConfirmationModal
        open={purgeTarget !== null}
        task={purgeTarget}
        onOpenChange={(open) => {
          if (!open) setPurgeTarget(null);
        }}
        onPurged={() => {
          setPurgeTarget(null);
          setSelectedTaskId(null);
        }}
      />
    </div>
  );
}
