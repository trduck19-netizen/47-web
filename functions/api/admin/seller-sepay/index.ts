import { verifyAdminAuth } from '../../../services/mission_service';
import { logAdminAudit } from '../../../services/d1_service';
import { getMarketplaceConfig } from '../../../services/marketplace_service';
import { ensureSellerSepaySchema } from '../../../services/seller_sepay_service';
import { invalidateCatalogEdgeCache } from '../../../services/cache_service';
import { applyTrustScoreChange, logTrustHookFailure } from '../../../services/trust_service';
import {
  adminSetBillingSubscriptionStatus,
  evaluateAndSweepBillingState,
  getAdminBillingOverview,
} from '../../../services/billing_service';

interface Env {
  DB: D1Database;
  ADMIN_API_KEY?: string;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
  JWT_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
  TELEGRAM_BOT_TOKEN?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Key, X-Sync-Key, X-Api-Key',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export async function handleAdminSellerSepayRequest(
  context: { request: Request; env: Env; waitUntil?: (p: Promise<any>) => void },
  segments: string[]
): Promise<Response> {
  const { request, env } = context;
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error: 'D1 Database is not ready.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    await ensureSellerSepaySchema(env.DB);
    const auth = await verifyAdminAuth(request, env as any, 'SELLER_SEPAY_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (SELLER_SEPAY_MANAGE).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const adminActor = auth.adminName || (auth as any).member?.username || 'Admin';

    // 1. GET /api/admin/seller-sepay — KPI overview, policy, store configs & transaction logs
    if (method === 'GET' && segments.length === 0) {
      const url = new URL(request.url);
      const txLimit = Math.min(100, Math.max(10, Number(url.searchParams.get('limit') || 50)));
      const txFilter = (url.searchParams.get('tx_filter') || 'all').toLowerCase();

      let txWhere = '';
      if (txFilter === 'exceptions') {
        txWhere = "WHERE t.status IN ('UNDERPAID', 'EXPIRED_PAYMENT', 'DUPLICATE_PAYMENT', 'UNMATCHED', 'UNAUTHORIZED', 'PENDING_MANUAL_CODE')";
      } else if (txFilter === 'success') {
        txWhere = "WHERE t.status IN ('SUCCESS', 'RESOLVED_DELIVERED', 'RESOLVED_REFUNDED_BANK')";
      }

      const [mConfig, configsRes, txsRes, kpiRow] = await Promise.all([
        getMarketplaceConfig(env.DB),
        env.DB.prepare(`
          SELECT
            ssc.seller_id, ssc.is_enabled, ssc.admin_locked, ssc.admin_lock_reason,
            ssc.bank_name, ssc.account_number, ssc.account_holder, ssc.payment_prefix,
            ssc.webhook_key_prefix, ssc.api_token_prefix, ssc.connection_verified,
            ssc.last_verified_at, ssc.last_webhook_at, ssc.unauth_fail_count_1h,
            ssc.fee_debt_core, ssc.total_direct_orders, ssc.total_direct_volume_vnd,
            ssc.updated_at,
            s.name as seller_name, s.slug as seller_slug, s.status as seller_status
          FROM seller_sepay_configs ssc
          LEFT JOIN sellers s ON s.id = ssc.seller_id
          ORDER BY ssc.updated_at DESC
          LIMIT 200
        `).all<any>(),
        env.DB.prepare(`
          SELECT t.*, s.name as seller_name, s.slug as seller_slug
          FROM seller_sepay_transactions t
          LEFT JOIN sellers s ON s.id = t.seller_id
          ${txWhere}
          ORDER BY t.created_at DESC
          LIMIT ?
        `)
          .bind(txLimit)
          .all<any>(),
        env.DB.prepare(`
          SELECT
            COUNT(*) as total_configured,
            SUM(CASE WHEN is_enabled = 1 AND admin_locked = 0 THEN 1 ELSE 0 END) as active_gateways,
            SUM(CASE WHEN admin_locked = 1 THEN 1 ELSE 0 END) as locked_gateways,
            COALESCE(SUM(total_direct_orders), 0) as total_direct_orders,
            COALESCE(SUM(total_direct_volume_vnd), 0) as total_direct_volume_vnd,
            COALESCE(SUM(fee_debt_core), 0) as total_fee_debt_core
          FROM seller_sepay_configs
        `).first<any>(),
      ]);

      const openExRow = await env.DB.prepare(`
        SELECT COUNT(*) as cnt FROM seller_sepay_transactions
        WHERE status IN ('UNDERPAID', 'EXPIRED_PAYMENT', 'DUPLICATE_PAYMENT', 'UNMATCHED', 'UNAUTHORIZED', 'PENDING_MANUAL_CODE')
      `).first<{ cnt: number }>();

      return new Response(
        JSON.stringify({
          success: true,
          policy: {
            direct_sepay_global_enabled: Boolean(mConfig.direct_sepay_global_enabled),
            direct_sepay_fee_pct: Number(mConfig.direct_sepay_fee_pct || 0),
            direct_sepay_debt_limit_core: Number(mConfig.direct_sepay_debt_limit_core || 0),
          },
          kpi: {
            total_configured: Number(kpiRow?.total_configured || 0),
            active_gateways: Number(kpiRow?.active_gateways || 0),
            locked_gateways: Number(kpiRow?.locked_gateways || 0),
            total_direct_orders: Number(kpiRow?.total_direct_orders || 0),
            total_direct_volume_vnd: Number(kpiRow?.total_direct_volume_vnd || 0),
            total_fee_debt_core: Number(kpiRow?.total_fee_debt_core || 0),
            open_exceptions: Number(openExRow?.cnt || 0),
          },
          configs: configsRes?.results || [],
          transactions: txsRes?.results || [],
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 2. PUT /api/admin/seller-sepay/policy — Update platform-wide fee % (default 0%) & credit limit
    if (method === 'PUT' && segments.length === 1 && segments[0] === 'policy') {
      const body = (await request.json().catch(() => ({}))) as any;
      const current = await getMarketplaceConfig(env.DB);
      const nextConfig = {
        ...current,
        direct_sepay_global_enabled:
          typeof body.direct_sepay_global_enabled === 'boolean'
            ? body.direct_sepay_global_enabled
            : current.direct_sepay_global_enabled,
        direct_sepay_fee_pct:
          body.direct_sepay_fee_pct !== undefined && Number.isFinite(Number(body.direct_sepay_fee_pct))
            ? Math.min(50, Math.max(0, Number(body.direct_sepay_fee_pct)))
            : current.direct_sepay_fee_pct,
        direct_sepay_debt_limit_core:
          body.direct_sepay_debt_limit_core !== undefined && Number.isFinite(Number(body.direct_sepay_debt_limit_core))
            ? Math.max(0, Math.round(Number(body.direct_sepay_debt_limit_core)))
            : current.direct_sepay_debt_limit_core,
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
        action: 'ADMIN_SELLER_SEPAY_POLICY_UPDATED',
        targetId: 'wcg_marketplace_config_v1',
        details: {
          direct_sepay_global_enabled: nextConfig.direct_sepay_global_enabled,
          direct_sepay_fee_pct: nextConfig.direct_sepay_fee_pct,
          direct_sepay_debt_limit_core: nextConfig.direct_sepay_debt_limit_core,
        },
      }).catch(() => {});

      return new Response(
        JSON.stringify({
          success: true,
          message: 'Updated platform-wide Direct Seller SePay Gateway policy.',
          policy: {
            direct_sepay_global_enabled: nextConfig.direct_sepay_global_enabled,
            direct_sepay_fee_pct: nextConfig.direct_sepay_fee_pct,
            direct_sepay_debt_limit_core: nextConfig.direct_sepay_debt_limit_core,
          },
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 3. POST /api/admin/seller-sepay/:sellerId/lock — Emergency lock / unlock SePay gateway for a store
    if (method === 'POST' && segments.length === 2 && segments[1] === 'lock') {
      const targetSellerId = segments[0];
      const body = (await request.json().catch(() => ({}))) as any;
      const locked = Boolean(body.locked);
      const reason = String(body.reason || '').trim();
      const nowIso = new Date().toISOString();

      const existing = await env.DB.prepare('SELECT seller_id, admin_locked FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
        .bind(targetSellerId)
        .first<{ seller_id: string; admin_locked?: number }>();

      if (!existing) {
        return new Response(
          JSON.stringify({ success: false, error: 'This store has not initialized a direct SePay configuration.' }),
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const wasAlreadyLocked = Number(existing.admin_locked || 0) === 1;
      let duplicateLockSkipped = false;

      if (locked) {
        const lockRes: any = await env.DB.prepare(`
          UPDATE seller_sepay_configs
          SET admin_locked = ?,
              admin_lock_reason = ?,
              is_enabled = CASE WHEN ? = 1 THEN 0 ELSE is_enabled END,
              updated_at = ?
          WHERE seller_id = ? AND COALESCE(admin_locked, 0) = 0
        `)
          .bind(1, reason || 'Emergency locked by administrator', 1, nowIso, targetSellerId)
          .run();

        const transitioned = Number(lockRes?.meta?.changes ?? lockRes?.changes ?? 0) > 0;
        duplicateLockSkipped = wasAlreadyLocked || !transitioned;

        if (duplicateLockSkipped) {
          await env.DB.prepare(`
            UPDATE seller_sepay_configs
            SET admin_lock_reason = COALESCE(?, admin_lock_reason),
                is_enabled = 0,
                updated_at = ?
            WHERE seller_id = ?
          `)
            .bind(reason || null, nowIso, targetSellerId)
            .run()
            .catch(() => {});
        } else {
          const prevLocksRow = await env.DB
            .prepare("SELECT COUNT(*) AS cnt FROM trust_score_logs WHERE entity_type = 'SELLER' AND entity_id = ? AND reason_code = 'SEPAY_ADMIN_LOCKED'")
            .bind(targetSellerId)
            .first<{ cnt?: number }>()
            .catch(() => ({ cnt: 0 }));
          const lockSeq = Number(prevLocksRow?.cnt || 0) + 1;
          await applyTrustScoreChange(env.DB, {
            entityType: 'SELLER',
            entityId: targetSellerId,
            delta: -15,
            reasonCode: 'SEPAY_ADMIN_LOCKED',
            reasonText: reason ? `Emergency Direct SePay gateway lock: ${reason}` : 'Administrator emergency locked Direct SePay gateway',
            counterpartyId: '',
            refType: 'SELLER_SEPAY',
            refId: targetSellerId,
            actorId: adminActor,
            idempotencyKey: `sepay_admin_locked:${targetSellerId}:lock_${lockSeq}`,
          }).catch((err) => {
            logTrustHookFailure('adminSellerSepayLock', err, { targetSellerId, lockSeq });
          });
        }
      } else {
        await env.DB.prepare(`
          UPDATE seller_sepay_configs
          SET admin_locked = ?,
              admin_lock_reason = ?,
              updated_at = ?
          WHERE seller_id = ?
        `)
          .bind(0, null, nowIso, targetSellerId)
          .run();
      }

      await invalidateCatalogEdgeCache(context as any, request, env as any).catch(() => {});

      await logAdminAudit(env.DB, {
        actorName: adminActor,
        action: locked
          ? duplicateLockSkipped
            ? 'ADMIN_SELLER_SEPAY_LOCK_DUPLICATE_SKIPPED'
            : 'ADMIN_SELLER_SEPAY_LOCKED'
          : 'ADMIN_SELLER_SEPAY_UNLOCKED',
        targetId: targetSellerId,
        details: { locked, reason, duplicate_lock_skipped: duplicateLockSkipped },
      }).catch(() => {});

      return new Response(
        JSON.stringify({
          success: true,
          message: locked
            ? duplicateLockSkipped
              ? `SePay gateway for store ${targetSellerId} is already emergency locked (skipped duplicate penalty).`
              : `Emergency locked direct SePay gateway for store ${targetSellerId}.`
            : `Unlocked direct SePay gateway for store ${targetSellerId}.`,
          seller_id: targetSellerId,
          admin_locked: locked,
          already_locked: locked ? duplicateLockSkipped : false,
          trust_penalty_skipped: locked ? duplicateLockSkipped : false,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 4. GET /api/admin/seller-sepay/billing — Daily billing overview & platform-wide alert logs
    if (method === 'GET' && segments.length === 1 && segments[0] === 'billing') {
      const url = new URL(request.url);
      const overview = await getAdminBillingOverview(env.DB, {
        status: url.searchParams.get('status') || 'all',
        eventType: url.searchParams.get('event_type') || 'all',
        sellerId: url.searchParams.get('seller_id') || '',
        q: url.searchParams.get('q') || '',
        limit: Number(url.searchParams.get('limit') || 100),
      });
      return new Response(JSON.stringify({ success: true, ...overview }), {
        status: 200,
        headers: CORS_HEADERS,
      });
    }

    // 5. POST /api/admin/seller-sepay/billing/sweep — Trigger immediate platform-wide SePay billing sweep
    if (method === 'POST' && segments.length === 2 && segments[0] === 'billing' && segments[1] === 'sweep') {
      const sweepRes = await evaluateAndSweepBillingState(env.DB, env);
      await logAdminAudit(env.DB, {
        actorName: adminActor,
        action: 'ADMIN_BILLING_MANUAL_SWEEP',
        targetId: 'seller_billing_subscriptions',
        details: sweepRes,
      }).catch(() => {});
      return new Response(JSON.stringify({ success: true, ...sweepRes }), {
        status: 200,
        headers: CORS_HEADERS,
      });
    }

    // 6. POST /api/admin/seller-sepay/billing/subscriptions/:id/status — Pause / Resume / Cancel subscription
    if (
      method === 'POST' &&
      segments.length === 4 &&
      segments[0] === 'billing' &&
      segments[1] === 'subscriptions' &&
      segments[3] === 'status'
    ) {
      const subId = segments[2];
      const body = (await request.json().catch(() => ({}))) as any;
      const nextStatus = String(body.status || '').trim().toUpperCase();
      if (!['ACTIVE', 'PAUSED', 'CANCELLED'].includes(nextStatus)) {
        return new Response(
          JSON.stringify({ success: false, error: 'Invalid status (accepted: ACTIVE, PAUSED, CANCELLED).' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const res = await adminSetBillingSubscriptionStatus(
        env.DB,
        subId,
        nextStatus as 'ACTIVE' | 'PAUSED' | 'CANCELLED',
        body.note
      );
      if (!res.ok) {
        return new Response(JSON.stringify({ success: false, code: res.code, error: res.error }), {
          status: res.httpStatus || 404,
          headers: CORS_HEADERS,
        });
      }

      await logAdminAudit(env.DB, {
        actorName: adminActor,
        action: 'ADMIN_BILLING_SUB_STATUS_UPDATED',
        targetId: subId,
        details: { status: nextStatus, note: body.note || '' },
      }).catch(() => {});

      return new Response(
        JSON.stringify({
          success: true,
          subscription: res.subscription,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({ success: false, error: 'Admin seller SePay route not found.' }),
      { status: 404, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Admin seller SePay server error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
