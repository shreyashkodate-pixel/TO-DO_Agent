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

export const AI_MODES = ["mock", "gemini"] as const;
export type AiMode = (typeof AI_MODES)[number];
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_GEMINI_TTS_MODEL = "gemini-3.1-flash-tts-preview";

export const STORAGE_MODES = ["memory", "postgres"] as const;
export type StorageMode = (typeof STORAGE_MODES)[number];
export const DEFAULT_STORAGE_MODE: StorageMode = "memory";

export const IDENTITY_MODES = ["disabled", "synthetic", "session"] as const;
export type IdentityMode = (typeof IDENTITY_MODES)[number];
export const DEFAULT_AUTH_COOKIE_NAME = "karya_session";
export const DEFAULT_AUTH_SESSION_TTL_DAYS = 14;

export const RATE_LIMIT_STORES = ["memory", "postgres"] as const;
export type RateLimitStoreMode = (typeof RATE_LIMIT_STORES)[number];
export const DEFAULT_RATE_LIMIT_STORE: RateLimitStoreMode = "memory";

export const DEFAULT_AGENT_MAX_STEPS = 8;
export const DEFAULT_CONVERSATION_MAX_MESSAGES = 30;
export const DEFAULT_CONFIRMATION_EXPIRY_MINUTES = 10;

export const DEFAULT_DB_POOL_MAX = 10;
export const DEFAULT_DB_CONNECT_TIMEOUT_MS = 5000;
export const DEFAULT_DB_STATEMENT_TIMEOUT_MS = 10000;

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
  aiMode: AiMode;
  geminiApiKey?: string | undefined;
  geminiModel?: string;
  geminiTtsModel?: string;
  storageMode: StorageMode;
  databaseUrl: string | undefined;
  databaseDirectUrl: string | undefined;
  databaseUrlTest: string | undefined;
  databaseDirectUrlTest: string | undefined;
  dbSslCaCertPath: string | undefined;
  dbPoolMax: number;
  dbConnectTimeoutMs: number;
  dbStatementTimeoutMs: number;
  agentMaxSteps: number;
  conversationMaxMessages: number;
  confirmationExpiryMinutes: number;
  identityMode: IdentityMode;
  enableSyntheticIdentity: boolean;
  syntheticIdentityEnabled: boolean;
  authCookieName: string;
  authSessionTtlDays: number;
  rateLimitStore: RateLimitStoreMode;
  logLevel: LogLevel;
}

export interface RuntimeDatabaseConfig {
  readonly connectionString: string;
  readonly maxPoolSize: number;
  readonly connectTimeoutMs: number;
  readonly statementTimeoutMs: number;
  readonly sslCaCertPath?: string;
}

const positiveBoundedInt = (name: string, defaultValue: number, maxValue: number, minValue = 1) =>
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
      .min(minValue, `${name} must be at least ${minValue}.`)
      .max(maxValue, `${name} must be at most ${maxValue}.`),
  );

export interface DatabaseIdentity {
  readonly hostname: string;
  readonly port: string;
  readonly database: string;
  readonly username: string;
  readonly supabaseProjectRef: string | undefined;
}

/**
 * Extracts normalized, non-secret connection identity (hostname, port, database, username,
 * and Supabase project reference when present) for collision checks.
 */
export function extractDatabaseIdentity(rawUrl: string): DatabaseIdentity {
  const parsed = new URL(rawUrl.trim());
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const port = parsed.port || "5432";
  const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, "")).toLowerCase();
  const username = decodeURIComponent(parsed.username).toLowerCase();

  let supabaseProjectRef: string | undefined;
  const directMatch = /^db\.([a-z0-9-]+)\.supabase\.co$/i.exec(hostname);
  if (directMatch?.[1]) {
    supabaseProjectRef = directMatch[1].toLowerCase();
  } else if (/\.pooler\.supabase\.com$/i.test(hostname)) {
    const dotIdx = username.lastIndexOf(".");
    if (dotIdx > 0 && dotIdx < username.length - 1) {
      const refCandidate = username.slice(dotIdx + 1);
      if (/^[a-z0-9-]+$/i.test(refCandidate)) {
        supabaseProjectRef = refCandidate.toLowerCase();
      }
    }
  }

  return { hostname, port, database, username, supabaseProjectRef };
}

