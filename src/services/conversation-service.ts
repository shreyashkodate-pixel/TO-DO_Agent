import {
  DEFAULT_CONVERSATION_MAX_MESSAGES,
  type Conversation,
  type ConversationMessage,
  type MessagePart,
  type MessageRole,
} from "@/domain/conversation";
import {
  asConversationId,
  asOwnerId,
  DomainInvariantError,
  type ConversationId,
  type OwnerId,
} from "@/domain/ids";
import type {
  ConversationHistoryPort,
  PersistPortMessageInput,
} from "@/domain/ports/conversation-history-port";
import { NotFoundError, ValidationError } from "@/infrastructure/errors";
import type { Logger } from "@/infrastructure/logger";
import type {
  ConversationListPage,
  ConversationRepository,
} from "@/repositories/conversation-repository";
import type { UnitOfWork } from "@/repositories/unit-of-work";
import {
  appendMessageInputSchema,
  conversationListQuerySchema,
  createConversationInputSchema,
  portMessageInputSchema,
} from "@/validation/conversation";
import {
  assertValidServiceContext,
  parseServiceInput,
  type ServiceClock,
  type ServiceContext,
} from "./service-context";

export interface ConversationServiceDependencies {
  readonly conversationRepository: ConversationRepository;
  readonly unitOfWork: UnitOfWork;
  readonly clock: ServiceClock;
  readonly maxHistoryMessages?: number;
  readonly logger?: Logger;
}

export interface CreateConversationServiceInput {
  readonly title?: string | null;
}

export interface AppendConversationMessageServiceInput {
  readonly conversationId: ConversationId;
  readonly role: MessageRole;
  readonly parts: readonly MessagePart[];
  readonly partsSchemaVersion?: number;
  readonly clientRequestId?: string | null;
}

export interface ConversationWithMessages {
  readonly conversation: Conversation;
  readonly messages: ConversationMessage[];
}

export interface ListConversationsServiceQuery {
  readonly cursor?: string;
  readonly limit?: number;
}

function parseConversationId(rawId: ConversationId): ConversationId {
  try {
    return asConversationId(rawId);
  } catch (err) {
    if (err instanceof DomainInvariantError) {
      throw new ValidationError(err.message, err.details, err);
    }
    throw err;
  }
}

function parseOwnerId(rawId: OwnerId): OwnerId {
  try {
    return asOwnerId(rawId);
  } catch (err) {
    if (err instanceof DomainInvariantError) {
      throw new ValidationError(err.message, err.details, err);
    }
    throw err;
  }
}

/**
 * Shared application service managing owner-scoped conversations, bounded message history,
 * reconnect deduplication, and atomic turn persistence via ConversationHistoryPort.
 */
export class ConversationService implements ConversationHistoryPort {
  private readonly conversationRepository: ConversationRepository;
  private readonly unitOfWork: UnitOfWork;
  private readonly clock: ServiceClock;
  private readonly maxHistoryMessages: number;
  private readonly logger: Logger | undefined;

  constructor(deps: ConversationServiceDependencies) {
    const maxHistory = deps.maxHistoryMessages ?? DEFAULT_CONVERSATION_MAX_MESSAGES;
    if (!Number.isInteger(maxHistory) || maxHistory < 1 || maxHistory > 200) {
      throw new ValidationError("maxHistoryMessages must be an integer between 1 and 200.");
    }
    this.conversationRepository = deps.conversationRepository;
    this.unitOfWork = deps.unitOfWork;
    this.clock = deps.clock;
    this.maxHistoryMessages = maxHistory;
    this.logger = deps.logger;
  }

  async createConversation(
    ctx: ServiceContext,
    input: CreateConversationServiceInput = {},
  ): Promise<Conversation> {
    const { ownerId } = assertValidServiceContext(ctx);
    const parsed = parseServiceInput(
      createConversationInputSchema,
      input,
      "Invalid conversation creation payload.",
    );
    const nowIso = this.clock.nowIso();

    const created = await this.unitOfWork.runInTransaction(async () =>
      this.conversationRepository.createConversation(ownerId, {
        title: parsed.title,
        nowIso,
      }),
    );

    this.logger?.info("conversation.created", { ownerId, conversationId: created.id });
    return created;
  }

  async getById(
    ctx: ServiceContext,
    conversationId: ConversationId,
    options?: { readonly messageLimit?: number },
  ): Promise<ConversationWithMessages> {
    const { ownerId } = assertValidServiceContext(ctx);
    const validConvId = parseConversationId(conversationId);
    const requestedLimit = options?.messageLimit ?? this.maxHistoryMessages;
    if (!Number.isInteger(requestedLimit) || requestedLimit < 1) {
      throw new ValidationError("messageLimit must be a positive integer.");
    }
    const effectiveLimit = Math.min(requestedLimit, this.maxHistoryMessages);

    return this.unitOfWork.runInTransaction(async () => {
      const conversation = await this.conversationRepository.findConversationById(
        ownerId,
        validConvId,
      );
      if (conversation === null) {
        throw new NotFoundError("Conversation was not found.");
      }
      const messages = await this.conversationRepository.listMessages(ownerId, validConvId, {
        limit: effectiveLimit,
      });
      return { conversation, messages };
    });
  }

