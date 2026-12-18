# Animation and Motion Specification — Karya

- **Document ID:** `AMS-V1`
- **Version:** `1.1.0-draft` (Reconciled for Karya PO Decisions `CF-05` Lenis, `CF-06` Selective Three.js, `CF-07` Compatibility; pending formal Entry-Gate Sign-Off)
- **Status:** **PROPOSED FOR FORMAL `OD-025` APPROVAL — NO LIBRARIES INSTALLED & NO FRONTEND IMPLEMENTATION AUTHORIZED**
- **Project:** **Karya** *(official product name per PO decision `CF-01`; previous working name: TO-DO (SHREYZ))*
- **Last Updated:** 2026-12-17
- **Cross-References:**
  - [MASTER_DESIGN_SYSTEM_V2.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/MASTER_DESIGN_SYSTEM_V2.md) (`MDS-V2`)
  - [FRONTEND_EXPERIENCE_SPECIFICATION.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/FRONTEND_EXPERIENCE_SPECIFICATION.md) (`FES-V1`)
  - [FRONTEND_SKILLS_AND_TOOLING_REGISTER.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/FRONTEND_SKILLS_AND_TOOLING_REGISTER.md) (`FSTR-V1`)
  - [OD-025_DESIGN_APPROVAL_CHECKLIST.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/OD-025_DESIGN_APPROVAL_CHECKLIST.md) (`OD025-CHK`)
  - [PRD.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/PRD.md) §8.3–§8.4 | [SRS.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/docs/SRS.md) `FR-STREAM-006`, `NFR-A11Y-001`

---

## 1. Version History & Motion Philosophy

| Version | Date | Author | Summary | Approval Status |
|---|---|---|---|---|
| `1.0.0-draft` | 2026-12-17 | Design & Architecture Lead | Full evaluation of 6 motion libraries with trade-offs, proposed non-overlapping stack, 12 motion patterns (including macOS-Dock expansion language), and streaming/audio isolation contract | Superseded by `1.0.1-draft` |
| `1.0.1-draft` | 2026-12-17 | Design & Architecture Lead | Reconciled library classification terms (`Proposed`, `Recommended`, `Conditional — Recommended Omission`, `Rejected/Deferred`) and added explicit `CF-07` React `19.3.1`/TS `6.0.3` pre-install compatibility gate | Superseded by `1.1.0-draft` |
| `1.1.0-draft` | 2026-12-17 | Design & Architecture Lead | Reconciled PO decisions `CF-05` (**Lenis** included with strict anti-hijack/nested-scroll guards), `CF-06` (**selective, lazy-loaded Three.js** 3D elements), and `CF-07` (`npm view` compatibility audit); retained `OD-025` awaiting formal sign-off | **Pending Formal PO Sign-Off (`OD-025` Not Yet Closed)** |

### 1.1 Core Motion Principles (`PRD.md` §8.3–8.4)
- **Fluid Dock-Like Spatial Expansion:** Small triggers (Floating Assistant pill, Command Bar trigger, Task Row, Agent Activity chip) expand organically into full surfaces via spring-like curves (`CustomEase`) with **zero cartoonish overshoot or bounce**.
- **Purpose Over Decoration:** Every animation answers a user intent (opening, confirming, completing, reordering) or provides calm ambient context. No scattered section fade-ups on every scroll.
- **Single-Owner DOM Rule:** Never allow GSAP, Framer Motion, and CSS transitions to animate the same CSS property (`transform`, `opacity`, `width`, `height`) on the same DOM element simultaneously.
- **Zero-Delay Streaming Guarantee (`FR-STREAM-006`):** LLM text tokens and TTS/voice controls render immediately on the React render path; motion operates only on outer container shells or settled milestones.

---

## 2. Candidate Library Evaluation & Trade-Off Analysis

