import { NextResponse } from "next/server";
import { DomainInvariantError } from "@/domain/ids";
import type { TrustedRequestContext } from "@/domain/identity";
import {
  buildErrorEnvelope,
  buildSuccessEnvelope,
  type SuccessEnvelopeOptions,
} from "@/infrastructure/response";
import { ValidationError } from "@/infrastructure/errors";
import {
  REQUEST_ID_HEADER,
  resolveCorrelationId,
  runWithRequestContext,
} from "@/infrastructure/request-context";
import { assertValidIanaTimezone } from "@/lib/date-time";
import { createServiceContext, type ServiceContext } from "@/services/service-context";
import { MAX_HTTP_JSON_BODY_BYTES } from "@/validation/api";
import { getApiRuntime, type ApiRuntime } from "./runtime";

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

/**
 * Parses JSON request bodies cleanly with strict byte limits, treating optional empty bodies as `{}`.
 */
export async function parseJsonRequestBody(
  request: Request,
  options: { readonly allowEmptyBody?: boolean; readonly maxBytes?: number } = {},
): Promise<unknown> {
  const maxBytes = options.maxBytes ?? MAX_HTTP_JSON_BODY_BYTES;
  const rawText = await request.text();

  if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
    throw new ValidationError(`Request JSON body exceeds maximum size of ${maxBytes} bytes.`);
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

export function toHttpErrorResponse(err: unknown, requestId: string): NextResponse {
  const normalizedErr =
    err instanceof DomainInvariantError ? new ValidationError(err.message, err.details, err) : err;
  const envelope = buildErrorEnvelope(normalizedErr);
  return NextResponse.json(envelope.body, {
    status: envelope.statusCode,
    headers: {
      [REQUEST_ID_HEADER]: requestId,
    },
  });
}

/**
 * Shared adapter for authenticated Phase 1 API routes:
 * resolves requestId, IANA timezone, fail-closed server identity, and centralized error envelopes.
 */
export async function withAuthenticatedApi(
  request: Request,
  handler: (ctx: AuthenticatedApiContext) => Promise<Response>,
): Promise<Response> {
  const requestId = resolveCorrelationId(request.headers.get(REQUEST_ID_HEADER));

  return runWithRequestContext(requestId, async () => {
    let runtime: ApiRuntime | undefined;
    try {
      runtime = getApiRuntime();
      const timezone = resolveRequestTimezone(request);
      const identity = await runtime.identityResolver.resolve({
        headers: headersToRecord(request.headers),
      });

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

      response.headers.set(REQUEST_ID_HEADER, requestId);
      return response;
    } catch (err) {
      runtime?.logger.warn("api.request_failed", {
        requestId,
        errorName: err instanceof Error ? err.name : "UnknownError",
      });
      return toHttpErrorResponse(err, requestId);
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
    try {
      const response = await handler({ request, requestId });
      response.headers.set(REQUEST_ID_HEADER, requestId);
      return response;
    } catch (err) {
      return toHttpErrorResponse(err, requestId);
    }
  });
}
