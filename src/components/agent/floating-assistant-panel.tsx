"use client";

import React, { useEffect } from "react";
import dynamic from "next/dynamic";
import { Columns2, Maximize2, X } from "lucide-react";
import { m } from "motion/react";
import { Button } from "@/components/ui/button";
import { useWorkspaceMode } from "@/lib/frontend/workspace-mode";

const LazyConversationWorkspace = dynamic(
  () => import("./conversation-workspace").then((mod) => mod.ConversationWorkspace),
  { ssr: false, loading: () => null },
);

export interface FloatingAssistantPanelProps {
  readonly onOpenChange: (open: boolean) => void;
  readonly pendingPrompt: string | null;
  readonly onPendingPromptConsumed: () => void;
  readonly renderAssistantAudioControls?: (text: string) => React.ReactNode;
  readonly renderVoiceInputControls?: (
    onTranscriptAccepted: (text: string) => void,
  ) => React.ReactNode;
}

export function FloatingAssistantPanel({
  onOpenChange,
  pendingPrompt,
  onPendingPromptConsumed,
  renderAssistantAudioControls,
  renderVoiceInputControls,
}: FloatingAssistantPanelProps) {
  const { setMode } = useWorkspaceMode();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onOpenChange(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onOpenChange]);

  return (
    <m.div
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      role="dialog"
      aria-label="Floating Karya Assistant"
      className="flex w-[min(calc(100vw-2rem),420px)] flex-col gap-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface-elevated)] p-2.5 shadow-[var(--elev-3)]"
    >
      <div className="flex items-center justify-between px-1.5 pt-0.5">
        <span className="text-[12px] font-semibold text-[var(--fg-primary)]">Ask Karya</span>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Dock side-by-side"
            onClick={() => {
              onOpenChange(false);
              setMode("split");
            }}
          >
            <Columns2 className="size-3.5" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Expand to full workspace"
            onClick={() => {
              onOpenChange(false);
              setMode("agentic");
            }}
          >
            <Maximize2 className="size-3.5" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Minimize assistant"
            onClick={() => onOpenChange(false)}
          >
            <X className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>

      <LazyConversationWorkspace
        compact
        initialPrompt={pendingPrompt}
        onInitialPromptConsumed={onPendingPromptConsumed}
        renderAssistantAudioControls={renderAssistantAudioControls}
        renderVoiceInputControls={renderVoiceInputControls}
      />
    </m.div>
  );
}
