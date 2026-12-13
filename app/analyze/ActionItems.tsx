'use client';
// The chat's action items in one panel above the conversation: tick them off, export them for Notion.
// Ticks are kept in this browser (localStorage, per chat) and carried into the export as done.
import { useEffect, useMemo, useState } from 'react';
import { ChevronDownIcon, DownloadIcon, ListChecksIcon } from 'lucide-react';
import type { Turn } from './chat';
import { actionItemsOf, exportName, GROUPS, toNotionCsv, toNotionMarkdown } from './action-items';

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

export default function ActionItems({ turns, subject, chatId, defaultOpen = false }: { turns: Turn[]; subject: string; chatId?: string; defaultOpen?: boolean }) {
  const items = useMemo(() => actionItemsOf(turns), [turns]);
  const [open, setOpen] = useState(defaultOpen);
  const [done, setDone] = useState<Set<string>>(() => new Set());

  // Load this chat's ticks after mount (server render has no localStorage).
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

  if (!items.length) return null;
  const finished = items.filter((i) => done.has(i.id)).length;

  return (
    <section aria-labelledby="action-items-h" className={`mb-8 rounded-2xl border ${rule} bg-white px-4 py-3`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button
          type="button" aria-expanded={open} aria-controls="action-items-list" onClick={() => setOpen((o) => !o)}
          className={`mr-auto inline-flex items-center gap-2 rounded-sm text-left ${focus}`}
        >
          <ListChecksIcon className="size-4 text-[#1D9BF0]" />
          <h2 id="action-items-h" className="text-[15px] font-semibold">Action items</h2>
          <span className={`${mono} text-xs ${muted}`}>{`${finished}/${items.length} done`}</span>
          <ChevronDownIcon className={`size-4 ${muted} transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        <span className={`text-xs ${muted}`}>Export for Notion:</span>
        <button type="button" className={btn} title="A page of to-dos. In Notion: Import > Text & Markdown"
          onClick={() => save(exportName(subject, 'md'), toNotionMarkdown(subject, items, done), 'text/markdown')}>
          <DownloadIcon className="size-3.5" />Page (.md)
        </button>
        <button type="button" className={btn} title="A task database with Status and Priority. In Notion: Import > CSV"
          onClick={() => save(exportName(subject, 'csv'), toNotionCsv(subject, items, done), 'text/csv')}>
          <DownloadIcon className="size-3.5" />Database (.csv)
        </button>
      </div>

      {open && (
        <div id="action-items-list" className={`mt-3 max-h-[50vh] space-y-4 overflow-y-auto border-t ${rule} pt-3`}>
          {GROUPS.map(({ kind, label }) => {
            const group = items.filter((i) => i.kind === kind);
            if (!group.length) return null;
            return (
              <div key={kind}>
                <h3 className={`${mono} text-[11px] tracking-wider text-[#0B6DB7] uppercase`}>{label}</h3>
                <ul className="mt-1.5 space-y-1">
                  {group.map((i) => (
                    <li key={i.id}>
                      <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                        <input type="checkbox" checked={done.has(i.id)} onChange={() => toggle(i.id)} className="mt-1 size-3.5 shrink-0 accent-[#1D9BF0]" />
                        <span className={done.has(i.id) ? `line-through ${muted}` : ''}>
                          {i.text}
                          <span className={`${mono} ml-1.5 text-[11px] ${muted}`}>{[i.from, i.phase, i.priority].filter(Boolean).join(' · ')}</span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
