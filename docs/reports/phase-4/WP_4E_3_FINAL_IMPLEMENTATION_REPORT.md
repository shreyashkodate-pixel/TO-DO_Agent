# WP-4E.3 — Real API & Browser E2E Remediation: Final Implementation Report

**Work Package:** `WP-4E.3`  
**Date:** 2026-12-21  
**Baseline Commit:** `28f4dd1` (`fix(wp-4e.2): isolate CI admin test setup, tag detach race, and calendar test clock`)  
**Scope:** Real API auth/IDOR sweep, `countSummary` vs `list()` parity (`F-4E-07`), replacement of hardcoded `SEEDED_V2_LISTS` with live `useLists()` (`F-4E-08`), local date default fix, and UI error/loading surfacing (`F-4E-09`).  
**Git Operations:** None (no staging, commits, pushes, or deploys).

## Findings & Root Causes
- **`F-4E-07`:** `countSummary()` in both `DrizzleTaskRepository` and `InMemoryTaskRepository` counted overdue tasks in `today` and unbounded future tasks in `upcoming`, whereas `list()` restricted `today` to `[todayStart, todayEnd)` and `upcoming` to `getUpcomingRange(nowIso, tz, 7)`.
- **`F-4E-08`:** `CalendarWorkspace` and `TaskListWorkspace` ("By List") read static `SEEDED_V2_LISTS` instead of live persisted lists via `useLists()`, and `CalendarWorkspace` defaulted `eventDate` using UTC `toISOString().slice(0, 10)`.
- **`F-4E-09`:** `CalendarWorkspace.handleCreateEvent` closed the modal silently on failure; `TaskDetailPanel` swallowed `restoreTask`, `createTask` (subtask), and subtask toggle errors, lacked loading/error indicators for subtasks, and left Tag toggles interactive in Trash view.
- **Auth/IDOR Sweep Gap (`F-4E-04`):** No automated test verified fail-closed `401` and cross-owner `404` across all 23 authenticated route modules.

## Files Changed
- `src/repositories/drizzle/drizzle-task-repository.ts` — aligned `countSummary()` with `getTimezoneDayRange` and `getUpcomingRange(nowIso, timezone, 7)` overlap clauses; passed `validOwnerId`.
- `src/repositories/in-memory/in-memory-task-repository.ts` — aligned `countSummary()` identically with `list()` and `this.store.nowIso()`.
- `src/components/organization/calendar-workspace.tsx` — switched to `useLists()`, added `formatLocalDateInputValue`, validated date/time, surfaced `createError` instead of silent modal close.
- `src/components/tasks/task-list-workspace.tsx` — switched "By List" grouping to live `useLists()`.
- `src/components/tasks/task-detail-panel.tsx` — surfaced `restoreTask`, subtask creation, and subtask toggle errors; added `subtasksQuery` loading/error UI; disabled tag toggles in Trash view.
- `tests/api/auth-and-idor-sweep.api.test.ts` *(new)* — 23-route `401` fail-closed sweep (34 method/path checks) + 14 cross-owner `404` IDOR checks.
- `package.json` — appended `tests/api/auth-and-idor-sweep.api.test.ts` to `format:check` allowlist.

## Tests Executed & Results
| Check | Result | Details |
| --- | --- | --- |
| `npm run check` | **PASS** | `tsc --noEmit` (0 errors), `eslint .` (0 errors, 0 warnings), `prettier --check` clean, `vitest run` (`62/62` files, `256/256` tests) |
| `npx next build --webpack` | **PASS** | Compiled in `8.8s`, TypeScript in `6.5s`, `24/24` static pages |

## Outstanding Risks & Deferred Items
- Unmocked Playwright E2E against a live isolated Postgres instance (`tests/e2e/karya-qa.spec.ts` remains partially mocked) is **NOT EXECUTED** in this environment; full multi-browser/device QA remains scheduled for `WP-4F`.
- Full pagination (>100 tasks) in `CalendarWorkspace` and `UpcomingWorkspace` remains deferred as non-blocking.
- `/api/health` intentionally preserves `mode: "phase-1"` to maintain backward compatibility with `tests/api/health-and-identity.api.test.ts:62`.

## Acceptance Verdict
**`PASS WITH DEFERRED BROWSER E2E ITEMS`**
