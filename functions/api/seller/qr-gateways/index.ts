/**
 * Seller Universal QR Gateways API — GET / POST /api/seller/qr-gateways (Chặng 8.3)
 * - Q3: Mở cho cả gian hàng ACTIVE và TRIAL (chặn PENDING/DORMANT/SUSPENDED/REJECTED/fraud_banned).
 * - Chặn cứng STORE_API_KEY (wcg_sk_*), USER_API_KEY & THIRD_PARTY_TOKEN trên POST (403 INTERACTIVE_SESSION_REQUIRED).
 */
import { buildLocalQrByStandard, generateUniversalQrMemoCode, type LocalQrStandard } from '../../../services/emvco_qr_builder';
import { getFxRates } from '../../../services/fx_rate_service';
import { SellerGatewayConfigError } from '../../../services/seller_gateway_shared';
import {
  CUSTOM_WEBHOOK_PRESETS,
  type SellerQrGatewayRow,
  UNIVERSAL_QR_PROVIDERS,
  invalidateSellerUniversalQrCache,
  prepareSellerQrGatewayWrite,
  serializeSellerQrGatewayPublic,
} from '../../../services/seller_universal_qr_service';
import { invalidateCatalogEdgeCache } from '../../../services/cache_service';
import { insertSecurityAuditLog, verifyStoreApiAccess } from '../../../services/store_api_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
  'Cache-Control': 'no-store',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

