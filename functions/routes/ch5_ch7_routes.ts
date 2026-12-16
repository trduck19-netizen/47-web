import type { WorkerRouteContext } from './route_types';
import { handleBuyerMcpRequest, handleStoreScopedMcpRequest } from './mcp_buyer_routes';
import { handleSellerMcpRequest } from './mcp_seller_routes';
import { handleBountyRoutes } from './bounty_routes';
import { handleSignedDownloadRoute } from '../services/r2_digital_delivery_service';
import { handleIpCopyrightReportRoute } from '../services/contract_sla_service';
import { handleZeroResultDemandRoute } from '../services/hybrid_search_service';
import { handleUserAiApprovalsRoute } from '../services/agent_hitl_service';
import { handleAdminDrBackupRoute } from '../services/d1_backup_service';
import { handleAdminAiMarketplaceKpisRoute } from '../services/ai_marketplace_kpi_service';
import {
  handleProductTrialRequestRoute,
  handleTrialPreviewDownloadRoute,
} from '../services/product_trial_service';
import { handleUserPushSubscriptionsRoute } from '../services/web_push_vapid_service';
import { verifyMemberAuth } from '../services/mission_service';
import { settleSubscriptionCycleFromX402Direct } from '../services/billing_service';

/**
 * Modular router for MCP, Bounties, Chặng 5 (R2 Downloads, IP Copyright Reports,
 * Zero-Result Search Demand, HITL Approvals, AI KPIs & DR Backup), and Chặng 7
 * (One-Tap Product Trials & RFC 8291 Web Push PWA Subscriptions).
 * Extracted from functions/_worker.ts to keep the Edge Worker entrypoint <= 3600 lines.
 */
