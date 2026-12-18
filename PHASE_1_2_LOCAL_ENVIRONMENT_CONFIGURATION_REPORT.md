# Phase 1 & Phase 2 Local Environment Configuration Report

- **Project:** TO-DO *(temporary name; official name pending Product Owner approval)*
- **Repository:** `/Users/apple/Documents/Projects/TO-DO_Agent`
- **Git Baseline:** `main` at `e0414c99320c0f399bc5c6c85e0da3f6c3154787` (Phase 1 & Phase 2 formally closed; zero commits/pushes)
- **Date:** 2026-12-17
- **Local Development Status:** **`.env.local` RECONCILED (`STORAGE_MODE=postgres`, `DB_SSL_CA_CERT_PATH=./certs/prod-ca-2021.crt`) — AWAITING MANUAL PRODUCT OWNER ENTRY OF `DATABASE_URL` & `DATABASE_DIRECT_URL`**

---

## 1. Reconciliation Summary (`.env.local` vs `.env.example` & `src/infrastructure/env.ts`)

Audited `.env.local` structurally (zero secret inspection/exposure) against [.env.example](file:///Users/apple/Documents/Projects/TO-DO_Agent/.env.example) and all **19** validated environment variables in [src/infrastructure/env.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/infrastructure/env.ts), [drizzle.config.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/drizzle.config.ts), and [vitest.db.config.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/vitest.db.config.ts):

### 1.1 Updated `.env.local` Reconciliation Applied Safely
- **Corrected Outdated Phase 2 Comments:** Replaced the stale line 16 comment (`"remains in-memory until WP-2E/WP-2F PostgreSQL runtime integration"`) and updated TLS/credential notes to match completed Phase 2 (`WP-2A`–`WP-2J`). (`outdatedWp2ef = false`)
- **Preserved Required Runtime Mode & Security Controls:**
  - `STORAGE_MODE=postgres` preserved.
  - `AI_MODE=mock` preserved (`OD-010` open).
  - Fail-closed identity guard preserved (`IDENTITY_MODE=disabled`, `ENABLE_SYNTHETIC_IDENTITY=false`).
  - Operational & pool bounds preserved (`APP_ENV=development`, `AGENT_MAX_STEPS=8`, `CONVERSATION_MAX_MESSAGES=30`, `CONFIRMATION_EXPIRY_MINUTES=10`, `LOG_LEVEL=info`, `DB_POOL_MAX=10`, `DB_CONNECT_TIMEOUT_MS=5000`, `DB_STATEMENT_TIMEOUT_MS=10000`).
- **Enabled Strict Supabase Root CA Path:** Uncommented/enabled `DB_SSL_CA_CERT_PATH=./certs/prod-ca-2021.crt` (`caExists = true`), required by [client.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/repositories/drizzle/client.ts) for strict `rejectUnauthorized: true` TLS unless `?sslrootcert=` is embedded in the URL.
- **No Fabricated Credentials:** Left `# DATABASE_URL=...` and `# DATABASE_DIRECT_URL=...` as safe commented placeholders.

---

## 2. Variable-by-Variable Comparison Against Schema (`19` Keys)

| Variable | Schema / Rule (`env.ts`) | `.env.local` Status | Required Action |
|---|---|---|---|
| `NODE_ENV` | Auto-set by `next dev`/`next build`/`vitest`; only needed for standalone scripts | Intentionally unset in `.env.local` *(recommended)* | None for Next.js/Vitest |
| `APP_ENV` | Optional, defaults to `NODE_ENV` | Set (`development`) | None |
| `VERCEL_ENV` | Optional Vercel runtime env | Omitted locally *(expected)* | None |
| `AI_MODE` | Must be `mock` (`OD-010` open) | Set (`mock`) | Preserved |
| `AGENT_MAX_STEPS` | Integer `1..50` (default `8`) | Set (`8`) | None |
| `CONVERSATION_MAX_MESSAGES` | Integer `1..200` (default `30`) | Set (`30`) | None |
| `CONFIRMATION_EXPIRY_MINUTES` | Integer `1..1440` (default `10`) | Set (`10`) | None |
| `IDENTITY_MODE` | `disabled` \| `synthetic` (dev/test only) | Set (`disabled`) | Preserved (`synthetic` + `ENABLE_SYNTHETIC_IDENTITY=true` only if manually testing pre-auth API routes locally) |
| `ENABLE_SYNTHETIC_IDENTITY` | `false` \| `true` (paired with `IDENTITY_MODE=synthetic`) | Set (`false`) | Preserved fail-closed |
| `LOG_LEVEL` | `debug` \| `info` \| `warn` \| `error` | Set (`info`) | None |
| `STORAGE_MODE` | `memory` \| `postgres` | Set (`postgres`) | Preserved |
| `DB_POOL_MAX` | Integer `1..100` (default `10`) | Set (`10`) | None |
| `DB_CONNECT_TIMEOUT_MS` | Integer `100..60000` (default `5000`) | Set (`5000`) | None |
| `DB_STATEMENT_TIMEOUT_MS` | Integer `100..120000` (default `10000`) | Set (`10000`) | None |
| `DB_SSL_CA_CERT_PATH` | Required for strict TLS CA verification against Supabase pooler when `STORAGE_MODE=postgres` (unless `?sslrootcert=`) | **Enabled:** `./certs/prod-ca-2021.crt` (`caExists=true`) | Verified present |
| `DATABASE_URL` | **REQUIRED** because `STORAGE_MODE=postgres` (`hasDatabaseUrl=false`) | Commented placeholder (`not set`) | **PO manual action required** |
| `DATABASE_DIRECT_URL` | **CONDITIONALLY REQUIRED** for `npx drizzle-kit` CLI migrations against dev DB (`hasDatabaseDirectUrl=false`) | Commented placeholder (`not set`) | **PO manual action required** |
| `DATABASE_URL_TEST` | Test DB runner only (`.env.test`, `effectiveEnv === 'test'`) | Properly kept in `.env.test` (not `.env.local`) | None |
| `DATABASE_DIRECT_URL_TEST` | Test migration runner only (`.env.test`) | Properly kept in `.env.test` (not `.env.local`) | None |

### Additional Phase 1 / Phase 2 Variables Check
- **Additional runtime/DB variables required by Phase 1 or Phase 2 code:** **None.** All 19 keys in `.env.example` cover 100% of implemented Phase 1 & Phase 2 source code (`src/**`, `drizzle.config.ts`, `vitest*.config.ts`).
- **Synthetic Identity Note for Pre-Auth API Testing:** `.env.local` intentionally keeps `IDENTITY_MODE=disabled` and `ENABLE_SYNTHETIC_IDENTITY=false` (fail-closed per Task 9). Authenticated Phase 1/2 API endpoints (`/api/tasks*`, `/api/conversations*`, `/api/confirmations*`, `/api/chat`) return `401 UNAUTHORIZED` until Phase 5 auth (`OD-030`) unless dev explicitly pairs both synthetic flags (`FailClosedIdentityResolver`), whereas `/api/health` and `/api/ready` are public (`200 OK` / `503`).

---

## 3. Exact Supabase Connection Details Required Manually From Product Owner

Because `STORAGE_MODE=postgres` is enabled in `.env.local`, [resolveRuntimeDatabaseConfig()](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/infrastructure/env.ts#L393-L414) fails closed on app startup until `DATABASE_URL` is populated, and [drizzle.config.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/drizzle.config.ts) requires `DATABASE_DIRECT_URL` when running direct migrations against dev:

1. Open **Supabase Dashboard → `TO-DO` Project → Connect**:
   - **Transaction Pooler (IPv4/Shared Pooler, port `6543`)** → uncomment `DATABASE_URL=` in `.env.local` and paste this URI with your URL-encoded database password.
   - **Session Pooler / Direct Connection (port `5432`)** → uncomment `DATABASE_DIRECT_URL=` in `.env.local` and paste this URI with your URL-encoded database password.
2. **Important Distinction Guards in `env.ts`:**
   - `DATABASE_URL` (`:6543`) and `DATABASE_DIRECT_URL` (`:5432`) **must be distinct strings** (`parseEnv()` rejects identical URLs to prevent runtime from using migration URLs).
   - Keep `.env.local` unloaded in your shell when running `npm run test:db`, because `vitest.db.config.ts` loads `.env.test` and `parseEnv()` rejects `DATABASE_URL === DATABASE_URL_TEST`.
3. Leave `DB_SSL_CA_CERT_PATH=./certs/prod-ca-2021.crt`, `STORAGE_MODE=postgres`, and `AI_MODE=mock` enabled.

---

## 4. Verification & Repository Safety Check

- **Offline Code/Test Suite (`npm run check`):** Exit `0` (`46/46` files, `193/193` tests, `0` skipped, `tsc` + `eslint` + `prettier` clean — zero app source/schema/architecture changes).
- **`.env.local` Structural Check:** Verified `outdatedWp2ef = false`, `hasDbSslCaCertPath = true` (`./certs/prod-ca-2021.crt` exists), `STORAGE_MODE = postgres`, `AI_MODE = mock`, `IDENTITY_MODE = disabled`, `ENABLE_SYNTHETIC_IDENTITY = false`, `hasDatabaseUrl = false`, `hasDatabaseDirectUrl = false`.
- **Git & Secret Safety:** `.env.local` remains gitignored (absent from `git status --short`); zero secrets read, logged, or invented; zero commits/pushes executed.
