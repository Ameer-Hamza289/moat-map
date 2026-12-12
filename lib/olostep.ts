// Thin Olostep REST client: retries, in-memory cache, credit tally, mock mode.
// Server-only. Never import this from a client component.
// Docs: https://docs.olostep.com  ·  Base: https://api.olostep.com/v1

const BASE = 'https://api.olostep.com/v1';

/** Approximate credit cost per call (from the Olostep pricing docs, Dec 2026). */
export const CREDITS = {
  scrape: 1,
  scrapeLlmExtract: 10,
  search: 15, // + ~1 per scraped link when scrape_options is set
  answer: 20,
  map: 1,
  crawlPage: 1,
  batchItem: 1,
  retrieve: 0,
} as const;

export const MOCK = process.env.OLOSTEP_MOCK === '1';

// Cache survives across requests in one server process (dev server, one Vercel lambda instance).
// Saves credits when you re-run the same demo. Swap for Redis/SQLite if you need persistence.
const cache = new Map<string, unknown>();

export class OlostepError extends Error {
  constructor(public status: number, public body: string) {
    super(`Olostep ${status}: ${body.slice(0, 300)}`);
  }
}

export async function olo<T = any>(path: string, body?: unknown, opts: { tries?: number; cache?: boolean } = {}): Promise<T> {
  const { tries = 3, cache: useCache = true } = opts;
  const key = `${path}::${JSON.stringify(body ?? null)}`;
  if (useCache && cache.has(key)) return cache.get(key) as T;

  const apiKey = process.env.OLOSTEP_API_KEY;
  if (!apiKey) throw new Error('OLOSTEP_API_KEY is not set (or set OLOSTEP_MOCK=1 to use fake data)');

  for (let i = 0; ; i++) {
    const res = await fetch(`${BASE}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.ok) {
      const json = (await res.json()) as T;
      if (useCache) cache.set(key, json);
      return json;
    }
    const text = await res.text();
    // 429 rate limit, 5xx and 504 scrape_poll_timeout are safe to retry
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || i >= tries - 1) throw new OlostepError(res.status, text);
    await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
  }
}

/** json_content is a JSON *string* in raw REST; parse defensively. */
export function parseJsonContent(j: unknown): unknown {
  if (typeof j !== 'string') return j;
  try { return JSON.parse(j); } catch { return j; }
}

const clip = (s: string | undefined | null, n: number) => (s ?? '').slice(0, n);

// ---------- High-level helpers (one per agent tool) ----------

export type SearchHit = { url: string; title?: string; description?: string; content?: string };

/** Search the web and (optionally) scrape each result in the same call. 15 credits + ~1/link. */
export async function searchWeb(query: string, opts: { limit?: number; includeDomains?: string[]; scrape?: boolean } = {}) {
  const { limit = 5, includeDomains, scrape = true } = opts;
  if (MOCK) return mockSearch(query, limit);
  const body: Record<string, unknown> = { query, limit };
  if (includeDomains?.length) body.include_domains = includeDomains; // bare hosts, e.g. "bbc.com"
  if (scrape) body.scrape_options = { formats: ['markdown'], timeout: 30 };
  const r = await olo<any>('/searches', body);
  const links: any[] = r?.result?.links ?? [];
  const hits: SearchHit[] = links.map((l) => ({
    url: l.url,
    title: l.title,
    description: l.description,
    content: clip(l.markdown_content, 6000),
  }));
  return { hits, credits: CREDITS.search + (scrape ? hits.length : 0) };
}

/** Scrape one URL as markdown. 1 credit. */
export async function readUrl(url: string, opts: { waitMs?: number } = {}) {
  if (MOCK) return { url, markdown: `# Mock page for ${url}\n\nOLOSTEP_MOCK=1, so this is placeholder content.`, credits: 0 };
  const r = await olo<any>('/scrapes', {
    url_to_scrape: url,
    formats: ['markdown'],
    wait_before_scraping: opts.waitMs ?? 1000,
  });
  const res = r?.result ?? {};
  return { url, markdown: clip(res.markdown_content, 12000), retrieveId: r?.retrieve_id, credits: CREDITS.scrape };
}

/** Scrape + LLM extraction into a JSON shape. 10 credits. */
export async function extractFromUrl(url: string, schema: Record<string, unknown>, prompt?: string) {
  if (MOCK) return { url, data: Object.fromEntries(Object.keys(schema.properties ?? schema).map((k) => [k, `mock ${k}`])), credits: 0 };
  const r = await olo<any>('/scrapes', {
    url_to_scrape: url,
    formats: ['json'],
    llm_extract: { schema, ...(prompt ? { prompt } : {}) },
  });
  return { url, data: parseJsonContent(r?.result?.json_content), credits: CREDITS.scrapeLlmExtract };
}

/** List URLs on a site, ranked by a query. 1 credit (+1 per 1k URLs). */
export async function mapSite(url: string, query?: string, topN = 20) {
  if (MOCK) return { urls: ['/pricing', '/about', '/careers', '/blog'].map((p) => new URL(p, url).toString()), credits: 0 };
  const body: Record<string, unknown> = { url };
  if (query) { body.search_query = query; body.top_n = topN; }
  const r = await olo<any>('/maps', body);
  const urls: string[] = (r?.urls ?? []).slice(0, topN);
  return { urls, credits: CREDITS.map };
}

/** Cited answer to a factual question, optionally filling a JSON shape. 20 credits. */
export async function quickAnswer(task: string, shape?: Record<string, string>) {
  if (MOCK) return { answer: `Mock answer to: ${task}`, sources: ['https://example.com'], credits: 0 };
  const body: Record<string, unknown> = { task };
  if (shape) body.json_format = shape; // e.g. {"ceo": "", "founded": ""}; NOT_FOUND = unknown
  const r = await olo<any>('/answers', body);
  const res = r?.result ?? {};
  return { answer: parseJsonContent(res.json_content), sources: res.sources ?? [], credits: CREDITS.answer };
}

// ---------- Async jobs (use only when the problem needs breadth) ----------

/** Crawl a site and wait for it. 1 credit per page. Polls; takes ~seconds to minutes. */
export async function crawlSite(startUrl: string, maxPages = 10, includeUrls?: string[]) {
  const job = await olo<any>('/crawls', { start_url: startUrl, max_pages: maxPages, ...(includeUrls ? { include_urls: includeUrls } : {}) }, { cache: false });
  const id = job.id;
  for (let i = 0; i < 60; i++) {
    const s = await olo<any>(`/crawls/${id}`, undefined, { cache: false });
    if (s.status === 'completed') break;
    await new Promise((r) => setTimeout(r, 5000));
  }
  const pages = await olo<any>(`/crawls/${id}/pages`, undefined, { cache: false });
  return pages; // each page has retrieve_id -> use retrieveContent()
}

/** Free: re-read stored content by retrieve_id. */
export async function retrieveContent(retrieveId: string) {
  return olo<any>(`/retrieve?retrieve_id=${encodeURIComponent(retrieveId)}&formats=markdown`);
}

/** Check remaining credits. */
export async function creditsInfo() {
  return olo<any>('/user/credits/info', undefined, { cache: false });
}

// ---------- Mock data ----------
function mockSearch(query: string, limit: number) {
  const hits: SearchHit[] = Array.from({ length: Math.min(limit, 3) }, (_, i) => ({
    url: `https://example.com/result-${i + 1}`,
    title: `Mock result ${i + 1} for "${query}"`,
    description: 'Placeholder from OLOSTEP_MOCK=1',
    content: `Mock markdown content ${i + 1} about ${query}.`,
  }));
  return { hits, credits: 0 };
}
