# Startup Strategy Agent

Built for the **Agents at Work by Olostep** hackathon.

Give it your startup's website. The agent works through these steps on its own:

1. **Reads your site** and profiles your product: what it is, who it's for, its features and pricing.
2. **Finds your competitors** with Olostep Answers, a web-grounded search that cites its sources.
3. **Researches each competitor in parallel.** It covers positioning, features, pricing and recent launches.
4. **Mines customer complaints** about you and them from Reddit, Hacker News, G2, Capterra, Trustpilot and Product Hunt.
5. **Writes a cited gap report.** It lists feature gaps, switching opportunities and pricing opportunities, plus **ranked enhancement ideas** scored by impact × confidence ÷ effort.
6. **Plans the top 3 ideas.** Each plan has phases, steps, **bottlenecks with how to solve them**, success metrics and a first-week task list.
7. **Tracks changes over time.** Run it again and it lists competitor price changes, new launches and new complaint themes.

Every gap, opportunity and idea cites the pages Olostep read. A critic step drops anything without a valid source.

A run takes 1–3 minutes and costs about **100–120 Olostep credits**, with a hard cap of 250. Every step streams live to the UI with a credit counter.

The app also has two secondary modes:
- **Research a company:** a cited prospect report and a personalized outreach email.
- **Compare two:** two companies side by side.

**Docs**
- [Frontend README](app/README.md): screens, components, streaming, how to run.
- [Backend README (AI + Olostep)](lib/README.md): agents, Olostep endpoints and credits, the LLM adapter, API routes, env vars.
- [Architecture](docs/ARCHITECTURE.md): C4 and sequence diagrams, agent graph, contracts, cost model, reliability, [decision records](docs/adr/).
- [Evaluation results](eval/results/latest.md): competitor precision, citation quality, judge scores, latency and cost on a golden set.
- [Build plan](docs/PLAN.md): milestones, timeline, demo script, risks.
- [Backlog](BACKLOG.md): deferred work with why, effort and credit cost.

## How Olostep is used

Olostep is the agent's only window onto the web. Here is what one strategy run uses:

| Step | Olostep endpoint | Credits |
| --- | --- | --- |
| Map your site | `POST /v1/maps` (`search_query`, `top_n`) | 1 |
| Read your home, pricing and about pages | `POST /v1/scrapes` (markdown) | 3–4 |
| Find competitors | `POST /v1/answers` (`json_format`) | 20 |
| Map each competitor | `POST /v1/maps` ×3 | 3 |
| Read competitor home, pricing and product pages | `POST /v1/scrapes` ×9 | 9 |
| Competitor launch news | `POST /v1/searches` ×3 | 45 |
| Customer complaints | `POST /v1/searches` with `scrape_options` and domain filters ×2 | ~40 |
| No LLM key | `/v1/scrapes` with `llm_extract`, and `/v1/answers`, take over profiling, gap analysis and plans | +10–60 |

Responses are cached in memory, so re-running a startup during a demo is nearly free. The [backend README](lib/README.md) explains each call.

## Quick start

```bash
npm install
cp .env.example .env.local    # add OLOSTEP_API_KEY and GROQ_API_KEY
npm run smoke                 # checks the keys (~1 Olostep credit)
npm run dev                   # http://localhost:3000
```

Where to get keys:
- **Olostep:** the olostep.com dashboard.
- **Groq:** console.groq.com → API Keys. It's free.

You can also use Claude (`ANTHROPIC_API_KEY`) or any OpenAI-compatible API. With no LLM key at all, the app runs in Olostep-only mode.

### Sign-in (Google only)

`/analyze` and the `/api/*` routes need a signed-in user. The landing page stays public.
1. Google Cloud Console → APIs & Services → Credentials → **Create OAuth client ID** (type: Web application).
2. Add the authorized redirect URI `http://localhost:3000/api/auth/callback`, plus `https://<your-domain>/api/auth/callback` for production.
3. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `AUTH_SECRET` (`openssl rand -base64 32`) in `.env.local`.
4. Optional: set `AUTH_ALLOWED_EMAILS=you@gmail.com` to let only that account in.

## Deploy (Vercel)

Import the repo, add `OLOSTEP_API_KEY`, `GROQ_API_KEY` and the Google sign-in vars above, and deploy. The streaming routes set `maxDuration = 300`.

On serverless hosts the change-tracking snapshots in `.data/` don't persist between runs. Run locally, or point `STRATEGY_DATA_DIR` at persistent storage.
