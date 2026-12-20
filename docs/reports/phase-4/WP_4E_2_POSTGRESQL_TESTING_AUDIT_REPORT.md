# WP-4E.2 — PostgreSQL Testing: Read-Only Audit Report

**Work Package:** `WP-4E.2` (Read-Only Audit)  
**Date:** 2026-12-20  
**Git Baseline:** `main` at `bbdc65bd45fc3016f577c4f46817990e2c477a42` (`feat(wp-4e.1): implement security foundations`)  
**Audit Mode:** Strictly read-only (zero application, test, migration, schema, env, or git changes; zero `.env*` files read or inspected)  
**Overall Verdict:** **`PASS WITH BLOCKERS — READY FOR WP-4E.2 IMPLEMENTATION PLAN`**

---

## 1. Executive Summary

Investigation of `F-4E-02` and `F-4E-03` confirms **5 root-cause blockers** preventing the full 8-file PostgreSQL integration suite from running in CI and covering the 4 `WP-4C` tables (`lists`, `tags`, `task_tags`, `sticky_notes`):

1. **CI runs only 1 of 8 Postgres tests (`F-4E2-01`, High):** `.github/workflows/ci.yml:163` passes the single filename `tests/integration/postgres/multi-connection-races.test.ts` instead of running the full `vitest.db.config.ts` discovery glob (`tests/integration/postgres/**/*.test.ts`).
2. **Stale migration/schema assertions & missing `0002` journal entry (`F-4E2-02`, High):** `drizzle/meta/_journal.json` lists only `0000` and `0001` (not `0002_wp4c_lists_tags_sticky_notes.sql`), CI applies SQL via `psql -f` (not populating `"drizzle"."__drizzle_migrations"`), and `migrations-and-schema.test.ts` asserts `historyResult.rows.length === 2`, **6 tables**, and `rlsRes.rows.length === 6`.
3. **Hardcoded `rolcanlogin: false` in `rls-and-tenant-isolation.test.ts` (`F-4E2-03`, High):** Line `172` asserts `app_runtime.rolcanlogin === false`, which directly fails in CI because `ci.yml:125` runs `ALTER ROLE "app_runtime" LOGIN`.
4. **7 of 8 Postgres tests force `certs/prod-ca-2021.crt` SSL (`F-4E2-04`, High):** Every file except `multi-connection-races.test.ts` falls back to `certs/prod-ca-2021.crt` when present on disk instead of honoring loopback `sslmode=disable` in the CI `postgres:17-alpine` container.
5. **Zero RLS, grant, composite-FK, ownership, or multi-connection race tests for WP-4C tables (`F-4E2-05`, High):** `lists`, `tags`, `task_tags`, and `sticky_notes` are completely absent from `migrations-and-schema.test.ts`, `rls-and-tenant-isolation.test.ts`, and `multi-connection-races.test.ts`.

Additional **Medium/Low** findings include `docker-compose.test.yml:1` leading `.#` YAML typo (`F-4E2-06`, Medium), `multi-connection-races.test.ts` omitting `pg_namespace` filter (`F-4E2-07`, Low), and `multi-connection-races.test.ts` cleanup missing WP-4C tables once tested (`F-4E2-08`, Low).

---

## 2. Current PostgreSQL Test Inventory (8 Files, 3,447 Lines)

| File | Lines | Purpose | Runs in CI? | Key Blockers / Gaps |
| --- | ---: | --- | :---: | --- |
| `tests/integration/postgres/multi-connection-races.test.ts` | 330 | `app_runtime` login checks, `FORCE RLS`, pool GUC bleed, concurrent `expectedVersion`, `PendingAction`, `clientRequestId` races | **YES** | Only checks `P0_TABLES` (6); no WP-4C cleanup/races; omits `nspname = 'public'` filter on `pg_class` query (lines 183–195). |
| `tests/integration/postgres/migrations-and-schema.test.ts` | 422 | Drizzle migrations, schema/enum/FK/CHECK/index/RLS/role introspection, column-specific `ON DELETE SET NULL`, RLS smoke | **NO** | Calls `migrate()` against `psql`-migrated DB; asserts 2 journal entries, 6 tables, 6 RLS rows; defaults to `certs/prod-ca-2021.crt`. |
| `tests/integration/postgres/rls-and-tenant-isolation.test.ts` | 744 | Role/grant/RLS catalog checks, GUC reset on COMMIT/ROLLBACK, direct SQL & service two-owner isolation | **NO** | Asserts `rolcanlogin: false` (fails in CI); only checks 6 `P0_TABLES`; defaults to `certs/prod-ca-2021.crt`. |
| `tests/integration/postgres/concurrency-and-integrity.test.ts` | 377 | Hierarchy, purge preconditions, constraint checks (single-connection savepoint proxy) | **NO** | Defaults to `certs/prod-ca-2021.crt`; P0 only. |
| `tests/integration/postgres/phase1-regression-pg.test.ts` | 536 | Phase 1 HTTP/SSE/trace regression on PG (savepoint proxy) | **NO** | Defaults to `certs/prod-ca-2021.crt`; P0 only. |
| `tests/integration/postgres/query-plans-and-latency.test.ts` | 474 | `EXPLAIN (ANALYZE, BUFFERS)` query plans & index checks | **NO** | Defaults to `certs/prod-ca-2021.crt`; missing `tasks_owner_active_project_idx`. |
| `tests/integration/postgres/repositories-contract-parity.test.ts` | 222 | Drizzle repository contract parity (savepoint proxy) | **NO** | Defaults to `certs/prod-ca-2021.crt`; P0 only. |
| `tests/integration/postgres/unit-of-work-and-services.test.ts` | 342 | `DrizzleUnitOfWork`, nested savepoints, service integration, `/api/ready` | **NO** | Defaults to `certs/prod-ca-2021.crt`; P0 only. |

