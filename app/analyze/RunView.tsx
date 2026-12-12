'use client';
// The agent's work as a chat step list, the way Claude shows tool use: one plain-English line per step as it happens,
// a spinner while it runs, a check when done; click a step to see what it looked at and found. When the run ends the
// steps fold under one "Worked for…" line. No vendor names, tool names or raw input on screen.
import { useEffect, useState } from 'react';
import { AlertTriangleIcon, CheckIcon, ChevronRightIcon, CircleSlashIcon, Loader2Icon, SparklesIcon, XIcon } from 'lucide-react';
import type { CallView, LogLine, RunView as View } from './run-view';
import { duration } from './Brief';

const mono = 'font-[family-name:var(--font-mono)]';
const muted = 'text-[#0A1F33]/55';
const focus = 'rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D9BF0]';

const CSS = `
@keyframes rv-in { from { opacity: 0; transform: translateY(3px) } to { opacity: 1; transform: none } }
@keyframes rv-sh { from { background-position: 100% 0 } to { background-position: -100% 0 } }
.rv-in { animation: rv-in .22s ease-out both; }
.rv-sh { background: linear-gradient(90deg, rgba(10,31,51,.5) 30%, #0A1F33 50%, rgba(10,31,51,.5) 70%); background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; animation: rv-sh 1.8s linear infinite; }
.rv-sum { list-style: none; } .rv-sum::-webkit-details-marker { display: none; }
details[open] > .rv-sum .rv-chev { transform: rotate(90deg); }
@media (prefers-reduced-motion: reduce) { .rv-in, .rv-sh, .animate-spin { animation: none; } .rv-sh { color: rgba(10,31,51,.5); background: none; } }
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

/** The dot on the rail: what state this step is in. */
function Mark({ status }: { status: CallView['status'] | 'note' | 'warn' | 'think' }) {
  const base = 'absolute -left-[31px] top-[7px] grid size-[18px] place-items-center rounded-full ring-4 ring-[#F3F9FE]';
  if (status === 'working') return <span className={`${base} bg-white`}><Loader2Icon aria-label="Working" className="size-3.5 animate-spin text-[#1D9BF0]" /></span>;
  if (status === 'done') return <span className={`${base} bg-[#1D9BF0]/12`}><CheckIcon aria-label="Done" strokeWidth={3} className="size-3 text-[#0B6DB7]" /></span>;
  if (status === 'failed') return <span className={`${base} bg-[#B4431F]/10`}><XIcon aria-label="Failed" strokeWidth={3} className="size-3 text-[#B4431F]" /></span>;
  if (status === 'stopped') return <span className={`${base} bg-[#0A1F33]/6`}><CircleSlashIcon aria-label="Stopped" className="size-3 text-[#0A1F33]/50" /></span>;
  if (status === 'warn') return <span className={`${base} bg-[#9A5B0B]/10`}><AlertTriangleIcon aria-hidden className="size-3 text-[#9A5B0B]" /></span>;
  if (status === 'think') return <span className={`${base} bg-white`}><SparklesIcon aria-hidden className="size-3 text-[#0A1F33]/45" /></span>;
  return <span className={`${base} bg-white`}><span className="size-1.5 rounded-full bg-[#0A1F33]/30" /></span>;
}

