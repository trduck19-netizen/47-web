/**
 * Extracted Admin Core & Marketplace Moderation API routes from functions/_worker.ts.
 * Preserves exact dispatch precedence and response semantics while keeping _worker.ts lean.
 */
import * as adminAuditCountersApi from '../api/admin/audit-counters';
import * as adminSepayCreditApi from '../api/admin/sepay-credit';
import * as adminTemporaryTokenApi from '../api/admin/temporary-token';
import * as adminHistoryApi from '../api/admin/history';
import * as adminAutomationStatusApi from '../api/admin/automation/status';
import * as adminAutomationTestApi from '../api/admin/automation/test';
import * as adminAutomationConfigApi from '../api/admin/automation/config';
import * as adminSuppliersIndexApi from '../api/admin/suppliers/index';
import * as adminSuppliersIdApi from '../api/admin/suppliers/[id]';
import * as adminSupplierWebhooksApi from '../api/admin/suppliers/webhooks';
import * as adminAffiliateApi from '../api/admin/affiliate/index';
import * as firstPurchaseAdminApi from '../api/admin/first-purchase';
import * as adminUtilitiesFirstPurchaseApi from '../api/admin/utilities/first-purchase';
import * as adminStoreFirstPurchaseApi from '../api/admin/store/first-purchase';
import * as auditLogAdminApi from '../api/admin/audit-log';
import * as systemReadinessAdminApi from '../api/admin/system/readiness';
import * as adminMembersAdjustBalanceApi from '../api/admin/members/adjust-balance';
import * as escalatingApi from '../api/store/escalating';

import * as adminSellersIndexApi from '../api/admin/sellers/index';
import * as adminSellersApproveApi from '../api/admin/sellers/[id]/approve';
import * as adminSellersRejectApi from '../api/admin/sellers/[id]/reject';
import * as adminSellersRequestInfoApi from '../api/admin/sellers/[id]/request-info';
import * as adminSellersSuspendApi from '../api/admin/sellers/[id]/suspend';
import * as adminSellersUnsuspendApi from '../api/admin/sellers/[id]/unsuspend';
import * as adminSellersQuotasApi from '../api/admin/sellers/[id]/quotas';
import * as adminPromoExtensionsApi from '../api/admin/promo-extensions/index';
import * as adminSellerProductsIndexApi from '../api/admin/seller-products/index';
import * as adminSellerProductsApproveApi from '../api/admin/seller-products/[id]/approve';
import * as adminSellerProductsRejectApi from '../api/admin/seller-products/[id]/reject';
import * as adminSellerProductsAiReviewApi from '../api/admin/seller-products/[id]/ai-review';
import * as adminSellerProductsAiScanApi from '../api/admin/seller-products/ai-scan-pending';
import * as adminSellerProductsIdApi from '../api/admin/seller-products/[id]/index';
import * as adminAiConfigApi from '../api/admin/ai/config';
import * as adminAiLogsApi from '../api/admin/ai/logs';
import * as adminAiKnowledgeApi from '../api/admin/ai/knowledge';
import * as adminScamRiskConfigApi from '../api/admin/scam-risk/config';
import * as adminScamRiskImportCsvApi from '../api/admin/scam-risk/import-csv';
import * as adminScamRiskLookupApi from '../api/admin/scam-risk/lookup';
import * as adminScamRiskExpireIdentifierApi from '../api/admin/scam-risk/expire-identifier';
import * as adminScamRiskQueueApi from '../api/admin/scam-risk/queue';
import * as adminScamRiskBackfillApi from '../api/admin/scam-risk/backfill';
import * as adminScamRiskLogsApi from '../api/admin/scam-risk/logs';
import * as adminScamRiskSyncQueueApi from '../api/admin/scam-risk/sync-queue';

