// POST { goal } -> newline-delimited JSON stream of AgentEvents (general web-research agent).
import { runAgent, type AgentEvent } from '@/lib/agent';
import { runPipeline } from '@/lib/pipeline';
import { providerName } from '@/lib/llm';
import { ndjson } from '@/lib/stream';

export const runtime = 'nodejs';
export const maxDuration = 300; // seconds (Vercel: needs a plan that allows it; Hobby caps lower)

export async function POST(req: Request) {
  const { goal } = (await req.json().catch(() => ({}))) as { goal?: string };
  if (!goal || typeof goal !== 'string' || goal.length > 4000) {
    return Response.json({ error: 'Body must be {"goal": string} (max 4000 chars)' }, { status: 400 });
  }
  return ndjson<AgentEvent>(() => (providerName() ? runAgent(goal) : runPipeline(goal)), (message) => ({ type: 'error', message }));
}
