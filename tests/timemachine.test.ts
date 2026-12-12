import { describe, expect, it, vi } from 'vitest';
import {
  addMonths, archiveUrl, asOf, backtest, brier, chain, diffPages, forecast, newSections, pickSnapshots,
  readPage, verifyChain, judgeOutcome, planNames, amount, pickHeadline, when, type ArchivedPage, type CompetitorHistory, type Prediction,
} from '../lib/timemachine';
import type { LLM } from '../lib/llm';

const page = (at: string, kind: 'home' | 'pricing', md: string, n: number): ArchivedPage => ({
  competitor: 'Rival', kind, url: `https://rival.com/${kind === 'home' ? '' : 'pricing'}`, at, archiveUrl: `https://web.archive.org/web/${at.replace(/-/g, '')}000000id_/https://rival.com/${kind}`, n, ...readPage(md),
});

/** A fake LLM that answers from a function of the request, so the test sees what the model was shown. */
const fake = (answer: (system: string, user: string) => unknown): LLM & { seen: string[] } => {
  const seen: string[] = [];
  return {
    provider: 'groq', model: 'fake', contextChars: 13000, seen,
    async chat(req: any) {
      const user = req.messages.map((m: any) => m.content).join('\n');
      seen.push(user);
      return { text: JSON.stringify(answer(req.system, user)) } as any;
    },
  };
};

describe('readPage', () => {
  it('reads headline, prices, plans, free tier and watched terms in code', () => {
    const r = readPage('# The AI scheduling platform\n\n## Free\n$0 forever\n\n## Pro\n$15 per user\n\n## Enterprise\nSSO and SOC 2');
    expect(r.headline).toBe('The AI scheduling platform');
    expect(r.prices).toEqual(['$0', '$15']);
    expect(r.plans).toEqual(['Free', 'Pro']);
    expect(r.free).toBe(true);
    expect(r.terms).toEqual(expect.arrayContaining(['AI', 'enterprise', 'SSO', 'SOC 2', 'per seat']));
  });
});

describe('diffPages', () => {
  it('turns consecutive versions into dated events', () => {
    const ev = diffPages([
      page('2024-01-10', 'pricing', '# Pricing\n## Free\n$0 forever\n## Pro\n$12', 1),
      page('2025-03-02', 'pricing', '# Pricing\n## Pro\n$15\n## Team\n$30', 2),
      page('2024-01-10', 'home', '# Scheduling for everyone', 3),
      page('2025-03-02', 'home', '# The AI scheduling platform for teams', 4),
    ]);
    const what = ev.map((e) => e.what).join('\n');
    expect(what).toContain('$0, $12 → $15, $30');
    expect(what).toContain('Free plan no longer on the pricing page');
    expect(what).toContain('Plans added: Team; removed: Free');
    expect(what).toContain('Homepage headline');
    expect(what).toContain('Starts mentioning AI on the home page');
    expect(ev.every((e) => e.at === '2025-03-02')).toBe(true);
  });
});

describe('pickSnapshots', () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ ts: `20${23 + Math.floor(i / 10)}${String((i % 10) + 1).padStart(2, '0')}01000000`, original: 'https://rival.com' }));
  it('spreads picks over time and keeps the newest version before the cutoff', () => {
    const p = pickSnapshots(rows, 5, '2024-05-15');
    expect(p).toHaveLength(5);
    expect(p[0].ts).toBe(rows[0].ts);
    expect(p.at(-1)!.ts).toBe(rows.at(-1)!.ts);
    expect(p.map((r) => r.ts)).toContain('20240501000000');
  });
});

