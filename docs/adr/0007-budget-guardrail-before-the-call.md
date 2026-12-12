# ADR 0007: Reserve the budget before each call, not count after

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

Olostep credits are the main cost. Competitor research fans out in parallel, so checking "spent so far" after each call lets several in-flight calls exceed the cap together.

## Decision

Each Olostep call goes through the same steps:

1. Before sending, it **reserves its worst-case cost** (`estimateCredits`, for example 15 + limit for a search with content) against the run's cap.
2. If the reservation would exceed the cap, it throws `BudgetExceeded` **without sending the request**.
3. After the response, the reservation is released and the **actual** cost (`actualCredits`, for example 15 + the number of links scraped) is recorded.
4. Agents treat `BudgetExceeded` like any other failed call: the step degrades and the run finishes with what it has.

Optional calls, such as the complaint-search fallback and launch news, also check `run.canSpend()` first. That way the agent skips them on purpose instead of hitting the cap.

## Consequences

- **The cap is a hard limit,** even under parallelism. This is covered by unit tests.
- **Calls can be refused early.** The worst-case reservation may refuse a call that would have fit, which is acceptable for a cap.
- **Two levels of budget.** The eval applies its own total budget and gives each case the smaller of its per-run cap and what is left.
