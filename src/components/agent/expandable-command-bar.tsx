"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Command } from "cmdk";
import { ArrowRight, Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useTaskMutations } from "@/lib/frontend/hooks/use-tasks";
import { KARYA_NAV_ITEMS } from "@/lib/frontend/navigation";
import { useWorkspaceMode } from "@/lib/frontend/workspace-mode";

export interface ExpandableCommandBarProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onDelegateToAssistant: (prompt: string) => void;
}

export function ExpandableCommandBar({
  open,
  onOpenChange,
  onDelegateToAssistant,
}: ExpandableCommandBarProps) {
  const router = useRouter();
  const { setMode } = useWorkspaceMode();
  const { createTask } = useTaskMutations();
  const [query, setQuery] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onOpenChange, open]);

  const handleNavigate = (href: string) => {
    onOpenChange(false);
    router.push(href);
  };

  const handleQuickCreateFromQuery = async () => {
    const title = query.trim();
    if (!title) return;
    const res = await createTask({ title });
    if (!res.ok) {
      toast.error(res.error.message);
      return;
    }
    toast.success(`Added "${res.data.title}"`);
    setQuery("");
    onOpenChange(false);
  };

  const handleAskAssistant = () => {
    const prompt = query.trim();
    if (!prompt) return;
    setQuery("");
    onOpenChange(false);
    onDelegateToAssistant(prompt);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">Karya Command Bar</DialogTitle>
        <DialogDescription className="sr-only">
          Jump to views, switch workspace mode, create a task, or ask Karya Assistant.
        </DialogDescription>

        <Command className="flex flex-col bg-[var(--bg-surface-elevated)] text-[var(--fg-primary)]">
          <div className="border-b border-[var(--border-hairline)] px-4 py-3">
            <Command.Input
              value={query}
              onValueChange={setQuery}
              placeholder="Jump to view, create task, or ask Karya…"
              className="w-full bg-transparent text-[14px] text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)] focus:outline-none"
            />
          </div>

          <Command.List className="max-h-[320px] overflow-y-auto p-2 text-[13px]">
            <Command.Empty className="px-3 py-6 text-center text-[var(--fg-muted)]">
              No matching commands.
            </Command.Empty>

            {query.trim().length > 0 ? (
              <Command.Group heading="Quick Actions" className="mb-2">
                <Command.Item
                  value={`create:${query}`}
                  onSelect={() => void handleQuickCreateFromQuery()}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 aria-selected:bg-[var(--accent-soft)] aria-selected:text-[var(--accent-primary)]"
                >
                  <Plus className="size-4" aria-hidden="true" />
                  <span>Create task &ldquo;{query.trim()}&rdquo;</span>
                </Command.Item>

                <Command.Item
                  value={`ask:${query}`}
                  onSelect={handleAskAssistant}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 aria-selected:bg-[var(--accent-soft)] aria-selected:text-[var(--accent-primary)]"
                >
                  <Sparkles className="size-4" aria-hidden="true" />
                  <span>Ask Karya Assistant: &ldquo;{query.trim()}&rdquo;</span>
                </Command.Item>
              </Command.Group>
            ) : null}

            <Command.Group heading="Navigation" className="mb-2">
              {KARYA_NAV_ITEMS.map((item) => (
                <Command.Item
                  key={item.id}
                  value={item.label}
                  onSelect={() => handleNavigate(item.href)}
                  className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2 aria-selected:bg-[var(--accent-soft)] aria-selected:text-[var(--accent-primary)]"
                >
                  <span>{item.label}</span>
                  <ArrowRight className="size-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                </Command.Item>
              ))}
            </Command.Group>

            <Command.Group heading="Workspace Mode">
              <Command.Item
                value="Mode Traditional"
                onSelect={() => {
                  setMode("traditional");
                  onOpenChange(false);
                }}
                className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2 aria-selected:bg-[var(--accent-soft)]"
              >
                <span>Switch to Traditional Mode</span>
              </Command.Item>
              <Command.Item
                value="Mode Split"
                onSelect={() => {
                  setMode("split");
                  onOpenChange(false);
                }}
                className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2 aria-selected:bg-[var(--accent-soft)]"
              >
                <span>Switch to Split Mode</span>
              </Command.Item>
              <Command.Item
                value="Mode Agentic"
                onSelect={() => {
                  setMode("agentic");
                  onOpenChange(false);
                }}
                className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2 aria-selected:bg-[var(--accent-soft)]"
              >
                <span>Switch to Agentic Mode</span>
              </Command.Item>
            </Command.Group>
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
