import type { AuthSession, UserAccount } from "@/domain/auth";
import { asOwnerId, type OwnerId } from "@/domain/ids";
import { ConflictError } from "@/infrastructure/errors";
import type { AuthRepository } from "@/repositories/auth-repository";
import type { PostgresClientHandle } from "./client";

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
  created_at: Date | string;
  updated_at: Date | string;
}

interface SessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  created_at: Date | string;
  expires_at: Date | string;
  revoked_at: Date | string | null;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapUserRow(row: UserRow): UserAccount {
  return {
    id: asOwnerId(row.id),
    email: row.email,
    displayName: row.display_name,
    passwordHash: row.password_hash,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapSessionRow(row: SessionRow): AuthSession {
  return {
    id: row.id,
    userId: asOwnerId(row.user_id),
    tokenHash: row.token_hash,
    createdAt: toIso(row.created_at),
    expiresAt: toIso(row.expires_at),
    revokedAt: row.revoked_at === null ? null : toIso(row.revoked_at),
  };
}

/**
 * PostgreSQL-backed AuthRepository using parameterized SQL against auth_users and auth_sessions.
 * Never logs raw tokens, emails, or password hashes.
 */
export class DrizzleAuthRepository implements AuthRepository {
  private readonly pgClient: PostgresClientHandle;

  constructor(pgClient: PostgresClientHandle) {
    this.pgClient = pgClient;
  }

  private async withClient<T>(
    fn: (client: Awaited<ReturnType<PostgresClientHandle["pool"]["connect"]>>) => Promise<T>,
  ): Promise<T> {
    const client = await this.pgClient.pool.connect();
    try {
      return await fn(client);
    } finally {
      client.release();
    }
  }

  async findUserByEmail(email: string): Promise<UserAccount | null> {
    const normalized = email.trim().toLowerCase();
    return this.withClient(async (client) => {
      const res = await client.query<UserRow>(
        `SELECT id, email, display_name, password_hash, created_at, updated_at
         FROM auth_users
         WHERE lower(btrim(email)) = $1
         LIMIT 1`,
        [normalized],
      );
      const row = res.rows[0];
      return row ? mapUserRow(row) : null;
    });
  }

  async findUserById(userId: OwnerId): Promise<UserAccount | null> {
    return this.withClient(async (client) => {
      const res = await client.query<UserRow>(
        `SELECT id, email, display_name, password_hash, created_at, updated_at
         FROM auth_users
         WHERE id = $1
         LIMIT 1`,
        [userId],
      );
      const row = res.rows[0];
      return row ? mapUserRow(row) : null;
    });
  }

  async createUser(user: UserAccount): Promise<UserAccount> {
    return this.withClient(async (client) => {
      try {
        const res = await client.query<UserRow>(
          `INSERT INTO auth_users (id, email, display_name, password_hash, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz)
           RETURNING id, email, display_name, password_hash, created_at, updated_at`,
          [
            user.id,
            user.email.trim().toLowerCase(),
            user.displayName,
            user.passwordHash,
            user.createdAt,
            user.updatedAt,
          ],
        );
        const row = res.rows[0];
        if (!row) {
          throw new Error("Failed to insert auth_users row.");
        }
        return mapUserRow(row);
      } catch (err) {
        const code = (err as { code?: string })?.code;
        if (code === "23505") {
          throw new ConflictError("An account with this email already exists.");
        }
        throw err;
      }
    });
  }

  async createSession(session: AuthSession): Promise<AuthSession> {
    return this.withClient(async (client) => {
      const res = await client.query<SessionRow>(
        `INSERT INTO auth_sessions (id, user_id, token_hash, created_at, expires_at, revoked_at)
         VALUES ($1::uuid, $2, $3, $4::timestamptz, $5::timestamptz, $6::timestamptz)
         RETURNING id, user_id, token_hash, created_at, expires_at, revoked_at`,
        [
          session.id,
          session.userId,
          session.tokenHash,
          session.createdAt,
          session.expiresAt,
          session.revokedAt,
        ],
      );
      const row = res.rows[0];
      if (!row) {
        throw new Error("Failed to insert auth_sessions row.");
      }
      return mapSessionRow(row);
    });
  }

  async findSessionByTokenHash(tokenHash: string): Promise<AuthSession | null> {
    return this.withClient(async (client) => {
      const res = await client.query<SessionRow>(
        `SELECT id, user_id, token_hash, created_at, expires_at, revoked_at
         FROM auth_sessions
         WHERE token_hash = $1
         LIMIT 1`,
        [tokenHash],
      );
      const row = res.rows[0];
      return row ? mapSessionRow(row) : null;
    });
  }

  async revokeSessionByTokenHash(tokenHash: string, revokedAtIso: string): Promise<boolean> {
    return this.withClient(async (client) => {
      const res = await client.query(
        `UPDATE auth_sessions
         SET revoked_at = $2::timestamptz
         WHERE token_hash = $1 AND revoked_at IS NULL`,
        [tokenHash, revokedAtIso],
      );
      return (res.rowCount ?? 0) > 0;
    });
  }

  async revokeAllSessionsForUser(userId: OwnerId, revokedAtIso: string): Promise<number> {
    return this.withClient(async (client) => {
      const res = await client.query(
        `UPDATE auth_sessions
         SET revoked_at = $2::timestamptz
         WHERE user_id = $1 AND revoked_at IS NULL`,
        [userId, revokedAtIso],
      );
      return res.rowCount ?? 0;
    });
  }
}
