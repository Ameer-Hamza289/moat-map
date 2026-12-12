'use client';
import { useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { AgentEvent } from '@/lib/agent';

type Step =
  | { kind: 'thinking' | 'text'; text: string }
  | { kind: 'tool'; id: string; name: string; input: unknown; summary?: string; credits?: number; ok?: boolean };

const TOOL_LABEL: Record<string, string> = {
  web_search: 'Searching the web',
  read_url: 'Reading page',
  extract: 'Extracting fields',
  list_site_urls: 'Mapping site',
  quick_answer: 'Quick answer',
  synthesize: 'Writing cited answer (Olostep Answers)',
};

function describeInput(name: string, input: any): string {
  if (!input) return '';
  return input.query ?? input.url ?? input.question ?? JSON.stringify(input).slice(0, 120);
}

export default function AgentRunner({ examples }: { examples: string[] }) {
  const [goal, setGoal] = useState('');
  const [steps, setSteps] = useState<Step[]>([]);
  const [final, setFinal] = useState<Extract<AgentEvent, { type: 'final' }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [credits, setCredits] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  async function run(g: string) {
    if (!g.trim() || running) return;
    setGoal(g);
    setSteps([]); setFinal(null); setError(null); setCredits(0); setRunning(true);
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const res = await fetch('/api/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: g }),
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
        for (const line of lines) if (line.trim()) handle(JSON.parse(line) as AgentEvent);
      }
    } catch (e: any) {
      if (e?.name !== 'AbortError') setError(e?.message ?? String(e));
    } finally {
      setRunning(false);
    }
  }

  function handle(e: AgentEvent) {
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
        setSteps((s) => s.map((st) => (st.kind === 'tool' && st.id === e.id ? { ...st, summary: e.summary, credits: e.credits, ok: e.ok } : st)));
        break;
      case 'final':
        setFinal(e);
        break;
      case 'error':
        setError(e.message);
        break;
    }
  }

  return (
    <section>
      <form onSubmit={(ev) => { ev.preventDefault(); run(goal); }}>
        <textarea
          value={goal}
          onChange={(ev) => setGoal(ev.target.value)}
          placeholder="What should the agent find out?"
          rows={3}
          onKeyDown={(ev) => { if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) run(goal); }}
        />
        <div className="row">
          <button type="submit" disabled={running || !goal.trim()}>{running ? 'Working…' : 'Run agent'}</button>
          {running && <button type="button" className="ghost" onClick={() => abortRef.current?.abort()}>Stop</button>}
          <span className="muted">Olostep credits this run: {credits}</span>
        </div>
      </form>

      <div className="examples">
        {examples.map((ex) => (
          <button key={ex} className="chip" disabled={running} onClick={() => run(ex)}>{ex}</button>
        ))}
      </div>

      {steps.length > 0 && (
        <ol className="steps">
          {steps.map((st, i) =>
            st.kind === 'tool' ? (
              <li key={i} className={`step tool ${st.ok === false ? 'bad' : ''}`}>
                <span className="dot">{st.summary ? (st.ok ? '✓' : '✗') : <span className="spin" />}</span>
                <div>
                  <b>{TOOL_LABEL[st.name] ?? st.name}</b> <code>{describeInput(st.name, st.input)}</code>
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
          {running && !final && <li className="step muted"><span className="dot"><span className="spin" /></span>Thinking…</li>}
        </ol>
      )}

      {error && <div className="error">{error}</div>}

      {final && (
        <article className="result">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{final.text}</ReactMarkdown>
          <p className="muted small">{final.steps} steps · {final.credits} Olostep credits · {final.sources.length} sources touched</p>
        </article>
      )}
    </section>
  );
}
