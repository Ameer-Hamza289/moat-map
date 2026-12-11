// The agent loop: Claude (tool use) + Olostep tools. Yields events the UI streams.
import Anthropic from '@anthropic-ai/sdk';
import { TOOLS, runTool } from './tools';
import { SYSTEM_PROMPT, MAX_STEPS, MAX_CREDITS } from './config';

export type AgentEvent =
  | { type: 'thinking'; text: string }
  | { type: 'text'; text: string }
  | { type: 'tool_call'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; id: string; name: string; summary: string; credits: number; ok: boolean }
  | { type: 'final'; text: string; sources: string[]; credits: number; steps: number }
  | { type: 'error'; message: string };

const MODEL = process.env.ANTHROPIC_MODEL ?? 'claude-opus-5-5';
const EFFORT = (process.env.AGENT_EFFORT ?? 'medium') as 'low' | 'medium' | 'high' | 'xhigh' | 'max';

type Msg = Anthropic.Beta.Messages.BetaMessageParam;

export async function* runAgent(goal: string, history: Msg[] = []): AsyncGenerator<AgentEvent> {
  const client = new Anthropic(); // reads ANTHROPIC_API_KEY
  const messages: Msg[] = [...history, { role: 'user', content: goal }];
  const sources = new Set<string>();
  let credits = 0;

  for (let step = 1; step <= MAX_STEPS; step++) {
    const lastStep = step === MAX_STEPS;
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      system: SYSTEM_PROMPT,
      tools: TOOLS,
      // On the last allowed step, forbid tools so the agent must answer.
      tool_choice: lastStep ? { type: 'none' } : { type: 'auto' },
      thinking: { type: 'adaptive', display: 'summarized' },
      output_config: { effort: EFFORT },
      // If a safety classifier declines, the API re-runs the turn on a fallback model.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages,
    });

    // Echo the full assistant turn back (thinking blocks included) on the next request.
    messages.push({ role: 'assistant', content: response.content as any });

    for (const block of response.content) {
      if (block.type === 'thinking' && block.thinking) yield { type: 'thinking', text: block.thinking };
    }

    if (response.stop_reason === 'refusal') {
      yield { type: 'error', message: 'The model declined this request.' };
      return;
    }

    const toolUses = response.content.filter(
      (b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === 'tool_use',
    );
    const text = response.content
      .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('\n')
      .trim();

    if (response.stop_reason === 'pause_turn') continue;

    if (toolUses.length === 0) {
      yield { type: 'final', text: text || '(no answer)', sources: [...sources], credits, steps: step };
      return;
    }
    if (text) yield { type: 'text', text };

    for (const t of toolUses) yield { type: 'tool_call', id: t.id, name: t.name, input: t.input };

    // Run parallel tool calls concurrently; return all results in ONE user message.
    const results = await Promise.all(
      toolUses.map(async (t) => {
        if (credits >= MAX_CREDITS) {
          return { t, ok: false, summary: 'Credit budget reached', content: `Credit budget of ${MAX_CREDITS} reached. Do not call more tools; write the final answer now.`, credits: 0 };
        }
        try {
          const out = await runTool(t.name, (t.input ?? {}) as Record<string, any>);
          out.sources.forEach((s) => sources.add(s));
          return { t, ok: true, summary: out.summary, content: out.content, credits: out.credits };
        } catch (e: any) {
          return { t, ok: false, summary: `Error: ${e?.message ?? e}`, content: `Tool error: ${e?.message ?? e}`, credits: 0 };
        }
      }),
    );

    for (const r of results) {
      credits += r.credits;
      yield { type: 'tool_result', id: r.t.id, name: r.t.name, summary: r.summary, credits: r.credits, ok: r.ok };
    }

    messages.push({
      role: 'user',
      content: results.map((r) => ({
        type: 'tool_result' as const,
        tool_use_id: r.t.id,
        content: r.content,
        is_error: !r.ok,
      })),
    });
  }
  yield { type: 'error', message: `Stopped after ${MAX_STEPS} steps without a final answer.` };
}
