# Phase 2 Final Acceptance Report — Database Development Audit (`WP-2A`–`WP-2J`)

- **Project:** TO-DO *(temporary name; official name pending Product Owner approval)*
- **Repository:** `/Users/apple/Documents/Projects/TO-DO_Agent`
- **Git Baseline:** `main` at `e0414c99320c0f399bc5c6c85e0da3f6c3154787` (`WP-2A`–`WP-2E` committed; `WP-2F`–`WP-2J` completed & PO-accepted in working tree; zero commits/pushes)
- **Date:** 2026-12-17
- **Product Owner Decision:** **ALL TEN WORK PACKAGES (`WP-2A` THROUGH `WP-2J`) FORMALLY ACCEPTED**
- **Formal Closure Status:** **`PHASE 2 STATUS: COMPLETE — WITH OUTSTANDING TECHNICAL DEBT`**

---

## A. Executive Summary

1. **Phase 2 Objectives & Scope Delivered:** Replaced the ephemeral Phase 1 in-memory persistence layer with a persistent **Supabase PostgreSQL (`17.12`) + Drizzle ORM (`0.45.4`) + Drizzle Kit (`0.31.11`)** database layer while preserving every Phase 1 domain model, shared application service contract, agent/orchestrator boundary, 15 HTTP API endpoints, deterministic mock model (`OD-009`, `AI_MODE=mock`), and fail-closed identity control (`OD-006`).
2. **Overall Completion & Product Owner Acceptance:** All ten authorized work packages (**WP-2A through WP-2J**) have been delivered, verified, and formally **ACCEPTED** by the Product Owner on `2026-12-17`.
3. **Remaining Environmental Limitations (`TR-WP2D-01`):** While all executable offline (`46/46` files, `193/193` tests) and live rolled-back PostgreSQL `17.12` (`7/7` files, `22/22` tests) suites pass cleanly with `0` committed leftover rows, `.env.test` targets the single shared `TO-DO` development Supabase project rather than four physically isolated Supabase projects (`Development`, `Automated Testing`, `Staging/Preview`, `Production`). Accordingly, `TR-WP2D-01` remains **open** as tracked Phase 4/5 technical debt, and committed multi-connection stress/scale tests are explicitly not represented as completed.
4. **Explicit Production-Readiness Distinction:** **Phase 2 completion does NOT establish production readiness.** Real authentication & session security (`OD-030`), live AI provider selection (`OD-010`), numeric SLA/cost targets (`OD-028`), security scanning & PITR operational drills (`OD-024`, `OD-029`), four-environment Supabase isolation, dedicated login role separation, and Phase 3 Frontend UI (`OD-025`–`OD-027`) remain gated on their respective future phases.

---

## B. Work Package Closure Matrix (`WP-2A`–`WP-2J`)

| Work Package | Scope | Key Deliverables & Primary Evidence | PO Acceptance Status |
|---|---|---|---|
| **WP-2A** | Database Architecture & Decision Closure | `PHASE_2_MASTER_IMPLEMENTATION_PLAN.md`, `docs/DATABASE_{ARCHITECTURE,SCHEMA,MIGRATION_STRATEGY,SECURITY_AND_RLS,TEST_STRATEGY}.md`, `OD-019`–`OD-024` (Option A) & `C-WP2A-02` in `OPEN_DECISIONS_REGISTER.md` & `ADR-011`–`ADR-017`, `WP_2A_IMPLEMENTATION_COMPLETION_REPORT.md` | **ACCEPTED** (`2026-12-16`) |
| **WP-2B** | PostgreSQL & Drizzle Foundation | `drizzle.config.ts`, `src/infrastructure/env.ts` secret-safe DB validation, `src/repositories/drizzle/client.ts` bounded pooling + version gate, ESLint `repositories-drizzle` import boundaries, `WP_2B_IMPLEMENTATION_COMPLETION_REPORT.md` | **ACCEPTED** (`2026-12-16`) |
| **WP-2C** | Physical Schema, Constraints & Indexes | `src/repositories/drizzle/schema.ts` (`6` tables, `7` enums, checks, composite FKs, `12` indexes, `POSTGRES_15_COMPOSITE_FK_UPGRADES`), `tests/unit/repositories/drizzle-schema.test.ts`, `WP_2C_IMPLEMENTATION_COMPLETION_REPORT.md` | **ACCEPTED** (`2026-12-16`) |
| **WP-2D** | Migration & Live Schema Validation | `drizzle/0000_p0_core_schema.sql`, `drizzle/0001_pg15_composite_fk_and_rls.sql`, strict CA TLS (`certs/prod-ca-2021.crt`), `tests/unit/repositories/drizzle-migrations.test.ts`, `tests/integration/postgres/migrations-and-schema.test.ts`, `WP_2D_IMPLEMENTATION_COMPLETION_REPORT.md` | **ACCEPTED** (`2026-12-16`) |
| **WP-2E** | Persistent Repository Implementations | `DrizzleTaskRepository`, `DrizzleConversationRepository`, `DrizzlePendingActionRepository`, `DrizzleAgentRunRepository`, `PostgresOwnerScope`, `STORAGE_MODE` parity (`tests/shared/repository-contract-suite.ts`), `WP_2E_IMPLEMENTATION_COMPLETION_REPORT.md` | **ACCEPTED** (`2026-12-16`) |
| **WP-2F** | Unit of Work & Transaction Integration | `src/repositories/drizzle/drizzle-unit-of-work.ts` (`ACTIVE→CLOSING→CLOSED`, per-frame `opMutex`, `inFlightOps` draining, nested savepoints, lazy `ownerId`), `pg-helpers.ts`, `createPostgresServicesRuntime()`, `/api/ready`, `unit-of-work-and-services.test.ts`, `WP_2F_IMPLEMENTATION_COMPLETION_REPORT.md` | **ACCEPTED** (`2026-12-17`) |
| **WP-2G** | RLS, Database Security & Tenant Isolation | `tests/integration/postgres/rls-and-tenant-isolation.test.ts` (live catalog, `app_runtime` `NOBYPASSRLS`, zero `anon`/`authenticated`/`PUBLIC` grants, GUC pool reset, missing/empty GUC blocking, direct SQL + Service two-owner isolation), `docs/DATABASE_SECURITY_AND_RLS.md` threat model, `WP_2G_IMPLEMENTATION_COMPLETION_REPORT.md` | **ACCEPTED** (`2026-12-17`) |
| **WP-2H** | Concurrency, Consistency & Data Integrity | `tests/unit/repositories/concurrency-and-integrity.test.ts` (`expectedVersion`, `PendingAction`, `clientRequestId` parallel races), `tests/integration/postgres/concurrency-and-integrity.test.ts` (live PG `17.12` rolled-back integrity, `TASK_PURGE`, PG15+ column-specific `SET NULL`); committed multi-conn races tracked as `TR-WP2D-01`, `WP_2H_IMPLEMENTATION_COMPLETION_REPORT.md` | **ACCEPTED** (`2026-12-17`) |
| **WP-2I** | Database Integration & Regression Testing | `src/app/api/_lib/runtime.ts` DI extension, `tests/unit/repositories/failure-injection.test.ts`, `tests/integration/postgres/phase1-regression-pg.test.ts` (live PG `17.12` HTTP/SSE/Trace regression), `WP_2I_IMPLEMENTATION_COMPLETION_REPORT.md` | **ACCEPTED** (`2026-12-17`) |
| **WP-2J** | Performance, Reliability & Final Acceptance Audit | `tests/integration/postgres/query-plans-and-latency.test.ts` (`EXPLAIN ANALYZE, BUFFERS` + pooler RTT latencies), reconciled docs (`RTM`, `progress.md`, `technical_debt.md`), **`PHASE_2_FINAL_ACCEPTANCE_REPORT.md`** | **ACCEPTED** (`2026-12-17`) |

---

## C. Architecture & Database Completion Verification

All architectural and schema invariants from `OD-019`–`OD-024`, `C-WP2A-02`, and `ADR-011`–`ADR-017` are implemented and verified in source control and on Supabase PostgreSQL `17.12`:

