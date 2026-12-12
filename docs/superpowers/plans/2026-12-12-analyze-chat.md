# /analyze Chat Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn /analyze into a conversation. The first message runs an analysis, and each follow-up researches the live web again through `/api/agent`.

**Architecture:** Task 1 adds a pure `app/analyze/chat.ts` (turn types plus the follow-up goal builder) with tests. Task 2 moves the single-run state in `app/ResearchApp.tsx` into a list of turns. Each turn renders with the existing `RunView` and either `Brief` or the Markdown report, and a composer docks at the bottom for follow-ups. The backend does not change.

**Tech Stack:** Next.js 16, React 19, Tailwind v4, vitest.

**Spec:** `docs/superpowers/specs/2026-12-12-analyze-chat-design.md`

## Global Constraints

- **No vendor words visible to users:** never show "Olostep", "LLM", "Groq", model names or `/v1/…`. Run all displayed errors through `publicError` from `app/analyze/run-view.ts`.
- **Removed elements stay out:** no relay strip, no example "Try" links. Keep the copy calm and professional, in sentence case.
- **Look:** palette Cloud #F3F9FE · Sky #BFE3FA · Horizon #1D9BF0 · Deep #0B3A5E · Ink #0A1F33 · Flag #F2A33A, and the font variables `--font-display`, `--font-body`, `--font-mono`. Use hairlines, not cards.
- **Code boundaries:** no new packages, and no changes under `lib/` or `app/api/`. Client files import from `lib/` with `import type` only.
- **Tests:** use relative imports, and never call `/api/*` (Olostep credits).
- **Follow-up request:** `POST /api/agent` with body `{ goal }`. The goal is at most 4000 chars, which is the route's limit.
- **Accessibility and motion:** reduced motion means no smooth scroll and no animation. Focus rings stay visible. No sideways scroll at 375px.

## Review Focus

1. A follow-up sent while the first turn is still running must be impossible. The composer is disabled while any turn runs.
2. A very long earlier brief: the goal stays at or under 4000 chars and the question is never cut (test in Task 1).
3. Stop during a follow-up: only that turn becomes stopped, and earlier turns are untouched.
4. A follow-up fails: its Try again replays that same follow-up with the same context, not a new analysis.
5. "New analysis" while idle clears every turn, brings the mode pills back, and resets the session credit total.

---

### Task 1: Chat model

**Files:**
- Create: `app/analyze/chat.ts`
- Test: `tests/chat.test.ts`

**Interfaces:**
- Produces:
  ```ts
  import type { Step } from './run-view';
  export type TurnKind = 'strategy' | 'one' | 'compare' | 'followup';
  export type Turn = {
    id: string; kind: TurnKind; text: string; b?: string;   // b: second company for compare
    steps: Step[]; final: any | null; error: string | null;
    credits: number; startedAt: number; elapsedMs: number; running: boolean; collapsed: boolean;
  };
  export function subjectOf(turns: Turn[]): string;          // company/site of the first turn ('' if none)
  export function buildFollowUpGoal(turns: Turn[], question: string, max?: number /* = 4000 */): string;
  ```

- [ ] **Step 1: Write failing tests** in `tests/chat.test.ts`. Use `tests/fixtures/strategy-final.json` as the first turn's `final`, with `kind` set to `'strategy'` and `text` set to `'cal.com'`.
  - `subjectOf` returns `'cal.com'`, and `''` for `[]`.
  - The goal starts with the question verbatim. It contains `Context`, `Cal.com`, the summary text, every competitor name with its pricing, and the top 3 idea titles in rank order (use `rankIdeas` from `./brief-data`).
  - With two earlier follow-up turns, each with `final.text` of 3000 chars, the goal is at most 4000 chars, still starts with the full question, and includes only the last 2 follow-ups, each trimmed.
  - A 3900-char question gives `goal.length <= 4000`, and `goal.startsWith(question)` stays true (the context is dropped first).
  - A first turn of `one` or `compare` uses the start of its `final.text` (trimmed) as context.
  - The goal contains no `Olostep`.
