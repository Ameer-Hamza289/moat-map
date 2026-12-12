// MongoDB: saved chats, per-user settings (the Notion connection) and user feedback. MONGODB_URI in .env.local.
import { MongoClient, type Db } from 'mongodb';

export type ChatDoc = { _id: string; email: string; title: string; turns: unknown[]; createdAt: Date; updatedAt: Date };
export type UserRole = 'admin' | 'user';
export type UserDoc = {
  _id: string; // email
  name?: string;
  picture?: string;
  provider?: 'google' | 'password'; // how the account was created
  emailVerified?: boolean; // true once Google confirmed the address; password sign-ups can't prove it
  lastLoginAt?: Date;
  notion?: string | null; // sealed tokens (lib/notion)
  passwordHash?: string; // scrypt$salt$hash (email/password accounts)
  role?: UserRole;
  createdAt?: Date;
  updatedAt?: Date;
  blocked?: boolean; // suspended from /admin
  blockedAt?: Date;
};
export const FEEDBACK_TYPES = ['bug', 'enhancement', 'feature', 'other'] as const;
export type FeedbackDoc = {
  email: string; type: (typeof FEEDBACK_TYPES)[number]; message: string; page?: string;
  rating?: number; // 1-5 stars, optional (lib/ratings)
  createdAt: Date; resolvedAt?: Date | null;
};
export type ChatSummary = { id: string; title: string; updatedAt: string };

// One client per process; cached on globalThis so dev hot reloads don't open a new pool each time.
const g = globalThis as unknown as { _mongo?: Promise<MongoClient> };

export async function db(): Promise<Db> {
  g._mongo ??= new MongoClient(process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/olostep').connect()
    .catch((e) => { g._mongo = undefined; throw e; }); // don't cache a failed connect
  return (await g._mongo).db(); // database name comes from the URI path
}

export const chats = async () => (await db()).collection<ChatDoc>('chats');
export const users = async () => (await db()).collection<UserDoc>('users');
export const feedback = async () => (await db()).collection<FeedbackDoc>('feedback');

/** The sidebar's list: the user's chats, newest first. Empty if the database is down, so the app still opens. */
export async function listChats(email: string, limit = 50): Promise<ChatSummary[]> {
  try {
    const c = await chats();
    const rows = await c.find({ email }, { projection: { title: 1, updatedAt: 1 } }).sort({ updatedAt: -1 }).limit(limit).toArray();
    return rows.map((r) => ({ id: r._id, title: r.title, updatedAt: r.updatedAt.toISOString() }));
  } catch (e) {
    console.error('[db] listChats failed:', (e as Error).message);
    return [];
  }
}

let indexed = false;
export async function ensureIndexes() {
  if (indexed) return;
  await (await chats()).createIndex({ email: 1, updatedAt: -1 });
  indexed = true;
}

// Blocked users (set from /admin). proxy.ts asks on every request, so answers are cached for 30 s per process.
const blockedCache = new Map<string, { v: boolean; exp: number }>();
export async function isBlocked(email: string): Promise<boolean> {
  const key = email.toLowerCase();
  const hit = blockedCache.get(key);
  if (hit && hit.exp > Date.now()) return hit.v;
  try {
    const v = !!(await (await users()).findOne({ _id: key, blocked: true }, { projection: { _id: 1 } }));
    blockedCache.set(key, { v, exp: Date.now() + 30_000 });
    return v;
  } catch {
    return false; // database down: don't lock everyone out (the app can't do much without it anyway)
  }
}
export const forgetBlocked = (email: string) => blockedCache.delete(email.toLowerCase());
