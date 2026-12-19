# KARYA — WP-4D VOICE & GEMINI RELIABILITY READINESS AUDIT

**Work Package:** `WP-4D` — Voice & Gemini Reliability Hardening (Read-Only Audit)  
**Phase:** Phase 4 — System Integration & Release Validation  
**Date:** 2026-12-19  
**Baseline Commit:** `9d3798b` (`WP-4C` formally accepted and closed)  
**Mode:** Strictly Read-Only (Zero code, dependency, schema, `.env*`, or Git modifications)

---

## 1. Audited Files & Pipeline

- `src/agent/models/gemini-provider.ts`
- `src/agent/models/gemini-tts.ts`
- `src/app/api/voice/tts/route.ts`
- `src/app/api/ready/route.ts`
- `src/lib/frontend/voice/types.ts`
- `src/lib/frontend/voice/adapters.ts`
- `src/lib/frontend/voice/preferences.tsx`
- `tests/unit/frontend/voice-experience.test.tsx`

---

## 2. Findings Matrix (9 Audit Areas)

| ID | Severity | Audit Area | Confirmed Finding & Evidence |
|---|---|---|---|
| `F-4D-01` (`ISS-4A-04`) | **High** | BCP-47 & Voice Preferences | **`/api/voice/tts` drops `bcp47` & client drops `voiceName`; server hardcodes `"Kore"`.** `src/app/api/voice/tts/route.ts:9,26-30` validates `bcp47` (`en-IN`/`hi-IN`/`mr-IN`) but never passes it to `synthesizeGeminiSpeech()`. `GeminiSpeechSynthesisAdapter` (`adapters.ts:335-338`) omits `voiceName` from the request body. `gemini-tts.ts:39` hardcodes `prebuiltVoiceConfig: { voiceName: "Kore" }`. |
| `F-4D-02` (`ISS-4A-05`) | **High** | Mock-Mode Behaviour | **`/api/voice/tts` ignores `AI_MODE=mock`.** `src/app/api/voice/tts/route.ts:14-17` checks only `runtime.env.geminiApiKey`, so live paid Gemini TTS calls can execute even when `AI_MODE=mock`. No deterministic mock audio response exists on `/api/voice/tts`. |
| `F-4D-03` | **High** | Timeouts, Retries & Error Handling | **No timeout, `AbortSignal`, or retry/error classification on Gemini TTS.** `src/agent/models/gemini-tts.ts:29-44` invokes `ai.models.generateContent(...)` with no timeout/`AbortSignal`, no distinction between transient (`429`, `503`, timeout) vs. permanent (`400`, `401`, `403`) failures, and no provider error sanitization. |
| `F-4D-04` | **High** | Rate Limiting & Quota Handling | **No per-owner / per-IP request guard or quota mapping on `/api/voice/tts`.** Authenticated callers can trigger unbounded live Gemini TTS requests; upstream `429` quota errors are not explicitly normalized to `RATE_LIMITED` (`429`). *(Full distributed rate limiting remains Phase 5 `OD-030`, but a bounded in-process guard or clear `429` normalization is recommended here.)* |
| `F-4D-05` | **Medium** | Audio Format Compatibility & Validation | **Unvalidated MIME type, hardcoded `24000 Hz` sample rate, and missing client content-type check.** `gemini-tts.ts:53-57` does not parse `rate=` from `inlineData.mimeType` or enforce max/min audio byte bounds. `GeminiSpeechSynthesisAdapter` (`adapters.ts:341-346`) does not check that response `Content-Type` starts with `audio/` or that `blob.size > 0`. |
| `F-4D-06` | **Medium** | Playback Fallback & Error Visibility | **Silent fallback swallows `400`/`401`/`429` errors.** `adapters.ts:384-389` catches all fetch/playback failures and falls back silently to `BrowserSpeechSynthesisAdapter` without surfacing `4xx` / rate-limit errors. |
| `F-4D-07` | **Medium** | Test Coverage Gap | **Zero automated tests for `gemini-tts.ts`, `/api/voice/tts`, or `GeminiSpeechSynthesisAdapter`.** `tests/unit/frontend/voice-experience.test.tsx` covers `MockVoiceAdapter` and `BrowserSpeech*` only. |
| `F-4D-08` | **Low** | Observability (`/api/ready`) | **Misleading error text in Gemini mode.** `src/app/api/ready/route.ts:17` throws `"Mock model factory failed to produce an orchestrator model."` even when `aiMode === "gemini"`. |
| `F-4D-09` | **Low** | Client Truncation & Privacy | **Mid-word/mid-grapheme truncation & no client fetch timeout.** `adapters.ts:336` silently runs `options.text.slice(0, 1500)` (can split Devanagari clusters) and `fetch()` has no client-side timeout timer to release UI loading state cleanly. |

---

## 3. Security & Privacy Review

- **Verified Good:**
  - `GEMINI_API_KEY` stays strictly server-side; never exposed in client bundles or browser responses.
  - `/api/voice/tts` runs behind `withAuthenticatedApi` (server-side identity, correlation ID, Zod body validation).
  - Audio responses set `Cache-Control: no-store`.
  - No raw user audio bytes are persisted on server or database.
- **Risks to Remediate in `WP-4D`:**
  - Prevent live quota leakage in mock/test mode (`F-4D-02`).
  - Sanitize provider errors so upstream messages/stack details never leak to clients (`F-4D-03`).
  - Enforce `Content-Type: audio/*` validation and bounded response size (`F-4D-05`).
  - Normalize upstream `429` quota failures cleanly (`F-4D-04`).

---

## 4. Dependencies & Constraints

- Zero new npm dependencies required (use native `AbortController`, `setTimeout`, Zod, and existing `@google/genai`).
- Preserve provider-agnostic `SpeechSynthesisAdapter` / `ModelFactory` architecture.
- Preserve existing `OD-010` models (`gemini-3.5-flash-lite` chat, `gemini-3.1-flash-tts-preview` TTS) and all Phase 1–3 API contracts.
- Do not modify database schemas, migrations, or `.env*` files.
- Full distributed rate limiting & real auth remain Phase 5 (`OD-030`).
