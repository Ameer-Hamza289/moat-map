// GET /api/notion/connect -> Notion's consent screen (opened in a popup), where the user picks their workspace.
import { randomBytes } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { cookieOptions } from '@/lib/auth';

export function GET(req: NextRequest) {
  const clientId = process.env.NOTION_CLIENT_ID;
  if (!clientId) return Response.json({ error: 'NOTION_CLIENT_ID is not set' }, { status: 500 });

  const state = randomBytes(16).toString('base64url');
  const url = new URL('https://api.notion.com/v1/oauth/authorize');
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${req.nextUrl.origin}/api/notion/callback`,
    response_type: 'code',
    owner: 'user',
    state,
  }).toString();

  const res = NextResponse.redirect(url);
  res.cookies.set('notion_oauth', state, cookieOptions(600, '/api/notion'));
  return res;
}
