# Competitor Research Agent: design

Date: 2026-12-12. Status: awaiting approval. Context: one-day hackathon build on the existing Olostep agent kit.

## Intent
A small-business owner gives a website URL or a plain-text idea. The agent finds real competitors, collects what their customers complain about, groups the complaints into themes, compares them with the owner's own site, and returns cited, prioritised recommendations plus ready-to-use drafts. The single purpose is to help the business grow for real, so every recommendation carries a source and a metric to watch.

## Goals
- Input: one URL and/or a short idea or plan.
- Output: a cited report with five parts: business summary, competitors (each with a one-line reason), complaint themes (each with source links), recommendations (priority, why, metric), drafts (e.g. shipping/refund policy, delay email, landing-page section, support reply template).
- The owner confirms or edits the competitor list before the deep research.
- All web research runs through Olostep inside the app, never through the chat tooling.

## Non-goals (first version)
- Accounts, database, scheduler, or the 30-day re-run (roadmap only; at most a "save report" download).
- Editing the user's site or repo (approach C).
- Niche-specific logic. The app is general; the demo uses online clothing stores.

## Anti-goals
- Findings with no source URL. Anything uncited is dropped.
- Generic advice not tied to a gap on the user's own site.
- Exceeding the per-run credit cap.

## Constraints
- One day. Olostep: 5,000 credits. Per-run cap raised from 120 to about 300–400 (`AGENT_MAX_CREDITS`).
- Keys stay server-side in `.env.local` (gitignored). The browser only calls `/api/agent`.
- Model provider: Groq (`GROQ_API_KEY`), replacing Anthropic.

## Approaches
- A. Report and action plan only. Fastest, least useful.
- B. Report plus ready-to-use drafts. **Chosen by the user.**
- C. Report plus changes applied to the user's site. Needs repo or CMS access. Rejected for now; possible paid feature later.

## How it works (decided)
1. **Understand:** scrape the URL (`/scrapes`) or parse the idea.
2. **Find competitors:** `/searches`, producing 4–6 candidates with reasons; the UI lets the user remove or add before continuing.
3. **Complaints:** for each competitor, `/searches` and `/scrapes` on review, forum, news and regulator pages; `llm_extract` or the model groups them into themes with source URLs.
4. **Recommend and draft:** compare themes with the user's site and write the report.

Reuses the kit's agent loop, streamed UI, cache, credit cap and mock mode. Changes: `lib/config.ts` (prompt, example goals), `lib/tools.ts` (any new tool, Groq tool format), `lib/agent.ts` (Groq), `scripts/smoke.mjs`, `package.json`, report UI in `app/`.

## My calls (not discussed with the user)
- Groq is reached through its OpenAI-compatible chat endpoint, and the model is set by `GROQ_MODEL`, chosen after testing tool-calling in the first hour.
- Page text is clipped harder than today to respect Groq context and rate limits.
- The confirm-competitors step is cut first if time runs out, then the drafts. Core is competitors, complaints and cited recommendations.
- No tests framework; one smoke script confirms both keys and one end-to-end run on a sample URL.

## Left to the builder
Exact prompts, report layout, Groq model choice, tool schemas, and how the confirm step is wired into the stream.

## Risks
Complaint sources may block or return thin text (test 3 real URLs in hour one); wrong competitors (confirm step); model invents themes (citation rule); slow runs (stream progress, pre-run and cache demo inputs).
