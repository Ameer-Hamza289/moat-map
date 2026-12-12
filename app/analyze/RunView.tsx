'use client';
// Live run view: the LLM ⇄ Olostep relay, stages with their calls, and a credit meter.
import type { CallView, RunView as View, StageView } from './run-view';
import { duration } from './Brief';

const mono = 'font-[family-name:var(--font-mono)]';
const display = 'font-[family-name:var(--font-display)] tracking-tight';
const rule = 'border-[#0B3A5E]/10';
const muted = 'text-[#0A1F33]/55';
const focus = 'rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D9BF0]';

// Keyframes live here so the component stays self-contained; reduced motion turns them all off.
const CSS = `
@keyframes rv-ride { from { left: 0 } to { left: calc(100% - 10px) } }
@keyframes rv-spin { to { transform: rotate(360deg) } }
@keyframes rv-sh { from { background-position: 100% 0 } to { background-position: -100% 0 } }
.rv-ride::after { content: ''; position: absolute; top: -4px; width: 10px; height: 10px; border-radius: 50%; background: #1D9BF0; animation: rv-ride 1.6s linear infinite; }
.rv-ride.rv-back::after { animation-direction: reverse; }
.rv-spin { animation: rv-spin .9s linear infinite; }
.rv-sh { background: linear-gradient(90deg, rgba(10,31,51,.55) 30%, #0A1F33 50%, rgba(10,31,51,.55) 70%); background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; animation: rv-sh 1.8s linear infinite; }
.rv-sum { list-style: none; } .rv-sum::-webkit-details-marker { display: none; }
@media (prefers-reduced-motion: reduce) { .rv-ride::after { animation: none; display: none; } .rv-spin, .rv-sh { animation: none; } .rv-sh { color: rgba(10,31,51,.55); background: none; } }
`;

const clock = (ms: number) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function Shim({ children }: { children: string }) {
  return <span className="rv-sh">{children}</span>;
}

function Node({ ic, title, sub, on }: { ic: string; title: string; sub: string; on: boolean }) {
  return (
    <div className="max-w-[88px] min-w-0 flex-1 text-center">
      <div className={`mx-auto mb-1.5 grid size-10 place-items-center rounded-xl border bg-white text-[13px] font-semibold ${mono} ${on ? 'border-[#1D9BF0] text-[#1D9BF0] shadow-[0_0_0_4px_rgba(29,155,240,.15)]' : rule}`}>{ic}</div>
      <b className="block truncate text-[13px]">{title}</b>
      <span className={`block truncate text-[11px] ${mono} ${muted}`}>{sub}</span>
    </div>
  );
}

