import * as sellerIndexApi from '../api/seller/index';
import * as sellerPortalConfigApi from '../api/seller/portal-config';
import * as sellerPromoExtensionsApi from '../api/seller/promo-extensions/index';
import * as sellerMediaUploadApi from '../api/seller/media/upload';
import * as sellerVouchersIndexApi from '../api/seller/vouchers/index';
import * as sellerVouchersIdApi from '../api/seller/vouchers/[id]';
import * as sellerProductsIndexApi from '../api/seller/products/index';
import * as sellerProductsIdApi from '../api/seller/products/[id]';
import * as sellerProductsCodesApi from '../api/seller/products/[id]/codes';
import * as sellerProductsResellApi from '../api/seller/products/[id]/resell';
import * as sellerCodesRevealApi from '../api/seller/codes/[id]/reveal';
import * as sellerCodesIdApi from '../api/seller/codes/[id]';
import * as sellerOrdersIndexApi from '../api/seller/orders/index';
import * as sellerOrdersIdApi from '../api/seller/orders/[id]';
import * as sellerOrdersResolveReportApi from '../api/seller/orders/[id]/resolve-report';
import * as sellerApiKeysIndexApi from '../api/seller/api-keys/index';
import * as sellerApiKeysIdApi from '../api/seller/api-keys/[id]';
import * as sellerApiKeysDevicesApi from '../api/seller/api-keys/[id]/devices';
import * as userAiKeysIndexApi from '../api/user/ai-keys/index';
import * as userAiKeysIdApi from '../api/user/ai-keys/[id]';
import * as userAiKeysRevokeAllApi from '../api/user/ai-keys/revoke-all';
import * as userAiKeysLogsApi from '../api/user/ai-keys/[id]/logs';
import * as userAiKeysDevicesApi from '../api/user/ai-keys/[id]/devices';
import * as userAiKeysAlertsApi from '../api/user/ai-keys/alerts';
import * as sellerAppsIndexApi from '../api/seller/apps/index';
import * as sellerAppsIdApi from '../api/seller/apps/[id]';
import * as sellerAffiliateRequestsApi from '../api/seller/affiliate/requests';
import * as sellerAffiliateApproveApi from '../api/seller/affiliate/requests/[id]/approve';
import * as sellerAffiliateRejectApi from '../api/seller/affiliate/requests/[id]/reject';
import * as sellerAffiliatePartnersApi from '../api/seller/affiliate/partners/index';
import * as sellerAffiliatePartnerIdApi from '../api/seller/affiliate/partners/[id]';
import * as sellerAffiliateCatalogApi from '../api/seller/affiliate/catalog';
import * as sellerAffiliateInventoryPushApi from '../api/seller/affiliate/inventory-push';
import * as sellerAffiliateOrdersApi from '../api/seller/affiliate/orders';
import * as sellerAffiliateSettlementsApi from '../api/seller/affiliate/settlements';
import * as sellerWebhooksApi from '../api/seller/webhooks/index';
import * as sellerMcpEndpointApi from '../api/seller/mcp-endpoint/index';
import * as sellerAffiliateListingsApi from '../api/seller/affiliate/listings/index';
import * as sellerAffiliateListingIdApi from '../api/seller/affiliate/listings/[id]';
import * as sellerSubaccountsIndexApi from '../api/seller/subaccounts/index';
import * as sellerSubaccountsIdApi from '../api/seller/subaccounts/[id]';
import * as storesSlugIndexApi from '../api/stores/[slug]/index';
import * as storesSlugProductsApi from '../api/stores/[slug]/products';
import * as sellerOrdersCreateApi from '../api/seller-orders/index';
import * as sellerOrdersReportApi from '../api/seller-orders/[id]/report';
import * as mySellerOrdersApi from '../api/my-seller-orders';
import * as sellerDigitalBundlesIndexApi from '../api/seller/digital-bundles/index';
import * as sellerDigitalBundlesIdApi from '../api/seller/digital-bundles/[id]';
import * as sellerDigitalWatchSummaryApi from '../api/seller/digital-watch-summary';
import { handleSellerProductReleasesRoute } from '../services/r2_digital_delivery_service';
import { handleSellerDisputeQuickResolveRoute } from '../services/contract_sla_service';
import { handleZeroResultDemandRoute } from '../services/hybrid_search_service';
import { handleSellerTrialPreviewUploadRoute } from '../services/product_trial_service';
import { handleSellerSaasRoute } from '../services/seller_saas_service';
import { methodNotAllowedText, type WorkerRouteContext } from './route_types';

