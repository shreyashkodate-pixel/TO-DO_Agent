# Master Design System V2 — Karya

- **Document ID:** `MDS-V2`
- **Version:** `2.1.0-draft` (Reconciled for PO `CF-01`–`CF-08` & §6 Time-of-Day Palettes; pending formal `OD-025` sign-off)
- **Status:** **PROPOSED FOR FORMAL `OD-025` APPROVAL — NO FRONTEND IMPLEMENTATION AUTHORIZED**
- **Project:** **Karya** *(official product name per PO decision `CF-01`; previous working name: TO-DO (SHREYZ); tagline "Turn intention into action." remains unapproved and **must not be introduced**)*
- **Last Updated:** 2026-12-17
- **Cross-References:**
  - [FRONTEND_EXPERIENCE_SPECIFICATION.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/FRONTEND_EXPERIENCE_SPECIFICATION.md) (`FES-V1`)
  - [ANIMATION_AND_MOTION_SPECIFICATION.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/ANIMATION_AND_MOTION_SPECIFICATION.md) (`AMS-V1`)
  - [FRONTEND_SKILLS_AND_TOOLING_REGISTER.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/FRONTEND_SKILLS_AND_TOOLING_REGISTER.md) (`FSTR-V1`)
  - [OD-025_DESIGN_APPROVAL_CHECKLIST.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/OD-025_DESIGN_APPROVAL_CHECKLIST.md) (`OD025-CHK`)
  - [PRD.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/PRD.md) | [SRS.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/SRS.md) | [IMPLEMENTATION_ROADMAP.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/IMPLEMENTATION_ROADMAP.md) | [OPEN_DECISIONS_REGISTER.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/generated/OPEN_DECISIONS_REGISTER.md) | [technical_debt.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/technical_debt.md)

---

## 1. Version History & Document Governance

| Version | Date | Author | Summary of Changes | Approval Status |
|---|---|---|---|---|
| `1.0` *(conceptual)* | 2026-12-15 | Product Baseline | High-level UX/visual direction in `PRD.md` §8 (no token file existed) | Approved Product Direction |
| `2.0.0-draft` | 2026-12-17 | Design & Architecture Lead | Full primitive/semantic token architecture, typography, spacing, radius, elevation, Light/Dark modes, 4 time-of-day ambient themes (Morning, Afternoon, Evening, Night), iconography, WCAG 2.2 AA contrast verification, and `shadcn/ui` CSS variable mapping | Superseded by `2.0.1-draft` |
| `2.0.1-draft` | 2026-12-17 | Design & Architecture Lead | Added `CF-07` React `19.3.1`/TS `6.0.3` pre-install compatibility note, aligned `CF-01`–`CF-08` cross-references, and confirmed proposed packages remain un-installed with `OD-025`–`027` & `OD-010` `OPEN` | Superseded by `2.1.0-draft` |
| `2.1.0-draft` | 2026-12-17 | Design & Architecture Lead | Reconciled official brand name **Karya** (`CF-01`), updated Afternoon (pale blue), Evening (soft blush/rose), and Night (deep muted navy + obsidian) pastel sRGB palettes, and kept `OD-025`/`OD-026`/`OD-027` awaiting formal closure | **Pending Formal PO Sign-Off (`OD-025` `OPEN`)** |

---

## 2. Approved Direction vs. Proposed Tokens

### 2.1 Preserved Approved Design Direction (`PRD.md` §8 + Product Design Decisions)

1. **Primary Design References:**
   - **Things 3** — Warm tactile paper surfaces, calm task hierarchy, crisp circular task completion affordances, understated priority/deadline cues, generous breathing room.
   - **Linear** — Precision keyboard-first navigation, crisp 1px structural hairlines, unified command bar (`⌘K`), high-clarity status glyphs, subtle micro-contrast.
   - **Sunsama** — Focused daily/weekly planning rhythm, intentional time-blocking clarity, calm end-of-day closure without clutter.
   - **Minimal** — Typographic hierarchy over decorative chrome, disciplined whitespace, restrained color accents.
