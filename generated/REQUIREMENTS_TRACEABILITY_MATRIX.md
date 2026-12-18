# Requirements Traceability Matrix (RTM) — Karya

**Prepared by:** Principal Software Architect & Technical Lead  
**Date:** 2026-12-17 (**Phase 2 `WP-2A`–`WP-2J` PO Accepted**; Phase 3 Engineering Complete & Automated QA `PASS`; `OD-025`–`OD-027` **`APPROVED`**; `OD-010` **`OPEN`**; PO Visual/Functional Review & Formal Phase 3 Acceptance **`PENDING`**; Phase 4 **`NOT AUTHORIZED`**)  
**Baseline Sources:** `docs/PRD.md`, `docs/SRS.md`, `docs/MULTI_AGENT_ARCHITECTURE.md`, `docs/AGENT_TOOL_CATALOGUE.md`, `docs/API_SPECIFICATION.md`, `docs/DATABASE_DESIGN.md`, `docs/TESTING_STRATEGY.md`, `docs/IMPLEMENTATION_ROADMAP.md`, `PHASE_2_MASTER_IMPLEMENTATION_PLAN.md`, `PHASE_3_MASTER_IMPLEMENTATION_PLAN.md`, `docs/DATABASE_*.md`, `MASTER_DESIGN_SYSTEM_V2.md`, `FRONTEND_EXPERIENCE_SPECIFICATION.md`, `ANIMATION_AND_MOTION_SPECIFICATION.md`  
**Scope Alignment:** Reflects approved `OD-001` (P0 backend/DB + Phase 3 Frontend `Phase 3A`–`Phase 3G` with Timeline read view per `CF-03` and complete modular voice per `CF-08`; P1 business domains, Kanban, Calendar, and `OD-010` live AI/voice provider selection remain deferred/open).

---

## 1. Traceability Legend & Phase Mapping

- **Phase 3 Work Packages** (from `PHASE_3_MASTER_IMPLEMENTATION_PLAN.md`):
  - `Phase 3.0`: Documentation, `CF-01`–`CF-08` & `OD-027` reconciliation, dependency compatibility audit, and Entry-Gate approval package.
  - `Phase 3A`: Frontend foundation, 3-layer design tokens, Morning/Afternoon/Evening/Night themes, responsive nav, `SWR` fetchers, ESLint UI boundaries, error/loading/a11y base.
  - `Phase 3B`: Core Traditional productivity UI (`Dashboard`, `Inbox`, `Today`, `Upcoming`, `All`, `Completed`, `Trash`, Task CRUD/`409` conflicts, Search/Filter/Sort, read-only `Timeline`).
  - `Phase 3C`: Traditional ↔ Agentic mode toggle, Floating Assistant, `⌘K` Command Bar, Conversation Workspace, 3-layer streaming UI, Confirmation cards, cross-mode `SWR` revalidation.
  - `Phase 3D`: Complete modular Voice Experience (mic/STT, `en`/`hi`/`mr`/Hinglish/Minglish code-switching, auto language matching, TTS playback controls, deterministic mocks while `OD-010` `OPEN`).
  - `Phase 3E`: Motion & sensory layer (`Lenis` desktop-only, `GSAP` + `Flip`, `Framer Motion LazyMotion`, selective lazy-loaded `Three.js`, parallax/velocity, Web Audio SFX & haptics OFF by default).
  - `Phase 3F` & `Phase 3G`: Full QA (component, API, voice, streaming, WCAG 2.2 AA, headless/emulated browser matrix, initial bundle audit against historical `<= 160 KB` target -> revised & **`APPROVED`** `OD-027` thresholds `<= 110 KB` app+vendor / `<= 280 KB` total) and Final Frontend Acceptance package (formal PO review & acceptance **`PENDING`**).
- **Phase 1 Work Packages** (from `PHASE_1_READINESS_REPORT.md`):
  - `WP-1A`: Scaffolding, strict TS, Vitest, ESLint import boundaries, structured logger, env name validation, error envelopes.
  - `WP-1B`: Pure TypeScript domain contracts & invariants (`src/domain/`), `IdentityResolver` (`OD-006`), repository interfaces & in-memory doubles (Zod input/boundary schemas live separately in `src/validation/` per `WP-1A` import boundaries).
  - `WP-1C`: Shared application services (`TaskService`, `ConversationService`, `ConfirmationService`).
  - `WP-1D`: Model Factory (mock model, `OD-009`), Main Orchestrator, Agent Registry (8 roles), Permission Manager, Tool Registry & Execution Engine, Core Tools, 3-layer Vercel AI SDK streaming.
  - `WP-1E`: Next.js `/api/*` route handlers + comprehensive Phase 1 verification test suite.
- **Note on Acceptance Criteria Status:**
  - In `docs/SRS.md`, only `FR-TASK-001`–`FR-TASK-010` include an explicit **Acceptance evidence** column. All other `FR-*` and `NFR-*` IDs have testable requirement statements and test-level mappings in `TESTING_STRATEGY.md`, **but lack explicit per-ID acceptance criteria in `SRS.md`** (flagged transparently below).

---

## 2. Functional Requirements Traceability (`FR-*`)

### 2.1 Task Management (`SRS.md` §3.1 — P0)

