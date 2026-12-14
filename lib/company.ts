// Company Research Agent.
//   Stage 1 (Olostep, always): find the official site, map it, read the key pages, search recent news.
//   Stage 2 (writer): an LLM agent (Groq or Claude) writes the cited report and may call Olostep
//   tools again to fill gaps; with no LLM key, Olostep Answers writes it instead.
import type { AgentEvent } from './agent';
import { runAgent } from './agent';
import { getLLM, LLMUnavailableError } from './llm';
import { searchWeb, mapSite, readUrl, extractFromUrl, olo, parseJsonContent, CREDITS, MOCK, type SearchHit } from './olostep';
import { critique } from './critic';
import { sanitizeUntrusted } from './guard';
import { Run, within } from './telemetry';
import { COMPANY_SYSTEM_PROMPT, COMPANY_MAX_CREDITS } from './config';

export type Source = { n: number; url: string; title?: string; kind: 'site' | 'news' | 'web' | 'signals'; content: string };

export type HiringSignals = {
  hiring?: boolean;
  open_roles_count?: number | string;
  departments?: string[];
  notable_roles?: string[];
  locations?: string[];
  remote_policy?: string;
};
const CAREERS_RE = /\/(careers|jobs|join|join-us|work-with-us|hiring)(\/|$|\?)/i;
const SIGNALS_SCHEMA = {
  type: 'object',
  properties: {
    hiring: { type: 'boolean', description: 'Is the company currently hiring?' },
    open_roles_count: { type: 'number', description: 'Number of open roles listed on the page' },
    departments: { type: 'array', items: { type: 'string' }, description: 'Teams or departments with open roles' },
    notable_roles: { type: 'array', items: { type: 'string' }, description: 'Up to 8 job titles, most senior or strategic first' },
    locations: { type: 'array', items: { type: 'string' } },
    remote_policy: { type: 'string', description: 'Remote, hybrid or on-site, as stated' },
  },
};
export type CompanyMeta = { company: string; website: string | null };

// Hosts that are never "the company's own site".
export const NOT_OFFICIAL = /(^|\.)(linkedin|wikipedia|crunchbase|twitter|x|facebook|instagram|youtube|github|medium|reddit|glassdoor|bloomberg|forbes|techcrunch|g2|capterra|pitchbook|zoominfo|tracxn|cbinsights|apple|play\.google|indeed|ycombinator)\./i;

// Pages worth reading, in priority order.
export const PAGE_PATTERNS: { key: string; re: RegExp }[] = [
  { key: 'pricing', re: /\/(pricing|plans|price)(\/|$|\?)/i },
  { key: 'about', re: /\/(about|about-us|company|team|leadership|our-story|who-we-are)(\/|$|\?)/i },
  { key: 'product', re: /\/(product|products|features|platform|solutions)(\/|$|\?)/i },
  { key: 'customers', re: /\/(customers|case-studies|customer-stories)(\/|$|\?)/i },
];
// Locale copies and doc/blog sections are never the canonical pricing or about page.
export const SKIP_PATH = /^\/(de|fr|es|ja|pt|it|ko|zh|nl)(-[a-z]{2})?\/|^\/(handbook|blog|docs|doc|changelog|careers|jobs|legal|tutorials|help|support|community|templates|integrations)\//i;
export const depth = (u: string) => new URL(u).pathname.split('/').filter(Boolean).length;
const EXTRA_PAGES = Number(process.env.COMPANY_EXTRA_PAGES ?? 3);

// Finished reports, reused for an hour by the compare view (in memory, per server process).
const reportCache = new Map<string, { at: number; report: CompanyMeta & { text: string; sources: string[] } }>();
const keyOf = (s: string) => s.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '');
export function cachedReport(input: string) {
  const hit = reportCache.get(keyOf(input));
  return hit && Date.now() - hit.at < 60 * 60 * 1000 ? hit : null;
}
function remember(input: string, meta: CompanyMeta, text: string, sources: string[]) {
  reportCache.set(keyOf(input), { at: Date.now(), report: { ...meta, text, sources } });
}

