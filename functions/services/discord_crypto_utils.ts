/**
 * Discord HTTP Interactions Cryptography, Permission & Validation Utilities
 *
 * - Zero external npm dependencies (no discord.js, no tweetnacl).
 * - Uses native Web Crypto API `Ed25519` supported in both Cloudflare Workers and Node 24+.
 * - Enforces 300-second anti-replay timestamp window and strict fail-closed validation.
 */

export type DiscordBotLocale = 'vi' | 'en' | 'zh' | 'th' | 'lo' | 'ru';

export const DISCORD_TIMESTAMP_MAX_SKEW_SECONDS = 300;
export const DISCORD_PERMISSION_ADMINISTRATOR = 0x8n;
export const DISCORD_PERMISSION_MANAGE_GUILD = 0x20n;

const HEX_64_RE = /^[0-9a-fA-F]{64}$/;
const HEX_128_RE = /^[0-9a-fA-F]{128}$/;
const SNOWFLAKE_RE = /^\d{17,22}$/;
const DISCORD_WEBHOOK_URL_RE =
  /^https:\/\/(?:(?:canary|ptb)\.)?discord\.com\/api\/webhooks\/\d{17,22}\/[A-Za-z0-9_-]{30,128}$/;

export function isValidDiscordPublicKeyHex(value: unknown): boolean {
  return typeof value === 'string' && HEX_64_RE.test(value.trim());
}

export function isValidDiscordSignatureHex(value: unknown): boolean {
  return typeof value === 'string' && HEX_128_RE.test(value.trim());
}

export function isValidDiscordSnowflake(value: unknown): boolean {
  return typeof value === 'string' && SNOWFLAKE_RE.test(value.trim());
}

export function isValidDiscordWebhookUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 260) return false;
  return DISCORD_WEBHOOK_URL_RE.test(trimmed);
}

export function hexToUint8Array(hex: string): Uint8Array<ArrayBuffer> | null {
  const clean = String(hex || '').trim();
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) return null;
  const out = new Uint8Array(new ArrayBuffer(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function isFreshDiscordTimestamp(
  timestampHeader: string,
  nowMs = Date.now(),
  maxSkewSeconds = DISCORD_TIMESTAMP_MAX_SKEW_SECONDS
): boolean {
  const trimmed = String(timestampHeader || '').trim();
  if (!/^\d{9,13}$/.test(trimmed)) return false;
  const tsSec = Number(trimmed);
  if (!Number.isFinite(tsSec)) return false;
  const nowSec = Math.floor(nowMs / 1000);
  return Math.abs(nowSec - tsSec) <= maxSkewSeconds;
}

/**
 * Verifies a Discord Interactions Ed25519 signature over `${timestamp}${rawBody}`
 * using native Web Crypto API (`Ed25519`), with strict timestamp anti-replay window.
 * Fail-closed: returns `false` on any malformed key, signature, timestamp, or crypto error.
 */
export async function verifyDiscordEd25519Signature(params: {
  publicKeyHex: string;
  signatureHex: string;
  timestamp: string;
  rawBody: string;
  nowMs?: number;
  maxSkewSeconds?: number;
}): Promise<{ ok: boolean; reason?: string }> {
  const { publicKeyHex, signatureHex, timestamp, rawBody, nowMs = Date.now(), maxSkewSeconds } = params;
  if (!isValidDiscordPublicKeyHex(publicKeyHex)) {
    return { ok: false, reason: 'INVALID_PUBLIC_KEY' };
  }
  if (!isValidDiscordSignatureHex(signatureHex)) {
    return { ok: false, reason: 'INVALID_SIGNATURE_FORMAT' };
  }
  if (!isFreshDiscordTimestamp(timestamp, nowMs, maxSkewSeconds)) {
    return { ok: false, reason: 'STALE_OR_INVALID_TIMESTAMP' };
  }

  const pubBytes = hexToUint8Array(publicKeyHex);
  const sigBytes = hexToUint8Array(signatureHex);
  if (!pubBytes || pubBytes.length !== 32 || !sigBytes || sigBytes.length !== 64) {
    return { ok: false, reason: 'INVALID_KEY_OR_SIG_LENGTH' };
  }

  try {
    const key = await crypto.subtle.importKey('raw', pubBytes, { name: 'Ed25519' }, false, ['verify']);
    const messageBytes = new TextEncoder().encode(`${timestamp.trim()}${rawBody}`);
    const valid = await crypto.subtle.verify('Ed25519', key, sigBytes, messageBytes);
    return valid ? { ok: true } : { ok: false, reason: 'SIGNATURE_MISMATCH' };
  } catch {
    return { ok: false, reason: 'CRYPTO_VERIFY_ERROR' };
  }
}

/**
 * Checks whether a Discord guild member's permission bitfield includes
 * ADMINISTRATOR (0x8) or MANAGE_GUILD (0x20).
 */
export function hasDiscordGuildAdminPermission(permissionsRaw: unknown): boolean {
  const str = String(permissionsRaw ?? '').trim();
  if (!/^\d{1,30}$/.test(str)) return false;
  try {
    const bits = BigInt(str);
    return (bits & (DISCORD_PERMISSION_ADMINISTRATOR | DISCORD_PERMISSION_MANAGE_GUILD)) !== 0n;
  } catch {
    return false;
  }
}

/**
 * Normalizes Discord's `interaction.locale` (e.g. `en-US`, `zh-CN`, `vi`, `th`, `ru`)
 * to one of Universal Mall's 6 locales, falling back cleanly to the shop's `default_lang`
 * (fully preserving Lao `'lo'` when configured on the shop).
 */
export function resolveDiscordLocale(
  discordLocale?: string | null,
  fallbackShopLang?: string | null
): DiscordBotLocale {
  const normalizeFallback = (): DiscordBotLocale => {
    const f = String(fallbackShopLang || 'vi').trim().toLowerCase();
    if (f === 'vi' || f === 'en' || f === 'zh' || f === 'th' || f === 'lo' || f === 'ru') return f;
    return 'vi';
  };
  const raw = String(discordLocale || '').trim().toLowerCase();
  if (!raw) return normalizeFallback();
  if (raw === 'vi' || raw.startsWith('vi-')) return 'vi';
  if (raw === 'en' || raw.startsWith('en-')) return 'en';
  if (raw === 'zh' || raw.startsWith('zh-')) return 'zh';
  if (raw === 'th' || raw.startsWith('th-')) return 'th';
  if (raw === 'lo' || raw.startsWith('lo-')) return 'lo';
  if (raw === 'ru' || raw.startsWith('ru-')) return 'ru';
  return normalizeFallback();
}

export function sanitizeDiscordText(input: unknown, maxLen = 200): string {
  return String(input ?? '')
    .replace(/@(everyone|here)/gi, '@\u200b$1')
    .replace(/<@&?\d+>/g, '[mention]')
    .replace(/\r\n?/g, '\n')
    .trim()
    .slice(0, maxLen);
}

export function maskDiscordToken(raw: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  if (clean.length <= 12) return `${clean.slice(0, 4)}••••`;
  return `${clean.slice(0, 8)}••••••••${clean.slice(-4)}`;
}

export function maskDiscordWebhookUrl(raw: string): string {
  const clean = String(raw || '').trim();
  const match = clean.match(/^(https:\/\/(?:(?:canary|ptb)\.)?discord\.com\/api\/webhooks\/\d{17,22}\/)([A-Za-z0-9_-]+)$/);
  if (!match) return '';
  const tok = match[2];
  return `${match[1]}${tok.slice(0, 6)}••••${tok.slice(-4)}`;
}
