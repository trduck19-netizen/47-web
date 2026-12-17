/**
 * Scamer Reports, Cross-Source Deduplication, Batch Import, Evidence Storage & Disputes Service
 */

import type { ScamerEnv } from '../env';
import {
  ALLOWED_SCAMER_ID_TYPES,
  maskAccusedName,
  normalizeAndHashIdentifier,
  randomCode,
  randomHex,
  slugifyVietnamese,
  type PiiDisplayMode,
  type ScamerIdType,
} from './normalizer_service';
import { getDisplayPiiMode } from './settings_service';
import { writeAuditLog } from './audit_service';
import type { MaskedHintInput } from './connectors/generic_extractors';

export type ReportSourceKey = string;

export type SourceVerificationTier =
  | 'SOURCE_VERIFIED'
  | 'SOURCE_UNVERIFIED'
  | 'COMMUNITY_SUBMITTED'
  | 'ADMIN_VERIFIED';

export type ReportCategory =
  | 'BANK_SCAM'
  | 'FAKE_WEBSITE'
  | 'ACCOUNT_BACK'
  | 'INVESTMENT_JOB'
  | 'FAKE_ADMIN'
  | 'OTHER';

export const ALLOWED_REPORT_SOURCES = new Set<string>([
  'ADMIN_VN',
  'ADMINVIETNAM_VN',
  'CHECKSCAM_COM_VN',
  'CHECKSCAM_VN',
  'SCAMER_COMMUNITY',
  'OFFICIAL_IMPORT',
]);

export function isValidSourceKey(input: unknown): boolean {
  return /^[A-Z0-9_]{3,40}$/.test(String(input || '').trim().toUpperCase());
}

export function sanitizeSourceKey(input: unknown, fallback = 'SCAMER_COMMUNITY'): string {
  const clean = String(input || '').trim().toUpperCase();
  return isValidSourceKey(clean) ? clean : fallback;
}

export const ALLOWED_REPORT_CATEGORIES = new Set<string>([
  'BANK_SCAM',
  'FAKE_WEBSITE',
  'ACCOUNT_BACK',
  'INVESTMENT_JOB',
  'FAKE_ADMIN',
  'OTHER',
]);

export interface IncomingIdentifierInput {
  idType?: ScamerIdType | null;
  value: string;
  bankHint?: string | null;
  isPrimary?: boolean;
}

export interface UpsertReportInput {
  sourceKey: ReportSourceKey;
  sourceExternalId?: string | null;
  sourceUrl?: string | null;
  category?: ReportCategory | string;
  title: string;
  accusedName?: string | null;
  amountVnd?: number | null;
  incidentDate?: string | null;
  description: string;
  status?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'NEED_MORE_INFO' | 'HIDDEN';
  sourceVerification?: SourceVerificationTier;
  reporterName?: string | null;
  reporterContact?: string | null;
  reportedAt?: string | null;
  identifiers: IncomingIdentifierInput[];
  maskedHints?: MaskedHintInput[];
  evidenceImages?: Array<{ mimeType: string; base64: string; caption?: string }>;
}

const ALLOWED_EVIDENCE_MIMES = new Set(['image/webp', 'image/jpeg', 'image/png']);
const MAX_EVIDENCE_IMAGE_BYTES = 350 * 1024; // 350 KB Lean Architecture Rule 3
const MAX_EVIDENCE_IMAGES_PER_REPORT = 6;

export function computeIdentifierRiskFromStats(
  reportCount: number,
  sourceCount: number,
  hasOfficialSource: boolean,
  existingStatus?: string | null,
  hasAdminClearOverride = false
): { riskStatus: 'PENDING' | 'CAUTION' | 'HIGH' | 'CONFIRMED_SCAM' | 'CLEARED'; riskScore: number } {
  if (existingStatus === 'CLEARED' && hasAdminClearOverride) {
    return { riskStatus: 'CLEARED', riskScore: 0 };
  }
  if (hasOfficialSource || existingStatus === 'CONFIRMED_SCAM') {
    return { riskStatus: 'CONFIRMED_SCAM', riskScore: 100 };
  }
  if (reportCount <= 0) {
    return { riskStatus: 'PENDING', riskScore: 0 };
  }
  let score = reportCount >= 3 ? 60 : reportCount === 2 ? 45 : 30;
  if (sourceCount >= 2) score += 25;
  if (sourceCount >= 3) score += 10;
  score = Math.min(95, score);
  const riskStatus: 'CAUTION' | 'HIGH' =
    score >= 70 || sourceCount >= 2 || reportCount >= 3 ? 'HIGH' : 'CAUTION';
  return { riskStatus, riskScore: score };
}

