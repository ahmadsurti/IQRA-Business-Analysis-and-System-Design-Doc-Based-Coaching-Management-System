import { randomBytes } from 'node:crypto';

const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz'; // Crockford base32, lower-case

/** 26-char id: 10 chars of millisecond timestamp (sortable) + 16 random chars. */
export function newId(now: number = Date.now()): string {
  let time = '';
  let n = now;
  for (let i = 0; i < 10; i++) {
    time = ALPHABET[n % 32] + time;
    n = Math.floor(n / 32);
  }
  const rnd = randomBytes(16);
  let tail = '';
  for (const b of rnd) tail += ALPHABET[b & 31];
  return time + tail;
}