export function looksLikeUrl(s: string): boolean {
  return /^https?:\/\//i.test(s.trim()) || /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(s.trim());
}
export function normalizeUrl(s: string): string {
  const u = new URL(/^https?:\/\//i.test(s.trim()) ? s.trim() : `https://${s.trim()}`);
  return `${u.protocol}//${u.host}`;
}
/**
 * Is this search hit the site of the business the user named? Its domain (or title) must carry the name:
 * "Black Camels" -> blackcamels.com.pk yes, "Notion" -> notion.so yes, a sentence about family art -> stripe.com no.
 * A lookup with no matching hit is an error, never a guess: a wrong site would analyze someone else's business.
 */
export function matchesName(name: string, hit: { url: string; title?: string }): boolean {
  const compact = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!compact || compact.length > 30) return false; // a sentence is not a name
  let host = '';
  try { host = new URL(hit.url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return false; }
  const base = host.replace(/[^a-z0-9]/g, '');
  if (base.includes(compact)) return true;
  const words = name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !/^(official|website|site|company|inc|ltd|app|the|online|store|shop)$/.test(w));
  if (words.some((w) => base.includes(w))) return true;
  return (hit.title ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').includes(compact);
}

export function nameFromHost(url: string): string {
  const host = new URL(url).hostname.replace(/^www\./, '');
  // Drop the suffix, including two-part ones like .co.uk / .com.pk.
  const base = host.replace(/\.(co|com|org|net|ac|gov)\.[a-z]{2}$|\.[a-z0-9-]+$/i, '') || host;
  return base.charAt(0).toUpperCase() + base.slice(1);
}
export const clip = (s: string | undefined, n: number) => (s ?? '').replace(/\n{3,}/g, '\n\n').slice(0, n);

/** Strip what an LLM doesn't need from scraped markdown: images, link URLs, nav-only lines. Saves a lot of tokens. */
export function tidy(md: string): string {
  return md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '') // images
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // [text](url) -> text
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l.replace(/[\s*#>|\-_]/g, '').length > 2) // empty / separator lines
    .filter((l, i, arr) => l.length > 25 || /^#/.test(l) || /\d/.test(l) || arr[i + 1]?.length > 25) // drop runs of short nav items
    .join('\n');
}

export type CompanyOptions = { owner?: string; /** Olostep credit cap (default COMPANY_MAX_CREDITS). */ maxCredits?: number };

/**
 * Research one company into a cited report. Everything runs inside a run ledger: every Olostep call reserves its
 * cost against the cap first, the final event carries the exact spend, and the run is saved as a trace.
 */
export async function* researchCompany(input: string, opts: CompanyOptions = {}): AsyncGenerator<AgentEvent & { meta?: CompanyMeta }> {
  const run = new Run('company', input.slice(0, 200), opts.maxCredits ?? COMPANY_MAX_CREDITS);
  let status = 'aborted', error: string | undefined;
  try {
    for await (const e of within(run, 'research', research(input, run))) {
      if (e.type === 'final') { status = 'ok'; yield { ...e, credits: run.credits }; continue; }
      if (e.type === 'error') { status = 'failed'; error = e.message; }
      yield e;
    }
  } catch (e: any) {
    status = 'failed'; error = String(e?.message ?? e);
    throw e;
  } finally {
    await run.save({ owner: opts.owner, status, ...(error && { error }) });
  }
}

async function* research(input: string, run: Run): AsyncGenerator<AgentEvent & { meta?: CompanyMeta }> {
  const llm = getLLM();
  let credits = 0;
  let steps = 0;
  const sources: Source[] = [];
  const addSource = (s: Omit<Source, 'n'>) => {
    const found = sources.find((x) => x.url === s.url);
    if (found) return found;
    const src = { ...s, n: sources.length + 1 };
    sources.push(src);
    return src;
  };

  yield {
    type: 'text',
    text: 'Plan: find the official site, read its key pages and recent news, then write a cited report.',
  };

  // 1. Resolve the official website.
  let website: string | null = null;
  let company = input.trim();
  steps++;
  if (looksLikeUrl(input)) {
    website = normalizeUrl(input);
    company = nameFromHost(website);
  } else {
    yield { type: 'tool_call', id: 'resolve', name: 'find_website', input: { query: `${company} official website` } };
    try {
      const r = await searchWeb(`${company} official website`, { limit: 6, scrape: false });
      credits += r.credits;
      const official = r.hits.find((h) => h.url && !NOT_OFFICIAL.test(new URL(h.url).hostname) && matchesName(company, h));
      website = official ? normalizeUrl(official.url) : null;
      yield { type: 'tool_result', id: 'resolve', name: 'find_website', summary: website ? `Official site: ${website}` : 'No official site found', credits: r.credits, ok: !!website };
    } catch (e: any) {
      yield { type: 'tool_result', id: 'resolve', name: 'find_website', summary: `Error: ${e?.message ?? e}`, credits: 0, ok: false };
    }
  }

  // 2. Map the site and pick the pages that answer our questions.
  const pages: { key: string; url: string }[] = [];
  let careersUrl: string | null = null;
  if (website) {
    pages.push({ key: 'home', url: website });
    steps++;
    yield { type: 'tool_call', id: 'map', name: 'list_site_urls', input: { url: website } };
    try {
      const m = await mapSite(website, 'pricing plans about company team leadership products features customers careers jobs', 80);
      credits += m.credits;
      const sameSite = m.urls.filter((u) => { try { return new URL(u).hostname.replace(/^www\./, '') === new URL(website!).hostname.replace(/^www\./, ''); } catch { return false; } });
      for (const p of PAGE_PATTERNS) {
        if (pages.length > EXTRA_PAGES) break;
        // Prefer the shortest matching URL (e.g. /pricing over /pricing/enterprise/faq), skip locale copies.
        const hit = sameSite
          .filter((u) => p.re.test(new URL(u).pathname + '/') && !SKIP_PATH.test(new URL(u).pathname))
          .sort((a, b) => depth(a) - depth(b) || a.length - b.length)[0];
        if (hit && !pages.some((x) => x.url === hit)) pages.push({ key: p.key, url: hit });
      }
      careersUrl =
        sameSite.filter((u) => CAREERS_RE.test(new URL(u).pathname + '/')).sort((a, b) => depth(a) - depth(b) || a.length - b.length)[0] ??
        m.urls.find((u) => /(ashbyhq|greenhouse\.io|lever\.co|workable|recruitee|teamtailor)\./i.test(u)) ??
        null;
      yield { type: 'tool_result', id: 'map', name: 'list_site_urls', summary: `Mapped ${m.urls.length} URLs; reading ${pages.map((p) => p.key).join(', ')}${careersUrl ? ' + careers' : ''}`, credits: m.credits, ok: true };
    } catch (e: any) {
      yield { type: 'tool_result', id: 'map', name: 'list_site_urls', summary: mapFailed(e), credits: 0, ok: false };
    }
  }

  // 3. Read the pages and search the news in parallel.
  steps++;
  for (const p of pages) yield { type: 'tool_call', id: `read_${p.key}`, name: 'read_url', input: { url: p.url } };
  // With a known site, search by domain too: it disambiguates short names ("Cal" vs cal.com).
  const host = website ? new URL(website).hostname.replace(/^www\./, '') : '';
  const newsQuery = `${company} ${host || 'company'} news ${new Date().getFullYear()}`;
  yield { type: 'tool_call', id: 'news', name: 'news_search', input: { query: newsQuery } };
  if (careersUrl) yield { type: 'tool_call', id: 'signals', name: 'hiring_signals', input: { url: careersUrl } };

  // News = third-party coverage, or the company's own blog/press posts.
  const isNews = (h: SearchHit) => !!h.url && (!host || !h.url.includes(host) || /blog|news|press|changelog/.test(h.url));
  const [reads, news, signals] = await Promise.all([
    Promise.all(
      pages.map(async (p) => {
        try { const r = await readUrl(p.url); return { p, ok: true, md: r.markdown, cost: r.credits, err: '' }; }
        catch (e: any) { return { p, ok: false, md: '', cost: 0, err: String(e?.message ?? e) }; }
      }),
    ),
    searchWeb(newsQuery, { limit: 6, scrape: true })
      .then(async (r) => {
        // Too few third-party hits with the domain in the query: retry once with the plain name.
        if (r.hits.filter(isNews).length >= 3 || !host) return { ok: true, hits: r.hits, cost: r.credits, err: '' };
        const r2 = await searchWeb(`${company} company news ${new Date().getFullYear()}`, { limit: 6, scrape: true });
        return { ok: true, hits: [...r.hits, ...r2.hits], cost: r.credits + r2.credits, err: '' };
      })
      .catch((e: any) => ({ ok: false, hits: [] as SearchHit[], cost: 0, err: String(e?.message ?? e) })),
    // Hiring signals: Olostep's LLM extraction turns the careers page into typed fields (10 credits).
    careersUrl
      ? extractFromUrl(careersUrl, SIGNALS_SCHEMA, `List the open roles on this careers page for ${company}. Count them, group by team, and note locations and remote policy.`)
          .then((r) => ({ ok: true, data: (r.data && typeof r.data === 'object' ? r.data : {}) as HiringSignals, cost: r.credits, err: '' }))
          .catch((e: any) => ({ ok: false, data: null as HiringSignals | null, cost: 0, err: String(e?.message ?? e) }))
      : Promise.resolve(null),
  ]);

  for (const r of reads) {
    credits += r.cost;
    if (r.md) addSource({ url: r.p.url, title: `${company} ${r.p.key} page`, kind: 'site', content: clip(tidy(r.md), 7000) });
    yield { type: 'tool_result', id: `read_${r.p.key}`, name: 'read_url', summary: r.ok ? `Read ${r.p.key} page (${r.md.length} chars)` : `Error: ${r.err}`, credits: r.cost, ok: r.ok };
  }
  credits += news.cost;
  const newsHits = news.hits.filter(isNews);
  for (const h of newsHits) addSource({ url: h.url, title: h.title, kind: 'news', content: clip(`${h.description ?? ''}\n\n${tidy(h.content ?? '')}`, 2000) });
  yield { type: 'tool_result', id: 'news', name: 'news_search', summary: news.ok ? `${newsHits.length} news results` : `Error: ${news.err}`, credits: news.cost, ok: news.ok };

  let hiring: HiringSignals | null = null;
  if (signals && careersUrl) {
    credits += signals.cost;
    // Extraction can hand back a string where the schema says list: keep only real lists, so the report can't crash on it.
    const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : undefined);
    hiring = signals.data && { ...signals.data, departments: list(signals.data.departments), notable_roles: list(signals.data.notable_roles), locations: list(signals.data.locations) };
    const roles = hiring?.open_roles_count ?? hiring?.notable_roles?.length;
    if (hiring && hasSignals(hiring)) addSource({ url: careersUrl, title: `${company} careers page (hiring signals)`, kind: 'signals', content: signalsText(hiring) });
    yield {
      type: 'tool_result', id: 'signals', name: 'hiring_signals',
      summary: signals.ok ? (hiring && hasSignals(hiring) ? `${roles ?? 'Some'} open roles${hiring.departments?.length ? ` in ${hiring.departments.slice(0, 4).join(', ')}` : ''}` : 'No roles listed on the page') : `Error: ${signals.err}`,
      credits: signals.cost, ok: signals.ok,
    };
  }

  const meta: CompanyMeta = { company, website };
  if (!sources.length) {
    yield { type: 'final', text: `Could not find anything about **${company}**. Try the company's website URL instead.`, sources: [], credits, steps, meta };
    return;
  }

  // 4. Write the report.
  if (llm) {
    const goal = writerBrief(company, website, sources, llm.contextChars);
    try {
      for await (const e of runAgent(goal, {
        llm,
        system: COMPANY_SYSTEM_PROMPT,
        maxSteps: Number(process.env.COMPANY_AGENT_STEPS ?? 4),
        run,
        maxCredits: run.creditCap,
        creditsSpent: run.credits,
        sources: sources.map((s) => s.url),
      })) {
        if (e.type !== 'final') { yield e; continue; }
        // Critic: every factual line must cite a real source, or it is dropped / flagged.
        yield { type: 'tool_call', id: 'critic', name: 'critic', input: { check: 'citations' } };
        const c = critique(e.text);
        yield { type: 'tool_result', id: 'critic', name: 'critic', summary: c.summary, credits: 0, ok: true };
        // The writer's "# Title" has the company's real casing ("PostHog", not "Posthog").
        const title = c.text.match(/^#\s+(.{2,60})$/m)?.[1]?.trim();
        if (title && title.toLowerCase().replace(/\W/g, '') === company.toLowerCase().replace(/\W/g, '')) meta.company = title;
        remember(input, meta, c.text, e.sources);
        yield { ...e, text: c.text, steps: steps + e.steps + 1, meta };
      }
      return;
    } catch (e) {
      // Every LLM provider is out (e.g. a daily quota): write the report the Olostep-only way from the same sources.
      if (!(e instanceof LLMUnavailableError)) throw e;
      yield { type: 'text', text: 'LLM provider unavailable, so the report is written with Olostep instead.' };
    }
  }

  for await (const e of olostepWriter(company, website, sources, credits, steps + 1, meta, hiring)) {
    if (e.type === 'final') remember(input, meta, e.text, e.sources);
    yield e;
  }
}

function writerBrief(company: string, website: string | null, sources: Source[], budget: number): string {
  // Split the model's budget: ~65% for the company's own pages, ~35% for news.
  const site = sources.filter((s) => s.kind === 'site');
  const news = sources.filter((s) => s.kind === 'news' || s.kind === 'web');
  const per = (s: Source) =>
    s.kind === 'site' ? Math.floor((budget * (news.length ? 0.65 : 1)) / Math.max(site.length, 1)) : Math.floor((budget * 0.35) / Math.max(news.length, 1));
  const rawBlocks = sources
    .map((s) => `[${s.n}] ${s.kind.toUpperCase()} · ${s.title ?? ''}\nURL: ${s.url}\n${clip(s.content, s.kind === 'signals' ? 1500 : per(s))}`)
    .join('\n\n---\n\n');
  // The sources are scraped pages: filter instruction-like text before the writer (a tool-using agent) sees it.
  const blocks = sanitizeUntrusted(rawBlocks).text;
  return `Research this company for a sales prospect report: ${company}${website ? ` (${website})` : ''}.

Below are sources already gathered with Olostep, numbered [1]-[${sources.length}]. Use them first and cite them by number.
Only call a tool if a section would otherwise be empty (for example, leadership names or pricing not on the site). New sources you find continue the numbering from [${sources.length + 1}]. Never mention the tools, services or vendors you used (for example the search or scraping provider or the model) in your answer.

${blocks}`;
}

// ---------- Olostep-only writer (no LLM key) ----------

async function* olostepWriter(company: string, website: string | null, sources: Source[], credits: number, steps: number, meta: CompanyMeta, hiring: HiringSignals | null): AsyncGenerator<AgentEvent & { meta?: CompanyMeta }> {
  yield { type: 'tool_call', id: 'write', name: 'synthesize', input: { question: `Company report: ${company}` } };
  const context = sources
    .filter((s) => s.kind === 'site')
    .map((s) => `From ${s.url}:\n${clip(s.content, 900)}`)
    .join('\n\n')
    .slice(0, 3500);
  const task = `Write a factual sales-prospect profile of the company ${company}${website ? ` (${website})` : ''}. Use the company's own pages below plus the web. Be specific: product names, plan names and prices, founders and executives with titles, funding, and dated recent news.

${context}`;
  const shape = {
    one_line_summary: '',
    what_they_do: '',
    products: '',
    pricing: '',
    team_and_leadership: '',
    funding_and_size: '',
    recent_news: '',
    outreach_angles: '',
  };
  let ans: any = {};
  let ansSources: string[] = [];
  try {
    const r = MOCK
      ? { result: { json_content: JSON.stringify(Object.fromEntries(Object.keys(shape).map((k) => [k, `mock ${k}`]))), sources: ['https://example.com'] } }
      : await olo<any>('/answers', { task, json_format: shape });
    const cost = MOCK ? 0 : CREDITS.answer;
    credits += cost;
    ans = parseJsonContent(r?.result?.json_content) ?? {};
    if (typeof ans === 'string') ans = { what_they_do: ans };
    ansSources = ((r?.result?.sources ?? []) as any[]).map((s) => (typeof s === 'string' ? s : s?.url)).filter(Boolean);
    yield { type: 'tool_result', id: 'write', name: 'synthesize', summary: `Report written from ${ansSources.length} extra sources`, credits: cost, ok: true };
  } catch (e: any) {
    yield { type: 'tool_result', id: 'write', name: 'synthesize', summary: `Error: ${e?.message ?? e}`, credits: 0, ok: false };
  }

  for (const u of ansSources) sources.find((s) => s.url === u) || sources.push({ n: sources.length + 1, url: u, kind: 'web', content: '' });
  const ok = (v: unknown) => typeof v === 'string' && v.trim() && v.trim().toUpperCase() !== 'NOT_FOUND';
  const sec = (title: string, v: unknown) => (ok(v) ? `## ${title}\n${String(v).trim()}` : `## ${title}\n_Not found._`);
  const siteRefs = (key: string) => sources.filter((s) => s.kind === 'site' && s.title?.endsWith(`${key} page`)).map((s) => `[${s.n}]`).join('');
  const news = sources.filter((s) => s.kind === 'news').slice(0, 6);

  const parts = [
    `# ${company}`,
    ok(ans.one_line_summary) ? `**${ans.one_line_summary.trim()}**` : '',
    website ? `Website: ${website}` : '',
    sec('What they do', ans.what_they_do) + ` ${siteRefs('home')}`,
    sec('Products', ans.products) + ` ${siteRefs('product')}`,
    sec('Pricing', ans.pricing) + ` ${siteRefs('pricing')}`,
    sec('Team and leadership', ans.team_and_leadership) + ` ${siteRefs('about')}`,
    ok(ans.funding_and_size) ? sec('Funding and size', ans.funding_and_size) : '',
    `## Recent news\n${ok(ans.recent_news) ? `${String(ans.recent_news).trim()}\n\n` : ''}${news.map((s) => `- ${s.title ?? s.url} [${s.n}]`).join('\n') || '_None found._'}`,
    hiringSection(hiring, sources.find((s) => s.kind === 'signals')),
    ok(ans.outreach_angles) ? sec('Outreach angles', ans.outreach_angles) : '',
    `## Sources\n${sources.map((s) => `${s.n}. ${s.url}`).join('\n')}`,
  ];
  yield { type: 'final', text: parts.filter(Boolean).join('\n\n'), sources: sources.map((s) => s.url), credits, steps, meta };
}

// ---------- Hiring signals helpers ----------

function hasSignals(h: HiringSignals): boolean {
  return !!(h.notable_roles?.length || h.departments?.length || Number(h.open_roles_count) > 0);
}

function signalsText(h: HiringSignals): string {
  return [
    `Hiring: ${h.hiring === false ? 'no' : 'yes'}`,
    h.open_roles_count != null ? `Open roles: ${h.open_roles_count}` : '',
    h.departments?.length ? `Teams hiring: ${h.departments.join(', ')}` : '',
    h.notable_roles?.length ? `Roles: ${h.notable_roles.slice(0, 8).join('; ')}` : '',
    h.locations?.length ? `Locations: ${h.locations.slice(0, 8).join(', ')}` : '',
    h.remote_policy ? `Remote policy: ${h.remote_policy}` : '',
  ].filter(Boolean).join('\n');
}

function hiringSection(h: HiringSignals | null, src?: Source): string {
  if (!h || !src || !hasSignals(h)) return `## Hiring signals\n_No open roles found on a careers page._`;
  return `## Hiring signals\n${signalsText(h).split('\n').map((l) => `- ${l} [${src.n}]`).join('\n')}`;
}

/** Pick the best same-site page for each pattern key (shortest, shallowest path; no locale or docs copies). */
/** What a run shows when the site map fails: the run carries on with the home page, so say that, not a raw error. */
export function mapFailed(e: any): string {
  const msg = String(e?.message ?? e);
  return /timeout/i.test(msg) ? 'Site map took too long; reading the home page only' : `Site map failed (${msg.slice(0, 120)}); reading the home page only`;
}

export function pickPages(website: string, urls: string[], keys: string[]): { key: string; url: string }[] {
  const host = new URL(website).hostname.replace(/^www\./, '');
  const same = urls.filter((u) => { try { return new URL(u).hostname.replace(/^www\./, '') === host; } catch { return false; } });
  const out: { key: string; url: string }[] = [];
  for (const p of PAGE_PATTERNS.filter((p) => keys.includes(p.key))) {
    const hit = same
      .filter((u) => p.re.test(new URL(u).pathname + '/') && !SKIP_PATH.test(new URL(u).pathname))
      .sort((a, b) => depth(a) - depth(b) || a.length - b.length)[0];
    if (hit && !out.some((x) => x.url === hit)) out.push({ key: p.key, url: hit });
  }
  return out;
}
