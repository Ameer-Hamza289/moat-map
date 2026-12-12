// Abuse limits for every route that spends Olostep credits or LLM tokens (ADR 0015).
//   1. Body size cap: read before parsing, so a huge body can't exhaust memory.
//   2. Rate limit per user: requests per minute (spam, scripted loops).
//   3. One run at a time per user (a lock with a timeout, released when the stream ends).
//   4. Daily credit quota per user AND a global daily cap across all users (protects the account's credits).
//      A strategy run's own cap is lowered to what is left today, so a quota can't be overshot by one run.
// Counters live in MongoDB when MONGODB_URI is set (shared by every server instance), otherwise in memory.
import { db } from './db';

const num = (k: string, d: number) => { const v = Number(process.env[k]); return Number.isFinite(v) && v > 0 ? v : d; };
export const LIMITS = {
  get perMinute() { return num('LIMIT_REQUESTS_PER_MINUTE', 8); },
  get userDailyCredits() { return num('LIMIT_USER_DAILY_CREDITS', 600); },
  get globalDailyCredits() { return num('LIMIT_GLOBAL_DAILY_CREDITS', 3000); },
  /** A credit-spending run needs at least this much left today to start. */
  get minCreditsToStart() { return num('LIMIT_MIN_CREDITS_TO_START', 40); },
  get lockSeconds() { return num('LIMIT_LOCK_SECONDS', 360); }, // a bit over the routes' maxDuration (300 s)
  maxBodyBytes: 64_000,
};

// ---------- Counter store ----------

export interface CounterStore {
  /** Add `by` to a counter and return the new value. The counter expires after ttlSec. */
  incr(key: string, by: number, ttlSec: number): Promise<number>;
  get(key: string): Promise<number>;
  /** Take a lock unless someone holds an unexpired one. */
  acquire(key: string, ttlSec: number): Promise<boolean>;
  release(key: string): Promise<void>;
}

export class MemoryStore implements CounterStore {
  private m = new Map<string, { v: number; exp: number }>();
  private live(key: string) { const e = this.m.get(key); if (e && e.exp <= Date.now()) { this.m.delete(key); return undefined; } return e; }
  async incr(key: string, by: number, ttlSec: number) {
    const e = this.live(key) ?? { v: 0, exp: Date.now() + ttlSec * 1000 };
    e.v += by;
    this.m.set(key, e);
    return e.v;
  }
  async get(key: string) { return this.live(key)?.v ?? 0; }
  async acquire(key: string, ttlSec: number) {
    if (this.live(key)) return false;
    this.m.set(key, { v: 1, exp: Date.now() + ttlSec * 1000 });
    return true;
  }
  async release(key: string) { this.m.delete(key); }
}

class MongoStore implements CounterStore {
  private indexed: Promise<unknown> | null = null;
  private async col() {
    const c = (await db()).collection<{ _id: string; v: number; exp: Date }>('limits');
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
  async acquire(key: string, ttlSec: number) {
    const c = await this.col();
    const now = new Date();
    try {
      // Matches only an expired lock (or none, via upsert); a live lock makes the upsert hit the duplicate _id.
      await c.updateOne({ _id: key, exp: { $lte: now } }, { $set: { v: 1, exp: new Date(now.getTime() + ttlSec * 1000) } }, { upsert: true });
      return true;
    } catch (e: any) {
      if (e?.code === 11000) return false;
      throw e;
    }
  }
  async release(key: string) { await (await this.col()).deleteOne({ _id: key }); }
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

    let creditsLeft = Infinity;
    let locked = false;
    if (opts.spends) {
      const [mine, all] = await Promise.all([s.get(`credits:${user}:${day()}`), s.get(`credits:*:${day()}`)]);
      creditsLeft = Math.min(LIMITS.userDailyCredits - mine, LIMITS.globalDailyCredits - all);
      const need = Math.max(LIMITS.minCreditsToStart, opts.minCredits ?? 0);
      if (creditsLeft < need) {
        return tooMany(LIMITS.globalDailyCredits - all < need
          ? 'The app has used its research budget for today. It resets at midnight UTC.'
          : 'You have used your research budget for today. It resets at midnight UTC.', secondsToMidnightUtc());
      }
      locked = await s.acquire(`lock:${user}`, LIMITS.lockSeconds);
      if (!locked) return tooMany('You already have a run going. Wait for it to finish, or stop it first.', 15, 409);
    }

    const track = <T,>(gen: AsyncGenerator<T>): AsyncGenerator<T> => (async function* () {
      let toolCredits = 0;
      let finalCredits: number | null = null;
      try {
        for await (const e of gen) {
          const ev = e as any;
          if (ev?.type === 'tool_result' && Number.isFinite(ev.credits)) toolCredits += ev.credits;
          if (ev?.type === 'final' && Number.isFinite(ev.credits)) finalCredits = ev.credits;
          yield e;
        }
      } finally {
        const spent = Math.max(toolCredits, finalCredits ?? 0);
        if (spent > 0) {
          const ttl = 2 * 86400;
          await Promise.all([s.incr(`credits:${user}:${day()}`, spent, ttl), s.incr(`credits:*:${day()}`, spent, ttl)]).catch(() => {});
        }
        await release();
      }
    })();

    const release = async () => { if (locked) { locked = false; await s.release(`lock:${user}`).catch(() => {}); } };
    return { ok: true, body: read.body, creditsLeft, track, release };
  } catch (e: any) {
    // The counter store is down (e.g. MongoDB unreachable): fail closed for spending routes, so an outage can't open the tap.
    if (!opts.spends) return { ok: true, body: read.body, creditsLeft: Infinity, track: (g) => g, release: async () => {} };
    console.error('[limits] counter store failed:', e?.message ?? e);
    return tooMany('Usage limits are unavailable right now. Try again in a minute.', 60, 503);
  }
}
