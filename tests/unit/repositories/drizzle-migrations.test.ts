import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { POSTGRES_15_COMPOSITE_FK_UPGRADES } from "@/repositories/drizzle/schema";

const WORKSPACE_ROOT = path.resolve(__dirname, "../../..");
const DRIZZLE_DIR = path.join(WORKSPACE_ROOT, "drizzle");
const META_DIR = path.join(DRIZZLE_DIR, "meta");

interface JournalEntry {
  idx: number;
  version: string;
  when: number;
  tag: string;
  breakpoints: boolean;
}

interface JournalFile {
  version: string;
  dialect: string;
  entries: JournalEntry[];
}

function readMigrationSql(tag: string): string {
  return fs.readFileSync(path.join(DRIZZLE_DIR, `${tag}.sql`), "utf8");
}

describe("WP-2D Drizzle migration artifacts & SQL contract", () => {
  it("maintains an ordered, deterministic PostgreSQL Drizzle journal matching SQL files", () => {
    const journalPath = path.join(META_DIR, "_journal.json");
    expect(fs.existsSync(journalPath)).toBe(true);

    const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as JournalFile;
    expect(journal.dialect).toBe("postgresql");
    expect(journal.entries).toHaveLength(3);

    expect(journal.entries.map((e) => ({ idx: e.idx, tag: e.tag }))).toEqual([
      { idx: 0, tag: "0000_p0_core_schema" },
      { idx: 1, tag: "0001_pg15_composite_fk_and_rls" },
      { idx: 2, tag: "0002_wp4c_lists_tags_sticky_notes" },
    ]);

    for (const entry of journal.entries) {
      expect(entry.breakpoints).toBe(true);
      const sqlPath = path.join(DRIZZLE_DIR, `${entry.tag}.sql`);
      expect(fs.existsSync(sqlPath)).toBe(true);
      const statements = readMigrationSql(entry.tag)
        .split("--> statement-breakpoint")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      expect(statements.length).toBeGreaterThan(0);
    }

    expect(fs.existsSync(path.join(META_DIR, "0000_snapshot.json"))).toBe(true);
  });

  it("0000_p0_core_schema.sql defines exactly the 6 approved P0 tables and 7 enums without P1 or deferred tables", () => {
    const sql = readMigrationSql("0000_p0_core_schema");

    const createdEnums = [...sql.matchAll(/CREATE TYPE "public"\."([^"]+)" AS ENUM/g)].map(
      (m) => m[1],
    );
    expect(createdEnums.sort()).toEqual([
      "agent_run_status",
      "message_role",
      "pending_action_status",
      "pending_action_type",
      "task_priority",
      "task_status",
      "tool_execution_status",
    ]);

    const createdTables = [...sql.matchAll(/CREATE TABLE "([^"]+)"/g)].map((m) => m[1]);
    expect(createdTables.sort()).toEqual([
      "agent_runs",
      "conversations",
      "messages",
      "pending_actions",
      "tasks",
      "tool_executions",
    ]);

    // Explicitly verify deferred/unapproved P1 tables are NOT present
    for (const forbidden of [
      "idempotency_records",
      "projects",
      "categories",
      "tags",
      "reminders",
      "recurrence_rules",
      "goals",
      "habits",
      "memories",
    ]) {
      expect(sql).not.toContain(`"${forbidden}"`);
    }

    // Key constraints & indexes expected from WP-2C
    expect(sql).toContain('UNIQUE("owner_id","id")');
    expect(sql).toContain('CONSTRAINT "tasks_non_self_parent_chk"');
    expect(sql).toContain('CONSTRAINT "tasks_completed_at_consistency_chk"');
    expect(sql).toContain('CREATE UNIQUE INDEX "messages_client_req_idempotency_uq"');
    expect(sql).toContain('CREATE INDEX "tasks_active_created_idx"');
    expect(sql).toContain('CREATE INDEX "tasks_due_asc_idx"');
    expect(sql).toContain('CREATE INDEX "tasks_due_desc_idx"');
    expect(sql).toContain('CREATE INDEX "tasks_scheduled_start_idx"');
    expect(sql).toContain('CREATE INDEX "tasks_parent_task_idx"');
    expect(sql).toContain('CREATE INDEX "pending_actions_owner_status_expires_idx"');
    expect(sql).toContain('CREATE INDEX "agent_runs_owner_conv_started_idx"');
    expect(sql).toContain('CREATE INDEX "tool_executions_owner_run_step_idx"');
  });

  it("0000 snapshot aligns 6 tables, nullable tasks.project_id, NOT NULL agent_runs.conversation_id CASCADE, and audit-safe pending_actions", () => {
    const snapshot = JSON.parse(
      fs.readFileSync(path.join(META_DIR, "0000_snapshot.json"), "utf8"),
    ) as {
      tables: Record<
        string,
        {
          columns: Record<string, { notNull: boolean }>;
          foreignKeys: Record<string, { onDelete?: string; columnsFrom: string[] }>;
        }
      >;
      enums: Record<string, unknown>;
    };

    expect(Object.keys(snapshot.tables).sort()).toEqual([
      "public.agent_runs",
      "public.conversations",
      "public.messages",
      "public.pending_actions",
      "public.tasks",
      "public.tool_executions",
    ]);
    expect(Object.keys(snapshot.enums)).toHaveLength(7);

    const tasksTable = snapshot.tables["public.tasks"];
    const agentRunsTable = snapshot.tables["public.agent_runs"];
    const pendingActionsTable = snapshot.tables["public.pending_actions"];

    expect(tasksTable?.columns.project_id?.notNull).toBe(false);
    expect(agentRunsTable?.columns.conversation_id?.notNull).toBe(true);
    expect(agentRunsTable?.foreignKeys.agent_runs_conversation_same_owner_fk?.onDelete).toBe(
      "cascade",
    );

    // pending_actions.resource_id has no FK pointing to tasks so audit survives TASK_PURGE
    const pendingFkColumns = Object.values(pendingActionsTable?.foreignKeys ?? {}).flatMap(
      (fk) => fk.columnsFrom,
    );
    expect(pendingFkColumns).not.toContain("resource_id");
  });

  it("0001_pg15_composite_fk_and_rls.sql enforces PG 15+, column-specific ON DELETE SET NULL, NOBYPASSRLS, and FORCE RLS", () => {
    const sql = readMigrationSql("0001_pg15_composite_fk_and_rls");

    // PostgreSQL 15+ gate
    expect(sql).toContain("current_setting('server_version_num')::integer");
    expect(sql).toContain("v_num < 150000");

    // Column-specific ON DELETE SET NULL matching POSTGRES_15_COMPOSITE_FK_UPGRADES
    expect(POSTGRES_15_COMPOSITE_FK_UPGRADES).toHaveLength(2);
    expect(sql).toContain('ON DELETE SET NULL ("parent_task_id")');
    expect(sql).toContain('ON DELETE SET NULL ("conversation_id")');

    // agent_runs.conversation_id remains NOT NULL ON DELETE CASCADE (must NOT be altered to SET NULL)
    expect(sql).not.toContain('"agent_runs_conversation_same_owner_fk"');

    // Role separation & P0-table-scoped privilege hardening (must NOT alter unrelated public schema objects)
    expect(sql).toContain('CREATE ROLE "app_runtime"');
    expect(sql).toContain("NOBYPASSRLS");
    expect(sql).not.toContain('REVOKE ALL ON SCHEMA "public"');
    expect(sql).not.toContain('REVOKE ALL ON ALL TABLES IN SCHEMA "public"');
    expect(sql).not.toContain('REVOKE ALL ON ALL SEQUENCES IN SCHEMA "public"');
    expect(sql).not.toContain('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA "public"');
    expect(sql).toContain("rolname = 'anon'");
    expect(sql).toContain("rolname = 'authenticated'");
    expect(sql).toContain('REVOKE ALL ON TABLE "public".%I FROM "anon"');
    expect(sql).toContain('REVOKE ALL ON TABLE "public".%I FROM "authenticated"');
    // No embedded passwords or credentials
    expect(sql.toUpperCase()).not.toContain("WITH PASSWORD");
    expect(sql.toUpperCase()).not.toContain("ENCRYPTED PASSWORD");

    // All 6 P0 tables get P0-scoped PUBLIC revocation, ENABLE + FORCE RLS, and fail-closed owner isolation policy
    for (const table of [
      "tasks",
      "conversations",
      "messages",
      "pending_actions",
      "agent_runs",
      "tool_executions",
    ]) {
      expect(sql).toContain(`REVOKE ALL ON TABLE "public"."${table}" FROM PUBLIC;`);
      expect(sql).toContain(`ALTER TABLE "public"."${table}" ENABLE ROW LEVEL SECURITY;`);
      expect(sql).toContain(`ALTER TABLE "public"."${table}" FORCE ROW LEVEL SECURITY;`);
      expect(sql).toContain(`CREATE POLICY "${table}_owner_isolation" ON "public"."${table}"`);
      expect(sql).toContain(
        `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."${table}" TO "app_runtime";`,
      );
    }

    // Fail-closed GUC check rejects NULL and empty string
    expect(sql).toContain("nullif(btrim(current_setting('app.current_owner_id', true)), '')");
  });
});
