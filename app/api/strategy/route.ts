// POST { startup } -> NDJSON stream. The message is routed first (lib/router.ts): a URL, company name or
// description runs the strategy pipeline; small talk gets a zero-credit reply. The first event is
// { type: "route" } with the decision.
// POST { startup, brief, goal? } -> the same, with the brief on screen: follow-ups are answered from it
// (lib/followup.ts) and only escalate to web research when the brief can't answer.
// POST { resume: "<run id>", startup? } resumes a run from its checkpoint (completed stages are not re-run);
// with no checkpoint yet (stopped before its first stage finished) it starts over on `startup`.
// POST { resume, competitors: [{name, website}] } continues a run paused for review with the user's competitor list.
import { getSession } from '@/lib/auth';
import { runStrategy } from '@/lib/strategy';
import { dispatch } from '@/lib/dispatch';
import { ndjson } from '@/lib/stream';
import { admit } from '@/lib/limits';
import { z } from 'zod';

// The user's confirmed list: a few named sites, so a resume can't be turned into a crawl of many.
const Competitors = z.array(z.object({ name: z.string().trim().min(1).max(100), website: z.string().trim().min(3).max(200).regex(/^(https?:\/\/)?[^\s/.]+\.[^\s]+$/i) })).min(1).max(6);

export const runtime = 'nodejs';
export const maxDuration = 300;

export async function POST(req: Request) {
  const owner = (await getSession())?.email; // proxy.ts already requires a session
  // Body cap, rate limit, one run at a time, shared queue, daily credit quota (lib/limits.ts, ADR 0015).
  const gate = await admit(req, owner, { spends: true, maxBytes: 256_000 }); // a follow-up carries the brief
  if (!gate.ok) return gate.response;
  const { startup, resume, brief, goal, competitors } = (gate.body ?? {}) as { startup?: string; resume?: string; brief?: unknown; goal?: string; competitors?: unknown };
  const maxCredits = Math.min(gate.creditsLeft, Number(process.env.STRATEGY_MAX_CREDITS ?? 250));
  // Descriptions and follow-up questions are longer than a URL: allow up to 2000 characters.
  const text = typeof startup === 'string' && startup.trim() && startup.length <= 2000 ? startup.trim() : '';
  if (typeof resume === 'string' && /^[\w.-]{1,120}$/.test(resume)) {
    const list = competitors === undefined ? undefined : Competitors.safeParse(competitors);
    if (list && !list.success) {
      await gate.release();
      return Response.json({ error: 'Each competitor needs a name and a website, at most 6.' }, { status: 400 });
    }
    return ndjson<any>(() => gate.run(maxCredits, (credits) => runStrategy(text, { resume, owner, maxCredits: credits, competitors: list?.data })), (message) => ({ type: 'error', message }));
  }
  if (!text) {
    await gate.release();
    return Response.json({ error: 'Body must be {"startup": string} (a URL, company name, description or follow-up) or {"resume": run id}' }, { status: 400 });
  }
  const g = typeof goal === 'string' && goal.length <= 4000 ? goal : undefined;
  return ndjson<any>(() => gate.track(dispatch(text, { owner, brief, goal: g, maxCredits, waitTurn: gate.waitTurn })), (message) => ({ type: 'error', message }));
}
