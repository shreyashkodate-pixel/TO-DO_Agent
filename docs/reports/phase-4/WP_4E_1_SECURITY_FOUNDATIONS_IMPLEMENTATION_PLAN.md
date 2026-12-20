# WP-4E.1 — Security Foundations: Implementation Plan

**Work Package:** `WP-4E.1` (Stage 2 Planning — READ-ONLY)  
**Date:** 2026-12-20  
**Role:** Engineering Lead — Karya  
**Git Baseline:** `main` at `2b0b7f8` (`feat(wp-4d): harden voice and Gemini TTS reliability`)  
**Next.js Version:** `16.5.1` (App Router; `proxy.ts` convention replaces legacy `middleware.ts`)  
**Mode:** Planning only — zero application files, schemas, migrations, env files, or dependencies modified; zero `.env*` files read or inspected.  
**Status:** **`APPROVED WITH CORRECTIONS (FINALIZED FOR IMPLEMENTATION)`**

---

## 1. Executive Summary

`WP-4E.1` addresses the three foundational HTTP/API security findings from the Stage 1 Read-Only Audit (`WP_4E_INTEGRATION_SECURITY_AUDIT_REPORT.md`):

- **`F-4E-01` (High):** Missing backend rate limiting (most acute on Gemini-backed `POST /api/chat` and `POST /api/voice/tts`).
- **`F-4E-06` (Medium):** Unbounded request-body buffering (`await request.text()`) before checking `MAX_HTTP_JSON_BODY_BYTES` (64 KB).
- **`F-4E-05` (Medium):** Missing HTTP security headers (`next.config.ts`) and missing `Origin` / `Sec-Fetch-Site` validation on state-changing API routes.

The recommended design adds **zero new npm dependencies** and **zero external services (no Redis)**, fits strictly inside existing ESLint `boundaries/dependencies` rules (`src/infrastructure/` + `src/app/api/_lib/`), preserves all WP-4B/WP-4C/WP-4D architecture and API contracts, keeps static routes static where appropriate, and does **not** introduce Phase 5 authentication/session infrastructure.

---

## 2. Current Architecture Findings (Verified Read-Only)

All findings from Stage 1 were re-verified directly against current source code:

