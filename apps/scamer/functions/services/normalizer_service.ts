/**
 * Scamer Identifier Normalizer, Multi-Format Parser, VietQR TLV Parser & PII Masking Engine
 * - Supports 10 identifier types: BANK_ACCOUNT, PHONE, WEBSITE, FACEBOOK, ZALO, TELEGRAM, TIKTOK, CRYPTO, EMAIL, NAME_ALIAS
 * - Resolves 76 official NAPAS/VietQR banks (329 aliases)
 * - Fail-closed SHA-256(type:normalized|PEPPER_SALT) hashing (Rule 10)
 * - Generates both bank-specific id_hash and bank-agnostic account_number_hash for BANK_ACCOUNT lookups
 */

import {
  buildOfficialBankAliasRows,
  normalizeBankAliasKey,
  OFFICIAL_VIETQR_BANKS,
  type BankAliasSeedRow,
} from '../data/vietqr_banks_official';
import type { ScamerEnv } from '../env';

export type ScamerIdType =
  | 'BANK_ACCOUNT'
  | 'PHONE'
  | 'WEBSITE'
  | 'FACEBOOK'
  | 'ZALO'
  | 'TELEGRAM'
  | 'TIKTOK'
  | 'CRYPTO'
  | 'EMAIL'
  | 'NAME_ALIAS';

export const ALLOWED_SCAMER_ID_TYPES: readonly ScamerIdType[] = [
  'BANK_ACCOUNT',
  'PHONE',
  'WEBSITE',
  'FACEBOOK',
  'ZALO',
  'TELEGRAM',
  'TIKTOK',
  'CRYPTO',
  'EMAIL',
  'NAME_ALIAS',
] as const;

export type PiiDisplayMode = 'MASKED_LIST_EXACT_MATCH' | 'FULL_PUBLIC';

export class ScamerConfigError extends Error {
  httpStatus: number;
  code: string;
  constructor(message: string, httpStatus = 503, code = 'SERVER_MISCONFIGURED') {
    super(message);
    this.httpStatus = httpStatus;
    this.code = code;
  }
}

export interface NormalizedIdentifier {
  idType: ScamerIdType;
  normalizedValue: string;
  displayValue: string;
  maskedValue: string;
  bankBin: string | null;
  bankShortName: string | null;
  rawAccountNumber: string | null;
}

export interface HashedNormalizedIdentifier extends NormalizedIdentifier {
  idHash: string;
  accountNumberHash: string | null;
}

let cachedBankAliasMap: Map<string, BankAliasSeedRow> | null = null;
function getBankAliasMap(): Map<string, BankAliasSeedRow> {
  if (!cachedBankAliasMap) {
    cachedBankAliasMap = new Map();
    for (const row of buildOfficialBankAliasRows()) {
      cachedBankAliasMap.set(row.alias, row);
    }
  }
  return cachedBankAliasMap;
}

export function resolveBankInfo(bankInput?: string | null): BankAliasSeedRow | null {
  const raw = String(bankInput || '').trim();
  if (!raw) return null;
  const key = normalizeBankAliasKey(raw);
  if (!key) return null;
  const map = getBankAliasMap();
  const direct = map.get(key);
  if (direct) return direct;
  // Fallback: substring match on official shortName / code for long labels like "Ngan hang Vietcombank (VCB)"
  for (const b of OFFICIAL_VIETQR_BANKS) {
    const sn = normalizeBankAliasKey(b.shortName);
    const cd = normalizeBankAliasKey(b.code);
    if ((sn.length >= 3 && key.includes(sn)) || (cd.length >= 3 && key === cd)) {
      return {
        alias: key,
        bank_bin: b.bin,
        bank_code: b.code,
        short_name: b.shortName,
        official_name: b.name,
      };
    }
  }
  return null;
}

export function requirePepperSalt(env?: Partial<ScamerEnv> | null): string {
  const salt = String(env?.PEPPER_SALT || '').trim();
  if (salt.length < 16) {
    throw new ScamerConfigError(
      'PEPPER_SALT is missing or shorter than 16 characters in Cloudflare Secrets.',
      503,
      'SERVER_MISCONFIGURED'
    );
  }
  return salt;
}

export function isPepperSaltConfigured(env?: Partial<ScamerEnv> | null): boolean {
  return String(env?.PEPPER_SALT || '').trim().length >= 16;
}

export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function computePepperFingerprint(env?: Partial<ScamerEnv> | null): Promise<string | null> {
  const salt = String(env?.PEPPER_SALT || '').trim();
  if (salt.length < 16) return null;
  return (await sha256Hex(`scamer_fp_v1|${salt}`)).slice(0, 8);
}

