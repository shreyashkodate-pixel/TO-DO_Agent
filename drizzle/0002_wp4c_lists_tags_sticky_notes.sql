-- WP-4C Custom Migration: Persistent Lists, Tags, Task-Tags, Sticky Notes, Project Index & FORCE RLS
-- PostgreSQL 15+ / 17 compatible. Preserves existing tasks.project_id TEXT compatibility (no breaking FK).

CREATE TABLE IF NOT EXISTS "lists" (
  "id" text NOT NULL,
  "owner_id" text NOT NULL,
  "name" text NOT NULL,
  "color" text NOT NULL DEFAULT 'cyan',
  "sort_order" integer NOT NULL DEFAULT 0,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "lists_pk" PRIMARY KEY ("owner_id", "id"),
  CONSTRAINT "lists_owner_id_chk" CHECK ("owner_id" ~ '^[A-Za-z0-9._:-]{1,128}$'),
  CONSTRAINT "lists_id_chk" CHECK (char_length(btrim("id")) BETWEEN 1 AND 128),
  CONSTRAINT "lists_name_chk" CHECK (char_length(btrim("name")) BETWEEN 1 AND 80),
  CONSTRAINT "lists_color_chk" CHECK ("color" IN ('coral', 'cyan', 'yellow', 'peach', 'lavender', 'green')),
  CONSTRAINT "lists_sort_order_chk" CHECK ("sort_order" >= 0)
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "lists_owner_sort_idx"
  ON "lists" ("owner_id", "sort_order" ASC, "created_at" ASC, "id" ASC);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "tags" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY NOT NULL,
  "owner_id" text NOT NULL,
  "name" text NOT NULL,
  "color" text NOT NULL DEFAULT 'cyan',
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "tags_owner_id_id_uq" UNIQUE ("owner_id", "id"),
  CONSTRAINT "tags_owner_id_chk" CHECK ("owner_id" ~ '^[A-Za-z0-9._:-]{1,128}$'),
  CONSTRAINT "tags_name_chk" CHECK (char_length(btrim("name")) BETWEEN 1 AND 60),
  CONSTRAINT "tags_color_chk" CHECK ("color" IN ('coral', 'cyan', 'yellow', 'peach', 'lavender', 'green'))
);--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "tags_owner_name_lower_uq"
  ON "tags" ("owner_id", lower(btrim("name")));--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "task_tags" (
  "owner_id" text NOT NULL,
  "task_id" uuid NOT NULL,
  "tag_id" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "task_tags_pk" PRIMARY KEY ("owner_id", "task_id", "tag_id"),
  CONSTRAINT "task_tags_owner_id_chk" CHECK ("owner_id" ~ '^[A-Za-z0-9._:-]{1,128}$'),
  CONSTRAINT "task_tags_task_same_owner_fk"
    FOREIGN KEY ("owner_id", "task_id")
    REFERENCES "public"."tasks" ("owner_id", "id")
    ON DELETE CASCADE
    ON UPDATE NO ACTION,
  CONSTRAINT "task_tags_tag_same_owner_fk"
    FOREIGN KEY ("owner_id", "tag_id")
    REFERENCES "public"."tags" ("owner_id", "id")
    ON DELETE CASCADE
    ON UPDATE NO ACTION
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "task_tags_owner_tag_idx"
  ON "task_tags" ("owner_id", "tag_id", "task_id");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "sticky_notes" (
  "id" uuid DEFAULT gen_random_uuid() PRIMARY KEY NOT NULL,
  "owner_id" text NOT NULL,
  "title" text NOT NULL,
  "content" text NOT NULL DEFAULT '',
  "color" text NOT NULL DEFAULT 'yellow',
  "sort_order" integer NOT NULL DEFAULT 0,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "sticky_notes_owner_id_id_uq" UNIQUE ("owner_id", "id"),
  CONSTRAINT "sticky_notes_owner_id_chk" CHECK ("owner_id" ~ '^[A-Za-z0-9._:-]{1,128}$'),
  CONSTRAINT "sticky_notes_title_chk" CHECK (char_length(btrim("title")) BETWEEN 1 AND 120),
  CONSTRAINT "sticky_notes_content_chk" CHECK (char_length("content") <= 5000),
  CONSTRAINT "sticky_notes_color_chk" CHECK ("color" IN ('coral', 'cyan', 'yellow', 'peach', 'lavender', 'green')),
  CONSTRAINT "sticky_notes_sort_order_chk" CHECK ("sort_order" >= 0)
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "sticky_notes_owner_sort_idx"
  ON "sticky_notes" ("owner_id", "sort_order" ASC, "created_at" ASC, "id" ASC);--> statement-breakpoint

-- Approved partial index for server-side project/list filtering on active tasks
CREATE INDEX IF NOT EXISTS "tasks_owner_active_project_idx"
  ON "tasks" ("owner_id", "project_id", "created_at" DESC, "id" ASC)
  WHERE "deleted_at" IS NULL AND "project_id" IS NOT NULL;--> statement-breakpoint

-- Explicit privilege hardening (zero PUBLIC / anon / authenticated access; DML-only for app_runtime)
REVOKE ALL ON TABLE "public"."lists" FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."tags" FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."task_tags" FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."sticky_notes" FROM PUBLIC;--> statement-breakpoint

DO $$
DECLARE
  t text;
  wp4c_tables text[] := ARRAY['lists', 'tags', 'task_tags', 'sticky_notes'];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    FOREACH t IN ARRAY wp4c_tables LOOP
      EXECUTE format('REVOKE ALL ON TABLE "public".%I FROM "anon"', t);
    END LOOP;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    FOREACH t IN ARRAY wp4c_tables LOOP
      EXECUTE format('REVOKE ALL ON TABLE "public".%I FROM "authenticated"', t);
    END LOOP;
  END IF;
END $$;--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."lists" TO "app_runtime";--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."tags" TO "app_runtime";--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."task_tags" TO "app_runtime";--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."sticky_notes" TO "app_runtime";--> statement-breakpoint

-- Enable + FORCE Row-Level Security (fail-closed owner isolation on all 4 new tables)
ALTER TABLE "public"."lists" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."lists" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "lists_owner_isolation" ON "public"."lists";--> statement-breakpoint
CREATE POLICY "lists_owner_isolation" ON "public"."lists"
  FOR ALL TO "app_runtime"
  USING (
    nullif(btrim(current_setting('app.current_owner_id', true)), '') IS NOT NULL
    AND "owner_id" = nullif(btrim(current_setting('app.current_owner_id', true)), '')
  )
  WITH CHECK (
    nullif(btrim(current_setting('app.current_owner_id', true)), '') IS NOT NULL
    AND "owner_id" = nullif(btrim(current_setting('app.current_owner_id', true)), '')
  );--> statement-breakpoint

ALTER TABLE "public"."tags" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."tags" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "tags_owner_isolation" ON "public"."tags";--> statement-breakpoint
CREATE POLICY "tags_owner_isolation" ON "public"."tags"
  FOR ALL TO "app_runtime"
  USING (
    nullif(btrim(current_setting('app.current_owner_id', true)), '') IS NOT NULL
    AND "owner_id" = nullif(btrim(current_setting('app.current_owner_id', true)), '')
  )
  WITH CHECK (
    nullif(btrim(current_setting('app.current_owner_id', true)), '') IS NOT NULL
    AND "owner_id" = nullif(btrim(current_setting('app.current_owner_id', true)), '')
  );--> statement-breakpoint

ALTER TABLE "public"."task_tags" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."task_tags" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "task_tags_owner_isolation" ON "public"."task_tags";--> statement-breakpoint
CREATE POLICY "task_tags_owner_isolation" ON "public"."task_tags"
  FOR ALL TO "app_runtime"
  USING (
    nullif(btrim(current_setting('app.current_owner_id', true)), '') IS NOT NULL
    AND "owner_id" = nullif(btrim(current_setting('app.current_owner_id', true)), '')
  )
  WITH CHECK (
    nullif(btrim(current_setting('app.current_owner_id', true)), '') IS NOT NULL
    AND "owner_id" = nullif(btrim(current_setting('app.current_owner_id', true)), '')
  );--> statement-breakpoint

ALTER TABLE "public"."sticky_notes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."sticky_notes" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "sticky_notes_owner_isolation" ON "public"."sticky_notes";--> statement-breakpoint
CREATE POLICY "sticky_notes_owner_isolation" ON "public"."sticky_notes"
  FOR ALL TO "app_runtime"
  USING (
    nullif(btrim(current_setting('app.current_owner_id', true)), '') IS NOT NULL
    AND "owner_id" = nullif(btrim(current_setting('app.current_owner_id', true)), '')
  )
  WITH CHECK (
    nullif(btrim(current_setting('app.current_owner_id', true)), '') IS NOT NULL
    AND "owner_id" = nullif(btrim(current_setting('app.current_owner_id', true)), '')
  );