1. **Six Approved P0 Tables Only:** `tasks`, `conversations`, `messages`, `pending_actions`, `agent_runs`, `tool_executions`. Zero deferred P1 tables or `idempotency_records` exist.
2. **Seven PostgreSQL Enums:** `task_status`, `task_priority`, `message_role`, `pending_action_type`, `pending_action_status`, `agent_run_status`, `tool_execution_status` synchronized verbatim with Phase 1 domain constants.
3. **Constraints, Relationships & Indexes:**
   - All domain `CHECK` rules enforced at PostgreSQL level (`owner_id` regex, self-parenting `parent_task_id <> id`, schedule order, `COMPLETED`/`completed_at` consistency, `version >= 1`, `PENDING`/`resolved_at` consistency, JSONB shapes, non-empty trimmed titles).
   - Composite `UNIQUE (owner_id, id)` targets on `tasks`, `conversations`, and `agent_runs` paired with composite owner-scoped FKs across child references.
   - **PostgreSQL 15+ Column-Specific `ON DELETE SET NULL`:** Verified in `0001_pg15_composite_fk_and_rls.sql` and live PG behavior for `tasks_parent_same_owner_fk` (`ON DELETE SET NULL ("parent_task_id")`) and `pending_actions_conversation_same_owner_fk` (`ON DELETE SET NULL ("conversation_id")`), preserving `NOT NULL owner_id`.
   - **Non-Cascading Audit Proof:** `pending_actions.resource_id` retains `CONFIRMED` purge proof after `TASK_PURGE` deletes target task rows.
   - All `12` explicit non-PK B-tree / partial indexes (including `messages_client_req_idempotency_uq` and `NULLS LAST` due-date indexes) verified in `pg_indexes`.
4. **Migrations & Drizzle Drift:** `0000_p0_core_schema.sql` and `0001_pg15_composite_fk_and_rls.sql` are reproducible, forward-only, guarded by `server_version_num >= 150000`, and match `src/repositories/drizzle/schema.ts` with `0` Drizzle Kit drift.
5. **Repositories, Unit of Work & Runtime Isolation:**
   - All four `Drizzle*Repository` classes satisfy Phase 1 repository contracts with `100%` contract parity (`tests/shared/repository-contract-suite.ts`).
   - `DrizzleUnitOfWork` preserves `UnitOfWork.runInTransaction<T>(work)` via `AsyncLocalStorage`, `"ACTIVE" → "CLOSING" → "CLOSED"` lifecycle, per-frame `opMutex` single-active-leaf savepoint serialization, `inFlightOps` quiescence draining, dangling-op `ROLLBACK`, lazy `ownerId` binding/restoration, and `client.release(true)` broken-socket disposal.
   - `STORAGE_MODE=memory` preserves Phase 1 deterministic offline behavior; `STORAGE_MODE=postgres` activates Drizzle/PostgreSQL and `/api/ready` checks (`SELECT 1`, PG `>= 15`, `app_runtime` role check).
6. **Security, `app_runtime` `NOBYPASSRLS` & `FORCE RLS`:**
   - Runtime queries execute strictly under `SET LOCAL ROLE "app_runtime"` (`rolsuper = false`, `rolbypassrls = false`, `rolcanlogin = false`, `USAGE` only on `public`, `24` table privileges restricted to the 6 P0 tables) + transaction-local `set_config('app.current_owner_id', ownerId, true)`.
   - `anon`, `authenticated`, and `PUBLIC` hold `0` grants on all 6 P0 tables; `FORCE ROW LEVEL SECURITY` fails closed on `NULL`/`""`/`"   "` owner contexts; cross-owner SQL and Service operations reject deterministically under documented trusted-runtime boundaries ([DATABASE_SECURITY_AND_RLS.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/DATABASE_SECURITY_AND_RLS.md) §5).
7. **Concurrency, Idempotency & Confirmation Integrity:** Optimistic `expectedVersion` (`409 ConflictError`), single-use `PendingAction` transitions (`CONFIRMED`/`CANCELLED`/`EXPIRED`), `C-2`/`C-7` persistence, and `clientRequestId` partial-unique idempotency verified offline and in live rolled-back PostgreSQL transactions.

---

## D. Final Verification Evidence

Re-verified cleanly against the final repository state on `2026-12-17`:

