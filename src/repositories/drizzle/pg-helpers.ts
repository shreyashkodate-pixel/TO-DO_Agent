import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { DomainInvariantError } from "@/domain/ids";
import {
  AppError,
  ConflictError,
  ForbiddenError,
  ModelUnavailableError,
  NotFoundError,
  ValidationError,
} from "@/infrastructure/errors";
import type { DrizzleSchema } from "./schema";

export type DrizzleDb = NodePgDatabase<DrizzleSchema>;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SENSITIVE_KEY_TOKENS = new Set([
  "secret",
  "secrets",
  "token",
  "password",
  "passwd",
  "pwd",
  "authorization",
  "cookie",
  "cookies",
  "connectionstring",
  "databaseurl",
  "databasedirecturl",
  "databaseurltest",
  "databasedirecturltest",
  "credential",
  "credentials",
  "privatekey",
  "passphrase",
  "apikey",
  "key",
]);

const CONNECTION_ERROR_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EPIPE",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "57P01",
  "57P02",
  "57P03",
]);

/**
 * Checks strict 8-4-4-4-12 UUID formatting so non-UUID lookups fail cleanly as not-found instead of PG 22P02.
 */
export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value);
}

/**
 * Formats database timestamp values (Date or ISO string) into canonical UTC ISO-8601 strings.
 */
export function toUtcIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/**
 * Formats nullable database timestamp values into canonical UTC ISO-8601 strings or null.
 */
export function toNullableUtcIso(value: Date | string | null): string | null {
  return value === null ? null : toUtcIso(value);
}

/**
 * Translates DomainInvariantError instances into Phase 1 application errors.
 */
export function mapDomainErrorToAppError(err: unknown): never {
  if (err instanceof DomainInvariantError) {
    if (err.code === "CONFLICT") {
      throw new ConflictError(err.message, err.details, err);
    }
    throw new ValidationError(err.message, err.details, err);
  }
  throw err;
}

export function extractPgField(err: unknown, field: "code" | "constraint"): string | undefined {
  if (typeof err === "object" && err !== null && field in err) {
    const val = (err as Record<string, unknown>)[field];
    if (typeof val === "string" && val.length > 0) {
      return val;
    }
  }
  if (typeof err === "object" && err !== null && "cause" in err) {
    return extractPgField((err as { cause?: unknown }).cause, field);
  }
  return undefined;
}

/**
 * Identifies transport, socket, or server-shutdown errors requiring broken-connection disposal (`client.release(true)`).
 */
export function isPostgresConnectionError(err: unknown): boolean {
  const code = extractPgField(err, "code");
  if (
    code !== undefined &&
    (CONNECTION_ERROR_CODES.has(code) || code.startsWith("08") || code.startsWith("53"))
  ) {
    return true;
  }
  if (err instanceof Error) {
    return /connection terminated|socket hang up|client has encountered a connection error|econnreset|econnrefused|epipe/i.test(
      err.message,
    );
  }
  return false;
}

/**
 * Maps PostgreSQL and driver failures to sanitized Phase 1 application errors without leaking SQL or URIs.
 */
export function mapPostgresErrorToAppError(err: unknown): never {
  if (err instanceof AppError) {
    throw err;
  }
  if (err instanceof DomainInvariantError) {
    mapDomainErrorToAppError(err);
  }

  const code = extractPgField(err, "code");
  const constraint = extractPgField(err, "constraint") ?? "";

  if (code === "23503") {
    if (constraint.includes("parent")) {
      throw new NotFoundError("Parent task was not found.");
    }
    if (constraint.includes("conversation")) {
      throw new NotFoundError("Conversation was not found.");
    }
    if (constraint.includes("run")) {
      throw new NotFoundError("AgentRun for tool execution trace was not found.");
    }
    throw new NotFoundError("Referenced resource was not found.");
  }

  if (code === "23505") {
    throw new ConflictError("A conflicting record already exists.");
  }

  if (code === "23514") {
    if (constraint === "tasks_non_self_parent_chk") {
      throw new ValidationError("A task cannot be its own parent.");
    }
    throw new ValidationError("Database check constraint rejected the operation.");
  }

  if (
    code === "23502" ||
    code === "22P02" ||
    code === "22003" ||
    code === "22007" ||
    code === "22008"
  ) {
    throw new ValidationError("Invalid database input or field value.");
  }

  if (code === "42501") {
    throw new ForbiddenError("Database row-level security denied the requested operation.");
  }

  if (code === "40001" || code === "40P01") {
    throw new ConflictError("Concurrent transaction conflict; please retry the operation.");
  }

  const isTransientOrConnectivity = code === "57014" || isPostgresConnectionError(err);

  if (isTransientOrConnectivity) {
    throw new ModelUnavailableError(
      "PostgreSQL database connection or query is temporarily unavailable.",
      code !== undefined ? { pgCode: code } : undefined,
      err,
    );
  }

  throw new ModelUnavailableError(
    "PostgreSQL persistence operation failed.",
    code !== undefined ? { pgCode: code } : undefined,
    err,
  );
}

function isSensitiveTraceKey(rawKey: string): boolean {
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
  return tokens.some((token) => SENSITIVE_KEY_TOKENS.has(token));
}

function redactTraceValue(value: unknown, seen = new WeakSet<object>(), depth = 0): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === "string") {
    return value.replace(/\bpostgres(?:ql)?:\/\/[^\s"'`]+/gi, "postgresql://[REDACTED]");
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (depth >= 8) {
    return "[Truncated]";
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactTraceValue(item, seen, depth + 1));
  }
  if (typeof value === "object") {
    if (seen.has(value)) {
      return "[Circular]";
    }
    seen.add(value);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = isSensitiveTraceKey(k) ? "[REDACTED]" : redactTraceValue(v, seen, depth + 1);
    }
    return out;
  }
  return String(value);
}

/**
 * Redacts credentials, tokens, keys, and PostgreSQL URIs before persisting JSONB trace payloads.
 */
export function redactTraceRecord(record: Record<string, unknown>): Record<string, unknown> {
  return redactTraceValue(record) as Record<string, unknown>;
}
