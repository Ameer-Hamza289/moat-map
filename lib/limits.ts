// Abuse limits for every route that spends Olostep credits or LLM tokens (ADR 0015).
//   1. Body size cap: read before parsing, so a huge body can't exhaust memory.
//   2. Rate limit per user: requests per minute (spam, scripted loops).
//   3. One run at a time per user: a lock with a timeout, released when the stream ends. A new run takes the lock over
//      and the old run stops at its next event, so a run cut off on the client (tab closed, phone asleep) never blocks the next one.
//   4. Daily credit quota per user AND a global daily cap across all users (protects the account's credits).
//      A user's first LIMIT_FREE_FAILED_RUNS failed runs a day are free; later ones are charged.
//   5. Daily LLM token quota per user, on every route that calls a model (spending or not).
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
  get lockSeconds() { return num('LIMIT_LOCK_SECONDS', 360); }, // a bit over the routes' maxDuration (300 s)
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
}

export class MemoryStore implements CounterStore {
  private m = new Map<string, { v: number; exp: number; t?: string }>();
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
}

class MongoStore implements CounterStore {
  private indexed: Promise<unknown> | null = null;
  private async col() {
    const c = (await db()).collection<{ _id: string; v: number; exp: Date; t?: string }>('limits');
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
export type Admitted = {
  ok: true;
  body: any;
  /** Credits this run may spend: min(today's user quota left, today's global cap left). */
  creditsLeft: number;
  /** Wrap the run's event stream: counts the credits it spent and releases the user's lock when it ends. */
  track<T>(gen: AsyncGenerator<T>): AsyncGenerator<T>;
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
 * Admit a request from a signed-in user, or answer 413/429.
 * spends: the route can spend Olostep credits (quota and the one-run lock apply).
 */
export async function admit(req: Request, who: string | undefined, opts: { spends: boolean; maxBytes?: number; /** Routes with a fixed cap need that much left to start. */ minCredits?: number }): Promise<Limited | Admitted> {
  const user = (who ?? 'anonymous').toLowerCase();
  const s = counterStore();

  const read = await readJsonCapped(req, opts.maxBytes);
  if (!read.ok) return { ok: false, response: Response.json({ error: read.status === 413 ? 'Request too large.' : 'Bad request.' }, { status: read.status }) };

  try {
    const minute = Math.floor(Date.now() / 60000);
    const n = await s.incr(`rate:${user}:${minute}`, 1, 120);
    if (n > LIMITS.perMinute) return tooMany('Too many requests. Wait a minute and try again.', 60 - (Date.now() / 1000) % 60);
    // ponytail: checked before the run, so one run can go past the quota; the next one is refused.
    if (await s.get(`tokens:${user}:${day()}`) >= LIMITS.userDailyTokens) {
      return tooMany('You have used your analysis budget for today. It resets at midnight UTC.', secondsToMidnightUtc());
    }

    let creditsLeft = Infinity;
    let locked = false;
    const token = crypto.randomUUID();
    if (opts.spends) {
      const [mine, all] = await Promise.all([s.get(`credits:${user}:${day()}`), s.get(`credits:*:${day()}`)]);
      creditsLeft = Math.min(LIMITS.userDailyCredits - mine, LIMITS.globalDailyCredits - all);
      const need = Math.max(LIMITS.minCreditsToStart, opts.minCredits ?? 0);
      if (creditsLeft < need) {
        return tooMany(LIMITS.globalDailyCredits - all < need
          ? 'The app has used its research budget for today. It resets at midnight UTC.'
          : 'You have used your research budget for today. It resets at midnight UTC.', secondsToMidnightUtc());
      }
      // A run still holding the lock is one this user left (closed tab, Stop, reload): the new run replaces it.
      await s.acquire(`lock:${user}`, LIMITS.lockSeconds, token);
      locked = true;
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
          // Replaced by a newer run of this user's: stop here (leaving the loop closes `gen`).
          if (locked && Date.now() - checked > 2000) {
            checked = Date.now();
            if (!(await s.holds(`lock:${user}`, token).catch(() => true))) break;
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
        if (spent > 0) {
          const ttl = 2 * 86400;
          // The global cap always counts real spend. A user's first few failed runs a day are free (Try again
          // resumes them); past that they are charged, so one user's failing inputs can't drain the global cap.
          const free = failed && finalCredits === null
            && (await s.incr(`fails:${user}:${day()}`, 1, ttl).catch(() => Infinity)) <= LIMITS.freeFailedRuns;
          const userCharge = free ? [] : [s.incr(`credits:${user}:${day()}`, spent, ttl)];
          await Promise.all([...userCharge, s.incr(`credits:*:${day()}`, spent, ttl)]).catch(() => {});
        }
        await release();
      }
    })();

    const release = async () => { if (locked) { locked = false; await s.release(`lock:${user}`, token).catch(() => {}); } };
    return { ok: true, body: read.body, creditsLeft, track, release, meter };
  } catch (e: any) {
    // The counter store is down (e.g. MongoDB unreachable): fail closed for spending routes, so an outage can't open the tap.
    if (!opts.spends) return { ok: true, body: read.body, creditsLeft: Infinity, track: (g) => g, release: async () => {}, meter: (fn) => fn() };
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