function Step({ c, elapsedMs }: { c: CallView; elapsedMs: number }) {
  const time = c.status === 'working'
    ? (c.at != null ? secs(Math.max(0, elapsedMs - c.at)) : '')
    : c.ms != null && c.ms >= 100 ? secs(c.ms) : '';
  const found = c.status === 'working' ? 'Still working…' : c.status === 'stopped' ? 'Stopped before it finished.' : c.summary || (c.status === 'done' ? 'Done.' : 'It didn’t work this time.');
  const cost = [c.credits ? count(c.credits, 'credit') : '', time].filter(Boolean).join(' · ');
  return (
    <details className="group">
      <summary className={`rv-sum flex cursor-pointer items-baseline gap-2 py-1 pr-1 hover:text-[#0A1F33] ${focus}`}>
        <span className={`min-w-0 flex-1 truncate ${c.status === 'working' ? '' : 'text-[#0A1F33]/85'}`}>
          <span className={c.status === 'working' ? 'rv-sh font-medium' : 'font-medium'}>{c.label}</span>
          {c.target && <span className={`ml-1.5 ${muted}`}>{c.target}</span>}
        </span>
        <span className={`${mono} shrink-0 text-[11px] tabular-nums ${muted}`}>{time}</span>
        <ChevronRightIcon aria-hidden className="rv-chev size-3.5 shrink-0 self-center text-[#0A1F33]/35 transition-transform" />
      </summary>
      <dl className="mt-1 mb-2 grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 rounded-xl bg-white px-3.5 py-3 text-[13px] ring-1 ring-[#0B3A5E]/8">
        {c.target && <><dt className={muted}>Looked at</dt><dd className="break-words">{c.target}</dd></>}
        <dt className={muted}>{c.status === 'failed' ? 'What happened' : 'Found'}</dt>
        <dd className={`break-words ${c.status === 'failed' ? 'text-[#B4431F]' : ''}`}>{found}</dd>
        {cost && <><dt className={muted}>Cost</dt><dd className={`${mono} text-xs leading-5`}>{cost}</dd></>}
      </dl>
    </details>
  );
}

function Line({ l, elapsedMs }: { l: LogLine; elapsedMs: number }) {
  if (l.type === 'stage') return <p className={`pt-3 pb-0.5 text-[11px] font-semibold tracking-[.08em] uppercase ${muted}`}>{l.label}</p>;
  if (l.type === 'call') return <><Mark status={l.call.status} /><Step c={l.call} elapsedMs={elapsedMs} /></>;
  if (l.type === 'think') return <><Mark status="think" /><p className={`truncate py-1 italic ${muted}`} title={l.text}>{l.text}</p></>;
  return <><Mark status={l.warn ? 'warn' : 'note'} /><p className={`py-1 break-words ${l.warn ? 'text-[#0A1F33]/85' : muted}`}>{l.text}</p></>;
}

export default function RunView({ view, running, elapsedMs, credits, finalCost, done, collapsed, onToggle }: {
  view: View; running: boolean; elapsedMs: number; credits: number;
  finalCost?: { olostepCalls: number; llmCalls: number; ms: number; credits: number };
  sources?: number; done: boolean; collapsed: boolean; onToggle: () => void; compact?: boolean;
}) {
  const cr = finalCost?.credits ?? credits;
  const ms = finalCost?.ms ?? elapsedMs;
  const shown = useReveal(view.lines.length, running);
  const lines = view.lines.slice(0, shown);
  const open = running || !collapsed;
  const now = view.caption ? view.caption.slice(view.caption.indexOf(' · ') + 3) : null;
  const creditText = view.creditCap != null ? `${cr} of ${view.creditCap} credits` : count(cr, 'credit', true);
  const steps = view.calls.length;

  return (
    <section className="min-w-0 text-[14px] leading-6">
      <style>{CSS}</style>
      {running ? (
        <p role="status" className="flex items-center gap-2.5">
          <Loader2Icon aria-hidden className="size-4 shrink-0 animate-spin text-[#1D9BF0]" />
          <span className="rv-sh min-w-0 flex-1 truncate font-medium">{now ?? (steps ? 'Thinking about the next step' : 'Reading your message')}</span>
          <span className={`${mono} shrink-0 text-xs tabular-nums ${muted}`}>{clock(ms)} · {creditText}</span>
        </p>
      ) : (
        <button type="button" onClick={onToggle} aria-expanded={!collapsed} className={`group inline-flex items-center gap-1.5 text-[13px] ${muted} hover:text-[#0A1F33] ${focus}`}>
          <ChevronRightIcon aria-hidden className={`size-4 transition-transform ${collapsed ? '' : 'rotate-90'}`} />
          {[`${done ? 'Worked for' : 'Stopped after'} ${duration(ms)}`, count(steps, 'step'), count(cr, 'credit')].filter(Boolean).join(' · ')}
        </button>
      )}

      {open && lines.length > 0 && (
        <ol role="log" aria-label="What the agent did" aria-live="off" className="mt-2 ml-[9px] border-l border-[#0B3A5E]/12 pl-[22px]">
          {lines.map((l, i) => (
            <li key={l.type === 'call' ? l.call.id : `${l.type}-${i}`} className="rv-in relative">
              <Line l={l} elapsedMs={elapsedMs} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
