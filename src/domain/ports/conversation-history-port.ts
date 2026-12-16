import type { ConversationMessage, MessagePart, MessageRole } from "../conversation";
import type { ConversationId, OwnerId } from "../ids";

export interface PersistPortMessageInput {
  readonly role: MessageRole;
  readonly parts: readonly MessagePart[];
  readonly partsSchemaVersion?: number;
  readonly clientRequestId?: string | null;
}

/**
 * Pure domain persistence port used by the orchestrator to read and append bounded conversation history
 * without coupling src/agent/orchestrator/ to services or repositories.
 */
export interface ConversationHistoryPort {
  loadBoundedHistory(
    ownerId: OwnerId,
    conversationId: ConversationId,
    maxMessages: number,
  ): Promise<ConversationMessage[]>;
  persistTurnMessages(
    ownerId: OwnerId,
    conversationId: ConversationId,
    messages: readonly PersistPortMessageInput[],
  ): Promise<ConversationMessage[]>;
}