| File | Verified Current State |
| --- | --- |
| [route-handler.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/app/api/_lib/route-handler.ts) | • Lines `61–84`: `parseJsonRequestBody` calls `await request.text()` completely into memory before checking `Buffer.byteLength(rawText, "utf8") > maxBytes` (`MAX_HTTP_JSON_BODY_BYTES = 64 * 1024` in `src/validation/api.ts:15`).<br>• Lines `105–114`: `toHttpErrorResponse` sets only `REQUEST_ID_HEADER`; it does **not** forward `Retry-After` or `X-RateLimit-*` headers.<br>• Lines `118–160`: `withAuthenticatedApi` resolves `requestId`, `timezone`, and `identity`, with **no** rate limiting and **no** `Origin` validation.<br>• Lines `165–179`: `withPublicApi` wraps `/api/health` and `/api/ready` with **no** rate limiting. |
| [next.config.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/next.config.ts) | • Lines `1–7`: Only sets `poweredByHeader: false`. Defines **no** `headers()`. |
| [errors.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/infrastructure/errors.ts) | • Lines `19–30, 241–248`: Already defines `ERROR_CODES.RATE_LIMITED` (`429`) and `RateLimitedError`. Does **not** define a `413 Payload Too Large` error code (`VALIDATION_ERROR` maps to `400`). |
| [runtime.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/app/api/_lib/runtime.ts) | • Lines `13–19, 37–79`: `ApiRuntime` holds `env`, `logger`, `services`, `orchestratorRuntime`, `identityResolver` — ideal DI home for a `RateLimiter` instance so tests stay isolated and deterministic. |
| [chat/route.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/app/api/chat/route.ts) & [voice/tts/route.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/app/api/voice/tts/route.ts) | • Both route through `withAuthenticatedApi` and `parseJsonRequestBody(request)`. `voice/tts` already isolates `AI_MODE=mock` and returns `Cache-Control: no-store`. |
| `parseJsonRequestBody` call sites | • Used by **17** mutating API routes (including 6 with `{ allowEmptyBody: true }`: `complete`, `reopen`, `restore`, `purge`, `conversations`, `confirmations/[id]/confirm`, `confirmations/[id]/cancel`). Fixing it centrally covers all 17 routes at once. |
| `src/lib/frontend/` | • `src/lib/frontend/types.ts:152` already recognizes `"RATE_LIMITED"`; `src/lib/frontend/voice/adapters.ts:390` already surfaces HTTP `429` via `onError` without silent fallback. |
| [eslint.config.mjs](file:///Users/apple/Documents/Projects/TO-DO_Agent/eslint.config.mjs) | • Lines `170–215`: `src/infrastructure/**` may import `infrastructure`, `domain`, `validation`, `lib` (no `next/*`, no DB packages). `src/app/api/**` may import `infrastructure`, `services`, `validation`, `domain`, `lib`. |
| `src/infrastructure/env.ts` | • No `ALLOWED_ORIGINS` / rate-limit env vars currently exist. |
| `node_modules/next/dist/docs/` | • Next.js `16.5.1` uses `proxy.ts` (replacing `middleware.ts`). Nonce-based CSP requires **dynamic rendering** on every page (`content-security-policy.md`), whereas static `headers()` in `next.config.ts` preserves static rendering. |

---

## 3. Finding-by-Finding Analysis

| Finding | Root Cause | Impact / Risk | WP-4E.1 Scope |
| --- | --- | --- | --- |
| **`F-4E-01`** (High) | No rate-limiting primitive or enforcement layer exists anywhere in `src/`. | Unbounded calls to `/api/chat` and `/api/voice/tts` can exhaust Gemini API quota/budget; CRUD/probe endpoints lack abuse protection. | Add in-process bounded sliding/fixed-window `RateLimiter` in `src/infrastructure/rate-limiter.ts`, wired into `ApiRuntime`, `withAuthenticatedApi`, and `withPublicApi`. |
| **`F-4E-06`** (Medium) | `parseJsonRequestBody` calls `await request.text()` before verifying byte length. | Oversized `Content-Length` or chunked streaming bodies are buffered completely in heap memory before rejection. | Check `Content-Length` fast-path + stream-read `request.body.getReader()` with strict byte cap and `reader.cancel()`. |
| **`F-4E-05`** (Medium) | `next.config.ts` omits security headers; `withAuthenticatedApi` omits `Origin` / `Sec-Fetch-Site` checks. | Missing clickjacking/MIME-sniffing/referrer/permission/CSP defense-in-depth; no cross-origin request rejection on mutating APIs. | Add security headers in `next.config.ts` + `checkRequestOrigin()` in `src/infrastructure/origin-guard.ts` invoked on mutating methods in `withAuthenticatedApi`. |

---

## 4. Proposed Technical Solutions

### 4.1 Rate Limiting (`F-4E-01`)

#### Architecture & Storage Strategy
- Create a framework-independent, zero-dependency **`src/infrastructure/rate-limiter.ts`** implementing a **bounded in-memory fixed-window / sliding-window counter** (`Map<string, WindowBucket>`) with:
  - Injectable `clock: () => number` for deterministic unit tests.
  - Configurable `maxKeys` cap (e.g., `10_000`) with expired-key sweep + oldest-key eviction to prevent memory growth from spoofed keys.
  - Periodic/lazy cleanup on check (zero unref'd background timers that would hang Vitest).
  - Clean `RateLimiter` interface so Phase 5 can swap in a distributed store (e.g., Upstash/Redis) without changing route handlers.
- **Why NOT Redis in WP-4E.1?** Adding Redis requires new infrastructure, credentials, connection pooling, CI service changes, and operational overhead — excessive for Phase 4 pre-production single-instance/dev/staging validation. Distributed rate limiting is explicitly tracked for **Phase 5 (`OD-030`)**.
- **Multi-instance limitation (explicit):** In-memory rate limiting is per-process. On multi-instance serverless/horizontal deployments, effective limits scale by instance count. Document this clearly as a known Phase 4 limit resolved in Phase 5.

#### Endpoint Tiers & Default Limits (Recommended Baseline)

| Tier | Routes | Window | Max Requests | Primary Key |
| --- | --- | --- | --- | --- |
| **`chat`** | `POST /api/chat` | `60s` | `15` req/min | `owner:<ownerId>` |
| **`tts`** | `POST /api/voice/tts` | `60s` | `20` req/min | `owner:<ownerId>` |
| **`mutation`** | `POST`/`PATCH`/`DELETE` on `/api/tasks/**`, `/api/lists/**`, `/api/tags/**`, `/api/sticky-notes/**`, `/api/conversations/**`, `/api/confirmations/**` | `60s` | `60` req/min | `owner:<ownerId>` |
| **`read`** | `GET` on all authenticated routes | `60s` | `120` req/min | `owner:<ownerId>` |
| **`public`** | `GET /api/health`, `GET /api/ready` | `60s` | `60` req/min | `ip:<clientIp>` (fallback `"unknown"`) |

#### Request Identification & Abuse Prevention
- **Authenticated routes:** Rate-limit **after** `identityResolver.resolve(...)` succeeds, keyed by `owner:<trustedOwnerId>` (unauthenticated floods can also be guarded by a separate pre-auth IP bucket if desired, e.g., `120/min/ip`, preventing auth-spam).
- **Client IP extraction (best effort):** Use the **first valid IP** from `x-forwarded-for` only when running behind a trusted proxy, else `x-real-ip`, else `"local"`. Never trust arbitrary spoofed headers as the primary key on authenticated routes.

#### Development, Automated-Test, Mock & Live AI Behaviour
- **Mock vs Live AI:** Rate limiting applies uniformly in both `AI_MODE=mock` and `AI_MODE=gemini` so offline tests and CI exercise the real enforcement path.
- **Test Isolation & Shared Lifetime:** Production/runtime code uses **one shared, bounded in-memory `RateLimiter` per server process** (`getSharedRateLimiter()`). Calling `createApiRuntime()` without an explicit `rateLimiter` attaches that shared instance so counters persist across requests and are **never reset** on runtime recreation. Automated tests can inject isolated `createRateLimiter({ clock, limits })` instances via `createApiRuntime({ rateLimiter })` for deterministic clock control and zero cross-test interference.
- **Development DX:** Generous defaults (`60` mutations/min, `120` reads/min, `15` chat/min, `20` TTS/min, `60` public/min) avoid disrupting normal manual testing. Rate limiting is **always enabled** (no env disable flag).

#### Response Format & HTTP Status
- HTTP status: **`429 Too Many Requests`** using existing `RateLimitedError` (`error.code = "RATE_LIMITED"`).
- Existing JSON envelope preserved:
  ```json
  {
    "error": {
      "code": "RATE_LIMITED",
      "message": "Rate limit exceeded. Please try again later.",
      "details": { "retryAfterSeconds": 42, "bucket": "chat" }
    }
  }
  ```
- Response headers added on **all** rate-limited responses (and `429` responses):
  - `Retry-After: <integer seconds>` (on `429`)
  - `X-RateLimit-Limit: <max>`
  - `X-RateLimit-Remaining: <remaining>`
  - `X-RateLimit-Reset: <epoch seconds>`
  - `X-Request-Id: <requestId>` (existing)
- Update `toHttpErrorResponse` in `src/app/api/_lib/route-handler.ts` to accept optional headers (or read `Retry-After` from `RateLimitedError` details) so `429` always carries standard headers.

---

### 4.2 Request-Body Protection (`F-4E-06`)

Update `parseJsonRequestBody` in `src/app/api/_lib/route-handler.ts`:

1. **Fast-path `Content-Length` check:** If `Content-Length` header is present and parses to a non-negative integer `> maxBytes` (default `64 * 1024 = 65_536` bytes), **immediately cancel/ignore body and reject** without reading a single byte.
2. **Bounded stream reading (`request.body.getReader()`):**
   - Read chunks into a `Uint8Array[]` accumulator while tracking `totalBytes`.
   - If `totalBytes > maxBytes` on any chunk, **immediately call `await reader.cancel()`** (releasing the socket/stream) and reject.
   - Always release the reader lock in a `finally` block.
   - Decode the exact concatenated buffer using `new TextDecoder("utf-8", { fatal: true })` so invalid UTF-8 sequences are cleanly rejected instead of silently replaced.
3. **Null-body & empty-body handling:**
   - If `request.body === null`: return `{}` when `allowEmptyBody` is `true`, else throw `ValidationError("Request body must contain valid non-empty JSON.")`.
   - If decoded text is whitespace-only: same `allowEmptyBody` behavior.
4. **Malformed / incomplete JSON handling:**
   - Catch `SyntaxError` from `JSON.parse` → throw `ValidationError("Malformed JSON request body.")`.
   - Catch stream abort/read errors (client disconnect mid-upload) → throw `ValidationError("Request body could not be read.")` without exposing internal stack details.
   - Handle `TypeError` on invalid UTF-8 from `TextDecoder({ fatal: true })` → throw `ValidationError("Request body must be valid UTF-8 JSON.")`.
5. **Maximum Request Size:** Keep **`64 KB` (`65_536` bytes)** as the default `MAX_HTTP_JSON_BODY_BYTES`. Per-route overrides remain supported via `options.maxBytes` (e.g., `/api/voice/tts` only needs ~4–8 KB if tightened later).
6. **HTTP Status Code (Approved):**
   - Add `PAYLOAD_TOO_LARGE: "PAYLOAD_TOO_LARGE"` (**`413`**) and `PayloadTooLargeError` to `src/infrastructure/errors.ts`. Oversized bodies return HTTP **`413`** with `error.code = "PAYLOAD_TOO_LARGE"`.

---

### 4.3 HTTP Security Headers & Origin Protection (`F-4E-05`)

#### HTTP Security Headers (`next.config.ts`)
Apply baseline security headers via `async headers()` in `next.config.ts` (preserves Next.js 16 static route generation across all 20 static routes without forcing dynamic rendering):

| Header | Recommended Value | Rationale / Compatibility |
| --- | --- | --- |
| `X-Content-Type-Options` | `nosniff` | Prevents MIME-type confusion attacks. |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | Limits referrer leakage to external origins. |
| `X-Frame-Options` | `DENY` | Legacy clickjacking protection (paired with CSP `frame-ancestors 'none'`). |
| `Permissions-Policy` | `camera=(), geolocation=(), payment=(), usb=(), microphone=(self)` | Explicitly allows `microphone=(self)` so Web Speech API voice input continues working; denies unused sensors. |
| `Content-Security-Policy` | Static, **enforced** policy (see below) | XSS, object, base-uri, form-action, and frame-ancestors defense-in-depth. |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` (**production only**, gated on `NODE_ENV === "production"`) | Avoids pinning HTTP `localhost` to HTTPS during local development. |

**CSP Strategy (Approved — Static, Enforced in `next.config.ts`):**
- `next/font/google` self-hosts fonts at build time, so `font-src 'self'` works.
- `Three.js` / `ambient-horizon-canvas` uses WebGL (no `unsafe-eval` needed in prod); audio playback uses `blob:` URLs from `URL.createObjectURL`, so **`media-src 'self' blob:`** is **mandatory** for Gemini TTS playback.
- Images may use `blob:` / `data:` (`img-src 'self' blob: data:`).
- **Approved enforced `Content-Security-Policy` (preserves all 20 static routes; no `proxy.ts` / no dynamic nonces):**
  `default-src 'self'; script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none';`
- Do **not** switch to Report-Only or nonce-based dynamic CSP without explicit Product Owner approval.

#### Origin Validation (`src/infrastructure/origin-guard.ts`)
Invoked in `withAuthenticatedApi` for state-changing HTTP methods (`POST`, `PUT`, `PATCH`, `DELETE`):
- **Rule 1 (`Sec-Fetch-Site`):** If present and equal to `"cross-site"`, reject with `403 ForbiddenError`.
- **Rule 2 (`Origin` header):**
  - If **present**: parse safely with `new URL(origin)` (reject `"null"` or malformed URLs with `403`). Allow **only** if it matches **same-origin** as the request (`x-forwarded-proto` / URL protocol + `x-forwarded-host` / `host` header). No `ALLOWED_ORIGINS` env var is introduced in WP-4E.1.
  - If **absent**: **allow** for now! Existing CLI scripts, `curl`, Vitest route tests, and server-to-server calls omit `Origin` and rely on non-cookie header auth (`x-dev-synthetic-owner-id` in dev / test resolver). Rejecting absent `Origin` would break automated tests and API clients. (Note: once Phase 5 introduces cookie-based sessions, `Origin` absence on cookie-authenticated mutations should be tightened alongside CSRF tokens.)
- **Rule 3 (Safe methods `GET`/`HEAD`/`OPTIONS`):** Skip origin rejection (no state mutation).
- **Compatibility:** Does **not** introduce any Phase 5 auth/cookie/CSRF-token requirements.

---

## 5. Files and Components Affected

### New Files (3 source + 2–3 test files)
- `src/infrastructure/rate-limiter.ts` — Bounded in-memory rate limiter interface + implementation + tier policy definitions.
- `src/infrastructure/origin-guard.ts` — `isStateChangingMethod`, `validateRequestOrigin` (`Origin` + `Sec-Fetch-Site` validation).
- `tests/unit/infrastructure/rate-limiter.test.ts` — Unit tests for windows, expiry, eviction, `maxKeys`, headers, and clock injection.
- `tests/unit/infrastructure/origin-guard.test.ts` — Unit tests for same-origin, cross-origin, `"null"`, malformed, `Sec-Fetch-Site`, absent `Origin`, and `ALLOWED_ORIGINS`.
- `tests/api/security-foundations.api.test.ts` — API integration tests for `429` + headers across route tiers, oversized/chunked/malformed/invalid-UTF8 body protection, and `403` origin enforcement.

### Modified Files (Minimal, Surgical)
- `src/infrastructure/errors.ts` — Add `PAYLOAD_TOO_LARGE: "PAYLOAD_TOO_LARGE"` (`413`) and `PayloadTooLargeError`.
- `src/app/api/_lib/runtime.ts` — Add optional `rateLimiter` on `ApiRuntime` / `CreateApiRuntimeOptions`, defaulting to the shared per-process `getSharedRateLimiter()`.
- `src/app/api/_lib/route-handler.ts` —
  - Replace `await request.text()` with bounded streaming reader in `parseJsonRequestBody` (throwing `PayloadTooLargeError` `413` on overflow).
  - Add optional `headers` support to `toHttpErrorResponse` (emitting `Retry-After` & `X-RateLimit-*`).
  - Wire `validateRequestOrigin` and `rateLimiter` into `withAuthenticatedApi` and `withPublicApi`.
- `next.config.ts` — Add `async headers()` with static enforced CSP and security headers (including `microphone=(self)` and `media-src 'self' blob:`).
- `package.json` — Explicitly append all newly created `.ts` files to the `format:check` allowlist (per repo governance rule #7).

*(Zero changes to `drizzle/`, `src/domain/`, `src/repositories/`, `src/services/`, `src/agent/`, or frontend UI components.)*

---

## 6. Implementation Sequence

1. Add `src/infrastructure/rate-limiter.ts` + `tests/unit/infrastructure/rate-limiter.test.ts`.
2. Add `src/infrastructure/origin-guard.ts` + `tests/unit/infrastructure/origin-guard.test.ts`.
3. *(If approved)* Add `PayloadTooLargeError` (`413`) in `src/infrastructure/errors.ts`.
4. Update `src/app/api/_lib/runtime.ts` to expose `rateLimiter` on `ApiRuntime`.
5. Update `src/app/api/_lib/route-handler.ts`:
   - Streaming bounded `parseJsonRequestBody`.
   - `toHttpErrorResponse` header forwarding (`Retry-After`, `X-RateLimit-*`).
   - `validateRequestOrigin` on mutating methods in `withAuthenticatedApi`.
   - Tiered rate-limit enforcement in `withAuthenticatedApi` and `withPublicApi`.
6. Update `next.config.ts` with security headers (and verify `next build --webpack` keeps static routes intact).
7. Add `tests/api/security-foundations.api.test.ts` covering all 3 findings + regressions.
8. Append new files to `package.json` `format:check` allowlist.
9. Run full verification (`npm run check`, `npx next build --webpack`, smoke header verification).

---

## 7. Test and Verification Plan

- **Unit Tests:**
  - `rate-limiter.test.ts`: fixed/sliding window allow vs block, reset boundary, `Retry-After` math, `maxKeys` eviction, expired-entry cleanup, distinct owner keys, zero leaked timers.
  - `origin-guard.test.ts`: same-origin HTTP/HTTPS, `x-forwarded-host`/`x-forwarded-proto`, allowed external origin, mismatched origin → `403`, `Origin: null` → `403`, malformed origin → `403`, `Sec-Fetch-Site: cross-site` → `403`, absent `Origin` allowed, `GET`/`HEAD` skipped.
- **API Integration Tests (`security-foundations.api.test.ts`):**
  - Rate-limit boundary & abuse: `chat` (15/min → 16th returns `429` + `Retry-After` + `X-RateLimit-*`), `tts` (20/min → 21st returns `429`), `mutation` (60/min), `read` (120/min), `public` (`/api/health` & `/api/ready`).
  - Owner isolation: Owner A hitting `429` does **not** throttle Owner B.
  - Oversized request tests:
    - Spoofed small `Content-Length` with large chunked stream → canceled & rejected mid-stream without full buffering.
    - Large `Content-Length` > 64 KB → immediately rejected before reading body.
    - Exact boundary: `65_536` bytes succeeds, `65_537` bytes rejected.
    - Multi-byte UTF-8 boundary (Hindi/Marathi Devanagari text where byte length > char length).
    - Invalid UTF-8 bytes → clean `400`.
    - Malformed JSON & incomplete/aborted stream → clean `400`.
    - `allowEmptyBody: true` with `null` body / whitespace → `{}`.
  - Origin validation tests across representative mutating routes (`POST /api/tasks`, `POST /api/chat`, `POST /api/voice/tts`, `DELETE /api/lists/[listId]`).
- **Regression Tests:** All existing `tests/api/**`, `tests/unit/**`, `tests/agent/**`, `tests/integration/**` suites must stay green (`npm run check`).
- **CI & Build Verification:**
  - `npm run check` (`tsc --noEmit`, `eslint .`, `prettier --check`, `vitest run`).
  - `npx next build --webpack` succeeds with no CSP/header config errors.
  - Note: Confirm `WP-4E.1` header/rate-limit behavior on both `AI_MODE=mock` and existing tests.

---

## 8. Security and Compatibility Risks

| Risk | Likelihood | Mitigation |
| --- | --- | --- |
| **In-memory rate limiter bypassed across multiple serverless instances** | Medium (when deployed horizontally) | Explicit limitation documented; interface ready for Phase 5 distributed store (Redis/Upstash). |
| **CSP blocks Next.js inline scripts, WebGL canvas, or Gemini TTS `blob:` audio** | Medium | Explicitly include `media-src 'self' blob:`, `img-src 'self' blob: data:`, `font-src 'self'`, and verify enforced CSP via `next build` and runtime checks. Report any violation to the PO without weakening the policy silently. |
| **Origin validation breaks reverse-proxy deployments (Vercel/Nginx) where `Host` differs from `Origin`** | Low–Medium | Check `x-forwarded-host` + `x-forwarded-proto` carefully (first value, normalized). Same-origin only for WP-4E.1. |
| **Existing API tests fail due to shared singleton rate limiter** | Low | Tests that recreate `createApiRuntime()` without hitting >60 mutations/min or >15 chat/min stay under limits; tests that specifically exercise rate limiting inject isolated `createRateLimiter()` instances. Counters persist across `createApiRuntime()` calls in production. |
| **Changing oversized body HTTP status from `400` to `413` breaks any caller expecting `400`** | Low | Grep confirms no frontend code depends specifically on `400` for body size; confirm via PO decision below. |
| **Voice dictation blocked by overly strict `Permissions-Policy`** | Low | Explicitly set `microphone=(self)`. |

---

## 9. Dependencies and Infrastructure Requirements

- **New npm dependencies:** **None** (zero).
- **External services (Redis / Upstash / etc.):** **None** (zero).
- **Database migrations / schema changes:** **None** (zero).
- **Required environment variables:** **None** (zero).

---

## 10. Acceptance Criteria

1. `parseJsonRequestBody` rejects oversized bodies via both `Content-Length` fast-path and streaming byte counter (`reader.cancel()`), handles invalid UTF-8 / malformed / null / empty bodies cleanly, and passes exact-boundary tests (`65_536` vs `65_537` bytes, multi-byte Devanagari).
2. Tiered rate limiting enforces limits on `chat`, `tts`, `mutation`, `read`, and `public` routes, returns `429` with `ERROR_CODES.RATE_LIMITED`, `Retry-After`, and `X-RateLimit-*` headers, isolates owners, and bounds internal map memory (`maxKeys` + expiry cleanup).
3. `next.config.ts` emits `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy` (`microphone=(self)`), static **enforced** `Content-Security-Policy` (with `media-src 'self' blob:`), and production-only `Strict-Transport-Security`.
4. `validateRequestOrigin` rejects cross-site / mismatched / `"null"` / malformed `Origin` headers on mutating API routes with `403`, allows same-origin and absent `Origin` (preserving CLI/test compatibility), and skips safe methods.
5. Zero new dependencies, zero ESLint boundary violations, `package.json` `format:check` updated, `npm run check` passes, and `npx next build --webpack` succeeds.
6. All WP-4B, WP-4C, and WP-4D behaviors remain unchanged.

---

## 11. Approved Product Owner Decisions (Final)

| Decision | Approved Configuration |
| --- | --- |
| **Chat rate limit** | `15` requests/minute (`owner:<id>`) |
| **TTS rate limit** | `20` requests/minute (`owner:<id>`) |
| **Mutations** | `60` requests/minute (`owner:<id>`) |
| **Reads** | `120` requests/minute (`owner:<id>`) |
| **Public endpoints** | `60` requests/minute (`ip:<clientIp>`) |
| **Oversized request** | HTTP **`413 PAYLOAD_TOO_LARGE`** |
| **CSP** | **Static and enforced** via `next.config.ts` |
| **Origin protection** | **Same-origin only** (no `ALLOWED_ORIGINS` env var) |
| **Rate limiter** | **Always enabled** (no env disable flag) |
| **Storage** | **Shared bounded in-memory per server process** (`getSharedRateLimiter()`), with DI override for tests |
| **Dependencies** | **No new dependencies** |
| **External infrastructure** | **No Redis or Upstash** |

---

## 12. Explicit Out-of-Scope Items

- **Phase 5 (`OD-030`):** Real authentication, session cookies, CSRF tokens, distributed rate limiting (Redis/Upstash), nonce-based dynamic CSP.
- **Other WP-4E sub-stages (not in WP-4E.1):**
  - `WP-4E.2`: Database test drift & WP-4C RLS/race tests (`F-4E-02`, `F-4E-03`, `F-4E-16`–`F-4E-20`).
  - `WP-4E.3`: Frontend/Backend integration & count/pagination/voice UI fixes (`F-4E-07`–`F-4E-10`, `F-4E-21`–`F-4E-23`).
  - `WP-4E.4`: Agent/AI hardening (`F-4E-11`–`F-4E-15`, `F-4E-24`).
  - `WP-4E.5`: Unmocked Playwright E2E, 25-route auth/IDOR sweep, CI wiring (`F-4E-04`, `F-4E-25`).
- Live Gemini / physical device QA (`WP-4F`).

---

*End of WP-4E.1 Implementation Plan — Approved by Product Owner on 2026-12-20.*
