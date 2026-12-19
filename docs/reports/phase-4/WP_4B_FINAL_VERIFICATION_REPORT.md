# KARYA — WP-4B FINAL VERIFICATION REPORT

**Work Package:** `WP-4B` — Final Verification (GitHub Actions Isolated PostgreSQL 17 Service Container)  
**Phase:** Phase 4 — System Integration & Release Validation  
**Date:** 2026-12-19  
**Baseline:** `bc08d48` (Phase 3 frozen baseline preserved)

---

## 1. CI Configuration Implemented

Reused the existing workflow at `.github/workflows/ci.yml` without duplicating workflow files:
- Preserved the existing `wp1a-checks` job (`npm run check`) intact.
- Added job **`wp4b-postgres-isolation`** (`Isolated PostgreSQL 17 Isolation & Race Verification`):
  - **Service container:** `postgres:17-alpine`, dedicated ephemeral DB `karya_test`, bound strictly to `127.0.0.1:5432:5432` inside the job runner.
  - **Auth hygiene:** `POSTGRES_HOST_AUTH_METHOD: trust` strictly for the loopback CI container (zero hardcoded passwords or secrets in YAML).
  - **Health check:** `pg_isready -U postgres -d karya_test` (`interval 2s`, `timeout 3s`, `retries 15`, `start-period 3s`).
  - **Zero shared/staging/prod connectivity:** Never connects to Supabase or any external host; requires no paid infrastructure.
  - **Ephemeral credentials:** Generates random job-only passwords via `openssl rand -hex 24`, masks them with `::add-mask::`, and exports `DATABASE_DIRECT_URL_TEST` (`app_migrator`) and `DATABASE_URL_TEST` (`app_runtime`) strictly to `$GITHUB_ENV`.

---

## 2. PostgreSQL Version Verified

- **Configured in CI:** `postgres:17-alpine` with explicit runtime gate `SHOW server_version_num;` asserting `>= 170000` (fails job otherwise).
- **Local Verification Status:** **Not executed remotely or locally.** Docker is not installed (`docker not found`), local PG 18 `initdb` fails inside the sandbox (`shmget: Operation not permitted`), and Git commits/pushes are prohibited without separate PO authorization so the new GitHub Actions job has **not** yet been triggered on GitHub.

---

## 3. Migration Execution Results

- **CI Step Configured:** Applies existing migrations strictly in order against the empty `karya_test` database with `psql -v ON_ERROR_STOP=1`:
  1. `drizzle/0000_p0_core_schema.sql`
  2. `drizzle/0001_pg15_composite_fk_and_rls.sql`
- **Migration files:** Preserved untouched.
- **Execution status:** **Pending remote GitHub Actions trigger** (not fabricated).

---

## 4. Database Role & RLS Verification

- **CI Step Configured:**
  - Creates `app_migrator` (`LOGIN`, `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOINHERIT`, `NOBYPASSRLS`) with `USAGE, CREATE` on schema `public`.
  - Upgrades `app_runtime` to `LOGIN` (`NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOINHERIT`, `NOBYPASSRLS`) and runs `REVOKE "app_migrator" FROM "app_runtime"`.
  - Queries `pg_class` / `pg_namespace` to assert **`relrowsecurity = true` AND `relforcerowsecurity = true` on all 6 P0 tables** (`tasks`, `conversations`, `messages`, `pending_actions`, `agent_runs`, `tool_executions`); exits `1` if count ≠ `6`.
- **In-Test Assertions (`multi-connection-races.test.ts`):** Verifies `app_runtime` role flags and asserts `CREATE TABLE` fails with SQLSTATE `42501`.

---

## 5. Multi-Connection Race Test Results

