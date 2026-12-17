/**
 * Multi-Source Dynamic Connector Registry, 4 Built-in Source Adapters & Custom Source Lifecycle
 * - ADMIN_VN: Dual-Track HTML Crawler (Page 1 + 97-page historical cursor + Backfill + GDV /trusted + Draft Warnings)
 * - ADMINVIETNAM_VN: JSON API Crawler (/api/content.php?action=bootstrap + GDV /api/gdv.php?action=list + Draft Warnings)
 * - CHECKSCAM_COM_VN: Next.js SSR /ho-so/SC-* Crawler (strictly separating SOURCE_VERIFIED vs SOURCE_UNVERIFIED + Masked Hints + Handbook Drafts)
 * - CHECKSCAM_VN: Cloudflare WAF 403 -> IMPORT_ONLY + polite availability re-probe (never bypasses anti-bot!)
 * - Custom Dynamic Sources: WP_REST_API, RSS_ATOM, SITEMAP_HTML, HTML_LIST_DETAIL, JSON_API, IMPORT_ONLY
 */

import type { ScamerEnv } from '../../env';
import { writeAuditLog } from '../audit_service';
import { upsertTrustedAdmin } from '../gdv_service';
import { randomHex, slugifyVietnamese } from '../normalizer_service';
import {
  isValidSourceKey,
  recomputeIdentifierMetrics,
  sanitizeSourceKey,
  upsertNormalizedReport,
  type IncomingIdentifierInput,
  type ReportSourceKey,
  type UpsertReportInput,
} from '../report_service';
import {
  isPathAllowedByRobots,
  isSafeCrawlUrl,
  parseRobotsTxt,
  ssrfSafeFetchText,
  type FetchLike,
} from '../ssrf_safe_fetch';
import {
  ALLOWED_ADAPTER_TYPES,
  extractIdentifiersAndHintsFromText,
  fetchHtmlOrSitemapAdapter,
  fetchJsonApiAdapter,
  fetchRssAtomAdapter,
  fetchWpRestAdapter,
  foldVietnameseAscii,
  inferReportCategory,
  parseConnectorConfig,
  parseVietnameseAmountVnd,
  stripHtmlTags,
  type ConnectorConfig,
  type SourceAdapterType,
} from './generic_extractors';

export { parseVietnameseAmountVnd };

export interface ConnectorFetchResult {
  status: 'OK' | 'WAF_BLOCKED' | 'RATE_LIMITED' | 'IMPORT_ONLY' | 'ROBOTS_DISALLOWED' | 'ERROR';
  items: UpsertReportInput[];
  nextCursor?: string | null;
  message?: string;
}

/**
 * Parse admin.vn /scams listing HTML into detail links.
 */
