import { verifyAdminAuth } from '../../../services/mission_service';
import {
  DEAL_HUNTER_PROVIDER_IDS,
  DealHunterError,
  DealHunterProviderRow,
  DealProviderId,
  SellerGatewayConfigError,
  buildMaskedCredentialsSummary,
  decryptCredentialsMap,
  encryptCredentialsMap,
  ensureDealHunterSchema,
  getDealHunterGlobalPolicy,
  testDealHunterProviderConnection,
} from '../../../services/deal_hunter_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_API_KEY?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const ALLOW_METHODS = 'GET, HEAD, PUT, POST, OPTIONS';
const ALLOWED_PROVIDER_CREDENTIAL_FIELDS = new Set<string>([
  'api_key',
  'api_secret',
  'app_id',
  'app_secret',
  'app_key',
  'access_token',
  'utm_source',
  'accesstrade_utm_source',
  'campaign_id',
  'shopee_affiliate_id',
  'tiktok_affiliate_id',
  'postback_secret',
  'webhook_secret',
]);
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

async function loadAdminSettingsView(db: D1Database, env: Env) {
  const [policy, providersRes] = await Promise.all([
    getDealHunterGlobalPolicy(db),
    db
      .prepare('SELECT * FROM deal_hunter_providers ORDER BY provider_id ASC')
      .all<DealHunterProviderRow>(),
  ]);

  const safeProviders = [];
  for (const row of providersRes.results || []) {
    const masked = await buildMaskedCredentialsSummary(
      row.encrypted_credentials_json,
      env.MARKETPLACE_CODE_KEY
    );
    safeProviders.push({
      provider_id: row.provider_id,
      enabled: Number(row.enabled) === 1,
      commission_default_pct: Number(row.commission_default_pct || 0),
      auto_settle_postback: Number(row.auto_settle_postback) === 1,
      last_health_status: row.last_health_status || 'NOT_CONFIGURED',
      has_credentials: masked.has_credentials,
      configured_fields: masked.configured_fields,
      credentials_masked: masked.masked_fields,
      updated_at: row.updated_at,
    });
  }

  return {
    success: true,
    settings: policy,
    providers: safeProviders,
  };
}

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
    const payload = await loadAdminSettingsView(env.DB, env);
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
      JSON.stringify({ success: false, code: 'INTERNAL_ERROR', error: err?.message || 'Failed to load Deal Hunter settings.' }),
      { status: 500, headers: HEADERS }
    );
  }
};

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  if (request.method.toUpperCase() !== 'PUT') return methodNotAllowed();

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

    const nowIso = new Date().toISOString();
    const stmts: D1PreparedStatement[] = [];
    const settingsIn = body.settings && typeof body.settings === 'object' ? { ...body, ...body.settings } : body;

    const boolKeys: Array<[string, string]> = [
      ['master_enabled', 'deal_hunter_master_enabled'],
      ['public_page_enabled', 'deal_hunter_public_page_enabled'],
      ['require_seller_approval', 'deal_hunter_require_seller_approval'],
      ['allow_seller_custom_keys', 'deal_hunter_allow_seller_custom_keys'],
      ['allow_cross_mall_in_subshop', 'deal_hunter_allow_cross_mall_in_subshop'],
    ];

    for (const [prop, dbKey] of boolKeys) {
      if (typeof settingsIn[prop] === 'boolean') {
        stmts.push(
          env.DB.prepare(
            `INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
          ).bind(dbKey, settingsIn[prop] ? 'true' : 'false', nowIso)
        );
      }
    }

    const mechsObj =
      settingsIn.mechanisms && typeof settingsIn.mechanisms === 'object'
        ? settingsIn.mechanisms
        : settingsIn;
    const mechKeys: Array<[string, string]> = [
      ['internal_shop_match', 'deal_hunter_mech_internal_shop_match'],
      ['cross_platform_compare', 'deal_hunter_mech_cross_platform_compare'],
      ['core_cashback', 'deal_hunter_mech_core_cashback'],
      ['hidden_vouchers', 'deal_hunter_mech_hidden_vouchers'],
      ['video_live_deals', 'deal_hunter_mech_video_live_deals'],
    ];
    for (const [mProp, dbKey] of mechKeys) {
      const val =
        typeof mechsObj[mProp] === 'boolean'
          ? mechsObj[mProp]
          : typeof settingsIn[`mech_${mProp}`] === 'boolean'
            ? settingsIn[`mech_${mProp}`]
            : undefined;
      if (typeof val === 'boolean') {
        stmts.push(
          env.DB.prepare(
            `INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
          ).bind(dbKey, val ? 'true' : 'false', nowIso)
        );
      }
    }

    if (settingsIn.split_pct && typeof settingsIn.split_pct === 'object') {
      const sp = settingsIn.split_pct;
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
            code: 'INVALID_SPLIT_PCT',
            error: 'Invalid commission split rates (sum of platform + seller + buyer_cashback must be between 0% and 100%).',
          }),
          { status: 400, headers: HEADERS }
        );
      }
      stmts.push(
        env.DB.prepare(
          `INSERT INTO system_settings (key, value, updated_at) VALUES ('deal_hunter_split_json', ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
        ).bind(JSON.stringify({ platform, seller, buyer_cashback }), nowIso)
      );
    }

    // Provider configuration updates (supports single `provider` object or `providers` array)
    const providerUpdates: any[] = Array.isArray(body.providers)
      ? body.providers
      : body.provider && typeof body.provider === 'object'
        ? [body.provider]
        : body.provider_id
          ? [body]
          : [];

    for (const pu of providerUpdates) {
      const pid = String(pu?.provider_id || '').trim().toUpperCase() as DealProviderId;
      if (!DEAL_HUNTER_PROVIDER_IDS.includes(pid)) {
        return new Response(
          JSON.stringify({ success: false, code: 'INVALID_PROVIDER_ID', error: `Invalid provider ID ${pid}.` }),
          { status: 400, headers: HEADERS }
        );
      }

      const existingProv = await env.DB.prepare(
        'SELECT * FROM deal_hunter_providers WHERE provider_id = ? LIMIT 1'
      )
        .bind(pid)
        .first<DealHunterProviderRow>();

      // Normalize & whitelist incoming credential keys FIRST (blocks whitespace/case key-smuggling like " postback_secret ")
      const incomingCreds: Record<string, string> = {};
      if (pu.credentials !== undefined && pu.credentials !== null) {
        if (typeof pu.credentials !== 'object' || Array.isArray(pu.credentials)) {
          return new Response(
            JSON.stringify({ success: false, code: 'INVALID_CREDENTIALS_OBJECT', error: 'Invalid credentials field.' }),
            { status: 400, headers: HEADERS }
          );
        }
        for (const [rawKey, rawVal] of Object.entries(pu.credentials)) {
          const normKey = String(rawKey || '').trim().toLowerCase();
          if (!normKey) continue;
          if (!ALLOWED_PROVIDER_CREDENTIAL_FIELDS.has(normKey)) {
            return new Response(
              JSON.stringify({
                success: false,
                code: 'INVALID_CREDENTIAL_FIELD',
                error: `Credential key "${normKey}" is not in the allowlist.`,
              }),
              { status: 400, headers: HEADERS }
            );
          }
          if (typeof rawVal === 'string' && rawVal.trim()) {
            incomingCreds[normKey] = rawVal.trim().slice(0, 1024);
          }
        }
      }

      const nextEnabled =
        typeof pu.enabled === 'boolean'
          ? pu.enabled
            ? 1
            : 0
          : pu.enabled === 1 || pu.enabled === 0
            ? Number(pu.enabled)
            : existingProv
              ? Number(existingProv.enabled)
              : 0;

      let nextComm = Number(existingProv?.commission_default_pct ?? 8.0);
      if (pu.commission_default_pct !== undefined && pu.commission_default_pct !== null && pu.commission_default_pct !== '') {
        const parsedComm = Number(pu.commission_default_pct);
        if (!Number.isFinite(parsedComm) || parsedComm < 0 || parsedComm > 80) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'INVALID_COMMISSION_PCT',
              error: 'Default provider commission rate must be a valid number between 0 and 80%.',
            }),
            { status: 400, headers: HEADERS }
          );
        }
        nextComm = parsedComm;
      }

      const hasAutoSettleField = pu.auto_settle_postback !== undefined;
      let nextAutoSettle = existingProv ? Number(existingProv.auto_settle_postback) : 0;
      if (hasAutoSettleField) {
        if (pu.auto_settle_postback === true || pu.auto_settle_postback === 1 || pu.auto_settle_postback === '1' || pu.auto_settle_postback === 'true') {
          nextAutoSettle = 1;
        } else if (pu.auto_settle_postback === false || pu.auto_settle_postback === 0 || pu.auto_settle_postback === '0' || pu.auto_settle_postback === 'false') {
          nextAutoSettle = 0;
        } else {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'INVALID_AUTO_SETTLE_FLAG',
              error: 'Invalid auto_settle_postback field.',
            }),
            { status: 400, headers: HEADERS }
          );
        }
      }

      let prevCredsMap: Record<string, string> = {};
      if (existingProv?.encrypted_credentials_json && env.MARKETPLACE_CODE_KEY && env.MARKETPLACE_CODE_KEY.trim().length >= 16) {
        prevCredsMap = await decryptCredentialsMap(
          existingProv.encrypted_credentials_json,
          env.MARKETPLACE_CODE_KEY
        ).catch(() => ({}));
      }
      const existingHadSecretOrAutoSettle =
        Number(existingProv?.auto_settle_postback || 0) === 1 ||
        Boolean(prevCredsMap.postback_secret || prevCredsMap.webhook_secret) ||
        Boolean(existingProv?.encrypted_credentials_json && (!env.MARKETPLACE_CODE_KEY || env.MARKETPLACE_CODE_KEY.trim().length < 16));

      // P0 RBAC Guard: Require Tier-0 DEAL_HUNTER_SETTLE whenever touching postback secrets,
      // mutating auto_settle_postback, enabling an auto-settling provider, or clearing secret-bearing credentials!
      const touchesPostbackSecret = Boolean(incomingCreds.postback_secret || incomingCreds.webhook_secret);
      const requiresTier0Settle =
        touchesPostbackSecret ||
        hasAutoSettleField ||
        (nextEnabled === 1 && nextAutoSettle === 1) ||
        (pu.clear_credentials === true && existingHadSecretOrAutoSettle);

      if (requiresTier0Settle) {
        const settleAuth = await verifyAdminAuth(request, env as any, 'DEAL_HUNTER_SETTLE');
        if (!settleAuth.authorized) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'TIER0_SETTLE_REQUIRED',
              error:
                'Tier-0 DEAL_HUNTER_SETTLE permission required to configure postback auto-settlement or rotate/delete the Postback Secret.',
            }),
            { status: settleAuth.statusCode || 403, headers: HEADERS }
          );
        }
      }

      let nextEncrypted = existingProv?.encrypted_credentials_json || '';
      if (pu.clear_credentials === true) {
        nextEncrypted = '';
      } else if (Object.keys(incomingCreds).length > 0) {
        nextEncrypted = await encryptCredentialsMap(
          { ...prevCredsMap, ...incomingCreds },
          env.MARKETPLACE_CODE_KEY
        );
      }

      const nextHealth =
        pid === 'D1_CATALOG'
          ? nextEnabled
            ? 'ACTIVE_D1_VAULT'
            : 'DISABLED'
          : nextEncrypted
            ? 'CONFIGURED_ENCRYPTED'
            : 'NOT_CONFIGURED';

      stmts.push(
        env.DB.prepare(
          `INSERT INTO deal_hunter_providers (
            provider_id, enabled, encrypted_credentials_json, commission_default_pct,
            auto_settle_postback, last_health_status, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(provider_id) DO UPDATE SET
            enabled = excluded.enabled,
            encrypted_credentials_json = excluded.encrypted_credentials_json,
            commission_default_pct = excluded.commission_default_pct,
            auto_settle_postback = excluded.auto_settle_postback,
            last_health_status = excluded.last_health_status,
            updated_at = excluded.updated_at`
        ).bind(pid, nextEnabled, nextEncrypted, nextComm, nextAutoSettle, nextHealth, nowIso)
      );
    }

    stmts.push(
      env.DB.prepare(
        `INSERT INTO security_logs (
          id, actor_name, actor_email, action, target_id, target_user, ip_address, severity, details, created_at
        ) VALUES (?, ?, '', 'DEAL_HUNTER_SETTINGS_UPDATED', 'deal_hunter_settings', '', '', 'INFO', ?, ?)`
      ).bind(
        `sec_dhs_${crypto.randomUUID()}`,
        String(auth.adminName || auth.adminRole || 'ADMIN'),
        JSON.stringify({
          updated_keys: Object.keys(settingsIn).filter((k) => k !== 'credentials' && k !== 'provider' && k !== 'providers'),
          updated_providers: providerUpdates.map((p) => p?.provider_id),
        }),
        nowIso
      )
    );

    if (stmts.length > 0) {
      await env.DB.batch(stmts);
    }

    const payload = await loadAdminSettingsView(env.DB, env);
    return new Response(JSON.stringify(payload), { status: 200, headers: HEADERS });
  } catch (err: any) {
    if (err instanceof DealHunterError || err instanceof SellerGatewayConfigError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.httpStatus, headers: HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, code: 'UPDATE_FAILED', error: err?.message || 'Failed to save Deal Hunter settings.' }),
      { status: 500, headers: HEADERS }
    );
  }
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  if (request.method.toUpperCase() !== 'POST') return methodNotAllowed();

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

    const body = await request.json().catch(() => ({} as any));
    const pid = String(body?.provider_id || '').trim().toUpperCase() as DealProviderId;
    if (!DEAL_HUNTER_PROVIDER_IDS.includes(pid)) {
      return new Response(
        JSON.stringify({ success: false, code: 'INVALID_PROVIDER_ID', error: 'Invalid provider ID for connection test.' }),
        { status: 400, headers: HEADERS }
      );
    }

    const testResult = await testDealHunterProviderConnection(env.DB, env, pid);
    return new Response(
      JSON.stringify({
        success: true,
        provider_id: pid,
        health_status: testResult.status_label,
        ...testResult,
      }),
      { status: 200, headers: HEADERS }
    );
  } catch (err: any) {
    if (err instanceof DealHunterError || err instanceof SellerGatewayConfigError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.httpStatus, headers: HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, code: 'TEST_FAILED', error: err?.message || 'Failed to test API provider connection.' }),
      { status: 500, headers: HEADERS }
    );
  }
};

export const onRequest: PagesFunction<Env> = async (context) => {
  const method = context.request.method.toUpperCase();
  if (method === 'OPTIONS') return onRequestOptions(context);
  if (method === 'GET' || method === 'HEAD') return onRequestGet(context);
  if (method === 'PUT') return onRequestPut(context);
  if (method === 'POST') return onRequestPost(context);
  return methodNotAllowed();
};
