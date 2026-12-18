"use client";

import React from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export default function GlobalError({
  error,
  reset,
}: {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}) {
  return (
    <div className="flex min-h-dvh items-center justify-center p-6">
      <div className="flex w-full max-w-md flex-col gap-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-[var(--elev-2)]">
        <Alert variant="destructive" title="Something went wrong">
          {error.message || "An unexpected interface error occurred."}
        </Alert>
        <div className="flex justify-end">
          <Button onClick={reset}>Try again</Button>
        </div>
      </div>
    </div>
  );
}
