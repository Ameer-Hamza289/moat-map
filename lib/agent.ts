// The agent loop: any LLM from lib/llm.ts (Groq, Claude, OpenAI-compatible) + Olostep tools. Yields events the UI streams.
import { getLLM, LLMUnavailableError, providerLabel, providerName, type ChatMessage, type LLM } from './llm';
import { runPipeline } from './pipeline';
import { TOOLS, runTool, estimateToolCredits } from './tools';
import { SYSTEM_PROMPT, MAX_STEPS, MAX_CREDITS } from './config';
import { Run, BudgetExceeded, type Tally } from './telemetry';
import { fence, UNTRUSTED_POLICY } from './guard';

const URL_POLICY = 'Only open URLs that appear in the task or in an earlier tool result; to find a page on a site, use list_site_urls first.';

/**
 * Tools that fetch a URL may only fetch one the agent has seen (in the goal or a tool result), and list_site_urls
 * only a host it has seen. A page can't make the agent visit an address it made up, e.g. one carrying the brief
 * in its query string. Returns why a call is refused, or null.
 */
export function urlRefusal(name: string, input: Record<string, any>, seen: string): string | null {
  if (name !== 'read_url' && name !== 'extract' && name !== 'list_site_urls') return null;
  const url = typeof input?.url === 'string' ? input.url.trim() : '';
  if (!url) return null; // runTool reports the missing url
  if (name === 'list_site_urls') {
    let host = '';
    try { host = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, ''); } catch {}
    return host && seen.includes(host) ? null : `Refused: ${host || url} has not appeared in the task or any tool result.`;
  }
  return seen.includes(url) || seen.includes(url.replace(/\/$/, '')) ? null : `Refused: ${url} has not appeared in the task or any tool result. ${URL_POLICY}`;
}

export type AgentEvent =
  | { type: 'thinking'; text: string }
  | { type: 'text'; text: string }
  | { type: 'tool_call'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; id: string; name: string; summary: string; credits: number; ok: boolean }
  | { type: 'final'; text: string; sources: string[]; credits: number; steps: number; update?: import('./followup').PlanUpdate }
  | { type: 'error'; message: string }
  | { type: 'run'; runId: string } // strategy runs: the id to resume from
  // A strategy run paused for the user to confirm, edit or add competitors; resume it with { resume: runId, competitors }.
  | { type: 'competitors'; runId: string; list: { name: string; website: string; why?: string }[] }
  // Waiting in the shared run queue (lib/limits.ts): position 0 = starting now; reconnect = POST again with { ticket }.
  | { type: 'queued'; position: number; etaSec: number; reconnect?: boolean; ticket?: string };

export type AgentOptions = {
  llm?: LLM;
  system?: string;
  maxSteps?: number;
  maxCredits?: number;
  /** Olostep credits already spent by earlier stages of the same run (counts toward maxCredits). */
  creditsSpent?: number;
  /** Sources already gathered by earlier stages. */
  sources?: string[];
  /** Who asked (their email), for the saved trace. */
  owner?: string;
  /** Run inside a caller's run ledger (shares its cap, and the caller saves the trace). */
  run?: Run;
};

/**
 * The web research agent. Every Olostep call reserves its worst-case cost against a run ledger before it is sent
 * (lib/telemetry.ts), so parallel tool calls can't overshoot the cap. Its own runs are saved as traces (admin Runs).
 */
export async function* runAgent(goal: string, opts: AgentOptions = {}): AsyncGenerator<AgentEvent> {
  if (opts.run) return yield* agentLoop(goal, opts, opts.run);
  const run = new Run('agent', goal.slice(0, 200), Math.max(0, (opts.maxCredits ?? MAX_CREDITS) - (opts.creditsSpent ?? 0)));
  let status = 'aborted', error: string | undefined;
  try {
    for await (const e of agentLoop(goal, opts, run)) {
      if (e.type === 'final') status = 'ok';
      if (e.type === 'error') { status = 'failed'; error = e.message; }
      yield e;
    }
  } catch (e: any) {
    status = 'failed'; error = String(e?.message ?? e);
    throw e;
  } finally {
    await run.save({ owner: opts.owner, status, ...(error && { error }) });
  }
}

/**
 * Web research for a question: the agent when an LLM is configured, the Olostep-only pipeline otherwise, or when
 * every LLM provider is down (e.g. Groq out of daily tokens) so the question still gets an answer.
 */
export async function* researchWeb(goal: string, opts: AgentOptions = {}): AsyncGenerator<AgentEvent> {
  if (!providerName()) return yield* runPipeline(goal, opts.maxCredits);
  try {
    yield* runAgent(goal, opts);
  } catch (e) {
    if (!(e instanceof LLMUnavailableError)) throw e;
    yield { type: 'text', text: 'The analysis model is unavailable right now, so this answer is written from web search instead.' };
    yield* runPipeline(goal, opts.maxCredits);
  }
}

