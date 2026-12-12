# ADR 0011: Stage checkpoints, traces saved on failure, resume by run id

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

A run takes 2 to 3 minutes and about 100 credits across seven stages. Before this change, an unhandled error late in the run (for example in gap analysis) lost everything: the trace was only written at the end, and a retry paid again for the site reads, competitor research and complaint mining.

## Decision

1. **Checkpoint after each stage.** `runStrategy` writes `.data/runs/<run id>.checkpoint.json` with the input, website, numbered source list, and each completed stage's validated output (site, profile, discover, competitors, complaints, gaps, plans).
2. **Save on every exit.** A `catch` saves the trace with `status: failed`, the error and the completed stages, then sends an `error` event that carries the run id. A `finally` saves the trace as `aborted` if the client stops reading mid-run.
3. **Resume.** `runStrategy('', { resume: runId })`, or `POST /api/strategy {"resume": "<run id>"}`, restores the sources first (so citation numbers stay valid), skips the completed stages, and runs the rest under a new run id. The final `quality.resumedFrom` records the link.
4. **Test hook.** `faultAt: <stage>` throws at a stage start, so crash and resume are covered by `tests/pipeline.test.ts` with no credits spent.

## Consequences

- A crash in the last stages costs only those stages on retry; the expensive Olostep stages are not repeated.
- Checkpoints are local files, like snapshots. In a multi-instance deployment they move to the same shared store (Postgres or object storage) planned for snapshots and traces.
- The resume key is the run id. In a multi-tenant deployment it must be scoped to the tenant, as noted under customer isolation in the plan.
