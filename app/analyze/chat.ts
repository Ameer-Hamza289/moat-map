import type { Step } from './run-view';
import { rankIdeas } from './brief-data';

export type Competitor = { name: string; website: string; why?: string };
export type TurnKind = 'strategy' | 'one' | 'compare' | 'followup';
export type Turn = {
  id: string; kind: TurnKind; text: string; b?: string; // b: second company for compare
  steps: Step[]; final: any | null; error: string | null;
  credits: number; startedAt: number; elapsedMs: number; running: boolean; collapsed: boolean;
  stopped?: boolean; // the user pressed Stop
  resume?: string; // strategy run id to resume from on Try again (finished stages are reused, not re-paid)
  review?: Competitor[]; // the run paused for the user to confirm these competitors (resumes from `resume`)
};

/** "continue" / "retry" typed instead of pressing Try again (the server would otherwise read it as a company name). */
export const wantsRetry = (text: string) => /^(continue|cont|retry|try again|again|resume|go on|carry on|keep going|proceed|redo|re-?run|restart|start again)[\s!.?]*$/i.test(text.trim());

/** What the chat is about: the business name the agent found, else the first message (cut short when it's a description). */
export function subjectOf(turns: Turn[]): string {
  const t = turns[0];
  if (!t) return '';
  const profiled = t.steps.find((s) => s.kind === 'tool' && s.id === 'profile' && s.ok);
  const name = t.final?.strategy?.profile?.name || (profiled?.kind === 'tool' ? profiled.summary?.split(':')[0] : '');
  if (name?.trim()) return name.trim();
  if (t.kind === 'compare') return `${t.text} vs ${t.b}`;
  return t.text.length > 48 ? `${t.text.slice(0, 47).trimEnd()}…` : t.text;
}

const HEAD = '\n\nContext from this conversation (research the live web to answer; cite sources):\n';

export function buildFollowUpGoal(turns: Turn[], question: string, max = 4000): string {
  const first = turns[0];
  const st = first?.final?.strategy;
  const fixed: string[] = []; // company, competitors, ideas (kept longest)
  let summary = '';
  if (st) {
    const name = st.profile?.name ?? first.text;
    fixed.push(`Company: ${name} (${first.text})`);
    fixed.push(`The user runs ${name} (${first.text}); "we"/"our" means ${name}. Answer the question about it.`);
    summary = st.analysis?.summary ?? '';
    fixed.push(`Competitors: ${(st.competitors ?? []).map((c: any) => `${c.name} (${c.pricing ?? 'pricing unknown'})`).join('; ')}`);
    fixed.push(`Top ideas: ${rankIdeas(st.analysis?.ideas ?? []).slice(0, 3).map((i, n) => `${n + 1}. ${i.title}`).join('; ')}`);
  } else if (first) { // no final (failed or stopped): still say who the question is about
    summary = String(first.final?.text ?? '').trim();
    const subj = first.kind === 'compare' ? `${first.text} vs ${first.b}` : first.text;
    fixed.push(`Company: ${subj}`);
    fixed.push(first.kind === 'strategy'
      ? `The user runs ${subj}; "we"/"our" means ${subj}. Answer the question about it.`
      : `The user was researching ${subj} earlier; answer the question about it.`);
  }
  const earlier = turns.slice(1).filter(t => t.kind === 'followup' && t.final?.text).slice(-2)
    .map(t => String(t.final.text).trim());

  const build = (earlierCap: number, summaryCap: number) => [
    fixed[0],
    fixed[1],
    summary && `Summary: ${summary.slice(0, summaryCap)}`,
    ...fixed.slice(2),
    ...earlier.map(e => e && earlierCap > 0 ? `Earlier answer: ${e.slice(0, earlierCap)}` : '').filter(Boolean),
  ].filter(Boolean).join('\n');

  const budget = max - question.length - HEAD.length;
  if (budget <= 0 || !fixed.length) return question.slice(0, max);
  // trim order: earlier answers, then summary, then the rest
  let ctx = build(800, summary.length);
  for (const cap of [400, 150, 0]) if (ctx.length > budget) ctx = build(cap, summary.length);
  for (const cap of [300, 100, 0]) if (ctx.length > budget) ctx = build(0, cap);
  return question + HEAD + ctx.slice(0, budget);
}

/** The brief a strategy follow-up is answered from (the server routes it; lib/router.ts). Bulky parts stay behind. */
export function briefOf(turns: Turn[]): { profile: any; competitors: any[]; analysis: any; plans: any[] } | null {
  const st = turns.find((t) => t.kind === 'strategy' && t.final?.strategy)?.final?.strategy;
  return st ? { profile: st.profile, competitors: st.competitors ?? [], analysis: st.analysis, plans: st.plans ?? [] } : null;
}

/** A calm message for a rejected request; the raw status and body stay off screen. */
export function httpError(status: number, kind: TurnKind): string {
  if (status === 400) return kind === 'followup' ? 'Please shorten your question.' : 'Please enter a website or company name.';
  if (status === 401 || status === 403) return 'Your session expired. Sign in again.';
  if (status === 429) return 'Too many requests. Wait a moment and try again.';
  return 'Something went wrong on our side. Try again.';
}

/** The newest strategy turn that finished, the one the Report tab shows. */
export const latestReport = (turns: Turn[]): Turn | undefined =>
  [...turns].reverse().find((t) => t.kind === 'strategy' && t.final?.strategy);

export type SinceVisit = { at: number; turns: number; changes: string[]; events: { competitor: string; at: string; what: string }[] };

/** What happened in this chat since `lastSeen` (ms): new turns, the newest report's "since last run" changes if it ran after,
 *  and competitor changes archived after that time. Null on a first visit, so the tab doesn't claim everything is new. */
export function sinceLastVisit(turns: Turn[], lastSeen: number | null): SinceVisit | null {
  if (lastSeen == null) return null;
  const r = latestReport(turns);
  const st = r?.final?.strategy;
  const iso = new Date(lastSeen).toISOString();
  return {
    at: lastSeen,
    turns: turns.filter((t) => t.startedAt > lastSeen).length,
    changes: r && r.startedAt > lastSeen ? (st.changes ?? []) : [],
    events: (st?.timemachine?.histories ?? []).flatMap((h: any) => h.events.filter((e: any) => e.at > iso).map((e: any) => ({ competitor: h.competitor, at: e.at, what: e.what }))),
  };
}
