'use client';
import { useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { AgentEvent } from '@/lib/agent';

type Step =
  | { kind: 'thinking' | 'text'; text: string }
  | { kind: 'tool'; id: string; name: string; input: unknown; summary?: string; credits?: number; ok?: boolean };
type Report = { company: string; website: string | null; text: string; sources: string[] };
type Final = Extract<AgentEvent, { type: 'final' }> & { meta?: { company: string; website: string | null }; reports?: Report[] };
type Email = { subject: string; body: string; writer: string; credits: number };

const TOOL_LABEL: Record<string, string> = {
  find_website: 'Finding the official website',
  list_site_urls: 'Mapping the site',
  read_url: 'Reading page',
  news_search: 'Searching recent news',
  web_search: 'Searching the web',
  extract: 'Extracting fields',
  quick_answer: 'Quick answer',
  synthesize: 'Writing the report (Olostep Answers)',
  hiring_signals: 'Extracting hiring signals (Olostep llm_extract)',
  critic: 'Checking every claim has a source',
  compare: 'Writing the side-by-side comparison',
  profile_product: 'Profiling your product',
  find_competitors: 'Finding your competitors (Olostep Answers)',
  research_competitor: 'Researching competitor',
  mine_complaints: 'Mining customer complaints (Reddit, reviews)',
  gap_analysis: 'Analyzing gaps and ranking ideas',
  plan_implementation: 'Drafting implementation plans',
};
type Mode = 'strategy' | 'one' | 'compare';
const PLACEHOLDER: Record<Mode, string> = {
  strategy: 'Your startup’s website, e.g. cal.com',
  one: 'Company name or website, e.g. Linear or posthog.com',
  compare: 'First company, e.g. Linear',
};
const ENDPOINT: Record<Mode, string> = { strategy: '/api/strategy', one: '/api/research', compare: '/api/compare' };

function describeInput(input: any): string {
  if (!input) return '';
  return input.query ?? input.url ?? input.question ?? input.companies ?? input.check ?? JSON.stringify(input).slice(0, 120);
}

export default function ResearchApp({ examples, compareExamples, strategyExamples, writer }: { examples: string[]; compareExamples: [string, string][]; strategyExamples: string[]; writer: string }) {
  const [company, setCompany] = useState('');
  const [mode, setMode] = useState<Mode>('strategy');
  const [companyB, setCompanyB] = useState('');
  const [tab, setTab] = useState(0); // compare mode: 0 = comparison, 1 = A, 2 = B
  const [steps, setSteps] = useState<Step[]>([]);
  const [final, setFinal] = useState<Final | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [credits, setCredits] = useState(0);
  const [showThinking, setShowThinking] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const [sender, setSender] = useState({ name: '', company: '', offer: '', goal: 'Book a 15-minute intro call' });
  const [email, setEmail] = useState<Email | null>(null);
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function run(c: string, b?: string) {
    const compare = mode === 'compare';
    if (!c.trim() || running || (compare && !b?.trim())) return;
    setCompany(c);
    setSteps([]); setFinal(null); setError(null); setCredits(0); setEmail(null); setEmailError(null); setTab(0); setRunning(true);
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const res = await fetch(ENDPOINT[mode], {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mode === 'compare' ? { a: c, b } : mode === 'strategy' ? { startup: c } : { company: c }),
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
      if (e?.name !== 'AbortError') setError(e?.message ?? String(e));
    } finally {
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
        break;
      case 'error':
        setError(e.message);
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
      setEmailError(e?.message ?? String(e));
    } finally {
      setEmailBusy(false);
    }
  }

  const visibleSteps = steps.filter((s) => showThinking || s.kind !== 'thinking');
  const isStrategy = !!final && 'strategy' in final;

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

  return (
    <section>
      <div className="modes">
        <button className={mode === 'strategy' ? 'tab on' : 'tab'} disabled={running} onClick={() => setMode('strategy')}>Analyze my startup</button>
        <button className={mode === 'one' ? 'tab on' : 'tab'} disabled={running} onClick={() => setMode('one')}>Research a company</button>
        <button className={mode === 'compare' ? 'tab on' : 'tab'} disabled={running} onClick={() => setMode('compare')}>Compare two</button>
      </div>
      <form onSubmit={(ev) => { ev.preventDefault(); run(company, companyB); }} className="search">
        <input
          value={company}
          onChange={(ev) => setCompany(ev.target.value)}
          placeholder={PLACEHOLDER[mode]}
          autoFocus
        />
        {mode === 'compare' && <span className="vs">vs</span>}
        {mode === 'compare' && <input value={companyB} onChange={(ev) => setCompanyB(ev.target.value)} placeholder="Second company, e.g. Jira" />}
        <button type="submit" disabled={running || !company.trim() || (mode === 'compare' && !companyB.trim())}>{running ? 'Working…' : mode === 'compare' ? 'Compare' : mode === 'strategy' ? 'Analyze' : 'Research'}</button>
        {running && <button type="button" className="ghost" onClick={() => abortRef.current?.abort()}>Stop</button>}
      </form>
      <div className="row">
        <div className="examples">
          {mode === 'strategy'
            ? strategyExamples.map((ex) => (
                <button key={ex} className="chip" disabled={running} onClick={() => run(ex)}>{ex}</button>
              ))
            : mode === 'one'
            ? examples.map((ex) => (
                <button key={ex} className="chip" disabled={running} onClick={() => run(ex)}>{ex}</button>
              ))
            : compareExamples.map(([x, y]) => (
                <button key={x + y} className="chip" disabled={running} onClick={() => { setCompany(x); setCompanyB(y); run(x, y); }}>{x} vs {y}</button>
              ))}
        </div>
      </div>
      {mode === 'strategy' && !final && !running && (
        <p className="muted small">The agent reads your site, finds your competitors on its own, researches their pricing, launches and what customers complain about, then writes a cited gap report, ranked ideas and implementation plans. Takes 2-4 minutes and about 120 Olostep credits.</p>
      )}
      <p className="muted small">Reasoning: {writer} · Olostep credits this run: <b>{credits}</b></p>

      {steps.length > 0 && (
        <>
          <ol className="steps">
            {visibleSteps.map((st, i) =>
              st.kind === 'tool' ? (
                <li key={i} className={`step tool ${st.ok === false ? 'bad' : ''}`}>
                  <span className="dot">{st.summary ? (st.ok ? '✓' : '✗') : <span className="spin" />}</span>
                  <div>
                    <b>{TOOL_LABEL[st.name] ?? st.name}</b> <code>{describeInput(st.input)}</code>
                    {st.summary && <div className="muted small">{st.summary} · {st.credits} credits</div>}
                  </div>
                </li>
              ) : (
                <li key={i} className={`step ${st.kind}`}>
                  <span className="dot">{st.kind === 'thinking' ? '💭' : '→'}</span>
                  <div className={st.kind === 'thinking' ? 'muted small' : ''}>{st.text}</div>
                </li>
              ),
            )}
            {running && !final && <li className="step muted"><span className="dot"><span className="spin" /></span>Working…</li>}
          </ol>
          {steps.some((s) => s.kind === 'thinking') && (
            <button className="link small" onClick={() => setShowThinking((v) => !v)}>{showThinking ? 'Hide' : 'Show'} model reasoning</button>
          )}
        </>
      )}

      {error && <div className="error">{error}</div>}

      {final && (
        <div className={isStrategy ? 'grid single' : 'grid'}>
          <article className="result">
            <div className="actions">
              <button className="ghost small" onClick={download}>Download .md</button>
              <button className="ghost small" onClick={() => navigator.clipboard.writeText(current?.text ?? final.text)}>Copy</button>
            </div>
            {final.reports && (
              <div className="tabs">
                {['Comparison', ...final.reports.map((r) => r.company)].map((t, i) => (
                  <button key={t + i} className={tab === i ? 'tab on' : 'tab'} onClick={() => { setTab(i); setEmail(null); }}>{t}</button>
                ))}
              </div>
            )}
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: (p) => <a {...p} target="_blank" rel="noreferrer" /> }}>{current?.text ?? final.text}</ReactMarkdown>
            <p className="muted small">{final.steps} steps · {final.credits} Olostep credits · {final.sources.length} sources</p>
          </article>

          {!isStrategy && <aside className="outreach">
            <h3>Personalized outreach</h3>
            <p className="muted small">{current ? <>Written only from the cited report on <b>{current.company}</b>.</> : 'Pick a company tab to write an email to it.'}</p>
            <label>Your name<input value={sender.name} onChange={(e) => setSender({ ...sender, name: e.target.value })} placeholder="Hamza" /></label>
            <label>Your company<input value={sender.company} onChange={(e) => setSender({ ...sender, company: e.target.value })} placeholder="Acme Analytics" /></label>
            <label>What you offer<textarea rows={2} value={sender.offer} onChange={(e) => setSender({ ...sender, offer: e.target.value })} placeholder="Usage-based billing analytics for dev-tool companies" /></label>
            <label>Goal<input value={sender.goal} onChange={(e) => setSender({ ...sender, goal: e.target.value })} /></label>
            <button onClick={writeEmail} disabled={emailBusy || !current}>{emailBusy ? 'Writing…' : email ? 'Rewrite email' : 'Write outreach email'}</button>
            {emailError && <div className="error">{emailError}</div>}
            {email && (
              <div className="email">
                <div><span className="muted small">Subject</span><br /><b>{email.subject}</b></div>
                <pre>{email.body}</pre>
                <div className="row">
                  <button className="ghost" onClick={() => { navigator.clipboard.writeText(`Subject: ${email.subject}\n\n${email.body}`); setCopied(true); }}>{copied ? 'Copied' : 'Copy'}</button>
                  <span className="muted small">by {email.writer}{email.credits ? ` · ${email.credits} credits` : ''}</span>
                </div>
              </div>
            )}
          </aside>}
        </div>
      )}
    </section>
  );
}
