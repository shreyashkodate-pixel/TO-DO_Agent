# WP-1B Implementation Plan — Revision 9 Changelog

**Date:** 2026-12-16  
**Target Revision:** Revision 9 (supersedes Revision 8)  
**Scope:** Planning & governance documentation only — zero application code, tests, dependencies, database schemas, or Git commits modified.  
**Baseline Git HEAD:** `dafeec9` (`main...origin/main`)

---

## 1. Summary of Changes in Revision 9

Revision 9 resolves both **C-16** exception-safety findings while preserving **C-1 through C-15** and all approved Product Owner decisions:

1. **Mutex Release Guarantee on Root Initialization Failure (`C-16` Finding 1):** Moved `frame = beginTransaction(null)` strictly *inside* `commitRoot`'s outer `try { ... } finally { ... releaseMutex(); }` block so any frame initialization error always reaches `releaseMutex()` without touching `rollbackFrame` on an `undefined` frame.
2. **Primary Error Preservation on Cleanup or History Pruning Failure (`C-16` Finding 2):** Tracked `primaryError` / `hasPrimaryError` across both `commitNested` and `commitRoot`, and isolated `safeCleanupFrame` (using non-throwing `forceFrameClosedEmergency` fallback) and `store.pruneUnreferencedHistory()` inside `finally` so secondary cleanup or pruning errors **never** overwrite or suppress an existing `ConflictError` or transaction error, while still releasing `txMutex` cleanly.

---

## 2. Modified Files & Exact Sections Changed

### A. [WP_1B_IMPLEMENTATION_PLAN.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md)
1. **Document Header ([L4–L5](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L4-L5)):** Incremented to Revision 9 and preserved `C-1`–`C-16` review history.
2. **Revision History Table (`§1.1`, [L36](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L36)):** Added Revision 9 entry documenting both `C-16` fixes and `C16-T01`–`C16-T05`.
3. **`UnitOfWork` Contract (`§10.1`, [L276–L282](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L276-L282)):** Updated to specify init-safe `txMutex` release, `primaryError` preservation, and non-masking cleanup/history pruning.
4. **Transaction Lifecycle Pseudocode (`§11.2`, [L455–L680](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L455-L680)):**
   - Updated `commitNested` (`L455–L525`) with `primaryError` / `hasPrimaryError` tracking and non-masking `finally` around `safeCleanupFrame(frame)`.
   - Updated `commitRoot` (`L527–L615`) moving `frame = beginTransaction(null)` inside outer `try`, wrapping `safeCleanupFrame(frame)` and `store.pruneUnreferencedHistory()` in non-masking `secondaryError` checks (`if (hasSecondaryError && !hasPrimaryError && !committed) throw secondaryError;`), and keeping `releaseMutex()` in the innermost `finally`.
   - Added `forceFrameClosedEmergency` and `safeCleanupFrame` helpers (`L638–L678`).
   - Updated **`C-15` & `C-16` Exact Exception-Handling, Mutex Release & Non-Masking Cleanup Guarantees** (`L681–L688`).
5. **Test Plan & Acceptance Thresholds (`§17.1`–`§17.2`, [L894](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L894), [L956–L986](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L956-L986), [L1004–L1005](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L1004-L1005)):** Added `C16-T01` through `C16-T05` with full Initial State, Operation Sequence, Expected State, Assertions, and Failure Condition Prevented specs, and updated acceptance metrics.
6. **Risks & Verdict (`§20` [L1033](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L1033), `§22` [L1053–L1059](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L1053-L1059)):** Updated mitigations and set Revision 9 review verdict (**READY FOR INDEPENDENT PRODUCT OWNER REVIEW — IMPLEMENTATION NOT AUTHORIZED**).

### B. [REQUIREMENTS_TRACEABILITY_MATRIX.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/REQUIREMENTS_TRACEABILITY_MATRIX.md)
1. **Date Header ([L4](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/REQUIREMENTS_TRACEABILITY_MATRIX.md#L4)):** Updated to `2026-12-16 (WP-1B Revision 9)`.
2. **`NFR-REL-001` ([L143](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/REQUIREMENTS_TRACEABILITY_MATRIX.md#L143)):** Mapped `C-16` init-guarded `txMutex` release, non-masking cleanup/history pruning preserving `primaryError`, and tests `C16-T01`–`C16-T05`.

### C. [OPEN_DECISIONS_REGISTER.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/OPEN_DECISIONS_REGISTER.md)
1. **Last Updated Header ([L4](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/OPEN_DECISIONS_REGISTER.md#L4)):** Updated to `2026-12-16 (WP-1B Revision 9)`.
2. **Governance Note ([L37](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/OPEN_DECISIONS_REGISTER.md#L37)):** Updated engineering governance note to `C-1`–`C-16` while preserving all `11` `APPROVED` (`OD-001`–`OD-009`, `OD-WP1B-01`, `OD-WP1B-02`) and `22` `OPEN` (`OD-010`–`OD-031`) decisions.

---

## 3. New Revision 9 Deliverables Created

1. [WP_1B_REVISION_9_CHANGELOG.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_REVISION_9_CHANGELOG.md) (this changelog)
2. [WP_1B_REVISION_9_SELF_REVIEW_REPORT.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_REVISION_9_SELF_REVIEW_REPORT.md) (self-review audit for `C-1`–`C-16`, `C16-T01`–`C16-T05`, traceability, governance, and Git state)
