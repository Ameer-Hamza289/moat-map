# ADR 0009: Per-call LLM failover, a circuit breaker, then Olostep

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

Every reasoning step depends on one LLM provider. On Groq's free tier, long 429 waits and the occasional 5xx are normal, and any provider can go down. Before this change the run retried for up to 6 tries and then failed, even though another provider key, or the Olostep-only path ([ADR 0004](0004-olostep-only-fallback.md)), could have finished the brief.

## Decision

1. **A chain, not a single client.** `getLLM(tier, slot)` returns a `FailoverLLM`: the configured provider's model for that tier, then the same tier on every other provider that has a key. Callers see the same `LLM` interface. `contextChars` is the smallest in the chain, so a prompt sized for the primary fits a backup too.
2. **Fail over only on an outage.** `isUnavailable()` counts 5xx, 429 after retries, 401/403, timeouts and network errors. A 400/404/413/422 is the request's fault and is thrown as is.
   *Revised 13 Dec:* a per-minute 429 on a model that has a backup after it now hands over at once instead of sleeping, and the last model waits at most `LLM_MAX_429_WAITS` (2) times. Waiting out `retry-after` had cost one live run about 65 s of its 280 s budget.
3. **Circuit breaker.** A provider that fails is marked down for `LLM_CIRCUIT_MS` (60 s) for the whole process, and a success closes it. Parallel workers skip a dead provider at once instead of each waiting through its retries.
4. **Olostep as the last resort.** When the whole chain is down, `LLMUnavailableError` reaches the stage wrapper (`llmOr` in `runStrategy`). The stage re-runs on its Olostep-only implementation, the user is told, and the stage name goes into `quality.degraded`.

## Consequences

- A provider outage turns into a slower or plainer brief, not a failed run.
- The backup's output can differ in style. Schemas, schema repair and the critic keep the contract the same.
- Env overrides such as `LLM_MODEL` apply to the primary only; backups use their default models. `LLM_FAILOVER=off` turns the chain off, for example for an eval that must use a single model.
