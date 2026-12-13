import { afterEach, describe, expect, it, vi } from 'vitest';

const ok = (text: string) => new Response(JSON.stringify({ choices: [{ message: { content: text } }], usage: { prompt_tokens: 3, completion_tokens: 2 } }), { status: 200 });

async function llmWith(fetchImpl: (url: string, init?: any) => Response | Promise<Response>, tries = '1') {
  vi.resetModules();
  vi.stubEnv('LLM_PROVIDER', 'groq');
  vi.stubEnv('GROQ_API_KEY', 'gsk_test_key_long_enough_123');
  vi.stubEnv('OPENAI_API_KEY', 'sk-test-key-long-enough-1234567');
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  vi.stubEnv('LLM_TRIES', tries);
  vi.stubEnv('LLM_RETRY_BASE_MS', '1');
  const fetchMock = vi.fn((url: string, init?: any) => fetchImpl(url, init));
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

  it('does not fail over on a bad request (the request is the problem)', async () => {
    const { llm, fetchMock } = await llmWith((url) => (url.includes('groq') ? new Response('bad', { status: 400 }) : ok('x')));
    await expect(llm.chat(req)).rejects.toThrow(/400/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('throws LLMUnavailableError when every provider is down', async () => {
    const { llm, LLMUnavailableError } = await llmWith(() => { throw new TypeError('fetch failed'); });
    await expect(llm.chat(req)).rejects.toBeInstanceOf(LLMUnavailableError);
  });

  it('keeps provider bodies (account ids, quotas) out of the error a user can see', async () => {
    const body = '{"error":{"message":"Rate limit reached in organization `org_01secret` on tokens per day (TPD)","code":"rate_limit_exceeded"}}';
    const { llm } = await llmWith(() => new Response(body, { status: 429 }));
    const err = await llm.chat(req).catch((e) => e);
    expect(err.message).toBe('No analysis provider available');
    expect(JSON.stringify(err.causes)).not.toContain('org_01secret');
  });

  it('company research still writes a report when every provider is down', async () => {
    vi.stubEnv('OLOSTEP_MOCK', '1');
    await llmWith(() => new Response('{}', { status: 503 }));
    const { researchCompany } = await import('../lib/company');
    const events: any[] = [];
    for await (const e of researchCompany('https://mock-company-fallback.example')) events.push(e);
    expect(events.some((e) => e.type === 'error')).toBe(false);
    expect(events.at(-1).type).toBe('final');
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

  it('a model out of daily tokens fails fast and hands over to the same provider\'s other model', async () => {
    const daily = new Response('{"error":{"message":"Rate limit reached ... tokens per day (TPD): Limit 200000"}}', { status: 429 });
    const { llm, fetchMock } = await llmWith((url, init) => {
      const model = JSON.parse(init?.body ?? '{}').model;
      return url.includes('groq') && model === 'openai/gpt-oss-120b' ? daily.clone() : ok(`from ${model}`);
    }, '4');
    expect((await llm.chat(req)).text).toBe('from openai/gpt-oss-20b');
    const calls = fetchMock.mock.calls.map(([u, i]) => `${String(u).includes('groq') ? 'groq' : 'openai'}:${JSON.parse(i.body).model}`);
    expect(calls).toEqual(['groq:openai/gpt-oss-120b', 'groq:openai/gpt-oss-20b']); // no retries on a daily limit, no other provider
  });

  it('a per-minute 429 hands over to the next model at once; only the last model waits, and at most twice', async () => {
    const minute = () => new Response('{"error":{"message":"Rate limit reached ... tokens per minute (TPM)","code":"rate_limit_exceeded"}}', { status: 429 });
    const { llm, fetchMock } = await llmWith(() => minute(), '6');
    await expect(llm.chat(req)).rejects.toThrow('No analysis provider available');
    const calls = fetchMock.mock.calls.map(([u, i]) => `${String(u).includes('groq') ? 'groq' : 'openai'}:${JSON.parse(i.body).model}`);
    // Every Groq model had a backup after it: one try each, no sleeping. The OpenAI link is last: 1 try + 2 waits.
    expect(calls).toEqual([
      'groq:openai/gpt-oss-120b', 'groq:openai/gpt-oss-20b', 'groq:qwen/qwen3.8-27b',
      'openai:gpt-5', 'openai:gpt-5', 'openai:gpt-5',
    ]);
  });
});
