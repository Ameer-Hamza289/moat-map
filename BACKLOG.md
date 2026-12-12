# Backlog

Agreed work that is deferred past the current milestone. Each item says why it matters, a rough effort, and the extra Olostep credits it adds.

- **Effort** is focused build time for one person, including tests.
- **Credits** are extra Olostep credits per strategy run unless marked one-off. A normal run costs about 121 credits today (hard cap 250), plus about 35 with the time machine on. Figures marked *est.* have not been measured yet.

**Next up:** deploy the app on Vercel so real users can try it. That is a milestone of its own, not a backlog item.

## Customer complaints (voice of the customer)

| Item | Why | Effort | Credits |
| --- | --- | --- | --- |
| **Per-competitor search for G2 and Capterra.** Reddit already has one search per company (`VOICE_REDDIT_PER_COMPANY`); add the same for review sites. | Review sites rank one shared search, so smaller competitors get few or no reviews. The Reddit change raised verified complaints from 7 to 24 on plausible.io. | 1.5 h | about +35 per run |
| **Weight recent complaints higher.** Read review and post dates (G2, Capterra and Trustpilot show them), store `date` on each complaint, and halve severity after 12 months. Undated complaints keep full weight. | A 2021 complaint about a bug that was fixed should not drive today's ideas. Only partly possible, because many forum pages have no date. | 2 h | 0 (dates come from pages already read) |
| **Check the complaint is about the right company.** Before keeping a review page, check that its domain or category matches the company (for example, a Trustpilot page for an unrelated "Plausible"). | Same-name companies put false complaints in the brief, which hurts the "every claim is checkable" promise. | 1.5 h | 0 to +5 (*est.*, an extra page read only when unsure) |

## Edge features (round 1 ideas, from the competitive research)

| Item | Why | Effort | Credits |
| --- | --- | --- | --- |
| **Evidence-weighted idea score.** Score each idea by how many independent sources back it, how severe and recent the complaints are, and how many competitors lack it. Show the breakdown. | Turns "ranked ideas" from an LLM opinion into a score a founder can audit. | 2.5 h | 0 |
| **Switching-intent radar.** Find posts where users say they are leaving or looking to replace a competitor, and name what they want instead. | Switching posts are the strongest buying signal and show which gap to build first. | 3.5 h | +45 to +60 per run |
| **Validation kit for the top idea.** Fake-door landing copy, a pricing test, and drafted replies to the threads where people asked for it. A human sends them; the agent never posts. | Takes the founder from "idea" to "test it this week". | 2.5 h | 0 |

## New research sources (round 2 ideas)

| Item | Why | Effort | Credits |
| --- | --- | --- | --- |
| **Mystery shopper agents.** Use Olostep browser actions to walk each competitor's signup and pricing flow, take screenshots, and read regional prices with the `country` parameter. Never submit a form. | Shows what a buyer actually sees, including country pricing and paywalls, which static scrapes miss. Needs a 20-minute spike on `country` plus actions first. | 4 to 5 h | +15 to +30 per run (*est.*, a few action runs per competitor) |
| **Docs and status-page "confessions".** Read competitors' docs, changelogs, known-issues and status pages for admitted limits and outages, and triangulate them with customer complaints. | A complaint backed by the competitor's own docs is much stronger evidence than a review alone. | 3 h | +20 to +30 per run (*est.*) |

## Competitor time machine

| Item | Why | Effort | Credits |
| --- | --- | --- | --- |
| **Settle more backtest calls and improve accuracy.** Read more snapshots per page, widen the watched terms, and try a longer horizon so more forecasts can be settled. | Early backtests settle few calls and score near a coin flip, so the score is not yet evidence of skill. The demo should show the timeline, not claim accuracy, until this is done. | 3 to 4 h | +10 to +20 per run (more archived pages at 1 credit each) |

## Product

| Item | Why | Effort | Credits |
| --- | --- | --- | --- |
| **Export action items to Notion.** Push each plan's first-week tasks into a Notion database. | Saves copying the plan by hand. Low priority: useful, but not an edge. | 1.5 h | 0 |
| **Input router.** Detect input that is not a URL (greetings, descriptions, follow-up questions) instead of running the whole pipeline on it. Four routes were proposed; waiting on Hamza's pick. | Real users will type things other than URLs once the app is public. | 1.5 to 2 h | 0 |

## Architecture checklist gaps

These are the unticked items in [docs/PLAN.md §10](docs/PLAN.md#10-architecture-review-checklist), which has the planned approach for each.

| Item | Why | Effort | Credits |
| --- | --- | --- | --- |
| **p95 latency measurement.** Run the eval 20+ times and compute p95 from `.data/runs` traces; target under 180 s on Groq free tier. | Four samples are too few for a percentile. | 1 h build, plus run time | about 2,400 one-off (20 runs × ~121) |
| **Multi-customer isolation.** `tenantId` on runs, snapshots and traces keyed per tenant, per-tenant credit quota. | Needed before many users share one deployment; today `.data/` and the cache are shared by the process. | 4 h | 0 |
| **Handle 100x traffic.** Job queue, Redis cache and dedupe shared across workers, Postgres for snapshots and traces. | One process with an in-memory cache does not scale past a demo. A shared cache also lowers credits per run. | 1 to 2 days | 0 (saves credits on repeat competitors) |
| **Deploy new agent versions safely.** Version prompts, models and schemas on every trace; gate releases on `npm run eval`; roll out by flag. | Lets us change prompts without breaking diffs against old snapshots. | 4 h | about 480 one-off per release gate (one eval run) |
| **Monitor production failures.** Ship spans to OpenTelemetry, alert on error, budget and critic-drop rates, nightly eval canary. | Traces exist but nobody is told when runs fail. | 4 h | about 480 per nightly canary |
