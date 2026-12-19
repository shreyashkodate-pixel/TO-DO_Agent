# KARYA — WP-4D FINAL ACCEPTANCE AUDIT (READ-ONLY)

**Work Package:** `WP-4D` — Voice & Gemini Reliability Hardening  
**Date:** 2026-12-19  
**Baseline:** `main` at `9d3798b` (`WP-4C` accepted & closed)  
**Mode:** Strictly Read-Only (Zero code, test, config, `.env*`, or Git modifications)

---

## 1. Acceptance Audit Matrix (10/10 Checks)

| # | Check | Verdict | Evidence |
|---|---|---|---|
| 1 | Gemini voice allowlist accuracy | **PASS** | `SUPPORTED_GEMINI_TTS_VOICES` (`src/agent/models/gemini-tts.ts:14-45`) defines 30 documented Gemini prebuilt voices with case-insensitive lookup, zero invented locale-to-voice mappings, and `ValidationError` (`400`) on unsupported explicit choices. |
| 2 | BCP-47 language handling | **PASS** | `/api/voice/tts` validates `bcp47: z.enum(["en-IN", "hi-IN", "mr-IN"]).optional()` and forwards it to `synthesizeGeminiSpeech()`, which sets `speechConfig.languageCode` when provided. Test asserts `mr-IN` forwarding. |
| 3 | Mock-mode isolation from live Gemini requests | **PASS** | `/api/voice/tts` checks `runtime.env.aiMode === "mock"` **before** reading `geminiApiKey` and returns deterministic silent WAV + `X-Karya-TTS-Mode: mock`. Test proves zero live calls even with a sentinel `GEMINI_API_KEY`. |
| 4 | `AbortSignal` & timeout behaviour | **PASS** | Server `runWithTimeout()` (`15000 ms` default) propagates caller `request.signal` and rejects with sanitized timeout `ModelUnavailableError` (tested with `25 ms` timeout). Client adapter sets `20000 ms` fetch timeout + `stop()` abort. |
| 5 | Retry classification & `Retry-After` handling | **PASS** | Max `1` bounded retry strictly on transient `502`/`503`/`504`/network errors with `Retry-After` capped at `2000 ms`. Zero retry on permanent `400`/`401`/`403`/`429` (tested for `429`=1 call, `401`=1 call, `503`=2 calls). |
| 6 | `400`, `401`, `429`, and `503` error handling | **PASS** | Server maps `429`→`RateLimitedError`, `400`→`ValidationError`, `401`/`403`→sanitized `ModelUnavailableError`, `503`/timeout→sanitized `ModelUnavailableError`. Secret key sentinel verified absent from error messages. |
| 7 | Browser TTS fallback behaviour | **PASS** | Client `GeminiSpeechSynthesisAdapter` (`adapters.ts`) marks `400`/`401`/`429` as `nonFallback` (surfaces via `onError`) and falls back to `BrowserSpeechSynthesisAdapter` only on `503`/offline/network/timeout/unsupported states. |
| 8 | Audio MIME, size & sample-rate validation | **PASS** | `parseSampleRateFromMime()` parses `rate=` (`8000..48000`, fallback `24000`); enforces allowed `audio/*` MIME list, non-empty buffer, and `<= 5 MB` max size; client verifies `Content-Type` starts with `audio/` and `blob.size > 0`. |
| 9 | Test coverage for implemented behaviours | **PASS** | Focused run passed **14/14** (`tests/api/voice-tts.api.test.ts` `6/6` + `tests/unit/frontend/voice-experience.test.tsx` `8/8`). |
| 10 | Complete Git diff & preservation of 77 pre-existing changes | **PASS** | `git status -s -- src/ tests/ package.json` shows **exactly 8 `WP-4D` files** (`7` modified + `1` added). All 77 pre-existing docs/tracking changes remain untouched. |

---

## 2. Exact Focused Test Execution Results

- **`npx vitest run tests/api/voice-tts.api.test.ts tests/unit/frontend/voice-experience.test.tsx`**
  - **Result:** `Test Files 2 passed (2) | Tests 14 passed (14)` (`1.35s`)
  - `tests/api/voice-tts.api.test.ts`: `6/6 passed` (`78 ms`)
  - `tests/unit/frontend/voice-experience.test.tsx`: `8/8 passed` (`276 ms`)
- **Calendar Timezone Confirmation (`TZ=UTC npx vitest run tests/unit/frontend/organization-workspaces.test.tsx`):**
  - **Result:** `Test Files 1 passed (1) | Tests 3 passed (3)` (`231 ms`) — confirms Calendar Day view failure in local evening IST (`22:xx` outside `HOURS = [8..18]`) is genuinely unrelated to `WP-4D`.

---

## 3. Remaining Risks & Minor Notes

1. **Minor client test gap (non-blocking):** `GeminiSpeechSynthesisAdapter` has an explicit test for `429`→`onError`, while `503`→browser fallback and `400`/`401`→`onError` client branches are verified by inspection rather than individual dedicated tests.
2. **Live Gemini TTS evaluation (`WP-4F` / `OD-028`):** Regional pronunciation and prosody on live Gemini audio remain scheduled for `WP-4F`.
3. **Distributed rate limiting (`OD-030`):** Cross-instance rate limiting remains Phase 5.
4. **Pre-existing Calendar test clock sensitivity:** `organization-workspaces.test.tsx:26` fails locally between `19:00–07:59` IST; passes in UTC CI.

---

## 4. Final Recommendation

**`PASS — READY FOR PRODUCT OWNER ACCEPTANCE & DEDICATED WP-4D COMMIT.`**

All 10 acceptance checks pass with zero blocking defects. No files were modified, committed, or pushed during this read-only audit.

**Stop Gate Active.** Waiting for Product Owner acceptance (and separate commit/push authorization before starting `WP-4E`).
