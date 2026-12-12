// Routing eval for the input router (lib/router.ts, ADR 0014).
//   npm run eval:routing
// Runs every case in eval/routing.json through the real router: free rules first, then the worker-model
// classifier. Spends LLM tokens only, zero Olostep credits. Writes eval/results/routing-latest.md.
import { promises as fs } from 'fs';
import path from 'path';
import { routeInput, type Routed } from '../lib/router';
import { getLLM } from '../lib/llm';

type Case = { text: string; hasBrief?: boolean; expect: string; need?: string; idea?: number; layer?: 'rule' };
// What a misrouted message cost before the router: a non-URL input ran a 15-credit website search, then the
// full pipeline on whatever site it found (about 120-250 credits). We count only the certain 15.
const RESOLVE_CREDITS = 15;
// Pause after each classifier call: Groq's free tier limits requests per minute per model, and a burst
// would measure the fallback instead of the classifier.
const DELAY_MS = Number(process.env.EVAL_ROUTING_DELAY_MS ?? 2500);

async function main() {
  const { cases } = JSON.parse(await fs.readFile(path.join('eval', 'routing.json'), 'utf8')) as { cases: Case[] };
  const llm = getLLM('worker', 0);
  console.log(`Routing eval: ${cases.length} cases · classifier ${llm?.model ?? 'none (heuristic)'}`);
  const rows: { c: Case; r: Routed; ok: boolean; ms: number }[] = [];
  for (const c of cases) {
    const t0 = Date.now();
    const r = await routeInput(c.text, { hasBrief: c.hasBrief });
    const ok = r.route === c.expect && (!c.need || r.need === c.need) && (!c.idea || r.idea === c.idea);
    rows.push({ c, r, ok, ms: Date.now() - t0 });
    if (r.by === 'llm' || /classifier unavailable/.test(r.reason)) await new Promise((res) => setTimeout(res, DELAY_MS));
    console.log(`${ok ? '✓' : '✗'} [${r.by}${/classifier unavailable/.test(r.reason) ? `: ${r.reason.slice(0, 90)}` : ''}] ${JSON.stringify(c.text).slice(0, 60)} -> ${r.route}${r.need ? `/${r.need}` : ''} (want ${c.expect}${c.need ? `/${c.need}` : ''})`);
  }
  const acc = (xs: typeof rows) => (xs.length ? `${xs.filter((x) => x.ok).length}/${xs.length} (${Math.round((100 * xs.filter((x) => x.ok).length) / xs.length)}%)` : '-');
  const llmCalls = rows.filter((x) => x.r.by === 'llm').length;
  const blocked = rows.filter((x) => x.c.expect === 'chat' && x.r.route === 'chat').length;
  const leaked = rows.filter((x) => x.c.expect === 'chat' && x.r.route !== 'chat');
  const routes = ['url', 'company', 'description', 'followup', 'chat'];
  const confusion = routes.map((want) => `| ${want} | ${routes.map((got) => rows.filter((x) => x.c.expect === want && x.r.route === got).length || '·').join(' | ')} |`).join('\n');
  const at = new Date().toISOString();
  const md = [
    `# Routing eval`,
    `Run ${at.slice(0, 16).replace('T', ' ')} UTC · classifier \`${llm?.model ?? 'none (heuristic)'}\` · ${cases.length} cases · 0 Olostep credits`,
    `| Metric | Value |\n|---|---|
| Accuracy (route, need and idea) | ${acc(rows)} |
| Rule-layer cases | ${acc(rows.filter((x) => x.c.layer === 'rule'))} |
| Classifier cases | ${acc(rows.filter((x) => x.c.layer !== 'rule'))} |
| Decided free by rules | ${rows.filter((x) => x.r.by === 'rule').length}/${rows.length} |
| Classifier calls | ${llmCalls} answered, ${rows.filter((x) => /classifier unavailable/.test(x.r.reason)).length} failed and fell back (one call per message at most) |
| Junk and small talk blocked | ${blocked}/${rows.filter((x) => x.c.expect === 'chat').length} |
| Credits avoided on blocked input | ≥ ${blocked * RESOLVE_CREDITS} (≥ ${RESOLVE_CREDITS} per message; a full misrouted run is 120-250) |
| Median routing latency | ${median(rows.map((x) => x.ms))} ms |`,
    `## Confusion matrix (rows: expected, columns: routed)\n\n| expected \\ routed | ${routes.join(' | ')} |\n|---|${routes.map(() => '---').join('|')}|\n${confusion}`,
    rows.some((x) => /classifier unavailable/.test(x.r.reason)) ? `## Classifier failures (the heuristic decided)\n${rows.filter((x) => /classifier unavailable/.test(x.r.reason)).map((x) => `- ${JSON.stringify(x.c.text)}: ${x.r.reason.match(/classifier unavailable \((.*?)\); heuristic/)?.[1] ?? x.r.reason}`).join('\n')}` : '',
    leaked.length ? `## Junk that would have spent credits\n${leaked.map((x) => `- ${JSON.stringify(x.c.text)} -> ${x.r.route}`).join('\n')}` : '',
    `## Misses\n${rows.filter((x) => !x.ok).map((x) => `- ${JSON.stringify(x.c.text)}${x.c.hasBrief ? ' (brief)' : ''}: want ${x.c.expect}${x.c.need ? `/${x.c.need}` : ''}, got ${x.r.route}${x.r.need ? `/${x.r.need}` : ''} [${x.r.by}: ${x.r.reason}]`).join('\n') || 'None.'}`,
  ].filter(Boolean).join('\n\n');
  await fs.mkdir(path.join('eval', 'results'), { recursive: true });
  await fs.writeFile(path.join('eval', 'results', 'routing-latest.md'), md + '\n');
  console.log(`\nAccuracy ${acc(rows)} · ${llmCalls} classifier calls · report: eval/results/routing-latest.md`);
}

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };

main().catch((e) => { console.error(e); process.exit(1); });
