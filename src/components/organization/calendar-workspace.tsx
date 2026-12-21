"use client";

import React, { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { TaskDetailPanel } from "@/components/tasks/task-detail-panel";
import { cn } from "@/lib/frontend/cn";
import { useLists } from "@/lib/frontend/hooks/use-organization";
import { useTaskList, useTaskMutations } from "@/lib/frontend/hooks/use-tasks";
import type { ListDto, TaskDto } from "@/lib/frontend/types";
import { LIST_COLOR_SWATCHES } from "@/lib/frontend/v2-presentation-state";

type CalendarMode = "day" | "week" | "month";

const WEEKDAYS_MON = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;
const HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18] as const;

function formatHourLabel(hour: number): string {
  const period = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${String(h12).padStart(2, "0")}:00 ${period}`;
}

function getMondayOfWeek(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

function sameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function getTaskEventDate(task: TaskDto): Date | null {
  const iso = task.scheduledStartAt ?? task.dueAt;
  if (!iso) return null;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatLocalDateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getTaskPastelStyle(
  projectId: string | null,
  lists: readonly ListDto[],
): { bg: string; fg: string } {
  const list = projectId ? lists.find((l) => l.id === projectId) : undefined;
  if (list) {
    const swatch = LIST_COLOR_SWATCHES.find((s) => s.id === list.color);
    if (swatch) {
      return { bg: swatch.pillBg, fg: swatch.pillFg };
    }
  }
  return { bg: "var(--pastel-cyan-bg)", fg: "var(--pastel-cyan-fg)" };
}

export function CalendarWorkspace() {
  const [calMode, setCalMode] = useState<CalendarMode>("month");
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [addEventOpen, setAddEventOpen] = useState(false);

  const [eventTitle, setEventTitle] = useState("");
  const [eventDate, setEventDate] = useState(() => formatLocalDateInputValue(new Date()));
  const [eventTime, setEventTime] = useState("09:00");
  const [eventListId, setEventListId] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const listsQuery = useLists();
  const availableLists = useMemo(() => listsQuery.data ?? [], [listsQuery.data]);
  const { data, error, isLoading } = useTaskList({ view: "all", limit: 100 });
  const { createTask } = useTaskMutations();

  const tasks = useMemo(() => data?.items ?? [], [data]);
  const selectedTask = useMemo(
    () => tasks.find((t) => t.id === selectedTaskId) ?? null,
    [tasks, selectedTaskId],
  );

  const monthCells = useMemo(() => {
    const first = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
    const start = getMondayOfWeek(first);
    return Array.from({ length: 35 }, (_, idx) => {
      const cellDate = new Date(start.getFullYear(), start.getMonth(), start.getDate() + idx);
      return {
        date: cellDate,
        inCurrentMonth: cellDate.getMonth() === anchorDate.getMonth(),
      };
    });
  }, [anchorDate]);

  const weekDays = useMemo(() => {
    const monday = getMondayOfWeek(anchorDate);
    return Array.from({ length: 7 }, (_, idx) => {
      return new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + idx);
    });
  }, [anchorDate]);

  const headingTitle = useMemo(() => {
    if (calMode === "month") {
      return anchorDate.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
    if (calMode === "week") {
      const start = weekDays[0]!;
      const end = weekDays[6]!;
      const monthYear = end.toLocaleDateString("en-US", { month: "long", year: "numeric" });
      return `${start.getDate()}–${end.getDate()} ${monthYear}`;
    }
    return anchorDate.toLocaleDateString("en-US", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  }, [calMode, anchorDate, weekDays]);

  const stepCalendar = (direction: -1 | 1) => {
    setAnchorDate((prev) => {
      if (calMode === "month") {
        return new Date(prev.getFullYear(), prev.getMonth() + direction, 1);
      }
      if (calMode === "week") {
        return new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + direction * 7);
      }
      return new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + direction);
    });
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = eventTitle.trim();
    if (!trimmed) return;
    setCreating(true);
    setCreateError(null);
    const startDate = new Date(`${eventDate}T${eventTime}:00`);
    if (Number.isNaN(startDate.getTime())) {
      setCreating(false);
      setCreateError("Please enter a valid event date and time.");
      return;
    }
    const endDate = new Date(startDate.getTime() + 60 * 60 * 1000);
    const result = await createTask({
      title: trimmed,
      projectId: eventListId || undefined,
      dueAt: startDate.toISOString(),
      scheduledStartAt: startDate.toISOString(),
      scheduledEndAt: endDate.toISOString(),
    });
    setCreating(false);
    if (!result.ok) {
      setCreateError(result.error.message);
      return;
    }
    setEventTitle("");
    setCreateError(null);
    setAddEventOpen(false);
  };

  const now = new Date();
  const currentHour = now.getHours();

  return (
    <div className="flex min-h-0 flex-1 gap-6">
      <div className="flex min-w-0 flex-1 flex-col gap-5">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-3">
            <h1 className="text-[29px] font-bold tracking-[-0.03em] text-[var(--fg-primary)]">
              {headingTitle}
            </h1>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="radiogroup"
                aria-label="Calendar view"
                className="inline-flex items-center rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] p-0.5"
              >
                {(["day", "week", "month"] as const).map((m) => {
                  const active = calMode === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setCalMode(m)}
                      className={cn(
                        "cursor-pointer rounded-[6px] px-3 py-1 text-[12px] font-medium capitalize transition-colors",
                        active
                          ? "bg-[var(--bg-subtle)] font-semibold text-[var(--fg-primary)]"
                          : "text-[var(--fg-muted)] hover:text-[var(--fg-primary)]",
                      )}
                    >
                      {m}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => stepCalendar(-1)}
                  aria-label="Previous period"
                >
                  <ChevronLeft className="size-3.5" aria-hidden="true" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setAnchorDate(new Date())}
                  className="text-[12px]"
                >
                  Today
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => stepCalendar(1)}
                  aria-label="Next period"
                >
                  <ChevronRight className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setAddEventOpen(true)}
            className="h-9 border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 text-[12px] font-semibold"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>Add Event</span>
          </Button>
        </header>

        {error ? (
          <Alert variant="destructive" title="Could not load calendar tasks">
            {error.message}
          </Alert>
        ) : null}

        {isLoading ? (
          <Skeleton className="h-[480px] w-full rounded-[12px]" />
        ) : calMode === "month" ? (
          <div className="overflow-hidden rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            <div className="grid grid-cols-7 border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)]">
              {WEEKDAYS_MON.map((day) => (
                <div
                  key={day}
                  className="px-2 py-2 text-[10px] font-semibold tracking-[0.04em] text-[var(--fg-muted)]"
                >
                  {day}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {monthCells.map(({ date, inCurrentMonth }) => {
                const dayTasks = tasks.filter((t) => {
                  const d = getTaskEventDate(t);
                  return d !== null && sameLocalDay(d, date);
                });
                const isToday = sameLocalDay(date, now);
                return (
                  <div
                    key={date.toISOString()}
                    className={cn(
                      "min-h-[96px] border-r border-b border-[var(--border-hairline)] p-1.5 last:border-r-0",
                      !inCurrentMonth && "bg-[var(--bg-sidebar)]/55",
                    )}
                  >
                    <div
                      className={cn(
                        "mb-1 inline-flex size-6 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums",
                        isToday
                          ? "bg-[var(--accent-primary)] text-white"
                          : inCurrentMonth
                            ? "text-[var(--fg-primary)]"
                            : "text-[var(--fg-muted)]",
                      )}
                    >
                      {String(date.getDate()).padStart(2, "0")}
                    </div>

                    <div className="flex flex-col gap-1">
                      {dayTasks.slice(0, 3).map((task) => {
                        const style = getTaskPastelStyle(task.projectId, availableLists);
                        return (
                          <button
                            key={task.id}
                            type="button"
                            onClick={() => setSelectedTaskId(task.id)}
                            className="min-h-[24px] w-full cursor-pointer truncate rounded-[4px] px-1.5 py-1 text-left text-[10.5px] font-medium transition-opacity hover:opacity-85"
                            style={{ backgroundColor: style.bg, color: style.fg }}
                          >
                            {task.title}
                          </button>
                        );
                      })}
                      {dayTasks.length > 3 ? (
                        <span className="px-1 text-[10px] text-[var(--fg-muted)]">
                          +{dayTasks.length - 3} more
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : calMode === "week" ? (
          <div className="overflow-x-auto rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            <div className="min-w-[680px]">
              <div className="grid grid-cols-[72px_repeat(7,1fr)] border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)]">
                <div className="p-2" />
                {weekDays.map((day, idx) => (
                  <div
                    key={day.toISOString()}
                    className="border-l border-[var(--border-hairline)] p-2"
                  >
                    <span className="text-[10px] font-semibold text-[var(--fg-muted)]">
                      {WEEKDAYS_MON[idx]} {day.getDate()}
                    </span>
                  </div>
                ))}
              </div>
              {HOURS.map((hour) => (
                <div
                  key={hour}
                  className={cn(
                    "relative grid min-h-[54px] grid-cols-[72px_repeat(7,1fr)] border-b border-[var(--border-hairline)] last:border-b-0",
                    hour === currentHour && "bg-[var(--pastel-cyan-bg)]/15",
                  )}
                >
                  <div className="px-2 py-2 text-[10px] text-[var(--fg-muted)] tabular-nums">
                    {formatHourLabel(hour)}
                  </div>
                  {weekDays.map((day) => {
                    const slotTasks = tasks.filter((t) => {
                      const d = getTaskEventDate(t);
                      return d !== null && sameLocalDay(d, day) && d.getHours() === hour;
                    });
                    return (
                      <div
                        key={day.toISOString()}
                        className="flex flex-col gap-1 border-l border-[var(--border-hairline)] p-1"
                      >
                        {slotTasks.map((task) => {
                          const style = getTaskPastelStyle(task.projectId, availableLists);
                          return (
                            <button
                              key={task.id}
                              type="button"
                              onClick={() => setSelectedTaskId(task.id)}
                              className="cursor-pointer truncate rounded-[5px] px-2 py-1 text-left text-[11px] font-medium"
                              style={{ backgroundColor: style.bg, color: style.fg }}
                            >
                              {task.title}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        ) : (
          /* Day View */
          <div className="overflow-hidden rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            <div className="grid grid-cols-[76px_1fr] border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)]">
              <div className="p-2.5" />
              <div className="border-l border-[var(--border-hairline)] p-2.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--fg-muted)]">
                {anchorDate.toLocaleDateString("en-US", { weekday: "long" })}
              </div>
            </div>
            {HOURS.map((hour) => {
              const slotTasks = tasks.filter((t) => {
                const d = getTaskEventDate(t);
                return d !== null && sameLocalDay(d, anchorDate) && d.getHours() === hour;
              });
              return (
                <div
                  key={hour}
                  className={cn(
                    "grid min-h-[54px] grid-cols-[76px_1fr] border-b border-[var(--border-hairline)] last:border-b-0",
                    hour === currentHour && "bg-[var(--pastel-cyan-bg)]/15",
                  )}
                >
                  <div className="px-2.5 py-2.5 text-[10px] text-[var(--fg-muted)] tabular-nums">
                    {formatHourLabel(hour)}
                  </div>
                  <div className="flex flex-col gap-1.5 border-l border-[var(--border-hairline)] p-2">
                    {slotTasks.map((task) => {
                      const style = getTaskPastelStyle(task.projectId, availableLists);
                      return (
                        <button
                          key={task.id}
                          type="button"
                          onClick={() => setSelectedTaskId(task.id)}
                          className="cursor-pointer rounded-[6px] px-3 py-2 text-left text-[12px] font-medium"
                          style={{ backgroundColor: style.bg, color: style.fg }}
                        >
                          {task.title}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Contextual Task Detail Panel */}
      {selectedTask ? (
        <TaskDetailPanel task={selectedTask} onClose={() => setSelectedTaskId(null)} />
      ) : null}

      {/* Add Event Modal */}
      <Dialog open={addEventOpen} onOpenChange={setAddEventOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Event</DialogTitle>
            <DialogDescription>
              Creates a scheduled task visible in your Calendar and Today/Upcoming views.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateEvent} className="flex flex-col gap-3">
            {createError ? (
              <Alert variant="destructive" title="Could not create event">
                {createError}
              </Alert>
            ) : null}
            <input
              type="text"
              value={eventTitle}
              onChange={(e) => setEventTitle(e.target.value)}
              placeholder="Event title…"
              aria-label="Event title"
              required
              className="h-9 rounded-[8px] border border-[var(--border-hairline)] px-3 text-[13px] text-[var(--fg-primary)]"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                aria-label="Event date"
                className="h-9 rounded-[8px] border border-[var(--border-hairline)] px-2.5 text-[12px]"
              />
              <input
                type="time"
                value={eventTime}
                onChange={(e) => setEventTime(e.target.value)}
                aria-label="Event time"
                className="h-9 rounded-[8px] border border-[var(--border-hairline)] px-2.5 text-[12px]"
              />
            </div>
            <select
              value={eventListId}
              onChange={(e) => setEventListId(e.target.value)}
              aria-label="Event list"
              className="h-9 rounded-[8px] border border-[var(--border-hairline)] px-2.5 text-[12px]"
            >
              <option value="">No List</option>
              {availableLists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setAddEventOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={creating}>
                {creating ? "Creating…" : "Create Event"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
