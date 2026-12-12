// Company Research Agent.
//   Stage 1 (Olostep, always): find the official site, map it, read the key pages, search recent news.
//   Stage 2 (writer): an LLM agent (Groq or Claude) writes the cited report and may call Olostep
//   tools again to fill gaps; with no LLM key, Olostep Answers writes it instead.
import type { AgentEvent } from './agent';
import { runAgent } from './agent';
import { getLLM, providerLabel } from './llm';
import { searchWeb, mapSite, readUrl, olo, parseJsonContent, CREDITS, MOCK, type SearchHit } from './olostep';
import { COMPANY_SYSTEM_PROMPT, COMPANY_MAX_CREDITS } from './config';

export type Source = { n: number; url: string; title?: string; kind: 'site' | 'news' | 'web'; content: string };
export type CompanyMeta = { company: string; website: string | null };

// Hosts that are never "the company's own site".
const NOT_OFFICIAL = /(^|\.)(linkedin|wikipedia|crunchbase|twitter|x|facebook|instagram|youtube|github|medium|reddit|glassdoor|bloomberg|forbes|techcrunch|g2|capterra|pitchbook|zoominfo|tracxn|cbinsights|apple|play\.google|indeed|ycombinator)\./i;

// Pages worth reading, in priority order.
const PAGE_PATTERNS: { key: string; re: RegExp }[] = [
  { key: 'pricing', re: /\/(pricing|plans|price)(\/|$|\?)/i },
  { key: 'about', re: /\/(about|about-us|company|team|leadership|our-story|who-we-are)(\/|$|\?)/i },
  { key: 'product', re: /\/(product|products|features|platform|solutions)(\/|$|\?)/i },
  { key: 'customers', re: /\/(customers|case-studies|customer-stories)(\/|$|\?)/i },
];
// Locale copies and doc/blog sections are never the canonical pricing or about page.
const SKIP_PATH = /^\/(de|fr|es|ja|pt|it|ko|zh|nl)(-[a-z]{2})?\/|^\/(handbook|blog|docs|doc|changelog|careers|jobs|legal|tutorials|help|support|community|templates|integrations)\//i;
const depth = (u: string) => new URL(u).pathname.split('/').filter(Boolean).length;
const EXTRA_PAGES = Number(process.env.COMPANY_EXTRA_PAGES ?? 3);

