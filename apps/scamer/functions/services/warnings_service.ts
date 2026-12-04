/**
 * Scamer Bilingual Warnings & Anti-Scam Guides CMS Service
 */

import { randomHex, slugifyVietnamese } from './normalizer_service';
import { writeAuditLog } from './audit_service';

export const ALLOWED_WARNING_CATEGORIES = new Set([
  'SCAM_ALERT',
  'FAKE_WEB_WARNING',
  'GUIDE',
  'POLICY',
]);

export async function listPublicWarnings(
  db: D1Database,
  opts: { category?: string; limit?: number; includeDrafts?: boolean } = {}
) {
  const limit = Math.max(1, Math.min(50, Number(opts.limit || 20)));
  const where: string[] = [];
  const binds: any[] = [];
  if (!opts.includeDrafts) {
    where.push("status = 'PUBLISHED'");
  }
  if (opts.category && ALLOWED_WARNING_CATEGORIES.has(opts.category)) {
    where.push('category = ?');
    binds.push(opts.category);
  }
  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const rows = await db
    .prepare(
      `SELECT id, slug, category, title_vi, title_en, summary_vi, summary_en,
              content_vi, content_en, source_key, source_url, is_pinned_banner, status, view_count, published_at, updated_at
       FROM scamer_warnings
       ${whereSql}
       ORDER BY is_pinned_banner DESC, datetime(published_at) DESC, rowid DESC
       LIMIT ?`
    )
    .bind(...binds, limit)
    .all<any>();

  return (rows.results || []).map((r) => ({
    ...r,
    is_pinned_banner: Number(r.is_pinned_banner) === 1,
    view_count: Number(r.view_count || 0),
  }));
}

export async function upsertWarningArticle(
  db: D1Database,
  input: {
    id?: string;
    category?: string;
    titleVi: string;
    titleEn: string;
    summaryVi: string;
    summaryEn: string;
    contentVi: string;
    contentEn: string;
    isPinnedBanner?: boolean;
    status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  },
  actor: { actorId?: string; actorName: string; clientIp?: string }
) {
  const category = ALLOWED_WARNING_CATEGORIES.has(String(input.category || ''))
    ? String(input.category)
    : 'SCAM_ALERT';
  const status = input.status === 'DRAFT' || input.status === 'ARCHIVED' ? input.status : 'PUBLISHED';
  const titleVi = String(input.titleVi || '').trim().slice(0, 220);
  const titleEn = String(input.titleEn || titleVi).trim().slice(0, 220);
  if (!titleVi) throw new Error('titleVi is required.');

  const isPinned = input.isPinnedBanner ? 1 : 0;

  if (input.id) {
    await db
      .prepare(
        `UPDATE scamer_warnings
         SET category = ?, title_vi = ?, title_en = ?, summary_vi = ?, summary_en = ?,
             content_vi = ?, content_en = ?, is_pinned_banner = ?, status = ?, updated_at = datetime('now')
         WHERE id = ?`
      )
      .bind(
        category,
        titleVi,
        titleEn,
        String(input.summaryVi || '').trim().slice(0, 500),
        String(input.summaryEn || input.summaryVi || '').trim().slice(0, 500),
        String(input.contentVi || '').trim().slice(0, 12000),
        String(input.contentEn || input.contentVi || '').trim().slice(0, 12000),
        isPinned,
        status,
        input.id
      )
      .run();

    await writeAuditLog(db, {
      actorId: actor.actorId,
      actorName: actor.actorName,
      action: 'WARNING_UPDATED',
      entityType: 'warning',
      entityId: input.id,
      details: { titleVi, category, status, isPinned },
      clientIp: actor.clientIp,
    });
    return { id: input.id };
  }

  const id = `warn_${randomHex(10)}`;
  const slug = `${slugifyVietnamese(titleVi, 56)}-${randomHex(3)}`;
  await db
    .prepare(
      `INSERT INTO scamer_warnings (
         id, slug, category, title_vi, title_en, summary_vi, summary_en,
         content_vi, content_en, is_pinned_banner, status, published_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'), datetime('now'))`
    )
    .bind(
      id,
      slug,
      category,
      titleVi,
      titleEn,
      String(input.summaryVi || '').trim().slice(0, 500),
      String(input.summaryEn || input.summaryVi || '').trim().slice(0, 500),
      String(input.contentVi || '').trim().slice(0, 12000),
      String(input.contentEn || input.contentVi || '').trim().slice(0, 12000),
      isPinned,
      status
    )
    .run();

  await writeAuditLog(db, {
    actorId: actor.actorId,
    actorName: actor.actorName,
    action: 'WARNING_CREATED',
    entityType: 'warning',
    entityId: id,
    details: { titleVi, slug, category, status },
    clientIp: actor.clientIp,
  });

  return { id, slug };
}