| Req ID | Priority | Summary | Architecture / Design Component | Phase 1 WP | Verification Test Layer(s) | Acceptance Criteria in SRS? |
|---|---|---|---|---|---|---|
| `FR-TASK-001` | P0 | Create task with title | `TaskService.create`, `createTask` tool, `POST /api/tasks`, `tasks` entity | WP-1B, 1C, 1D, 1E | Unit, API Contract, Tool | Yes (`SRS.md` §3.1) |
| `FR-TASK-002` | P0 | Add/edit task description | `TaskService.create/update`, `createTask`/`updateTask`, `PATCH /api/tasks/:id` | WP-1B, 1C, 1D, 1E | Unit, API Contract | Yes (`SRS.md` §3.1) |
| `FR-TASK-003` | P0 | Update tasks (`OD-017-03` canonical body `expectedVersion?: number`, `OD-017-04` sparse PATCH) | `TaskService.update`, `updateTask`, sparse `PATCH /api/tasks/:taskId` (omitted unchanged, `null` clears nullable fields, `{}` -> `400`, stale `expectedVersion` -> `409`; `If-Match` deferred) | WP-1B, 1C, 1D, 1E | Unit, API Contract (`tasks.api.test.ts` & `api-schemas.test.ts`), Tool | Yes (`SRS.md` §3.1) |
| `FR-TASK-004` | P0 | Complete & reopen tasks (`OD-002` status transitions, `OD-WP1C-02` idempotency, `OD-017-03` body `expectedVersion?: number`) | `TaskService.complete/reopen` (`OD-WP1C-02` idempotent on matching non-trashed state; `ConflictError` if trashed), `completeTask`, `reopenTask`, `POST /api/tasks/:id/complete`, `POST /api/tasks/:id/reopen` | WP-1B, 1C, 1D, 1E | Unit (state transitions & idempotency), API (`tasks.api.test.ts`), Tool | Yes (`SRS.md` §3.1) |
| `FR-TASK-005` | P0 | Authorized deletion (soft-delete Trash, restore, separate confirmation-protected purge per `OD-003`, `OD-017-05`) | `TaskRepository.softDelete/restore/purge` (`PurgeAuthorization`), `TaskService`, `deleteTask`->`TASK_DELETE` Confirmation, `DELETE /api/tasks/:id` (soft delete), `POST /api/tasks/:id/restore`, `POST /api/tasks/:id/purge` (`202` -> `TASK_PURGE` confirmation) | WP-1B–1E + Phase 2 (`WP-2C`/`2E`/`2H` PG15+ `SET NULL`, `TASK_PURGE` proof & audit survival verified) | Unit, Repo Purge Guard, API, Tool Safety, `WP-2H` Live PG Purge & FK Suite | Yes (`SRS.md` §3.1) |
| `FR-TASK-006` | P0 | Get task by ID with ownership check | `TaskService.getById`, `getTaskById`, `GET /api/tasks/:taskId` | WP-1B, 1C, 1D, 1E | Unit, API, Two-Owner Isolation | Yes (`SRS.md` §3.1) |
| `FR-TASK-007` | P0 | List tasks with filters & sorting | `TaskRepository.list` (snapshot-isolated MVCC scans + `PredicateWatch` + `OD-WP1C-01` `excludeCompleted`), `TaskService.list/getPending`, `getAllTasks`, `getPendingTasks`, `GET /api/tasks` | WP-1B, 1C, 1D, 1E | Unit, Collection-Scan, Commit-Conflict & Pagination Consistency (`C14-T01`–`C14-T05`, `OD-WP1C-01`), API, Tool | Yes (`SRS.md` §3.1) |
| `FR-TASK-008` | P0 | Due dates and overdue state | `TaskService` date/overdue logic, `dueAt` (`timestamptz`), timezone helpers | WP-1B, 1C, 1D, 1E | Unit (timezone & boundary), API | Yes (`SRS.md` §3.1) |
| `FR-TASK-009` | P0 | Priorities `LOW`, `MEDIUM` (default), `HIGH`, `URGENT` (`OD-004`) | Pure TS `TaskPriority` enum/default (`src/domain/task.ts`, `WP-1B`), Zod validation schema (`src/validation/`, `WP-1C`/`1E`), `TaskService` | WP-1B, 1C, 1D, 1E | Unit (domain enum/default & `src/validation/` Zod), API | Yes (`SRS.md` §3.1) |
| `FR-TASK-010` | P0 | Server-resolved owner scoping on all reads/writes (`OD-006`; Phase 3 local-dev-only synthetic identity with automated safeguards) | `IdentityResolver` interface (`src/domain/identity.ts`), `FailClosedIdentityResolver` (`src/infrastructure/identity-resolver.ts`, dev-only synthetic opt-in blocked outside `development`/`test`), `TaskRepository`, `TaskService`, API routes (`P3-MIP` §1.3) | WP-1B, 1C, 1E + Phase 3A–3F | Fail-Closed Identity Unit, Two-Owner Isolation (Repo/API/Tool), Phase 3F E2E Guard | Yes (`SRS.md` §3.1) |

### 2.2 Navigation & Views (`SRS.md` §3.2)

