import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, lt, or, sql } from "drizzle-orm";
import {
  createConversationEntity,
  createConversationMessageEntity,
  DEFAULT_CONVERSATION_MAX_MESSAGES,
  type Conversation,
  type ConversationMessage,
} from "@/domain/conversation";
import {
  asConversationId,
  asMessageId,
  asOwnerId,
  assertValidIsoTimestamp,
  type ConversationId,
  type OwnerId,
} from "@/domain/ids";
import { NotFoundError, ValidationError } from "@/infrastructure/errors";
import type {
  AppendMessageInput,
  ConversationListPage,
  ConversationListQuery,
  ConversationRepository,
  CreateConversationInput,
} from "../conversation-repository";
import { isValidUuid, mapDomainErrorToAppError, PostgresOwnerScope, toUtcIso } from "./pg-scope";
import { conversations, messages } from "./schema";

interface ConversationCursorPayload {
  readonly v: 1;
  readonly lastUpdatedAt: string;
  readonly lastId: string;
}

type ConversationRow = typeof conversations.$inferSelect;
type MessageRow = typeof messages.$inferSelect;

function toDomainConversation(row: ConversationRow): Conversation {
  return {
    id: asConversationId(row.id),
    ownerId: asOwnerId(row.ownerId),
    title: row.title,
    createdAt: toUtcIso(row.createdAt),
    updatedAt: toUtcIso(row.updatedAt),
  };
}

function toDomainMessage(row: MessageRow): ConversationMessage {
  return {
    id: asMessageId(row.id),
    conversationId: asConversationId(row.conversationId),
    ownerId: asOwnerId(row.ownerId),
    role: row.role,
    parts: structuredClone(row.parts),
    partsSchemaVersion: row.partsSchemaVersion,
    clientRequestId: row.clientRequestId,
    createdAt: toUtcIso(row.createdAt),
  };
}

