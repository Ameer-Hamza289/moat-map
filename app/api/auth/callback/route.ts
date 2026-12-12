// GET /api/auth/callback?code&state -> verify state, swap code for Google's ID token, set the session cookie.
import { NextResponse, type NextRequest } from 'next/server';
import { isBlocked, users } from '@/lib/db';
import { cookieOptions, encodeSession, isAllowed, safeNext, SESSION_COOKIE, SESSION_MAX_AGE } from '@/lib/auth';

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  let saved: { state?: string; verifier?: string; next?: string } = {};
  try { saved = JSON.parse(req.cookies.get('oauth')?.value ?? '{}'); } catch {}

  const done = (path: string) => {
    const res = NextResponse.redirect(new URL(path, req.url));
    res.cookies.set('oauth', '', cookieOptions(0, '/api/auth'));
    return res;
  };
  const fail = (error: string) => done(`/login?error=${error}`);

  const code = params.get('code');
  if (params.get('error')) return fail('cancelled');
  if (!code || !saved.state || !saved.verifier || params.get('state') !== saved.state) return fail('state');

  const clientId = process.env.GOOGLE_CLIENT_ID!;
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? '',
      redirect_uri: `${req.nextUrl.origin}/api/auth/callback`,
      grant_type: 'authorization_code',
      code_verifier: saved.verifier,
    }),
  });
  if (!tokenRes.ok) return fail('google');

  // The ID token came straight from Google's token endpoint over TLS, so Google's OIDC docs say its
  // signature needn't be re-checked. We still check who it was issued to, by whom, and that the email is verified.
  const { id_token } = (await tokenRes.json()) as { id_token?: string };
  let claims: { aud?: string; iss?: string; email?: string; email_verified?: boolean; name?: string; picture?: string } = {};
  try { claims = JSON.parse(Buffer.from(id_token!.split('.')[1], 'base64url').toString()); } catch { return fail('google'); }
  const issuerOk = claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
  if (claims.aud !== clientId || !issuerOk || !claims.email || !claims.email_verified) return fail('google');
  if (!isAllowed(claims.email)) return fail('denied');
  if (await isBlocked(claims.email)) return fail('blocked');
  await saveGoogleUser(claims.email, claims.name, claims.picture);

  const res = done(safeNext(saved.next));
  res.cookies.set(
    SESSION_COOKIE,
    encodeSession({ email: claims.email, name: claims.name, picture: claims.picture }),
    cookieOptions(SESSION_MAX_AGE),
  );
  return res;
}

/**
 * Keep the user's basic profile. Google has just proved this person owns the email, so a password someone set
 * through sign-up without proving it (emailVerified false) is dropped: it can't be used to get into their data.
 * A database outage doesn't block sign-in.
 */
async function saveGoogleUser(email: string, name?: string, picture?: string) {
  const _id = email.toLowerCase();
  const now = new Date();
  try {
    const c = await users();
    await c.updateOne({ _id, passwordHash: { $exists: true }, emailVerified: { $ne: true }, role: { $ne: 'admin' } }, { $unset: { passwordHash: '' } });
    await c.updateOne(
      { _id },
      { $set: { name, picture, emailVerified: true, lastLoginAt: now, updatedAt: now }, $setOnInsert: { role: 'user', provider: 'google', createdAt: now } },
      { upsert: true },
    );
  } catch (e) {
    console.error('[auth] saving the Google user failed:', (e as Error).message);
  }
}
