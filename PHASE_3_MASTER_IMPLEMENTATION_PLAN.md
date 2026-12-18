# Phase 3 Master Implementation Plan — Karya Frontend Development

- **Document ID:** `P3-MIP`
- **Version:** `1.0.0-draft`
- **Status:** **PROPOSED FOR FORMAL PO APPROVAL (`Phase 3.0` Deliverable) — NO FRONTEND IMPLEMENTATION AUTHORIZED**
- **Project:** **Karya** *(official product name per PO `CF-01`; previous working name: TO-DO (SHREYZ); tagline "Turn intention into action." remains unapproved and **must not be introduced**)*
- **Last Updated:** 2026-12-17
- **Governing Baselines:** [IMPLEMENTATION_ROADMAP.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/IMPLEMENTATION_ROADMAP.md) §6 | [API_SPECIFICATION.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/API_SPECIFICATION.md) | [TESTING_STRATEGY.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/TESTING_STRATEGY.md) | [OPEN_DECISIONS_REGISTER.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/OPEN_DECISIONS_REGISTER.md) | [REQUIREMENTS_TRACEABILITY_MATRIX.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/REQUIREMENTS_TRACEABILITY_MATRIX.md)
- **Design Specifications:** [MASTER_DESIGN_SYSTEM_V2.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/MASTER_DESIGN_SYSTEM_V2.md) | [FRONTEND_EXPERIENCE_SPECIFICATION.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/FRONTEND_EXPERIENCE_SPECIFICATION.md) | [ANIMATION_AND_MOTION_SPECIFICATION.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/ANIMATION_AND_MOTION_SPECIFICATION.md) | [FRONTEND_SKILLS_AND_TOOLING_REGISTER.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/FRONTEND_SKILLS_AND_TOOLING_REGISTER.md) | [OD-025_DESIGN_APPROVAL_CHECKLIST.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/OD-025_DESIGN_APPROVAL_CHECKLIST.md)

---

## 1. Roadmap Reconciliation & Architecture Alignment

1. **Roadmap Alignment (`IMPLEMENTATION_ROADMAP.md` §6):**
   - Phase 1 (`WP-1A`–`WP-1E`, `ad23b6a`) and Phase 2 (`WP-2A`–`WP-2J`, `eafd38a`) are completed and accepted.
   - Phase 3 is partitioned into **8 sequential, independently reviewable work packages (`Phase 3.0` → `Phase 3G`)**, preserving strict separation from backend services, repositories, and PostgreSQL (`eslint.config.mjs`).
2. **Backend Contract & Boundary Integrity:**
   - All frontend code communicates strictly via the 15 existing Next.js `/api/*` routes.
   - **Critical ESLint Audit Finding (`eslint.config.mjs`):** `boundaries/no-unknown-files: ["error"]` currently recognizes `app-api` (`src/app/api/**`) and `components` (`src/components/**`), while `components` may only import `["components", "lib"]`. **Phase 3A** must:
     1. Register Next.js App Router UI routes (`src/app/(workspace)/**`, `src/app/layout.tsx`, `src/app/page.tsx`) as a new `app-ui` boundary element (allowed to import `["app-ui", "components", "lib"]` only).
     2. Keep shared client DTO types, SWR fetchers, streaming parser, voice adapter contracts, sound/haptics engines, and motion helpers inside `src/lib/frontend/**` (within `lib` boundary, zero imports of `src/services/**`, `src/repositories/**`, `src/agent/**`, `drizzle-orm`, or `pg`).
     3. Never trust client-supplied `userId`/`ownerId` or duplicate domain validation/business logic as security boundaries.
