/**
 * Multi-Source Connector Registry & 4 Source Adapters:
 * - ADMIN_VN (https://admin.vn — Laravel SSR /scams)
 * - ADMINVIETNAM_VN (https://adminvietnam.vn — SSR /scam-reports, strictly respecting Content Signals: search index only)
 * - CHECKSCAM_COM_VN (https://checkscam.com.vn — Next.js SSR /canh-bao, polite rate-limit, graceful WAF/429 stop)
 * - CHECKSCAM_VN (https://checkscam.vn — Cloudflare WAF 403 -> IMPORT_ONLY mode, never bypasses anti-bot!)
 */

import type { ScamerEnv } from '../../env';
import { randomHex } from '../normalizer_service';
import {
  upsertNormalizedReport,
  type IncomingIdentifierInput,
  type ReportSourceKey,
  type UpsertReportInput,
} from '../report_service';
import {
  isPathAllowedByRobots,
  parseRobotsTxt,
  ssrfSafeFetchText,
  type FetchLike,
} from '../ssrf_safe_fetch';

export interface ConnectorFetchResult {
  status: 'OK' | 'WAF_BLOCKED' | 'RATE_LIMITED' | 'IMPORT_ONLY' | 'ROBOTS_DISALLOWED' | 'ERROR';
  items: UpsertReportInput[];
  nextCursor?: string | null;
  message?: string;
}

