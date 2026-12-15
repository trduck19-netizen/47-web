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

  return null;
}
