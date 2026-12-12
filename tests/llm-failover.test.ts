import { afterEach, describe, expect, it, vi } from 'vitest';

const ok = (text: string) => new Response(JSON.stringify({ choices: [{ message: { content: text } }], usage: { prompt_tokens: 3, completion_tokens: 2 } }), { status: 200 });

async function llmWith(fetchImpl: (url: string) => Response | Promise<Response>) {
  vi.resetModules();
  vi.stubEnv('LLM_PROVIDER', 'groq');
  vi.stubEnv('GROQ_API_KEY', 'gsk_test_key_long_enough_123');
  vi.stubEnv('OPENAI_API_KEY', 'sk-test-key-long-enough-1234567');
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  vi.stubEnv('LLM_TRIES', '1');
  vi.stubEnv('LLM_RETRY_BASE_MS', '1');
  const fetchMock = vi.fn((url: string) => fetchImpl(url));
  vi.stubGlobal('fetch', fetchMock);
  const mod = await import('../lib/llm');
  mod.resetCircuits();
  return { ...mod, fetchMock, llm: mod.getLLM('main')! };
}

const req = { system: 's', messages: [{ role: 'user' as const, content: 'hi' }] };

describe('LLM failover', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it('falls over to the next provider when the primary is down, then skips it while the circuit is open', async () => {
    const { llm, fetchMock } = await llmWith((url) => (url.includes('groq') ? new Response('down', { status: 503 }) : ok('from openai')));
    expect((await llm.chat(req)).text).toBe('from openai');
    expect((await llm.chat(req)).text).toBe('from openai');
    const groqCalls = fetchMock.mock.calls.filter(([u]) => String(u).includes('groq')).length;
    expect(groqCalls).toBe(1); // second call skipped Groq: circuit open
  });

  it('a 429 on one Groq model does not block another Groq model', async () => {
    const { getLLM, fetchMock } = await llmWith(async (url) => url);
    fetchMock.mockImplementation(async (_url: string, init?: any) => (String(init?.body ?? '').includes('gpt-oss-120b') ? new Response('Rate limit reached: tokens per day (TPD)', { status: 429 }) : ok('from the other model')) as any);
    vi.stubEnv('OPENAI_API_KEY', '');
    const main = getLLM('main')!, judge = getLLM('judge')!;
    expect(main.model).not.toBe(judge.model);
    await expect(main.chat(req)).rejects.toThrow();
    expect((await judge.chat(req)).text).toBe('from the other model');
  });

  it('does not fail over on a bad request (the request is the problem)', async () => {
    const { llm, fetchMock } = await llmWith((url) => (url.includes('groq') ? new Response('bad', { status: 400 }) : ok('x')));
    await expect(llm.chat(req)).rejects.toThrow(/400/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('throws LLMUnavailableError when every provider is down', async () => {
    const { llm, LLMUnavailableError } = await llmWith(() => { throw new TypeError('fetch failed'); });
    await expect(llm.chat(req)).rejects.toBeInstanceOf(LLMUnavailableError);
  });

  it('classifies outages vs bad requests', async () => {
    const { isUnavailable } = await llmWith(() => ok(''));
    expect(isUnavailable({ status: 503 })).toBe(true);
    expect(isUnavailable({ status: 429 })).toBe(true);
    expect(isUnavailable({ status: 401 })).toBe(true);
    expect(isUnavailable({ status: 413 })).toBe(false);
    expect(isUnavailable(new Error('Groq: timeout after 120000 ms'))).toBe(true);
    expect(isUnavailable(new Error('json_validate_failed'))).toBe(false);
  });
});