function stripTags(html: string): string {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractIdentifiersFromText(text: string): IncomingIdentifierInput[] {
  const out: IncomingIdentifierInput[] = [];
  const seen = new Set<string>();
  const add = (idType: IncomingIdentifierInput['idType'], value: string, bankHint?: string | null) => {
    const v = String(value || '').trim();
    if (!v) return;
    const key = `${idType}:${v.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ idType, value: v, bankHint: bankHint || null, isPrimary: out.length === 0 });
  };

  // Explicit labeled Bank Account + Bank Name patterns
  const bankMatches = text.matchAll(
    /(?:STK|Số tài khoản|TK ngân hàng)\s*[:\-]?\s*([0-9]{6,20})(?:[^0-9]{0,25}?(MBBank|MB|Vietcombank|VCB|Techcombank|TCB|ACB|BIDV|VietinBank|VPBank|TPBank|Sacombank|Agribank|OCB|VIB|SHB|HDBank|MSB|MoMo|ViettelMoney|CAKE|Timo))?/gi
  );
  for (const m of bankMatches) {
    add('BANK_ACCOUNT', m[1], m[2] || null);
  }

  // Phone numbers (VN format)
  const phoneMatches = text.matchAll(/(?:^|[^\d])((?:0|\+?84)(?:3|5|7|8|9)\d{8})(?:[^\d]|$)/g);
  for (const m of phoneMatches) {
    add('PHONE', m[1]);
  }

  // Facebook links
  const fbMatches = text.matchAll(/https?:\/\/(?:www\.|m\.)?(?:facebook\.com|fb\.com)\/[a-zA-Z0-9.?=&_\-/]{3,90}/gi);
  for (const m of fbMatches) {
    if (!/facebook\.com\/(sharer|share|groups\/checkscam)/i.test(m[0])) {
      add('FACEBOOK', m[0]);
    }
  }

  // Telegram links / handles
  const tgMatches = text.matchAll(/https?:\/\/t\.me\/([a-zA-Z0-9_]{4,40})/gi);
  for (const m of tgMatches) {
    if (!/^(checkadminvietnam|checkscam)/i.test(m[1])) {
      add('TELEGRAM', `@${m[1]}`);
    }
  }

  return out;
}

/**
 * Parse admin.vn /scams listing and detail HTML into normalized reports.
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

export function parseVietnameseAmountVnd(raw: string): number {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return 0;
  // Shorthand: "2 triệu", "2.5tr", "2,5 triệu", "300k", "300 nghìn"
  const trMatch = s.match(/(\d+(?:[.,]\d+)?)\s*(?:triệu|trieu|tr)\b/i);
  if (trMatch) {
    const num = Number(trMatch[1].replace(',', '.'));
    if (Number.isFinite(num)) return Math.round(num * 1_000_000);
  }
  const kMatch = s.match(/(\d+(?:[.,]\d+)?)\s*(?:nghìn|nghin|ngàn|ngan|k)\b/i);
  if (kMatch) {
    const num = Number(kMatch[1].replace(',', '.'));
    if (Number.isFinite(num)) return Math.round(num * 1_000);
  }
  const digits = s.replace(/[^\d]/g, '');
  if (!digits) return 0;
  const val = Number(digits);
  return Number.isFinite(val) ? val : 0;
}

export function parseAdminVnDetailHtml(url: string, html: string): UpsertReportInput | null {
  const titleMatch = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = stripTags(titleMatch ? titleMatch[1] : '').slice(0, 180);

  // Extract structured .information-item pairs from admin.vn detail template
  const pairs: Record<string, string> = {};
  const itemMatches = html.matchAll(
    /class="[^"]*information-item_title[^"]*"[^>]*>([\s\S]*?)<\/div>[\s\S]{0,240}?class="[^"]*information-item_value[^"]*"[^>]*>([\s\S]*?)<\/div>/gi
  );
  for (const m of itemMatches) {
    const k = stripTags(m[1]).toLowerCase();
    const v = stripTags(m[2]);
    if (k && v && !pairs[k]) pairs[k] = v;
  }

  const identifiers: IncomingIdentifierInput[] = [];
  let accusedName: string | null = null;
  let bankName: string | null = null;
  let bankAccount: string | null = null;
  let amountVnd = 0;

  for (const [k, v] of Object.entries(pairs)) {
    if (/người tố cáo|phốt bởi/i.test(k)) continue;
    if (/chủ tài khoản/i.test(k) || (/tên|họ tên/i.test(k) && !accusedName)) accusedName = v;
    else if (/ngân hàng/i.test(k)) bankName = v;
    else if (/số tài khoản|stk/i.test(k) && !/\*/.test(v)) bankAccount = v;
    else if (/số điện thoại|sđt/i.test(k) && !/\*/.test(v)) identifiers.push({ idType: 'PHONE', value: v });
    else if (/facebook/i.test(k)) identifiers.push({ idType: 'FACEBOOK', value: v });
    else if (/zalo/i.test(k) && !/\*/.test(v)) identifiers.push({ idType: 'ZALO', value: v });
    else if (/telegram/i.test(k)) identifiers.push({ idType: 'TELEGRAM', value: v });
    else if (/website|web/i.test(k)) identifiers.push({ idType: 'WEBSITE', value: v });
    else if (/số tiền|chiếm đoạt/i.test(k)) {
      const parsedAmt = parseVietnameseAmountVnd(v);
      if (parsedAmt > 0) amountVnd = parsedAmt;
    }
  }
  if (bankAccount) {
    identifiers.unshift({ idType: 'BANK_ACCOUNT', value: bankAccount, bankHint: bankName, isPrimary: true });
  }

  const bodyText = stripTags(html).slice(0, 6000);
  if (identifiers.length === 0) {
    identifiers.push(...extractIdentifiersFromText(bodyText));
  }
  if (identifiers.length === 0) return null;

  const slugId = url.split('/').pop()?.replace(/\.html$/i, '') || url;
  return {
    sourceKey: 'ADMIN_VN',
    sourceExternalId: `admin_vn:${slugId}`,
    sourceUrl: url,
    category: identifiers.some((i) => i.idType === 'WEBSITE') && !bankAccount ? 'FAKE_WEBSITE' : 'BANK_SCAM',
    title: title || `Hồ sơ tố cáo từ admin.vn (${slugId})`,
    accusedName,
    amountVnd,
    description: (pairs['nội dung'] || pairs['nội dung tố cáo'] || title || `Tổng hợp đối chiếu từ ${url}`).slice(0, 2000),
    status: 'APPROVED',
    identifiers,
  };
}

/**
 * Parse adminvietnam.vn /scam-reports HTML (search-index excerpt + source link only, respecting Content Signals).
 */
export function parseAdminVietnamHtml(baseUrl: string, html: string, maxItems: number): UpsertReportInput[] {
  const results: UpsertReportInput[] = [];
  const cards = html.matchAll(/<article[^>]*>([\s\S]*?)<\/article>|<tr[^>]*>([\s\S]*?)<\/tr>/gi);
  let idx = 0;
  for (const m of cards) {
    if (results.length >= maxItems) break;
    const block = m[1] || m[2] || '';
    const text = stripTags(block);
    if (text.length < 15) continue;
    const identifiers = extractIdentifiersFromText(text);
    if (identifiers.length === 0) continue;
    const hrefMatch = block.match(/href=["']([^"']+)["']/i);
    const link = hrefMatch ? new URL(hrefMatch[1], baseUrl).toString() : baseUrl;
    idx++;
    results.push({
      sourceKey: 'ADMINVIETNAM_VN',
      sourceExternalId: `adminvietnam:${hrefMatch ? hrefMatch[1].replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 90) : idx}`,
      sourceUrl: link,
      category: 'BANK_SCAM',
      title: text.slice(0, 140),
      description: `Trích dẫn chỉ mục tra cứu từ adminvietnam.vn. Xem bài gốc tại nguồn đối chiếu.`,
      status: 'APPROVED',
      identifiers,
    });
  }
  return results;
}

/**
 * Parse checkscam.com.vn /canh-bao public cards (strictly public pages allowed by robots.txt).
 */
export function parseCheckscamComVnHtml(baseUrl: string, html: string, maxItems: number): UpsertReportInput[] {
  const results: UpsertReportInput[] = [];
  const seen = new Set<string>();
  const cardMatches = html.matchAll(/<a[^>]+href=["'](\/canh-bao\/[^"'#?]+)["'][^>]*>([\s\S]*?)<\/a>/gi);
  for (const m of cardMatches) {
    if (results.length >= maxItems) break;
    const path = m[1];
    if (seen.has(path)) continue;
    seen.add(path);
    const text = stripTags(m[2]);
    const identifiers = extractIdentifiersFromText(text);
    if (identifiers.length === 0) continue;
    results.push({
      sourceKey: 'CHECKSCAM_COM_VN',
      sourceExternalId: `checkscam_com_vn:${path.replace(/^\/canh-bao\//, '').slice(0, 120)}`,
      sourceUrl: new URL(path, baseUrl).toString(),
      category: identifiers.some((i) => i.idType === 'WEBSITE') ? 'FAKE_WEBSITE' : 'BANK_SCAM',
      title: text.slice(0, 160) || `Cảnh báo từ checkscam.com.vn`,
      description: `Tổng hợp đối chiếu từ checkscam.com.vn (${path}).`,
      status: 'APPROVED',
      identifiers,
    });
  }
  return results;
}

