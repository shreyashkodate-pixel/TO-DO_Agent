"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
} from "react";

export interface SensoryPreferences {
  readonly soundEnabled: boolean;
  readonly hapticEnabled: boolean;
}

export const DEFAULT_SENSORY_PREFERENCES: SensoryPreferences = {
  soundEnabled: false,
  hapticEnabled: false,
};

const SENSORY_STORAGE_KEY = "karya.sensoryPreferences.v1";
const listeners = new Set<() => void>();

let cachedRaw: string | null = null;
let cachedParsed: SensoryPreferences = DEFAULT_SENSORY_PREFERENCES;

function subscribeSensory(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key === SENSORY_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function getSensorySnapshot(): SensoryPreferences {
  if (typeof window === "undefined") {
    return DEFAULT_SENSORY_PREFERENCES;
  }
  try {
    const raw = window.localStorage.getItem(SENSORY_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_SENSORY_PREFERENCES;
    }
    if (raw === cachedRaw) {
      return cachedParsed;
    }
    const parsed = JSON.parse(raw) as Partial<SensoryPreferences>;
    cachedRaw = raw;
    cachedParsed = {
      soundEnabled: parsed.soundEnabled === true,
      hapticEnabled: parsed.hapticEnabled === true,
    };
    return cachedParsed;
  } catch {
    return DEFAULT_SENSORY_PREFERENCES;
  }
}

export type UiSoundKind = "tap" | "complete" | "notify";
export type HapticKind = "light" | "success";

let sharedAudioCtx: AudioContext | null = null;

function synthesizeTone(kind: UiSoundKind): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === "suspended") {
      void sharedAudioCtx.resume();
    }
    const now = sharedAudioCtx.currentTime;
    const osc = sharedAudioCtx.createOscillator();
    const gain = sharedAudioCtx.createGain();

    if (kind === "complete") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.09);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    } else if (kind === "notify") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(440, now);
      gain.gain.setValueAtTime(0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    } else {
      osc.type = "sine";
      osc.frequency.setValueAtTime(340, now);
      gain.gain.setValueAtTime(0.03, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    }

    osc.connect(gain);
    gain.connect(sharedAudioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  } catch {
    // Gracefully ignore audio synthesis restrictions
  }
}

function vibrateDevice(kind: HapticKind): void {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
    return;
  }
  try {
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    navigator.vibrate(kind === "success" ? [14, 24, 18] : 10);
  } catch {
    // Ignore unsupported vibration API errors
  }
}

export interface SensoryContextValue {
  readonly preferences: SensoryPreferences;
  readonly setSoundEnabled: (enabled: boolean) => void;
  readonly setHapticEnabled: (enabled: boolean) => void;
  readonly playUiSound: (kind: UiSoundKind) => void;
  readonly triggerHaptic: (kind: HapticKind) => void;
}

const SensoryContext = createContext<SensoryContextValue | null>(null);

export function SensoryProvider({ children }: { readonly children: React.ReactNode }) {
  const preferences = useSyncExternalStore(
    subscribeSensory,
    getSensorySnapshot,
    () => DEFAULT_SENSORY_PREFERENCES,
  );

  const persist = useCallback((next: SensoryPreferences) => {
    if (typeof window !== "undefined") {
      try {
        const serialized = JSON.stringify(next);
        cachedRaw = serialized;
        cachedParsed = next;
        window.localStorage.setItem(SENSORY_STORAGE_KEY, serialized);
      } catch {
        // Ignore storage failure
      }
    }
    listeners.forEach((l) => l());
  }, []);

  const setSoundEnabled = useCallback(
    (enabled: boolean) => {
      persist({ ...getSensorySnapshot(), soundEnabled: enabled });
    },
    [persist],
  );

  const setHapticEnabled = useCallback(
    (enabled: boolean) => {
      persist({ ...getSensorySnapshot(), hapticEnabled: enabled });
    },
    [persist],
  );

  const playUiSound = useCallback(
    (kind: UiSoundKind) => {
      if (!preferences.soundEnabled) return;
      synthesizeTone(kind);
    },
    [preferences.soundEnabled],
  );

  const triggerHaptic = useCallback(
    (kind: HapticKind) => {
      if (!preferences.hapticEnabled) return;
      vibrateDevice(kind);
    },
    [preferences.hapticEnabled],
  );

  const value = useMemo<SensoryContextValue>(
    () => ({
      preferences,
      setSoundEnabled,
      setHapticEnabled,
      playUiSound,
      triggerHaptic,
    }),
    [preferences, setSoundEnabled, setHapticEnabled, playUiSound, triggerHaptic],
  );

  return <SensoryContext.Provider value={value}>{children}</SensoryContext.Provider>;
}

export function useOptionalSensory(): SensoryContextValue | null {
  return useContext(SensoryContext);
}

export function useSensory(): SensoryContextValue {
  const ctx = useContext(SensoryContext);
  if (!ctx) {
    throw new Error("useSensory must be used within SensoryProvider.");
  }
  return ctx;
}
