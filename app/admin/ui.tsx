// Small presentational pieces for the admin pages (server components).
import Link from 'next/link';
import type { ReactNode } from 'react';
import { PAGE_SIZE } from '@/lib/admin';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export const btn = 'inline-flex items-center gap-1.5 rounded-lg border border-[#0A1F33]/15 bg-white px-3 py-1.5 text-xs font-medium hover:bg-[#0A1F33]/[0.04] focus-visible:outline-2 focus-visible:outline-[#1D9BF0]';
export const btnDanger = 'inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-red-400';
export const link = 'font-medium text-[#0B5CAD] hover:underline';

export function PageHeader({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {sub && <p className="mt-1 text-sm text-[#0A1F33]/60">{sub}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'bad' | 'warn' }) {
  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-[#0B3A5E]/10">
      <p className="text-xs font-medium text-[#0A1F33]/60">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${tone === 'bad' ? 'text-red-700' : tone === 'warn' ? 'text-amber-700' : ''}`}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-[#0A1F33]/55">{sub}</p>}
    </div>
  );
}

export function Panel({ title, note, action, children, flush }: { title?: string; note?: ReactNode; action?: ReactNode; children: ReactNode; flush?: boolean }) {
  return (
    <section className={`rounded-2xl bg-white ring-1 ring-[#0B3A5E]/10 ${flush ? '' : 'p-5'}`}>
      {(title || action) && (
        <div className={`mb-3 flex flex-wrap items-center justify-between gap-2 ${flush ? 'px-5 pt-5' : ''}`}>
          <div className="flex flex-wrap items-baseline gap-x-3">
            {title && <h2 className="font-semibold">{title}</h2>}
            {note && <p className="text-xs text-[#0A1F33]/55">{note}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="px-5 py-8 text-center text-sm text-[#0A1F33]/55">{children}</p>;

export function Table({ head, children }: { head: ReactNode[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-[#0A1F33]/10 bg-[#0A1F33]/[0.02] text-xs text-[#0A1F33]/55">
          <tr>{head.map((h, i) => <th key={i} scope="col" className="px-5 py-2.5 font-medium whitespace-nowrap">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-[#0A1F33]/[0.07]">{children}</tbody>
      </table>
    </div>
  );
}
export const Td = ({ children, className = '', title }: { children?: ReactNode; className?: string; title?: string }) =>
  <td title={title} className={`px-5 py-2.5 align-top ${className}`}>{children}</td>;

const TONES = { gray: 'bg-[#0A1F33]/[0.06] text-[#0A1F33]/75', blue: 'bg-[#1D9BF0]/10 text-[#0B3A5E]', green: 'bg-emerald-50 text-emerald-800', amber: 'bg-amber-50 text-amber-800', red: 'bg-red-50 text-red-700' };
export const Badge = ({ tone = 'gray', children }: { tone?: keyof typeof TONES; children: ReactNode }) =>
  <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ${TONES[tone]}`}>{children}</span>;

export const statusTone = (s?: string) => (s === 'ok' ? 'green' : s === 'failed' ? 'red' : s === 'aborted' ? 'amber' : 'gray') as keyof typeof TONES;

/** Links that keep the other query params. */
export function qs(base: string, params: Record<string, string | undefined>, change: Record<string, string | undefined>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...params, ...change })) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `${base}?${s}` : base;
}

/** Search box + filter chips, as a plain GET form. */
export function Filters({ base, params, search, chips }: {
  base: string; params: Record<string, string | undefined>;
  search?: string; chips?: { name: string; options: { value: string; label: string }[] }[];
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      {search && (
        <form action={base} className="flex-1 min-w-56">
          {Object.entries(params).filter(([k, v]) => k !== 'q' && k !== 'page' && v).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <input name="q" defaultValue={params.q} placeholder={search} aria-label={search}
            className="w-full rounded-xl border border-[#0A1F33]/15 bg-white px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[#1D9BF0]" />
        </form>
      )}
      {chips?.map((c) => (
        <div key={c.name} className="flex rounded-xl bg-white p-1 ring-1 ring-[#0A1F33]/10" role="group" aria-label={c.name}>
          {c.options.map((o) => {
            const active = (params[c.name] ?? '') === o.value;
            return (
              <Link key={o.value} href={qs(base, params, { [c.name]: o.value || undefined, page: undefined })} aria-current={active ? 'true' : undefined}
                className={`rounded-lg px-3 py-1 text-xs font-medium ${active ? 'bg-[#0A1F33] text-white' : 'text-[#0A1F33]/70 hover:bg-[#0A1F33]/5'}`}>{o.label}</Link>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function Pager({ base, params, page, total }: { base: string; params: Record<string, string | undefined>; page: number; total: number }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const from = total ? (page - 1) * PAGE_SIZE + 1 : 0;
  return (
    <div className="flex items-center justify-between border-t border-[#0A1F33]/10 px-5 py-3 text-xs text-[#0A1F33]/60">
      <span>{from}–{Math.min(page * PAGE_SIZE, total)} of {total}</span>
      <div className="flex gap-2">
        {page > 1 ? <Link className={btn} href={qs(base, params, { page: String(page - 1) })}>Previous</Link> : <span className={`${btn} opacity-40`}>Previous</span>}
        {page < pages ? <Link className={btn} href={qs(base, params, { page: String(page + 1) })}>Next</Link> : <span className={`${btn} opacity-40`}>Next</span>}
      </div>
    </div>
  );
}

/** Single-series bar chart (one hue, no legend). Each bar has a hover tooltip; a hidden table carries the numbers for screen readers. */
export function BarChart({ title, data, unit }: { title: string; data: { label: string; value: number }[]; unit: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <figure>
      <div className="flex h-36 items-end gap-[2px] border-b border-[#0A1F33]/15" aria-hidden>
        {data.map((d) => (
          <div key={d.label} title={`${d.label}: ${d.value} ${unit}`} className="group flex h-full flex-1 items-end">
            <div className="w-full rounded-t-[4px] bg-[#1D9BF0] transition group-hover:bg-[#0B5CAD]" style={{ height: `${d.value ? Math.max(3, (d.value / max) * 100) : 0}%` }} />
          </div>
        ))}
      </div>
      <figcaption className="mt-1.5 flex justify-between text-[11px] text-[#0A1F33]/50" aria-hidden>
        <span>{data[0]?.label}</span><span>max {max} {unit}/day</span><span>{data.at(-1)?.label}</span>
      </figcaption>
      <table className="sr-only"><caption>{title}</caption><tbody>{data.map((d) => <tr key={d.label}><th>{d.label}</th><td>{d.value}</td></tr>)}</tbody></table>
    </figure>
  );
}

/**
 * Markdown from a run (answers, briefs, the router's replies) as formatted text. Raw HTML is not rendered
 * and unsafe link protocols are dropped (react-markdown defaults), so stored model output can't inject markup.
 */
export function Markdown({ children, className = '' }: { children: string; className?: string }) {
  return (
    <div className={`text-sm leading-6 text-[#0A1F33]/80 [&_a]:text-[#0B5CAD] [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_code]:rounded [&_code]:bg-[#0A1F33]/[0.06] [&_code]:px-1 [&_h1]:mt-3 [&_h1]:text-base [&_h1]:font-semibold [&_h2]:mt-3 [&_h2]:font-semibold [&_h3]:mt-2 [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_strong]:font-semibold [&_strong]:text-[#0A1F33] [&_table]:my-2 [&_table]:w-full [&_table]:text-xs [&_td]:border [&_td]:border-[#0A1F33]/10 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-[#0A1F33]/10 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_ul]:list-disc [&_ul]:pl-5 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 ${className}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: ({ node: _n, ...p }) => <a {...p} target="_blank" rel="noopener noreferrer" /> }}>{children}</ReactMarkdown>
    </div>
  );
}
