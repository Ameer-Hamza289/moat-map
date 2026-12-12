// Password hashing for email/password accounts (admin seed + future login).
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const KEYLEN = 64;

/** Store as `scrypt$<salt>$<hash>` (both base64url). */
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('base64url');
  const hash = scryptSync(password, salt, KEYLEN).toString('base64url');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [algo, salt, hash] = stored.split('$');
  if (algo !== 'scrypt' || !salt || !hash) return false;
  const a = Buffer.from(hash);
  const b = Buffer.from(scryptSync(password, salt, KEYLEN).toString('base64url'));
  return a.length === b.length && timingSafeEqual(a, b);
}
