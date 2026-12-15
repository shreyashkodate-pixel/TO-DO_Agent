# Project Understanding Report — TO-DO

**Prepared by:** Principal Software Architect & Technical Lead  
**Date:** 2026-12-15  
**Basis:** Complete review of `README.md` and all 9 files in `/docs/` (`DOCUMENT_INDEX.md`, `PRD.md`, `SRS.md`, `MULTI_AGENT_ARCHITECTURE.md`, `AGENT_TOOL_CATALOGUE.md`, `API_SPECIFICATION.md`, `DATABASE_DESIGN.md`, `TESTING_STRATEGY.md`, `IMPLEMENTATION_ROADMAP.md`) plus repository inspection.

---

## 1. Executive Summary

**TO-DO** (context: `TO-DO (SHREYZ)`) is a planned, AI-powered productivity and task management platform built as a Next.js App Router full-stack TypeScript application. Its defining architectural requirement is **dual-mode parity**:

- **Traditional Mode:** A complete, reliable, non-AI productivity workspace (tasks, views, projects, categories, tags, subtasks, checklists, planning, reminders, goals, habits, and analytics) that works fully even when no LLM or network model call is available.
- **Agentic Mode:** A conversational multi-agent AI assistant coordinated by a server-side Main Orchestrator and eight specialized agents that inspect data and execute actions exclusively through validated, permission-checked tools backed by the **exact same application services and data** as Traditional Mode.

At present, **no application code, dependencies, configuration, or database schemas exist**. The repository contains only the planning and engineering documentation baseline.

---

## 2. Core Architectural & Governance Mandates

The following rules are non-negotiable across all phases:

1. **Three Separate Implementation Phases (Strict Order):**
   - **Phase 1:** Backend Development (services, API routes, orchestrator, agents, tools, streaming, deterministic tests against repository interfaces and in-memory/mock adapters).
   - **Phase 2:** Database Development (Supabase PostgreSQL, Drizzle ORM, Drizzle Kit migrations, repositories, PostgreSQL integration tests).
   - **Phase 3:** Frontend Development (Traditional UI, Agentic UI, responsive layouts, animations, sound/haptics).
   - Supporting phases: **Phase 0** (Requirements & Architecture Foundation — current stage), **Phase 4** (System Integration & Release Validation), **Phase 5** (Authentication & Production Deployment — deferred).
2. **Phase Gate Governance:** No phase begins without an explicit implementation plan presented to and approved by the Product Owner, and no transition occurs without exit-criteria evidence and sign-off.
3. **Authentication Deferred:** Real authentication, registration, sessions, and production multi-user access are deferred to Phase 5. However, **every owned entity and service call must enforce server-side owner scoping** from Day 1 via a replaceable server-side identity resolver. Model tool arguments and client payloads must never supply authoritative `userId`.
4. **Traditional-First Reliability:** Core task management must never depend on AI availability.
5. **Strict Layer Isolation:**
   - Agents **never** import repositories or access the database directly.
   - Tools are thin adapters that validate arguments with Zod and invoke **application services**.
   - Frontend **never** accesses the database directly or maintains a separate source of truth.
6. **Destructive Action Safety:** Destructive operations (starting with `deleteTask`) **must not** execute directly from an agent tool call. Tools create a single-use, expiring, owner-bound pending confirmation record; actual execution occurs only after explicit user confirmation via the confirmation endpoint, which the model cannot invoke.
7. **Mandatory Streaming & Transparency:** LLM text, agent lifecycle/activity, and tool execution lifecycle/results must stream progressively and distinctly; failed tools/operations must never be reported as successful.
8. **LLM Provider Open:** No LLM provider or model is finalized (Gemini must not be assumed). Provider/model selection and policy limits must be configuration-driven.
9. **Design Before Frontend:** Frontend implementation cannot begin until Backend and Database phases are signed off and UI/UX references and design tokens are explicitly approved.
10. **Secret Handling Rule:** Never read, print, inspect, or expose `.env` files or secret values; inspect variable names and presence checks only.

---

## 3. Product Scope & Requirements Breakdown

### 3.1 Priority Classification (from `SRS.md`)