| Req ID | Priority | Summary | Architecture / Design Component | Phase / WP | Verification Test Layer(s) | Acceptance Criteria in SRS? |
|---|---|---|---|---|---|---|
| `FR-VIEW-001` | P0 | Dashboard, Inbox, Today, Upcoming, All Tasks, Completed Tasks views | Backend view/filter queries in `TaskService.list` (Phase 1); Adaptive Dashboard & views in `FES-V1` (Phase 3B) | Phase 1 (WP-1C, 1E) + Phase 3B | API Contract, Phase 3B Component & Phase 3F E2E | **Missing in SRS** |
| `FR-VIEW-002` | P1 | List, Kanban, Calendar task views (`CF-03`: Kanban/Calendar deferred; Timeline read view in Phase 3B) | Backend status/schedule model (`OD-002`); P0 List + Timeline read view (Phase 3B); Kanban & Calendar deferred (`CF-03`) | Phase 3B (List + Timeline) / Deferred P1 (Kanban, Calendar) | Phase 3B/3F Component & E2E (List/Timeline) | **Missing in SRS** |
| `FR-VIEW-003` | P0 | Search, filter, and sort interactions | `TaskService.list` query/filter/sort allowlist, `GET /api/tasks` | Phase 1 (WP-1C, 1E) + Phase 3 | Unit, API Contract (sort allowlist) | **Missing in SRS** |
| `FR-VIEW-004` | P1 | Bulk task operations | Not yet defined in `API_SPECIFICATION.md` / `AGENT_TOOL_CATALOGUE.md` (`OD-011` open) | Deferred P1 (`OD-001`) | Deferred to P1 | **Missing in SRS** |

### 2.3 Projects, Organization, Subtasks & Checklists (`SRS.md` §3.3–3.4 — Deferred P1 per `OD-001`)

| Req ID | Priority | Summary | Architecture / Design Component | Phase / Gap | Verification Test Layer(s) | Acceptance Criteria in SRS? |
|---|---|---|---|---|---|---|
| `FR-PROJ-001` | P1 | Create, view, update, archive projects | `ProjectService`, `/api/projects*`, `createProject`/`updateProject`/`getProjects`/`archiveProject` | Deferred P1 (`OD-001`, `OD-011`) | Unit, API, Tool (when P1 scoped) | **Missing in SRS** |
| `FR-PROJ-002` | P1 | Organize tasks into projects | Nullable `Task.projectId` slot (`OD-WP1B-01`); full `Project` entity/FK/filter deferred | Structural `ProjectId` slot (`OD-WP1B-01`); full `Project` Deferred P1 (`OD-001`) | Unit (nullable slot), API/DB Deferred | **Missing in SRS** |
| `FR-ORG-001` | P1 | Categories and tags | `/api/categories*`, `/api/tags*`; **Gap: zero Tag tools in `AGENT_TOOL_CATALOGUE.md`** | Deferred P1 (`OD-001`, `OD-014`) | Unit, API, DB | **Missing in SRS** |
| `FR-ORG-002` | P1 | Search/filter tasks & projects by metadata | `searchTasks`, `searchProjects`, `/api/search/*` | Deferred P1 (`OD-001`) | Unit, API | **Missing in SRS** |
| `FR-SUB-001` | P1 | Subtasks associated with parent task (`OD-005` `parentTaskId`) | `Task.parentTaskId` self-FK (`OD-005`) + immediate self-parent/same-owner check (`OD-WP1B-02`); `/api/tasks/:id/subtasks` deferred | Structural key & immediate checks (`WP-1B`); endpoints/tools/advanced hierarchy Deferred P1 (`OD-001`, `OD-022`) | Unit, Repo Same-Owner, DB Self-FK Isolation (Phase 2) | **Missing in SRS** |
| `FR-SUB-002` | P1 | Checklist items & completion state | `ChecklistService`, `/api/tasks/:id/checklist`, `createChecklist`/`updateChecklistItem` | Deferred P1 (`OD-001`) | Unit, API | **Missing in SRS** |
| `FR-SUB-003` | P1 | Parent-child ownership & lifecycle integrity | Immediate self-parent & same-owner checks (`OD-WP1B-02`); multi-level cycle/cascade/reparent rules (`OD-022`) | Immediate checks (`WP-1B`); advanced hierarchy Deferred P1 (`OD-001`) + Phase 2 | Repo Same-Owner (`WP-1B`), Isolation & Cascade Integration | **Missing in SRS** |

### 2.4 Scheduling, Reminders, Recurring Tasks (`SRS.md` §3.5)

