# Architecture

This document explains how MoatMap is built and why. It covers:

- the system context
- containers and components
- the agent graph and the data flow of one run
- the contracts between agents
- cost engineering
- reliability
- evaluation
- the decision records (ADRs) behind each choice

Related documents:

- Build plan: [PLAN.md](PLAN.md)
- Evaluation results: [eval/results/latest.md](../eval/results/latest.md)
- Decisions: [adr/](adr/)

## 1. Goals and constraints

| | |
| --- | --- |
| **Goal** | A founder pastes a URL and gets a brief they can act on. It must find competitors, report what customers complain about, identify gaps, rank ideas and give implementation plans that name their bottlenecks. |
| **Quality bar** | Every claim must be traceable to a page that was actually read. Nothing gets in without a source. |
| **Cost bar** | Under 250 Olostep credits per run (hard cap) and cents of LLM spend. Measured cost: ~100–120 credits and about $0.06. |
| **Latency bar** | Under 5 minutes on Groq's free tier, which limits each model to about 8k tokens per minute. Measured: 1–3 minutes. |
| **Portability** | The same code runs on Groq, Claude or any OpenAI-compatible API. It also runs with no LLM at all (Olostep-only mode). |
| **Team constraint** | The backend lives in `lib/` behind stable NDJSON routes, so the frontend (`app/`) can change in parallel. |

## 2. System context (C4 level 1)

```mermaid
flowchart LR
  founder([Founder / PM]) -->|startup URL| app[MoatMap]
  app -->|search, map, scrape, answers, llm_extract| olostep[(Olostep API<br/>web data layer)]
  app -->|chat + JSON mode| llm[(LLM provider<br/>Groq / Claude / OpenAI-compatible)]
  olostep -->|pages, search results, cited answers| app
  app -->|streamed steps + cited strategy brief| founder
  olostep -.->|reads| web[(Public web:<br/>company sites, Reddit, HN,<br/>G2, Capterra, Trustpilot, news)]
```

**Olostep is the only way the system touches the web.** The LLM never browses; it only reasons over what Olostep returned. This is why every claim can be cited ([ADR 0001](adr/0001-olostep-as-the-web-data-layer.md)).

## 3. Containers (C4 level 2)

```mermaid
flowchart TB
  subgraph Browser
    ui[React UI<br/>app/ResearchApp.tsx]
  end
  subgraph Next.js server - Node runtime
    routes[API routes<br/>/api/strategy · /api/research · /api/compare · /api/outreach]
    agents[Agent layer<br/>lib/strategy.ts · company.ts · compare.ts · outreach.ts · agent.ts]
    platform[Platform layer<br/>olostep.ts · llm.ts · telemetry.ts · schemas.ts · critic.ts · pricing.ts]
    store[(MongoDB<br/>chats, checkpoints, snapshots,<br/>traces, ledgers, limit counters)]
  end
  ui -- POST JSON / NDJSON stream --> routes
  routes --> agents --> platform
  platform --> olostepapi[(Olostep)]
  platform --> llmapi[(LLM)]
  agents --> store
```

| Layer | Responsibility | Depends on |
| --- | --- | --- |
| UI (`app/`) | Renders streamed events and the brief | Routes only, through NDJSON events |
| Routes (`app/api/*`) | Validate input and stream an async generator as NDJSON (`lib/stream.ts`) | Agents |
| Agents (`lib/strategy.ts` …) | Orchestration: which steps run, in what order, with what budget | Platform |
| Platform (`lib/olostep.ts`, `llm.ts`, …) | I/O with retries, timeouts, caching, budget, telemetry, validation | External APIs |

The dependency rule points inward. Agents never call `fetch`, and the platform layer knows nothing about strategy.

## 4. Components of the strategy agent (C4 level 3)

**Input router.** Before the graph below runs, every message is routed by intent ([ADR 0014](adr/0014-input-router-before-the-pipeline.md)). Free rules come first, then one worker-model call for what they can't decide.

```mermaid
flowchart LR
  msg([Message]) --> rules{Rules<br/>free}
  rules -->|URL / domain| full[Full pipeline]
  rules -->|hi, thanks, junk| chat[Canned reply<br/>0 credits]
  rules -->|plan idea N| fu
  rules -->|undecided| cls{Classifier<br/>worker LLM, 1 call}
  cls -->|company name| full
  cls -->|description| desc[Pipeline without the site stage]
  cls -->|follow-up| fu{Follow-up}
  cls -->|off-topic| chat
  fu -->|plan in brief| show[Show it<br/>0 calls]
  fu -->|plan missing| plan[Planner, one idea<br/>0 credits]
  fu -->|brief answers it| ans[Answer from brief<br/>0 credits]
  fu -->|needs fresh facts| web[Web research agent]
```

