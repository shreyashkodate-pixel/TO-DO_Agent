"use client";

import React, { useState } from "react";
import { ArrowUpRight, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/frontend/cn";
import { useOrganizationMutations, useStickyNotes } from "@/lib/frontend/hooks/use-organization";
import { useTaskMutations } from "@/lib/frontend/hooks/use-tasks";
import type { PastelColorTokenDto, StickyNoteDto } from "@/lib/frontend/types";
import { LIST_COLOR_SWATCHES } from "@/lib/frontend/v2-presentation-state";

export function StickyWallWorkspace() {
  const { data: notes = [], error, isLoading } = useStickyNotes();
  const { createStickyNote, updateStickyNote, deleteStickyNote } = useOrganizationMutations();
  const { createTask } = useTaskMutations();

  const [addingNote, setAddingNote] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newContent, setNewContent] = useState("");
  const [newColor, setNewColor] = useState<PastelColorTokenDto>("yellow");
  const [submitting, setSubmitting] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = newTitle.trim();
    if (!trimmedTitle || submitting) return;
    setSubmitting(true);
    try {
      await createStickyNote({
        title: trimmedTitle,
        content: newContent.trim(),
        color: newColor,
      });
      setNewTitle("");
      setNewContent("");
      setAddingNote(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create sticky note.");
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (note: StickyNoteDto) => {
    setEditingId(note.id);
    setEditTitle(note.title);
    setEditContent(note.content);
  };

  const handleSaveEdit = async (e: React.FormEvent, noteId: string) => {
    e.preventDefault();
    const trimmedTitle = editTitle.trim();
    if (!trimmedTitle || submitting) return;
    setSubmitting(true);
    try {
      await updateStickyNote(noteId, {
        title: trimmedTitle,
        content: editContent.trim(),
      });
      setEditingId(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update sticky note.");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePromoteToTask = async (note: StickyNoteDto) => {
    const result = await createTask({
      title: note.title,
      description: note.content || null,
    });
    if (result.ok) {
      toast.success(`Created task "${note.title}"`);
    } else {
      toast.error(result.error.message);
    }
  };

  const handleDeleteNote = async (id: string) => {
    try {
      await deleteStickyNote(id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove sticky note.");
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-[29px] font-bold tracking-[-0.03em] text-[var(--fg-primary)]">
            Sticky Wall
          </h1>
          {!isLoading ? (
            <span className="inline-flex h-8 min-w-[32px] items-center justify-center rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-2 text-[16px] font-semibold text-[var(--fg-primary)] tabular-nums">
              {notes.length}
            </span>
          ) : null}
        </div>
      </header>

      {error ? (
        <Alert variant="destructive" title="Could not load sticky notes">
          {error.message}
        </Alert>
      ) : null}

      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
          <Skeleton className="h-[200px] w-full rounded-[10px]" />
          <Skeleton className="h-[200px] w-full rounded-[10px]" />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {notes.map((note) => {
            const swatch =
              LIST_COLOR_SWATCHES.find((s) => s.id === note.color) ?? LIST_COLOR_SWATCHES[2]!;
            const isEditing = editingId === note.id;

            return (
              <article
                key={note.id}
                className="flex min-h-[200px] flex-col justify-between rounded-[10px] p-5 shadow-[var(--elev-1)]"
                style={{ backgroundColor: swatch.pillBg }}
              >
                {isEditing ? (
                  <form
                    onSubmit={(e) => void handleSaveEdit(e, note.id)}
                    className="flex flex-1 flex-col gap-2"
                  >
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      aria-label="Edit note title"
                      required
                      className="h-8 rounded-[6px] border border-[var(--border-hairline)] bg-white/80 px-2.5 text-[14px] font-semibold text-[var(--fg-primary)]"
                    />
                    <textarea
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      aria-label="Edit note content"
                      rows={4}
                      className="flex-1 resize-none rounded-[6px] border border-[var(--border-hairline)] bg-white/80 p-2 text-[12.5px] text-[var(--fg-secondary)]"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="cursor-pointer rounded-[6px] border border-[var(--border-hairline)] bg-white/80 px-2.5 py-1 text-[11px] text-[var(--fg-secondary)]"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="cursor-pointer rounded-[6px] bg-[var(--accent-yellow)] px-2.5 py-1 text-[11px] font-semibold text-[var(--fg-primary)]"
                      >
                        Save
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="flex flex-col gap-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="text-[16px] font-bold text-[var(--fg-primary)]">
                          {note.title}
                        </h2>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => startEdit(note)}
                            aria-label={`Edit note ${note.title}`}
                            className="flex size-7 cursor-pointer items-center justify-center rounded-[6px] text-[var(--fg-secondary)] transition-colors hover:bg-black/5 hover:text-[var(--fg-primary)]"
                          >
                            <Pencil className="size-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteNote(note.id)}
                            aria-label={`Remove note ${note.title}`}
                            className="flex size-7 cursor-pointer items-center justify-center rounded-[6px] text-[var(--fg-secondary)] transition-colors hover:bg-black/5 hover:text-[var(--fg-primary)]"
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      <p className="whitespace-pre-line text-[12.5px] leading-relaxed text-[var(--fg-secondary)]">
                        {note.content}
                      </p>
                    </div>

                    <div className="mt-4 flex items-center justify-between pt-2">
                      <span className="text-[11px] text-[var(--fg-muted)]">Saved</span>
                      <button
                        type="button"
                        onClick={() => void handlePromoteToTask(note)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-[6px] bg-white/70 px-2.5 py-1 text-[11px] font-semibold text-[var(--fg-primary)] transition-colors hover:bg-white"
                      >
                        Turn into task
                        <ArrowUpRight className="size-3" aria-hidden="true" />
                      </button>
                    </div>
                  </>
                )}
              </article>
            );
          })}

          {addingNote ? (
            <form
              onSubmit={(e) => void handleAddNote(e)}
              className="flex min-h-[200px] flex-col gap-2.5 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] p-5"
            >
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Note title…"
                aria-label="New sticky note title"
                autoFocus
                required
                className="h-8 rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[13px] font-medium text-[var(--fg-primary)]"
              />
              <textarea
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                placeholder="Write a note…"
                aria-label="New sticky note content"
                rows={3}
                className="flex-1 resize-none rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2.5 text-[12.5px] text-[var(--fg-primary)]"
              />
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  {LIST_COLOR_SWATCHES.slice(0, 5).map((sw) => (
                    <button
                      key={sw.id}
                      type="button"
                      onClick={() => setNewColor(sw.id)}
                      aria-label={`Select ${sw.label} note color`}
                      aria-pressed={newColor === sw.id}
                      className={cn(
                        "size-5 cursor-pointer rounded-[4px] border transition-transform",
                        newColor === sw.id
                          ? "scale-110 border-[var(--fg-primary)]"
                          : "border-transparent",
                      )}
                      style={{ backgroundColor: sw.pillBg }}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAddingNote(false)}
                    className="cursor-pointer rounded-[6px] border border-[var(--border-hairline)] px-2.5 py-1 text-[11px] text-[var(--fg-secondary)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="cursor-pointer rounded-[6px] bg-[var(--accent-yellow)] px-2.5 py-1 text-[11px] font-semibold text-[var(--fg-primary)]"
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
              aria-label="Add new sticky note"
              className="flex min-h-[200px] cursor-pointer items-center justify-center rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-sidebar)] hover:text-[var(--fg-primary)]"
            >
              <Plus className="size-10" strokeWidth={1.5} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
