// Follow-ups on a strategy brief that is already on screen (route "followup" in lib/router.ts).
// Each follow-up runs only the step it needs, cheapest first:
//   plan  -> the brief already has a plan for that idea: show it (no LLM call, no credits);
//            otherwise plan just that one idea (one LLM call, no credits).
//   brief -> answer from the brief (one LLM call, no credits). If the model says the brief doesn't hold the
//            answer, escalate to web research.
//   web   -> the general research agent with the brief as context (Olostep credits, as before the router).
import { z } from 'zod';
import type { AgentEvent } from './agent';
import { researchWeb } from './agent';
import { MAX_CREDITS } from './config';
import { getLLM, parseJsonObject, type LLM } from './llm';
import { fence, UNTRUSTED_POLICY } from './guard';
import { planIdeas, type Analysis, type Idea, type Plan, type Profile, type CompetitorIntel } from './strategy';
import type { FollowNeed } from './router';

/** The parts of a strategy brief a follow-up can use. Everything is optional: the client sends what it has. */
export type Brief = { profile?: Partial<Profile>; competitors?: Partial<CompetitorIntel>[]; analysis?: Partial<Analysis>; plans?: Plan[] };

const loose = z.record(z.string(), z.any());
export const BriefSchema = z.object({
  profile: loose.optional(),
  competitors: z.array(loose).max(20).optional(),
  analysis: loose.optional(),
  plans: z.array(loose).max(20).optional(),
}).passthrough();

/** Accept a brief from the client: the strategy object of a final event, or null when it isn't one. */
export function parseBrief(raw: unknown): Brief | null {
  const r = BriefSchema.safeParse(raw);
  if (!r.success) return null;
  const b = r.data as Brief;
  return b.profile || b.analysis ? { profile: b.profile, competitors: b.competitors, analysis: b.analysis, plans: b.plans } : null;
}

/** Ideas in the order the brief shows them (highest score first), so "idea 2" means the second card. */
export const rankedIdeas = (b: Brief): Idea[] => [...((b.analysis?.ideas ?? []) as Idea[])].sort((x, y) => (y.score ?? 0) - (x.score ?? 0));

