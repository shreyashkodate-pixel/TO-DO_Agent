# WP-1C Implementation Plan — Shared Application Services (`TaskService`, `ConversationService`, `ConfirmationService`)

**Prepared by:** Principal Software Architect, Senior Backend Engineer & QA Architect  
**Date:** 2026-12-16  
**Work Package:** Phase 1 / `WP-1C` — Shared Application Services (`src/services/`)  
**Baseline Verified:** Git `main...origin/main` at commit `e40d360` (`WP-1A` `0cafe2a` + `WP-1B` `e40d360`) | Clean Working Tree  
**Status:** Planning Artifact Only — **Awaiting explicit Product Owner review and approval before implementation**

---

## 1. Executive Summary

`WP-1C` builds the three shared, framework-independent application services—`TaskService`, `ConversationService`, and `ConfirmationService`—inside `src/services/`. Per `PRD.md` §5.3 and `SRS.md` `FR-TRAD-002` / `FR-TRAD-004`, both Traditional REST API routes (`WP-1E`) and Agentic tools (`WP-1D`) will invoke these exact services so business rules, ownership enforcement, transactional atomicity, and lifecycle invariants live in **one** authoritative layer.

`WP-1C` builds directly on the accepted `WP-1A` infrastructure/boundaries and `WP-1B` domain entities, pure date/time helpers, orchestration ports, `UnitOfWork`, and repository contracts without duplicating or weakening `WP-1B`'s MVCC/transaction guarantees.

Key boundaries enforced throughout `WP-1C`:
- **Zero HTTP / Next.js coupling:** No `next`, `Request`, `Response`, or `NextResponse` imports inside `src/services/`.
- **Zero AI / LLM / Orchestrator coupling:** No `ai` SDK, `@ai-sdk/*`, Model Factory, Orchestrator, agents, or tools (`WP-1D`).
- **Zero database coupling:** No `drizzle-orm`, `drizzle-kit`, `@supabase/*`, or `pg` (Phase 2).
- **Zero UI or auth implementation:** No `src/components/` (Phase 3) and no session/auth provider (Phase 5).

---

## 2. Verified Repository Baseline

Mandatory preflight inspection directly verified the following repository state on `2026-12-16`:

| Verification Check | Observed Result |
|---|---|
| **Git branch & HEAD** | `main` synced with `origin/main` at `e40d360` (`feat(wp-1b): implement domain core, fail-closed identity, repositories, and ports`), preceded by `0cafe2a` (`WP-1A`) and `dafeec9` (`Phase 0`). Working tree is clean (`0` modified, `0` untracked). |
| **`WP-1A` artifacts** | `package.json` (`engines`: Node `24.19.0`, npm `11.17.0`, pinned deps incl. `ai@7.1.5`, `zod@4.6.7`, `typescript@6.0.3`, `vitest@5.1.2`), `tsconfig.json` (strict), `eslint.config.mjs` (12-layer `boundaries` + `no-restricted-imports`), `src/infrastructure/{env,errors,logger,request-context,response}.ts`, `src/validation/common.ts`, 6 unit suites. |
| **`WP-1B` artifacts** | Matches `WP_1B_IMPLEMENTATION_COMPLETION_REPORT.md` 100%: `src/domain/{ids,identity,task,conversation,pending-action,agent-run}.ts`, `src/domain/ports/{conversation-history-port,execution-trace-port}.ts`, `src/lib/date-time.ts`, `src/infrastructure/identity-resolver.ts`, `src/repositories/{unit-of-work,task-repository,conversation-repository,pending-action-repository,agent-run-repository}.ts`, `src/repositories/in-memory/*` (5 files), 10 test suites (`85/85` total tests passing, `>= 90%` coverage on all target `WP-1B` paths). |
| **ESLint `services` boundary** | `eslint.config.mjs` (`L196–L211`, `L368–L375`) allows `src/services/**` to import `services`, `domain`, `validation`, `repositories`, `infrastructure`, `lib`, and `node:*` core; forbids `agent/**`, `app/api`, `components`, `next`, and DB packages. |
| **Remaining `.gitkeep` placeholders** | `src/services/.gitkeep` exists (to be removed in `WP-1C` when real service files land); `src/app/api/.gitkeep`, `src/agent/*/.gitkeep`, and `tests/agent/.gitkeep` remain untouched until `WP-1D`/`1E`. |
| **Baseline discrepancies** | **None.** Actual files match `WP_1B_IMPLEMENTATION_PLAN.md` Revision 11 and `WP_1B_IMPLEMENTATION_COMPLETION_REPORT.md`. |

---

## 3. WP-1C Scope and Exclusions

### 3.1 In-Scope for `WP-1C`
1. **Shared Service Contracts & Context (`src/services/`):**
   - `ServiceClock`, `ServiceConfig` (injectable defaults aligned with `OD-008`: `conversationMaxMessages = 30`, `confirmationExpiryMinutes = 10`), `ServiceContext` (built exclusively from server-resolved `TrustedRequestContext` / `ActorIdentity` + `timezone` + `requestId`).
   - Zod input-boundary schemas under `src/validation/` (or clean validation helpers reusing `src/validation/common.ts`) for service DTOs so Traditional API (`WP-1E`) and Agentic tools (`WP-1D`) share identical bounds.
2. **`TaskService` (`src/services/task-service.ts`):**
   - `create`, `getById`, `list`, `getPending`, `update`, `complete`, `reopen`, `softDelete`, `restore`, `purge`.
   - Enforces `OD-002` statuses, `OD-004` `MEDIUM` default priority, `OD-003` Trash/restore/confirmation-protected purge, `OD-005`/`OD-WP1B-02` non-self & same-owner `parentTaskId`, `OD-WP1B-01` nullable `projectId` pass-through, timezone-aware `today`/`upcoming` & natural-language `dueAtExpression` (`FR-SCHED-005`), and overdue state computation (`FR-TASK-008`).
