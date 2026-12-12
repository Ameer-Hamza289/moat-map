import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { admit, MemoryStore, readJsonCapped, setCounterStore, type Admitted } from '../lib/limits';
import { ndjson } from '../lib/stream';
import { recordSpan } from '../lib/telemetry';

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('http://x.test/api/strategy', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

async function* spend(credits: number) {
  yield { type: 'tool_result', id: 'a', name: 'search', summary: '', credits, ok: true };
  yield { type: 'final', text: 'done', sources: [], credits, steps: 1 };
}
const drain = async (g: AsyncGenerator<unknown>) => { for await (const _ of g) { /* consume */ } };

beforeEach(() => {
  setCounterStore(new MemoryStore());
  vi.stubEnv('LIMIT_REQUESTS_PER_MINUTE', '3');
  vi.stubEnv('LIMIT_USER_DAILY_CREDITS', '200');
  vi.stubEnv('LIMIT_GLOBAL_DAILY_CREDITS', '300');
  vi.stubEnv('LIMIT_MIN_CREDITS_TO_START', '40');
});
afterEach(() => { setCounterStore(null); vi.unstubAllEnvs(); });

describe('readJsonCapped', () => {
  it('parses a normal body and refuses an oversized one, declared or not', async () => {
    expect(await readJsonCapped(post({ startup: 'cal.com' }))).toEqual({ ok: true, body: { startup: 'cal.com' } });
    expect(await readJsonCapped(post({ x: 'a'.repeat(5000) }), 1000)).toEqual({ ok: false, status: 413 });
    expect(await readJsonCapped(post('{}', { 'content-length': '999999' }), 1000)).toEqual({ ok: false, status: 413 });
  });
  it('treats broken JSON as an empty body for the route to reject', async () => {
    expect(await readJsonCapped(post('{not json'))).toEqual({ ok: true, body: {} });
  });
});

describe('admit', () => {
  it('rate-limits a user per minute, separately from other users', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      const g = await admit(post({}), 'a@x.com', { spends: false });
      statuses.push(g.ok ? 200 : g.response.status);
    }
    expect(statuses).toEqual([200, 200, 200, 429]);
    expect((await admit(post({}), 'b@x.com', { spends: false })).ok).toBe(true);
  });

  it('runs one at a time per user: a new run replaces the old, which stops and still counts its credits', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const first = (await admit(post({}), 'a@x.com', { spends: true })) as Admitted;
    let after = 0;
    async function* slow() { yield { type: 'tool_result', credits: 30 } as any; vi.advanceTimersByTime(3000); yield { type: 'tool_result', credits: 30 } as any; after++; yield { type: 'final', credits: 60 } as any; }
    const it1 = first.track(slow());
    await it1.next();
    const second = (await admit(post({}), 'a@x.com', { spends: true })) as Admitted;
    expect(second.ok).toBe(true); // a stale or abandoned run never blocks the next one
    expect((await it1.next()).done).toBe(true); // the old run stops at its next event
    expect(after).toBe(0);
    await drain(second.track(spend(10)));
    const third = (await admit(post({}), 'a@x.com', { spends: true })) as Admitted;
    expect(third.creditsLeft).toBe(130); // 200 - 60 (old run, both steps it paid for) - 10
    await third.release();
    await first.release(); // the replaced run's release leaves the newer lock alone
    vi.useRealTimers();
  });

  it('frees the lock when the route rejects the body', async () => {
    const g = (await admit(post({}), 'a@x.com', { spends: true })) as Admitted;
    await g.release();
    expect((await admit(post({}), 'a@x.com', { spends: true })).ok).toBe(true);
  });

  it('counts credits per user per day, caps the run to what is left, and refuses past the quota', async () => {
    const g1 = (await admit(post({}), 'a@x.com', { spends: true })) as Admitted;
    expect(g1.creditsLeft).toBe(200);
    await drain(g1.track(spend(170)));
    const g2 = await admit(post({}), 'a@x.com', { spends: true });
    expect(g2.ok).toBe(false);
    const res = (g2 as any).response as Response;
    expect(res.status).toBe(429);
    expect((await res.json()).error).toMatch(/your research budget for today/);
    expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0);
  });

  it('charges the final event\'s exact total, not the sum of overlapping step figures', async () => {
    // Parallel steps (complaints + time machine) used to report overlapping credits: 3 x 30 = 90 shown, 60 really spent.
    async function* overlap() {
      for (let i = 0; i < 3; i++) yield { type: 'tool_result', credits: 30 } as any;
      yield { type: 'final', credits: 60 } as any;
    }
    const g = (await admit(post({}), 'o@x.com', { spends: true })) as Admitted;
    await drain(g.track(overlap()));
    expect(((await admit(post({}), 'o@x.com', { spends: true })) as Admitted).creditsLeft).toBe(140); // 200 - 60
  });

  it('does not charge the user for a run that fails, but still counts it against the global cap', async () => {
    async function* fails() { yield { type: 'tool_result', credits: 25 } as any; yield { type: 'error', message: 'No analysis provider available' } as any; }
    async function* crashes() { yield { type: 'tool_result', credits: 25 } as any; throw new Error('boom'); }
    await drain((await admit(post({}), 'a@x.com', { spends: true }) as Admitted).track(fails()));
    await expect(drain((await admit(post({}), 'a@x.com', { spends: true }) as Admitted).track(crashes()))).rejects.toThrow('boom');
    const a = (await admit(post({}), 'a@x.com', { spends: true })) as Admitted;
    expect(a.creditsLeft).toBe(200); // the user paid nothing
    await a.release();
    const b = (await admit(post({}), 'b@x.com', { spends: true })) as Admitted;
    expect(b.creditsLeft).toBe(200); // min(200, 300 - 50 global)
    await b.release();
    await drain((await admit(post({}), 'c@x.com', { spends: true }) as Admitted).track(spend(200)));
    expect(((await admit(post({}), 'd@x.com', { spends: true })) as Admitted).creditsLeft).toBe(50); // 300 - 50 failed - 200
  });

  it('charges failed runs past the free allowance, so one user cannot drain the global cap', async () => {
    vi.stubEnv('LIMIT_FREE_FAILED_RUNS', '1');
    async function* fails() { yield { type: 'tool_result', credits: 30 } as any; yield { type: 'error', message: 'Could not identify competitors.' } as any; }
    await drain((await admit(post({}), 'a@x.com', { spends: true }) as Admitted).track(fails())); // free
    await drain((await admit(post({}), 'a@x.com', { spends: true }) as Admitted).track(fails())); // charged
    const a = (await admit(post({}), 'a@x.com', { spends: true })) as Admitted;
    expect(a.creditsLeft).toBe(170);
    await a.release();
  });

  it('counts the LLM tokens a run uses and refuses the user past the daily token quota', async () => {
    vi.stubEnv('LIMIT_USER_DAILY_TOKENS', '1000');
    const llmSpan = (n: number) => recordSpan({ kind: 'llm', provider: 'groq', model: 'm', inTokens: n, outTokens: 0, ms: 1, retries: 0, ok: true, json: false });
    async function* talks() { await Promise.resolve(); llmSpan(600); yield { type: 'text', text: 'x' } as any; llmSpan(500); yield { type: 'final', text: 'ok', sources: [], credits: 0, steps: 1 } as any; }
    await drain((await admit(post({}), 'a@x.com', { spends: true }) as Admitted).track(talks()));
    expect((await admit(post({}), 'a@x.com', { spends: true })).ok).toBe(false); // 1100 >= 1000
    // A one-call route (outreach) is metered too.
    const b = (await admit(post({}), 'b@x.com', { spends: false })) as Admitted;
    await b.meter(async () => llmSpan(1200));
    expect((await admit(post({}), 'b@x.com', { spends: false })).ok).toBe(false);
  });

  it('applies a global daily cap across users', async () => {
    const a = (await admit(post({}), 'a@x.com', { spends: true })) as Admitted;
    await drain(a.track(spend(150)));
    const b = (await admit(post({}), 'b@x.com', { spends: true })) as Admitted;
    expect(b.creditsLeft).toBe(150); // min(200 for b, 300 - 150 global)
    await drain(b.track(spend(140)));
    const c = await admit(post({}), 'c@x.com', { spends: true });
    expect(c.ok).toBe(false);
    expect((await (c as any).response.json()).error).toMatch(/app has used its research budget/);
  });

  it('needs a fixed-cap route\'s full cap to be left before it starts', async () => {
    const a = (await admit(post({}), 'a@x.com', { spends: true })) as Admitted;
    await drain(a.track(spend(120)));
    expect((await admit(post({}), 'a@x.com', { spends: true, minCredits: 100 })).ok).toBe(false);
    expect((await admit(post({}), 'a@x.com', { spends: true, minCredits: 50 })).ok).toBe(true);
  });

  it('fails closed for spending routes when the counter store is down', async () => {
    const broken = new MemoryStore();
    broken.incr = async () => { throw new Error('mongo down'); };
    setCounterStore(broken);
    const s = await admit(post({}), 'a@x.com', { spends: true });
    expect(s.ok ? 0 : s.response.status).toBe(503);
    expect((await admit(post({}), 'a@x.com', { spends: false })).ok).toBe(true);
  });

  it('counts the credits of a run the client abandoned mid-way, and frees the lock', async () => {
    const g = (await admit(post({}), 'a@x.com', { spends: true })) as Admitted;
    async function* long() {
      yield { type: 'tool_result', credits: 30 } as any;
      await new Promise((r) => setTimeout(r, 5));
      yield { type: 'tool_result', credits: 30 } as any;
      yield { type: 'final', credits: 60 } as any;
    }
    const it = g.track(long());
    await it.next();
    await it.return(undefined); // what ndjson does when the client goes away
    const again = (await admit(post({}), 'a@x.com', { spends: true })) as Admitted;
    expect(again.ok).toBe(true);
    expect(again.creditsLeft).toBe(170);
  });
});

describe('ndjson', () => {
  it('closes the generator when the client cancels the stream', async () => {
    let closed = false;
    let produced = 0;
    async function* gen() {
      try {
        for (;;) { produced++; yield { n: produced }; await new Promise((r) => setTimeout(r, 2)); }
      } finally { closed = true; }
    }
    const res = ndjson(() => gen(), (m) => ({ n: -1, m }) as any);
    const reader = res.body!.getReader();
    await reader.read();
    await reader.cancel();
    await new Promise((r) => setTimeout(r, 20));
    expect(closed).toBe(true);
    const at = produced;
    await new Promise((r) => setTimeout(r, 20));
    expect(produced).toBe(at);
  });
});
