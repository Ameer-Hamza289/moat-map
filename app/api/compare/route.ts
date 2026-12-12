// POST { a, b } (company names or URLs) -> NDJSON stream; the final event carries the comparison and both reports.
import { compareCompanies } from '@/lib/compare';
import { ndjson } from '@/lib/stream';

export const runtime = 'nodejs';
export const maxDuration = 300;

export async function POST(req: Request) {
  const { a, b } = (await req.json().catch(() => ({}))) as { a?: string; b?: string };
  const ok = (s?: string) => typeof s === 'string' && s.trim() && s.length <= 200;
  if (!ok(a) || !ok(b)) return Response.json({ error: 'Body must be {"a": string, "b": string} (names or URLs)' }, { status: 400 });
  return ndjson<any>(() => compareCompanies(a!.trim(), b!.trim()), (message) => ({ type: 'error', message }));
}
