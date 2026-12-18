# Technical Debt, Open Decisions & Deferred Items Register — Karya (formerly TO-DO)

**Last Updated:** 2026-12-17  
**Source Authority:** `generated/DOCUMENTATION_AUDIT_REPORT.md`, `generated/OPEN_DECISIONS_REGISTER.md`, `generated/REQUIREMENTS_TRACEABILITY_MATRIX.md`, `PHASE_2_FINAL_ACCEPTANCE_REPORT.md`, `DEVELOPMENT_ENVIRONMENT_AUDIT_REPORT.md`, `LOCAL_POSTGRESQL_VERIFICATION_REPORT.md`, `WP_1A`–`WP_1E` & `WP_2A`–`WP_2I` Completion Reports, `PHASE_3_REMEDIATION_REPORT.md`, `PHASE_3_IMPLEMENTATION_REPORT.md`, `PHASE_3_PERFORMANCE_REMEDIATION_REPORT.md`, `PHASE_3_BROWSER_COMPATIBILITY_REPORT.md`, `PHASE_3_VOICE_VERIFICATION_REPORT.md`

---

## 1. Active Phase 1 Open Decisions & Design Debt

| ID | Category | Description & Current State | Target Resolution Gate |
|---|---|---|---|
| `OD-010` | **LLM Provider & Model (`APPROVED` `2026-12-17`)** | **Approved `2026-12-17`:** **Google Gemini** (`@ai-sdk/google@4.0.143` + `@google/genai@3.11.1`, defaults `gemini-3.5-flash-lite` for chat/orchestration and `gemini-3.1-flash-tts-preview` for neural TTS via `/api/voice/tts`), while preserving `AI_MODE=mock` for offline CI (`NFR-TEST-001`). | Resolved (Live Gemini Integrated; Phase 4 evals pending `OD-028`) |
| `OD-013` | **Priority Agent Write Scope (`APPROVED` for `WP-1D`) & Goal Ownership (`OPEN`)** | **Approved `2026-12-16` (Option A):** Priority Agent receives dedicated `updateTaskPriority` tool (`priority` + optional `expectedVersion` only; never general `updateTask`). Goal ownership between Habit/Planning Agent remains deferred (`OD-001`) and `OPEN`. | Priority: Resolved (`WP-1D`) / Goals: Deferred P1 |
| `OD-017` | **API Contract Specifics (`APPROVED` `2026-12-16` for `WP-1E`)** | All 5 sub-decisions (`OD-017-01`–`05` Option A) frozen and implemented in `WP-1E`: `/api/health` + `/api/ready` (`WP-2F` extended for PG readiness), auto-conversation on `/api/chat`, body `expectedVersion?: number`, sparse `PATCH`, `POST /api/tasks/[taskId]/purge` (`202` -> `TASK_PURGE` confirmation) + `GET /api/confirmations/[confirmationId]`. `If-Match` header support and general HTTP `Idempotency-Key` storage (`C-WP2A-02` `idempotency_records`) remain deferred beyond Phase 2 P0 (`clientRequestId` message idempotency implemented in Phase 2). | `WP-1E` & `WP-2E` Done; `idempotency_records` / `If-Match` Deferred Post-P0 |
| `OD-018` | **Tool & Message Schema Versioning (`OPEN`)** | Phase 1 defaults (`version: 1` for tools, `partsSchemaVersion: 1`, `schemaVersion: 1` for SSE data chunks) enforced in `WP-1D`/`WP-1E` and persisted cleanly (`messages.parts_schema_version`) in `WP-2C`–`WP-2E`; automated cross-version upcaster/migration strategy remains open. | Before schema v2 evolution |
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
   - `format:check` intentionally enumerates an explicit file allowlist in `package.json` (expanded from `19` files in `WP-1A` through Phase 2 and Phase 3 `app/`, `components/`, `lib/frontend/`, `tests/unit/frontend/`, `tests/e2e/`, `playwright.config.ts`) so future/doc files are never swept in silently. Each subsequent work package must explicitly append its newly owned code/config files to `format:check` (never using unguarded globs over `docs/`, `generated/`, `prompts/`, or `README.md`).
   - All Phase 1 `.gitkeep` placeholders under `src/` and `tests/` were removed cleanly, and `src/components/` + `src/lib/frontend/` are now populated cleanly under strict `app-ui` / `lib-frontend` ESLint boundaries.
