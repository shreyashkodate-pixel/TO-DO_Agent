# KARYA — FRONTEND REDESIGN V2 IMPLEMENTATION PLAN

**Document Status:** Awaiting Product Owner Approval  
**Phase:** Phase 3 — Complete Frontend Replacement (Planning & Audit Only)  
**Date:** 2026-12-18  
**Authority:** Product Owner Master Implementation Specification (`KARYA COMPLETE FRONTEND REDESIGN V2`)  
**Primary References:**
1. Explicit Product Owner instructions
2. Approved Karya Interactive Prototype (`karya_interactive_preview.html`)
3. Supplied Uizard Productivity Application Screenshots (10 screens)
4. Existing approved Karya functional requirements (`docs/PRD.md`, `docs/SRS.md`, `generated/REQUIREMENTS_TRACEABILITY_MATRIX.md`)
5. Existing accepted backend, database, and multi-agent architecture

> **Governance Gate:** No application source code, backend code, database schema, migration, dependency, environment file, or Git state has been modified during this audit/planning phase. Implementation (`WP-R1`–`WP-R8`) will **not** begin until the Product Owner explicitly approves this plan.

---

## 1. Executive Summary & Audit Findings

### 1.1 Existing Frontend & Backend Audit Summary
A full read-only audit of `/Users/apple/Documents/Projects/TO-DO_Agent` confirms:

1. **Accepted Backend & API Surface (16 Route Handlers, Untouched):**
   - `GET /api/health`, `GET /api/ready`
   - `GET/POST /api/tasks`, `GET /api/tasks/pending`, `GET/PATCH/DELETE /api/tasks/[taskId]`
   - `POST /api/tasks/[taskId]/complete`, `POST /api/tasks/[taskId]/reopen`, `POST /api/tasks/[taskId]/restore`, `POST /api/tasks/[taskId]/purge`
   - `GET/POST /api/conversations`, `GET /api/conversations/[conversationId]`
   - `POST /api/chat` (Vercel AI SDK 3-layer SSE stream)
   - `GET /api/confirmations/[confirmationId]`, `POST .../confirm`, `POST .../cancel`
   - `POST /api/voice/tts` (Gemini TTS `gemini-3.1-flash-tts-preview` / mock)
2. **Existing Frontend Routes (8 App Router Pages under `src/app/(workspace)/`):**
   - `/` (`DashboardOverview`), `/inbox`, `/today`, `/upcoming`, `/tasks`, `/timeline`, `/completed`, `/trash`.
   - **Gap vs. V2 References:** The current UI uses a warm-stone/obsidian (`#f7f6f2` / `#111110`) theme, a generic `DashboardOverview` on `/`, a conventional `WorkspaceShell` sidebar + mobile bottom dock, `LenisScrollShell`, `gsap-interactions`, and `ambient-horizon-canvas` (Three.js). It lacks **Calendar** (`Day | Week | Month`), **Sticky Wall**, **Lists** (`Personal`, `Work`, `Ideas`, `+ Add New List` with 8 pastel color swatches), **Tags** (`+ Add Tag`), **Morph Navigation**, **Push-Back Menu**, and the **Contextual Right-Side Task Details Panel**.
3. **Domain & Schema Reality Check (P0 Constraints):**
   - `tasks` table (`src/repositories/drizzle/schema.ts`, `src/domain/task.ts`) supports: `id`, `ownerId`, `parentTaskId` (subtasks), `projectId` (`text`, `1..128` chars, nullable per `OD-WP1B-01`), `title`, `description`, `status` (`TODO | IN_PROGRESS | BLOCKED | COMPLETED`), `priority` (`LOW | MEDIUM | HIGH | URGENT`), `dueAt`, `scheduledStartAt`, `scheduledEndAt`, `completedAt`, `deletedAt`, `version`.
   - **Lists/Categories:** `Task.projectId` is already validated as `boundedEntityIdSchema` (`1..128` chars, no control chars) and stored in PostgreSQL! Custom list metadata (name + pastel color swatch, seeded with `Personal`, `Work`, `Ideas`) can be managed in an owner-scoped client store (`localStorage` adapter ready for P1 `/api/projects` promotion) while persisting task-to-list assignment directly on `task.projectId` via `/api/tasks`.
   - **Calendar (`Day | Week | Month`):** Projects real persisted tasks using `scheduledStartAt`, `scheduledEndAt`, and `dueAt`; creating a calendar event creates a real task with schedule timestamps via `POST /api/tasks`.
   - **Tags & Sticky Wall:** Since P0 schema has no `tags` or `sticky_notes` tables (deferred to P1 per `OD-001` / `FR-ORG-001`) and Section 10 prohibits modifying database schemas/migrations/APIs, Tags and Sticky Wall notes will be persisted in clean, owner-scoped client stores (`localStorage` adapters) with full "Turn note into task" promotion to `POST /api/tasks`.
