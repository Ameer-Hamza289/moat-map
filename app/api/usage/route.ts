// GET /api/usage -> { left, limit }: the signed-in user's research credits left today (lib/limits.ts).
import { getSession } from '@/lib/auth';
import { creditsLeftToday } from '@/lib/limits';

export async function GET() {
  const session = await getSession();
  if (!session) return Response.json({ error: 'Sign in required' }, { status: 401 });
  return Response.json(await creditsLeftToday(session.email).catch(() => null));
}
