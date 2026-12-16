# WP-1B Implementation Plan — Domain Models, Identity Resolution, Repositories & Orchestration Ports

**Prepared by:** Principal Software Architect, Senior Backend Engineer & QA Architect  
**Date:** 2026-12-16 (Revision 11 — Resolved `C-18` `C16-T03` Nested Mutex Lifecycle & `C16-T04` Failure-Mode Distinction)  
**Review History Preserved:** `C-1`–`C-9` (transaction isolation, persisted expiry, trusted identity boundary, deferred `Project`, confirmation-protected purge, `AsyncLocalStorage` context lifecycle, atomic confirm+mutation, synthetic trust hierarchy, and `"ACTIVE" → "CLOSING" → "CLOSED"` operation settlement), `C-10` (nested `runInTransaction` promises tracked by parent frame), `C-11` (nested savepoint snapshot isolation & concurrent parent/sibling operations via per-frame delta overlays), `C-12` (multi-level ancestor conflict propagation, read-set propagation, stable MVCC read views, atomic pre-merge validation, and nested rollback safety), `C-13` (separation of uncommitted write allocation from commit-time visibility versions and per-ancestor snapshot cutoffs), `C-14` (MVCC collection snapshots with `PredicateWatch` phantom-read prevention and strengthened `C14-T02` commit-time conflict checks), `C-15` (exception-safe `try/finally` rollback, guaranteed `"CLOSED"` transitions for child and root frames, guaranteed `txMutex` release, parent preservation on nested conflict, settled `inFlightOps` prior to cleanup, and idempotent cleanup on `detectConflicts` failures), `C-16` (root frame-init inside `try/finally` for mutex release and original-error preservation across cleanup/pruning faults), `C-17` (eliminated unreachable `!hasPrimaryError && !committed` branches, established explicit two-phase cleanup-error policy, and corrected `C16-T03` and `C16-T05` reachability and unconstructed-frame assertions), and `C-18` (corrected `C16-T03` Case C nested mutex lifecycle so `txMutex` stays locked while parent `F0` remains active and unlocks only when `F0` exits `commitRoot`, and corrected `C16-T04` to explicitly distinguish pre-commit settlement failure, rollback cleanup failure, post-commit history-pruning failure, and error-unwinding history-pruning failure).  
**Phase / Work Package:** Phase 1 / `WP-1B` — Domain Models, Identity Resolution, Repository Interfaces, In-Memory Implementations & Orchestration Ports  
**Baseline Verified:** Git `main...origin/main` at commit `dafeec9` | `WP-1A` Formally Accepted (`PASS`)  
**Status:** Planning Artifact Only — **Awaiting explicit Product Owner approval before implementation**

---

## 1. Executive Summary

`WP-1B` establishes the pure, framework-independent domain core, server-side ownership boundary (`IdentityResolver`), pure timezone/natural-date helpers, repository contracts with deterministic atomic in-memory adapters, and pure domain orchestration persistence ports (`ConversationHistoryPort`, `ExecutionTracePort`) for the TO-DO (`SHREYZ`) backend.

Following `WP-1A` (Backend Foundation & Tooling — formally accepted `PASS`), `WP-1B` creates all domain entities, value objects, lifecycle invariants, and persistence abstractions needed by `WP-1C` (Shared Application Services), `WP-1D` (Orchestrator, Agents, Tools & Streaming), and `WP-1E` (API Routes & Phase 1 Verification), while strictly maintaining:
- **Zero database dependencies or schemas** (`drizzle-orm`, `drizzle-kit`, `@supabase/*`, `pg` remain forbidden until Phase 2).
- **Zero application services, agents, tools, or API routes** (`WP-1C`–`WP-1E` remain excluded).
- **Zero live LLM SDKs or calls** (`OD-010` remains `OPEN`).
- **Zero frontend UI components** (`src/components/` remains absent until Phase 3).
- **Zero authentication/session implementation** (Phase 5 deferred; `OD-006` fail-closed `IdentityResolver` only).

### 1.1 Revision History

