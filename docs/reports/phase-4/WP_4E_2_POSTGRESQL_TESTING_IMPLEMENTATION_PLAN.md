# WP-4E.2 — PostgreSQL Testing & CI Reliability: Implementation Plan

**Work Package:** `WP-4E.2` (Implementation Planning Only — NO CODE CHANGES)  
**Date:** 2026-12-20  
**Git Baseline:** `main` at `bbdc65bd45fc3016f577c4f46817990e2c477a42` (`feat(wp-4e.1): implement security foundations`)  
**Mode:** Strictly read-only planning (zero application, test, migration, schema, CI, or git changes; zero `.env*` files read or inspected)  
**Status:** **`AWAITING PRODUCT OWNER APPROVAL`**

---

## 1. Executive Summary

This plan remediates all **8 findings** (`5` High, `1` Medium, `2` Low) from [WP_4E_2_POSTGRESQL_TESTING_AUDIT_REPORT.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/reports/phase-4/WP_4E_2_POSTGRESQL_TESTING_AUDIT_REPORT.md) so the **entire 8-file PostgreSQL integration test suite** runs reliably and non-skipping in GitHub Actions CI against the isolated `postgres:17-alpine` container, covering all **10 database tables** (6 P0 + 4 `WP-4C`).

Key design commitments:
- **Zero SQL migration changes** (`drizzle/0000`, `0001`, `0002` SQL files remain byte-for-byte untouched).
- **Zero application/repository/service/RLS weakening** (`NOSUPERUSER`, `NOBYPASSRLS`, `NOINHERIT`, DML-only grants, and `FORCE RLS` remain strictly enforced).
- **Zero new npm dependencies** and **zero new Supabase projects**.
- **Complete loopback vs. remote TLS preservation** via a tiny shared test client helper under `tests/shared/`.

---

## 2. Audit Findings and Root Causes

| ID | Severity | Root Cause |
| --- | --- | --- |
| **`F-4E2-01`** | High | `.github/workflows/ci.yml:163` passes the single path `multi-connection-races.test.ts` instead of executing `vitest.db.config.ts`'s full glob (`tests/integration/postgres/**/*.test.ts`). |
| **`F-4E2-02`** | High | `drizzle/meta/_journal.json` only registers `0000` and `0001` (missing `0002_wp4c_lists_tags_sticky_notes`). CI applies SQL via `psql -f` (no `"drizzle"."__drizzle_migrations"` rows). `migrations-and-schema.test.ts` invokes `migrate()` directly and still asserts `2` migrations, `6` tables, and `6` RLS rows. |
| **`F-4E2-03`** | High | `rls-and-tenant-isolation.test.ts:172` asserts `app_runtime.rolcanlogin === false`, which fails in CI because `ci.yml:125` runs `ALTER ROLE "app_runtime" LOGIN` for true connection-level role separation. |
| **`F-4E2-04`** | High | 7 of 8 PG test files fall back to `certs/prod-ca-2021.crt` when present on disk instead of delegating loopback/`sslmode=disable` handling to `src/repositories/drizzle/client.ts:92-116` (`resolveSslOption`). |
| **`F-4E2-05`** | High | `lists`, `tags`, `task_tags`, and `sticky_notes` (`0002`) have zero automated PostgreSQL tests for RLS, grants, composite FKs, ownership isolation, uniqueness, list-delete task preservation, or multi-connection races. |
| **`F-4E2-06`** | Medium | `docker-compose.test.yml:1` starts with `.#` instead of `#` (invalid YAML comment marker). |
| **`F-4E2-07`** | Low | `multi-connection-races.test.ts:183-195` queries `pg_class` without joining `pg_namespace` to filter `n.nspname = 'public'`. |
| **`F-4E2-08`** | Low | `multi-connection-races.test.ts:132-149` cleans up only `pending_actions`, `conversations`, `tasks`; must extend owner-scoped cleanup to `task_tags`, `tags`, `lists`, `sticky_notes`. |

---

## 3. Proposed Remediation for Each Finding

