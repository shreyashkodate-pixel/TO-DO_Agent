# Local PostgreSQL Development Environment Verification Report

- **Project:** TO-DO *(temporary name; official name pending Product Owner approval)*
- **Repository:** `/Users/apple/Documents/Projects/TO-DO_Agent`
- **Git Baseline:** `main` at `e0414c99320c0f399bc5c6c85e0da3f6c3154787` (zero commits/pushes; zero code/schema/architecture/credential edits)
- **Date:** 2026-12-17
- **Overall Verification Result:** **`PASS (11 / 11 Checklist Items Verified)`** — `.env.local` PostgreSQL configuration, distinct Transaction (`:6543`) and Session (`:5432`) pooler URLs, Supabase PostgreSQL `17.12` connectivity, strict TLS Root CA verification, `app_runtime` `NOBYPASSRLS` + transaction-local RLS, live Next.js `/api/ready` (`HTTP 200`, `mode: "phase-2-db"`, `app_runtime_verified`), `npm run check`, and `npm run test:db` all verified cleanly.

---

## 1. Final Verification Checklist (`1`–`11`) — Observed `PASS` Matrix

| # | Check | Observed Evidence | Status |
|---:|---|---|---|
| 1 | `DATABASE_URL` & `DATABASE_DIRECT_URL` present & distinct | `hasDatabaseUrl=true`, `hasDatabaseDirectUrl=true`, `urlsDistinct=true`, `storageMode="postgres"`, `aiMode="mock"` | **PASS** |
| 2 | Zero credential inspection / exposure | Audited port/boolean metadata only; zero passwords, hostnames, or connection strings read or logged | **PASS** |
| 3 | `DATABASE_URL` uses Transaction Pooler (`6543`) | `runtimePort="6543"` | **PASS** |
| 4 | `DATABASE_DIRECT_URL` uses Session Pooler (`5432`) | `directPort="5432"` | **PASS** |
| 5 | Supabase PostgreSQL connectivity & version `>= 15` | Both `DATABASE_URL` (`:6543`) and `DATABASE_DIRECT_URL` (`:5432`) connected cleanly (`connected=true`) with `server_version_num = 170012` (PostgreSQL `17.12`) | **PASS** |
| 6 | Strict TLS certificate validation | `DB_SSL_CA_CERT_PATH=./certs/prod-ca-2021.crt` (`caExists=true`), both connections verified with `{ rejectUnauthorized: true, ca }` (`tlsVerified=true`) | **PASS** |
| 7 | `app_runtime` has `NOBYPASSRLS` | `pg_roles` verified on both pools: `{ rolname: "app_runtime", rolsuper: false, rolbypassrls: false, rolcanlogin: false }` | **PASS** |
| 8 | Transaction-local owner context & RLS | Inside `BEGIN READ ONLY` + `SET LOCAL ROLE "app_runtime"`: missing GUC returned `0` rows from `public.tasks`; `set_config('app.current_owner_id', 'verify-owner-a', true)` bound GUC under `app_runtime`; after `ROLLBACK`, `gucResetAfterRollback=true` (`NULL`) on both pools | **PASS** |
| 9 | Next.js dev server `GET /api/ready` returns `HTTP 200`, `phase-2-db`, `app_runtime_verified` | Live `npx next dev` request returned **`HTTP 200`**: `{"data":{"status":"ready","service":"to-do","mode":"phase-2-db","checks":{"config":"ok","database":"ok","databaseRole":"app_runtime_verified","modelFactory":"mock_ready"}}}` *(and dev server cleanly terminated)* | **PASS** |
| 10 | `npm run check` | Exited `0` (`tsc --noEmit`, `eslint .`, `prettier --check` clean; Vitest offline **`46/46` files, `193/193` tests**, `0` failed, `0` skipped, `7.12s`) | **PASS** |
| 11 | `npm run test:db` (`BypassSandbox: true`) | Exited `0` (**`7/7` files, `22/22` tests**, `0` failed, `0` skipped, `78.77s`, **`0` committed leftover rows**) | **PASS** |

---

## 2. Remaining Environment Limitations & Manual Reminders

1. **Shared `TO-DO` Supabase Project (`TR-WP2D-01`):** `.env.local` and `.env.test` still target the single `TO-DO` Supabase project. Four physically isolated Supabase environments (`Dev`, `Automated Test`, `Staging`, `Prod`), dedicated `app_migrator`/`app_runtime` login credentials, committed multi-connection race/pool-bleed stress tests, and committed multi-tenant scale benchmarks remain tracked in [technical_debt.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/technical_debt.md) for Phase 4/5.
2. **Shell Usage Reminder:** `vitest.db.config.ts` loads `.env.test` and `next dev` loads `.env.local`; always run `npm run test:db` from a clean shell without manually exporting `.env.local` variables into the environment so `parseEnv()` does not trigger its `DATABASE_URL !== DATABASE_URL_TEST` guard.
3. **Pre-Auth & AI Guardrails Active:** `.env.local` retains `IDENTITY_MODE=disabled`, `ENABLE_SYNTHETIC_IDENTITY=false` (fail-closed `401` on authenticated endpoints until Phase 5 auth `OD-030` or explicit dev synthetic opt-in), and `AI_MODE=mock` (`OD-010` open).
4. **No Further Manual Action Needed for Local PostgreSQL Dev Mode:** Local development (`STORAGE_MODE=postgres`, `DB_SSL_CA_CERT_PATH=./certs/prod-ca-2021.crt`, distinct `:6543` / `:5432` URLs) is ready.
5. **Repository & Secret Safety:** Zero `.env*` secret values read/printed/modified; zero application code, schema, or architecture modified; zero Git commits or pushes made.
