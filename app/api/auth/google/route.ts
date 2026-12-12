// GET /api/auth/google?next=/analyze -> redirect to Google's consent screen (OAuth code flow + PKCE).
import { createHash, randomBytes } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { cookieOptions, safeNext } from '@/lib/auth';

export function GET(req: NextRequest) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) return Response.json({ error: 'GOOGLE_CLIENT_ID is not set' }, { status: 500 });

  const state = randomBytes(16).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${req.nextUrl.origin}/api/auth/callback`,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();

  const res = NextResponse.redirect(url);
  const next = safeNext(req.nextUrl.searchParams.get('next'));
  res.cookies.set('oauth', JSON.stringify({ state, verifier, next }), cookieOptions(600, '/api/auth'));
  return res;
}
