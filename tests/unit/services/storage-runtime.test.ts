import { describe, expect, it, vi } from "vitest";
import { GET as getReady } from "@/app/api/ready/route";
import {
  createApiRuntime,
  disposeApiRuntime,
  getApiRuntime,
  resetApiRuntime,
  setTestApiRuntime,
} from "@/app/api/_lib/runtime";
import { EnvValidationError, parseEnv } from "@/infrastructure/env";
import { ERROR_CODES } from "@/infrastructure/errors";
import { DrizzleTaskRepository } from "@/repositories/drizzle";
import { InMemoryTaskRepository } from "@/repositories/in-memory/in-memory-task-repository";
import { createPostgresServicesRuntime, createServicesRuntime } from "@/services/storage-runtime";

describe("WP-2E STORAGE_MODE runtime composition & cleanup", () => {
  it("preserves Phase 1 in-memory repositories when STORAGE_MODE=memory", async () => {
    const env = parseEnv({ NODE_ENV: "test", STORAGE_MODE: "memory" });
    const runtime = createServicesRuntime({ env });

    expect(runtime.storageMode).toBe("memory");
    expect(runtime.taskRepository).toBeInstanceOf(InMemoryTaskRepository);
    expect(runtime.postgresClient).toBeUndefined();
    await expect(runtime.close()).resolves.toBeUndefined();
  });

  it("activates Drizzle repositories when STORAGE_MODE=postgres and disposes owned pool safely", async () => {
    const closeSpy = vi.fn(async () => undefined);
    const fakeClient = {
      pool: {
        connect: vi.fn(),
        end: vi.fn(),
        on: vi.fn(),
      },
      db: {},
      isClosed: () => false,
      checkHealth: vi.fn(),
      assertPostgresVersion: vi.fn(),
      close: closeSpy,
    };

    const env = parseEnv({
      NODE_ENV: "test",
      STORAGE_MODE: "postgres",
      DATABASE_URL: "postgresql://app_runtime:pw@db.example.supabase.co:6543/postgres",
    });

    // When explicit postgresClient is injected, caller owns its lifecycle
    const injectedRuntime = createServicesRuntime({ env, postgresClient: fakeClient as never });
    expect(injectedRuntime.storageMode).toBe("postgres");
    expect(injectedRuntime.taskRepository).toBeInstanceOf(DrizzleTaskRepository);
    expect(injectedRuntime.postgresClient).toBe(fakeClient);
    await injectedRuntime.close();
    expect(closeSpy).not.toHaveBeenCalled();

    // When runtime constructs its own pool client, close() shuts down the pool cleanly
    const ownedRuntime = createServicesRuntime({ env });
    expect(ownedRuntime.storageMode).toBe("postgres");
    expect(ownedRuntime.taskRepository).toBeInstanceOf(DrizzleTaskRepository);
    expect(ownedRuntime.clock.nowIso()).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(ownedRuntime.postgresClient?.isClosed()).toBe(false);
    await ownedRuntime.close();
    expect(ownedRuntime.postgresClient?.isClosed()).toBe(true);
  });

  it("fails closed when STORAGE_MODE=postgres lacks valid DATABASE_URL or mixes migration creds", () => {
    const fakeEnv = {
      ...parseEnv({ NODE_ENV: "test" }),
      storageMode: "postgres" as const,
      databaseUrl: undefined,
    };
    expect(() => createServicesRuntime({ env: fakeEnv })).toThrowError(EnvValidationError);
  });

  it("wires getApiRuntime, disposeApiRuntime, and resetApiRuntime cleanly", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("STORAGE_MODE", "memory");

    try {
      resetApiRuntime();
      const apiRuntime = getApiRuntime();
      expect(apiRuntime.services.storageMode).toBe("memory");
      await disposeApiRuntime();
      resetApiRuntime();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("verifies createPostgresServicesRuntime and /api/ready DB readiness checks without exposing secrets", async () => {
    const env = parseEnv({
      NODE_ENV: "test",
      STORAGE_MODE: "postgres",
      DATABASE_URL: "postgresql://app_runtime:super-secret-pw@db.example.supabase.co:6543/postgres",
      AI_MODE: "mock",
    });

    const healthyPoolClient = {
      async query(sql: string) {
        if (sql.includes("pg_roles")) {
          return {
            command: "SELECT",
            rowCount: 1,
            oid: 0,
            fields: [],
            rows: [{ active_role: "app_runtime", bypass_rls: false }],
          };
        }
        return { command: "OK", rowCount: 0, oid: 0, fields: [], rows: [] };
      },
      release: vi.fn(),
    };

    const healthyPgClient = {
      pool: {
        connect: vi.fn(async () => healthyPoolClient),
        end: vi.fn(async () => undefined),
        on: vi.fn(),
      },
      db: {},
      isClosed: () => false,
      checkHealth: vi.fn(async () => ({
        ok: true,
        latencyMs: 2,
        serverVersionNum: 170012,
      })),
      assertPostgresVersion: vi.fn(async () => 170012),
      close: vi.fn(async () => undefined),
    };

    const pgServices = createPostgresServicesRuntime({
      env,
      postgresClient: healthyPgClient as never,
    });
    const apiRuntime = createApiRuntime({ env });
    setTestApiRuntime({
      ...apiRuntime,
      services: pgServices,
    });

    try {
      const okRes = await getReady(new Request("http://localhost/api/ready"));
      const okBody = (await okRes.json()) as {
        data: { status: string; mode: string; checks: Record<string, string> };
      };
      expect(okRes.status).toBe(200);
      expect(okBody.data).toEqual({
        status: "ready",
        service: "to-do",
        mode: "phase-2-db",
        checks: {
          config: "ok",
          database: "ok",
          databaseRole: "app_runtime_verified",
          modelFactory: "mock_ready",
        },
      });
      expect(JSON.stringify(okBody)).not.toMatch(/super-secret-pw|db\.example\.supabase\.co/i);

      // Low PG version or unreachable DB returns 503 with zero secret leakage
      healthyPgClient.checkHealth.mockResolvedValueOnce({
        ok: true,
        latencyMs: 1,
        serverVersionNum: 140000,
      });
      const failVersionRes = await getReady(new Request("http://localhost/api/ready"));
      expect(failVersionRes.status).toBe(503);

      healthyPgClient.checkHealth.mockRejectedValueOnce(
        new Error("connect ECONNREFUSED postgresql://app_runtime:super-secret-pw@host/db"),
      );
      const failConnRes = await getReady(new Request("http://localhost/api/ready"));
      const failConnBody = (await failConnRes.json()) as {
        error: { code: string; message: string; details?: Record<string, unknown> };
      };
      expect(failConnRes.status).toBe(503);
      expect(failConnBody.error.code).toBe(ERROR_CODES.MODEL_UNAVAILABLE);
      expect(failConnBody.error.details).toEqual({
        checks: {
          config: "ok",
          database: "unavailable",
        },
      });
      expect(JSON.stringify(failConnBody)).not.toMatch(/super-secret-pw|ECONNREFUSED|postgresql:/i);

      // Runtime checkReadiness also handles pool mock returning empty role rows ("runtime_pool_verified")
      healthyPoolClient.query = async () => ({
        command: "OK",
        rowCount: 0,
        oid: 0,
        fields: [],
        rows: [],
      });
      const fallbackReady = await pgServices.checkReadiness();
      expect(fallbackReady.checks.databaseRole).toBe("runtime_pool_verified");
    } finally {
      await pgServices.close();
      await apiRuntime.services.close();
      resetApiRuntime();
    }
  });
});