function encodeConversationCursor(payload: ConversationCursorPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function decodeConversationCursor(rawCursor: string): ConversationCursorPayload {
  try {
    const parsed = JSON.parse(Buffer.from(rawCursor, "base64url").toString("utf8")) as unknown;
    if (typeof parsed !== "object" || parsed === null) {
      throw new ValidationError("Invalid conversation cursor.");
    }
    const obj = parsed as Record<string, unknown>;
    if (
      obj.v !== 1 ||
      typeof obj.lastUpdatedAt !== "string" ||
      typeof obj.lastId !== "string" ||
      obj.lastId.length === 0
    ) {
      throw new ValidationError("Invalid conversation cursor payload.");
    }
    assertValidIsoTimestamp(obj.lastUpdatedAt, "cursor.lastUpdatedAt");
    if (!isValidUuid(obj.lastId)) {
      throw new ValidationError("Invalid conversation cursor identifier.");
    }
    return { v: 1, lastUpdatedAt: obj.lastUpdatedAt, lastId: obj.lastId };
  } catch (err) {
    if (err instanceof ValidationError) {
      throw err;
    }
    throw new ValidationError("Malformed conversation cursor.");
  }
}

/**
 * Persistent PostgreSQL/Drizzle ConversationRepository supporting cursor pagination, bounded history,
 * and clientRequestId deduplication.
 */
export class DrizzleConversationRepository implements ConversationRepository {
  private readonly scope: PostgresOwnerScope;

  constructor(scope: PostgresOwnerScope) {
    this.scope = scope;
  }

  async createConversation(
    ownerId: OwnerId,
    input: CreateConversationInput = {},
  ): Promise<Conversation> {
    const id = asConversationId(randomUUID());
    const nowIso = input.nowIso ?? new Date().toISOString();

    let entity: Conversation;
    try {
      entity = createConversationEntity({
        id,
        ownerId,
        title: input.title,
        nowIso,
      });
    } catch (err) {
      mapDomainErrorToAppError(err);
    }

    return this.scope.withOwner(ownerId, async (db) => {
      const [inserted] = await db
        .insert(conversations)
        .values({
          id: entity.id,
          ownerId: entity.ownerId,
          title: entity.title,
          createdAt: new Date(entity.createdAt),
          updatedAt: new Date(entity.updatedAt),
        })
        .returning();

      return toDomainConversation(inserted!);
    });
  }

  async findConversationById(
    ownerId: OwnerId,
    conversationId: ConversationId,
  ): Promise<Conversation | null> {
    return this.scope.withOwner(ownerId, async (db, validOwnerId) => {
      if (!isValidUuid(conversationId)) {
        return null;
      }

      const [row] = await db
        .select()
        .from(conversations)
        .where(and(eq(conversations.ownerId, validOwnerId), eq(conversations.id, conversationId)))
        .limit(1);

      return row !== undefined ? toDomainConversation(row) : null;
    });
  }

  async listConversations(
    ownerId: OwnerId,
    query: ConversationListQuery = {},
  ): Promise<ConversationListPage> {
    const limit = query.limit ?? 20;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new ValidationError("Pagination limit must be an integer between 1 and 100.");
    }

    const cursorPayload =
      query.cursor !== undefined ? decodeConversationCursor(query.cursor) : null;

    return this.scope.withOwner(ownerId, async (db, validOwnerId) => {
      const ownerCondition = eq(conversations.ownerId, validOwnerId);

      const [countRow] = await db
        .select({ count: sql<number>`count(*)::integer` })
        .from(conversations)
        .where(ownerCondition);

      const pageWhere =
        cursorPayload !== null
          ? and(
              ownerCondition,
              or(
                lt(conversations.updatedAt, new Date(cursorPayload.lastUpdatedAt)),
                and(
                  eq(conversations.updatedAt, new Date(cursorPayload.lastUpdatedAt)),
                  gt(conversations.id, cursorPayload.lastId),
                ),
              ),
            )
          : ownerCondition;

      const rows = await db
        .select()
        .from(conversations)
        .where(pageWhere)
        .orderBy(desc(conversations.updatedAt), asc(conversations.id))
        .limit(limit + 1);

      const hasMore = rows.length > limit;
      const items = rows.slice(0, limit).map(toDomainConversation);
      const lastItem = items[items.length - 1];
      const nextCursor =
        hasMore && lastItem !== undefined
          ? encodeConversationCursor({
              v: 1,
              lastUpdatedAt: lastItem.updatedAt,
              lastId: lastItem.id,
            })
          : null;

      return {
        items,
        nextCursor,
        totalCount: countRow?.count ?? 0,
      };
    });
  }

  async appendMessage(ownerId: OwnerId, input: AppendMessageInput): Promise<ConversationMessage> {
    const nowIso = input.nowIso ?? new Date().toISOString();
    let candidate: ConversationMessage;
    try {
      candidate = createConversationMessageEntity({
        id: asMessageId(randomUUID()),
        conversationId: input.conversationId,
        ownerId,
        role: input.role,
        parts: input.parts,
        partsSchemaVersion: input.partsSchemaVersion,
        clientRequestId: input.clientRequestId,
        nowIso,
      });
    } catch (err) {
      mapDomainErrorToAppError(err);
    }

    return this.scope.withOwner(ownerId, async (db, validOwnerId) => {
      if (!isValidUuid(input.conversationId)) {
        throw new NotFoundError("Conversation was not found.");
      }

      const [conversationRow] = await db
        .select()
        .from(conversations)
        .where(
          and(eq(conversations.ownerId, validOwnerId), eq(conversations.id, input.conversationId)),
        )
        .for("update")
        .limit(1);

      if (conversationRow === undefined) {
        throw new NotFoundError("Conversation was not found.");
      }

      if (candidate.clientRequestId !== null) {
        const [existingMsg] = await db
          .select()
          .from(messages)
          .where(
            and(
              eq(messages.ownerId, validOwnerId),
              eq(messages.conversationId, input.conversationId),
              eq(messages.clientRequestId, candidate.clientRequestId),
              eq(messages.role, candidate.role),
            ),
          )
          .orderBy(asc(messages.createdAt), asc(messages.id))
          .limit(1);

        if (existingMsg !== undefined) {
          return toDomainMessage(existingMsg);
        }
      }

      const [inserted] = await db
        .insert(messages)
        .values({
          id: candidate.id,
          conversationId: candidate.conversationId,
          ownerId: validOwnerId,
          role: candidate.role,
          parts: [...candidate.parts],
          partsSchemaVersion: candidate.partsSchemaVersion,
          clientRequestId: candidate.clientRequestId,
          createdAt: new Date(candidate.createdAt),
        })
        .onConflictDoNothing()
        .returning();

      if (inserted === undefined && candidate.clientRequestId !== null) {
        const [deduped] = await db
          .select()
          .from(messages)
          .where(
            and(
              eq(messages.ownerId, validOwnerId),
              eq(messages.conversationId, input.conversationId),
              eq(messages.clientRequestId, candidate.clientRequestId),
              eq(messages.role, candidate.role),
            ),
          )
          .orderBy(asc(messages.createdAt), asc(messages.id))
          .limit(1);

        if (deduped !== undefined) {
          return toDomainMessage(deduped);
        }
      }

      const candidateDate = new Date(candidate.createdAt);
      if (candidateDate.getTime() > conversationRow.updatedAt.getTime()) {
        await db
          .update(conversations)
          .set({ updatedAt: candidateDate })
          .where(
            and(
              eq(conversations.ownerId, validOwnerId),
              eq(conversations.id, input.conversationId),
            ),
          );
      }

      return toDomainMessage(inserted!);
    });
  }

  async listMessages(
    ownerId: OwnerId,
    conversationId: ConversationId,
    options?: { readonly limit?: number },
  ): Promise<ConversationMessage[]> {
    const requestedLimit = options?.limit ?? DEFAULT_CONVERSATION_MAX_MESSAGES;
    if (!Number.isInteger(requestedLimit) || requestedLimit < 1) {
      throw new ValidationError("Message limit must be a positive integer.");
    }
    const effectiveLimit = Math.min(requestedLimit, DEFAULT_CONVERSATION_MAX_MESSAGES);

    return this.scope.withOwner(ownerId, async (db, validOwnerId) => {
      if (!isValidUuid(conversationId)) {
        return [];
      }

      const [conversationRow] = await db
        .select({ id: conversations.id })
        .from(conversations)
        .where(and(eq(conversations.ownerId, validOwnerId), eq(conversations.id, conversationId)))
        .limit(1);

      if (conversationRow === undefined) {
        return [];
      }

      const newestFirst = await db
        .select()
        .from(messages)
        .where(and(eq(messages.ownerId, validOwnerId), eq(messages.conversationId, conversationId)))
        .orderBy(desc(messages.createdAt), desc(messages.id))
        .limit(effectiveLimit);

      return newestFirst.reverse().map(toDomainMessage);
    });
  }
}