export function parseAdminVnListingLinks(html: string, maxItems: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const matches = html.matchAll(/href=["'](https?:\/\/admin\.vn\/scams\/[^"']+\.html|\/scams\/[^"']+\.html)["']/gi);
  for (const m of matches) {
    const full = m[1].startsWith('http') ? m[1] : `https://admin.vn${m[1]}`;
    if (!seen.has(full)) {
      seen.add(full);
      out.push(full);
      if (out.length >= maxItems) break;
    }
  }
  return out;
}

/**
 * Parse admin.vn detail HTML into normalized report (reads exact .button-copy[data-value], category, source link).
 */
export function parseAdminVnDetailHtml(url: string, html: string): UpsertReportInput | null {
  // Strictly slice before the Reporter sidebar so reporter info is NEVER indexed as scammer!
  const mainHtml =
    html.split(/(?:scammer-information_sidebar|>\s*(?:Ng\u01b0\u1eddi\s+t\u1ed1\s+c\u00e1o|Nguoi\s+to\s+cao|Reporter)\s*<)/i)[0] ||
    html;
  const titleMatch = mainHtml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = stripHtmlTags(titleMatch ? titleMatch[1] : '').slice(0, 180);

  const pairs: Record<string, string> = {};
  const rawValueHtmlPairs: Record<string, string> = {};
  const itemMatches = mainHtml.matchAll(
    /class="[^"]*information-item_title[^"]*"[^>]*>([\s\S]*?)<\/div>[\s\S]{0,280}?class="[^"]*information-item_value[^"]*"[^>]*>([\s\S]*?)<\/div>/gi
  );
  for (const m of itemMatches) {
    const k = foldVietnameseAscii(stripHtmlTags(m[1]).toLowerCase().replace(/:$/, '').trim());
    const rawValHtml = m[2];
    const copyVal = (rawValHtml.match(/data-value=["']([^"']+)["']/i) || [])[1];
    const v = (copyVal ? copyVal.trim() : stripHtmlTags(rawValHtml)).trim();
    if (k && v && !pairs[k]) {
      pairs[k] = v;
      rawValueHtmlPairs[k] = rawValHtml;
    }
  }

  const identifiers: IncomingIdentifierInput[] = [];
  let accusedName: string | null = null;
  let bankName: string | null = null;
  let bankAccount: string | null = null;
  let amountVnd = 0;
  let categoryRaw = '';

  for (const [k, v] of Object.entries(pairs)) {
    if (/nguoi to cao|phot boi|reporter/i.test(k)) continue;
    if (/chu\s*tk|chu\s*tai\s*khoan|account\s*holder/i.test(k) || (/ten|ho ten|full\s*name/i.test(k) && !accusedName)) {
      // Check if phone/ID is inside parentheses e.g. "Le trung nhan (0912345678)"
      const parenPhone = v.match(/\(\s*((?:0|\+?84)[35789]\d{8})\s*\)/);
      if (parenPhone) identifiers.push({ idType: 'PHONE', value: parenPhone[1] });
      const cleanOwner = v.replace(/\([^)]*\)/g, '').trim();
      if (cleanOwner && !/\*/.test(cleanOwner)) accusedName = cleanOwner;
    } else if (/ngan hang|bank/i.test(k)) {
      if (!/ngan hang khac|other bank/i.test(foldVietnameseAscii(v))) bankName = v;
    } else if (/so tai khoan|stk|account\s*number/i.test(k) && !/\*/.test(v)) {
      const digits = v.replace(/[^\d]/g, '');
      if (digits.length >= 6) bankAccount = digits;
    } else if (/so dien thoai|sdt|phone/i.test(k) && !/\*/.test(v)) {
      identifiers.push({ idType: 'PHONE', value: v });
    } else if (/facebook/i.test(k)) {
      identifiers.push({ idType: 'FACEBOOK', value: v });
    } else if (/zalo/i.test(k) && !/\*/.test(v)) {
      identifiers.push({ idType: 'ZALO', value: v });
    } else if (/telegram/i.test(k)) {
      identifiers.push({ idType: 'TELEGRAM', value: v });
    } else if (/website|web/i.test(k)) {
      identifiers.push({ idType: 'WEBSITE', value: v });
    } else if (/hang muc|category/i.test(k)) {
      categoryRaw = v;
    } else if (/so tien|chiem doat|gia tri|amount|loss/i.test(k)) {
      const parsedAmt = parseVietnameseAmountVnd(v);
      if (parsedAmt > 0) amountVnd = parsedAmt;
    }
  }

  // Fallback check on .information-item_price if label was icon-only
  if (amountVnd <= 0) {
    const priceBlock = (mainHtml.match(/class="[^"]*information-item_price[^"]*"[^>]*>([\s\S]*?)<\/div>/i) || [])[1];
    if (priceBlock) amountVnd = parseVietnameseAmountVnd(stripHtmlTags(priceBlock));
  }

  // Check if .button-copy[data-value] had bank account when title was icon-only
  if (!bankAccount) {
    const copyMatch = mainHtml.match(/class="[^"]*button-copy[^"]*"[^>]*data-value=["']([0-9]{6,20})["']/i);
    if (copyMatch) bankAccount = copyMatch[1];
  }

  if (bankAccount) {
    identifiers.unshift({ idType: 'BANK_ACCOUNT', value: bankAccount, bankHint: bankName, isPrimary: true });
  }

  const bodyText = stripHtmlTags(mainHtml).slice(0, 6000);
  if (identifiers.length === 0) {
    const ext = extractIdentifiersAndHintsFromText(bodyText, { excludeHosts: ['admin.vn'] });
    identifiers.push(...ext.identifiers);
  }
  if (identifiers.length === 0) return null;

  const slugId = url.split('/').pop()?.replace(/\.html$/i, '') || url;
  const rawDesc = pairs['noi dung'] || pairs['noi dung to cao'] || pairs['content'] || pairs['description'] || '';
  const descText = rawDesc
    ? `${rawDesc}\n\nSource reference URL: ${url}`
    : `${title || slugId} — Public report citation from admin.vn (${url})`;

  let incidentDate: string | null = null;
  const dateRaw = pairs['ngay to cao'] || pairs['ngay dang'] || pairs['thoi gian'] || pairs['date'] || '';
  const dmyMatch = (dateRaw || bodyText).match(/\b(\d{2})\/(\d{2})\/(202\d)\b/);
  if (dmyMatch) {
    incidentDate = `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
  }

  return {
    sourceKey: 'ADMIN_VN',
    sourceExternalId: `admin_vn:${slugId}`,
    sourceUrl: url,
    category: inferReportCategory(`${categoryRaw}\n${title}\n${descText}`, identifiers),
    title: title || `Scam report from admin.vn (${slugId})`,
    accusedName,
    amountVnd,
    incidentDate,
    description: descText.slice(0, 2200),
    status: 'APPROVED',
    sourceVerification: 'SOURCE_VERIFIED',
    identifiers,
  };
}

/**
 * Legacy HTML parser for adminvietnam.vn (kept for unit-test compatibility & fallback).
 */
export function parseAdminVietnamHtml(baseUrl: string, html: string, maxItems: number): UpsertReportInput[] {
  const results: UpsertReportInput[] = [];
  const cards = html.matchAll(/<article[^>]*>([\s\S]*?)<\/article>|<tr[^>]*>([\s\S]*?)<\/tr>/gi);
  let idx = 0;
  for (const m of cards) {
    if (results.length >= maxItems) break;
    const block = m[1] || m[2] || '';
    const text = stripHtmlTags(block);
    if (text.length < 15) continue;
    const ext = extractIdentifiersAndHintsFromText(text, { excludeHosts: ['adminvietnam.vn'] });
    if (ext.identifiers.length === 0) continue;
    const hrefMatch = block.match(/href=["']([^"']+)["']/i);
    const link = hrefMatch ? new URL(hrefMatch[1], baseUrl).toString() : baseUrl;
    idx++;
    results.push({
      sourceKey: 'ADMINVIETNAM_VN',
      sourceExternalId: `adminvietnam:${hrefMatch ? hrefMatch[1].replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 90) : idx}`,
      sourceUrl: link,
      category: inferReportCategory(text, ext.identifiers),
      title: text.slice(0, 140),
      description: 'Lookup index citation from adminvietnam.vn. See the original source for full details.',
      status: 'APPROVED',
      sourceVerification: 'SOURCE_VERIFIED',
      identifiers: ext.identifiers,
    });
  }
  return results;
}

/**
 * Parse adminvietnam.vn JSON bootstrap payload (/api/content.php?action=bootstrap).
 */
export function parseAdminVietnamBootstrapJson(payload: any, maxItems: number): UpsertReportInput[] {
  const out: UpsertReportInput[] = [];
  const rawReports = Array.isArray(payload?.reports) ? payload.reports : [];
  const rawProfiles = Array.isArray(payload?.scamProfiles) ? payload.scamProfiles : [];
  const combined = [...rawReports, ...rawProfiles];

  for (const r of combined.slice(0, maxItems)) {
    if (!r || typeof r !== 'object') continue;
    const statusStr = String(r.status || 'approved').toLowerCase();
    if (statusStr === 'rejected' || statusStr === 'deleted') continue;
    const isVerified = statusStr === 'approved' || statusStr === 'published' || statusStr === 'verified';

    const identifiers: IncomingIdentifierInput[] = [];
    const stk = r.stk || r.bankAccount || r.accountNumber || '';
    const bank = r.nganHang || r.bankName || r.bank || '';
    const sdt = r.sdt || r.phone || '';
    const fb = r.idFb || r.facebook || r.fbLink || '';
    const zalo = r.zalo || '';
    const tele = r.telegram || '';
    const web = r.website || r.domain || '';

    if (stk && !/\*/.test(String(stk))) identifiers.push({ idType: 'BANK_ACCOUNT', value: String(stk), bankHint: bank ? String(bank) : null, isPrimary: true });
    if (sdt && !/\*/.test(String(sdt))) identifiers.push({ idType: 'PHONE', value: String(sdt) });
    if (fb) identifiers.push({ idType: 'FACEBOOK', value: String(fb) });
    if (zalo && !/\*/.test(String(zalo))) identifiers.push({ idType: 'ZALO', value: String(zalo) });
    if (tele) identifiers.push({ idType: 'TELEGRAM', value: String(tele) });
    if (web && String(web).toLowerCase() !== 'adminvietnam.vn') identifiers.push({ idType: 'WEBSITE', value: String(web) });

    const title = String(r.title || r.scammerName || r.accusedName || r.username || '').trim();
    const desc = String(r.content || r.description || r.reason || title).trim();
    if (identifiers.length === 0) {
      const ext = extractIdentifiersAndHintsFromText(`${title}\n${desc}`, { excludeHosts: ['adminvietnam.vn'] });
      identifiers.push(...ext.identifiers);
    }
    if (identifiers.length === 0) continue;

    const idSlug = String(r.id || r.code || r.slug || title.slice(0, 40));
    out.push({
      sourceKey: 'ADMINVIETNAM_VN',
      sourceExternalId: `adminvietnam:json_${idSlug}`,
      sourceUrl: r.code ? `https://adminvietnam.vn/scammer-detail?code=${encodeURIComponent(String(r.code))}` : 'https://adminvietnam.vn/scam-reports',
      category: inferReportCategory(`${title}\n${desc}`, identifiers),
      title: title.slice(0, 180) || `Alert from adminvietnam.vn (${idSlug})`,
      accusedName: String(r.accusedName || r.scammerName || r.ownerName || '').trim() || null,
      amountVnd: typeof r.money === 'number' ? r.money : parseVietnameseAmountVnd(String(r.amount || r.money || 0)),
      description: desc.slice(0, 2000) || 'Lookup index citation from adminvietnam.vn.',
      status: isVerified ? 'APPROVED' : 'PENDING',
      sourceVerification: isVerified ? 'SOURCE_VERIFIED' : 'SOURCE_UNVERIFIED',
      identifiers,
    });
  }
  return out;
}

/**
 * Parse checkscam.com.vn listing links (/ho-so/SC-* + legacy /canh-bao/* cards).
 */
export function parseCheckscamComVnHtml(baseUrl: string, html: string, maxItems: number): UpsertReportInput[] {
  const results: UpsertReportInput[] = [];
  const seen = new Set<string>();
  const cardMatches = html.matchAll(/<a[^>]+href=["'](\/(?:canh-bao|ho-so)\/[^"'#?]+)["'][^>]*>([\s\S]*?)<\/a>/gi);
  for (const m of cardMatches) {
    if (results.length >= maxItems) break;
    const path = m[1];
    if (seen.has(path)) continue;
    seen.add(path);
    const text = stripHtmlTags(m[2]);
    const ext = extractIdentifiersAndHintsFromText(text, { excludeHosts: ['checkscam.com.vn'] });
    if (ext.identifiers.length === 0 && ext.maskedHints.length === 0) continue;
    results.push({
      sourceKey: 'CHECKSCAM_COM_VN',
      sourceExternalId: `checkscam_com_vn:${path.replace(/^\/(?:canh-bao|ho-so)\//, '').slice(0, 120)}`,
      sourceUrl: new URL(path, baseUrl).toString(),
      category: inferReportCategory(text, ext.identifiers),
      title: text.slice(0, 160) || 'Alert from checkscam.com.vn',
      description: `Aggregated reference from checkscam.com.vn (${path}).`,
      status: 'APPROVED',
      sourceVerification: 'SOURCE_VERIFIED',
      identifiers: ext.identifiers,
      maskedHints: ext.maskedHints,
    });
  }
  return results;
}

