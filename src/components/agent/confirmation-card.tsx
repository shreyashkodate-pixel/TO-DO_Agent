"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, Check, X } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ApiClientError, karyaApi } from "@/lib/frontend/api-client";
import { useCrossModeRevalidation } from "@/lib/frontend/hooks/use-conversations";
import type { PendingActionDto } from "@/lib/frontend/types";

export interface ConfirmationCardProps {
  readonly action: PendingActionDto;
  readonly onResolved?: (updated: PendingActionDto) => void;
}

function formatCountdown(expiresAtIso: string, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.parse(expiresAtIso) - nowMs) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

/**
 * Interactive single-use confirmation card for destructive `TASK_DELETE` and `TASK_PURGE` actions.
 * Never auto-confirms; enforces expiration countdown, explicit confirmation/cancellation, and
 * cross-mode SWR cache revalidation on completion.
 */
export function ConfirmationCard({ action, onResolved }: ConfirmationCardProps) {
  const { revalidateTasksAndConversations } = useCrossModeRevalidation();
  const [resolvedOverride, setResolvedOverride] = useState<PendingActionDto | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const currentAction = resolvedOverride?.id === action.id ? resolvedOverride : action;

  useEffect(() => {
    if (currentAction.status !== "PENDING") {
      return;
    }
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [currentAction.status]);

  const isExpired =
    currentAction.status === "EXPIRED" ||
    (currentAction.status === "PENDING" && Date.parse(currentAction.expiresAt) - nowMs <= 0);

  const isPending = currentAction.status === "PENDING" && !isExpired;
  const isPurge = currentAction.actionType === "TASK_PURGE";

  const handleConfirm = async () => {
    if (!isPending || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const outcome = await karyaApi.confirmAction(currentAction.id);
      setResolvedOverride(outcome.action);
      onResolved?.(outcome.action);
      await revalidateTasksAndConversations();
      if (outcome.outcome === "expired") {
        setErrorMsg("Confirmation window expired before execution.");
      } else {
        toast.success(isPurge ? "Task permanently purged." : "Task moved to Trash.");
      }
    } catch (err) {
      const apiErr =
        err instanceof ApiClientError
          ? err
          : new ApiClientError({
              code: "INTERNAL",
              statusCode: 500,
              message: err instanceof Error ? err.message : "Confirmation failed.",
            });
      setErrorMsg(apiErr.message);
      if (apiErr.isConflict) {
        try {
          const latest = await karyaApi.getConfirmation(currentAction.id);
          setResolvedOverride(latest);
          onResolved?.(latest);
        } catch {
          // Ignore secondary fetch failure
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    if (!isPending || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const outcome = await karyaApi.cancelAction(currentAction.id);
      setResolvedOverride(outcome.action);
      onResolved?.(outcome.action);
      toast.info("Pending action cancelled.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not cancel action.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="border-[var(--status-warning)]/40 bg-[var(--bg-surface)]">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="size-4 text-[var(--status-warning)]" aria-hidden="true" />
            <CardTitle className="text-[14px]">
              {isPurge ? "Confirm Permanent Purge" : "Confirm Task Deletion"}
            </CardTitle>
          </div>
          <Badge
            variant={
              currentAction.status === "CONFIRMED"
                ? "success"
                : currentAction.status === "CANCELLED"
                  ? "neutral"
                  : isExpired
                    ? "danger"
                    : "warning"
            }
          >
            {isExpired && currentAction.status === "PENDING" ? "EXPIRED" : currentAction.status}
          </Badge>
        </div>
        <CardDescription>{currentAction.summary}</CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        <p className="text-[12px] text-[var(--fg-secondary)]">
          {isPurge
            ? "This will permanently remove the task and cannot be restored."
            : "This will move the task to Trash where it can still be restored later."}
        </p>

        {isPending ? (
          <div className="flex items-center justify-between text-[11px] text-[var(--fg-muted)]">
            <span>Single-use confirmation expires in</span>
            <span className="font-mono font-medium text-[var(--fg-primary)]">
              {formatCountdown(currentAction.expiresAt, nowMs)}
            </span>
          </div>
        ) : null}

        {errorMsg ? <Alert variant="destructive">{errorMsg}</Alert> : null}

        {isPending ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submitting}
              onClick={() => void handleCancel()}
            >
              <X aria-hidden="true" />
              <span>Cancel</span>
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={submitting}
              onClick={() => void handleConfirm()}
            >
              <Check aria-hidden="true" />
              <span>
                {submitting ? "Executing…" : isPurge ? "Confirm Purge" : "Confirm Delete"}
              </span>
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
