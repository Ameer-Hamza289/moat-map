// GET /api/notion -> connection status; POST {markdown, title?} -> a new private page in the user's Notion; DELETE -> disconnect.
import { z } from 'zod';
import { getSession } from '@/lib/auth';
import { getNotion, pushPage, setNotion, titleOf } from '@/lib/notion';

const Body = z.object({ markdown: z.string().min(1).max(400_000), title: z.string().max(200).optional() });
const signIn = () => Response.json({ error: 'Sign in required' }, { status: 401 });

export async function GET() {
  const session = await getSession();
  if (!session) return signIn();
  const t = await getNotion(session.email);
  return Response.json({ configured: !!process.env.NOTION_CLIENT_ID, connected: !!t, workspace: t?.workspace ?? null });
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return signIn();
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return Response.json({ error: 'Nothing to send' }, { status: 400 });
  const tokens = await getNotion(session.email);
  if (!tokens) return Response.json({ connect: true }, { status: 409 });

  const r = await pushPage(tokens, titleOf(body.data.markdown, body.data.title ?? ''), body.data.markdown);
  if ('connect' in r) { await setNotion(session.email, null); return Response.json({ connect: true }, { status: 409 }); }
  if ('error' in r) return Response.json({ error: r.error }, { status: 502 });
  if (r.tokens) await setNotion(session.email, r.tokens);
  return Response.json({ url: r.url });
}

export async function DELETE() {
  const session = await getSession();
  if (!session) return signIn();
  await setNotion(session.email, null);
  return Response.json({ ok: true });
}
