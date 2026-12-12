// GET /api/chats -> the signed-in user's chats for the sidebar, newest first.
import { getSession } from '@/lib/auth';
import { listChats } from '@/lib/db';

export async function GET() {
  const session = await getSession();
  if (!session) return Response.json({ error: 'Sign in required' }, { status: 401 });
  return Response.json(await listChats(session.email));
}
