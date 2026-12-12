# Company Research Agent

Built for the **Agents at Work by Olostep** hackathon.

Type a company name or website. The agent finds the official site, reads its key pages and the latest news through **Olostep**, and writes a cited prospect report: what they do, products, pricing, team, recent news and outreach angles. One more click writes a personalized outreach email grounded only in that report.

Every step streams live to the UI with an Olostep credit counter. A typical run costs 25 to 65 Olostep credits and takes 15 to 60 seconds.

## How Olostep is used

Olostep is the agent's only window onto the web. Every fact in a report comes from an Olostep call:

| Stage | Olostep endpoint | Credits | What it does |
| --- | --- | --- | --- |
| Find the website | `POST /v1/searches` | 15 | Resolves a company name to its official domain (skipped when you paste a URL) |
| Map the site | `POST /v1/maps` with `search_query` | 1 | Lists the site's URLs ranked for "pricing, about, team, products, customers" so the agent picks the right pages |
| Read key pages | `POST /v1/scrapes` (markdown), in parallel | 1 each | Home, pricing, about/team, product and customers pages |
| Recent news | `POST /v1/searches` with `scrape_options` | ~15 + 1/result | Finds and reads recent coverage in one call |
| Fill gaps (LLM mode) | `/v1/searches`, `/v1/scrapes`, `/v1/maps`, `/v1/answers` as agent tools | varies | The writer agent can call these itself when a section (often leadership) would be empty |
| Write (Olostep-only mode) | `POST /v1/answers` with `json_format` | 20 | Writes the report sections and the outreach email when no LLM key is set |

`lib/olostep.ts` wraps these with retries, an in-memory cache (re-running a demo company is free), credit tallies and a mock mode.

## Architecture

```
Browser (app/ResearchApp.tsx)
  │  POST /api/research {company}          → NDJSON stream of steps + final report
  │  POST /api/outreach {report, sender}   → {subject, body}
  ▼
lib/company.ts   Stage 1, Olostep gathering (always): search → map → parallel scrapes + news search
                 Stage 2, writer:
                   LLM key set → lib/agent.ts tool-use agent (Groq or Claude) writes the cited report,
                                 calling Olostep tools to fill gaps (capped steps and credits)
                   no LLM key  → Olostep Answers writes the report sections
lib/outreach.ts  Email from the report only (LLM JSON mode, or Olostep Answers)
lib/llm.ts       Provider adapter: one chat() interface for Groq, Claude and any OpenAI-compatible API
lib/tools.ts     Olostep-backed agent tools (web_search, read_url, extract, list_site_urls, quick_answer)
```

Sources are numbered once during gathering and the writer must cite them as `[n]`, so every claim in the report links back to a page Olostep read.

## Setup

```bash
npm install
cp .env.example .env.local    # add OLOSTEP_API_KEY and GROQ_API_KEY
npm run smoke                 # checks the keys (~1 Olostep credit)
npm run dev                   # http://localhost:3000
```

- Olostep key: olostep.com dashboard.
- Groq key (free): console.groq.com → API Keys.
- No LLM key? The app still works in Olostep-only mode (Olostep Answers writes the report and email).

## Choosing the LLM

`lib/llm.ts` picks the writer from the environment:

| `LLM_PROVIDER` | Key | Default model |
| --- | --- | --- |
| `groq` (default when its key is set) | `GROQ_API_KEY` | `openai/gpt-oss-120b` |
| `claude` | `ANTHROPIC_API_KEY` | `claude-opus-5-5` |
| `openai` (any OpenAI-compatible API) | `OPENAI_API_KEY` + `LLM_BASE_URL` | `gpt-5` |
| `none` | | Olostep-only |

Without `LLM_PROVIDER`, the first provider with a real key wins (Groq, then Claude, then OpenAI-compatible). Override the model with `LLM_MODEL`.

Groq's free tier caps a request at about 8k tokens per minute, so the adapter sends a trimmed brief (`LLM_CONTEXT_CHARS`, 13000 by default for Groq) and waits out 429s. A paid tier can raise `LLM_CONTEXT_CHARS`.

## Settings

| Env var | Default | Notes |
| --- | --- | --- |
| `LLM_PROVIDER` | auto | `groq`, `claude`, `openai` or `none` |
| `LLM_MODEL` | per provider | Model id for the chosen provider |
| `LLM_CONTEXT_CHARS` | 13000 Groq / 80000 Claude | Source text sent to the writer per request |
| `COMPANY_MAX_CREDITS` | `100` | Hard Olostep credit cap per research run |
| `COMPANY_EXTRA_PAGES` | `3` | Site pages to read besides the home page |
| `COMPANY_AGENT_STEPS` | `4` | Writer agent turns (the last one must answer) |
| `AGENT_EFFORT` | `medium` | Claude only |
| `OLOSTEP_MOCK` | off | `1` = fake Olostep data for UI work |

The general web-research agent from the starter kit is still available at `POST /api/agent {goal}`.

## Deploy (Vercel)

Import the repo, add `OLOSTEP_API_KEY` and `GROQ_API_KEY` as environment variables, deploy. The research route sets `maxDuration = 300`.

## Olostep notes

- `json_content` comes back as a JSON string over REST; `parseJsonContent()` handles it.
- Search domain filters take bare hosts (`bbc.com`), not URLs.
- Answers returns `NOT_FOUND` for fields it is unsure of; the report shows "Not found."
- Keep the dev server running during a demo: Olostep responses are cached in memory, so re-runs cost nothing.