export function randomHex(byteLen = 16): string {
  const arr = new Uint8Array(byteLen);
  crypto.getRandomValues(arr);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function randomCode(prefix: string, chars = 6): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = new Uint8Array(chars);
  crypto.getRandomValues(arr);
  let out = '';
  for (let i = 0; i < chars; i++) {
    out += alphabet[arr[i] % alphabet.length];
  }
  return `${prefix}-${out}`;
}

/**
 * Normalize Vietnamese phone number into canonical 0XXXXXXXXX (or digits for intl).
 */
export function normalizePhone(raw: string): string | null {
  const digits = String(raw || '').replace(/[^\d+]/g, '');
  if (!digits) return null;
  let cleaned = digits.replace(/^\+/, '');
  if (cleaned.startsWith('84') && cleaned.length >= 10 && cleaned.length <= 11) {
    cleaned = '0' + cleaned.slice(2);
  } else if (cleaned.length === 9 && /^[35789]/.test(cleaned)) {
    cleaned = '0' + cleaned;
  }
  if (!/^0[235789]\d{8,9}$/.test(cleaned) && !/^\d{9,15}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export function normalizeWebsite(raw: string): string | null {
  let s = String(raw || '').trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) {
    s = `https://${s}`;
  }
  try {
    const u = new URL(s);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (!host || !host.includes('.') || /\s/.test(host)) return null;
    // Keep path only for well-known shorteners or specific sub-apps
    const shorteners = new Set(['bit.ly', 'tinyurl.com', 't.ly', 'rb.gy', 's.id', 'shorten.asia']);
    if (shorteners.has(host) && u.pathname && u.pathname !== '/') {
      return `${host}${u.pathname.replace(/\/+$/, '')}`;
    }
    return host;
  } catch {
    return null;
  }
}

export function normalizeSocialHandle(
  type: 'FACEBOOK' | 'ZALO' | 'TELEGRAM' | 'TIKTOK',
  raw: string
): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;

  if (type === 'FACEBOOK') {
    if (/^\d{8,20}$/.test(s)) return `fb:${s}`;
    try {
      const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
      const host = u.hostname.toLowerCase().replace(/^(www|m|mbasic|web)\./, '');
      if (host === 'facebook.com' || host === 'fb.com' || host === 'fb.me') {
        const idParam = u.searchParams.get('id');
        if (idParam && /^\d+$/.test(idParam)) return `fb:${idParam}`;
        const seg = u.pathname.replace(/^\/+|\/+$/g, '').split('/')[0] || '';
        if (seg && seg.toLowerCase() !== 'profile.php') {
          return `fb:${seg.toLowerCase()}`;
        }
      }
    } catch {}
    const clean = s.replace(/^@/, '').replace(/^fb:/i, '').trim().toLowerCase();
    return clean.length >= 3 ? `fb:${clean}` : null;
  }

  if (type === 'TELEGRAM') {
    const m = s.match(/(?:https?:\/\/)?(?:t\.me|telegram\.me)\/([a-zA-Z0-9_]{3,64})/i);
    if (m) return `tg:@${m[1].toLowerCase()}`;
    const clean = s.replace(/^tg:/i, '').replace(/^@+/, '').trim().toLowerCase();
    if (/^[a-z0-9_]{3,64}$/.test(clean)) return `tg:@${clean}`;
    return null;
  }

  if (type === 'TIKTOK') {
    const m = s.match(/(?:https?:\/\/)?(?:www\.|m\.)?tiktok\.com\/@([a-zA-Z0-9._]{2,64})/i);
    if (m) return `tt:@${m[1].toLowerCase()}`;
    const clean = s.replace(/^tt:/i, '').replace(/^@+/, '').trim().toLowerCase();
    if (/^[a-z0-9._]{2,64}$/.test(clean)) return `tt:@${clean}`;
    return null;
  }

  // ZALO
  const zm = s.match(/(?:https?:\/\/)?zalo\.me\/([a-zA-Z0-9._-]{3,64})/i);
  if (zm) {
    const maybePhone = normalizePhone(zm[1]);
    return `zalo:${maybePhone || zm[1].toLowerCase()}`;
  }
  const phone = normalizePhone(s);
  if (phone) return `zalo:${phone}`;
  const clean = s.replace(/^zalo:/i, '').trim().toLowerCase();
  return clean.length >= 3 ? `zalo:${clean}` : null;
}

