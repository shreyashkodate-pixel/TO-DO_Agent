# WP-4E.4 — Integration Remediation: Final Implementation Report

**Work Package:** `WP-4E.4`  
**Date:** 2026-12-21  
**Baseline Commit:** `28f4dd1`  
**Scope:** Prompt-injection delimiter hardening (`F-4E-11`), Gemini per-request timeout enforcement (`F-4E-13`), voice playback unmount cleanup and preference allowlist validation (`F-4E-23`).  
**Git Operations:** None.

## Findings & Root Causes
- **`F-4E-11`:** `toModelMessages()` in `SpecialistRunner` did not neutralize literal `[/UNTRUSTED_USER_REQUEST]` delimiters inside `goal` and forwarded prior `history` user messages raw without delimiters.
- **`F-4E-13`:** `createGeminiProviderAdapter()` ignored `ModelSelectionConfig.requestTimeoutMs` and relied solely on outer orchestrator aborts.
- **`F-4E-23`:** `VoicePlaybackControls` did not stop active audio on unmount, and `getVoicePrefsSnapshot()` accepted unvalidated `inputLanguage` / `outputLanguageMode` strings from `localStorage`.

## Files Changed
- `src/agent/agents/specialist-runner.ts` — added `sanitizeUntrustedDelimiters()` and `wrapUntrustedUserRequest()`; applied symmetrically to both prior `history` user messages and current `goal`.
- `src/agent/models/gemini-provider.ts` — added `createTimeoutFetch(timeoutMs)` honoring `config.requestTimeoutMs` with proper parent `AbortSignal` chaining and timer/listener cleanup.
- `src/components/voice/voice-playback-controls.tsx` — added unmount cleanup calling `synthesisAdapter.stop()`.
- `src/lib/frontend/voice/preferences.tsx` — validated `inputLanguage` and `outputLanguageMode` against strict `Set` allowlists when hydrating from `localStorage`.

## Tests Executed & Results
| Check | Result | Details |
| --- | --- | --- |
| `npm run check` | **PASS** | `tsc --noEmit` (0 errors), `eslint .` (0 errors, 0 warnings), `prettier --check` clean, `vitest run` (`62/62` files, `256/256` tests) |
| `npx next build --webpack` | **PASS** | `24/24` static pages |

## Outstanding Risks & Deferred Items
- `F-4E-12` (Zod output validation on `ToolExecutionEngine.execute`), `F-4E-14` (non-streaming `SpecialistRunner` tool-error tracing), and `F-4E-15` (degraded persistence/trace flag propagation) remain documented as non-blocking deferred hardening items.
- Live Google Gemini chat/TTS evaluations (`OD-028`) and physical device voice QA remain scheduled for `WP-4F`.

## Acceptance Verdict
**`PASS WITH DEFERRED ITEMS`**
