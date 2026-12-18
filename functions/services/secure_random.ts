/**
 * functions/services/secure_random.ts
 *
 * Cryptographically secure drop-in replacements for `Math.random()` across all Edge
 * Functions and Workers (catalog item S1.4). `Math.random()` is a predictable PRNG and
 * must never generate order codes, dispute IDs, key row IDs, nonces, or salts.
 *
 * `secureRandomFloat()` keeps the exact `Math.random()` contract (uniform in `[0, 1)`
 * with 53 bits of precision) so existing ID formats such as
 * `secureRandomFloat().toString(36).substring(2, 7)` stay byte-for-byte compatible.
 */

const TWO_POW_26 = 67108864;
const TWO_POW_53 = 9007199254740992;
const BASE36_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/** Uniform float in [0, 1) backed by `crypto.getRandomValues` (53-bit precision). */
export function secureRandomFloat(): number {
  const words = new Uint32Array(2);
  crypto.getRandomValues(words);
  // 27 high bits + 26 low bits = 53 bits, identical construction to V8 / WHATWG reference.
  return ((words[0] >>> 5) * TWO_POW_26 + (words[1] >>> 6)) / TWO_POW_53;
}

/** Unbiased integer in [0, maxExclusive) using rejection sampling. */
export function secureRandomInt(maxExclusive: number): number {
  const max = Math.floor(Number(maxExclusive));
  if (!Number.isFinite(max) || max <= 0) return 0;
  if (max > 0xffffffff) return Math.floor(secureRandomFloat() * max);
  const limit = Math.floor(0x100000000 / max) * max;
  const word = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(word);
    if (word[0] < limit) return word[0] % max;
  }
}

/** Fixed-length lowercase base36 token (always exactly `length` characters). */
export function secureRandomBase36(length: number): string {
  const len = Math.max(0, Math.floor(Number(length) || 0));
  let out = '';
  for (let i = 0; i < len; i++) out += BASE36_ALPHABET[secureRandomInt(36)];
  return out;
}