| Req ID | Priority | Summary | Architecture / Design Component | Phase / WP | Verification Test Layer(s) | Acceptance Criteria in SRS? |
|---|---|---|---|---|---|---|
| `FR-SCHED-001` | P0 | Assign & update task due dates/scheduled times | `TaskService`, `createTask`/`updateTask`, `PATCH /api/tasks/:id` | Phase 1 (WP-1B, 1C, 1D, 1E) | Unit, API, Tool | **Missing in SRS** |
| `FR-SCHED-002` | P1 | Reminder creation & management | `ReminderService`, `/api/reminders*`, Reminder Agent; **Gap: no `cancelReminder` tool; scheduler `OD-019` open** | Deferred P1 (`OD-001`, `OD-014`, `OD-019`) | Deferred to P1 / Phase 2 | **Missing in SRS** |
| `FR-SCHED-003` | P1 | Recurring task definitions & occurrence generation | Recurrence service/schema; **Gap: `OD-019`, `OD-020` open** | Deferred P1 (`OD-001`, `OD-019`, `OD-020`) | Deferred to P1 / Phase 2 | **Missing in SRS** |
| `FR-SCHED-004` | P1 | Present upcoming schedule | `Planning Agent`, `/api/schedule`, `getSchedule` | Deferred P1 (`OD-001`) | Deferred to P1 | **Missing in SRS** |
| `FR-SCHED-005` | P0 | Interpret natural-language dates using explicit timezone | Server timezone context + date/time helper (`NFR-TIME-001`), Task/Planning context | Phase 1 (WP-1B, 1C, 1D) | Unit (timezone/DST/relative date parsing) | **Missing in SRS** |

### 2.5 Goals, Habits & Analytics (`SRS.md` §3.6 — Deferred P1 per `OD-001`)

| Req ID | Priority | Summary | Architecture / Design Component | Phase / Gap | Verification Test Layer(s) | Acceptance Criteria in SRS? |
|---|---|---|---|---|---|---|
| `FR-GOAL-001` | P1 | Create & update goals | `GoalService`, `/api/goals*`, `createGoal`/`updateGoal` (`OD-013`, `OD-015` open) | Deferred P1 (`OD-001`) | Deferred to P1 | **Missing in SRS** |
| `FR-GOAL-002` | P1 | Track goal progress | `GoalService`, `/api/goals/:id/progress`, `getGoalProgress` (`OD-015` open) | Deferred P1 (`OD-001`) | Deferred to P1 | **Missing in SRS** |
| `FR-HABIT-001` | P1 | Habit creation & logging | `HabitService`, `/api/habits*`, `createHabit`/`logHabit` (`OD-015` open) | Deferred P1 (`OD-001`) | Deferred to P1 | **Missing in SRS** |
| `FR-HABIT-002` | P1 | Habit history/progress | `HabitService`, `/api/habits/:id/history`, `getHabits` (`OD-015` open) | Deferred P1 (`OD-001`) | Deferred to P1 | **Missing in SRS** |
| `FR-ANALYTICS-001` | P1 | Productivity insights & completion reports | `AnalyticsService`, `/api/analytics/*`, Productivity Agent (`OD-015` open) | Deferred P1 (`OD-001`) | Deferred to P1 | **Missing in SRS** |

### 2.6 Traditional Mode (`SRS.md` §3.7 — P0)

| Req ID | Priority | Summary | Architecture / Design Component | Phase / WP | Verification Test Layer(s) | Acceptance Criteria in SRS? |
|---|---|---|---|---|---|---|
| `FR-TRAD-001` | P0 | Core task operations work without AI | REST `/api/tasks*` routes + `TaskService` independent of Model Factory | Phase 1 (WP-1C, 1E) + Phase 3 | API Contract (AI disabled/unavailable) | **Missing in SRS** |
| `FR-TRAD-002` | P0 | Traditional UI uses same business services as agent tools | `/api/tasks*` & `/api/chat` tools both call `TaskService` | Phase 1 (WP-1C, 1D, 1E) | Unit, API, Import-Boundary Lint | **Missing in SRS** |
| `FR-TRAD-003` | P0 | UI shows loading, empty, success, error states | Structured API envelopes `{data, meta}` / `{error}` (Phase 1); UI states (Phase 3) | Phase 1 (API envelopes) + Phase 3 | API Contract (Phase 1), Component Tests (Phase 3) | **Missing in SRS** |
| `FR-TRAD-004` | P0 | Agentic & Traditional changes reflect mutually | Shared `TaskService` + shared repository interface | Phase 1 (WP-1B, 1C, 1D, 1E) | Cross-mode API/Service Integration, Phase 3 E2E | **Missing in SRS** |

### 2.7 Agentic Mode & Conversations (`SRS.md` §3.8 — P0)