- **`F-4E2-01` (CI Full Suite):** Update `.github/workflows/ci.yml` to run `npx vitest run --config vitest.db.config.ts` (all 8 files) with `KARYA_ALLOW_ISOLATED_PG_COMMIT: "true"` and `KARYA_REQUIRE_ISOLATED_PG_TESTS: "true"`, plus fail if Vitest reports any skipped tests.
- **`F-4E2-02` (Migration & Schema Parity):**
  - Register `0002_wp4c_lists_tags_sticky_notes` in `drizzle/meta/_journal.json` (metadata only — zero SQL change; double-check `tests/unit/repositories/drizzle-migrations.test.ts` stays green).
  - Update `migrations-and-schema.test.ts` to detect whether the database was pre-migrated via `psql -f` (no `__drizzle_migrations` rows) vs. Drizzle `migrate()`:
    - When `drizzle.__drizzle_migrations` is populated: assert all **3** journal entries and idempotent re-run of `migrate()`.
    - When CI pre-applied SQL via `psql -f`: skip re-running `migrate()` on the already-populated schema (avoiding duplicate type/table collision), and run full catalog introspection across all **10 tables**, **7 enums**, **all indexes** (including `tasks_owner_active_project_idx`, `lists_owner_sort_idx`, `tags_owner_name_lower_uq`, `task_tags_owner_tag_idx`, `sticky_notes_owner_sort_idx`), **all CHECKs**, **all composite FKs** (including `task_tags_task_same_owner_fk`, `task_tags_tag_same_owner_fk`), and **10/10 `ENABLE + FORCE RLS`**.
- **`F-4E2-03` (Runtime Role Assertion):** In `rls-and-tenant-isolation.test.ts`, assert the true security invariants on `app_runtime`: `rolsuper === false`, `rolbypassrls === false`, `rolcreatedb === false`, `rolcreaterole === false`, `rolinherit === false`. Do **not** hardcode `rolcanlogin === false`; instead, verify that if connecting via `app_runtime`, `current_user === 'app_runtime'` and `app_migrator` is strictly separate (`rolname !== 'app_runtime'`).
- **`F-4E2-04` (Shared PG Test SSL Helper):** Create `tests/shared/pg-test-client.ts` exporting `createPgTestClients(env)` that:
  - Uses `resolveMigrationDatabaseUrl(env, "test")` and `resolveTestDatabaseConfig(env)`.
  - Checks `sslmode` / loopback hostname (`127.0.0.1`, `localhost`, `::1`): passes `ssl: false` on loopback/`sslmode=disable` (matching `client.ts:106-114`), and preserves `certs/prod-ca-2021.crt` (strict `rejectUnauthorized: true`) for remote TLS hosts.
  - Zero production SSL weakening; removes duplicated CA fallback blocks across 7 test files.
- **`F-4E2-05` (WP-4C Security Coverage):** Extend `migrations-and-schema.test.ts`, `rls-and-tenant-isolation.test.ts`, and `multi-connection-races.test.ts` to cover `lists`, `tags`, `task_tags`, and `sticky_notes` (detailed matrix in §7–§8).
- **`F-4E2-06` (Docker Compose Typo):** Fix line `1` of `docker-compose.test.yml` from `.#` to `#`.
- **`F-4E2-07` (Schema Qualification):** Update `multi-connection-races.test.ts:183-195` to `JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname = ANY($1::text[])` for all **10** tables.
- **`F-4E2-08` (Owner-Scoped Cleanup):** Extend `multi-connection-races.test.ts` `afterAll` cleanup (guarded by loopback check + `app.current_owner_id`) to delete `task_tags`, `tags`, `lists`, `sticky_notes`, `pending_actions`, `conversations`, `tasks` in FK-safe order for `[ownerA, ownerB]`.

---

## 4. Exact Files Expected to Change

### New File
- `tests/shared/pg-test-client.ts` — Shared SSL-aware test client builder (loopback `ssl: false` vs remote `certs/prod-ca-2021.crt`).

