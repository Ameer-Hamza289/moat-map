// POST { startup } (your startup's URL or name) -> NDJSON stream of steps; the final event carries the strategy brief.
// POST { resume: "<run id>", startup? } resumes a run from its checkpoint (completed stages are not re-run);
// with no checkpoint yet (stopped before its first stage finished) it starts over on `startup`.
import { getSession } from '@/lib/auth';
import { runStrategy } from '@/lib/strategy';
import { ndjson } from '@/lib/stream';

export const runtime = 'nodejs';
export const maxDuration = 300;

export async function POST(req: Request) {
  const owner = (await getSession())?.email; // proxy.ts already requires a session
  const { startup, resume } = (await req.json().catch(() => ({}))) as { startup?: string; resume?: string };
  const name = typeof startup === 'string' && startup.trim() && startup.length <= 200 ? startup.trim() : '';
  if (typeof resume === 'string' && /^[\w.-]{1,120}$/.test(resume)) {
    return ndjson<any>(() => runStrategy(name, { resume, owner }), (message) => ({ type: 'error', message }));
  }
  if (!name) {
    return Response.json({ error: 'Body must be {"startup": string} (your URL or company name) or {"resume": run id}' }, { status: 400 });
  }
  return ndjson<any>(() => runStrategy(name, { owner }), (message) => ({ type: 'error', message }));
}
