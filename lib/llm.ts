// LLM provider adapter. One small interface, two kinds of backend:
//   groq   -> Groq (OpenAI-compatible Chat Completions)  <- the default for this project
//   claude -> Anthropic Messages API (official SDK)
//   openai -> any other OpenAI-compatible endpoint (OPENAI_API_KEY + optional LLM_BASE_URL)
// Pick one with LLM_PROVIDER; otherwise the first provider with a key wins.
// With no key at all, providerName() returns null and the app runs Olostep-only.
import Anthropic from '@anthropic-ai/sdk';
import { recordSpan } from './telemetry';

export type ProviderName = 'groq' | 'claude' | 'openai' | 'openrouter';

export type ToolDef = { name: string; description: string; parameters: Record<string, unknown> };
export type ToolCall = { id: string; name: string; input: Record<string, any> };

/** Provider-neutral conversation. `raw` keeps a provider's own assistant turn so it can be echoed back exactly. */
export type ChatMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; text: string; toolCalls: ToolCall[]; raw?: unknown }
  | { role: 'tool'; results: { id: string; name: string; content: string; isError?: boolean }[] };

export type ChatRequest = {
  system: string;
  messages: ChatMessage[];
  tools?: ToolDef[];
  toolChoice?: 'auto' | 'none';
  maxTokens?: number;
  /** Ask for a JSON object back (no tools). Adapters do their best: OpenAI-compatible APIs use response_format. */
  json?: boolean;
  /** On a per-minute rate limit (429), fail at once instead of waiting it out. Set by the failover chain
   *  for every link that has a backup after it, so a call moves to the next model instead of sleeping. */
  failFastOn429?: boolean;
};

export type ChatResponse = {
  text: string;
  toolCalls: ToolCall[];
  thinking?: string;
  refused?: boolean;
  /** Assistant turn to append to the conversation for the next request. */
  message: Extract<ChatMessage, { role: 'assistant' }>;
};

export interface LLM {
  provider: ProviderName;
  model: string;
  /** Rough budget (characters) for source text in one request. Groq's free tier caps a request at ~8k tokens. */
  contextChars: number;
  chat(req: ChatRequest): Promise<ChatResponse>;
}

// ---------- Provider selection ----------

