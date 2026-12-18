"use client";

import { Columns2, ListTodo, Sparkles } from "lucide-react";
import { cn } from "@/lib/frontend/cn";
import { useWorkspaceMode, type WorkspaceMode } from "@/lib/frontend/workspace-mode";

const MODES: readonly {
  readonly id: WorkspaceMode;
  readonly label: string;
  readonly icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "traditional", label: "Traditional", icon: ListTodo },
  { id: "split", label: "Split", icon: Columns2 },
  { id: "agentic", label: "Agentic", icon: Sparkles },
];

export function ModeToggle() {
  const { mode, setMode } = useWorkspaceMode();

  return (
    <div
      role="radiogroup"
      aria-label="Workspace mode"
      className="inline-flex items-center rounded-[8px] bg-[var(--bg-subtle)] p-[3px]"
    >
      {MODES.map((item) => {
        const Icon = item.icon;
        const active = mode === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => setMode(item.id)}
            className={cn(
              "inline-flex min-h-[30px] cursor-pointer items-center gap-1.5 rounded-[6px] px-2.5 py-1 text-[11px] font-medium transition-[background-color,color,box-shadow,transform] duration-150 active:scale-95",
              active
                ? "bg-[var(--bg-surface)] text-[var(--fg-primary)] shadow-[var(--elev-1)]"
                : "text-[var(--fg-muted)] hover:text-[var(--fg-primary)]",
            )}
          >
            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
