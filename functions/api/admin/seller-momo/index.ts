import { invalidateCatalogEdgeCache } from '../../../services/cache_service';
import { logAdminAudit } from '../../../services/d1_service';
import { getMarketplaceConfig } from '../../../services/marketplace_service';
import { verifyAdminAuth } from '../../../services/mission_service';
import { ensureSellerMomoSchema, refundMomoTransaction, SellerMomoConfigRow } from '../../../services/seller_momo_service';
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
 * Admin Seller MoMo Gateway Router (/api/admin/seller-momo/*)
 * - GET /api/admin/seller-momo: KPIs + policy + configured stores (secrets masked) + transactions
 * - PUT /api/admin/seller-momo/policy: Toggle platform-wide & update estimated MoMo fee %
 * - POST /api/admin/seller-momo/:sellerId/lock: Emergency lock/unlock MoMo gateway for a store
 */
export async function handleAdminSellerMomoRequest(
  context: { request: Request; env: Env },
  segments: string[]
): Promise<Response> {
  const { request, env } = context;
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return onRequestOptions(context as any);

  try {
    await ensureSellerMomoSchema(env.DB);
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

    // 1. GET /api/admin/seller-momo
    if (method === 'GET' && segments.length === 0) {
      const mConfig = await getMarketplaceConfig(env.DB);

      const [configsRes, txsRes, kpiRow, openExRow] = await Promise.all([
        env.DB.prepare(`
          SELECT
            c.seller_id, c.shop_id, c.partner_code,
            c.access_key_prefix, c.secret_key_prefix,
            CASE WHEN c.access_key_encrypted IS NOT NULL AND c.access_key_encrypted != '' THEN 1 ELSE 0 END AS has_access_key,
            CASE WHEN c.secret_key_encrypted IS NOT NULL AND c.secret_key_encrypted != '' THEN 1 ELSE 0 END AS has_secret_key,
            CASE WHEN c.webhook_secret_hash IS NOT NULL AND c.webhook_secret_hash != '' THEN 1 ELSE 0 END AS has_webhook_secret,
            c.environment, c.is_active, c.admin_locked, c.admin_lock_reason,
            c.connection_verified, c.last_verified_at, c.last_webhook_at,
            c.unauth_fail_count_1h, c.fee_debt_core,
            c.total_orders, c.total_volume_vnd, c.total_fee_vnd,
            c.created_at, c.updated_at,
            s.name AS seller_name, s.slug AS seller_slug, s.status AS seller_status
          FROM seller_momo_config c
          LEFT JOIN sellers s ON s.id = c.seller_id
          ORDER BY c.updated_at DESC
          LIMIT 200
        `).all<any>(),
        env.DB.prepare(`
          SELECT
            t.id, t.order_id, t.parent_order_id, t.shop_id, t.buyer_member_id,
            t.amount_vnd, t.gateway_trans_id, t.request_id, t.pay_type,
            t.gateway_fee_vnd, t.status, t.exception_code,
            t.seller_resolution_note, t.created_at,
            s.name AS seller_name, s.slug AS seller_slug
          FROM seller_momo_transactions t
          LEFT JOIN sellers s ON s.id = t.shop_id
          ORDER BY t.created_at DESC
          LIMIT 150
        `).all<any>(),
        env.DB.prepare(`
          SELECT
            COUNT(*) AS total_configured,
            SUM(CASE WHEN is_active = 1 AND admin_locked = 0 THEN 1 ELSE 0 END) AS active_gateways,
            SUM(CASE WHEN admin_locked = 1 THEN 1 ELSE 0 END) AS locked_gateways,
            SUM(COALESCE(total_orders, 0)) AS total_momo_orders,
            SUM(COALESCE(total_volume_vnd, 0)) AS total_momo_volume_vnd,
            SUM(COALESCE(total_fee_vnd, 0)) AS total_momo_fee_vnd
          FROM seller_momo_config
        `).first<any>(),
        env.DB.prepare(`
          SELECT COUNT(*) AS cnt
          FROM seller_momo_transactions
          WHERE status IN ('UNDERPAID', 'AMOUNT_MISMATCH', 'EXPIRED_PAYMENT', 'DUPLICATE_PAYMENT', 'UNMATCHED', 'PENDING_MANUAL_CODE', 'FAILED')
        `).first<{ cnt: number }>(),
      ]);

      return new Response(
        JSON.stringify({
          success: true,
          policy: {
            direct_momo_global_enabled: mConfig.direct_momo_global_enabled !== false,
            momo_estimated_fee_pct: Number(mConfig.momo_estimated_fee_pct ?? 1.5),
          },
          kpi: {
            total_configured: Number(kpiRow?.total_configured || 0),
            active_gateways: Number(kpiRow?.active_gateways || 0),
            locked_gateways: Number(kpiRow?.locked_gateways || 0),
            total_momo_orders: Number(kpiRow?.total_momo_orders || 0),
            total_momo_volume_vnd: Number(kpiRow?.total_momo_volume_vnd || 0),
            total_momo_fee_vnd: Number(kpiRow?.total_momo_fee_vnd || 0),
            open_exceptions: Number(openExRow?.cnt || 0),
          },
          configs: configsRes?.results || [],
          transactions: txsRes?.results || [],
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 2. PUT /api/admin/seller-momo/policy
    if (method === 'PUT' && segments.length === 1 && segments[0] === 'policy') {
      const body = (await request.json().catch(() => ({}))) as any;
      const current = await getMarketplaceConfig(env.DB);
      const nextConfig = {
        ...current,
        direct_momo_global_enabled:
          typeof body.direct_momo_global_enabled === 'boolean'
            ? body.direct_momo_global_enabled
            : current.direct_momo_global_enabled,
        momo_estimated_fee_pct:
          body.momo_estimated_fee_pct !== undefined && Number.isFinite(Number(body.momo_estimated_fee_pct))
            ? Math.min(10, Math.max(0, Number(body.momo_estimated_fee_pct)))
            : current.momo_estimated_fee_pct,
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
        action: 'ADMIN_SELLER_MOMO_POLICY_UPDATED',
        targetId: 'wcg_marketplace_config_v1',
        details: {
          direct_momo_global_enabled: nextConfig.direct_momo_global_enabled,
          momo_estimated_fee_pct: nextConfig.momo_estimated_fee_pct,
        },
      }).catch(() => {});

      return new Response(
        JSON.stringify({
          success: true,
          message: 'Updated platform-wide Seller MoMo Gateway policy.',
          policy: {
            direct_momo_global_enabled: nextConfig.direct_momo_global_enabled,
            momo_estimated_fee_pct: nextConfig.momo_estimated_fee_pct,
          },
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 3. POST /api/admin/seller-momo/:sellerId/lock
    if (method === 'POST' && segments.length === 2 && segments[1] === 'lock') {
      const targetSellerId = segments[0];
      const body = (await request.json().catch(() => ({}))) as any;
      const locked = Boolean(body.locked);
      const reason = String(body.reason || '').trim();
      const nowIso = new Date().toISOString();

      const existing = await env.DB.prepare(
        'SELECT seller_id, admin_locked FROM seller_momo_config WHERE seller_id = ? LIMIT 1'
      )
        .bind(targetSellerId)
        .first<{ seller_id: string; admin_locked?: number }>();

      if (!existing) {
        return new Response(
          JSON.stringify({ success: false, error: 'This store has not initialized a direct MoMo configuration.' }),
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const wasAlreadyLocked = Number(existing.admin_locked || 0) === 1;
      let duplicateLockSkipped = false;

      if (locked) {
        const lockRes: any = await env.DB.prepare(`
          UPDATE seller_momo_config
          SET admin_locked = 1,
              admin_lock_reason = ?,
              is_active = 0,
              updated_at = ?
          WHERE seller_id = ? AND COALESCE(admin_locked, 0) = 0
        `)
          .bind(reason || 'Emergency MoMo gateway lock by administrator', nowIso, targetSellerId)
          .run();

        const transitioned = Number(lockRes?.meta?.changes ?? lockRes?.changes ?? 0) > 0;
        duplicateLockSkipped = wasAlreadyLocked || !transitioned;

        if (duplicateLockSkipped) {
          await env.DB.prepare(`
            UPDATE seller_momo_config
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
            "SELECT COUNT(*) AS cnt FROM trust_score_logs WHERE entity_type = 'SELLER' AND entity_id = ? AND reason_code = 'MOMO_ADMIN_LOCKED'"
          )
            .bind(targetSellerId)
            .first<{ cnt?: number }>()
            .catch(() => ({ cnt: 0 }));
          const lockSeq = Number(prevLocksRow?.cnt || 0) + 1;
          await applyTrustScoreChange(env.DB, {
            entityType: 'SELLER',
            entityId: targetSellerId,
            delta: -15,
            reasonCode: 'MOMO_ADMIN_LOCKED',
            reasonText: reason ? `Emergency Direct MoMo gateway lock: ${reason}` : 'Administrator emergency locked Direct MoMo gateway',
            counterpartyId: '',
            refType: 'SELLER_MOMO',
            refId: targetSellerId,
            actorId: adminActor,
            idempotencyKey: `momo_admin_locked:${targetSellerId}:lock_${lockSeq}`,
          }).catch((err) => {
            logTrustHookFailure('adminSellerMomoLock', err, { targetSellerId, lockSeq });
          });
        }
      } else {
        await env.DB.prepare(`
          UPDATE seller_momo_config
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
            ? 'ADMIN_SELLER_MOMO_LOCK_DUPLICATE_SKIPPED'
            : 'ADMIN_SELLER_MOMO_LOCKED'
          : 'ADMIN_SELLER_MOMO_UNLOCKED',
        targetId: targetSellerId,
        details: { locked, reason, duplicate_lock_skipped: duplicateLockSkipped },
      }).catch(() => {});

      return new Response(
        JSON.stringify({
          success: true,
          message: locked
            ? `Emergency locked direct MoMo gateway for store ${targetSellerId}.`
            : `Unlocked direct MoMo gateway for store ${targetSellerId}.`,
          seller_id: targetSellerId,
          admin_locked: locked,
          already_locked: locked ? duplicateLockSkipped : false,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 4. POST /api/admin/seller-momo/transactions/:txId/refund — One-time MoMo refund via API v2
    if (method === 'POST' && segments.length === 3 && segments[0] === 'transactions' && segments[2] === 'refund') {
      const txId = decodeURIComponent(segments[1]);
      const body = (await request.json().catch(() => ({}))) as any;
      const note = String(body.note || 'Administrator refunded duplicate MoMo transaction').trim();

      const txRow = await env.DB.prepare('SELECT * FROM seller_momo_transactions WHERE id = ? LIMIT 1')
        .bind(txId)
        .first<any>();
      if (!txRow) {
        return new Response(JSON.stringify({ success: false, error: 'MoMo transaction not found.' }), { status: 404, headers: CORS_HEADERS });
      }
      if (txRow.status === 'REFUNDED' || txRow.status === 'REFUNDING') {
        return new Response(
          JSON.stringify({
            success: false,
            error: txRow.status === 'REFUNDING'
              ? 'This transaction is currently being refunded by another request.'
              : 'This transaction was already refunded.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      const originalStatus = String(txRow.status || '');
      if (!['DUPLICATE_PAYMENT', 'EXPIRED_PAYMENT', 'UNDERPAID', 'AMOUNT_MISMATCH', 'UNMATCHED'].includes(originalStatus)) {
        return new Response(
          JSON.stringify({ success: false, error: 'MoMo refunds are only supported for exception or duplicate payment transactions.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const cfg = await env.DB.prepare('SELECT * FROM seller_momo_config WHERE seller_id = ? LIMIT 1')
        .bind(txRow.shop_id)
        .first<SellerMomoConfigRow>();
      if (!cfg) {
        return new Response(JSON.stringify({ success: false, error: 'Store MoMo configuration not found.' }), { status: 404, headers: CORS_HEADERS });
      }

      const stableRefundReqId =
        String(txRow.refund_request_id || '').trim() ||
        `MMRF-${String(txRow.id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28)}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

      const casLock: any = await env.DB.prepare(`
        UPDATE seller_momo_transactions
        SET status = 'REFUNDING',
            refund_request_id = COALESCE(NULLIF(refund_request_id, ''), ?)
        WHERE id = ?
          AND status IN ('DUPLICATE_PAYMENT', 'EXPIRED_PAYMENT', 'UNDERPAID', 'AMOUNT_MISMATCH', 'UNMATCHED')
      `)
        .bind(stableRefundReqId, txRow.id)
        .run();

      if (Number(casLock?.meta?.changes ?? casLock?.changes ?? 0) !== 1) {
        return new Response(
          JSON.stringify({ success: false, error: 'Transaction is being refunded or already refunded by another operation.' }),
          { status: 409, headers: CORS_HEADERS }
        );
      }

      const revertAdminRefundLock = async () => {
        await env.DB.prepare(`
          UPDATE seller_momo_transactions
          SET status = ?
          WHERE id = ? AND status = 'REFUNDING'
        `)
          .bind(originalStatus, txRow.id)
          .run()
          .catch(() => {});
      };

      const refundRandBytes = new Uint8Array(3);
      crypto.getRandomValues(refundRandBytes);
      const refundRandHex = Array.from(refundRandBytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
      const refundOrderId = `MMRF-${Date.now()}-${refundRandHex}`;
      let refundRes: Awaited<ReturnType<typeof refundMomoTransaction>>;
      try {
        refundRes = await refundMomoTransaction({
          cfg,
          secretKeyMaster: env.MARKETPLACE_CODE_KEY,
          orderId: refundOrderId,
          transId: txRow.gateway_trans_id,
          amountVnd: Number(txRow.amount_vnd || 0),
          description: note,
          requestId: stableRefundReqId,
        });
      } catch (refundErr) {
        await revertAdminRefundLock();
        throw refundErr;
      }

      if (!refundRes.success) {
        await revertAdminRefundLock();
        return new Response(
          JSON.stringify({
            success: false,
            error: refundRes.message,
            result_code: refundRes.resultCode,
            request_id: refundRes.requestId,
          }),
          { status: 502, headers: CORS_HEADERS }
        );
      }

      const resolvedNote = `${note} (MoMo Refund req=${refundRes.requestId}${refundRes.refundTransId ? `, refundTransId=${refundRes.refundTransId}` : ''})`;
      await env.DB.prepare(`
        UPDATE seller_momo_transactions
        SET status = 'REFUNDED',
            exception_code = 'REFUNDED_BY_ADMIN',
            refund_request_id = ?,
            seller_resolution_note = ?
        WHERE id = ? AND status = 'REFUNDING'
      `)
        .bind(refundRes.requestId, resolvedNote, txRow.id)
        .run();

      await logAdminAudit(env.DB, {
        actorName: adminActor,
        action: 'ADMIN_MOMO_TRANSACTION_REFUNDED',
        targetId: txRow.id,
        details: {
          shop_id: txRow.shop_id,
          gateway_trans_id: txRow.gateway_trans_id,
          amount_vnd: txRow.amount_vnd,
          refund_request_id: refundRes.requestId,
          refund_trans_id: refundRes.refundTransId || null,
        },
      }).catch(() => {});

      return new Response(
        JSON.stringify({
          success: true,
          message: `Refunded MoMo ${Number(txRow.amount_vnd || 0).toLocaleString('vi-VN')} VND for transaction ${txRow.gateway_trans_id}.`,
          refund_request_id: refundRes.requestId,
          refund_trans_id: refundRes.refundTransId || null,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 5. POST /api/admin/seller-momo/transactions/:txId/resolve — Mark manually refunded / resolved
    if (method === 'POST' && segments.length === 3 && segments[0] === 'transactions' && segments[2] === 'resolve') {
      const txId = decodeURIComponent(segments[1]);
      const body = (await request.json().catch(() => ({}))) as any;
      const note = String(body.note || 'Administrator confirmed out-of-band MoMo refund / resolution').trim();

      const txRow = await env.DB.prepare('SELECT id, shop_id, gateway_trans_id, status FROM seller_momo_transactions WHERE id = ? LIMIT 1')
        .bind(txId)
        .first<any>();
      if (!txRow) {
        return new Response(JSON.stringify({ success: false, error: 'MoMo transaction not found.' }), { status: 404, headers: CORS_HEADERS });
      }

      await env.DB.prepare(`
        UPDATE seller_momo_transactions
        SET status = 'RESOLVED',
            seller_resolution_note = ?
        WHERE id = ?
      `)
        .bind(note, txRow.id)
        .run();

      await logAdminAudit(env.DB, {
        actorName: adminActor,
        action: 'ADMIN_MOMO_TRANSACTION_RESOLVED',
        targetId: txRow.id,
        details: { shop_id: txRow.shop_id, gateway_trans_id: txRow.gateway_trans_id, prev_status: txRow.status, note },
      }).catch(() => {});

      return new Response(
        JSON.stringify({ success: true, message: 'Updated MoMo transaction resolution status.' }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({ success: false, error: 'Admin seller MoMo route not found.' }),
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
      JSON.stringify({ success: false, error: err?.message || 'Admin seller MoMo server error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
