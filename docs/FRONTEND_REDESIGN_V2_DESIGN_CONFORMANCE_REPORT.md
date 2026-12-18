# KARYA — FRONTEND REDESIGN V2 DESIGN CONFORMANCE REPORT (BASELINE AUDIT)

**Document Status:** Baseline Audit Complete — Awaiting Implementation Plan Approval  
**Date:** 2026-12-18  
**References Audited:**
1. **Uizard Productivity Application Screenshots** (10 screens: `Today (Default)`, `Today Collapsed`, `Edit Existing Task`, `Calendar (Month)`, `Calendar (Week)`, `Calendar (Day)`, `Sticky Wall`, `Upcoming`, `Create New List`, `Work`)
2. **Approved Karya Interactive Prototype** (`karya_interactive_preview.html`)

---

## 1. Visual & Structural Audit Against Primary References

| Design Dimension | Reference Specification (Uizard + Prototype) | Current Codebase (`Phase 3` V1) | Conformance Gap & V2 Action |
|---|---|---|---|
| **Overall Aesthetic & Palette** | Crisp white `#ffffff` canvas, `#fafbfc` sidebar, `#eceef1` hairline borders, `#25282e` charcoal ink, restrained pastel accents (cyan `#dff2fb`, coral `#ffe5df`, yellow `#fff1c9`, peach `#f6e9df`, lavender `#eee9ff`, green `#e4f2e8`). | Warm stone `#f7f6f2` / obsidian `#111110` dark mode, cobalt `#2454a6` primary, 4 time-of-day ambient washes, WebGL Three.js horizon canvas. | **Total Replacement.** Replace `globals.css` tokens and remove Three.js/time-of-day ambient washes. |
| **Default Landing (`/`)** | `Today` view (`Today [5]`, `+ Add New Task`, clean task rows). | `DashboardOverview` with KPI cards, overdue alert blocks, and multi-widget summary. | **Total Replacement.** Replace `/` with `Today` view matching Uizard `Today (Default)` and prototype. |
| **Sidebar & Navigation** | `240px` `#fafbfc` sidebar (`Menu`, `Search`, `TASKS`: Upcoming/Today/Calendar/Sticky Wall, `LISTS`: Personal/Work/List 1/+ Add New List with 8 swatches, `TAGS`: Tag 1/Tag 2/+ Add Tag, bottom `Settings`/`Sign out`). | `248px` sidebar with Dashboard/Inbox/Today/Upcoming/All Tasks/Timeline/Completed/Trash; no Lists, Tags, Calendar, or Sticky Wall. | **Total Replacement.** Rebuild sidebar with Uizard sections + seamless access to Inbox, All Tasks, Timeline, Completed, Trash (via workspace/Push-Back Menu). |
| **Morph Navigation** | Smooth `240px` <-> `72px` (`.side.slim`) collapse/expand (`transition: .35s`), fluid active pill (`#e8f3f8`), workspace adapts naturally. | Basic `w-[248px]` / `w-[68px]` toggle without fluid active-indicator morphing. | **New Implementation.** Implement smooth Morph Navigation with `prefers-reduced-motion` support. |
| **Push-Back Menu** | `☰` button translates `.app` (`translateX(290px) scale(.91)`, `border-radius: 22px`, `cubic-bezier(.2,.85,.2,1)`) to reveal `#25282e` `.back` navigation layer underneath. | Not present (uses standard mobile `<Dialog>` drawer). | **New Implementation.** Build Push-Back Menu in `KaryaAppShell` for desktop & tablet/mobile. |
| **Task Row & List** | `52px` row height, circular/rounded check, task title, `>` chevron, compact metadata (`date`, `N Subtasks`, pastel list/tag pill). | Card-like rows with priority/status badges and inline accordion expansion (`ExpandedTaskCard`). | **Total Replacement.** Replace with `52px` minimalist rows + `+ Add New Task` row. |
| **Contextual Task Panel** | `300px` right-side panel (`Task:`, `×`, title, Description, List, Due date, Tags, Subtasks `+ Add New Subtask`, `Delete Task`, yellow `Save changes`). | Inline `ExpandedTaskCard` inside the task list; no right-side contextual panel. | **Total Replacement.** Build `TaskDetailPanel` (`300px` desktop inline, slide-over on `< 600px`). |
| **Upcoming View** | `Upcoming [12]`: `Today` full-width card on top, `Tomorrow` and `This Week` 2-column cards below, each with `+ Add New Task`. | Flat grouped list. | **Total Replacement.** Build Uizard 1+2 card grid layout for `/upcoming`. |
| **Calendar View** | `Day | Week | Month` segmented pill, `< >` navigation, `Add Event`, pastel event blocks, current-time horizontal indicator line with dot. | Not present (only read-only `TimelineReadView`). | **New Implementation.** Build `/calendar` with Day/Week/Month views backed by `Task` timestamps. |
| **Sticky Wall View** | 3-column desktop / 2-column mobile pastel sticky note cards + `+` add-note card. | Not present. | **New Implementation.** Build `/sticky-wall` with pastel notes & "Turn into task" action. |
| **Mode Selector & Assistant** | Top-bar `Traditional | Split | Agentic` segmented pill + floating `✳ Ask Karya` pill (`bottom: 23px; right: 28px`). | `ModeToggle` + `FloatingAssistant` + `⌘K` Command Bar in stone/cobalt styling. | **Visual Replacement.** Rebuild in V2 `#25282e` / `#f2f3f5` minimalist styling while preserving all 3 modes & 8 agents. |

