import { verifyAdminAuth } from '../../../services/mission_service';
import {
  DealHunterMechanisms,
  SellerDealHunterConfigRow,
  buildMaskedCredentialsSummary,
  computeEffectiveSurfaceState,
  ensureDealHunterSchema,
  getDealHunterGlobalPolicy,
  parseAdminMechanismOverrides,
  parseDealHunterSplitJson,
} from '../../../services/deal_hunter_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_API_KEY?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const ALLOW_METHODS = 'GET, HEAD, PATCH, PUT, OPTIONS';
const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': ALLOW_METHODS,
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key',
};

function methodNotAllowed(): Response {
  return new Response(
    JSON.stringify({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed' }),
    { status: 405, headers: { ...HEADERS, Allow: ALLOW_METHODS } }
  );
}

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: { ...HEADERS, Allow: ALLOW_METHODS } });

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return methodNotAllowed();

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, code: 'DB_UNAVAILABLE', error: 'Database not ready' }),
        { status: 503, headers: HEADERS }
      );
    }

    const auth = await verifyAdminAuth(request, env as any, 'DEAL_HUNTER_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'ADMIN_UNAUTHORIZED',
          error: auth.error || 'DEAL_HUNTER_MANAGE permission required.',
        }),
        { status: auth.statusCode || 401, headers: HEADERS }
      );
    }

    await ensureDealHunterSchema(env.DB);
    const url = new URL(request.url);
    const statusFilter = String(url.searchParams.get('status') || 'ALL').trim().toUpperCase();
    const includeAllShops = url.searchParams.get('include_all_shops') === 'true';

    const policy = await getDealHunterGlobalPolicy(env.DB);
    const querySql = includeAllShops
      ? `SELECT s.id AS seller_id, s.name AS seller_name, s.slug AS seller_slug, s.status AS seller_status,
                s.reputation_score, cfg.enabled, cfg.approval_status, cfg.approved_by, cfg.approved_at,
                cfg.admin_locked, cfg.lock_reason, cfg.credential_mode, cfg.encrypted_credentials_json,
                cfg.mech_internal_shop_match, cfg.mech_cross_platform_compare, cfg.mech_core_cashback,
                cfg.mech_hidden_vouchers, cfg.mech_video_live_deals,
                cfg.admin_override_json, cfg.custom_split_json, cfg.created_at, cfg.updated_at,
                (SELECT COUNT(*) FROM deal_hunter_clicks c WHERE c.context_seller_id = s.id) AS total_clicks,
                (SELECT COUNT(*) FROM deal_hunter_conversions cv WHERE cv.context_seller_id = s.id) AS total_conversions,
                (SELECT COALESCE(SUM(cv.seller_commission_core), 0) FROM deal_hunter_conversions cv WHERE cv.context_seller_id = s.id AND cv.status = 'APPROVED') AS approved_commission_core
         FROM sellers s
         LEFT JOIN seller_deal_hunter_configs cfg ON cfg.seller_id = s.id
         WHERE s.deleted_at IS NULL
         ORDER BY CASE WHEN cfg.seller_id IS NOT NULL THEN 0 ELSE 1 END, COALESCE(cfg.updated_at, s.updated_at) DESC
         LIMIT 200`
      : `SELECT s.id AS seller_id, s.name AS seller_name, s.slug AS seller_slug, s.status AS seller_status,
                s.reputation_score, cfg.enabled, cfg.approval_status, cfg.approved_by, cfg.approved_at,
                cfg.admin_locked, cfg.lock_reason, cfg.credential_mode, cfg.encrypted_credentials_json,
                cfg.mech_internal_shop_match, cfg.mech_cross_platform_compare, cfg.mech_core_cashback,
                cfg.mech_hidden_vouchers, cfg.mech_video_live_deals,
                cfg.admin_override_json, cfg.custom_split_json, cfg.created_at, cfg.updated_at,
                (SELECT COUNT(*) FROM deal_hunter_clicks c WHERE c.context_seller_id = s.id) AS total_clicks,
                (SELECT COUNT(*) FROM deal_hunter_conversions cv WHERE cv.context_seller_id = s.id) AS total_conversions,
                (SELECT COALESCE(SUM(cv.seller_commission_core), 0) FROM deal_hunter_conversions cv WHERE cv.context_seller_id = s.id AND cv.status = 'APPROVED') AS approved_commission_core
         FROM seller_deal_hunter_configs cfg
         JOIN sellers s ON s.id = cfg.seller_id
         WHERE s.deleted_at IS NULL
         ORDER BY cfg.updated_at DESC
         LIMIT 200`;

    const rowsRes = await env.DB.prepare(querySql).all<any>();
    const sellers = [];

    for (const r of rowsRes.results || []) {
      const approvalStatus = r.approval_status || 'UNCONFIGURED';
      if (statusFilter !== 'ALL') {
        if (statusFilter === 'LOCKED' && Number(r.admin_locked || 0) !== 1) continue;
        if (statusFilter !== 'LOCKED' && approvalStatus !== statusFilter) continue;
      }

      const cfgObj: SellerDealHunterConfigRow | null = r.approval_status
        ? {
            seller_id: r.seller_id,
            enabled: Number(r.enabled || 0),
            approval_status: r.approval_status,
            approved_by: r.approved_by || null,
            approved_at: r.approved_at || null,
            admin_locked: Number(r.admin_locked || 0),
            lock_reason: r.lock_reason || null,
            credential_mode: r.credential_mode || 'PLATFORM_POOL',
            encrypted_credentials_json: r.encrypted_credentials_json || '',
            mech_internal_shop_match: Number(r.mech_internal_shop_match ?? 1),
            mech_cross_platform_compare: Number(r.mech_cross_platform_compare ?? 1),
            mech_core_cashback: Number(r.mech_core_cashback ?? 1),
            mech_hidden_vouchers: Number(r.mech_hidden_vouchers ?? 1),
            mech_video_live_deals: Number(r.mech_video_live_deals ?? 1),
            admin_override_json: r.admin_override_json || '{}',
            custom_split_json: r.custom_split_json || '',
            created_at: r.created_at || '',
            updated_at: r.updated_at || '',
          }
        : null;

      const surface = computeEffectiveSurfaceState({
        policy,
        seller: { id: r.seller_id, name: r.seller_name, slug: r.seller_slug, status: r.seller_status },
        sellerConfig: cfgObj,
        isSubShopSurface: true,
      });
      const masked = await buildMaskedCredentialsSummary(
        r.encrypted_credentials_json,
        env.MARKETPLACE_CODE_KEY
      );

      sellers.push({
        seller_id: r.seller_id,
        seller_name: r.seller_name,
        seller_slug: r.seller_slug,
        seller_status: r.seller_status,
        reputation_score: Number(r.reputation_score ?? 100),
        configured: Boolean(cfgObj),
        enabled: cfgObj ? Number(cfgObj.enabled) === 1 : false,
        approval_status: cfgObj?.approval_status || 'PENDING',
        approved_by: cfgObj?.approved_by || null,
        approved_at: cfgObj?.approved_at || null,
        admin_locked: cfgObj ? Number(cfgObj.admin_locked) === 1 : false,
        lock_reason: cfgObj?.lock_reason || null,
        credential_mode: cfgObj?.credential_mode || 'PLATFORM_POOL',
        effective_credential_mode: surface.credential_mode,
        has_credentials: masked.has_credentials,
        configured_fields: masked.configured_fields,
        credentials_masked: masked.masked_fields,
        seller_mechanisms: {
          internal_shop_match: cfgObj ? Number(cfgObj.mech_internal_shop_match) === 1 : true,
          cross_platform_compare: cfgObj ? Number(cfgObj.mech_cross_platform_compare) === 1 : true,
          core_cashback: cfgObj ? Number(cfgObj.mech_core_cashback) === 1 : true,
          hidden_vouchers: cfgObj ? Number(cfgObj.mech_hidden_vouchers) === 1 : true,
          video_live_deals: cfgObj ? Number(cfgObj.mech_video_live_deals) === 1 : true,
        },
        admin_override: parseAdminMechanismOverrides(cfgObj?.admin_override_json),
        custom_split_pct: cfgObj?.custom_split_json
          ? parseDealHunterSplitJson(cfgObj.custom_split_json, policy.split_pct)
          : null,
        effective_mechanisms: surface.effective_mechanisms,
        effective_split_pct: surface.effective_split_pct,
        surface_enabled: surface.surface_enabled,
        disabled_reason: surface.disabled_reason,
        total_clicks: Number(r.total_clicks || 0),
        total_conversions: Number(r.total_conversions || 0),
        approved_commission_core: Number(r.approved_commission_core || 0),
        updated_at: cfgObj?.updated_at || null,
      });
    }

    const payload = {
      success: true,
      sellers,
      summary: {
        total: sellers.length,
        pending: sellers.filter((s) => s.approval_status === 'PENDING' && !s.admin_locked).length,
        approved_live: sellers.filter((s) => s.surface_enabled).length,
        locked: sellers.filter((s) => s.admin_locked).length,
      },
    };
    return new Response(method === 'HEAD' ? null : JSON.stringify(payload), { status: 200, headers: HEADERS });
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, code: 'INTERNAL_ERROR', error: err?.message || 'Failed to load sub-seller list.' }),
      { status: 500, headers: HEADERS }
    );
  }
};

