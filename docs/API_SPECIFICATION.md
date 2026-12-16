# API Specification
## TO-DO — Server API Contracts

**Version:** 1.1 (Phase 1 P0 contracts frozen per `OD-017`, 2026-12-16)  
**Status:** P0 endpoints & Phase 1 HTTP semantics frozen per PO approvals (`OD-001`–`OD-009`, `OD-WP1C-01`/`02`, `OD-017-01`–`05`); P1 endpoint families remain deferred/candidate per `OD-001`  
**Base path:** `/api`

---

## 1. Purpose and conventions

This document describes the server API surface for the Next.js App Router application. It is a contract specification, not a claim that endpoints already exist.

Technology baseline:
- Next.js App Router route handlers.
- TypeScript strict.
- Zod request/response validation.
- Shared application services.
- Vercel AI SDK for LLM/chat streaming.
- Supabase PostgreSQL + Drizzle in the database phase.

## 2. Global API rules

### 2.1 Identity and ownership
- Identity is resolved by trusted server-side code.
- Never accept `userId` as an authoritative body/query/path field.
- Every resource lookup and mutation must be owner-scoped.
- Authentication is deferred, but the identity resolver must be replaceable.
- A local-only identity may be used for development; it must not be used as production authentication.

### 2.2 Validation
- Validate all request bodies, query parameters, and path identifiers with Zod.
- Reject unknown or disallowed mutation fields where appropriate.
- Bound pagination, text lengths, arrays, and request sizes.
- Normalize date/time values and document timezone semantics.

