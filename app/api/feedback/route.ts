// POST /api/feedback {type, message, page?} -> store the signed-in user's feedback in MongoDB.
import { z } from 'zod';
import { getSession } from '@/lib/auth';
import { feedback, FEEDBACK_TYPES } from '@/lib/db';

const Body = z.object({ type: z.enum(FEEDBACK_TYPES), message: z.string().trim().min(1).max(5000), page: z.string().max(500).optional() });

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return Response.json({ error: 'Sign in required' }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'Bad request' }, { status: 400 });
  await (await feedback()).insertOne({ email: session.email, ...parsed.data, createdAt: new Date() });
  return Response.json({ ok: true });
}
