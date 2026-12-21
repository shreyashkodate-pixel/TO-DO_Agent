# WP-4F — Live Browser CSP, Isolated Server, Error Logging, Runtime Sharing & E2E Report

**Work Package:** `WP-4F` (Complete Local Verification & `WP4F-02` Remediation)  
**Date:** 2026-12-21  
**Baseline Commit:** `e6715a0` (`fix(wp-4e): complete security, integration, and verification remediation`, CI Run `50833357573` SUCCESS)  
**Git Operations:** None (uncommitted local changes; awaiting PO authorization).

---

## 1. Root-Cause Fixes Implemented

1. **Sanitized Startup-Error Logging (`src/app/api/_lib/route-handler.ts:268-282`):**
   - When `getApiRuntime()` throws before `runtime` exists, logs structured JSON `api.runtime_init_failed` via `createLogger({ level: "warn", service: "to-do-api" })` with **only** `requestId` and `errorName` — zero env values, zero secrets, zero stack traces.
   - Live proof (`next start`, zero `.env*` files, `STORAGE_MODE=invalid_mode`):
     ```json
     {"timestamp":"2026-12-21T15:45:24.406Z","level":"warn","message":"api.runtime_init_failed","service":"to-do-api","requestId":"93b246ba-3ef6-4189-be2c-705ef7728389","context":{"requestId":"93b246ba-3ef6-4189-be2c-705ef7728389","errorName":"EnvValidationError"}}
     ```

2. **Cross-Bundle Shared `ApiRuntime` Singleton (`WP4F-02`, `src/app/api/_lib/runtime.ts`):**
   - Moved `activeRuntime` from a module-level variable to `globalThis[Symbol.for("karya.sharedApiRuntime")]` (matching `getSharedRateLimiter()`).
   - Ensures separate Next.js route bundles in the same Node.js process share one `InMemoryStore` under `STORAGE_MODE=memory` and reuse one `PostgresPool` under `STORAGE_MODE=postgres` without changing PostgreSQL architecture, schema, or queries.

3. **Cross-Bundle `AppError` Normalization (`src/infrastructure/errors.ts`):**
   - Discovered during live multi-bundle verification that `NotFoundError` thrown from a shared `runtime` created in `/api/tasks` failed `err instanceof AppError` inside `/api/tasks/[taskId]`, returning `500` instead of `404`.
   - Added `Symbol.for("karya.AppError")` marker and `isCrossBundleAppError()` fallback in `normalizeError()` so `400`/`401`/`403`/`404`/`409`/`413`/`429` preserve exact HTTP status codes across separate Next.js route bundles.

4. **Cross-Route Regression Tests (`tests/api/runtime-sharing.api.test.ts`):**
   - Verifies `globalThis` runtime identity across `vi.resetModules()` simulated route bundles.
   - Verifies `POST /api/tasks` → `GET /api/tasks/counts` (`inbox: 1, tasks: 1, trash: 0`) → `PATCH /api/tasks/[taskId]` (`200`, `v=2`) → `DELETE /api/tasks/[taskId]` (`200`) → `GET /api/tasks/counts` (`inbox: 0, tasks: 0, trash: 1`).

---

## 2. Live Verification Evidence (Zero `.env*` Files)

### Isolated Production Fail-Closed (`next start`)
- `GET /api/health` → **`200 OK`** (`status: "ok"`)
- `GET /api/ready` → **`200 OK`** (`config: "ok"`, `inMemoryRuntime: "ok"`, `modelFactory: "mock_ready"`)
- `GET /api/tasks` → **`401 UNAUTHORIZED`** (`Authentication is required; synthetic identity is disabled.`)
- `POST /api/tasks` (`Origin: https://evil.example`) → **`403 FORBIDDEN`**

### Isolated Live Multi-Bundle CRUD, IDOR, `413`, `403`, TTS & SSE (`next dev --webpack`)
```text
CREATE_TASK 201 9c990251-42a0-4f13-996b-da1e91a81dce
COUNTS_AFTER_CREATE 200 {"today":0,"upcoming":0,"inbox":1,"tasks":1,"completed":0,"trash":0,"byList":{}}
IDOR_FOREIGN_OWNER 404 {"error":{"code":"NOT_FOUND","message":"Task was not found."}}
PATCH_TASK 200 WP4F Updated v=2
DELETE_TASK 200
COUNTS_AFTER_DELETE 200 {"today":0,"upcoming":0,"inbox":0,"tasks":0,"completed":0,"trash":1,"byList":{}}
```
Plus earlier verified on the same isolated server:
- `POST /api/lists`, `/api/tags`, `/api/sticky-notes` → **`201 Created`**
- `POST /api/tasks` (70 KB) → **`413 Payload Too Large`**
- `POST /api/tasks` (`Origin: https://evil.example`) → **`403 Forbidden`**
- `POST /api/voice/tts` (`en-IN`, `hi-IN`, `mr-IN`) → **`200 OK`**, `audio/wav`, `x-karya-tts-mode=mock`, `4844` bytes
- `POST /api/chat` → **`200 OK`**, `text/event-stream`, `hasDone=true`, `len=1331`

### Enforced CSP & WCAG 2.2 AA Browser QA (Playwright)
- All 6 security headers verified across Chromium, WebKit, and Firefox (no `'unsafe-eval'`, `media-src 'self' blob:`, `microphone=(self)`, HSTS, `DENY`, `nosniff`).
- **0 CSP violations** across all 11 workspace routes on all 3 browser engines.
- `karya-qa.spec.ts`: **`15/15` PASS** (`0` Axe WCAG 2.2 AA violations, `0` horizontal overflow).

---

## 3. Uncommitted Files Ready for PO Authorization (`7` files)

1. `/Users/apple/Documents/Projects/TO-DO_Agent/src/app/api/_lib/route-handler.ts`
2. `/Users/apple/Documents/Projects/TO-DO_Agent/src/app/api/_lib/runtime.ts`
3. `/Users/apple/Documents/Projects/TO-DO_Agent/src/infrastructure/errors.ts`
4. `/Users/apple/Documents/Projects/TO-DO_Agent/package.json` *(`format:check` allowlist only)*
5. `/Users/apple/Documents/Projects/TO-DO_Agent/tests/api/runtime-sharing.api.test.ts` *(new)*
6. `/Users/apple/Documents/Projects/TO-DO_Agent/tests/e2e/wp4f-live-csp-and-e2e.spec.ts` *(new)*
7. `/Users/apple/Documents/Projects/TO-DO_Agent/docs/reports/phase-4/WP_4F_FINAL_VERIFICATION_REPORT.md` *(this report)*

---

## 4. Remaining Non-Code Items & Verdict

- Live Google Gemini chat & TTS evals (`OD-028`) + human prosody review: **NOT EXECUTED** (requires live API budget & human listener).
- Physical Edge, Safari, iOS, and Android QA: **NOT EXECUTED** (requires physical hardware).
- Phase 5 (`OD-030` / `OD-031`): real authentication, distributed rate limiting, isolated Staging/Production databases.

**Verdict:** **`PASS — READY FOR PO-AUTHORIZED COMMIT & PUSH`**
