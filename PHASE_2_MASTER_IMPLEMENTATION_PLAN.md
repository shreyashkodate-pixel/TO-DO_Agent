# PHASE 2 MASTER IMPLEMENTATION PLAN
## TO-DO — Database Development (Supabase PostgreSQL + Drizzle ORM + Drizzle Kit)

**Project:** TO-DO *(temporary project name; official application name pending Product Owner decision)*  
**Repository:** `/Users/apple/Documents/Projects/TO-DO_Agent`  
**Phase:** Phase 2 — Database Development  
**Mode:** **`PHASE 2 STATUS: COMPLETE — WITH OUTSTANDING TECHNICAL DEBT` (`WP-2A`–`WP-2J` Formally Accepted by Product Owner `2026-12-17`) | Phase 3 Not Started (Gated)**  
**Date:** `2026-12-17`  
**Verified Baseline:** `main...origin/main` at `ad23b6ac2b63c37dd78350b974c4dcbc6ac4b67a` (Phase 1 `WP-1A`–`WP-1E` closed & accepted; uncommitted local reconciliations in `progress.md` and `technical_debt.md`)  
**Authoritative Baselines:** [README.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/README.md), [DATABASE_DESIGN.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/DATABASE_DESIGN.md), [IMPLEMENTATION_ROADMAP.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/IMPLEMENTATION_ROADMAP.md), [TESTING_STRATEGY.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/TESTING_STRATEGY.md), [API_SPECIFICATION.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/API_SPECIFICATION.md), [OPEN_DECISIONS_REGISTER.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/OPEN_DECISIONS_REGISTER.md), [ARCHITECTURE_DECISION_RECORDS.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/ARCHITECTURE_DECISION_RECORDS.md), [PHASE_1_FINAL_ACCEPTANCE_AND_CLOSURE_REPORT.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/PHASE_1_FINAL_ACCEPTANCE_AND_CLOSURE_REPORT.md)

---

## 1. Executive Summary & Scope Governance

Phase 2 replaces the ephemeral Phase 1 in-memory persistence layer (`InMemoryStore`, `InMemoryUnitOfWork`, and `InMemory*Repository`) with a production-oriented **Supabase PostgreSQL + Drizzle ORM + Drizzle Kit** persistence layer while keeping every accepted Phase 1 domain invariant, shared application service rule, agent/orchestrator boundary, API contract, and fail-closed security guarantee intact.

**Strict Phase 2 Boundaries:**
- **In Scope:** Database architecture, decision closure (`OD-019`–`OD-024`), PostgreSQL/Drizzle foundation, P0 physical schema & constraints, Drizzle Kit migrations, persistent Drizzle repositories & `UnitOfWork`, Supabase Row-Level Security (RLS) & role separation, concurrency/integrity guarantees, PostgreSQL integration/security/regression tests, and Phase 2 acceptance documentation.
- **Strictly Out of Scope (Not Authorized):** Frontend UI (`src/components/`, pages), production authentication/sessions (Phase 5), live LLM provider SDKs (`OD-010` remains `OPEN`), and deferred P1 business modules (`OD-001`, `OD-011`–`OD-016` — unless explicitly authorized by the Product Owner during decision closure).
- **Operational Readiness Honesty:** Passing Phase 2 integrates durable PostgreSQL persistence into the backend, but **does not make the application production-ready** until Phase 3 (Frontend), Phase 4 (Integration/Perf/Security Release Validation), Phase 5 (Real Auth & Prod Hardening), and `OD-010` (Live LLM Provider) are completed.

---

## 2. Current Architecture Assessment

Direct inspection of `/Users/apple/Documents/Projects/TO-DO_Agent` establishes the exact Phase 1 contracts, boundaries, and integration seams that Phase 2 must satisfy without breaking existing behavior:

### 2.1 Accepted Layered Architecture & ESLint Enforcement
- **12-Layer Boundary Matrix (`eslint.config.mjs`):**
  - `src/domain/` (`8` files) and `src/repositories/` (`10` files: `5` contracts + `5` in-memory adapters) are pure TypeScript and Zod-free.
  - `src/services/` (`6` files: `TaskService`, `ConversationService`, `ConfirmationService`, `ExecutionTraceService`, `service-context.ts`, `in-memory-runtime.ts`) is the single source of business logic consumed identically by `src/app/api/**` and `src/agent/tools/**`.
  - `src/agent/{models,tools,agents,orchestrator}/` (`16` files) and `src/app/api/**` (`17` files) are **strictly forbidden** from importing `src/repositories/**` or database packages.
  - **Critical Tooling Discovery (`eslint.config.mjs` lines 6–14, 134–144, 300–400):** `FORBIDDEN_DB_PACKAGES` (`drizzle-orm`, `drizzle-kit`, `@supabase/*`, `pg`) is currently disallowed across **all** `src/**/*.{ts,tsx}` files, and `boundaries/no-unknown-files` is set to `error`. In `WP-2B`, ESLint must be updated surgically to permit `drizzle-orm` and `pg` **exclusively** inside the new Drizzle repository/database sub-layer (e.g., `src/repositories/drizzle/**` or a registered `db` sub-layer under `src/repositories/`), while keeping `FORBIDDEN_DB_PACKAGES` strictly blocked in `domain`, `validation`, `lib`, `infrastructure`, `services`, `agent-*`, `app-api`, and `components`.
- **Prettier Explicit Allowlist (`package.json`):** `format:check` enumerates `114` explicit files (`70` `.ts` source + `37` `.ts` test + `7` root/config files). Every new Phase 2 source, schema, config, and test file must be appended explicitly to `format:check` (never using unguarded globs over `docs/` or `generated/`).

### 2.2 Existing Repository & Transaction Contracts (`src/repositories/`)
1. **`UnitOfWork` (`src/repositories/unit-of-work.ts`):**
   ```ts
   export interface UnitOfWork {
     runInTransaction<T>(work: () => Promise<T>): Promise<T>;
   }
   ```
   - Services (`TaskService`, `ConversationService`, `ConfirmationService`, `ExecutionTraceService`) call `this.unitOfWork.runInTransaction(async () => ...)` **without passing a transaction handle or `ownerId` into `UnitOfWork`**.
   - Therefore, the Phase 2 `DrizzleUnitOfWork` preserves `UnitOfWork.runInTransaction<T>(work)` unchanged and propagates the active PostgreSQL transaction client, per-frame serialization mutex, monotonic `SAVEPOINT` stack, and **lazily bound `ownerId` RLS context** via `AsyncLocalStorage`, eliminating reentrant deadlocks and savepoint interleaving while enforcing strict single-owner scope per transaction (detailed in §6.2).
2. **`TaskRepository` (`src/repositories/task-repository.ts`):**
   - `create`, `findById(ownerId, taskId, { includeDeleted })`, `list(ownerId, query)`, `update(ownerId, taskId, patch, { expectedVersion })`, `softDelete`, `restore`, `purge(ownerId, taskId, { confirmedActionId })`.
   - **Exact Behavioral Parity Requirements Observed in `InMemoryTaskRepository`:**
     - `list()` view filters (`inbox`, `today`, `upcoming`, `all`, `completed`, `trash`) use IANA timezone day/7-day boundaries from `src/lib/date-time.ts` (`getTimezoneDayRange`, `getUpcomingRange`).
     - Sorting supports `createdAt`, `updatedAt`, `dueAt`, `priority` (`LOW=1 < MEDIUM=2 < HIGH=3 < URGENT=4`), and case-insensitive `title` (`LOWER(title)`), with **`NULLS LAST`** on `dueAt` regardless of `asc`/`desc` and ascending `id` as deterministic tie-breaker (`cursor` encodes `{ v: 1, sortBy, sortOrder, lastSortValue, lastId }`).
     - `purge()` strictly checks that the task is already soft-deleted (`deletedAt !== null`) and that `confirmedActionId` references an owned `PendingAction` with `actionType === "TASK_PURGE"`, `resourceType === "task"`, `resourceId === taskId`, and `status === "CONFIRMED"`.
3. **`ConversationRepository` (`src/repositories/conversation-repository.ts`):**
   - Cursor pagination over `(updatedAt DESC, id ASC)` for `listConversations`.
   - `appendMessage` performs idempotent deduplication on `(ownerId, conversationId, clientRequestId, role)` when `clientRequestId !== null` and advances `conversations.updatedAt` monotonically (`GREATEST`).
   - `listMessages` returns the newest `min(limit, 30)` messages ordered chronologically `(createdAt ASC, id ASC)`.
4. **`PendingActionRepository` (`src/repositories/pending-action-repository.ts`):**
   - `consumeAndConfirm` and `cancel` must atomically check expiry (`resolvedAt >= expiresAt`), **persist `status = 'EXPIRED'` + `resolvedAt`** inside the transaction when overdue (`C-2`), and return `{ outcome: "expired", action }` (so `ConfirmationService` commits `EXPIRED` before throwing `ConflictError` outside the transaction), or transition `PENDING -> CONFIRMED/CANCELLED` atomically (`C-7`).
5. **`AgentRunRepository` (`src/repositories/agent-run-repository.ts`):**
   - Tracks `AgentRun` (`RUNNING` -> terminal `COMPLETED | PARTIAL | FAILED | CANCELLED` with `stepCount <= maxSteps`) and `ToolExecutionTrace` (`STARTED | COMPLETED | FAILED`, redacted args/result summaries).

### 2.3 Critical Type & Runtime Friction Points Identified
1. **`OwnerId` Format (`src/domain/ids.ts` & `src/infrastructure/identity-resolver.ts`):**
   - `OWNER_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/`. Phase 1 synthetic IDs (e.g., `"dev-user"`, `"owner-a"`, `"owner-b"`) are non-UUID strings. This directly drives `OD-021`.
2. **Non-UUID Lookup Strings (`src/validation/task.ts`):**
   - `boundedEntityIdSchema` allows any non-control string up to `128` chars (not just UUIDs). API/service callers passing an arbitrary string like `"missing-task"` to `findById` must receive `null` / `404 NOT_FOUND` rather than an unhandled PostgreSQL `22P02` invalid-UUID `500` error.
3. **`Task.projectId` Slot (`tests/api/tasks.api.test.ts`):**
   - Existing Phase 1 tests pass non-UUID strings (`"proj-1"`, `"proj-2"`, `"proj-slot"`) into the nullable `projectId` slot (`OD-WP1B-01`). Schema design (`OD-022`) must explicitly account for this.
4. **`PendingAction.resourceId` vs `TASK_PURGE` Lifecycle:**
   - `ConfirmationService.confirm()` marks `PendingAction` as `CONFIRMED` and then calls `taskRepository.purge()` in the same transaction. A naive `ON DELETE RESTRICT` FK from `pending_actions.resource_id -> tasks.id` would block purging; `ON DELETE CASCADE` would erase the `CONFIRMED` audit record. `pending_actions.resource_id` must therefore not cascade-delete or restrict `tasks` deletion.
5. **Runtime Composition (`src/services/in-memory-runtime.ts`, `src/app/api/_lib/runtime.ts`, `src/app/api/ready/route.ts`, `src/infrastructure/env.ts`):**
   - `createApiRuntime()` currently instantiates `createInMemoryServicesRuntime()`, and `GET /api/ready` reports `{ mode: "phase-1", checks: { config, inMemoryRuntime, modelFactory } }`. Phase 2 will introduce a PostgreSQL composition helper (`createPostgresServicesRuntime()`) and secret-safe validation in `src/infrastructure/env.ts` across the **four isolated Supabase environments** (`development`, `test`, `staging/preview`, `production`) while preserving `in-memory` mode for unit tests and offline CI.

