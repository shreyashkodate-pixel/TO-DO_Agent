# Database Migration & Recovery Strategy (`WP-2A`)
## TO-DO — Drizzle Kit Forward-Only Migrations & Four-Environment Governance

**Project:** TO-DO *(temporary project name; official application name pending Product Owner decision)*  
**Work Package:** Phase 2 — `WP-2A` (Pending PO Approval of `OD-022`–`OD-024`)  
**Tooling:** Drizzle Kit (`drizzle.config.ts`) + PostgreSQL `>= 15`  
**Date:** `2026-12-16`

---

## 1. Four Isolated Supabase Environments

Per [DATABASE_DESIGN.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/DATABASE_DESIGN.md) §2 and Phase 2 governance, migrations operate strictly across four isolated Supabase projects:

1. **Development:** Dedicated Supabase development project (`DATABASE_DIRECT_URL` for `app_migrator`, `DATABASE_URL` for `app_runtime`).
2. **Automated Testing:** Dedicated isolated Supabase automated test project (`DATABASE_DIRECT_URL_TEST` for `app_migrator`, `DATABASE_URL_TEST` for `app_runtime`).
3. **Staging / Preview:** Dedicated Supabase staging/preview project.
4. **Production:** Dedicated Supabase production project.

**Strict Safety Prohibitions:**
- Never run automated tests or destructive reset scripts against Development, Staging, or Production.
- Never share credentials or database instances across environments.
- Never run Drizzle Kit migrations using `app_runtime` credentials; never run Next.js app handlers using `app_migrator` credentials.
- Never inspect, print, or expose `.env*` files or connection strings.

---

## 2. Migration Generation & Review Workflow

1. **Schema Source (`src/repositories/drizzle/schema.ts`):**
   - Defines enums, tables, primary keys, unique constraints, and basic indexes in TypeScript.
2. **Drizzle Kit Generation:**
   - Generate SQL migrations into `drizzle/` via `npx drizzle-kit generate`.
   - Commit generated SQL files and Drizzle metadata snapshots (`drizzle/meta/`) only upon explicit PO authorization.
3. **Explicit Custom SQL Migration Augmentation (`WP-2D`):**
   - Add reviewed SQL statements (in an explicit custom/post-generate migration step) for features Drizzle Kit does not fully express natively:
     - **PostgreSQL Version Gate (`>= 15`):**
       ```sql
       DO $$
       BEGIN
         IF current_setting('server_version_num')::int < 150000 THEN
           RAISE EXCEPTION 'PostgreSQL 15+ (server_version_num >= 150000) is required for column-specific ON DELETE SET NULL.';
         END IF;
       END $$;
       ```
     - All `CHECK` constraints (`owner_id` pattern, status/timestamp consistency, JSONB shape checks, length bounds).
     - Composite column-specific FKs: `ON DELETE SET NULL (parent_task_id)` on `tasks` and `ON DELETE SET NULL (conversation_id)` on `pending_actions`.
     - Least-privilege `app_runtime` role provisioning (`NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`) and `REVOKE ALL` from `anon` / `authenticated`.
     - `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY`, and `owner_id` policies on all 6 P0 tables.
4. **Immutability Rule:**
   - Never modify an already-applied migration SQL file in place. Every subsequent change uses a new forward migration.

---

## 3. Automated Validation Gates (`WP-2D` Against `DATABASE_URL_TEST` / `DATABASE_DIRECT_URL_TEST`)

Before `WP-2D` can pass, the isolated test database must verify:
1. **PostgreSQL Version Gate:** `server_version_num >= 150000` passes.
2. **Clean From-Scratch Apply:** Applying `0 -> head` on an empty isolated test schema succeeds with `0` errors.
3. **Idempotent Re-Check / Drizzle Check:** `drizzle-kit check` reports zero schema drift between `schema.ts` and `drizzle/`.
4. **Catalog Introspection Verification:**
   - All 7 enums, 6 tables, and all columns/defaults match [DATABASE_SCHEMA.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/DATABASE_SCHEMA.md).
   - `pg_constraint` confirms all `CHECK`, `UNIQUE`, and composite `FOREIGN KEY` constraints (`confdeltype` / column-level `SET NULL`).
   - `pg_indexes` confirms partial unique index `messages_client_req_idempotency_uq` and all targeted query indexes.
   - `pg_class` confirms `relrowsecurity = true` AND `relforcerowsecurity = true` on all 6 tables.
   - `pg_roles` confirms `app_runtime` has `rolbypassrls = false` and `rolsuper = false`.

---

## 4. Rollback, Recovery & Backup Strategy (`OD-024` Proposed)

1. **Test / Development Rollback Verification:**
   - Maintain a documented compensating down-script (`docs/` / non-prod verification harness) tested exclusively against `DATABASE_DIRECT_URL_TEST` to verify clean schema teardown and re-application (`up -> down -> up`).
2. **Staging & Production Forward-Only Recovery:**
   - Never run destructive `DROP` rollbacks blindly against live staging or production data.
   - Recovery relies on:
     1. Pre-migration automated Supabase snapshot / backup verification.
     2. Forward compensating migrations for safe schema reverts.
     3. Supabase Point-in-Time Recovery (PITR) for production catastrophic recovery (**proposed `OD-024` targets:** Staging daily backup `RPO <= 24h` / `RTO <= 4h`; Production daily backup + PITR `RPO <= 15 minutes` / `RTO <= 1 hour`).
3. **Data Retention Targets (`OD-024` Proposed):**
   - Soft-deleted `tasks` (`deleted_at IS NOT NULL`): `30` days Trash retention eligibility (manual `TASK_PURGE` available sooner).
   - Terminal `pending_actions` (`CONFIRMED`, `CANCELLED`, `EXPIRED`): `90` days retention.
   - `agent_runs` and `tool_executions`: `90` days retention (always redacted pre-write).
   - `conversations` / `messages`: retained until P1 conversation delete or Phase 5 account deletion.
