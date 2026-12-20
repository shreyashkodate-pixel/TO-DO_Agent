# WP-4E.2 — Updated Read-Only Audit Report (A1, B1 & Calendar Test Fix)

**Work Package:** `WP-4E.2` (A1/B1 Remediation + Calendar Test Determinism)  
**Date:** 2026-12-21  
**Git Baseline:** `main` at `fbe645e21532afefa35aa04a9b00f497eb00c74b` (`test(wp-4e.2): complete PostgreSQL testing and CI reliability`)  
**Git Operations:** **None** (zero staging, zero commits, zero pushes, zero deploys)  
**Verdict:** **`PASS — READY FOR PO-AUTHORIZED COMMIT & CI PG 17 RE-RUN`**

---

## 1. Root Cause of Calendar Day View Clock Flake

- **File:** [calendar-workspace.tsx](file:///Users/apple/Documents/Projects/TO-DO_Agent/src/components/organization/calendar-workspace.tsx#L24)
  ```ts
  const HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18] as const;
  ```
- **Why it depended on the current hour:** The Calendar **Day** view only renders hour slots `08:00`–`18:00` local time. In [organization-workspaces.test.tsx](file:///Users/apple/Documents/Projects/TO-DO_Agent/tests/unit/frontend/organization-workspaces.test.tsx#L25-L27), `makeTask()` used wall-clock `new Date().toISOString()`. Whenever tests ran before `08:00` or after `18:59` (e.g., `19:08 UTC` / `00:38 IST`), the scheduled task fell outside `HOURS` and was not rendered in Day view.

---

## 2. Deterministic Test-Only Fix (Zero App Behavior Change)

Updated `makeTask()` in `tests/unit/frontend/organization-workspaces.test.tsx:25-28` to schedule the fixture task at today's **`10:00:00.000` local time**:

```ts
function makeTask(overrides: Partial<TaskDto> = {}): TaskDto {
  const scheduledToday = new Date();
  scheduledToday.setHours(10, 0, 0, 0);
  const nowIso = scheduledToday.toISOString();
```

- Always inside both today's Month cell and Day view `08:00–18:00` window regardless of timezone or hour of day.
- Zero `vi.setSystemTime` side effects with SWR/RTL.
- Zero changes to `src/components/organization/calendar-workspace.tsx` or any application behavior.

---

## 3. Approved A1 & B1 Implementation (Preserved Unchanged)

- **Option A1:** Optional loopback-only `DATABASE_TEST_ADMIN_URL` in `tests/shared/pg-test-client.ts` (throws if non-loopback), exported in `.github/workflows/ci.yml` strictly for the ephemeral `postgres:17-alpine` CI container; 7 catalog/savepoint-proxy tests use `adminClient` and `closeAll()`, while `runtimeClient` stays strictly on `app_runtime`.
- **Option B1:** `multi-connection-races.test.ts` asserts `attachToTask` `2/2` fulfilled (`1` row) and `detachFromTask` `1` fulfilled + `1` `NotFoundError` (`0` rows), preserving `TagService.detachFromTask`.

---

## 4. Verification Results

| Check | Status | Details |
| --- | --- | --- |
| `npx prettier --check tests/unit/frontend/organization-workspaces.test.tsx` | **PASS** | Clean |
| `TZ=UTC npm run check` (run at `19:12 UTC` / `00:42 IST`) | **PASS** | `tsc --noEmit` (`0` errors), `eslint .` (`0` errors, `1` pre-existing warning on `phase1-regression-pg.test.ts:137`), `prettier --check` clean, **`61/61` files, `254/254` tests** |
| `git diff fbe645e -- src/ drizzle/` | **EMPTY** | Zero application or SQL migration edits |
| `git diff --cached --stat` | **EMPTY** | Zero staged files |
| Live PostgreSQL 17 CI (`npx vitest run --config vitest.db.config.ts`) | **Pending CI** | Awaits PO-authorized commit & push of A1/B1 + this test fix (Docker not installed locally) |

---

## 5. Final Verdict

**`PASS — READY FOR PO-AUTHORIZED COMMIT & CI PG 17 RE-RUN`**

- `11` modified tracked files (`A1`/`B1` + `organization-workspaces.test.tsx`) + `WP_4E_2_CI_FAILURE_INVESTIGATION_REPORT.md` + this report.
- Zero `.env*` files read or inspected. Zero Git operations performed.

*Stopped here and waiting for explicit Product Owner authorization before committing or pushing.*
