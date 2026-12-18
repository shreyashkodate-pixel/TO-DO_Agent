"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
} from "react";

export type WorkspaceMode = "traditional" | "split" | "agentic";

const MODE_STORAGE_KEY = "karya.workspaceMode.v1";
const listeners = new Set<() => void>();
const DEFAULT_MODE: WorkspaceMode = "traditional";

function subscribeMode(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key === MODE_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function getModeSnapshot(): WorkspaceMode {
  if (typeof window === "undefined") {
    return DEFAULT_MODE;
  }
  try {
    const raw = window.localStorage.getItem(MODE_STORAGE_KEY);
    if (raw === "traditional" || raw === "split" || raw === "agentic") {
      return raw;
    }
  } catch {
    // Ignore storage unavailability
  }
  return DEFAULT_MODE;
}

export interface WorkspaceModeContextValue {
  readonly mode: WorkspaceMode;
  readonly setMode: (next: WorkspaceMode) => void;
}

const WorkspaceModeContext = createContext<WorkspaceModeContextValue | null>(null);

export function WorkspaceModeProvider({ children }: { readonly children: React.ReactNode }) {
  const mode = useSyncExternalStore(subscribeMode, getModeSnapshot, () => DEFAULT_MODE);

  const setMode = useCallback((next: WorkspaceMode) => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(MODE_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
    }
    listeners.forEach((listener) => listener());
  }, []);

  const value = useMemo(() => ({ mode, setMode }), [mode, setMode]);
  return <WorkspaceModeContext.Provider value={value}>{children}</WorkspaceModeContext.Provider>;
}

export function useWorkspaceMode(): WorkspaceModeContextValue {
  const ctx = useContext(WorkspaceModeContext);
  if (!ctx) {
    throw new Error("useWorkspaceMode must be used within WorkspaceModeProvider.");
  }
  return ctx;
}