describe('pickSnapshots around a backtest cutoff', () => {
  it('keeps two versions before the cutoff and spreads the rest after it', () => {
    const rows = Array.from({ length: 36 }, (_, i) => ({ ts: `${2023 + Math.floor(i / 12)}${String((i % 12) + 1).padStart(2, '0')}01000000`, original: 'x' }));
    const p = pickSnapshots(rows, 6, '2025-06-12').map((r) => r.ts.slice(0, 6));
    expect(p.filter((t) => t <= '202506')).toEqual(['202301', '202506']);
    expect(p.filter((t) => t > '202506')).toHaveLength(4);
    expect(p.at(-1)).toBe('202512');
  });
});

describe('newSections', () => {
  it('lists URL sections that appeared, ignoring blog posts and locales', () => {
    const old = ['https://r.com/', 'https://r.com/pricing', 'https://r.com/blog/a'];
    const cur = [...old, 'https://r.com/ai/agents', 'https://r.com/ai/notes', 'https://r.com/de/ai/agents', 'https://r.com/blog/b'];
    expect(newSections(old, cur)).toEqual(['/ai/agents', '/ai/notes']);
  });
});

describe('asOf (point in time)', () => {
  it('hides every page and event after the cutoff', () => {
    const h: CompetitorHistory = {
      competitor: 'Rival', website: 'https://rival.com', newPaths: { from: '2025-01-01', to: '2026-02-01', paths: ['/ai'], archiveUrl: 'x' },
      pages: [page('2024-01-10', 'home', '# A b c', 1), page('2026-01-10', 'home', '# D e f', 2)],
      events: [{ competitor: 'Rival', at: '2026-01-10', kind: 'headline', what: 'x', archiveUrl: 'y', n: 2 }],
    };
    const past = asOf(h, '2025-06-01');
    expect(past.pages.map((p) => p.at)).toEqual(['2024-01-10']);
    expect(past.events).toEqual([]);
    expect(past.newPaths).toBeNull();
  });
});

describe('forecast', () => {
  const h: CompetitorHistory = {
    competitor: 'Rival', website: 'https://rival.com', newPaths: null,
    pages: [page('2024-01-10', 'pricing', '# Pricing\n$12', 1), page('2025-01-10', 'pricing', '# Pricing\n$15', 2)],
    events: diffPages([page('2024-01-10', 'pricing', '# Pricing\n$12', 1), page('2025-01-10', 'pricing', '# Pricing\n$15', 2)]),
  };
  it('drops uncited calls, calls outside the window and unknown competitors', async () => {
    const llm = fake(() => ({ predictions: [
      { competitor: 'rival', claim: 'Raises Pro above $15', by: '2025-09', probability: 0.99, evidence: [2] },
      { competitor: 'Rival', claim: 'Adds an AI plan soon', by: '2025-09', probability: 0.5, evidence: [77] },
      { competitor: 'Rival', claim: 'Something in ten years', by: '2035-01', probability: 0.5, evidence: [2] },
      { competitor: 'Other', claim: 'Unknown company move', by: '2025-09', probability: 0.5, evidence: [2] },
      { competitor: 'Rival', claim: 'Pro price remains at $15', by: '2025-09', probability: 0.9, evidence: [2] },
    ] }));
    const out = await forecast(llm, [h], { asOf: '2025-06-01', horizonMonths: 6, validIds: new Set([1, 2]) });
    expect(out.map((p) => p.claim)).toEqual(['Raises Pro above $15']);
    expect(out[0].competitor).toBe('Rival');
    expect(out[0].probability).toBe(0.95); // clamped
    expect(out[0].status).toBe('open');
  });
});