3. **`ConversationService` (`src/services/conversation-service.ts`):**
   - Implements `ConversationHistoryPort` (`loadBoundedHistory`, `persistTurnMessages`) plus `createConversation`, `getById`, `listConversations`, `appendMessage`, `listMessages`.
   - Enforces owner-scoped access, bounded `30`-message chronological window (`OD-008`, `FR-CONV-007`), `MessagePart` & `partsSchemaVersion` validation (`OD-018`), `clientRequestId` deduplication (`FR-STREAM-005`), and atomic multi-message turn persistence.
4. **`ConfirmationService` (`src/services/confirmation-service.ts`):**
   - `createPendingAction`, `getById`, `confirm`, `cancel`, `expire`.
   - Enforces `10`-minute configurable expiry (`OD-008`), Trash/active preconditions on action creation, single-use replay protection, persisted `EXPIRED` status on rejection (`C-2`), atomic `consumeAndConfirm` + protected mutation (`softDelete` or `purge`) rollback/retry (`C-7`).
5. **Minimal Additive `WP-1B` Query Hook (Pending PO Approval `OD-WP1C-01`):**
   - Add `excludeCompleted?: boolean` (or `"pending"` view support) to `TaskListQuery` in `src/repositories/task-repository.ts` and `InMemoryTaskRepository.list` so `TaskService.getPending` delegates `status !== "COMPLETED"` filtering cleanly before cursor pagination and `PredicateWatch` tracking without breaking any `WP-1B` behavior.
6. **Comprehensive Unit & Integration Tests (`tests/unit/services/` & `tests/integration/services/`)** plus explicit `package.json` `format:check` allowlist update.

### 3.2 Explicitly Excluded from `WP-1C`
- **No `WP-1D`:** Model Factory, Mock/Live LLM models, Main Orchestrator, 8 Agents, Tool Registry, Permission Manager, Tool Execution Engine, P0 tools, Vercel AI SDK streaming.
- **No `WP-1E`:** Next.js App Router `/api/*` routes, `NextResponse` adapters, `/api/health`, `/api/ready`.
- **No Deferred P1 Capabilities (`OD-001`, `OD-WP1B-01`, `OD-WP1B-02`):** `ProjectService`, `Category`/`Tag`, Subtasks/Checklists CRUD and multi-level cycle/cascade rules (`OD-022`), Reminders/Recurrence, Goals/Habits/Analytics, Memory, Conversation rename/delete (`FR-CONV-003`), Bulk task ops (`FR-VIEW-004`).
- **No Phase 2–5:** Drizzle ORM, Supabase client/RLS, SQL migrations, `src/components/` UI, authentication/sessions, Redis/Celery/BullMQ/workers.

---

## 4. Requirement-to-File-to-Test Traceability Matrix

| Req / ADR / Finding ID | Requirement Summary | `WP-1C` Target File(s) | Verification Test File(s) |
|---|---|---|---|
| `FR-TASK-001`, `002`, `003`, `009`, `OD-004` | Create/update tasks, title/description bounds, `MEDIUM` default priority | `src/services/task-service.ts`, `src/validation/task.ts` | `tests/unit/services/task-service.test.ts`, `tests/integration/services/task-service.integration.test.ts` |
| `FR-TASK-004`, `OD-002` | Status transitions, `complete` & `reopen` (`completedAt` invariant, idempotency) | `src/services/task-service.ts` | `tests/unit/services/task-service.test.ts` |
| `FR-TASK-005`, `OD-003`, `C-5` | Soft delete to Trash, restore, confirmation-protected `purge` (`PurgeAuthorization`) | `src/services/task-service.ts`, `src/services/confirmation-service.ts` | `tests/unit/services/task-service.test.ts`, `tests/integration/services/confirmation-flow.integration.test.ts` |
| `FR-TASK-006`, `010`, `NFR-SEC-001` | Server-resolved `ownerId` scoping; foreign-owned/missing returns `NotFoundError` | All `src/services/*.ts` | Two-owner isolation tests in all `tests/unit/services/*.test.ts` & `tests/integration/services/*.test.ts` |
| `FR-TASK-007`, `FR-VIEW-001`, `003`, `getPendingTasks` | List views (`inbox`, `today`, `upcoming`, `all`, `completed`, `trash`), search/sort/cursor, `getPending` | `src/services/task-service.ts`, `src/repositories/task-repository.ts` (`OD-WP1C-01`) | `tests/unit/services/task-service.test.ts`, `tests/integration/services/task-service.integration.test.ts` |
| `FR-TASK-008`, `FR-SCHED-001`, `005`, `NFR-TIME-001` | Due dates, scheduled window, explicit-timezone `interpretNaturalDate`, computed `isOverdue` | `src/services/task-service.ts`, `src/lib/date-time.ts` | `tests/unit/services/task-service.test.ts` (UTC, `Asia/Kolkata`, `America/New_York` DST) |
| `OD-005`, `OD-WP1B-01`, `OD-WP1B-02` | Nullable `projectId` slot; same-owner & non-self `parentTaskId` enforcement | `src/services/task-service.ts` | `tests/unit/services/task-service.test.ts`, `tests/integration/services/task-service.integration.test.ts` |
| `FR-TRAD-001`–`004` | Shared AI-free business services usable identically by REST & Tools | All `src/services/*.ts` | Static boundary tests + cross-service integration tests |
| `FR-CONV-001`, `002`, `004`–`007`, `FR-STREAM-004`, `005`, `OD-008`, `OD-018` | Conversation CRUD/listing, bounded `30`-msg history, `MessagePart` + `partsSchemaVersion`, `clientRequestId` dedupe, `ConversationHistoryPort` | `src/services/conversation-service.ts`, `src/validation/conversation.ts` | `tests/unit/services/conversation-service.test.ts`, `tests/integration/services/conversation-service.integration.test.ts` |
| `FR-AGENT-010`, `NFR-SEC-004`, `NFR-REL-001`, `002`, `C-2`, `C-7` | Pending action create (`10m` TTL), single-use `confirm` + atomic mutation/rollback/retry, persisted `EXPIRED`, `cancel`, replay protection | `src/services/confirmation-service.ts`, `src/validation/confirmation.ts` | `tests/unit/services/confirmation-service.test.ts`, `tests/integration/services/confirmation-flow.integration.test.ts` |
| `NFR-OBS-001`, `NFR-SEC-002` | Structured metadata logging (`requestId`, `ownerId` non-secret IDs) without leaking payloads/secrets | `src/services/*.ts` (optional `Logger`) | `tests/unit/services/*.test.ts` (log redaction assertions) |