export async function handleCh5Ch7Routes(routeCtx: WorkerRouteContext): Promise<Response | null> {
  const { context, pathname } = routeCtx;
  const { request, env } = context;

  // 26. Model Context Protocol (MCP) JSON-RPC 2.0 Endpoints (Buyer, Seller & Per-Shop)
  if (pathname === '/api/mcp/buyer') return await handleBuyerMcpRequest(routeCtx);
  if (pathname === '/api/mcp/seller') return await handleSellerMcpRequest(routeCtx);
  const matchStoreMcp = pathname.match(/^\/api\/mcp\/stores\/([^/]+)$/);
  if (matchStoreMcp) {
    return await handleStoreScopedMcpRequest(routeCtx, decodeURIComponent(matchStoreMcp[1]));
  }

  // 27. Buyer Bounty Board (/api/bounties, /api/bounties/*)
  const bountyRes = await handleBountyRoutes(request, env as any, pathname);
  if (bountyRes) return bountyRes;

  // 27b. Cloudflare R2 Signed Digital File Downloads (Đợt 5.1)
  const matchSignedDownload = pathname.match(/^\/api\/downloads\/([^/]+)(\/sign)?$/);
  if (matchSignedDownload) {
    return await handleSignedDownloadRoute(
      request,
      env as any,
      decodeURIComponent(matchSignedDownload[1]),
      Boolean(matchSignedDownload[2])
    );
  }

  // 27c. IP Copyright Reports (Đợt 5.2)
  if (pathname === '/api/ip-copyright-reports') {
    return await handleIpCopyrightReportRoute(request, env as any);
  }

  // 27d. Admin Zero-Result Search Demand Stats (Đợt 5.3)
  if (pathname === '/api/admin/search-demand') {
    return await handleZeroResultDemandRoute(request, env as any, 'admin');
  }

  // 27e. Human-in-the-Loop Agent Action Approvals — Interactive Web Session ONLY (Đợt 5.4)
  if (pathname === '/api/user/ai-approvals') {
    return await handleUserAiApprovalsRoute(request, env as any);
  }
  const matchAiApprovalAction = pathname.match(/^\/api\/user\/ai-approvals\/([^/]+)\/(approve|reject)$/);
  if (matchAiApprovalAction) {
    return await handleUserAiApprovalsRoute(
      request,
      env as any,
      decodeURIComponent(matchAiApprovalAction[1]),
      matchAiApprovalAction[2]
    );
  }

  // 27f. Admin AI & Marketplace KPIs + Encrypted DR Backup (Đợt 5.5)
  if (pathname === '/api/admin/analytics/ai-marketplace-kpis') {
    return await handleAdminAiMarketplaceKpisRoute(request, env as any);
  }
  if (pathname === '/api/admin/dr-backup') {
    return await handleAdminDrBackupRoute(request, env as any);
  }

  // 27g. One-Tap Product Trials (Đợt 7.1)
  const matchTrialRequest = pathname.match(/^\/api\/trials\/products\/([^/]+)$/);
  if (matchTrialRequest) {
    return await handleProductTrialRequestRoute(
      request,
      env as any,
      decodeURIComponent(matchTrialRequest[1])
    );
  }
  const matchTrialPreview = pathname.match(/^\/api\/trials\/preview\/([^/]+)$/);
  if (matchTrialPreview) {
    return await handleTrialPreviewDownloadRoute(
      request,
      env as any,
      decodeURIComponent(matchTrialPreview[1])
    );
  }

  // 27h. Web Push PWA Subscriptions (Đợt 7.4 — RFC 8291 + VAPID)
  if (pathname === '/api/user/push-subscriptions/vapid-public-key') {
    return await handleUserPushSubscriptionsRoute(request, env as any, true);
  }
  if (pathname === '/api/user/push-subscriptions') {
    return await handleUserPushSubscriptionsRoute(request, env as any, false);
  }

  // 27i. X402_DIRECT Recurring Subscription Cycle #2+ Renewal (Đợt P2 #17)
  const matchX402Renew = pathname.match(/^\/api\/billing\/subscriptions\/([^/]+)\/x402-renew$/);
  if (matchX402Renew) {
    const cors = {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Cache-Control': 'no-store',
    };
    const m = request.method.toUpperCase();
    if (m === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (m !== 'POST') {
      return new Response(JSON.stringify({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method Not Allowed' }), {
        status: 405,
        headers: cors,
      });
    }
    const auth = await verifyMemberAuth(request, env as any);
    if (!auth.authorized || !auth.member) {
      return new Response(JSON.stringify({ success: false, code: 'UNAUTHORIZED', error: auth.error || 'Unauthorized' }), {
        status: 401,
        headers: cors,
      });
    }
    const db = (env as any)?.DB as D1Database | undefined;
    if (!db) {
      return new Response(JSON.stringify({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable.' }), {
        status: 503,
        headers: cors,
      });
    }
    const subId = decodeURIComponent(matchX402Renew[1]);
    const sub = await db
      .prepare('SELECT id, seller_id, buyer_member_id, unit_price_core FROM seller_billing_subscriptions WHERE id = ? LIMIT 1')
      .bind(subId)
      .first<{ id: string; seller_id: string; buyer_member_id: string; unit_price_core: number }>()
      .catch(() => null);
    if (!sub) {
      return new Response(JSON.stringify({ success: false, code: 'SUBSCRIPTION_NOT_FOUND', error: 'Subscription not found.' }), {
        status: 404,
        headers: cors,
      });
    }
    if (String(sub.buyer_member_id) !== String(auth.member.id)) {
      return new Response(JSON.stringify({ success: false, code: 'FORBIDDEN', error: 'Forbidden' }), {
        status: 403,
        headers: cors,
      });
    }
    const body = (await request.json().catch(() => null)) as any;
    const txHash = String(body?.tx_hash || body?.txHash || '').trim();
    const network = String(body?.network || 'BASE_USDC').trim();
    if (!txHash) {
      return new Response(JSON.stringify({ success: false, code: 'MISSING_TX_HASH', error: 'tx_hash is required.' }), {
        status: 400,
        headers: cors,
      });
    }
    let cycleId = String(body?.cycle_id || body?.cycleId || '').trim();
    let amountVnd = Number(body?.amount_vnd ?? body?.amountVnd ?? 0);
    if (!cycleId) {
      const pendingCycle = await db
        .prepare(
          `SELECT id, amount_vnd FROM seller_billing_cycles
           WHERE subscription_id = ? AND status IN ('PENDING', 'OVERDUE')
           ORDER BY cycle_no ASC LIMIT 1`
        )
        .bind(sub.id)
        .first<{ id: string; amount_vnd: number }>()
        .catch(() => null);
      if (!pendingCycle) {
        return new Response(JSON.stringify({ success: false, code: 'NO_PENDING_CYCLE', error: 'No pending billing cycle to renew.' }), {
          status: 404,
          headers: cors,
        });
      }
      cycleId = pendingCycle.id;
      if (!(amountVnd > 0)) amountVnd = Number(pendingCycle.amount_vnd || sub.unit_price_core || 0);
    } else if (!(amountVnd > 0)) {
      const cycRow = await db
        .prepare('SELECT amount_vnd FROM seller_billing_cycles WHERE id = ? AND subscription_id = ? LIMIT 1')
        .bind(cycleId, sub.id)
        .first<{ amount_vnd: number }>()
        .catch(() => null);
      if (!cycRow) {
        return new Response(JSON.stringify({ success: false, code: 'BILLING_CYCLE_NOT_FOUND', error: 'Billing cycle not found for subscription.' }), {
          status: 404,
          headers: cors,
        });
      }
      amountVnd = Number(cycRow.amount_vnd || sub.unit_price_core || 0);
    }

    const res = await settleSubscriptionCycleFromX402Direct(db, env as any, {
      sellerId: sub.seller_id,
      cycleId,
      invoiceMemoCode: body?.invoice_memo_code ? String(body.invoice_memo_code) : undefined,
      txHash,
      network,
      amountVnd,
    });
    if (!res.ok) {
      const status =
        res.code === 'X402_TX_ALREADY_USED' || res.code === 'X402_TX_REPLAY'
          ? 409
          : res.code === 'X402_RPC_UNREACHABLE'
          ? 502
          : 400;
      return new Response(JSON.stringify({ success: false, code: res.code || 'X402_RENEW_FAILED', error: res.code }), {
        status,
        headers: cors,
      });
    }
    return new Response(JSON.stringify({ success: true, ...res }), { status: 200, headers: cors });
  }

  return null;
}