function hasSameDatabaseTarget(a: DatabaseIdentity, b: DatabaseIdentity): boolean {
  if (
    a.supabaseProjectRef !== undefined &&
    b.supabaseProjectRef !== undefined &&
    a.supabaseProjectRef === b.supabaseProjectRef
  ) {
    return true;
  }
  return a.hostname === b.hostname && a.database === b.database;
}

function hasSameDatabaseCredential(a: DatabaseIdentity, b: DatabaseIdentity): boolean {
  return hasSameDatabaseTarget(a, b) && a.username === b.username;
}

function parseOptionalPostgresUrl(
  rawValue: string | undefined,
  varName: string,
): string | undefined {
  if (rawValue === undefined) {
    return undefined;
  }

  const trimmed = rawValue.trim();
  if (trimmed.length === 0) {
    throw new EnvValidationError(`${varName} must not be empty when configured.`);
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new EnvValidationError(
      `${varName} must be a valid postgresql:// or postgres:// connection URL.`,
    );
  }

  if (
    (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") ||
    parsed.hostname.trim().length === 0 ||
    parsed.pathname.length <= 1
  ) {
    throw new EnvValidationError(
      `${varName} must be a valid postgresql:// or postgres:// connection URL with host and database name.`,
    );
  }

  return trimmed;
}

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
  identityMode: IdentityMode;
  enableSyntheticIdentity: boolean;
  syntheticIdentityEnabled: boolean;
} {
  const rawMode = rawEnv.IDENTITY_MODE;
  const rawEnable = rawEnv.ENABLE_SYNTHETIC_IDENTITY;

  const normalizedMode = rawMode === undefined ? "disabled" : rawMode.trim().toLowerCase();
  if (!(IDENTITY_MODES as readonly string[]).includes(normalizedMode)) {
    throw new EnvValidationError("IDENTITY_MODE must be one of: disabled, synthetic, session.");
  }

  const normalizedEnable = rawEnable === undefined ? "false" : rawEnable.trim().toLowerCase();
  if (normalizedEnable !== "false" && normalizedEnable !== "true") {
    throw new EnvValidationError("ENABLE_SYNTHETIC_IDENTITY must be either 'true' or 'false'.");
  }

  const enableSyntheticIdentity = normalizedEnable === "true";

  if (normalizedMode === "session") {
    if (enableSyntheticIdentity) {
      throw new EnvValidationError(
        "ENABLE_SYNTHETIC_IDENTITY must be 'false' when IDENTITY_MODE is 'session'.",
      );
    }
    return {
      identityMode: "session",
      enableSyntheticIdentity: false,
      syntheticIdentityEnabled: false,
    };
  }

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
  if (!(AI_MODES as readonly string[]).includes(rawAiMode)) {
    throw new EnvValidationError("AI_MODE must be either 'mock' or 'gemini'.");
  }
  const aiMode = rawAiMode as AiMode;

  const rawGeminiKey = rawEnv.GEMINI_API_KEY?.trim();
  if (rawEnv.GEMINI_API_KEY !== undefined && (!rawGeminiKey || rawGeminiKey.length === 0)) {
    throw new EnvValidationError("GEMINI_API_KEY must not be empty when configured.");
  }
  if (aiMode === "gemini" && !rawGeminiKey) {
    throw new EnvValidationError("GEMINI_API_KEY is required when AI_MODE is 'gemini'.");
  }
  const geminiModel = rawEnv.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const geminiTtsModel = rawEnv.GEMINI_TTS_MODEL?.trim() || DEFAULT_GEMINI_TTS_MODEL;

  const rawStorageMode =
    rawEnv.STORAGE_MODE === undefined
      ? DEFAULT_STORAGE_MODE
      : rawEnv.STORAGE_MODE.trim().toLowerCase();
  if (!(STORAGE_MODES as readonly string[]).includes(rawStorageMode)) {
    throw new EnvValidationError("STORAGE_MODE must be either 'memory' or 'postgres'.");
  }
  const storageMode = rawStorageMode as StorageMode;

  const databaseUrl = parseOptionalPostgresUrl(rawEnv.DATABASE_URL, "DATABASE_URL");
  const databaseDirectUrl = parseOptionalPostgresUrl(
    rawEnv.DATABASE_DIRECT_URL,
    "DATABASE_DIRECT_URL",
  );
  const databaseUrlTest = parseOptionalPostgresUrl(rawEnv.DATABASE_URL_TEST, "DATABASE_URL_TEST");
  const databaseDirectUrlTest = parseOptionalPostgresUrl(
    rawEnv.DATABASE_DIRECT_URL_TEST,
    "DATABASE_DIRECT_URL_TEST",
  );
  const rawSslCaCertPath = rawEnv.DB_SSL_CA_CERT_PATH;
  let dbSslCaCertPath: string | undefined;
  if (rawSslCaCertPath !== undefined) {
    const trimmed = rawSslCaCertPath.trim();
    if (trimmed.length === 0) {
      throw new EnvValidationError("DB_SSL_CA_CERT_PATH must not be empty when configured.");
    }
    dbSslCaCertPath = trimmed;
  }

  if (storageMode === "postgres" && databaseUrl === undefined) {
    throw new EnvValidationError("DATABASE_URL is required when STORAGE_MODE is 'postgres'.");
  }

  const runtimeIdentity =
    databaseUrl !== undefined ? extractDatabaseIdentity(databaseUrl) : undefined;
  const directIdentity =
    databaseDirectUrl !== undefined ? extractDatabaseIdentity(databaseDirectUrl) : undefined;
  const testRuntimeIdentity =
    databaseUrlTest !== undefined ? extractDatabaseIdentity(databaseUrlTest) : undefined;
  const testDirectIdentity =
    databaseDirectUrlTest !== undefined
      ? extractDatabaseIdentity(databaseDirectUrlTest)
      : undefined;

  if (
    databaseUrl !== undefined &&
    databaseDirectUrl !== undefined &&
    (databaseUrl === databaseDirectUrl ||
      (runtimeIdentity !== undefined &&
        directIdentity !== undefined &&
        hasSameDatabaseCredential(runtimeIdentity, directIdentity)))
  ) {
    throw new EnvValidationError(
      "DATABASE_URL and DATABASE_DIRECT_URL must use distinct runtime and migration credentials.",
    );
  }

  if (
    databaseUrlTest !== undefined &&
    databaseDirectUrlTest !== undefined &&
    (databaseUrlTest === databaseDirectUrlTest ||
      (testRuntimeIdentity !== undefined &&
        testDirectIdentity !== undefined &&
        hasSameDatabaseCredential(testRuntimeIdentity, testDirectIdentity)))
  ) {
    throw new EnvValidationError(
      "DATABASE_URL_TEST and DATABASE_DIRECT_URL_TEST must use distinct runtime and migration credentials.",
    );
  }

  if (
    databaseUrl !== undefined &&
    databaseUrlTest !== undefined &&
    (databaseUrl === databaseUrlTest ||
      (runtimeIdentity !== undefined &&
        testRuntimeIdentity !== undefined &&
        hasSameDatabaseTarget(runtimeIdentity, testRuntimeIdentity)))
  ) {
    throw new EnvValidationError(
      "DATABASE_URL and DATABASE_URL_TEST must reference isolated databases.",
    );
  }

  if (
    databaseDirectUrl !== undefined &&
    databaseUrlTest !== undefined &&
    (databaseDirectUrl === databaseUrlTest ||
      (directIdentity !== undefined &&
        testRuntimeIdentity !== undefined &&
        hasSameDatabaseTarget(directIdentity, testRuntimeIdentity)))
  ) {
    throw new EnvValidationError(
      "DATABASE_DIRECT_URL and DATABASE_URL_TEST must reference isolated databases.",
    );
  }

  if (
    databaseUrl !== undefined &&
    databaseDirectUrlTest !== undefined &&
    (databaseUrl === databaseDirectUrlTest ||
      (runtimeIdentity !== undefined &&
        testDirectIdentity !== undefined &&
        hasSameDatabaseTarget(runtimeIdentity, testDirectIdentity)))
  ) {
    throw new EnvValidationError(
      "DATABASE_URL and DATABASE_DIRECT_URL_TEST must reference isolated databases.",
    );
  }

  if (
    databaseDirectUrl !== undefined &&
    databaseDirectUrlTest !== undefined &&
    (databaseDirectUrl === databaseDirectUrlTest ||
      (directIdentity !== undefined &&
        testDirectIdentity !== undefined &&
        hasSameDatabaseTarget(directIdentity, testDirectIdentity)))
  ) {
    throw new EnvValidationError(
      "DATABASE_DIRECT_URL and DATABASE_DIRECT_URL_TEST must reference isolated databases.",
    );
  }

  const rawLogLevel =
    rawEnv.LOG_LEVEL === undefined ? "info" : rawEnv.LOG_LEVEL.trim().toLowerCase();
  if (!["debug", "info", "warn", "error"].includes(rawLogLevel)) {
    throw new EnvValidationError("LOG_LEVEL must be one of: debug, info, warn, error.");
  }

  const authCookieName = rawEnv.AUTH_COOKIE_NAME?.trim() || DEFAULT_AUTH_COOKIE_NAME;
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(authCookieName)) {
    throw new EnvValidationError("AUTH_COOKIE_NAME must match ^[A-Za-z0-9._-]{1,64}$.");
  }

  const rawRateLimitStore =
    rawEnv.RATE_LIMIT_STORE === undefined
      ? DEFAULT_RATE_LIMIT_STORE
      : rawEnv.RATE_LIMIT_STORE.trim().toLowerCase();
  if (!(RATE_LIMIT_STORES as readonly string[]).includes(rawRateLimitStore)) {
    throw new EnvValidationError("RATE_LIMIT_STORE must be either 'memory' or 'postgres'.");
  }
  const rateLimitStore = rawRateLimitStore as RateLimitStoreMode;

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
    authSessionTtlDays: positiveBoundedInt(
      "AUTH_SESSION_TTL_DAYS",
      DEFAULT_AUTH_SESSION_TTL_DAYS,
      90,
    ),
    dbPoolMax: positiveBoundedInt("DB_POOL_MAX", DEFAULT_DB_POOL_MAX, 100),
    dbConnectTimeoutMs: positiveBoundedInt(
      "DB_CONNECT_TIMEOUT_MS",
      DEFAULT_DB_CONNECT_TIMEOUT_MS,
      60_000,
      100,
    ),
    dbStatementTimeoutMs: positiveBoundedInt(
      "DB_STATEMENT_TIMEOUT_MS",
      DEFAULT_DB_STATEMENT_TIMEOUT_MS,
      120_000,
      100,
    ),
  });

  const parsedLimits = limitsSchema.safeParse({
    agentMaxSteps: rawEnv.AGENT_MAX_STEPS,
    conversationMaxMessages: rawEnv.CONVERSATION_MAX_MESSAGES,
    confirmationExpiryMinutes: rawEnv.CONFIRMATION_EXPIRY_MINUTES,
    authSessionTtlDays: rawEnv.AUTH_SESSION_TTL_DAYS,
    dbPoolMax: rawEnv.DB_POOL_MAX,
    dbConnectTimeoutMs: rawEnv.DB_CONNECT_TIMEOUT_MS,
    dbStatementTimeoutMs: rawEnv.DB_STATEMENT_TIMEOUT_MS,
  });

  if (!parsedLimits.success) {
    const safeIssues = parsedLimits.error.issues.map((issue) => issue.message).join(" ");
    throw new EnvValidationError(`Invalid operational limit configuration: ${safeIssues}`);
  }

  return {
    nodeEnv,
    appEnv,
    effectiveEnv,
    aiMode,
    geminiApiKey: rawGeminiKey,
    geminiModel,
    geminiTtsModel,
    storageMode,
    databaseUrl,
    databaseDirectUrl,
    databaseUrlTest,
    databaseDirectUrlTest,
    dbSslCaCertPath,
    dbPoolMax: parsedLimits.data.dbPoolMax,
    dbConnectTimeoutMs: parsedLimits.data.dbConnectTimeoutMs,
    dbStatementTimeoutMs: parsedLimits.data.dbStatementTimeoutMs,
    agentMaxSteps: parsedLimits.data.agentMaxSteps,
    conversationMaxMessages: parsedLimits.data.conversationMaxMessages,
    confirmationExpiryMinutes: parsedLimits.data.confirmationExpiryMinutes,
    identityMode: syntheticConfig.identityMode,
    enableSyntheticIdentity: syntheticConfig.enableSyntheticIdentity,
    syntheticIdentityEnabled: syntheticConfig.syntheticIdentityEnabled,
    authCookieName,
    authSessionTtlDays: parsedLimits.data.authSessionTtlDays,
    rateLimitStore,
    logLevel: rawLogLevel as LogLevel,
  };
}

