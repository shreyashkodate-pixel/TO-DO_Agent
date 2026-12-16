# Project Progress — TO-DO

**Last Updated:** 2026-12-17  
**Current Stage:** Phase 0 Closed | Phase 1 Closed & Accepted (`WP-1A`–`WP-1E`) | **PHASE 2 STATUS: COMPLETE — WITH OUTSTANDING TECHNICAL DEBT (`WP-2A`–`WP-2J` PO Accepted `2026-12-17`)** | Phase 3 Not Started (Gated)  
**Workspace:** `/Users/apple/Documents/Projects/TO-DO_Agent`  
**Runtime Observed:** Node.js `v24.19.0` | npm `11.17.0`

---

## 1. Repository & Git Snapshot

- **Git Branch & Baseline:** `main...origin/main` at `e0414c99320c0f399bc5c6c85e0da3f6c3154787` (`dafeec9` Phase 0 -> `0cafe2a` `WP-1A` -> `e40d360` `WP-1B` -> `937d3fe` `WP-1C` -> `601be7f` `WP-1D` -> `ad23b6a` `WP-1E` & Phase 1 Final Closure -> `e0414c9` `WP-2A`–`WP-2E`; `WP-2F`–`WP-2J` completed & PO-accepted in working tree awaiting separate commit authorization).
- **Phase 1 Operational Scope:** Runs strictly on in-memory persistence (`InMemoryStore`/`InMemoryUnitOfWork`) and mock AI (`AI_MODE=mock`); **not production-ready** (`OD-010`, Phase 2 DB, Phase 3 UI, and Phase 5 Auth remain pending/gated).
- **Build/Type Cache Hygiene (`TR-WP1A-02`):** `*.tsbuildinfo` and `next-env.d.ts` (which references `.next/types/`) are gitignored alongside `.next/`, `node_modules/`, and `coverage/`.
- **Env / Secrets State:** Secret-free `.env.example` synchronized (`STORAGE_MODE`, `DATABASE_URL`, `DATABASE_DIRECT_URL`, `DATABASE_URL_TEST`, `DATABASE_DIRECT_URL_TEST`, `DB_POOL_MAX`, `DB_CONNECT_TIMEOUT_MS`, `DB_STATEMENT_TIMEOUT_MS`, `DB_SSL_CA_CERT_PATH`, `AI_MODE`, optional identity test flags); `.env*` secret files are gitignored and zero secrets have ever been inspected or exposed. Official Supabase CA installed at `certs/prod-ca-2021.crt` (`rejectUnauthorized: true`).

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
| **Phase 2 / `WP-2F` — Unit of Work & Transaction Integration** | **ACCEPTED (`PASS`)** | Implemented & accepted `DrizzleUnitOfWork` (`"ACTIVE" → "CLOSING" → "CLOSED"`, per-frame `opMutex`, `SAVEPOINT` nesting, `inFlightOps` draining, lazy `ownerId` binding/restoration), `createPostgresServicesRuntime()`, and `/api/ready` probe. Report: `WP_2F_IMPLEMENTATION_COMPLETION_REPORT.md`. |
| **Phase 2 / `WP-2G` — RLS, Database Security & Tenant Isolation** | **ACCEPTED (`PASS`)** | Verified PostgreSQL `pg_roles` (`app_runtime` `NOLOGIN`/`NOBYPASSRLS`), zero `anon`/`authenticated`/`PUBLIC` grants, `FORCE RLS` fail-closed policies, pooling GUC reset, missing/empty GUC blocking, two-owner direct-SQL + service isolation, and trusted-runtime threat model. Report: `WP_2G_IMPLEMENTATION_COMPLETION_REPORT.md`. |
| **Phase 2 / `WP-2H` — Concurrency, Consistency & Data Integrity** | **ACCEPTED (`2026-12-17`, `TR-WP2D-01` Carried)** | Implemented & PO-accepted parallel-race (`expectedVersion`, single-use `PendingAction`, `clientRequestId`) unit tests and live PostgreSQL hierarchy, PG15+ column-specific `ON DELETE SET NULL`, `TASK_PURGE` 6-precondition proof & audit survival, and constraint checks (`0` committed rows). Committed cross-connection race fixtures remain explicitly tracked as `BLOCKED` under `TR-WP2D-01` until an isolated PG 15+ test DB exists. Report: `WP_2H_IMPLEMENTATION_COMPLETION_REPORT.md`. |
| **Phase 2 / `WP-2I` — Database Integration, Failure Injection & Regression** | **ACCEPTED (`2026-12-17`)** | Added `services?: ServicesRuntime` DI option in `src/app/api/_lib/runtime.ts`, deterministic failure-injection tests (`tests/unit/repositories/failure-injection.test.ts`), and rolled-back live Supabase PG `17.12` Phase 1 HTTP/SSE/Trace regression suite (`tests/integration/postgres/phase1-regression-pg.test.ts`); raised `drizzle-unit-of-work.ts` to `91.26%` branches (`46/46` offline, `6/6` live DB). Report: `WP_2I_IMPLEMENTATION_COMPLETION_REPORT.md`. |
| **Phase 2 / `WP-2J` — Performance, Reliability & Final Acceptance Audit** | **ACCEPTED (`2026-12-17`, `PHASE 2 STATUS: COMPLETE — WITH OUTSTANDING TECHNICAL DEBT`)** | Audited live PostgreSQL `17.12` `EXPLAIN (ANALYZE, BUFFERS)` query plans (`0.052–2.108 ms` server execution across 10 paths, `0` committed rows) + pooler RTT latencies (`711.66–882.84 ms` p50), verified `95.83%` overall / `97.94%` Drizzle coverage, reconciled docs/RTM/debt, and formally closed Phase 2 under PO acceptance (`TR-WP2D-01` preserved; not production-ready). Report: `PHASE_2_FINAL_ACCEPTANCE_REPORT.md`. |
| **Phase 3 — Frontend Development** | **NOT STARTED (Gated)** | Traditional & Agentic UI (`src/components/`), responsive layouts, animations, audio/haptics. Blocked until Phase 1 & 2 sign-off + `OD-025` design approval. |
| **Phase 4 — System Integration & Release Validation** | **NOT STARTED (Gated)** | Full E2E, security threat tests, perf/cost/eval verification (`OD-028`, `OD-029`). |
| **Phase 5 — Authentication & Production Deployment** | **DEFERRED** | Real auth/sessions, rate limiting, production hardening (`OD-030`, `OD-031`). |

