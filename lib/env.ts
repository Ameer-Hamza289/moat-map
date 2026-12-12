// Startup check of environment variables. instrumentation.ts runs it once when the server starts,
// and `npm run env:check` runs it on demand (exit code 1 when a required variable is missing).
// It prints variable names only, never values.
import { providerName } from './llm';

export type EnvReport = { errors: string[]; warnings: string[] };
type Env = Record<string, string | undefined>;

const blank = (v?: string) => !v?.trim() || v.includes('...'); // unset, empty, or the .env.example placeholder

export function checkEnv(env: Env = process.env, production = env.NODE_ENV === 'production'): EnvReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const need = (name: string, why: string) => { if (blank(env[name])) errors.push(`${name} is not set: ${why}`); };

  need('OLOSTEP_API_KEY', 'every research run needs it.');
  need('GOOGLE_CLIENT_ID', 'Google sign-in will fail.');
  need('GOOGLE_CLIENT_SECRET', 'Google sign-in will fail.');
  if (blank(env.AUTH_SECRET)) errors.push('AUTH_SECRET is not set: sessions cannot be signed. Generate one with: openssl rand -base64 32');
  else if (env.AUTH_SECRET!.length < 32) errors.push('AUTH_SECRET is shorter than 32 characters.');

  if (blank(env.MONGODB_URI)) {
    (production ? errors : warnings).push(
      production
        ? 'MONGODB_URI is not set: in production, abuse limits, chats and checkpoints need a shared database (serverless instances do not share memory or disk).'
        : 'MONGODB_URI is not set: data goes to files under .data/ and limits are kept in memory.',
    );
  } else if (production && /\/\/(localhost|127\.0\.0\.1)/.test(env.MONGODB_URI!)) {
    errors.push('MONGODB_URI points at localhost: a hosted server cannot reach it. Use your Atlas URL.');
  }

  try {
    if (!providerName(env) && !['none', 'olostep'].includes((env.LLM_PROVIDER ?? '').trim().toLowerCase()))
      warnings.push('No usable LLM key (GROQ_API_KEY, ANTHROPIC_API_KEY, OPENAI_API_KEY or OPENROUTER_API_KEY, matching LLM_PROVIDER if set): the app runs in Olostep-only mode.');
  } catch (e) {
    errors.push((e as Error).message);
  }

  if (blank(env.ADMIN_EMAIL) || blank(env.ADMIN_PASSWORD)) warnings.push('ADMIN_EMAIL or ADMIN_PASSWORD is not set: the /admin sign-in is off.');
  if (production && blank(env.AUTH_ALLOWED_EMAILS)) warnings.push('AUTH_ALLOWED_EMAILS is not set: any verified Google account can sign in and spend credits (bounded by the LIMIT_* quotas).');
  if (production && env.OLOSTEP_MOCK === '1') warnings.push('OLOSTEP_MOCK=1 in production: research returns fake data.');

  return { errors, warnings };
}

/** Log the report. Returns false when a required variable is missing. */
export function reportEnv(report: EnvReport = checkEnv(), log: Pick<Console, 'error' | 'warn' | 'info'> = console): boolean {
  for (const e of report.errors) log.error(`[env] missing: ${e}`);
  for (const w of report.warnings) log.warn(`[env] warning: ${w}`);
  if (!report.errors.length) log.info(`[env] ok${report.warnings.length ? ` (${report.warnings.length} warning${report.warnings.length > 1 ? 's' : ''})` : ''}`);
  return report.errors.length === 0;
}
