# Frontend Skills and Tooling Register — Karya

- **Document ID:** `FSTR-V1`
- **Version:** `1.1.0-draft` (Phase 3 Frontend Skills Governance & Verified Dependency Compatibility Register)
- **Status:** **PROPOSED FOR FORMAL `OD-025` APPROVAL — NO NEW SKILLS, PLUGINS, OR PACKAGES WERE INSTALLED DURING THIS TASK.**
- **Project:** **Karya** *(official product name per PO decision `CF-01`; previous working name: TO-DO (SHREYZ))*
- **Last Updated:** 2026-12-17
- **Cross-References:**
  - [MASTER_DESIGN_SYSTEM_V2.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/MASTER_DESIGN_SYSTEM_V2.md) (`MDS-V2`)
  - [FRONTEND_EXPERIENCE_SPECIFICATION.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/FRONTEND_EXPERIENCE_SPECIFICATION.md) (`FES-V1`)
  - [ANIMATION_AND_MOTION_SPECIFICATION.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/ANIMATION_AND_MOTION_SPECIFICATION.md) (`AMS-V1`)
  - [OD-025_DESIGN_APPROVAL_CHECKLIST.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/OD-025_DESIGN_APPROVAL_CHECKLIST.md) (`OD025-CHK`)
  - [package.json](file:///Users/apple/Documents/Projects/TO-DO_Agent/package.json) | [eslint.config.mjs](file:///Users/apple/Documents/Projects/TO-DO_Agent/eslint.config.mjs) | [AGENTS.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/AGENTS.md)

---

## 1. Version History & Governance Rule

| Version | Date | Author | Summary | Approval Status |
|---|---|---|---|---|
| `1.0.0-draft` | 2026-12-17 | Design & Architecture Lead | Catalogued 6 previously installed frontend skills and separated existing vs. proposed Phase 3 npm tooling | Superseded by `1.0.1-draft` |
| `1.0.1-draft` | 2026-12-17 | Design & Architecture Lead | Corrected header status wording, clearly partitioned previously installed skills, existing repo deps, proposed Phase 3 deps, and deps awaiting PO approval/compatibility check (`CF-02`, `CF-05`, `CF-06`, `CF-07`) | Superseded by `1.1.0-draft` |
| `1.1.0-draft` | 2026-12-17 | Design & Architecture Lead | Updated brand to **Karya** (`CF-01`), recorded verified npm registry versions & peer compatibility (`CF-07`), reconciled PO decisions (`swr@2.5.1`, `lenis@1.3.31`, selective `three@0.187.0`), flagged `ai@7.1.5` vs `@ai-sdk/react` and `eslint.config.mjs` boundary element gaps | **Pending Formal PO Entry-Gate Sign-Off (`OD-025` Not Closed)** |

> **Governance Rule:** **NO NEW SKILLS, PLUGINS, OR PACKAGES WERE INSTALLED DURING THIS DOCUMENTATION TASK.** All 6 skills in §2 were verified as previously installed in the local environment and inspected directly; all packages in §3.2–§3.3 remain **not installed** in `package.json`.

---

## 2. Previously Installed Frontend Skills Register (`6` Verified)

| # | Skill Name | Skill ID & Exact Path | Core Capabilities & Rules Observed | Intended Phase 3 Use in TO-DO | Precedence & Guardrails |
|---|---|---|---|---|---|
| 1 | **UI/UX Pro Max** | `ui-ux-pro-max`<br>`~/.agents/skills/ui-ux-pro-max/SKILL.md` | Searchable local design intelligence (styles, palettes, font pairings, UX guidelines, GSAP presets, chart types, stack rules; optional `MASTER.md` + page overrides via Python CLI). | Targeted UX outcome queries (`"focus not obscured"`, `"chip badge overflow"`, `"mobile touch targets"`, chart/data-viz accessibility) during Phase 3 planning and component design. | **Never override** `MDS-V2` / `PRD.md` approved palettes/references with generic generated presets; treat output strictly as advisory intelligence. |
| 2 | **Anthropic Frontend Design** | `frontend-design`<br>`~/.gemini/config/skills/frontend-design/SKILL.md` | Opinionated aesthetic direction, typographic restraint (`< 80ch`), anti-AI-slop calibration (bans generic SaaS cards, tracked-out ALL-CAPS eyebrows, `→` button crutches), plain-language UX copywriting. | Enforcing visual restraint, calm Things 3 / Minimal whitespace, and crisp active-voice UX copy across Traditional and Agentic surfaces. | Honoring the PO-approved brief (`MDS-V2` warm stone/obsidian + 4 time-of-day themes) always takes precedence over generic defaults. |
| 3 | **Impeccable** | `impeccable`<br>`~/.gemini/config/skills/impeccable/SKILL.md` | End-to-end UI craft director with modes (`Operate` for apps/dashboards, `Read` for prose) and verbs (`shape`, `audit`, `polish`, `quieter`, `harden`, `animate`, `adapt`, `optimize`, `clarify`). | Running `Operate`-mode UX/visual polish, responsive adaptation (`adapt`), copy refinement (`clarify`), and pre-ship visual review (`polish` / `audit`) once Phase 3 coding is authorized. | Must respect `MDS-V2` tokens (`DESIGN.md` / brief wins) and never bypass `OD-010`/`OD-025` gates. |
| 4 | **shadcn/ui** | `shadcn`<br>`~/.gemini/config/skills/shadcn/SKILL.md` | Component CLI composition & strict coding conventions: `FieldGroup`/`Field`, `InputGroup`, semantic tokens (no raw colors or manual `dark:` overrides), `gap-*` instead of `space-y-*`, `data-icon` on button icons, required `DialogTitle`/`SheetTitle`/`DrawerTitle`, and `MessageScroller`/`Message`/`Bubble`/`Trace`/`TraceLine` chat primitives. | Scaffolding and composing accessible UI primitives (`Button`, `Dialog`, `Sheet`, `Command`, `Popover`, `Toast`, `MessageScroller`, `Trace`) styled exclusively via `MDS-V2` semantic tokens. | Do not run `shadcn init` or install components until PO approves `OD-025` and opens Phase 3. |
| 5 | **Web Accessibility** | `accessibility`<br>`~/.gemini/config/skills/accessibility/SKILL.md` | Evidence-led WCAG 2.2 AA audit workflow (POUR principles, contrast `4.5:1` / `3:1`, accessible names, keyboard navigation, Focus Not Obscured, screen-reader landmarks/live regions, Lighthouse/axe snapshots). | Validating every Phase 3 component and screen against WCAG 2.2 AA (`FES-V1` §6.1), auditing keyboard flows (`⌘K`, list roving, drag alternatives), and verifying streaming ARIA-live politeness. | Automated scores alone do not prove WCAG conformance; pair with manual keyboard & reduced-motion verification. |
| 6 | **Vercel Web Design Guidelines** | `web-design-guidelines`<br>`~/.gemini/config/skills/web-design-guidelines/SKILL.md` | Offline snapshot (`references/command.md`, SHA-256 verified) of Vercel Web Interface Guidelines auditing files in terse `file:line` finding format. | Running pre-PR / pre-acceptance static interface reviews across `src/components/**` and `src/app/**` before Phase 3 sign-off. | Read bundled `references/command.md` offline; do not fetch external rules during audit runs. |

*(Note: A dedicated `flutter_a11y_agent` subagent also exists in the runtime environment, but is **not applicable** to TO-DO's Next.js/React web stack.)*

---

## 3. Repository Tooling Inventory (Installed vs. Proposed for Phase 3)

### 3.1 Existing Repository Dependencies (Currently Installed in `package.json`)
| Tool | Pinned Version | Current Role | Phase 3 Impact |
|---|---|---|---|
| `next` | `16.5.1` | App Router APIs & route typegen (`AGENTS.md` Next.js 16 breaking-change reminder active) | Hosts Phase 3 App Router UI layouts/pages; always consult `node_modules/next/dist/docs/` before writing Next.js 16 UI code |
| `react` / `react-dom` | `19.3.1` | UI runtime | Requires React 19-compatible `motion`/`shadcn` versions when installed |
| `ai` | `7.1.5` | Vercel AI SDK streaming (`AppUIMessage`, `UIMessageChunk`) | Powers client chat stream consumption (`useChat` / SDK v7 client primitives) |
| `zod` | `4.6.7` | Runtime schema validation | Shared validation contracts (`src/validation/*`) |
| `typescript` | `6.0.3` | Strict typechecking (`tsc --noEmit`) | Capped `< 6.1.0` by `eslint-config-next@16.5.1` (`technical_debt.md` §2) |
| `eslint` + `eslint-plugin-boundaries` | `9.39.5` / `7.4.5` | Import boundary enforcement | **Gap Identified (`Phase 3A`):** `boundaries/no-unknown-files` currently omits App Router UI files (`src/app/**/page.tsx`, `layout.tsx`, `src/hooks/**`), and `components` only imports `["components", "lib"]`. Phase 3A must register UI route elements in `eslint.config.mjs` and place shared client DTO/API fetch helpers in `src/lib/` while keeping repos/services/DB strictly forbidden. |
| `prettier` | `3.10.3` | Explicit file allowlist (`144` files in `format:check`) | Every new Phase 3 file must be explicitly appended to `format:check` |
| `vitest` | `5.1.2` | Unit/API/DB tests | Add React Testing Library / JSDOM component tests in Phase 3 |

### 3.2 Proposed Phase 3 Dependencies (NOT Installed — Baseline UI/Test Tooling, Audited `CF-07`)
| Proposed Package | Audited Registry Version | Peer Compatibility (`react@19.3.1`, `ts@6.0.3`, `node@24.19.0`) |
|---|---|---|
| `tailwindcss` + `@tailwindcss/postcss` | `4.3.5` | **PASS** (Next.js 16 native CSS/PostCSS pipeline) |
| `lucide-react` | `1.94.0` | **PASS** (`react: ^16.5.1..^19.0.0`) |
| `clsx` + `tailwind-merge` + `class-variance-authority` + `sonner` + `cmdk` + `@radix-ui/react-dialog` (`shadcn` CLI `4.24.1`) | `2.1.1` / `3.7.3` / `0.7.1` / `2.0.8` / `1.1.1` / `1.3.5` | **PASS** (`react@19` supported across all) |
| `@testing-library/react` + `@testing-library/jest-dom` + `jsdom` + `@playwright/test` + `@axe-core/playwright` | `16.3.3` / `8.0.0` / `31.3.0` / `1.66.0` / `4.14.1` | **PASS** (`react@19`, `vitest@^5`, `node>=22.12`) |

### 3.3 Reconciled PO-Approved Dependency Decisions (NOT Installed — Awaiting Formal Phase 3.0 Entry-Gate Sign-Off)
| Package / Candidate | Audited Version & Peers | Reconciliation & Decision Gate |
|---|---|---|
| `swr` | `2.5.1` (`react: ^16.11..^19.0.0`) | **`CF-02` (PO-Approved Direction):** Not installed. Client data fetching & cross-mode revalidation (`FR-TRAD-004`). |
| `gsap` + `@gsap/react` (`CustomEase`, `Flip`, `ScrollTrigger`) | `3.15.1` + `2.1.2` (`react: >=17`) | **`OD-025` (Proposed):** Not installed. Selective timeline/Dock transitions & restrained Dashboard scroll. |
| `motion` (`LazyMotion` + `domAnimation`) | `15.0.3` (`react: ^18..\|\|^19.0.0`, optional `remix`) | **`OD-025` (Proposed):** Not installed. Prefer `motion` (`LazyMotion`) for React 19 micro-interactions & mobile sheets. |
| `lenis` | `1.3.31` (`react: >=17`, optional `vue`/`@nuxt/kit`) | **`CF-05` (PO-Approved Direction):** Not installed. Desktop outer smooth scrolling only (`syncTouch: false`, `data-lenis-prevent` on chat/lists). |
| `three` + `@types/three` | `0.187.0` + `0.187.0` | **`CF-06` (PO-Approved Direction):** Not installed. Selective lazy-loaded 3D only (`next/dynamic`, `ssr: false`); excluded from initial `<= 160 KB` route. |
| **Streaming Client Strategy (`ai@7.1.5` vs. `@ai-sdk/react`)** | `ai@7.1.5` *(installed)* vs. `@ai-sdk/react@4.0.206` *(depends on `ai@7.1.10`, `@ai-sdk/provider`, `swr`)* | **Compatibility Finding (`CF-07`):** `ai@7.1.5` has no `./react` subpath; `@ai-sdk/react@4.0.206` pulls `ai@7.1.10` + `@ai-sdk/provider`. Recommend **using `readUIMessageStream` / `parseJsonEventStream` from already-installed `ai@7.1.5`** in a typed client hook (zero extra `@ai-sdk/*` deps), unless PO approves bumping `ai`. |

---

## 4. Requirement Traceability, Conflicts & Acceptance Criteria

* **Traceability:** `PRD.md` §9, `TESTING_STRATEGY.md` §3.1/§3.8, `AGENTS.md` (Next.js 16), `technical_debt.md` §2.
* **Conflicts & Audit Findings:**
  1. **`CF-02`, `CF-05`, `CF-06` (PO-Approved Choices, Pending Formal Package Sign-Off):** `swr@2.5.1`, `lenis@1.3.31` (scoped), and `three@0.187.0` (selective lazy-loaded) reconciled with `AMS-V1` & `FES-V1`.
  2. **`CF-07` (Audited Compatibility & `ai@7.1.5` Finding):** Full peer-dependency verification recorded in [PHASE_3_DEPENDENCY_COMPATIBILITY_REPORT.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/PHASE_3_DEPENDENCY_COMPATIBILITY_REPORT.md).
  3. **`eslint.config.mjs` Boundary Gap:** Phase 3A must register App Router UI routes and align `src/lib/` client DTO exports before adding UI files.
* **Acceptance Criteria:**
  1. All 6 previously installed skills are accurately documented with exact paths, intended roles, and precedence rules.
  2. Previously installed skills, existing repo dependencies, proposed Phase 3 dependencies, and dependencies awaiting approval are cleanly separated.
  3. ESLint boundary enforcement plan prevents frontend code from importing backend services/repositories/DB packages.
  4. **No new skills, plugins, or npm packages were installed during this documentation task.**
