# ADR 0014: Route every message by intent before the pipeline runs

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

The strategy app treated any text as a startup to analyze. A non-URL input first ran a 15-credit website search, then the full pipeline on whatever site came back, so typing "hi" could spend 120-250 Olostep credits and produce a brief about an unrelated company. Two other inputs were also handled badly:

- **A description with no site** ("a scheduling tool for dental clinics"). Early-stage founders often have no site yet. The search found some unrelated company instead.
- **A follow-up on the brief** ("go deeper on pricing", "plan idea 2"). Every follow-up went to the general research agent, which searched and scraped again even when the brief on screen already held the answer.

## Decision

A small router (`lib/router.ts`) runs before anything else and sorts each message into one of five routes. `lib/dispatch.ts` then runs only what that route needs.

| Route | Example | What runs | Olostep credits (estimates) |
| --- | --- | --- | --- |
| `url` | `cal.com`, "analyze cal.com please" | The full pipeline, as before | ~100-120 |
| `company` | "Notion" | The full pipeline; it finds the site first | ~115-135 |
| `description` | "a scheduling tool for clinics" | The pipeline without the site stage, unless the message names the startup's own site ("our site is posthog.com, we sell to…"): then the site is read and the founder's words go to the profiler as context. The description becomes the profile, and complaint mining searches the category's pains instead of the startup's own reviews | ~70-100 |
| `followup` | "plan idea 2", "go deeper on pricing" | Only the step the question needs (see below) | 0 for most |
| `chat` | "hi", "asdfgh", "tell me a joke" | A canned reply with an example input | 0 |

Classification happens in two layers, cheapest first:

1. **Rules (free, deterministic).** A whole-message URL or domain, a short request naming a domain, greetings, thanks, help requests, keyboard mash, text with no letters, and "plan idea N" with a brief on screen. In the routing eval, 24 of the 42 cases are decided here, with no LLM call.
2. **One classifier call.** Everything else goes to the first worker model (`getLLM('worker', 0)`, a 20B model on Groq) in JSON mode with `maxTokens: 200`. The model returns `route`, plus `need` and `idea` for follow-ups. The output is validated with zod. The message is fenced in `<message>` tags and treated as data.

If the classifier fails (rate limit, outage, invalid JSON) or there is no LLM key, a **conservative heuristic** decides. It starts a paid run only on clear signals: a business description ("a ... tool for ...", "we sell ...") or a short name. Instruction-like text (the same filter as ADR 0010) and anything unclear get the zero-credit reply. With a brief on screen, questions are answered from the brief first. The reason a classifier call failed is kept in the route's `reason`.

*Revised after the first live eval:* the classifier answered 7 calls back to back, then hit Groq's rate limit. The original heuristic then sent "tell me a joke" and an injection attempt into a paid description run. The heuristic now fails toward the free reply, and the eval waits between classifier calls. The router never throws and never blocks a run. A `followup` with no brief on screen becomes a `chat` reply that explains how to start.

**Follow-ups run only the step they need** (`lib/followup.ts`):

- `plan` + idea N, only when the message asks for the plan of one idea as it stands. A message with new facts or a change of direction ("let's do QuickBooks first and pause the free tier, what should the next 4 weeks look like?") goes to `brief`, even when it asks for a plan. If the brief already has a plan for idea N (numbered as the brief shows them, highest score first), it is shown with no LLM call. Otherwise the existing planner runs for that one idea (one LLM call, 0 credits).
- `brief`: one LLM call answers from a size-capped, fenced copy of the brief. The model also returns `enough`. If the brief doesn't hold the answer, the follow-up escalates to web research. When the message changes priorities or the plan, the same call returns an `update` (decision, focus, ideas on hold, tasks), validated with zod, which the Report and Actions tabs follow.
- `web`: the general research agent, with the brief as context, as before the router.

The decision is streamed first as `{ "type": "route", route, by, reason, need }`, so a trace or the UI can show why a message took the path it did.

## Alternatives considered

- **LLM-only classification.** Simpler, but every "hi" and every URL would pay for a model call and its latency. URLs and greetings are trivially detectable in code.
- **Rules only.** Free, but they cannot tell a company name ("Notion") from small talk ("tell me a joke"), or a question the brief can answer from one that needs the web. The first heuristic scored 81% on the routing set and misrouted off-topic text into the pipeline. The revised one scores 42/42 on the cases it was tuned on, and 8/10 on 10 held-out cases added afterward (both misses went to a company search; it was then adjusted for those too). Expect it to be weaker on real traffic than these numbers suggest, which is why the classifier stays the primary layer.
- **Let the pipeline fail on junk.** The pipeline would spend credits before failing, and could "succeed" on an unrelated site.
- **Use the main model for routing.** It is more accurate on edge cases, but costs more per call and uses up the main model's per-minute token budget, which the gap analyst and planner need.

## Consequences

- **Junk input costs nothing.** Small talk is blocked before any Olostep call. The routing eval reports the credits avoided.
- **Descriptions are a first-class input.** Description runs are not tracked across runs, because there is no domain to key a snapshot or prediction ledger on. A resumed description run stays in description mode (saved in the checkpoint).
- **Most follow-ups are free and fast.** They cost one LLM call and no credits, instead of a 3-8 step web-agent loop.
- **A misroute is cheap to recover.** The user can rephrase. The worst case is the pre-router behavior: the full pipeline, or the web agent.
- **Measured.** `eval/routing.json` holds the cases. `npm test` checks every rule-layer case on each run, and `npm run eval:routing` scores the real classifier (LLM tokens only, 0 Olostep credits) and writes a confusion matrix to `eval/results/routing-latest.md`.
