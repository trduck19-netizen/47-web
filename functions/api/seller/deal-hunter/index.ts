import { verifyStoreApiAccess } from '../../../services/store_api_service';
import {
  DealCredentialMode,
  DealHunterError,
  SellerDealHunterConfigRow,
  SellerGatewayConfigError,
  buildMaskedCredentialsSummary,
  computeEffectiveSurfaceState,
  decryptCredentialsMap,
  encryptCredentialsMap,
  ensureDealHunterSchema,
  getDealHunterGlobalPolicy,
  parseAdminMechanismOverrides,
  parseDealHunterSplitJson,
} from '../../../services/deal_hunter_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const ALLOW_METHODS = 'GET, HEAD, PUT, OPTIONS';
const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': ALLOW_METHODS,
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
};

const ALLOWED_SELLER_CREDENTIAL_FIELDS = [
  'accesstrade_api_key',
  'utm_source',
  'campaign_id',
  'shopee_affiliate_id',
  'tiktok_affiliate_id',
] as const;

function methodNotAllowed(): Response {
  return new Response(
    JSON.stringify({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed' }),
    { status: 405, headers: { ...HEADERS, Allow: ALLOW_METHODS } }
  );
}

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: { ...HEADERS, Allow: ALLOW_METHODS } });

async function buildSafeSellerDealHunterPayload(db: D1Database, env: Env, seller: any) {
  const [policy, cfgRow, offersRes, vouchersRes, clickStats, convStats] = await Promise.all([
    getDealHunterGlobalPolicy(db),
    db
      .prepare('SELECT * FROM seller_deal_hunter_configs WHERE seller_id = ? LIMIT 1')
      .bind(seller.id)
      .first<SellerDealHunterConfigRow>(),
    db
      .prepare(
        `SELECT id, scope_seller_id, platform, external_shop_id, external_item_id, normalized_keywords,
                title, image_url, listed_price_vnd, original_price_vnd, shop_name, is_mall,
                rating_star, sold_count, commission_pct, target_url, video_live_deal_url,
                video_live_discount_vnd, linked_internal_product_id, is_active, created_at, updated_at
         FROM deal_hunter_curated_offers
         WHERE scope_seller_id = ?
         ORDER BY updated_at DESC
         LIMIT 100`
      )
      .bind(seller.id)
      .all(),
    db
      .prepare(
        `SELECT id, scope_seller_id, platform, code, title, category_keyword, external_shop_id,
                discount_type, discount_value, max_discount_vnd, min_order_vnd, valid_until, is_active, created_at
         FROM deal_hunter_vouchers
         WHERE scope_seller_id = ?
         ORDER BY created_at DESC
         LIMIT 100`
      )
      .bind(seller.id)
      .all(),
    db
      .prepare('SELECT COUNT(*) AS total_clicks FROM deal_hunter_clicks WHERE context_seller_id = ?')
      .bind(seller.id)
      .first<{ total_clicks: number }>(),
    db
      .prepare(
        `SELECT
           COUNT(*) AS total_conversions,
           COALESCE(SUM(CASE WHEN status = 'PENDING' THEN seller_commission_core ELSE 0 END), 0) AS pending_commission_core,
           COALESCE(SUM(CASE WHEN status = 'APPROVED' THEN seller_commission_core ELSE 0 END), 0) AS approved_commission_core
         FROM deal_hunter_conversions
         WHERE context_seller_id = ?`
      )
      .bind(seller.id)
      .first<{
        total_conversions: number;
        pending_commission_core: number;
        approved_commission_core: number;
      }>(),
  ]);

  const surface = computeEffectiveSurfaceState({
    policy,
    seller: { id: seller.id, name: seller.name, slug: seller.slug, status: seller.status },
    sellerConfig: cfgRow,
    isSubShopSurface: true,
  });

  const maskedCreds = await buildMaskedCredentialsSummary(
    cfgRow?.encrypted_credentials_json,
    env.MARKETPLACE_CODE_KEY
  );

  return {
    success: true,
    seller: {
      id: seller.id,
      name: seller.name,
      slug: seller.slug,
      status: seller.status,
    },
    global_policy: policy,
    config: {
      configured: Boolean(cfgRow),
      enabled: cfgRow ? Number(cfgRow.enabled) === 1 : false,
      approval_status: cfgRow?.approval_status || 'PENDING',
      approved_by: cfgRow?.approved_by || null,
      approved_at: cfgRow?.approved_at || null,
      admin_locked: cfgRow ? Number(cfgRow.admin_locked) === 1 : false,
      lock_reason: cfgRow?.lock_reason || null,
      credential_mode: cfgRow?.credential_mode || 'PLATFORM_POOL',
      effective_credential_mode: surface.credential_mode,
      has_credentials: maskedCreds.has_credentials,
      configured_fields: maskedCreds.configured_fields,
      credentials_masked: maskedCreds.masked_fields,
      mechanisms: {
        internal_shop_match: cfgRow ? Number(cfgRow.mech_internal_shop_match) === 1 : true,
        cross_platform_compare: cfgRow ? Number(cfgRow.mech_cross_platform_compare) === 1 : true,
        core_cashback: cfgRow ? Number(cfgRow.mech_core_cashback) === 1 : true,
        hidden_vouchers: cfgRow ? Number(cfgRow.mech_hidden_vouchers) === 1 : true,
        video_live_deals: cfgRow ? Number(cfgRow.mech_video_live_deals) === 1 : true,
      },
      admin_override: parseAdminMechanismOverrides(cfgRow?.admin_override_json),
      custom_split_pct: cfgRow?.custom_split_json
        ? parseDealHunterSplitJson(cfgRow.custom_split_json, policy.split_pct)
        : null,
      admin_locked_mechanisms: surface.admin_locked_mechanisms,
      effective_mechanisms: surface.effective_mechanisms,
      effective_split_pct: surface.effective_split_pct,
      surface_enabled: surface.surface_enabled,
      disabled_reason: surface.disabled_reason,
      updated_at: cfgRow?.updated_at || null,
    },
    offers: offersRes.results || [],
    vouchers: vouchersRes.results || [],
    stats: {
      total_clicks: Number(clickStats?.total_clicks || 0),
      total_conversions: Number(convStats?.total_conversions || 0),
      pending_commission_core: Number(convStats?.pending_commission_core || 0),
      approved_commission_core: Number(convStats?.approved_commission_core || 0),
    },
  };
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return methodNotAllowed();
  }

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, code: 'DB_UNAVAILABLE', error: 'Database not ready' }),
        { status: 503, headers: HEADERS }
      );
    }

    await ensureDealHunterSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, {
      requiredRole: 'ANY',
      allowReadOnly: true,
    });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SELLER_UNAUTHORIZED',
          error: storeAuth.error || 'Vui lòng đăng nhập Cổng Người Bán.',
        }),
        { status: storeAuth.status || 401, headers: HEADERS }
      );
    }

    const getRoleStr = String(storeAuth.role || '').toUpperCase();
    if (!['OWNER', 'MARKETING'].includes(getRoleStr)) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INSUFFICIENT_SELLER_ROLE',
          error: 'Chỉ Chủ gian hàng (OWNER) hoặc Quản lý Marketing (MARKETING) mới có quyền truy cập mục Săn Giá.',
        }),
        { status: 403, headers: HEADERS }
      );
    }

    const payload = await buildSafeSellerDealHunterPayload(env.DB, env, storeAuth.seller);
    return new Response(method === 'HEAD' ? null : JSON.stringify(payload), {
      status: 200,
      headers: HEADERS,
    });
  } catch (err: any) {
    if (err instanceof DealHunterError || err instanceof SellerGatewayConfigError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.httpStatus, headers: HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, code: 'INTERNAL_ERROR', error: err?.message || 'Lỗi đọc cấu hình Săn Giá Shop.' }),
      { status: 500, headers: HEADERS }
    );
  }
};

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  if (request.method.toUpperCase() !== 'PUT') {
    return methodNotAllowed();
  }

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, code: 'DB_UNAVAILABLE', error: 'Database not ready' }),
        { status: 503, headers: HEADERS }
      );
    }

    await ensureDealHunterSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, {
      requiredRole: 'ANY',
      allowReadOnly: false,
    });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SELLER_UNAUTHORIZED',
          error: storeAuth.error || 'Vui lòng đăng nhập Cổng Người Bán.',
        }),
        { status: storeAuth.status || 401, headers: HEADERS }
      );
    }

    const roleStr = String(storeAuth.role || '').toUpperCase();
    if (!['OWNER', 'MARKETING'].includes(roleStr)) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INSUFFICIENT_SELLER_ROLE',
          error: 'Chỉ Chủ gian hàng (OWNER) hoặc Quản lý Marketing (MARKETING) mới được thay đổi cấu hình Săn Giá.',
        }),
        { status: 403, headers: HEADERS }
      );
    }

    const seller = storeAuth.seller;
    const [policy, existing] = await Promise.all([
      getDealHunterGlobalPolicy(env.DB),
      env.DB.prepare('SELECT * FROM seller_deal_hunter_configs WHERE seller_id = ? LIMIT 1')
        .bind(seller.id)
        .first<SellerDealHunterConfigRow>(),
    ]);

    if (existing && Number(existing.admin_locked) === 1) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SELLER_DEAL_HUNTER_LOCKED',
          error: existing.lock_reason
            ? `Tính năng Săn Giá của gian hàng đã bị Quản trị Sàn khóa nóng: ${existing.lock_reason}`
            : 'Tính năng Săn Giá của gian hàng đang bị Quản trị Sàn khóa nóng.',
        }),
        { status: 403, headers: HEADERS }
      );
    }

    let body: any = null;
    try {
      body = await request.json();
    } catch {
      return new Response(
        JSON.stringify({ success: false, code: 'INVALID_JSON', error: 'Payload JSON không hợp lệ.' }),
        { status: 400, headers: HEADERS }
      );
    }

    const rawCustomCredsObj =
      body?.custom_credentials && typeof body.custom_credentials === 'object'
        ? body.custom_credentials
        : body?.credentials && typeof body.credentials === 'object'
          ? body.credentials
          : null;
    const isMutatingCustomCreds =
      String(body?.credential_mode || '').trim().toUpperCase() === 'SELLER_CUSTOM' ||
      Boolean(body?.clear_credentials) ||
      body?.custom_credentials !== undefined ||
      body?.credentials !== undefined;

    if (
      (storeAuth.authSource === 'USER_API_KEY' || storeAuth.authType === 'USER_API_KEY') &&
      isMutatingCustomCreds
    ) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'USER_API_KEY_CREDENTIAL_MUTATION_FORBIDDEN',
          error:
            'Khóa API cá nhân không được phép bật chế độ SELLER_CUSTOM hoặc ghi/xóa khóa Affiliate riêng. Vui lòng thao tác trực tiếp trên Web.',
        }),
        { status: 403, headers: HEADERS }
      );
    }

    const nextEnabled =
      typeof body?.enabled === 'boolean'
        ? body.enabled
          ? 1
          : 0
        : existing
          ? Number(existing.enabled)
          : 0;

    let nextCredentialMode: DealCredentialMode =
      body?.credential_mode === 'SELLER_CUSTOM'
        ? 'SELLER_CUSTOM'
        : body?.credential_mode === 'PLATFORM_POOL'
          ? 'PLATFORM_POOL'
          : existing?.credential_mode || 'PLATFORM_POOL';

    if (nextCredentialMode === 'SELLER_CUSTOM' && !policy.allow_seller_custom_keys) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'CUSTOM_KEYS_DISABLED_BY_ADMIN',
          error: 'Quản trị Sàn Tổng hiện đang tắt chế độ gắn Key Affiliate riêng cho Shop Con.',
        }),
        { status: 403, headers: HEADERS }
      );
    }

    let nextEncryptedCreds = existing?.encrypted_credentials_json || '';
    if (body?.clear_credentials === true) {
      nextEncryptedCreds = '';
    } else if (rawCustomCredsObj) {
      const incoming: Record<string, string> = {};
      for (const field of ALLOWED_SELLER_CREDENTIAL_FIELDS) {
        const val = rawCustomCredsObj[field];
        if (typeof val === 'string' && val.trim()) {
          incoming[field] = val.trim().slice(0, 512);
        }
      }
      if (Object.keys(incoming).length > 0) {
        let baseMap: Record<string, string> = {};
        if (nextEncryptedCreds) {
          baseMap = await decryptCredentialsMap(nextEncryptedCreds, env.MARKETPLACE_CODE_KEY).catch(() => ({}));
        }
        nextEncryptedCreds = await encryptCredentialsMap(
          { ...baseMap, ...incoming },
          env.MARKETPLACE_CODE_KEY
        );
      }
    }

    if (nextCredentialMode === 'SELLER_CUSTOM' && !nextEncryptedCreds) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'MISSING_CUSTOM_CREDENTIALS',
          error: 'Vui lòng nhập ít nhất 1 khóa Affiliate riêng khi chọn chế độ Key riêng (SELLER_CUSTOM).',
        }),
        { status: 400, headers: HEADERS }
      );
    }

    const mechsIn = body?.mechanisms && typeof body.mechanisms === 'object' ? body.mechanisms : body || {};
    const pickMech = (key: string, prev: number | undefined): number => {
      if (typeof mechsIn[key] === 'boolean') return mechsIn[key] ? 1 : 0;
      if (typeof mechsIn[`mech_${key}`] === 'boolean') return mechsIn[`mech_${key}`] ? 1 : 0;
      return prev !== undefined ? Number(prev) : 1;
    };

    const mechInternal = pickMech('internal_shop_match', existing?.mech_internal_shop_match);
    const mechCross = pickMech('cross_platform_compare', existing?.mech_cross_platform_compare);
    const mechCashback =
      nextCredentialMode === 'SELLER_CUSTOM'
        ? 0
        : pickMech('core_cashback', existing?.mech_core_cashback);
    const mechVouchers = pickMech('hidden_vouchers', existing?.mech_hidden_vouchers);
    const mechVideo = pickMech('video_live_deals', existing?.mech_video_live_deals);

    const initialApproval = policy.require_seller_approval ? 'PENDING' : 'APPROVED';
    const nextApprovalStatus = existing
      ? existing.approval_status === 'REJECTED' && nextEnabled === 1
        ? 'PENDING'
        : existing.approval_status
      : initialApproval;

    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO seller_deal_hunter_configs (
        seller_id, enabled, approval_status, approved_by, approved_at,
        admin_locked, lock_reason, credential_mode, encrypted_credentials_json,
        mech_internal_shop_match, mech_cross_platform_compare, mech_core_cashback,
        mech_hidden_vouchers, mech_video_live_deals,
        admin_override_json, custom_split_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 0, NULL, ?, ?, ?, ?, ?, ?, ?, '{}', '', ?, ?)
      ON CONFLICT(seller_id) DO UPDATE SET
        enabled = excluded.enabled,
        approval_status = excluded.approval_status,
        credential_mode = excluded.credential_mode,
        encrypted_credentials_json = excluded.encrypted_credentials_json,
        mech_internal_shop_match = excluded.mech_internal_shop_match,
        mech_cross_platform_compare = excluded.mech_cross_platform_compare,
        mech_core_cashback = excluded.mech_core_cashback,
        mech_hidden_vouchers = excluded.mech_hidden_vouchers,
        mech_video_live_deals = excluded.mech_video_live_deals,
        updated_at = excluded.updated_at`
    )
      .bind(
        seller.id,
        nextEnabled,
        nextApprovalStatus,
        nextApprovalStatus === 'APPROVED' ? existing?.approved_by || 'AUTO_POLICY' : existing?.approved_by || null,
        nextApprovalStatus === 'APPROVED' ? existing?.approved_at || nowIso : existing?.approved_at || null,
        nextCredentialMode,
        nextEncryptedCreds,
        mechInternal,
        mechCross,
        mechCashback,
        mechVouchers,
        mechVideo,
        nowIso,
        nowIso
      )
      .run();

    const payload = await buildSafeSellerDealHunterPayload(env.DB, env, seller);
    return new Response(JSON.stringify(payload), { status: 200, headers: HEADERS });
  } catch (err: any) {
    if (err instanceof DealHunterError || err instanceof SellerGatewayConfigError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.httpStatus, headers: HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, code: 'UPDATE_FAILED', error: err?.message || 'Lỗi cập nhật cấu hình Săn Giá Shop.' }),
      { status: 500, headers: HEADERS }
    );
  }
};

export const onRequest: PagesFunction<Env> = async (context) => {
  const method = context.request.method.toUpperCase();
  if (method === 'OPTIONS') return onRequestOptions(context);
  if (method === 'GET' || method === 'HEAD') return onRequestGet(context);
  if (method === 'PUT') return onRequestPut(context);
  return methodNotAllowed();
};
