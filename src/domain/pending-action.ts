import {
  assertValidIsoTimestamp,
  DomainInvariantError,
  type ConversationId,
  type OwnerId,
  type PendingActionId,
  type TaskId,
} from "./ids";

export const PENDING_ACTION_STATUSES = ["PENDING", "CONFIRMED", "CANCELLED", "EXPIRED"] as const;
export type PendingActionStatus = (typeof PENDING_ACTION_STATUSES)[number];

export const PENDING_ACTION_TYPES = ["TASK_DELETE", "TASK_PURGE"] as const;
export type PendingActionType = (typeof PENDING_ACTION_TYPES)[number];

export const DEFAULT_CONFIRMATION_EXPIRY_MINUTES = 10;

export interface PendingAction {
  readonly id: PendingActionId;
  readonly ownerId: OwnerId;
  readonly conversationId: ConversationId | null;
  readonly actionType: PendingActionType;
  readonly resourceType: "task";
  readonly resourceId: TaskId;
  readonly summary: string;
  readonly payload: Record<string, unknown>;
  readonly status: PendingActionStatus;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly resolvedAt: string | null;
}

export interface CreatePendingActionEntityInput {
  readonly id: PendingActionId;
  readonly ownerId: OwnerId;
  readonly conversationId?: ConversationId | null;
  readonly actionType: PendingActionType;
  readonly resourceType?: "task";
  readonly resourceId: TaskId;
  readonly summary: string;
  readonly payload: Record<string, unknown>;
  readonly nowIso: string;
  readonly expiryMinutes?: number;
  readonly expiresAt?: string;
}

/**
 * Constructs a single-use PendingAction with configurable TTL (default 10 minutes per OD-008).
 */
export function createPendingActionEntity(input: CreatePendingActionEntityInput): PendingAction {
  const createdAt = assertValidIsoTimestamp(input.nowIso, "nowIso");
  if (!PENDING_ACTION_TYPES.includes(input.actionType)) {
    throw new DomainInvariantError(
      "VALIDATION_ERROR",
      `Unsupported pending action type: ${String(input.actionType)}.`,
    );
  }
  const summary = input.summary.trim();
  if (summary.length === 0 || summary.length > 500) {
    throw new DomainInvariantError(
      "VALIDATION_ERROR",
      "PendingAction summary must be between 1 and 500 characters.",
    );
  }
  if (typeof input.payload !== "object" || input.payload === null || Array.isArray(input.payload)) {
    throw new DomainInvariantError("VALIDATION_ERROR", "PendingAction payload must be an object.");
  }

  let expiresAt: string;
  if (input.expiresAt !== undefined) {
    expiresAt = assertValidIsoTimestamp(input.expiresAt, "expiresAt");
    if (Date.parse(expiresAt) <= Date.parse(createdAt)) {
      throw new DomainInvariantError(
        "VALIDATION_ERROR",
        "PendingAction expiresAt must be strictly after createdAt.",
      );
    }
  } else {
    const expiryMinutes = input.expiryMinutes ?? DEFAULT_CONFIRMATION_EXPIRY_MINUTES;
    if (!Number.isFinite(expiryMinutes) || expiryMinutes <= 0 || expiryMinutes > 1440) {
      throw new DomainInvariantError(
        "VALIDATION_ERROR",
        "expiryMinutes must be greater than 0 and at most 1440.",
      );
    }
    expiresAt = new Date(Date.parse(createdAt) + Math.round(expiryMinutes * 60_000)).toISOString();
  }

  return {
    id: input.id,
    ownerId: input.ownerId,
    conversationId: input.conversationId ?? null,
    actionType: input.actionType,
    resourceType: input.resourceType ?? "task",
    resourceId: input.resourceId,
    summary,
    payload: structuredClone(input.payload),
    status: "PENDING",
    createdAt,
    expiresAt,
    resolvedAt: null,
  };
}

/**
 * Checks whether a PendingAction has reached or passed its expiration instant.
 */
export function isPendingActionExpired(action: PendingAction, nowIso: string): boolean {
  const validNow = assertValidIsoTimestamp(nowIso, "nowIso");
  return Date.parse(validNow) >= Date.parse(action.expiresAt);
}

/**
 * Transitions a PENDING action to EXPIRED while preserving immutability of resolved actions.
 */
export function expirePendingAction(action: PendingAction, resolvedAtIso: string): PendingAction {
  if (action.status !== "PENDING") {
    throw new DomainInvariantError(
      "CONFLICT",
      `PendingAction is already resolved with status ${action.status}.`,
    );
  }
  const validResolvedAt = assertValidIsoTimestamp(resolvedAtIso, "resolvedAtIso");
  return {
    ...action,
    status: "EXPIRED",
    resolvedAt: validResolvedAt,
  };
}

/**
 * Transitions a non-expired PENDING action to CONFIRMED or CANCELLED, enforcing single-use terminal state.
 */
export function resolvePendingAction(
  action: PendingAction,
  nextStatus: "CONFIRMED" | "CANCELLED",
  resolvedAtIso: string,
): PendingAction {
  if (action.status !== "PENDING") {
    throw new DomainInvariantError(
      "CONFLICT",
      `PendingAction is already resolved with status ${action.status}.`,
    );
  }
  const validResolvedAt = assertValidIsoTimestamp(resolvedAtIso, "resolvedAtIso");
  if (isPendingActionExpired(action, validResolvedAt)) {
    throw new DomainInvariantError("CONFLICT", "PendingAction has expired and cannot be resolved.");
  }
  return {
    ...action,
    status: nextStatus,
    resolvedAt: validResolvedAt,
  };
}
