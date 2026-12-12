// at / doneAt: ms since the turn started, stamped in the browser as events arrive (older saved chats have none).
export type Step =
  | { kind: 'thinking' | 'text'; text: string; at?: number }
  | { kind: 'tool'; id: string; name: string; input: unknown; summary?: string; credits?: number; ok?: boolean; at?: number; doneAt?: number };
export type Actor = 'olostep' | 'llm' | 'both' | 'code';
export type StageId = 'site' | 'competitors' | 'research' | 'complaints' | 'gaps' | 'plans';
export type CallStatus = 'working' | 'done' | 'failed' | 'stopped';
export type CallView = { id: string; name: string; label: string; actor: Actor; endpoint: string; verb: string; target: string; summary?: string; credits?: number; status: CallStatus; input: unknown; at?: number; ms?: number };
/** The run as log lines, in the order they happened: a stage heading when a stage starts, calls, notes, model thinking. */
export type LogLine =
  | { type: 'stage'; id: StageId; label: string }
  | { type: 'call'; call: CallView }
  | { type: 'note'; text: string; at?: number; warn?: boolean }
  | { type: 'think'; text: string; at?: number };
export type StageView = { id: StageId; label: string; actors: Actor[]; status: 'waiting' | CallStatus; calls: CallView[]; fallbacks: string[] };
export type RunView = {
  stages: StageView[];
  calls: CallView[];
  olostepCalls: number;
  llmCalls: number;
  active: 'olostep' | 'llm' | null;
  caption: string | null;
  creditCap: number | null;
  lines: LogLine[];
  notes: string[];              // text steps outside stages: all in other modes; in strategy mode, notices like "Resuming run" (not Plan: or fallbacks)
};

type Info = { label: string; actor: Actor; endpoint: string; stage?: StageId };
export const TOOL_INFO: Record<string, Info> = {
  find_website: { label: 'Finding the official website', actor: 'olostep', endpoint: '/v1/searches', stage: 'site' },
  list_site_urls: { label: 'Mapping the site', actor: 'olostep', endpoint: '/v1/maps', stage: 'site' },
  read_url: { label: 'Reading page', actor: 'olostep', endpoint: '/v1/scrapes', stage: 'site' },
  profile_product: { label: 'Understanding your business', actor: 'llm', endpoint: 'LLM', stage: 'site' },
  profile_from_description: { label: 'Understanding your business', actor: 'llm', endpoint: 'LLM', stage: 'site' },
  site_history: { label: 'Looking at how the site changed over time', actor: 'code', endpoint: 'check', stage: 'research' },
  find_competitors: { label: 'Finding your competitors', actor: 'olostep', endpoint: '/v1/answers', stage: 'competitors' },
  research_competitor: { label: 'Researching competitor', actor: 'both', endpoint: '/v1/scrapes', stage: 'research' },
  mine_complaints: { label: 'Finding gaps in forums and reviews', actor: 'both', endpoint: '/v1/searches', stage: 'complaints' },
  gap_analysis: { label: 'Analyzing gaps and ranking ideas', actor: 'llm', endpoint: 'LLM', stage: 'gaps' },
  plan_implementation: { label: 'Drafting implementation plans', actor: 'llm', endpoint: 'LLM', stage: 'plans' },
  forecast_competitors: { label: 'Forecasting what rivals do next', actor: 'llm', endpoint: 'LLM', stage: 'plans' },
  answer_from_brief: { label: 'Answering from your brief', actor: 'llm', endpoint: 'LLM' },
  news_search: { label: 'Searching recent news', actor: 'olostep', endpoint: '/v1/searches' },
  web_search: { label: 'Searching the web', actor: 'olostep', endpoint: '/v1/searches' },
  extract: { label: 'Extracting fields', actor: 'olostep', endpoint: '/v1/scrapes' },
  hiring_signals: { label: 'Extracting hiring signals', actor: 'olostep', endpoint: '/v1/scrapes' },
  quick_answer: { label: 'Quick answer', actor: 'olostep', endpoint: '/v1/answers' },
  synthesize: { label: 'Writing the report', actor: 'olostep', endpoint: '/v1/answers' },
  compare: { label: 'Writing the side-by-side comparison', actor: 'llm', endpoint: 'LLM' },
  critic: { label: 'Checking every claim has a source', actor: 'code', endpoint: 'check' },
};

const STAGES: { id: StageId; label: string }[] = [
  { id: 'site', label: 'Read your site' },
  { id: 'competitors', label: 'Find your competitors' },
  { id: 'research', label: 'Research each competitor' },
  { id: 'complaints', label: 'Find the gaps' },
  { id: 'gaps', label: 'Rank the ideas' },
  { id: 'plans', label: 'Draft implementation plans' },
];

// What the user sees: a plain verb per endpoint, never a vendor path.
const VERB: Record<string, string> = { '/v1/searches': 'Search', '/v1/maps': 'Map', '/v1/scrapes': 'Read', '/v1/answers': 'Ask', LLM: 'Analyze', check: 'Check' };
export const FALLBACK_NOTE = 'Switched to a backup method for this step. The run continues.';
const ACTOR_NAME = { olostep: 'Web', llm: 'Analysis' } as const;

