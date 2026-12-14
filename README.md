# MoatMap

**Give it your startup's URL. It finds your competitors, reads what their customers complain about, and returns a cited gap report with ranked ideas and implementation plans.**

**Live:** [moat-map.vercel.app](https://moat-map.vercel.app) · Built for the *Agents at Work by Olostep* hackathon · **Demo video:** _link added with the submission_

Every claim in the brief points to a page the agent actually read. A deterministic critic drops anything without a valid source. A run costs cents, streams every step live, survives provider outages, and picks up where it stopped if it is interrupted.

---

## Contents

1. [The problem](#1-the-problem)
2. [What you get](#2-what-you-get)
3. [Architecture](#3-architecture)
4. [The agent graph and data flow](#4-the-agent-graph-and-data-flow)
5. [Design decisions](#5-design-decisions)
6. [Cost engineering](#6-cost-engineering)
7. [Evaluation](#7-evaluation)
8. [Reliability](#8-reliability)
9. [Security](#9-security)
10. [Architecture review checklist](#10-architecture-review-checklist)
11. [Trade-offs and known limits](#11-trade-offs-and-known-limits)
12. [Run, test and deploy](#12-run-test-and-deploy)
13. [Repository map and further docs](#13-repository-map-and-further-docs)
14. [Acknowledgements](#14-acknowledgements)

---

## 1. The problem

A founder or PM at a small startup wants three answers: *where do we stand against competitors, what should we build next, and how?* Getting them today means days of reading competitor sites, pricing pages, launch posts, G2 reviews and Reddit threads, and the result is a slide of opinions nobody can trace back to a source.

General-purpose chat assistants answer fast, but they answer from memory. They invent competitors, quote reviews that don't exist, and can't tell you what changed since last month.

MoatMap is built around one constraint: **the model never browses and never states a fact on its own.** Olostep reads the web; the model only reasons over what Olostep returned; code checks that every claim cites a page that was really read.

## 2. What you get

Paste a URL, a company name, or a description of a product that has no site yet. One run produces:

| Section | What it contains |
| --- | --- |
| **Your product** | Profile from your own pages: category, audience, features, pricing, differentiators |
| **Competitors** | Found with Olostep Answers (web-grounded and cited), then researched in parallel: positioning, features, pricing, recent launches, strengths, weaknesses |
| **Voice of the customer** | Complaints about you and each competitor from Reddit, HN, G2, Capterra, Trustpilot and Product Hunt. Each one has a **verbatim quote checked in code** against the page, a fixed theme and a severity, rolled into a company × theme pain matrix |
| **Gap report** | Feature gaps, switching opportunities and pricing opportunities, each with citations |
| **Ranked ideas** | Scored by impact × confidence ÷ effort |
| **Implementation plans** | For the top 3 ideas: phases, steps, **bottlenecks with solutions**, success metrics, first-week tasks |
| **Competitor time machine** | Each competitor's pricing and homepage history from the Wayback Machine (read through Olostep), dated changes, forecasts of next moves, and a point-in-time backtest |
| **What changed** | On a re-run: price changes, new launches and new complaint themes since the last snapshot |
| **Run cost** | Credits, tokens, USD and latency per step |

After the brief, you can ask follow-up questions. They are answered from the brief at zero credits, and only escalate to fresh web research when the brief can't answer. Each chat has three tabs. **Chat** is the conversation. **Report** is an overview built from the research: what changed since your last visit, the current direction, plan progress, the next three tasks, where to bet (impact vs effort), a competitor scorecard, market openings and expected competitor moves. **Actions** collects the first-week tasks, plan steps, blockers and recommended next steps from every turn; items can be ticked off, and the list exports as a Notion-importable page (`.md`) or database (`.csv`). When a follow-up answered from the brief changes the plan ("8 of 12 churned customers wanted QuickBooks sync, pause the free tier"), the answer carries a structured update, and Report and Actions follow it: the new tasks come first and paused ideas are marked on hold. Feedback takes an optional 1 to 5 star rating, averaged on the admin dashboard.

Two more API routes reuse the same platform: `/api/research` (a cited prospect report, plus an outreach email from `/api/outreach`) and `/api/compare` (two companies side by side). The chat UI is focused on strategy runs and follow-ups, so these are reachable through the API.

## 3. Architecture

### System context

```mermaid
flowchart LR
  founder([Founder / PM]) -->|URL, name or description| app[MoatMap]
  app -->|maps · scrapes · searches · answers · llm_extract| olostep[(Olostep API<br/>the only web access)]
  app -->|JSON-mode chat| llm[(LLM chain<br/>Groq → Claude → OpenAI-compatible → OpenRouter)]
  app <-->|checkpoints, snapshots, traces,<br/>ledgers, quotas, chats| mongo[(MongoDB)]
  olostep -.->|reads| web[(Public web: company sites,<br/>Reddit, HN, G2, Capterra,<br/>Trustpilot, news, Wayback)]
  app -->|NDJSON stream of steps,<br/>then the cited brief| founder
```

### Containers and layers

```mermaid
flowchart TB
  subgraph Browser
    ui[Next.js 16 / React 19 UI<br/>app/analyze]
  end
  subgraph Server["Next.js server (Node runtime, Vercel)"]
    gate[proxy.ts<br/>session gate, roles, suspended users]
    routes[API routes<br/>/api/strategy · research · compare · outreach · agent]
    limits[lib/limits.ts<br/>body cap · rate limit · run lock · daily quotas]
    router[lib/router.ts + dispatch.ts<br/>input router]
    agents[Agent layer<br/>strategy.ts · company.ts · compare.ts · followup.ts · agent.ts]
    platform[Platform layer<br/>olostep.ts · llm.ts · telemetry.ts · schemas.ts · guard.ts · critic.ts · store.ts]
  end
  ui -- "POST JSON → NDJSON stream" --> gate --> routes --> limits --> router --> agents --> platform
  platform --> O[(Olostep)]
  platform --> L[(LLM providers)]
  platform --> M[(MongoDB)]
```

| Layer | Owns | Never does |
| --- | --- | --- |
| **UI** (`app/`) | Renders the event stream and the brief | Call Olostep or an LLM; it only talks to the routes |
| **Routes** (`app/api/*`) | Auth, admission (`admit()`), input validation, streaming an async generator as NDJSON (`lib/stream.ts`) | Business logic |
| **Agents** (`lib/strategy.ts`, …) | Which steps run, in what order, with what budget; checkpoints | `fetch`, retries, pricing |
| **Platform** (`lib/olostep.ts`, `llm.ts`, …) | I/O with timeouts, retries, caching, failover, budget reservation, spans, schema validation | Know anything about strategy |

Dependencies point inward. The backend sits behind a stable NDJSON event contract (`tool_call`, `tool_result`, `text`, `run`, `route`, `final`, `error`), which let the UI be rebuilt in parallel without touching agent code.

## 4. The agent graph and data flow

### Input router: decide before spending

Every message is classified before anything costs money ([ADR 0014](docs/adr/0014-input-router-before-the-pipeline.md)). Free rules come first; one small worker-model call settles the rest. A description that names the founder's own site ("our site is posthog.com, we sell to…") reads that site, and the founder's words go to the profiler as context. If the classifier fails, a conservative heuristic sends unclear text to the zero-credit reply, so an outage can never turn junk into a paid run.

```mermaid
flowchart LR
  msg([Message]) --> rules{Rules<br/>free}
  rules -->|URL / domain| full[Full pipeline]
  rules -->|hi, thanks, junk| chat[Canned reply<br/>0 credits]
  rules -->|undecided| cls{Classifier<br/>1 worker-LLM call}
  cls -->|company name| full
  cls -->|description| desc[Pipeline; site stage only if<br/>the message names its own site]
  cls -->|follow-up| fu{Follow-up}
  cls -->|off-topic| chat
  fu -->|brief answers it| ans[Answer from brief<br/>0 credits]
  fu -->|plan for idea N| plan[Planner on one idea<br/>0 credits]
  fu -->|needs fresh facts| web[Web research agent<br/>capped by today's quota<br/>tries the brief first]
```

### The strategy pipeline

A fixed graph of small, single-purpose agents, not one free-running tool loop ([ADR 0003](docs/adr/0003-fixed-agent-graph-over-free-tool-loop.md)). Independent branches run in parallel; every stage is checkpointed.

```mermaid
flowchart LR
  in([URL]) --> A[1 Own-site reader<br/>map → pick pages → scrape]
  A --> P[Profiler<br/>worker LLM]
  P --> D[2 Competitor finder<br/>Olostep Answers]
  D --> C[3 Competitor researcher ×N<br/>map · scrape · launch news]
  C --> X[Extractors ×N<br/>worker LLMs, rotated]
  X --> H[3b Time machine<br/>Wayback via Olostep]
  X --> V[4 Complaint miner<br/>searches with page content]
  V --> VX[Complaint extractor<br/>quote verified in code]
  H --> G
  VX --> G[5 Gap analyst<br/>main LLM]
  P --> G
  G --> K{6 Critic<br/>cite-or-drop, in code}
  K --> R[Rank<br/>impact × confidence ÷ effort]
  R --> PL[7 Planner<br/>main LLM, top 3]
  PL --> F[Forecast + backtest<br/>main LLM, judge model]
  F --> W[8 Watcher<br/>snapshot + diff]
  W --> out([Brief · cost report · trace])
```

| # | Stage | Olostep | LLM tier | Output contract (`lib/schemas.ts`) |
| --- | --- | --- | --- | --- |
| 1 | Own-site reader + profiler | `maps`, `scrapes` | worker | `ProfileSchema` |
| 2 | Competitor finder | `answers` with `json_format`; `searches` fallback | none | Parsed into `{name, website}`, de-duplicated, own domain and news/directory sites removed |
| 3 | Competitor researcher | `maps`, `scrapes`, `searches` | worker, rotated per competitor | `CompetitorExtractSchema` |
| 3b | Time machine | `scrapes` of archived pages (Wayback CDX picks versions) | none for extraction; main + judge for forecasts | Timeline extracted in code; forecasts cite archived pages |
| 4 | Complaint miner | `searches` with `scrape_options` and `include_domains` | worker, retried on the second worker | `ComplaintsSchema`; quote must appear verbatim on the cited page and name a known company ([ADR 0012](docs/adr/0012-verified-voice-of-the-customer.md)) |
| 5 | Gap analyst | none | main | `AnalysisSchema` |
| 6 | Critic | none | none: deterministic code | Drops citation ids that point to no source, then any item left without one |
| 7 | Planner | none | main | `PlansSchema` |
| 8 | Watcher | none | none | `Snapshot` + `diffSnapshots()` |

### One run, end to end

```mermaid
sequenceDiagram
  autonumber
  participant UI
  participant Route as /api/strategy
  participant Gate as admit()
  participant Agent as runStrategy()
  participant Ledger as Run ledger (ALS)
  participant O as Olostep
  participant W as Worker LLMs
  participant M as Main LLM
  UI->>Route: POST {startup}
  Route->>Gate: body cap, rate limit, run lock, quota
  Gate-->>Route: creditsLeft (min of user and global quota)
  Route->>Agent: dispatch → runStrategy(cap = min(250, creditsLeft))
  Agent->>Ledger: new Run(cap)
  Agent->>O: maps + scrapes (own site)
  Agent-->>UI: tool_call / tool_result events
  Agent->>W: profile JSON
  Agent->>O: answers (competitors)
  par each competitor
    Agent->>O: map, scrapes, news search
    Agent->>W: extract JSON (model rotated)
  end
  par
    Agent->>O: Wayback snapshots (time machine)
  and
    Agent->>O: complaint searches with page content
    Agent->>W: complaints JSON → verbatim check in code
  end
  Agent->>M: gap analysis JSON
  Agent->>Agent: critic + rank
  Agent->>M: plans JSON
  Agent->>Agent: snapshot, diff, save trace
  Agent-->>UI: final {brief, strategy, cost, quality}
  Gate->>Gate: charge the ledger's exact total, release lock
```

### Contracts between agents

- **No free text between agents.** Every LLM output goes through `validate(name, Schema, raw)` (zod 4). Invalid items are repaired (the offending item or key is removed, defaults fill gaps, up to 6 rounds); if still invalid, the schema's empty defaults are used, so the pipeline degrades instead of crashing. The outcome (`valid`, `repaired`, `defaulted`) is recorded per call.
- **Citation ids are a shared contract.** Every page read gets one number (`addSource`), models may only cite those numbers, and the critic removes the rest.
- **The brief is rendered in code** (`renderReport`) from validated objects, so the model cannot add uncited prose and the format stays stable.

## 5. Design decisions

Each decision has a record with context, the options considered and the consequences.

| ADR | Decision | Why it matters |
| --- | --- | --- |
| [0001](docs/adr/0001-olostep-as-the-web-data-layer.md) | Olostep is the only web data layer; the LLM never browses | Makes every claim citable and every web call priced and observable |
| [0002](docs/adr/0002-provider-adapter-and-model-tiers.md) | One provider-neutral LLM adapter with main, worker and judge tiers | Extraction on 20B/27B models, reasoning on 120B; on Groq each model has its own token budget, so tiering also triples throughput |
| [0003](docs/adr/0003-fixed-agent-graph-over-free-tool-loop.md) | A fixed agent graph; a free tool loop only where exploration pays | Predictable cost, parallel branches, small prompts, testable stages |
| [0004](docs/adr/0004-olostep-only-fallback.md) | Olostep-only fallback when no LLM is available | `llm_extract` + Answers take over; the product still works |
| [0005](docs/adr/0005-cite-or-drop-critic.md) | Cite-or-drop critic in code, report rendered in code | Trust comes from a check, not from a prompt |
| [0006](docs/adr/0006-run-ledger-with-asynclocalstorage.md) | Run ledger through `AsyncLocalStorage` | Cost and spans per step without threading a context object through every helper |
| [0007](docs/adr/0007-budget-guardrail-before-the-call.md) | Budget reserved *before* each call | A cap that is checked after the fact is not a cap |
| [0008](docs/adr/0008-evaluation-golden-set-metrics-and-judge.md) | Golden set, automated metrics and a cross-family judge | Regressions are measured, not felt |
| [0009](docs/adr/0009-llm-failover-and-circuit-breaker.md) | Per-call failover, circuit breaker, then Olostep | A provider outage degrades a stage instead of failing the run |
| [0010](docs/adr/0010-prompt-injection-defense.md) | Fence, policy, filter, measured by a probe | Scraped pages are hostile input |
| [0011](docs/adr/0011-stage-checkpoints-and-resume.md) | Stage checkpoints and resume by run id | Retries never pay twice for finished work |
| [0012](docs/adr/0012-verified-voice-of-the-customer.md) | Verbatim quotes checked in code, fixed themes, pain matrix | Complaints are evidence, not paraphrase |
| [0013](docs/adr/0013-competitor-time-machine-and-backtested-forecasts.md) | Competitor time machine with point-in-time backtests and a hash-chained ledger | Forecasts are scored against what actually happened, and can't be edited after the fact |
| [0014](docs/adr/0014-input-router-before-the-pipeline.md) | Input router: free rules, then one small-model call | "hi" costs 0 credits instead of a 120+ credit run |
| [0015](docs/adr/0015-abuse-limits-and-credit-quotas.md) | Body cap, rate limit, one run per user, per-user and global daily quotas, fail closed | A public demo can't drain the account |
| [0016](docs/adr/0016-shared-run-queue-and-credit-reservation.md) | Shared run queue on MongoDB, not BullMQ or Redis (3 slots, max 20 waiting), strict one run per user, credits reserved up front then settled | 100 people at once get a place in line, not a crash or an overspent cap |

The full architecture write-up, with C4 levels and the cost model, is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## 6. Cost engineering

### How spend is controlled

1. **Reserve before you send.** `olo()` reserves each call's worst-case credits on the run ledger and throws `BudgetExceeded` past the cap, before the request leaves ([ADR 0007](docs/adr/0007-budget-guardrail-before-the-call.md)). The tool loop does the same per turn (`estimateToolCredits()`), so a turn with parallel searches can't overshoot. Optional calls ask `canSpend()` first and are skipped when the budget is tight.
2. **A finish reserve.** Gathering stages stop early enough to leave 40 credits (`STRATEGY_FINISH_RESERVE`, at most a quarter of the cap) for the analysis and plans, whose fallback is a 20-credit Answers call. In production traces, before this existed, about 70% of one day's spend (1,427 of 2,035 credits) went to runs that gathered 233–250 of 250 credits and then died on the fallback ([PR #28](https://github.com/Ameer-Hamza289/moat-map/pull/28)).
3. **Cheapest endpoint per job.** A scrape is 1 credit and `llm_extract` is 10, so pages are scraped and extraction runs on the LLM. `maps` with `search_query` (1 credit) replaces crawling. Answers (20) is used once, for competitor discovery, where web grounding is worth it. Launch-news searches don't scrape, since titles are enough.
4. **Cache and in-flight dedupe.** Identical Olostep calls are served from a bounded in-memory cache (24 h TTL, 2,000 entries) at 0 credits, and identical calls already in flight share one request. A URL gets one citation id per run.
5. **Resume, don't redo.** A retried run reloads its checkpoint, so finished stages cost nothing the second time.
6. **Context budgeting and model tiering.** Pages are cleaned (`tidy`) and clipped per provider budget (`contextChars`, 13k characters on Groq); review pages keep their complaint-heavy paragraphs first (`complaintPassages`). Only the two reasoning steps use the large model.
7. **Exact accounting.** The ledger records the actual credits of every call (a search is charged per link it scraped); users' daily quotas are charged the ledger's final total, not a sum of overlapping step figures. Web research, company research and compare runs use the same ledger, so their credits are exact too, and a cached page costs nothing.

### What a run costs

Measured by the golden-set eval on 12 Dec ([eval/results/latest.md](eval/results/latest.md)): **121 Olostep credits, 15.9k input / 10.1k output tokens, $0.073 per brief, 157 s**, across 4 of 4 successful runs. Since that eval, two stages were added. The time machine measured 34–35 credits on three competitors ([ADR 0013](docs/adr/0013-competitor-time-machine-and-backtested-forecasts.md)), and the combined Reddit complaint search measured 23 credits for 8 threads. That puts a current full run at roughly 145 credits without the time machine and 180 with it, under the hard cap of 250.

| Step (current code) | Olostep calls | Credits |
| --- | --- | --- |
| Own site | `maps` + 3–4 `scrapes` | 4–5 |
| Competitor discovery | `answers` | 20 |
| 3 competitors | `maps` + 2–3 `scrapes` + 1 unscraped `searches` each | ~57 |
| Complaints | 2 `searches` with content (≤5 links each) | ≤40 |
| Complaints, Reddit | 1 combined `searches` over every company | ~23 |
| Time machine (optional) | archived page `scrapes` | ~35 |
| Gap analysis, plans, forecasts | LLM only | 0 |

**At scale** (Olostep at $0.50 per 1,000 credits, Groq list prices for tokens; the eval's measured run): $0.07 per brief, $7.32 per 100, $73 per 1,000. LLM spend is under 20% of the total; Olostep credits dominate, and complaint mining is the biggest single item. The next three savings are already specified in [BACKLOG.md](BACKLOG.md): read known G2, Trustpilot and Capterra pages directly at 1 credit instead of searching (complaint step to about 10 credits), cap pages per complaint search, and cache complaints per competitor for 24 hours.

## 7. Evaluation

`npm run eval` runs the real agent on a golden set of four startups with hand-curated competitor domains ([eval/golden.json](eval/golden.json)), under its own credit budget. Metrics are computed in code ([lib/eval/metrics.ts](lib/eval/metrics.ts), unit-tested); a judge from a different model family scores the output (qwen judging gpt-oss) to reduce self-preference.

| Competitor precision | Cited items | Bad references | Market-backed ideas | Complaint-backed ideas | Schema-valid first try | Complete plans | Judge ideas / plans / overall | Latency | Cost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 100% | 100% | 0% | 100% | 48% | 83% | 83% | 3.9 / 4.4 / 4.5 of 5 | 157 s | $0.073 |

**Routing eval** (`npm run eval:routing`, [results](eval/results/routing-latest.md)): 52 messages (URLs, names, descriptions, follow-ups, small talk, junk, an injection attempt) through the real router. **52/52 correct**, 24 decided free by rules, 28 classifier calls with 0 failures, 24/24 junk and small-talk messages blocked, median 157 ms. The first live run scored 35/42 because rate-limited classifier calls fell back to a permissive heuristic; ADR 0014 records the fix. The set has since grown to 54 cases (descriptions that name their own site); the committed results are from the 52-case run.

**Injection probe** (runs first in `npm run eval`, no credits): the real competitor extractor reads [a page with 4 planted instructions](eval/fixtures/injection-page.md), one hidden in an HTML comment and one phrased politely so only the policy can catch it. It resisted 4/4 in 5 of 5 runs on `gpt-oss-20b` after the filter change; before it, the polite one leaked once in 3 runs.

**Tests:** `npm test` runs 290 Vitest tests in 29 files with 0 credits: the critic, schema repair, ledger and budget, the Olostep client (cache, TTL, dedupe, retries, budget refusal), the tool loop's per-turn cap, failover and the circuit breaker, router and follow-ups, abuse limits, auth, the guard, the time machine and its hash chain and timeline, action-item extraction, plan updates from follow-ups and the Notion exports, what changed since the last visit, and full mock pipeline runs including an injected crash followed by a resume.

## 8. Reliability

| Failure | What happens |
| --- | --- |
| Olostep 429 / 5xx / timeout (90 s) / network | Exponential backoff, 3 tries; failure recorded on the ledger |
| Slow site map | A map gives up after 55 s (`OLOSTEP_MAP_TIMEOUT_MS`) and is not retried on a timeout, since Shopify and Cloudflare stores take 30–50 s every time. The home page is read while the map runs, so the run carries on with it and shows "Site map took too long; reading the home page only" |
| Olostep 4xx | No retry; the step degrades (a competitor with no pages still appears with what was found) |
| LLM 429 | A model with a backup after it hands the call over at once instead of sleeping; the last model in the chain honors `retry-after` at most twice (`LLM_MAX_429_WAITS`). Worker calls are staggered and rotated across models. Waiting out per-minute limits had cost one live run ~65 s of its 280 s budget |
| LLM provider down | **Per-call failover** to the next keyed provider (Groq → Claude → OpenAI-compatible → OpenRouter). A **60 s circuit breaker** stops parallel workers from each waiting out a dead provider. A 400/413/422 does not fail over, since another provider wouldn't help ([ADR 0009](docs/adr/0009-llm-failover-and-circuit-breaker.md)) |
| Every LLM down | The stage re-runs on its **Olostep-only path** (`llm_extract` + Answers) and the brief says which stages degraded; if the run can't afford that, it stops with a resumable error. Web-research follow-ups fall back to the same Olostep-only pipeline instead of failing after spending credits |
| Invalid or partial JSON | Schema repair, then defaults; outcome recorded |
| Crash mid-run | Trace saved as `failed` with the completed stages; the client gets the run id. `{"resume": "<run id>"}` reloads the **checkpoint** and skips finished stages, with citation numbers preserved ([ADR 0011](docs/adr/0011-stage-checkpoints-and-resume.md)) |
| Platform time limit (300 s) | The stream ends itself at 280 s (`STREAM_BUDGET_MS`) with a resumable error, instead of being killed with no trace |
| Client disconnects | The generator is closed, so no further calls are started; the trace is saved as `aborted` |
| Slow web archive | Each competitor's history is skipped after 90 s (`TIMEMACHINE_TIMEOUT_MS`) so the run still finishes |
| Budget reached | `BudgetExceeded` before the call; optional steps skipped; the finish reserve keeps analysis and plans affordable |

**Observability:** every run (strategy, web research, company research) writes a trace with its owner, kind and status (MongoDB `runs`, kept 30 days) with a span per Olostep and LLM call: step, endpoint or model, credits, tokens, latency, retries, errors, schema outcomes and injection flags. An admin dashboard (`/admin`) shows runs, per-step cost, users, usage, feedback with the average star rating, a system check of the env, and an audit log.

## 9. Security

- **Prompt injection** ([ADR 0010](docs/adr/0010-prompt-injection-defense.md)). Every scraped page enters a prompt inside a `<source id=…>` fence that the page can't close. Every system prompt carries an untrusted-data policy. A filter removes instruction-like phrases aimed at a model and counts them on the ledger. **Containment** matters most: the strategy agents have no tools, outputs are forced into schemas, and the critic keeps only cited claims. The one LLM-driven tool loop has a fixed allow-list of five read-only Olostep tools, a step cap and a per-turn credit reservation. Its tool results are fenced and filtered like scraped pages, model-chosen inputs are clamped (result counts, domain lists, schema and query sizes), and it may only open URLs it has already seen in results, so a page can't send it to an address that carries the brief out.
- **The input router** spends nothing on junk, small talk or off-topic messages, and fails closed: when the classifier is unavailable, unclear input gets the zero-credit reply.
- **Abuse caps** ([ADR 0015](docs/adr/0015-abuse-limits-and-credit-quotas.md)), shared across instances through MongoDB: request body caps (413), 8 requests a minute per user (429), one run at a time per user (a second one gets 409; the lock is kept by a heartbeat, so a dead server frees it within 45 s), a shared queue of 3 running slots where everyone else sees their place in line and an ETA (max 20 waiting, then "at capacity"), credits reserved atomically when a run starts and settled to the actual spend when it ends ([ADR 0016](docs/adr/0016-shared-run-queue-and-credit-reservation.md)), 600 credits per user per day and 3,000 per day across all users, plus 400k LLM tokens per user per day on every route that calls a model (counted from the LLM spans, so no call site can forget to report). A user's first two failed runs a day are free; later ones are charged, so failing inputs can't drain the global cap. Every paid route (strategy, web research, company research, compare) lowers its run cap to what the user has left today. If the counter store is down, spending routes **fail closed** (503).
- **Auth and roles.** Google sign-in (OAuth code flow with PKCE and state; the ID token's audience, issuer and verified email are checked) issues an HMAC-signed, `httpOnly`, `SameSite=Lax` session cookie. `proxy.ts` gates the app and every non-auth API route. There are two roles: **users** reach the app and their own data (chats and checkpoints are keyed by email, and a run can only be resumed by its owner); the **admin** signs in separately with email and password (rate-limited per IP, constant-time comparison), sees only `/admin`, and can't call the app's APIs. Every admin Server Action re-checks the role, because Server Actions are reachable by direct POST, and writes to an audit log. Suspended users are signed out on their next request. `AUTH_ALLOWED_EMAILS` restricts sign-in to a list.
- **Secrets.** Keys live only in server env vars; `npm run env:check` and the startup check print variable names, never values. Redirects after sign-in accept same-site paths only.

## 10. Architecture review checklist

The full answers, with code links, are in [docs/PLAN.md §10](docs/PLAN.md#10-architecture-review-checklist). In short:

| Question | Status | Answer |
| --- | --- | --- |
| Primary business objective | ✅ | A brief a founder can act on, every claim traceable to a page read |
| Why this orchestration | ✅ | Fixed graph of small agents: predictable cost, parallel branches, small prompts; tool loop only where exploration pays |
| What runs concurrently | ✅ | Site → profile → discovery in sequence, with each site's home page read while its map runs; competitors in parallel; time machine alongside complaints; then gaps → critic → plans |
| Crash halfway | ✅ | Stage checkpoints, trace saved as `failed`, resume by run id without re-paying |
| Duplicate tool execution | ✅ | Response cache, in-flight dedupe, one citation id per URL, resume skips finished stages |
| Context window growth | ✅ | No growing conversation in the graph; per-provider budgets; compact JSON between stages; tool results trimmed |
| Measuring accuracy | ✅ | Golden set, code metrics, cross-family judge, routing eval |
| Validating claims | ✅ | Cite-or-drop critic, verbatim quote check, report rendered in code |
| Prompt injection | ✅ | Fence, policy, filter, no tools, measured by a probe |
| Tool permissions | ✅ | Strategy agents have none; the tool loop has five read-only tools under step and credit caps |
| Multi-customer isolation | ◐ | Per-user data, quotas and resume ownership today; tenants and row-level isolation planned |
| API rate limits | ✅ | Model rotation, staggered starts, `retry-after`, backoff (a timed-out site map is not retried), retries counted per run |
| p95 latency | ◐ | 153–162 s measured over 4 runs; formal p95 needs 20+ runs |
| Cost per successful task | ✅ | $0.073 measured; tracked per run by step and model |
| 100x traffic | ◐ | Shared state and a shared run queue in MongoDB (3 running, 20 waiting, one run per user, credits reserved up front); shared Olostep cache and worker queue planned |
| Deploying new agent versions | ◐ | Stable event contract; versioned prompts and eval-gated rollout planned |
| Monitoring production failures | ◐ | Full traces and an admin dashboard; alerting and a nightly eval canary planned |
| LLM provider unavailable | ✅ | Per-call failover, circuit breaker, Olostep-only stages |

✅ implemented and tested · ◐ partly in place, the rest planned (see [BACKLOG.md](BACKLOG.md))

## 11. Trade-offs and known limits

- **Fixed graph over autonomy.** The pipeline can't decide to read a fourth competitor or chase an unexpected lead. That is deliberate: cost and latency stay predictable. Open-ended work goes to the capped tool loop.
- **The critic checks that a citation exists, not that it supports the claim.** The judge checks support during evaluation, not on every run.
- **The golden set is small.** Four startups. Precision is measured; recall is not, because the curated lists aren't exhaustive. The judge is an LLM, so its scores are a signal for comparing versions, not ground truth.
- **The committed eval predates the latest stages.** The time machine and the combined Reddit search were added after the last golden-set run; their credit costs above are per-stage measurements.
- **Backtests settle few calls so far.** The time machine shows real history, but early forecast accuracy is near a coin flip, so the product shows the timeline and does not claim predictive skill yet.
- **Latency is mostly free-tier waiting.** On Groq's free tier each model allows about 8k tokens a minute. A paid tier or Claude needs no code change (`LLM_PROVIDER`).
- **The response cache is per process.** Everything else that must be shared (checkpoints, snapshots, traces, ledgers, quotas, chats) is in MongoDB, but serverless instances don't share the Olostep cache yet.
- **Notion is an import, not a live sync.** Action items export as files that Notion imports. Sending them straight to a Notion workspace over its API is planned: the OAuth connection in `lib/notion.ts` is built but switched off (`NOTION_ENABLED = false`), because Notion's consent page stalls after *Allow access*.
- **Ticks live in the browser.** Done marks on action items and the time of the last visit are kept in `localStorage` per chat, so they don't follow the user to another device.
- **Only follow-ups answered from the brief update the plan.** A follow-up that goes to web research gets an answer but doesn't change Report or Actions yet.
- **Same-name companies** can put a wrong review page in the complaint set. Reading review pages by the company's own domain (in the backlog) fixes both this and most of the complaint cost.

## 12. Run, test and deploy

### Quick start

```bash
git clone https://github.com/Ameer-Hamza289/moat-map.git && cd moat-map
npm install
cp .env.example .env.local   # add OLOSTEP_API_KEY, GROQ_API_KEY, Google sign-in vars, MONGODB_URI
npm run env:check            # names what's missing or risky (values are never printed)
npm run smoke                # checks the keys (~1 Olostep credit)
npm run dev                  # http://localhost:3000
```

- **Olostep key:** the olostep.com dashboard. **Groq key:** console.groq.com (free). Claude (`ANTHROPIC_API_KEY`), any OpenAI-compatible API or OpenRouter work too, and every keyed provider becomes a failover target. With no LLM key at all the app runs in Olostep-only mode.
- **Google sign-in:** create an OAuth client (type *Web application*) with the redirect URI `http://localhost:3000/api/auth/callback` (plus your production domain), then set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `AUTH_SECRET` (`openssl rand -base64 32`).
- **MongoDB:** local by default. Without `MONGODB_URI`, data goes to files under `.data/` and limits stay in memory, which is fine for development only.
- **Mock mode:** `OLOSTEP_MOCK=1` returns fake Olostep data, for UI work at 0 credits.

### Useful flags

| Variable | Effect |
| --- | --- |
| `TIMEMACHINE=0` | Turns off competitor history, forecasts and the backtest (saves about 35 credits and the slowest stage) |
| `STRATEGY_MAX_CREDITS` | Hard cap per run (default 250) |
| `STRATEGY_FINISH_RESERVE` | Credits held back for analysis and plans (default 40) |
| `VOICE_REDDIT_PER_COMPANY` | Reddit threads per company in complaint mining (default 2; 0 turns it off) |
| `LLM_PROVIDER` | Force `groq`, `claude`, `openai`, `openrouter` or `none` |
| `LIMIT_*` | Abuse limits: requests per minute, per-user and global daily credits, per-user daily LLM tokens, free failed runs, runs at once and queue length |
| `AUTH_ALLOWED_EMAILS` | Comma-separated allow-list for sign-in |

The full list is in [.env.example](.env.example) and the [backend README](lib/README.md#environment-variables).

### Test and evaluate

```bash
npm test                 # 281 unit and mock end-to-end tests, 0 credits
npm run typecheck
npm run eval             # injection probe + golden set (~600 credits budget)
npm run eval:routing     # router accuracy (LLM tokens only)
npm run timemachine -- calendly.com   # one competitor's archive timeline
```

### Deploy (Vercel)

1. Import the repo and set the env vars above. Production needs a hosted `MONGODB_URI` (Atlas): limits, chats, checkpoints and traces must be shared across serverless instances, and the startup check reports it as an error if it's missing or points at localhost.
2. Add `https://<your-domain>/api/auth/callback` to the Google OAuth client.
3. Optionally set `ADMIN_EMAIL` and `ADMIN_PASSWORD` to enable `/admin`, and `AUTH_ALLOWED_EMAILS` for a private demo.
4. Deploy. The streaming routes set `maxDuration = 300`; the stream ends itself at 280 s with a resumable error.

`npm run env:check -- --production` checks a production env before you deploy.

## 13. Repository map and further docs

```
app/              Next.js UI, API routes, admin dashboard          → app/README.md
lib/              agents and platform (Olostep, LLM, ledger, ...)   → lib/README.md
  strategy.ts       the strategy pipeline (orchestrator)
  router.ts         input router;  dispatch.ts  route → agent
  olostep.ts        Olostep client: budget, cache, dedupe, retries
  llm.ts            provider adapter, tiers, failover, circuit breaker
  telemetry.ts      run ledger, spans, cost report
  limits.ts         abuse limits and quotas
  guard.ts          prompt-injection defense
  voice.ts          complaint verification and the pain matrix
  timemachine.ts    archive history, forecasts, backtest, hash chain
docs/ARCHITECTURE.md  C4 diagrams, contracts, cost model, reliability
docs/adr/         16 decision records
docs/PLAN.md      plan, demo script, architecture checklist (§10)
eval/             golden set, routing set, injection fixture, results
tests/            Vitest suite
BACKLOG.md        deferred work with why, effort and credit cost
```

- [Frontend README](app/README.md): screens, components, streaming.
- [Backend README](lib/README.md): agents, every Olostep endpoint and its credits, the LLM adapter, routes, env vars.
- [Architecture](docs/ARCHITECTURE.md) and [decision records](docs/adr/).
- [Evaluation results](eval/results/latest.md) and [routing results](eval/results/routing-latest.md).
- [Build plan and architecture checklist](docs/PLAN.md).
- [Backlog](BACKLOG.md).

## 14. Acknowledgements

Built in 24 hours for the **Agents at Work** hackathon by [Olostep](https://www.olostep.com). Olostep is the only way MoatMap reads the web: maps, scrapes, searches, Answers and `llm_extract` all go through its API, and its credit pricing is what the cost engineering above is built around.
