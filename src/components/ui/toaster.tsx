"use client";

import { Toaster as SonnerToaster } from "sonner";
import { useTheme } from "@/lib/frontend/theme";

export function Toaster() {
  const { effectivePolarity } = useTheme();
  return (
    <SonnerToaster
      theme={effectivePolarity}
      position="bottom-right"
      closeButton
      toastOptions={{
        classNames: {
          toast:
            "rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface-elevated)] text-[var(--fg-primary)] shadow-[var(--elev-3)]",
          description: "text-[var(--fg-muted)]",
        },
      }}
    />
  );
}