2. **Approved Product Design Decisions (Preserved Without Alteration):**
   - **Adaptive Hybrid Navigation** (Desktop sidebar, Tablet rail/drawer, Mobile floating bottom navigation).
   - **Adaptive Dashboard** (Contextual daily overview scaling cleanly across viewports and P0/P1 capabilities).
   - **Adaptive Information Density** (Compact vs. Comfortable density modes aligned to viewport and user preference).
   - **Hybrid Task Presentation** (Unified Task Row ↔ Expanded Task Card ↔ Timeline/Calendar/Kanban projections over one shared data model).
   - **Hybrid Assistant Experience** (Traditional/Agentic toggle, floating assistant, expandable command bar, full-screen conversation workspace).
   - **Neutral Structural Foundation with Adaptive Ambient Themes** (Warm neutral structural canvas + subtle **Morning, Afternoon, Evening, and Night** ambient palettes).
3. **Explicit Anti-Patterns (Strictly Forbidden):**
   - Purple-blue "AI" gradients, neon/glowing orbs, heavy/layered glassmorphism over busy backgrounds, decorative AI robot/sparkle illustrations, oversized uniform cards, pill-everything clutter, or bounce-heavy animations.

---

## 3. Visual Design System — Color Primitives & Semantic Tokens

### 3.1 Architecture: Three-Layer Token Model

1. **Layer 1 — Primitives (`--raw-*`):** Immutable OKLCH + Hex color stops, typographic scales, and geometry primitives. Never referenced directly inside components.
2. **Layer 2 — Semantic Tokens (`--bg-*`, `--fg-*`, `--border-*`, `--accent-*`, `--status-*`):** Context-aware roles bound to Light/Dark polarity and the active Time-of-Day ambient theme.
3. **Layer 3 — `shadcn/ui` & Component Aliases (`--background`, `--foreground`, `--card`, `--primary`, `--muted`, `--destructive`, etc.):** Maps semantic tokens to Tailwind CSS v4 `@theme` / CSS variables so `shadcn/ui` components inherit the exact aesthetic automatically without `dark:` class overrides.

### 3.2 Primitive Color Scale (OKLCH + Hex Reference)

#### Neutral Stone & Ink Primitives (Warm Apple-Inspired Neutrality)
| Primitive Token | Hex | OKLCH | Intended Role |
|---|---|---|---|
| `--raw-stone-0` | `#FFFFFF` | `oklch(1 0 0)` | Pure elevated card surface (Light) |
| `--raw-stone-25` | `#FCFCFA` | `oklch(0.991 0.003 95)` | Primary canvas (Light) |
| `--raw-stone-50` | `#F7F6F2` | `oklch(0.971 0.005 95)` | Sidebar / secondary rail (Light) |
| `--raw-stone-100` | `#EFECE6` | `oklch(0.941 0.008 90)` | Subtle muted fill / hover wash |
| `--raw-stone-200` | `#E4E0D8` | `oklch(0.903 0.010 85)` | Hairline borders & dividers (Light) |
| `--raw-stone-300` | `#CFCAC0` | `oklch(0.835 0.012 85)` | Strong borders / checkbox strokes |
| `--raw-stone-400` | `#9E988E` | `oklch(0.676 0.014 80)` | Disabled text / subtle timestamps |
| `--raw-stone-500` | `#726D65` | `oklch(0.534 0.013 78)` | Muted metadata / secondary icons (>= 4.5:1 on Stone-25) |
| `--raw-stone-700` | `#43403B` | `oklch(0.369 0.010 75)` | Secondary body copy |
| `--raw-stone-900` | `#1C1B18` | `oklch(0.218 0.006 80)` | Primary ink (Light) |
| `--raw-obsidian-950` | `#111110` | `oklch(0.175 0.003 90)` | Primary canvas (Dark) |
| `--raw-obsidian-900` | `#181816` | `oklch(0.205 0.004 90)` | Elevated surface / sidebar (Dark) |
| `--raw-obsidian-850` | `#20201D` | `oklch(0.238 0.005 90)` | Card / popover surface (Dark) |
| `--raw-obsidian-800` | `#2A2A26` | `oklch(0.278 0.006 90)` | Hover / active surface (Dark) |
| `--raw-obsidian-700` | `#3A3934` | `oklch(0.338 0.007 85)` | Hairline borders (Dark) |
| `--raw-obsidian-400` | `#9E9B93` | `oklch(0.688 0.010 85)` | Muted ink (Dark, >= 4.5:1 on Obsidian-900) |
| `--raw-obsidian-50` | `#F3F2EE` | `oklch(0.960 0.005 90)` | Primary ink (Dark) |

