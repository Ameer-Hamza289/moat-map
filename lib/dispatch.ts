// One entry point for a message typed into the strategy app: route it (lib/router.ts), then run only what
// that route needs. The decision is streamed first as a `route` event so the trace and UI can show it.
import type { AgentEvent } from './agent';
import { runStrategy, type StrategyFinal } from './strategy';
import { chatReply, routeInput, type Routed } from './router';
import { parseBrief, runFollowUp } from './followup';
import type { LLM } from './llm';

export type RouteEvent = { type: 'route'; route: Routed['route']; by: Routed['by']; reason: string; need?: string };
export type DispatchOptions = {
  /** The strategy object of the brief on screen, if any (makes follow-ups possible). */
  brief?: unknown;
  /** Web-agent goal for follow-ups that need fresh research (question + brief context). */
  goal?: string;
  owner?: string;
  /** Olostep credit cap for whatever runs (the user's quota left today; lib/limits.ts). */
  maxCredits?: number;
  /** Wait for a run slot and reserve credits (lib/limits.ts Admitted.waitTurn). Skipped for small talk, which is free. */
  waitTurn?: (cap: number) => AsyncGenerator<AgentEvent, number | null>;
  /** Test hooks. */
  routerLLM?: LLM | null;
  followupLLM?: LLM | null;
  strategy?: typeof runStrategy;
  web?: (goal: string) => AsyncGenerator<AgentEvent>;
};

export async function* dispatch(text: string, opts: DispatchOptions = {}): AsyncGenerator<AgentEvent | StrategyFinal | RouteEvent> {
  const brief = parseBrief(opts.brief);
  const r = await routeInput(text, { hasBrief: !!brief, llm: opts.routerLLM });
  yield { type: 'route', route: r.route, by: r.by, reason: r.reason, need: r.need };
  const strategy = opts.strategy ?? runStrategy;
  if (r.route === 'chat') {
    yield { type: 'final', text: chatReply(r.chat), sources: [], credits: 0, steps: 0 };
    return;
  }
  // Everything else uses the LLM and maybe credits: take a place in the shared queue and reserve the budget first.
  if (opts.waitTurn) {
    const reserved = yield* opts.waitTurn(opts.maxCredits ?? Infinity);
    if (reserved === null) return;
    opts = { ...opts, maxCredits: reserved };
  }
  switch (r.route) {
    case 'url':
      // "our site is posthog.com, we sell to startups...": read the site, and keep the founder's words as context.
      yield* strategy(r.target ?? text, { owner: opts.owner, maxCredits: opts.maxCredits, review: true, ...(r.target && r.target !== text && { context: text }) });
      return;
    case 'company':
      yield* strategy(text, { owner: opts.owner, maxCredits: opts.maxCredits, review: true });
      return;
    case 'description':
      yield* strategy(text, { owner: opts.owner, maxCredits: opts.maxCredits, description: true, review: true });
      return;
    case 'followup':
      yield* runFollowUp(text, brief!, r.need ?? 'brief', r.idea, { goal: opts.goal, llm: opts.followupLLM, web: opts.web, maxCredits: opts.maxCredits, owner: opts.owner });
      return;
  }
}