function Edge({ on, back }: { on: boolean; back?: boolean }) {
  return <div className={`relative mx-1 mb-[26px] h-0.5 min-w-3 flex-1 sm:mx-1.5 ${on ? `rv-ride bg-gradient-to-r from-[#BFE3FA] to-[#1D9BF0] ${back ? 'rv-back' : ''}` : 'bg-[#0B3A5E]/10'}`} />;
}

function Chip({ actor }: { actor: string }) {
  if (actor === 'code') return null;
  const tags = actor === 'both' ? ['olostep', 'llm'] : [actor];
  return tags.map((t) => (
    <span key={t} className={`${mono} rounded-md px-1.5 py-px text-[10.5px] ${t === 'olostep' ? 'bg-[#1D9BF0]/10 text-[#0B3A5E]' : 'bg-[#F2A33A]/15 text-[#8a5410]'}`}>{t === 'olostep' ? 'Olostep' : 'LLM'}</span>
  ));
}

function StatusIcon({ status }: { status: StageView['status'] }) {
  const base = 'grid size-[18px] place-items-center rounded-full text-[11px]';
  if (status === 'done') return <span aria-label="done" className={`${base} bg-[#1D9BF0] text-white`}>✓</span>;
  if (status === 'working') return <span aria-label="working" className={`${base} rv-spin border-2 border-[#1D9BF0] border-t-transparent`} />;
  if (status === 'failed') return <span aria-label="failed" className={`${base} bg-[#F2A33A] text-white`}>✕</span>;
  if (status === 'stopped') return <span aria-label="stopped" className="mx-[3px] size-3 rounded-[2px] bg-[#0A1F33]/40" />;
  return <span aria-label="waiting" className={`${base} border-[1.5px] border-dashed border-[#0B3A5E]/30`} />;
}

function endpoint(c: CallView) {
  if (c.endpoint === 'LLM') return { text: `LLM · ${c.name.replace(/_/g, ' ')}`, cls: 'text-[#8a5410]' };
  if (c.endpoint.startsWith('/v1/')) return { text: `POST ${c.endpoint}`, cls: 'text-[#0B3A5E]' };
  return { text: c.endpoint, cls: muted };
}

function Result({ c }: { c: CallView }) {
  if (c.status === 'working') return <Shim>working…</Shim>;
  if (c.status === 'stopped') return <span className={muted}>stopped</span>;
  if (c.status === 'failed') return <span className="text-[#b4441c]">✕ {c.summary}</span>;
  return <span><span className="text-[#1D9BF0]">✓</span> {c.summary}</span>;
}

function Call({ c }: { c: CallView }) {
  const ep = endpoint(c);
  const pre = `${mono} overflow-auto rounded-[10px] border ${rule} bg-white p-2.5 text-[11.5px] leading-normal whitespace-pre-wrap break-words`;
  const small = `${mono} mb-1 block text-[10.5px] tracking-[.08em] uppercase ${muted}`;
  return (
    <details className="py-1.5 pl-3.5">
      <summary className={`rv-sum grid cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2.5 text-[13px] sm:grid-cols-[auto_minmax(0,1fr)_auto] ${focus}`}>
        <span className={`${mono} text-xs ${ep.cls}`}>{ep.text}</span>
        <span className={`${mono} min-w-0 truncate text-xs ${muted}`} title={c.target}>{c.target}</span>
        <span className="col-span-2 min-w-0 truncate text-[12.5px] sm:col-span-1 sm:max-w-[260px]">
          <Result c={c} />
        </span>
      </summary>
      <div className="mt-2 mb-1 grid gap-2.5 sm:grid-cols-2">
        <div><small className={small}>Input</small><pre className={pre}>{JSON.stringify(c.input, null, 2)}</pre></div>
        <div><small className={small}>Result</small><pre className={pre}>{c.summary ?? (c.status === 'working' ? 'working…' : 'no result')}{c.credits != null ? `\n${c.credits} credit${c.credits === 1 ? '' : 's'}` : ''}</pre></div>
      </div>
    </details>
  );
}

function Calls({ calls }: { calls: CallView[] }) {
  return <div className={`mb-3.5 ml-[34px] border-l ${rule}`}>{calls.map((c) => <Call key={c.id} c={c} />)}</div>;
}

function stageSummary(s: StageView) {
  if (!s.calls.length) return '';
  if (s.status === 'working') return `${s.calls.filter((c) => c.status === 'done' || c.status === 'failed').length} of ${s.calls.length} done`;
  if (s.calls.length === 1) return s.calls[0].summary ?? '';
  const cr = s.calls.reduce((n, c) => n + (c.credits ?? 0), 0);
  return `${s.calls.length} calls · ${cr} cr`;
}

function Stage({ s }: { s: StageView }) {
  const sum = stageSummary(s);
  const wait = s.status === 'waiting';
  return (
    <li className={`border-b ${rule}`}>
      <details open={s.status === 'working' || undefined}>
        <summary className={`rv-sum grid cursor-pointer grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-3 py-3.5 ${focus}`}>
          <StatusIcon status={s.status} />
          <span className="min-w-0">
            <span className={wait ? `font-medium ${muted}` : 'font-semibold'}>{s.label}</span>
            <span className="ml-2 inline-flex gap-1 align-[2px]">{s.actors.map((a) => <Chip key={a} actor={a} />)}</span>
          </span>
          <span className={`${mono} max-w-[220px] truncate text-xs ${muted}`}>{s.status === 'working' ? <Shim>{sum}</Shim> : sum}</span>
        </summary>
        {s.calls.length > 0 && <Calls calls={s.calls} />}
        {s.fallbacks.map((f, i) => <p key={i} className="mt-1 mb-2.5 ml-[34px] border-l-2 border-[#F2A33A] pl-3 text-[13px]">{f}</p>)}
      </details>
    </li>
  );
}

export default function RunView({ view, running, elapsedMs, credits, finalCost, writer, sources, input, done, collapsed, onToggle }: {
  view: View; running: boolean; elapsedMs: number; credits: number;
  finalCost?: { olostepCalls: number; llmCalls: number; ms: number; credits: number };
  writer: string; sources: number; input: string; done: boolean; collapsed: boolean; onToggle: () => void;
}) {
  const strategy = view.stages.length > 0;
  const cr = finalCost?.credits ?? credits;
  const olostep = finalCost?.olostepCalls ?? view.olostepCalls;
  const llm = finalCost?.llmCalls ?? view.llmCalls;
  const ms = finalCost?.ms ?? elapsedMs;
  const active = running ? view.active : null;
  const folded = done && collapsed; // finished and folded: compact meter, no tall side column
  const [who, what] = view.caption ? [view.caption.split(' · ')[0], view.caption.slice(view.caption.indexOf(' · ') + 3)] : ['', ''];
  const cap = view.creditCap;
  const C = 150.8; // 2πr, r = 24

  const kv: [string, string][] = [
    ['Elapsed', clock(ms)], ['Olostep calls', String(olostep)], ['LLM calls', String(llm)],
    ['Sources so far', String(sources)], ['Reasoning', writer],
  ];

  return (
    <section className={`grid gap-6 ${folded ? '' : 'lg:grid-cols-[minmax(0,1fr)_260px] lg:gap-12'}`}>
      <style>{CSS}</style>
      <div className="min-w-0">
        <div aria-label="Who is working right now" className={`flex items-center border-b ${rule} pt-[18px] pb-[22px]`}>
          <Node ic="you" title="Your input" sub={input} on={false} />
          <Edge on={false} />
          <Node ic="LLM" title={writer.split(' (')[0]} sub="plans · writes" on={active === 'llm'} />
          <Edge on={active !== null} back={active === 'llm'} />
          <Node ic="◎" title="Olostep" sub="reads the web" on={active === 'olostep'} />
          <Edge on={false} />
          <Node ic="¶" title="Brief" sub="cited" on={done} />
        </div>
        {running && (
          <p className={`truncate pt-2.5 text-[13px] ${muted}`} title={view.caption ?? undefined}>
            {view.caption ? <><b className="font-semibold text-[#0A1F33]">{who}</b> · {what}</> : <Shim>Working…</Shim>}
          </p>
        )}
        {view.notes.map((n, i) => <p key={i} className={`pt-1 text-[13px] break-words ${muted}`}>{n}</p>)}

        {done && (
          <div className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b ${rule} py-3.5 text-sm`}>
            <span><b>Done</b>{strategy ? ' · 6 stages, every claim checked' : ` · ${view.calls.length} steps`}</span>
            <span className={`${mono} flex flex-wrap items-center gap-x-2 text-xs ${muted}`}>
              <span>{`${olostep} Olostep calls · ${llm} LLM calls · ${cr} credits · ${duration(ms)}`}</span>
              <button type="button" onClick={onToggle} aria-expanded={!collapsed} className={`${focus} text-[#1D9BF0] hover:underline`}>{collapsed ? 'Show steps' : 'Hide steps'}</button>
            </span>
          </div>
        )}

        {!collapsed && (strategy ? (
          <ol className="mt-2">{view.stages.map((s) => <Stage key={s.id} s={s} />)}</ol>
        ) : (
          view.calls.length > 0 && <div className="mt-3"><Calls calls={view.calls} /></div>
        ))}
      </div>

      <aside aria-label="This run" className={`-order-1 min-w-0 self-start text-[13px] ${folded ? '' : 'lg:sticky lg:top-5 lg:order-none'}`}>
        <div className={`flex flex-wrap items-center gap-x-6 gap-y-2 ${folded ? '' : 'lg:block'}`}>
          <div className={`flex items-center gap-3.5 ${rule} ${folded ? '' : 'lg:border-b lg:pb-4'}`}>
            {cap != null && (
              <svg viewBox="0 0 56 56" aria-hidden="true" className={`size-10 -rotate-90 ${folded ? '' : 'lg:size-14'}`}>
                <circle cx="28" cy="28" r="24" fill="none" stroke="rgba(11,58,94,.1)" strokeWidth="6" />
                <circle cx="28" cy="28" r="24" fill="none" stroke="#1D9BF0" strokeWidth="6" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - Math.min(cr / cap, 1))} />
              </svg>
            )}
            <div>
              <b className={`${display} block text-lg font-semibold ${folded ? '' : 'lg:text-[22px]'}`}>{cr}</b>
              <span className="whitespace-nowrap text-[#0A1F33]/55">{cap != null ? `of ${cap} credits` : 'credits'}</span>
            </div>
          </div>
          <dl className={`flex min-w-0 flex-wrap gap-x-5 gap-y-1 ${rule} ${folded ? '' : 'lg:grid lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-x-4 lg:gap-y-2 lg:border-b lg:py-4'}`}>
            {kv.map(([k, v]) => (
              <div key={k} className={`flex min-w-0 gap-1.5 ${folded ? '' : 'lg:contents'}`}>
                <dt className={`whitespace-nowrap ${muted}`}>{k}</dt>
                <dd className={`${mono} min-w-0 truncate text-[12.5px] ${folded ? '' : 'lg:text-right'}`} title={v}>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
        {!folded && <p className={`hidden pt-3.5 leading-normal lg:block ${muted}`}>Olostep does all web reading. The LLM only plans and writes from what Olostep returned, so every claim links to a page.</p>}
      </aside>
    </section>
  );
}
