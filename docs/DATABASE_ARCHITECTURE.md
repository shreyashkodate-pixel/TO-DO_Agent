# Database Architecture Specification (`WP-2A`)
## TO-DO — Supabase PostgreSQL + Drizzle ORM Persistence Layer

**Project:** TO-DO *(temporary project name; official application name pending Product Owner decision)*  
**Work Package:** Phase 2 — `WP-2A` (Database Architecture & Decision Closure)  
**Status:** **APPROVED (`WP-2A` Accepted by Product Owner `2026-12-16`; `OD-019`–`OD-024` Option A Approved)**  
**Date:** `2026-12-16`  
**Verified Baseline:** `main...origin/main` at `ad23b6ac2b63c37dd78350b974c4dcbc6ac4b67a`  
**Authoritative Baselines:** [DATABASE_DESIGN.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/DATABASE_DESIGN.md), [PHASE_2_MASTER_IMPLEMENTATION_PLAN.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/PHASE_2_MASTER_IMPLEMENTATION_PLAN.md), [ARCHITECTURE_DECISION_RECORDS.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/ARCHITECTURE_DECISION_RECORDS.md), [OPEN_DECISIONS_REGISTER.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/OPEN_DECISIONS_REGISTER.md)

---

## 1. Architectural Purpose & Invariants

This document defines the target Phase 2 PostgreSQL database architecture for TO-DO. It preserves every accepted Phase 1 architectural boundary, domain invariant, application service contract, and security guarantee while replacing ephemeral in-memory storage with durable **Supabase PostgreSQL (>= 15)** via **Drizzle ORM** and **Drizzle Kit**.

**Core Invariants Preserved:**
1. **Dependency Flow:** `Agent → Orchestrator → Tool → Permission Check → Validation → Application Service → Repository Interface → Drizzle Adapter → Supabase PostgreSQL`.
2. **Domain & Service Purity:** `src/domain/`, `src/validation/`, `src/lib/`, `src/infrastructure/`, `src/services/`, `src/agent/**`, and `src/app/api/**` never import `drizzle-orm`, `drizzle-kit`, `@supabase/*`, or `pg`.
3. **Unchanged Phase 1 Contracts:** `UnitOfWork`, `TaskRepository`, `ConversationRepository`, `PendingActionRepository`, `AgentRunRepository`, `IdentityResolver`, and all 15 HTTP API endpoints keep their exact Phase 1 signatures and outward behavior.
4. **Dual Runtime Modes:** `STORAGE_MODE=memory` (default for offline unit tests and CI `npm run check`) and `STORAGE_MODE=postgres` (for PostgreSQL integration tests `npm run test:db` and persistent runtime).

---

## 2. System & Layer Topology

```mermaid
flowchart LR
  API["Next.js App Router API (src/app/api/**)"] --> SVC["Shared Application Services (src/services/*)"]
  TOOLS["Agent Tools (src/agent/tools/*)"] --> SVC
  SVC --> PORTS["Repository & UoW Interfaces (src/repositories/*.ts)"]
  SVC --> RUNTIME["Runtime Composition (in-memory-runtime.ts / postgres-runtime.ts)"]
  RUNTIME --> MEM["InMemory Repositories + InMemoryUnitOfWork"]
  RUNTIME --> DRZ["Drizzle Repositories + DrizzleUnitOfWork (src/repositories/drizzle/*)"]
  DRZ --> ALS["AsyncLocalStorage Frame Stack (ACTIVE/CLOSING/CLOSED, Per-Frame opMutex, inFlightOps, BoundOwnerId)"]
  DRZ --> POOL["pg.Pool (DATABASE_URL / DATABASE_URL_TEST — app_runtime NOBYPASSRLS)"]
  POOL --> PG["Supabase PostgreSQL >= 15 (FORCE ROW LEVEL SECURITY)"]
  DK["Drizzle Kit CLI (drizzle.config.ts)"] --> DIRECT["Direct Connection (DATABASE_DIRECT_URL / DATABASE_DIRECT_URL_TEST — app_migrator)"]
  DIRECT --> PG
```

