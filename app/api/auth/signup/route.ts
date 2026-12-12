// POST /api/auth/signup (form: name?, email, password, next?) -> create an email/password account, sign in.
// The app can't send email, so a sign-up can't prove it owns the address. Two guards keep that safe:
// an email that already has an account (Google or password) can't be signed up again, and a later Google
// sign-in for the address drops this unverified password (app/api/auth/callback).
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { cookieOptions, encodeSession, isAllowed, safeNext, SESSION_COOKIE, SESSION_MAX_AGE } from '@/lib/auth';
import { chats, users } from '@/lib/db';
import { tooManyAttempts } from '@/lib/limits';
import { hashPassword } from '@/lib/password';

const Form = z.object({
  name: z.string().trim().max(100).optional(),
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(8).max(200),
});

export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null);
  const next = safeNext(String(form?.get('next') ?? ''));
  const fail = (error: string) => NextResponse.redirect(new URL(`/signup?error=${error}&next=${encodeURIComponent(next)}`, req.url), 303);
  if (await tooManyAttempts(req, 'signup', 10)) return fail('locked');

  const parsed = Form.safeParse({ name: form?.get('name') || undefined, email: form?.get('email'), password: form?.get('password') });
  if (!parsed.success) return fail(parsed.error.issues.some((i) => i.path[0] === 'password') ? 'weak' : 'invalid');
  const { name, email, password } = parsed.data;
  if (!isAllowed(email)) return fail('denied');

  try {
    // Someone who already used the app (e.g. with Google) owns this email's data: don't let a sign-up claim it.
    if (await (await chats()).findOne({ email }, { projection: { _id: 1 } })) return fail('exists');
    const now = new Date();
    await (await users()).insertOne({ _id: email, name, passwordHash: hashPassword(password), role: 'user', provider: 'password', emailVerified: false, createdAt: now, updatedAt: now, lastLoginAt: now });
  } catch (e) {
    if ((e as { code?: number }).code === 11000) return fail('exists'); // _id = email is taken
    console.error('[signup] failed:', (e as Error).message);
    return fail('server');
  }

  const res = NextResponse.redirect(new URL(next, req.url), 303);
  res.cookies.set(SESSION_COOKIE, encodeSession({ email, name }), cookieOptions(SESSION_MAX_AGE));
  return res;
}
