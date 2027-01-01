import type { OwnerId } from "./ids";

/**
 * Persisted user account record. Never return passwordHash in API responses or logs.
 */
export interface UserAccount {
  readonly id: OwnerId;
  readonly email: string;
  readonly displayName: string;
  readonly passwordHash: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * Safe public projection of an authenticated user account.
 */
export interface PublicUserProfile {
  readonly id: OwnerId;
  readonly email: string;
  readonly displayName: string;
  readonly createdAt: string;
}

/**
 * Persisted opaque session record storing only a SHA-256 hash of the cookie token.
 */
export interface AuthSession {
  readonly id: string;
  readonly userId: OwnerId;
  readonly tokenHash: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly revokedAt: string | null;
}

export function toPublicUserProfile(user: UserAccount): PublicUserProfile {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    createdAt: user.createdAt,
  };
}

export function isSessionActive(session: AuthSession, nowIso: string): boolean {
  if (session.revokedAt !== null) {
    return false;
  }
  return Date.parse(session.expiresAt) > Date.parse(nowIso);
}
