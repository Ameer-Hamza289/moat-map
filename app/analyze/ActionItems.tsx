'use client';
// The chat's action items (the Actions tab): tick them off, export them for Notion.
// Ticks are kept in this browser (localStorage, per chat) and carried into the export as done.
import { useEffect, useMemo, useState } from 'react';
import { ChevronDownIcon, DownloadIcon, ListChecksIcon } from 'lucide-react';
import type { Turn } from './chat';
import { actionItemsOf, exportName, GROUPS, toNotionCsv, toNotionMarkdown, type ActionItem, type ItemKind, type Priority } from './action-items';

const mono = 'font-[family-name:var(--font-mono)]';
const rule = 'border-[#0B3A5E]/10';
const muted = 'text-[#0A1F33]/55';
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D9BF0]';
const btn = `${mono} inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-[#0A1F33]/70 hover:bg-[#0A1F33]/5 hover:text-[#0A1F33] ${focus}`;

const KEY = (chatId: string) => `moatmap:done:${chatId}`;

function save(name: string, body: string, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([body], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** This chat's ticked items, kept in this browser. Shared by the Actions tab and the Report's "Next up". */
export function useDone(chatId?: string) {
  const [done, setDone] = useState<Set<string>>(() => new Set());
  // Load after mount (server render has no localStorage).
  useEffect(() => {
    if (!chatId) return;
    try { setDone(new Set(JSON.parse(localStorage.getItem(KEY(chatId)) ?? '[]'))); } catch { /* bad JSON or storage blocked: start empty */ }
  }, [chatId]);
  const toggle = (id: string) => setDone((d) => {
    const n = new Set(d);
    if (!n.delete(id)) n.add(id);
    if (chatId) try { localStorage.setItem(KEY(chatId), JSON.stringify([...n])); } catch { /* storage full or blocked */ }
    return n;
  });
  return [done, toggle] as const;
}

const PRIORITY: Record<Priority, string> = {
  High: 'bg-[#FDECE6] text-[#B4431F]',
  Medium: 'bg-[#FFF4D6] text-[#8A5A00]',
  Low: 'bg-[#EEF2F5] text-[#0A1F33]/60',
};
const SHOWN = 5; // per group before "Show all"

export function ItemRow({ i, done, onToggle }: { i: ActionItem; done: boolean; onToggle(): void }) {
  return (
    <li>
      <label className={`flex cursor-pointer items-start gap-3 rounded-lg px-2 py-2 hover:bg-[#F3F9FE]`}>
        <input type="checkbox" checked={done} onChange={onToggle} className="mt-0.5 size-4 shrink-0 accent-[#1D9BF0]" />
        <span className="min-w-0 flex-1">
          <span className={`block text-[15px] leading-snug ${done ? `line-through ${muted}` : ''}`}>{i.text}</span>
          <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
            {i.held ? <span className="rounded bg-[#EEF2F5] px-1.5 py-0.5 font-medium text-[#0A1F33]/60">On hold</span>
              : <span className={`rounded px-1.5 py-0.5 font-medium ${PRIORITY[i.priority]}`}>{i.priority}</span>}
            {i.phase && <span className={`rounded bg-[#EEF2F5] px-1.5 py-0.5 ${muted}`}>{i.phase}</span>}
            <span className={`truncate ${muted}`} title={i.from}>{i.from}</span>
          </span>
        </span>
      </label>
    </li>
  );
}

export default function ActionItems({ turns, subject, chatId }: { turns: Turn[]; subject: string; chatId?: string }) {
  const items = useMemo(() => actionItemsOf(turns), [turns]);
  const [done, toggle] = useDone(chatId);
  const [expanded, setExpanded] = useState<Set<ItemKind>>(() => new Set(['week']));
  const [hideDone, setHideDone] = useState(false);

  if (!items.length) return null;
  const finished = items.filter((i) => done.has(i.id)).length;
  const pct = Math.round((finished / items.length) * 100);

  return (
    <section aria-labelledby="action-items-h" className="space-y-5">
      <header className={`rounded-2xl border ${rule} bg-white p-5`}>
        <div className="flex flex-wrap items-start gap-x-3 gap-y-3">
          <div className="mr-auto">
            <h2 id="action-items-h" className="flex items-center gap-2 text-lg font-semibold"><ListChecksIcon className="size-5 text-[#1D9BF0]" />Action items</h2>
            <p className={`mt-0.5 text-sm ${muted}`}>Your plan for {subject}. Tick items off as you go; ticks are saved in this browser.</p>
          </div>
          <div className="flex items-center gap-1">
            <span className={`mr-1 text-xs ${muted}`}>Export for Notion:</span>
            <button type="button" className={btn} title="A page of to-dos. In Notion: Import > Text & Markdown"
              onClick={() => save(exportName(subject, 'md'), toNotionMarkdown(subject, items, done), 'text/markdown')}>
              <DownloadIcon className="size-3.5" />Page (.md)
            </button>
            <button type="button" className={btn} title="A task database with Status and Priority. In Notion: Import > CSV"
              onClick={() => save(exportName(subject, 'csv'), toNotionCsv(subject, items, done), 'text/csv')}>
              <DownloadIcon className="size-3.5" />Database (.csv)
            </button>
          </div>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <div role="progressbar" aria-label="Done" aria-valuenow={finished} aria-valuemin={0} aria-valuemax={items.length} className="h-2 flex-1 overflow-hidden rounded-full bg-[#BFE3FA]/50">
            <div className="h-full rounded-full bg-[#1D9BF0] transition-[width]" style={{ width: `${pct}%` }} />
          </div>
          <span className={`${mono} text-xs ${muted}`}>{`${finished}/${items.length} done`}</span>
          <label className={`flex items-center gap-1.5 text-xs ${muted}`}><input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} className="accent-[#1D9BF0]" />Hide done</label>
        </div>
      </header>

      {GROUPS.map(({ kind, label }) => {
        const all = items.filter((i) => i.kind === kind);
        if (!all.length) return null;
        const group = hideDone ? all.filter((i) => !done.has(i.id)) : all;
        const open = expanded.has(kind);
        const shown = open ? group : group.slice(0, SHOWN);
        return (
          <div key={kind} className={`rounded-2xl border ${rule} bg-white p-3`}>
            <h3 className="flex items-center justify-between px-2 pt-1 pb-1.5">
              <span className={`${mono} text-[11px] tracking-wider text-[#0B6DB7] uppercase`}>{label}</span>
              <span className={`${mono} text-[11px] ${muted}`}>{all.filter((i) => done.has(i.id)).length}/{all.length}</span>
            </h3>
            {group.length ? (
              <ul className={`divide-y ${rule}`}>{shown.map((i) => <ItemRow key={i.id} i={i} done={done.has(i.id)} onToggle={() => toggle(i.id)} />)}</ul>
            ) : <p className={`px-2 py-2 text-sm ${muted}`}>All done here.</p>}
            {group.length > SHOWN && (
              <button type="button" aria-expanded={open} onClick={() => setExpanded((e) => { const n = new Set(e); if (!n.delete(kind)) n.add(kind); return n; })}
                className={`mt-1 inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-semibold text-[#1D9BF0] hover:bg-[#F3F9FE] ${focus}`}>
                {open ? 'Show less' : `Show all ${group.length}`}<ChevronDownIcon className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} />
              </button>
            )}
          </div>
        );
      })}
    </section>
  );
}