---

## 3. CI Test Execution Analysis

- **Vitest config ([vitest.db.config.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/vitest.db.config.ts)):** Already configured cleanly with `include: ["tests/integration/postgres/**/*.test.ts"]`, `testTimeout: 60_000`, `hookTimeout: 60_000`, loading `.env.test.local`/`.env.test` only if present.
- **CI workflow ([ci.yml](file:///Users/apple/Documents/Projects/TO-DO_Agent/.github/workflows/ci.yml)):**
  - Provisions `postgres:17-alpine` (`karya_test`, `TZ: UTC`, `127.0.0.1:5432`).
  - Applies `drizzle/0000`, `0001`, and `0002` in order via `psql -v ON_ERROR_STOP=1 -f ...`.
  - Creates `app_migrator` (`LOGIN`, `NOBYPASSRLS`) and alters `app_runtime` to `LOGIN` (`NOINHERIT`, `NOBYPASSRLS`) with masked ephemeral passwords.
  - Verifies `FORCE_RLS_COUNT === 10`.
  - Exports `DATABASE_DIRECT_URL_TEST` and `DATABASE_URL_TEST` with `?sslmode=disable`.
  - **Line 163** explicitly restricts execution to `multi-connection-races.test.ts`, skipping the other 7 files.
- **Local Docker Compose ([docker-compose.test.yml](file:///Users/apple/Documents/Projects/TO-DO_Agent/docker-compose.test.yml)):** Line `1` begins with `.#` instead of `#` (invalid YAML comment marker — `F-4E2-06`, **Medium**).

---

## 4. Migration and Schema Test Findings (`F-4E2-02`, High)

| Item | Current Reality (Baseline `bbdc65b`) | `migrations-and-schema.test.ts` Assertion |
| --- | --- | --- |
| Migration files in `drizzle/` | **3** (`0000`, `0001`, `0002`) | Expects `historyResult.rows` length **`2`** (line 113) |
| `drizzle/meta/_journal.json` | **2 entries** (`0000`, `0001` only — **`0002` missing**) | Calls `migrate()` expecting journal parity |
| CI migration method | `psql -f` (does **not** populate `__drizzle_migrations`) | Calls `migrate()` directly, which would collide on already-applied tables |
| Public tables | **10** (6 P0 + `lists`, `tags`, `task_tags`, `sticky_notes`) | Expects **`P0_TABLES` (6)** (line 123) |
| `ENABLE + FORCE RLS` count | **10** | Expects **`6`** (line 216) |
| WP-4C index `tasks_owner_active_project_idx` | Present (`0002:80-82`) | Not asserted |
| WP-4C composite FKs on `task_tags` | Present (`0002`) | Not asserted |

---

## 5. RLS Coverage Assessment (`F-4E2-03`, `F-4E2-05`, High)

| Table | In Migration SQL (`ENABLE`+`FORCE`+Policy) | `migrations-and-schema.test.ts` | `rls-and-tenant-isolation.test.ts` | `multi-connection-races.test.ts` |
| --- | :---: | :---: | :---: | :---: |
| `tasks`, `conversations`, `messages`, `pending_actions`, `agent_runs`, `tool_executions` | Yes (6/6) | Yes | Yes (but `rolcanlogin: false` breaks CI) | Yes (catalog only) |
| `lists` | Yes (`0002:112-124`) | **NO** | **NO** | **NO** |
| `tags` | Yes (`0002:126-138`) | **NO** | **NO** | **NO** |
| `task_tags` | Yes (`0002:140-152`) | **NO** | **NO** | **NO** |
| `sticky_notes` | Yes (`0002:154-166`) | **NO** | **NO** | **NO** |

- `rls-and-tenant-isolation.test.ts:172` asserts `app_runtime.rolcanlogin === false`, which matches Supabase Dev (`NOLOGIN` template role) but fails in CI (`LOGIN` role for true connection-level separation). Fix by asserting `rolsuper/rolbypassrls/rolcreatedb/rolcreaterole/rolinherit === false` and allowing `rolcanlogin` to match the environment (or explicitly checking `current_user === 'app_runtime'` when connecting via `DATABASE_URL_TEST`).

---

## 6. Ownership and Isolation Test Gaps (`F-4E2-05`, High)

Missing automated PostgreSQL tests for `WP-4C` tables under `app_runtime`:
- Missing/empty/whitespace `app.current_owner_id` failing closed (`0` rows on `SELECT`, `42501` on `INSERT`) on `lists`, `tags`, `task_tags`, `sticky_notes`.
- Owner B `SELECT`/`UPDATE`/`DELETE`/`INSERT` forging Owner A rows across all 4 tables.
- Grants verification: `app_runtime` has DML only (`SELECT, INSERT, UPDATE, DELETE` × `10` tables = `40` grants); `PUBLIC`, `anon`, `authenticated` have `0` grants.
- Service/repository two-owner isolation for `ListService`, `TagService`, `StickyNoteService`, and `TaskService.countSummary` / tag-filtered queries.

---

## 7. Composite FK Test Gaps (`F-4E2-05`, High)

Missing PostgreSQL constraint assertions for `0002`:
- `task_tags` composite same-owner FK to `tasks(owner_id, id)` (`ON DELETE CASCADE`) — rejecting cross-owner `(ownerB, taskA, tagB)`.
- `task_tags` composite same-owner FK to `tags(owner_id, id)` (`ON DELETE CASCADE`) — rejecting cross-owner `(ownerB, taskB, tagA)`.
- `tags` case-insensitive unique index per owner (same name allowed across different owners, rejected `23505` for same owner).
- `tasks.project_id` cleared to `NULL` atomically on list deletion (preserving tasks).

---

## 8. Multi-Connection Race Test Gaps (`F-4E2-05`, `F-4E2-07`, `F-4E2-08`)

Missing real separate-connection race tests in `multi-connection-races.test.ts`:
- `FORCE RLS` check extended to all **10** tables with `JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public'` (`F-4E2-07`, Low).
- Concurrent atomic `deleteAndClearTasks` vs. concurrent task update assigning that `projectId`.
- Concurrent case-insensitive duplicate tag creation (one succeeds, one returns `ConflictError`).
- Concurrent `attachTag` / `detachTag` idempotency on the same task/tag.
- `afterAll` cleanup extended to delete `task_tags`, `tags`, `lists`, `sticky_notes` scoped by `ownerA`/`ownerB` (`F-4E2-08`, Low).

---

## 9. Recommended Implementation Plan (For PO Review — Do Not Execute Yet)

1. **Shared Test SSL Helper:** Add a small helper under `tests/shared/` (or inside each PG test) that respects `sslmode=disable` / loopback hosts (`ssl: false`) while preserving `certs/prod-ca-2021.crt` for remote TLS (`F-4E2-04`).
2. **Fix `migrations-and-schema.test.ts`:**
   - Do **not** alter `drizzle/0000`–`0002` SQL; verify schema/migrations idempotently against CI's `psql`-migrated DB (check tables, indexes, constraints, enums, composite FKs across all **10** tables, `tasks_owner_active_project_idx`, and `task_tags` FKs). Handle `__drizzle_migrations` check cleanly when migrations were applied via `psql` vs `drizzle-orm` migrator (PO decision: whether to register `0002` in `drizzle/meta/_journal.json` or keep `psql -f` in CI — note registering `0002` in `_journal.json` does **not** alter schema SQL, only Drizzle's metadata journal).
3. **Extend `rls-and-tenant-isolation.test.ts`:**
   - Fix `rolcanlogin` assertion so CI `app_runtime LOGIN` passes without weakening any `NOBYPASSRLS`/`NOINHERIT`/`NOSUPERUSER` assertions.
   - Extend catalog, grant (`10 * 4 = 40`), policy, empty-GUC, direct-SQL cross-owner, composite-FK, and service-layer isolation checks to `lists`, `tags`, `task_tags`, `sticky_notes`.
4. **Extend `multi-connection-races.test.ts`:**
   - Assert `FORCE RLS` on all **10** tables with `nspname = 'public'`.
   - Add WP-4C multi-connection race tests (duplicate tag race, concurrent attach/detach, list-delete vs task-assign) + owner-scoped cleanup for all 4 tables.
5. **Fix `docker-compose.test.yml:1`** typo (`.#` → `#`).
6. **Enable Full Suite in CI (`.github/workflows/ci.yml`):**
   - Run all 8 Postgres integration test files via `npx vitest run --config vitest.db.config.ts` (keep `KARYA_ALLOW_ISOLATED_PG_COMMIT=true` and `KARYA_REQUIRE_ISOLATED_PG_TESTS=true`).

---

## 10. File-Level Change Plan

- `tests/shared/pg-test-client.ts` *(optional helper — SSL-mode-aware loopback vs TLS)*
- `tests/integration/postgres/migrations-and-schema.test.ts`
- `tests/integration/postgres/rls-and-tenant-isolation.test.ts`
- `tests/integration/postgres/multi-connection-races.test.ts`
- `tests/integration/postgres/concurrency-and-integrity.test.ts` *(SSL helper only)*
- `tests/integration/postgres/phase1-regression-pg.test.ts` *(SSL helper only)*
- `tests/integration/postgres/query-plans-and-latency.test.ts` *(SSL helper + optional `tasks_owner_active_project_idx`)*
- `tests/integration/postgres/repositories-contract-parity.test.ts` *(SSL helper only)*
- `tests/integration/postgres/unit-of-work-and-services.test.ts` *(SSL helper only)*
- `docker-compose.test.yml` *(fix line 1 `.#` typo)*
- `.github/workflows/ci.yml` *(run full `vitest.db.config.ts` suite)*
- `package.json` *(`format:check` allowlist if any new test helper file is created)*
- *(Optional, pending PO decision)* `drizzle/meta/_journal.json` *(register `0002_wp4c_lists_tags_sticky_notes` metadata entry — zero SQL change)*

---

## 11. Test and CI Acceptance Criteria

1. All **8/8** PostgreSQL integration test files execute and pass in CI against `postgres:17-alpine` with `app_migrator`/`app_runtime` separation (`0` skipped).
2. All **10/10** tables (`tasks`, `conversations`, `messages`, `pending_actions`, `agent_runs`, `tool_executions`, `lists`, `tags`, `task_tags`, `sticky_notes`) are explicitly verified for `ENABLE + FORCE RLS`, fail-closed policies, exact DML-only grants (`40` total), zero `PUBLIC`/`anon`/`authenticated` grants, and cross-owner isolation.
3. Composite same-owner FKs and case-insensitive tag uniqueness are verified on `0002` tables.
4. Multi-connection race tests cover WP-4C concurrency alongside existing P0 races, with clean owner-scoped teardown.
5. `docker-compose.test.yml` parses cleanly as valid YAML.
6. Zero schema/SQL/application logic changes, zero new dependencies, zero weakenings of RLS or security checks, and `TZ=UTC npm run check` stays green.

---

## 12. Risks and Dependencies

- **Risk — `drizzle/meta/_journal.json` vs `psql -f`:** If CI continues using `psql -f` without populating `"drizzle"."__drizzle_migrations"`, `migrations-and-schema.test.ts` must not invoke `migrate()` on an already-`psql`-migrated DB. Recommend deciding whether CI should either (a) verify schema state without calling `migrate()`, or (b) run `drizzle-orm` `migrate()` on a clean schema (requiring `0002` in `_journal.json`).
- **Risk — Shared Dev DB Protection:** All committed multi-connection tests must retain loopback host + `KARYA_ALLOW_ISOLATED_PG_COMMIT=true` guards so they can never mutate the shared Supabase Dev DB.
- **Risk — Existing Savepoint-Proxy Tests in CI:** `phase1-regression-pg.test.ts`, `query-plans-and-latency.test.ts`, `repositories-contract-parity.test.ts`, `unit-of-work-and-services.test.ts`, and `concurrency-and-integrity.test.ts` were written for rolled-back Supabase Dev; verify in CI that each cleanly runs under `app_migrator`/`app_runtime` on fresh `postgres:17-alpine` with `0` leftover rows.
- **Dependencies:** Zero new npm dependencies; uses existing `postgres:17-alpine` CI container.

---

*End of WP-4E.2 Read-Only Audit. Zero application/test/migration files modified. Waiting for Product Owner review and explicit implementation approval.*
