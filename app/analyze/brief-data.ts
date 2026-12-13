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
