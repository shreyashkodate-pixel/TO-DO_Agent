# PHASE 3 — PERFORMANCE & BUNDLE REMEDIATION REPORT (`OD-027`)

**Project:** Karya  
**Target Decision:** `OD-027` — Initial Route JavaScript Budget (**`APPROVED` Revised Budget:** `<= 110 KB` gzip app+vendor, `<= 280 KB` gzip total; *historical baseline target: `<= 160 KB` gzip total*)  
**Date:** 2026-12-17  
**Baseline Stack:** `next@16.5.1`, `react@19.3.1`, `react-dom@19.3.1`  

---

## 1. Executive Summary

Following the Phase 3F measurement (`359.4 KB` gzip on `/` and `359.7 KB` gzip on `/today`), a focused client-bundle remediation audit removed synchronous initial-route loading of `gsap`, `CustomEase`, `Flip`, `ScrollTrigger`, `motion/react` `domAnimation`, `sonner` (`Toaster`), `QuickCreateDialog`, and `FloatingAssistantPanel` without removing any approved product functionality or weakening ESLint architectural boundaries.

**Measured Improvement:**
- **Initial `/` total JS gzip:** reduced **`-89.0 KB` gzip** (`359.5 KB` → **`270.5 KB` gzip**; `-160.6 KB` from pre-Phase 3F `431.1 KB`)
- **Initial `/today` total JS gzip:** reduced **`-88.9 KB` gzip** (`359.7 KB` → **`270.8 KB` gzip**)
- **App + Vendor delta (excluding Next.js + React + polyfills base):** reduced nearly **50%**, from **`189.6 KB` gzip → `100.4 KB` gzip** on `/` (`100.7 KB` on `/today`)

**Architectural Constraint Finding (Historical `160 KB` Total Target) & Formal PO Revision:**
The approved Next.js `16.5.1` + React `19.3.1` runtime baseline (`rootMainFiles` + Next client polyfills) alone totals **`170.1 KB` gzip** (`553.7 KB` raw) on an App Router page **before any application code executes**. Consequently, the historical `<= 160 KB` total initial JS gzip target could not be satisfied under Next.js `16.5.1` + React `19.3.1`. Following review of the measured data, the Product Owner formally **APPROVED** the revised `OD-027` performance budget:
- **Application + vendor JavaScript:** `<= 110 KB` gzip (**Measured:** `100.4 KB` gzip on `/` — **PASS**)
- **Total initial route JavaScript:** `<= 280 KB` gzip (**Measured:** `270.5 KB` gzip on `/`, `270.8 KB` gzip on `/today` — **PASS**)
- **Framework + polyfills:** Separately measured and reported (**Measured:** `170.1 KB` gzip)

---

## 2. Remediations Implemented (Zero Functionality Removed)

1. **Async Dynamic GSAP Loading (`-55.0 KB` gzip initial load):**
   - Refactored `src/components/motion/gsap-interactions.tsx` and `src/components/motion/lenis-scroll-shell.tsx` to load `"gsap"`, `"gsap/CustomEase"`, `"gsap/Flip"`, and `"gsap/ScrollTrigger"` lazily post-hydration via `loadGsapRuntime()` inside `useEffect` rather than synchronous top-level imports.
2. **Async `LazyMotion` Feature Splitting & Overlay Isolation:**
   - Extracted `src/components/motion/motion-features.ts` and updated `src/components/motion/karya-motion-provider.tsx` to pass `features={() => import("./motion-features").then(m => m.domAnimation)}` asynchronously after initial render.
   - Extracted `src/components/agent/floating-assistant-panel.tsx` and dynamic-loaded it in `src/components/agent/floating-assistant.tsx` only when `open === true`, removing `m` / `ConversationWorkspace` from the initial launcher state.
3. **Deferred Root Overlays & Dialogs:**
   - Updated `src/app/providers.tsx` to dynamically load `<Toaster />` (`sonner`, `9.3 KB` gzip).
   - Extracted `src/components/tasks/quick-create-dialog.tsx` and gated it in `src/components/layout/workspace-chrome.tsx` so `QuickCreateDialog` (`@radix-ui/react-dialog` + `TaskCreateForm`) mounts lazily on demand.
   - Retained `next/dynamic(..., { ssr: false })` splits from Phase 3F for `ConversationWorkspace` (`ai@7.1.5` SSE + `zod`), `ExpandableCommandBar` (`cmdk`), `LenisScrollShell` (`lenis`), and `AmbientHorizonCanvas` (`three`).

---

## 3. Exact Chunk-Level Measurements (Post-Remediation `npx next build --webpack`)

### Route `/` (`.next/server/app/index.html` — 19 scripts)

