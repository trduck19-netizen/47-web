/**
 * Seller Payment Country Preference API — GET / PUT / OPTIONS /api/seller/payment-country
 * - Strict RBAC (ISSUE-421/424): OWNER + interactive MEMBER_SESSION ONLY.
 *   Explicitly rejects wcg_sk_* (STORE_API_KEY) and wcg_ai_usr_* (USER_API_KEY) with 403.
 * - Auth 401/403 is ALWAYS enforced BEFORE checking `payment_country_admin_lock`.
 * - Anti-Spoof D4: MANUAL country requires an active matching domestic/currency gateway.
 */

import { invalidateCatalogEdgeCache } from '../../services/cache_service';
import {
  SUPPORTED_PAYMENT_COUNTRIES,
  extractActiveDomesticCountries,
  loadSellerLiveGatewaySignals,
  readSellerPaymentCountryPrefs,
  resolveSellerPaymentCountry,
  validateManualPaymentCountry,
} from '../../services/payment_country_service';
import { insertSecurityAuditLog, verifyStoreApiAccess } from '../../services/store_api_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
  'Cache-Control': 'no-store',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

async function requireInteractiveOwnerSession(request: Request, env: Env) {
  const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
  if (!auth.authorized || !auth.seller) {
    return {
      ok: false as const,
      response: new Response(
        JSON.stringify({
          success: false,
          ...((auth.code || auth.errorCode) ? { code: auth.code || auth.errorCode } : {}),
          error: auth.error || 'Vui lòng đăng nhập tài khoản Chủ gian hàng.',
        }),
        { status: auth.status || 401, headers: CORS_HEADERS }
      ),
    };
  }

  if (auth.authType !== 'MEMBER_SESSION' || auth.authSource === 'USER_API_KEY') {
    return {
      ok: false as const,
      response: new Response(
        JSON.stringify({
          success: false,
          code: 'INTERACTIVE_SESSION_REQUIRED',
          error:
            'INTERACTIVE_SESSION_REQUIRED: Chỉ phiên Web tương tác của Chủ gian hàng mới được xem/cấu hình cờ quốc gia thanh toán (khóa API wcg_sk_* / wcg_ai_usr_* bị từ chối).',
        }),
        { status: 403, headers: CORS_HEADERS }
      ),
    };
  }

  return { ok: true as const, auth, seller: auth.seller };
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const ownerCheck = await requireInteractiveOwnerSession(request, env);
    if (!ownerCheck.ok) return ownerCheck.response;

    const seller = ownerCheck.seller;
    const [prefs, signals] = await Promise.all([
      readSellerPaymentCountryPrefs(env.DB, seller.id),
      loadSellerLiveGatewaySignals(env.DB, seller.id),
    ]);

    const resolved = resolveSellerPaymentCountry(signals, prefs);
    const activeDomesticCountries = extractActiveDomesticCountries(signals);

    return new Response(
      JSON.stringify({
        success: true,
        seller_id: seller.id,
        seller_slug: seller.slug,
        prefs: {
          mode: prefs.payment_country_mode,
          primary: prefs.payment_country_primary,
          admin_lock: prefs.payment_country_admin_lock === 1,
          lock_reason: prefs.payment_country_lock_reason,
        },
        resolved,
        supported_countries: SUPPORTED_PAYMENT_COUNTRIES,
        active_domestic_countries: activeDomesticCountries,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || 'Lỗi tải cấu hình quốc gia thanh toán gian hàng.',
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    // Auth 401/403 MUST run BEFORE checking payment_country_admin_lock
    const ownerCheck = await requireInteractiveOwnerSession(request, env);
    if (!ownerCheck.ok) return ownerCheck.response;

    const seller = ownerCheck.seller;
    const [currentPrefs, signals] = await Promise.all([
      readSellerPaymentCountryPrefs(env.DB, seller.id),
      loadSellerLiveGatewaySignals(env.DB, seller.id),
    ]);

    if (currentPrefs.payment_country_admin_lock === 1) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'PAYMENT_COUNTRY_LOCKED_BY_ADMIN',
          error: 'PAYMENT_COUNTRY_LOCKED_BY_ADMIN',
          message: `Cài đặt quốc gia thanh toán của gian hàng đang bị Quản trị Sàn khóa${
            currentPrefs.payment_country_lock_reason
              ? `: ${currentPrefs.payment_country_lock_reason}`
              : '.'
          }`,
          lock_reason: currentPrefs.payment_country_lock_reason,
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => null)) as any;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return new Response(
        JSON.stringify({ success: false, code: 'INVALID_PAYLOAD', error: 'Payload JSON không hợp lệ.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const rawMode = body.mode ?? body.payment_country_mode;
    const rawPrimary =
      body.primary_country ??
      body.primaryCountry ??
      body.payment_country_primary ??
      body.primary ??
      null;

    const validation = validateManualPaymentCountry(rawMode, rawPrimary, signals);
    if (!validation.ok) {
      return new Response(
        JSON.stringify({
          success: false,
          error: validation.code,
          code: validation.code,
          message: validation.error,
          ...(validation.requiredCountry ? { requiredCountry: validation.requiredCountry } : {}),
          ...(validation.suggestedGatewayHint
            ? { suggestedGatewayHint: validation.suggestedGatewayHint }
            : {}),
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    await env.DB.prepare(
      `UPDATE sellers
       SET payment_country_mode = ?, payment_country_primary = ?, updated_at = datetime('now')
       WHERE id = ? AND deleted_at IS NULL`
    )
      .bind(validation.mode, validation.primaryCountry, seller.id)
      .run();

    await insertSecurityAuditLog(env.DB, {
      actorName: ownerCheck.auth.member?.username || seller.slug || seller.id,
      actorEmail: ownerCheck.auth.member?.email || '',
      action: 'SELLER_PAYMENT_COUNTRY_UPDATED',
      targetId: seller.id,
      severity: 'INFO',
      ipAddress: request.headers.get('cf-connecting-ip') || null,
      details: {
        sellerId: seller.id,
        prev_mode: currentPrefs.payment_country_mode,
        prev_primary: currentPrefs.payment_country_primary,
        next_mode: validation.mode,
        next_primary: validation.primaryCountry,
      },
    });

    const origin = new URL(request.url).origin;
    await invalidateCatalogEdgeCache(
      context as any,
      request,
      env as any,
      [`${origin}/api/sync-lite`, `${origin}/api/stores/${seller.slug}`],
      { forceImmediate: true }
    ).catch(() => {});

    const nextPrefs = {
      payment_country_mode: validation.mode,
      payment_country_primary: validation.primaryCountry,
      payment_country_admin_lock: 0,
      payment_country_lock_reason: null,
    };
    const resolved = resolveSellerPaymentCountry(signals, nextPrefs);
    const activeDomesticCountries = extractActiveDomesticCountries(signals);

    return new Response(
      JSON.stringify({
        success: true,
        seller_id: seller.id,
        seller_slug: seller.slug,
        prefs: {
          mode: nextPrefs.payment_country_mode,
          primary: nextPrefs.payment_country_primary,
          admin_lock: false,
          lock_reason: null,
        },
        resolved,
        supported_countries: SUPPORTED_PAYMENT_COUNTRIES,
        active_domestic_countries: activeDomesticCountries,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || 'Lỗi cập nhật cấu hình quốc gia thanh toán.',
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
