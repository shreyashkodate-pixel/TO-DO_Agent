# WP-1E IMPLEMENTATION PLAN
## TO-DO — Next.js App Router API Routes, HTTP Adapters & Phase 1 Verification Suite

**Project:** TO-DO *(temporary project name; official application name pending decision)*  
**Work Package:** Phase 1 — `WP-1E`  
**Mode:** **PLANNING COMPLETE (`OD-017` PO-RECONCILED) — IMPLEMENTATION NOT AUTHORIZED YET**  
**Baseline Commit:** `601be7fc0e254fff355768e134c52dd590e5d98a` (`main...origin/main`)  
**Date:** `2026-12-16`  
**Authoritative Baseline Sources:** `README.md`, `docs/API_SPECIFICATION.md`, `docs/PRD.md`, `docs/SRS.md`, `docs/MULTI_AGENT_ARCHITECTURE.md`, `docs/AGENT_TOOL_CATALOGUE.md`, `docs/TESTING_STRATEGY.md`, `docs/IMPLEMENTATION_ROADMAP.md`, `generated/OPEN_DECISIONS_REGISTER.md` (with `OD-017-01`–`05` approved), `generated/REQUIREMENTS_TRACEABILITY_MATRIX.md`, `eslint.config.mjs`, and accepted `WP-1A`–`WP-1D` implementations

---

## 1. Executive Summary

`WP-1E` is the final work package of **Phase 1 (Backend Development)** for **TO-DO**. It exposes the existing, verified Phase 1 application core—`TaskService`, `ConversationService`, `ConfirmationService`, `ExecutionTraceService`, `FailClosedIdentityResolver`, and `MainOrchestrator` streaming—through thin, strict, fail-closed **Next.js App Router API routes** under `src/app/api/**`, and adds the complete **Phase 1 HTTP API, integration, security, streaming, and regression verification suite**.

Architectural inspection of the repository confirms:
1. All underlying domain, validation, service, repository, identity, orchestration, tool, permission, and 3-layer Vercel AI SDK streaming contracts from `WP-1A`–`WP-1D` are already implemented, tested (`31/31` test files, `135/135` tests passing), and committed cleanly at `601be7f`.
2. **ESLint architectural boundary rule discovery (`eslint.config.mjs`):** `src/app/api/**` (`app-api` element) may import `services`, `agent-orchestrator`, `validation`, `domain`, `infrastructure`, and `lib`, while it is **explicitly forbidden** from importing `repositories`, `agent-tools`, `agent-agents`, or `agent-models`. Meanwhile, `services` may import `repositories`, and `agent-orchestrator` may import `agent-tools`, `agent-agents`, and `agent-models`. Therefore, `WP-1E` must add a thin in-memory composition helper inside `src/services/` plus an orchestrator wiring helper inside `src/agent/orchestrator/` (using the `P0TaskToolsDependencies` type already exported from `src/agent/tools/p0-task-tools.ts`), allowing `src/app/api/**` to assemble the full runtime container without violating or weakening `eslint.config.mjs`.
3. **`OD-017` Reconciled & Frozen (`OD-017-01` through `OD-017-05` Approved `2026-12-16`):** The Product Owner approved Option A across all five Phase 1 API contract questions: separate `/api/health` and `/api/ready` (`OD-017-01`), automatic owner-scoped conversation creation on `POST /api/chat` when `conversationId` is omitted or `null` (`OD-017-02`), canonical body `expectedVersion?: number` with `If-Match` and persistent `Idempotency-Key` storage deferred (`OD-017-03`), sparse `PATCH` semantics (`OD-017-04`), and `POST /api/tasks/[taskId]/purge` (`202 Accepted` creating `TASK_PURGE` confirmation) + `GET /api/confirmations/[confirmationId]` (`OD-017-05`). `OD-010` (provider selection), `OD-011`–`OD-016`, and `OD-018`–`OD-031` remain `OPEN`.

This plan specifies the frozen Phase 1 HTTP routes, Zod contracts, security boundaries, 3-layer streaming adapter, test suites, traceability, and acceptance criteria, and stops cleanly for Product Owner implementation authorization before any code changes begin.

---

## 2. Verified Repository Baseline

Verified directly against the live workspace and Git refs:

- **Project Identity:** Confirmed as **TO-DO** via [README.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/README.md), [API_SPECIFICATION.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/API_SPECIFICATION.md), [IMPLEMENTATION_ROADMAP.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/IMPLEMENTATION_ROADMAP.md), and [OPEN_DECISIONS_REGISTER.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/OPEN_DECISIONS_REGISTER.md).
- **Git Branch & Sync State:**
  - Branch: `main` tracking `[origin/main]`
  - Local `HEAD`, `refs/remotes/origin/main`, and live `git ls-remote origin refs/heads/main`: `601be7fc0e254fff355768e134c52dd590e5d98a` (`0` ahead, `0` behind; working tree clean).
- **Verified Commit Chain on `main`:**
  - `dafeec9` — Phase 0 baseline documentation, ADRs, RTM, Open Decisions Register (`26` files).
  - `0cafe2a` — `WP-1A` Backend Foundation & Tooling (`33` files; `6` test files / `23` tests).
  - `e40d360` — `WP-1B` Domain Models, Identity Resolver, Repositories & Ports (`45` files; `10` new test files / `62` new tests).
  - `937d3fe` — `WP-1C` Shared Application Services & Critical Coverage Remediation (`23` files; `7` new test files / `31` new tests; `116` cumulative).
  - `601be7f` — `WP-1D` Model Factory, Orchestrator, 8 Agents, 10 P0 Tools & 3-Layer Streaming (`38` files; `8` new test files / `19` tests including `24` offline evals; `31` files / `135` tests total).
- **Installed Stack (`package.json`, pinned exact versions):**
  - Runtime: `next@16.5.1`, `react@19.3.1`, `react-dom@19.3.1`, `ai@7.1.5`, `zod@4.6.7`, Node `24.19.0`, npm `11.17.0`.
  - Tooling: `typescript@6.0.3`, `vitest@5.1.2`, `@vitest/coverage-v8@5.1.2`, `eslint@9.39.5`, `eslint-config-next@16.5.1`, `eslint-plugin-boundaries@7.4.5`, `prettier@3.10.3`.
- **Current `src/app/` State:** Contains only placeholder `src/app/api/.gitkeep`. Zero routes, pages, database packages, or UI components exist.
- **Security State:** Zero `.env` / `.env.local` files inspected or modified; `.env.example` exists only as template reference.

---

## 3. Existing Architecture Assessment

Inspection of the current codebase establishes exact seams and constraints for `WP-1E`:

