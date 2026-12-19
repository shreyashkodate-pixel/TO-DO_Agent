"use client";

import React, { useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { InlineAddTaskRow } from "@/components/tasks/inline-add-task-row";
import { TaskDetailPanel } from "@/components/tasks/task-detail-panel";
import { TaskRow } from "@/components/tasks/task-row";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useLists } from "@/lib/frontend/hooks/use-organization";
import { usePaginatedTaskList } from "@/lib/frontend/hooks/use-tasks";
import { LIST_COLOR_SWATCHES } from "@/lib/frontend/v2-presentation-state";

export interface ListWorkspaceProps {
  readonly listId: string;
}

export function ListWorkspace({ listId }: ListWorkspaceProps) {
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const listsQuery = useLists();
  const {
    items: listTasks,
    totalCount,
    hasMore,
    isLoading,
    isLoadingMore,
    error,
    loadMore,
    mutate,
  } = usePaginatedTaskList({ view: "all", projectId: listId, limit: 50 });

  const matchedList = useMemo(() => {
    const found = (listsQuery.data ?? []).find((l) => l.id === listId);
    if (!found) return null;
    const swatch = LIST_COLOR_SWATCHES.find((s) => s.id === found.color) ?? LIST_COLOR_SWATCHES[1]!;
    return {
      ...found,
      swatchHex: swatch.swatchHex,
      pillBg: swatch.pillBg,
      pillFg: swatch.pillFg,
    };
  }, [listsQuery.data, listId]);

  const displayName = matchedList?.name ?? listId.charAt(0).toUpperCase() + listId.slice(1);

  const selectedTask = useMemo(
    () => listTasks.find((t) => t.id === selectedTaskId) ?? null,
    [listTasks, selectedTaskId],
  );

  return (
    <div className="flex min-h-0 flex-1 gap-6">
      <div className="flex min-w-0 flex-1 flex-col gap-5">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {matchedList ? (
              <span
                aria-hidden="true"
                className="size-4 shrink-0 rounded-[4px]"
                style={{ backgroundColor: matchedList.swatchHex }}
              />
            ) : null}
            <h1 className="text-[29px] font-bold tracking-[-0.03em] text-[var(--fg-primary)]">
              {displayName}
            </h1>
            {!isLoading ? (
              <span
                className="inline-flex h-8 min-w-[32px] items-center justify-center rounded-[6px] px-2 text-[16px] font-semibold tabular-nums"
                style={{
                  backgroundColor: matchedList?.pillBg ?? "var(--bg-sidebar)",
                  color: matchedList?.pillFg ?? "var(--fg-primary)",
                }}
              >
                {totalCount}
              </span>
            ) : null}
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => void mutate()}
            aria-label={`Refresh ${displayName} tasks`}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Refresh</span>
          </Button>
        </header>

        <InlineAddTaskRow placeholder="Add New Task" defaultProjectId={listId} />

        {error ? (
          <Alert variant="destructive" title="Could not load list tasks">
            {error.message}
          </Alert>
        ) : null}

        {isLoading ? (
          <div className="flex flex-col gap-2" aria-busy="true">
            <Skeleton className="h-[52px] w-full" />
            <Skeleton className="h-[52px] w-full" />
          </div>
        ) : listTasks.length === 0 ? (
          <EmptyState
            title={`No tasks in ${displayName}`}
            description="Add a task above to assign it directly to this list."
          />
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col border-t border-[var(--border-hairline)]">
              {listTasks.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  isSelected={selectedTaskId === task.id}
                  onSelect={(t) => setSelectedTaskId(t.id)}
                />
              ))}
            </div>
            {hasMore ? (
              <div className="flex justify-center pt-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void loadMore()}
                  disabled={isLoadingMore}
                >
                  {isLoadingMore ? "Loading…" : `Load more (${listTasks.length} of ${totalCount})`}
                </Button>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {selectedTask ? (
        <TaskDetailPanel
          key={`${selectedTask.id}-${selectedTask.version}`}
          task={selectedTask}
          onClose={() => setSelectedTaskId(null)}
        />
      ) : null}
    </div>
  );
}
