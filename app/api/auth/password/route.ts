// POST /api/auth/password (form: email, password, next?) -> sign a user in with their email and password.
import { NextResponse, type NextRequest } from 'next/server';
import { cookieOptions, encodeSession, isAllowed, safeNext, SESSION_COOKIE, SESSION_MAX_AGE } from '@/lib/auth';
import { users } from '@/lib/db';
import { tooManyAttempts } from '@/lib/limits';
import { hashPassword, verifyPassword } from '@/lib/password';

const DUMMY = hashPassword('timing-equaliser'); // so an unknown email takes as long as a wrong password

export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null);
  const next = safeNext(String(form?.get('next') ?? ''));
  const fail = (error: string) => NextResponse.redirect(new URL(`/login?error=${error}&next=${encodeURIComponent(next)}`, req.url), 303);
  if (await tooManyAttempts(req, 'login', 10)) return fail('locked');

  const email = String(form?.get('email') ?? '').trim().toLowerCase();
  const password = String(form?.get('password') ?? '');
  let doc;
  try { doc = await (await users()).findOne({ _id: email }); } catch { return fail('server'); }

  const ok = verifyPassword(password, doc?.passwordHash ?? DUMMY) && !!doc?.passwordHash;
  if (!ok || doc!.role === 'admin') return fail('password'); // the admin signs in on /admin, never here
  if (doc!.blocked) return fail('blocked');
  if (!isAllowed(email)) return fail('denied');

  await (await users()).updateOne({ _id: email }, { $set: { lastLoginAt: new Date() } }).catch(() => {});
  const res = NextResponse.redirect(new URL(next, req.url), 303);
  res.cookies.set(SESSION_COOKIE, encodeSession({ email, name: doc!.name }), cookieOptions(SESSION_MAX_AGE));
  return res;
}
