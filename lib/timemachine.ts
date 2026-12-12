// Competitor time machine: what each competitor's site looked like over the last years, what they will
// likely do next, and how good those calls are.
//   1. History    Wayback Machine snapshot index (CDX) -> pick distinct versions of the home and pricing pages
//                 -> read each archived version through Olostep (`/v1/scrapes` on web.archive.org, 1 credit each).
//                 Price points, headline, plan names, free tier and watched terms are read in code, not by an LLM,
//                 so the timeline is reproducible. Archived sitemaps give the URL paths a competitor added.
//   2. Forecast   one main-model call predicts each competitor's next public moves from that timeline.
//                 Every prediction must cite an archived page; the rest are dropped (same rule as the critic).
//   3. Backtest   the same forecaster, given only data up to a cutoff 12 months ago (point in time: pages after the
//                 cutoff are removed in code), and a judge model scores each call against what happened after it.
//                 The cutoff is after the models' training data, so a hit is not a memory.
//   4. Ledger     live predictions are kept in .data/predictions/<host>.json in a hash chain with their timestamps;
//                 each run resolves the ones that came due, so the agent's accuracy is tracked over time.
import { createHash } from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';
import { z } from 'zod';
import { olo, MOCK } from './olostep';
import { parseJsonObject, type LLM } from './llm';
import { fence, UNTRUSTED_POLICY } from './guard';
import { validate } from './schemas';

const SNAPS_PER_PAGE = Number(process.env.TIMEMACHINE_SNAPSHOTS ?? 6);
const YEARS_BACK = Number(process.env.TIMEMACHINE_YEARS ?? 3);
// The backtest forecasts from 18 months ago with a 12-month horizon, so every deadline is at least 6 months
// in the past and can be settled from versions archived since.
const BACKTEST_MONTHS = Number(process.env.TIMEMACHINE_BACKTEST_MONTHS ?? 18);
const BACKTEST_HORIZON = Number(process.env.TIMEMACHINE_BACKTEST_HORIZON ?? 12);
const LEDGER_DIR = () => process.env.PREDICTIONS_DIR ?? path.join(process.cwd(), '.data', 'predictions');
const CDX = 'https://web.archive.org/cdx/search/cdx';

export type PageKind = 'home' | 'pricing';
/** One archived version of a page, read in code. `at` is YYYY-MM-DD. */
export type ArchivedPage = {
  competitor: string; kind: PageKind; url: string; at: string; archiveUrl: string;
  headline: string; prices: string[]; plans: string[]; free: boolean; terms: string[]; n?: number;
};
/** `since` is the date of the previous version: the change happened somewhere between `since` and `at`. */
export type TimelineEvent = { competitor: string; at: string; since?: string; kind: 'price' | 'free_tier' | 'headline' | 'plans' | 'term' | 'paths'; what: string; archiveUrl: string; n?: number };
export type CompetitorHistory = { competitor: string; website: string; pages: ArchivedPage[]; events: TimelineEvent[]; newPaths: { from: string; to: string; paths: string[]; archiveUrl: string; n?: number } | null; note?: string };
export type Prediction = {
  id: string; competitor: string; claim: string; by: string; probability: number; signals: string[]; evidence: number[];
  made_at: string; data_cutoff: string; status: 'open' | 'hit' | 'miss'; model?: string; resolved_at?: string; resolution?: string; prev_hash?: string; hash?: string;
};
export type Backtest = { cutoff: string; horizon: string; predictions: Prediction[]; skipped?: string[]; scored?: number; hits: number; misses: number; unresolved: number; brier: number | null; baselineBrier: 0.25 };
export type LedgerStats = { total: number; open: number; hits: number; misses: number; brier: number | null; resolvedNow: number };
export type TimeMachine = { histories: CompetitorHistory[]; forecast: Prediction[]; backtest: Backtest | null; ledger: LedgerStats; note?: string };

// ---------- 1. History ----------

type Row = { ts: string; original: string };

/** Distinct versions of a URL in the Wayback Machine (collapse=digest drops identical captures). */
export async function listSnapshots(url: string, fromYear: number): Promise<Row[]> {
  const u = url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  if (MOCK) return mockRows(url, fromYear);
  const q = `${CDX}?url=${encodeURIComponent(u)}&output=json&fl=timestamp,original&filter=statuscode:200&collapse=digest&from=${fromYear}`;
  let rows: string[][] = [];
  try {
    // The index is a free public JSON API; read it directly. If that is blocked, read it through Olostep.
    const r = await fetch(q, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`CDX ${r.status}`);
    rows = await r.json();
  } catch {
    try {
      const r = await olo<any>('/scrapes', { url_to_scrape: q, formats: ['text'] });
      const t = r?.result?.text_content ?? r?.result?.markdown_content ?? '';
      rows = JSON.parse(String(t).slice(String(t).indexOf('['), String(t).lastIndexOf(']') + 1));
    } catch { rows = []; }
  }
  return (Array.isArray(rows) ? rows : []).slice(1).filter((r) => Array.isArray(r) && /^\d{14}$/.test(r[0])).map((r) => ({ ts: r[0], original: r[1] }));
}

/**
 * Pick up to n versions spread over time, always keeping the newest one at or before `cutoff` and the newest
 * overall, so a backtest has data on both sides of its cutoff.
 */
