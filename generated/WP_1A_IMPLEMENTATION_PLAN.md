# WP-1A Implementation Plan — Backend Foundation & Tooling (Revised — Final)

**Prepared by:** Principal Software Architect & Technical Lead  
**Date:** 2026-12-15 (Revision 6 — Final PO Corrections)  
**Phase / Work Package:** Phase 1 / `WP-1A` — Backend Foundation & Tooling  
**Baseline Verified:** Git `main...origin/main` at commit `dafeec9` (26 files, clean working tree)  
**Authoritative Inputs:** `README.md`, `docs/*`, and `generated/*` (`OPEN_DECISIONS_REGISTER.md`, `REQUIREMENTS_TRACEABILITY_MATRIX.md`, `ARCHITECTURE_DECISION_RECORDS.md`, `PHASE_0_CLOSURE_REPORT.md`, `PHASE_1_READINESS_REPORT.md`, `DOCUMENTATION_AUDIT_REPORT.md`)  
**Status:** Planning Artifact Only — **Awaiting explicit Product Owner approval before implementation**

---

## 1. Scope and Objectives

### 1.1 Objective
Establish the **single Next.js TypeScript backend foundation, strict architectural layer boundaries, fail-closed configuration validation, framework-independent error/response envelope contracts, structured observability, and deterministic Vitest testing infrastructure** required for `WP-1B`–`WP-1E`, without implementing business services, agents, domain APIs, database persistence, or frontend UI.

### 1.2 Exact `WP-1A` Scope
1. **Single Next.js Project & Exact Dependency Pinning:** Initialize `package.json` with exact engine pinning (`node: 24.19.0`, `npm: 11.17.0`), **exact pinned dependency versions** (`--save-exact`, verified in §5), and a deterministic `package-lock.json` (`OD-007`) for Next.js App Router backend foundation, Zod, Vercel AI SDK core (`ai` — zero live LLM provider SDKs while `OD-010` is open), TypeScript, Vitest, ESLint, import-boundary enforcement, and Prettier.
2. **TypeScript Strict Configuration:** Configure `tsconfig.json` with strict type-checking and `@/*` path aliases.
3. **Approved Folder Structure:** Establish the single-project layered backend directory structure (`src/app/api/`, `src/services/`, `src/repositories/`, `src/agent/{orchestrator,agents,tools,models}/`, `src/validation/`, `src/domain/`, `src/infrastructure/`, `src/lib/`, `tests/{unit,integration,agent}/`), keeping `src/components/` unimplemented until Phase 3.
4. **ESLint & Strict `WP-1A` File Allowlist Prettier Enforcement:** Configure `eslint.config.mjs` with `eslint-plugin-boundaries` to enforce strict layer isolation (`FR-AGENT-004`, `ADR-008`), plus an explicit Prettier file list targeting **only the exact `WP-1A`-owned code and config files** (never capturing future `WP-1B`–`WP-1E` files or touching `docs/`, `generated/`, `prompts/`, or `README.md`).
5. **Zod Validation Foundation (Infrastructure-Independent):** Build shared Zod base schemas and pure discriminated validation helpers (`src/validation/common.ts`) returning structured validation issues without importing `src/infrastructure/` (`FR-AGENT-003`, `NFR-SEC-003`); application error normalization (`ZodError` / validation issues -> `ValidationError`) lives in `src/infrastructure/errors.ts`.
6. **Framework-Independent Error & Response Envelope Foundation:** Implement typed `AppError` classes, stable SRS/API error code mappings, safe client error serialization, and pure framework-independent `{ data, meta }` / `{ error }` envelope builders in `src/infrastructure/` (with Next.js `NextResponse` conversion isolated strictly to `src/app/api/`).
7. **Structured Logging & Request/Correlation ID Handling:** Implement structured JSON logger with automatic secret/sensitive-field redaction (`NFR-OBS-001`, `NFR-SEC-002`) and request/correlation ID context propagation (`AsyncLocalStorage` + safe `x-request-id` validation).
8. **Fail-Closed Environment Configuration & Validation:** Implement Zod-validated environment configuration (`src/infrastructure/env.ts`) checking variable names/formats, operational limit defaults (`OD-008`: `8` steps, `30` messages, `10m` confirmation expiry), and **strict fail-closed `OD-006` synthetic identity safeguards** (disabled by default, explicit opt-in required, rejected in production/staging/unknown/ambiguous environments), plus a secret-free `.env.example`.
9. **Vitest Testing Infrastructure, Scripts & Pinned CI:** Configure `vitest.config.ts`, deterministic offline test setup, `package.json` scripts (`typecheck`, `lint`, `format:check`, `test`, `test:watch`, `test:coverage`, `check`), and `.github/workflows/ci.yml` enforcing exact Node.js (`24.19.0`) and npm (`11.17.0`) version checks before `npm ci` and `WP-1A` checks.

---

## 2. Baseline Inspection Findings & Requirement Traceability

### 2.1 Baseline Verification Summary
- **Git Branch & Commit:** `main...origin/main` at root commit `dafeec9` (`docs(phase-0): establish baseline documentation, audit, ADRs, RTM, and closure artifacts`), working tree clean.
- **Disregarded Documents:** Confirmed none of `ARCHITECTURE.md`, `PHASES.md`, or `SECURITY.md` exist in the repository or are used as references.