- **Test File:** `tests/integration/postgres/multi-connection-races.test.ts`
- **Non-Silent Skip Guard Added:** When `KARYA_REQUIRE_ISOLATED_PG_TESTS=true` (set in CI), the suite **throws immediately** instead of skipping if `KARYA_ALLOW_ISOLATED_PG_COMMIT=true`, a valid `DATABASE_URL_TEST`, or a loopback host is missing.
- **Local Guard Verification:** **PASS** — running with `KARYA_REQUIRE_ISOLATED_PG_TESTS=true` (without `KARYA_ALLOW_ISOLATED_PG_COMMIT=true`) failed loudly with the expected error instead of skipping silently.
- **Live Separate-Connection Execution:** **BLOCKED (pending CI push/run)** — covers:
  1. Runtime database role restrictions (`app_runtime`, zero DDL)
  2. `FORCE RLS` enforcement across all 6 P0 tables
  3. Connection-pool GUC isolation across recycled clients
  4. Concurrent `expectedVersion` updates (2 separate pool clients)
  5. Single-use `PendingAction` confirmation races (2 separate pool clients)
  6. `clientRequestId` idempotency races (2 separate pool clients)

---

## 6. Full Regression Test Results (Local Checks Executed)

| Check | Result | Details |
|---|---|---|
| Prettier (`prettier --write` + `format:check`) | **PASS** | `.github/workflows/ci.yml` and `multi-connection-races.test.ts` clean |
| TypeScript (`npm run typecheck`) | **PASS** | `0` errors |
| ESLint (`npm run lint`) | **PASS** | `0` errors, `0` warnings |
| Environment collision unit tests (`env.test.ts`) | **PASS (`10/10`)** | All collision & secret-leakage assertions pass (`32 ms`) |
| Non-skipping race guard check | **PASS** | Fails loudly when `KARYA_REQUIRE_ISOLATED_PG_TESTS=true` without prerequisites |
| Full offline suite (`npm test`, recorded in `WP-4B`) | **`55/56` files (`225/226` tests)** | `1` **pre-existing Phase 3 evening-timezone failure** reported separately below |

### Pre-Existing Phase 3 Failure (Reported Separately, Not Modified)
- `tests/unit/frontend/organization-workspaces.test.tsx:67` (`CalendarWorkspace` Day view) fails when run in the evening (`20:57 IST`) because it seeds a task at live `new Date().toISOString()` without pinning the clock inside the daytime slot window. Unrelated to `WP-4B`; Phase 3 baseline left untouched.

---

## 7. Skipped or Blocked Tests

- **Blocked pending remote GitHub Actions execution (cannot commit/push in this task):**
  - `wp4b-postgres-isolation` GitHub Actions job (`postgres:17-alpine`)
  - Live execution of `tests/integration/postgres/multi-connection-races.test.ts`
  - Existing rolled-back DB suites (`tests/integration/postgres/*.test.ts`) against the ephemeral CI container

---

## 8. Remaining Operator Actions

1. Review the uncommitted `WP-4B` changes and authorize committing/pushing to trigger GitHub Actions (`wp4b-postgres-isolation`).
2. Confirm the GitHub Actions run passes all 6 checks inside `multi-connection-races.test.ts` and `FORCE RLS = 6` on `postgres:17-alpine`.
3. Separately execute `docs/DATABASE_ISOLATION_AND_ROLES_RUNBOOK.md` §2 to provision separate `app_migrator` and `app_runtime` login credentials on Supabase Development when ready.
4. Keep Staging provisioning deferred until Phase 4 exit / Phase 5 (`OD-030`).

---

## 9. Changed Files (This Verification Task)

- Modified: `/Users/apple/Documents/Projects/TO-DO_Agent/.github/workflows/ci.yml`
- Modified: `/Users/apple/Documents/Projects/TO-DO_Agent/tests/integration/postgres/multi-connection-races.test.ts`
- Created: `/Users/apple/Documents/Projects/TO-DO_Agent/docs/reports/phase-4/WP_4B_FINAL_VERIFICATION_REPORT.md`

*(Zero changes to `.env*`, `drizzle/`, application code, dependencies, or Git history. Pre-existing uncommitted docs/files preserved untouched.)*

---

## 10. Final WP-4B Verdict

**`BLOCKED`**

All CI workflow configuration, ephemeral credential generation, `FORCE RLS` checks, non-skipping test guards, and local static/unit checks pass. However, **live PostgreSQL 17 execution of the migration, role verification, and multi-connection race tests has not yet run** because Docker/local PG `shmget` is unavailable in this sandbox and pushing to trigger GitHub Actions requires separate Product Owner authorization.

**Stop Gate Active.** Stopping before `WP-4C`, provider-side role provisioning, or any Git commit/push.
