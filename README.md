# Olostep Agent Kit

A ready-to-fork starter for the **Agents at Work by Olostep** hackathon: a Next.js app with a Claude tool-use agent that searches, reads, maps and extracts from the live web through Olostep, and streams every step to a minimal web UI.

Tomorrow you only change the problem-specific parts: the prompt, the example goals and, if needed, one or two new tools.

## What's inside

```
lib/config.ts      ← EDIT FIRST: app name, system prompt, demo goals, step/credit caps
lib/tools.ts       ← tool schemas Claude sees + executors (add new tools here)
lib/olostep.ts     ← Olostep REST client: retries, in-memory cache, credit tally, mock mode
lib/agent.ts       ← the agent loop (Claude Messages API, manual tool-use loop)
app/api/agent      ← POST {goal} → NDJSON stream of agent events
app/AgentRunner.tsx← UI: goal box, one-click demo goals, live step log, cited markdown result
scripts/smoke.mjs  ← checks both API keys in ~10 seconds
```

**Agent tools** (each a thin wrapper over one Olostep endpoint):

| Tool | Olostep endpoint | Credits | When the agent uses it |
| --- | --- | --- | --- |
| `web_search` | `POST /v1/searches` with `scrape_options` | ~15 + 1/result | Find sources and read them in one call (default first move) |
| `read_url` | `POST /v1/scrapes` (markdown) | 1 | Read one known page in full |
| `extract` | `POST /v1/scrapes` with `llm_extract` | 10 | Typed fields (prices, contacts, specs) |
| `list_site_urls` | `POST /v1/maps` with `search_query` | 1 | Find a site's pricing / careers / docs page |
| `quick_answer` | `POST /v1/answers` | 20 | One fact with sources |

`lib/olostep.ts` also has `crawlSite`, `retrieveContent` (free re-reads) and `creditsInfo` ready for when the problem needs breadth.

## Setup (5 minutes)

```bash
git clone <this repo> && cd olostep-agent-kit
npm install
cp .env.example .env.local      # add ANTHROPIC_API_KEY and OLOSTEP_API_KEY
npm run smoke                   # checks both keys (~1 Olostep credit)
npm run dev                     # http://localhost:3000
```

- Olostep key: dashboard at olostep.com (trial: 500 credits).
- Anthropic key: console.anthropic.com → API keys. **Optional:** with no real key the app runs in Olostep-only mode (below).
- No Olostep credits to spare while building UI? Set `OLOSTEP_MOCK=1` and every tool returns fake data.

## Olostep-only mode (no Claude key)

If `ANTHROPIC_API_KEY` is missing or still the `sk-ant-...` placeholder, `/api/agent` runs `lib/pipeline.ts` instead of the Claude agent: one web search (15 credits), `llm_extract` on the top 2 pages (10 each), then Olostep Answers writes the cited final answer (20). About 55 credits and ~60 s per goal; the live step list and credit counter work the same. `npm run smoke` will still show the Claude check failing; that is expected. Force either engine with `AGENT_MODE=olostep` or `AGENT_MODE=claude`; tune pages with `PIPELINE_EXTRACT_PAGES`.

## Deploy (Vercel)

1. Push to GitHub, then **Import Project** on vercel.com.
2. Add `ANTHROPIC_API_KEY` and `OLOSTEP_API_KEY` under Settings → Environment Variables.
3. Deploy. Agent runs take 30–120 s; `app/api/agent/route.ts` sets `maxDuration = 300`. If your plan caps functions lower, lower `AGENT_MAX_STEPS` or set `AGENT_EFFORT=low`.

Keys stay server-side: the browser only talks to `/api/agent`.

## Kickoff checklist (first 30 minutes)

1. `npm run smoke`, so you know both keys work before writing code.
2. In `lib/config.ts`: rename the app, rewrite `SYSTEM_PROMPT` for the problem (who the user is, what the deliverable looks like), replace `EXAMPLE_GOALS` with your 3 demo inputs.
3. Need a domain-specific step (score a lead, compare vendors, check a rule)? Add a tool to `TOOLS` and a `case` in `runTool` in `lib/tools.ts`. Tools can be pure code too, not only Olostep calls.
4. Need typed output (a table, JSON for a dashboard)? Describe the shape in the prompt's "Final answer format", or add a `submit_result` tool whose schema is the shape and render it in the UI.
5. Run each demo goal once and keep the dev server running: Olostep responses are cached in memory, so re-runs during the demo are fast and free.

## Settings

| Env var | Default | Notes |
| --- | --- | --- |
| `AGENT_MODE` | auto | `olostep` or `claude`; auto picks Olostep-only when no real Anthropic key is set |
| `PIPELINE_EXTRACT_PAGES` | `2` | Olostep-only mode: pages to `llm_extract` (10 credits each) |
| `ANTHROPIC_MODEL` | `claude-opus-5-5` | Any current Claude model |
| `AGENT_EFFORT` | `medium` | `low` is faster and cheaper; `high` digs deeper |
| `AGENT_MAX_STEPS` | `10` | Model turns per run; the last turn must answer |
| `AGENT_MAX_CREDITS` | `120` | Tools refuse once a run has spent this many Olostep credits |
| `OLOSTEP_MOCK` | off | `1` = fake Olostep data |

## How the agent works

`lib/agent.ts` runs a manual loop on the Claude Messages API: send the goal and tool definitions → run every `tool_use` block in parallel against Olostep → return all results in one message → repeat until Claude answers without tools, the step cap is hit (the last step sets `tool_choice: none`), or the credit cap is reached. It uses adaptive thinking with summarized display, so the UI can show the agent's reasoning, and server-side refusal fallbacks (`fallbacks: "default"`), so a safety-classifier decline is retried on a fallback model instead of failing the demo.

Each event (`thinking`, `text`, `tool_call`, `tool_result`, `final`, `error`) is streamed to the browser as one JSON line.

## Olostep gotchas

- `json_content` comes back as a JSON **string** over REST; `parseJsonContent()` handles it.
- Search domain filters take bare hosts (`bbc.com`), not URLs.
- Batches take 5–8 minutes even for a few URLs, and new accounts are capped at 100 items. For a live demo with under ~20 URLs, run parallel scrapes instead.
- Answers returns `NOT_FOUND` for fields it isn't sure about; treat it as missing.
- The hosted Olostep Agents API is limited to select customers, which is why this kit runs its own agent loop.
- 429s on the trial: lower parallelism, or ask the organizers about upgraded keys.
