// Abuse limits for every route that spends Olostep credits or LLM tokens (ADR 0015).
//   1. Body size cap: read before parsing, so a huge body can't exhaust memory.
//   2. Rate limit per user: requests per minute (spam, scripted loops).
//   3. One run at a time per user: a lock kept alive by a heartbeat and released when the stream ends. A second request
//      while one runs is refused (409); a lock whose server died expires within LIMIT_LOCK_SECONDS.
//   4. A shared queue: at most LIMIT_MAX_RUNNING runs at once across all users (the free LLM tier serves ~1 run a minute),
//      first come first served, at most LIMIT_QUEUE_MAX waiting. A waiting stream reports its place and an ETA, and
//      hands the client a ticket to reconnect with after LIMIT_QUEUE_WAIT_SECONDS (so waiting never eats a run's 5 minutes).
//   5. Daily credit quota per user AND a global daily cap across all users (protects the account's credits).
//      A run reserves its budget atomically when it gets a slot (so a burst can't overshoot either cap), then the
//      counters are settled to its actual spend when it ends. A run killed before settling stays charged its reservation.
//      A user's first LIMIT_FREE_FAILED_RUNS failed runs a day are free; later ones are charged.
//   6. Daily LLM token quota per user, on every route that calls a model (spending or not).
//      A strategy run's own cap is lowered to what is left today, so a quota can't be overshot by one run.
// Counters live in MongoDB when MONGODB_URI is set (shared by every server instance), otherwise in memory.
import { db } from './db';
import { metered, meteredCall, type Meter } from './telemetry';

const num = (k: string, d: number) => { const v = Number(process.env[k]); return Number.isFinite(v) && v > 0 ? v : d; };
export const LIMITS = {
  get perMinute() { return num('LIMIT_REQUESTS_PER_MINUTE', 8); },
  get userDailyCredits() { return num('LIMIT_USER_DAILY_CREDITS', 600); },
  get globalDailyCredits() { return num('LIMIT_GLOBAL_DAILY_CREDITS', 3000); },
  /** A credit-spending run needs at least this much left today to start. */
  get minCreditsToStart() { return num('LIMIT_MIN_CREDITS_TO_START', 40); },
  /** A run's lock, queue ticket and slot expire this long after the last heartbeat (sent every third of it). */
  get lockSeconds() { return num('LIMIT_LOCK_SECONDS', 45); },
  /** Runs at once across all users. */
  get maxRunning() { return num('LIMIT_MAX_RUNNING', 3); },
  /** People waiting in line at most; past that a new run is refused with "at capacity". */
  get queueMax() { return num('LIMIT_QUEUE_MAX', 20); },
  /** How long one request waits in line before the client reconnects with its ticket. */
  get queueWaitSeconds() { return num('LIMIT_QUEUE_WAIT_SECONDS', 40); },
  get queuePollMs() { return num('LIMIT_QUEUE_POLL_MS', 3000); },
  /** Typical run length, for the ETA shown in line. */
  get runSecondsEstimate() { return num('LIMIT_RUN_SECONDS_ESTIMATE', 150); },
  /** Failed runs a user gets free per day; past that a failed run is charged like any other. */
  get freeFailedRuns() { return num('LIMIT_FREE_FAILED_RUNS', 2); },
  /** LLM tokens (in + out) a user may use per day. A strategy run uses ~25k. */
  get userDailyTokens() { return num('LIMIT_USER_DAILY_TOKENS', 400_000); },
  maxBodyBytes: 64_000,
};

// ---------- Counter store ----------

export interface CounterStore {
  /** Add `by` to a counter and return the new value. The counter expires after ttlSec. */
  incr(key: string, by: number, ttlSec: number): Promise<number>;
  get(key: string): Promise<number>;
  /** Take the lock for `token`, replacing whoever held it. */
  acquire(key: string, ttlSec: number, token: string): Promise<void>;
  /** Whether `token` still holds the lock. */
  holds(key: string, token: string): Promise<boolean>;
  /** Free the lock, only if `token` still holds it. */
  release(key: string, token: string): Promise<void>;
  /** Take the lock only if it is free, expired or already held by `token` (atomic). */
  tryAcquire(key: string, ttlSec: number, token: string): Promise<boolean>;
  /** Extend a lock `token` holds. */
  refresh(key: string, ttlSec: number, token: string): Promise<void>;
  /** Add `by` only if the result stays at or under `max` (atomic). */
  incrIfAtMost(key: string, by: number, max: number, ttlSec: number): Promise<boolean>;
  /** Join the line under `key` (keeps the original place if already in it); returns the join time. */
  enqueue(key: string, ttlSec: number, token: string): Promise<number>;
  /** Live entries whose key starts with `prefix`; with `before`, only those that joined earlier. */
  countLive(prefix: string, before?: { at: number; key: string }): Promise<number>;
}