---

## 5. `TaskService` Design and Contracts (`src/services/task-service.ts`)

### 5.1 Dependencies
```ts
export interface TaskServiceDependencies {
  readonly taskRepository: TaskRepository;
  readonly unitOfWork: UnitOfWork;
  readonly clock: ServiceClock;
  readonly logger?: Logger;
}
```

### 5.2 DTOs & Contracts
- **`TaskView`:** `Task & { readonly isOverdue: boolean }` (derived deterministically via `isTaskOverdue(task, clock.nowIso())` so Traditional UI and Agent tools share identical overdue semantics).
- **`CreateTaskServiceInput`:**
  - `title: string`
  - `description?: string | null`
  - `priority?: TaskPriority` (defaults to `"MEDIUM"` via domain entity)
  - `status?: Exclude<TaskStatus, "COMPLETED">` or `TaskStatus` (defaults to `"TODO"`)
  - `parentTaskId?: TaskId | null`
  - `projectId?: ProjectId | null` (`OD-WP1B-01`: passed through as nullable reference slot only; no Project lookup)
  - `dueAt?: string | null`
  - `dueAtExpression?: string | null` (mutually exclusive with explicit `dueAt`; interpreted via `interpretNaturalDate(expr, { nowIso, timezone: ctx.timezone })` — throws `ValidationError` if unrecognized!)
  - `scheduledStartAt?: string | null`
  - `scheduledEndAt?: string | null`
- **`UpdateTaskServiceInput`:** Partial patch (`title?`, `description?`, `status?`, `priority?`, `parentTaskId?`, `projectId?`, `dueAt?`, `dueAtExpression?`, `scheduledStartAt?`, `scheduledEndAt?`) + optional `{ expectedVersion?: number }` (`OD-017` hook). Rejects empty patches (at least one updatable field required) and rejects mutually exclusive `dueAt` + `dueAtExpression`.
- **`ListTasksServiceQuery` / `GetPendingTasksServiceQuery`:**
  - `view?`, `status?`, `priority?`, `search?`, `dueBefore?`, `dueAfter?`, `parentTaskId?`, `sortBy?`, `sortOrder?`, `cursor?`, `limit?`.
  - Service injects `nowIso: clock.nowIso()` and `timezone: ctx.timezone` before delegating to `taskRepository.list`.
  - Returns `{ items: TaskView[]; nextCursor: string | null; totalCount: number }`.
- **Method Signatures:**
  - `create(ctx: ServiceContext, input: CreateTaskServiceInput): Promise<TaskView>`
  - `getById(ctx: ServiceContext, taskId: TaskId, options?: { readonly includeDeleted?: boolean }): Promise<TaskView>`
  - `list(ctx: ServiceContext, query?: ListTasksServiceQuery): Promise<TaskViewPage>`
  - `getPending(ctx: ServiceContext, query?: GetPendingTasksServiceQuery): Promise<TaskViewPage>`
  - `update(ctx: ServiceContext, taskId: TaskId, patch: UpdateTaskServiceInput, options?: { readonly expectedVersion?: number }): Promise<TaskView>`
  - `complete(ctx: ServiceContext, taskId: TaskId, options?: { readonly expectedVersion?: number }): Promise<TaskView>`
  - `reopen(ctx: ServiceContext, taskId: TaskId, options?: { readonly expectedVersion?: number }): Promise<TaskView>`
  - `softDelete(ctx: ServiceContext, taskId: TaskId): Promise<TaskView>`
  - `restore(ctx: ServiceContext, taskId: TaskId): Promise<TaskView>`
  - `purge(ctx: ServiceContext, taskId: TaskId, authorization: PurgeAuthorization): Promise<{ readonly purged: true; readonly taskId: TaskId }>`

### 5.3 Business & Invariant Rules in `TaskService`
1. **Context Validation:** Validate `ctx.identity.ownerId` (`asOwnerId`) and `ctx.timezone` (`assertValidIanaTimezone`) on entry.
2. **Non-Disclosure on Lookup/Mutation:** Whenever `taskRepository.findById`, `update`, `softDelete`, `restore` returns `null`, or `purge` returns `false`, throw `NotFoundError("Task was not found.")` — identical outward error for missing and foreign-owned IDs (`FR-TASK-006`, `NFR-SEC-001`).
3. **`complete` & `reopen` Semantics (`OD-002`, `API_SPECIFICATION.md` §3.2):**
   - Executed inside `unitOfWork.runInTransaction` (read -> invariant check -> conditional update) so check-then-act is atomic under MVCC/mutex!
   - `complete`: If `deletedAt !== null`, throw `ConflictError`. If `expectedVersion !== undefined && version !== expectedVersion`, throw `ConflictError`. If `status === "COMPLETED"` already, return existing `TaskView` idempotently without changing `completedAt` or `version`. Otherwise update to `status: "COMPLETED"`.
   - `reopen`: If `deletedAt !== null`, throw `ConflictError`. If `expectedVersion !== undefined && version !== expectedVersion`, throw `ConflictError`. If `status !== "COMPLETED"`, return existing `TaskView` idempotently. Otherwise update to `status: "TODO"` (clearing `completedAt = null`).
