// POST { company, report, sender } -> { subject, body, writer, credits }
import { writeOutreach, type Sender } from '@/lib/outreach';
import { getSession } from '@/lib/auth';
import { admit } from '@/lib/limits';

export const runtime = 'nodejs';
export const maxDuration = 120;

export async function POST(req: Request) {
  // LLM only (no Olostep credits): rate limit and body cap, no daily quota.
  const gate = await admit(req, (await getSession())?.email, { spends: false, maxBytes: 200_000 }); // carries a report
  if (!gate.ok) return gate.response;
  const b = (gate.body ?? {}) as { company?: string; report?: string; sender?: Sender };
  if (typeof b.company !== 'string' || !b.report || typeof b.report !== 'string') {
    return Response.json({ error: 'Body must be {"company": string, "report": string, "sender"?: {...}}' }, { status: 400 });
  }
  const s = b.sender ?? {};
  const sender: Sender = Object.fromEntries(
    (['name', 'company', 'offer', 'goal', 'tone'] as const).map((k) => [k, typeof s[k] === 'string' ? s[k]!.slice(0, 500) : undefined]),
  );
  try {
    return Response.json(await writeOutreach(b.company.slice(0, 200), b.report.slice(0, 20000), sender));
  } catch (e: any) {
    return Response.json({ error: e?.message ?? String(e) }, { status: 502 });
  }
}
