# Development Environment Audit Report

- **Project:** TO-DO *(temporary name; official name pending Product Owner approval)*
- **Repository:** `/Users/apple/Documents/Projects/TO-DO_Agent`
- **Git Baseline:** `main` at `e0414c99320c0f399bc5c6c85e0da3f6c3154787` (Phase 1 & Phase 2 accepted; uncommitted Phase 2 deliverables; zero commits/pushes)
- **Date:** 2026-12-17
- **Local Development DB Mode Status:** **`IN MEMORY ACTIVE (`STORAGE_MODE=memory`) — LOCAL POSTGRESQL DEV CREDENTIALS IN `.env.local` MISSING`** *(Do not claim local runtime PostgreSQL is configured in `.env.local` until the Product Owner manually adds `DATABASE_URL`, `DATABASE_DIRECT_URL`, and `DB_SSL_CA_CERT_PATH`.)*

---

## 1. `.env.example` Completeness Audit

Audited every environment-variable reference across [src/infrastructure/env.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/infrastructure/env.ts), [drizzle.config.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/drizzle.config.ts), [vitest.db.config.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/vitest.db.config.ts), [client.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/repositories/drizzle/client.ts), [storage-runtime.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/services/storage-runtime.ts), and [ready/route.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/app/api/ready/route.ts).

