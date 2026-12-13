import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { briefContext, parseBrief, rankedIdeas, runFollowUp } from '../lib/followup';
import { dispatch } from '../lib/dispatch';
import type { AgentEvent } from '../lib/agent';
import type { ChatRequest, LLM } from '../lib/llm';

const fixture = JSON.parse(readFileSync('tests/fixtures/strategy-final.json', 'utf8'));
const brief = parseBrief(fixture.strategy)!;

function fakeLLM(...replies: string[]) {
  const calls: ChatRequest[] = [];
  const llm: LLM = {
    provider: 'groq', model: 'fake', contextChars: 8000,
    async chat(req) {
      calls.push(req);
      const text = replies[Math.min(calls.length - 1, replies.length - 1)];
      return { text, toolCalls: [], message: { role: 'assistant', text, toolCalls: [] } };
    },
  };
  return { llm, calls };
}

/** A stand-in for the web research agent: records the goal and "spends" 30 credits. */
function fakeWeb() {
  const goals: string[] = [];
  const web = async function* (goal: string): AsyncGenerator<AgentEvent> {
    goals.push(goal);
    yield { type: 'final', text: 'from the web', sources: ['https://x.test'], credits: 30, steps: 2 };
  };
  return { web, goals };
}

const collect = async <T>(g: AsyncGenerator<T>) => { const out: T[] = []; for await (const e of g) out.push(e); return out; };
const credits = (ev: any[]) => ev.filter((e) => e.type === 'tool_result').reduce((n, e) => n + e.credits, 0) + (ev.at(-1)?.credits ?? 0);

describe('parseBrief / rankedIdeas', () => {
  it('accepts a strategy object and rejects anything else', () => {
    expect(brief.profile?.name).toBe('Cal.com');
    expect(parseBrief(null)).toBeNull();
    expect(parseBrief({ hello: 1 })).toBeNull();
    expect(parseBrief('cal.com')).toBeNull();
  });
  it('numbers ideas the way the brief shows them (highest score first)', () => {
    expect(rankedIdeas(brief).map((i) => i.title).slice(0, 2)).toEqual(['Publish a flat team price', 'One-click Calendly import']);
  });
  it('keeps the brief context under the size cap', () => {
    expect(briefContext(brief, 1500).length).toBeLessThanOrEqual(1500);
  });
});

describe('runFollowUp', () => {
  it('shows an existing plan with no LLM call and no credits', async () => {
    const { llm, calls } = fakeLLM('{}');
    const { web, goals } = fakeWeb();
    const ev = await collect(runFollowUp('plan idea 2 for me', brief, 'plan', 2, { llm, web }));
    expect(ev.at(-1)).toMatchObject({ type: 'final', credits: 0 });
    expect((ev.at(-1) as any).text).toContain('Plan for idea 2: One-click Calendly import');
    expect(calls).toHaveLength(0);
    expect(goals).toHaveLength(0);
  });
  it('plans an idea that has no plan yet with one LLM call and no credits', async () => {
    const { llm, calls } = fakeLLM(JSON.stringify({ plans: [{ idea: 'Same-day support for paid teams', goal: 'Answer paid teams the same day', phases: [{ name: 'Staff', duration: '2 weeks', steps: ['Hire'] }], bottlenecks: [], success_metrics: ['median first reply < 4h'], first_week: [] }] }));
    const ev = await collect(runFollowUp('plan idea 4', brief, 'plan', 4, { llm, web: fakeWeb().web }));
    expect(calls).toHaveLength(1);
    expect((ev.at(-1) as any).text).toContain('Plan for idea 4: Same-day support for paid teams');
    expect(credits(ev)).toBe(0);
  });
  it('lists the ideas when the number is out of range', async () => {
    const ev = await collect(runFollowUp('plan idea 9', brief, 'plan', 9, { llm: null }));
    expect((ev.at(-1) as any).text).toContain('pick a number from 1 to 5');
  });
  it('answers from the brief with one LLM call and no credits', async () => {
    const { llm, calls } = fakeLLM('{"enough": true, "answer": "Calendly is the most expensive per seat."}');
    const { web, goals } = fakeWeb();
    const ev = await collect(runFollowUp('go deeper on pricing', brief, 'brief', undefined, { llm, web }));
    expect(ev.at(-1)).toMatchObject({ type: 'final', text: 'Calendly is the most expensive per seat.', credits: 0 });
    expect(calls).toHaveLength(1);
    expect((calls[0].messages[0] as any).content).toContain('<source id="brief"');
    expect(goals).toHaveLength(0);
  });
  it('escalates to web research when the brief is not enough', async () => {
    const { llm } = fakeLLM('{"enough": false, "answer": "The brief has no launch news."}');
    const { web, goals } = fakeWeb();
    const ev = await collect(runFollowUp('what did Calendly launch this week?', brief, 'brief', undefined, { llm, web, goal: 'GOAL WITH CONTEXT' }));
    expect(goals).toEqual(['GOAL WITH CONTEXT']);
    expect(ev.at(-1)).toMatchObject({ text: 'from the web', credits: 30 });
  });
  it('for need=web, tries the brief first and researches only when the brief says it can\'t answer', async () => {
    // The router sent "which competitor is the cheapest?" to the web, but the brief has the answer: 0 credits.
    const answered = fakeLLM('{"enough": true, "answer": "Zcal is cheapest."}');
    const w1 = fakeWeb();
    const ev = await collect(runFollowUp('which competitor is the cheapest?', brief, 'web', undefined, { llm: answered.llm, web: w1.web }));
    expect(w1.goals).toHaveLength(0);
    expect(ev.at(-1)).toMatchObject({ type: 'final', text: 'Zcal is cheapest.', credits: 0 });
    // Fresh news: the brief can't answer, so it researches.
    const fresh = fakeLLM('{"enough": false, "answer": ""}');
    const w2 = fakeWeb();
    await collect(runFollowUp('latest news?', brief, 'web', undefined, { llm: fresh.llm, web: w2.web }));
    expect(fresh.calls).toHaveLength(1);
    expect(w2.goals).toHaveLength(1);
  });
});

