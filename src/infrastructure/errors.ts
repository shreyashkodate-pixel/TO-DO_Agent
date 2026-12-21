import { z } from "zod";
import { formatZodIssues, type ValidationIssueDetail } from "@/validation/common";

export const ERROR_CODES = {
  VALIDATION_ERROR: "VALIDATION_ERROR",
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
  CONFIRMATION_REQUIRED: "CONFIRMATION_REQUIRED",
  PAYLOAD_TOO_LARGE: "PAYLOAD_TOO_LARGE",
  RATE_LIMITED: "RATE_LIMITED",
  MODEL_UNAVAILABLE: "MODEL_UNAVAILABLE",
  TOOL_FAILED: "TOOL_FAILED",
  INTERNAL: "INTERNAL",
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  CONFIRMATION_REQUIRED: 409,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  MODEL_UNAVAILABLE: 503,
  TOOL_FAILED: 502,
  INTERNAL: 500,
};

const SAFE_INTERNAL_MESSAGE = "An unexpected internal error occurred.";

const SENSITIVE_DETAIL_KEY_PATTERNS = [
  "secret",
  "token",
  "key",
  "password",
  "passwd",
  "pwd",
  "authorization",
  "cookie",
  "connectionstring",
  "databaseurl",
  "databasedirecturl",
  "databaseurltest",
  "databasedirecturltest",
  "credential",
  "privatekey",
  "passphrase",
  "stack",
  "cause",
];

function isSensitiveDetailKey(rawKey: string): boolean {
  const normalized = rawKey.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (
    normalized === "connectionstring" ||
    normalized === "databaseurl" ||
    normalized === "databasedirecturl" ||
    normalized === "databaseurltest" ||
    normalized === "databasedirecturltest" ||
    normalized === "apikey" ||
    normalized === "privatekey"
  ) {
    return true;
  }

  const tokens = rawKey
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

  return tokens.some((token) => SENSITIVE_DETAIL_KEY_PATTERNS.includes(token));
}