### 2.2 Document Alignment & Unresolved Decisions Relevant to `WP-1A`
1. **Folder Naming Alignment:** `PHASE_1_READINESS_REPORT.md` used illustrative paths (`src/ai/`, `src/core/`, `src/config/`), whereas the Product Owner's Phase 1 / `WP-1A` authorization specifies the canonical folder tree: `src/agent/{orchestrator,agents,tools,models}/`, `src/validation/`, `src/domain/`, `src/infrastructure/`, `src/lib/`, `src/repositories/`, `src/services/`, `src/app/api/`, and `tests/{unit,integration,agent}/`. **`WP-1A` follows the Product Owner's canonical tree strictly.**
2. **Next.js Build Verification Strategy Without Frontend UI:** `PRD.md` §9 and the single-project rule require Next.js App Router, while Phase 1 prohibits frontend UI (`src/components/`, UI pages). During `WP-1A`, static verification relies on `tsc --noEmit`, `eslint`, scoped `prettier --check`, and `vitest` (and `next typegen` verification on `next.config.ts` / `src/app/api` structure). Full `next build` route-handler verification occurs in `WP-1E` once `/api/health` exists, without adding frontend UI components or pages.
3. **Unresolved Decisions Potentially Affecting `WP-1A`:**
   - `OD-010` (LLM Provider/Model — **OPEN**): `WP-1A` **must not** install provider-specific SDKs (`@ai-sdk/openai`, `@ai-sdk/google`, `@ai-sdk/anthropic`, etc.) or require provider API keys in env validation; `env.ts` defaults to `AI_MODE=mock`.
   - `OD-017` (API Contract Details — **OPEN**): Pure envelopes in `WP-1A` follow `SRS.md` §6 and `API_SPECIFICATION.md` §2.3/§6; `/api/health` vs `/api/ready`, cursor format, `PATCH` semantics, and `version` fields remain deferred to `WP-1E`.
   - `OD-018` (Schema Versioning — **OPEN**): Response `meta` supports optional metadata hooks without locking `messages.parts` or tool schema versioning prematurely.

### 2.3 Requirement & ADR Traceability for `WP-1A`

| Requirement / ADR ID | Requirement Summary | `WP-1A` Component |
|---|---|---|
| `ADR-001`, `ADR-002` | Backend-first single-project separation; P0-only Phase 1 | Folder layout + ESLint boundary matrix; no DB/UI/P1 modules |
| `ADR-007` (`OD-006`) | Fail-closed pre-auth synthetic identity guard (disabled by default, opt-in, dev/test only) | `src/infrastructure/env.ts` strict environment & opt-in guard (runtime `IdentityResolver` in `WP-1B`) |
| `ADR-008` (`OD-007`) | TS strict, Vitest, ESLint import boundaries, Zod, exact pinned deps | `package.json`, `package-lock.json`, `tsconfig.json`, `eslint.config.mjs`, `vitest.config.ts`, `src/validation/` |
| `ADR-009` (`OD-008`) | Configurable limits: `8` steps, `30` messages, `10m` expiry | `src/infrastructure/env.ts` validated defaults |
| `ADR-010` (`OD-009`) | Provider-agnostic factory + Vercel AI SDK foundation | Exact-pinned `ai` package only (zero provider adapters); `AI_MODE=mock` default |
| `FR-AGENT-003`, `NFR-SEC-003` | Zod input validation & boundary error normalization | `src/validation/common.ts` (pure helpers, zero infra imports) + `src/infrastructure/errors.ts` (`ValidationError` normalization) |
| `FR-AGENT-004` | Tools/agents never access repositories/DB directly | `eslint.config.mjs` (`eslint-plugin-boundaries`) + negative boundary tests |
| `FR-AGENT-012`, `SRS.md` §6 | Safe, standardized error envelopes & HTTP status mapping | `src/infrastructure/errors.ts`, `src/infrastructure/response.ts` (framework-independent) |
| `NFR-SEC-002` | Never expose API keys or server secrets | `src/infrastructure/env.ts` (names/validation only), `src/infrastructure/logger.ts` redaction |
| `NFR-OBS-001` | Structured metadata logging & correlation without sensitive leaks | `src/infrastructure/logger.ts`, `src/infrastructure/request-context.ts` |
| `NFR-MAINT-001` | Strict TypeScript, typed contracts, lint, scoped format, automated tests | `tsconfig.json`, `eslint.config.mjs`, `.prettierrc`, `.prettierignore`, `vitest.config.ts`, CI workflow |
| `NFR-TEST-001` | Default tests require no live model or paid external API | `vitest.config.ts` + CI (`npm ci`, offline tests) |

---

## 3. Architecture and Folder Structure

### 3.1 Approved Single-Project Layered Structure
```text
TO-DO_Agent/
├── docs/                              # Existing approved planning docs (untouched)
├── generated/                         # Existing Phase 0 artifacts + this plan (untouched by Prettier)
├── prompts/                           # Existing prompt archive (untouched by Prettier)
├── src/
│   ├── app/
│   │   └── api/                       # Next.js API routes & NextResponse HTTP adapter (WP-1E; placeholder in WP-1A)
│   ├── services/                      # Business logic & port implementations (WP-1C)
│   ├── repositories/                  # Repository interfaces & in-memory doubles (WP-1B)
│   ├── agent/                         # Orchestrator & specialized agents (WP-1D)
│   │   ├── orchestrator/              # Orchestrator engine (uses domain/orchestration ports)
│   │   ├── agents/                    # 8 specialized agent definitions (tool-only execution)
│   │   ├── tools/                     # Tool Registry, Permission Manager, Execution Engine, tool adapters
│   │   └── models/                    # Provider-agnostic ModelFactory & MockModel
│   ├── validation/                    # Zod schemas & shared validation helpers (WP-1A+)
│   ├── domain/                        # Pure domain models, types & orchestration port interfaces (WP-1B)
│   ├── infrastructure/                # Framework-independent env, logger, request context, errors, envelopes (WP-1A)
│   └── lib/                           # Pure shared utilities (WP-1A+)
├── tests/
│   ├── unit/                          # Foundation, infrastructure, validation, boundary tests
│   ├── integration/                   # Repository/API contract tests (WP-1B–1E)
│   └── agent/                         # Agent/tool/orchestration/streaming tests (WP-1D)
├── .github/workflows/ci.yml           # CI with explicit Node/npm setup, npm ci, and offline checks
├── .env.example                       # Non-secret env variable template (synthetic identity disabled by default)
├── .prettierrc                        # Formatting rules for WP-1A-owned code/config files
├── .prettierignore                    # Excludes docs/, generated/, prompts/, README.md, build/test artifacts
├── eslint.config.mjs                  # ESLint + import-boundary enforcement
├── next.config.ts                     # Next.js server-focused config
├── package.json                       # Exact pinned dependencies (`--save-exact`) & scripts
├── package-lock.json                  # Deterministic lockfile
├── tsconfig.json                      # Strict TypeScript config
└── vitest.config.ts                   # Vitest test configuration
```
*(Note: `src/components/` is intentionally omitted until Phase 3; ESLint boundary rules pre-declare the `components` isolation rule for future safety.)*