### Modified Files
- `drizzle/meta/_journal.json` — Register `0002_wp4c_lists_tags_sticky_notes` entry (metadata only; **pending PO confirmation `PD-4E2-01`**).
- `docker-compose.test.yml` — Fix line 1 `.#` → `#`.
- `.github/workflows/ci.yml` — Run full `npx vitest run --config vitest.db.config.ts` suite (all 8 files).
- `package.json` — Append `tests/shared/pg-test-client.ts` to `format:check` allowlist.
- `tests/integration/postgres/migrations-and-schema.test.ts` — Shared helper, 10 tables, `0002` indexes/CHECKs/composite FKs, safe `psql` vs `migrate()` handling.
- `tests/integration/postgres/rls-and-tenant-isolation.test.ts` — Shared helper, fix `rolcanlogin` assertion, extend catalog/grant/policy/empty-GUC/cross-owner/service tests to all 10 tables.
- `tests/integration/postgres/multi-connection-races.test.ts` — Shared helper, `nspname = 'public'` + 10-table `FORCE RLS`, WP-4C multi-connection races, owner-scoped cleanup for all 4 WP-4C tables.
- `tests/integration/postgres/concurrency-and-integrity.test.ts` — Adopt shared SSL helper.
- `tests/integration/postgres/phase1-regression-pg.test.ts` — Adopt shared SSL helper.
- `tests/integration/postgres/query-plans-and-latency.test.ts` — Adopt shared SSL helper (+ assert `tasks_owner_active_project_idx` plan).
- `tests/integration/postgres/repositories-contract-parity.test.ts` — Adopt shared SSL helper.
- `tests/integration/postgres/unit-of-work-and-services.test.ts` — Adopt shared SSL helper.

*(Zero changes to `src/`, `drizzle/*.sql`, or `package.json` dependencies.)*

---

## 5. Migration Strategy

- Existing SQL migrations (`0000_p0_core_schema.sql`, `0001_pg15_composite_fk_and_rls.sql`, `0002_wp4c_lists_tags_sticky_notes.sql`) are **frozen and unmodified**.
- **`drizzle/meta/_journal.json`** receives entry `idx: 2` pointing to `"0002_wp4c_lists_tags_sticky_notes"` (matching its timestamp/tag).
- **CI execution:** Continues applying `0000` → `0001` → `0002` sequentially via `psql -v ON_ERROR_STOP=1 -f` (verified idempotent/ordered on fresh `postgres:17-alpine`).
- **Avoid double-migration:** `migrations-and-schema.test.ts` checks whether `"drizzle"."__drizzle_migrations"` exists and has rows before invoking `migrate()`; when absent (i.e., CI `psql -f` path), it performs full catalog/schema verification directly without colliding on existing enums/tables. *(Alternative `PD-4E2-01` Option B: have CI execute `drizzle-orm` `migrate()` or seed `__drizzle_migrations` directly — see §13.)*

---

## 6. PostgreSQL Role and Permission Strategy

- **`app_migrator`:** Used strictly for migrations/catalog introspection and seeding setup fixtures inside rolled-back transactions. Distinct login credentials from `app_runtime`.
- **`app_runtime`:** `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOINHERIT`, `NOBYPASSRLS`. `LOGIN` permitted in isolated CI/test DB (and `NOLOGIN` template accepted on shared Supabase Dev).
- **Schema privileges:** `app_runtime` has `USAGE` only on `public` (`CREATE === false`; DDL rejected with `42501`).
- **Table grants:** Exact **`10 × 4 = 40`** DML grants (`SELECT, INSERT, UPDATE, DELETE`) to `app_runtime`; **zero** grants to `PUBLIC`, `anon`, or `authenticated`.
- **Sequences:** All 10 tables use `UUID` (`gen_random_uuid()`) or `TEXT` PKs (zero serial/identity sequences to grant; test verifies no unexpected sequence grants if any exist).

---

## 7. RLS and Tenant-Isolation Test Matrix

