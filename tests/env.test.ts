import { describe, expect, it } from 'vitest';
import { checkEnv, reportEnv } from '@/lib/env';

const good = {
  OLOSTEP_API_KEY: 'olostep_' + 'x'.repeat(36),
  GROQ_API_KEY: 'gsk_' + 'x'.repeat(50),
  GOOGLE_CLIENT_ID: 'id.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'secret-value',
  AUTH_SECRET: 'a'.repeat(44),
  MONGODB_URI: 'mongodb+srv://u:p@cluster0.example.mongodb.net/olostep',
  ADMIN_EMAIL: 'admin@example.com',
  ADMIN_PASSWORD: 'long-password',
  AUTH_ALLOWED_EMAILS: 'a@example.com',
};

describe('checkEnv', () => {
  it('passes a complete production env', () => {
    expect(checkEnv(good, true)).toEqual({ errors: [], warnings: [] });
  });

  it('names each missing required variable', () => {
    const { errors } = checkEnv({}, false);
    const names = errors.map((e) => e.split(' ')[0]);
    expect(names).toEqual(['OLOSTEP_API_KEY', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'AUTH_SECRET']);
  });

  it('treats .env.example placeholders and short secrets as missing', () => {
    const { errors } = checkEnv({ ...good, OLOSTEP_API_KEY: 'olostep_...', AUTH_SECRET: 'short' }, true);
    expect(errors.join('\n')).toMatch(/OLOSTEP_API_KEY is not set/);
    expect(errors.join('\n')).toMatch(/AUTH_SECRET is shorter than 32/);
  });

  it('requires a hosted MongoDB in production only', () => {
    const { MONGODB_URI, ...noDb } = good;
    expect(checkEnv(noDb, true).errors.join()).toMatch(/MONGODB_URI is not set/);
    expect(checkEnv(noDb, false).errors).toEqual([]);
    expect(checkEnv(noDb, false).warnings.join()).toMatch(/MONGODB_URI/);
    expect(checkEnv({ ...good, MONGODB_URI: 'mongodb://127.0.0.1:27017/olostep' }, true).errors.join()).toMatch(/localhost/);
  });

  it('warns about open sign-in, no LLM key and mock mode in production', () => {
    const { AUTH_ALLOWED_EMAILS, GROQ_API_KEY, ...rest } = good;
    const { errors, warnings } = checkEnv({ ...rest, OLOSTEP_MOCK: '1' }, true);
    expect(errors).toEqual([]);
    expect(warnings.join('\n')).toMatch(/AUTH_ALLOWED_EMAILS/);
    expect(warnings.join('\n')).toMatch(/No usable LLM key/);
    expect(warnings.join('\n')).toMatch(/OLOSTEP_MOCK/);
  });

  it('does not warn about the LLM when LLM_PROVIDER=none', () => {
    const { GROQ_API_KEY, ...rest } = good;
    expect(checkEnv({ ...rest, LLM_PROVIDER: 'none' }, true).warnings).toEqual([]);
  });

  it('reports an unknown LLM_PROVIDER as an error', () => {
    expect(checkEnv({ ...good, LLM_PROVIDER: 'gemini' }, true).errors.join()).toMatch(/Unknown LLM_PROVIDER/);
  });
});

describe('reportEnv', () => {
  it('logs names, never values, and returns false on errors', () => {
    const lines: string[] = [];
    const log = { error: (s: string) => lines.push(s), warn: (s: string) => lines.push(s), info: (s: string) => lines.push(s) };
    expect(reportEnv(checkEnv({ ...good, OLOSTEP_API_KEY: '' }, true), log)).toBe(false);
    expect(lines.join('\n')).toMatch(/\[env\] missing: OLOSTEP_API_KEY/);
    expect(lines.join('\n')).not.toContain(good.GROQ_API_KEY);
    expect(lines.join('\n')).not.toContain(good.AUTH_SECRET);
  });
});
