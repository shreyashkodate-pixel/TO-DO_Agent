"use client";

import React, { useMemo, useState } from "react";
import { CalendarClock, RefreshCw } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useTaskList } from "@/lib/frontend/hooks/use-tasks";
import { buildTimelineBuckets, formatShortDateTime } from "@/lib/frontend/tasks/task-formatting";
import { TaskDetailPanel } from "./task-detail-panel";
import { TaskRow } from "./task-row";

export function TimelineReadView() {
  const { data, error, isLoading, mutate } = useTaskList({
    view: "all",
    sortBy: "dueAt",
    sortOrder: "asc",
    limit: 50,
  });
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);

  const buckets = useMemo(() => buildTimelineBuckets(data?.items ?? []), [data?.items]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[var(--fg-primary)]">
              Timeline
            </h2>
            <Badge variant="primary">Read View</Badge>
          </div>
          <p className="mt-0.5 text-[13px] text-[var(--fg-muted)]">
            Chronological schedule built from task due dates and scheduled time windows.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => void mutate()}
          aria-label="Refresh timeline"
        >
          <RefreshCw aria-hidden="true" />
          <span>Refresh</span>
        </Button>
      </div>

      {isLoading ? (
        <div className="flex flex-col gap-3" aria-label="Loading timeline">
          <Skeleton className="h-20 w-full rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
        </div>
      ) : error ? (
        <Alert variant="destructive" title="Unable to load timeline">
          <div className="flex flex-col gap-2">
            <span>{error.message}</span>
            <div>
              <Button variant="outline" size="sm" onClick={() => void mutate()}>
                Retry
              </Button>
            </div>
          </div>
        </Alert>
      ) : buckets.length === 0 ? (
        <EmptyState
          title="Timeline is clear"
          description="Create tasks with due dates or scheduled start times to see your chronological flow."
        />
      ) : (
        <div className="flex flex-col gap-6">
          {buckets.map((bucket) => (
            <section
              key={bucket.id}
              aria-labelledby={`timeline-bucket-${bucket.id}`}
              className="relative pl-5 before:absolute before:top-2 before:bottom-2 before:left-1.5 before:w-px before:bg-[var(--border-hairline)]"
            >
              <div className="mb-2.5 flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="absolute left-0.5 size-2.5 rounded-full border-2 border-[var(--accent-primary)] bg-[var(--bg-canvas)]"
                />
                <h3
                  id={`timeline-bucket-${bucket.id}`}
                  className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--fg-primary)]"
                >
                  {bucket.label}
                </h3>
                <Badge variant="neutral">{bucket.items.length}</Badge>
              </div>

              <div className="flex flex-col gap-2">
                {bucket.items.map((task) => {
                  const isExpanded = expandedTaskId === task.id;
                  const windowStart = formatShortDateTime(task.scheduledStartAt);
                  const windowEnd = formatShortDateTime(task.scheduledEndAt);

                  return (
                    <div key={task.id} className="flex flex-col gap-2">
                      {windowStart ? (
                        <div className="flex items-center gap-1.5 px-1 text-[11px] font-medium text-[var(--fg-muted)]">
                          <CalendarClock className="size-3" aria-hidden="true" />
                          <span>
                            {windowStart}
                            {windowEnd ? ` → ${windowEnd}` : ""}
                          </span>
                        </div>
                      ) : null}

                      <TaskRow
                        task={task}
                        isSelected={isExpanded}
                        onSelect={(t) => setExpandedTaskId((prev) => (prev === t.id ? null : t.id))}
                      />

                      {isExpanded ? (
                        <TaskDetailPanel task={task} onClose={() => setExpandedTaskId(null)} />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