const PROVIDERS: Record<ProviderName, { keyVar: string; baseUrl?: string; defaultModel: string; contextChars: number }> = {
  claude: { keyVar: 'ANTHROPIC_API_KEY', defaultModel: 'claude-opus-5-5', contextChars: 80000 },
  groq: { keyVar: 'GROQ_API_KEY', baseUrl: 'https://api.groq.com/openai/v1', defaultModel: 'openai/gpt-oss-120b', contextChars: 13000 },
  openai: { keyVar: 'OPENAI_API_KEY', baseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-5', contextChars: 60000 },
  // Another account's quota for when Groq's free daily tokens run out; same open model, paid per token.
  openrouter: { keyVar: 'OPENROUTER_API_KEY', baseUrl: 'https://openrouter.ai/api/v1', defaultModel: 'openai/gpt-oss-120b', contextChars: 40000 },
};
const ORDER: ProviderName[] = ['groq', 'claude', 'openai', 'openrouter'];

const ALIASES: Record<string, ProviderName> = {
  claude: 'claude', anthropic: 'claude',
  groq: 'groq',
  openai: 'openai', 'openai-compatible': 'openai',
  openrouter: 'openrouter',
};

type Env = Record<string, string | undefined>;

function hasKey(p: ProviderName, env: Env = process.env): boolean {
  const k = env[PROVIDERS[p].keyVar]?.trim() ?? '';
  if (!k || k.includes('...')) return false; // empty or the .env.example placeholder
  if (p === 'claude') return k.startsWith('sk-ant-') && k.length > 40;
  return k.length > 20;
}

/**
 * Which LLM to use, or null for Olostep-only mode.
 * LLM_PROVIDER=groq|claude|openai|none forces one (AGENT_MODE=olostep also means none).
 * Otherwise: the first of groq, claude, openai, openrouter that has a real key.
 */
export function providerName(env: Env = process.env): ProviderName | null {
  if (env.AGENT_MODE === 'olostep') return null;
  const forced = (env.LLM_PROVIDER ?? (env.AGENT_MODE === 'claude' ? 'claude' : '')).trim().toLowerCase();
  if (forced === 'none' || forced === 'olostep') return null;
  if (forced) {
    const p = ALIASES[forced];
    if (!p) throw new Error(`Unknown LLM_PROVIDER "${forced}". Use groq, claude, openai, openrouter or none.`);
    return hasKey(p, env) ? p : null;
  }
  return ORDER.find((p) => hasKey(p, env)) ?? null;
}

// Worker models for small extraction steps. On Groq each model has its own tokens-per-minute budget,
// so spreading worker calls over other models keeps the main model free for the big synthesis steps.
const WORKERS: Partial<Record<ProviderName, string[]>> = {
  groq: ['openai/gpt-oss-20b', 'qwen/qwen3.8-27b'],
  claude: ['claude-haiku-5-5'],
};

/**
 * The configured LLM, or null for Olostep-only mode.
 * tier 'worker' returns a cheaper model for extraction steps (LLM_WORKER_MODELS, comma-separated, overrides);
 * pass a different `slot` to rotate between worker models.
 */
/**
 * main: reasoning steps (gap analysis, plans, report writing).
 * worker: extraction steps, rotated across models by slot to spread per-model rate limits.
 * judge: evaluation only; defaults to the last worker model, a different model family from the writer
 *        on Groq (qwen judging gpt-oss), to reduce self-preference bias. Override with LLM_JUDGE_MODEL.
 */
export type Tier = 'main' | 'worker' | 'judge';

export function getLLM(tier: Tier = 'main', slot = 0): LLM | null {
  const p = providerName();
  if (!p) return null;
  const primary = buildLLM(p, tier, slot, true);
  if (process.env.LLM_FAILOVER === 'off') return new FailoverLLM([primary]);
  // Backups: first the provider's other models (rate limits are per model, so a model out of daily
  // tokens doesn't mean the provider is down), then every other provider that has a key.
  const siblings = [...new Set([buildLLM(p, 'main', 0, true).model, ...[0, 1, 2].map((s) => buildLLM(p, 'worker', s, true).model)])]
    .filter((m) => m !== primary.model)
    .map((m) => withModel(primary, m));
  const backups = ORDER.filter((b) => b !== p && hasKey(b)).map((b) => buildLLM(b, tier, slot, false));
  return new FailoverLLM([primary, ...siblings, ...backups]);
}

/** The same provider and settings with another model. */
function withModel(l: LLM, model: string): LLM {
  if (l instanceof ClaudeLLM) return new ClaudeLLM(model, l.contextChars);
  const o = l as OpenAICompatLLM;
  return new OpenAICompatLLM(o.provider, model, o.baseUrl, o.apiKey, o.contextChars);
}

/** One provider's model for a tier. Env overrides (LLM_MODEL, LLM_WORKER_MODELS, LLM_BASE_URL...) apply to the primary only. */
function buildLLM(p: ProviderName, tier: Tier, slot: number, isPrimary: boolean): LLM {
  const cfg = PROVIDERS[p];
  const env = (k: string) => (isPrimary ? process.env[k]?.trim() : undefined);
  const workers = (env('LLM_WORKER_MODELS')?.split(',').map((m) => m.trim()).filter(Boolean) ?? WORKERS[p]) ?? [];
  const main = env('LLM_MODEL') || (p === 'claude' ? env('ANTHROPIC_MODEL') : undefined) || cfg.defaultModel;
  const model =
    tier === 'worker' && workers.length ? workers[slot % workers.length]
    : tier === 'judge' ? env('LLM_JUDGE_MODEL') || workers.at(-1) || main
    : main;
  const contextChars = Number(env('LLM_CONTEXT_CHARS')) || cfg.contextChars;
  if (p === 'claude') return new ClaudeLLM(model, contextChars);
  const baseUrl = (env('LLM_BASE_URL') || cfg.baseUrl)!.replace(/\/$/, '');
  return new OpenAICompatLLM(p, model, baseUrl, process.env[cfg.keyVar]!.trim(), contextChars);
}

// ---------- Failover + circuit breaker ----------

/** Every configured LLM provider is unavailable. Callers fall back to Olostep (see lib/strategy.ts). */
export class LLMUnavailableError extends Error {
  constructor(public causes: string[]) {
    // The causes carry provider bodies (account ids, quotas): server logs only, never the message a user may see.
    super('No analysis provider available');
    console.error('[llm] every provider failed:', causes.join(' | '));
  }
}

/** Provider outage (as opposed to a bad request): 5xx, exhausted 429s, auth failures, timeouts, network errors. */
export function isUnavailable(e: any): boolean {
  const status = Number(e?.status);
  if (status >= 500 || status === 429 || status === 401 || status === 403) return true;
  if (status >= 400) return false; // 400/404/413/422: the request is the problem; another provider won't help
  return /timeout|timed out|fetch failed|network|ECONN|ENOTFOUND|EAI_AGAIN|socket|Connection error/i.test(String(e?.message ?? e?.name ?? ''));
}

const CIRCUIT_MS = Number(process.env.LLM_CIRCUIT_MS ?? 60000);
// Provider -> time until which it is considered down. Shared by every LLM instance in the process,
// so after one outage the other parallel calls skip that provider instead of each waiting out retries.
const downUntil = new Map<string, number>(); // key: provider, or provider:model for a per-model rate limit

/** Test hook. */
export function resetCircuits() { downUntil.clear(); }

class FailoverLLM implements LLM {
  constructor(private chain: LLM[]) {}
  get provider() { return this.chain[0].provider; }
  get model() { return this.chain[0].model; }
  /** The smallest budget in the chain, so a prompt built for the primary also fits any backup. */
  get contextChars() { return Math.min(...this.chain.map((l) => l.contextChars)); }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const causes: string[] = [];
    const isDown = (l: LLM) => Math.max(downUntil.get(l.provider) ?? 0, downUntil.get(`${l.provider}:${l.model}`) ?? 0) > Date.now();
    for (const [i, llm] of this.chain.entries()) {
      const key = `${llm.provider}:${llm.model}`;
      if (isDown(llm)) { causes.push(`${key}: circuit open`); continue; }
      // Only the last model still up waits out a 429; the others hand over to the next model at once.
      const hasBackup = this.chain.slice(i + 1).some((l) => !isDown(l));
      try {
        const res = await llm.chat(hasBackup ? { ...req, failFastOn429: true } : req);
        downUntil.delete(llm.provider);
        return res;
      } catch (e: any) {
        if (!isUnavailable(e)) throw e;
        // A 429 is that model's quota: try the provider's other models. Anything else: the provider is down.
        downUntil.set(Number(e?.status) === 429 ? key : llm.provider, Date.now() + CIRCUIT_MS);
        causes.push(`${llm.provider}: ${String(e?.message ?? e).slice(0, 400)}`);
      }
    }
    throw new LLMUnavailableError(causes);
  }
}