| Revision | Date | Key Changes & Addressed Review Findings |
|---|---|---|
| **Rev 0** | 2026-12-15 | Initial `WP-1B` domain, identity, repository interface/in-memory, and orchestration port specification. |
| **Rev 1** | 2026-12-15 | Addressed `C-1`–`C-5` (tx isolation/rollback, persisted `EXPIRED`, trusted identity, deferred `Project` per `OD-WP1B-01`, Trash-gated `TASK_PURGE`); incorporated `OD-WP1B-02`. |
| **Rev 2** | 2026-12-15 | Addressed `C-6`–`C-8` (`AsyncLocalStorage` closed-context guards, atomic confirm+mutation rollback/retry, synthetic trust hierarchy) and Zod/RTM cross-doc reconciliation. |
| **Rev 3** | 2026-12-15 | Addressed `C-9` (unfinished in-flight tx ops tracking, `"ACTIVE" → "CLOSING" → "CLOSED"` lifecycle, settlement before commit/rollback). |
| **Rev 4** | 2026-12-15 | Addressed `C-10` (parent-frame tracking of nested `runInTransaction` execution promises and nested settlement isolation). |
| **Rev 5** | 2026-12-15 | Addressed `C-11` (Option C per-frame delta overlays avoiding full-store snapshot clobbering across concurrent parent/sibling scopes). |
| **Rev 6** | 2026-12-15 | Addressed `C-12` (multi-level ancestor conflict detection, read/write-set upward propagation, atomic pre-merge validation, `C12-T01`–`C12-T07`). |
| **Rev 7** | 2026-12-16 | Addressed `C-13` (separated private `localOpSeq` write allocation from commit-time `committedSeq`/`localCommitSeq` + inherited `ancestorCutoffs`; `C13-T01`–`T05`) and `C-14` (MVCC collection snapshots + `PredicateWatch` phantom detection; `C14-T01`–`T05`). |
| **Rev 8** | 2026-12-16 | **Addressed `C-15`:** Wrapped `commitNested` and `commitRoot` (specifically around `detectConflicts`) in deterministic `try/finally` idempotent rollback guaranteeing `"CLOSED"` frame/root state transitions, `txMutex` release, parent preservation on child conflict, post-settlement cleanup ordering, original error preservation, and added `C15-T01`–`C15-T06`. **Strengthened `C14-T02`:** Explicit commit-time `ConflictError`, atomic rollback, and cleanup assertions after matching task deletion. |
| **Rev 9** | 2026-12-16 | **Addressed `C-16`:** Moved root `beginTransaction(null)` inside `commitRoot`'s `try/finally` block so initialization failures always release `txMutex`; isolated cleanup (`settleFrameInFlightOps`, `rollbackFrame`) and `store.pruneUnreferencedHistory()` inside non-masking exception guards (`hasPrimaryError` + `forceFrameClosedEmergency`) so secondary cleanup/pruning failures never overwrite the original `ConflictError`/work error and `txMutex` always releases cleanly; added `C16-T01`–`C16-T05`. |
| **Rev 10** | 2026-12-16 | **Addressed `C-17`:** Eliminated the unreachable `if (hasSecondaryError && !hasPrimaryError && !committed)` (and nested `!hasPrimaryError`) dead branches by formalizing a reachable **Two-Phase Cleanup-Error Policy**: (1) when `work()` succeeds without error, pre-commit closing settlement (`await settleFrameInFlightOps`) executes inside `try` so settlement/cleanup errors propagate cleanly while `finally` closes the frame and releases `txMutex`; (2) all `finally` abort cleanup (`safeBestEffortAbortCleanup`) and history GC (`safeBestEffortPruneHistory`) are strictly non-throwing best-effort guards (with optional diagnostic hooks) so unwinding primary errors (`InitError`, `workError`, `ConflictError`) and committed results are never masked. Updated `C16-T03` (reachable pre-commit vs. post-error cleanup paths) and `C16-T05` (distinguishing unconstructed-`frame === undefined` init failure vs. post-init frame cleanup assertions). |
| **Rev 11** | 2026-12-16 | **Addressed `C-18`:** Corrected `C16-T03` Case C to reflect the nested `txMutex` lifecycle (`commitNested` never releases `txMutex`; while parent `F0` catches nested `F1`'s failure and remains `"ACTIVE"`, `F0.root.state === "ACTIVE"` and `store.txMutex.isLocked() === true`, transitioning to `"CLOSED"` and `isLocked() === false` only after `F0` exits `commitRoot`). Corrected `C16-T04` to explicitly distinguish pre-commit settlement failure, rollback cleanup failure, history-pruning failure after successful commit (`R1` resolves cleanly with persisted writes while `R2` succeeds afterward), and history-pruning failure while unwinding another error. |

---

## 2. Authoritative Source Analysis

All sources below were directly inspected (disregarding non-existent `ARCHITECTURE.md`, `PHASES.md`, and `SECURITY.md`):

| Source Document | Exact Path | Authoritative Role for `WP-1B` |
|---|---|---|
| Product Requirements | `docs/PRD.md` | P0 core task lifecycle, Trash/restore (`§6.1`), Traditional/Agentic parity (`§5.3`), deferred auth with day-1 server ownership (`§10`). |
| Software Requirements | `docs/SRS.md` | `FR-TASK-001`–`010`, `FR-VIEW-001`/`003`, `FR-SCHED-001`/`005`, `FR-TRAD-001`–`004`, `FR-AGENT-005`/`010`, `FR-CONV-001`/`002`/`004`–`007`, `NFR-SEC-001`–`004`, `NFR-REL-001`–`002`, `NFR-OBS-001`, `NFR-TIME-001`. |
| Multi-Agent Architecture | `docs/MULTI_AGENT_ARCHITECTURE.md` | Orchestration lifecycle (`§6`), pending confirmation rules (`§10`), bounded context (`§12`), execution trace metadata (`§14`). |
| Database Design | `docs/DATABASE_DESIGN.md` | Conceptual entity fields & ownership constraints (`§3`–`§5`, `§7`) used to ensure Phase 1 domain/repository contracts align seamlessly with Phase 2 Drizzle/Supabase PostgreSQL. |
| API Specification | `docs/API_SPECIFICATION.md` | Error code to HTTP mapping (`§6`), pagination/sort allowlists (`§5`), confirmation endpoints (`§3.7`). |
| Testing Strategy | `docs/TESTING_STRATEGY.md` | Unit, isolation, confirmation replay/expiry, and deterministic mock test requirements (`§2`, `§3.2`, `§3.9`, `§3.10`). |
| Implementation Roadmap | `docs/IMPLEMENTATION_ROADMAP.md` | Phase 1 boundaries (`§4`: backend behind repository interfaces and deterministic doubles; no DB, UI, or auth). |
| Open Decisions Register | `generated/OPEN_DECISIONS_REGISTER.md` | Approved `OD-001`–`OD-009`; open `OD-010`–`OD-031` (notably `OD-017`, `OD-018`, `OD-021`, `OD-022`). |
| ADR Register | `generated/ARCHITECTURE_DECISION_RECORDS.md` | `ADR-001`–`ADR-010` governing P0-only scope, `status` enum, soft-delete/restore/purge, `MEDIUM` default priority, `parentTaskId`, fail-closed `IdentityResolver`, and `8`/`30`/`10m` limits. |
| Traceability Matrix | `generated/REQUIREMENTS_TRACEABILITY_MATRIX.md` | Maps P0 `FR-*`/`NFR-*` and `GAP-RTM-01`–`07` to `WP-1B`–`WP-1E`. |
| Phase 1 Readiness & WP-1A Plan | `generated/PHASE_1_READINESS_REPORT.md`, `generated/WP_1A_IMPLEMENTATION_PLAN.md` (Rev 6) | Defines canonical `WP-1A`–`WP-1E` work-package split and the 12-layer ESLint import-boundary matrix. |
| Progress & Debt Registers | `progress.md`, `technical_debt.md` | Tracks baseline commit `dafeec9`, active Phase 1 open items (`OD-010`, `OD-013`, `OD-017`, `OD-018`, `CR-04`, `TR-WP1A-01`), and Prettier allowlist maintenance rule. |

*(Note: The prompt mentioned `generated/IMPLEMENTATION_ROADMAP.md`, `SRS.md`, `MULTI_AGENT_ARCHITECTURE.md`, and `DATABASE_DESIGN.md`; in the actual repository, these live at `docs/IMPLEMENTATION_ROADMAP.md`, `docs/SRS.md`, `docs/MULTI_AGENT_ARCHITECTURE.md`, and `docs/DATABASE_DESIGN.md`.)*

---

## 3. Work-Package Sequence Reconciliation

### 3.1 Proposed vs. Repository Baseline Sequence
The proposed Phase 1 sequence matches **100%** of the repository's authoritative Phase 1 breakdown (`generated/PHASE_1_READINESS_REPORT.md` §4, `generated/REQUIREMENTS_TRACEABILITY_MATRIX.md` §1, `generated/WP_1A_IMPLEMENTATION_PLAN.md` §11, and `progress.md` §2):
- **`WP-1A`:** Backend Foundation & Tooling — **Formally Accepted (`PASS`)**.
- **`WP-1B`:** Domain Models, Identity Resolution, Repository Interfaces & In-Memory Implementations (+ pure `lib/date-time` helpers & `src/domain/ports/`).
- **`WP-1C`:** Shared Application Services (`TaskService`, `ConversationService`, `ConfirmationService`).
- **`WP-1D`:** Model Factory, Main Orchestrator, Specialized Agents, Tools, Permissions & Streaming.
- **`WP-1E`:** Next.js API Routes, HTTP Adapters & Phase 1 Verification Suite.

### 3.2 Identified Conflicts & Architectural Resolutions

| # | Conflict / Tension Found | Exact Source & Section | Architectural Consequence | Recommended Consistent Resolution |
|---|---|---|---|---|
| **C-1** | **Earlier Session-Recovery Prompt Grouping vs. Repo Baseline** | Earlier `SESSION RECOVERY` prompt §4 vs. `PHASE_1_READINESS_REPORT.md` §4, `progress.md` §2, `RTM.md` §1, `WP_1A_IMPLEMENTATION_PLAN.md` §11 | Earlier recovery prompt grouped Services into `WP-1B` and omitted API routes; repo baseline isolates Services in `WP-1C` and API routes in `WP-1E`. | **Adopt the canonical repo baseline** (`WP-1B` = Domain + Identity + Repositories + Ports; `WP-1C` = Services; `WP-1D` = Agents/Tools/Orchestrator/Streaming; `WP-1E` = API Routes + Phase 1 Verification), matching this prompt's §3. |
| **C-2** | **`Project` Entity in `WP-1B` Scope vs. `OD-001` (`ADR-002`)** | This prompt §4.A lists `Project` vs. `OPEN_DECISIONS_REGISTER.md` `OD-001` (`ADR-002`), `SRS.md` §3.3 (`FR-PROJ-001`–`002` = `P1`), `DATABASE_DESIGN.md` §4.2, `OD-022` | `OD-001` explicitly deferred Projects/Categories/Tags to P1; `OD-022` leaves project deletion/cascade rules `OPEN`. Building a `Project` repository/lifecycle in `WP-1B` violates `OD-001` and invents unapproved cascade rules. | **RESOLVED (`OD-WP1B-01` APPROVED):** Keep `Project` entity, `ProjectRepository`, `ProjectService`, and Project CRUD/tools **deferred to P1 per `OD-001`**. Retain only a nullable `projectId: ProjectId | null` reference slot on `Task`. |
| **C-3** | **`IdentityResolver` Runtime Placement vs. `domain` Layer Purity** | `WP_1A_IMPLEMENTATION_PLAN.md` §3.2 (`domain` forbids `infrastructure`), §11 (`IdentityResolver` runtime in `WP-1B`) | If runtime `DevTestSyntheticIdentityResolver` lived inside `src/domain/`, it would need `src/infrastructure/env.ts` and `src/infrastructure/errors.ts`, violating §3.2 (`domain` ↛ `infrastructure`). | Place pure types & `IdentityResolver` interface in **`src/domain/identity.ts`**, and place the fail-closed runtime implementation (`FailClosedIdentityResolver`) in **`src/infrastructure/identity-resolver.ts`** (which is allowed to import `domain` + `infrastructure/env` + `infrastructure/errors`). |
| **C-4** | **`repositories` Layer & `src/validation/` Rule in `eslint.config.mjs`** | `WP_1A_IMPLEMENTATION_PLAN.md` §3.2 vs. `eslint.config.mjs` | `repositories` forbids `validation`, `services`, `agent`, `app/api`, `components`, `next`, and DB packages, and allows `domain`, `infrastructure`, `lib`. | Keep Zod schemas out of `src/repositories/` (repositories accept already-validated domain inputs / typed query objects from `src/domain/` and throw `AppError` subclasses from `src/infrastructure/errors.ts`). |
| **C-5** | **Optimistic Concurrency `version` (`OD-017`) & `messages.parts` Versioning (`OD-018`)** | `OPEN_DECISIONS_REGISTER.md` `OD-017`, `OD-018`; `DATABASE_DESIGN.md` §4.1, §4.5 | Both decisions are `OPEN`. Locking wire HTTP headers/cursor formats now would bypass `OD-017`. | Include internal non-breaking hooks (`Task.version: number`, `ConversationMessage.partsSchemaVersion: number`, `expectedVersion?: number` on repo `update`, opaque `cursor?: string` on repo `list`) while leaving wire API formats (`OD-017`) and Phase 2 migration policy (`OD-018`) `OPEN`. |
| **C-6** | **Prettier Allowlist & Stale `progress.md` / `technical_debt.md` Labels** | `technical_debt.md` §2.3, `package.json` `format:check` | `package.json` `format:check` uses a strict 19-file allowlist; new `WP-1B` files will not be checked unless explicitly added. Also `progress.md` & `technical_debt.md` still say `Revision 4`. | During `WP-1B` implementation (once approved), explicitly append all new `WP-1B` files to `package.json` `format:check` without broad globs; update `progress.md` / `technical_debt.md` at `WP-1B` start/completion if authorized. |

---

## 4. Scope and Exclusions

### 4.1 In-Scope for `WP-1B`
1. **Pure Domain Models, Value Objects & Invariants (`src/domain/`):**
   - Branded IDs (`OwnerId`, `TaskId`, `ProjectId`, `ConversationId`, `MessageId`, `PendingActionId`, `AgentRunId`, `ToolExecutionId`).
   - `Identity` domain contract (`ActorIdentity`, `IdentityResolver` interface, `IdentityResolutionInput`, `TrustedRequestContext`).
   - `Task` entity (`status` enum `OD-002`, `priority` enum + `MEDIUM` default `OD-004`, `parentTaskId` `OD-005`, `projectId` nullable structural ref, `dueAt`/`scheduledStartAt`/`scheduledEndAt`, `completedAt`, `deletedAt` `OD-003`, `version`), pure lifecycle & overdue invariants.
   - `Conversation` & `ConversationMessage` entities (`parts` discriminated union + `partsSchemaVersion`, `clientRequestId`).
   - `PendingAction` entity (`PENDING | CONFIRMED | CANCELLED | EXPIRED`, 10-minute default expiry `OD-008`, single-use invariants).
   - `AgentRun` & `ToolExecutionTrace` entities (`OD-008` step cap metadata, redacted arg/result summaries).
2. **Pure Date/Time & Natural-Date Helpers (`src/lib/date-time.ts`):**
   - Explicit IANA timezone validation (`NFR-TIME-001`), timezone-aware Today/Upcoming range computation (`FR-VIEW-001`), and deterministic natural-language date interpretation (`FR-SCHED-005`).
3. **Fail-Closed `IdentityResolver` Runtime (`src/infrastructure/identity-resolver.ts`):**
   - Enforces `OD-006`: disabled by default; synthetic identity allowed only when `env.syntheticIdentityEnabled === true` in explicit `development` or `test`; rejects missing/forged/production identities.
4. **Domain Orchestration Persistence Ports (`src/domain/ports/`):**
   - `ConversationHistoryPort` and `ExecutionTracePort` (pure domain types only).
5. **Repository Interfaces & Deterministic In-Memory Implementations (`src/repositories/`):**
   - `UnitOfWork` (atomic transaction boundary with rollback on error).
   - `TaskRepository`, `ConversationRepository`, `PendingActionRepository`, `AgentRunRepository` + in-memory adapters with deep-clone isolation and strict `ownerId` scoping.
6. **Comprehensive `WP-1B` Test Suite (`tests/unit/` & `tests/integration/`):**
   - Domain invariants, date-time/DST helpers, `IdentityResolver` security tests, repository contract & in-memory isolation/concurrency/rollback tests, plus `package.json` `format:check` allowlist update.

### 4.2 Explicitly Excluded from `WP-1B`
- **Services (`WP-1C`):** `TaskService`, `ConversationService`, `ConfirmationService` (no `src/services/` business implementations).
- **AI, Agents & Tools (`WP-1D`):** `ModelFactory`, `MockLanguageModel`, Main Orchestrator, 8 specialized agents, `ToolRegistry`, `PermissionManager`, `ExecutionEngine`, streaming adapters.
- **API Routes (`WP-1E`):** Next.js `/api/*` handlers, `NextResponse` adapters, `/api/health`.
- **Deferred P1 Business Capabilities (`OD-001`, `OD-WP1B-01`, `OD-WP1B-02`):** `Project` entity/`ProjectRepository`/`ProjectService`, `Category`/`Tag`, Subtasks/Checklists CRUD and multi-level hierarchy/cascade rules (`OD-022`), Reminders/Recurrence, Goals/Habits/Analytics, Memory, Conversation rename/delete.
- **Database (Phase 2):** `drizzle-orm`, `drizzle-kit`, `@supabase/*`, `pg`, SQL migrations, RLS.
- **Frontend (Phase 3):** `src/components/`, pages, hooks, styling, animations.
- **Auth & Workers (Phase 5 / Unapproved):** Login/sessions, Redis/Celery/BullMQ.

---

## 5. Requirements Traceability Matrix (`WP-1B` Coverage)

| Req / ADR ID | Requirement Summary | `WP-1B` Component(s) | Verification Test Target |
|---|---|---|---|
| `FR-TASK-001`–`003`, `006`, `007` | Task creation/update fields, ID lookup, filter/sort/search contracts | `src/domain/task.ts`, `TaskRepository`, `InMemoryTaskRepository` | `tests/unit/domain/task.test.ts`, `tests/integration/repositories/task-repository.test.ts` |
| `FR-TASK-004`, `OD-002`, `ADR-003` | Status transitions (`TODO`, `IN_PROGRESS`, `BLOCKED`, `COMPLETED`) + `completedAt` | `src/domain/task.ts` (`transitionTaskStatus`) | `tests/unit/domain/task.test.ts` |
| `FR-TASK-005`, `OD-003`, `ADR-004`, `GAP-RTM-01` | Soft delete to Trash (`deletedAt`), restore, separately authorized confirmation-protected permanent purge | `TaskRepository.softDelete`/`restore`/`purge` (`PurgeAuthorization`), `PendingAction` (`TASK_DELETE`, `TASK_PURGE`) | `tests/unit/domain/task.test.ts`, `tests/integration/repositories/task-repository.test.ts` |
| `FR-TASK-008`, `FR-SCHED-001`, `FR-SCHED-005`, `NFR-TIME-001` | Due dates, overdue calculation, scheduled window, timezone natural-date parsing | `src/domain/task.ts`, `src/lib/date-time.ts` | `tests/unit/lib/date-time.test.ts`, `tests/unit/domain/task.test.ts` |
| `FR-TASK-009`, `OD-004`, `ADR-005` | Priority enum (`LOW`, `MEDIUM`, `HIGH`, `URGENT`), default `MEDIUM` | `src/domain/task.ts` (`createTaskRecord`) | `tests/unit/domain/task.test.ts` |
| `OD-005`, `ADR-006`, `OD-WP1B-02` | Subtask structural relationship (`parentTaskId`): immediate self-parent & same-owner checks (advanced hierarchy deferred) | `Task.parentTaskId`, non-self-parent & same-owner invariant | `tests/unit/domain/task.test.ts`, `tests/integration/repositories/task-repository.test.ts` |
| `FR-TASK-010`, `FR-AGENT-005`, `FR-CONV-006`, `NFR-SEC-001`, `OD-006`, `ADR-007` | Trusted server-side owner identity boundary (fail-closed) + two-owner isolation | `src/domain/identity.ts`, `src/infrastructure/identity-resolver.ts`, all repositories | `tests/unit/infrastructure/identity-resolver.test.ts`, all `tests/integration/repositories/*` |
| `FR-PROJ-001`, `FR-PROJ-002`, `OD-001`, `OD-WP1B-01` | `Project` implementation deferred; nullable `ProjectId` slot only | `ProjectId` type + `Task.projectId: ProjectId \| null` | `tests/unit/domain/task.test.ts` |
| `FR-VIEW-001`, `FR-VIEW-003`, `GAP-RTM-02` | Inbox/Today/Upcoming/All/Completed/Trash query contracts, search/filter/sort allowlists | `TaskListQuery`, `InMemoryTaskRepository.list` | `tests/integration/repositories/task-repository.test.ts` |
| `FR-AGENT-010`, `NFR-SEC-004`, `OD-008`, `ADR-009` | Single-use expiring owner-bound `PendingAction` (`10m` default); persisted `EXPIRED` transition on rejection | `src/domain/pending-action.ts`, `PendingActionRepository.consumeAndConfirm` | `tests/unit/domain/pending-action.test.ts`, `tests/integration/repositories/pending-action-repository.test.ts` |
| `FR-CONV-001`, `002`, `004`, `005`, `007`, `FR-STREAM-004`, `005` | Conversation isolation, structured `parts`, reconnect dedupe (`clientRequestId`), bounded window (`30`) | `src/domain/conversation.ts`, `ConversationRepository`, `ConversationHistoryPort` | `tests/unit/domain/conversation.test.ts`, `tests/integration/repositories/conversation-repository.test.ts` |
| `NFR-OBS-001`, `NFR-COST-001`, `FR-AGENT-006` | Traceable `AgentRun` & `ToolExecutionTrace` contracts, `8`-step metadata | `src/domain/agent-run.ts`, `AgentRunRepository`, `ExecutionTracePort` | `tests/unit/domain/agent-run.test.ts`, `tests/integration/repositories/agent-run-repository.test.ts` |
| `NFR-REL-001`, `NFR-REL-002` | Serialized transaction isolation, concurrency-safe rollback & idempotent dedupe/single-use confirmation | `UnitOfWork`, `InMemoryUnitOfWork`, `consumeAndConfirm`, `appendMessage` | `tests/integration/repositories/unit-of-work.test.ts`, `pending-action-repository.test.ts` |

---

## 6. Domain Entity Catalogue (`src/domain/`)

All entities use pure TypeScript interfaces/types and pure constructor/invariant functions (no `next`, `drizzle-orm`, `src/infrastructure/`, or `src/repositories/` imports).

### 6.1 Identity & Ownership Value Objects (`src/domain/identity.ts`)
- **`OwnerId` / `ActorIdentity`:**
  - `ownerId: OwnerId` (non-empty trimmed identifier; opaque string/UUID compatible with Phase 5 `OD-021`).
  - `source: "synthetic_dev" | "synthetic_test" | "auth_session"`.
  - `isSynthetic: boolean` (always `true` for dev/test synthetic identities).
- **`TrustedRequestContext`:** `{ identity: ActorIdentity; requestId: string; timezone: string }`.
- **`IdentityResolver` (Port Interface):**
  - `resolve(input?: IdentityResolutionInput): Promise<ActorIdentity>`.

### 6.2 `Task` (`src/domain/task.ts`)
- **Enums / Constants:**
  - `TASK_STATUSES = ["TODO", "IN_PROGRESS", "BLOCKED", "COMPLETED"] as const` (`OD-002`).
  - `TASK_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const`; `DEFAULT_TASK_PRIORITY = "MEDIUM"` (`OD-004`).
  - `TASK_VIEW_FILTERS = ["inbox", "today", "upcoming", "all", "completed", "trash"] as const`.
  - `TASK_SORT_FIELDS = ["createdAt", "updatedAt", "dueAt", "priority", "title"] as const`.
- **Fields:**
  - `id: TaskId`, `ownerId: OwnerId`, `parentTaskId: TaskId | null` (`OD-005`), `projectId: ProjectId | null` (optional deferred-P1 reference slot; see `OD-WP1B-01`).
  - `title: string` (1..200 chars after trim), `description: string | null` (max 10,000 chars).
  - `status: TaskStatus` (default `"TODO"`), `priority: TaskPriority` (default `"MEDIUM"`).
  - `dueAt: string | null` (UTC ISO-8601), `scheduledStartAt: string | null`, `scheduledEndAt: string | null`.
  - `completedAt: string | null`, `deletedAt: string | null`.
  - `createdAt: string`, `updatedAt: string`, `version: number` (starts at `1`).

### 6.3 `Project` Status (`OD-001` & `OD-WP1B-01` Approved — Deferred)
- Per `OD-001` (`ADR-002`) and Product Owner approval of `OD-WP1B-01`, `Project` entity, `ProjectRepository`, `ProjectService`, and Project CRUD/tools remain **deferred to P1** alongside `OD-022` cascade rules. `WP-1B` defines only the `ProjectId` branded type and nullable `Task.projectId: ProjectId | null` structural reference slot (default `null`).

### 6.4 `Conversation` & `ConversationMessage` (`src/domain/conversation.ts`)
- **`Conversation`:** `id: ConversationId`, `ownerId: OwnerId`, `title: string | null` (max 200 chars), `createdAt: string`, `updatedAt: string`.
- **`MessageRole`:** `"user" | "assistant" | "system" | "tool"`.
- **`MessagePart` (Discriminated Union):**
  - `{ type: "text"; text: string }`
  - `{ type: "tool-call"; toolCallId: string; toolName: string; args: Record<string, unknown> }`
  - `{ type: "tool-result"; toolCallId: string; toolName: string; ok: boolean; result: unknown }`
  - `{ type: "agent-event"; eventType: string; agentId: string; summary?: string }`
- **`ConversationMessage`:** `id: MessageId`, `conversationId: ConversationId`, `ownerId: OwnerId`, `role: MessageRole`, `parts: readonly MessagePart[]` (non-empty), `partsSchemaVersion: number` (default `1`, hook for `OD-018`), `clientRequestId: string | null`, `createdAt: string`.

### 6.5 `PendingAction` (`src/domain/pending-action.ts`)
- **`PendingActionStatus`:** `"PENDING" | "CONFIRMED" | "CANCELLED" | "EXPIRED"`.
- **`PendingActionType`:** `"TASK_DELETE" | "TASK_PURGE"`.
- **Fields:** `id: PendingActionId`, `ownerId: OwnerId`, `conversationId: ConversationId | null`, `actionType: PendingActionType`, `resourceType: "task"`, `resourceId: TaskId`, `summary: string`, `payload: Record<string, unknown>`, `status: PendingActionStatus`, `createdAt: string`, `expiresAt: string`, `resolvedAt: string | null`.

### 6.6 `AgentRun` & `ToolExecutionTrace` (`src/domain/agent-run.ts`)
- **`AgentRunStatus`:** `"RUNNING" | "COMPLETED" | "PARTIAL" | "FAILED" | "CANCELLED"`.
- **`AgentRun`:** `id: AgentRunId`, `ownerId: OwnerId`, `conversationId: ConversationId`, `requestId: string`, `status: AgentRunStatus`, `stepCount: number`, `startedAt: string`, `completedAt: string | null`, `errorCode: string | null`, `usageSummary: { promptTokens?: number; completionTokens?: number; totalTokens?: number } | null`.
- **`ToolExecutionStatus`:** `"STARTED" | "COMPLETED" | "FAILED"`.
- **`ToolExecutionTrace`:** `id: ToolExecutionId`, `runId: AgentRunId`, `ownerId: OwnerId`, `agentId: string`, `agentVersion: string`, `toolId: string`, `toolVersion: string`, `stepIndex: number`, `status: ToolExecutionStatus`, `redactedArgsSummary: Record<string, unknown>`, `resultSummary: Record<string, unknown> | null`, `errorCode: string | null`, `durationMs: number | null`, `createdAt: string`.

---

## 7. Entity Relationships

```text
ActorIdentity (ownerId: OwnerId)  [Server-resolved; owns every record below]
  ├── 1 : N ── Task
  │              ├── parentTaskId ──> Task (same ownerId, parentTaskId !== id) [OD-005]
  │              └── projectId?   ──> (deferred P1 ProjectId slot) [OD-001]
  ├── 1 : N ── Conversation
  │              ├── 1 : N ── ConversationMessage (conversationId + ownerId; optional clientRequestId dedupe)
  │              └── 1 : N ── AgentRun (conversationId + ownerId; requestId)
  │                             └── 1 : N ── ToolExecutionTrace (runId + ownerId; stepIndex)
  └── 1 : N ── PendingAction (ownerId; optional conversationId; target resourceId: TaskId)
```

**Cross-Entity Ownership Invariant:** Every referenced `parentTaskId`, `conversationId`, `runId`, and `PendingAction.resourceId` must belong to the **exact same `ownerId`**. Cross-owner links are strictly rejected.

---

## 8. Lifecycle & State-Transition Specifications

### 8.1 `Task` Lifecycle (`OD-002`, `OD-003`, `OD-004`)
- **Creation:** `status` defaults to `"TODO"` (or explicit `"TODO" | "IN_PROGRESS" | "BLOCKED"`). `priority` defaults to `"MEDIUM"`. `deletedAt = null`, `completedAt = null`, `version = 1`.
- **Active Status Transitions:**
  - `TODO` ↔ `IN_PROGRESS` ↔ `BLOCKED` (any active state can move to any other active state; `completedAt = null`).
  - `TODO | IN_PROGRESS | BLOCKED` → `COMPLETED` (sets `completedAt = nowIso`).
  - `COMPLETED` → `TODO | IN_PROGRESS | BLOCKED` (reopen clears `completedAt = null`).
- **Soft Delete (`OD-003`):** `active task (deletedAt === null)` → sets `deletedAt = nowIso` (moves to Trash; preserves prior `status`/`completedAt`). Excluded from `inbox`, `today`, `upcoming`, `all`, `completed`, and `getPending`.
- **Restore (`OD-003`):** `trashed task (deletedAt !== null)` → clears `deletedAt = null`.
- **Permanent Purge (`OD-003`, Review Finding `C-5`):** Permanent removal is restricted strictly to a **separately authorized, confirmation-protected capability**:
  - **Precondition 1 (Trash Gate):** The task must already be soft-deleted (`deletedAt !== null`). Attempting to purge an active (non-trashed) task is rejected (`ConflictError`).
  - **Precondition 2 (Separate Confirmation Proof):** `TaskRepository.purge` requires a verified `PurgeAuthorization` (`confirmedActionId: PendingActionId`) referencing an owner-matched `PendingAction` of `actionType: "TASK_PURGE"` targeting that exact `taskId` in `"CONFIRMED"` state. Direct/unconfirmed/mismatched purge attempts fail closed (`ForbiddenError` / `ConflictError`).
- **Subtask Integrity (`OD-005`, `OD-WP1B-02`):** Enforces immediate self-parent prohibition (`parentTaskId !== id`) and same-owner `parentTaskId` validation on create/update; multi-level cycle detection, depth caps, and cascade/reparent policies remain deferred to P1/`OD-022`.
- **Trashed Mutation Guard:** Active edits/complete/reopen against a trashed task (`deletedAt !== null`) are rejected with `CONFLICT` (must restore first).
- **Overdue Calculation (`FR-SCHED-001`, `NFR-TIME-001`):** `isOverdue === true` iff `deletedAt === null && status !== "COMPLETED" && dueAt !== null && Date.parse(dueAt) < Date.parse(nowIso)`.

### 8.2 `PendingAction` Lifecycle & Persisted Expiration (`OD-008`, `MULTI_AGENT_ARCHITECTURE.md` §10, Review Finding `C-2`)
```text
PENDING ──(owner confirms before expiresAt)──> CONFIRMED   [terminal, single-use]
PENDING ──(owner cancels before resolution)──> CANCELLED   [terminal, single-use]
PENDING ──(now >= expiresAt)─────────────────> EXPIRED     [terminal, single-use, persisted]
```
- Default TTL: `env.confirmationExpiryMinutes` (`10` minutes per `OD-008`).
- **Atomic Confirmation + Mutation & Persisted Expiration (`C-2`, `C-7`, Contract for `WP-1C`):**
  - **Valid Confirmation + Task Mutation Atomicity:** Confirming a `PENDING` action (`consumeAndConfirm` -> `{ outcome: "confirmed", action }`) and executing the target task mutation (`softDelete` or `purge`) **must execute inside the same `UnitOfWork.runInTransaction` call**. If the task mutation throws or fails (e.g., task missing, conflict, or unexpected error), **both `PENDING → CONFIRMED` and any partial task mutations roll back together**, leaving the `PendingAction` in `PENDING` state.
  - **Persisted Expiry While Rejecting Operation (`C-2`, `C-7`):** When a caller attempts to confirm or cancel an expired `PENDING` action (`Date.parse(resolvedAt) >= Date.parse(action.expiresAt)`), the `PENDING → EXPIRED` transition **must commit persistently** in the store **while rejecting the attempted confirmation/cancellation** with `ConflictError` (`409`) and never executing the target task mutation.
  - **Exact `WP-1C` `ConfirmationService` Contract:** Inside `unitOfWork.runInTransaction(async () => { ... })`, `ConfirmationService` invokes `pendingRepo.consumeAndConfirm(ownerId, actionId, nowIso)`.
    1. If `{ outcome: "expired", action }`: `runInTransaction` **returns normally (commits)** so `status = "EXPIRED"` persists, and `ConfirmationService` throws `ConflictError("Pending action has expired.")` **immediately after** `runInTransaction` returns.
    2. If `{ outcome: "already_resolved", action }`: `runInTransaction` returns cleanly with no mutation, and `ConfirmationService` throws `ConflictError` after `runInTransaction` returns.
    3. If `{ outcome: "not_found" }`: `runInTransaction` returns cleanly with no mutation, and `ConfirmationService` throws `NotFoundError` after `runInTransaction` returns.
    4. If `{ outcome: "confirmed", action }`: `ConfirmationService` executes the target mutation (`softDelete` or `purge` with `PurgeAuthorization`) **inside the same `runInTransaction` callback**; any thrown error rolls back both `CONFIRMED` and the mutation together.
  - **Retry & Duplicate-Effect Behavior (`NFR-REL-002`):**
    - Before commit: if a valid confirmation + mutation rolls back due to a transient failure, the `PendingAction` remains `PENDING` (safe to retry before `expiresAt` with zero duplicate side effects).
    - After commit (`CONFIRMED` or `EXPIRED`) or under concurrent `Promise.all` calls: at most **one** confirmation succeeds (`{ outcome: "confirmed" }`), and all subsequent or concurrent retries receive `{ outcome: "already_resolved" }` (`ConflictError` `409`), guaranteeing at-most-once execution.

### 8.3 `Conversation`, `Message` & `AgentRun` Lifecycle
- **Conversation Context Bounds (`OD-008`, `FR-CONV-007`):** Default window cap = `30` most recent messages (returned in chronological order).
- **Reconnect Deduplication (`FR-STREAM-005`):** When `clientRequestId` is non-null, `appendMessage` treats `(ownerId, conversationId, clientRequestId)` (paired with `role`) as idempotent—returning the existing persisted message instead of inserting a duplicate.
- **AgentRun Bounds (`OD-008`, `FR-AGENT-006`):** `RUNNING` → `COMPLETED | PARTIAL | FAILED | CANCELLED`; `stepCount` validated `0 <= stepCount <= maxSteps` (configurable, default `8`). All terminal states set `completedAt !== null`.

---

## 9. `IdentityResolver` Design (`OD-006`, `ADR-007`, Review Findings `C-3`, `C-8`)

### 9.1 Layering & Strict Trust Boundary
- **Contract (`src/domain/identity.ts`):** `OwnerId`, `ActorIdentity`, `IdentityResolutionInput`, `IdentityResolver` interface.
- **Fail-Closed Implementation (`src/infrastructure/identity-resolver.ts`):** `FailClosedIdentityResolver` implementing `IdentityResolver` using `AppEnv` (`src/infrastructure/env.ts`) and `UnauthorizedError` / `ForbiddenError` (`src/infrastructure/errors.ts`).
- **Trust Model Hierarchy (`C-8`):**
  1. **Server-Injected Identity Preferred:** Production/staging/preview never permit synthetic identities (`UnauthorizedError`). In authorized local `development` or `test`, the server prefers an explicitly server-injected/configured synthetic identity (e.g., `SYNTHETIC_DEFAULT_OWNER_ID` or server composition-root identity binding) over any client-supplied header.
  2. **Development Synthetic Header Guardrail:** HTTP synthetic headers (such as `x-dev-synthetic-owner-id`) are **disabled and ignored/rejected by default** (`ALLOW_DEV_IDENTITY_HEADER=false` / `allowDevHeaderOverride: false`). Header override may only be honored when **all** of the following hold simultaneously: `env.effectiveEnv === "development"` (or explicitly enabled in `test`), `env.syntheticIdentityEnabled === true`, AND `allowDevHeaderOverride === true` in trusted server configuration. Untrusted headers (`x-user-id`, `x-owner-id`, or `x-dev-synthetic-owner-id` when disabled) are **never** trusted.
  3. **Trusted Test-Composition-Only Overrides:** `testOverrideOwnerId` is **not** parsed from HTTP headers, request bodies, query params, or LLM tool arguments. It is accepted **exclusively** via a trusted in-process test-composition option (`createTestIdentityResolver` / `testOverrideOwnerId` parameter passed directly in test harnesses) **and** strictly rejected with `UnauthorizedError` unless `env.effectiveEnv === "test"` AND `env.syntheticIdentityEnabled === true`.
  4. **Zero Model/Body Trust & Zero Production Auto-Creation:** `IdentityResolver` never reads `userId`/`ownerId` from model outputs, tool arguments, or request payloads, and never auto-creates or defaults to any production identity.

### 9.2 Fail-Closed Resolution Rules
1. **Default Disabled State:** When `env.syntheticIdentityEnabled !== true` (which covers `IDENTITY_MODE=disabled`, omitted flags, `production`, `staging`, and `preview`), `resolve()` **always fails closed** by throwing `UnauthorizedError("Authentication is required; synthetic identity is disabled.")`—rejecting forged headers, test overrides, and default synthetic identities alike.
2. **Environment Double-Check:** Even when synthetic inputs are supplied, `FailClosedIdentityResolver` re-verifies `env.effectiveEnv === "development" || env.effectiveEnv === "test"` AND `env.syntheticIdentityEnabled === true`; any mismatch throws `UnauthorizedError`.
3. **Strict Format Validation:** Candidate `ownerId` values must match `^[A-Za-z0-9._:-]{1,128}$` (no whitespace, newlines, or control characters); missing, empty, or malformed values fail closed with `UnauthorizedError`.
4. **Phase 5 Replaceability:** `WP-1E` API routes and `WP-1C` services depend solely on the `IdentityResolver` interface / `OwnerId`, enabling drop-in replacement with real session/JWT verification in Phase 5 without auto-provisioning production users.

---

## 10. Repository Interface Catalogue (`src/repositories/`)

All repository methods require `ownerId: OwnerId` as an explicit non-optional argument and return domain entities or `null` (never database rows, and never accepting untrusted caller `userId` from body/tool args).

### 10.1 `UnitOfWork` (`src/repositories/unit-of-work.ts`, Review Findings `C-1`, `C-6`, `C-9`, `C-10`, `C-11`, `C-12`, `C-13`, `C-14`, `C-15`, `C-16`, `C-17`, `C-18`)
- `runInTransaction<T>(work: () => Promise<T>): Promise<T>` — provides serialized top-level transactional isolation across all in-memory repositories and deterministic atomic rollback on error (`NFR-REL-001`). Uses hierarchical per-call `TransactionFrame` scopes in `AsyncLocalStorage` with **commit-time visibility boundaries (`store.committedSeq` + per-ancestor `localCommitSeq` cutoffs), ancestor-inherited stable MVCC read views, predicate-aware collection-scan consistency (`PredicateWatch`), ancestor conflict propagation, read/write/scan-set propagation, and exception-safe `try/finally` commit cleanup (`C-11`–`C-15`)**:
  - Nested `runInTransaction` promises are registered in `parentFrame.inFlightOps` (`C-10`).
  - Reads/writes inspect `frame → parent → root` states (`"ACTIVE" | "CLOSING" | "CLOSED"`), failing closed (`ConflictError`) on `"CLOSING"` or `"CLOSED"` on the frame or any ancestor (`C-6`, `C-9`).
  - **Write allocation vs. commit visibility separation (`C-13`):** Uncommitted writes stay strictly in `frame.delta` with a private `localOpSeq`; committed visibility counters (`store.committedSeq` and ancestor `localCommitSeq`) advance **only at commit time** (never on uncommitted writes or rollbacks). Every frame captures `storeSnapshotSeq` and `ancestorCutoffs` at start (inheriting parent's cutoffs for all higher ancestors and capturing `parent.localCommitSeq` for `parent`), making late sibling commits and uncommitted writes strictly invisible.
  - **Collection-scan phantom protection (`C-14`):** Collection queries (`list`, `listConversations`, `listMessages`, `listToolExecutionsByRun`) resolve every item through `frame`'s exact MVCC snapshot and register a `PredicateWatch` in `frame.predicateScans` so matching insertions, deletions, and filter-membership transitions are detected atomically at commit without false conflicts on non-matching insertions.
  - **Guaranteed exception-safe commit cleanup, reachability, nested mutex lifecycle & non-masking policy (`C-15`, `C-16`, `C-17`, `C-18`):** Both `commitNested` and `commitRoot` execute `beginTransaction(null)` (at root), `txStorage.run`, pre-commit `settleFrameInFlightOps`, `detectConflicts(frame)`, and commit/merge inside outer `try/finally` blocks with zero unreachable branches:
    - *Pre-commit settlement fault (`!hasWorkError`):* If `work()` returned cleanly and pre-commit `settleFrameInFlightOps(frame)` throws `CleanupError` during `"CLOSING"`, `CleanupError` propagates out of `try` (zero partial store/parent mutation; `finally` closes `frame` via `forceFrameClosedEmergency`, and at the root only, `commitRoot` releases `txMutex`).
    - *Nested mutex lifecycle (`C-18`):* Only `commitRoot` acquires and releases `txMutex`. A nested `commitNested` failure/cleanup closes only the child frame (`child.state === "CLOSED"`) while the enclosing active root/parent frame stays `"ACTIVE"` (`root.state === "ACTIVE"`) and **retains `txMutex` (`isLocked() === true`)** until the enclosing `commitRoot` exits.
    - *Unwinding abort cleanup & history GC (`finally`):* Whenever `!committed`, `finally` runs strictly non-throwing `safeBestEffortAbortCleanup(frame)` (settling remaining `inFlightOps` first, running idempotent `rollbackFrame(frame)`, falling back to `forceFrameClosedEmergency(frame)`, and reporting secondary warnings via an optional non-throwing diagnostic hook) so original `InitError`/`workError`/`ConflictError` errors are **never masked**, failed frames/roots always become `"CLOSED"`, usable parents stay `"ACTIVE"`, `safeBestEffortPruneHistory(store)` never aborts a committed tx (which still resolves cleanly) or masks an unwinding error, and `releaseMutex()` executes unconditionally on every root exit path.
  - Child rollback settles `childFrame.inFlightOps` and discards only `childFrame.delta`, `committedLog`, `readSet`, `writeSet`, and `predicateScans`, leaving commit visibility counters unchanged and making it mathematically impossible to erase parent or sibling mutations (`C-11`, `C-12`, `C-13`, `C-15`).
  - Merge of a committed child (including read-only children) performs **atomic pre-merge validation against the entire ancestor chain** (`frame.parent → ... → root → store`) across `readSet`, `writeSet`, and `predicateScans`, advances `parentFrame.localCommitSeq` atomically on commit, and propagates `delta`, `readSet`, `writeSet`, and `predicateScans` upward into `parentFrame` (`C-12`, `C-13`, `C-14`).

### 10.2 `TaskRepository` (`src/repositories/task-repository.ts`)
- `create(ownerId: OwnerId, input: CreateTaskRecordInput): Promise<Task>`
- `findById(ownerId: OwnerId, taskId: TaskId, options?: { includeDeleted?: boolean }): Promise<Task | null>`
- `list(ownerId: OwnerId, query: TaskListQuery): Promise<TaskListPage>`
  - `TaskListQuery`: `view?`, `status?`, `priority?`, `search?`, `dueBefore?`, `dueAfter?`, `parentTaskId?`, `sortBy?`, `sortOrder?`, `cursor?`, `limit?`, `nowIso?`, `timezone?`.
  - Executes against the active transaction frame's MVCC snapshot (`C-13`, `C-14`), captures deterministic `nowIso`/`timezone` for time-filtered views, applies stable sorting (`sortBy` + `id` ascending tie-breaker) and cursor pagination on the snapshot set, and registers a `PredicateWatch` guarding against phantom inserts, deletes, and filter-membership changes.
  - `TaskListPage`: `{ items: Task[]; nextCursor: string | null; totalCount: number }`.
- `update(ownerId: OwnerId, taskId: TaskId, patch: UpdateTaskRecordInput, options?: { expectedVersion?: number }): Promise<Task | null>`
- `softDelete(ownerId: OwnerId, taskId: TaskId, deletedAt: string): Promise<Task | null>`
- `restore(ownerId: OwnerId, taskId: TaskId, updatedAt: string): Promise<Task | null>`
- `purge(ownerId: OwnerId, taskId: TaskId, authorization: PurgeAuthorization): Promise<boolean>` (`C-5`: requires `task.deletedAt !== null` and verified `PurgeAuthorization` backed by a `CONFIRMED` `TASK_PURGE` `PendingAction` for `(ownerId, taskId)`).

### 10.3 `ConversationRepository` (`src/repositories/conversation-repository.ts`)
- `createConversation(ownerId: OwnerId, input: CreateConversationInput): Promise<Conversation>`
- `findConversationById(ownerId: OwnerId, conversationId: ConversationId): Promise<Conversation | null>`
- `listConversations(ownerId: OwnerId, query?: { cursor?: string; limit?: number }): Promise<ConversationListPage>`
- `appendMessage(ownerId: OwnerId, input: AppendMessageInput): Promise<ConversationMessage>`
- `listMessages(ownerId: OwnerId, conversationId: ConversationId, options?: { limit?: number }): Promise<ConversationMessage[]>`

### 10.4 `PendingActionRepository` (`src/repositories/pending-action-repository.ts`)
- `create(ownerId: OwnerId, input: CreatePendingActionInput): Promise<PendingAction>`
- `findById(ownerId: OwnerId, actionId: PendingActionId): Promise<PendingAction | null>`
- `consumeAndConfirm(ownerId: OwnerId, actionId: PendingActionId, resolvedAt: string): Promise<ConsumePendingActionResult>`
  - `ConsumePendingActionResult`:
    - `{ outcome: "confirmed"; action: PendingAction }` (atomically transitioned `PENDING → CONFIRMED`)
    - `{ outcome: "expired"; action: PendingAction }` (`C-2`: atomically persisted `PENDING → EXPIRED` in store so callers can reject with `ConflictError` without rolling back the persisted `EXPIRED` status)
    - `{ outcome: "already_resolved"; action: PendingAction }` (already `CONFIRMED`, `CANCELLED`, or `EXPIRED`)
    - `{ outcome: "not_found" }` (missing or foreign-owned)
- `cancel(ownerId: OwnerId, actionId: PendingActionId, resolvedAt: string): Promise<CancelPendingActionResult>` (`{ outcome: "cancelled"; action: PendingAction } | { outcome: "expired"; action: PendingAction } | { outcome: "already_resolved"; action: PendingAction } | { outcome: "not_found" }` — persists `EXPIRED` if expired while rejecting cancellation).
- `markExpired(ownerId: OwnerId, actionId: PendingActionId): Promise<PendingAction | null>`

### 10.5 `AgentRunRepository` (`src/repositories/agent-run-repository.ts`)
- `createRun(ownerId: OwnerId, input: CreateAgentRunInput): Promise<AgentRun>`
- `findRunById(ownerId: OwnerId, runId: AgentRunId): Promise<AgentRun | null>`
- `updateRun(ownerId: OwnerId, runId: AgentRunId, patch: UpdateAgentRunInput): Promise<AgentRun | null>`
- `recordToolExecution(ownerId: OwnerId, input: RecordToolExecutionInput): Promise<ToolExecutionTrace>`
- `listToolExecutionsByRun(ownerId: OwnerId, runId: AgentRunId): Promise<ToolExecutionTrace[]>`

---

## 11. In-Memory Implementation Design (`src/repositories/in-memory/`)

1. **Shared Backing Store, Serialized Top-Level Isolation, Multi-Level MVCC Commit-Visibility Overlays & `C-6`/`C-9`–`C-14` Lifecycle (`InMemoryStore` + `InMemoryUnitOfWork`):**
   - Stores isolated base tables (`tasks`, `conversations`, `messages`, `pendingActions`, `agentRuns`, `toolExecutions`) accessed exclusively through frame-aware store methods `getRecord`, `listRecords`, `setRecord`, and `deleteRecord`.
   - **Store-Wide Mutex (`txMutex`):** Every non-transactional repository read/write AND every top-level `runInTransaction` call acquires the same FIFO async mutex queue, preventing non-transactional writes from interleaving with an active root transaction and preventing external callers from observing uncommitted transaction writes.
   - **Separating Write Allocation Order from Committed Visibility (`C-13`):**
     - Revision 6's shared `globalWriteVersion` was flawed because allocating a version during an *uncommitted* sibling write allowed a subsequently started sibling to capture that provisional version as its snapshot boundary (`startVersion`) and later observe the first sibling's delayed commit (`C-13`).
     - Revision 7 cleanly separates four distinct concepts:
       1. **Write Allocation Order (`frame.localOpSeq`):** A strictly frame-private counter (`1, 2, ...`) incremented only on uncommitted writes into `frame.delta`. Never visible outside `frame` and never compared against snapshot boundaries.
       2. **Frame Commit Order (`frame.localCommitSeq`) & Store Commit Order (`store.committedSeq`):** Monotonic visibility sequences that advance **ONLY when writes become committed**:
          - `store.committedSeq` advances by `1` per committed root transaction (or clean non-transactional write), recording `{ commitSeq, value | TOMBSTONE }` on modified keys.
          - Each `TransactionFrame` `F` maintains `F.localCommitSeq` (`0, 1, 2, ...`) and `F.committedLog: Map<TableKey, Array<{ seq: number; value: MapValue | TOMBSTONE }>>`. `F.localCommitSeq` advances **only** when (a) a direct repository mutation inside `F` commits its write into `F` (`F.localCommitSeq += 1`), or (b) a child frame `C` passes validation and merges atomically into `F` (`F.localCommitSeq += 1`, tagging all entries from `C.delta` with that single commit sequence).
          - **Failed commits and rollbacks (`C-13`):** Discarding `frame.delta` **never** allocates or increments `store.committedSeq` or any ancestor's `localCommitSeq`.
       3. **Committed Visibility Version:** For `store`, the latest entry with `commitSeq <= viewer.storeSnapshotSeq`. For an ancestor frame `A`, the latest entry in `A.committedLog[key]` with `seq <= viewer.ancestorCutoffs.get(A.frameId)`.
       4. **Transaction Snapshot Boundary (`storeSnapshotSeq` + `ancestorCutoffs`) & Snapshot Inheritance (`C-13`):**
          - **Root frame (`parent === null`):** `storeSnapshotSeq = store.committedSeq`, `ancestorCutoffs = empty Map`.
          - **Nested frame (`parent !== null`):** **Inherits and preserves `parent`'s higher-ancestor snapshot** while pinning `parent`'s current commit watermark:
            - `child.storeSnapshotSeq = parent.storeSnapshotSeq` (never jumps ahead of `parent` if `parent` were somehow isolated from newer store changes),
            - `child.ancestorCutoffs` copies every `[ancId, cutoff]` from `parent.ancestorCutoffs`, and adds `parent.frameId -> parent.localCommitSeq`.
          - Consequently:
            - Uncommitted sibling writes (sitting in `F1.delta`) have no entry in `F0.committedLog` and are **invisible** to `F2`.
            - Late sibling commits (`F1` commits into `F0`, allocating `F0.localCommitSeq = c_late > F2.ancestorCutoffs.get(F0)`) remain **strictly invisible** to `F2` across all subsequent reads (`C13-T01`, `C13-T02`).
            - Child `F2` sees all mutations committed into `F1` *before* `F2` began, while retaining an un-torn, consistent view of `F0` and `store` matching `F1`.
   - **Concurrent Sibling Commit Ordering (`C-13`):** Inside an outer transaction on Node.js's single-threaded event loop, `commitFrame(frame)` settles `frame.inFlightOps` first, then executes **re-verification of ancestors (`"ACTIVE"`), validation (`readSet`, `writeSet`, `predicateScans`), `++parent.localCommitSeq` allocation, `delta`/`committedLog` merge, set propagation, and `frame.state = "CLOSED"` inside a single strictly synchronous non-yielding block**. Because there is no `await` inside this critical section, overlapping sibling commits (`Promise.all([T1, T2])`) serialize deterministically in commit completion order without locks or deadlocks.
   - **Isolated `TransactionFrame` Structure:**
     `{ frameId: string; depth: number; parent: TransactionFrame | null; root: { txId: string; state: "ACTIVE" | "CLOSING" | "CLOSED" }; state: "ACTIVE" | "CLOSING" | "CLOSED"; storeSnapshotSeq: number; ancestorCutoffs: Map<string, number>; localOpSeq: number; localCommitSeq: number; inFlightOps: Set<Promise<unknown>>; readSet: Set<TableKey>; writeSet: Set<TableKey>; predicateScans: PredicateWatch[]; committedLog: Map<TableKey, Array<{ seq: number; value: MapValue | TOMBSTONE }>>; delta: Map<TableKey, { opSeq: number; value: MapValue | TOMBSTONE }> }`.
     *(Note: Because `frame`'s `storeSnapshotSeq` + `ancestorCutoffs` pin `frame`'s exact read boundary across all ancestors and `store`, tracking `readSet` / `writeSet` keys on `frame` and propagating those touched keys into `parentFrame` on commit preserves multi-level conflict detection: when `parentFrame` later commits to `grandparent`, `parentFrame` validates all propagated keys against `parentFrame.ancestorCutoffs`, which equals `frame`'s higher-ancestor cutoffs!)*

### 11.2 `C-13` Transaction Visibility & Lifecycle Algorithm (Precise Pseudocode)

```ts
// 1. BEGIN TRANSACTION
function beginTransaction(parentFrame: TransactionFrame | null): TransactionFrame {
  if (parentFrame !== null) {
    assertAncestorChainActive(parentFrame); // throws ConflictError if any ancestor is CLOSING | CLOSED
    const ancestorCutoffs = new Map(parentFrame.ancestorCutoffs);
    ancestorCutoffs.set(parentFrame.frameId, parentFrame.localCommitSeq);
    return createFrame({
      depth: parentFrame.depth + 1,
      parent: parentFrame,
      root: parentFrame.root,
      storeSnapshotSeq: parentFrame.storeSnapshotSeq,
      ancestorCutoffs,
    });
  }
  // Top-level caller has already acquired txMutex
  return createFrame({
    depth: 0,
    parent: null,
    root: { txId: nextId(), state: "ACTIVE" },
    storeSnapshotSeq: store.committedSeq,
    ancestorCutoffs: new Map(),
  });
}

// 2. SNAPSHOT RESOLUTION & READING A KEY (eliminates dirty reads & late-commit visibility)
function readKey(frame: TransactionFrame, tableKey: TableKey, recordRead = true): MapValue | null {
  assertAncestorChainActive(frame); // C-6 / C-9
  if (recordRead) frame.readSet.add(tableKey);

  // (a) Read-your-own-writes inside this frame (uncommitted delta)
  const local = frame.delta.get(tableKey);
  if (local !== undefined) {
    return local.value === TOMBSTONE ? null : structuredClone(local.value);
  }

  // (b) Walk ancestors bottom-up; inspect ONLY committedLog entries <= snapshot cutoff
  let ancestor: TransactionFrame | null = frame.parent;
  while (ancestor !== null) {
    const cutoff = frame.ancestorCutoffs.get(ancestor.frameId)!;
    const entries = ancestor.committedLog.get(tableKey);
    if (entries !== undefined) {
      for (let i = entries.length - 1; i >= 0; i--) {
        if (entries[i]!.seq <= cutoff) {
          const val = entries[i]!.value;
          return val === TOMBSTONE ? null : structuredClone(val);
        }
      }
    }
    ancestor = ancestor.parent;
  }

  // (c) Backing store snapshot <= frame.storeSnapshotSeq
  const baseVal = store.readCommittedAtOrBefore(tableKey, frame.storeSnapshotSeq);
  return baseVal === TOMBSTONE ? null : structuredClone(baseVal);
}

// 3. WRITING A KEY (strictly private write allocation; zero committed visibility advance across siblings)
function writeKey(frame: TransactionFrame, tableKey: TableKey, nextValue: MapValue | typeof TOMBSTONE): void {
  assertAncestorChainActive(frame);
  frame.writeSet.add(tableKey);
  const opSeq = ++frame.localOpSeq; // private write-allocation order ONLY
  frame.delta.set(tableKey, { opSeq, value: nextValue === TOMBSTONE ? TOMBSTONE : structuredClone(nextValue) });

  // Note: If frame executes direct repo mutations before starting a child frame, record a local frame
  // commit point ONLY in frame.committedLog/frame.localCommitSeq (invisible to siblings or parent until commit).
  const frameSeq = ++frame.localCommitSeq;
  appendLog(frame.committedLog, tableKey, {
    seq: frameSeq,
    value: nextValue === TOMBSTONE ? TOMBSTONE : structuredClone(nextValue),
  });
}

// 4. CONFLICT DETECTION (checks readSet, writeSet, and predicateScans against ancestors + store)
function detectConflicts(frame: TransactionFrame): void {
  const touchedKeys = new Set<TableKey>([...frame.readSet, ...frame.writeSet]);

  for (const key of touchedKeys) {
    // Check every ancestor commit made AFTER frame's cutoff for that ancestor
    let ancestor: TransactionFrame | null = frame.parent;
    while (ancestor !== null) {
      const cutoff = frame.ancestorCutoffs.get(ancestor.frameId)!;
      if (latestCommittedSeqInFrame(ancestor, key) > cutoff) {
        throw new ConflictError("Transaction conflict: ancestor or committed sibling modified key after snapshot.");
      }
      ancestor = ancestor.parent;
    }
    // Check backing store commits made AFTER frame.storeSnapshotSeq
    if (store.latestCommitSeq(key) > frame.storeSnapshotSeq) {
      throw new ConflictError("Transaction conflict: backing store modified key after snapshot.");
    }
  }

  // C-14 PredicateWatch phantom validation (see §11.3)
  for (const watch of frame.predicateScans) {
    validatePredicateWatchAgainstAncestors(watch, frame.parent, store);
  }
}

// 5. COMMITTING A NESTED TRANSACTION (reachable two-phase cleanup policy & non-masking abort, C-15, C-16, C-17)
async function commitNested<T>(frame: TransactionFrame, work: () => Promise<T>): Promise<T> {
  const parent = frame.parent!;
  let result!: T;
  let workError: unknown;
  let hasWorkError = false;
  let committed = false;

  try {
    try {
      result = await txStorage.run(frame, work);
    } catch (err) {
      workError = err;
      hasWorkError = true;
    }

    // Step 1 (CLOSING): Transition child state synchronously before settlement/abort
    frame.state = "CLOSING";

    if (hasWorkError) {
      // Rethrow workError directly so `finally` runs non-throwing `safeBestEffortAbortCleanup`
      // (which settles child inFlightOps first, clears child state, marks child CLOSED, never touches parent,
      // and never allows a cleanup fault to replace `workError`).
      throw workError;
    }

    // work() succeeded cleanly; run pre-commit closing settlement inside `try`.
    // If settlement itself throws CleanupError here, it propagates cleanly while `finally` forces child CLOSED
    // without touching or closing active `parent` (reachable cleanup-only error path, C-17).
    await settleFrameInFlightOps(frame);

    if (frame.hadDanglingOpsAtClose || !areAncestorsActive(parent)) {
      throw new ConflictError(
        frame.hadDanglingOpsAtClose
          ? "Transaction aborted because in-flight operations remained unfinished when scope returned."
          : "Nested transaction aborted because an ancestor left ACTIVE state."
      );
    }

    // --- Synchronous, zero-await atomic critical section ---
    detectConflicts(frame);

    if (frame.delta.size > 0) {
      const parentCommitSeq = ++parent.localCommitSeq;
      for (const [key, entry] of frame.delta.entries()) {
        const cloned = entry.value === TOMBSTONE ? TOMBSTONE : structuredClone(entry.value);
        parent.delta.set(key, { opSeq: ++parent.localOpSeq, value: cloned });
        appendLog(parent.committedLog, key, { seq: parentCommitSeq, value: cloned });
      }
    }
    for (const k of frame.readSet) parent.readSet.add(k);
    for (const k of frame.writeSet) parent.writeSet.add(k);
    for (const watch of frame.predicateScans) {
      parent.predicateScans.push(reanchorWatchExcludingFrame(watch, parent));
    }

    clearFrameStateAndClose(frame);
    committed = true;
    return result;
  } finally {
    if (!committed) {
      // Strictly non-throwing abort cleanup (C-16, C-17): settles child ops before clearing/closing child frame,
      // leaves active parent intact, and emits optional diagnostic warning without masking the unwinding error.
      await safeBestEffortAbortCleanup(frame, diagnostics?.onCleanupWarning);
    }
  }
}

// 6. COMMITTING A TOP-LEVEL TRANSACTION (init-guarded mutex + reachable cleanup/prune policy, C-15, C-16, C-17)
async function commitRoot<T>(work: () => Promise<T>): Promise<T> {
  const releaseMutex = await store.txMutex.acquire();
  let frame: TransactionFrame | undefined;
  let result!: T;
  let workError: unknown;
  let hasWorkError = false;
  let committed = false;

  try {
    // Frame init INSIDE `try` so any init failure reaches `finally { releaseMutex(); }` with `frame === undefined` (C-16, C-17)
    frame = beginTransaction(null);

    try {
      result = await txStorage.run(frame, work);
    } catch (err) {
      workError = err;
      hasWorkError = true;
    }

    // Step 1 (CLOSING): Transition both root frame and root state tracker synchronously
    frame.state = "CLOSING";
    frame.root.state = "CLOSING";

    if (hasWorkError) {
      // Rethrow workError directly so `finally` runs non-throwing settlement + rollback before releasing txMutex
      throw workError;
    }

    // work() succeeded cleanly; pre-commit settlement runs inside `try`.
    // Any CleanupError thrown here unwinds directly to caller (store untouched!) after `finally` closes frame & releases txMutex (C-17).
    await settleFrameInFlightOps(frame);

    if (frame.hadDanglingOpsAtClose) {
      throw new ConflictError(
        "Root transaction aborted because in-flight operations remained unfinished when scope returned."
      );
    }

    // --- Synchronous, zero-await atomic critical section ---
    detectConflicts(frame);

    if (frame.delta.size > 0) {
      const newStoreSeq = ++store.committedSeq;
      for (const [key, entry] of frame.delta.entries()) {
        store.applyCommittedWrite(key, entry.value, newStoreSeq);
      }
    }

    clearFrameStateAndClose(frame);
    committed = true;
    return result;
  } finally {
    try {
      if (frame !== undefined && !committed) {
        // Every non-commit exit path with an initialized frame runs strictly non-throwing best-effort abort cleanup:
        // guarantees settlement before clear, forces frame & root CLOSED, preserves store & unwinding error verbatim (C-15..C-17).
        await safeBestEffortAbortCleanup(frame, diagnostics?.onCleanupWarning);
      }
      // Best-effort history GC never masks an unwinding primary error and never falsely fails a committed tx (C16-T02, C-17).
      safeBestEffortPruneHistory(store, diagnostics?.onPruneWarning);
    } finally {
      // Unconditional mutex release on EVERY root exit path (init failure, work error, ConflictError, settlement error, commit, prune fault).
      releaseMutex();
    }
  }
}

// 7. IDEMPOTENT SETTLEMENT & NON-THROWING `finally` CLEANUP/PRUNE HELPERS (C-15, C-16, C-17)
async function settleFrameInFlightOps(frame: TransactionFrame): Promise<void> {
  if (frame.inFlightOps.size === 0) return;
  frame.hadDanglingOpsAtClose = true;
  await Promise.allSettled([...frame.inFlightOps]);
  frame.inFlightOps.clear();
}

function clearFrameStateAndClose(frame: TransactionFrame): void {
  frame.delta.clear();
  frame.committedLog.clear();
  frame.readSet.clear();
  frame.writeSet.clear();
  frame.predicateScans.length = 0;
  frame.inFlightOps.clear();
  frame.state = "CLOSED";
  if (frame.parent === null) {
    frame.root.state = "CLOSED";
  }
}

function forceFrameClosedEmergency(frame: TransactionFrame): void {
  // Non-throwing emergency cleanup fallback if an injected cleanup/rollback hook fails (C16-T03, C16-T05)
  try { frame.delta.clear(); } catch { /* ignore */ }
  try { frame.committedLog.clear(); } catch { /* ignore */ }
  try { frame.readSet.clear(); } catch { /* ignore */ }
  try { frame.writeSet.clear(); } catch { /* ignore */ }
  try { frame.predicateScans.length = 0; } catch { /* ignore */ }
  try { frame.inFlightOps.clear(); } catch { /* ignore */ }
  frame.state = "CLOSED";
  if (frame.parent === null) {
    frame.root.state = "CLOSED";
  }
}

function rollbackFrame(frame: TransactionFrame): void {
  // Strictly idempotent: safe to call zero, one, or multiple times with zero side effects on parent/store (C-15 #10).
  clearFrameStateAndClose(frame);
}

async function safeBestEffortAbortCleanup(
  frame: TransactionFrame,
  onCleanupWarning?: (err: unknown) => void
): Promise<void> {
  // Never throws out of `finally`: settles ops, runs rollbackFrame, guarantees forceFrameClosedEmergency,
  // records secondary warning if any hook faulted, and preserves the unwinding primary error 100% intact (C-16, C-17).
  try {
    await settleFrameInFlightOps(frame);
  } catch (err) {
    try { onCleanupWarning?.(err); } catch { /* ignore warning sink fault */ }
  }
  try {
    rollbackFrame(frame);
  } catch (err) {
    try { onCleanupWarning?.(err); } catch { /* ignore warning sink fault */ }
  } finally {
    forceFrameClosedEmergency(frame);
  }
}

function safeBestEffortPruneHistory(
  backingStore: InMemoryStore,
  onPruneWarning?: (err: unknown) => void
): void {
  // History pruning is best-effort GC in `finally`: failures invoke optional diagnostic hook and NEVER overwrite
  // an unwinding primary error (C16-T02) or invalidate an already-committed transaction (C-17).
  try {
    backingStore.pruneUnreferencedHistory();
  } catch (err) {
    try { onPruneWarning?.(err); } catch { /* ignore warning sink fault */ }
  }
}
```

#### `C-15`, `C-16`, `C-17` & `C-18` Exception-Handling, Reachability, Nested Mutex & Cleanup-Error Policy
1. **Explicit Two-Phase Cleanup-Error Policy (`C-17`, `C-18`):**
   - *Phase 1 — Pre-commit settlement inside `try` (when `work()` returned cleanly):* `await settleFrameInFlightOps(frame)` executes inside `try` while parent/store are still untouched. If settlement/cleanup fails here (`CleanupError`), that error is the unwinding primary failure: it **propagates directly to the caller** while `finally` completes emergency frame closure and (at root only) `releaseMutex()` (`C16-T03` Case B, `C16-T04` Case 2).
   - *Phase 2 — `finally` abort cleanup & post-tx history GC:* Entered when unwinding an error (`!committed`) or after committing (`committed === true`). Both `safeBestEffortAbortCleanup(frame)` and `safeBestEffortPruneHistory(store)` are **strictly non-throwing** (reporting faults only via optional non-throwing diagnostic sinks) so NO dead `!hasPrimaryError && !committed` condition exists, NO unwinding primary error (`InitError`, `workError`, `ConflictError`, or pre-commit `CleanupError`) can ever be overwritten (`C16-T02`, `C16-T03` Case A, `C16-T04` Cases 3 & 5), and NO already-committed transaction is falsely rejected due to post-commit GC failure (`C16-T04` Case 4: `R1` commits cleanly with persisted state while `onPruneWarning` captures `PruneError` and `txMutex` releases).
2. **Mutex acquisition, initialization & nested lifecycle (`C-16` #1, `C-18`):** Only `commitRoot` acquires and releases `txMutex`. `frame = beginTransaction(null)` executes inside `commitRoot`'s `try`; if initialization throws, `frame` stays `undefined`, `finally` skips frame cleanup cleanly, `safeBestEffortPruneHistory` runs safely, and `releaseMutex()` executes unconditionally (`C16-T01`, `C16-T04` Case 1, `C16-T05` Scenario A). Nested `commitNested` frames **never** release `txMutex` or close `frame.root` — while an enclosing parent/root `F0` catches a child failure and stays `"ACTIVE"`, `F0.root.state === "ACTIVE"` and `store.txMutex.isLocked() === true` until `F0` itself exits `commitRoot` (`C16-T03` Case C).
3. **Commit validation & merge (`C-15`):** `detectConflicts(frame)` runs inside `try` before mutating `parent` or `store`. Throwing `ConflictError` aborts with zero partial merges (`#7`), triggers `safeBestEffortAbortCleanup(frame)` + `"CLOSED"` transitions (`#1–#4`), leaves usable parents `"ACTIVE"` (`#8`), releases `txMutex` on root exit (`#5`), and preserves `ConflictError` verbatim (`#6`).
4. **Settlement ordering & idempotency (`C-15` #9, #10):** Even on `work()` error paths, `safeBestEffortAbortCleanup` awaits `settleFrameInFlightOps(frame)` **before** calling `rollbackFrame(frame)` / `forceFrameClosedEmergency(frame)`, and repeated invocations are idempotent no-ops.

### 11.3 `C-14` Phantom-Read Prevention & Collection-Scan Strategy Evaluation

#### Strategy Options Evaluated

| Strategy | Snapshot Guarantee | Matching Insert/Delete Detection | Non-Matching Insert Overhead (False Conflicts) | Nesting & Trade-Offs |
|---|---|---|---|---|
| **Option 1: Table-Level Version Counter** | Repeatable if combined with `C-13` | Detects any change in table | **High false conflicts:** Any write to `tasks` (even another `ownerId` or non-matching status) aborts unrelated filtered queries (`C14-T03` fails). | Simple, but fails minimal-conflict requirement. |
| **Option 2: Static Filter / Bucket Epochs** | Repeatable with `C-13` | Detects inserts matching fixed bucket keys `(ownerId, status)` | Moderate; fails or degrades to table-wide on `search`, `dueBefore`, `view: "today"`, multi-field combinations, or cross-attribute updates. | Rigid; hard to cover arbitrary `TaskListQuery` filters accurately. |
| **Option 3 (Selected): MVCC Snapshot Collection Scans + `PredicateWatch` Range Tracking** | **Full MVCC Snapshot:** `listRecords(table)` iterates candidate keys and resolves each key via `readKey(frame, tableKey, false)` using `C-13` `ancestorCutoffs` + `storeSnapshotSeq` (`C14-T01`, `C14-T02`, `C14-T04`, `C14-T05`). | **Exact predicate re-evaluation** on ancestor-changed keys: catches matching inserts (`C14-T01`), deletions (`C14-T02`), and filter-entering/leaving updates (`C14-T04`). | **Zero false conflicts:** Non-matching inserts/updates (`!predicate(newRecord)`) and other-owner changes never trigger conflicts (`C14-T03`). | `O(changedKeysSinceSnapshot)` at commit; requires deterministic capture of `nowIso`/`timezone` and key-history tracking for deleted/created keys. |

#### Selected `PredicateWatch` Mechanism & Pagination Determinism (`TaskRepository.list` & Sibling List Queries)
1. **Establishing Collection Snapshots:**
   - A collection scan gathers the union of keys known across `frame.delta`, ancestors' `committedLog`, and `store`, resolving every record strictly at `frame`'s `C-13` snapshot (`readKey(frame, key, false)`). Keys created *after* `frame`'s snapshot resolve to `null` (`C14-T01`); keys deleted *after* `frame`'s snapshot resolve to their snapshot version (`C14-T02`); records updated after `frame`'s snapshot to enter/leave the filter still hold their snapshot values (`C14-T04`).
   - Records matching `predicate(record)` form the immutable snapshot match set, which is sorted deterministically (`sortBy` + `id` ascending tie-breaker) and sliced by `(cursor, limit)` (`C14-T05`).
2. **Recording `PredicateWatch`:**
   - Captures `PredicateWatch = { table, predicate, matchedIds, baselineStoreSeq: frame.storeSnapshotSeq, baselineCutoffs: new Map(frame.ancestorCutoffs) }` into `frame.predicateScans` (and adds every returned/matched record key to `frame.readSet`).
   - Time-dependent filters (`view: "today" | "upcoming"`) freeze an explicit `{ nowIso, timezone }` snapshot parameter (caller-supplied or captured once from `clock` at query execution) inside the `predicate` closure so commit validation evaluates the exact same time window.
3. **Commit Validation (`validatePredicateWatchAgainstAncestors`):**
   - Inspects ONLY keys modified in ancestors (`ancestor.committedLog` where `seq > watch.baselineCutoffs.get(ancestor.frameId)`) or `store` (`commitSeq > watch.baselineStoreSeq`) after the watch baseline:
     - Let `latestAncestorVal` be the latest committed value in that changed ancestor/`store`.
     - If `watch.matchedIds.has(key)` AND (`latestAncestorVal === TOMBSTONE` OR `!watch.predicate(latestAncestorVal)`): throw `ConflictError` (matched item was deleted or exited filter).
     - If `watch.matchedIds.has(key)` AND `latestAncestorVal` changed in ancestor: `readSet` / watch detects modified matched record (`ConflictError`).
     - If `!watch.matchedIds.has(key)` AND `latestAncestorVal !== TOMBSTONE` AND `watch.predicate(latestAncestorVal) === true`: throw `ConflictError` (phantom matching insertion or filter-entering update).
     - If `!watch.matchedIds.has(key)` AND (`latestAncestorVal === TOMBSTONE` OR `!watch.predicate(latestAncestorVal)`): **no conflict** (`C14-T03`).
4. **Nested Interaction:** When a child commits into `parent`, `reanchorWatchExcludingFrame` preserves `baselineStoreSeq` and higher-ancestor `baselineCutoffs` so higher-level phantom inserts (`F0` inserting a matching task after `F2` scanned and merged into `F1`) are still detected when `F1` commits into `F0`.
5. **Documented Trade-Offs & Limitations:**
   - *Bounded in-memory version retention:* Supporting point-in-time snapshot reads after deletions/updates requires keeping per-key committed history in `InMemoryStore` while active transactions hold older `storeSnapshotSeq` cutoffs (pruned when zero active root frames remain under `txMutex`, keeping Phase 1 memory bounded).
   - *Not intended as a Phase 2 SQL mechanism:* `PredicateWatch` is scoped specifically to the Phase 1 `InMemoryStore` / `InMemoryUnitOfWork` adapter; Phase 2 PostgreSQL (`Drizzle`) delegates repeatable-read and phantom prevention to PostgreSQL transactional isolation (`REPEATABLE READ` / `SERIALIZABLE` or row-range locking).

### 11.4 `C-11` Architectural Trade-Off Analysis (Options A, B, and C)

| Evaluation Criterion | Option A: Serialized Nested Scopes (Safe-Point Barrier + Child Mutex) | Option B: Write-Set / LIFO Undo Journal + Intra-Tx Key Locks | Option C (Recommended): Per-Frame Copy-on-Write Delta Overlay + Merge-Time Conflict Check |
|---|---|---|---|
| **Correctness Guarantees** | Prevents races *only* if parent drains `inFlightOps` before child start **and** blocks all direct parent ops while any child is open. Otherwise delayed parent ops still race with full-store snapshot restore. | Reverses only keys in `child.undoLog`; preserves disjoint parent/sibling writes. However, shared store allows **dirty reads** of uncommitted sibling writes unless read locks are added. | **Strongest:** Per-frame snapshot isolation. Zero dirty reads across concurrent siblings; discarding `child.delta` mathematically cannot erase any parent or sibling mutation; merge-time key-version check catches lost updates. |
| **Concurrency Behavior** | Strictly sequential: `Promise.all([T1, T2])` and `Promise.all([parentOp, T1])` are serialized end-to-end. | Allows concurrent disjoint-key execution; same-key concurrent writes fail eagerly via key-ownership lock (`ConflictError`). | Allows concurrent disjoint-key execution (`Promise.all([T1, T2])` and `Promise.all([parentOp, T1])`); detects same-key conflicts deterministically at merge (`ConflictError`). |
| **Rollback Semantics** | Full-store `structuredClone` restore (heavy; unsafe if any concurrent write bypassed barrier). | Replays `child.undoLog` LIFO and restores prior ancestor key ownership; promotes `undoLog` to parent on commit. | **O(1) / side-effect-free:** Discards `child.delta` after `inFlightOps` settlement; outer rollback discards `root.delta`. |
| **Deadlock Risks** | **High:** Waiting for `parent.inFlightOps` while blocking parent ops on `childMutex` deadlocks if a parent callback awaits a child signal or schedules ops in `Promise.all`. | **Low:** Eager non-blocking key-lock throws `ConflictError` immediately (no waiting). | **None:** Zero nested locks or barriers; only root holds `txMutex`. |
| **Implementation Complexity** | Medium, but fragile coordination between `inFlightOps` drain and `childMutex`. | Medium-high: requires undo entries + careful ancestor key-ownership stack restore on mixed commit/rollback. | **Moderate & Clean:** Frame-aware `get/set/delete/entries` helpers on `InMemoryStore` (~90 lines) + clean `TransactionFrame` merge/discard. |
| **Testability** | Harder to test concurrent sibling overlap because concurrency is suppressed. | Good, though dirty-read edge cases need extra assertions. | **High:** Directly tests disjoint concurrency, same-key conflict rejection, non-dirty-read isolation, and non-destructive rollback. |
| **Compatibility with `WP-1B`** | Requires extra mutexes/barriers around every repo call inside parent frames. | Compatible with `InMemoryStore`, though `ConfirmationService` dirty reads must be guarded. | **100% Compatible:** Preserves `UnitOfWork` interface, `C-6` ancestor checks, `C-9` `"ACTIVE"→"CLOSING"→"CLOSED"` settlement, and `C-10` parent tracking cleanly. |

**Recommendation Rationale:** **Option C** is selected because it eliminates full-store nested snapshot restores altogether, guarantees **all 8 required correctness properties** below without suppressing disjoint concurrency, and avoids nested lock deadlocks:
1. *Parent ops cannot race with child savepoint creation/restoration:* Parent writes stay in `parentFrame.delta`; child reads/writes stay in `childFrame.delta`; child rollback only discards `childFrame.delta`.
2. *Sibling nested transactions cannot corrupt each other:* Concurrent siblings have isolated `delta` maps and merge-time `baseKeyVersions` conflict checks (`ConflictError`).
3. *Child rollback cannot erase successful parent mutations:* Discarding `childFrame.delta` leaves `parentFrame.delta` intact.
4. *Child rollback cannot erase successful sibling mutations:* Committed sibling merges reside in `parentFrame.delta` and are untouched when `childFrame.delta` is discarded.
5. *Deterministic parent/child rollback semantics:* Every frame follows `"ACTIVE" → "CLOSING"` (settle `inFlightOps`) → discard `delta` on error/dangling op OR conflict-checked merge on clean completion → `"CLOSED"`.
6. *Unawaited nested transactions cannot escape settlement (`C-10`):* Nested `runInTransaction` promises register in `parentFrame.inFlightOps` and are awaited before parent commit/rollback.
7. *Ancestor-chain `ACTIVE/CLOSING/CLOSED` checks remain effective (`C-6`/`C-9`):* Every store operation walks `frame → parent → root` and fails closed if any frame or `root` is `"CLOSING"` or `"CLOSED"`.
8. *No repo op can mutate state after its transaction closes/rolls back:* Once `state` enters `"CLOSING"` or `"CLOSED"`, all further mutations in that frame fail closed with `ConflictError`.

### 11.5 Additional In-Memory Repository Design Rules (`src/repositories/in-memory/`)
2. **Defensive Immutability (`structuredClone`):**
   - Every read/write deep-clones stored entities so callers cannot mutate internal repository state by reference.
3. **Strict Owner Filtering & Foreign-ID Safety:**
   - Every lookup checks `record.ownerId === ownerId`; foreign-owned IDs return `null` (or `{ outcome: "not_found" }` in `consumeAndConfirm`/`cancel`) without disclosing resource existence.
   - `create` and `update` validate that any referenced `parentTaskId` or `conversationId` exists and is owned by the same `ownerId` (`OD-WP1B-02`), throwing `NotFoundError` / `ConflictError` otherwise.
4. **Deterministic Ordering, Tie-Breakers & Pagination (`API_SPECIFICATION.md` §5):**
   - Stable sorting with deterministic tie-breaker (`id` ascending) and bounded page size (`1..100`, default `20`).
   - `listMessages` returns at most `limit` newest messages in chronological `(createdAt, id)` order.
5. **Single-Use Confirmation Atomicity, Persisted Expiration & `WP-1C` Contract (`consumeAndConfirm`, Review Findings `C-2`, `C-7`):**
   - Under the store lock, checks record exists & belongs to `ownerId` (else returns `{ outcome: "not_found" }`).
   - If `action.status !== "PENDING"`, returns `{ outcome: "already_resolved", action }` without mutating state.
   - If `Date.parse(resolvedAt) >= Date.parse(action.expiresAt)`, **persists `action.status = "EXPIRED"` in the store** and returns `{ outcome: "expired", action }`. `WP-1C` (`ConfirmationService`) commits the `runInTransaction` block on `{ outcome: "expired" }` so `EXPIRED` persists durably, and **then** throws `ConflictError` (`409`) to reject the operation without executing any task mutation.
   - Otherwise atomically transitions `PENDING` → `CONFIRMED` with `resolvedAt` and returns `{ outcome: "confirmed", action }`. When `ConfirmationService` executes the target mutation (`softDelete` / `purge`) inside the same `runInTransaction` callback and that mutation fails, `runInTransaction` rolls back **both** `PENDING → CONFIRMED` and any partial task state together so the action remains `PENDING` for safe retry before expiry.
   - Concurrent `Promise.all` confirm calls on the same `actionId` serialize under `txMutex` and yield **at most one `{ outcome: "confirmed" }`**, with all concurrent/sequential replays receiving `{ outcome: "already_resolved" }`.
6. **Trash-Gated, Confirmation-Protected Purge (`purge`, Review Finding `C-5`):**
   - Enforces `task.deletedAt !== null` (else throws `ConflictError` — cannot purge active non-trashed task).
   - Verifies `authorization.confirmedActionId` points to a `PendingAction` in the store with `ownerId === ownerId`, `actionType === "TASK_PURGE"`, `resourceId === taskId`, and `status === "CONFIRMED"` (else throws `ForbiddenError` / `ConflictError`). Only when both checks pass is the task permanently deleted from `tasks`.

---

## 12. Orchestration Port Specifications (`src/domain/ports/`)

Per `WP_1A_IMPLEMENTATION_PLAN.md` §3.2 and §3.3 Rule 2, `src/agent/orchestrator/` must depend **exclusively** on pure `src/domain/ports/` interfaces for conversation-history and execution-trace persistence, never importing `src/services/` or `src/repositories/`:

1. **`ConversationHistoryPort` (`src/domain/ports/conversation-history-port.ts`):**
   - `loadBoundedHistory(ownerId: OwnerId, conversationId: ConversationId, maxMessages: number): Promise<ConversationMessage[]>` — loads up to `maxMessages` (`OD-008`: default `30`) messages strictly scoped to `ownerId` and `conversationId`.
   - `persistTurnMessages(ownerId: OwnerId, conversationId: ConversationId, messages: readonly PersistPortMessageInput[]): Promise<ConversationMessage[]>` — persists user/assistant/tool message parts and supports `clientRequestId` deduplication and partial-output checkpointing (`FR-STREAM-004`, `FR-STREAM-005`).
2. **`ExecutionTracePort` (`src/domain/ports/execution-trace-port.ts`):**
   - `startRun(input: StartAgentRunPortInput): Promise<AgentRun>`
   - `recordToolStep(input: RecordToolStepPortInput): Promise<ToolExecutionTrace>`
   - `finishRun(input: FinishAgentRunPortInput): Promise<AgentRun>`

*(Concrete implementations of both ports will be built in `WP-1C` services and injected at the `src/app/api/` composition root in `WP-1E`.)*

---

## 13. Layered Architecture & Dependency Rules

All `WP-1B` modules must pass `eslint.config.mjs` (`boundaries/dependencies` + `no-restricted-imports`) with zero errors:

| `WP-1B` Module Path | Layer | Allowed Imports | Forbidden Imports |
|---|---|---|---|
| `src/domain/**` | `domain` | `src/domain/**`, `src/lib/**` | `infrastructure`, `repositories`, `services`, `agent/**`, `app/api`, `components`, `next`, `node:*` core built-ins, DB packages |
| `src/lib/**` | `lib` | `src/lib/**`, `src/domain/**` | `validation`, `infrastructure`, `repositories`, `services`, `agent/**`, `app/api`, `components`, `next`, DB packages |
| `src/infrastructure/identity-resolver.ts` | `infrastructure` | `src/infrastructure/**`, `src/domain/**`, `src/validation/**`, `src/lib/**`, Node core | `repositories`, `services`, `agent/**`, `app/api`, `components`, `next`, DB packages |
| `src/repositories/**` | `repositories` | `src/repositories/**`, `src/domain/**`, `src/infrastructure/**`, `src/lib/**`, Node core (`node:crypto`) | `validation`, `services`, `agent/**`, `app/api`, `components`, `next`, DB packages (`drizzle-orm`, `drizzle-kit`, `@supabase/*`, `pg`) |

*(Note: `src/domain/` uses pure TypeScript + standard ES/Web `Intl` / `Date`; UUID generation in `InMemory*Repository` lives in `src/repositories/in-memory/` where `node:crypto` is permitted.)*

---

## 14. Proposed Folder & File Structure (`WP-1B` Additions)

### New Source Files
- `src/domain/ids.ts` — Branded ID types and helper constructors.
- `src/domain/identity.ts` — `OwnerId`, `ActorIdentity`, `TrustedRequestContext`, `IdentityResolver` interface.
- `src/domain/task.ts` — `Task`, `TaskStatus`, `TaskPriority`, `TaskViewFilter`, `TaskSortField`, lifecycle/overdue invariants.
- `src/domain/conversation.ts` — `Conversation`, `ConversationMessage`, `MessagePart` union, `MessageRole`.
- `src/domain/pending-action.ts` — `PendingAction`, `PendingActionStatus`, expiry & single-use invariants.
- `src/domain/agent-run.ts` — `AgentRun`, `ToolExecutionTrace`, status & step-bound invariants.
- `src/domain/ports/conversation-history-port.ts` — `ConversationHistoryPort`.
- `src/domain/ports/execution-trace-port.ts` — `ExecutionTracePort`.
- `src/lib/date-time.ts` — Explicit IANA timezone validation, Today/Upcoming window helpers, deterministic natural-language date parser (`FR-SCHED-005`).
- `src/infrastructure/identity-resolver.ts` — `FailClosedIdentityResolver` (`OD-006`).
- `src/repositories/unit-of-work.ts` — `UnitOfWork` interface.
- `src/repositories/task-repository.ts` — `TaskRepository` interface & query/page types.
- `src/repositories/conversation-repository.ts` — `ConversationRepository` interface.
- `src/repositories/pending-action-repository.ts` — `PendingActionRepository` interface.
- `src/repositories/agent-run-repository.ts` — `AgentRunRepository` interface.
- `src/repositories/in-memory/in-memory-store.ts` — Backing store & `InMemoryUnitOfWork` with mutex + snapshot rollback.
- `src/repositories/in-memory/in-memory-task-repository.ts`
- `src/repositories/in-memory/in-memory-conversation-repository.ts`
- `src/repositories/in-memory/in-memory-pending-action-repository.ts`
- `src/repositories/in-memory/in-memory-agent-run-repository.ts`

### New Test Files
- `tests/unit/domain/task.test.ts`
- `tests/unit/domain/pending-action.test.ts`
- `tests/unit/domain/conversation-and-run.test.ts`
- `tests/unit/lib/date-time.test.ts`
- `tests/unit/infrastructure/identity-resolver.test.ts`
- `tests/integration/repositories/task-repository.test.ts`
- `tests/integration/repositories/conversation-repository.test.ts`
- `tests/integration/repositories/pending-action-repository.test.ts`
- `tests/integration/repositories/agent-run-repository.test.ts`
- `tests/integration/repositories/unit-of-work.test.ts`

### Config File Updated
- `package.json` — Append **only** the newly owned `WP-1B` files explicitly to the `format:check` allowlist (keeping `docs/`, `generated/`, `prompts/`, `README.md`, and future `WP-1C`–`WP-1E` untouched).

*(Remove `.gitkeep` placeholders in `src/domain/`, `src/lib/`, `src/repositories/`, and `tests/integration/` once real modules are placed there; keep `.gitkeep` in `src/app/api/`, `src/services/`, `src/agent/*`, and `tests/agent/`.)*

---

## 15. Error-Handling Contracts

- **Domain Invariants (`src/domain/`):** Throw typed `DomainInvariantError` (extending standard `Error` with stable `code` metadata, since `src/domain/` cannot import `src/infrastructure/errors.ts`), OR return discriminated domain validation results. Repositories/infrastructure map domain invariant errors cleanly to `ValidationError` (`400`) or `ConflictError` (`409`).
- **Identity Resolver (`src/infrastructure/identity-resolver.ts`):** Throws `UnauthorizedError` (`401`) when synthetic mode is disabled, environment is non-dev/test, or identity input is missing/invalid; throws `ForbiddenError` (`403`) if explicit policy forbids actor access.
- **Repositories (`src/repositories/`):**
  - Missing or foreign-owned lookup: `findById` returns `null` (preserving `404 NOT_FOUND` non-disclosure at service/API boundary).
  - Cross-owner parent/conversation reference on write: throws `NotFoundError` (`404`) or `ConflictError` (`409`).
  - Optimistic version mismatch (when `expectedVersion` provided): throws `ConflictError` (`409`).
  - Pending action replay / already resolved / expired: `consumeAndConfirm` and `cancel` persist `EXPIRED` when overdue and return typed outcomes (`{ outcome: "expired" | "already_resolved" | "not_found" }`) so callers reject with `ConflictError` (`409`) or `NotFoundError` (`404`) without rolling back the persisted `EXPIRED` state (`C-2`).
  - Permanent purge without Trash state or without valid `CONFIRMED` `TASK_PURGE` confirmation proof (`C-5`): throws `ConflictError` (`409`) if active (`deletedAt === null`), or `ForbiddenError` (`403`) / `ConflictError` (`409`) if authorization proof is missing, mismatched, unconfirmed, or foreign-owned.

---

## 16. Security & Ownership Requirements

1. **Trusted Server-Side Identity Boundary & Fail-Closed `OD-006` (`C-3`, `C-8`):** Synthetic identities cannot activate in `production`, `staging`, `preview`, or unknown environments, are disabled by default, prefer server-injected identity over dev headers (headers disabled by default), restrict `testOverrideOwnerId` to trusted `test`-only composition, never accept model/tool/body `userId`, and never auto-create production identities.
2. **Non-Bypassable Ownership Scoping:** Every repository method takes `ownerId: OwnerId` as a required parameter; no unscoped `findAll()` or unscoped `findById(id)` exists on any repository interface.
3. **Cross-Owner Reference Prevention (`OD-WP1B-02`):** Creating/updating a subtask (`parentTaskId`) or message (`conversationId`) or pending action validates same-owner ownership of the parent resource and rejects self-parenting.
4. **Trash-Gated Confirmation-Protected Permanent Purge (`C-5`):** `TaskRepository.purge` requires both `deletedAt !== null` and a verified `CONFIRMED` `TASK_PURGE` `PendingAction` targeting the same `(ownerId, taskId)`.
5. **No Secret Leakage:** `AgentRun` and `ToolExecutionTrace` store redacted summaries (`redactedArgsSummary`, safe `errorCode`) and never store raw `.env` secrets or full authorization headers.
6. **Single-Use Confirmation Replay & Persisted Expiry Protection (`C-2`):** `consumeAndConfirm` checks ownership, `PENDING` state, and `expiresAt` atomically; expired confirmations persist as `EXPIRED` while rejecting the attempted confirmation.

---

## 17. Testing Strategy & Acceptance Criteria (`WP-1B`)

### 17.1 Required Test Coverage & Concrete Acceptance Tests (`C-1`–`C-18`)
1. **Domain Unit Tests (`tests/unit/domain/`):**
   - `task.test.ts`: default `MEDIUM` priority (`OD-004`), `TODO`/`IN_PROGRESS`/`BLOCKED`/`COMPLETED` transitions (`OD-002`), `completedAt` invariant, soft-delete/restore/trashed-mutation guard (`OD-003`), **`C-4` (`OD-WP1B-01`)** nullable `projectId: ProjectId | null` slot (default `null`) with zero `Project` entity/lifecycle implementation, **`OD-WP1B-02`** `parentTaskId !== id` self-parent rejection, overdue calculation, scheduled range ordering.
   - `pending-action.test.ts`: `10m` default TTL (`OD-008`), `PENDING` → `CONFIRMED | CANCELLED | EXPIRED` transitions, terminal-state immutability.
   - `conversation-and-run.test.ts`: structured `MessagePart` variants, non-empty parts, `AgentRun` step-limit bounds (`8` default) and terminal state timestamps.
2. **Timezone & Natural-Date Unit Tests (`tests/unit/lib/date-time.test.ts`):**
   - Invalid IANA timezone rejection, `today` / `tomorrow` / `next week` / explicit ISO parsing across UTC, `Asia/Kolkata`, and `America/New_York` (including DST transition boundaries).
3. **`IdentityResolver` Security & Forged-Identity Acceptance Tests (`tests/unit/infrastructure/identity-resolver.test.ts` — `C-3`, `C-8`):**
   - **Default fail-closed:** Throws `UnauthorizedError` when `syntheticIdentityEnabled` is `false` even if a synthetic header or `testOverrideOwnerId` is supplied.
   - **Non-dev/test rejection:** Throws `UnauthorizedError` in `production`, `staging`, and `preview`, and never auto-creates a fallback production identity.
   - **Forged-identity tests (synthetic disabled & enabled):**
     - When synthetic mode is **disabled**: forged `x-dev-synthetic-owner-id`, `x-user-id`, `x-owner-id`, and `testOverrideOwnerId` all throw `UnauthorizedError`.
     - When synthetic mode is **enabled in `development`** (with header override disabled by default): forged `x-dev-synthetic-owner-id` / `x-user-id` cannot override the server-injected identity (or throws `UnauthorizedError` when no server default exists); `testOverrideOwnerId` is rejected in `development` (restricted to `effectiveEnv === "test"`).
     - When synthetic mode is **enabled in `test`**: `testOverrideOwnerId` works only via trusted test composition when `effectiveEnv === "test"`; untrusted headers (`x-user-id`, `x-owner-id`) are ignored/rejected.
   - **Malformed input rejection:** Rejects empty, whitespace, oversized (>128 chars), or control-character `ownerId` inputs with `UnauthorizedError`.
   - **Authorized synthetic resolution:** Returns deterministic `ActorIdentity` (`isSynthetic: true`) only in explicit `development` or `test` when `syntheticIdentityEnabled === true`.
4. **Repository Contract, Isolation & Correction Acceptance Tests (`tests/integration/repositories/`):**
   - **Two-Owner Isolation:** Owner A and Owner B cannot read, list, update, soft-delete, restore, purge, append messages to, or confirm each other's tasks, conversations, messages, pending actions, or agent runs.
   - **`C-1`, `C-6`, `C-9`, `C-10` & `C-11` Transaction Isolation, Delta Overlays, Context Lifecycle & Nested Regression Tests (`unit-of-work.test.ts`):**
     - Multi-repository failure inside `InMemoryUnitOfWork.runInTransaction` rolls back **all** mutated store maps to exact pre-transaction state (root `delta` discarded).
     - Concurrent top-level `Promise.all` transactions serialize cleanly via `txMutex` without lost updates or interleaved partial writes; external non-transactional reads cannot observe uncommitted transaction deltas; nested `runInTransaction` works without deadlock.
     - **`C-6` Escaped / Detached Async Work:** An unawaited or timer-delayed repository call (or nested `runInTransaction`) spawned inside `runInTransaction` that executes *after* the outer transaction has closed (`state === "CLOSED"`) fails closed with `ConflictError`, cannot bypass `txMutex`, and leaves post-commit/post-rollback store state uncorrupted.
     - **`C-9` & `C-10` Unfinished In-Flight Operations & Nested Tracking Regression Suite:**
       1. *Dangling op when `work()` resolves:* An unawaited transaction-scoped repo mutation starts while `state === "ACTIVE"` and remains pending when `work()` returns; `runInTransaction` enters `"CLOSING"`, settles `inFlightOps` **before** discarding `frame.delta`, transitions to `"CLOSED"`, releases `txMutex`, and rejects with `ConflictError`.
       2. *Dangling op when `work()` throws:* An unawaited in-flight mutation is still pending when `work()` throws; `runInTransaction` enters `"CLOSING"`, settles all `inFlightOps` **before** discarding `frame.delta`, and rethrows `workError` with zero post-rollback leak.
       3. *Operations spawned during `"CLOSING"`:* Any new repository operation or nested `runInTransaction` attempted while `state === "CLOSING"` (on current frame or ancestor) fails immediately with `ConflictError` without mutating any delta or store.
       4. *Clean nested `runInTransaction` without self-deadlock or premature outer close:* Outer frame performs work before and after `await runInTransaction(innerWork)`; `innerWork` merges `childFrame.delta` into `parentFrame.delta` cleanly without closing `outerFrame`, and outer subsequent writes succeed and commit together.
       5. *Caught nested failure / nested dangling op:* If `innerWork` throws or leaves an unawaited op inside `innerWork`, `childFrame` settles `childFrame.inFlightOps` and discards only `childFrame.delta`; if `outerWork` catches it, `outerWork`'s prior writes remain intact; if uncaught, `outer` discards `outerFrame.delta`.
       6. *Unawaited nested `runInTransaction` (`C-10`):* Outer frame tracks the nested `runInTransaction` promise in `parentFrame.inFlightOps`, enters `"CLOSING"` when `outerWork` returns (blocking new ops inside the unawaited child via ancestor check), settles the child, discards `outerFrame.delta`, and rejects with `ConflictError`.
     - **`C-11` Nested Savepoint Snapshot Isolation & Concurrent Parent/Sibling Regression Suite:**
       1. *Concurrent parent op + failing child (`C-11` primary scenario):* Outer transaction starts an unawaited repo op (`Task A`) that completes while child `T1` (`Task B`) is active; `T1` then fails and rolls back (`T1.delta` discarded); **`Task A` in `outerFrame.delta` is 100% preserved** when `outer` commits (after `Promise.all` / `await` of `Task A`), while `Task B` is absent.
       2. *Concurrent disjoint siblings (`Promise.all([T1, T2])` where `T1` fails and `T2` commits):* `T2` creates `Task C` and commits cleanly (`T2.delta` merged into `parentFrame.delta`); `T1` creates `Task B` and throws (`T1.delta` discarded); **`Task C` is 100% preserved** and `Task B` is absent.
       3. *Zero dirty reads across concurrent siblings:* While `T1` writes uncommitted `Task B` into `T1.delta` and suspends before commit, concurrent sibling `T2` calling `findById`/`list` does **not** see `Task B`.
       4. *Concurrent sibling same-key conflict:* Siblings `T1` and `T2` both read/mutate the same `task-1`; `T2` commits first (advancing `parent.localCommitSeq`), then `T1` attempts to commit and fails deterministically with `ConflictError`, preserving `T2`'s committed update cleanly.
       5. *Post-settlement liveness:* After any `C-9`/`C-10`/`C-11` rollback, subsequent transactions acquire `txMutex` cleanly with zero deadlock.
     - **`C-12` Multi-Level Ancestor Conflict Propagation & Stable Read Views Regression Suite (`C12-T01`–`C12-T07`):**
       1. **`C12-T01` (Grandchild reads key; root modifies it; grandchild commit detects conflict):** Root `F0` → Parent `F1` → Grandchild `F2`; `F2` reads key `K`, then `F0` modifies `K` (advancing `F0.localCommitSeq`); when `F2` attempts to commit into `F1`, ancestor validation detects `F0`'s newer commit sequence above `F2.ancestorCutoffs.get(F0)` and rejects `F2` with `ConflictError` without merging.
       2. **`C12-T02` (Grandchild writes key; root modifies it; parent commit prevents lost updates):** `F2` writes `K` and merges into `F1` (propagating `K` into `F1.writeSet`), then `F0` modifies `K`; when `F1` attempts to commit into `F0`, `F1` detects `F0`'s newer `localCommitSeq` above `F1.ancestorCutoffs.get(F0)` and rejects with `ConflictError`, preventing lost updates on `F0`.
       3. **`C12-T03` (Child reads same key twice while parent modifies it; stable read + deterministic conflict):** Child `F1` reads `K` (`"v1"`), parent `F0` updates `K` (`"v2"`), and `F1` reads `K` a second time—observing `"v1"` consistently (`ancestorCutoffs` + `storeSnapshotSeq` MVCC snapshot) and failing deterministically with `ConflictError` upon commit into `F0`.
       4. **`C12-T04` (Read-only grandchild commits; subsequent ancestor modification detected at validation boundary):** Read-only `F2` reads `K` (`F2.readSet`) and commits cleanly into `F1` (propagating `K` into `F1.readSet`); `F0` subsequently modifies `K`; when `F1` commits into `F0`, `F1` detects the propagated read-set conflict (`ConflictError`) and rolls back cleanly.
       5. **`C12-T05` (Three nested levels with disjoint writes commit successfully):** `F0` writes `Task A`, `F1` writes `Task B`, `F2` writes `Task C`; `F2 → F1 → F0` validate cleanly with zero false conflicts and all three tasks persist atomically.
       6. **`C12-T06` (Three nested levels with conflicting writes fail without partial merge):** `F2` writes both disjoint `Task X` and conflicting `Task Y` (modified by `F0`/`F1`); validation rejects `F2` (or `F1`) atomically before merging **any** delta entry, ensuring `Task X` is not partially merged.
       7. **`C12-T07` (Nested conflict followed by a new transaction causes no deadlock or stale context):** After any `C12-T01`–`C12-T06` `ConflictError`, `txMutex` releases cleanly, `AsyncLocalStorage` holds no stale `TransactionFrame`, and a subsequent top-level `runInTransaction` executes and commits normally.
     - **`C-13` Commit Visibility vs. Write Allocation Regression Suite (`C13-T01`–`C13-T05`):**
       1. **`C13-T01` (Delayed sibling commit):** Inside `F0`, sibling `F1` writes key `K` (incrementing `F1.localOpSeq`, without advancing `F0.localCommitSeq`) and pauses before committing; sibling `F2` starts *after* `F1`'s write allocation but *before* `F1` commits; `F1` commits into `F0`; `F2` reads `K` repeatedly and never observes `F1`'s late commit.
       2. **`C13-T02` (Repeatable read):** `F2` reads key `K` (observing snapshot value `v0`); sibling `F1` commits a modification (`v1`) to `K` into `F0`; `F2` reads `K` a second time; both `F2` reads return identical `v0`.
       3. **`C13-T03` (Commit conflict):** `F2` reads `K`; sibling `F1` commits a modification to `K`; `F2` attempts to commit a dependent write; `F2` receives deterministic `ConflictError` without partial merge.
       4. **`C13-T04` (Disjoint sibling write):** `F2` starts with a snapshot and reads/writes `K1`; sibling `F1` commits a modification to disjoint `K2`; `F2` commits cleanly without unnecessary conflict.
       5. **`C13-T05` (Three-level nested transaction with delayed sibling commits):** Uses three nested levels (`F0 → F1 → F2`), introduces delayed sibling commits across levels 2 and 3 plus failed rollback of a competing sibling; verifies exact snapshot visibility, multi-level conflict propagation, and zero version/state leak on rollback.
     - **`C-14` Phantom Reads During Collection Scans Regression Suite (`C14-T01`–`C14-T05`):**
       1. **`C14-T01` (Matching insertion):** `F1` calls `TaskRepository.list` matching filter `Q`; sibling `F2` inserts a new task matching `Q` and commits; `F1` repeats `TaskRepository.list(Q)` and observes the unchanged snapshot result (without the newly inserted task), and detects phantom conflict on commit if committing a write.
       2. **`C14-T02` (Matching deletion — snapshot stability + commit-time conflict & cleanup):**
          - *Operation sequence & verification:* Transaction `F1` calls `TaskRepository.list(Q)` and observes matching task `T`; sibling `F2` deletes (`softDelete` or `purge`) `T` and commits cleanly into parent/store; `F1` repeats `TaskRepository.list(Q)` and continues seeing `T` within `F1`'s existing MVCC snapshot; `F1` then writes another task `T_other` and attempts to commit; `F1` receives deterministic `ConflictError` at commit validation (`PredicateWatch` + `readSet` detects deletion of matched `T`), writes zero partial changes (`T_other` is NOT persisted/merged and `F2`'s deletion remains intact), and completes cleanup cleanly (`F1.state === "CLOSED"`, zero retained delta/watch state, mutex/parent usable).
       3. **`C14-T03` (Non-matching insertion):** `F1` calls `TaskRepository.list` with filter `Q` (e.g. `status: "TODO"` or specific `ownerId`); `F2` inserts a task that does not match `Q` (`status: "COMPLETED"` or another `ownerId`) and commits; `F1` commits cleanly with **zero unnecessary conflict** under `PredicateWatch`.
       4. **`C14-T04` (Filter membership update):** `F1` calls `TaskRepository.list(Q)`; `F2` updates an existing task so it enters or leaves filter `Q` and commits; `F1` repeats the query and retains its exact snapshot result, and detects conflict on commit.
       5. **`C14-T05` (Pagination consistency):** `F1` executes a filtered, sorted, paginated `TaskRepository.list` query (Page 1 & Page 2 via `cursor`/`limit`); `F2` inserts or deletes matching records and commits; `F1` repeats Page 1 / fetches Page 2 and observes deterministic, uncorrupted pagination and tie-breaker ordering within `F1`'s snapshot.
     - **`C-15` Commit-Validation Exception Rollback, Closure & Mutex Release Regression Suite (`C15-T01`–`C15-T06`):**
       1. **`C15-T01` (Nested commit conflict rolls back child delta and closes child frame):**
          - *Initial state:* Task `K` (`title: "v0"`) committed in `store`; root `F0` active.
          - *Operation sequence:* `F0` starts nested `F1`; `F1` reads `K` and updates/creates child task `C1` (`F1.delta`); before `F1` finishes, `F0` updates `K` (`"v1"`); `F1` returns normally so `commitNested` enters `"CLOSING"` and calls `detectConflicts(F1)`.
          - *Expected state:* `F1` is rejected with `ConflictError`; `C1` is absent from `F0` and `store`; `K` remains `"v1"` in `F0`; `F1.state === "CLOSED"` with `F1.delta`, `F1.committedLog`, `F1.readSet`, `F1.writeSet`, `F1.predicateScans`, and `F1.inFlightOps` all empty.
          - *Assertions:* Expect `ConflictError`; assert `F1.state === "CLOSED"` (not stuck in `"CLOSING"`); assert `F1`'s internal collections are empty (`size === 0`); assert `C1` does not exist in `F0`.
          - *Failure condition prevented:* Prevents failed `detectConflicts` during nested commit from leaving child frame stuck in `"CLOSING"` with retained dirty delta/tracking maps (`C-15`).
       2. **`C15-T02` (Root commit conflict rolls back root delta and closes root frame):**
          - *Initial state:* Task `K` (`title: "v0"`) committed in `store` (`committedSeq = 1`).
          - *Operation sequence:* Top-level transaction `R0` reads `K` and mutates `R1` inside `R0.delta`; simulate/trigger a commit-validation failure inside `detectConflicts(R0)` (e.g., `store` version mismatch hook or conflicting concurrent write check at root boundary); `commitRoot` enters `"CLOSING"` and executes `detectConflicts(R0)`.
          - *Expected state:* `R0` rejects with `ConflictError`; `store` retains only `K` (`"v0"`) at `committedSeq = 1` with `R1` absent; both `R0.state === "CLOSED"` and `R0.root.state === "CLOSED"`, and `R0.delta` / tracking sets are empty; `txMutex` is unlocked.
          - *Assertions:* Expect `ConflictError`; assert `R0.state === "CLOSED"` and `R0.root.state === "CLOSED"`; assert `store` state unchanged; assert subsequent operations via old `R0` AsyncLocalStorage snapshot fail closed with `ConflictError`.
          - *Failure condition prevented:* Prevents root validation failure from leaving `frame.state === "CLOSING"` / `root.state === "CLOSING"` or mutating backing `store` (`C-15`).
       3. **`C15-T03` (Parent remains usable after a caught child commit conflict):**
          - *Initial state:* Tasks `K` (`"v0"`) and `P0` in `store`.
          - *Operation sequence:* Root `F0` creates `P1` and modifies `K` (`"v1"`); `F0` launches nested `F1` inside `try { await uow.runInTransaction(...) } catch (err) { ... }` where `F1` triggers a commit-time `ConflictError` (e.g., conflicting child read/write on `K` or predicate conflict) and mutates `C_bad`; `F0` catches `ConflictError`, then creates `P2`, updates `P0`, and returns cleanly.
          - *Expected state:* `F1` rejects with `ConflictError` and rolls back `C_bad` (`F1.state === "CLOSED"`); `F0.state === "ACTIVE"` throughout catch block, commits `P1`, `P2`, `K = "v1"`, and updated `P0` into `store` cleanly, then closes as `"CLOSED"`.
          - *Assertions:* Caught error is `ConflictError`; `F0` succeeds without throwing; persisted `store` contains `P1`, `P2`, `K = "v1"`, updated `P0`, and zero trace of `C_bad`.
          - *Failure condition prevented:* Prevents child validation exception or cleanup from prematurely closing, clearing, or corrupting its parent frame (`C-15`).
       4. **`C15-T04` (A new top-level transaction succeeds after root commit conflict):**
          - *Initial state:* Store initialized with `K` (`"v0"`).
          - *Operation sequence:* Top-level transaction `R1` runs and fails at `detectConflicts(R1)` with `ConflictError` (after writing uncommitted `X1`); immediately afterward, top-level transaction `R2` acquires `txMutex`, reads `K`, creates `X2`, and returns cleanly.
          - *Expected state:* `R1` rejects cleanly with `ConflictError`, `X1` is absent, `R1.state === "CLOSED"`, `R1.root.state === "CLOSED"`, and `txMutex` is released; `R2` completes without timeout/deadlock and persists `X2`.
          - *Assertions:* `R1` rejects (`ConflictError`); `R2` resolves within normal time (`< 50ms`) with zero deadlock; `findById(X1) === null` and `findById(X2) !== null`.
          - *Failure condition prevented:* Prevents `txMutex` starvation/deadlock or stale root state after a failed root `detectConflicts` call (`C-15`).
       5. **`C15-T05` (No partial parent merge occurs when validation fails):**
          - *Initial state:* `K1` and `K2` exist; `F0` starts; `F1` starts (`F1.ancestorCutoffs[F0] = 0`).
          - *Operation sequence:* Inside `F1`, `F1` writes multiple disjoint/new records `New1`, `New2`, updates `K1`, AND also touches conflicting `K2` (which `F0` modifies after `F1` began); `F1` commits cleanly from user callback, triggering `detectConflicts(F1)`.
          - *Expected state:* `detectConflicts(F1)` rejects atomically before iterating `F1.delta` into `F0`; `New1`, `New2`, and `K1` updates from `F1` are 100% absent from `F0` (neither `F0.delta`, `F0.committedLog`, `F0.readSet`/`writeSet`, nor `F0.localCommitSeq` changes).
          - *Assertions:* `F1` rejects with `ConflictError`; `F0` sees zero entries for `New1`/`New2`, original `K1`, modified `K2`, unchanged `F0.localCommitSeq`, and `F1.state === "CLOSED"`.
          - *Failure condition prevented:* Prevents partial merge of earlier delta keys or read/write sets into `parent` before a conflict on a later key/predicate throws (`C-15`).
       6. **`C15-T06` (Original `ConflictError` is preserved and mutex is released):**
          - *Initial state:* Instrumented/test-subclass `UnitOfWork` or deterministic conflict scenario throwing a `ConflictError` instance with specific `code`, message, and metadata during commit validation, plus a settled/unsettled in-flight read check verifying settlement completes before cleanup.
          - *Operation sequence:* Run both a nested failing commit and a root failing commit where `detectConflicts` throws the `ConflictError` (optionally with an idempotency double-cleanup check verifying calling `rollbackFrame` again in cleanup is a safe no-op); inspect caught error reference, `inFlightOps` settlement order, and `txMutex` lock availability immediately in caller's `catch`/`finally`.
          - *Expected state:* The exact thrown `ConflictError` object reference/message is rethrown untouched (not swallowed or overwritten by cleanup errors); all `inFlightOps` settled prior to rollback completion; `txMutex` is already released before `commitRoot` finishes rejecting; repeated `rollbackFrame` invocation is idempotent.
          - *Assertions:* `assert(caught === originalError)` / exact `ConflictError` code & message preserved; settlement-completed timestamp/flag is true prior to rollback completion; `store.txMutex.isLocked() === false` immediately after rejection; second `rollbackFrame` call throws nothing and leaves frame `"CLOSED"`.
          - *Failure condition prevented:* Prevents cleanup/`finally` blocks from masking or replacing the original `ConflictError`, leaking locked `txMutex`, racing cleanup ahead of `inFlightOps` settlement, or failing on repeated cleanup (`C-15`).
     - **`C-16` Initialization Failure Mutex Release & Non-Masking Cleanup/Pruning Regression Suite (`C16-T01`–`C16-T05`):**
       1. **`C16-T01` (Frame initialization failure releases the mutex):**
          - *Initial state:* `store` initialized at `committedSeq = 0`; `txMutex` unlocked; test fault injected into root `beginTransaction(null)` (e.g., failing tx-ID generator or snapshot-init hook).
          - *Operation sequence:* Caller invokes `uow.runInTransaction(work)`; `store.txMutex.acquire()` succeeds and `beginTransaction(null)` throws `InitError` inside `commitRoot`'s outer `try` before `work` runs.
          - *Expected state:* Original `InitError` rejects to caller; `frame` remains `undefined` (no orphaned frame); `store.committedSeq === 0`; `store.txMutex.isLocked() === false`.
          - *Assertions:* Expect rejected error `=== InitError`; verify `work` was never called; assert `store.txMutex.isLocked() === false` immediately inside caller's `catch`/`finally`.
          - *Failure condition prevented:* Prevents root `beginTransaction(null)` outside `try` from permanently leaking `txMutex` on initialization failure (`C-16` #1).
       2. **`C16-T02` (Pruning failure does not replace the original `ConflictError`):**
          - *Initial state:* Committed task `K`; `store.pruneUnreferencedHistory` instrumented to throw `PruneError`.
          - *Operation sequence:* Top-level transaction `R0` writes `X1`, triggers a validation `ConflictError` inside `detectConflicts(R0)`, enters `finally`, rolls back `R0`, and invokes `store.pruneUnreferencedHistory()` which throws `PruneError`.
          - *Expected state:* `ConflictError` (not `PruneError`) rejects to caller; `X1` is absent; `R0.state === "CLOSED"`; `R0.root.state === "CLOSED"`; `txMutex` is released.
          - *Assertions:* `assert(caught instanceof ConflictError)` and `assert(caught === originalConflictError)` (never `PruneError`); `store.txMutex.isLocked() === false`; `R0.state === "CLOSED"`; `findById(X1) === null`.
          - *Failure condition prevented:* Prevents `pruneUnreferencedHistory()` exception in `finally` from overwriting/suppressing the original `ConflictError` (`C-16` #2).
       3. **`C16-T03` (Mutex lifecycle & error policy hold across top-level and nested reachable cleanup failures):**
          - *Initial state:* `store` initialized cleanly with baseline task `B0`; fault hooks capable of throwing `CleanupError` either (Case A) inside `rollbackFrame` during `finally` abort cleanup or (Case B) inside pre-commit `settleFrameInFlightOps` during `"CLOSING"` after `work()` completes cleanly, plus nested child fault hooks (Case C) targeting `F1` abort/settlement cleanup inside an active top-level parent `F0`.
          - *Operation sequence:*
            - *Case A (Top-level suppressed post-error abort cleanup):* Top-level `R1` writes `X1`, throws `workError` (or validation `ConflictError`), enters `finally`, and injected fault throws `CleanupError` in `rollbackFrame` inside `safeBestEffortAbortCleanup`; `onCleanupWarning` diagnostic records `CleanupError`, `forceFrameClosedEmergency` runs, and `commitRoot` executes `releaseMutex()`.
            - *Case B (Top-level propagated pre-commit settlement failure — reachable cleanup-only path):* Top-level `R2` writes `X2` and returns cleanly (`!hasWorkError`), enters `"CLOSING"`, and pre-commit `await settleFrameInFlightOps(frame)` inside `try` throws `CleanupError`; execution unwinds through `finally` (`safeBestEffortAbortCleanup` -> `forceFrameClosedEmergency` -> `releaseMutex()`).
            - *Case C (Nested child cleanup failure isolation & nested mutex lifecycle):* Active top-level root transaction `F0` writes `P0`, executes nested child `F1` (tested for both nested Case A `workError` + `rollbackFrame` `CleanupError` and nested Case B clean `work()` + pre-commit `settleFrameInFlightOps` `CleanupError`), catches `F1`'s rejection inside `F0`, inspects mid-transaction frame/root/mutex state *while `F0` is still active inside its `catch` block*, then performs valid write `P1` in `F0` and lets `F0` exit `commitRoot`, followed by `R_next`.
          - *Expected state:*
            - Case A (after `R1` rejects): Original `workError`/`ConflictError` rejects verbatim (`CleanupError` suppressed into `onCleanupWarning`); `R1.state === "CLOSED"`, `R1.root.state === "CLOSED"`; `X1` absent; `store.txMutex.isLocked() === false`.
            - Case B (after `R2` rejects): `CleanupError` rejects directly to caller; `R2.state === "CLOSED"`, `R2.root.state === "CLOSED"`; `X2` absent from `store`; `store.txMutex.isLocked() === false`.
            - Case C (mid-transaction while `F0` is active vs. after `F0` exits `commitRoot`):
              - *Immediately inside `F0`'s `catch` block after `F1` fails:* Nested Case A throws `originalPrimaryError` (with `onCleanupWarning` recording `CleanupError`) and nested Case B throws `CleanupError`; `F1.state === "CLOSED"` with cleared state; `F0.state === "ACTIVE"` AND `F0.root.state === "ACTIVE"`; **`store.txMutex.isLocked() === true`** (nested cleanup MUST NOT release `F0`'s `txMutex`).
              - *After `F0` finishes `commitRoot`:* `F0` commits `P0` and `P1` cleanly (with zero trace of `F1`); `F0.state === "CLOSED"`, `F0.root.state === "CLOSED"`, and **`store.txMutex.isLocked() === false`**.
            - All cases: Immediate follow-up transaction `R_next` acquires `txMutex` and commits cleanly.
          - *Assertions:*
            - Cases A & B: `store.txMutex.isLocked() === false`, `frame.state === "CLOSED"`, `root.state === "CLOSED"`, and zero partial mutations in `store` immediately after `R1`/`R2` rejects; Case A `caught === originalPrimaryError` and `warning === CleanupError`; Case B `caught === CleanupError`.
            - Case C: Inside `F0`'s `catch` block assert `F1.state === "CLOSED"`, `F0.state === "ACTIVE"`, `F0.root.state === "ACTIVE"`, and **`store.txMutex.isLocked() === true`** (plus expected caught error & warning); after `F0` exits `commitRoot`, assert `F0.state === "CLOSED"`, `F0.root.state === "CLOSED"`, **`store.txMutex.isLocked() === false`**, and `P0`/`P1` persisted; after all cases, `R_next` commits cleanly.
          - *Failure condition prevented:* Prevents dead-code cleanup assertions while verifying reachable pre-commit settlement error propagation, non-masking `finally` suppression, and exact nested mutex lifecycle (never releasing `txMutex` or closing `root` prematurely while parent `F0` remains active) (`C-16`, `C-17`, `C-18`).
       4. **`C16-T04` (Subsequent transaction succeeds across initialization, pre-commit settlement, rollback cleanup, and both history-pruning failure modes):**
          - *Initial state:* Clean store; single-shot fault hooks armed independently across five distinct subcases for first transaction `R1` (disarmed automatically after invocation), followed immediately by healthy top-level `R2` reading prior state and creating/persisting task `T_healthy`:
            - *Case 1 — Initialization failure:* `beginTransaction(null)` throws `InitError`.
            - *Case 2 — Pre-commit settlement failure:* `R1` writes `X1`, `work()` returns cleanly (`!hasWorkError`), and pre-commit `settleFrameInFlightOps` inside `try` throws `CleanupError`.
            - *Case 3 — Rollback cleanup failure:* `R1` writes `X1`, throws primary `workError` (or `ConflictError`), enters `finally`, and `rollbackFrame` inside `safeBestEffortAbortCleanup` throws `CleanupError`.
            - *Case 4 — History-pruning failure after successful commit:* `R1` writes `X1` (`"v1"`), commits cleanly (`committed === true`), enters `finally`, and `store.pruneUnreferencedHistory()` throws `PruneError`.
            - *Case 5 — History-pruning failure while unwinding another error:* `R1` writes `X1`, fails with primary `workError`, `ConflictError`, or pre-commit `CleanupError` (`!committed`), enters `finally`, and `store.pruneUnreferencedHistory()` throws `PruneError`.
          - *Operation sequence:* Execute each subcase's `R1`, inspect `R1`'s exact outcome (rejection vs. clean commit), diagnostic hook records, `store.txMutex.isLocked()`, and `X1` presence/absence, then immediately execute healthy top-level `R2` creating and reading `T_healthy`.
          - *Expected state:*
            - *Case 1 (Init failure):* `R1` rejects with `InitError`; `X1` never created; `store.txMutex.isLocked() === false`; `R2` acquires `txMutex` (`< 50ms`) and commits `T_healthy`.
            - *Case 2 (Pre-commit settlement failure):* `R1` rejects with `CleanupError`; `X1` absent; `R1.state === "CLOSED"`, `R1.root.state === "CLOSED"`; `store.txMutex.isLocked() === false`; `R2` commits `T_healthy`.
            - *Case 3 (Rollback cleanup failure):* `R1` rejects with original primary `workError`/`ConflictError` (NOT `CleanupError`; `onCleanupWarning` records `CleanupError`); `X1` absent; `R1.state === "CLOSED"`, `R1.root.state === "CLOSED"`; `store.txMutex.isLocked() === false`; `R2` commits `T_healthy`.
            - *Case 4 (History-pruning failure after successful commit):* **`R1` resolves cleanly (does NOT reject)** with `PruneError` recorded via `onPruneWarning`; **`X1` IS durably persisted in `store`**; `R1.state === "CLOSED"`, `R1.root.state === "CLOSED"`; `store.txMutex.isLocked() === false`; `R2` reads persisted `X1` (`"v1"`) and commits `T_healthy` cleanly.
            - *Case 5 (History-pruning failure while unwinding another error):* `R1` rejects with the original unwinding error (`workError`/`ConflictError`/pre-commit `CleanupError`, NOT `PruneError`; `onPruneWarning` records `PruneError`); `X1` absent; `R1.state === "CLOSED"`, `R1.root.state === "CLOSED"`; `store.txMutex.isLocked() === false`; `R2` commits `T_healthy`.
          - *Assertions:* Verify exact outcome distinction (`R1` resolves in Case 4 vs. rejects with the exact expected error in Cases 1, 2, 3, 5), exact `onCleanupWarning`/`onPruneWarning` captures, `findById(X1)` presence in Case 4 vs. `null` in Cases 1–3 & 5, `store.txMutex.isLocked() === false` after every `R1`, `R2` commits within `< 50ms` without deadlock/poisoning, and `findById(T_healthy)` returns persisted task (plus `X1` intact in Case 4).
          - *Failure condition prevented:* Prevents conflating post-commit GC faults (which must NOT fail committed `R1`) with error-unwinding pruning faults, pre-commit settlement faults, or rollback cleanup faults, while guaranteeing `txMutex` and `AsyncLocalStorage`/store never deadlock or poison subsequent transactions (`C-16`, `C-17`, `C-18`).
       5. **`C16-T05` (No retained frame state or partial backing-store changes after init vs. post-init failures):**
          - *Initial state:* Baseline task `B0` (`"v0"`) committed in `store` (`committedSeq = 1`); capture-frame telemetry hook enabled to observe `frame` when created.
          - *Operation sequence & Scenario Distinction:*
            - *Scenario A — Failure During Root Frame Construction (`beginTransaction(null)` throws `InitError`):* `beginTransaction(null)` fails before constructing any `TransactionFrame` (`frame` remains `undefined` / never recorded); verify backing store, mutex, active-tx tracker, and run follow-up tx `R_afterA`.
            - *Scenario B — Failures After Successful Frame Construction (`workError` + cleanup fault, `ConflictError` + `pruneUnreferencedHistory()` fault, or pre-commit settlement fault):* Constructed `frame` writes `Dirty1`/`Dirty2` into `delta` and populates `readSet`/`writeSet`/`predicateScans`/`inFlightOps` before failing.
          - *Expected state:*
            - *Scenario A:* `frame` was never constructed (`frame === undefined`); `store.txMutex.isLocked() === false`; zero active transactions (`activeDepth === 0`, `txStorage.getStore() === undefined`); `store.committedSeq === 1` with `B0` (`"v0"`) intact; `R_afterA` succeeds cleanly.
            - *Scenario B:* Captured `frame` transitions to `frame.state === "CLOSED"` and `frame.root.state === "CLOSED"` with all tracking collections empty (`delta.size === 0`, `committedLog.size === 0`, `readSet.size === 0`, `writeSet.size === 0`, `predicateScans.length === 0`, `inFlightOps.size === 0`); `store.committedSeq === 1`, `Dirty1`/`Dirty2` absent, `B0` intact (`"v0"`), and `txMutex` unlocked.
          - *Assertions:* Assert `capturedFrame === undefined` in Scenario A (do NOT access fields on unconstructed `frame`) plus `isLocked() === false` and active-tx check; assert `capturedFrame.state === "CLOSED"`, `size === 0` / `length === 0` on all captured collections in Scenario B; deep-equal backing store before vs. after both scenarios.
          - *Failure condition prevented:* Prevents partial writes, leaked active transactions, stale frame collections, or invalid assertions inspecting an unconstructed `frame` during init failures (`C-16`, `C-17`).
   - **`C-2` & `C-7` Confirmation/Mutation Atomicity, Persisted Expiry & Retry Semantics (`pending-action-repository.test.ts`, `unit-of-work.test.ts`):**
     - **Expired action persists `EXPIRED` while operation rejects:** Running the `WP-1C` confirmation contract inside `runInTransaction` on an expired action commits `status === "EXPIRED"` durably in the store, leaves target task untouched, returns `{ outcome: "expired" }` so the caller rejects with `ConflictError` (`409`), and causes all retries to observe `{ outcome: "already_resolved" }`.
     - **Valid confirmation + failed task mutation roll back together (`C-7`):** Inside `runInTransaction`, `consumeAndConfirm` returns `{ outcome: "confirmed" }` followed by a failing task mutation (e.g., missing/conflicting task or thrown error); rollback restores the `PendingAction` to `PENDING` **and** restores task state cleanly, allowing a valid retry before `expiresAt` to succeed once.
     - **Concurrent replay protection:** Concurrent `Promise.all` `consumeAndConfirm` calls on a valid `PENDING` action allow **exactly one** `{ outcome: "confirmed" }` and return `{ outcome: "already_resolved" }` for all concurrent/subsequent retries (zero duplicate side effects).
   - **`C-4` Deferred Project Scope Verification (`task-repository.test.ts`):**
     - Verifies `Task.projectId` persists as nullable `ProjectId | null` (`null` default) and confirms no `ProjectRepository` exists in `src/repositories/`.
   - **`C-5` Trash-Gated, Confirmation-Protected Purge (`task-repository.test.ts`):**
     - `purge` on an active (non-trashed, `deletedAt === null`) task fails with `ConflictError` even with a confirmation proof.
     - `purge` on a trashed task without a valid `CONFIRMED` `TASK_PURGE` `PendingAction` (e.g., missing proof, `PENDING` action, `TASK_DELETE` action, `EXPIRED`/`CANCELLED` action, wrong `resourceId`, or foreign-owned action) fails closed (`ForbiddenError`/`ConflictError`) and leaves the task intact in Trash.
     - `purge` on a trashed task with a valid `CONFIRMED` `TASK_PURGE` `PendingAction` belonging to the same `(ownerId, taskId)` permanently removes the task.
   - **Subtask Same-Owner Check (`OD-WP1B-02`):** Creating/updating a task with a foreign-owned `parentTaskId` fails (`NotFoundError`), and `parentTaskId === id` is rejected.
   - **Conversation Bounds & Dedupe (`conversation-repository.test.ts`):** `listMessages` respects `30`-message cap in chronological order; duplicate `clientRequestId` does not create duplicate messages.

### 17.2 Measurable Acceptance Thresholds
- `npm run typecheck`: `0` errors under strict TS.
- `npm run lint`: `0` errors, `0` warnings (`eslint-plugin-boundaries` + `no-restricted-imports` clean).
- `npm run format:check`: `0` formatting issues across the updated explicit allowlist.
- `npm test`: `100%` test pass rate across all `WP-1A` (23 tests) + all new `WP-1B` unit/integration tests including explicit `C-1`–`C-18` acceptance tests (`C12-T01`–`C12-T07`, `C13-T01`–`C13-T05`, strengthened `C14-T01`–`C14-T05`, `C15-T01`–`C15-T06`, `C16-T01`–`C16-T05` with nested mutex lifecycle & 5-case `C16-T04`, `0` skipped tests, `0` network/LLM calls).
- Line/branch coverage (`npm run test:coverage`) on `src/domain/`, `src/lib/`, `src/infrastructure/identity-resolver.ts`, and `src/repositories/in-memory/`: **>= 90% statements/lines** with **100% coverage of `IdentityResolver` fail-closed/forged-identity branches, `InMemoryUnitOfWork` commit-visibility MVCC snapshot reads / `ancestorCutoffs` / `PredicateWatch` phantom checks / ancestor conflict & set propagation / reachable two-phase cleanup, nested `txMutex` retention until root exit, init-safe `txMutex` release, non-masking abort cleanup & post-commit vs. error-unwinding history pruning, idempotent rollback & `"CLOSED"` guards / `"ACTIVE"→"CLOSING"→"CLOSED"` settlement guards, `TASK_PURGE` authorization checks, and confirmation atomicity/replay/expiry persistence guards**.

---

## 18. Dependency Assessment

**Zero new npm packages are required for `WP-1B`.**
- Uses existing pinned dependencies from `WP-1A`: TypeScript `6.0.3`, Vitest `5.1.2`, `@vitest/coverage-v8@5.1.2`, Node.js `24.19.0` (`node:crypto`, `Intl.DateTimeFormat`).
- No `zod` needed in `src/repositories/` (preserving the §3.2 boundary). No `@ai-sdk/*` or DB packages added.

---

## 19. Implementation Sequence (Post-Approval)

1. **Step 1 — Pure Domain & Date/Time Core:** Implement `src/domain/{ids,identity,task,conversation,pending-action,agent-run}.ts`, `src/domain/ports/{conversation-history-port,execution-trace-port}.ts`, and `src/lib/date-time.ts`.
2. **Step 2 — `IdentityResolver` Runtime:** Implement `src/infrastructure/identity-resolver.ts`.
3. **Step 3 — Repository Interfaces & In-Memory Adapters:** Implement `src/repositories/*.ts` and `src/repositories/in-memory/*.ts`.
4. **Step 4 — Prettier Allowlist & Verification Suite:** Write all 10 `WP-1B` test suites, append new `WP-1B` files explicitly to `package.json` `format:check`, run `npm run check` and `npm run test:coverage`, verify `import-boundaries.test.ts` still passes, and submit `WP_1B_IMPLEMENTATION_COMPLETION_REPORT.md` for PO review before `WP-1C`.

---

## 20. Risks and Mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| `src/domain/` accidental dependency on `src/infrastructure/errors.ts` | Medium | Medium | Enforce via `eslint.config.mjs`; throw pure `DomainInvariantError` in `src/domain/` and map at repository/service edges. |
| In-memory vs. Phase 2 PostgreSQL semantic drift (sorting, cursor, atomicity) | Medium | Medium | Mirror `DATABASE_DESIGN.md` constraints, deterministic tie-breakers, and transactional rollback semantics in `InMemoryUnitOfWork`. |
| Scope creep into `WP-1C` (`TaskService`) or deferred P1 `Project` CRUD (`OD-001`) | Medium | High | Restrict `WP-1B` strictly to entities, `IdentityResolver`, repositories, and ports; confirm `OD-WP1B-01` before implementing. |
| Concurrent `InMemoryUnitOfWork` / nested `C-11`–`C-18` state corruption, stuck `"CLOSING"` frames, premature nested `txMutex` release, mutex starvation on init/cleanup/prune faults, masked `ConflictError`, post-commit GC failing committed tx, late-commit visibility leaks, or phantom reads in async tests | Low | Medium | Separation of uncommitted `localOpSeq` from commit-time `committedSeq`/`localCommitSeq` + inherited `ancestorCutoffs` MVCC snapshots + `PredicateWatch` collection-scan conflict detection + atomic full-ancestor validation & set propagation + reachable two-phase cleanup policy (pre-commit settlement vs. non-throwing `finally` abort/GC) + root-only `txMutex` release + `C-9`–`C-18` (`C12-T01`–`T07`, `C13-T01`–`T05`, `C14-T01`–`T05`, `C15-T01`–`T06`, `C16-T01`–`T05`) regression tests. |

---

## 21. Open Decisions & Newly Approved `WP-1B` Decisions

### Approved `WP-1B` Product Owner Decisions (2026-12-15)
1. **`OD-WP1B-01` — `Project` Entity Scope (`C-4` / `OD-001`) — `APPROVED`:**
   - `Project` entity, `ProjectRepository`, `ProjectService`, and Project CRUD/tools remain **deferred to P1 per `OD-001`**. `WP-1B` retains only a nullable `ProjectId` (`projectId: ProjectId | null`) reference slot on `Task`.
2. **`OD-WP1B-02` — Subtask `parentTaskId` Scope (`OD-005` / `OD-022`) — `APPROVED`:**
   - `WP-1B` enforces immediate self-parent prohibition (`parentTaskId !== id`) and same-owner `parentTaskId` checks; multi-level hierarchy, cycle detection, depth limits, and cascade/reparent policies remain deferred to P1 / Phase 2 (`OD-022`).

### Pre-Existing Open Decisions Remaining `OPEN`
- `OD-010` (LLM Provider/Model — **OPEN**, blocks live LLM integration in `WP-1D`/`1E`, does not block `WP-1B`).
- `OD-013` (Priority Agent write scoping — needed before `WP-1D`).
- `OD-017` (API cursor/PATCH/optimistic concurrency `version`/idempotency/`/ready` — needed before `WP-1E` API freeze; `WP-1B` includes non-breaking `version` and `cursor` hooks).
- `OD-018` (`messages.parts` JSONB versioning — `WP-1B` includes `partsSchemaVersion: 1` hook).

---

## 22. Explicit Implementation-Readiness Assessment

### **Verdict: READY FOR INDEPENDENT PRODUCT OWNER REVIEW — IMPLEMENTATION NOT AUTHORIZED**

All eighteen review findings (`C-1`–`C-18`, including `C-13` commit-time visibility separation with `storeSnapshotSeq` + `ancestorCutoffs`, `C-14` MVCC collection snapshots with `PredicateWatch` phantom-read protection and strengthened `C14-T02`, `C-15` exception-safe `try/finally` rollback, guaranteed `"CLOSED"` transitions, `txMutex` release, parent preservation, idempotent cleanup, `C-16` init-guarded `txMutex` release and original-error preservation, `C-17` elimination of dead cleanup-error branches with a reachable two-phase cleanup policy and updated `C16-T03`/`C16-T05`, `C-18` nested mutex lifecycle correction in `C16-T03` Case C and explicit distinction of pre-commit settlement, rollback cleanup, post-commit history-pruning, and error-unwinding history-pruning failures in `C16-T04`, and all `C12-T01`–`C12-T07`, `C13-T01`–`C13-T05`, `C14-T01`–`C14-T05`, `C15-T01`–`C15-T06`, and `C16-T01`–`C16-T05` regression specifications), cross-document Zod/RTM reconciliations, and both approved `WP-1B` decisions (`OD-WP1B-01`, `OD-WP1B-02`) are incorporated. `WP-1B` requires zero new npm dependencies, preserves all `WP-1A` boundary rules, and cleanly unblocks `WP-1C`–`WP-1E`. Implementation remains **NOT AUTHORIZED** until **separate explicit Product Owner approval and implementation authorization** of `generated/WP_1B_IMPLEMENTATION_PLAN.md` (**Revision 11**).

**STOPPING HERE:** No application code, tests, package changes, or commits have been created. Awaiting explicit Product Owner review and authorization.
