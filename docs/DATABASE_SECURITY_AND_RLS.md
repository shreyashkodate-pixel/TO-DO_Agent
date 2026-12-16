# Database Security & Row-Level Security Specification (`WP-2A` / `WP-2G` Verified)
## TO-DO — Role Separation, `FORCE RLS`, Pool Safety & Trusted-Runtime Threat Model

**Project:** TO-DO *(temporary project name; official application name pending Product Owner decision)*  
**Work Package:** Phase 2 — `WP-2A` (`OD-023`/`OD-024` Approved Option A) & `WP-2G` Verified  
**Date:** `2026-12-17`

---

## 1. Security Objectives

1. Enforce tenant isolation at **both** the application repository layer (`WHERE owner_id = ...`) and the PostgreSQL engine layer (`FORCE ROW LEVEL SECURITY`).
2. Prevent silent RLS bypass by separating schema-migration privileges (`app_migrator`) from runtime query privileges (`app_runtime` with `NOBYPASSRLS`).
3. Ensure PgBouncer transaction pooling cannot bleed owner identity across requests.
4. Fail closed whenever `app.current_owner_id` is unset, empty, invalid, or mismatched inside a transaction.
5. Document the exact **trusted-runtime threat model** and custom-GUC limitations honestly.

---

## 2. Database Role Architecture (`OD-023` Approved)

| Role | Connection Variable | Attributes & Privileges | Prohibited Uses |
|---|---|---|---|
| **`app_migrator`** *(target separate login role; shared Supabase currently connects as `postgres` for DDL migrations)* | `DATABASE_DIRECT_URL` / `DATABASE_DIRECT_URL_TEST` | Schema owner / DDL privileges for Drizzle Kit migrations only | **Never** used by Next.js API routes, services, or runtime pool |
| **`app_runtime`** | `DATABASE_URL` / `DATABASE_URL_TEST` + `SET LOCAL ROLE "app_runtime"` on every transaction | `NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`; `USAGE` on `public` (`CREATE` revoked); `SELECT, INSERT, UPDATE, DELETE` on the 6 P0 tables only | **Never** runs DDL (`CREATE`/`ALTER`/`DROP`), **never** holds `BYPASSRLS` |
| **`anon`, `authenticated`, `PUBLIC`** | Supabase PostgREST client roles | `REVOKE ALL ON TABLE "public".<p0_table> FROM PUBLIC, anon, authenticated` | **Zero** direct P0 table access until Phase 5 Auth (`OD-030`) |

---

## 3. Row-Level Security Policies (`FORCE ROW LEVEL SECURITY`)

Applied uniformly to all 6 P0 tables (`tasks`, `conversations`, `messages`, `pending_actions`, `agent_runs`, `tool_executions`):

```sql
ALTER TABLE <table_name> ENABLE ROW LEVEL SECURITY;
ALTER TABLE <table_name> FORCE ROW LEVEL SECURITY;

CREATE POLICY <table_name>_owner_isolation ON <table_name>
  FOR ALL
  TO app_runtime
  USING (owner_id = NULLIF(current_setting('app.current_owner_id', true), ''))
  WITH CHECK (owner_id = NULLIF(current_setting('app.current_owner_id', true), ''));
```

### Why This Fails Closed
- `current_setting('app.current_owner_id', true)` returns `NULL` if unset (missing `missing_ok = true` throws; with `true` it returns `NULL` or `''`).
- `NULLIF(..., '')` normalizes empty strings to `NULL`.
- In SQL three-valued logic, `owner_id = NULL` evaluates to `UNKNOWN` (falsy):
  - `SELECT` / `UPDATE` / `DELETE` (`USING`) matches **0 rows**.
  - `INSERT` / `UPDATE` (`WITH CHECK`) rejects with PostgreSQL `42501 insufficient_privilege`.

---

## 4. PgBouncer Pooling Safety & `DrizzleUnitOfWork` Context Binding