```mermaid
flowchart LR
  in([URL]) --> A[1 Own-site reader<br/>map → pick pages → scrape]
  A --> P[Profiler<br/>worker LLM]
  P --> D[2 Competitor finder<br/>Olostep Answers]
  D --> C1[3 Competitor researcher ×N<br/>map · scrape · launch news]
  C1 --> X[Extractor ×N<br/>worker LLMs, rotated]
  D --> V[4 Complaint miner<br/>search Reddit/HN/G2/Capterra…]
  V --> VX[Complaint extractor<br/>worker LLM + retry on 2nd worker]
  X --> G[5 Gap analyst<br/>main LLM]
  VX --> G
  P --> G
  G --> K{6 Critic<br/>cite-or-drop}
  K --> R[Rank ideas<br/>impact × confidence ÷ effort]
  R --> PL[7 Planner<br/>main LLM, top 3 ideas]
  PL --> W[8 Watcher<br/>snapshot + diff]
  W --> out([Brief + cost report + trace])
```

| # | Component | Olostep | LLM tier | Output contract (`lib/schemas.ts`) |
| --- | --- | --- | --- | --- |
| 1 | Own-site reader + profiler | `maps`, `scrapes` | worker | `ProfileSchema` |
| 2 | Competitor finder | `answers` (`json_format`), `searches` as fallback | none | Parsed with a regex into `{name, website}`, then de-duplicated and the user's own domain removed |
| 3 | Competitor researcher | `maps`, `scrapes`, `searches` | worker (rotated) | `CompetitorExtractSchema` |
| 4 | Complaint miner | `searches` + `scrape_options` + `include_domains` | worker | `ComplaintsSchema`; each complaint must cite a thread that was read, quote it verbatim (checked in code) and name a known company; fixed themes with severity feed a company × theme pain matrix ([ADR 0012](adr/0012-verified-voice-of-the-customer.md)) |
| 5 | Gap analyst | none | main | `AnalysisSchema` |
| 6 | Critic | none | none (deterministic code) | Drops items without a valid citation id |
| 7 | Planner | none | main | `PlansSchema` |
| 8 | Watcher | none | none | `Snapshot` and the `diffSnapshots()` change list |

**Why this is a pipeline graph rather than one free-running tool loop** ([ADR 0003](adr/0003-fixed-agent-graph-over-free-tool-loop.md)):

- The steps are known in advance, so a fixed graph makes cost predictable.
- Independent branches run in parallel: the competitor researchers alongside each other, and the complaint miner alongside them.
- Each agent gets a small, focused prompt, which fits Groq's 8k tokens-per-minute limit.
- The free tool-use loop (`lib/agent.ts`) is still used where open-ended exploration pays off: the company-research writer can call Olostep tools to fill a gap.

## 5. One run, step by step (sequence)

```mermaid
sequenceDiagram
  autonumber
  participant UI
  participant Route as /api/strategy
  participant Agent as runStrategy()
  participant Ledger as Run ledger
  participant O as Olostep
  participant W as Worker LLMs
  participant M as Main LLM
  UI->>Route: POST {startup}
  Route->>Agent: iterate async generator
  Agent->>Ledger: new Run(cap = 250 credits)
  Agent->>O: maps + scrapes (own site)
  Agent-->>UI: tool_call / tool_result events (NDJSON)
  Agent->>W: profile JSON
  Agent->>O: answers (competitors)
  par each competitor
    Agent->>O: maps, scrapes, searches
    Agent->>W: extract JSON (model rotated per competitor)
  and complaints
    Agent->>O: searches with scrape_options on review/forum domains
    Agent->>W: complaints JSON
  end
  Agent->>M: gap analysis JSON
  Agent->>Agent: critic (drop uncited) + rank
  Agent->>M: implementation plans JSON
  Agent->>Agent: snapshot + diff vs last run
  Agent->>Ledger: report() + save trace
  Agent-->>UI: final {brief, strategy, cost, quality}
```

Every Olostep call does the following, in order:

1. Reserves its worst-case credits on the ledger; past the cap it throws `BudgetExceeded`.
2. Checks the cache and in-flight requests. A hit is recorded as 0 credits.
3. Sends the request with a timeout and retries with backoff.
4. Records a span with the actual credits, endpoint, latency and status.

