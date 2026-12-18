"use client";

import React from "react";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { useDensity } from "@/lib/frontend/density";
import { useSensory } from "@/lib/frontend/sensory";
import { cn } from "@/lib/frontend/cn";

function DensitySelectorRow() {
  const { density, setDensity } = useDensity();

  return (
    <div className="mt-1 border-t border-[var(--border-hairline)] pt-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div>
          <p className="text-[12px] font-medium text-[var(--fg-primary)]">Layout Density</p>
          <p className="text-[11px] text-[var(--fg-muted)]">Adjust task row height and spacing</p>
        </div>
        <div
          role="radiogroup"
          aria-label="Layout density"
          className="inline-flex items-center rounded-[8px] bg-[var(--bg-subtle)] p-[3px]"
        >
          {(["comfortable", "compact"] as const).map((option) => {
            const active = density === option;
            return (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setDensity(option)}
                className={cn(
                  "min-h-[28px] cursor-pointer rounded-[6px] px-2.5 text-[11px] font-medium capitalize transition-[background-color,color,box-shadow] duration-150",
                  active
                    ? "bg-[var(--bg-surface)] text-[var(--fg-primary)] shadow-[var(--elev-1)]"
                    : "text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]",
                )}
              >
                {option}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function SensorySettingsForm({ showDensity = false }: { readonly showDensity?: boolean }) {
  const { preferences, setSoundEnabled, setHapticEnabled, playUiSound } = useSensory();

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-[var(--fg-primary)]">Sensory Feedback</h3>
        <Badge variant="neutral" className="text-[10px]">
          Default Off
        </Badge>
      </div>

      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-[12px] font-medium text-[var(--fg-primary)]">UI Sound Effects</p>
          <p className="text-[11px] text-[var(--fg-muted)]">Subtle synthesized completion cues</p>
        </div>
        <Switch
          checked={preferences.soundEnabled}
          onCheckedChange={(checked) => {
            setSoundEnabled(checked);
            if (checked) {
              window.setTimeout(() => playUiSound("tap"), 0);
            }
          }}
          aria-label="Toggle UI sound effects"
        />
      </div>

      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-[12px] font-medium text-[var(--fg-primary)]">Haptic Feedback</p>
          <p className="text-[11px] text-[var(--fg-muted)]">Vibration pulse on supported devices</p>
        </div>
        <Switch
          checked={preferences.hapticEnabled}
          onCheckedChange={(checked) => setHapticEnabled(checked)}
          aria-label="Toggle haptic feedback"
        />
      </div>

      {showDensity ? <DensitySelectorRow /> : null}
    </div>
  );
}
