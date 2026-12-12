// POST { goal } -> newline-delimited JSON stream of AgentEvents (general web-research agent).
import { runAgent, type AgentEvent } from '@/lib/agent';
import { runPipeline } from '@/lib/pipeline';
import { providerName } from '@/lib/llm';
import { ndjson } from '@/lib/stream';
import { getSession } from '@/lib/auth';
import { admit } from '@/lib/limits';
import { MAX_CREDITS } from '@/lib/config';

export const runtime = 'nodejs';
export const maxDuration = 300; // seconds (Vercel: needs a plan that allows it; Hobby caps lower)

export async function POST(req: Request) {
  const gate = await admit(req, (await getSession())?.email, { spends: true, minCredits: MAX_CREDITS });
  if (!gate.ok) return gate.response;
  const { goal } = (gate.body ?? {}) as { goal?: string };
  if (!goal || typeof goal !== 'string' || goal.length > 4000) {
    await gate.release();
    return Response.json({ error: 'Body must be {"goal": string} (max 4000 chars)' }, { status: 400 });
  }
  return ndjson<AgentEvent>(() => gate.track(providerName() ? runAgent(goal) : runPipeline(goal)), (message) => ({ type: 'error', message }));
}
