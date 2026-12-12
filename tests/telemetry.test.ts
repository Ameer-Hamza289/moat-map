import { describe, expect, it } from 'vitest';
import { BudgetExceeded, Run, recordSpan } from '../lib/telemetry';
import { llmUsd, olostepUsd } from '../lib/pricing';

describe('Run ledger', () => {
  it('attributes spans to the step they ran in, across awaits and parallel work', async () => {
    const run = new Run('test', 'x', 100);
    await run.step('a', async () => {
      await new Promise((r) => setTimeout(r, 5));
      recordSpan({ kind: 'olostep', endpoint: '/scrapes', credits: 1, cached: false, ms: 10, ok: true });
    });
    await Promise.all([
      run.step('b', async () => recordSpan({ kind: 'olostep', endpoint: '/searches', credits: 15, cached: false, ms: 10, ok: true })),
      run.step('c', async () => recordSpan({ kind: 'llm', provider: 'groq', model: 'openai/gpt-oss-120b', inTokens: 1000, outTokens: 500, ms: 10, retries: 1, ok: true, json: true })),
    ]);
    const r = run.report();
    expect(r.credits).toBe(16);
    expect(r.byStep.map((s) => [s.step, s.credits, s.llmCalls])).toEqual([['a', 1, 0], ['b', 15, 0], ['c', 0, 1]]);
    expect(r.llmRetries).toBe(1);
    expect(r.usd.total).toBeCloseTo(olostepUsd(16) + llmUsd('openai/gpt-oss-120b', 1000, 500), 4);
  });

  it('counts one step\'s credits exactly while another step spends in parallel', async () => {
    const run = new Run('test', 'x', 100);
    const before = run.credits;
    await Promise.all([
      run.step('complaints', async () => recordSpan({ kind: 'olostep', endpoint: '/searches', credits: 20, cached: false, ms: 1, ok: true })),
      run.step('history', async () => { for (let i = 0; i < 6; i++) recordSpan({ kind: 'olostep', endpoint: '/scrapes', credits: 1, cached: false, ms: 1, ok: true }); }),
    ]);
    expect(run.credits - before).toBe(26); // a before/after difference mixes both steps
    expect(run.stepCredits('complaints')).toBe(20);
    expect(run.stepCredits('history')).toBe(6);
  });

  it('ignores spans recorded outside a run', () => {
    expect(() => recordSpan({ kind: 'olostep', endpoint: '/maps', credits: 1, cached: false, ms: 1, ok: true })).not.toThrow();
  });

  it('enforces the credit cap, counting in-flight reservations', () => {
    const run = new Run('test', 'x', 30);
    const release = run.reserve(20);
    expect(run.canSpend(10)).toBe(true);
    expect(() => run.reserve(15)).toThrow(BudgetExceeded);
    release();
    expect(run.canSpend(30)).toBe(true);
  });
});

describe('pricing', () => {
  it('prices Olostep credits and known models', () => {
    expect(olostepUsd(1000)).toBeCloseTo(0.5);
    expect(llmUsd('claude-opus-5-5', 1e6, 1e6)).toBeCloseTo(24);
    expect(llmUsd('unknown-model', 1e6, 1e6)).toBe(0);
  });
});