### 2.3 Response envelopes
Successful JSON response:
```json
{ "data": {}, "meta": {} }
```
Error:
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request could not be processed.",
    "details": {}
  }
}
```

Suggested status mapping:
- 200: successful read/update/action.
- 201: resource created.
- 202: accepted asynchronous operation where applicable.
- 204: successful deletion with no response body, if chosen consistently.
- 400: validation error.
- 401: unauthenticated when auth exists.
- 403: forbidden.
- 404: missing or foreign-owned resource (same outward response).
- 409: conflict/invalid state.
- 429: rate limited.
- 500: generic internal error.
- 503: model/provider unavailable.

### 2.4 Idempotency and concurrency
- Mutating endpoints must have defined retry behavior:
  - `POST /api/tasks/:taskId/complete` and `POST /api/tasks/:taskId/reopen` are idempotent per `OD-WP1C-02` (matching non-trashed state returns `200` unchanged; trashed returns `409 Conflict`).
  - `POST /api/chat` supports `clientRequestId` for message persistence deduplication on reconnect/retry.
  - `POST /api/confirmations/:confirmationId/confirm` and `/cancel` enforce single-use replay protection (`409 Conflict` after resolution or persisted expiry).
  - Persistent general HTTP `Idempotency-Key` storage (e.g. for arbitrary creation retries) is explicitly **deferred** until database support exists (`OD-017-03`).
- **Optimistic Concurrency (`OD-017-03`):** `PATCH /api/tasks/:taskId`, `POST /api/tasks/:taskId/complete`, and `POST /api/tasks/:taskId/reopen` accept canonical `expectedVersion?: number` in the JSON request body and return HTTP `409 Conflict` when it does not match the current task version. `If-Match` header support is explicitly **deferred**.

## 3. Endpoint catalogue

### 3.1 Health and readiness (`OD-017-01`)

`GET /api/health`
- Purpose: application process liveness check.
- Response (`200`): app up status, safe runtime mode flags (`aiMode: "mock"`), and timestamp.
- Must not disclose connection strings, environment dumps, or secret values.

`GET /api/ready`
- Purpose: Phase 1 runtime readiness check verifying required application configuration (`env`), in-memory runtime initialization, and deterministic mock AI model availability.
- Response: `200` when ready, `503` when misconfigured or unhealthy.
- Must **not** claim PostgreSQL/database readiness or external production infrastructure readiness, and must **not** introduce Phase 2 dependencies.

### 3.2 Tasks

`GET /api/tasks`
- Query candidates (P0): `view` (`all|inbox|today|upcoming|completed|trash`), `status` (`TODO|IN_PROGRESS|BLOCKED|COMPLETED`), `excludeCompleted`, `priority` (`LOW|MEDIUM|HIGH|URGENT`), `search`, `dueBefore`, `dueAfter`, `parentTaskId`, `sortBy`, `sortOrder`, `cursor`, `limit` (`1..100`). *(P1 `projectId`/`categoryId`/`tagId` filter endpoints remain deferred per `OD-001`.)*
- Returns owner-scoped task page (`{ data: items, meta: { timestamp, requestId, pagination } }`).

`GET /api/tasks/pending`
- Returns incomplete, non-trashed owner-scoped tasks (`excludeCompleted: true`) using the allowlisted filtering, sorting, and cursor pagination rules.

`POST /api/tasks`
- Creates task (`201 Created`, default priority `MEDIUM` per `OD-004`).
- P0 body: `title`, `description?`, `status?`, `priority?`, `parentTaskId?`, `projectId?` (nullable structural reference per `OD-WP1B-01`), `dueAt?`, `dueAtExpression?`, `scheduledStartAt?`, `scheduledEndAt?`.
- Rejects `userId`/`ownerId` and unknown fields (`400 VALIDATION_ERROR`).

`GET /api/tasks/:taskId`
- Returns task detail if owned by caller (`404 NOT_FOUND` if missing or foreign-owned; supports `?includeDeleted=true` for Trash inspection).

`PATCH /api/tasks/:taskId` (`OD-017-03`, `OD-017-04`)
- **Sparse partial PATCH semantics:** Only supplied fields are updated; omitted fields remain unchanged; explicit `null` clears nullable fields (`description`, `parentTaskId`, `projectId`, `dueAt`, `dueAtExpression`, `scheduledStartAt`, `scheduledEndAt`) while non-nullable fields (`title`, `status`, `priority`) follow existing domain contracts; empty objects `{}` return `400 VALIDATION_ERROR`.
- Accepts optional `expectedVersion?: number` in the JSON body (`409 CONFLICT` on stale mismatch); `If-Match` header is deferred.
- Rejects attempts to set or change `userId`/`ownerId` (`400 VALIDATION_ERROR`).

`DELETE /api/tasks/:taskId`
- Traditional UI soft-delete (`OD-003`): sets `deletedAt`, moving task to Trash (`200 OK`, reversible via `POST /api/tasks/:taskId/restore`).
- Does not permanently delete the task. Agent `deleteTask` must never call this directly and continues creating a single-use `TASK_DELETE` pending confirmation.

`POST /api/tasks/:taskId/complete`
- Idempotently marks non-trashed task `COMPLETED` (`OD-WP1C-02`); accepts optional `{ expectedVersion?: number }` body (`409 CONFLICT` if trashed or stale version).

`POST /api/tasks/:taskId/reopen`
- Idempotently reopens non-trashed `COMPLETED` task to `TODO` (`OD-WP1C-02`); accepts optional `{ expectedVersion?: number }` body (`409 CONFLICT` if trashed or stale version).

`POST /api/tasks/:taskId/restore`
- Restores a soft-deleted task from Trash back to active state (`200 OK`; `409 CONFLICT` if not in Trash).

`POST /api/tasks/:taskId/purge` (`OD-003`, `OD-017-05`)
- Initiates a permanent-deletion confirmation for a task currently in Trash (`deletedAt !== null`).
- Returns `202 Accepted` with the created `TASK_PURGE` pending confirmation payload; **does not permanently delete the task directly**.
- Permanent deletion executes only via `POST /api/confirmations/:confirmationId/confirm` with owner verification and Trash precondition (`409 CONFLICT` if task is not in Trash).

### 3.3 Projects, categories, tags

Candidate endpoint families:
- `GET/POST /api/projects`
- `GET/PATCH /api/projects/:projectId`
- `POST /api/projects/:projectId/archive`
- `GET/POST /api/categories`
- `PATCH/DELETE /api/categories/:categoryId` (deletion policy TBD)
- `GET/POST /api/tags`
- `PATCH/DELETE /api/tags/:tagId` (deletion policy TBD)

Only implement the endpoint set after the associated product scope and schema are finalized.

### 3.4 Subtasks and checklists

Candidate endpoint families:
- `GET/POST /api/tasks/:taskId/subtasks`
- `PATCH/DELETE /api/subtasks/:subtaskId`
- `POST /api/subtasks/:subtaskId/complete`
- `GET/POST /api/tasks/:taskId/checklist`
- `PATCH/DELETE /api/checklist-items/:itemId`

Parent and child ownership must be validated together.

### 3.5 Chat and agent streaming

`POST /api/chat`
- Purpose: submit a user message and stream LLM/agent response.
- Request body (`OD-017-02`):
```json
{
  "conversationId": "optional-id-or-null",
  "message": "Plan my day",
  "clientRequestId": "optional-idempotency-correlation"
}
```
- **Automatic conversation creation (`OD-017-02`):** If `conversationId` is omitted or `null`, the server resolves owner identity first, automatically creates a new owner-scoped conversation, sets response header `X-Conversation-Id`, includes `conversationId` in stream response metadata (`messageMetadata`), and processes the prompt inside that conversation.
- If `conversationId` is provided, the server verifies caller ownership **before** opening the SSE stream (`404 NOT_FOUND` if missing or foreign-owned).
- User identity must never be accepted from `userId` / `ownerId` fields in request bodies or headers outside server-controlled dev/test composition (`OD-006`).
- Response uses Vercel AI SDK UI message stream for text and tool parts.
- Agent activity may use typed custom data events if required by the installed SDK version.
- Stream must expose message, agent, and tool lifecycle distinctly.
- Handle cancellation, provider errors, tool errors, and partial output.
- Do not claim successful mutation until tool result confirms it.

### 3.6 Conversations

`GET /api/conversations`
- Lists caller-owned conversations.

`POST /api/conversations`
- Creates conversation.

`GET /api/conversations/:conversationId`
- Returns conversation and bounded message history.

`PATCH /api/conversations/:conversationId` *(Deferred P1 per `OD-001`)*
- Rename or update permitted metadata.

`DELETE /api/conversations/:conversationId` *(Deferred P1 per `OD-001`)*
- Deletes conversation according to retention policy; cascade behavior must be documented.

Conversation IDs must be checked against server-resolved owner identity.

### 3.7 Confirmations (`OD-017-05`)

`GET /api/confirmations/:confirmationId`
- Resolves owner server-side and returns confirmation details and current status without consuming the pending action (`404 NOT_FOUND` if missing or owned by another user).

`POST /api/confirmations/:confirmationId/confirm`
- Authenticates/resolves owner.
- Verifies owner, pending status, expiry, action payload integrity, and current resource state.
- Executes the authorized service action.
- Marks confirmation as resolved exactly once.
- Returns actual outcome.

`POST /api/confirmations/:confirmationId/cancel`
- Verifies owner and pending state.
- Marks action cancelled.
- Does not execute the action.

Confirmation IDs are not bearer authorization. Model cannot call the endpoint as a substitute for a user click.

### 3.8 Scheduling and reminders

Candidate endpoint families:
- `GET/POST /api/schedule`
- `POST /api/tasks/:taskId/schedule`
- `PATCH /api/schedule/:scheduleId`
- `GET/POST /api/reminders`
- `PATCH/DELETE /api/reminders/:reminderId`

The durable scheduler/worker design, notification channels, retries, and delivery semantics are open decisions.

### 3.9 Goals and habits

Candidate endpoint families:
- `GET/POST /api/goals`
- `GET/PATCH /api/goals/:goalId`
- `GET /api/goals/:goalId/progress`
- `GET/POST /api/habits`
- `GET/PATCH /api/habits/:habitId`
- `POST /api/habits/:habitId/log`
- `GET /api/habits/:habitId/history`

Progress calculations and streak rules must be specified before implementation.

### 3.10 Search and analytics

Candidate endpoints:
- `GET /api/search/tasks`
- `GET /api/search/projects`
- `GET /api/analytics/productivity`
- `GET /api/analytics/task-completion`

All analytics must be derived from authorized data and documented formulas.

## 4. Streaming event model

Logical event types:
- `message.started`
- `message.delta`
- `agent.started`
- `agent.progress`
- `agent.completed`
- `tool.started`
- `tool.completed`
- `tool.failed`
- `message.completed`
- `message.error`

Suggested metadata:
- `runId`
- `sequence`
- `timestamp`
- `agentId` or `toolId` when applicable
- safe status/summary
- stable event schema version

The exact transport envelope must be reconciled with the installed Vercel AI SDK version. Do not duplicate text token transport in a custom event stream if the SDK already provides it.

## 5. Pagination and filtering

- Use bounded page sizes.
- Prefer cursor pagination for large lists.
- Validate sort fields against allowlists.
- Define stable ordering with a tie-breaker.
- Never let query parameters disable owner scoping.

## 6. Error codes

| Code | Suggested HTTP | Meaning |
|---|---:|---|
| VALIDATION_ERROR | 400 | Invalid input |
| UNAUTHORIZED | 401 | No valid session (once auth exists) |
| FORBIDDEN | 403 | Authenticated but not permitted |
| NOT_FOUND | 404 | Missing or not owned |
| CONFLICT | 409 | Invalid state/version/confirmation |
| CONFIRMATION_REQUIRED | 409 | Action requires explicit confirmation |
| RATE_LIMITED | 429 | Rate limit exceeded |
| MODEL_UNAVAILABLE | 503 | Provider unavailable |
| TOOL_FAILED | 502/500 | Tool operation failed |
| INTERNAL | 500 | Unexpected server failure |

Client messages must be safe and generic where details could disclose internals.

## 7. API versioning and compatibility

- Start with `/api` for the initial app if no public versioning requirement exists.
- If external clients or incompatible contracts emerge, introduce `/api/v1`.
- Document breaking changes and update contract tests.
- Keep tool schemas and API schemas separately versioned where their consumers differ.

## 8. API security checklist

- Server-side identity resolution.
- Owner-scoped repository/service calls.
- Zod validation.
- No secrets in client bundle or logs.
- Rate limiting before production.
- Request body and list size limits.
- CSRF/origin strategy appropriate to auth/session approach.
- CORS/allowed-origin policy for deployment.
- Safe error mapping.
- Confirmation replay protection.
- Streaming cancellation and resource limits.
- Audit/trace metadata for sensitive mutations.

## 9. Open API decisions

Resolved for Phase 1 P0 (`OD-017`, approved `2026-12-16`):
- Sparse `PATCH` semantics (`OD-017-04`), canonical body `expectedVersion?: number` (`OD-017-03`), both `/api/health` and `/api/ready` (`OD-017-01`), `/api/chat` auto-conversation creation (`OD-017-02`), and `/api/tasks/:taskId/purge` (`202` -> `TASK_PURGE` confirmation) + `GET /api/confirmations/:confirmationId` (`OD-017-05`), plus base64url repo cursors (`WP-1B`/`1C`) and Vercel AI SDK v1 3-layer UI message stream (`WP-1D`).

Remaining deferred / open API decisions:
- Persistent HTTP `Idempotency-Key` storage and `If-Match` header support (`OD-017-03` deferred until database support).
- P1 endpoint families (projects, categories, tags, subtasks, checklists, reminders, scheduler, goals, habits, search, analytics; `OD-001`, `OD-011`–`OD-020`).
- `/api` vs `/api/v1` public versioning (`OD-031`).
- Auth/session/CSRF/CORS/rate-limiting strategy (`OD-030`).