Every LLM call records a span with the model, input and output tokens, latency and retries. The ledger finds the current run and step through `AsyncLocalStorage`, so helpers stay free of plumbing ([ADR 0006](adr/0006-run-ledger-with-asynclocalstorage.md)).

## 6. Contracts between agents

Agents never pass free text to each other. They pass validated JSON:

- An LLM output goes through `validate(name, Schema, raw)` (zod 4).
- **Valid:** the output passes through unchanged.
- **Invalid:** the repair loop deletes the offending array item or key, schema defaults fill the gaps, and validation runs again (up to 6 rounds, escalating to the parent item when a required field stays invalid).
- **Still invalid:** the schema's empty defaults are used, so the pipeline degrades instead of crashing.
- The outcome (`valid`, `repaired`, or `defaulted`) is recorded per run. The eval reports it as *schema-valid rate*.

Citation ids are a shared contract:

- Every page that is read gets a number exactly once (`addSource`).
- LLMs may only cite those numbers.
- The critic removes any number that does not exist.

The report is rendered from the structured objects in code (`renderReport`), not written freehand by the model. That keeps the format stable and every citation checkable.

## 7. Cost engineering

**Levers, in the order they were applied:**

1. **Choosing the cheapest endpoint for each job.**
   - A scrape costs 1 credit, while `llm_extract` costs 10. So pages are scraped and extraction runs on the LLM, which on Groq is effectively free.
   - `maps` with `search_query` costs 1 credit and replaces crawling.
   - Answers (20 credits) is used once, for competitor discovery, where its web grounding is worth the price.
2. **Searches without scraping** where only titles are needed (launch news), so the agent doesn't pay ~1 credit per link.
3. **Caching and in-flight dedupe**, so a re-run in the same process costs about 0 credits.
4. **A hard budget cap per run**, enforced *before* each call is sent ([ADR 0007](adr/0007-budget-guardrail-before-the-call.md)). Soft checks (`canSpend`) skip optional calls, such as the complaint-search fallback, when the budget is tight.
5. **Context budgeting** for LLM calls (`contextChars`): pages are cleaned of navigation and image markup (`tidy`) and clipped per source.
6. **Model tiering.** Extraction runs on small worker models (20B/27B) and only the two reasoning steps use the 120B model. On the Groq free tier this also triples throughput, because each model has its own per-minute token budget ([ADR 0002](adr/0002-provider-adapter-and-model-tiers.md)).

**Measured cost per run** on cal.com (`.data/runs/*.json`, reproduced in `eval/results/latest.md`):

| Step | Credits | LLM tokens (in / out) | USD |
| --- | --- | --- | --- |
| Own site (map + 3 scrapes) | 4 | — | 0.002 |
| Profile | 0 | 2.9k / 1.3k | 0.001 |
| Competitor discovery (Answers) | 20 | — | 0.010 |
| Competitors ×3 (map, 2 scrapes, news search each) | 57 | 7.5k / 3.3k | 0.035 |
| Complaints (2 searches with content) | 40 | 2.9k / 2.4k | 0.021 |
| Complaints: one Reddit search over all 4 companies (8 threads, added after the eval run) | ~23 | (in the row above) | 0.012 |
| Gap analysis | 0 | 1.7k / 3.2k | 0.003 |
| Plans | 0 | 0.7k / 2.9k | 0.002 |
| **Total** | **~101–121** | **~16k / 13k** | **~$0.06** |

**Cost model**, from the golden-set eval (4 startups, mean 121 credits and 16k in / 10k out tokens per run, [eval/results/latest.md](../eval/results/latest.md)). It uses Olostep's $0.50 per 1,000 credits and Groq list prices:

| Volume | Credits | Olostep USD | LLM USD | Total USD |
| --- | --- | --- | --- | --- |
| 1 run | 121 | $0.06 | $0.01 | $0.07 |
| 100 runs | 12,075 | $6.04 | $1.28 | $7.32 |
| 1,000 runs | 120,750 | $60.38 | $12.80 | $73.17 |
| Weekly monitoring of 100 startups for a year | ~630k (less with caching) | ~$315 | ~$67 | ~$380 |

LLM spend is under 20% of the total. Olostep credits dominate, and the largest single items are competitor news searches (15 each) and complaint searches. The cheapest next saving would be to batch the competitor launch searches into one query, or to reuse discovery sources. Both are tracked in [PLAN.md](PLAN.md).

## 8. Reliability