| Req ID | Priority | Summary | Architecture / Design Component | Phase 1 WP | Verification Test Layer(s) | Acceptance Criteria in SRS? |
|---|---|---|---|---|---|---|
| `FR-AGENT-001` | P0 | Accept chat request, resolve/auto-create conversation (`OD-017-02`) & stream LLM response | `POST /api/chat` (omitted/`null` `conversationId` auto-creates owned conversation, returns `X-Conversation-Id` + response metadata; preflights explicit `conversationId`), Orchestrator, Model Factory, Vercel AI SDK (`OD-009`) | WP-1D, 1E | API Contract (`chat-streaming.api.test.ts`), Streaming | **Missing in SRS** |
| `FR-AGENT-002` | P0 | Select only registered tools in permission context | Agent Registry, Tool Registry, Permission Manager | WP-1D | Unit (Permissions), Agent/Tool, Security Escalation | **Missing in SRS** |
| `FR-AGENT-003` | P0 | Validate tool arguments with Zod before execution | Tool Execution Engine + Zod tool/input schemas in `src/validation/` & `src/agent/tools/` (`OD-007`; `src/domain/` & `src/repositories/` remain Zod-free) | WP-1D | Unit (Zod), Agent/Tool | **Missing in SRS** |
| `FR-AGENT-004` | P0 | Tools call application services, never repositories | ESLint import boundaries (`OD-007`) + Tool Execution Engine | WP-1A, 1D | Static Import-Boundary Check, Agent/Tool | **Missing in SRS** |
| `FR-AGENT-005` | P0 | Tools use server-resolved identity injected by server | `IdentityResolver` (`OD-006`) -> `TrustedToolContext` (no `userId` in tool Zod schemas) | WP-1B, 1D | Unit (Schema inspection), Two-Owner Tool Isolation | **Missing in SRS** |
| `FR-AGENT-006` | P0 | Bounded multi-step tool execution (`OD-008`: 8 steps) | Orchestrator step/delegation/timeout limits (`OD-008`, `OD-009`) | WP-1D | Multi-Agent Orchestration, Limit/Cycle Tests | **Missing in SRS** |
| `FR-AGENT-007` | P0 | Communicate tool failures honestly | `ToolFailure` envelope -> Orchestrator -> Agent prompt/stream rules | WP-1D | Agent Honesty & Failure Tests | **Missing in SRS** |
| `FR-AGENT-008` | P0 | Configurable LLM provider/model | Provider-agnostic Model Factory (`OD-009`); **live selection blocked on `OD-010`** | WP-1D (factory + mock) | Unit (Factory config); Live smoke blocked on `OD-010` | **Missing in SRS** |
| `FR-AGENT-009` | P0 | Display tool execution status & summaries | Tool lifecycle stream events (`tool.started/completed/failed`) + Phase 3 UI cards | WP-1D (events) + Phase 3 | Streaming Tests (Phase 1), Component Tests (Phase 3) | **Missing in SRS** |
| `FR-AGENT-010` | P0 | Destructive actions require server-enforced confirmation (`OD-003`, `OD-017-05`) | `deleteTask` / `POST /api/tasks/:id/purge` (`202` -> `TASK_PURGE`) -> `ConfirmationService` (`OD-003`, `OD-008`: 10-min expiry, `expectedVersion` binding) -> `UnitOfWork` atomic `consumeAndConfirm` + mutation rollback & persisted `EXPIRED` (`C-2`, `C-7`) -> `GET /api/confirmations/:id`, `POST /api/confirmations/:id/{confirm,cancel}` | WP-1B, 1C, 1D, 1E | Confirmation Atomicity/Version-Binding/Replay/Persisted Expiry/Tamper/Ownership Tests (`conversations-and-confirmations.api.test.ts`, `chat-streaming.api.test.ts`) | **Missing in SRS** |
| `FR-AGENT-011` | P0 | Stop/cancel in-progress generation | `AbortSignal` propagation across `/api/chat`, Orchestrator, AI SDK stream | WP-1D, 1E | Streaming Cancellation Tests | **Missing in SRS** |
| `FR-AGENT-012` | P0 | Safe, understandable errors on model/provider failure | Error envelope mapper (`MODEL_UNAVAILABLE`, `INTERNAL`), safe logging | WP-1A, 1D, 1E | Unit, API Error Mapping, Streaming Error Tests | **Missing in SRS** |

### 2.8 Streaming & Transparency (`SRS.md` §3.10 — P0)

| Req ID | Priority | Summary | Architecture / Design Component | Phase / WP | Verification Test Layer(s) | Acceptance Criteria in SRS? |
|---|---|---|---|---|---|---|
| `FR-STREAM-001` | P0 | Stream LLM text progressively | Vercel AI SDK UI message stream (`OD-009`) | Phase 1 (WP-1D, 1E) | Streaming Tests | **Missing in SRS** |
| `FR-STREAM-002` | P0 | Stream agent lifecycle/activity updates | Typed versioned data events (`agent.started/progress/completed`) | Phase 1 (WP-1D, 1E) | Streaming & Orchestration Tests | **Missing in SRS** |
| `FR-STREAM-003` | P0 | Stream tool lifecycle events & summaries | Tool stream events (`tool.started/completed/failed`) | Phase 1 (WP-1D, 1E) | Streaming & Tool Tests | **Missing in SRS** |
| `FR-STREAM-004` | P0 | Preserve partial output on recoverable stream failure | Stream persistence checkpointing / abort handler in Orchestrator + `ConversationService` | Phase 1 (WP-1C, 1D) | Streaming Failure/Partial Persistence Tests | **Missing in SRS** |
| `FR-STREAM-005` | P0 | Prevent duplicate persisted messages/events on reconnect | `clientRequestId` / idempotency & message persistence correlation | Phase 1 (WP-1C, 1D, 1E) | Reconnect & Idempotency Tests | **Missing in SRS** |
| `FR-STREAM-006` | P0 | Do not delay stream output for animations | Frontend streaming container architecture (`PRD.md` §8.4) | Phase 3 | Phase 3 Component / Streaming UI Tests | **Missing in SRS** |
| `FR-STREAM-007` | P0 | Allow users to stop generation | Server `AbortSignal` (Phase 1) + Stop button (Phase 3) | Phase 1 (WP-1D, 1E) + Phase 3 | Streaming Cancel (Phase 1), UI Cancel (Phase 3) | **Missing in SRS** |

