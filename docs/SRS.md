# Software Requirements Specification (SRS)
## TO-DO — AI-Powered Productivity & Agentic Task Management Platform

**Version:** 1.0 consolidated baseline  
**Status:** Requirements baseline for detailed engineering review  
**Audience:** Product Owner, Antigravity, developers, QA

---

## 1. Purpose and conventions

This SRS translates the approved PRD into testable software requirements. Requirement IDs are stable references for implementation, tests, and traceability. A requirement is **approved at product level** unless explicitly marked **TBD**. TBD items must be resolved before the affected implementation begins.

Priority:
- **P0:** required for the core product baseline.
- **P1:** approved product scope, sequenced after core capability or as specified by roadmap.
- **Later:** intentionally deferred.

The application has Traditional and Agentic modes sharing services and data.

## 2. System context

The system consists of:
- Responsive web client built with Next.js App Router, React, TypeScript, Tailwind, and shadcn/ui.
- Server-side Next.js API routes.
- Shared application services and repositories.
- Supabase PostgreSQL accessed through Drizzle ORM.
- AI orchestration integrated through Vercel AI SDK.
- Configurable LLM provider/model (not yet selected).
- Agent/tool execution, permission, confirmation, streaming, context, and memory components.

The frontend must not access the database directly. Agents must not access repositories or the database directly.

## 3. Functional requirements

### 3.1 Task management

| ID | Requirement | Priority | Acceptance evidence |
|---|---|---:|---|
| FR-TASK-001 | The system shall allow a user to create a task with a title. | P0 | Service/API test creates and retrieves task |
| FR-TASK-002 | The system shall allow task description to be added or edited. | P0 | Validation and update tests |
| FR-TASK-003 | The system shall allow tasks to be updated. | P0 | Update tests verify persisted fields |
| FR-TASK-004 | The system shall allow tasks to be completed and reopened where supported. | P0 | State transition tests |
| FR-TASK-005 | The system shall allow task deletion through an authorized application flow. | P0 | Direct and agent deletion safety tests |
| FR-TASK-006 | The system shall retrieve task details by identifier with ownership checks. | P0 | Owner and foreign-ID tests |
| FR-TASK-007 | The system shall list tasks with supported filters and sorting. | P0 | Query tests |
| FR-TASK-008 | The system shall represent due dates and overdue state. | P0 | Time-zone and boundary tests |
| FR-TASK-009 | The system shall support Low, Medium, High, and Urgent priorities. | P0 | Enum, validation, persistence tests |
| FR-TASK-010 | All task reads and writes shall be scoped to the server-resolved owner. | P0 | Two-owner isolation tests |

Additional approved task capabilities:
- Projects, categories, tags.
- Subtasks and checklists.
- Recurring tasks.
- Search, bulk operations.
- Trash and restore.
- Completed task history.

Detailed acceptance criteria, field semantics, and state transitions for these extensions must be specified before their implementation.

### 3.2 Navigation and views

| ID | Requirement | Priority |
|---|---|---:|
| FR-VIEW-001 | Provide Dashboard, Inbox, Today, Upcoming, All Tasks, and Completed Tasks views. | P0 |
| FR-VIEW-002 | Support List, Kanban, and Calendar task views. | P1 |
| FR-VIEW-003 | Provide search, filter, and sort interactions. | P0 |
| FR-VIEW-004 | Provide bulk task operations where permitted. | P1 |

### 3.3 Projects and organization

| ID | Requirement | Priority |
|---|---|---:|
| FR-PROJ-001 | Create, view, update, and archive projects. | P1 |
| FR-PROJ-002 | Organize tasks into projects. | P1 |
| FR-ORG-001 | Support categories and tags. | P1 |
| FR-ORG-002 | Search and filter tasks/projects using supported metadata. | P1 |

### 3.4 Subtasks and checklists

| ID | Requirement | Priority |
|---|---|---:|
| FR-SUB-001 | Support subtasks associated with a parent task. | P1 |
| FR-SUB-002 | Support checklist items and completion state. | P1 |
| FR-SUB-003 | Preserve parent-child ownership and lifecycle integrity. | P1 |

### 3.5 Scheduling, reminders, recurring tasks

| ID | Requirement | Priority |
|---|---|---:|
| FR-SCHED-001 | Assign and update task due dates/scheduled times. | P0 |
| FR-SCHED-002 | Support reminder creation and management. | P1 |
| FR-SCHED-003 | Support recurring task definitions and occurrence generation. | P1 |
| FR-SCHED-004 | Present an upcoming schedule. | P1 |
| FR-SCHED-005 | Interpret natural-language dates using an explicit timezone context. | P0 |

The scheduler/job runner technology is TBD. It must provide durable execution, retries, idempotency, and observability; do not rely on a short-lived HTTP request as a scheduler.

### 3.6 Goals, habits, analytics