3. **Local Pre-Auth Testing Policy (`OD-006`, `EXEC-02`):**
   - `.env.local` currently enforces fail-closed `IDENTITY_MODE=disabled` (`401 UNAUTHORIZED` on `/api/tasks*`, `/api/conversations*`, `/api/confirmations*`, `/api/chat`).
   - **Reconciled Policy (Local-Dev-Only with Automated Safeguards):** Never relax production fail-closed behavior (`FailClosedIdentityResolver` throws outside `development`/`test` and is verified by automated unit/API tests). Local synthetic identity (`IDENTITY_MODE=synthetic` + `ENABLE_SYNTHETIC_IDENTITY=true` paired with server-side `serverInjectedOwnerId` / dev-only `x-dev-synthetic-owner-id` when `effectiveEnv === "development"`) is permitted **exclusively in local development** for Phase 3B–3F interactive/Playwright QA, while `.env.example`, CI prod builds, and production remain `IDENTITY_MODE=disabled` until Phase 5 (`OD-030`). Automated CI/Vitest guards must fail if synthetic identity is accepted in `staging`/`preview`/`production`.
4. **Dependencies & `OD-010` Open Gate:**
   - `OD-010` (LLM/Voice external provider & model) remains **`OPEN`** (`AI_MODE=mock`). All Phase 3 chat streaming and Phase 3D voice features use `AI_MODE=mock` + browser Web Speech APIs + deterministic mock adapters for automated tests. Real external LLM/voice fidelity cannot be claimed verified until `OD-010` closes.

---

## 2. Work Package Sequence (`Phase 3.0` – `Phase 3G`)

### Phase 3.0 — Documentation and Readiness Closure *(Current Gate)*
- **Objective:** Reconcile `CF-01`–`CF-08`, `OD-026`, `OD-027`, update `OPEN_DECISIONS_REGISTER.md` & `REQUIREMENTS_TRACEABILITY_MATRIX.md`, audit npm compatibility (`PHASE_3_DEPENDENCY_COMPATIBILITY_REPORT.md`), produce this plan and `PHASE_3_ENTRY_GATE_REPORT.md`.
- **Gate:** Zero frontend code/package installs until PO signs `OD-025_DESIGN_APPROVAL_CHECKLIST.md` + this plan + `PHASE_3_ENTRY_GATE_REPORT.md`.

### Phase 3A — Frontend Foundation
- **Dependencies:** Formal PO sign-off on [PHASE_3_FINAL_APPROVAL_PACKAGE.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/PHASE_3_FINAL_APPROVAL_PACKAGE.md) & [OD-025_DESIGN_APPROVAL_CHECKLIST.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/OD-025_DESIGN_APPROVAL_CHECKLIST.md) (`OD-025`, `OD-026`, `OD-027`, `CF-01`–`CF-08`, `EXEC-01`–`EXEC-03`).
- **Tasks & Target Files:**
  - Update `eslint.config.mjs` (register `app-ui` element; keep strict backend isolation) and `package.json` (install verified Phase 3A baseline packages: `tailwindcss`, `@tailwindcss/postcss`, `lucide-react`, `swr`, `clsx`, `tailwind-merge`, `class-variance-authority`, `sonner`, `cmdk`, `@radix-ui/*` via `shadcn`, test libs; append every new file to `format:check`).
  - Configure `src/app/globals.css` (3-layer CSS tokens from `MDS-V2` §3: Light/Dark + Morning/Afternoon/Evening/Night pastel sRGB palettes, `Noto Sans Devanagari` font fallback, reduced-motion CSS guards).
  - Create `src/lib/frontend/api-client.ts` (centralized typed fetcher, `ApiError` normalization, `expectedVersion`/`409` error class), `src/lib/frontend/types.ts` (DTOs matching `src/app/api/**`), `src/lib/frontend/theme.tsx` (Auto/Pinned/Neutral time-of-day + Light/Dark controller), `src/lib/frontend/density.tsx`.
  - Build `src/app/layout.tsx`, `src/app/(workspace)/layout.tsx` (Desktop persistent/collapsible sidebar, Tablet rail + contextual drawer, Mobile floating bottom navigation dock with `>= 44×44px` hit targets), global ErrorBoundary, Loading skeletons, and `shadcn/ui` base primitives in `src/components/ui/**`.
- **Tests & Acceptance:** `npm run check`, `next build` / `next typegen`, ESLint boundary tests (`import-boundaries` extended for `app-ui` and `components`), responsive nav & theme unit tests.

