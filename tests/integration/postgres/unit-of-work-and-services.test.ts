import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as getReady } from "@/app/api/ready/route";
import { createApiRuntime, resetApiRuntime, setTestApiRuntime } from "@/app/api/_lib/runtime";
import { asOwnerId } from "@/domain/ids";
import {
  parseEnv,
  resolveMigrationDatabaseUrl,
  resolveTestDatabaseConfig,
} from "@/infrastructure/env";
import { ConflictError, ForbiddenError } from "@/infrastructure/errors";
import {
  createPostgresClient,
  type PostgresClientHandle,
  type PostgresPoolClientLike,
  type PostgresPoolLike,
} from "@/repositories/drizzle";
import { createPostgresServicesRuntime } from "@/services/storage-runtime";

const WORKSPACE_ROOT = path.resolve(__dirname, "../../..");

/**
 * Proxies one real PostgreSQL connection inside an uncommitted `BEGIN ... ROLLBACK` outer tx
 * using `wp2f_root_sp` so `DrizzleUnitOfWork`'s root `BEGIN`/`COMMIT`/`ROLLBACK` and real nested
 * `SAVEPOINT sp_n` / `RELEASE SAVEPOINT sp_n` / `ROLLBACK TO SAVEPOINT sp_n` run verbatim on PG 17+
 * while committing zero rows to the shared database.
 */
async function withRolledBackRootProxy<T>(
  pool: PostgresPoolLike,
  fn: (proxyPool: PostgresPoolLike, realClient: PostgresPoolClientLike) => Promise<T>,
): Promise<T> {
  const realClient = await pool.connect();
  let spCounter = 0;
  const rootStack: string[] = [];

  await realClient.query("BEGIN");

  const proxyClient: PostgresPoolClientLike = {
    async query(sqlOrConfig: unknown, values?: readonly unknown[]) {
      if (typeof sqlOrConfig === "string") {
        const upper = sqlOrConfig.trim().toUpperCase();
        if (upper === "BEGIN" || upper === "BEGIN READ ONLY") {
          const sp = `wp2f_root_sp_${++spCounter}`;
          rootStack.push(sp);
          return realClient.query(`SAVEPOINT ${sp}`);
        }
        if (upper === "COMMIT") {
          const sp = rootStack.pop();
          if (sp !== undefined) {
            return realClient.query(`RELEASE SAVEPOINT ${sp}`);
          }
          return { command: "COMMIT", rowCount: 0, oid: 0, fields: [], rows: [] } as never;
        }
        if (upper === "ROLLBACK") {
          const sp = rootStack.pop();
          if (sp !== undefined) {
            await realClient.query(`ROLLBACK TO SAVEPOINT ${sp}`);
            return realClient.query(`RELEASE SAVEPOINT ${sp}`);
          }
          return { command: "ROLLBACK", rowCount: 0, oid: 0, fields: [], rows: [] } as never;
        }
      }
      return realClient.query(sqlOrConfig as string, values);
    },
    release() {},
  };

  const proxyPool: PostgresPoolLike = {
    async connect() {
      return proxyClient;
    },
    async end() {},
    on() {
      return proxyPool;
    },
  };

  try {
    return await fn(proxyPool, realClient);
  } finally {
    await realClient.query("ROLLBACK").catch(() => undefined);
    realClient.release();
  }
}

