# Backend: AI agents + Olostep

Everything server-side lives in `lib/`. The API routes in `app/api/` are thin wrappers that stream what these functions yield.

## API routes

| Route | Body | Returns | Code |
| --- | --- | --- | --- |
| `POST /api/strategy` | `{ startup }`, a URL or name; `{ resume, competitors? }` to continue | NDJSON stream; `final` carries the strategy brief and structured data | `strategy.ts` |
| `POST /api/research` | `{ company }` | NDJSON stream; `final` carries the cited company report | `company.ts` |
| `POST /api/compare` | `{ a, b }` | NDJSON stream; `final` carries the comparison and both reports | `compare.ts` |
| `POST /api/outreach` | `{ company, report, sender }` | JSON `{ subject, body, writer, credits }` | `outreach.ts` |
| `POST /api/agent` | `{ goal }` | NDJSON stream; the web-research agent used for follow-ups that need fresh facts | `agent.ts` / `pipeline.ts` |

Supporting routes:

| Route | What it does | Code |
| --- | --- | --- |
| `GET /api/chats`, `PUT /api/chats/:id` | List the user's chats for the sidebar; save a chat (`{ title, turns }`) | `db.ts` |
| `GET /api/usage` | `{ left, limit }`: the user's credits left today | `limits.ts` |
| `POST /api/feedback` | `{ type, message?, rating? }`: a message, a 1-5 star rating, or both | `ratings.ts`, `db.ts` |
| `GET /api/auth/google`, `GET /api/auth/callback`, `POST /api/auth/logout` | Google sign-in (OAuth code flow with PKCE) and sign-out | `auth.ts` |
| `POST /api/auth/admin` | Admin email and password sign-in | `auth.ts` |
| `/api/notion`, `/api/notion/connect`, `/api/notion/callback` | Direct Notion connection. Built but switched off in the UI (`NOTION_ENABLED = false`); action items export as files instead | `notion.ts` |

All routes run on the Node runtime. Streaming routes set `maxDuration = 300`.

## Modules

| File | Role |
| --- | --- |
| `strategy.ts` | The strategy pipeline (below) |
| `router.ts`, `dispatch.ts` | Input router ([ADR 0014](../docs/adr/0014-input-router-before-the-pipeline.md)) and the route → agent dispatch |
| `followup.ts` | Follow-ups on a brief: answer from the brief, plan one idea, or escalate to web research |
| `agent.ts`, `tools.ts`, `pipeline.ts` | The capped web-research tool loop, its five read-only Olostep tools, and its Olostep-only fallback |
| `company.ts`, `compare.ts`, `outreach.ts` | Company research, side-by-side compare, outreach email |
| `voice.ts`, `timemachine.ts`, `critic.ts`, `guard.ts` | Complaint verification, competitor history, cite-or-drop, prompt-injection defense |
| `olostep.ts`, `llm.ts`, `pricing.ts` | Olostep client, LLM adapter with failover, token prices |
| `telemetry.ts`, `schemas.ts`, `store.ts`, `stream.ts` | Run ledger and spans, zod contracts, checkpoints/snapshots/traces, NDJSON streaming |
| `limits.ts` | Abuse limits and daily quotas ([ADR 0015](../docs/adr/0015-abuse-limits-and-credit-quotas.md)), shared run queue and credit reservation ([ADR 0016](../docs/adr/0016-shared-run-queue-and-credit-reservation.md)) |
| `auth.ts`, `admin.ts`, `password.ts` | Sessions and roles, admin helpers and audit log, scrypt hashing (used only by `seed:admin`) |
| `db.ts`, `ratings.ts`, `notion.ts`, `env.ts`, `config.ts` | MongoDB collections, star ratings, the switched-off Notion client, env check, product config |

## The strategy agent (`strategy.ts`)

`runStrategy(input)` is an async generator. It yields `tool_call` and `tool_result` events while it works, and a `final` event at the end.