---

## 3. Work Breakdown Structure (`WP-2A` through `WP-2J`)

Reconciled across `WP-2A`–`WP-2J` with explicit scope boundaries, inputs, deliverables, and PO approval gates after every package:

| WP | Title | Scope & Core Deliverables | Entry Gate | Exit / Verification Gate |
|---|---|---|---|---|
| **`WP-2A`** | **Database Architecture & Decision Closure** | Resolve `OD-019`–`OD-024` with PO; finalize ERD, physical table/column/index specs, RLS role architecture, migration/rollback strategy, and Phase 2 test thresholds. Author/update `DATABASE_ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `DATABASE_MIGRATION_STRATEGY.md`, `DATABASE_SECURITY_AND_RLS.md`, `DATABASE_TEST_STRATEGY.md`, `OPEN_DECISIONS_REGISTER.md`, `REQUIREMENTS_TRACEABILITY_MATRIX.md`. | PO approval of this Master Plan | PO formal sign-off on `OD-019`–`OD-024` & Phase 2 design docs |
| **`WP-2B`** | **PostgreSQL & Drizzle Foundation** | Pin and install approved DB packages (`drizzle-orm`, `pg`, `@types/pg`, `drizzle-kit`); configure `drizzle.config.ts`; update `eslint.config.mjs` to allow DB packages **only** in `src/repositories/drizzle/**`; extend `src/infrastructure/env.ts` for secret-safe 4-environment DB env checks (`DATABASE_URL`, `DATABASE_DIRECT_URL`, `DATABASE_URL_TEST`, `DATABASE_DIRECT_URL_TEST`, `STORAGE_MODE`); build pooled DB client + PostgreSQL `>= 15` version check + health probe helper. | `WP-2A` accepted | `npm run check` (`tsc`, `eslint`, `prettier`, unit tests) passes; env fail-closed tests pass without `.env` inspection |
| **`WP-2C`** | **Physical Schema, Constraints & Indexes** | Implement Drizzle `pgTable` definitions, `pgEnum`s, `CHECK` constraints, composite owner-scoped FKs (using PG 15+ column-specific `ON DELETE SET NULL (col)`), partial unique/performance indexes, and RLS SQL policy definitions matching approved `DATABASE_SCHEMA.md` & `DATABASE_SECURITY_AND_RLS.md`. | `WP-2B` accepted | Drizzle schema compiles cleanly under `tsc --noEmit`; schema parity & constraint unit tests pass |
| **`WP-2D`** | **Migration & Schema Validation** | Generate initial Drizzle Kit SQL migration(s) (`drizzle/`), append custom SQL for `CHECK` constraints, composite FKs, partial indexes, and `FORCE ROW LEVEL SECURITY` / roles; assert `server_version_num >= 150000` before applying column-specific `SET NULL`; validate clean application on isolated Supabase test DB (`DATABASE_URL_TEST`) and dedicated Supabase dev DB; validate rollback/recovery runbook. | `WP-2C` accepted | Migration apply, PG version gate, catalog introspection, constraint/index verification, and rollback/re-apply tests pass on isolated test DB |
| **`WP-2E`** | **Persistent Repository Implementations** | Implement `DrizzleTaskRepository`, `DrizzleConversationRepository`, `DrizzlePendingActionRepository`, and `DrizzleAgentRunRepository` satisfying all Phase 1 repository interfaces (`src/repositories/*.ts`), exact sorting/cursor/NULLS LAST/timezone-view parity, safe UUID pre-checks, and redacted trace persistence. | `WP-2D` accepted | Contract parity test suite passes identically against both `InMemory*` and `Drizzle*` repositories |
| **`WP-2F`** | **Unit of Work & Transaction Integration** | Implement `DrizzleUnitOfWork` using `AsyncLocalStorage` transaction propagation (`BEGIN...COMMIT`, `"ACTIVE" → "CLOSING" → "CLOSED"` frame lifecycle, per-frame `opMutex` single-active-leaf protocol, in-flight operation drain/settlement before `SAVEPOINT` release/rollback, sequentialized nested `SAVEPOINT`s, lazy-bind-once `ownerId` with rollback restoration, cross-owner rejection, non-transactional read wrapper, broken-client disposal), and `createPostgresServicesRuntime()` + `src/app/api/_lib/runtime.ts` + `/api/ready` DB readiness probe integration. | `WP-2E` accepted | Atomic commit/rollback, nested `SAVEPOINT` commit/rollback, child-frame `CLOSING` drain & quiescence, concurrent nested serialization, deadlock-free nested repo calls, cross-owner tx rejection, and `ConfirmationService` (`C-2`/`C-7`) tests pass against PostgreSQL |
| **`WP-2G`** | **RLS, Database Security & Tenant Isolation** | Provision/verify least-privilege `app_runtime` (`NOBYPASSRLS`) vs `app_migrator` roles; enforce `FORCE ROW LEVEL SECURITY` across all tenant tables; verify PgBouncer transaction-pooling safety (`set_config(..., true)`); prove fail-closed rejection when `app.current_owner_id` is missing/empty, zero cross-owner leaks under independent identities, and documented trusted-runtime threat-model bounds. | `WP-2F` accepted | Dedicated RLS & cross-owner isolation suite passes under `app_runtime` role (negative `BYPASSRLS` check + cross-owner SQL probes) |
| **`WP-2H`** | **Concurrency, Consistency & Data Integrity** | Verify optimistic concurrency (`expectedVersion` -> `409` on concurrent writers), single-use `PendingAction` race safety (`UPDATE ... WHERE status = 'PENDING'` / row lock + expiry persistence), `clientRequestId` concurrent idempotency (`ON CONFLICT` / unique index), self-parent/same-owner DB FK enforcement, and `TASK_PURGE` confirmation proof. | `WP-2G` accepted | Parallel-writer concurrency, race condition, FK rejection, and purge-integrity tests pass against PostgreSQL |
| **`WP-2I`** | **Database Integration & Regression Testing** | Run full Phase 1 API/service/agent/eval regression suite wired to `DrizzleUnitOfWork` + PostgreSQL test DB (alongside existing in-memory unit suites); execute failure injection (connection drops, pool exhaustion, query timeouts, trace write failures) and verify honest error mapping without leaking DB credentials. | `WP-2H` accepted | `100%` of Phase 1 regressions + new DB integration + failure-injection suites pass with `0` skipped tests |
| **`WP-2J`** | **Performance, Reliability & Final Acceptance Audit** | Run `EXPLAIN (ANALYZE, BUFFERS)` query-plan review on critical paths (`tasks` views/sorts/cursor, `conversations`/`messages` history, `pending_actions`, `agent_runs`); validate connection pool sizing & latency budgets; reconcile `RTM`, `progress.md`, `technical_debt.md`; produce `PHASE_2_FINAL_ACCEPTANCE_REPORT.md`. | `WP-2I` accepted | Query plan review, security audit, static gates (`npm run check`), and PO final acceptance sign-off |

---

## 4. Dependency Graph

```mermaid
flowchart TD
  MP["Master Plan Approval (PO)"] --> WP2A["WP-2A: DB Architecture & OD-019..024 Closure"]
  WP2A --> WP2B["WP-2B: PostgreSQL & Drizzle Foundation"]
  WP2B --> WP2C["WP-2C: Physical Schema, Constraints & Indexes"]
  WP2C --> WP2D["WP-2D: Migration & Schema Validation"]
  WP2D --> WP2E["WP-2E: Persistent Repository Implementations"]
  WP2E --> WP2F["WP-2F: Unit of Work & Transaction Integration"]
  WP2F --> WP2G["WP-2G: RLS, DB Security & Tenant Isolation"]
  WP2G --> WP2H["WP-2H: Concurrency, Consistency & Data Integrity"]
  WP2H --> WP2I["WP-2I: DB Integration, Failure Injection & Regression"]
  WP2I --> WP2J["WP-2J: Performance, Reliability & Final Acceptance Audit"]
```

**Critical Path & Sequencing Rules:**
- Every work package from `WP-2A` through `WP-2J` is strictly gated on Product Owner review and approval of the preceding package's completion report.
- **No implementation package (`WP-2B` onward)** may start until `WP-2A` resolves `OD-019`–`OD-024` and the Product Owner approves the concrete schema, RLS, and migration specifications.
- Within `WP-2E`, the four Drizzle repositories (`Task`, `Conversation`, `PendingAction`, `AgentRun`) can be authored in parallel once `WP-2D` migrations are verified, before integrating them in `WP-2F`.

---

## 5. Mandatory Decision Proposals (`OD-019` through `OD-024`)

All six decisions below remain **`OPEN`** until explicitly approved by the Product Owner during `WP-2A`.

### 5.1 `OD-019` — Durable Scheduler and Outbox Architecture
- **Problem:** `PRD.md` §6.4, `SRS.md` §3.5, and `DATABASE_DESIGN.md` §4.9 require durable background execution for future Reminders and Recurring task generation without relying on in-process timers or unapproved infrastructure (Redis/Celery are prohibited without explicit approval). Meanwhile, Phase 1 (`OD-001`) deferred P1 Reminders and Recurrence, and Phase 2 restricts implementing optional scheduler/background-worker functionality unless explicitly approved.
- **Alternatives:**
  1. **Option A — Defer Scheduler/Outbox DDL & Workers to P1 Scheduling Increment (Recommended for Phase 2 P0):** Freeze the architectural pattern now (transactional DB `outbox_jobs` table + idempotent DB lease + Supabase `pg_cron` or scheduled HTTP sweep), **but defer creating `reminders`/`outbox_jobs` tables and worker loops** until P1 Scheduling is authorized (`DATABASE_DESIGN.md` §3.5: *"Not every conceptual entity must become a table in the first migration"*).
  2. **Option B — Create `outbox_jobs` Table Schema in Phase 2 Without Workers:** Materialize an `outbox_jobs` table in `WP-2C` migrations with no active polling worker or reminder endpoints.
  3. **Option C — External Broker (Redis + BullMQ / Celery):** Introduce an external queue/worker tier now.
- **Trade-Offs & Security Implications:**
  - *Option A* keeps Phase 2 zero-bloat, avoids dead unexercised tables/indexes and premature lock-in to a worker runtime, and preserves the anti-Redis/Celery constraint.
  - *Option B* reserves schema early, but risks schema churn once `OD-014` (`cancelReminder`) and `OD-020` (recurrence semantics) are finalized in P1.
  - *Option C* introduces unapproved operational infrastructure, secret sprawl, and cost.
- **Recommendation:** **Option A** — Approve **PostgreSQL Transactional Outbox + DB Lease (`SELECT ... FOR UPDATE SKIP LOCKED`) + `pg_cron` / authenticated internal cron trigger** as the target architecture, while **deferring physical `outbox_jobs`/`reminders` migrations and workers** to the P1 Scheduling increment.
- **Dependencies & Migration Consequences:** Zero impact on P0 Phase 2 migrations (`WP-2D`). When P1 Scheduling starts, a clean additive forward migration adds `reminders` and `outbox_jobs` with RLS enabled from day one.

### 5.2 `OD-020` — Recurrence Representation and Occurrence Generation
- **Problem:** `SRS.md` `FR-SCHED-003` and `DATABASE_DESIGN.md` §3.1–3.2 require recurring tasks, but neither cadence representation nor occurrence-generation timing is defined, and P1 Recurrence is deferred under `OD-001`.
- **Alternatives:**
  1. **Option A — Structured JSONB Cadence + IANA Timezone + On-Completion/Bounded-Horizon Generation, Deferred DDL (Recommended):** Store a Zod-validated structured cadence object (`{ version: 1, frequency, interval, byWeekday, ... }`, `timezone`) on a future `recurrence_rules` table (optionally exporting RFC 5545 `RRULE` strings at API/UI boundary), generating the next occurrence transactionally on completion plus a bounded horizon sweep via `OD-019`; **defer physical tables to P1 Scheduling**.
  2. **Option B — Raw RFC 5545 `RRULE` Text Column + Eager Infinite/Large Pre-Generation:** Store raw `RRULE` strings and pre-create dozens of future task rows on creation.
- **Trade-Offs & Security Implications:**
  - *Option A* eliminates malformed-RRULE parser exploits, guarantees DST correctness using Phase 1's IANA utilities (`src/lib/date-time.ts`), avoids cluttering `tasks` with dozens of future rows, and avoids unused Phase 2 tables.
  - *Option B* complicates querying/editing single occurrences and creates row-explosion / quota DoS risk if unbounded.
- **Recommendation:** **Option A** — Approve structured JSONB cadence + IANA timezone + on-completion/bounded-horizon semantics conceptually, and **defer physical recurrence tables to P1 Scheduling**.
- **Dependencies & Migration Consequences:** Depends on `OD-019` for background horizon sweeps; zero impact on Phase 2 P0 schema (`tasks` requires no premature recurrence columns).

### 5.3 `OD-021` — Owner ID Database Type and Future Authentication Compatibility
- **Problem:** `DATABASE_DESIGN.md` §4.1 asks whether `owner_id` should be `uuid` or `text`. In Phase 1, `src/domain/ids.ts` defines `OWNER_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/`, and `FailClosedIdentityResolver` + all existing tests use synthetic string IDs (`"dev-user"`, `"owner-a"`, `"owner-b"`). Meanwhile, Phase 5 may adopt Supabase Auth (`auth.uid()`, UUID) or another auth provider (e.g., string subject IDs).
- **Alternatives:**
  1. **Option A — `text` with Strict `CHECK` Constraint Matching `OWNER_ID_PATTERN` (Recommended):** Use `owner_id TEXT NOT NULL CHECK (owner_id ~ '^[A-Za-z0-9._:-]{1,128}$')` across all tenant tables.
  2. **Option B — `uuid` Everywhere:** Use PostgreSQL `UUID` for `owner_id` and map/rewrite Phase 1 synthetic IDs (`"owner-a"`, `"dev-user"`) to deterministic UUIDs in test/dev adapters.
  3. **Option C — `uuid` + Separate `users`/`owner_identities` Lookup Table:** Maintain an external-ID mapping table translating string identities to internal UUIDs.
- **Trade-Offs & Security Implications:**
  - *Option A* requires **zero translation** between Phase 1 synthetic IDs, Phase 2 RLS (`current_setting('app.current_owner_id', true)`), and Phase 5 auth (`auth.uid()::text` or OIDC `sub` claims), avoids PK/FK type migrations in Phase 5, and preserves strict character/length validation at the DB layer.
  - *Option B* forces invasive rewrites of synthetic test identities and locks Phase 5 to UUID-only auth subjects.
  - *Option C* introduces an unapproved `users` table and an extra lookup on every request before Phase 5 Auth is designed (`OD-030`).
- **Recommendation:** **Option A** (`TEXT` + `CHECK (owner_id ~ '^[A-Za-z0-9._:-]{1,128}$')`).
- **Dependencies & Migration Consequences:** Locks `owner_id` type across every table, composite FK, and RLS expression (`owner_id = current_setting('app.current_owner_id', true)`). Directly compatible with Phase 5 `auth.uid()::text`.

### 5.4 `OD-022` — Physical Schema, Constraints, Relationships, Hierarchy & Cascade Policies
- **Problem:** Freeze the exact Phase 2 P0 table list, column types, `project_id` slot handling, self-referencing `parent_task_id` cascade/cycle rules, `pending_actions` audit survival on `TASK_PURGE`, and non-UUID lookup safety.
- **Sub-Decisions & Alternatives:**
  1. **Table Scope:**
     - *Option A (Recommended):* Materialize the **6 P0 tables** matching Phase 1 domain/repository contracts (`tasks`, `conversations`, `messages`, `pending_actions`, `agent_runs`, `tool_executions`) and defer P1 tables (`projects`, `categories`, `tags`, `task_tags`, `checklists`, `reminders`, `recurrences`, `goals`, `habits`, `memory_records`) to P1 increments.
     - *Option B:* Pre-create empty P1 tables whose semantics (`OD-011`–`OD-020`) are still open. *(Rejected: causes dead schema and guaranteed migration churn.)*
  2. **`tasks.project_id` Slot Type (`OD-WP1B-01`):**
     - *Option A (Recommended for P0 Continuity):* `project_id TEXT NULL CHECK (project_id IS NULL OR char_length(btrim(project_id)) BETWEEN 1 AND 128)` so Phase 1 tests passing `"proj-1"` / `"proj-2"` pass unchanged against PostgreSQL, with P1 migration converting/constraining to `projects.id` when `Project` is designed.
     - *Option B:* `project_id UUID NULL` now (requires updating Phase 1 API/service/repository tests from `"proj-1"` to UUIDs).
  3. **`tasks.parent_task_id` Hierarchy Cascade (`OD-005`, `OD-WP1B-02`):**
     - Enforce **same-owner parent integrity at DB level** via composite unique key `UNIQUE (owner_id, id)` on `tasks` and **column-specific** composite self-FK (PostgreSQL 15+):
       `FOREIGN KEY (owner_id, parent_task_id) REFERENCES tasks (owner_id, id) ON DELETE SET NULL (parent_task_id)`.
     - **Why Column-Specific `ON DELETE SET NULL (parent_task_id)` Is Required:** Plain `ON DELETE SET NULL` on a composite key attempts to set **both** `owner_id` and `parent_task_id` to `NULL`, which fails with PostgreSQL `23502` (`owner_id` is `NOT NULL`). PostgreSQL 15+ column-list syntax nulls **only** `parent_task_id` while preserving `NOT NULL owner_id`! Soft delete leaves rows intact so parent/child links survive Trash/restore; only confirmed `TASK_PURGE` executes `DELETE FROM tasks`, so nulling only `parent_task_id` prevents accidental mass-purging of unconfirmed child tasks (`CASCADE`) and avoids opaque FK failures (`RESTRICT`). Self-parent (`parent_task_id <> id`) is enforced by `CHECK (parent_task_id IS NULL OR parent_task_id <> id)`.
     - **PostgreSQL Version Guard & `< 15` Fallback:** `WP-2B`/`WP-2D` explicitly assert `current_setting('server_version_num')::int >= 150000` (standard on modern Supabase PostgreSQL 15/17). If an environment ever ran PostgreSQL `< 15`, fallback would replace `ON DELETE SET NULL (col)` with `ON DELETE RESTRICT` + explicit transaction-scoped nullification (`UPDATE tasks SET parent_task_id = NULL ...`) or a `BEFORE DELETE` trigger.
  4. **Child Table Composite Ownership FKs & Cascades:**
     - `messages`: `FOREIGN KEY (owner_id, conversation_id) REFERENCES conversations (owner_id, id) ON DELETE CASCADE` (cross-owner message insertion impossible even at DB layer).
     - `pending_actions`: `conversation_id` uses nullable **column-specific** composite FK (`MATCH SIMPLE`):
       `FOREIGN KEY (owner_id, conversation_id) REFERENCES conversations (owner_id, id) ON DELETE SET NULL (conversation_id)`
       *(using `MATCH SIMPLE` so `conversation_id IS NULL` is valid while non-null `conversation_id` must match `owner_id`, and deleting a conversation nulls only `conversation_id` while preserving `NOT NULL owner_id`)*. `resource_id` is **not** a cascading/restricting FK to `tasks` so `TASK_PURGE` can delete the `tasks` row while preserving the `CONFIRMED` `PendingAction` audit record.
     - `agent_runs`: `FOREIGN KEY (owner_id, conversation_id) REFERENCES conversations (owner_id, id) ON DELETE CASCADE`.
     - `tool_executions`: `FOREIGN KEY (owner_id, run_id) REFERENCES agent_runs (owner_id, id) ON DELETE CASCADE`.
- **Recommendation:** **Option A** across all four sub-decisions above (`6` P0 tables, `TEXT` nullable `project_id` slot, composite owner-scoped self-FK with PG 15+ `ON DELETE SET NULL (parent_task_id)` + `parent_task_id <> id`, composite owner-scoped child FKs including `ON DELETE SET NULL (conversation_id)` on `pending_actions`, and non-cascading `pending_actions.resource_id`).
- **Dependencies & Migration Consequences:** Requires PostgreSQL `>= 15` (`server_version_num >= 150000`) and `UNIQUE (owner_id, id)` constraints on `tasks`, `conversations`, and `agent_runs` to serve as composite FK targets.

### 5.5 `OD-023` — Supabase RLS Policies and Database Role Separation
- **Problem:** As flagged in `DATABASE_DESIGN.md` §5 and `technical_debt.md` (`TR-08`), standard Drizzle + Supabase setups often connect via the privileged `postgres` or `service_role` user, which carries `BYPASSRLS` and silently disables Row-Level Security. Additionally, Supabase connection pooling (PgBouncer in transaction mode) breaks session-level `SET` variables across pooled requests.
- **Alternatives:**
  1. **Option A — Least-Privilege `app_runtime` Role (`NOBYPASSRLS`) + `FORCE ROW LEVEL SECURITY` + Transaction-Local `set_config` (Recommended):**
     - Create a dedicated runtime role `app_runtime` (`NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`) granted **only** `SELECT, INSERT, UPDATE, DELETE` on application tables (no DDL/owner rights).
     - Keep a separate privileged migration role (`app_migrator` / direct owner role) used **exclusively** by Drizzle Kit CLI migrations (`DATABASE_DIRECT_URL`).
     - Enable `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` and `ALTER TABLE ... FORCE ROW LEVEL SECURITY` on all 6 P0 tables.
     - Every repository operation executes inside a transaction (implicit or explicit via `DrizzleUnitOfWork`) that sets transaction-local context first:
       `SELECT set_config('app.current_owner_id', $ownerId, true);` (`is_local = true`, scoped strictly to the current transaction—100% PgBouncer transaction-mode safe!).
     - RLS policies evaluate:
       `owner_id = NULLIF(current_setting('app.current_owner_id', true), '')` (fail-closed: returns `false` if unset or empty!) — optionally extensible in Phase 5 to `COALESCE(NULLIF(current_setting('app.current_owner_id', true), ''), auth.uid()::text)`.
     - Direct unauthenticated Supabase PostgREST roles (`anon`, `authenticated`) receive `REVOKE ALL` until Phase 5 Auth defines client JWT access.
  2. **Option B — Privileged Server Role + Application `WHERE owner_id = ...` Only:** Skip `NOBYPASSRLS` / `set_config` and rely solely on Drizzle `WHERE` clauses. *(Rejected: violates §6 requirement *"Do not claim tenant isolation based only on application-level filtering"*.)*
- **Trade-Offs & Security Implications:**
  - *Option A* delivers defense-in-depth against **application query bugs** (forgotten `WHERE owner_id = ...`, join leaks), **pooler context bleed** (`is_local = true` resets at `COMMIT`/`ROLLBACK`), **unauthenticated PostgREST access** (`anon`/`authenticated` revoked), and **accidental `BYPASSRLS` bypass** (`app_runtime` is `NOBYPASSRLS`).
  - **Explicit Threat-Model Limitation:** Because `app_runtime` is authorized to call `set_config('app.current_owner_id', ..., true)`, this pattern operates under a **trusted-application-runtime threat model** (detailed in §8.4): it does not defend against an attacker with arbitrary SQL execution / server RCE using `app_runtime` credentials.
  - Applied uniformly across all **four isolated Supabase environments** (`development`, `automated testing`, `staging/preview`, `production`).
- **Recommendation:** **Option A** (`app_runtime` `NOBYPASSRLS` role + `FORCE RLS` + transaction-local `set_config` + `REVOKE ALL` from `anon`/`authenticated` + separate `app_migrator` role, with trusted-runtime threat-model bounds documented).
- **Dependencies & Migration Consequences:** Requires `DrizzleUnitOfWork` (§6.2) to enforce lazy-bind-once owner scoping across all transactions and non-transactional reads, plus an isolated test DB check verifying `rolbypassrls = false` for `app_runtime`.

### 5.6 `OD-024` — Retention, Trace Redaction, Backups, PITR, RPO & RTO
- **Problem:** `DATABASE_DESIGN.md` §4.7 and §9 require concrete retention, trace-redaction, Trash purge window, and backup/recovery policies before operational readiness.
- **Alternatives:**
  1. **Option A — Conservative Privacy-First Retention & Tiered Recovery Targets (Recommended):**
     - **Trace & Payload Redaction (Enforced Before DB Write):** `agent_runs` and `tool_executions` persist only redacted summaries (`redactedArgsSummary`, `resultSummary`, `errorCode`, `durationMs`, `usageSummary`)—never raw secrets, headers, or unredacted full task descriptions/prompts.
     - **Retention Windows (Policy Frozen Now; Automated Purge Jobs Deferred to Phase 2B/4 Ops or P1 Scheduler):**
       - Soft-deleted `tasks` in Trash (`deleted_at IS NOT NULL`): **`30` days** candidate auto-purge eligibility (user may still manually purge sooner via `TASK_PURGE` confirmation).
       - `pending_actions` in terminal state (`CONFIRMED`, `CANCELLED`, `EXPIRED`): **`90` days** audit retention.
       - `agent_runs` and `tool_executions`: **`90` days** operational retention.
       - `conversations` and `messages`: retained until user deletes conversation (P1) or account deletion (Phase 5).
     - **Backup, PITR, RPO & RTO Targets (Across All 4 Isolated Supabase Environments):**
       - *1. Development (Dedicated Supabase Dev Project):* Ephemeral/disposable or daily snapshot; reproducible from Drizzle migrations + seed scripts.
       - *2. Automated Testing (Dedicated Isolated Supabase Test Project):* Ephemeral/disposable (`DATABASE_URL_TEST`); reset/re-migrated only in automated test harness (no PITR required).
       - *3. Staging / Preview (Dedicated Supabase Staging Project):* Daily automated Supabase backups; RPO `<= 24h`, RTO `<= 4h`.
       - *4. Production (Dedicated Supabase Production Project — Phase 5 Target):* Daily automated backups + Supabase Point-in-Time Recovery (PITR); **RPO `<= 15 minutes`**, **RTO `<= 1 hour`**.
  2. **Option B — Indefinite Retention + Daily Backups Only (No PITR):** Retain all traces/trash forever and rely on 24h snapshots in production. *(Higher privacy/compliance risk and up to 24h data loss window.)*
- **Recommendation:** **Option A** — Freeze these redaction rules immediately in `DrizzleAgentRunRepository` (`WP-2E`), adopt the `30d`/`90d` retention targets and `RPO <= 15m` / `RTO <= 1h` production targets in documentation, and schedule automated retention-purge execution alongside `OD-019` / Phase 4 operational runbooks.
- **Dependencies & Migration Consequences:** `WP-2C` indexes include `(deleted_at)` / `(created_at)` / `(expires_at)` to support future bounded retention sweeps cleanly; no unapproved background worker is added in Phase 2.

---

## 6. Proposed Database Architecture

### 6.1 Component & Dependency Architecture

```mermaid
flowchart LR
  API["Next.js App Router API (src/app/api/**)"] --> SVC["Shared Application Services (src/services/*)"]
  TOOLS["Agent Tools (src/agent/tools/*)"] --> SVC
  SVC --> PORTS["Repository & UoW Interfaces (src/repositories/*.ts)"]
  SVC --> RUNTIME["Persistence Runtime Factory (src/services/*-runtime.ts)"]
  RUNTIME --> MEM["InMemory Repositories + UoW (Unit & Offline CI)"]
  RUNTIME --> DRZ["Drizzle Repositories + DrizzleUnitOfWork (src/repositories/drizzle/*)"]
  DRZ --> ALS["AsyncLocalStorage (Frame Stack: ACTIVE/CLOSING/CLOSED, Per-Frame opMutex, inFlightOps, BoundOwnerId)"]
  DRZ --> POOL["pg.Pool (DATABASE_URL - Pooled, app_runtime NOBYPASSRLS)"]
  POOL --> PG["Supabase PostgreSQL >= 15 (FORCE ROW LEVEL SECURITY)"]
  DK["Drizzle Kit CLI (drizzle.config.ts)"] --> DIRECT["Direct Connection (DATABASE_DIRECT_URL - app_migrator)"]
  DIRECT --> PG
```

### 6.2 `DrizzleUnitOfWork` Owner Context Propagation, Nested Transactions & Fail-Closed Semantics

Because the accepted `UnitOfWork` interface (`src/repositories/unit-of-work.ts`) exposes only `runInTransaction<T>(work: () => Promise<T>): Promise<T>` without an `ownerId` parameter—and services call `this.unitOfWork.runInTransaction(async () => ...)` for writes while calling read methods directly outside `runInTransaction`—`DrizzleUnitOfWork` uses a **Per-Frame `opMutex` + Single-Active-Leaf `AsyncLocalStorage` Stack** paired with an explicit **`"ACTIVE" → "CLOSING" → "CLOSED"`** frame-settlement lifecycle to guarantee zero deadlocks, strict LIFO `SAVEPOINT` serialization, full child quiescence before parent resumption, and deterministic RLS owner binding:

1. **Data Model (`FrameState`, `RootTxState` & `PgTransactionFrame`):**
   - `FrameState = "ACTIVE" | "CLOSING" | "CLOSED"`
   - **`RootTxState`** (one per top-level PostgreSQL transaction):
     `{ txId, client: PoolClient, db, state: FrameState, boundOwnerId: OwnerId | null, nextSavepointSeq: number, connectionBroken: boolean }`
   - **`PgTransactionFrame`** (one per `runInTransaction` invocation, bound in `AsyncLocalStorage`):
     `{ frameId, depth: number, parent: PgTransactionFrame | null, root: RootTxState, state: FrameState, opMutex: AsyncMutex, inFlightOps: Set<Promise<void>>, hadDanglingOpsAtClose: boolean }`
   - **Key Architectural Invariants:**
     - **Single-Active-Leaf:** Every `PgTransactionFrame` owns its **own** fresh `opMutex`. A nested `runInTransaction` acquires its *parent* frame's `opMutex`, creates a *new* `ChildFrame` with a fresh unlocked `ChildFrame.opMutex`, and executes `work()` inside `txStorage.run(ChildFrame, work)`. Nested operations inside `ChildFrame` acquire `ChildFrame.opMutex`, never `ParentFrame.opMutex` (**deadlock-free by construction**).
     - **Explicit Quiescence Before `SAVEPOINT` Resolution:** Transitioning a frame to `"CLOSING"` stops new and queued operations from issuing SQL, **but does not silently treat an already-running SQL query as cancelled**. The frame explicitly drains/settles `inFlightOps` before issuing `RELEASE SAVEPOINT`, `ROLLBACK TO SAVEPOINT`, `COMMIT`, or `ROLLBACK`, and before releasing `parentFrame.opMutex`.

2. **Root Transaction Lifecycle (`txStorage.getStore() === undefined`):**
   - Acquires a `PoolClient` from `pg.Pool`, issues `BEGIN`, creates `RootTxState` (`state: "ACTIVE"`, `boundOwnerId: null`, `nextSavepointSeq: 0`, `connectionBroken: false`) and `RootFrame` (`depth: 0`, `parent: null`, `state: "ACTIVE"`, fresh `opMutex`, empty `inFlightOps`, `hadDanglingOpsAtClose: false`), and runs `txStorage.run(RootFrame, work)`.
   - Captures `workResult` or `workError` (`hasWorkError = true`), then **synchronously transitions `RootFrame.state = "CLOSING"` and `RootTxState.state = "CLOSING"`**.
   - Synchronously snapshots `const pending = [...RootFrame.inFlightOps]` and sets `RootFrame.hadDanglingOpsAtClose = true` whenever `pending.length > 0` (rejecting any new or queued operations without issuing SQL, while awaiting already-running operations via `Promise.allSettled(pending)` so detached operations are never silently treated as cancelled or committed).
   - **Commit path** (only if `!hasWorkError && !RootFrame.hadDanglingOpsAtClose && !RootTxState.connectionBroken`): executes `COMMIT`; if `COMMIT` fails, marks `connectionBroken = true` / attempts best-effort `ROLLBACK` and rethrows.
   - **Abort path** (`hasWorkError || RootFrame.hadDanglingOpsAtClose || RootTxState.connectionBroken`): if `hadDanglingOpsAtClose` was set, **always rolls back rather than committing**; selects `primaryError` (preserving `workError` if `hasWorkError`, else `ConflictError` for dangling in-flight ops), executes best-effort `ROLLBACK` when `!connectionBroken` (preserving `primaryError` if `ROLLBACK` fails and marking `connectionBroken = true`), and rethrows `primaryError`.
   - **In `finally` (Only After All Root Operations Settle):** Marks `RootFrame.state = "CLOSED"` and `RootTxState.state = "CLOSED"`, clears `inFlightOps`, and calls `client.release(RootTxState.connectionBroken)` (`true` disposes of broken connections rather than returning them to `pg.Pool`).

3. **Repository Operations & Lazy-Bind-Once Owner Scoping (`uow.withOwnerScope(ownerId, fn)`):**
   - Validates `isValidOwnerIdFormat(ownerId)` first (throws `ValidationError` before touching PostgreSQL).
   - **Case A — Inside an active `frame = txStorage.getStore()`:**
     - **Pre-Mutex `"ACTIVE"` Check:** If `!areAncestorsActive(frame)` (i.e., `frame` or any ancestor/root is `"CLOSING"` or `"CLOSED"`) or `frame.root.connectionBroken`, immediately throws `ConflictError` without entering `inFlightOps` or acquiring `opMutex`.
     - **Synchronous Registration Before `await`:** Creates the operation promise `opPromise` and adds it to `frame.inFlightOps` **before** awaiting `frame.opMutex.acquire()`, removing it in `finally` only after SQL execution finishes and `frame.opMutex` is released.
     - **Inside `frame.opMutex` Critical Section:**
       1. **Post-Mutex Re-Check (Queued Operation Drain):** Re-checks `if (!areAncestorsActive(frame) || frame.root.connectionBroken)`. Any operation that was queued on `frame.opMutex` when the frame entered `"CLOSING"` **immediately throws `ConflictError` without issuing `set_config` or SQL** and releases `frame.opMutex`.
       2. If an optional ambient request-owner context (`runWithOwnerContext`) is active and disagrees with `ownerId`, throws `ForbiddenError` before SQL.
       3. **Lazy-Bind-Once:** If `frame.root.boundOwnerId === null`, executes `SELECT set_config('app.current_owner_id', $1, true)` (`is_local = true`) and pins `frame.root.boundOwnerId = ownerId`; if `frame.root.boundOwnerId !== ownerId`, throws `ForbiddenError` ("Cross-owner database access is forbidden within an active transaction") **before** issuing SQL.
       4. Executes `await fn(frame.root.db)`. If `fn` throws a transport/socket error (`isConnectionError(err)`), marks `frame.root.connectionBroken = true`.
       5. Releases `frame.opMutex` and deletes `opPromise` from `frame.inFlightOps` in `finally`.
   - **Case B — Outside any `runInTransaction` (`txStorage.getStore() === undefined`, e.g., read-only `TaskService.getById` / `TaskService.list`):**
     - Opens a short single-operation transaction on `pg.Pool`: `BEGIN` -> `SELECT set_config('app.current_owner_id', $1, true)` -> `await fn(txDb)` -> `COMMIT` (or `ROLLBACK` + `client.release(destroyOnError)` on error), guaranteeing RLS is active and `is_local = true` clears the GUC before returning the connection.

4. **Nested `runInTransaction()` Lifecycle (`"ACTIVE" → "CLOSING" → "CLOSED"`, Drain & `SAVEPOINT`):**
   - When `runInTransaction(work)` sees an active `parentFrame = txStorage.getStore()`:
     - **Pre-Mutex Check & Registration:** Rejects immediately with `ConflictError` if `!areAncestorsActive(parentFrame) || parentFrame.root.connectionBroken`. Registers this nested transaction wrapper in `parentFrame.inFlightOps` before awaiting `parentFrame.opMutex.acquire()`, and re-checks `areAncestorsActive(parentFrame)` after acquiring `parentFrame.opMutex` (rejecting cleanly before `SAVEPOINT` if `parentFrame` entered `"CLOSING"` while queued).
     - **Exclusive Parent Hold & Child Isolation:** Holds `parentFrame.opMutex` until `ChildFrame` is **`"CLOSED"` and fully quiescent** (preventing sibling concurrent `Promise.all([uow.runInTransaction(A), uow.runInTransaction(B)])` from interleaving savepoints). `ChildFrame` is created with `depth: parentFrame.depth + 1`, `parent: parentFrame`, `root: parentFrame.root`, `state: "ACTIVE"`, a **fresh unlocked `opMutex`**, and empty `inFlightOps`.
     - **Snapshot & `SAVEPOINT`:** Captures `priorBoundOwnerId = parentFrame.root.boundOwnerId`, allocates monotonic `sp_${++parentFrame.root.nextSavepointSeq}`, and executes `SAVEPOINT <spName>`.
     - **Callback & `"CLOSING"` Transition:**
       1. Executes `workResult = await txStorage.run(ChildFrame, work)` inside `try/catch` (capturing `workError`, `hasWorkError = true` on throw).
       2. **Synchronously transitions `ChildFrame.state = "CLOSING"`** immediately when `work()` returns or throws. Any subsequent operation targeting `ChildFrame` rejects immediately with `ConflictError`.
     - **In-Flight Operation Settlement (`settleFrameInFlightOps(ChildFrame)`):**
       - Snapshots `const pending = [...ChildFrame.inFlightOps]`. If `pending.length > 0`, sets `ChildFrame.hadDanglingOpsAtClose = true`.
       - Awaits `const settled = await Promise.allSettled(pending)` so:
         - Any **already-running SQL query** finishes completely on `root.client` (never silently treated as cancelled).
         - Any **queued operations** acquire `ChildFrame.opMutex`, hit the post-mutex `"CLOSING"` check, reject with `ConflictError` without running SQL, and release `ChildFrame.opMutex`.
       - Inspects `settled` rejections: if any in-flight operation failed with a connection/transport error, marks `parentFrame.root.connectionBroken = true`; non-transport SQL failures during shutdown are recorded (`shutdownError`) and do not overwrite an existing `workError`.
       - Clears `ChildFrame.inFlightOps.clear()`. **At this point `ChildFrame` is 100% quiescent (`inFlightOps.size === 0`, `ChildFrame.opMutex.isLocked() === false`), and zero SQL can run inside `ChildFrame` thereafter.**
     - **Savepoint Resolution & Error Preservation (After Quiescence Only):**
       - **Commit path** (only if `!hasWorkError && !ChildFrame.hadDanglingOpsAtClose && areAncestorsActive(parentFrame) && !parentFrame.root.connectionBroken`):
         - Executes `RELEASE SAVEPOINT <spName>`.
         - Marks `ChildFrame.state = "CLOSED"` and returns `workResult`.
       - **Abort / Rollback path** (if `hasWorkError || ChildFrame.hadDanglingOpsAtClose || !areAncestorsActive(parentFrame) || parentFrame.root.connectionBroken`):
         - Selects `primaryError`: `workError` if `hasWorkError`, else `ConflictError` for `hadDanglingOpsAtClose` (attaching `shutdownError` context if present) or inactive ancestor / broken connection.
         - Executes best-effort cleanup when `!parentFrame.root.connectionBroken`: `ROLLBACK TO SAVEPOINT <spName>` followed by `RELEASE SAVEPOINT <spName>`, and **restores `parentFrame.root.boundOwnerId = priorBoundOwnerId`** (matching PostgreSQL rolling back any transaction-local `set_config` executed inside `<spName>`).
         - If `ROLLBACK TO SAVEPOINT` or `RELEASE SAVEPOINT` fails during cleanup, marks `parentFrame.root.connectionBroken = true` (and logs via safe diagnostic hook) **without overwriting `primaryError`**, then rethrows `primaryError`.
       - **In `finally`:** Guarantees `ChildFrame.state = "CLOSED"`, clears `ChildFrame.inFlightOps`, and **only then releases `parentFrame.opMutex`**, allowing the parent transaction or next queued sibling nested transaction to proceed.

5. **Exact Mutex Acquisition & Release Summary:**
   - **Root `runInTransaction`:** Acquires no `opMutex`; creates `RootFrame.opMutex`; transitions `"ACTIVE" → "CLOSING"`, settles `inFlightOps`, `COMMIT`/`ROLLBACK`, transitions `"CLOSED"`, releases `PoolClient`.
   - **Direct repo op (`withOwnerScope`):** Checks `"ACTIVE"` -> registers in `currentFrame.inFlightOps` -> acquires `currentFrame.opMutex` -> re-checks `"ACTIVE"` -> `set_config` (if `null`) + SQL -> releases `currentFrame.opMutex` -> removes from `inFlightOps`.
   - **Nested `runInTransaction`:** Checks parent `"ACTIVE"` -> registers in `parentFrame.inFlightOps` -> acquires `parentFrame.opMutex` -> re-checks parent `"ACTIVE"` -> `SAVEPOINT` -> runs `ChildFrame` (`ChildFrame.opMutex`) -> transitions `ChildFrame` to `"CLOSING"` -> settles `ChildFrame.inFlightOps` -> `RELEASE` or `ROLLBACK TO SAVEPOINT` (+ `boundOwnerId` restore) -> transitions `ChildFrame` to `"CLOSED"` -> releases `parentFrame.opMutex` -> removes from `parentFrame.inFlightOps`.
   - **Unawaited Parent Promise Constraint:** Code must not create an unawaited promise in `parentFrame` and `await` it *inside* a nested `runInTransaction` if that promise has not yet acquired `parentFrame.opMutex`.
   - **Direct RLS Fail-Closed Fallback:** If any SQL ever reached PostgreSQL without `set_config` having been set, `NULLIF(current_setting('app.current_owner_id', true), '')` evaluates to `NULL`, returning `0` rows on `SELECT` and denying writes with `42501 insufficient_privilege`.

### 6.3 Architectural Guarantees & 4-Environment Configuration Preserved
1. **Strict Dependency Inversion:** `src/domain/`, `src/validation/`, `src/lib/`, `src/infrastructure/`, `src/services/`, `src/agent/**`, and `src/app/api/**` never import `drizzle-orm`, `pg`, or `src/repositories/drizzle/**` directly. Only the composition factory (`src/services/postgres-runtime.ts` wired via `src/repositories/drizzle/`) bridges Drizzle into `UnitOfWork` and repository interfaces.
2. **ESLint Layer Update (`WP-2B`):**
   - Register `{ type: "repositories-drizzle", pattern: "src/repositories/drizzle/**" }` (ordered before `repositories` or matching `src/repositories/*.ts` + `src/repositories/in-memory/**`) so `boundaries/no-unknown-files` passes.
   - Allow `drizzle-orm` and `pg` imports **only** inside `src/repositories/drizzle/**` (and `drizzle.config.ts`), keeping `FORBIDDEN_DB_PACKAGES` blocked everywhere else.
3. **Four Isolated Supabase Environments (`src/infrastructure/env.ts`):**
   - Separate Supabase projects/databases must be maintained for: **(1) Development**, **(2) Automated Testing**, **(3) Staging/Preview**, and **(4) Production** (local PostgreSQL is not used unless explicitly approved per [DATABASE_DESIGN.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/DATABASE_DESIGN.md) §2).
   - Add secret-safe fields without reading `.env` files in agent tooling or logging raw connection strings:
     - `STORAGE_MODE`: `"memory" | "postgres"` (default `"memory"` in offline unit tests so `npm test` stays deterministic without DB, `"postgres"` when DB runtime is active).
     - `DATABASE_URL`: pooled `app_runtime` connection string (`postgresql://` / `postgres://`), required when `STORAGE_MODE=postgres`.
     - `DATABASE_DIRECT_URL`: direct `app_migrator` connection string for Drizzle Kit CLI migrations (never used by runtime handlers).
     - `DATABASE_URL_TEST` & `DATABASE_DIRECT_URL_TEST`: dedicated isolated Supabase test DB URLs for `npm run test:db` (runtime vs migrations).
     - `DB_POOL_MAX` (bounded int, default `10`), `DB_STATEMENT_TIMEOUT_MS` (bounded int, default `10000`).
4. **`/api/ready` Evolution (`WP-2F`):**
   - When `STORAGE_MODE=postgres`, `GET /api/ready` runs a lightweight bounded DB readiness check (`SELECT 1` with short timeout) alongside config and `modelFactory` (`mock_ready` while `OD-010` is open), returning `503` safe payload if DB is unreachable (never exposing connection strings or credentials).

---

## 7. Schema Design Proposal (P0 Core Tables — Pending `OD-021`/`OD-022` Approval)

### 7.1 Entity-Relationship Diagram

```mermaid
erDiagram
  tasks {
    uuid id PK
    text owner_id "NOT NULL, CHECK OWNER_ID_PATTERN"
    uuid parent_task_id "NULL, composite self-FK (owner_id, parent_task_id)"
    text project_id "NULL (P1 slot)"
    text title "NOT NULL, 1..200"
    text description "NULL, <=10000"
    task_status status "NOT NULL DEFAULT TODO"
    task_priority priority "NOT NULL DEFAULT MEDIUM"
    timestamptz due_at "NULL"
    timestamptz scheduled_start_at "NULL"
    timestamptz scheduled_end_at "NULL"
    timestamptz completed_at "NULL"
    timestamptz deleted_at "NULL"
    timestamptz created_at "NOT NULL"
    timestamptz updated_at "NOT NULL"
    integer version "NOT NULL DEFAULT 1"
  }
  conversations {
    uuid id PK
    text owner_id "NOT NULL"
    text title "NULL, <=200"
    timestamptz created_at "NOT NULL"
    timestamptz updated_at "NOT NULL"
  }
  messages {
    uuid id PK
    uuid conversation_id "NOT NULL, composite FK"
    text owner_id "NOT NULL"
    message_role role "NOT NULL"
    jsonb parts "NOT NULL"
    integer parts_schema_version "NOT NULL DEFAULT 1"
    text client_request_id "NULL"
    timestamptz created_at "NOT NULL"
  }
  pending_actions {
    uuid id PK
    text owner_id "NOT NULL"
    uuid conversation_id "NULL, composite FK"
    pending_action_type action_type "NOT NULL"
    text resource_type "NOT NULL DEFAULT task"
    uuid resource_id "NOT NULL (non-cascading audit ref)"
    text summary "NOT NULL, 1..500"
    jsonb payload "NOT NULL"
    pending_action_status status "NOT NULL DEFAULT PENDING"
    timestamptz created_at "NOT NULL"
    timestamptz expires_at "NOT NULL"
    timestamptz resolved_at "NULL"
  }
  agent_runs {
    uuid id PK
    text owner_id "NOT NULL"
    uuid conversation_id "NOT NULL, composite FK"
    text request_id "NOT NULL"
    agent_run_status status "NOT NULL DEFAULT RUNNING"
    integer step_count "NOT NULL DEFAULT 0"
    timestamptz started_at "NOT NULL"
    timestamptz completed_at "NULL"
    text error_code "NULL"
    jsonb usage_summary "NULL"
  }
  tool_executions {
    uuid id PK
    uuid run_id "NOT NULL, composite FK"
    text owner_id "NOT NULL"
    text agent_id "NOT NULL"
    text agent_version "NOT NULL"
    text tool_id "NOT NULL"
    text tool_version "NOT NULL"
    integer step_index "NOT NULL"
    tool_execution_status status "NOT NULL"
    jsonb redacted_args_summary "NOT NULL"
    jsonb result_summary "NULL"
    text error_code "NULL"
    integer duration_ms "NULL"
    timestamptz created_at "NOT NULL"
  }

  tasks ||--o{ tasks : "parent_task_id (same owner, SET NULL (parent_task_id))"
  conversations ||--o{ messages : "contains (same owner, ON DELETE CASCADE)"
  conversations ||--o{ pending_actions : "contextualizes (same owner, SET NULL (conversation_id))"
  conversations ||--o{ agent_runs : "hosts (same owner, ON DELETE CASCADE)"
  agent_runs ||--o{ tool_executions : "records (same owner, ON DELETE CASCADE)"
```

### 7.2 PostgreSQL Enums, Constraints & Indexes

- **PostgreSQL `ENUM` Types:**
  - `task_status`: `'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'COMPLETED'` (`OD-002`)
  - `task_priority`: `'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'` (`OD-004`)
  - `message_role`: `'user' | 'assistant' | 'system' | 'tool'`
  - `pending_action_type`: `'TASK_DELETE' | 'TASK_PURGE'`
  - `pending_action_status`: `'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED'`
  - `agent_run_status`: `'RUNNING' | 'COMPLETED' | 'PARTIAL' | 'FAILED' | 'CANCELLED'`
  - `tool_execution_status`: `'STARTED' | 'COMPLETED' | 'FAILED'`

- **Critical Integrity `CHECK` & Composite `UNIQUE`/`FK` Constraints:**
  - **All 6 tables:** `CHECK (owner_id ~ '^[A-Za-z0-9._:-]{1,128}$')`.
  - **`tasks`:**
    - `UNIQUE (owner_id, id)` *(target for self-FK)*.
    - `CHECK (char_length(btrim(title)) BETWEEN 1 AND 200)` and `CHECK (description IS NULL OR char_length(description) <= 10000)`.
    - `CHECK (parent_task_id IS NULL OR parent_task_id <> id)`.
    - `CHECK (scheduled_start_at IS NULL OR scheduled_end_at IS NULL OR scheduled_start_at <= scheduled_end_at)`.
    - `CHECK ((status = 'COMPLETED' AND completed_at IS NOT NULL) OR (status <> 'COMPLETED' AND completed_at IS NULL))` *(matches `transitionTaskStatus` / `createTaskEntity` invariants!)*.
    - `CHECK (version >= 1)`.
    - Composite self-FK (PostgreSQL 15+ column-specific `SET NULL` preserving `NOT NULL owner_id`):
      `FOREIGN KEY (owner_id, parent_task_id) REFERENCES tasks (owner_id, id) ON DELETE SET NULL (parent_task_id)` (`MATCH SIMPLE`). *(Pre-15 fallback if ever needed: `ON DELETE RESTRICT` + explicit tx-scoped nullification / `BEFORE DELETE` trigger.)*
  - **`conversations` & `messages`:**
    - `conversations`: `UNIQUE (owner_id, id)`, `CHECK (title IS NULL OR char_length(btrim(title)) BETWEEN 1 AND 200)`.
    - `messages`: `CHECK (jsonb_typeof(parts) = 'array' AND jsonb_array_length(parts) >= 1)`, `CHECK (parts_schema_version >= 1)`, `CHECK (client_request_id IS NULL OR char_length(btrim(client_request_id)) BETWEEN 1 AND 128)`.
    - `messages` composite FK: `FOREIGN KEY (owner_id, conversation_id) REFERENCES conversations (owner_id, id) ON DELETE CASCADE`.
    - `messages` idempotency partial unique index: `UNIQUE (owner_id, conversation_id, client_request_id, role) WHERE client_request_id IS NOT NULL`.
  - **`pending_actions`:**
    - `CHECK (resource_type = 'task')`, `CHECK (char_length(btrim(summary)) BETWEEN 1 AND 500)`, `CHECK (jsonb_typeof(payload) = 'object')`, `CHECK (expires_at > created_at)`.
    - `CHECK ((status = 'PENDING' AND resolved_at IS NULL) OR (status <> 'PENDING' AND resolved_at IS NOT NULL))`.
    - Nullable column-specific composite FK (PostgreSQL 15+, `MATCH SIMPLE`, preserving `NOT NULL owner_id`):
      `FOREIGN KEY (owner_id, conversation_id) REFERENCES conversations (owner_id, id) ON DELETE SET NULL (conversation_id)`.
  - **`agent_runs` & `tool_executions`:**
    - `agent_runs`: `UNIQUE (owner_id, id)`, `CHECK (step_count >= 0)`, `CHECK ((status = 'RUNNING' AND completed_at IS NULL) OR (status <> 'RUNNING' AND completed_at IS NOT NULL))`.
    - `agent_runs` composite FK: `FOREIGN KEY (owner_id, conversation_id) REFERENCES conversations (owner_id, id) ON DELETE CASCADE`.
    - `tool_executions`: `CHECK (step_index >= 0)`, `CHECK (duration_ms IS NULL OR duration_ms >= 0)`, `CHECK (jsonb_typeof(redacted_args_summary) = 'object')`, `CHECK (result_summary IS NULL OR jsonb_typeof(result_summary) = 'object')`.
    - `tool_executions` composite FK: `FOREIGN KEY (owner_id, run_id) REFERENCES agent_runs (owner_id, id) ON DELETE CASCADE`.

- **Primary Indexes (Targeted to Measured Access Paths):**
  - `CREATE INDEX ... ON tasks (owner_id, deleted_at, status, updated_at DESC, id ASC)` — active list/completed/trash views.
  - `CREATE INDEX ... ON tasks (owner_id, due_at ASC NULLS LAST, id ASC) WHERE deleted_at IS NULL` and `(owner_id, due_at DESC NULLS LAST, id ASC) WHERE deleted_at IS NULL` — Today/Upcoming/`dueAt` cursor queries (`NULLS LAST` parity for both sort directions).
  - `tasks (owner_id, scheduled_start_at) WHERE deleted_at IS NULL AND scheduled_start_at IS NOT NULL` — Today/Upcoming scheduled range.
  - `tasks (owner_id, parent_task_id) WHERE parent_task_id IS NOT NULL` — child task lookups.
  - `tasks (owner_id, created_at DESC, id ASC) WHERE deleted_at IS NULL` — default `sortBy=createdAt` cursor pagination.
  - `conversations (owner_id, updated_at DESC, id ASC)` — `listConversations` cursor pagination.
  - `messages (owner_id, conversation_id, created_at ASC, id ASC)` — bounded chronological history fetch.
  - `pending_actions (owner_id, status, expires_at)` — lookup and retention/expiry checks.
  - `agent_runs (owner_id, conversation_id, started_at DESC)` and `tool_executions (owner_id, run_id, step_index ASC, created_at ASC)`.

---

## 8. Row-Level Security (RLS) & Database Security Strategy

1. **Role Separation:**
   - **`app_migrator` (Direct Connection):** Owns schema objects (`drizzle` migrations only); never used by Next.js runtime handlers.
   - **`app_runtime` (Pooled Runtime Connection):** `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`; granted `USAGE` on `public` schema and `SELECT, INSERT, UPDATE, DELETE` only on the 6 P0 tables.
   - **`anon` / `authenticated` (Supabase Default API Roles):** Explicitly `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated` until Phase 5 Auth defines client policies.
2. **Policy Pattern (Applied to All 6 Tables):**
   ```sql
   ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
   ALTER TABLE tasks FORCE ROW LEVEL SECURITY;

   CREATE POLICY tasks_owner_isolation ON tasks
     FOR ALL
     TO app_runtime
     USING (owner_id = NULLIF(current_setting('app.current_owner_id', true), ''))
     WITH CHECK (owner_id = NULLIF(current_setting('app.current_owner_id', true), ''));
   ```
### 8.3 Fail-Closed Context Propagation (`DrizzleUnitOfWork` + `AsyncLocalStorage`)
- Governed by the exact per-frame `opMutex` + single-active-leaf protocol in **§6.2**:
  - `DrizzleUnitOfWork.runInTransaction` opens the root transaction with `root.boundOwnerId = null`, lazily binds `SELECT set_config('app.current_owner_id', $1, true)` (`is_local = true`) on the first repository call, pins `root.boundOwnerId`, restores `priorBoundOwnerId` if a nested `SAVEPOINT` rolls back, and throws `ForbiddenError` before SQL execution if any operation in the same root or nested transaction passes a different `ownerId`.
  - Non-transactional repository reads/writes run inside an implicit single-operation `BEGIN ... set_config(..., true) ... COMMIT` block so RLS is always enforced and pooled connections never carry stale owner context.
  - If `app.current_owner_id` is unset or empty (`NULL` or `''`), `NULLIF(..., '')` yields `NULL`, and `owner_id = NULL` evaluates to `UNKNOWN` (false)—returning `0` rows on `SELECT` and rejecting `INSERT`/`UPDATE`/`DELETE` with `42501 insufficient_privilege`.

### 8.4 Security Limitations of `app.current_owner_id` & Trusted-Runtime Threat Model
- **Trusted-Runtime Assumption:** Because `app_runtime` must be permitted to execute `SELECT set_config('app.current_owner_id', $1, true)`, custom-GUC RLS relies on a **trusted server runtime** (`FailClosedIdentityResolver` in Phase 1–4; verified auth sessions in Phase 5) being the sole caller holding `app_runtime` credentials.
- **What Custom-GUC RLS Defends Against:**
  1. Application-layer query omissions (forgetting `WHERE owner_id = $1`, flawed joins, or unguarded helper queries).
  2. Connection-pooler identity bleed across requests (`is_local = true` clears automatically on `COMMIT`/`ROLLBACK`, and unset GUCs fail closed).
  3. Direct client/PostgREST access (`anon` and `authenticated` roles have `REVOKE ALL`; `DATABASE_URL` is server-only).
  4. Silent privilege bypass (`app_runtime` has `NOBYPASSRLS` + `FORCE ROW LEVEL SECURITY`).
- **What Custom-GUC RLS Does NOT Defend Against (Explicit Limitations):**
  1. **Arbitrary SQL Injection / Server RCE:** Any attacker who achieves arbitrary SQL execution or RCE inside the Node.js server process using `app_runtime` credentials could execute `set_config('app.current_owner_id', '<victim>', true)` within a transaction. Mitigation relies on Drizzle parameterized queries (zero raw string-interpolated SQL), strict Zod input validation, and server runtime hardening.
  2. **End-User Cryptographic DB Identity:** PostgreSQL does not independently verify a user JWT signature inside `app.current_owner_id`. When Phase 5 Authentication (`OD-030`) introduces real user sessions/JWTs, RLS policies can optionally incorporate verified Supabase Auth claims (`auth.uid()::text`) or remain server-enforced after verified session extraction per Phase 5 architecture approval.

### 8.5 Connection Security & Secret Safety
- Enforce TLS (`sslmode=require` / Supabase SSL config) on remote Supabase pools.
- Never inspect `.env*` files, log connection URLs, or serialize raw DB error messages (`pg` error details stay server-side in redacted logs; `toSafeErrorPayload` returns safe `AppError` envelopes).

---

## 9. Migration & Rollback Strategy

1. **Four Isolated Supabase Environments ([DATABASE_DESIGN.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/DATABASE_DESIGN.md) §2):**
   - Dedicated, completely separate Supabase projects/databases must be maintained for:
     1. **Development** (dedicated Supabase dev project)
     2. **Automated Testing** (dedicated isolated Supabase test project: `DATABASE_URL_TEST` / `DATABASE_DIRECT_URL_TEST`)
     3. **Staging / Preview** (dedicated Supabase staging project)
     4. **Production** (dedicated Supabase production project)
   - Local PostgreSQL is not used unless explicitly approved; development and testing target separate dedicated Supabase projects.
2. **Drizzle Kit Forward-Only Workflow:**
   - Canonical schema defined in `src/repositories/drizzle/schema.ts`.
   - Migrations generated via `npx drizzle-kit generate` into `drizzle/` (committed to git upon PO commit authorization), reviewed manually, and augmented with explicit SQL migrations for `CHECK` constraints, PG 15+ column-specific `ON DELETE SET NULL (col)` composite FKs, `FORCE ROW LEVEL SECURITY` policies, and `app_runtime` grants.
   - Never edit already-applied migrations in place; all schema changes use forward migrations.
3. **Migration Validation & Rollback Approach:**
   - Every migration is tested in `WP-2D` against the isolated Supabase automated test database (`DATABASE_DIRECT_URL_TEST` / `DATABASE_URL_TEST`) by:
     1. Verifying PostgreSQL `server_version_num >= 150000` (required for column-specific `ON DELETE SET NULL (col)`).
     2. Applying migrations to a clean schema from scratch (`0` -> head).
     3. Verifying Drizzle schema parity (`drizzle-kit check` / `pg_catalog` introspection of columns, enums, constraints, composite FKs, partial indexes, `relforcerowsecurity`, and `rolbypassrls = false`).
     4. Validating a documented **rollback/recovery procedure**: forward compensating down-scripts for test/dev validation + pre-migration backup/PITR procedures for staging/production (`DATABASE_DESIGN.md` §8–9).
   - Destructive operations (`DROP TABLE`, `TRUNCATE`, resets) are strictly prohibited against development, staging, or production without explicit Product Owner authorization and are isolated exclusively to the automated test database (`DATABASE_URL_TEST`) during test runs.

---

## 10. Testing Strategy & Measurable Acceptance Thresholds

### 10.1 Test Separation (`package.json`)
- **Offline CI / Unit Suite (`npm test` / `npm run check`):** Continues to run fast, deterministic offline tests (`InMemory*` + mocked AI) with zero network/DB dependency.
- **PostgreSQL Integration & Security Suite (`npm run test:db`):** Dedicated Vitest config targeting `tests/integration/postgres/**` against isolated `DATABASE_URL_TEST` (fails closed if `DATABASE_URL_TEST` points to production or is misconfigured).

### 10.2 Required Test Coverage Matrix (§8 Compliance)
1. **Schema & Migration Correctness (`WP-2D`):** `server_version_num >= 150000` assertion, clean migration apply, idempotency, catalog introspection (enums, `CHECK` constraints, composite FKs with `ON DELETE SET NULL (parent_task_id)` / `(conversation_id)`, partial indexes), and test-DB rollback/re-apply verification.
2. **Repository Contract Parity (`WP-2E`):** Parameterized behavioral contract suite executed identically against `InMemory*` and `Drizzle*` repositories (all view filters, IANA DST `today`/`upcoming` bounds, `NULLS LAST` sorting for both `asc`/`desc`, case-insensitive `title`, cursor pagination, `excludeCompleted`, `clientRequestId` dedupe, bounded `listMessages`, `AgentRun` terminal transitions).
3. **Transaction & Unit of Work (`WP-2F`):**
   - Commit persistence and automatic rollback on error (`ConfirmationService` `CONFIRMED -> PENDING` rollback on `TASK_PURGE` failure `C-7`, and `C-2` `EXPIRED` persistence before throwing `ConflictError`).
   - **Nested transaction success:** `SAVEPOINT` + `RELEASE SAVEPOINT` commits both outer and inner mutations cleanly, including multi-level nesting (`depth = 0 -> 1 -> 2`).
   - **Inner rollback with outer transaction continuing:** Caught error inside nested `runInTransaction` executes `ROLLBACK TO SAVEPOINT` + `RELEASE SAVEPOINT`, reverts inner mutations and restores `root.boundOwnerId` (verifying outer mutations continue and commit cleanly without PostgreSQL `25P02` aborted-transaction errors).
   - **Repository operations inside nested transactions:** `TaskRepository` / `ConversationRepository` / `PendingActionRepository` calls inside `ChildFrame` execute via `ChildFrame.opMutex` without deadlocking against `ParentFrame.opMutex` (including `Promise.all` parallel reads inside a nested frame).
   - **Concurrent nested transaction attempts:** `Promise.all([uow.runInTransaction(A), uow.runInTransaction(B)])` inside the same outer transaction serialize cleanly (`sp_1` completes before `sp_2` starts) with **zero deadlocks and zero savepoint-ordering corruption**, even when `A` rolls back and `B` commits.
   - **Cross-owner access inside nested transactions:** Accessing `ownerB` inside a nested transaction when `ownerA` was bound in the outer (or earlier sibling) frame throws `ForbiddenError` before SQL execution; accessing `ownerA` inside `SAVEPOINT` followed by inner rollback restores `boundOwnerId` cleanly.
   - **Child-frame shutdown & in-flight operation settlement (`ACTIVE → CLOSING → CLOSED`):**
     - An unawaited repository operation started inside `ChildFrame` that finishes before child-frame closure drains cleanly while still marking `hadDanglingOpsAtClose` and rolling back the savepoint on callback return.
     - A queued repository operation waiting on `ChildFrame.opMutex` when the child callback returns is woken during `settleFrameInFlightOps`, sees `ChildFrame.state === "CLOSING"`, rejects with `ConflictError` without issuing SQL, and releases `ChildFrame.opMutex`.
     - A repository operation attempting to start after `ChildFrame` enters `CLOSING` (or `CLOSED`) is rejected immediately with `ConflictError` before entering `inFlightOps` or acquiring `opMutex`.
     - An operation failure during child-frame shutdown (both non-transport SQL error and simulated socket/connection loss) is settled safely, preserves the original `workError` when `work()` also threw or when cleanup fails, and marks `connectionBroken = true` when cleanup/transport fails.
     - Zero SQL execution occurs on `ChildFrame` after `RELEASE SAVEPOINT` or `ROLLBACK TO SAVEPOINT` (already-running SQL queries are explicitly awaited to wire completion rather than treated as cancelled).
     - Parent transaction continuation (and any queued sibling nested transaction) proceeds **only after** `ChildFrame` is 100% quiescent (`inFlightOps.size === 0`, `ChildFrame.state === "CLOSED"`, and `parentFrame.opMutex` released).
   - **Root-frame dangling operations & connection quiescence (`ACTIVE → CLOSING → CLOSED`):**
     - An unawaited repository operation (running or queued) when the root callback returns sets `hadDanglingOpsAtClose = true`, rejects queued/new operations without issuing SQL, awaits already-running SQL, **rolls back rather than committing**, executes zero SQL after root rollback, and releases `PoolClient` **only after** all root operations have settled and `RootFrame.state === "CLOSED"`.
     - Connection loss / rollback failure during root or child shutdown preserves `workError`, marks `connectionBroken = true`, and disposes of the broken client (`client.release(true)`).
   - **Non-transactional reads & closed-frame guards:** Reads outside `runInTransaction` enforce RLS; operations on a closed frame fail with `ConflictError`.
4. **RLS & Cross-Owner Isolation (`WP-2G`):** Executed under `app_runtime` (`NOBYPASSRLS`) on the isolated Supabase test database:
   - `rolbypassrls === false` assertion and `anon`/`authenticated` `REVOKE` verification.
   - Missing/empty `app.current_owner_id` fails closed (`0` reads, rejected writes with `42501`).
   - Owner A vs Owner B cross-read, cross-update, cross-delete, cross-conversation `appendMessage`, and cross-owner `parentTaskId` / `pending_actions` FK attempts rejected at **both** service and raw SQL/RLS layers.
5. **Concurrency, Optimistic Locking & Integrity (`WP-2H`):**
   - Parallel `Promise.all` `TaskService.update` / `complete` / `reopen` with same `expectedVersion` -> exactly 1 succeeds, competitors fail with `409 CONFLICT`.
   - Parallel `ConfirmationService.confirm` race on the same `PendingAction` -> exactly 1 succeeds, competitor receives `409 CONFLICT` (`already_resolved`).
   - Parallel `appendMessage` with identical `clientRequestId` -> single persisted message row via partial unique index.
   - `TASK_PURGE` blocked when active (`deletedAt IS NULL`), blocked without `CONFIRMED` `TASK_PURGE` proof, succeeds when trashed + confirmed while retaining `CONFIRMED` `pending_actions` row, sets child `parent_task_id = NULL` **while preserving child `NOT NULL owner_id`**, and conversation deletion sets `pending_actions.conversation_id = NULL` **while preserving `NOT NULL owner_id`**.
6. **Failure Injection & Full Regression (`WP-2I`):**
   - Simulated DB connection failure, pool exhaustion, query timeout, and trace-write failure (`ExecutionTraceService` must not mask primary chat/task success).
   - Full Phase 1 API + Service + Agent + Eval test suite executed against `createPostgresServicesRuntime()`.

### 10.3 Measurable Acceptance Thresholds
- **`npm run check`:** `0` TS errors, `0` ESLint errors/warnings, `100%` Prettier compliance across expanded allowlist, `100%` offline suite pass (`0` skipped).
- **`npm run test:db`:** `100%` pass rate across all PostgreSQL schema, repository parity, transaction, RLS, concurrency, failure-injection, and Phase 1 regression suites (`0` skipped).
- **Coverage on New Phase 2 Drizzle/UoW/Env Code:** `>= 95%` statements/lines and `>= 90%` branches (`100%` critical branch coverage on RLS context binding, optimistic locking, `PendingAction` single-use state transitions, and purge authorization).
- **Query Plans (`WP-2J`):** Zero unintended sequential scans on primary owner-scoped lookups (`EXPLAIN ANALYZE` verified on seeded dataset) and p95 local/test-DB repository query latency documented cleanly.

---

## 11. Risk Register

| Risk ID | Risk Description | Severity | Mitigation |
|---|---|---|---|
| **`R-2.1`** | **PgBouncer Transaction-Pool Context Bleed:** Session-level `SET` leaks `app.current_owner_id` across pooled HTTP requests. | **Critical** | Use **only** transaction-local `set_config('app.current_owner_id', $1, true)` inside explicit `BEGIN...COMMIT` blocks (`is_local = true`). Verify in `WP-2G` concurrency tests across pooled connections. |
| **`R-2.2`** | **Privileged DB Role Bypassing RLS (`TR-08`):** Connecting runtime via `postgres`/`service_role` silently disables RLS. | **Critical** | Enforce dedicated `app_runtime` role (`NOBYPASSRLS`) + `FORCE ROW LEVEL SECURITY` + automated `WP-2G` startup/test assertion verifying `rolbypassrls = false`. |
| **`R-2.3`** | **Non-UUID `projectId` or Lookup IDs (`22P02` Errors):** Phase 1 tests pass `"proj-1"` and `"missing-id"` (`boundedEntityIdSchema`). | **High** | Approve `project_id TEXT` slot in `OD-022` and pre-validate UUID syntax in Drizzle repo lookups before querying `uuid` columns (returning `null` cleanly instead of `500`). |
| **`R-2.4`** | **`PendingAction` & Composite FK `SET NULL` Traps:** Wrong FK on `pending_actions.resource_id` blocks `TASK_PURGE` or erases audit history; plain `ON DELETE SET NULL` on `(owner_id, parent_task_id)` or `(owner_id, conversation_id)` fails `NOT NULL owner_id` (`23502`). | **High** | Keep `pending_actions.resource_id` non-cascading; use PG 15+ column-specific `ON DELETE SET NULL (parent_task_id)` / `(conversation_id)` with `server_version_num >= 150000` gate and `< 15` fallback (`WP-2D`, `WP-2H`). |
| **`R-2.5`** | **`TaskRepository.list` SQL Sort/Cursor Drift:** SQL `NULLS FIRST` default on `DESC` or collation differences break parity with `InMemoryTaskRepository`. | **Medium** | Explicitly emit `NULLS LAST`, `LOWER(title)`, `CASE` priority rank, and `id ASC` tie-breaker in SQL and verify via parameterized parity tests (`WP-2E`). |
| **`R-2.6`** | **Unapproved P1 Scope / Scheduler Creep (`OD-019`/`OD-020`):** Prematurely building P1 tables, workers, or Redis. | **Medium** | Gate `OD-019`/`OD-020` cleanly in `WP-2A`; keep `WP-2C` strictly to the 6 approved P0 tables unless PO explicitly expands scope. |
| **`R-2.7`** | **Secret / Credential Exposure or Environment Cross-Contamination:** `.env` values or DB URLs leaked, or test suite pointed at dev/staging/prod Supabase DB. | **Critical** | Never inspect `.env*`; redact DB URLs; maintain 4 separate Supabase projects and fail-closed `DATABASE_URL_TEST` environment checks. |
| **`R-2.8`** | **Trusted-Runtime SQL Injection / GUC Spoofing:** `app_runtime` can invoke `set_config`, so arbitrary SQL execution would bypass custom-GUC RLS. | **High** | Use parameterized Drizzle queries exclusively (zero raw interpolated SQL), strict Zod validation, `SAVEPOINT`-safe `DrizzleUnitOfWork` lazy-bind-once guards, and document the trusted-runtime boundary (§8.4). |
| **`R-2.9`** | **Nested UoW Deadlock, `SAVEPOINT` Corruption or Dangling In-Flight SQL:** Shared non-reentrant mutex deadlocks nested repo calls, concurrent `Promise.all` nested transactions interleave `SAVEPOINT`/`RELEASE`, or unawaited ops continue running SQL past savepoint closure. | **High** | Enforce `"ACTIVE" → "CLOSING" → "CLOSED"` lifecycle, per-frame `opMutex` single-active-leaf protocol, and `inFlightOps` settlement prior to savepoint resolution/parent mutex release (§6.2); verify all scenarios in `WP-2F` PostgreSQL tests. |

---

## 12. Phase 2 Acceptance Criteria (`WP-2J` Sign-Off Checklist)

Phase 2 may be declared **CLOSED** only when every criterion below is met and formally accepted by the Product Owner:
1. All `WP-2A`–`WP-2J` work packages completed, tested, and individually accepted by the PO.
2. `OD-019` through `OD-024` formally approved and recorded in [OPEN_DECISIONS_REGISTER.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/OPEN_DECISIONS_REGISTER.md).
3. Approved schema, ERD, RLS, migration, and test docs (`DATABASE_ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `DATABASE_MIGRATION_STRATEGY.md`, `DATABASE_SECURITY_AND_RLS.md`, `DATABASE_TEST_STRATEGY.md`, `PHASE_2_FINAL_ACCEPTANCE_REPORT.md`) complete and consistent with RTM.
4. Four isolated Supabase environments (development, automated testing, staging/preview, production) configured/validated cleanly without secret exposure; migrations reproduce from scratch on isolated test and dev databases (`server_version_num >= 150000` verified) with rollback/recovery runbook validated.
5. `Drizzle*` repositories and `DrizzleUnitOfWork` (`"ACTIVE" → "CLOSING" → "CLOSED"` frame lifecycle, per-frame `opMutex` single-active-leaf protocol, `inFlightOps` quiescence before `SAVEPOINT` resolution/parent release, lazy-bind-once `ownerId` with rollback restoration, sequentialized `SAVEPOINT` nesting, cross-owner tx rejection, deadlock-free nested repo calls) satisfy all Phase 1 contracts with `100%` contract parity.
6. `FORCE ROW LEVEL SECURITY`, `app_runtime` (`NOBYPASSRLS`) vs `app_migrator` role separation, and trusted-runtime threat-model bounds verified via independent two-owner and unset-context tests.
7. Optimistic concurrency (`expectedVersion`), confirmation single-use + expiry persistence, `clientRequestId` idempotency, `TASK_PURGE` integrity, and column-specific `ON DELETE SET NULL (col)` preserving `NOT NULL owner_id` verified under concurrent PostgreSQL tests.
8. `npm run check` (`tsc`, `eslint`, `prettier`, offline unit tests) and `npm run test:db` (PostgreSQL integration, failure injection, and Phase 1 regression suites) pass with `0` failures and `0` skipped tests.
9. Zero unresolved Critical/High defects, zero `.env`/secret leaks, zero UI/auth/live-LLM scope creep, and explicit statement that Phase 2 completion does not imply production readiness.

> **Formal Closure Disposition (`2026-12-17`):** Product Owner formally accepted `WP-2A`–`WP-2J` (`PHASE 2 STATUS: COMPLETE — WITH OUTSTANDING TECHNICAL DEBT`), explicitly carrying `TR-WP2D-01` (Criteria 4, 6-role separation, and Criteria 7 cross-connection committed stress on isolated Supabase/PG projects) into `technical_debt.md` for Phase 4/5 resolution without falsifying environment-isolation or production readiness.

---

## 13. Estimated Implementation Sequence & Governance Loop

1. **Completed & Formally Accepted (`WP-2A` through `WP-2G`, `2026-12-16`–`2026-12-17`):** Architecture & `OD-019`–`OD-024` (`WP-2A`), PG/Drizzle foundation (`WP-2B`), P0 schema (`WP-2C`), migrations (`WP-2D`), persistent repositories (`WP-2E`), `DrizzleUnitOfWork` & `/api/ready` (`WP-2F`), and `FORCE RLS` + `app_runtime` two-owner security verification (`WP-2G`).
2. **Completed & Formally Accepted (`WP-2H`, `WP-2I`, `WP-2J`, `2026-12-17`):**
   - `WP-2H`: Deterministic parallel-writer/confirmation/idempotency race tests ([tests/unit/repositories/concurrency-and-integrity.test.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/tests/unit/repositories/concurrency-and-integrity.test.ts)) and live PostgreSQL hierarchy/`CHECK`/FK/`expectedVersion`/`TASK_PURGE`/audit-survival tests ([tests/integration/postgres/concurrency-and-integrity.test.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/tests/integration/postgres/concurrency-and-integrity.test.ts)); committed cross-connection race tests remain explicitly tracked as **BLOCKED** under `TR-WP2D-01` ([WP_2H_IMPLEMENTATION_COMPLETION_REPORT.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/WP_2H_IMPLEMENTATION_COMPLETION_REPORT.md)).
   - `WP-2I`: Deterministic failure-injection tests ([tests/unit/repositories/failure-injection.test.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/tests/unit/repositories/failure-injection.test.ts)) and live Supabase PG `17.12` Phase 1 API/Agent/SSE/Trace regression tests ([tests/integration/postgres/phase1-regression-pg.test.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/tests/integration/postgres/phase1-regression-pg.test.ts)) ([WP_2I_IMPLEMENTATION_COMPLETION_REPORT.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/WP_2I_IMPLEMENTATION_COMPLETION_REPORT.md)).
   - `WP-2J`: `EXPLAIN (ANALYZE, BUFFERS)` query-plan & repository latency audit ([tests/integration/postgres/query-plans-and-latency.test.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/tests/integration/postgres/query-plans-and-latency.test.ts)), security/reliability audit, documentation reconciliation, and consolidated [PHASE_2_FINAL_ACCEPTANCE_REPORT.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/PHASE_2_FINAL_ACCEPTANCE_REPORT.md).
3. **Formal Phase 2 Closure Status:** **`PHASE 2 STATUS: COMPLETE — WITH OUTSTANDING TECHNICAL DEBT`** (`TR-WP2D-01` preserved; Phase 2 does **not** establish production readiness; Phase 3 UI coding has **not** started and awaits separate Product Owner authorization for Phase 3 planning `OD-025`–`OD-027`).
