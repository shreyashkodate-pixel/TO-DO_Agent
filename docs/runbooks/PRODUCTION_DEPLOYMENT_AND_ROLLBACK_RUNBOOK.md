# Production Deployment, Auth & Rollback Runbook (`WP-5D`)

**Applies to:** Karya (Next.js App Router + PostgreSQL 15+ + Google Gemini `OD-010`)  
**Decisions Covered:** `OD-030` (Self-hosted HTTP-only session auth + scrypt hashing), `OD-031` (Launch API surface remains `/api/*`), `TR-WP2D-01` (Environment & database login-role separation).

---

## 1. Environment Isolation Matrix

Never share database projects, credentials, or session cookies across environments:

| Environment | `NODE_ENV` | `APP_ENV` | `STORAGE_MODE` | `IDENTITY_MODE` | Database Project |
| --- | --- | --- | --- | --- | --- |
| **Local Dev** | `development` | `development` | `memory` or `postgres` | `session` (or `synthetic` opt-in locally) | Dedicated Dev DB |
| **Automated CI** | `test` | `test` | `memory` / isolated PG 17 | `synthetic` | Ephemeral `postgres:17-alpine` |
| **Staging** | `production` | `staging` | `postgres` | `session` | Dedicated Staging DB |
| **Production** | `production` | `production` | `postgres` | `session` | Dedicated Production DB |

---

## 2. Database Role Separation (`TR-WP2D-01`)

- **`DATABASE_DIRECT_URL` (`app_migrator`):** Used **only** by migration CI/operator jobs running `drizzle/0000`–`0003`. Never injected into the live web server.
- **`DATABASE_URL` (`app_runtime`):** Least-privilege `NOBYPASSRLS` role used by the running Next.js server. `env.ts` fails closed if `DATABASE_URL` and `DATABASE_DIRECT_URL` share the same database credential.
- **Migration order:**
  1. `drizzle/0000_*` — core P0 schema
  2. `drizzle/0001_*` — `app_runtime`, `ENABLE + FORCE RLS`, column-specific `ON DELETE SET NULL`
  3. `drizzle/0002_wp4c_lists_tags_sticky_notes.sql` — lists, tags, task_tags, sticky_notes + RLS
  4. `drizzle/0003_wp5_auth_and_rate_limits.sql` — `auth_users`, `auth_sessions`, `rate_limit_windows` (zero grants to `PUBLIC`, `anon`, or `authenticated`)

---

## 3. Required Production Environment Variables (Names Only)

- `NODE_ENV=production`
- `APP_ENV=production`
- `STORAGE_MODE=postgres`
- `IDENTITY_MODE=session`
- `ENABLE_SYNTHETIC_IDENTITY=false`
- `AUTH_COOKIE_NAME=karya_session` (optional; default `karya_session`)
- `AUTH_SESSION_TTL_DAYS=14` (optional; bounded 1–90)
- `RATE_LIMIT_STORE=postgres` (optional; default `memory` per-process)
- `DATABASE_URL` (pooled `:6543`, `app_runtime` role)
- `DB_SSL_CA_CERT_PATH=./certs/prod-ca-2021.crt` (when using Supabase TLS CA)
- `AI_MODE=gemini` (or `mock`) + `GEMINI_API_KEY` + optional `GEMINI_MODEL`, `GEMINI_TTS_MODEL`

---

## 4. Launch Verification Checklist

1. `GET /api/health` → `200 OK`
2. `GET /api/ready` → `200 OK` (`databaseRole: "app_runtime_verified"`)
3. `GET /api/tasks` (no cookie) → `401 UNAUTHORIZED`
4. `POST /api/auth/signup` → `201 Created` with `HttpOnly; SameSite=Lax; Secure` cookie
5. `POST /api/tasks` with `Origin: https://evil.example` → `403 FORBIDDEN`
6. Two-user isolation: User B requesting User A's task ID → `404 NOT_FOUND`
7. `POST /api/auth/logout` → `200 OK`, cookie cleared, subsequent `/api/tasks` → `401 UNAUTHORIZED`

---

## 5. Rollback Procedure

1. Roll back the Next.js deployment to the previous verified artifact/commit.
2. Migrations `0000`–`0003` are strictly additive/forward-only, so the previous version remains schema-compatible.
3. If an incident affects active sessions, revoke affected rows in `auth_sessions` (`UPDATE auth_sessions SET revoked_at = now() WHERE revoked_at IS NULL;`).
4. Verify `/api/health` and `/api/ready` return `200 OK` before reopening traffic.
