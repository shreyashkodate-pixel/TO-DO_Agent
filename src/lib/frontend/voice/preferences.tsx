"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
} from "react";
import { BrowserSpeechRecognitionAdapter, GeminiSpeechSynthesisAdapter } from "./adapters";
import {
  DEFAULT_VOICE_PREFERENCES,
  type SpeechRecognitionAdapter,
  type SpeechSynthesisAdapter,
  type VoiceLanguageTag,
  type VoicePreferences,
} from "./types";

const VOICE_PREFS_STORAGE_KEY = "karya.voicePreferences.v1";
const VALID_INPUT_LANGUAGES = new Set(["auto", "en", "hi", "mr", "hinglish", "minglish"]);
const VALID_OUTPUT_LANGUAGES = new Set(["match-input", "en", "hi", "mr", "hinglish", "minglish"]);
const listeners = new Set<() => void>();

let cachedRaw: string | null = null;
let cachedParsed: VoicePreferences = DEFAULT_VOICE_PREFERENCES;

function subscribeVoicePrefs(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key === VOICE_PREFS_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function getVoicePrefsSnapshot(): VoicePreferences {
  if (typeof window === "undefined") {
    return DEFAULT_VOICE_PREFERENCES;
  }
  try {
    const raw = window.localStorage.getItem(VOICE_PREFS_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_VOICE_PREFERENCES;
    }
    if (raw === cachedRaw) {
      return cachedParsed;
    }
    const parsed = JSON.parse(raw) as Partial<VoicePreferences>;
    cachedRaw = raw;
    cachedParsed = {
      inputLanguage:
        typeof parsed.inputLanguage === "string" && VALID_INPUT_LANGUAGES.has(parsed.inputLanguage)
          ? (parsed.inputLanguage as VoicePreferences["inputLanguage"])
          : DEFAULT_VOICE_PREFERENCES.inputLanguage,
      outputLanguageMode:
        typeof parsed.outputLanguageMode === "string" &&
        VALID_OUTPUT_LANGUAGES.has(parsed.outputLanguageMode)
          ? (parsed.outputLanguageMode as VoicePreferences["outputLanguageMode"])
          : DEFAULT_VOICE_PREFERENCES.outputLanguageMode,
      autoSend: parsed.autoSend === true ? true : false,
      autoSpeakResponses: parsed.autoSpeakResponses === true ? true : false,
      speechRate:
        typeof parsed.speechRate === "number" &&
        parsed.speechRate >= 0.7 &&
        parsed.speechRate <= 1.5
          ? parsed.speechRate
          : DEFAULT_VOICE_PREFERENCES.speechRate,
      volume:
        typeof parsed.volume === "number" && parsed.volume >= 0 && parsed.volume <= 1
          ? parsed.volume
          : DEFAULT_VOICE_PREFERENCES.volume,
      voiceName:
        typeof parsed.voiceName === "string" && parsed.voiceName.length > 0
          ? parsed.voiceName
          : null,
    };
    return cachedParsed;
  } catch {
    return DEFAULT_VOICE_PREFERENCES;
  }
}

export interface VoiceContextValue {
  readonly preferences: VoicePreferences;
  readonly updatePreferences: (patch: Partial<VoicePreferences>) => void;
  readonly recognitionAdapter: SpeechRecognitionAdapter;
  readonly synthesisAdapter: SpeechSynthesisAdapter;
  readonly lastDetectedInputLanguage: VoiceLanguageTag;
  readonly setLastDetectedInputLanguage: (lang: VoiceLanguageTag) => void;
}

const VoiceContext = createContext<VoiceContextValue | null>(null);

export interface VoiceProviderProps {
  readonly children: React.ReactNode;
  readonly recognitionAdapter?: SpeechRecognitionAdapter;
  readonly synthesisAdapter?: SpeechSynthesisAdapter;
}

export function VoiceProvider({
  children,
  recognitionAdapter,
  synthesisAdapter,
}: VoiceProviderProps) {
  const preferences = useSyncExternalStore(
    subscribeVoicePrefs,
    getVoicePrefsSnapshot,
    () => DEFAULT_VOICE_PREFERENCES,
  );

  const [lastDetectedInputLanguage, setLastDetectedInputLanguage] =
    React.useState<VoiceLanguageTag>("en");

  const defaultRecognition = useMemo(
    () => recognitionAdapter ?? new BrowserSpeechRecognitionAdapter(),
    [recognitionAdapter],
  );
  const defaultSynthesis = useMemo(
    () => synthesisAdapter ?? new GeminiSpeechSynthesisAdapter(),
    [synthesisAdapter],
  );

  const updatePreferences = useCallback((patch: Partial<VoicePreferences>) => {
    const next: VoicePreferences = {
      ...getVoicePrefsSnapshot(),
      ...patch,
    };
    if (typeof window !== "undefined") {
      try {
        const serialized = JSON.stringify(next);
        cachedRaw = serialized;
        cachedParsed = next;
        window.localStorage.setItem(VOICE_PREFS_STORAGE_KEY, serialized);
      } catch {
        // Ignore storage unavailability
      }
    }
    listeners.forEach((listener) => listener());
  }, []);

  const value = useMemo<VoiceContextValue>(
    () => ({
      preferences,
      updatePreferences,
      recognitionAdapter: defaultRecognition,
      synthesisAdapter: defaultSynthesis,
      lastDetectedInputLanguage,
      setLastDetectedInputLanguage,
    }),
    [
      preferences,
      updatePreferences,
      defaultRecognition,
      defaultSynthesis,
      lastDetectedInputLanguage,
    ],
  );

  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>;
}

export function useOptionalVoice(): VoiceContextValue | null {
  return useContext(VoiceContext);
}

export function useVoice(): VoiceContextValue {
  const ctx = useContext(VoiceContext);
  if (!ctx) {
    throw new Error("useVoice must be used within VoiceProvider.");
  }
  return ctx;
}