### Phase 3B — Core Productivity Interface (Traditional Mode)
- **Dependencies:** `Phase 3A` PO acceptance.
- **Tasks & Target Files:**
  - SWR hooks in `src/lib/frontend/hooks/use-tasks.ts` (`useTasks`, `usePendingTasks`, `useTaskDetail`, safe mutation helpers preserving `expectedVersion` and handling `409 Conflict`).
  - App Router views (`src/app/(workspace)/page.tsx` Dashboard, `/inbox`, `/today`, `/upcoming`, `/tasks`, `/completed`, `/trash`, `/timeline`).
  - Components (`src/components/tasks/`): `TaskRow` (compact default), `ExpandedTaskCard` (inline/panel/mobile sheet), `TaskCreateForm`, `TaskFiltersBar` (search, priority, status, sort allowlist), `SubtaskTree` (read/link `parentTaskId` hierarchy), `TrashActions` (`Restore` + `Purge Permanently` `202` → `TASK_PURGE` confirmation dialog), `TimelineReadView` (`CF-03`: read-oriented timeline from `dueAt`/`scheduledStartAt`/`scheduledEndAt`; Kanban & Calendar deferred), and `DashboardOverview` (adaptive greeting, today/upcoming/pending/completed counts from real APIs).
- **Tests & Acceptance:** Component tests (`@testing-library/react`) for CRUD, sparse `PATCH`, `409` conflict recovery, empty/loading/error states, Trash/Restore/Purge confirmation flow, and zero invented metrics.

### Phase 3C — Traditional & Agentic Integration
- **Dependencies:** `Phase 3B` PO acceptance.
- **Tasks & Target Files:**
  - `src/lib/frontend/chat/stream-client.ts` (**Option A (`EXEC-01`):** typed 3-layer SSE client built directly on `readUIMessageStream` / `parseJsonEventStream` from pinned `ai@7.1.5`, avoiding `@ai-sdk/react` version drift, handling `X-Conversation-Id`, `clientRequestId` deduplication, `AbortController` stop, and partial-output preservation on drop).
  - **Branding Cleanup (`EXEC-03`):** Replace stale `"Nudge"` label in `src/agent/agents/agent-registry.ts` line 7 with `"Karya"` inside Phase 3C scope (never introduce the unapproved tagline).
  - `src/lib/frontend/hooks/use-conversations.ts` (`SWR` conversation list/detail + automatic cross-mode `mutate()` whenever any mutating `tool-lifecycle` `COMPLETED` event succeeds).
  - Components (`src/components/agent/`): `ModeToggle` (`Traditional` | `Split` | `Agentic`), `FloatingAssistant`, `ExpandableCommandBar` (`⌘K`), `ConversationWorkspace` (`MessageScroller` with upward-scroll auto-pause, history sidebar), `AgentActivityChip` (Lifecycle states: Thinking, Planning, Selecting tools, Awaiting confirmation, Executing, Completed, Failed, Partially completed mapped strictly to backend stream/run events), `ToolExecutionCard`, `ConfirmationCard` (`TASK_DELETE`/`TASK_PURGE` 10-minute countdown, `Confirm`/`Cancel`, single-use `409`/expired handling, never auto-confirmed), and honest error/retry banners.
- **Tests & Acceptance:** Mocked SSE stream & confirmation integration tests, cross-mode SWR cache synchronization tests, upward-scroll pause tests, and stop/partial-recovery tests.

### Phase 3D — Voice Experience (Complete Phase 3 Scope per `CF-08`)
- **Dependencies:** `Phase 3C` PO acceptance.
- **Tasks & Target Files:**
  - Provider-agnostic abstractions in `src/lib/frontend/voice/`:
    - `types.ts` (`SpeechRecognitionAdapter`, `SpeechSynthesisAdapter`, `AudioPlaybackController`, `AudioSessionManager`, `LanguageDetectionAdapter`, `VoiceConfig`)
    - `web-speech-adapter.ts` (browser `SpeechRecognition` + `speechSynthesis` with graceful unsupported fallback)
    - `mock-voice-adapter.ts` (deterministic test adapter for `en-IN`, `hi-IN`, `mr-IN`, Hinglish, Minglish, error/permission-denied scenarios)
    - `language-detector.ts` (conversational code-switching heuristic & user override persistence; auto language matching)
    - `audio-session.ts` (mic ↔ TTS mutual exclusion, `AnalyserNode` 5-bar waveform, playback queue)
  - UI components (`src/components/voice/`): `VoiceInputControls` (mic permission, start/stop/cancel/retry, editable transcript preview with `auto-send = false` default), `VoicePlaybackBar` (`Play`, `Pause`, `Resume`, `Replay`, `Stop`, audio loading & error fallback, sentence highlight sync), `VoicePreferencesPanel`.
