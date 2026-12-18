"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";

export type DensityMode = "comfortable" | "compact";

const DENSITY_STORAGE_KEY = "karya.density.v1";
const densityListeners = new Set<() => void>();

function subscribeDensity(listener: () => void): () => void {
  densityListeners.add(listener);
  if (typeof window === "undefined") {
    return () => densityListeners.delete(listener);
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === DENSITY_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    densityListeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function getDensitySnapshot(): DensityMode {
  if (typeof window === "undefined") return "comfortable";
  try {
    const stored = window.localStorage.getItem(DENSITY_STORAGE_KEY);
    return stored === "compact" ? "compact" : "comfortable";
  } catch {
    return "comfortable";
  }
}

function getServerDensitySnapshot(): DensityMode {
  return "comfortable";
}

function writeStoredDensity(next: DensityMode): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(DENSITY_STORAGE_KEY, next);
    } catch {
      // Ignore storage failures
    }
  }
  for (const listener of densityListeners) {
    listener();
  }
}

export interface DensityContextValue {
  readonly density: DensityMode;
  readonly setDensity: (next: DensityMode) => void;
  readonly toggleDensity: () => void;
}

const DensityContext = createContext<DensityContextValue | null>(null);

export function DensityProvider({ children }: { readonly children: React.ReactNode }) {
  const density = useSyncExternalStore(
    subscribeDensity,
    getDensitySnapshot,
    getServerDensitySnapshot,
  );

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.dataset.density = density;
    }
  }, [density]);

  const setDensity = useCallback((next: DensityMode) => {
    writeStoredDensity(next);
  }, []);

  const toggleDensity = useCallback(() => {
    writeStoredDensity(getDensitySnapshot() === "comfortable" ? "compact" : "comfortable");
  }, []);

  const value = useMemo<DensityContextValue>(
    () => ({ density, setDensity, toggleDensity }),
    [density, setDensity, toggleDensity],
  );

  return <DensityContext.Provider value={value}>{children}</DensityContext.Provider>;
}

export function useDensity(): DensityContextValue {
  const ctx = useContext(DensityContext);
  if (!ctx) {
    throw new Error("useDensity must be used inside DensityProvider.");
  }
  return ctx;
}
