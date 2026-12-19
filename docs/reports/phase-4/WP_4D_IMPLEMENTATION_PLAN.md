# KARYA — WP-4D IMPLEMENTATION PLAN
## Voice & Gemini Reliability Hardening

**Work Package:** `WP-4D` — Voice & Gemini Reliability Hardening  
**Phase:** Phase 4 — System Integration & Release Validation  
**Date:** 2026-12-19  
**Baseline Commit:** `9d3798b` (`main`)  
**Status:** **AWAITING PRODUCT OWNER APPROVAL (Zero implementation started)**

---

## 1. Proposed Changes by Module

### A. Configurable Voices, BCP-47 Wiring & Timeout/Error Hardening (`src/agent/models/gemini-tts.ts`)
- Define explicit supported Gemini prebuilt voice allowlist & language-default map:
  - `en-IN` → documented default voice (configurable, never blindly hardcoded across all locales)
  - `hi-IN` → locale-appropriate default voice
  - `mr-IN` → locale-appropriate default voice
- Accept optional `bcp47`, `voiceName`, `timeoutMs` (default `15000`), and `signal?: AbortSignal`.
- Reject unsupported explicit `voiceName` with `ValidationError` (400) — never silently ignore user choice.
- Implement deterministic **mock TTS generator** (`synthesizeMockSpeech()`) returning a tiny, valid, silent `audio/wav` header+frame buffer when `AI_MODE === "mock"`.
- Parse sample rate from `inlineData.mimeType` (e.g. `rate=24000`, fallback `24000` Hz) and validate non-empty output & upper byte bound (e.g., `<= 5 MB`).
- Wrap `ai.models.generateContent` with `AbortController` timeout + caller `signal` propagation.
- Classify provider errors cleanly without leaking raw upstream messages:
  - Timeout / abort → `ModelUnavailableError` (`503` / timeout message)
  - Quota / `429` → `RateLimitedError` (`429`)
  - Permanent `4xx` (`400`/`401`/`403`) → sanitized error, **no retry**
  - Transient `502`/`503`/network → at most **1 bounded retry** with short backoff (never infinite)

### B. `/api/voice/tts` Route Hardening (`src/app/api/voice/tts/route.ts`)
- Extend Zod schema:
  - `text` (1..1500 chars)
  - `bcp47`: `en-IN` | `hi-IN` | `mr-IN` (optional, default `en-IN`)
  - `voiceName`: optional string (`1..64` chars)
- **Strict mock-mode separation:**
  - When `runtime.env.aiMode === "mock"`, call `synthesizeMockSpeech()` immediately — **never** call live Gemini even if `GEMINI_API_KEY` is present.
  - When `runtime.env.aiMode === "gemini"`, require `runtime.env.geminiApiKey`, pass `bcp47`, `voiceName`, `timeoutMs`, and `request.signal` to `synthesizeGeminiSpeech()`.
- Add `X-Karya-TTS-Mode: mock | gemini` header and preserve `Cache-Control: no-store`.
- Return accurate `Content-Type` (`audio/wav` or validated `audio/*`).

### C. Client Adapter Hardening (`src/lib/frontend/voice/adapters.ts`)
- Pass `voiceName` (when supported/configured) and `bcp47` to `/api/voice/tts`.
- Truncate cleanly at a sentence/word boundary within `1500` chars (avoid cutting Devanagari grapheme clusters mid-codepoint).
- Add bounded client-side fetch timeout (`20000 ms`) combined with caller `stop()` abort so stale requests never leave playback stuck or play after stopping.
- Verify response `Content-Type` starts with `audio/` and `blob.size > 0`.
- Differentiate errors: fall back silently to `BrowserSpeechSynthesisAdapter` only on `503`/network/unsupported unavailable states; surface `400`/`429` cleanly via `callbacks.onError?.(...)`.

### D. Observability Polish (`src/app/api/ready/route.ts`)
- Fix line 17 error message to reflect active `aiMode` (`"Model factory failed to produce an orchestrator model."`).

---

## 2. Testing Strategy (Zero Paid Quota Needed)

1. **New Unit / API Tests (`tests/api/voice-tts.api.test.ts`):**
   - `AI_MODE=mock` returns valid `audio/wav` + `X-Karya-TTS-Mode: mock` **even if a mock `GEMINI_API_KEY` string is configured** (proves zero live calls!).
   - Validates `text` empty/too-long (`400`), invalid `bcp47` (`400`), unsupported `voiceName` (`400`).
   - Verifies `bcp47` and `voiceName` are forwarded cleanly to TTS generator.
   - Verifies timeout handling, `429` quota normalization, sanitized error messages (no secret/stack leaks), and bounded single retry on transient error.
   - Verifies malformed / empty audio output rejected cleanly.
2. **Frontend Adapter Tests (`tests/unit/frontend/voice-experience.test.tsx`):**
   - `GeminiSpeechSynthesisAdapter` forwards `bcp47` + `voiceName`, checks `audio/*` MIME type, aborts stale fetches on `stop()`, handles `429` error without silently swallowing.
   - Boundary-safe truncation for English & Devanagari (Hindi/Marathi).
3. **Regression:** `npm run check` (`tsc`, `eslint`, `prettier`, full `vitest` suite) + `WP-4D` CI verification (no live API calls in CI).

---

## 3. Acceptance Criteria

- `bcp47` and `voiceName` are honored end-to-end (zero hardcoded `"Kore"` override).
- `AI_MODE=mock` never triggers live Gemini TTS requests.
- Timeouts, `429` rate limits, permanent `4xx`, and malformed audio responses are handled deterministically with sanitized errors.
- No secrets appear in browser responses or error messages.
- All new unit/API tests and full `npm run check` pass (noting any local-only evening Calendar test flake separately).
- Zero DB, migration, dependency, or Phase 3 visual changes.

---

## 4. Product Owner Decisions Requested Before Implementation

1. **Approve `WP-4D` Scope:** Approve implementing modules A–D above plus `tests/api/voice-tts.api.test.ts` and `GeminiSpeechSynthesisAdapter` tests?
2. **Voice Selection Mapping:** Should we map `en-IN` / `hi-IN` / `mr-IN` to distinct Gemini prebuilt voices (with `"Kore"` permitted only as an explicit choice/fallback option) and allow only documented Gemini prebuilt voice names?
3. **In-Process Mock Fallback on `429`/`400`:** Confirm `GeminiSpeechSynthesisAdapter` should **surface** `400`/`429` errors via `onError` (rather than silently falling back to browser TTS), while still falling back transparently on `503`/offline?

**Stop Gate Active.** Zero implementation files modified. Waiting for explicit Product Owner approval before starting `WP-4D` implementation.