export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const method = request.method.toUpperCase();
  if (method !== 'PATCH' && method !== 'PUT') return methodNotAllowed();

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, code: 'DB_UNAVAILABLE', error: 'Database not ready' }),
        { status: 503, headers: HEADERS }
      );
    }

    const auth = await verifyAdminAuth(request, env as any, 'DEAL_HUNTER_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'ADMIN_UNAUTHORIZED',
          error: auth.error || 'DEAL_HUNTER_MANAGE permission required.',
        }),
        { status: auth.statusCode || 401, headers: HEADERS }
      );
    }

    await ensureDealHunterSchema(env.DB);
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return new Response(
        JSON.stringify({ success: false, code: 'INVALID_JSON', error: 'Invalid JSON payload.' }),
        { status: 400, headers: HEADERS }
      );
    }

    const sellerId = String(body.seller_id || '').trim();
    const action = String(body.action || '').trim().toLowerCase();
    if (!sellerId || !['approve', 'reject', 'lock', 'hot_lock', 'unlock', 'override'].includes(action)) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INVALID_ACTION',
          error: 'Please provide seller_id and a valid action (approve | reject | lock | unlock | override).',
        }),
        { status: 400, headers: HEADERS }
      );
    }

    const sellerRow = await env.DB.prepare('SELECT id, name, slug FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1')
      .bind(sellerId)
      .first<{ id: string; name: string; slug: string }>();
    if (!sellerRow) {
      return new Response(
        JSON.stringify({ success: false, code: 'SELLER_NOT_FOUND', error: 'Store not found.' }),
        { status: 404, headers: HEADERS }
      );
    }

    const nowIso = new Date().toISOString();
    const actor = String(auth.adminName || auth.adminRole || 'ADMIN');

    // Ensure a base config row exists for governance operations
    await env.DB.prepare(
      `INSERT OR IGNORE INTO seller_deal_hunter_configs (
        seller_id, enabled, approval_status, admin_locked, credential_mode,
        encrypted_credentials_json, admin_override_json, custom_split_json, created_at, updated_at
      ) VALUES (?, 0, 'PENDING', 0, 'PLATFORM_POOL', '', '{}', '', ?, ?)`
    )
      .bind(sellerId, nowIso, nowIso)
      .run();

    if (action === 'approve') {
      await env.DB.prepare(
        `UPDATE seller_deal_hunter_configs
         SET approval_status = 'APPROVED',
             approved_by = ?,
             approved_at = ?,
             admin_locked = 0,
             lock_reason = NULL,
             updated_at = ?
         WHERE seller_id = ?`
      )
        .bind(actor, nowIso, nowIso, sellerId)
        .run();
    } else if (action === 'reject') {
      const reason = String(body.reason || body.lock_reason || 'Did not meet Deal Hunter review criteria').trim().slice(0, 300);
      await env.DB.prepare(
        `UPDATE seller_deal_hunter_configs
         SET approval_status = 'REJECTED',
             lock_reason = ?,
             updated_at = ?
         WHERE seller_id = ?`
      )
        .bind(reason, nowIso, sellerId)
        .run();
    } else if (action === 'lock' || action === 'hot_lock') {
      const reason = String(body.lock_reason || body.reason || 'Emergency locked by Marketplace Administrator').trim().slice(0, 300);
      await env.DB.prepare(
        `UPDATE seller_deal_hunter_configs
         SET admin_locked = 1,
             lock_reason = ?,
             updated_at = ?
         WHERE seller_id = ?`
      )
        .bind(reason, nowIso, sellerId)
        .run();
    } else if (action === 'unlock') {
      await env.DB.prepare(
        `UPDATE seller_deal_hunter_configs
         SET admin_locked = 0,
             lock_reason = NULL,
             updated_at = ?
         WHERE seller_id = ?`
      )
        .bind(nowIso, sellerId)
        .run();
    } else if (action === 'override') {
      const existing = await env.DB.prepare(
        'SELECT admin_override_json, custom_split_json FROM seller_deal_hunter_configs WHERE seller_id = ? LIMIT 1'
      )
        .bind(sellerId)
        .first<{ admin_override_json: string; custom_split_json: string }>();

      let nextOverrideJson = existing?.admin_override_json || '{}';
      if (body.clear_admin_override === true) {
        nextOverrideJson = '{}';
      } else if (body.admin_override && typeof body.admin_override === 'object') {
        const cleanOverride: Partial<DealHunterMechanisms> = {};
        const keys: Array<keyof DealHunterMechanisms> = [
          'internal_shop_match',
          'cross_platform_compare',
          'core_cashback',
          'hidden_vouchers',
          'video_live_deals',
        ];
        for (const k of keys) {
          const val =
            typeof body.admin_override[k] === 'boolean'
              ? body.admin_override[k]
              : body.admin_override[`mech_${k}`];
          if (typeof val === 'boolean') {
            cleanOverride[k] = val;
          }
        }
        nextOverrideJson = JSON.stringify(cleanOverride);
      }

      let nextCustomSplitJson = existing?.custom_split_json || '';
      if (body.clear_custom_split === true || body.custom_split_pct === null) {
        nextCustomSplitJson = '';
      } else if (body.custom_split_pct && typeof body.custom_split_pct === 'object') {
        const sp = body.custom_split_pct;
        const platform = Math.round(Number(sp.platform ?? 0));
        const seller = Math.round(Number(sp.seller ?? 0));
        const buyer_cashback = Math.round(Number(sp.buyer_cashback ?? 0));
        if (
          !Number.isFinite(platform) ||
          !Number.isFinite(seller) ||
          !Number.isFinite(buyer_cashback) ||
          platform < 0 ||
          seller < 0 ||
          buyer_cashback < 0 ||
          platform + seller + buyer_cashback > 100
        ) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'INVALID_CUSTOM_SPLIT',
              error: 'Invalid seller commission override rates (total must be <= 100%).',
            }),
            { status: 400, headers: HEADERS }
          );
        }
        nextCustomSplitJson = JSON.stringify({ platform, seller, buyer_cashback });
      }

      await env.DB.prepare(
        `UPDATE seller_deal_hunter_configs
         SET admin_override_json = ?,
             custom_split_json = ?,
             updated_at = ?
         WHERE seller_id = ?`
      )
        .bind(nextOverrideJson, nextCustomSplitJson, nowIso, sellerId)
        .run();
    }

    await env.DB.prepare(
      `INSERT INTO security_logs (
        id, actor_name, actor_email, action, target_id, target_user, ip_address, severity, details, created_at
      ) VALUES (?, ?, '', 'DEAL_HUNTER_SELLER_GOVERNANCE', ?, ?, '', 'INFO', ?, ?)`
    )
      .bind(
        `sec_dhg_${crypto.randomUUID()}`,
        actor,
        sellerId,
        sellerRow.slug,
        JSON.stringify({ action, seller_id: sellerId, seller_slug: sellerRow.slug }),
        nowIso
      )
      .run();

    const updated = await env.DB.prepare(
      `SELECT seller_id, enabled, approval_status, approved_by, approved_at,
              admin_locked, lock_reason, credential_mode,
              mech_internal_shop_match, mech_cross_platform_compare, mech_core_cashback,
              mech_hidden_vouchers, mech_video_live_deals,
              admin_override_json, custom_split_json, updated_at
       FROM seller_deal_hunter_configs WHERE seller_id = ? LIMIT 1`
    )
      .bind(sellerId)
      .first();

    return new Response(JSON.stringify({ success: true, action, config: updated }), {
      status: 200,
      headers: HEADERS,
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, code: 'GOVERNANCE_FAILED', error: err?.message || 'Failed to update sub-seller status.' }),
      { status: 500, headers: HEADERS }
    );
  }
};

export const onRequestPut = onRequestPatch;

export const onRequest: PagesFunction<Env> = async (context) => {
  const method = context.request.method.toUpperCase();
  if (method === 'OPTIONS') return onRequestOptions(context);
  if (method === 'GET' || method === 'HEAD') return onRequestGet(context);
  if (method === 'PATCH' || method === 'PUT') return onRequestPatch(context);
  return methodNotAllowed();
};
