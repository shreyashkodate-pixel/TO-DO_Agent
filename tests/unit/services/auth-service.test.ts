import { describe, expect, it } from "vitest";
import { ConflictError, UnauthorizedError, ValidationError } from "@/infrastructure/errors";
import { InMemoryAuthRepository } from "@/repositories/in-memory/in-memory-auth-repository";
import { createAuthService } from "@/services/auth-service";

describe("AuthService", () => {
  function setup(initialIso = "2027-01-01T12:00:00.000Z") {
    let nowIso = initialIso;
    const authRepository = new InMemoryAuthRepository();
    const authService = createAuthService({
      authRepository,
      clock: { nowIso: () => nowIso },
      sessionTtlDays: 7,
    });
    return {
      authService,
      setNow: (iso: string) => {
        nowIso = iso;
      },
    };
  }

  it("signs up, rejects duplicate email, logs in, resolves active session, and expires/revokes cleanly", async () => {
    const { authService, setNow } = setup();

    const created = await authService.signup({
      email: "  Alice@Example.com ",
      password: "strong-password-123",
      displayName: "Alice",
    });

    expect(created.user.email).toBe("alice@example.com");
    expect(created.user.displayName).toBe("Alice");
    expect(created.user.id.startsWith("usr_")).toBe(true);
    expect("passwordHash" in created.user).toBe(false);

    await expect(
      authService.signup({
        email: "alice@example.com",
        password: "another-password-123",
        displayName: "Alice Duplicate",
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    await expect(
      authService.signup({
        email: "bad-email",
        password: "short",
        displayName: "",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      authService.login({
        email: "alice@example.com",
        password: "wrong-password",
      }),
    ).rejects.toBeInstanceOf(UnauthorizedError);

    const loggedIn = await authService.login({
      email: "alice@example.com",
      password: "strong-password-123",
    });
    expect(loggedIn.user.id).toBe(created.user.id);

    const resolved = await authService.resolveUserBySessionToken(loggedIn.token);
    expect(resolved?.id).toBe(created.user.id);

    // Revoking logs out that session
    expect(await authService.logoutBySessionToken(loggedIn.token)).toBe(true);
    expect(await authService.resolveUserBySessionToken(loggedIn.token)).toBeNull();

    // Original signup session expires after TTL
    setNow("2027-01-10T12:00:00.000Z");
    expect(await authService.resolveUserBySessionToken(created.token)).toBeNull();
  });
});