import * as adminWalletsTransactionsApi from '../api/admin/wallets/transactions';
import * as adminWalletsMemberIdApi from '../api/admin/wallets/[memberId]';
import * as adminOrdersIndexApi from '../api/admin/orders/index';
import * as adminOrdersIdApi from '../api/admin/orders/[id]';
import * as adminOrdersRefundApi from '../api/admin/orders/[id]/refund';
import * as adminOrdersShippingApi from '../api/admin/orders/[id]/shipping';
import * as adminSepayTransactionsApi from '../api/admin/sepay/transactions';
import * as adminSepayConfigApi from '../api/admin/sepay/config';
import * as adminShippingConfigApi from '../api/admin/shipping/config';
import * as adminFreeCodesIndexApi from '../api/admin/free-codes/index';
import * as adminFreeCodesIdApi from '../api/admin/free-codes/[id]';
import * as adminSubmissionsIndexApi from '../api/admin/submissions/index';
import * as adminSubmissionsApproveApi from '../api/admin/submissions/[id]/approve';
import * as adminSubmissionsRejectApi from '../api/admin/submissions/[id]/reject';
import * as adminContentIndexApi from '../api/admin/content/index';
import * as adminContentKeyApi from '../api/admin/content/[key]';
import * as adminUtilitiesIndexApi from '../api/admin/utilities/index';
import * as adminUtilitiesIdApi from '../api/admin/utilities/[id]';
import * as adminUtilitiesStockApi from '../api/admin/utilities/[id]/stock';
import * as adminGrowthApi from '../api/admin/growth';
import * as adminDashboardStatsApi from '../api/admin/dashboard/stats';
import * as adminStoreProductCodesApi from '../api/admin/store/products/[id]/codes';
import * as adminMarketingConfigApi from '../api/admin/marketing/config';
import * as adminMarketingTriggerApi from '../api/admin/marketing/trigger';
import * as adminCrawlerSourcesApi from '../api/admin/crawler/sources';
import * as adminCrawlerSourcesIdApi from '../api/admin/crawler/sources/[id]';
import * as adminCrawlerTriggerApi from '../api/admin/crawler/trigger';
import * as adminNotificationsSubscribersApi from '../api/admin/notifications/subscribers';
import * as adminNotificationsBroadcastApi from '../api/admin/notifications/broadcast';
import * as adminNotificationsSettingsApi from '../api/admin/notifications/settings';
import * as adminSecurityLogsIndexApi from '../api/admin/security-logs/index';
import * as adminSettingsIndexApi from '../api/admin/settings/index';
import * as homepageSectionsAdminApi from '../api/admin/homepage-sections';
import * as homepageSectionsUploadImageApi from '../api/admin/homepage-sections/upload-image';
import * as homepageSectionsAiSuggestApi from '../api/admin/homepage-sections/ai-suggest';
import * as homepageSectionsAiGenerateImageApi from '../api/admin/homepage-sections/ai-generate-image';

import type { WorkerRouteContext } from './route_types';

