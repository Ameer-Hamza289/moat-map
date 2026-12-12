# ADR 0003: A fixed agent graph for strategy; a free tool loop only where exploration pays

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

A single tool-using agent could, in principle, research competitors on its own. In practice we found three problems:

- **Unpredictable cost.** The number of tool calls varies from run to run.
- **Context growth.** On Groq's 8k-token limit, accumulated tool results caused 413 "too large" errors.
- **Order of work.** The model would often skip complaints or plans, or do steps in an order that wasted budget.

## Decision

The strategy agent is an explicit graph in `runStrategy()` with these properties:

- **Fixed stages:** own site → competitors → research → complaints → gaps → critic → plans → diff.
- **Parallel branches:** competitor research runs for each competitor at once, and complaint mining runs alongside it.
- **Small agents:** each LLM agent has one job, one prompt and one output schema.
- **Steps the agent decides:**
  - which pages to read (map ranking plus `pickPages`)
  - which competitors matter (Answers)
  - which complaints count
  - which ideas rank highest
  - what the plans contain

The free tool loop (`lib/agent.ts`) stays in use where exploration pays off. The company-research writer can call `quick_answer`, `read_url` and similar tools to fill a section that would otherwise be empty, under a step cap and a credit cap.

## Consequences

- **Predictable cost.** A run costs about 100–120 credits, under a cap of 250.
- **Fits Groq's limits.** Each prompt stays well below the per-minute token limit.
- **Testable.** Each stage can be tested on its own, and the whole graph runs in mock mode in CI.
- **Less flexible.** New kinds of research mean adding a stage, which is an explicit and reviewable change.