### 2.9 Conversation, Memory & Voice (`SRS.md` §3.11–3.12)

| Req ID | Priority | Summary | Architecture / Design Component | Phase / WP | Verification Test Layer(s) | Acceptance Criteria in SRS? |
|---|---|---|---|---|---|---|
| `FR-CONV-001` | P0 | Create & list conversations (`OD-017-02` auto-create on `/chat` when `null`/omitted) | `ConversationService`, `GET/POST /api/conversations`, `POST /api/chat` auto-create + `X-Conversation-Id` | Phase 1 (WP-1B, 1C, 1E) | Unit, API Contract (`conversations-and-confirmations.api.test.ts`, `chat-streaming.api.test.ts`) | **Missing in SRS** |
| `FR-CONV-002` | P0 | Retrieve conversation history | `ConversationService.getById`, `GET /api/conversations/:id` | Phase 1 (WP-1B, 1C, 1E) | Unit, API Contract | **Missing in SRS** |
| `FR-CONV-003` | P1 | Rename & delete conversations | `PATCH/DELETE /api/conversations/:id` | Deferred P1 (`OD-001`) | Deferred to P1 | **Missing in SRS** |
| `FR-CONV-004` | P0 | Persist user & assistant messages with structured tool parts | `Message` model (`parts` JSONB contract), `ConversationService` | Phase 1 (WP-1B, 1C, 1D) | Unit, Persistence Contract | **Missing in SRS** |
| `FR-CONV-005` | P0 | Keep conversations isolated from one another | `conversationId`-scoped context loading in Orchestrator | Phase 1 (WP-1C, 1D) | Cross-Conversation Isolation Tests | **Missing in SRS** |
| `FR-CONV-006` | P0 | Verify conversation ownership server-side | `IdentityResolver` (`OD-006`) + `ConversationRepository` owner check | Phase 1 (WP-1B, 1C, 1E) | Two-Owner Conversation Isolation Tests | **Missing in SRS** |
| `FR-CONV-007` | P0 | Bounded history/context windows (`OD-008`: 30 messages) | Context Manager windowing (`30` configurable limit per `OD-008`) | Phase 1 (WP-1D) | Unit (Context Window Bounds) | **Missing in SRS** |
| `FR-MEM-001` | P1 | Store/retrieve approved user memory/preferences | Memory Agent; **Gap: no Memory endpoints or tools defined yet (`OD-014`, `OD-016` open)** | Deferred P1 (`OD-001`) | Deferred to P1 | **Missing in SRS** |
| `FR-VOICE-001`–`004` | Later *(SRS unchanged; PO expanded to Phase 3D per `CF-08`)* | Speech input (`en-IN`, `hi-IN`, `mr-IN`, Hinglish/Minglish code-switching), auto-send OFF (`FR-VOICE-003`), TTS playback controls (`Play`/`Pause`/`Resume`/`Replay`/`Stop`), provider-neutral adapters & fallback | `FES-V1` §5.3 (`VoiceInputAdapter`, `VoiceOutputAdapter`, `AudioSessionManager`, `LanguageDetectionAdapter`, browser Web Speech + deterministic mock adapters; real external voice fidelity gated on **`OD-010`**) | **Phase 3D** *(Reconciled via `CF-08`; live external provider gated on `OD-010`)* | Phase 3D/3F Deterministic Mock Voice & Fallback Tests; Live Voice Eval Blocked on `OD-010` | **Missing in SRS** |

---

## 3. Non-Functional Requirements Traceability (`NFR-*`)

