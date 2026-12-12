// LLM-as-judge for what metrics can't see: are the ideas specific, grounded and actionable, and are the
// plans feasible? The judge runs on a different model family from the writer (see getLLM('judge')),
// gets the brief plus the titles of the sources it cites, and scores against a fixed 1-5 rubric.
import { getLLM, parseJsonObject } from '../llm';
import { JudgeSchema, validate } from '../schemas';
import type { StrategyFinal } from '../strategy';

export const RUBRIC = `Score each item 1-5 (5 = best):
IDEAS
- specificity: names concrete features, segments or competitors from THIS market (1 = generic advice that fits any startup).
- grounded: the cited evidence (source titles given) plausibly supports the idea (1 = citations unrelated or decorative).
- actionable: a team could start on it next week (1 = vague aspiration).
- novel: not something the startup obviously already has, per its own profile (1 = it already exists).
PLANS
- feasible: phases and durations are realistic for a small startup team.
- bottlenecks_realistic: the bottlenecks are real risks for this idea and the solutions actually address them.
- measurable: goal and success metrics are concrete and measurable.
OVERALL: would a founder act on this brief? (1 = no, 5 = yes, immediately)`;

export type JudgeResult = { model: string; ideaScore: number; planScore: number; overall: number; verdict: string; raw: unknown };

export async function judgeBrief(final: StrategyFinal): Promise<JudgeResult | null> {
  const llm = getLLM('judge');
  if (!llm) return null;
  const s = final.strategy;
  const title = (n: number) => `[${n}] ${final.sources[n - 1] ?? '?'}`;
  const brief = {
    startup: { name: s.profile.name, one_liner: s.profile.one_liner, key_features: s.profile.key_features },
    competitors: s.competitors.map((c) => c.name),
    ideas: s.analysis.ideas.map((i) => ({ title: i.title, description: i.description, rationale: i.rationale, evidence: i.evidence.map(title) })),
    plans: s.plans.map((p) => ({ idea: p.idea, goal: p.goal, phases: p.phases.map((ph) => `${ph.name} (${ph.duration}): ${ph.steps.join('; ')}`), bottlenecks: p.bottlenecks, success_metrics: p.success_metrics })),
  };
  const system = `You are a strict evaluator of startup strategy briefs written by an AI agent.\n${RUBRIC}\nReturn JSON: {"ideas": [{"title", "specificity", "grounded", "actionable", "novel", "note"}], "plans": [{"idea", "feasible", "bottlenecks_realistic", "measurable", "note"}], "overall": 1-5, "verdict": one sentence}`;
  const user = JSON.stringify(brief).slice(0, Math.floor(llm.contextChars * 1.2));
  let raw: unknown = null;
  try {
    const res = await llm.chat({ system, messages: [{ role: 'user', content: user }], json: true, maxTokens: 3000 });
    raw = parseJsonObject(res.text);
  } catch {
    const res = await llm.chat({ system: `${system}\nReply with the JSON object only.`, messages: [{ role: 'user', content: user }], maxTokens: 3000 });
    raw = parseJsonObject(res.text);
  }
  const j = validate('judge', JudgeSchema, raw);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  return {
    model: llm.model,
    ideaScore: avg(j.ideas.map((i) => (i.specificity + i.grounded + i.actionable + i.novel) / 4)),
    planScore: avg(j.plans.map((p) => (p.feasible + p.bottlenecks_realistic + p.measurable) / 3)),
    overall: j.overall,
    verdict: j.verdict,
    raw: j,
  };
}
