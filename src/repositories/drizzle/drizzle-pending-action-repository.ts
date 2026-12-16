import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  asConversationId,
  asOwnerId,
  asPendingActionId,
  asTaskId,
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
import { NotFoundError } from "@/infrastructure/errors";
import type {
  CancelPendingActionResult,
  ConsumePendingActionResult,
  CreatePendingActionInput,
  PendingActionRepository,
} from "../pending-action-repository";
import {
  isValidUuid,
  mapDomainErrorToAppError,
  PostgresOwnerScope,
  toNullableUtcIso,
  toUtcIso,
} from "./pg-scope";
import { conversations, pendingActions, tasks } from "./schema";

type PendingActionRow = typeof pendingActions.$inferSelect;

function toDomainPendingAction(row: PendingActionRow): PendingAction {
  return {
    id: asPendingActionId(row.id),
    ownerId: asOwnerId(row.ownerId),
    conversationId: row.conversationId !== null ? asConversationId(row.conversationId) : null,
    actionType: row.actionType,
    resourceType: row.resourceType as "task",
    resourceId: asTaskId(row.resourceId),
    summary: row.summary,
    payload: structuredClone(row.payload),
    status: row.status,
    createdAt: toUtcIso(row.createdAt),
    expiresAt: toUtcIso(row.expiresAt),
    resolvedAt: toNullableUtcIso(row.resolvedAt),
  };
}

/**
 * Persistent PostgreSQL/Drizzle PendingActionRepository enforcing row-locked single-use resolution
 * and persisted expiration timestamps.
 */
export class DrizzlePendingActionRepository implements PendingActionRepository {
  private readonly scope: PostgresOwnerScope;

  constructor(scope: PostgresOwnerScope) {
    this.scope = scope;
  }

