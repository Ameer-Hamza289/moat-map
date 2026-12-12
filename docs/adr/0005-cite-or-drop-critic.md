# ADR 0005: Cite-or-drop: deterministic critic, structured output, report rendered in code

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

A strategy brief is only useful if a founder can trust it. LLMs invent plausible features and pricing, and they cite sources that don't exist. Asking a second LLM to review the brief costs tokens and is itself unreliable.

## Decision

1. **Number the sources once.** Every page Olostep reads gets a number, exactly once (`addSource`).
2. **Cite with structured evidence.** The analyst returns JSON in which every gap, opportunity and idea has `evidence: number[]`.
3. **Run a deterministic critic** (`critiqueAnalysis`). It removes ids that point to no source, then **drops any item left with no evidence**. It counts what it proposed, kept and dropped, plus the bad references.
4. **Render the report in code** (`renderReport`), from the validated objects. The model never writes the final markdown, so it cannot slip uncited prose in.
5. **Complaints must cite a thread that was actually read.** Any other complaint is discarded.

The free-text company report uses the line-level version of the same rule (`critique()` in `lib/critic.ts`). Uncited bullets are removed. If removing them would empty a section, they are flagged instead.

## Consequences

- **Measurable quality.** "Hallucinated reference rate" and "cited-item rate" are real metrics that the eval reports.
- **No extra cost.** Zero tokens and zero latency are spent on review.
- **A known gap.** The critic checks that a citation *exists*, not that it *supports* the claim. Support is judged by the LLM judge in evaluation ([ADR 0008](0008-evaluation-golden-set-metrics-and-judge.md)).
