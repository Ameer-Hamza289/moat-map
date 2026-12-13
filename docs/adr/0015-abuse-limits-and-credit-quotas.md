# ADR 0015: Abuse limits: body cap, rate limit, one run per user, daily credit quotas

- **Status:** Accepted (items 3 and 4 revised by [ADR 0016](0016-shared-run-queue-and-credit-reservation.md): strict one run per user with a heartbeat lock, a shared run queue, credits reserved up front)
- **Date:** 2026-12-12

## Context

Every research route spends real Olostep credits (a strategy run is ~100-250) and LLM tokens. The account has a fixed credit balance. Sign-in is required (`proxy.ts`), but any Google account can sign in unless `AUTH_ALLOWED_EMAILS` is set, and a signed-in user could:

- send requests in a loop, or open many tabs, each starting a full run;
- post a huge body (the strategy route now accepts a brief for follow-ups) to exhaust server memory;
- close the tab mid-run while the server kept spending credits for nobody;
- route around the input router (ADR 0014) by calling the API directly.

Per-run caps (ADR 0007) bound one run, but nothing bounded runs per user or per day.

## Decision

`lib/limits.ts` exposes `admit(req, user, { spends })`. Every API route that can spend credits or tokens calls it before doing any work:

1. **Body cap.** The body is read as a stream and refused with 413 past the limit (64 KB by default, 256 KB for the strategy route since a follow-up carries the brief, 200 KB for outreach). A declared `Content-Length` over the limit is refused before reading.
2. **Rate limit.** At most `LIMIT_REQUESTS_PER_MINUTE` requests (default 8) per user per minute. Past that the route returns 429 with `Retry-After`.
3. **One run at a time per user.** A lock with a timeout, so a crashed server can't hold it forever. It is released when the stream ends, the client goes away, or the route rejects the body. *Revised:* a new run takes the lock over and the old run stops at its next event, because a run cut off on the client (closed tab, phone asleep) used to block the next one with a 409.
4. **Daily credit quotas.** A per-user quota (`LIMIT_USER_DAILY_CREDITS`, default 600) and a global cap across all users (`LIMIT_GLOBAL_DAILY_CREDITS`, default 3000). Both are counted from the run's own events and reset at midnight UTC. A strategy or web-research run gets its cap lowered to what is left today. Routes with a fixed cap (company research, compare) need that full cap left to start.
   *Added 13 Dec:* a per-user daily LLM token quota (`LIMIT_USER_DAILY_TOKENS`, default 400k) on every route that calls a model, outreach included, counted from the LLM spans through an `AsyncLocalStorage` meter so no call site has to report. A user's first `LIMIT_FREE_FAILED_RUNS` (2) failed runs a day are free and later ones are charged, so one user's failing inputs can't drain the global cap. Web research and compare also lower their cap to what is left today.
5. **Stop spending when the client leaves.** `ndjson()` closes the generator when the response stream is cancelled, so no new Olostep or LLM calls start, `finally` blocks run (trace saved as `aborted`, lock released), and the credits already spent are still counted.

Counters live in MongoDB when `MONGODB_URI` is set, in a `limits` collection with a TTL index, so they are shared by every server instance. Otherwise they are kept in memory. If the counter store is down, spending routes **fail closed** (503). An outage must not turn into unlimited spending. Routes that don't spend credits stay open.

A related fix: a checkpoint can now only be resumed by its owner. Previously an ownerless checkpoint (from the CLI or the eval) could be resumed by any signed-in user who knew its run id.

## Alternatives considered

- **An edge or CDN rate limiter** (Vercel WAF, Upstash). It is good at per-IP flood control, but it doesn't know about credits or users, and adds a vendor. It can sit in front later.
- **Per-IP limits.** Every request is already signed in, so the user is a better key. IPs are shared on mobile and campus networks.
- **Reserve the quota at the start.** Exact under concurrency, but a run's cost is only known at the end. One run per user plus a cap lowered to what is left gives the same bound for a single user.

## Consequences

- **A bounded worst case.** One user can spend at most their daily quota, plus a fixed-cap route's cap if it started near the limit. All users together are bounded by the global cap, plus the runs that are in flight at the moment it is reached.
- **Clear messages.** The UI shows the server's message for 429 and 503 (for example "resets at midnight UTC") instead of a generic error.
- **In-memory mode is per instance.** Set `MONGODB_URI` in production so limits hold across serverless instances.
- **For a public demo,** also set `AUTH_ALLOWED_EMAILS`, or lower the quotas.
- **Tested.** `tests/limits.test.ts` covers the body cap, the rate limit, the lock and its release paths, the per-user and global quotas, fail-closed, abandoned runs and stream cancellation.
