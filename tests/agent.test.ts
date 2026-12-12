import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
