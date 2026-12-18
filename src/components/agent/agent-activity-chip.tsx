"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import type { StreamExecutionPhase } from "@/lib/frontend/chat/stream-client";
import type { AgentActivityEventDataDto } from "@/lib/frontend/types";

const PHASE_META: Record<
  StreamExecutionPhase,
  {
    readonly label: string;
    readonly variant: "neutral" | "primary" | "success" | "warning" | "danger" | "info";
    readonly busy: boolean;
  }
> = {
  idle: { label: "Ready", variant: "neutral", busy: false },
  thinking: { label: "Thinking", variant: "info", busy: true },
  executing: { label: "Executing tools", variant: "primary", busy: true },
  awaiting_confirmation: { label: "Awaiting confirmation", variant: "warning", busy: false },
  completed: { label: "Completed", variant: "success", busy: false },
  partially_completed: { label: "Partially completed", variant: "warning", busy: false },
  failed: { label: "Failed", variant: "danger", busy: false },
};

export interface AgentActivityChipProps {
  readonly phase: StreamExecutionPhase;
  readonly activities: readonly AgentActivityEventDataDto[];
}

export function AgentActivityChip({ phase, activities }: AgentActivityChipProps) {
  const [expanded, setExpanded] = useState(false);
  const meta = PHASE_META[phase];

  if (phase === "idle" && activities.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={meta.variant} className="gap-1.5">
          {meta.busy ? <Spinner className="size-3" /> : null}
          <span>{meta.label}</span>
        </Badge>

        {activities.length > 0 ? (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--fg-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)] cursor-pointer"
          >
            <span>
              {activities.length} trace step{activities.length === 1 ? "" : "s"}
            </span>
            {expanded ? (
              <ChevronUp className="size-3" aria-hidden="true" />
            ) : (
              <ChevronDown className="size-3" aria-hidden="true" />
            )}
          </button>
        ) : null}
      </div>

      {expanded && activities.length > 0 ? (
        <ol className="flex flex-col gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-2 text-[11px] text-[var(--fg-secondary)]">
          {activities.map((ev) => (
            <li
              key={`${ev.runId}-${ev.sequence}`}
              className="flex items-start justify-between gap-2"
            >
              <span>
                <strong className="font-medium text-[var(--fg-primary)]">{ev.agentId}</strong>:{" "}
                {ev.summary}
              </span>
              <span className="shrink-0 font-mono text-[10px] text-[var(--fg-muted)]">
                #{ev.sequence}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
