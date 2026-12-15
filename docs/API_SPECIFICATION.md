# API Specification
## TO-DO — Server API Contracts

**Version:** 1.0 contract baseline  
**Status:** Endpoint families and behaviors defined; exact schemas to be frozen before implementation  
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
- Mutating endpoints must have defined retry behavior.
- Use idempotency keys for operations where duplicate submission can cause duplicate side effects.
- Use optimistic concurrency/version checks where concurrent edits can overwrite each other.
- Exact mechanisms are to be finalized in TDD/database design.

## 3. Endpoint catalogue

### 3.1 Health and readiness

`GET /api/health`
- Purpose: application liveness/basic health.
- Response: app status and safe dependency status.
- Must not disclose connection strings or secret values.

`GET /api/ready` (recommended)
- Purpose: readiness check for required dependencies.
- Whether this is separate from `/health` is an implementation decision to freeze in TDD.

### 3.2 Tasks

`GET /api/tasks`
- Query candidates: `status`, `priority`, `search`, `projectId`, `categoryId`, `tagId`, `dueBefore`, `dueAfter`, `sort`, `cursor`, `limit`.
- Returns owner-scoped task page.

`POST /api/tasks`
- Creates task.
- Candidate body: `title`, `description?`, `priority?`, `dueAt?`, `projectId?`, `categoryId?`, `tagIds?`.
- Returns created task.

`GET /api/tasks/:taskId`
- Returns task detail if owned by caller.

`PATCH /api/tasks/:taskId`
- Updates allowed fields.
- Must define full-replacement vs partial-update semantics for each nested relationship.
- Rejects attempts to change owner identity.

`DELETE /api/tasks/:taskId`
- Traditional UI deletion endpoint must use an explicit confirmation/undo policy.
- Agent deletion must never call this directly; it must use pending action confirmation flow.
- Exact UI deletion semantics (soft delete/trash vs permanent delete) are TBD.

`POST /api/tasks/:taskId/complete`
- Marks task complete; idempotency behavior documented.

`POST /api/tasks/:taskId/reopen` (recommended if reopen is supported)
- Reopens a completed task.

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
- Request candidate:
```json
{
  "conversationId": "uuid-or-null",
  "message": "Plan my day",
  "clientRequestId": "optional-idempotency-correlation"
}
```
- The server resolves owner identity, verifies conversation ownership, assembles bounded context, invokes the orchestrator, and streams output.
- User identity must not be accepted from request body.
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

`PATCH /api/conversations/:conversationId`
- Rename or update permitted metadata.

`DELETE /api/conversations/:conversationId`
- Deletes conversation according to retention policy; cascade behavior must be documented.

Conversation IDs must be checked against server-resolved owner identity.

### 3.7 Confirmations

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

- Exact field names and response shapes.
- Cursor format.
- PATCH semantics and relationship replacement behavior.
- Soft delete/trash vs permanent delete.
- Whether `/health` and `/ready` are separate.
- Exact AI SDK stream protocol/version.
- Idempotency key policy.
- Concurrency/version fields.
- Scheduler and notification endpoints.
- Auth/session/CSRF strategy for later phase.
