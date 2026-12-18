# Project Progress — Karya (formerly TO-DO)

**Last Updated:** 2026-12-18  
**Current Stage:** Phase 0 Closed | Phase 1 Closed (`WP-1A`–`WP-1E`) | Phase 2 Accepted & Pushed (`WP-2A`–`WP-2J` at `eafd38a`) | **PHASE 3 REDESIGN V2: `WP-R1`–`WP-R4` `PO ACCEPTED`; `WP-R5`–`WP-R8` `COMPLETE / AWAITING PO ACCEPTANCE`** | **Phase 4: NOT AUTHORIZED**  
**Workspace:** `/Users/apple/Documents/Projects/TO-DO_Agent`  
**Runtime Observed:** Node.js `v24.19.0` | npm `11.17.0`

---

## 1. Repository & Git Snapshot

- **Git Branch & Baseline:** `main...origin/main` at `eafd38a` (`dafeec9` Phase 0 -> `0cafe2a` `WP-1A` -> `e40d360` `WP-1B` -> `937d3fe` `WP-1C` -> `601be7f` `WP-1D` -> `ad23b6a` `WP-1E` -> `01e0e1c` `WP-2A` -> `8da2fcf` `WP-2B` -> `01c0fc0` `WP-2C` -> `8713240` `WP-2D` -> `e0414c9` `WP-2E` -> `b4085cd` `WP-2F` -> `2795ca9` `WP-2G` -> `b3c962d` `WP-2H` -> `16c0f57` `WP-2I` -> `eafd38a` `WP-2J`). Local working tree preserves the 7 pre-existing staged files (`.env.example`, `AGENTS.md`, environment verification reports, `progress.md`, `technical_debt.md`) plus uncommitted Phase 3 design, implementation, QA, and remediation artifacts. No commits or pushes have been run for Phase 3.
- **Operational Scope:** Supports Phase 1 deterministic in-memory mode (`STORAGE_MODE=memory`), Phase 2 Supabase PostgreSQL `17.12` mode (`STORAGE_MODE=postgres`, verified live with `.env.local` distinct `:6543` Transaction + `:5432` Session pooler URLs, `DB_SSL_CA_CERT_PATH=./certs/prod-ca-2021.crt`, and `/api/ready` `HTTP 200` `app_runtime_verified`), Phase 3 Next.js App Router frontend (`Traditional`, `Split`, `Agentic`, Timeline, multilingual Voice UI, Motion/Sensory), and **PO-approved `OD-010` Google Gemini integration** (`AI_MODE=mock | gemini`; live `gemini-3.5-flash-lite` chat + `gemini-3.1-flash-tts-preview` TTS via `/api/voice/tts` verified `200 OK`, alongside `AI_MODE=mock` for offline CI). **Not production-ready** (`TR-WP2D-01`, Phase 4 SLAs, and Phase 5 Auth `OD-030` remain pending/gated).
- **Build/Type Cache Hygiene (`TR-WP1A-02`):** `*.tsbuildinfo` and `next-env.d.ts` (which references `.next/types/`) are gitignored alongside `.next/`, `node_modules/`, and `coverage/`.
- **Env / Secrets State:** Secret-free `.env.example` synchronized (`AI_MODE=mock | gemini`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_TTS_MODEL`, `DB_SSL_CA_CERT_PATH=./certs/prod-ca-2021.crt`); `.env.local` updated locally by PO for live Gemini + local synthetic testing (`AI_MODE=gemini`, `GEMINI_API_KEY` set; remember to revert `IDENTITY_MODE=disabled` and `ENABLE_SYNTHETIC_IDENTITY=false` before non-local checks); `.env.test` configured for rolled-back `npm run test:db` against `TO-DO` Supabase; `.env*` secret files are gitignored and zero secrets have ever been inspected or exposed. Official Supabase CA installed at `certs/prod-ca-2021.crt` (`rejectUnauthorized: true`). Run `npm run test:db` from a clean shell without exporting `.env.local` into env (`DATABASE_URL !== DATABASE_URL_TEST`).

---

## 2. Phase-by-Phase Status

| Phase / WP | Status | Summary & Verified Artifacts |
|---|---|---|
| **Phase 0 — Requirements & Architecture Foundation** | **DONE (`CONDITIONAL PASS`, PO Approved & Pushed `dafeec9`)** | Audited `README.md` + all 9 docs in `docs/`; approved `OD-001`–`OD-009`; created baseline reports in `generated/`, `.gitignore`, and `prompts/{user,agent}/`. |
| **Phase 1 / `WP-1A` — Backend Foundation & Tooling** | **ACCEPTED (`0cafe2a`, `PASS`)** | Implemented & verified per `generated/WP_1A_IMPLEMENTATION_PLAN.md` (Rev 6). Verified prior to `WP-1B` planning (`WP_1A_FINAL_VERIFICATION_REPORT.md`): `npm run check` exit `0` (`tsc --noEmit` 0 errors, `eslint .` 0 errors/warnings, 19-file `prettier --check` clean, `vitest run` 6/6 files, 23/23 tests), `npm ls --all` exit `0`, `npx next typegen` exit `0`. |
| **Phase 1 / `WP-1B` — Domain, Identity, Repositories & Ports** | **ACCEPTED (`e40d360`, `PASS`)** | Implemented & accepted (`Revision 11`, `C-1`–`C-18`, `OD-WP1B-01`/`02`): `src/domain/`, `src/lib/date-time.ts`, `src/infrastructure/identity-resolver.ts`, `src/repositories/` + `in-memory/`. Completion report: `WP_1B_IMPLEMENTATION_COMPLETION_REPORT.md`. |
| **Phase 1 / `WP-1C` — Shared Application Services** | **ACCEPTED (`937d3fe`, `PASS`)** | Implemented & verified with critical branch remediation (`116/116` tests passing, `98.27%` stmts / `97.08%` branches on `src/services/`, `100%` on `src/validation/`, `100%` critical branch coverage): `TaskService`, `ConversationService` (`ConversationHistoryPort`), `ConfirmationService`, `OD-WP1C-01`/`02`. Reports: `WP_1C_IMPLEMENTATION_COMPLETION_REPORT.md`, `WP_1C_FINAL_COVERAGE_REMEDIATION_REPORT.md`. |
| **Phase 1 / `WP-1D` — Orchestrator, Agents, Tools & Streaming** | **ACCEPTED (`601be7f`, `PASS`)** | Implemented & verified per `generated/WP_1D_IMPLEMENTATION_PLAN.md`, `OD-013` Option A (`updateTaskPriority`), `OD-WP1D-01` (`ExecutionTraceService`), and `OD-WP1D-02` (`reopenTask`/`restoreTask`, `CR-04`). `npm run check` (`31/31` files, `135/135` tests, `24/24` offline eval scenarios) + `95.22%` WP-1D stmts (`100%` critical branch coverage). Reports: `WP_1D_IMPLEMENTATION_COMPLETION_REPORT.md`, `WP_1D_FINAL_ACCEPTANCE_AUDIT.md`. |
| **Phase 1 / `WP-1E` — P0 API Routes & Phase 1 Verification** | **ACCEPTED (`ad23b6a`, `PASS`)** | Implemented, accepted & closed with all 15 Next.js App Router endpoints under `src/app/api/**`, `src/validation/api.ts`, `src/services/in-memory-runtime.ts`, and `src/agent/orchestrator/default-orchestrator.ts` per PO-approved `OD-017-01`–`05`. `npm run check` (`37/37` files, `150/150` tests, `0` skipped), `npx next typegen` exit `0`, and `99.58%` (`238/239`) `WP-1E` Core stmts/lines with `100.00%` (`99/99`) branches (`100%` critical branch coverage). Reports: `WP_1E_IMPLEMENTATION_COMPLETION_REPORT.md`, `WP_1E_DOCUMENTATION_UPDATE_REPORT.md`, `PHASE_1_FINAL_ACCEPTANCE_AND_CLOSURE_REPORT.md`. |
| **Phase 2 / `WP-2A`–`WP-2D` — Architecture, Foundation, Schema & Migrations** | **ACCEPTED (`PASS`)** | Resolved & approved `OD-019`–`OD-024` Option A + `C-WP2A-02`; added Drizzle/pg foundation (`client.ts`, `env.ts`, ESLint boundaries), 6-table/7-enum P0 physical schema (`schema.ts`), and forward-only SQL migrations (`0000`, `0001` with `app_runtime` `NOBYPASSRLS`, `FORCE RLS`, PG15+ column-specific `ON DELETE SET NULL`) verified against Supabase PostgreSQL `17.12`. Reports: `WP_2A_*`–`WP_2D_IMPLEMENTATION_COMPLETION_REPORT.md`. |
| **Phase 2 / `WP-2E` — Persistent Repository Implementations** | **ACCEPTED (`PASS`)** | Implemented & accepted `PostgresOwnerScope`, `DrizzleTaskRepository`, `DrizzleConversationRepository`, `DrizzlePendingActionRepository`, `DrizzleAgentRunRepository`, and `STORAGE_MODE` runtime selector (`InMemory*` & rolled-back live Supabase PG `17.12` parity). Report: `WP_2E_IMPLEMENTATION_COMPLETION_REPORT.md`. |
| **Phase 2 / `WP-2F` — Unit of Work & Transaction Integration** | **ACCEPTED & PUSHED (`b4085cd`)** | Implemented & accepted `DrizzleUnitOfWork` (`"ACTIVE" → "CLOSING" → "CLOSED"`, per-frame `opMutex`, `SAVEPOINT` nesting, `inFlightOps` draining, lazy `ownerId` binding/restoration), `createPostgresServicesRuntime()`, and `/api/ready` probe. Report: `WP_2F_IMPLEMENTATION_COMPLETION_REPORT.md`. |
| **Phase 2 / `WP-2G` — RLS, Database Security & Tenant Isolation** | **ACCEPTED & PUSHED (`2795ca9`)** | Verified PostgreSQL `pg_roles` (`app_runtime` `NOLOGIN`/`NOBYPASSRLS`), zero `anon`/`authenticated`/`PUBLIC` grants, `FORCE RLS` fail-closed policies, pooling GUC reset, missing/empty GUC blocking, two-owner direct-SQL + service isolation, and trusted-runtime threat model. Report: `WP_2G_IMPLEMENTATION_COMPLETION_REPORT.md`. |
| **Phase 2 / `WP-2H` — Concurrency, Consistency & Data Integrity** | **ACCEPTED & PUSHED (`b3c962d`, `TR-WP2D-01` Carried)** | Implemented & PO-accepted parallel-race (`expectedVersion`, single-use `PendingAction`, `clientRequestId`) unit tests and live PostgreSQL hierarchy, PG15+ column-specific `ON DELETE SET NULL`, `TASK_PURGE` 6-precondition proof & audit survival, and constraint checks (`0` committed rows). Committed cross-connection race fixtures remain explicitly tracked as `BLOCKED` under `TR-WP2D-01` until an isolated PG 15+ test DB exists. Report: `WP_2H_IMPLEMENTATION_COMPLETION_REPORT.md`. |
| **Phase 2 / `WP-2I` — Database Integration, Failure Injection & Regression** | **ACCEPTED & PUSHED (`16c0f57`)** | Added `services?: ServicesRuntime` DI option in `src/app/api/_lib/runtime.ts`, deterministic failure-injection tests (`tests/unit/repositories/failure-injection.test.ts`), and rolled-back live Supabase PG `17.12` Phase 1 HTTP/SSE/Trace regression suite (`tests/integration/postgres/phase1-regression-pg.test.ts`); raised `drizzle-unit-of-work.ts` to `91.26%` branches (`46/46` offline, `6/6` live DB). Report: `WP_2I_IMPLEMENTATION_COMPLETION_REPORT.md`. |
| **Phase 2 / `WP-2J` — Performance, Reliability & Final Acceptance Audit** | **ACCEPTED & PUSHED (`eafd38a`, `PHASE 2 STATUS: COMPLETE — WITH OUTSTANDING TECHNICAL DEBT`)** | Audited live PostgreSQL `17.12` `EXPLAIN (ANALYZE, BUFFERS)` query plans (`0.052–2.108 ms` server execution across 10 paths, `0` committed rows) + pooler RTT latencies (`711.66–882.84 ms` p50), verified `95.83%` overall / `97.94%` Drizzle coverage, reconciled docs/RTM/debt, and formally closed Phase 2 under PO acceptance (`TR-WP2D-01` preserved; not production-ready). Report: `PHASE_2_FINAL_ACCEPTANCE_REPORT.md`. |
| **Post-Phase-2 — Local PostgreSQL Dev Env Verification** | **VERIFIED (`11/11 PASS`)** | Audited `.env.example` (`19` keys) & `.env.local`; enabled `DB_SSL_CA_CERT_PATH=./certs/prod-ca-2021.crt`; verified distinct `:6543` (`DATABASE_URL`) & `:5432` (`DATABASE_DIRECT_URL`), PG `17.12`, strict TLS, `app_runtime` `NOBYPASSRLS`, transaction-local RLS, live `next dev /api/ready` (`HTTP 200`, `mode: "phase-2-db"`, `app_runtime_verified`), `npm run check` (`46/46`, `193/193`), and `npm run test:db` (`7/7`, `22/22`). Reports: `DEVELOPMENT_ENVIRONMENT_AUDIT_REPORT.md`, `PHASE_1_2_LOCAL_ENVIRONMENT_CONFIGURATION_REPORT.md`, `LOCAL_POSTGRESQL_VERIFICATION_REPORT.md`. |
| **Phase 3 (`3A`–`3G` + Remediation + Post-Review Gemini/Branding) — Karya Frontend Development** | **SUPERSEDED BY REDESIGN V2 (Backend/Gemini/Voice Preserved)** | Initial Phase 3 UI rejected by PO; replaced by **Frontend Redesign V2** (`WP-R1`–`WP-R8`) while preserving `OD-010` Google Gemini, all 8 specialist agents, streaming, and backend APIs. |
| **Phase 3 Redesign V2 (`WP-R1`–`WP-R4`) — Complete Frontend Replacement** | **`WP-R1`–`WP-R3` `ACCEPTED`; `WP-R4` `AWAITING PO GATE`** | Complete UI replacement matching Uizard (10 screenshots) + `karya_interactive_preview.html` + pastel colour system: `WP-R1` audit & plans (`docs/FRONTEND_REDESIGN_V2_*.md`), `WP-R2` V2 tokens (`globals.css`), `KaryaAppShell` (Push-Back Menu, Morph Navigation `240px↔72px`, collapsed tooltips, `Ask Karya`, `x-dev-synthetic-owner-id` fix), `WP-R3` (`Today`, `Inbox`, `Upcoming` 1+2 grid, `All Tasks`, `Completed`, `Trash`, `Timeline`, `300px` `TaskDetailPanel`), `WP-R4` (`Calendar` Day/Week/Month, `Lists`, `Tags`, `Sticky Wall` with backend-ready contracts & zero `localStorage`). Verified post-final-edit: `npm run check` (`56/56` files, `221/221` tests), `npx next build --webpack` (`20/20` static + dynamic/API routes), Playwright + Axe `wcag22aa` (`0` violations across `/`, `/today`, `/upcoming`, `/calendar`, `/lists/work`, `/sticky-wall`; `0` mobile overflow). Reports: `docs/FRONTEND_REDESIGN_V2_WORK_PACKAGE_REPORTS/WP_R2`–`WP_R4_COMPLETION_REPORT.md`. |
| **Phase 4 — System Integration & Release Validation** | **NOT AUTHORIZED (Not Started)** | Full E2E, security threat tests, outstanding physical-device QA, perf/cost/eval verification (`OD-028`, `OD-029`). |
| **Phase 5 — Authentication & Production Deployment** | **DEFERRED** | Real auth/sessions, rate limiting, production hardening (`OD-030`, `OD-031`). |

---

## 3. Approved Decisions (`25 APPROVED + 1 PARTIAL` / `11 OPEN + 1 PARTIAL`)

1. **`OD-001`–`OD-009` (`ADR-002`–`ADR-010`, Approved `2026-12-15`):**
   - `OD-001`: Phase 1 = P0 core backend + multi-agent & streaming foundation (P1 business domains deferred).
   - `OD-002`: Task `status` enum = `TODO`, `IN_PROGRESS`, `BLOCKED`, `COMPLETED`.
   - `OD-003`: Soft delete to Trash (`deletedAt`), restore support, separately confirmation-protected `TASK_PURGE` on Trash.
   - `OD-004`: Default priority = `MEDIUM`; supported = `LOW`, `MEDIUM`, `HIGH`, `URGENT`.
   - `OD-005`: Subtasks modeled via self-referencing `parentTaskId`.
   - `OD-006`: Server-side `IdentityResolver` (dev/test synthetic only, disabled by default, fail-closed everywhere else).
   - `OD-007`: Strict TS (`6.0.3`), Vitest (`5.1.2`), ESLint import boundaries, Zod (`4.6.7`), exact pinned deps.
   - `OD-008`: Configurable operational limits = `8` orchestration steps, `30` conversation messages, `10`-minute confirmation expiry.
   - `OD-009`: Custom Main Orchestrator, provider-agnostic model factory + mock model, Vercel AI SDK streaming (`ai@7.1.5`; live LLM `OD-010` remains `OPEN`).
2. **`WP-1B` Product Owner Decisions (Approved `2026-12-15`):**
   - **`OD-WP1B-01`:** Defer `Project` entity/repository/service to P1; retain only nullable `projectId: ProjectId | null` on `Task`.
   - **`OD-WP1B-02`:** Enforce immediate `parentTaskId !== id` and same-owner `parentTaskId` checks in `WP-1B`; defer multi-level cycle/depth/cascade rules (`OD-022`).
3. **`WP-2A`–`WP-2D` Approved Decisions (Approved `2026-12-16`):**
   - `OD-019` through `OD-024` Option A and `C-WP2A-02` (`idempotency_records` deferred beyond Phase 2 P0; `clientRequestId` index in scope) approved; recorded in `generated/OPEN_DECISIONS_REGISTER.md` and `generated/ARCHITECTURE_DECISION_RECORDS.md` (`ADR-011`–`ADR-017`).
4. **Remaining Open Decisions Preserved (`OD-010`–`012`, `OD-013` Goals sub-item, `OD-014`–`016`, `OD-018`, `OD-028`–`031`):** `OD-025`, `OD-026`, `OD-027`, `CF-01`–`CF-08`, and `EXEC-01`–`EXEC-03` approved & implemented in Phase 3 (`2026-12-17`); open decisions recorded in `generated/OPEN_DECISIONS_REGISTER.md`.

---

## 4. `WP-1B` Review History (`C-1`–`C-18` Preserved)

| Revision(s) | Findings Addressed | Summary |
|---|---|---|
| **Rev 0–5** | `C-1`–`C-11` | `UnitOfWork` rollback/isolation, persisted `EXPIRED`, fail-closed `IdentityResolver`, deferred `Project`, confirmation-protected `TASK_PURGE`, `AsyncLocalStorage` closed-context guards, confirm+mutation atomicity, synthetic trust hierarchy, `"ACTIVE"→"CLOSING"→"CLOSED"` in-flight op & nested-promise settlement (`C-9`/`C-10`), Option C delta overlays (`C-11`). |
| **Rev 6** | `C-12` | Multi-level ancestor conflict propagation, read/write-set upward propagation, atomic pre-merge validation, `C12-T01`–`C12-T07`. |
| **Rev 7** | `C-13`, `C-14` | Separated private `localOpSeq` from commit-time `committedSeq`/`localCommitSeq` + inherited `ancestorCutoffs` (`C13-T01`–`T05`); added MVCC collection scans + `PredicateWatch` (`C14-T01`–`T05`). |
| **Rev 8** | `C-15`, `C14-T02` | Wrapped `detectConflicts`/merge/apply in `try/finally` rollback guaranteeing `"CLOSED"` transitions, `txMutex` release, parent preservation, settled cleanup & `C15-T01`–`T06`; strengthened `C14-T02` commit-time conflict assertions. |
| **Rev 9** | `C-16` | Moved root `beginTransaction(null)` inside `commitRoot`'s `try/finally`; protected primary error over cleanup/pruning faults; added `C16-T01`–`T05`. |
| **Rev 10** | `C-17` | Removed unreachable `!hasPrimaryError && !committed` dead branches via Two-Phase Cleanup-Error Policy (pre-commit settlement propagates inside `try`; `finally` abort & GC cleanup are strictly non-throwing); aligned `C16-T03` & `C16-T05`. |
| **Rev 11** | `C-18` | Corrected `C16-T03` Case C nested `txMutex` lifecycle (`commitNested` retains parent `txMutex` until `commitRoot` exits) and `C16-T04` 5-case distinction (init, pre-commit settlement, rollback cleanup, post-commit pruning leaving `R1` successful, and error-unwinding pruning). |

---

## 5. Mandatory Governance & Session Rules

1. Do **not** begin **Phase 4** (System Integration & Release Validation) or **Phase 5** (Authentication & Production Deployment) until the Product Owner completes visual/functional review, formally accepts Phase 3, and explicitly authorizes Phase 4 (`OD-028`, `OD-029`). Phase 4 is currently **NOT AUTHORIZED**.
2. Never read, print, inspect, or expose `.env` files or secret values.
3. Only allow approved `OD-010` Gemini SDKs (`@ai-sdk/google`, `@google/genai`); do not install unapproved LLM providers (`@ai-sdk/openai`, `@ai-sdk/anthropic`, etc.) or Redis/Celery without explicit approval.
4. Preserve all ESLint import boundaries (`src/domain/` pure, `src/validation/` no infrastructure imports, `src/infrastructure/` no Next.js, agents/tools/orchestrator/`src/app/api/**` never importing repositories directly, zero DB packages in Phase 1).
5. Explicitly append any newly owned code/test/config files to `package.json` `format:check` allowlist (never use broad Prettier globs over docs).
6. Do not commit or push without separate explicit Product Owner authorization.

---

## 6. Next Session Resume Steps

1. Complete Product Owner review and formal Phase 3 acceptance (`OD-027` and `OD-010` are **`APPROVED`**; physical Edge desktop, Safari desktop GUI, physical iOS, and physical Android verification remain outstanding proposed Phase 4 QA obligations). Note: if `.env.local` still has `IDENTITY_MODE=synthetic` from local PO testing, revert it to `disabled` / `false` before non-local checks.
2. Preserve `TR-WP1A-01` production-build note: use `npx next build --webpack` when running inside sandboxed/loopback-restricted agent runtimes (`next build` Turbopack hits `EPERM 127.0.0.1`), and only perform Git `add`/`commit`/`push` upon explicit PO authorization.
3. Only upon explicit PO acceptance of Phase 3 and authorization for Phase 4, stage/commit/push the verified Phase 3 + `OD-010` Gemini work (preserving the 7 pre-existing staged files until PO directs Git operations) and open **Phase 4 — System Integration & Release Validation** (`OD-028`, `OD-029`).
4. Track Phase 4/5 infrastructure obligations under `TR-WP2D-01` ([technical_debt.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/technical_debt.md)): isolated Supabase projects, dedicated `app_migrator`/`app_runtime` login separation, committed multi-connection concurrency & scale benchmarks, and `OD-028` co-located latency tuning.