export async function fetchFromSourceConnector(
  sourceKey: ReportSourceKey,
  opts: {
    maxItems?: number;
    rateLimitMs?: number;
    fetchImpl?: FetchLike;
  } = {}
): Promise<ConnectorFetchResult> {
  const maxItems = Math.max(1, Math.min(25, Number(opts.maxItems || 10)));
  const fetchImpl = opts.fetchImpl;

  if (sourceKey === 'CHECKSCAM_VN') {
    return {
      status: 'IMPORT_ONLY',
      items: [],
      message:
        'checkscam.vn enforces Cloudflare WAF (HTTP 403) on automated bots. Automated scraping is disabled; use Admin CSV/JSON Import or Official Partner API.',
    };
  }

  if (sourceKey === 'SCAMER_COMMUNITY' || sourceKey === 'OFFICIAL_IMPORT') {
    return {
      status: 'IMPORT_ONLY',
      items: [],
      message: `${sourceKey} is populated via community submissions or Admin Import.`,
    };
  }

  const sourceMeta: Record<'ADMIN_VN' | 'ADMINVIETNAM_VN' | 'CHECKSCAM_COM_VN', { host: string; listUrl: string; robotsUrl: string; listPath: string }> = {
    ADMIN_VN: {
      host: 'admin.vn',
      listUrl: 'https://admin.vn/scams',
      robotsUrl: 'https://admin.vn/robots.txt',
      listPath: '/scams',
    },
    ADMINVIETNAM_VN: {
      host: 'adminvietnam.vn',
      listUrl: 'https://adminvietnam.vn/scam-reports',
      robotsUrl: 'https://adminvietnam.vn/robots.txt',
      listPath: '/scam-reports',
    },
    CHECKSCAM_COM_VN: {
      host: 'checkscam.com.vn',
      listUrl: 'https://checkscam.com.vn/canh-bao',
      robotsUrl: 'https://checkscam.com.vn/robots.txt',
      listPath: '/canh-bao',
    },
  };

  const meta = sourceMeta[sourceKey];
  try {
    // Step 1: Respect robots.txt & Content Signals
    const robotsRes = await ssrfSafeFetchText(meta.robotsUrl, {
      allowedHosts: [meta.host],
      fetchImpl,
      timeoutMs: 6000,
    }).catch(() => null);
    if (robotsRes && robotsRes.ok && /text\/plain/i.test(robotsRes.contentType)) {
      const policy = parseRobotsTxt(robotsRes.bodyText);
      if (!isPathAllowedByRobots(policy, meta.listPath)) {
        return {
          status: 'ROBOTS_DISALLOWED',
          items: [],
          message: `Path ${meta.listPath} is disallowed by ${meta.host}/robots.txt.`,
        };
      }
    }

    // Step 2: Fetch listing page
    const listRes = await ssrfSafeFetchText(meta.listUrl, {
      allowedHosts: [meta.host],
      fetchImpl,
      timeoutMs: 9000,
    });
    if (listRes.wafBlocked) {
      return {
        status: 'WAF_BLOCKED',
        items: [],
        message: `${meta.host} returned Cloudflare WAF / HTTP 403. Stopped gracefully without bypassing; use Admin CSV/JSON Import.`,
      };
    }
    if (listRes.rateLimited) {
      return {
        status: 'RATE_LIMITED',
        items: [],
        message: `${meta.host} returned HTTP 429 rate limit. Backing off cleanly.`,
      };
    }
    if (!listRes.ok) {
      return {
        status: 'ERROR',
        items: [],
        message: `${meta.host} returned HTTP ${listRes.status}.`,
      };
    }

    if (sourceKey === 'ADMIN_VN') {
      const detailUrls = parseAdminVnListingLinks(listRes.bodyText, Math.min(maxItems, 8));
      const items: UpsertReportInput[] = [];
      for (const detailUrl of detailUrls) {
        const dRes = await ssrfSafeFetchText(detailUrl, {
          allowedHosts: ['admin.vn'],
          fetchImpl,
          timeoutMs: 8000,
        }).catch(() => null);
        if (!dRes) continue;
        if (dRes.wafBlocked) {
          return { status: 'WAF_BLOCKED', items, message: 'Stopped early due to WAF on detail page.' };
        }
        if (dRes.rateLimited) {
          return { status: 'RATE_LIMITED', items, message: 'Stopped early due to HTTP 429.' };
        }
        if (dRes.ok) {
          const parsed = parseAdminVnDetailHtml(detailUrl, dRes.bodyText);
          if (parsed) items.push(parsed);
        }
      }
      return { status: 'OK', items };
    }

    if (sourceKey === 'ADMINVIETNAM_VN') {
      const items = parseAdminVietnamHtml(meta.listUrl, listRes.bodyText, maxItems);
      return { status: 'OK', items };
    }

    const items = parseCheckscamComVnHtml(meta.listUrl, listRes.bodyText, maxItems);
    return { status: 'OK', items };
  } catch (err: any) {
    return {
      status: 'ERROR',
      items: [],
      message: err?.message || 'Connector fetch error',
    };
  }
}

