"use client";

import React, { useState } from "react";
import { Mic, MicOff, RotateCcw, Send, Square, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  detectLanguageAndCodeSwitching,
  resolveRecognitionLocale,
} from "@/lib/frontend/voice/language-detector";
import { useVoice } from "@/lib/frontend/voice/preferences";
import type {
  RecordingLifecycleState,
  VoiceInputLanguageSetting,
} from "@/lib/frontend/voice/types";

export interface VoiceInputBarProps {
  readonly onTranscriptReady: (text: string) => void;
  readonly onSendTranscript?: (text: string) => void;
}

const LANGUAGE_LABELS: Record<VoiceInputLanguageSetting, string> = {
  auto: "Auto (EN/HI/MR)",
  en: "English",
  hi: "Hindi",
  mr: "Marathi",
  hinglish: "Hinglish",
  minglish: "Minglish",
};

export function VoiceInputBar({ onTranscriptReady, onSendTranscript }: VoiceInputBarProps) {
  const { preferences, updatePreferences, recognitionAdapter, setLastDetectedInputLanguage } =
    useVoice();

  const [lifecycle, setLifecycle] = useState<RecordingLifecycleState>("idle");
  const [interimText, setInterimText] = useState("");
  const [editableTranscript, setEditableTranscript] = useState("");
  const [detectedTag, setDetectedTag] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const startRecording = async () => {
    setErrorMsg(null);
    if (!recognitionAdapter.isSupported) {
      setLifecycle("error");
      setErrorMsg(
        "Voice dictation is unavailable in this browser. You can continue typing your task or prompt normally.",
      );
      return;
    }

    setLifecycle("requesting");
    const permission = await recognitionAdapter.checkPermission();
    if (permission === "denied") {
      setLifecycle("error");
      setErrorMsg(
        "Microphone access is blocked. Allow microphone permission in browser settings or type below.",
      );
      return;
    }

    const locale = resolveRecognitionLocale(preferences.inputLanguage);
    setInterimText("");
    setLifecycle("listening");

    await recognitionAdapter.start({
      lang: locale,
      callbacks: {
        onInterimTranscript: (text) => {
          setInterimText(text);
        },
        onFinalTranscript: (text) => {
          const detected = detectLanguageAndCodeSwitching(text);
          setLastDetectedInputLanguage(detected.language);
          setDetectedTag(detected.language.toUpperCase());
          setInterimText("");
          setEditableTranscript((prev) => (prev ? `${prev} ${text}`.trim() : text));
          setLifecycle("stopped");

          if (preferences.autoSend && onSendTranscript) {
            setEditableTranscript("");
            onSendTranscript(text);
          }
        },
        onError: (_code, message) => {
          setLifecycle("error");
          setErrorMsg(message);
        },
        onEnd: () => {
          setLifecycle((prev) => (prev === "listening" ? "stopped" : prev));
        },
      },
    });
  };

  const stopRecording = () => {
    recognitionAdapter.stop();
    setLifecycle("stopped");
  };

  const cancelRecording = () => {
    recognitionAdapter.abort();
    setInterimText("");
    setEditableTranscript("");
    setErrorMsg(null);
    setLifecycle("idle");
  };

  return (
    <div className="flex flex-col gap-2" aria-label="Voice input controls">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {lifecycle === "listening" ? (
            <>
              <Button
                type="button"
                variant="destructive"
                size="touch"
                onClick={stopRecording}
                aria-label="Stop recording"
              >
                <Square className="size-3.5" aria-hidden="true" />
                <span>Stop</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={cancelRecording}
                aria-label="Cancel voice input"
              >
                <X aria-hidden="true" />
                <span>Cancel</span>
              </Button>
              <Badge variant="danger" className="gap-1.5">
                <span
                  className="size-1.5 rounded-full bg-current motion-safe:animate-pulse"
                  aria-hidden="true"
                />
                <span>Listening…</span>
              </Badge>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                size="touch"
                onClick={() => void startRecording()}
                aria-label="Start voice input"
              >
                {recognitionAdapter.isSupported ? (
                  <Mic className="size-4 text-[var(--accent-primary)]" aria-hidden="true" />
                ) : (
                  <MicOff className="size-4 text-[var(--fg-muted)]" aria-hidden="true" />
                )}
                <span className="text-[12px]">Voice</span>
              </Button>
              <Badge
                variant={
                  lifecycle === "error"
                    ? "danger"
                    : lifecycle === "requesting"
                      ? "info"
                      : editableTranscript.length > 0
                        ? "success"
                        : "neutral"
                }
              >
                {lifecycle === "error"
                  ? "Error"
                  : lifecycle === "requesting"
                    ? "Processing"
                    : editableTranscript.length > 0
                      ? "Ready"
                      : "Idle"}
              </Badge>
            </>
          )}

          {detectedTag ? <Badge variant="info">{detectedTag}</Badge> : null}
        </div>

        <select
          aria-label="Voice input language"
          value={preferences.inputLanguage}
          onChange={(e) =>
            updatePreferences({
              inputLanguage: e.target.value as VoiceInputLanguageSetting,
            })
          }
          className="h-8 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11px] text-[var(--fg-secondary)]"
        >
          {(Object.keys(LANGUAGE_LABELS) as VoiceInputLanguageSetting[]).map((key) => (
            <option key={key} value={key}>
              {LANGUAGE_LABELS[key]}
            </option>
          ))}
        </select>
      </div>

      {lifecycle === "listening" && interimText ? (
        <p
          aria-live="polite"
          className="rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[12px] text-[var(--fg-secondary)]"
        >
          {interimText}
        </p>
      ) : null}

      {errorMsg ? (
        <Alert variant="warning" title="Voice input fallback">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{errorMsg}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void startRecording()}
              aria-label="Retry voice input"
            >
              <RotateCcw aria-hidden="true" />
              <span>Retry</span>
            </Button>
          </div>
        </Alert>
      ) : null}

      {editableTranscript.length > 0 ? (
        <div className="flex flex-col gap-2 rounded-xl border border-[var(--accent-primary)]/30 bg-[var(--bg-subtle)] p-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[var(--fg-secondary)]">
              Review &amp; edit transcript before sending
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={cancelRecording}
              aria-label="Discard transcript"
            >
              Discard
            </Button>
          </div>
          <Textarea
            aria-label="Editable voice transcript"
            value={editableTranscript}
            onChange={(e) => setEditableTranscript(e.target.value)}
            rows={2}
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                onTranscriptReady(editableTranscript.trim());
                setEditableTranscript("");
              }}
            >
              Insert in Editor
            </Button>
            {onSendTranscript ? (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  const clean = editableTranscript.trim();
                  if (!clean) return;
                  setEditableTranscript("");
                  onSendTranscript(clean);
                }}
              >
                <Send aria-hidden="true" />
                <span>Send Transcript</span>
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
