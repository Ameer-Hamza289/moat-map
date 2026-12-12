# ADR 0008: Evaluation through a golden set, automated metrics and a cross-family LLM judge

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

"The brief looks good" doesn't hold up as an argument. We need numbers we can track between versions. There are two constraints:

- Credits are limited: about 4,800 are left.
- Strategy quality is partly subjective.

## Decision

- **Golden set.** `eval/golden.json` holds 4 startups from different categories. Each has hand-curated competitor domains.
- **Real runs.** `npm run eval` runs the real agent with fresh discovery (`track: false`). The whole eval has a credit budget (default 600), and each case has its own cap.
- **Automated metrics.** These are computed in `lib/eval/metrics.ts` (unit-tested):
  - competitor precision
  - cited-item rate and bad-reference rate
  - market-evidence rate and complaint-backed rate
  - schema-valid rate
  - plan completeness
  - latency, credits, tokens and USD from the run ledger
- **LLM judge.** `lib/eval/judge.ts` scores against a fixed 1–5 rubric:
  - ideas: specificity, grounded, actionable, novel
  - plans: feasible, realistic bottlenecks, measurable
  - an overall score

  The judge uses a **different model family** from the writer (`qwen` judging `gpt-oss` on Groq) to reduce self-preference bias. It sees the titles and URLs of the sources each idea cites, so it can assess whether the evidence supports the idea.
- **Committed results.** Each run is saved as `eval/results/<timestamp>.json` and summarized in `eval/results/latest.md`.

## Consequences

- **Testable changes.** Prompt or model changes can be checked against the same cases and budget.
- **Precision only.** We measure precision, not recall, because the curated lists are not exhaustive.
- **Noisy judge.** Judge scores are relative signals; we spot-check them by hand.
- **Small set.** A set of 4 cases fits the budget (about 450 credits per full eval). It grows as credits allow.
