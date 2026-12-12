# Plan: Startup Strategy Agent

Hackathon: **Agents at Work by Olostep**. Submission is due **Sunday 13 Dec 2026, 10:00 AM PKT**. It needs a public GitHub repo, a README that explains how Olostep is used, and a demo video.

## 1. Product

**One line:** You give the agent your startup's URL. It finds your competitors, studies them and what customers complain about, and returns a cited gap report with ranked enhancement ideas. For the top ideas it adds an implementation plan with bottlenecks and how to solve each one.

**Users:** founders and product managers at small startups who have no market-research team.

**Job to be done:** "Tell me where we stand against competitors, what to build next, and how to build it, backed by evidence I can check."

**Why it's an agent and not a report generator:**
- It decides on its own which competitors matter, which pages to read and which sources back each claim.
- It writes plans, not just findings.
- It re-runs and tells you what changed: new launches, price moves and new complaint themes.

The earlier features stay in the app as secondary modes:
- **Company research:** a cited report on any company, plus an outreach email.
- **Compare two:** a side-by-side comparison of two companies.

## 2. Architecture

```
UI (Next.js, app/)                      POST /api/strategy {startup}  → NDJSON stream of steps + final brief
                                        POST /api/research, /api/compare, /api/outreach (secondary modes)
Orchestrator  lib/strategy.ts
  1. Own-site reader      Olostep map + scrapes → worker LLM profiles the product (name, category, audience, features, pricing)
  2. Competitor finder    Olostep Answers (web-grounded, cited) → 3 competitors with domains; "alternatives" search as a fallback
  3. Competitor research  per competitor, in parallel: Olostep map → pricing/product scrapes + launch-news search
                          → worker LLM extracts positioning, features, pricing, launches, strengths, weaknesses
  4. Complaint miner      Olostep search over Reddit, HN, G2, Capterra, Trustpilot, Product Hunt (with page content)
                          → worker LLM extracts real complaints, each tied to a source
  5. Gap analyst          main LLM: feature gaps, switching opportunities, pricing opportunities, 5-7 ideas
                          scored impact × confidence ÷ effort
  6. Critic               code: drops any gap, opportunity or idea without a valid citation; fixes broken citations
  7. Implementation planner  main LLM: for the top 3 ideas, the goal, phases with steps and durations,
                          bottlenecks with solutions, success metrics, and first-week tasks
  8. Watcher / diff       snapshot per startup in .data/strategy/<host>.json; a re-run tracks the same competitors
                          and reports price changes, new launches and new complaint themes
LLM adapter   lib/llm.ts  one chat() for Groq (default) / Claude / any OpenAI-compatible API; main + worker tiers
Olostep client lib/olostep.ts  retries, in-memory cache, credit tally, mock mode
```

**Groq free-tier constraint:** each model allows about 8k tokens per minute. Small extraction steps therefore run on worker models (`openai/gpt-oss-20b`, `qwen/qwen3.8-27b`), and the two big reasoning steps run on `openai/gpt-oss-120b`. Prompts are trimmed to a per-model budget. Rate-limit (429) responses are waited out, and oversized requests (413) are retried with smaller inputs.

**No LLM key:** the app still runs. Olostep `llm_extract` does the extraction and Olostep Answers does the gap analysis and plans.

## 3. Olostep usage and credit budget (per strategy run)

| Step | Endpoint | Credits |
| --- | --- | --- |
| Map your site | `/v1/maps` | 1 |
| Read home, pricing, product, about | `/v1/scrapes` ×3-4 | 3-4 |
| Find competitors | `/v1/answers` | 20 |
| Map each competitor | `/v1/maps` ×3 | 3 |
| Competitor pricing/product pages | `/v1/scrapes` ×9 | 9 |
| Competitor launch news | `/v1/searches` ×3 | 45 |
| Complaints, you and them | `/v1/searches` + content ×2 | ~40 |
| **Total** | | **~120** (measured: 121 first run, 101 re-run) |

