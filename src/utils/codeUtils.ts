/**
 * Utility functions for Giftcode Expiration Date Parsing, Normalization and Validation
 * Pine Universal Mall Standard Giftcode Utilities
 */
import { normalizeAsciiLower } from './asciiNormalize';

/**
 * Single Source of Truth for Junk Giftcode strings:
 * 1. WordPress responsive image slugs: IN-<GAME>-<WxH> (e.g. IN-DA-HOOD-781X439, IN-ANIME-VANGUARDS-1024X576)
 * 2. REDEMPTION image slugs: REDEMPTION-<WxH> or REDEMPTION-SCREEN-<WxH> (e.g. REDEMPTION-1024X576)
 * 3. Exact match "REDEMPTION" (case-insensitive — mis-scraped button/heading label)
 * NOTE: NEVER block real codes merely containing REDEMPTION (e.g. REDEMPTION2026, MYREDEMPTION).
 */
export const JUNK_CODE_REGEX = /^(?:IN-.*-\d+X\d+|REDEMPTION(?:-SCREEN)?-\d+X\d+|REDEMPTION)$/i;

export function isJunkCode(code: any): boolean {
  if (!code || typeof code !== 'string') return false;
  return JUNK_CODE_REGEX.test(code.trim());
}

/**
 * Standard SQL predicate excluding junk code rows from SQLite D1 counts
 */
export const SQL_JUNK_CODE_CONDITION = `UPPER(TRIM(codes.code)) != 'REDEMPTION' AND UPPER(codes.code) NOT GLOB 'IN-*-*[0-9]X[0-9]*' AND UPPER(codes.code) NOT GLOB 'REDEMPTION*[0-9]X[0-9]*'`;

export interface ParsedExpiration {
  formatted: string;
  isExpired: boolean;
  dateObj: Date | null;
}

/**
 * Returns YYYY-MM-DD date string in Vietnam timezone (Asia/Ho_Chi_Minh, UTC+7)
 */
