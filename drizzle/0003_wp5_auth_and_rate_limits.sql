-- Phase 5 (WP-5A / WP-5C): Authentication users, opaque sessions, and distributed rate limit windows.
-- Forward-only migration compatible with PostgreSQL 15+.
-- Strictly preserves least-privilege access: NO grants to anon, authenticated, or PUBLIC.

CREATE TABLE IF NOT EXISTS "auth_users" (
  "id" text PRIMARY KEY NOT NULL,
  "email" text NOT NULL,
  "display_name" text NOT NULL,
  "password_hash" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "auth_users_id_chk" CHECK ("id" ~ '^[A-Za-z0-9._:-]{1,128}$'),
  CONSTRAINT "auth_users_email_chk" CHECK (char_length(btrim("email")) BETWEEN 3 AND 254),
  CONSTRAINT "auth_users_display_name_chk" CHECK (char_length(btrim("display_name")) BETWEEN 1 AND 80),
  CONSTRAINT "auth_users_password_hash_chk" CHECK (char_length("password_hash") >= 32)
);

CREATE UNIQUE INDEX IF NOT EXISTS "auth_users_email_lower_uq"
  ON "auth_users" (lower(btrim("email")));

CREATE TABLE IF NOT EXISTS "auth_sessions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" text NOT NULL,
  "token_hash" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "expires_at" timestamptz NOT NULL,
  "revoked_at" timestamptz,
  CONSTRAINT "auth_sessions_user_fk" FOREIGN KEY ("user_id") REFERENCES "auth_users" ("id") ON DELETE CASCADE,
  CONSTRAINT "auth_sessions_token_hash_chk" CHECK (char_length("token_hash") = 64),
  CONSTRAINT "auth_sessions_expiry_order_chk" CHECK ("expires_at" > "created_at")
);

CREATE UNIQUE INDEX IF NOT EXISTS "auth_sessions_token_hash_uq"
  ON "auth_sessions" ("token_hash");

CREATE INDEX IF NOT EXISTS "auth_sessions_user_active_idx"
  ON "auth_sessions" ("user_id", "expires_at")
  WHERE "revoked_at" IS NULL;

CREATE TABLE IF NOT EXISTS "rate_limit_windows" (
  "bucket_key" text PRIMARY KEY NOT NULL,
  "request_count" integer NOT NULL DEFAULT 1,
  "reset_at" timestamptz NOT NULL,
  CONSTRAINT "rate_limit_windows_count_chk" CHECK ("request_count" >= 1)
);

CREATE INDEX IF NOT EXISTS "rate_limit_windows_reset_at_idx"
  ON "rate_limit_windows" ("reset_at");

-- Ensure app_runtime has least-privilege DML access without exposing tables to public/anon/authenticated roles.
REVOKE ALL ON TABLE "auth_users" FROM PUBLIC;
REVOKE ALL ON TABLE "auth_sessions" FROM PUBLIC;
REVOKE ALL ON TABLE "rate_limit_windows" FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE "auth_users" TO "app_runtime";
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "auth_sessions" TO "app_runtime";
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "rate_limit_windows" TO "app_runtime";
  END IF;
END $$;
