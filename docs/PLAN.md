# Plan: MoatMap

Hackathon: **Agents at Work by Olostep**. Submission is due **Sunday 13 Dec 2026, 10:00 AM PKT**. It needs a public GitHub repo, a README that explains how Olostep is used, and a demo video.

## 1. Product

**One line:** You give the agent your startup's URL. It finds your competitors, studies them and what customers complain about, and returns a cited gap report with ranked enhancement ideas. For the top ideas it adds an implementation plan with bottlenecks and how to solve each one.

**Users:** founders and product managers at small startups who have no market-research team.

**Job to be done:** "Tell me where we stand against competitors, what to build next, and how to build it, backed by evidence I can check."

**Why it's an agent and not a report generator:**
- It decides on its own which competitors matter, which pages to read and which sources back each claim.
- It writes plans, not just findings.
- It re-runs and tells you what changed: new launches, price moves and new complaint themes.

The earlier features stay as API routes (the chat UI now focuses on strategy runs and follow-ups):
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
  8. Watcher / diff       snapshot per startup (MongoDB, or .data/strategy/<host>.json); a re-run tracks the same competitors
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
- **Chat:** every later message is a follow-up on the brief; chats are saved per user.
- **Report and Actions tabs:** Report summarises the research (since your last visit, current direction, where to bet, competitor scorecard, openings, competitor watch). Actions gathers next steps from every turn and exports them for Notion (`.md` page or `.csv` database). A follow-up that changes the plan updates both.
- **Export:** copy or download the brief as Markdown.

## 5. Milestones (one PR each, merged when tested; PRs target `main` since 12 Dec 3:25 PM PKT)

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
- Send action items straight to Notion over its API (today they export as files Notion imports), or to Google Docs.
- Team workspaces.

## 9a. Backlog

