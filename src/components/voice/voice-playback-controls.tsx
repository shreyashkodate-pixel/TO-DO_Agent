"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Pause, Play, RotateCcw, Square, Volume2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { splitIntoSentences } from "@/lib/frontend/voice/adapters";
import { resolveOutputSpeechLocale } from "@/lib/frontend/voice/language-detector";
import { useVoice } from "@/lib/frontend/voice/preferences";
import type { PlaybackLifecycleState } from "@/lib/frontend/voice/types";

export interface VoicePlaybackControlsProps {
  readonly text: string;
}

export function VoicePlaybackControls({ text }: VoicePlaybackControlsProps) {
  const { preferences, synthesisAdapter, lastDetectedInputLanguage } = useVoice();
  const [state, setState] = useState<PlaybackLifecycleState>("idle");
  const [activeSentenceIndex, setActiveSentenceIndex] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const sentences = useMemo(() => splitIntoSentences(text), [text]);
  useEffect(() => {
    return () => {
      synthesisAdapter.stop();
    };
  }, [synthesisAdapter]);
  const localeInfo = useMemo(
    () =>
      resolveOutputSpeechLocale({
        outputSetting: preferences.outputLanguageMode,
        detectedInputLanguage: lastDetectedInputLanguage,
        responseText: text,
      }),
    [preferences.outputLanguageMode, lastDetectedInputLanguage, text],
  );

  const handlePlayOrReplay = () => {
    setErrorMsg(null);
    if (!synthesisAdapter.isSupported) {
      setState("error");
      setErrorMsg("Speech synthesis is unavailable in this browser. Read the text above.");
      return;
    }

    setState("loading");
    synthesisAdapter.speak({
      text,
      sentences,
      bcp47: localeInfo.bcp47,
      rate: preferences.speechRate,
      volume: preferences.volume,
      voiceName: preferences.voiceName,
      callbacks: {
        onStart: () => setState("playing"),
        onSentenceIndex: (idx) => setActiveSentenceIndex(idx),
        onPause: () => setState("paused"),
        onResume: () => setState("playing"),
        onEnd: () => {
          setState("idle");
          setActiveSentenceIndex(null);
        },
        onError: (msg) => {
          setState("error");
          setActiveSentenceIndex(null);
          setErrorMsg(msg);
        },
      },
    });
  };

  const handlePause = () => {
    synthesisAdapter.pause();
    setState("paused");
  };

  const handleResume = () => {
    synthesisAdapter.resume();
    setState("playing");
  };

  const handleStop = () => {
    synthesisAdapter.stop();
    setState("idle");
    setActiveSentenceIndex(null);
  };

  return (
    <div className="flex flex-col gap-1.5 pt-1" aria-label="Voice response playback">
      <div className="flex flex-wrap items-center gap-1.5">
        {state === "idle" || state === "error" ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handlePlayOrReplay}
            aria-label="Listen to response"
          >
            <Volume2 aria-hidden="true" />
            <span>Listen</span>
          </Button>
        ) : state === "playing" ? (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handlePause}
              aria-label="Pause playback"
            >
              <Pause aria-hidden="true" />
              <span>Pause</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handlePlayOrReplay}
              aria-label="Replay playback"
            >
              <RotateCcw aria-hidden="true" />
              <span>Replay</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleStop}
              aria-label="Stop playback"
            >
              <Square aria-hidden="true" />
              <span>Stop</span>
            </Button>
          </>
        ) : state === "paused" ? (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleResume}
              aria-label="Resume playback"
            >
              <Play aria-hidden="true" />
              <span>Resume</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleStop}
              aria-label="Stop playback"
            >
              <Square aria-hidden="true" />
              <span>Stop</span>
            </Button>
          </>
        ) : (
          <Badge variant="info">Loading audio…</Badge>
        )}

        <Badge
          variant={
            state === "playing"
              ? "info"
              : state === "paused"
                ? "warning"
                : state === "error"
                  ? "danger"
                  : "neutral"
          }
          className="text-[10px] capitalize"
        >
          {state}
        </Badge>

        <Badge variant="neutral" className="text-[10px]">
          {localeInfo.bcp47}
        </Badge>
      </div>

      {activeSentenceIndex !== null && sentences[activeSentenceIndex] ? (
        <div className="flex flex-col gap-1">
          <div
            role="progressbar"
            aria-label="Voice playback progress"
            aria-valuemin={1}
            aria-valuemax={sentences.length}
            aria-valuenow={activeSentenceIndex + 1}
            className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]"
          >
            <div
              className="h-full rounded-full bg-[var(--accent-primary)] transition-[width] duration-200"
              style={{
                width: `${Math.round(((activeSentenceIndex + 1) / sentences.length) * 100)}%`,
              }}
            />
          </div>
          <p
            aria-live="polite"
            className="rounded-md bg-[var(--accent-soft)] px-2 py-1 text-[11px] font-medium text-[var(--accent-primary)] tabular-nums"
          >
            Speaking ({activeSentenceIndex + 1}/{sentences.length}):{" "}
            {sentences[activeSentenceIndex]}
          </p>
        </div>
      ) : null}

      {errorMsg ? <Alert variant="warning">{errorMsg}</Alert> : null}
    </div>
  );
}
