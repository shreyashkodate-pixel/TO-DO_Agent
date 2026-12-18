"use client";

import React from "react";
import dynamic from "next/dynamic";
import { MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWorkspaceMode } from "@/lib/frontend/workspace-mode";

const LazyFloatingAssistantPanel = dynamic(
  () => import("./floating-assistant-panel").then((mod) => mod.FloatingAssistantPanel),
  { ssr: false, loading: () => null },
);

export interface FloatingAssistantProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly pendingPrompt: string | null;
  readonly onPendingPromptConsumed: () => void;
  readonly hideTrigger?: boolean;
  readonly renderAssistantAudioControls?: (text: string) => React.ReactNode;
  readonly renderVoiceInputControls?: (
    onTranscriptAccepted: (text: string) => void,
  ) => React.ReactNode;
}

export function FloatingAssistant({
  open,
  onOpenChange,
  pendingPrompt,
  onPendingPromptConsumed,
  hideTrigger = false,
  renderAssistantAudioControls,
  renderVoiceInputControls,
}: FloatingAssistantProps) {
  const { mode } = useWorkspaceMode();

  if (mode !== "traditional") {
    return null;
  }

  if (!open && hideTrigger) {
    return null;
  }

  return (
    <div className="fixed right-4 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-40 md:right-6 md:bottom-6">
      {open ? (
        <LazyFloatingAssistantPanel
          onOpenChange={onOpenChange}
          pendingPrompt={pendingPrompt}
          onPendingPromptConsumed={onPendingPromptConsumed}
          renderAssistantAudioControls={renderAssistantAudioControls}
          renderVoiceInputControls={renderVoiceInputControls}
        />
      ) : (
        <Button
          type="button"
          size="touch"
          onClick={() => onOpenChange(true)}
          aria-label="Open Karya Assistant"
          className="hidden rounded-full shadow-[var(--elev-3)] md:inline-flex"
        >
          <MessageSquare aria-hidden="true" />
          <span>Assistant</span>
        </Button>
      )}
    </div>
  );
}