---

## 2. Dedicated Design Excellence Review (Planning-Only)

This review evaluates the V2 Redesign Plan against **all six installed Antigravity frontend skills**, strictly bound to the Uizard screenshots and `karya_interactive_preview.html` without inventing an alternative visual direction.

### 2.1 Skills Invoked & Measurable Specification Refinements

| # | Skill Invoked | Skill Instructions Read | Measurable Refinements Applied to V2 Spec |
|---|---|---|---|
| 1 | **UI/UX Pro Max** (`ui-ux-pro-max`) | `SKILL.md` (Query Contract, `--design-system` / `--domain ux` / `--stack` rules) | Enforced outcome-first UX rules: `focus not obscured` when `TaskDetailPanel` or `Ask Karya` opens, `orphan heading line balance` (`text-wrap: balance`) on page titles, and `nowrap` / `min-w-0` truncation on compact tag/list chips. |
| 2 | **Anthropic Frontend Design** (`frontend-design`) | `SKILL.md` (Subject-matter grounding, anti-AI-slop rules, writing in design) | Eliminated generic SaaS card-grid clutter, tracked-out ALL-CAPS eyebrows, and glowing-orb tropes; enforced active-voice copy (`"Save changes"`, `"Saving…"`, `"Delete Task"`), sentence-case labels, and actionable empty states. |
| 3 | **Impeccable** (`impeccable`) | `SKILL.md` (`Operate` mode precision/restraint, `Brief wins` rule, `Redesign replaces`) | Scoped all productivity views to **Operate** mode (scanability, consistency, zero decorative bloat); enforced full visual replacement of legacy stone/obsidian/Three.js UI with zero split-the-difference polish. |
| 4 | **shadcn/ui** (`shadcn`) | `SKILL.md` (Critical Rules: `gap-*`, `size-*`, `truncate`, `data-icon`, `DialogTitle`, `FieldGroup`) | Standardized layout spacing on `flex`/`gap-*` (banning `space-x-*`/`space-y-*`), `size-*` for square icons/avatars, `data-icon` on button icons, `DialogTitle`/`SheetTitle` on all overlays, and semantic token aliases (no manual `dark:` overrides). |
| 5 | **Web Accessibility** (`accessibility`) | `SKILL.md` (POUR, WCAG 2.2 AA contrast `4.5:1` / `3:1`, accessible names, keyboard) | Flagged prototype `#999`/`#a0a5ac` muted text contrast risk (`~2.5:1` on `#ffffff`); refined readable metadata token to `#5f656e` (`>= 5.7:1` on `#ffffff`) while preserving visual lightness on non-text hairlines (`#eceef1`). Enforced `>= 44×44px` touch targets on `17px` task checkboxes. |
| 6 | **Vercel Web Design Guidelines** (`web-design-guidelines`) | `SKILL.md` + `references/command.md` (Accessibility, Focus, Forms, Animation, Typography, Touch) | Enforced explicit CSS transition properties (banning `transition: all`), `tabular-nums` on task counts/dates/calendar hours, `overscroll-behavior: contain` on drawers/panels, `touch-action: manipulation`, and `min-w-0` + `truncate` on flex rows. |

---

### 2.2 Design System Engineering (Refined V2 Tokens)

- **Surfaces & Borders:**
  - `--bg-canvas`: `#ffffff` (main workspace)
  - `--bg-sidebar`: `#fafbfc` (persistent left sidebar)
  - `--bg-subtle`: `#f2f3f5` (mode segmented track, hover/active pills)
  - `--bg-pushback`: `#25282e` (Push-Back Menu underlay)
  - `--border-hairline`: `#eceef1` (`1px` structural dividers, topbar/sidebar/row/calendar grid borders)
- **Typography & Contrast (`WCAG 2.2 AA` Safe):**
  - `--fg-primary`: `#25282e` / `#292c31` (headings, task titles, primary buttons)
  - `--fg-secondary`: `#525860` (sidebar links, panel labels — `>= 7.0:1` on `#fafbfc`)
  - `--fg-muted`: `#5f656e` (metadata, timestamps, placeholders — `>= 5.7:1` on `#ffffff`, preventing prototype `#999` contrast failure)
  - **Type Scale:** Page title `29px` (`letter-spacing: -0.03em`, `font-weight: 700`, `text-wrap: balance`); section header `12px` (`font-weight: 700`); task row title `13px–14px`; metadata/tags `10px–11px` with `font-variant-numeric: tabular-nums`.