/**
 * Resolves the pooled runtime PostgreSQL configuration strictly from DATABASE_URL (never migration URLs).
 */
export function resolveRuntimeDatabaseConfig(env: AppEnv): RuntimeDatabaseConfig {
  if (env.storageMode !== "postgres") {
    throw new EnvValidationError(
      "Runtime database configuration requires STORAGE_MODE='postgres'.",
    );
  }
  if (env.databaseUrl === undefined) {
    throw new EnvValidationError("DATABASE_URL is missing for STORAGE_MODE='postgres'.");
  }
  if (
    env.databaseDirectUrl !== undefined &&
    (env.databaseUrl === env.databaseDirectUrl ||
      hasSameDatabaseCredential(
        extractDatabaseIdentity(env.databaseUrl),
        extractDatabaseIdentity(env.databaseDirectUrl),
      ))
  ) {
    throw new EnvValidationError(
      "Runtime database configuration must not use migration credentials.",
    );
  }
  return {
    connectionString: env.databaseUrl,
    maxPoolSize: env.dbPoolMax,
    connectTimeoutMs: env.dbConnectTimeoutMs,
    statementTimeoutMs: env.dbStatementTimeoutMs,
    ...(env.dbSslCaCertPath !== undefined ? { sslCaCertPath: env.dbSslCaCertPath } : {}),
  };
}

