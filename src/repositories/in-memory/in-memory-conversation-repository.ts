import {
  createConversationEntity,
  createConversationMessageEntity,
  DEFAULT_CONVERSATION_MAX_MESSAGES,
  type Conversation,
  type ConversationMessage,
} from "@/domain/conversation";
import { asConversationId, asMessageId, type ConversationId, type OwnerId } from "@/domain/ids";
import { NotFoundError, ValidationError } from "@/infrastructure/errors";
import type {
  AppendMessageInput,
  ConversationListPage,
  ConversationListQuery,
  ConversationRepository,
  CreateConversationInput,
} from "../conversation-repository";
import type { InMemoryStore } from "./in-memory-store";
import { mapDomainErrorToAppError } from "./in-memory-task-repository";

interface ConversationCursorPayload {
  readonly v: 1;
  readonly lastUpdatedAt: string;
  readonly lastId: string;
}

function compareConversations(a: Conversation, b: Conversation): number {
  if (a.updatedAt !== b.updatedAt) {
    return a.updatedAt > b.updatedAt ? -1 : 1;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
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
    return { v: 1, lastUpdatedAt: obj.lastUpdatedAt, lastId: obj.lastId };
  } catch (err) {
    if (err instanceof ValidationError) {
      throw err;
    }
    throw new ValidationError("Malformed conversation cursor.");
  }
}

/**
 * Owner-scoped in-memory ConversationRepository with MVCC snapshot listing, bounded history, and clientRequestId deduplication.
 */
export class InMemoryConversationRepository implements ConversationRepository {
  private readonly store: InMemoryStore;

  constructor(store: InMemoryStore) {
    this.store = store;
  }

  async createConversation(
    ownerId: OwnerId,
    input: CreateConversationInput = {},
  ): Promise<Conversation> {
    return this.store.executeScoped((ctx) => {
      const id = asConversationId(this.store.nextId());
      const nowIso = input.nowIso ?? this.store.nowIso();

      let conversation: Conversation;
      try {
        conversation = createConversationEntity({
          id,
          ownerId,
          title: input.title,
          nowIso,
        });
      } catch (err) {
        mapDomainErrorToAppError(err);
      }

      ctx.setRecord("conversations", conversation.id, conversation);
      return structuredClone(conversation);
    });
  }

  async findConversationById(
    ownerId: OwnerId,
    conversationId: ConversationId,
  ): Promise<Conversation | null> {
    return this.store.executeScoped((ctx) => {
      const conversation = ctx.getRecord<Conversation>("conversations", conversationId);
      if (conversation === null || conversation.ownerId !== ownerId) {
        return null;
      }
      return conversation;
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

    return this.store.executeScoped((ctx) => {
      const matched = ctx.listRecords<Conversation>(
        "conversations",
        (conv) => conv.ownerId === ownerId,
      );
      matched.sort(compareConversations);

      let afterCursor = matched;
      if (cursorPayload !== null) {
        afterCursor = matched.filter((conv) => {
          if (conv.updatedAt !== cursorPayload.lastUpdatedAt) {
            return conv.updatedAt < cursorPayload.lastUpdatedAt;
          }
          return conv.id > cursorPayload.lastId;
        });
      }

      const items = afterCursor.slice(0, limit);
      const hasMore = afterCursor.length > limit;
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
        totalCount: matched.length,
      };
    });
  }

  async appendMessage(ownerId: OwnerId, input: AppendMessageInput): Promise<ConversationMessage> {
    return this.store.executeScoped((ctx) => {
      const conversation = ctx.getRecord<Conversation>("conversations", input.conversationId);
      if (conversation === null || conversation.ownerId !== ownerId) {
        throw new NotFoundError("Conversation was not found.");
      }

      const nowIso = input.nowIso ?? this.store.nowIso();
      let candidate: ConversationMessage;
      try {
        candidate = createConversationMessageEntity({
          id: asMessageId(this.store.nextId()),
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

      if (candidate.clientRequestId !== null) {
        const existingMatches = ctx.listRecords<ConversationMessage>(
          "messages",
          (msg) =>
            msg.ownerId === ownerId &&
            msg.conversationId === input.conversationId &&
            msg.clientRequestId === candidate.clientRequestId &&
            msg.role === candidate.role,
        );
        if (existingMatches.length > 0) {
          existingMatches.sort((a, b) =>
            a.createdAt !== b.createdAt
              ? a.createdAt < b.createdAt
                ? -1
                : 1
              : a.id < b.id
                ? -1
                : a.id > b.id
                  ? 1
                  : 0,
          );
          return existingMatches[0]!;
        }
      }

      ctx.setRecord("messages", candidate.id, candidate);
      ctx.setRecord("conversations", conversation.id, {
        ...conversation,
        updatedAt:
          candidate.createdAt > conversation.updatedAt
            ? candidate.createdAt
            : conversation.updatedAt,
      });

      return structuredClone(candidate);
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

    return this.store.executeScoped((ctx) => {
      const conversation = ctx.getRecord<Conversation>("conversations", conversationId);
      if (conversation === null || conversation.ownerId !== ownerId) {
        return [];
      }

      const messages = ctx.listRecords<ConversationMessage>(
        "messages",
        (msg) => msg.ownerId === ownerId && msg.conversationId === conversationId,
      );

      messages.sort((a, b) => {
        if (a.createdAt !== b.createdAt) {
          return a.createdAt < b.createdAt ? -1 : 1;
        }
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });

      return messages.slice(-effectiveLimit);
    });
  }
}
