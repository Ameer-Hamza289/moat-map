# /analyze Input and Live Run View Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle /analyze (input, live run, errors, research/compare results) to the landing theme and show the LLM ⇄ Olostep relay as it happens.

**Architecture:** Task 1 adds pure helpers (`app/analyze/run-view.ts`) that turn the existing NDJSON step list into a view model (stages, calls, actors, counts, caption). Task 2 adds `app/analyze/RunView.tsx` (relay strip, stages, call rows, side meter) and restyles `ResearchApp.tsx` and `app/analyze/page.tsx` around it. There are no backend changes.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind v4, motion, vitest.

**Spec:** `docs/superpowers/specs/2026-12-12-analyze-run-view-design.md`. Mockup: `docs/superpowers/specs/mockups/analyze-run.html` (the visual reference; match it).

## Global Constraints

- Palette: Cloud #F3F9FE · Sky #BFE3FA · Horizon #1D9BF0 · Deep #0B3A5E · Ink #0A1F33 · Flag #F2A33A. Fonts: `--font-display`, `--font-body`, `--font-mono` (already loaded by `app/analyze/layout.tsx`).
- No cards: hairlines `border-[#0B3A5E]/10`. Olostep tag is blue (Horizon tint, Deep text), LLM tag is amber (Flag tint).
- No new npm packages. Do not run `npx ai-elements add` (ruling: prompt-input and context pull in heavy deps). Rebuild the Prompt Input / Tool / Task / Context patterns as small markup. Reuse `components/ai-elements/shimmer.tsx` and `reasoning.tsx`.
- No changes under `lib/` or `app/api/`. Everything is derived on the client from existing events.
- Import from `lib/` with `import type` only in client files.
- Tests use relative imports (vitest has no `@/` alias). Never spend Olostep credits: do not call `/api/*` from tests or scripts.
- The Brief (`app/analyze/Brief.tsx`) is not changed.
- Reduced motion: no dot ride, spin or shimmer when `prefers-reduced-motion: reduce`. Visible focus rings on every control. No sideways scroll at 375px.

## Review Focus

1. User presses Stop mid-stage: the working stage must show "stopped", not spin forever (test in Task 1).
2. A tool name the map doesn't know (a new backend tool): it still shows as a row, with actor `code` and its raw name (test in Task 1).
3. An error event mid-run: the stages done so far stay visible, and an error block with Try again (re-runs the same input and mode) appears under them.
4. A long URL target at 375px: the call row truncates and the page doesn't scroll sideways.
5. No "Budget: N credits" in the plan text (research/compare modes): the meter shows the credit count with no ring and no "of N" (test in Task 1).

---

### Task 1: Run view model

**Files:**
- Create: `app/analyze/run-view.ts`
- Modify: `app/ResearchApp.tsx` (import `Step` from `./analyze/run-view` instead of declaring it)
- Test: `tests/run-view.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Step =
    | { kind: 'thinking' | 'text'; text: string }
    | { kind: 'tool'; id: string; name: string; input: unknown; summary?: string; credits?: number; ok?: boolean };
  export type Actor = 'olostep' | 'llm' | 'both' | 'code';
  export type StageId = 'site' | 'competitors' | 'research' | 'complaints' | 'gaps' | 'plans';
  export type CallStatus = 'working' | 'done' | 'failed' | 'stopped';
  export type CallView = { id: string; name: string; label: string; actor: Actor; endpoint: string; target: string; summary?: string; credits?: number; status: CallStatus; input: unknown };
  export type StageView = { id: StageId; label: string; actors: Actor[]; status: 'waiting' | CallStatus; calls: CallView[]; fallbacks: string[] };
  export type RunView = {
    stages: StageView[];          // 6 in strategy mode, [] otherwise
    calls: CallView[];            // every tool call in order (all modes)
    olostepCalls: number;         // calls whose actor is 'olostep' or 'both'
    llmCalls: number;             // calls whose actor is 'llm' or 'both'
    active: 'olostep' | 'llm' | null; // actor of the latest working call ('both' -> 'olostep')
    caption: string | null;       // e.g. "Olostep · Reading page calendly.com/pricing"
    creditCap: number | null;     // from /Budget: (\d+) credits/ in a text step
    notes: string[];              // text steps outside strategy stages (other modes)
  };
  export const TOOL_INFO: Record<string, { label: string; actor: Actor; endpoint: string; stage?: StageId }>;
  export function deriveRun(steps: Step[], opts: { strategy: boolean; running: boolean }): RunView;
  ```

