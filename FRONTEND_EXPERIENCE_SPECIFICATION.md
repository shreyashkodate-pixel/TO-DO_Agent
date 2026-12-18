# Frontend Experience Specification — Karya

- **Document ID:** `FES-V1`
- **Version:** `1.1.0-draft` (Reconciled for Karya PO Decisions `CF-01`–`CF-08` & `OD-027`; pending formal Entry-Gate Sign-Off)
- **Status:** **PROPOSED FOR FORMAL `OD-025` / `OD-026` / `OD-027` APPROVAL — NO FRONTEND IMPLEMENTATION AUTHORIZED**
- **Project:** **Karya** *(official product name per PO decision `CF-01`; previous working name: TO-DO (SHREYZ))*
- **Last Updated:** 2026-12-17
- **Cross-References:**
  - [MASTER_DESIGN_SYSTEM_V2.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/MASTER_DESIGN_SYSTEM_V2.md) (`MDS-V2`)
  - [ANIMATION_AND_MOTION_SPECIFICATION.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/ANIMATION_AND_MOTION_SPECIFICATION.md) (`AMS-V1`)
  - [FRONTEND_SKILLS_AND_TOOLING_REGISTER.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/FRONTEND_SKILLS_AND_TOOLING_REGISTER.md) (`FSTR-V1`)
  - [OD-025_DESIGN_APPROVAL_CHECKLIST.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/OD-025_DESIGN_APPROVAL_CHECKLIST.md) (`OD025-CHK`)
  - [API_SPECIFICATION.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/API_SPECIFICATION.md) | [MULTI_AGENT_ARCHITECTURE.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/MULTI_AGENT_ARCHITECTURE.md) | [SRS.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/SRS.md)

---

## 1. Version History & Backend Capability Boundary

| Version | Date | Author | Summary | Approval Status |
|---|---|---|---|---|
| `1.0.0-draft` | 2026-12-17 | Design & Architecture Lead | Full responsive layout, component system, sound/haptics, hybrid Traditional/Agentic & multilingual voice UX, WCAG 2.2 AA & performance spec mapped to P0 APIs and P1 gates | Superseded by `1.0.1-draft` |
| `1.0.1-draft` | 2026-12-17 | Design & Architecture Lead | Reconciled `FR-VOICE-001`–`004` (`Later`) text-first Phase 3 boundary (`CF-08`), aligned `CF-02`/`CF-04`/`CF-05`/`CF-06`/`CF-07` statuses, and kept `OD-010`, `OD-025`–`027` `OPEN` | Superseded by `1.1.0-draft` |
| `1.1.0-draft` | 2026-12-17 | Design & Architecture Lead | Reconciled PO decisions `CF-01` (Karya), `CF-02` (SWR), `CF-03` (Timeline included; Kanban/Calendar deferred), `CF-04` (Sound/Haptics OFF), `CF-05` (Lenis), `CF-06` (selective lazy-loaded Three.js), `CF-08` (complete Phase 3D voice scope, provider-neutral while `OD-010` `OPEN`), and `OD-027` | **Pending Formal PO Sign-Off (`OD-025`–`027` Not Yet Formally Closed)** |