4. **Known Task Creation Defect Root-Cause Analysis (`x-dev-synthetic-owner-id`):**
   - **Error:** `Invalid x-dev-synthetic-owner-id: owner identity must match ^[A-Za-z0-9._:-]{1,128}$.`
   - **Exact Cause Found:**
     1. In `src/app/api/_lib/runtime.ts` (line 72), `FailClosedIdentityResolver` is initialized with `allowDevHeaderOverride: env.syntheticIdentityEnabled && env.effectiveEnv === "development"` and `serverInjectedOwnerId: undefined`.
     2. In `src/infrastructure/identity-resolver.ts` (lines 107–108), `resolve()` reads `x-dev-synthetic-owner-id` from HTTP headers and runs `validateCandidateOwnerId(headerValue, "x-dev-synthetic-owner-id")`. When `headerValue` is `undefined` (missing) or empty, `isValidOwnerIdFormat(undefined)` returns `false`, throwing that exact `401 Unauthorized` error.
     3. In `src/lib/frontend/api-client.ts` (lines 86–90), `resolveLocalDevSyntheticHeaders()` only sends `x-dev-synthetic-owner-id` if `process.env.NEXT_PUBLIC_ENABLE_DEV_SYNTHETIC_HEADER === "true"`. When the server has `ENABLE_SYNTHETIC_IDENTITY=true` & `IDENTITY_MODE=synthetic` but the client bundle lacks `NEXT_PUBLIC_ENABLE_DEV_SYNTHETIC_HEADER=true` (or `localStorage` `karya.devSyntheticOwnerId` contains an invalid string, causing line 102–104 to return `{}` instead of falling back to `karya-local-dev`), the header is omitted and `POST /api/tasks` fails.
     4. Additionally, `src/lib/frontend/voice/adapters.ts` (line 320) calls `fetch("/api/voice/tts", ...)` without `resolveLocalDevSyntheticHeaders()`.
   - **Remediation Plan (Without Weakening Security):**
     - Ensure `resolveLocalDevSyntheticHeaders()` falls back to `DEFAULT_LOCAL_DEV_OWNER_ID` (`"karya-local-dev"`) if `localStorage` holds a malformed value in `NODE_ENV === "development"`.
     - Route all client `fetch` calls (including `/api/voice/tts`) through a single header helper.
     - Surface a clear, actionable dev-only diagnostic banner/settings control when `ApiClientError.isUnauthorized` occurs in `development` (e.g., guiding local dev opt-in alignment between `ENABLE_SYNTHETIC_IDENTITY` and `NEXT_PUBLIC_ENABLE_DEV_SYNTHETIC_HEADER`), while keeping production/preview **100% fail-closed**.
5. **Existing Test & Bundle Baselines:**
   - Vitest unit/API/frontend suite: `55/55` files, `218/218` tests (`tests/unit/frontend/*` will be replaced/rewritten for V2 components while preserving all backend/API/DB tests).
   - Playwright E2E + Axe WCAG 2.2 AA (`tests/e2e/karya-qa.spec.ts`): `15/15` across Chromium, WebKit, Firefox + `iPhone 14` / `Pixel 7`.
   - Approved `OD-027` Bundle Budget: `<= 110 KB` gzip app+vendor JS, `<= 280 KB` gzip total initial route JS (framework + polyfills reported separately).

---

## 2. Complete Frontend Replacement Strategy