| Gate | Command | Exit Code | Exact Observed Result |
|---|---|---:|---|
| Static, Format, Boundaries & Offline Suite | `npm run check` | `0` | `tsc --noEmit` (`0` errors), `eslint .` (`0` errors/warnings, import boundaries enforced), `prettier --check` clean; Vitest offline: **46/46 files**, **193/193 tests** (`0` failed, `0` skipped) |
| Coverage Audit | `npm run test:coverage` | `0` | **46/46 files**, **193/193 tests**: All files **`95.83%` Stmts / `90.61%` Branch / `97.86%` Funcs / `95.92%` Lines**; `src/repositories/drizzle` **`97.94%` Stmts / `92.00%` Branch / `97.63%` Funcs / `98.28%` Lines** (`drizzle-unit-of-work.ts` **`96.73%` Stmts / `91.26%` Branch**); `src/services` **`97.78%` Stmts / `95.14%` Branch** |
| Live PostgreSQL Integration Suite | `npm run test:db` *(`BypassSandbox: true`, strict CA TLS)* | `0` | **7/7 files**, **22/22 tests** (`0` failed, `0` skipped, **`0` committed leftover rows**): `migrations-and-schema` (**5/5**), `unit-of-work-and-services` (**2/2**), `rls-and-tenant-isolation` (**4/4**), `concurrency-and-integrity` (**2/2**), `phase1-regression-pg` (**2/2**), `repositories-contract-parity` (**6/6**), `query-plans-and-latency` (**1/1**) |
| Drizzle Schema Consistency | `npx drizzle-kit check` | `0` | `Everything's fine` |
| Next.js Route Type Generation | `npx next typegen` | `0` | `✓ Types generated successfully` |
| Dependency Integrity | `npm ls --all --depth=0` | `0` | Exact pinned packages intact (`drizzle-orm@0.45.4`, `drizzle-kit@0.31.11`, `pg@8.23.1`, `@types/pg@8.23.1`, zero unapproved packages) |
| Shared-DB Safety & Secret Audit | Manual & Automated | `PASS` | Zero `.env*` inspection/exposure; zero schema drops/truncates; `0` committed test fixtures on shared `TO-DO` Supabase DB |

---

## E. Outstanding Technical Debt (`TR-WP2D-01` & Closure Debt Register)

Per Product Owner closure governance, the following technical debt items are **explicitly preserved** in [technical_debt.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/technical_debt.md) and **not** marked completed:

### 1. Four Physically Isolated Supabase Environments (`TR-WP2D-01`)
- **Description:** Architecture requires separate `Development`, `Automated Testing`, `Staging/Preview`, and `Production` Supabase projects. Currently `.env.test` points at the single `TO-DO` development Supabase project (`0` committed test rows).
- **Why Outstanding:** Product Owner deferred creating additional Supabase projects / Pro tier upgrades during Phase 2 (`shared TO-DO project`).
- **Security / Operational Impact:** Shared infrastructure prevents destructive reset testing and risks environment coupling if not separated prior to CI automation and deployment.
- **Required Resolution:** Provision isolated Supabase projects (or isolated PG 15+ CI instance) for `Automated Testing`, `Staging/Preview`, and `Production` with disjoint credentials.
- **Release Gate:** Phase 4 (CI Integration / Staging) and Phase 5 (Production).
- **Blocking Impact:** Does **NOT** block Phase 3 frontend development; **blocks** isolated automated CI DB tests, staging validation, and production deployment.

### 2. Dedicated `app_migrator` and `app_runtime` Login-Role Separation (`WP-2G` Finding)
- **Description:** Runtime queries currently enforce least privilege via `SET LOCAL ROLE "app_runtime"` (`NOLOGIN`, `NOBYPASSRLS`) per transaction, while migrations and runtime pool connections on the shared `TO-DO` Supabase project do not connect with two distinct PostgreSQL login roles (`app_migrator` vs dedicated `app_runtime` login).
- **Why Outstanding:** Modifying cluster-level Supabase login roles or creating dedicated login credentials on the shared project was held out of Phase 2 scope to avoid altering shared project auth config.
- **Security / Operational Impact:** Under the Supabase connection string sharing owner credentials before `SET LOCAL ROLE`, a compromised process outside `DrizzleUnitOfWork` could retain elevated role capabilities (mitigated inside `DrizzleUnitOfWork` via unconditional `SET LOCAL ROLE "app_runtime"`, documented in [DATABASE_SECURITY_AND_RLS.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/DATABASE_SECURITY_AND_RLS.md) §5).
- **Required Resolution:** Provision separate `app_migrator` (DDL only, `DATABASE_DIRECT_URL`) and `app_runtime` login (`NOBYPASSRLS`, `DATABASE_URL`) credentials in Staging and Production.
- **Release Gate:** Phase 4 (Staging hardening) and Phase 5 (Production).
- **Blocking Impact:** Does **NOT** block Phase 3 frontend development; **blocks** staging security sign-off and production deployment.

