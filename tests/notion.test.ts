import { beforeAll, expect, test } from 'vitest';
import { openTokens, sealTokens, titleOf } from '../lib/notion';

beforeAll(() => { process.env.AUTH_SECRET = 'x'.repeat(32); });

test('token cookie round-trips and rejects tampering', () => {
  const sealed = sealTokens({ access: 'ntn_a', refresh: 'r', workspace: 'Acme' });
  expect(openTokens(sealed)).toEqual({ access: 'ntn_a', refresh: 'r', workspace: 'Acme' });
  const raw = Buffer.from(sealed, 'base64url'); raw[raw.length - 1] ^= 1;
  expect(openTokens(raw.toString('base64url'))).toBeNull();
  expect(openTokens('junk')).toBeNull();
  expect(openTokens(undefined)).toBeNull();
});

test('title comes from the first heading, else the fallback', () => {
  expect(titleOf('intro\n## **Acme** brief\n# Later', 'x')).toBe('Acme brief');
  expect(titleOf('no heading', 'Linear')).toBe('Linear');
  expect(titleOf('', '')).toBe('Report');
});
