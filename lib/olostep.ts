// Thin Olostep REST client: retries, in-memory cache, credit tally, mock mode.
// Server-only. Never import this from a client component.
// Docs: https://docs.olostep.com  ·  Base: https://api.olostep.com/v1

import { current, recordSpan } from './telemetry';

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
// Saves credits when you re-run the same demo. Entries expire after OLOSTEP_CACHE_TTL_MS (default 24 h, so a
// competitor's prices are re-read daily) and the oldest are dropped past OLOSTEP_CACHE_MAX, so a long-running
// server doesn't grow without bound.
// ponytail: per process and FIFO eviction; move to Redis/Mongo if instances should share it.
const CACHE_TTL_MS = Number(process.env.OLOSTEP_CACHE_TTL_MS ?? 24 * 3_600_000);
const CACHE_MAX = Number(process.env.OLOSTEP_CACHE_MAX ?? 2000);
const cache = new Map<string, { v: unknown; exp: number }>();
function cacheGet(key: string): { v: unknown } | undefined {
  const e = cache.get(key);
  if (e && e.exp <= Date.now()) { cache.delete(key); return undefined; }
  return e;
}
function cacheSet(key: string, v: unknown) {
  cache.delete(key);
  cache.set(key, { v, exp: Date.now() + CACHE_TTL_MS });
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
}
/** Test hook. */
export const cacheSize = () => cache.size;
// Identical calls already in flight share one request (parallel agents often ask for the same page).
const inflight = new Map<string, Promise<unknown>>();
const TIMEOUT_MS = Number(process.env.OLOSTEP_TIMEOUT_MS ?? 90000);
// Olostep maps a Shopify/Cloudflare store in 30-50 s (tehreerjewels.com: 31-47 s, plausible.io: 6 s), so 20 s failed every time.
const MAP_TIMEOUT_MS = Number(process.env.OLOSTEP_MAP_TIMEOUT_MS ?? 55000);

export class OlostepError extends Error {
  constructor(public status: number, public body: string) {
    super(`Olostep ${status}: ${body.slice(0, 300)}`);
  }
}

/** Upper-bound credit cost of a call, reserved against the run budget before it is sent. */
export function estimateCredits(path: string, body?: any): number {
  if (path.startsWith('/searches')) return CREDITS.search + (body?.scrape_options ? Number(body?.limit ?? 5) : 0);
  if (path.startsWith('/scrapes')) return body?.llm_extract ? CREDITS.scrapeLlmExtract : CREDITS.scrape;
  if (path.startsWith('/answers')) return CREDITS.answer;
  if (path.startsWith('/maps')) return CREDITS.map;
  if (path.startsWith('/crawls')) return Number(body?.max_pages ?? 10) * CREDITS.crawlPage;
  return 0;
}

/** Actual credit cost once the response is known (a search is charged per link it scraped). */
export function actualCredits(path: string, body: any, json: any): number {
  if (path.startsWith('/searches')) return CREDITS.search + (body?.scrape_options ? (json?.result?.links?.length ?? 0) : 0);
  return estimateCredits(path, body);
}

export async function olo<T = any>(path: string, body?: unknown, opts: { tries?: number; cache?: boolean; timeoutMs?: number; retryTimeout?: boolean } = {}): Promise<T> {
  const { tries = 3, cache: useCache = true, timeoutMs = TIMEOUT_MS, retryTimeout = true } = opts;
  const key = `${path}::${JSON.stringify(body ?? null)}`;
  const endpoint = path.split('?')[0];
  const hit = useCache ? cacheGet(key) : undefined;
  if (hit) {
    recordSpan({ kind: 'olostep', endpoint, credits: 0, cached: true, ms: 0, ok: true });
    return hit.v as T;
  }
  if (useCache && inflight.has(key)) {
    recordSpan({ kind: 'olostep', endpoint, credits: 0, cached: true, ms: 0, ok: true });
    return inflight.get(key) as Promise<T>;
  }

  const apiKey = process.env.OLOSTEP_API_KEY;
  if (!apiKey) throw new Error('OLOSTEP_API_KEY is not set (or set OLOSTEP_MOCK=1 to use fake data)');

  // Budget guardrail: reserve the worst-case cost against the current run's cap (throws BudgetExceeded).
  const release = current()?.run.reserve(estimateCredits(path, body)) ?? (() => {});
  const t0 = Date.now();
  const p = (async () => {
    for (let i = 0; ; i++) {
      let res: Response;
      try {
        res = await fetch(`${BASE}${path}`, {
          method: body ? 'POST' : 'GET',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (e: any) {
        // Timeouts and network errors are retryable (a timeout only if the caller allows it: a slow site stays slow).
        if (i >= tries - 1 || (e?.name === 'TimeoutError' && !retryTimeout)) throw new OlostepError(0, `${e?.name === 'TimeoutError' ? `timeout after ${timeoutMs} ms` : e?.message ?? e}`);
        await sleep(1000 * 2 ** i);
        continue;
      }
      if (res.ok) {
        const json = (await res.json()) as T;
        if (useCache) cacheSet(key, json);
        return json;
      }
      const text = await res.text();
      // 429 rate limit, 5xx and 504 scrape_poll_timeout are safe to retry
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || i >= tries - 1) throw new OlostepError(res.status, text);
      await sleep(1000 * 2 ** i);
    }
  })();
  if (useCache) inflight.set(key, p);
  try {
    const json = await p;
    recordSpan({ kind: 'olostep', endpoint, credits: actualCredits(path, body, json), cached: false, ms: Date.now() - t0, ok: true });
    return json;
  } catch (e: any) {
    // Failed calls are recorded at their estimated cost: Olostep may still charge for partial work.
    recordSpan({ kind: 'olostep', endpoint, credits: e instanceof OlostepError && e.status >= 400 && e.status < 500 ? 0 : estimateCredits(path, body), cached: false, ms: Date.now() - t0, ok: false, error: String(e?.message ?? e).slice(0, 200) });
    throw e;
  } finally {
    release();
    inflight.delete(key);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
  // A map only picks which pages to read (callers fall back to the home page and read it while the map runs), so it is
  // tried once on a timeout: at the default 90 s x 3 tries a slow /maps ate 273 s of a 5-minute run. 429/5xx still retry.
  const r = await olo<any>('/maps', body, { tries: 2, timeoutMs: MAP_TIMEOUT_MS, retryTimeout: false });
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
