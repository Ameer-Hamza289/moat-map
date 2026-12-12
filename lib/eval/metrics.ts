// Automated metrics for one strategy run. Pure functions over the run's final event, so they are
// unit-tested and reused by scripts/eval.ts. The LLM judge (judge.ts) adds subjective scores on top.
import type { StrategyFinal } from '../strategy';

export type RunMetrics = {
  /** Share of discovered competitors that are on the curated list. */
  competitorPrecision: number;
  competitorsFound: string[];
  /** Share of proposed gaps/opportunities/ideas that kept at least one valid citation (critic). */
  citedRate: number;
  /** Share of citation ids that pointed at no source (hallucinated references), before the critic. */
  badRefRate: number;
  /** Share of ideas citing at least one source that is not the startup's own site (market evidence). */
  externalEvidenceRate: number;
  /** Share of ideas citing a customer complaint thread. */
  complaintBackedRate: number;
  /** Share of proposed complaints whose verbatim quote was found on the cited page. */
  quoteVerifiedRate: number;
  /** Share of companies (startup + competitors) with at least one verified complaint. */
  complaintCoverage: number;
  /** Share of LLM JSON outputs valid on the first try (rest were repaired or defaulted). */
  schemaValidRate: number;
  /** Share of plans with ≥3 phases, ≥3 bottlenecks that each have a solution, ≥2 metrics and ≥3 first-week tasks. */
  planCompleteness: number;
  ideas: number;
  complaints: number;
  sources: number;
  credits: number;
  usd: number;
  seconds: number;
  llmCalls: number;
  inTokens: number;
  outTokens: number;
  llmRetries: number;
};

/** Registrable domain: "www.app.calendly.com" -> "calendly.com", "shop.example.co.uk" -> "example.co.uk". */
export function baseDomain(url: string): string {
  try {
    const h = new URL(/^https?:\/\//.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, '');
    const parts = h.split('.');
    // Two-part public suffixes like co.uk / com.au keep three labels.
    const keep = parts.length > 2 && /^(co|com|org|net)$/.test(parts.at(-2)!) && parts.at(-1)!.length === 2 ? 3 : 2;
    return parts.slice(-keep).join('.');
  } catch {
    return url;
  }
}

export function competitorPrecision(found: string[], known: string[]): number {
  if (!found.length) return 0;
  const k = new Set(known.map(baseDomain));
  return found.filter((u) => k.has(baseDomain(u))).length / found.length;
}

const VOICE = /(^|\.|\/)(reddit\.com|news\.ycombinator\.com|g2\.com|capterra\.com|trustpilot\.com|producthunt\.com)/;

export function computeMetrics(final: StrategyFinal, known: string[], seconds: number): RunMetrics {
  const s = final.strategy;
  const q = s.quality;
  const sourceUrl = new Map(final.sources.map((u, i) => [i + 1, u]));
  // Source 1 is always the startup's own home page.
  const own = baseDomain(final.sources[0] ?? '');
  // Sources that are customer conversations (forums and review sites).
  const voiceIds = new Set([...sourceUrl].filter(([, u]) => VOICE.test(u)).map(([n]) => n));
  const ideas = s.analysis.ideas;
  const ratio = (a: number, b: number) => (b ? a / b : 0);
  const completePlan = (p: StrategyFinal['strategy']['plans'][number]) =>
    p.phases.length >= 3 && p.bottlenecks.filter((b) => b.solution.trim()).length >= 3 && p.success_metrics.length >= 2 && p.first_week.length >= 3;
  return {
    competitorPrecision: competitorPrecision(s.competitors.map((c) => c.website), known),
    competitorsFound: s.competitors.map((c) => c.name),
    citedRate: ratio(q.kept, q.proposed),
    badRefRate: ratio(q.badRefs, q.refs),
    externalEvidenceRate: ratio(ideas.filter((i) => i.evidence.some((n) => baseDomain(sourceUrl.get(n) ?? '') !== own)).length, ideas.length),
    complaintBackedRate: ratio(ideas.filter((i) => i.evidence.some((n) => voiceIds.has(n))).length, ideas.length),
    quoteVerifiedRate: ratio(q.voice?.verified ?? 0, q.voice?.proposed ?? 0),
    complaintCoverage: ratio(q.voice?.covered ?? 0, q.voice?.companies ?? 0),
    schemaValidRate: ratio(s.cost.schema.valid, s.cost.schema.checked),
    planCompleteness: ratio(s.plans.filter(completePlan).length, s.plans.length),
    ideas: ideas.length,
    complaints: q.complaints,
    sources: q.sources,
    credits: s.cost.credits,
    usd: s.cost.usd.total,
    seconds,
    llmCalls: s.cost.llmCalls,
    inTokens: s.cost.inTokens,
    outTokens: s.cost.outTokens,
    llmRetries: s.cost.llmRetries,
  };
}

export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
