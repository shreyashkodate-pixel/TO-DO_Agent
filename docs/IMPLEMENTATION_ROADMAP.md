# Implementation Roadmap
## TO-DO — Gated Delivery Plan for Antigravity

**Version:** 1.0 proposed roadmap based on approved decisions  
**Status:** Planning baseline; each phase requires explicit Product Owner approval  
**Execution environment:** Google Antigravity (coding agent)

---

## 1. Non-negotiable delivery rules

1. Work on one approved phase at a time.
2. Before starting a phase or substantial task, Antigravity must present a plan and wait for approval.
3. Do not start the next phase until the current phase acceptance criteria are met and the Product Owner signs off.
4. Keep backend, database, and frontend implementation in separate major phases.
5. Backend is implemented first.
6. Database implementation is second.
7. Frontend implementation is third.
8. Design references and design tokens must be approved before frontend implementation.
9. Authentication remains deferred to a later phase.
10. Do not silently modify approved requirements or architecture.
11. Preserve evidence: tests, reports, migration status, and known limitations.
12. Do not claim completion without verifiable evidence.

## 2. Phase overview

| Phase | Name | Implementation boundary | Exit gate |
|---|---|---|---|
| 0 | Requirements & Architecture Foundation | Documentation, contracts, repo standards; no product feature implementation | Product Owner approves baseline |
| 1 | Backend Development | Services, APIs, orchestrator, agents, tools, streaming, backend tests; persistence behind contracts/mocks | Backend sign-off |
| 2 | Database Development | Supabase PostgreSQL, Drizzle, schema, migrations, repositories, persistence integration | Database sign-off |
| 3 | Frontend Development | Traditional UI, Agentic UI, responsive design, animation, sound/haptics | Frontend sign-off |
| 4 | System Integration & Release Validation | Full-stack E2E, security, performance, accessibility, operational readiness | Release candidate approval |
| 5 | Authentication & Production Deployment (later) | Real authentication, production deployment and hardening | Separate plan and approval |

The user explicitly requested three separate core implementation phases: Backend, Database, and Frontend. Phase 0 is planning; Phase 4 is system-level validation; Phase 5 is later auth/deployment. These do not merge the three implementation phases.

## 3. Phase 0 — Requirements & Architecture Foundation

### Goal
Convert the approved product baseline into an implementation-ready and internally consistent specification.

### Work packages
1. Review and approve PRD.
2. Review and approve SRS with stable requirement IDs.
3. Approve system/TDD architecture.
4. Approve multi-agent architecture and agent boundaries.
5. Approve tool catalogue and permission matrix.
6. Approve API contracts.
7. Approve conceptual and physical database design/ERD before DB phase.
8. Approve security architecture and threat model.
9. Approve testing strategy and phase acceptance criteria.
10. Approve UI/UX references, design system direction, and design tokens (design work can be prepared now; frontend coding remains later).
11. Create requirements traceability matrix.
12. Create ADR register for material technical decisions.
13. Establish repository structure, coding-agent instructions, lint/typecheck/test conventions, and CI plan.

### Exit criteria
- Eight core documents reviewed: PRD, SRS, multi-agent architecture, tool catalogue, API specification, database design, testing strategy, roadmap.
- No unresolved P0 contradiction.
- Open decisions explicitly listed with owner and due phase.
- Product Owner approves Phase 0.
- No backend, database, or frontend feature implementation has started without approval.

## 4. Phase 1 — Backend Development

### Goal
Implement the application’s server-side behavior and agent capabilities against stable interfaces, without beginning database or frontend implementation.

### Scope
A. Backend foundation
- Next.js server-side API route architecture.
- TypeScript strict, Zod validation, structured errors, logging.
- Layer boundaries and import restrictions.
- Environment configuration validation (names and requirements only; never expose values).
- Shared service/repository interfaces.
- Request context and server-side identity abstraction.
- Mock/in-memory repository adapters for deterministic development until Phase 2 integration.

B. Business services
- Task service and core task lifecycle.
- Project/category/tag service contracts and implementation as scoped.
- Subtask/checklist service contracts and implementation as scoped.
- Scheduling/reminder domain contracts.
- Goal/habit/analytics service contracts and implementation as scoped.
- Shared business logic used by both API routes and agent tools.