### 3.2 Enforced Import-Boundary Matrix (`eslint-plugin-boundaries`)

| Source Layer | Allowed Imports | Explicitly Forbidden Imports |
|---|---|---|
| `domain` | `lib`, `zod` (types/primitives only) | `repositories`, `services`, `agent`, `infrastructure`, `app/api`, `components`, `next`, **`drizzle-orm`**, **`drizzle-kit`**, **`@supabase/*`**, **`pg`** |
| `validation` | `domain`, `lib`, `zod` | `repositories`, `services`, `agent`, `infrastructure`, `app/api`, `components`, `next`, **`drizzle-orm`**, **`drizzle-kit`**, **`@supabase/*`**, **`pg`** |
| `lib` | `domain` (types), pure utilities | `repositories`, `services`, `agent`, `infrastructure`, `app/api`, `components`, `next`, **`drizzle-orm`**, **`drizzle-kit`**, **`@supabase/*`**, **`pg`** |
| `infrastructure` | `domain`, `validation`, `lib`, `zod`, Node built-ins | **`next`** (no `NextResponse`/`NextRequest`), `repositories`, `services`, `agent`, `app/api`, `components`, **`drizzle-orm`**, **`drizzle-kit`**, **`@supabase/*`**, **`pg`** |
| `repositories` | `domain`, `infrastructure`, `lib` | `services`, `agent`, `app/api`, `components`, `next`, **`drizzle-orm`**, **`drizzle-kit`**, **`@supabase/*`**, **`pg`** *(Phase 1 uses interfaces & in-memory doubles only; DB implementations belong strictly to Phase 2)* |
| `services` | `domain` (including orchestration port interfaces), `validation`, `repositories` (interfaces), `infrastructure`, `lib` | `agent`, `app/api`, `components`, `next`, **`drizzle-orm`**, **`drizzle-kit`**, **`@supabase/*`**, **`pg`** |
| `agent/tools` | `services`, `validation`, `domain`, `infrastructure`, `lib`, `zod` | **`repositories`**, **`drizzle-orm`**, **`drizzle-kit`**, **`@supabase/*`**, **`pg`**, `app/api`, `components`, `next` |
| `agent/agents` | `agent/tools` (tool execution engine / registry / permission contracts), `agent/models`, `validation`, `domain`, `infrastructure`, `lib`, `ai` | **`repositories`**, **`services`**, **`drizzle-orm`**, **`drizzle-kit`**, **`@supabase/*`**, **`pg`**, `app/api`, `components`, `next` |
| `agent/orchestrator` | `agent/agents`, `agent/tools` (Execution Engine / Registry / Permission Manager), `agent/models`, `domain` (domain models & **orchestration port interfaces**), `validation`, `infrastructure`, `lib`, `ai` | **`repositories`**, **`services`**, **`drizzle-orm`**, **`drizzle-kit`**, **`@supabase/*`**, **`pg`**, `app/api`, `components`, `next` |
| `agent/models` | `domain`, `infrastructure`, `lib`, `ai`, `zod` | **`repositories`**, **`services`**, **`drizzle-orm`**, **`drizzle-kit`**, **`@supabase/*`**, **`pg`**, `app/api`, `components`, `next` |
| `app/api` | `services`, `agent/orchestrator`, `validation`, `domain`, `infrastructure`, `lib`, `next` | **`repositories`** (routes call services / composition root only), **`drizzle-orm`**, **`drizzle-kit`**, **`@supabase/*`**, **`pg`**, `components` |
| `components` (Phase 3) | `lib`, client UI deps | `repositories`, `services`, `agent`, `infrastructure` (server-only), **`drizzle-orm`**, **`drizzle-kit`**, **`@supabase/*`**, **`pg`** |

### 3.3 Orchestrator, Agent, Tool & Service Boundary Rules
1. **Service & Repository Relationship (`WP-1B` / `WP-1C`):** `src/services/` **may** depend on `src/repositories/` **interfaces** (backed by in-memory doubles in `WP-1B`). `src/services/` **must not** import database implementation packages (`drizzle-orm`, `drizzle-kit`, `@supabase/*`, `pg`) directly. Database-backed repository implementations belong strictly to **Phase 2**.
2. **Where Orchestration Ports Belong & How Orchestrator Accesses Capabilities:** Interface contracts needed by the orchestrator for bounded conversation-history and execution-trace persistence (`ConversationHistoryPort`, `ExecutionTracePort`) belong in **`src/domain/`** (e.g., `src/domain/ports/` in `WP-1B`) using pure domain types only. For conversation-history and execution-trace persistence, `src/agent/orchestrator/` must depend **exclusively** on those `src/domain/` port interfaces and **never** directly import `src/services/` or `src/repositories/`. All other orchestrator dependencies (such as `agent/agents`, `agent/tools`, `agent/models`, `domain` models, `validation`, `infrastructure`, `lib`, and `ai`) must strictly follow the approved §3.2 import-boundary matrix. At runtime, the `src/app/api/` composition root injects concrete `src/services/` implementations (`ConversationService`, trace service) through the appropriate ports.
3. **Non-Bypassable Agent Tool & Control Gate:** `src/agent/agents/` **cannot** import `src/services/` or `src/repositories/` directly; agents may only invoke domain capabilities through the approved tool execution architecture in `src/agent/tools/` (`ToolRegistry` + `PermissionManager` + `ExecutionEngine`), which enforces agent capability allowlists, Zod validation, server-injected `ownerId`, step/timeout limits, and confirmation gating. `src/agent/tools/` adapters call `src/services/` and **never** import `src/repositories/` or database packages.
4. **API Route & Layer Database Prohibitions:** `src/app/api/**` **cannot** import `src/repositories/**` directly (routes go through `src/services/` and the orchestrator composition root). All four database packages (`drizzle-orm`, `drizzle-kit`, `@supabase/*`, `pg`) are forbidden across every Phase 1 layer (`domain`, `validation`, `lib`, `infrastructure`, `repositories` [Phase 1], `services`, `agent/**`, `app/api/**`, and Phase 3 `components/**`), enforced statically by `eslint-plugin-boundaries`. No database packages are installed in Phase 1.
5. **Validation & Infrastructure Direction:** `src/validation/` depends only on `domain`, `lib`, and `zod` and **must not** import `src/infrastructure/` (avoiding any `validation` ↔ `infrastructure` circular dependency). Error normalization from Zod / validation issues into `ValidationError` and `{ error }` envelopes lives in `src/infrastructure/errors.ts` (and at service/API boundaries), since `infrastructure` may import `validation` types cleanly.