export function extractCheckscamComVnCaseLinks(html: string, maxItems: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of html.matchAll(/href=["'](\/ho-so\/SC-[0-9A-Za-z_-]+|https?:\/\/checkscam\.com\.vn\/ho-so\/SC-[0-9A-Za-z_-]+)["']/gi)) {
    const full = m[1].startsWith('http') ? m[1] : `https://checkscam.com.vn${m[1]}`;
    if (!seen.has(full)) {
      seen.add(full);
      out.push(full);
      if (out.length >= maxItems) break;
    }
  }
  return out;
}

/**
 * Parse checkscam.com.vn /ho-so/SC-YYYY-NNNNNN detail page:
 * Strictly separates Verified (APPROVED + SOURCE_VERIFIED) vs Pending Review (PENDING + SOURCE_UNVERIFIED),
 * and splits unmasked identifiers vs masked hints (e.g. VPBank 901*****868).
 */
export function parseCheckscamComVnCaseDetailHtml(
  url: string,
  html: string,
  includePendingAsUnverified = true
): UpsertReportInput | null {
  const caseId = url.split('/').pop() || url;
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const title = stripHtmlTags(h1Match ? h1Match[1] : '').slice(0, 200);
  const cleanText = stripHtmlTags(html);
  const foldedClean = foldVietnameseAscii(cleanText);

  const isPendingUnverified =
    /ho so dang cho kiem duyet|ho so chua duoc kiem duyet|\bcho duyet\b|\bpending review\b/i.test(foldedClean) &&
    !/\bda kiem duyet\b[\s\S]{0,160}?(?:stk|so dien thoai|zalo|website|telegram|facebook|bi to|phone)/i.test(foldedClean);

  if (isPendingUnverified && !includePendingAsUnverified) {
    return null;
  }

  // Slice main case section to avoid footer/sidebar noise
  const mainStart = cleanText.indexOf(caseId);
  const mainSlice = mainStart >= 0 ? cleanText.slice(mainStart, mainStart + 3500) : cleanText.slice(0, 4500);
  const foldedSlice = foldVietnameseAscii(mainSlice);

  const ext = extractIdentifiersAndHintsFromText(`${title}\n${mainSlice}`, {
    excludeHosts: ['checkscam.com.vn'],
  });
  if (ext.identifiers.length === 0 && ext.maskedHints.length === 0) {
    return null;
  }

  const lossMatch = foldedSlice.match(/(?:thiet\s*hai|loss)\s*([0-9][0-9.,]*\s*(?:ty|trieu|tr|k|vnd|d)?)/i);
  const amountVnd = lossMatch ? parseVietnameseAmountVnd(lossMatch[1]) : ext.detectedAmountVnd;

  const formMatch = mainSlice.match(
    /(?:H\u00ecnh\s*th\u1ee9c|Hinh\s*thuc|Method)\s*([^\n]{3,80}?)(?:\s+(?:S\u1ea3n\s*ph\u1ea9m|San\s*pham|Product)|\s+(?:Thi\u1ec7t\s*h\u1ea1i|Thiet\s*hai|Loss))/i
  );
  const prodMatch = mainSlice.match(
    /(?:S\u1ea3n\s*ph\u1ea9m|San\s*pham|Product)\s*([^\n]{2,90}?)(?:\s+(?:Thi\u1ec7t\s*h\u1ea1i|Thiet\s*hai|Loss)|\s+(?:Ng\u00e0y\s*g\u1eedi|Ngay\s*gui|Date))/i
  );
  const summaryParts = [
    isPendingUnverified
      ? '[External source pending moderation - Unverified]'
      : '[Verified by checkscam.com.vn]',
    formMatch ? `Method: ${formMatch[1].trim()}.` : '',
    prodMatch ? `Product/Transaction: ${prodMatch[1].trim()}.` : '',
    ext.maskedHints.length > 0 ? `Recorded identifiers (partially masked): ${ext.maskedHints.map((h) => h.maskedDisplay).join(', ')}.` : '',
    `Original case reference: ${url}`,
  ]
    .filter(Boolean)
    .join(' ');

  return {
    sourceKey: 'CHECKSCAM_COM_VN',
    sourceExternalId: `checkscam_com_vn:${caseId}`,
    sourceUrl: url,
    category: inferReportCategory(`${title}\n${formMatch?.[1] || ''}`, ext.identifiers),
    title: title || `Case ${caseId} from checkscam.com.vn`,
    accusedName: ext.detectedAccusedName,
    amountVnd,
    description: summaryParts,
    status: isPendingUnverified ? 'PENDING' : 'APPROVED',
    sourceVerification: isPendingUnverified ? 'SOURCE_UNVERIFIED' : 'SOURCE_VERIFIED',
    identifiers: ext.identifiers,
    maskedHints: ext.maskedHints,
  };
}

/**
 * Core Connector Dispatcher (handles both 4 built-in sources and all dynamic custom sources!)
 */
export async function fetchFromSourceConnector(
  sourceKeyInput: ReportSourceKey,
  opts: {
    maxItems?: number;
    rateLimitMs?: number;
    cursor?: string | null;
    mode?: 'NORMAL' | 'BACKFILL';
    sourceRow?: any;
    fetchImpl?: FetchLike;
  } = {}
): Promise<ConnectorFetchResult> {
  const sourceKey = sanitizeSourceKey(sourceKeyInput, 'SCAMER_COMMUNITY');
  const maxItems = Math.max(1, Math.min(35, Number(opts.maxItems || 12)));
  const fetchImpl = opts.fetchImpl;
  const row = opts.sourceRow || null;
  const config: ConnectorConfig = parseConnectorConfig(row?.connector_config_json);

  const adapterType: SourceAdapterType =
    row?.adapter_type && ALLOWED_ADAPTER_TYPES.has(row.adapter_type)
      ? (row.adapter_type as SourceAdapterType)
      : sourceKey === 'ADMIN_VN'
        ? 'BUILTIN_ADMIN_VN'
        : sourceKey === 'ADMINVIETNAM_VN'
          ? 'BUILTIN_ADMINVIETNAM'
          : sourceKey === 'CHECKSCAM_COM_VN'
            ? 'BUILTIN_CHECKSCAM_COM_VN'
            : 'IMPORT_ONLY';

  if (
    sourceKey === 'CHECKSCAM_VN' ||
    sourceKey === 'SCAMER_COMMUNITY' ||
    sourceKey === 'OFFICIAL_IMPORT' ||
    adapterType === 'IMPORT_ONLY' ||
    row?.sync_mode === 'IMPORT_ONLY'
  ) {
    return {
      status: 'IMPORT_ONLY',
      items: [],
      message:
        sourceKey === 'CHECKSCAM_VN'
          ? 'checkscam.vn enforces Cloudflare WAF (HTTP 403) on automated bots. Use Smart Paste, CSV/JSON Import, or Partner API.'
          : `${sourceKey} operates in IMPORT_ONLY mode.`,
    };
  }

  const baseUrl = String(
    row?.base_url ||
      (sourceKey === 'ADMIN_VN'
        ? 'https://admin.vn'
        : sourceKey === 'ADMINVIETNAM_VN'
          ? 'https://adminvietnam.vn'
          : 'https://checkscam.com.vn')
  ).trim();

  if (!isSafeCrawlUrl(baseUrl)) {
    return { status: 'ERROR', items: [], message: `Blocked unsafe base URL: ${baseUrl}` };
  }

  const host = new URL(baseUrl).hostname.toLowerCase();

  try {
    // Mandatory Step 1: Respect robots.txt & Content Signals
    const robotsRes = await ssrfSafeFetchText(`https://${host}/robots.txt`, {
      allowedHosts: [host],
      fetchImpl,
      timeoutMs: 6000,
    }).catch(() => null);

    let robotsPolicy = null;
    if (robotsRes && robotsRes.ok && /text\/plain/i.test(robotsRes.contentType)) {
      robotsPolicy = parseRobotsTxt(robotsRes.bodyText);
    }

    // --- Adapter A: BUILTIN_ADMIN_VN (Dual-Track Page 1 + Historical Cursor 2..97) ---
    if (adapterType === 'BUILTIN_ADMIN_VN') {
      if (robotsPolicy && !isPathAllowedByRobots(robotsPolicy, '/scams')) {
        return { status: 'ROBOTS_DISALLOWED', items: [], message: '/scams disallowed by admin.vn/robots.txt' };
      }

      const rawCursor = Number(opts.cursor || row?.last_cursor || 2);
      const startCursor = opts.mode === 'BACKFILL' ? Math.max(1, rawCursor) : Math.max(2, rawCursor);
      const histPagesCount =
        opts.mode === 'BACKFILL'
          ? Math.max(2, Math.min(6, Number(config.maxBackfillPages || 4)))
          : Math.max(1, Math.min(3, Number(config.pagesPerRun || 2)));

      const pagesToVisit: number[] = opts.mode === 'BACKFILL' ? [] : [1];
      for (let i = 0; i < histPagesCount; i++) {
        const p = startCursor + i;
        if (p <= 97 && !pagesToVisit.includes(p)) pagesToVisit.push(p);
      }

      const detailUrls: string[] = [];
      let nextCursorNum = startCursor + histPagesCount;
      if (nextCursorNum > 97) nextCursorNum = 2;

      for (const pageNum of pagesToVisit) {
        if (detailUrls.length >= maxItems) break;
        const listUrl = pageNum === 1 ? 'https://admin.vn/scams' : `https://admin.vn/scams?page=${pageNum}`;
        const listRes = await ssrfSafeFetchText(listUrl, { allowedHosts: ['admin.vn'], fetchImpl, timeoutMs: 8500 });
        if (listRes.wafBlocked) return { status: 'WAF_BLOCKED', items: [], message: 'admin.vn returned HTTP 403 WAF.' };
        if (listRes.rateLimited) return { status: 'RATE_LIMITED', items: [], message: 'admin.vn returned HTTP 429.' };
        if (!listRes.ok) continue;

        const pageLinks = parseAdminVnListingLinks(listRes.bodyText, maxItems - detailUrls.length);
        if (pageNum > 1 && pageLinks.length === 0) {
          nextCursorNum = 2; // Reached end of historical pages -> wrap back to 2
          break;
        }
        for (const u of pageLinks) {
          if (!detailUrls.includes(u)) detailUrls.push(u);
        }
      }

      const items: UpsertReportInput[] = [];
      for (const detailUrl of detailUrls.slice(0, maxItems)) {
        const dRes = await ssrfSafeFetchText(detailUrl, { allowedHosts: ['admin.vn'], fetchImpl, timeoutMs: 8000 }).catch(() => null);
        if (!dRes) continue;
        if (dRes.wafBlocked) return { status: 'WAF_BLOCKED', items, nextCursor: String(nextCursorNum), message: 'Stopped early due to WAF.' };
        if (dRes.rateLimited) return { status: 'RATE_LIMITED', items, nextCursor: String(nextCursorNum), message: 'Stopped early due to HTTP 429.' };
        if (dRes.ok) {
          const parsed = parseAdminVnDetailHtml(detailUrl, dRes.bodyText);
          if (parsed) items.push(parsed);
        }
      }
      return { status: 'OK', items, nextCursor: String(nextCursorNum) };
    }

    // --- Adapter B: BUILTIN_ADMINVIETNAM (JSON Bootstrap API + HTML fallback) ---
    if (adapterType === 'BUILTIN_ADMINVIETNAM') {
      const apiPath = '/api/content.php';
      if (robotsPolicy && !isPathAllowedByRobots(robotsPolicy, apiPath)) {
        return { status: 'ROBOTS_DISALLOWED', items: [], message: `${apiPath} disallowed by adminvietnam.vn/robots.txt` };
      }
      const apiRes = await ssrfSafeFetchText('https://adminvietnam.vn/api/content.php?action=bootstrap', {
        allowedHosts: ['adminvietnam.vn'],
        fetchImpl,
        timeoutMs: 9000,
      });
      if (apiRes.wafBlocked) return { status: 'WAF_BLOCKED', items: [], message: 'adminvietnam.vn returned HTTP 403 WAF.' };
      if (apiRes.rateLimited) return { status: 'RATE_LIMITED', items: [], message: 'adminvietnam.vn returned HTTP 429.' };
      if (!apiRes.ok) return { status: 'ERROR', items: [], message: `adminvietnam.vn returned HTTP ${apiRes.status}` };

      try {
        const payload = JSON.parse(apiRes.bodyText);
        const items = parseAdminVietnamBootstrapJson(payload, maxItems);
        return {
          status: 'OK',
          items,
          message: items.length === 0 ? 'JSON API connected OK (currently 0 scam reports published on adminvietnam.vn).' : undefined,
        };
      } catch {
        // Fallback if mocked HTML response in tests
        const items = parseAdminVietnamHtml('https://adminvietnam.vn/scam-reports', apiRes.bodyText, maxItems);
        return { status: 'OK', items };
      }
    }

    // --- Adapter C: BUILTIN_CHECKSCAM_COM_VN (/canh-bao + /top-to-cao -> /ho-so/SC-*) ---
    if (adapterType === 'BUILTIN_CHECKSCAM_COM_VN') {
      if (robotsPolicy && !isPathAllowedByRobots(robotsPolicy, '/canh-bao')) {
        return { status: 'ROBOTS_DISALLOWED', items: [], message: '/canh-bao disallowed by checkscam.com.vn/robots.txt' };
      }

      const listRes = await ssrfSafeFetchText('https://checkscam.com.vn/canh-bao', {
        allowedHosts: ['checkscam.com.vn'],
        fetchImpl,
        timeoutMs: 9000,
      });
      if (listRes.wafBlocked) return { status: 'WAF_BLOCKED', items: [], message: 'checkscam.com.vn returned Cloudflare 403.' };
      if (listRes.rateLimited) return { status: 'RATE_LIMITED', items: [], message: 'checkscam.com.vn returned HTTP 429.' };
      if (!listRes.ok) return { status: 'ERROR', items: [], message: `checkscam.com.vn HTTP ${listRes.status}` };

      const caseUrls = extractCheckscamComVnCaseLinks(listRes.bodyText, maxItems);
      // Also check homepage for additional /ho-so/SC-* links if space remains
      if (caseUrls.length < maxItems) {
        const homeRes = await ssrfSafeFetchText('https://checkscam.com.vn/', {
          allowedHosts: ['checkscam.com.vn'],
          fetchImpl,
          timeoutMs: 8000,
        }).catch(() => null);
        if (homeRes?.ok) {
          for (const u of extractCheckscamComVnCaseLinks(homeRes.bodyText, maxItems)) {
            if (!caseUrls.includes(u) && caseUrls.length < maxItems) caseUrls.push(u);
          }
        }
      }

      const includePending = config.includePendingAsUnverified !== false;
      const items: UpsertReportInput[] = [];
      for (const cUrl of caseUrls.slice(0, Math.min(maxItems, 25))) {
        const uPath = new URL(cUrl).pathname;
        if (robotsPolicy && !isPathAllowedByRobots(robotsPolicy, uPath)) continue;
        if (!fetchImpl && items.length > 0) {
          await new Promise((r) => setTimeout(r, 450));
        }
        const dRes = await ssrfSafeFetchText(cUrl, { allowedHosts: ['checkscam.com.vn'], fetchImpl, timeoutMs: 8000 }).catch(() => null);
        if (!dRes) continue;
        if (dRes.wafBlocked) return { status: 'WAF_BLOCKED', items, message: 'Stopped early due to WAF on detail page.' };
        if (dRes.rateLimited) return { status: 'RATE_LIMITED', items, message: 'Stopped early due to HTTP 429.' };
        if (dRes.ok) {
          const parsed = parseCheckscamComVnCaseDetailHtml(cUrl, dRes.bodyText, includePending);
          if (parsed) items.push(parsed);
        }
      }

      // Fallback inline card parser if no /ho-so/SC-* links existed
      if (items.length === 0) {
        items.push(...parseCheckscamComVnHtml('https://checkscam.com.vn/canh-bao', listRes.bodyText, maxItems));
      }
      return { status: 'OK', items };
    }

    // --- Generic Custom Source Adapters (WP_REST_API | RSS_ATOM | SITEMAP_HTML | HTML_LIST_DETAIL | JSON_API) ---
    const listUrl = String(row?.list_url || baseUrl).trim();
    if (!isSafeCrawlUrl(listUrl.replace(/\{page\}/g, '1'), [host])) {
      return { status: 'ERROR', items: [], message: 'Unsafe or cross-host list_url blocked by SSRF guard.' };
    }
    const listPath = new URL(listUrl.replace(/\{page\}/g, '1')).pathname;
    if (robotsPolicy && !isPathAllowedByRobots(robotsPolicy, listPath)) {
      return { status: 'ROBOTS_DISALLOWED', items: [], message: `Path ${listPath} disallowed by ${host}/robots.txt.` };
    }

    const cursorPage = Math.max(1, Number(opts.cursor || row?.last_cursor || 1));

    if (adapterType === 'WP_REST_API') {
      return await fetchWpRestAdapter({ sourceKey, baseUrl, listUrl, config, maxItems, cursorPage, fetchImpl });
    }
    if (adapterType === 'RSS_ATOM') {
      return await fetchRssAtomAdapter({ sourceKey, baseUrl, listUrl, config, maxItems, fetchImpl });
    }
    if (adapterType === 'SITEMAP_HTML' || adapterType === 'HTML_LIST_DETAIL') {
      return await fetchHtmlOrSitemapAdapter({
        mode: adapterType,
        sourceKey,
        baseUrl,
        listUrl,
        config,
        maxItems,
        cursorPage,
        fetchImpl,
      });
    }
    if (adapterType === 'JSON_API') {
      return await fetchJsonApiAdapter({ sourceKey, baseUrl, listUrl, config, maxItems, cursorPage, fetchImpl });
    }

    return { status: 'IMPORT_ONLY', items: [], message: 'Unsupported adapter type.' };
  } catch (err: any) {
    return {
      status: 'ERROR',
      items: [],
      message: err?.message || 'Connector fetch error',
    };
  }
}

/**
 * Sync External Trusted GDVs (admin.vn/trusted & adminvietnam.vn/api/gdv.php?action=list)
 * Strictly tagged as origin_type = 'EXTERNAL_SOURCE' so they never mix with Internal Insurance Fund!
 */
export async function syncExternalGdvsFromSource(
  env: ScamerEnv,
  sourceKeyInput: string,
  actor: { actorId?: string; actorName: string; clientIp?: string },
  fetchImpl?: FetchLike
): Promise<{ ok: boolean; synced: number; message?: string }> {
  const sourceKey = sanitizeSourceKey(sourceKeyInput);
  let synced = 0;

  if (sourceKey === 'ADMINVIETNAM_VN') {
    const res = await ssrfSafeFetchText('https://adminvietnam.vn/api/gdv.php?action=list', {
      allowedHosts: ['adminvietnam.vn'],
      fetchImpl,
      timeoutMs: 8500,
    });
    if (!res.ok) return { ok: false, synced: 0, message: `HTTP ${res.status}` };
    const data = JSON.parse(res.bodyText);
    const cards = Array.isArray(data?.cards) ? data.cards : [];

    for (const c of cards.slice(0, 25)) {
      const name = String(c.username || c.name || '').trim();
      if (!name) continue;
      const gdvCode = `AVN-${String(c.gdvId || c.id || randomHex(3)).toUpperCase()}`;
      const existing = await env.DB.prepare('SELECT id FROM scamer_trusted_admins WHERE gdv_code = ?')
        .bind(gdvCode)
        .first<{ id: string }>();

      const ids: Array<{ idType?: any; value: string; bankHint?: string | null; isPrimary?: boolean }> = [];
      if (c.sdt && !/\*/.test(String(c.sdt))) ids.push({ idType: 'PHONE', value: String(c.sdt), isPrimary: true });
      if (c.idFb) ids.push({ idType: 'FACEBOOK', value: String(c.idFb) });
      if (c.telegram) ids.push({ idType: 'TELEGRAM', value: String(c.telegram) });
      if (Array.isArray(c.bankAccounts)) {
        for (const b of c.bankAccounts) {
          if (b?.accountNumber || b?.stk) {
            ids.push({ idType: 'BANK_ACCOUNT', value: String(b.accountNumber || b.stk), bankHint: b.bankName || b.bank || null });
          }
        }
      }
      if (ids.length === 0) continue;

      const fund = Math.max(0, Math.round(Number(c.money || 0)));
      await upsertTrustedAdmin(
        env,
        {
          id: existing?.id,
          gdvCode,
          displayName: name,
          avatarUrl: c.avatar || c.serviceImage || null,
          serviceCategory: /free fire|game|lien quan/i.test(foldVietnameseAscii(String(c.dichVu || ''))) ? 'GAME_ACCOUNT' : 'MULTI_SERVICE',
          tier: fund >= 10_000_000 ? 'DIAMOND' : fund >= 3_000_000 ? 'GOLD' : 'SILVER',
          insuranceFundVnd: fund,
          bioVi: `Verified escrow profile synced from adminvietnam.vn (${c.dichVu || 'Multi-service'}). Insurance fund held at origin source.`,
          bioEn: `Verified escrow profile synced from adminvietnam.vn (${c.dichVu || 'Multi-service'}). Insurance fund held at origin source.`,
          sourceKey: 'ADMINVIETNAM_VN',
          sourceUrl: c.code ? `https://adminvietnam.vn/profile?code=${encodeURIComponent(String(c.code))}` : 'https://adminvietnam.vn/gdv',
          originType: 'EXTERNAL_SOURCE',
          status: 'ACTIVE',
          identifiers: ids,
        },
        actor
      );
      synced++;
    }
    return { ok: true, synced };
  }

  if (sourceKey === 'ADMIN_VN') {
    const res = await ssrfSafeFetchText('https://admin.vn/trusted', {
      allowedHosts: ['admin.vn'],
      fetchImpl,
      timeoutMs: 8500,
    });
    if (!res.ok) return { ok: false, synced: 0, message: `HTTP ${res.status}` };

    const profileLinks = [
      ...new Set(
        [...res.bodyText.matchAll(/href=["'](https?:\/\/admin\.vn\/trusted\/[^"']+\.html|\/trusted\/[^"']+\.html)["']/gi)].map((m) =>
          m[1].startsWith('http') ? m[1] : `https://admin.vn${m[1]}`
        )
      ),
    ].slice(0, 10);

    for (const pUrl of profileLinks) {
      const dRes = await ssrfSafeFetchText(pUrl, { allowedHosts: ['admin.vn'], fetchImpl, timeoutMs: 8000 }).catch(() => null);
      if (!dRes?.ok) continue;
      const h1 = stripHtmlTags((dRes.bodyText.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || '');
      const clean = stripHtmlTags(dRes.bodyText);
      const ext = extractIdentifiersAndHintsFromText(clean, { excludeHosts: ['admin.vn'] });
      if (!h1 || ext.identifiers.length === 0) continue;

      const slugTail = (pUrl.split('/').pop() || '').replace(/\.html$/i, '').slice(-8).toUpperCase();
      const gdvCode = `ADV-${slugTail || randomHex(3).toUpperCase()}`;
      const existing = await env.DB.prepare('SELECT id FROM scamer_trusted_admins WHERE gdv_code = ?')
        .bind(gdvCode)
        .first<{ id: string }>();

      const fundMatch = foldVietnameseAscii(clean).match(
        /(?:quy\s*bao\s*hiem|so\s*tien\s*bao\s*hiem|insurance\s*fund)\s*[:\-]?\s*([0-9][0-9.,]*\s*(?:trieu|tr|vnd|d)?)/i
      );
      const fund = fundMatch ? parseVietnameseAmountVnd(fundMatch[1]) : 0;

      await upsertTrustedAdmin(
        env,
        {
          id: existing?.id,
          gdvCode,
          displayName: h1.slice(0, 100),
          serviceCategory: 'MULTI_SERVICE',
          tier: fund >= 10_000_000 ? 'DIAMOND' : fund >= 3_000_000 ? 'GOLD' : 'SILVER',
          insuranceFundVnd: fund,
          bioVi: 'Verified escrow profile synced from admin.vn. Insurance fund held at origin source.',
          bioEn: 'Verified escrow profile synced from admin.vn. Insurance fund held at origin source.',
          sourceKey: 'ADMIN_VN',
          sourceUrl: pUrl,
          originType: 'EXTERNAL_SOURCE',
          status: 'ACTIVE',
          identifiers: ext.identifiers.slice(0, 6),
        },
        actor
      );
      synced++;
    }
    return { ok: true, synced };
  }

  return { ok: false, synced: 0, message: 'GDV_SYNC_NOT_SUPPORTED_FOR_SOURCE' };
}

/**
 * Sync External Warning / Handbook Articles strictly as DRAFT in Warnings CMS!
 */
export async function syncExternalDraftWarnings(
  env: ScamerEnv,
  sourceKeyInput: string,
  fetchImpl?: FetchLike
): Promise<{ ok: boolean; drafted: number; message?: string }> {
  const sourceKey = sanitizeSourceKey(sourceKeyInput);
  let drafted = 0;

  const insertDraft = async (titleVi: string, summaryVi: string, contentVi: string, sourceUrl: string) => {
    const existing = await env.DB.prepare('SELECT id FROM scamer_warnings WHERE source_url = ?')
      .bind(sourceUrl)
      .first<{ id: string }>();
    if (existing) return false;
    const id = `warn_${randomHex(10)}`;
    const slug = `${slugifyVietnamese(titleVi, 52)}-${randomHex(3)}`;
    await env.DB.prepare(
      `INSERT INTO scamer_warnings (
         id, slug, category, title_vi, title_en, summary_vi, summary_en,
         content_vi, content_en, source_key, source_url, is_pinned_banner, status,
         published_at, created_at, updated_at
       ) VALUES (?, ?, 'GUIDE', ?, ?, ?, ?, ?, ?, ?, ?, 0, 'DRAFT', datetime('now'), datetime('now'), datetime('now'))`
    )
      .bind(
        id,
        slug,
        titleVi.slice(0, 200),
        `[Draft from ${sourceKey}] ${titleVi.slice(0, 170)}`,
        summaryVi.slice(0, 450),
        `Synced draft reference from ${sourceUrl}`,
        `${contentVi.slice(0, 6000)}\n\nOriginal reference: ${sourceUrl}`,
        `${contentVi.slice(0, 6000)}\n\nOriginal reference: ${sourceUrl}`,
        sourceKey,
        sourceUrl
      )
      .run();
    return true;
  };

  if (sourceKey === 'CHECKSCAM_COM_VN') {
    const sm = await ssrfSafeFetchText('https://checkscam.com.vn/sitemap.xml', {
      allowedHosts: ['checkscam.com.vn'],
      fetchImpl,
      timeoutMs: 8000,
    });
    if (!sm.ok) return { ok: false, drafted: 0, message: `HTTP ${sm.status}` };
    const guideUrls = [...sm.bodyText.matchAll(/<loc>\s*(https:\/\/checkscam\.com\.vn\/cam-nang\/[^<\s]+)\s*<\/loc>/gi)]
      .map((m) => m[1])
      .slice(0, 15);

    for (const gUrl of guideUrls) {
      if (!fetchImpl && drafted > 0) {
        await new Promise((r) => setTimeout(r, 450));
      }
      const gRes = await ssrfSafeFetchText(gUrl, { allowedHosts: ['checkscam.com.vn'], fetchImpl, timeoutMs: 8000 }).catch(() => null);
      if (!gRes?.ok) continue;
      const h1 = stripHtmlTags((gRes.bodyText.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || '');
      const metaDesc = (gRes.bodyText.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) || [])[1] || h1;
      const bodyClean = stripHtmlTags(gRes.bodyText).slice(0, 4000);
      if (h1 && (await insertDraft(h1, stripHtmlTags(metaDesc), bodyClean, gUrl))) drafted++;
    }
    return { ok: true, drafted };
  }

  if (sourceKey === 'ADMIN_VN') {
    const [newsRes, postRes] = await Promise.all([
      ssrfSafeFetchText('https://admin.vn/news/canh-bao-lua-dao', {
        allowedHosts: ['admin.vn'],
        fetchImpl,
        timeoutMs: 8000,
      }).catch(() => null),
      ssrfSafeFetchText('https://admin.vn/posts/to-cao-scam', {
        allowedHosts: ['admin.vn'],
        fetchImpl,
        timeoutMs: 8000,
      }).catch(() => null),
    ]);
    const combinedHtml = `${newsRes?.ok ? newsRes.bodyText : ''}\n${postRes?.ok ? postRes.bodyText : ''}`;
    if (!combinedHtml.trim()) return { ok: false, drafted: 0, message: 'HTTP_FETCH_FAILED' };

    const postUrls = [
      ...new Set(
        [
          ...combinedHtml.matchAll(
            /href=["'](https?:\/\/admin\.vn\/(?:news|post)\/[^"']+\.html|\/(?:news|post)\/[^"']+\.html)["']/gi
          ),
        ].map((m) => (m[1].startsWith('http') ? m[1] : `https://admin.vn${m[1]}`))
      ),
    ].slice(0, 15);
    for (const pUrl of postUrls) {
      const pRes = await ssrfSafeFetchText(pUrl, { allowedHosts: ['admin.vn'], fetchImpl, timeoutMs: 8000 }).catch(() => null);
      if (!pRes?.ok) continue;
      const h1 = stripHtmlTags((pRes.bodyText.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || '');
      const bodyClean = stripHtmlTags(pRes.bodyText).slice(0, 4000);
      if (h1 && (await insertDraft(h1, bodyClean.slice(0, 260), bodyClean, pUrl))) drafted++;
    }
    return { ok: true, drafted };
  }

  if (sourceKey === 'ADMINVIETNAM_VN') {
    const res = await ssrfSafeFetchText('https://adminvietnam.vn/api/content.php?action=bootstrap', {
      allowedHosts: ['adminvietnam.vn'],
      fetchImpl,
      timeoutMs: 8000,
    });
    if (!res.ok) return { ok: false, drafted: 0, message: `HTTP ${res.status}` };
    try {
      const data = JSON.parse(res.bodyText);
      const articles = Array.isArray(data?.articles) ? data.articles : [];
      for (const a of articles.slice(0, 12)) {
        const title = String(a?.title || '').trim();
        const summary = String(a?.summary || a?.excerpt || title).trim();
        const content = stripHtmlTags(String(a?.content || a?.body || summary));
        const aUrl = a?.slug
          ? `https://adminvietnam.vn/article?slug=${encodeURIComponent(String(a.slug))}`
          : `https://adminvietnam.vn/#article-${encodeURIComponent(String(a?.id || '1'))}`;
        if (title && (await insertDraft(title, summary, content || summary, aUrl))) drafted++;
      }
      return { ok: true, drafted };
    } catch {
      return { ok: false, drafted: 0, message: 'INVALID_JSON' };
    }
  }

  return { ok: false, drafted: 0, message: 'WARNINGS_SYNC_NOT_SUPPORTED' };
}

/**
 * Polite Availability Probe for WAF-gated sources (e.g. checkscam.vn)
 */
export async function probeSourceAvailability(
  env: ScamerEnv,
  sourceKeyInput: string,
  fetchImpl?: FetchLike
) {
  const sourceKey = sanitizeSourceKey(sourceKeyInput);
  const row = await env.DB.prepare('SELECT * FROM scamer_sources WHERE source_key = ?').bind(sourceKey).first<any>();
  if (!row) return { ok: false, error: 'SOURCE_NOT_FOUND' };

  const host = new URL(row.base_url).hostname.toLowerCase();
  const res = await ssrfSafeFetchText(`https://${host}/robots.txt`, {
    allowedHosts: [host],
    fetchImpl,
    timeoutMs: 7000,
  }).catch((e) => ({ ok: false, status: 0, wafBlocked: false, rateLimited: false, bodyText: String(e?.message || ''), contentType: '' }));

  const openPublic = Boolean(res.ok && !res.wafBlocked && !res.rateLimited);
  const statusLabel = res.wafBlocked ? 'WAF_BLOCKED' : res.rateLimited ? 'RATE_LIMITED' : openPublic ? 'PUBLIC_ACCESSIBLE' : 'UNREACHABLE';

  await env.DB.prepare(
    `UPDATE scamer_sources SET last_error = ?, updated_at = datetime('now') WHERE source_key = ?`
  )
    .bind(
      openPublic
        ? 'Checked OK: Public robots.txt accessible without WAF challenge.'
        : `Checked (${statusLabel}, HTTP ${res.status}): Upstream WAF/protection active — keep IMPORT_ONLY / Smart Paste.`,
      sourceKey
    )
    .run();

  return {
    ok: true,
    source_key: sourceKey,
    probe_status: statusLabel,
    http_status: res.status,
    open_public: openPublic,
  };
}

/**
 * Preview a Draft Source Configuration in Admin Modal (0 DB mutations!)
 */
export async function previewDraftSourceConfig(
  draft: {
    sourceKey?: string;
    baseUrl: string;
    listUrl?: string;
    adapterType: SourceAdapterType;
    config?: ConnectorConfig;
  },
  fetchImpl?: FetchLike
) {
  const tempKey = sanitizeSourceKey(draft.sourceKey || 'DRAFT_PREVIEW', 'DRAFT_PREVIEW');
  const mockRow = {
    source_key: tempKey,
    base_url: draft.baseUrl,
    list_url: draft.listUrl || draft.baseUrl,
    adapter_type: draft.adapterType,
    sync_mode: draft.adapterType === 'IMPORT_ONLY' ? 'IMPORT_ONLY' : 'AUTO_HTML',
    connector_config_json: JSON.stringify(draft.config || {}),
    last_cursor: '1',
  };

  const fetched = await fetchFromSourceConnector(tempKey, {
    maxItems: 3,
    sourceRow: mockRow,
    fetchImpl,
  });

  return {
    ok: fetched.status === 'OK',
    status: fetched.status,
    message: fetched.message || null,
    count: fetched.items.length,
    samples: fetched.items.slice(0, 3).map((item) => ({
      title: item.title,
      accusedName: item.accusedName || null,
      amountVnd: item.amountVnd || 0,
      status: item.status,
      sourceVerification: item.sourceVerification,
      sourceUrl: item.sourceUrl,
      identifiers: item.identifiers,
      maskedHints: item.maskedHints || [],
    })),
  };
}

/**
 * Create or Update Dynamic Source in scamer_sources
 */
export async function upsertCrawlSource(
  env: ScamerEnv,
  input: {
    isCreate?: boolean;
    sourceKey: string;
    displayName: string;
    displayNameEn?: string;
    baseUrl: string;
    listUrl?: string;
    adapterType: string;
    enabled?: boolean;
    rateLimitMs?: number;
    maxItemsPerRun?: number;
    resetCursor?: boolean;
    notes?: string;
    config?: ConnectorConfig;
  },
  actor: { actorId?: string; actorName: string; clientIp?: string }
) {
  const sourceKey = String(input.sourceKey || '').trim().toUpperCase();
  if (!isValidSourceKey(sourceKey)) {
    return { ok: false, error: 'INVALID_SOURCE_KEY' };
  }

  const baseUrlRaw = String(input.baseUrl || '').trim();
  const normalizedBase = baseUrlRaw.startsWith('http') ? baseUrlRaw : `https://${baseUrlRaw}`;
  if (!isSafeCrawlUrl(normalizedBase)) {
    return { ok: false, error: 'UNSAFE_OR_INVALID_BASE_URL' };
  }

  const host = new URL(normalizedBase).hostname.toLowerCase();
  const listUrl = String(input.listUrl || normalizedBase).trim();
  if (!isSafeCrawlUrl(listUrl.replace(/\{page\}/g, '1'), [host])) {
    return { ok: false, error: 'LIST_URL_MUST_MATCH_BASE_HOST_HTTPS' };
  }

  // Hard guard: CHECKSCAM_VN stays IMPORT_ONLY unless owner explicitly imports
  const requestedAdapter = ALLOWED_ADAPTER_TYPES.has(input.adapterType)
    ? (input.adapterType as SourceAdapterType)
    : 'HTML_LIST_DETAIL';
  const finalAdapter: SourceAdapterType = sourceKey === 'CHECKSCAM_VN' ? 'IMPORT_ONLY' : requestedAdapter;
  const syncMode =
    finalAdapter === 'IMPORT_ONLY'
      ? 'IMPORT_ONLY'
      : finalAdapter === 'SITEMAP_HTML' || finalAdapter === 'BUILTIN_CHECKSCAM_COM_VN'
        ? 'AUTO_SITEMAP'
        : finalAdapter === 'JSON_API' || finalAdapter === 'WP_REST_API' || finalAdapter === 'BUILTIN_ADMINVIETNAM'
          ? 'AUTO_JSON'
          : 'AUTO_HTML';

  const displayName = String(input.displayName || host).trim().slice(0, 90);
  const displayNameEn = String(input.displayNameEn || displayName).trim().slice(0, 90);
  const enabled = input.enabled !== false ? 1 : 0;
  const rateLimitMs = Math.max(1000, Math.min(30_000, Number(input.rateLimitMs || 2000)));
  const maxItems = Math.max(1, Math.min(35, Number(input.maxItemsPerRun || 15)));
  const configJson = JSON.stringify({
    defaultStatus: input.config?.defaultStatus === 'APPROVED' ? 'APPROVED' : 'PENDING',
    pagesPerRun: Math.max(1, Math.min(5, Number(input.config?.pagesPerRun || 2))),
    maxBackfillPages: Math.max(2, Math.min(8, Number(input.config?.maxBackfillPages || 4))),
    detailUrlPattern: input.config?.detailUrlPattern || '',
    itemsPath: input.config?.itemsPath || '',
    fieldMappings: input.config?.fieldMappings || {},
    syncGdvEnabled: Boolean(input.config?.syncGdvEnabled),
    syncWarningsDraft: Boolean(input.config?.syncWarningsDraft),
    includePendingAsUnverified: input.config?.includePendingAsUnverified !== false,
  });

  const existing = await env.DB.prepare('SELECT * FROM scamer_sources WHERE source_key = ?')
    .bind(sourceKey)
    .first<any>();

  if (input.isCreate && existing && Number(existing.is_archived) === 0) {
    return { ok: false, error: 'SOURCE_KEY_ALREADY_EXISTS' };
  }

  if (existing) {
    await env.DB.prepare(
      `UPDATE scamer_sources
       SET display_name = ?, display_name_en = ?, base_url = ?, list_url = ?,
           adapter_type = ?, sync_mode = ?, connector_config_json = ?,
           enabled = ?, rate_limit_ms = ?, max_items_per_run = ?,
           last_cursor = CASE WHEN ? = 1 THEN NULL ELSE last_cursor END,
           notes = ?, is_archived = 0, updated_at = datetime('now')
       WHERE source_key = ?`
    )
      .bind(
        displayName,
        displayNameEn,
        normalizedBase,
        listUrl,
        finalAdapter,
        syncMode,
        configJson,
        enabled,
        rateLimitMs,
        maxItems,
        input.resetCursor ? 1 : 0,
        input.notes ? String(input.notes).slice(0, 300) : existing.notes,
        sourceKey
      )
      .run();
  } else {
    await env.DB.prepare(
      `INSERT INTO scamer_sources (
         source_key, display_name, display_name_en, base_url, list_url,
         adapter_type, sync_mode, connector_config_json, enabled,
         rate_limit_ms, max_items_per_run, is_builtin, is_archived, notes, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, datetime('now'))`
    )
      .bind(
        sourceKey,
        displayName,
        displayNameEn,
        normalizedBase,
        listUrl,
        finalAdapter,
        syncMode,
        configJson,
        enabled,
        rateLimitMs,
        maxItems,
        input.notes ? String(input.notes).slice(0, 300) : null
      )
      .run();
  }

  await writeAuditLog(env.DB, {
    actorId: actor.actorId,
    actorName: actor.actorName,
    action: existing ? 'SOURCE_UPDATED' : 'SOURCE_CREATED',
    entityType: 'source',
    entityId: sourceKey,
    details: { adapter_type: finalAdapter, base_url: normalizedBase, list_url: listUrl, enabled: Boolean(enabled) },
    clientIp: actor.clientIp,
  });

  return { ok: true, source_key: sourceKey, adapter_type: finalAdapter };
}

/**
 * Delete or Soft-Archive a Custom Crawl Source (2 Modes from /grill-me Decision #6)
 * - purgeReports = false (default): Soft-archives source (stops crawling, preserves approved reports & bilingual label)
 * - purgeReports = true: Purges all reports, masked hints, links of this source & recomputes affected identifier scores!
 */
export async function deleteCustomSource(
  env: ScamerEnv,
  sourceKeyInput: string,
  purgeReports: boolean,
  actor: { actorId?: string; actorName: string; clientIp?: string }
) {
  const sourceKey = sanitizeSourceKey(sourceKeyInput, '');
  const existing = await env.DB.prepare('SELECT * FROM scamer_sources WHERE source_key = ?')
    .bind(sourceKey)
    .first<any>();
  if (!existing) return { ok: false, error: 'SOURCE_NOT_FOUND' };
  if (Number(existing.is_builtin) === 1) {
    return { ok: false, error: 'CANNOT_DELETE_BUILTIN_SOURCE' };
  }

  let purgedReportsCount = 0;
  let recomputedIdentifiersCount = 0;

  if (purgeReports) {
    const affectedIds = await env.DB.prepare(
      `SELECT DISTINCT ri.identifier_id
       FROM scamer_report_identifiers ri
       INNER JOIN scamer_reports r ON r.id = ri.report_id
       WHERE r.source_key = ?`
    )
      .bind(sourceKey)
      .all<{ identifier_id: string }>();

    await env.DB.prepare('DELETE FROM scamer_masked_hints WHERE source_key = ?').bind(sourceKey).run();
    await env.DB.prepare(
      'DELETE FROM scamer_evidence_images WHERE report_id IN (SELECT id FROM scamer_reports WHERE source_key = ?)'
    )
      .bind(sourceKey)
      .run();
    await env.DB.prepare(
      'DELETE FROM scamer_report_identifiers WHERE report_id IN (SELECT id FROM scamer_reports WHERE source_key = ?)'
    )
      .bind(sourceKey)
      .run();
    const delRep = await env.DB.prepare('DELETE FROM scamer_reports WHERE source_key = ?').bind(sourceKey).run();
    purgedReportsCount = Number(delRep.meta?.changes || 0);

    for (const row of affectedIds.results || []) {
      await recomputeIdentifierMetrics(env.DB, row.identifier_id);
      recomputedIdentifiersCount++;
    }
    // Clean up orphan identifiers with zero linked reports remaining
    await env.DB.prepare(
      'DELETE FROM scamer_identifiers WHERE id NOT IN (SELECT DISTINCT identifier_id FROM scamer_report_identifiers)'
    ).run();

    await env.DB.prepare('DELETE FROM scamer_sources WHERE source_key = ?').bind(sourceKey).run();
  } else {
    // Keep approved reports & source display label intact; mark source archived & disabled
    const countRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM scamer_reports WHERE source_key = ?')
      .bind(sourceKey)
      .first<{ cnt: number }>();
    if (Number(countRow?.cnt || 0) === 0) {
      await env.DB.prepare('DELETE FROM scamer_sources WHERE source_key = ?').bind(sourceKey).run();
    } else {
      await env.DB.prepare(
        `UPDATE scamer_sources SET is_archived = 1, enabled = 0, last_status = 'ARCHIVED', updated_at = datetime('now') WHERE source_key = ?`
      )
        .bind(sourceKey)
        .run();
    }
  }

  await writeAuditLog(env.DB, {
    actorId: actor.actorId,
    actorName: actor.actorName,
    action: purgeReports ? 'SOURCE_DELETED_WITH_PURGE' : 'SOURCE_ARCHIVED_KEEP_REPORTS',
    entityType: 'source',
    entityId: sourceKey,
    details: { purge_reports: purgeReports, purged_reports_count: purgedReportsCount, recomputed_identifiers: recomputedIdentifiersCount },
    snapshot: existing,
    clientIp: actor.clientIp,
  });

  return {
    ok: true,
    source_key: sourceKey,
    mode: purgeReports ? 'PURGED' : 'ARCHIVED_KEPT_REPORTS',
    purged_reports: purgedReportsCount,
    recomputed_identifiers: recomputedIdentifiersCount,
  };
}

export async function runSourceSync(
  env: ScamerEnv,
  sourceKeyInput: ReportSourceKey,
  opts: {
    triggerType: 'CRON' | 'ADMIN_MANUAL';
    actorName: string;
    dryRun?: boolean;
    mode?: 'NORMAL' | 'BACKFILL';
    cursorOverride?: string;
    maxItemsOverride?: number;
    fetchImpl?: FetchLike;
  }
) {
  const sourceKey = sanitizeSourceKey(sourceKeyInput);
  const sourceRow = await env.DB.prepare('SELECT * FROM scamer_sources WHERE source_key = ? AND is_archived = 0')
    .bind(sourceKey)
    .first<any>();

  if (!sourceRow) {
    return { ok: false, status: 'ERROR', message: 'SOURCE_NOT_FOUND' };
  }

  if (sourceRow.sync_mode === 'IMPORT_ONLY' || sourceRow.adapter_type === 'IMPORT_ONLY' || sourceKey === 'CHECKSCAM_VN') {
    return {
      ok: true,
      status: 'IMPORT_ONLY',
      fetched: 0,
      inserted: 0,
      dedupMerged: 0,
      skipped: 0,
      message: `${sourceKey} operates in IMPORT_ONLY mode (WAF protected or manual/partner ingestion). Use Smart Paste or CSV/JSON Import.`,
    };
  }

  const runId = `run_${randomHex(10)}`;
  if (!opts.dryRun) {
    await env.DB.prepare(
      `INSERT INTO scamer_sync_runs (id, source_key, trigger_type, status, actor_name, started_at)
       VALUES (?, ?, ?, 'RUNNING', ?, datetime('now'))`
    )
      .bind(runId, sourceKey, opts.triggerType, opts.actorName)
      .run();
  }

  const maxItems =
    opts.maxItemsOverride !== undefined
      ? Math.max(1, Math.min(35, Number(opts.maxItemsOverride)))
      : opts.mode === 'BACKFILL'
        ? Math.min(35, Number(sourceRow.max_items_per_run || 15) * 2)
        : Number(sourceRow.max_items_per_run || 15);

  const fetched = await fetchFromSourceConnector(sourceKey, {
    maxItems,
    rateLimitMs: Number(sourceRow.rate_limit_ms || 2000),
    cursor: opts.cursorOverride !== undefined ? opts.cursorOverride : sourceRow.last_cursor,
    mode: opts.mode || 'NORMAL',
    sourceRow,
    fetchImpl: opts.fetchImpl,
  });

  let inserted = 0;
  let dedupMerged = 0;
  let skipped = 0;
  let verifiedCount = 0;
  let unverifiedQueueCount = 0;

  for (const item of fetched.items) {
    if (item.sourceVerification === 'SOURCE_UNVERIFIED' || item.status === 'PENDING') unverifiedQueueCount++;
    else verifiedCount++;

    if (!opts.dryRun) {
      try {
        const res = await upsertNormalizedReport(env, item);
        if (res.action === 'INSERTED') inserted++;
        else dedupMerged++;
      } catch {
        skipped++;
      }
    }
  }

  if (!opts.dryRun) {
    await env.DB.prepare(
      `UPDATE scamer_sync_runs
       SET status = ?, fetched_count = ?, inserted_count = ?, dedup_merged_count = ?, skipped_count = ?,
           error_summary = ?, finished_at = datetime('now')
       WHERE id = ?`
    )
      .bind(fetched.status, fetched.items.length, inserted, dedupMerged, skipped, fetched.message || null, runId)
      .run();

    await env.DB.prepare(
      `UPDATE scamer_sources
       SET last_status = ?,
           last_cursor = COALESCE(?, last_cursor),
           last_run_at = datetime('now'),
           last_success_at = CASE WHEN ? = 'OK' THEN datetime('now') ELSE last_success_at END,
           total_imported = COALESCE(total_imported, 0) + ?,
           last_error = ?,
           updated_at = datetime('now')
       WHERE source_key = ?`
    )
      .bind(
        fetched.status,
        fetched.nextCursor || null,
        fetched.status,
        inserted,
        fetched.status === 'OK' ? null : fetched.message || null,
        sourceKey
      )
      .run();
  }

  return {
    ok: fetched.status === 'OK',
    runId: opts.dryRun ? null : runId,
    dryRun: Boolean(opts.dryRun),
    status: fetched.status,
    fetched: fetched.items.length,
    inserted,
    dedupMerged,
    skipped,
    verifiedCount,
    unverifiedQueueCount,
    nextCursor: fetched.nextCursor || sourceRow.last_cursor || null,
    message: fetched.message || null,
    preview: opts.dryRun
      ? fetched.items.slice(0, 10).map((i) => ({
          title: i.title,
          status: i.status,
          sourceVerification: i.sourceVerification,
          amountVnd: i.amountVnd || 0,
          sourceUrl: i.sourceUrl,
          identifiers: i.identifiers,
          maskedHints: i.maskedHints || [],
        }))
      : undefined,
  };
}

export async function runAllEnabledConnectors(
  env: ScamerEnv,
  opts: { triggerType: 'CRON' | 'ADMIN_MANUAL'; actorName: string; fetchImpl?: FetchLike }
) {
  const rows = await env.DB.prepare(
    `SELECT source_key FROM scamer_sources
     WHERE enabled = 1 AND is_archived = 0 AND sync_mode != 'IMPORT_ONLY' AND adapter_type != 'IMPORT_ONLY'
     ORDER BY is_builtin DESC, source_key ASC`
  ).all<{ source_key: ReportSourceKey }>();

  const summary = [];
  for (const row of rows.results || []) {
    const res = await runSourceSync(env, row.source_key, opts);
    summary.push({ source_key: row.source_key, ...res });
  }
  return summary;
}
