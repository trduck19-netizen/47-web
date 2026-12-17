/**
 * Generic Multi-Source Crawler Adapters, Auto-Discovery Engine, Masked Hint Extractor & Smart Paste Parser
 * Supports:
 * - WP_REST_API (WordPress /wp-json/wp/v2/posts or custom endpoints)
 * - RSS_ATOM (RSS 2.0 <item> & Atom <entry> feeds)
 * - SITEMAP_HTML (XML sitemap + HTML detail extraction)
 * - HTML_LIST_DETAIL (Paginated HTML list {page} + detail key-value & universal extraction)
 * - JSON_API (Public JSON endpoints with dot-path field mappings)
 * - Smart Paste Extractor (Free-form Vietnamese scam text / HTML / Excel TSV)
 */

import { resolveBankInfo } from '../normalizer_service';
import type { IncomingIdentifierInput, ReportCategory, UpsertReportInput } from '../report_service';
import {
  isPathAllowedByRobots,
  isSafeCrawlUrl,
  parseRobotsTxt,
  ssrfSafeFetchText,
  type FetchLike,
} from '../ssrf_safe_fetch';

export type SourceAdapterType =
  | 'BUILTIN_ADMIN_VN'
  | 'BUILTIN_ADMINVIETNAM'
  | 'BUILTIN_CHECKSCAM_COM_VN'
  | 'WP_REST_API'
  | 'RSS_ATOM'
  | 'SITEMAP_HTML'
  | 'HTML_LIST_DETAIL'
  | 'JSON_API'
  | 'IMPORT_ONLY';

export const ALLOWED_ADAPTER_TYPES = new Set<string>([
  'BUILTIN_ADMIN_VN',
  'BUILTIN_ADMINVIETNAM',
  'BUILTIN_CHECKSCAM_COM_VN',
  'WP_REST_API',
  'RSS_ATOM',
  'SITEMAP_HTML',
  'HTML_LIST_DETAIL',
  'JSON_API',
  'IMPORT_ONLY',
]);

export interface MaskedHintInput {
  idType: 'BANK_ACCOUNT' | 'PHONE' | 'ZALO';
  bankShortName?: string | null;
  prefixVal: string;
  suffixVal: string;
  maskedDisplay: string;
  accusedHint?: string | null;
}

export interface ConnectorFieldMappings {
  idPath?: string;
  titlePath?: string;
  accusedNamePath?: string;
  bankAccountPath?: string;
  bankNamePath?: string;
  phonePath?: string;
  websitePath?: string;
  facebookPath?: string;
  zaloPath?: string;
  telegramPath?: string;
  amountPath?: string;
  descriptionPath?: string;
  sourceUrlPath?: string;
  statusPath?: string;
}

export interface ConnectorConfig {
  defaultStatus?: 'APPROVED' | 'PENDING';
  pagesPerRun?: number;
  maxBackfillPages?: number;
  detailUrlPattern?: string;
  itemsPath?: string;
  fieldMappings?: ConnectorFieldMappings;
  syncGdvEnabled?: boolean;
  syncWarningsDraft?: boolean;
  includePendingAsUnverified?: boolean;
  wafProtected?: boolean;
  gdvApiUrl?: string;
}