4. **Trash & Purge Rules (`OD-003`, `C-5`):**
   - `softDelete` delegates inside `unitOfWork` (`deletedAt = clock.nowIso()`). Double soft-delete throws `ConflictError` via domain/repo guard.
   - `restore` delegates inside `unitOfWork` (`updatedAt = clock.nowIso()`). Restoring non-trashed task throws `ConflictError`.
   - `purge` checks `taskId` and `PurgeAuthorization` and delegates to `taskRepository.purge` (which enforces `deletedAt !== null` + `CONFIRMED` `TASK_PURGE` proof owned by `(ownerId, taskId)`).

---

## 6. `ConversationService` Design and Contracts (`src/services/conversation-service.ts`)

### 6.1 Dependencies & Config
```ts
export interface ConversationServiceDependencies {
  readonly conversationRepository: ConversationRepository;
  readonly unitOfWork: UnitOfWork;
  readonly clock: ServiceClock;
  readonly maxHistoryMessages: number; // default 30 per OD-008
  readonly logger?: Logger;
}
```

### 6.2 Contracts & `ConversationHistoryPort` Implementation
`ConversationService` implements `ConversationHistoryPort` directly so `WP-1D`'s Main Orchestrator can receive a `ConversationService` instance behind the pure `ConversationHistoryPort` interface without knowing about `src/services/`.

- **Shared Service Methods:**
  - `createConversation(ctx: ServiceContext, input?: { readonly title?: string | null }): Promise<Conversation>`
  - `getById(ctx: ServiceContext, conversationId: ConversationId, options?: { readonly messageLimit?: number }): Promise<{ readonly conversation: Conversation; readonly messages: ConversationMessage[] }>`
    - Throws `NotFoundError` if missing or foreign-owned (`FR-CONV-006`).
    - Clamps `messageLimit` to `[1, maxHistoryMessages]`.
  - `listConversations(ctx: ServiceContext, query?: { readonly cursor?: string; readonly limit?: number }): Promise<ConversationListPage>`
  - `appendMessage(ctx: ServiceContext, input: AppendConversationMessageInput): Promise<ConversationMessage>`
    - Validates `role`, non-empty `parts`, `partsSchemaVersion` (defaults to `1`, `OD-018`), optional `clientRequestId`.
    - Delegates inside `unitOfWork.runInTransaction` to `conversationRepository.appendMessage`, honoring `(ownerId, conversationId, clientRequestId, role)` deduplication (`FR-STREAM-005`).
- **`ConversationHistoryPort` Methods:**
  - `loadBoundedHistory(ownerId: OwnerId, conversationId: ConversationId, maxMessages: number): Promise<ConversationMessage[]>`
    - Inside `unitOfWork` or scoped lookup: verifies `findConversationById(ownerId, conversationId)` is non-null (throws `NotFoundError` on missing/foreign-owned so orchestrator never runs on unauthorized `conversationId`!).
    - Validates `maxMessages` (`>= 1`) and clamps `effectiveLimit = Math.min(maxMessages, this.maxHistoryMessages)`.
    - Returns chronological `listMessages(ownerId, conversationId, { limit: effectiveLimit })`.
  - `persistTurnMessages(ownerId: OwnerId, conversationId: ConversationId, messages: readonly PersistPortMessageInput[]): Promise<ConversationMessage[]>`
    - Validates `messages` is non-empty (or returns `[]` cleanly if explicitly empty? Reject empty or no-op: returning `[]` for empty array or requiring >=1 — no-op `[]` is safe for cancelled zero-output turns while validating every provided message!).
    - Wraps the loop of `conversationRepository.appendMessage` calls inside **one** `unitOfWork.runInTransaction` block so all messages in a turn (user + assistant/tool parts) persist atomically or roll back together (`DATABASE_DESIGN.md` §7, `FR-STREAM-004`/`005`).

---

## 7. `ConfirmationService` Design and Contracts (`src/services/confirmation-service.ts`)

### 7.1 Dependencies & Config
```ts
export interface ConfirmationServiceDependencies {
  readonly pendingActionRepository: PendingActionRepository;
  readonly taskRepository: TaskRepository;
  readonly conversationRepository?: ConversationRepository;
  readonly unitOfWork: UnitOfWork;
  readonly clock: ServiceClock;
  readonly expiryMinutes: number; // default 10 per OD-008
  readonly logger?: Logger;
}
```

### 7.2 Method Contracts
- `createPendingAction(ctx: ServiceContext, input: CreateConfirmationInput): Promise<PendingAction>`
  - `input`: `{ actionType: PendingActionType; resourceId: TaskId; conversationId?: ConversationId | null; summary?: string; payload?: Record<string, unknown>; expiryMinutes?: number }`
  - Inside `unitOfWork.runInTransaction`:
    1. Fetch `task = await taskRepository.findById(ownerId, input.resourceId, { includeDeleted: true })`; if `null`, throw `NotFoundError`.
    2. Enforce action-type precondition:
       - `"TASK_DELETE"`: `task.deletedAt === null` (else throw `ConflictError("Task is already in Trash.")`).
       - `"TASK_PURGE"`: `task.deletedAt !== null` (else throw `ConflictError("Task must be in Trash before requesting permanent purge.")`).
    3. If `input.conversationId` is set and `conversationRepository` is injected, verify ownership (`NotFoundError` if foreign/missing).
    4. Generate safe human-readable summary if omitted (e.g., `Move task "${task.title}" to Trash` or `Permanently purge task "${task.title}" from Trash`) and bind `payload: { taskId: task.id, actionType: input.actionType, expectedVersion: task.version }` (never storing raw secrets).
    5. Call `pendingActionRepository.create(ownerId, { ..., expiryMinutes: input.expiryMinutes ?? this.expiryMinutes, nowIso: clock.nowIso() })`.