- [ ] **Step 2:** Run `npx vitest run tests/chat.test.ts` and confirm it FAILS.
- [ ] **Step 3: Implement.**
  - Layout: `${question}\n\nContext from this conversation (research the live web to answer; cite sources):\n…`.
  - Context lines are labelled (`Company:`, `Summary:`, `Competitors:`, `Top ideas:`, `Earlier answer:`).
  - Fit the limit by trimming in this order: the earlier answers first, then the summary, then the rest.
- [ ] **Step 4:** Run `npx vitest run` and `npx tsc --noEmit -p .`. Both must pass.
- [ ] **Step 5:** Commit with `git commit -m "Chat model: turns and follow-up goal builder"`.

### Task 2: Conversation UI

**Files:**
- Modify: `app/ResearchApp.tsx`, `app/analyze/RunView.tsx` (an option to hide the side meter)
- Test: `tests/chat.test.ts` (one server-render test)

**Interfaces:**
- Consumes: `Turn`, `subjectOf` and `buildFollowUpGoal` from Task 1. Also `deriveRun` and `publicError` from `./analyze/run-view`, and `RunView`, `Brief`.

- [ ] **Step 1: Write a failing server-render test.**
  - Extract a pure presentational `Thread({ turns, hasLlm, onToggle, onRetry })` into `app/analyze/Thread.tsx`, so it can be server-rendered.
  - Render two turns: a finished strategy turn from the fixture, and a running follow-up with one pending `web_search` call.
  - Assert that the HTML contains both user texts, the Brief heading `Cal.com`, one done line and one working status line, and does not match `/Olostep|LLM|Groq|\/v1\//`.
- [ ] **Step 2:** Run it and confirm it fails.
- [ ] **Step 3: Build it.**
  - **State:** replace the single-run state in `ResearchApp` (steps, final, error, credits, timer, collapsed, lastRun) with `turns: Turn[]`.
  - **`send(text, b?)`:**
    - With no turns, it runs the selected mode's endpoint (body as today).
    - Otherwise it posts `/api/agent` with `{ goal: buildFollowUpGoal(turns, text) }` and `kind 'followup'`.
    - It streams events into that turn only. AbortController is per turn, and Stop aborts the running turn.
  - **Composer:** while there are no turns it stays where it is today, with the mode pills and the compare second input.
  - **After the first turn:**
    - The composer is a `sticky bottom-4` textarea: "Ask a follow-up about {subjectOf(turns)}…".
    - Enter sends, Shift+Enter adds a new line, and the textarea auto-grows to 6 lines.
    - It is disabled while any turn runs.
    - It has a "New analysis" text button, which is disabled while running and clears all turns.
  - **Each turn (Thread):**
    - The user line is right-aligned, muted, with a hairline rule.
    - Then `RunView` without the side meter (add a `compact` prop), passing that turn's `deriveRun` and its done/collapsed state.
    - Then the result: `Brief` for strategy, or the Markdown report with its meta line and Sources for the others.
    - Then that turn's error block with Try again. Try again replays the turn with its saved kind and text; for a follow-up the goal is rebuilt from the turns before it.
  - **Session meter:** a one-row line above the thread — "Session · N credits · M web calls".
  - **Outreach panel:** shown beside the latest finished `one` or `compare` turn only. Compare tabs stay inside that turn.
  - **Scroll:** a new turn calls `scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })`.
  - **Heading:** hide the page's heading and lead (in `app/analyze/page.tsx`) once the thread has turns. Do this by passing a flag down or by moving them into `ResearchApp`.
- [ ] **Step 4:** Run `npx vitest run` and `npx tsc --noEmit -p .`. Both must pass. Don't run `next build`.
- [ ] **Step 5:** Commit with `git commit -m "/analyze as a conversation: follow-ups research the live web"`.

The controller does the browser check with mocked `/api/strategy` and `/api/agent` streams (0 credits).