| ID | Requirement | Priority |
|---|---|---:|
| FR-GOAL-001 | Allow users to create and update goals. | P1 |
| FR-GOAL-002 | Track goal progress. | P1 |
| FR-HABIT-001 | Allow habit creation and habit logging. | P1 |
| FR-HABIT-002 | Present habit history/progress. | P1 |
| FR-ANALYTICS-001 | Provide productivity insights and task completion reports. | P1 |

Metric formulas, streak semantics, and reporting periods are TBD and must be defined before implementation.

### 3.7 Traditional mode

| ID | Requirement | Priority |
|---|---|---:|
| FR-TRAD-001 | All core task operations shall be available without AI. | P0 |
| FR-TRAD-002 | Traditional UI operations shall use the same business services as agent tools. | P0 |
| FR-TRAD-003 | The UI shall show loading, empty, success, and error states. | P0 |
| FR-TRAD-004 | Changes made in Agentic Mode shall be reflected in Traditional Mode and vice versa. | P0 |

### 3.8 Agentic mode and conversations

| ID | Requirement | Priority |
|---|---|---:|
| FR-AGENT-001 | The server shall accept a user chat request and stream an LLM response. | P0 |
| FR-AGENT-002 | The agent shall select only registered tools available in its permission context. | P0 |
| FR-AGENT-003 | Tool arguments shall be validated with Zod before execution. | P0 |
| FR-AGENT-004 | Tool execution shall call application service methods, not repositories directly. | P0 |
| FR-AGENT-005 | Tool execution shall use server-resolved identity injected by the server. | P0 |
| FR-AGENT-006 | The agent shall support bounded multi-step tool execution. | P0 |
| FR-AGENT-007 | The agent shall communicate tool failures honestly. | P0 |
| FR-AGENT-008 | The LLM provider/model shall be selected through configuration. | P0 |
| FR-AGENT-009 | The UI shall display tool execution status and useful result summaries. | P0 |
| FR-AGENT-010 | Destructive actions shall require explicit user confirmation enforced server-side. | P0 |
| FR-AGENT-011 | The system shall support stop/cancel of an in-progress generation where technically supported. | P0 |
| FR-AGENT-012 | Model/provider failures shall produce safe, understandable errors. | P0 |

The approved product direction is multi-agent. The role catalogue is Task, Planning, Priority, Reminder, Productivity, Habit, Research, and Memory Agents, coordinated by a main orchestrator. The precise contracts are defined in `MULTI_AGENT_ARCHITECTURE.md`.

### 3.9 Agent tool requirements

The initial seven task tools form the foundation:
- `createTask`
- `getAllTasks`
- `getTaskById`
- `updateTask`
- `deleteTask`
- `completeTask`
- `getPendingTasks`

Tool naming in code may use the project’s chosen casing convention, but public catalogue names and IDs must be consistent. `deleteTask` must create a pending confirmation; it must not directly delete.

The extended tool catalogue includes project, category, subtask, checklist, scheduling, reminder, habit, goal, search, and analytics tools. See `AGENT_TOOL_CATALOGUE.md`.

### 3.10 Streaming and transparency

| ID | Requirement | Priority |
|---|---|---:|
| FR-STREAM-001 | Stream LLM text progressively. | P0 |
| FR-STREAM-002 | Stream agent lifecycle/activity updates. | P0 |
| FR-STREAM-003 | Stream tool lifecycle events and concise result summaries. | P0 |
| FR-STREAM-004 | Preserve partial output on recoverable stream failure. | P0 |
| FR-STREAM-005 | Prevent duplicate persisted messages/events on reconnect. | P0 |
| FR-STREAM-006 | Do not delay stream output for animations. | P0 |
| FR-STREAM-007 | Allow users to stop generation. | P0 |

### 3.11 Conversation and memory

| ID | Requirement | Priority |
|---|---|---:|
| FR-CONV-001 | Create and list conversations. | P0 |
| FR-CONV-002 | Retrieve conversation history. | P0 |
| FR-CONV-003 | Rename and delete conversations. | P1 |
| FR-CONV-004 | Persist user and assistant messages, including structured tool parts. | P0 |
| FR-CONV-005 | Keep conversations isolated from one another. | P0 |
| FR-CONV-006 | Verify conversation ownership server-side. | P0 |
| FR-CONV-007 | Support bounded history/context windows. | P0 |
| FR-MEM-001 | Store/retrieve approved user preferences/context with explicit ownership and controls. | P1 |

Memory behavior, retention, deletion, and user controls require a detailed policy before implementation.

### 3.12 Voice (later)

| ID | Requirement | Priority |
|---|---|---:|
| FR-VOICE-001 | Support speech input through browser speech recognition where supported. | Later |
| FR-VOICE-002 | Support English-India and Hindi-India locale options. | Later |
| FR-VOICE-003 | Keep auto-send disabled by default. | Later |
| FR-VOICE-004 | Provide optional speech synthesis and unsupported-browser fallback. | Later |

