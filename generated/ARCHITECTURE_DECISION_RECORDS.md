# Architecture Decision Records (ADR) — TO-DO

**Prepared by:** Principal Software Architect & Technical Lead  
**Date:** 2026-12-16 (`WP-2A` Accepted — `ADR-011`–`ADR-017` Approved by Product Owner)  
**Scope:** Records approved architectural decisions (`ADR-001` through `ADR-017`) grounded in the baseline documentation and Product Owner approvals (`OD-001`–`OD-009`, `OD-019`–`OD-024`, `C-WP2A-02`). Unresolved technical decisions are kept strictly separate in Section 2 and `OPEN_DECISIONS_REGISTER.md`.

---

## 1. Approved Architecture Decision Records

---

### ADR-001: Strict Three-Phase Sequential Implementation (Backend → Database → Frontend)
- **Status:** `ACCEPTED` (Mandatory Product Baseline)
- **Context:** TO-DO combines traditional productivity workflows with a multi-agent AI backend, Supabase PostgreSQL persistence, and an animation-rich Next.js frontend. Mixing database, backend, and UI work early risks tight coupling and rework.
- **Decision:** Separate core implementation into three sequential gated phases: Phase 1 (Backend behind repository interfaces and in-memory test doubles), Phase 2 (Database via Supabase PostgreSQL + Drizzle ORM/Kit), and Phase 3 (Frontend UI after Phase 1 & 2 sign-off and approved design tokens). Authentication remains deferred to Phase 5.
- **Alternatives Considered:** Vertical full-stack slices combining DB, API, and UI simultaneously.
- **Consequences:**
  - *Positive:* Clean repository abstraction; deterministic backend/agent tests without DB setup in Phase 1; frontend cannot leak DB logic.
  - *Negative:* Requires disciplined contract definition (`WP-1B`, `WP-1E`) so Phase 2 repositories fit Phase 1 interfaces without breaking changes.

---

### ADR-002: Phase 1 Scope Partition — P0 Core Backend + Multi-Agent & Streaming Foundation (`OD-001`)
- **Status:** `ACCEPTED` (Product Owner Approved `OD-001`, 2026-12-15)
- **Context:** `IMPLEMENTATION_ROADMAP.md` §4B left P1 business capabilities (Projects, Categories, Tags, Subtasks, Checklists, Reminders, Recurrence, Goals, Habits, Analytics, Memory) scoped ambiguously ("as scoped"), while several P1 domain formulas, tools, and scheduler mechanisms remain unresolved (`OD-011`–`OD-020`).
- **Decision:** Phase 1 implements all **P0 core backend functionality** (Task CRUD/lifecycle, P0 views/filters/sorting, timezone-aware date interpretation, Conversations, Confirmations, Traditional/Agentic shared services) **plus** the complete **multi-agent orchestrator and three-layer streaming foundation** (8 agent registrations, permission manager, tool registry/execution engine, initial core tools). P1 business capabilities are deferred until their open product/technical decisions are closed.
- **Alternatives Considered:** Implementing all P0 and P1 domains simultaneously in Phase 1.
- **Consequences:**
  - *Positive:* Sharp, testable Phase 1 exit criteria; avoids inventing unapproved P1 analytics/habit/scheduler rules.
  - *Negative:* Extended P1 capabilities will require a follow-on P1 backend increment once their open decisions are resolved.

---

### ADR-003: Task Status Enum Model (`OD-002`)
- **Status:** `ACCEPTED` (Product Owner Approved `OD-002`, 2026-12-15)
- **Context:** `DATABASE_DESIGN.md` left `status` vs. boolean `completed` open, creating ambiguity for `getPendingTasks`, `completeTask`/`reopen`, and future Kanban view (`FR-VIEW-002`).
- **Decision:** Model task workflow state with an explicit `status` enum: `TODO`, `IN_PROGRESS`, `BLOCKED`, `COMPLETED` (paired with `completedAt` timestamp when `COMPLETED`).
- **Alternatives Considered:** Boolean `completed` flag only.
- **Consequences:**
  - *Positive:* Supports `FR-TASK-004` transitions, `getPendingTasks` (tasks where `status !== 'COMPLETED'` and not trashed), API status filtering, and future Kanban columns uniformly.
  - *Negative:* `completeTask` and `reopen` must cleanly manage `status` and `completedAt` transitions together.

