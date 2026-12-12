// POST { startup } (your startup's URL or name) -> NDJSON stream of steps; the final event carries the strategy brief.
import { runStrategy } from '@/lib/strategy';
import { ndjson } from '@/lib/stream';

export const runtime = 'nodejs';
export const maxDuration = 300;

export async function POST(req: Request) {
  const { startup } = (await req.json().catch(() => ({}))) as { startup?: string };
  if (!startup || typeof startup !== 'string' || !startup.trim() || startup.length > 200) {
    return Response.json({ error: 'Body must be {"startup": string} (your URL or company name)' }, { status: 400 });
  }
  return ndjson<any>(() => runStrategy(startup.trim()), (message) => ({ type: 'error', message }));
}
