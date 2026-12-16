import { describe, expect, it } from "vitest";
import { parseEnv, type AppEnv } from "@/infrastructure/env";
import { UnauthorizedError } from "@/infrastructure/errors";
import {
  createTestIdentityResolver,
  FailClosedIdentityResolver,
} from "@/infrastructure/identity-resolver";

function makeEnv(
  nodeEnv: "development" | "test" | "staging" | "preview" | "production",
  synthetic = false,
): AppEnv {
  return parseEnv({
    NODE_ENV: nodeEnv,
    IDENTITY_MODE: synthetic ? "synthetic" : "disabled",
    ENABLE_SYNTHETIC_IDENTITY: synthetic ? "true" : "false",
  });
}

describe("infrastructure/identity-resolver (OD-006, C-3, C-8)", () => {
  it("fails closed by default across all environments when synthetic identity is disabled", async () => {
    for (const envName of ["production", "staging", "preview", "development", "test"] as const) {
      const env = makeEnv(envName, false);
      const resolver = new FailClosedIdentityResolver({
        env,
        serverInjectedOwnerId: "owner-default",
        allowDevHeaderOverride: true,
        testOverrideOwnerId: "owner-test",
      });

      await expect(
        resolver.resolve({
          headers: {
            "x-dev-synthetic-owner-id": "forged-dev",
            "x-user-id": "forged-user",
            "x-owner-id": "forged-owner",
          },
        }),
      ).rejects.toBeInstanceOf(UnauthorizedError);
    }
  });

  it("rejects synthetic resolution in production, staging, and preview even with tampered flags", async () => {
    for (const envName of ["production", "staging", "preview"] as const) {
      const tamperedEnv: AppEnv = {
        ...makeEnv(envName, false),
        identityMode: "synthetic",
        enableSyntheticIdentity: true,
        syntheticIdentityEnabled: true,
      };
      const resolver = new FailClosedIdentityResolver({
        env: tamperedEnv,
        serverInjectedOwnerId: "prod-auto-created",
        allowDevHeaderOverride: true,
        testOverrideOwnerId: "test-user",
      });

      await expect(
        resolver.resolve({
          headers: { "x-dev-synthetic-owner-id": "prod-forged" },
        }),
      ).rejects.toBeInstanceOf(UnauthorizedError);
    }
  });

  it("enforces trust hierarchy in development: ignores forged headers, rejects testOverrideOwnerId, and gates dev header override", async () => {
    const devEnv = makeEnv("development", true);

    // 1. Server-injected identity wins and cannot be overridden by forged headers
    const serverBound = new FailClosedIdentityResolver({
      env: devEnv,
      serverInjectedOwnerId: "dev-server-owner",
    });
    const identity = await serverBound.resolve({
      headers: {
        "x-dev-synthetic-owner-id": "attacker-owner",
        "x-user-id": "attacker-user",
        "x-owner-id": "attacker-owner-2",
      },
    });
    expect(identity).toEqual({
      ownerId: "dev-server-owner",
      source: "synthetic_dev",
      isSynthetic: true,
    });

    // 2. Without server default and with header override disabled (default), forged headers fail closed
    const noDefault = new FailClosedIdentityResolver({ env: devEnv });
    await expect(
      noDefault.resolve({
        headers: {
          "x-dev-synthetic-owner-id": "attacker-owner",
          "x-user-id": "attacker-user",
        },
      }),
    ).rejects.toBeInstanceOf(UnauthorizedError);

    // 3. testOverrideOwnerId is strictly rejected in development
    const devWithTestOverride = new FailClosedIdentityResolver({
      env: devEnv,
      testOverrideOwnerId: "owner-test",
    });
    await expect(devWithTestOverride.resolve()).rejects.toBeInstanceOf(UnauthorizedError);

    // 4. Explicit allowDevHeaderOverride accepts only x-dev-synthetic-owner-id and ignores x-user-id/x-owner-id
    const headerAllowed = new FailClosedIdentityResolver({
      env: devEnv,
      allowDevHeaderOverride: true,
    });
    const devFromHeader = await headerAllowed.resolve({
      headers: {
        "X-Dev-Synthetic-Owner-Id": "local-dev-1",
        "x-user-id": "attacker-user",
        "x-owner-id": "attacker-owner",
      },
    });
    expect(devFromHeader).toEqual({
      ownerId: "local-dev-1",
      source: "synthetic_dev",
      isSynthetic: true,
    });

    await expect(
      headerAllowed.resolve({
        headers: { "x-user-id": "attacker-user", "x-owner-id": "attacker-owner" },
      }),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("restricts testOverrideOwnerId to test environment and ignores untrusted headers/payloads", async () => {
    const testEnv = makeEnv("test", true);

    const testResolver = createTestIdentityResolver({
      env: testEnv,
      testOverrideOwnerId: "owner-test-a",
    });

    const forgedPayloadInput = {
      headers: {
        "x-user-id": "forged-user",
        "x-owner-id": "forged-owner",
        "x-dev-synthetic-owner-id": "forged-dev",
      },
      userId: "forged-body-user",
      ownerId: "forged-body-owner",
    };

    const resolved = await testResolver.resolve(forgedPayloadInput);
    expect(resolved).toEqual({
      ownerId: "owner-test-a",
      source: "synthetic_test",
      isSynthetic: true,
    });

    // allowDevHeaderOverride must not activate in test environment
    const devHeaderInTest = new FailClosedIdentityResolver({
      env: testEnv,
      allowDevHeaderOverride: true,
    });
    await expect(
      devHeaderInTest.resolve({ headers: { "x-dev-synthetic-owner-id": "dev-in-test" } }),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("rejects empty, whitespace, oversized, array, or control-character ownerId values", async () => {
    const devEnv = makeEnv("development", true);
    const testEnv = makeEnv("test", true);

    const badValues = [
      "",
      "   ",
      " leading-space",
      "trailing-space ",
      "has space",
      "has\nnewline",
      "has\u0000null",
      "a".repeat(129),
    ];

    for (const bad of badValues) {
      const testRes = createTestIdentityResolver({
        env: testEnv,
        testOverrideOwnerId: bad,
      });
      await expect(testRes.resolve()).rejects.toBeInstanceOf(UnauthorizedError);

      const devRes = new FailClosedIdentityResolver({
        env: devEnv,
        allowDevHeaderOverride: true,
      });
      await expect(
        devRes.resolve({ headers: { "x-dev-synthetic-owner-id": bad } }),
      ).rejects.toBeInstanceOf(UnauthorizedError);
    }

    const arrayHeaderRes = new FailClosedIdentityResolver({
      env: devEnv,
      allowDevHeaderOverride: true,
    });
    await expect(
      arrayHeaderRes.resolve({ headers: { "x-dev-synthetic-owner-id": ["owner-a", "owner-b"] } }),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });
});
