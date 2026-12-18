# Phase 3 Design Documentation Remediation Report

- **Project:** TO-DO *(temporary name; official name pending Product Owner approval)*
- **Repository:** `/Users/apple/Documents/Projects/TO-DO_Agent`
- **Date:** 2026-12-17
- **Scope:** Documentation-only consistency and accuracy remediation across the five Phase 3 design deliverables.
- **Final Status:** **`DOCUMENTATION REMEDIATION COMPLETE — AWAITING PRODUCT OWNER APPROVAL`** *(No frontend implementation is authorized.)*

---

## 1. Files Reviewed

### Phase 3 Deliverables Remediated (Updated In Place)
1. [MASTER_DESIGN_SYSTEM_V2.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/MASTER_DESIGN_SYSTEM_V2.md) (`MDS-V2` → `2.0.1-draft`)
2. [FRONTEND_EXPERIENCE_SPECIFICATION.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/FRONTEND_EXPERIENCE_SPECIFICATION.md) (`FES-V1` → `1.0.1-draft`)
3. [ANIMATION_AND_MOTION_SPECIFICATION.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/ANIMATION_AND_MOTION_SPECIFICATION.md) (`AMS-V1` → `1.0.1-draft`)
4. [FRONTEND_SKILLS_AND_TOOLING_REGISTER.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/FRONTEND_SKILLS_AND_TOOLING_REGISTER.md) (`FSTR-V1` → `1.0.1-draft`)
5. [OD-025_DESIGN_APPROVAL_CHECKLIST.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/OD-025_DESIGN_APPROVAL_CHECKLIST.md) (`OD025-CHK` → `1.0.1-draft`)