| Failure | Handling |
| --- | --- |
| Olostep 429 / 5xx / timeout (90 s) / network error | Retry with exponential backoff (3 tries); the failure is recorded on the ledger |
| Olostep 4xx | No retry; the step degrades. A competitor with no pages still appears with what was found. |
| Groq 429 (per-minute token limit) | A model with a backup after it hands the call over at once; the last model honors `retry-after` at most `LLM_MAX_429_WAITS` (2) times. Retries are counted per call |
| Groq 413 (request too large) | Inputs are budgeted per provider (`contextChars`). The tool loop retries once with smaller tool results. |
| Groq `json_validate_failed` | Retry in plain mode and parse leniently (`parseJsonObject`) |
| LLM returns invalid or partial JSON | Schema repair, then defaults, and the outcome is recorded |
| A worker extracts few complaints that pass the checks | Retry once on the other worker model (fewer than 6 kept) |
| Paraphrased or invented complaint quote | Dropped: the quote must be found word for word on the cited page; counted as `voice.unverified` |
| Hallucinated citation | The critic drops the citation, and drops the item if it has none left |
| Budget reached | `BudgetExceeded` is thrown before the call; optional steps are skipped; the run still finishes with what it has |
| No LLM key | Olostep-only mode: `llm_extract` + Answers replace the LLM steps ([ADR 0004](adr/0004-olostep-only-fallback.md)) |
| LLM provider down mid-run | Failover per call to the next keyed provider, with a 60 s circuit breaker; if all are down, the stage re-runs on Olostep and the brief says which stages degraded ([ADR 0009](adr/0009-llm-failover-and-circuit-breaker.md)) |
| Unhandled error or client disconnect | The trace is saved as `failed` or `aborted`; completed stages are checkpointed and `{"resume": run id}` continues without redoing them ([ADR 0011](adr/0011-stage-checkpoints-and-resume.md)) |
| Junk or off-topic input ("hi", keyboard mash) | The input router replies with an example and spends 0 credits; a classifier outage falls back to a heuristic ([ADR 0014](adr/0014-input-router-before-the-pipeline.md)) |
| Spam, scripted loops, many tabs, huge bodies | Body cap (413), per-user rate limit (429), one run per user (409 while one runs, heartbeat lock), a shared queue of 3 running slots with position and ETA, credits reserved atomically at start and settled to actual spend, per-user and global daily credit quotas, a per-user daily LLM token quota, the first 2 failed runs a day free, stop spending when the client disconnects ([ADR 0015](adr/0015-abuse-limits-and-credit-quotas.md)) |
| Prompt injection in a scraped page | Fenced `<source>` blocks, an untrusted-data policy in every prompt, an instruction filter with flags on the ledger, and no tools in the strategy agents ([ADR 0010](adr/0010-prompt-injection-defense.md)) |

**Observability:**
- Every run writes a trace (MongoDB `runs`, or `.data/runs/<run-id>.json` without a database) with every span: step, endpoint or model, credits, tokens, latency, retries, errors and schema outcomes.
- The UI shows the same steps live, and the brief ends with a per-step cost table.

## 9. Evaluation

**Latest results** (4 golden startups, 483 credits; full report in [eval/results/latest.md](../eval/results/latest.md)):

| Competitor precision | Cited items | Bad references | Market-backed ideas | Complaint-backed ideas | Schema-valid outputs | Complete plans | Judge: ideas / plans / overall | Latency | Cost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 100% | 100% | 0% | 100% | 48% | 83% | 83% | 3.9 / 4.4 / 4.5 of 5 | 157 s | $0.073 |


`npm run eval` runs the real agent on a golden set of four startups (`eval/golden.json`, each with hand-curated competitor domains). It reports these metrics:

| Metric | How |
| --- | --- |
| Competitor precision | Discovered domains that appear on the curated list |
| Cited-item rate / bad-reference rate | Critic stats: items kept with a valid citation, and hallucinated ids |
| Market-evidence rate | Ideas citing a competitor page, news item or review, not just the startup's own site |
| Complaint-backed rate | Ideas citing a forum thread or review |
| Schema-valid rate | LLM JSON valid on the first try |
| Plan completeness | Plans with at least 3 phases, 3 bottlenecks with solutions, 2 metrics and 3 first-week tasks |
| LLM judge | A rubric for ideas (specific, grounded, actionable, novel) and plans (feasible, realistic bottlenecks, measurable) |
| Latency, credits, tokens, USD | Taken from the run ledger |

