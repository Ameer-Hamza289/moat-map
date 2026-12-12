// Gate the app and its APIs behind a signed-in session. The landing page, /login and /api/auth stay public.
import { NextResponse, type NextRequest } from 'next/server';
import { decodeSession, SESSION_COOKIE } from '@/lib/auth';

export function proxy(req: NextRequest) {
  if (decodeSession(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  if (req.nextUrl.pathname.startsWith('/api/')) return Response.json({ error: 'Sign in required' }, { status: 401 });
  const login = new URL('/login', req.url);
  login.searchParams.set('next', req.nextUrl.pathname + req.nextUrl.search);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ['/analyze/:path*', '/api/((?!auth/).*)'],
};
