# Technical Debt, Open Decisions & Deferred Items Register — TO-DO

**Last Updated:** 2026-12-17  
**Source Authority:** `generated/DOCUMENTATION_AUDIT_REPORT.md`, `generated/OPEN_DECISIONS_REGISTER.md`, `generated/REQUIREMENTS_TRACEABILITY_MATRIX.md`, `generated/WP_1A_IMPLEMENTATION_PLAN.md`–`WP_1E_IMPLEMENTATION_PLAN.md`, `WP_1E_IMPLEMENTATION_COMPLETION_REPORT.md`, `WP_1E_DOCUMENTATION_UPDATE_REPORT.md`, and `PHASE_1_FINAL_ACCEPTANCE_AND_CLOSURE_REPORT.md`

---

## 1. Active Phase 1 Open Decisions & Design Debt

| ID | Category | Description & Current State | Target Resolution Gate |
|---|---|---|---|
| `OD-010` | **LLM Provider & Model (`OPEN`)** | Provider/model not finalized (do not assume Gemini). Phase 1 (`WP-1A`–`WP-1E`, closed at `ad23b6a`) builds provider-agnostic `ModelFactory` + `MockLanguageModel` (`OD-009`), so **live LLM integration and non-mock production readiness remain blocked** until `OD-010` is approved. | Before live LLM integration |
| `OD-013` | **Priority Agent Write Scope (`APPROVED` for `WP-1D`) & Goal Ownership (`OPEN`)** | **Approved `2026-12-16` (Option A):** Priority Agent receives dedicated `updateTaskPriority` tool (`priority` + optional `expectedVersion` only; never general `updateTask`). Goal ownership between Habit/Planning Agent remains deferred (`OD-001`) and `OPEN`. | Priority: Resolved (`WP-1D`) / Goals: Deferred P1 |
| `OD-017` | **API Contract Specifics (`APPROVED` `2026-12-16` for `WP-1E`)** | All 5 sub-decisions (`OD-017-01`–`05` Option A) frozen and implemented in `WP-1E`: `/api/health` + Phase 1 `/api/ready`, auto-conversation on `/api/chat`, body `expectedVersion?: number`, sparse `PATCH`, `POST /api/tasks/[taskId]/purge` (`202` -> `TASK_PURGE` confirmation) + `GET /api/confirmations/[confirmationId]`. `If-Match` header support and persistent HTTP `Idempotency-Key` storage remain explicitly deferred to Phase 2 DB support. | `WP-1E` Done; `Idempotency-Key` / `If-Match` deferred to Phase 2 |
| `OD-018` | **Tool & Message Schema Versioning (`OPEN`)** | Phase 1 defaults (`version: 1` for tools, `partsSchemaVersion: 1`, `schemaVersion: 1` for SSE data chunks) enforced consistently in `WP-1D` & `WP-1E`; cross-version migration strategy remains deferred/open for Phase 2 persistence. | Phase 2 |
| `CR-04` | **Tool Result Envelope Alignment (Resolved `OD-WP1D-02`)** | `deleteTask` normalized cleanly as `ToolSuccess<{ status: "confirmation_required", confirmationId, actionType, resourceId, summary, expiresAt }>` per PO approval `2026-12-16`. | Resolved (`WP-1D`) |
| `TR-WP1A-01` | **UI-Free Next.js Route Typegen & Build Behavior** | Phase 1 forbids frontend UI (`src/components/`, UI pages). `WP-1E` verified `npx next typegen` cleanly across all 15 Next.js 16 App Router route modules (`✓ Types generated successfully`) plus `npm run check`; full `next build` page rendering waits for Phase 3 UI layout/pages (`OD-025`). | Typegen Verified (`WP-1E`); Full build Phase 3 |
| `TR-WP1A-02` | **Auto-Generated Untracked TS/Next Artifacts (Resolved)** | `*.tsbuildinfo` and `next-env.d.ts` (which imports `.next/types/`) added to `.gitignore` so local `next typegen` / `tsc --noEmit` artifacts are excluded cleanly without breaking CI. | Resolved (committed `ad23b6a`) |
| `TR-WP1B-01` | **Bounded In-Memory History & Diagnostic Seams (`C-13`–`C-18`)** | Implemented in `InMemoryStore` / `InMemoryUnitOfWork` (`src/repositories/in-memory/in-memory-store.ts`): bounded committed history pruned best-effort via `safeBestEffortPruneHistory` in `commitRoot`'s `finally`, plus optional non-throwing `UnitOfWorkHooks` (`onCleanupWarning`, `onPruneWarning`, and test seams) without polluting `UnitOfWork` or Phase 2 Drizzle contracts. | Implemented in `WP-1B` |

---

## 2. Tooling & Maintenance Debt (`WP-1A` Pinning Constraints)

