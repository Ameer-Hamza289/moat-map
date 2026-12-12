import { describe, expect, it } from 'vitest';
import { baseDomain, competitorPrecision, computeMetrics } from '../lib/eval/metrics';

describe('eval metrics', () => {
  it('reduces hosts to their base domain', () => {
    expect(baseDomain('https://www.app.calendly.com/x')).toBe('calendly.com');
    expect(baseDomain('youcanbook.me')).toBe('youcanbook.me');
    expect(baseDomain('https://shop.example.co.uk')).toBe('example.co.uk');
  });

  it('scores competitor precision against the curated list', () => {
    expect(competitorPrecision(['https://calendly.com', 'https://www.savvycal.com', 'https://random.dev'], ['calendly.com', 'savvycal.com'])).toBeCloseTo(2 / 3);
    expect(competitorPrecision([], ['a.com'])).toBe(0);
  });

  it('computes evidence and plan metrics from a final event', () => {
    const final: any = {
      sources: ['https://me.com', 'https://rival.com/pricing', 'https://www.reddit.com/r/x/1'],
      strategy: {
        competitors: [{ name: 'Rival', website: 'https://rival.com' }],
        analysis: { ideas: [{ evidence: [1] }, { evidence: [2] }, { evidence: [3, 1] }] },
        plans: [
          { phases: [1, 2, 3], bottlenecks: [{ solution: 'a' }, { solution: 'b' }, { solution: 'c' }], success_metrics: [1, 2], first_week: [1, 2, 3] },
          { phases: [1], bottlenecks: [], success_metrics: [], first_week: [] },
        ],
        quality: { proposed: 10, kept: 9, dropped: 1, badRefs: 2, refs: 20, complaints: 4, threads: 5, sources: 3, competitors: 1, plans: 2 },
        cost: { credits: 100, usd: { total: 0.06 }, llmCalls: 8, inTokens: 1, outTokens: 2, llmRetries: 0, schema: { checked: 4, valid: 3, repaired: 1 } },
      },
    };
    const m = computeMetrics(final, ['rival.com'], 120);
    expect(m.competitorPrecision).toBe(1);
    expect(m.citedRate).toBeCloseTo(0.9);
    expect(m.badRefRate).toBeCloseTo(0.1);
    expect(m.externalEvidenceRate).toBeCloseTo(2 / 3);
    expect(m.complaintBackedRate).toBeCloseTo(1 / 3);
    expect(m.schemaValidRate).toBeCloseTo(0.75);
    expect(m.planCompleteness).toBe(0.5);
  });
});
