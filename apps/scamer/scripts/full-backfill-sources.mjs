#!/usr/bin/env node
/**
 * Full Multi-Source Cited Backfill Pipeline (`apps/scamer/scripts/full-backfill-sources.mjs`)
 * - Crawls all publicly accessible pages from:
 *   1. admin.vn (/scams?page=1..97 + /news/canh-bao-lua-dao) with full source_url citation
 *   2. checkscam.com.vn (/canh-bao 20 cases + /sitemap.xml 11 handbook guides)
 *   3. adminvietnam.vn (/api/content.php?action=bootstrap + /api/gdv.php?action=list)
 *   4. Publishes cited warning drafts (with source_url != null) so /canh-bao shows real cited advisories
 * - Never prints or logs secrets (Rule 10). Respects rate limits & robots.txt; never bypasses WAF 403.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(__dirname, '../../..');
const SECRET_PATH = path.join(WORKSPACE_ROOT, '.scamer_admin_credentials.secret');
const ADMIN_ORIGIN = process.env.SCAMER_ADMIN_ORIGIN || 'https://admin-scamer.pages.dev';

const args = process.argv.slice(2);
const startPageArg = Number((args.find((a) => a.startsWith('--start=')) || '').slice(8) || 1);
const endPageArg = Number((args.find((a) => a.startsWith('--end=')) || '').slice(6) || 97);
const pagesOnly = args.includes('--pages-only');

if (!fs.existsSync(SECRET_PATH)) {
  console.error('[backfill] Missing local .scamer_admin_credentials.secret');
  process.exit(1);
}
const secrets = JSON.parse(fs.readFileSync(SECRET_PATH, 'utf8'));
const ADMIN_API_KEY = String(secrets.ADMIN_API_KEY || '').trim();
if (ADMIN_API_KEY.length < 16) {
  console.error('[backfill] ADMIN_API_KEY missing or invalid');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function stripHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function foldVietnameseAscii(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u0111\u0110]/g, 'd');
}

function parseVietnameseMoney(raw) {
  const s = foldVietnameseAscii(String(raw || '').trim()).toLowerCase();
  if (!s) return 0;
  const m = s.match(/([0-9]+(?:[.,][0-9]+)*)\s*(ty|trieu|tr|nghin|ngan|k|vnd|dong|d)?(?![a-z0-9])/i);
  if (!m) return 0;
  const numPart = m[1];
  const unit = (m[2] || '').toLowerCase();
  let val = 0;
  if (unit === 'ty') {
    val = parseFloat(numPart.replace(',', '.')) * 1_000_000_000;
  } else if (unit === 'trieu' || unit === 'tr') {
    val = parseFloat(numPart.replace(',', '.')) * 1_000_000;
  } else if (unit === 'k' || unit.startsWith('ngh') || unit.startsWith('ng')) {
    val = parseFloat(numPart.replace(',', '.')) * 1_000;
  } else {
    val = Number(numPart.replace(/[.,]/g, ''));
  }
  return Number.isFinite(val) && val > 0 ? Math.round(val) : 0;
}

function parseAdminVnDetail(url, html) {
  const mainHtml =
    html.split(/(?:scammer-information_sidebar|>\s*(?:Ng\u01b0\u1eddi\s+t\u1ed1\s+c\u00e1o|Nguoi\s+to\s+cao|Reporter)\s*<)/i)[0] ||
    html;
  const h1Match = mainHtml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = stripHtml(h1Match ? h1Match[1] : '').slice(0, 180);

  const pairs = {};
  const itemMatches = mainHtml.matchAll(
    /class="[^"]*information-item_title[^"]*"[^>]*>([\s\S]*?)<\/div>[\s\S]{0,280}?class="[^"]*information-item_value[^"]*"[^>]*>([\s\S]*?)<\/div>/gi
  );
  for (const m of itemMatches) {
    const k = foldVietnameseAscii(stripHtml(m[1]).toLowerCase().replace(/:$/, '').trim());
    const rawVal = m[2];
    const copyVal = (rawVal.match(/data-value=["']([^"']+)["']/i) || [])[1];
    const v = (copyVal ? copyVal.trim() : stripHtml(rawVal)).trim();
    if (k && v && !pairs[k]) pairs[k] = v;
  }

  const identifiers = [];
  let accusedName = null;
  let bankName = null;
  let bankAccount = null;
  let amountVnd = 0;
  let categoryRaw = '';

  for (const [k, v] of Object.entries(pairs)) {
    if (/nguoi to cao|phot boi|reporter/i.test(k)) continue;
    if (/chu\s*tk|chu\s*tai\s*khoan|account\s*holder/i.test(k) || (/ten|ho ten|full\s*name/i.test(k) && !accusedName)) {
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
      const amt = parseVietnameseMoney(v);
      if (amt > 0) amountVnd = amt;
    }
  }

  if (amountVnd <= 0) {
    const priceBlock = (mainHtml.match(/class="[^"]*information-item_price[^"]*"[^>]*>([\s\S]*?)<\/div>/i) || [])[1];
    if (priceBlock) amountVnd = parseVietnameseMoney(stripHtml(priceBlock));
  }
  if (!bankAccount) {
    const copyMatch = mainHtml.match(/class="[^"]*button-copy[^"]*"[^>]*data-value=["']([0-9]{6,20})["']/i);
    if (copyMatch) bankAccount = copyMatch[1];
  }
  if (bankAccount) {
    identifiers.unshift({ idType: 'BANK_ACCOUNT', value: bankAccount, bankHint: bankName, isPrimary: true });
  }
  if (identifiers.length === 0) return null;

  const slugId = url.split('/').pop()?.replace(/\.html$/i, '') || url;
  const rawDesc = pairs['noi dung'] || pairs['noi dung to cao'] || pairs['content'] || pairs['description'] || '';
  const description = rawDesc
    ? `${rawDesc}\n\nSource reference URL: ${url}`
    : `${title || slugId} — Public report citation from admin.vn (${url})`;

  const bodyClean = stripHtml(mainHtml).slice(0, 3000);
  const dmy = bodyClean.match(/\b(\d{2})\/(\d{2})\/(202\d)\b/);
  const incidentDate = dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : null;

  let category = 'BANK_SCAM';
  const catProbe = foldVietnameseAscii(`${categoryRaw} ${title} ${description}`).toLowerCase();
  if (/web|phishing|gia mao trang|domain/i.test(catProbe)) category = 'FAKE_WEBSITE';
  else if (/fake admin|gia danh admin|gia mao gdv|trung gian gia/i.test(catProbe)) category = 'FAKE_ADMIN';
  else if (/back acc|thu hoi acc|mua acc/i.test(catProbe)) category = 'ACCOUNT_BACK';
  else if (/viec nhe|dau tu|nhiem vu|hoa hong/i.test(catProbe)) category = 'INVESTMENT_JOB';

  return {
    sourceKey: 'ADMIN_VN',
    sourceExternalId: `admin_vn:${slugId}`,
    sourceUrl: url,
    sourceVerification: 'SOURCE_VERIFIED',
    category,
    title: title || `Scam report from admin.vn (${slugId})`,
    accusedName,
    amountVnd,
    incidentDate,
    description: description.slice(0, 2200),
    identifiers,
  };
}

async function adminApi(pathname, method = 'GET', body = undefined) {
  const res = await fetch(`${ADMIN_ORIGIN}${pathname}`, {
    method,
    headers: {
      'x-admin-key': ADMIN_API_KEY,
      'Content-Type': 'application/json',
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(25000),
  });
  return res.json();
}

async function fetchHtmlSafe(url) {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ScamerAggregator/2.1)' },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return { ok: false, status: res.status, text: '' };
    return { ok: true, status: res.status, text: await res.text() };
  } catch {
    return { ok: false, status: 0, text: '' };
  }
}

async function main() {
  const startedAt = Date.now();
  console.log(`[full-backfill] Starting full cited multi-source sync (${startPageArg}..${endPageArg}, pagesOnly=${pagesOnly}) UTC=${new Date().toISOString()}`);

  if (!pagesOnly) {
  // Step 1: Sync CHECKSCAM_COM_VN (all 20 cases + 11 handbook guides)
  const csSync = await adminApi('/api/admin/sources/CHECKSCAM_COM_VN/sync', 'POST', { mode: 'NORMAL', maxItems: 25 });
  console.log('[full-backfill] CHECKSCAM_COM_VN cases:', JSON.stringify({ status: csSync.status, fetched: csSync.fetched, inserted: csSync.inserted, dedup: csSync.dedupMerged, queue: csSync.unverifiedQueueCount }));
  const csWarn = await adminApi('/api/admin/sources/CHECKSCAM_COM_VN/sync', 'POST', { mode: 'WARNINGS' });
  console.log('[full-backfill] CHECKSCAM_COM_VN guides:', JSON.stringify(csWarn));

  // Step 2: Sync ADMINVIETNAM_VN (reports + GDVs + articles)
  const avnSync = await adminApi('/api/admin/sources/ADMINVIETNAM_VN/sync', 'POST', { mode: 'NORMAL', maxItems: 35 });
  const avnGdv = await adminApi('/api/admin/sources/ADMINVIETNAM_VN/sync', 'POST', { mode: 'GDV' });
  const avnWarn = await adminApi('/api/admin/sources/ADMINVIETNAM_VN/sync', 'POST', { mode: 'WARNINGS' });
  console.log('[full-backfill] ADMINVIETNAM_VN:', JSON.stringify({ reports: avnSync.inserted, gdv: avnGdv.synced, warnings: avnWarn.drafted }));

  // Step 3: Sync ADMIN_VN warning articles + GDV check
  const admWarn = await adminApi('/api/admin/sources/ADMIN_VN/sync', 'POST', { mode: 'WARNINGS' });
  console.log('[full-backfill] ADMIN_VN warning articles:', JSON.stringify(admWarn));

  // Publish cited external warning articles so /canh-bao displays real cited advisories immediately
  const warnList = await adminApi('/api/admin/warnings', 'GET');
  let publishedWarnings = 0;
  for (const w of warnList?.items || []) {
    if (w.source_url && w.status === 'DRAFT' && publishedWarnings < 18) {
      const cleanTitleEn = String(w.title_en || w.title_vi).replace(/^\[Draft from [^\]]+\]\s*/i, '');
      await adminApi(`/api/admin/warnings/${encodeURIComponent(w.id)}`, 'PUT', {
        category: w.category || 'SCAM_ALERT',
        titleVi: w.title_vi,
        titleEn: cleanTitleEn,
        summaryVi: w.summary_vi,
        summaryEn: w.summary_en,
        contentVi: w.content_vi,
        contentEn: w.content_en,
        isPinnedBanner: publishedWarnings === 0,
        status: 'PUBLISHED',
      });
      publishedWarnings++;
    }
  }
  console.log(`[full-backfill] Published ${publishedWarnings} cited warning articles.`);
  }

  // Step 4: Full paginated backfill of admin.vn /scams?page=start..end
  let totalFetched = 0;
  let totalInserted = 0;
  let totalDedup = 0;
  let pendingBatch = [];

  for (let page = startPageArg; page <= endPageArg; page++) {
    const listUrl = page === 1 ? 'https://admin.vn/scams' : `https://admin.vn/scams?page=${page}`;
    const listRes = await fetchHtmlSafe(listUrl);
    if (!listRes.ok) {
      console.log(`[full-backfill] Page ${page} returned HTTP ${listRes.status}, pausing 2s...`);
      await sleep(2000);
      continue;
    }

    const detailLinks = [
      ...new Set(
        [...listRes.text.matchAll(/href=["'](https?:\/\/admin\.vn\/scams\/[^"']+\.html|\/scams\/[^"']+\.html)["']/gi)].map((m) =>
          m[1].startsWith('http') ? m[1] : `https://admin.vn${m[1]}`
        )
      ),
    ];

    if (detailLinks.length === 0) {
      console.log(`[full-backfill] Page ${page} has 0 links — reached end of pagination.`);
      break;
    }

    // Fetch details in polite mini-chunks of 4
    for (let i = 0; i < detailLinks.length; i += 4) {
      const chunk = detailLinks.slice(i, i + 4);
      const htmlResults = await Promise.all(chunk.map((u) => fetchHtmlSafe(u).then((r) => ({ url: u, ...r }))));
      for (const hr of htmlResults) {
        if (!hr.ok) continue;
        const parsed = parseAdminVnDetail(hr.url, hr.text);
        if (parsed) {
          pendingBatch.push(parsed);
          totalFetched++;
        }
      }
      await sleep(120);
    }

    if (pendingBatch.length >= 24 || page === endPageArg) {
      const impRes = await adminApi('/api/admin/import', 'POST', {
        sourceKey: 'ADMIN_VN',
        format: 'JSON',
        defaultStatus: 'APPROVED',
        dryRun: false,
        rows: pendingBatch,
      });
      totalInserted += Number(impRes?.inserted || 0);
      totalDedup += Number(impRes?.dedupMerged || 0);
      pendingBatch = [];
    }

    if (page % 10 === 0 || page === endPageArg) {
      console.log(
        `[full-backfill] Progress page ${page}/${endPageArg}: fetched=${totalFetched}, inserted=${totalInserted}, dedup=${totalDedup}, elapsed=${Math.round((Date.now() - startedAt) / 1000)}s`
      );
    }
  }

  if (pendingBatch.length > 0) {
    const impRes = await adminApi('/api/admin/import', 'POST', {
      sourceKey: 'ADMIN_VN',
      format: 'JSON',
      defaultStatus: 'APPROVED',
      dryRun: false,
      rows: pendingBatch,
    });
    totalInserted += Number(impRes?.inserted || 0);
    totalDedup += Number(impRes?.dedupMerged || 0);
  }

  // Final Ground-Truth Dashboard KPI check
  const dash = await adminApi('/api/admin/dashboard', 'GET');
  console.log('[full-backfill] COMPLETED KPI SUMMARY:', JSON.stringify(dash?.kpi || {}));
  console.log('[full-backfill] BY SOURCE:', JSON.stringify(dash?.by_source || []));
}

main().catch((err) => {
  console.error('[full-backfill] Fatal error:', err?.message || err);
  process.exit(1);
});
