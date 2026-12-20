import { ForbiddenError } from "./errors";

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function isStateChangingMethod(method: string): boolean {
  return STATE_CHANGING_METHODS.has(method.toUpperCase());
}

function firstHeaderToken(raw: string | null): string | null {
  if (raw === null) {
    return null;
  }
  const token = raw.split(",")[0]?.trim();
  return token && token.length > 0 ? token : null;
}

function resolveExpectedOrigin(request: Request): string | null {
  let requestUrl: URL;
  try {
    requestUrl = new URL(request.url);
  } catch {
    return null;
  }

  const rawProto = firstHeaderToken(request.headers.get("x-forwarded-proto"));
  const protocol =
    rawProto === "http" || rawProto === "https" ? `${rawProto}:` : requestUrl.protocol;

  const host =
    firstHeaderToken(request.headers.get("x-forwarded-host")) ??
    firstHeaderToken(request.headers.get("host")) ??
    requestUrl.host;

  if (!host) {
    return null;
  }

  try {
    return new URL(`${protocol}//${host}`).origin;
  } catch {
    return null;
  }
}

/**
 * Enforces same-origin checks on state-changing API requests when browser origin headers are present.
 * Requests without an Origin header are permitted for CLI, server-to-server, and test callers
 * using non-cookie authentication (Phase 5 cookie sessions will pair this with CSRF tokens).
 */
export function validateRequestOrigin(request: Request): void {
  if (!isStateChangingMethod(request.method)) {
    return;
  }

  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    throw new ForbiddenError("Cross-site state-changing requests are not allowed.");
  }

  const rawOrigin = request.headers.get("origin");
  if (rawOrigin === null) {
    return;
  }

  const trimmedOrigin = rawOrigin.trim();
  if (trimmedOrigin.length === 0 || trimmedOrigin.toLowerCase() === "null") {
    throw new ForbiddenError("Invalid request Origin header.");
  }

  let parsedOrigin: string;
  try {
    parsedOrigin = new URL(trimmedOrigin).origin;
  } catch {
    throw new ForbiddenError("Malformed request Origin header.");
  }

  if (parsedOrigin === "null") {
    throw new ForbiddenError("Invalid request Origin header.");
  }

  const expectedOrigin = resolveExpectedOrigin(request);
  if (expectedOrigin === null || parsedOrigin !== expectedOrigin) {
    throw new ForbiddenError("Cross-origin state-changing requests are not allowed.");
  }
}
