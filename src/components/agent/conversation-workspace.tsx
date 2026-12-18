"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, MessageSquarePlus, RefreshCw, Send, Square } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { streamChatTurn, type StreamedChatSnapshot } from "@/lib/frontend/chat/stream-client";
import { cn } from "@/lib/frontend/cn";
import {
  useConversationDetail,
  useConversationsList,
  useCrossModeRevalidation,
} from "@/lib/frontend/hooks/use-conversations";
import { useOptionalConversationSession } from "@/lib/frontend/chat/conversation-session";
import type { MessageDto, PendingActionDto } from "@/lib/frontend/types";
import { detectLanguageAndCodeSwitching } from "@/lib/frontend/voice/language-detector";
import { useOptionalVoice } from "@/lib/frontend/voice/preferences";
import { VoiceInputBar } from "@/components/voice/voice-input-bar";
import { VoicePlaybackControls } from "@/components/voice/voice-playback-controls";
import { VoicePreferencesPopover } from "@/components/voice/voice-preferences-popover";
import { AgentActivityChip } from "./agent-activity-chip";
import { ConfirmationCard } from "./confirmation-card";
import { SpecialistAgentRoster } from "./specialist-agent-roster";
import { ToolExecutionList } from "./tool-execution-card";

export interface ConversationWorkspaceProps {
  readonly compact?: boolean;
  readonly initialPrompt?: string | null;
  readonly onInitialPromptConsumed?: () => void;
  readonly renderAssistantAudioControls?: (text: string) => React.ReactNode;
  readonly renderVoiceInputControls?: (
    onTranscriptAccepted: (text: string) => void,
  ) => React.ReactNode;
}

function extractMessageText(message: MessageDto): string {
  return message.parts
    .filter((p): p is { readonly type: "text"; readonly text: string } => p.type === "text")
    .map((p) => p.text)
    .join("\n");
}

function extractConfirmationsFromMessage(message: MessageDto): readonly PendingActionDto[] {
  const actions: PendingActionDto[] = [];
  for (const part of message.parts) {
    if (part.type !== "tool-result" || !part.result || typeof part.result !== "object") {
      continue;
    }
    const res = part.result as {
      readonly ok?: boolean;
      readonly data?: {
        readonly status?: string;
        readonly action?: PendingActionDto;
      };
    };
    if (res.ok === true && res.data?.status === "confirmation_required" && res.data.action) {
      actions.push(res.data.action);
    }
  }
  return actions;
}