1. **ESLint Major Cap (`eslint@9.39.5` vs `10.x`):**
   - `eslint-config-next@16.5.1` bundles `eslint-plugin-react@7.37.5` (`^9.7` ceiling), `eslint-plugin-import@2.32.0` (`^9` ceiling), and `eslint-plugin-jsx-a11y@6.10.2` (`^9` ceiling), blocking ESLint 10 upgrade. Track upstream Next.js ESLint plugin updates before upgrading ESLint to `10.x`.
2. **TypeScript Major Cap (`typescript@6.0.3` vs `7.0.2`):**
   - `eslint-config-next@16.5.1` and `typescript-eslint@8.76.0` cap peer `typescript` at `<6.1.0`. Revisit upgrade to TypeScript 7 only after Next.js/ESLint tooling supports `>=7.0.0`.
3. **Explicit Prettier Allowlist Maintenance (`format:check`):**
   - `format:check` intentionally enumerates an explicit file allowlist in `package.json` (starting with `19` files in `WP-1A` and expanded to `114` files across `WP-1A`–`WP-1E`: `70` source + `37` test + `7` root/config) so future/doc files are never swept in silently. Each subsequent work package (Phase 2, Phase 3) must explicitly append its newly owned code/config files to `format:check` (never using unguarded globs over `docs/`, `generated/`, `prompts/`, or `README.md`).
   - All Phase 1 `.gitkeep` placeholders under `src/` and `tests/` have been removed cleanly (`src/components/` remains non-existent until Phase 3).
4. **Minor Tooling & CI Hygiene Items (Non-Blocking):**
   - `vitest.config.ts` emits a non-fatal Vite CJS loader notice (`configLoader: 'native'`) because `"type": "module"` is not set in `package.json`.
   - `.github/workflows/ci.yml` still labels its job `wp1a-checks` / `Backend Foundation Checks` although it runs `npm run check` across all Phase 1 suites.

---

## 3. Documentation & Traceability Debt (Baseline Audit Findings)

1. **Missing Per-ID Acceptance Criteria in `docs/SRS.md` (`GAP-RTM-07`):**
   - Only `FR-TASK-001`–`010` have explicit acceptance evidence in `docs/SRS.md` §3.1; `FR-VIEW-*` through `FR-VOICE-*` and `NFR-*` lack per-ID acceptance criteria in `SRS.md`.
2. **Unnumbered Approved Capabilities (`GAP-RTM-01`–`06`):**
   - Trash/restore (`OD-003`), completed-task history, confirmation confirm/cancel endpoints, health/readiness endpoints, initial 7 tools, and 8-agent scaffolding exist in `PRD.md` / `API_SPECIFICATION.md` / `SRS.md` prose without formal `FR-*` IDs in `SRS.md` (currently tracked in `generated/REQUIREMENTS_TRACEABILITY_MATRIX.md`).
3. **`README.md` Document Count Typo:**
   - `README.md` states "eight requested planning and engineering documents", whereas `docs/` contains 9 files (the 8 core docs + `DOCUMENT_INDEX.md`). Left untouched per baseline preservation rules.
4. **No Standalone `PHASES.md` File:**
   - Phase definitions, boundaries, and entry/exit gates reside in `docs/IMPLEMENTATION_ROADMAP.md`, `generated/PHASE_1_READINESS_REPORT.md`, and `progress.md` rather than a top-level `PHASES.md`.
5. **Ephemeral Phase 1 Persistence (Not Production-Ready):**
   - Phase 1 (`ad23b6a`) executes against `InMemoryStore` / `InMemoryUnitOfWork` and `MockLanguageModel` (`AI_MODE=mock`). Durable persistence, authentication, and production hardening wait for Phase 2–5.

---

## 4. Deferred P1 Capabilities & Missing Specs (Out of Phase 1 Core per `OD-001`)

All P1 business domains are deferred until P0 backend is verified and the following open items are resolved:
- **Missing Tool & API Contracts (`OD-014`):**
  - **Tags:** Zero Tag tools in `AGENT_TOOL_CATALOGUE.md` despite `FR-ORG-001` and `/api/tags`.
  - **Research Agent:** Zero Research tools, external search provider, or data-sharing policy defined (`MULTI_AGENT_ARCHITECTURE.md` §4.8).
  - **Memory Agent (`OD-016`):** Zero Memory tools (`AGENT_TOOL_CATALOGUE.md`) and zero Memory endpoints (`API_SPECIFICATION.md`) despite `FR-MEM-001`.
  - **Reminder Cancellation:** `cancelReminder` promised in `MULTI_AGENT_ARCHITECTURE.md` §4.5 is missing from `AGENT_TOOL_CATALOGUE.md`.
  - **Bulk Operations (`OD-011`):** Missing bulk task endpoints (`FR-VIEW-004`) and bulk/archive confirmation policy (`archiveProject`, bulk updates/rescheduling).