### 1.1 P0 Live Backend vs. P1/Later Design-Ready Surfaces (`OD-001` Boundary)
All frontend views share the single server source of truth via Next.js `/api/*` routes (`FR-TRAD-002`, `FR-TRAD-004`). No business logic, ownership filtering, or optimistic state lies are permitted in client state:
- **P0 Live Backend Surfaces (Phase 1/2 Ready):**
  - Views: `Dashboard` (composed from `/api/tasks?view=today|upcoming|pending|completed`), `Inbox`, `Today`, `Upcoming`, `All Tasks`, `Completed`, `Trash` (`GET /api/tasks`).
  - Mutations: Create, Sparse `PATCH` with `expectedVersion` (`409 Conflict` handling), `complete`, `reopen`, `DELETE` (soft delete to Trash), `restore`, `purge` (`202` → `TASK_PURGE` confirmation).
  - Agentic: `POST /api/chat` (3-layer Vercel AI SDK stream + `X-Conversation-Id`), `GET/POST /api/conversations`, `GET /api/conversations/:id`, `GET/POST /api/confirmations/:id/{confirm,cancel}`, `GET /api/health`, `GET /api/ready`.
  - Active Agents in P0 (`agent-registry.ts`): `task-agent` (`P0_ACTIVE`), `planning-agent` (`P0_READ_PROPOSAL`), `priority-agent` (`P0_READ_AND_SCOPED_PRIORITY`), `reminder-agent` (`P0_ADVISORY_STUB`), `productivity-agent` (`P0_READ_ONLY`).
  - **Timeline View (`CF-03`):** Read-oriented timeline projection built over existing P0 `Task` `dueAt` / `scheduledStartAt` / `scheduledEndAt` fields is **included in Phase 3B**.
  - **Voice Experience (`CF-08`):** Complete modular voice input (STT), multilingual code-switching (`en`, `hi`, `mr`, Hinglish, Minglish), TTS playback (`Play`/`Pause`/`Resume`/`Replay`/`Stop`), and deterministic mock adapters are **included in Phase 3D** (provider-agnostic while `OD-010` remains `OPEN`; `SRS.md` retains `FR-VOICE-001`–`004` unchanged and reconciled via RTM + PO approval).
- **Deferred P1 Gated Surfaces (Excluded from Phase 3 Core Scope):**
  - `Kanban` & `Calendar` (`CF-03` deferred), `Projects`/`Categories`/`Tags` (`OD-001`), `Subtasks CRUD`/`Checklists` (`FR-SUB-001`–`003`), `Bulk Ops` (`OD-011`), `Reminders`/`Recurrence` (`OD-019`/`OD-020`), `Goals`/`Habits`/`Analytics` (`OD-015`), `Conversation Rename/Delete` (`FR-CONV-003`), `Memory` (`OD-016`).
  - **Deferred P1 Agents (`DEFERRED_P1`):** `habit-agent`, `research-agent`, `memory-agent` render honest P1-unavailable badges/cards rather than fake controls.

---

## 2. Section B — Responsive Layout Architecture

### 2.1 Breakpoint System (Mobile-First, Zero Horizontal Overflow `NFR-UX-001`)

| Tier | Viewport Width | Navigation Shell | Content Layout | Contextual Panel Pattern |
|---|---|---|---|---|
| **Mobile** | `< 768px` | **Floating Bottom Navigation Bar** + Top Minimal Header (`h-14`) | Single-column focused view; `100dvh` safe-area aware (`pb-[calc(5rem+env(safe-area-inset-bottom))]`) | Full-height **Bottom Sheet / Drawer** (`90dvh`) for Expanded Task Card, Command Bar, or Agentic Chat |
| **Tablet** | `768px – 1023px` | **Collapsible Icon Rail (`64px`)** + Slide-Over Navigation Drawer (`248px`) | Single primary workspace (`max-w-3xl`) with optional top segmented mode toggle | **Slide-Over Right Sheet (`380px`)** overlay for Task Inspector or Assistant |
| **Desktop** | `1024px – 1439px` | **Fixed Left Sidebar (`248px`, collapsible to `64px`)** | Hybrid Split Workspace: Main Task/Dashboard pane (`flex-1`, `min-w-[440px]`) + Optional Right Assistant/Inspector Dock (`360px–420px`) | **Docked Right Contextual Panel** (pushes content cleanly without overlapping task text) |
| **Wide Desktop** | `>= 1440px` | **Fixed Left Sidebar (`260px`)** + Centered/Balanced Main (`max-w-[880px]`) | Three-zone optional layout: Sidebar + Primary View + Docked Assistant/Detail (`420px–460px`) | Side-by-side Task Inspector + Docked Assistant or Full-Screen Conversation Workspace |

