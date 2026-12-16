# Database Test Strategy & Acceptance Thresholds (`WP-2A`)
## TO-DO — Phase 2 PostgreSQL Verification Matrix

**Project:** TO-DO *(temporary project name; official application name pending Product Owner decision)*  
**Work Package:** Phase 2 — `WP-2A` (Aligned with [TESTING_STRATEGY.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/TESTING_STRATEGY.md) §3.4, §3.9, §3.10)  
**Date:** `2026-12-16`

---

## 1. Dual-Suite Execution Model

| Suite Command | Backing Persistence | Network / DB Dependency | Purpose |
|---|---|---|---|
| `npm run check` | `InMemoryStore` + `MockLanguageModel` | Zero external DB or network | Static checks (`tsc`, `eslint`, `prettier`) + fast deterministic Phase 1 unit/API/agent/eval tests |
| `npm run test:db` | `Drizzle*` + `DrizzleUnitOfWork` | Dedicated isolated Supabase test DB (`DATABASE_URL_TEST` / `DATABASE_DIRECT_URL_TEST`) | Real PostgreSQL schema, migration, parity, transaction, RLS, concurrency, failure-injection, and Phase 1 regression tests |

**Hard Safety Rule:** `npm run test:db` must fail closed if `DATABASE_URL_TEST` is missing, malformed, or pointed at a non-test environment. Never run SQLite-only substitutes for PostgreSQL verification, and never run destructive tests against development, staging, or production databases.

---

## 2. Measurable Acceptance Thresholds

1. **`npm run check`:** Exit `0` (`0` TypeScript errors, `0` ESLint errors/warnings, `100%` Prettier compliance across explicit allowlist, `100%` offline suite pass, `0` skipped).
2. **`npm run test:db`:** `100%` pass rate across all PostgreSQL suites (`0` failures, `0` skipped).
3. **Code Coverage (New Phase 2 `src/repositories/drizzle/`, `src/services/postgres-runtime.ts`, `src/infrastructure/env.ts` DB extensions):**
   - `>= 95%` statements and lines.
   - `>= 90%` branches.
   - **`100%` critical branch coverage** on RLS `set_config` / cross-owner guards, `ACTIVE → CLOSING → CLOSED` frame settlement, optimistic locking (`expectedVersion`), `PendingAction` expiry/single-use transitions, and `TASK_PURGE` authorization.
4. **Query Performance (`WP-2J`):** Zero unintended sequential scans on primary owner-scoped `tasks`, `conversations`, `messages`, `pending_actions`, `agent_runs`, and `tool_executions` queries verified via `EXPLAIN (ANALYZE, BUFFERS)` with measured p95 latencies recorded.

---

## 3. Work-Package Verification Matrix (`WP-2B`–`WP-2J`)

### 3.1 `WP-2B` — Foundation & Environment Safety
- `parseEnv` accepts `STORAGE_MODE=memory` without DB vars; `STORAGE_MODE=postgres` fails closed when `DATABASE_URL` is missing/invalid.
- Secret-safe error messages (zero leaked passwords/URLs in errors or logger output).
- Bounded pool config, statement timeout, `pg` version check (`>= 150000`), and clean pool teardown (`pool.end()`).
- ESLint import boundaries block `drizzle-orm` / `pg` outside `src/repositories/drizzle/**` and `drizzle.config.ts`.

### 3.2 `WP-2C` & `WP-2D` — Schema, Migrations & Introspection
- `server_version_num >= 150000` assertion passes.
- Clean from-scratch migration (`0 -> head`) and `drizzle-kit check` pass with zero drift.
- Catalog verification (`pg_constraint`, `pg_indexes`, `pg_class`, `pg_roles`): all 7 enums, 6 tables, `CHECK` constraints, composite `ON DELETE SET NULL (parent_task_id)` and `(conversation_id)` FKs, `messages_client_req_idempotency_uq`, `relforcerowsecurity = true`, and `app_runtime` `rolbypassrls = false`.
- Test-DB compensating rollback and clean re-apply (`up -> down -> up`).

