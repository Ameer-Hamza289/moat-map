// Time machine on its own, for checking the Wayback path and the backtest without a full strategy run.
//   npm run timemachine -- calendly.com acuityscheduling.com   competitors' sites (default: cal.com)
//   npm run timemachine -- --spike                             one archived page only (about 1 credit)
// Prints each competitor's timeline, live forecasts and the backtest. Writes eval/results/timemachine-latest.json.
import { promises as fs } from 'fs';
import { competitorHistory, forecast, backtest, listSnapshots, when, archiveUrl, readPage, type CompetitorHistory } from '../lib/timemachine';
import { olo } from '../lib/olostep';
import { getLLM } from '../lib/llm';
import { Run } from '../lib/telemetry';

const args = process.argv.slice(2);
const sites = args.filter((a) => !a.startsWith('--'));

async function spike() {
  const rows = await listSnapshots('cal.com/pricing', 2024);
  console.log(`CDX: ${rows.length} distinct versions of cal.com/pricing since 2024`);
  if (!rows.length) return;
  const r = rows[Math.floor(rows.length / 2)];
  const u = archiveUrl(r.ts, r.original);
  const res = await olo<any>('/scrapes', { url_to_scrape: u, formats: ['markdown'], wait_before_scraping: 0 });
  const md = String(res?.result?.markdown_content ?? '');
  console.log(`Olostep read ${u}: ${md.length} chars`);
  console.log(readPage(md));
  console.log(md.slice(0, 600));
}

async function main() {
  if (args.includes('--spike')) return spike();
  const run = new Run('timemachine', sites.join(','), Number(process.env.STRATEGY_MAX_CREDITS ?? 120));
  const list = (sites.length ? sites : ['cal.com']).map((s) => ({ name: s.replace(/^https?:\/\//, '').replace(/^www\./, '').split('.')[0], website: s.startsWith('http') ? s : `https://${s}` }));
  const t0 = Date.now();
  const hs: CompetitorHistory[] = await run.step('history', () => Promise.all(list.map((c) => competitorHistory(c, { canSpend: (n) => run.canSpend(n) }))));
  let n = 0;
  for (const h of hs) {
    for (const p of h.pages) p.n = ++n;
    const by = new Map(h.pages.map((p) => [p.archiveUrl, p.n]));
    if (h.newPaths) h.newPaths.n = ++n;
    for (const e of h.events) e.n = e.kind === 'paths' ? h.newPaths?.n : by.get(e.archiveUrl);
    console.log(`\n== ${h.competitor}: ${h.pages.length} archived versions ${h.note ? `(${h.note})` : ''}`);
    for (const p of h.pages) console.log(`  [${p.n}] ${p.at} ${p.kind.padEnd(7)} ${p.prices.join(' ') || '-'} | ${p.headline.slice(0, 70)}`);
    for (const e of h.events) console.log(`  ${when(e)} [${e.n ?? '-'}] ${e.what}`);
  }
  const llm = getLLM('main'), judge = getLLM('judge') ?? llm;
  const out: any = { histories: hs };
  if (llm && judge) {
    const today = new Date().toISOString().slice(0, 10);
    const valid = new Set(Array.from({ length: n }, (_, i) => i + 1));
    const fallback = judge.model !== llm.model ? judge : getLLM('worker', 1);
    const errors: string[] = [];
    out.forecast = await run.step('forecast', () => forecast(llm, hs, { asOf: today, horizonMonths: 6, validIds: valid, fallback, errors }));
    console.log(`\n== Forecast (models used: ${[...new Set(out.forecast.map((p: any) => p.model))].join(', ') || llm.model})`);
    for (const p of out.forecast) console.log(`  ${p.competitor}: ${p.claim} by ${p.by} (${Math.round(p.probability * 100)}%) ${p.evidence.map((x: number) => `[${x}]`).join('')}`);
    out.backtest = await run.step('forecast', () => backtest(llm, judge, hs, { today, validIds: valid, fallback, errors }));
    if (errors.length) console.log(`\n!! Skipped: ${[...new Set(errors)].join('; ')}`);
    out.errors = errors;
    const b = out.backtest;
    console.log(`\n== Backtest from ${b?.cutoff ?? '-'} (judge ${judge.model})`);
    if (b) for (const p of b.predictions) console.log(`  ${(p.status === 'open' ? 'UNCLEAR' : p.status.toUpperCase()).padEnd(7)} ${p.competitor}: ${p.claim} by ${p.by} (${Math.round(p.probability * 100)}%) ${p.resolution ?? ''}`);
    if (b?.skipped?.length) console.log(`  Not in the backtest: ${b.skipped.join('; ')}`);
    if (b) console.log(`  models: ${[...new Set(b.predictions.map((p: any) => p.model))].join(', ')}`);
    if (b) console.log(`  ${b.hits} ${b.hits === 1 ? 'hit' : 'hits'}, ${b.misses} missed, ${b.unresolved} unclear · Brier ${b.brier} over ${b.scored} scored (coin flip 0.25)`);
  }
  const cost = run.report();
  console.log(`\n${cost.credits} credits · ${cost.olostepCalls} Olostep calls · ${cost.llmCalls} LLM calls · ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  await fs.mkdir('eval/results', { recursive: true });
  await fs.writeFile('eval/results/timemachine-latest.json', JSON.stringify({ ...out, cost }, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });
