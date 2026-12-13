// POST { company } (name or URL) -> NDJSON stream of AgentEvents; the final event carries the cited report.
import type { AgentEvent } from '@/lib/agent';
import { researchCompany } from '@/lib/company';
import { ndjson } from '@/lib/stream';
import { getSession } from '@/lib/auth';
import { admit } from '@/lib/limits';
import { COMPANY_MAX_CREDITS } from '@/lib/config';

export const runtime = 'nodejs';
export const maxDuration = 300;

export async function POST(req: Request) {
  const gate = await admit(req, (await getSession())?.email, { spends: true, minCredits: COMPANY_MAX_CREDITS });
  if (!gate.ok) return gate.response;
  const { company } = (gate.body ?? {}) as { company?: string };
  if (!company || typeof company !== 'string' || !company.trim() || company.length > 200) {
    await gate.release();
    return Response.json({ error: 'Body must be {"company": string} (a name or URL, max 200 chars)' }, { status: 400 });
  }
  const owner = (await getSession())?.email;
  return ndjson<AgentEvent>(() => gate.run(COMPANY_MAX_CREDITS, (credits) => researchCompany(company.trim(), { owner, maxCredits: credits })) as AsyncGenerator<AgentEvent>, (message) => ({ type: 'error', message }));
}
