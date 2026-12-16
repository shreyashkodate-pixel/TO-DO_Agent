import type { ConversationId, OwnerId, PendingActionId, TaskId } from "@/domain/ids";
import type { PendingAction, PendingActionType } from "@/domain/pending-action";

export interface CreatePendingActionInput {
  readonly conversationId?: ConversationId | null;
  readonly actionType: PendingActionType;
  readonly resourceType?: "task";
  readonly resourceId: TaskId;
  readonly summary: string;
  readonly payload: Record<string, unknown>;
  readonly nowIso?: string;
  readonly expiryMinutes?: number;
  readonly expiresAt?: string;
}

export type ConsumePendingActionResult =
  | { readonly outcome: "confirmed"; readonly action: PendingAction }
  | { readonly outcome: "expired"; readonly action: PendingAction }
  | { readonly outcome: "already_resolved"; readonly action: PendingAction }
  | { readonly outcome: "not_found" };

export type CancelPendingActionResult =
  | { readonly outcome: "cancelled"; readonly action: PendingAction }
  | { readonly outcome: "expired"; readonly action: PendingAction }
  | { readonly outcome: "already_resolved"; readonly action: PendingAction }
  | { readonly outcome: "not_found" };

/**
 * Owner-scoped single-use PendingAction persistence contract enforcing persisted expiration and atomic replay protection.
 */
export interface PendingActionRepository {
  create(ownerId: OwnerId, input: CreatePendingActionInput): Promise<PendingAction>;
  findById(ownerId: OwnerId, actionId: PendingActionId): Promise<PendingAction | null>;
  consumeAndConfirm(
    ownerId: OwnerId,
    actionId: PendingActionId,
    resolvedAt: string,
  ): Promise<ConsumePendingActionResult>;
  cancel(
    ownerId: OwnerId,
    actionId: PendingActionId,
    resolvedAt: string,
  ): Promise<CancelPendingActionResult>;
  markExpired(
    ownerId: OwnerId,
    actionId: PendingActionId,
    resolvedAt?: string,
  ): Promise<PendingAction | null>;
}
