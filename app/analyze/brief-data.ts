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

/**
 * The price a pricing page starts at: the lowest amount in its main currency.
 * ponytail: heuristic, skips sub-1 amounts (card fees like $0.30) and K/M amounts (revenue tiers); a plan-aware parse would be exact.
 */
export function startingPrice(prices: string[]): { value: number; currency: string } | null {
  const currency = ['$', '€', '£'].find((c) => prices.some((p) => p.startsWith(c)));
  if (!currency) return null;
  const values = prices
    .filter((p) => p.startsWith(currency) && !/[KM]$/i.test(p))
    .map((p) => parseFloat(p.slice(1).replace(/,/g, '')))
    .filter((v) => v >= 1);
  return values.length ? { value: Math.min(...values), currency } : null;
}

export type PricePoint = { at: string; value: number; free?: boolean; n?: number };
export type PriceSeries = { competitor: string; currency: string; points: PricePoint[] };

/** One series per competitor: its lowest paid price (free plans are flagged, not plotted as $0) on each archived pricing page, oldest first. */
export function priceSeries(histories: { competitor: string; pages: { kind: string; at: string; prices: string[]; free?: boolean; n?: number }[] }[]): PriceSeries[] {
  return histories.flatMap((h) => {
    const pts = h.pages
      .filter((p) => p.kind === 'pricing')
      .map((p) => ({ at: p.at, n: p.n, free: p.free, s: startingPrice(p.prices) }))
      .filter((p) => p.s)
      .sort((a, b) => a.at.localeCompare(b.at));
    if (!pts.length) return [];
    const currency = pts.at(-1)!.s!.currency;
    // One currency per line: a page archived in another currency is left out rather than mixed in.
    const points = pts.filter((p) => p.s!.currency === currency).map((p) => ({ at: p.at, value: p.s!.value, n: p.n, ...(p.free ? { free: true } : {}) }));
    return [{ competitor: h.competitor, currency, points }];
  });
}
