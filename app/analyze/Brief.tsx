'use client';
// The strategy result as one scrolling brief, in the landing's type-and-hairline style.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useReducedMotion } from 'motion/react';
import { CheckIcon, CopyIcon, DownloadIcon } from 'lucide-react';
import type { CompetitorIntel, Idea, Plan, StrategyFinal } from '@/lib/strategy';
import type { CompetitorHistory, Prediction, TimeMachine as TM } from '@/lib/timemachine';
import { Bar, Reveal } from '../(site)/motion';
import { planFor, priceSeries, rankIdeas, sectionsFor, sourceFor, startingPrice, type PriceSeries } from './brief-data';

const mono = 'font-[family-name:var(--font-mono)]';
const display = 'font-[family-name:var(--font-display)] tracking-tight';
const rule = 'border-[#0B3A5E]/10';
const focus = 'rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D9BF0]';
const muted = 'text-[#0A1F33]/60';

const TITLES: Record<string, string> = {
  summary: 'Summary', ideas: 'Ranked opportunities', market: 'Where the market is open',
  competitors: 'Competitors', timemachine: 'Time machine', changes: 'Since last run', sources: 'Sources',
};

// Which source the reader is pointing at, so its row in Sources lights up.
const Hot = createContext<{ sources: string[]; hot: number | null; setHot(n: number | null): void }>({ sources: [], hot: null, setHot() {} });

const isWeb = (url: string) => /^https?:\/\//i.test(url);

