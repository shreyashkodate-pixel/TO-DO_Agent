# WP-1B Implementation Plan — Revision 10 Changelog

**Date:** 2026-12-16  
**Target Revision:** Revision 10 (supersedes Revision 9)  
**Scope:** Planning & governance documentation only — zero application code, tests, dependencies, database schemas, or Git commits modified.  
**Baseline Git HEAD:** `dafeec9` (`main...origin/main`)

---

## 1. Summary of Changes in Revision 10

Revision 10 resolves independent-review finding **C-17** (eliminating unreachable `!hasPrimaryError && !committed` branches in cleanup-error handling, establishing an explicit two-phase cleanup-error policy, and aligning `C16-T03` and `C16-T05`) while preserving **C-1 through C-16** and all approved Product Owner decisions.

### Key Architectural Corrections (`C-17`)
1. **Removed Unreachable Dead Branches:** Eliminated Revision 9's unreachable `if (hasSecondaryError && !hasPrimaryError && !committed)` branch in `commitRoot` and the equivalent `if (!hasPrimaryError)` branch in `commitNested`.
2. **Formalized Two-Phase Cleanup-Error Policy:**
   - **Phase 1 (Pre-commit settlement inside `try` when `!hasWorkError`):** After `work()` returns cleanly, `frame.state` (and `frame.root.state`) enter `"CLOSING"` and `await settleFrameInFlightOps(frame)` executes *inside `try`*. If settlement/cleanup fails here (`CleanupError`), parent and backing store remain untouched and `CleanupError` propagates directly to the caller while `finally` completes emergency frame closure and unconditional `releaseMutex()`.
   - **Phase 2 (`finally` abort cleanup & post-tx history GC):** `safeBestEffortAbortCleanup(frame, diagnostics?.onCleanupWarning)` and `safeBestEffortPruneHistory(store, diagnostics?.onPruneWarning)` are strictly non-throwing best-effort guards. When unwinding a primary error (`InitError`, `workError`, `ConflictError`, or pre-commit `CleanupError`) or after an already-committed transaction, no secondary cleanup/GC exception can overwrite the primary error or falsely fail a completed commit, while `forceFrameClosedEmergency(frame)` and `releaseMutex()` still execute unconditionally.
3. **Aligned `C16-T03` & `C16-T05`:** Updated `C16-T03` to cover reachable post-error suppression (Case A), reachable pre-commit settlement error propagation (Case B), and nested child cleanup isolation (Case C), and separated `C16-T05` into Scenario A (unconstructed `frame === undefined` on init failure) vs. Scenario B (post-init constructed frame closure/clearing).

---

## 2. Modified Files & Exact Sections Changed

### A. [WP_1B_IMPLEMENTATION_PLAN.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md)
1. **Document Header ([L4–L5](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L4-L5)):** Updated to Revision 10 and added `C-17` summary to preserved review history.
2. **Revision History Table (`§1.1`, [L37](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L37)):** Added Revision 10 row detailing the dead-branch removal, two-phase cleanup policy, and `C16-T03`/`C16-T05` corrections.
3. **`UnitOfWork` Contract (`§10.1`, [L277–L285](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L277-L285)):** Added `C-17` to the heading and documented the two-phase pre-commit settlement vs. non-throwing `finally` cleanup policy.
4. **Transaction Lifecycle Pseudocode (`§11.2`, [L458–L674](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L458-L674)):**
   - Updated `commitNested` (`L458–L524`) and `commitRoot` (`L526–L592`) removing the dead outer `catch` / `!hasPrimaryError` branches and running `settleFrameInFlightOps` inside `try` when `!hasWorkError`.
   - Replaced `safeCleanupFrame` with strictly non-throwing `safeBestEffortAbortCleanup` and `safeBestEffortPruneHistory` helpers (`L634–L665`).
   - Updated policy specification section (`L668–L674`) documenting the Two-Phase Cleanup-Error Policy and `C-15`–`C-17` guarantees.
5. **Test Plan & Acceptance Thresholds (`§17.1`–`§17.2`, [L789](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L789), [L954–L982](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L954-L982), [L1000–L1001](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L1000-L1001)):** Updated `§17.1` to `C-1`–`C-17`, revised `C16-T03` and `C16-T05`, and updated acceptance/coverage metrics.
6. **Risks & Verdict (`§20` [L1029](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L1029), `§22` [L1051–L1055](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_IMPLEMENTATION_PLAN.md#L1051-L1055)):** Updated mitigations and set Revision 10 verdict (**READY FOR INDEPENDENT PRODUCT OWNER REVIEW — IMPLEMENTATION NOT AUTHORIZED**).

### B. [REQUIREMENTS_TRACEABILITY_MATRIX.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/REQUIREMENTS_TRACEABILITY_MATRIX.md)
1. **Date Header ([L4](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/REQUIREMENTS_TRACEABILITY_MATRIX.md#L4)):** Updated to `2026-12-16 (WP-1B Revision 10)`.
2. **`NFR-REL-001` ([L143](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/REQUIREMENTS_TRACEABILITY_MATRIX.md#L143)):** Mapped `C-17` reachable two-phase cleanup policy and aligned `C16-T03`/`C16-T05` verification.

### C. [OPEN_DECISIONS_REGISTER.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/OPEN_DECISIONS_REGISTER.md)
1. **Last Updated Header ([L4](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/OPEN_DECISIONS_REGISTER.md#L4)):** Updated to `2026-12-16 (WP-1B Revision 10)`.
2. **Governance Note ([L37](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/OPEN_DECISIONS_REGISTER.md#L37)):** Extended governance note to `C-1`–`C-17`; preserved all `11` `APPROVED` (`OD-001`–`OD-009`, `OD-WP1B-01`, `OD-WP1B-02`) and `22` `OPEN` (`OD-010`–`OD-031`) decisions unchanged.

---

## 3. New Revision 10 Deliverables Created

1. [WP_1B_REVISION_10_CHANGELOG.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_REVISION_10_CHANGELOG.md) (this changelog)
2. [WP_1B_REVISION_10_SELF_REVIEW_REPORT.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/WP_1B_REVISION_10_SELF_REVIEW_REPORT.md) (complete C-1–C-17 verification matrix, branch-reachability audit, C16-T03/T05 alignment, risks, and scope verification)