---

### ADR-004: Task Soft-Delete to Trash, Restore, and Separately Authorized Purge (`OD-003`)
- **Status:** `ACCEPTED` (Product Owner Approved `OD-003`, 2026-12-15)
- **Context:** `PRD.md` §6.1 and `SRS.md` §3.1 include Trash & Restore, while `API_SPECIFICATION.md` left UI `DELETE` semantics TBD and `AGENT_TOOL_CATALOGUE.md` referenced `TaskService.delete`.
- **Decision:** Task deletion moves tasks to Trash via soft delete (`deletedAt` timestamp), supports explicit restore, and reserves permanent purge for a separately authorized operation. Agent `deleteTask` continues to create a single-use expiring pending confirmation rather than deleting directly.
- **Alternatives Considered:** Immediate hard delete; or soft delete in UI only vs. hard delete in Agentic Mode.
- **Consequences:**
  - *Positive:* Traditional and Agentic modes follow identical non-destructive-by-default semantics; accidental deletion is recoverable.
  - *Negative:* All task queries (`list`, `getById`, `getPending`) must consistently exclude `deletedAt !== null` unless querying Trash; Trash retention/purge policy (`OD-024`) will be needed in Phase 2/4.

---

### ADR-005: Task Priority Enum & Default (`OD-004`)
- **Status:** `ACCEPTED` (Product Owner Approved `OD-004`, 2026-12-15)
- **Context:** `PRD.md` expanded priority to four levels (adding `Urgent`), while default priority and transport casing were unspecified.
- **Decision:** Support priority enum `LOW`, `MEDIUM`, `HIGH`, `URGENT` across domain models, Zod validation, API contracts, tools, and future DB schema, with **`MEDIUM`** as the default priority when omitted on creation.
- **Alternatives Considered:** `LOW` default; lowercase API enum strings mapped to uppercase DB enums.
- **Consequences:**
  - *Positive:* Zero casing translation mismatch between API, tools, and database.
  - *Negative:* Clients and tool schemas must consistently pass uppercase enum values (validated via Zod).

---

### ADR-006: Self-Referencing Subtask Relationship (`OD-005`)
- **Status:** `ACCEPTED` (Product Owner Approved `OD-005`, 2026-12-15)
- **Context:** `DATABASE_DESIGN.md` §4.4 left subtasks undecided between a self-referencing foreign key on `tasks` and a separate `subtasks` table.
- **Decision:** Model subtasks using a self-referencing **`parentTaskId`** field on the `Task` entity. (Subtask P1 endpoints/tools remain deferred under `OD-001`.)
- **Alternatives Considered:** Separate `subtasks` table with reduced fields.
- **Consequences:**
  - *Positive:* Subtasks inherit priority, due dates, status enum, Trash/restore, and owner scoping natively without duplicating task logic.
  - *Negative:* When P1 subtasks are implemented, nesting depth limits, cycle prevention, and cascade/reparent rules (`OD-022`) must be enforced in `TaskService` and DB constraints.

---

### ADR-007: Pre-Auth Server-Side `IdentityResolver` with Fail-Closed Guard (`OD-006`)
- **Status:** `ACCEPTED` (Product Owner Approved `OD-006`, 2026-12-15)
- **Context:** Real authentication is deferred to Phase 5, yet Phase 1 and Phase 2 require strict server-side owner scoping (`FR-TASK-010`, `FR-CONV-006`) and automated two-owner isolation tests (`TESTING_STRATEGY.md` §3.9) without trusting client- or model-supplied `userId`.
- **Decision:** Abstract owner resolution behind a server-side `IdentityResolver` boundary. In authorized local development and test environments, it supports deterministic synthetic identities via server/test injection; outside authorized environments (e.g., production prior to Phase 5 auth), it **fails closed** (refusing startup or returning `UNAUTHORIZED`).
- **Alternatives Considered:** Single hardcoded dummy user ID everywhere (would prevent two-owner isolation tests at API boundary); or accepting an unguarded `x-user-id` header (insecure backdoor risk).
- **Consequences:**
  - *Positive:* Full two-owner isolation testing from Phase 1 onward; seamless swap to real session auth in Phase 5.
  - *Negative:* Requires automated security tests proving the synthetic resolver fails closed when `NODE_ENV=production` or outside explicit dev/test configuration.