### 2.2 Desktop Sidebar & Tablet Navigation
- **Primary Group (P0):** `Dashboard`, `Inbox`, `Today` (with live count badge), `Upcoming`, `All Tasks`, `Completed`, `Trash`.
- **Assistant Group:** `Assistant` (opens/focuses Agentic Workspace + recent conversations list from `GET /api/conversations`).
- **P1 Section (Collapsed/Hidden Until Enabled):** `Projects`, `Habits & Goals`, `Insights`.
- **Footer Controls:** Quick Mode Toggle (`Traditional` / `Agentic` / `Split`), Theme & Ambient Time-of-Day indicator, Settings trigger (Density, Sound, Haptics, Timezone).

### 2.3 Mobile Floating Bottom Navigation
- Mobile is **not** a compressed desktop sidebar (`PRD.md` §8.2):
  - **Floating Pill Dock** anchored above `env(safe-area-inset-bottom)` with `4` primary slots + `1` elevated circular/pill action:
    1. `Today` (Home/Focus)
    2. `Tasks` (opens view switcher sheet: Inbox / Upcoming / All / Completed / Trash)
    3. **Center Primary Trigger (`+` / `⌘`)**: Single tap opens Quick Add Task; long-press or swipe-up opens the **Expandable Command Bar / Voice Input** (`Phase 3D` voice capture).
    4. `Assistant` (switches to focused full-screen Agentic Conversation screen)
    5. `Menu` (Dashboard stats, Density, Theme, Sound/Haptics settings)
  - Auto-hides gently on downward scroll inside long task lists and reappears on upward scroll or tap (`touch-action: manipulation`, minimum `44×44px` hit targets).

### 2.4 Adaptive Content Density & Dashboard Layout
- **Adaptive Density (`data-density="comfortable" | "compact"`):**
  - Mobile defaults to `comfortable` (`>= 48px` row height, `>= 44×44px` controls).
  - Desktop defaults to `comfortable` with a one-click header toggle to `compact` (`36px` row height, condensed inline metadata).
- **Adaptive Dashboard:**
  - **Header Band:** Time-of-day greeting (subtle ambient wash from `MDS-V2` §3.4) + Today's Focus summary (`N due today`, `M overdue` if > 0, `K completed`).
  - **Primary Grid (`1 col` mobile, `2 col` tablet, `12-col` desktop):**
    - *Focus Now / Overdue Queue* (top priority P0 tasks sorted by `dueAt` + `priority`).
    - *Daily Plan / Timeline Preview* (tasks with `scheduledStartAt`/`scheduledEndAt` or `dueAt` today).
    - *Quick Capture + Natural Language Prompt Bar* (accepts manual title or switches smoothly into Agentic prompt).
    - *P0 Completion Summary* (factual counts from P0 queries — zero fabricated analytics).

---

## 3. Section C — Component System (`shadcn/ui` Composition)

All components follow `shadcn` rules (`FieldGroup` + `Field`, `InputGroup`, semantic CSS variables, `data-icon`, no `space-y-*` where `flex gap-*` applies, and accessible `Title` on all overlays).

