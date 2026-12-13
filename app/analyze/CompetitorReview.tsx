'use client';
// A strategy run pauses after finding competitors (lib/strategy.ts, `review`): the user confirms, removes or adds
// before any credits go into researching them. Confirming resumes the run's checkpoint with this list.
import { useState } from 'react';
import { PlusIcon, XIcon } from 'lucide-react';
import type { Competitor } from './chat';

const rule = 'border-[#0B3A5E]/10';
const muted = 'text-[#0A1F33]/55';
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D9BF0]';
const field = `min-w-0 rounded-lg border ${rule} bg-white px-3 py-1.5 text-sm outline-none focus:border-[#1D9BF0]`;
export const MAX_COMPETITORS = 6; // app/api/strategy/route.ts accepts at most this many

const SITE = /^(https?:\/\/)?[^\s/.]+\.[^\s]+$/i;

export default function CompetitorReview({ found, disabled, onConfirm }: { found: Competitor[]; disabled: boolean; onConfirm(list: Competitor[]): void }) {
  const [list, setList] = useState(found);
  const [name, setName] = useState('');
  const [site, setSite] = useState('');
  const full = list.length >= MAX_COMPETITORS;
  const valid = name.trim() && SITE.test(site.trim());

  function add() {
    if (!valid || full) return;
    setList((l) => [...l, { name: name.trim(), website: site.trim() }]);
    setName(''); setSite('');
  }

  return (
    <section aria-labelledby="review-title" className={`rounded-2xl border ${rule} bg-white p-5`}>
      <h2 id="review-title" className="font-semibold text-[#0A1F33]">Are these the right competitors?</h2>
      <p className={`mt-1 text-[13px] ${muted}`}>Remove any that aren’t, or add ones you know. Nothing is spent on researching them until you continue.</p>

      <ul className={`mt-4 divide-y ${rule} border-y ${rule}`}>
        {list.map((c, i) => (
          <li key={`${c.website}-${i}`} className="flex items-start gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[#0A1F33]">
                {c.name}{' '}
                <a href={/^https?:/i.test(c.website) ? c.website : `https://${c.website}`} target="_blank" rel="noopener noreferrer" className={`font-normal text-[#0B6DB7] hover:underline ${focus}`}>{c.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a>
              </p>
              {c.why && <p className={`mt-0.5 text-[13px] leading-snug ${muted}`}>{c.why}</p>}
            </div>
            <button type="button" onClick={() => setList((l) => l.filter((_, k) => k !== i))} aria-label={`Remove ${c.name}`} title="Remove"
              className={`rounded-md p-1 ${muted} hover:bg-[#0A1F33]/5 hover:text-[#0A1F33] ${focus}`}><XIcon className="size-4" /></button>
          </li>
        ))}
        {!list.length && <li className={`py-3 text-[13px] ${muted}`}>Add at least one competitor to continue.</li>}
      </ul>

      {!full && (
        <form onSubmit={(e) => { e.preventDefault(); add(); }} className="mt-3 flex flex-wrap gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Competitor name" aria-label="Competitor name" maxLength={100} className={`${field} flex-1 basis-36`} />
          <input value={site} onChange={(e) => setSite(e.target.value)} placeholder="website.com" aria-label="Competitor website" maxLength={200} className={`${field} flex-1 basis-36`} />
          <button type="submit" disabled={!valid} className={`inline-flex items-center gap-1 rounded-lg border ${rule} px-3 py-1.5 text-sm font-semibold text-[#0A1F33] hover:bg-[#0A1F33]/5 disabled:opacity-40 ${focus}`}>
            <PlusIcon className="size-4" />Add
          </button>
        </form>
      )}

      <div className="mt-4 flex items-center justify-end gap-3">
        <span className={`text-xs ${muted}`}>{list.length} of {MAX_COMPETITORS} max</span>
        <button type="button" disabled={disabled || !list.length} onClick={() => onConfirm(list)}
          className={`rounded-xl bg-[#0A1F33] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0A1F33]/90 disabled:opacity-40 ${focus}`}>
          Continue with {list.length === 1 ? 'this competitor' : `these ${list.length}`}
        </button>
      </div>
    </section>
  );
}