---

### ADR-008: Phase 1 Backend Tooling & Static Boundary Enforcement (`OD-007`)
- **Status:** `ACCEPTED` (Product Owner Approved `OD-007`, 2026-12-15)
- **Context:** `TESTING_STRATEGY.md` §3.1 requires strict TypeScript, ESLint, Prettier, and import-boundary enforcement so agents/tools never import repositories or database modules, while `PRD.md` §9 did not specify a test runner.
- **Decision:** Standardize Phase 1 backend tooling on **TypeScript (strict mode)**, **Vitest**, **ESLint with import-boundary rules**, **Zod**, and **compatible pinned package versions** (within the approved Next.js App Router / Node.js LTS / npm / Vercel AI SDK stack).
- **Alternatives Considered:** Jest for testing; manual code review alone for layer boundaries.
- **Consequences:**
  - *Positive:* Automated CI-enforceable prevention of agent-to-repository/DB coupling; fast native ESM/TS test execution with Vitest.
  - *Negative:* ESLint boundary rules must be configured accurately alongside folder conventions in `WP-1A`.

---

### ADR-009: Configurable Operational & Safety Limits (`OD-008`)
- **Status:** `ACCEPTED` (Product Owner Approved `OD-008`, 2026-12-15)
- **Context:** Earlier SRS references to 8 steps, 30 messages, and 10-minute confirmation expiry were absent from consolidated `SRS.md`, leaving orchestrator bounds and confirmation TTL without defaults.
- **Decision:** Adopt initial configurable defaults via validated configuration: **8 orchestration steps** max per run, **30 conversation messages** max in assembled history window, and **10-minute confirmation expiry** for pending destructive actions.
- **Alternatives Considered:** Leaving limits undefined until Phase 4.
- **Consequences:**
  - *Positive:* Immediate bounded execution (`NFR-COST-001`, `FR-AGENT-006`) and deterministic expiry testing (`FR-AGENT-010`) in Phase 1.
  - *Negative:* Must remain configuration-driven (not hardcoded constants) so Phase 4 cost/latency tuning can adjust them cleanly.

---

### ADR-010: Custom Main Orchestrator, Provider-Agnostic Model Factory & Three-Layer Streaming (`OD-009`)
- **Status:** `ACCEPTED` (Product Owner Approved `OD-009`, 2026-12-15)
- **Context:** `MULTI_AGENT_ARCHITECTURE.md` §15 recommended a custom application-owned orchestrator over Vercel AI SDK without assuming an LLM provider (`OD-010` open) or external agent framework.
- **Decision:** Build a **custom application-owned Main Orchestrator** coordinating the 8 specialized agent definitions, paired with a **provider-agnostic Model Factory** (using a deterministic **mock model adapter** for automated tests and Phase 1 pre-provider development) and **Vercel AI SDK streaming integration** emitting distinct LLM text, agent lifecycle, and tool lifecycle streams.
- **Alternatives Considered:** Adopting an external multi-agent framework (e.g., LangGraph/CrewAI); hardcoding a specific LLM SDK provider upfront.
- **Consequences:**
  - *Positive:* Full control over permission checks, Zod validation, confirmation gating, step/delegation budgets, and zero live-API dependency in default tests (`NFR-TEST-001`).
  - *Negative:* Live LLM provider integration and live-model smoke tests remain gated on resolving `OD-010` before Phase 1 exit; AI SDK stream event mapping must be verified against the pinned `ai` version in `WP-1A`/`WP-1D`.

---

## 2. Unresolved Technical Decisions (Separate from Approved ADRs)

The following technical decisions remain **OPEN** and must **not** be converted into accepted ADRs without Product Owner / designated owner resolution (tracked in `OPEN_DECISIONS_REGISTER.md`):