#### Semantic & Status Primitives (Restrained, Non-Neon)
| Family | Light Variant (Text / Icon) | Light Tint Surface | Dark Variant (Text / Icon) | Dark Tint Surface | Backend Domain Mapping |
|---|---|---|---|---|---|
| **Cobalt Slate (Primary Action)** | `#2454A6` (`--raw-cobalt-600`) | `#EEF3FB` | `#7DA7F2` (`--raw-cobalt-400`) | `#1B2638` | Focus rings, primary CTAs, active nav, `IN_PROGRESS` |
| **Sage Green (Success / Complete)** | `#1F6E4A` (`--raw-sage-600`) | `#ECF6F0` | `#6CC497` (`--raw-sage-400`) | `#182A21` | `COMPLETED` status, tool `ok: true`, confirmations |
| **Amber Ochre (Warning / High)** | `#9A5B13` (`--raw-amber-600`) | `#FDF5E8` | `#E6AB5E` (`--raw-amber-400`) | `#2D2315` | `HIGH` priority, `PENDING` expiry warning, `PARTIAL` run |
| **Crimson Terracotta (Danger / Urgent)** | `#B4342D` (`--raw-crimson-600`) | `#FCEEEC` | `#EB7A73` (`--raw-crimson-400`) | `#311B1A` | `URGENT` priority, overdue `dueAt`, `BLOCKED`, `TASK_DELETE`/`TASK_PURGE` |
| **Teal Mist (Today / Schedule)** | `#1C6A73` (`--raw-teal-600`) | `#ECF6F7` | `#68BEC7` (`--raw-teal-400`) | `#18282B` | `today` / `upcoming` indicators, voice active subtle cue |

### 3.3 Light & Dark Semantic Token Mapping (`--bg-*`, `--fg-*`, `--border-*`)

| Semantic Token | Light Mode Value | Dark Mode Value | `shadcn/ui` Alias |
|---|---|---|---|
| `--bg-canvas` | `--raw-stone-25` (`#FCFCFA`) | `--raw-obsidian-950` (`#111110`) | `--background` |
| `--bg-surface` | `--raw-stone-0` (`#FFFFFF`) | `--raw-obsidian-900` (`#181816`) | `--card` |
| `--bg-surface-elevated` | `--raw-stone-0` (`#FFFFFF`) | `--raw-obsidian-850` (`#20201D`) | `--popover` |
| `--bg-sidebar` | `--raw-stone-50` (`#F7F6F2`) | `--raw-obsidian-900` (`#181816`) | `--sidebar` |
| `--bg-subtle` | `--raw-stone-100` (`#EFECE6`) | `--raw-obsidian-800` (`#2A2A26`) | `--muted` / `--secondary` |
| `--fg-primary` | `--raw-stone-900` (`#1C1B18`) | `--raw-obsidian-50` (`#F3F2EE`) | `--foreground` / `--card-foreground` |
| `--fg-secondary` | `--raw-stone-700` (`#43403B`) | `#C8C5BC` | `--secondary-foreground` |
| `--fg-muted` | `--raw-stone-500` (`#726D65`) | `--raw-obsidian-400` (`#9E9B93`) | `--muted-foreground` |
| `--border-hairline` | `--raw-stone-200` (`#E4E0D8`) | `--raw-obsidian-700` (`#3A3934`) | `--border` / `--input` |
| `--border-strong` | `--raw-stone-300` (`#CFCAC0`) | `#4E4C45` | — |
| `--accent-primary` | `--raw-cobalt-600` (`#2454A6`) | `--raw-cobalt-400` (`#7DA7F2`) | `--primary` / `--ring` |
| `--accent-primary-fg` | `#FFFFFF` | `#0F141E` | `--primary-foreground` |
| `--status-danger` | `--raw-crimson-600` (`#B4342D`) | `--raw-crimson-400` (`#EB7A73`) | `--destructive` |

### 3.4 Time-of-Day Ambient Themes (Morning, Afternoon, Evening, Night)

