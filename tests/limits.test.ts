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

  it('runs one at a time per user: a second request is refused until the first ends, or its lock expires', async () => {
    const first = (await admit(post({}), 'a@x.com', { spends: true })) as Admitted;
    const second = await admit(post({}), 'a@x.com', { spends: true });
    expect(second.ok ? 200 : second.response.status).toBe(409);
    expect((await (second as any).response.json()).error).toMatch(/already have an analysis running/);
    expect((await admit(post({}), 'b@x.com', { spends: true })).ok).toBe(true); // other users are unaffected
    await drain(first.track(spend(10)));
    const third = (await admit(post({}), 'a@x.com', { spends: true })) as Admitted;
    expect(third.ok).toBe(true);
    // A run whose server died stops sending heartbeats: its lock expires and the user can start again.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.advanceTimersByTime(46_000);
    expect((await admit(post({}), 'a@x.com', { spends: true })).ok).toBe(true);
    vi.useRealTimers();
    await third.release();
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

describe('queue and credit reservation', () => {
  beforeEach(() => {
    vi.stubEnv('LIMIT_QUEUE_POLL_MS', '5');
    vi.stubEnv('LIMIT_REQUESTS_PER_MINUTE', '50');
  });
  const events = async (g: AsyncGenerator<any>) => { const out: any[] = []; for await (const e of g) out.push(e); return out; };

  it('reserves credits atomically, so a burst of runs cannot overshoot the global cap', async () => {
    // global 300, user 200: the first run reserves 200, the second only the 100 left, the third is refused.
    const gates = (await Promise.all(['a', 'b', 'c'].map((u) => admit(post({}), `${u}@x.com`, { spends: true })))) as Admitted[];
    expect(gates.every((g) => g.ok && g.creditsLeft === 200)).toBe(true); // all three read the same counters
    vi.stubEnv('LIMIT_MAX_RUNNING', '5');
    let finish!: () => void;
    const hold = new Promise<void>((r) => { finish = r; });
    const turns = gates.map((g) => g.run(250, async function* (credits) { yield { type: 'text', text: String(credits) } as any; await hold; yield { type: 'final', credits: 0 } as any; }));
    const firsts = await Promise.all(turns.map((t) => t.next()));
    const texts = firsts.map((r) => r.value as any).filter((e) => e.type === 'text').map((e) => e.text).sort();
    const errors = firsts.map((r) => r.value as any).filter((e) => e.type === 'error');
    expect(texts).toEqual(['100', '200']); // 200 + 100 = the 300 global cap, never more
    expect(errors).toEqual([{ type: 'error', message: expect.stringMatching(/app has used its research budget/) }]);
    finish();
    await Promise.all(turns.map(drain));
  });

  it('settles the counters to the actual spend after the run', async () => {
    const g = (await admit(post({}), 'a@x.com', { spends: true })) as Admitted;
    await drain(g.run(250, () => spend(70))); // reserved 200, spent 70
    const next = (await admit(post({}), 'a@x.com', { spends: true })) as Admitted;
    expect(next.creditsLeft).toBe(130);
    await next.release();
  });

  it('keeps a run that was cut off before settling charged its reservation', async () => {
    const g = (await admit(post({}), 'a@x.com', { spends: true })) as Admitted;
    const credits = await (async () => { const w = g.waitTurn(150); for (;;) { const r = await w.next(); if (r.done) return r.value; } })();
    expect(credits).toBe(150); // the function is killed here: no settle, no release
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.advanceTimersByTime(46_000); // the lock and the slot expire without heartbeats
    const next = (await admit(post({}), 'a@x.com', { spends: true })) as Admitted;
    vi.useRealTimers();
    expect(next.creditsLeft).toBe(50);
    await next.release();
  });

  it('queues runs past the slot limit, first come first served, with position and ETA', async () => {
    vi.stubEnv('LIMIT_MAX_RUNNING', '1');
    vi.stubEnv('LIMIT_USER_DAILY_CREDITS', '100');
    vi.stubEnv('LIMIT_GLOBAL_DAILY_CREDITS', '1000');
    let finishA!: () => void;
    const aDone = new Promise<void>((r) => { finishA = r; });
    const a = (await admit(post({}), 'a@x.com', { spends: true })) as Admitted;
    const b = (await admit(post({}), 'b@x.com', { spends: true })) as Admitted;
    const runA = a.run(100, async function* () { yield { type: 'text', text: 'a working' } as any; await aDone; yield { type: 'final', credits: 10 } as any; });
    expect((await runA.next()).value).toMatchObject({ type: 'text' }); // a has the only slot
    const runB = b.run(100, async function* () { yield { type: 'final', credits: 10 } as any; });
    const first = (await runB.next()).value as any;
    expect(first).toMatchObject({ type: 'queued', position: 1, etaSec: 150 });
    finishA();
    await drain(runA);
    const rest = await events(runB);
    expect(rest.map((e) => e.type)).toEqual(['queued', 'final']);
    expect(rest[0].position).toBe(0); // "your turn"
  });

  it('refuses new arrivals when the line is full', async () => {
    vi.stubEnv('LIMIT_MAX_RUNNING', '1');
    vi.stubEnv('LIMIT_QUEUE_MAX', '1');
    vi.stubEnv('LIMIT_USER_DAILY_CREDITS', '100');
    vi.stubEnv('LIMIT_GLOBAL_DAILY_CREDITS', '1000');
    const a = (await admit(post({}), 'a@x.com', { spends: true })) as Admitted;
    const runA = a.run(100, async function* () { yield { type: 'text', text: '' } as any; await new Promise(() => {}); });
    await runA.next();
    const b = (await admit(post({}), 'b@x.com', { spends: true })) as Admitted;
    const runB = b.run(100, () => spend(1));
    await runB.next(); // b is waiting
    const c = await admit(post({}), 'c@x.com', { spends: true });
    expect(c.ok ? 200 : c.response.status).toBe(503);
    expect(await (c as any).response.json()).toEqual({ error: expect.stringMatching(/at capacity/) });
    await runB.return(undefined);
    expect((await admit(post({}), 'c@x.com', { spends: true })).ok).toBe(true); // b left the line
  });

  it('hands a long wait back to the client with a ticket, and the reconnect keeps its place and its lock', async () => {
    vi.stubEnv('LIMIT_MAX_RUNNING', '1');
    vi.stubEnv('LIMIT_QUEUE_WAIT_SECONDS', '0.05');
    vi.stubEnv('LIMIT_USER_DAILY_CREDITS', '100');
    vi.stubEnv('LIMIT_GLOBAL_DAILY_CREDITS', '1000');
    let finishA!: () => void;
    const aDone = new Promise<void>((r) => { finishA = r; });
    const a = (await admit(post({}), 'a@x.com', { spends: true })) as Admitted;
    const runA = a.run(100, async function* () { yield { type: 'text', text: '' } as any; await aDone; yield { type: 'final', credits: 5 } as any; });
    await runA.next();
    const b = (await admit(post({}), 'b@x.com', { spends: true })) as Admitted;
    const out = await events(b.run(100, () => spend(1)));
    const last = out.at(-1);
    expect(last).toMatchObject({ type: 'queued', position: 1, reconnect: true, ticket: expect.any(String) });
    // Someone else can't jump the line while b reconnects, and b's own lock is still b's.
    expect((await admit(post({}), 'b@x.com', { spends: true })).ok).toBe(false);
    const c = (await admit(post({}), 'c@x.com', { spends: true })) as Admitted;
    const runC = c.run(100, () => spend(1));
    expect((await runC.next()).value).toMatchObject({ type: 'queued', position: 2 });
    const b2 = (await admit(post({ ticket: last.ticket }), 'b@x.com', { spends: true })) as Admitted;
    expect(b2.ok).toBe(true);
    finishA();
    await drain(runA);
    const rest = await events(b2.run(100, () => spend(1)));
    expect(rest.map((e) => e.type)).toEqual(['queued', 'tool_result', 'final']);
    await runC.return(undefined);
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