1. **LLM Provider & Model Selection (`OD-010`)** — Blocks live provider integration and Phase 1 final exit.
2. **Planning/Bulk/Goal/Reminder/Memory/Research Policy & Missing Tool Schemas (`OD-011`–`OD-016`)** — Blocks respective deferred P1 modules and live Research/Memory execution.
3. **API Cursor, PATCH Semantics, Optimistic Concurrency `version`, Idempotency Headers, `/api/ready` Split (`OD-017`)** — To be finalized during Phase 1 API contract freeze (`WP-1E`).
4. **Tool & `messages.parts` JSONB Versioning Strategy (`OD-018`)** — To be finalized across Phase 1/2.
5. **Frontend Design Tokens, Screen Flows, Browser Matrix, Sound/Haptics Defaults (`OD-025`–`OD-027`)** — Required before Phase 3.
6. **Numeric Performance/Cost/Eval Thresholds, Security Tooling, Auth Provider, Release Policy (`OD-028`–`OD-031`)** — Required before Phases 4 & 5.

---

## 3. Approved Phase 2 Architecture Decision Records (`WP-2A` — Product Owner Approved `2026-12-16`)

- **`ADR-011` (`OD-019`, Status: `ACCEPTED`, PO Approved `2026-12-16`):** Target PostgreSQL Transactional Outbox + `pg_cron` scheduler pattern; defer `reminders`/`outbox_jobs` DDL and background workers to P1 Scheduling (Redis/Celery prohibited).
- **`ADR-012` (`OD-020`, Status: `ACCEPTED`, PO Approved `2026-12-16`):** Structured JSONB cadence + IANA timezone + on-completion/bounded-horizon occurrence generation; defer recurrence DDL to P1 Scheduling.
- **`ADR-013` (`OD-021`, Status: `ACCEPTED`, PO Approved `2026-12-16`):** Use `TEXT NOT NULL CHECK (owner_id ~ '^[A-Za-z0-9._:-]{1,128}$')` for `owner_id` across all tables to match Phase 1 synthetic IDs and Phase 5 `auth.uid()::text` without migration.
- **`ADR-014` (`OD-022` & `C-WP2A-02`, Status: `ACCEPTED`, PO Approved `2026-12-16`):** Materialize 6 P0 tables (`tasks`, `conversations`, `messages`, `pending_actions`, `agent_runs`, `tool_executions`); `TEXT` nullable `project_id` slot; composite `UNIQUE (owner_id, id)` targets with PostgreSQL 15+ column-specific `ON DELETE SET NULL (parent_task_id)` and `ON DELETE SET NULL (conversation_id)` preserving `NOT NULL owner_id`; non-cascading `pending_actions.resource_id` for `TASK_PURGE` audit survival. `idempotency_records` remains deferred beyond Phase 2 P0 (`clientRequestId` message idempotency remains in scope).
- **`ADR-015` (`OD-023`, Status: `ACCEPTED`, PO Approved `2026-12-16`):** Four isolated Supabase projects (dev, automated testing, staging/preview, prod); `app_runtime` (`NOBYPASSRLS`) vs `app_migrator` role separation; `FORCE ROW LEVEL SECURITY` with fail-closed `NULLIF(current_setting('app.current_owner_id', true), '')`; `REVOKE ALL` from `anon`/`authenticated`; documented trusted-runtime threat model.
- **`ADR-016` (`OD-024`, Status: `ACCEPTED`, PO Approved `2026-12-16`):** Pre-write trace redaction; `30d` Trash and `90d` trace/terminal confirmation retention policies; staging daily backups (`RPO <= 24h`, `RTO <= 4h`) and production daily backups + PITR (`RPO <= 15m`, `RTO <= 1h`).
- **`ADR-017` (`NFR-REL-001`, Status: `ACCEPTED`, PO Approved `2026-12-16`):** Preserve `UnitOfWork.runInTransaction<T>(work)` unchanged via `DrizzleUnitOfWork` using a per-frame `opMutex` single-active-leaf `AsyncLocalStorage` stack, `"ACTIVE" → "CLOSING" → "CLOSED"` in-flight operation settlement, lazy-bind-once `ownerId` (`set_config(..., true)`), sequentialized `SAVEPOINT` nesting with rollback `boundOwnerId` restoration, and `client.release(connectionBroken)` broken-socket disposal.