export class MemoryStore implements CounterStore {
  private m = new Map<string, { v: number; exp: number; t?: string; at?: number }>();
  private live(key: string) { const e = this.m.get(key); if (e && e.exp <= Date.now()) { this.m.delete(key); return undefined; } return e; }
  async incr(key: string, by: number, ttlSec: number) {
    const e = this.live(key) ?? { v: 0, exp: Date.now() + ttlSec * 1000 };
    e.v += by;
    this.m.set(key, e);
    return e.v;
  }
  async get(key: string) { return this.live(key)?.v ?? 0; }
  async acquire(key: string, ttlSec: number, token: string) { this.m.set(key, { v: 1, exp: Date.now() + ttlSec * 1000, t: token }); }
  async holds(key: string, token: string) { return this.live(key)?.t === token; }
  async release(key: string, token: string) { if (this.m.get(key)?.t === token) this.m.delete(key); }
  async tryAcquire(key: string, ttlSec: number, token: string) {
    const e = this.live(key);
    if (e && e.t !== token) return false;
    this.m.set(key, { v: 1, exp: Date.now() + ttlSec * 1000, t: token });
    return true;
  }
  async refresh(key: string, ttlSec: number, token: string) { const e = this.m.get(key); if (e?.t === token) e.exp = Date.now() + ttlSec * 1000; }
  async incrIfAtMost(key: string, by: number, max: number, ttlSec: number) {
    if ((await this.get(key)) + by > max) return false;
    await this.incr(key, by, ttlSec);
    return true;
  }
  async enqueue(key: string, ttlSec: number, token: string) {
    const e = this.live(key);
    const at = e?.at ?? Date.now();
    this.m.set(key, { v: 1, exp: Date.now() + ttlSec * 1000, t: token, at });
    return at;
  }
  async countLive(prefix: string, before?: { at: number; key: string }) {
    let n = 0;
    for (const k of [...this.m.keys()]) {
      if (!k.startsWith(prefix)) continue;
      const e = this.live(k);
      if (!e) continue;
      if (before && !((e.at ?? 0) < before.at || ((e.at ?? 0) === before.at && k < before.key))) continue;
      n++;
    }
    return n;
  }
}

const isDup = (e: any) => e?.code === 11000;