### 2.1 ESLint Boundary Adaptation (`WP-2B`)
- In [eslint.config.mjs](file:///Users/apple/Documents/Projects/TO-DO_Agent/eslint.config.mjs), `FORBIDDEN_DB_PACKAGES` (`drizzle-orm`, `drizzle-kit`, `@supabase/*`, `pg`) is currently blocked across all `src/**/*.{ts,tsx}` files, and `boundaries/no-unknown-files` is set to `error`.
- In `WP-2B`:
  - Register `{ type: "repositories-drizzle", pattern: "src/repositories/drizzle/**" }` (prior to generic `repositories` matching, or refine `repositories` to `src/repositories/*.ts` and `src/repositories/in-memory/**`).
  - Permit `drizzle-orm` and `pg` imports **exclusively** within `src/repositories/drizzle/**` (plus `drizzle.config.ts` at root).
  - Keep `drizzle-kit` and `@supabase/*` forbidden across all `src/**` layers, and keep `drizzle-orm` / `pg` forbidden in `domain`, `validation`, `lib`, `infrastructure`, `services`, `agent-*`, `app-api`, and `components`.
  - Bridge `DrizzleUnitOfWork` and `Drizzle*Repository` into `src/services/postgres-runtime.ts` through factory/wiring helpers or approved `repositories` barrel contracts without leaking Drizzle types into `services`.

---

## 3. Four Isolated Supabase Environments

Per [DATABASE_DESIGN.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/DATABASE_DESIGN.md) §2 and Phase 2 governance, TO-DO maintains **four completely isolated Supabase projects/databases**:

| Environment | Purpose | Runtime Var (Pooled `app_runtime`) | Migration Var (Direct `app_migrator`) | Notes |
|---|---|---|---|---|
| **1. Development** | Local developer app runtime | `DATABASE_URL` | `DATABASE_DIRECT_URL` | Never shared with automated tests or staging/prod |
| **2. Automated Testing** | `npm run test:db` & `WP-2D`–`WP-2I` | `DATABASE_URL_TEST` | `DATABASE_DIRECT_URL_TEST` | Isolated disposable test data; destructive resets allowed **only** here in test harness |
| **3. Staging / Preview** | Pre-release verification | `DATABASE_URL` (Staging env) | `DATABASE_DIRECT_URL` (Staging env) | Daily backups; never targeted by automated destructive tests |
| **4. Production** | Future live workload (Phase 5) | `DATABASE_URL` (Prod env) | `DATABASE_DIRECT_URL` (Prod env) | Daily backups + PITR; zero destructive scripts; auth gated (`OD-030`) |

- Local PostgreSQL is **not** assumed or required.
- Runtime handlers **never** receive migration credentials (`DATABASE_DIRECT_URL*`).
- `src/infrastructure/env.ts` validates variable presence, URL scheme (`postgresql://` / `postgres://`), bounded `DB_POOL_MAX` (default `10`), and `DB_STATEMENT_TIMEOUT_MS` (default `10000`) **without ever reading `.env*` files from agent tooling or logging raw connection strings**.

---

## 4. `DrizzleUnitOfWork` Transaction & Concurrency Architecture

To preserve `UnitOfWork.runInTransaction<T>(work: () => Promise<T>): Promise<T>` unchanged while guaranteeing deadlock-free nested transactions, strict LIFO `SAVEPOINT` serialization, full quiescence before cleanup, and fail-closed RLS binding, `DrizzleUnitOfWork` implements the **Per-Frame `opMutex` + Single-Active-Leaf `AsyncLocalStorage` Stack** with an explicit **`ACTIVE → CLOSING → CLOSED`** lifecycle:

### 4.1 State Structures
- `FrameState = "ACTIVE" | "CLOSING" | "CLOSED"`
- **`RootTxState`:** `{ txId, client: PoolClient, db, state: FrameState, boundOwnerId: OwnerId | null, nextSavepointSeq: number, connectionBroken: boolean }`
- **`PgTransactionFrame`:** `{ frameId, depth: number, parent: PgTransactionFrame | null, root: RootTxState, state: FrameState, opMutex: AsyncMutex, inFlightOps: Set<Promise<void>>, hadDanglingOpsAtClose: boolean }`

### 4.2 Lifecycle & Settlement Guarantees
1. **Root Transactions (`txStorage.getStore() === undefined`):**
   - Checks out one `PoolClient`, executes `BEGIN`, runs `txStorage.run(RootFrame, work)`.
   - When `work()` returns or throws, **synchronously** transitions `RootFrame.state = "CLOSING"` and `RootTxState.state = "CLOSING"`, snapshots `[...RootFrame.inFlightOps]`, sets `hadDanglingOpsAtClose = true` if non-empty, rejects new/queued ops without SQL, and awaits already-running ops (`Promise.allSettled`).
   - If `hadDanglingOpsAtClose` is true, **always rolls back rather than committing** (never silently committing detached operations).
   - Preserves `workError` (or dangling-ops `ConflictError`) across cleanup errors, marks `connectionBroken = true` on transport/rollback failure, transitions both states to `"CLOSED"`, and releases `client` via `client.release(RootTxState.connectionBroken)` **only after all root ops settle**.
2. **Repository Operations (`uow.withOwnerScope(ownerId, fn)`):**
   - Validates `isValidOwnerIdFormat(ownerId)`.
   - Inside an active frame: checks `areAncestorsActive(frame) && !connectionBroken` before and after acquiring `frame.opMutex` (current leaf frame's mutex, never an ancestor's), registers synchronously in `frame.inFlightOps` prior to `await`, cross-checks optional ambient `OwnerContext`, performs **lazy-bind-once** (`SELECT set_config('app.current_owner_id', $1, true)` if `boundOwnerId === null`, else rejects `otherOwnerId !== boundOwnerId` with `ForbiddenError` before SQL), runs `fn(db)`, marks `connectionBroken` on socket errors, and cleans up in `finally`.
   - Outside `runInTransaction` (e.g., read-only `TaskService.getById`/`list`): wraps the single query in `BEGIN → set_config(..., true) → query → COMMIT` (or `ROLLBACK`) so RLS is unconditionally active and pooling remains stateless.
3. **Nested `runInTransaction()` (`SAVEPOINT`s & Quiescence):**
   - Registers in `parentFrame.inFlightOps`, acquires `parentFrame.opMutex` (serializing concurrent `Promise.all` sibling nested transactions cleanly), snapshots `priorBoundOwnerId`, allocates monotonic `sp_${++nextSavepointSeq}`, issues `SAVEPOINT`, and creates `ChildFrame` (`depth + 1`) with a **fresh unlocked `ChildFrame.opMutex`**.
   - On callback return or throw, synchronously sets `ChildFrame.state = "CLOSING"`, settles `ChildFrame.inFlightOps` via `Promise.allSettled` (awaiting already-running SQL to wire completion rather than pretending cancellation, while rejecting queued ops on `ChildFrame.opMutex` without SQL).
   - Only after `ChildFrame` is 100% quiescent: runs `RELEASE SAVEPOINT` (commit path) or `ROLLBACK TO SAVEPOINT` + `RELEASE SAVEPOINT` and **restores `root.boundOwnerId = priorBoundOwnerId`** (abort path, preserving `primaryError` if cleanup fails and marking `connectionBroken = true`), transitions `ChildFrame.state = "CLOSED"`, and releases `parentFrame.opMutex`.

---

## 5. Runtime Composition & `/api/ready` Integration (`WP-2F`)

- `createPostgresServicesRuntime(options)` (mirroring [in-memory-runtime.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/services/in-memory-runtime.ts)) composes `DrizzleUnitOfWork` and all four `Drizzle*Repository` instances with `TaskService`, `ConversationService`, `ConfirmationService`, and `ExecutionTraceService`.
- [src/app/api/_lib/runtime.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/app/api/_lib/runtime.ts) selects `createInMemoryServicesRuntime` when `STORAGE_MODE=memory` and `createPostgresServicesRuntime` when `STORAGE_MODE=postgres`.
- [src/app/api/ready/route.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/app/api/ready/route.ts) executes a bounded `SELECT 1` probe in `postgres` mode (returning safe `503` without credentials/URLs if unreachable, while `OD-010` keeps `modelFactory: "mock_ready"`).

---

## 6. Proposed Open Decisions Summary (`OD-019`–`OD-024`, Awaiting PO Approval)

| Decision | Topic | Proposed Resolution (`Option A`) | Status |
|---|---|---|---|
| `OD-019` | Scheduler & Outbox | Transactional DB outbox + `pg_cron` target design; **defer DDL & workers** to P1 Scheduling (no Redis/Celery) | **OPEN (Proposed)** |
| `OD-020` | Recurrence Model | Structured JSONB cadence + IANA timezone + on-completion/horizon generation; **defer DDL** to P1 Scheduling | **OPEN (Proposed)** |
| `OD-021` | `owner_id` Type | `TEXT NOT NULL CHECK (owner_id ~ '^[A-Za-z0-9._:-]{1,128}$')` | **OPEN (Proposed)** |
| `OD-022` | Physical Schema & Cascades | 6 P0 tables, `TEXT` nullable `project_id` slot, PG 15+ column-specific `ON DELETE SET NULL (col)` composite FKs, non-cascading `pending_actions.resource_id` | **OPEN (Proposed)** |
| `OD-023` | RLS & Role Separation | `app_runtime` (`NOBYPASSRLS`) + `app_migrator` + `FORCE RLS` + `set_config` + `anon`/`authenticated` `REVOKE ALL` + trusted-runtime threat model | **OPEN (Proposed)** |
| `OD-024` | Retention & Recovery | Pre-write trace redaction, `30d` Trash / `90d` trace & terminal confirmation retention, `RPO <= 15m` / `RTO <= 1h` prod PITR targets | **OPEN (Proposed)** |
