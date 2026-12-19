import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asOwnerId } from "@/domain/ids";
import {
  extractDatabaseIdentity,
  resolveMigrationDatabaseUrl,
  resolveTestDatabaseConfig,
} from "@/infrastructure/env";
import { ConflictError } from "@/infrastructure/errors";
import { createPostgresClient, type PostgresClientHandle } from "@/repositories/drizzle";
import { createPostgresServicesRuntime, type ServicesRuntime } from "@/services/storage-runtime";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
const P0_TABLES = [
  "agent_runs",
  "conversations",
  "messages",
  "pending_actions",
  "tasks",
  "tool_executions",
] as const;

function isIsolatedCommitEnabled(): boolean {
  const required = process.env.KARYA_REQUIRE_ISOLATED_PG_TESTS === "true";
  const allowCommit = process.env.KARYA_ALLOW_ISOLATED_PG_COMMIT === "true";
  const rawUrl = process.env.DATABASE_URL_TEST;

  if (!allowCommit || !rawUrl) {
    if (required) {
      throw new Error(
        "KARYA_REQUIRE_ISOLATED_PG_TESTS=true requires KARYA_ALLOW_ISOLATED_PG_COMMIT=true and DATABASE_URL_TEST pointing to an isolated loopback PostgreSQL instance.",
      );
    }
    return false;
  }

  let identity;
  try {
    identity = extractDatabaseIdentity(rawUrl);
  } catch {
    if (required) {
      throw new Error("DATABASE_URL_TEST is not a valid PostgreSQL connection URL.");
    }
    return false;
  }

  const isLoopback = LOOPBACK_HOSTS.has(identity.hostname);
  if (!isLoopback && required) {
    throw new Error(
      "Refusing to run required isolated PostgreSQL race tests against a non-loopback host.",
    );
  }
  return isLoopback;
}

function makeCtx(ownerId: ReturnType<typeof asOwnerId>, reqId: string) {
  return {
    ownerId,
    source: "synthetic_test" as const,
    identity: { ownerId, source: "synthetic_test" as const, isSynthetic: true },
    requestId: reqId,
    timezone: "UTC",
  };
}

const describeIsolated = isIsolatedCommitEnabled() ? describe : describe.skip;

