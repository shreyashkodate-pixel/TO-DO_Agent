import { NextResponse } from "next/server";
import { DomainInvariantError } from "@/domain/ids";
import type { TrustedRequestContext } from "@/domain/identity";
import {
  buildErrorEnvelope,
  buildSuccessEnvelope,
  type SuccessEnvelopeOptions,
} from "@/infrastructure/response";
import { PayloadTooLargeError, RateLimitedError, ValidationError } from "@/infrastructure/errors";
import { createLogger } from "@/infrastructure/logger";
import { validateRequestOrigin } from "@/infrastructure/origin-guard";
import {
  buildRateLimitHeaders,
  extractClientIp,
  getSharedRateLimiter,
  resolveRateLimitBucket,
} from "@/infrastructure/rate-limiter";
import {
  REQUEST_ID_HEADER,
  resolveCorrelationId,
  runWithRequestContext,
} from "@/infrastructure/request-context";
import { assertValidIanaTimezone } from "@/lib/date-time";
import { createServiceContext, type ServiceContext } from "@/services/service-context";
import { MAX_HTTP_JSON_BODY_BYTES } from "@/validation/api";
import { getApiRuntime, hasCustomApiRuntime, type ApiRuntime } from "./runtime";

export const TIMEZONE_HEADER = "x-timezone";
export const CONVERSATION_ID_HEADER = "x-conversation-id";

export interface AuthenticatedApiContext {
  readonly request: Request;
  readonly runtime: ApiRuntime;
  readonly requestId: string;
  readonly timezone: string;
  readonly trustedContext: TrustedRequestContext;
  readonly serviceContext: ServiceContext;
}

export interface UnauthenticatedApiContext {
  readonly request: Request;
  readonly requestId: string;
}

function headersToRecord(headers: Headers): Record<string, string | string[] | undefined> {
  const out: Record<string, string | string[] | undefined> = {};
  headers.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

export function resolveRequestTimezone(request: Request): string {
  const rawTimezone = request.headers.get(TIMEZONE_HEADER);
  const candidate = rawTimezone === null || rawTimezone.trim() === "" ? "UTC" : rawTimezone.trim();
  try {
    return assertValidIanaTimezone(candidate);
  } catch (err) {
    if (err instanceof DomainInvariantError) {
      throw new ValidationError(err.message, err.details, err);
    }
    throw err;
  }
}

function parseContentLength(headerValue: string | null): number | null {
  if (headerValue === null) {
    return null;
  }
  const trimmed = headerValue.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function concatenateChunks(chunks: readonly Uint8Array[], totalBytes: number): Uint8Array {
  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

function applyHeaders(target: Headers, extraHeaders?: Record<string, string>): void {
  if (!extraHeaders) {
    return;
  }
  for (const [key, value] of Object.entries(extraHeaders)) {
    target.set(key, value);
  }
}

/**
 * Parses JSON request bodies cleanly with strict streaming byte limits (HTTP 413 on overflow),
 * rejecting oversized payloads without buffering the full body in memory.
 */
export async function parseJsonRequestBody(
  request: Request,
  options: { readonly allowEmptyBody?: boolean; readonly maxBytes?: number } = {},
): Promise<unknown> {
  const maxBytes = options.maxBytes ?? MAX_HTTP_JSON_BODY_BYTES;

  const declaredLength = parseContentLength(request.headers.get("content-length"));
  if (declaredLength !== null && declaredLength > maxBytes) {
    void request.body?.cancel().catch(() => undefined);
    throw new PayloadTooLargeError(`Request JSON body exceeds maximum size of ${maxBytes} bytes.`);
  }

  let rawBytes: Uint8Array;
  if (request.body === null) {
    rawBytes = new Uint8Array(0);
  } else {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        if (value === undefined || value.byteLength === 0) {
          continue;
        }
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new PayloadTooLargeError(
            `Request JSON body exceeds maximum size of ${maxBytes} bytes.`,
          );
        }
        chunks.push(value);
      }
    } catch (err) {
      if (err instanceof PayloadTooLargeError) {
        throw err;
      }
      throw new ValidationError("Request body could not be read.");
    } finally {
      reader.releaseLock();
    }
    rawBytes = concatenateChunks(chunks, totalBytes);
  }

  let rawText: string;
  try {
    rawText = new TextDecoder("utf-8", { fatal: true }).decode(rawBytes);
  } catch {
    throw new ValidationError("Request body must be valid UTF-8 JSON.");
  }

  if (rawText.trim().length === 0) {
    if (options.allowEmptyBody) {
      return {};
    }
    throw new ValidationError("Request body must contain valid non-empty JSON.");
  }

  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    throw new ValidationError("Malformed JSON request body.");
  }
}

