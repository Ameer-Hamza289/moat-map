'use client';
import { useEffect, useRef, useState } from 'react';
import { CheckIcon, CopyIcon, DownloadIcon } from 'lucide-react';
import type { AgentEvent } from '@/lib/agent';
import type { StrategyFinal } from '@/lib/strategy';
import Brief from './analyze/Brief';
import RunView from './analyze/RunView';
import { deriveRun, publicError, type Step } from './analyze/run-view';
import { Message, MessageContent, MessageResponse, MessageActions, MessageAction } from '@/components/ai-elements/message';
import { Reasoning, ReasoningContent, ReasoningTrigger } from '@/components/ai-elements/reasoning';
import { Sources, SourcesContent, SourcesTrigger, Source } from '@/components/ai-elements/sources';

type Report = { company: string; website: string | null; text: string; sources: string[] };
type Final = Extract<AgentEvent, { type: 'final' }> & { meta?: { company: string; website: string | null }; reports?: Report[] };
type Email = { subject: string; body: string; writer: string; credits: number };

type Mode = 'strategy' | 'one' | 'compare';
const PLACEHOLDER: Record<Mode, string> = {
  strategy: 'Your startup’s website, e.g. cal.com',
  one: 'Company name or website, e.g. Linear or posthog.com',
  compare: 'First company, e.g. Linear',
};
const ENDPOINT: Record<Mode, string> = { strategy: '/api/strategy', one: '/api/research', compare: '/api/compare' };
const MODES: [Mode, string][] = [['strategy', 'Analyze my startup'], ['one', 'Research a company'], ['compare', 'Compare two']];
const ESTIMATE: Record<Mode, string> = {
  strategy: 'About 2–4 minutes · ~120 credits',
  one: 'About 1 minute · up to 100 credits',
  compare: 'About 2 minutes · up to 200 credits',
};

const mono = 'font-[family-name:var(--font-mono)]';
const display = 'font-[family-name:var(--font-display)] tracking-tight';
const rule = 'border-[#0B3A5E]/10';
const muted = 'text-[#0A1F33]/55';
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D9BF0]';
const field = `w-full rounded-lg border ${rule} bg-white px-3 py-2 text-sm outline-none focus:border-[#1D9BF0] focus:ring-4 focus:ring-[#1D9BF0]/12`;
const inkBtn = `rounded-xl bg-[#0A1F33] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0A1F33]/90 disabled:opacity-40 ${focus}`;