- `getById(ctx: ServiceContext, actionId: PendingActionId): Promise<PendingAction>`
  - Returns `PendingAction` or throws `NotFoundError` if missing/foreign-owned.
- `confirm(ctx: ServiceContext, actionId: PendingActionId): Promise<ConfirmationExecutionResult>`
  - **Exact `C-2` / `C-7` Atomic Transaction Protocol:**
    ```ts
    const nowIso = this.clock.nowIso();
    const txOutcome = await this.unitOfWork.runInTransaction(async () => {
      const consumeResult = await this.pendingActionRepository.consumeAndConfirm(
        ownerId,
        actionId,
        nowIso,
      );
      if (consumeResult.outcome !== "confirmed") {
        // Return normally so EXPIRED transition commits persistently when outcome === "expired" (C-2)
        return consumeResult;
      }

      const action = consumeResult.action;
      if (action.actionType === "TASK_DELETE") {
        const deleted = await this.taskRepository.softDelete(ownerId, action.resourceId, nowIso);
        if (deleted === null) {
          throw new NotFoundError("Target task no longer exists.");
        }
        return { outcome: "confirmed" as const, action, task: deleted };
      }

      if (action.actionType === "TASK_PURGE") {
        const purged = await this.taskRepository.purge(ownerId, action.resourceId, {
          confirmedActionId: action.id,
        });
        if (!purged) {
          throw new NotFoundError("Target task no longer exists.");
        }
        return { outcome: "confirmed" as const, action, task: null };
      }

      throw new ConflictError(`Unsupported pending action type: ${String(action.actionType)}.`);
    });

    if (txOutcome.outcome === "expired") {
      throw new ConflictError("Pending action has expired.");
    }
    if (txOutcome.outcome === "already_resolved") {
      throw new ConflictError("Pending action has already been resolved.");
    }
    if (txOutcome.outcome === "not_found") {
      throw new NotFoundError("Pending action was not found.");
    }
    return { status: "CONFIRMED", action: txOutcome.action, task: txOutcome.task };
    ```
- `cancel(ctx: ServiceContext, actionId: PendingActionId): Promise<CancelConfirmationResult>`
  - Runs `pendingActionRepository.cancel(ownerId, actionId, nowIso)` inside `unitOfWork.runInTransaction`:
    - Commits `"EXPIRED"` if overdue, then throws `ConflictError("Pending action has expired.")`.
    - Throws `ConflictError` on `"already_resolved"`, `NotFoundError` on `"not_found"`, and returns `{ status: "CANCELLED", action }` on `"cancelled"`.
- `expire(ctx: ServiceContext, actionId: PendingActionId): Promise<PendingAction>`
  - Marks `PENDING` action as `EXPIRED` via `markExpired`, throwing `NotFoundError` if missing/foreign or `ConflictError` if already non-`PENDING` (`CONFIRMED` / `CANCELLED`).

---

## 8. Repository and `UnitOfWork` Interaction Diagrams

### 8.1 `ConfirmationService.confirm` Atomic & Persisted-Expiry Flow (`C-2`, `C-7`)
```text
Caller (API Route / Test)
  │
  ▼
ConfirmationService.confirm(ctx, actionId)
  │
  ├─► UnitOfWork.runInTransaction(async () => {
  │     │
  │     ├─► PendingActionRepository.consumeAndConfirm(ownerId, actionId, nowIso)
  │     │     ├── [not_found]        ──► return { outcome: "not_found" }
  │     │     ├── [already_resolved] ──► return { outcome: "already_resolved" }
  │     │     ├── [expired]          ──► persist EXPIRED in store, return { outcome: "expired" }
  │     │     └── [confirmed]        ──► update status = CONFIRMED
  │     │           │
  │     │           ├─[TASK_DELETE]──► TaskRepository.softDelete(ownerId, resourceId, nowIso)
  │     │           │                    └── throws/null => UoW ROLLBACK (CONFIRMED -> PENDING)
  │     │           └─[TASK_PURGE]───► TaskRepository.purge(ownerId, resourceId, { confirmedActionId })
  │     │                                └── throws/false => UoW ROLLBACK (CONFIRMED -> PENDING)
  │     │
  │     └─► UoW commits (persists CONFIRMED+mutation OR persisted EXPIRED) / rolls back on throw
  │   })
  │
  ├── [txOutcome.outcome === "expired"]          ──► throw ConflictError (409); EXPIRED stays persisted!
  ├── [txOutcome.outcome === "already_resolved"] ──► throw ConflictError (409)
  ├── [txOutcome.outcome === "not_found"]        ──► throw NotFoundError (404)
  └── [txOutcome.outcome === "confirmed"]        ──► return { status: "CONFIRMED", action, task }
```

### 8.2 `ConversationService.persistTurnMessages` Flow (`ConversationHistoryPort`)
```text
Orchestrator (via ConversationHistoryPort)
  │
  ▼
ConversationService.persistTurnMessages(ownerId, conversationId, messages)
  │
  └─► UnitOfWork.runInTransaction(async () => {
        for msg of messages:
          ConversationRepository.appendMessage(ownerId, { conversationId, ...msg })
            ├── verifies conversation owned by ownerId (else NotFoundError -> full rollback)
            └── deduplicates by (ownerId, conversationId, clientRequestId, role)
      })
```

---

## 9. Transaction and Concurrency Strategy

1. **Delegate Atomicity to `UnitOfWork` (Never Reimplement Locks in Services):**
   - `TaskService.complete`, `reopen`, `update` (when checking `expectedVersion` or parent ownership), `softDelete`, `restore`, `purge`, `ConversationService.persistTurnMessages`, and all `ConfirmationService` mutations wrap their read-check-write sequences in `unitOfWork.runInTransaction(...)`.
   - Because `InMemoryUnitOfWork` (`WP-1B`) serializes top-level transactions via `txMutex` and supports nested frames via `TransactionFrame` + MVCC overlays + `PredicateWatch`, services work identically whether invoked top-level or nested inside a composite caller transaction!
