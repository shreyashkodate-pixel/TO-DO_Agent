import type { OwnerId } from "./ids";

export type IdentitySource = "synthetic_dev" | "synthetic_test" | "auth_session";

/**
 * Trusted server-resolved actor identity bound to every domain and repository call.
 */
export interface ActorIdentity {
  readonly ownerId: OwnerId;
  readonly source: IdentitySource;
  readonly isSynthetic: boolean;
}

/**
 * Untrusted transport/request inputs passed into IdentityResolver.
 */
export interface IdentityResolutionInput {
  readonly headers?: Record<string, string | string[] | undefined>;
  readonly requestId?: string;
  readonly timezone?: string;
}

/**
 * Fully resolved server-side request context propagated to services and tools.
 */
export interface TrustedRequestContext {
  readonly identity: ActorIdentity;
  readonly requestId: string;
  readonly timezone: string;
}

/**
 * Server-side identity resolution port implemented by FailClosedIdentityResolver.
 */
export interface IdentityResolver {
  resolve(input?: IdentityResolutionInput): Promise<ActorIdentity>;
}