export default function ResearchApp({ examples, compareExamples, strategyExamples, hasLlm, initialStartup, initialMode }: { examples: string[]; compareExamples: [string, string][]; strategyExamples: string[]; hasLlm: boolean; initialStartup?: string; initialMode?: 'strategy' | 'one' }) {
  const [company, setCompany] = useState('');
  const [mode, setMode] = useState<Mode>(initialMode ?? 'strategy');
  const [companyB, setCompanyB] = useState('');
  const [tab, setTab] = useState(0); // compare mode: 0 = comparison, 1 = A, 2 = B
  const [steps, setSteps] = useState<Step[]>([]);
  const [final, setFinal] = useState<Final | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [credits, setCredits] = useState(0);
  const [runMode, setRunMode] = useState<Mode>(mode);
  const [startedAt, setStartedAt] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const autoRan = useRef(false);
  const lastRun = useRef<{ mode: Mode; a: string; b?: string } | null>(null);

  const [sender, setSender] = useState({ name: '', company: '', offer: '', goal: 'Book a 15-minute intro call' });
  const [email, setEmail] = useState<Email | null>(null);
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [reportCopied, setReportCopied] = useState(false);

  // Arrived from the landing page with ?startup=… : start the analysis once.
  useEffect(() => {
    if (initialStartup?.trim() && !autoRan.current) { autoRan.current = true; run(initialStartup.trim()); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tick the elapsed time once a second while a run is going.
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setElapsedMs(Date.now() - startedAt), 1000);
    return () => clearInterval(t);
  }, [running, startedAt]);

  async function run(c: string, b?: string, m: Mode = mode) {
    const compare = m === 'compare';
    if (!c.trim() || running || (compare && !b?.trim())) return;
    setCompany(c);
    setSteps([]); setFinal(null); setError(null); setCredits(0); setEmail(null); setEmailError(null); setTab(0); setRunning(true);
    const start = Date.now();
    lastRun.current = { mode: m, a: c, b: compare ? b : undefined }; setRunMode(m); setStartedAt(start); setElapsedMs(0); setCollapsed(false);
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const res = await fetch(ENDPOINT[m], {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(m === 'compare' ? { a: c, b } : m === 'strategy' ? { startup: c } : { company: c }),
        signal: ac.signal,
      });
      if (!res.ok || !res.body) throw new Error(`Request failed: ${res.status} ${await res.text()}`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() ?? '';
        for (const line of lines) if (line.trim()) handle(JSON.parse(line));
      }
    } catch (e: any) {
      if (e?.name !== 'AbortError') setError(publicError(e?.message ?? String(e)));
    } finally {
      setElapsedMs(Date.now() - start);
      setRunning(false);
    }
  }

  function handle(e: AgentEvent | Final) {
    switch (e.type) {
      case 'thinking':
      case 'text':
        setSteps((s) => [...s, { kind: e.type, text: e.text }]);
        break;
      case 'tool_call':
        setSteps((s) => [...s, { kind: 'tool', id: e.id, name: e.name, input: e.input }]);
        break;
      case 'tool_result':
        setCredits((c) => c + e.credits);
        setSteps((s) => s.map((st) => (st.kind === 'tool' && st.id === e.id && !st.summary ? { ...st, summary: e.summary, credits: e.credits, ok: e.ok } : st)));
        break;
      case 'final':
        setFinal(e as Final);
        setCollapsed(true);
        break;
      case 'error':
        setError(publicError(e.message)); // drops vendor names and the API resume hint (Try again starts fresh)
        break;
    }
  }

  // What the report panel and the outreach panel use: the single report, or the selected compare tab.
  const reportFor = (f: Final): { company: string; text: string } | null =>
    f.reports ? (tab > 0 ? f.reports[tab - 1] : null) : { company: f.meta?.company ?? company, text: f.text };
  const current = final ? reportFor(final) : null;

  async function writeEmail() {
    if (!final || !current || emailBusy) return;
    setEmailBusy(true); setEmailError(null); setCopied(false);
    try {
      const res = await fetch('/api/outreach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company: current.company, report: current.text, sender }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error ?? `Request failed: ${res.status}`);
      setEmail(j);
    } catch (e: any) {
      setEmailError(publicError(e?.message ?? String(e)));
    } finally {
      setEmailBusy(false);
    }
  }

  const isStrategy = !!final && 'strategy' in final;
  const thinking = steps.filter((s) => s.kind === 'thinking').map((s) => (s as { text: string }).text).join('\n\n');
  const view = deriveRun(steps, { strategy: runMode === 'strategy', running, llm: hasLlm });
  const finalCost = final && 'strategy' in final ? (final as StrategyFinal).strategy.cost : undefined;
  const seen = final ? final.sources.length : new Set(view.calls.filter((c) => c.status === 'done' && (c.input as any)?.url).map((c) => (c.input as any).url)).size;
  const submitLabel = mode === 'compare' ? 'Compare' : mode === 'strategy' ? 'Analyze' : 'Research';

  function download() {
    if (!final) return;
    const name = (current?.company ?? company).replace(/^https?:\/\//, '').replace(/[^a-z0-9.-]+/gi, '-');
    const blob = new Blob([current?.text ?? final.text], { type: 'text/markdown' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${isStrategy ? 'strategy-brief' : 'report'}-${name}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function copyReport() {
    navigator.clipboard.writeText(current?.text ?? final?.text ?? '');
    setReportCopied(true);
    setTimeout(() => setReportCopied(false), 1500);
  }

  const sources = current && final?.reports ? final.reports[tab - 1]?.sources : final?.sources;

  function retry() {
    const l = lastRun.current;
    if (!l) return;
    setMode(l.mode); setCompanyB(l.b ?? '');
    run(l.a, l.b, l.mode);
  }

  const tryList: { label: string; go: () => void }[] =
    mode === 'compare'
      ? compareExamples.map(([x, y]) => ({ label: `${x} vs ${y}`, go: () => { setCompany(x); setCompanyB(y); run(x, y); } }))
      : (mode === 'strategy' ? strategyExamples : examples).map((ex) => ({ label: ex, go: () => run(ex) }));
  const canSubmit = !!company.trim() && (mode !== 'compare' || !!companyB.trim());
  const input = `w-full bg-transparent px-5 pt-[18px] pb-1.5 text-[18px] outline-none placeholder:text-[#0A1F33]/35`;

  return (
    <section className="space-y-6">
      <div>
        <form
          onSubmit={(ev) => { ev.preventDefault(); run(company, companyB); }}
          className={`rounded-2xl border ${rule} bg-white shadow-[0_1px_0_rgba(11,58,94,.1),0_12px_32px_-18px_rgba(11,58,94,.35)] transition-shadow focus-within:border-[#1D9BF0] focus-within:shadow-[0_0_0_4px_rgba(29,155,240,.12)]`}
        >
          <input value={company} onChange={(ev) => setCompany(ev.target.value)} placeholder={PLACEHOLDER[mode]} aria-label={PLACEHOLDER[mode]} autoFocus className={input} />
          {mode === 'compare' && (
            <>
              <div className="flex items-center gap-3 px-5 pt-1">
                <span className={`h-px flex-1 bg-[#0B3A5E]/10`} /><span className={`${mono} text-xs ${muted}`}>vs</span><span className="h-px flex-1 bg-[#0B3A5E]/10" />
              </div>
              <input value={companyB} onChange={(ev) => setCompanyB(ev.target.value)} placeholder="Second company, e.g. Jira" aria-label="Second company" className={input} />
            </>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 pr-2.5 pb-2.5 pl-3">
            <div role="group" aria-label="What to do" className="flex flex-wrap gap-0.5">
              {MODES.map(([m, label]) => (
                <button
                  key={m} type="button" aria-pressed={mode === m} disabled={running} onClick={() => setMode(m)}
                  className={`rounded-full px-2.5 py-1.5 text-[13px] disabled:cursor-not-allowed ${focus} ${mode === m ? 'bg-[#1D9BF0]/10 font-semibold text-[#0B3A5E]' : `${muted} hover:text-[#0A1F33] disabled:hover:text-[#0A1F33]/55`}`}
                >{label}</button>
              ))}
            </div>
            {running ? (
              <button type="button" onClick={() => abortRef.current?.abort()} className={`rounded-xl border ${rule} bg-white px-4 py-2 text-sm font-semibold hover:bg-[#F3F9FE] ${focus}`}>■ Stop</button>
            ) : (
              <button type="submit" disabled={!canSubmit} className={inkBtn}>{submitLabel} →</button>
            )}
          </div>
        </form>
        <div className={`mt-3 flex flex-wrap items-baseline gap-x-3.5 gap-y-1 text-[13px] ${muted}`}>
          Try
          {tryList.map((t) => (
            <button
              key={t.label} type="button" onClick={t.go} disabled={running}
              className={`${mono} rounded-sm text-[12.5px] text-[#0B3A5E] underline decoration-[#BFE3FA] underline-offset-[3px] hover:decoration-[#1D9BF0] disabled:opacity-50 ${focus}`}
            >{t.label}</button>
          ))}
        </div>
        <p className={`mt-2.5 text-xs ${muted}`}>{ESTIMATE[mode]}</p>
      </div>

      {(running || steps.length > 0) && (
        <RunView
          view={view} running={running} elapsedMs={elapsedMs} credits={credits} finalCost={finalCost}
          sources={seen} input={lastRun.current ? [lastRun.current.a, lastRun.current.b].filter(Boolean).join(' vs ') : company} done={!!final} collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)}
        />
      )}

      {thinking && (
        <Reasoning isStreaming={running && !final}>
          <ReasoningTrigger />
          <ReasoningContent>{thinking}</ReasoningContent>
        </Reasoning>
      )}

      {error && (
        <div role="alert" className="border-l-2 border-[#b4441c] py-3 pl-3.5">
          <b className="block">{error}</b>
          <span className={`text-[13px] ${muted}`}>Progress so far is kept above.</span>
          <br />
          <button type="button" onClick={retry} className={`mt-2 rounded-sm text-[13px] font-semibold text-[#1D9BF0] hover:underline ${focus}`}>Try again</button>
        </div>
      )}

      {final && isStrategy && <Brief final={final as StrategyFinal} onCopy={copyReport} onDownload={download} copied={reportCopied} />}

      {final && !isStrategy && (
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-4">
            {final.reports && (
              <div role="tablist" className={`flex gap-5 border-b ${rule}`}>
                {['Comparison', ...final.reports.map((r) => r.company)].map((t, i) => (
                  <button
                    key={t + i} type="button" role="tab" aria-selected={tab === i} onClick={() => { setTab(i); setEmail(null); setEmailError(null); }}
                    className={`-mb-px border-b-2 pb-2 text-sm ${focus} ${tab === i ? 'border-[#1D9BF0] font-semibold text-[#0A1F33]' : `border-transparent ${muted} hover:text-[#0A1F33]`}`}
                  >{t}</button>
                ))}
              </div>
            )}
            <Message from="assistant">
              <MessageContent>
                <MessageResponse>{current?.text ?? final.text}</MessageResponse>
              </MessageContent>
              <MessageActions>
                <MessageAction label="Copy" tooltip="Copy as Markdown" onClick={copyReport}>{reportCopied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}</MessageAction>
                <MessageAction label="Download" tooltip="Download .md" onClick={download}><DownloadIcon className="size-4" /></MessageAction>
              </MessageActions>
            </Message>
            <p className={`${mono} text-xs ${muted}`}>{final.steps} steps · {final.credits} credits · {final.sources.length} sources</p>
            {sources && sources.length > 0 && (
              <Sources>
                <SourcesTrigger count={sources.length} />
                <SourcesContent>
                  {sources.map((u) => <Source key={u} href={u} title={u.replace(/^https?:\/\//, '')} />)}
                </SourcesContent>
              </Sources>
            )}
          </div>

          <aside className={`h-fit space-y-3 border-t ${rule} pt-5 lg:sticky lg:top-4`}>
            <h2 className={`${display} text-xl font-semibold`}>Personalized outreach</h2>
            <p className={`text-sm ${muted}`}>{current ? <>Written only from the cited report on <b>{current.company}</b>.</> : 'Pick a company tab to write an email to it.'}</p>
            <label className="block space-y-1.5 text-sm"><span>Your name</span><input className={field} value={sender.name} onChange={(e) => setSender({ ...sender, name: e.target.value })} placeholder="Hamza" /></label>
            <label className="block space-y-1.5 text-sm"><span>Your company</span><input className={field} value={sender.company} onChange={(e) => setSender({ ...sender, company: e.target.value })} placeholder="Acme Analytics" /></label>
            <label className="block space-y-1.5 text-sm"><span>What you offer</span><textarea className={field} rows={2} value={sender.offer} onChange={(e) => setSender({ ...sender, offer: e.target.value })} placeholder="Usage-based billing analytics for dev-tool companies" /></label>
            <label className="block space-y-1.5 text-sm"><span>Goal</span><input className={field} value={sender.goal} onChange={(e) => setSender({ ...sender, goal: e.target.value })} /></label>
            <button type="button" className={`${inkBtn} w-full`} onClick={writeEmail} disabled={emailBusy || !current}>{emailBusy ? 'Writing…' : email ? 'Rewrite email' : 'Write outreach email'}</button>
            {emailError && <p role="alert" className="border-l-2 border-[#b4441c] pl-3 text-sm">{emailError}</p>}
            {email && (
              <div className={`space-y-2 border-t ${rule} pt-3`}>
                <div><span className={`text-xs ${muted}`}>Subject</span><br /><b>{email.subject}</b></div>
                <pre className={`rounded-lg border ${rule} bg-white p-3 font-sans text-sm whitespace-pre-wrap`}>{email.body}</pre>
                <div className="flex items-center gap-3">
                  <button type="button" className={`rounded-lg border ${rule} bg-white px-3 py-1.5 text-sm hover:bg-[#F3F9FE] ${focus}`} onClick={() => { navigator.clipboard.writeText(`Subject: ${email.subject}\n\n${email.body}`); setCopied(true); }}>{copied ? 'Copied' : 'Copy'}</button>
                  <span className={`text-xs ${muted}`}>{email.credits ? `${email.credits} credits` : ''}</span>
                </div>
              </div>
            )}
          </aside>
        </div>
      )}
    </section>
  );
}