### Governing Baseline Documents Preserved Unchanged
- [PRD.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/PRD.md), [SRS.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/SRS.md), [IMPLEMENTATION_ROADMAP.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/IMPLEMENTATION_ROADMAP.md), [OPEN_DECISIONS_REGISTER.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/OPEN_DECISIONS_REGISTER.md), [technical_debt.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/technical_debt.md), and [package.json](file:///Users/apple/Documents/Projects/TO-DO_Agent/package.json).

---

## 2. Corrections Made

| Area | Document(s) Updated | Exact Remediation Applied |
|---|---|---|
| **A. Checklist Completeness (`CF-04`, `CF-07`)** | [OD-025_DESIGN_APPROVAL_CHECKLIST.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/OD-025_DESIGN_APPROVAL_CHECKLIST.md) | Updated §3 heading to `CF-01`–`CF-08`, added explicit `CF-04` (Sound & haptics `PRD.md` §8.6 vs. `OD-026`) and `CF-07` (React `19.3.1` & TypeScript `6.0.3` compatibility check) rows, and added a unified `Current Status` (`OPEN`), `Recommendation`, and `PO Decision` column for every `CF-01`–`CF-08` and `OD-026`/`OD-027` item. |
| **B. Skills & Tooling Register Clarity** | [FRONTEND_SKILLS_AND_TOOLING_REGISTER.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/FRONTEND_SKILLS_AND_TOOLING_REGISTER.md) | Replaced the misleading `ZERO SKILLS, PLUGINS, OR PACKAGES INSTALLED` header with `NO NEW SKILLS, PLUGINS, OR PACKAGES WERE INSTALLED DURING THIS DOCUMENTATION TASK.` Clearly separated: (1) `Previously Installed Frontend Skills` (6 verified skills), (2) `Existing Repository Dependencies` (`package.json`), (3) `Proposed Phase 3 Dependencies (NOT Installed)`, and (4) `Dependencies Awaiting Product Owner Decision & Compatibility Verification`. |
| **C. Voice Scope Reconciliation (`FR-VOICE-001`–`004` `Later`)** | [FRONTEND_EXPERIENCE_SPECIFICATION.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/FRONTEND_EXPERIENCE_SPECIFICATION.md), [OD-025_DESIGN_APPROVAL_CHECKLIST.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/OD-025_DESIGN_APPROVAL_CHECKLIST.md) | Distinguished **Phase 3 voice-ready UI design** from **future mic/STT/TTS implementation** (`Later` in `SRS.md`), explicitly documented the **recommended text-first Phase 3 boundary** (`CF-08` Option A) without modifying `SRS.md`, and preserved provider neutrality (`OD-010` `OPEN`). |
| **D. Motion Architecture Reconciliation** | [ANIMATION_AND_MOTION_SPECIFICATION.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/ANIMATION_AND_MOTION_SPECIFICATION.md), [FRONTEND_EXPERIENCE_SPECIFICATION.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/FRONTEND_EXPERIENCE_SPECIFICATION.md), [FRONTEND_SKILLS_AND_TOOLING_REGISTER.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/FRONTEND_SKILLS_AND_TOOLING_REGISTER.md), [OD-025_DESIGN_APPROVAL_CHECKLIST.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/OD-025_DESIGN_APPROVAL_CHECKLIST.md) | Replaced `APPROVE` wording in `AMS-V1` with `PROPOSED`, removed the contradictory `"optional Three.js"` phrase in `FES-V1` §6.2, and standardized classifications across all docs: **GSAP + `CustomEase` + `Flip`** (`Proposed — Selective Use`), **Framer Motion `LazyMotion`** (`Proposed — Component Interactions`), **Native CSS** (`Recommended Baseline`), **GSAP `ScrollTrigger`** (`Conditional — Restrained`), **Lenis** (`Conditional — Recommended Omission`), and **Three.js** (`Rejected / Deferred`). |
| **E. Data Fetching & Peer Compatibility (`CF-02`, `CF-07`)** | [MASTER_DESIGN_SYSTEM_V2.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/MASTER_DESIGN_SYSTEM_V2.md), [FRONTEND_EXPERIENCE_SPECIFICATION.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/FRONTEND_EXPERIENCE_SPECIFICATION.md), [ANIMATION_AND_MOTION_SPECIFICATION.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/ANIMATION_AND_MOTION_SPECIFICATION.md), [FRONTEND_SKILLS_AND_TOOLING_REGISTER.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/FRONTEND_SKILLS_AND_TOOLING_REGISTER.md), [OD-025_DESIGN_APPROVAL_CHECKLIST.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/OD-025_DESIGN_APPROVAL_CHECKLIST.md) | Consistently documented that `SWR` (`PRD.md` §9) is **not installed** and remains a **proposal pending PO approval**, and that all proposed Phase 3 packages must pass **React `19.3.1` + TypeScript `6.0.3`** peer compatibility checks prior to installation. |
| **F & G. Direction & Governance Preservation** | All 5 documents | Preserved Things 3 / Linear / Sunsama / Minimal references, hybrid navigation/dashboard/density/task/assistant specs, 4 ambient themes, anti-AI-slop rules, parallax/velocity rules, and kept `OD-025`, `OD-026`, `OD-027`, `OD-010`, and `CF-01`–`CF-08` strictly `OPEN`. |

---

## 3. Conflicts `CF-01` Through `CF-08` — Unified Status Register

| Conflict ID | Summary | Current Status | Consistent Recommendation Across Docs |
|---|---|---|---|
| `CF-01` | Product display name drift (`TO-DO` in `PRD.md` vs. `"Nudge"` in `src/agent/agents/agent-registry.ts` line 7) | **`OPEN`** | PO confirms official UI brand name before Phase 3 UI copy implementation |
| `CF-02` | `SWR` listed in `PRD.md` §9 but not installed in `package.json` | **`OPEN`** | Remains a proposal; approve installing `swr` in Phase 3 setup after `CF-07` check |
| `CF-03` | `PRD.md` §6.2 lists Kanban/Calendar without P1 tag vs. `SRS.md` `FR-VIEW-002` `P1` | **`OPEN`** | Recommend Option A (P0 views + Timeline read view in Phase 3A; Kanban/Calendar in P1) |
| `CF-04` | Sound & haptics defaults (`PRD.md` §8.6 off/quiet vs. `OD-026` `OPEN`) | **`OPEN`** | Reconcile by preserving OFF/quiet default (`PRD.md` §8.6) and resolving `OD-026` tones/persistence |
| `CF-05` | `Lenis` listed in `PRD.md` §8.4 vs. `MessageScroller` / mobile touch / a11y risk | **`OPEN`** | **Conditional — Recommended Omission** (`Option A`: native CSS scroll); `Option B` restricts to desktop outer shell |
| `CF-06` | `Three.js` (~150–170 KB+ gzip, WebGL/AI-slop risk vs. `PRD.md` §8.1) | **`OPEN`** | **Rejected / Deferred**; use `0 KB` CSS radial ambient washes |
| `CF-07` | React `19.3.1` & TypeScript `6.0.3` peer compatibility with proposed Phase 3 dependencies | **`OPEN`** | Verify exact pinned peer compatibility (`npm ls --all`) before any Phase 3 `npm install` |
| `CF-08` | `FR-VOICE-001`–`004` (`Later` in `SRS.md`) vs. Phase 3 voice-ready UI spec | **`OPEN`** | **Option A (Recommended):** Voice-ready UI spec + text-first Phase 3 boundary; defer STT/TTS wiring to Phase 3B/`Later` |

---

## 4. Open Product Owner Decisions Preserved

- **`OD-025`** (`OPEN`) — Phase 3 design references, tokens, screen flows, and motion stack (hard gate on Phase 3 coding).
- **`OD-026`** (`OPEN`) — Sound & haptics final tone set and preference persistence.
- **`OD-027`** (`OPEN`) — Supported browser/device matrix and WCAG 2.2 AA conformance sign-off.
- **`OD-010`** (`OPEN`) — LLM provider/model selection (`AI_MODE=mock` preserved; provider-neutral frontend).
- **`CF-01`–`CF-08`** (`OPEN`) — All 8 conflicts documented above.

---

## 5. Cross-Document Consistency Audit Results

| Check | Result | Verification Summary |
|---|---|---|
| 1. Terminology & status labels | **PASS** | `Proposed`, `Recommended`, `Conditional — Recommended Omission`, and `Rejected/Deferred` align across all 5 docs. |
| 2. Conflict parity (`CF-01`–`CF-08`) | **PASS** | All 8 conflicts are tracked consistently, with `OD-025_DESIGN_APPROVAL_CHECKLIST.md` containing the complete `CF-01`–`CF-08` table. |
| 3. Requirements traceability | **PASS** | `FR-*`, `NFR-*`, and `OD-*` mappings match `PRD.md`, `SRS.md`, and `OPEN_DECISIONS_REGISTER.md` without altering approved requirements. |
| 4. Proposed vs. approved separation | **PASS** | `AMS-V1`, `FSTR-V1`, and `OD025-CHK` clearly mark all new tokens/libraries as **proposed** and `OPEN`. |
| 5. Phase 3 restrictions | **PASS** | All 5 documents state Phase 3 coding is blocked pending `OD-025`. |
| 6. No false installation claims | **PASS** | `FSTR-V1` and all specs state no new skills, plugins, or npm packages were installed. |
| 7. Voice scope boundary | **PASS** | `FES-V1` and `OD025-CHK` preserve `SRS.md` `Later` status for `FR-VOICE-001`–`004` via the text-first Phase 3 boundary. |

### Remaining Non-Blocking Notes
- Existing repository files outside this Phase 3 design set (such as pre-existing staged environment verification files from earlier checkpoints and `README.md` doc-count typo noted in `technical_debt.md`) were intentionally left untouched.

---

## 6. Execution & Repository Integrity Confirmation

Verified via completion-gate checks (`ls`, `grep`, `git status -s`, `git branch --show-current`):
- **Application Source Code (`src/**`, `tests/**`):** **0 modifications.**
- **Approved Specs & DB (`docs/PRD.md`, `docs/SRS.md`, `drizzle/**`, `generated/OPEN_DECISIONS_REGISTER.md`):** **0 modifications.**
- **Dependencies, Skills & Plugins (`package.json`, `package-lock.json`, `~/.gemini`, `~/.agents`):** **0 installations or edits.**
- **`.env*` Secrets:** **Never read, printed, or exposed.**
- **Git State:** Remained on branch `main` at `eafd38a`; **0 files staged, committed, amended, or pushed.**

**Final Status:** **`DOCUMENTATION REMEDIATION COMPLETE — AWAITING PRODUCT OWNER APPROVAL`** *(No frontend implementation is authorized.)*
