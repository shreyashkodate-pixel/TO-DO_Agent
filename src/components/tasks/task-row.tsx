"use client";

import React, { useState } from "react";
import { Calendar, Check, ChevronRight, Flag, RotateCcw, Sun, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/frontend/cn";
import { useTaskMutations } from "@/lib/frontend/hooks/use-tasks";
import { formatShortDateTime, isTaskOverdue } from "@/lib/frontend/tasks/task-formatting";
import type { TaskDto, TaskPriority } from "@/lib/frontend/types";
import { SEEDED_V2_LISTS } from "@/lib/frontend/v2-presentation-state";

const PRIORITY_CYCLE: Record<TaskPriority, TaskPriority> = {
  LOW: "MEDIUM",
  MEDIUM: "HIGH",
  HIGH: "URGENT",
  URGENT: "LOW",
};

export interface TaskRowProps {
  readonly task: TaskDto;
  readonly isSelected?: boolean;
  readonly isTrashView?: boolean;
  readonly onSelect: (task: TaskDto) => void;
  readonly onRequestPurge?: (task: TaskDto) => void;
}

export function TaskRow({
  task,
  isSelected = false,
  isTrashView = false,
  onSelect,
  onRequestPurge,
}: TaskRowProps) {
  const { completeTask, reopenTask, restoreTask, updateTask, softDeleteTask } = useTaskMutations();
  const [busy, setBusy] = useState(false);

  const isCompleted = task.status === "COMPLETED";
  const overdue = isTaskOverdue(task);
  const dueLabel = formatShortDateTime(task.dueAt);
  const matchedList = task.projectId
    ? SEEDED_V2_LISTS.find((l) => l.id === task.projectId)
    : undefined;

  const handleToggleComplete = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (busy || isTrashView) return;
    setBusy(true);
    if (isCompleted) {
      await reopenTask(task.id, task.version);
    } else {
      await completeTask(task.id, task.version);
    }
    setBusy(false);
  };

  const handleRestore = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    await restoreTask(task.id);
    setBusy(false);
  };

  const handleScheduleToday = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (busy || isTrashView || isCompleted) return;
    setBusy(true);
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 0, 0);
    const res = await updateTask(task.id, {
      expectedVersion: task.version,
      dueAt: endOfToday.toISOString(),
    });
    if (res.ok) {
      toast.success(`Scheduled "${task.title}" for today.`);
    } else {
      toast.error(res.error.message);
    }
    setBusy(false);
  };

  const handleCyclePriority = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (busy || isTrashView || isCompleted) return;
    setBusy(true);
    const nextPriority = PRIORITY_CYCLE[task.priority];
    const res = await updateTask(task.id, {
      expectedVersion: task.version,
      priority: nextPriority,
    });
    if (res.ok) {
      toast.success(`Priority set to ${nextPriority.toLowerCase()}.`);
    } else {
      toast.error(res.error.message);
    }
    setBusy(false);
  };

  const handleSoftDelete = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (busy || isTrashView) return;
    setBusy(true);
    const res = await softDeleteTask(task.id);
    if (res.ok) {
      toast.success(`Moved "${task.title}" to Trash.`);
    } else {
      toast.error(res.error.message);
    }
    setBusy(false);
  };

  const hasMeta = Boolean(
    dueLabel || matchedList || task.priority === "URGENT" || task.priority === "HIGH",
  );

  return (
    <div
      className={cn(
        "group flex min-h-[52px] items-center gap-2 border-b border-[var(--border-hairline)] px-2 py-2 transition-[background-color,transform] duration-150",
        isSelected ? "bg-[var(--accent-soft)]/45" : "hover:bg-[var(--raw-hover)]",
      )}
    >
      {/* 44x44px hit target wrapping 17px visual checkbox */}
      {!isTrashView ? (
        <button
          type="button"
          onClick={handleToggleComplete}
          disabled={busy}
          aria-label={isCompleted ? `Reopen "${task.title}"` : `Complete "${task.title}"`}
          aria-pressed={isCompleted}
          className="-ml-1.5 flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full focus-visible:outline-2"
        >
          <span
            aria-hidden="true"
            className={cn(
              "grid size-[17px] place-items-center rounded-[4px] border transition-[transform,background-color,border-color] duration-150 group-active:scale-95 hover:scale-110",
              isCompleted
                ? "border-[var(--pastel-green-check)] bg-[var(--pastel-green-check)] text-white"
                : "border-[var(--border-strong)] bg-[var(--bg-surface)] group-hover:border-[var(--fg-muted)]",
            )}
          >
            {isCompleted ? <Check className="size-3 stroke-[2.5]" /> : null}
          </span>
        </button>
      ) : null}

      {/* Title + Compact Inline Metadata + Chevron (Native button, no nested-interactive) */}
      <button
        type="button"
        onClick={() => onSelect(task)}
        className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 text-left"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span
            className={cn(
              "truncate text-[13.5px] font-medium text-[var(--fg-primary)]",
              isCompleted && "text-[var(--fg-muted)] line-through",
            )}
          >
            {task.title}
          </span>

          {hasMeta ? (
            <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-[var(--fg-muted)] tabular-nums">
              {dueLabel ? (
                <span
                  className={cn(
                    "inline-flex items-center gap-1",
                    overdue && "font-medium text-[var(--status-danger)]",
                  )}
                >
                  <Calendar className="size-3 shrink-0" aria-hidden="true" />
                  <span>{dueLabel}</span>
                </span>
              ) : null}

              {matchedList ? (
                <span className="inline-flex items-center gap-1.5 text-[var(--fg-secondary)]">
                  <span
                    aria-hidden="true"
                    className="size-2.5 shrink-0 rounded-[3px]"
                    style={{ backgroundColor: matchedList.swatchHex }}
                  />
                  <span>{matchedList.name}</span>
                </span>
              ) : null}

              {(task.priority === "URGENT" || task.priority === "HIGH") && (
                <span
                  className="rounded-[4px] px-1.5 py-0.5 text-[10px] font-semibold"
                  style={{
                    backgroundColor:
                      task.priority === "URGENT"
                        ? "var(--pastel-coral-bg)"
                        : "var(--pastel-yellow-bg)",
                    color:
                      task.priority === "URGENT"
                        ? "var(--pastel-coral-fg)"
                        : "var(--pastel-yellow-fg)",
                  }}
                >
                  {task.priority === "URGENT" ? "Urgent" : "High"}
                </span>
              )}
            </div>
          ) : null}
        </div>

        {!isTrashView ? (
          <ChevronRight
            className="size-4 shrink-0 text-[var(--fg-muted)] transition-transform group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        ) : null}
      </button>

      {/* Hover Quick-Actions (Desktop, Active non-trash rows) */}
      {!isTrashView ? (
        <div className="hidden shrink-0 items-center gap-1 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 sm:flex">
          {!isCompleted ? (
            <>
              <button
                type="button"
                onClick={handleScheduleToday}
                disabled={busy}
                title="Schedule for today"
                aria-label={`Schedule "${task.title}" for today`}
                className="flex size-7 cursor-pointer items-center justify-center rounded-[6px] text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)]"
              >
                <Sun className="size-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleCyclePriority}
                disabled={busy}
                title="Cycle priority"
                aria-label={`Cycle priority for "${task.title}"`}
                className="flex size-7 cursor-pointer items-center justify-center rounded-[6px] text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)]"
              >
                <Flag className="size-3.5" aria-hidden="true" />
              </button>
            </>
          ) : null}
          <button
            type="button"
            onClick={handleSoftDelete}
            disabled={busy}
            title="Move to Trash"
            aria-label={`Move "${task.title}" to Trash`}
            className="flex size-7 cursor-pointer items-center justify-center rounded-[6px] text-[var(--fg-muted)] transition-colors hover:bg-[var(--pastel-coral-bg)] hover:text-[var(--pastel-coral-fg)]"
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Trash Actions */}
      {isTrashView ? (
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={handleRestore}
            disabled={busy}
            aria-label={`Restore "${task.title}"`}
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-medium text-[var(--fg-primary)] hover:bg-[var(--bg-subtle)]"
          >
            <RotateCcw className="size-3" aria-hidden="true" />
            <span>Restore</span>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRequestPurge?.(task);
            }}
            aria-label={`Purge "${task.title}" permanently`}
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[6px] bg-[var(--pastel-coral-bg)] px-2.5 text-[11px] font-semibold text-[var(--pastel-coral-fg)] hover:opacity-90"
          >
            <Trash2 className="size-3" aria-hidden="true" />
            <span>Purge</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
