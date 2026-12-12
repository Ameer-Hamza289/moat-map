// POST { company } (name or URL) -> NDJSON stream of AgentEvents; the final event carries the cited report.
import type { AgentEvent } from '@/lib/agent';
import { researchCompany } from '@/lib/company';
import { ndjson } from '@/lib/stream';

export const runtime = 'nodejs';
export const maxDuration = 300;

export async function POST(req: Request) {
  const { company } = (await req.json().catch(() => ({}))) as { company?: string };
  if (!company || typeof company !== 'string' || !company.trim() || company.length > 200) {
    return Response.json({ error: 'Body must be {"company": string} (a name or URL, max 200 chars)' }, { status: 400 });
  }
  return ndjson<AgentEvent>(() => researchCompany(company.trim()), (message) => ({ type: 'error', message }));
}