| Component | `shadcn/ui` Base | Key Variants, States & Backend Contract Mapping |
|---|---|---|
| **Buttons** | `Button` | `default` (Cobalt Slate), `secondary` (Stone subtle), `ghost`, `outline`, `destructive` (Crimson Terracotta). Sizes `sm`, `default`, `lg`, `icon`. Pending async calls compose `Spinner` + `disabled` (never optimistic fake success on destructive actions). |
| **Inputs & Forms** | `FieldGroup`, `Field`, `InputGroup`, `Input`, `Textarea`, `Select` | Validation errors bind `data-invalid` + `aria-invalid` + inline `FieldDescription` mapped from Zod/`VALIDATION_ERROR`. Title input enforces `1..200` chars (`MAX_TASK_TITLE_LENGTH`), description `<= 10,000` chars. |
| **Task Row** | Custom list item + `Checkbox` / Status Glyph + `Badge` | **Things 3 / Linear Hybrid:** Left circular status button (`TODO` / `IN_PROGRESS` / `BLOCKED` / `COMPLETED`), middle title (`500` weight, `truncate` or 2-line wrap on mobile), right inline metadata (`dueAt` formatted in user timezone, crimson if `isTaskOverdue`, restrained priority icon, `parentTaskId` breadcrumb if subtask). Hover/focus reveals quick actions (`Complete`, `Schedule`, `More`); touch devices expose swipe-right complete / swipe-left Trash + `...` menu button (never hover-only). |
| **Expanded Task Card** | `Card` / `Sheet` / Inline Expansion (`Flip`) | **Hybrid Task Presentation:** Smoothly expands from a Task Row into an elevated `E2` card (Desktop inline/right-panel; Mobile bottom sheet). Edits `title`, `description`, `status`, `priority`, `dueAt`, `scheduledStartAt`/`scheduledEndAt` via sparse `PATCH /api/tasks/:id` sending `expectedVersion`. Shows `409 Conflict` reload banner if version changed externally (e.g., via Agentic Mode). In Trash (`deletedAt !== null`), disables edit fields and offers `Restore` + `Purge Permanently` (`202` → `TASK_PURGE` confirmation). |
| **Timeline** | Vertical Day Grid + Time-Block Cards | Displays tasks with `scheduledStartAt`–`scheduledEndAt` or `dueAt` along hourly slots (`06:00–23:00`) in explicit user timezone (`NFR-TIME-001`). Drag-to-reschedule (Desktop pointer + accessible keyboard time-picker alternative) patches `scheduledStartAt`/`scheduledEndAt` + `expectedVersion`. |
| **Dialogs & Confirmation Sheets** | `Dialog` / `AlertDialog` / `Drawer` | Always declares `DialogTitle` / `DrawerTitle`. Used for Traditional destructive `Purge Permanently` (`TASK_PURGE`) and confirmation review. |
| **Popovers & Menus** | `Popover`, `DropdownMenu`, `ContextMenu` | Used for priority picker (`LOW`..`URGENT`), status selector, date/time preset picker (`Today`, `Tomorrow`, `Next Week`, `Custom`), and density/theme switcher. Items strictly inside `*Group`. |
| **Notifications** | `Toast` (`sonner` / Base toast) + `Alert` | **Transient Toasts (E3):** Non-blocking confirmations (`Task completed`, `Moved to Trash` with `Undo` calling `/restore`), auto-dismiss `4s` (paused on hover/focus). **Persistent Inline Alerts:** Network/stream error, `409` stale version conflict, or `READY` degraded mode. |
| **Command Bar (`⌘K`)** | `Command` (`CommandDialog` / Expandable Pill) | **Linear-Inspired Hybrid:** Opens via `⌘K` / `Ctrl+K` or header/dock trigger. Dual-intent input: type to filter views/tasks/actions instantly (`Go to Today`, `Create task...`, `Switch to Compact`), OR press `Tab` / `Ask AI:` prefix to expand fluidly (macOS-Dock language) into an inline Agentic prompt without leaving the current screen. |
| **Assistant Interface** | `MessageScroller`, `Message`, `Bubble`, `Trace`, `TraceLine` | Distinctly renders Layer 1 (progressive markdown prose), Layer 2 (`data-agent-activity` subtle status strip showing active agent e.g. `Task Agent`), Layer 3 (`data-tool-lifecycle` collapsible tool cards), and **Pending Confirmation Cards** (`TASK_DELETE`, `TASK_PURGE`). See §5 for full specification. |
| **Voice Controls** | Mic Pill + Live Waveform Bar + Locale/Auto-Detect + TTS Playback (`Play/Pause/Resume/Replay/Stop`) | Integrates into Command Bar, Floating Assistant, and Chat Composer (`Phase 3D`). Uses modular provider-agnostic adapters with deterministic mock adapters until `OD-010` is resolved per §5.3. |

---

## 4. Section E — Sound and Haptics Specification