### 2.1 What Is Replaced vs. Preserved
| Layer | Decision | Rationale |
|---|---|---|
| `src/app/globals.css`, `src/app/layout.tsx`, `src/app/providers.tsx` | **Complete Visual Replacement** | Replace warm-stone/obsidian & time-of-day themes with Uizard/Prototype minimalist white (`#ffffff`), `#fafbfc` sidebar, `#eceef1` hairline borders, `#25282e` charcoal ink, and pastel category/tag palette. |
| `src/components/layout/*` | **Delete & Rebuild** | Replace `WorkspaceShell`, `WorkspaceChrome`, `FoundationViewShell`, `ThemeDensityControls` with V2 `KaryaAppShell` featuring **Push-Back Menu** (`.back` + `.app.pushed`), **Morph Navigation** collapsible sidebar (`240px` <-> `72px`), `64px` top bar, mode selector, and `Ask Karya` trigger. |
| `src/components/motion/*` | **Replace & Slim Down** | Remove `ambient-horizon-canvas.tsx`, `ambient-horizon-loader.tsx` (Three.js), `lenis-scroll-shell.tsx` (Lenis), and heavy `gsap-interactions.tsx`. Use CSS GPU-composited transforms (`cubic-bezier(.2,.85,.2,1)`) + lightweight `motion` (`LazyMotion`) for Push-Back Menu, Morph Navigation, and panel transitions with strict `prefers-reduced-motion` support. |
| `src/components/tasks/*` | **Delete & Rebuild** | Replace `DashboardOverview`, `TaskListWorkspace`, `TaskRow`, `ExpandedTaskCard`, `TaskCreateForm`, `TaskFiltersBar`, `TimelineReadView` with Uizard-faithful `TaskWorkspace`, `TaskRow` (`52px` height, circular check, inline metadata + pastel list/tag pills, `>` chevron), `UpcomingGrid` (Today full-width + Tomorrow & This Week 2-col), `TaskDetailPanel` (`300px` right-side contextual editor), `CalendarView` (`Day | Week | Month`), `StickyWallView`, and `TimelineView`. |
| `src/components/agent/*` | **Rebuild in V2 Language** | Rebuild `ModeToggle` (segmented pill in `64px` top bar), `AskKaryaButton` + `AssistantDrawer` (Traditional), `SplitWorkspace`, `AgenticWorkspace`, `ConfirmationCard`, `ToolExecutionCard`, `AgentActivityChip` using V2 minimalist surfaces & pastel semantic badges. |
| `src/components/voice/*` | **Rebuild in V2 Language** | Rebuild `VoiceInputBar`, `VoicePlaybackControls`, `VoicePreferencesPopover` in V2 minimalist style while preserving `src/lib/frontend/voice/*` (`en`/`hi`/`mr`, Hinglish/Minglish, Gemini TTS + Web Speech fallback). |
| `src/components/ui/*` | **Audit & Align** | Retain accessible Radix primitives (`dialog`, `dropdown-menu`, `popover`, `tabs`, `switch`, `toaster`) and restyle all tokens/variants to V2 minimalist geometry (no excessive shadows, subtle `1px solid #eceef1` borders, `#25282e` primary & `#facc15` save accent). |
| `src/lib/frontend/*` (Hooks, API, Stream, Voice) | **Preserve & Extend** | Keep `api-client.ts` (fix dev synthetic header fallback), `stream-client.ts`, `use-tasks.ts`, `use-conversations.ts`, `voice/*`. Add `lists-store.ts`, `tags-store.ts`, `sticky-wall-store.ts`, and `navigation.ts` V2 routes. |
| `src/domain/*`, `src/services/*`, `src/repositories/*`, `src/agent/*`, `src/app/api/*`, `drizzle/*` | **100% Preserved (Untouched)** | Protected by Section 10. Zero backend/schema/API redesign. |

### 2.2 Route Architecture (V2)
- `/` — **Today (Default)** (matches Uizard `Today (Default)` & `karya_interactive_preview.html` default view)
- `/today` — **Today** (shared `Today` view for direct URL compatibility)
- `/upcoming` — **Upcoming** (Today full-width + Tomorrow & This Week 2-column grid per Uizard `Upcoming`)
- `/calendar` — **Calendar** (`Day | Week | Month` views + `Add Event` modal/panel)
- `/sticky-wall` — **Sticky Wall** (3-col desktop / 2-col mobile pastel note grid + `+` add note + "Turn into task")
- `/inbox` — **Inbox** (unscheduled/newly captured tasks)
- `/tasks` — **All Tasks** (full active task list with search, filter, sort)
- `/timeline` — **Timeline** (chronological schedule projection)
- `/completed` — **Completed** (finished tasks + reopen)
- `/trash` — **Trash** (soft-deleted tasks + restore + confirmation-protected `TASK_PURGE`)
- `/lists/[listId]` — **List View** (e.g., `/lists/personal`, `/lists/work`, `/lists/ideas`, custom lists)
- `/settings` — **Settings** (Voice preferences, Sensory/Reduced-motion, Local Dev Identity diagnostics, Account/Sign-out placeholder for Phase 5)