Time-of-day themes modulate **only the ambient canvas wash (`--ambient-wash`), subtle hairline temperature (`--ambient-border-tint`), and primary/focus warmth** while keeping `--fg-primary`, `--bg-surface`, and semantic status colors strictly within WCAG 2.2 AA (`>= 4.5:1` text, `>= 3:1` UI controls). Users may select **Auto (Local Timezone)**, **Pin Specific Time Theme**, or **Pure Neutral (Off)**.

| Theme Window (Local TZ) | Polarity Default | `--ambient-canvas-tint` | `--ambient-header-glow` (Max 4–6% Opacity) | `--ambient-accent` | Emotional Intent |
|---|---|---|---|---|---|
| **Morning** (`05:00–11:59`) | Light | `#FCF9EE` (Warm cream, soft yellow warmth) | `radial-gradient(60% 42% at 50% 0%, rgba(246, 218, 138, 0.14), transparent)` | `#2454A6` (Cobalt Slate) + `#B87B1E` warm gold dot | Fresh clarity, daily planning |
| **Afternoon** (`12:00–16:59`) | Light | `#F4F8FC` (Pale blue, clean neutral surfaces) | `radial-gradient(60% 42% at 50% 0%, rgba(164, 202, 240, 0.14), transparent)` | `#2454A6` (Cobalt Slate) | Fresh, calm, focused execution |
| **Evening** (`17:00–20:59`) | Light (Soft Blush) / Optional Dark | `#FCF4F5` (Soft blush, rose undertones) / Dark `#191418` | `radial-gradient(60% 42% at 50% 0%, rgba(236, 178, 190, 0.14), transparent)` | `#9B445B` (Muted Rose Ink) / Dark `#E39DAE` | Relaxed, gentle unwind |
| **Night** (`21:00–04:59`) | Dark | `#0F141F` (Deep muted navy) + `#181A22` obsidian surfaces | `radial-gradient(60% 42% at 50% 0%, rgba(125, 167, 242, 0.08), transparent)` | `#7DA7F2` (Soft Moonlit Blue) | Comfortable low-glare contrast |

> **Rule:** Time-of-day washes use **pastel sRGB colors** and subtle shadows/refined borders, and remain strictly **ambient** without reducing readability. Never alter semantic status colors (`COMPLETED`, `URGENT`, `TASK_PURGE`) or drop text contrast below 4.5:1 (3:1 for UI controls). Users may pick **Automatic**, **User-Pinned**, or **Neutral (Off)**.

---

## 4. Typography System

* **Font Pairing (Apple-Inspired Restraint, Zero Generic AI Tell):**
  - `--font-sans`: `Plus Jakarta Sans` or `Inter` (`"Inter Variable", -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif` — note: **Devanagari fallback** `"Noto Sans Devanagari"` explicitly included in `--font-sans` stack so Hindi, Marathi, Hinglish, and Minglish render with matched x-height and baseline metrics!).
  - `--font-mono`: `"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace` — strictly restricted to keyboard shortcuts (`⌘K`), timestamps in trace inspectors, and version/ID tokens (never for decorative eyebrows).
* **Typographic Restraint Rules:**
  - Avoid heavy `700/800` weights in normal task lists (`400` regular, `500` medium for titles, `600` semibold only for primary section headers and CTA labels).
  - Never use ALL-CAPS tracked-out eyebrows above every section (`frontend-design` restraint principle).
  - Enforce `tabular-nums` (`font-variant-numeric: tabular-nums`) on due dates, counters, timers, and analytics figures.
  - Line length cap: `max-w-[68ch]` in expanded task descriptions and AI prose messages.

| Token | Size (`rem` / `px`) | Line Height | Weight | Letter Spacing | Usage |
|---|---|---|---|---|---|
| `--text-display` | `1.75rem` / `28px` | `1.22` (`34px`) | `600` | `-0.025em` | Dashboard greeting, empty workspace hero |
| `--text-title-lg` | `1.375rem` / `22px` | `1.27` (`28px`) | `600` | `-0.02em` | View headers (`Today`, `Inbox`, `Upcoming`) |
| `--text-title-md` | `1.0625rem` / `17px` | `1.35` (`23px`) | `600` | `-0.015em` | Expanded task card title, panel header |
| `--text-body` | `0.9375rem` / `15px` | `1.5` (`22.5px`) | `400` / `500` | `-0.005em` | Task row title (`500`), chat prose (`400`), descriptions |
| `--text-body-sm` | `0.8125rem` / `13px` | `1.45` (`19px`) | `400` / `500` | `0em` | Sidebar nav, metadata chips, tool execution summaries |
| `--text-caption` | `0.75rem` / `12px` | `1.35` (`16px`) | `500` | `0.005em` | Due date labels, keyboard hint badges, char counters |
| `--text-micro` | `0.6875rem` / `11px` | `1.25` (`14px`) | `500` | `0.01em` | Status badge micro-labels, trace timestamps |

