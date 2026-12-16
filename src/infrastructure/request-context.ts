import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

export const REQUEST_ID_HEADER = "x-request-id";
const CORRELATION_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

export interface RequestContextStore {
  requestId: string;
}

const requestContextStorage = new AsyncLocalStorage<RequestContextStore>();

/**
 * Checks whether a candidate correlation ID uses only safe ASCII characters and bounded length.
 */
export function isValidCorrelationId(value: string): boolean {
  return CORRELATION_ID_PATTERN.test(value);
}

/**
 * Returns a validated incoming correlation ID or falls back to a freshly generated UUID.
 */
export function resolveCorrelationId(headerValue?: string | string[] | null): string {
  if (typeof headerValue === "string") {
    const trimmed = headerValue.trim();
    if (isValidCorrelationId(trimmed)) {
      return trimmed;
    }
  }

  return randomUUID();
}

/**
 * Runs `fn` within an isolated AsyncLocalStorage request context holding a safe request ID.
 */
export function runWithRequestContext<T>(requestId: string | null | undefined, fn: () => T): T {
  const safeRequestId = resolveCorrelationId(requestId);
  return requestContextStorage.run({ requestId: safeRequestId }, fn);
}

/**
 * Returns the active correlation/request ID for the current async execution context, if any.
 */
export function getRequestId(): string | undefined {
  return requestContextStorage.getStore()?.requestId;
}