export function providerLabel(p: ProviderName | null): string {
  return p === 'claude' ? 'Claude' : p === 'groq' ? 'Groq' : p === 'openai' ? 'OpenAI-compatible LLM' : p === 'openrouter' ? 'OpenRouter' : 'Olostep only';
}

const TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS ?? 120000);
const RETRY_BASE_MS = Number(process.env.LLM_RETRY_BASE_MS ?? 1000);
const MAX_429_WAITS = Number(process.env.LLM_MAX_429_WAITS ?? 2);

// ---------- Claude (Anthropic SDK) ----------

type AMsg = Anthropic.Beta.Messages.BetaMessageParam;

class ClaudeLLM implements LLM {
  provider = 'claude' as const;
  private client = new Anthropic(); // reads ANTHROPIC_API_KEY
  private effort = (process.env.AGENT_EFFORT ?? 'medium') as 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  constructor(public model: string, public contextChars: number) {}

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const messages: AMsg[] = req.messages.map((m): AMsg => {
      if (m.role === 'user') return { role: 'user', content: m.content };
      if (m.role === 'assistant') {
        if (m.raw) return { role: 'assistant', content: m.raw as any }; // echo thinking blocks unchanged
        const content: any[] = [];
        if (m.text) content.push({ type: 'text', text: m.text });
        for (const t of m.toolCalls) content.push({ type: 'tool_use', id: t.id, name: t.name, input: t.input });
        return { role: 'assistant', content };
      }
      return {
        role: 'user',
        content: m.results.map((r) => ({ type: 'tool_result' as const, tool_use_id: r.id, content: r.content, is_error: !!r.isError })),
      };
    });