| Priority | Functional Areas |
|---|---|
| **P0 (Core Baseline)** | • Core Task CRUD, completion/reopen, ownership scoping, Low/Medium/High/Urgent priorities, due dates & overdue state (`FR-TASK-001`–`010`)<br>• Navigation views: Dashboard, Inbox, Today, Upcoming, All Tasks, Completed Tasks; search, filter, sort (`FR-VIEW-001`, `FR-VIEW-003`)<br>• Due date assignment & natural-language date parsing with explicit timezone (`FR-SCHED-001`, `FR-SCHED-005`)<br>• Full Traditional Mode parity without AI (`FR-TRAD-001`–`004`)<br>• Agentic chat streaming, tool registry/Zod/permission enforcement, bounded multi-step execution, confirmation gating, stop/cancel, safe errors (`FR-AGENT-001`–`012`)<br>• Three-layer streaming & reconnect deduplication (`FR-STREAM-001`–`007`)<br>• Conversation CRUD (create/list/get), message persistence with structured tool parts, isolation, bounded context (`FR-CONV-001`, `002`, `004`–`007`) |
| **P1 (Approved Extended Scope)** | • List, Kanban, and Calendar views (`FR-VIEW-002`); bulk operations (`FR-VIEW-004`)<br>• Projects, categories, tags, metadata search/filtering (`FR-PROJ-001`–`002`, `FR-ORG-001`–`002`)<br>• Subtasks and checklists (`FR-SUB-001`–`003`)<br>• Reminders, recurring tasks, upcoming schedule (`FR-SCHED-002`–`004`)<br>• Goals, habit tracking/logging/history, productivity insights & completion reports (`FR-GOAL-001`–`002`, `FR-HABIT-001`–`002`, `FR-ANALYTICS-001`)<br>• Conversation rename/delete (`FR-CONV-003`)<br>• User memory/preferences with explicit ownership and controls (`FR-MEM-001`) |
| **Approved (Unnumbered in SRS 3.1)** | • Trash and restore; completed-task history; recurring tasks and bulk operations (listed in `PRD.md` §6.1 and `SRS.md` §3.1 prose) |
| **Later (Deferred)** | • Voice input/output (`FR-VOICE-001`–`004`, Web Speech API / Speech Synthesis API, `en-IN` and `hi-IN`)<br>• Authentication, registration, sessions, roles/permissions (Phase 5)<br>• Production multi-user deployment (Phase 5)<br>• External calendar/email/messaging integrations, pricing/monetization (out of scope/unfinalized) |

---

## 4. Multi-Agent & Tool Architecture

### 4.1 Execution Pipeline

```text
Web Client -> Next.js API Route (/api/chat) -> Request Context & Server Identity Resolver
  -> Main Orchestrator (Intent routing, bounded context, limits, coordination, stream aggregation)
    -> Specialized Agent (least-privilege tool subset)
      -> Tool Selection -> Permission Check -> Zod Validation -> Execution Engine
        -> Application Service -> Repository Interface -> (Phase 1: Mock/In-Memory | Phase 2: Drizzle/Supabase PostgreSQL)
```

### 4.2 Agent Roles (`MULTI_AGENT_ARCHITECTURE.md`)

1. **Main Orchestrator:** Routes requests (direct response, single-agent, or coordinated multi-agent), assembles bounded context, enforces step/token/timeout/delegation budgets, coordinates parallel read-only work or serialized writes, streams events, and persists execution traces.
2. **Task Agent:** Task lifecycle (create, update, complete, find, clarify ambiguity, request deletion confirmation).
3. **Planning Agent:** Daily/weekly planning, overdue/due review, schedule proposals (conservative default: explain changes and confirm bulk/high-impact rescheduling).
4. **Priority Agent:** Deadline/urgency analysis, priority recommendations, authorized priority updates.
5. **Reminder Agent:** Create, update, list, cancel reminders; timezone-aware explanations (requires durable scheduler).
6. **Productivity Agent:** Read-only aggregate insights, trends, completion summaries; distinguishes facts from suggestions.
7. **Habit Agent:** Create/update habits, log completions, summarize progress.
8. **Research Agent:** External information gathering/synthesis when enabled; treats external content as untrusted (prompt-injection defense); no deletion or security tools.
9. **Memory Agent:** Retrieves/updates approved user preferences/context under explicit user-scoped policy and controls.

### 4.3 Tool Surface (`AGENT_TOOL_CATALOGUE.md`)

- **Initial 7 Foundation Tools (Established):** `createTask`, `getAllTasks`, `getTaskById`, `updateTask`, `deleteTask` (confirmation-only), `completeTask`, `getPendingTasks`.
- **Extended Approved Direction (22 named tools):**
  - Projects (4): `createProject`, `updateProject`, `getProjects`, `archiveProject`
  - Categories (3): `createCategory`, `updateCategory`, `getCategories`
  - Subtasks (3): `createSubtask`, `updateSubtask`, `completeSubtask`
  - Checklists (2): `createChecklist`, `updateChecklistItem`
  - Scheduling (3): `scheduleTask`, `rescheduleTask`, `getSchedule`
  - Reminders (3): `createReminder`, `updateReminder`, `getReminders`
  - Habits (3): `createHabit`, `logHabit`, `getHabits`
  - Goals (3): `createGoal`, `updateGoal`, `getGoalProgress`
  - Search (2): `searchTasks`, `searchProjects`
  - Analytics (2): `getProductivityStats`, `getTaskCompletionReport`