describe('forecast failures', () => {
  const h: CompetitorHistory = { competitor: 'Rival', website: 'https://rival.com', newPaths: null, pages: [page('2024-01-10', 'pricing', '# Pricing\n$12', 1), page('2025-01-10', 'pricing', '# Pricing\n$15', 2)], events: [] };
  h.events = diffPages(h.pages);
  const limited: LLM = { provider: 'groq', model: 'big', contextChars: 13000, async chat() { throw new Error('Groq 429: Rate limit reached on tokens per day (TPD): Limit 200000'); } };
  it('falls back to another model on a rate limit', async () => {
    const backup = { ...fake(() => ({ predictions: [{ competitor: 'Rival', claim: 'Raises Pro above $15', by: '2025-09', probability: 0.6, evidence: [2] }] })), model: 'small' };
    const errors: string[] = [];
    const out = await forecast(limited, [h], { asOf: '2025-06-01', horizonMonths: 6, validIds: new Set([1, 2]), fallback: backup, errors });
    expect(out).toHaveLength(1);
    expect(errors).toEqual([]);
  });
  it('says why a forecast is missing instead of returning nothing silently', async () => {
    const errors: string[] = [];
    const out = await forecast(limited, [h], { asOf: '2025-06-01', horizonMonths: 6, validIds: new Set([1, 2]), errors });
    expect(out).toEqual([]);
    expect(errors).toEqual(["Rival: the model's daily token limit is used up"]);
  });
});

describe('backtest', () => {
  it('forecasts from data before the cutoff only, then judges against what came after', async () => {
    const h: CompetitorHistory = {
      competitor: 'Rival', website: 'https://rival.com', newPaths: null,
      pages: [page('2024-03-01', 'pricing', '# Pricing\n$12', 1), page('2025-02-01', 'pricing', '# Pricing\n$15', 2), page('2026-06-01', 'pricing', '# Pricing\n$19', 3)],
      events: [],
    };
    h.events = diffPages(h.pages);
    const llm = fake(() => ({ predictions: [{ competitor: 'Rival', claim: 'Raises the price again', by: '2026-08', probability: 0.8, evidence: [2] }] }));
    const judge = fake((_, user) => ({ results: [{ id: user.match(/id (\w+):/)![1], outcome: 'hit', evidence: user.match(/(E\d+) \(2026-06-01\) CHANGE[^:]*: Pricing page prices changed/)![1], why: 'Price went to $19.' }] }));
    const b = await backtest(llm, judge, [h], { today: '2026-12-12', months: 12, validIds: new Set([1, 2, 3]) });
    expect(b!.cutoff).toBe('2025-12-12');
    expect(llm.seen[0]).toContain('$15');
    expect(llm.seen[0]).not.toContain('$19'); // no look-ahead
    expect(judge.seen[0]).toContain('$19');
    expect(b!.hits).toBe(1);
    expect(b!.brier).toBe(0.04);
  });
});

describe('judgeOutcome (checked in code)', () => {
  const p: Prediction = { id: 'x', competitor: 'Rival', claim: 'Adds a free plan', by: '2026-07', probability: 0.6, signals: [], evidence: [1], made_at: '', data_cutoff: '2025-12-12', status: 'open' };
  const items = [
    { id: 'E1', at: '2026-05-01', text: 'Starts mentioning AI on the pricing page', change: true },
    { id: 'E2', at: '2026-06-20', text: 'pricing page: prices $10, $17; free plan no' },
    { id: 'E3', at: '2026-12-03', text: 'Free plan appears on the pricing page', change: true },
  ];
  it('turns a hit dated after the deadline into a miss, using our date not the judge\'s', () => {
    const r = judgeOutcome(p, { outcome: 'hit', evidence: 'E3' }, items, '2026-12-12');
    expect(r.status).toBe('miss');
    expect(r.resolution).toContain('2026-12-03');
  });
  it('keeps a call open when the judge cites no real evidence, and shows no invented reason', () => {
    const r = judgeOutcome(p, { outcome: 'hit', evidence: 'E9' }, items, '2026-12-12');
    expect(r.status).toBe('open');
    expect(r.resolution).toBe('Not settled by the archived versions after the forecast.');
  });
  it('accepts an on-time hit and shows the cited evidence as the reason', () => {
    const r = judgeOutcome({ ...p, claim: 'AI on pricing' }, { outcome: 'hit', evidence: 'E1' }, items, '2026-12-12');
    expect(r.status).toBe('hit');
    expect(r.resolution).toBe('2026-05-01: Starts mentioning AI on the pricing page');
  });
  it('does not count a version that only shows the state as a hit (it may have existed before)', () => {
    expect(judgeOutcome(p, { outcome: 'hit', evidence: 'E2' }, items, '2026-12-12').status).toBe('open');
  });
  it('needs a passed deadline and a version from before it for a miss', () => {
    expect(judgeOutcome(p, { outcome: 'miss', evidence: 'E2' }, items, '2026-12-12').status).toBe('miss');
    expect(judgeOutcome(p, { outcome: 'miss', evidence: 'E3' }, items, '2026-12-12').status).toBe('open'); // a change can't prove a miss
    expect(judgeOutcome({ ...p, by: '2027-03' }, { outcome: 'miss', evidence: 'E2' }, items, '2026-12-12').status).toBe('open');
  });
});