### 3. Committed Multi-Connection Concurrency & Transaction-Pooling Stress Tests (`TR-WP2D-01`)
- **Description:** Cross-connection live PostgreSQL tests that commit persistent fixture rows and race concurrent `expectedVersion` updates, `PendingAction` confirm/cancel transitions, `clientRequestId` conflict inserts, and multi-session PgBouncer pool-context isolation have not been run across independent committed connections.
- **Why Outstanding:** Shared development Supabase project rules strictly forbid leaving committed test data or running destructive teardown against the shared database. *(Offline parallel race tests and single-session rolled-back PostgreSQL tests passed `100%`.)*
- **Security / Operational Impact:** Pool-level concurrency races under real concurrent PgBouncer backends remain inferred from single-session PG savepoints + unit simulations rather than multi-session live execution.
- **Required Resolution:** Execute committed cross-connection race & PgBouncer stress suite against an isolated PostgreSQL 15+ test database.
- **Release Gate:** Phase 4 (`Isolated Integration Gate` & Pre-Staging).
- **Blocking Impact:** Does **NOT** block Phase 3 frontend development; **blocks** full Phase 4 integration closure and production deployment.

### 4. Committed Multi-Tenant Scale Benchmarks (`WP-2J` Finding)
- **Description:** High-volume committed multi-tenant table population (`10k+` rows across tables with fresh background autovacuum/`ANALYZE` statistics) for index-plan and pool-saturation verification remains unexecuted.
- **Why Outstanding:** Committed bulk fixture insertion and `ANALYZE` on shared tables were excluded to avoid polluting shared development database pages/statistics.
- **Security / Operational Impact:** On small rolled-back fixtures (`1–20` rows in `pending_actions` / `tool_executions`), PostgreSQL's planner naturally picked `Seq Scan` rather than index scans; large-table index selectivity needs confirmation under production-like row volumes.
- **Required Resolution:** Run seeded `EXPLAIN (ANALYZE, BUFFERS)` and pool-concurrency benchmarks on an isolated Staging/Test PostgreSQL database.
- **Release Gate:** Phase 4 (`OD-028` Performance Validation) and Phase 5.
- **Blocking Impact:** Does **NOT** block Phase 3 frontend development; **blocks** `OD-028` sign-off and production release.

### 5. Remote Supabase Pooler Multi-Statement Round-Trip Latency (`WP-2J` Finding)
- **Description:** End-to-end standalone Drizzle repository calls from local development to remote Supabase (`ap-northeast-2`) exhibited p50 round-trip latencies of **`~712–883 ms`**, despite sub-`2.2 ms` PostgreSQL server-side execution times.
- **Why Outstanding:** Caused by physical internet RTT across serial SQL statements per standalone operation (`BEGIN` -> `SET LOCAL ROLE` -> `set_config` -> query/count -> `COMMIT`), compounded by geographically remote dev execution rather than co-located Vercel/Supabase deployment.
- **Security / Operational Impact:** Noticeable user-perceived latency if app servers are not co-located in the same region as Supabase or if high-frequency routes issue many unbatched standalone repository calls.
- **Required Resolution:** Deploy Next.js API compute in the same cloud region as Supabase, batch related service operations inside explicit `DrizzleUnitOfWork.runInTransaction(...)` blocks to amortize `BEGIN`/`ROLE`/`set_config`, and validate against `OD-028` numeric API p95 SLOs.
- **Release Gate:** Phase 4 (`OD-028` Performance Tuning) and Phase 5 (Deployment Topology).
- **Blocking Impact:** Does **NOT** block Phase 3 frontend development; **blocks** `OD-028` latency compliance and production launch.

---

## F. Performance Findings (`WP-2J`)

Executed live on Supabase PostgreSQL `17.12` inside a single rolled-back transaction (`350` synthetic tasks across `2` owners, `60` messages, `20` tool executions, `0` committed leftover rows) via [query-plans-and-latency.test.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/tests/integration/postgres/query-plans-and-latency.test.ts):

### 1. Server-Side PostgreSQL Query Execution (`EXPLAIN (ANALYZE, BUFFERS)` Under `app_runtime` RLS)
All `12` designed non-PK indexes exist in `pg_indexes`. Server-side PostgreSQL execution times were consistently **0.052 ms – 2.108 ms**:

