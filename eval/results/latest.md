# Evaluation results

Run 2026-12-12 10:45 UTC · writer `openai/gpt-oss-120b` · judge `qwen/qwen3.8-27b` · 4/4 cases passed · 483 of 600 budgeted credits spent

## Summary (mean over cases)

| Metric | Value | What it measures |
|---|---|---|
| Competitor precision | 100% | Discovered competitors that are on the curated list |
| Cited items | 100% | Gaps, opportunities and ideas that kept a valid citation |
| Bad reference rate | 0% | Citation ids that pointed at no source (removed by the critic) |
| Ideas backed by market evidence | 100% | Ideas citing a competitor page, news or review, not just the startup's own site |
| Ideas backed by customer complaints | 48% | Ideas citing a forum thread or review |
| Schema-valid LLM outputs | 83% | JSON valid on the first try (the rest were repaired) |
| Complete implementation plans | 83% | ≥3 phases, ≥3 bottlenecks with solutions, ≥2 metrics, ≥3 first-week tasks |
| Judge: idea quality | 3.89 / 5 | Specific, grounded, actionable, novel |
| Judge: plan quality | 4.36 / 5 | Feasible, realistic bottlenecks, measurable |
| Judge: overall | 4.50 / 5 | Would a founder act on it? |
| Latency | 157 s | Wall clock per run (Groq free tier waits included) |
| Olostep credits | 121 | Per run |
| LLM tokens | 15918 in / 10060 out | Per run |
| Cost | $0.073 | Per run at list prices |

## Cost model

| Volume | Olostep credits | Olostep USD | LLM USD | Total USD |
|---|---|---|---|---|
| 1 run | 121 | $0.06 | $0.01 | $0.07 |
| 100 runs | 12075 | $6.04 | $1.28 | $7.32 |
| 1000 runs | 120750 | $60.38 | $12.80 | $73.17 |

Olostep at $0.5 per 1,000 credits; LLM at Groq list prices (the free tier costs $0 but limits throughput).

## Per case

| Case | Competitors found | Precision | Cited | Bad refs | Market-backed ideas | Complaints | Plans complete | Judge (ideas / plans / overall) | Credits | Time |
|---|---|---|---|---|---|---|---|---|---|---|
| cal | YouCanBookMe, SavvyCal, Acuity Scheduling | 100% | 100% | 0% | 100% | 6 | 100% | 3.7 / 3.9 / 5 | 121 | 162s |
| plausible | Fathom Analytics, Simple Analytics, Matomo | 100% | 100% | 0% | 100% | 6 | 33% | 4.0 / 4.7 / 5 | 121 | 153s |
| posthog | Amplitude, Mixpanel, Fullstory | 100% | 100% | 0% | 100% | 12 | 100% | 3.9 / 4.6 / 4 | 120 | 159s |
| linear | Jira, Shortcut, Plane | 100% | 100% | 0% | 100% | 10 | 100% | 3.9 / 4.3 / 4 | 121 | 153s |

## Judge verdicts

- **cal:** Cal.com is in a strong position to execute the White-Label plan immediately, but should prioritize the External AI integration over the high-cost support SLA expansion.
- **plausible:** The brief is highly strategic, identifying clear gaps in Plausible's current feature set that align with competitive pressures (Fathom/Simple Analytics) while maintaining privacy constraints.
- **posthog:** Actionable and well-supported by evidence, though the mobile SDK idea assumes a gap that may not fully exist in the current product, and pricing novelty is low; still, a founder could execute these immediately.
- **linear:** Solid strategy with actionable execution plans, though some ideas rely on outdated competitive intel (Jira) and basic feature parity (Custom Fields) rather than bold innovation.

## Method

- Golden set: `eval/golden.json` (startup URL + hand-curated competitor domains).
- Each case runs the real agent with fresh competitor discovery (`track: false`) and its own credit cap; the whole eval has a budget.
- Automated metrics: `lib/eval/metrics.ts` (unit-tested). Judge: `lib/eval/judge.ts`, rubric below, on a different model family from the writer.
- Traces for every run are in `.data/runs/` (not committed).

<details><summary>Judge rubric</summary>

```
Score each item 1-5 (5 = best):
IDEAS
- specificity: names concrete features, segments or competitors from THIS market (1 = generic advice that fits any startup).
- grounded: the cited evidence (source titles given) plausibly supports the idea (1 = citations unrelated or decorative).
- actionable: a team could start on it next week (1 = vague aspiration).
- novel: not something the startup obviously already has, per its own profile (1 = it already exists).
PLANS
- feasible: phases and durations are realistic for a small startup team.
- bottlenecks_realistic: the bottlenecks are real risks for this idea and the solutions actually address them.
- measurable: goal and success metrics are concrete and measurable.
OVERALL: would a founder act on this brief? (1 = no, 5 = yes, immediately)
```
</details>
