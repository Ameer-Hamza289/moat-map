// POST { a, b } (company names or URLs) -> NDJSON stream; the final event carries the comparison and both reports.
import { compareCompanies } from '@/lib/compare';
import { ndjson } from '@/lib/stream';
import { getSession } from '@/lib/auth';
import { admit } from '@/lib/limits';
import { COMPANY_MAX_CREDITS } from '@/lib/config';

export const runtime = 'nodejs';
export const maxDuration = 300;

export async function POST(req: Request) {
  const gate = await admit(req, (await getSession())?.email, { spends: true, minCredits: 2 * COMPANY_MAX_CREDITS });
  if (!gate.ok) return gate.response;
  const { a, b } = (gate.body ?? {}) as { a?: string; b?: string };
  const ok = (s?: string) => typeof s === 'string' && s.trim() && s.length <= 200;
  if (!ok(a) || !ok(b)) {
    await gate.release();
    return Response.json({ error: 'Body must be {"a": string, "b": string} (names or URLs)' }, { status: 400 });
  }
  // Each company gets at most half of what the user has left today.
  const maxCredits = Math.min(COMPANY_MAX_CREDITS, Math.floor(gate.creditsLeft / 2));
  const owner = (await getSession())?.email;
  return ndjson<any>(() => gate.track(compareCompanies(a!.trim(), b!.trim(), { owner, maxCredits })), (message) => ({ type: 'error', message }));
}