  async listConversations(
    ctx: ServiceContext,
    query: ListConversationsServiceQuery = {},
  ): Promise<ConversationListPage> {
    const { ownerId } = assertValidServiceContext(ctx);
    const parsed = parseServiceInput(
      conversationListQuerySchema,
      query,
      "Invalid conversation list query.",
    );
    return this.conversationRepository.listConversations(ownerId, parsed);
  }

  async appendMessage(
    ctx: ServiceContext,
    input: AppendConversationMessageServiceInput,
  ): Promise<ConversationMessage> {
    const { ownerId } = assertValidServiceContext(ctx);
    const parsed = parseServiceInput(
      appendMessageInputSchema,
      input,
      "Invalid conversation message payload.",
    );
    const validConvId = asConversationId(parsed.conversationId);
    const nowIso = this.clock.nowIso();

    const appended = await this.unitOfWork.runInTransaction(async () =>
      this.conversationRepository.appendMessage(ownerId, {
        conversationId: validConvId,
        role: parsed.role,
        parts: parsed.parts,
        partsSchemaVersion: parsed.partsSchemaVersion,
        clientRequestId: parsed.clientRequestId,
        nowIso,
      }),
    );

    this.logger?.info("conversation.message_appended", {
      ownerId,
      conversationId: validConvId,
      messageId: appended.id,
      role: appended.role,
    });
    return appended;
  }

  async listMessages(
    ctx: ServiceContext,
    conversationId: ConversationId,
    options?: { readonly limit?: number },
  ): Promise<ConversationMessage[]> {
    const { ownerId } = assertValidServiceContext(ctx);
    const validConvId = parseConversationId(conversationId);
    const limit = options?.limit ?? this.maxHistoryMessages;
    return this.loadBoundedHistory(ownerId, validConvId, limit);
  }

  /**
   * ConversationHistoryPort.loadBoundedHistory implementation verifying conversation ownership
   * and enforcing the configured history cap.
   */
  async loadBoundedHistory(
    ownerId: OwnerId,
    conversationId: ConversationId,
    maxMessages: number,
  ): Promise<ConversationMessage[]> {
    const validOwnerId = parseOwnerId(ownerId);
    const validConvId = parseConversationId(conversationId);
    if (!Number.isInteger(maxMessages) || maxMessages < 1) {
      throw new ValidationError("maxMessages must be a positive integer.");
    }
    const effectiveLimit = Math.min(maxMessages, this.maxHistoryMessages);

    return this.unitOfWork.runInTransaction(async () => {
      const conversation = await this.conversationRepository.findConversationById(
        validOwnerId,
        validConvId,
      );
      if (conversation === null) {
        throw new NotFoundError("Conversation was not found.");
      }
      return this.conversationRepository.listMessages(validOwnerId, validConvId, {
        limit: effectiveLimit,
      });
    });
  }

  /**
   * ConversationHistoryPort.persistTurnMessages implementation.
   * Empty arrays are a deliberate no-op without opening a transaction; non-empty turns persist atomically.
   */
  async persistTurnMessages(
    ownerId: OwnerId,
    conversationId: ConversationId,
    messages: readonly PersistPortMessageInput[],
  ): Promise<ConversationMessage[]> {
    const validOwnerId = parseOwnerId(ownerId);
    const validConvId = parseConversationId(conversationId);

    if (messages.length === 0) {
      return [];
    }

    const validatedMessages = messages.map((msg) =>
      parseServiceInput(portMessageInputSchema, msg, "Invalid turn message payload."),
    );
    const nowIso = this.clock.nowIso();

    const persisted = await this.unitOfWork.runInTransaction(async () => {
      const results: ConversationMessage[] = [];
      for (const msg of validatedMessages) {
        const saved = await this.conversationRepository.appendMessage(validOwnerId, {
          conversationId: validConvId,
          role: msg.role,
          parts: msg.parts,
          partsSchemaVersion: msg.partsSchemaVersion,
          clientRequestId: msg.clientRequestId,
          nowIso,
        });
        results.push(saved);
      }
      return results;
    });

    this.logger?.info("conversation.turn_persisted", {
      ownerId: validOwnerId,
      conversationId: validConvId,
      count: persisted.length,
    });
    return persisted;
  }
}

export function createConversationService(
  deps: ConversationServiceDependencies,
): ConversationService {
  return new ConversationService(deps);
}