function jsonMethodNotAllowed(): Response {
  return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), {
    status: 405,
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * Sections 8–8c-9 and 8c-11–8c-32: Core Admin Console APIs.
 * Note: Section 8c-10 (/api/admin/members/*) remains in functions/_worker.ts for Suite #15 parity.
 */
export async function handleAdminCoreRoutes(routeCtx: WorkerRouteContext): Promise<Response | null> {
  const { pathname, method } = routeCtx;
  const context: any = routeCtx.context;
  if (!pathname.startsWith('/api/admin/')) return null;

  // 8. /api/admin/migrate (PERMANENTLY LOCKED & DISABLED)
  if (pathname === '/api/admin/migrate') {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'ENDPOINT_PERMANENTLY_LOCKED',
        message: 'Route /api/admin/migrate has been permanently disabled after completing D1 migration.',
      }),
      {
        status: 403,
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
        },
      }
    );
  }

  // 8b. /api/admin/audit-counters (Counter Cache Audit & Drift Recovery)
  if (pathname === '/api/admin/audit-counters') {
    if (method === 'GET') return await adminAuditCountersApi.onRequestGet(context);
    if (method === 'POST') return await adminAuditCountersApi.onRequestPost(context);
    if (method === 'OPTIONS') return await adminAuditCountersApi.onRequestOptions(context);
  }

  // 8c. /api/admin/sepay-credit (Manual SePay Credit & Compensation)
  if (pathname === '/api/admin/sepay-credit') {
    if (method === 'POST') return await adminSepayCreditApi.onRequestPost(context);
    if (method === 'OPTIONS') return await adminSepayCreditApi.onRequestOptions(context);
  }

  // 8c-2. /api/admin/temporary-token (Temporary Audit Token Management)
  if (pathname === '/api/admin/temporary-token') {
    if (method === 'GET') return await adminTemporaryTokenApi.onRequestGet(context);
    if (method === 'POST') return await adminTemporaryTokenApi.onRequestPost(context);
    if (method === 'OPTIONS') return await adminTemporaryTokenApi.onRequestOptions(context);
  }

  // 8c-3. /api/admin/history (Soft-Delete History & Recovery API)
  if (pathname === '/api/admin/history') {
    if (method === 'GET') return await adminHistoryApi.onRequestGet(context);
    if (method === 'POST') return await adminHistoryApi.onRequestPost(context);
    if (method === 'OPTIONS') return await adminHistoryApi.onRequestOptions(context);
  }

  // 8c-4. /api/admin/first-purchase (First Purchase Offer Campaign Management API)
  if (pathname === '/api/admin/first-purchase') {
    if (method === 'OPTIONS') return await firstPurchaseAdminApi.onRequestOptions(context);
    if (method === 'POST') return await firstPurchaseAdminApi.onRequestPost(context);
    return await firstPurchaseAdminApi.onRequestGet(context);
  }

  // 8c-5. /api/admin/escalating/* (Escalating Price History, Packages & Reset API)
  if (
    pathname === '/api/admin/escalating/history' ||
    pathname === '/api/admin/escalating/reset' ||
    pathname === '/api/admin/escalating/packages'
  ) {
    if (method === 'OPTIONS') return await escalatingApi.onRequestOptions(context);
    if (method === 'POST') return await escalatingApi.onRequestPost(context);
    return await escalatingApi.onRequestGet(context);
  }

  // 8c-6. /api/admin/audit-log (Security & Audit Logs API)
  if (pathname === '/api/admin/audit-log') {
    if (method === 'OPTIONS') return await auditLogAdminApi.onRequestOptions(context);
    return await auditLogAdminApi.onRequestGet(context);
  }

  // 8c-6b. /api/admin/system/readiness (SUPER_ADMIN configuration activation readiness, booleans only)
  if (pathname === '/api/admin/system/readiness') {
    if (method === 'OPTIONS') return await systemReadinessAdminApi.onRequestOptions(context);
    if (method === 'GET') return await systemReadinessAdminApi.onRequestGet(context);
    return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json', Allow: 'GET, OPTIONS' },
    });
  }

  // 8c-7. /api/admin/members/adjust-balance (Admin Member Balance Adjustment API)
  if (pathname === '/api/admin/members/adjust-balance' || pathname === '/api/admin/members/adjust') {
    if (method === 'OPTIONS') return await adminMembersAdjustBalanceApi.onRequestOptions(context);
    if (method === 'POST') return await adminMembersAdjustBalanceApi.onRequestPost(context);
    return jsonMethodNotAllowed();
  }

  // 8c-8. /api/admin/utilities/first-purchase (Utilities First Purchase Offer Config API)
  if (
    pathname === '/api/admin/utilities/first-purchase' ||
    pathname.startsWith('/api/admin/utilities/first-purchase/')
  ) {
    if (method === 'OPTIONS') return await adminUtilitiesFirstPurchaseApi.onRequestOptions(context);
    if (method === 'PUT') return await adminUtilitiesFirstPurchaseApi.onRequestPut(context);
    if (method === 'GET') return await adminUtilitiesFirstPurchaseApi.onRequestGet(context);
    return jsonMethodNotAllowed();
  }

  // 8c-9. /api/admin/store/first-purchase (Store Products First Purchase Offer Config API)
  if (
    pathname === '/api/admin/store/first-purchase' ||
    pathname.startsWith('/api/admin/store/first-purchase/')
  ) {
    if (method === 'OPTIONS') return await adminStoreFirstPurchaseApi.onRequestOptions(context);
    if (method === 'PUT') return await adminStoreFirstPurchaseApi.onRequestPut(context);
    if (method === 'GET') return await adminStoreFirstPurchaseApi.onRequestGet(context);
    return jsonMethodNotAllowed();
  }

  // 8c-11. /api/admin/wallets (Dedicated Wallet & Ledger API)
  if (pathname === '/api/admin/wallets/transactions') {
    if (method === 'OPTIONS') return await adminWalletsTransactionsApi.onRequestOptions(context);
    if (method === 'GET') return await adminWalletsTransactionsApi.onRequestGet(context);
    return jsonMethodNotAllowed();
  }
  if (pathname.startsWith('/api/admin/wallets/')) {
    if (method === 'OPTIONS') return await adminWalletsMemberIdApi.onRequestOptions(context);
    if (method === 'GET') return await adminWalletsMemberIdApi.onRequestGet(context);
    return jsonMethodNotAllowed();
  }

  // 8c-12. /api/admin/orders (Dedicated Orders API)
  if (pathname === '/api/admin/orders') {
    if (method === 'OPTIONS') return await adminOrdersIndexApi.onRequestOptions(context);
    if (method === 'GET') return await adminOrdersIndexApi.onRequestGet(context);
    return jsonMethodNotAllowed();
  }
  if (pathname.startsWith('/api/admin/orders/')) {
    if (pathname.endsWith('/refund')) {
      if (method === 'OPTIONS') return await adminOrdersRefundApi.onRequestOptions(context);
      if (method === 'GET') return await adminOrdersRefundApi.onRequestGet(context);
      if (method === 'POST') return await adminOrdersRefundApi.onRequestPost(context);
      return jsonMethodNotAllowed();
    }
    if (pathname.endsWith('/shipping')) {
      if (method === 'OPTIONS') return await adminOrdersShippingApi.onRequestOptions(context);
      if (method === 'GET') return await adminOrdersShippingApi.onRequestGet(context);
      if (method === 'PATCH' || method === 'POST' || method === 'PUT') {
        return await adminOrdersShippingApi.onRequestPatch(context);
      }
      return jsonMethodNotAllowed();
    }
    if (method === 'OPTIONS') return await adminOrdersIdApi.onRequestOptions(context);
    if (method === 'GET') return await adminOrdersIdApi.onRequestGet(context);
    if (method === 'DELETE' && typeof (adminOrdersIdApi as { onRequestDelete?: (c: typeof context) => Promise<Response> }).onRequestDelete === 'function') {
      return await (adminOrdersIdApi as { onRequestDelete: (c: typeof context) => Promise<Response> }).onRequestDelete(context);
    }
    return jsonMethodNotAllowed();
  }

  // 8c-13. /api/admin/sepay & /api/admin/shipping/config
  if (pathname === '/api/admin/sepay/transactions') {
    if (method === 'OPTIONS') return await adminSepayTransactionsApi.onRequestOptions(context);
    if (method === 'GET') return await adminSepayTransactionsApi.onRequestGet(context);
    return jsonMethodNotAllowed();
  }
  if (pathname === '/api/admin/sepay/config') {
    if (method === 'OPTIONS') return await adminSepayConfigApi.onRequestOptions(context);
    if (method === 'GET') return await adminSepayConfigApi.onRequestGet(context);
    if (method === 'PUT') return await adminSepayConfigApi.onRequestPut(context);
    return jsonMethodNotAllowed();
  }
  if (pathname === '/api/admin/shipping/config') {
    if (method === 'OPTIONS') return await adminShippingConfigApi.onRequestOptions(context);
    if (method === 'GET') return await adminShippingConfigApi.onRequestGet(context);
    if (method === 'PUT') return await adminShippingConfigApi.onRequestPut(context);
    return jsonMethodNotAllowed();
  }

  // 8c-14. /api/admin/free-codes
  if (pathname === '/api/admin/free-codes') {
    if (method === 'OPTIONS') return await adminFreeCodesIndexApi.onRequestOptions(context);
    if (method === 'GET') return await adminFreeCodesIndexApi.onRequestGet(context);
    if (method === 'POST') return await adminFreeCodesIndexApi.onRequestPost(context);
    if (method === 'DELETE') return await adminFreeCodesIndexApi.onRequestDelete(context);
    return jsonMethodNotAllowed();
  }
  if (pathname.startsWith('/api/admin/free-codes/')) {
    if (method === 'OPTIONS') return await adminFreeCodesIdApi.onRequestOptions(context);
    if (method === 'PUT') return await adminFreeCodesIdApi.onRequestPut(context);
    if (method === 'DELETE') return await adminFreeCodesIdApi.onRequestDelete(context);
    return jsonMethodNotAllowed();
  }

  // 8c-15. /api/admin/submissions
  if (pathname === '/api/admin/submissions') {
    if (method === 'OPTIONS') return await adminSubmissionsIndexApi.onRequestOptions(context);
    if (method === 'GET') return await adminSubmissionsIndexApi.onRequestGet(context);
    return jsonMethodNotAllowed();
  }
  if (pathname.startsWith('/api/admin/submissions/')) {
    if (pathname.endsWith('/approve')) {
      if (method === 'OPTIONS') return await adminSubmissionsApproveApi.onRequestOptions(context);
      if (method === 'POST') return await adminSubmissionsApproveApi.onRequestPost(context);
      return jsonMethodNotAllowed();
    }
    if (pathname.endsWith('/reject')) {
      if (method === 'OPTIONS') return await adminSubmissionsRejectApi.onRequestOptions(context);
      if (method === 'POST') return await adminSubmissionsRejectApi.onRequestPost(context);
      return jsonMethodNotAllowed();
    }
  }

  // 8c-16. /api/admin/content
  if (pathname === '/api/admin/content') {
    if (method === 'OPTIONS') return await adminContentIndexApi.onRequestOptions(context);
    if (method === 'GET') return await adminContentIndexApi.onRequestGet(context);
    return jsonMethodNotAllowed();
  }
  if (pathname.startsWith('/api/admin/content/')) {
    if (method === 'OPTIONS') return await adminContentKeyApi.onRequestOptions(context);
    if (method === 'GET') return await adminContentKeyApi.onRequestGet(context);
    if (method === 'PUT') return await adminContentKeyApi.onRequestPut(context);
    return jsonMethodNotAllowed();
  }

  // 8c-17. /api/admin/utilities
  if (pathname === '/api/admin/utilities') {
    if (method === 'OPTIONS') return await adminUtilitiesIndexApi.onRequestOptions(context);
    if (method === 'GET') return await adminUtilitiesIndexApi.onRequestGet(context);
    if (method === 'POST') return await adminUtilitiesIndexApi.onRequestPost(context);
    return jsonMethodNotAllowed();
  }
  if (pathname.startsWith('/api/admin/utilities/')) {
    if (pathname.endsWith('/stock')) {
      if (method === 'OPTIONS') return await adminUtilitiesStockApi.onRequestOptions(context);
      if (method === 'PUT' || method === 'POST') return await adminUtilitiesStockApi.onRequestPut(context);
      return jsonMethodNotAllowed();
    }
    if (method === 'OPTIONS') return await adminUtilitiesIdApi.onRequestOptions(context);
    if (method === 'GET') return await adminUtilitiesIdApi.onRequestGet(context);
    if (method === 'PUT') return await adminUtilitiesIdApi.onRequestPut(context);
    if (method === 'DELETE') return await adminUtilitiesIdApi.onRequestDelete(context);
    return jsonMethodNotAllowed();
  }

  // 8c-18. /api/admin/growth
  if (pathname === '/api/admin/growth') {
    if (method === 'OPTIONS') return await adminGrowthApi.onRequestOptions(context);
    if (method === 'GET') return await adminGrowthApi.onRequestGet(context);
    if (method === 'PUT') return await adminGrowthApi.onRequestPut(context);
    return jsonMethodNotAllowed();
  }

  // 8c-19. /api/admin/dashboard/stats
  if (pathname === '/api/admin/dashboard/stats') {
    if (method === 'OPTIONS') return await adminDashboardStatsApi.onRequestOptions(context);
    if (method === 'GET') return await adminDashboardStatsApi.onRequestGet(context);
    return jsonMethodNotAllowed();
  }

  // 8c-20. /api/admin/store/products/:id/codes
  if (pathname.startsWith('/api/admin/store/products/') && pathname.endsWith('/codes')) {
    const productId = pathname.replace('/api/admin/store/products/', '').replace('/codes', '').trim();
    const customContext = { ...context, params: { id: productId } };
    if (method === 'OPTIONS') return await adminStoreProductCodesApi.onRequestOptions(context);
    if (method === 'GET') return await adminStoreProductCodesApi.onRequestGet(customContext);
    if (method === 'POST') return await adminStoreProductCodesApi.onRequestPost(customContext);
    if (method === 'DELETE') return await adminStoreProductCodesApi.onRequestDelete(customContext);
    return jsonMethodNotAllowed();
  }

  // 8c-21. /api/admin/marketing
  if (pathname === '/api/admin/marketing/config') {
    if (method === 'OPTIONS') return await adminMarketingConfigApi.onRequestOptions(context);
    if (method === 'GET') return await adminMarketingConfigApi.onRequestGet(context);
    if (method === 'PUT') return await adminMarketingConfigApi.onRequestPut(context);
    return jsonMethodNotAllowed();
  }
  if (pathname === '/api/admin/marketing/trigger') {
    if (method === 'OPTIONS') return await adminMarketingTriggerApi.onRequestOptions(context);
    if (method === 'POST') return await adminMarketingTriggerApi.onRequestPost(context);
    return jsonMethodNotAllowed();
  }

  // 8c-22. /api/admin/crawler
  if (pathname === '/api/admin/crawler/sources') {
    if (method === 'OPTIONS') return await adminCrawlerSourcesApi.onRequestOptions(context);
    if (method === 'GET') return await adminCrawlerSourcesApi.onRequestGet(context);
    if (method === 'POST') return await adminCrawlerSourcesApi.onRequestPost(context);
    return jsonMethodNotAllowed();
  }
  if (pathname.startsWith('/api/admin/crawler/sources/') && pathname !== '/api/admin/crawler/sources') {
    const sourceId = pathname.replace('/api/admin/crawler/sources/', '').trim();
    const customContext = { ...context, params: { id: sourceId } };
    if (method === 'OPTIONS') return await adminCrawlerSourcesIdApi.onRequestOptions(context);
    if (method === 'PUT') return await adminCrawlerSourcesIdApi.onRequestPut(customContext);
    if (method === 'DELETE') return await adminCrawlerSourcesIdApi.onRequestDelete(customContext);
    return jsonMethodNotAllowed();
  }
  if (pathname === '/api/admin/crawler/trigger') {
    if (method === 'OPTIONS') return await adminCrawlerTriggerApi.onRequestOptions(context);
    if (method === 'POST') return await adminCrawlerTriggerApi.onRequestPost(context);
    return jsonMethodNotAllowed();
  }

  // 8c-23. /api/admin/notifications
  if (pathname === '/api/admin/notifications/subscribers') {
    if (method === 'OPTIONS') return await adminNotificationsSubscribersApi.onRequestOptions(context);
    if (method === 'GET') return await adminNotificationsSubscribersApi.onRequestGet(context);
    if (method === 'DELETE') return await adminNotificationsSubscribersApi.onRequestDelete(context);
    return jsonMethodNotAllowed();
  }
  if (pathname === '/api/admin/notifications/broadcast') {
    if (method === 'OPTIONS') return await adminNotificationsBroadcastApi.onRequestOptions(context);
    if (method === 'POST') return await adminNotificationsBroadcastApi.onRequestPost(context);
    return jsonMethodNotAllowed();
  }
  if (pathname === '/api/admin/notifications/settings') {
    if (method === 'OPTIONS') return await adminNotificationsSettingsApi.onRequestOptions(context);
    if (method === 'GET') return await adminNotificationsSettingsApi.onRequestGet(context);
    if (method === 'PUT') return await adminNotificationsSettingsApi.onRequestPut(context);
    return jsonMethodNotAllowed();
  }

  // 8c-24. /api/admin/security-logs
  if (pathname === '/api/admin/security-logs') {
    if (method === 'OPTIONS') return await adminSecurityLogsIndexApi.onRequestOptions(context);
    if (method === 'GET') return await adminSecurityLogsIndexApi.onRequestGet(context);
    if (method === 'POST') return await adminSecurityLogsIndexApi.onRequestPost(context);
    return jsonMethodNotAllowed();
  }

  // 8c-25. /api/admin/settings
  if (pathname === '/api/admin/settings') {
    if (method === 'OPTIONS') return await adminSettingsIndexApi.onRequestOptions(context);
    if (method === 'GET') return await adminSettingsIndexApi.onRequestGet(context);
    if (method === 'PUT') return await adminSettingsIndexApi.onRequestPut(context);
    return jsonMethodNotAllowed();
  }

  // 8c-26..29. /api/admin/homepage-sections*
  if (pathname === '/api/admin/homepage-sections') {
    if (method === 'OPTIONS') return await homepageSectionsAdminApi.onRequestOptions(context);
    if (method === 'GET') return await homepageSectionsAdminApi.onRequestGet(context);
    if (method === 'PUT') return await homepageSectionsAdminApi.onRequestPut(context);
    return jsonMethodNotAllowed();
  }
  if (pathname === '/api/admin/homepage-sections/upload-image') {
    if (method === 'OPTIONS') return await homepageSectionsUploadImageApi.onRequestOptions(context);
    if (method === 'POST') return await homepageSectionsUploadImageApi.onRequestPost(context);
    return jsonMethodNotAllowed();
  }
  if (pathname === '/api/admin/homepage-sections/ai-suggest') {
    if (method === 'OPTIONS') return await homepageSectionsAiSuggestApi.onRequestOptions(context);
    if (method === 'POST') return await homepageSectionsAiSuggestApi.onRequestPost(context);
    return jsonMethodNotAllowed();
  }
  if (pathname === '/api/admin/homepage-sections/ai-generate-image') {
    if (method === 'OPTIONS') return await homepageSectionsAiGenerateImageApi.onRequestOptions(context);
    if (method === 'POST') return await homepageSectionsAiGenerateImageApi.onRequestPost(context);
    return jsonMethodNotAllowed();
  }

  // 8c-30. /api/admin/automation/*
  if (pathname === '/api/admin/automation/status') {
    if (method === 'OPTIONS') return await adminAutomationStatusApi.onRequestOptions(context);
    if (method === 'GET') return await adminAutomationStatusApi.onRequestGet(context);
    return jsonMethodNotAllowed();
  }
  if (pathname === '/api/admin/automation/test') {
    if (method === 'OPTIONS') return await adminAutomationTestApi.onRequestOptions(context);
    if (method === 'POST') return await adminAutomationTestApi.onRequestPost(context);
    return jsonMethodNotAllowed();
  }
  if (pathname === '/api/admin/automation/config') {
    if (method === 'OPTIONS') return await adminAutomationConfigApi.onRequestOptions(context);
    if (method === 'GET') return await adminAutomationConfigApi.onRequestGet(context);
    if (method === 'POST' || method === 'PUT') return await adminAutomationConfigApi.onRequestPost(context);
    return jsonMethodNotAllowed();
  }

  // 8c-31. /api/admin/suppliers/*
  if (pathname === '/api/admin/suppliers/webhooks' || pathname.startsWith('/api/admin/suppliers/webhooks/')) {
    const subSegs = pathname
      .slice('/api/admin/suppliers/webhooks'.length)
      .split('/')
      .filter(Boolean)
      .map((s) => decodeURIComponent(s));
    return await adminSupplierWebhooksApi.handleAdminSupplierWebhooksRequest(
      context as Parameters<typeof adminSupplierWebhooksApi.handleAdminSupplierWebhooksRequest>[0],
      subSegs
    );
  }
  if (pathname === '/api/admin/suppliers') {
    if (method === 'OPTIONS') return await adminSuppliersIndexApi.onRequestOptions(context);
    if (method === 'GET') return await adminSuppliersIndexApi.onRequestGet(context);
    if (method === 'POST') return await adminSuppliersIndexApi.onRequestPost(context);
    return jsonMethodNotAllowed();
  }
  if (pathname.startsWith('/api/admin/suppliers/')) {
    const subSegs = pathname
      .slice('/api/admin/suppliers/'.length)
      .split('/')
      .filter(Boolean)
      .map((s) => decodeURIComponent(s));
    context.params = { ...(context.params || {}), id: subSegs[0] || '' };
    return await adminSuppliersIdApi.handleAdminSupplierByIdRequest(
      context as Parameters<typeof adminSuppliersIdApi.handleAdminSupplierByIdRequest>[0],
      subSegs
    );
  }

  // 8c-32. /api/admin/affiliate/*
  if (pathname === '/api/admin/affiliate' || pathname.startsWith('/api/admin/affiliate/')) {
    const subSegs = pathname
      .slice('/api/admin/affiliate'.length)
      .split('/')
      .filter(Boolean)
      .map((s) => decodeURIComponent(s));
    return await adminAffiliateApi.handleAdminAffiliateRequest(
      context as Parameters<typeof adminAffiliateApi.handleAdminAffiliateRequest>[0],
      subSegs
    );
  }

  return null;
}