    const system = req.json ? `${req.system}\n\nReply with one JSON object only, no prose and no code fences.` : req.system;
    const t0 = Date.now();
    const response = await this.client.beta.messages.create({
      model: this.model,
      max_tokens: req.maxTokens ?? 16000,
      system,
      ...(req.tools?.length
        ? {
            tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters as any })),
            tool_choice: { type: req.toolChoice ?? 'auto' } as any,
          }
        : {}),
      thinking: { type: 'adaptive', display: 'summarized' },
      output_config: { effort: this.effort },
      // If a safety classifier declines, the API re-runs the turn on a fallback model.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages,
    } as any, { timeout: TIMEOUT_MS }).catch((e: any) => {
      recordSpan({ kind: 'llm', provider: 'claude', model: this.model, inTokens: 0, outTokens: 0, ms: Date.now() - t0, retries: 0, ok: false, json: !!req.json, error: String(e?.message ?? e).slice(0, 200) });
      throw e;
    });
    const u = (response as any).usage ?? {};
    recordSpan({ kind: 'llm', provider: 'claude', model: this.model, inTokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), outTokens: u.output_tokens ?? 0, ms: Date.now() - t0, retries: 0, ok: true, json: !!req.json });

    const blocks = response.content as any[];
    const text = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    const thinking = blocks.filter((b) => b.type === 'thinking' && b.thinking).map((b) => b.thinking).join('\n').trim();
    const toolCalls: ToolCall[] = blocks.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, input: b.input ?? {} }));
    return {
      text,
      toolCalls,
      thinking: thinking || undefined,
      refused: response.stop_reason === 'refusal',
      message: { role: 'assistant', text, toolCalls, raw: response.content },
    };
  }
}

// ---------- OpenAI-compatible (Groq, OpenAI, ...) ----------

class OpenAICompatLLM implements LLM {
  constructor(public provider: ProviderName, public model: string, readonly baseUrl: string, readonly apiKey: string, public contextChars: number) {}

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const messages: any[] = [{ role: 'system', content: req.system }];
    for (const m of req.messages) {
      if (m.role === 'user') messages.push({ role: 'user', content: m.content });
      else if (m.role === 'assistant') {
        messages.push({
          role: 'assistant',
          content: m.text || null,
          ...(m.toolCalls.length
            ? { tool_calls: m.toolCalls.map((t) => ({ id: t.id, type: 'function', function: { name: t.name, arguments: JSON.stringify(t.input) } })) }
            : {}),
        });
      } else {
        for (const r of m.results) messages.push({ role: 'tool', tool_call_id: r.id, content: r.isError ? `ERROR: ${r.content}` : r.content });
      }
    }

    const body: Record<string, unknown> = {
      model: this.model,
      messages,
      max_tokens: req.maxTokens ?? 8000,
    };
    if (req.tools?.length) {
      body.tools = req.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
      body.tool_choice = req.toolChoice ?? 'auto';
    }
    if (req.json) body.response_format = { type: 'json_object' };

