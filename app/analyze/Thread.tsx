'use client';
// The /analyze conversation: one block per turn (your line, the run, the result). Presentational, so it server-renders in tests.
import type { ReactNode } from 'react';
import { CheckIcon, CopyIcon, DownloadIcon, NotebookPenIcon as NotionIcon } from 'lucide-react';
import type { StrategyFinal } from '@/lib/strategy';
import { Message, MessageContent, MessageResponse, MessageActions, MessageAction } from '@/components/ai-elements/message';
import { Sources, SourcesContent, SourcesTrigger, Source } from '@/components/ai-elements/sources';
import Brief from './Brief';
import RunView, { count } from './RunView';
import { deriveRun } from './run-view';
import type { Competitor, Turn } from './chat';
import CompetitorReview from './CompetitorReview';

const mono = 'font-[family-name:var(--font-mono)]';
const rule = 'border-[#0B3A5E]/10';
const muted = 'text-[#0A1F33]/55';
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D9BF0]';

export type NotionState = { id: string; state: 'busy' | 'done' | 'error'; url?: string; error?: string };

/** "Send to Notion" plus its result for this turn: a link to the new page, or the error. */
export function NotionButton({ state, onClick, className = '' }: { state: NotionState | null; onClick(): void; className?: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" onClick={onClick} disabled={state?.state === 'busy'} className={`${className} disabled:opacity-50`}>
        <NotionIcon className="size-3.5" />{state?.state === 'busy' ? 'Sending…' : 'Send to Notion'}
      </button>
      <span aria-live="polite" className="text-xs">
        {state?.state === 'done' && <a href={state.url} target="_blank" rel="noopener noreferrer" className="text-[#0B6DB7] hover:underline">Open in Notion ↗</a>}
        {state?.state === 'error' && <span className="text-[#B4431F]">{state.error}</span>}
      </span>
    </span>
  );
}

type Report = { company: string; text: string; sources: string[] };

const costOf = (t: Turn) => (t.final && 'strategy' in t.final ? (t.final as StrategyFinal).strategy.cost : undefined);
const viewOf = (t: Turn, llm: boolean) => deriveRun(t.steps, { strategy: t.kind === 'strategy', running: t.running, llm });

/** The text a turn's Copy/Download and outreach work from: the single report, or the selected compare tab (null on the Comparison tab). */
export function reportOf(t: Turn, tab: number): Report | null {
  const f = t.final;
  if (!f) return null;
  if (f.reports) return tab > 0 ? f.reports[tab - 1] ?? null : null;
  return { company: f.meta?.company ?? t.text, text: f.text, sources: f.sources ?? [] };
}

