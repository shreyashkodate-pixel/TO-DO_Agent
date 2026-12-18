"use client";

import { AlertCircle, CheckCircle2, Wrench } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import type { ToolLifecycleEventDataDto } from "@/lib/frontend/types";

interface MergedToolInvocation {
  readonly key: string;
  readonly toolId: string;
  readonly agentId: string;
  readonly stepIndex: number;
  readonly status: "running" | "completed" | "failed";
  readonly durationMs?: number;
  readonly errorCode?: string;
  readonly summary: string;
}

function consolidateTools(
  events: readonly ToolLifecycleEventDataDto[],
): readonly MergedToolInvocation[] {
  const byKey = new Map<string, MergedToolInvocation>();
  for (const ev of events) {
    const key = `${ev.runId}:${ev.stepIndex}:${ev.toolId}`;
    const status =
      ev.eventType === "tool.failed" || ev.ok === false
        ? "failed"
        : ev.eventType === "tool.completed"
          ? "completed"
          : "running";
    byKey.set(key, {
      key,
      toolId: ev.toolId,
      agentId: ev.agentId,
      stepIndex: ev.stepIndex,
      status,
      durationMs: ev.durationMs,
      errorCode: ev.errorCode,
      summary: ev.summary,
    });
  }
  return [...byKey.values()];
}

export function ToolExecutionList({
  events,
}: {
  readonly events: readonly ToolLifecycleEventDataDto[];
}) {
  const items = consolidateTools(events);
  if (items.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-1.5" aria-label="Tool executions">
      {items.map((item) => (
        <div
          key={item.key}
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-2 text-[12px]"
        >
          <div className="flex min-w-0 items-center gap-2">
            {item.status === "running" ? (
              <Spinner className="size-3.5 text-[var(--accent-primary)]" />
            ) : item.status === "failed" ? (
              <AlertCircle
                className="size-3.5 shrink-0 text-[var(--status-danger)]"
                aria-hidden="true"
              />
            ) : (
              <CheckCircle2
                className="size-3.5 shrink-0 text-[var(--status-success)]"
                aria-hidden="true"
              />
            )}
            <Wrench className="size-3 shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
            <code className="font-mono text-[11px] font-medium text-[var(--fg-primary)]">
              {item.toolId}
            </code>
            <span className="truncate text-[var(--fg-secondary)]">{item.summary}</span>
          </div>

          <div className="flex items-center gap-1.5">
            {item.errorCode ? <Badge variant="danger">{item.errorCode}</Badge> : null}
            {item.durationMs !== undefined ? (
              <span className="font-mono text-[10px] text-[var(--fg-muted)]">
                {Math.round(item.durationMs)}ms
              </span>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}
