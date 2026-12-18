"use client";

import React from "react";
import Link from "next/link";
import { CalendarClock, Inbox, Sparkles } from "lucide-react";
import { formatShortDateTime } from "@/lib/frontend/tasks/task-formatting";
import type { TaskDto } from "@/lib/frontend/types";
import { SEEDED_V2_LISTS } from "@/lib/frontend/v2-presentation-state";

export interface TodayBriefPanelProps {
  readonly tasks: readonly TaskDto[];
  readonly onSelectTask: (task: TaskDto) => void;
  readonly onTriggerAssistant?: (prompt: string) => void;
}

/**
 * Calm 300px right-side Daily Brief shown on Today when no task is selected,
 * swapping seamlessly to TaskDetailPanel when any task row is clicked.
 */
export function TodayBriefPanel({ tasks, onSelectTask, onTriggerAssistant }: TodayBriefPanelProps) {
  const activeTasks = tasks.filter((t) => t.status !== "COMPLETED");

  const nextScheduled = [...activeTasks]
    .filter((t) => t.scheduledStartAt || t.dueAt)
    .sort((a, b) => {
      const ta = Date.parse(a.scheduledStartAt ?? a.dueAt ?? "");
      const tb = Date.parse(b.scheduledStartAt ?? b.dueAt ?? "");
      return ta - tb;
    })[0];

  const topPriority =
    activeTasks.find((t) => t.priority === "URGENT") ??
    activeTasks.find((t) => t.priority === "HIGH") ??
    null;

  const nextList = nextScheduled?.projectId
    ? SEEDED_V2_LISTS.find((l) => l.id === nextScheduled.projectId)
    : undefined;

  return (
    <aside
      aria-label="Today's brief"
      className="hidden w-[300px] shrink-0 flex-col gap-5 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] p-4 lg:flex"
    >
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold tracking-[0.06em] text-[var(--fg-muted)] uppercase">
          Today&apos;s Brief
        </span>
        <span className="rounded-[5px] bg-[var(--pastel-cyan-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--pastel-cyan-fg)] tabular-nums">
          {activeTasks.length} active
        </span>
      </div>

      {/* Next Scheduled */}
      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-medium text-[var(--fg-secondary)]">Next Scheduled</span>
        {nextScheduled ? (
          <button
            type="button"
            onClick={() => onSelectTask(nextScheduled)}
            className="flex cursor-pointer flex-col gap-1.5 rounded-[9px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 text-left transition-[transform,border-color,box-shadow] duration-150 hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:shadow-[var(--elev-1)] active:scale-[0.98]"
          >
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg-muted)] tabular-nums">
              <CalendarClock className="size-3.5 shrink-0" aria-hidden="true" />
              <span>
                {formatShortDateTime(nextScheduled.scheduledStartAt ?? nextScheduled.dueAt)}
              </span>
            </span>
            <span className="text-[13px] font-semibold text-[var(--fg-primary)]">
              {nextScheduled.title}
            </span>
            {nextList ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--fg-secondary)]">
                <span
                  aria-hidden="true"
                  className="size-2 rounded-[2px]"
                  style={{ backgroundColor: nextList.swatchHex }}
                />
                <span>{nextList.name}</span>
              </span>
            ) : null}
          </button>
        ) : (
          <p className="rounded-[9px] border border-dashed border-[var(--border-hairline)] p-3 text-[12px] text-[var(--fg-muted)]">
            No scheduled time blocks yet.
          </p>
        )}
      </div>

      {/* Top Priority */}
      {topPriority ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-medium text-[var(--fg-secondary)]">Top Priority</span>
          <button
            type="button"
            onClick={() => onSelectTask(topPriority)}
            className="flex cursor-pointer items-center justify-between gap-2 rounded-[9px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2.5 text-left transition-[transform,border-color,box-shadow] duration-150 hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:shadow-[var(--elev-1)] active:scale-[0.98]"
          >
            <span className="min-w-0 truncate text-[12.5px] font-medium text-[var(--fg-primary)]">
              {topPriority.title}
            </span>
            <span
              className="shrink-0 rounded-[4px] px-1.5 py-0.5 text-[10px] font-semibold"
              style={{
                backgroundColor:
                  topPriority.priority === "URGENT"
                    ? "var(--pastel-coral-bg)"
                    : "var(--pastel-yellow-bg)",
                color:
                  topPriority.priority === "URGENT"
                    ? "var(--pastel-coral-fg)"
                    : "var(--pastel-yellow-fg)",
              }}
            >
              {topPriority.priority === "URGENT" ? "Urgent" : "High"}
            </span>
          </button>
        </div>
      ) : null}

      {/* Quick Actions */}
      <div className="mt-auto flex flex-col gap-2 border-t border-[var(--border-hairline)] pt-4">
        <span className="text-[11px] font-medium text-[var(--fg-secondary)]">Quick Actions</span>
        {onTriggerAssistant ? (
          <button
            type="button"
            onClick={() => onTriggerAssistant("Prioritize my tasks for today")}
            className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--fg-primary)] transition-[transform,border-color,background-color] duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--raw-hover)] active:scale-[0.97]"
          >
            <Sparkles className="size-3.5 shrink-0 text-[var(--fg-secondary)]" aria-hidden="true" />
            <span>Prioritize my day</span>
          </button>
        ) : null}
        <Link
          href="/inbox"
          className="inline-flex min-h-[36px] items-center gap-2 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--fg-primary)] transition-colors hover:border-[var(--border-strong)]"
        >
          <Inbox className="size-3.5 shrink-0 text-[var(--fg-secondary)]" aria-hidden="true" />
          <span>Pull from Inbox</span>
        </Link>
      </div>
    </aside>
  );
}
