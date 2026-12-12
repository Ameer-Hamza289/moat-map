// POST /api/auth/logout -> clear the session cookie, back to the home page.
import { NextResponse } from 'next/server';
import { cookieOptions, SESSION_COOKIE } from '@/lib/auth';

export function POST(req: Request) {
  const res = NextResponse.redirect(new URL('/', req.url), 303);
  res.cookies.set(SESSION_COOKIE, '', cookieOptions(0));
  return res;
}
