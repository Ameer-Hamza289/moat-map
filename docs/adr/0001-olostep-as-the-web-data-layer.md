# ADR 0001: Olostep is the only web data layer

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

The agent's value is evidence: competitor pricing, launches and real customer complaints. We had three ways to get it:

1. Let the LLM browse on its own, using provider web tools.
2. Write our own scrapers, which means handling headless browsers, anti-bot measures and parsing.
3. Use one web data API for everything.

The hackathon also asks for Olostep, and the brief must be checkable by a founder.

## Decision

All web access goes through `lib/olostep.ts`. The agent uses five endpoints:

- `searches`, with optional page content and domain filters
- `maps`, with a ranking query
- `scrapes`, as markdown or with `llm_extract`
- `answers`, for web-grounded and cited JSON
- `crawls`, available but not used in the strategy run

The LLM only reasons over text that Olostep returned, and each page is given a citation id.

## Consequences

- **Every claim can be cited.** The critic can check citations because the agent knows the exact set of pages that were read.
- **Costs are known per call,** in credits. That enables the budget guardrail ([ADR 0007](0007-budget-guardrail-before-the-call.md)) and the cost model.
- **One place for retries, caching, timeouts and telemetry.**
- **Coverage depends on Olostep.** If a site blocks scraping (some G2 pages return empty), the agent searches other review sources and says when little was found.