class MongoStore implements CounterStore {
  private indexed: Promise<unknown> | null = null;
  private async col() {
    const c = (await db()).collection<{ _id: string; v: number; exp: Date; t?: string; at?: number }>('limits');
    this.indexed ??= c.createIndex({ exp: 1 }, { expireAfterSeconds: 0 }).catch(() => { this.indexed = null; });
    return c;
  }
  async incr(key: string, by: number, ttlSec: number) {
    const c = await this.col();
    const r = await c.findOneAndUpdate({ _id: key }, { $inc: { v: by }, $setOnInsert: { exp: new Date(Date.now() + ttlSec * 1000) } }, { upsert: true, returnDocument: 'after' });
    return r?.v ?? by;
  }
  async get(key: string) {
    const d = await (await this.col()).findOne({ _id: key });
    return d && d.exp > new Date() ? d.v : 0;
  }
  async acquire(key: string, ttlSec: number, token: string) {
    await (await this.col()).updateOne({ _id: key }, { $set: { v: 1, t: token, exp: new Date(Date.now() + ttlSec * 1000) } }, { upsert: true });
  }
  async holds(key: string, token: string) { return !!(await (await this.col()).findOne({ _id: key, t: token, exp: { $gt: new Date() } })); }
  async release(key: string, token: string) { await (await this.col()).deleteOne({ _id: key, t: token }); }
  // Free, expired or ours: update it. Held by someone else: the filter misses, the upsert collides on _id (E11000).
  async tryAcquire(key: string, ttlSec: number, token: string) {
    const now = new Date();
    try {
      await (await this.col()).updateOne(
        { _id: key, $or: [{ exp: { $lte: now } }, { t: token }] },
        { $set: { v: 1, t: token, exp: new Date(now.getTime() + ttlSec * 1000) } },
        { upsert: true },
      );
      return true;
    } catch (e) { if (isDup(e)) return false; throw e; }
  }
  async refresh(key: string, ttlSec: number, token: string) {
    await (await this.col()).updateOne({ _id: key, t: token }, { $set: { exp: new Date(Date.now() + ttlSec * 1000) } });
  }
  async incrIfAtMost(key: string, by: number, max: number, ttlSec: number) {
    if (by > max) return false;
    try {
      await (await this.col()).updateOne(
        { _id: key, v: { $lte: max - by } },
        { $inc: { v: by }, $setOnInsert: { exp: new Date(Date.now() + ttlSec * 1000) } },
        { upsert: true },
      );
      return true;
    } catch (e) { if (isDup(e)) return false; throw e; }
  }
  async enqueue(key: string, ttlSec: number, token: string) {
    const r = await (await this.col()).findOneAndUpdate(
      { _id: key },
      { $set: { t: token, exp: new Date(Date.now() + ttlSec * 1000) }, $setOnInsert: { v: 1, at: Date.now() } },
      { upsert: true, returnDocument: 'after' },
    );
    return r?.at ?? Date.now();
  }
  async countLive(prefix: string, before?: { at: number; key: string }) {
    const esc = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return (await this.col()).countDocuments({
      _id: { $regex: `^${esc}` }, exp: { $gt: new Date() },
      ...(before && { $or: [{ at: { $lt: before.at } }, { at: before.at, _id: { $lt: before.key } }] }),
    });
  }
}

let store: CounterStore | null = null;
const g = globalThis as unknown as { _limitsMem?: MemoryStore };
export function counterStore(): CounterStore {
  if (store) return store;
  return process.env.MONGODB_URI ? new MongoStore() : (g._limitsMem ??= new MemoryStore());
}
/** Test hook. */
export function setCounterStore(s: CounterStore | null) { store = s; }

// ---------- The guard ----------

export type Limited = { ok: false; response: Response };
/** Streamed while a run waits for a slot. position 0 = its turn now. reconnect: POST again with { ticket } to keep the place. */
export type QueueEvent = { type: 'queued'; position: number; etaSec: number; reconnect?: boolean; ticket?: string };
export type Admitted = {
  ok: true;
  body: any;
  /** Credits left today when admitted: min(user quota left, global cap left). The run's real budget is reserved in waitTurn. */
  creditsLeft: number;
  /** Wrap the run's event stream: counts the credits it spent and releases the user's lock when it ends. */
  track<T>(gen: AsyncGenerator<T>): AsyncGenerator<T>;
  /**
   * Wait in the shared queue for a run slot, then reserve up to `cap` credits. Returns the credits reserved, or null when
   * the run must not start (budget gone: an error event was sent; or the wait hit its limit: a reconnect event was sent).
   * Call it inside the generator passed to track, right before the part that spends (dispatch skips it for small talk).
   */
  waitTurn(cap: number): AsyncGenerator<QueueEvent | { type: 'error'; message: string }, number | null>;
  /** track + waitTurn for a route that always spends: start(credits) runs once a slot and the budget are secured. */
  run<T>(cap: number, start: (credits: number) => AsyncGenerator<T>): AsyncGenerator<T | QueueEvent | { type: 'error'; message: string }>;
  /** Release the lock without running (the route rejected the body after admitting it). */
  release(): Promise<void>;
  /** For a route that is one LLM call, not a stream (outreach): run it and charge its tokens. */
  meter<T>(fn: () => Promise<T>): Promise<T>;
};

