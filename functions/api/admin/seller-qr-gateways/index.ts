/**
 * Admin Universal QR Gateways API — GET / PUT /api/admin/seller-qr-gateways (Phase 8.3)
 * - ISSUE-424: Verify Admin auth (SELLER_GATEWAYS_MANAGE) at handler entry.
 * - Supports locking/unlocking admin_locked with immediate seller RAM cache invalidation and security_logs audit.
 */
import { logAdminAudit } from '../../../services/d1_service';
import { getFxRates } from '../../../services/fx_rate_service';
import { verifyAdminAuth } from '../../../services/mission_service';
import { invalidateSellerPaymentCountryCache } from '../../../services/payment_country_service';
import {
  type SellerQrGatewayRow,
  invalidateSellerUniversalQrCache,
  serializeSellerQrGatewayPublic,
} from '../../../services/seller_universal_qr_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key',
  'Cache-Control': 'no-store',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const auth = await verifyAdminAuth(request, env as any, 'SELLER_GATEWAYS_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'SELLER_GATEWAYS_MANAGE permission required.' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const origin = new URL(request.url).origin;
    const [gatewaysRes, intentsRes, fxRates] = await Promise.all([
      env.DB.prepare(`
        SELECT g.*, s.name AS seller_name, s.slug AS seller_slug, s.status AS seller_status
        FROM seller_qr_gateways g
        LEFT JOIN sellers s ON s.id = g.seller_id
        ORDER BY g.updated_at DESC
        LIMIT 200
      `).all<SellerQrGatewayRow & { seller_name?: string; seller_slug?: string; seller_status?: string }>(),
      env.DB.prepare(`
        SELECT id, parent_order_id, seller_id, provider_code, preset_code, settlement_currency,
               amount_core, payable_minor_amount, paid_minor_amount, status, payment_memo_code, created_at
        FROM seller_qr_payment_intents
        ORDER BY created_at DESC
        LIMIT 100
      `).all<any>(),
      getFxRates(env.DB, { bypassCache: true }),
    ]);

    const gateways = (gatewaysRes?.results || []).map((row) => ({
      ...serializeSellerQrGatewayPublic(row, origin),
      seller_name: row.seller_name || row.seller_id,
      seller_slug: row.seller_slug || '',
      seller_status: row.seller_status || '',
    }));

    return new Response(
      JSON.stringify({
        success: true,
        gateways,
        recent_intents: intentsRes?.results || [],
        fx_rates: fxRates,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to load Universal QR gateways.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const auth = await verifyAdminAuth(request, env as any, 'SELLER_GATEWAYS_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'SELLER_GATEWAYS_MANAGE permission required.' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => null)) as any;
    const gatewayId = String(body?.gateway_id || body?.id || '').trim();
    if (!gatewayId) {
      return new Response(JSON.stringify({ success: false, error: 'Missing gateway_id.' }), { status: 400, headers: CORS_HEADERS });
    }

    const existing = await env.DB.prepare('SELECT * FROM seller_qr_gateways WHERE id = ? LIMIT 1')
      .bind(gatewayId)
      .first<SellerQrGatewayRow>();
    if (!existing) {
      return new Response(JSON.stringify({ success: false, error: 'QR gateway not found.' }), { status: 404, headers: CORS_HEADERS });
    }

    const adminLocked = body.admin_locked === true || Number(body.admin_locked) === 1 ? 1 : 0;
    const lockReason = adminLocked ? String(body.admin_lock_reason || 'Locked by Admin').trim().slice(0, 240) : null;
    const nowIso = new Date().toISOString();

    await env.DB.prepare(
      'UPDATE seller_qr_gateways SET admin_locked = ?, admin_lock_reason = ?, updated_at = ? WHERE id = ?'
    )
      .bind(adminLocked, lockReason, nowIso, gatewayId)
      .run();

    // Immediately evict seller RAM cache & payment-country/catalog cache so locked webhooks & flags sync with 0 delay
    invalidateSellerUniversalQrCache(existing.seller_id);
    const sellerSlugRow = await env.DB.prepare('SELECT slug FROM sellers WHERE id = ? LIMIT 1')
      .bind(existing.seller_id)
      .first<{ slug?: string }>()
      .catch(() => null);
    await invalidateSellerPaymentCountryCache(context, request, env, sellerSlugRow?.slug || null).catch(() => {});

    await logAdminAudit(env.DB, {
      actorName: auth.adminName || 'admin',
      action: adminLocked ? 'ADMIN_QR_GATEWAY_LOCKED' : 'ADMIN_QR_GATEWAY_UNLOCKED',
      targetId: gatewayId,
      severity: adminLocked ? 'WARN' : 'INFO',
      details: JSON.stringify({
        seller_id: existing.seller_id,
        provider_code: existing.provider_code,
        preset_code: existing.preset_code,
        admin_locked: adminLocked,
        admin_lock_reason: lockReason,
      }),
    });

    return new Response(
      JSON.stringify({
        success: true,
        gateway_id: gatewayId,
        admin_locked: adminLocked === 1,
        admin_lock_reason: lockReason,
        message: adminLocked ? 'Locked Universal QR gateway and cleared cache immediately.' : 'Unlocked Universal QR gateway.',
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to update QR gateway lock status.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
