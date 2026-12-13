'use client';
// The strategy result as one scrolling brief, in the landing's type-and-hairline style.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useReducedMotion } from 'motion/react';
import { CheckIcon, CopyIcon, DownloadIcon } from 'lucide-react';
import type { CompetitorIntel, Idea, Plan, StrategyFinal } from '@/lib/strategy';
import type { CompetitorHistory, Prediction, TimeMachine as TM } from '@/lib/timemachine';
import { Bar, Reveal } from '../(site)/motion';
import { planFor, priceRange, rankIdeas, sectionsFor, sourceFor, timelinePeriods, type Change, type Period } from './brief-data';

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

const month = (d: string) => new Date(d).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
/** "Jan 2023 → Jun 2025", or one date when the two archived copies are close together. */
const window_ = (p: Period) => (p.since && Date.parse(p.at) - Date.parse(p.since) > 90 * 86400000 ? `${month(p.since)} → ${month(p.at)}` : month(p.at));

const TAG: Record<Change['type'], [string, string]> = {
  price: ['Pricing', 'bg-[#1D9BF0]/12 text-[#0B6DB7]'],
  headline: ['Headline', 'bg-[#6a4ce2]/10 text-[#4B33B5]'],
  plans: ['Plans', 'bg-[#F2A33A]/15 text-[#8A5A0B]'],
  terms: ['Messaging', 'bg-[#0A1F33]/6 text-[#0A1F33]/70'],
  text: ['Change', 'bg-[#0A1F33]/6 text-[#0A1F33]/70'],
};

function Pill({ kind, children }: { kind: '+' | '−'; children: ReactNode }) {
  return (
    <span className={`${mono} inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs ${kind === '+' ? 'bg-[#E8F7EE] text-[#1F6B3A]' : 'bg-[#FDECEC] text-[#9B2C2C] line-through decoration-[#9B2C2C]/40'}`}>
      <span aria-hidden className="no-underline">{kind}</span>{children}
    </span>
  );
}

function ChangeRow({ c }: { c: Change }) {
  const [label, tone] = c.type === 'text' ? [c.label, TAG.text[1]] : TAG[c.type];
  const body = (() => {
    switch (c.type) {
      case 'price': return (
        <>
          <p>
            <span className={muted}>Price range </span><span className={`${mono} text-sm`}>{priceRange(c.from)}</span>
            <span className="mx-1.5 text-[#1D9BF0]">→</span><span className={`${mono} text-sm font-semibold`}>{priceRange(c.to)}</span>
            <span className={`ml-2 text-sm ${muted}`}>{[c.added.length && `${c.added.length} new`, c.removed.length && `${c.removed.length} removed`].filter(Boolean).join(' · ')}</span>
            <Cites ns={c.n ? [c.n] : []} />
          </p>
          {(c.added.length > 0 || c.removed.length > 0) && (
            <details className="group mt-1.5">
              <summary className={`cursor-pointer list-none text-sm text-[#0B6DB7] hover:underline [&::-webkit-details-marker]:hidden`}>
                <span className="group-open:hidden">Show price details</span><span className="hidden group-open:inline">Hide price details</span>
              </summary>
              <div className="mt-2 space-y-1.5">
                {c.added.length > 0 && <div className="flex flex-wrap items-center gap-1.5"><span className={`w-16 text-xs ${muted}`}>New</span>{c.added.map((p) => <Pill key={p} kind="+">{p}</Pill>)}</div>}
                {c.removed.length > 0 && <div className="flex flex-wrap items-center gap-1.5"><span className={`w-16 text-xs ${muted}`}>Removed</span>{c.removed.map((p) => <Pill key={p} kind="−">{p}</Pill>)}</div>}
              </div>
            </details>
          )}
        </>
      );
      case 'headline': return (
        <p>
          <span className={`${muted} line-through decoration-[#0A1F33]/25`}>“{c.from}”</span>
          <span className="mx-1.5 text-[#1D9BF0]">→</span>
          <span className="font-semibold">“{c.to}”</span><Cites ns={c.n ? [c.n] : []} />
        </p>
      );
      case 'plans': return (
        <p className="flex flex-wrap items-center gap-1.5">
          {c.added.map((p) => <Pill key={`+${p}`} kind="+">{p}</Pill>)}{c.removed.map((p) => <Pill key={`-${p}`} kind="−">{p}</Pill>)}<Cites ns={c.n ? [c.n] : []} />
        </p>
      );
      case 'terms': return (
        <p className="flex flex-wrap items-center gap-1.5">
          {c.started.length > 0 && <span className={`text-sm ${muted}`}>Now mentions</span>}{c.started.map((t) => <Pill key={`+${t}`} kind="+">{t}</Pill>)}
          {c.stopped.length > 0 && <span className={`text-sm ${muted} ${c.started.length ? 'ml-2' : ''}`}>Dropped</span>}{c.stopped.map((t) => <Pill key={`-${t}`} kind="−">{t}</Pill>)}
          <Cites ns={c.n} />
        </p>
      );
      case 'text': return <p>{c.text}<Cites ns={c.n ? [c.n] : []} /></p>;
    }
  })();
  return (
    <li className="grid gap-1 sm:grid-cols-[88px_minmax(0,1fr)] sm:gap-3">
      <span><span className={`${mono} inline-block rounded px-1.5 py-0.5 text-[10px] tracking-wider uppercase ${tone}`}>{label}</span></span>
      <div className="min-w-0 break-words text-[15px]">{body}</div>
    </li>
  );
}

