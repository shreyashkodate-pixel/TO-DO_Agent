# WP-1B Implementation Plan — Revision 11 Changelog

**Date:** 2026-12-16  
**Target Revision:** Revision 11 (supersedes Revision 10)  
**Scope:** Planning & governance documentation only — zero application code, tests, dependencies, database schemas, or Git commits modified.  
**Baseline Git HEAD:** `dafeec9` (`main...origin/main`)

---

## 1. Summary of Changes in Revision 11

Revision 11 resolves both **C-18** review findings while preserving **C-1 through C-17** and all approved Product Owner decisions:

1. **Corrected `C16-T03` Case C to Reflect Nested Mutex Lifecycle (`C-18` #1):**
   - Clarified in `§10.1`, `§11.2`, and `C16-T03` that only `commitRoot` acquires and releases `txMutex`, while nested `commitNested` **never** acquires or releases `txMutex` and never closes `frame.root`.
   - Updated `C16-T03` Case C and its assertions to separate mid-transaction state inside active parent `F0`'s `catch` block (`F1.state === "CLOSED"`, `F0.state === "ACTIVE"`, `F0.root.state === "ACTIVE"`, and **`store.txMutex.isLocked() === true`**) from post-root state after `F0` exits `commitRoot` (`F0.state === "CLOSED"`, `F0.root.state === "CLOSED"`, and **`store.txMutex.isLocked() === false`**), covering both nested Case A (post-error `rollbackFrame` fault) and nested Case B (pre-commit `settleFrameInFlightOps` fault) before `F0` commits and `R_next` succeeds.
2. **Corrected `C16-T04` to Explicitly Distinguish Failure & Post-Commit GC Modes (`C-18` #2):**
   - Replaced the conflated `Case B` description (which previously implied `R1` always rejects across `pruneUnreferencedHistory` failures) with five explicit, separated cases covering initialization plus all four `C-18` scenarios:
     - *Case 1 — Initialization failure:* `beginTransaction(null)` throws `InitError` (`R1` rejects with `InitError`, `txMutex` unlocked, `R2` commits `T_healthy`).
     - *Case 2 — Pre-commit settlement failure:* `work()` returns cleanly (`!hasWorkError`) and pre-commit `settleFrameInFlightOps` inside `try` throws `CleanupError` (`R1` rejects with `CleanupError`, `X1` absent, `R1` & root `"CLOSED"`, `txMutex` unlocked, `R2` commits `T_healthy`).
     - *Case 3 — Rollback cleanup failure:* `R1` unwinds a primary `workError`/`ConflictError` and `rollbackFrame` inside `finally` throws `CleanupError` (`R1` rejects with original primary error, `onCleanupWarning` records `CleanupError`, `X1` absent, `R1` & root `"CLOSED"`, `txMutex` unlocked, `R2` commits `T_healthy`).
     - *Case 4 — History-pruning failure after successful commit:* `R1` commits `X1` (`committed === true`) and `pruneUnreferencedHistory()` inside `finally` throws `PruneError` (**`R1` resolves cleanly**, `onPruneWarning` records `PruneError`, **`X1` remains durably persisted in `store`**, `R1` & root `"CLOSED"`, `txMutex` unlocked, and `R2` observes `X1` and commits `T_healthy`).
     - *Case 5 — History-pruning failure while unwinding another error:* `R1` unwinds `workError`/`ConflictError`/pre-commit `CleanupError` (`!committed`) and `pruneUnreferencedHistory()` inside `finally` throws `PruneError` (`R1` rejects with the original unwinding error, `onPruneWarning` records `PruneError`, `X1` absent, `R1` & root `"CLOSED"`, `txMutex` unlocked, `R2` commits `T_healthy`).

---

## 2. Modified Files & Exact Sections Changed

### A. [WP_1B_IMPLEMENTATION_PLAN.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md)
1. **Document Header ([L4–L5](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L4-L5)):** Updated to Revision 11 and added `C-18` summary to preserved review history.
2. **Revision History Table (`§1.1`, [L38](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L38)):** Added Revision 11 row detailing `C16-T03` Case C nested mutex lifecycle and `C16-T04` five-case distinction.
3. **`UnitOfWork` Contract (`§10.1`, [L278–L287](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L278-L287)):** Added `C-18` to heading and documented nested `txMutex` retention while parent/root remains `"ACTIVE"` and non-failing post-commit history GC.
4. **Transaction Policy Specification (`§11.2`, [L670–L676](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L670-L676)):** Updated policy to `C-15`–`C-18`, documenting nested `txMutex` retention until `commitRoot` exits and cross-referencing `C16-T03` Case C and `C16-T04` Cases 1–5.
5. **Test Plan & Acceptance Thresholds (`§17.1`–`§17.2`, [L864](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L864), [L956–L988](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L956-L988), [L1016–L1017](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L1016-L1017)):** Updated `§17.1` to `C-1`–`C-18`, rewrote `C16-T03` and `C16-T04` per `C-18`, and updated acceptance/coverage requirements.
6. **Risks & Verdict (`§20` [L1045](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L1045), `§22` [L1067–L1071](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L1067-L1071)):** Updated mitigations and set Revision 11 verdict (**READY FOR INDEPENDENT PRODUCT OWNER REVIEW — IMPLEMENTATION NOT AUTHORIZED**).

### B. [REQUIREMENTS_TRACEABILITY_MATRIX.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/REQUIREMENTS_TRACEABILITY_MATRIX.md)
1. **Date Header ([L4](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/REQUIREMENTS_TRACEABILITY_MATRIX.md#L4)):** Updated to `2026-12-16 (WP-1B Revision 11)`.
2. **`NFR-REL-001` ([L143](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/REQUIREMENTS_TRACEABILITY_MATRIX.md#L143)):** Updated plan reference to Rev 11 and mapped `C-18` nested mutex retention and 5-case `C16-T04` failure/post-commit GC outcomes.

### C. [OPEN_DECISIONS_REGISTER.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/OPEN_DECISIONS_REGISTER.md)
1. **Last Updated Header ([L4](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/OPEN_DECISIONS_REGISTER.md#L4)):** Updated to `2026-12-16 (WP-1B Revision 11)`.
2. **Governance Note ([L37](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/OPEN_DECISIONS_REGISTER.md#L37)):** Extended governance note to `C-1`–`C-18` and updated plan reference to Revision 11; preserved all `11` `APPROVED` (`OD-001`–`OD-009`, `OD-WP1B-01`, `OD-WP1B-02`) and `22` `OPEN` (`OD-010`–`OD-031`) decisions unchanged.

---

## 3. New Revision 11 Deliverables Created

1. [WP_1B_REVISION_11_CHANGELOG.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_REVISION_11_CHANGELOG.md) (this changelog)
2. [WP_1B_REVISION_11_SELF_REVIEW_REPORT.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_REVISION_11_SELF_REVIEW_REPORT.md) (C-18 verification matrix, nested mutex & 5-case outcome audit, traceability, governance, and scope verification)