describeIsolated(
  "WP-4B Isolated Multi-Connection Races, Pool GUC Isolation & app_runtime Verification",
  () => {
    let migratorClient: PostgresClientHandle;
    let runtimeClientA: PostgresClientHandle;
    let runtimeClientB: PostgresClientHandle;
    let servicesA: ServicesRuntime;
    let servicesB: ServicesRuntime;

    const ownerA = asOwnerId(`wp4b-a-${randomUUID()}`);
    const ownerB = asOwnerId(`wp4b-b-${randomUUID()}`);

    beforeAll(() => {
      const runtimeConfig = resolveTestDatabaseConfig(process.env);
      const id = extractDatabaseIdentity(runtimeConfig.connectionString);
      if (!LOOPBACK_HOSTS.has(id.hostname)) {
        throw new Error(
          "Refusing to run committed multi-connection race tests against non-loopback host.",
        );
      }

      const migrationUrl = resolveMigrationDatabaseUrl(process.env, "test");
      migratorClient = createPostgresClient({
        config: { ...runtimeConfig, connectionString: migrationUrl, maxPoolSize: 2 },
        ssl: false,
      });

      runtimeClientA = createPostgresClient({
        config: { ...runtimeConfig, maxPoolSize: 4 },
        ssl: false,
      });
      runtimeClientB = createPostgresClient({
        config: { ...runtimeConfig, maxPoolSize: 4 },
        ssl: false,
      });

      const baseEnv = {
        nodeEnv: "test" as const,
        appEnv: "test" as const,
        effectiveEnv: "test" as const,
        aiMode: "mock" as const,
        storageMode: "postgres" as const,
        databaseUrl: runtimeConfig.connectionString,
        databaseDirectUrl: undefined,
        databaseUrlTest: runtimeConfig.connectionString,
        databaseDirectUrlTest: migrationUrl,
        dbSslCaCertPath: undefined,
        dbPoolMax: 4,
        dbConnectTimeoutMs: runtimeConfig.connectTimeoutMs,
        dbStatementTimeoutMs: runtimeConfig.statementTimeoutMs,
        agentMaxSteps: 8,
        conversationMaxMessages: 30,
        confirmationExpiryMinutes: 10,
        identityMode: "synthetic" as const,
        enableSyntheticIdentity: true,
        syntheticIdentityEnabled: true,
        logLevel: "error" as const,
      };

      servicesA = createPostgresServicesRuntime({ env: baseEnv, postgresClient: runtimeClientA });
      servicesB = createPostgresServicesRuntime({ env: baseEnv, postgresClient: runtimeClientB });
    });

    afterAll(async () => {
      try {
        if (runtimeClientA) {
          for (const targetOwner of [ownerA, ownerB]) {
            const client = await runtimeClientA.pool.connect();
            try {
              await client.query("BEGIN");
              await client.query("SELECT set_config('app.current_owner_id', $1, true)", [
                targetOwner,
              ]);
              await client.query("DELETE FROM pending_actions WHERE owner_id = $1", [targetOwner]);
              await client.query("DELETE FROM conversations WHERE owner_id = $1", [targetOwner]);
              await client.query("DELETE FROM tasks WHERE owner_id = $1", [targetOwner]);
              await client.query("COMMIT");
            } catch (err) {
              await client.query("ROLLBACK").catch(() => undefined);
              throw err;
            } finally {
              client.release();
            }
          }
        }
      } finally {
        await servicesA?.close();
        await servicesB?.close();
        await migratorClient?.close();
      }
    });

    it("verifies app_runtime login restrictions and FORCE RLS on all 6 P0 tables", async () => {
      const client = await runtimeClientA.pool.connect();
      try {
        const roleRes = await client.query<{
          active_role: string;
          rolsuper: boolean;
          rolcreatedb: boolean;
          rolcreaterole: boolean;
          rolbypassrls: boolean;
        }>(
          `SELECT current_user AS active_role, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls
           FROM pg_roles WHERE rolname = current_user`,
        );
        const role = roleRes.rows[0];
        expect(role).toBeDefined();
        expect(role?.active_role).toBe("app_runtime");
        expect(role?.rolsuper).toBe(false);
        expect(role?.rolcreatedb).toBe(false);
        expect(role?.rolcreaterole).toBe(false);
        expect(role?.rolbypassrls).toBe(false);

        // Runtime must not be able to execute DDL
        await expect(client.query("CREATE TABLE wp4b_should_fail (id int)")).rejects.toMatchObject({
          code: "42501",
        });

        const rlsRes = await client.query<{
          relname: string;
          relrowsecurity: boolean;
          relforcerowsecurity: boolean;
        }>(
          `SELECT relname, relrowsecurity, relforcerowsecurity
           FROM pg_class
           WHERE relname = ANY($1::text[])
           ORDER BY relname ASC`,
          [P0_TABLES],
        );
        expect(rlsRes.rows).toHaveLength(P0_TABLES.length);
        for (const row of rlsRes.rows) {
          expect(row.relrowsecurity).toBe(true);
          expect(row.relforcerowsecurity).toBe(true);
        }
      } finally {
        client.release();
      }
    });

    it("prevents connection-pool GUC bleed across recycled app_runtime connections", async () => {
      await servicesA.taskService.create(makeCtx(ownerA, "req-guc-a"), {
        title: "Owner A private task",
      });
      await servicesB.taskService.create(makeCtx(ownerB, "req-guc-b"), {
        title: "Owner B private task",
      });

      // Acquire raw recycled connection from pool A without setting app.current_owner_id
      const raw = await runtimeClientA.pool.connect();
      try {
        const resUnscoped = await raw.query("SELECT id FROM tasks");
        expect(resUnscoped.rows).toHaveLength(0);

        await raw.query("BEGIN");
        await raw.query("SELECT set_config('app.current_owner_id', '', true)");
        const resEmpty = await raw.query("SELECT id FROM tasks");
        expect(resEmpty.rows).toHaveLength(0);
        await raw.query("ROLLBACK");
      } finally {
        raw.release();
      }

      const ownerBList = await servicesB.taskService.list(makeCtx(ownerB, "req-guc-b-list"), {
        view: "all",
      });
      expect(ownerBList.items.every((t) => t.ownerId === ownerB)).toBe(true);
      expect(ownerBList.items.some((t) => t.title === "Owner A private task")).toBe(false);
    });

    it("enforces optimistic expectedVersion across two separate concurrent pool connections", async () => {
      const created = await servicesA.taskService.create(makeCtx(ownerA, "req-ver-init"), {
        title: "Concurrent version target",
      });
      expect(created.version).toBe(1);

      const results = await Promise.allSettled([
        servicesA.taskService.update(
          makeCtx(ownerA, "req-ver-a"),
          created.id,
          { title: "Winner A" },
          { expectedVersion: 1 },
        ),
        servicesB.taskService.update(
          makeCtx(ownerA, "req-ver-b"),
          created.id,
          { title: "Winner B" },
          { expectedVersion: 1 },
        ),
      ]);

      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.reason).toBeInstanceOf(ConflictError);

      const finalTask = await servicesA.taskService.getById(
        makeCtx(ownerA, "req-ver-check"),
        created.id,
      );
      expect(finalTask.version).toBe(2);
    });

    it("enforces single-use PendingAction confirmation across two separate concurrent pool connections", async () => {
      const created = await servicesA.taskService.create(makeCtx(ownerA, "req-pa-init"), {
        title: "Concurrent delete target",
      });
      const pending = await servicesA.confirmationService.createPendingAction(
        makeCtx(ownerA, "req-pa-req"),
        {
          actionType: "TASK_DELETE",
          resourceId: created.id,
        },
      );

      const results = await Promise.allSettled([
        servicesA.confirmationService.confirm(makeCtx(ownerA, "req-pa-a"), pending.id),
        servicesB.confirmationService.confirm(makeCtx(ownerA, "req-pa-b"), pending.id),
      ]);

      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.reason).toBeInstanceOf(ConflictError);

      const trashed = await servicesA.taskService.list(makeCtx(ownerA, "req-pa-trash"), {
        view: "trash",
      });
      expect(trashed.items.some((t) => t.id === created.id)).toBe(true);
    });

    it("enforces clientRequestId idempotency across two separate concurrent pool connections", async () => {
      const conv = await servicesA.conversationService.createConversation(
        makeCtx(ownerA, "req-idem-init"),
        { title: "Idempotency race conversation" },
      );
      const clientReqId = `idem-${randomUUID()}`;

      await Promise.allSettled([
        servicesA.conversationService.appendMessage(makeCtx(ownerA, "req-idem-a"), {
          conversationId: conv.id,
          role: "user",
          parts: [{ type: "text", text: "hello once" }],
          clientRequestId: clientReqId,
        }),
        servicesB.conversationService.appendMessage(makeCtx(ownerA, "req-idem-b"), {
          conversationId: conv.id,
          role: "user",
          parts: [{ type: "text", text: "hello once" }],
          clientRequestId: clientReqId,
        }),
      ]);

      const detail = await servicesA.conversationService.getById(
        makeCtx(ownerA, "req-idem-check"),
        conv.id,
      );
      const matches = detail.messages.filter((m) => m.clientRequestId === clientReqId);
      expect(matches).toHaveLength(1);
    });
  },
);