---

## 4. Proposed Files to Create or Modify

### Root Configuration & CI Files (New)
1. `package.json` — **Exact pinned versions** from §5 (no `^` or `~`), `"engines": { "node": "24.19.0", "npm": "11.17.0" }`, and scripts (`typecheck`, `lint`, `format:check`, `test`, `test:watch`, `test:coverage`, `check`), with `format:check` defined as an **explicit `WP-1A`-only file list** (no broad `*.json`, `*.mjs`, `*.ts`, `src/**/*.ts`, or `tests/**/*.ts` globs):
   ```json
   "format:check": "prettier --check package.json tsconfig.json next.config.ts eslint.config.mjs vitest.config.ts .prettierrc .github/workflows/ci.yml src/infrastructure/env.ts src/infrastructure/errors.ts src/infrastructure/response.ts src/infrastructure/request-context.ts src/infrastructure/logger.ts src/validation/common.ts tests/unit/infrastructure/env.test.ts tests/unit/infrastructure/errors-and-response.test.ts tests/unit/infrastructure/logger.test.ts tests/unit/infrastructure/request-context.test.ts tests/unit/validation/common.test.ts tests/unit/architecture/import-boundaries.test.ts"
   ```
2. `package-lock.json` — Deterministic lockfile generated via `npm install --save-exact`.
3. `tsconfig.json` — Strict TypeScript compiler settings (`strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `@/*` -> `./src/*`).
4. `next.config.ts` — Minimal Next.js config (`poweredByHeader: false`).
5. `eslint.config.mjs` — Flat ESLint config with Next.js TypeScript rules + `eslint-plugin-boundaries` encoding the §3.2 matrix + `eslint-config-prettier`.
6. `.prettierrc` & `.prettierignore` — Formatting config for `WP-1A`-owned code/config files; `.prettierignore` acts as defense-in-depth excluding `docs/`, `generated/`, `prompts/`, `README.md`, `package-lock.json`, `.next/`, `coverage/`, and `node_modules/` alongside the explicit allowlist in `format:check`.
7. `vitest.config.ts` — Vitest config (Node environment, `@/*` alias, `.next/` excluded, offline deterministic defaults).
8. `.env.example` — Non-secret placeholder variable names and safe defaults only (synthetic identity **disabled by default**).
9. `.github/workflows/ci.yml` — Executes the exact CI toolchain sequence:
   1. Configure Node.js `24.19.0` (`actions/setup-node` with `node-version: "24.19.0"`).
   2. Install npm `11.17.0` explicitly: `npm install -g npm@11.17.0`.
   3. Verify `node -v` equals `v24.19.0` and `npm -v` equals `11.17.0`, failing immediately (`exit 1`) if either does not match.
   4. Run `npm ci` against the deterministic `package-lock.json`.
   5. Run `npm run check` (`typecheck`, `lint`, allowlist `format:check`, `test`) with zero external API secrets.

### Source Foundation Files (New)
10. `src/infrastructure/env.ts` — Zod-validated environment schema, operational limit defaults (`OD-008`: `8`, `30`, `10`), and **fail-closed `OD-006` synthetic identity safeguards** (disabled by default; explicit opt-in required; strictly rejected in `production`, `staging`, `preview`, or any missing/unknown/ambiguous environment).
11. `src/infrastructure/errors.ts` — `AppError` base class, typed subclasses (`ValidationError`, `UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`, `ConfirmationRequiredError`, `RateLimitedError`, `ModelUnavailableError`, `ToolFailedError`, `InternalError`), error-code-to-HTTP-status map, safe error normalizer (`toSafeErrorPayload`), and **Zod / `ValidationIssueDetail` → `ValidationError` normalization helpers** (`ValidationError.fromIssues` / `normalizeZodError`) kept cleanly at the infrastructure/application boundary.
12. `src/infrastructure/response.ts` — **Framework-independent** envelope builders (`buildSuccessEnvelope`, `buildErrorEnvelope`, `EnvelopeResult<T>`) returning pure `{ statusCode, body: { data, meta } | { error } }` objects with **zero `next` / `NextResponse` imports**. *(Next.js `NextResponse.json(...)` conversion lives strictly in `src/app/api/` in `WP-1E`.)*
13. `src/infrastructure/request-context.ts` — `AsyncLocalStorage`-based request/correlation ID storage (`runWithRequestContext`, `getRequestId`, `resolveCorrelationId` validating optional `x-request-id`).
14. `src/infrastructure/logger.ts` — Structured JSON logger attaching `requestId`/timestamp and recursively redacting sensitive keys and oversized/private payloads.
15. `src/validation/common.ts` — Pure, **infrastructure-independent** Zod schemas and helpers (`ValidationIssueDetail`, `ValidationResult<T>`, `validateWithSchema`, `uuidSchema`, `nonEmptyTrimmedString`, `isoDateTimeSchema`, `paginationLimitSchema`) with **zero imports from `src/infrastructure/`**.
16. Layer directory placeholders (`.gitkeep` files in `src/app/api/`, `src/services/`, `src/repositories/`, `src/domain/`, `src/lib/`, `src/agent/{orchestrator,agents,tools,models}/`, `tests/{integration,agent}/`) — Preserves the approved folder skeleton without prematurely implementing `WP-1B`–`WP-1E`.

### Foundation Verification Tests (New)
17. `tests/unit/infrastructure/env.test.ts` — Tests:
    - Operational defaults (`8` steps, `30` messages, `10m` confirmation expiry).
    - **Synthetic identity disabled by default** when opt-in flags are omitted.
    - Explicit opt-in succeeds **only** in explicit `development` or `test` environments.
    - **Rejects synthetic identity** in `production`, `staging`, `preview`, and any unknown/unrecognized environment.
    - **Fails closed** when `NODE_ENV` or environment configuration is missing, empty, or ambiguous/conflicting (e.g., `NODE_ENV=production` paired with `APP_ENV=development` or synthetic opt-in).
    - Zero secrets leaked in validation error messages.
18. `tests/unit/infrastructure/errors-and-response.test.ts` — Validates all 10 error codes, HTTP status mapping, stack-trace/cause stripping, `ValidationError` normalization from Zod/validation issues, and pure framework-independent `{ statusCode, body }` envelope outputs.
19. `tests/unit/infrastructure/logger.test.ts` — Validates structured JSON output, `requestId` inclusion, and recursive redaction (`apiKey`, `token`, `secret`, `password`, `authorization`, `cookie`, `DATABASE_URL`).
20. `tests/unit/infrastructure/request-context.test.ts` — Validates `AsyncLocalStorage` isolation across concurrent async scopes and `x-request-id` sanitization/fallback generation.
21. `tests/unit/validation/common.test.ts` — Validates reusable Zod schemas and pure `ValidationResult<T>` output (`ok: true/false` with `ValidationIssueDetail[]`) without infrastructure coupling.
22. `tests/unit/architecture/import-boundaries.test.ts` — Programmatic ESLint verification (`ESLint.lintText`) covering all 12 layers in §3.2 (including synthetic file paths such as `src/components/sample.tsx` for the `components` rule without creating `src/components/` or any frontend components), testing valid imports (`services` importing `repositories` interfaces, `agent/orchestrator` importing `domain` ports, `agent/tools` importing `services`, `infrastructure` importing `validation`) and explicit negative boundary checks across every layer:
    - **Database-package prohibition across all 12 layers:** Explicit negative ESLint tests proving **`domain`**, **`validation`**, **`lib`**, **`infrastructure`**, **`repositories`** (Phase 1), **`services`**, **`agent/tools`**, **`agent/agents`**, **`agent/orchestrator`**, **`agent/models`**, **`app/api`**, and **`components`** (tested via synthetic `src/components/...` paths only; no actual `src/components/` directory or UI files created) cannot import any of `drizzle-orm`, `drizzle-kit`, `@supabase/*`, or `pg`.
    - **Layer-coupling prohibitions:**
      - `validation` importing `infrastructure`.
      - `infrastructure` importing `next`.
      - `agent/tools`, `agent/agents`, `agent/orchestrator`, and `agent/models` importing `repositories` (and `agent/agents`, `agent/orchestrator`, `agent/models` importing `services`).
      - `app/api` importing `repositories`.
      - `components` (synthetic path) importing `repositories`, `services`, `agent`, or `infrastructure`.

*(No existing files in `docs/`, `generated/`, `prompts/`, or `README.md` will be modified.)*

---

## 5. Dependency Compatibility Matrix & Verification Evidence

### 5.1 Verification Method
All exact package versions, `engines`, `dependencies`, and `peerDependencies` below were verified directly against official npm registry metadata on `2026-12-15` using **version-specific queries** in the exact format:

```bash
npm view <package>@<exact-version> version peerDependencies engines --json
```

For `eslint-config-next@16.5.1`, its bundled `dependencies` map (`npm view eslint-config-next@16.5.1 dependencies --json`) and the exact `peerDependencies` of those bundled ESLint plugins were also queried directly against the official registry (zero packages were installed and no `package.json`/`package-lock.json` was created).

### 5.2 Exact Dependency Compatibility Matrix

| Component / Package | Scope | Exact Version | Version-Specific Official npm Metadata & Compatibility Evidence |
|---|---|---|---|
| **Node.js** | Runtime | `24.19.0` | Verified local runtime (`v24.19.0`); pinned in `package.json` `engines.node` and CI pre-check. Satisfies `next@16.5.1` (`>=20.9.0`), `ai@7.1.5` (`>=22`), `vitest@5.1.2` (`^24.0.0`), `eslint@9.39.5` (`>=21.1.0`), `eslint-plugin-boundaries@7.4.5` (`>=18.18`). |
| **npm** | Package Manager | `11.17.0` | Verified local CLI (`11.17.0`); pinned in `package.json` `engines.npm` and installed explicitly in CI via `npm install -g npm@11.17.0` before `npm ci`. |
| `next` | `dependencies` | `16.5.1` | Verified via `npm view next@16.5.1 version peerDependencies engines --json`: `engines.node: >=20.9.0`; peer `react` & `react-dom`: `^18.2.0 \|\| ^19.0.0`. Matches `eslint-config-next@16.5.1`. |
| `react` | `dependencies` | `19.3.1` | Verified via `npm view react@19.3.1 version peerDependencies engines --json`: `engines.node: >=0.10.0`; satisfies `next@16.5.1` (`^19.0.0`) and matches `react-dom@19.3.1`. |
| `react-dom` | `dependencies` | `19.3.1` | Verified via `npm view react-dom@19.3.1 version peerDependencies engines --json`: exact match with `react@19.3.1`; peer `react: ^19.3.1`; satisfies `next@16.5.1` (`^19.0.0`). |
| `ai` (Vercel AI SDK) | `dependencies` | `7.1.5` | Verified via `npm view ai@7.1.5 version peerDependencies engines --json`: `engines.node: >=22`; peer `zod: ^3.25.76 \|\| ^4.1.8`. Installed **without** provider-specific SDKs while `OD-010` remains `OPEN`. |
| `zod` | `dependencies` | `4.6.7` | Verified via `npm view zod@4.6.7 version peerDependencies engines --json`: version `4.6.7` (no restrictive peerDependencies/engines); satisfies `ai@7.1.5` (`^4.1.8`). Approved (`OD-007`). |
| `typescript` | `devDependencies` | `6.0.3` | Verified via `npm view typescript@6.0.3 version peerDependencies engines --json`: `engines.node: >=14.17`; satisfies `eslint-config-next@16.5.1` and `typescript-eslint@8.76.0` peer requirement (`>=4.8.4 <6.1.0`). *(Note: `typescript@7.0.2` is excluded due to `<6.1.0` peer cap.)* |
| `@types/node` | `devDependencies` | `24.19.5` | Verified via `npm view @types/node@24.19.5 version peerDependencies engines --json`: `peerDependencies: {}`; matches Node.js `24.19.0` and satisfies `vitest@5.1.2` peer (`^22.0.0 \|\| >=24.0.0`). |
| `@types/react` | `devDependencies` | `19.3.4` | Verified via `npm view @types/react@19.3.4 version peerDependencies engines --json`: `peerDependencies: {}`; matches React `19.3.1` and satisfies `@types/react-dom@19.3.0` (`^19.3.0`). |
| `@types/react-dom` | `devDependencies` | `19.3.0` | Verified via `npm view @types/react-dom@19.3.0 version peerDependencies engines --json`: peer `@types/react: ^19.3.0` satisfied by `19.3.4`; matches React DOM `19.3.1`. |
| `vitest` | `devDependencies` | `5.1.2` | Verified via `npm view vitest@5.1.2 version peerDependencies engines --json`: `engines.node: ^22.12.0 \|\| ^24.0.0 \|\| >=26.0.0`; peer `@types/node` satisfied by `24.19.5`. |
| `@vitest/coverage-v8` | `devDependencies` | `5.1.2` | Verified via `npm view @vitest/coverage-v8@5.1.2 version peerDependencies engines --json`: exact match with `vitest@5.1.2` (peer `vitest: 5.1.2`). |
| `eslint` | `devDependencies` | `9.39.5` | Verified via `npm view eslint@9.39.5 version peerDependencies engines --json`: `engines.node: ^18.18.0 \|\| ^20.9.0 \|\| >=21.1.0`; peer `jiti: *`. Required instead of ESLint 10 because `eslint-config-next@16.5.1` bundles plugins whose actual peer ranges cap ESLint at `^9` (`eslint-plugin-react@7.37.5`: `^3 \|\| ... \|\| ^9.7`; `eslint-plugin-import@2.32.0`: `^2 \|\| ... \|\| ^9`; `eslint-plugin-jsx-a11y@6.10.2`: `^3 \|\| ... \|\| ^9`), while also satisfying `eslint-config-next@16.5.1` (`>=9.0.0`), `eslint-plugin-boundaries@7.4.5` (`>=6.0.0`), and `eslint-config-prettier@10.2.0` (`>=7.0.0`). |
| `eslint-config-next` | `devDependencies` | `16.5.1` | Verified via `npm view eslint-config-next@16.5.1 version peerDependencies engines --json` (`peerDependencies`: `eslint: >=9.0.0`, `typescript: >=4.8.4 <6.1.0`) and `npm view eslint-config-next@16.5.1 dependencies --json` (`globals@16.4.0`, `typescript-eslint@^8.56.0`, `eslint-plugin-react@^7.37.0`, `eslint-plugin-import@^2.32.0`, `eslint-plugin-jsx-a11y@^6.10.0`, `@next/eslint-plugin-next@16.5.1`, `eslint-plugin-react-hooks@^7.1.0`, `eslint-import-resolver-node@^0.3.6`, `eslint-import-resolver-typescript@^3.5.2`). |
| `eslint-plugin-boundaries` | `devDependencies` | `7.4.5` | Verified via `npm view eslint-plugin-boundaries@7.4.5 version peerDependencies engines --json`: `engines.node: >=18.18`; peer `eslint: >=6.0.0` (satisfied by `9.39.5`). |
| `eslint-config-prettier` | `devDependencies` | `10.2.0` | Verified via `npm view eslint-config-prettier@10.2.0 version peerDependencies engines --json`: peer `eslint: >=7.0.0` (satisfied by `9.39.5`). |
| `prettier` | `devDependencies` | `3.10.3` | Verified via `npm view prettier@3.10.3 version peerDependencies engines --json`: `engines.node: >=14`; scoped strictly via §6.1 explicit allowlist. |

**Post-Install Verification in `WP-1A` Step 1:** Immediately after `npm install --save-exact`, verify `package.json` contains zero `^`/`~` ranges, deterministic `package-lock.json` is generated, and `npm ls --all` exits `0` with zero peer-dependency warnings or conflicts.

**Explicitly Excluded Packages in `WP-1A`:** Any provider-specific AI SDK (`@ai-sdk/openai`, `@ai-sdk/google`, `@ai-sdk/anthropic`, etc. — `OD-010` open), `drizzle-orm`, `drizzle-kit`, `@supabase/supabase-js`, `pg`, `ioredis`, `bullmq`, `tailwindcss`, `shadcn`, `gsap`, `lenis`, `framer-motion`, `lucide-react`.

---

## 6. Testing Strategy (`WP-1A`)

### 6.1 Strict `WP-1A` Prettier File Allowlist & Formatting Strategy
- **Exact `format:check` Command (no broad globs; lists only `WP-1A`-owned files):**
  ```bash
  prettier --check package.json tsconfig.json next.config.ts eslint.config.mjs vitest.config.ts .prettierrc .github/workflows/ci.yml src/infrastructure/env.ts src/infrastructure/errors.ts src/infrastructure/response.ts src/infrastructure/request-context.ts src/infrastructure/logger.ts src/validation/common.ts tests/unit/infrastructure/env.test.ts tests/unit/infrastructure/errors-and-response.test.ts tests/unit/infrastructure/logger.test.ts tests/unit/infrastructure/request-context.test.ts tests/unit/validation/common.test.ts tests/unit/architecture/import-boundaries.test.ts
  ```
- **Included:** Strictly the 7 `WP-1A` config/CI files, 6 `WP-1A` source files, and 6 `WP-1A` test files listed above. Future `WP-1B`–`WP-1E` files are **not** automatically captured by broad patterns.
- **Excluded (never formatted or checked):** `docs/`, `generated/`, `prompts/`, `README.md`, unrelated/future files, `package-lock.json`, `.next/`, `coverage/`, `node_modules/`.

Aligned with `TESTING_STRATEGY.md` §3.1, §3.2, §3.10, and §7:
1. **Static & CI Gates:**
   - CI toolchain gate configures Node.js `24.19.0`, runs `npm install -g npm@11.17.0`, verifies `node -v` == `v24.19.0` and `npm -v` == `11.17.0` (failing immediately if either mismatches), runs `npm ci`, and then executes `npm run check`.
   - `npm run typecheck` (`tsc --noEmit`) passes with 0 errors under strict settings.
   - `npm run lint` (`eslint .`) passes with 0 warnings/errors.
   - `npm run format:check` runs the exact `WP-1A` Prettier allowlist command above and exits `0` without inspecting `docs/`, `generated/`, `prompts/`, `README.md`, or non-`WP-1A` files.
   - Next.js config/type integration verified cleanly (`next typegen` if applicable without frontend pages; full `next build` route verification deferred to `WP-1E` when `/api/health` is added, with zero frontend UI created).
2. **Deterministic Unit Tests (`tests/unit/`):**
   - `env.test.ts`: default operational limits (`8`, `30`, `10`); synthetic identity disabled by default; explicit opt-in allowed only in explicit `development`/`test`; rejected in `production`, `staging`, `preview`, and unknown environments; fails closed on missing/empty/ambiguous environment configuration.
   - `errors-and-response.test.ts`: all 10 error codes, HTTP status mapping, stack/cause stripping, `ValidationError` normalization, pure framework-independent envelope structure.
   - `logger.test.ts`: structured JSON output, `requestId` correlation, recursive secret key redaction.
   - `request-context.test.ts`: concurrent `AsyncLocalStorage` isolation and `x-request-id` validation/fallback.
   - `common.test.ts`: pure Zod schema helpers and `ValidationResult<T>` output (zero `infrastructure` imports).
3. **Architectural Boundary Enforcement Tests (`tests/unit/architecture/import-boundaries.test.ts`):**
   - Programmatic ESLint verification of all allowed and forbidden edges in §3.2:
     - Allowed: `services` → `repositories` (interfaces); `agent/orchestrator` → `domain` ports; `agent/tools` → `services`; `infrastructure` → `validation`.
     - Forbidden: `validation` → `infrastructure`; `infrastructure` → `next` / DB libs; `repositories` (Phase 1) & `services` → `drizzle-orm` / `drizzle-kit` / `@supabase/*` / `pg`; `agent/tools` → `repositories` / DB libs; `agent/agents|orchestrator|models` → `services` / `repositories` / DB libs; **`app/api` → `repositories` / `drizzle-orm` / `drizzle-kit` / `@supabase/*` / `pg`**.
4. **Offline & Secret-Free Execution (`NFR-TEST-001`, `NFR-SEC-002`):**
   - Zero live LLM calls, zero external network access, zero `.env` reads.

---

## 7. Security Considerations

1. **No `.env` Access or Secret Exposure:** Never read, print, or commit `.env` files; `.env.example` contains variable names and safe non-secret defaults only.
2. **Strengthened `OD-006` Fail-Closed Synthetic Identity Guard:**
   - **Disabled by default** (`IDENTITY_MODE=disabled`, `ENABLE_SYNTHETIC_IDENTITY=false`).
   - **Explicit opt-in required** to enable synthetic identity in config.
   - **Strict environment allowlist:** Permitted **only** when environment is unambiguously `development` or `test`.
   - **Explicitly rejected** in `production`, `staging`, `preview`, and any unrecognized environment.
   - **Fails closed** on missing, empty, or conflicting environment variables (throws synchronously during config validation).
3. **Log & Error Redaction (`NFR-SEC-002`, `NFR-OBS-001`):** Logger recursively redacts secret-bearing keys (`secret`, `token`, `key`, `password`, `authorization`, `cookie`, `connectionString`, `database_url`). `toSafeErrorPayload` strips `stack`, `cause`, and internal details.
4. **Correlation ID Sanitization:** `x-request-id` headers are validated against a strict safe regex/max-length before reuse; malformed headers are discarded and replaced with a generated UUID.
5. **Non-Bypassable Layer & Tool Boundaries:** ESLint boundaries enforce that agents cannot import services or repositories directly and must execute via tools/permission controls (`§3.3`).

---

## 8. Implementation Sequence (Post-Approval)

1. **Step 1 — Exact Package & Lockfile Verification:** Initialize `package.json` with exact engine constraints (`node: 24.19.0`, `npm: 11.17.0`), install the exact verified §5 versions via `npm install --save-exact`, generate deterministic `package-lock.json`, and verify `npm ls --all` exits `0` with zero peer conflicts.
2. **Step 2 — Compiler, Lint, Allowlist Format, Test & Pinned CI Config:** Create `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `.prettierrc`, `.prettierignore`, `vitest.config.ts`, `.env.example`, and `.github/workflows/ci.yml` (1. configure Node.js `24.19.0`; 2. run `npm install -g npm@11.17.0`; 3. verify `node -v` == `v24.19.0`; 4. verify `npm -v` == `11.17.0`; 5. fail immediately on mismatch; 6. run `npm ci`; 7. run `npm run check`).
3. **Step 3 — Directory Skeleton:** Create approved `src/*` and `tests/*` folders (excluding `src/components/`).
4. **Step 4 — Framework-Independent Infrastructure & Pure Validation Core:** Implement `env.ts` (strict `OD-006` fail-closed guards), `errors.ts` (with `ValidationError` normalization), `response.ts` (pure envelopes, zero `next` imports), `request-context.ts`, `logger.ts`, and `src/validation/common.ts` (pure Zod helpers, zero `infrastructure` imports).
5. **Step 5 — Verification & Evidence:** Write and run all 6 `tests/unit/` suites plus `npm run check` (`typecheck`, `lint`, strict `WP-1A`-only `format:check`, `test`). Submit `WP-1A` completion report for Product Owner approval before starting `WP-1B`.

---

## 9. Acceptance Criteria (`WP-1A`)

`WP-1A` is complete **only when all criteria pass with verifiable tool output**:
1. Single Next.js TypeScript project structure matches the Product Owner's approved directory layout (`src/app/api`, `src/services`, `src/repositories`, `src/agent/*`, `src/validation`, `src/domain`, `src/infrastructure`, `src/lib`, `tests/*`), with **zero frontend components** (`src/components/` absent).
2. `package.json` uses the exact §5 dependency versions (zero `^`/`~`) and `engines` (`node: 24.19.0`, `npm: 11.17.0`), `package-lock.json` is generated deterministically, and `npm ls --all` exits `0` with zero peer-dependency conflicts.
3. `tsconfig.json` enforces `strict: true` and `npm run typecheck` exits `0`.
4. `eslint.config.mjs` enforces the §3.2 import-boundary matrix (`validation` ≠ `infrastructure`, `infrastructure` ≠ `next`/DB libs, `repositories` [Phase 1] & `services` ≠ DB libs, `agent/*` ≠ `repositories`/DB libs, `agent/agents|orchestrator|models` ≠ `services`, `app/api` ≠ `repositories`/DB libs), `npm run lint` exits `0`, and negative ESLint boundary tests prove all forbidden imports fail lint.
5. `npm run format:check` runs the strict explicit `WP-1A` file list in §6.1 and exits `0` without inspecting or modifying `docs/`, `generated/`, `prompts/`, `README.md`, or future `WP-1B`–`WP-1E` files.
6. `.github/workflows/ci.yml` configures Node.js `24.19.0`, executes `npm install -g npm@11.17.0`, verifies `node -v` (`v24.19.0`) and `npm -v` (`11.17.0`) before `npm ci` (failing immediately on mismatch), runs `npm ci`, and executes `npm run check` offline.
7. `npm test` runs Vitest offline with 100% passing tests across `env` (including default-disabled, opt-in, prod/staging/unknown rejection, and missing/ambiguous fail-closed checks), `errors/response` (framework-independent envelopes), `logger`, `request-context`, `validation/common`, and `import-boundaries`.
8. Zero database tables/migrations, zero live LLM provider SDKs (`OD-010` open), zero business services/routes/agents, and zero `.env` secret reads/exposures exist.

---

## 10. Risks and Mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| `ai` (Vercel AI SDK) vs `zod` or `next` vs `react`/`eslint-config-next` peer mismatch | Medium | Medium | Verify peer ranges prior to `--save-exact` install and confirm clean `npm ls` resolution before locking `package-lock.json`. |
| `eslint-config-next` flat-config compatibility with ESLint 9 & `eslint-plugin-boundaries` | Medium | Medium | Validate flat config immediately in Step 2/5 via `npm run lint` and `import-boundaries.test.ts`. |
| `next build` behavior without UI pages/layout | Medium | Low | Keep `WP-1A` free of frontend UI; verify Next.js config/TS cleanly via `tsc`, `eslint`, and `next typegen` (deferring full API route `next build` verification to `WP-1E` when `/api/health` is created). |
| Future `WP-1D` orchestrator needing conversation/trace access without violating layer rules | Low | Medium | Lock `src/domain/` orchestration port interfaces + `src/app/api/` composition-root wiring in §3.2/§3.3 now. |

---

## 11. Explicit Exclusions (Out of Scope for `WP-1A`)

The following are **explicitly excluded** from `WP-1A`:
- Domain entities, orchestration port definitions, `IdentityResolver` runtime, and repository interfaces/in-memory adapters (`WP-1B`).
- Application services (`TaskService`, `ConversationService`, `ConfirmationService`) (`WP-1C`).
- Model Factory, Mock Model, Main Orchestrator, 8 Agents, Tools, and Streaming (`WP-1D`).
- Next.js `/api/*` endpoint handlers and `NextResponse` HTTP adapter (`WP-1E`).
- Live LLM provider SDKs or API calls (`OD-010` open).
- Supabase, Drizzle ORM, database schemas, or migrations (Phase 2).
- Frontend pages, layouts, hooks, styling, or `src/components/` (Phase 3).
- Real authentication/sessions (Phase 5) or Redis/Celery.

---

## 12. Estimated Implementation Milestones (`WP-1A`)

| Milestone | Scope | Verification Gate |
|---|---|---|
| **M1 — Exact Pinned Tooling, CI & Skeleton** | `package.json` (exact §5 versions + `engines`), `package-lock.json`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `.prettierrc`, `.prettierignore`, `vitest.config.ts`, `.env.example`, `.github/workflows/ci.yml` (Node `24.19.0`, `npm install -g npm@11.17.0`, version checks, `npm ci`), layer skeleton | `npm ls --all`, Node/npm pin check, `tsc --noEmit`, `eslint`, allowlist `format:check` pass |
| **M2 — Infrastructure & Validation Core** | `env.ts` (strict `OD-006`), `errors.ts` (`ValidationError` normalization), `response.ts` (pure envelopes), `request-context.ts`, `logger.ts`, `validation/common.ts` (pure Zod helpers, zero infra imports) | Clean typecheck & lint |
| **M3 — Verification & Sign-off** | All 6 `tests/unit/` suites (including strengthened `OD-006` tests and negative import-boundary tests) + `npm run check` | 100% test pass + `WP-1A` completion report submitted for PO approval to unlock `WP-1B` |

---

**STOPPING HERE:** This revised plan is submitted for Product Owner review. No code, dependencies, or commits have been created. Please confirm approval to begin **`WP-1A`** implementation.