/**
 * Handles Section 20.1–20.8: Seller Center core, promo extensions, media upload,
 * vouchers, products, codes, orders, API keys, user AI keys, apps, affiliate,
 * webhooks, subaccounts, public store front, core purchase & buyer code vault.
 * Returns null if pathname does not match any route in this domain.
 */
export async function handleSellerPortalRoutes(routeCtx: WorkerRouteContext): Promise<Response | null> {
  const { context, pathname, method } = routeCtx;
  const ctxAny = context as any;

  // 20.1. Seller Center Profile, Registration & Public Portal Config
  if (pathname === '/api/seller/portal-config') {
    if (method === 'OPTIONS') return await sellerPortalConfigApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerPortalConfigApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller') {
    if (method === 'OPTIONS') return await sellerIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerIndexApi.onRequestGet(ctxAny);
    if (method === 'POST') return await sellerIndexApi.onRequestPost(ctxAny);
    if (method === 'PUT') return await sellerIndexApi.onRequestPut(ctxAny);
    if (method === 'PATCH') return await sellerIndexApi.onRequestPatch(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/promo-extensions') {
    if (method === 'OPTIONS') return await sellerPromoExtensionsApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerPromoExtensionsApi.onRequestGet(ctxAny);
    if (method === 'POST') return await sellerPromoExtensionsApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  // 20.1b. Seller Product Media Upload & Shop Vouchers
  if (pathname === '/api/seller/media/upload') {
    if (method === 'OPTIONS') return await sellerMediaUploadApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerMediaUploadApi.onRequestPost(ctxAny);
    return new Response(JSON.stringify({ success: false, error: 'Method Not Allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json', Allow: 'POST, OPTIONS', 'Access-Control-Allow-Origin': '*' },
    });
  }

  if (pathname === '/api/seller/vouchers') {
    if (method === 'OPTIONS') return await sellerVouchersIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerVouchersIndexApi.onRequestGet(ctxAny);
    if (method === 'POST') return await sellerVouchersIndexApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerVoucherId = pathname.match(/^\/api\/seller\/vouchers\/([^/]+)$/);
  if (matchSellerVoucherId) {
    context.params = { ...(context.params || {}), id: matchSellerVoucherId[1] };
    if (method === 'OPTIONS') return await sellerVouchersIdApi.onRequestOptions(ctxAny);
    if (method === 'PATCH') return await sellerVouchersIdApi.onRequestPatch(ctxAny);
    if (method === 'DELETE') return await sellerVouchersIdApi.onRequestDelete(ctxAny);
    return methodNotAllowedText();
  }

  // 20.2. Seller Products Management
  if (pathname === '/api/seller/products') {
    if (method === 'OPTIONS') return await sellerProductsIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerProductsIndexApi.onRequestGet(ctxAny);
    if (method === 'POST') return await sellerProductsIndexApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerProdCodes = pathname.match(/^\/api\/seller\/products\/([^/]+)\/codes$/);
  if (matchSellerProdCodes) {
    context.params = { ...(context.params || {}), id: matchSellerProdCodes[1] };
    if (method === 'OPTIONS') return await sellerProductsCodesApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerProductsCodesApi.onRequestGet(ctxAny);
    if (method === 'POST') return await sellerProductsCodesApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerProdResell = pathname.match(/^\/api\/seller\/products\/([^/]+)\/resell$/);
  if (matchSellerProdResell) {
    context.params = { ...(context.params || {}), id: matchSellerProdResell[1] };
    if (method === 'OPTIONS') return await sellerProductsResellApi.onRequestOptions();
    if (method === 'PUT') return await sellerProductsResellApi.onRequestPut(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerProdReleases = pathname.match(/^\/api\/seller\/products\/([^/]+)\/releases(?:\/([^/]+))?$/);
  if (matchSellerProdReleases) {
    return await handleSellerProductReleasesRoute(
      ctxAny,
      decodeURIComponent(matchSellerProdReleases[1]),
      matchSellerProdReleases[2] ? decodeURIComponent(matchSellerProdReleases[2]) : undefined
    );
  }

  if (pathname === '/api/seller/search-demand') {
    return await handleZeroResultDemandRoute(context.request, context.env, 'seller');
  }

  const matchSellerSaas = pathname.match(/^\/api\/seller\/saas\/(status|upgrade)$/);
  if (matchSellerSaas) {
    return await handleSellerSaasRoute(ctxAny, matchSellerSaas[1]);
  }

  const matchSellerDisputeQuickResolve = pathname.match(/^\/api\/seller\/disputes\/([^/]+)\/quick-resolve$/);
  if (matchSellerDisputeQuickResolve) {
    return await handleSellerDisputeQuickResolveRoute(
      ctxAny,
      decodeURIComponent(matchSellerDisputeQuickResolve[1])
    );
  }

  const matchSellerProdTrialPreview = pathname.match(/^\/api\/seller\/products\/([^/]+)\/trial-preview$/);
  if (matchSellerProdTrialPreview) {
    return await handleSellerTrialPreviewUploadRoute(
      ctxAny,
      decodeURIComponent(matchSellerProdTrialPreview[1])
    );
  }

  const matchSellerProdId = pathname.match(/^\/api\/seller\/products\/([^/]+)$/);
  if (matchSellerProdId) {
    context.params = { ...(context.params || {}), id: matchSellerProdId[1] };
    if (method === 'OPTIONS') return await sellerProductsIdApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerProductsIdApi.onRequestGet(ctxAny);
    if (method === 'PUT') return await sellerProductsIdApi.onRequestPut(ctxAny);
    if (method === 'PATCH') return await sellerProductsIdApi.onRequestPatch(ctxAny);
    if (method === 'DELETE') return await sellerProductsIdApi.onRequestDelete(ctxAny);
    return methodNotAllowedText();
  }

  // 20.3. Seller Codes Actions (Reveal & Delete)
  const matchSellerCodeReveal = pathname.match(/^\/api\/seller\/codes\/([^/]+)\/reveal$/);
  if (matchSellerCodeReveal) {
    context.params = { ...(context.params || {}), id: matchSellerCodeReveal[1] };
    if (method === 'OPTIONS') return await sellerCodesRevealApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerCodesRevealApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerCodeId = pathname.match(/^\/api\/seller\/codes\/([^/]+)$/);
  if (matchSellerCodeId) {
    context.params = { ...(context.params || {}), id: matchSellerCodeId[1] };
    if (method === 'OPTIONS') return await sellerCodesIdApi.onRequestOptions(ctxAny);
    if (method === 'DELETE') return await sellerCodesIdApi.onRequestDelete(ctxAny);
    return methodNotAllowedText();
  }

  // 20.4. Seller Orders & Report Resolution
  if (pathname === '/api/seller/orders') {
    if (method === 'OPTIONS') return await sellerOrdersIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerOrdersIndexApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerOrderResolve = pathname.match(/^\/api\/seller\/orders\/([^/]+)\/resolve-report$/);
  if (matchSellerOrderResolve) {
    context.params = { ...(context.params || {}), id: matchSellerOrderResolve[1] };
    if (method === 'OPTIONS') return await sellerOrdersResolveReportApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerOrdersResolveReportApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerOrderId = pathname.match(/^\/api\/seller\/orders\/([^/]+)$/);
  if (matchSellerOrderId) {
    context.params = { ...(context.params || {}), id: matchSellerOrderId[1] };
    if (method === 'OPTIONS') return await sellerOrdersIdApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerOrdersIdApi.onRequestGet(ctxAny);
    if (method === 'POST') return await sellerOrdersIdApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  // 20.4b. Seller API Keys & Rotations
  if (pathname === '/api/seller/api-keys') {
    if (method === 'OPTIONS') return await sellerApiKeysIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerApiKeysIndexApi.onRequestGet(ctxAny);
    if (method === 'POST') return await sellerApiKeysIndexApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerApiKeyDevices = pathname.match(/^\/api\/seller\/api-keys\/([^/]+)\/devices$/);
  if (matchSellerApiKeyDevices) {
    context.params = { ...(context.params || {}), id: matchSellerApiKeyDevices[1] };
    if (method === 'OPTIONS') return await sellerApiKeysDevicesApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerApiKeysDevicesApi.onRequestGet(ctxAny);
    if (method === 'PUT') return await sellerApiKeysDevicesApi.onRequestPut(ctxAny);
    if (method === 'DELETE') return await sellerApiKeysDevicesApi.onRequestDelete(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerApiKeyRotate = pathname.match(/^\/api\/seller\/api-keys\/([^/]+)\/rotate$/);
  if (matchSellerApiKeyRotate) {
    context.params = { ...(context.params || {}), id: matchSellerApiKeyRotate[1] };
    if (method === 'OPTIONS') return await sellerApiKeysIdApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerApiKeysIdApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerApiKeyId = pathname.match(/^\/api\/seller\/api-keys\/([^/]+)$/);
  if (matchSellerApiKeyId) {
    context.params = { ...(context.params || {}), id: matchSellerApiKeyId[1] };
    if (method === 'OPTIONS') return await sellerApiKeysIdApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerApiKeysIdApi.onRequestPost(ctxAny);
    if (method === 'PATCH') return await sellerApiKeysIdApi.onRequestPatch(ctxAny);
    if (method === 'DELETE') return await sellerApiKeysIdApi.onRequestDelete(ctxAny);
    return methodNotAllowedText();
  }

  // 20.4b-2. User AI API Keys (Per-User Personal AI API Keys)
  if (pathname === '/api/user/ai-keys') {
    if (method === 'OPTIONS') return await userAiKeysIndexApi.onRequestOptions();
    if (method === 'GET') return await userAiKeysIndexApi.onRequestGet(ctxAny);
    if (method === 'POST') return await userAiKeysIndexApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/user/ai-keys/revoke-all') {
    if (method === 'OPTIONS') return await userAiKeysRevokeAllApi.onRequestOptions();
    if (method === 'POST') return await userAiKeysRevokeAllApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/user/ai-keys/alerts') {
    if (method === 'OPTIONS') return await userAiKeysAlertsApi.onRequestOptions();
    if (method === 'GET') return await userAiKeysAlertsApi.onRequestGet(ctxAny);
    if (method === 'POST') return await userAiKeysAlertsApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchUserAiKeyLogs = pathname.match(/^\/api\/user\/ai-keys\/([^/]+)\/logs$/);
  if (matchUserAiKeyLogs) {
    context.params = { ...(context.params || {}), id: matchUserAiKeyLogs[1] };
    if (method === 'OPTIONS') return await userAiKeysLogsApi.onRequestOptions();
    if (method === 'GET') return await userAiKeysLogsApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  const matchUserAiKeyDevices = pathname.match(/^\/api\/user\/ai-keys\/([^/]+)\/devices$/);
  if (matchUserAiKeyDevices) {
    context.params = { ...(context.params || {}), id: matchUserAiKeyDevices[1] };
    if (method === 'OPTIONS') return await userAiKeysDevicesApi.onRequestOptions();
    if (method === 'GET') return await userAiKeysDevicesApi.onRequestGet(ctxAny);
    if (method === 'DELETE') return await userAiKeysDevicesApi.onRequestDelete(ctxAny);
    return methodNotAllowedText();
  }

  const matchUserAiKeyId = pathname.match(/^\/api\/user\/ai-keys\/([^/]+)$/);
  if (matchUserAiKeyId) {
    context.params = { ...(context.params || {}), id: matchUserAiKeyId[1] };
    if (method === 'OPTIONS') return await userAiKeysIdApi.onRequestOptions();
    if (method === 'PUT' || method === 'PATCH') return await userAiKeysIdApi.onRequestPut(ctxAny);
    if (method === 'DELETE') return await userAiKeysIdApi.onRequestDelete(ctxAny);
    return methodNotAllowedText();
  }

  // 20.4c. Seller Third-Party Apps & Authorizations
  if (pathname === '/api/seller/apps') {
    if (method === 'OPTIONS') return await sellerAppsIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerAppsIndexApi.onRequestGet(ctxAny);
    if (method === 'POST') return await sellerAppsIndexApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerAppApprove = pathname.match(/^\/api\/seller\/apps\/([^/]+)\/approve$/);
  if (matchSellerAppApprove) {
    context.params = { ...(context.params || {}), id: matchSellerAppApprove[1] };
    if (method === 'OPTIONS') return await sellerAppsIdApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerAppsIdApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerAppRevoke = pathname.match(/^\/api\/seller\/apps\/([^/]+)\/revoke$/);
  if (matchSellerAppRevoke) {
    context.params = { ...(context.params || {}), id: matchSellerAppRevoke[1] };
    if (method === 'OPTIONS') return await sellerAppsIdApi.onRequestOptions(ctxAny);
    if (method === 'DELETE') return await sellerAppsIdApi.onRequestDelete(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerAppId = pathname.match(/^\/api\/seller\/apps\/([^/]+)$/);
  if (matchSellerAppId) {
    context.params = { ...(context.params || {}), id: matchSellerAppId[1] };
    if (method === 'OPTIONS') return await sellerAppsIdApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerAppsIdApi.onRequestPost(ctxAny);
    if (method === 'DELETE') return await sellerAppsIdApi.onRequestDelete(ctxAny);
    return methodNotAllowedText();
  }

  // 20.4d. Cross-Shop Reseller / Affiliate API (Inter-Shop Reselling & Affiliate Phase 1)
  if (pathname === '/api/seller/affiliate/requests') {
    if (method === 'OPTIONS') return await sellerAffiliateRequestsApi.onRequestOptions();
    if (method === 'GET') return await sellerAffiliateRequestsApi.onRequestGet(ctxAny);
    if (method === 'POST') return await sellerAffiliateRequestsApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchAffiliateApprove = pathname.match(/^\/api\/seller\/affiliate\/requests\/([^/]+)\/approve$/);
  if (matchAffiliateApprove) {
    context.params = { ...(context.params || {}), id: matchAffiliateApprove[1] };
    if (method === 'OPTIONS') return await sellerAffiliateApproveApi.onRequestOptions();
    if (method === 'POST') return await sellerAffiliateApproveApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchAffiliateReject = pathname.match(/^\/api\/seller\/affiliate\/requests\/([^/]+)\/reject$/);
  if (matchAffiliateReject) {
    context.params = { ...(context.params || {}), id: matchAffiliateReject[1] };
    if (method === 'OPTIONS') return await sellerAffiliateRejectApi.onRequestOptions();
    if (method === 'POST') return await sellerAffiliateRejectApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/affiliate/partners') {
    if (method === 'OPTIONS') return await sellerAffiliatePartnersApi.onRequestOptions();
    if (method === 'GET') return await sellerAffiliatePartnersApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  const matchAffiliatePartnerId = pathname.match(/^\/api\/seller\/affiliate\/partners\/([^/]+)$/);
  if (matchAffiliatePartnerId) {
    context.params = { ...(context.params || {}), id: matchAffiliatePartnerId[1] };
    if (method === 'OPTIONS') return await sellerAffiliatePartnerIdApi.onRequestOptions();
    if (method === 'GET') return await sellerAffiliatePartnerIdApi.onRequestGet(ctxAny);
    if (method === 'PATCH') return await sellerAffiliatePartnerIdApi.onRequestPatch(ctxAny);
    if (method === 'DELETE') return await sellerAffiliatePartnerIdApi.onRequestDelete(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/affiliate/catalog') {
    if (method === 'OPTIONS') return await sellerAffiliateCatalogApi.onRequestOptions();
    if (method === 'GET') return await sellerAffiliateCatalogApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/affiliate/inventory-push') {
    if (method === 'OPTIONS') return await sellerAffiliateInventoryPushApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerAffiliateInventoryPushApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/affiliate/orders') {
    if (method === 'OPTIONS') return await sellerAffiliateOrdersApi.onRequestOptions();
    if (method === 'GET') return await sellerAffiliateOrdersApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/affiliate/settlements' || pathname.startsWith('/api/seller/affiliate/settlements/')) {
    const subSegs = pathname
      .slice('/api/seller/affiliate/settlements'.length)
      .split('/')
      .filter(Boolean)
      .map((s) => decodeURIComponent(s));
    return await sellerAffiliateSettlementsApi.handleSellerAffiliateSettlementsRequest(ctxAny, subSegs);
  }

  if (pathname === '/api/seller/webhooks' || pathname.startsWith('/api/seller/webhooks/')) {
    const subSegs = pathname
      .slice('/api/seller/webhooks'.length)
      .split('/')
      .filter(Boolean)
      .map((s) => decodeURIComponent(s));
    return await sellerWebhooksApi.handleSellerWebhooksRequest(ctxAny, subSegs);
  }

  if (pathname === '/api/seller/mcp-endpoint' || pathname.startsWith('/api/seller/mcp-endpoint/')) {
    const subSegs = pathname
      .slice('/api/seller/mcp-endpoint'.length)
      .split('/')
      .filter(Boolean)
      .map((s) => decodeURIComponent(s));
    return await sellerMcpEndpointApi.handleSellerRemoteMcpEndpointRequest(ctxAny, subSegs);
  }

  if (pathname === '/api/seller/affiliate/listings') {
    if (method === 'OPTIONS') return await sellerAffiliateListingsApi.onRequestOptions();
    if (method === 'GET') return await sellerAffiliateListingsApi.onRequestGet(ctxAny);
    if (method === 'POST') return await sellerAffiliateListingsApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchAffiliateListingId = pathname.match(/^\/api\/seller\/affiliate\/listings\/([^/]+)$/);
  if (matchAffiliateListingId) {
    context.params = { ...(context.params || {}), id: matchAffiliateListingId[1] };
    if (method === 'OPTIONS') return await sellerAffiliateListingIdApi.onRequestOptions();
    if (method === 'PUT') return await sellerAffiliateListingIdApi.onRequestPut(ctxAny);
    if (method === 'DELETE') return await sellerAffiliateListingIdApi.onRequestDelete(ctxAny);
    return methodNotAllowedText();
  }

  // 20.5. Seller Subaccounts
  if (pathname === '/api/seller/subaccounts') {
    if (method === 'OPTIONS') return await sellerSubaccountsIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerSubaccountsIndexApi.onRequestGet(ctxAny);
    if (method === 'POST') return await sellerSubaccountsIndexApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerSubId = pathname.match(/^\/api\/seller\/subaccounts\/([^/]+)$/);
  if (matchSellerSubId) {
    context.params = { ...(context.params || {}), id: matchSellerSubId[1] };
    if (method === 'OPTIONS') return await sellerSubaccountsIdApi.onRequestOptions(ctxAny);
    if (method === 'PUT') return await sellerSubaccountsIdApi.onRequestPut(ctxAny);
    if (method === 'DELETE') return await sellerSubaccountsIdApi.onRequestDelete(ctxAny);
    return methodNotAllowedText();
  }

  // 20.6. Public Store Front (/api/stores/:slug)
  const matchStoreProducts = pathname.match(/^\/api\/stores\/([^/]+)\/products$/);
  if (matchStoreProducts) {
    context.params = { ...(context.params || {}), slug: matchStoreProducts[1] };
    if (method === 'OPTIONS') return await storesSlugProductsApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await storesSlugProductsApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  const matchStoreIndex = pathname.match(/^\/api\/stores\/([^/]+)$/);
  if (matchStoreIndex) {
    context.params = { ...(context.params || {}), slug: matchStoreIndex[1] };
    if (method === 'OPTIONS') return await storesSlugIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await storesSlugIndexApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  // 20.7. Core Wallet Purchase & Dispute Reporting
  if (pathname === '/api/seller-orders') {
    if (method === 'OPTIONS') return await sellerOrdersCreateApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerOrdersCreateApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerOrderReport = pathname.match(/^\/api\/seller-orders\/([^/]+)\/report$/);
  if (matchSellerOrderReport) {
    context.params = { ...(context.params || {}), id: matchSellerOrderReport[1] };
    if (method === 'OPTIONS') return await sellerOrdersReportApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerOrdersReportApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  // 20.8. Buyer's Purchased Codes Vault
  if (pathname === '/api/my-seller-orders') {
    if (method === 'OPTIONS') return await mySellerOrdersApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await mySellerOrdersApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  // 20.8b. Seller Digital Bundles & Watch Summary
  if (pathname === '/api/seller/digital-bundles') {
    if (method === 'OPTIONS') return await sellerDigitalBundlesIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerDigitalBundlesIndexApi.onRequestGet(ctxAny);
    if (method === 'POST') return await sellerDigitalBundlesIndexApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const sellerDigitalBundleMatch = pathname.match(/^\/api\/seller\/digital-bundles\/([^/]+)$/);
  if (sellerDigitalBundleMatch) {
    const ctxWithId = { ...context, params: { ...(context.params || {}), id: decodeURIComponent(sellerDigitalBundleMatch[1]) } } as any;
    if (method === 'OPTIONS') return await sellerDigitalBundlesIdApi.onRequestOptions(ctxWithId);
    if (method === 'PATCH') return await sellerDigitalBundlesIdApi.onRequestPatch(ctxWithId);
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/digital-watch-summary') {
    if (method === 'OPTIONS') return await sellerDigitalWatchSummaryApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerDigitalWatchSummaryApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  return null;
}
