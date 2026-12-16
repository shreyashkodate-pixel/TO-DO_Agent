import { z } from "zod";
import { type LogLevel } from "./logger";

export const KNOWN_ENVIRONMENTS = [
  "development",
  "test",
  "staging",
  "preview",
  "production",
] as const;

export type KnownEnvironment = (typeof KNOWN_ENVIRONMENTS)[number];
export type SyntheticAllowedEnvironment = "development" | "test";

export const DEFAULT_AGENT_MAX_STEPS = 8;
export const DEFAULT_CONVERSATION_MAX_MESSAGES = 30;
export const DEFAULT_CONFIRMATION_EXPIRY_MINUTES = 10;

export class EnvValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EnvValidationError";
  }
}

export interface AppEnv {
  nodeEnv: KnownEnvironment;
  appEnv: KnownEnvironment;
  effectiveEnv: KnownEnvironment;
  aiMode: "mock";
  agentMaxSteps: number;
  conversationMaxMessages: number;
  confirmationExpiryMinutes: number;
  identityMode: "disabled" | "synthetic";
  enableSyntheticIdentity: boolean;
  syntheticIdentityEnabled: boolean;
  logLevel: LogLevel;
}

const positiveBoundedInt = (name: string, defaultValue: number, maxValue: number) =>
  z.preprocess(
    (raw) => {
      if (raw === undefined || raw === "") {
        return defaultValue;
      }
      if (typeof raw === "string") {
        const trimmed = raw.trim();
        if (!/^\d+$/.test(trimmed)) {
          return Number.NaN;
        }
        return Number(trimmed);
      }
      return raw;
    },
    z
      .number()
      .int(`${name} must be an integer.`)
      .min(1, `${name} must be at least 1.`)
      .max(maxValue, `${name} must be at most ${maxValue}.`),
  );

function parseKnownEnvironment(rawValue: string | undefined, varName: string): KnownEnvironment {
  if (rawValue === undefined) {
    throw new EnvValidationError(`${varName} is required and must be explicitly configured.`);
  }

  const normalized = rawValue.trim().toLowerCase();
  if (normalized.length === 0) {
    throw new EnvValidationError(`${varName} must not be empty.`);
  }

  if (!(KNOWN_ENVIRONMENTS as readonly string[]).includes(normalized)) {
    throw new EnvValidationError(`${varName} must be one of: ${KNOWN_ENVIRONMENTS.join(", ")}.`);
  }

  return normalized as KnownEnvironment;
}

function resolveEffectiveEnvironment(rawEnv: Record<string, string | undefined>): {
  nodeEnv: KnownEnvironment;
  appEnv: KnownEnvironment;
  effectiveEnv: KnownEnvironment;
} {
  const nodeEnv = parseKnownEnvironment(rawEnv.NODE_ENV, "NODE_ENV");

  const appEnv =
    rawEnv.APP_ENV !== undefined ? parseKnownEnvironment(rawEnv.APP_ENV, "APP_ENV") : nodeEnv;

  const vercelEnv =
    rawEnv.VERCEL_ENV !== undefined
      ? parseKnownEnvironment(rawEnv.VERCEL_ENV, "VERCEL_ENV")
      : undefined;

  if (
    (nodeEnv === "development" || nodeEnv === "test") &&
    ((rawEnv.APP_ENV !== undefined && appEnv !== nodeEnv) ||
      (vercelEnv !== undefined && vercelEnv !== nodeEnv))
  ) {
    throw new EnvValidationError(
      "Ambiguous environment configuration: NODE_ENV conflicts with APP_ENV or VERCEL_ENV.",
    );
  }

  if (appEnv === "development" || appEnv === "test") {
    if (nodeEnv !== appEnv) {
      throw new EnvValidationError(
        "Ambiguous environment configuration: APP_ENV cannot select development/test when NODE_ENV differs.",
      );
    }
  }

  if (vercelEnv === "development" || vercelEnv === "test") {
    if (nodeEnv !== vercelEnv) {
      throw new EnvValidationError(
        "Ambiguous environment configuration: VERCEL_ENV cannot select development/test when NODE_ENV differs.",
      );
    }
  }

  if (rawEnv.APP_ENV !== undefined && vercelEnv !== undefined && appEnv !== vercelEnv) {
    throw new EnvValidationError(
      "Ambiguous environment configuration: APP_ENV and VERCEL_ENV disagree.",
    );
  }

  const effectiveEnv = vercelEnv ?? appEnv;
  return { nodeEnv, appEnv, effectiveEnv };
}

