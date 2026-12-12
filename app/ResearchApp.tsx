'use client';
import { useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { AgentEvent } from '@/lib/agent';

type Step =
  | { kind: 'thinking' | 'text'; text: string }
  | { kind: 'tool'; id: string; name: string; input: unknown; summary?: string; credits?: number; ok?: boolean };
type Final = Extract<AgentEvent, { type: 'final' }> & { meta?: { company: string; website: string | null } };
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
};

function describeInput(input: any): string {
  if (!input) return '';
  return input.query ?? input.url ?? input.question ?? JSON.stringify(input).slice(0, 120);
}

export default function ResearchApp({ examples, writer }: { examples: string[]; writer: string }) {
  const [company, setCompany] = useState('');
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

  async function run(c: string) {
    if (!c.trim() || running) return;
    setCompany(c);
    setSteps([]); setFinal(null); setError(null); setCredits(0); setEmail(null); setEmailError(null); setRunning(true);
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const res = await fetch('/api/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company: c }),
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

  async function writeEmail() {
    if (!final || emailBusy) return;
    setEmailBusy(true); setEmailError(null); setCopied(false);
    try {
      const res = await fetch('/api/outreach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company: final.meta?.company ?? company, report: final.text, sender }),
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

  return (
    <section>
      <form onSubmit={(ev) => { ev.preventDefault(); run(company); }} className="search">
        <input
          value={company}
          onChange={(ev) => setCompany(ev.target.value)}
          placeholder="Company name or website, e.g. Linear or posthog.com"
          autoFocus
        />
        <button type="submit" disabled={running || !company.trim()}>{running ? 'Researching…' : 'Research'}</button>
        {running && <button type="button" className="ghost" onClick={() => abortRef.current?.abort()}>Stop</button>}
      </form>
      <div className="row">
        <div className="examples">
          {examples.map((ex) => (
            <button key={ex} className="chip" disabled={running} onClick={() => run(ex)}>{ex}</button>
          ))}
        </div>
      </div>
      <p className="muted small">Writer: {writer} · Olostep credits this run: <b>{credits}</b></p>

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
        <div className="grid">
          <article className="result">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: (p) => <a {...p} target="_blank" rel="noreferrer" /> }}>{final.text}</ReactMarkdown>
            <p className="muted small">{final.steps} steps · {final.credits} Olostep credits · {final.sources.length} sources</p>
          </article>

          <aside className="outreach">
            <h3>Personalized outreach</h3>
            <p className="muted small">Written only from the cited report on the left.</p>
            <label>Your name<input value={sender.name} onChange={(e) => setSender({ ...sender, name: e.target.value })} placeholder="Hamza" /></label>
            <label>Your company<input value={sender.company} onChange={(e) => setSender({ ...sender, company: e.target.value })} placeholder="Acme Analytics" /></label>
            <label>What you offer<textarea rows={2} value={sender.offer} onChange={(e) => setSender({ ...sender, offer: e.target.value })} placeholder="Usage-based billing analytics for dev-tool companies" /></label>
            <label>Goal<input value={sender.goal} onChange={(e) => setSender({ ...sender, goal: e.target.value })} /></label>
            <button onClick={writeEmail} disabled={emailBusy}>{emailBusy ? 'Writing…' : email ? 'Rewrite email' : 'Write outreach email'}</button>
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
          </aside>
        </div>
      )}
    </section>
  );
}