---

## 5. Spacing, Geometry, Borders, Shadows & Elevation

### 5.1 Spacing Scale (4px Base Grid)
`--space-0` (`0px`), `--space-0.5` (`2px`), `--space-1` (`4px`), `--space-1.5` (`6px`), `--space-2` (`8px`), `--space-3` (`12px`), `--space-4` (`16px`), `--space-5` (`20px`), `--space-6` (`24px`), `--space-8` (`32px`), `--space-10` (`40px`), `--space-12` (`48px`), `--space-16` (`64px`).

* **Density Multipliers (Adaptive Information Density):**
  - **Comfortable (Default):** Task row vertical padding `10px` (`min-height: 44px`), card padding `16px–20px`, section gap `24px`.
  - **Compact (Power User / Desktop):** Task row vertical padding `6px` (`min-height: 36px` on pointer-fine desktop; touch devices always retain `>= 44px` hit target), card padding `12px–16px`, section gap `16px`.

### 5.2 Border Radius Scale (Disciplined, No Excessive Rounding)
| Token | Value | Usage |
|---|---|---|
| `--radius-xs` | `4px` | Keyboard shortcut keycaps (`⌘K`), small checkboxes |
| `--radius-sm` | `6px` | Priority/status badges, inline code, compact icon buttons |
| `--radius-md` | `8px` | Standard buttons, inputs, sidebar nav items, dropdown items |
| `--radius-lg` | `12px` | Task cards, tool execution cards, confirmation cards, toast notifications |
| `--radius-xl` | `16px` | Command bar (`⌘K`), modals/dialogs, floating assistant sheet |
| `--radius-full` | `9999px` | Circular task completion rings, voice mic FAB, avatar/status dots |

### 5.3 Borders, Shadows & Spatial Elevation (Controlled Depth)

In Light mode, depth relies primarily on **1px warm hairline borders (`--border-hairline`) + ultra-subtle directional ambient shadows**. In Dark mode, elevation uses **subtle surface luminance stepping (`Obsidian-950 → 900 → 850`) + crisp top-edge 1px highlight (`rgba(255,255,255,0.06)`)** instead of heavy drop shadows.

| Elevation Level | Token | Light Shadow | Dark Surface & Border | Usage |
|---|---|---|---|---|
| **E0 — Canvas** | `--elev-0` | `none` | `--raw-obsidian-950`, no border | Main viewport background |
| **E1 — Surface** | `--elev-1` | `0 1px 2px rgba(28, 27, 24, 0.04)` | `--raw-obsidian-900`, `1px solid var(--border-hairline)` | Task cards, dashboard widgets, sidebar |
| **E2 — Raised / Docked** | `--elev-2` | `0 4px 12px -2px rgba(28, 27, 24, 0.07), 0 1px 3px rgba(28, 27, 24, 0.04)` | `--raw-obsidian-850`, `1px solid rgba(255,255,255,0.08)` | Expanded task card, mobile floating nav, floating assistant pill |
| **E3 — Overlay / Command** | `--elev-3` | `0 16px 36px -6px rgba(28, 27, 24, 0.12), 0 2px 8px rgba(28, 27, 24, 0.05)` | `#242420`, `1px solid rgba(255,255,255,0.11)` | Command bar (`⌘K`), modal dialogs, confirmation sheets, popovers |

---

## 6. Iconography (`lucide-react`)

