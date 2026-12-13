'use client';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { ArrowUpIcon, SquareIcon } from 'lucide-react';
import type { AgentEvent } from '@/lib/agent';
import Thread, { reportOf } from './analyze/Thread';
import ActionItems from './analyze/ActionItems';
import Overview from './analyze/Overview';
import type { StrategyFinal } from '@/lib/strategy';
import { publicError } from './analyze/run-view';
import type { NotionState } from './analyze/Thread';
import { connectNotion, NOTION_ENABLED } from './analyze/notion-client';
import { briefOf, buildFollowUpGoal, httpError, latestReport, sinceLastVisit, subjectOf, wantsRetry, type Competitor, type Turn, type TurnKind } from './analyze/chat';

type Email = { subject: string; body: string; writer: string; credits: number };

// New chats are strategy runs; the router on the server tells a site, a name and a description apart.
// Research and compare remain only so chats saved before the modes were dropped can still Try again.
const ENDPOINT = { strategy: '/api/strategy', one: '/api/research', compare: '/api/compare' } as const;
const MAX_Q = 2000; // message length cap, so a follow-up plus its context fits the 4000-char goal
const IN_LINE = 'Waiting in line:'; // the queue status line (lib/limits.ts), replaced as the place in line changes

const mono = 'font-[family-name:var(--font-mono)]';
const display = 'font-[family-name:var(--font-display)] tracking-tight';
const rule = 'border-[#0B3A5E]/10';
const muted = 'text-[#0A1F33]/55';
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D9BF0]';
const field = `w-full rounded-lg border ${rule} bg-white px-3 py-2 text-sm outline-none focus:border-[#1D9BF0] focus:ring-4 focus:ring-[#1D9BF0]/12`;
const inkBtn = `rounded-xl bg-[#0A1F33] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0A1F33]/90 disabled:opacity-40 ${focus}`;
const roundBtn = `grid size-9 place-items-center rounded-full bg-[#0A1F33] text-white hover:bg-[#0A1F33]/85 disabled:bg-[#0A1F33]/15 ${focus}`;
const box = `rounded-2xl border ${rule} bg-white shadow-[0_1px_0_rgba(11,58,94,.1),0_12px_32px_-18px_rgba(11,58,94,.35)] transition-shadow focus-within:border-[#1D9BF0] focus-within:shadow-[0_0_0_4px_rgba(29,155,240,.12)]`;

const SAVE_EVERY_MS = 5000; // while a run is going
const saveable = (turns: Turn[]) => turns.map(({ running, ...t }) => t);
// A turn saved mid-run whose page was closed: reopen it as stopped, so Try again resumes it.
const reopen = (turns: Turn[]) => turns.map((t) => ({ ...t, running: false, stopped: t.stopped || (!t.final && !t.error && !t.review) }));

// The start box's placeholder types these out one at a time: a site alone, a site with a note, a description alone.
const EXAMPLES = [
  'cal.com',
  'linear.app — we sell to engineering teams of 10 to 200 people',
  'A design agency for UI, game art, posters and logos, working with indie studios',
];
const START_HINT = ''; // the line above the box already says what to enter

/** Typewriter placeholder: types an example, holds it, deletes it, moves to the next. Static with reduced motion. */
function useTypedPlaceholder(active: boolean): string {
  const [text, setText] = useState('');
  useEffect(() => {
    if (!active || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let i = 0, n = 0, deleting = false, timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const full = EXAMPLES[i];
      n += deleting ? -1 : 1;
      setText(full.slice(0, n));
      let wait = deleting ? 18 : 45 + Math.random() * 40; // uneven, like real typing
      if (!deleting && n === full.length) { deleting = true; wait = 1800; }
      else if (deleting && n === 0) { deleting = false; i = (i + 1) % EXAMPLES.length; wait = 400; }
      timer = setTimeout(tick, wait);
    };
    timer = setTimeout(tick, 600);
    return () => clearTimeout(timer);
  }, [active]);
  return active && text ? text : START_HINT;
}

