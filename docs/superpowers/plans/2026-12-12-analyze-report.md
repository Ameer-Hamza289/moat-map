# /analyze Report Brief Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Render a finished strategy run on `/analyze` as one scrolling, cited brief built from `final.strategy`.

**Architecture:** Pure data helpers in `app/analyze/brief-data.ts` (unit tested), one client component `app/analyze/Brief.tsx` that renders the sections, and a swap in `app/ResearchApp.tsx` so strategy results use `<Brief>` instead of the Markdown block. No server changes.

**Tech Stack:** Next.js 16 / React 19, Tailwind v4, `motion/react`, vitest.

**Spec:** `docs/superpowers/specs/2026-12-12-analyze-report-design.md`

## Global Constraints
- No cards: sections separated by type, hairline rules (`border-[#0B3A5E]/10`) and whitespace.
- Palette Cloud #F3F9FE · Sky #BFE3FA · Horizon #1D9BF0 · Deep #0B3A5E · Ink #0A1F33; fonts via `--font-display`, `--font-body`, `--font-mono`.
- Citation `[n]` maps to `final.sources[n-1]`.
- Reduced motion shows the final state; nothing loops.
- Copy and Download Markdown stay (they use `final.text`).
- Only strategy results change; "Research a company" and "Compare two" keep the Markdown view.

## Review Focus
- Citation number with no matching source (out of range): chip renders muted, no link, no crash.
- Empty sections (no switching opportunities, no changes, no plans): section and its index entry are omitted.
- Idea with no matching plan: no "Show plan" control.
- Long competitor names / URLs on a 375px screen: no sideways scroll.
- The fonts only load in `app/(site)/layout.tsx`: `/analyze` must load them too or the brief falls back to system fonts.

---

### Task 1: Data helpers

**Files:**
- Create: `app/analyze/brief-data.ts`
- Test: `tests/brief.test.ts`

**Interfaces:**
- Produces:
  - `sourceFor(sources: string[], n: number): { n: number; url: string; host: string } | null`
  - `rankIdeas(ideas: Idea[]): Idea[]` (score desc, stable)
  - `planFor(plans: Plan[], idea: Idea): Plan | null` (match `plan.idea` to `idea.title`, case/space-insensitive, either containing the other)
  - `sectionsFor(s: StrategyFinal['strategy']): { id: string; label: string }[]` (ids `summary`, `ideas`, `market`, `competitors`, `changes`, `sources`; drops empty ones)
- Types imported with `import type` from `../../lib/strategy` (type-only, so no server code reaches the client).

- [ ] **Step 1: Write the failing tests** in `tests/brief.test.ts`:
  - `sourceFor(['https://www.g2.com/x','https://reddit.com/r/a'], 2)` → `{ n: 2, url: 'https://reddit.com/r/a', host: 'reddit.com' }`; `sourceFor(list, 0)` and `sourceFor(list, 3)` → `null`.
  - `rankIdeas` on scores `[0.51, 0.92, 0.74]` → titles in order 0.92, 0.74, 0.51.
  - `planFor` matches `'Same-day support'` to a plan with idea `'same-day support on the team plan'`; returns `null` for an unrelated idea.
  - `sectionsFor` with empty `changes` and no gaps/switching/pricing omits `changes` and `market`.
- [ ] **Step 2:** `npx vitest run tests/brief.test.ts` → FAIL (module not found).
- [ ] **Step 3:** Implement the four functions.
- [ ] **Step 4:** `npx vitest run tests/brief.test.ts` → PASS.
- [ ] **Step 5:** Commit `app/analyze/brief-data.ts tests/brief.test.ts`.

### Task 2: Brief component + swap in ResearchApp

**Files:**
- Create: `app/analyze/Brief.tsx`
- Modify: `app/ResearchApp.tsx` (the `final &&` block, ~line 257) and `app/analyze/page.tsx` / layout so `/analyze` loads the three landing fonts.

**Interfaces:**
- Consumes: Task 1 helpers.
- Produces: `export default function Brief({ final, onCopy, onDownload, copied }: { final: StrategyFinal; onCopy(): void; onDownload(): void; copied: boolean })`.

- [ ] **Step 1:** Build `Brief` with the eight sections in spec order (header, summary, ranked ideas with in-place plan, market, competitors, since last run, sources, run footer from `quality`/`cost`), a sticky section index (`lg` and up) using IntersectionObserver, and a `Cite` chip that highlights its source row on hover/focus and scrolls to `#src-n` on click. Top idea's plan open by default. Sections fade up once via `Reveal` from `app/(site)/motion.tsx`; idea bars use `Bar`.
- [ ] **Step 2:** In `ResearchApp`, when `isStrategy`, render `<Brief>` in place of the Markdown `Message` + Sources block; other modes unchanged.
- [ ] **Step 3:** `npx tsc --noEmit -p .` → no errors in the touched files; `npx next build` → compiles.
- [ ] **Step 4:** Verify in the browser without spending credits: inject a saved/sample `StrategyFinal` (from `.data/strategy` if present, else a fixture) and check at 1440px and 375px: all sections render, chip hover highlights the source, "Show plan" toggles, index highlights the section in view, no sideways scroll.
- [ ] **Step 5:** Commit and push `feat/landing-draft`.
