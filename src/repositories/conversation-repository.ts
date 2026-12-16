import type {
  Conversation,
  ConversationMessage,
  MessagePart,
  MessageRole,
} from "@/domain/conversation";
import type { ConversationId, OwnerId } from "@/domain/ids";

export interface CreateConversationInput {
  readonly title?: string | null;
  readonly nowIso?: string;
}

export interface ConversationListQuery {
  readonly cursor?: string;
  readonly limit?: number;
}

export interface ConversationListPage {
  readonly items: Conversation[];
  readonly nextCursor: string | null;
  readonly totalCount: number;
}

export interface AppendMessageInput {
  readonly conversationId: ConversationId;
  readonly role: MessageRole;
  readonly parts: readonly MessagePart[];
  readonly partsSchemaVersion?: number;
  readonly clientRequestId?: string | null;
  readonly nowIso?: string;
}

/**
 * Owner-scoped Conversation and Message persistence contract supporting bounded history and reconnect deduplication.
 */
export interface ConversationRepository {
  createConversation(ownerId: OwnerId, input?: CreateConversationInput): Promise<Conversation>;
  findConversationById(
    ownerId: OwnerId,
    conversationId: ConversationId,
  ): Promise<Conversation | null>;
  listConversations(ownerId: OwnerId, query?: ConversationListQuery): Promise<ConversationListPage>;
  appendMessage(ownerId: OwnerId, input: AppendMessageInput): Promise<ConversationMessage>;
  listMessages(
    ownerId: OwnerId,
    conversationId: ConversationId,
    options?: { readonly limit?: number },
  ): Promise<ConversationMessage[]>;
}
