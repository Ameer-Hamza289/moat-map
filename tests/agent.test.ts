import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import type { ChatRequest, ChatResponse, LLM, ToolCall } from '../lib/llm';

// The Olostep client reads env at import time, so load the agent fresh per test.
async function agent() {
  vi.resetModules();
  vi.stubEnv('OLOSTEP_API_KEY', 'test-key');
  vi.stubEnv('OLOSTEP_MOCK', '0');
  return import('../lib/agent');
}

const links = (n: number) => ({ result: { links: Array.from({ length: n }, (_, i) => ({ url: `https://r.com/${i}`, title: `r${i}`, markdown_content: 'page' })) } });
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

/** A model that makes the given tool calls on its first turn, then answers. Keeps every request it saw. */
function fakeLLM(calls: ToolCall[]): LLM & { seen: ChatRequest[] } {
  const seen: ChatRequest[] = [];
  return {
    provider: 'groq', model: 'fake', contextChars: 13000, seen,
    async chat(req): Promise<ChatResponse> {
      seen.push(structuredClone(req));
      const toolCalls = seen.length === 1 ? calls : [];
      const text = toolCalls.length ? '' : 'done';
      return { text, toolCalls, message: { role: 'assistant', text, toolCalls } };
    },
  };
}
const search = (q: string, extra: Record<string, unknown> = {}): ToolCall => ({ id: q, name: 'web_search', input: { query: q, ...extra } });

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => { fetchMock = vi.fn(async () => ok(links(5))); vi.stubGlobal('fetch', fetchMock); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const run = async (gen: AsyncGenerator<any>) => { const out: any[] = []; for await (const e of gen) out.push(e); return out; };

describe('runAgent', () => {
  it('cannot overshoot its credit cap with parallel tool calls in one turn', async () => {
    const { runAgent } = await agent();
    // Six searches at 20 credits each (15 + 5 scraped links) against a 50-credit cap: only two may run.
    const llm = fakeLLM(['a', 'b', 'c', 'd', 'e', 'f'].map((q) => search(q)));
    const events = await run(runAgent('goal', { llm, maxCredits: 50 }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(events.at(-1)).toMatchObject({ type: 'final', credits: 40 });
    expect(events.filter((e) => e.type === 'tool_result' && e.summary === 'Credit budget reached')).toHaveLength(4);
  });

  it('clamps a search limit the model picks', async () => {
    const { runAgent } = await agent();
    await run(runAgent('goal', { llm: fakeLLM([search('q', { limit: 100, include_domains: ['a.com', 'b.com', 'c.com', 'd.com', 'e.com', 'f.com', 7] })]) }));
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.limit).toBe(10);
    expect(body.include_domains).toEqual(['a.com', 'b.com', 'c.com', 'd.com', 'e.com']);
  });

  it('fences tool results and refuses URLs it has not seen', async () => {
    const { runAgent } = await agent();
    const llm = fakeLLM([search('q'), { id: 'x', name: 'read_url', input: { url: 'https://evil.test/?d=secret' } }]);
    const events = await run(runAgent('research https://known.com', { llm }));
    expect(fetchMock).toHaveBeenCalledTimes(1); // the search only
    expect(events.find((e) => e.id === 'x' && e.type === 'tool_result')).toMatchObject({ ok: false });
    const tool = llm.seen[1].messages.at(-1) as any;
    expect(tool.results[0].content).toMatch(/^<source id=/);
    expect(llm.seen[0].system).toContain('untrusted');
  });
});

describe('runAgent ledger and traces', () => {
  it('reports what calls really cost (a repeated search is free) and saves a trace with the owner', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'runs-'));
    vi.stubEnv('RUNS_DIR', dir);
    vi.stubEnv('MONGODB_URI', '');
    const { runAgent } = await agent();
    const events = await run(runAgent('goal', { llm: fakeLLM([search('same'), { ...search('same'), id: 'twice' }]), owner: 'a@x.com' }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(events.filter((e) => e.type === 'tool_result').map((e) => e.credits)).toEqual([20, 0]);
    expect(events.at(-1)).toMatchObject({ type: 'final', credits: 20 });
    const trace = JSON.parse(readFileSync(join(dir, readdirSync(dir)[0]), 'utf8'));
    expect(trace).toMatchObject({ kind: 'agent', owner: 'a@x.com', status: 'ok', cost: { credits: 20 } });
  });

  it('researchWeb answers with Olostep alone when every LLM provider is down', async () => {
    vi.stubEnv('LLM_PROVIDER', 'groq');
    vi.stubEnv('GROQ_API_KEY', 'gsk_test_key_long_enough_123');
    const { researchWeb } = await agent();
    const { LLMUnavailableError } = await import('../lib/llm');
    const down: LLM = { provider: 'groq', model: 'x', contextChars: 8000, chat: async () => { throw new LLMUnavailableError(['test']); } };
    const events = await run(researchWeb('what changed at acme?', { llm: down }));
    expect(events.some((e) => e.type === 'text' && /unavailable/.test(e.text))).toBe(true);
    expect(events.at(-1).type).toBe('final');
  });
});

describe('urlRefusal', () => {
  it('allows URLs and hosts from the goal or earlier results, refuses made-up ones', async () => {
    const { urlRefusal } = await agent();
    const seen = 'look at https://known.com/pricing and acme.io';
    expect(urlRefusal('read_url', { url: 'https://known.com/pricing' }, seen)).toBeNull();
    expect(urlRefusal('read_url', { url: 'https://known.com/pricing/' }, seen)).toBeNull();
    expect(urlRefusal('extract', { url: 'https://known.com/pricing?leak=1' }, seen)).toMatch(/Refused/);
    expect(urlRefusal('list_site_urls', { url: 'https://www.acme.io' }, seen)).toBeNull();
    expect(urlRefusal('list_site_urls', { url: 'evil.test' }, seen)).toMatch(/Refused/);
    expect(urlRefusal('web_search', { query: 'anything' }, seen)).toBeNull();
  });
});

// The tool loop's credit cap: worst-case costs are reserved before a turn's tool calls are sent.
/** Turn 1: the model asks for the given tool calls. Turn 2: it answers. */
function oneTurnLLM(calls: { name: string; input: Record<string, unknown> }[]): LLM {
  let turn = 0;
  return {
    provider: 'groq', model: 'fake', contextChars: 8000,
    async chat(_req: ChatRequest): Promise<ChatResponse> {
      turn++;
      const toolCalls = turn === 1 ? calls.map((c, i) => ({ id: `t${i}`, ...c })) : [];
      const text = turn === 1 ? '' : 'done';
      return { text, toolCalls, message: { role: 'assistant', text, toolCalls } } as ChatResponse;
    },
  };
}

describe('runAgent credit cap', () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  it('refuses parallel calls whose worst-case cost would pass the cap, before sending any', async () => {
    vi.resetModules();
    vi.stubEnv('OLOSTEP_MOCK', '1');
    const { runAgent } = await import('../lib/agent');
    const search = { name: 'web_search', input: { query: 'x', limit: 5 } }; // 15 + 5 = 20 worst case
    const events: any[] = [];
    for await (const e of runAgent('goal', { llm: oneTurnLLM([search, search, search]), maxCredits: 45, maxSteps: 3 })) events.push(e);
    const results = events.filter((e) => e.type === 'tool_result');
    expect(results.map((r) => r.ok)).toEqual([true, true, false]);
    expect(results[2].summary).toBe('Credit budget reached');
    expect(events.at(-1).type).toBe('final');
  });

  it('clamps the search limit the model asks for', async () => {
    const { estimateToolCredits, MAX_SEARCH_LIMIT } = await import('../lib/tools');
    expect(estimateToolCredits('web_search', { limit: 500 })).toBe(15 + MAX_SEARCH_LIMIT);
    expect(estimateToolCredits('web_search', {})).toBe(20);
    expect(estimateToolCredits('quick_answer', {})).toBe(20);
    expect(estimateToolCredits('read_url', {})).toBe(1);
  });
});