1. **HTTP Envelope & Error Mapping Helpers Already Exist (`WP-1A`):**
   - `src/infrastructure/errors.ts`: Defines `ERROR_CODES` (`VALIDATION_ERROR` 400, `UNAUTHORIZED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `CONFLICT` 409, `CONFIRMATION_REQUIRED` 409, `RATE_LIMITED` 429, `TOOL_FAILED` 502, `MODEL_UNAVAILABLE` 503, `INTERNAL` 500), `AppError` subclasses (`ValidationError`, `UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`, `RateLimitedError`, `ModelUnavailableError`, `ToolExecutionError`), `normalizeError`, and `toSafeErrorPayload` (redacting secret keys and omitting internal stack traces).
   - `src/infrastructure/response.ts`: Framework-independent `buildSuccessEnvelope` (`{ statusCode, body: { data, meta } }`) and `buildErrorEnvelope` (`{ statusCode, body: { error } }`) with `requestId` auto-populated from `AsyncLocalStorage` (`src/infrastructure/request-context.ts`). Explicitly notes: *"HTTP adapter conversion (e.g., NextResponse) belongs strictly in `src/app/api/`."*
   - `src/infrastructure/request-context.ts`: `REQUEST_ID_HEADER = "x-request-id"`, `resolveCorrelationId`, `runWithRequestContext`, and `getRequestId`.
2. **Fail-Closed Server Identity & Config (`WP-1A` / `WP-1B`):**
   - `src/infrastructure/env.ts`: `getEnv()` / `parseEnv()` validates `NODE_ENV`, `APP_ENV`, `VERCEL_ENV`, `AI_MODE="mock"`, `IDENTITY_MODE`, `ENABLE_SYNTHETIC_IDENTITY`, `LOG_LEVEL`, and `OD-008` limits (`AGENT_MAX_STEPS=8`, `CONVERSATION_MAX_MESSAGES=30`, `CONFIRMATION_EXPIRY_MINUTES=10`). Note: `getEnv()` throws `EnvValidationError` if `NODE_ENV` is missing or config is ambiguous; this directly supports `/api/ready` readiness validation.
   - `src/infrastructure/identity-resolver.ts`: `FailClosedIdentityResolver` enforces `OD-006`: rejects outside `development`/`test` or when synthetic mode is disabled (`401 UnauthorizedError`), accepts `serverInjectedOwnerId` or explicit opt-in `allowDevHeaderOverride` (`x-dev-synthetic-owner-id`) only in `development`, restricts `testOverrideOwnerId` to `effectiveEnv === "test"`, and strictly forbids trusting client body/query/path `userId` or `ownerId`.
3. **Application Services (`WP-1C`):**
   - `TaskService`: `create`, `getById`, `list`, `getPending`, `update(ctx, id, patch, { expectedVersion })`, `complete(ctx, id, options)`, `reopen(ctx, id, options)`, `softDelete(ctx, id)`, `restore(ctx, id)`, `purge(ctx, id, { confirmedActionId })`. Returns `TaskView` (`toTaskView` with derived `isOverdue`) and `TaskViewPage` (`{ items, nextCursor, totalCount }`).
   - `ConversationService`: `createConversation`, `getById(ctx, id, { messageLimit })`, `listConversations`, `appendMessage`, `listMessages`, plus `ConversationHistoryPort`.
   - `ConfirmationService`: `createPendingAction`, `getById`, `confirm`, `cancel`, `expire`. Persists `EXPIRED` on overdue confirmation/cancellation before throwing `ConflictError`, binds `expectedVersion` on creation, and rolls back `CONFIRMED -> PENDING` atomically on protected mutation failure.
   - `ExecutionTraceService`: Implements `ExecutionTracePort` over `AgentRunRepository` + `UnitOfWork`.
4. **Orchestrator & Streaming (`WP-1D`):**
   - `MainOrchestrator.stream({ trustedContext, request, abortSignal, grantedPermissions })` validates `orchestratorRequestSchema`, loads bounded conversation history via `ConversationHistoryPort` **inside `createUIMessageStream`**, starts/finishes `AgentRun`, streams 3 layers (`text`/`tool-*`, `data-agent-activity`, `data-tool-lifecycle`), persists turn messages on completion/partial/cancel, and returns `{ stream: ReadableStream<AppUIMessageChunk>, outcome: Promise<OrchestrationOutcome> }`.
   - Installed `ai@7.1.5` exports `createUIMessageStreamResponse` and `UI_MESSAGE_STREAM_HEADERS`.
   - **Important Gap for HTTP `/api/chat`:**
     1. `MainOrchestrator.stream` expects a non-null `conversationId` per `orchestratorRequestSchema`, whereas per approved `OD-017-02`, HTTP `POST /api/chat` accepts omitted or `null` `conversationId` and automatically creates an owner-scoped conversation via `ConversationService.createConversation` before calling `MainOrchestrator.stream`.
     2. Inside `MainOrchestrator.stream`, `loadBoundedHistory` rejects unknown/foreign `conversationId` *after* stream construction begins. For clean REST/SSE failure semantics, `/api/chat` must pre-verify explicit non-null `conversationId` via `ConversationService.getById` *before* calling `createUIMessageStreamResponse`, returning HTTP `404 NOT_FOUND` JSON synchronously on missing/foreign conversations.
     3. Callers of `stream()` must attach a `.catch(...)` handler to `outcome` so pre-start or abort rejections never surface as unhandled promise rejections in Node.js.
5. **Next.js 16 Dynamic Route Params & Composition Boundaries:**
   - `next@16.5.1` passes route segment params as `context: { params: Promise<{ ... }> }`, which route handlers must `await`.
   - `eslint.config.mjs` enforces strict 12-layer isolation: `src/app/api/**` cannot import `src/repositories/**` or `src/agent/{models,tools,agents}/**`, while `src/services/**` can import `src/repositories/**` and `src/agent/orchestrator/**` can import `src/agent/{models,tools,agents}/**`. Composition helpers in `src/services/` and `src/agent/orchestrator/` will keep all route files 100% boundary-compliant without touching `eslint.config.mjs`.

---

## 4. WP-1E Objectives and Scope

### In Scope
1. P0 Next.js App Router API routes under `src/app/api/**`:
   - Health & Readiness checks (`/api/health`, `/api/ready`).
   - P0 Task CRUD, status transitions, Trash/restore/purge lifecycle, and pending tasks (`/api/tasks*`).
   - P0 Conversation creation, listing, and bounded history retrieval (`/api/conversations*`).
   - Agent chat streaming endpoint wrapping `MainOrchestrator.stream` (`/api/chat`).
   - Single-use Confirmation inspection, execution, cancellation (`/api/confirmations*`).
2. Thin framework-bound HTTP adapter utilities in `src/app/api/_lib/**` (`NextResponse` JSON wrapping, safe JSON body & query parsing, `requestId` & timezone resolution, `FailClosedIdentityResolver` request adaptation, SSE response wrapping, centralized error boundary).
3. Runtime dependency assembly helpers strictly respecting existing ESLint layer boundaries:
   - `src/services/in-memory-runtime.ts` (wires `InMemoryUnitOfWork`, 5 in-memory repositories, and the 4 application services).
   - `src/agent/orchestrator/default-orchestrator.ts` (wires `ModelFactory`, `ToolRegistry`, `PermissionManager`, `ToolExecutionEngine`, 10 P0 tools via `P0TaskToolsDependencies`, `AgentRegistry`, `SpecialistRunner`, and `MainOrchestrator`).
4. HTTP Zod boundary schemas in `src/validation/api.ts` (reusing WP-1C/WP-1D domain & validation schemas without modifying accepted semantics).
5. Comprehensive HTTP contract, security isolation, confirmation atomicity, SSE streaming, cancellation, Next.js route-type/boundary, and Phase 1 full regression tests.
6. Reconciliation of `TR-WP1A-01` (`next typegen` verification on real API routes) and Phase 1 readiness documentation (`REQUIREMENTS_TRACEABILITY_MATRIX.md`, `progress.md`, `OPEN_DECISIONS_REGISTER.md` once PO answers `OD-017`).

### Explicitly Excluded (Out of Scope)
- **Phase 2:** Drizzle ORM, `drizzle-kit`, Supabase SDK/clients, PostgreSQL schemas, migrations, RLS, or DB repository adapters.
- **Phase 3:** Frontend pages, React UI components (`src/components/**`), client hooks, animations, CSS/tokens, or audio/haptics. (Verify whether `next typegen` requires any placeholder or runs standalone on API routes cleanly; do not build UI.)
- **Phase 4 / Phase 5:** Authentication providers, login/registration/session middleware, CSRF cookie infrastructure, distributed rate-limiting stores, Redis/BullMQ/Celery workers, external SAST CI.
- **Live LLM SDKs (`OD-010` OPEN):** Zero OpenAI, Anthropic, or Gemini live provider SDKs; `AI_MODE=mock` remains strictly enforced.
- **Deferred P1 Capabilities (`OD-001`):** No endpoints for Projects (`/api/projects`), Categories (`/api/categories`), Tags (`/api/tags`), Subtasks/Checklists CRUD (`/api/tasks/:id/subtasks`, `/checklist`), Reminders (`/api/reminders`), Schedule (`/api/schedule`), Goals/Habits (`/api/goals`, `/api/habits`), Analytics (`/api/analytics`), Dedicated Search (`/api/search`), Conversation rename/delete (`PATCH/DELETE /api/conversations/:id`), or Bulk operations.

---

## 5. API Endpoint Inventory

Base path: `/api` (per `API_SPECIFICATION.md` §1 & §7; `/api/v1` deferred under `OD-031`).

| Method & Path | Purpose | Service / Orchestrator Delegate | Success Status |
|---|---|---|---:|
| `GET /api/health` | Process liveness check returning app up status, safe runtime flags (`aiMode: "mock"`), and timestamp (`OD-017-01`) | Liveness metadata only (zero secrets, zero repo/DB claims) | `200` |
| `GET /api/ready` | Phase 1 runtime readiness check verifying required application config (`getEnv()`), in-memory runtime initialization, and deterministic mock AI model availability (`OD-017-01`) — must **not** claim PostgreSQL or external prod readiness | Env, in-memory runtime & `ModelFactory` check (`503` if misconfigured/unhealthy) | `200` / `503` |
| `GET /api/tasks` | List owner-scoped tasks with filters (`view`, `status`, `excludeCompleted`, `priority`, `search`, `dueBefore`, `dueAfter`, `parentTaskId`), sort allowlist, and cursor pagination | `TaskService.list` | `200` |
| `POST /api/tasks` | Create owner-scoped task (`MEDIUM` default priority, optional natural-language `dueAtExpression` in caller timezone) | `TaskService.create` | `201` |
| `GET /api/tasks/pending` | List incomplete, non-trashed owner tasks (`excludeCompleted: true`) with filtering, sorting, and cursor pagination | `TaskService.getPending` | `200` |
| `GET /api/tasks/[taskId]` | Fetch single owner-scoped task (`?includeDeleted=true` optional for Trash lookup) | `TaskService.getById` | `200` |
| `PATCH /api/tasks/[taskId]` | Sparse partial update on non-trashed task with optional JSON body `expectedVersion?: number` (`OD-017-03`, `OD-017-04`) | `TaskService.update` | `200` |
| `DELETE /api/tasks/[taskId]` | Traditional-mode soft-delete to Trash (`deletedAt` set, `OD-003`) | `TaskService.softDelete` | `200` |
| `POST /api/tasks/[taskId]/complete` | Idempotently mark non-trashed task `COMPLETED` (`OD-WP1C-02`; optional JSON body `expectedVersion?: number`, `OD-017-03`) | `TaskService.complete` | `200` |
| `POST /api/tasks/[taskId]/reopen` | Idempotently reopen non-trashed `COMPLETED` task to `TODO` (`OD-WP1C-02`; optional JSON body `expectedVersion?: number`, `OD-017-03`) | `TaskService.reopen` | `200` |
| `POST /api/tasks/[taskId]/restore` | Restore soft-deleted task from Trash | `TaskService.restore` | `200` |
| `POST /api/tasks/[taskId]/purge` | Initiate permanent purge of a **Trash** task (`deletedAt !== null`): creates single-use `TASK_PURGE` confirmation returning `202 Accepted`; never purges directly (`OD-003`, `OD-017-05`) | `ConfirmationService.createPendingAction` (`actionType: "TASK_PURGE"`) | `202` |
| `GET /api/conversations` | List owner-scoped conversations sorted descending by `updatedAt` with cursor pagination | `ConversationService.listConversations` | `200` |
| `POST /api/conversations` | Create a new owner-scoped conversation | `ConversationService.createConversation` | `201` |
| `GET /api/conversations/[conversationId]` | Retrieve owner-scoped conversation + bounded message history (`?limit=` capped by `maxHistoryMessages=30`) | `ConversationService.getById` | `200` |
| `POST /api/chat` | Validate message, resolve/auto-create owner-scoped conversation on `null`/omitted (`OD-017-02`), return `X-Conversation-Id` + `messageMetadata.conversationId`, and stream 3-layer UI message response from `MainOrchestrator.stream` | `ConversationService` (`getById`/`createConversation`) + `MainOrchestrator.stream` | `200` (`text/event-stream`) |
| `GET /api/confirmations/[confirmationId]` | Retrieve owner-scoped confirmation details & status without consuming it (`404` for missing or foreign owners; `OD-017-05`) | `ConfirmationService.getById` | `200` |
| `POST /api/confirmations/[confirmationId]/confirm` | Atomically verify owner, expiry (`C-2`), preconditions & `expectedVersion` binding, and execute `TASK_DELETE` or `TASK_PURGE` (`C-7`) | `ConfirmationService.confirm` | `200` |
| `POST /api/confirmations/[confirmationId]/cancel` | Owner-scoped cancellation of `PENDING` confirmation (`C-2` persists `EXPIRED` before `409` if overdue) | `ConfirmationService.cancel` | `200` |

*Notes:*
- `GET /api/tasks/pending` is a static path segment matching before dynamic `[taskId]` in Next.js App Router.
- Traditional `DELETE /api/tasks/[taskId]` performs reversible `softDelete` (`OD-003`); permanent deletion (`TASK_PURGE`) is never executable directly without an explicit `PendingAction` confirmed via `POST /api/confirmations/[confirmationId]/confirm`.
- Health endpoints (`/api/health`, `/api/ready`) intentionally bypass user identity resolution (`IdentityResolver`) so unauthenticated platform probes can check liveness/readiness without synthetic identity headers, while disclosing zero secrets or owner data.

---

## 6. Request & Response Contracts

### 6.1 Standard JSON Envelopes (Preserving `WP-1A` `src/infrastructure/response.ts`)
- **Success:** `{ "data": <payload>, "meta": { "timestamp": "<iso>", "requestId": "<correlation-id>", ...paginationOrActionMeta } }`
- **Error:** `{ "error": { "code": "<ErrorCode>", "message": "<safe-message>", "details"?: <sanitized-details> } }`

### 6.2 Zod HTTP Boundary Contracts (`src/validation/api.ts`)
All HTTP request schemas use `z.strictObject` / strict parsing helpers and forbid `userId` and `ownerId`:
- **Path Parameters:**
  - `taskIdParamSchema`: `z.strictObject({ taskId: boundedEntityIdSchema })`
  - `conversationIdParamSchema`: `z.strictObject({ conversationId: boundedEntityIdSchema })`
  - `confirmationIdParamSchema`: `z.strictObject({ confirmationId: boundedEntityIdSchema })`
- **Query String Coercion:** Next.js `URLSearchParams` supplies strings only, whereas `taskListQuerySchema`, `getPendingTasksQuerySchema`, and `conversationListQuerySchema` expect typed `boolean` (`excludeCompleted`, `includeDeleted`) and `integer` (`limit`). `src/validation/api.ts` will define explicit, fail-closed query coercion helpers (`"true"`/`"false"` strict boolean parsing, base-10 integer parsing rejecting `"12px"` or floats, explicit `parentTaskId: "null"` or omitted/UUID handling — rejecting unknown query keys and rejecting `userId`/`ownerId` query params with `400 VALIDATION_ERROR`).
- **Task Bodies:**
  - `POST /api/tasks`: reuses `createTaskInputSchema` directly.
  - `PATCH /api/tasks/[taskId]`: Sparse partial update (`OD-017-04`) plus canonical optional `expectedVersion?: number` (`OD-017-03`). Validates updated domain fields cleanly via `updateTaskInputSchema` (forcing empty `{}` patches or setting `null` on non-nullable fields `title`/`status`/`priority` to fail `400 VALIDATION_ERROR`) and forwards `{ expectedVersion }` strictly via `TaskService.update(..., options)` (`If-Match` header deferred).
  - `POST /api/tasks/[taskId]/complete` & `POST /api/tasks/[taskId]/reopen`: optional JSON body matching `expectedVersionOptionSchema` (`{ expectedVersion?: number }` or empty request body -> `undefined`).
  - `POST /api/tasks/[taskId]/restore`: expects empty body (or strict `{}`) with zero `userId`/`ownerId` keys.
  - `POST /api/tasks/[taskId]/purge`: optional `reason` (`nonEmptyTrimmedString(200)`) and optional `conversationId`, forwarding `actionType: "TASK_PURGE"` to `ConfirmationService.createPendingAction` and returning `202 Accepted`.
- **Conversation & Chat Bodies:**
  - `POST /api/conversations`: reuses `createConversationInputSchema`.
  - `GET /api/conversations/[conversationId]`: query `{ limit?: integer(1..30) }`.
  - `POST /api/chat`: strict body `{ conversationId: boundedEntityIdSchema.nullable().optional(), message: nonEmptyTrimmedString(4000), clientRequestId?: nonEmptyTrimmedString(128).nullable() }` (`OD-017-02`: omitted or `null` auto-creates an owner-scoped conversation, sets `X-Conversation-Id`, and emits `conversationId` in stream response metadata).
- **Confirmation Bodies:**
  - `POST /api/confirmations/[confirmationId]/confirm` and `/cancel`: reject non-empty or invalid body payloads containing forged identity/override fields (`userId`, `ownerId`, `force`).

### 6.3 Malformed JSON & Content-Type Handling
- Endpoints expecting JSON bodies must catch `SyntaxError` / empty malformed bodies inside a shared parser helper and return `400 VALIDATION_ERROR` (never unhandled `500`), while optional-body endpoints (`complete`, `reopen`, `restore`, `purge`, `confirm`, `cancel`) safely treat `content-length: 0` / empty body as `{}` and reject malformed JSON payloads when a body is sent.
- Enforce bounded JSON body size guard in the HTTP parser (e.g., `MAX_HTTP_BODY_BYTES = 64 * 1024` / `64 KiB` configurable default; reject oversized payloads cleanly with `400 VALIDATION_ERROR` before downstream service/orchestrator work).

---

## 7. HTTP Adapter Architecture

Route files under `src/app/api/**/route.ts` remain ~10–25 lines of thin orchestration-free wiring backed by cohesive helpers in `src/app/api/_lib/`:

```text
HTTP Request (NextRequest / Request)
  │
  ▼
withApiHandler (src/app/api/_lib/route-handler.ts)
  ├─ 1. Extract/generate correlation ID (`x-request-id`) via `runWithRequestContext`
  ├─ 2. Resolve caller timezone (`x-timezone` validated via `assertValidIanaTimezone`, default `"UTC"`)
  ├─ 3. Resolve trusted owner identity (`FailClosedIdentityResolver.resolve`, omitted on /health & /ready)
  ├─ 4. Build `ServiceContext` / `TrustedRequestContext`
  ├─ 5. Validate path params, strict query params, and bounded JSON body via `src/validation/api.ts`
  ├─ 6. Invoke shared WP-1C Service OR preflighted `MainOrchestrator.stream`
  └─ 7. Convert `{ statusCode, body }` (`buildSuccessEnvelope`) -> `NextResponse.json(..., { status, headers: { "x-request-id": ... } })`
        or catch any thrown error -> `buildErrorEnvelope(err)` -> `NextResponse.json(..., { status, headers: { "x-request-id": ... } })`
```

### Runtime Composition Without Breaking ESLint Boundaries
Because `eslint.config.mjs` forbids `src/app/api/**` from importing `repositories` or `agent-{models,tools,agents}`:
1. **`src/services/in-memory-runtime.ts`** (`services` layer -> allowed to import `repositories`): exports `InMemoryServicesRuntime` and `createInMemoryServicesRuntime(env, clock)` constructing `InMemoryUnitOfWork`, the 5 in-memory repositories, `TaskService`, `ConversationService`, `ConfirmationService`, and `ExecutionTraceService`.
2. **`src/agent/orchestrator/default-orchestrator.ts`** (`agent-orchestrator` layer -> allowed to import `agent-tools`, `agent-agents`, `agent-models`, `domain`, `infrastructure`): exports `createDefaultOrchestratorRuntime(deps)` taking `P0TaskToolsDependencies` (re-exported from `src/agent/tools/p0-task-tools.ts`), `ConversationHistoryPort`, `ExecutionTracePort`, `AppEnv`, `OrchestratorClock`, and optional `ModelFactory`/mock overrides.
3. **`src/app/api/_lib/runtime.ts`** (`app-api` layer -> allowed to import `services`, `agent-orchestrator`, `infrastructure`): maintains the singleton dev/runtime container (and exposes `setTestApiRuntime(customRuntime)` / explicit per-handler runtime factory `createApiRuntime(overrides)` so tests can swap isolated in-memory containers and custom `FailClosedIdentityResolver` / `DeterministicMockLanguageModel` instances cleanly without global state leakage).

---

## 8. Identity and Security Design

1. **Fail-Closed Identity Resolution (`OD-006`):**
   - `buildRequestIdentityResolver(env)` in `src/app/api/_lib/runtime.ts` wraps `FailClosedIdentityResolver`.
   - In production, staging, and preview environments (`syntheticIdentityEnabled === false`), `IDENTITY_MODE=disabled` and every protected endpoint fails closed with HTTP `401 UNAUTHORIZED` (`Authentication is required...`).
   - In development/test, test harnesses inject isolated test resolvers via `createTestIdentityResolver`, or in explicit local development (`NODE_ENV=development` + `IDENTITY_MODE=synthetic` + `ENABLE_SYNTHETIC_IDENTITY=true`) with server-configured identity or explicit dev opt-in header `x-dev-synthetic-owner-id`.
   - **Never trust `x-user-id`, `x-owner-id`, or body/query `userId`/`ownerId`:** Any presence of `userId` or `ownerId` in JSON bodies or query strings is **explicitly rejected with `400 VALIDATION_ERROR`** via `.strictObject()` Zod schemas.
2. **Two-Owner Non-Disclosure (`FR-TASK-010`, `FR-CONV-006`, `NFR-SEC-001`):**
   - Foreign-owned tasks (`GET`/`PATCH`/`DELETE`/`complete`/`reopen`/`restore`/`purge`), foreign-owned conversations (`GET /api/conversations/:id`, `POST /api/chat`), and foreign-owned confirmations (`GET`/`confirm`/`cancel`) all return identical **`404 NOT_FOUND`** (`{ error: { code: "NOT_FOUND", ... } }`) matching missing-resource responses.
3. **Destructive Confirmation Protection (`OD-003`, `FR-AGENT-010`, `NFR-SEC-004`):**
   - `DELETE /api/tasks/[taskId]` only soft-deletes to Trash (`deletedAt !== null`, reversible via `POST /api/tasks/[taskId]/restore`).
   - `POST /api/tasks/[taskId]/purge` NEVER deletes records directly; it creates a single-use, 10-minute expiring `TASK_PURGE` `PendingAction` bound to the task's current `version` and requiring `deletedAt !== null`.
   - Permanent deletion occurs **only** inside `POST /api/confirmations/[confirmationId]/confirm` via `ConfirmationService.confirm` atomic `UnitOfWork` transaction.
   - All `/api/confirmations/*` endpoints validate owner scope and ignore any forged flags; `Agent` tool execution remains locked out of `confirm`, `cancel`, and `purge`.
4. **Timezone Context Integrity (`NFR-TIME-001`):**
   - HTTP adapter resolves `x-timezone` header (default `"UTC"`) and validates via `assertValidIanaTimezone` *before* constructing `TrustedRequestContext`/`ServiceContext`. Invalid IANA timezones (e.g., `"Mars/Olympus"` or control characters) fail immediately with `400 VALIDATION_ERROR`.
5. **Secret & Log Hygiene (`NFR-SEC-002`):**
   - `.env*` files are never read dynamically or printed. `/api/health` and `/api/ready` emit only boolean/enum health indicators (`status`, `aiMode`, `identityMode`, `effectiveEnv` safe labels), never connection strings, raw process env dumps, tokens, or stack traces. `next.config.ts` already sets `poweredByHeader: false`.

---

## 9. Streaming Architecture

`POST /api/chat` adapts the WP-1D `MainOrchestrator.stream` output cleanly into Next.js App Router SSE using `ai@7.1.5`:

1. **Pre-Stream Validation & Preflight Ownership Check:**
   - Parse and validate `TrustedRequestContext` (`IdentityResolver`, `timezone`, `requestId`) and `POST /api/chat` body **before** opening SSE response.
   - If `conversationId` is provided: verify caller ownership via `ConversationService.getById(serviceContext, conversationId, { messageLimit: 1 })`. Missing/foreign conversation immediately returns HTTP `404 NOT_FOUND` JSON instead of opening an SSE stream.
   - If `conversationId` is `null` or omitted (`OD-017-02`): create a new owner-scoped conversation via `ConversationService.createConversation(serviceContext, {})` first using the server-resolved identity, then bind its ID to `X-Conversation-Id` and stream `messageMetadata`.
2. **Stream Adaptation (`createUIMessageStreamResponse`):**
   - Invoke `orchestrator.stream({ trustedContext, request: { conversationId: resolvedConversationId, message, clientRequestId }, abortSignal: request.signal })`.
   - Attach `outcome.catch(() => {})` so stream aborts or internal failures never trigger unhandled Node promise rejections outside the SSE consumer.
   - Return `createUIMessageStreamResponse({ stream, status: 200, headers: { "x-request-id": requestId, "x-conversation-id": resolvedConversationId } })` (`MainOrchestrator` also embeds `{ runId, conversationId, requestId }` in `start`/`finish` `messageMetadata`).
   - Preserves all three WP-1D stream layers cleanly without modifying `MainOrchestrator` or duplicating text chunks:
     - **Layer 1:** Standard Vercel AI SDK `text-*` / `tool-*` / `start` / `finish` / `error` chunks.
     - **Layer 2:** `data-agent-activity` (`schemaVersion: 1`, monotonic `sequence`).
     - **Layer 3:** `data-tool-lifecycle` (`schemaVersion: 1`, monotonic `sequence`).
3. **Cancellation, Client Disconnect, Timeout & Persistence:**
   - Next.js `Request.signal` (`abortSignal`) flows directly into `MainOrchestrator.stream(...)`, which aborts active `DeterministicMockLanguageModel` / `streamText` calls, preserves partial streamed output, persists non-empty partial turns safely via `ConversationHistoryPort`, closes `AgentRun` as `CANCELLED` (client disconnect) or `FAILED` (timeout `runTimeoutMs`), and cleans up timers/listeners in `finally`.
   - Reconnecting with an identical `clientRequestId` on a completed or interrupted turn triggers WP-1B/1C conversation idempotent deduplication (`FR-STREAM-005`).

---

## 10. Error-Handling Strategy

Every API route runs inside `withApiHandler` and delegates all error conversion to `buildErrorEnvelope(err)` in [response.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/infrastructure/response.ts) and `normalizeError(err)` in [errors.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/infrastructure/errors.ts):

| Condition | Thrown / Caught Type | `error.code` | HTTP Status |
|---|---|---|---:|
| Invalid JSON body, invalid path/query/body Zod validation, invalid `x-timezone`, forged `userId`/`ownerId`, `DomainInvariantError` (when wrapped as validation) | `ValidationError` / `ZodError` | `VALIDATION_ERROR` | `400` |
| Missing/invalid identity in fail-closed / prod / non-synthetic env, invalid dev header format | `UnauthorizedError` | `UNAUTHORIZED` | `401` |
| Permission denial | `ForbiddenError` | `FORBIDDEN` | `403` |
| Missing OR foreign-owned task, conversation, or confirmation | `NotFoundError` | `NOT_FOUND` | `404` |
| Version conflict (`expectedVersion` mismatch), invalid lifecycle state (trashed task complete/reopen, non-trashed restore), expired/already-resolved confirmation (`C-2` persisted expiry) | `ConflictError` | `CONFLICT` | `409` |
| Rate limit exceeded | `RateLimitedError` | `RATE_LIMITED` | `429` |
| Upstream tool failure | `ToolExecutionError` | `TOOL_FAILED` | `502` |
| Model unavailable / `OD-010` mock gate / orchestration timeout | `ModelUnavailableError` | `MODEL_UNAVAILABLE` | `503` |
| Unrecognized / unexpected exception (or `/api/ready` env misconfiguration when caught as readiness probe) | Unknown `Error` -> `INTERNAL` (`500` on regular routes; `503` explicitly on `/api/ready` health/readiness fail) | `INTERNAL` (or `MODEL_UNAVAILABLE` / structured readiness fail on `/ready`) | `500` (`503` on `/ready`) |

*Security invariant:* Every `AppError` passes through `toSafeErrorPayload` so internal stack traces, error causes, and secret-like detail keys are stripped before serialization. All HTTP responses attach `"x-request-id"` for structured log correlation.

---

## 11. Pagination, PATCH & Concurrency Design (`OD-017` Approved Contracts)

1. **Cursor Pagination (Reusing WP-1B Base64url Cursors):**
   - Existing `InMemoryTaskRepository` and `InMemoryConversationRepository` already produce opaque base64url cursors encoding stable tie-breakers (`lastSortValue` + `lastId` for tasks; `lastUpdatedAt` + `lastId` for conversations), validate cursor sort compatibility (`ValidationError` `400` on sort mismatch or tampered base64), and return `{ items, nextCursor, totalCount }`.
   - HTTP responses return `{ data: items, meta: { timestamp, requestId, pagination: { nextCursor, totalCount, limit } } }`.
   - Page size `limit` defaults to `20` (repo default) and is hard-bounded `1..100` (`1..30` for conversation message history).
2. **`PATCH /api/tasks/[taskId]` Sparse Semantics (`OD-017-04` Approved):**
   - Only fields explicitly present in the JSON body are updated; omitted fields remain unchanged.
   - Explicit `null` clears nullable domain fields (`description`, `parentTaskId`, `projectId`, `dueAt`, `dueAtExpression`, `scheduledStartAt`, `scheduledEndAt`).
   - Non-nullable fields (`title`, `status`, `priority`) reject `null` per existing domain/Zod contracts (`400 VALIDATION_ERROR`).
   - Empty `{}` objects (including `{ expectedVersion: 1 }` with zero patch fields) fail validation with `400 VALIDATION_ERROR`.
3. **Optimistic Concurrency & Canonical `expectedVersion` (`OD-017-03` Approved):**
   - `PATCH /api/tasks/[taskId]`, `POST /api/tasks/[taskId]/complete`, and `POST /api/tasks/[taskId]/reopen` accept canonical `expectedVersion?: number` directly in the JSON request body.
   - `PATCH` extracts `expectedVersion` in the HTTP schema boundary before passing remaining fields to `TaskService.update(ctx, taskId, patch, { expectedVersion })` (preserving the single canonical service contract without passing `expectedVersion` inside `patch`).
   - Stale version mismatch returns `409 CONFLICT` without mutating state.
   - HTTP `If-Match` header support and persistent general HTTP `Idempotency-Key` storage are explicitly **deferred** until database support exists.
4. **Operation-Level Idempotency Preserved:**
   - `POST /api/tasks/[taskId]/complete` and `POST /api/tasks/[taskId]/reopen`: idempotent per approved `OD-WP1C-02` (`200` returning unchanged `TaskView` without bumping `version` when state already matches).
   - `POST /api/chat`: `clientRequestId` deduplicates persisted conversation messages on reconnect/retry (`ConversationRepository.appendMessage` & `FR-STREAM-005`).
   - `POST /api/confirmations/[confirmationId]/confirm` & `/cancel`: single-use (`409 CONFLICT` on replay after resolution or after committed expiration `C-2`; recoverable retry allowed only if mutation rolled back before commit `C-7`).

---

## 12. Testing and Verification Strategy

All tests execute strictly in-process against real Next.js Route Handler functions (`GET(req)`, `POST(req, { params: Promise.resolve(...) })`, etc.) with isolated in-memory runtime containers (`0` live network sockets, `0` live LLMs, `0` skipped tests).

### Proposed New Test Files (`6` Suites)
1. **`tests/unit/validation/api-schemas.test.ts`**
   - Query param coercion (`"true"`/`"false"`, integer bounds, invalid `"12abc"`, `"null"` parent filter), strict path IDs, malformed body & size caps, strict rejection of forged `userId`/`ownerId` in query/body across every route schema.
2. **`tests/api/health-and-identity.api.test.ts`**
   - `GET /api/health` (`200`, no secret leakage), `GET /api/ready` (`200` healthy / `503` on invalid env config), `x-request-id` correlation round-trip & invalid correlation replacement, fail-closed `401 UNAUTHORIZED` when synthetic identity disabled or production/staging/preview configured, rejection of `x-dev-synthetic-owner-id` outside dev opt-in, invalid `x-timezone` `400`, ignoring untrusted `x-user-id` / `x-owner-id`.
3. **`tests/api/tasks.api.test.ts`**
   - Full CRUD & lifecycle matrix: `POST /api/tasks` (`201`, default `MEDIUM`, timezone-aware `dueAtExpression`), `GET /api/tasks` (filters, `view=today|upcoming|completed|trash`, `excludeCompleted`, sort allowlist, tampered cursor `400`, multi-page cursor pagination), `GET /api/tasks/pending`, `GET /api/tasks/[taskId]` (`200`, `includeDeleted`), `PATCH /api/tasks/[taskId]` (partial update, `null` clearing, empty patch `400`, stale `expectedVersion` `409`), `complete`/`reopen` (`OD-WP1C-02` idempotency, trashed `409`, version conflict `409`), `DELETE` (`softDelete`), `restore` (trashed -> active `200`, non-trashed `409`), `POST /api/tasks/[taskId]/purge` (`TASK_PURGE` confirmation creation `202`, non-trashed `409`), and **two-owner isolation** (`Owner B` gets `404` on all single-task operations and empty/isolated results on list).
4. **`tests/api/conversations-and-confirmations.api.test.ts`**
   - `POST/GET /api/conversations`, `GET /api/conversations/[id]` (bounded limit cap `30`, cursor pagination, two-owner `404`), `GET /api/confirmations/[id]`, `POST /api/confirmations/[id]/confirm` (`TASK_DELETE` & `TASK_PURGE` full end-to-end flows, stale version rollback `409`, replay `409`, `C-2` persisted `EXPIRED` `409`), `POST /api/confirmations/[id]/cancel` (cancelled `200`, expired `C-2` `409`, cross-owner `404`).
5. **`tests/api/chat-streaming.api.test.ts`**
   - Real `POST /api/chat` HTTP `Response` streamed via `readUIMessageStream` + raw SSE parser: verifies `UI_MESSAGE_STREAM_HEADERS` (`text/event-stream`), 3-layer chunk ordering & monotonic sequences, pre-stream `400`/`401`/`404` JSON responses before SSE headers open, agent `deleteTask` -> confirmation card -> `POST /api/confirmations/[id]/confirm` cross-mode reflection in `GET /api/tasks` (`FR-TRAD-004`), `AbortSignal` mid-stream client disconnect preserving partial output, `clientRequestId` reconnect deduplication (`FR-STREAM-005`), and timeout/model-unavailable handling.
6. **`tests/api/import-boundaries-api.test.ts`** (or verification inside existing `import-boundaries.test.ts` — keep existing test file untouched per scope rules, adding new assertions if needed in a dedicated WP-1E test!)
   - Verifies all real files under `src/app/api/**` comply with `eslint.config.mjs` layer rules cleanly and zero prohibited DB/live-LLM/Phase 2–5 imports exist.

### Objective Quantitative Acceptance Thresholds
- `npm run check`: Exit `0` (`tsc --noEmit` 0 errors, `eslint .` 0 errors/warnings, `prettier --check` clean, `vitest run` 100% passing, 0 skipped).
- `npx next typegen`: Exit `0` validating all `src/app/api/**/route.ts` Next.js 16 route handler exports & signatures cleanly.
- `npm run test:coverage`: Zero regressions across WP-1A–WP-1D suites (`>= 90%` statements and lines across `src/app/api/**` and `src/validation/api.ts`; **100% critical branch coverage** on fail-closed auth/identity rejection, ownership `404` non-disclosure, confirmation/purge safety routing, invalid JSON / forged `userId`/`ownerId` rejection, and `/api/chat` preflight + abort/error cleanup).

---

## 13. Requirements Traceability

| Req ID | WP-1E Component / Endpoint | Planned Verification Suite |
|---|---|---|
| `FR-TASK-001`–`009`, `FR-SCHED-001`, `FR-SCHED-005`, `FR-VIEW-001`, `FR-VIEW-003` | `/api/tasks`, `/api/tasks/pending`, `/api/tasks/[taskId]`, `/complete`, `/reopen`, `/restore`, `/purge` | `tests/api/tasks.api.test.ts` |
| `FR-TASK-010`, `NFR-SEC-001`, `NFR-SEC-002`, `NFR-SEC-003` | `withApiHandler`, `FailClosedIdentityResolver` adapter, `src/validation/api.ts` | `tests/api/health-and-identity.api.test.ts`, `tests/unit/validation/api-schemas.test.ts` |
| `FR-TRAD-001`–`004` | Shared `TaskService` consumed identically by `/api/tasks*` and `/api/chat` agent tools | `tests/api/tasks.api.test.ts`, `tests/api/chat-streaming.api.test.ts` |
| `FR-AGENT-001`, `010`, `011`, `012`, `FR-STREAM-001`–`005`, `007` | `POST /api/chat`, `POST /api/confirmations/[id]/confirm`, `/cancel` | `tests/api/chat-streaming.api.test.ts`, `tests/api/conversations-and-confirmations.api.test.ts` |
| `FR-CONV-001`, `002`, `004`, `006`, `007` | `GET/POST /api/conversations`, `GET /api/conversations/[conversationId]`, `POST /api/chat` | `tests/api/conversations-and-confirmations.api.test.ts`, `tests/api/chat-streaming.api.test.ts` |
| `GAP-RTM-01`, `02`, `03`, `04` | `/api/health`, `/api/ready`, `/restore`, `/purge`, `/api/confirmations/*` | `tests/api/health-and-identity.api.test.ts`, `tests/api/tasks.api.test.ts`, `tests/api/conversations-and-confirmations.api.test.ts` |
| `NFR-REL-001`, `NFR-REL-002`, `NFR-OBS-001`, `NFR-TIME-001`, `NFR-MAINT-001`, `NFR-TEST-001` | `x-request-id`, `x-timezone`, `expectedVersion`, `clientRequestId`, UoW atomicity, offline mocks | All WP-1E API + WP-1A–WP-1D suites + `npm run check` + `npx next typegen` |

---

## 14. Open Decisions Analysis & Frozen `OD-017` Record

### Approved `OD-017` Sub-Decisions (`2026-12-16`)
| ID | Approved Contract Decision | Status |
|---|---|---|
| **OD-017-01** | Implement both `GET /api/health` (liveness) and `GET /api/ready` (Phase 1 env, in-memory runtime, and mock AI readiness only — no DB/prod claims) | **APPROVED** |
| **OD-017-02** | `POST /api/chat` auto-creates an owner-scoped conversation on omitted/`null` `conversationId`, returns `X-Conversation-Id` header + response metadata, using server-resolved identity only | **APPROVED** |
| **OD-017-03** | Accept canonical body `expectedVersion?: number` for `PATCH`, `/complete`, `/reopen` (`409` on mismatch); defer `If-Match` header and persistent `Idempotency-Key` DB storage | **APPROVED** |
| **OD-017-04** | Enforce sparse `PATCH` semantics (supplied fields updated, omitted unchanged, explicit `null` clears nullable fields, `{}` -> `400`) | **APPROVED** |
| **OD-017-05** | Add `POST /api/tasks/[taskId]/purge` (`202 Accepted` creating `TASK_PURGE` confirmation with Trash precondition) and `GET /api/confirmations/[confirmationId]` (owner-scoped) | **APPROVED** |

### Remaining Open Decisions Impact Assessment (Unchanged)
| ID | Decision Summary | Impact on WP-1E | Status |
|---|---|---|---|
| **OD-010** | LLM provider/model selection | Mock mode only (`AI_MODE=mock`); `/api/chat` uses mock factory | **OPEN** (remains OPEN; blocks live LLM & Phase 1 exit) |
| **OD-011**–**OD-016** | P1 bulk ops, auto-reschedule, Goal/Tag/Research/Habits/Memory | Zero WP-1E endpoints implemented for these domains | **OPEN** (remains OPEN) |
| **OD-018** | Tool & message schema versioning | v1 defaults preserved cleanly in API contracts | **OPEN** (remains OPEN) |
| **OD-019**–**OD-031** | Phase 2–5 DB, UI, eval targets, auth, API `/v1` versioning, deferred HTTP `If-Match` / `Idempotency-Key` | Phase 2–5 untouched; root `/api` path used (`OD-031` deferred) | **OPEN** (remains OPEN) |

---

## 15. File-by-File Implementation Plan

*(Planning only — zero files created below during this step)*

### Composition Seams & HTTP Validation (`3` new files)
1. `src/services/in-memory-runtime.ts` — In-memory services + repositories composition factory.
2. `src/agent/orchestrator/default-orchestrator.ts` — Default orchestrator assembly wiring `P0TaskToolsDependencies`, mock `ModelFactory`, `ToolExecutionEngine`, `AgentRegistry`, and `MainOrchestrator`.
3. `src/validation/api.ts` — Strict Zod schemas and safe query coercion helpers for HTTP path/query/body inputs.

### HTTP Adapters & Next.js App Router Endpoints (`18` new files, removing `src/app/api/.gitkeep`)
4. `src/app/api/_lib/runtime.ts` — Singleton/testable runtime container + `FailClosedIdentityResolver` builder.
5. `src/app/api/_lib/route-handler.ts` — Shared `withApiHandler`, correlation ID (`x-request-id`), `x-timezone` validation, bounded JSON parser, error envelope (`NextResponse`).
6. `src/app/api/health/route.ts` — `GET /api/health`.
7. `src/app/api/ready/route.ts` — `GET /api/ready` (`OD-017-01`).
8. `src/app/api/tasks/route.ts` — `GET`, `POST /api/tasks`.
9. `src/app/api/tasks/pending/route.ts` — `GET /api/tasks/pending`.
10. `src/app/api/tasks/[taskId]/route.ts` — `GET`, `PATCH`, `DELETE /api/tasks/[taskId]`.
11. `src/app/api/tasks/[taskId]/complete/route.ts` — `POST /api/tasks/[taskId]/complete`.
12. `src/app/api/tasks/[taskId]/reopen/route.ts` — `POST /api/tasks/[taskId]/reopen`.
13. `src/app/api/tasks/[taskId]/restore/route.ts` — `POST /api/tasks/[taskId]/restore`.
14. `src/app/api/tasks/[taskId]/purge/route.ts` — `POST /api/tasks/[taskId]/purge` (`OD-017-05`).
15. `src/app/api/conversations/route.ts` — `GET`, `POST /api/conversations`.
16. `src/app/api/conversations/[conversationId]/route.ts` — `GET /api/conversations/[conversationId]`.
17. `src/app/api/chat/route.ts` — `POST /api/chat` (preflight + `createUIMessageStreamResponse`).
18. `src/app/api/confirmations/[confirmationId]/route.ts` — `GET /api/confirmations/[confirmationId]`.
19. `src/app/api/confirmations/[confirmationId]/confirm/route.ts` — `POST /api/confirmations/[confirmationId]/confirm`.
20. `src/app/api/confirmations/[confirmationId]/cancel/route.ts` — `POST /api/confirmations/[confirmationId]/cancel`.

### Verification Suites & Hygiene (`6` new test files + config/docs updates upon authorization)
21. `tests/unit/validation/api-schemas.test.ts`
22. `tests/api/health-and-identity.api.test.ts`
23. `tests/api/tasks.api.test.ts`
24. `tests/api/conversations-and-confirmations.api.test.ts`
25. `tests/api/chat-streaming.api.test.ts`
26. `tests/api/import-boundaries-api.test.ts`
27. `package.json` (`format:check` allowlist update only; zero dependency changes), `generated/OPEN_DECISIONS_REGISTER.md` (`OD-017` decisions), `generated/REQUIREMENTS_TRACEABILITY_MATRIX.md`, `progress.md`, and `WP_1E_IMPLEMENTATION_COMPLETION_REPORT.md`.

---

## 16. Risks and Mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| **ESLint import-boundary violation during container wiring** | High (if wired naively inside `src/app/api/`) | Lint failure | Keep repo wiring inside `src/services/in-memory-runtime.ts` and tool/agent/model wiring inside `src/agent/orchestrator/default-orchestrator.ts` using `P0TaskToolsDependencies` type; `src/app/api/_lib/runtime.ts` imports only `services` and `agent/orchestrator`. |
| **Unhandled SSE stream errors masking `404` or leaking unhandled rejections** | Medium | High | Preflight `conversationId` ownership via `ConversationService.getById` *before* calling `createUIMessageStreamResponse`, and attach `outcome.catch(() => {})` on the stream wrapper. |
| **Stringified query params breaking existing boolean/int Zod schemas** | High | Medium | Implement explicit, strict query coercion in `src/validation/api.ts` so `URLSearchParams` strings normalize cleanly or return `400 VALIDATION_ERROR` before reaching `TaskService` / `ConversationService`. |
| **Next.js 16 `context.params` async typing / `next typegen` edge cases** | Medium | Low–Medium | Type every dynamic route context strictly as `{ params: Promise<...> }` matching `next@16.5.1` and validate with `npx next typegen` + `tsc --noEmit`. |
| **Test suite state leakage across HTTP tests** | Medium | Medium | Isolate runtime container instances per test (`createApiRuntime()` / reset helper) rather than sharing mutable module singletons across unrelated test files. |

---

## 17. Acceptance Criteria

`WP-1E` implementation may be submitted for final Phase 1 Product Owner sign-off only when all criteria pass after the final edit:

1. All PO-approved endpoints implemented strictly inside `src/app/api/**` without duplicating business logic or importing repositories/DB/tools/models directly.
2. Zero `WP-1A`–`WP-1D` contract regressions; `npm run check` (`tsc --noEmit`, `eslint .`, `prettier --check`, `vitest run`) exits `0` with `0` errors, `0` warnings, `0` failed tests, `0` skipped tests.
3. `npx next typegen` exits `0` verifying Next.js 16 route signatures cleanly.
4. `npm run test:coverage` achieves `>= 90%` statements & lines on `src/app/api/**` and `src/validation/api.ts`, and **100% critical branch coverage** across fail-closed `401` identity checks, two-owner `404` non-disclosure, destructive confirmation & purge protection, forged `userId`/`ownerId` rejection, invalid JSON handling, and SSE preflight/cancellation/error paths.
5. Zero `.env` inspections, zero live LLM/network calls, zero Phase 2–5 or deferred P1 leakage, and clean Git working-tree review prior to any commit.

---

## 18. Explicit Implementation-Readiness Verdict

**VERDICT: PLAN READY — PRODUCT OWNER IMPLEMENTATION AUTHORIZATION REQUIRED**

All five `OD-017` HTTP contract decisions (`OD-017-01` through `OD-017-05`) have been formally reconciled across `OPEN_DECISIONS_REGISTER.md`, `API_SPECIFICATION.md`, `REQUIREMENTS_TRACEABILITY_MATRIX.md`, and this implementation plan against the verified `601be7f` **TO-DO** baseline. No code changes have been started; explicit Product Owner authorization is required to begin `WP-1E` implementation.
