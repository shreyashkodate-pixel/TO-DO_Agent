import { asOwnerId, isValidOwnerIdFormat } from "@/domain/ids";
import type { ActorIdentity, IdentityResolutionInput, IdentityResolver } from "@/domain/identity";
import { readCookieFromHeader } from "./auth-crypto";
import type { AppEnv } from "./env";
import { UnauthorizedError } from "./errors";

export const DEV_SYNTHETIC_OWNER_HEADER = "x-dev-synthetic-owner-id";

export interface FailClosedIdentityResolverOptions {
  readonly env: AppEnv;
  readonly serverInjectedOwnerId?: string;
  readonly allowDevHeaderOverride?: boolean;
  readonly testOverrideOwnerId?: string;
}

function readSingleHeader(
  headers: Record<string, string | string[] | undefined> | undefined,
  targetName: string,
): string | undefined {
  if (headers === undefined) {
    return undefined;
  }

  const normalizedTarget = targetName.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === normalizedTarget) {
      if (typeof value === "string") {
        return value;
      }
      return undefined;
    }
  }
  return undefined;
}

function assertAuthorizedSyntheticEnv(env: AppEnv): "development" | "test" {
  if (!env.syntheticIdentityEnabled || env.identityMode !== "synthetic") {
    throw new UnauthorizedError("Authentication is required; synthetic identity is disabled.");
  }

  if (env.effectiveEnv !== "development" && env.effectiveEnv !== "test") {
    throw new UnauthorizedError(
      `Synthetic identity is prohibited in environment '${env.effectiveEnv}'.`,
    );
  }

  return env.effectiveEnv;
}

function validateCandidateOwnerId(candidate: unknown, reasonLabel: string): string {
  if (!isValidOwnerIdFormat(candidate)) {
    throw new UnauthorizedError(
      `Invalid ${reasonLabel}: owner identity must match ^[A-Za-z0-9._:-]{1,128}$.`,
    );
  }
  return candidate;
}

/**
 * Server-side fail-closed IdentityResolver implementing OD-006 and Review Findings C-3 / C-8.
 * Never trusts client userId/ownerId payloads or model outputs and fails closed outside explicit dev/test opt-in.
 */
export class FailClosedIdentityResolver implements IdentityResolver {
  private readonly env: AppEnv;
  private readonly serverInjectedOwnerId: string | undefined;
  private readonly allowDevHeaderOverride: boolean;
  private readonly testOverrideOwnerId: string | undefined;

  constructor(options: FailClosedIdentityResolverOptions) {
    this.env = options.env;
    this.serverInjectedOwnerId = options.serverInjectedOwnerId;
    this.allowDevHeaderOverride = options.allowDevHeaderOverride ?? false;
    this.testOverrideOwnerId = options.testOverrideOwnerId;
  }

  async resolve(input?: IdentityResolutionInput): Promise<ActorIdentity> {
    const allowedEnv = assertAuthorizedSyntheticEnv(this.env);

    if (this.testOverrideOwnerId !== undefined) {
      if (allowedEnv !== "test") {
        throw new UnauthorizedError(
          "Trusted test identity overrides are strictly restricted to effectiveEnv === 'test'.",
        );
      }
      const validId = validateCandidateOwnerId(this.testOverrideOwnerId, "testOverrideOwnerId");
      return {
        ownerId: asOwnerId(validId),
        source: "synthetic_test",
        isSynthetic: true,
      };
    }

    if (this.serverInjectedOwnerId !== undefined) {
      const validId = validateCandidateOwnerId(this.serverInjectedOwnerId, "serverInjectedOwnerId");
      return {
        ownerId: asOwnerId(validId),
        source: allowedEnv === "test" ? "synthetic_test" : "synthetic_dev",
        isSynthetic: true,
      };
    }

    if (this.allowDevHeaderOverride) {
      if (allowedEnv !== "development") {
        throw new UnauthorizedError(
          "Development synthetic header override is restricted to effectiveEnv === 'development'.",
        );
      }
      const headerValue = readSingleHeader(input?.headers, DEV_SYNTHETIC_OWNER_HEADER);
      const validId = validateCandidateOwnerId(headerValue, DEV_SYNTHETIC_OWNER_HEADER);
      return {
        ownerId: asOwnerId(validId),
        source: "synthetic_dev",
        isSynthetic: true,
      };
    }

    throw new UnauthorizedError(
      "Authentication is required; no trusted server-side identity was provided.",
    );
  }
}

/**
 * Session-backed IdentityResolver for Phase 5 production authentication (OD-030).
 * Reads only the configured HTTP-only cookie and resolves the owner server-side.
 */
export class SessionIdentityResolver implements IdentityResolver {
  private readonly cookieName: string;
  private readonly resolveSessionUserId: (rawToken: string | undefined) => Promise<string | null>;

  constructor(options: {
    readonly cookieName: string;
    readonly resolveSessionUserId: (rawToken: string | undefined) => Promise<string | null>;
  }) {
    this.cookieName = options.cookieName;
    this.resolveSessionUserId = options.resolveSessionUserId;
  }

  async resolve(input?: IdentityResolutionInput): Promise<ActorIdentity> {
    const rawCookie = readSingleHeader(input?.headers, "cookie");
    const token = readCookieFromHeader(rawCookie, this.cookieName);
    if (!token) {
      throw new UnauthorizedError("Authentication is required.");
    }

    const userId = await this.resolveSessionUserId(token);
    if (userId === null) {
      throw new UnauthorizedError("Session is invalid or expired.");
    }

    const validId = validateCandidateOwnerId(userId, "sessionUserId");
    return {
      ownerId: asOwnerId(validId),
      source: "auth_session",
      isSynthetic: false,
    };
  }
}

/**
 * Trusted in-process test composition helper for binding testOverrideOwnerId without parsing HTTP headers.
 */
export function createTestIdentityResolver(options: {
  readonly env: AppEnv;
  readonly testOverrideOwnerId?: string;
  readonly serverInjectedOwnerId?: string;
}): FailClosedIdentityResolver {
  return new FailClosedIdentityResolver({
    env: options.env,
    testOverrideOwnerId: options.testOverrideOwnerId,
    serverInjectedOwnerId: options.serverInjectedOwnerId,
    allowDevHeaderOverride: false,
  });
}
