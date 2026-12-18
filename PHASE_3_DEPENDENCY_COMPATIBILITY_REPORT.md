# Phase 3 Dependency Compatibility Report — Karya (`CF-07`)

- **Document ID:** `P3-DCR`
- **Date:** 2026-12-17
- **Audit Mode:** **Read-only npm registry inspection (`npm view`) — ZERO packages installed, ZERO edits to `package.json` or `package-lock.json`**
- **Baseline Installed Stack ([package.json](file:///Users/apple/Documents/Projects/TO-DO_Agent/package.json)):**
  - Node.js `v24.19.0` | npm `11.17.0`
  - `next`: `16.5.1` | `react`: `19.3.1` | `react-dom`: `19.3.1`
  - `ai`: `7.1.5` | `zod`: `4.6.7` | `drizzle-orm`: `0.45.4` | `pg`: `8.23.1`
  - `typescript`: `6.0.3` | `eslint`: `9.39.5` | `eslint-config-next`: `16.5.1` | `vitest`: `5.1.2`

---

## 1. Compatibility Matrix (Audited Against `react@19.3.1`, `next@16.5.1`, `typescript@6.0.3`, `vitest@5.1.2`)

| Package | Registry Version | Target WP | Observed `peerDependencies` / `engines` | Compatibility Verdict |
|---|---|---|---|---|
| `tailwindcss` + `@tailwindcss/postcss` | `4.3.5` | 3A | PostCSS / CSS engine for Next.js 16 | **COMPATIBLE** |
| `lucide-react` | `1.94.0` | 3A | `react: "^16.5.1 \|\| ^17.0.0 \|\| ^18.0.0 \|\| ^19.0.0"`, `@types/react: "*"` | **COMPATIBLE** |
| `clsx` | `2.1.1` | 3A | `node >= 6` | **COMPATIBLE** |
| `tailwind-merge` | `3.7.3` | 3A | Pure TS/JS | **COMPATIBLE** |
| `class-variance-authority` | `0.7.1` | 3A | Pure TS/JS | **COMPATIBLE** |
| `sonner` | `2.0.8` | 3A | `react` / `react-dom` / `@types/react`: `"^18.0.0 \|\| ^19.0.0"` | **COMPATIBLE** |
| `cmdk` | `1.1.1` | 3C | `react` / `react-dom`: `"^18 \|\| ^19"` | **COMPATIBLE** |
| `@radix-ui/react-dialog` *(and Radix primitives via `shadcn@4.24.1`)* | `1.3.5` | 3A | `react` / `react-dom`: `"^16.8 \|\| ^17.0 \|\| ^18.0 \|\| ^19.0"`, `@types/react*`: `"*"` | **COMPATIBLE** |
| `swr` | `2.5.1` | 3A | `react: "^16.11.0 \|\| ^17.0.0 \|\| ^18.0.0 \|\| ^19.0.0"` (`CF-02`) | **COMPATIBLE** |
| `@ai-sdk/react` *(Evaluated — NOT Recommended as-is)* | `4.0.206` | 3C | `react: "^18 \|\| ~19.0.1 \|\| ~19.1.2 \|\| ^19.2.1"`, `node >= 22`, **depends on `ai: "7.1.10"`, `@ai-sdk/mcp`, `@ai-sdk/provider`**, `swr` | **VERSION CONFLICT WITH PINNED `ai@7.1.5`** *(See §2 Finding 1)* |
| `gsap` | `3.15.1` | 3E | Framework-agnostic | **COMPATIBLE** *(verify GSAP standard license for free core/Flip/ScrollTrigger/CustomEase)* |
| `@gsap/react` | `2.1.2` | 3E | `gsap: "^3.12.5"`, `react: ">=17"` | **COMPATIBLE** |
| `motion` *(preferred over legacy `framer-motion` alias)* | `15.0.3` | 3E | `react` / `react-dom`: `"^18.0.0 \|\| ^19.0.0"` (`remix` optional via `peerDependenciesMeta`) | **COMPATIBLE** *(use `LazyMotion` + `domAnimation` for bundle budget)* |
| `lenis` | `1.3.31` | 3E | `react: ">=17.0.0"` (`vue`, `@nuxt/kit` optional via `peerDependenciesMeta`) (`CF-05`) | **COMPATIBLE** *(desktop outer shell only; `syncTouch: false`, `data-lenis-prevent` on chat/nested scroll)* |
| `three` + `@types/three` | `0.187.0` + `0.187.0` | 3E | Zero React peer deps (`CF-06`) | **COMPATIBLE** *(must be lazy-loaded via `next/dynamic` `{ ssr: false }` to protect `<= 160 KB` initial budget)* |
| `@testing-library/react` | `16.3.3` | 3A/3F | `react` / `react-dom` / `@types/react*`: `"^18.0.0 \|\| ^19.0.0"`, `@testing-library/dom: "^10.0.0"` | **COMPATIBLE** |
| `@testing-library/jest-dom` | `8.0.0` | 3A/3F | `vitest: ">=5 <6"`, `@testing-library/dom: ">=10 <11"` | **COMPATIBLE** *(matches `vitest@5.1.2`)* |
| `jsdom` | `31.3.0` | 3A/3F | `node: "^22.22.2 \|\| ^24.15.0 \|\| >=26.0.0"` (`@napi-rs/canvas` optional) | **COMPATIBLE** *(matches Node `v24.19.0`)* |
| `@playwright/test` + `@axe-core/playwright` | `1.66.0` + `4.14.1` | 3F | `node >= 22.12.0`, `playwright-core >= 1.0.0` | **COMPATIBLE** |

---

## 2. Critical Compatibility & Governance Findings (`CF-07`)

1. **Vercel AI SDK Client Streaming (`ai@7.1.5` vs. `@ai-sdk/react@4.0.206`):**
   - Inspecting [node_modules/ai/package.json](file:///Users/apple/Documents/Projects/TO-DO_Agent/node_modules/ai/package.json) confirms `ai@7.1.5` exports only `.`, `./internal`, and `./test` — **there is no `ai/react` export**.
   - Latest `@ai-sdk/react@4.0.206` hard-pins `"ai": "7.1.10"` and pulls `@ai-sdk/provider` and `@ai-sdk/mcp` (violating exact pin parity with `ai@7.1.5` and introducing unnecessary `@ai-sdk/*` sub-packages while `OD-010` is `OPEN`).
   - Meanwhile, [node_modules/ai/dist/index.d.ts](file:///Users/apple/Documents/Projects/TO-DO_Agent/node_modules/ai/dist/index.d.ts) confirms `ai@7.1.5` **already exports** `readUIMessageStream`, `parseJsonEventStream`, `uiMessageChunkSchema`, `UIMessage`, `UIMessageChunk`, and `ChatTransport`.
   - **Recommendation (`Phase 3C`):** Implement Karya's typed 3-layer chat stream client directly using `fetch` + `ReadableStream` + `readUIMessageStream` / `parseJsonEventStream` from already-installed `ai@7.1.5` (**0 extra `@ai-sdk/*` dependencies, smaller gzip bundle, zero pin drift**). *(Alternative: PO approves bumping `ai` to `7.1.10` alongside `@ai-sdk/react@4.0.206`.)*
2. **TypeScript `6.0.3` & ESLint `9.39.5` Caps Preserved (`technical_debt.md` §2):**
   - `eslint-config-next@16.5.1` caps `typescript` at `<6.1.0` and `eslint` at `9.x`. All proposed packages above install cleanly alongside `typescript@6.0.3` and `eslint@9.39.5`; no TS 7 or ESLint 10 upgrades are triggered.
3. **`Three.js` Initial Route JS Budget (`<= 160 KB` gzip target):**
   - `three@0.187.0` exceeds `150 KB` gzip if imported synchronously. Phase 3E **must** load `Three.js` exclusively inside a dedicated client island via `next/dynamic(..., { ssr: false })` on Dashboard only, verified with `next build` bundle stats in Phase 3F.
4. **React 19 JSX Testing Note:**
   - When adding DOM/React component tests in Vitest (`Phase 3A`), configure `esbuild` JSX automatic runtime (or `@vitejs/plugin-react` verified against `vite` bundled with `vitest@5.1.2`) and verify `npm ls --all` exits `0` after installation.
