declare const brandSymbol: unique symbol;

/**
 * Nominal brand wrapper for compile-time ID separation across domain entities.
 */
export type Brand<TValue, TName extends string> = TValue & {
  readonly [brandSymbol]: TName;
};

export type OwnerId = Brand<string, "OwnerId">;
export type TaskId = Brand<string, "TaskId">;
export type ProjectId = Brand<string, "ProjectId">;
export type ConversationId = Brand<string, "ConversationId">;
export type MessageId = Brand<string, "MessageId">;
export type PendingActionId = Brand<string, "PendingActionId">;
export type AgentRunId = Brand<string, "AgentRunId">;
export type ToolExecutionId = Brand<string, "ToolExecutionId">;

export type DomainErrorCode = "VALIDATION_ERROR" | "CONFLICT";

/**
 * Pure domain invariant error thrown without coupling src/domain/ to infrastructure error classes.
 */
export class DomainInvariantError extends Error {
  readonly code: DomainErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: DomainErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "DomainInvariantError";
    this.code = code;
    this.details = details;
  }
}

export const OWNER_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

const CONTROL_CHAR_PATTERN = /[\u0000-\u001F\u007F]/;

const ISO_TIMESTAMP_WITH_OFFSET_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * Validates whether a raw value satisfies the strict server-side OwnerId format.
 */
export function isValidOwnerIdFormat(value: unknown): value is string {
  return typeof value === "string" && OWNER_ID_PATTERN.test(value);
}

function assertValidGenericId(value: string, label: string): string {
  if (typeof value !== "string" || CONTROL_CHAR_PATTERN.test(value)) {
    throw new DomainInvariantError("VALIDATION_ERROR", `${label} contains invalid characters.`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 128) {
    throw new DomainInvariantError(
      "VALIDATION_ERROR",
      `${label} must be between 1 and 128 characters.`,
    );
  }
  return trimmed;
}

/**
 * Validates and brands a strict server-resolved OwnerId (rejecting whitespace/control chars).
 */
export function asOwnerId(value: string): OwnerId {
  if (!isValidOwnerIdFormat(value)) {
    throw new DomainInvariantError(
      "VALIDATION_ERROR",
      "OwnerId must match ^[A-Za-z0-9._:-]{1,128}$.",
    );
  }
  return value as OwnerId;
}

export function asTaskId(value: string): TaskId {
  return assertValidGenericId(value, "TaskId") as TaskId;
}

export function asProjectId(value: string): ProjectId {
  return assertValidGenericId(value, "ProjectId") as ProjectId;
}

export function asConversationId(value: string): ConversationId {
  return assertValidGenericId(value, "ConversationId") as ConversationId;
}

export function asMessageId(value: string): MessageId {
  return assertValidGenericId(value, "MessageId") as MessageId;
}

export function asPendingActionId(value: string): PendingActionId {
  return assertValidGenericId(value, "PendingActionId") as PendingActionId;
}

export function asAgentRunId(value: string): AgentRunId {
  return assertValidGenericId(value, "AgentRunId") as AgentRunId;
}

export function asToolExecutionId(value: string): ToolExecutionId {
  return assertValidGenericId(value, "ToolExecutionId") as ToolExecutionId;
}

/**
 * Validates an ISO-8601 timestamp string carrying an explicit UTC ('Z') or numeric offset and returns normalized UTC ISO string.
 */
export function assertValidIsoTimestamp(value: string, fieldName: string): string {
  if (typeof value !== "string" || !ISO_TIMESTAMP_WITH_OFFSET_PATTERN.test(value)) {
    throw new DomainInvariantError(
      "VALIDATION_ERROR",
      `${fieldName} must be a valid ISO-8601 timestamp with timezone offset.`,
    );
  }
  const parsedMs = Date.parse(value);
  if (!Number.isFinite(parsedMs)) {
    throw new DomainInvariantError("VALIDATION_ERROR", `${fieldName} is not a valid timestamp.`);
  }
  return new Date(parsedMs).toISOString();
}