C. AI and agents
- Configurable provider factory (provider/model selection remains open).
- Vercel AI SDK integration.
- Main orchestrator.
- Agent registry.
- Specialized agent modules: Task, Planning, Priority, Reminder, Productivity, Habit, Research, Memory.
- Permission manager and tool registry.
- Execution engine and context manager.
- Tool catalogue implementation for the approved phase scope.
- Streaming text, agent activity, and tool lifecycle.
- Step, token, context, timeout, and delegation limits.
- Cancellation and partial failure handling.

D. Safety
- Server-side owner context.
- Tool argument validation.
- Least-privilege permissions.
- Pending-action/confirmation service contract and execution logic.
- Destructive action confirmation flow at backend contract/service level.
- Prompt injection defenses in tool/data handling.
- Honest success/failure reporting.
- Safe logging and error mapping.

E. Backend tests
- Unit tests with mocked repositories.
- API contract tests.
- Agent/tool tests with mocked model.
- Permission and confirmation tests.
- Streaming tests.
- Ownership tests using multiple synthetic owner IDs.
- Multi-agent routing/handoff/limit tests.

### Database boundary during Phase 1
The backend must be developed against repository interfaces and deterministic test doubles. Database schema/repository implementation and Supabase integration are delivered in Phase 2. Do not create a hidden parallel database implementation or claim full persistence before Phase 2.

### Frontend boundary during Phase 1
No production frontend UI implementation. API and streaming contracts may be tested with HTTP/client test harnesses, but the frontend phase remains closed.

### Exit criteria
- Backend service and API contracts implemented for approved backend scope.
- Orchestrator and specialized agent framework implemented to approved design.
- Tool permissions and validation enforced server-side.
- Destructive actions cannot execute without user confirmation.
- Streaming behavior verified.
- All required deterministic tests and static checks pass.
- No direct agent-to-database/repository access.
- Open provider/model decision resolved before live provider integration.
- Backend phase report submitted and Product Owner signs off.

## 5. Phase 2 — Database Development

### Goal
Implement durable persistence and integrate it with the already-approved backend service/repository contracts.

### Scope
- Dedicated Supabase projects/databases for local development, staging/preview, and production.
- Drizzle ORM and Drizzle Kit configuration.
- Approved schema and migrations.
- Tasks, projects, categories, tags, subtasks/checklists.
- Conversation and message persistence.
- Agent run and tool execution trace persistence.
- Pending actions/confirmations.
- Scheduling/reminder data.
- Goals, habits, and logs as scoped.
- Memory records with approved policy.
- Indexes, constraints, foreign keys, transactions.
- Owner isolation and database permission strategy.
- Repository implementation and backend persistence integration.
- PostgreSQL integration tests.
- Migration and recovery documentation.

### Exit criteria
- Schema/ERD matches approved database design.
- Migrations apply cleanly to isolated development/test databases.
- Repositories satisfy backend contracts.
- PostgreSQL integration tests pass.
- Ownership and cross-entity integrity tests pass.
- Confirmation/idempotency/transaction behavior verified.
- Environment separation validated without exposing secrets.
- Database phase report submitted and Product Owner signs off.

## 6. Phase 3 — Frontend Development

### Entry conditions
- Phase 1 backend signed off.
- Phase 2 database signed off.
- UI/UX references, design system, and design tokens explicitly approved.
- API and streaming contracts frozen for the frontend scope.

### Goal
Deliver the polished responsive application for Traditional and Agentic modes.

### Scope
A. Foundation
- Next.js App Router frontend structure.
- Tailwind and shadcn/ui.
- Approved typography, colors, spacing, tokens.
- Lucide React icons.
- Accessible shared components and state patterns.

B. Traditional Mode
- Dashboard.
- Inbox, Today, Upcoming, All Tasks, Completed.
- Task creation/edit/detail.
- Projects, categories, tags.
- Subtasks and checklists.
- List, Kanban, Calendar.
- Search, filters, sorting, bulk operations.
- Goals, habits, analytics as supported by backend.

C. Agentic Mode
- Chat interface.
- Conversation history/sidebar.
- Progressive LLM text streaming.
- Agent activity visualization.
- Tool execution cards.
- Confirmation cards.
- Stop/retry/error handling.
- Partial output and reconnect behavior.
- Shared task data refresh after successful agent mutation.