4. **Minor Tooling & CI Hygiene Items (Non-Blocking):**
   - `vitest.config.ts` and `vitest.db.config.ts` emit a non-fatal Vite CJS loader notice (`configLoader: 'native'`) because `"type": "module"` is not set in `package.json`.
   - `.github/workflows/ci.yml` still labels its job `wp1a-checks` / `Backend Foundation Checks` although it runs `npm run check` across all Phase 1–3 suites; Playwright E2E runs (`npx playwright test`) also produce an untracked `test-results/` folder when executed locally.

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
5. **Pre-Auth & Mock AI Mode Operational Boundary (Not Production-Ready):**
   - Phase 1/2 backend supports `STORAGE_MODE=memory` (offline CI) and `STORAGE_MODE=postgres` (verified live on `TO-DO` Supabase `17.12`), but runs with `AI_MODE=mock` (`OD-010`) and fail-closed `IDENTITY_MODE=disabled` until Phase 3 UI, Phase 4 SLAs, and Phase 5 authentication/hardening complete.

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
| **Phase 2 (Database)** | **`PHASE 2 STATUS: COMPLETE — WITH OUTSTANDING TECHNICAL DEBT`** (`OD-019`–`OD-024` & `WP-2A`–`WP-2J` PO Accepted & Pushed at `eafd38a`; `TR-WP2D-01` Active; Env Verified `11/11`) | • **`OD-019`–`OD-024` (Approved Option A):** Outbox/recurrence deferred (`0000`/`0001` P0 6-table schema only); `owner_id TEXT`, non-cascading `pending_actions.resource_id`, PG15+ column-specific `ON DELETE SET NULL`, `app_runtime` (`NOBYPASSRLS`) + `FORCE RLS`, pre-write trace redaction.<br>• **1. Four Physically Isolated Supabase Environments (`TR-WP2D-01`):** `.env.test` & `.env.local` currently target the shared `TO-DO` development Supabase project (`Dev`/`Automated Test`/`Staging`/`Prod` are not physically separated). Does **not** block Phase 3 UI design/development; **blocks** isolated automated CI DB tests, staging validation, and production launch (`Phase 4`/`Phase 5`). Run `npm run test:db` from a clean shell without exporting `.env.local` (`env.ts` rejects `DATABASE_URL === DATABASE_URL_TEST`).<br>• **2. Dedicated `app_migrator` & `app_runtime` Login Role Separation (`WP-2G` Finding):** `app_runtime` (`NOLOGIN`, `NOBYPASSRLS`) is enforced per-tx via `SET LOCAL ROLE "app_runtime"`, while shared free-tier `TO-DO` lacks separate `app_migrator` and runtime login credentials. Does **not** block Phase 3; **blocks** Staging hardening (`Phase 4`) and Production (`Phase 5`).<br>• **3. Committed Multi-Connection Concurrency & Pool-Bleed Stress Tests (`TR-WP2D-01`):** Multi-connection committed races (`expectedVersion`, `PendingAction`, `clientRequestId`) and cross-session pooler bleed tests remain unexecuted because committed test writes are barred on the shared DB. Does **not** block Phase 3; **blocks** isolated integration gate (`Phase 4`) & Production (`Phase 5`).<br>• **4. Committed Scale Benchmarks (`WP-2J` Finding):** Multi-tenant committed high-volume `EXPLAIN` & pool benchmarks remain unexecuted on shared infrastructure. Does **not** block Phase 3; **blocks** `OD-028` perf validation (`Phase 4`) & Production (`Phase 5`).<br>• **5. Remote Pooler Multi-Statement RTT (`WP-2J` Finding):** PG server execution is `0.052–2.108 ms`, while remote internet pooler hops produce `~712–883 ms` p50 for standalone repo calls (`BEGIN`/`ROLE`/`set_config`/SQL/`COMMIT`). Mitigate via co-located region hosting + `runInTransaction` batching (`Phase 4`/`Phase 5`, `OD-028`); non-blocking for Phase 3.<br>• **6. Local Runtime `.env.local` Auth Gate:** `.env.local` sets `STORAGE_MODE=postgres`, `DB_SSL_CA_CERT_PATH=./certs/prod-ca-2021.crt`, distinct `:6543`/`:5432` URLs (`11/11` verified; `/api/ready` `200 OK`), while keeping `IDENTITY_MODE=disabled` (`401` on authenticated API routes until synthetic dev opt-in or Phase 5 `OD-030`).<br>• **Deferred P1 Conceptual Schemas:** `agent_activity`, `recurrence`, `checklist`/`checklist_item`, `tag`/`task_tags`, `idempotency_records` (`C-WP2A-02`), `outbox/job`, and `memory` remain out of Phase 2 P0 scope. |
| **Phase 3 (Frontend)** | `OD-025`–`OD-027` & `OD-010` **`APPROVED`** (`2026-12-17`); Phase `3A`–`3G` + Remediation + Gemini Integration Complete (`CONDITIONAL PASS` — Formal PO Acceptance **`PENDING`**; Phase 4 **`NOT AUTHORIZED`**) | • **Implemented & Automated QA `PASS`:** Design tokens, responsive shell, CRUD/Timeline/Trash/409, Traditional/Split/Agentic + `ai@7.1.5` SSE (`EXEC-01`) + `"Karya"` branding (`EXEC-03`, incl. `mock-language-model.ts`), OFF sound & haptics (`CF-04`), Lenis desktop shell (`CF-05`), lazy Three.js (`CF-06`), async GSAP/LazyMotion/Toaster, Axe WCAG 2.2 AA (`0` violations across headless Chromium `v1259` `5/5`, WebKit `27.2` `5/5`, Firefox `162.0` `5/5`, `iPhone 14` & `Pixel 7` emulations — `15/15` tests), and live Gemini chat + TTS (`gemini-3.5-flash-lite` + `gemini-3.1-flash-tts-preview`).<br>• **`OD-027` Performance Budget (`APPROVED`):** Revised from historical `<= 160 KB` total target to **`<= 110 KB` gzip application + vendor** (`100.4 KB` on `/` — **PASS**) and **`<= 280 KB` gzip total initial route JS** (`270.5 KB` on `/`, `270.8 KB` on `/today` — **PASS**), with framework + polyfills separately measured and reported (`170.1 KB` gzip).<br>• **Outstanding Phase 3 Limitations & Pending Gates:** (1) Physical Microsoft Edge desktop, Safari desktop GUI, physical iOS devices, and physical Android devices remain **outstanding** (proposed Phase 4 QA obligations, not completed tests; `PHASE_3_BROWSER_COMPATIBILITY_REPORT.md`); (2) Formal Phase 3 Product Owner acceptance remains **`PENDING`**; (3) Turbopack default `next build` hits sandbox loopback `EPERM 127.0.0.1`, whereas `npx next build --webpack` succeeds (`16/16`). |
| **Phase 4 (Validation)** | `OD-024`, `OD-028`, `OD-029`, `TR-03`, `TR-07` | • Numeric API p95 latency, stream TTFT, coverage %, cost caps, and live eval dataset/pass threshold (`OD-028`).<br>• Security scanning tools/cadence (`OD-029`), backup/PITR/RPO/RTO targets (`OD-024`), serverless function timeout/partial-stream verification (`TR-03`), prompt-injection testing (`TR-07`). |
| **Phase 5 (Auth & Prod)** | `OD-030`, `OD-031` | • Real authentication provider, sessions, CSRF/origin policy, production rate limiting (`OD-030`), replacing synthetic `IdentityResolver`.<br>• Target personas, pricing, `/api` vs. `/api/v1` versioning, and launch governance (`OD-031`). |
| **Later / `OD-010` Neural Voice** | `FR-VOICE-001`–`004` (`CF-08` UI + `OD-010` Gemini TTS Implemented) | Phase 3D multilingual UI, `GeminiSpeechSynthesisAdapter` (`/api/voice/tts` via `gemini-3.1-flash-tts-preview`), `BrowserSpeechSynthesisAdapter` fallback, and `MockVoiceAdapter` all implemented; regional prosody & live STT provider evals remain tracked for Phase 4 (`OD-028`). |
