import { describe, expect, it } from "vitest";
import {
  DEFAULT_AGENT_MAX_STEPS,
  DEFAULT_CONFIRMATION_EXPIRY_MINUTES,
  DEFAULT_CONVERSATION_MAX_MESSAGES,
  EnvValidationError,
  parseEnv,
} from "@/infrastructure/env";

describe("parseEnv", () => {
  it("applies OD-008 operational defaults and disables synthetic identity by default", () => {
    const env = parseEnv({
      NODE_ENV: "development",
    });

    expect(env.nodeEnv).toBe("development");
    expect(env.effectiveEnv).toBe("development");
    expect(env.aiMode).toBe("mock");
    expect(env.agentMaxSteps).toBe(DEFAULT_AGENT_MAX_STEPS);
    expect(env.agentMaxSteps).toBe(8);
    expect(env.conversationMaxMessages).toBe(DEFAULT_CONVERSATION_MAX_MESSAGES);
    expect(env.conversationMaxMessages).toBe(30);
    expect(env.confirmationExpiryMinutes).toBe(DEFAULT_CONFIRMATION_EXPIRY_MINUTES);
    expect(env.confirmationExpiryMinutes).toBe(10);
    expect(env.identityMode).toBe("disabled");
    expect(env.enableSyntheticIdentity).toBe(false);
    expect(env.syntheticIdentityEnabled).toBe(false);
    expect(env.logLevel).toBe("info");
  });

  it("accepts configured bounded operational limits", () => {
    const env = parseEnv({
      NODE_ENV: "test",
      AGENT_MAX_STEPS: "12",
      CONVERSATION_MAX_MESSAGES: "40",
      CONFIRMATION_EXPIRY_MINUTES: "15",
      LOG_LEVEL: "debug",
    });

    expect(env.agentMaxSteps).toBe(12);
    expect(env.conversationMaxMessages).toBe(40);
    expect(env.confirmationExpiryMinutes).toBe(15);
    expect(env.logLevel).toBe("debug");
  });

  it("allows synthetic identity only with explicit opt-in in development or test", () => {
    const devEnv = parseEnv({
      NODE_ENV: "development",
      IDENTITY_MODE: "synthetic",
      ENABLE_SYNTHETIC_IDENTITY: "true",
    });
    expect(devEnv.syntheticIdentityEnabled).toBe(true);

    const testEnv = parseEnv({
      NODE_ENV: "test",
      APP_ENV: "test",
      IDENTITY_MODE: "synthetic",
      ENABLE_SYNTHETIC_IDENTITY: "true",
    });
    expect(testEnv.syntheticIdentityEnabled).toBe(true);
  });

  it("permits production, staging, and preview environments only when synthetic identity is disabled", () => {
    const prod = parseEnv({ NODE_ENV: "production" });
    expect(prod.effectiveEnv).toBe("production");
    expect(prod.syntheticIdentityEnabled).toBe(false);

    const staging = parseEnv({ NODE_ENV: "production", APP_ENV: "staging" });
    expect(staging.effectiveEnv).toBe("staging");
    expect(staging.syntheticIdentityEnabled).toBe(false);

    const preview = parseEnv({ NODE_ENV: "production", VERCEL_ENV: "preview" });
    expect(preview.effectiveEnv).toBe("preview");
    expect(preview.syntheticIdentityEnabled).toBe(false);
  });

  it("rejects synthetic identity in production, staging, and preview environments", () => {
    expect(() =>
      parseEnv({
        NODE_ENV: "production",
        IDENTITY_MODE: "synthetic",
        ENABLE_SYNTHETIC_IDENTITY: "true",
      }),
    ).toThrowError(EnvValidationError);

    expect(() =>
      parseEnv({
        NODE_ENV: "staging",
        IDENTITY_MODE: "synthetic",
        ENABLE_SYNTHETIC_IDENTITY: "true",
      }),
    ).toThrowError(EnvValidationError);

    expect(() =>
      parseEnv({
        NODE_ENV: "production",
        APP_ENV: "staging",
        IDENTITY_MODE: "synthetic",
        ENABLE_SYNTHETIC_IDENTITY: "true",
      }),
    ).toThrowError(EnvValidationError);

    expect(() =>
      parseEnv({
        NODE_ENV: "preview",
        IDENTITY_MODE: "synthetic",
        ENABLE_SYNTHETIC_IDENTITY: "true",
      }),
    ).toThrowError(EnvValidationError);

    expect(() =>
      parseEnv({
        NODE_ENV: "production",
        VERCEL_ENV: "preview",
        IDENTITY_MODE: "synthetic",
        ENABLE_SYNTHETIC_IDENTITY: "true",
      }),
    ).toThrowError(EnvValidationError);
  });

  it("fails closed on missing, empty, unknown, or ambiguous/conflicting environment configuration", () => {
    expect(() => parseEnv({})).toThrowError(EnvValidationError);
    expect(() => parseEnv({ NODE_ENV: "" })).toThrowError(EnvValidationError);
    expect(() => parseEnv({ NODE_ENV: "   " })).toThrowError(EnvValidationError);
    expect(() => parseEnv({ NODE_ENV: "qa" })).toThrowError(EnvValidationError);
    expect(() => parseEnv({ NODE_ENV: "development", APP_ENV: "qa" })).toThrowError(
      EnvValidationError,
    );

    // Conflicting environment combinations
    expect(() =>
      parseEnv({
        NODE_ENV: "production",
        APP_ENV: "development",
      }),
    ).toThrowError(EnvValidationError);

    expect(() =>
      parseEnv({
        NODE_ENV: "development",
        APP_ENV: "production",
      }),
    ).toThrowError(EnvValidationError);

    expect(() =>
      parseEnv({
        NODE_ENV: "production",
        APP_ENV: "staging",
        VERCEL_ENV: "preview",
      }),
    ).toThrowError(EnvValidationError);

    // Half-enabled / ambiguous synthetic opt-in
    expect(() =>
      parseEnv({
        NODE_ENV: "development",
        ENABLE_SYNTHETIC_IDENTITY: "true",
      }),
    ).toThrowError(EnvValidationError);

    expect(() =>
      parseEnv({
        NODE_ENV: "development",
        IDENTITY_MODE: "synthetic",
      }),
    ).toThrowError(EnvValidationError);
  });

  it("rejects non-mock AI_MODE while OD-010 is open and never leaks raw values in error messages", () => {
    const sentinelSecret = "sk-live-secret-token-value-99999";

    let caughtError: unknown;
    try {
      parseEnv({
        NODE_ENV: "development",
        AI_MODE: sentinelSecret,
        OPENAI_API_KEY: sentinelSecret,
      });
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(EnvValidationError);
    expect((caughtError as Error).message).not.toContain(sentinelSecret);
  });

  it("rejects invalid operational limit bounds", () => {
    expect(() =>
      parseEnv({
        NODE_ENV: "test",
        AGENT_MAX_STEPS: "0",
      }),
    ).toThrowError(EnvValidationError);

    expect(() =>
      parseEnv({
        NODE_ENV: "test",
        CONFIRMATION_EXPIRY_MINUTES: "not-a-number",
      }),
    ).toThrowError(EnvValidationError);
  });
});
