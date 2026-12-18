"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";

export type ThemePolarityPreference = "auto" | "light" | "dark";
export type TimeOfDayThemePreference =
  "auto" | "morning" | "afternoon" | "evening" | "night" | "neutral";
export type EffectiveTimeTheme = "morning" | "afternoon" | "evening" | "night" | "neutral";
export type EffectivePolarity = "light" | "dark";

const THEME_STORAGE_KEY = "karya.theme.v1";

export interface ThemePreferences {
  readonly polarity: ThemePolarityPreference;
  readonly ambient: TimeOfDayThemePreference;
}

const DEFAULT_THEME_PREFERENCES: ThemePreferences = {
  polarity: "auto",
  ambient: "auto",
};

const themeListeners = new Set<() => void>();
let cachedRawTheme: string | null = null;
let cachedParsedTheme: ThemePreferences = DEFAULT_THEME_PREFERENCES;

function parseThemePrefs(raw: string | null): ThemePreferences {
  if (!raw) return DEFAULT_THEME_PREFERENCES;
  try {
    const parsed = JSON.parse(raw) as Partial<ThemePreferences>;
    const validPolarity =
      parsed.polarity === "auto" || parsed.polarity === "light" || parsed.polarity === "dark"
        ? parsed.polarity
        : "auto";
    const validAmbient =
      parsed.ambient === "auto" ||
      parsed.ambient === "morning" ||
      parsed.ambient === "afternoon" ||
      parsed.ambient === "evening" ||
      parsed.ambient === "night" ||
      parsed.ambient === "neutral"
        ? parsed.ambient
        : "auto";
    return { polarity: validPolarity, ambient: validAmbient };
  } catch {
    return DEFAULT_THEME_PREFERENCES;
  }
}

function subscribeThemePrefs(listener: () => void): () => void {
  themeListeners.add(listener);
  if (typeof window === "undefined") {
    return () => themeListeners.delete(listener);
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    themeListeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function getThemePrefsSnapshot(): ThemePreferences {
  if (typeof window === "undefined") return DEFAULT_THEME_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === cachedRawTheme) {
      return cachedParsedTheme;
    }
    cachedRawTheme = raw;
    cachedParsedTheme = parseThemePrefs(raw);
    return cachedParsedTheme;
  } catch {
    return DEFAULT_THEME_PREFERENCES;
  }
}

function getServerThemePrefsSnapshot(): ThemePreferences {
  return DEFAULT_THEME_PREFERENCES;
}

function writeThemePrefs(next: ThemePreferences): void {
  const serialized = JSON.stringify(next);
  cachedRawTheme = serialized;
  cachedParsedTheme = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, serialized);
    } catch {
      // Ignore storage failures
    }
  }
  for (const listener of themeListeners) {
    listener();
  }
}

function subscribeSystemDark(listener: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => undefined;
  }
  const mql = window.matchMedia("(prefers-color-scheme: dark)");
  mql.addEventListener("change", listener);
  return () => mql.removeEventListener("change", listener);
}

function getSystemDarkSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function getServerSystemDarkSnapshot(): boolean {
  return false;
}

/**
 * Resolves the active time-of-day ambient palette from local hour (0..23).
 */
export function resolveTimeThemeFromHour(hour: number): Exclude<EffectiveTimeTheme, "neutral"> {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 21) return "evening";
  return "night";
}

export function resolveEffectiveTimeTheme(
  preference: TimeOfDayThemePreference,
  date: Date = new Date(),
): EffectiveTimeTheme {
  if (preference !== "auto") {
    return preference;
  }
  return resolveTimeThemeFromHour(date.getHours());
}

export function resolveEffectivePolarity(
  polarityPref: ThemePolarityPreference,
  effectiveAmbient: EffectiveTimeTheme,
  systemPrefersDark = false,
): EffectivePolarity {
  if (polarityPref === "light" || polarityPref === "dark") {
    return polarityPref;
  }
  if (effectiveAmbient === "night") {
    return "dark";
  }
  if (effectiveAmbient === "neutral") {
    return systemPrefersDark ? "dark" : "light";
  }
  return "light";
}

export interface ThemeContextValue {
  readonly polarityPreference: ThemePolarityPreference;
  readonly ambientPreference: TimeOfDayThemePreference;
  readonly effectivePolarity: EffectivePolarity;
  readonly effectiveAmbient: EffectiveTimeTheme;
  readonly setPolarityPreference: (next: ThemePolarityPreference) => void;
  readonly setAmbientPreference: (next: TimeOfDayThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { readonly children: React.ReactNode }) {
  const prefs = useSyncExternalStore(
    subscribeThemePrefs,
    getThemePrefsSnapshot,
    getServerThemePrefsSnapshot,
  );
  const systemDark = useSyncExternalStore(
    subscribeSystemDark,
    getSystemDarkSnapshot,
    getServerSystemDarkSnapshot,
  );
  const [clockTick, setClockTick] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const interval = window.setInterval(() => setClockTick((c) => c + 1), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  const effectiveAmbient = useMemo(() => {
    void clockTick;
    return resolveEffectiveTimeTheme(prefs.ambient, new Date());
  }, [prefs.ambient, clockTick]);

  const effectivePolarity = useMemo(
    () => resolveEffectivePolarity(prefs.polarity, effectiveAmbient, systemDark),
    [prefs.polarity, effectiveAmbient, systemDark],
  );

  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    root.dataset.theme = effectivePolarity;
    root.dataset.timeTheme = effectiveAmbient;
    root.style.colorScheme = effectivePolarity;
  }, [effectivePolarity, effectiveAmbient]);

  const setPolarityPreference = useCallback((polarity: ThemePolarityPreference) => {
    writeThemePrefs({ ...getThemePrefsSnapshot(), polarity });
  }, []);

  const setAmbientPreference = useCallback((ambient: TimeOfDayThemePreference) => {
    writeThemePrefs({ ...getThemePrefsSnapshot(), ambient });
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      polarityPreference: prefs.polarity,
      ambientPreference: prefs.ambient,
      effectivePolarity,
      effectiveAmbient,
      setPolarityPreference,
      setAmbientPreference,
    }),
    [prefs, effectivePolarity, effectiveAmbient, setPolarityPreference, setAmbientPreference],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used inside ThemeProvider.");
  }
  return ctx;
}