| # | Agent step | Olostep | LLM |
| --- | --- | --- | --- |
| 1 | **Own-site reader**: resolve a name to a URL if needed, map the site, pick home/pricing/product/about with `pickPages()`, then scrape | `searches` (name only), `maps`, `scrapes` | worker model: product profile JSON |
| 2 | **Competitor finder**: ask for the closest direct competitors with domains. Falls back to an "alternatives" search. A re-run reuses the competitors from the last snapshot. In the app (`review`), the run then pauses with a `competitors` event so the user can confirm, remove or add (up to 6); `{ resume, competitors }` continues from the checkpoint with that list. | `answers` (`json_format`) | none |
| 3 | **Competitor researcher**, run for each competitor in parallel: map, pricing/product pages, launch-news search | `maps`, `scrapes`, `searches` | worker models, rotated: positioning, features, pricing, launches, strengths, weaknesses |
| 4 | **Complaint miner**: search review and forum sites for you and for competitors, with page content included | `searches` + `scrape_options` + `include_domains` | worker model: complaints, each tied to a source; retries on the second worker |
| 5 | **Gap analyst**: feature gaps, switching and pricing opportunities, and 5–7 ideas rated impact/effort/confidence (1–5) | none | main model, JSON |
| 6 | **Critic** (code): removes citation ids that don't exist, then drops any gap, opportunity or idea left without evidence. Ideas are ranked by `impact × confidence ÷ effort`. | none | none |
| 7 | **Implementation planner** for the top `STRATEGY_PLANS` ideas: goal, phases with steps and durations, bottlenecks → solutions, metrics, first week | none | main model, JSON |
| 3b | **Time machine** (`timemachine.ts`), alongside step 4: Wayback CDX index → up to 5 archived versions each of every competitor's home and pricing page, plus sitemaps a year apart; prices, plans, headline and terms read in code into a dated timeline | `scrapes` on `web.archive.org` (markdown + html) | none |
| 7b | **Forecaster + backtest**: up to 3 cited predictions per competitor; the same forecaster from a cutoff 12 months ago, judged in code against later versions (Brier score); open calls kept in a hash-chained ledger | none | main model; judge model |
| 8 | **Watcher**: save a snapshot to `.data/strategy/<host>.json` and diff it against the last one. Reports price-point changes, launches with new source URLs, and new complaint themes. | none | none |

Every page Olostep reads becomes a numbered source. The LLM may only cite those numbers, and `renderReport()` builds the markdown from the structured JSON, so the format is stable.

**Without an LLM key:**
- Olostep `llm_extract` profiles the product and the competitors.
- Olostep Answers writes the gap analysis and the plans.

## Other agents

- **`company.ts`, company research.** It runs search → map → parallel scrapes, a news search and a hiring-signals `llm_extract`. A tool-use writer agent (`agent.ts`) then writes the cited report and can call Olostep tools to fill gaps. The citation critic in `critic.ts` removes uncited bullets.
- **`compare.ts`.** Researches both companies (reusing the cache), then writes a side-by-side comparison with `[A n]`/`[B n]` citations.
- **`outreach.ts`.** Writes an email from the report only.
- **`agent.ts`.** A provider-neutral tool-use loop. It enforces the step and credit caps, runs tools in parallel, trims tool results to fit the model's context, and retries once with smaller results on a 413.

## Olostep client (`olostep.ts`)

| Helper | Endpoint | Credits |
| --- | --- | --- |
| `searchWeb(q, {limit, scrape, includeDomains})` | `POST /v1/searches` | 15 (+~1 per result when scraping) |
| `mapSite(url, query, topN)` | `POST /v1/maps` | 1 |
| `readUrl(url)` | `POST /v1/scrapes` (markdown) | 1 |
| `extractFromUrl(url, schema, prompt)` | `POST /v1/scrapes` with `llm_extract` | 10 |
| `quickAnswer(task, shape)` / `olo('/answers', …)` | `POST /v1/answers` | 20 |
| `crawlSite`, `retrieveContent`, `creditsInfo` | `/v1/crawls`, `/v1/retrieve`, `/v1/user/credits/info` | |

The client also handles:
- Retries on 429 and 5xx.
- An **in-memory cache** keyed by endpoint and body, so repeat calls are free.
- `parseJsonContent()`, because `json_content` arrives as a string.
- `OLOSTEP_MOCK=1`, which returns fake data.

Every agent step reports its credits, and runs stop spending at their cap.

## LLM adapter (`llm.ts`)

There is one `chat()` interface for every provider: system prompt, messages, optional tools, and optional JSON mode.

| Provider | Key | Main model | Worker models |
| --- | --- | --- | --- |
| Groq (default) | `GROQ_API_KEY` | `openai/gpt-oss-120b` | `openai/gpt-oss-20b`, `qwen/qwen3.8-27b` |
| Claude | `ANTHROPIC_API_KEY` | `claude-opus-5-5` (adaptive thinking) | `claude-haiku-5-5` |
| OpenAI-compatible | `OPENAI_API_KEY` + `LLM_BASE_URL` | `gpt-5` | same as main |

