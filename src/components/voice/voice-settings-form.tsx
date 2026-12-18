"use client";

import React from "react";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { useVoice } from "@/lib/frontend/voice/preferences";
import type { VoiceOutputLanguageSetting } from "@/lib/frontend/voice/types";

export function VoiceSettingsForm({ idPrefix = "voice" }: { readonly idPrefix?: string }) {
  const { preferences, updatePreferences, recognitionAdapter, synthesisAdapter } = useVoice();

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-[var(--fg-primary)]">Voice Settings</h3>
        <Badge variant="neutral" className="text-[10px]">
          {recognitionAdapter.kind === "mock" || synthesisAdapter.kind === "mock"
            ? "Mock Adapter"
            : "Gemini Voice"}
        </Badge>
      </div>

      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-[12px] font-medium text-[var(--fg-primary)]">Auto-send dictation</p>
          <p className="text-[11px] text-[var(--fg-muted)]">
            Off by default so you can review transcripts
          </p>
        </div>
        <Switch
          checked={preferences.autoSend}
          onCheckedChange={(checked) => updatePreferences({ autoSend: checked })}
          aria-label="Toggle auto-send dictation"
        />
      </div>

      <div>
        <label
          htmlFor={`${idPrefix}-output-lang`}
          className="mb-1 block text-[12px] font-medium text-[var(--fg-primary)]"
        >
          Response voice language
        </label>
        <select
          id={`${idPrefix}-output-lang`}
          value={preferences.outputLanguageMode}
          onChange={(e) =>
            updatePreferences({
              outputLanguageMode: e.target.value as VoiceOutputLanguageSetting,
            })
          }
          className="h-9 w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[12px] text-[var(--fg-primary)]"
        >
          <option value="match-input">Match conversation language</option>
          <option value="en">English (India)</option>
          <option value="hi">Hindi</option>
          <option value="mr">Marathi</option>
          <option value="hinglish">Hinglish</option>
          <option value="minglish">Minglish</option>
        </select>
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between text-[12px]">
          <label
            htmlFor={`${idPrefix}-rate-range`}
            className="font-medium text-[var(--fg-primary)]"
          >
            Playback speed
          </label>
          <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
            {preferences.speechRate.toFixed(1)}x
          </span>
        </div>
        <input
          id={`${idPrefix}-rate-range`}
          type="range"
          min={0.8}
          max={1.4}
          step={0.1}
          value={preferences.speechRate}
          onChange={(e) => updatePreferences({ speechRate: Number(e.target.value) })}
          className="w-full accent-[var(--accent-primary)]"
        />
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between text-[12px]">
          <label
            htmlFor={`${idPrefix}-volume-range`}
            className="font-medium text-[var(--fg-primary)]"
          >
            Playback volume
          </label>
          <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
            {Math.round(preferences.volume * 100)}%
          </span>
        </div>
        <input
          id={`${idPrefix}-volume-range`}
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={preferences.volume}
          onChange={(e) => updatePreferences({ volume: Number(e.target.value) })}
          className="w-full accent-[var(--accent-primary)]"
        />
      </div>

      <p className="rounded-lg bg-[var(--bg-subtle)] p-2 text-[11px] leading-relaxed text-[var(--fg-secondary)]">
        Uses Gemini neural voice synthesis (/api/voice/tts). Regional neural voice prosody and
        pronunciation remain pending Phase 4 evaluation.
      </p>
    </div>
  );
}