/**
 * Section 20.9: Admin Marketplace Moderation, AI Control & Scam-Risk Admin APIs.
 */
export async function handleAdminSellerModerationRoutes(routeCtx: WorkerRouteContext): Promise<Response | null> {
  const { pathname, method } = routeCtx;
  const context: any = routeCtx.context;
  if (!pathname.startsWith('/api/admin/')) return null;

  if (pathname === '/api/admin/sellers') {
    if (method === 'OPTIONS') return await adminSellersIndexApi.onRequestOptions(context);
    if (method === 'GET') return await adminSellersIndexApi.onRequestGet(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  const matchAdminSellerApprove = pathname.match(/^\/api\/admin\/sellers\/([^/]+)\/approve$/);
  if (matchAdminSellerApprove) {
    context.params = { ...(context.params || {}), id: matchAdminSellerApprove[1] };
    if (method === 'OPTIONS') return await adminSellersApproveApi.onRequestOptions(context);
    if (method === 'POST') return await adminSellersApproveApi.onRequestPost(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  const matchAdminSellerReject = pathname.match(/^\/api\/admin\/sellers\/([^/]+)\/reject$/);
  if (matchAdminSellerReject) {
    context.params = { ...(context.params || {}), id: matchAdminSellerReject[1] };
    if (method === 'OPTIONS') return await adminSellersRejectApi.onRequestOptions(context);
    if (method === 'POST') return await adminSellersRejectApi.onRequestPost(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  const matchAdminSellerReqInfo = pathname.match(/^\/api\/admin\/sellers\/([^/]+)\/request-info$/);
  if (matchAdminSellerReqInfo) {
    context.params = { ...(context.params || {}), id: matchAdminSellerReqInfo[1] };
    if (method === 'OPTIONS') return await adminSellersRequestInfoApi.onRequestOptions(context);
    if (method === 'POST') return await adminSellersRequestInfoApi.onRequestPost(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  const matchAdminSellerSuspend = pathname.match(/^\/api\/admin\/sellers\/([^/]+)\/suspend$/);
  if (matchAdminSellerSuspend) {
    context.params = { ...(context.params || {}), id: matchAdminSellerSuspend[1] };
    if (method === 'OPTIONS') return await adminSellersSuspendApi.onRequestOptions(context);
    if (method === 'POST') return await adminSellersSuspendApi.onRequestPost(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  const matchAdminSellerUnsuspend = pathname.match(/^\/api\/admin\/sellers\/([^/]+)\/unsuspend$/);
  if (matchAdminSellerUnsuspend) {
    context.params = { ...(context.params || {}), id: matchAdminSellerUnsuspend[1] };
    if (method === 'OPTIONS') return await adminSellersUnsuspendApi.onRequestOptions(context);
    if (method === 'POST') return await adminSellersUnsuspendApi.onRequestPost(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  const matchAdminSellerQuotas = pathname.match(/^\/api\/admin\/sellers\/([^/]+)\/quotas$/);
  if (matchAdminSellerQuotas) {
    context.params = { ...(context.params || {}), id: matchAdminSellerQuotas[1] };
    if (method === 'OPTIONS') return await adminSellersQuotasApi.onRequestOptions(context);
    if (method === 'PUT') return await adminSellersQuotasApi.onRequestPut(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/promo-extensions') {
    if (method === 'OPTIONS') return await adminPromoExtensionsApi.onRequestOptions(context);
    if (method === 'GET') return await adminPromoExtensionsApi.onRequestGet(context);
    if (method === 'POST') return await adminPromoExtensionsApi.onRequestPost(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/seller-products') {
    if (method === 'OPTIONS') return await adminSellerProductsIndexApi.onRequestOptions(context);
    if (method === 'GET') return await adminSellerProductsIndexApi.onRequestGet(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  const matchAdminProdApprove = pathname.match(/^\/api\/admin\/seller-products\/([^/]+)\/approve$/);
  if (matchAdminProdApprove) {
    context.params = { ...(context.params || {}), id: matchAdminProdApprove[1] };
    if (method === 'OPTIONS') return await adminSellerProductsApproveApi.onRequestOptions(context);
    if (method === 'POST') return await adminSellerProductsApproveApi.onRequestPost(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  const matchAdminProdReject = pathname.match(/^\/api\/admin\/seller-products\/([^/]+)\/reject$/);
  if (matchAdminProdReject) {
    context.params = { ...(context.params || {}), id: matchAdminProdReject[1] };
    if (method === 'OPTIONS') return await adminSellerProductsRejectApi.onRequestOptions(context);
    if (method === 'POST') return await adminSellerProductsRejectApi.onRequestPost(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/seller-products/ai-scan-pending') {
    if (method === 'OPTIONS') return await adminSellerProductsAiScanApi.onRequestOptions(context);
    if (method === 'POST') return await adminSellerProductsAiScanApi.onRequestPost(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  const matchAdminProdAiReview = pathname.match(/^\/api\/admin\/seller-products\/([^/]+)\/ai-review$/);
  if (matchAdminProdAiReview) {
    context.params = { ...(context.params || {}), id: matchAdminProdAiReview[1] };
    if (method === 'OPTIONS') return await adminSellerProductsAiReviewApi.onRequestOptions(context);
    if (method === 'POST') return await adminSellerProductsAiReviewApi.onRequestPost(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  const matchAdminProdId = pathname.match(/^\/api\/admin\/seller-products\/([^/]+)$/);
  if (matchAdminProdId && matchAdminProdId[1] !== 'ai-scan-pending') {
    context.params = { ...(context.params || {}), id: matchAdminProdId[1] };
    if (method === 'OPTIONS') return await adminSellerProductsIdApi.onRequestOptions(context);
    if (method === 'DELETE') return await adminSellerProductsIdApi.onRequestDelete(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/ai/config') {
    if (method === 'OPTIONS') return await adminAiConfigApi.onRequestOptions(context);
    if (method === 'GET') return await adminAiConfigApi.onRequestGet(context);
    if (method === 'PUT') return await adminAiConfigApi.onRequestPut(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/ai/logs') {
    if (method === 'OPTIONS') return await adminAiLogsApi.onRequestOptions(context);
    if (method === 'GET') return await adminAiLogsApi.onRequestGet(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/ai/knowledge') {
    const knowledgeCtx = context as Parameters<typeof adminAiKnowledgeApi.onRequestGet>[0];
    if (method === 'OPTIONS') return await adminAiKnowledgeApi.onRequestOptions(context);
    if (method === 'GET') return await adminAiKnowledgeApi.onRequestGet(knowledgeCtx);
    if (method === 'POST') return await adminAiKnowledgeApi.onRequestPost(knowledgeCtx);
    if (method === 'PUT') return await adminAiKnowledgeApi.onRequestPut(knowledgeCtx);
    if (method === 'DELETE') return await adminAiKnowledgeApi.onRequestDelete(knowledgeCtx);
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/scam-risk/config') {
    if (method === 'OPTIONS') return await adminScamRiskConfigApi.onRequestOptions(context);
    if (method === 'GET') return await adminScamRiskConfigApi.onRequestGet(context);
    if (method === 'PUT') return await adminScamRiskConfigApi.onRequestPut(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/scam-risk/import-csv') {
    if (method === 'OPTIONS') return await adminScamRiskImportCsvApi.onRequestOptions(context);
    if (method === 'POST') return await adminScamRiskImportCsvApi.onRequestPost(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/scam-risk/lookup') {
    if (method === 'OPTIONS') return await adminScamRiskLookupApi.onRequestOptions(context);
    if (method === 'POST') return await adminScamRiskLookupApi.onRequestPost(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/scam-risk/expire-identifier') {
    if (method === 'OPTIONS') return await adminScamRiskExpireIdentifierApi.onRequestOptions(context);
    if (method === 'GET') return await adminScamRiskExpireIdentifierApi.onRequestGet(context);
    if (method === 'POST') return await adminScamRiskExpireIdentifierApi.onRequestPost(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/scam-risk/queue') {
    if (method === 'OPTIONS') return await adminScamRiskQueueApi.onRequestOptions(context);
    if (method === 'GET') return await adminScamRiskQueueApi.onRequestGet(context);
    if (method === 'POST') return await adminScamRiskQueueApi.onRequestPost(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/scam-risk/backfill') {
    if (method === 'OPTIONS') return await adminScamRiskBackfillApi.onRequestOptions(context);
    if (method === 'POST') return await adminScamRiskBackfillApi.onRequestPost(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/scam-risk/logs') {
    if (method === 'OPTIONS') return await adminScamRiskLogsApi.onRequestOptions(context);
    if (method === 'GET') return await adminScamRiskLogsApi.onRequestGet(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (pathname === '/api/admin/scam-risk/sync-queue') {
    if (method === 'OPTIONS') return await adminScamRiskSyncQueueApi.onRequestOptions(context);
    if (method === 'GET') return await adminScamRiskSyncQueueApi.onRequestGet(context);
    if (method === 'POST') return await adminScamRiskSyncQueueApi.onRequestPost(context);
    return new Response('Method Not Allowed', { status: 405 });
  }

  return null;
}