export default function ResearchApp({ hasLlm, chatId, initialTurns = [], initialStartup }: {
  hasLlm: boolean; chatId?: string; initialTurns?: Turn[]; initialStartup?: string;
}) {
  const [q, setQ] = useState(''); // the message being typed
  const [turns, setTurns] = useState<Turn[]>(() => reopen(initialTurns));
  const typed = useTypedPlaceholder(!turns.length && !q);
  const idRef = useRef(chatId); // this chat's id; set on first save for a new chat
  const dirty = useRef(false); // a turn ran since the last save
  const turnsRef = useRef(turns);
  turnsRef.current = turns;
  const saving = useRef<Promise<unknown>>(Promise.resolve()); // saves go out one at a time, in order
  const [tab, setTab] = useState(0); // compare turn: 0 = comparison, 1 = A, 2 = B
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notion, setNotion] = useState<NotionState | null>(null);
  const abortRef = useRef<AbortController | null>(null); // the running turn's
  const qRef = useRef<HTMLTextAreaElement>(null);

  const [sender, setSender] = useState({ name: '', company: '', offer: '', goal: 'Book a 15-minute intro call' });
  const [email, setEmail] = useState<Email | null>(null);
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const running = turns.some((t) => t.running);
  const [view, setView] = useState<'chat' | 'report' | 'actions'>('chat');
  const [lastSeen, setLastSeen] = useState<number | null>(null); // previous visit to this chat, from this browser

  // Remember this visit; show what changed since the one before it.
  useEffect(() => {
    if (!chatId) return;
    const key = `moatmap:seen:${chatId}`;
    try { const v = Number(localStorage.getItem(key)); if (v) setLastSeen(v); localStorage.setItem(key, String(Date.now())); } catch { /* storage blocked */ }
  }, [chatId]);
  const patch = (id: string, fn: (t: Turn) => Turn) => setTurns((ts) => ts.map((t) => (t.id === id ? fn(t) : t)));

  // Arrived from the landing page with ?startup=… : start the analysis once.
  // Deferred, so Strict Mode's simulated unmount cancels it instead of aborting a started stream.
  useEffect(() => {
    const s = initialStartup?.trim();
    if (!s) return;
    const id = setTimeout(() => send(s));
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tick the running turn's elapsed time once a second.
  useEffect(() => {
    if (!running) return;
    const iv = setInterval(() => setTurns((ts) => ts.map((t) => (t.running ? { ...t, elapsedMs: Date.now() - t.startedAt } : t))), 1000);
    return () => clearInterval(iv);
  }, [running]);

  // Save this chat's turns as they are now. A new chat gets its id and URL on its first save.
  function saveChat(final: boolean) {
    const ts = turnsRef.current;
    if (!ts.length) return;
    const isNew = !idRef.current;
    const id = (idRef.current ??= crypto.randomUUID());
    const first = ts[0];
    const body = JSON.stringify({ title: subjectOf(ts).slice(0, 300), turns: saveable(ts) });
    saving.current = saving.current
      .then(() => fetch(`/api/chats/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body }))
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        // replaceState, not router.replace: changing the route would remount this page and drop the run on screen.
        if (isNew && location.pathname === '/analyze') history.replaceState(null, '', `/analyze/${id}`);
        if (isNew || final) dispatchEvent(new Event('chats-changed')); // the sidebar reloads its list
      })
      .catch((e) => console.error('Saving the chat failed:', e));
  }

  // While a run is going, save its progress every few seconds, so closing the page loses at most that much.
  useEffect(() => {
    if (!running) return;
    const iv = setInterval(() => saveChat(false), SAVE_EVERY_MS);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  // Save when a turn finishes (done, failed or stopped).
  useEffect(() => {
    if (running || !dirty.current) return;
    dirty.current = false;
    saveChat(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  // Leaving the page (another chat, New analysis) saves the running turn's progress, then stops its stream.
  useEffect(() => () => {
    if (turnsRef.current.some((t) => t.running)) saveChat(true);
    abortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // New analysis while on a chat this page started: the URL went /analyze -> /analyze/<id> by replaceState, so the
  // router keeps this same component (same key) when the link goes back to /analyze. Start a blank chat here instead.
  const path = usePathname();
  useEffect(() => {
    if (path !== '/analyze' || !idRef.current) return;
    if (turnsRef.current.some((t) => t.running)) saveChat(true);
    abortRef.current?.abort();
    idRef.current = undefined;
    dirty.current = false;
    setTurns([]); setQ(''); setTab(0); setNotion(null); setEmail(null); setEmailError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  // When a turn finishes, put the cursor back in the message box.
  useEffect(() => {
    if (!running) qRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  // A new turn scrolls into view.
  useEffect(() => {
    const last = turns[turns.length - 1];
    if (!last) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(`turn-${last.id}`)?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turns.length]);

  // The follow-up box grows with its text; CSS max-height stops it at 6 lines.
  useEffect(() => {
    const el = qRef.current;
    if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; }
  }, [q, turns.length > 0]);

  function send(text: string) {
    const kind: TurnKind = turns.length ? 'followup' : 'strategy';
    if (!text.trim() || running) return;
    const last = turns[turns.length - 1];
    if (last && (last.error || last.stopped || last.review) && wantsRetry(text)) { setQ(''); retry(last.id, last.review); return; }
    const t: Turn = {
      id: crypto.randomUUID(), kind, text: text.trim(),
      steps: [], final: null, error: null, credits: 0, startedAt: Date.now(), elapsedMs: 0, running: true, collapsed: false,
    };
    setTurns((ts) => [...ts, t]);
    dirty.current = true;
    setQ('');
    stream(t, turns);
  }

  // Try again: replay the turn in place; a follow-up's goal is rebuilt from the turns before it.
  // Also continues a run paused for competitor review, with the user's list.
  function retry(id: string, competitors?: Competitor[]) {
    const i = turns.findIndex((t) => t.id === id);
    if (i < 0 || running) return;
    const old = turns[i];
    // A failed strategy run resumes from its checkpoint: keep the finished steps and credits, drop the unfinished ones.
    const kept = old.resume ? old.steps.filter((s) => s.kind !== 'tool' || s.summary) : [];
    const t: Turn = { ...old, review: undefined, stopped: false, steps: kept, final: null, error: null, credits: old.resume ? old.credits : 0,
      // A resumed run keeps its clock, so "Worked for" counts the whole run, not just the last attempt.
      startedAt: Date.now() - (old.resume ? old.elapsedMs : 0), elapsedMs: old.resume ? old.elapsedMs : 0, running: true, collapsed: false };
    patch(id, () => t);
    dirty.current = true;
    stream(t, turns.slice(0, i), competitors);
  }

  async function stream(t: Turn, before: Turn[], competitors?: Competitor[]) {
    // A follow-up in a strategy chat is routed on the server: answered from the brief when it can be, small talk costs nothing.
    const [url, body] = t.kind === 'followup' && before[0]?.kind === 'strategy'
      ? ['/api/strategy', { startup: t.text, brief: briefOf(before), goal: buildFollowUpGoal(before, t.text) }]
      : t.kind === 'followup'
      ? ['/api/agent', { goal: buildFollowUpGoal(before, t.text) }]
      : [ENDPOINT[t.kind as keyof typeof ENDPOINT], t.kind === 'compare' ? { a: t.text, b: t.b } : t.kind === 'strategy' ? (t.resume ? { resume: t.resume, startup: t.text, competitors } : { startup: t.text }) : { company: t.text }];
    if (t.kind !== 'followup') { setEmail(null); setEmailError(null); setTab(0); }
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      // One run per user (lib/limits.ts): the server answers 409 while another of this user's runs is going.
      // While the app is busy the stream waits in a shared line; after a while it hands back a ticket, and we
      // reconnect with it right away to keep our place.
      let ticket: string | null = null;
      do {
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ticket ? { ...(body as object), ticket } : body), signal: ac.signal });
        ticket = null;
        if (!res.ok || !res.body) {
          // Usage limits (409/429/503) say what to do, such as when the daily budget resets: show that text.
          const said = [409, 429, 503].includes(res.status) ? ((await res.json().catch(() => null)) as { error?: string } | null)?.error : null;
          patch(t.id, (x) => ({ ...x, error: said || httpError(res.status, t.kind) }));
          return;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split('\n');
          buf = lines.pop() ?? '';
          for (const line of lines) {
            if (!line.trim()) continue;
            const e = JSON.parse(line);
            if (e.type === 'queued' && e.reconnect && e.ticket) ticket = e.ticket;
            handle(t.id, e);
          }
        }
      } while (ticket);
    } catch (e: any) {
      patch(t.id, (x) => (e?.name === 'AbortError' ? { ...x, stopped: true } : { ...x, error: publicError(e?.message ?? String(e)) }));
    } finally {
      patch(t.id, (x) => ({
        ...x, running: false, elapsedMs: Date.now() - x.startedAt,
        error: x.error ?? (x.final || x.stopped || x.review ? null : 'The run ended before an answer. Try again.'),
      }));
    }
  }

  function handle(id: string, e: AgentEvent) {
    switch (e.type) {
      case 'thinking':
      case 'text':
        patch(id, (t) => ({ ...t, steps: [...t.steps, { kind: e.type, text: e.text, at: Date.now() - t.startedAt }] }));
        break;
      case 'tool_call':
        patch(id, (t) => ({ ...t, steps: [...t.steps, { kind: 'tool', id: e.id, name: e.name, input: e.input, at: Date.now() - t.startedAt }] }));
        break;
      case 'tool_result':
        patch(id, (t) => ({
          ...t, credits: t.credits + e.credits,
          steps: t.steps.map((st) => (st.kind === 'tool' && st.id === e.id && !st.summary ? { ...st, summary: e.summary, credits: e.credits, ok: e.ok, doneAt: Date.now() - t.startedAt } : st)),
        }));
        break;
      case 'final':
        patch(id, (t) => ({ ...t, final: e, collapsed: true }));
        break;
      case 'error':
        // publicError drops vendor names and the API resume hint; Try again resumes a strategy run from its checkpoint.
        patch(id, (t) => ({ ...t, error: publicError(e.message), resume: (e as any).runId ?? t.resume }));
        break;
      case 'competitors': // paused: the user confirms the list (CompetitorReview), then the run resumes from here
        patch(id, (t) => ({ ...t, resume: e.runId, review: e.list }));
        break;
      case 'queued': // waiting for a free slot: one status line, replaced as the place in line changes, gone once it starts
        patch(id, (t) => ({
          ...t,
          steps: [
            ...t.steps.filter((s) => !(s.kind === 'text' && s.text.startsWith(IN_LINE))),
            ...(e.position > 0 ? [{ kind: 'text' as const, text: `${IN_LINE} you're #${e.position}, about ${Math.max(1, Math.round(e.etaSec / 60))} min. MoatMap runs a few analyses at a time.`, at: Date.now() - t.startedAt }] : []),
          ],
        }));
        break;
      case 'run': // a strategy run's id, so Try again can resume it even after the page was closed
        patch(id, (t) => ({ ...t, resume: e.runId }));
        break;
    }
  }

  // Outreach sits beside the latest finished research or compare report.
  const outreachTurn = [...turns].reverse().find((t) => (t.kind === 'one' || t.kind === 'compare') && t.final);
  const current = outreachTurn ? reportOf(outreachTurn, tab) : null;

  async function writeEmail() {
    if (!current || emailBusy) return;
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

  function download(t: Turn, text: string) {
    const who = t.kind === 'followup' ? subjectOf(turns) : reportOf(t, tab)?.company ?? t.text;
    const name = who.replace(/^https?:\/\//, '').replace(/[^a-z0-9.-]+/gi, '-');
    const blob = new Blob([text], { type: 'text/markdown' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${t.kind === 'strategy' ? 'strategy-brief' : t.kind === 'followup' ? 'answer' : 'report'}-${name}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // Send to Notion: connect in a popup first if needed (keeps this page's turns), then create the page.
  async function sendToNotion(t: Turn, text: string, retried = false) {
    setNotion({ id: t.id, state: 'busy' });
    const title = t.kind === 'followup' ? subjectOf(turns) : reportOf(t, tab)?.company ?? t.text;
    const res = await fetch('/api/notion', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ markdown: text, title }) }).catch(() => null);
    const j = await res?.json().catch(() => ({})) ?? {};
    if (j.url) return setNotion({ id: t.id, state: 'done', url: j.url });
    if (j.connect && !retried) {
      const r = await connectNotion();
      if (r === 'connected') return sendToNotion(t, text, true);
      return setNotion({ id: t.id, state: 'error', error: r === 'blocked' ? 'Allow pop-ups to connect Notion.' : 'Notion wasn’t connected.' });
    }
    setNotion({ id: t.id, state: 'error', error: j.error ?? 'Couldn’t reach Notion.' });
  }

  function copyReport(t: Turn, text: string) {
    navigator.clipboard.writeText(text);
    setCopiedId(t.id);
    setTimeout(() => setCopiedId(null), 1500);
  }




  const outreach = (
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
  );

  // One message box, as in Claude: on the start screen it opens the chat, below a chat it asks a follow-up.
  const composer = (
    <form onSubmit={(ev) => { ev.preventDefault(); send(q); }} className={`${turns.length ? 'sticky bottom-4 z-10 mt-auto' : ''} ${box}`}>
      <textarea
        ref={qRef} rows={turns.length ? 1 : 2} value={q} maxLength={MAX_Q} readOnly={running} aria-disabled={running} // not disabled: keeps focus while a turn runs
        onChange={(ev) => setQ(ev.target.value)}
        onKeyDown={(ev) => { if (ev.key === 'Enter' && !ev.shiftKey && !ev.nativeEvent.isComposing) { ev.preventDefault(); send(q); } }}
        placeholder={turns.length ? 'Ask a follow-up…' : typed}
        aria-label={turns.length ? 'Ask a follow-up' : 'Your website, or a description of your business'} autoFocus
        className="block max-h-[200px] w-full resize-none overflow-y-auto bg-transparent px-5 pt-4 pb-1 text-[16px] leading-7 outline-none placeholder:text-[#0A1F33]/35 aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
      />
      <div className="flex items-center justify-end gap-3 pr-2.5 pb-2.5 pl-5">
        {q.length > MAX_Q - 200 && <span className={`${mono} text-xs ${muted}`}>{q.length}/{MAX_Q}</span>}
        {running ? (
          <button type="button" onClick={() => abortRef.current?.abort()} aria-label="Stop" title="Stop" className={roundBtn}><SquareIcon className="size-3.5 fill-current" /></button>
        ) : (
          <button type="submit" disabled={!q.trim()} aria-label="Send" title={q.trim() ? 'Send' : 'Type a message first'} className={roundBtn}><ArrowUpIcon className="size-[18px]" strokeWidth={2.5} /></button>
        )}
      </div>
    </form>
  );

  if (!turns.length) return (
    <section className="mx-auto flex min-h-[70vh] max-w-[720px] flex-col justify-center gap-6">
      <div className="text-center">
        <h1 className={`${display} text-[34px] leading-tight font-bold sm:text-[40px]`}>Where can you win?</h1>
        <p className={`mt-2.5 ${muted}`}>Tell us about your business. We’ll research your competition and find the gaps worth taking.</p>
      </div>
      {composer}
    </section>
  );

  const report = latestReport(turns);
  const since = sinceLastVisit(turns, lastSeen);
  return (
    // Full-height column: the message box sits at the bottom of the screen from the first message on, like Claude.
    <section className="mx-auto flex min-h-[calc(100dvh-6.5rem)] w-full max-w-[820px] flex-col">
      <h1 className="sr-only">Analysis of {subjectOf(turns)}</h1>
      <nav role="tablist" aria-label="Chat views" className={`sticky top-0 z-30 flex gap-1 border-b ${rule} bg-[#F3F9FE]/90 pt-3 backdrop-blur`}>
        {(['chat', 'report', 'actions'] as const).map((v) => (
          <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => { setView(v); window.scrollTo(0, 0); }}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-semibold capitalize ${view === v ? 'border-[#1D9BF0] text-[#0A1F33]' : `border-transparent ${muted} hover:text-[#0A1F33]`} ${focus}`}>
            {v}{v === 'report' && since && since.changes.length + since.events.length > 0 && <span aria-label="new" className="ml-1.5 inline-block size-1.5 rounded-full bg-[#1D9BF0] align-middle" />}
          </button>
        ))}
      </nav>
      {view === 'report' && (
        <div className="flex-1 pt-6 pb-10">
          {report ? <Overview turns={turns} final={report.final as StrategyFinal} since={since} chatId={idRef.current}
            onActions={() => { setView('actions'); window.scrollTo(0, 0); }} onChat={() => { setView('chat'); window.scrollTo(0, 0); }} />
            : <p className={muted}>The report appears here when the analysis finishes.</p>}
        </div>
      )}
      {view === 'actions' && <div className="flex-1 pt-6 pb-10"><ActionItems turns={turns} subject={subjectOf(turns)} chatId={idRef.current} /></div>}
      <div className={`flex-1 pt-6 pb-10 ${view === 'chat' ? '' : 'hidden'}`}>
        <Thread
          turns={turns} hasLlm={hasLlm}
          onToggle={(id) => patch(id, (t) => ({ ...t, collapsed: !t.collapsed }))} onRetry={(id) => retry(id)} onConfirm={retry}
          onCopy={copyReport} onDownload={download} copiedId={copiedId} onNotion={NOTION_ENABLED ? sendToNotion : undefined} notion={notion}
          tab={tab} onTab={(i) => { setTab(i); setEmail(null); setEmailError(null); }}
          outreachId={outreachTurn?.id ?? null} outreach={outreach}
        />
      </div>
      {view === 'chat' && composer}
    </section>
  );
}