2. **Post-Commit Error Throw for Persisted Expiry (`C-2`):**
   - `ConfirmationService.confirm` and `cancel` intentionally return `{ outcome: "expired" }` cleanly from `runInTransaction` so `UnitOfWork` commits `status = "EXPIRED"`, and then throw `ConflictError` outside `runInTransaction`.
3. **Concurrent Replay & Optimistic Concurrency:**
   - Concurrent `confirm` calls serialize on `txMutex` (Phase 1) / DB row lock (Phase 2), ensuring at most one `{ outcome: "confirmed" }` and deterministic `ConflictError` on all replays.
   - `TaskService.update`/`complete`/`reopen` pass optional `expectedVersion` to `TaskRepository` (`ConflictError` on mismatch).

---

## 10. Identity and Ownership Enforcement

1. **`ServiceContext` Contract (`src/services/service-context.ts`):**
   - Constructed solely from server-resolved `TrustedRequestContext` (`{ identity: ActorIdentity; requestId: string; timezone: string }`), validated via `asOwnerId` and `assertValidIanaTimezone`.
   - Service methods **never** accept `userId` or `ownerId` inside DTO payloads (`CreateTaskServiceInput`, `UpdateTaskServiceInput`, etc.); any extra fields on raw payloads are stripped/rejected by Zod boundary schemas in `src/validation/`.
2. **Consistent Non-Disclosure (`404 NOT_FOUND`):**
   - Missing IDs and foreign-owned IDs both surface `NotFoundError` from services (`FR-TASK-006`, `FR-CONV-006`, `SRS.md` §6).
3. **Cross-Entity Ownership:**
   - `parentTaskId` on `TaskService.create`/`update`, `conversationId` on `ConversationService`/`ConfirmationService`, and `resourceId` on `ConfirmationService` all validate same-owner ownership before mutating.

---

## 11. Error-Handling Strategy

Services throw only typed `AppError` subclasses from `src/infrastructure/errors.ts` (`ValidationError`, `NotFoundError`, `ConflictError`, `ForbiddenError`), or let repository `AppError`s propagate untouched:
- **Input / Zod / timezone / natural-date parse failures:** `ValidationError` (`400`) — converted via `ValidationError.fromZodError` or `ValidationError` for unrecognized `dueAtExpression` / invalid timezone.
- **Missing or foreign-owned entity:** `NotFoundError` (`404`).
- **Invalid lifecycle transition, trashed edit, version conflict, expired/already-resolved confirmation, active-task purge:** `ConflictError` (`409`).
- **Missing/mismatched `TASK_PURGE` authorization proof:** `ForbiddenError` (`403`).
- **Safe Logging:** Optional `Logger` (`src/infrastructure/logger.ts`) logs structured operation metadata (`requestId`, `ownerId`, entity IDs, action type, error code) and relies on `logger.ts` redaction — never logging raw secrets or full sensitive payloads at default `info` level.

---

## 12. Idempotency and Replay-Protection Strategy

1. **Confirmation Single-Use & Replay (`C-2`, `C-7`, `NFR-REL-002`):**
   - `ConfirmationService.confirm` and `cancel` only execute once for `PENDING` actions before `expiresAt`. Replays after `CONFIRMED`, `CANCELLED`, or `EXPIRED` fail with `ConflictError` (`409`).
   - Failed mutations inside `confirm` roll back `PENDING → CONFIRMED`, preserving safe retryability before `expiresAt` with zero duplicate side effects.
2. **Message Reconnect Deduplication (`FR-STREAM-005`):**
   - `ConversationService.appendMessage` and `persistTurnMessages` pass `clientRequestId` to `ConversationRepository.appendMessage`, returning the existing persisted message instead of duplicating.
3. **Status Transition Idempotency (`API_SPECIFICATION.md` §3.2):**
   - `OD-WP1C-02` (proposed): `TaskService.complete` on an already-`COMPLETED` non-trashed task and `TaskService.reopen` on an already-active non-`COMPLETED` non-trashed task act idempotently (returning current `TaskView` without mutating `completedAt` or `version`).

---

## 13. Dependency Injection and Testability

- All three services are plain TypeScript classes (paired with optional factory helpers `createTaskService`, `createConversationService`, `createConfirmationService`) receiving explicit constructor dependency objects:
  - Repositories (`TaskRepository`, `ConversationRepository`, `PendingActionRepository`), `UnitOfWork`, `ServiceClock` (`{ nowIso(): string }`), config limits (`maxHistoryMessages`, `expiryMinutes`), and optional `Logger`.
- Zero module-level mutable singletons (`InMemoryStore` is passed in per test or composition root).
- Unit tests can inject `vi.fn()` repository mocks/fault-injectors AND integration tests can inject real `InMemoryStore` + `InMemoryUnitOfWork` + `InMemory*Repository` with deterministic `ServiceClock`!

---

## 14. Import-Boundary Compliance

Every `WP-1C` file strictly obeys `eslint.config.mjs`:
- **`src/validation/{task,conversation,confirmation}.ts`** (`validation` layer): imports ONLY `zod`, `src/validation/common.ts`, `src/domain/**`, `src/lib/**`. Never imports `infrastructure`, `repositories`, `services`, `agent/**`, `next`, or DB packages.
- **`src/services/*.ts`** (`services` layer): imports ONLY `src/services/**`, `src/domain/**`, `src/validation/**`, `src/repositories/**`, `src/infrastructure/{errors,logger}.ts`, `src/lib/date-time.ts`. Never imports `agent/**`, `app/api`, `components`, `next`, or DB packages (`drizzle-orm`, `drizzle-kit`, `@supabase/*`, `pg`).

---

## 15. Detailed File-by-File Implementation Inventory