/** What changed, one block per archive window, newest first. Windows after the slider's date are dimmed. */
function Timeline({ periods, at }: { periods: Period[]; at: string }) {
  return (
    <ol className="relative mt-5 space-y-5 border-l border-[#BFE3FA] pl-5">
      {periods.map((p) => (
        <li key={`${p.since}-${p.at}`} className={`relative transition-opacity ${p.at > at ? 'opacity-40' : ''}`}>
          <span aria-hidden className="absolute top-1.5 -left-[25px] size-2.5 rounded-full bg-[#1D9BF0] ring-4 ring-white" />
          <p className={`${mono} text-xs font-medium text-[#0B6DB7]`} title={p.since ? `Between archived copies of ${p.since} and ${p.at}` : p.at}>
            {window_(p)}<span className={`ml-2 font-normal ${muted}`}>{p.changes.length} {p.changes.length === 1 ? 'change' : 'changes'}</span>
          </p>
          <ul className="mt-2 space-y-2.5">{p.changes.map((c, k) => <ChangeRow key={k} c={c} />)}</ul>
        </li>
      ))}
    </ol>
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
        <span className={`${mono} text-xs ${muted}`}>{dates.length} archived {dates.length === 1 ? 'date' : 'dates'} · {dates[0]?.slice(0, 7)} to {dates.at(-1)?.slice(0, 7)}</span>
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
            <span className={`${mono} text-[11px] text-[#0A1F33]/45`}>Pricing </span>
            {pricing.prices.length ? <><span className={`${mono} font-semibold`}>{priceRange(pricing.prices)}</span><span className={`text-sm ${muted}`}> · {pricing.prices.length} {pricing.prices.length === 1 ? 'price' : 'prices'} listed</span></> : 'no prices shown'}{pricing.free && <span className="ml-2 rounded bg-white px-1.5 py-0.5 text-xs ring-1 ring-[#1D9BF0]/30">free plan</span>}
            {pricing.plans.length > 0 && <span className={muted}> · {pricing.plans.join(', ')}</span>}<Cites ns={pricing.n ? [pricing.n] : []} />
          </p>
        )}
        {(home?.terms.length ?? 0) > 0 && <p className={`mt-2 text-sm ${muted}`}>Talks about: {[...new Set([...(home?.terms ?? []), ...(pricing?.terms ?? [])])].join(', ')}</p>}
      </div>
      {h.events.length > 0 && <Timeline periods={timelinePeriods(h.events)} at={at} />}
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
    <nav aria-label="Brief sections" className="sticky top-16 hidden lg:block">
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
