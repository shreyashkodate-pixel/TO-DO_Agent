# WP-4E.2 — CI Failure Investigation & Remediation Report

**Work Package:** `WP-4E.2` (Read-Only Investigation of GitHub Actions Run `50663970187`)  
**Date:** 2026-12-21  
**Baseline Commit:** `fbe645e21532afefa35aa04a9b00f497eb00c74b` (`test(wp-4e.2): complete PostgreSQL testing and CI reliability`)  
**CI Run:** [`50663970187`](https://github.com/shreyashkodate-pixel/TO-DO_Agent/actions/runs/50663970187)  
**Mode:** Strictly read-only (zero code, test, CI, migration, env, or git changes; zero `.env*` files read or inspected)

---

## 1. Exact Failure Evidence

- **`Backend Foundation Checks` (`156332820356`):** **`success`**
- **`Isolated PostgreSQL 17 Isolation & Race Verification` (`156332820016`):** **`failure`** (`7 failed | 1 passed (8)` files, **`18 failed | 13 passed (31)`** tests)
  - **Root Cause A (`17/18` failures across 7 files):**
    - `error: permission denied to set role "app_runtime"` (`code: '42501'`, `file: 'guc.c'`, `routine: 'call_string_check_hook'`)
    - `AssertionError: expected error: permission denied for table tasks to match object { code: '23514' }`
    - `AssertionError: expected [] to have a length of 40 but got +0` (empty `information_schema.role_table_grants` for `app_runtime`)
    - `error: new row violates row-level security policy for table "tasks"` (`query-plans-and-latency.test.ts`)
  - **Root Cause B (`1/18` failure in `multi-connection-races.test.ts`):**
    - Failing test: `handles concurrent tag attach and detach idempotently across two separate pool connections`
    - Exact failing line: **`tests/integration/postgres/multi-connection-races.test.ts:377:68`**
    - Exact assertion: `expect(detachResults.every((r) => r.status === "fulfilled")).toBe(true)` → `expected false to be true`
    - Note: **`attachResults` PASSED**, and **all 7 other tests in `multi-connection-races.test.ts` PASSED** (including duplicate tag race, list-delete vs. task-update race, and 10-table `FORCE RLS`).

---

## 2. Root Cause A Analysis — CI Privilege Boundary (`17/18` Failures)

### What Actually Happens in `.github/workflows/ci.yml`
1. Lines `108–110`: `PGUSER=postgres` (superuser) runs `drizzle/0000`, `0001`, `0002`. Therefore, **`postgres` owns all 10 tables** and granted DML to `app_runtime`.
2. Lines `119–123`: CI creates `app_migrator` with `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS` and **only** `GRANT USAGE, CREATE ON SCHEMA "public" TO "app_migrator"`.
3. Lines `125–128`: CI alters `app_runtime` to `LOGIN` (`NOINHERIT`, `NOBYPASSRLS`) and runs `REVOKE "app_migrator" FROM "app_runtime"`.
4. `app_migrator` therefore has:
   - **Zero** ownership of the 10 tables (owned by `postgres`).
   - **Zero** DML grants on the 10 tables.
   - **Zero** membership in `app_runtime` (`SET LOCAL ROLE "app_runtime"` fails with `42501`).
   - **Zero** visibility into `app_runtime`'s grants in `information_schema.role_table_grants` (PostgreSQL only exposes grants where the querying role is the grantor, grantee, or a member of the grantee!).

### Why the 7 Tests Failed
The 7 WP-2 savepoint-proxy / catalog tests were originally written against Supabase Dev where `DATABASE_DIRECT_URL_TEST` connected as the **table-owning `postgres` role** (which can inspect grants, seed fixtures, and `SET LOCAL ROLE "app_runtime"`). In CI, `DATABASE_DIRECT_URL_TEST` connects as the **unprivileged `app_migrator` role**, causing every `SET LOCAL ROLE "app_runtime"`, direct seed `INSERT`, and `role_table_grants` query to fail with `42501` or empty rows.

### Security Note
This is a **test-setup / CI role-wiring mismatch**, **NOT** a production RLS bug. In fact, it proved that `app_migrator` cannot impersonate `app_runtime` or bypass table privileges in CI!

---

## 3. Root Cause B Analysis — Concurrent Tag Detach (`1/18` Failures)

### Exact Trace
- **`DrizzleTagRepository.attachToTask`** ([drizzle-organization-repositories.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/repositories/drizzle/drizzle-organization-repositories.ts#L283-L315)):
  - Verifies task and tag exist for `ownerId`.
  - Executes `db.insert(taskTags).values(...).onConflictDoNothing()`.
  - **Already idempotent across concurrent connections!** Both concurrent `attachToTask` calls fulfilled cleanly in CI.
- **`DrizzleTagRepository.detachFromTask`** ([drizzle-organization-repositories.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/repositories/drizzle/drizzle-organization-repositories.ts#L317-L330)):
  - Executes `DELETE FROM task_tags WHERE owner_id = $1 AND task_id = $2 AND tag_id = $3 RETURNING ...`.
  - Returns `deleted.length > 0` (`boolean`).
- **`TagService.detachFromTask`** ([organization-service.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/services/organization-service.ts#L181-L188)):
  - Calls `this.tagRepository.detachFromTask(...)`.
  - If `!removed`, **throws `NotFoundError("Task-tag association was not found.")`**.
- **Failing Test** ([multi-connection-races.test.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/tests/integration/postgres/multi-connection-races.test.ts#L373-L377)):
  - Fires two concurrent `services{A,B}.tagService.detachFromTask(...)` calls across separate connections.
  - PostgreSQL guarantees the first `DELETE` removes the row (`removed === true` → `fulfilled`), and the second `DELETE` sees the row already deleted (`removed === false` → throws `NotFoundError` → `rejected`).
  - Line `377` erroneously asserted `detachResults.every((r) => r.status === "fulfilled") === true`.

### Classification
- **Test expectation mismatch** against existing `TagService.detachFromTask` contract (`404 NotFoundError` when row is absent). **Zero** data corruption, **zero** duplicate rows, **zero** `attachToTask` bug!

---

## 4. Relevant Files and Functions

- `.github/workflows/ci.yml:108-149` — CI migration execution & role creation (`postgres`, `app_migrator`, `app_runtime`).
- `tests/shared/pg-test-client.ts` — Shared migrator/runtime test client builder.
- `tests/integration/postgres/{concurrency-and-integrity,migrations-and-schema,phase1-regression-pg,query-plans-and-latency,repositories-contract-parity,rls-and-tenant-isolation,unit-of-work-and-services}.test.ts` — 7 savepoint-proxy / catalog tests using `migratorClient`.
- `src/repositories/drizzle/drizzle-organization-repositories.ts:283-330` — `DrizzleTagRepository.attachToTask` & `detachFromTask`.
- `src/services/organization-service.ts:172-188` — `TagService.attachToTask` & `detachFromTask`.
- `tests/integration/postgres/multi-connection-races.test.ts:357-382` — Failing `detachResults` assertion at line `377`.

---

## 5. Recommended Fixes and Alternatives

### Root Cause A — Recommended Option (Cleanest, Zero Privilege Weakening)
- **Option A1 (Recommended — Dedicated CI-only `app_migrator` table ownership? No, better: separate `DATABASE_TEST_ADMIN_URL` or minimal CI grant):**
  - Keep `app_migrator` and `app_runtime` **completely separate** and keep `app_runtime` strictly `NOBYPASSRLS`, `NOINHERIT`, DML-only (`40` grants).
  - Add an **optional, loopback-only** `DATABASE_TEST_ADMIN_URL` (pointing to `postgres@127.0.0.1:5432/karya_test` strictly inside the ephemeral CI container, falling back to `migratorClient` on Supabase Dev where `DATABASE_DIRECT_URL_TEST` already owns the tables) in `tests/shared/pg-test-client.ts` for the 7 catalog/savepoint-proxy setup fixtures.
  - **Result:** `app_migrator` stays minimal (zero extra grants!), `app_runtime` stays least-privilege, and `postgres` is used solely for ephemeral CI catalog introspection and rolled-back `SET LOCAL ROLE "app_runtime"` savepoint proxies.
- **Alternative A2:** Grant `app_runtime` membership to `app_migrator` and transfer table ownership to `app_migrator` in CI. *Downside:* gives `app_migrator` broader rights than needed in production-like separation, weakening the very boundary CI just verified.

### Root Cause B — Recommended Option (Smallest Safe Correction)
- **Option B1 (Recommended — Fix test assertion in `multi-connection-races.test.ts:377`):**
  - Assert that **concurrent `attachToTask`** has `2/2` fulfilled and `1` row in `task_tags`.
  - Assert that **concurrent `detachFromTask`** has **`1` fulfilled and `1` rejected with `NotFoundError`**, and **`0` rows** remain in `task_tags` (matching the existing `TagService.detachFromTask` `404` contract and the exact pattern used by `expectedVersion` and `PendingAction` race tests!).
- **Alternative B2:** Change `TagService.detachFromTask` to swallow `!removed` and return silently (idempotent `204`). *Downside:* changes existing REST API contract (`DELETE /api/tasks/[taskId]/tags/[tagId]` returning `404` for missing links) — requires explicit PO approval if desired.

---

## 6. Security and Data-Integrity Impact

- **Option A1:** Preserves strict 3-role separation in CI (`postgres` admin test fixture only on loopback, minimal `app_migrator`, least-privilege `app_runtime`). Zero production or Supabase Dev change.
- **Option B1:** Preserves existing REST `404` semantics for missing tag associations, verifies PostgreSQL's atomic single-winner `DELETE` behavior under true multi-connection concurrency, and leaves `DrizzleTagRepository.attachToTask` (`.onConflictDoNothing()`) untouched.

---

## 7. Focused Regression Tests

- Re-run all **8/8** PostgreSQL integration test files in CI (`npx vitest run --config vitest.db.config.ts`).
- Specifically confirm:
  - `rls-and-tenant-isolation.test.ts`: `app_runtime` `rolcanlogin === true`, `runtimeClient` `current_user === "app_runtime"`, `40` DML grants, `0` `PUBLIC`/`anon`/`authenticated` grants, all **10/10** tables isolated.
  - `multi-connection-races.test.ts`: `attachResults` `2/2` fulfilled (`1` row), `detachResults` `1` fulfilled + `1` `NotFoundError` (`0` rows).
- Re-run `TZ=UTC npm run check`.

---

## 8. Exact Implementation Sequence (Pending PO Approval)

1. Update `tests/shared/pg-test-client.ts` to expose optional loopback-only `adminClient` from `DATABASE_TEST_ADMIN_URL` (defaulting to `migratorClient` when unset).
2. Update `.github/workflows/ci.yml` to export loopback-only `DATABASE_TEST_ADMIN_URL=postgresql://postgres@127.0.0.1:5432/karya_test?sslmode=disable` strictly for the ephemeral CI container step.
3. Point the catalog/savepoint-proxy setup pool in the 7 WP-2 PG test files to `clients.adminClient` (keeping `runtimeClient` strictly on `app_runtime`!).
4. Update `tests/integration/postgres/multi-connection-races.test.ts:377` to assert `1` fulfilled + `1` `NotFoundError` on concurrent `detachFromTask` (matching `TagService` contract).
5. Run `TZ=UTC npm run check`, verify clean diff, and await PO authorization for a follow-up commit + push + CI Run verification.

---

## 9. Acceptance Criteria

1. GitHub Actions CI `Isolated PostgreSQL 17 Isolation & Race Verification` passes **8/8 files, 0 failed, 0 skipped**.
2. `Backend Foundation Checks` continues to pass (`TZ=UTC npm run check`).
3. `app_runtime` remains `NOSUPERUSER`, `NOBYPASSRLS`, `NOCREATEDB`, `NOCREATEROLE`, `NOINHERIT` with exact `40` DML grants.
4. `app_migrator` remains strictly separate from `app_runtime` (zero extra grants added).
5. Zero SQL migration edits, zero `src/` changes (under Options A1 + B1), zero `.env*` inspection, zero production changes.

---

*End of Read-Only Investigation Report. Stopped here and waiting for Product Owner approval of Options A1 & B1 before making any changes.*