All **19** implemented configuration variables are accounted for in [.env.example](file:///Users/apple/Documents/Projects/TO-DO_Agent/.env.example) with secret-free placeholders, bounded defaults, and descriptions:

| Variable | Implemented Consumer(s) | Classification | Audit Status |
|---|---|---|---|
| `NODE_ENV` | `env.ts` (`resolveEffectiveEnvironment`) | Required at runtime (auto-set by Next.js/Vitest) | Updated in `.env.example`: commented out by default so Next.js dev/build manages `NODE_ENV` without warnings in `.env.local` |
| `APP_ENV` | `env.ts` (`resolveEffectiveEnvironment`) | Optional (defaults to `NODE_ENV`) | Synchronized (`development`) |
| `VERCEL_ENV` | `env.ts` (`resolveEffectiveEnvironment`) | Optional (Vercel platform-injected) | Commented optional |
| `AI_MODE` | `env.ts`, `ready/route.ts` | Optional (`mock` default; **must stay `mock`** while `OD-010` open) | Synchronized (`mock`) |
| `AGENT_MAX_STEPS` | `env.ts`, `storage-runtime.ts`, `in-memory-runtime.ts` | Optional (`1..50`, default `8`, `OD-008`) | Synchronized (`8`) |
| `CONVERSATION_MAX_MESSAGES` | `env.ts`, `storage-runtime.ts`, `in-memory-runtime.ts` | Optional (`1..200`, default `30`, `OD-008`) | Synchronized (`30`) |
| `CONFIRMATION_EXPIRY_MINUTES` | `env.ts`, `storage-runtime.ts`, `in-memory-runtime.ts` | Optional (`1..1440`, default `10`, `OD-008`) | Synchronized (`10`) |
| `IDENTITY_MODE` | `env.ts`, `identity-resolver.ts` | Optional (`disabled` default; `synthetic` dev/test only) | Synchronized (`disabled`) |
| `ENABLE_SYNTHETIC_IDENTITY` | `env.ts`, `identity-resolver.ts` | Optional (`false` default; `true` paired with `IDENTITY_MODE=synthetic`) | Synchronized (`false`) |
| `LOG_LEVEL` | `env.ts`, `logger.ts` | Optional (`debug \| info \| warn \| error`, default `info`) | Synchronized (`info`) |
| `STORAGE_MODE` | `env.ts`, `storage-runtime.ts` | Optional (`memory` default; `postgres` activates Drizzle/PG) | Synchronized (`memory`) |
| `DB_POOL_MAX` | `env.ts`, `client.ts` | Optional (`1..100`, default `10`) | Synchronized (`10`) |
| `DB_CONNECT_TIMEOUT_MS` | `env.ts`, `client.ts` | Optional (`100..60000`, default `5000`) | Synchronized (`5000`) |
| `DB_STATEMENT_TIMEOUT_MS` | `env.ts`, `client.ts` | Optional (`100..120000`, default `10000`) | Synchronized (`10000`) |
| `DB_SSL_CA_CERT_PATH` | `env.ts`, `client.ts` | **Required for Supabase TLS `verify-full` when `STORAGE_MODE=postgres`** (unless `?sslrootcert=` is in URL) | Updated in `.env.example`: uncommented `./certs/prod-ca-2021.crt` with explicit runtime requirement note |
| `DATABASE_URL` | `env.ts` (`resolveRuntimeDatabaseConfig`) | Required when `STORAGE_MODE=postgres` (`:6543` pooled runtime; must differ from `DATABASE_DIRECT_URL`) | Secret-free placeholder present |
| `DATABASE_DIRECT_URL` | `drizzle.config.ts`, `env.ts` (`resolveMigrationDatabaseUrl`) | Required for Drizzle Kit migrations (`:5432` direct/session pooler; must differ from `DATABASE_URL`) | Secret-free placeholder present |
| `DATABASE_URL_TEST` | `vitest.db.config.ts`, `env.ts` (`resolveTestDatabaseConfig`) | Required for `npm run test:db` in `.env.test` | Secret-free placeholder present |
| `DATABASE_DIRECT_URL_TEST` | `drizzle.config.ts`, `env.ts` (`resolveMigrationDatabaseUrl`) | Required for test migration validation in `.env.test` | Secret-free placeholder present |

- **Duplicates / Unnecessary Variables:** None (`0` unused/duplicate entries).
- **Deferred Variables (Properly Excluded):** Live LLM API keys (`OD-010` open), Phase 5 auth/OAuth/session secrets (`OD-030`), Redis/BullMQ/Celery URLs (`OD-019` Option A), and `@supabase/supabase-js` client keys remain excluded.

---

## 2. `.env.local`, `.env.test`, Certificate & Gitignore Status (Safe Presence Checks Only)

Zero `.env*` secret values were read, printed, copied, or modified. Verified boolean file/key presence only:

| Artifact | Presence | Safe Validation Finding |
|---|---|---|
| `.gitignore` | Exists | Ignores `.env` and `.env.*` while tracking `!.env.example` |
| `.env` | Not present | N/A |
| `.env.local` | **Exists** *(preserved untouched)* | Has `APP_ENV`, `AI_MODE=mock`, `AGENT_MAX_STEPS`, `CONVERSATION_MAX_MESSAGES`, `CONFIRMATION_EXPIRY_MINUTES`, `IDENTITY_MODE`, `ENABLE_SYNTHETIC_IDENTITY`, `LOG_LEVEL`, `STORAGE_MODE=memory`, `DB_POOL_MAX`, `DB_CONNECT_TIMEOUT_MS`, `DB_STATEMENT_TIMEOUT_MS`. **Missing:** `DATABASE_URL` (`false`), `DATABASE_DIRECT_URL` (`false`), `DB_SSL_CA_CERT_PATH` (`false`). |
| `.env.test` | **Exists** *(preserved untouched)* | Has non-placeholder `DATABASE_DIRECT_URL_TEST` (`true`) and `DATABASE_URL_TEST` (`true`). |
| `./certs/prod-ca-2021.crt` | **Exists** | Official Supabase Root CA PEM present and loadable. |

---

## 3. Database Connectivity, Role, Readiness & Verification Results

1. **Local Development Runtime Config (`.env.local`):**
   - Currently configured in safe Phase 1/offline mode (`STORAGE_MODE=memory`, `AI_MODE=mock`).
   - Flipping `.env.local` directly to `STORAGE_MODE=postgres` right now will **fail closed** (`EnvValidationError: DATABASE_URL is required when STORAGE_MODE is 'postgres'`) because `DATABASE_URL` is absent in `.env.local`.
2. **Live Shared `TO-DO` Supabase Verification (via `.env.test`, `npm run test:db`):**
   - **PostgreSQL Connectivity & Version:** Connected cleanly to Supabase PostgreSQL **`17.12`** (`server_version_num >= 150000`).
   - **TLS Verification:** Verified strict Root CA TLS (`rejectUnauthorized: true` with `certs/prod-ca-2021.crt`).
   - **Runtime Role & RLS:** Verified `app_runtime` has `rolsuper = false`, `rolbypassrls = false`, `rolcanlogin = false`, `USAGE` only on `public`, and `24` table grants limited strictly to the 6 approved P0 tables; zero grants for `anon`/`authenticated`/`PUBLIC`; transaction-local `set_config('app.current_owner_id', ownerId, true)` clears to `NULL` on `COMMIT`/`ROLLBACK`.
   - **`/api/ready` Readiness Probe:** Verified returning `200 OK` (`mode: "phase-2-db"`, `database: "ok"`, `databaseRole: "app_runtime_verified"`) against PostgreSQL `17.12` and verified returning `503 MODEL_UNAVAILABLE` without leaking credentials/URLs when injected with failing DB errors.
3. **Final Verification Commands Executed After `.env.example` Update:**

| Command | Exit Code | Result |
|---|---:|---|
| `npm run check` | `0` | `tsc --noEmit` `0` errors, `eslint .` `0` errors/warnings, `prettier --check` clean, Vitest offline: **46/46 files**, **193/193 tests** (`0` failed, `0` skipped, `10.05s`) |
| `npx drizzle-kit check && npx next typegen` | `0` | `Everything's fine`, `✓ Types generated successfully` |
| `npm run test:db` *(`BypassSandbox: true`)* | `0` | **7/7 files**, **22/22 tests** (`0` failed, `0` skipped, `74.03s`, **`0` committed leftover rows**) |

---

## 4. Security Findings & Outstanding Environment Limitations

1. **Finding 1 — Missing Dev PostgreSQL Credentials & CA Path in `.env.local`:**
   - `.env.local` currently lacks `DATABASE_URL`, `DATABASE_DIRECT_URL`, and `DB_SSL_CA_CERT_PATH`.
   - Also, [client.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/repositories/drizzle/client.ts) uses `config.sslCaCertPath` (`DB_SSL_CA_CERT_PATH`) or `?sslrootcert=` and does not silently auto-detect `./certs/prod-ca-2021.crt` at Next.js runtime; therefore `DB_SSL_CA_CERT_PATH=./certs/prod-ca-2021.crt` **must** be set in `.env.local` when enabling `STORAGE_MODE=postgres` to prevent `SELF_SIGNED_CERT_IN_CHAIN` under strict `rejectUnauthorized: true`.
2. **Finding 2 — Shell Isolation Between `.env.local` and `.env.test` (`env.ts`):**
   - `parseEnv()` strictly rejects identical `DATABASE_URL` and `DATABASE_URL_TEST` values (`"DATABASE_URL and DATABASE_URL_TEST must reference isolated databases"`). Next.js (`next dev`) loads `.env.local` only, and `vitest.db.config.ts` (`npm run test:db`) loads `.env.test` only, so both work independently; however, do **not** export `.env.local` into a shell before running `npm run test:db` if both point to the exact same URL string.
3. **Limitation 3 — Shared Supabase Infrastructure (`TR-WP2D-01`):**
   - Development and `.env.test` currently point to the single existing `TO-DO` Supabase project. Dedicated cluster login roles (`app_migrator` vs `app_runtime`), isolated `Automated Testing`, `Staging/Preview`, and `Production` Supabase projects remain deferred/tracked in [technical_debt.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/technical_debt.md) without creating extra projects or upgrading plans at this stage.
4. **AI Provider Status (`OD-010`):**
   - `OD-010` remains `OPEN`; `AI_MODE=mock` is preserved (`env.ts` rejects non-`mock` values).

---

## 5. Manual Actions Required From the Product Owner

No action is needed to keep running deterministic offline Phase 1/2 tests (`npm run check`, `STORAGE_MODE=memory`). **Whenever you want local Next.js development (`STORAGE_MODE=postgres`) to connect to the `TO-DO` Supabase database:**

1. Open `.env.local` locally in your editor (never paste credentials into chat).
2. Obtain the two pooler connection strings from **Supabase Dashboard (`TO-DO`) → Connect**:
   - **Transaction Pooler (port `6543`)** → set `DATABASE_URL=...`
   - **Session Pooler (port `5432`)** → set `DATABASE_DIRECT_URL=...` *(note `parseEnv` requires `DATABASE_URL` and `DATABASE_DIRECT_URL` to be distinct strings — `6543` vs `5432` satisfies this)*
3. Set `DB_SSL_CA_CERT_PATH=./certs/prod-ca-2021.crt` in `.env.local`.
4. Set `STORAGE_MODE=postgres` in `.env.local` *(or revert to `STORAGE_MODE=memory` whenever offline mode is preferred)* and run `npm run dev` to hit `/api/ready`.
5. Note on `npm run test:db`: Keep running `npm run test:db` from a clean shell (without manually exporting `.env.local` variables into the shell) so `vitest.db.config.ts` loads `.env.test` cleanly without colliding with `DATABASE_URL === DATABASE_URL_TEST`.