export async function recomputeIdentifierMetrics(db: D1Database, identifierId: string): Promise<void> {
  const cur = await db
    .prepare('SELECT id, risk_status, cleared_note FROM scamer_identifiers WHERE id = ?')
    .bind(identifierId)
    .first<{ id: string; risk_status: string; cleared_note: string | null }>();
  if (!cur) return;

  const stats = await db
    .prepare(
      `SELECT r.source_key, COUNT(DISTINCT r.id) AS cnt, COALESCE(SUM(r.amount_vnd), 0) AS total_loss,
              MIN(r.reported_at) AS first_at, MAX(r.reported_at) AS last_at
       FROM scamer_report_identifiers ri
       INNER JOIN scamer_reports r ON r.id = ri.report_id
       WHERE ri.identifier_id = ? AND r.status = 'APPROVED'
       GROUP BY r.source_key`
    )
    .bind(identifierId)
    .all<{ source_key: string; cnt: number; total_loss: number; first_at: string; last_at: string }>();

  const rows = stats.results || [];
  let reportCount = 0;
  let totalLoss = 0;
  let firstAt: string | null = null;
  let lastAt: string | null = null;
  const sources: string[] = [];

  for (const r of rows) {
    reportCount += Number(r.cnt || 0);
    totalLoss += Number(r.total_loss || 0);
    if (r.source_key && !sources.includes(r.source_key)) sources.push(r.source_key);
    if (r.first_at && (!firstAt || r.first_at < firstAt)) firstAt = r.first_at;
    if (r.last_at && (!lastAt || r.last_at > lastAt)) lastAt = r.last_at;
  }

  const hasOfficial = sources.includes('OFFICIAL_IMPORT');
  const hasAdminClearOverride = cur.risk_status === 'CLEARED' && Boolean(String(cur.cleared_note || '').trim());
  const { riskStatus, riskScore } = computeIdentifierRiskFromStats(
    reportCount,
    sources.length,
    hasOfficial,
    cur.risk_status,
    hasAdminClearOverride
  );

  await db
    .prepare(
      `UPDATE scamer_identifiers
       SET report_count = ?,
           source_count = ?,
           sources_json = ?,
           total_loss_vnd = ?,
           risk_status = ?,
           risk_score = ?,
           first_reported_at = COALESCE(?, first_reported_at),
           last_reported_at = COALESCE(?, last_reported_at),
           updated_at = datetime('now')
       WHERE id = ?`
    )
    .bind(
      reportCount,
      sources.length,
      JSON.stringify(sources),
      totalLoss,
      riskStatus,
      riskScore,
      firstAt,
      lastAt,
      identifierId
    )
    .run();
}

