// POST /api/auth/admin (form: email, password) -> admin session cookie, then /admin. Errors go back to /admin.
import { NextResponse, type NextRequest } from 'next/server';
import { cookieOptions, encodeSession, isAdminLogin, SESSION_COOKIE, SESSION_MAX_AGE } from '@/lib/auth';
import { tooManyAttempts } from '@/lib/limits';

const MAX_TRIES = 5; // per IP per 15 minutes

export async function POST(req: NextRequest) {
  const go = (path: string) => NextResponse.redirect(new URL(path, req.url), 303);
  if (await tooManyAttempts(req, 'adminlogin', MAX_TRIES)) return go('/admin?error=locked');

  const form = await req.formData().catch(() => null);
  const email = String(form?.get('email') ?? '');
  const password = String(form?.get('password') ?? '');
  if (!isAdminLogin(email, password)) return go('/admin?error=invalid');

  const res = go('/admin');
  res.cookies.set(SESSION_COOKIE, encodeSession({ email: email.trim().toLowerCase(), name: 'Admin', admin: true }), cookieOptions(SESSION_MAX_AGE));
  return res;
}