How the adapter works:
- **Tiers:** `getLLM('main')` is used for gap analysis, plans and report writing. `getLLM('worker', slot)` is used for extraction, and the slot rotates across worker models.
- **Why workers:** Groq's free tier allows about 8k tokens per minute *per model*, so spreading extraction across models runs it in parallel without hitting 429s.
- **Prompt size:** inputs are trimmed to `contextChars` (13,000 characters for Groq).
- **Rate limits:** on a 429, a model with a backup after it hands the call over at once; the last model waits out `retry-after` at most `LLM_MAX_429_WAITS` times.
- **Groq JSON errors:** when Groq rejects invalid JSON (`json_validate_failed`), the call retries in plain mode and parses leniently.
- **Model output:** `<think>` tags and 【n】 citations are normalized.

## Cost, reliability and evaluation

- **`telemetry.ts`, the run ledger.** Every Olostep and LLM call is recorded as a span on the current run and step, using `AsyncLocalStorage`. A span holds credits, tokens, latency, retries and errors.
  - `report()` gives the cost by step and by model, in credits, tokens and USD.
  - Traces are saved to MongoDB (`runs`, kept 30 days), or to `.data/runs/` without `MONGODB_URI` (`store.ts`).
  - The brief ends with a "Run cost" table.
- **Budget guardrail.** `olo()` reserves each call's worst-case credits before sending it and throws `BudgetExceeded` past the run cap. The tool loop (`agent.ts`) does the same per turn with `estimateToolCredits()`, so parallel tool calls can't overshoot its cap. Identical calls already in flight share one request, and cache hits count as 0 credits. The response cache is bounded: entries expire after 24 h (`OLOSTEP_CACHE_TTL_MS`) and the oldest are evicted past 2,000 (`OLOSTEP_CACHE_MAX`).
- **`schemas.ts`.** Zod contracts check every LLM JSON output at agent boundaries. Invalid items are repaired or dropped and defaults fill in. The result for each output (valid, repaired or defaulted) is recorded.
- **`pricing.ts`.** List prices for each model and for Olostep credits, used by the cost report.
- **Timeouts:** Olostep calls time out after 90 s (`OLOSTEP_TIMEOUT_MS`), except a site map, which gives up after 55 s with no retry on timeout (`OLOSTEP_MAP_TIMEOUT_MS`; Shopify/Cloudflare stores take 30-50 s) while the home page is read in parallel, and the run then reads only the home page; LLM calls time out LLM calls after 120 s (`LLM_TIMEOUT_MS`). Timeouts and network errors are retried with backoff.
- **Failover (`llm.ts`).** `getLLM()` returns a chain of every provider with a key. An outage moves a call to the next provider, and a 60 s circuit breaker skips a dead one. If all are down, the stage re-runs on Olostep and is listed in `quality.degraded`.
- **`guard.ts`, prompt-injection defense.** Sources go into prompts as fenced `<source>` blocks with an untrusted-data policy, and instruction-like phrases are removed and counted (`cost.injectionFlags`).
- **Checkpoints.** Each finished stage is saved (MongoDB `checkpoints`, or `.data/runs/<run id>.checkpoint.json` without a database). A crash saves the trace and returns the run id; `POST /api/strategy {"resume": "<run id>"}` continues from the last finished stage.
- **`eval/`.** `npm run eval` first runs a prompt-injection probe (`lib/eval/injection.ts`, no credits), then runs the golden set (`eval/golden.json`) and computes the metrics in `lib/eval/metrics.ts`. A cross-family LLM judge (`lib/eval/judge.ts`) scores the results, which are written to `eval/results/latest.md`.
- **`npm test`.** Runs the Vitest unit tests and a mock end-to-end pipeline run.

See [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md) for diagrams, the cost model and the decision records.

## Environment variables

