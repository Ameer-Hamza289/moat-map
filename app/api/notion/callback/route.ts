// GET /api/notion/callback?code&state -> verify state, swap the code for tokens, save them for this user.
// It runs in the popup: it tells the opener how it went and closes, so the page underneath keeps its state.
import { NextResponse, type NextRequest } from 'next/server';
import { cookieOptions, getSession } from '@/lib/auth';
import { exchangeCode, setNotion } from '@/lib/notion';

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const session = await getSession();
  const code = p.get('code');
  const ok = !!session && !p.get('error') && !!code && p.get('state') === req.cookies.get('notion_oauth')?.value;
  const tokens = ok ? await exchangeCode(code!, `${req.nextUrl.origin}/api/notion/callback`) : null;
  if (tokens) await setNotion(session!.email, tokens);
  const status = tokens ? 'connected' : p.get('error') ? 'cancelled' : 'failed';

  const res = new NextResponse(
    `<!doctype html><meta charset="utf-8"><title>Notion</title><p style="font-family:system-ui;padding:2rem">Notion ${status}. ` +
      `You can close this window or <a href="/analyze">go back to the app</a>.</p>` +
      `<script>window.opener&&window.opener.postMessage({notion:${JSON.stringify(status)}},location.origin);window.close()</script>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );
  res.cookies.set('notion_oauth', '', cookieOptions(0, '/api/notion'));
  return res;
}