export function duration(ms: number) {
  const s = Math.round(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
}

/** External link for http(s) URLs only; anything else is plain text. */
function Ext({ url, children, className = '' }: { url: string; children: ReactNode; className?: string }) {
  if (!isWeb(url)) return <span className={className}>{children}</span>;
  return <a href={url} target="_blank" rel="noopener noreferrer" className={`${className} ${focus} hover:text-[#0B6DB7] hover:underline`}>{children}</a>;
}

/** Citation chips [n]: hover/focus lights the source row, click scrolls to it. */
function Cites({ ns }: { ns?: number[] }) {
  const { sources, hot, setHot } = useContext(Hot);
  const reduce = useReducedMotion();
  const chip = `${mono} relative -top-1.5 mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded px-1 align-baseline text-[10px] font-medium ring-1`;
  return [...new Set(ns ?? [])].map((n) => {
    const s = sourceFor(sources, n);
    // A number with no matching source: shown muted, not a link.
    if (!s) return <span key={n} aria-label={`Source ${n}: not found`} className={`${chip} text-[#0A1F33]/40 ring-[#0B3A5E]/15`}>{n}</span>;
    return (
      <a
        key={n}
        href={`#src-${n}`}
        aria-label={`Source ${n}: ${s.host}`}
        onMouseEnter={() => setHot(n)}
        onMouseLeave={(e) => document.activeElement !== e.currentTarget && setHot(null)}
        onFocus={() => setHot(n)}
        onBlur={() => setHot(null)}
        onClick={(e) => { e.preventDefault(); document.getElementById(`src-${n}`)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' }); }}
        className={`${chip} ${focus} transition-colors ${hot === n ? 'bg-[#1D9BF0] text-white ring-[#1D9BF0]' : 'bg-[#1D9BF0]/12 text-[#0B6DB7] ring-[#1D9BF0]/30 hover:bg-[#1D9BF0]/25'}`}
      >
        {n}
      </a>
    );
  });
}

function Section({ id, children }: { id: string; children: ReactNode }) {
  return (
    <section id={`brief-${id}`} aria-labelledby={`brief-${id}-h`} className={`mt-14 scroll-mt-6 border-t ${rule} pt-6`}>
      <h2 id={`brief-${id}-h`} className={`${mono} text-xs tracking-wider text-[#0B6DB7] uppercase`}>{TITLES[id]}</h2>
      {children}
    </section>
  );
}

/** Rows of label + text, like the landing's before/after brief. */
function Row({ k, children }: { k: string; children: ReactNode }) {
  return (
    <Reveal className={`grid gap-1 border-b ${rule} py-3 text-[15px] sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-4`}>
      <dt className={`${mono} pt-0.5 text-xs break-words text-[#0A1F33]/45`}>{k}</dt>
      <dd className="min-w-0">{children}</dd>
    </Reveal>
  );
}

function List({ title, items }: { title: string; items: ReactNode[] }) {
  if (!items.length) return null;
  return (
    <div>
      <h4 className={`${mono} text-[11px] text-[#0A1F33]/45`}>{title}</h4>
      <ul className="mt-1 space-y-1">{items.map((x, i) => <li key={i} className="flex gap-2"><span aria-hidden className="text-[#1D9BF0]">·</span><span>{x}</span></li>)}</ul>
    </div>
  );
}

function PlanView({ plan, id }: { plan: Plan; id: string }) {
  return (
    <div id={id} className="mt-4 space-y-4 border-l-2 border-[#1D9BF0] pl-4 text-[15px] sm:pl-5">
      {plan.goal && <p><span className={`${mono} text-[11px] text-[#0A1F33]/45`}>Goal </span>{plan.goal}</p>}
      {plan.phases.length > 0 && (
        <ol className="space-y-3">
          {plan.phases.map((ph, i) => (
            <li key={i}>
              <p className="font-semibold">{i + 1}. {ph.name} {ph.duration && <span className={`${mono} text-xs font-normal ${muted}`}>· {ph.duration}</span>}</p>
              <ul className="mt-1 space-y-0.5 pl-4">{ph.steps.map((s, j) => <li key={j} className="list-disc marker:text-[#1D9BF0]">{s}</li>)}</ul>
            </li>
          ))}
        </ol>
      )}
      <List title="Blockers → fixes" items={plan.bottlenecks.map((b) => <>{b.bottleneck} <span className="text-[#1D9BF0]">→</span> {b.solution}</>)} />
      <List title="Success metrics" items={plan.success_metrics} />
      <List title="First week" items={plan.first_week} />
    </div>
  );
}

function Ideas({ ideas, plans }: { ideas: Idea[]; plans: Plan[] }) {
  const ranked = rankIdeas(ideas);
  const max = ranked[0]?.score || 1;
  const [open, setOpen] = useState(() => new Set([0]));
  const toggle = (i: number) => setOpen((o) => { const n = new Set(o); if (!n.delete(i)) n.add(i); return n; });
  return (
    <ol className="mt-2">
      {ranked.map((idea, i) => {
        const plan = planFor(plans, idea);
        const isOpen = !!plan && open.has(i);
        return (
          <li key={i} className={`border-b ${rule} py-6 last:border-0`}>
            <Reveal className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-2">
              <span className={`${mono} pt-1 text-sm text-[#0A1F33]/40`}>{String(i + 1).padStart(2, '0')}</span>
              <div className="min-w-0">
                <h3 className={`${display} text-xl font-semibold sm:text-2xl`}>{idea.title}</h3>
                <div className="mt-2 flex items-center gap-3">
                  <span className="block h-1.5 w-full max-w-60 overflow-hidden rounded-full bg-[#BFE3FA]/60"><Bar value={idea.score / max} delay={0.1 + i * 0.05} className="bg-[#1D9BF0]" /></span>
                  <span className={`${mono} text-sm font-medium`}>{idea.score}</span>
                </div>
                <p className={`${mono} mt-1 text-[11px] ${muted}`}>impact {idea.impact} · effort {idea.effort} · confidence {idea.confidence}</p>
                {idea.description && <p className="mt-3">{idea.description}</p>}
                {(idea.rationale || idea.evidence.length > 0) && <p className={`mt-1 ${muted}`}>{idea.rationale}<Cites ns={idea.evidence} /></p>}
                {plan && (
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={`plan-${i}`}
                    onClick={() => toggle(i)}
                    className={`${mono} ${focus} mt-3 text-xs text-[#0B6DB7] hover:underline`}
                  >
                    {isOpen ? 'Hide plan ↑' : 'Show plan ↓'}
                  </button>
                )}
              </div>
            </Reveal>
            {/* Outside Reveal: an open plan can be taller than Reveal's 30%-visible threshold allows. */}
            {plan && isOpen && <div className="ml-10"><PlanView plan={plan} id={`plan-${i}`} /></div>}
          </li>
        );
      })}
    </ol>
  );
}

function Competitors({ list }: { list: CompetitorIntel[] }) {
  const cell = 'min-w-0';
  const label = `${mono} block text-[11px] text-[#0A1F33]/45 lg:sr-only`;
  const cols = 'lg:grid lg:grid-cols-[1.1fr_1fr_1.2fr_1.2fr_1.2fr] lg:gap-5';
  return (
    <div className="mt-2 text-[15px]">
      <div aria-hidden className={`${mono} hidden border-b ${rule} py-2 text-[11px] text-[#0A1F33]/45 ${cols}`}>
        <span>Competitor</span><span>Pricing</span><span>Strengths</span><span>Weak spots</span><span>Latest launch</span>
      </div>
      <ul>
        {list.map((c, i) => {
          const launch = c.recent_launches[0];
          return (
            <li key={i} className={`border-b ${rule} py-4`}>
              <Reveal className={`space-y-2 lg:space-y-0 ${cols}`}>
                <div className={cell}>
                  <p className={`${display} text-lg font-semibold break-words`}>{c.name}<Cites ns={c.sources} /></p>
                  {c.website && <Ext url={c.website} className={`${mono} text-xs break-all ${muted}`}>{c.website.replace(/^https?:\/\/(www\.)?/, '')}</Ext>}
                </div>
                <div className={cell}><span className={label}>Pricing</span>{c.pricing || '—'}</div>
                <div className={cell}><span className={label}>Strengths</span>{c.strengths.join('; ') || '—'}</div>
                <div className={cell}><span className={label}>Weak spots</span><span className="text-[#B4431F]">{c.weaknesses.join('; ') || '—'}</span></div>
                <div className={cell}>
                  <span className={label}>Latest launch</span>
                  {launch ? <>{launch.what}{launch.when && <span className={`${mono} text-xs ${muted}`}> · {launch.when}</span>}<Cites ns={launch.source != null ? [launch.source] : []} /></> : '—'}
                </div>
              </Reveal>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// Categorical slots 1–8 of the dataviz reference palette, in fixed order (validated on white).
const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];

const money = (c: string, v: number) => `${c}${Number.isInteger(v) ? v : v.toFixed(2)}`;

/** A tick step of 1, 2 or 5 × 10ⁿ so the y-axis lands on readable prices. */
function niceStep(v: number) {
  const p = 10 ** Math.floor(Math.log10(v || 1));
  return ([1, 2, 5, 10].find((m) => m * p >= v) ?? 10) * p;
}

/** Starting price over time: one line per competitor, from their archived pricing pages. */
function PriceChart({ series }: { series: PriceSeries[] }) {
  const [hover, setHover] = useState<{ s: number; i: number } | null>(null);
  // One y-axis needs one currency: chart the most common one, list the rest below.
  const counts = series.reduce<Record<string, number>>((m, s) => ({ ...m, [s.currency]: (m[s.currency] ?? 0) + 1 }), {});
  const currency = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
  const shown = series.filter((s) => s.currency === currency);
  const other = series.filter((s) => s.currency !== currency);
  const all = shown.flatMap((s) => s.points);
  if (!all.length) return null;

  const W = 640, H = 260, L = 52, R = 118, T = 14, B = 30;
  const t = (at: string) => Date.parse(at);
  const t0 = Math.min(...all.map((p) => t(p.at))), t1 = Math.max(...all.map((p) => t(p.at)));
  const top = Math.max(...all.map((p) => p.value)) * 1.1;
  const step = niceStep(top / 4);
  const yMax = Math.ceil(top / step) * step;
  const x = (at: string) => (t1 === t0 ? (L + W - R) / 2 : L + ((t(at) - t0) / (t1 - t0)) * (W - L - R));
  const y = (v: number) => T + (1 - v / yMax) * (H - T - B);
  const yTicks = Array.from({ length: Math.round(yMax / step) + 1 }, (_, k) => k * step);
  const y0 = new Date(t0).getUTCFullYear(), y1 = new Date(t1).getUTCFullYear();
  const xTicks = y1 > y0
    ? Array.from({ length: y1 - y0 }, (_, k) => `${y0 + k + 1}-01-01`)
    : [...new Set([new Date(t0), new Date(t1)].map((d) => d.toISOString().slice(0, 10)))];

  // End labels, nudged apart so they never overlap.
  const ends = shown.map((s, k) => ({ k, y: y(s.points.at(-1)!.value) })).sort((a, b) => a.y - b.y);
  ends.forEach((e, j) => { if (j && e.y - ends[j - 1].y < 14) e.y = ends[j - 1].y + 14; });
  const endY = Object.fromEntries(ends.map((e) => [e.k, e.y]));

  const tip = hover && shown[hover.s]?.points[hover.i];
  return (
    <figure className="mt-5">
      <figcaption className={`${display} text-lg font-semibold`}>Starting price over time</figcaption>
      <p className={`mt-0.5 text-sm ${muted}`}>Lowest paid price on each archived pricing page ({currency}), per competitor. Hover a point for the date.</p>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {shown.map((s, k) => (
          <li key={s.competitor} className="flex items-center gap-1.5">
            <span aria-hidden className="h-0.5 w-4 rounded-full" style={{ background: SERIES[k % SERIES.length] }} />{s.competitor}
          </li>
        ))}
      </ul>
      <div className="relative mt-2">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full overflow-visible" role="img" aria-label={`Line chart of starting price over time for ${shown.map((s) => s.competitor).join(', ')}. The same data is in the table below.`}>
          {yTicks.map((v) => (
            <g key={v}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#0B3A5E" strokeOpacity={v ? 0.08 : 0.25} />
              <text x={L - 8} y={y(v)} dy="0.32em" textAnchor="end" className="fill-[#0A1F33]/55 text-[11px]">{money(currency, v)}</text>
            </g>
          ))}
          {xTicks.map((d) => (
            <text key={d} x={x(d)} y={H - 8} textAnchor="middle" className="fill-[#0A1F33]/55 text-[11px]">{xTicks.length > 2 || y1 > y0 ? d.slice(0, 4) : d.slice(0, 7)}</text>
          ))}
          {hover && tip && <line x1={x(tip.at)} x2={x(tip.at)} y1={T} y2={H - B} stroke="#0B3A5E" strokeOpacity={0.25} strokeDasharray="3 3" />}
          {shown.map((s, k) => {
            const c = SERIES[k % SERIES.length];
            const last = s.points.at(-1)!;
            return (
              <g key={s.competitor} opacity={hover && hover.s !== k ? 0.35 : 1}>
                <polyline points={s.points.map((p) => `${x(p.at)},${y(p.value)}`).join(' ')} fill="none" stroke={c} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                {s.points.map((p, i) => (
                  <circle key={i} cx={x(p.at)} cy={y(p.value)} r={hover?.s === k && hover.i === i ? 6 : 4} fill={c} stroke="#fff" strokeWidth={2} />
                ))}
                <line x1={x(last.at) + 7} x2={W - R + 10} y1={y(last.value)} y2={endY[k]} stroke={c} strokeOpacity={0.4} />
                <text x={W - R + 14} y={endY[k]} dy="0.32em" className="fill-[#0A1F33] text-[11px]">{s.competitor.length > 14 ? `${s.competitor.slice(0, 13)}…` : s.competitor}</text>
              </g>
            );
          })}
          {/* Hit targets, larger than the marks */}
          {shown.map((s, k) => s.points.map((p, i) => (
            <circle key={`${k}-${i}`} cx={x(p.at)} cy={y(p.value)} r={12} fill="transparent" onMouseEnter={() => setHover({ s: k, i })} onMouseLeave={() => setHover(null)} />
          )))}
        </svg>
        {hover && tip && (
          <div className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-md bg-white px-2.5 py-1.5 text-xs shadow-md ring-1 ring-[#0B3A5E]/10" style={{ left: `${(x(tip.at) / W) * 100}%`, top: `${(y(tip.value) / H) * 100 - 3}%` }}>
            <p className="font-semibold">{shown[hover.s].competitor}</p>
            <p className={muted}>{tip.at} · from <span className="font-semibold text-[#0A1F33]">{money(currency, tip.value)}</span>{tip.free && ' · free plan too'}</p>
          </div>
        )}
      </div>
      {other.length > 0 && <p className={`mt-1 text-sm ${muted}`}>Priced in another currency, so not on this chart: {other.map((s) => `${s.competitor} (${s.currency})`).join(', ')}.</p>}
      <details className="mt-2 text-sm">
        <summary className={`cursor-pointer ${muted}`}>Show as table</summary>
        <table className="mt-2 w-full text-left">
          <thead><tr className={`${mono} text-[11px] ${muted}`}><th className="py-1 font-normal">Competitor</th><th className="py-1 font-normal">Date</th><th className="py-1 font-normal">Starting price</th></tr></thead>
          <tbody>
            {series.flatMap((s) => s.points.map((p) => (
              <tr key={`${s.competitor}-${p.at}`} className={`border-t ${rule}`}><td className="py-1">{s.competitor}</td><td className={`${mono} py-1 text-xs`}>{p.at}</td><td className="py-1">{money(s.currency, p.value)}{p.free && <span className={muted}> + free plan</span>}<Cites ns={p.n ? [p.n] : []} /></td></tr>
            )))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/** One competitor's archived versions on a slider: scrub through time and see what the site said then. */
function History({ h }: { h: CompetitorHistory }) {
  // One stop per archive date; the pricing and home versions of that date are shown together.
  const dates = [...new Set(h.pages.map((p) => p.at))].sort();
  const [i, setI] = useState(dates.length - 1);
  const at = dates[Math.min(i, dates.length - 1)];
  const latest = (k: 'home' | 'pricing') => h.pages.filter((p) => p.kind === k && p.at <= at).at(-1);
  const home = latest('home'), pricing = latest('pricing');
  const id = `tm-${h.competitor.replace(/\W+/g, '-')}`;
  return (
    <div className={`border-b ${rule} py-6`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className={`${display} text-xl font-semibold`}>{h.competitor}</h3>
        <span className={`${mono} text-xs ${muted}`}>{dates.length} archived dates · {dates[0]?.slice(0, 7)} to {dates.at(-1)?.slice(0, 7)}</span>
      </div>
      {dates.length > 1 && (
        <div className="mt-3">
          <label htmlFor={id} className="sr-only">Archive date for {h.competitor}</label>
          <input id={id} type="range" min={0} max={dates.length - 1} value={Math.min(i, dates.length - 1)} onChange={(e) => setI(Number(e.target.value))} className="w-full accent-[#1D9BF0]" aria-valuetext={at} />
          <div className={`${mono} flex justify-between text-[10px] ${muted}`}>{dates.map((d) => <span key={d}>{d.slice(0, 7)}</span>)}</div>
        </div>
      )}
      <div className="mt-3 rounded-md bg-[#BFE3FA]/25 p-4 text-[15px]" aria-live="polite">
        <p className={`${mono} text-xs text-[#0B6DB7]`}>As of {at}</p>
        {home && <p className={`${display} mt-1 text-lg font-semibold`}>“{home.headline || 'no headline'}”<Cites ns={home.n ? [home.n] : []} /></p>}
        {pricing && (
          <p className="mt-2">
            <span className={`${mono} text-[11px] text-[#0A1F33]/45`}>Starting price </span>
            {(() => { const sp = startingPrice(pricing.prices); return sp ? <span className="font-semibold">{money(sp.currency, sp.value)}</span> : 'not shown'; })()}{pricing.free && <span className="ml-2 rounded bg-white px-1.5 py-0.5 text-xs ring-1 ring-[#1D9BF0]/30">free plan</span>}
            {pricing.plans.length > 0 && <span className={muted}> · {pricing.plans.join(', ')}</span>}<Cites ns={pricing.n ? [pricing.n] : []} />
          </p>
        )}
        {(home?.terms.length ?? 0) > 0 && <p className={`mt-2 text-sm ${muted}`}>Talks about: {[...new Set([...(home?.terms ?? []), ...(pricing?.terms ?? [])])].join(', ')}</p>}
      </div>
      {h.events.length > 0 && (
        <ol className="mt-4 space-y-1.5 text-[15px]">
          {h.events.map((e, k) => (
            <li key={k} className={`flex gap-3 ${e.at > at ? 'opacity-40' : ''}`}>
              <span className={`${mono} w-20 shrink-0 text-xs leading-6 ${muted}`} title={e.since ? `Between ${e.since} and ${e.at}` : undefined}>{e.since && Date.parse(e.at) - Date.parse(e.since) > 90 * 86400000 ? `${e.since.slice(0, 7)}–${e.at.slice(0, 7)}` : e.at}</span>
              <span className="min-w-0 break-words">{e.what}<Cites ns={e.n ? [e.n] : []} /></span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function PredictionRow({ p, outcome }: { p: Prediction; outcome?: boolean }) {
  const tone = p.status === 'hit' ? 'bg-[#1D9BF0] text-white' : p.status === 'miss' ? 'bg-[#B4431F]/15 text-[#B4431F]' : 'bg-[#0A1F33]/8 text-[#0A1F33]/60';
  return (
    <li className={`border-b ${rule} py-3 text-[15px]`}>
      <Reveal className="grid gap-1 sm:grid-cols-[minmax(0,1fr)_120px] sm:gap-4">
        <div className="min-w-0">
          <p><span className="font-semibold">{p.competitor}</span>: {p.claim}<Cites ns={p.evidence} /></p>
          {p.signals.length > 0 && <p className={`mt-0.5 text-sm ${muted}`}>Signals: {p.signals.join('; ')}</p>}
          {outcome && p.resolution && <p className={`mt-0.5 text-sm ${muted}`}>{p.resolution}</p>}
        </div>
        <div className={`${mono} text-xs`}>
          <p>by {p.by}</p>
          <div className="mt-1 flex items-center gap-2">
            <span className="block h-1.5 w-16 overflow-hidden rounded-full bg-[#BFE3FA]/60"><Bar value={p.probability} className="bg-[#1D9BF0]" /></span>
            <span>{Math.round(p.probability * 100)}%</span>
          </div>
          {outcome && <span className={`mt-1 inline-block rounded px-1.5 py-0.5 ${tone}`}>{p.status === 'open' ? 'unclear' : p.status}</span>}
        </div>
      </Reveal>
    </li>
  );
}

function TimeMachine({ tm }: { tm: TM }) {
  const b = tm.backtest;
  const judged = b ? b.hits + b.misses : 0;
  return (
    <div className="mt-2">
      <p className={`mt-2 text-[15px] ${muted}`}>Each competitor&apos;s homepage and pricing page over time, read from the Wayback Machine through Olostep. Drag the slider to see what they said and charged on that date.</p>
      <PriceChart series={priceSeries(tm.histories)} />
      {tm.histories.filter((h) => h.pages.length).map((h) => <History key={h.competitor} h={h} />)}
      {tm.forecast.length > 0 && (
        <div className="mt-8">
          <h3 className={`${display} text-xl font-semibold`}>What they will likely do next</h3>
          <ul className="mt-2">{tm.forecast.map((p) => <PredictionRow key={p.id} p={p} />)}</ul>
        </div>
      )}
      {b && (
        <div className="mt-8">
          <h3 className={`${display} text-xl font-semibold`}>Backtest: would this have worked a year ago?</h3>
          <p className="mt-2 text-[15px]">
            Given only pages archived up to <strong>{b.cutoff}</strong>, the agent made {b.predictions.length} calls. A separate judge model checked them against what the sites showed by {b.horizon}:
          </p>
          <p className={`${display} mt-3 text-3xl font-semibold`}>
            {b.hits} of {judged || b.predictions.length} judged calls hit
            {b.brier != null && <span className={`${mono} ml-3 align-middle text-sm font-normal ${muted}`}>Brier {b.brier} over {judged} scored vs {b.baselineBrier} for coin-flip guessing{judged < 5 ? ' (too few to judge)' : ''}</span>}
          </p>
          <ul className="mt-2">{b.predictions.map((p) => <PredictionRow key={p.id} p={p} outcome />)}</ul>
          {(b.skipped?.length ?? 0) > 0 && <p className={`mt-2 text-sm ${muted}`}>Not in the backtest: {b.skipped!.join('; ')}.</p>}
        </div>
      )}
      {tm.ledger.total > 0 && (
        <p className={`${mono} mt-4 text-[11px] ${muted}`}>
          Ledger: {tm.ledger.total} predictions on record · {tm.ledger.open} open · {tm.ledger.hits} hit · {tm.ledger.misses} missed{tm.ledger.resolvedNow ? ` · ${tm.ledger.resolvedNow} resolved this run` : ''} · hash-chained
        </p>
      )}
      {tm.note && <p className={`mt-2 text-sm ${muted}`}>{tm.note}</p>}
    </div>
  );
}

/** Render **bold** from the change strings. */
const bold = (s: string) => s.split('**').map((p, i) => (i % 2 ? <strong key={i}>{p}</strong> : p));

function Sources({ sources }: { sources: string[] }) {
  const { hot } = useContext(Hot);
  return (
    <ol className={`${mono} mt-3 text-[13px]`}>
      {sources.map((url, i) => {
        const s = sourceFor(sources, i + 1)!;
        const path = isWeb(url) ? url.replace(/^https?:\/\/[^/]+/i, '') : '';
        return (
          <li key={i} id={`src-${i + 1}`} className={`flex min-w-0 scroll-mt-24 gap-3 rounded px-2 py-1.5 transition-colors ${hot === i + 1 ? 'bg-[#1D9BF0]/12 ring-1 ring-[#1D9BF0]/40' : ''}`}>
            <span className="shrink-0 text-[#0B6DB7]">[{i + 1}]</span>
            <Ext url={url} className="min-w-0 truncate"><span className="text-[#0A1F33]">{s.host}</span><span className="text-[#0A1F33]/45">{path}</span></Ext>
          </li>
        );
      })}
    </ol>
  );
}

function Index({ sections }: { sections: { id: string; label: string }[] }) {
  const [active, setActive] = useState(sections[0]?.id);
  useEffect(() => {
    const io = new IntersectionObserver(
      (es) => es.forEach((e) => e.isIntersecting && setActive(e.target.id.replace('brief-', ''))),
      { rootMargin: '-20% 0px -70% 0px' },
    );
    sections.forEach((s) => { const el = document.getElementById(`brief-${s.id}`); if (el) io.observe(el); });
    // The last section may be too short to reach the band: mark it active at the page bottom.
    const last = sections.at(-1)?.id;
    const onScroll = () => { if (last && innerHeight + scrollY >= document.documentElement.scrollHeight - 4) setActive(last); };
    addEventListener('scroll', onScroll, { passive: true });
    return () => { io.disconnect(); removeEventListener('scroll', onScroll); };
  }, [sections]);
  return (
    <nav aria-label="Brief sections" className="sticky top-6 hidden lg:block">
      <ul className={`${mono} space-y-1 border-l ${rule} text-xs`}>
        {sections.map((s) => (
          <li key={s.id}>
            <a
              href={`#brief-${s.id}`}
              aria-current={active === s.id ? 'true' : undefined}
              className={`${focus} -ml-px block border-l-2 py-1 pl-3 transition-colors ${active === s.id ? 'border-[#1D9BF0] text-[#0A1F33]' : 'border-transparent text-[#0A1F33]/45 hover:text-[#0A1F33]'}`}
            >
              {s.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export default function Brief({ final, onCopy, onDownload, copied, notion }: { final: StrategyFinal; onCopy(): void; onDownload(): void; copied: boolean; notion?: ReactNode }) {
  const { profile, competitors, analysis: a, plans, changes, cost, quality } = final.strategy;
  const [hot, setHot] = useState<number | null>(null);
  const [sections] = useState(() => sectionsFor(final.strategy, final.sources.length));
  const has = new Set(sections.map((s) => s.id));
  const btn = `${mono} ${focus} inline-flex items-center gap-1.5 text-xs text-[#0A1F33]/60 hover:text-[#0A1F33]`;

  return (
    <Hot.Provider value={{ sources: final.sources, hot, setHot }}>
      <article className="grid gap-10 lg:grid-cols-[150px_minmax(0,1fr)]">
        <aside><Index sections={sections} /></aside>
        <div className="min-w-0 max-w-3xl">
          <header>
            <p className={`${mono} flex items-center gap-2 text-xs text-[#0B6DB7]`}><span className="size-1.5 rounded-full bg-[#1D9BF0]" />Strategy brief</p>
            <h2 className={`${display} mt-3 text-3xl font-semibold sm:text-4xl`}>{profile.name}</h2>
            {profile.one_liner && <p className={`mt-1 ${muted}`}>{profile.one_liner}<Cites ns={profile.sources} /></p>}
            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
              <p className={`${mono} text-xs ${muted}`}>
                {competitors.length} competitors · {final.sources.length} sources · {final.credits ?? cost.credits} credits · {duration(cost.ms)}
              </p>
              <button type="button" onClick={onCopy} className={btn}>{copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}{copied ? 'Copied' : 'Copy Markdown'}</button>
              <button type="button" onClick={onDownload} className={btn}><DownloadIcon className="size-3.5" />Download .md</button>
              {notion}
            </div>
          </header>

          {has.has('summary') && (
            <Section id="summary">
              <Reveal><p className={`${display} mt-4 text-2xl leading-snug font-semibold sm:text-[1.9rem]`}>{a.summary}</p></Reveal>
            </Section>
          )}

          {has.has('ideas') && <Section id="ideas"><Ideas ideas={a.ideas} plans={plans} /></Section>}

          {has.has('market') && (
            <Section id="market">
              <dl className={`mt-3 border-t ${rule}`}>
                {a.feature_gaps.map((g, i) => (
                  <Row key={`g${i}`} k="Gap">{g.gap}{g.who_has_it.length > 0 && <span className={muted}> · has it: {g.who_has_it.join(', ')}</span>}<Cites ns={g.evidence} /></Row>
                ))}
                {a.switching_opportunities.map((s, i) => (
                  <Row key={`s${i}`} k={`Switch from ${s.from}`}>
                    <span className="text-[#B4431F]">{s.pain}</span> <span className="text-[#1D9BF0]">→</span> {s.pitch}<Cites ns={s.evidence} />
                  </Row>
                ))}
                {a.pricing_opportunities.map((p, i) => <Row key={`p${i}`} k="Pricing">{p.insight}<Cites ns={p.evidence} /></Row>)}
              </dl>
            </Section>
          )}

          {has.has('competitors') && <Section id="competitors"><Competitors list={competitors} /></Section>}

          {has.has('timemachine') && final.strategy.timemachine && <Section id="timemachine"><TimeMachine tm={final.strategy.timemachine} /></Section>}

          {has.has('changes') && (
            <Section id="changes">
              <ul className="mt-3 space-y-2 text-[15px]">
                {changes.map((c, i) => {
                  const gone = /^No longer/i.test(c);
                  return (
                    <li key={i}>
                      <Reveal className="flex gap-3">
                        <span aria-label={gone ? 'removed' : 'added'} className={`${mono} w-3 shrink-0 ${gone ? 'text-[#B4431F]' : 'text-[#1D9BF0]'}`}>{gone ? '−' : '+'}</span>
                        <span className="min-w-0 break-words">{bold(c)}</span>
                      </Reveal>
                    </li>
                  );
                })}
              </ul>
            </Section>
          )}

          {has.has('sources') && <Section id="sources"><Sources sources={final.sources} /></Section>}

          <footer className={`${mono} mt-14 border-t ${rule} pt-4 text-[11px] text-[#0A1F33]/50`}>
            {quality.kept} claims kept · {quality.dropped} dropped by the check step · {cost.olostepCalls} web calls · {cost.llmCalls} analysis steps
          </footer>
        </div>
      </article>
    </Hot.Provider>
  );
}
