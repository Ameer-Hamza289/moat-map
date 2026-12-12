// Compare two companies: research both (Olostep gathering + writer each), then write a side-by-side comparison.
import type { AgentEvent } from './agent';
import { researchCompany, cachedReport, type CompanyMeta, type CompanyOptions } from './company';
import { getLLM } from './llm';
import { olo, parseJsonContent, CREDITS, MOCK } from './olostep';
import { normalizeCitations } from './critic';

export type CompanyReport = CompanyMeta & { text: string; sources: string[] };
export type CompareFinal = Extract<AgentEvent, { type: 'final' }> & { reports: CompanyReport[] };

const withoutSources = (md: string) => md.replace(/\n##\s*Sources[\s\S]*$/i, '').replace(/\n_Citation check:.*$/m, '');

const SYSTEM = `You compare two companies for a B2B sales team, using ONLY the two cited reports you are given.
Write markdown:
1. A table with columns | | <Company A> | <Company B> | and rows: What they do, Target customers, Key products, Pricing, Team and leadership, Hiring signals, Recent momentum.
   Keep cells short. Cite facts as [A<n>] or [B<n>] in plain ASCII square brackets, using the source numbers from report A or report B.
2. "## Key differences": 3-5 bullets, each citing.
3. "## Who to prioritize": 2-3 sentences on which company is the better prospect right now and why, based on the evidence.
Never invent facts. Write "Not found" in a cell with no support.`;

/** opts.maxCredits caps each company's research. */
export async function* compareCompanies(a: string, b: string, opts: CompanyOptions = {}): AsyncGenerator<AgentEvent | CompareFinal> {
  const reports: CompanyReport[] = [];
  let credits = 0;
  let steps = 0;

  for (const [tag, input] of [['A', a], ['B', b]] as const) {
    // Reuse a report from the last hour (a single research or an earlier comparison) so comparing is fast.
    const hit = cachedReport(input);
    if (hit) {
      yield { type: 'text', text: `Company ${tag}: reusing the report on ${hit.report.company} from ${Math.round((Date.now() - hit.at) / 60000)} min ago` };
      reports.push(hit.report);
      continue;
    }
    yield { type: 'text', text: `Company ${tag}: researching ${input}` };
    let got: CompanyReport | null = null;

    for await (const e of researchCompany(input, opts)) {
      if (e.type === 'tool_call' || e.type === 'tool_result') yield { ...e, id: `${tag}:${e.id}` };
      else if (e.type === 'final') {
        credits += e.credits;
        steps += e.steps;
        got = { company: e.meta?.company ?? input, website: e.meta?.website ?? null, text: e.text, sources: e.sources };
      } else if (e.type === 'error') {
        yield { type: 'error', message: `${input}: ${e.message}` };
        return;
      } else if (e.type !== 'thinking') yield e;
    }
    if (!got) { yield { type: 'error', message: `No report for ${input}` }; return; }
    reports.push(got);
  }

  const [A, B] = reports;
  steps++;
  yield { type: 'tool_call', id: 'compare', name: 'compare', input: { companies: `${A.company} vs ${B.company}` } };
  const llm = getLLM();
  try {
    let text: string;
    let cost = 0;
    if (llm) {
      const half = Math.floor(llm.contextChars / 2);
      const res = await llm.chat({
        system: SYSTEM,
        maxTokens: 4000,
        messages: [{ role: 'user', content: `REPORT A: ${A.company}\n${withoutSources(A.text).slice(0, half)}\n\n=====\n\nREPORT B: ${B.company}\n${withoutSources(B.text).slice(0, half)}` }],
      });
      text = res.text;
    } else if (MOCK) {
      text = `| | ${A.company} | ${B.company} |\n|---|---|---|\n| What they do | mock | mock |`;
    } else {
      const task = `${SYSTEM}\nReturn the markdown in the field "comparison_markdown".\n\nREPORT A: ${A.company}\n${withoutSources(A.text).slice(0, 1800)}\n\nREPORT B: ${B.company}\n${withoutSources(B.text).slice(0, 1800)}`;
      const r = await olo<any>('/answers', { task, json_format: { comparison_markdown: '' } });
      const j = parseJsonContent(r?.result?.json_content) as any;
      text = typeof j === 'string' ? j : String(j?.comparison_markdown ?? '');
      cost = CREDITS.answer;
    }
    credits += cost;
    yield { type: 'tool_result', id: 'compare', name: 'compare', summary: 'Comparison written', credits: cost, ok: !!text };
    const body = `# ${A.company} vs ${B.company}\n\n${normalizeCitations(text).trim() || '_Comparison could not be written._'}\n\n_[A n] and [B n] refer to the Sources list in each company's report (tabs above)._`;
    yield { type: 'final', text: body, sources: [...new Set([...A.sources, ...B.sources])], credits, steps, reports };
  } catch (e: any) {
    yield { type: 'tool_result', id: 'compare', name: 'compare', summary: `Error: ${e?.message ?? e}`, credits: 0, ok: false };
    yield { type: 'final', text: `# ${A.company} vs ${B.company}\n\n_Comparison failed; both reports are in the tabs above._`, sources: [...A.sources, ...B.sources], credits, steps, reports };
  }
}