### 3.3 `WP-2E` — Repository Contract Parity (`InMemory*` vs `Drizzle*`)
Shared parameterized behavioral suite executed identically against `InMemory*` and `Drizzle*` repositories:
- `TaskRepository`: all 6 views (`inbox`, `today`, `upcoming`, `all`, `completed`, `trash`), IANA DST boundaries, `excludeCompleted`, all 5 `sortBy` fields (`NULLS LAST` on `dueAt` for `asc`/`desc`, `LOWER(title)`, `priority` rank, `id ASC` tie-breaker), cursor pagination, `expectedVersion` conflict (`409`), soft-delete/restore, `TASK_PURGE` checks, and non-UUID lookup safety (`"missing-id"` -> `null`, not `500`).
- `ConversationRepository`: cursor pagination, `appendMessage` `clientRequestId` deduplication, monotonic `conversations.updated_at`, bounded chronological `listMessages`.
- `PendingActionRepository`: `create`, `findById`, atomic `consumeAndConfirm` / `cancel` with persisted `EXPIRED` + `resolvedAt` (`C-2`).
- `AgentRunRepository`: `RUNNING` -> terminal transitions (`stepCount <= maxSteps`), ordered `ToolExecutionTrace`, pre-write redaction.

### 3.4 `WP-2F` — Unit of Work, Nested `SAVEPOINT`s & Frame Settlement (`ACTIVE → CLOSING → CLOSED`)
- Root commit and root rollback (`ConfirmationService` `C-7` atomic `CONFIRMED -> PENDING` rollback; `C-2` persisted `EXPIRED`).
- Nested commit (`depth = 0 -> 1 -> 2`) and inner rollback with outer transaction continuing cleanly (zero `25P02` aborted-tx errors).
- Repository calls inside `ChildFrame` using `ChildFrame.opMutex` (no parent deadlock, including `Promise.all` reads inside nested frame).
- Concurrent nested transactions (`Promise.all([uow.runInTransaction(A), uow.runInTransaction(B)])`) serialize cleanly (`sp_1` before `sp_2`) with zero savepoint corruption.
- Cross-owner access inside root/nested transaction throws `ForbiddenError` before SQL; nested rollback restores `root.boundOwnerId`.
- **Mandatory Shutdown & Quiescence Tests:**
  - Unawaited repository op finishing before child closure (`hadDanglingOpsAtClose` forces rollback).
  - Queued repository op woken on child `CLOSING` rejects with `ConflictError` without issuing SQL.
  - Late repository op starting after child enters `CLOSING` / `CLOSED` rejects immediately.
  - Operation failure during child shutdown (non-transport SQL error & connection loss) settles cleanly and preserves `workError`.
  - Zero SQL execution after `RELEASE SAVEPOINT` or `ROLLBACK TO SAVEPOINT` (already-running SQL awaited to wire completion).
  - Parent transaction (and sibling nested tx) resumes **only after** `ChildFrame` is 100% quiescent.
  - Unawaited root operations force root rollback, execute zero SQL post-rollback, and delay `client.release()` until all root ops settle; broken connections dispose via `client.release(true)`.
  - Non-transactional reads enforce RLS; `/api/ready` executes bounded `SELECT 1` in `postgres` mode.

### 3.5 `WP-2G` — RLS, Roles & Tenant Isolation (Under `app_runtime`)
- `rolbypassrls = false` and `anon`/`authenticated` `REVOKE ALL` verified.
- Missing or empty `app.current_owner_id` fails closed (`0` rows on `SELECT`; `42501` on `INSERT`/`UPDATE`/`DELETE`).
- Independent Owner A vs Owner B probes reject cross-owner reads, updates, deletes, `appendMessage`, `parentTaskId`, and `pending_actions` references at both service and raw SQL/RLS layers.
- Pooled connection reuse across interleaved Owner A / Owner B requests leaks zero identity.

### 3.6 `WP-2H` — Real Parallel Concurrency & Integrity
- Parallel `Promise.all` `update` / `complete` / `reopen` with identical `expectedVersion` -> 1 succeeds, others return `409 CONFLICT`.
- Parallel `ConfirmationService.confirm` / `cancel` / expiry races -> single-use guarantee enforced atomically.
- Parallel `appendMessage` with identical `clientRequestId` -> exactly 1 row persisted via partial unique index.
- `TASK_PURGE` safety: active rejected, unconfirmed rejected, wrong owner/type/resource/status rejected, valid purge deletes task while preserving `CONFIRMED` `pending_actions` row, sets child `parent_task_id = NULL` **with `owner_id` intact**, and conversation deletion sets `pending_actions.conversation_id = NULL` **with `owner_id` intact**.

### 3.7 `WP-2I` & `WP-2J` — Failure Injection, Regression & Query Plans
- Simulated connection loss, pool exhaustion, query timeout, rollback failure, savepoint failure, and trace-write failure (`ExecutionTraceService` never masks primary success; no secrets in logs).
- Full Phase 1 API/service/agent/eval regression suite executed against `createPostgresServicesRuntime()`.
- `EXPLAIN (ANALYZE, BUFFERS)` query-plan capture and latency report in `WP-2J`.