---

## 3. Work-Package Breakdown (`WP-R1` to `WP-R8`)

| WP | Title | Scope & Deliverables | Dependencies |
|---|---|---|---|
| **WP-R1** | **Frontend & Feature Inventory + Defect Root-Cause** | *(Completed in this Planning & Audit phase)* Full route/component/API inventory, `x-dev-synthetic-owner-id` root-cause trace, and documentation (`IMPLEMENTATION_PLAN`, `FEATURE_PRESERVATION_MATRIX`, `DESIGN_CONFORMANCE_REPORT`). | PO Approval |
| **WP-R2** | **Design System V2 & Application Shell** | Rebuild `globals.css` 3-layer tokens (`#ffffff`, `#fafbfc`, `#eceef1`, `#25282e`, pastel accents); rebuild `KaryaAppShell` with **Morph Navigation** (`240px` <-> `72px`), **Push-Back Menu** (`translateX(290px) scale(.91)`, dark `#25282e` underlay), `64px` top bar, `ModeToggle`, `⌘K` search, and `Ask Karya` entry point; remove legacy Three.js/Lenis/old chrome; fix `resolveLocalDevSyntheticHeaders` & `/api/voice/tts` header propagation. | `WP-R1` |
| **WP-R3** | **Core Productivity Screens & Contextual Panel** | Implement `Today` (`/` & `/today`), `Upcoming` (Today/Tomorrow/This Week grid), `Inbox`, `All Tasks`, `Completed`, `Trash`, `Timeline`, and the **Contextual Right-Side Task Details Panel** (`300px` desktop / slide-over mobile) with Title, Description, List, Due Date, Priority, Tags, Subtasks (`parentTaskId`), `Save changes`, `Delete Task`, `Restore`, and `TASK_PURGE` modal. | `WP-R2` |
| **WP-R4** | **Organisation & Calendar** | Implement Sidebar inline **Create New List** (with 8 pastel swatches) & `/lists/[listId]` filtering (`task.projectId`), Sidebar **Tags** (`+ Add Tag`, filter by tag), **Calendar** (`/calendar` with `Day | Week | Month`, current-time line, `Add Event`), and **Sticky Wall** (`/sticky-wall` with pastel notes, CRUD, and "Turn into task"). | `WP-R3` |
| **WP-R5** | **Hybrid & Agentic Experience** | Rebuild `Traditional`, `Split`, and `Agentic` mode workflows in V2 minimalist UI; rebuild `AssistantDrawer`, `ConversationWorkspace`, `AgentActivityChip` (all 8 specialist agents), `ToolExecutionCard`, `ConfirmationCard` (single-use `TASK_DELETE`/`TASK_PURGE`), and cross-mode `SWR` revalidation. | `WP-R3` |
| **WP-R6** | **Voice Experience** | Rebuild `VoiceInputBar`, `VoicePlaybackControls`, and `VoicePreferencesPopover` in V2 minimalist style; preserve `en`/`hi`/`mr` + Hinglish/Minglish code-switching, editable transcripts, Gemini TTS (`/api/voice/tts`), Web Speech fallback, and permission/error states. | `WP-R5` |
| **WP-R7** | **Responsive, Motion & Accessibility Refinement** | Refine Desktop (`>= 1024px`), Tablet (`601–850px` / `<= 1023px`), and Mobile (`<= 600px`) layouts; verify Push-Back Menu (`translateX(210px) scale(.92)` on tablet), zero horizontal overflow, `prefers-reduced-motion`, `>= 44×44px` touch targets, keyboard navigation (`Escape` closes Push-Back/panel), and run `accessibility` + `web-design-guidelines` + `impeccable` audits. | `WP-R4`, `WP-R6` |
| **WP-R8** | **Regression, Performance & Acceptance** | Rewrite/run Vitest frontend unit suite, verify `npm run check`, `npm run test:db`, `npx next build --webpack` bundle audit (`<= 110 KB` / `<= 280 KB` gzip), Playwright E2E + `@axe-core/playwright` (`wcag22aa`) across Chromium/WebKit/Firefox + mobile emulations, visual comparison against Uizard & prototype, and produce `WP-R8` acceptance package. | `WP-R7` |