- **Pastel Category & Tag Accents (Meaningful Use Only):**
  - Cyan `#dff2fb` / `#3d5a68` | Coral `#ffe5df` / `#854d42` | Yellow `#fff1c9` / `#786028` | Peach `#f6e9df` / `#7a5540` | Lavender `#eee9ff` / `#554982` | Green `#e4f2e8` / `#3b6147` | Save CTA `#facc15` (`#1f2328` text, `>= 11:1` contrast).

---

### 2.3 Micro-Interaction, Motion & Heuristic Evaluation

1. **Morph Navigation (`Sidebar` `240px` <-> `72px`):**
   - **Transition:** Explicit `transition: width 350ms cubic-bezier(0.2, 0.85, 0.2, 1)` (no `transition: all`).
   - **Active Indicator:** Smooth pill highlight (`#e8f3f8` background, `#263c48` text) that remains aligned in both expanded and slim (`72px`) icon-only states, with `aria-label` tooltips on collapsed items.
2. **Push-Back Menu (`☰` Toggle):**
   - **Physics:** Desktop `transform: translateX(290px) scale(0.91); border-radius: 22px`; Tablet (`<= 850px`) `translateX(210px) scale(0.92)` using `620ms cubic-bezier(0.2, 0.85, 0.2, 1)` (GPU-composited `transform` + `border-radius` only).
   - **Accessibility & Interruptibility:** Mid-animation clicks reverse cleanly; `Escape` closes the menu; backgrounded `.app` receives `inert` and `aria-hidden="true"` while pushed; `prefers-reduced-motion: reduce` swaps cleanly without scale/translation motion.
3. **Contextual Task Editing (`TaskDetailPanel`):**
   - **Layout:** `300px` right-side panel on desktop (`260px` on tablet `<= 850px`; `85%` slide-over sheet with `overscroll-behavior: contain` on mobile `<= 600px`).
   - **Ergonomics:** Clicking a task row opens the panel without leaving the current route; clicking the `17px` circular checkbox (`44×44px` hit target) toggles completion directly via `stopPropagation()`.
   - **Heuristics:** Unsaved edits in the panel prompt or preserve draft state safely; `Save changes` shows `"Saving…"` with `Spinner` + `disabled` during `PATCH`, and `409` optimistic concurrency conflicts surface an inline `Alert` with Refresh/Overwrite recovery.
4. **Responsive & Performance Guardrails:**
   - **Breakpoints:** Desktop (`>= 1024px` persistent sidebar + inline panel), Tablet (`601–1023px` auto-slim `72px` sidebar + Push-Back Menu), Mobile (`<= 600px` compact `62px` rail or Push-Back Menu, `env(safe-area-inset-*)`, `touch-action: manipulation`, `min-w-0` + `truncate` preventing horizontal overflow).
   - **Performance (`OD-027`):** Zero Three.js, zero Lenis, zero eager GSAP; CSS compositor animations + `LazyMotion` keep initial JS well within `<= 110 KB` app+vendor / `<= 280 KB` total gzip.

---

## 3. Incremental Conformance Verification Log

- **`WP-R2` (PO Accepted):** Verified `globals.css` V2 pastel tokens, `KaryaAppShell` Push-Back Menu (full frame visible inside viewport), Morph Navigation (`240px` <-> `72px`) with hover/focus tooltips, mobile `390px` layout (`0` overflow), and `0` Axe WCAG 2.2 AA violations.
- **`WP-R3` (PO Accepted):** Verified `Today`, `Inbox`, `Upcoming` (`1+2` grid), `All Tasks`, `Completed`, `Trash`, `Timeline`, `52px` `TaskRow`s, and `300px` `TaskDetailPanel` (`md:mb-14` clearance above `Ask Karya`); `0` Axe WCAG 2.2 AA violations (`nested-interactive` and unselected tag contrast remediated).
- **`WP-R4` (PO Accepted):** Verified `Calendar` (`Day | Week | Month`), `Lists` (`/lists/[listId]`), `Tags` (`+ Add Tag`), and `Sticky Wall` (`/sticky-wall`) across Desktop (`1440×900`), Tablet (`768×1024`), and Mobile (`390×844`) with `0` Axe WCAG 2.2 AA violations (`target-size` remediated) and `0` mobile overflow.
- **`WP-R5`–`WP-R8` (Awaiting PO Acceptance):** Verified Hybrid/Agentic V2 UI (`Traditional | Split | Agentic`, `Ask Karya`, 8 Specialist Agents, shared `ConversationSessionProvider`), Voice V2 UI (`volume`, `voiceName`, playback progressbar, `/settings` consolidation), 12-route responsive/motion/Axe sweep (`0` violations, `0` overflow), `npm run check` (`56/56` files, `225/225` tests), `npx next build --webpack` (`20/20` routes, `72.4 KB` app+vendor / `242.5 KB` total on `/`), and `npx playwright test` (`15/15` across Chromium/WebKit/Firefox).