function parseSyntheticIdentityConfig(
  rawEnv: Record<string, string | undefined>,
  effectiveEnv: KnownEnvironment,
): {
  identityMode: "disabled" | "synthetic";
  enableSyntheticIdentity: boolean;
  syntheticIdentityEnabled: boolean;
} {
  const rawMode = rawEnv.IDENTITY_MODE;
  const rawEnable = rawEnv.ENABLE_SYNTHETIC_IDENTITY;

  const normalizedMode = rawMode === undefined ? "disabled" : rawMode.trim().toLowerCase();
  if (normalizedMode !== "disabled" && normalizedMode !== "synthetic") {
    throw new EnvValidationError("IDENTITY_MODE must be either 'disabled' or 'synthetic'.");
  }

  const normalizedEnable = rawEnable === undefined ? "false" : rawEnable.trim().toLowerCase();
  if (normalizedEnable !== "false" && normalizedEnable !== "true") {
    throw new EnvValidationError("ENABLE_SYNTHETIC_IDENTITY must be either 'true' or 'false'.");
  }

  const enableSyntheticIdentity = normalizedEnable === "true";
  const wantsSynthetic = normalizedMode === "synthetic" || enableSyntheticIdentity;

  if (!wantsSynthetic) {
    return {
      identityMode: "disabled",
      enableSyntheticIdentity: false,
      syntheticIdentityEnabled: false,
    };
  }

  if (normalizedMode !== "synthetic" || !enableSyntheticIdentity) {
    throw new EnvValidationError(
      "Ambiguous synthetic identity opt-in: both IDENTITY_MODE=synthetic and ENABLE_SYNTHETIC_IDENTITY=true are required.",
    );
  }

  if (effectiveEnv !== "development" && effectiveEnv !== "test") {
    throw new EnvValidationError(
      "Synthetic identity is strictly prohibited outside development and test environments.",
    );
  }

  return {
    identityMode: "synthetic",
    enableSyntheticIdentity: true,
    syntheticIdentityEnabled: true,
  };
}

/**
 * Validates environment configuration using fail-closed rules without exposing raw secret values.
 */
export function parseEnv(rawEnv: Record<string, string | undefined>): AppEnv {
  const { nodeEnv, appEnv, effectiveEnv } = resolveEffectiveEnvironment(rawEnv);

  const syntheticConfig = parseSyntheticIdentityConfig(rawEnv, effectiveEnv);

  const rawAiMode = rawEnv.AI_MODE === undefined ? "mock" : rawEnv.AI_MODE.trim().toLowerCase();
  if (rawAiMode !== "mock") {
    throw new EnvValidationError(
      "AI_MODE must be 'mock' while OD-010 (LLM provider/model selection) remains OPEN.",
    );
  }

  const rawLogLevel =
    rawEnv.LOG_LEVEL === undefined ? "info" : rawEnv.LOG_LEVEL.trim().toLowerCase();
  if (!["debug", "info", "warn", "error"].includes(rawLogLevel)) {
    throw new EnvValidationError("LOG_LEVEL must be one of: debug, info, warn, error.");
  }

  const limitsSchema = z.object({
    agentMaxSteps: positiveBoundedInt("AGENT_MAX_STEPS", DEFAULT_AGENT_MAX_STEPS, 50),
    conversationMaxMessages: positiveBoundedInt(
      "CONVERSATION_MAX_MESSAGES",
      DEFAULT_CONVERSATION_MAX_MESSAGES,
      200,
    ),
    confirmationExpiryMinutes: positiveBoundedInt(
      "CONFIRMATION_EXPIRY_MINUTES",
      DEFAULT_CONFIRMATION_EXPIRY_MINUTES,
      1440,
    ),
  });

  const parsedLimits = limitsSchema.safeParse({
    agentMaxSteps: rawEnv.AGENT_MAX_STEPS,
    conversationMaxMessages: rawEnv.CONVERSATION_MAX_MESSAGES,
    confirmationExpiryMinutes: rawEnv.CONFIRMATION_EXPIRY_MINUTES,
  });

  if (!parsedLimits.success) {
    const safeIssues = parsedLimits.error.issues.map((issue) => issue.message).join(" ");
    throw new EnvValidationError(`Invalid operational limit configuration: ${safeIssues}`);
  }

  return {
    nodeEnv,
    appEnv,
    effectiveEnv,
    aiMode: "mock",
    agentMaxSteps: parsedLimits.data.agentMaxSteps,
    conversationMaxMessages: parsedLimits.data.conversationMaxMessages,
    confirmationExpiryMinutes: parsedLimits.data.confirmationExpiryMinutes,
    identityMode: syntheticConfig.identityMode,
    enableSyntheticIdentity: syntheticConfig.enableSyntheticIdentity,
    syntheticIdentityEnabled: syntheticConfig.syntheticIdentityEnabled,
    logLevel: rawLogLevel as LogLevel,
  };
}

/**
 * Parses and validates the active Node.js process environment on demand.
 */
export function getEnv(): AppEnv {
  return parseEnv(process.env);
}
