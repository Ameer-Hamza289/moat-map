'use client';
// Live run view as a log: lines appear one at a time as the agent works (a stage heading when a stage starts,
// then each call with who ran it, what it did and its result). No vendor names on screen.
import { useEffect, useRef, useState } from 'react';
import type { CallView, LogLine, RunView as View } from './run-view';
import { duration } from './Brief';

const mono = 'font-[family-name:var(--font-mono)]';
const rule = 'border-[#0B3A5E]/10';
const muted = 'text-[#0A1F33]/55';
const focus = 'rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D9BF0]';

// Keyframes live here so the component stays self-contained; reduced motion turns them all off.
const CSS = `
@keyframes rl-in { from { opacity: 0; transform: translateY(3px) } to { opacity: 1; transform: none } }
@keyframes rl-blink { 50% { opacity: 0 } }
@keyframes rl-pulse { 50% { opacity: .35 } }
@keyframes rl-sh { from { background-position: 100% 0 } to { background-position: -100% 0 } }
.rl-in { animation: rl-in .22s ease-out both; }
.rl-cur { animation: rl-blink 1s steps(1) infinite; }
.rl-pulse { animation: rl-pulse 1.4s ease-in-out infinite; }
.rl-sh { background: linear-gradient(90deg, rgba(10,31,51,.55) 30%, #0A1F33 50%, rgba(10,31,51,.55) 70%); background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; animation: rl-sh 1.8s linear infinite; }
.rl-sum { list-style: none; } .rl-sum::-webkit-details-marker { display: none; }
@media (prefers-reduced-motion: reduce) { .rl-in, .rl-cur, .rl-pulse, .rl-sh { animation: none; } .rl-sh { color: rgba(10,31,51,.55); background: none; } }
`;

// "1 web call", "3 web calls"; a zero count is left out ("") unless keepZero.
export const count = (n: number, word: string, keepZero = false) => (n || keepZero ? `${n} ${word}${n === 1 ? '' : 's'}` : '');

const clock = (ms: number) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const secs = (ms: number) => (ms < 10000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms / 1000)}s`);

/** Lines already on screen at mount show at once; new ones are let in one at a time, even when a burst arrives. */
function useReveal(total: number, live: boolean) {
  const [n, setN] = useState(total);
  useEffect(() => {
    if (!live) { setN(total); return; }
    if (n >= total) return;
    const id = setTimeout(() => setN((x) => x + 1), 180);
    return () => clearTimeout(id);
  }, [n, total, live]);
  return Math.min(n, total);
}

const TAG = {
  olostep: { text: 'web', cls: 'text-[#0B6DB7]' },
  llm: { text: 'ai', cls: 'text-[#9A5B0B]' },
  both: { text: 'web+ai', cls: 'text-[#0B6DB7]' },
  code: { text: 'check', cls: muted },
} as const;

function Time({ at }: { at?: number }) {
  return <span className={`${muted} tabular-nums`}>{at != null ? clock(at) : ''}</span>;
}

function Cursor() {
  return <span aria-hidden="true" className="rl-cur ml-0.5 inline-block h-[1.05em] w-[.5em] translate-y-[2px] bg-[#0A1F33]/70" />;
}

function Output({ c, elapsedMs }: { c: CallView; elapsedMs: number }) {
  const meta = [c.credits ? `${c.credits} cr` : '', c.ms != null && c.ms >= 100 ? secs(c.ms) : ''].filter(Boolean).join(' · ');
  if (c.status === 'working') {
    const live = c.at != null ? ` ${secs(Math.max(0, elapsedMs - c.at))}` : '';
    return <><span className="rl-sh">running{live}</span><Cursor /></>;
  }
  if (c.status === 'stopped') return <span className={muted}>stopped</span>;
  if (c.status === 'failed') return <span className="text-[#B4431F]">failed{c.summary ? `: ${c.summary}` : ''}</span>;
  return <><span className="text-[#0A1F33]/85">{c.summary ?? 'ok'}</span>{meta && <span className={muted}> · {meta}</span>}</>;
}

const ROW = 'grid grid-cols-[2.6rem_3.4rem_minmax(0,1fr)] gap-x-2';

function Call({ c, elapsedMs }: { c: CallView; elapsedMs: number }) {
  const tag = TAG[c.actor];
  const pre = `overflow-auto rounded-lg border ${rule} bg-white p-2.5 text-[11.5px] leading-normal whitespace-pre-wrap break-words`;
  const small = `mb-1 block text-[10.5px] tracking-[.08em] uppercase ${muted}`;
  return (
    <details>
      <summary className={`rl-sum cursor-pointer ${ROW} rounded-md px-1 hover:bg-[#0A1F33]/[0.03] ${focus}`} title={c.label}>
        <Time at={c.at} />
        <span className={tag.cls}>{tag.text}</span>
        <span className="min-w-0">
          <span className="block truncate"><span className="font-semibold text-[#0A1F33]">{c.verb.toLowerCase()}</span> <span className={muted}>{c.target || c.label}</span></span>
          <span className="block break-words"><span className={muted}>→ </span><Output c={c} elapsedMs={elapsedMs} /></span>
        </span>
      </summary>
      <div className="mt-1.5 mb-2 grid gap-2.5 pl-[6.6rem] sm:grid-cols-2">
        <div><small className={small}>Input</small><pre className={pre}>{JSON.stringify(c.input, null, 2)}</pre></div>
        <div><small className={small}>Result</small><pre className={pre}>{c.summary ?? (c.status === 'working' ? 'running…' : 'no result')}{c.credits != null ? `\n${c.credits} credit${c.credits === 1 ? '' : 's'}` : ''}</pre></div>
      </div>
    </details>
  );
}

