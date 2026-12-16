import { normalizeError, toSafeErrorPayload, type SafeErrorPayload } from "./errors";
import { getRequestId } from "./request-context";

export interface ResponseMeta {
  timestamp: string;
  requestId?: string;
  [key: string]: unknown;
}

export interface SuccessEnvelope<T> {
  data: T;
  meta: ResponseMeta;
}

export interface EnvelopeResult<TBody> {
  statusCode: number;
  body: TBody;
}

export interface SuccessEnvelopeOptions {
  statusCode?: number;
  meta?: Record<string, unknown>;
  requestId?: string;
  timestamp?: string;
}

/**
 * Builds a framework-independent success envelope `{ statusCode, body: { data, meta } }`.
 * HTTP adapter conversion (e.g., NextResponse) belongs strictly in `src/app/api/`.
 */
export function buildSuccessEnvelope<T>(
  data: T,
  options: SuccessEnvelopeOptions = {},
): EnvelopeResult<SuccessEnvelope<T>> {
  const requestId = options.requestId ?? getRequestId();
  const meta: ResponseMeta = {
    ...(options.meta ?? {}),
    timestamp: options.timestamp ?? new Date().toISOString(),
  };

  if (requestId !== undefined) {
    meta.requestId = requestId;
  }

  return {
    statusCode: options.statusCode ?? 200,
    body: {
      data,
      meta,
    },
  };
}

export interface ErrorEnvelopeOptions {
  statusCode?: number;
}

/**
 * Builds a framework-independent error envelope `{ statusCode, body: { error } }`.
 */
export function buildErrorEnvelope(
  error: unknown,
  options: ErrorEnvelopeOptions = {},
): EnvelopeResult<SafeErrorPayload> {
  const appError = normalizeError(error);
  return {
    statusCode: options.statusCode ?? appError.statusCode,
    body: toSafeErrorPayload(appError),
  };
}
