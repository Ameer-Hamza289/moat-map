# Backlog

Agreed work that is deferred past the current milestone. Each item says why it matters, a rough effort, and the extra Olostep credits it adds.

- **Effort** is focused build time for one person, including tests.
- **Credits** are extra Olostep credits per strategy run unless marked one-off. A normal run cost 121 credits in the last golden-set eval (hard cap 250). Since then the combined Reddit search (~23) and the time machine (~35, on by default) were added. Figures marked *est.* have not been measured yet.

The app is deployed on Vercel at [moat-map.vercel.app](https://moat-map.vercel.app).

## Customer complaints (voice of the customer)

| Item | Why | Effort | Credits |
| --- | --- | --- | --- |
| **Cap pages read per complaint search at the top 5 threads.** Keep `limit` at 5 on every complaint search (including the combined Reddit search, which reads `VOICE_REDDIT_PER_COMPANY` × companies, 8 today) and rank by relevance before scraping. | Each scraped link costs 1 credit and the tail threads rarely yield a quote that passes verification. | 0.5 h | about −5 to −10 per run (*est.*) |
| **Scrape known review pages directly instead of searching.** Build the G2, Trustpilot and Capterra URLs for each company (for example `g2.com/products/<slug>/reviews`, `trustpilot.com/review/<domain>`), check them once with a 1-credit map or scrape, and read them at 1 credit each instead of a 15-credit search plus 1 per link. Fall back to search only when the page doesn't exist. | The complaint step costs about 60 credits today (two searches with content, plus the combined Reddit search). Direct reads would bring it to about 10. Also fixes the same-name problem below, because the URL is keyed on the company's own domain. | 2 h | about −50 per run (complaint step drops to ~10, *est.*) |
| **Cache complaints per competitor for 24 hours.** Store the verified complaints per competitor domain (MongoDB, TTL 24 h) and reuse them on any run that day, for any user. | Popular competitors (Calendly, Mixpanel) are researched again and again. A shared complaint cache makes repeat runs for that competitor cost about 0 credits and 0 LLM calls for this step, and lines up with the shared Redis cache in the 100x item below. | 1.5 h | about 0 for the step on a repeat run (*est.*) |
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
| **Send action items straight to Notion (future).** The chat already exports its action items as a Notion-importable page (.md) or database (.csv) from the Action items panel. Pushing them over the Notion API needs the OAuth connection in `lib/notion.ts`, which is built but switched off (`NOTION_ENABLED = false` in `app/analyze/notion-client.ts`) because Notion's consent page stalls after Allow access. | Saves the import step. Low priority: the file export covers the need. | 1.5 h | 0 |

## Architecture checklist gaps

These are the unticked items in [docs/PLAN.md §10](docs/PLAN.md#10-architecture-review-checklist), which has the planned approach for each.

| Item | Why | Effort | Credits |
| --- | --- | --- | --- |
| **p95 latency measurement.** Run the eval 20+ times and compute p95 from the run traces (MongoDB `runs`); target under 180 s on Groq free tier. | Four samples are too few for a percentile. | 1 h build, plus run time | about 2,400 one-off (20 runs × ~121) |
| **Multi-customer isolation.** `tenantId` on runs, snapshots and traces keyed per tenant, per-tenant credit quota. | Data, quotas and resume are already per user; teams (several users sharing one workspace and budget) need a tenant layer on top. | 4 h | 0 |
| **Handle 100x traffic.** Worker jobs (BullMQ on Redis, the upgrade path in [ADR 0016](docs/adr/0016-shared-run-queue-and-credit-reservation.md)), Olostep cache and dedupe in Redis shared across workers, a paid LLM tier with more running slots. | The MongoDB run queue (3 running, 20 waiting) already keeps load in check, but the Olostep cache is still per instance and the free LLM tier allows about one full run a minute. A shared cache also lowers credits per run. | 1 to 2 days | 0 (saves credits on repeat competitors) |
| **Deploy new agent versions safely.** Version prompts, models and schemas on every trace; gate releases on `npm run eval`; roll out by flag. | Lets us change prompts without breaking diffs against old snapshots. | 4 h | about 480 one-off per release gate (one eval run) |
| **Monitor production failures.** Ship spans to OpenTelemetry, alert on error, budget and critic-drop rates, nightly eval canary. | Traces and the `/admin` dashboard exist, but nobody is told when runs fail. | 4 h | about 480 per nightly canary |

## Audit follow-ups (12 Dec re-audit)

Found in the re-audit but too big, or too much a product call, to fix in the same PR. The safe fixes went in with that PR: the tool loop's per-turn credit reservation, the bounded Olostep cache, the feedback rate limit, the sign-in IP header, and the prediction ledger moved to MongoDB.

| Item | Why | Effort | Credits |
| --- | --- | --- | --- |
| **Re-run the golden-set eval before submission.** `npm run eval` on the current code. | The committed results (12 Dec, 10:45 UTC) predate the combined Reddit search, the time machine and the finish reserve, so the published credits and latency describe an older pipeline. | 10 min plus run time | about 600 one-off |
| **Make `seed:admin` and the admin sign-in agree.** The script writes a scrypt hash to `users`, but `/api/auth/admin` compares against `ADMIN_PASSWORD` in the env and never reads it. Either verify the stored hash (`lib/password.ts` already has `verifyPassword`) or delete the script and `lib/password.ts`. | Two sources of truth for the admin password; rotating one silently does nothing. | 0.5 h | 0 |
| **Revocable sessions.** Sessions are stateless HMAC cookies valid for 7 days. Signing out clears the cookie but a copied token stays valid, and admin sessions skip the blocked-user check. Add a session id checked against MongoDB (or a per-user `sessionVersion`), and shorten the admin session to about 12 h. | Lets an admin kill a leaked session; today the only lever is rotating `AUTH_SECRET`, which signs everyone out. | 1.5 h | 0 |
| **Rate-limit and cap chat autosave.** `PUT /api/chats/:id` accepts up to 8 MB per save with no rate limit and no per-user chat count. | A script could fill the database. Needs a limit that doesn't break autosave (for example 30 saves a minute and 500 chats per user). | 1 h | 0 |
| **Remove unused exports.** `EXAMPLE_*` in `lib/config.ts` are no longer read by the UI. `crawlSite`, `retrieveContent` and `creditsInfo` in `lib/olostep.ts` are kit helpers no agent calls. | Dead code a reader has to reason about. | 0.25 h | 0 |