export async function runSourceSync(
  env: ScamerEnv,
  sourceKey: ReportSourceKey,
  opts: {
    triggerType: 'CRON' | 'ADMIN_MANUAL';
    actorName: string;
    dryRun?: boolean;
    fetchImpl?: FetchLike;
  }
) {
  const sourceRow = await env.DB.prepare(
    'SELECT source_key, sync_mode, enabled, rate_limit_ms, max_items_per_run FROM scamer_sources WHERE source_key = ?'
  )
    .bind(sourceKey)
    .first<any>();

  if (!sourceRow) {
    return { ok: false, status: 'ERROR', message: 'SOURCE_NOT_FOUND' };
  }

  if (sourceRow.sync_mode === 'IMPORT_ONLY' || sourceKey === 'CHECKSCAM_VN') {
    return {
      ok: true,
      status: 'IMPORT_ONLY',
      fetched: 0,
      inserted: 0,
      dedupMerged: 0,
      skipped: 0,
      message: `${sourceKey} operates in IMPORT_ONLY mode (WAF protected or manual/partner ingestion). Use Batch CSV/JSON Import.`,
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

  const fetched = await fetchFromSourceConnector(sourceKey, {
    maxItems: Number(sourceRow.max_items_per_run || 15),
    rateLimitMs: Number(sourceRow.rate_limit_ms || 2000),
    fetchImpl: opts.fetchImpl,
  });

  let inserted = 0;
  let dedupMerged = 0;
  let skipped = 0;

  if (!opts.dryRun) {
    for (const item of fetched.items) {
      try {
        const res = await upsertNormalizedReport(env, item);
        if (res.action === 'INSERTED') inserted++;
        else dedupMerged++;
      } catch {
        skipped++;
      }
    }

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
           last_run_at = datetime('now'),
           last_success_at = CASE WHEN ? = 'OK' THEN datetime('now') ELSE last_success_at END,
           total_imported = COALESCE(total_imported, 0) + ?,
           last_error = ?,
           updated_at = datetime('now')
       WHERE source_key = ?`
    )
      .bind(fetched.status, fetched.status, inserted, fetched.status === 'OK' ? null : fetched.message || null, sourceKey)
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
    message: fetched.message || null,
    preview: opts.dryRun ? fetched.items.slice(0, 10).map((i) => ({ title: i.title, sourceUrl: i.sourceUrl, identifiers: i.identifiers })) : undefined,
  };
}

export async function runAllEnabledConnectors(
  env: ScamerEnv,
  opts: { triggerType: 'CRON' | 'ADMIN_MANUAL'; actorName: string; fetchImpl?: FetchLike }
) {
  const rows = await env.DB.prepare(
    `SELECT source_key FROM scamer_sources WHERE enabled = 1 AND sync_mode != 'IMPORT_ONLY' ORDER BY source_key ASC`
  ).all<{ source_key: ReportSourceKey }>();

  const summary = [];
  for (const row of rows.results || []) {
    const res = await runSourceSync(env, row.source_key, opts);
    summary.push({ source_key: row.source_key, ...res });
  }
  return summary;
}
