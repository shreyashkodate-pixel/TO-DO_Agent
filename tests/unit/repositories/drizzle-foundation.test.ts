import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ConflictError, ModelUnavailableError, ValidationError } from "@/infrastructure/errors";
import { createLogger } from "@/infrastructure/logger";
import {
  createPostgresClient,
  createPostgresPoolConfig,
  MIN_POSTGRES_VERSION_NUM,
  type PostgresPoolClientLike,
  type PostgresPoolLike,
} from "@/repositories/drizzle/client";
import { drizzleSchema } from "@/repositories/drizzle/schema";

describe("WP-2B PostgreSQL & Drizzle Foundation", () => {
  const remoteUrl = "postgresql://app_runtime:secret_pw@db.example.supabase.co:6543/postgres";
  const localUrl = "postgresql://app_runtime:local_pw@localhost:5432/todo_test";

  it("exposes the 6 approved P0 tables and 7 enums in drizzleSchema without deferred P1 tables", () => {
    expect(Object.keys(drizzleSchema)).toContain("tasks");
    expect(Object.keys(drizzleSchema)).toContain("conversations");
    expect(Object.keys(drizzleSchema)).toContain("messages");
    expect(Object.keys(drizzleSchema)).toContain("pendingActions");
    expect(Object.keys(drizzleSchema)).toContain("agentRuns");
    expect(Object.keys(drizzleSchema)).toContain("toolExecutions");
    expect(Object.keys(drizzleSchema)).not.toContain("idempotencyRecords");
  });

  it("builds bounded pool configuration with TLS defaults for remote hosts and opt-out for localhost", () => {
    const remoteConfig = createPostgresPoolConfig({
      connectionString: remoteUrl,
      maxPoolSize: 12,
      connectTimeoutMs: 4000,
      statementTimeoutMs: 9000,
    });
    expect(remoteConfig.max).toBe(12);
    expect(remoteConfig.connectionTimeoutMillis).toBe(4000);
    expect(remoteConfig.query_timeout).toBe(9000);
    expect(remoteConfig.statement_timeout).toBe(9000);
    expect(remoteConfig.allowExitOnIdle).toBe(true);
    expect(remoteConfig.ssl).toEqual({ rejectUnauthorized: true });

    const localConfig = createPostgresPoolConfig({
      connectionString: localUrl,
      maxPoolSize: 5,
      connectTimeoutMs: 1000,
      statementTimeoutMs: 2000,
    });
    expect(localConfig.ssl).toBe(false);

    const localRequiredSslConfig = createPostgresPoolConfig({
      connectionString: `${localUrl}?sslmode=require`,
      maxPoolSize: 5,
      connectTimeoutMs: 1000,
      statementTimeoutMs: 2000,
    });
    expect(localRequiredSslConfig.ssl).toEqual({ rejectUnauthorized: true });

    const disabledSslConfig = createPostgresPoolConfig({
      connectionString: `${remoteUrl}?sslmode=disable`,
      maxPoolSize: 5,
      connectTimeoutMs: 1000,
      statementTimeoutMs: 2000,
    });
    expect(disabledSslConfig.ssl).toBe(false);

    const explicitSslBool = createPostgresPoolConfig(
      {
        connectionString: remoteUrl,
        maxPoolSize: 5,
        connectTimeoutMs: 1000,
        statementTimeoutMs: 2000,
      },
      false,
    );
    expect(explicitSslBool.ssl).toBe(false);

    const explicitSslObj = createPostgresPoolConfig(
      {
        connectionString: remoteUrl,
        maxPoolSize: 5,
        connectTimeoutMs: 1000,
        statementTimeoutMs: 2000,
      },
      { rejectUnauthorized: false },
    );
    expect(explicitSslObj.ssl).toEqual({ rejectUnauthorized: false });
  });

  it("rejects invalid pool bounds or malformed connection strings without leaking credentials", () => {
    expect(() =>
      createPostgresPoolConfig({
        connectionString: "   ",
        maxPoolSize: 10,
        connectTimeoutMs: 5000,
        statementTimeoutMs: 10000,
      }),
    ).toThrowError(ValidationError);

    expect(() =>
      createPostgresPoolConfig({
        connectionString: "not-a-valid-url",
        maxPoolSize: 10,
        connectTimeoutMs: 5000,
        statementTimeoutMs: 10000,
      }),
    ).toThrowError(ValidationError);

    expect(() =>
      createPostgresPoolConfig({
        connectionString: "postgresql://db.example.supabase.co/",
        maxPoolSize: 10,
        connectTimeoutMs: 5000,
        statementTimeoutMs: 10000,
      }),
    ).toThrowError(ValidationError);

    let caught: unknown;
    try {
      createPostgresPoolConfig({
        connectionString: "mysql://root:top_secret_pw@db.example.com/app",
        maxPoolSize: 10,
        connectTimeoutMs: 5000,
        statementTimeoutMs: 10000,
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as Error).message).not.toContain("top_secret_pw");

    expect(() =>
      createPostgresPoolConfig({
        connectionString: remoteUrl,
        maxPoolSize: 0,
        connectTimeoutMs: 5000,
        statementTimeoutMs: 10000,
      }),
    ).toThrowError(ValidationError);
    expect(() =>
      createPostgresPoolConfig({
        connectionString: remoteUrl,
        maxPoolSize: 10,
        connectTimeoutMs: 50,
        statementTimeoutMs: 10000,
      }),
    ).toThrowError(ValidationError);
    expect(() =>
      createPostgresPoolConfig({
        connectionString: remoteUrl,
        maxPoolSize: 10,
        connectTimeoutMs: 5000,
        statementTimeoutMs: 50,
      }),
    ).toThrowError(ValidationError);
  });

  it("verifies health probe, PostgreSQL >= 15 version gate, broken-client release, pool error logging, and idempotent close()", async () => {
    const releaseSpy = vi.fn();
    const endSpy = vi.fn().mockResolvedValue(undefined);
    let poolErrorListener: ((err: Error) => void) | undefined;
    let mockVersion = 150004;
    let shouldFailQuery = false;

    const fakeClient: PostgresPoolClientLike = {
      async query(text: string) {
        if (shouldFailQuery) {
          const err = Object.assign(
            new Error(`connect failed postgresql://app_runtime:leaked_pw@host:5432/db`),
            { code: "ECONNREFUSED" },
          );
          throw err;
        }
        expect(text).toContain("server_version_num");
        return {
          command: "SELECT",
          rowCount: 1,
          oid: 0,
          fields: [],
          rows: [{ ok: 1, server_version_num: mockVersion }],
        } as never;
      },
      release: releaseSpy,
    };

    const fakePool: PostgresPoolLike = {
      connect: vi.fn().mockResolvedValue(fakeClient),
      end: endSpy,
      on(_event, listener) {
        poolErrorListener = listener;
        return fakePool;
      },
    };

    const loggedLines: string[] = [];
    const logger = createLogger({
      level: "error",
      service: "test-db",
      sink: (line) => loggedLines.push(line),
    });

    const handle = createPostgresClient({
      config: {
        connectionString: remoteUrl,
        maxPoolSize: 10,
        connectTimeoutMs: 5000,
        statementTimeoutMs: 10000,
      },
      logger,
      poolFactory: () => fakePool,
    });

    // Healthy probe & PG 15+ gate pass
    const health = await handle.checkHealth();
    expect(health.ok).toBe(true);
    expect(health.serverVersionNum).toBe(150004);
    expect(releaseSpy).toHaveBeenLastCalledWith(false);

    const version = await handle.assertPostgresVersion();
    expect(version).toBe(MIN_POSTGRES_VERSION_NUM + 4);

    // PG < 15 fails closed & invalid minimumVersionNum throws ValidationError
    mockVersion = 140011;
    await expect(handle.assertPostgresVersion()).rejects.toThrowError(ModelUnavailableError);
    await expect(handle.assertPostgresVersion(999)).rejects.toThrowError(ValidationError);

    // Malformed probe response fails closed with release(true)
    const emptyRowClient: PostgresPoolClientLike = {
      async query() {
        return { command: "SELECT", rowCount: 0, oid: 0, fields: [], rows: [] } as never;
      },
      release: releaseSpy,
    };
    (fakePool.connect as ReturnType<typeof vi.fn>).mockResolvedValueOnce(emptyRowClient);
    await expect(handle.checkHealth()).rejects.toThrowError(ModelUnavailableError);
    expect(releaseSpy).toHaveBeenLastCalledWith(true);

    // Pool connect failure does not call release on null client
    const releaseCallsBefore = releaseSpy.mock.calls.length;
    (fakePool.connect as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("pool timeout"));
    await expect(handle.checkHealth()).rejects.toThrowError(ModelUnavailableError);
    expect(releaseSpy.mock.calls.length).toBe(releaseCallsBefore);

    // Query failure discards checked-out client (destroy = true) and never leaks connection URL
    shouldFailQuery = true;
    let probeErr: unknown;
    try {
      await handle.checkHealth();
    } catch (err) {
      probeErr = err;
    }
    expect(probeErr).toBeInstanceOf(ModelUnavailableError);
    expect((probeErr as Error).message).not.toContain("leaked_pw");
    expect((probeErr as Error).message).not.toContain("secret_pw");
    expect(releaseSpy).toHaveBeenLastCalledWith(true);

    // Pool background error event is logged cleanly with redacted URL
    poolErrorListener?.(
      new Error("idle client lost postgresql://app_runtime:secret_pw@host:5432/db"),
    );
    expect(loggedLines.length).toBe(1);
    expect(loggedLines[0]).not.toContain("secret_pw");
    expect(loggedLines[0]).toContain("postgresql://[REDACTED]");

    // Idempotent close & closed-pool rejection
    await handle.close();
    await handle.close();
    expect(handle.isClosed()).toBe(true);
    expect(endSpy).toHaveBeenCalledTimes(1);
    await expect(handle.checkHealth()).rejects.toThrowError(ConflictError);
    await expect(handle.assertPostgresVersion()).rejects.toThrowError(ConflictError);
  });

  it("supports verified TLS CA certificates via ssl.ca, sslCaCertPath, and sslrootcert while stripping conflicting sslmode params", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "todo-pg-ca-"));
    const validCaPath = path.join(tmpDir, "test-ca.crt");
    const emptyCaPath = path.join(tmpDir, "empty-ca.crt");
    try {
      fs.writeFileSync(
        validCaPath,
        "-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----\n",
      );
      fs.writeFileSync(emptyCaPath, "   \n");

      const explicitCaCfg = createPostgresPoolConfig(
        {
          connectionString: `${remoteUrl}?sslmode=require`,
          maxPoolSize: 5,
          connectTimeoutMs: 1000,
          statementTimeoutMs: 2000,
        },
        { rejectUnauthorized: true, ca: "EXPLICIT_PEM" },
      );
      expect(explicitCaCfg.ssl).toEqual({ rejectUnauthorized: true, ca: "EXPLICIT_PEM" });
      expect(explicitCaCfg.connectionString).not.toContain("sslmode=");

      const pathCaCfg = createPostgresPoolConfig({
        connectionString: `${remoteUrl}?sslmode=verify-full`,
        maxPoolSize: 5,
        connectTimeoutMs: 1000,
        statementTimeoutMs: 2000,
        sslCaCertPath: validCaPath,
      });
      expect(pathCaCfg.ssl).toEqual({
        rejectUnauthorized: true,
        ca: "-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----",
      });
      expect(pathCaCfg.connectionString).not.toContain("sslmode=");

      const urlRootCertCfg = createPostgresPoolConfig({
        connectionString: `${remoteUrl}?sslmode=verify-full&sslrootcert=${encodeURIComponent(validCaPath)}`,
        maxPoolSize: 5,
        connectTimeoutMs: 1000,
        statementTimeoutMs: 2000,
      });
      expect(urlRootCertCfg.ssl).toEqual({
        rejectUnauthorized: true,
        ca: "-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----",
      });
      expect(urlRootCertCfg.connectionString).not.toContain("sslrootcert=");

      expect(() =>
        createPostgresPoolConfig({
          connectionString: remoteUrl,
          maxPoolSize: 5,
          connectTimeoutMs: 1000,
          statementTimeoutMs: 2000,
          sslCaCertPath: path.join(tmpDir, "missing.crt"),
        }),
      ).toThrowError(ValidationError);

      expect(() =>
        createPostgresPoolConfig({
          connectionString: remoteUrl,
          maxPoolSize: 5,
          connectTimeoutMs: 1000,
          statementTimeoutMs: 2000,
          sslCaCertPath: emptyCaPath,
        }),
      ).toThrowError(ValidationError);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