export function pickSnapshots(rows: Row[], n: number, cutoff?: string): Row[] {
  const sorted = [...rows].sort((a, b) => a.ts.localeCompare(b.ts));
  if (sorted.length <= n) return sorted;
  const spread = (list: Row[], k: number) => (k <= 0 ? [] : list.length <= k ? list : k === 1 ? [list[list.length - 1]]
    : [...new Set(Array.from({ length: k }, (_, i) => Math.round((i * (list.length - 1)) / (k - 1))))].map((i) => list[i]));
  if (!cutoff) return spread(sorted, n);
  // Backtest coverage: two versions before the cutoff (the oldest and the newest, so the forecaster sees a trend
  // and the state at the cutoff), the rest spread over the period after it, so the judge has versions to check.
  const c = cutoff.replace(/-/g, '').padEnd(14, '0');
  const before = sorted.filter((r) => r.ts <= c), after = sorted.filter((r) => r.ts > c);
  const nBefore = Math.min(before.length, after.length ? 2 : n);
  const pick = [...(nBefore >= 2 ? [before[0], before[before.length - 1]] : before.slice(-nBefore)), ...spread(after, n - nBefore)];
  return [...new Map(pick.map((r) => [r.ts, r])).values()].sort((a, b) => a.ts.localeCompare(b.ts));
}

/** `id_` asks the Wayback Machine for the page as captured, without its toolbar or rewritten links. */
export const archiveUrl = (ts: string, original: string) => `https://web.archive.org/web/${ts}id_/${original}`;
export const tsDate = (ts: string) => `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}`;

const WATCHED: [string, RegExp][] = [
  ['AI', /\bAI\b|artificial intelligence/], ['agents', /\bagents?\b/i], ['copilot', /\bco-?pilot\b/i],
  ['enterprise', /\benterprise\b/i], ['SSO', /\bSSO\b|\bSAML\b/], ['SOC 2', /SOC ?2/i], ['HIPAA', /\bHIPAA\b/],
  ['API', /\bAPI\b/], ['self-hosting', /self-?host/i], ['open source', /open[- ]source/i],
  ['usage-based pricing', /usage[- ]based|pay as you go|per (?:call|request|event)\b/i], ['credits', /\bcredits?\b/i],
  ['per seat', /per (?:seat|user)\b/i], ['integrations', /\bintegrations?\b/i], ['workflows', /\bworkflows?\b/i],
  ['analytics', /\banalytics\b/i], ['white label', /white[- ]label/i], ['marketplace', /\bmarketplace\b/i],
];