const day = () => new Date().toISOString().slice(0, 10);
const secondsToMidnightUtc = () => { const d = new Date(); return Math.ceil((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - d.getTime()) / 1000); };
const tooMany = (error: string, retryAfter: number, status = 429): Limited => ({
  ok: false,
  response: Response.json({ error }, { status, headers: { 'Retry-After': String(Math.max(1, Math.round(retryAfter))) } }),
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const TICKET = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const BUSY_MESSAGE = 'You already have an analysis running. Wait for it to finish, or press Stop on it, then try again.';
export const FULL_MESSAGE = 'MoatMap is at capacity right now. Please try again in a few minutes.';
/** Rough wait for the person at `position` in line (1-based). */
export const etaSeconds = (position: number) => Math.ceil(position / LIMITS.maxRunning) * LIMITS.runSecondsEstimate;
const budgetMessage = (globalShort: boolean) => globalShort
  ? 'The app has used its research budget for today. It resets at midnight UTC.'
  : 'You have used your research budget for today. It resets at midnight UTC.';

/** Read a request body as JSON, refusing anything over maxBytes without buffering it all. */
export async function readJsonCapped(req: Request, maxBytes = LIMITS.maxBodyBytes): Promise<{ ok: true; body: any } | { ok: false; status: 413 | 400 }> {
  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) return { ok: false, status: 413 };
  if (!req.body) return { ok: true, body: {} };
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel().catch(() => {}); return { ok: false, status: 413 }; }
    chunks.push(value);
  }
  try {
    const text = Buffer.concat(chunks).toString('utf8');
    return { ok: true, body: text ? JSON.parse(text) : {} };
  } catch {
    return { ok: true, body: {} }; // routes validate the shape and answer 400
  }
}

/**
 * Admit a request from a signed-in user, or answer 413/429/409/503.
 * spends: the route can spend Olostep credits (quota, the one-run lock and the queue apply).
 * A client reconnecting from the queue sends { ticket } in the body to keep its place.
 */