  async create(ownerId: OwnerId, input: CreatePendingActionInput): Promise<PendingAction> {
    if (!isValidUuid(input.resourceId)) {
      throw new NotFoundError("Target task for confirmation action was not found.");
    }
    if (
      input.conversationId !== undefined &&
      input.conversationId !== null &&
      !isValidUuid(input.conversationId)
    ) {
      throw new NotFoundError("Conversation for confirmation action was not found.");
    }

    const nowIso = input.nowIso ?? new Date().toISOString();
    let entity: PendingAction;
    try {
      entity = createPendingActionEntity({
        id: asPendingActionId(randomUUID()),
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

    return this.scope.withOwner(ownerId, async (db, validOwnerId) => {
      const [taskRow] = await db
        .select({ id: tasks.id })
        .from(tasks)
        .where(and(eq(tasks.ownerId, validOwnerId), eq(tasks.id, entity.resourceId)))
        .limit(1);

      if (taskRow === undefined) {
        throw new NotFoundError("Target task for confirmation action was not found.");
      }

      if (entity.conversationId !== null) {
        const [convRow] = await db
          .select({ id: conversations.id })
          .from(conversations)
          .where(
            and(
              eq(conversations.ownerId, validOwnerId),
              eq(conversations.id, entity.conversationId),
            ),
          )
          .limit(1);

        if (convRow === undefined) {
          throw new NotFoundError("Conversation for confirmation action was not found.");
        }
      }

      const [inserted] = await db
        .insert(pendingActions)
        .values({
          id: entity.id,
          ownerId: validOwnerId,
          conversationId: entity.conversationId,
          actionType: entity.actionType,
          resourceType: entity.resourceType,
          resourceId: entity.resourceId,
          summary: entity.summary,
          payload: entity.payload,
          status: entity.status,
          createdAt: new Date(entity.createdAt),
          expiresAt: new Date(entity.expiresAt),
          resolvedAt: null,
        })
        .returning();

      return toDomainPendingAction(inserted!);
    });
  }

  async findById(ownerId: OwnerId, actionId: PendingActionId): Promise<PendingAction | null> {
    return this.scope.withOwner(ownerId, async (db, validOwnerId) => {
      if (!isValidUuid(actionId)) {
        return null;
      }

      const [row] = await db
        .select()
        .from(pendingActions)
        .where(and(eq(pendingActions.ownerId, validOwnerId), eq(pendingActions.id, actionId)))
        .limit(1);

      return row !== undefined ? toDomainPendingAction(row) : null;
    });
  }

  async consumeAndConfirm(
    ownerId: OwnerId,
    actionId: PendingActionId,
    resolvedAt: string,
  ): Promise<ConsumePendingActionResult> {
    return this.resolvePending(ownerId, actionId, resolvedAt, "CONFIRMED");
  }

  async cancel(
    ownerId: OwnerId,
    actionId: PendingActionId,
    resolvedAt: string,
  ): Promise<CancelPendingActionResult> {
    return this.resolvePending(ownerId, actionId, resolvedAt, "CANCELLED");
  }

  async markExpired(
    ownerId: OwnerId,
    actionId: PendingActionId,
    resolvedAt?: string,
  ): Promise<PendingAction | null> {
    return this.scope.withOwner(ownerId, async (db, validOwnerId) => {
      if (!isValidUuid(actionId)) {
        return null;
      }

      const [existingRow] = await db
        .select()
        .from(pendingActions)
        .where(and(eq(pendingActions.ownerId, validOwnerId), eq(pendingActions.id, actionId)))
        .for("update")
        .limit(1);

      if (existingRow === undefined) {
        return null;
      }

      const existing = toDomainPendingAction(existingRow);
      if (existing.status === "EXPIRED") {
        return existing;
      }
      if (existing.status !== "PENDING") {
        return null;
      }

      let expired: PendingAction;
      try {
        expired = expirePendingAction(existing, resolvedAt ?? new Date().toISOString());
      } catch (err) {
        mapDomainErrorToAppError(err);
      }

      const [updated] = await db
        .update(pendingActions)
        .set({
          status: "EXPIRED",
          resolvedAt: new Date(expired.resolvedAt!),
        })
        .where(
          and(
            eq(pendingActions.ownerId, validOwnerId),
            eq(pendingActions.id, actionId),
            eq(pendingActions.status, "PENDING"),
          ),
        )
        .returning();

      return updated !== undefined ? toDomainPendingAction(updated) : null;
    });
  }

  private async resolvePending(
    ownerId: OwnerId,
    actionId: PendingActionId,
    resolvedAt: string,
    targetStatus: "CONFIRMED",
  ): Promise<ConsumePendingActionResult>;
  private async resolvePending(
    ownerId: OwnerId,
    actionId: PendingActionId,
    resolvedAt: string,
    targetStatus: "CANCELLED",
  ): Promise<CancelPendingActionResult>;
  private async resolvePending(
    ownerId: OwnerId,
    actionId: PendingActionId,
    resolvedAt: string,
    targetStatus: "CONFIRMED" | "CANCELLED",
  ): Promise<ConsumePendingActionResult | CancelPendingActionResult> {
    let validResolvedAt: string;
    try {
      validResolvedAt = assertValidIsoTimestamp(resolvedAt, "resolvedAt");
    } catch (err) {
      mapDomainErrorToAppError(err);
    }

    return this.scope.withOwner(ownerId, async (db, validOwnerId) => {
      if (!isValidUuid(actionId)) {
        return { outcome: "not_found" };
      }

      const [existingRow] = await db
        .select()
        .from(pendingActions)
        .where(and(eq(pendingActions.ownerId, validOwnerId), eq(pendingActions.id, actionId)))
        .for("update")
        .limit(1);

      if (existingRow === undefined) {
        return { outcome: "not_found" };
      }

      const existing = toDomainPendingAction(existingRow);
      if (existing.status !== "PENDING") {
        return { outcome: "already_resolved", action: existing };
      }

      if (isPendingActionExpired(existing, validResolvedAt)) {
        const expired = expirePendingAction(existing, validResolvedAt);
        const [savedExpired] = await db
          .update(pendingActions)
          .set({
            status: "EXPIRED",
            resolvedAt: new Date(expired.resolvedAt!),
          })
          .where(
            and(
              eq(pendingActions.ownerId, validOwnerId),
              eq(pendingActions.id, actionId),
              eq(pendingActions.status, "PENDING"),
            ),
          )
          .returning();
        return {
          outcome: "expired",
          action: savedExpired !== undefined ? toDomainPendingAction(savedExpired) : expired,
        };
      }

      const resolved = resolvePendingAction(existing, targetStatus, validResolvedAt);
      const [savedResolved] = await db
        .update(pendingActions)
        .set({
          status: resolved.status,
          resolvedAt: new Date(resolved.resolvedAt!),
        })
        .where(
          and(
            eq(pendingActions.ownerId, validOwnerId),
            eq(pendingActions.id, actionId),
            eq(pendingActions.status, "PENDING"),
          ),
        )
        .returning();

      const finalAction =
        savedResolved !== undefined ? toDomainPendingAction(savedResolved) : resolved;

      return targetStatus === "CONFIRMED"
        ? { outcome: "confirmed", action: finalAction }
        : { outcome: "cancelled", action: finalAction };
    });
  }
}
