// POST { goal } -> newline-delimited JSON stream of AgentEvents (general web-research agent).
import { researchWeb, type AgentEvent } from '@/lib/agent';
import { ndjson } from '@/lib/stream';
import { getSession } from '@/lib/auth';
import { admit } from '@/lib/limits';
import { MAX_CREDITS } from '@/lib/config';

export const runtime = 'nodejs';
export const maxDuration = 300; // seconds (Vercel: needs a plan that allows it; Hobby caps lower)

export async function POST(req: Request) {
  const owner = (await getSession())?.email;
  const gate = await admit(req, owner, { spends: true, minCredits: MAX_CREDITS });
  if (!gate.ok) return gate.response;
  const { goal } = (gate.body ?? {}) as { goal?: string };
  if (!goal || typeof goal !== 'string' || goal.length > 4000) {
    await gate.release();
    return Response.json({ error: 'Body must be {"goal": string} (max 4000 chars)' }, { status: 400 });
  }
  return ndjson<AgentEvent>(() => gate.run(MAX_CREDITS, (credits) => researchWeb(goal, { owner, maxCredits: credits })) as AsyncGenerator<AgentEvent>, (message) => ({ type: 'error', message }));
}