---

## 3. Approved Decisions (`16 APPROVED + 1 PARTIAL` / `20 OPEN + 1 PARTIAL`)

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
4. **Remaining Open Decisions Preserved (`OD-010`–`012`, `OD-013` Goals sub-item, `OD-014`–`016`, `OD-018`, `OD-025`–`031`):** Recorded in `generated/OPEN_DECISIONS_REGISTER.md`.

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

1. Do **not** begin Phase 2 (PostgreSQL/Drizzle/Supabase) or Phase 3 (Frontend UI) implementation until the Product Owner explicitly authorizes Phase 2 planning and approves the Phase 2 plan (`OD-019`–`OD-024`).
2. Never read, print, inspect, or expose `.env` files or secret values.
3. Never install `@ai-sdk/*` live provider SDKs while `OD-010` is `OPEN`, or introduce Redis/Celery without explicit approval.
4. Preserve all ESLint import boundaries (`src/domain/` pure, `src/validation/` no infrastructure imports, `src/infrastructure/` no Next.js, agents/tools/orchestrator/`src/app/api/**` never importing repositories directly, zero DB packages in Phase 1).
5. Explicitly append any newly owned code/test/config files to `package.json` `format:check` allowlist (never use broad Prettier globs over docs).
6. Do not commit or push without separate explicit Product Owner authorization.

---

## 6. Next Session Resume Steps

1. Review [PHASE_2_FINAL_ACCEPTANCE_REPORT.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/PHASE_2_FINAL_ACCEPTANCE_REPORT.md) (`PHASE 2 STATUS: COMPLETE — WITH OUTSTANDING TECHNICAL DEBT`, `WP-2A`–`WP-2J` formally accepted by Product Owner on `2026-12-17`).
2. Await explicit Product Owner authorization for consolidated Git commit/push (if desired) and for beginning **Phase 3 — Frontend Preparation (`OD-025`–`OD-027` resolution & planning)**. Phase 3 coding has not started.