| Req ID | Summary | Architecture / Enforcement Mechanism | Target Phase(s) | Verification Test / Gate |
|---|---|---|---|---|
| `NFR-SEC-001` | Server-side ownership & authorization on every data access | `FailClosedIdentityResolver` (`OD-006`, server-injected priority, disabled dev headers, trusted test-only overrides), Repository/Service owner scoping, confirmation-protected `purge`, Phase 2 `FORCE RLS` + `app_runtime` (`NOBYPASSRLS`) + composite owner FKs (`OD-022`/`OD-023` approved, `WP-2C`/`2D`/`2E`/`2F`/`2G` verified) | Phase 1, 2, 4, 5 | Fail-closed, Forged-Identity & Isolation tests at Repo, Service, API, Tool, and `WP-2G` live DB (`app_runtime` direct SQL + service RLS suite) |
| `NFR-SEC-002` | Never expose API keys or server secrets | Env-name-only config validator, safe error/log redaction, secret-safe DB URL checks & `/api/ready` (`WP-2B`/`2F`/`2I` `redactTraceRecord` + `/api/ready` credential masking) | All Phases | Secret leakage scan, error/log review, `WP-2I` poisoned-URL failure test |
| `NFR-SEC-003` | Validate all external inputs and tool arguments | Zod schemas in `src/validation/` for API routes and tools (`OD-007`); pure TS domain invariants in `src/domain/`; DB `CHECK` constraints (`WP-2C`) | Phase 1+ | Unit (Zod in `src/validation/`), API validation, DB constraint, Security injection tests |
| `NFR-SEC-004` | Explicit server confirmation for destructive actions | `ConfirmationService` + `PendingAction` (10m expiry per `OD-008`, persisted `EXPIRED`, atomic confirm+mutation rollback) + `TASK_PURGE` confirmation guard & audit survival (`OD-022` approved, `WP-2C`/`2E`/`2H`) | Phase 1, 2, 3, 4 | Confirmation atomicity/replay/persisted-expiry/tamper/purge/E2E tests |
| `NFR-REL-001` | Atomic transactions for multi-step state changes | Phase 1: `InMemoryUnitOfWork` (`C-1`–`C-18`); Phase 2 (`WP-2F`, `ADR-017` implemented): `DrizzleUnitOfWork` per-frame `opMutex` single-active-leaf stack, `"ACTIVE" → "CLOSING" → "CLOSED"` in-flight op settlement, sequentialized `SAVEPOINT`s, lazy-bind-once `ownerId` + rollback restoration, dangling op rollback, broken-connection disposal (`client.release(true)`) | Phase 1, 2 | Phase 1 UoW suite + `WP-2F` nested/concurrent/quiescence/shutdown/owner-restoration offline & live PostgreSQL tests |
| `NFR-REL-002` | Idempotency for safe retries (`OD-017-03` & `C-WP2A-02` defer `idempotency_records` beyond Phase 2 P0) | `clientRequestId` partial unique index (`messages_client_req_idempotency_uq`, `WP-2C`/`WP-2D`/`WP-2E` implemented; concurrent stress `WP-2H`) + idempotent `complete`/`reopen` (`OD-WP1C-02`) + single-use confirmations with safe rollback retry (`C-7`) | Phase 1, 2 | Reconnect, `WP-2E` `clientRequestId` parity, `WP-2H` concurrent race, confirmation replay tests |
| `NFR-PERF-001` | Responsive ordinary task APIs (numeric targets `OD-028` open) | Targeted partial/composite PostgreSQL indexes (`WP-2C`), `EXPLAIN (ANALYZE, BUFFERS)` verification (`WP-2J` `0.048–1.756ms` server execution across 10 paths; remote pooler RTT measured), bounded pagination (Phase 1) | Phase 1, 2, 4 | `WP-2J` `query-plans-and-latency.test.ts` + Phase 4 perf tests once `OD-028` set |
| `NFR-STREAM-001` | Prompt first stream event & progressive rendering | Vercel AI SDK streaming (`OD-009`), **Option A direct `ai@7.1.5` `readUIMessageStream` / `parseJsonEventStream` client** (`EXEC-01`), decoupled animations | Phase 1, 3C, 3E, 4 | **Implemented & Verified (`Phase 3C`/`3F`):** `stream-client.test.ts` + `karya-qa.spec.ts` SSE streaming |
| `NFR-COST-001` | Bound agent steps, history, tokens, duration | Configurable limits (`OD-008`: 8 steps, 30 msgs) + token/timeout bounds | Phase 1, 4 | Orchestrator limit tests, cost evals |
| `NFR-OBS-001` | Structured metadata logging without leaking sensitive content | Structured logger + `agent_runs`/`tool_executions` pre-write redacted persistence (`OD-024` approved, `WP-2C`/`WP-2D`/`WP-2E` implemented via `DrizzleAgentRunRepository` + `redactTraceRecord`) | Phase 1, 2, 4 | Log inspection, trace redaction & correlation tests |
| `NFR-A11Y-001` | Keyboard nav, focus, semantics, reduced motion | Radix/shadcn UI, WCAG 2.2 AA (`OD-027`), ARIA-live politeness, `prefers-reduced-motion`, off-by-default sound & haptics (`CF-04`, `OD-026`) | Phase 3A–3F, 4 | **Verified PASS (`Phase 3F`/Remediation):** `@axe-core/playwright` (`0` violations across headless Chromium `5/5`, WebKit `5/5`, Firefox `5/5` `1280px`/`768px`/`375px` + `iPhone 14`/`Pixel 7` emulations), keyboard & reduced-motion E2E; physical Edge/Safari GUI/iOS/Android verification outstanding (proposed Phase 4 QA) |
| `NFR-UX-001` | Responsive mobile/tablet/desktop without overflow | Mobile-first layouts, adaptive dock/rail/sidebar, `>= 44×44px` touch targets, async splitting (`GSAP`, `LazyMotion`, `Toaster`, `QuickCreate`, `FloatingPanel`, `cmdk`, `Lenis`, `Three.js`) | Phase 3A–3F, 4 | **PASS (`OD-027` `APPROVED`):** `0` overflow across headless Chromium/WebKit/Firefox + emulated mobile; initial JS gzip reduced `-89.0 KB` to **`270.5 KB` total** on `/` (`270.8 KB` on `/today`) = `170.1 KB` framework/polyfills + **`100.4 KB` app/vendor** (`<= 110 KB` app/vendor & `<= 280 KB` total approved; historical `160 KB` total superseded; `PHASE_3_PERFORMANCE_REMEDIATION_REPORT.md`) |
| `NFR-TIME-001` | Consistent timestamps & explicit timezone context | `TIMESTAMPTZ` / ISO 8601 + explicit timezone in `TrustedToolContext` + IANA boundary queries (`WP-2C`/`WP-2D`/`WP-2E` `DrizzleTaskRepository` DST-aware parity) | Phase 1, 2, 3 | Timezone/DST boundary & parity tests |
| `NFR-MAINT-001` | Strict TypeScript, typed contracts, lint, format, tests | `OD-007` (TS strict, Vitest, ESLint import boundaries permitting DB packages **only** in `src/repositories/drizzle/**` per `WP-2B`, Prettier allowlist) | Phase 1+ | Static CI checks + test suites |
| `NFR-TEST-001` | Default tests must not require live model or paid API | Mock Model Factory (`OD-009`) + In-memory repos (`npm run check`) separated from isolated PostgreSQL `npm run test:db` (`WP-2B`–`WP-2I` Phase 1 HTTP/Streaming/Trace PG regression + offline failure injection) | Phase 1+ | CI default suite verification (`46` files) + live PostgreSQL DB suite (`6` files) |

