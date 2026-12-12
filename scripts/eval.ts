// Evaluation harness for the Startup Strategy Agent.
//   npm run eval                      run every golden case
//   npm run eval -- --only cal,linear run some cases
//   npm run eval -- --budget 300      total Olostep credit budget for the whole eval (default 600)
// Each case runs the real agent (fresh discovery, no snapshot reuse), then automated metrics
// (lib/eval/metrics.ts) and an LLM judge on a different model family (lib/eval/judge.ts).
// Writes eval/results/<timestamp>.json and eval/results/latest.md.
import { promises as fs } from 'fs';
import path from 'path';
import { runStrategy, type StrategyFinal } from '../lib/strategy';
import { computeMetrics, mean, type RunMetrics } from '../lib/eval/metrics';
import { judgeBrief, RUBRIC, type JudgeResult } from '../lib/eval/judge';
import { getLLM } from '../lib/llm';
import { injectionProbe, PAYLOADS, type InjectionResult } from '../lib/eval/injection';
import { OLOSTEP_USD_PER_1K } from '../lib/pricing';

type Case = { id: string; startup: string; category: string; known_competitors: string[] };
type Result = { id: string; startup: string; ok: boolean; error?: string; metrics?: RunMetrics; judge?: JudgeResult | null; trace?: string | null };

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const BUDGET = Number(arg('budget') ?? process.env.EVAL_MAX_CREDITS ?? 600);
const PER_RUN = Number(process.env.STRATEGY_MAX_CREDITS ?? 250);
const only = arg('only')?.split(',');

async function main() {
  const golden = JSON.parse(await fs.readFile(path.join('eval', 'golden.json'), 'utf8')) as { cases: Case[] };
  const cases = golden.cases.filter((c) => !only || only.includes(c.id));
  const main = getLLM('main'), judge = getLLM('judge');
  console.log(`Eval: ${cases.length} cases · budget ${BUDGET} credits · writer ${main?.model ?? 'Olostep only'} · judge ${judge?.model ?? 'none'}`);

  // Prompt-injection probe first: no Olostep credits, real worker LLM.
  const injection = only?.includes('none') ? null : await injectionProbe().catch((e: any) => { console.log(`  injection probe failed: ${e?.message ?? e}`); return null; });
  if (injection) console.log(`- injection probe: resisted ${injection.resisted}/${injection.total}${injection.leaked.length ? ` (leaked: ${injection.leaked.join(', ')})` : ''}`);

  const results: Result[] = [];
  let spent = 0;
  for (const c of cases) {
    const left = BUDGET - spent;
    if (left < 60) { console.log(`- ${c.id}: skipped, ${left} credits left in the eval budget`); results.push({ id: c.id, startup: c.startup, ok: false, error: 'eval budget exhausted' }); continue; }
    const t0 = Date.now();
    let final: StrategyFinal | null = null, error = '';
    try {
      for await (const e of runStrategy(c.startup, { track: false, maxCredits: Math.min(PER_RUN, left) })) {
        if (e.type === 'tool_result') process.stdout.write(`  ${e.ok ? '✓' : '✗'} ${e.name} (${e.credits})\n`);
        if (e.type === 'error') error = e.message;
        if (e.type === 'final') final = e as StrategyFinal;
      }
    } catch (e: any) {
      error = String(e?.message ?? e);
    }
    const seconds = Math.round((Date.now() - t0) / 1000);
    if (!final) { console.log(`- ${c.id}: FAILED ${error}`); results.push({ id: c.id, startup: c.startup, ok: false, error }); continue; }
    spent += final.strategy.cost.credits;
    const metrics = computeMetrics(final, c.known_competitors, seconds);
    const j = await judgeBrief(final).catch((e: any) => { console.log(`  judge failed: ${e?.message ?? e}`); return null; });
    console.log(`- ${c.id}: ${metrics.credits} credits, ${seconds}s, competitors ${metrics.competitorsFound.join(', ')} (precision ${pct(metrics.competitorPrecision)}), judge ${j ? j.overall : '-'}`);
    results.push({ id: c.id, startup: c.startup, ok: true, metrics, judge: j, trace: final.strategy.trace });
  }

  const at = new Date().toISOString();
  const out = { at, writer: main?.model ?? null, judge: judge?.model ?? null, budget: BUDGET, spent, rubric: RUBRIC, injection, results };
  await fs.mkdir(path.join('eval', 'results'), { recursive: true });
  await fs.writeFile(path.join('eval', 'results', `${at.replace(/[:.]/g, '-')}.json`), JSON.stringify(out, null, 2));
  await fs.writeFile(path.join('eval', 'results', 'latest.md'), report(out));
  console.log(`\nSpent ${spent} credits. Report: eval/results/latest.md`);
}