How the eval is set up:
- **Judge model:** the judge runs on a different model family from the writer (`qwen` judging `gpt-oss`) to reduce self-preference bias ([ADR 0008](adr/0008-evaluation-golden-set-metrics-and-judge.md)).
- **Budget:** the whole eval has a credit budget (600 by default), and each case is capped too.
- **Results:** they are committed under `eval/results/`.

**Routing eval:** `npm run eval:routing` sends the 52 messages in `eval/routing.json` (URLs, names, descriptions, follow-ups with and without a brief, small talk, junk, an injection attempt) through the real router. It reports accuracy, how many were decided free by rules, classifier calls, junk blocked and the credits that saved, plus a confusion matrix. It spends LLM tokens only. **Latest live result** (Groq `openai/gpt-oss-20b`, 52 cases): 52/52 correct, 24 decided free by rules, 28 classifier calls with 0 failures, all 24 junk and small-talk messages blocked, median 157 ms ([eval/results/routing-latest.md](../eval/results/routing-latest.md)). The first live run scored 35/42 because rate-limited classifier calls fell back to a heuristic that sent junk into paid runs; ADR 0014 records the fix.

**Tests:** `npm test` runs Vitest unit tests for the critic, schema repair, ledger and budget, the Olostep client (cache, dedupe, retries, budget refusal), ranking and diff logic, and the eval metrics. It also runs a full mock pipeline run that spends 0 credits.

## 10. Decision records

| ADR | Decision |
| --- | --- |
| [0001](adr/0001-olostep-as-the-web-data-layer.md) | Olostep is the only web data layer; the LLM never browses |
| [0002](adr/0002-provider-adapter-and-model-tiers.md) | One provider-neutral LLM adapter with main, worker and judge tiers |
| [0003](adr/0003-fixed-agent-graph-over-free-tool-loop.md) | A fixed agent graph for strategy; a free tool loop only where exploration pays |
| [0004](adr/0004-olostep-only-fallback.md) | Olostep-only fallback when no LLM key is set |
| [0005](adr/0005-cite-or-drop-critic.md) | Cite-or-drop: a deterministic critic, structured output, report rendered in code |
| [0006](adr/0006-run-ledger-with-asynclocalstorage.md) | A run ledger through AsyncLocalStorage for cost and tracing |
| [0007](adr/0007-budget-guardrail-before-the-call.md) | The budget is reserved before each call, not counted after |
| [0008](adr/0008-evaluation-golden-set-metrics-and-judge.md) | Evaluation through a golden set, automated metrics and a cross-family LLM judge |
| [0009](adr/0009-llm-failover-and-circuit-breaker.md) | Per-call LLM failover across providers, a circuit breaker, then Olostep |
| [0010](adr/0010-prompt-injection-defense.md) | Prompt-injection defense: fence, policy, filter, measured by an eval probe |
| [0011](adr/0011-stage-checkpoints-and-resume.md) | Stage checkpoints, traces saved on failure, and resume by run id |
| [0012](adr/0012-verified-voice-of-the-customer.md) | Verified voice of the customer: verbatim quotes checked in code, fixed themes, pain matrix |
| [0013](adr/0013-competitor-time-machine-and-backtested-forecasts.md) | Competitor time machine: Wayback history read through Olostep, forecasts, point-in-time backtest, hash-chained ledger |
| [0014](adr/0014-input-router-before-the-pipeline.md) | An input router (free rules, then one small-model call) sends each message to the pipeline, a description run, a brief-only follow-up, or a zero-credit reply |
| [0015](adr/0015-abuse-limits-and-credit-quotas.md) | Abuse limits: body cap, per-user rate limit, one run at a time, per-user and global daily credit quotas, stop spending when the client leaves |
| [0016](adr/0016-shared-run-queue-and-credit-reservation.md) | Shared run queue on MongoDB, not BullMQ or Redis (3 slots, max 20 waiting, position and ETA), strict one run per user, credits reserved up front and settled to actual spend |

## 11. Known limits and next steps

- **The response cache is per process.** Checkpoints, snapshots, traces, prediction ledgers and limit counters are in MongoDB and shared by every instance, but the Olostep response cache lives in each server process (bounded to 24 h and 2,000 entries), so serverless instances don't share it. The next step is Redis behind the same `olo()` interface.
- **The golden set is small.** It has 4 startups with hand-curated competitor lists. Precision is measured; recall is not, because the curated lists are not exhaustive.
- **The judge is an LLM.** Its scores are a signal, not ground truth. They should be spot-checked by a human and are best used to compare versions over time.
- **Latency is mostly Groq free-tier waiting.** A paid tier or Claude would cut it to well under a minute with no code changes, using `LLM_PROVIDER`.