export function getVnDateString(timestamp: number = Date.now()): string {
  const d = new Date(timestamp + 7 * 60 * 60 * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Cleans and decodes HTML entities in text strings (rewards, descriptions, titles).
 * Replaces &nbsp; with normal spaces, strips replacement characters, and collapses whitespace.
 */
export function decodeHtmlEntities(raw: any): string {
  if (!raw || typeof raw !== 'string') return '';
  let str = String(raw)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/&amp;/gi, '&')
    .replace(/&rsquo;/gi, "'")
    .replace(/&lsquo;/gi, "'")
    .replace(/&rdquo;/gi, '"')
    .replace(/&ldquo;/gi, '"')
    .replace(/&quot;/gi, '"')
    .replace(/&#x0*22;|&#0*34;/gi, '"')
    .replace(/&#x0*27;|&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/https:\/\/codegame\.store\/?/g, 'https://universal-mall-shop.pages.dev/');

  // Auto-heal legacy corrupted reward text (mojibake / U+FFFD / ?)
  if (/qu[^\s]*.*t[^\s]*n\s+th[^\s]*.*v[^\s]*t\s+ph[^\s]*m|qu[^\s]*.*ingame/i.test(str)) {
    return 'Starter rewards & in-game items';
  }
  if (/ph[^\s]*n\s+th[^\s]*ng.*ph[^\s]*t\s+h[^\s]*nh/i.test(str)) {
    return '🎁 Official publisher reward';
  }
  if (/qu[^\s]*\s+t[^\s]*ng.*t[^\s]*n\s+th[^\s]*/i.test(str)) {
    return 'Starter gift reward';
  }

  return str
    .replace(/[\uFFFD]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parses and validates raw expiration date string or timestamp.
 * Supports:
 * - ISO date formats: 'YYYY-MM-DD', 'YYYY-MM-DDTHH:mm:ssZ'
 * - DD/MM/YYYY date formats: 'DD/MM/YYYY', 'D/M/YYYY', 'DD-MM-YYYY'
 * - Timestamps (number or string)
 * - Keywords: 'Expired', 'Permanent', 'Unlimited', plus legacy ASCII-normalized tokens
 * 
 * An expiration date of '2026-10-22' means valid until the end of that day (23:59:59.999).
 */
export function parseExpirationDate(rawInput: any, nowMs?: number): ParsedExpiration {
  const currentNow = typeof nowMs === 'number' ? nowMs : Date.now();
  const todayVnStr = getVnDateString(currentNow);

  if (!rawInput && rawInput !== 0) {
    return { formatted: '', isExpired: false, dateObj: null };
  }

  // If already a Date object
  if (rawInput instanceof Date) {
    if (isNaN(rawInput.getTime())) {
      return { formatted: '', isExpired: false, dateObj: null };
    }
    const isPast = rawInput.getTime() < currentNow;
    const vnD = new Date(rawInput.getTime() + 7 * 60 * 60 * 1000);
    const y = vnD.getUTCFullYear();
    const m = String(vnD.getUTCMonth() + 1).padStart(2, '0');
    const d = String(vnD.getUTCDate()).padStart(2, '0');
    return {
      formatted: `${y}-${m}-${d}`,
      isExpired: isPast,
      dateObj: rawInput,
    };
  }

  // If number or numeric timestamp string
  if (typeof rawInput === 'number' || (typeof rawInput === 'string' && /^\d{10,13}$/.test(rawInput.trim()))) {
    const num = typeof rawInput === 'number' ? rawInput : parseInt(rawInput.trim(), 10);
    const ms = num < 10000000000 ? num * 1000 : num;
    const d = new Date(ms);
    if (!isNaN(d.getTime())) {
      const isPast = d.getTime() < currentNow;
      const vnD = new Date(ms + 7 * 60 * 60 * 1000);
      const y = vnD.getUTCFullYear();
      const m = String(vnD.getUTCMonth() + 1).padStart(2, '0');
      const day = String(vnD.getUTCDate()).padStart(2, '0');
      return {
        formatted: `${y}-${m}-${day}`,
        isExpired: isPast,
        dateObj: d,
      };
    }
  }

  const str = String(rawInput).trim();
  if (!str) {
    return { formatted: '', isExpired: false, dateObj: null };
  }

  const clean = normalizeAsciiLower(str);

  // Keyword check: Expired
  if (
    clean === 'het han' ||
    clean === 'da het han' ||
    clean === 'qua han' ||
    clean === 'expired' ||
    clean.includes('het han') ||
    clean.includes('qua han') ||
    clean === 'out of date'
  ) {
    return { formatted: 'Expired', isExpired: true, dateObj: null };
  }

  // Keyword check: Permanent / Unlimited
  if (
    clean === 'vinh vien' ||
    clean === 'vo thoi han' ||
    clean === 'con han' ||
    clean === 'permanent' ||
    clean === 'unlimited'
  ) {
    return { formatted: 'Permanent', isExpired: false, dateObj: null };
  }

  // Keyword check: Unknown / Unspecified expiration
  if (
    clean === 'null' ||
    clean === 'undefined' ||
    clean === 'chua ro han' ||
    clean === 'chua ro han dung' ||
    clean === 'unknown'
  ) {
    return { formatted: '', isExpired: false, dateObj: null };
  }

  // Pattern 1: DD/MM/YYYY or DD-MM-YYYY format (e.g. 20/10/2026, 5/4/2026)
  const vnMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/);
  if (vnMatch) {
    const day = parseInt(vnMatch[1], 10);
    const month = parseInt(vnMatch[2], 10);
    const year = parseInt(vnMatch[3], 10);
    const hasTime = vnMatch[4] !== undefined;
    const hours = hasTime ? parseInt(vnMatch[4], 10) : 23;
    const minutes = vnMatch[5] !== undefined ? parseInt(vnMatch[5], 10) : 59;
    const seconds = vnMatch[6] !== undefined ? parseInt(vnMatch[6], 10) : 59;

    // Vietnam timezone is UTC+7
    const utcTimestamp = Date.UTC(year, month - 1, day, hours - 7, minutes, seconds, 999);
    const d = new Date(utcTimestamp);
    if (!isNaN(d.getTime())) {
      const formatted = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const isPast = hasTime ? (d.getTime() < currentNow) : (formatted < todayVnStr || d.getTime() < currentNow);
      return {
        formatted,
        isExpired: isPast,
        dateObj: d,
      };
    }
  }

  // Pattern 2: ISO format: YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10);
    const day = parseInt(isoMatch[3], 10);
    const hasTime = isoMatch[4] !== undefined;
    const hours = hasTime ? parseInt(isoMatch[4], 10) : 23;
    const minutes = isoMatch[5] !== undefined ? parseInt(isoMatch[5], 10) : 59;
    const seconds = isoMatch[6] !== undefined ? parseInt(isoMatch[6], 10) : 59;

    // Vietnam timezone is UTC+7
    const utcTimestamp = Date.UTC(year, month - 1, day, hours - 7, minutes, seconds, 999);
    const d = new Date(utcTimestamp);
    if (!isNaN(d.getTime())) {
      const formatted = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const isPast = hasTime ? (d.getTime() < currentNow) : (formatted < todayVnStr || d.getTime() < currentNow);
      return {
        formatted,
        isExpired: isPast,
        dateObj: d,
      };
    }
  }

  // Fallback: Standard Date constructor
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    const hasTime = str.includes(':') || str.includes('T');
    let effectiveTime = parsed.getTime();
    if (!hasTime) {
      // Treat date-only inputs as end-of-day in Vietnam timezone (UTC+7)
      const vnD = new Date(parsed.getTime() + 7 * 60 * 60 * 1000);
      const y = vnD.getUTCFullYear();
      const m = vnD.getUTCMonth();
      const d = vnD.getUTCDate();
      effectiveTime = Date.UTC(y, m, d, 23 - 7, 59, 59, 999);
    }
    const dObj = new Date(effectiveTime);
    const vnD = new Date(effectiveTime + 7 * 60 * 60 * 1000);
    const y = vnD.getUTCFullYear();
    const m = String(vnD.getUTCMonth() + 1).padStart(2, '0');
    const d = String(vnD.getUTCDate()).padStart(2, '0');
    const formatted = `${y}-${m}-${d}`;
    const isPast = hasTime ? (effectiveTime < currentNow) : (formatted < todayVnStr || effectiveTime < currentNow);
    return {
      formatted,
      isExpired: isPast,
      dateObj: dObj,
    };
  }

  // If text is unrecognized, return raw trimmed string and not expired
  return { formatted: str, isExpired: false, dateObj: null };
}

/**
 * Checks whether a giftcode is expired.
 * Evaluates:
 * 1. Code value (mock codes like 'ATNGAY1', 'ATNGAY2' are marked expired)
 * 2. Explicit status ('expired', 'EXPIRED', 'inactive', or normalized legacy status)
 * 3. Expiration date fields (expiresAt, expires_at, expiry, expire_date, etc.) compared to current time
 */
export function isCodeExpired(codeObj: any, nowMs?: number): boolean {
  if (!codeObj) return false;

  // If string, check code value or date
  if (typeof codeObj === 'string') {
    const norm = codeObj.trim().toUpperCase();
    if (norm === 'ATNGAY1' || norm === 'ATNGAY2') return true;
    const parsed = parseExpirationDate(codeObj, nowMs);
    return parsed.isExpired;
  }

  // 1. Check code value
  const codeVal = String(codeObj.code || codeObj.codeValue || codeObj.gift_code || '').trim().toUpperCase();
  if (codeVal === 'ATNGAY1' || codeVal === 'ATNGAY2') {
    return true;
  }

  // 2. Check explicit expired status from D1/Publisher (closed early -> expired regardless)
  const statusStr = normalizeAsciiLower(codeObj.status || codeObj.statusValue || '');
  if (
    statusStr === 'expired' ||
    statusStr === 'het han' ||
    statusStr === 'inactive' ||
    statusStr === 'disabled' ||
    codeObj.is_active === 0
  ) {
    return true;
  }

  // 3. Check expiration date: EXPLICIT EXPIRY DATE TAKES PRECEDENCE OVER D1 STATUS
  const rawExp =
    codeObj.expiresAt ||
    codeObj.expires_at ||
    codeObj.expiry ||
    codeObj.expire_date ||
    codeObj.expireDate ||
    codeObj.expirationDate ||
    codeObj.expiration_date ||
    codeObj.hsd ||
    codeObj.han_su_dung;

  if (rawExp) {
    const parsed = parseExpirationDate(rawExp, nowMs);
    // If a parseable expiration date has passed (< now), MUST return true regardless of D1 status/is_active
    if (parsed.isExpired) {
      return true;
    }
    // If expiration date is in the future (>= now, including today), return false (still active)
    if (parsed.dateObj) {
      return false;
    }
  }

  // 4. When no expiration date is present (unlimited / null / empty), fall back to D1 status
  if (statusStr === 'active' || statusStr === 'con han' || codeObj.is_active === 1) {
    return false;
  }

  return false;
}

/**
 * Compares two giftcodes by expiration date for "expiring soon" views:
 * 1. Expired codes always sort after active codes.
 * 2. Among active codes:
 *    - Codes with a concrete valid expiration date sort BEFORE codes with unknown expiry.
 *    - Among codes with concrete dates, earlier expiration sorts first (ascending).
 *    - Codes with unknown expiry (NULL / empty) sort after concrete-date codes and are never treated as 2026-12-31.
 */
export function compareCodesByExpiry(a: any, b: any, nowMs?: number): number {
  const isExpA = isCodeExpired(a, nowMs);
  const isExpB = isCodeExpired(b, nowMs);
  if (isExpA !== isExpB) return isExpA ? 1 : -1;

  const parsedA = parseExpirationDate(a?.expiresAt ?? a?.expires_at ?? a?.expiry, nowMs);
  const parsedB = parseExpirationDate(b?.expiresAt ?? b?.expires_at ?? b?.expiry, nowMs);

  const hasDateA = Boolean(parsedA.dateObj);
  const hasDateB = Boolean(parsedB.dateObj);

  if (hasDateA && hasDateB) {
    return parsedA.dateObj!.getTime() - parsedB.dateObj!.getTime();
  }
  if (hasDateA && !hasDateB) return -1; // Concrete date sorts before unknown expiry
  if (!hasDateA && hasDateB) return 1;  // Unknown expiry sorts after

  return 0;
}