- **Undefined Domain Semantics (`OD-012`, `OD-015`):**
  - Planning Agent auto-reschedule vs. proposal-only confirmation policy (`OD-012`).
  - Goal progress calculations, habit frequency/streak/missed-day semantics, and analytics formulas/reporting windows (`OD-015`).

---

## 5. Phase 2–5 Deferred Architectural & Operational Debt

| Phase | Open Items / Risks | Notes |
|---|---|---|
| **Phase 2 (Database)** | **`PHASE 2 STATUS: COMPLETE — WITH OUTSTANDING TECHNICAL DEBT`** (`OD-019`–`OD-024` & `WP-2A`–`WP-2J` PO Accepted; `TR-WP2D-01` Active) | • **`OD-019`–`OD-024` (Approved Option A):** Outbox/recurrence deferred (`0000`/`0001` P0 6-table schema only); `owner_id TEXT`, non-cascading `pending_actions.resource_id`, PG15+ column-specific `ON DELETE SET NULL`, `app_runtime` (`NOBYPASSRLS`) + `FORCE RLS`, pre-write trace redaction.<br>• **1. Four Physically Isolated Supabase Environments (`TR-WP2D-01`):** `.env.test` currently targets the shared `TO-DO` development Supabase project (`Dev`/`Automated Test`/`Staging`/`Prod` are not physically separated). Does **not** block Phase 3 UI design/development under mock/dev DB; **blocks** isolated automated CI DB tests, staging validation, and production launch (`Phase 4`/`Phase 5`).<br>• **2. Dedicated `app_migrator` & `app_runtime` Login Role Separation (`WP-2G` Finding):** `app_runtime` (`NOLOGIN`, `NOBYPASSRLS`) is enforced per-tx via `SET LOCAL ROLE "app_runtime"`, while shared free-tier `TO-DO` lacks separate `app_migrator` and runtime login credentials. Does **not** block Phase 3; **blocks** Staging hardening (`Phase 4`) and Production (`Phase 5`).<br>• **3. Committed Multi-Connection Concurrency & Pool-Bleed Stress Tests (`TR-WP2D-01`):** Multi-connection committed races (`expectedVersion`, `PendingAction`, `clientRequestId`) and cross-session pooler bleed tests remain unexecuted because committed test writes are barred on the shared DB. Does **not** block Phase 3; **blocks** isolated integration gate (`Phase 4`) & Production (`Phase 5`).<br>• **4. Committed Scale Benchmarks (`WP-2J` Finding):** Multi-tenant committed high-volume `EXPLAIN` & pool benchmarks remain unexecuted on shared infrastructure. Does **not** block Phase 3; **blocks** `OD-028` perf validation (`Phase 4`) & Production (`Phase 5`).<br>• **5. Remote Pooler Multi-Statement RTT (`WP-2J` Finding):** PG server execution is `0.052–2.108 ms`, while remote internet pooler hops produce `~712–883 ms` p50 for standalone repo calls (`BEGIN`/`ROLE`/`set_config`/SQL/`COMMIT`). Mitigate via co-located region hosting + `runInTransaction` batching (`Phase 4`/`Phase 5`, `OD-028`); non-blocking for Phase 3.<br>• **Deferred P1 Conceptual Schemas:** `agent_activity`, `recurrence`, `checklist`/`checklist_item`, `tag`/`task_tags`, `idempotency_records` (`C-WP2A-02`), `outbox/job`, and `memory` remain out of Phase 2 P0 scope. |
| **Phase 3 (Frontend)** | `OD-025`–`OD-027` | • **Hard Gate (`OD-025`):** Approved UI/UX references, design tokens, mobile/tablet/desktop flows, and macOS-Dock expansion specs required before Phase 3.<br>• Sound/haptics defaults (`OD-026`) and browser/device/WCAG matrix (`OD-027`).<br>• Motion vs. streaming separation (`GSAP`, `Flip`, `Lenis`, `Framer Motion` must not delay text tokens). |
| **Phase 4 (Validation)** | `OD-024`, `OD-028`, `OD-029`, `TR-03`, `TR-07` | • Numeric API p95 latency, stream TTFT, coverage %, cost caps, and live eval dataset/pass threshold (`OD-028`).<br>• Security scanning tools/cadence (`OD-029`), backup/PITR/RPO/RTO targets (`OD-024`), serverless function timeout/partial-stream verification (`TR-03`), prompt-injection testing (`TR-07`). |
| **Phase 5 (Auth & Prod)** | `OD-030`, `OD-031` | • Real authentication provider, sessions, CSRF/origin policy, production rate limiting (`OD-030`), replacing synthetic `IdentityResolver`.<br>• Target personas, pricing, `/api` vs. `/api/v1` versioning, and launch governance (`OD-031`). |
| **Later (Post-Core)** | `FR-VOICE-001`–`004` | Browser speech recognition (`en-IN`, `hi-IN`, auto-send off) and speech synthesis fallback. |