/**
 * Resolves the direct migration database URL strictly from DATABASE_DIRECT_URL or DATABASE_DIRECT_URL_TEST.
 */
export function resolveMigrationDatabaseUrl(
  rawEnv: Record<string, string | undefined>,
  target: "default" | "test" = "default",
): string {
  const varName = target === "test" ? "DATABASE_DIRECT_URL_TEST" : "DATABASE_DIRECT_URL";
  const runtimeVarName = target === "test" ? "DATABASE_URL_TEST" : "DATABASE_URL";
  const directUrl = parseOptionalPostgresUrl(rawEnv[varName], varName);
  if (directUrl === undefined) {
    throw new EnvValidationError(`${varName} is required for Drizzle Kit migrations.`);
  }
  const runtimeUrl = parseOptionalPostgresUrl(rawEnv[runtimeVarName], runtimeVarName);
  if (
    runtimeUrl !== undefined &&
    (runtimeUrl === directUrl ||
      hasSameDatabaseCredential(
        extractDatabaseIdentity(runtimeUrl),
        extractDatabaseIdentity(directUrl),
      ))
  ) {
    throw new EnvValidationError(
      `Migration tooling must not share runtime credentials (${varName} matches ${runtimeVarName}).`,
    );
  }
  return directUrl;
}