/** Read the facts we track from a page's markdown, in code. */
export function readPage(md: string, html = ''): Pick<ArchivedPage, 'headline' | 'prices' | 'plans' | 'free' | 'terms'> {
  const text = decode(md.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1'));
  const headline = pickHeadline(text, html);
  const prices = [...new Set((text.match(/[$€£]\s?\d+(?:,\d{3})*(?:\.\d+)?(?:\s?[kKmM]\b)?/g) ?? []).map((x) => x.replace(/\s/g, '').replace(/[km]$/, (c) => c.toUpperCase())))]
    .filter((x, i, all) => all.findIndex((y) => amount(y) === amount(x) && y[0] === x[0]) === i) // $15K and $15,000 are one price
    .sort((a, b) => amount(a) - amount(b)).slice(0, 12);
  const plans = planNames(text);
  // A free plan, not a free trial ("7-day free trial" does not count).
  const free = /\bfree (?:plan|tier|forever)\b|^#{1,4}\s*(?:always )?free\s*$|^\*\*(?:always )?free\*\*\s*$|[$€£]0(?![.,]?\d)(?!\s*(?:for|during) (?:the )?(?:first|trial))/im.test(text);
  const terms = WATCHED.filter(([, re]) => re.test(text)).map(([t]) => t);
  return { headline, prices, plans, free, terms };
}

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&#39;|&rsquo;|&apos;/g, "'").replace(/&quot;|&ldquo;|&rdquo;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const strip = (s: string) => decode(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** "$5K" -> 5000, "$15,000" -> 15000, "$12.50" -> 12.5. */
export function amount(p: string): number {
  const m = p.match(/(\d+(?:,\d{3})*(?:\.\d+)?)([KM])?/i);
  if (!m) return 0;
  return parseFloat(m[1].replace(/,/g, '')) * (m[2]?.toUpperCase() === 'K' ? 1e3 : m[2]?.toUpperCase() === 'M' ? 1e6 : 1);
}

/**
 * The page's headline: the HTML <h1> when there is one, else the markdown H1, else the first H2 of at least
 * 3 words, else the <title>. Long body-like lines (over 16 words) never count.
 */
export function pickHeadline(text: string, html = ''): string {
  const ok = (h: string) => !!h && words(h) >= 2 && words(h) <= 16 && h.length <= 140;
  const h1s = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => strip(m[1]));
  const md1 = [...text.matchAll(/^#\s+(.+?)\s*#*$/gm)].map((m) => m[1].replace(/[*_`]/g, '').trim());
  const md2 = [...text.matchAll(/^##\s+(.+?)\s*#*$/gm)].map((m) => m[1].replace(/[*_`]/g, '').trim()).filter((h) => words(h) >= 3);
  const title = strip(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').split(/\s[|\u2013\u2014-]\s/)[0];
  return decode([...h1s, ...md1, ...md2, title].find(ok) ?? '');
}

const NOT_PLAN = /^(pricing|plans?|features?|faqs?|compare|contact( us| sales)?|questions|frequently asked|get started|sign ?up|log ?in|monthly|yearly|annually|most popular|popular|recommended|easy|everything in)/i;

/** Plan names: short headings (or bold lines) followed by a price or "free" before the next heading. */
export function planNames(text: string): string[] {
  const lines = text.split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(?:#{1,4}\s+(.+?)\s*#*|\*\*([^*]{2,30})\*\*)\s*$/);
    const name = (m?.[1] ?? m?.[2] ?? '').replace(/[*_`]/g, '').trim();
    if (!name || name.length > 24 || name.split(/\s+/).length > 3 || /[\d$€£%]|[.?!:]$/.test(name) || NOT_PLAN.test(name)) continue;
    const after: string[] = [];
    for (let j = i + 1; j < lines.length && j <= i + 8 && !/^#{1,4}\s/.test(lines[j]); j++) after.push(lines[j]);
    if (/[$€£]\s?\d|\bfree\b|contact (?:us|sales)|custom pricing/i.test(after.join(' '))) out.push(name);
  }
  return [...new Set(out)].slice(0, 8);
}

/** A version we can compare: an archived pricing page with no prices and no free plan was not read properly. */
export const readable = (p: ArchivedPage) => (p.kind === 'pricing' ? p.prices.length > 0 || p.free : !!p.headline);

/** What changed between consecutive versions of the same page, oldest first. */
export function diffPages(pages: ArchivedPage[]): TimelineEvent[] {
  const out: TimelineEvent[] = [];
  const kinds: PageKind[] = ['home', 'pricing'];
  for (const kind of kinds) {
    const list = pages.filter((p) => p.kind === kind && readable(p)).sort((a, b) => a.at.localeCompare(b.at));
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i];
      const ev = (k: TimelineEvent['kind'], what: string) => out.push({ competitor: b.competitor, at: b.at, since: a.at, kind: k, what, archiveUrl: b.archiveUrl, n: b.n });
      if (kind === 'pricing' && a.prices.length && b.prices.length && a.prices.join() !== b.prices.join()) {
        const added = b.prices.filter((x) => !a.prices.includes(x)), removed = a.prices.filter((x) => !b.prices.includes(x));
        ev('price', `Pricing page prices changed: ${a.prices.join(', ')} → ${b.prices.join(', ')}${added.length ? ` (new: ${added.join(', ')})` : ''}${removed.length ? ` (gone: ${removed.join(', ')})` : ''}`);
      }
      if (kind === 'pricing' && a.free !== b.free) ev('free_tier', b.free ? 'Free plan appears on the pricing page' : 'Free plan no longer on the pricing page');
      if (kind === 'pricing') {
        const newPlans = b.plans.filter((x) => !a.plans.includes(x)), gone = a.plans.filter((x) => !b.plans.includes(x));
        if (a.plans.length && (newPlans.length || gone.length)) ev('plans', `Plans ${[newPlans.length && `added: ${newPlans.join(', ')}`, gone.length && `removed: ${gone.join(', ')}`].filter(Boolean).join('; ')}`);
      }
      if (kind === 'home' && a.headline && b.headline && norm(a.headline) !== norm(b.headline)) ev('headline', `Homepage headline: "${a.headline}" → "${b.headline}"`);
      for (const t of b.terms.filter((x) => !a.terms.includes(x))) ev('term', `Starts mentioning ${t} on the ${kind} page`);
      for (const t of a.terms.filter((x) => !b.terms.includes(x))) ev('term', `Stops mentioning ${t} on the ${kind} page`);
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** "2025-05-30", or "between 2023-01-07 and 2025-05-30" when the versions around a change are over 90 days apart. */
export function when(e: Pick<TimelineEvent, 'at' | 'since'>): string {
  if (!e.since) return e.at;
  const days = (Date.parse(e.at) - Date.parse(e.since)) / 86400000;
  return days > 90 ? `between ${e.since} and ${e.at}` : e.at;
}

/** URL path sections (first two segments) present in `cur` but not in `old`: what the competitor built in between. */
export function newSections(oldUrls: string[], curUrls: string[], max = 15): string[] {
  const sec = (u: string) => {
    try {
      const segs = new URL(u).pathname.split('/').filter(Boolean);
      if (segs.length && LOCALE.test(segs[0])) segs.shift(); // /de/ai/agents counts as /ai/agents
      return segs.length ? `/${segs.slice(0, 2).join('/')}` : '';
    } catch { return ''; }
  };
  const before = new Set(oldUrls.map(sec));
  const count = new Map<string, number>();
  for (const s of curUrls.map(sec)) if (s && !before.has(s) && !before.has(s.split('/').slice(0, 2).join('/') + '/*')) count.set(s, (count.get(s) ?? 0) + 1);
  const ignore = /^\/(blog|news|posts?|changelog|press|tag|tags|category|author|page|events|webinars?|podcast|stories|customers?|case-studies)\//i;
  return [...count.entries()].filter(([s]) => !ignore.test(`${s}/`) || s.split('/').length <= 2).sort((a, b) => b[1] - a[1]).map(([s]) => s).slice(0, max);
}

const LOCALE = /^(en|de|fr|es|it|pt|nl|ja|ko|zh|ru|pl|sv|da|fi|nb|no|tr|cs|he|ar|uk|hi)([-_][a-z]{2,4})?$/i;

const locs = (xml: string) => [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, '&'));

/** Read an archived sitemap (and up to 3 child sitemaps of an index) through Olostep. */
async function readSitemap(row: Row): Promise<string[]> {
  if (MOCK) return mockSitemap(row.ts);
  const get = async (u: string) => {
    const r = await olo<any>('/scrapes', { url_to_scrape: u, formats: ['html'] });
    return String(r?.result?.html_content ?? r?.result?.markdown_content ?? '');
  };
  const top = await get(archiveUrl(row.ts, row.original));
  const urls = locs(top);
  if (!/<sitemapindex/i.test(top)) return urls;
  const kids = urls.filter((u) => !/blog|post|news|image|video/i.test(u)).slice(0, 3);
  const nested = await Promise.all(kids.map(async (k) => {
    const kr = (await listSnapshots(k, Number(row.ts.slice(0, 4)) - 1).catch(() => [])).filter((r) => r.ts <= row.ts).at(-1);
    return kr ? locs(await get(archiveUrl(kr.ts, kr.original)).catch(() => '')) : [];
  }));
  return nested.flat();
}

/**
 * The history of one competitor: distinct versions of its home and pricing pages over YEARS_BACK years,
 * read through Olostep, plus the URL sections its sitemap gained over the last year before `asOf`.
 */
export async function competitorHistory(
  c: { name: string; website: string; pricingUrl?: string },
  opts: { now?: Date; cutoff?: string; canSpend?: (n: number) => boolean; read?: (url: string) => Promise<string | { markdown: string; html: string }> } = {},
): Promise<CompetitorHistory> {
  const now = opts.now ?? new Date();
  const fromYear = now.getUTCFullYear() - YEARS_BACK;
  const read = opts.read ?? (async (u: string) => {
    if (MOCK) return mockPage(u);
    // One scrape, two formats (still 1 credit): markdown for prices and plans, HTML for the real <h1>.
    const r = await olo<any>('/scrapes', { url_to_scrape: u, formats: ['markdown', 'html'], wait_before_scraping: 0 });
    return { markdown: String(r?.result?.markdown_content ?? ''), html: String(r?.result?.html_content ?? '') };
  });
  const home = c.website.replace(/\/$/, '');
  const pricing = c.pricingUrl ?? `${home}/pricing`;
  const targets: { kind: PageKind; url: string }[] = [{ kind: 'home', url: home }, { kind: 'pricing', url: pricing }];

  // Versions are picked around the backtest cutoff so both sides of it have data.
  const pickCutoff = opts.cutoff ?? addMonths(now.toISOString().slice(0, 10), -BACKTEST_MONTHS);
  const picked = await Promise.all(targets.map(async (t) => ({ ...t, rows: pickSnapshots(await listSnapshots(t.url, fromYear).catch(() => []), SNAPS_PER_PAGE, pickCutoff) })));
  const jobs = picked.flatMap((t) => t.rows.map((r) => ({ kind: t.kind, url: t.url, r })));
  const pages: ArchivedPage[] = [];
  await Promise.all(jobs.map(async (j) => {
    if (opts.canSpend && !opts.canSpend(1)) return;
    const au = archiveUrl(j.r.ts, j.r.original);
    const got = await read(au).catch(() => '');
    const md = typeof got === 'string' ? got : got.markdown, html = typeof got === 'string' ? '' : got.html;
    if (!md || md.length < 200 || /Wayback Machine has not archived|This URL has been excluded/i.test(md)) return;
    pages.push({ competitor: c.name, kind: j.kind, url: j.url, at: tsDate(j.r.ts), archiveUrl: au, ...readPage(md, html) });
  }));
  pages.sort((a, b) => a.at.localeCompare(b.at) || a.kind.localeCompare(b.kind));

  // Sitemap: the version nearest the as-of date vs one about a year earlier.
  let newPaths: CompetitorHistory['newPaths'] = null;
  try {
    const asOf = (opts.cutoff ?? now.toISOString().slice(0, 10)).replace(/-/g, '').padEnd(14, '9');
    const yearAgo = String(Number(asOf.slice(0, 4)) - 1) + asOf.slice(4);
    const rows = (await listSnapshots(`${home}/sitemap.xml`, fromYear)).sort((a, b) => a.ts.localeCompare(b.ts));
    const cur = rows.filter((r) => r.ts <= asOf).at(-1), old = rows.filter((r) => r.ts <= yearAgo).at(-1);
    if (cur && old && cur.ts !== old.ts && (!opts.canSpend || opts.canSpend(2))) {
      const [a, b] = await Promise.all([readSitemap(old), readSitemap(cur)]);
      const paths = a.length && b.length ? newSections(a, b) : [];
      if (paths.length) newPaths = { from: tsDate(old.ts), to: tsDate(cur.ts), paths, archiveUrl: archiveUrl(cur.ts, cur.original) };
    }
  } catch {}

  const events = diffPages(pages);
  if (newPaths) events.push({ competitor: c.name, at: newPaths.to, kind: 'paths', what: `Sitemap gained ${newPaths.paths.length} sections since ${newPaths.from}: ${newPaths.paths.slice(0, 8).join(', ')}`, archiveUrl: newPaths.archiveUrl });
  const note = !jobs.length ? 'No archived copies of this site yet' : !pages.length ? 'Archived pages could not be read' : undefined;
  return { competitor: c.name, website: c.website, pages, events: events.sort((a, b) => a.at.localeCompare(b.at)), newPaths, note };
}

/** Point-in-time view: only what was visible on or before `cutoff`. Used by the backtest, so it cannot see the future. */
export function asOf(h: CompetitorHistory, cutoff: string): CompetitorHistory {
  const pages = h.pages.filter((p) => p.at <= cutoff);
  const events = h.events.filter((e) => e.at <= cutoff);
  return { ...h, pages, events, newPaths: h.newPaths && h.newPaths.to <= cutoff ? h.newPaths : null };
}

// ---------- 2. Forecast ----------

const PredictionsSchema = z.object({
  predictions: z.array(z.object({
    competitor: z.string().min(1),
    claim: z.string().min(8),
    by: z.string().regex(/^\d{4}-\d{2}/),
    probability: z.preprocess((v) => Number(v), z.number().min(0).max(1)),
    signals: z.array(z.string()).max(4).default([]),
    evidence: z.array(z.preprocess((v) => (typeof v === 'number' ? v : Number(String(v ?? '').match(/\d+/)?.[0])), z.number().int().positive())).default([]),
  })).max(12).default([]),
});

function historyBlock(h: CompetitorHistory, budget: number): string {
  const latest = (k: PageKind) => h.pages.filter((p) => p.kind === k).at(-1);
  const lp = latest('pricing'), lh = latest('home');
  const lines = [
    `Competitor: ${h.competitor} (${h.website})`,
    lh && `Latest homepage (${lh.at}) [${lh.n}]: "${lh.headline}". Mentions: ${lh.terms.join(', ') || 'none of the watched terms'}`,
    lp && `Latest pricing page (${lp.at}) [${lp.n}]: prices ${lp.prices.join(', ') || 'none shown'}; plans ${lp.plans.join(', ') || '?'}; free plan: ${lp.free ? 'yes' : 'no'}`,
    `Changes over time, oldest first:`,
    ...h.events.map((e) => `- ${when(e)} [${e.n ?? '?'}] ${e.what}`),
  ].filter(Boolean).join('\n');
  return lines.slice(0, budget);
}

/**
 * Predict each competitor's next public moves from its history. Claims must be checkable on the competitor's
 * own site later (pricing page, homepage, a new section), with a month and a probability.
 */
type ForecastOpts = {
  asOf: string; horizonMonths: number; validIds: Set<number>; perCompetitor?: number;
  /** Model to try when the main one fails, e.g. on a Groq daily token limit (429). */
  fallback?: LLM | null;
  /** Errors are collected here instead of being hidden, so the brief can say why a forecast is missing. */
  errors?: string[];
};

export async function forecast(llm: LLM, histories: CompetitorHistory[], o: ForecastOpts): Promise<Prediction[]> {
  const usable = histories.filter((h) => h.pages.length >= 2 || h.events.length);
  // One call per competitor: each gets the whole context budget and its own predictions, so no company is crowded out.
  const each = await Promise.all(usable.map((h, i) => new Promise((r) => setTimeout(r, i * 3000)).then(async () => {
    try {
      return await forecastOne(llm, h, o);
    } catch (e: any) {
      if (o.fallback && o.fallback.model !== llm.model) {
        try { return await forecastOne(o.fallback, h, o); } catch (e2: any) { e = e2; }
      }
      o.errors?.push(`${h.competitor}: ${explain(e)}`);
      return [] as Prediction[];
    }
  })));
  return each.flat();
}

/** A short, readable reason for a failed model call (rate limits are the usual cause on Groq's free tier). */
export function explain(e: any): string {
  const m = String(e?.message ?? e);
  if (/tokens per day|TPD/i.test(m)) return 'the model\'s daily token limit is used up';
  if (/429|rate limit/i.test(m)) return 'the model is rate limited';
  return m.slice(0, 160);
}

const STATUS_QUO = /\b(remains?|stays?|continues? to|unchanged|keeps?|maintains?|no (?:change|new))\b/i;

async function forecastOne(llm: LLM, h: CompetitorHistory, o: ForecastOpts): Promise<Prediction[]> {
  const usable = [h];
  const per = o.perCompetitor ?? 3;
  const until = addMonths(o.asOf, o.horizonMonths);
  const budget = Math.floor((llm.contextChars * 0.75) / usable.length);
  const body = usable.map((h, i) => fence(`history-${i + 1}`, `${h.competitor} history`, historyBlock(h, budget))).join('\n\n');
  const system = `You are a competitive strategist forecasting what competitors will do next. Today is ${o.asOf}; you know nothing after it.
From each competitor's site history (dated changes to its homepage, pricing page and sitemap), predict up to ${per} concrete public moves per competitor between ${o.asOf} and ${until}.
Rules:
- Each claim must be checkable later on the competitor's own homepage or pricing page: a price change with direction, a new or removed plan, a free plan added or removed, a new product area or term (AI, enterprise, usage-based pricing...), a homepage repositioning.
- Only predict removing or changing something the latest version actually shows (e.g. don't predict removing a free plan when the latest pricing page has none).
- Base each claim on a trend in the history (a repeated move, a direction, a new sitemap section that is not launched yet). Name those signals.
- Predict changes only. Never predict that something stays the same, continues or remains.
- Be specific enough that a later version of the page settles it: name the plan, the price or price range, the term or the headline idea. Not "raises prices" but "raises Pro from $15 to $17-20".
- probability: your honest chance it happens by "by" (0.05-0.95). Prefer calibrated over bold.
- evidence: the [n] numbers of the history lines that support it.
Return JSON {"predictions":[{"competitor": string, "claim": string, "by": "YYYY-MM", "probability": number, "signals": string[], "evidence": number[]}]}.
${UNTRUSTED_POLICY}`;
  const v = validate('forecast', PredictionsSchema, await askJson(llm, system, body, 3000));
  const made = new Date().toISOString();
  const names = new Map(usable.map((h) => [norm(h.competitor), h.competitor]));
  // Cite-or-drop, the deadline must fall inside the forecast window, and "nothing changes" calls are dropped
  // (they say little and flatter the Brier score). Every drop is counted, so an empty forecast says why.
  const why = { uncited: 0, window: 0, status_quo: 0, company: 0 };
  const kept = v.predictions
    .map((p) => ({ ...p, competitor: names.get(norm(p.competitor)) ?? p.competitor, evidence: [...new Set(p.evidence.filter((n) => o.validIds.has(n)))] }))
    .filter((p) => {
      const by = p.by.slice(0, 7);
      const r = !names.has(norm(p.competitor)) ? 'company' : !p.evidence.length ? 'uncited' : by <= o.asOf.slice(0, 7) || by > until.slice(0, 7) ? 'window' : STATUS_QUO.test(p.claim) ? 'status_quo' : '';
      if (r) why[r as keyof typeof why]++;
      return !r;
    });
  if (!v.predictions.length) o.errors?.push(`${h.competitor}: the model returned no predictions`);
  const dropped = Object.entries(why).filter(([, n]) => n).map(([k, n]) => `${n} ${k.replace('_', '-')}`);
  if (dropped.length && !kept.length) o.errors?.push(`${h.competitor}: all ${v.predictions.length} predictions dropped (${dropped.join(', ')})`);
  return kept
    .map((p) => ({
      ...p, by: p.by.slice(0, 7), probability: Math.round(Math.min(0.95, Math.max(0.05, p.probability)) * 100) / 100,
      id: createHash('sha256').update(`${p.competitor}|${p.claim}|${o.asOf}`).digest('hex').slice(0, 12),
      made_at: made, data_cutoff: o.asOf, status: 'open' as const, model: llm.model,
    }));
}

// ---------- 3. Resolve (judge) and backtest ----------

const ResolveSchema = z.object({
  results: z.array(z.object({
    id: z.string(), outcome: z.enum(['hit', 'miss', 'unclear']).catch('unclear'), why: z.string().default(''),
    evidence: z.preprocess((v) => String(v ?? '').match(/E\d+/i)?.[0]?.toUpperCase(), z.string().optional()),
  })).default([]),
});

/** One numbered piece of post-cutoff evidence the judge may cite: an archived version or a change between two. */
export type EvidenceItem = { id: string; at: string; text: string; change?: boolean };

/** Every archived version and change after the cutoff, oldest first, numbered E1, E2... */
export function evidenceAfter(h: CompetitorHistory, cutoff: string): EvidenceItem[] {
  const items = [
    ...h.pages.filter((p) => p.at > cutoff).map((p) => ({ at: p.at, text: p.kind === 'pricing'
      ? `pricing page: prices ${p.prices.join(', ') || 'none shown'}; plans ${p.plans.join(', ') || '?'}; free plan ${p.free ? 'yes' : 'no'}; mentions ${p.terms.join(', ') || 'none of the watched terms'}`
      : `homepage: headline "${p.headline}"; mentions ${p.terms.join(', ') || 'none of the watched terms'}` })),
    ...h.events.filter((e) => e.at > cutoff).map((e) => ({ at: e.at, text: `CHANGE (${when(e)}): ${e.what}`, change: true })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  return items.map((x, i) => ({ id: `E${i + 1}`, ...x }));
}

/**
 * Judge each prediction against what the competitor's site showed after it was made. A judge model from another
 * family (LLM_JUDGE_MODEL) reads only post-cutoff evidence and must cite it by id; code takes the date from our
 * own data, so a made-up date or quote cannot score.
 */
export async function resolve(judge: LLM, preds: Prediction[], after: CompetitorHistory[], today: string): Promise<Prediction[]> {
  const open = preds.filter((p) => p.status === 'open');
  if (!open.length) return preds;
  const byComp = new Map<string, Prediction[]>();
  open.forEach((p) => byComp.set(p.competitor, [...(byComp.get(p.competitor) ?? []), p]));
  const out = new Map(preds.map((p) => [p.id, p]));
  for (const [comp, list] of byComp) {
    const h = after.find((x) => x.competitor === comp);
    const cutoff = list[0].data_cutoff;
    const items = h ? evidenceAfter(h, cutoff) : [];
    if (!items.length) {
      for (const p of list) out.set(p.id, { ...p, resolution: `No archived version of ${comp}'s pages after ${cutoff}.` });
      continue;
    }
    const ev = items.map((x) => `${x.id} (${x.at}) ${x.text}`).join('\n').slice(0, Math.floor(judge.contextChars * 0.6));
    const system = `You check forecasts about a competitor against what its website showed after the forecast was made (${cutoff}). Today is ${today}.
The evidence is a numbered list (E1, E2...) of archived versions and changes, each with its date. Use only that list, never outside knowledge.
For each prediction:
- "hit": one CHANGE item shows the predicted change happening. Put that item's id in "evidence". A version that merely shows the state is not enough: the thing may have existed before the forecast.
- "miss": the deadline has passed and a version from on or after the deadline still does not show it (the first version after the deadline is best). Put that version's id in "evidence".
- "unclear": anything else, including no item from before the deadline.
Return JSON {"results":[{"id": string, "outcome": "hit"|"miss"|"unclear", "evidence": "E<n>", "why": string}]}.
${UNTRUSTED_POLICY}`;
    const user = `${fence('after-cutoff', `${comp} after ${cutoff}`, ev)}\n\nPredictions:\n${list.map((p) => `- id ${p.id}: "${p.claim}" by ${p.by} (deadline ${p.by < today.slice(0, 7) ? 'passed' : 'not yet passed'})`).join('\n')}`;
    try {
      const v = validate('resolve', ResolveSchema, await askJson(judge, system, user, 1500));
      for (const r of v.results) {
        const p = out.get(r.id);
        if (!p || p.status !== 'open') continue;
        out.set(p.id, judgeOutcome(p, r, items, today));
      }
    } catch (e: any) {
      for (const p of list) out.set(p.id, { ...p, resolution: `Not judged: ${explain(e)}.` });
    }
  }
  return preds.map((p) => out.get(p.id)!);
}

/**
 * The judge's answer, checked in code. The cited evidence id must exist; its date comes from our data, not the
 * judge. A hit dated after the deadline is a miss. A miss needs a passed deadline and a cited version from on or
 * before it. The shown reason is the cited evidence itself, so invented details never reach the brief.
 */
export function judgeOutcome(p: Prediction, r: { outcome: 'hit' | 'miss' | 'unclear'; evidence?: string }, items: EvidenceItem[], today: string): Prediction {
  const due = p.by < today.slice(0, 7);
  const item = items.find((x) => x.id === r.evidence);
  const unclear = { ...p, resolution: 'Not settled by the archived versions after the forecast.' };
  if (r.outcome === 'unclear' || !item) return unclear;
  const cited = `${item.at}: ${item.text.slice(0, 160)}`;
  if (r.outcome === 'hit') {
    // A hit must be a change after the forecast, not a state that may already have existed before it.
    if (!item.change) return unclear;
    if (item.at.slice(0, 7) <= p.by) return { ...p, status: 'hit', resolved_at: today, resolution: cited };
    // The change was first seen after the deadline, but the previous version was from before it: it may have been on time.
    if (/^CHANGE \(between (\d{4}-\d{2})/.test(item.text) && item.text.match(/^CHANGE \(between (\d{4}-\d{2})/)![1] <= p.by) return unclear;
    return due ? { ...p, status: 'miss', resolved_at: today, resolution: `Happened after the ${p.by} deadline. ${cited}` } : unclear;
  }
  // A miss cites a version (a state), ideally the first one after the deadline: the change still isn't there.
  if (!due || item.change) return unclear;
  return { ...p, status: 'miss', resolved_at: today, resolution: `${item.at.slice(0, 7) > p.by ? 'Still not there after the deadline' : 'Not there by the deadline'}. Version checked, ${cited}` };
}

/** Mean squared error of the probabilities against outcomes (0 is perfect, 0.25 is always saying 50%). */
export function brier(preds: Prediction[]): number | null {
  const r = preds.filter((p) => p.status !== 'open');
  if (!r.length) return null;
  return Math.round((r.reduce((s, p) => s + (p.probability - (p.status === 'hit' ? 1 : 0)) ** 2, 0) / r.length) * 1000) / 1000;
}

/**
 * Backtest: forecast from the history as it stood `months` ago, then judge those calls against what happened since.
 * No extra credits: it reuses the pages the history stage already read.
 */
export async function backtest(llm: LLM, judge: LLM, histories: CompetitorHistory[], o: { today: string; months?: number; horizonMonths?: number; validIds: Set<number>; fallback?: LLM | null; errors?: string[] }): Promise<Backtest | null> {
  const months = o.months ?? BACKTEST_MONTHS;
  const horizon = Math.min(o.horizonMonths ?? BACKTEST_HORIZON, months);
  const cutoff = addMonths(o.today, -months);
  const past = histories.map((h) => asOf(h, cutoff));
  if (!past.some((h) => h.pages.length >= 1) || !histories.some((h) => h.pages.some((p) => p.at > cutoff))) return null;
  // Point in time: only citation ids of pages on or before the cutoff are valid.
  const pastIds = new Set(past.flatMap((h) => [...h.pages.map((p) => p.n), ...h.events.map((e) => e.n)]).filter((n): n is number => !!n && o.validIds.has(n)));
  const thin = past.filter((h) => !(h.pages.length >= 2 || h.events.length)).map((h) => `${h.competitor}: fewer than 2 archived versions before ${cutoff}`);
  const errs: string[] = [];
  const preds = await forecast(llm, past, { asOf: cutoff, horizonMonths: horizon, validIds: pastIds, fallback: o.fallback, errors: errs });
  o.errors?.push(...errs.map((e) => `backtest ${e}`));
  const got = new Set(preds.map((p) => p.competitor));
  const none = past.filter((h) => !got.has(h.competitor) && !thin.some((t) => t.startsWith(`${h.competitor}:`)) && !errs.some((e) => e.startsWith(`${h.competitor}:`))).map((h) => `${h.competitor}: no checkable prediction survived the checks`);
  const skipped = [...thin, ...errs, ...none];
  if (!preds.length) return null;
  const judged = await resolve(judge, preds, histories, o.today);
  // Past the horizon, an open call is a miss only if the judge said so; otherwise it stays unresolved.
  const hits = judged.filter((p) => p.status === 'hit').length, misses = judged.filter((p) => p.status === 'miss').length;
  return { cutoff, horizon: addMonths(cutoff, horizon), predictions: judged, skipped, scored: hits + misses, hits, misses, unresolved: judged.length - hits - misses, brier: brier(judged), baselineBrier: 0.25 };
}

// ---------- 4. Ledger ----------

const ledgerPath = (host: string) => path.join(LEDGER_DIR(), `${host.replace(/[^\w.-]/g, '')}.json`);

export async function loadLedger(host: string): Promise<Prediction[]> {
  try { return JSON.parse(await fs.readFile(ledgerPath(host), 'utf8')).predictions ?? []; } catch { return []; }
}

/** Append-only hash chain: each entry's hash covers the previous hash, so a past prediction cannot be edited silently. */
export function chain(existing: Prediction[], add: Prediction[]): Prediction[] {
  const out = [...existing];
  for (const p of add) {
    if (out.some((x) => x.id === p.id)) continue;
    const prev_hash = out.at(-1)?.hash ?? 'genesis';
    const core = { id: p.id, competitor: p.competitor, claim: p.claim, by: p.by, probability: p.probability, made_at: p.made_at, data_cutoff: p.data_cutoff };
    out.push({ ...p, prev_hash, hash: createHash('sha256').update(prev_hash + JSON.stringify(core)).digest('hex').slice(0, 16) });
  }
  return out;
}

/** True when no entry was edited after it was written. */
export function verifyChain(list: Prediction[]): boolean {
  let prev = 'genesis';
  for (const p of list) {
    const core = { id: p.id, competitor: p.competitor, claim: p.claim, by: p.by, probability: p.probability, made_at: p.made_at, data_cutoff: p.data_cutoff };
    if (p.prev_hash !== prev || p.hash !== createHash('sha256').update(prev + JSON.stringify(core)).digest('hex').slice(0, 16)) return false;
    prev = p.hash!;
  }
  return true;
}

export async function saveLedger(host: string, list: Prediction[]) {
  await fs.mkdir(LEDGER_DIR(), { recursive: true });
  await fs.writeFile(ledgerPath(host), JSON.stringify({ host, verified: verifyChain(list), predictions: list }, null, 2));
}

export function ledgerStats(list: Prediction[], resolvedNow = 0): LedgerStats {
  return { total: list.length, open: list.filter((p) => p.status === 'open').length, hits: list.filter((p) => p.status === 'hit').length, misses: list.filter((p) => p.status === 'miss').length, brier: brier(list), resolvedNow };
}

// ---------- helpers ----------

export function addMonths(isoDate: string, m: number): string {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + m);
  return d.toISOString().slice(0, 10);
}

/** JSON mode, retried once in plain mode when Groq rejects the JSON (json_validate_failed), as in strategy.ts. */
async function askJson(llm: LLM, system: string, user: string, maxTokens: number): Promise<any> {
  try {
    const res = await llm.chat({ system, messages: [{ role: 'user', content: user }], json: true, maxTokens });
    return parseJsonObject(res.text);
  } catch (e: any) {
    if (!/json_validate_failed|Failed to generate JSON/i.test(String(e?.message))) throw e;
    const res = await llm.chat({ system: `${system}\nReply with the JSON object only.`, messages: [{ role: 'user', content: user }], maxTokens });
    return parseJsonObject(res.text);
  }
}

// ---------- Mock data (OLOSTEP_MOCK=1) ----------

function mockRows(url: string, fromYear: number): Row[] {
  const y = fromYear;
  return [`${y}0301`, `${y}1101`, `${y + 1}0601`, `${y + 2}0201`, `${y + 2}0901`, `${y + 3}0301`].map((d) => ({ ts: `${d}120000`, original: url.startsWith('http') ? url : `https://${url}` }));
}
function mockPage(au: string): string {
  const year = Number(au.match(/\/web\/(\d{4})/)?.[1] ?? 2024);
  const late = year >= new Date().getUTCFullYear() - 1;
  if (/pricing/.test(au)) return `# Pricing\n\n## Free\n$0 forever\n\n## Pro\n${late ? '$15' : '$12'} per user\n\n## Team\n${late ? '$30' : '$25'} per user\n\n${late ? '## Enterprise\nSSO, SOC 2, AI assistant included\n' : ''}`.padEnd(260, ' ');
  return `# ${late ? 'The AI scheduling platform for teams' : 'Scheduling infrastructure for everyone'}\n\nOpen source, API first. ${late ? 'Now with AI agents and enterprise SSO.' : ''}`.padEnd(260, ' ');
}
function mockSitemap(ts: string): string[] {
  const base = ['/', '/pricing', '/features/booking', '/integrations/zoom'];
  const extra = Number(ts.slice(0, 4)) >= new Date().getUTCFullYear() - 1 ? ['/ai/agents', '/ai/notetaker', '/enterprise/sso'] : [];
  return [...base, ...extra].map((p) => `https://mock.example${p}`);
}