| Check | `lists` | `tags` | `task_tags` | `sticky_notes` |
| --- | :---: | :---: | :---: | :---: |
| `ENABLE` + `FORCE ROW LEVEL SECURITY` | Yes | Yes | Yes | Yes |
| Policy `<tbl>_owner_isolation` (`FOR ALL TO app_runtime`, fail-closed `USING` + `WITH CHECK` with `nullif(btrim(...))`) | Yes | Yes | Yes | Yes |
| DML-only grants (`SELECT/INSERT/UPDATE/DELETE`) for `app_runtime`; `0` for `PUBLIC`/`anon`/`authenticated` | Yes | Yes | Yes | Yes |
| Unset / `""` / `"   "` `app.current_owner_id`: `SELECT` → `0` rows, `INSERT` → `42501` | Yes | Yes | Yes | Yes |
| Owner B `SELECT`/`UPDATE`/`DELETE` on Owner A PKs → `0` rows affected | Yes | Yes | Yes | Yes |
| Owner B `INSERT` forging `owner_id = ownerA` → `42501` | Yes | Yes | Yes | Yes |
| Composite same-owner FK rejecting cross-owner link (`23503`) | N/A | N/A | Both `tasks` & `tags` FKs | N/A |
| Case-insensitive tag uniqueness (`tags_owner_name_lower_uq`: same owner `23505`, cross-owner allowed) | N/A | Yes | N/A | N/A |
| Atomic list deletion (`deleteAndClearTasks`) clears `tasks.project_id = NULL` & preserves tasks | Yes | N/A | N/A | N/A |
| Service-layer two-owner isolation (`NotFoundError` / empty lists / `ForbiddenError` on tx escalation) | Yes | Yes | Yes | Yes |

---

## 8. Multi-Connection Concurrency Test Strategy

Additions to `multi-connection-races.test.ts` (using two separate `app_runtime` pools `runtimeClientA` and `runtimeClientB` on loopback `postgres:17-alpine`):

1. **Schema-qualified 10-table `FORCE RLS` check** (`JOIN pg_namespace ... WHERE n.nspname = 'public'`).
2. **Concurrent duplicate tag creation race:** `servicesA.tagService.create` and `servicesB.tagService.create` with same owner + case-variant name (`"Work"` vs `" work "`) → exactly `1` succeeds, `1` fails with `ConflictError`.
3. **Concurrent `attachToTask` / `detachFromTask` idempotency:** Parallel attach on same `(ownerA, task, tag)` produces exactly `1` row in `task_tags`; parallel detach removes it cleanly.
4. **Concurrent list delete vs. task update race:** One connection deletes a list (`deleteAndClearTasks`) while another updates a task referencing it — verify transaction completes cleanly with no orphan/error corruption and consistent final state.
5. **Owner-scoped FK-safe `afterAll` cleanup:** Deletes `task_tags`, `tags`, `lists`, `sticky_notes`, `pending_actions`, `conversations`, `tasks` for `[ownerA, ownerB]` under `app_runtime` + `set_config('app.current_owner_id', ...)`.

---

## 9. CI Execution Strategy

- Keep the existing `postgres:17-alpine` service container in `.github/workflows/ci.yml` (`TZ: UTC`, `127.0.0.1:5432`, `karya_test`).
- Preserve the masked ephemeral `app_migrator` and `app_runtime` credentials and `FORCE_RLS_COUNT === 10` pre-flight check.
- Replace the single-file command on line `163` with:
  ```yaml
  npx vitest run --config vitest.db.config.ts
  ```
- Keep `KARYA_ALLOW_ISOLATED_PG_COMMIT: "true"` and `KARYA_REQUIRE_ISOLATED_PG_TESTS: "true"` so no test file can silently skip.
- **Note on test ordering / shared DB state:** Because Vitest runs files concurrently by default, verify that savepoint-proxy files (zero committed writes) and `multi-connection-races.test.ts` (isolated `randomUUID()` owner IDs, committed + cleaned up) do not interfere; if needed, pass `--no-file-parallelism` on `vitest.db.config.ts` (cleanly documented/verified during implementation).
- **Failure reporting:** Standard Vitest exit codes + per-file stack traces in GitHub Actions logs.

---

## 10. Test and Acceptance Criteria