export async function upsertNormalizedReport(
  env: ScamerEnv,
  input: UpsertReportInput
): Promise<{
  reportId: string;
  trackingCode: string;
  slug: string;
  action: 'INSERTED' | 'DEDUP_UPDATED';
  linkedIdentifierIds: string[];
}> {
  const sourceKey: ReportSourceKey = sanitizeSourceKey(input.sourceKey, 'SCAMER_COMMUNITY');
  const category: ReportCategory = ALLOWED_REPORT_CATEGORIES.has(String(input.category || ''))
    ? (input.category as ReportCategory)
    : 'BANK_SCAM';
  const title = String(input.title || '').trim().slice(0, 220);
  const description = String(input.description || '').trim().slice(0, 6000);
  if (!title || !description) {
    throw new Error('Title and description are required.');
  }

  // Normalize & hash all valid unmasked identifiers first (Fail-Closed if PEPPER_SALT missing)
  const hashedList = [];
  const seenHashes = new Set<string>();
  for (const item of input.identifiers || []) {
    if (/\*/.test(String(item.value || ''))) continue;
    const hashed = await normalizeAndHashIdentifier(env, item.value, item.idType || null, item.bankHint || null);
    if (!hashed) continue;
    const dedupKey = `${hashed.idType}:${hashed.idHash}`;
    if (seenHashes.has(dedupKey)) continue;
    seenHashes.add(dedupKey);
    hashedList.push({ ...hashed, isPrimary: Boolean(item.isPrimary) });
  }

  // Also link accused name as secondary NAME_ALIAS only if unmasked
  const accusedName = String(input.accusedName || '').trim().slice(0, 120) || null;
  if (accusedName && !/\*/.test(accusedName)) {
    const nameHashed = await normalizeAndHashIdentifier(env, accusedName, 'NAME_ALIAS', null);
    if (nameHashed) {
      const k = `${nameHashed.idType}:${nameHashed.idHash}`;
      if (!seenHashes.has(k)) {
        seenHashes.add(k);
        hashedList.push({ ...nameHashed, isPrimary: hashedList.length === 0 });
      }
    }
  }

  const validMaskedHints = (input.maskedHints || []).filter(
    (h) => h && h.prefixVal && h.suffixVal && h.maskedDisplay
  );

  if (hashedList.length === 0 && validMaskedHints.length === 0) {
    throw new Error('At least one valid identifier (bank account, phone, website, social, crypto, email) is required.');
  }
  if (hashedList.length > 0 && !hashedList.some((x) => x.isPrimary)) {
    hashedList[0].isPrimary = true;
  }

  const accusedMasked = accusedName ? (/\*/.test(accusedName) ? accusedName : maskAccusedName(accusedName)) : null;
  const amountVnd = Math.max(0, Math.round(Number(input.amountVnd || 0)));
  const status = input.status || 'APPROVED';
  const sourceVerification: SourceVerificationTier =
    input.sourceVerification ||
    (sourceKey === 'SCAMER_COMMUNITY'
      ? 'COMMUNITY_SUBMITTED'
      : status === 'APPROVED'
        ? 'SOURCE_VERIFIED'
        : 'SOURCE_UNVERIFIED');
  const reportedAt = input.reportedAt || new Date().toISOString().replace('T', ' ').slice(0, 19);
  const sourceExternalId = input.sourceExternalId ? String(input.sourceExternalId).trim().slice(0, 180) : null;

  // Idempotency check on (source_key, source_external_id)
  let reportId: string;
  let trackingCode: string;
  let slug: string;
  let finalStatus: string = status;
  let action: 'INSERTED' | 'DEDUP_UPDATED' = 'INSERTED';

  if (sourceExternalId) {
    const existing = await env.DB.prepare(
      'SELECT id, tracking_code, slug, status, source_verification FROM scamer_reports WHERE source_key = ? AND source_external_id = ?'
    )
      .bind(sourceKey, sourceExternalId)
      .first<{ id: string; tracking_code: string; slug: string; status: string; source_verification: string }>();

    if (existing) {
      reportId = existing.id;
      trackingCode = existing.tracking_code;
      slug = existing.slug;
      action = 'DEDUP_UPDATED';
      // Promote SOURCE_UNVERIFIED -> SOURCE_VERIFIED if upstream source has now verified it
      const promoteApproved =
        existing.status === 'PENDING' &&
        existing.source_verification === 'SOURCE_UNVERIFIED' &&
        status === 'APPROVED' &&
        sourceVerification === 'SOURCE_VERIFIED';
      finalStatus = promoteApproved ? 'APPROVED' : existing.status;
      const nextVerif = promoteApproved ? 'SOURCE_VERIFIED' : existing.source_verification || sourceVerification;

      await env.DB.prepare(
        `UPDATE scamer_reports
         SET title = ?, accused_name = COALESCE(?, accused_name), accused_name_masked = COALESCE(?, accused_name_masked),
             amount_vnd = CASE WHEN ? > 0 THEN ? ELSE amount_vnd END,
             description = ?, source_url = COALESCE(?, source_url),
             status = ?, source_verification = ?, updated_at = datetime('now')
         WHERE id = ?`
      )
        .bind(
          title,
          accusedName,
          accusedMasked,
          amountVnd,
          amountVnd,
          description,
          input.sourceUrl || null,
          finalStatus,
          nextVerif,
          reportId
        )
        .run();
    } else {
      reportId = `rpt_${randomHex(10)}`;
      trackingCode = randomCode('RPT', 6);
      slug = `${slugifyVietnamese(title, 56)}-${randomHex(3)}`;
      await env.DB.prepare(
        `INSERT INTO scamer_reports (
           id, tracking_code, slug, source_key, source_external_id, source_url, category,
           title, accused_name, accused_name_masked, amount_vnd, incident_date, description,
           status, source_verification, reporter_name, reporter_contact, reported_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
      )
        .bind(
          reportId,
          trackingCode,
          slug,
          sourceKey,
          sourceExternalId,
          input.sourceUrl || null,
          category,
          title,
          accusedName,
          accusedMasked,
          amountVnd,
          input.incidentDate || null,
          description,
          status,
          sourceVerification,
          input.reporterName ? String(input.reporterName).trim().slice(0, 100) : null,
          input.reporterContact ? String(input.reporterContact).trim().slice(0, 180) : null,
          reportedAt
        )
        .run();
    }
  } else {
    reportId = `rpt_${randomHex(10)}`;
    trackingCode = randomCode('RPT', 6);
    slug = `${slugifyVietnamese(title, 56)}-${randomHex(3)}`;
    await env.DB.prepare(
      `INSERT INTO scamer_reports (
         id, tracking_code, slug, source_key, source_external_id, source_url, category,
         title, accused_name, accused_name_masked, amount_vnd, incident_date, description,
         status, source_verification, reporter_name, reporter_contact, reported_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
    )
      .bind(
        reportId,
        trackingCode,
        slug,
        sourceKey,
        input.sourceUrl || null,
        category,
        title,
        accusedName,
        accusedMasked,
        amountVnd,
        input.incidentDate || null,
        description,
        status,
        sourceVerification,
        input.reporterName ? String(input.reporterName).trim().slice(0, 100) : null,
        input.reporterContact ? String(input.reporterContact).trim().slice(0, 180) : null,
        reportedAt
      )
      .run();
  }

  // Upsert each identifier & link to report (cross-source deduplication by id_type + id_hash)
  const linkedIdentifierIds: string[] = [];
  for (const h of hashedList) {
    let existingId = await env.DB.prepare(
      'SELECT id FROM scamer_identifiers WHERE id_type = ? AND id_hash = ?'
    )
      .bind(h.idType, h.idHash)
      .first<{ id: string }>();

    let identifierId: string;
    if (existingId) {
      identifierId = existingId.id;
    } else {
      identifierId = `idn_${randomHex(10)}`;
      await env.DB.prepare(
        `INSERT INTO scamer_identifiers (
           id, id_type, id_hash, account_number_hash, bank_bin, bank_short_name,
           normalized_value, display_value, masked_value, risk_status, risk_score,
           report_count, source_count, sources_json, total_loss_vnd,
           first_reported_at, last_reported_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'CAUTION', 30, 0, 0, '[]', 0, ?, ?, datetime('now'), datetime('now'))`
      )
        .bind(
          identifierId,
          h.idType,
          h.idHash,
          h.accountNumberHash,
          h.bankBin,
          h.bankShortName,
          h.normalizedValue,
          h.displayValue,
          h.maskedValue,
          reportedAt,
          reportedAt
        )
        .run();
    }

    await env.DB.prepare(
      `INSERT OR IGNORE INTO scamer_report_identifiers (report_id, identifier_id, is_primary, created_at)
       VALUES (?, ?, ?, datetime('now'))`
    )
      .bind(reportId, identifierId, h.isPrimary ? 1 : 0)
      .run();

    linkedIdentifierIds.push(identifierId);
    await recomputeIdentifierMetrics(env.DB, identifierId);
  }

  // Store masked identifier hints (e.g. VPBank 901*****868 from checkscam.com.vn)
  if (validMaskedHints.length > 0) {
    const isPublicHint = finalStatus === 'APPROVED' ? 1 : 0;
    for (const h of validMaskedHints.slice(0, 12)) {
      await env.DB.prepare(
        `INSERT INTO scamer_masked_hints (
           id, report_id, source_key, source_url, id_type, bank_short_name,
           prefix_val, suffix_val, masked_display, accused_hint, amount_vnd,
           source_verification, is_public, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(report_id, id_type, masked_display) DO UPDATE SET
           is_public = excluded.is_public,
           source_verification = excluded.source_verification,
           amount_vnd = CASE WHEN excluded.amount_vnd > 0 THEN excluded.amount_vnd ELSE amount_vnd END`
      )
        .bind(
          `mhn_${randomHex(10)}`,
          reportId,
          sourceKey,
          input.sourceUrl || null,
          h.idType,
          h.bankShortName || null,
          h.prefixVal,
          h.suffixVal,
          h.maskedDisplay,
          h.accusedHint || accusedMasked || null,
          amountVnd,
          sourceVerification,
          isPublicHint
        )
        .run();
    }
  }

  // Store optional evidence images (strict MIME & <= 350 KB WebP Lean Guard)
  if (Array.isArray(input.evidenceImages) && input.evidenceImages.length > 0) {
    const limited = input.evidenceImages.slice(0, MAX_EVIDENCE_IMAGES_PER_REPORT);
    for (let i = 0; i < limited.length; i++) {
      const img = limited[i];
      const mime = String(img.mimeType || '').toLowerCase().trim();
      if (!ALLOWED_EVIDENCE_MIMES.has(mime)) continue;
      const b64 = String(img.base64 || '').replace(/^data:image\/[a-z+]+;base64,/i, '').trim();
      if (!b64) continue;
      const approxBytes = Math.floor((b64.length * 3) / 4);
      if (approxBytes > MAX_EVIDENCE_IMAGE_BYTES) continue;

      const imgId = `evi_${randomHex(10)}`;
      await env.DB.prepare(
        `INSERT INTO scamer_evidence_images (id, report_id, mime_type, size_bytes, image_base64, caption, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
      )
        .bind(imgId, reportId, mime, approxBytes, b64, img.caption ? String(img.caption).slice(0, 140) : null, i)
        .run();
    }
  }

  return { reportId, trackingCode, slug, action, linkedIdentifierIds };
}

export function formatIdentifierForPublic(
  row: {
    id: string;
    id_type: string;
    bank_bin?: string | null;
    bank_short_name?: string | null;
    display_value: string;
    masked_value: string;
    risk_status?: string;
    risk_score?: number;
    report_count?: number;
    source_count?: number;
    sources_json?: string;
    total_loss_vnd?: number;
    last_reported_at?: string;
  },
  piiMode: PiiDisplayMode,
  revealExact = false
) {
  let sources: string[] = [];
  try {
    sources = JSON.parse(row.sources_json || '[]');
  } catch {
    sources = [];
  }
  const showFull = piiMode === 'FULL_PUBLIC' || revealExact || row.id_type === 'WEBSITE';
  return {
    id: row.id,
    id_type: row.id_type,
    bank_bin: row.bank_bin || null,
    bank_short_name: row.bank_short_name || null,
    value: showFull ? row.display_value : row.masked_value,
    is_masked: !showFull,
    risk_status: row.risk_status || 'CAUTION',
    risk_score: Number(row.risk_score ?? 0),
    report_count: Number(row.report_count ?? 0),
    source_count: Number(row.source_count ?? 0),
    sources,
    total_loss_vnd: Number(row.total_loss_vnd ?? 0),
    last_reported_at: row.last_reported_at || null,
  };
}

export async function listPublicReports(
  db: D1Database,
  opts: {
    source?: string;
    category?: string;
    sort?: 'latest' | 'views' | 'amount';
    page?: number;
    limit?: number;
  } = {}
) {
  const piiMode = await getDisplayPiiMode(db);
  const limit = Math.max(1, Math.min(50, Number(opts.limit || 18)));
  const page = Math.max(1, Number(opts.page || 1));
  const offset = (page - 1) * limit;

  const where: string[] = ["r.status = 'APPROVED'"];
  const binds: any[] = [];
  if (opts.source && isValidSourceKey(opts.source)) {
    where.push('r.source_key = ?');
    binds.push(opts.source.trim().toUpperCase());
  }
  if (opts.category && ALLOWED_REPORT_CATEGORIES.has(opts.category)) {
    where.push('r.category = ?');
    binds.push(opts.category);
  }
  const whereSql = `WHERE ${where.join(' AND ')}`;
  const orderSql =
    opts.sort === 'views'
      ? 'ORDER BY r.view_count DESC, datetime(r.reported_at) DESC, r.rowid DESC'
      : opts.sort === 'amount'
        ? 'ORDER BY r.amount_vnd DESC, datetime(r.reported_at) DESC, r.rowid DESC'
        : 'ORDER BY datetime(r.reported_at) DESC, r.rowid DESC';

  const countRow = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM scamer_reports r ${whereSql}`)
    .bind(...binds)
    .first<{ cnt: number }>();

  // Selective projection — NEVER select reporter_contact
  const rows = await db
    .prepare(
      `SELECT r.id, r.tracking_code, r.slug, r.source_key, r.source_url, r.category,
              r.title, r.accused_name, r.accused_name_masked, r.amount_vnd,
              r.incident_date, substr(r.description, 1, 220) AS summary,
              r.source_verification, r.view_count, r.reported_at
       FROM scamer_reports r
       ${whereSql}
       ${orderSql}
       LIMIT ? OFFSET ?`
    )
    .bind(...binds, limit, offset)
    .all<any>();

  const reports = rows.results || [];
  const reportIds = reports.map((r) => r.id);
  const idMap = new Map<string, any[]>();
  const hintMap = new Map<string, any[]>();
  if (reportIds.length > 0) {
    const placeholders = reportIds.map(() => '?').join(',');
    const [linked, hints] = await Promise.all([
      db
        .prepare(
          `SELECT ri.report_id, ri.is_primary, i.id, i.id_type, i.bank_bin, i.bank_short_name,
                  i.display_value, i.masked_value, i.risk_status, i.risk_score, i.report_count, i.source_count, i.sources_json
           FROM scamer_report_identifiers ri
           INNER JOIN scamer_identifiers i ON i.id = ri.identifier_id
           WHERE ri.report_id IN (${placeholders})
           ORDER BY ri.is_primary DESC, i.id_type ASC`
        )
        .bind(...reportIds)
        .all<any>(),
      db
        .prepare(
          `SELECT report_id, id_type, bank_short_name, masked_display
           FROM scamer_masked_hints
           WHERE report_id IN (${placeholders}) AND is_public = 1`
        )
        .bind(...reportIds)
        .all<any>(),
    ]);
    for (const row of linked.results || []) {
      const list = idMap.get(row.report_id) || [];
      list.push(formatIdentifierForPublic(row, piiMode, false));
      idMap.set(row.report_id, list);
    }
    for (const h of hints.results || []) {
      const list = hintMap.get(h.report_id) || [];
      list.push({ id_type: h.id_type, bank_short_name: h.bank_short_name, value: h.masked_display, is_masked: true, is_hint: true });
      hintMap.set(h.report_id, list);
    }
  }

  return {
    pii_mode: piiMode,
    page,
    limit,
    total: Number(countRow?.cnt || 0),
    items: reports.map((r) => {
      const exactIds = idMap.get(r.id) || [];
      const fallbackHints = hintMap.get(r.id) || [];
      return {
        id: r.id,
        tracking_code: r.tracking_code,
        slug: r.slug,
        source_key: r.source_key,
        source_url: r.source_url,
        source_verification: r.source_verification || 'SOURCE_VERIFIED',
        category: r.category,
        title: r.title,
        accused_name: piiMode === 'FULL_PUBLIC' ? r.accused_name : r.accused_name_masked || r.accused_name,
        amount_vnd: Number(r.amount_vnd || 0),
        incident_date: r.incident_date,
        summary: r.summary,
        view_count: Number(r.view_count || 0),
        reported_at: r.reported_at,
        identifiers: exactIds.length > 0 ? exactIds : fallbackHints,
        masked_hints: fallbackHints,
      };
    }),
  };
}

export async function getPublicReportDetail(db: D1Database, slugOrId: string) {
  const piiMode = await getDisplayPiiMode(db);
  const row = await db
    .prepare(
      `SELECT id, tracking_code, slug, source_key, source_url, source_verification, category,
              title, accused_name, accused_name_masked, amount_vnd,
              incident_date, description, view_count, reported_at, created_at
       FROM scamer_reports
       WHERE (slug = ? OR id = ?) AND status = 'APPROVED'`
    )
    .bind(slugOrId, slugOrId)
    .first<any>();

  if (!row) return null;

  await db
    .prepare('UPDATE scamer_reports SET view_count = COALESCE(view_count, 0) + 1 WHERE id = ?')
    .bind(row.id)
    .run()
    .catch(() => {});

  const [linked, hints, images] = await Promise.all([
    db
      .prepare(
        `SELECT ri.is_primary, i.id, i.id_type, i.bank_bin, i.bank_short_name,
                i.display_value, i.masked_value, i.risk_status, i.risk_score,
                i.report_count, i.source_count, i.sources_json, i.total_loss_vnd, i.last_reported_at
         FROM scamer_report_identifiers ri
         INNER JOIN scamer_identifiers i ON i.id = ri.identifier_id
         WHERE ri.report_id = ?
         ORDER BY ri.is_primary DESC, i.id_type ASC`
      )
      .bind(row.id)
      .all<any>(),
    db
      .prepare(
        `SELECT id, id_type, bank_short_name, masked_display
         FROM scamer_masked_hints
         WHERE report_id = ? AND is_public = 1`
      )
      .bind(row.id)
      .all<any>(),
    db
      .prepare(
        `SELECT id, mime_type, size_bytes, caption, sort_order
         FROM scamer_evidence_images
         WHERE report_id = ?
         ORDER BY sort_order ASC`
      )
      .bind(row.id)
      .all<any>(),
  ]);

  const exactIds = (linked.results || []).map((i) => formatIdentifierForPublic(i, piiMode, false));
  const hintItems = (hints.results || []).map((h) => ({
    id: h.id,
    id_type: h.id_type,
    bank_short_name: h.bank_short_name || null,
    value: h.masked_display,
    is_masked: true,
    is_hint: true,
  }));

  return {
    pii_mode: piiMode,
    report: {
      id: row.id,
      tracking_code: row.tracking_code,
      slug: row.slug,
      source_key: row.source_key,
      source_url: row.source_url,
      source_verification: row.source_verification || 'SOURCE_VERIFIED',
      category: row.category,
      title: row.title,
      accused_name: piiMode === 'FULL_PUBLIC' ? row.accused_name : row.accused_name_masked || row.accused_name,
      amount_vnd: Number(row.amount_vnd || 0),
      incident_date: row.incident_date,
      description: row.description,
      view_count: Number(row.view_count || 0) + 1,
      reported_at: row.reported_at,
      identifiers: exactIds.length > 0 ? exactIds : hintItems,
      masked_hints: hintItems,
      evidence_images: (images.results || []).map((img) => ({
        id: img.id,
        url: `/api/evidence/${img.id}`,
        mime_type: img.mime_type,
        size_bytes: Number(img.size_bytes || 0),
        caption: img.caption || null,
      })),
    },
  };
}

export async function moderateReport(
  db: D1Database,
  reportId: string,
  decision: 'APPROVED' | 'REJECTED' | 'NEED_MORE_INFO' | 'HIDDEN' | 'SOFT_DELETED',
  actor: { actorId?: string; actorName: string; clientIp?: string },
  note?: string | null
): Promise<{ ok: boolean; error?: string }> {
  // Principle 6: Always fetch server-side snapshot before mutating/soft-deleting
  const existing = await db
    .prepare('SELECT * FROM scamer_reports WHERE id = ?')
    .bind(reportId)
    .first<any>();
  if (!existing) {
    return { ok: false, error: 'REPORT_NOT_FOUND' };
  }

  const nextVerif =
    decision === 'APPROVED' &&
    (existing.source_verification === 'SOURCE_UNVERIFIED' || existing.source_verification === 'COMMUNITY_SUBMITTED')
      ? 'ADMIN_VERIFIED'
      : existing.source_verification || 'SOURCE_VERIFIED';

  await db
    .prepare(
      `UPDATE scamer_reports
       SET status = ?, source_verification = ?, moderator_id = ?, moderator_name = ?, moderator_note = ?, updated_at = datetime('now')
       WHERE id = ?`
    )
    .bind(decision, nextVerif, actor.actorId || null, actor.actorName, note || null, reportId)
    .run();

  // Keep masked hints visibility strictly synchronized with report status
  await db
    .prepare('UPDATE scamer_masked_hints SET is_public = ?, source_verification = ? WHERE report_id = ?')
    .bind(decision === 'APPROVED' ? 1 : 0, nextVerif, reportId)
    .run();

  // Recompute all identifiers attached to this report
  const linked = await db
    .prepare('SELECT identifier_id FROM scamer_report_identifiers WHERE report_id = ?')
    .bind(reportId)
    .all<{ identifier_id: string }>();
  for (const row of linked.results || []) {
    await recomputeIdentifierMetrics(db, row.identifier_id);
  }

  await writeAuditLog(db, {
    actorId: actor.actorId,
    actorName: actor.actorName,
    action: `REPORT_${decision}`,
    entityType: 'report',
    entityId: reportId,
    details: { previous_status: existing.status, new_status: decision, note: note || null },
    snapshot: decision === 'SOFT_DELETED' ? existing : null,
    clientIp: actor.clientIp,
  });

  return { ok: true };
}

export async function batchImportReports(
  env: ScamerEnv,
  rows: Array<{
    sourceKey?: string;
    sourceExternalId?: string;
    sourceUrl?: string;
    category?: string;
    title?: string;
    accusedName?: string;
    bankName?: string;
    bankAccount?: string;
    phone?: string;
    website?: string;
    facebook?: string;
    zalo?: string;
    telegram?: string;
    tiktok?: string;
    crypto?: string;
    email?: string;
    amountVnd?: number;
    incidentDate?: string;
    description?: string;
  }>,
  opts: {
    defaultSourceKey: ReportSourceKey;
    triggerType: 'CSV_IMPORT' | 'JSON_IMPORT' | 'SMART_PASTE' | 'API_PUSH' | 'CRON' | 'ADMIN_MANUAL';
    actorName: string;
    dryRun?: boolean;
    defaultStatus?: 'APPROVED' | 'PENDING';
  }
) {
  const MAX_BATCH = 5000;
  if (!Array.isArray(rows) || rows.length === 0) {
    return { ok: false, error: 'EMPTY_IMPORT_BATCH', fetched: 0, inserted: 0, dedupMerged: 0, skipped: 0, preview: [] };
  }
  const sliced = rows.slice(0, MAX_BATCH);
  const runId = `run_${randomHex(10)}`;
  const cleanDefaultSource = sanitizeSourceKey(opts.defaultSourceKey, 'CHECKSCAM_VN');
  const rowStatus = opts.defaultStatus === 'PENDING' ? 'PENDING' : 'APPROVED';

  if (!opts.dryRun) {
    await env.DB.prepare(
      `INSERT INTO scamer_sync_runs (id, source_key, trigger_type, status, fetched_count, actor_name, started_at)
       VALUES (?, ?, ?, 'RUNNING', ?, ?, datetime('now'))`
    )
      .bind(runId, cleanDefaultSource, opts.triggerType, sliced.length, opts.actorName)
      .run();
  }

  let inserted = 0;
  let dedupMerged = 0;
  let skipped = 0;
  const preview: any[] = [];
  const errors: string[] = [];

  for (let idx = 0; idx < sliced.length; idx++) {
    const r = sliced[idx];
    const sourceKey: ReportSourceKey = r.sourceKey
      ? sanitizeSourceKey(r.sourceKey, cleanDefaultSource)
      : cleanDefaultSource;

    const identifiers: IncomingIdentifierInput[] = [];
    if (r.bankAccount) identifiers.push({ idType: 'BANK_ACCOUNT', value: r.bankAccount, bankHint: r.bankName, isPrimary: true });
    if (r.phone) identifiers.push({ idType: 'PHONE', value: r.phone, isPrimary: identifiers.length === 0 });
    if (r.website) identifiers.push({ idType: 'WEBSITE', value: r.website, isPrimary: identifiers.length === 0 });
    if (r.facebook) identifiers.push({ idType: 'FACEBOOK', value: r.facebook, isPrimary: identifiers.length === 0 });
    if (r.zalo) identifiers.push({ idType: 'ZALO', value: r.zalo });
    if (r.telegram) identifiers.push({ idType: 'TELEGRAM', value: r.telegram });
    if (r.tiktok) identifiers.push({ idType: 'TIKTOK', value: r.tiktok });
    if (r.crypto) identifiers.push({ idType: 'CRYPTO', value: r.crypto });
    if (r.email) identifiers.push({ idType: 'EMAIL', value: r.email });
    if (Array.isArray((r as any).identifiers)) {
      for (const extra of (r as any).identifiers) {
        if (extra?.value) identifiers.push(extra);
      }
    }

    if (identifiers.length === 0) {
      skipped++;
      continue;
    }

    const fallbackTitle =
      String(r.title || '').trim() ||
      `Alert ${identifiers[0].value}${r.accusedName ? ` (${r.accusedName})` : ''}`;
    const fallbackDesc =
      String(r.description || '').trim() ||
      `Aggregated report from source ${sourceKey}${r.sourceUrl ? ` (${r.sourceUrl})` : ''}.`;

    if (opts.dryRun) {
      const normalized = [];
      for (const idf of identifiers) {
        const h = await normalizeAndHashIdentifier(env, idf.value, idf.idType, idf.bankHint);
        if (h) normalized.push({ idType: h.idType, bank: h.bankShortName, masked: h.maskedValue, normalized: h.normalizedValue });
      }
      if (normalized.length === 0) {
        skipped++;
      } else {
        inserted++;
        if (preview.length < 30) {
          preview.push({ row: idx + 1, sourceKey, title: fallbackTitle, identifiers: normalized });
        }
      }
      continue;
    }

    try {
      const res = await upsertNormalizedReport(env, {
        sourceKey,
        sourceExternalId: r.sourceExternalId || null,
        sourceUrl: r.sourceUrl || null,
        category: r.category || (r.website && !r.bankAccount ? 'FAKE_WEBSITE' : 'BANK_SCAM'),
        title: fallbackTitle,
        accusedName: r.accusedName || null,
        amountVnd: r.amountVnd || 0,
        incidentDate: r.incidentDate || null,
        description: fallbackDesc,
        status: rowStatus,
        sourceVerification: (r as any).sourceVerification || (rowStatus === 'APPROVED' ? 'SOURCE_VERIFIED' : 'SOURCE_UNVERIFIED'),
        identifiers,
      });
      if (res.action === 'INSERTED') inserted++;
      else dedupMerged++;
    } catch (e: any) {
      skipped++;
      if (errors.length < 10) errors.push(`Row ${idx + 1}: ${e?.message || 'error'}`);
    }
  }

  if (!opts.dryRun) {
    const finalStatus = errors.length > 0 && inserted === 0 && dedupMerged === 0 ? 'ERROR' : errors.length > 0 ? 'PARTIAL' : 'OK';
    await env.DB.prepare(
      `UPDATE scamer_sync_runs
       SET status = ?, inserted_count = ?, dedup_merged_count = ?, skipped_count = ?,
           error_summary = ?, finished_at = datetime('now')
       WHERE id = ?`
    )
      .bind(finalStatus, inserted, dedupMerged, skipped, errors.length > 0 ? errors.join('; ') : null, runId)
      .run();

    await env.DB.prepare(
      `UPDATE scamer_sources
       SET total_imported = COALESCE(total_imported, 0) + ?, last_status = 'OK',
           last_run_at = datetime('now'), last_success_at = datetime('now'), updated_at = datetime('now')
       WHERE source_key = ?`
    )
      .bind(inserted, opts.defaultSourceKey)
      .run();
  }

  return {
    ok: true,
    runId: opts.dryRun ? null : runId,
    dryRun: Boolean(opts.dryRun),
    fetched: sliced.length,
    inserted,
    dedupMerged,
    skipped,
    errors,
    preview,
  };
}

export async function submitDispute(
  db: D1Database,
  input: {
    reportId?: string | null;
    identifierId?: string | null;
    claimantName: string;
    claimantContact: string;
    reason: string;
    evidenceLinks?: string[];
  }
) {
  const id = `dsp_${randomHex(10)}`;
  const disputeCode = randomCode('DSP', 6);
  const slaDeadline = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19);
  const links = (input.evidenceLinks || [])
    .map((x) => String(x || '').trim())
    .filter((x) => /^https?:\/\//i.test(x))
    .slice(0, 8);

  await db
    .prepare(
      `INSERT INTO scamer_disputes (
         id, dispute_code, report_id, identifier_id, claimant_name, claimant_contact,
         reason, evidence_links_json, status, sla_deadline_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, datetime('now'), datetime('now'))`
    )
    .bind(
      id,
      disputeCode,
      input.reportId || null,
      input.identifierId || null,
      String(input.claimantName).trim().slice(0, 120),
      String(input.claimantContact).trim().slice(0, 180),
      String(input.reason).trim().slice(0, 4000),
      JSON.stringify(links),
      slaDeadline
    )
    .run();

  return { id, disputeCode, slaDeadline };
}

export async function resolveDispute(
  db: D1Database,
  disputeId: string,
  decision: 'IN_REVIEW' | 'UPHELD_REMOVED' | 'REJECTED',
  actor: { actorId?: string; actorName: string; clientIp?: string },
  resolutionNote: string
) {
  const dispute = await db
    .prepare('SELECT * FROM scamer_disputes WHERE id = ?')
    .bind(disputeId)
    .first<any>();
  if (!dispute) return { ok: false, error: 'DISPUTE_NOT_FOUND' };

  await db
    .prepare(
      `UPDATE scamer_disputes
       SET status = ?, admin_id = ?, admin_name = ?, resolution_note = ?,
           resolved_at = CASE WHEN ? IN ('UPHELD_REMOVED', 'REJECTED') THEN datetime('now') ELSE resolved_at END,
           updated_at = datetime('now')
       WHERE id = ?`
    )
    .bind(decision, actor.actorId || null, actor.actorName, resolutionNote.slice(0, 1000), decision, disputeId)
    .run();

  if (decision === 'UPHELD_REMOVED') {
    if (dispute.report_id) {
      await moderateReport(db, dispute.report_id, 'HIDDEN', actor, `Upheld dispute ${dispute.dispute_code}: ${resolutionNote}`);
    }
    if (dispute.identifier_id) {
      await db
        .prepare(
          `UPDATE scamer_identifiers
           SET risk_status = 'CLEARED', risk_score = 0, cleared_note = ?, updated_at = datetime('now')
           WHERE id = ?`
        )
        .bind(`Dispute ${dispute.dispute_code}: ${resolutionNote}`.slice(0, 500), dispute.identifier_id)
        .run();
    }
  }

  await writeAuditLog(db, {
    actorId: actor.actorId,
    actorName: actor.actorName,
    action: `DISPUTE_${decision}`,
    entityType: 'dispute',
    entityId: disputeId,
    details: { dispute_code: dispute.dispute_code, decision, resolution_note: resolutionNote },
    clientIp: actor.clientIp,
  });

  return { ok: true };
}
