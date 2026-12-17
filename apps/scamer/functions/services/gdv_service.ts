/**
 * Scamer Trusted Escrow / Insurance Fund Admins Service (Insurance Fund / GDV — Admin CS)
 */

import type { ScamerEnv } from '../env';
import {
  normalizeAndHashIdentifier,
  randomCode,
  randomHex,
  slugifyVietnamese,
  type ScamerIdType,
} from './normalizer_service';
import { writeAuditLog } from './audit_service';

export type GdvCategory =
  | 'GAME_ACCOUNT'
  | 'SOCIAL_MEDIA'
  | 'CRYPTO_MMO'
  | 'DIGITAL_SERVICES'
  | 'MULTI_SERVICE';

export type GdvTier = 'SILVER' | 'GOLD' | 'DIAMOND';

export const ALLOWED_GDV_CATEGORIES = new Set<string>([
  'GAME_ACCOUNT',
  'SOCIAL_MEDIA',
  'CRYPTO_MMO',
  'DIGITAL_SERVICES',
  'MULTI_SERVICE',
]);

export const ALLOWED_GDV_TIERS = new Set<string>(['SILVER', 'GOLD', 'DIAMOND']);

export interface UpsertTrustedAdminInput {
  id?: string;
  gdvCode?: string;
  displayName: string;
  avatarUrl?: string | null;
  serviceCategory?: GdvCategory | string;
  tier?: GdvTier | string;
  insuranceFundVnd: number;
  bioVi?: string | null;
  bioEn?: string | null;
  sourceKey?: string;
  sourceUrl?: string | null;
  originType?: 'INTERNAL_FUND' | 'EXTERNAL_SOURCE';
  status?: 'ACTIVE' | 'PAUSED' | 'REVOKED';
  expiresAt?: string | null;
  identifiers: Array<{
    idType?: ScamerIdType | null;
    value: string;
    bankHint?: string | null;
    isPrimary?: boolean;
  }>;
}

