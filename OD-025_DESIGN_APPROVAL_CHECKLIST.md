# OD-025 Design Approval Checklist — Karya Phase 3 Entry Gate

- **Document ID:** `OD025-CHK`
- **Version:** `1.2.0`
- **Status:** **FORMALLY APPROVED BY PRODUCT OWNER (`2026-12-17` Master Phase 3 Authorization; `OD-010` Remains `OPEN`)**
- **Target Gate:** `OD-025` *(Hard Gate blocking Phase 3 Frontend Coding per `IMPLEMENTATION_ROADMAP.md` §1.8 & `OPEN_DECISIONS_REGISTER.md` §4)*, plus co-gated **`OD-026`** and **`OD-027`**
- **Project:** **Karya** *(official product name per PO decision `CF-01`; previous working name: TO-DO (SHREYZ))*
- **Last Updated:** 2026-12-17
- **Cross-References:**
  - [MASTER_DESIGN_SYSTEM_V2.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/MASTER_DESIGN_SYSTEM_V2.md) (`MDS-V2`)
  - [FRONTEND_EXPERIENCE_SPECIFICATION.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/FRONTEND_EXPERIENCE_SPECIFICATION.md) (`FES-V1`)
  - [ANIMATION_AND_MOTION_SPECIFICATION.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/ANIMATION_AND_MOTION_SPECIFICATION.md) (`AMS-V1`)
  - [FRONTEND_SKILLS_AND_TOOLING_REGISTER.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/FRONTEND_SKILLS_AND_TOOLING_REGISTER.md) (`FSTR-V1`)
  - [OPEN_DECISIONS_REGISTER.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/OPEN_DECISIONS_REGISTER.md) | [IMPLEMENTATION_ROADMAP.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/IMPLEMENTATION_ROADMAP.md)

---

## 1. Version History

| Version | Date | Author | Summary | Status |
|---|---|---|---|---|
| `1.0.0-draft` | 2026-12-17 | Design & Architecture Lead | Consolidated PO approval checklist covering `OD-025`, `OD-026`, `OD-027`, conflicts `CF-01`–`CF-08`, cross-doc traceability, and Phase 3 entry/exit gates | Superseded by `1.0.1-draft` |
| `1.0.1-draft` | 2026-12-17 | Design & Architecture Lead | Remediation pass: added `CF-04` and `CF-07` explicitly, unified `CF-01`–`CF-08` statuses/recommendations, aligned motion/voice/data-fetching proposals (`SWR`, `Lenis` omission, `Three.js` rejection) | Superseded by `1.1.0-draft` |
| `1.1.0-draft` | 2026-12-17 | Design & Architecture Lead | Reconciled PO conversational decisions (`CF-01` Karya, `CF-02` SWR, `CF-03` Timeline/defer Kanban+Cal, `CF-04` Sound/Haptics OFF, `CF-05` Lenis, `CF-06` selective Three.js, `CF-07` audit, `CF-08` complete Phase 3 voice, `OD-027` WCAG 2.2 AA) and updated Morning/Afternoon/Evening/Night palettes; kept `OD-025`/`OD-026`/`OD-027` awaiting formal closure | Superseded by `1.2.0-draft` |
| `1.2.0-draft` | 2026-12-17 | Design & Architecture Lead | Added reconciled Phase 3 execution rules: `ai@7.1.5` Option A streaming, local-dev-only synthetic identity with automated safeguards, Phase 3C `"Nudge"` → `"Karya"` cleanup, and tagline exclusion; updated sign-off target to `PHASE 3A` | **Ready for Formal PO Sign-Off** |

---

## 2. `OD-025` Core Design Approval Checklist (Hard Gate)