| Var | Default | Notes |
| --- | --- | --- |
| `OLOSTEP_API_KEY` | (required) | |
| `GROQ_API_KEY` / `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `OPENROUTER_API_KEY` | | The first one with a real key wins, unless `LLM_PROVIDER` is set; the others become failover targets |
| `MONGODB_URI` | | Chats, checkpoints, snapshots, traces, prediction ledgers and limit counters. Without it: files under `.data/` and in-memory limits (dev only) |
| `LLM_PROVIDER` | auto | `groq`, `claude`, `openai`, `openrouter` or `none` (Olostep-only) |
| `LLM_MODEL`, `LLM_WORKER_MODELS` | per provider | `LLM_WORKER_MODELS` is comma-separated |
| `LLM_CONTEXT_CHARS` | 13000 Groq / 80000 Claude | |
| `STRATEGY_COMPETITORS` | `3` | Competitors to research |
| `STRATEGY_PLANS` | `3` | Ideas that get an implementation plan |
| `STRATEGY_MAX_CREDITS` | `250` | Hard Olostep cap per strategy run |
| `STRATEGY_FINISH_RESERVE` | `40` | Credits the gathering stages leave for the analysis and plans (at most a quarter of the cap) |
| `STRATEGY_DATA_DIR` | `.data/strategy` | Where snapshots are saved for change tracking (without `MONGODB_URI`) |
| `TIMEMACHINE` | on | `0` turns off competitor history, forecasts and the backtest (about 35 credits a run) |
| `TIMEMACHINE_TIMEOUT_MS` | `90000` | A competitor's archive history is skipped past this |
| `PREDICTIONS_DIR` | `.data/predictions` | Prediction ledgers (without `MONGODB_URI`) |
| `COMPANY_MAX_CREDITS` | `100` | Cap per company research run |
| `COMPANY_EXTRA_PAGES`, `COMPANY_AGENT_STEPS` | `3`, `4` | |
| `OLOSTEP_MOCK` | off | `1` returns fake Olostep data |
| `OLOSTEP_TIMEOUT_MS` / `LLM_TIMEOUT_MS` | `90000` / `120000` | Per-request timeouts |
| `OLOSTEP_MAP_TIMEOUT_MS` | `55000` | Timeout for a site map (`/v1/maps`); not retried on timeout |
| `OLOSTEP_CACHE_TTL_MS` / `OLOSTEP_CACHE_MAX` | `86400000` / `2000` | Response cache lifetime and size, per server process |
| `STREAM_BUDGET_MS` | `280000` | A stream ends itself with a resumable error before the platform's 300 s limit |
| `LIMIT_*` | see `.env.example` | Abuse limits: requests per minute, per-user and global daily credits, per-user daily LLM tokens (`LIMIT_USER_DAILY_TOKENS`, 400k), free failed runs (`LIMIT_FREE_FAILED_RUNS`, 2), one run per user ([ADR 0015](../docs/adr/0015-abuse-limits-and-credit-quotas.md)), runs at once and queue length (`LIMIT_MAX_RUNNING` 3, `LIMIT_QUEUE_MAX` 20, [ADR 0016](../docs/adr/0016-shared-run-queue-and-credit-reservation.md)) |
| `OLOSTEP_USD_PER_1K_CREDITS` | `0.5` | Used by the cost report |
| `LLM_JUDGE_MODEL` | last worker model | Eval judge |
| `EVAL_MAX_CREDITS` | `600` | Credit budget for a whole `npm run eval` |
| `RUNS_DIR` | `.data/runs` | Run traces |
| `LLM_FAILOVER` | on | `off` disables failover to other providers with keys |
| `LLM_CIRCUIT_MS` | `60000` | How long a failed provider is skipped |
| `LLM_TRIES` | `6` | Tries per LLM call before it counts as an outage |
| `LLM_MAX_429_WAITS` | `2` | Times the last model in the chain waits out a 429 (models with a backup hand over at once) |
| `ANTHROPIC_MODEL` | provider default | Main model when the provider is Claude (`LLM_MODEL` wins) |
| `LLM_RETRY_BASE_MS` | `1000` | Base delay for LLM retry backoff |
| `LLM_USD_PER_M_IN` / `LLM_USD_PER_M_OUT` | `0` | Token prices for models missing from `pricing.ts`, for the cost report |
| `AGENT_MAX_STEPS` / `AGENT_MAX_CREDITS` | `10` / `120` | Web-research agent: model turns and credit cap (also capped by today's quota) |
| `PIPELINE_EXTRACT_PAGES` | `2` | Pages the Olostep-only fallback runs `llm_extract` on (10 credits each) |
| `TIMEMACHINE_SNAPSHOTS` / `TIMEMACHINE_YEARS` | `6` / `3` | Archived versions per page, and how far back |
| `TIMEMACHINE_BACKTEST_MONTHS` / `TIMEMACHINE_BACKTEST_HORIZON` | `18` / `12` | The backtest forecasts from this many months ago, over this horizon |
| `VOICE_REDDIT_PER_COMPANY` | `2` | Reddit threads per company in the one combined Reddit search (15 credits + 1 per thread); `0` turns it off |

## Testing

```bash
npm run smoke        # key checks: Olostep, Groq, Claude
npm test             # unit tests + mock pipeline (0 credits)
npm run eval         # golden-set evaluation (EVAL_MAX_CREDITS, default 600)
npx tsc --noEmit
curl -N -X POST localhost:3000/api/strategy -H 'Content-Type: application/json' -d '{"startup":"cal.com"}'
```