- [ ] **Step 1: Write the failing tests** in `tests/run-view.test.ts`. Required cases:
  - `TOOL_INFO`. Labels come from today's `TOOL_LABEL` in `ResearchApp.tsx` (move them here).
    - Olostep: `find_website` → `/v1/searches`; `list_site_urls` → `/v1/maps`; `read_url` → `/v1/scrapes`; `find_competitors` → `/v1/answers`; `news_search` and `web_search` → `/v1/searches`; `extract` and `hiring_signals` → `/v1/scrapes`; `quick_answer` → `/v1/answers`.
    - LLM (endpoint `LLM`): `profile_product`, `gap_analysis`, `plan_implementation`, `compare`, `synthesize`.
    - Both: `research_competitor` → `/v1/scrapes`; `mine_complaints` → `/v1/searches`.
    - Code: `critic`, endpoint `check`.
    - Stages: `find_website`, `list_site_urls`, `read_url` and `profile_product` → `site`; `find_competitors` → `competitors`; `research_competitor` → `research`; `mine_complaints` → `complaints`; `gap_analysis` → `gaps`; `plan_implementation` → `plans`.
  - **Strategy, mid-run.** Steps: a plan text containing `Budget: 250 credits`; `list_site_urls` done ok; `read_url` done ok; `profile_product` done; `find_competitors` done; two `research_competitor` calls, one done and one pending. With `running: true`:
    - stage statuses are `done, done, working, waiting, waiting, waiting`
    - `active === 'olostep'`, `creditCap === 250`
    - `olostepCalls === 5`, `llmCalls === 3`
    - `caption` starts with `Olostep`
  - **Stopped.** Same steps with `running: false`: the research stage and its pending call are `stopped`, and `active === null`.
  - **Failed stage.** Every call in a stage has `ok: false` → stage `failed`. A mix of ok and failed → `done`.
  - **Fallback.** A text step starting `LLM provider unavailable` that arrives while `research` is the last stage with calls goes into that stage's `fallbacks`, not `notes`.
  - **Unknown tool.** `{name: 'brand_new_tool'}` → actor `code`, endpoint `brand_new_tool`, label `brand_new_tool`, and it still appears in `calls`.
  - **Non-strategy.** With `strategy: false`: `stages` is `[]`, `calls` has every tool, plain text steps go to `notes`, and with no budget text `creditCap === null`.
  - **Target.** The call `target` is the existing `describeInput` logic (`query ?? url ?? question ?? companies ?? check ?? JSON slice 120`) with `https?://` and `www.` stripped. Move `describeInput` here.

- [ ] **Step 2: Run and confirm failure.** `npx vitest run tests/run-view.test.ts` → FAIL (module missing).

- [ ] **Step 3: Implement `app/analyze/run-view.ts`.**
  - Stage labels, in order: `Read your site`, `Find your competitors`, `Research each competitor`, `Collect customer complaints`, `Find gaps and rank ideas`, `Draft implementation plans`.
  - Each stage's `actors` is the union of the actors of its tools. The `gaps` stage lists `llm` only.
  - Caption: `${'Olostep'|'LLM'} · ${label} ${target}`, trimmed.

- [ ] **Step 4: Point `ResearchApp.tsx` at it.** It imports `Step`, `TOOL_INFO` and `describeInput` from `./analyze/run-view`, and the local copies are deleted. The UI stays unchanged in this task.

- [ ] **Step 5: Run.** `npx vitest run` → all pass. `npx tsc --noEmit -p .` → no errors outside `.next/`.

- [ ] **Step 6: Commit.** `git add app/analyze/run-view.ts tests/run-view.test.ts app/ResearchApp.tsx && git commit -m "Run view model: stages, actors and counts from agent events"`

### Task 2: Run view UI and page restyle

**Files:**
- Create: `app/analyze/RunView.tsx` (client)
- Modify: `app/ResearchApp.tsx`, `app/analyze/page.tsx`
- Test: `tests/run-view.test.ts` (add one server-render test)

**Interfaces:**
- Consumes: `deriveRun`, `RunView`, `StageView`, `CallView` from Task 1.
- Produces:
  ```ts
  export default function RunView(props: {
    view: RunView; running: boolean; elapsedMs: number; credits: number;
    finalCost?: { olostepCalls: number; llmCalls: number; ms: number; credits: number };
    writer: string; sources: number; input: string; collapsed: boolean; onToggle: () => void;
  }): JSX.Element
  ```

- [ ] **Step 1: Write the failing test.** Server-render `RunView` with `react-dom/server` `renderToString`, using the Task 1 "strategy, mid-run" steps passed through `deriveRun` and `running: true`. Assert that:
  - the HTML contains all six stage labels, `Olostep` and `LLM` tags, `/v1/scrapes`, and `of 250 credits`
  - an element with `aria-label="Who is working right now"` exists
  - with `collapsed: true` and a `finalCost` (`olostepCalls: 41`, `llmCalls: 9`, `ms: 161000`, `credits: 118`), it contains `41 Olostep calls · 9 LLM calls · 118 credits · 2m 41s` and no stage list

