// Runs once when a Next.js server instance starts (also on each Vercel cold start).
// Logs which environment variables are missing or risky, by name only.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { reportEnv } = await import('./lib/env');
  reportEnv();
}