function Line({ l, elapsedMs }: { l: LogLine; elapsedMs: number }) {
  if (l.type === 'stage') return <p className={`mt-2.5 mb-1 px-1 font-semibold text-[#0A1F33] first:mt-0`}><span className={muted}>── </span>{l.label}</p>;
  if (l.type === 'call') return <Call c={l.call} elapsedMs={elapsedMs} />;
  if (l.type === 'think') return (
    <p className={`${ROW} px-1`} title={l.text}><Time at={l.at} /><span className={TAG.llm.cls}>ai</span><span className={`min-w-0 truncate italic ${muted}`}>thinking: {l.text}</span></p>
  );
  return <p className={`${ROW} px-1`}><Time at={l.at} /><span className={l.warn ? 'text-[#B4431F]' : muted}>{l.warn ? 'warn' : 'note'}</span><span className={`min-w-0 break-words ${l.warn ? 'text-[#0A1F33]/85' : muted}`}>{l.text}</span></p>;
}

export default function RunView({ view, running, elapsedMs, credits, finalCost, done, collapsed, onToggle }: {
  view: View; running: boolean; elapsedMs: number; credits: number;
  finalCost?: { olostepCalls: number; llmCalls: number; ms: number; credits: number };
  sources?: number; done: boolean; collapsed: boolean; onToggle: () => void; compact?: boolean;
}) {
  const strategy = view.stages.length > 0;
  const cr = finalCost?.credits ?? credits;
  const ms = finalCost?.ms ?? elapsedMs;
  const shown = useReveal(view.lines.length, running);
  const lines = view.lines.slice(0, shown);
  const waiting = running && (shown < view.lines.length || !view.calls.some((c) => c.status === 'working'));
  const [who, what] = view.caption ? [view.caption.split(' · ')[0], view.caption.slice(view.caption.indexOf(' · ') + 3)] : ['', ''];

  // Follow the newest line while running, unless the reader scrolled up to look at something.
  const box = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  useEffect(() => { const b = box.current; if (b && running && atEnd.current) b.scrollTop = b.scrollHeight; }, [shown, running, elapsedMs]);

  return (
    <section className="min-w-0 text-[13px]">
      <style>{CSS}</style>
      {running && (
        <p role="status" className={`flex items-center gap-3 pb-2.5 ${muted}`} title={view.caption ?? undefined}>
          <span aria-hidden="true" className="rl-pulse size-2 shrink-0 rounded-full bg-[#1D9BF0]" />
          <span className="min-w-0 flex-1 truncate">{view.caption ? <><b className="font-semibold text-[#0A1F33]">{who}</b> · {what}</> : <span className="rl-sh">Working…</span>}</span>
          <span className={`${mono} shrink-0 text-xs tabular-nums`}>{clock(ms)} · {view.creditCap != null ? `${cr} of ${view.creditCap} credits` : count(cr, 'credit', true)}</span>
        </p>
      )}

      {done && (
        <div className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b ${rule} pb-3 text-sm`}>
          <span><b>Done</b>{strategy ? ' · 6 stages, every claim checked' : view.calls.length ? ` · ${count(view.calls.length, 'step')}` : ''}</span>
          <span className={`${mono} flex flex-wrap items-center gap-x-2 text-xs ${muted}`}>
            <span>{[count(finalCost?.olostepCalls ?? view.olostepCalls, 'web call'), count(finalCost?.llmCalls ?? view.llmCalls, 'analysis step'), count(cr, 'credit'), duration(ms)].filter(Boolean).join(' · ')}</span>
            <button type="button" onClick={onToggle} aria-expanded={!collapsed} className={`${focus} text-[#1D9BF0] hover:underline`}>{collapsed ? 'Show log' : 'Hide log'}</button>
          </span>
        </div>
      )}

      {!collapsed && (lines.length > 0 || running) && (
        <div
          ref={box} role="log" aria-label="Run log" aria-live="off"
          onScroll={(e) => { const b = e.currentTarget; atEnd.current = b.scrollHeight - b.scrollTop - b.clientHeight < 40; }}
          className={`${mono} ${done ? 'mt-3' : ''} max-h-[22rem] overflow-y-auto rounded-xl border ${rule} bg-[#0A1F33]/[0.025] p-2.5 text-[12px] leading-[1.6]`}
        >
          {lines.map((l, i) => <div key={l.type === 'call' ? l.call.id : `${l.type}-${i}`} className="rl-in py-[3px]"><Line l={l} elapsedMs={elapsedMs} /></div>)}
          {waiting && <p className={`${ROW} px-1 py-[3px] ${muted}`}><span /><span /><span><Cursor /></span></p>}
        </div>
      )}
    </section>
  );
}