export function looksLikeUrl(s: string): boolean {
  return /^https?:\/\//i.test(s.trim()) || /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(s.trim());
}
function normalizeUrl(s: string): string {
  const u = new URL(/^https?:\/\//i.test(s.trim()) ? s.trim() : `https://${s.trim()}`);
  return `${u.protocol}//${u.host}`;
}
function nameFromHost(url: string): string {
  const host = new URL(url).hostname.replace(/^www\./, '');
  const base = host.split('.').slice(0, -1).join('.') || host;
  return base.charAt(0).toUpperCase() + base.slice(1);
}
const clip = (s: string | undefined, n: number) => (s ?? '').replace(/\n{3,}/g, '\n\n').slice(0, n);

/** Strip what an LLM doesn't need from scraped markdown: images, link URLs, nav-only lines. Saves a lot of tokens. */
function tidy(md: string): string {
  return md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '') // images
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // [text](url) -> text
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l.replace(/[\s*#>|\-_]/g, '').length > 2) // empty / separator lines
    .filter((l, i, arr) => l.length > 25 || /^#/.test(l) || /\d/.test(l) || arr[i + 1]?.length > 25) // drop runs of short nav items
    .join('\n');
}

export async function* researchCompany(input: string): AsyncGenerator<AgentEvent & { meta?: CompanyMeta }> {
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
    text: `Plan: find the official site, read its key pages and recent news with Olostep, then ${llm ? `${providerLabel(llm.provider)} writes` : 'Olostep Answers writes'} a cited report.`,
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
      const official = r.hits.find((h) => h.url && !NOT_OFFICIAL.test(new URL(h.url).hostname));
      website = official ? normalizeUrl(official.url) : null;
      yield { type: 'tool_result', id: 'resolve', name: 'find_website', summary: website ? `Official site: ${website}` : 'No official site found', credits: r.credits, ok: !!website };
    } catch (e: any) {
      yield { type: 'tool_result', id: 'resolve', name: 'find_website', summary: `Error: ${e?.message ?? e}`, credits: 0, ok: false };
    }
  }

  // 2. Map the site and pick the pages that answer our questions.
  const pages: { key: string; url: string }[] = [];
  if (website) {
    pages.push({ key: 'home', url: website });
    steps++;
    yield { type: 'tool_call', id: 'map', name: 'list_site_urls', input: { url: website } };
    try {
      const m = await mapSite(website, 'pricing plans about company team leadership products features customers', 60);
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
      yield { type: 'tool_result', id: 'map', name: 'list_site_urls', summary: `Mapped ${m.urls.length} URLs; reading ${pages.map((p) => p.key).join(', ')}`, credits: m.credits, ok: true };
    } catch (e: any) {
      yield { type: 'tool_result', id: 'map', name: 'list_site_urls', summary: `Error: ${e?.message ?? e}`, credits: 0, ok: false };
    }
  }

  // 3. Read the pages and search the news in parallel.
  steps++;
  for (const p of pages) yield { type: 'tool_call', id: `read_${p.key}`, name: 'read_url', input: { url: p.url } };
  // With a known site, search by domain too: it disambiguates short names ("Cal" vs cal.com).
  const host = website ? new URL(website).hostname.replace(/^www\./, '') : '';
  const newsQuery = `${company} ${host || 'company'} news ${new Date().getFullYear()}`;
  yield { type: 'tool_call', id: 'news', name: 'news_search', input: { query: newsQuery } };

  // News = third-party coverage, or the company's own blog/press posts.
  const isNews = (h: SearchHit) => !!h.url && (!host || !h.url.includes(host) || /blog|news|press|changelog/.test(h.url));
  const [reads, news] = await Promise.all([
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

  const meta: CompanyMeta = { company, website };
  if (!sources.length) {
    yield { type: 'final', text: `Could not find anything about **${company}**. Try the company's website URL instead.`, sources: [], credits, steps, meta };
    return;
  }

  // 4. Write the report.
  if (llm) {
    const goal = writerBrief(company, website, sources, llm.contextChars);
    for await (const e of runAgent(goal, {
      llm,
      system: COMPANY_SYSTEM_PROMPT,
      maxSteps: Number(process.env.COMPANY_AGENT_STEPS ?? 4),
      maxCredits: COMPANY_MAX_CREDITS,
      creditsSpent: credits,
      sources: sources.map((s) => s.url),
    })) {
      if (e.type === 'final') yield { ...e, steps: steps + e.steps, meta };
      else yield e;
    }
    return;
  }

  yield* olostepWriter(company, website, sources, credits, steps + 1, meta);
}

function writerBrief(company: string, website: string | null, sources: Source[], budget: number): string {
  // Split the model's budget: ~65% for the company's own pages, ~35% for news.
  const site = sources.filter((s) => s.kind === 'site');
  const news = sources.filter((s) => s.kind !== 'site');
  const per = (s: Source) =>
    s.kind === 'site' ? Math.floor((budget * (news.length ? 0.65 : 1)) / Math.max(site.length, 1)) : Math.floor((budget * 0.35) / Math.max(news.length, 1));
  const blocks = sources
    .map((s) => `[${s.n}] ${s.kind === 'news' ? 'NEWS' : 'SITE'} · ${s.title ?? ''}\nURL: ${s.url}\n${clip(s.content, per(s))}`)
    .join('\n\n---\n\n');
  return `Research this company for a sales prospect report: ${company}${website ? ` (${website})` : ''}.

Below are sources already gathered with Olostep, numbered [1]-[${sources.length}]. Use them first and cite them by number.
Only call a tool if a section would otherwise be empty (for example, leadership names or pricing not on the site). New sources you find continue the numbering from [${sources.length + 1}].

${blocks}`;
}

// ---------- Olostep-only writer (no LLM key) ----------

async function* olostepWriter(company: string, website: string | null, sources: Source[], credits: number, steps: number, meta: CompanyMeta): AsyncGenerator<AgentEvent & { meta?: CompanyMeta }> {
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
    ok(ans.outreach_angles) ? sec('Outreach angles', ans.outreach_angles) : '',
    `## Sources\n${sources.map((s) => `${s.n}. ${s.url}`).join('\n')}`,
  ];
  yield { type: 'final', text: parts.filter(Boolean).join('\n\n'), sources: sources.map((s) => s.url), credits, steps, meta };
}
