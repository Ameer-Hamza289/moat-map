# ADR 0006: A run ledger through AsyncLocalStorage for cost and tracing

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

Before this decision, each helper returned its own `credits` estimate and the orchestrator added them up. That approach had four problems:

- **Wrong totals:** cache hits were still counted as paid calls.
- **No token data:** LLM tokens were not tracked at all.
- **No hard limit:** nothing could stop a call that would exceed the budget.
- **No record:** a run left no trace to debug or evaluate.

Passing a `run` object through every helper would have touched every function signature.

## Decision

`lib/telemetry.ts` defines a `Run` ledger:

- **Scoping:** `run.step(name, fn)` runs `fn` inside an `AsyncLocalStorage` context. `olo()` and every `LLM.chat()` call `recordSpan()`, which attaches the span to the current run and step. This works across awaits and parallel branches.
- **Span kinds:**
  - `olostep`: endpoint, actual credits, whether it was cached, latency, ok/error
  - `llm`: provider, model, input/output tokens, latency, retries
  - `schema`: valid, repaired or defaulted
- **Outputs:**
  - `report()` aggregates credits, tokens and USD (from `lib/pricing.ts`) by step and by model.
  - `save()` writes the trace to `.data/runs/<id>.json`.

## Consequences

- **One source of truth** for the UI's step credits, the brief's cost table, the eval and the cost model.
- **No plumbing** through helpers. Calls made outside a run (for example the smoke test) are simply not recorded.
- **Ledger events are explicit.** Work must be wrapped in `run.step()`, or it is not attributed to a step. A unit test covers attribution across parallel steps.