describe("WP-2F Live PostgreSQL UnitOfWork, Nested Savepoints, Service Integration & /api/ready", () => {
  let migratorClient: PostgresClientHandle | undefined;
  let runtimeClient: PostgresClientHandle | undefined;

  beforeAll(() => {
    const migrationUrl = resolveMigrationDatabaseUrl(process.env, "test");
    const runtimeConfig = resolveTestDatabaseConfig(process.env);
    const defaultCa = path.join(WORKSPACE_ROOT, "certs/prod-ca-2021.crt");
    const sslCaCertPath =
      runtimeConfig.sslCaCertPath ?? (fs.existsSync(defaultCa) ? defaultCa : undefined);

    migratorClient = createPostgresClient({
      config: {
        ...runtimeConfig,
        connectionString: migrationUrl,
        maxPoolSize: 2,
        ...(sslCaCertPath !== undefined ? { sslCaCertPath } : {}),
      },
    });

    runtimeClient = createPostgresClient({
      config: {
        ...runtimeConfig,
        maxPoolSize: 2,
        ...(sslCaCertPath !== undefined ? { sslCaCertPath } : {}),
      },
    });
  });

  afterAll(async () => {
    await Promise.allSettled([migratorClient?.close(), runtimeClient?.close()]);
  });

  it("executes real PostgreSQL nested savepoints, inner rollback, outer continuation, and owner restoration", async () => {
    await withRolledBackRootProxy(migratorClient!.pool, async (proxyPool, realClient) => {
      const env = parseEnv({
        NODE_ENV: "test",
        STORAGE_MODE: "postgres",
        DATABASE_URL: "postgresql://app_runtime:placeholder@127.0.0.1:6543/postgres",
      });
      const runtime = createPostgresServicesRuntime({
        env,
        clock: { nowIso: () => "2026-12-17T00:00:00.000Z" },
        postgresClient: { ...migratorClient!, pool: proxyPool },
      });

      const OWNER_A = asOwnerId("wp2f-owner-a");
      const OWNER_B = asOwnerId("wp2f-owner-b");
      const ctxA = {
        ownerId: OWNER_A,
        source: "synthetic_test" as const,
        identity: { ownerId: OWNER_A, source: "synthetic_test" as const, isSynthetic: true },
        requestId: "wp2f-ctx-a",
        timezone: "UTC",
      };
      const ctxB = {
        ownerId: OWNER_B,
        source: "synthetic_test" as const,
        identity: { ownerId: OWNER_B, source: "synthetic_test" as const, isSynthetic: true },
        requestId: "wp2f-ctx-b",
        timezone: "UTC",
      };

      // 1. Lazy owner binding inside inner savepoint rolled back -> GUC reset -> outer binds OWNER_B cleanly!
      await runtime.unitOfWork.runInTransaction(async () => {
        await expect(
          runtime.unitOfWork.runInTransaction(async () => {
            await runtime.taskRepository.create(OWNER_A, {
              title: "Rolled back owner A task",
              nowIso: "2026-12-17T00:00:00.000Z",
            });
            throw new ConflictError("Rollback inner savepoint");
          }),
        ).rejects.toThrowError(ConflictError);

        await runtime.taskRepository.create(OWNER_B, {
          title: "Outer owner B survived",
          nowIso: "2026-12-17T00:00:00.000Z",
        });
      });

      const aTasks = await runtime.taskService.list(ctxA);
      const bTasks = await runtime.taskService.list(ctxB);
      expect(aTasks.items).toHaveLength(0);
      expect(bTasks.items.map((t) => t.title)).toEqual(["Outer owner B survived"]);

      // 2. Concurrent sibling nested transactions serialize & cross-owner access inside nested savepoint rejects
      await runtime.unitOfWork.runInTransaction(async () => {
        const [t1, t2] = await Promise.all([
          runtime.unitOfWork.runInTransaction(async () =>
            runtime.taskRepository.create(OWNER_A, {
              title: "Sibling 1",
              nowIso: "2026-12-17T00:00:00.000Z",
            }),
          ),
          runtime.unitOfWork.runInTransaction(async () =>
            runtime.taskRepository.create(OWNER_A, {
              title: "Sibling 2",
              nowIso: "2026-12-17T00:00:00.000Z",
            }),
          ),
        ]);
        expect(t1.title).toBe("Sibling 1");
        expect(t2.title).toBe("Sibling 2");

        await expect(
          runtime.unitOfWork.runInTransaction(async () =>
            runtime.taskRepository.create(OWNER_B, {
              title: "Forbidden cross-owner child",
              nowIso: "2026-12-17T00:00:00.000Z",
            }),
          ),
        ).rejects.toThrowError(ForbiddenError);
      });

      const aAfter = await runtime.taskService.list(ctxA);
      expect(aAfter.items.map((t) => t.title).sort()).toEqual(["Sibling 1", "Sibling 2"]);

      // Verify outer rolled back clean outside
      void realClient;
    });

    // Double-check 0 committed rows exist on Supabase DB after rolled-back test
    const check = await migratorClient!.pool.connect();
    try {
      const counts = await check.query<{ total: number }>(
        "SELECT (SELECT count(*)::int FROM tasks) AS total",
      );
      expect(counts.rows[0]?.total).toBe(0);
    } finally {
      check.release();
    }
  });

  it("validates TaskService, ConversationService, ConfirmationService C-2/C-7, ExecutionTraceService, and /api/ready on live PostgreSQL", async () => {
    let nowIso = "2026-12-17T01:00:00.000Z";
    await withRolledBackRootProxy(migratorClient!.pool, async (proxyPool) => {
      const env = parseEnv({
        NODE_ENV: "test",
        STORAGE_MODE: "postgres",
        DATABASE_URL: "postgresql://app_runtime:placeholder@127.0.0.1:6543/postgres",
      });
      const runtime = createPostgresServicesRuntime({
        env,
        clock: { nowIso: () => nowIso },
        postgresClient: { ...migratorClient!, pool: proxyPool },
      });

      const ownerId = asOwnerId("wp2f-services-owner");
      const ctx = {
        ownerId,
        source: "synthetic_test" as const,
        identity: { ownerId, source: "synthetic_test" as const, isSynthetic: true },
        requestId: "wp2f-ctx-services",
        timezone: "UTC",
      };

      // 1. TaskService + ConversationService + ExecutionTraceService
      const task = await runtime.taskService.create(ctx, { title: "Service tx task" });
      const conv = await runtime.conversationService.createConversation(ctx, {
        title: "WP-2F chat",
      });
      await runtime.conversationService.appendMessage(ctx, {
        conversationId: conv.id,
        role: "user",
        parts: [{ type: "text", text: "Hello PG UoW" }],
        clientRequestId: "wp2f-req-1",
      });
      const run = await runtime.executionTraceService.startRun({
        ownerId,
        conversationId: conv.id,
        requestId: "wp2f-req-1",
      });
      await runtime.executionTraceService.recordToolStep({
        runId: run.id,
        ownerId,
        agentId: "task-agent",
        agentVersion: "1.0.0",
        toolId: "createTask",
        toolVersion: "1.0.0",
        stepIndex: 0,
        status: "COMPLETED",
        redactedArgsSummary: { title: task.title },
      });
      const completedRun = await runtime.executionTraceService.finishRun({
        runId: run.id,
        ownerId,
        status: "COMPLETED",
        stepCount: 1,
      });
      expect(completedRun.status).toBe("COMPLETED");

      // 2. ConfirmationService C-7 rollback when task version becomes stale
      const pendingDelete = await runtime.confirmationService.createPendingAction(ctx, {
        actionType: "TASK_DELETE",
        resourceId: task.id,
        conversationId: conv.id,
      });
      // Advance task version independently -> stale expectedVersion
      await runtime.taskService.update(ctx, task.id, { title: "Service tx task v2" });
      await expect(runtime.confirmationService.confirm(ctx, pendingDelete.id)).rejects.toThrowError(
        ConflictError,
      );
      // C-7 guarantee: rollback reverted consumeAndConfirm so pendingDelete remains PENDING!
      const stillPending = await runtime.confirmationService.getById(ctx, pendingDelete.id);
      expect(stillPending.status).toBe("PENDING");

      // 3. ConfirmationService C-2 expiry persistence before ConflictError
      nowIso = "2026-12-17T02:00:00.000Z";
      await expect(runtime.confirmationService.confirm(ctx, pendingDelete.id)).rejects.toThrowError(
        ConflictError,
      );
      const persistedExpired = await runtime.confirmationService.getById(ctx, pendingDelete.id);
      expect(persistedExpired.status).toBe("EXPIRED");
      expect(persistedExpired.resolvedAt).toBe("2026-12-17T02:00:00.000Z");
    });

    // 4. Live /api/ready readiness probe against live runtimeClient pool
    const env = parseEnv({
      NODE_ENV: "test",
      STORAGE_MODE: "postgres",
      DATABASE_URL: "postgresql://app_runtime:placeholder@127.0.0.1:6543/postgres",
      AI_MODE: "mock",
    });
    const pgServices = createPostgresServicesRuntime({
      env,
      postgresClient: runtimeClient!,
    });
    const apiRuntime = createApiRuntime({ env });
    setTestApiRuntime({
      ...apiRuntime,
      services: pgServices,
    });
    try {
      const readyRes = await getReady(new Request("http://localhost/api/ready"));
      const readyBody = (await readyRes.json()) as {
        data: { status: string; mode: string; checks: Record<string, string> };
      };
      expect(readyRes.status).toBe(200);
      expect(readyBody.data).toEqual({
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
    } finally {
      await apiRuntime.services.close();
      resetApiRuntime();
    }
  });
});
