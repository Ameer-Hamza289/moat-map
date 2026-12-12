// PUT /api/chats/:id {title, turns} -> save the signed-in user's chat (created on first save).
import { z } from 'zod';
import { getSession } from '@/lib/auth';
import { chats, ensureIndexes } from '@/lib/db';

const Id = z.string().uuid();
const Body = z.object({ title: z.string().min(1).max(300), turns: z.array(z.record(z.string(), z.unknown())).min(1).max(200) });
const MAX_BYTES = 8_000_000; // under MongoDB's 16 MB document cap

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return Response.json({ error: 'Sign in required' }, { status: 401 });
  const id = Id.safeParse((await params).id);
  const raw = await req.text();
  if (!id.success || raw.length > MAX_BYTES) return Response.json({ error: 'Bad request' }, { status: 400 });
  let parsed;
  try { parsed = Body.safeParse(JSON.parse(raw)); } catch { parsed = null; }
  if (!parsed?.success) return Response.json({ error: 'Bad request' }, { status: 400 });

  await ensureIndexes();
  const now = new Date();
  try {
    // The email is part of the filter: someone else's id can't match, and the upsert then fails on the duplicate _id.
    await (await chats()).updateOne(
      { _id: id.data, email: session.email },
      { $set: { title: parsed.data.title, turns: parsed.data.turns, updatedAt: now }, $setOnInsert: { email: session.email, createdAt: now } },
      { upsert: true },
    );
  } catch (e: any) {
    if (e?.code === 11000) return Response.json({ error: 'Not found' }, { status: 404 });
    throw e;
  }
  return Response.json({ ok: true });
}