export async function parseStrictParams<T>(
  rawParamsPromise: Promise<Record<string, string | string[] | undefined>>,
  parseFn: (raw: Record<string, string | string[] | undefined>) => T,
): Promise<T> {
  const resolved = await rawParamsPromise;
  return parseFn(resolved);
}

export function jsonSuccess<T>(
  data: T,
  options: SuccessEnvelopeOptions & { readonly headers?: Record<string, string> } = {},
): NextResponse {
  const envelope = buildSuccessEnvelope(data, options);
  return NextResponse.json(envelope.body, {
    status: envelope.statusCode,
    headers: options.headers,
  });
}

export function toHttpErrorResponse(
  err: unknown,
  requestId: string,
  extraHeaders?: Record<string, string>,
): NextResponse {
  const normalizedErr =
    err instanceof DomainInvariantError ? new ValidationError(err.message, err.details, err) : err;
  const envelope = buildErrorEnvelope(normalizedErr);
  return NextResponse.json(envelope.body, {
    status: envelope.statusCode,
    headers: {
      ...(extraHeaders ?? {}),
      [REQUEST_ID_HEADER]: requestId,
    },
  });
}

function getRequestPathname(request: Request): string {
  try {
    return new URL(request.url).pathname;
  } catch {
    return "/";
  }
}

/**
 * Shared adapter for authenticated API routes:
 * resolves requestId, enforces same-origin on mutations, validates IANA timezone,
 * resolves fail-closed server identity, enforces shared per-process rate limits,
 * and maps errors to safe envelopes.
 */
export async function withAuthenticatedApi(
  request: Request,
  handler: (ctx: AuthenticatedApiContext) => Promise<Response>,
): Promise<Response> {
  const requestId = resolveCorrelationId(request.headers.get(REQUEST_ID_HEADER));

  return runWithRequestContext(requestId, async () => {
    let runtime: ApiRuntime | undefined;
    let rateLimitHeaders: Record<string, string> | undefined;
    try {
      validateRequestOrigin(request);
      runtime = getApiRuntime();
      const timezone = resolveRequestTimezone(request);
      const identity = await runtime.identityResolver.resolve({
        headers: headersToRecord(request.headers),
      });

      const bucket = resolveRateLimitBucket(getRequestPathname(request), request.method);
      const limitResult = runtime.rateLimiter.consume(bucket, `owner:${identity.ownerId}`);
      rateLimitHeaders = buildRateLimitHeaders(limitResult);
      if (!limitResult.allowed) {
        throw new RateLimitedError("Rate limit exceeded. Please try again later.", {
          bucket: limitResult.bucket,
          retryAfterSeconds: limitResult.retryAfterSeconds,
        });
      }

      const trustedContext: TrustedRequestContext = {
        identity,
        requestId,
        timezone,
      };
      const serviceContext = createServiceContext({
        identity,
        requestId,
        timezone,
      });

      const response = await handler({
        request,
        runtime,
        requestId,
        timezone,
        trustedContext,
        serviceContext,
      });

      applyHeaders(response.headers, rateLimitHeaders);
      response.headers.set(REQUEST_ID_HEADER, requestId);
      return response;
    } catch (err) {
      const errorName = err instanceof Error ? err.name : "UnknownError";
      if (runtime) {
        runtime.logger.warn("api.request_failed", {
          requestId,
          errorName,
        });
      } else {
        createLogger({ level: "warn", service: "to-do-api" }).warn("api.runtime_init_failed", {
          requestId,
          errorName,
        });
      }
      return toHttpErrorResponse(err, requestId, rateLimitHeaders);
    }
  });
}

/**
 * Shared adapter for unauthenticated liveness/readiness probes.
 */
export async function withPublicApi(
  request: Request,
  handler: (ctx: UnauthenticatedApiContext) => Promise<Response>,
): Promise<Response> {
  const requestId = resolveCorrelationId(request.headers.get(REQUEST_ID_HEADER));

  return runWithRequestContext(requestId, async () => {
    let rateLimitHeaders: Record<string, string> | undefined;
    try {
      const limiter = hasCustomApiRuntime() ? getApiRuntime().rateLimiter : getSharedRateLimiter();
      const limitResult = limiter.consume("public", `ip:${extractClientIp(request)}`);
      rateLimitHeaders = buildRateLimitHeaders(limitResult);
      if (!limitResult.allowed) {
        throw new RateLimitedError("Rate limit exceeded. Please try again later.", {
          bucket: limitResult.bucket,
          retryAfterSeconds: limitResult.retryAfterSeconds,
        });
      }

      const response = await handler({ request, requestId });
      applyHeaders(response.headers, rateLimitHeaders);
      response.headers.set(REQUEST_ID_HEADER, requestId);
      return response;
    } catch (err) {
      return toHttpErrorResponse(err, requestId, rateLimitHeaders);
    }
  });
}
