// POST /api/feedback {type, message?, rating?, page?} -> store the signed-in user's feedback in MongoDB.
// A message, a 1-5 star rating, or both: at least one is required. A rating with no message has nothing
// to reply to, so it is stored already resolved and stays out of the admin inbox (it still counts in the average).
import { z } from 'zod';
import { getSession } from '@/lib/auth';
import { feedback, FEEDBACK_TYPES } from '@/lib/db';
import { RATING_MAX } from '@/lib/ratings';
import { admit } from '@/lib/limits';

const Body = z.object({
  type: z.enum(FEEDBACK_TYPES),
  message: z.string().trim().max(5000).default(''),
  rating: z.number().int().min(1).max(RATING_MAX).optional(),
  page: z.string().max(500).optional(),
}).refine((b) => b.message.length > 0 || b.rating !== undefined, { message: 'Add a message or a rating' });

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return Response.json({ error: 'Sign in required' }, { status: 401 });
  // Rate limit and body cap (no credits spent): without it a script could fill the feedback collection.
  const gate = await admit(req, session.email, { spends: false, maxBytes: 16_000 });
  if (!gate.ok) return gate.response;
  const parsed = Body.safeParse(gate.body);
  if (!parsed.success) return Response.json({ error: 'Bad request' }, { status: 400 });
  const { rating, page, ...rest } = parsed.data;
  const createdAt = new Date();
  await (await feedback()).insertOne({
    email: session.email, ...rest,
    ...(page !== undefined && { page }),
    ...(rating !== undefined && { rating }),
    createdAt,
    ...(!rest.message && { resolvedAt: createdAt }),
  });
  return Response.json({ ok: true });
}
