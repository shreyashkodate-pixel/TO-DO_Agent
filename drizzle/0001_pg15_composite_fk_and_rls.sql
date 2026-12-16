-- WP-2D Custom Migration: PostgreSQL 15+ Version Gate, Column-Specific Composite FKs, Roles, Grants, and Fail-Closed RLS
-- NOTE: In binding WP-2A (docs/DATABASE_SCHEMA.md) & WP-2C (src/repositories/drizzle/schema.ts),
-- the two nullable composite FKs using ON DELETE SET NULL ("col") are:
--   1. tasks.parent_task_id -> tasks(owner_id, id)
--   2. pending_actions.conversation_id -> conversations(owner_id, id)
-- agent_runs.conversation_id remains NOT NULL with ON DELETE CASCADE per approved WP-2A/WP-2C schema.

DO $$
DECLARE
  v_num integer := current_setting('server_version_num')::integer;
BEGIN
  IF v_num < 150000 THEN
    RAISE EXCEPTION 'PostgreSQL 15+ is required for column-specific ON DELETE SET NULL composite foreign keys (found server_version_num=%)', v_num;
  END IF;
END $$;--> statement-breakpoint

-- 1. PostgreSQL 15+ column-specific ON DELETE SET NULL upgrades (preserves NOT NULL owner_id)
ALTER TABLE "tasks" DROP CONSTRAINT IF EXISTS "tasks_parent_same_owner_fk",
  ADD CONSTRAINT "tasks_parent_same_owner_fk"
    FOREIGN KEY ("owner_id", "parent_task_id")
    REFERENCES "public"."tasks" ("owner_id", "id")
    ON DELETE SET NULL ("parent_task_id")
    ON UPDATE NO ACTION;--> statement-breakpoint

ALTER TABLE "pending_actions" DROP CONSTRAINT IF EXISTS "pending_actions_conversation_same_owner_fk",
  ADD CONSTRAINT "pending_actions_conversation_same_owner_fk"
    FOREIGN KEY ("owner_id", "conversation_id")
    REFERENCES "public"."conversations" ("owner_id", "id")
    ON DELETE SET NULL ("conversation_id")
    ON UPDATE NO ACTION;--> statement-breakpoint

-- 2. Least-privilege runtime role separation (NOBYPASSRLS enforced; credentials never embedded in SQL)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    CREATE ROLE "app_runtime" NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  ELSE
    ALTER ROLE "app_runtime" WITH NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  IF CURRENT_USER <> 'app_runtime' THEN
    EXECUTE format('GRANT "app_runtime" TO %I', CURRENT_USER);
  END IF;
END $$;--> statement-breakpoint

-- 3. Explicit P0-table privilege hardening (zero schema-wide revocations on unrelated public objects)
REVOKE ALL ON TABLE "public"."tasks" FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."conversations" FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."messages" FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."pending_actions" FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."agent_runs" FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."tool_executions" FROM PUBLIC;--> statement-breakpoint

DO $$
DECLARE
  t text;
  p0_tables text[] := ARRAY[
    'tasks',
    'conversations',
    'messages',
    'pending_actions',
    'agent_runs',
    'tool_executions'
  ];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    FOREACH t IN ARRAY p0_tables LOOP
      EXECUTE format('REVOKE ALL ON TABLE "public".%I FROM "anon"', t);
    END LOOP;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    FOREACH t IN ARRAY p0_tables LOOP
      EXECUTE format('REVOKE ALL ON TABLE "public".%I FROM "authenticated"', t);
    END LOOP;
  END IF;
END $$;--> statement-breakpoint

GRANT USAGE ON SCHEMA "public" TO "app_runtime";--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."tasks" TO "app_runtime";--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."conversations" TO "app_runtime";--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."messages" TO "app_runtime";--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."pending_actions" TO "app_runtime";--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."agent_runs" TO "app_runtime";--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."tool_executions" TO "app_runtime";--> statement-breakpoint

