// POST /api/auth/admin (form: email, password) -> admin session cookie, then /admin. Errors go back to /admin.
import { NextResponse, type NextRequest } from 'next/server';
import { cookieOptions, encodeSession, isAdminLogin, SESSION_COOKIE, SESSION_MAX_AGE } from '@/lib/auth';
import { counterStore } from '@/lib/limits';

const MAX_TRIES = 5; // per IP per 15 minutes

export async function POST(req: NextRequest) {
  const go = (path: string) => NextResponse.redirect(new URL(path, req.url), 303);
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
  const window = Math.floor(Date.now() / 900_000);
  const tries = await counterStore().incr(`adminlogin:${ip}:${window}`, 1, 900).catch(() => 0);
  if (tries > MAX_TRIES) return go('/admin?error=locked');

  const form = await req.formData().catch(() => null);
  const email = String(form?.get('email') ?? '');
  const password = String(form?.get('password') ?? '');
  if (!isAdminLogin(email, password)) return go('/admin?error=invalid');

  const res = go('/admin');
  res.cookies.set(SESSION_COOKIE, encodeSession({ email: email.trim().toLowerCase(), name: 'Admin', admin: true }), cookieOptions(SESSION_MAX_AGE));
  return res;
}