* **Library:** `lucide-react` (approved in `PRD.md` §9; tree-shaken ES imports only).
* **Stroke & Sizing Rules:**
  - Standard stroke width: `1.75px` (`strokeWidth={1.75}`) at `16px–20px`; `1.5px` at `>= 24px` empty-state icons.
  - Icon sizes inside `shadcn/ui` buttons/inputs obey `data-icon="inline-start" | "inline-end"` without manual sizing overrides.
  - **Task Status Glyphs (Things 3 / Linear Hybrid):**
    - `TODO`: Crisp `18px` hollow circle (`border-1.5` in `--border-strong`).
    - `IN_PROGRESS`: Half-filled / arc-progress circle in `--raw-cobalt-600` (`400` dark).
    - `BLOCKED`: Octagon/pause-dot circle in `--raw-crimson-600` (`400` dark).
    - `COMPLETED`: Filled `--raw-sage-600` (`400` dark) circle with crisp white `Check` (`12px`).
    - `TRASH` (`deletedAt !== null`): Dashed circle + `Trash2` muted badge.
  - **Priority Indicators:** Restrained 3-bar/flag glyph (`LOW` muted stone, `MEDIUM` subtle slate, `HIGH` amber, `URGENT` crimson `!`). Never use flashing animations.

---

## 7. Requirement Traceability & Decision Alignment

| Requirement / Decision ID | Coverage in `MDS-V2` | Status |
|---|---|---|
| `PRD.md` §8.1, §9 / `NFR-UX-001` | Warm Apple minimalism, anti-AI-slop rules, Tailwind + `shadcn/ui` CSS tokens, `lucide-react` | Preserved |
| `OD-002` (`TODO`/`IN_PROGRESS`/`BLOCKED`/`COMPLETED`), `OD-004` (`LOW`–`URGENT`) | Dedicated semantic tokens and status/priority glyphs | Aligned to P0 Domain |
| `NFR-A11Y-001` / `OD-027` | WCAG 2.2 AA contrast ratios (`>= 4.5:1` / `>= 3:1`), Devanagari font fallback | Proposed (`OD-027` OPEN) |
| `OD-025` (Hard Gate) | Complete color, typography, spacing, radius, elevation, and theme tokens | **Pending PO Approval** |

---

## 8. Conflicts, Open Decisions & Acceptance Criteria

* **Conflicts & Reconciliations (Full `CF-01`–`CF-08` Register in [OD-025_DESIGN_APPROVAL_CHECKLIST.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/OD-025_DESIGN_APPROVAL_CHECKLIST.md)):**
  1. **`CF-01` (Official Product Name — PO Decision: `Karya`):** Reconciled display identity to **Karya** (`--karya-*` / semantic token prefixes); stale `"Nudge"` in `src/agent/agents/agent-registry.ts` line 7 is scheduled for replacement with `"Karya"` in **Phase 3C** (`EXEC-03`). Unapproved tagline *"Turn intention into action."* **must not be introduced**.
  2. **`CF-02` (`SWR` — PO Decision: Approved for Client Fetching):** `swr@2.5.1` (`>= React 16.11..19`) is reconciled for Phase 3A/3B install after `CF-07` check.
  3. **`CF-07` (Dependency Compatibility Audit — Mandatory Pre-Install):** Audited in [PHASE_3_DEPENDENCY_COMPATIBILITY_REPORT.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/PHASE_3_DEPENDENCY_COMPATIBILITY_REPORT.md); no packages installed yet.
* **Proposed Dependencies (Not Installed):** Next.js `16.5.1` + React `19.3.1` *(installed)*; Tailwind CSS `4.3.5`, `shadcn/ui`, `lucide-react@1.94.0`, `swr@2.5.1` *(awaiting formal Phase 3.0 entry-gate sign-off)*. `OD-025`, `OD-026`, `OD-027`, and `OD-010` remain awaiting formal closure.
* **Acceptance Criteria for `MDS-V2`:**
  1. Every token resolves cleanly in both Light and Dark polarities across all 4 Time-of-Day ambient themes without dropping contrast below `4.5:1` (text) or `3:1` (UI graphics).
  2. Zero forbidden AI visual patterns appear in token or surface definitions.
  3. All P0 task statuses (`TODO`, `IN_PROGRESS`, `BLOCKED`, `COMPLETED`), priorities (`LOW`–`URGENT`), Trash, and confirmation danger states (`TASK_DELETE`, `TASK_PURGE`) have distinct, accessible semantic mappings.