1. **Transaction-Local GUC Only (`is_local = true`):**
   - `DrizzleUnitOfWork` sets owner context strictly via `SELECT set_config('app.current_owner_id', $1, true)` inside an explicit `BEGIN ... COMMIT` transaction.
   - Session-level `SET` (`is_local = false`) is **strictly forbidden** because Supabase PgBouncer transaction pooling reuses backend connections across HTTP requests.
2. **Lazy-Bind-Once & Cross-Owner Rejection:**
   - First repository operation in a root transaction binds `root.boundOwnerId = ownerId` and executes `set_config(..., true)`.
   - Any subsequent operation inside the same root or nested `SAVEPOINT` transaction passing `otherOwnerId !== root.boundOwnerId` throws `ForbiddenError` before executing SQL.
   - Non-transactional reads execute inside an implicit `BEGIN → set_config(..., true) → query → COMMIT` block.
   - Nested `SAVEPOINT` rollback restores `root.boundOwnerId = priorBoundOwnerId` to match PostgreSQL rolling back transaction-local `set_config`.
3. **Composite Ownership Foreign Keys (`OD-022`):**
   - `tasks.parent_task_id`, `messages.conversation_id`, `pending_actions.conversation_id`, `agent_runs.conversation_id`, and `tool_executions.run_id` all use composite FKs `(owner_id, <ref_id>)` so cross-owner references are structurally impossible in PostgreSQL.

---

## 5. Security Limitations & Trusted-Runtime Threat Model (`WP-2G`)

> **Mandatory Honesty Rule:** Custom GUC-based RLS (`app.current_owner_id`) operates under a **trusted-application-runtime threat model**.

### What Custom-GUC RLS Defends Against
1. **Application Query Defects:** Missing `WHERE owner_id = $1`, faulty joins, or unguarded helper queries cannot leak or mutate another owner's rows.
2. **Connection-Pool Bleed:** Transaction-local `set_config` resets on `COMMIT`/`ROLLBACK`, and unset GUCs fail closed.
3. **Direct Client / PostgREST Exposure:** `anon` and `authenticated` have `REVOKE ALL`, and `DATABASE_URL` never leaves the server.
4. **Silent `BYPASSRLS` Escalation:** `app_runtime` is verified `rolbypassrls = false` + `FORCE ROW LEVEL SECURITY`.

### What Custom-GUC RLS Does NOT Defend Against
1. **Arbitrary SQL Injection or Server RCE:** Because `app_runtime` is allowed to invoke `set_config('app.current_owner_id', ..., true)`, an attacker with arbitrary SQL execution or RCE inside the Node.js server process could call `set_config` for a victim `owner_id`. Mitigation rests on Drizzle parameterized queries (zero string-interpolated SQL), strict `.strictObject()` Zod schemas, and server runtime hardening.
2. **Cryptographic End-User JWT Verification at DB Layer:** PostgreSQL does not independently verify a user auth token while Phase 5 Authentication (`OD-030`) is deferred (`FailClosedIdentityResolver` supplies trusted synthetic identities in dev/test and fails closed elsewhere). When Phase 5 introduces real auth, RLS can incorporate verified JWT claims (`auth.uid()::text`) or remain server-enforced after verified session extraction.

---

## 6. Secret & Trace Hygiene

- **Zero `.env*` Inspection:** Neither agents nor tests inspect, print, or expose `.env*` files or raw DB URLs.
- **Safe Error & Log Mapping:** `pg` error details (including connection/constraint metadata) are mapped to safe `AppError` codes via `toSafeErrorPayload`; `/api/ready` reports only boolean/status readiness without URLs or credentials.
- **Pre-Write Trace Redaction (`OD-024`):** `agent_runs` and `tool_executions` persist only redacted argument/result summaries, `errorCode`, `durationMs`, and token `usageSummary`—never raw secrets, auth headers, or unredacted sensitive payloads.
