// Olostep-only mode: a fixed search -> extract -> Answers pipeline, no LLM key needed.
// Emits the same AgentEvents as the Claude agent, so the UI (live steps, credit counter) is unchanged.
import type { AgentEvent } from './agent';
import { searchWeb, extractFromUrl, olo, parseJsonContent, CREDITS, MOCK } from './olostep';
import { MAX_CREDITS } from './config';

const EXTRACT_PAGES = Number(process.env.PIPELINE_EXTRACT_PAGES ?? 2); // 10 credits each
const SEARCH_LIMIT = 5;

type Facts = { url: string; title?: string; facts: string[] };

export async function* runPipeline(goal: string, maxCredits = MAX_CREDITS): AsyncGenerator<AgentEvent> {
  let credits = 0;
  let steps = 0;
  const sources = new Set<string>();

  yield {
    type: 'text',
    text: `Plan: search the web, pull the relevant facts from the top ${EXTRACT_PAGES} pages, then write a cited answer.`,
  };

  // 1. Search (links only: we extract from the best pages next, so skip the bulk scrape).
  steps++;
  yield { type: 'tool_call', id: 's1', name: 'web_search', input: { query: goal } };
  let hits: Awaited<ReturnType<typeof searchWeb>>['hits'] = [];
  try {
    const r = await searchWeb(goal.slice(0, 400), { limit: SEARCH_LIMIT, scrape: false });
    hits = r.hits.filter((h) => h.url);
    credits += r.credits;
    hits.forEach((h) => sources.add(h.url));
    yield { type: 'tool_result', id: 's1', name: 'web_search', summary: `Found ${hits.length} results`, credits: r.credits, ok: true };
  } catch (e: any) {
    yield { type: 'tool_result', id: 's1', name: 'web_search', summary: `Error: ${e?.message ?? e}`, credits: 0, ok: false };
  }

  // 2. Extract the facts that matter for the goal from the top pages, in parallel.
  const targets = hits.slice(0, EXTRACT_PAGES);
  const factSchema = {
    type: 'object',
    properties: { relevant_facts: { type: 'array', items: { type: 'string' } } },
  };
  for (const [i, h] of targets.entries()) yield { type: 'tool_call', id: `e${i}`, name: 'extract', input: { url: h.url } };
  if (targets.length) steps++;
  const extracted = await Promise.all(
    targets.map(async (h, i) => {
      if (credits + CREDITS.scrapeLlmExtract > maxCredits) return { i, h, ok: false, facts: [] as string[], cost: 0, err: 'Credit budget reached' };
      try {
        const r = await extractFromUrl(h.url, factSchema, `Extract specific facts (numbers, names, dates, prices, claims) from this page that help with: ${goal}`);
        const data = r.data as any;
        const facts: string[] = Array.isArray(data?.relevant_facts) ? data.relevant_facts.map(String) : [];
        return { i, h, ok: true, facts, cost: r.credits, err: '' };
      } catch (e: any) {
        return { i, h, ok: false, facts: [] as string[], cost: 0, err: String(e?.message ?? e) };
      }
    }),
  );
  const gathered: Facts[] = [];
  for (const x of extracted) {
    credits += x.cost;
    if (x.facts.length) gathered.push({ url: x.h.url, title: x.h.title, facts: x.facts });
    yield {
      type: 'tool_result',
      id: `e${x.i}`,
      name: 'extract',
      summary: x.ok ? `${x.facts.length} facts from ${x.h.title ?? x.h.url}` : `Error: ${x.err}`,
      credits: x.cost,
      ok: x.ok,
    };
  }

  // 3. Answers: web-grounded synthesis, seeded with what we extracted.
  steps++;
  yield { type: 'tool_call', id: 'a1', name: 'synthesize', input: { question: goal } };
  if (credits + CREDITS.answer > maxCredits) {
    yield { type: 'tool_result', id: 'a1', name: 'synthesize', summary: 'Credit budget reached', credits: 0, ok: false };
    yield { type: 'final', text: factsOnly(goal, gathered), sources: [...sources], credits, steps };
    return;
  }
  try {
    const context = gathered
      .map((g) => `From ${g.url}:\n- ${g.facts.slice(0, 12).join('\n- ')}`)
      .join('\n\n')
      .slice(0, 3000);
    const task = `${goal}\n\n${context ? `Facts already gathered (verify and use them):\n${context}\n\n` : ''}Write a thorough answer. Start with a one-line answer or recommendation, then details. Say what you could not find.`;
    const shape = { one_line_answer: '', details_markdown: '', could_not_find: '' };
    const r = MOCK
      ? { result: { json_content: JSON.stringify({ one_line_answer: `Mock answer to: ${goal}`, details_markdown: '- mock detail', could_not_find: '' }), sources: ['https://example.com'] } }
      : await olo<any>('/answers', { task, json_format: shape });
    const res = r?.result ?? {};
    const cost = MOCK ? 0 : CREDITS.answer;
    credits += cost;
    const ans = parseJsonContent(res.json_content) as any;
    const ansSources: string[] = ((res.sources ?? []) as any[]).map((s) => (typeof s === 'string' ? s : s?.url)).filter(Boolean);
    ansSources.forEach((s) => sources.add(s));
    yield { type: 'tool_result', id: 'a1', name: 'synthesize', summary: `Answer written from ${ansSources.length} sources`, credits: cost, ok: true };
    yield { type: 'final', text: toMarkdown(ans, gathered, ansSources), sources: [...sources], credits, steps };
  } catch (e: any) {
    yield { type: 'tool_result', id: 'a1', name: 'synthesize', summary: `Error: ${e?.message ?? e}`, credits: 0, ok: false };
    yield { type: 'final', text: factsOnly(goal, gathered), sources: [...sources], credits, steps };
  }
}

const isFound = (v: unknown) => typeof v === 'string' && v.trim() && v.trim() !== 'NOT_FOUND';

function toMarkdown(ans: any, gathered: Facts[], ansSources: string[]): string {
  if (typeof ans === 'string') ans = { details_markdown: ans };
  const urls = [...new Set([...ansSources, ...gathered.map((g) => g.url)])];
  const parts: string[] = [];
  if (isFound(ans?.one_line_answer)) parts.push(`**${ans.one_line_answer.trim()}**`);
  if (isFound(ans?.details_markdown)) parts.push(ans.details_markdown.trim());
  if (!parts.length && gathered.length) parts.push(factsBlock(gathered));
  if (isFound(ans?.could_not_find)) parts.push(`_Could not find:_ ${ans.could_not_find.trim()}`);
  if (urls.length) parts.push(`### Sources\n${urls.map((u, i) => `${i + 1}. ${u}`).join('\n')}`);
  return parts.join('\n\n') || '(no answer)';
}

function factsBlock(gathered: Facts[]): string {
  return gathered.map((g, i) => `**[${i + 1}] ${g.title ?? g.url}**\n${g.facts.map((f) => `- ${f}`).join('\n')}`).join('\n\n');
}

function factsOnly(goal: string, gathered: Facts[]): string {
  if (!gathered.length) return `Could not gather facts for: ${goal}`;
  return `Facts found for: ${goal}\n\n${factsBlock(gathered)}\n\n### Sources\n${gathered.map((g, i) => `${i + 1}. ${g.url}`).join('\n')}`;
}