export function normalizeCryptoAddress(raw: string): string | null {
  const s = String(raw || '').trim();
  if (/^0x[a-fA-F0-9]{40}$/.test(s)) return s.toLowerCase(); // EVM
  if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(s)) return s; // TRON TRC20 (case-sensitive Base58)
  if (/^(1|3)[a-km-zA-HJ-NP-Z1-9]{25,34}$/.test(s)) return s; // BTC Base58
  if (/^bc1[a-z0-9]{25,62}$/i.test(s)) return s.toLowerCase(); // BTC Bech32
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s) && /[a-z]/.test(s) && /[A-Z]/.test(s)) return s; // SOL
  return null;
}

export function normalizeBankAccount(
  rawAccount: string,
  bankInput?: string | null
): {
  bankBin: string | null;
  bankShortName: string | null;
  accountNumber: string;
  normalizedValue: string;
  displayValue: string;
} | null {
  let acct = String(rawAccount || '').trim();
  let bank = resolveBankInfo(bankInput);

  // Handle combined string like "MB 190312345678" or "VCB: 0123456789" or "970422:12345678"
  const colonMatch = acct.match(/^([a-zA-Z0-9\s]{2,20})[:\-\s]+([a-zA-Z0-9]{5,24})$/);
  if (!bank && colonMatch) {
    const maybeBank = resolveBankInfo(colonMatch[1]);
    if (maybeBank) {
      bank = maybeBank;
      acct = colonMatch[2];
    }
  }

  const cleanedAcct = acct.replace(/[\s.\-_]/g, '').toUpperCase();
  if (!/^[A-Z0-9]{5,25}$/.test(cleanedAcct) || !/\d{5,}/.test(cleanedAcct)) {
    return null;
  }

  const bin = bank ? bank.bank_bin : null;
  const shortName = bank ? bank.short_name : null;
  const normalizedValue = bin ? `${bin}:${cleanedAcct}` : `ANY:${cleanedAcct}`;
  const displayValue = shortName ? `${shortName} ${cleanedAcct}` : cleanedAcct;
  return {
    bankBin: bin,
    bankShortName: shortName,
    accountNumber: cleanedAcct,
    normalizedValue,
    displayValue,
  };
}

/**
 * Mask sensitive identifier values for default public list display (MASKED_LIST_EXACT_MATCH).
 * Websites stay visible so users can recognize phishing/fake domains immediately.
 */
export function maskIdentifierValue(
  idType: ScamerIdType,
  displayValue: string,
  bankShortName?: string | null
): string {
  const raw = String(displayValue || '').trim();
  if (!raw) return '***';

  if (idType === 'WEBSITE') {
    return raw; // Keep phishing domains visible for community safety
  }

  if (idType === 'PHONE') {
    const d = raw.replace(/\D/g, '');
    if (d.length >= 8) return `${d.slice(0, 2)}${'*'.repeat(Math.max(4, d.length - 4))}${d.slice(-2)}`;
    return `${raw.slice(0, 2)}****`;
  }

  if (idType === 'BANK_ACCOUNT') {
    const parts = raw.split(/\s+/);
    const num = parts[parts.length - 1] || raw;
    const prefix = bankShortName || (parts.length > 1 ? parts.slice(0, -1).join(' ') : '');
    const maskedNum =
      num.length >= 6
        ? `${num.slice(0, 2)}${'*'.repeat(Math.max(4, num.length - 4))}${num.slice(-2)}`
        : `${num.slice(0, 2)}****`;
    return prefix ? `${prefix} ${maskedNum}` : maskedNum;
  }

  if (idType === 'EMAIL') {
    const [local, domain] = raw.split('@');
    if (!domain) return `${raw.slice(0, 2)}***`;
    const ml = local.length <= 2 ? `${local[0] || '*'}*` : `${local.slice(0, 2)}***${local.slice(-1)}`;
    return `${ml}@${domain}`;
  }

  if (idType === 'CRYPTO') {
    if (raw.length > 12) return `${raw.slice(0, 6)}••••••${raw.slice(-4)}`;
    return `${raw.slice(0, 3)}***${raw.slice(-2)}`;
  }

  if (idType === 'NAME_ALIAS') {
    return maskAccusedName(raw);
  }

  // FACEBOOK / ZALO / TELEGRAM / TIKTOK
  const clean = raw.replace(/^(fb|tg|tt|zalo):/i, '');
  const hasAt = clean.startsWith('@');
  const core = hasAt ? clean.slice(1) : clean;
  if (core.length <= 4) {
    return `${hasAt ? '@' : ''}${core.slice(0, 1)}***`;
  }
  const maskedCore = `${core.slice(0, 3)}***${core.slice(-2)}`;
  return `${hasAt ? '@' : ''}${maskedCore}`;
}