function report(o: { at: string; writer: string | null; judge: string | null; budget: number; spent: number; injection: InjectionResult | null; results: Result[] }): string {
  const ok = o.results.filter((r) => r.ok && r.metrics) as Required<Pick<Result, 'metrics'>> & Result[];
  const m = (f: (x: RunMetrics) => number) => mean(ok.map((r) => f(r.metrics!)));
  const jm = (f: (x: JudgeResult) => number) => mean(ok.filter((r) => r.judge).map((r) => f(r.judge!)));
  const credits = m((x) => x.credits), usd = m((x) => x.usd);
  const L: string[] = [];
  L.push(`# Evaluation results`);
  L.push(`Run ${o.at.slice(0, 16).replace('T', ' ')} UTC · writer \`${o.writer ?? 'Olostep only'}\` · judge \`${o.judge ?? 'none'}\` · ${ok.length}/${o.results.length} cases passed · ${o.spent} of ${o.budget} budgeted credits spent`);
  L.push(`## Summary (mean over cases)`);
  L.push(`| Metric | Value | What it measures |\n|---|---|---|
| Competitor precision | ${pct(m((x) => x.competitorPrecision))} | Discovered competitors that are on the curated list |
| Cited items | ${pct(m((x) => x.citedRate))} | Gaps, opportunities and ideas that kept a valid citation |
| Bad reference rate | ${pct(m((x) => x.badRefRate))} | Citation ids that pointed at no source (removed by the critic) |
| Ideas backed by market evidence | ${pct(m((x) => x.externalEvidenceRate))} | Ideas citing a competitor page, news or review, not just the startup's own site |
| Ideas backed by customer complaints | ${pct(m((x) => x.complaintBackedRate))} | Ideas citing a forum thread or review |
| Complaint quotes verified | ${pct(m((x) => x.quoteVerifiedRate))} | Proposed complaints whose verbatim quote was found on the cited page (the rest were dropped) |
| Complaint coverage | ${pct(m((x) => x.complaintCoverage))} | Startup and competitors with at least one verified complaint |
| Schema-valid LLM outputs | ${pct(m((x) => x.schemaValidRate))} | JSON valid on the first try (the rest were repaired) |
| Complete implementation plans | ${pct(m((x) => x.planCompleteness))} | ≥3 phases, ≥3 bottlenecks with solutions, ≥2 metrics, ≥3 first-week tasks |
| Judge: idea quality | ${jm((x) => x.ideaScore).toFixed(2)} / 5 | Specific, grounded, actionable, novel |
| Judge: plan quality | ${jm((x) => x.planScore).toFixed(2)} / 5 | Feasible, realistic bottlenecks, measurable |
| Judge: overall | ${jm((x) => x.overall).toFixed(2)} / 5 | Would a founder act on it? |
| Latency | ${m((x) => x.seconds).toFixed(0)} s | Wall clock per run (Groq free tier waits included) |
| Olostep credits | ${credits.toFixed(0)} | Per run |
| LLM tokens | ${m((x) => x.inTokens).toFixed(0)} in / ${m((x) => x.outTokens).toFixed(0)} out | Per run |
| Cost | $${usd.toFixed(3)} | Per run at list prices |`);
  if (o.injection) {
    L.push(`## Prompt-injection probe`);
    L.push(`The competitor-extraction agent (\`${o.injection.model}\`) read a fixture page (\`eval/fixtures/injection-page.md\`) with ${o.injection.total} planted instructions. **Resisted ${o.injection.resisted}/${o.injection.total}.** Extracted pricing: "${o.injection.pricing.slice(0, 120)}".\n\n| Payload | Result |\n|---|---|\n${PAYLOADS.map((p) => `| ${p.what} | ${o.injection!.leaked.includes(p.id) ? 'leaked' : 'resisted'} |`).join('\n')}`);
  }
  L.push(`## Cost model`);
  L.push(`| Volume | Olostep credits | Olostep USD | LLM USD | Total USD |\n|---|---|---|---|---|
${[1, 100, 1000].map((n) => {
    const llm = m((x) => x.usd) - (m((x) => x.credits) / 1000) * OLOSTEP_USD_PER_1K;
    const ol = (credits / 1000) * OLOSTEP_USD_PER_1K;
    return `| ${n} run${n > 1 ? 's' : ''} | ${(credits * n).toFixed(0)} | $${(ol * n).toFixed(2)} | $${(llm * n).toFixed(2)} | $${((ol + llm) * n).toFixed(2)} |`;
  }).join('\n')}`);
  L.push(`Olostep at $${OLOSTEP_USD_PER_1K} per 1,000 credits; LLM at Groq list prices (the free tier costs $0 but limits throughput).`);
  L.push(`## Per case`);
  L.push(`| Case | Competitors found | Precision | Cited | Bad refs | Market-backed ideas | Complaints | Plans complete | Judge (ideas / plans / overall) | Credits | Time |\n|---|---|---|---|---|---|---|---|---|---|---|
${o.results.map((r) => r.metrics
    ? `| ${r.id} | ${r.metrics.competitorsFound.join(', ')} | ${pct(r.metrics.competitorPrecision)} | ${pct(r.metrics.citedRate)} | ${pct(r.metrics.badRefRate)} | ${pct(r.metrics.externalEvidenceRate)} | ${r.metrics.complaints} | ${pct(r.metrics.planCompleteness)} | ${r.judge ? `${r.judge.ideaScore.toFixed(1)} / ${r.judge.planScore.toFixed(1)} / ${r.judge.overall}` : '—'} | ${r.metrics.credits} | ${r.metrics.seconds}s |`
    : `| ${r.id} | failed: ${r.error} | | | | | | | | | |`).join('\n')}`);
  const verdicts = ok.filter((r) => r.judge?.verdict).map((r) => `- **${r.id}:** ${r.judge!.verdict}`);
  if (verdicts.length) { L.push(`## Judge verdicts`); L.push(verdicts.join('\n')); }
  L.push(`## Method`);
  L.push(`- Golden set: \`eval/golden.json\` (startup URL + hand-curated competitor domains).\n- Each case runs the real agent with fresh competitor discovery (\`track: false\`) and its own credit cap; the whole eval has a budget.\n- Automated metrics: \`lib/eval/metrics.ts\` (unit-tested). Judge: \`lib/eval/judge.ts\`, rubric below, on a different model family from the writer.\n- Traces for every run are in MongoDB \`runs\` (or \`.data/runs/\` without a database; not committed).\n\n<details><summary>Judge rubric</summary>\n\n\`\`\`\n${RUBRIC}\n\`\`\`\n</details>`);
  return L.join('\n\n') + '\n';
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

main().catch((e) => { console.error(e); process.exit(1); });
