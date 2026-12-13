# ADR 0016: Shared run queue on MongoDB (not BullMQ), strict one run per user, credits reserved up front

- **Status:** Accepted
- **Date:** 2026-12-13
- **Revises:** [ADR 0015](0015-abuse-limits-and-credit-quotas.md) items 3 and 4

## Context

We asked what happens when 100 people press Analyze at the same moment. Three answers came out of the code:

- **The LLM is the real ceiling.** On Groq's free tier each model allows about 8k tokens a minute and 200k a day. A strategy run uses about 25k, so the whole app can serve roughly one full run a minute. With 100 runs at once, every model returns 429, the failover runs out of models, and most runs fall back to the Olostep-only path. That path costs more credits, and slow runs hit the 5-minute function limit.
- **The credit caps could be overshot.** Quotas were checked before a run and charged after it. All 100 runs read "0 spent" and started, so the 3,000 global cap allowed roughly 12,000 credits of work.
- **One run per user leaked.** A new run took the lock over, and the old run only stopped at its next event, which could be a minute later. So eight quick requests from one user meant eight runs spending at once.

## Decision

1. **Strictly one run per user.** A second spending request while one is running gets **409** "You already have an analysis running. Wait for it to finish, or press Stop on it." The lock is kept alive by a **heartbeat** every `LIMIT_LOCK_SECONDS / 3`, and expires `LIMIT_LOCK_SECONDS` (45 s) after the last one. A function the platform killed frees the user within about 45 s instead of 6 minutes. Stop, closing the tab or a reload cancels the stream, which releases the lock at once. That was the reason ADR 0015 switched to takeover, and the short heartbeat lock covers it without letting runs pile up.
2. **A shared queue with `LIMIT_MAX_RUNNING` slots (default 3).** The slots, the queue tickets and the locks live in the MongoDB `limits` collection, so every serverless instance sees the same line. A run waits for a slot inside its NDJSON stream. It streams `{ type: "queued", position, etaSec }` when its place changes, and every 10 s as a keep-alive. First come, first served: only the people at the front of the line try for a free slot. Taking a slot is atomic: an upsert whose filter only matches a free or expired slot collides on `_id` when someone holds it.
3. **The line has a maximum** (`LIMIT_QUEUE_MAX`, 20). A new arrival past that gets **503** "MoatMap is at capacity right now" with `Retry-After`.
4. **Waiting can't eat a run's 5 minutes.** One request waits at most `LIMIT_QUEUE_WAIT_SECONDS` (40 s). Then the stream ends with `{ type: "queued", reconnect: true, ticket }`, and the client POSTs again at once with `{ ticket }`. The ticket keeps its place in line and its user lock, and both expire if the client doesn't come back.
5. **Credits are reserved when a run gets its slot, then settled.** It reserves `min(route cap, user quota left, global cap left)` on both counters with a conditional increment, an upsert filtered on `v <= max - amount`, so two runs can't both take the last credits. The run's budget is the reservation. When it ends, the counters are corrected to the **actual** spend from the run's own events, as before, including the free-failed-run rule. A run killed before it can settle stays charged its full reservation, which keeps the count on the safe side.
6. **Small talk skips the line.** `dispatch()` calls `waitTurn` only after the router has decided the message is a real run or a follow-up, so "hi" is answered at once for 0 credits.

## Alternatives considered

- **BullMQ on Redis** (for example Upstash) with a separate worker. This is the standard Node job queue, and it is the upgrade path at real scale: retries, priorities and a dashboard come built in, and runs aren't bound by a request's 5-minute limit. We didn't choose it for now because:
  - it needs a worker process that is always running, which Vercel functions can't host, so it would need another server or a cron worker;
  - it adds Redis as a second datastore;
  - the UI would change from a live stream to "submit a job, then poll for the result".
  For 3 runs at a time and a line of 20, a few MongoDB documents do the same job with nothing new to run. **Switch when** `LIMIT_MAX_RUNNING` needs to grow well past a handful (a paid LLM tier), runs need to outlive the 5-minute limit, or the queue needs retries and priorities.
- **Other hosted queues** (Vercel Queues, QStash). They have the same push-to-a-worker shape and the same UI change as BullMQ.
- **Waiting the whole time inside one request.** This is simpler, but the wait eats the run's 5-minute budget.
- **Reserve when the run is admitted, not when it gets a slot.** Twenty people waiting would hold 20 × 250 credits and starve the global cap, so the reservation happens when the run really starts.

## Consequences

- **The worst case is bounded and visible.** At most 3 runs spend at once. Neither the per-user nor the global cap can be overshot by a burst. Past 3 runs, people see their place in line and an ETA (`ceil(position / slots) × LIMIT_RUN_SECONDS_ESTIMATE`), and past 20 waiting they get a clear "at capacity" message.
- **Load on MongoDB.** Each waiting run polls two `countDocuments` about every 3 s, and each live run sends three small updates every 15 s. With 20 waiting that's about 15 operations a second, under the Atlas free tier's limit.
- **Tune for the provider.** With a paid LLM tier, raise `LIMIT_MAX_RUNNING`.
- **Tested.** `tests/limits.test.ts` covers the strict lock and its expiry, reservations under a burst, settling, a killed run keeping its reservation, first-come-first-served order with positions, the full line, and reconnecting with a ticket. `tests/followup.test.ts` checks that small talk skips the line.
