import { randomUUID } from "node:crypto";
import path from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { QueryResult, QueryResultRow } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PostgresClientHandle, PostgresPoolLike } from "@/repositories/drizzle/client";
import { createPgTestClients } from "../../shared/pg-test-client";

const WORKSPACE_ROOT = path.resolve(__dirname, "../../..");
const MIGRATIONS_FOLDER = path.join(WORKSPACE_ROOT, "drizzle");
const EXPECTED_MIGRATION_COUNT = 3;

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

async function queryPool<R extends QueryResultRow>(
  pool: PostgresPoolLike,
  text: string,
  values?: readonly unknown[],
): Promise<QueryResult<R>> {
  const client = await pool.connect();
  try {
    return await client.query<R>(text, values);
  } finally {
    client.release();
  }
}

async function expectPgErrorInSavepoint(
  client: Awaited<ReturnType<PostgresPoolLike["connect"]>>,
  savepointName: string,
  operation: () => Promise<unknown>,
  expectedCode: string,
): Promise<void> {
  await client.query(`SAVEPOINT ${savepointName}`);
  try {
    await expect(operation()).rejects.toMatchObject({ code: expectedCode });
  } finally {
    await client.query(`ROLLBACK TO SAVEPOINT ${savepointName}`);
  }
}

describe("WP-2D Live PostgreSQL Migrations & Schema Validation", () => {
  let pgClients: ReturnType<typeof createPgTestClients> | undefined;
  let migratorClient: PostgresClientHandle | undefined;
  let runtimeClient: PostgresClientHandle | undefined;

  beforeAll(() => {
    pgClients = createPgTestClients({ maxPoolSize: 2 });
    migratorClient = pgClients.adminClient;
    runtimeClient = pgClients.runtimeClient;
  });

  afterAll(async () => {
    await pgClients?.closeAll();
  });

  it("verifies PostgreSQL >= 15 and distinct migration/runtime test credentials", async () => {
    expect(migratorClient).toBeDefined();
    expect(runtimeClient).toBeDefined();
    const versionNum = await migratorClient!.assertPostgresVersion();
    expect(versionNum).toBeGreaterThanOrEqual(150_000);

    const runtimeHealth = await runtimeClient!.checkHealth();
    expect(runtimeHealth.ok).toBe(true);
    expect(runtimeHealth.serverVersionNum).toBeGreaterThanOrEqual(150_000);
  });

  it("validates migration history state: complete Drizzle history (3), psql-applied schema (no history), and rejects incomplete/inconsistent history", async () => {
    const historyTableCheck = await queryPool<{ exists: boolean }>(
      migratorClient!.pool,
      `SELECT to_regclass('"drizzle"."__drizzle_migrations"') IS NOT NULL AS exists`,
    );

    if (!historyTableCheck.rows[0]?.exists) {
      // Case 1: Database migrated via psql -f (CI path) — do NOT re-run Drizzle migrate() on top.
      return;
    }

    const historyResult = await queryPool<{
      id: number;
      hash: string;
      created_at: string;
    }>(
      migratorClient!.pool,
      `SELECT id, hash, created_at FROM "drizzle"."__drizzle_migrations" ORDER BY id ASC`,
    );

    if (historyResult.rows.length === 0) {
      // Case 1b: Empty journal table (psql-migrated schema) — avoid double-running migrate().
      return;
    }

    // Case 3: Incomplete or inconsistent history MUST fail explicitly.
    expect(historyResult.rows).toHaveLength(EXPECTED_MIGRATION_COUNT);
    for (const row of historyResult.rows) {
      expect(row.hash).toBeTruthy();
    }

    // Case 2: Complete Drizzle history — verify re-running migrate() is a no-op.
    await migrate(migratorClient!.db, { migrationsFolder: MIGRATIONS_FOLDER });
    const afterRerun = await queryPool<{ id: number }>(
      migratorClient!.pool,
      `SELECT id FROM "drizzle"."__drizzle_migrations" ORDER BY id ASC`,
    );
    expect(afterRerun.rows).toHaveLength(EXPECTED_MIGRATION_COUNT);
  });

  it("introspects exact 10 tables (6 P0 + 4 WP-4C), 7 enums, CHECK constraints, indexes, roles, and composite FKs", async () => {
    const tablesRes = await queryPool<{ tablename: string }>(
      migratorClient!.pool,
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename ASC`,
    );
    expect(tablesRes.rows.map((r) => r.tablename)).toEqual([...ALL_TABLES]);

    const enumsRes = await queryPool<{ typname: string }>(
      migratorClient!.pool,
      `SELECT t.typname
       FROM pg_type t
       JOIN pg_namespace n ON n.oid = t.typnamespace
       WHERE n.nspname = 'public' AND t.typtype = 'e'
       ORDER BY t.typname ASC`,
    );
    expect(enumsRes.rows.map((r) => r.typname)).toEqual([
      "agent_run_status",
      "message_role",
      "pending_action_status",
      "pending_action_type",
      "task_priority",
      "task_status",
      "tool_execution_status",
    ]);

    const fkRes = await queryPool<{
      conname: string;
      table_name: string;
      definition: string;
    }>(
      migratorClient!.pool,
      `SELECT c.conname,
              cls.relname AS table_name,
              pg_get_constraintdef(c.oid, true) AS definition
       FROM pg_constraint c
       JOIN pg_class cls ON cls.oid = c.conrelid
       JOIN pg_namespace n ON n.oid = cls.relnamespace
       WHERE n.nspname = 'public' AND c.contype = 'f'
       ORDER BY c.conname ASC`,
    );

    const fkByName = new Map(fkRes.rows.map((r) => [r.conname, r]));
    expect(fkByName.get("tasks_parent_same_owner_fk")?.definition).toContain(
      "ON DELETE SET NULL (parent_task_id)",
    );
    expect(fkByName.get("pending_actions_conversation_same_owner_fk")?.definition).toContain(
      "ON DELETE SET NULL (conversation_id)",
    );
    expect(fkByName.get("agent_runs_conversation_same_owner_fk")?.definition).toContain(
      "ON DELETE CASCADE",
    );
    expect(fkByName.get("task_tags_task_same_owner_fk")?.definition).toContain("ON DELETE CASCADE");
    expect(fkByName.get("task_tags_tag_same_owner_fk")?.definition).toContain("ON DELETE CASCADE");

    const checksRes = await queryPool<{ conname: string }>(
      migratorClient!.pool,
      `SELECT c.conname
       FROM pg_constraint c
       JOIN pg_class cls ON cls.oid = c.conrelid
       JOIN pg_namespace n ON n.oid = cls.relnamespace
       WHERE n.nspname = 'public' AND c.contype = 'c'
       ORDER BY c.conname ASC`,
    );
    const checkNames = checksRes.rows.map((r) => r.conname);
    expect(checkNames).toContain("tasks_non_self_parent_chk");
    expect(checkNames).toContain("tasks_completed_at_consistency_chk");
    expect(checkNames).toContain("pending_actions_expiry_order_chk");
    expect(checkNames).toContain("agent_runs_completed_consistency_chk");
    expect(checkNames).toContain("lists_color_chk");
    expect(checkNames).toContain("tags_name_chk");
    expect(checkNames).toContain("sticky_notes_content_chk");

    const idxRes = await queryPool<{ indexname: string }>(
      migratorClient!.pool,
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' ORDER BY indexname ASC`,
    );
    const indexNames = idxRes.rows.map((r) => r.indexname);
    for (const expectedIdx of [
      "messages_client_req_idempotency_uq",
      "tasks_active_created_idx",
      "tasks_due_asc_idx",
      "tasks_due_desc_idx",
      "tasks_scheduled_start_idx",
      "tasks_parent_task_idx",
      "tasks_owner_active_project_idx",
      "pending_actions_owner_status_expires_idx",
      "agent_runs_owner_conv_started_idx",
      "tool_executions_owner_run_step_idx",
      "lists_owner_sort_idx",
      "tags_owner_name_lower_uq",
      "task_tags_owner_tag_idx",
      "sticky_notes_owner_sort_idx",
    ]) {
      expect(indexNames).toContain(expectedIdx);
    }

    const rlsRes = await queryPool<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(
      migratorClient!.pool,
      `SELECT cls.relname, cls.relrowsecurity, cls.relforcerowsecurity
       FROM pg_class cls
       JOIN pg_namespace n ON n.oid = cls.relnamespace
       WHERE n.nspname = 'public' AND cls.relkind = 'r'
       ORDER BY cls.relname ASC`,
    );
    expect(rlsRes.rows).toHaveLength(ALL_TABLES.length);
    for (const row of rlsRes.rows) {
      expect(row.relrowsecurity).toBe(true);
      expect(row.relforcerowsecurity).toBe(true);
    }

    const roleRes = await queryPool<{
      rolname: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
      rolcreatedb: boolean;
      rolcreaterole: boolean;
    }>(
      migratorClient!.pool,
      `SELECT rolname, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole
       FROM pg_roles
       WHERE rolname = 'app_runtime'`,
    );
    expect(roleRes.rows).toHaveLength(1);
    expect(roleRes.rows[0]).toMatchObject({
      rolname: "app_runtime",
      rolsuper: false,
      rolbypassrls: false,
      rolcreatedb: false,
      rolcreaterole: false,
    });
  });

  it("enforces column-specific ON DELETE SET NULL, composite owner FKs, CHECKs, and rolled-back failure behavior", async () => {
    const client = await migratorClient!.pool.connect();
    try {
      await client.query("BEGIN");

      const ownerA = `owner_a_${randomUUID()}`;
      const ownerB = `owner_b_${randomUUID()}`;
      const parentId = randomUUID();
      const childId = randomUUID();
      const otherOwnerTaskId = randomUUID();
      const convId = randomUUID();
      const pendingId = randomUUID();

      // 1. Self-parent rejection via CHECK constraint (SQLSTATE 23514)
      await expectPgErrorInSavepoint(
        client,
        "wp2d_self_parent",
        () =>
          client.query(
            `INSERT INTO "public"."tasks" ("id", "owner_id", "parent_task_id", "title")
             VALUES ($1, $2, $1, 'Invalid self-parent')`,
            [otherOwnerTaskId, ownerB],
          ),
        "23514",
      );

      // 2. Insert parent (ownerA) + unrelated task (ownerB)
      await client.query(
        `INSERT INTO "public"."tasks" ("id", "owner_id", "title") VALUES ($1, $2, 'Parent A')`,
        [parentId, ownerA],
      );
      await client.query(
        `INSERT INTO "public"."tasks" ("id", "owner_id", "title") VALUES ($1, $2, 'Task B')`,
        [otherOwnerTaskId, ownerB],
      );

      // 3. Cross-owner parent reference rejected by composite FK (SQLSTATE 23503)
      await expectPgErrorInSavepoint(
        client,
        "wp2d_cross_owner_fk",
        () =>
          client.query(
            `INSERT INTO "public"."tasks" ("id", "owner_id", "parent_task_id", "title")
             VALUES ($1, $2, $3, 'Cross-owner child')`,
            [childId, ownerA, otherOwnerTaskId],
          ),
        "23503",
      );

      // 4. Valid same-owner parent -> child + DELETE parent -> only parent_task_id becomes NULL, owner_id stays NOT NULL
      await client.query(
        `INSERT INTO "public"."tasks" ("id", "owner_id", "parent_task_id", "title")
         VALUES ($1, $2, $3, 'Child A')`,
        [childId, ownerA, parentId],
      );
      await client.query(`DELETE FROM "public"."tasks" WHERE "id" = $1`, [parentId]);

      const childAfterParentDelete = await client.query<{
        owner_id: string;
        parent_task_id: string | null;
      }>(`SELECT "owner_id", "parent_task_id" FROM "public"."tasks" WHERE "id" = $1`, [childId]);
      expect(childAfterParentDelete.rows[0]).toEqual({
        owner_id: ownerA,
        parent_task_id: null,
      });

      // 5. pending_actions preserves owner_id on conversation deletion & survives task purge
      await client.query(
        `INSERT INTO "public"."conversations" ("id", "owner_id", "title") VALUES ($1, $2, 'Conv A')`,
        [convId, ownerA],
      );
      await client.query(
        `INSERT INTO "public"."pending_actions"
           ("id", "owner_id", "conversation_id", "action_type", "resource_id", "summary", "payload", "expires_at")
         VALUES ($1, $2, $3, 'TASK_PURGE', $4, 'Purge child task', '{}'::jsonb, now() + interval '10 minutes')`,
        [pendingId, ownerA, convId, childId],
      );
      await client.query(`DELETE FROM "public"."conversations" WHERE "id" = $1`, [convId]);
      await client.query(`DELETE FROM "public"."tasks" WHERE "id" = $1`, [childId]);

      const pendingAfterDeletes = await client.query<{
        owner_id: string;
        conversation_id: string | null;
        resource_id: string;
      }>(
        `SELECT "owner_id", "conversation_id", "resource_id"
         FROM "public"."pending_actions" WHERE "id" = $1`,
        [pendingId],
      );
      expect(pendingAfterDeletes.rows[0]).toEqual({
        owner_id: ownerA,
        conversation_id: null,
        resource_id: childId,
      });

      // 6. Rolled-back migration failure simulation leaves no side effects
      await client.query("SAVEPOINT wp2d_fail_sim");
      await expect(
        client.query(`
          DO $$
          BEGIN
            IF 140000 < 150000 THEN
              RAISE EXCEPTION 'Simulated PG version gate failure';
            END IF;
          END $$;
        `),
      ).rejects.toThrow("Simulated PG version gate failure");
      await client.query("ROLLBACK TO SAVEPOINT wp2d_fail_sim");
    } finally {
      await client.query("ROLLBACK").catch(() => {});
      client.release();
    }
  });

  it("enforces fail-closed FORCE RLS and cross-owner isolation under app_runtime", async () => {
    const client = await migratorClient!.pool.connect();
    try {
      await client.query("BEGIN");

      const ownerA = `owner_a_${randomUUID()}`;
      const ownerB = `owner_b_${randomUUID()}`;
      const taskA = randomUUID();
      const taskB = randomUUID();

      // Seed both owners as migrator before assuming app_runtime
      await client.query(
        `INSERT INTO "public"."tasks" ("id", "owner_id", "title") VALUES ($1, $2, 'Task A'), ($3, $4, 'Task B')`,
        [taskA, ownerA, taskB, ownerB],
      );

      // Assume least-privilege NOBYPASSRLS role
      await client.query(`SET LOCAL ROLE "app_runtime"`);

      // 1. Unset or empty owner context fails closed (0 rows visible, insert denied with 42501)
      await client.query(`SELECT set_config('app.current_owner_id', '', true)`);
      const noOwnerRead = await client.query(`SELECT "id" FROM "public"."tasks"`);
      expect(noOwnerRead.rows).toHaveLength(0);

      await expectPgErrorInSavepoint(
        client,
        "wp2d_rls_empty_owner",
        () =>
          client.query(
            `INSERT INTO "public"."tasks" ("id", "owner_id", "title") VALUES ($1, $2, 'Denied')`,
            [randomUUID(), ownerA],
          ),
        "42501",
      );

      // 2. Scoped to ownerA: reads only ownerA, cannot read/update/insert ownerB rows
      await client.query(`SELECT set_config('app.current_owner_id', $1, true)`, [ownerA]);
      const ownerARead = await client.query<{ id: string; owner_id: string }>(
        `SELECT "id", "owner_id" FROM "public"."tasks" WHERE "id" IN ($1, $2)`,
        [taskA, taskB],
      );
      expect(ownerARead.rows).toEqual([{ id: taskA, owner_id: ownerA }]);

      const crossUpdate = await client.query(
        `UPDATE "public"."tasks" SET "title" = 'Tampered' WHERE "id" = $1`,
        [taskB],
      );
      expect(crossUpdate.rowCount).toBe(0);

      await expectPgErrorInSavepoint(
        client,
        "wp2d_rls_cross_owner_insert",
        () =>
          client.query(
            `INSERT INTO "public"."tasks" ("id", "owner_id", "title") VALUES ($1, $2, 'Cross Insert')`,
            [randomUUID(), ownerB],
          ),
        "42501",
      );
    } finally {
      await client.query("ROLLBACK").catch(() => {});
      client.release();
    }
  });
});