export async function listPublicTrustedAdmins(
  db: D1Database,
  opts: {
    category?: string;
    originType?: string;
    search?: string;
    page?: number;
    limit?: number;
    includeAllStatus?: boolean;
  } = {}
) {
  const limit = Math.max(1, Math.min(60, Number(opts.limit || 24)));
  const page = Math.max(1, Number(opts.page || 1));
  const offset = (page - 1) * limit;

  const where: string[] = [];
  const binds: any[] = [];
  if (!opts.includeAllStatus) {
    where.push("status = 'ACTIVE'");
  }
  if (opts.category && ALLOWED_GDV_CATEGORIES.has(opts.category)) {
    where.push('service_category = ?');
    binds.push(opts.category);
  }
  if (opts.originType === 'INTERNAL_FUND' || opts.originType === 'EXTERNAL_SOURCE') {
    where.push('origin_type = ?');
    binds.push(opts.originType);
  }
  if (opts.search && opts.search.trim()) {
    const q = `%${opts.search.trim()}%`;
    where.push('(display_name LIKE ? OR gdv_code LIKE ?)');
    binds.push(q, q);
  }
  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const totalRow = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM scamer_trusted_admins ${whereSql}`)
    .bind(...binds)
    .first<{ cnt: number }>();

  const rows = await db
    .prepare(
      `SELECT id, gdv_code, slug, display_name, avatar_url, service_category, tier,
              insurance_fund_vnd, bio_vi, bio_en, source_key, source_url, origin_type, status, verified_at, expires_at
       FROM scamer_trusted_admins
       ${whereSql}
       ORDER BY CASE WHEN origin_type = 'INTERNAL_FUND' THEN 0 ELSE 1 END, insurance_fund_vnd DESC, datetime(verified_at) DESC
       LIMIT ? OFFSET ?`
    )
    .bind(...binds, limit, offset)
    .all<any>();

  const admins = rows.results || [];
  const ids = admins.map((a) => a.id);
  const idMap = new Map<string, any[]>();
  if (ids.length > 0) {
    const ph = ids.map(() => '?').join(',');
    const idRows = await db
      .prepare(
        `SELECT trusted_admin_id, id_type, bank_bin, bank_short_name, display_value, is_primary
         FROM scamer_trusted_identifiers
         WHERE trusted_admin_id IN (${ph})
         ORDER BY is_primary DESC, id_type ASC`
      )
      .bind(...ids)
      .all<any>();
    for (const r of idRows.results || []) {
      const list = idMap.get(r.trusted_admin_id) || [];
      list.push({
        id_type: r.id_type,
        bank_bin: r.bank_bin || null,
        bank_short_name: r.bank_short_name || null,
        display_value: r.display_value,
        is_primary: Number(r.is_primary) === 1,
      });
      idMap.set(r.trusted_admin_id, list);
    }
  }

  return {
    page,
    limit,
    total: Number(totalRow?.cnt || 0),
    items: admins.map((a) => ({
      ...a,
      insurance_fund_vnd: Number(a.insurance_fund_vnd || 0),
      official_identifiers: idMap.get(a.id) || [],
    })),
  };
}

export async function getPublicTrustedAdminDetail(db: D1Database, slugOrCode: string) {
  const row = await db
    .prepare(
      `SELECT id, gdv_code, slug, display_name, avatar_url, service_category, tier,
              insurance_fund_vnd, bio_vi, bio_en, source_key, source_url, origin_type, status, verified_at, expires_at
       FROM scamer_trusted_admins
       WHERE slug = ? OR gdv_code = ? OR id = ?`
    )
    .bind(slugOrCode, slugOrCode, slugOrCode)
    .first<any>();

  if (!row) return null;

  const idRows = await db
    .prepare(
      `SELECT id, id_type, bank_bin, bank_short_name, display_value, is_primary
       FROM scamer_trusted_identifiers
       WHERE trusted_admin_id = ?
       ORDER BY is_primary DESC, id_type ASC`
    )
    .bind(row.id)
    .all<any>();

  return {
    ...row,
    insurance_fund_vnd: Number(row.insurance_fund_vnd || 0),
    official_identifiers: (idRows.results || []).map((r) => ({
      id: r.id,
      id_type: r.id_type,
      bank_bin: r.bank_bin || null,
      bank_short_name: r.bank_short_name || null,
      display_value: r.display_value,
      is_primary: Number(r.is_primary) === 1,
    })),
  };
}

export async function upsertTrustedAdmin(
  env: ScamerEnv,
  input: UpsertTrustedAdminInput,
  actor: { actorId?: string; actorName: string; clientIp?: string }
) {
  const displayName = String(input.displayName || '').trim().slice(0, 120);
  if (!displayName) throw new Error('GDV displayName is required.');

  const serviceCategory = ALLOWED_GDV_CATEGORIES.has(String(input.serviceCategory || ''))
    ? String(input.serviceCategory)
    : 'MULTI_SERVICE';
  const tier = ALLOWED_GDV_TIERS.has(String(input.tier || '')) ? String(input.tier) : 'SILVER';
  const fundVnd = Math.max(0, Math.round(Number(input.insuranceFundVnd || 0)));
  const status = input.status === 'PAUSED' || input.status === 'REVOKED' ? input.status : 'ACTIVE';

  const hashedIdentifiers = [];
  for (const item of input.identifiers || []) {
    const h = await normalizeAndHashIdentifier(env, item.value, item.idType || null, item.bankHint || null);
    if (h) hashedIdentifiers.push({ ...h, isPrimary: Boolean(item.isPrimary) });
  }

  let id = input.id ? String(input.id).trim() : '';
  let gdvCode = input.gdvCode ? String(input.gdvCode).trim().toUpperCase() : '';
  let slug = '';

  const originType =
    input.originType === 'EXTERNAL_SOURCE' || (input.sourceKey && input.sourceKey !== 'SCAMER_FUND')
      ? 'EXTERNAL_SOURCE'
      : 'INTERNAL_FUND';

  if (id) {
    const existing = await env.DB.prepare('SELECT id, gdv_code, slug FROM scamer_trusted_admins WHERE id = ?')
      .bind(id)
      .first<{ id: string; gdv_code: string; slug: string }>();
    if (!existing) throw new Error('TRUSTED_ADMIN_NOT_FOUND');
    gdvCode = gdvCode || existing.gdv_code;
    slug = existing.slug;
    await env.DB.prepare(
      `UPDATE scamer_trusted_admins
       SET display_name = ?, avatar_url = ?, service_category = ?, tier = ?, insurance_fund_vnd = ?,
           bio_vi = ?, bio_en = ?, source_key = ?, source_url = ?, origin_type = ?, status = ?, expires_at = ?, updated_at = datetime('now')
       WHERE id = ?`
    )
      .bind(
        displayName,
        input.avatarUrl || null,
        serviceCategory,
        tier,
        fundVnd,
        input.bioVi || null,
        input.bioEn || null,
        input.sourceKey || 'SCAMER_FUND',
        input.sourceUrl || null,
        originType,
        status,
        input.expiresAt || null,
        id
      )
      .run();
  } else {
    id = `gdv_${randomHex(10)}`;
    gdvCode = gdvCode || randomCode('GDV', 5);
    slug = `${slugifyVietnamese(displayName, 48)}-${gdvCode.toLowerCase()}`;
    await env.DB.prepare(
      `INSERT INTO scamer_trusted_admins (
         id, gdv_code, slug, display_name, avatar_url, service_category, tier, insurance_fund_vnd,
         bio_vi, bio_en, source_key, source_url, origin_type, status, verified_at, expires_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?, datetime('now'), datetime('now'))`
    )
      .bind(
        id,
        gdvCode,
        slug,
        displayName,
        input.avatarUrl || null,
        serviceCategory,
        tier,
        fundVnd,
        input.bioVi || null,
        input.bioEn || null,
        input.sourceKey || 'SCAMER_FUND',
        input.sourceUrl || null,
        originType,
        status,
        input.expiresAt || null
      )
      .run();
  }

  // Replace verified identifiers atomically when identifiers array was passed
  if (Array.isArray(input.identifiers)) {
    await env.DB.prepare('DELETE FROM scamer_trusted_identifiers WHERE trusted_admin_id = ?').bind(id).run();
    for (let i = 0; i < hashedIdentifiers.length; i++) {
      const h = hashedIdentifiers[i];
      await env.DB.prepare(
        `INSERT OR IGNORE INTO scamer_trusted_identifiers (
           id, trusted_admin_id, id_type, id_hash, account_number_hash,
           bank_bin, bank_short_name, normalized_value, display_value, is_primary, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
      )
        .bind(
          `tid_${randomHex(10)}`,
          id,
          h.idType,
          h.idHash,
          h.accountNumberHash,
          h.bankBin,
          h.bankShortName,
          h.normalizedValue,
          h.displayValue,
          h.isPrimary || i === 0 ? 1 : 0
        )
        .run();
    }
  }

  await writeAuditLog(env.DB, {
    actorId: actor.actorId,
    actorName: actor.actorName,
    action: input.id ? 'GDV_UPDATED' : 'GDV_CREATED',
    entityType: 'trusted_admin',
    entityId: id,
    details: { gdv_code: gdvCode, display_name: displayName, tier, insurance_fund_vnd: fundVnd, status },
    clientIp: actor.clientIp,
  });

  return { id, gdvCode, slug };
}