### New Source Files (`src/validation/` & `src/services/`)
1. `src/validation/task.ts` — Zod schemas for `CreateTaskInput`, `UpdateTaskInput`, `TaskListQuery`, `GetPendingTasksQuery` (using `src/validation/common.ts`, `TASK_STATUSES`, `TASK_PRIORITIES`, `TASK_VIEW_FILTERS`, `TASK_SORT_FIELDS`, rejecting unknown fields `.strict()` so forged `userId`/`ownerId` in payloads fail closed).
2. `src/validation/conversation.ts` — Zod schemas for `CreateConversationInput`, `MessagePart` union, `AppendMessageInput`, `ConversationListQuery` (`.strict()`).
3. `src/validation/confirmation.ts` — Zod schemas for `CreatePendingActionInput` (`.strict()`).
4. `src/services/service-context.ts` — `ServiceClock`, `ServiceContext`, `createServiceContext(trustedCtx)`, `toTaskView`, shared Zod-to-`ValidationError` validation helper.
5. `src/services/task-service.ts` — `TaskService` + `createTaskService` + DTO/result interfaces.
6. `src/services/conversation-service.ts` — `ConversationService` (implementing `ConversationHistoryPort`) + `createConversationService` + DTO/result interfaces.
7. `src/services/confirmation-service.ts` — `ConfirmationService` + `createConfirmationService` + DTO/result interfaces.

### Minimally Updated `WP-1B` Repository Contract (`OD-WP1C-01`)
8. `src/repositories/task-repository.ts` — Add optional `excludeCompleted?: boolean` to `TaskListQuery`.
9. `src/repositories/in-memory/in-memory-task-repository.ts` — Honor `query.excludeCompleted === true` inside `list` predicate (`record.status !== "COMPLETED"`).

### New Test Files (`tests/unit/` & `tests/integration/`)
10. `tests/unit/validation/service-schemas.test.ts` — Zod validation & unknown-field (`userId`/`ownerId`) rejection tests for task/conversation/confirmation schemas.
11. `tests/unit/services/task-service.test.ts` — Mocked-repo unit tests for `TaskService` (creation, defaults, natural-date parsing, DST/timezone boundaries, overdue, `complete`/`reopen`, Trash/restore/purge, `parentTaskId`, `projectId` slot, ownership `NotFoundError`, `expectedVersion` conflict, repo failure injection).
12. `tests/unit/services/conversation-service.test.ts` — Mocked-repo unit tests for `ConversationService` & `ConversationHistoryPort` (ownership, bounded `30`-msg clamping, `partsSchemaVersion`, `clientRequestId` dedupe, rollback on partial `persistTurnMessages` failure).
13. `tests/unit/services/confirmation-service.test.ts` — Mocked-repo unit tests for `ConfirmationService` (preconditions, TTL, `confirm`, `cancel`, `expire`, `EXPIRED` persistence while throwing `ConflictError`, replay protection, mutation failure rollback & retry).
14. `tests/integration/services/task-service.integration.test.ts` — Real `InMemoryStore` + `InMemoryUnitOfWork` + `InMemoryTaskRepository` integration tests (two-owner isolation, `getPending` cursor pagination, Trash/restore/purge, timezone views, concurrent updates).
15. `tests/integration/services/conversation-service.integration.test.ts` — Real `InMemoryUnitOfWork` + `InMemoryConversationRepository` integration tests (atomic `persistTurnMessages` rollback, reconnect dedupe, 30-msg window, two-owner isolation).
16. `tests/integration/services/confirmation-flow.integration.test.ts` — Real `InMemoryUnitOfWork` + `InMemoryTaskRepository` + `InMemoryPendingActionRepository` integration tests (end-to-end `TASK_DELETE` & `TASK_PURGE` confirmation flows, concurrent `Promise.all` replay, persisted expiry, mutation-failure rollback + valid retry).

### Config & Housekeeping Updates
17. `package.json` — Append **only** the new `WP-1C` source and test files explicitly to `format:check`.
18. Remove `src/services/.gitkeep` once `src/services/*.ts` files are created.

---

## 16. Unit and Integration Test Strategy

- **Unit Tests (`tests/unit/services/`, `tests/unit/validation/`):** Use deterministic `vi.fn()` repository/UoW doubles and fixed `ServiceClock` to test every service rule, Zod strictness (rejecting injected `userId`/`ownerId`), branch guard, and error mapping in isolation.
- **Integration Tests (`tests/integration/services/`):** Wire the three services to real `WP-1B` `InMemoryStore`, `InMemoryUnitOfWork`, and `InMemory*Repository` instances to prove end-to-end MVCC atomicity, two-owner isolation, Trash-to-purge flow, `getPending` pagination, and `ConversationHistoryPort` contract compliance.

---

## 17. Failure-Injection and Rollback Tests

Explicit failure-injection tests required in `WP-1C`:
1. **`TaskService` transaction rollback:** Inject failure after `softDelete`/`restore`/`complete`/`update` or nested validation failure inside `UnitOfWork` -> store state unchanged.
2. **`ConversationService.persistTurnMessages` atomic rollback:** Persist message 1 cleanly, inject error on message 2 (e.g., malformed/repo failure) -> message 1 is rolled back cleanly (`0` partial turn messages persisted).
3. **`ConfirmationService.confirm` mutation failure + retry (`C-7`):** `consumeAndConfirm` returns `confirmed`, then injected error in `taskRepository.softDelete` or `purge` (or missing task returning `null`/`false`) -> `UnitOfWork` rolls back `CONFIRMED -> PENDING`, allowing subsequent valid retry before `expiresAt` to succeed once.
4. **`ConfirmationService.confirm` / `cancel` persisted expiry (`C-2`):** Clock advances to `>= expiresAt` -> `confirm`/`cancel` throws `ConflictError`, **and** `PendingAction.status === "EXPIRED"` persists durably in store, causing all subsequent attempts to reject with `ConflictError`.
5. **Concurrent confirmation replay:** `Promise.all` invoking `ConfirmationService.confirm` concurrently -> exactly **one** succeeds (`status: "CONFIRMED"`), all concurrent/subsequent calls reject with `ConflictError`, and `softDelete`/`purge` runs **at most once**.

