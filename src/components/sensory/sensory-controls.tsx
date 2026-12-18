"use client";

import { Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useSensory } from "@/lib/frontend/sensory";
import { SensorySettingsForm } from "./sensory-settings-form";

export function SensoryControls() {
  const { preferences } = useSensory();
  const anyEnabled = preferences.soundEnabled || preferences.hapticEnabled;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label="Sound and haptic preferences">
          {anyEnabled ? (
            <Volume2 className="size-4 text-[var(--accent-primary)]" aria-hidden="true" />
          ) : (
            <VolumeX className="size-4 text-[var(--fg-muted)]" aria-hidden="true" />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <SensorySettingsForm />
      </PopoverContent>
    </Popover>
  );
}