| Query Path | Server Execution (ms) | Planning (ms) | Rows | Plan Nodes |
|---|---:|---:|---:|---|
| `tasks_inbox` | `0.456` | `0.194` | `20` | `Limit -> Sort -> Result -> Index Scan(tasks_due_desc_idx)` |
| `tasks_today` | `0.102` | `0.164` | `20` | `Limit -> Result -> Index Scan(tasks_due_asc_idx)` |
| `tasks_upcoming` | `0.095` | `0.153` | `20` | `Limit -> Result -> Index Scan(tasks_due_asc_idx)` |
| `tasks_completed` | `0.370` | `0.186` | `20` | `Limit -> Sort -> Result -> Index Scan(tasks_due_desc_idx)` |
| `tasks_trash` | `0.260` | `0.142` | `20` | `Limit -> Sort -> Result -> Index Scan(tasks_owner_id_id_uq)` |
| `tasks_search_sort` | `2.108` | `0.166` | `20` | `Limit -> Result -> Index Scan(tasks_due_asc_idx)` |
| `messages_bounded_30` | `0.085` | `0.131` | `30` | `Limit -> Result -> Index Scan(messages_owner_conv_created_idx)` |
| `messages_client_request_dedupe` | `0.052` | `0.126` | `1` | `Limit -> Result -> Index Scan(messages_client_req_idempotency_uq)` |
| `pending_actions_expiry_lookup` | `0.065` | `0.136` | `1` | `Limit -> Sort -> Result -> Seq Scan` *(1 single-page fixture row)* |
| `tool_executions_trace_history` | `0.080` | `0.114` | `20` | `Sort -> Result -> Seq Scan` *(20 single-page fixture rows)* |

### 2. Full Client Round-Trip Repository Latency Over Remote Supabase Pooler (`5` Samples / Path)
- `listInbox`: **p50 `862.61 ms`**, p95 `892.59 ms`, max `892.59 ms`
- `listToday`: **p50 `839.62 ms`**, p95 `899.28 ms`, max `899.28 ms`
- `listSearch`: **p50 `882.84 ms`**, p95 `909.00 ms`, max `909.00 ms`
- `listConversationMessages`: **p50 `842.14 ms`**, p95 `894.20 ms`, max `894.20 ms`
- `findPendingAction`: **p50 `711.66 ms`**, p95 `792.61 ms`, max `792.61 ms`
- `listToolExecutions`: **p50 `843.59 ms`**, p95 `906.69 ms`, max `906.69 ms`

**Important Distinction:** Server-side SQL execution inside PostgreSQL is sub-`2.2 ms`; the **`~712–883 ms` p50** measurements reflect full client-to-Supabase WAN round-trip latency across serial transaction statements per unbatched operation. Future Phase 4/5 mitigation includes regional compute-DB co-location, `runInTransaction` grouping of multi-query workflows, and scale testing once `OD-028` numeric budgets are approved.

---

## G. Phase 2 Closure Declaration & Phase 3 Governance Gate

**`PHASE 2 STATUS: COMPLETE — WITH OUTSTANDING TECHNICAL DEBT`**

- All ten Phase 2 work packages (`WP-2A` through `WP-2J`) have been implemented within the approved scope and formally **accepted** by the Product Owner (`2026-12-17`).
- All available offline (`193/193`) and live rolled-back PostgreSQL `17.12` (`22/22`) verification evidence has been recorded accurately.
- `TR-WP2D-01` remains open and documented; four-environment isolation, dedicated cluster login separation, committed multi-connection stress tests, and committed scale benchmarks are explicitly preserved as outstanding technical debt rather than claimed complete.
- Phase 2 completion does **not** establish production readiness.
- **Phase 3 Gate:** Phase 3 implementation (`src/components/`, UI pages, animations, audio/haptics) has **NOT started**. Existing design decisions and open decisions `OD-025` through `OD-027` are preserved untouched pending separate Product Owner authorization to begin Phase 3 planning/design preparation.

---

## H. Git State & Secret Hygiene

- **Git Branch & HEAD:** `main` at `e0414c99320c0f399bc5c6c85e0da3f6c3154787` (zero commits, pushes, branch switches, or history rewrites).
- **Secret Hygiene:** Zero `.env*` files inspected, read, printed, or modified; zero credentials/connection strings exposed; strict TLS (`rejectUnauthorized: true`) preserved.