/** Backend text with vendor and provider names swapped for neutral words, for display. */
export function publicError(msg: string): string {
  const s = msg
    // The failover's own report ("No analysis provider available: groq:qwen/…: circuit open | …"): one plain sentence.
    .replace(/No (?:analysis|LLM) provider available:?[^)\n]*/gi, 'the analysis service is unavailable right now')
    .replace(/\b(?:groq|anthropic|openai|claude):[\w./-]+(?::\s*circuit open)?/g, 'the analysis service') // failover keys are lowercase provider:model
    .replace(/\. Progress is saved[\s\S]*$/, '')
    .replace(/\s*\((?:llm_extract|Answers)[^)]*\)/g, '')
    .replace(/\b(?:Claude|Groq|OpenAI-compatible LLM|OpenAI|Anthropic)\b(?:\s*\([^)]*\))?/g, 'the analysis service')
    .replace(/\bOlostep (?:Answers|only)\b/g, 'the agent')
    .replace(/\s*with Olostep\b/g, '')
    .replace(/\bOlostep\b/g, 'the web reader')
    .replace(/\bLLM\b/g, 'analysis')
    .replace(/\bllm_extract\b/g, 'extraction')
    .replace(/\s*\/v1\/\w+/g, '')
    .replace(/ {2,}/g, ' ');
  return s.replace(/^the /, 'The ');
}

export function describeInput(input: any): string {
  if (!input) return '';
  const v = input.query ?? input.url ?? input.question ?? input.companies ?? input.check ?? input.description ?? input.company ?? input.name;
  // Never raw JSON on screen: an input with none of the known fields shows nothing.
  return typeof v === 'string' ? v : Array.isArray(v) ? v.join(', ') : '';
}

const target = (input: unknown) => String(describeInput(input)).replace(/https?:\/\/(www\.)?/g, '').replace(/www\./g, '');
const isOlostep = (a: Actor) => a === 'olostep' || a === 'both';
const isLlm = (a: Actor) => a === 'llm' || a === 'both';

export function deriveRun(steps: Step[], opts: { strategy: boolean; running: boolean; llm?: boolean }): RunView {
  const stages: StageView[] = opts.strategy
    ? STAGES.map((s) => ({
        ...s,
        actors: [...new Set(Object.values(TOOL_INFO).filter((i) => i.stage === s.id).map((i) => i.actor))],
        status: 'waiting', calls: [], fallbacks: [],
      }))
    : [];
  const calls: CallView[] = [];
  const notes: string[] = [];
  const lines: LogLine[] = [];
  const started = new Set<StageId>();
  let creditCap: number | null = null;
  let lastStage: StageView | undefined;

  for (const st of steps) {
    if (st.kind !== 'tool') {
      if (st.kind === 'thinking') { if (st.text.trim()) lines.push({ type: 'think', text: publicError(st.text.trim()), at: st.at }); continue; }
      const m = /Budget: (\d+) credits/.exec(st.text);
      if (m) creditCap = Number(m[1]);
      if (opts.strategy && st.text.startsWith('LLM provider unavailable') && lastStage) { lastStage.fallbacks.push(FALLBACK_NOTE); lines.push({ type: 'note', text: FALLBACK_NOTE, at: st.at, warn: true }); }
      else if (!opts.strategy || !st.text.startsWith('Plan:')) { notes.push(publicError(st.text)); lines.push({ type: 'note', text: publicError(st.text), at: st.at }); }
      continue;
    }
    const info = TOOL_INFO[st.name];
    const call: CallView = {
      id: st.id, name: st.name, label: info?.label ?? st.name, actor: info?.actor ?? 'code', endpoint: info?.endpoint ?? st.name, verb: VERB[info?.endpoint ?? ''] ?? 'Run',
      target: target(st.input), summary: st.summary && publicError(st.summary), credits: st.credits, input: st.input,
      status: st.ok === undefined ? (opts.running ? 'working' : 'stopped') : st.ok ? 'done' : 'failed',
      at: st.at, ms: st.at != null && st.doneAt != null ? st.doneAt - st.at : undefined,
    };
    calls.push(call);
    const stage = stages.find((s) => s.id === info?.stage);
    if (stage) {
      stage.calls.push(call); lastStage = stage;
      if (!started.has(stage.id)) { started.add(stage.id); lines.push({ type: 'stage', id: stage.id, label: stage.label }); }
    }
    lines.push({ type: 'call', call });
  }

  for (const s of stages) {
    if (!s.calls.length) continue;
    const has = (x: CallStatus) => s.calls.some((c) => c.status === x);
    s.status = has('working') ? 'working' : has('stopped') ? 'stopped' : s.calls.every((c) => c.status === 'failed') ? 'failed' : 'done';
  }

  const working = calls.filter((c) => c.status === 'working').pop();
  let active: RunView['active'] = working && working.actor !== 'code' ? (isOlostep(working.actor) ? 'olostep' : 'llm') : null;
  let caption = active ? `${ACTOR_NAME[active]} · ${working!.label}${/^\S+$/.test(working!.target) ? ` ${working!.target}` : ''}` : null;
  // Research/compare agent loop: between tool rounds and during the final write the LLM is working with no call open.
  if (opts.running && !opts.strategy && (opts.llm ?? true) && calls.length > 0 && !working) {
    active = 'llm';
    caption = 'Analysis · reading results and writing the report';
  }
  return {
    stages, calls, lines, notes, creditCap, active, caption,
    olostepCalls: calls.filter((c) => isOlostep(c.actor)).length,
    llmCalls: calls.filter((c) => isLlm(c.actor)).length,
  };
}