export function maskAccusedName(name?: string | null): string {
  const s = String(name || '').trim();
  if (!s) return '***';
  const words = s.split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    return words[0].length <= 2 ? `${words[0][0]}*` : `${words[0].slice(0, 2)}***`;
  }
  if (words.length === 2) {
    return `${words[0]} ***`;
  }
  return `${words[0]} ${words.slice(1, -1).map(() => '***').join(' ')} ${words[words.length - 1]}`;
}

/**
 * Auto-detect identifier type from raw user search input.
 */
export function detectIdentifierType(rawInput: string, bankHint?: string | null): ScamerIdType {
  const s = String(rawInput || '').trim();
  if (bankHint && resolveBankInfo(bankHint)) return 'BANK_ACCOUNT';

  // Combined bank + account pattern like "MB 1903..." or "VCB 01234567"
  const combined = s.match(/^([a-zA-Z0-9\s]{2,18})[:\-\s]+(\d{6,22})$/);
  if (combined && resolveBankInfo(combined[1])) return 'BANK_ACCOUNT';

  if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return 'EMAIL';
  if (/^(https?:\/\/)?(www\.|m\.|mbasic\.)?(facebook\.com|fb\.com|fb\.me)\//i.test(s) || /^fb:/i.test(s)) {
    return 'FACEBOOK';
  }
  if (/^(https?:\/\/)?(t\.me|telegram\.me)\//i.test(s) || /^tg:/i.test(s) || /^@[a-zA-Z0-9_]{3,64}$/.test(s)) {
    return 'TELEGRAM';
  }
  if (/^(https?:\/\/)?(www\.|m\.)?tiktok\.com\/@/i.test(s) || /^tt:/i.test(s)) {
    return 'TIKTOK';
  }
  if (/^(https?:\/\/)?zalo\.me\//i.test(s) || /^zalo:/i.test(s)) {
    return 'ZALO';
  }
  if (normalizeCryptoAddress(s)) return 'CRYPTO';
  if (/^(https?:\/\/)?([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}(\/.*)?$/.test(s) && !/^\d+$/.test(s)) {
    return 'WEBSITE';
  }

  const onlyDigits = s.replace(/[\s.\-+]/g, '');
  if (/^(0|84)?[35789]\d{8}$/.test(onlyDigits) && !bankHint) {
    return 'PHONE';
  }
  if (/^\d{6,22}$/.test(onlyDigits)) {
    return 'BANK_ACCOUNT';
  }

  return 'NAME_ALIAS';
}

export function normalizeIdentifier(
  rawInput: string,
  explicitType?: ScamerIdType | null,
  bankHint?: string | null
): NormalizedIdentifier | null {
  const raw = String(rawInput || '').trim();
  if (!raw || raw.length < 2) return null;

  const idType =
    explicitType && ALLOWED_SCAMER_ID_TYPES.includes(explicitType)
      ? explicitType
      : detectIdentifierType(raw, bankHint);

  if (idType === 'BANK_ACCOUNT') {
    const b = normalizeBankAccount(raw, bankHint);
    if (!b) return null;
    return {
      idType: 'BANK_ACCOUNT',
      normalizedValue: b.normalizedValue,
      displayValue: b.displayValue,
      maskedValue: maskIdentifierValue('BANK_ACCOUNT', b.displayValue, b.bankShortName),
      bankBin: b.bankBin,
      bankShortName: b.bankShortName,
      rawAccountNumber: b.accountNumber,
    };
  }

  if (idType === 'PHONE') {
    const p = normalizePhone(raw);
    if (!p) return null;
    return {
      idType: 'PHONE',
      normalizedValue: p,
      displayValue: p,
      maskedValue: maskIdentifierValue('PHONE', p),
      bankBin: null,
      bankShortName: null,
      rawAccountNumber: null,
    };
  }

  if (idType === 'WEBSITE') {
    const w = normalizeWebsite(raw);
    if (!w) return null;
    return {
      idType: 'WEBSITE',
      normalizedValue: w,
      displayValue: w,
      maskedValue: w,
      bankBin: null,
      bankShortName: null,
      rawAccountNumber: null,
    };
  }

  if (idType === 'FACEBOOK' || idType === 'ZALO' || idType === 'TELEGRAM' || idType === 'TIKTOK') {
    const handle = normalizeSocialHandle(idType, raw);
    if (!handle) return null;
    const display = handle.replace(/^(fb|tg|tt|zalo):/, '');
    return {
      idType,
      normalizedValue: handle,
      displayValue: display,
      maskedValue: maskIdentifierValue(idType, display),
      bankBin: null,
      bankShortName: null,
      rawAccountNumber: null,
    };
  }

  if (idType === 'CRYPTO') {
    const addr = normalizeCryptoAddress(raw);
    if (!addr) return null;
    return {
      idType: 'CRYPTO',
      normalizedValue: addr,
      displayValue: addr,
      maskedValue: maskIdentifierValue('CRYPTO', addr),
      bankBin: null,
      bankShortName: null,
      rawAccountNumber: null,
    };
  }

  if (idType === 'EMAIL') {
    const em = raw.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) return null;
    return {
      idType: 'EMAIL',
      normalizedValue: em,
      displayValue: em,
      maskedValue: maskIdentifierValue('EMAIL', em),
      bankBin: null,
      bankShortName: null,
      rawAccountNumber: null,
    };
  }

  // NAME_ALIAS
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  const normName = collapsed
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u0111\u0110]/g, 'd')
    .toUpperCase();
  if (normName.length < 3) return null;
  return {
    idType: 'NAME_ALIAS',
    normalizedValue: normName,
    displayValue: collapsed,
    maskedValue: maskAccusedName(collapsed),
    bankBin: null,
    bankShortName: null,
    rawAccountNumber: null,
  };
}

