import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const SCRYPT_KEYLEN = 64;
const SCRYPT_SALT_BYTES = 16;
const SESSION_TOKEN_BYTES = 32;
const PASSWORD_HASH_PREFIX = "scrypt";

/**
 * Hashes a plaintext password using Node.js scrypt with a unique random 16-byte salt.
 * Output format: `scrypt:<saltHex>:<derivedKeyHex>`.
 */
export function hashPassword(password: string): string {
  const salt = randomBytes(SCRYPT_SALT_BYTES);
  const derived = scryptSync(password, salt, SCRYPT_KEYLEN);
  return `${PASSWORD_HASH_PREFIX}:${salt.toString("hex")}:${derived.toString("hex")}`;
}

/**
 * Constant-time verification of a plaintext password against a stored scrypt hash.
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== PASSWORD_HASH_PREFIX) {
    return false;
  }

  const saltHex = parts[1];
  const hashHex = parts[2];
  if (!saltHex || !hashHex) {
    return false;
  }

  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(saltHex, "hex");
    expected = Buffer.from(hashHex, "hex");
  } catch {
    return false;
  }

  if (salt.length === 0 || expected.length !== SCRYPT_KEYLEN) {
    return false;
  }

  const actual = scryptSync(password, salt, SCRYPT_KEYLEN);
  if (actual.length !== expected.length) {
    return false;
  }

  return timingSafeEqual(actual, expected);
}

/**
 * Generates a high-entropy opaque session token safe for HTTP-only cookies.
 */
export function generateSessionToken(): string {
  return randomBytes(SESSION_TOKEN_BYTES).toString("base64url");
}

/**
 * Hashes a raw session token with SHA-256 before persistence so DB leaks never expose active tokens.
 */
export function hashSessionToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

/**
 * Parses a single named cookie value from a raw HTTP Cookie header.
 */
export function readCookieFromHeader(
  cookieHeader: string | string[] | undefined,
  cookieName: string,
): string | undefined {
  if (cookieHeader === undefined) {
    return undefined;
  }

  const raw = Array.isArray(cookieHeader) ? cookieHeader.join("; ") : cookieHeader;
  const pairs = raw.split(";");
  for (const pair of pairs) {
    const eqIdx = pair.indexOf("=");
    if (eqIdx === -1) {
      continue;
    }
    const name = pair.slice(0, eqIdx).trim();
    if (name !== cookieName) {
      continue;
    }
    const value = pair.slice(eqIdx + 1).trim();
    if (value.length === 0) {
      return undefined;
    }
    try {
      return decodeURIComponent(value);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function buildSessionCookieHeader(options: {
  readonly cookieName: string;
  readonly token: string;
  readonly maxAgeSeconds: number;
  readonly secure: boolean;
}): string {
  const attributes = [
    `${options.cookieName}=${encodeURIComponent(options.token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.max(0, Math.floor(options.maxAgeSeconds))}`,
  ];
  if (options.secure) {
    attributes.push("Secure");
  }
  return attributes.join("; ");
}

export function buildClearSessionCookieHeader(options: {
  readonly cookieName: string;
  readonly secure: boolean;
}): string {
  const attributes = [`${options.cookieName}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (options.secure) {
    attributes.push("Secure");
  }
  return attributes.join("; ");
}
