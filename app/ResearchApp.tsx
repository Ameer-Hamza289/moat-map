'use client';
import { useEffect, useRef, useState } from 'react';
import { CheckIcon, CopyIcon, DownloadIcon, Loader2Icon, SearchIcon, SquareIcon, XIcon } from 'lucide-react';
import type { AgentEvent } from '@/lib/agent';
import type { StrategyFinal } from '@/lib/strategy';
import Brief from './analyze/Brief';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Message, MessageContent, MessageResponse, MessageActions, MessageAction } from '@/components/ai-elements/message';
import { Reasoning, ReasoningContent, ReasoningTrigger } from '@/components/ai-elements/reasoning';
import { Sources, SourcesContent, SourcesTrigger, Source } from '@/components/ai-elements/sources';
import { Suggestion, Suggestions } from '@/components/ai-elements/suggestion';
import { ChainOfThought, ChainOfThoughtContent, ChainOfThoughtHeader, ChainOfThoughtStep } from '@/components/ai-elements/chain-of-thought';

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

export default function ResearchApp({ examples, compareExamples, strategyExamples, writer, initialStartup, initialMode }: { examples: string[]; compareExamples: [string, string][]; strategyExamples: string[]; writer: string; initialStartup?: string; initialMode?: 'strategy' | 'one' }) {
  const [company, setCompany] = useState('');
  const [mode, setMode] = useState<Mode>(initialMode ?? 'strategy');
  const [companyB, setCompanyB] = useState('');
  const [tab, setTab] = useState(0); // compare mode: 0 = comparison, 1 = A, 2 = B
  const [steps, setSteps] = useState<Step[]>([]);
  const [final, setFinal] = useState<Final | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [credits, setCredits] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const autoRan = useRef(false);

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

  const isStrategy = !!final && 'strategy' in final;
  const thinking = steps.filter((s) => s.kind === 'thinking').map((s) => (s as { text: string }).text).join('\n\n');
  const timeline = steps.filter((s) => s.kind !== 'thinking');
  const lastIdx = timeline.length - 1;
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

  return (
    <section className="space-y-6">
      <Tabs value={mode} onValueChange={(v) => !running && setMode(v as Mode)}>
        <TabsList>
          <TabsTrigger value="strategy" disabled={running}>Analyze my startup</TabsTrigger>
          <TabsTrigger value="one" disabled={running}>Research a company</TabsTrigger>
          <TabsTrigger value="compare" disabled={running}>Compare two</TabsTrigger>
        </TabsList>
      </Tabs>

      <form onSubmit={(ev) => { ev.preventDefault(); run(company, companyB); }} className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Input value={company} onChange={(ev) => setCompany(ev.target.value)} placeholder={PLACEHOLDER[mode]} autoFocus className="h-10" />
        {mode === 'compare' && <span className="text-sm text-muted-foreground">vs</span>}
        {mode === 'compare' && <Input value={companyB} onChange={(ev) => setCompanyB(ev.target.value)} placeholder="Second company, e.g. Jira" className="h-10" />}
        {running ? (
          <Button type="button" variant="outline" className="h-10" onClick={() => abortRef.current?.abort()}><SquareIcon className="size-4" />Stop</Button>
        ) : (
          <Button type="submit" className="h-10" disabled={!company.trim() || (mode === 'compare' && !companyB.trim())}><SearchIcon className="size-4" />{submitLabel}</Button>
        )}
      </form>

      <Suggestions>
        {mode === 'strategy' && strategyExamples.map((ex) => <Suggestion key={ex} suggestion={ex} disabled={running} onClick={run} />)}
        {mode === 'one' && examples.map((ex) => <Suggestion key={ex} suggestion={ex} disabled={running} onClick={run} />)}
        {mode === 'compare' && compareExamples.map(([x, y]) => (
          <Suggestion key={x + y} suggestion={`${x} vs ${y}`} disabled={running} onClick={() => { setCompany(x); setCompanyB(y); run(x, y); }} />
        ))}
      </Suggestions>

      {mode === 'strategy' && !final && !running && steps.length === 0 && (
        <p className="text-sm text-muted-foreground">
          The agent reads your site, finds your competitors on its own, researches their pricing, launches and what customers complain about, then writes a cited gap report, ranked ideas and implementation plans. Takes 2-4 minutes and about 120 Olostep credits.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>Reasoning: {writer}</span>
        <Badge variant="secondary">Olostep credits this run: {credits}</Badge>
      </div>

      {steps.length > 0 && (
        <ChainOfThought defaultOpen>
          <ChainOfThoughtHeader>{running ? 'Working…' : `Done · ${timeline.filter((s) => s.kind === 'tool').length} steps`}</ChainOfThoughtHeader>
          <ChainOfThoughtContent>
            {timeline.map((st, i) =>
              st.kind === 'tool' ? (
                <ChainOfThoughtStep
                  key={i}
                  icon={st.summary ? (st.ok ? CheckIcon : XIcon) : Loader2Icon}
                  status={st.summary ? 'complete' : 'active'}
                  label={<span className={st.ok === false ? 'text-destructive' : undefined}>{TOOL_LABEL[st.name] ?? st.name} <code className="rounded bg-muted px-1.5 py-0.5 text-xs break-all">{describeInput(st.input)}</code></span>}
                  description={st.summary ? `${st.summary} · ${st.credits} credits` : undefined}
                />
              ) : (
                <ChainOfThoughtStep key={i} status={i === lastIdx && running ? 'active' : 'complete'} label={st.text} />
              ),
            )}
          </ChainOfThoughtContent>
        </ChainOfThought>
      )}

      {thinking && (
        <Reasoning isStreaming={running && !final}>
          <ReasoningTrigger />
          <ReasoningContent>{thinking}</ReasoningContent>
        </Reasoning>
      )}

      {error && <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}

      {final && isStrategy && <Brief final={final as StrategyFinal} onCopy={copyReport} onDownload={download} copied={reportCopied} />}

      {final && !isStrategy && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0 space-y-4">
            {final.reports && (
              <Tabs value={String(tab)} onValueChange={(v) => { setTab(Number(v)); setEmail(null); }}>
                <TabsList>
                  {['Comparison', ...final.reports.map((r) => r.company)].map((t, i) => <TabsTrigger key={t + i} value={String(i)}>{t}</TabsTrigger>)}
                </TabsList>
              </Tabs>
            )}
            <Message from="assistant">
              <MessageContent className="rounded-xl border bg-card p-6">
                <MessageResponse>{current?.text ?? final.text}</MessageResponse>
              </MessageContent>
              <MessageActions>
                <MessageAction label="Copy" tooltip="Copy as Markdown" onClick={copyReport}>{reportCopied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}</MessageAction>
                <MessageAction label="Download" tooltip="Download .md" onClick={download}><DownloadIcon className="size-4" /></MessageAction>
              </MessageActions>
            </Message>
            <p className="text-xs text-muted-foreground">{final.steps} steps · {final.credits} Olostep credits · {final.sources.length} sources</p>
            {sources && sources.length > 0 && (
              <Sources>
                <SourcesTrigger count={sources.length} />
                <SourcesContent>
                  {sources.map((u) => <Source key={u} href={u} title={u.replace(/^https?:\/\//, '')} />)}
                </SourcesContent>
              </Sources>
            )}
          </div>

          {!isStrategy && (
            <Card className="h-fit lg:sticky lg:top-4">
              <CardHeader><CardTitle>Personalized outreach</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">{current ? <>Written only from the cited report on <b>{current.company}</b>.</> : 'Pick a company tab to write an email to it.'}</p>
                <div className="space-y-1.5"><Label>Your name</Label><Input value={sender.name} onChange={(e) => setSender({ ...sender, name: e.target.value })} placeholder="Hamza" /></div>
                <div className="space-y-1.5"><Label>Your company</Label><Input value={sender.company} onChange={(e) => setSender({ ...sender, company: e.target.value })} placeholder="Acme Analytics" /></div>
                <div className="space-y-1.5"><Label>What you offer</Label><Textarea rows={2} value={sender.offer} onChange={(e) => setSender({ ...sender, offer: e.target.value })} placeholder="Usage-based billing analytics for dev-tool companies" /></div>
                <div className="space-y-1.5"><Label>Goal</Label><Input value={sender.goal} onChange={(e) => setSender({ ...sender, goal: e.target.value })} /></div>
                <Button className="w-full" onClick={writeEmail} disabled={emailBusy || !current}>{emailBusy ? 'Writing…' : email ? 'Rewrite email' : 'Write outreach email'}</Button>
                {emailError && <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{emailError}</div>}
                {email && (
                  <div className="space-y-2 border-t pt-3">
                    <div><span className="text-xs text-muted-foreground">Subject</span><br /><b>{email.subject}</b></div>
                    <pre className="whitespace-pre-wrap rounded-lg border bg-muted/50 p-3 font-sans text-sm">{email.body}</pre>
                    <div className="flex items-center gap-3">
                      <Button variant="outline" size="sm" onClick={() => { navigator.clipboard.writeText(`Subject: ${email.subject}\n\n${email.body}`); setCopied(true); }}>{copied ? 'Copied' : 'Copy'}</Button>
                      <span className="text-xs text-muted-foreground">by {email.writer}{email.credits ? ` · ${email.credits} credits` : ''}</span>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </section>
  );
}