describe('miss from the first version after the deadline', () => {
  it('scores a miss when a later version still lacks the change, and shows date ranges for sparse versions', () => {
    const p: Prediction = { id: 'y', competitor: 'Rival', claim: 'Drops the $12 plan', by: '2025-09', probability: 0.6, signals: [], evidence: [1], made_at: '', data_cutoff: '2025-06-12', status: 'open' };
    const r = judgeOutcome(p, { outcome: 'miss', evidence: 'E1' }, [{ id: 'E1', at: '2026-01-24', text: 'pricing page: prices $12, $20' }], '2026-12-12');
    expect(r.status).toBe('miss');
    expect(r.resolution).toContain('Still not there after the deadline');
    expect(when({ since: '2023-01-07', at: '2025-05-30' })).toBe('between 2023-01-07 and 2025-05-30');
    expect(when({ since: '2025-05-01', at: '2025-05-30' })).toBe('2025-05-30');
  });
  it('leaves a late-seen change unclear when the previous version predates the deadline', () => {
    const p: Prediction = { id: 'z', competitor: 'Rival', claim: 'Adds AI', by: '2025-09', probability: 0.6, signals: [], evidence: [1], made_at: '', data_cutoff: '2025-06-12', status: 'open' };
    const items = [{ id: 'E1', at: '2026-01-24', text: 'CHANGE (between 2025-07-01 and 2026-01-24): Starts mentioning AI', change: true }];
    expect(judgeOutcome(p, { outcome: 'hit', evidence: 'E1' }, items, '2026-12-12').status).toBe('open');
  });
});

describe('prices and headlines', () => {
  it('keeps thousands and k suffixes whole', () => {
    expect(readPage('## Pro\n$15 per seat\n## Enterprise\nfrom $5k or $15,000 a year, $15K max').prices).toEqual(['$15', '$5K', '$15,000']);
    expect(amount('$5K')).toBe(5000);
  });
  it('prefers the HTML h1, decodes entities and skips body-length lines', () => {
    const html = '<title>Acuity | Scheduling</title><h1>Scheduling software to power <em>exceptional</em> client experiences</h1>';
    expect(pickHeadline('## Education and Tutoring', html)).toBe('Scheduling software to power exceptional client experiences');
    expect(pickHeadline('## Reminders &amp; workflows that work', '')).toBe('Reminders & workflows that work');
    expect(pickHeadline('', '<title>The fresh way to find a time to meet | SavvyCal</title>')).toBe('The fresh way to find a time to meet');
    expect(pickHeadline('# Force the scheduler to toggle between many options when they book a slot on a busy day with others', '')).toBe('');
  });
});