function sanitizeDetailValue(value: unknown, seen = new WeakSet<object>(), depth = 0): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === "string") {
    return value.replace(/\bpostgres(?:ql)?:\/\/[^\s"'`]+/gi, "postgresql://[REDACTED]");
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  if (depth >= 5) {
    return "[Truncated]";
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (value instanceof Error) {
    return "[RedactedError]";
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeDetailValue(item, seen, depth + 1));
  }

  if (typeof value === "object") {
    if (seen.has(value)) {
      return "[Circular]";
    }
    seen.add(value);

    const sanitized: Record<string, unknown> = {};
    for (const [entryKey, entryValue] of Object.entries(value)) {
      if (isSensitiveDetailKey(entryKey)) {
        sanitized[entryKey] = "[REDACTED]";
      } else {
        sanitized[entryKey] = sanitizeDetailValue(entryValue, seen, depth + 1);
      }
    }
    return sanitized;
  }

  return String(value);
}

export interface AppErrorOptions {
  code: ErrorCode;
  message: string;
  statusCode?: number;
  details?: Record<string, unknown>;
  cause?: unknown;
  exposeMessage?: boolean;
}

const APP_ERROR_MARKER = Symbol.for("karya.AppError");

function isCrossBundleAppError(error: unknown): error is AppError {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const candidate = error as Record<PropertyKey, unknown>;
  return (
    candidate[APP_ERROR_MARKER] === true &&
    typeof candidate.code === "string" &&
    candidate.code in ERROR_CODES &&
    typeof candidate.message === "string"
  );
}

/**
 * Base application error carrying a stable ErrorCode, HTTP status mapping, and safe client flags.
 */
export class AppError extends Error {
  readonly [APP_ERROR_MARKER] = true as const;
  readonly code: ErrorCode;
  readonly statusCode: number;
  readonly details?: Record<string, unknown>;
  readonly exposeMessage: boolean;

  constructor(options: AppErrorOptions) {
    super(options.message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = new.target.name;
    this.code = options.code;
    this.statusCode = options.statusCode ?? ERROR_HTTP_STATUS[options.code];
    this.details = options.details;
    this.exposeMessage = options.exposeMessage ?? options.code !== ERROR_CODES.INTERNAL;
  }
}

export class ValidationError extends AppError {
  constructor(
    message = "The request could not be validated.",
    details?: Record<string, unknown>,
    cause?: unknown,
  ) {
    super({
      code: ERROR_CODES.VALIDATION_ERROR,
      message,
      details,
      cause,
      exposeMessage: true,
    });
  }

  static fromIssues(
    issues: ValidationIssueDetail[],
    message = "The request could not be validated.",
  ): ValidationError {
    return new ValidationError(message, { issues });
  }

  static fromZodError(
    error: z.ZodError,
    message = "The request could not be validated.",
  ): ValidationError {
    return ValidationError.fromIssues(formatZodIssues(error), message);
  }
}

export class UnauthorizedError extends AppError {
  constructor(
    message = "Authentication is required.",
    details?: Record<string, unknown>,
    cause?: unknown,
  ) {
    super({ code: ERROR_CODES.UNAUTHORIZED, message, details, cause, exposeMessage: true });
  }
}

export class ForbiddenError extends AppError {
  constructor(
    message = "You do not have permission to perform this action.",
    details?: Record<string, unknown>,
    cause?: unknown,
  ) {
    super({ code: ERROR_CODES.FORBIDDEN, message, details, cause, exposeMessage: true });
  }
}

export class NotFoundError extends AppError {
  constructor(
    message = "The requested resource was not found.",
    details?: Record<string, unknown>,
    cause?: unknown,
  ) {
    super({ code: ERROR_CODES.NOT_FOUND, message, details, cause, exposeMessage: true });
  }
}

export class ConflictError extends AppError {
  constructor(
    message = "The request conflicts with the current resource state.",
    details?: Record<string, unknown>,
    cause?: unknown,
  ) {
    super({ code: ERROR_CODES.CONFLICT, message, details, cause, exposeMessage: true });
  }
}

export class ConfirmationRequiredError extends AppError {
  constructor(
    message = "Explicit user confirmation is required before executing this action.",
    details?: Record<string, unknown>,
    cause?: unknown,
  ) {
    super({
      code: ERROR_CODES.CONFIRMATION_REQUIRED,
      message,
      details,
      cause,
      exposeMessage: true,
    });
  }
}

export class PayloadTooLargeError extends AppError {
  constructor(
    message = "Request body exceeds the maximum allowed size.",
    details?: Record<string, unknown>,
    cause?: unknown,
  ) {
    super({
      code: ERROR_CODES.PAYLOAD_TOO_LARGE,
      message,
      details,
      cause,
      exposeMessage: true,
    });
  }
}

export class RateLimitedError extends AppError {
  constructor(
    message = "Rate limit exceeded. Please try again later.",
    details?: Record<string, unknown>,
    cause?: unknown,
  ) {
    super({ code: ERROR_CODES.RATE_LIMITED, message, details, cause, exposeMessage: true });
  }
}

export class ModelUnavailableError extends AppError {
  constructor(
    message = "The AI model provider is currently unavailable.",
    details?: Record<string, unknown>,
    cause?: unknown,
  ) {
    super({ code: ERROR_CODES.MODEL_UNAVAILABLE, message, details, cause, exposeMessage: true });
  }
}

export class ToolFailedError extends AppError {
  constructor(
    message = "The requested tool operation failed.",
    details?: Record<string, unknown>,
    cause?: unknown,
  ) {
    super({ code: ERROR_CODES.TOOL_FAILED, message, details, cause, exposeMessage: true });
  }
}

export class InternalError extends AppError {
  constructor(
    message = SAFE_INTERNAL_MESSAGE,
    options?: { details?: Record<string, unknown>; cause?: unknown },
  ) {
    super({
      code: ERROR_CODES.INTERNAL,
      message,
      details: options?.details,
      cause: options?.cause,
      exposeMessage: false,
    });
  }
}

/**
 * Normalizes a ZodError into a ValidationError at application boundaries.
 */
export function normalizeZodError(error: z.ZodError, message?: string): ValidationError {
  return ValidationError.fromZodError(error, message);
}

/**
 * Normalizes any thrown value into a typed AppError without exposing raw internal failures.
 */
export function normalizeError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }

  if (isCrossBundleAppError(error)) {
    return new AppError({
      code: error.code,
      message: error.message,
      statusCode: typeof error.statusCode === "number" ? error.statusCode : undefined,
      details: error.details,
      exposeMessage: typeof error.exposeMessage === "boolean" ? error.exposeMessage : undefined,
      cause: error,
    });
  }

  if (error instanceof z.ZodError) {
    return ValidationError.fromZodError(error);
  }

  return new InternalError(SAFE_INTERNAL_MESSAGE, { cause: error });
}

export interface SafeErrorPayload {
  error: {
    code: ErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
}

/**
 * Serializes any error into a safe client-facing error envelope, stripping stack traces, causes, and secrets.
 */
export function toSafeErrorPayload(error: unknown): SafeErrorPayload {
  const appError = normalizeError(error);
  const safeMessage = appError.exposeMessage ? appError.message : SAFE_INTERNAL_MESSAGE;

  const payload: SafeErrorPayload = {
    error: {
      code: appError.code,
      message: safeMessage,
    },
  };

  if (appError.exposeMessage && appError.details !== undefined) {
    payload.error.details = sanitizeDetailValue(appError.details) as Record<string, unknown>;
  }

  return payload;
}