| Check ID | Approval Item | Spec Reference | Proposed Default | PO Decision |
|---|---|---|---|---|
| `CHK-01` | **Design Direction & Anti-AI-Slop Rules** (Things 3, Linear, Sunsama, Minimal; zero purple-blue gradients, glowing orbs, or heavy glassmorphism) | `MDS-V2` §2.1 | Approve as specified | `[ ] APPROVED` / `[ ] REVISE` |
| `CHK-02` | **3-Layer Token Architecture & Neutral Stone/Obsidian Palette** (Light `#FCFCFA` / Dark `#111110`, Cobalt/Sage/Amber/Crimson/Teal semantic accents) | `MDS-V2` §3.1–3.3 | Approve as specified | `[ ] APPROVED` / `[ ] REVISE` |
| `CHK-03` | **4 Time-of-Day Ambient Themes (Pastel sRGB)** (Morning warm cream/soft yellow, Afternoon pale blue, Evening soft blush/rose, Night deep muted navy/obsidian + Auto/Pinned/Neutral) | `MDS-V2` §3.4 | Reconciled to Master Prompt §6 | `[ ] APPROVED` / `[ ] REVISE` |
| `CHK-04` | **Typography, Devanagari Fallback & Density Scales** (`Inter` / `Plus Jakarta Sans` + `Noto Sans Devanagari`, `JetBrains Mono` restricted, Comfortable vs. Compact) | `MDS-V2` §4–5 | Approve as specified | `[ ] APPROVED` / `[ ] REVISE` |
| `CHK-05` | **Adaptive Hybrid Navigation** (Desktop Sidebar, Tablet Rail+Drawer, Mobile Floating Bottom Pill Dock with `44×44px` touch targets) | `FES-V1` §2 | Approve as specified | `[ ] APPROVED` / `[ ] REVISE` |
| `CHK-06` | **Hybrid Task & Assistant Surfaces** (Task Row ↔ Expanded Card, Timeline, `⌘K` Expandable Command Bar, Floating Pill → Drawer, Split/Full Conversation Workspace) | `FES-V1` §3, §5.1 | Approve as specified | `[ ] APPROVED` / `[ ] REVISE` |
| `CHK-07` | **3-Layer Stream & Safety UI** (Progressive text, `data-agent-activity`, `data-tool-lifecycle` cards, `TASK_DELETE`/`TASK_PURGE` 10-min confirmation card, honest error/partial recovery) | `FES-V1` §5.2 | Approve as specified | `[ ] APPROVED` / `[ ] REVISE` |
| `CHK-08` | **Complete Phase 3D Voice & Multilingual Experience (`CF-08`)** (English, Hindi, Marathi, Hinglish, Minglish; auto language adaptation; STT/TTS playback controls; `auto-send = false` default; modular provider-agnostic adapters + deterministic mocks while `OD-010` `OPEN`) | `FES-V1` §5.3 | Reconciled to PO `CF-08` (`OD-010` `OPEN`) | `[ ] APPROVED` / `[ ] REVISE` |
| `CHK-09` | **Reconciled Motion Stack & Streaming Isolation (`CF-05`, `CF-06`)** (`GSAP` + `CustomEase` + `Flip` + `ScrollTrigger`, `Framer Motion LazyMotion`, Native CSS, `Lenis` desktop outer-shell only, selective lazy-loaded `Three.js`; `FR-STREAM-006` 0ms token delay) | `AMS-V1` §2–5 | Reconciled to PO `CF-05`/`CF-06` | `[ ] APPROVED` / `[ ] REVISE` |

---

## 3. Co-Gated Decisions (`OD-026`, `OD-027`) & Conflict Resolutions (`CF-01`–`CF-08`)

> **Governance Rule:** Conversational PO choices for `CF-01`–`CF-08` and `OD-027` are recorded below for reconciliation, **but `OD-025`, `OD-026`, `OD-027`, and `OD-010` are NOT formally closed until the Product Owner signs this Entry-Gate approval package and the Phase 3 Implementation Plan.**

