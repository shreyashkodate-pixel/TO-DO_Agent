import type { AuthSession, UserAccount } from "@/domain/auth";
import type { OwnerId } from "@/domain/ids";
import { ConflictError } from "@/infrastructure/errors";
import type { AuthRepository } from "@/repositories/auth-repository";

/**
 * Deterministic in-memory AuthRepository for offline tests and STORAGE_MODE=memory.
 * Process-scoped via globalThis so separate Next.js route bundles share users and sessions.
 */
interface InMemoryAuthState {
  readonly usersById: Map<string, UserAccount>;
  readonly userIdByEmail: Map<string, string>;
  readonly sessionsByTokenHash: Map<string, AuthSession>;
}

export class InMemoryAuthRepository implements AuthRepository {
  private readonly state: InMemoryAuthState;

  constructor(state?: InMemoryAuthState) {
    this.state = state ?? {
      usersById: new Map(),
      userIdByEmail: new Map(),
      sessionsByTokenHash: new Map(),
    };
  }

  async findUserByEmail(email: string): Promise<UserAccount | null> {
    const normalized = email.trim().toLowerCase();
    const id = this.state.userIdByEmail.get(normalized);
    if (id === undefined) {
      return null;
    }
    return this.state.usersById.get(id) ?? null;
  }

  async findUserById(userId: OwnerId): Promise<UserAccount | null> {
    return this.state.usersById.get(userId) ?? null;
  }

  async createUser(user: UserAccount): Promise<UserAccount> {
    const normalizedEmail = user.email.trim().toLowerCase();
    if (this.state.userIdByEmail.has(normalizedEmail)) {
      throw new ConflictError("An account with this email already exists.");
    }
    const stored: UserAccount = {
      ...user,
      email: normalizedEmail,
    };
    this.state.usersById.set(stored.id, stored);
    this.state.userIdByEmail.set(normalizedEmail, stored.id);
    return stored;
  }

  async createSession(session: AuthSession): Promise<AuthSession> {
    this.state.sessionsByTokenHash.set(session.tokenHash, { ...session });
    return { ...session };
  }

  async findSessionByTokenHash(tokenHash: string): Promise<AuthSession | null> {
    const session = this.state.sessionsByTokenHash.get(tokenHash);
    return session ? { ...session } : null;
  }

  async revokeSessionByTokenHash(tokenHash: string, revokedAtIso: string): Promise<boolean> {
    const existing = this.state.sessionsByTokenHash.get(tokenHash);
    if (!existing || existing.revokedAt !== null) {
      return false;
    }
    this.state.sessionsByTokenHash.set(tokenHash, {
      ...existing,
      revokedAt: revokedAtIso,
    });
    return true;
  }

  async revokeAllSessionsForUser(userId: OwnerId, revokedAtIso: string): Promise<number> {
    let count = 0;
    for (const [tokenHash, session] of this.state.sessionsByTokenHash) {
      if (session.userId === userId && session.revokedAt === null) {
        this.state.sessionsByTokenHash.set(tokenHash, {
          ...session,
          revokedAt: revokedAtIso,
        });
        count += 1;
      }
    }
    return count;
  }
}
