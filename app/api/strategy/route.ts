// POST { startup } (your startup's URL or name) -> NDJSON stream of steps; the final event carries the strategy brief.
// POST { resume: "<run id>" } resumes a failed run from its checkpoint (completed stages are not re-run).
import { runStrategy } from '@/lib/strategy';
import { ndjson } from '@/lib/stream';

export const runtime = 'nodejs';
export const maxDuration = 300;

export async function POST(req: Request) {
  const { startup, resume } = (await req.json().catch(() => ({}))) as { startup?: string; resume?: string };
  if (typeof resume === 'string' && /^[\w.-]{1,120}$/.test(resume)) {
    return ndjson<any>(() => runStrategy('', { resume }), (message) => ({ type: 'error', message }));
  }
  if (!startup || typeof startup !== 'string' || !startup.trim() || startup.length > 200) {
    return Response.json({ error: 'Body must be {"startup": string} (your URL or company name) or {"resume": run id}' }, { status: 400 });
  }
  return ndjson<any>(() => runStrategy(startup.trim()), (message) => ({ type: 'error', message }));
}