/**
 * Resolves isolated automated test PostgreSQL configuration while failing closed against non-test environments.
 */
export function resolveTestDatabaseConfig(
  rawEnv: Record<string, string | undefined>,
): RuntimeDatabaseConfig {
  const parsed = parseEnv(rawEnv);
  if (parsed.effectiveEnv !== "test") {
    throw new EnvValidationError(
      `Automated database tests require effectiveEnv === 'test' (got '${parsed.effectiveEnv}').`,
    );
  }
  if (parsed.databaseUrlTest === undefined) {
    throw new EnvValidationError("DATABASE_URL_TEST is required for PostgreSQL integration tests.");
  }
  const testId = extractDatabaseIdentity(parsed.databaseUrlTest);
  if (
    parsed.databaseUrlTest === parsed.databaseUrl ||
    parsed.databaseUrlTest === parsed.databaseDirectUrl ||
    parsed.databaseUrlTest === parsed.databaseDirectUrlTest ||
    (parsed.databaseUrl !== undefined &&
      hasSameDatabaseTarget(testId, extractDatabaseIdentity(parsed.databaseUrl))) ||
    (parsed.databaseDirectUrl !== undefined &&
      hasSameDatabaseTarget(testId, extractDatabaseIdentity(parsed.databaseDirectUrl))) ||
    (parsed.databaseDirectUrlTest !== undefined &&
      hasSameDatabaseCredential(testId, extractDatabaseIdentity(parsed.databaseDirectUrlTest)))
  ) {
    throw new EnvValidationError(
      "DATABASE_URL_TEST must be isolated from development/runtime and migration credentials.",
    );
  }
  return {
    connectionString: parsed.databaseUrlTest,
    maxPoolSize: parsed.dbPoolMax,
    connectTimeoutMs: parsed.dbConnectTimeoutMs,
    statementTimeoutMs: parsed.dbStatementTimeoutMs,
    ...(parsed.dbSslCaCertPath !== undefined ? { sslCaCertPath: parsed.dbSslCaCertPath } : {}),
  };
}

/**
 * Parses and validates the active Node.js process environment on demand.
 */
export function getEnv(): AppEnv {
  return parseEnv(process.env);
}
