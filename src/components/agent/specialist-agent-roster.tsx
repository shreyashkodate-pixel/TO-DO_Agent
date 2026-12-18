"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronUp, Sparkles } from "lucide-react";
import { cn } from "@/lib/frontend/cn";
import type { AgentActivityEventDataDto } from "@/lib/frontend/types";

export interface SpecialistAgentMeta {
  readonly id:
    | "task-agent"
    | "planning-agent"
    | "priority-agent"
    | "reminder-agent"
    | "productivity-agent"
    | "habit-agent"
    | "research-agent"
    | "memory-agent";
  readonly name: string;
  readonly roleLabel: string;
  readonly description: string;
  readonly samplePrompt: string | null;
  readonly pastelBg: string;
  readonly pastelFg: string;
  readonly availableInP0: boolean;
}

export const SPECIALIST_AGENTS: readonly SpecialistAgentMeta[] = [
  {
    id: "task-agent",
    name: "Task Agent",
    roleLabel: "Active",
    description:
      "Create, list, update, complete, reopen, restore, and request confirmation for task deletion.",
    samplePrompt: "Show my pending tasks for today",
    pastelBg: "var(--pastel-cyan-bg)",
    pastelFg: "var(--pastel-cyan-fg)",
    availableInP0: true,
  },
  {
    id: "planning-agent",
    name: "Planning Agent",
    roleLabel: "Proposal",
    description:
      "Analyze due dates and pending tasks to propose daily and weekly schedules without auto-mutating.",
    samplePrompt: "Propose a balanced schedule for my tasks today",
    pastelBg: "var(--pastel-lavender-bg)",
    pastelFg: "var(--pastel-lavender-fg)",
    availableInP0: true,
  },
  {
    id: "priority-agent",
    name: "Priority Agent",
    roleLabel: "Scoped",
    description: "Evaluate urgency and workload to recommend or apply priority-only updates.",
    samplePrompt: "Review and reprioritize my urgent tasks",
    pastelBg: "var(--pastel-yellow-bg)",
    pastelFg: "var(--pastel-yellow-fg)",
    availableInP0: true,
  },
  {
    id: "reminder-agent",
    name: "Reminder Agent",
    roleLabel: "Advisory",
    description:
      "Review upcoming due and scheduled timestamps; durable notifications remain P1 deferred.",
    samplePrompt: "Which tasks have upcoming deadlines soon?",
    pastelBg: "var(--pastel-peach-bg)",
    pastelFg: "var(--pastel-peach-fg)",
    availableInP0: true,
  },
  {
    id: "productivity-agent",
    name: "Productivity Agent",
    roleLabel: "Read-Only",
    description: "Summarize factual task completion and backlog counts from your workspace.",
    samplePrompt: "Summarize my task completion and backlog",
    pastelBg: "var(--pastel-green-bg)",
    pastelFg: "var(--pastel-green-fg)",
    availableInP0: true,
  },
  {
    id: "habit-agent",
    name: "Habit Agent",
    roleLabel: "P1 Deferred",
    description: "Habit tracking and streak logs are deferred to P1 pending habit rule approval.",
    samplePrompt: null,
    pastelBg: "var(--bg-subtle)",
    pastelFg: "var(--fg-secondary)",
    availableInP0: false,
  },
  {
    id: "research-agent",
    name: "Research Agent",
    roleLabel: "Gated",
    description: "External web research is disabled pending provider and data-sharing approval.",
    samplePrompt: null,
    pastelBg: "var(--bg-subtle)",
    pastelFg: "var(--fg-secondary)",
    availableInP0: false,
  },
  {
    id: "memory-agent",
    name: "Memory Agent",
    roleLabel: "P1 Deferred",
    description:
      "Persistent preference memory is deferred to P1; context stays scoped to this conversation.",
    samplePrompt: null,
    pastelBg: "var(--bg-subtle)",
    pastelFg: "var(--fg-secondary)",
    availableInP0: false,
  },
];

export interface SpecialistAgentRosterProps {
  readonly activities?: readonly AgentActivityEventDataDto[];
  readonly compact?: boolean;
  readonly onSelectPrompt?: (prompt: string) => void;
}

export function SpecialistAgentRoster({
  activities = [],
  compact = false,
  onSelectPrompt,
}: SpecialistAgentRosterProps) {
  const [expanded, setExpanded] = useState(!compact);
  const [selectedAgent, setSelectedAgent] = useState<SpecialistAgentMeta | null>(null);

  const activeAgentIds = new Set(activities.map((a) => a.agentId));

  return (
    <section
      aria-label="Specialist agents"
      className="border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-4 py-2"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Sparkles className="size-3.5 shrink-0 text-[var(--fg-secondary)]" aria-hidden="true" />
          <span className="truncate text-[11px] font-semibold tracking-wide text-[var(--fg-secondary)] uppercase">
            8 Specialist Agents
          </span>
          {activeAgentIds.size > 0 ? (
            <span className="rounded-full bg-[var(--pastel-cyan-bg)] px-2 py-0.5 text-[10px] font-medium text-[var(--pastel-cyan-fg)]">
              {activeAgentIds.size} active
            </span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          aria-label={expanded ? "Hide specialist agents" : "Show specialist agents"}
          className="inline-flex min-h-[28px] cursor-pointer items-center gap-1 rounded-md px-2 text-[11px] font-medium text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)]"
        >
          <span>{expanded ? "Hide" : "Show"}</span>
          {expanded ? (
            <ChevronUp className="size-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="size-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {expanded ? (
        <div className="mt-2 flex flex-col gap-2">
          <div
            className="flex flex-wrap gap-1.5"
            role="list"
            aria-label="Specialist agent directory"
          >
            {SPECIALIST_AGENTS.map((agent) => {
              const isActive = activeAgentIds.has(agent.id);
              const isSelected = selectedAgent?.id === agent.id;
              return (
                <div key={agent.id} role="listitem">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedAgent(isSelected ? null : agent);
                      if (agent.availableInP0 && agent.samplePrompt && onSelectPrompt) {
                        onSelectPrompt(agent.samplePrompt);
                      }
                    }}
                    title={agent.description}
                    style={{
                      backgroundColor: agent.pastelBg,
                      color: agent.pastelFg,
                    }}
                    className={cn(
                      "inline-flex min-h-[28px] cursor-pointer items-center gap-1.5 rounded-[7px] border px-2 py-1 text-[11px] font-medium transition-[box-shadow,transform] duration-150",
                      isActive
                        ? "border-[var(--fg-primary)] ring-1 ring-[var(--fg-primary)]/20"
                        : isSelected
                          ? "border-[var(--border-strong)]"
                          : agent.availableInP0
                            ? "border-transparent hover:border-[var(--border-strong)]"
                            : "border-dashed border-[var(--border-strong)]",
                    )}
                  >
                    {isActive ? (
                      <span
                        className="size-1.5 shrink-0 rounded-full bg-current"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span>{agent.name}</span>
                    <span className="text-[10px]">· {agent.roleLabel}</span>
                  </button>
                </div>
              );
            })}
          </div>

          {selectedAgent ? (
            <p className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] text-[var(--fg-secondary)]">
              <strong className="font-semibold text-[var(--fg-primary)]">
                {selectedAgent.name}:
              </strong>{" "}
              {selectedAgent.description}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