---

## 4. Unnumbered Approved Capabilities & Traceability Gaps Identified

The following items appear in approved specification documents (`PRD.md`, `SRS.md` prose, `API_SPECIFICATION.md`, `AGENT_TOOL_CATALOGUE.md`) **without formal `FR-*` IDs in `SRS.md`**, and are tracked here so nothing is lost:

| Gap ID | Capability | Source Location | Phase Assignment & Current Status |
|---|---|---|---|
| `GAP-RTM-01` | **Trash & Restore + Permanent Purge** | `PRD.md` §6.1; `SRS.md` §3.1 prose; `OD-003`; `OD-017-05` | **Phase 1 P0 (`OD-017-05` Approved):** `DELETE /api/tasks/:id` soft-deletes to Trash; `POST /api/tasks/:id/restore` restores; `POST /api/tasks/:id/purge` returns `202` initiating single-use `TASK_PURGE` confirmation (executed only via `POST /api/confirmations/:id/confirm` with Trash precondition `deletedAt !== null`). |
| `GAP-RTM-02` | **Completed-Task History** | `PRD.md` §6.1; `SRS.md` §3.1 prose | **Phase 1 P0** via `FR-VIEW-001` ("Completed Tasks" view) & `FR-TASK-007` filtering by `status = COMPLETED`. |
| `GAP-RTM-03` | **Confirmation Read / Confirm / Cancel Endpoints** | `API_SPECIFICATION.md` §3.7; `MULTI_AGENT_ARCHITECTURE.md` §10; `OD-017-05` | **Phase 1 P0 (`OD-017-05` Approved):** `GET /api/confirmations/:id` (owner-scoped status inspection), `POST /api/confirmations/:id/confirm`, and `POST /api/confirmations/:id/cancel` (implements `FR-AGENT-010`, `NFR-SEC-004`). Lacks standalone `FR-CONF-*` IDs in `SRS.md` and explicit SRS acceptance criteria. |
| `GAP-RTM-04` | **Health & Readiness Endpoints (`/api/health`, `/api/ready`)** | `API_SPECIFICATION.md` §3.1; `OD-017-01` | **Phase 1 P0 + Phase 2 `WP-2F` Ready Probe:** `GET /api/health` (liveness); `GET /api/ready` preserves Phase 1 contract in `STORAGE_MODE=memory` and performs bounded `SELECT 1` + `>= 15` version + `app_runtime` role check in `STORAGE_MODE=postgres`. Lacks an `FR-*` ID in `SRS.md`. |
| `GAP-RTM-05` | **Initial 7 Foundation Tools + Approved P0 Helpers** (`createTask`, `getAllTasks`, `getTaskById`, `updateTask`, `deleteTask`, `completeTask`, `getPendingTasks`, `reopenTask`, `restoreTask`, `updateTaskPriority`) | `SRS.md` §3.9; `AGENT_TOOL_CATALOGUE.md` §4; `OD-013` Option A; `OD-WP1D-02` | **Phase 1 P0 (`WP-1D` Approved 2026-12-16):** `reopenTask` & `restoreTask` added for Task Agent alongside initial 7 tools (`FR-TASK-004`, `OD-003`); `updateTaskPriority` (`priority` + optional `expectedVersion` only) exclusively for Priority Agent (`OD-013`); `deleteTask` returns `ToolSuccess<{ status: "confirmation_required", ... }>` (`CR-04`). |
| `GAP-RTM-06` | **8 Specialized Agents Beyond Task Agent** (Planning, Priority, Reminder, Productivity, Habit, Research, Memory) | `PRD.md` §6.6; `MULTI_AGENT_ARCHITECTURE.md` §4; `OD-001`, `OD-009` | **Phase 1 Framework P0** (`WP-1D` registers all 8 roles, routing, least-privilege permissions, and boundaries). P1 domain tools/services remain deferred per `OD-001`. **Phase 3C (`EXEC-03` Verified):** Replaced stale `"Nudge"` label in `src/agent/agents/agent-registry.ts` with `"Karya"` (`CF-01`; verified in `agentic-workspace.test.tsx`). |
| `GAP-RTM-07` | **Missing SRS Acceptance Criteria (`FR-VIEW-*` to `FR-VOICE-*`, `NFR-*`)** | `SRS.md` §3.2–3.12, §4 | Documented gap: SRS only lists acceptance evidence for `FR-TASK-001`–`010`. Acceptance criteria should be verified during Phase 1 API/test plan review without altering approved PRD/SRS scope. |
