import { describe, expect, it } from "vitest";
import {
  DEFAULT_AGENT_MAX_STEPS,
  DEFAULT_CONFIRMATION_EXPIRY_MINUTES,
  DEFAULT_CONVERSATION_MAX_MESSAGES,
  DEFAULT_DB_CONNECT_TIMEOUT_MS,
  DEFAULT_DB_POOL_MAX,
  DEFAULT_DB_STATEMENT_TIMEOUT_MS,
  EnvValidationError,
  extractDatabaseIdentity,
  parseEnv,
  resolveMigrationDatabaseUrl,
  resolveRuntimeDatabaseConfig,
  resolveTestDatabaseConfig,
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
    expect(env.storageMode).toBe("memory");
    expect(env.dbPoolMax).toBe(DEFAULT_DB_POOL_MAX);
    expect(env.dbConnectTimeoutMs).toBe(DEFAULT_DB_CONNECT_TIMEOUT_MS);
    expect(env.dbStatementTimeoutMs).toBe(DEFAULT_DB_STATEMENT_TIMEOUT_MS);
    expect(env.databaseUrl).toBeUndefined();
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

  it("validates STORAGE_MODE=postgres, pool/timeout bounds, and enforces runtime vs migration vs test credential isolation without secret leakage", () => {
    const runtimeUrl =
      "postgresql://app_runtime:secret_runtime_pw@db.example.supabase.co:6543/postgres";
    const directUrl =
      "postgresql://app_migrator:secret_direct_pw@db.example.supabase.co:5432/postgres";
    const testRuntimeUrl =
      "postgresql://app_runtime:secret_test_pw@test.example.supabase.co:6543/postgres";
    const testDirectUrl =
      "postgresql://app_migrator:secret_test_direct_pw@test.example.supabase.co:5432/postgres";

    const pgEnv = parseEnv({
      NODE_ENV: "test",
      STORAGE_MODE: "postgres",
      DATABASE_URL: runtimeUrl,
      DATABASE_DIRECT_URL: directUrl,
      DATABASE_URL_TEST: testRuntimeUrl,
      DATABASE_DIRECT_URL_TEST: testDirectUrl,
      DB_POOL_MAX: "15",
      DB_CONNECT_TIMEOUT_MS: "3000",
      DB_STATEMENT_TIMEOUT_MS: "8000",
    });

    expect(pgEnv.storageMode).toBe("postgres");
    expect(resolveRuntimeDatabaseConfig(pgEnv)).toEqual({
      connectionString: runtimeUrl,
      maxPoolSize: 15,
      connectTimeoutMs: 3000,
      statementTimeoutMs: 8000,
    });
    expect(
      resolveMigrationDatabaseUrl(
        { DATABASE_URL: runtimeUrl, DATABASE_DIRECT_URL: directUrl },
        "default",
      ),
    ).toBe(directUrl);
    expect(
      resolveMigrationDatabaseUrl(
        { DATABASE_URL_TEST: testRuntimeUrl, DATABASE_DIRECT_URL_TEST: testDirectUrl },
        "test",
      ),
    ).toBe(testDirectUrl);
    expect(
      resolveTestDatabaseConfig({
        NODE_ENV: "test",
        DATABASE_URL: runtimeUrl,
        DATABASE_DIRECT_URL: directUrl,
        DATABASE_URL_TEST: testRuntimeUrl,
        DATABASE_DIRECT_URL_TEST: testDirectUrl,
      }).connectionString,
    ).toBe(testRuntimeUrl);

    // Missing DATABASE_URL in postgres mode fails closed
    expect(() => parseEnv({ NODE_ENV: "development", STORAGE_MODE: "postgres" })).toThrowError(
      EnvValidationError,
    );

    // Invalid STORAGE_MODE & empty/unparseable URLs fail closed
    expect(() => parseEnv({ NODE_ENV: "development", STORAGE_MODE: "sqlite" })).toThrowError(
      EnvValidationError,
    );
    expect(() => parseEnv({ NODE_ENV: "development", DATABASE_URL: "   " })).toThrowError(
      EnvValidationError,
    );
    expect(() => parseEnv({ NODE_ENV: "development", DATABASE_URL: "not a url" })).toThrowError(
      EnvValidationError,
    );

    // resolveRuntimeDatabaseConfig rejects memory mode or tampered migration-credential reuse
    const memEnv = parseEnv({ NODE_ENV: "test", STORAGE_MODE: "memory" });
    expect(() => resolveRuntimeDatabaseConfig(memEnv)).toThrowError(EnvValidationError);
    expect(() => resolveRuntimeDatabaseConfig({ ...pgEnv, databaseUrl: undefined })).toThrowError(
      EnvValidationError,
    );
    expect(() => resolveRuntimeDatabaseConfig({ ...pgEnv, databaseUrl: directUrl })).toThrowError(
      EnvValidationError,
    );

    // Missing migration URL fails closed
    expect(() => resolveMigrationDatabaseUrl({}, "default")).toThrowError(EnvValidationError);

    // Isolated test DB rejects missing URL, shared test/migration URLs, and shared dev/test URLs
    expect(() => resolveTestDatabaseConfig({ NODE_ENV: "test" })).toThrowError(EnvValidationError);
    expect(() =>
      parseEnv({
        NODE_ENV: "test",
        DATABASE_URL: runtimeUrl,
        DATABASE_URL_TEST: runtimeUrl,
      }),
    ).toThrowError(EnvValidationError);
    expect(() =>
      parseEnv({
        NODE_ENV: "test",
        DATABASE_URL_TEST: testRuntimeUrl,
        DATABASE_DIRECT_URL_TEST: testRuntimeUrl,
      }),
    ).toThrowError(EnvValidationError);
    expect(() =>
      resolveTestDatabaseConfig({
        NODE_ENV: "test",
        DATABASE_URL: runtimeUrl,
        DATABASE_DIRECT_URL: directUrl,
        DATABASE_URL_TEST: directUrl,
      }),
    ).toThrowError(EnvValidationError);

    // Malformed URL never leaks raw secret value in error message
    const secretUrl = "http://user:super_secret_pw@invalid.host/db";
    let caught: unknown;
    try {
      parseEnv({ NODE_ENV: "development", STORAGE_MODE: "postgres", DATABASE_URL: secretUrl });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(EnvValidationError);
    expect((caught as Error).message).not.toContain("super_secret_pw");

    // Shared runtime & migration credentials fail closed
    expect(() =>
      parseEnv({
        NODE_ENV: "development",
        STORAGE_MODE: "postgres",
        DATABASE_URL: runtimeUrl,
        DATABASE_DIRECT_URL: runtimeUrl,
      }),
    ).toThrowError(EnvValidationError);

    expect(() =>
      resolveMigrationDatabaseUrl(
        { DATABASE_URL: runtimeUrl, DATABASE_DIRECT_URL: runtimeUrl },
        "default",
      ),
    ).toThrowError(EnvValidationError);

    // Test DB prohibited in production/staging/development
    expect(() =>
      resolveTestDatabaseConfig({
        NODE_ENV: "production",
        DATABASE_URL_TEST: testRuntimeUrl,
      }),
    ).toThrowError(EnvValidationError);

    expect(() =>
      resolveTestDatabaseConfig({
        NODE_ENV: "development",
        DATABASE_URL_TEST: testRuntimeUrl,
      }),
    ).toThrowError(EnvValidationError);

    // Invalid DB pool/timeout bounds
    expect(() => parseEnv({ NODE_ENV: "test", DB_POOL_MAX: "101" })).toThrowError(
      EnvValidationError,
    );
    expect(() => parseEnv({ NODE_ENV: "test", DB_CONNECT_TIMEOUT_MS: "50" })).toThrowError(
      EnvValidationError,
    );
    expect(() => parseEnv({ NODE_ENV: "test", DB_STATEMENT_TIMEOUT_MS: "99" })).toThrowError(
      EnvValidationError,
    );
    expect(() => parseEnv({ NODE_ENV: "test", DB_SSL_CA_CERT_PATH: "   " })).toThrowError(
      EnvValidationError,
    );

    const sslEnv = parseEnv({
      NODE_ENV: "test",
      STORAGE_MODE: "postgres",
      DATABASE_URL: runtimeUrl,
      DATABASE_URL_TEST: testRuntimeUrl,
      DB_SSL_CA_CERT_PATH: "./certs/prod-ca-2021.crt",
    });
    expect(resolveRuntimeDatabaseConfig(sslEnv).sslCaCertPath).toBe("./certs/prod-ca-2021.crt");
    expect(
      resolveTestDatabaseConfig({
        NODE_ENV: "test",
        DATABASE_URL_TEST: testRuntimeUrl,
        DB_SSL_CA_CERT_PATH: "./certs/prod-ca-2021.crt",
      }).sslCaCertPath,
    ).toBe("./certs/prod-ca-2021.crt");
  });

  it("detects same-project Supabase collisions across pooler ports, query strings, and direct hosts without leaking credentials", () => {
    const devPoolerUrl =
      "postgresql://app_runtime.projalpha:dev_secret_pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?pgbouncer=true";
    const devPoolerSessionSameRole =
      "postgresql://app_runtime.projalpha:dev_secret_pw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require";
    const devDirectUrl =
      "postgresql://app_migrator:mig_secret_pw@db.projalpha.supabase.co:5432/postgres";
    const testLocalUrl = "postgresql://app_runtime:local_pw@127.0.0.1:5433/karya_test";
    const testLocalDirectUrl = "postgresql://app_migrator:local_mig_pw@127.0.0.1:5433/karya_test";

    expect(extractDatabaseIdentity(devPoolerUrl)).toEqual({
      hostname: "aws-0-ap-south-1.pooler.supabase.com",
      port: "6543",
      database: "postgres",
      username: "app_runtime.projalpha",
      supabaseProjectRef: "projalpha",
    });
    expect(extractDatabaseIdentity(devDirectUrl)).toEqual({
      hostname: "db.projalpha.supabase.co",
      port: "5432",
      database: "postgres",
      username: "app_migrator",
      supabaseProjectRef: "projalpha",
    });

    // Valid: Supabase dev project vs isolated local PostgreSQL 17 test container
    const validIsolated = parseEnv({
      NODE_ENV: "test",
      STORAGE_MODE: "postgres",
      DATABASE_URL: devPoolerUrl,
      DATABASE_DIRECT_URL: devDirectUrl,
      DATABASE_URL_TEST: testLocalUrl,
      DATABASE_DIRECT_URL_TEST: testLocalDirectUrl,
    });
    expect(validIsolated.databaseUrlTest).toBe(testLocalUrl);

    // Reject same Supabase project ref via pooler (6543) vs direct host (5432)
    let caughtErr: unknown;
    try {
      parseEnv({
        NODE_ENV: "test",
        DATABASE_URL: devPoolerUrl,
        DATABASE_URL_TEST: devDirectUrl,
      });
    } catch (error) {
      caughtErr = error;
    }
    expect(caughtErr).toBeInstanceOf(EnvValidationError);
    expect((caughtErr as Error).message).not.toContain("dev_secret_pw");
    expect((caughtErr as Error).message).not.toContain("mig_secret_pw");
    expect((caughtErr as Error).message).not.toContain("projalpha");

    // Reject same role reused across different pooler ports/query strings
    expect(() =>
      parseEnv({
        NODE_ENV: "development",
        STORAGE_MODE: "postgres",
        DATABASE_URL: devPoolerUrl,
        DATABASE_DIRECT_URL: devPoolerSessionSameRole,
      }),
    ).toThrowError(EnvValidationError);

    // Reject same host + database with different ports/query params for dev vs test
    expect(() =>
      parseEnv({
        NODE_ENV: "test",
        DATABASE_URL: "postgresql://app_runtime:pw1@db.projbeta.supabase.co:6543/postgres",
        DATABASE_URL_TEST:
          "postgresql://other_user:pw2@db.projbeta.supabase.co:5432/postgres?sslmode=require",
      }),
    ).toThrowError(EnvValidationError);

    // Reject same test role on DATABASE_URL_TEST vs DATABASE_DIRECT_URL_TEST with query tweak
    expect(() =>
      resolveMigrationDatabaseUrl(
        {
          DATABASE_URL_TEST: "postgresql://app_runtime:pw@127.0.0.1:5433/karya_test",
          DATABASE_DIRECT_URL_TEST:
            "postgresql://app_runtime:pw@127.0.0.1:5433/karya_test?sslmode=disable",
        },
        "test",
      ),
    ).toThrowError(EnvValidationError);

    // Reject resolveTestDatabaseConfig when dev & test share same Supabase project ref
    expect(() =>
      resolveTestDatabaseConfig({
        NODE_ENV: "test",
        DATABASE_URL: devPoolerUrl,
        DATABASE_URL_TEST:
          "postgresql://test_user.projalpha:pw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres",
      }),
    ).toThrowError(EnvValidationError);
  });
});