const norm = (s: string) => (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
export function planForIdea(plans: Plan[] | undefined, idea: Idea): Plan | null {
  const t = norm(idea.title);
  if (!t) return null;
  return (plans ?? []).find((p) => { const i = norm(p.idea); return !!i && (i.includes(t) || t.includes(i)); }) ?? null;
}

export function renderPlan(p: Plan, n?: number): string {
  const L: string[] = [`## Plan${n ? ` for idea ${n}` : ''}: ${p.idea}`];
  if (p.goal) L.push(`**Goal:** ${p.goal}`);
  for (const ph of p.phases ?? []) L.push(`### ${ph.name}${ph.duration ? ` (${ph.duration})` : ''}\n${(ph.steps ?? []).map((s) => `- ${s}`).join('\n')}`);
  if (p.bottlenecks?.length) L.push(`### Bottlenecks and how to solve them\n${p.bottlenecks.map((b) => `- **${b.bottleneck}:** ${b.solution}`).join('\n')}`);
  if (p.success_metrics?.length) L.push(`### Success metrics\n${p.success_metrics.map((m) => `- ${m}`).join('\n')}`);
  if (p.first_week?.length) L.push(`### First week\n${p.first_week.map((m) => `- ${m}`).join('\n')}`);
  return L.join('\n\n');
}

/** A compact, size-capped view of the brief for one LLM call. */
export function briefContext(b: Brief, maxChars: number): string {
  const ideas = rankedIdeas(b).map((i, k) => ({ n: k + 1, title: i.title, description: i.description, rationale: i.rationale, impact: i.impact, effort: i.effort }));
  const doc = {
    startup: b.profile && { name: b.profile.name, one_liner: b.profile.one_liner, category: b.profile.category, audience: b.profile.audience, pricing: b.profile.pricing, key_features: b.profile.key_features },
    summary: b.analysis?.summary,
    competitors: (b.competitors ?? []).map((c) => ({ name: c.name, website: c.website, positioning: c.positioning, pricing: c.pricing, strengths: c.strengths, weaknesses: c.weaknesses, recent_launches: (c.recent_launches ?? []).map((l) => l.what) })),
    feature_gaps: (b.analysis?.feature_gaps ?? []).map((g) => g.gap),
    switching_opportunities: (b.analysis?.switching_opportunities ?? []).map((s) => `${s.from}: ${s.pain} -> ${s.pitch}`),
    pricing_opportunities: (b.analysis?.pricing_opportunities ?? []).map((p) => p.insight),
    ideas,
    plans: (b.plans ?? []).map((p) => ({ idea: p.idea, goal: p.goal, phases: (p.phases ?? []).map((x) => x.name), bottlenecks: (p.bottlenecks ?? []).map((x) => x.bottleneck) })),
  };
  let json = JSON.stringify(doc);
  // Trim the longest arrays first until it fits.
  for (const k of ['plans', 'switching_opportunities', 'competitors', 'ideas'] as const) {
    if (json.length <= maxChars) break;
    (doc as any)[k] = ((doc as any)[k] ?? []).slice(0, 3);
    json = JSON.stringify(doc);
  }
  return json.slice(0, maxChars);
}

const ANSWER_SYSTEM = `You answer a founder's follow-up question using ONLY the strategy brief in the <source> block (their startup, competitors, gaps, ranked ideas, plans). "We"/"our" means the founder's startup. Be specific and concise (under 250 words, Markdown allowed). Return JSON:
{"enough": boolean (false if answering well needs facts the brief does not have, such as fresh news or a competitor not in it), "answer": string (Markdown; when enough is false, still give what the brief does say; never put line breaks inside a table cell),
 "update": null, or when the founder's message changes priorities or the plan (new facts about their customers, team, budget, or a decision): {"decision": one sentence on what changes, "focus": the idea or work to lead with now (use a brief idea title when one fits), "on_hold": [brief idea titles, copied exactly, to pause], "actions": [{"text": short imperative task, "priority": "High"|"Medium"|"Low", "when": e.g. "Week 1"}] (3-8 tasks)}}
${UNTRUSTED_POLICY}`;

export type PlanUpdate = { decision: string; focus: string; on_hold: string[]; actions: { text: string; priority: 'High' | 'Medium' | 'Low'; when?: string }[] };

const UpdateSchema = z.object({
  decision: z.string().trim().min(1).max(400),
  focus: z.string().trim().max(200).default(''),
  on_hold: z.array(z.string().max(200)).max(10).default([]),
  actions: z.array(z.object({ text: z.string().trim().min(3).max(240), priority: z.enum(['High', 'Medium', 'Low']).catch('Medium'), when: z.string().max(40).optional() })).max(12).default([]),
});
/** The answer model's plan change, or undefined when it made none (or sent something malformed). */
export const parseUpdate = (raw: unknown): PlanUpdate | undefined => (raw ? UpdateSchema.safeParse(raw).data : undefined);

export type FollowUpOptions = {
  /** Goal for the web agent (question + brief context), built by the client as before the router. */
  goal?: string;
  /** Override the LLM (tests). null = no LLM. */
  llm?: LLM | null;
  /** Override the web step (tests). */
  web?: (goal: string) => AsyncGenerator<AgentEvent>;
  /** Credit cap for web research (the user's quota left today). */
  maxCredits?: number;
  /** Who asked, for the web research trace. */
  owner?: string;
};

export async function* runFollowUp(question: string, brief: Brief, need: FollowNeed, idea: number | undefined, opts: FollowUpOptions = {}): AsyncGenerator<AgentEvent> {
  const llm = opts.llm === undefined ? getLLM('main') : opts.llm;
  // Web research falls back to Olostep alone when every LLM is down, so a follow-up still gets an answer.
  const web = opts.web ?? ((g: string) => researchWeb(g, { maxCredits: capOf(opts.maxCredits), owner: opts.owner }));
  const goal = opts.goal || question;

  if (need === 'plan') {
    const ideas = rankedIdeas(brief);
    const pick = idea ? ideas[idea - 1] : undefined;
    if (!pick) {
      yield { type: 'final', text: ideas.length ? `The brief has ${ideas.length} ideas, so pick a number from 1 to ${ideas.length}:\n\n${ideas.map((i, k) => `${k + 1}. ${i.title}`).join('\n')}` : 'This brief has no ranked ideas to plan.', sources: [], credits: 0, steps: 0 };
      return;
    }
    const have = planForIdea(brief.plans, pick);
    if (have) {
      yield { type: 'text', text: `The brief already has a plan for idea ${idea}, so nothing needs to run.` };
      yield { type: 'final', text: renderPlan(have, idea), sources: [], credits: 0, steps: 0 };
      return;
    }
    if (llm) {
      yield { type: 'tool_call', id: 'plan', name: 'plan_implementation', input: { idea: pick.title } };
      const profile = { name: '', one_liner: '', audience: '', pricing: '', key_features: [], ...brief.profile } as Profile;
      const analysis = { feature_gaps: [], switching_opportunities: [], ...brief.analysis } as Analysis;
      const plans = await planIdeas(llm, profile, [pick], analysis).catch(() => [] as Plan[]);
      yield { type: 'tool_result', id: 'plan', name: 'plan_implementation', summary: plans.length ? `Planned "${pick.title}"` : 'Could not plan it', credits: 0, ok: plans.length > 0 };
      if (plans.length) { yield { type: 'final', text: renderPlan(plans[0], idea), sources: [], credits: 0, steps: 1 }; return; }
    }
    // No LLM, or planning failed: fall through to web research with the idea named.
    yield* escalate(web, `Write an implementation plan (phases, bottlenecks and fixes, metrics, first week) for: ${pick.title}. ${pick.description ?? ''}\n\n${goal}`);
    return;
  }

  // The brief is tried first even when the router said "web": the router can be wrong ("which competitor is
  // cheapest?" is in the brief), and the answer model says when the brief really can't answer (fresh news).
  if ((need === 'brief' || need === 'web') && llm) {
    yield { type: 'tool_call', id: 'answer', name: 'answer_from_brief', input: { question: question.slice(0, 200) } };
    let parsed: { enough: boolean; answer: string; update?: PlanUpdate } | null = null;
    try {
      const res = await llm.chat({ system: ANSWER_SYSTEM, messages: [{ role: 'user', content: `${fence('brief', 'strategy brief', briefContext(brief, Math.floor(llm.contextChars * 0.7)))}\n\nQuestion: ${question}` }], json: true, maxTokens: 1800 });
      const j = parseJsonObject(res.text);
      parsed = { enough: j?.enough !== false, answer: String(j?.answer ?? '').trim(), update: parseUpdate(j?.update) };
    } catch {}
    const ok = !!parsed?.answer && parsed.enough;
    yield { type: 'tool_result', id: 'answer', name: 'answer_from_brief', summary: ok ? 'Answered from the saved brief' : 'The brief does not cover this; researching the web', credits: 0, ok };
    if (ok) { yield { type: 'final', text: parsed!.answer, sources: [], credits: 0, steps: 1, ...(parsed!.update && { update: parsed!.update }) }; return; }
  }

  yield* escalate(web, goal);
}

const capOf = (n?: number) => (n != null && Number.isFinite(n) ? Math.min(n, MAX_CREDITS) : undefined);

async function* escalate(web: (g: string) => AsyncGenerator<AgentEvent>, goal: string): AsyncGenerator<AgentEvent> {
  yield { type: 'text', text: 'This needs fresh facts from the web, so I am researching it (uses Olostep credits).' };
  yield* web(goal.slice(0, 4000));
}
