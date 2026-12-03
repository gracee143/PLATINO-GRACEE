import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

export const BCRYPT_ROUNDS = 10;

export const hashPassword = (pw) => bcrypt.hash(pw, BCRYPT_ROUNDS);
export const verifyPassword = (pw, hash) => bcrypt.compare(pw, hash);

/** Returns an error message, or null when the password meets the policy. */
export function passwordPolicyError(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Password must be at least 8 characters long.';
  if (pw.length > 128) return 'Password must be at most 128 characters long.';
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw) || !/\d/.test(pw)) {
    return 'Password must contain upper-case and lower-case letters and at least one number.';
  }
  return null;
}

/** Random temporary password that satisfies the policy, e.g. "Chmsu-7k2Qx9Lp". */
export function generateTempPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let s = '';
  const bytes = crypto.randomBytes(10);
  for (const b of bytes) s += alphabet[b % alphabet.length];
  return `Chmsu-${s.slice(0, 4)}${crypto.randomInt(2, 10)}${s.slice(4, 8)}`;
}