export default function Thread({ turns, hasLlm, onToggle, onRetry, onConfirm, onCopy = () => {}, onDownload = () => {}, copiedId = null, tab = 0, onTab = () => {}, outreachId = null, outreach = null, onNotion, notion = null }: {
  onNotion?(t: Turn, text: string): void; notion?: NotionState | null;
  turns: Turn[]; hasLlm: boolean; onToggle(id: string): void; onRetry(id: string): void;
  onConfirm?(id: string, competitors: Competitor[]): void; // continue a run paused for competitor review
  onCopy?(t: Turn, text: string): void; onDownload?(t: Turn, text: string): void; copiedId?: string | null;
  tab?: number; onTab?(i: number): void; // compare tabs (only a first turn can be a compare)
  outreachId?: string | null; outreach?: ReactNode; // the outreach panel, beside this turn's report
}) {
  const views = turns.map((t) => viewOf(t, hasLlm));

  return (
    <div className="space-y-12">
      {turns.map((t, i) => {
        const view = views[i];
        const f = t.final;
        const strategy = !!f && 'strategy' in f;
        const shown = f?.reports ? (tab > 0 ? f.reports[tab - 1] : null) : null;
        const text: string = shown?.text ?? f?.text ?? '';
        const sources: string[] = (shown ? shown.sources : f?.sources) ?? [];
        const seen = f ? (f.sources?.length ?? 0) : new Set(view.calls.filter((c) => c.status === 'done' && (c.input as any)?.url).map((c) => (c.input as any).url)).size;
        const side = t.id === outreachId && outreach;
        return (
          <article key={t.id} id={`turn-${t.id}`} className="scroll-mt-4 space-y-5">
            <div className="flex justify-end">
              <p className="max-w-[min(80%,36rem)] rounded-2xl rounded-br-md bg-[#E1F0FB] px-4 py-2.5 text-[15px] leading-6 break-words whitespace-pre-wrap text-[#0A1F33]">
                {t.kind === 'compare' ? `${t.text} vs ${t.b}` : t.text}
              </p>
            </div>

            {(t.running || t.steps.length > 0) && (
              <RunView
                compact view={view} running={t.running} elapsedMs={t.elapsedMs} credits={t.credits} finalCost={costOf(t)}
                sources={seen} done={!!f} collapsed={t.collapsed} onToggle={() => onToggle(t.id)}
              />
            )}

            {f && strategy && <Brief final={f as StrategyFinal} onCopy={() => onCopy(t, f.text)} onDownload={() => onDownload(t, f.text)} copied={copiedId === t.id} notion={onNotion && <NotionButton state={notion?.id === t.id ? notion : null} onClick={() => onNotion(t, f.text)} className={`${mono} inline-flex items-center gap-1.5 text-xs text-[#0A1F33]/60 hover:text-[#0A1F33] ${focus}`} />} />}

            {f && !strategy && (
              <div className={side ? 'grid gap-10 lg:grid-cols-[minmax(0,1fr)_320px]' : ''}>
                <div className="min-w-0 space-y-4">
                  {f.reports && (
                    <div role="tablist" className={`flex gap-5 border-b ${rule}`}>
                      {['Comparison', ...f.reports.map((r: Report) => r.company)].map((name, j) => (
                        <button
                          key={name + j} type="button" role="tab" aria-selected={tab === j} onClick={() => onTab(j)}
                          className={`-mb-px border-b-2 pb-2 text-sm ${focus} ${tab === j ? 'border-[#1D9BF0] font-semibold text-[#0A1F33]' : `border-transparent ${muted} hover:text-[#0A1F33]`}`}
                        >{name}</button>
                      ))}
                    </div>
                  )}
                  <Message from="assistant">
                    <MessageContent>
                      <MessageResponse>{text}</MessageResponse>
                    </MessageContent>
                    <MessageActions>
                      <MessageAction label="Copy" tooltip="Copy as Markdown" onClick={() => onCopy(t, text)}>{copiedId === t.id ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}</MessageAction>
                      <MessageAction label="Download" tooltip="Download .md" onClick={() => onDownload(t, text)}><DownloadIcon className="size-4" /></MessageAction>
                      {onNotion && <NotionButton state={notion?.id === t.id ? notion : null} onClick={() => onNotion(t, text)} className={`${mono} ml-1 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs ${muted} hover:bg-[#0A1F33]/5 hover:text-[#0A1F33] ${focus}`} />}
                    </MessageActions>
                  </Message>
                  {t.kind !== 'followup' && ( // a follow-up's done line already says this
                    <p className={`${mono} text-xs ${muted}`}>{[count(f.steps, 'step'), count(f.credits, 'credit'), count(f.sources?.length ?? 0, 'source')].filter(Boolean).join(' · ')}</p>
                  )}
                  {sources.length > 0 && (
                    <Sources>
                      <SourcesTrigger count={sources.length} />
                      <SourcesContent>
                        {sources.map((u) => <Source key={u} href={u} title={u.replace(/^https?:\/\//, '')} />)}
                      </SourcesContent>
                    </Sources>
                  )}
                </div>
                {side}
              </div>
            )}

            {t.review && !t.running && !f && (
              <CompetitorReview found={t.review} disabled={turns.some((x) => x.running)} onConfirm={(l) => onConfirm?.(t.id, l)} />
            )}

            {t.stopped && !t.running && !f && (
              <p className={`text-[13px] ${muted}`}>
                Stopped. Progress so far is kept above.{' '}
                <button type="button" onClick={() => onRetry(t.id)} disabled={turns.some((x) => x.running)} className={`rounded-sm font-semibold text-[#1D9BF0] hover:underline disabled:opacity-40 ${focus}`}>Try again</button>
              </p>
            )}

            {t.error && (
              <div role="alert" className="border-l-2 border-[#b4441c] py-3 pl-3.5">
                <b className="block">{t.error}</b>
                <span className={`text-[13px] ${muted}`}>
                  {/* lib/limits.ts doesn't count a failed run against the daily budget; only strategy runs keep a checkpoint. */}
                  You weren’t charged for this attempt.{t.resume ? ' Try again picks up from the last finished step.' : ''}
                </span>
                <br />
                <button type="button" onClick={() => onRetry(t.id)} disabled={turns.some((x) => x.running)} className={`mt-2 rounded-sm text-[13px] font-semibold text-[#1D9BF0] hover:underline disabled:opacity-40 ${focus}`}>Try again</button>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
