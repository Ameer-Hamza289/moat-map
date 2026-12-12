import { beforeAll, expect, test, vi } from 'vitest';
import { decodeSession, encodeSession, isAllowed, safeNext } from '../lib/auth';

beforeAll(() => { process.env.AUTH_SECRET = 'x'.repeat(32); });

test('session round-trips and rejects tampering and expiry', () => {
  const token = encodeSession({ email: 'a@b.com' });
  expect(decodeSession(token)?.email).toBe('a@b.com');

  const [body, sig] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ email: 'evil@b.com', exp: 9e9 })).toString('base64url');
  expect(decodeSession(`${forged}.${sig}`)).toBeNull();
  expect(decodeSession(`${body}.bad`)).toBeNull();
  expect(decodeSession(undefined)).toBeNull();

  vi.useFakeTimers();
  vi.setSystemTime(Date.now() + 8 * 24 * 3600 * 1000);
  expect(decodeSession(token)).toBeNull();
  vi.useRealTimers();
});

test('safeNext keeps redirects on this site', () => {
  expect(safeNext('/analyze?mode=one')).toBe('/analyze?mode=one');
  expect(safeNext('//evil.com')).toBe('/analyze');
  expect(safeNext('/\\evil.com')).toBe('/analyze');
  expect(safeNext('https://evil.com')).toBe('/analyze');
  expect(safeNext(null)).toBe('/analyze');
});

test('allowlist', () => {
  delete process.env.AUTH_ALLOWED_EMAILS;
  expect(isAllowed('anyone@x.com')).toBe(true);
  process.env.AUTH_ALLOWED_EMAILS = 'Me@X.com, you@y.com';
  expect(isAllowed('me@x.com')).toBe(true);
  expect(isAllowed('other@x.com')).toBe(false);
});
