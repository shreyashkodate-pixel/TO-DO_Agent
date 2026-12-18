"use client";

import React, { useState } from "react";
import { ArrowUpRight, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useTaskMutations } from "@/lib/frontend/hooks/use-tasks";
import { cn } from "@/lib/frontend/cn";
import {
  LIST_COLOR_SWATCHES,
  SEEDED_STICKY_NOTES,
  type PastelToken,
  type StickyNotePresentation,
} from "@/lib/frontend/v2-presentation-state";

export function StickyWallWorkspace() {
  // Temporary in-memory presentation state only (zero localStorage per PO Section 4)
  const [notes, setNotes] = useState<readonly StickyNotePresentation[]>(SEEDED_STICKY_NOTES);
  const [addingNote, setAddingNote] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newContent, setNewContent] = useState("");
  const [newColor, setNewColor] = useState<PastelToken>("yellow");
  const { createTask } = useTaskMutations();

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = newTitle.trim();
    if (!trimmedTitle) return;
    const swatch = LIST_COLOR_SWATCHES.find((s) => s.id === newColor) ?? LIST_COLOR_SWATCHES[2]!;
    const created: StickyNotePresentation = {
      id: `note-${Date.now()}`,
      title: trimmedTitle,
      content: newContent.trim() || "Quick note",
      color: newColor,
      bgHex: swatch.pillBg,
      fgHex: swatch.pillFg,
      updatedLabel: "Just now",
    };
    setNotes((prev) => [...prev, created]);
    setNewTitle("");
    setNewContent("");
    setAddingNote(false);
  };

  const handlePromoteToTask = async (note: StickyNotePresentation) => {
    const result = await createTask({
      title: note.title,
      description: note.content,
    });
    if (result.ok) {
      toast.success(`Created task "${note.title}"`);
    } else {
      toast.error(result.error.message);
    }
  };

  const handleDeleteNote = (id: string) => {
    setNotes((prev) => prev.filter((n) => n.id !== id));
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-[29px] font-bold tracking-[-0.03em] text-[var(--fg-primary)]">
            Sticky Wall
          </h1>
          <span className="inline-flex h-8 min-w-[32px] items-center justify-center rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-2 text-[16px] font-semibold text-[var(--fg-primary)] tabular-nums">
            {notes.length}
          </span>
        </div>

        <span className="rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-2.5 py-1 text-[11px] text-[var(--fg-muted)]">
          Session preview state · Server persistence pending P1 approval
        </span>
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {notes.map((note) => (
          <article
            key={note.id}
            className="flex min-h-[200px] flex-col justify-between rounded-[10px] p-5 shadow-[var(--elev-1)]"
            style={{ backgroundColor: note.bgHex }}
          >
            <div className="flex flex-col gap-2.5">
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-[16px] font-bold text-[var(--fg-primary)]">{note.title}</h2>
                <button
                  type="button"
                  onClick={() => handleDeleteNote(note.id)}
                  aria-label={`Remove note ${note.title}`}
                  className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-[var(--fg-secondary)] transition-colors hover:bg-black/5 hover:text-[var(--fg-primary)]"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </button>
              </div>
              <p className="whitespace-pre-line text-[12.5px] leading-relaxed text-[var(--fg-secondary)]">
                {note.content}
              </p>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-black/8 pt-2.5">
              <span className="text-[11px] text-[var(--fg-secondary)]">{note.updatedLabel}</span>
              <button
                type="button"
                onClick={() => void handlePromoteToTask(note)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-[6px] bg-white/75 px-2.5 py-1 text-[11px] font-semibold text-[var(--fg-primary)] transition-colors hover:bg-white"
              >
                <span>Turn into task</span>
                <ArrowUpRight className="size-3" aria-hidden="true" />
              </button>
            </div>
          </article>
        ))}

        {/* Add Note Card */}
        {addingNote ? (
          <form
            onSubmit={handleAddNote}
            className="flex min-h-[200px] flex-col gap-2.5 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] p-4"
          >
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Note title…"
              aria-label="Note title"
              autoFocus
              className="h-8 rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[13px] font-medium text-[var(--fg-primary)]"
            />
            <textarea
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="Write a note…"
              aria-label="Note content"
              rows={3}
              className="flex-1 resize-none rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2.5 text-[12px] text-[var(--fg-primary)]"
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {LIST_COLOR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch.id}
                    type="button"
                    aria-label={`Select ${swatch.label} note color`}
                    onClick={() => setNewColor(swatch.id)}
                    className={cn(
                      "size-4 cursor-pointer rounded-[4px]",
                      newColor === swatch.id && "ring-2 ring-[var(--accent-primary)] ring-offset-1",
                    )}
                    style={{ backgroundColor: swatch.pillBg }}
                  />
                ))}
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setAddingNote(false)}
                  className="cursor-pointer rounded px-2 py-1 text-[11px] text-[var(--fg-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="cursor-pointer rounded bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-medium text-white"
                >
                  Add
                </button>
              </div>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setAddingNote(true)}
            aria-label="Add sticky note"
            className="flex min-h-[200px] cursor-pointer items-center justify-center rounded-[10px] bg-[var(--bg-subtle)] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--border-hairline)] hover:text-[var(--fg-primary)]"
          >
            <Plus className="size-8 stroke-[1.5]" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