## 4. Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-SEC-001 | Enforce ownership and authorization server-side on every data access. |
| NFR-SEC-002 | Never expose API keys or server secrets to browser code or logs. |
| NFR-SEC-003 | Validate all external inputs and tool arguments. |
| NFR-SEC-004 | Require explicit confirmation for destructive agent actions. |
| NFR-REL-001 | Use atomic transactions for multi-step state changes where required. |
| NFR-REL-002 | Make retries safe through idempotency where duplicate execution is possible. |
| NFR-PERF-001 | Keep ordinary task API operations responsive; establish measured budgets before release. |
| NFR-STREAM-001 | Send the first stream event promptly and render chunks as received. |
| NFR-COST-001 | Bound agent steps, history, output tokens, and request duration. |
| NFR-OBS-001 | Record request/agent/tool lifecycle metadata without leaking secrets or sensitive content. |
| NFR-A11Y-001 | Support keyboard navigation, visible focus, semantic controls, and reduced motion. |
| NFR-UX-001 | Support mobile, tablet, desktop, and large screens without horizontal overflow. |
| NFR-TIME-001 | Store timestamps consistently and interpret date/time with explicit timezone context. |
| NFR-MAINT-001 | Use strict TypeScript, typed contracts, linting, formatting, and automated tests. |
| NFR-TEST-001 | Default tests must not require a live model or paid external API. |

Exact numeric latency, availability, evaluation pass-rate, and load targets remain TBD and must be agreed before release gates.

## 5. Data ownership and identity requirements

- Identity is resolved by trusted server code.
- No client or model-provided `userId` is trusted.
- Every task, project, conversation, memory item, and other user-owned record must be scoped to its owner.
- Authentication is deferred, but the ownership boundary must be designed now.
- A local development identity mechanism must be explicitly local-only.
- Production multi-user access is prohibited until authentication and isolation controls are implemented and verified.

## 6. Error behavior

Use a consistent error envelope, for example:
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request could not be processed.",
    "details": {}
  }
}
```

Suggested stable codes:
- `VALIDATION_ERROR`
- `NOT_FOUND` (including foreign-owned resources, to avoid disclosure)
- `CONFLICT`
- `UNAUTHORIZED`
- `FORBIDDEN`
- `RATE_LIMITED`
- `MODEL_UNAVAILABLE`
- `TOOL_FAILED`
- `CONFIRMATION_REQUIRED`
- `INTERNAL`

Do not expose stack traces, secret values, provider response internals, or sensitive record contents in client errors.

## 7. API requirements

The API specification is maintained in `API_SPECIFICATION.md`. At a minimum, define contracts for:
- Health/readiness.
- Task CRUD and completion.
- Project/category/tag operations.
- Subtasks/checklists.
- Chat streaming.
- Conversations.
- Confirm/cancel actions.
- Scheduling/reminders.
- Goals/habits.
- Search and analytics.

The final endpoint list must follow approved phase scope and avoid implementing endpoints before their phase.

## 8. Database requirements

The database design is maintained in `DATABASE_DESIGN.md`. Use Supabase PostgreSQL, Drizzle ORM, and Drizzle Kit migrations. The exact schema is not frozen until database design review and Product Owner approval.

Separate Supabase projects/databases are required for:
- Local development.
- Staging/preview.
- Production.

Local app/tooling runs locally; Supabase is the database service. Do not reuse the local database for production. Redis/Celery are not part of the currently approved TO-DO stack; do not introduce them without a decision.

## 9. Testing requirements

See `TESTING_STRATEGY.md`. Required coverage includes:
- Unit tests for services, validators, permissions, and pure helpers.
- API contract tests.
- Repository/database integration tests.
- Agent/tool tests using mocked models.
- Streaming tests.
- Multi-agent orchestration tests.
- Isolation tests.
- Confirmation and replay tests.
- Prompt-injection and honesty tests.
- Frontend component, accessibility, and end-to-end tests in the frontend phase.
- Manual live-model smoke tests only as a separate opt-in suite.

## 10. Traceability and change control

Every requirement ID must map to:
- Design component/document.
- Implementation module or API.
- Automated test(s).
- Phase and acceptance evidence.

Antigravity must not remove or weaken a requirement without a recorded change proposal and Product Owner approval.

## 11. Unresolved requirements

Before implementation of the affected capability, finalize:
- LLM provider/model.
- Multi-agent communication and concurrency policy.
- Exact tool schemas and permission matrix.
- Scheduler/background execution architecture.
- Detailed database fields, indexes, retention, and row-level security approach.
- Memory policy and user controls.
- Analytics formulas and goal/habit semantics.
- Authentication and session provider for later phase.
- Numeric performance and AI evaluation targets.
- Final UI screen flows, design tokens, and approved references.