export function parseConnectorConfig(rawJson: string | null | undefined): ConnectorConfig {
  if (!rawJson) return {};
  try {
    const parsed = JSON.parse(rawJson);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function stripHtmlTags(html: string): string {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

export function foldVietnameseAscii(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u0111\u0110]/g, 'd');
}

export function parseVietnameseAmountVnd(raw: string): number {
  const s = foldVietnameseAscii(String(raw || '').trim()).toLowerCase();
  if (!s) return 0;

  // Note: JS \b only matches ASCII [A-Za-z0-9_]; text is folded to ASCII first so (?![a-z0-9]) guards word boundaries cleanly.
  const tyMatch = s.match(/(\d+(?:[.,]\d+)?)\s*ty(?![a-z0-9])/i);
  if (tyMatch) {
    const num = Number(tyMatch[1].replace(',', '.'));
    if (Number.isFinite(num) && num > 0) return Math.round(num * 1_000_000_000);
  }

  // "2 trieu", "2.5tr", "2,5 trieu", "10 cu"
  const trMatch = s.match(/(\d+(?:[.,]\d+)?)\s*(?:trieu|tr|cu)(?![a-z0-9])/i);
  if (trMatch) {
    const num = Number(trMatch[1].replace(',', '.'));
    if (Number.isFinite(num) && num > 0) return Math.round(num * 1_000_000);
  }

  // "300k", "500 nghin", "500 ngan"
  const kMatch = s.match(/(\d+(?:[.,]\d+)?)\s*(?:nghin|ngan|k)(?![a-z0-9])/i);
  if (kMatch) {
    const num = Number(kMatch[1].replace(',', '.'));
    if (Number.isFinite(num) && num > 0) return Math.round(num * 1_000);
  }

  // Explicit currency suffix inside longer sentence: "11.161.000d", "500.000 vnd"
  const vndSuffix = s.match(/(\d{1,3}(?:[.,]\d{3})+|\d{4,12})\s*(?:vnd|dong|d)(?![a-z0-9])/i);
  if (vndSuffix) {
    const val = Number(vndSuffix[1].replace(/[^\d]/g, ''));
    if (Number.isFinite(val) && val > 0) return val;
  }

  const digits = s.replace(/[^\d]/g, '');
  if (!digits || digits.length > 13) return 0;
  const val = Number(digits);
  return Number.isFinite(val) ? val : 0;
}

const BANK_REGEX_FRAGMENT =
  'Vietcombank|VCB|Techcombank|TCB|MBBank|MB\\s*Bank|MB|ACB|BIDV|VietinBank|CTG|VPBank|VPB|TPBank|TPB|Sacombank|STB|Agribank|OCB|VIB|SHB|HDBank|MSB|SeABank|LPBank|LienVietPostBank|Eximbank|NamABank|BacABank|PVcomBank|ABBank|BaoVietBank|BVBank|Timo|CAKE|Ubank|MoMo|ZaloPay|ViettelMoney|ViettelPay|VNPay';

const SOCIAL_HOSTS = new Set([
  'facebook.com',
  'fb.com',
  'zalo.me',
  't.me',
  'telegram.me',
  'tiktok.com',
  'youtube.com',
  'youtu.be',
  'google.com',
  'imgur.com',
]);

export function extractIdentifiersAndHintsFromText(
  rawText: string,
  opts: { excludeHosts?: string[] } = {}
): {
  identifiers: IncomingIdentifierInput[];
  maskedHints: MaskedHintInput[];
  detectedAccusedName: string | null;
  detectedAmountVnd: number;
} {
  const text = String(rawText || '');
  const foldedText = foldVietnameseAscii(text);
  const excludeHosts = new Set(
    (opts.excludeHosts || []).map((h) => h.toLowerCase().replace(/^www\./, ''))
  );

  const identifiers: IncomingIdentifierInput[] = [];
  const seenIds = new Set<string>();
  const addId = (idType: IncomingIdentifierInput['idType'], value: string, bankHint?: string | null) => {
    const v = String(value || '').trim();
    if (!v || /\*/.test(v)) return; // Never store masked '*' strings in exact identifiers!
    const key = `${idType}:${v.toLowerCase()}:${(bankHint || '').toLowerCase()}`;
    if (seenIds.has(key)) return;
    seenIds.add(key);
    identifiers.push({
      idType,
      value: v,
      bankHint: bankHint || null,
      isPrimary: identifiers.length === 0,
    });
  };

  const maskedHints: MaskedHintInput[] = [];
  const seenHints = new Set<string>();
  const addHint = (
    idType: MaskedHintInput['idType'],
    rawMasked: string,
    bankRaw?: string | null,
    accusedHint?: string | null
  ) => {
    const clean = String(rawMasked || '').trim();
    const m = clean.match(/^([0-9]{3,6})\*{2,12}([0-9]{2,4})$/);
    if (!m) return;
    const prefixVal = m[1].slice(0, 3);
    const suffixVal = m[2]; // exact trailing 2-4 digits exposed in mask
    const bankResolved = bankRaw ? resolveBankInfo(bankRaw) : null;
    const bankShortName = bankResolved?.short_name || (bankRaw ? String(bankRaw).trim().slice(0, 30) : null);
    const display = bankShortName && idType === 'BANK_ACCOUNT' ? `${bankShortName} ${clean}` : clean;
    const k = `${idType}:${display.toLowerCase()}`;
    if (seenHints.has(k)) return;
    seenHints.add(k);
    maskedHints.push({
      idType,
      bankShortName,
      prefixVal,
      suffixVal,
      maskedDisplay: display,
      accusedHint: accusedHint || null,
    });
  };

  // 1. Detect Accused Name if labeled (supports accented Vietnamese, unaccented Vietnamese, and English labels)
  let detectedAccusedName: string | null = null;
  const nameMatch = text.match(
    /(?:Ch\u1ee7\s*TK|Chu\s*TK|Ch\u1ee7\s*t\u00e0i\s*kho\u1ea3n|Chu\s*tai\s*khoan|H\u1ecd\s*v\u00e0\s*t\u00ean|Ho\s*va\s*ten|\u0110\u1ed1i\s*t\u01b0\u1ee3ng|Doi\s*tuong|T\u00ean\s*ng\u01b0\u1eddi\s*b\u1ecb\s*t\u1ed1|Ten\s*nguoi\s*bi\s*to|Account\s*Holder|Accused)\s*[:\-]\s*([^\n|·()]{2,70})/i
  );
  if (nameMatch) {
    const candidate = nameMatch[1].trim();
    if (!/\*/.test(candidate)) {
      detectedAccusedName = candidate;
    }
  }

  // 2. Detect Amount VND (matched against ASCII-folded text so both accented and unaccented labels work)
  let detectedAmountVnd = 0;
  const labeledAmt = foldedText.match(
    /(?:So\s*tien|Thiet\s*hai|Chiem\s*doat|Lua\s*dao\s*so\s*tien|Amount|Loss)\s*[:\-]?\s*([0-9][0-9.,]*\s*(?:ty|trieu|tr|nghin|ngan|k|vnd|dong|d)?)/i
  );
  if (labeledAmt) {
    detectedAmountVnd = parseVietnameseAmountVnd(labeledAmt[1]);
  }
  if (detectedAmountVnd <= 0) {
    const inlineAmt = foldedText.match(
      /(\d+(?:[.,]\d+)?\s*(?:ty|trieu|tr)|\d{1,3}(?:[.,]\d{3})+\s*(?:vnd|dong|d)|\d{2,4}\s*k)\b/i
    );
    if (inlineAmt) detectedAmountVnd = parseVietnameseAmountVnd(inlineAmt[1]);
  }

  // 3. Unmasked Bank Account patterns
  const capturedBankNumbers = new Set<string>();
  const stkFirstRegex = new RegExp(
    `(?:STK|S\\u1ed1\\s*t\\u00e0i\\s*kho\\u1ea3n|So\\s*tai\\s*khoan|TK\\s*ng\\u00e2n\\s*h\\u00e0ng|TK\\s*ngan\\s*hang|Bank\\s*Account)\\s*(${BANK_REGEX_FRAGMENT})?\\s*[:\\-]?\\s*([0-9]{6,20})(?:\\s*[-–(|·]\\s*(${BANK_REGEX_FRAGMENT}))?`,
    'gi'
  );
  for (const m of text.matchAll(stkFirstRegex)) {
    capturedBankNumbers.add(m[2]);
    addId('BANK_ACCOUNT', m[2], m[1] || m[3] || null);
  }

  const bankFirstRegex = new RegExp(
    `\\b(${BANK_REGEX_FRAGMENT})\\s*[:\\-]?\\s*([0-9]{6,20})(?![0-9*])`,
    'gi'
  );
  for (const m of text.matchAll(bankFirstRegex)) {
    capturedBankNumbers.add(m[2]);
    addId('BANK_ACCOUNT', m[2], m[1]);
  }

  // 4. Masked Bank Account / Phone / Zalo hints (e.g. "VPBank : 901*****868", "Phone : 079*****55", "Zalo : 032***94")
  const maskedBankRegex = new RegExp(
    `(?:(?:STK|S\\u1ed1\\s*t\\u00e0i\\s*kho\\u1ea3n|So\\s*tai\\s*khoan|Bank\\s*Account)\\s*)?\\b(${BANK_REGEX_FRAGMENT})\\s*[:\\-]?\\s*([0-9]{3,6}\\*{2,12}[0-9]{2,4})(?:\\s*[·(\\-]\\s*([^\\n)]{2,50}))?`,
    'gi'
  );
  for (const m of text.matchAll(maskedBankRegex)) {
    addHint('BANK_ACCOUNT', m[2], m[1], m[3] ? m[3].trim() : null);
  }

  const maskedZaloRegex = /Zalo\s*[:\-]?\s*([0-9]{3,5}\*{2,10}[0-9]{2,4})/gi;
  for (const m of text.matchAll(maskedZaloRegex)) {
    addHint('ZALO', m[1], null, null);
  }

  const maskedPhoneRegex = /(?:S\u1ed1\s*\u0111i\u1ec7n\s*tho\u1ea1i|So\s*dien\s*thoai|S\u0110T|SDT|Phone|\u0110T|DT)\s*[:\-]?\s*((?:0|84)[0-9]{2,4}\*{2,10}[0-9]{2,4})/gi;
  for (const m of text.matchAll(maskedPhoneRegex)) {
    addHint('PHONE', m[1], null, null);
  }

  // 5. Unmasked Phone & Zalo numbers
  for (const m of text.matchAll(/Zalo\s*[:\-]?\s*((?:0|\+?84)(?:3|5|7|8|9)\d{8})(?![0-9*])/gi)) {
    addId('ZALO', m[1]);
  }
  for (const m of text.matchAll(/(?:^|[^0-9*])((?:0|\+?84)(?:3|5|7|8|9)\d{8})(?![0-9*])/g)) {
    const before = foldVietnameseAscii(text.slice(Math.max(0, (m.index || 0) - 35), m.index || 0));
    if (/nguoi\s*to\s*cao|lien\s*he\s*admin|hotline|reporter/i.test(before)) continue;
    // Do not duplicate a 10-digit bank account number as PHONE unless explicitly labeled SDT/Phone
    if (capturedBankNumbers.has(m[1]) && !/(?:so\s*dien\s*thoai|sdt|phone|dt)\s*[:\-]?\s*$/i.test(before.trim())) {
      continue;
    }
    addId('PHONE', m[1]);
  }

  // 6. Facebook URLs & UIDs
  for (const m of text.matchAll(/https?:\/\/(?:www\.|m\.)?(?:facebook\.com|fb\.com)\/[a-zA-Z0-9.?=&_\-/]{3,100}/gi)) {
    if (!/facebook\.com\/(sharer|share|plugins|dialog|groups\/checkscam)/i.test(m[0])) {
      addId('FACEBOOK', m[0]);
    }
  }
  for (const m of text.matchAll(/(?:UID|ID\s*FB|Facebook\s*ID)\s*[:\-]?\s*(1000\d{10,13}|615\d{11,13})\b/gi)) {
    addId('FACEBOOK', m[1]);
  }

  // 7. Telegram links / @handles
  for (const m of text.matchAll(/https?:\/\/(?:t\.me|telegram\.me)\/([a-zA-Z0-9_]{4,40})/gi)) {
    if (!/^(checkadminvietnam|checkscam|scamer_check_bot)/i.test(m[1])) {
      addId('TELEGRAM', `@${m[1]}`);
    }
  }
  for (const m of text.matchAll(/Telegram\s*[:\-]?\s*@?([a-zA-Z0-9_]{4,40})/gi)) {
    if (!/^(checkadminvietnam|checkscam|scamer_check_bot)/i.test(m[1])) {
      addId('TELEGRAM', `@${m[1]}`);
    }
  }

  // 8. TikTok
  for (const m of text.matchAll(/https?:\/\/(?:www\.)?tiktok\.com\/@([a-zA-Z0-9._]{2,40})/gi)) {
    addId('TIKTOK', `@${m[1]}`);
  }

  // 9. Crypto Wallets (EVM 0x... / TRON T...)
  for (const m of text.matchAll(/\b(0x[a-fA-F0-9]{40}|T[1-9A-HJ-NP-Za-km-z]{33})\b/g)) {
    addId('CRYPTO', m[1]);
  }

  // 10. Labeled Phishing Websites / Domains
  for (const m of text.matchAll(/(?:Website|Web\s*l\u1eeba\s*\u0111\u1ea3o|Web\s*lua\s*dao|T\u00ean\s*mi\u1ec1n|Ten\s*mien|Domain|Link\s*web)\s*[:\-]?\s*(https?:\/\/[^\s"'<>]+|(?:[a-z0-9-]+\.)+[a-z]{2,12})/gi)) {
    try {
      const raw = m[1].startsWith('http') ? m[1] : `https://${m[1]}`;
      const u = new URL(raw);
      const cleanHost = u.hostname.toLowerCase().replace(/^www\./, '');
      if (!SOCIAL_HOSTS.has(cleanHost) && !excludeHosts.has(cleanHost)) {
        addId('WEBSITE', u.hostname.toLowerCase());
      }
    } catch {
      // ignore invalid URL
    }
  }

  return { identifiers, maskedHints, detectedAccusedName, detectedAmountVnd };
}

export function inferReportCategory(text: string, identifiers: IncomingIdentifierInput[]): ReportCategory {
  const s = foldVietnameseAscii(text).toLowerCase();
  if (identifiers.some((i) => i.idType === 'WEBSITE') && !identifiers.some((i) => i.idType === 'BANK_ACCOUNT')) {
    return 'FAKE_WEBSITE';
  }
  if (/gia\s*mao\s*admin|fake\s*admin|gia\s*trung\s*gian|fake\s*gdv/i.test(s)) return 'FAKE_ADMIN';
  if (/nick\s*game|acc\s*game|free\s*fire|lien\s*quan|back\s*acc|lay\s*lai\s*acc|game\s*account/i.test(s)) return 'ACCOUNT_BACK';
  if (/viec\s*nhe|hoa\s*hong|nhiem\s*vu|dau\s*tu|san\s*ao|tien\s*ao|investment|job\s*scam/i.test(s)) return 'INVESTMENT_JOB';
  if (/website\s*gia|web\s*gia|phishing|ten\s*mien\s*gia|fake\s*website/i.test(s)) return 'FAKE_WEBSITE';
  return 'BANK_SCAM';
}

export function readDotPath(obj: any, dotPath: string | undefined): any {
  if (!obj || !dotPath) return undefined;
  const parts = dotPath.split('.').map((p) => p.trim()).filter(Boolean);
  let cur = obj;
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = cur[p];
  }
  return cur;
}

/**
 * Smart Paste Parser:
 * Parses free-form scam warning text (single or multiple posts separated by --- / === / blank blocks)
 * OR TSV (Excel/Sheets copy-paste) into structured report rows ready for preview & import.
 */
export function parseSmartPasteText(rawInput: string, defaultSourceKey: string) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return [];

  const lines = trimmed.split(/\r?\n/);
  // Case A: TSV from Excel / Google Sheets (header + tab-separated rows)
  if (lines.length >= 2 && lines[0].includes('\t') && lines[1].includes('\t')) {
    const headers = lines[0].split('\t').map((h) => foldVietnameseAscii(h.trim()).toLowerCase());
    const rows = [];
    for (let i = 1; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      const cols = lines[i].split('\t').map((c) => c.trim());
      const map: Record<string, string> = {};
      headers.forEach((h, idx) => {
        if (cols[idx]) map[h] = cols[idx];
      });
      const bankAccount = map['bankaccount'] || map['stk'] || map['so tai khoan'] || '';
      const bankName = map['bankname'] || map['bank'] || map['ngan hang'] || '';
      const phone = map['phone'] || map['sdt'] || map['so dien thoai'] || '';
      const website = map['website'] || map['domain'] || map['web'] || '';
      const facebook = map['facebook'] || map['fb'] || '';
      const zalo = map['zalo'] || '';
      const telegram = map['telegram'] || map['tele'] || '';
      const accusedName = map['accusedname'] || map['chu tk'] || map['ho ten'] || map['name'] || '';
      const amountRaw = map['amountvnd'] || map['amount'] || map['so tien'] || map['thiet hai'] || '0';
      const title = map['title'] || map['tieu de'] || `Alert ${bankAccount || phone || website || accusedName}`;
      const description = map['description'] || map['noi dung'] || map['mo ta'] || title;
      const sourceUrl = map['sourceurl'] || map['url'] || map['link'] || '';
      if (bankAccount || phone || website || facebook || zalo || telegram) {
        rows.push({
          sourceKey: defaultSourceKey,
          title,
          accusedName: accusedName || undefined,
          bankAccount: bankAccount || undefined,
          bankName: bankName || undefined,
          phone: phone || undefined,
          website: website || undefined,
          facebook: facebook || undefined,
          zalo: zalo || undefined,
          telegram: telegram || undefined,
          amountVnd: parseVietnameseAmountVnd(amountRaw),
          description,
          sourceUrl: sourceUrl || undefined,
        });
      }
    }
    if (rows.length > 0) return rows;
  }

  // Case B: Free-form copied scam posts (split by --- or === or "Post 1:" or double blank lines if multiple)
  const rawBlocks = /\n\s*(?:---+|\===+)\s*\n/.test(trimmed)
    ? trimmed.split(/\n\s*(?:---+|\===+)\s*\n/)
    : trimmed.split(/\n{3,}/);

  const parsedRows = [];
  for (const block of rawBlocks) {
    const clean = stripHtmlTags(block);
    if (clean.length < 10) continue;
    const extracted = extractIdentifiersAndHintsFromText(clean);
    if (extracted.identifiers.length === 0) continue;

    const firstLine = clean.split('\n').map((l) => l.trim()).find((l) => l.length >= 6) || '';
    const urlMatch = block.match(/https?:\/\/[^\s"'<>]+/i);
    const row: Record<string, any> = {
      sourceKey: defaultSourceKey,
      title: firstLine.slice(0, 160) || `Quick-parsed report (${extracted.identifiers[0].value})`,
      accusedName: extracted.detectedAccusedName || undefined,
      amountVnd: extracted.detectedAmountVnd || 0,
      description: clean.slice(0, 3000),
      category: inferReportCategory(clean, extracted.identifiers),
      sourceUrl: urlMatch ? urlMatch[0] : undefined,
    };
    for (const idf of extracted.identifiers) {
      if (idf.idType === 'BANK_ACCOUNT' && !row.bankAccount) {
        row.bankAccount = idf.value;
        if (idf.bankHint) row.bankName = idf.bankHint;
      } else if (idf.idType === 'PHONE' && !row.phone) row.phone = idf.value;
      else if (idf.idType === 'WEBSITE' && !row.website) row.website = idf.value;
      else if (idf.idType === 'FACEBOOK' && !row.facebook) row.facebook = idf.value;
      else if (idf.idType === 'ZALO' && !row.zalo) row.zalo = idf.value;
      else if (idf.idType === 'TELEGRAM' && !row.telegram) row.telegram = idf.value;
      else if (idf.idType === 'TIKTOK' && !row.tiktok) row.tiktok = idf.value;
      else if (idf.idType === 'CRYPTO' && !row.crypto) row.crypto = idf.value;
      else if (idf.idType === 'EMAIL' && !row.email) row.email = idf.value;
    }
    parsedRows.push(row);
  }
  return parsedRows;
}

/**
 * Generic Adapter 1: WordPress REST API (/wp-json/wp/v2/posts)
 */
export async function fetchWpRestAdapter(opts: {
  sourceKey: string;
  baseUrl: string;
  listUrl: string;
  config: ConnectorConfig;
  maxItems: number;
  cursorPage: number;
  fetchImpl?: FetchLike;
}): Promise<{ status: 'OK' | 'WAF_BLOCKED' | 'RATE_LIMITED' | 'ERROR'; items: UpsertReportInput[]; nextCursor: string | null; message?: string }> {
  const u = new URL(opts.baseUrl);
  const host = u.hostname;
  const targetUrl = opts.listUrl.includes('{page}')
    ? opts.listUrl.replace(/\{page\}/g, String(opts.cursorPage))
    : opts.listUrl;

  const res = await ssrfSafeFetchText(targetUrl, { allowedHosts: [host], fetchImpl: opts.fetchImpl, timeoutMs: 9000 });
  if (res.wafBlocked) return { status: 'WAF_BLOCKED', items: [], nextCursor: null, message: 'Blocked by upstream WAF (HTTP 403).' };
  if (res.rateLimited) return { status: 'RATE_LIMITED', items: [], nextCursor: null, message: 'Rate limited (HTTP 429).' };
  if (!res.ok) return { status: 'ERROR', items: [], nextCursor: null, message: `HTTP ${res.status}` };

  let posts: any[] = [];
  try {
    const parsed = JSON.parse(res.bodyText);
    posts = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.posts) ? parsed.posts : [];
  } catch {
    return { status: 'ERROR', items: [], nextCursor: null, message: 'Invalid WP REST JSON payload.' };
  }

  const defaultStatus = opts.config.defaultStatus === 'APPROVED' ? 'APPROVED' : 'PENDING';
  const items: UpsertReportInput[] = [];
  for (const p of posts.slice(0, opts.maxItems)) {
    const rawTitle = stripHtmlTags(p?.title?.rendered || p?.title || '');
    const rawContent = stripHtmlTags(p?.content?.rendered || p?.excerpt?.rendered || p?.content || '');
    const combined = `${rawTitle}\n${rawContent}`;
    const ext = extractIdentifiersAndHintsFromText(combined, { excludeHosts: [host] });
    if (ext.identifiers.length === 0 && ext.maskedHints.length === 0) continue;
    const link = String(p?.link || p?.guid?.rendered || opts.baseUrl);
    items.push({
      sourceKey: opts.sourceKey,
      sourceExternalId: `${opts.sourceKey.toLowerCase()}:wp_${p?.id || link}`,
      sourceUrl: link,
      category: inferReportCategory(combined, ext.identifiers),
      title: rawTitle.slice(0, 180) || `Alert from ${host}`,
      accusedName: ext.detectedAccusedName,
      amountVnd: ext.detectedAmountVnd,
      description: rawContent.slice(0, 3000) || rawTitle,
      status: defaultStatus,
      sourceVerification: defaultStatus === 'APPROVED' ? 'SOURCE_VERIFIED' : 'SOURCE_UNVERIFIED',
      reportedAt: p?.date ? String(p.date).replace('T', ' ').slice(0, 19) : undefined,
      identifiers: ext.identifiers,
      maskedHints: ext.maskedHints,
    });
  }
  const nextPage = posts.length >= 5 ? String(opts.cursorPage + 1) : '1';
  return { status: 'OK', items, nextCursor: nextPage };
}

/**
 * Generic Adapter 2: RSS 2.0 / Atom XML Feed
 */
export async function fetchRssAtomAdapter(opts: {
  sourceKey: string;
  baseUrl: string;
  listUrl: string;
  config: ConnectorConfig;
  maxItems: number;
  fetchImpl?: FetchLike;
}): Promise<{ status: 'OK' | 'WAF_BLOCKED' | 'RATE_LIMITED' | 'ERROR'; items: UpsertReportInput[]; nextCursor: string | null; message?: string }> {
  const host = new URL(opts.baseUrl).hostname;
  const res = await ssrfSafeFetchText(opts.listUrl, { allowedHosts: [host], fetchImpl: opts.fetchImpl, timeoutMs: 9000 });
  if (res.wafBlocked) return { status: 'WAF_BLOCKED', items: [], nextCursor: null, message: 'Blocked by upstream WAF (HTTP 403).' };
  if (res.rateLimited) return { status: 'RATE_LIMITED', items: [], nextCursor: null, message: 'Rate limited (HTTP 429).' };
  if (!res.ok) return { status: 'ERROR', items: [], nextCursor: null, message: `HTTP ${res.status}` };

  const defaultStatus = opts.config.defaultStatus === 'APPROVED' ? 'APPROVED' : 'PENDING';
  const blocks = [...res.bodyText.matchAll(/<(?:item|entry)\b[^>]*>([\s\S]*?)<\/(?:item|entry)>/gi)].map((m) => m[1]);
  const items: UpsertReportInput[] = [];

  for (const blk of blocks.slice(0, opts.maxItems)) {
    const titleRaw = (blk.match(/<title[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i) || [])[1] || '';
    const linkRaw =
      (blk.match(/<link[^>]*>([^<]+)<\/link>/i) || [])[1] ||
      (blk.match(/<link[^>]+href=["']([^"']+)["']/i) || [])[1] ||
      opts.baseUrl;
    const descRaw =
      (blk.match(/<(?:content:encoded|description|summary|content)[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/(?:content:encoded|description|summary|content)>/i) ||
        [])[1] || '';
    const cleanTitle = stripHtmlTags(titleRaw);
    const cleanDesc = stripHtmlTags(descRaw);
    const combined = `${cleanTitle}\n${cleanDesc}`;
    const ext = extractIdentifiersAndHintsFromText(combined, { excludeHosts: [host] });
    if (ext.identifiers.length === 0 && ext.maskedHints.length === 0) continue;

    const cleanLink = linkRaw.trim();
    items.push({
      sourceKey: opts.sourceKey,
      sourceExternalId: `${opts.sourceKey.toLowerCase()}:rss_${cleanLink.slice(-90)}`,
      sourceUrl: cleanLink,
      category: inferReportCategory(combined, ext.identifiers),
      title: cleanTitle.slice(0, 180) || `Alert from ${host}`,
      accusedName: ext.detectedAccusedName,
      amountVnd: ext.detectedAmountVnd,
      description: cleanDesc.slice(0, 3000) || cleanTitle,
      status: defaultStatus,
      sourceVerification: defaultStatus === 'APPROVED' ? 'SOURCE_VERIFIED' : 'SOURCE_UNVERIFIED',
      identifiers: ext.identifiers,
      maskedHints: ext.maskedHints,
    });
  }
  return { status: 'OK', items, nextCursor: null };
}

/**
 * Generic Adapter 3 & 4: HTML_LIST_DETAIL & SITEMAP_HTML
 */
export async function fetchHtmlOrSitemapAdapter(opts: {
  mode: 'HTML_LIST_DETAIL' | 'SITEMAP_HTML';
  sourceKey: string;
  baseUrl: string;
  listUrl: string;
  config: ConnectorConfig;
  maxItems: number;
  cursorPage: number;
  fetchImpl?: FetchLike;
}): Promise<{ status: 'OK' | 'WAF_BLOCKED' | 'RATE_LIMITED' | 'ERROR'; items: UpsertReportInput[]; nextCursor: string | null; message?: string }> {
  const host = new URL(opts.baseUrl).hostname;
  const targetListUrl = opts.listUrl.includes('{page}')
    ? opts.listUrl.replace(/\{page\}/g, String(opts.cursorPage))
    : opts.listUrl;

  const listRes = await ssrfSafeFetchText(targetListUrl, { allowedHosts: [host], fetchImpl: opts.fetchImpl, timeoutMs: 9000 });
  if (listRes.wafBlocked) return { status: 'WAF_BLOCKED', items: [], nextCursor: null, message: 'Blocked by upstream WAF (HTTP 403).' };
  if (listRes.rateLimited) return { status: 'RATE_LIMITED', items: [], nextCursor: null, message: 'Rate limited (HTTP 429).' };
  if (!listRes.ok) return { status: 'ERROR', items: [], nextCursor: null, message: `HTTP ${listRes.status}` };

  let pattern: RegExp | null = null;
  if (opts.config.detailUrlPattern) {
    try {
      pattern = new RegExp(opts.config.detailUrlPattern, 'i');
    } catch {
      pattern = null;
    }
  }

  const candidateUrls: string[] = [];
  const seenUrls = new Set<string>();

  if (opts.mode === 'SITEMAP_HTML') {
    for (const m of listRes.bodyText.matchAll(/<loc>\s*(https?:\/\/[^<\s]+)\s*<\/loc>/gi)) {
      const loc = m[1].trim();
      if (pattern && !pattern.test(loc)) continue;
      if (!seenUrls.has(loc) && isSafeCrawlUrl(loc, [host])) {
        seenUrls.add(loc);
        candidateUrls.push(loc);
      }
    }
  } else {
    for (const m of listRes.bodyText.matchAll(/href=["']([^"'#]+)["']/gi)) {
      try {
        const full = new URL(m[1], opts.baseUrl).toString();
        if (!isSafeCrawlUrl(full, [host])) continue;
        const u = new URL(full);
        if (u.pathname === '/' || /\.(css|js|png|jpg|jpeg|webp|svg|ico|xml|pdf)$/i.test(u.pathname)) continue;
        if (pattern && !pattern.test(u.pathname + u.search)) continue;
        if (!pattern && u.pathname.split('/').filter(Boolean).length < 1) continue;
        if (!seenUrls.has(full)) {
          seenUrls.add(full);
          candidateUrls.push(full);
        }
      } catch {
        // skip malformed href
      }
    }
  }

  const defaultStatus = opts.config.defaultStatus === 'APPROVED' ? 'APPROVED' : 'PENDING';
  const items: UpsertReportInput[] = [];
  const sliceCount = Math.min(opts.maxItems, 12);

  for (const detailUrl of candidateUrls.slice(0, sliceCount)) {
    const dRes = await ssrfSafeFetchText(detailUrl, { allowedHosts: [host], fetchImpl: opts.fetchImpl, timeoutMs: 8000 }).catch(() => null);
    if (!dRes) continue;
    if (dRes.wafBlocked) return { status: 'WAF_BLOCKED', items, nextCursor: null, message: 'Stopped early due to WAF on detail page.' };
    if (dRes.rateLimited) return { status: 'RATE_LIMITED', items, nextCursor: null, message: 'Stopped early due to HTTP 429.' };
    if (!dRes.ok) continue;

    const h1 = (dRes.bodyText.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || dRes.bodyText.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
    const cleanTitle = stripHtmlTags(h1).slice(0, 180);
    const cleanBody = stripHtmlTags(dRes.bodyText).slice(0, 8000);
    const ext = extractIdentifiersAndHintsFromText(cleanBody, { excludeHosts: [host] });
    if (ext.identifiers.length === 0 && ext.maskedHints.length === 0) continue;

    items.push({
      sourceKey: opts.sourceKey,
      sourceExternalId: `${opts.sourceKey.toLowerCase()}:${new URL(detailUrl).pathname.slice(-110)}`,
      sourceUrl: detailUrl,
      category: inferReportCategory(`${cleanTitle}\n${cleanBody}`, ext.identifiers),
      title: cleanTitle || `Report from ${host}`,
      accusedName: ext.detectedAccusedName,
      amountVnd: ext.detectedAmountVnd,
      description: cleanBody.slice(0, 2400),
      status: defaultStatus,
      sourceVerification: defaultStatus === 'APPROVED' ? 'SOURCE_VERIFIED' : 'SOURCE_UNVERIFIED',
      identifiers: ext.identifiers,
      maskedHints: ext.maskedHints,
    });
  }

  const nextCursor = opts.listUrl.includes('{page}') && candidateUrls.length > 0 ? String(opts.cursorPage + 1) : '1';
  return { status: 'OK', items, nextCursor };
}

/**
 * Generic Adapter 5: JSON_API with configurable dot-paths + fallback universal extraction
 */
export async function fetchJsonApiAdapter(opts: {
  sourceKey: string;
  baseUrl: string;
  listUrl: string;
  config: ConnectorConfig;
  maxItems: number;
  cursorPage: number;
  fetchImpl?: FetchLike;
}): Promise<{ status: 'OK' | 'WAF_BLOCKED' | 'RATE_LIMITED' | 'ERROR'; items: UpsertReportInput[]; nextCursor: string | null; message?: string }> {
  const host = new URL(opts.baseUrl).hostname;
  const targetUrl = opts.listUrl.includes('{page}')
    ? opts.listUrl.replace(/\{page\}/g, String(opts.cursorPage))
    : opts.listUrl;

  const res = await ssrfSafeFetchText(targetUrl, { allowedHosts: [host], fetchImpl: opts.fetchImpl, timeoutMs: 9000 });
  if (res.wafBlocked) return { status: 'WAF_BLOCKED', items: [], nextCursor: null, message: 'Blocked by upstream WAF (HTTP 403).' };
  if (res.rateLimited) return { status: 'RATE_LIMITED', items: [], nextCursor: null, message: 'Rate limited (HTTP 429).' };
  if (!res.ok) return { status: 'ERROR', items: [], nextCursor: null, message: `HTTP ${res.status}` };

  let json: any;
  try {
    json = JSON.parse(res.bodyText);
  } catch {
    return { status: 'ERROR', items: [], nextCursor: null, message: 'Endpoint did not return valid JSON.' };
  }

  const rawList = opts.config.itemsPath
    ? readDotPath(json, opts.config.itemsPath)
    : Array.isArray(json)
      ? json
      : json?.items || json?.reports || json?.data || json?.results || [];

  if (!Array.isArray(rawList)) {
    return { status: 'ERROR', items: [], nextCursor: null, message: 'JSON items array not found (check itemsPath).' };
  }

  const fm = opts.config.fieldMappings || {};
  const defaultStatus = opts.config.defaultStatus === 'APPROVED' ? 'APPROVED' : 'PENDING';
  const items: UpsertReportInput[] = [];

  for (const row of rawList.slice(0, opts.maxItems)) {
    if (!row || typeof row !== 'object') continue;
    const identifiers: IncomingIdentifierInput[] = [];
    const bankAcc = readDotPath(row, fm.bankAccountPath || 'bankAccount') || row.stk || row.account_number;
    const bankName = readDotPath(row, fm.bankNamePath || 'bankName') || row.bank || row.bank_name;
    const phone = readDotPath(row, fm.phonePath || 'phone') || row.sdt || row.phone_number;
    const website = readDotPath(row, fm.websitePath || 'website') || row.domain;
    const facebook = readDotPath(row, fm.facebookPath || 'facebook') || row.fb_url || row.idFb;
    const zalo = readDotPath(row, fm.zaloPath || 'zalo');
    const telegram = readDotPath(row, fm.telegramPath || 'telegram');

    if (bankAcc && !/\*/.test(String(bankAcc))) identifiers.push({ idType: 'BANK_ACCOUNT', value: String(bankAcc), bankHint: bankName ? String(bankName) : null, isPrimary: true });
    if (phone && !/\*/.test(String(phone))) identifiers.push({ idType: 'PHONE', value: String(phone) });
    if (website) identifiers.push({ idType: 'WEBSITE', value: String(website) });
    if (facebook) identifiers.push({ idType: 'FACEBOOK', value: String(facebook) });
    if (zalo && !/\*/.test(String(zalo))) identifiers.push({ idType: 'ZALO', value: String(zalo) });
    if (telegram) identifiers.push({ idType: 'TELEGRAM', value: String(telegram) });

    const title = String(readDotPath(row, fm.titlePath || 'title') || row.subject || row.name || '').trim();
    const desc = String(readDotPath(row, fm.descriptionPath || 'description') || row.content || row.summary || title).trim();
    const accused = String(readDotPath(row, fm.accusedNamePath || 'accusedName') || row.scammer_name || row.owner_name || '').trim() || null;
    const amountRaw = readDotPath(row, fm.amountPath || 'amountVnd') ?? row.amount ?? row.money ?? 0;

    const fallbackExt = identifiers.length === 0 ? extractIdentifiersAndHintsFromText(`${title}\n${desc}`, { excludeHosts: [host] }) : null;
    const finalIds = identifiers.length > 0 ? identifiers : fallbackExt?.identifiers || [];
    const finalHints = fallbackExt?.maskedHints || [];
    if (finalIds.length === 0 && finalHints.length === 0) continue;

    const extId = String(readDotPath(row, fm.idPath || 'id') || row.code || row.slug || `${title.slice(0, 40)}_${finalIds[0]?.value || ''}`);
    const srcUrlRaw = readDotPath(row, fm.sourceUrlPath || 'sourceUrl') || row.url || row.link;
    const srcUrl = srcUrlRaw ? new URL(String(srcUrlRaw), opts.baseUrl).toString() : opts.baseUrl;

    items.push({
      sourceKey: opts.sourceKey,
      sourceExternalId: `${opts.sourceKey.toLowerCase()}:json_${extId.slice(0, 100)}`,
      sourceUrl: srcUrl,
      category: inferReportCategory(`${title}\n${desc}`, finalIds),
      title: title.slice(0, 180) || `Alert from ${host}`,
      accusedName: accused && !/\*/.test(accused) ? accused : fallbackExt?.detectedAccusedName || null,
      amountVnd: typeof amountRaw === 'number' ? Math.round(amountRaw) : parseVietnameseAmountVnd(String(amountRaw)),
      description: desc.slice(0, 3000) || `Aggregated from ${srcUrl}`,
      status: defaultStatus,
      sourceVerification: defaultStatus === 'APPROVED' ? 'SOURCE_VERIFIED' : 'SOURCE_UNVERIFIED',
      identifiers: finalIds,
      maskedHints: finalHints,
    });
  }

  return { status: 'OK', items, nextCursor: opts.listUrl.includes('{page}') && rawList.length > 0 ? String(opts.cursorPage + 1) : '1' };
}

/**
 * 1-Click Auto-Detect Structure for Admin "+ Create Crawl Source"
 */
export async function autoDetectSourceConfig(
  rawBaseUrl: string,
  fetchImpl?: FetchLike
): Promise<{
  ok: boolean;
  baseUrl?: string;
  suggestedKey?: string;
  suggestedNameVi?: string;
  suggestedNameEn?: string;
  adapterType?: SourceAdapterType;
  listUrl?: string;
  detailUrlPattern?: string;
  wafBlocked?: boolean;
  robotsAllowed?: boolean;
  message: string;
}> {
  let cleanOrigin: string;
  let host: string;
  try {
    const normalized = rawBaseUrl.trim().startsWith('http') ? rawBaseUrl.trim() : `https://${rawBaseUrl.trim()}`;
    const u = new URL(normalized);
    cleanOrigin = `https://${u.hostname}`;
    host = u.hostname.toLowerCase();
  } catch {
    return { ok: false, message: 'INVALID_URL' };
  }

  if (!isSafeCrawlUrl(cleanOrigin)) {
    return { ok: false, message: 'SSRF_BLOCKED_OR_NON_HTTPS' };
  }

  const suggestedKey = host
    .replace(/^www\./, '')
    .replace(/[^a-z0-9]+/gi, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase()
    .slice(0, 36);
  const cleanLabel = host.replace(/^www\./, '');

  // Check robots.txt first
  const robotsRes = await ssrfSafeFetchText(`${cleanOrigin}/robots.txt`, {
    allowedHosts: [host],
    fetchImpl,
    timeoutMs: 6000,
  }).catch(() => null);

  if (robotsRes?.wafBlocked) {
    return {
      ok: true,
      baseUrl: cleanOrigin,
      suggestedKey,
      suggestedNameVi: `Source: ${cleanLabel}`,
      suggestedNameEn: `Source: ${cleanLabel}`,
      adapterType: 'IMPORT_ONLY',
      listUrl: cleanOrigin,
      wafBlocked: true,
      robotsAllowed: true,
      message: 'WAF_CHALLENGE_DETECTED: Site enforces anti-bot WAF (HTTP 403). Selected safe IMPORT_ONLY / Smart Paste mode.',
    };
  }

  if (robotsRes && robotsRes.ok && /text\/plain/i.test(robotsRes.contentType)) {
    const policy = parseRobotsTxt(robotsRes.bodyText);
    if (!isPathAllowedByRobots(policy, '/')) {
      return {
        ok: true,
        baseUrl: cleanOrigin,
        suggestedKey,
        suggestedNameVi: `Source: ${cleanLabel}`,
        suggestedNameEn: `Source: ${cleanLabel}`,
        adapterType: 'IMPORT_ONLY',
        listUrl: cleanOrigin,
        wafBlocked: false,
        robotsAllowed: false,
        message: 'ROBOTS_DISALLOWED: robots.txt disallows automated crawling. Switched to IMPORT_ONLY mode.',
      };
    }
  }

  // Probe 1: WordPress REST API (/wp-json/wp/v2/posts?per_page=2)
  const wpRes = await ssrfSafeFetchText(`${cleanOrigin}/wp-json/wp/v2/posts?per_page=2`, {
    allowedHosts: [host],
    fetchImpl,
    timeoutMs: 6000,
  }).catch(() => null);
  if (wpRes?.ok && /json/i.test(wpRes.contentType) && wpRes.bodyText.trim().startsWith('[')) {
    return {
      ok: true,
      baseUrl: cleanOrigin,
      suggestedKey,
      suggestedNameVi: `Source: ${cleanLabel}`,
      suggestedNameEn: `Source: ${cleanLabel}`,
      adapterType: 'WP_REST_API',
      listUrl: `${cleanOrigin}/wp-json/wp/v2/posts?per_page=15&page={page}`,
      wafBlocked: false,
      robotsAllowed: true,
      message: 'Detected working WordPress REST API (/wp-json/wp/v2/posts)!',
    };
  }

  // Probe 2: RSS / Atom Feed (/feed)
  const rssRes = await ssrfSafeFetchText(`${cleanOrigin}/feed`, {
    allowedHosts: [host],
    fetchImpl,
    timeoutMs: 6000,
  }).catch(() => null);
  if (rssRes?.ok && /<(?:rss|feed)\b/i.test(rssRes.bodyText)) {
    return {
      ok: true,
      baseUrl: cleanOrigin,
      suggestedKey,
      suggestedNameVi: `Source: ${cleanLabel}`,
      suggestedNameEn: `Source: ${cleanLabel}`,
      adapterType: 'RSS_ATOM',
      listUrl: `${cleanOrigin}/feed`,
      wafBlocked: false,
      robotsAllowed: true,
      message: 'Detected working RSS/Atom feed (/feed)!',
    };
  }

  // Probe 3: Sitemap XML (/sitemap.xml)
  const smRes = await ssrfSafeFetchText(`${cleanOrigin}/sitemap.xml`, {
    allowedHosts: [host],
    fetchImpl,
    timeoutMs: 6000,
  }).catch(() => null);
  if (smRes?.ok && /<(?:urlset|sitemapindex)\b/i.test(smRes.bodyText)) {
    return {
      ok: true,
      baseUrl: cleanOrigin,
      suggestedKey,
      suggestedNameVi: `Source: ${cleanLabel}`,
      suggestedNameEn: `Source: ${cleanLabel}`,
      adapterType: 'SITEMAP_HTML',
      listUrl: `${cleanOrigin}/sitemap.xml`,
      detailUrlPattern: '(scam|to-cao|canh-bao|ho-so|phot)',
      wafBlocked: false,
      robotsAllowed: true,
      message: 'Detected public Sitemap XML (/sitemap.xml)!',
    };
  }

  // Probe 4: Root HTML
  const homeRes = await ssrfSafeFetchText(cleanOrigin, {
    allowedHosts: [host],
    fetchImpl,
    timeoutMs: 7000,
  }).catch(() => null);
  if (homeRes?.wafBlocked) {
    return {
      ok: true,
      baseUrl: cleanOrigin,
      suggestedKey,
      suggestedNameVi: `Source: ${cleanLabel}`,
      suggestedNameEn: `Source: ${cleanLabel}`,
      adapterType: 'IMPORT_ONLY',
      listUrl: cleanOrigin,
      wafBlocked: true,
      robotsAllowed: true,
      message: 'Homepage enforces Cloudflare WAF (HTTP 403). Selected IMPORT_ONLY / Smart Paste mode.',
    };
  }

  return {
    ok: true,
    baseUrl: cleanOrigin,
    suggestedKey,
    suggestedNameVi: `Source: ${cleanLabel}`,
    suggestedNameEn: `Source: ${cleanLabel}`,
    adapterType: 'HTML_LIST_DETAIL',
    listUrl: cleanOrigin,
    detailUrlPattern: '(scam|to-cao|canh-bao|ho-so|chi-tiet|\\.html)',
    wafBlocked: false,
    robotsAllowed: true,
    message: 'Detected public HTML site. Verify the listing URL and click Preview Crawl.',
  };
}
