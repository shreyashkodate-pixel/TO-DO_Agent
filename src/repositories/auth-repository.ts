import type { AuthSession, UserAccount } from "@/domain/auth";
import type { OwnerId } from "@/domain/ids";

export interface AuthRepository {
  findUserByEmail(email: string): Promise<UserAccount | null>;
  findUserById(userId: OwnerId): Promise<UserAccount | null>;
  createUser(user: UserAccount): Promise<UserAccount>;
  createSession(session: AuthSession): Promise<AuthSession>;
  findSessionByTokenHash(tokenHash: string): Promise<AuthSession | null>;
  revokeSessionByTokenHash(tokenHash: string, revokedAtIso: string): Promise<boolean>;
  revokeAllSessionsForUser(userId: OwnerId, revokedAtIso: string): Promise<number>;
}
