import { ensureMarketplaceSchema, logAdminAudit } from '../../../services/d1_service';
import { verifyAdminAuth } from '../../../services/mission_service';
import { hasTableSafe } from '../../../services/seller_lifecycle_service';
import {
  auditApprovedPromoSubmissions,
  clawbackPromoSubmissionAtomic,
} from '../../../services/seller_promo_extension_service';

interface Env {
  DB: D1Database;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const auth = await verifyAdminAuth(request, env as any, 'MARKETPLACE_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (MARKETPLACE_MANAGE).' }),
        { status: (auth as any).statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const hasTable = await hasTableSafe(env.DB, 'seller_promo_submissions');
    if (!hasTable) {
      return new Response(
        JSON.stringify({
          success: true,
          submissions: [],
          summary: { total: 0, approved: 0, rejected: 0, clawed_back: 0 },
          pagination: { page: 1, limit: 30, total: 0, totalPages: 0 },
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    const statusFilter = String(url.searchParams.get('status') || '').toUpperCase().trim();
    const auditFilter = String(url.searchParams.get('audit_status') || '').toUpperCase().trim();
    const sellerFilter = String(url.searchParams.get('seller_id') || '').trim();
    const search = String(url.searchParams.get('search') || '').trim().toLowerCase();
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(10, parseInt(url.searchParams.get('limit') || '30', 10) || 30));
    const offset = (page - 1) * limit;

    const whereClauses: string[] = ['1 = 1'];
    const binds: any[] = [];

    if (statusFilter && statusFilter !== 'ALL') {
      whereClauses.push('sub.status = ?');
      binds.push(statusFilter);
    }
    if (auditFilter && auditFilter !== 'ALL') {
      whereClauses.push('sub.audit_status = ?');
      binds.push(auditFilter);
    }
    if (sellerFilter) {
      whereClauses.push('sub.seller_id = ?');
      binds.push(sellerFilter);
    }
    if (search) {
      whereClauses.push(
        "(LOWER(COALESCE(s.name, '')) LIKE ? OR LOWER(COALESCE(s.slug, '')) LIKE ? OR LOWER(sub.canonical_url) LIKE ? OR LOWER(sub.verification_code) LIKE ?)"
      );
      const qLike = `%${search}%`;
      binds.push(qLike, qLike, qLike, qLike);
    }

    const whereSql = whereClauses.join(' AND ');

    const [rowsRes, countRes, summaryRes] = await Promise.all([
      env.DB
        .prepare(
          `SELECT sub.*,
                  s.name AS seller_name, s.slug AS seller_slug, s.status AS seller_status,
                  s.expires_at AS seller_expires_at, s.promo_abuse_strikes, s.promo_extension_banned
           FROM seller_promo_submissions sub
           LEFT JOIN sellers s ON sub.seller_id = s.id
           WHERE ${whereSql}
           ORDER BY sub.created_at DESC
           LIMIT ? OFFSET ?`
        )
        .bind(...binds, limit, offset)
        .all<any>(),
      env.DB
        .prepare(
          `SELECT COUNT(*) AS total
           FROM seller_promo_submissions sub
           LEFT JOIN sellers s ON sub.seller_id = s.id
           WHERE ${whereSql}`
        )
        .bind(...binds)
        .first<{ total?: number }>(),
      env.DB
        .prepare(
          `SELECT COUNT(*) AS total,
                  SUM(CASE WHEN status = 'APPROVED' THEN 1 ELSE 0 END) AS approved,
                  SUM(CASE WHEN status = 'REJECTED' THEN 1 ELSE 0 END) AS rejected,
                  SUM(CASE WHEN status = 'CLAWED_BACK' THEN 1 ELSE 0 END) AS clawed_back
           FROM seller_promo_submissions`
        )
        .first<{ total?: number; approved?: number; rejected?: number; clawed_back?: number }>(),
    ]);

    const totalFiltered = Number(countRes?.total || 0);
    return new Response(
      JSON.stringify({
        success: true,
        submissions: rowsRes?.results || [],
        summary: {
          total: Number(summaryRes?.total || 0),
          approved: Number(summaryRes?.approved || 0),
          rejected: Number(summaryRes?.rejected || 0),
          clawed_back: Number(summaryRes?.clawed_back || 0),
        },
        pagination: {
          page,
          limit,
          total: totalFiltered,
          totalPages: Math.ceil(totalFiltered / limit),
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to load promo extension logs.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const auth = await verifyAdminAuth(request, env as any, 'MARKETPLACE_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (MARKETPLACE_MANAGE).' }),
        { status: (auth as any).statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const action = String(body?.action || '').trim().toLowerCase();

    if (action === 'unban_seller') {
      const sellerId = String(body?.seller_id || '').trim();
      if (!sellerId) {
        return new Response(
          JSON.stringify({ success: false, code: 'MISSING_SELLER_ID', error: 'Missing seller_id.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const seller = await env.DB
        .prepare('SELECT id, name, promo_abuse_strikes, promo_extension_banned FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1')
        .bind(sellerId)
        .first<any>();
      if (!seller) {
        return new Response(
          JSON.stringify({ success: false, error: 'Store not found.' }),
          { status: 404, headers: CORS_HEADERS }
        );
      }
      const resetStrikes = body?.reset_strikes !== false;
      const nowIso = new Date().toISOString();
      await env.DB
        .prepare(
          `UPDATE sellers
           SET promo_extension_banned = 0,
               promo_abuse_strikes = CASE WHEN ? = 1 THEN 0 ELSE promo_abuse_strikes END,
               updated_at = ?
           WHERE id = ? AND deleted_at IS NULL`
        )
        .bind(resetStrikes ? 1 : 0, nowIso, sellerId)
        .run();

      await logAdminAudit(env.DB, {
        actorName: auth.adminName || 'Admin',
        action: 'ADMIN_UNBAN_SELLER_PROMO',
        targetId: sellerId,
        details: { seller_name: seller.name, reset_strikes: resetStrikes },
      });

      const updated = await env.DB.prepare('SELECT * FROM sellers WHERE id = ? LIMIT 1').bind(sellerId).first<any>();
      return new Response(
        JSON.stringify({
          success: true,
          message: `Unlocked auto promo extension for store "${seller.name}".`,
          seller: updated,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    if (action === 'manual_clawback') {
      const submissionId = String(body?.submission_id || '').trim();
      if (!submissionId) {
        return new Response(
          JSON.stringify({ success: false, code: 'MISSING_SUBMISSION_ID', error: 'Missing submission_id.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const res = await clawbackPromoSubmissionAtomic({
        db: env.DB,
        env,
        submissionId,
        actorName: auth.adminName || 'Admin',
        reason: body?.reason ? String(body.reason) : 'Manually revoked by administrator.',
        allowFromAlive: true,
      });
      if (!res.ok) {
        return new Response(
          JSON.stringify({ success: false, code: res.code, error: res.error }),
          { status: res.httpStatus, headers: CORS_HEADERS }
        );
      }
      await logAdminAudit(env.DB, {
        actorName: auth.adminName || 'Admin',
        action: 'ADMIN_MANUAL_CLAWBACK_PROMO',
        targetId: submissionId,
        details: {
          seller_id: res.seller?.id,
          strikes: res.strikes,
          banned: res.banned,
          reason: body?.reason || null,
        },
      });
      return new Response(
        JSON.stringify({
          success: true,
          message: 'Revoked extension days and updated violation score.',
          submission: res.submission,
          seller: res.seller,
          strikes: res.strikes,
          banned: res.banned,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    if (action === 'run_audit_sweep') {
      const sweepRes = await auditApprovedPromoSubmissions(env.DB, env);
      return new Response(JSON.stringify({ success: sweepRes.ok, ...sweepRes }), {
        status: sweepRes.ok ? 200 : 500,
        headers: CORS_HEADERS,
      });
    }

    return new Response(
      JSON.stringify({ success: false, code: 'INVALID_ACTION', error: 'Invalid action.' }),
      { status: 400, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to process promo extension admin action.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
