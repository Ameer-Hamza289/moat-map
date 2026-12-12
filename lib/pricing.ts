// List prices used by the cost report. They are estimates for planning, not billing:
// on Groq's free tier the LLM part costs $0, and Olostep credits are prepaid in plans.
// Override with env vars when prices change.

/** USD per 1M tokens [input, output]. Sources: groq.com/pricing (Dec 2026), anthropic pricing (Dec 2026). */
export const LLM_PRICES: Record<string, [number, number]> = {
  'openai/gpt-oss-120b': [0.33, 0.71],
  'openai/gpt-oss-20b': [0.17, 0.36],
  'qwen/qwen3.8-27b': [0.8, 4.0],
  'claude-opus-5-5': [4, 20],
  'claude-haiku-5-5': [0.1, 0.5],
  'claude-sonnet-5-5': [2, 10],
};

/** Olostep: $99/month for 200K credits on the Standard plan = $0.50 per 1,000 credits (olostep.com/pricing, Dec 2026). */
export const OLOSTEP_USD_PER_1K = Number(process.env.OLOSTEP_USD_PER_1K_CREDITS ?? 0.5);

export function llmUsd(model: string, inTokens: number, outTokens: number): number {
  const [i, o] = LLM_PRICES[model] ?? [Number(process.env.LLM_USD_PER_M_IN ?? 0), Number(process.env.LLM_USD_PER_M_OUT ?? 0)];
  return (inTokens * i + outTokens * o) / 1e6;
}

export function olostepUsd(credits: number): number {
  return (credits / 1000) * OLOSTEP_USD_PER_1K;
}
