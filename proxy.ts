// Gate the app and its APIs behind a signed-in session. The landing page, /login and /api/auth stay public.
// /admin is its own sign-in (email and password): anyone without the admin session sees only that form.
// The admin account sees only /admin; suspended users are signed out.
import { NextResponse, type NextRequest } from 'next/server';
import { cookieOptions, decodeSession, SESSION_COOKIE } from '@/lib/auth';
import { isBlocked } from '@/lib/db';

export async function proxy(req: NextRequest) {
  const session = decodeSession(req.cookies.get(SESSION_COOKIE)?.value);
  const path = req.nextUrl.pathname;
  const isApi = path.startsWith('/api/');
  const isAdminPage = path === '/admin' || path.startsWith('/admin/');

  if (isAdminPage && !session?.admin) {
    return path === '/admin' ? NextResponse.next() : NextResponse.redirect(new URL('/admin', req.url));
  }
  if (!session) {
    if (isApi) return Response.json({ error: 'Sign in required' }, { status: 401 });
    const login = new URL('/login', req.url);
    login.searchParams.set('next', path + req.nextUrl.search);
    return NextResponse.redirect(login);
  }
  if (session.admin && !isAdminPage) {
    return isApi ? Response.json({ error: 'Not available to the admin account' }, { status: 403 }) : NextResponse.redirect(new URL('/admin', req.url));
  }
  if (!session.admin && (await isBlocked(session.email))) {
    const res = isApi ? NextResponse.json({ error: 'Account suspended' }, { status: 403 }) : NextResponse.redirect(new URL('/login?error=blocked', req.url));
    res.cookies.set(SESSION_COOKIE, '', cookieOptions(0));
    return res;
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/analyze/:path*', '/admin/:path*', '/admin', '/api/((?!auth/).*)'],
};