### 4.1 Synthesis & Playback Architecture (`PRD.md` §8.6)
* **Audio Engine:** Pure **Web Audio API (`AudioContext`)** procedural synthesizer (sine/triangle oscillators + gentle exponential gain envelopes, `< 4 KB` code, **zero external MP3/WAV network fetches required** for UI SFX).
* **Ambient Soundscapes (Optional P1/User-Triggered):** Optional soft brown-noise / rain / warm café filter synthesized or streamed only on explicit user play (never auto-played).

### 4.2 Event Catalogue & Acoustic Profile

| Event | Trigger | Acoustic Profile (Web Audio API) | Haptic Pattern (`navigator.vibrate`) |
|---|---|---|---|
| **Button Click** | Primary CTA / nav tap | `12ms` soft filtered click (`900Hz → 400Hz`, `-24dB`) | `8ms` light tap |
| **Task Completion Chime** | `TODO/IN_PROGRESS → COMPLETED` | Two-note warm ascending major fifth (`C5 → G5`, soft triangle, `180ms` tail) | `[12, 24, 18]` crisp double-pulse |
| **Task Creation** | `POST /api/tasks` `201` | Subtle single soft pluck (`E5`, `90ms`) | `10ms` |
| **Delete / Trash** | `DELETE /api/tasks/:id` or confirmed purge | Low muted wood-tap (`220Hz → 140Hz`, `100ms`) | `20ms` |
| **Toggle / Mode Switch** | Traditional ↔ Agentic / Density / Switch | Crisp mechanical detent (`600Hz`, `15ms`) | `6ms` |
| **Notification / Confirmation Ready** | Pending confirmation card or reminder alert | Warm two-tone marimba bell (`D5 → A5`, `240ms`) | `[15, 40, 15]` |
| **Subtle Panel Transition** | Command bar / Dock expansion | Ultra-soft airy breath sweep (`80ms`, `-30dB`, opt-in) | None |

### 4.3 Defaults, User Controls & Platform Limitations (`OD-026`)
* **Default Settings (`PRD.md` §8.6):** **Both Sound Effects and Haptics MUST default to OFF (`false` / quiet)** until explicitly enabled by the user (pending PO confirmation in `OD-026`).
* **Independent Controls:** Separate toggles in Settings: `UI Sound Effects` (with `Volume` slider `0–100%`), `Ambient Focus Audio`, and `Haptic Feedback`.
* **Browser & Device Limitations:**
  - **Autoplay Policy:** `AudioContext` initializes/resumes **only inside a user gesture handler** (`click` / `keydown` / `touchend`), failing silently without console errors if blocked.
  - **iOS Safari / Desktop Browsers:** `navigator.vibrate` is **not supported on iOS Safari or most desktop browsers**. The UI must detect `'vibrate' in navigator` cleanly, never claim haptic support universally, and hide/mark unavailable toggles accurately on unsupported platforms.
  - **Reduced Motion / Silent Mode:** Respect hardware silent switches where observable; never force UI SFX over active voice input (`SpeechRecognition`) or TTS playback (`Phase 3D`).

---

## 5. Section F — Agentic and Voice Experience

> **Provider Neutrality Constraint:** `OD-010` remains **OPEN** (`AI_MODE=mock` in Phase 1/2). No provider brand names (Gemini/OpenAI/Anthropic) or hardcoded model IDs may appear in UI copy or client assumptions.

### 5.1 Three Hybrid Assistant Surfaces

1. **Traditional / Agentic Mode Toggle:**
   - Instant pill switch in header/sidebar (`Traditional` | `Split` | `Agentic`).
   - Switching modes **never drops unsaved drafts** and **automatically revalidates shared task lists** whenever an agentic tool mutation succeeds (`FR-TRAD-004`).
2. **Floating Assistant + Expandable Command Bar (`⌘K`):**
   - **Floating Assistant Pill** (bottom-right on Desktop/Tablet; integrated into Dock on Mobile): displays calm status (`Ask TO-DO` or active run spinner). Clicking expands via macOS-Dock spring geometry (`AMS-V1`) into a compact `400×520px` Assistant Drawer without leaving the current task view.
   - **Expandable Command Bar (`⌘K`):** Starts as a `560px` single-line palette; typing natural language (`"Move overdue tasks to tomorrow morning"`) expands smoothly into an inline streaming preview + `Open in Workspace` handoff button.
