import { bumpCatalogEpoch } from '../../../../services/cache_service';
import { ensureMarketplaceSchema, logAdminAudit } from '../../../../services/d1_service';
import { getMarketplaceConfig } from '../../../../services/marketplace_service';
import { verifyAdminAuth } from '../../../../services/mission_service';
import {
  buildSellerLifecycleSummary,
  getSellersColumnsSafe,
  hasLifecycle0089Columns,
  resolveSellerEffectiveQuotas,
} from '../../../../services/seller_lifecycle_service';

const DAY_MS = 86400 * 1000;

interface Env {
  DB: D1Database;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const auth = await verifyAdminAuth(request, env as any, 'MARKETPLACE_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Yêu cầu quyền Quản trị viên (MARKETPLACE_MANAGE).' }),
        { status: (auth as any).statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const sellerCols = await getSellersColumnsSafe(env.DB);
    if (!hasLifecycle0089Columns(sellerCols)) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'MIGRATION_0089_REQUIRED',
          error: 'CSDL chưa áp dụng Migration 0089 cho tính năng hạn mức & thời hạn gian hàng.',
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    const sellerId = String(params.id || '').trim();
    const seller = await env.DB
      .prepare('SELECT * FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1')
      .bind(sellerId)
      .first<any>();

    if (!seller) {
      return new Response(
        JSON.stringify({ success: false, error: 'Không tìm thấy gian hàng.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    let nextMaxProductsOverride: number | null =
      seller.max_products_override !== undefined ? seller.max_products_override : null;
    if (Object.prototype.hasOwnProperty.call(body, 'max_products_override')) {
      if (body.max_products_override === null || body.max_products_override === '') {
        nextMaxProductsOverride = null;
      } else {
        const parsed = Number(body.max_products_override);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100000) {
          return new Response(
            JSON.stringify({ success: false, code: 'INVALID_PRODUCTS_OVERRIDE', error: 'Hạn mức sản phẩm ghi đè phải là số >= 0 (0 = không giới hạn) hoặc để trống.' }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
        nextMaxProductsOverride = Math.round(parsed);
      }
    }

    let nextMaxImagesOverride: number | null =
      seller.max_images_per_product_override !== undefined ? seller.max_images_per_product_override : null;
    if (Object.prototype.hasOwnProperty.call(body, 'max_images_per_product_override')) {
      if (body.max_images_per_product_override === null || body.max_images_per_product_override === '') {
        nextMaxImagesOverride = null;
      } else {
        const parsed = Number(body.max_images_per_product_override);
        if (!Number.isFinite(parsed) || parsed < 1 || parsed > 10) {
          return new Response(
            JSON.stringify({ success: false, code: 'INVALID_IMAGES_OVERRIDE', error: 'Hạn mức ảnh ghi đè phải từ 1 đến 10 hoặc để trống.' }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
        nextMaxImagesOverride = Math.round(parsed);
      }
    }

    let nextStatus = String(seller.status || 'PENDING').toUpperCase().trim();
    let nextClockStartedAt: string | null = seller.trial_clock_started_at ?? null;
    let nextExpiresAt: string | null = seller.expires_at ?? null;
    let nextStrikes = Math.max(0, Number(seller.promo_abuse_strikes || 0));
    let nextBanned = Number(seller.promo_extension_banned || 0) === 1 ? 1 : 0;

    if (body.reset_strikes === true) {
      nextStrikes = 0;
      if (body.promo_extension_banned !== true) {
        nextBanned = 0;
      }
    }
    if (typeof body.promo_extension_banned === 'boolean') {
      nextBanned = body.promo_extension_banned ? 1 : 0;
    }

    if (body.set_unlimited === true) {
      if (nextStatus === 'SUSPENDED' || nextStatus === 'REJECTED') {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'SELLER_SUSPENDED_OR_REJECTED',
            error: 'Vui lòng mở khóa gian hàng trước khi đặt trạng thái Hoạt động vĩnh viễn.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      nextStatus = 'ACTIVE';
      nextExpiresAt = null;
    } else if (body.extend_days !== undefined && body.extend_days !== null && body.extend_days !== '') {
      const days = Number(body.extend_days);
      if (!Number.isFinite(days) || days === 0 || Math.abs(days) > 3650) {
        return new Response(
          JSON.stringify({ success: false, code: 'INVALID_EXTEND_DAYS', error: 'Số ngày cộng thêm phải khác 0 và không vượt quá 3650 ngày.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const prevMs = nextExpiresAt ? Date.parse(nextExpiresAt) : NaN;
      const baseMs = Number.isFinite(prevMs) && prevMs > nowMs ? prevMs : nowMs;
      const computedMs = Math.max(nowMs - 1000, baseMs + days * DAY_MS);
      nextExpiresAt = new Date(computedMs).toISOString();
      if (!nextClockStartedAt) nextClockStartedAt = nowIso;
      if ((nextStatus === 'DORMANT' || nextStatus === 'EXPIRED') && computedMs > nowMs) {
        nextStatus = 'TRIAL';
      } else if (nextStatus === 'TRIAL' && computedMs <= nowMs) {
        nextStatus = 'EXPIRED';
      }
    } else if (Object.prototype.hasOwnProperty.call(body, 'expires_at')) {
      if (body.expires_at === null || body.expires_at === '') {
        nextExpiresAt = null;
      } else {
        const parsedMs = Date.parse(String(body.expires_at));
        if (!Number.isFinite(parsedMs)) {
          return new Response(
            JSON.stringify({ success: false, code: 'INVALID_EXPIRES_AT', error: 'Định dạng ngày hết hạn expires_at không hợp lệ.' }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
        nextExpiresAt = new Date(parsedMs).toISOString();
        if (!nextClockStartedAt) nextClockStartedAt = nowIso;
        if ((nextStatus === 'DORMANT' || nextStatus === 'EXPIRED') && parsedMs > nowMs) {
          nextStatus = 'TRIAL';
        } else if (nextStatus === 'TRIAL' && parsedMs <= nowMs) {
          nextStatus = 'EXPIRED';
        }
      }
    }

    await env.DB
      .prepare(
        `UPDATE sellers
         SET status = ?,
             trial_clock_started_at = ?,
             expires_at = ?,
             max_products_override = ?,
             max_images_per_product_override = ?,
             promo_abuse_strikes = ?,
             promo_extension_banned = ?,
             updated_at = ?
         WHERE id = ? AND deleted_at IS NULL`
      )
      .bind(
        nextStatus,
        nextClockStartedAt,
        nextExpiresAt,
        nextMaxProductsOverride,
        nextMaxImagesOverride,
        nextStrikes,
        nextBanned,
        nowIso,
        sellerId
      )
      .run();

    await bumpCatalogEpoch(env.DB).catch(() => {});

    await logAdminAudit(env.DB, {
      actorName: auth.adminName || 'Admin',
      action: 'ADMIN_UPDATE_SELLER_QUOTAS',
      targetId: sellerId,
      details: {
        seller_name: seller.name,
        old_status: seller.status,
        new_status: nextStatus,
        max_products_override: nextMaxProductsOverride,
        max_images_per_product_override: nextMaxImagesOverride,
        expires_at: nextExpiresAt,
        promo_abuse_strikes: nextStrikes,
        promo_extension_banned: nextBanned === 1,
        set_unlimited: body.set_unlimited === true,
        extend_days: body.extend_days ?? null,
      },
    });

    const [updatedSeller, config, prodCountRow] = await Promise.all([
      env.DB.prepare('SELECT * FROM sellers WHERE id = ? LIMIT 1').bind(sellerId).first<any>(),
      getMarketplaceConfig(env.DB),
      env.DB
        .prepare('SELECT COUNT(*) AS cnt FROM seller_products WHERE seller_id = ? AND deleted_at IS NULL')
        .bind(sellerId)
        .first<{ cnt?: number }>()
        .catch(() => ({ cnt: 0 })),
    ]);

    return new Response(
      JSON.stringify({
        success: true,
        message: `Đã cập nhật hạn mức & thời hạn cho gian hàng "${seller.name}".`,
        seller: updatedSeller,
        effective_quotas: resolveSellerEffectiveQuotas(
          updatedSeller,
          Number(prodCountRow?.cnt || 0),
          config
        ),
        lifecycle: buildSellerLifecycleSummary(updatedSeller, config),
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi cập nhật hạn mức gian hàng.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