describe('dispatch', () => {
  const noStrategy = async function* (): AsyncGenerator<any> { throw new Error('the pipeline must not run'); };

  it('answers small talk with zero credits and never starts the pipeline', async () => {
    for (const t of ['hi', 'asdfghjkl', 'thanks']) {
      const ev = await collect(dispatch(t, { routerLLM: null, strategy: noStrategy as any }));
      expect(ev[0]).toMatchObject({ type: 'route', route: 'chat', by: 'rule' });
      expect(ev.at(-1)).toMatchObject({ type: 'final', credits: 0 });
    }
  });
  it('runs the pipeline on the URL, and on a description with description mode on', async () => {
    const seen: [string, any][] = [];
    const strategy = async function* (input: string, opts: any): AsyncGenerator<any> { seen.push([input, opts]); yield { type: 'final', text: 'ok', sources: [], credits: 1, steps: 1 }; };
    await collect(dispatch('analyze cal.com please', { routerLLM: null, strategy: strategy as any }));
    await collect(dispatch('a scheduling tool for dental clinics', { routerLLM: fakeLLM('{"route":"description"}').llm, strategy: strategy as any }));
    expect(seen[0]).toEqual(['cal.com', { owner: undefined, review: true, context: 'analyze cal.com please' }]);
    expect(seen[1]).toEqual(['a scheduling tool for dental clinics', { owner: undefined, description: true, review: true }]);
  });
  it('reads the site when a description gives it, and keeps the words as context', async () => {
    const seen: [string, any][] = [];
    const strategy = async function* (input: string, opts: any): AsyncGenerator<any> { seen.push([input, opts]); yield { type: 'final', text: 'ok', sources: [], credits: 1, steps: 1 }; };
    const text = 'hey so our site is posthog.com, we do product analytics + session replay + feature flags all in one, mostly sell to startups (seed to series B). churn is happening to mixpanel and amplitude at the bigger accounts. why, and what do we do about it?';
    // Classifier names the site; with no classifier the heuristic finds it too.
    await collect(dispatch(text, { routerLLM: fakeLLM('{"route":"description","website":"posthog.com"}').llm, strategy: strategy as any }));
    await collect(dispatch(text, { routerLLM: null, strategy: strategy as any }));
    for (const s of seen) expect(s).toEqual(['posthog.com', { owner: undefined, review: true, context: text }]);
  });
  it('queues and reserves credits only for real runs: small talk skips the line', async () => {
    const caps: number[] = [];
    const waitTurn = async function* (cap: number): AsyncGenerator<any, number | null> { caps.push(cap); yield { type: 'queued', position: 0, etaSec: 0 }; return 120; };
    const seen: any[] = [];
    const strategy = async function* (_: string, opts: any): AsyncGenerator<any> { seen.push(opts); yield { type: 'final', text: 'ok', sources: [], credits: 1, steps: 1 }; };
    await collect(dispatch('hi', { routerLLM: null, strategy: noStrategy as any, waitTurn, maxCredits: 250 }));
    expect(caps).toEqual([]);
    const ev = await collect(dispatch('cal.com', { routerLLM: null, strategy: strategy as any, waitTurn, maxCredits: 250 }));
    expect(caps).toEqual([250]);
    expect(seen[0].maxCredits).toBe(120); // the run gets what was reserved
    expect(ev.map((e) => e.type)).toEqual(['route', 'queued', 'final']);
    // No slot or no budget: nothing runs.
    const none = async function* (): AsyncGenerator<any, number | null> { yield { type: 'error', message: 'budget' }; return null; };
    expect((await collect(dispatch('cal.com', { routerLLM: null, strategy: noStrategy as any, waitTurn: none }))).at(-1)).toMatchObject({ type: 'error' });
  });
  it('routes a follow-up to the brief, not the pipeline', async () => {
    const ev = await collect(dispatch('plan idea 1', { brief: fixture.strategy, routerLLM: null, followupLLM: null, strategy: noStrategy as any }));
    expect(ev[0]).toMatchObject({ route: 'followup', need: 'plan' });
    expect((ev.at(-1) as any).text).toContain('Publish a flat team price');
  });
});