3. **Full-Screen Conversation Workspace:**
   - Dedicated split view: left Conversation History Sidebar (`GET /api/conversations`, bounded 30-message window display per `OD-008`), main message stream (`MessageScroller` with **upward-scroll auto-scroll pause** per `PRD.md` §8.4), and right Live Execution / Task Context drawer.

### 5.2 Streaming, Tool, Confirmation & Error States (`src/agent/orchestrator/stream-events.ts`)

| Stream / State Layer | Visual Component & Behavior | Contract Mapping |
|---|---|---|
| **Layer 1: LLM Text Stream** | Progressive token rendering inside `Bubble`; **zero per-token animation delay** (`FR-STREAM-006`). Includes `Stop` button (`AbortController` → `FR-STREAM-007`) while `RUNNING`. | Vercel AI SDK `UIMessage` text parts |
| **Layer 2: Agent Activity** | Subtle inline status chip above/inside assistant turn (`Task Agent · Step 2/8`, `Planning Agent · Analyzing schedule`). Expands smoothly on tap/click into full trace timeline. | `data-agent-activity` (`AgentActivityEventData`) |
| **Layer 3: Tool Lifecycle** | Compact `TraceLine` cards showing `toolId`, status icon (`STARTED` spinner, `COMPLETED` sage check, `FAILED` crimson alert), `durationMs`, and concise redacted summary. **Never renders "Done" unless `ok: true`.** | `data-tool-lifecycle` (`ToolLifecycleEventData`) |
| **Pending Confirmation Card** | Rendered whenever `deleteTask` or `/purge` returns `status: "confirmation_required"`. Displays `actionType` (`TASK_DELETE` / `TASK_PURGE`), target summary, live **10-minute expiry countdown** (`expiresAt`), and explicit **`Confirm`** (`destructive`) + **`Cancel`** (`outline`) buttons. On expiry (`EXPIRED`), disables actions and persists terminal badge. Never auto-confirmed by client or model. | `GET/POST /api/confirmations/:confirmationId/{confirm,cancel}` |
| **Error & Partial Output States** | Recoverable stream drop preserves partial streamed text (`FR-STREAM-004`), attaches `Partial response — connection interrupted` banner, and offers safe **`Retry`** (`clientRequestId` deduplication). `503 MODEL_UNAVAILABLE` shows friendly fallback + one-click `Switch to Traditional Mode`. | `FR-AGENT-007`, `FR-AGENT-012`, `FR-STREAM-004`/`005` |

### 5.3 Complete Voice Experience & Multilingual Interaction (`CF-08` — Phase 3D)

* **Governance & Provider Neutrality:**
  - Per PO decision **`CF-08`**, complete voice functionality is included in **Phase 3 (`Phase 3D`)**, while `SRS.md` (`FR-VOICE-001`–`004` `Later`) is preserved unchanged and reconciled explicitly via [REQUIREMENTS_TRACEABILITY_MATRIX.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/REQUIREMENTS_TRACEABILITY_MATRIX.md) and formal PO sign-off.
  - **`OD-010` remains `OPEN`:** No paid STT/TTS/LLM provider may be hardcoded or selected silently. Voice architecture uses modular interfaces (`SpeechRecognitionAdapter`, `SpeechSynthesisAdapter`, `AudioPlaybackController`, `AudioSessionManager`, `LanguageDetectionAdapter`, `VoiceConfig`) backed by browser Web Speech APIs (where supported) and **deterministic mock adapters** for automated Phase 3 tests. Features dependent on external neural voices are documented as unverified until `OD-010` closes.