- **Tests & Acceptance:** Deterministic mock integration tests covering recording, permission denial, transcript edit, `auto-send = false`, language detection/switching (`en`, `hi`, `mr`, Hinglish, Minglish), playback controls, and failure fallback. Explicitly notes external regional neural-voice fidelity remains unverified until `OD-010` is approved.

### Phase 3E — Motion and Sensory Experience
- **Dependencies:** `Phase 3D` PO acceptance (and installing verified `gsap`, `@gsap/react`, `motion`, `lenis`, `three`, `@types/three`).
- **Tasks & Target Files:**
  - `src/lib/frontend/motion/`: `lenis-provider.tsx` (desktop outer shell only, `syncTouch: false`, `data-lenis-prevent` on chat/lists/drawers), `dock-flip.ts` (`GSAP` + `CustomEase` + `Flip` for Floating Assistant, `⌘K`, Task Row → Card, and panel transitions — locked when streaming), `scroll-parallax.ts` (subtle Dashboard wash parallax & velocity hairline only).
  - `src/components/three/AmbientHorizonCanvas.tsx` (selective `Three.js` scene, strictly lazy-loaded via `next/dynamic(..., { ssr: false })` on Dashboard only, capped DPR `<= 1.5`, paused on tab hide, disabled on `prefers-reduced-motion`, zero glowing orbs/AI slop).
  - `src/lib/frontend/sensory/`: `sound-engine.ts` (Web Audio procedural SFX, gesture-unlocked), `haptics-engine.ts` (`navigator.vibrate` guarded), `sensory-preferences.tsx` (**both OFF by default**, independent toggles).
- **Tests & Acceptance:** Single-DOM-owner audit, reduced-motion unit/UI tests, `FR-STREAM-006` zero-token-delay verification, `Lenis` nested-scroll/chat isolation tests, sound/haptics OFF-by-default tests.

### Phase 3F — Integration and Quality Assurance
- **Dependencies:** `Phase 3E` PO acceptance.
- **Tasks:** Full component suite, mocked API/SSE/voice integration tests, Playwright E2E across Mobile/Tablet/Desktop, `@axe-core/playwright` WCAG 2.2 AA audit, keyboard-only & screen-reader verification, cross-browser check matrix (`OD-027`), `next build` bundle analyzer (`<= 160 KB` gzip initial route JS measurement), and regression checks (`npm run check`, `npm run test:db`).

### Phase 3G — Final Frontend Acceptance
- **Dependencies:** `Phase 3F` green evidence.
- **Deliverables:** All 12 closure reports mandated by §16 (`PHASE_3_IMPLEMENTATION_REPORT.md`, WP completion reports, RTM update, test/a11y/browser/performance/voice reports, dependency inventory, known limitations, technical debt, Phase 4 readiness assessment).

---

## 3. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| `Three.js` or `motion` inflating initial route JS past `<= 160 KB` gzip | Strict `next/dynamic` (`ssr: false`) on `Three.js` + `LazyMotion` (`domAnimation`) on `motion`; verify via `next build` bundle output in Phase 3F |
| `Lenis` breaking `MessageScroller` upward-scroll pause or mobile touch | `syncTouch: false` + `data-lenis-prevent` on all inner overflow containers (`AMS-V1` §4.4) |
| `ai@7.1.5` vs `@ai-sdk/react@4.0.206` version mismatch | Use `readUIMessageStream` directly from `ai@7.1.5` (Option A in `PHASE_3_DEPENDENCY_COMPATIBILITY_REPORT.md`) |
| `OD-010` open during Phase 3D voice QA | Deterministic mock adapters + Web Speech APIs; explicitly document external voice fidelity as unverified until `OD-010` resolves |