D. Motion and interaction
- GSAP, GSAP Flip, CustomEase.
- Lenis smooth scrolling.
- Framer Motion component interactions.
- CSS transitions for lightweight states.
- macOS Dock-like fluid expansion language, original product styling.
- Do not animate every token or delay streaming.
- Pause auto-scroll when user scrolls upward.
- Respect `prefers-reduced-motion`.

E. Sound/haptics
- Optional sound effects using Web Audio API.
- Optional Vibration API where supported.
- Independent settings and platform-aware fallback.

F. Responsive/accessibility
- Mobile-first dedicated layouts and bottom navigation.
- Adaptive tablet layout.
- Desktop sidebar/split workspace where appropriate.
- Keyboard, mouse, touch.
- Visible focus and semantic controls.
- No hover-only behavior.
- No horizontal overflow.

### Exit criteria
- All approved frontend flows integrated with backend APIs.
- Traditional and Agentic modes show consistent shared state.
- Streaming, tool, and confirmation UI behave correctly.
- Responsive, accessibility, and reduced-motion checks pass.
- Component and E2E tests pass.
- Visual audit completed against approved references/tokens.
- Frontend phase report submitted and Product Owner signs off.

## 7. Phase 4 — System Integration & Release Validation

- Full end-to-end testing across client, APIs, services, agents, and PostgreSQL.
- Security threat-model verification.
- Cross-owner and cross-conversation isolation.
- Prompt injection and tool authorization tests.
- Confirmation replay/expiry tests.
- Performance and cost tests against approved targets.
- Browser/device compatibility.
- Accessibility and visual QA.
- Backup/restore and operational readiness appropriate to release.
- Defect triage and release notes.
- Product Owner release-candidate approval.

## 8. Phase 5 — Authentication & Production Deployment (later)

Authentication was explicitly deferred. Plan separately before starting:
- Authentication provider and session architecture.
- Registration/login/password reset if required.
- Session security and CSRF/origin strategy.
- Real server-side user resolution.
- User isolation revalidation with real accounts.
- Rate limiting.
- Production secrets and environment separation.
- Vercel deployment and Supabase production database.
- Runtime connection pooling and migration connection strategy.
- Function execution limits for agent runs.
- Durable scheduling/worker strategy.
- Monitoring, audit logs, backups, restore tests, incident response.
- Production launch checklist.

## 9. Phase change protocol for Antigravity

At the start of every phase:
1. State the phase and objective.
2. Inspect current repository state without exposing secrets.
3. Identify dependencies and current blockers.
4. Present a task-by-task implementation plan.
5. List files/modules likely to change.
6. List tests and acceptance evidence.
7. Wait for explicit Product Owner approval.

During execution:
- Work only within approved scope.
- Keep progress and decisions documented.
- Do not silently expand scope.
- Do not read, print, inspect, or expose `.env` files or secret values.
- Use configuration variable names and presence checks only.
- Stop and ask when an unresolved decision blocks safe implementation.

At completion:
- Run relevant checks.
- Report changed files, behavior, tests, failures, risks, and remaining work.
- Map evidence to acceptance criteria.
- Recommend PASS / PASS WITH CONDITIONS / FAIL.
- Stop and wait for Product Owner approval before next phase.

## 10. Project-wide security and secret handling rule

**Mandatory:** Never read, print, inspect, or expose `.env` files or their secret values during audits or development. Inspect configuration code and environment-variable names/requirements only. Use presence/validity checks without revealing values. Never ask the Product Owner to paste secrets.

## 11. Progress tracking template

For each work package track:
- ID.
- Requirement IDs.
- Description.
- Dependencies.
- Status: NOT STARTED / IN PROGRESS / BLOCKED / DONE.
- Owner.
- Tests/evidence.
- Risks.
- Product Owner approval.

Do not mark a task DONE merely because code exists; acceptance evidence is required.

## 12. Current project status

- Product requirements and architecture direction have been discussed and approved at product level.
- This document set formalizes those decisions for Antigravity.
- No implementation completion is asserted by these documents.
- Exact technical decisions listed as open remain open until explicitly approved.
