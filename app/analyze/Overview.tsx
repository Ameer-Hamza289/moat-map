'use client';
// The Report tab: what changed since the last visit, where the plan stands, what to do next,
// and the research turned into views the chat's brief doesn't have (bets, scorecard, opportunities, watch list).
import { useMemo } from 'react';
import { ArrowRightIcon } from 'lucide-react';
import type { StrategyFinal } from '@/lib/strategy';
import { actionItemsOf, latestUpdate } from './action-items';
import { ItemRow, useDone } from './ActionItems';
import { quadrantOf, rankIdeas, type Quadrant } from './brief-data';
import type { SinceVisit, Turn } from './chat';

const mono = 'font-[family-name:var(--font-mono)]';
const rule = 'border-[#0B3A5E]/10';
const muted = 'text-[#0A1F33]/55';
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D9BF0]';
const card = `rounded-2xl border ${rule} bg-white p-4`;
const label = `${mono} text-[11px] tracking-wider text-[#0B6DB7] uppercase`;
const link = `inline-flex items-center gap-1 rounded-sm text-sm font-semibold text-[#1D9BF0] hover:underline ${focus}`;

const QUADRANTS: { q: Quadrant; title: string; hint: string; tone: string }[] = [
  { q: 'quick', title: 'Quick wins', hint: 'High impact, low effort: start here', tone: 'bg-[#E8F5FE] border-[#1D9BF0]/30' },
  { q: 'bet', title: 'Big bets', hint: 'High impact, more work: plan these', tone: 'bg-white' },
  { q: 'extra', title: 'Easy extras', hint: 'Low effort, smaller payoff', tone: 'bg-white' },
  { q: 'skip', title: 'Not now', hint: 'Lots of work for little payoff', tone: 'bg-[#F6F8FA]' },
];