* **Voice Input & Recording Lifecycle:**
  - Microphone permission handling (`NotAllowedError` inline explanation, zero modal spam), start/stop/cancel recording controls, live minimalist 5-bar RMS waveform (`AnalyserNode` — zero glowing neon orbs), recording error recovery & retry, live/final transcript preview, **editable transcript before sending (`FR-VOICE-003` — auto-send strictly OFF by default)**, and quiet unsupported-browser fallback (`Mic unavailable on this browser — type or dictate via OS keyboard`).
* **Voice Output & Playback Controls:**
  - Progressive text rendered alongside generated audio; streaming audio supported where the selected provider/architecture supports it without delaying text output (`FR-STREAM-006`).
  - Full playback controls: **Play**, **Pause**, **Resume**, **Replay**, **Stop**, audio loading indicators, and playback failure handling with text-only fallback.
  - Sentence-level text/audio highlight sync (`onboundary` with graceful whole-message active state fallback); starting microphone input pauses/stops active TTS playback to avoid acoustic echo.
* **Multilingual Support, Code-Switching, Language Matching & Regional Quality:**
  - **Supported Languages:** **English (`en-IN`, `en-US`)**, **Hindi (`hi-IN`)**, **Marathi (`mr-IN`)**, **Hinglish**, **Minglish**, and natural conversational code-switching (both text and voice), plus `"Noto Sans Devanagari"` font fallback.
  - **Automatic Conversational Language Adaptation:** Detects conversational language shifts automatically without forcing manual language re-selection on every turn, while offering explicit user preferences/overrides (`Auto` | `EN-IN` | `हिन्दी` | `मराठी`).
  - **Regional Speech Quality Goal & Honest Caveat:** Prioritizes natural Indian English, Hindi, and Marathi cadence and regional pronunciation, **explicitly noting that regional pronunciation fidelity cannot be claimed as verified until evaluated with real `OD-010` provider voices and evaluation samples**.

---

## 6. Section G — Accessibility & Performance (`OD-027`)

### 6.1 Accessibility Specification (Target: WCAG 2.2 Level AA)
| Criterion | Implementation Requirement |
|---|---|
| **Contrast (1.4.3, 1.4.11)** | `>= 4.5:1` normal text, `>= 3:1` large text & UI borders/icons across Light, Dark, and all 4 Time-of-Day themes. |
| **Keyboard Navigation (2.1.1, 2.4.7, 2.4.11)** | Full Tab/Shift+Tab navigation, visible `2px` `--accent-primary` focus ring (`outline-offset: 2px`), Focus Not Obscured (`scroll-padding` above mobile floating dock & sticky headers), `⌘K` / `Ctrl+K` command bar, `J`/`K` or Arrow roving focus in task lists, `Space`/`X` complete, `Escape` closes top overlay and restores trigger focus. |
| **Drag-and-Drop Alternative (2.5.7)** | Every Kanban/Timeline drag action has an accessible **keyboard/menu alternative** (`Move to status...` / `Reschedule time...`). |
| **Target Size (2.5.8)** | Minimum `24×24px` CSS pointer target on desktop, **`>= 44×44px` touch target** on mobile/tablet controls. |
| **Screen-Reader & Streaming Semantics (4.1.2, 4.1.3)** | Semantic `<main>`, `<nav>`, `<aside>`, headings `h1→h3`. **Never wire raw `aria-live="assertive"` to every streamed token**; announce turn start/completion/error and confirmation prompts politely via a debounced `aria-live="polite"` status region. |
| **Reduced Motion (2.3.3)** | `@media (prefers-reduced-motion: reduce)` + explicit in-app `Reduce Motion` toggle disables spatial expansions, parallax, Lenis smooth wheel, and spring overshoots (using instant/120ms opacity crossfades). |