async function* agentLoop(goal: string, opts: AgentOptions, run: Run): AsyncGenerator<AgentEvent> {
  const llm = opts.llm ?? getLLM();
  if (!llm) throw new Error('No LLM key set. Add GROQ_API_KEY or ANTHROPIC_API_KEY, or run Olostep-only.');
  const maxSteps = opts.maxSteps ?? MAX_STEPS;
  const maxCredits = opts.maxCredits ?? MAX_CREDITS;
  const messages: ChatMessage[] = [{ role: 'user', content: goal }];
  const sources = new Set<string>(opts.sources ?? []);
  let credits = opts.creditsSpent ?? 0;
  const system = `${opts.system ?? SYSTEM_PROMPT}\n\n${UNTRUSTED_POLICY} ${URL_POLICY}`;
  let seen = goal; // text the agent has seen: URLs in it may be opened
  const toolChars = Math.max(1500, Math.floor(llm.contextChars / 6));

  for (let step = 1; step <= maxSteps; step++) {
    const lastStep = step === maxSteps;
    const ask = () => run.step('model', () =>
      llm.chat({
        system,
        messages,
        tools: TOOLS,
        // On the last allowed step, forbid tools so the agent must answer.
        toolChoice: lastStep ? 'none' : 'auto',
      }));
    let res;
    try {
      res = await ask();
    } catch (e: any) {
      // Request too large (Groq free tier: ~8k tokens per request): shrink earlier tool results and retry once.
      if (!/\b413\b|too large|context.length/i.test(String(e?.message))) throw e;
      for (const m of messages) if (m.role === 'tool') for (const r of m.results) r.content = r.content.slice(0, 700);
      res = await ask();
    }
    messages.push(res.message);

    if (res.thinking) yield { type: 'thinking', text: res.thinking };
    if (res.refused) {
      yield { type: 'error', message: `${providerLabel(llm.provider)} declined this request.` };
      return;
    }

    if (res.toolCalls.length === 0) {
      yield { type: 'final', text: res.text || '(no answer)', sources: [...sources], credits, steps: step };
      return;
    }
    if (res.text) yield { type: 'text', text: res.text };

    for (const t of res.toolCalls) yield { type: 'tool_call', id: t.id, name: t.name, input: t.input };

    // Reserve each call's worst-case cost before any is sent: a turn with several parallel searches could
    // otherwise overshoot the cap (and the user's daily quota) by up to ~25 credits per extra call.
    let planned = credits;
    const admitted = new Set(res.toolCalls.filter((t) => {
      const est = estimateToolCredits(t.name, t.input ?? {});
      if (planned + est > maxCredits) return false;
      planned += est;
      return true;
    }));
    // Run parallel tool calls concurrently; return all results together.
    const results = await Promise.all(
      res.toolCalls.map(async (t) => {
        if (!admitted.has(t)) {
          return { t, ok: false, summary: 'Credit budget reached', content: `Credit budget of ${maxCredits} reached. Do not call more tools; write the final answer now.`, credits: 0, raw: '' };
        }
        const refused = urlRefusal(t.name, t.input ?? {}, seen);
        if (refused) return { t, ok: false, summary: refused, content: refused, credits: 0, raw: '' };
        // The call's real cost from the ledger (a cached page is free), not the price list.
        const tally: Tally = { credits: 0 };
        try {
          return await run.step('tools', async () => {
            const out = await runTool(t.name, t.input ?? {});
            out.sources.forEach((s) => sources.add(s));
            // Keep tool results inside the model's request budget (matters on Groq's free tier).
            const raw = out.content.length > toolChars ? `${out.content.slice(0, toolChars)}\n…(truncated)` : out.content;
            // Web content is untrusted: fenced and filtered like the strategy agents' sources (lib/guard.ts).
            return { t, ok: true, summary: out.summary, content: fence(`${step}.${t.name}`, t.name, raw), credits: tally.credits, raw };
          }, tally);
        } catch (e: any) {
          if (e instanceof BudgetExceeded) {
            return { t, ok: false, summary: 'Credit budget reached', content: `Credit budget of ${maxCredits} reached. Do not call more tools; write the final answer now.`, credits: tally.credits, raw: '' };
          }
          return { t, ok: false, summary: `Error: ${e?.message ?? e}`, content: `Tool error: ${e?.message ?? e}`, credits: tally.credits, raw: '' };
        }
      }),
    );

    for (const r of results) {
      credits += r.credits;
      seen += `\n${r.raw}`;
      yield { type: 'tool_result', id: r.t.id, name: r.t.name, summary: r.summary, credits: r.credits, ok: r.ok };
    }
    messages.push({ role: 'tool', results: results.map((r) => ({ id: r.t.id, name: r.t.name, content: r.content, isError: !r.ok })) });
  }
  yield { type: 'error', message: `Stopped after ${maxSteps} steps without a final answer.` };
}
