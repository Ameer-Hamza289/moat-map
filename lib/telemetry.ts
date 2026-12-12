// Run-scoped telemetry: one ledger per agent run with every Olostep call and LLM call as a span.
// - Budget guardrail: Olostep calls reserve credits before they are sent; past the cap they throw BudgetExceeded.
// - Cost report: credits and tokens per step and per model, priced in USD (lib/pricing.ts).
// - Trace: the run's spans are saved (MongoDB `runs`, or .data/runs/<id>.json without a database; lib/store.ts) for debugging and evaluation.
// Context flows through AsyncLocalStorage, so lib/olostep.ts and lib/llm.ts record spans without
// threading a run object through every helper. Work is attributed to a step by wrapping it in run.step().
import { AsyncLocalStorage } from 'node:async_hooks';
import { save } from './store';
import { llmUsd, olostepUsd } from './pricing';

export type OlostepSpan = { kind: 'olostep'; step: string; endpoint: string; credits: number; cached: boolean; ms: number; ok: boolean; error?: string };
export type LlmSpan = { kind: 'llm'; step: string; provider: string; model: string; inTokens: number; outTokens: number; ms: number; retries: number; ok: boolean; json: boolean; error?: string };
export type SchemaSpan = { kind: 'schema'; step: string; name: string; ok: boolean; repaired: boolean; issues: number };
export type GuardSpan = { kind: 'guard'; step: string; flags: number; source: string };
export type Span = (OlostepSpan | LlmSpan | SchemaSpan | GuardSpan) & { at: number };

export class BudgetExceeded extends Error {
  constructor(public cap: number, public spent: number, public want: number) {
    super(`Olostep credit budget reached: ${spent} spent, ${want} more requested, cap ${cap}`);
  }
}

export type StepCost = { step: string; credits: number; olostepCalls: number; cachedCalls: number; llmCalls: number; inTokens: number; outTokens: number; ms: number; usd: number };
export type CostReport = {
  runId: string;
  ms: number;
  credits: number;
  creditCap: number;
  olostepCalls: number;
  cachedCalls: number;
  llmCalls: number;
  inTokens: number;
  outTokens: number;
  llmRetries: number;
  schema: { checked: number; valid: number; repaired: number };
  /** Instruction-like phrases removed from untrusted sources (lib/guard.ts). */
  injectionFlags: number;
  usd: { olostep: number; llm: number; total: number };
  byStep: StepCost[];
  byModel: { model: string; calls: number; inTokens: number; outTokens: number; usd: number }[];
};

/** Credits of the Olostep calls made inside one run.step() call (e.g. one tool call), from the ledger: cache hits are 0. */
export type Tally = { credits: number };
const als = new AsyncLocalStorage<{ run: Run; step: string; tally?: Tally }>();

/** LLM tokens used by one request, whatever run it belongs to (lib/limits.ts charges them to the user's daily quota). */
export type Meter = { tokens: number };
const meterAls = new AsyncLocalStorage<Meter>();

/**
 * Drive an async generator with every step of it inside `wrap` (an AsyncLocalStorage scope), closing it if the
 * consumer stops early. Each next() runs the generator body until its next yield, so every call it makes in
 * between (Olostep, LLM) sees the scope.
 */
async function* driveWithin<T>(gen: AsyncGenerator<T>, wrap: <R>(fn: () => R) => R): AsyncGenerator<T> {
  let done = false;
  try {
    for (;;) {
      const r = await wrap(() => gen.next());
      if (r.done) { done = true; return; }
      yield r.value;
    }
  } finally {
    if (!done) await gen.return(undefined as any);
  }
}
/** Attribute everything a generator does to `run` and `step`. */
export const within = <T>(run: Run, step: string, gen: AsyncGenerator<T>) => driveWithin(gen, (fn) => als.run({ run, step }, fn));
/** Count the LLM tokens everything a generator does uses into `meter`. */
export const metered = <T>(meter: Meter, gen: AsyncGenerator<T>) => driveWithin(gen, (fn) => meterAls.run(meter, fn));
/** Same as metered, for one promise. */
export const meteredCall = <T>(meter: Meter, fn: () => Promise<T>) => meterAls.run(meter, fn);

export class Run {
  readonly id: string;
  readonly startedAt = Date.now();
  readonly spans: Span[] = [];
  private reserved = 0;

  constructor(public kind: string, public input: string, public creditCap: number) {
    this.id = `${kind}-${new Date().toISOString().replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 6)}`;
  }

