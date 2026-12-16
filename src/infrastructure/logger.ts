import { getRequestId } from "./request-context";

export type LogLevel = "debug" | "info" | "warn" | "error";

const LOG_LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_TOKENS = new Set([
  "secret",
  "secrets",
  "token",
  "tokens",
  "key",
  "keys",
  "password",
  "passwords",
  "passwd",
  "pwd",
  "authorization",
  "cookie",
  "cookies",
  "credential",
  "credentials",
  "passphrase",
  "bearer",
  "apikey",
  "privatekey",
  "connectionstring",
  "databaseurl",
  "databasedirecturl",
  "databaseurltest",
  "databasedirecturltest",
]);

const MAX_REDACTION_DEPTH = 8;
const MAX_STRING_LENGTH = 2000;
const REDACTED_VALUE = "[REDACTED]";

function isSensitiveKey(rawKey: string): boolean {
  const compact = rawKey.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (SENSITIVE_TOKENS.has(compact)) {
    return true;
  }

  const tokens = rawKey
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

  return tokens.some((token) => SENSITIVE_TOKENS.has(token));
}

function redactString(value: string): string {
  const masked = value
    .replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, `Bearer ${REDACTED_VALUE}`)
    .replace(/\bpostgres(?:ql)?:\/\/[^\s"'`]+/gi, `postgresql://${REDACTED_VALUE}`);
  if (masked.length > MAX_STRING_LENGTH) {
    return `${masked.slice(0, MAX_STRING_LENGTH)}...[Truncated]`;
  }
  return masked;
}

/**
 * Recursively redacts sensitive fields and safely normalizes errors/circular references for logging.
 */
export function redactLogValue(
  value: unknown,
  seen: WeakSet<object> = new WeakSet<object>(),
  depth = 0,
): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === "string") {
    return redactString(value);
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  if (typeof value === "bigint") {
    return value.toString();
  }

  if (depth >= MAX_REDACTION_DEPTH) {
    return "[Truncated]";
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (value instanceof Error) {
    if (seen.has(value)) {
      return "[Circular]";
    }
    seen.add(value);

    const safeError: Record<string, unknown> = {
      name: value.name,
      message: redactString(value.message),
    };

    const maybeCode = (value as { code?: unknown }).code;
    if (typeof maybeCode === "string" || typeof maybeCode === "number") {
      safeError.code = maybeCode;
    }

    const maybeStatusCode = (value as { statusCode?: unknown }).statusCode;
    if (typeof maybeStatusCode === "number") {
      safeError.statusCode = maybeStatusCode;
    }

    return safeError;
  }

  if (Array.isArray(value)) {
    if (seen.has(value)) {
      return "[Circular]";
    }
    seen.add(value);
    return value.map((item) => redactLogValue(item, seen, depth + 1));
  }

  if (typeof value === "object") {
    if (seen.has(value)) {
      return "[Circular]";
    }
    seen.add(value);

    const output: Record<string, unknown> = {};
    for (const [entryKey, entryValue] of Object.entries(value)) {
      if (isSensitiveKey(entryKey)) {
        output[entryKey] = REDACTED_VALUE;
      } else {
        output[entryKey] = redactLogValue(entryValue, seen, depth + 1);
      }
    }
    return output;
  }

  return String(value);
}

export interface LogRecord {
  timestamp: string;
  level: LogLevel;
  message: string;
  service?: string;
  requestId?: string;
  context?: Record<string, unknown>;
}

export interface LoggerOptions {
  level?: LogLevel;
  service?: string;
  sink?: (serializedLine: string, level: LogLevel) => void;
}

export interface Logger {
  debug(message: string, context?: Record<string, unknown>): void;
  info(message: string, context?: Record<string, unknown>): void;
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

function defaultLogSink(serializedLine: string, level: LogLevel): void {
  if (level === "warn" || level === "error") {
    process.stderr.write(`${serializedLine}\n`);
    return;
  }
  process.stdout.write(`${serializedLine}\n`);
}

/**
 * Creates a structured JSON logger with automatic correlation IDs and recursive secret redaction.
 */
export function createLogger(options: LoggerOptions = {}): Logger {
  const minLevel = options.level ?? "info";
  const minPriority = LOG_LEVEL_PRIORITY[minLevel];
  const sink = options.sink ?? defaultLogSink;

  const emit = (level: LogLevel, message: string, context?: Record<string, unknown>): void => {
    if (LOG_LEVEL_PRIORITY[level] < minPriority) {
      return;
    }

    const requestId = getRequestId();
    const record: LogRecord = {
      timestamp: new Date().toISOString(),
      level,
      message: redactString(message),
    };

    if (options.service !== undefined) {
      record.service = options.service;
    }

    if (requestId !== undefined) {
      record.requestId = requestId;
    }

    if (context !== undefined) {
      record.context = redactLogValue(context) as Record<string, unknown>;
    }

    sink(JSON.stringify(record), level);
  };

  return {
    debug: (message, context) => emit("debug", message, context),
    info: (message, context) => emit("info", message, context),
    warn: (message, context) => emit("warn", message, context),
    error: (message, context) => emit("error", message, context),
  };
}
