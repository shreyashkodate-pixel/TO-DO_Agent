"use client";

import React, { createContext, useContext, useMemo, useState } from "react";
import type { StreamedChatSnapshot } from "./stream-client";

export interface ConversationSessionContextValue {
  readonly selectedConversationId: string | null;
  readonly setSelectedConversationId: React.Dispatch<React.SetStateAction<string | null>>;
  readonly draft: string;
  readonly setDraft: React.Dispatch<React.SetStateAction<string>>;
  readonly lastSubmittedPrompt: string | null;
  readonly setLastSubmittedPrompt: React.Dispatch<React.SetStateAction<string | null>>;
  readonly streamingSnapshot: StreamedChatSnapshot | null;
  readonly setStreamingSnapshot: React.Dispatch<React.SetStateAction<StreamedChatSnapshot | null>>;
  readonly isStreaming: boolean;
  readonly setIsStreaming: React.Dispatch<React.SetStateAction<boolean>>;
  readonly triggerAssistant?: (prompt: string) => void;
}

const ConversationSessionContext = createContext<ConversationSessionContextValue | null>(null);

/**
 * Preserves active conversation thread, unsent composer draft, and streaming state
 * across Traditional, Split, and Agentic workspace mode transitions.
 */
export function ConversationSessionProvider({
  children,
  onTriggerAssistant,
}: {
  readonly children: React.ReactNode;
  readonly onTriggerAssistant?: (prompt: string) => void;
}) {
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [lastSubmittedPrompt, setLastSubmittedPrompt] = useState<string | null>(null);
  const [streamingSnapshot, setStreamingSnapshot] = useState<StreamedChatSnapshot | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);

  const value = useMemo<ConversationSessionContextValue>(
    () => ({
      selectedConversationId,
      setSelectedConversationId,
      draft,
      setDraft,
      lastSubmittedPrompt,
      setLastSubmittedPrompt,
      streamingSnapshot,
      setStreamingSnapshot,
      isStreaming,
      setIsStreaming,
      triggerAssistant: onTriggerAssistant,
    }),
    [
      selectedConversationId,
      draft,
      lastSubmittedPrompt,
      streamingSnapshot,
      isStreaming,
      onTriggerAssistant,
    ],
  );

  return (
    <ConversationSessionContext.Provider value={value}>
      {children}
    </ConversationSessionContext.Provider>
  );
}

export function useOptionalConversationSession(): ConversationSessionContextValue | null {
  return useContext(ConversationSessionContext);
}