- [ ] **Step 2: Run it and confirm failure.** `npx vitest run tests/run-view.test.ts`

- [ ] **Step 3: Build `RunView.tsx`, matching the mockup.**
  - **Two columns from `lg`:** the main column and a 260px sticky side column. Below `lg`, the side column is one compact row above the stages.
  - **Relay strip:** nodes You (shows `input`) → LLM (shows `writer`) ⇄ Olostep → Brief.
    - The edge into the active actor's node is Sky→Horizon with a dot riding along it, using motion or a CSS keyframe.
    - When not running, there are no lit edges. Brief is lit once `collapsed`.
    - The caption sits under the strip.
  - **Stages:** a `<details>`/`<summary>` per stage.
    - The status icon is a ✓ disc, a spinner ring, a dashed ring, ✕ in Flag, or a square for stopped.
    - Show the label, actor tags and a short summary: the call count and credits, or the last summary.
    - The working stage is open by default.
    - `fallbacks` render as an amber left-rule note.
  - **Call rows:** a `<details>` per call. Columns: endpoint (mono, Deep, or amber for `LLM`), target (mono, truncated, `min-w-0`) and result (✓ summary or ✕ summary, with a shimmer "working…" while it runs).
    - Expanding a row shows Input (JSON of `input`) and Result (summary + credits), each in a white rounded `pre`.
  - **Non-strategy mode:** a flat call list instead of stages.
  - **Side meter:**
    - an SVG ring of `credits / creditCap`; with no cap, no ring and no "of N"
    - rows for Elapsed (`m:ss`), Olostep calls, LLM calls, Sources so far and Reasoning (`writer`)
    - `finalCost` values override the live ones
    - one muted line: "Olostep does all web reading. The LLM only plans and writes from what Olostep returned, so every claim links to a page."
  - **Collapsed (done):** one line, `Done · 6 stages, every claim checked` on the left and `<olostepCalls> Olostep calls · <llmCalls> LLM calls · <credits> credits · <duration>` plus a `Show steps` button on the right. The duration format matches Brief's `2m 41s`.

- [ ] **Step 4: Restyle `ResearchApp.tsx`.**
  - **Composer:** a white rounded-2xl box with a hairline border and a Horizon focus ring.
    - It holds the input (18px), and in its bottom bar the three modes as pill toggles (`aria-pressed`, disabled while running) and the submit button (Ink, `Analyze →` / `Research →` / `Compare →`). While running, the button becomes an outlined `■ Stop`.
    - Compare mode shows a second input in the same box, with a `vs` divider.
  - **Under the box:** `Try` followed by the examples as underlined mono links (they replace `Suggestions`), and a muted line of time + credits estimate + `reasoning by <writer>`. For strategy it reads `About 2–4 minutes · ~120 Olostep credits`.
  - **Run section:** replace `ChainOfThought`, the credits `Badge` and the "Reasoning:" line with `<RunView>`.
    - Track `startedAt` in state and tick `elapsedMs` once a second while running. It stops when the run ends.
    - `collapsed` defaults to true once `final` arrives, and the toggle reopens it.
    - `finalCost` comes from `final.strategy.cost` when present.
  - **Thinking:** keep `<Reasoning>` for thinking text, under the run view.
  - **Error:** a left rule (#b4441c) with the bold message, a muted line "Progress so far is kept above.", and a `Try again` button that calls `run(company, companyB)` again.
  - **Research/compare results:**
    - Drop the card border on the report.
    - Compare tabs become underline tabs (Horizon underline on active).
    - The meta line and Sources stay.
    - The outreach `Card` becomes a plain side column with a top hairline, a display-font heading, inputs with hairline borders and an Ink button.
  - Remove imports that are no longer used.

- [ ] **Step 5: Restyle the header in `app/analyze/page.tsx`.**
  - **One row:** `← Home` · the brand (Horizon dot + `APP_NAME`, semibold) · `email · Sign out`.
  - **Under it:** a display h1 `Who's eating your <em class="text-[#1D9BF0] not-italic">lunch</em>?` and the muted lead "Give it your startup's site. An LLM plans the research, Olostep reads the live web, and the LLM turns it into a cited brief."
  - The footer text stays, styled muted mono 12px.

- [ ] **Step 6: Run.** `npx vitest run` → all pass. `npx tsc --noEmit -p .` → no errors outside `.next/`. Do not run `next build`: the dev server uses `.next`.

- [ ] **Step 7: Commit.** `git add app/analyze/RunView.tsx app/ResearchApp.tsx app/analyze/page.tsx tests/run-view.test.ts && git commit -m "/analyze: restyled input and live LLM ⇄ Olostep run view"`

The controller does the browser check with a mocked `/api/strategy` stream (0 credits).
