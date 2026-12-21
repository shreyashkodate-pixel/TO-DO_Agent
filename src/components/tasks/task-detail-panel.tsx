"use client";

import React, { useState } from "react";
import { Check, Plus, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { cn } from "@/lib/frontend/cn";
import { useSubtasks, useTaskMutations } from "@/lib/frontend/hooks/use-tasks";
import {
  fromLocalDatetimeInputValue,
  toLocalDatetimeInputValue,
} from "@/lib/frontend/tasks/task-formatting";
import { TASK_PRIORITIES, type TaskDto, type TaskPriority } from "@/lib/frontend/types";
import {
  useLists,
  useOrganizationMutations,
  useTags,
  useTaskTags,
} from "@/lib/frontend/hooks/use-organization";
import { LIST_COLOR_SWATCHES } from "@/lib/frontend/v2-presentation-state";

export interface TaskDetailPanelProps {
  readonly task: TaskDto | null;
  readonly isTrashView?: boolean;
  readonly onClose: () => void;
  readonly onTaskUpdated?: (task: TaskDto) => void;
  readonly onTaskDeleted?: (taskId: string) => void;
  readonly onRequestPurge?: (task: TaskDto) => void;
}

export function TaskDetailPanel(props: TaskDetailPanelProps) {
  if (!props.task) return null;
  return (
    <TaskDetailPanelEditor
      key={`${props.task.id}:${props.task.version}`}
      {...props}
      task={props.task}
    />
  );
}

function TaskDetailPanelEditor({
  task,
  isTrashView = false,
  onClose,
  onTaskUpdated,
  onTaskDeleted,
  onRequestPurge,
}: Omit<TaskDetailPanelProps, "task"> & { readonly task: TaskDto }) {
  const { updateTask, softDeleteTask, createTask, completeTask, reopenTask, restoreTask } =
    useTaskMutations();

  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? "");
  const [projectId, setProjectId] = useState<string>(task.projectId ?? "");
  const [dueLocal, setDueLocal] = useState(toLocalDatetimeInputValue(task.dueAt));
  const [priority, setPriority] = useState<TaskPriority>(task.priority);
  const listsQuery = useLists();
  const tagsQuery = useTags();
  const taskTagsQuery = useTaskTags(task.id);
  const { attachTaskTag, detachTaskTag } = useOrganizationMutations();
  const availableLists = listsQuery.data ?? [];
  const availableTags = tagsQuery.data ?? [];
  const selectedTagIds = (taskTagsQuery.data ?? []).map((t) => t.id);

  const [subtaskTitle, setSubtaskTitle] = useState("");
  const [addingSubtask, setAddingSubtask] = useState(false);

  const [saving, setSaving] = useState(false);
  const [conflictError, setConflictError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const subtasksQuery = useSubtasks(task.id);
  const subtasks = subtasksQuery.data?.items ?? [];

  const handleSave = async (force = false) => {
    const trimmed = title.trim();
    if (!trimmed) {
      setErrorMsg("Task title cannot be empty.");
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    setConflictError(null);

    const result = await updateTask(task.id, {
      title: trimmed,
      description: description.trim() ? description.trim() : null,
      projectId: projectId || null,
      dueAt: dueLocal ? fromLocalDatetimeInputValue(dueLocal) : null,
      priority,
      expectedVersion: force ? undefined : task.version,
    });
    setSaving(false);

    if (!result.ok) {
      if (result.error.isConflict) {
        setConflictError(
          "This task was updated elsewhere. Refresh to view the latest version or overwrite.",
        );
      } else {
        setErrorMsg(result.error.message);
      }
      return;
    }

    onTaskUpdated?.(result.data);
  };

  const handleDelete = async () => {
    setSaving(true);
    const result = await softDeleteTask(task.id);
    setSaving(false);
    if (!result.ok) {
      setErrorMsg(result.error.message);
      return;
    }
    onTaskDeleted?.(task.id);
    onClose();
  };

  const handleRestore = async () => {
    setSaving(true);
    setErrorMsg(null);
    const result = await restoreTask(task.id);
    setSaving(false);
    if (!result.ok) {
      setErrorMsg(result.error.message);
      return;
    }
    onTaskDeleted?.(task.id);
    onClose();
  };

  const handleAddSubtask = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = subtaskTitle.trim();
    if (!trimmed) return;
    setAddingSubtask(true);
    setErrorMsg(null);
    const result = await createTask({
      title: trimmed,
      parentTaskId: task.id,
    });
    setAddingSubtask(false);
    if (!result.ok) {
      setErrorMsg(result.error.message);
      return;
    }
    setSubtaskTitle("");
    await subtasksQuery.mutate();
  };

  const toggleTag = async (tagId: string) => {
    try {
      if (selectedTagIds.includes(tagId)) {
        await detachTaskTag(task.id, tagId);
      } else {
        await attachTaskTag(task.id, tagId);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not update task tags.");
    }
  };

  return (
    <>
      {/* Mobile backdrop */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-30 bg-black/20 md:hidden"
      />

      <aside
        aria-label="Task details"
        className="fixed inset-y-0 right-0 z-40 flex w-[85%] max-w-[340px] shrink-0 flex-col gap-3.5 overflow-y-auto overscroll-contain border-l border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-5 shadow-[var(--elev-3)] md:static md:z-auto md:w-[260px] md:max-w-none md:shadow-none lg:w-[300px]"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-bold text-[var(--fg-primary)]">Task:</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close task details"
            className="flex size-9 cursor-pointer items-center justify-center rounded-[7px] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)]"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {conflictError ? (
          <Alert variant="warning" className="text-[12px]">
            <p>{conflictError}</p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={() => handleSave(true)}
                className="cursor-pointer rounded bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-medium text-white"
              >
                Overwrite
              </button>
            </div>
          </Alert>
        ) : null}

        {errorMsg ? (
          <Alert variant="destructive" className="text-[12px]">
            {errorMsg}
          </Alert>
        ) : null}

        <div className="flex flex-col gap-1">
          <label
            htmlFor="panel-task-title"
            className="text-[10px] font-semibold tracking-[0.04em] text-[var(--fg-muted)]"
          >
            TASK NAME
          </label>
          <input
            id="panel-task-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={isTrashView || saving}
            className="h-9 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[13px] text-[var(--fg-primary)] focus:border-[var(--border-strong)] focus:outline-none"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label
            htmlFor="panel-task-desc"
            className="text-[10px] font-semibold tracking-[0.04em] text-[var(--fg-muted)]"
          >
            DESCRIPTION
          </label>
          <textarea
            id="panel-task-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Description"
            disabled={isTrashView || saving}
            rows={3}
            className="min-h-[82px] resize-y rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 text-[12.5px] text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)] focus:border-[var(--border-strong)] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-[72px_1fr] items-center gap-y-2.5 text-[12px]">
          <label htmlFor="panel-task-list" className="text-[var(--fg-secondary)]">
            List
          </label>
          <select
            id="panel-task-list"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            disabled={isTrashView || saving}
            className="h-8 rounded-[7px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[12px] text-[var(--fg-primary)]"
          >
            <option value="">None</option>
            {availableLists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>

          <label htmlFor="panel-task-due" className="text-[var(--fg-secondary)]">
            Due date
          </label>
          <input
            id="panel-task-due"
            type="datetime-local"
            value={dueLocal}
            onChange={(e) => setDueLocal(e.target.value)}
            disabled={isTrashView || saving}
            className="h-8 rounded-[7px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11.5px] text-[var(--fg-primary)] tabular-nums"
          />

          <label htmlFor="panel-task-priority" className="text-[var(--fg-secondary)]">
            Priority
          </label>
          <select
            id="panel-task-priority"
            value={priority}
            onChange={(e) => setPriority(e.target.value as TaskPriority)}
            disabled={isTrashView || saving}
            className="h-8 rounded-[7px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[12px] text-[var(--fg-primary)]"
          >
            {TASK_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <span className="text-[var(--fg-secondary)]">Tags</span>
          <div className="flex flex-wrap gap-1.5">
            {availableTags.length === 0 ? (
              <span className="text-[11px] text-[var(--fg-muted)]">No tags yet</span>
            ) : (
              availableTags.map((tag) => {
                const active = selectedTagIds.includes(tag.id);
                const swatch =
                  LIST_COLOR_SWATCHES.find((s) => s.id === tag.color) ?? LIST_COLOR_SWATCHES[0]!;
                return (
                  <button
                    key={tag.id}
                    type="button"
                    disabled={isTrashView || saving}
                    onClick={() => void toggleTag(tag.id)}
                    aria-pressed={active}
                    className={cn(
                      "rounded-[5px] border px-2 py-0.5 text-[11px] font-medium transition-colors",
                      isTrashView || saving ? "cursor-not-allowed opacity-60" : "cursor-pointer",
                      active
                        ? "border-transparent ring-1 ring-[var(--border-strong)]"
                        : "border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--fg-secondary)]",
                    )}
                    style={
                      active ? { backgroundColor: swatch.pillBg, color: swatch.pillFg } : undefined
                    }
                  >
                    {tag.name}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Subtasks Section */}
        <div className="mt-1 flex flex-col gap-2 border-t border-[var(--border-hairline)] pt-3">
          <h3 className="text-[14px] font-bold text-[var(--fg-primary)]">Subtasks:</h3>

          {!isTrashView ? (
            <form onSubmit={handleAddSubtask} className="flex items-center gap-2">
              <Plus className="size-3.5 shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
              <input
                type="text"
                value={subtaskTitle}
                onChange={(e) => setSubtaskTitle(e.target.value)}
                placeholder="Add New Subtask"
                aria-label="Add New Subtask"
                disabled={addingSubtask}
                className="h-8 min-w-0 flex-1 rounded-[6px] border border-[var(--border-hairline)] px-2.5 text-[12px] text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)] focus:border-[var(--border-strong)] focus:outline-none"
              />
            </form>
          ) : null}

          {subtasksQuery.error ? (
            <p className="text-[11px] text-[var(--status-danger)]" role="alert">
              Could not load subtasks: {subtasksQuery.error.message}
            </p>
          ) : subtasksQuery.isLoading ? (
            <p className="text-[11px] text-[var(--fg-muted)]">Loading subtasks…</p>
          ) : null}

          <div className="flex flex-col gap-1">
            {subtasks.map((sub) => {
              const subDone = sub.status === "COMPLETED";
              return (
                <div key={sub.id} className="flex items-center gap-2 py-1 text-[12.5px]">
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg(null);
                      const action = subDone
                        ? reopenTask(sub.id, sub.version)
                        : completeTask(sub.id, sub.version);
                      void action.then((res) => {
                        if (!res.ok) {
                          setErrorMsg(res.error.message);
                          return;
                        }
                        void subtasksQuery.mutate();
                      });
                    }}
                    aria-label={
                      subDone ? `Reopen subtask ${sub.title}` : `Complete subtask ${sub.title}`
                    }
                    className={cn(
                      "grid size-4 shrink-0 cursor-pointer place-items-center rounded-[4px] border",
                      subDone
                        ? "border-[var(--pastel-green-check)] bg-[var(--pastel-green-check)] text-white"
                        : "border-[var(--border-strong)] bg-[var(--bg-surface)]",
                    )}
                  >
                    {subDone ? <Check className="size-3 stroke-[2.5]" /> : null}
                  </button>
                  <span
                    className={cn(
                      "truncate text-[var(--fg-primary)]",
                      subDone && "text-[var(--fg-muted)] line-through",
                    )}
                  >
                    {sub.title}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="mt-auto flex items-center gap-2.5 border-t border-[var(--border-hairline)] pt-4 md:mb-14">
          {isTrashView ? (
            <>
              <button
                type="button"
                onClick={handleRestore}
                disabled={saving}
                className="h-9 flex-1 cursor-pointer rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] font-semibold text-[var(--fg-primary)] hover:bg-[var(--bg-subtle)]"
              >
                Restore
              </button>
              <button
                type="button"
                onClick={() => onRequestPurge?.(task)}
                disabled={saving}
                className="h-9 flex-1 cursor-pointer rounded-[8px] bg-[var(--pastel-coral-bg)] px-3 text-[12px] font-semibold text-[var(--pastel-coral-fg)] hover:opacity-90"
              >
                Purge
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleDelete}
                disabled={saving}
                className="h-9 flex-1 cursor-pointer rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] font-semibold text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                Delete Task
              </button>
              <button
                type="button"
                onClick={() => handleSave(false)}
                disabled={saving}
                className="h-9 flex-1 cursor-pointer rounded-[8px] bg-[var(--raw-save-yellow)] px-3 text-[12px] font-semibold text-[var(--raw-save-yellow-fg)] transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {saving ? "Saving…" : "Save changes"}
              </button>
            </>
          )}
        </div>
      </aside>
    </>
  );
}