- The hard cap is `STRATEGY_MAX_CREDITS` (default 250).
- Olostep responses are cached in memory, so repeating a run during the demo costs close to nothing.
- About 5,000 credits are left.

## 4. Frontend

- **Main screen:** "Analyze my startup", with a URL input and a live step timeline that has a credit counter. The brief below it has these sections:
  - Changes since last run
  - Your product
  - Competitor landscape table
  - Complaints
  - Feature gaps
  - Switching and pricing opportunities
  - Ranked ideas table
  - Implementation plans with a bottleneck → solution table
  - Sources
- **Secondary tabs:** Research a company (with the outreach panel), and Compare two.
- **Export:** copy or download the brief as Markdown.

## 5. Milestones (one PR into `develop` each, merged when tested)

| # | Milestone | Status |
| --- | --- | --- |
| PR 1 | Company research, outreach, Groq/Claude adapter, hiring signals, critic, compare | merged |
| PR 2 | This plan | this PR |
| PR 3 | Strategy agent backend: own site, competitors, complaints, gaps, plans, diff + `/api/strategy` | in progress (first live runs on cal.com work: ~2-3 min, ~120 credits) |
| PR 4 | Strategy UI as the main screen + Markdown export | next |
| PR 5 | READMEs: root, frontend (`app/README.md`), backend AI + Olostep (`lib/README.md`) | next |
| PR 6 | Polish: demo inputs, loading states, error messages, scheduled re-run script (`npm run watch`) | Saturday night |
| — | Merge `develop` into `main`, make the repo public, record the demo video | Sunday morning |

## 6. Timeline (PKT)

| When | What |
| --- | --- |
| Sat 15:00-18:00 | PR 3 backend hardened (complaint extraction, diff noise), PR 4 UI |
| Sat 18:00-21:00 | PR 5 READMEs, PR 6 polish, 3 rehearsal runs on demo startups (warms the cache) |
| Sat 21:00-23:00 | Buffer for bugs; final pass on the README's "How Olostep is used" |
| Sun 07:00-09:00 | Record a demo video of about 3 min: paste URL, live steps, brief, plans, re-run diff |
| Sun 09:00-10:00 | Merge to `main`, make the repo public, submit |

## 7. Demo script (about 3 minutes)

1. **The problem, 15 s:** founders guess what to build next.
2. Paste a startup URL and show the agent working live. Point out the Olostep calls and the credit counter.
3. Walk through the competitor table, the real customer complaints, the feature gaps and the ranked ideas, all with citations.
4. Open an implementation plan and show its phases and its bottleneck → solution table.
5. Re-run it: "Changes since last run" shows how the agent tracks competitors over time.
6. **Close:** how Olostep powers every step: maps, scrapes, searches, Answers and `llm_extract`.

## 8. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Groq free-tier rate limits make runs slow (2-4 min) or fail | Split work across worker models; trim prompts; retry 429/413; fall back from JSON mode to plain mode; pre-run demo startups so Olostep data is cached |
| Answers returns a different competitor list on each run | Re-runs reuse the competitor list from the last snapshot |
| Review sites (G2) block scraping, so complaints come back thin | Search spans Reddit, HN, Trustpilot, Capterra and Product Hunt too; a second worker model retries extraction; the report says when little was found |
| Model rewords facts between runs, so the diff is noisy | Diff compares price points and launch source URLs, not wording |
| Hallucinated claims | Every item must cite a source id; the critic drops uncited items; the Sources list links every page Olostep read |
| Vercel function time limits | `maxDuration = 300`; the demo runs locally if needed |
| Credits run out | Per-run cap, in-memory cache, and Olostep-only mock mode for UI work |

## 9. Later (not for the hackathon)

- Scheduled runs with alerts by email or Slack.
- Persistent storage (SQLite or Postgres) instead of JSON snapshots.
- Choose competitors manually.
- Export to Notion or Google Docs.
- Team workspaces.
