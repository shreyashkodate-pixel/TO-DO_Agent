# KARYA — WP-R5 COMPLETION REPORT (AGENTIC EXPERIENCE)

**Work Package:** `WP-R5` — Agentic Experience (Traditional, Split, Agentic, Ask Karya, 8 Specialist Agents, Streaming & Confirmations)  
**Status:** Engineering Complete — Awaiting Product Owner Acceptance Gate  
**Date:** 2026-12-18  
**Primary References:** `karya_interactive_preview.html`, `src/agent/agents/agent-registry.ts`, `src/lib/frontend/chat/stream-client.ts`

---

## 1. Scope Implemented

1. **Shared Cross-Mode Conversation Session (`src/lib/frontend/chat/conversation-session.tsx`):**
   - Added `ConversationSessionProvider` in `KaryaAppShell` so switching between **Traditional** (floating `Ask Karya` panel), **Split** (side-by-side task workspace + assistant), and **Agentic** (full workspace assistant) preserves `selectedConversationId`, unsent composer `draft`, `lastSubmittedPrompt`, and `streamingSnapshot` without discarding user input or thread state.
2. **Eight Specialist Agents Directory (`src/components/agent/specialist-agent-roster.tsx`):**
   - Exposes all 8 specialist agents from `src/agent/agents/agent-registry.ts` (`Task Agent`, `Planning Agent`, `Priority Agent`, `Reminder Agent`, `Productivity Agent`, `Habit Agent`, `Research Agent`, `Memory Agent`) with V2 pastel badges (`--pastel-cyan-bg`, `--pastel-lavender-bg`, `--pastel-yellow-bg`, `--pastel-peach-bg`, `--pastel-green-bg`) and dashed neutral badges for `P1 Deferred` / `Gated` roles.
   - Highlights active agent(s) from live `AgentActivityEventDataDto` stream events and allows clicking P0 agents to prefill starter prompts into the composer without fabricating P1 capabilities or bypassing orchestrator routing.
3. **Ask Karya, Streaming, Tools & Confirmations (`conversation-workspace.tsx`, `floating-assistant-panel.tsx`, `agent-activity-chip.tsx`, `tool-execution-card.tsx`, `confirmation-card.tsx`):**
   - Rebuilt `Ask Karya` header, `overscroll-contain` message scroller, empty/loading/error/retry/stop states, conversation history switcher, and `Escape`-to-close support on `FloatingAssistantPanel`.
   - Preserved `ai@7.1.5` 3-layer SSE streaming, `ToolExecutionList` (`running`, `completed`, `failed` + `durationMs` + `errorCode`), `AgentActivityChip` trace steps, and single-use `ConfirmationCard` (`TASK_DELETE` / `TASK_PURGE`).
4. **Accessibility Remediations Verified Live:**
   - Removed `opacity-75`/`opacity-80` contrast drops on specialist agent pills (`>= 4.5:1` WCAG 2.2 AA contrast).
   - Fixed `label-content-name-mismatch` (`WCAG 2.5.3`) in `SpecialistAgentRoster`, `KaryaAppShell` (`aria-hidden` on `⌘K`, conditional `aria-label` when slim), and `TaskListWorkspace` (`Filter & Sort`).

---

## 2. Files Modified & Added

- **Added:** `src/lib/frontend/chat/conversation-session.tsx`, `src/components/agent/specialist-agent-roster.tsx`, `docs/FRONTEND_REDESIGN_V2_WORK_PACKAGE_REPORTS/WP_R5_COMPLETION_REPORT.md`.
- **Modified:** `src/components/agent/conversation-workspace.tsx`, `src/components/agent/floating-assistant-panel.tsx`, `src/components/layout/karya-app-shell.tsx`, `src/components/tasks/task-list-workspace.tsx`, `tests/unit/frontend/agentic-workspace.test.tsx`, `package.json` (`scripts.format:check` allowlist only).

---

## 3. Verification Results (Post-Final-Edit)

| Check | Result | Notes |
|---|---|---|
| `npm run check` (`tsc --noEmit`, `eslint .`, `prettier --check`, `vitest run`) | **PASS** | `0` TS errors, `0` ESLint errors/warnings, Prettier clean, `56/56` test files (`224/224` tests) passed. |
| `npx next build --webpack` | **PASS** | `20/20` static pages + all dynamic/API routes compiled. |
| Playwright + `@axe-core/playwright` (`wcag22aa`) | **PASS** | `0` Axe violations across Floating `Ask Karya`, `Split` mode, `Agentic` mode (desktop `1440×900`), and Mobile `Agentic` (`390×844`, `0` horizontal overflow). |

---

## 4. Known Limitations

- `Habit Agent`, `Research Agent`, and `Memory Agent` remain `P1 Deferred` / `Gated` per `src/agent/agents/agent-registry.ts` (`OD-001`, `OD-014`, `OD-016`) and are clearly labeled as such in the UI without fabricating backend capabilities.
