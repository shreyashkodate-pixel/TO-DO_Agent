"use client";

import { RotateCcw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  TASK_PRIORITIES,
  TASK_SORT_FIELDS,
  TASK_STATUSES,
  type SortOrder,
  type TaskPriority,
  type TaskSortField,
  type TaskStatus,
} from "@/lib/frontend/types";

export interface TaskFilterState {
  readonly search: string;
  readonly priority: TaskPriority | "";
  readonly status: TaskStatus | "";
  readonly sortBy: TaskSortField;
  readonly sortOrder: SortOrder;
}

export interface TaskFiltersBarProps {
  readonly filters: TaskFilterState;
  readonly onChange: (next: TaskFilterState) => void;
  readonly onReset: () => void;
  readonly hideStatusFilter?: boolean;
}

const SORT_LABELS: Record<TaskSortField, string> = {
  createdAt: "Created",
  updatedAt: "Updated",
  dueAt: "Due date",
  priority: "Priority",
  title: "Title",
};

export function TaskFiltersBar({
  filters,
  onChange,
  onReset,
  hideStatusFilter = false,
}: TaskFiltersBarProps) {
  const hasActiveFilter =
    filters.search.trim().length > 0 || filters.priority !== "" || filters.status !== "";

  return (
    <div
      role="search"
      aria-label="Filter and sort tasks"
      className="flex flex-col gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-2 sm:flex-row sm:flex-wrap sm:items-center sm:px-3 sm:py-2.5"
    >
      <div className="relative min-w-0 flex-1 sm:min-w-[180px]">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-[var(--fg-muted)]"
          aria-hidden="true"
        />
        <Input
          value={filters.search}
          onChange={(e) => onChange({ ...filters, search: e.target.value })}
          placeholder="Search tasks…"
          aria-label="Search tasks"
          className="h-9 pl-8 sm:h-10"
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        <select
          aria-label="Filter by priority"
          value={filters.priority}
          onChange={(e) => onChange({ ...filters, priority: e.target.value as TaskPriority | "" })}
          className="h-8 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[12px] text-[var(--fg-primary)] sm:h-10 sm:px-2.5 sm:text-[13px]"
        >
          <option value="">All priorities</option>
          {TASK_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>

        {!hideStatusFilter ? (
          <select
            aria-label="Filter by status"
            value={filters.status}
            onChange={(e) => onChange({ ...filters, status: e.target.value as TaskStatus | "" })}
            className="h-8 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[12px] text-[var(--fg-primary)] sm:h-10 sm:px-2.5 sm:text-[13px]"
          >
            <option value="">All statuses</option>
            {TASK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s.replace("_", " ")}
              </option>
            ))}
          </select>
        ) : null}

        <select
          aria-label="Sort tasks by"
          value={filters.sortBy}
          onChange={(e) => onChange({ ...filters, sortBy: e.target.value as TaskSortField })}
          className="h-8 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[12px] text-[var(--fg-primary)] sm:h-10 sm:px-2.5 sm:text-[13px]"
        >
          {TASK_SORT_FIELDS.map((field) => (
            <option key={field} value={field}>
              Sort: {SORT_LABELS[field]}
            </option>
          ))}
        </select>

        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            onChange({
              ...filters,
              sortOrder: filters.sortOrder === "asc" ? "desc" : "asc",
            })
          }
          title={`Sort direction: ${filters.sortOrder === "asc" ? "Ascending" : "Descending"}`}
        >
          <span className="sr-only">Sort direction: </span>
          {filters.sortOrder === "asc" ? "Ascending" : "Descending"}
        </Button>

        {hasActiveFilter ? (
          <Button variant="ghost" size="sm" onClick={onReset}>
            <RotateCcw aria-hidden="true" />
            <span>Reset</span>
          </Button>
        ) : null}
      </div>
    </div>
  );
}