export default function Overview({ turns, final, since, chatId, onActions, onChat }: { turns: Turn[]; final: StrategyFinal; since: SinceVisit | null; chatId?: string; onActions(): void; onChat(): void }) {
  const items = useMemo(() => actionItemsOf(turns), [turns]);
  const [done, toggle] = useDone(chatId);
  const finished = items.filter((i) => done.has(i.id)).length;
  const next = items.filter((i) => !done.has(i.id) && !i.held).slice(0, 3);
  const { analysis: a, competitors, timemachine } = final.strategy;
  const ideas = rankIdeas(a.ideas);
  const update = latestUpdate(turns);
  const held = new Set((update?.on_hold ?? []).map((t) => t.toLowerCase().trim()));
  const isHeld = (title: string) => held.has(title.toLowerCase().trim());
  const top = ideas.find((i) => !isHeld(i.title)) ?? ideas[0];
  const opportunities = a.feature_gaps.length + a.switching_opportunities.length + a.pricing_opportunities.length;
  const watch = (timemachine?.forecast ?? []).filter((p) => p.status === 'open').sort((x, y) => x.by.localeCompare(y.by));
  const news = since ? since.turns + since.changes.length + since.events.length : 0;

  return (
    <div className="mb-8 space-y-4">
      {since && (
        <section aria-label="Since your last visit" className={`${card} ${news ? 'border-l-4 border-l-[#1D9BF0]' : ''}`}>
          <h2 className="text-sm font-semibold">Since your last visit <span className={`font-normal ${muted}`}>· {new Date(since.at).toLocaleDateString()}</span></h2>
          {news ? (
            <ul className="mt-2 space-y-1 text-sm">
              {since.turns > 0 && <li>{since.turns} new {since.turns === 1 ? 'message' : 'messages'} in this chat</li>}
              {since.changes.map((c, i) => <li key={`c${i}`}>{c}</li>)}
              {since.events.map((e, i) => <li key={`e${i}`}><b>{e.competitor}</b>: {e.what} <span className={muted}>({e.at.slice(0, 10)})</span></li>)}
            </ul>
          ) : <p className={`mt-1 text-sm ${muted}`}>No competitor changes yet. Ask for a fresh run in Chat to check again.</p>}
        </section>
      )}

      {update && (
        <section aria-labelledby="direction-h" className={`${card} border-l-4 border-l-[#0A1F33]`}>
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="direction-h" className={label}>Current direction</h2>
            <span className={`text-xs ${muted}`}>from your chat · {new Date(update.at).toLocaleDateString()}</span>
          </div>
          <p className="mt-2 text-[15px] font-semibold">{update.decision}</p>
          <dl className="mt-2 grid gap-1 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-3">
            {update.focus && <><dt className={muted}>Focus</dt><dd>{update.focus}</dd></>}
            {update.on_hold.length > 0 && <><dt className={muted}>On hold</dt><dd>{update.on_hold.join(', ')}</dd></>}
          </dl>
        </section>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className={card}>
          <p className={label}>Plan progress</p>
          <p className="mt-2 text-2xl font-semibold">{finished}<span className={`text-base font-normal ${muted}`}>/{items.length} done</span></p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#BFE3FA]/50"><div className="h-full rounded-full bg-[#1D9BF0]" style={{ width: `${items.length ? (finished / items.length) * 100 : 0}%` }} /></div>
        </div>
        <div className={card}>
          <p className={label}>{update?.focus ? 'Current focus' : 'Top idea'}</p>
          <p className="mt-2 line-clamp-2 text-[15px] leading-snug font-semibold">{update?.focus || top?.title || '—'}</p>
          {!update?.focus && top && <p className={`${mono} mt-1 text-xs ${muted}`}>score {top.score}</p>}
        </div>
        <div className={card}>
          <p className={label}>Competitors tracked</p>
          <p className="mt-2 text-2xl font-semibold">{competitors.length}</p>
          <p className={`mt-1 truncate text-xs ${muted}`}>{competitors.map((c) => c.name).join(', ')}</p>
        </div>
        <div className={card}>
          <p className={label}>Openings found</p>
          <p className="mt-2 text-2xl font-semibold">{opportunities}</p>
          <p className={`mt-1 text-xs ${muted}`}>{a.feature_gaps.length} gaps · {a.switching_opportunities.length} switching · {a.pricing_opportunities.length} pricing</p>
        </div>
      </div>

      {next.length > 0 && (
        <section aria-labelledby="next-up-h" className={card}>
          <div className="flex items-center justify-between px-2">
            <h2 id="next-up-h" className={label}>Next up</h2>
            <button type="button" onClick={onActions} className={link}>All actions<ArrowRightIcon className="size-3.5" /></button>
          </div>
          <ul className={`mt-1 divide-y ${rule}`}>{next.map((i) => <ItemRow key={i.id} i={i} done={false} onToggle={() => toggle(i.id)} />)}</ul>
        </section>
      )}

      {ideas.length > 0 && (
        <section aria-labelledby="bets-h" className={card}>
          <h2 id="bets-h" className={label}>Where to bet</h2>
          <p className={`mt-1 text-sm ${muted}`}>Each idea placed by impact and effort (both 1–5).</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {QUADRANTS.map(({ q, title, hint, tone }) => {
              const list = ideas.filter((i) => quadrantOf(i) === q);
              return (
                <div key={q} className={`rounded-xl border ${rule} p-3 ${tone}`}>
                  <p className="text-sm font-semibold">{title} <span className={`${mono} text-xs font-normal ${muted}`}>{list.length}</span></p>
                  <p className={`text-xs ${muted}`}>{hint}</p>
                  {list.length ? (
                    <ul className="mt-2 space-y-1.5">
                      {list.map((i) => (
                        <li key={i.title} className="flex items-baseline justify-between gap-3 text-sm">
                          <span className={`min-w-0 ${isHeld(i.title) ? `line-through ${muted}` : ''}`}>{i.title}{isHeld(i.title) && <span className="ml-1.5 rounded bg-[#EEF2F5] px-1 text-[11px] no-underline">on hold</span>}</span>
                          <span className={`${mono} shrink-0 text-[11px] ${muted}`}>I{i.impact} · E{i.effort}</span>
                        </li>
                      ))}
                    </ul>
                  ) : <p className={`mt-2 text-sm ${muted}`}>None</p>}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {competitors.length > 0 && (
        <section aria-labelledby="score-h" className={card}>
          <h2 id="score-h" className={label}>Competitor scorecard</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[620px] text-left text-sm">
              <thead className={`${mono} text-[11px] ${muted}`}>
                <tr className={`border-b ${rule}`}><th className="py-2 pr-3 font-normal">Competitor</th><th className="py-2 pr-3 font-normal">Pricing</th><th className="py-2 pr-3 font-normal">Their edge</th><th className="py-2 pr-3 font-normal">Weak spot to win on</th><th className="py-2 font-normal">Launches</th></tr>
              </thead>
              <tbody className={`divide-y ${rule} align-top`}>
                {competitors.map((c) => (
                  <tr key={c.name}>
                    <td className="py-2.5 pr-3 font-semibold">{c.name}</td>
                    <td className={`py-2.5 pr-3 ${muted}`}><span className="line-clamp-2">{c.pricing || '—'}</span></td>
                    <td className="py-2.5 pr-3">{c.strengths[0] ?? '—'}</td>
                    <td className="py-2.5 pr-3 text-[#B4431F]">{c.weaknesses[0] ?? '—'}</td>
                    <td className={`${mono} py-2.5 text-center`}>{c.recent_launches.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {opportunities > 0 && (
        <section aria-labelledby="open-h" className="grid gap-4 lg:grid-cols-3">
          <h2 id="open-h" className="sr-only">Openings</h2>
          {[
            { t: 'Feature gaps', rows: a.feature_gaps.map((g) => ({ k: g.gap, main: g.gap, sub: g.who_has_it.length ? `Has it: ${g.who_has_it.join(', ')}` : '' })) },
            { t: 'Customers to win', rows: a.switching_opportunities.map((o) => ({ k: o.from + o.pain, main: o.pain, sub: `From ${o.from}` })) },
            { t: 'Pricing openings', rows: a.pricing_opportunities.map((o) => ({ k: o.insight, main: o.insight, sub: '' })) },
          ].map(({ t, rows }) => (
            <div key={t} className={card}>
              <p className={label}>{t} <span className={muted}>{rows.length}</span></p>
              {rows.length ? (
                <ul className="mt-2 space-y-2.5 text-sm">
                  {rows.slice(0, 3).map((r) => <li key={r.k}><span className="line-clamp-3">{r.main}</span>{r.sub && <span className={`mt-0.5 block text-xs ${muted}`}>{r.sub}</span>}</li>)}
                </ul>
              ) : <p className={`mt-2 text-sm ${muted}`}>None found</p>}
              {rows.length > 3 && <p className={`mt-2 text-xs ${muted}`}>+{rows.length - 3} more in the full brief</p>}
            </div>
          ))}
        </section>
      )}

      {watch.length > 0 && (
        <section aria-labelledby="watch-h" className={card}>
          <h2 id="watch-h" className={label}>Competitor watch</h2>
          <p className={`mt-1 text-sm ${muted}`}>Moves we expect, from each competitor's history. Checked again on the next run.</p>
          <ul className={`mt-2 divide-y ${rule}`}>
            {watch.map((p) => (
              <li key={p.id} className="flex items-start justify-between gap-4 py-2.5 text-sm">
                <span><b>{p.competitor}</b>: {p.claim}</span>
                <span className={`${mono} shrink-0 text-right text-xs ${muted}`}>by {p.by}<br />{Math.round(p.probability * 100)}% likely</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className={`text-center text-sm ${muted}`}>
        The full brief, with every source, is in the chat. <button type="button" onClick={onChat} className={link}>Open it<ArrowRightIcon className="size-3.5" /></button>
      </p>
    </div>
  );
}