| ID | Topic / Conflict | Reconciled PO Direction | Formal Closure Status | Formal PO Sign-Off |
|---|---|---|---|---|
| **`OD-026`** | **Sound & Haptics Defaults & Persistence** (`FES-V1` §4) | Both **OFF (`false`) by default**, independently configurable, Web Audio synthesized UI SFX + graceful haptic fallback | **Awaiting Formal Closure** | `[ ] CONFIRM FORMAL CLOSE` |
| **`OD-027`** | **Accessibility & Browser/Device Matrix** (`FES-V1` §6) | **WCAG 2.2 Level AA**; Chrome/Safari/Edge/Firefox (last 2 versions), iOS Safari 17+, Android Chrome; `<= 160 KB` initial route gzip JS target | **Awaiting Formal Closure** | `[ ] CONFIRM FORMAL CLOSE` |
| **`CF-01`** | **Official Product Name & Tagline Rule** | **Karya** *(previous working name: TO-DO; `"Nudge"` cleanup in Phase 3C; tagline "Turn intention into action." unapproved and **must not be introduced**)* | **Reconciled — Pending Formal Package Sign-Off** | `[ ] CONFIRM` |
| **`CF-02`** | **Client Data Fetching (`SWR`)** | **Use `swr@2.5.1`** for centralized fetching & cross-mode revalidation after mutations/Agentic actions | **Reconciled — Pending Formal Package Sign-Off** | `[ ] CONFIRM` |
| **`CF-03`** | **Timeline vs. Kanban & Calendar** | **Kanban and Calendar deferred; Timeline read view included** in Phase 3B over existing P0 `Task` timestamps | **Reconciled — Pending Formal Package Sign-Off** | `[ ] CONFIRM` |
| **`CF-04`** | **Sound & Haptics Default** | **OFF by default**, independently configurable (`PRD.md` §8.6 + `OD-026`) | **Reconciled — Pending Formal Package Sign-Off** | `[ ] CONFIRM` |
| **`CF-05`** | **`Lenis` Smooth Scrolling** | **Include `lenis@1.3.31`** strictly scoped to desktop outer shell (`syncTouch: false`, `data-lenis-prevent` on chat/nested scroll/mobile) | **Reconciled — Pending Formal Package Sign-Off** | `[ ] CONFIRM` |
| **`CF-06`** | **Selective `Three.js` 3D Elements** | **Include selective `three@0.187.0`**, lazy-loaded (`next/dynamic`), performance-conscious, zero glowing orbs/AI slop | **Reconciled — Pending Formal Package Sign-Off** | `[ ] CONFIRM` |
| **`CF-07`** | **Mandatory Dependency Compatibility Audit** | Audited in `PHASE_3_DEPENDENCY_COMPATIBILITY_REPORT.md` against `react@19.3.1`, `next@16.5.1`, `typescript@6.0.3`, `ai@7.1.5` | **Audit Complete — Pending Install Auth in 3A** | `[ ] CONFIRM` |
| **`CF-08`** | **Complete Phase 3 Voice Scope** | **Complete voice features included in Phase 3D** (modular, provider-agnostic while `OD-010` `OPEN`, deterministic mocks for tests, `SRS.md` unchanged and reconciled via RTM) | **Reconciled — Pending Formal Package Sign-Off** | `[ ] CONFIRM` |
| **`EXEC-01`** | **AI SDK Streaming Architecture** | **Option A:** Retain pinned `ai@7.1.5` and implement typed 3-layer streaming directly (`readUIMessageStream` / `parseJsonEventStream`), avoiding `@ai-sdk/react` version drift | **Reconciled — Pending Formal Package Sign-Off** | `[ ] CONFIRM` |
| **`EXEC-02`** | **Local Pre-Auth Synthetic Identity** | Permitted **exclusively in local development** with automated safeguards (`FailClosedIdentityResolver` blocks non-dev/test, `.env.example`/prod remain `disabled`) | **Reconciled — Pending Formal Package Sign-Off** | `[ ] CONFIRM` |
| **`EXEC-03`** | **Agent Prompt Branding Cleanup** | Replace stale `"Nudge"` label in `src/agent/agents/agent-registry.ts` with `"Karya"` inside approved **Phase 3C** scope | **Reconciled — Pending Formal Package Sign-Off** | `[ ] CONFIRM` |

---

## 4. Phase 3 Dependencies & Entry/Exit Acceptance Criteria

### 4.1 Hard Prerequisites Before Phase 3 Coding Starts (`IMPLEMENTATION_ROADMAP.md` §6)
1. **Phase 1 & Phase 2 Signed Off:** **DONE** (`ad23b6a` and `eafd38a` accepted).
2. **`OD-025` Approved:** This checklist signed off by Product Owner (including `CF-01`–`CF-08`, `OD-026`, `OD-027`).
3. **Phase 3 Implementation Plan Approved:** Task-by-task plan (`WP-3A`..`WP-3*`) reviewed and approved prior to creating `src/components/**` or `src/app/**/page.tsx`.
4. **Local Pre-Auth Testing Safeguards (`EXEC-02`):** Local synthetic identity is permitted exclusively in local development with automated fail-closed safeguards (`FailClosedIdentityResolver`, never enabled in `.env.example`, client code, or production).

### 4.2 Phase 3 Exit Gate Summary (`TESTING_STRATEGY.md` §3.8, §7)
- Zero business logic duplicated in client components; ESLint boundaries forbid UI → repo/service/DB imports.
- Traditional and Agentic modes share backend services cleanly (mutations in one immediately refresh the other via `SWR`).
- Confirmation cards enforce single-use `TASK_DELETE` / `TASK_PURGE` flow without auto-confirmation.
- `FR-STREAM-006` verified: zero animation delay on streamed tokens; upward-scroll auto-pause works.
- Component, responsive (`375px`–`1440px+`), WCAG 2.2 AA (`axe`/keyboard), reduced-motion, `npm run check`, `next build`, and `<= 160 KB` initial route gzip JS audit all pass.

---

## 5. Product Owner Sign-Off Block

- **Reviewer:** Product Owner
- **Decision:** `[x] APPROVED FOR PHASE 3A IMPLEMENTATION` (`Phase 3A`–`Phase 3G` Master Authorization, `2026-12-17`)
- **Formal Closures:** `OD-025`: `APPROVED` | `OD-026`: `APPROVED` | `OD-027`: `APPROVED` | `PHASE_3_MASTER_IMPLEMENTATION_PLAN.md`: `APPROVED`
- **Notes / Conditions:** `OD-010` remains `OPEN`; `TR-WP2D-01` carried; unapproved tagline *"Turn intention into action."* must not be introduced.
- **Date:** `2026-12-17`
