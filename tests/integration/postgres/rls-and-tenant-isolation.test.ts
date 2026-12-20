import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  asConversationId,
  asOwnerId,
  asPendingActionId,
  asProjectId,
  asTaskId,
} from "@/domain/ids";
import { ForbiddenError, NotFoundError } from "@/infrastructure/errors";
import {
  type PostgresClientHandle,
  type PostgresPoolClientLike,
  type PostgresPoolLike,
} from "@/repositories/drizzle";
import { createPostgresServicesRuntime } from "@/services/storage-runtime";
import { parseEnv } from "@/infrastructure/env";
import { createPgTestClients } from "../../shared/pg-test-client";

const ALL_TABLES = [
  "agent_runs",
  "conversations",
  "lists",
  "messages",
  "pending_actions",
  "sticky_notes",
  "tags",
  "task_tags",
  "tasks",
  "tool_executions",
] as const;

const WP4C_TABLES = ["lists", "tags", "task_tags", "sticky_notes"] as const;

async function withRolledBackSavepointProxy<T>(
  pool: PostgresPoolLike,
  fn: (proxyPool: PostgresPoolLike, realClient: PostgresPoolClientLike) => Promise<T>,
): Promise<T> {
  const realClient = await pool.connect();
  let spCounter = 0;
  const stack: string[] = [];

  await realClient.query("BEGIN");

  const proxyClient: PostgresPoolClientLike = {
    async query(sqlOrConfig: unknown, values?: readonly unknown[]) {
      if (typeof sqlOrConfig === "string") {
        const upper = sqlOrConfig.trim().toUpperCase();
        if (upper === "BEGIN" || upper === "BEGIN READ ONLY") {
          const sp = `wp2g_sp_${++spCounter}`;
          stack.push(sp);
          return realClient.query(`SAVEPOINT ${sp}`);
        }
        if (upper === "COMMIT") {
          const sp = stack.pop();
          if (sp !== undefined) {
            return realClient.query(`RELEASE SAVEPOINT ${sp}`);
          }
          return { command: "COMMIT", rowCount: 0, oid: 0, fields: [], rows: [] } as never;
        }
        if (upper === "ROLLBACK") {
          const sp = stack.pop();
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

async function expectSqlStateInSavepoint(
  client: PostgresPoolClientLike,
  spName: string,
  operation: () => Promise<unknown>,
  expectedSqlState: string,
): Promise<void> {
  await client.query(`SAVEPOINT ${spName}`);
  try {
    await expect(operation()).rejects.toMatchObject({ code: expectedSqlState });
  } finally {
    await client.query(`ROLLBACK TO SAVEPOINT ${spName}`);
    await client.query(`RELEASE SAVEPOINT ${spName}`);
  }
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

describe("WP-2G Live PostgreSQL RLS, Role Separation & Tenant Isolation", () => {
  let pgClients: ReturnType<typeof createPgTestClients> | undefined;
  let migratorClient: PostgresClientHandle | undefined;
  let runtimeClient: PostgresClientHandle | undefined;
  let isLoopback = false;

  beforeAll(() => {
    pgClients = createPgTestClients({ maxPoolSize: 2 });
    migratorClient = pgClients.adminClient;
    runtimeClient = pgClients.runtimeClient;
    isLoopback = pgClients.isLoopback;
  });

  afterAll(async () => {
    await pgClients?.closeAll();
  });

  it("verifies database roles, least-privilege P0 grants, FORCE RLS, and fail-closed policies in catalog metadata", async () => {
    const client = await migratorClient!.pool.connect();
    try {
      await client.query("BEGIN READ ONLY");

      const rolesRes = await client.query<{
        rolname: string;
        rolsuper: boolean;
        rolbypassrls: boolean;
        rolcreatedb: boolean;
        rolcreaterole: boolean;
        rolcanlogin: boolean;
        rolinherit: boolean;
      }>(
        `SELECT rolname, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole, rolcanlogin, rolinherit
         FROM pg_roles
         WHERE rolname IN ('app_runtime', 'app_migrator', 'anon', 'authenticated', 'postgres')
         ORDER BY rolname ASC`,
      );

      const byRole = new Map(rolesRes.rows.map((r) => [r.rolname, r]));
      const appRuntime = byRole.get("app_runtime");
      expect(appRuntime).toMatchObject({
        rolname: "app_runtime",
        rolsuper: false,
        rolbypassrls: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolinherit: false,
      });
      // Isolated CI configures app_runtime with LOGIN; shared Supabase Dev uses NOLOGIN template role.
      if (isLoopback || process.env.KARYA_REQUIRE_ISOLATED_PG_TESTS === "true") {
        expect(appRuntime?.rolcanlogin).toBe(true);
      } else {
        expect(appRuntime?.rolcanlogin).toBe(false);
      }

      const migratorIdentity = await client.query<{ active_role: string }>(
        `SELECT current_user AS active_role`,
      );
      expect(migratorIdentity.rows[0]?.active_role).not.toBe("app_runtime");

      const appMigrator = byRole.get("app_migrator");
      if (appMigrator !== undefined) {
        expect(appMigrator.rolname).not.toBe(appRuntime?.rolname);
        expect(appMigrator.rolsuper).toBe(false);
        expect(appMigrator.rolbypassrls).toBe(false);
      }

      // Verify the actual runtime pool connection authenticates as app_runtime in isolated CI
      // and transitions cleanly to least-privilege app_runtime under SET LOCAL ROLE everywhere.
      const rtClient = await runtimeClient!.pool.connect();
      try {
        await rtClient.query("BEGIN READ ONLY");
        const directIdentity = await rtClient.query<{
          active_role: string;
          rolsuper: boolean;
          rolbypassrls: boolean;
          rolcreatedb: boolean;
          rolcreaterole: boolean;
          rolinherit: boolean;
        }>(
          `SELECT current_user AS active_role, r.rolsuper, r.rolbypassrls, r.rolcreatedb, r.rolcreaterole, r.rolinherit
           FROM pg_roles r
           WHERE r.rolname = current_user`,
        );
        if (isLoopback || process.env.KARYA_REQUIRE_ISOLATED_PG_TESTS === "true") {
          expect(directIdentity.rows[0]).toEqual({
            active_role: "app_runtime",
            rolsuper: false,
            rolbypassrls: false,
            rolcreatedb: false,
            rolcreaterole: false,
            rolinherit: false,
          });
          expect(directIdentity.rows[0]?.active_role).not.toBe(
            migratorIdentity.rows[0]?.active_role,
          );
        }

        await rtClient.query(`SET LOCAL ROLE "app_runtime"`);
        const scopedIdentity = await rtClient.query<{
          active_role: string;
          rolsuper: boolean;
          rolbypassrls: boolean;
          rolcreatedb: boolean;
          rolcreaterole: boolean;
          rolinherit: boolean;
        }>(
          `SELECT current_user AS active_role, r.rolsuper, r.rolbypassrls, r.rolcreatedb, r.rolcreaterole, r.rolinherit
           FROM pg_roles r
           WHERE r.rolname = current_user`,
        );
        expect(scopedIdentity.rows[0]).toEqual({
          active_role: "app_runtime",
          rolsuper: false,
          rolbypassrls: false,
          rolcreatedb: false,
          rolcreaterole: false,
          rolinherit: false,
        });
      } finally {
        await rtClient.query("ROLLBACK").catch(() => undefined);
        rtClient.release();
      }

      const postgresRole = byRole.get("postgres");
      expect(postgresRole?.rolbypassrls).toBe(true);
      for (const clientRoleName of ["anon", "authenticated"] as const) {
        const role = byRole.get(clientRoleName);
        if (role !== undefined) {
          expect(role.rolsuper).toBe(false);
          expect(role.rolbypassrls).toBe(false);
        }
      }

      const schemaPrivs = await client.query<{
        app_runtime_usage: boolean;
        app_runtime_create: boolean;
      }>(
        `SELECT
           has_schema_privilege('app_runtime', 'public', 'USAGE') AS app_runtime_usage,
           has_schema_privilege('app_runtime', 'public', 'CREATE') AS app_runtime_create`,
      );
      expect(schemaPrivs.rows[0]).toEqual({
        app_runtime_usage: true,
        app_runtime_create: false,
      });

      // Verify exact runtime privileges on all 10 tables and zero unintended grants for anon/authenticated/PUBLIC
      const grantsRes = await client.query<{
        grantee: string;
        table_name: string;
        privilege_type: string;
      }>(
        `SELECT grantee, table_name, privilege_type
         FROM information_schema.role_table_grants
         WHERE table_schema = 'public'
           AND table_name = ANY($1::text[])
           AND grantee IN ('app_runtime', 'anon', 'authenticated', 'PUBLIC')
         ORDER BY grantee, table_name, privilege_type`,
        [[...ALL_TABLES]],
      );

      const appRuntimeGrants = grantsRes.rows.filter((g) => g.grantee === "app_runtime");
      expect(appRuntimeGrants).toHaveLength(ALL_TABLES.length * 4); // SELECT, INSERT, UPDATE, DELETE per table (40 total)
      for (const g of appRuntimeGrants) {
        expect(["SELECT", "INSERT", "UPDATE", "DELETE"]).toContain(g.privilege_type);
      }

      const clientRoleGrants = grantsRes.rows.filter(
        (g) => g.grantee === "anon" || g.grantee === "authenticated" || g.grantee === "PUBLIC",
      );
      expect(clientRoleGrants).toEqual([]);

      // Verify ENABLE + FORCE ROW LEVEL SECURITY and policy definitions on all 10 tables
      const rlsRes = await client.query<{
        relname: string;
        relrowsecurity: boolean;
        relforcerowsecurity: boolean;
      }>(
        `SELECT cls.relname, cls.relrowsecurity, cls.relforcerowsecurity
         FROM pg_class cls
         JOIN pg_namespace n ON n.oid = cls.relnamespace
         WHERE n.nspname = 'public' AND cls.relkind = 'r' AND cls.relname = ANY($1::text[])
         ORDER BY cls.relname ASC`,
        [[...ALL_TABLES]],
      );
      expect(rlsRes.rows).toHaveLength(ALL_TABLES.length);
      for (const row of rlsRes.rows) {
        expect(row.relrowsecurity).toBe(true);
        expect(row.relforcerowsecurity).toBe(true);
      }

      const policiesRes = await client.query<{
        tablename: string;
        policyname: string;
        permissive: string;
        roles: string[];
        cmd: string;
        qual: string;
        with_check: string;
      }>(
        `SELECT tablename, policyname, permissive, roles::text[] AS roles, cmd, qual, with_check
         FROM pg_policies
         WHERE schemaname = 'public' AND tablename = ANY($1::text[])
         ORDER BY tablename ASC`,
        [[...ALL_TABLES]],
      );
      expect(policiesRes.rows).toHaveLength(ALL_TABLES.length);
      for (const pol of policiesRes.rows) {
        expect(pol.policyname).toBe(`${pol.tablename}_owner_isolation`);
        expect(pol.permissive).toBe("PERMISSIVE");
        expect(pol.roles).toContain("app_runtime");
        expect(pol.cmd).toBe("ALL");
        expect(pol.qual).toContain("app.current_owner_id");
        expect(pol.qual.toLowerCase()).toContain("nullif");
        expect(pol.with_check).toContain("app.current_owner_id");
        expect(pol.with_check.toLowerCase()).toContain("nullif");
      }
    } finally {
      await client.query("ROLLBACK").catch(() => undefined);
      client.release();
    }
  });

  it("verifies transaction-local set_config resets on COMMIT and ROLLBACK on a pooled connection without bleed", async () => {
    const client = await runtimeClient!.pool.connect();
    try {
      // Tx 1 sets local owner and COMMITs (read-only / zero writes)
      await client.query("BEGIN READ ONLY");
      await client.query(`SET LOCAL ROLE "app_runtime"`);
      await client.query(`SELECT set_config('app.current_owner_id', $1, true)`, ["owner-a"]);
      const during1 = await client.query<{ guc: string | null }>(
        `SELECT current_setting('app.current_owner_id', true) AS guc`,
      );
      expect(during1.rows[0]?.guc).toBe("owner-a");
      await client.query("COMMIT");

      // Tx 2 on same pooled client MUST start with cleared owner GUC and fail closed on SELECT
      await client.query("BEGIN READ ONLY");
      await client.query(`SET LOCAL ROLE "app_runtime"`);
      const afterCommit = await client.query<{ guc: string | null }>(
        `SELECT nullif(btrim(current_setting('app.current_owner_id', true)), '') AS guc`,
      );
      expect(afterCommit.rows[0]?.guc).toBeNull();
      const readTasks = await client.query<{ cnt: number }>(
        `SELECT count(*)::int AS cnt FROM tasks`,
      );
      expect(readTasks.rows[0]?.cnt).toBe(0);
      await client.query("ROLLBACK");

      // Tx 3 sets owner-b then ROLLBACKs
      await client.query("BEGIN READ ONLY");
      await client.query(`SET LOCAL ROLE "app_runtime"`);
      await client.query(`SELECT set_config('app.current_owner_id', $1, true)`, ["owner-b"]);
      await client.query("ROLLBACK");

      // Tx 4 on same pooled client sees null owner GUC after ROLLBACK
      await client.query("BEGIN READ ONLY");
      await client.query(`SET LOCAL ROLE "app_runtime"`);
      const afterRollback = await client.query<{ guc: string | null }>(
        `SELECT nullif(btrim(current_setting('app.current_owner_id', true)), '') AS guc`,
      );
      expect(afterRollback.rows[0]?.guc).toBeNull();
    } finally {
      await client.query("ROLLBACK").catch(() => undefined);
      client.release();
    }
  });

  it("enforces fail-closed RLS directly under app_runtime for missing/empty context, DDL restriction, and all 6 tables cross-owner isolation", async () => {
    const client = await migratorClient!.pool.connect();
    try {
      await client.query("BEGIN");

      const ownerA = "owner-a";
      const ownerB = "owner-b";
      const taskA = randomUUID();
      const convA = randomUUID();
      const msgA = randomUUID();
      const pendingA = randomUUID();
      const runA = randomUUID();
      const traceA = randomUUID();
      const now = new Date("2026-12-17T00:00:00.000Z");

      // Seed owner-a rows inside the uncommitted transaction under app_runtime with owner-a context
      await client.query("SAVEPOINT seed_a");
      await client.query(`SET LOCAL ROLE "app_runtime"`);
      await client.query(`SELECT set_config('app.current_owner_id', $1, true)`, [ownerA]);
      await client.query(
        `INSERT INTO tasks (id, owner_id, title, status, priority, created_at, updated_at, version)
         VALUES ($1, $2, 'Owner A secret task', 'TODO', 'MEDIUM', $3, $3, 1)`,
        [taskA, ownerA, now],
      );
      await client.query(
        `INSERT INTO conversations (id, owner_id, title, created_at, updated_at)
         VALUES ($1, $2, 'Owner A chat', $3, $3)`,
        [convA, ownerA, now],
      );
      await client.query(
        `INSERT INTO messages (id, conversation_id, owner_id, role, parts, parts_schema_version, created_at)
         VALUES ($1, $2, $3, 'user', '[{"type":"text","text":"Owner A secret"}]'::jsonb, 1, $4)`,
        [msgA, convA, ownerA, now],
      );
      await client.query(
        `INSERT INTO pending_actions (id, owner_id, conversation_id, action_type, resource_type, resource_id, summary, payload, status, created_at, expires_at)
         VALUES ($1, $2, $3, 'TASK_DELETE', 'task', $4, 'Delete A', '{"expectedVersion":1}'::jsonb, 'PENDING', $5, $6)`,
        [pendingA, ownerA, convA, taskA, now, new Date("2026-12-17T00:10:00.000Z")],
      );
      await client.query(
        `INSERT INTO agent_runs (id, owner_id, conversation_id, request_id, status, step_count, started_at)
         VALUES ($1, $2, $3, 'wp2g-req-a', 'RUNNING', 0, $4)`,
        [runA, ownerA, convA, now],
      );
      await client.query(
        `INSERT INTO tool_executions (id, run_id, owner_id, agent_id, agent_version, tool_id, tool_version, step_index, status, redacted_args_summary, created_at)
         VALUES ($1, $2, $3, 'task-agent', '1.0.0', 'createTask', '1.0.0', 0, 'COMPLETED', '{}'::jsonb, $4)`,
        [traceA, runA, ownerA, now],
      );
      await client.query("RELEASE SAVEPOINT seed_a");

      // 1. Missing and whitespace/empty app.current_owner_id fail closed for SELECT (0 rows) and INSERT (42501)
      for (const emptyContext of [null, "", "   "]) {
        await client.query("SAVEPOINT check_empty_ctx");
        await client.query(`SET LOCAL ROLE "app_runtime"`);
        await client.query(`SELECT set_config('app.current_owner_id', $1, true)`, [emptyContext]);

        for (const tbl of ALL_TABLES) {
          const sel = await client.query<{ cnt: number }>(
            `SELECT count(*)::int AS cnt FROM "public"."${tbl}"`,
          );
          expect(sel.rows[0]?.cnt).toBe(0);
        }

        await expectSqlStateInSavepoint(
          client,
          "ins_empty_tasks",
          () =>
            client.query(
              `INSERT INTO tasks (id, owner_id, title, created_at, updated_at, version) VALUES ($1, $2, 'Fail', $3, $3, 1)`,
              [randomUUID(), ownerA, now],
            ),
          "42501",
        );
        await expectSqlStateInSavepoint(
          client,
          "ins_empty_convs",
          () =>
            client.query(
              `INSERT INTO conversations (id, owner_id, created_at, updated_at) VALUES ($1, $2, $3, $3)`,
              [randomUUID(), ownerA, now],
            ),
          "42501",
        );
        await expectSqlStateInSavepoint(
          client,
          "ins_empty_msgs",
          () =>
            client.query(
              `INSERT INTO messages (id, conversation_id, owner_id, role, parts, parts_schema_version, created_at)
               VALUES ($1, $2, $3, 'user', '[{"type":"text","text":"x"}]'::jsonb, 1, $4)`,
              [randomUUID(), convA, ownerA, now],
            ),
          "42501",
        );
        await expectSqlStateInSavepoint(
          client,
          "ins_empty_pending",
          () =>
            client.query(
              `INSERT INTO pending_actions (id, owner_id, action_type, resource_type, resource_id, summary, payload, status, created_at, expires_at)
               VALUES ($1, $2, 'TASK_DELETE', 'task', $3, 's', '{}'::jsonb, 'PENDING', $4, $5)`,
              [randomUUID(), ownerA, taskA, now, new Date("2026-12-17T00:10:00.000Z")],
            ),
          "42501",
        );
        await expectSqlStateInSavepoint(
          client,
          "ins_empty_runs",
          () =>
            client.query(
              `INSERT INTO agent_runs (id, owner_id, conversation_id, request_id, status, step_count, started_at)
               VALUES ($1, $2, $3, 'r', 'RUNNING', 0, $4)`,
              [randomUUID(), ownerA, convA, now],
            ),
          "42501",
        );
        await expectSqlStateInSavepoint(
          client,
          "ins_empty_traces",
          () =>
            client.query(
              `INSERT INTO tool_executions (id, run_id, owner_id, agent_id, agent_version, tool_id, tool_version, step_index, status, redacted_args_summary, created_at)
               VALUES ($1, $2, $3, 'a', '1', 't', '1', 0, 'STARTED', '{}'::jsonb, $4)`,
              [randomUUID(), runA, ownerA, now],
            ),
          "42501",
        );

        await client.query("ROLLBACK TO SAVEPOINT check_empty_ctx");
        await client.query("RELEASE SAVEPOINT check_empty_ctx");
      }

      // 2. Owner-b direct SQL probes under app_runtime cannot read, update, delete, or forge owner-a rows or DDL
      await client.query("SAVEPOINT check_owner_b_sql");
      await client.query(`SET LOCAL ROLE "app_runtime"`);
      await client.query(`SELECT set_config('app.current_owner_id', $1, true)`, [ownerB]);

      // SELECT returns 0 rows on every table
      for (const tbl of ALL_TABLES) {
        const res = await client.query<{ id: string }>(`SELECT owner_id FROM "public"."${tbl}"`);
        expect(res.rows).toHaveLength(0);
      }

      // UPDATE / DELETE targeting owner-a PKs affects 0 rows
      expect(
        (await client.query(`UPDATE tasks SET title = 'Hacked' WHERE id = $1`, [taskA])).rowCount,
      ).toBe(0);
      expect((await client.query(`DELETE FROM tasks WHERE id = $1`, [taskA])).rowCount).toBe(0);
      expect(
        (await client.query(`UPDATE conversations SET title = 'Hacked' WHERE id = $1`, [convA]))
          .rowCount,
      ).toBe(0);
      expect(
        (await client.query(`DELETE FROM conversations WHERE id = $1`, [convA])).rowCount,
      ).toBe(0);
      expect((await client.query(`DELETE FROM messages WHERE id = $1`, [msgA])).rowCount).toBe(0);
      expect(
        (
          await client.query(`UPDATE pending_actions SET status = 'CONFIRMED' WHERE id = $1`, [
            pendingA,
          ])
        ).rowCount,
      ).toBe(0);
      expect((await client.query(`DELETE FROM agent_runs WHERE id = $1`, [runA])).rowCount).toBe(0);
      expect(
        (await client.query(`DELETE FROM tool_executions WHERE id = $1`, [traceA])).rowCount,
      ).toBe(0);

      // INSERT pretending to be owner-a while context is owner-b rejected by RLS WITH CHECK (42501)
      await expectSqlStateInSavepoint(
        client,
        "forge_owner_a_task",
        () =>
          client.query(
            `INSERT INTO tasks (id, owner_id, title, created_at, updated_at, version) VALUES ($1, $2, 'Forged', $3, $3, 1)`,
            [randomUUID(), ownerA, now],
          ),
        "42501",
      );

      // INSERT as owner-b referencing owner-a's task/conversation/run rejected by composite FKs (23503)
      await expectSqlStateInSavepoint(
        client,
        "cross_owner_parent_fk",
        () =>
          client.query(
            `INSERT INTO tasks (id, owner_id, parent_task_id, title, created_at, updated_at, version)
             VALUES ($1, $2, $3, 'Cross parent', $4, $4, 1)`,
            [randomUUID(), ownerB, taskA, now],
          ),
        "23503",
      );
      await expectSqlStateInSavepoint(
        client,
        "cross_owner_msg_fk",
        () =>
          client.query(
            `INSERT INTO messages (id, conversation_id, owner_id, role, parts, parts_schema_version, created_at)
             VALUES ($1, $2, $3, 'user', '[{"type":"text","text":"x"}]'::jsonb, 1, $4)`,
            [randomUUID(), convA, ownerB, now],
          ),
        "23503",
      );
      await expectSqlStateInSavepoint(
        client,
        "cross_owner_run_fk",
        () =>
          client.query(
            `INSERT INTO agent_runs (id, owner_id, conversation_id, request_id, status, step_count, started_at)
             VALUES ($1, $2, $3, 'r-b', 'RUNNING', 0, $4)`,
            [randomUUID(), ownerB, convA, now],
          ),
        "23503",
      );
      await expectSqlStateInSavepoint(
        client,
        "cross_owner_trace_fk",
        () =>
          client.query(
            `INSERT INTO tool_executions (id, run_id, owner_id, agent_id, agent_version, tool_id, tool_version, step_index, status, redacted_args_summary, created_at)
             VALUES ($1, $2, $3, 'a', '1', 't', '1', 0, 'STARTED', '{}'::jsonb, $4)`,
            [randomUUID(), runA, ownerB, now],
          ),
        "23503",
      );

      // app_runtime cannot create tables in public schema (42501)
      await expectSqlStateInSavepoint(
        client,
        "no_ddl_app_runtime",
        () => client.query(`CREATE TABLE "public"."wp2g_forbidden_tbl" (id int)`),
        "42501",
      );

      await client.query("ROLLBACK TO SAVEPOINT check_owner_b_sql");
      await client.query("RELEASE SAVEPOINT check_owner_b_sql");
    } finally {
      await client.query("ROLLBACK").catch(() => undefined);
      client.release();
    }
  });

  it("enforces two-owner isolation end-to-end across Application Services & Drizzle Repositories under app_runtime", async () => {
    await withRolledBackSavepointProxy(migratorClient!.pool, async (proxyPool) => {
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

      const ownerA = asOwnerId("owner-a");
      const ownerB = asOwnerId("owner-b");
      const ctxA = makeCtx(ownerA, "wp2g-a");
      const ctxB = makeCtx(ownerB, "wp2g-b");

      // Seed owner-a records across all 6 P0 tables
      const taskA = await runtime.taskService.create(ctxA, { title: "A private task" });
      const deletedTaskA = await runtime.taskService.create(ctxA, { title: "A trashed task" });
      await runtime.taskService.softDelete(ctxA, deletedTaskA.id);
      const pendingDeleteA = await runtime.confirmationService.createPendingAction(ctxA, {
        actionType: "TASK_DELETE",
        resourceId: taskA.id,
      });
      const pendingPurgeA = await runtime.confirmationService.createPendingAction(ctxA, {
        actionType: "TASK_PURGE",
        resourceId: deletedTaskA.id,
      });
      const convA = await runtime.conversationService.createConversation(ctxA, { title: "A chat" });
      await runtime.conversationService.appendMessage(ctxA, {
        conversationId: convA.id,
        role: "user",
        parts: [{ type: "text", text: "A secret msg" }],
        clientRequestId: "wp2g-msg-a",
      });
      const runA = await runtime.executionTraceService.startRun({
        ownerId: ownerA,
        conversationId: convA.id,
        requestId: "wp2g-run-a",
      });
      await runtime.executionTraceService.recordToolStep({
        runId: runA.id,
        ownerId: ownerA,
        agentId: "task-agent",
        agentVersion: "1.0.0",
        toolId: "createTask",
        toolVersion: "1.0.0",
        stepIndex: 0,
        status: "COMPLETED",
        redactedArgsSummary: { title: "A" },
      });

      // Owner-b cross-owner probes at Service + Repository layer
      await expect(runtime.taskService.getById(ctxB, taskA.id)).rejects.toThrowError(NotFoundError);
      expect((await runtime.taskService.list(ctxB)).items).toEqual([]);
      await expect(
        runtime.taskService.create(ctxB, { title: "Cross child", parentTaskId: taskA.id }),
      ).rejects.toThrowError(NotFoundError);
      await expect(
        runtime.taskService.update(ctxB, taskA.id, { title: "Tamper" }),
      ).rejects.toThrowError(NotFoundError);
      await expect(runtime.taskService.softDelete(ctxB, taskA.id)).rejects.toThrowError(
        NotFoundError,
      );
      await expect(runtime.taskService.restore(ctxB, deletedTaskA.id)).rejects.toThrowError(
        NotFoundError,
      );
      await expect(
        runtime.taskRepository.purge(ownerB, asTaskId(deletedTaskA.id), {
          confirmedActionId: asPendingActionId(pendingPurgeA.id),
        }),
      ).resolves.toBe(false);

      // Conversations & messages
      await expect(runtime.conversationService.getById(ctxB, convA.id)).rejects.toThrowError(
        NotFoundError,
      );
      expect((await runtime.conversationService.listConversations(ctxB)).items).toEqual([]);
      expect(await runtime.conversationRepository.listMessages(ownerB, convA.id)).toEqual([]);
      await expect(
        runtime.conversationService.appendMessage(ctxB, {
          conversationId: convA.id,
          role: "user",
          parts: [{ type: "text", text: "Intrusion" }],
        }),
      ).rejects.toThrowError(NotFoundError);

      // PendingActions
      await expect(
        runtime.confirmationService.getById(ctxB, pendingDeleteA.id),
      ).rejects.toThrowError(NotFoundError);
      await expect(
        runtime.confirmationService.confirm(ctxB, pendingDeleteA.id),
      ).rejects.toThrowError(NotFoundError);
      await expect(
        runtime.confirmationService.cancel(ctxB, pendingDeleteA.id),
      ).rejects.toThrowError(NotFoundError);
      await expect(
        runtime.confirmationService.createPendingAction(ctxB, {
          actionType: "TASK_DELETE",
          resourceId: asTaskId(taskA.id),
        }),
      ).rejects.toThrowError(NotFoundError);

      // AgentRuns & ToolExecutions
      expect(await runtime.agentRunRepository.findRunById(ownerB, runA.id)).toBeNull();
      expect(await runtime.agentRunRepository.listToolExecutionsByRun(ownerB, runA.id)).toEqual([]);
      await expect(runtime.executionTraceService.getRunById(ctxB, runA.id)).rejects.toThrowError(
        NotFoundError,
      );
      await expect(
        runtime.executionTraceService.listToolExecutions(ctxB, runA.id),
      ).rejects.toThrowError(NotFoundError);
      await expect(
        runtime.executionTraceService.startRun({
          ownerId: ownerB,
          conversationId: asConversationId(convA.id),
          requestId: "wp2g-cross-run",
        }),
      ).rejects.toThrowError(NotFoundError);
      await expect(
        runtime.executionTraceService.recordToolStep({
          runId: runA.id,
          ownerId: ownerB,
          agentId: "task-agent",
          agentVersion: "1.0.0",
          toolId: "createTask",
          toolVersion: "1.0.0",
          stepIndex: 1,
          status: "STARTED",
          redactedArgsSummary: {},
        }),
      ).rejects.toThrowError(NotFoundError);

      // Same-transaction cross-owner escalation rejects before SQL with ForbiddenError
      await expect(
        runtime.unitOfWork.runInTransaction(async () => {
          await runtime.taskRepository.create(ownerA, { title: "Bind A" });
          await runtime.taskRepository.create(ownerB, { title: "Escalate B" });
        }),
      ).rejects.toThrowError(ForbiddenError);

      // Owner-a still reads its intact records cleanly
      const ownerATasks = await runtime.taskService.list(ctxA);
      expect(ownerATasks.items.map((t) => t.title)).toEqual(["A private task"]);
    });

    // Assert zero committed rows exist after rolled-back WP-2G tests
    const verifyClean = await migratorClient!.pool.connect();
    try {
      const counts = await verifyClean.query<{
        tasks_cnt: number;
        convs_cnt: number;
        msgs_cnt: number;
        pending_cnt: number;
        runs_cnt: number;
        traces_cnt: number;
      }>(`
        SELECT
          (SELECT count(*)::int FROM tasks) AS tasks_cnt,
          (SELECT count(*)::int FROM conversations) AS convs_cnt,
          (SELECT count(*)::int FROM messages) AS msgs_cnt,
          (SELECT count(*)::int FROM pending_actions) AS pending_cnt,
          (SELECT count(*)::int FROM agent_runs) AS runs_cnt,
          (SELECT count(*)::int FROM tool_executions) AS traces_cnt
      `);
      expect(counts.rows[0]).toEqual({
        tasks_cnt: 0,
        convs_cnt: 0,
        msgs_cnt: 0,
        pending_cnt: 0,
        runs_cnt: 0,
        traces_cnt: 0,
      });
    } finally {
      verifyClean.release();
    }
  });

  it("enforces fail-closed RLS, composite FKs, tag uniqueness, list-delete preservation, and service isolation across WP-4C tables", async () => {
    const client = await migratorClient!.pool.connect();
    try {
      await client.query("BEGIN");

      const ownerA = "owner-wp4c-a";
      const ownerB = "owner-wp4c-b";
      const listA = `list-${randomUUID()}`;
      const tagA = randomUUID();
      const tagB = randomUUID();
      const taskA = randomUUID();
      const taskB = randomUUID();
      const noteA = randomUUID();
      const now = new Date("2026-12-20T00:00:00.000Z");

      // Seed owner-a rows under app_runtime with owner-a context
      await client.query("SAVEPOINT seed_wp4c_a");
      await client.query(`SET LOCAL ROLE "app_runtime"`);
      await client.query(`SELECT set_config('app.current_owner_id', $1, true)`, [ownerA]);
      await client.query(
        `INSERT INTO lists (id, owner_id, name, color, sort_order, created_at, updated_at)
         VALUES ($1, $2, 'Work A', 'cyan', 0, $3, $3)`,
        [listA, ownerA, now],
      );
      await client.query(
        `INSERT INTO tasks (id, owner_id, project_id, title, status, priority, created_at, updated_at, version)
         VALUES ($1, $2, $3, 'Linked task A', 'TODO', 'MEDIUM', $4, $4, 1)`,
        [taskA, ownerA, listA, now],
      );
      await client.query(
        `INSERT INTO tags (id, owner_id, name, color, created_at, updated_at)
         VALUES ($1, $2, 'Urgent', 'coral', $3, $3)`,
        [tagA, ownerA, now],
      );
      await client.query(
        `INSERT INTO task_tags (owner_id, task_id, tag_id, created_at)
         VALUES ($1, $2, $3, $4)`,
        [ownerA, taskA, tagA, now],
      );
      await client.query(
        `INSERT INTO sticky_notes (id, owner_id, title, content, color, sort_order, created_at, updated_at)
         VALUES ($1, $2, 'Note A', 'Secret A', 'yellow', 0, $3, $3)`,
        [noteA, ownerA, now],
      );

      // Case-insensitive duplicate tag for same owner rejected (23505)
      await expectSqlStateInSavepoint(
        client,
        "dup_tag_owner_a",
        () =>
          client.query(
            `INSERT INTO tags (id, owner_id, name, color, created_at, updated_at)
             VALUES ($1, $2, '  urgent  ', 'cyan', $3, $3)`,
            [randomUUID(), ownerA, now],
          ),
        "23505",
      );
      await client.query("RELEASE SAVEPOINT seed_wp4c_a");

      // Empty / missing / whitespace owner context fails closed on all 4 WP-4C tables
      for (const emptyContext of [null, "", "   "]) {
        await client.query("SAVEPOINT wp4c_empty_ctx");
        await client.query(`SET LOCAL ROLE "app_runtime"`);
        await client.query(`SELECT set_config('app.current_owner_id', $1, true)`, [emptyContext]);

        for (const tbl of WP4C_TABLES) {
          const sel = await client.query<{ cnt: number }>(
            `SELECT count(*)::int AS cnt FROM "public"."${tbl}"`,
          );
          expect(sel.rows[0]?.cnt).toBe(0);
        }

        await expectSqlStateInSavepoint(
          client,
          "ins_empty_lists",
          () =>
            client.query(
              `INSERT INTO lists (id, owner_id, name, color, sort_order, created_at, updated_at)
               VALUES ($1, $2, 'Denied', 'cyan', 0, $3, $3)`,
              [`denied-${randomUUID()}`, ownerA, now],
            ),
          "42501",
        );
        await expectSqlStateInSavepoint(
          client,
          "ins_empty_tags",
          () =>
            client.query(
              `INSERT INTO tags (id, owner_id, name, color, created_at, updated_at)
               VALUES ($1, $2, 'Denied', 'cyan', $3, $3)`,
              [randomUUID(), ownerA, now],
            ),
          "42501",
        );
        await expectSqlStateInSavepoint(
          client,
          "ins_empty_task_tags",
          () =>
            client.query(
              `INSERT INTO task_tags (owner_id, task_id, tag_id, created_at)
               VALUES ($1, $2, $3, $4)`,
              [ownerA, taskA, tagA, now],
            ),
          "42501",
        );
        await expectSqlStateInSavepoint(
          client,
          "ins_empty_sticky_notes",
          () =>
            client.query(
              `INSERT INTO sticky_notes (id, owner_id, title, content, color, sort_order, created_at, updated_at)
               VALUES ($1, $2, 'Denied', '', 'yellow', 0, $3, $3)`,
              [randomUUID(), ownerA, now],
            ),
          "42501",
        );

        await client.query("ROLLBACK TO SAVEPOINT wp4c_empty_ctx");
        await client.query("RELEASE SAVEPOINT wp4c_empty_ctx");
      }

      // Owner B can create same-name tag ('urgent'), cannot read/modify/delete Owner A rows,
      // and composite FKs reject cross-owner task_tags links (23503).
      await client.query("SAVEPOINT wp4c_owner_b");
      await client.query(`SET LOCAL ROLE "app_runtime"`);
      await client.query(`SELECT set_config('app.current_owner_id', $1, true)`, [ownerB]);

      for (const tbl of WP4C_TABLES) {
        const res = await client.query(`SELECT owner_id FROM "public"."${tbl}"`);
        expect(res.rows).toHaveLength(0);
      }

      expect(
        (await client.query(`UPDATE lists SET name = 'Hacked' WHERE id = $1`, [listA])).rowCount,
      ).toBe(0);
      expect((await client.query(`DELETE FROM lists WHERE id = $1`, [listA])).rowCount).toBe(0);
      expect(
        (await client.query(`UPDATE tags SET name = 'Hacked' WHERE id = $1`, [tagA])).rowCount,
      ).toBe(0);
      expect((await client.query(`DELETE FROM tags WHERE id = $1`, [tagA])).rowCount).toBe(0);
      expect(
        (await client.query(`UPDATE sticky_notes SET title = 'Hacked' WHERE id = $1`, [noteA]))
          .rowCount,
      ).toBe(0);
      expect((await client.query(`DELETE FROM sticky_notes WHERE id = $1`, [noteA])).rowCount).toBe(
        0,
      );

      // Forged owner_id rejected by WITH CHECK (42501)
      await expectSqlStateInSavepoint(
        client,
        "forge_list_owner_a",
        () =>
          client.query(
            `INSERT INTO lists (id, owner_id, name, color, sort_order, created_at, updated_at)
             VALUES ($1, $2, 'Forged', 'cyan', 0, $3, $3)`,
            [`forged-${randomUUID()}`, ownerA, now],
          ),
        "42501",
      );

      // Same tag name is allowed for a different owner
      await client.query(
        `INSERT INTO tags (id, owner_id, name, color, created_at, updated_at)
         VALUES ($1, $2, 'urgent', 'green', $3, $3)`,
        [tagB, ownerB, now],
      );
      await client.query(
        `INSERT INTO tasks (id, owner_id, title, status, priority, created_at, updated_at, version)
         VALUES ($1, $2, 'Task B', 'TODO', 'MEDIUM', $3, $3, 1)`,
        [taskB, ownerB, now],
      );

      // Cross-owner composite FKs on task_tags rejected (23503)
      await expectSqlStateInSavepoint(
        client,
        "cross_owner_task_tag_task_fk",
        () =>
          client.query(
            `INSERT INTO task_tags (owner_id, task_id, tag_id, created_at) VALUES ($1, $2, $3, $4)`,
            [ownerB, taskA, tagB, now],
          ),
        "23503",
      );
      await expectSqlStateInSavepoint(
        client,
        "cross_owner_task_tag_tag_fk",
        () =>
          client.query(
            `INSERT INTO task_tags (owner_id, task_id, tag_id, created_at) VALUES ($1, $2, $3, $4)`,
            [ownerB, taskB, tagA, now],
          ),
        "23503",
      );
      await client.query("RELEASE SAVEPOINT wp4c_owner_b");
    } finally {
      await client.query("ROLLBACK").catch(() => undefined);
      client.release();
    }

    // Service-layer two-owner isolation + atomic list deletion clearing tasks.projectId
    await withRolledBackSavepointProxy(migratorClient!.pool, async (proxyPool) => {
      const env = parseEnv({
        NODE_ENV: "test",
        STORAGE_MODE: "postgres",
        DATABASE_URL: "postgresql://app_runtime:placeholder@127.0.0.1:6543/postgres",
      });
      const runtime = createPostgresServicesRuntime({
        env,
        clock: { nowIso: () => "2026-12-20T00:00:00.000Z" },
        postgresClient: { ...migratorClient!, pool: proxyPool },
      });

      const ownerA = asOwnerId("wp4c-svc-a");
      const ownerB = asOwnerId("wp4c-svc-b");
      const ctxA = makeCtx(ownerA, "wp4c-svc-req-a");
      const ctxB = makeCtx(ownerB, "wp4c-svc-req-b");

      const listA = await runtime.listService.create(ctxA, { name: "List A", color: "cyan" });
      const taskA = await runtime.taskService.create(ctxA, {
        title: "Task in List A",
        projectId: asProjectId(listA.id),
      });
      const tagA = await runtime.tagService.create(ctxA, { name: "Focus", color: "coral" });
      await runtime.tagService.attachToTask(ctxA, taskA.id, tagA.id);
      const noteA = await runtime.stickyNoteService.create(ctxA, {
        title: "Sticky A",
        content: "Private note",
        color: "yellow",
      });

      // Owner B cannot see or mutate Owner A's WP-4C records
      expect(await runtime.listService.listAll(ctxB)).toEqual([]);
      await expect(
        runtime.listService.update(ctxB, listA.id, { name: "Hijack" }),
      ).rejects.toThrowError(NotFoundError);
      await expect(runtime.listService.delete(ctxB, listA.id)).rejects.toThrowError(NotFoundError);

      expect(await runtime.tagService.listAll(ctxB)).toEqual([]);
      await expect(
        runtime.tagService.update(ctxB, tagA.id, { name: "Hijack" }),
      ).rejects.toThrowError(NotFoundError);
      await expect(runtime.tagService.delete(ctxB, tagA.id)).rejects.toThrowError(NotFoundError);
      await expect(runtime.tagService.listByTaskId(ctxB, taskA.id)).rejects.toThrowError(
        NotFoundError,
      );
      await expect(runtime.tagService.attachToTask(ctxB, taskA.id, tagA.id)).rejects.toThrowError(
        NotFoundError,
      );

      expect(await runtime.stickyNoteService.listAll(ctxB)).toEqual([]);
      await expect(
        runtime.stickyNoteService.update(ctxB, noteA.id, { title: "Hijack" }),
      ).rejects.toThrowError(NotFoundError);
      await expect(runtime.stickyNoteService.delete(ctxB, noteA.id)).rejects.toThrowError(
        NotFoundError,
      );

      // Atomic list deletion clears tasks.projectId while preserving the task
      await runtime.listService.delete(ctxA, listA.id);
      expect(await runtime.listService.listAll(ctxA)).toEqual([]);
      const preservedTask = await runtime.taskService.getById(ctxA, taskA.id);
      expect(preservedTask.projectId).toBeNull();
      expect(preservedTask.title).toBe("Task in List A");
    });
  });
});