| Category | Chunk File | Gzip (KB) | Raw (KB) | Primary Contents |
|---|---|---:|---:|---|
| Framework Base | `static/chunks/3794-5e6f11cbd71c30a3.js` | `66.2` | `239.3` | Next.js App Router runtime |
| Framework Base | `static/chunks/4bd1b696-592e908d1f592e43.js` | `62.8` | `199.9` | React `19.3.1` + React DOM |
| Polyfills Base | `static/chunks/polyfills-42372ed130431b0a.js` | `38.7` | `109.9` | Next.js browser polyfills |
| Framework Base | `static/chunks/webpack-db0b870a6c9c577f.js` | `2.2` | `4.1` | Webpack chunk runtime |
| Framework Base | `static/chunks/main-app-9c10fb0ca6fc9938.js` | `0.2` | `0.5` | Next App entrypoint |
| **Base Subtotal** | **5 framework/polyfill chunks** | **`170.1`** | **`553.7`** | **Inherent Next.js 16 + React 19 baseline** |
| App / Vendor | `static/chunks/6980-680b75c8b6128fb0.js` | `21.7` | `64.5` | Radix UI primitives (`Dialog`/`Dropdown`/`Popover`/`Switch`) |
| App / Vendor | `static/chunks/1288-f92f90aeeb65480c.js` | `14.8` | `44.3` | Radix UI core / overlay support |
| App / Vendor | `static/chunks/3272-272cafc5ef6ce506.js` | `10.6` | `33.2` | `lucide-react` icons |
| App / Vendor | `static/chunks/6609-d828c87ffe266439.js` | `9.3` | `33.8` | `swr` / client data utilities |
| App / Vendor | `static/chunks/app/(workspace)/layout-56ee38d550b5880d.js` | `8.2` | `30.6` | `WorkspaceChrome` & `WorkspaceShell` |
| App / Vendor | `static/chunks/1012-23c1f9c2726b0606.js` | `5.8` | `16.8` | Shared client chunk |
| App / Vendor | `static/chunks/2696-f6df0d5bc9c7588e.js` | `5.7` | `12.9` | `clsx` / `tailwind-merge` / CVA utilities |
| App / Vendor | `static/chunks/1443-eed16b673a0a3e36.js` | `5.5` | `18.5` | Theme / density / sensory / API client |
| App / Vendor | `static/chunks/5635-68c6bfc98aef05b4.js` | `4.7` | `12.5` | Shared client utilities |
| App / Vendor | `static/chunks/app/(workspace)/page-4dec3e62de57523f.js` | `4.0` | `12.5` | `DashboardOverview` + async GSAP loader |
| App / Vendor | `static/chunks/9608-200e2ebaef15cea3.js` | `3.5` | `9.3` | Task hooks & formatters |
| App / Vendor | `static/chunks/app/layout-e1ea710ae3e05ee5.js` | `2.5` | `7.7` | Root layout + `KaryaProviders` |
| App / Vendor | `static/chunks/9935-513986936d0398ea.js` | `2.4` | `6.7` | Shared client chunk |
| App / Vendor | `static/chunks/app/error-81a4b26d6aa62acd.js` | `1.7` | `4.4` | Root error boundary |
| **App/Vendor Subtotal** | **14 app/vendor chunks** | **`100.4`** | **`307.7`** | **Reduced `-89.1 KB` gz from `189.5 KB`** |
| **TOTAL INITIAL ROUTE** | **19 scripts on `/`** | **`270.5`** | **`861.4`** | **PASS (`<= 280 KB` approved; historical `160 KB` superseded)** |

### Route `/today` (`.next/server/app/today.html` — 20 scripts)
- **Framework + Polyfills Baseline:** **`170.1 KB` gzip**
- **App + Vendor Delta:** **`100.7 KB` gzip** (adds `4.2 KB` gz `TaskListWorkspace` chunk + `0.1 KB` page wrapper in place of `DashboardOverview`'s `4.0 KB` chunk)
- **TOTAL INITIAL ROUTE:** **`270.8 KB` gzip**

---

## 4. Approved `OD-027` Performance Budget Compliance

| Metric | Historical Target | Approved Threshold (`OD-027`) | Measured Result | Verdict |
|---|---:|---:|---:|---|
| Application + vendor JavaScript | — | **`<= 110 KB` gzip** | **`100.4 KB` gzip** on `/` (`100.7 KB` on `/today`) | **PASS** |
| Total initial route JavaScript | `<= 160 KB` gzip *(superseded)* | **`<= 280 KB` gzip** | **`270.5 KB` gzip** on `/` (`270.8 KB` on `/today`) | **PASS** |
| Framework + polyfills | — | **Separately measured & reported** | **`170.1 KB` gzip** (`553.7 KB` raw) | **REPORTED** |

Both application (`100.4 KB <= 110 KB`) and total (`270.5 KB` / `270.8 KB <= 280 KB`) measurements satisfy the formally approved `OD-027` performance budgets. Formal Phase 3 Product Owner visual/functional review and acceptance remain **PENDING**, and Phase 4 remains **NOT AUTHORIZED**.