function assertEligibleSellerForQr(seller: any): { ok: boolean; error?: string } {
  const status = String(seller?.status || '').toUpperCase();
  if (Number(seller?.fraud_banned || 0) === 1) {
    return { ok: false, error: 'Gian hàng đang bị khóa an ninh, không thể cấu hình cổng thanh toán QR.' };
  }
  if (status !== 'ACTIVE' && status !== 'TRIAL') {
    return {
      ok: false,
      error: `Chỉ gian hàng ACTIVE hoặc TRIAL mới được bật cổng Universal QR (trạng thái hiện tại: ${status || 'UNKNOWN'}).`,
    };
  }
  return { ok: true };
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!auth.authorized || !auth.seller) {
      return new Response(
        JSON.stringify({
          success: false,
          ...(auth.errorCode ? { code: auth.errorCode } : {}),
          error: auth.error || 'Vui lòng đăng nhập tài khoản Chủ gian hàng.',
        }),
        { status: auth.status || 401, headers: CORS_HEADERS }
      );
    }

    const origin = new URL(request.url).origin;
    const sellerId = auth.seller.id;
    const [gatewaysRes, reviewIntentsRes, fxRates] = await Promise.all([
      env.DB.prepare('SELECT * FROM seller_qr_gateways WHERE seller_id = ? ORDER BY priority_order ASC, created_at DESC')
        .bind(sellerId)
        .all<SellerQrGatewayRow>(),
      env.DB.prepare(`
        SELECT id, parent_order_id, gateway_id, provider_code, preset_code, match_mode,
               amount_core, settlement_currency, currency_exponent, payable_minor_amount,
               paid_minor_amount, payment_memo_code, buyer_proof_ref, status, expires_at, created_at
        FROM seller_qr_payment_intents
        WHERE seller_id = ? AND status IN ('MANUAL_REVIEW', 'UNDERPAID', 'LATE_PAID_REVIEW', 'PENDING')
        ORDER BY created_at DESC
        LIMIT 30
      `)
        .bind(sellerId)
        .all<any>(),
      getFxRates(env.DB),
    ]);

    return new Response(
      JSON.stringify({
        success: true,
        seller: { id: sellerId, name: auth.seller.name, slug: auth.seller.slug, status: auth.seller.status },
        gateways: (gatewaysRes?.results || []).map((g) => serializeSellerQrGatewayPublic(g, origin)),
        pending_review_intents: reviewIntentsRes?.results || [],
        providers: Object.values(UNIVERSAL_QR_PROVIDERS),
        presets: Object.values(CUSTOM_WEBHOOK_PRESETS),
        fx_rates: fxRates,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi tải cấu hình Universal QR.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!auth.authorized || !auth.seller) {
      return new Response(
        JSON.stringify({
          success: false,
          ...(auth.errorCode ? { code: auth.errorCode } : {}),
          error: auth.error || 'Vui lòng đăng nhập phiên Web của Chủ gian hàng.',
        }),
        { status: auth.status || 401, headers: CORS_HEADERS }
      );
    }

    if (auth.authType !== 'MEMBER_SESSION') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INTERACTIVE_SESSION_REQUIRED',
          error: 'INTERACTIVE_SESSION_REQUIRED: Chỉ phiên Web của Chủ gian hàng mới được cấu hình cổng thanh toán Universal QR.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const elig = assertEligibleSellerForQr(auth.seller);
    if (!elig.ok) {
      return new Response(
        JSON.stringify({ success: false, code: 'SELLER_NOT_ELIGIBLE', error: elig.error }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => null)) as any;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return new Response(
        JSON.stringify({ success: false, error: 'Payload JSON không hợp lệ.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // Preview QR without persisting
    if (body.action === 'test-preview') {
      const providerCode = String(body.provider_code || '').toUpperCase().trim();
      const spec = UNIVERSAL_QR_PROVIDERS[providerCode];
      const std = (body.public_account?.local_qr_standard || spec?.local_qr_standard) as LocalQrStandard | undefined;
      if (!std) {
        return new Response(
          JSON.stringify({
            success: true,
            preview: { qr_payload: null, note: 'Cổng API Dynamic QR sẽ tạo mã trực tiếp khi khách mở đơn.' },
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }
      const sampleMemo = generateUniversalQrMemoCode();
      const sampleMinor = Number(body.sample_minor_amount) > 0 ? Math.round(Number(body.sample_minor_amount)) : 10000;
      const qrPayload = buildLocalQrByStandard({
        standard: std,
        publicAccount: body.public_account || {},
        currency: String(body.settlement_currency || spec?.default_currency || 'VND'),
        amountMinor: sampleMinor,
        memo: sampleMemo,
        matchMode: String(body.match_mode || spec?.default_match_mode || 'MANUAL_CONFIRM'),
      });
      return new Response(
        JSON.stringify({ success: true, preview: { qr_payload: qrPayload, memo_code: sampleMemo } }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    const prepared = await prepareSellerQrGatewayWrite({
      provider_code: body.provider_code,
      preset_code: body.preset_code,
      display_label: body.display_label,
      settlement_currency: body.settlement_currency,
      match_mode: body.match_mode,
      public_account: body.public_account,
      credentials: body.credentials,
      is_enabled: body.is_enabled,
      priority_order: body.priority_order,
      secretKeyStr: env.MARKETPLACE_CODE_KEY,
    });

    // Validate local EMVCo parameters eagerly on save when applicable
    const spec = UNIVERSAL_QR_PROVIDERS[prepared.provider_code];
    const pubObj = JSON.parse(prepared.public_account_json || '{}');
    const localStd = (pubObj.local_qr_standard || spec?.local_qr_standard) as LocalQrStandard | undefined;
    if (localStd && prepared.engine_type === 'LOCAL_EMVCO') {
      buildLocalQrByStandard({
        standard: localStd,
        publicAccount: pubObj,
        currency: prepared.settlement_currency,
        amountMinor: 10000,
        memo: 'P47TEST1234',
        matchMode: prepared.match_mode,
      });
    }

    const sellerId = auth.seller.id;
    const gwId = `qrgw_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const nowIso = new Date().toISOString();

    try {
      await env.DB.prepare(`
        INSERT INTO seller_qr_gateways (
          id, seller_id, shop_id, provider_code, preset_code, engine_type, display_label,
          settlement_currency, match_mode, public_account_json, credentials_encrypted,
          webhook_secret_hash, is_enabled, admin_locked, priority_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
      `)
        .bind(
          gwId,
          sellerId,
          sellerId,
          prepared.provider_code,
          prepared.preset_code,
          prepared.engine_type,
          prepared.display_label,
          prepared.settlement_currency,
          prepared.match_mode,
          prepared.public_account_json,
          prepared.credentials_encrypted,
          prepared.webhook_secret_hash,
          prepared.is_enabled,
          prepared.priority_order,
          nowIso,
          nowIso
        )
        .run();
    } catch (e: any) {
      const msg = String(e?.message || e || '');
      if (msg.includes('UNIQUE')) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'GATEWAY_ALREADY_EXISTS',
            error: 'Gian hàng đã có cổng cấu hình trùng cặp (provider_code, preset_code). Hãy sửa cổng hiện có.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      throw e;
    }

    invalidateSellerUniversalQrCache(sellerId);
    const origin = new URL(request.url).origin;
    await invalidateCatalogEdgeCache(
      context as any,
      request,
      env as any,
      [`${origin}/api/sync-lite`, `${origin}/api/stores/${auth.seller.slug}`],
      { forceImmediate: true }
    ).catch(() => {});
    await insertSecurityAuditLog(env.DB, {
      actorName: auth.seller.slug || sellerId,
      action: 'SELLER_QR_GATEWAY_CREATED',
      targetId: gwId,
      severity: 'INFO',
      ipAddress: request.headers.get('cf-connecting-ip') || null,
      details: {
        sellerId,
        provider_code: prepared.provider_code,
        preset_code: prepared.preset_code,
        currency: prepared.settlement_currency,
        match_mode: prepared.match_mode,
      },
    });

    const saved = await env.DB.prepare('SELECT * FROM seller_qr_gateways WHERE id = ? LIMIT 1')
      .bind(gwId)
      .first<SellerQrGatewayRow>();

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Đã lưu cổng thanh toán Universal QR thành công.',
        gateway: saved ? serializeSellerQrGatewayPublic(saved, origin) : null,
      }),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    if (err instanceof SellerGatewayConfigError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.httpStatus || 400, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi lưu cấu hình cổng QR.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