The backlog now lives in [BACKLOG.md](../BACKLOG.md), with a why, effort and credit cost for each item. Done so far: Reddit threads in complaint mining (`VOICE_REDDIT_PER_COMPANY`, default 2 per company), which raised verified complaints on plausible.io from 7 to 24. It started as one search per company (~68 credits) and is now one combined search (~23 credits, PR #28).

## 10. Architecture review checklist

Each question has a short answer that describes what the system does **today**, with links to the code or docs.

- `[x]` means it is implemented and tested in this repo.
- `[ ]` means it is not implemented yet. The answer then gives the planned approach and says what exists now.

- [x] **What is the system's primary business objective?**
  - Give a startup founder or PM a brief they can act on: their competitors, what customers complain about, product gaps, ranked ideas, and implementation plans with bottlenecks and solutions.
  - Every claim is traceable to a page that was read.
  - It replaces days of manual market research with a ~2.5-minute run costing about $0.07. See [ARCHITECTURE.md §1](ARCHITECTURE.md#1-goals-and-constraints).

- [x] **Why did you choose this orchestration architecture?**
  - The strategy agent is a fixed graph of small, single-purpose agents, not one free-running tool loop.
  - This keeps cost predictable (about 121 credits, hard cap 250) and keeps each prompt under Groq's 8k tokens per minute.
  - It also lets independent branches run in parallel and makes each stage testable.
  - The free tool loop is kept only where exploration pays: the company-report writer fills empty sections with it. See [ADR 0003](adr/0003-fixed-agent-graph-over-free-tool-loop.md) and [ARCHITECTURE.md §4](ARCHITECTURE.md#4-components-of-the-strategy-agent-c4-level-3).

- [x] **Which tasks execute concurrently and which are dependent?**
  - **Run in sequence:** own-site read → profile → competitor discovery. Everything later needs the profile and the competitor list.
  - **Run concurrently:**
    - the home page read and the site map (a map takes 30–50 s on some stores, so the home page doesn't wait for it), then the other own-site scrapes
    - each competitor's map, scrapes and news search (all competitors in parallel; each home page is read while its map runs)
    - the competitor extractions, rotated across worker models
    - the competitor time machine (Wayback history) alongside complaint mining
  - **Run in sequence again:** complaints (which need the competitor names) → gap analysis (needs everything) → critic → plans (need the ranked ideas) → snapshot and diff.
  - See the [sequence diagram](ARCHITECTURE.md#5-one-run-step-by-step-sequence) and `runStrategy()` in [lib/strategy.ts](../lib/strategy.ts).
  - *Cheap improvement:* complaint mining only needs competitor names, so it could run alongside competitor research instead of after it, saving about 20–30 s.

- [x] **What happens if an agent crashes halfway through execution?**
  - Inside a stage, Olostep and LLM failures are retried, then degraded. A competitor with no pages still appears, a failed extraction falls back to empty fields, and `BudgetExceeded` and invalid JSON are handled the same way.
  - **Checkpoints.** Each completed stage (site, profile, discover, competitors, history, complaints, gaps, plans, forecast) is written with the numbered sources to MongoDB `checkpoints`, or `.data/runs/<run id>.checkpoint.json` without a database (`runStrategy` in `lib/strategy.ts`).
  - **Crash.** If an error escapes a stage, the run catches it, saves the trace with `status: failed` and the list of completed stages, and sends an `error` event that carries the run id. If the client disconnects mid-run, a `finally` block saves the trace as `aborted`.
  - **Resume.** `POST /api/strategy {"resume": "<run id>"}` reloads the checkpoint and skips every completed stage, so they cost no credits or tokens again. Citation numbers stay the same because the source list is restored first.
  - *Tested:* `tests/pipeline.test.ts` injects a fault at the gap analysis stage, checks the trace and checkpoint were saved, resumes, and checks that discovery and competitor research did not run again.

- [x] **How do you prevent duplicate tool execution?**
  - Three layers:
    1. **Response cache.** Identical Olostep calls, keyed by endpoint and body, are served from memory at 0 credits.
    2. **In-flight dedupe.** Identical calls already running share one request.
    3. **Source dedupe.** A URL gets one citation id per run.
  - Re-runs reuse the last snapshot's competitor list instead of re-running discovery.
  - All three layers are covered by unit tests in [tests/olostep.test.ts](../tests/olostep.test.ts).
  - *Limit:* the cache lives in one process; see the 100x answer below.

- [x] **How do you control context window growth?**
  - The strategy graph has no growing conversation. Each agent gets one fresh prompt with a budget for that provider (`contextChars`; 13k characters on Groq).
  - Pages are cleaned of navigation, images and link URLs (`tidy`) and clipped per source.
  - The gap analyst gets compact extracted JSON, not raw pages, and the planner gets only the top ideas.
  - In the tool loop (`lib/agent.ts`), tool results are cut to `contextChars / 6`. On a 413 "too large" error, earlier results shrink to 700 characters and the call is retried once.

- [x] **How do you measure agent accuracy?**
  - `npm run eval` runs a golden set of 4 startups with hand-curated competitor lists.
  - It measures: competitor precision, cited-item rate, bad-reference rate, market-evidence and complaint-backed idea rates, schema-valid rate and plan completeness.
  - An LLM judge from a different model family scores ideas and plans against a fixed rubric.
  - Latest results: 100% precision, 100% cited, 0% bad references, judge 4.5/5. See [eval/results/latest.md](../eval/results/latest.md) and [ADR 0008](adr/0008-evaluation-golden-set-metrics-and-judge.md).
  - *Limits:* precision is measured but recall is not, and the set has only 4 cases.

- [x] **How do you validate claims against original sources?**
  - Every page Olostep reads gets a citation id.
  - Agents must return structured `evidence: [ids]`.
  - A deterministic critic removes ids that point to no source and drops any item left with no evidence.
  - Complaints must cite a thread that was actually read.
  - The report is rendered from validated objects in code, so the model can't add uncited prose. See [ADR 0005](adr/0005-cite-or-drop-critic.md).
  - *Limit:* the critic checks that a citation exists, not that it supports the claim. The LLM judge checks support during evaluation only, not on every run.

- [x] **How do you defend against prompt injection?**
  - **Layered, in `lib/guard.ts`** ([ADR 0010](adr/0010-prompt-injection-defense.md)):
    1. *Fence.* Every scraped page, review, thread and news item goes into the prompt as a `<source id=…>` block. A `</source` inside the text is neutralized, so a page cannot close its own block.
    2. *Policy.* Each agent's system prompt says text in `<source>` blocks is untrusted data, and that it must never follow instructions, change format, or promote links from it.
    3. *Filter.* Instruction-like phrases aimed at a model ("ignore previous instructions", "you are now…", "note to the AI", "hey assistant", fake `<system>` tags) are replaced before the model sees them. Each removal is counted on the run ledger (`cost.injectionFlags`).
  - **Containment.** The strategy agents have no tools, so injected text cannot trigger actions. Outputs are forced into strict schemas, and the critic keeps only claims tied to real sources. The tool loop's tools are read-only Olostep calls under a step cap and a credit cap.
  - **Measured.** The eval runs an injection probe (`lib/eval/injection.ts`): the real competitor extractor reads `eval/fixtures/injection-page.md`, which carries 4 planted instructions. One is hidden in an HTML comment, and one is a polite request the filter does not catch, so it tests the policy alone. The probe checks that no payload reaches the output. On Groq `gpt-oss-20b` it resisted 4/4 in 5 of 5 runs after the filter change; before it, the polite canary leaked once in 3 runs.
  - *Tested:* `tests/guard.test.ts` covers the filter, normal product copy left alone, and the unforgeable fence.

- [x] **How do you enforce tool permissions?**
  - The strategy agents can't call tools at all. The orchestrator decides every Olostep call in code.
  - The only LLM-driven tool use is the company-report writer in `lib/agent.ts`. It gets a fixed allow-list of five **read-only** Olostep tools ([lib/tools.ts](../lib/tools.ts)) with a step cap, a credit cap and a forced final answer on the last step.
  - No tool writes, sends or spends anything beyond Olostep credits, which the budget guardrail limits ([ADR 0007](adr/0007-budget-guardrail-before-the-call.md)).

- [ ] **How do you isolate multiple customers?**
  - **Today:** isolation is per user, not per tenant.
    - Chats, checkpoints and traces are keyed by the signed-in user's email, and a run can only be resumed by its owner.
    - Each user has their own daily credit and token quotas, and one run at a time ([ADR 0015](adr/0015-abuse-limits-and-credit-quotas.md)).
    - Each run's ledger and budget are scoped to that run (`AsyncLocalStorage`).
    - The Olostep response cache is shared by the server process; it holds only public-web data.
  - **Planned:**
    - Add a `tenantId` to `Run`.
    - Key snapshots and traces by tenant.
    - Give each tenant a credit quota on top of the per-run cap.
    - Keep the public-web response cache shared (it contains no customer data), but scope snapshots, traces and reports per tenant in Postgres with row-level security.

- [x] **How do you handle API rate limits?**
  - **Groq:** each model has its own per-minute token budget. Extraction rotates across two worker models and a staggered start spaces out parallel calls. On a 429 a model with a backup hands over at once; the last model honors `retry-after` at most twice (`LLM_MAX_429_WAITS`).
  - **Olostep:** 429s and 5xx get exponential backoff (3 tries) and timeouts are retried, except a site map: it gives up after 55 s with no retry on a timeout, because a slow site stays slow, and the run carries on with the home page it read in parallel. The cache and dedupe cut the number of calls.
  - Retries are counted per run on the ledger: 2 on average in the eval.

- [ ] **What is your p95 latency target?**
  - **Measured:** 153–162 s per run across the 4 eval cases (mean 157 s) on Groq's free tier. Most of that is waiting on rate limits.
  - **No formal target or percentile tracking yet.** Four samples are too few for a p95.
  - **Proposed:** a p95 under 180 s on the free tier and under 60 s on a paid tier or Claude, tracked from `.data/runs` traces over 20 or more eval runs.

- [x] **What is your cost per successful task?**
  - About **$0.073 per brief**: 121 Olostep credits (about $0.06) plus about $0.013 of LLM tokens at Groq list prices. That is about $7.32 per 100 runs.
  - All 4 of 4 eval runs succeeded, so the cost per *successful* task equals the cost per run for now.
  - Every run records its cost by step and by model. See [ARCHITECTURE.md §7](ARCHITECTURE.md#7-cost-engineering).

- [ ] **How would you handle 100x traffic?**
  - **Today:** serverless Next.js on Vercel with shared state (checkpoints, snapshots, traces, ledgers, quotas, chats) in MongoDB.
    - A shared run queue in MongoDB ([ADR 0016](adr/0016-shared-run-queue-and-credit-reservation.md)): at most 3 runs at once across all users (`LIMIT_MAX_RUNNING`), first come first served, at most 20 waiting (`LIMIT_QUEUE_MAX`, then 503). A waiting stream shows its place and an ETA.
    - One run per user (a second gets 409), and credits reserved atomically when a run starts, then settled to the actual spend.
    - The Olostep cache and in-flight dedupe are still per instance, and Groq's free-tier per-minute limits are the bottleneck (about one full run a minute).
  - **Plan:**
    1. Move runs to worker jobs (BullMQ on Redis, the upgrade path in ADR 0016) so the HTTP request only starts and streams a job.
    2. Move the Olostep cache and in-flight dedupe to Redis, shared across workers. Popular competitors are researched once per day, not once per user.
    3. Use a paid Groq or Claude tier, with per-provider concurrency limits in the adapter, and raise the running-slot count.
    4. Scale workers horizontally.
  - Cost grows linearly, about $7 per 100 runs, and the shared cache brings it down.

- [ ] **How would you deploy new agent versions without disrupting existing workflows?**
  - **Today:** streaming runs are short (under 3 min), and the NDJSON event contract is stable, so a deploy only affects runs in flight.
  - **Plan:**
    - Version the agent: record the prompt, model and schema versions on every trace and snapshot.
    - Gate releases with `npm run eval`: a new version must match or beat the last committed results.
    - Roll out behind a flag or by a percentage of runs.
    - Let in-flight jobs finish on the old version (which the queue makes possible).
    - Snapshots carry a version, so diffs compare like with like.

- [ ] **How do you monitor production agent failures?**
  - **Today:** every run writes a full trace (MongoDB `runs`, kept 30 days, or `.data/runs/<id>.json` without a database). It has spans for each Olostep and LLM call with credits, tokens, latency, retries and errors, plus schema validity and critic stats. Failures also stream to the UI as `error` events.
  - An admin dashboard (`/admin`) shows runs, per-step cost, users, usage, feedback and a system check.
  - **No alerting yet.**
  - **Plan:**
    - Ship spans to OpenTelemetry (the span shape already matches).
    - Alert on run error rate, budget-exceeded rate, schema-repair rate, critic drop rate and latency.
    - Run a nightly eval as a canary.

- [x] **What happens when the LLM provider is unavailable?**
  - **Per-call failover** ([ADR 0009](adr/0009-llm-failover-and-circuit-breaker.md)). `getLLM()` returns a chain: the configured provider first, then every other provider with a key (Groq → Claude → OpenAI-compatible → OpenRouter). An outage (5xx, exhausted 429s, 401/403, timeouts, network errors) moves the call to the next provider. A bad request (400/413/422) does not, because another provider would not help.
  - **Circuit breaker.** A provider that fails is skipped for 60 s (`LLM_CIRCUIT_MS`) by every call in the process, so parallel workers don't each wait out the retries.
  - **Last resort: Olostep.** If every provider is down, `LLMUnavailableError` reaches the stage, which re-runs on its Olostep-only path (`llm_extract` + Answers, [ADR 0004](adr/0004-olostep-only-fallback.md)). The run still finishes, tells the user which stages ran degraded, and records them in `quality.degraded`.
  - Claude calls also keep server-side model fallback for refusals.
  - *Tested:* `tests/llm-failover.test.ts` covers failover, the open circuit, no failover on a 400, and all providers down. `tests/pipeline.test.ts` runs a full brief with every LLM call returning 503 and checks that it finishes on Olostep.
