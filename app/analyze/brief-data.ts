import type { Idea, Plan, StrategyFinal } from '../../lib/strategy';

export function sourceFor(sources: string[], n: number): { n: number; url: string; host: string } | null {
  if (!Number.isInteger(n) || n < 1 || n > sources.length) return null;
  const url = sources[n - 1];
  try {
    return { n, url, host: new URL(url).hostname.replace(/^www\./, '') };
  } catch {
    return { n, url, host: url };
  }
}

export const rankIdeas = (ideas: Idea[]): Idea[] => [...ideas].sort((a, b) => b.score - a.score);

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

export function planFor(plans: Plan[], idea: Idea): Plan | null {
  const t = norm(idea.title);
  if (!t) return null;
  return plans.find(p => { const i = norm(p.idea); return !!i && (i.includes(t) || t.includes(i)); }) ?? null;
}

export function sectionsFor(s: StrategyFinal['strategy'], sourceCount: number): { id: string; label: string }[] {
  const a = s.analysis;
  return [
    [a.summary, 'summary', 'Summary'],
    [a.ideas.length, 'ideas', 'Ideas'],
    [a.feature_gaps.length + a.switching_opportunities.length + a.pricing_opportunities.length, 'market', 'Market'],
    [s.competitors.length, 'competitors', 'Competitors'],
    [s.timemachine?.histories.some(h => h.pages.length), 'timemachine', 'Time machine'],
    [s.changes.length, 'changes', 'Changes'],
    [sourceCount > 0, 'sources', 'Sources'],
  ].filter(r => r[0]).map(r => ({ id: r[1] as string, label: r[2] as string }));
}

type Ev = { at: string; since?: string; kind: string; what: string; n?: number };

/** A timeline change, split back into parts for display. `what` is the sentence diffPages wrote; anything it can't parse stays as text. */
export type Change =
  | { type: 'headline'; from: string; to: string; n?: number }
  | { type: 'price'; from: string[]; to: string[]; added: string[]; removed: string[]; n?: number }
  | { type: 'plans'; added: string[]; removed: string[]; n?: number }
  | { type: 'terms'; started: string[]; stopped: string[]; n: number[] }
  | { type: 'text'; label: string; text: string; n?: number };

export type Period = { since?: string; at: string; changes: Change[] };

const list = (s?: string) => (s ? s.split(', ').filter(Boolean) : []);
const price = (s: string) => parseFloat(s.replace(/[^\d.]/g, '')) || 0;

/** The lowest and highest price in a list, as written on the page ("$1" … "$58.50"). */
export function priceRange(ps: string[]): string {
  if (!ps.length) return '—';
  const s = [...ps].sort((a, b) => price(a) - price(b));
  return s.length === 1 ? s[0] : `${s[0]}–${s.at(-1)}`;
}

/** Events grouped by the archive window they happened in (newest first), with mentions of terms merged into one row. */
export function timelinePeriods(events: Ev[]): Period[] {
  const groups = new Map<string, Period>();
  for (const e of events) {
    // By month: home and pricing copies archived a few days apart are one window to a reader.
    const key = `${e.since?.slice(0, 7) ?? ''}|${e.at.slice(0, 7)}`;
    const g = groups.get(key) ?? groups.set(key, { since: e.since, at: e.at, changes: [] }).get(key)!;
    let m: RegExpMatchArray | null;
    if (e.kind === 'headline' && (m = e.what.match(/^Homepage headline: "(.*)" → "(.*)"$/))) g.changes.push({ type: 'headline', from: m[1], to: m[2], n: e.n });
    else if (e.kind === 'price' && (m = e.what.match(/^Pricing page prices changed: (.+?) → (.+?)(?: \(new: .+?\))?(?: \(gone: .+?\))?$/))) {
      const from = list(m[1]), to = list(m[2]);
      g.changes.push({ type: 'price', from, to, added: to.filter((x) => !from.includes(x)), removed: from.filter((x) => !to.includes(x)), n: e.n });
    } else if (e.kind === 'plans' && (m = e.what.match(/^Plans (?:added: (.+?))?(?:; )?(?:removed: (.+))?$/))) g.changes.push({ type: 'plans', added: list(m[1]), removed: list(m[2]), n: e.n });
    else if (e.kind === 'term' && (m = e.what.match(/^(Starts|Stops) mentioning (.+) on the (?:home|pricing) page$/))) {
      let t = g.changes.find((c): c is Extract<Change, { type: 'terms' }> => c.type === 'terms');
      if (!t) g.changes.push((t = { type: 'terms', started: [], stopped: [], n: [] }));
      const into = m[1] === 'Starts' ? t.started : t.stopped;
      if (!into.includes(m[2])) into.push(m[2]);
      if (e.n && !t.n.includes(e.n)) t.n.push(e.n);
    } else g.changes.push({ type: 'text', label: e.kind === 'free_tier' ? 'Free plan' : e.kind === 'paths' ? 'Site' : e.kind === 'plans' ? 'Plans' : 'Change', text: e.what, n: e.n });
  }
  // Order inside a period: what a reader looks for first.
  const order = ['price', 'headline', 'plans', 'text', 'terms'];
  return [...groups.values()]
    .map((g) => ({ ...g, changes: g.changes.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type)) }))
    .sort((a, b) => b.at.localeCompare(a.at));
}

export type Quadrant = 'quick' | 'bet' | 'extra' | 'skip';
/** Where an idea sits on impact (1-5) vs effort (1-5, 5 = hardest): 3+ impact is high, 1-2 effort is low. */
export const quadrantOf = (i: Pick<Idea, 'impact' | 'effort'>): Quadrant =>
  i.impact >= 3 ? (i.effort <= 2 ? 'quick' : 'bet') : (i.effort <= 2 ? 'extra' : 'skip');
