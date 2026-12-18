"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { useTaskMutations } from "@/lib/frontend/hooks/use-tasks";
import type { PendingActionDto, TaskDto } from "@/lib/frontend/types";

export interface PurgeConfirmationModalProps {
  readonly task: TaskDto | null;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onPurged?: (taskId: string) => void;
}

function formatRemainingTime(expiresAtIso: string, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.parse(expiresAtIso) - nowMs) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

/**
 * Enforces Karya's two-step server confirmation flow for permanent `TASK_PURGE`:
 * 1) Initiates pending confirmation (`202` with single-use token & 10-minute expiration).
 * 2) Requires explicit user click on "Permanently Delete" to confirm; never auto-confirms.
 */
export function PurgeConfirmationModal({
  task,
  open,
  onOpenChange,
  onPurged,
}: PurgeConfirmationModalProps) {
  const { initiatePurgeTask, confirmPurge, cancelPurge } = useTaskMutations();
  const [pendingAction, setPendingAction] = useState<PendingActionDto | null>(null);
  const [loadingInit, setLoadingInit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!open || !task) {
      return;
    }

    let cancelled = false;
    async function beginPurgeHandshake(targetId: string) {
      setLoadingInit(true);
      setErrorMsg(null);
      setPendingAction(null);
      const res = await initiatePurgeTask(targetId, {
        reason: "User requested permanent deletion from Trash",
      });
      if (cancelled) {
        return;
      }
      setLoadingInit(false);
      if (!res.ok) {
        setErrorMsg(res.error.message);
        return;
      }
      setPendingAction(res.data.action);
      setNowMs(Date.now());
    }

    void beginPurgeHandshake(task.id);
    return () => {
      cancelled = true;
    };
    // initiatePurgeTask changes reference on render, key off open & task.id intentionally
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, task?.id]);

  useEffect(() => {
    if (!open || !pendingAction) {
      return;
    }
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, pendingAction]);

  const isExpired = pendingAction !== null && Date.parse(pendingAction.expiresAt) - nowMs <= 0;

  const handleConfirm = async () => {
    if (!pendingAction || !task) return;
    setSubmitting(true);
    setErrorMsg(null);
    const res = await confirmPurge(pendingAction.id);
    setSubmitting(false);
    if (!res.ok) {
      setErrorMsg(res.error.message);
      return;
    }
    onOpenChange(false);
    onPurged?.(task.id);
  };

  const handleCancel = async () => {
    if (pendingAction && !isExpired) {
      await cancelPurge(pendingAction.id);
    }
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[var(--status-danger)]">
            <AlertTriangle className="size-4" aria-hidden="true" />
            <span>Permanently Delete Task</span>
          </DialogTitle>
          <DialogDescription>
            This action cannot be undone. Task &ldquo;{task?.title}&rdquo; and its record will be
            permanently purged.
          </DialogDescription>
        </DialogHeader>

        {loadingInit ? (
          <div className="flex items-center gap-2 py-4 text-[13px] text-[var(--fg-secondary)]">
            <Spinner />
            <span>Preparing single-use confirmation token…</span>
          </div>
        ) : errorMsg ? (
          <Alert variant="destructive" title="Confirmation error">
            {errorMsg}
          </Alert>
        ) : pendingAction ? (
          <div className="flex flex-col gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3 text-[13px]">
            <div className="flex items-center justify-between">
              <span className="font-medium text-[var(--fg-primary)]">Action type</span>
              <code className="font-mono text-[12px] text-[var(--fg-secondary)]">TASK_PURGE</code>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-medium text-[var(--fg-primary)]">Token expires in</span>
              <span className="font-mono text-[12px] text-[var(--fg-secondary)]">
                {isExpired ? "Expired" : formatRemainingTime(pendingAction.expiresAt, nowMs)}
              </span>
            </div>
          </div>
        ) : null}

        <DialogFooter>
          <Button variant="outline" onClick={() => void handleCancel()} disabled={submitting}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={() => void handleConfirm()}
            disabled={loadingInit || submitting || !pendingAction || isExpired}
          >
            {submitting ? "Purging…" : "Permanently Delete"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
