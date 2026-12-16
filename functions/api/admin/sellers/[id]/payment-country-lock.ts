/**
 * Admin Seller Payment Country Lock API — POST / OPTIONS /api/admin/sellers/:id/payment-country-lock
 * - Enforces Admin auth (`MARKETPLACE_MANAGE`) FIRST (401/403 before touching seller data).
 * - Locks or unlocks seller's manual payment country override, optionally resetting to AUTO
 *   (locking always resets to AUTO by default so spoofed flags are cleared immediately).
 * - Writes admin audit log (`security_logs`) and immediately invalidates catalog cache epoch.
 */

import { invalidateCatalogEdgeCache } from '../../../../services/cache_service';
import { logAdminAudit } from '../../../../services/d1_service';
import { verifyAdminAuth } from '../../../../services/mission_service';
import {
  loadSellerLiveGatewaySignals,
  normalizePaymentCountryMode,
  resolveSellerPaymentCountry,
} from '../../../../services/payment_country_service';

interface Env {
  DB: D1Database;
  ADMIN_API_KEY?: string;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
  JWT_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Key, X-Sync-Key, X-Api-Key',
  'Cache-Control': 'no-store',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    // Auth 401/403 FIRST before reading or mutating seller records
    const auth = await verifyAdminAuth(request, env as any, 'MARKETPLACE_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({
          success: false,
          error: auth.error || 'Yêu cầu quyền Quản trị viên (MARKETPLACE_MANAGE).',
        }),
        { status: (auth as any).statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const sellerId = String(params?.id || '').trim();
    if (!sellerId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Thiếu mã gian hàng (seller id).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const seller = await env.DB.prepare(
      `SELECT id, name, slug, status,
              payment_country_mode, payment_country_primary,
              payment_country_admin_lock, payment_country_lock_reason
       FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1`
    )
      .bind(sellerId)
      .first<any>();

    if (!seller) {
      return new Response(
        JSON.stringify({ success: false, error: 'Không tìm thấy gian hàng.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => null)) as any;
    if (!body || typeof body !== 'object' || typeof body.locked !== 'boolean') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INVALID_PAYLOAD',
          error: 'Yêu cầu trường boolean `locked` (true/false).',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const locked: boolean = body.locked;
    const lockedInt = locked ? 1 : 0;
    const reasonClean = locked
      ? String(body.reason || '').trim().slice(0, 300) || null
      : null;
    const shouldResetToAuto = Boolean(body.resetToAuto ?? body.reset_to_auto ?? locked);

    const nextMode = shouldResetToAuto
      ? 'AUTO'
      : normalizePaymentCountryMode(seller.payment_country_mode);
    const nextPrimary = shouldResetToAuto
      ? null
      : seller.payment_country_primary
        ? String(seller.payment_country_primary).trim().toUpperCase()
        : null;

    await env.DB.prepare(
      `UPDATE sellers
       SET payment_country_admin_lock = ?,
           payment_country_lock_reason = ?,
           payment_country_mode = ?,
           payment_country_primary = ?,
           updated_at = datetime('now')
       WHERE id = ? AND deleted_at IS NULL`
    )
      .bind(lockedInt, reasonClean, nextMode, nextPrimary, seller.id)
      .run();

    const adminActor = auth.adminName || (auth as any).member?.username || 'Admin';
    await logAdminAudit(env.DB, {
      actorName: adminActor,
      action: locked
        ? 'ADMIN_SELLER_PAYMENT_COUNTRY_LOCKED'
        : 'ADMIN_SELLER_PAYMENT_COUNTRY_UNLOCKED',
      targetId: seller.id,
      severity: locked ? 'WARN' : 'INFO',
      ipAddress: request.headers.get('cf-connecting-ip') || undefined,
      details: {
        sellerId: seller.id,
        sellerSlug: seller.slug,
        locked,
        reason: reasonClean,
        resetToAuto: shouldResetToAuto,
        prevMode: seller.payment_country_mode || 'AUTO',
        prevPrimary: seller.payment_country_primary || null,
        nextMode,
        nextPrimary,
      },
    }).catch(() => {});

    const origin = new URL(request.url).origin;
    await invalidateCatalogEdgeCache(
      context as any,
      request,
      env as any,
      [`${origin}/api/sync-lite`, `${origin}/api/stores/${seller.slug}`],
      { forceImmediate: true }
    ).catch(() => {});

    const signals = await loadSellerLiveGatewaySignals(env.DB, seller.id);
    const nextPrefs = {
      payment_country_mode: nextMode,
      payment_country_primary: nextPrimary,
      payment_country_admin_lock: lockedInt,
      payment_country_lock_reason: reasonClean,
    };
    const resolved = resolveSellerPaymentCountry(signals, nextPrefs);

    return new Response(
      JSON.stringify({
        success: true,
        seller_id: seller.id,
        seller_slug: seller.slug,
        locked,
        reason: reasonClean,
        reset_to_auto: shouldResetToAuto,
        prefs: {
          mode: nextMode,
          primary: nextPrimary,
          admin_lock: locked,
          lock_reason: reasonClean,
        },
        resolved,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || 'Lỗi khóa/mở khóa quốc gia thanh toán gian hàng.',
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
