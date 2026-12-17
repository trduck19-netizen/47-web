import { ensureSchemaUpgrades, logAdminAudit } from '../../../services/d1_service';
import { verifyAdminAuth } from '../../../services/mission_service';
import {
  maskCarrierSecret,
  resolveShippingCredentials,
  saveShippingCarrierConfig,
  ShippingCarrierConfigError,
  ShippingCarrierEnv,
} from '../../../services/shipping_carrier_service';

interface Env extends ShippingCarrierEnv {
  DB: D1Database;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key',
  'Cache-Control': 'private, no-store',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

function buildPublicView(creds: Awaited<ReturnType<typeof resolveShippingCredentials>>, origin: string) {
  const base = origin.replace(/\/+$/, '');
  return {
    mode: creds.mode,
    defaultCarrier: creds.defaultCarrier,
    activeCarriers: creds.activeCarriers,
    ghtkToken: maskCarrierSecret(creds.ghtkToken),
    ghtkConfigured: Boolean(creds.ghtkToken),
    ghtkSource: creds.ghtkSource,
    ghnToken: maskCarrierSecret(creds.ghnToken),
    ghnShopId: creds.ghnShopId,
    ghnFromDistrictId: creds.ghnFromDistrictId,
    ghnConfigured: Boolean(creds.ghnToken && creds.ghnShopId),
    ghnSource: creds.ghnSource,
    vtpToken: maskCarrierSecret(creds.vtpToken),
    vtpUsername: creds.vtpUsername,
    vtpConfigured: Boolean(creds.vtpToken),
    vtpSource: creds.vtpSource,
    webhookSecret: maskCarrierSecret(creds.webhookSecret),
    webhookSecretConfigured: Boolean(creds.webhookSecret),
    webhookSecretSource: creds.webhookSecretSource,
    webhookUrls: {
      GHTK: `${base}/api/webhooks/shipping/ghtk`,
      GHN: `${base}/api/webhooks/shipping/ghn`,
      VTP: `${base}/api/webhooks/shipping/vtp`,
    },
    webhookUrlHints: {
      GHTK: `${base}/api/webhooks/shipping/ghtk?secret=<SHIPPING_WEBHOOK_SECRET>`,
      GHN: `${base}/api/webhooks/shipping/ghn?secret=<SHIPPING_WEBHOOK_SECRET>`,
      VTP: `${base}/api/webhooks/shipping/vtp?secret=<SHIPPING_WEBHOOK_SECRET>`,
    },
    senderName: creds.senderName,
    senderPhone: creds.senderPhone,
    senderAddress: creds.senderAddress,
    senderProvince: creds.senderProvince,
    senderDistrict: creds.senderDistrict,
    senderWard: creds.senderWard,
    updatedAt: creds.updatedAt || null,
  };
}

/**
 * GET /api/admin/shipping/config
 * Return shipping carrier configuration (tokens masked) + plug-and-play status
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database not available' }), { status: 500, headers: CORS_HEADERS });
    }
    const auth = await verifyAdminAuth(request, env as any, 'SHIPPING_FULL');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Shipping administrator permission required (SHIPPING_FULL).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);
    const creds = await resolveShippingCredentials(env);
    const origin = 'https://universal-mall-shop.pages.dev';

    return new Response(
      JSON.stringify({
        success: true,
        config: buildPublicView(creds, origin),
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to load shipping configuration.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * PUT /api/admin/shipping/config
 * Encrypt with AES-256-GCM (Rule 10.2 Fail-Closed) and store GHTK / GHN / Viettel Post config in D1
 */
export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database not available' }), { status: 500, headers: CORS_HEADERS });
    }
    const auth = await verifyAdminAuth(request, env as any, 'CARRIER_API_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Carrier API configuration permission required (CARRIER_API_MANAGE).' }),
        { status: auth.statusCode || 403, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);
    const body = (await request.json().catch(() => null)) as any;
    if (!body || typeof body !== 'object') {
      return new Response(JSON.stringify({ success: false, error: 'JSON payload required' }), { status: 400, headers: CORS_HEADERS });
    }

    const updated = await saveShippingCarrierConfig(env, body);
    await logAdminAudit(env.DB, {
      actorName: auth.adminName || 'Admin',
      action: 'UPDATE_SHIPPING_CARRIER_CONFIG',
      details: {
        mode: updated.mode,
        defaultCarrier: updated.defaultCarrier,
        ghtkConfigured: Boolean(updated.ghtkToken),
        ghnConfigured: Boolean(updated.ghnToken && updated.ghnShopId),
        vtpConfigured: Boolean(updated.vtpToken),
        webhookSecretConfigured: Boolean(updated.webhookSecret),
      },
    }).catch(() => {});

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Encrypted and saved shipping carrier configuration to Cloudflare D1 successfully.',
        config: buildPublicView(updated, 'https://universal-mall-shop.pages.dev'),
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    if (err instanceof ShippingCarrierConfigError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.httpStatus, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to save shipping configuration.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
