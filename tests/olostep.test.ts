import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The client reads env at import time, so import it fresh per test.
async function client() {
  vi.resetModules();
  vi.stubEnv('OLOSTEP_API_KEY', 'test-key');
  vi.stubEnv('OLOSTEP_MOCK', '0');
  const o = await import('../lib/olostep');
  const t = await import('../lib/telemetry');
  return { ...o, ...t };
}

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

describe('estimateCredits', () => {
  it('matches the Olostep price list', async () => {
    const { estimateCredits, actualCredits } = await client();
    expect(estimateCredits('/scrapes', { formats: ['markdown'] })).toBe(1);
    expect(estimateCredits('/scrapes', { llm_extract: {} })).toBe(10);
    expect(estimateCredits('/searches', { limit: 5 })).toBe(15);
    expect(estimateCredits('/searches', { limit: 5, scrape_options: {} })).toBe(20);
    expect(actualCredits('/searches', { limit: 5, scrape_options: {} }, { result: { links: [1, 2] } })).toBe(17);
    expect(estimateCredits('/answers', {})).toBe(20);
    expect(estimateCredits('/maps', {})).toBe(1);
  });
});

describe('olo', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock); });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('caches identical calls and records cache hits at 0 credits', async () => {
    const { olo, Run } = await client();
    fetchMock.mockResolvedValue(ok({ result: { markdown_content: 'hi' } }));
    const run = new Run('test', 'x', 100);
    await run.step('s', async () => {
      await olo('/scrapes', { url_to_scrape: 'https://a.com' });
      await olo('/scrapes', { url_to_scrape: 'https://a.com' });
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const r = run.report();
    expect([r.credits, r.olostepCalls, r.cachedCalls]).toEqual([1, 2, 1]);
  });

  it('shares one request between identical calls in flight', async () => {
    const { olo } = await client();
    fetchMock.mockImplementation(() => new Promise((r) => setTimeout(() => r(ok({ urls: [] })), 20)));
    await Promise.all([olo('/maps', { url: 'https://b.com' }), olo('/maps', { url: 'https://b.com' })]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries 429 and 5xx, not 4xx', async () => {
    const { olo, OlostepError } = await client();
    fetchMock.mockResolvedValueOnce(new Response('busy', { status: 429 })).mockResolvedValueOnce(ok({ ok: 1 }));
    await expect(olo('/maps', { url: 'https://c.com' })).resolves.toEqual({ ok: 1 });
    fetchMock.mockResolvedValueOnce(new Response('bad', { status: 400 }));
    await expect(olo('/maps', { url: 'https://d.com' })).rejects.toBeInstanceOf(OlostepError);
  }, 10000);

  it('does not retry a site map that timed out (a slow site stays slow), but does retry a 5xx', async () => {
    vi.stubEnv('OLOSTEP_MAP_TIMEOUT_MS', '30');
    const { mapSite, OlostepError } = await client();
    fetchMock.mockImplementation((_u: string, init: RequestInit) => new Promise((_r, rej) => {
      init.signal?.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'TimeoutError' })));
    }));
    await expect(mapSite('https://slow.example')).rejects.toBeInstanceOf(OlostepError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(new Response('busy', { status: 503 })).mockResolvedValueOnce(ok({ urls: ['https://x.example/pricing'] }));
    await expect(mapSite('https://x.example')).resolves.toMatchObject({ urls: ['https://x.example/pricing'] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  }, 10000);

  it('refuses a call that would exceed the run budget, before sending it', async () => {
    const { olo, Run, BudgetExceeded } = await client();
    const run = new Run('test', 'x', 10);
    await expect(run.step('s', () => olo('/answers', { task: 'q' }))).rejects.toBeInstanceOf(BudgetExceeded);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('expires cache entries and drops the oldest past the size cap', async () => {
    vi.stubEnv('OLOSTEP_CACHE_MAX', '2');
    vi.stubEnv('OLOSTEP_CACHE_TTL_MS', '20');
    const { olo, cacheSize } = await client();
    fetchMock.mockImplementation(async () => ok({ result: {} }));
    for (const u of ['a', 'b', 'c']) await olo('/scrapes', { url_to_scrape: `https://${u}.com` });
    expect(cacheSize()).toBe(2);
    await olo('/scrapes', { url_to_scrape: 'https://c.com' }); // cached
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await new Promise((r) => setTimeout(r, 30));
    await olo('/scrapes', { url_to_scrape: 'https://c.com' }); // expired: fetched again
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});

describe('olo cache bounds', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock); });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });

  it('re-fetches after the TTL and evicts the oldest entry past the size cap', async () => {
    vi.stubEnv('OLOSTEP_CACHE_TTL_MS', '1000');
    vi.stubEnv('OLOSTEP_CACHE_MAX', '2');
    const { olo } = await client();
    fetchMock.mockImplementation(async () => ok({ result: { markdown_content: 'hi' } }));
    vi.useFakeTimers({ toFake: ['Date'] });
    await olo('/scrapes', { url_to_scrape: 'https://a.com' });
    await olo('/scrapes', { url_to_scrape: 'https://a.com' });
    expect(fetchMock).toHaveBeenCalledTimes(1); // cached
    vi.setSystemTime(Date.now() + 1500);
    await olo('/scrapes', { url_to_scrape: 'https://a.com' });
    expect(fetchMock).toHaveBeenCalledTimes(2); // expired
    await olo('/scrapes', { url_to_scrape: 'https://b.com' });
    await olo('/scrapes', { url_to_scrape: 'https://c.com' }); // a.com is now the oldest of 3: evicted
    await olo('/scrapes', { url_to_scrape: 'https://a.com' });
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });
});