export async function normalizeAndHashIdentifier(
  env: Partial<ScamerEnv>,
  rawInput: string,
  explicitType?: ScamerIdType | null,
  bankHint?: string | null
): Promise<HashedNormalizedIdentifier | null> {
  const salt = requirePepperSalt(env);
  const norm = normalizeIdentifier(rawInput, explicitType, bankHint);
  if (!norm) return null;
  const idHash = await sha256Hex(`${norm.idType}:${norm.normalizedValue}|${salt}`);
  const accountNumberHash = norm.rawAccountNumber
    ? await sha256Hex(`ANY_BANK:${norm.rawAccountNumber}|${salt}`)
    : null;
  return {
    ...norm,
    idHash,
    accountNumberHash,
  };
}

/**
 * Parse EMVCo / NAPAS VietQR TLV string into bank BIN, bank short name, and account number.
 * Works identically on browser and Cloudflare Workers (zero dependencies).
 */
export interface ParsedVietQr {
  rawPayload: string;
  bankBin: string;
  bankShortName: string | null;
  accountNumber: string;
  amountVnd: number | null;
  memo: string | null;
}

function parseEmvTlv(payload: string): Map<string, string> {
  const result = new Map<string, string>();
  let idx = 0;
  while (idx + 4 <= payload.length) {
    const tag = payload.slice(idx, idx + 2);
    const len = parseInt(payload.slice(idx + 2, idx + 4), 10);
    if (!Number.isFinite(len) || len < 0 || idx + 4 + len > payload.length) break;
    const val = payload.slice(idx + 4, idx + 4 + len);
    result.set(tag, val);
    idx += 4 + len;
  }
  return result;
}

export function parseVietQrPayload(qrText: string): ParsedVietQr | null {
  const payload = String(qrText || '').trim();
  if (!payload.startsWith('0002')) return null;

  const top = parseEmvTlv(payload);
  const merchant38 = top.get('38');
  if (!merchant38) return null;

  const sub38 = parseEmvTlv(merchant38);
  const aid = (sub38.get('00') || '').toUpperCase();
  if (aid !== 'A000000727') return null;

  const benef = sub38.get('01');
  if (!benef) return null;

  const benefTlv = parseEmvTlv(benef);
  const bankBin = (benefTlv.get('00') || '').trim();
  const accountNumber = (benefTlv.get('01') || '').trim();
  if (!/^\d{6}$/.test(bankBin) || !accountNumber) return null;

  const bankInfo = resolveBankInfo(bankBin);
  const amountRaw = top.get('54');
  const amountVnd = amountRaw && /^\d+(\.\d+)?$/.test(amountRaw) ? Math.round(Number(amountRaw)) : null;

  let memo: string | null = null;
  const extra62 = top.get('62');
  if (extra62) {
    const sub62 = parseEmvTlv(extra62);
    memo = sub62.get('08') || sub62.get('01') || null;
  }

  return {
    rawPayload: payload,
    bankBin,
    bankShortName: bankInfo ? bankInfo.short_name : null,
    accountNumber,
    amountVnd,
    memo,
  };
}

export function slugifyVietnamese(input: string, maxLen = 72): string {
  const base = String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u0111\u0110]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen);
  return base || 'ho-so';
}
