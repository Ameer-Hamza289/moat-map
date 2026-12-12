// POST { goal } -> newline-delimited JSON stream of AgentEvents.
import { runAgent, type AgentEvent } from '@/lib/agent';
import { runPipeline } from '@/lib/pipeline';
import { agentMode } from '@/lib/config';

export const runtime = 'nodejs';
export const maxDuration = 300; // seconds (Vercel: needs a plan that allows it; Hobby caps lower)

export async function POST(req: Request) {
  const { goal } = (await req.json().catch(() => ({}))) as { goal?: string };
  if (!goal || typeof goal !== 'string' || goal.length > 4000) {
    return Response.json({ error: 'Body must be {"goal": string} (max 4000 chars)' }, { status: 400 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (e: AgentEvent) => controller.enqueue(encoder.encode(JSON.stringify(e) + '\n'));
      try {
        const run = agentMode() === 'claude' ? runAgent(goal) : runPipeline(goal);
        for await (const event of run) send(event);
      } catch (e: any) {
        send({ type: 'error', message: e?.message ?? String(e) });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache, no-transform' },
  });
}
