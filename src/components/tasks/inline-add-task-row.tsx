"use client";

import React, { useState } from "react";
import { Plus } from "lucide-react";
import { useTaskMutations } from "@/lib/frontend/hooks/use-tasks";
import type { TaskDto } from "@/lib/frontend/types";

export interface InlineAddTaskRowProps {
  readonly placeholder?: string;
  readonly defaultDueAt?: string | null;
  readonly defaultProjectId?: string | null;
  readonly onCreated?: (task: TaskDto) => void;
}

export function InlineAddTaskRow({
  placeholder = "Add New Task",
  defaultDueAt = null,
  defaultProjectId = null,
  onCreated,
}: InlineAddTaskRowProps) {
  const { createTask } = useTaskMutations();
  const [title, setTitle] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;

    setSubmitting(true);
    setErrorMsg(null);
    const result = await createTask({
      title: trimmed,
      dueAt: defaultDueAt ?? undefined,
      projectId: defaultProjectId ?? undefined,
    });
    setSubmitting(false);

    if (!result.ok) {
      setErrorMsg(result.error.message);
      return;
    }

    setTitle("");
    onCreated?.(result.data);
  };

  return (
    <div className="flex flex-col gap-1">
      <form
        onSubmit={handleSubmit}
        className="flex h-[48px] items-center gap-3 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 transition-colors focus-within:border-[var(--border-strong)]"
      >
        <Plus className="size-4 shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
          maxLength={200}
          disabled={submitting}
          className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)] focus:outline-none"
        />
        {title.trim().length > 0 && (
          <button
            type="submit"
            disabled={submitting}
            className="shrink-0 cursor-pointer rounded-[6px] bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {submitting ? "Adding…" : "Add"}
          </button>
        )}
      </form>
      {errorMsg ? (
        <p role="alert" className="px-1 text-[12px] text-[var(--status-danger)]">
          {errorMsg}
        </p>
      ) : null}
    </div>
  );
}