    const t0 = Date.now();
    let j: any, retries = 0;
    try {
      ({ j, retries } = await this.post(body, req.failFastOn429));
    } catch (e: any) {
      recordSpan({ kind: 'llm', provider: this.provider, model: this.model, inTokens: 0, outTokens: 0, ms: Date.now() - t0, retries: e?.retries ?? 0, ok: false, json: !!req.json, error: String(e?.message ?? e).slice(0, 200) });
      throw e;
    }
    recordSpan({ kind: 'llm', provider: this.provider, model: this.model, inTokens: j?.usage?.prompt_tokens ?? 0, outTokens: j?.usage?.completion_tokens ?? 0, ms: Date.now() - t0, retries, ok: true, json: !!req.json });
    const choice = j?.choices?.[0] ?? {};
    const msg = choice.message ?? {};
    const toolCalls: ToolCall[] = (msg.tool_calls ?? []).map((tc: any, i: number) => ({
      id: tc.id ?? `call_${i}`,
      name: tc.function?.name,
      input: safeJson(tc.function?.arguments),
    }));
    // Some open models put their reasoning inline as <think>...</think>; keep it out of the answer.
    const raw = String(msg.content ?? '');
    const inlineThink = raw.match(/<think>([\s\S]*?)<\/think>/)?.[1];
    const text = raw.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    const thinking = typeof msg.reasoning === 'string' ? msg.reasoning : typeof msg.reasoning_content === 'string' ? msg.reasoning_content : inlineThink?.trim();
    return { text, toolCalls, thinking, refused: !!msg.refusal, message: { role: 'assistant', text, toolCalls } };
  }

  private async post(body: Record<string, unknown>, failFastOn429 = false, tries = Number(process.env.LLM_TRIES ?? 6)): Promise<{ j: any; retries: number }> {
    let waits429 = 0;
    for (let i = 0; ; i++) {
      let res: Response;
      try {
        res = await fetch(`${this.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (e: any) {
        if (i >= tries - 1) throw Object.assign(new Error(`${providerLabel(this.provider)}: ${e?.name === 'TimeoutError' ? `timeout after ${TIMEOUT_MS} ms` : e?.message ?? e}`), { retries: i });
        await new Promise((r) => setTimeout(r, RETRY_BASE_MS * 2 ** i));
        continue;
      }
      if (res.ok) return { j: await res.json(), retries: i };
      const text = await res.text();
      // 429 = per-minute token limit on Groq's free tier; a per-day limit won't lift by waiting, so fail fast.
      // Waiting out a 429 more than twice burns the run's time limit (a 5-minute route) for little: give up after 2.
      const retryable = (res.status === 429 && !failFastOn429 && waits429++ < MAX_429_WAITS && !/per day|TPD|RPD/i.test(text)) || res.status >= 500;
      if (!retryable || i >= tries - 1) {
        // The body can name the account (org id) and its quota: log it, keep only the status and error code in the message.
        console.warn(`[llm] ${this.provider}:${this.model} ${res.status}: ${text.slice(0, 600)}`);
        const code = String(safeJson(text)?.error?.code ?? '').replace(/[^\w.-]/g, '').slice(0, 40);
        throw Object.assign(new Error(`${providerLabel(this.provider)} ${res.status}${code ? ` (${code})` : ''}`), { retries: i, status: res.status });
      }
      const wait = Number(res.headers.get('retry-after')) * 1000 || RETRY_BASE_MS * 2 ** i;
      await new Promise((r) => setTimeout(r, Math.min(wait, 30000)));
    }
  }
}

function safeJson(s: unknown): Record<string, any> {
  if (s && typeof s === 'object') return s as Record<string, any>;
  try { return JSON.parse(String(s ?? '{}')) ?? {}; } catch { return {}; }
}

/** Parse a JSON object out of model text (tolerates code fences and leading prose). */
export function parseJsonObject(text: string): any {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(t); } catch {}
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch {} }
  return null;
}
