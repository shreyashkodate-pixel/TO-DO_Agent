import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asOwnerId } from "@/domain/ids";
import { resolveMigrationDatabaseUrl, resolveTestDatabaseConfig } from "@/infrastructure/env";
import { ForbiddenError } from "@/infrastructure/errors";
import {
  createDrizzleRepositories,
  createPostgresClient,
  type PostgresClientHandle,
  type PostgresPoolClientLike,
  type PostgresPoolLike,
} from "@/repositories/drizzle";
import { createServicesRuntime } from "@/services/storage-runtime";
import { registerRepositoryContractParitySuite } from "../../shared/repository-contract-suite";

const WORKSPACE_ROOT = path.resolve(__dirname, "../../..");

/**
 * Wraps one real PostgreSQL connection inside an uncommitted outer transaction (`BEGIN ... ROLLBACK`)
 * using SAVEPOINT / RELEASE SAVEPOINT / ROLLBACK TO SAVEPOINT so parity & RLS tests execute real SQL
 * under `app_runtime` against the shared Supabase instance while committing zero rows.
 */
async function withRolledBackSavepointPool<T>(
  pool: PostgresPoolLike,
  fn: (ephemeralPool: PostgresPoolLike, realClient: PostgresPoolClientLike) => Promise<T>,
): Promise<T> {
  const realClient = await pool.connect();
  let spCounter = 0;
  const savepointStack: string[] = [];

  await realClient.query("BEGIN");

  const proxyClient: PostgresPoolClientLike = {
    async query(sqlOrConfig: unknown, values?: readonly unknown[]) {
      if (typeof sqlOrConfig === "string") {
        const upper = sqlOrConfig.trim().toUpperCase();
        if (upper === "BEGIN") {
          const sp = `wp2e_sp_${++spCounter}`;
          savepointStack.push(sp);
          return realClient.query(`SAVEPOINT ${sp}`);
        }
        if (upper === "COMMIT") {
          const sp = savepointStack.pop();
          if (sp !== undefined) {
            return realClient.query(`RELEASE SAVEPOINT ${sp}`);
          }
          return { command: "COMMIT", rowCount: 0, oid: 0, fields: [], rows: [] } as never;
        }
        if (upper === "ROLLBACK") {
          const sp = savepointStack.pop();
          if (sp !== undefined) {
            return realClient.query(`ROLLBACK TO SAVEPOINT ${sp}`);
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

describe("WP-2E Live PostgreSQL Repository Contract Parity & Runtime Integration", () => {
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

  registerRepositoryContractParitySuite(async (fn) => {
    await withRolledBackSavepointPool(migratorClient!.pool, async (proxyPool) => {
      const bundle = createDrizzleRepositories({
        pool: proxyPool,
      } as unknown as PostgresClientHandle);
      await fn(bundle);
    });
  });

  it("enforces live app_runtime NOBYPASSRLS and app.current_owner_id within repository transactions and leaves 0 committed rows", async () => {
    await withRolledBackSavepointPool(migratorClient!.pool, async (proxyPool, realClient) => {
      const bundle = createDrizzleRepositories({
        pool: proxyPool,
      } as unknown as PostgresClientHandle);
      const ownerA = asOwnerId("wp2e-rls-owner-a");
      const ownerB = asOwnerId("wp2e-rls-owner-b");

      await bundle.unitOfWork.runInTransaction(async () => {
        const created = await bundle.taskRepository.create(ownerA, { title: "Tx task" });
        const found = await bundle.taskRepository.findById(ownerA, created.id);
        expect(found?.title).toBe("Tx task");

        // Cross-owner call within same transaction fails closed
        await expect(bundle.taskRepository.findById(ownerB, created.id)).rejects.toBeInstanceOf(
          ForbiddenError,
        );
      });

      // Verify runtime pool (Transaction Pooler :6543) can also execute an app_runtime rolled-back check
      await withRolledBackSavepointPool(runtimeClient!.pool, async (runtimeProxyPool) => {
        const runtimeBundle = createDrizzleRepositories({
          pool: runtimeProxyPool,
        } as unknown as PostgresClientHandle);
        const createdViaRuntime = await runtimeBundle.taskRepository.create(ownerA, {
          title: "Pooler task",
        });
        expect(
          (await runtimeBundle.taskRepository.findById(ownerA, createdViaRuntime.id))?.title,
        ).toBe("Pooler task");
      });

      // Confirm active role switched to app_runtime during operations
      const roleCheck = await realClient.query<{ current_user: string }>(`SELECT current_user`);
      expect(roleCheck.rows[0]?.current_user).toBe("app_runtime");
    });

    // Confirm 0 rows remain committed after rolled-back test transactions
    const client = await migratorClient!.pool.connect();
    try {
      const countRes = await client.query<{ cnt: string }>(
        `SELECT count(*)::text AS cnt FROM "public"."tasks"`,
      );
      expect(countRes.rows[0]?.cnt).toBe("0");
    } finally {
      client.release();
    }
  });

  it("integrates STORAGE_MODE=postgres with application services cleanly inside rolled-back transactions", async () => {
    await withRolledBackSavepointPool(migratorClient!.pool, async (proxyPool) => {
      const services = createServicesRuntime({
        env: {
          nodeEnv: "test",
          appEnv: "test",
          effectiveEnv: "test",
          aiMode: "mock",
          storageMode: "postgres",
          databaseUrl: "postgresql://unused:pw@localhost:5432/unused",
          databaseDirectUrl: undefined,
          databaseUrlTest: undefined,
          databaseDirectUrlTest: undefined,
          dbSslCaCertPath: undefined,
          dbPoolMax: 2,
          dbConnectTimeoutMs: 5000,
          dbStatementTimeoutMs: 10000,
          agentMaxSteps: 8,
          conversationMaxMessages: 30,
          confirmationExpiryMinutes: 10,
          identityMode: "disabled",
          enableSyntheticIdentity: false,
          syntheticIdentityEnabled: false,
          logLevel: "error",
        },
        postgresClient: {
          pool: proxyPool,
          db: {} as never,
          isClosed: () => false,
          checkHealth: async () => ({ ok: true, latencyMs: 1, serverVersionNum: 170012 }),
          assertPostgresVersion: async () => 170012,
          close: async () => undefined,
        },
      });

      const created = await services.taskService.create(
        {
          identity: {
            ownerId: asOwnerId("wp2e-service-owner"),
            source: "synthetic_test",
            isSynthetic: true,
          },
          requestId: "req-wp2e-service-1",
          timezone: "UTC",
        },
        { title: "Service task via Drizzle" },
      );
      expect(created.title).toBe("Service task via Drizzle");
    });
  });
});
