import { randomUUID } from "node:crypto";
import {
  isSessionActive,
  toPublicUserProfile,
  type AuthSession,
  type PublicUserProfile,
  type UserAccount,
} from "@/domain/auth";
import { asOwnerId, type OwnerId } from "@/domain/ids";
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from "@/infrastructure/auth-crypto";
import { ConflictError, UnauthorizedError, ValidationError } from "@/infrastructure/errors";
import type { AuthRepository } from "@/repositories/auth-repository";
import { loginRequestSchema, signupRequestSchema } from "@/validation/auth";
import type { ServiceClock } from "./service-context";

export interface AuthSessionResult {
  readonly user: PublicUserProfile;
  readonly token: string;
  readonly expiresAt: string;
  readonly maxAgeSeconds: number;
}

export interface AuthServiceOptions {
  readonly authRepository: AuthRepository;
  readonly clock: ServiceClock;
  readonly sessionTtlDays: number;
}

const DEFAULT_DUMMY_PASSWORD_HASH = hashPassword("karya-timing-equalizer-placeholder-secret");

/**
 * Application service for self-hosted email/password authentication and opaque HTTP-only sessions.
 * Uses scrypt + constant-time verification and stores only SHA-256 hashes of session tokens.
 */
export class AuthService {
  private readonly authRepository: AuthRepository;
  private readonly clock: ServiceClock;
  private readonly sessionTtlSeconds: number;

  constructor(options: AuthServiceOptions) {
    this.authRepository = options.authRepository;
    this.clock = options.clock;
    this.sessionTtlSeconds = Math.max(1, Math.floor(options.sessionTtlDays)) * 86_400;
  }

  private async issueSession(user: UserAccount): Promise<AuthSessionResult> {
    const nowIso = this.clock.nowIso();
    const expiresAtIso = new Date(Date.parse(nowIso) + this.sessionTtlSeconds * 1000).toISOString();
    const token = generateSessionToken();
    const tokenHash = hashSessionToken(token);

    const session: AuthSession = {
      id: randomUUID(),
      userId: user.id,
      tokenHash,
      createdAt: nowIso,
      expiresAt: expiresAtIso,
      revokedAt: null,
    };

    await this.authRepository.createSession(session);
    return {
      user: toPublicUserProfile(user),
      token,
      expiresAt: expiresAtIso,
      maxAgeSeconds: this.sessionTtlSeconds,
    };
  }

  async signup(rawInput: unknown): Promise<AuthSessionResult> {
    const parsed = signupRequestSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid signup input.", {
        issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      });
    }
    const input = parsed.data;
    const existing = await this.authRepository.findUserByEmail(input.email);
    if (existing !== null) {
      throw new ConflictError("An account with this email already exists.");
    }

    const nowIso = this.clock.nowIso();
    const user: UserAccount = {
      id: asOwnerId(`usr_${randomUUID()}`),
      email: input.email,
      displayName: input.displayName,
      passwordHash: hashPassword(input.password),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const created = await this.authRepository.createUser(user);
    return this.issueSession(created);
  }

  async login(rawInput: unknown): Promise<AuthSessionResult> {
    const parsed = loginRequestSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid login input.", {
        issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      });
    }
    const input = parsed.data;
    const user = await this.authRepository.findUserByEmail(input.email);

    // Run constant-time verification even when user does not exist to prevent timing enumeration.
    const passwordMatches = verifyPassword(
      input.password,
      user !== null ? user.passwordHash : DEFAULT_DUMMY_PASSWORD_HASH,
    );

    if (user === null || !passwordMatches) {
      throw new UnauthorizedError("Invalid email or password.");
    }

    return this.issueSession(user);
  }

  async resolveUserBySessionToken(rawToken: string | undefined): Promise<PublicUserProfile | null> {
    if (!rawToken || rawToken.trim().length === 0) {
      return null;
    }
    const tokenHash = hashSessionToken(rawToken);
    const session = await this.authRepository.findSessionByTokenHash(tokenHash);
    if (session === null) {
      return null;
    }
    if (!isSessionActive(session, this.clock.nowIso())) {
      return null;
    }
    const user = await this.authRepository.findUserById(session.userId);
    if (user === null) {
      return null;
    }
    return toPublicUserProfile(user);
  }

  async logoutBySessionToken(rawToken: string | undefined): Promise<boolean> {
    if (!rawToken || rawToken.trim().length === 0) {
      return false;
    }
    const tokenHash = hashSessionToken(rawToken);
    return this.authRepository.revokeSessionByTokenHash(tokenHash, this.clock.nowIso());
  }

  async revokeAllSessionsForUser(userId: OwnerId): Promise<number> {
    return this.authRepository.revokeAllSessionsForUser(userId, this.clock.nowIso());
  }
}

export function createAuthService(options: AuthServiceOptions): AuthService {
  return new AuthService(options);
}
