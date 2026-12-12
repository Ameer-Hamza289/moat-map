# ADR 0013: Competitor time machine and backtested forecasts

- **Status:** Accepted (on a feature branch, not merged)
- **Date:** 2026-12-12

## Context

Every competitive-intelligence tool tracks competitors from the day you sign up. None can show what a competitor did before that, and none tests its own predictions. The Wayback Machine keeps dated versions of most public sites, and Olostep can read any URL, including `web.archive.org`.

## Decision

All in `lib/timemachine.ts`, wired into `lib/strategy.ts` as two stages: `history` (runs alongside complaint mining) and `forecast` (after the plans).

1. **History from the archive, read in code.** The Wayback CDX index (`collapse=digest`) lists distinct versions of each competitor's homepage, pricing page and sitemap. `pickSnapshots()` keeps up to 5 per page, spread over 3 years, always including the newest version before the backtest cutoff. Each version is read through Olostep at 1 credit, as markdown and HTML in one call (`id_` URLs give the page as captured, without the archive toolbar). Prices, plan names, free plan, headline (HTML `<h1>` first) and watched terms are extracted in code, so the timeline is reproducible and costs no LLM tokens. Archived sitemaps a year apart give the URL sections a competitor added.
2. **Forecasts with cite-or-drop.** One main-model call per competitor predicts up to 3 moves that can be checked later on the competitor's own site, each with a month, a probability and the history lines it rests on. Calls without a valid citation, outside the window or about an unknown company are dropped.
3. **Backtest, point in time.** `asOf()` removes every page, event and sitemap after a cutoff 18 months ago, and the same forecaster runs on what is left with a 12-month horizon, so every deadline is at least 6 months past and can be settled. A judge from another model family reads only post-cutoff evidence, numbered E1, E2..., and must cite an item. Code, not the judge, makes the final call: the cited item must exist, its date comes from our data and must meet the deadline (a late hit is a miss), and the reason shown is the cited item itself, so invented dates or quotes never reach the brief. Dropped predictions are counted by cause (uncited, outside the window, status quo). Accuracy is the Brier score, compared with 0.25 for always guessing 50%. The cutoff is after gpt-oss's training data (mid-2024); a newer judge or backup model may know some 2025 events, so a hit is strong evidence only from models trained before the cutoff.
4. **Prediction ledger.** Live forecasts go to `.data/predictions/<host>.json` in an append-only hash chain (`chain()`, `verifyChain()`). Each run resolves open calls against the history it just read.

## Consequences

- About 30-36 extra credits per run (3 competitors) and 6-7 LLM calls; the backtest reuses the pages already read, so it costs no credits.
- Measured on Calendly, Acuity and SavvyCal: 34-35 credits, 146-199 s for the stage on its own.
- Sites that render content only with JavaScript can come back thin from `id_` captures; such versions are skipped in the diffs.
- Forecasting public pricing moves is hard. Early backtests settled few calls and scored near a coin flip; the brief shows how many calls were scored and flags fewer than 5 as too few. The value is that the score is measured and shown, not hidden.
- A 429 on one Groq model opens the LLM circuit for that model only, so the forecaster can fall back to the judge model on the same provider.
- Turn it off with `TIMEMACHINE=0`. Tune with `TIMEMACHINE_SNAPSHOTS`, `TIMEMACHINE_YEARS` and `TIMEMACHINE_BACKTEST_MONTHS` (default 18) and `TIMEMACHINE_BACKTEST_HORIZON` (default 12).
