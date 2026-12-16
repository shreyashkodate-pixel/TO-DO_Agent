import type { Conversation } from "@/domain/conversation";
import {
  asPendingActionId,
  assertValidIsoTimestamp,
  type OwnerId,
  type PendingActionId,
} from "@/domain/ids";
import {
  createPendingActionEntity,
  expirePendingAction,
  isPendingActionExpired,
  resolvePendingAction,
  type PendingAction,
} from "@/domain/pending-action";
import type { Task } from "@/domain/task";
import { NotFoundError } from "@/infrastructure/errors";
import type {
  CancelPendingActionResult,
  ConsumePendingActionResult,
  CreatePendingActionInput,
  PendingActionRepository,
} from "../pending-action-repository";
import type { InMemoryStore } from "./in-memory-store";
import { mapDomainErrorToAppError } from "./in-memory-task-repository";

/**
 * Owner-scoped in-memory PendingActionRepository enforcing single-use atomic resolution and persisted expiration (C-2, C-7).
 */
export class InMemoryPendingActionRepository implements PendingActionRepository {
  private readonly store: InMemoryStore;

  constructor(store: InMemoryStore) {
    this.store = store;
  }

  async create(ownerId: OwnerId, input: CreatePendingActionInput): Promise<PendingAction> {
    return this.store.executeScoped((ctx) => {
      const targetTask = ctx.getRecord<Task>("tasks", input.resourceId);
      if (targetTask === null || targetTask.ownerId !== ownerId) {
        throw new NotFoundError("Target task for confirmation action was not found.");
      }

      if (input.conversationId !== undefined && input.conversationId !== null) {
        const conversation = ctx.getRecord<Conversation>("conversations", input.conversationId);
        if (conversation === null || conversation.ownerId !== ownerId) {
          throw new NotFoundError("Conversation for confirmation action was not found.");
        }
      }

      const id = asPendingActionId(this.store.nextId());
      const nowIso = input.nowIso ?? this.store.nowIso();

      let action: PendingAction;
      try {
        action = createPendingActionEntity({
          id,
          ownerId,
          conversationId: input.conversationId,
          actionType: input.actionType,
          resourceType: input.resourceType,
          resourceId: input.resourceId,
          summary: input.summary,
          payload: input.payload,
          nowIso,
          expiryMinutes: input.expiryMinutes,
          expiresAt: input.expiresAt,
        });
      } catch (err) {
        mapDomainErrorToAppError(err);
      }

      ctx.setRecord("pendingActions", action.id, action);
      return structuredClone(action);
    });
  }

  async findById(ownerId: OwnerId, actionId: PendingActionId): Promise<PendingAction | null> {
    return this.store.executeScoped((ctx) => {
      const action = ctx.getRecord<PendingAction>("pendingActions", actionId);
      if (action === null || action.ownerId !== ownerId) {
        return null;
      }
      return action;
    });
  }

  async consumeAndConfirm(
    ownerId: OwnerId,
    actionId: PendingActionId,
    resolvedAt: string,
  ): Promise<ConsumePendingActionResult> {
    let validResolvedAt: string;
    try {
      validResolvedAt = assertValidIsoTimestamp(resolvedAt, "resolvedAt");
    } catch (err) {
      mapDomainErrorToAppError(err);
    }

    return this.store.executeScoped((ctx) => {
      const existing = ctx.getRecord<PendingAction>("pendingActions", actionId);
      if (existing === null || existing.ownerId !== ownerId) {
        return { outcome: "not_found" };
      }
      if (existing.status !== "PENDING") {
        return { outcome: "already_resolved", action: existing };
      }

      if (isPendingActionExpired(existing, validResolvedAt)) {
        const expired = expirePendingAction(existing, validResolvedAt);
        ctx.setRecord("pendingActions", actionId, expired);
        return { outcome: "expired", action: structuredClone(expired) };
      }

      const confirmed = resolvePendingAction(existing, "CONFIRMED", validResolvedAt);
      ctx.setRecord("pendingActions", actionId, confirmed);
      return { outcome: "confirmed", action: structuredClone(confirmed) };
    });
  }

  async cancel(
    ownerId: OwnerId,
    actionId: PendingActionId,
    resolvedAt: string,
  ): Promise<CancelPendingActionResult> {
    let validResolvedAt: string;
    try {
      validResolvedAt = assertValidIsoTimestamp(resolvedAt, "resolvedAt");
    } catch (err) {
      mapDomainErrorToAppError(err);
    }

    return this.store.executeScoped((ctx) => {
      const existing = ctx.getRecord<PendingAction>("pendingActions", actionId);
      if (existing === null || existing.ownerId !== ownerId) {
        return { outcome: "not_found" };
      }
      if (existing.status !== "PENDING") {
        return { outcome: "already_resolved", action: existing };
      }

      if (isPendingActionExpired(existing, validResolvedAt)) {
        const expired = expirePendingAction(existing, validResolvedAt);
        ctx.setRecord("pendingActions", actionId, expired);
        return { outcome: "expired", action: structuredClone(expired) };
      }

      const cancelled = resolvePendingAction(existing, "CANCELLED", validResolvedAt);
      ctx.setRecord("pendingActions", actionId, cancelled);
      return { outcome: "cancelled", action: structuredClone(cancelled) };
    });
  }

  async markExpired(
    ownerId: OwnerId,
    actionId: PendingActionId,
    resolvedAt?: string,
  ): Promise<PendingAction | null> {
    return this.store.executeScoped((ctx) => {
      const existing = ctx.getRecord<PendingAction>("pendingActions", actionId);
      if (existing === null || existing.ownerId !== ownerId) {
        return null;
      }
      if (existing.status === "EXPIRED") {
        return existing;
      }
      if (existing.status !== "PENDING") {
        return null;
      }

      let expired: PendingAction;
      try {
        expired = expirePendingAction(existing, resolvedAt ?? this.store.nowIso());
      } catch (err) {
        mapDomainErrorToAppError(err);
      }

      ctx.setRecord("pendingActions", actionId, expired);
      return structuredClone(expired);
    });
  }
}