---

## 18. Coverage Thresholds and Verification Commands

All checks below must pass with `0` errors, `0` warnings, and `0` skipped tests:
- `npm run check` (`tsc --noEmit`, `eslint .`, updated `npm run format:check`, `vitest run` across all `WP-1A` + `WP-1B` + `WP-1C` tests).
- `npm run test:coverage`: **>= 90% statements/lines** across `src/services/` and `src/validation/`, with **100% coverage** on `ConfirmationService` confirm/cancel/expire/rollback branches, `TaskService` ownership/Trash/purge/status-transition guards, and `ConversationService` ownership/window-cap/dedupe paths, while maintaining `WP-1B`'s `>= 90%` thresholds.
- `tests/unit/architecture/import-boundaries.test.ts` continues passing (`0` violations).

---

## 19. Risks and Mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| `TaskService.getPending` pagination drift if filtering `COMPLETED` tasks outside `TaskRepository.list` | Medium | Medium | Add `excludeCompleted?: boolean` to `TaskListQuery` (`OD-WP1C-01`) so `InMemoryTaskRepository.list` filters before sorting/cursor/Watch. |
| Duplicating `WP-1B` domain/transaction rules inside services instead of reusing `UnitOfWork` & domain functions | Low | Medium | Keep entity invariants in `src/domain/*`, transaction isolation in `UnitOfWork`, and orchestration/authorization/port composition in `src/services/*`. |
| Unvalidated raw payloads leaking forged `userId`/`ownerId` into service calls | Low | High | Define `.strict()` Zod boundary schemas in `src/validation/{task,conversation,confirmation}.ts`; pass `ownerId` exclusively via server-constructed `ServiceContext`. |
| `ConversationService.loadBoundedHistory` silently returning `[]` for foreign-owned conversations | Medium | High | Explicitly check `findConversationById(ownerId, conversationId)` and throw `NotFoundError` before listing messages. |

---

## 20. Open Decisions and Product Owner Questions

### 20.1 Status of Existing `OPEN` Decisions (`OD-010`–`OD-031`)
All `22` decisions in `generated/OPEN_DECISIONS_REGISTER.md` remain `OPEN` and none block `WP-1C`:
- `OD-010` (LLM provider/model) remains `OPEN` (non-blocking; `WP-1C` has zero AI dependencies).
- `OD-011`, `OD-012`, `OD-014`–`016` (P1 bulk ops, planning policy, extended P1 tools/goals/habits/memory) remain deferred per `OD-001`.
- `OD-013` (Priority Agent write scoping) belongs to `WP-1D`; `TaskService.update` already exposes `priority`.
- `OD-017` (API cursor/PATCH/concurrency/`/ready`) belongs to `WP-1E` API freeze; `WP-1C` preserves `expectedVersion` and opaque `cursor` hooks cleanly.
- `OD-018` (`messages.parts` JSONB versioning) is supported via `partsSchemaVersion` (`1` default).

### 20.2 Proposed Technical Refinements for Product Owner Approval
1. **`OD-WP1C-01` (Proposed):** Approve adding an optional `excludeCompleted?: boolean` filter flag to `TaskListQuery` (`src/repositories/task-repository.ts` and `InMemoryTaskRepository.list`) so `TaskService.getPending` preserves accurate `totalCount`, cursor pagination, and `PredicateWatch` coverage.
2. **`OD-WP1C-02` (Proposed):** Approve idempotent behavior for `TaskService.complete` (returning an already-`COMPLETED` non-trashed task cleanly without mutating `completedAt`/`version`) and `TaskService.reopen` (returning an already-active non-`COMPLETED` non-trashed task cleanly), while rejecting trashed tasks with `ConflictError`.

---

## 21. Acceptance Criteria

1. All 7 new source files (`src/validation/{task,conversation,confirmation}.ts`, `src/services/{service-context,task-service,conversation-service,confirmation-service}.ts`) and `OD-WP1C-01` repository extension compile cleanly under strict TypeScript.
2. `eslint .` passes with `0` errors/warnings across all 12 architectural layers (`src/services/` has zero imports from `agent/**`, `app/api`, `components`, `next`, or DB packages).
3. `npm run format:check` passes across the updated explicit `package.json` allowlist.
4. `npm test` passes 100% of `WP-1A` (`23`), `WP-1B` (`62`), and all new `WP-1C` unit + integration tests (`0` skipped, `0` network/LLM calls).
5. `npm run test:coverage` meets `>= 90%` statements/lines across `src/services/` and `src/validation/` (with `100%` on critical confirmation, ownership, and rollback paths) while preserving `WP-1B` coverage.
6. `WP_1C_IMPLEMENTATION_COMPLETION_REPORT.md` is submitted for PO acceptance before `WP-1D` planning/implementation.

---

## 22. Explicit Implementation-Readiness Verdict

### **Verdict: READY FOR PRODUCT OWNER REVIEW — IMPLEMENTATION NOT AUTHORIZED**

All `WP-1C` shared service contracts (`TaskService`, `ConversationService` implementing `ConversationHistoryPort`, `ConfirmationService`), boundary validation schemas, `UnitOfWork` transaction & `C-2`/`C-7` confirmation-atomicity coordination, failure-injection test plan, and two minimal clarifying proposals (`OD-WP1C-01`, `OD-WP1C-02`) are specified cleanly against the verified `e40d360` baseline.

**STOPPING HERE:** Zero `WP-1C` source files, test files, package edits, `.env` accesses, or Git commits have been made. Awaiting explicit Product Owner approval of `generated/WP_1C_IMPLEMENTATION_PLAN.md` (and `OD-WP1C-01` / `OD-WP1C-02`) plus authorization to begin `WP-1C` implementation.