No motion packages are currently installed in [package.json](file:///Users/apple/Documents/Projects/TO-DO_Agent/package.json). Below is the formal trade-off evaluation of all 6 candidate technologies listed for Phase 3:

| Candidate | Approx. Gzip Bundle | Primary Strength | Key Trade-Offs & Risks | Proposed Verdict |
|---|---:|---|---|---|
| **1. `GSAP` (`gsap` + `CustomEase`)** | `~24–28 KB` | Deterministic timeline orchestration, `CustomEase` Apple-like deceleration curves, GPU-composited transforms, imperative control via `@gsap/react` (`useGSAP`) | Imperative cleanup required in React 19 StrictMode; verify React `19.3.1`/TS `6.0.3` peer compatibility (`CF-07`) and exact GSAP license terms at install | **PROPOSED (Selective Use)** — Core + `CustomEase` for Dock expansion timelines & multi-step panel choreography |
| **2. `GSAP ScrollTrigger`** | `~10 KB` *(plugin)* | Precise scroll-linked pinning, header compression, and scrubbed dashboard parallax | Overuse in a productivity app creates scroll fatigue and layout thrashing inside virtualized task lists or dynamic chat scrollers | **CONDITIONAL (Restrained)** — Permitted only on static Dashboard header/overview containers; **strictly forbidden** inside Task Lists and Chat `MessageScroller` |
| **3. `GSAP Flip`** | `~6 KB` *(plugin)* | Unmatched FLIP (First-Last-Invert-Play) geometry morphing across arbitrary DOM reparenting (Task Row → Expanded Card, Floating Pill → Split Dock, List ↔ Kanban) | Calls `getBoundingClientRect()` on state change; **must never run during active LLM streaming or 60fps typing** | **PROPOSED (Selective Use)** — Exclusive owner of macro layout-morph transitions (`Flip.from`) when not streaming |
| **4. `Framer Motion` (`motion/react`)** | `~32–38 KB` *(or `~18 KB` w/ `LazyMotion`)* | Declarative React 19 micro-interactions (`whileTap`, `AnimatePresence` exit transitions for modals/toasts/tool cards, gesture drag for mobile sheets) | Significant bundle overlap if paired unrestrainedly with GSAP; requires React `19.3.1` + TS `6.0.3` compatibility verification (`CF-07`) using `LazyMotion` + `domAnimation` | **PROPOSED (Component Interactions — `LazyMotion`)** — Exclusive owner of component micro-interactions, mount/unmount exits, and mobile touch gestures |
| **5. `Lenis`** (`lenis@1.3.31`) | `~4–6 KB` | Silky momentum wheel smoothing on desktop outer scroll surfaces | Hijacking native scroll inside **chat `MessageScroller`**, **nested drawers**, or **mobile touch viewports** breaks native momentum, `scrollIntoView`, iOS rubber-banding, and upward-scroll auto-pause detection | **PO-APPROVED DIRECTION (`CF-05` — Scoped)** — Use controlled smooth scrolling on desktop outer shell only; `syncTouch: false` on mobile, `data-lenis-prevent` on all chat/task/drawer scrollers, and instant bypass under `prefers-reduced-motion` |
| **6. `Three.js`** (`three@0.187.0` + `@types/three@0.187.0`) | `~150–170 KB+` *(excluded from initial route via `next/dynamic`)* | Selective restrained 3D ambient/spatial canvas (e.g., calm architectural horizon/voice spatial field) | Heavy bundle weight & WebGL GPU cost; must **never** render glowing AI orbs, neon meshes, or decorative AI slop (`PRD.md` §5/§8.1) | **PO-APPROVED DIRECTION (`CF-06` — Selective & Lazy-Loaded)** — Strictly dynamic-imported (`ssr: false`), excluded from initial route `<= 160 KB` bundle and non-3D routes, low-power WebGL fallback, disabled on `prefers-reduced-motion` |

### 2.1 Non-Overlapping Responsibility Matrix (Reconciled Stack)

| Layer | Exclusive Owner & Status | Target Surfaces | Forbidden Surfaces |
|---|---|---|---|
| **Native CSS Transitions (`120–180ms`)** | **Baseline** — Tailwind / Native CSS | Hover states, focus rings, button press opacity, checkbox stroke fill, color/theme polarity transitions | Complex multi-step timelines or layout reparenting |
| **Framer Motion (`LazyMotion`, `15.0.3`)** | **Reconciled** — `motion/react` | Toasts, dropdown/popover enter-exit, `AnimatePresence` for Tool Lifecycle cards & Confirmation cards, mobile drawer swipe gestures, list item insert/remove | Outer workspace shell Flip morphs, scroll-linked scrubbing |
| **GSAP (`3.15.1`) + `CustomEase` + `Flip`** | **Reconciled** — `@gsap/react` (`2.1.2`, `useGSAP`) | macOS-Dock surface expansions (Floating Assistant Pill → Drawer, `⌘K` Command Bar expansion, Task Row → Expanded Card, Mode Switch `Traditional ↔ Split ↔ Agentic`) | Inside live streaming message text containers; never per-token |
| **GSAP `ScrollTrigger`** | **Scoped** — Desktop Dashboard Wrapper | Desktop Dashboard overview gentle header collapse / `8–12px` ambient wash micro-parallax only | **Never** on mobile touch, task list scrollers, `MessageScroller`, or task text |
| **Lenis (`1.3.31`)** | **PO-Approved (`CF-05`) — Scoped** | Desktop outer window/dashboard shell (`smoothWheel: true`, `syncTouch: false`) | **Never** on mobile touch, nested scroll areas, task lists, or `MessageScroller` (`data-lenis-prevent`) |
| **Three.js (`0.187.0`)** | **PO-Approved (`CF-06`) — Selective Lazy-Loaded** | Optional Dashboard ambient spatial backdrop or isolated voice acoustic surface via `next/dynamic` (`ssr: false`) | **Never** eagerly bundled in initial route (`<= 160 KB`), never on every route, never glowing AI orbs/neon |

---

## 3. Motion Curves, Timing & `CustomEase` Tokens

All curves avoid elastic/bouncy overshoot to match Apple/macOS minimalism:

| Token | Curve / `CustomEase` Definition | Duration | Intended Use |
|---|---|---|---|
| `--ease-dock-expand` | `CustomEase("dockExpand", "M0,0 C0.18,0.88 0.22,1 1,1")` *(CSS approx: `cubic-bezier(0.18, 0.88, 0.22, 1)`)* | `320ms – 380ms` | Floating Assistant → Drawer, `⌘K` Command Bar expansion, Task Row → Card |
| `--ease-dock-collapse` | `cubic-bezier(0.32, 0, 0.67, 0.15)` → `cubic-bezier(0.22, 1, 0.36, 1)` (`power3.inOut`) | `220ms – 260ms` | Collapsing panels/sheets smoothly back to origin pill/row |
| `--ease-micro` | `cubic-bezier(0.2, 0, 0, 1)` | `120ms – 160ms` | Button tap (`scale(0.98)`), toggle thumb slide, checkbox fill |
| `--ease-spring-ui` | Framer spring `{ type: "spring", stiffness: 420, damping: 34, mass: 0.9 }` | Physics (~`240ms`) | Mobile bottom-sheet drag release, swipe-to-complete snap, toast stack |
| `--ease-ambient` | `ease-in-out` | `800ms` | Time-of-day ambient wash transitions (`Morning → Afternoon → Evening → Night`) |

---

## 4. Detailed Motion Catalogue (All 12 Required Categories)

1. **Micro-Interactions:**
   - *Task Completion:* Circular checkbox scales `1 → 0.92 → 1.04 → 1` (`160ms`), SVG checkmark draws via `stroke-dashoffset` (`140ms`), title softly transitions to muted strikethrough (`180ms`) before optional list filter exit.
   - *Priority & Status Badges:* `140ms` crossfade/scale (`0.96 → 1`) on change; zero flash/pulse.
   - *Buttons & Nav Pills:* `scale(0.98)` on active press (`100ms`), crisp `150ms` background tint transition.
2. **Page Transitions:**
   - Route/view switches (`Inbox ↔ Today ↔ Upcoming ↔ Dashboard`) use a restrained **`160ms` vertical `6px` + opacity fade** (`AnimatePresence mode="wait"` omitted so new view mounts immediately without blocking navigation; incoming view animates `opacity: 0 → 1, y: 6 → 0`).
3. **Scroll-Triggered Animation (`ScrollTrigger`):**
   - Strictly limited to the **Dashboard overview**: as the user scrolls past the greeting header, the greeting condenses smoothly into the sticky toolbar (`opacity` + `translateY`, scrubbed `0 → 80px` scroll). Zero reveal-on-scroll gymnastics on task rows.
4. **Full-Page Scrolling Experience (`Lenis` `1.3.31` — PO-Approved `CF-05`, Strictly Scoped):**
   - Active on desktop outer window/dashboard scroll (`lerp: 0.12`, `smoothWheel: true`, `syncTouch: false`) with explicit `data-lenis-prevent` on every nested scroll container (task lists, Timeline pane, drawers, and `MessageScroller`). Automatically bypassed under `prefers-reduced-motion: reduce`, keyboard `PageDown`/focus jumps (`WCAG 2.4.11`), and mobile touch viewports so it never hijacks scroll or blocks upward-scroll auto-pause.
5. **Parallax:**
   - **Maximum `8–12px` subtle depth offset** on the Dashboard ambient radial header wash during desktop scroll (`transform: translate3d(0, y, 0)` only). Strictly zero parallax in task lists, forms, or chat workspaces.
6. **Velocity-Based Effects:**
   - Subtle header hairline shadow intensification proportional to scroll velocity/offset (`0 → 1` opacity on `--elev-1` bottom hairline) and gentle momentum decay on mobile swipe-to-complete. Never skew or stretch task typography based on scroll velocity.
7. **Layout Transitions (`GSAP Flip` — macOS-Dock Expansion Language):**
   - *Trigger → Surface:* Clicking the **Floating Assistant Pill** records `Flip.getState(pill)`, renders the expanded `400×520px` Assistant Drawer at its target bounds, and runs `Flip.from(state, { duration: 0.34, ease: "dockExpand", scale: true, fade: true })`.
   - *Mode Switch (`Traditional ↔ Split ↔ Agentic`):* `Flip.from` smoothly slides the Main Task Pane left while the Right Assistant Dock glides into its allocated grid track (`320ms`).
   - *Agent Activity Chip → Execution Drawer:* Tapping an inline `Task Agent · Step 2` chip expands the chip cleanly into the full tool-trace card.
8. **Drag-and-Drop Feedback (Kanban & Timeline):**
   - *Pickup:* `scale(1.02)`, elevation step `E1 → E2`, subtle `1°` max tilt (never exaggerated), `cursor: grabbing`.
   - *Drop Target:* Highlighted `1px dashed var(--accent-primary)` insertion slot (`120ms` height open).
   - *Release:* Snaps into slot (`200ms` `--ease-dock-expand`). Every drag interaction provides an equivalent keyboard/menu action (`WCAG 2.5.7`).
9. **Shared-Element Transitions:**
   - **Task Row → Expanded Task Card:** Clicking a task row's title/expand button transitions the row container (`data-flip-id="task-<id>"`) into the Expanded Task Card (`300ms`), keeping title and status glyph visually anchored during expansion.
   - **Command Bar (`⌘K`) → Full Chat:** Clicking `Open in Workspace` morphs the expanded command input bar into the bottom composer of the Conversation Workspace.
10. **Ambient Animation & Selective 3D (`Three.js` — `CF-06`):**
    - Morning/Afternoon/Evening/Night radial canvas washes use pure CSS transitions (`800ms`) at zero JS cost.
    - Selective `Three.js` (`three@0.187.0` + `@types/three@0.187.0`) is strictly lazy-loaded (`next/dynamic`, `ssr: false`) on the Dashboard ambient horizon or isolated spatial voice wave, capped at low DPR (`<= 1.5`), paused when tab is hidden (`visibilitychange`), disabled under `prefers-reduced-motion`, and strictly forbidden from rendering glowing AI orbs or neon effects (`PRD.md` §8.1).
11. **Mobile-Specific Motion:**
    - **Bottom Sheets:** Touch-draggable handle (`drag="y"`, velocity threshold `> 400px/s` or `> 35%` height dismisses; rubber-band resistance upward).
    - **Swipe-to-Complete / Swipe-to-Trash:** Horizontal touch threshold (`72px`) reveals sage `Complete` (right) or crimson `Trash` (left) action with haptic tick at threshold crossing (if enabled) + keyboard/menu parity button.
    - **Floating Bottom Nav:** Translates `y: 0 → 100%` smoothly (`220ms`) on sustained downward scroll, returning immediately on upward scroll.
12. **Reduced-Motion Alternatives (`prefers-reduced-motion: reduce` + In-App Toggle):**
    - Disables `GSAP Flip` spatial travel, `ScrollTrigger` parallax, `Lenis` wheel interpolation, horizontal swipe bounces, and scale zooms.
    - Replaces transitions with crisp **`100ms–120ms` opacity crossfades** or instant `0ms` state updates.
    - Preserves functional progress indicators (e.g., static spinner/progress bar or subtle status text instead of spinning loops where appropriate).

---

## 5. Streaming Text & Audio Isolation Contract (`FR-STREAM-006`)

To guarantee responsive, unblocked AI streaming:
1. **No Per-Token Animation:** React renders incoming Vercel AI SDK `UIMessage` text chunks directly into the DOM as plain text/markdown nodes. **Never wrap tokens in `<motion.span>` or GSAP stagger timelines.**
2. **Container Motion Only Before/After Stream:**
   - The assistant message `Bubble` mounts cleanly (or completes its `240ms` Dock expansion *on submit*, while text tokens begin painting immediately inside the container even before expansion settles).
   - `Flip` layout transitions are **locked/suppressed (`isStreaming === true`)** on active chat containers so growing message height never triggers layout-inversion jumps.
3. **Scroll-Follow & Upward-Scroll Override (`PRD.md` §8.4):**
   - `MessageScroller` follows new chunks via native `scrollTop` inside a throttled `requestAnimationFrame` loop (not `Lenis`).
   - If the user scrolls upward (`scrollHeight - scrollTop - clientHeight > 48px`), auto-scroll pauses immediately and reveals a non-intrusive `Jump to latest` pill (`FES-V1` §3).
4. **Audio / TTS Isolation:** Web Audio UI SFX and `SpeechSynthesis` playback run asynchronously outside React render cycles and never gate text rendering or button responsiveness.

---

## 6. Requirement Traceability, Conflicts & Acceptance Criteria

| ID | Coverage | Status |
|---|---|---|
| `PRD.md` §8.3–§8.5 | macOS-Dock expansion language, 5+ approved motion tools evaluated, 12 motion patterns | Proposed (`OD-025`) |
| `FR-STREAM-006`, `NFR-STREAM-001` | §5 Streaming text/audio isolation & upward-scroll auto-pause | Enforced in Spec |
| `NFR-A11Y-001`, `WCAG 2.2` `2.3.3` / `2.5.7` | §4.12 Reduced-motion alternatives + keyboard alternatives for Drag/Drop | Enforced in Spec |

* **Reconciled Decisions (`CF-05`, `CF-06`, `CF-07`):**
  1. **`CF-05` (`Lenis` Smooth Scroll — PO Decision: Included, Scoped):** `lenis@1.3.31` approved for controlled desktop outer smooth scrolling with strict `data-lenis-prevent` on nested/chat scrollers and `syncTouch: false` on mobile.
  2. **`CF-06` (`Three.js` — PO Decision: Selective & Lazy-Loaded):** `three@0.187.0` + `@types/three@0.187.0` approved selectively; must stay lazy-loaded (`next/dynamic`, `ssr: false`), performance-conscious, off initial route `<= 160 KB` budget, and free of glowing AI-slop visuals.
  3. **`CF-07` (Compatibility Audit):** Audited in [PHASE_3_DEPENDENCY_COMPATIBILITY_REPORT.md](file:///Users/apple/Documents/Projects/TO-DO_Agent/PHASE_3_DEPENDENCY_COMPATIBILITY_REPORT.md) against `react@19.3.1`, `next@16.5.1`, and `typescript@6.0.3`.
* **Proposed Dependencies (Not Installed):** `@gsap/react@2.1.2`, `gsap@3.15.1` (`Flip`, `CustomEase`, `ScrollTrigger`), `motion@15.0.3` (`LazyMotion`), `lenis@1.3.31`, `three@0.187.0` + `@types/three@0.187.0`. **Zero packages installed yet; `OD-025` awaiting formal Entry-Gate closure.**
* **Acceptance Criteria:**
  1. Single-DOM-owner rule prevents conflicting animations across CSS, Framer Motion, and GSAP.
  2. Streaming text latency (`TTFT` to first painted token) adds `0 ms` animation delay (`FR-STREAM-006`).
  3. `prefers-reduced-motion: reduce` disables all spatial/parallax/Lenis effects cleanly.