  /** Run fn with every Olostep/LLM call inside it attributed to this run and step (and counted into `tally`, if given). */
  step<T>(step: string, fn: () => Promise<T>, tally?: Tally): Promise<T> {
    return als.run({ run: this, step, tally }, fn);
  }

  get credits() { return this.spans.reduce((n, s) => n + (s.kind === 'olostep' ? s.credits : 0), 0); }
  /** Credits spent inside one step. Exact even when steps run in parallel (unlike a before/after difference of run.credits). */
  stepCredits(step: string) { return this.spans.reduce((n, s) => n + (s.kind === 'olostep' && s.step === step ? s.credits : 0), 0); }
  /** Credits spent plus credits reserved by calls still in flight. */
  get committed() { return this.credits + this.reserved; }
  canSpend(n: number) { return this.committed + n <= this.creditCap; }

  reserve(n: number) {
    if (!this.canSpend(n)) throw new BudgetExceeded(this.creditCap, this.committed, n);
    this.reserved += n;
    return () => { this.reserved -= n; };
  }

  record(span: Span) { this.spans.push(span); }

  report(): CostReport {
    const ol = this.spans.filter((s): s is OlostepSpan & { at: number } => s.kind === 'olostep');
    const ll = this.spans.filter((s): s is LlmSpan & { at: number } => s.kind === 'llm');
    const sc = this.spans.filter((s): s is SchemaSpan & { at: number } => s.kind === 'schema');
    const steps = [...new Set(this.spans.map((s) => s.step))];
    const byStep = steps.map((step) => {
      const o = ol.filter((s) => s.step === step), l = ll.filter((s) => s.step === step);
      const credits = sum(o.map((s) => s.credits));
      const usd = olostepUsd(credits) + sum(l.map((s) => llmUsd(s.model, s.inTokens, s.outTokens)));
      return {
        step, credits, olostepCalls: o.length, cachedCalls: o.filter((s) => s.cached).length, llmCalls: l.length,
        inTokens: sum(l.map((s) => s.inTokens)), outTokens: sum(l.map((s) => s.outTokens)),
        ms: sum([...o, ...l].map((s) => s.ms)), usd: round(usd),
      };
    });
    const models = [...new Set(ll.map((s) => s.model))];
    const byModel = models.map((model) => {
      const l = ll.filter((s) => s.model === model);
      const inTokens = sum(l.map((s) => s.inTokens)), outTokens = sum(l.map((s) => s.outTokens));
      return { model, calls: l.length, inTokens, outTokens, usd: round(llmUsd(model, inTokens, outTokens)) };
    });
    const credits = this.credits;
    const usdLlm = sum(byModel.map((m) => m.usd)), usdOl = olostepUsd(credits);
    return {
      runId: this.id, ms: Date.now() - this.startedAt, credits, creditCap: this.creditCap,
      olostepCalls: ol.length, cachedCalls: ol.filter((s) => s.cached).length, llmCalls: ll.length,
      inTokens: sum(ll.map((s) => s.inTokens)), outTokens: sum(ll.map((s) => s.outTokens)), llmRetries: sum(ll.map((s) => s.retries)),
      schema: { checked: sc.length, valid: sc.filter((s) => s.ok).length, repaired: sc.filter((s) => s.repaired).length },
      injectionFlags: sum(this.spans.map((s) => (s.kind === 'guard' ? s.flags : 0))),
      usd: { olostep: round(usdOl), llm: round(usdLlm), total: round(usdOl + usdLlm) },
      byStep, byModel,
    };
  }

  /** Save the full trace (spans + cost report). Best effort; returns where it went. */
  async save(extra: Record<string, unknown> = {}) {
    try {
      return await save('runs', this.id, { id: this.id, kind: this.kind, input: this.input, cost: this.report(), ...extra, spans: this.spans });
    } catch {
      return null;
    }
  }
}

/** The run and step the current async call belongs to, if any. */
export function current() { return als.getStore() ?? null; }

export function recordSpan(span: Omit<OlostepSpan, 'step'> | Omit<LlmSpan, 'step'> | Omit<SchemaSpan, 'step'> | Omit<GuardSpan, 'step'>) {
  const m = meterAls.getStore();
  if (m && span.kind === 'llm') m.tokens += span.inTokens + span.outTokens;
  const c = als.getStore();
  if (c && span.kind === 'olostep' && c.tally) c.tally.credits += span.credits;
  if (c) c.run.record({ ...span, step: c.step, at: Date.now() } as Span);
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const round = (n: number) => Math.round(n * 10000) / 10000;
