// The tool loop's credit cap: worst-case costs are reserved before a turn's tool calls are sent.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatRequest, ChatResponse, LLM } from '../lib/llm';

/** Turn 1: the model asks for the given tool calls. Turn 2: it answers. */
function fakeLLM(calls: { name: string; input: Record<string, unknown> }[]): LLM {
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
    for await (const e of runAgent('goal', { llm: fakeLLM([search, search, search]), maxCredits: 45, maxSteps: 3 })) events.push(e);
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
