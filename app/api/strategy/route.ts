// POST { startup } -> NDJSON stream. The message is routed first (lib/router.ts): a URL, company name or
// description runs the strategy pipeline; small talk gets a zero-credit reply. The first event is
// { type: "route" } with the decision.
// POST { startup, brief, goal? } -> the same, with the brief on screen: follow-ups are answered from it
// (lib/followup.ts) and only escalate to web research when the brief can't answer.
// POST { resume: "<run id>", startup? } resumes a run from its checkpoint (completed stages are not re-run);
// with no checkpoint yet (stopped before its first stage finished) it starts over on `startup`.
import { getSession } from '@/lib/auth';
import { runStrategy } from '@/lib/strategy';
import { dispatch } from '@/lib/dispatch';
import { ndjson } from '@/lib/stream';

export const runtime = 'nodejs';
export const maxDuration = 300;

export async function POST(req: Request) {
  const owner = (await getSession())?.email; // proxy.ts already requires a session
  const { startup, resume, brief, goal } = (await req.json().catch(() => ({}))) as { startup?: string; resume?: string; brief?: unknown; goal?: string };
  // Descriptions and follow-up questions are longer than a URL: allow up to 2000 characters.
  const text = typeof startup === 'string' && startup.trim() && startup.length <= 2000 ? startup.trim() : '';
  if (typeof resume === 'string' && /^[\w.-]{1,120}$/.test(resume)) {
    return ndjson<any>(() => runStrategy(text, { resume, owner }), (message) => ({ type: 'error', message }));
  }
  if (!text) {
    return Response.json({ error: 'Body must be {"startup": string} (a URL, company name, description or follow-up) or {"resume": run id}' }, { status: 400 });
  }
  const g = typeof goal === 'string' && goal.length <= 4000 ? goal : undefined;
  return ndjson<any>(() => dispatch(text, { owner, brief, goal: g }), (message) => ({ type: 'error', message }));
}
