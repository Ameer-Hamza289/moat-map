// Shared by the /admin pages and actions: the admin check, typed collections, the audit log, small formatters.
import { getSession } from './auth';
import { db } from './db';

export type RunDoc = {
  _id: string; kind: string; input: string; owner?: string; status?: string; error?: string; completed?: string[]; updatedAt: Date;
  cost?: {
    ms: number; credits: number; creditCap: number; olostepCalls: number; cachedCalls: number; llmCalls: number; inTokens: number; outTokens: number; llmRetries: number;
    usd: { olostep: number; llm: number; total: number };
    byStep: { step: string; credits: number; olostepCalls: number; llmCalls: number; inTokens: number; outTokens: number; ms: number; usd: number }[];
    byModel: { model: string; calls: number; inTokens: number; outTokens: number; usd: number }[];
  };
  spans?: ({ kind: string; step: string; at: number; ok?: boolean; ms?: number; error?: string } & Record<string, unknown>)[];
};
export type LimitDoc = { _id: string; v: number; exp: Date };
export type AuditDoc = { at: Date; admin: string; action: string; target: string; detail?: string };

export const runs = async () => (await db()).collection<RunDoc>('runs');
export const limits = async () => (await db()).collection<LimitDoc>('limits');
export const auditLog = async () => (await db()).collection<AuditDoc>('admin_audit');

/** Every admin action calls this first: Server Actions are reachable by direct POST, so the page gate isn't enough. */
export async function requireAdmin() {
  const s = await getSession();
  if (!s?.admin) throw new Error('Unauthorized');
  return s;
}

export async function audit(admin: string, action: string, target: string, detail?: string) {
  await (await auditLog()).insertOne({ at: new Date(), admin, action, target, detail }).catch(() => {});
}

export const PAGE_SIZE = 25;
export const today = () => new Date().toISOString().slice(0, 10);
export const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
export const fmt = (d?: Date | number | null) =>
  d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) : '—';
export const usd = (n = 0) => (n < 0.01 && n > 0 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);
export const secs = (ms = 0) => (ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`);
/** For user-typed search text inside a $regex. */
export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const pageOf = (p?: string) => Math.max(1, Number.parseInt(p ?? '1', 10) || 1);

export type UserRow = {
  email: string; chats: number; lastActive: Date | null; feedback: number; openFeedback: number;
  runs: number; runCredits: number; spend: number; creditsToday: number; blocked: boolean; notion: boolean;
};

/**
 * Everyone who has used the app, from every collection that records an email (sign-in itself is stateless).
 * ponytail: merged in memory, fine to a few thousand users; move to a users collection written at sign-in past that.
 */
export async function userDirectory(): Promise<UserRow[]> {
  const d = await db();
  const t = today();
  const [chatAgg, fbAgg, runAgg, userDocs, credits] = await Promise.all([
    d.collection('chats').aggregate<{ _id: string; n: number; last: Date }>([{ $group: { _id: '$email', n: { $sum: 1 }, last: { $max: '$updatedAt' } } }]).toArray(),
    d.collection('feedback').aggregate<{ _id: string; n: number; open: number; last: Date }>([{ $group: { _id: '$email', n: { $sum: 1 }, open: { $sum: { $cond: [{ $ifNull: ['$resolvedAt', false] }, 0, 1] } }, last: { $max: '$createdAt' } } }]).toArray(),
    d.collection('runs').aggregate<{ _id: string; n: number; credits: number; usd: number; last: Date }>([{ $match: { owner: { $type: 'string' } } }, { $group: { _id: '$owner', n: { $sum: 1 }, credits: { $sum: '$cost.credits' }, usd: { $sum: '$cost.usd.total' }, last: { $max: '$updatedAt' } } }]).toArray(),
    d.collection<{ _id: string; notion?: string | null; blocked?: boolean }>('users').find({}, { projection: { notion: 1, blocked: 1 } }).toArray(),
    d.collection<LimitDoc>('limits').find({ _id: { $regex: `^credits:[^*].*:${t}$` } }).toArray(),
  ]);
  const rows = new Map<string, UserRow>();
  const row = (email: string) => {
    let r = rows.get(email);
    if (!r) rows.set(email, (r = { email, chats: 0, lastActive: null, feedback: 0, openFeedback: 0, runs: 0, runCredits: 0, spend: 0, creditsToday: 0, blocked: false, notion: false }));
    return r;
  };
  const seen = (r: UserRow, at?: Date) => { if (at && (!r.lastActive || at > r.lastActive)) r.lastActive = at; };
  for (const c of chatAgg) if (c._id) { const r = row(c._id); r.chats = c.n; seen(r, c.last); }
  for (const f of fbAgg) if (f._id) { const r = row(f._id); r.feedback = f.n; r.openFeedback = f.open; seen(r, f.last); }
  for (const x of runAgg) { const r = row(x._id); r.runs = x.n; r.runCredits = x.credits; r.spend = x.usd; seen(r, x.last); }
  for (const u of userDocs) { const r = row(u._id); r.blocked = !!u.blocked; r.notion = !!u.notion; }
  for (const c of credits) row(c._id.slice('credits:'.length, -(t.length + 1))).creditsToday = c.v;
  rows.delete(process.env.ADMIN_EMAIL?.trim().toLowerCase() ?? ''); // the admin account isn't an app user
  return [...rows.values()].sort((a, b) => (b.lastActive?.getTime() ?? 0) - (a.lastActive?.getTime() ?? 0));
}

/** Counts per UTC day for the last `days` days (oldest first), zero-filled. */
export async function perDay(collection: string, field: string, days: number, match: object = {}) {
  const rows = await (await db()).collection(collection).aggregate<{ _id: string; n: number }>([
    { $match: { ...match, [field]: { $gte: new Date(`${daysAgo(days - 1).toISOString().slice(0, 10)}T00:00:00Z`) } } },
    { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: `$${field}` } }, n: { $sum: 1 } } },
  ]).toArray();
  const by = new Map(rows.map((r) => [r._id, r.n]));
  return Array.from({ length: days }, (_, i) => {
    const key = daysAgo(days - 1 - i).toISOString().slice(0, 10);
    return { label: new Date(key).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' }), value: by.get(key) ?? 0 };
  });
}