export async function admit(req: Request, who: string | undefined, opts: { spends: boolean; maxBytes?: number; /** Routes with a fixed cap need that much left to start. */ minCredits?: number }): Promise<Limited | Admitted> {
  const user = (who ?? 'anonymous').toLowerCase();
  const s = counterStore();

  const read = await readJsonCapped(req, opts.maxBytes);
  if (!read.ok) return { ok: false, response: Response.json({ error: read.status === 413 ? 'Request too large.' : 'Bad request.' }, { status: read.status }) };

  let locked = false;
  const ticket = typeof read.body?.ticket === 'string' && TICKET.test(read.body.ticket) ? (read.body.ticket as string) : null;
  const token = ticket ?? crypto.randomUUID();
  try {
    const minute = Math.floor(Date.now() / 60000);
    const n = await s.incr(`rate:${user}:${minute}`, 1, 120);
    if (n > LIMITS.perMinute) return tooMany('Too many requests. Wait a minute and try again.', 60 - (Date.now() / 1000) % 60);
    // ponytail: checked before the run, so one run can go past the quota; the next one is refused.
    if (await s.get(`tokens:${user}:${day()}`) >= LIMITS.userDailyTokens) {
      return tooMany('You have used your analysis budget for today. It resets at midnight UTC.', secondsToMidnightUtc());
    }

    let creditsLeft = Infinity;
    const need = Math.max(LIMITS.minCreditsToStart, opts.minCredits ?? 0);
    const lockKey = `lock:${user}`, queueKey = `queue:${token}`;
    if (opts.spends) {
      // A quick read so an empty budget is refused before queueing; the binding check is the reservation in waitTurn.
      const [mine, all] = await Promise.all([s.get(`credits:${user}:${day()}`), s.get(`credits:*:${day()}`)]);
      creditsLeft = Math.min(LIMITS.userDailyCredits - mine, LIMITS.globalDailyCredits - all);
      if (creditsLeft < need) return tooMany(budgetMessage(LIMITS.globalDailyCredits - all < need), secondsToMidnightUtc());
      // One run per user: refuse while another run of theirs is alive (a reconnect with its own ticket is that same run).
      if (!(await s.tryAcquire(lockKey, LIMITS.lockSeconds, token))) {
        return { ok: false, response: Response.json({ error: BUSY_MESSAGE }, { status: 409 }) };
      }
      locked = true;
      // The line is full: refuse new arrivals (a reconnect already holds its place).
      const inLine = ticket ? await s.countLive(queueKey) : 0;
      if (!inLine && await s.countLive('queue:') >= LIMITS.queueMax) {
        await s.release(lockKey, token).catch(() => {});
        locked = false;
        return tooMany(FULL_MESSAGE, etaSeconds(LIMITS.queueMax), 503);
      }
    }

    // ---- per-run state ----
    let slotKey: string | null = null;
    let queued = false;
    let requeued = false; // the wait hit its limit: keep the lock and the place for the client's reconnect
    let reserved: number | null = null;
    const ttl = LIMITS.lockSeconds;
    // Heartbeat: keeps the lock, the queue ticket and the slot alive while this server is working on the run.
    const beat = locked ? setInterval(() => {
      void Promise.all([
        s.refresh(lockKey, ttl, token),
        queued ? s.refresh(queueKey, ttl, token) : null,
        slotKey ? s.refresh(slotKey, ttl, token) : null,
      ]).catch(() => {});
    }, Math.max(1000, (ttl * 1000) / 3)) : null;
    (beat as any)?.unref?.();

    const release = async () => {
      if (beat) clearInterval(beat);
      const frees: Promise<unknown>[] = [];
      if (slotKey) { frees.push(s.release(slotKey, token)); slotKey = null; }
      if (!requeued) {
        if (queued) { frees.push(s.release(queueKey, token)); queued = false; }
        if (locked) { frees.push(s.release(lockKey, token)); locked = false; }
      }
      await Promise.all(frees.map((p) => p.catch(() => {})));
    };

    const takeSlot = async () => {
      for (let i = 0; i < LIMITS.maxRunning; i++) {
        if (await s.tryAcquire(`slot:${i}`, ttl, token)) return `slot:${i}`;
      }
      return null;
    };

    // Reserve min(cap, what's left) on the user's and the global counter, each atomically. Retries a lost race twice.
    const reserve = async (cap: number): Promise<number | 'user' | 'global'> => {
      const userKey = `credits:${user}:${day()}`, globalKey = `credits:*:${day()}`;
      for (let attempt = 0; attempt < 3; attempt++) {
        const [mine, all] = await Promise.all([s.get(userKey), s.get(globalKey)]);
        const amount = Math.floor(Math.min(cap, LIMITS.userDailyCredits - mine, LIMITS.globalDailyCredits - all));
        if (amount < need) return LIMITS.globalDailyCredits - all < need ? 'global' : 'user';
        if (!(await s.incrIfAtMost(userKey, amount, LIMITS.userDailyCredits, 2 * 86400))) continue;
        if (await s.incrIfAtMost(globalKey, amount, LIMITS.globalDailyCredits, 2 * 86400)) return amount;
        await s.incr(userKey, -amount, 2 * 86400); // undo, then try again with fresh numbers
      }
      return 'global';
    };

    async function* waitTurn(cap: number): AsyncGenerator<QueueEvent | { type: 'error'; message: string }, number | null> {
      if (!opts.spends) return cap;
      if (reserved !== null) return reserved;
      const deadline = Date.now() + LIMITS.queueWaitSeconds * 1000;
      const at = await s.enqueue(queueKey, ttl, token);
      queued = true;
      let shown = 0, shownAt = 0;
      for (;;) {
        const [ahead, running] = await Promise.all([s.countLive('queue:', { at, key: queueKey }), s.countLive('slot:')]);
        // First come, first served: only the people at the front of the line try for a free slot.
        if (ahead < LIMITS.maxRunning - running && (slotKey = await takeSlot())) break;
        const position = ahead + 1;
        if (Date.now() >= deadline) {
          requeued = true;
          yield { type: 'queued', position, etaSec: etaSeconds(position), reconnect: true, ticket: token };
          return null;
        }
        if (position !== shown || Date.now() - shownAt > 10_000) { // also a keep-alive for the stream
          yield { type: 'queued', position, etaSec: etaSeconds(position) };
          shown = position; shownAt = Date.now();
        }
        await sleep(LIMITS.queuePollMs * (0.75 + Math.random() / 2));
      }
      await s.release(queueKey, token).catch(() => {});
      queued = false;
      if (shown || ticket) yield { type: 'queued', position: 0, etaSec: 0 };
      const r = await reserve(cap);
      if (typeof r !== 'number') { yield { type: 'error', message: budgetMessage(r === 'global') }; return null; }
      reserved = r;
      return r;
    }

    const chargeTokens = (m: Meter) => (m.tokens > 0 ? s.incr(`tokens:${user}:${day()}`, m.tokens, 2 * 86400).catch(() => 0) : 0);
    const meter = async <T,>(fn: () => Promise<T>): Promise<T> => {
      const m: Meter = { tokens: 0 };
      try { return await meteredCall(m, fn); } finally { await chargeTokens(m); }
    };
    const track = <T,>(gen: AsyncGenerator<T>): AsyncGenerator<T> => (async function* () {
      const m: Meter = { tokens: 0 }; // LLM tokens the run uses (lib/telemetry.ts counts them)
      let toolCredits = 0;
      let finalCredits: number | null = null;
      let failed = false; // ended on our side's error: the user isn't charged (Try again resumes it)
      let checked = Date.now();
      try {
        for await (const e of metered(m, gen)) {
          const ev = e as any;
          if (ev?.type === 'tool_result' && Number.isFinite(ev.credits)) toolCredits += ev.credits;
          if (ev?.type === 'final' && Number.isFinite(ev.credits)) finalCredits = ev.credits;
          if (ev?.type === 'error') failed = true;
          // The lock was taken away (an admin released it, or it expired): stop here (leaving the loop closes `gen`).
          if (locked && Date.now() - checked > 2000) {
            checked = Date.now();
            if (!(await s.holds(lockKey, token).catch(() => true))) break;
          }
          yield e;
        }
      } catch (e) {
        failed = true;
        throw e;
      } finally {
        await chargeTokens(m);
        // The final event carries the run ledger's exact total. Step events are only summed when the run stopped before
        // it (a step's figure can overlap another step that ran in parallel, so their sum can overstate the spend).
        const spent = finalCredits ?? toolCredits;
        const held = reserved ?? 0;
        if (spent > 0 || held > 0) {
          const ttl2 = 2 * 86400;
          // The global cap always counts real spend. A user's first few failed runs a day are free (Try again
          // resumes them); past that they are charged, so one user's failing inputs can't drain the global cap.
          const free = spent > 0 && failed && finalCredits === null
            && (await s.incr(`fails:${user}:${day()}`, 1, ttl2).catch(() => Infinity)) <= LIMITS.freeFailedRuns;
          // Settle: the reservation was already added, so add only the difference to the actual spend.
          const userDelta = (free ? 0 : spent) - held, globalDelta = spent - held;
          await Promise.all([
            userDelta ? s.incr(`credits:${user}:${day()}`, userDelta, ttl2) : null,
            globalDelta ? s.incr(`credits:*:${day()}`, globalDelta, ttl2) : null,
          ]).catch(() => {});
        }
        await release();
      }
    })();
    const run = <T,>(cap: number, start: (credits: number) => AsyncGenerator<T>) => track((async function* () {
      const credits = yield* waitTurn(cap);
      if (credits === null) return;
      yield* start(credits);
    })());

    return { ok: true, body: read.body, creditsLeft, track, waitTurn, run, release, meter };
  } catch (e: any) {
    if (locked) await s.release(`lock:${user}`, token).catch(() => {});
    // The counter store is down (e.g. MongoDB unreachable): fail closed for spending routes, so an outage can't open the tap.
    if (!opts.spends) {
      return { ok: true, body: read.body, creditsLeft: Infinity, track: (g) => g, waitTurn: async function* (cap) { return cap; }, run: (cap, start) => start(cap), release: async () => {}, meter: (fn) => fn() };
    }
    console.error('[limits] counter store failed:', e?.message ?? e);
    return tooMany('Usage limits are unavailable right now. Try again in a minute.', 60, 503);
  }
}

/** Count a sign-in attempt from this IP; true once it is over `max` in 15 minutes. Fails open if the store is down. */
export async function tooManyAttempts(req: Request, scope: string, max: number): Promise<boolean> {
  // Prefer x-real-ip: Vercel sets it to the connecting client and a client can't supply it. The first x-forwarded-for
  // entry is client-controlled on hosts that append to the header, so it is only the fallback.
  const ip = req.headers.get('x-real-ip')?.trim() || req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
  const n = await counterStore().incr(`${scope}:${ip}:${Math.floor(Date.now() / 900_000)}`, 1, 900).catch(() => 0);
  return n > max;
}

/** Credits this user can still spend today (the lower of their quota and the app's), for the sidebar. */
export async function creditsLeftToday(who: string): Promise<{ left: number; limit: number }> {
  const s = counterStore();
  const [mine, all] = await Promise.all([s.get(`credits:${who.toLowerCase()}:${day()}`), s.get(`credits:*:${day()}`)]);
  return { left: Math.max(0, Math.min(LIMITS.userDailyCredits - mine, LIMITS.globalDailyCredits - all)), limit: LIMITS.userDailyCredits };
}