- **Standard Envelopes:** `ToolSuccess<T> = { ok: true, data: T, meta? }` and `ToolFailure = { ok: false, error: { code, message, retryable? } }`.

---

## 5. Streaming, API, Data, UX & Technology Baseline

### 5.1 Three Logical Streams
1. **LLM Response Stream:** Progressive text chunks (`message.started`, `message.delta`, `message.completed`, `message.error`).
2. **Agent Activity Stream:** Agent lifecycle (`agent.started`, `agent.progress`, `agent.completed`).
3. **Tool Execution Stream:** Tool lifecycle (`tool.started`, `tool.completed`, `tool.failed`).
- Integrated via Vercel AI SDK message streaming, adding a typed/versioned custom data channel for agent activity only where needed by the installed SDK version.

### 5.2 API & Data Overview
- **API Base Path (`/api`):** Health/readiness, Tasks, Projects/Categories/Tags, Subtasks/Checklists, Chat streaming (`POST /api/chat`), Conversations, Confirmations (`confirm`/`cancel`), Scheduling/Reminders, Goals/Habits, Search/Analytics. Standard JSON envelopes `{ data, meta }` and `{ error: { code, message, details } }`.
- **Database (Phase 2):** Supabase PostgreSQL (separate projects for local dev, staging/preview, production; no local PostgreSQL server) accessed via Drizzle ORM and Drizzle Kit migrations. Core entity groups: Ownership/Tasks/Organization, Planning/Reminders, Goals/Habits, Conversations/Messages (`parts` JSONB), Pending Actions, Agent Runs & Tool Executions, Operational/Audit tables.

### 5.3 UX & Visual Direction (Phase 3)
- Minimal, calm, Apple/macOS-inspired clarity with original TO-DO identity (no generic AI gradients/glows/slop).
- Mobile-first dedicated layouts (bottom nav, slide-up panels) plus adaptive tablet and desktop split workspace.
- Fluid macOS-Dock-like expansion motion using **GSAP** (Flip, CustomEase) for layout/container transitions, **Lenis** for smooth scrolling, **Framer Motion** for component microinteractions, and CSS for lightweight states — strictly respecting `prefers-reduced-motion`, never delaying streaming text, and pausing auto-scroll when the user scrolls up.
- Optional, independently configurable Web Audio API sound effects and Vibration API haptics (off/quiet by default unless specified).

### 5.4 Approved Technology Baseline
| Layer | Approved Choice |
|---|---|
| Framework / Runtime | Next.js App Router, React, Node.js LTS, npm |
| Language & Validation | TypeScript (strict), Zod |
| Styling & UI | Tailwind CSS, shadcn/ui, Lucide React |
| Client Data & Motion | SWR, GSAP, Lenis, Framer Motion |
| AI SDK & LLM | Vercel AI SDK; **LLM provider/model OPEN** |
| Database & ORM (Phase 2) | Supabase PostgreSQL, Drizzle ORM, Drizzle Kit |
| Hosting | Vercel |

---

## 6. Repository Inspection Findings

Inspected `/Users/apple/Documents/Projects/TO-DO_Agent` (without reading or exposing any `.env` files):

| Category | Current State |
|---|---|
| **Existing Files** | Root: `README.md`, `.DS_Store`. Directory `docs/`: `PRD.md`, `SRS.md`, `MULTI_AGENT_ARCHITECTURE.md`, `AGENT_TOOL_CATALOGUE.md`, `API_SPECIFICATION.md`, `DATABASE_DESIGN.md`, `TESTING_STRATEGY.md`, `IMPLEMENTATION_ROADMAP.md`, `DOCUMENT_INDEX.md`, `.DS_Store`. |
| **Existing Source Code** | None. No `src/`, `app/`, `pages/`, or TypeScript/JavaScript source files exist. |
| **Existing Dependencies** | None. No `package.json`, `package-lock.json`, or `node_modules/` exist. |
| **Existing Configuration** | None. No `tsconfig.json`, `next.config.*`, `eslint*`, `prettier*`, `drizzle.config.*`, or `.env*` files exist. |
| **Existing Tests** | None. No `tests/` directory or test runner configuration exists. |
| **Existing Git State** | Initialized Git repository on branch `main` with **0 commits** (`No commits yet`). `README.md`, `docs/`, and `.DS_Store` are untracked. Remote `origin` points to `https://github.com/shreyashkodate-pixel/TO-DO_Agent.git`. |

**Conclusion:** The project is a clean greenfield documentation baseline ready for Phase 0 sign-off and open-decision resolution prior to Phase 1 scaffolding.