describe('planNames', () => {
  it('keeps headings followed by a price and drops prices and filler', () => {
    const md = '# Pricing\n## Always Free\n$0\n## Standard\n$10 per seat\n## $15k\nfor big teams\n## Easy\n$8\n## Enterprise\nContact us\n## FAQ\nIs it free?';
    expect(planNames(md)).toEqual(['Always Free', 'Standard', 'Enterprise']);
  });
  it('does not count a free trial as a free plan', () => {
    expect(readPage('# Pricing\n## Standard\n$20 a month. Start your 7-day free trial.').free).toBe(false);
    expect(readPage('# Pricing\n## Emerging\n$16\nTry it for 7 blissful days absolutely free\n').free).toBe(false);
    expect(readPage('# Pricing\n## Free\nFor individuals\n## Pro\n$12').free).toBe(true);
  });
});

describe('ledger', () => {
  const p = (claim: string, status: Prediction['status'] = 'open', probability = 0.7): Prediction => ({
    id: claim, competitor: 'Rival', claim, by: '2026-06', probability, signals: [], evidence: [1], made_at: '2026-01-01', data_cutoff: '2026-01-01', status,
  });
  it('hash-chains entries and detects edits', () => {
    const list = chain(chain([], [p('a')]), [p('b'), p('a')]);
    expect(list.map((x) => x.id)).toEqual(['a', 'b']);
    expect(verifyChain(list)).toBe(true);
    const edited = list.map((x) => (x.id === 'a' ? { ...x, probability: 0.99 } : x));
    expect(verifyChain(edited)).toBe(false);
  });
  it('scores resolved calls with the Brier score', () => {
    expect(brier([p('a', 'hit', 0.8), p('b', 'miss', 0.2), p('c')])).toBe(0.04);
    expect(brier([p('c')])).toBeNull();
  });
});

describe('competitorHistory (mock Olostep)', () => {
  it('reads archived versions and builds a timeline without spending credits', async () => {
    vi.resetModules();
    vi.stubEnv('OLOSTEP_MOCK', '1');
    const { competitorHistory: run } = await import('../lib/timemachine');
    const reads: string[] = [];
    const h = await run({ name: 'Rival', website: 'https://rival.com' }, {
      now: new Date('2026-12-12T00:00:00Z'),
      read: async (u: string) => { reads.push(u); return /pricing/.test(u) ? `# Pricing\n\n## Pro\n${/\/web\/202[56]/.test(u) ? '$15' : '$12'} per user\n`.padEnd(300, ' ') : '# Scheduling infrastructure for everyone'.padEnd(300, ' '); },
    });
    vi.unstubAllEnvs();
    expect(reads.every((u) => u.startsWith('https://web.archive.org/web/') && u.includes('id_/'))).toBe(true);
    expect(h.pages.length).toBeGreaterThan(0);
    expect(archiveUrl('20240101000000', 'https://x.com')).toBe('https://web.archive.org/web/20240101000000id_/https://x.com');
    expect(addMonths('2026-12-12', -12)).toBe('2025-12-12');
  });
});

describe('prediction ledger storage', () => {
  it('round-trips through lib/store.ts (files without MONGODB_URI) and stays verifiable', async () => {
    const { mkdtempSync } = await import('fs');
    const { tmpdir } = await import('os');
    const path = (await import('path')).default;
    const { vi } = await import('vitest');
    vi.stubEnv('MONGODB_URI', '');
    vi.stubEnv('PREDICTIONS_DIR', mkdtempSync(path.join(tmpdir(), 'pred-')));
    const tm = await import('../lib/timemachine');
    const p = { id: 'p1', competitor: 'A', claim: 'raises prices', by: '2027-06', probability: 0.6, made_at: '2026-12-12', data_cutoff: '2026-12-12', status: 'open' } as any;
    const list = tm.chain([], [p]);
    await tm.saveLedger('a.com', list);
    const back = await tm.loadLedger('a.com');
    expect(back).toHaveLength(1);
    expect(tm.verifyChain(back)).toBe(true);
    expect(await tm.loadLedger('missing.com')).toEqual([]);
    vi.unstubAllEnvs();
  });
});
