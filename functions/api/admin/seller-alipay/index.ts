import { invalidateCatalogEdgeCache } from '../../../services/cache_service';
import { logAdminAudit } from '../../../services/d1_service';
import { getFxRates, saveFxRates } from '../../../services/fx_rate_service';
import { getMarketplaceConfig } from '../../../services/marketplace_service';
import { verifyAdminAuth } from '../../../services/mission_service';
import { ensureSellerAlipaySchema, normalizeAlipayProviderMode } from '../../../services/seller_alipay_service';
import { SellerGatewayConfigError } from '../../../services/seller_gateway_shared';
import { applyTrustScoreChange, logTrustHookFailure } from '../../../services/trust_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * Admin Seller Alipay Gateway Router (/api/admin/seller-alipay/*)
 */
export async function handleAdminSellerAlipayRequest(
  context: { request: Request; env: Env },
  segments: string[]
): Promise<Response> {
  const { request, env } = context;
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return onRequestOptions(context as any);

  try {
    await ensureSellerAlipaySchema(env.DB);
    const auth = await verifyAdminAuth(request, env as any, 'SELLER_GATEWAYS_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({
          success: false,
          error: auth.error || 'Administrator permission required (SELLER_GATEWAYS_MANAGE).',
        }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }
    const adminActor = auth.adminName || 'admin';

    // 1. GET /api/admin/seller-alipay
    if (method === 'GET' && segments.length === 0) {
      const [mConfig, fxRates, configsRes, txsRes, kpiRow, openExRow] = await Promise.all([
        getMarketplaceConfig(env.DB),
        getFxRates(env.DB),
        env.DB.prepare(`
          SELECT
            c.seller_id, c.shop_id, c.provider_mode, c.app_id, c.merchant_id,
            c.private_key_prefix, c.public_key_prefix, c.webhook_secret_prefix,
            CASE WHEN c.private_key_encrypted IS NOT NULL AND c.private_key_encrypted != '' THEN 1 ELSE 0 END AS has_private_key,
            CASE WHEN c.public_key_encrypted IS NOT NULL AND c.public_key_encrypted != '' THEN 1 ELSE 0 END AS has_public_key,
            CASE WHEN c.webhook_secret_encrypted IS NOT NULL AND c.webhook_secret_encrypted != '' THEN 1 ELSE 0 END AS has_webhook_secret,
            c.settlement_currency, c.environment, c.is_active, c.admin_locked, c.admin_lock_reason,
            c.connection_verified, c.last_verified_at, c.last_webhook_at,
            c.unauth_fail_count_1h, c.fee_debt_core,
            c.total_orders, c.total_volume_vnd, c.total_fee_vnd,
            c.created_at, c.updated_at,
            s.name AS seller_name, s.slug AS seller_slug, s.status AS seller_status
          FROM seller_alipay_config c
          LEFT JOIN sellers s ON s.id = c.seller_id
          ORDER BY c.updated_at DESC
          LIMIT 200
        `).all<any>(),
        env.DB.prepare(`
          SELECT
            t.id, t.order_id, t.parent_order_id, t.shop_id, t.buyer_member_id,
            t.provider_mode, t.amount_vnd, t.currency_foreign,
            t.expected_minor_units, t.paid_minor_units,
            t.gateway_trans_id, t.gateway_fee_vnd, t.status, t.exception_code,
            t.seller_resolution_note, t.resolved_at, t.created_at,
            s.name AS seller_name, s.slug AS seller_slug
          FROM seller_alipay_transactions t
          LEFT JOIN sellers s ON s.id = t.shop_id
          ORDER BY t.created_at DESC
          LIMIT 150
        `).all<any>(),
        env.DB.prepare(`
          SELECT
            COUNT(*) AS total_configured,
            SUM(CASE WHEN is_active = 1 AND admin_locked = 0 THEN 1 ELSE 0 END) AS active_gateways,
            SUM(CASE WHEN admin_locked = 1 THEN 1 ELSE 0 END) AS locked_gateways,
            SUM(COALESCE(total_orders, 0)) AS total_alipay_orders,
            SUM(COALESCE(total_volume_vnd, 0)) AS total_alipay_volume_vnd,
            SUM(COALESCE(total_fee_vnd, 0)) AS total_alipay_fee_vnd
          FROM seller_alipay_config
        `).first<any>(),
        env.DB.prepare(`
          SELECT COUNT(*) AS cnt
          FROM seller_alipay_transactions
          WHERE status IN ('AMOUNT_MISMATCH', 'EXPIRED_PAYMENT', 'DUPLICATE_PAYMENT', 'UNMATCHED', 'PENDING_MANUAL_CODE', 'FAILED')
        `).first<{ cnt: number }>(),
      ]);

      return new Response(
        JSON.stringify({
          success: true,
          policy: {
            direct_alipay_global_enabled: mConfig.direct_alipay_global_enabled !== false,
            alipay_estimated_fee_pct: Number(mConfig.alipay_estimated_fee_pct ?? 2.9),
            fx_rates: fxRates,
          },
          kpi: {
            total_configured: Number(kpiRow?.total_configured || 0),
            active_gateways: Number(kpiRow?.active_gateways || 0),
            locked_gateways: Number(kpiRow?.locked_gateways || 0),
            total_alipay_orders: Number(kpiRow?.total_alipay_orders || 0),
            total_alipay_volume_vnd: Number(kpiRow?.total_alipay_volume_vnd || 0),
            total_alipay_fee_vnd: Number(kpiRow?.total_alipay_fee_vnd || 0),
            open_exceptions: Number(openExRow?.cnt || 0),
          },
          configs: (configsRes?.results || []).map((r: any) => ({
            ...r,
            provider_mode: normalizeAlipayProviderMode(r.provider_mode),
          })),
          transactions: txsRes?.results || [],
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 2. PUT /api/admin/seller-alipay/policy
    if (method === 'PUT' && segments.length === 1 && segments[0] === 'policy') {
      const body = (await request.json().catch(() => ({}))) as any;

      let updatedFx = await getFxRates(env.DB);
      if (
        body.vnd_per_cny !== undefined ||
        body.vnd_per_usd !== undefined ||
        body.fx_spread_pct !== undefined
      ) {
        updatedFx = await saveFxRates(env.DB, {
          vnd_per_cny: body.vnd_per_cny,
          vnd_per_usd: body.vnd_per_usd,
          fx_spread_pct: body.fx_spread_pct,
        });
      }

      const current = await getMarketplaceConfig(env.DB);
      const nextConfig = {
        ...current,
        direct_alipay_global_enabled:
          typeof body.direct_alipay_global_enabled === 'boolean'
            ? body.direct_alipay_global_enabled
            : current.direct_alipay_global_enabled,
        alipay_estimated_fee_pct:
          body.alipay_estimated_fee_pct !== undefined && Number.isFinite(Number(body.alipay_estimated_fee_pct))
            ? Math.min(20, Math.max(0, Number(body.alipay_estimated_fee_pct)))
            : current.alipay_estimated_fee_pct,
      };

      await env.DB.prepare(`
        INSERT INTO system_settings (key, value, updated_at)
        VALUES ('wcg_marketplace_config_v1', ?, datetime('now'))
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `)
        .bind(JSON.stringify(nextConfig))
        .run();

      await invalidateCatalogEdgeCache(context as any, request, env as any).catch(() => {});
      await logAdminAudit(env.DB, {
        actorName: adminActor,
        action: 'ADMIN_SELLER_ALIPAY_POLICY_UPDATED',
        targetId: 'wcg_marketplace_config_v1',
        details: {
          direct_alipay_global_enabled: nextConfig.direct_alipay_global_enabled,
          alipay_estimated_fee_pct: nextConfig.alipay_estimated_fee_pct,
          fx_rates: updatedFx,
        },
      }).catch(() => {});

      return new Response(
        JSON.stringify({
          success: true,
          message: 'Updated platform-wide Alipay Gateway policy & FX rates.',
          policy: {
            direct_alipay_global_enabled: nextConfig.direct_alipay_global_enabled,
            alipay_estimated_fee_pct: nextConfig.alipay_estimated_fee_pct,
            fx_rates: updatedFx,
          },
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 3. POST /api/admin/seller-alipay/:sellerId/lock
    if (method === 'POST' && segments.length === 2 && segments[1] === 'lock') {
      const targetSellerId = decodeURIComponent(segments[0]);
      const body = (await request.json().catch(() => ({}))) as any;
      const locked = Boolean(body.locked);
      const reason = String(body.reason || '').trim();
      const nowIso = new Date().toISOString();

      const existing = await env.DB.prepare(
        'SELECT seller_id, admin_locked FROM seller_alipay_config WHERE seller_id = ? LIMIT 1'
      )
        .bind(targetSellerId)
        .first<{ seller_id: string; admin_locked?: number }>();

      if (!existing) {
        return new Response(
          JSON.stringify({ success: false, error: 'This store has not initialized a direct Alipay configuration.' }),
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const wasAlreadyLocked = Number(existing.admin_locked || 0) === 1;
      let duplicateLockSkipped = false;

      if (locked) {
        const lockRes: any = await env.DB.prepare(`
          UPDATE seller_alipay_config
          SET admin_locked = 1,
              admin_lock_reason = ?,
              is_active = 0,
              updated_at = ?
          WHERE seller_id = ? AND COALESCE(admin_locked, 0) = 0
        `)
          .bind(reason || 'Emergency Alipay gateway lock by administrator', nowIso, targetSellerId)
          .run();

        const transitioned = Number(lockRes?.meta?.changes ?? lockRes?.changes ?? 0) > 0;
        duplicateLockSkipped = wasAlreadyLocked || !transitioned;

        if (duplicateLockSkipped) {
          await env.DB.prepare(`
            UPDATE seller_alipay_config
            SET admin_lock_reason = COALESCE(?, admin_lock_reason),
                is_active = 0,
                updated_at = ?
            WHERE seller_id = ?
          `)
            .bind(reason || null, nowIso, targetSellerId)
            .run()
            .catch(() => {});
        } else {
          const prevLocksRow = await env.DB.prepare(
            "SELECT COUNT(*) AS cnt FROM trust_score_logs WHERE entity_type = 'SELLER' AND entity_id = ? AND reason_code = 'ALIPAY_ADMIN_LOCKED'"
          )
            .bind(targetSellerId)
            .first<{ cnt?: number }>()
            .catch(() => ({ cnt: 0 }));
          const lockSeq = Number(prevLocksRow?.cnt || 0) + 1;
          await applyTrustScoreChange(env.DB, {
            entityType: 'SELLER',
            entityId: targetSellerId,
            delta: -15,
            reasonCode: 'ALIPAY_ADMIN_LOCKED',
            reasonText: reason ? `Emergency Direct Alipay gateway lock: ${reason}` : 'Administrator emergency locked Direct Alipay gateway',
            counterpartyId: '',
            refType: 'SELLER_ALIPAY',
            refId: targetSellerId,
            actorId: adminActor,
            idempotencyKey: `alipay_admin_locked:${targetSellerId}:lock_${lockSeq}`,
          }).catch((err) => {
            logTrustHookFailure('adminSellerAlipayLock', err, { targetSellerId, lockSeq });
          });
        }
      } else {
        await env.DB.prepare(`
          UPDATE seller_alipay_config
          SET admin_locked = 0,
              admin_lock_reason = NULL,
              updated_at = ?
          WHERE seller_id = ?
        `)
          .bind(nowIso, targetSellerId)
          .run();
      }

      await invalidateCatalogEdgeCache(context as any, request, env as any).catch(() => {});
      await logAdminAudit(env.DB, {
        actorName: adminActor,
        action: locked
          ? duplicateLockSkipped
            ? 'ADMIN_SELLER_ALIPAY_LOCK_DUPLICATE_SKIPPED'
            : 'ADMIN_SELLER_ALIPAY_LOCKED'
          : 'ADMIN_SELLER_ALIPAY_UNLOCKED',
        targetId: targetSellerId,
        details: { locked, reason, duplicate_lock_skipped: duplicateLockSkipped },
      }).catch(() => {});

      return new Response(
        JSON.stringify({
          success: true,
          message: locked
            ? `Emergency locked Alipay gateway for store ${targetSellerId}.`
            : `Unlocked Alipay gateway for store ${targetSellerId}.`,
          seller_id: targetSellerId,
          admin_locked: locked,
          already_locked: locked ? duplicateLockSkipped : false,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 4. POST /api/admin/seller-alipay/transactions/:txId/resolve
    if (method === 'POST' && segments.length === 3 && segments[0] === 'transactions' && segments[2] === 'resolve') {
      const txId = decodeURIComponent(segments[1]);
      const body = (await request.json().catch(() => ({}))) as any;
      const note = String(body.note || 'Administrator confirmed Alipay transaction has been handled').trim();

      const txRow = await env.DB.prepare(
        'SELECT id, shop_id, gateway_trans_id, status FROM seller_alipay_transactions WHERE id = ? LIMIT 1'
      )
        .bind(txId)
        .first<any>();
      if (!txRow) {
        return new Response(
          JSON.stringify({ success: false, error: 'Alipay transaction not found.' }),
          { status: 404, headers: CORS_HEADERS }
        );
      }

      await env.DB.prepare(`
        UPDATE seller_alipay_transactions
        SET status = 'RESOLVED',
            seller_resolution_note = ?,
            resolved_at = ?
        WHERE id = ?
      `)
        .bind(note, new Date().toISOString(), txRow.id)
        .run();

      await logAdminAudit(env.DB, {
        actorName: adminActor,
        action: 'ADMIN_ALIPAY_TRANSACTION_RESOLVED',
        targetId: txRow.id,
        details: { shop_id: txRow.shop_id, gateway_trans_id: txRow.gateway_trans_id, prev_status: txRow.status, note },
      }).catch(() => {});

      return new Response(
        JSON.stringify({ success: true, message: 'Updated Alipay transaction resolution status.' }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({ success: false, error: 'Admin seller Alipay route not found.' }),
      { status: 404, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    if (err instanceof SellerGatewayConfigError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.httpStatus || 500, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Admin seller Alipay server error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