---

## 4. Technical Risks & Mitigations

| Risk ID | Risk Description | Impact | Mitigation |
|---|---|---|---|
| **R-01** | **P0 Schema Lacks `tags`, `projects`, and `sticky_notes` Tables** | High | Persist task-to-list via existing `Task.projectId` (`text 1..128` in PG); store list metadata (colors/names), tags, and Sticky Wall notes in clean owner-scoped `localStorage` adapters behind repository-like interfaces so P1 backend tables can swap in cleanly without UI rewrites. |
| **R-02** | **Synthetic Owner ID Error (`x-dev-synthetic-owner-id`) in Local Dev** | High | Align `resolveLocalDevSyntheticHeaders()` fallback to `karya-local-dev` when `NODE_ENV === "development"` and opt-in is active; ensure `/api/voice/tts` uses the same header helper; add unit tests & clear dev-only diagnostic messaging on `401` without weakening server validation. |
| **R-03** | **Push-Back Menu Accessibility & `prefers-reduced-motion`** | Medium | When `.app.pushed` is active, trap/manage focus cleanly, support `Escape` to close, mark backgrounded `.app` `inert` / `aria-hidden` while menu is open, and disable scale/translate animation under `prefers-reduced-motion: reduce` (instant swap). |
| **R-04** | **Initial JS Bundle Budget (`<= 110 KB` / `<= 280 KB` gzip)** | Medium | Removing Three.js (`three`), `lenis`, and eager `gsap` reduces bundle weight significantly. Keep `ConversationWorkspace`, `CalendarView`, and `VoiceExperience` dynamically imported (`next/dynamic`) where appropriate. |
| **R-05** | **Existing Frontend Unit & E2E Tests Coupled to Old UI** | Medium | Preserve all backend/API/DB tests untouched; update `tests/unit/frontend/*` and `tests/e2e/karya-qa.spec.ts` in lockstep with `WP-R2`–`WP-R8` so every V2 workflow is covered. |
| **R-06** | **ESLint Import Boundaries & Prettier Allowlist** | Low | All new files in `src/components/`, `src/lib/frontend/`, and `src/app/` will respect `eslint.config.mjs` boundaries and be explicitly appended to `package.json` `format:check` allowlist. |

---

## 5. Testing & Acceptance Strategy

1. **Automated Unit & Integration Gates:**
   - `npm run check` (`tsc --noEmit`, `eslint .`, `prettier --check`, `vitest run`) — 0 errors, 0 warnings, 100% pass.
   - `npm run test:db` — all PostgreSQL integration tests pass (verifying zero backend/DB regression).
2. **E2E & Accessibility Gates (`tests/e2e/karya-qa.spec.ts`):**
   - Playwright across Chromium, WebKit, Firefox + `iPhone 14` / `Pixel 7` emulations.
   - Full coverage of: Task CRUD, Subtasks, Complete/Reopen, Trash/Restore/Purge, Lists & Tags, Calendar (`Day/Week/Month`), Sticky Wall, Timeline, Traditional/Split/Agentic modes, AI streaming & confirmation cards, Voice input/playback, Morph Navigation, Push-Back Menu, and `@axe-core/playwright` (`wcag22aa`, `0` violations).
3. **Performance Gate (`OD-027`):**
   - `npx next build --webpack` bundle inspection confirming `<= 110 KB` gzip app+vendor JS and `<= 280 KB` gzip total initial route JS.
4. **Skill Utilization Governance:**
   - Explicitly read and invoke `ui-ux-pro-max`, `frontend-design`, `impeccable`, `shadcn`, `accessibility`, and `web-design-guidelines` during `WP-R2`–`WP-R8`, recording evidence in each `docs/FRONTEND_REDESIGN_V2_WORK_PACKAGE_REPORTS/WP_R*.md`.