### 6.2 Frontend Performance & Mobile Browser Budgets
* **Bundle-Size Discipline:** Core initial route JS target **`<= 160 KB` gzipped** (`OD-027`). Proposed `GSAP`, `Flip`, `LazyMotion`, `Lenis` (`CF-05`), and selective `Three.js` (`CF-06`) must be performance-conscious; **`Three.js` MUST be lazy-loaded (`next/dynamic`, `ssr: false`) and never bundled into the initial route or non-3D routes**.
* **Client Data Fetching (`CF-02`):** `swr@2.5.1` is reconciled per PO decision (`CF-02`) for centralized typed fetchers, error normalization, mutation-based cache updates, safe optimistic updates only, `expectedVersion` + HTTP `409` handling, and cross-mode revalidation after Agentic mutations (`FR-TRAD-004`).
* **Streaming Performance:** Zero layout thrashing (`getBoundingClientRect` / `Flip`) during active token streaming; use memoized message rows and `requestAnimationFrame`-throttled scroll-follow that immediately yields to user upward scroll.
* **Mobile Browser Constraints:** Use `100dvh` instead of `100vh` (Safari address-bar resilience), `env(safe-area-inset-*)` padding, `overscroll-behavior-y: contain` in drawers/chat scrollers, and graceful `visualViewport` resize handling when mobile virtual keyboard opens.

---

## 7. Requirement Traceability, Decisions & Acceptance Criteria

| ID | Mapping | Status |
|---|---|---|
| `FR-VIEW-001`–`003`, `FR-TRAD-001`–`004` | §2 Responsive views, §3 Traditional components & shared services | P0 (List/Search/Views) / P1 (Kanban/Calendar/Bulk) |
| `FR-AGENT-009`–`012`, `FR-STREAM-001`–`007` | §5 Assistant surfaces, 3-layer streaming, confirmation cards, error recovery | P0 Backend Ready |
| `FR-VOICE-001`–`004` | §5.3 Complete Phase 3D voice experience (`en`, `hi`, `mr`, Hinglish, Minglish), `auto-send = false`, modular adapters + deterministic mocks (`OD-010` `OPEN`) | `Later` in `SRS.md` / Expanded to **Phase 3D** per `CF-08` (RTM + PO Sign-Off) |
| `NFR-A11Y-001`, `NFR-UX-001`, `NFR-STREAM-001` | §6 WCAG 2.2 AA, approved browser matrix, `<= 160 KB` budget, unblocked streaming | Reconciled `OD-027` (Awaiting Formal Package Sign-Off) |
| `OD-025`, `OD-026`, `OD-027`, `OD-010` | Formal Entry-Gate package, Sound/Haptics, Accessibility/Browser matrix, AI/Voice provider | **Not Formally Closed Yet (Awaiting Formal PO Approval)** |

* **Conflicts Reconciled (`CF-01`–`CF-08` Register in [OD-025_DESIGN_APPROVAL_CHECKLIST.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/OD-025_DESIGN_APPROVAL_CHECKLIST.md)):**
  1. **`CF-02` & `CF-07` (`SWR` & Compatibility Audit):** `swr@2.5.1` approved by PO for client fetching (`CF-02`); mandatory peer compatibility verified in `PHASE_3_DEPENDENCY_COMPATIBILITY_REPORT.md` (`CF-07`).
  2. **`CF-03` (Timeline vs. Kanban/Calendar):** Timeline read view included in Phase 3B; Kanban & Calendar formally deferred per PO decision.
  3. **`CF-04` (Sound & Haptics):** OFF by default and independently configurable per PO decision (`OD-026` formal sign-off tracked).
  4. **`CF-08` (Complete Phase 3 Voice):** Complete voice architecture & deterministic mock adapters scheduled in Phase 3D (`SRS.md` preserved unchanged; reconciled via RTM & PO approval; `OD-010` remains `OPEN`).
* **Acceptance Criteria for `FES-V1`:**
  1. All 15 P0 API endpoints, `expectedVersion`/`409` handling, and 3 stream layers map 1:1 to explicit UI components and error states.
  2. Mobile, Tablet, Desktop, and Wide layouts operate without horizontal overflow or hover-only dependencies (`>= 44×44px` touch targets).
  3. Complete Phase 3D voice UX preserves `auto-send = false` default, provider neutrality (`OD-010` `OPEN`), deterministic mock testability, and honest regional fidelity caveats.
