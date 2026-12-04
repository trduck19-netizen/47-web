/**
 * Scamer Universal Multi-Identifier Lookup Engine
 * - Supports 10 identifier types + EMVCo VietQR raw payload
 * - Exact-hash lookup (O(1) on id_hash + bank-agnostic account_number_hash)
 * - Checks Trusted GDV / Insurance Fund (Admin CS) first to verify Real vs Fake Admin
 * - Computes Linked Identifiers Graph across all approved reports
 * - Respects display_pii_mode (MASKED_LIST_EXACT_MATCH vs FULL_PUBLIC)
 * - Logs anonymized daily counters only (zero PII in telemetry)
 */

import type { ScamerEnv } from '../env';
import {
  normalizeAndHashIdentifier,
  parseVietQrPayload,
  type ScamerIdType,
} from './normalizer_service';
import { formatIdentifierForPublic } from './report_service';
import { getDisplayPiiMode } from './settings_service';

export type LookupVerdict =
  | 'TRUSTED_GDV'
  | 'CONFIRMED_SCAM'
  | 'HIGH_RISK'
  | 'CAUTION'
  | 'CLEARED'
  | 'NO_RECORD';

async function recordLookupStat(
  db: D1Database,
  flags: { scamHit?: boolean; gdvHit?: boolean; qrScan?: boolean; botCheck?: boolean }
) {
  const today = new Date().toISOString().slice(0, 10);
  await db
    .prepare(
      `INSERT INTO scamer_lookup_stats (stat_date, total_lookups, scam_hits, gdv_hits, qr_scans, bot_checks)
       VALUES (?, 1, ?, ?, ?, ?)
       ON CONFLICT(stat_date) DO UPDATE SET
         total_lookups = total_lookups + 1,
         scam_hits = scam_hits + excluded.scam_hits,
         gdv_hits = gdv_hits + excluded.gdv_hits,
         qr_scans = qr_scans + excluded.qr_scans,
         bot_checks = bot_checks + excluded.bot_checks`
    )
    .bind(
      today,
      flags.scamHit ? 1 : 0,
      flags.gdvHit ? 1 : 0,
      flags.qrScan ? 1 : 0,
      flags.botCheck ? 1 : 0
    )
    .run()
    .catch(() => {});
}