1. `npx vitest run --config vitest.db.config.ts` passes **all 8/8 PostgreSQL test files** (`0` failed, `0` skipped) on isolated `postgres:17-alpine`.
2. `TZ=UTC npm run check` passes (`tsc --noEmit`, `eslint .`, `prettier --check`, offline Vitest suite including `drizzle-migrations.test.ts`).
3. GitHub Actions CI `Isolated PostgreSQL 17 Isolation & Race Verification` executes and passes all 8 files.
4. All 10 tables verified for `ENABLE + FORCE RLS`, fail-closed policies, exact 40 DML grants, zero `PUBLIC`/`anon`/`authenticated` grants, and cross-owner isolation.
5. `docker-compose.test.yml` passes YAML syntax validation.
6. Zero SQL migration edits, zero app logic changes, zero new dependencies, zero `.env*` exposure.

---

## 11. Risks and Rollback Strategy

| Risk | Mitigation |
| --- | --- |
| Savepoint-proxy tests (`phase1-regression-pg.test.ts`, `query-plans-and-latency.test.ts`, etc.) assume Supabase-specific roles/timeouts when run on fresh `postgres:17-alpine`. | Test each file against isolated PG 17 during implementation; note any `anon`/`authenticated` optional-role assertions (already guarded with `IF EXISTS`). |
| Parallel Vitest execution across DB files hits `max_connections` or transient lock waits. | Set `fileParallelism: false` in `vitest.db.config.ts` if needed (deterministic, predictable CI runtime). |
| Adding `0002` to `drizzle/meta/_journal.json` conflicts with `drizzle-migrations.test.ts`. | Verify `tests/unit/repositories/drizzle-migrations.test.ts` immediately during implementation. |
| **Rollback:** Purely test/CI/journal-metadata changes — reverting the single WP-4E.2 commit restores `bbdc65b` cleanly with zero database impact. |

---

## 12. Estimated Implementation Sequence

1. Fix `docker-compose.test.yml:1` (`.#` → `#`).
2. Create `tests/shared/pg-test-client.ts` and adopt across all 8 PG test files (`package.json` `format:check` allowlist updated).
3. Update `drizzle/meta/_journal.json` (per `PD-4E2-01`) and verify `tests/unit/repositories/drizzle-migrations.test.ts`.
4. Update `migrations-and-schema.test.ts` (10 tables, `0002` constraints/indexes/FKs, safe `psql` vs `migrate()` handling).
5. Update `rls-and-tenant-isolation.test.ts` (`rolcanlogin` fix + full WP-4C matrix).
6. Update `multi-connection-races.test.ts` (`nspname = 'public'`, 10-table `FORCE RLS`, WP-4C race tests + cleanup).
7. Update `.github/workflows/ci.yml` to run all 8 files via `vitest.db.config.ts`.
8. Verify locally (against isolated PG 17 if available) + `TZ=UTC npm run check`.
9. Deliver implementation & verification report for PO review before any Git operations.

---

## 13. Explicit Items Requiring Product Owner Decisions

| Decision | Options | Recommendation |
| --- | --- | --- |
| **`PD-4E2-01`: `0002` migration metadata & CI runner** | **Option A:** Register `0002` in `drizzle/meta/_journal.json`, keep CI applying SQL via `psql -f`, and have `migrations-and-schema.test.ts` skip re-running `migrate()` when `__drizzle_migrations` is empty.<br>**Option B:** Register `0002` in `_journal.json` and switch CI to run `drizzle-orm` `migrate()` instead of `psql -f`. | **Option A** (minimal change to accepted `WP-4B` CI setup while keeping `_journal.json` accurate). |
| **`PD-4E2-02`: File parallelism in `vitest.db.config.ts`** | **Option A:** Keep default parallelism.<br>**Option B:** Set `fileParallelism: false` for deterministic connection usage across all 8 DB test files. | **Option B** (reliable, zero pool contention in CI). |
| **`PD-4E2-03`: `query-plans-and-latency.test.ts` scope** | **Option A:** Adopt shared SSL helper only.<br>**Option B:** Also add `EXPLAIN` check for `tasks_owner_active_project_idx`. | **Option B** (lightweight, verifies WP-4C index usage). |

---

*End of WP-4E.2 Implementation Plan (Planning Only). Zero application, test, migration, CI, or Git files modified. Waiting for explicit Product Owner approval.*