-- 4. Enable + FORCE Row-Level Security (fail-closed owner isolation on all 6 P0 tables)
ALTER TABLE "public"."tasks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."tasks" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "tasks_owner_isolation" ON "public"."tasks";--> statement-breakpoint
CREATE POLICY "tasks_owner_isolation" ON "public"."tasks"
  FOR ALL TO "app_runtime"
  USING (
    nullif(btrim(current_setting('app.current_owner_id', true)), '') IS NOT NULL
    AND "owner_id" = nullif(btrim(current_setting('app.current_owner_id', true)), '')
  )
  WITH CHECK (
    nullif(btrim(current_setting('app.current_owner_id', true)), '') IS NOT NULL
    AND "owner_id" = nullif(btrim(current_setting('app.current_owner_id', true)), '')
  );--> statement-breakpoint

ALTER TABLE "public"."conversations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."conversations" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "conversations_owner_isolation" ON "public"."conversations";--> statement-breakpoint
CREATE POLICY "conversations_owner_isolation" ON "public"."conversations"
  FOR ALL TO "app_runtime"
  USING (
    nullif(btrim(current_setting('app.current_owner_id', true)), '') IS NOT NULL
    AND "owner_id" = nullif(btrim(current_setting('app.current_owner_id', true)), '')
  )
  WITH CHECK (
    nullif(btrim(current_setting('app.current_owner_id', true)), '') IS NOT NULL
    AND "owner_id" = nullif(btrim(current_setting('app.current_owner_id', true)), '')
  );--> statement-breakpoint

ALTER TABLE "public"."messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."messages" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "messages_owner_isolation" ON "public"."messages";--> statement-breakpoint
CREATE POLICY "messages_owner_isolation" ON "public"."messages"
  FOR ALL TO "app_runtime"
  USING (
    nullif(btrim(current_setting('app.current_owner_id', true)), '') IS NOT NULL
    AND "owner_id" = nullif(btrim(current_setting('app.current_owner_id', true)), '')
  )
  WITH CHECK (
    nullif(btrim(current_setting('app.current_owner_id', true)), '') IS NOT NULL
    AND "owner_id" = nullif(btrim(current_setting('app.current_owner_id', true)), '')
  );--> statement-breakpoint

ALTER TABLE "public"."pending_actions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."pending_actions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "pending_actions_owner_isolation" ON "public"."pending_actions";--> statement-breakpoint
CREATE POLICY "pending_actions_owner_isolation" ON "public"."pending_actions"
  FOR ALL TO "app_runtime"
  USING (
    nullif(btrim(current_setting('app.current_owner_id', true)), '') IS NOT NULL
    AND "owner_id" = nullif(btrim(current_setting('app.current_owner_id', true)), '')
  )
  WITH CHECK (
    nullif(btrim(current_setting('app.current_owner_id', true)), '') IS NOT NULL
    AND "owner_id" = nullif(btrim(current_setting('app.current_owner_id', true)), '')
  );--> statement-breakpoint

ALTER TABLE "public"."agent_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."agent_runs" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "agent_runs_owner_isolation" ON "public"."agent_runs";--> statement-breakpoint
CREATE POLICY "agent_runs_owner_isolation" ON "public"."agent_runs"
  FOR ALL TO "app_runtime"
  USING (
    nullif(btrim(current_setting('app.current_owner_id', true)), '') IS NOT NULL
    AND "owner_id" = nullif(btrim(current_setting('app.current_owner_id', true)), '')
  )
  WITH CHECK (
    nullif(btrim(current_setting('app.current_owner_id', true)), '') IS NOT NULL
    AND "owner_id" = nullif(btrim(current_setting('app.current_owner_id', true)), '')
  );--> statement-breakpoint

ALTER TABLE "public"."tool_executions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."tool_executions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "tool_executions_owner_isolation" ON "public"."tool_executions";--> statement-breakpoint
CREATE POLICY "tool_executions_owner_isolation" ON "public"."tool_executions"
  FOR ALL TO "app_runtime"
  USING (
    nullif(btrim(current_setting('app.current_owner_id', true)), '') IS NOT NULL
    AND "owner_id" = nullif(btrim(current_setting('app.current_owner_id', true)), '')
  )
  WITH CHECK (
    nullif(btrim(current_setting('app.current_owner_id', true)), '') IS NOT NULL
    AND "owner_id" = nullif(btrim(current_setting('app.current_owner_id', true)), '')
  );
