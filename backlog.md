# Backlog

Working list for the hackathon submission (due Sunday 2026-12-13, 10 AM PKT). Top item is next.

## Next: deploy to Vercel so real users can test it

### Steps

- [ ] Create the Vercel project from GitHub (`Ameer-Hamza289/olostep-agent-kit`, branch `main`). Hamza signs in to Vercel and grants access to the private repo.
- [ ] Set production env vars in Vercel (never in the repo, never pasted in chat):
  - `OLOSTEP_API_KEY`, `GROQ_API_KEY`, `LLM_PROVIDER=groq`
  - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `AUTH_SECRET` (a new one for production, 32+ chars)
  - `MONGODB_URI` (Atlas, required in production: limits, chats and checkpoints must be shared across serverless instances)
  - `ADMIN_EMAIL`, `ADMIN_PASSWORD` (a strong password, not the local one)
  - Abuse limits and caps (see below)
  - Leave out the placeholder `ANTHROPIC_API_KEY`.
- [ ] Google OAuth: add `https://<vercel-domain>/api/auth/callback` to the OAuth client's Authorized redirect URIs in Google Cloud Console (Hamza). The app builds the redirect URI from the request origin, so no `NEXTAUTH_URL` is needed. If the consent screen is in "Testing" mode, only listed test users can sign in: publish it or add the testers.
- [ ] MongoDB Atlas: Network Access must allow Vercel. Vercel functions have no fixed IPs on Hobby/Pro, so add `0.0.0.0/0` and rely on a strong DB user password.
- [ ] Deploy, then smoke-test the live URL: landing page, Google sign-in, one cheap run, a 409 on a second parallel run, admin sign-in at `/admin`.

### Function timeouts

- Streaming routes already set `maxDuration = 300` (strategy, research, compare, agent; outreach 120).
- Vercel Hobby caps functions at **300 s** (default and maximum); Pro allows up to 800 s. ([Hobby plan](https://vercel.com/docs/plans/hobby), [limits](https://vercel.com/docs/functions/limits))
- Strategy runs take 2 to 8 minutes, so on Hobby a long run is cut off at 5 minutes. Options: keep Hobby and lower the work per run (`STRATEGY_COMPETITORS=2`, `STRATEGY_PLANS=2`) so runs finish under 300 s, or move to Pro and raise `maxDuration` to 800. Stage checkpoints (ADR 0011) let a cut-off run resume.
- `LIMIT_LOCK_SECONDS` should stay a bit over `maxDuration` (360 for 300).

### Credit caps for public testing (about 4,000 Olostep credits left)

Recommended production values (ADR 0015, `lib/limits.ts`):

| Variable | Value | Why |
|---|---|---|
| `LIMIT_USER_DAILY_CREDITS` | 300 | About 2 strategy runs per tester per day |
| `LIMIT_GLOBAL_DAILY_CREDITS` | 1200 | Caps all testers together; keeps ~1,500+ credits for the demo video and rehearsal |
| `STRATEGY_MAX_CREDITS` | 200 | One run can't use a tester's whole day |
| `LIMIT_REQUESTS_PER_MINUTE` | 4 | Enough for normal use |
| `LIMIT_MIN_CREDITS_TO_START` | 40 | Default |
| `LIMIT_LOCK_SECONDS` | 360 | Default, over the 300 s timeout |

The global cap resets at midnight UTC (5 AM PKT), so before the deadline it can be spent at most twice.

### Open question

- [ ] Sign-in: keep it open to any Google account, or allowlist the testers with `AUTH_ALLOWED_EMAILS`? (Hamza to decide.)

### Known gaps on Vercel

- Time machine prediction ledger writes to `.data/predictions` on disk. Vercel's filesystem is read-only, so the ledger silently isn't saved (the write is already wrapped in a catch). Move it to MongoDB later.
- In-memory caches (Olostep responses) are per instance and reset on cold starts.

## Later

- Merge latest work, make the repo public before submission.
- Record the demo video.
- Remaining architecture checklist items from `docs/PLAN.md` §10: multi-tenant, p95 measurement, 100x traffic plan, versioned deploy, production monitoring.
- Move the prediction ledger to MongoDB.
