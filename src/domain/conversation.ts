import {
  assertValidIsoTimestamp,
  DomainInvariantError,
  type ConversationId,
  type MessageId,
  type OwnerId,
} from "./ids";

export const MESSAGE_ROLES = ["user", "assistant", "system", "tool"] as const;
export type MessageRole = (typeof MESSAGE_ROLES)[number];

export const DEFAULT_PARTS_SCHEMA_VERSION = 1;
export const DEFAULT_CONVERSATION_MAX_MESSAGES = 30;
export const MAX_CONVERSATION_TITLE_LENGTH = 200;

export type MessagePart =
  | { readonly type: "text"; readonly text: string }
  | {
      readonly type: "tool-call";
      readonly toolCallId: string;
      readonly toolName: string;
      readonly args: Record<string, unknown>;
    }
  | {
      readonly type: "tool-result";
      readonly toolCallId: string;
      readonly toolName: string;
      readonly ok: boolean;
      readonly result: unknown;
    }
  | {
      readonly type: "agent-event";
      readonly eventType: string;
      readonly agentId: string;
      readonly summary?: string;
    };

export interface Conversation {
  readonly id: ConversationId;
  readonly ownerId: OwnerId;
  readonly title: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ConversationMessage {
  readonly id: MessageId;
  readonly conversationId: ConversationId;
  readonly ownerId: OwnerId;
  readonly role: MessageRole;
  readonly parts: readonly MessagePart[];
  readonly partsSchemaVersion: number;
  readonly clientRequestId: string | null;
  readonly createdAt: string;
}

export interface CreateConversationEntityInput {
  readonly id: ConversationId;
  readonly ownerId: OwnerId;
  readonly title?: string | null;
  readonly nowIso: string;
}

export interface CreateConversationMessageInput {
  readonly id: MessageId;
  readonly conversationId: ConversationId;
  readonly ownerId: OwnerId;
  readonly role: MessageRole;
  readonly parts: readonly MessagePart[];
  readonly partsSchemaVersion?: number;
  readonly clientRequestId?: string | null;
  readonly nowIso: string;
}

function normalizeConversationTitle(title: string | null | undefined): string | null {
  if (title === undefined || title === null) {
    return null;
  }
  if (typeof title !== "string") {
    throw new DomainInvariantError("VALIDATION_ERROR", "Conversation title must be a string.");
  }
  const trimmed = title.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (trimmed.length > MAX_CONVERSATION_TITLE_LENGTH) {
    throw new DomainInvariantError(
      "VALIDATION_ERROR",
      `Conversation title must not exceed ${MAX_CONVERSATION_TITLE_LENGTH} characters.`,
    );
  }
  return trimmed;
}

function validateMessagePart(part: MessagePart, index: number): MessagePart {
  if (typeof part !== "object" || part === null) {
    throw new DomainInvariantError(
      "VALIDATION_ERROR",
      `Message part at index ${index} is invalid.`,
    );
  }
  switch (part.type) {
    case "text":
      if (typeof part.text !== "string") {
        throw new DomainInvariantError(
          "VALIDATION_ERROR",
          `Text message part at index ${index} requires a string text field.`,
        );
      }
      return { type: "text", text: part.text };
    case "tool-call":
      if (
        typeof part.toolCallId !== "string" ||
        part.toolCallId.trim().length === 0 ||
        typeof part.toolName !== "string" ||
        part.toolName.trim().length === 0 ||
        typeof part.args !== "object" ||
        part.args === null ||
        Array.isArray(part.args)
      ) {
        throw new DomainInvariantError(
          "VALIDATION_ERROR",
          `tool-call message part at index ${index} is malformed.`,
        );
      }
      return {
        type: "tool-call",
        toolCallId: part.toolCallId,
        toolName: part.toolName,
        args: structuredClone(part.args),
      };
    case "tool-result":
      if (
        typeof part.toolCallId !== "string" ||
        part.toolCallId.trim().length === 0 ||
        typeof part.toolName !== "string" ||
        part.toolName.trim().length === 0 ||
        typeof part.ok !== "boolean"
      ) {
        throw new DomainInvariantError(
          "VALIDATION_ERROR",
          `tool-result message part at index ${index} is malformed.`,
        );
      }
      return {
        type: "tool-result",
        toolCallId: part.toolCallId,
        toolName: part.toolName,
        ok: part.ok,
        result: structuredClone(part.result),
      };
    case "agent-event":
      if (
        typeof part.eventType !== "string" ||
        part.eventType.trim().length === 0 ||
        typeof part.agentId !== "string" ||
        part.agentId.trim().length === 0
      ) {
        throw new DomainInvariantError(
          "VALIDATION_ERROR",
          `agent-event message part at index ${index} is malformed.`,
        );
      }
      return part.summary !== undefined
        ? {
            type: "agent-event",
            eventType: part.eventType,
            agentId: part.agentId,
            summary: part.summary,
          }
        : {
            type: "agent-event",
            eventType: part.eventType,
            agentId: part.agentId,
          };
    default:
      throw new DomainInvariantError(
        "VALIDATION_ERROR",
        `Unsupported message part type at index ${index}.`,
      );
  }
}

/**
 * Constructs a validated Conversation domain entity.
 */
export function createConversationEntity(input: CreateConversationEntityInput): Conversation {
  const nowIso = assertValidIsoTimestamp(input.nowIso, "nowIso");
  return {
    id: input.id,
    ownerId: input.ownerId,
    title: normalizeConversationTitle(input.title),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Constructs a validated ConversationMessage enforcing non-empty parts and schema version bounds.
 */
export function createConversationMessageEntity(
  input: CreateConversationMessageInput,
): ConversationMessage {
  const nowIso = assertValidIsoTimestamp(input.nowIso, "nowIso");
  if (!MESSAGE_ROLES.includes(input.role)) {
    throw new DomainInvariantError(
      "VALIDATION_ERROR",
      `Unsupported message role: ${String(input.role)}.`,
    );
  }
  if (!Array.isArray(input.parts) || input.parts.length === 0) {
    throw new DomainInvariantError(
      "VALIDATION_ERROR",
      "Conversation message parts must be non-empty.",
    );
  }

  const partsSchemaVersion = input.partsSchemaVersion ?? DEFAULT_PARTS_SCHEMA_VERSION;
  if (!Number.isInteger(partsSchemaVersion) || partsSchemaVersion < 1) {
    throw new DomainInvariantError(
      "VALIDATION_ERROR",
      "partsSchemaVersion must be a positive integer.",
    );
  }

  let clientRequestId: string | null = null;
  if (input.clientRequestId !== undefined && input.clientRequestId !== null) {
    const trimmed = input.clientRequestId.trim();
    if (trimmed.length === 0 || trimmed.length > 128) {
      throw new DomainInvariantError(
        "VALIDATION_ERROR",
        "clientRequestId must be between 1 and 128 characters when provided.",
      );
    }
    clientRequestId = trimmed;
  }

  return {
    id: input.id,
    conversationId: input.conversationId,
    ownerId: input.ownerId,
    role: input.role,
    parts: input.parts.map((part, idx) => validateMessagePart(part, idx)),
    partsSchemaVersion,
    clientRequestId,
    createdAt: nowIso,
  };
}
