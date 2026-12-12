// Google-only sign-in. Stateless: the session is an HMAC-signed cookie, no database.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';

export const SESSION_COOKIE = 'session';
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 days, in seconds
export type Session = { email: string; name?: string; picture?: string; admin?: boolean; exp: number };

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error('AUTH_SECRET must be set (32+ chars). Generate one: openssl rand -base64 32');
  return s;
}
const sign = (data: string) => createHmac('sha256', secret()).update(data).digest('base64url');

export function encodeSession(user: Omit<Session, 'exp'>): string {
  const body = Buffer.from(JSON.stringify({ ...user, exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE })).toString('base64url');
  return `${body}.${sign(body)}`;
}

export function decodeSession(token?: string): Session | null {
  const [body, sig] = token?.split('.') ?? [];
  if (!body || !sig) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(body));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const s = JSON.parse(Buffer.from(body, 'base64url').toString()) as Session;
    return typeof s.email === 'string' && s.exp > Date.now() / 1000 ? s : null;
  } catch {
    return null;
  }
}

export async function getSession() {
  return decodeSession((await cookies()).get(SESSION_COOKIE)?.value);
}

/** AUTH_ALLOWED_EMAILS="a@x.com,b@y.com" limits who can sign in; unset = any verified Google account. */
export function isAllowed(email: string) {
  const list = process.env.AUTH_ALLOWED_EMAILS?.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  return !list?.length || list.includes(email.toLowerCase());
}

/** The one admin account: ADMIN_EMAIL + ADMIN_PASSWORD in the env. Either unset = admin sign-in is off. */
export function isAdminLogin(email: string, password: string) {
  const want = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const pass = process.env.ADMIN_PASSWORD;
  if (!want || !pass) return false;
  const h = (v: string) => createHash('sha256').update(v).digest(); // equal lengths for timingSafeEqual
  // Compare both every time, so timing doesn't say which one was wrong.
  const ok = [timingSafeEqual(h(email.trim().toLowerCase()), h(want)), timingSafeEqual(h(password), h(pass))];
  return ok.every(Boolean);
}

/** Only same-site paths, so ?next= can't bounce users to another site. */
export function safeNext(next: string | null | undefined) {
  return next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : '/analyze';
}

export const cookieOptions = (maxAge: number, path = '/') => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path,
  maxAge,
});
