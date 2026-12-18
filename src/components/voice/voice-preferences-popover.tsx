"use client";

import React from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { VoiceSettingsForm } from "./voice-settings-form";

export function VoicePreferencesPopover() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="sm" aria-label="Voice preferences">
          <SlidersHorizontal aria-hidden="true" />
          <span className="hidden sm:inline">Voice</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <VoiceSettingsForm idPrefix="popover-voice" />
      </PopoverContent>
    </Popover>
  );
}