export function ConversationWorkspace({
  compact = false,
  initialPrompt = null,
  onInitialPromptConsumed,
  renderAssistantAudioControls,
  renderVoiceInputControls,
}: ConversationWorkspaceProps) {
  const { revalidateTasksAndConversations } = useCrossModeRevalidation();
  const conversationsQuery = useConversationsList(20);
  const sharedSession = useOptionalConversationSession();
  const [localConversationId, setLocalConversationId] = useState<string | null>(null);
  const [localDraft, setLocalDraft] = useState("");
  const [localSnapshot, setLocalSnapshot] = useState<StreamedChatSnapshot | null>(null);
  const [localStreaming, setLocalStreaming] = useState(false);
  const [localLastPrompt, setLocalLastPrompt] = useState<string | null>(null);
  const [autoScrollPaused, setAutoScrollPaused] = useState(false);

  const selectedConversationId = sharedSession
    ? sharedSession.selectedConversationId
    : localConversationId;
  const setSelectedConversationId = sharedSession
    ? sharedSession.setSelectedConversationId
    : setLocalConversationId;
  const draft = sharedSession ? sharedSession.draft : localDraft;
  const setDraft = sharedSession ? sharedSession.setDraft : setLocalDraft;
  const streamingSnapshot = sharedSession ? sharedSession.streamingSnapshot : localSnapshot;
  const setStreamingSnapshot = sharedSession
    ? sharedSession.setStreamingSnapshot
    : setLocalSnapshot;
  const isStreaming = sharedSession ? sharedSession.isStreaming : localStreaming;
  const setIsStreaming = sharedSession ? sharedSession.setIsStreaming : setLocalStreaming;
  const lastSubmittedPrompt = sharedSession ? sharedSession.lastSubmittedPrompt : localLastPrompt;
  const setLastSubmittedPrompt = sharedSession
    ? sharedSession.setLastSubmittedPrompt
    : setLocalLastPrompt;

  const abortRef = useRef<AbortController | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const voiceCtx = useOptionalVoice();

  const detailQuery = useConversationDetail(selectedConversationId);
  const persistedMessages = React.useMemo(() => {
    const raw = detailQuery.data?.messages ?? [];
    return [...raw].sort((a, b) => {
      const tDiff = Date.parse(a.createdAt) - Date.parse(b.createdAt);
      if (tDiff !== 0 && !Number.isNaN(tDiff)) {
        return tDiff;
      }
      if (a.role !== b.role) {
        return a.role === "user" ? -1 : 1;
      }
      return a.id.localeCompare(b.id);
    });
  }, [detailQuery.data?.messages]);

  const scrollToBottom = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, []);

  useEffect(() => {
    if (!autoScrollPaused) {
      scrollToBottom();
    }
  }, [persistedMessages.length, streamingSnapshot?.text, autoScrollPaused, scrollToBottom]);

  const handleScrollerScroll = () => {
    const el = scrollerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setAutoScrollPaused(distanceFromBottom > 48);
  };

  const sendMessageText = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || isStreaming) {
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsStreaming(true);
      setAutoScrollPaused(false);
      setLastSubmittedPrompt(trimmed);
      setDraft("");
      if (voiceCtx) {
        const detected = detectLanguageAndCodeSwitching(trimmed);
        voiceCtx.setLastDetectedInputLanguage(detected.language);
      }

      const requestId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `req-${Date.now()}`;

      const finalSnapshot = await streamChatTurn({
        conversationId: selectedConversationId,
        message: trimmed,
        clientRequestId: requestId,
        signal: controller.signal,
        onConversationId: (cid) => {
          setSelectedConversationId((prev) => prev ?? cid);
        },
        onUpdate: (snap) => {
          setStreamingSnapshot(snap);
        },
      });

      setIsStreaming(false);
      if (abortRef.current === controller) {
        abortRef.current = null;
      }

      await revalidateTasksAndConversations();

      if (finalSnapshot.phase === "completed" || finalSnapshot.confirmations.length > 0) {
        // Reload server conversation history, then clear live snapshot to prevent duplicate rendering
        const updated = await detailQuery.mutate();
        if (
          updated &&
          updated.messages.length > 0 &&
          !finalSnapshot.error &&
          !finalSnapshot.aborted
        ) {
          setStreamingSnapshot(null);
        }
      }
    },
    [
      detailQuery,
      isStreaming,
      revalidateTasksAndConversations,
      selectedConversationId,
      setDraft,
      setIsStreaming,
      setLastSubmittedPrompt,
      setSelectedConversationId,
      setStreamingSnapshot,
      voiceCtx,
    ],
  );

  useEffect(() => {
    if (initialPrompt && initialPrompt.trim().length > 0 && !isStreaming) {
      const prompt = initialPrompt;
      onInitialPromptConsumed?.();
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void sendMessageText(prompt);
    }
  }, [initialPrompt, isStreaming, onInitialPromptConsumed, sendMessageText]);

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleNewConversation = () => {
    abortRef.current?.abort();
    setSelectedConversationId(null);
    setStreamingSnapshot(null);
    setLastSubmittedPrompt(null);
  };

  const handleRetry = () => {
    if (!lastSubmittedPrompt || isStreaming) return;
    void sendMessageText(lastSubmittedPrompt);
  };

  const showLiveSnapshot =
    streamingSnapshot !== null &&
    (isStreaming ||
      streamingSnapshot.error !== null ||
      streamingSnapshot.aborted ||
      persistedMessages.length === 0);

  return (
    <div
      className={cn(
        "flex flex-col overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]",
        compact ? "h-[480px]" : "min-h-[540px] flex-1",
      )}
    >
      {/* Header & Conversation Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="truncate text-[14px] font-semibold text-[var(--fg-primary)]">Ask Karya</h2>
          {selectedConversationId ? (
            <Badge variant="neutral" className="font-mono text-[10px] tabular-nums">
              {selectedConversationId.slice(0, 8)}
            </Badge>
          ) : (
            <Badge variant="info">New Thread</Badge>
          )}
        </div>

        <div className="flex items-center gap-2">
          {!compact && conversationsQuery.data && conversationsQuery.data.items.length > 0 ? (
            <select
              aria-label="Select conversation history"
              value={selectedConversationId ?? ""}
              onChange={(e) => {
                setStreamingSnapshot(null);
                setSelectedConversationId(e.target.value || null);
              }}
              className="h-8 max-w-[180px] rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[12px] text-[var(--fg-primary)]"
            >
              <option value="">New conversation</option>
              {conversationsQuery.data.items.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title ?? `Thread ${c.id.slice(0, 8)}`}
                </option>
              ))}
            </select>
          ) : null}

          {!compact && voiceCtx ? <VoicePreferencesPopover /> : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleNewConversation}
            aria-label="Start new conversation"
          >
            <MessageSquarePlus aria-hidden="true" />
            <span className="hidden sm:inline">New</span>
          </Button>
        </div>
      </div>

      {/* Eight Specialist Agents Directory */}
      <SpecialistAgentRoster
        activities={streamingSnapshot?.activities ?? []}
        compact={compact}
        onSelectPrompt={(sample) => {
          setDraft(sample);
          composerRef.current?.focus();
        }}
      />

      {/* Message Scroller (isolated from outer smooth scrolling) */}
      <div
        ref={scrollerRef}
        data-lenis-prevent=""
        onScroll={handleScrollerScroll}
        className="relative flex flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-4 py-3"
        aria-live="polite"
      >
        {detailQuery.isLoading && persistedMessages.length === 0 ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-12 w-3/4 rounded-xl" />
            <Skeleton className="h-16 w-4/5 self-end rounded-xl" />
          </div>
        ) : detailQuery.error ? (
          <Alert variant="warning" title="Conversation unavailable">
            {detailQuery.error.message}
          </Alert>
        ) : persistedMessages.length === 0 && !showLiveSnapshot ? (
          <EmptyState
            title="Delegate work in plain language"
            description="Ask Karya to organize today's schedule, reprioritize pending tasks, add subtasks, or review upcoming deadlines."
          />
        ) : (
          <>
            {persistedMessages.map((msg) => {
              const text = extractMessageText(msg);
              const confirmations = extractConfirmationsFromMessage(msg);
              const isUser = msg.role === "user";

              return (
                <div
                  key={msg.id}
                  className={cn(
                    "flex max-w-[88%] flex-col gap-2 rounded-2xl px-3.5 py-2.5 text-[14px] leading-relaxed",
                    isUser
                      ? "self-end bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]"
                      : "self-start border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--fg-primary)]",
                  )}
                >
                  {text ? <p className="whitespace-pre-wrap">{text}</p> : null}
                  {!isUser && text ? (
                    renderAssistantAudioControls ? (
                      renderAssistantAudioControls(text)
                    ) : voiceCtx ? (
                      <VoicePlaybackControls text={text} />
                    ) : null
                  ) : null}
                  {confirmations.map((action) => (
                    <ConfirmationCard
                      key={action.id}
                      action={action}
                      onResolved={() => void detailQuery.mutate()}
                    />
                  ))}
                </div>
              );
            })}

            {showLiveSnapshot && streamingSnapshot ? (
              <div className="flex max-w-[92%] flex-col gap-2.5 self-start rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-3 shadow-[var(--elev-1)]">
                <AgentActivityChip
                  phase={streamingSnapshot.phase}
                  activities={streamingSnapshot.activities}
                />

                <ToolExecutionList events={streamingSnapshot.tools} />

                {streamingSnapshot.text ? (
                  <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-[var(--fg-primary)]">
                    {streamingSnapshot.text}
                  </p>
                ) : null}

                {streamingSnapshot.text && !isStreaming ? (
                  renderAssistantAudioControls ? (
                    renderAssistantAudioControls(streamingSnapshot.text)
                  ) : voiceCtx ? (
                    <VoicePlaybackControls text={streamingSnapshot.text} />
                  ) : null
                ) : null}

                {streamingSnapshot.aborted ? (
                  <Alert variant="info" title="Generation stopped">
                    Partial response preserved. You can retry or send a follow-up instruction.
                  </Alert>
                ) : null}

                {streamingSnapshot.error ? (
                  <Alert variant="destructive" title="Assistant request failed">
                    <div className="flex flex-col gap-2">
                      <span>{streamingSnapshot.error.message}</span>
                      {lastSubmittedPrompt ? (
                        <div>
                          <Button type="button" size="sm" variant="outline" onClick={handleRetry}>
                            <RefreshCw aria-hidden="true" />
                            <span>Retry</span>
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  </Alert>
                ) : null}

                {streamingSnapshot.confirmations.map((action) => (
                  <ConfirmationCard
                    key={action.id}
                    action={action}
                    onResolved={() => void detailQuery.mutate()}
                  />
                ))}
              </div>
            ) : null}
          </>
        )}

        {autoScrollPaused ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => {
              setAutoScrollPaused(false);
              scrollToBottom();
            }}
            className="sticky bottom-2 self-center rounded-full shadow-[var(--elev-2)]"
          >
            <ArrowDown aria-hidden="true" />
            <span>Jump to latest</span>
          </Button>
        ) : null}
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessageText(draft);
        }}
        className="flex flex-col gap-2 border-t border-[var(--border-hairline)] p-3"
      >
        {renderVoiceInputControls ? (
          renderVoiceInputControls((transcript) => setDraft(transcript))
        ) : voiceCtx ? (
          <VoiceInputBar
            onTranscriptReady={(transcript) => setDraft(transcript)}
            onSendTranscript={(transcript) => void sendMessageText(transcript)}
          />
        ) : null}

        <div className="flex items-end gap-2">
          <Textarea
            ref={composerRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void sendMessageText(draft);
              }
            }}
            placeholder="Ask Karya to plan, prioritize, or create tasks… (⌘Enter to send)"
            aria-label="Message Karya Assistant"
            rows={compact ? 2 : 2}
            disabled={isStreaming}
            className="min-h-[44px] flex-1 resize-none"
          />

          {isStreaming ? (
            <Button
              type="button"
              variant="destructive"
              size="touch"
              onClick={handleStop}
              aria-label="Stop generation"
            >
              <Square aria-hidden="true" />
              <span className="hidden sm:inline">Stop</span>
            </Button>
          ) : (
            <Button
              type="submit"
              size="touch"
              disabled={draft.trim().length === 0}
              aria-label="Send message"
            >
              <Send aria-hidden="true" />
              <span className="hidden sm:inline">Send</span>
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
