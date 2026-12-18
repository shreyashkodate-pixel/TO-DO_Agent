"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronUp, Plus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useTaskMutations } from "@/lib/frontend/hooks/use-tasks";
import { fromLocalDatetimeInputValue } from "@/lib/frontend/tasks/task-formatting";
import { TASK_PRIORITIES, type TaskDto, type TaskPriority } from "@/lib/frontend/types";

export interface TaskCreateFormProps {
  readonly parentTaskId?: string | null;
  readonly defaultDueAt?: string | null;
  readonly placeholder?: string;
  readonly compact?: boolean;
  readonly onCreated?: (task: TaskDto) => void;
}

export function TaskCreateForm({
  parentTaskId = null,
  defaultDueAt = null,
  placeholder = "Add a task…",
  compact = false,
  onCreated,
}: TaskCreateFormProps) {
  const { createTask } = useTaskMutations();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("MEDIUM");
  const [dueLocal, setDueLocal] = useState("");
  const [dueExpression, setDueExpression] = useState("");
  const [showDetails, setShowDetails] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setErrorMsg("Enter a task title first.");
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);

    const parsedDueAt = dueLocal ? fromLocalDatetimeInputValue(dueLocal) : defaultDueAt;
    const trimmedExpression = dueExpression.trim();

    const result = await createTask({
      title: trimmed,
      description: description.trim() ? description.trim() : undefined,
      priority,
      parentTaskId: parentTaskId ?? undefined,
      dueAt: trimmedExpression ? undefined : (parsedDueAt ?? undefined),
      dueAtExpression: trimmedExpression || undefined,
    });

    setSubmitting(false);

    if (!result.ok) {
      setErrorMsg(result.error.message);
      return;
    }

    setTitle("");
    setDescription("");
    setPriority("MEDIUM");
    setDueLocal("");
    setDueExpression("");
    onCreated?.(result.data);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 shadow-[var(--elev-1)]"
      aria-label={parentTaskId ? "Add subtask" : "Create task"}
    >
      <div className="flex items-center gap-1.5 sm:gap-2">
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={placeholder}
          aria-label={parentTaskId ? "Subtask title" : "New task title"}
          maxLength={200}
          className="min-w-0 flex-1"
          disabled={submitting}
        />

        {!compact ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowDetails((prev) => !prev)}
            aria-expanded={showDetails}
            aria-label={showDetails ? "Hide task options" : "More task options"}
            className="shrink-0 px-2 sm:px-3"
          >
            {showDetails ? <ChevronUp /> : <ChevronDown />}
            <span className="hidden sm:inline">Options</span>
          </Button>
        ) : null}

        <Button
          type="submit"
          size={compact ? "sm" : "default"}
          disabled={submitting}
          className="shrink-0 px-2.5 sm:px-3.5"
        >
          <Plus aria-hidden="true" />
          <span className="hidden sm:inline">
            {submitting ? "Adding…" : parentTaskId ? "Add Subtask" : "Add Task"}
          </span>
          <span className="sm:hidden">{submitting ? "…" : "Add"}</span>
        </Button>
      </div>

      {showDetails ? (
        <div className="grid gap-3 border-t border-[var(--border-hairline)] pt-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label
              htmlFor={parentTaskId ? `sub-desc-${parentTaskId}` : "new-task-desc"}
              className="mb-1 block text-[12px] font-medium text-[var(--fg-secondary)]"
            >
              Notes
            </label>
            <Textarea
              id={parentTaskId ? `sub-desc-${parentTaskId}` : "new-task-desc"}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional context, checklist, or details…"
              rows={2}
              disabled={submitting}
            />
          </div>

          <div>
            <label
              htmlFor={parentTaskId ? `sub-priority-${parentTaskId}` : "new-task-priority"}
              className="mb-1 block text-[12px] font-medium text-[var(--fg-secondary)]"
            >
              Priority
            </label>
            <select
              id={parentTaskId ? `sub-priority-${parentTaskId}` : "new-task-priority"}
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
              disabled={submitting}
              className="flex h-10 w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[14px] text-[var(--fg-primary)]"
            >
              {TASK_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor={parentTaskId ? `sub-due-${parentTaskId}` : "new-task-due"}
              className="mb-1 block text-[12px] font-medium text-[var(--fg-secondary)]"
            >
              Due date &amp; time
            </label>
            <Input
              id={parentTaskId ? `sub-due-${parentTaskId}` : "new-task-due"}
              type="datetime-local"
              value={dueLocal}
              onChange={(e) => {
                setDueLocal(e.target.value);
                if (e.target.value) setDueExpression("");
              }}
              disabled={submitting}
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor={parentTaskId ? `sub-due-expr-${parentTaskId}` : "new-task-due-expr"}
              className="mb-1 block text-[12px] font-medium text-[var(--fg-secondary)]"
            >
              Or natural due phrase (optional)
            </label>
            <Input
              id={parentTaskId ? `sub-due-expr-${parentTaskId}` : "new-task-due-expr"}
              value={dueExpression}
              onChange={(e) => {
                setDueExpression(e.target.value);
                if (e.target.value.trim()) setDueLocal("");
              }}
              placeholder="e.g. tomorrow 9am, next Friday"
              maxLength={128}
              disabled={submitting}
            />
          </div>
        </div>
      ) : null}

      {errorMsg ? <Alert variant="destructive">{errorMsg}</Alert> : null}
    </form>
  );
}