export async function lookupIdentifier(
  env: ScamerEnv,
  rawQueryInput: string,
  opts: {
    idType?: ScamerIdType | null;
    bankHint?: string | null;
    isQrScan?: boolean;
    isBotCheck?: boolean;
  } = {}
) {
  const piiMode = await getDisplayPiiMode(env.DB);
  let queryText = String(rawQueryInput || '').trim();
  let explicitType = opts.idType || null;
  let bankHint = opts.bankHint || null;
  let parsedQr = null;

  // Support pasting or scanning raw VietQR payload directly
  if (queryText.startsWith('0002')) {
    parsedQr = parseVietQrPayload(queryText);
    if (parsedQr) {
      queryText = parsedQr.accountNumber;
      explicitType = 'BANK_ACCOUNT';
      bankHint = parsedQr.bankBin;
    }
  }

  const hashed = await normalizeAndHashIdentifier(env, queryText, explicitType, bankHint);
  if (!hashed) {
    return {
      ok: false,
      error: 'INVALID_QUERY',
      verdict: 'NO_RECORD' as LookupVerdict,
      pii_mode: piiMode,
    };
  }

  // 1. Check Trusted GDV / Insurance Fund (Admin CS) first
  const gdvMatch = await env.DB.prepare(
    `SELECT ta.id, ta.gdv_code, ta.slug, ta.display_name, ta.avatar_url, ta.service_category,
            ta.tier, ta.insurance_fund_vnd, ta.bio_vi, ta.bio_en, ta.source_key, ta.source_url,
            ta.origin_type, ta.status, ta.verified_at, ta.expires_at,
            ti.id_type AS matched_id_type, ti.display_value AS matched_display_value
     FROM scamer_trusted_identifiers ti
     INNER JOIN scamer_trusted_admins ta ON ta.id = ti.trusted_admin_id
     WHERE ta.status = 'ACTIVE'
       AND (ti.id_hash = ? OR (? IS NOT NULL AND ti.account_number_hash = ?))
     ORDER BY CASE WHEN ta.origin_type = 'INTERNAL_FUND' THEN 0 ELSE 1 END, ta.insurance_fund_vnd DESC
     LIMIT 1`
  )
    .bind(hashed.idHash, hashed.accountNumberHash, hashed.accountNumberHash)
    .first<any>();

  let trustedGdv: any = null;
  if (gdvMatch) {
    const gdvIds = await env.DB.prepare(
      `SELECT id_type, bank_bin, bank_short_name, display_value, is_primary
       FROM scamer_trusted_identifiers
       WHERE trusted_admin_id = ?
       ORDER BY is_primary DESC, id_type ASC`
    )
      .bind(gdvMatch.id)
      .all<any>();
    trustedGdv = {
      id: gdvMatch.id,
      gdv_code: gdvMatch.gdv_code,
      slug: gdvMatch.slug,
      display_name: gdvMatch.display_name,
      avatar_url: gdvMatch.avatar_url,
      service_category: gdvMatch.service_category,
      tier: gdvMatch.tier,
      insurance_fund_vnd: Number(gdvMatch.insurance_fund_vnd || 0),
      bio_vi: gdvMatch.bio_vi,
      bio_en: gdvMatch.bio_en,
      source_key: gdvMatch.source_key,
      source_url: gdvMatch.source_url,
      origin_type: gdvMatch.origin_type || 'INTERNAL_FUND',
      verified_at: gdvMatch.verified_at,
      expires_at: gdvMatch.expires_at,
      official_identifiers: gdvIds.results || [],
    };
  }

  // 2. Search scamer_identifiers by exact id_hash OR bank-agnostic account_number_hash
  const matchedRows = await env.DB.prepare(
    `SELECT id, id_type, bank_bin, bank_short_name, display_value, masked_value,
            risk_status, risk_score, report_count, source_count, sources_json,
            total_loss_vnd, merge_target_id, cleared_note, first_reported_at, last_reported_at
     FROM scamer_identifiers
     WHERE id_hash = ?
        OR (? IS NOT NULL AND id_type = 'BANK_ACCOUNT' AND account_number_hash = ?)
     ORDER BY risk_score DESC, report_count DESC
     LIMIT 10`
  )
    .bind(hashed.idHash, hashed.accountNumberHash, hashed.accountNumberHash)
    .all<any>();

  const identifiers = matchedRows.results || [];

  // Resolve merge_target_id if any identifier was merged into a canonical entity
  const canonicalIds = new Set<string>();
  for (const row of identifiers) {
    canonicalIds.add(row.id);
    if (row.merge_target_id) canonicalIds.add(row.merge_target_id);
  }

  // Fetch all APPROVED reports linked to matched identifiers
  const idList = Array.from(canonicalIds);
  let reports: any[] = [];
  let linkedIdentifiers: any[] = [];
  const crossSources = new Set<string>();
  let totalLossVnd = 0;

  if (idList.length > 0) {
    const ph = idList.map(() => '?').join(',');
    const repRows = await env.DB.prepare(
      `SELECT DISTINCT r.id, r.tracking_code, r.slug, r.source_key, r.source_url, r.category,
              r.title, r.accused_name, r.accused_name_masked, r.amount_vnd,
              r.incident_date, substr(r.description, 1, 280) AS summary,
              r.view_count, r.reported_at
       FROM scamer_report_identifiers ri
       INNER JOIN scamer_reports r ON r.id = ri.report_id
       WHERE ri.identifier_id IN (${ph}) AND r.status = 'APPROVED'
       ORDER BY datetime(r.reported_at) DESC, r.rowid DESC
       LIMIT 30`
    )
      .bind(...idList)
      .all<any>();

    reports = (repRows.results || []).map((r) => {
      crossSources.add(r.source_key);
      totalLossVnd += Number(r.amount_vnd || 0);
      return {
        id: r.id,
        tracking_code: r.tracking_code,
        slug: r.slug,
        source_key: r.source_key,
        source_url: r.source_url,
        category: r.category,
        title: r.title,
        accused_name: piiMode === 'FULL_PUBLIC' ? r.accused_name : r.accused_name_masked || r.accused_name,
        amount_vnd: Number(r.amount_vnd || 0),
        incident_date: r.incident_date,
        summary: r.summary,
        view_count: Number(r.view_count || 0),
        reported_at: r.reported_at,
      };
    });

    // Linked Identifiers Graph: other identifiers co-occurring in the same reports
    if (reports.length > 0) {
      const rph = reports.map(() => '?').join(',');
      const graphRows = await env.DB.prepare(
        `SELECT DISTINCT i.id, i.id_type, i.bank_bin, i.bank_short_name,
                i.display_value, i.masked_value, i.risk_status, i.risk_score,
                i.report_count, i.source_count, i.sources_json, i.total_loss_vnd, i.last_reported_at
         FROM scamer_report_identifiers ri
         INNER JOIN scamer_identifiers i ON i.id = ri.identifier_id
         WHERE ri.report_id IN (${rph})
         ORDER BY i.risk_score DESC, i.report_count DESC
         LIMIT 25`
      )
        .bind(...reports.map((r) => r.id))
        .all<any>();

      linkedIdentifiers = (graphRows.results || []).map((g) => {
        const isExactMatch = idList.includes(g.id);
        return {
          ...formatIdentifierForPublic(g, piiMode, isExactMatch),
          is_exact_match: isExactMatch,
        };
      });
    }
  }

  // 2.5. Query Masked Hints (e.g. VPBank 901*****868 from checkscam.com.vn — ONLY verified public hints!)
  let maskedHints: any[] = [];
  if (hashed.idType === 'BANK_ACCOUNT' || hashed.idType === 'PHONE' || hashed.idType === 'ZALO') {
    const rawDigits =
      hashed.idType === 'BANK_ACCOUNT'
        ? String(hashed.rawAccountNumber || '')
        : String(hashed.displayValue || '').replace(/[^\d]/g, '');
    if (rawDigits.length >= 6) {
      const prefix3 = rawDigits.slice(0, 3);
      const hintRows = await env.DB.prepare(
        `SELECT h.id, h.report_id, h.source_key, h.source_url, h.id_type, h.bank_short_name,
                h.prefix_val, h.suffix_val, h.masked_display, h.accused_hint, h.amount_vnd,
                r.title AS report_title, r.slug AS report_slug, r.reported_at
         FROM scamer_masked_hints h
         INNER JOIN scamer_reports r ON r.id = h.report_id
         WHERE h.is_public = 1
           AND r.status = 'APPROVED'
           AND h.id_type IN ('BANK_ACCOUNT', 'PHONE', 'ZALO')
           AND h.prefix_val = ?
         ORDER BY datetime(r.reported_at) DESC, h.rowid DESC
         LIMIT 20`
      )
        .bind(prefix3)
        .all<any>();

      maskedHints = (hintRows.results || [])
        .filter((h) => {
          const suf = String(h.suffix_val || '');
          if (!suf || !rawDigits.endsWith(suf)) return false;
          if (hashed.idType === 'BANK_ACCOUNT' && h.id_type !== 'BANK_ACCOUNT') return false;
          if (hashed.idType !== 'BANK_ACCOUNT' && h.id_type === 'BANK_ACCOUNT') return false;
          if (hashed.bankShortName && h.bank_short_name) {
            return hashed.bankShortName.toLowerCase() === String(h.bank_short_name).toLowerCase();
          }
          return true;
        })
        .slice(0, 8)
        .map((h) => ({
          id: h.id,
          report_id: h.report_id,
          report_slug: h.report_slug,
          report_title: h.report_title,
          source_key: h.source_key,
          source_url: h.source_url,
          id_type: h.id_type,
          bank_short_name: h.bank_short_name,
          masked_display: h.masked_display,
          accused_hint: h.accused_hint,
          amount_vnd: Number(h.amount_vnd || 0),
          reported_at: h.reported_at,
        }));
    }
  }

  // Determine overall verdict
  let verdict: LookupVerdict = 'NO_RECORD';
  let riskScore = 0;

  const activeScamMatches = identifiers.filter((i) => i.risk_status !== 'CLEARED' && Number(i.report_count || 0) > 0);
  if (activeScamMatches.length > 0) {
    const highest = activeScamMatches[0];
    riskScore = Number(highest.risk_score || 0);
    if (highest.risk_status === 'CONFIRMED_SCAM' || riskScore >= 100) verdict = 'CONFIRMED_SCAM';
    else if (highest.risk_status === 'HIGH' || riskScore >= 70 || crossSources.size >= 2) verdict = 'HIGH_RISK';
    else verdict = 'CAUTION';
  } else if (trustedGdv) {
    verdict = 'TRUSTED_GDV';
    riskScore = 0;
  } else if (identifiers.some((i) => i.risk_status === 'CLEARED')) {
    verdict = 'CLEARED';
    riskScore = 0;
  }

  await recordLookupStat(env.DB, {
    scamHit: verdict === 'CAUTION' || verdict === 'HIGH_RISK' || verdict === 'CONFIRMED_SCAM',
    gdvHit: verdict === 'TRUSTED_GDV',
    qrScan: Boolean(opts.isQrScan || parsedQr),
    botCheck: Boolean(opts.isBotCheck),
  });

  return {
    ok: true,
    pii_mode: piiMode,
    verdict,
    risk_score: riskScore,
    query: {
      detected_type: hashed.idType,
      bank_bin: hashed.bankBin,
      bank_short_name: hashed.bankShortName,
      matched_value: hashed.displayValue, // Safe: echoes back the exact query user searched
      parsed_qr: parsedQr,
    },
    summary: {
      total_reports: reports.length,
      source_count: crossSources.size,
      sources: Array.from(crossSources),
      total_loss_vnd: totalLossVnd,
    },
    trusted_gdv: trustedGdv,
    matched_identifiers: identifiers.map((m) => formatIdentifierForPublic(m, piiMode, true)),
    linked_identifiers: linkedIdentifiers,
    masked_hints: maskedHints,
    reports,
  };
}
