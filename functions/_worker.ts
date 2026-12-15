import * as syncApi from './api/sync';
import { confirmReceivedAndRelease, fileOrderDispute, autoReleaseDueEscrow, resolveAdminDispute } from './services/escrow_service';
import {
  extractUserAiKeyFromRequest,
  resolveUserAiEndpointPolicy,
  verifyUserAiApiAccess,
} from './services/user_ai_api_service';
import { verifyAdminAuth } from './services/mission_service';
import * as translationsApi from './api/translations/index';
import * as adminFloatingNotificationApi from './api/admin/floating-notification';
import { getProductReviews, createProductReview, approveReview, rejectReview, deleteReview, listAdminReviews } from './services/review_service';
import { authenticateCaller } from './services/auth_service';
import { timingSafeEqualStr } from './services/seller_sepay_service';
import * as syncLiteApi from './api/sync-lite';
import * as statsApi from './api/stats';
import * as voteApi from './api/vote';
import * as loginApi from './api/auth/login';
import * as registerApi from './api/auth/register';
import * as turnstileConfigApi from './api/auth/turnstile-config';
import * as meApi from './api/auth/me';
import * as resetPasswordApi from './api/auth/reset-password';
import * as verifyEmailApi from './api/auth/verify-email';
import { handlePasskeyRoutes } from './routes/passkey_routes';
import * as ordersCreateApi from './api/orders/create';
import * as ordersCreateQrApi from './api/orders/create-qr';
import * as ordersStatusApi from './api/orders/status';
import * as sepayWebhookApi from './api/webhooks/sepay';
import * as giveawaysClaimApi from './api/giveaways/claim';
import * as giveawaysSimulateApi from './api/giveaways/simulate';
import * as giveawaysManageApi from './api/giveaways/manage';
import * as storeManageApi from './api/store/manage';
import { runGiveawaySimulation } from './services/giveaway_simulation_service';
import { initializeD1, ensureMarketplaceSchema, ensureSchemaUpgrades } from './services/d1_service';
import * as adminAuditCountersApi from './api/admin/audit-counters';
import * as adminSepayCreditApi from './api/admin/sepay-credit';
import * as adminTemporaryTokenApi from './api/admin/temporary-token';
import * as adminHistoryApi from './api/admin/history';
import * as realtimeEventsApi from './api/realtime-events';
import * as metricsSyncedApi from './api/metrics/synced';
import * as gamesApi from './api/games';
import * as crawlArticleApi from './api/crawl-article';
import * as gameIconApi from './api/game-icon';
import * as uploadIconApi from './api/games/upload-icon';
import * as ingestCodesApi from './api/crawler/ingest-codes';
import * as ingestUpcomingGamesApi from './api/crawler/ingest-upcoming-games';
import * as marketingApi from './api/crawler/marketing';
import * as adminAutomationStatusApi from './api/admin/automation/status';
import * as adminAutomationTestApi from './api/admin/automation/test';
import * as adminAutomationConfigApi from './api/admin/automation/config';
import * as adminSuppliersIndexApi from './api/admin/suppliers/index';
import * as adminSuppliersIdApi from './api/admin/suppliers/[id]';
import * as adminSupplierWebhooksApi from './api/admin/suppliers/webhooks';
import * as adminAffiliateApi from './api/admin/affiliate/index';
import * as affiliatePostbackWebhookApi from './api/webhooks/affiliate-postback';
import * as eventSchedulerApi from './api/event-scheduler/index';
import * as firstPurchaseAdminApi from './api/admin/first-purchase';
import * as adminUtilitiesFirstPurchaseApi from './api/admin/utilities/first-purchase';
import * as adminStoreFirstPurchaseApi from './api/admin/store/first-purchase';
import * as auditLogAdminApi from './api/admin/audit-log';
import * as adminMembersAdjustBalanceApi from './api/admin/members/adjust-balance';
import * as storeMyOfferApi from './api/store/my-offer';
import * as escalatingApi from './api/store/escalating';

// Marketplace & Admin Moderation APIs
import * as adminSellersIndexApi from './api/admin/sellers/index';
import * as adminSellersApproveApi from './api/admin/sellers/[id]/approve';
import * as adminSellersRejectApi from './api/admin/sellers/[id]/reject';
import * as adminSellersRequestInfoApi from './api/admin/sellers/[id]/request-info';
import * as adminSellersSuspendApi from './api/admin/sellers/[id]/suspend';
import * as adminSellersUnsuspendApi from './api/admin/sellers/[id]/unsuspend';
import * as adminSellerProductsIndexApi from './api/admin/seller-products/index';
import * as adminSellerProductsApproveApi from './api/admin/seller-products/[id]/approve';
import * as adminSellerProductsRejectApi from './api/admin/seller-products/[id]/reject';
import * as adminSellerProductsAiReviewApi from './api/admin/seller-products/[id]/ai-review';
import * as adminSellerProductsAiScanApi from './api/admin/seller-products/ai-scan-pending';
import * as adminSellerProductsIdApi from './api/admin/seller-products/[id]/index';
import * as adminAiConfigApi from './api/admin/ai/config';
import * as adminAiLogsApi from './api/admin/ai/logs';
import * as adminAiKnowledgeApi from './api/admin/ai/knowledge';
import * as adminScamRiskConfigApi from './api/admin/scam-risk/config';
import * as adminScamRiskImportCsvApi from './api/admin/scam-risk/import-csv';
import * as adminScamRiskLookupApi from './api/admin/scam-risk/lookup';
import * as adminScamRiskExpireIdentifierApi from './api/admin/scam-risk/expire-identifier';
import * as adminScamRiskQueueApi from './api/admin/scam-risk/queue';
import * as adminScamRiskBackfillApi from './api/admin/scam-risk/backfill';
import * as adminScamRiskLogsApi from './api/admin/scam-risk/logs';
import * as adminScamRiskSyncQueueApi from './api/admin/scam-risk/sync-queue';
import * as peerMarketApi from './api/peer-market/_router';
import * as adminPeerMarketApi from './api/admin/peer-market/[[path]]';
import * as sponsoredApi from './api/sponsored/_router';
import * as adminSponsoredApi from './api/admin/sponsored/[[path]]';
import * as digitalPublicApi from './api/digital/_router';
import * as adminDigitalFeaturesApi from './api/admin/digital-features/[[path]]';
import * as legalTermsConfigApi from './api/legal/terms-config';
import * as legalTermsAcceptanceApi from './api/legal/terms-acceptance';
import * as marketplaceShopRiskApi from './api/marketplace/shop-risk';
import * as sellerScamRiskIndexApi from './api/seller/scam-risk/index';
import * as sellerScamRiskRefreshApi from './api/seller/scam-risk/refresh';
import * as sellerScamRiskAppealApi from './api/seller/scam-risk/appeal';
import * as adminSellerConfigApi from './api/admin/seller-config';
import * as adminD1GuardApi from './api/admin/d1-guard';
import {
  isKillSwitchExemptRequest,
  readCachedKillSwitchState,
  buildKillSwitch503Response,
} from './services/d1_billing_guard_service';
import { enforceEdgeRateLimit } from './services/edge_rate_limit_service';
import { resolveEdgeGeoLanguageRedirect } from './services/geo_language_service';
import { buildLegacyPortalGoneResponse, handleLegacyUiCutover, isLegacyGamePortalEnabled } from './services/legacy_gate_service';
import { handleAgentProtocolRoutes } from './routes/agent_protocol_routes';
import { handleBuyerMcpRequest, handleStoreScopedMcpRequest } from './routes/mcp_buyer_routes';
import { handleSellerMcpRequest } from './routes/mcp_seller_routes';
import { handleTrustBadgeRequest } from './routes/trust_badge_routes';
import { handleBountyRoutes } from './routes/bounty_routes';

// Marketplace Phase 2 Pinned Admin Trust
import * as adminTrustApi from './api/admin/trust';

// Dedicated Admin APIs for 9 Modules
import * as adminMembersIndexApi from './api/admin/members/index';
import * as adminMembersIdApi from './api/admin/members/[id]';
import * as adminMembersBanApi from './api/admin/members/[id]/ban';
import * as adminMembersUnbanApi from './api/admin/members/[id]/unban';
import * as adminMembersResetPasswordApi from './api/admin/members/[id]/reset-password';

import * as adminWalletsTransactionsApi from './api/admin/wallets/transactions';
import * as adminWalletsMemberIdApi from './api/admin/wallets/[memberId]';

import * as adminOrdersIndexApi from './api/admin/orders/index';
import * as adminOrdersIdApi from './api/admin/orders/[id]';
import * as adminOrdersRefundApi from './api/admin/orders/[id]/refund';
import * as adminOrdersShippingApi from './api/admin/orders/[id]/shipping';

import * as adminSepayTransactionsApi from './api/admin/sepay/transactions';
import * as adminSepayConfigApi from './api/admin/sepay/config';

import * as adminFreeCodesIndexApi from './api/admin/free-codes/index';
import * as adminFreeCodesIdApi from './api/admin/free-codes/[id]';

import * as adminSubmissionsIndexApi from './api/admin/submissions/index';
import * as adminSubmissionsApproveApi from './api/admin/submissions/[id]/approve';
import * as adminSubmissionsRejectApi from './api/admin/submissions/[id]/reject';

import * as adminContentIndexApi from './api/admin/content/index';
import * as adminContentKeyApi from './api/admin/content/[key]';

import * as adminUtilitiesIndexApi from './api/admin/utilities/index';
import * as adminUtilitiesIdApi from './api/admin/utilities/[id]';
import * as adminUtilitiesStockApi from './api/admin/utilities/[id]/stock';

import * as adminGrowthApi from './api/admin/growth';
// 7 Remote Admin Modules
import * as adminDashboardStatsApi from './api/admin/dashboard/stats';
import * as adminStoreProductCodesApi from './api/admin/store/products/[id]/codes';
import * as adminMarketingConfigApi from './api/admin/marketing/config';
import * as adminMarketingTriggerApi from './api/admin/marketing/trigger';
import * as adminCrawlerSourcesApi from './api/admin/crawler/sources';
import * as adminCrawlerSourcesIdApi from './api/admin/crawler/sources/[id]';
import * as adminCrawlerTriggerApi from './api/admin/crawler/trigger';
import * as adminNotificationsSubscribersApi from './api/admin/notifications/subscribers';
import * as adminNotificationsBroadcastApi from './api/admin/notifications/broadcast';
import * as adminNotificationsSettingsApi from './api/admin/notifications/settings';
import * as adminSecurityLogsIndexApi from './api/admin/security-logs/index';
import * as adminSettingsIndexApi from './api/admin/settings/index';
import * as homepageSectionsAdminApi from './api/admin/homepage-sections';
import * as homepageSectionsUploadImageApi from './api/admin/homepage-sections/upload-image';
import * as homepageSectionsAiSuggestApi from './api/admin/homepage-sections/ai-suggest';
import * as homepageSectionsAiGenerateImageApi from './api/admin/homepage-sections/ai-generate-image';
import * as adminSellerVouchersIndexApi from './api/admin/seller-vouchers/index';
import * as adminSellerVouchersIdApi from './api/admin/seller-vouchers/[id]';
import * as homepageSectionsPublicApi from './api/homepage-sections';
// Universal Commerce Platform RESTful APIs
import * as productsIndexApi from './api/products/index';
import * as productsIdApi from './api/products/[id]';
import * as categoriesIndexApi from './api/categories/index';
import * as categoriesIdApi from './api/categories/[id]';
import * as vouchersIndexApi from './api/vouchers/index';
import * as vouchersVerifyApi from './api/vouchers/verify';
import * as vouchersRedeemApi from './api/vouchers/redeem';
import * as vouchersIdApi from './api/vouchers/[id]';
import * as shippingIndexApi from './api/shipping/index';
import * as shippingCalculateFeeApi from './api/shipping/calculate-fee';
import * as shippingIdApi from './api/shipping/[id]';
import * as shippingOrderIdApi from './api/shipping/order/[id]';
import * as adminShippingConfigApi from './api/admin/shipping/config';
import * as shippingCarrierWebhookApi from './api/webhooks/shipping/[carrier]';
import * as platformLeadsIndexApi from './api/platform-leads/index';
import * as platformLeadsIdApi from './api/platform-leads/[id]';
import * as platformLeadsVisibilityApi from './api/platform-leads/visibility';
import * as dealHunterConfigApi from './api/deal-hunter/config';
import * as dealHunterResolveApi from './api/deal-hunter/resolve';
import * as dealHunterMyCashbackApi from './api/deal-hunter/my-cashback';
import * as sellerDealHunterIndexApi from './api/seller/deal-hunter/index';
import * as sellerDealHunterOffersApi from './api/seller/deal-hunter/offers';
import * as adminDealHunterSettingsApi from './api/admin/deal-hunter/settings';
import * as adminDealHunterSellersApi from './api/admin/deal-hunter/sellers';
import * as adminDealHunterCatalogApi from './api/admin/deal-hunter/catalog';
import * as adminDealHunterConversionsApi from './api/admin/deal-hunter/conversions';
import * as dealHunterProviderWebhookApi from './api/webhooks/deal-hunter/[provider]';
import * as brandPublicApi from './api/brand';
import * as adminBrandApi from './api/admin/brand';
import * as adminPromoExtensionsApi from './api/admin/promo-extensions/index';
import * as adminSellersQuotasApi from './api/admin/sellers/[id]/quotas';
import {
  getBrandIdentity,
  buildDynamicManifestJson,
  serializeBrandForInlineScript,
} from './services/brand_service';
import { readPlatformWalletEnabledStrict } from './services/marketplace_service';
import {
  invalidateCatalogEdgeCache,
  isOrderCheckoutPath,
  getCatalogEpoch,
  matchesIfNoneMatch,
  shouldBumpCatalogEpoch,
  wasEpochBumpedForRequest,
} from './services/cache_service';
import { applyHtmlSecurityHeaders } from './services/html_security_headers';
import type { Env, SitemapEntry, WorkerRouteContext } from './routes/route_types';
import { handleDynamicSitemap } from './routes/sitemap_routes';
import { handleGameIconRequest, type GameIconStaticAssetOpts } from './routes/game_icon_routes';
import { handleSellerPortalRoutes } from './routes/seller_portal_routes';
import { handleSellerGatewaysRoutes } from './routes/seller_gateways_routes';
import {
  handleCommunityAndEngagementRoutes,
  handleCustomerExperienceRoutes,
} from './routes/customer_experience_routes';
import {
  resolveSeoEntityMetadata,
  type PinnedLegalSeoTitles,
  type StorefrontPathOverride,
} from './routes/seo_entity_resolvers';
import { handleSignedDownloadRoute } from './services/r2_digital_delivery_service';
import { handleIpCopyrightReportRoute } from './services/contract_sla_service';
import { handleZeroResultDemandRoute } from './services/hybrid_search_service';
import { handleUserAiApprovalsRoute } from './services/agent_hitl_service';
import { handleAdminDrBackupRoute } from './services/d1_backup_service';
import { handleAdminAiMarketplaceKpisRoute } from './services/ai_marketplace_kpi_service';
import {
  handleProductTrialRequestRoute,
  handleTrialPreviewDownloadRoute,
} from './services/product_trial_service';
import { handleUserPushSubscriptionsRoute } from './services/web_push_vapid_service';

// P1-3 (H3-8 + H4-3a): /api/health hardening — cached KV kill-switch read, D1 probe skipped while the
// kill switch is active, healthy D1 probe memoized per isolate for 4s, and both 2000ms timers cleared.
const HEALTH_D1_PROBE_MEMO_TTL_MS = 4000;
const HEALTH_PROBE_TIMEOUT_MS = 2000;
let healthD1ProbeMemo: { dbRef: unknown; at: number } | null = null;

async function raceWithClearedTimeout<T>(task: () => Promise<T>, timeoutMs: number, timeoutValue: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      task(),
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(timeoutValue), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function handleHealthCheckRequest(env: any, url: URL, method: string): Promise<Response> {
  const buildId = typeof __BUILD_ID__ !== 'undefined' && __BUILD_ID__ ? __BUILD_ID__ : 'live';
  const isAdminHost = url.hostname.toLowerCase().includes('admin-universal-mall');

  // 1. Kill switch state through the shared isolate-cached reader (no raw KV.get per hit).
  const kvBound = Boolean(env.D1_GUARD_KV);
  let kvOk = !kvBound;
  let kvMs = 0;
  let killSwitchActive = false;
  if (kvBound) {
    const kv0 = performance.now();
    const killState = await raceWithClearedTimeout(
      async () => {
        try {
          return await readCachedKillSwitchState(env.D1_GUARD_KV);
        } catch {
          return null;
        }
      },
      HEALTH_PROBE_TIMEOUT_MS,
      null
    );
    kvMs = Math.round(performance.now() - kv0);
    if (killState && killState.reason !== 'KV_READ_ERROR') {
      kvOk = true;
      killSwitchActive = Boolean(killState.active);
    } else {
      kvOk = false;
    }
  }

  // 2. D1 liveness probe: skipped entirely while the kill switch is active (0 D1 reads during an
  //    intentional outage), memoized when healthy to cap probe frequency per isolate.
  let d1Ok = false;
  let d1Ms = 0;
  let d1Skipped = false;
  let d1Cached = false;
  if (env.DB) {
    if (killSwitchActive) {
      d1Skipped = true;
    } else if (
      healthD1ProbeMemo &&
      healthD1ProbeMemo.dbRef === env.DB &&
      Date.now() - healthD1ProbeMemo.at < HEALTH_D1_PROBE_MEMO_TTL_MS
    ) {
      d1Ok = true;
      d1Cached = true;
    } else {
      const t0 = performance.now();
      const ping = await raceWithClearedTimeout<{ ok?: number } | null>(
        async () => {
          try {
            return await env.DB.prepare('SELECT 1 as ok').first();
          } catch {
            return null;
          }
        },
        HEALTH_PROBE_TIMEOUT_MS,
        null
      );
      d1Ok = Number(ping?.ok) === 1;
      d1Ms = Math.round(performance.now() - t0);
      healthD1ProbeMemo = d1Ok ? { dbRef: env.DB, at: Date.now() } : null;
    }
  }

  const d1Healthy = env.DB ? d1Skipped || d1Ok : true;
  const overallOk = d1Healthy && (kvBound ? kvOk : true);
  const status = overallOk ? 200 : 503;
  const d1Reported = env.DB ? (d1Skipped ? null : d1Ok) : true;
  const payload = JSON.stringify({
    ok: overallOk,
    status: overallOk ? (d1Skipped ? 'healthy_kill_switch_active' : 'healthy') : 'degraded',
    service: isAdminHost ? 'admin-universal-mall' : 'universal-mall-shop',
    build_id: buildId,
    d1_ok: d1Reported,
    d1_ms: d1Ms,
    d1_skipped_by_kill_switch: d1Skipped,
    d1_cached: d1Cached,
    kv_ok: kvOk,
    kv_ms: kvMs,
    checks: {
      d1: { ok: d1Reported, latency_ms: d1Ms, skipped_by_kill_switch: d1Skipped, cached: d1Cached },
      kv_guard: { ok: kvOk, bound: kvBound, kill_switch_active: killSwitchActive, latency_ms: kvMs },
    },
    timestamp: new Date().toISOString(),
  });
  return new Response(method === 'HEAD' ? null : payload, {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'CDN-Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    },
  });
}

// P2-7 (H4-4): every GET /api/sync response varies on credential headers.
const SYNC_VARY_HEADER = 'Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key';
const SYNC_PUBLIC_CLIENT_CACHE_CONTROL = 'public, max-age=60, stale-while-revalidate=300';
const SYNC_PRIVATE_CACHE_CONTROL = 'private, no-cache, no-store, must-revalidate';

async function dispatchDealHunterApiModule(
  mod: Record<string, any>,
  ctx: any,
  method: string,
  allowHeader: string
): Promise<Response> {
  const upper = String(method || 'GET').toUpperCase();
  if (upper === 'OPTIONS' && typeof mod.onRequestOptions === 'function') {
    return await mod.onRequestOptions(ctx);
  }
  if ((upper === 'GET' || upper === 'HEAD') && typeof mod.onRequestGet === 'function') {
    return await mod.onRequestGet(ctx);
  }
  if (upper === 'POST' && typeof mod.onRequestPost === 'function') {
    return await mod.onRequestPost(ctx);
  }
  if (upper === 'PUT' && typeof mod.onRequestPut === 'function') {
    return await mod.onRequestPut(ctx);
  }
  if (upper === 'PATCH' && typeof mod.onRequestPatch === 'function') {
    return await mod.onRequestPatch(ctx);
  }
  if (upper === 'PUT' && typeof mod.onRequestPatch === 'function' && allowHeader.includes('PUT')) {
    return await mod.onRequestPatch(ctx);
  }
  if (upper === 'PATCH' && typeof mod.onRequestPut === 'function' && allowHeader.includes('PATCH')) {
    return await mod.onRequestPut(ctx);
  }
  if (upper === 'DELETE' && typeof mod.onRequestDelete === 'function') {
    return await mod.onRequestDelete(ctx);
  }
  if (typeof mod.onRequest === 'function') {
    return await mod.onRequest(ctx);
  }
  return new Response(
    JSON.stringify({
      success: false,
      code: 'METHOD_NOT_ALLOWED',
      error: 'Method not allowed',
    }),
    {
      status: 405,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        Allow: allowHeader,
        'Cache-Control': 'no-store',
      },
    }
  );
}

function attachBuildHeaders(res: Response, request?: Request): Response {
  try {
    const headers = new Headers(res.headers);
    if (typeof __BUILD_ID__ !== 'undefined' && __BUILD_ID__) {
      headers.set('X-Build-Id', __BUILD_ID__);
      headers.set('X-Version', `1.0.0-${__BUILD_ID__}`);
    }
    if (typeof __BUILD_TIME__ !== 'undefined' && __BUILD_TIME__) {
      headers.set('X-Build-Time', __BUILD_TIME__);
    }
    if (request) {
      try {
        const reqUrl = new URL(request.url);
        const pathname = reqUrl.pathname.replace(/\/$/, '') || '/';
        applyHtmlSecurityHeaders(headers, pathname, reqUrl);
      } catch {}
    }
    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers,
    });
  } catch {
    return res;
  }
}

// Env interface imported from ./routes/route_types

let lastGiveawaySimulationTick = 0;

const SAMPLE_UPCOMING_ICON_SLUGS = new Set([
  'azur-promilia',
  'elancia-mobile',
  'temppal',
  'crownstone',
  'overwatch-rush',
  'plants-vs-zombies-3',
  'garena-free-city',
  'arad-idle-rpg',
]);

function normalizeSyncUpcomingGamesJson(rawBody: string): string {
  try {
    const parsed = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== 'object') return rawBody;
    const normalizeList = (list: any[]) =>
      list.map((ug: any) => {
        if (!ug || typeof ug !== 'object') return ug;
        const slugLower = String(ug.slug || '').trim().toLowerCase();
        const isSample = SAMPLE_UPCOMING_ICON_SLUGS.has(slugLower);
        const iconVerified = isSample ? false : Boolean(ug.icon_verified);
        const rawSource = typeof ug.icon_source === 'string' ? ug.icon_source.trim() : '';
        const iconSource =
          isSample && (!rawSource || rawSource === 'store chính thức')
            ? 'icon mẫu (chờ xác minh)'
            : rawSource || (iconVerified ? 'store chính thức' : 'chưa xác minh');
        return {
          ...ug,
          icon_verified: iconVerified,
          icon_source: iconSource,
        };
      });
    if (Array.isArray(parsed.upcomingGames)) {
      parsed.upcomingGames = normalizeList(parsed.upcomingGames);
      return JSON.stringify(parsed);
    }
    if (parsed.key === 'wcg_admin_upcoming_games_v1' && Array.isArray(parsed.data)) {
      parsed.data = normalizeList(parsed.data);
      return JSON.stringify(parsed);
    }
    return rawBody;
  } catch {
    return rawBody;
  }
}

async function handleWorkerRequest(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/';
    const method = request.method.toUpperCase();

    // Block sensitive dotfiles and configuration probe attacks (.env, .git, .aws, etc.)
    const lowerPath = pathname.toLowerCase();
    if (
      lowerPath.startsWith('/.env') ||
      lowerPath.startsWith('/.git') ||
      lowerPath.startsWith('/.svn') ||
      lowerPath.startsWith('/.hg') ||
      lowerPath.startsWith('/.bzr') ||
      lowerPath.startsWith('/.aws') ||
      lowerPath.startsWith('/.ssh') ||
      lowerPath.startsWith('/.wrangler') ||
      lowerPath === '/.ds_store' ||
      lowerPath === '/thumbs.db'
    ) {
      return new Response('Not Found', {
        status: 404,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    // Route handler for mobile APK download: redirect to official GitHub Release
    if (
      pathname === '/download/codegame.apk' ||
      pathname === '/download/Pine Universal Mall-v1.0.apk' ||
      lowerPath === '/download/codegame.apk' ||
      lowerPath === '/download/codegame-v1.0.apk'
    ) {
      return Response.redirect(
        'https://github.com/synqpe-jpg/web-code-game/releases/download/v1.0.0/Pine Universal Mall-v1.0.apk',
        302
      );
    }

    // Canonical primary domain redirect: web-code-game.pages.dev & www.codegame.shop -> codegame.shop (for browser page navigation)
    if (
      (url.hostname === 'web-code-game.pages.dev' || url.hostname === 'www.codegame.shop') &&
      method === 'GET' &&
      !pathname.startsWith('/api') &&
      !pathname.startsWith('/sync-bridge') &&
      !pathname.match(/\.(js|css|json|webp|png|jpg|jpeg|svg|ico|txt|xml|woff2?|map|apk)$/i)
    ) {
      const redirectUrl = new URL(request.url);
      redirectUrl.hostname = 'codegame.shop';
      redirectUrl.protocol = 'https:';
      return Response.redirect(redirectUrl.toString(), 301);
    }

    // D1 Billing Kill Switch Gate (Zero-D1-Read KV check before any DB access)
    if (env.D1_GUARD_KV && !isKillSwitchExemptRequest(url, method, request.headers)) {
      const killState = await readCachedKillSwitchState(env.D1_GUARD_KV);
      if (killState.active) {
        return buildKillSwitch503Response(request, killState);
      }
    }

    // Dynamic PWA /manifest.json driven by Cloudflare D1 Brand Identity SSOT
    if (pathname === '/manifest.json' && (method === 'GET' || method === 'HEAD')) {
      const brand = await getBrandIdentity(env.DB);
      const epoch = env.DB ? await getCatalogEpoch(env.DB) : '0';
      const manifestBody = JSON.stringify(buildDynamicManifestJson(brand), null, 2);
      return new Response(method === 'HEAD' ? null : manifestBody, {
        status: 200,
        headers: {
          'Content-Type': 'application/manifest+json; charset=utf-8',
          'Cache-Control': 'public, max-age=0, must-revalidate',
          'CDN-Cache-Control': 'no-store',
          'X-Catalog-Epoch': epoch,
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    // Dynamic /robots.txt: Admin host trả Disallow: / + X-Robots-Tag: noindex, nofollow; Shop host trả public/robots.txt
    const isAdminHost = url.hostname.includes('admin-universal-mall') || url.hostname.includes('admin-code-game-shop') || url.hostname.includes('admin-test-code-game-shop') || url.hostname.startsWith('admin.');
    if (pathname === '/robots.txt' && (method === 'GET' || method === 'HEAD')) {
      if (isAdminHost) {
        const adminRobots = 'User-agent: *\nDisallow: /\n';
        return new Response(method === 'HEAD' ? null : adminRobots, {
          status: 200,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'public, max-age=3600',
            'X-Robots-Tag': 'noindex, nofollow',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }
      const shopRobotsRes = await env.ASSETS.fetch(request);
      if (shopRobotsRes.status === 200) {
        return shopRobotsRes;
      }
      return new Response('User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n', {
        status: 200,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
      });
    }

    // Admin Portal & Seller Portal chỉ hỗ trợ VI/EN: chuyển hướng 302 /{zh,lo,th,ru}/admin* → /admin*, /{zh,lo,th,ru}/{seller,ban-hang,seller-center}* → /seller* (EN mặc định, giữ query string; bỏ qua file tĩnh)
    if ((method === 'GET' || method === 'HEAD') && !/\.[a-zA-Z0-9]+$/.test(pathname)) {
      const extraLangAdminMatch = /^\/(zh|lo|th|ru)\/admin(\/.*)?$/i.exec(pathname);
      const extraLangSellerMatch = extraLangAdminMatch ? null : /^\/(zh|lo|th|ru)\/(seller|ban-hang|seller-center)(\/.*)?$/i.exec(pathname);
      if (extraLangAdminMatch || extraLangSellerMatch) {
        const targetPath = extraLangAdminMatch
          ? `/admin${extraLangAdminMatch[2] || ''}`
          : `/seller${extraLangSellerMatch?.[3] || ''}`;
        return new Response(null, {
          status: 302,
          headers: {
            Location: `${url.origin}${targetPath}${url.search}`,
            'Cache-Control': 'no-store',
            'X-Robots-Tag': 'noindex, nofollow',
          },
        });
      }
    }

    // Dedicated Admin Domain & Route: redirect root to /admin, and serve /admin/index.html with live Brand injection & strict noindex
    if (isAdminHost && (pathname === '/' || pathname === '')) {
      const adminRedirect = new URL('/admin', request.url);
      return new Response(null, {
        status: 302,
        headers: {
          Location: adminRedirect.toString(),
          'X-Robots-Tag': 'noindex, nofollow',
          'Cache-Control': 'no-store',
        },
      });
    }

    if (
      (isAdminHost ||
        pathname === '/admin' ||
        pathname.startsWith('/admin/') ||
        pathname === '/en/admin' ||
        pathname.startsWith('/en/admin/') ||
        pathname === '/vi/admin' ||
        pathname.startsWith('/vi/admin/')) &&
      method === 'GET' &&
      !pathname.startsWith('/api') &&
      !pathname.startsWith('/sync-bridge') &&
      !pathname.match(/\.(js|css|json|webp|png|jpg|jpeg|svg|ico|txt|xml|woff2?|map|apk)$/i)
    ) {
      const adminUrl = new URL('/admin/index.html', request.url);
      const res = await env.ASSETS.fetch(new Request(adminUrl.toString()));
      if (res.status === 200) {
        try {
          const [brand, epoch, platformWalletEnabled] = await Promise.all([
            getBrandIdentity(env.DB),
            env.DB ? getCatalogEpoch(env.DB) : Promise.resolve('0'),
            readPlatformWalletEnabledForBootstrap(env.DB),
          ]);
          const brandScript = `<script>window.__WCG_BRAND__=${serializeBrandForInlineScript(brand)};window.__WCG_FEATURES__=${JSON.stringify({ platformWalletEnabled: Boolean(platformWalletEnabled) })};</script>`;
          let adminHtml = await res.text();
          const isViAdminPath = pathname === '/vi/admin' || pathname.startsWith('/vi/admin/');
          const isEnAdminPath = !isViAdminPath;
          adminHtml = adminHtml.replace(/<html([^>]*?)lang=["'][^"']*["']/i, `<html$1lang="${isEnAdminPath ? 'en' : 'vi'}"`);
          adminHtml = adminHtml
            .replace(/<title>.*?<\/title>/i, `<title>${isEnAdminPath ? 'Admin Console' : 'Trang Quản Trị'} | ${brand.adminPortalName}</title>`)
            .replace(/<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i, '<meta name="robots" content="noindex, nofollow" />')
            .replace(/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>\s*/gi, '')
            .replace(/<link\s+rel="alternate"\s+hreflang="[^"]*"\s+href="[^"]*"\s*\/?>\s*/gi, '');
          if (!/<meta\s+name="robots"/i.test(adminHtml) && adminHtml.includes('</head>')) {
            adminHtml = adminHtml.replace('</head>', '  <meta name="robots" content="noindex, nofollow" />\n</head>');
          }
          if (adminHtml.includes('</head>')) {
            adminHtml = adminHtml.replace('</head>', `  ${brandScript}\n</head>`);
          }
          return new Response(adminHtml, {
            status: 200,
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Content-Language': isEnAdminPath ? 'en-US' : 'vi-VN',
              'Cache-Control': 'no-cache, no-store, must-revalidate',
              'CDN-Cache-Control': 'no-store',
              'X-Robots-Tag': 'noindex, nofollow',
              'X-Catalog-Epoch': epoch,
              'X-Content-Type-Options': 'nosniff',
            },
          });
        } catch {
          const fallbackHeaders = new Headers(res.headers);
          fallbackHeaders.set('X-Robots-Tag', 'noindex, nofollow');
          return new Response(res.body, { status: res.status, headers: fallbackHeaders });
        }
      }
    }

    // CORS Preflight for all API endpoints
    if (method === 'OPTIONS' && pathname.startsWith('/api')) {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, x-admin-key, X-Tenant-Id, x-tenant-id, x-admin-sync-key, X-Requested-With, X-Forwarded-Sync, Idempotency-Key, idempotency-key, X-Idempotency-Key, x-idempotency-key, X-Cart-Expected-Version, x-cart-expected-version, X-Cron-Secret, x-cron-secret, X-Telegram-Notify-Key, x-telegram-notify-key, Apikey, apikey, x-api-key, X-Api-Key, X-Store-Key, x-store-key, X-User-AI-Key, x-user-ai-key, X-Device-Id, x-device-id, X-Telegram-Init-Data, x-telegram-init-data, Cache-Control, cache-control, Pragma, pragma',
          'Access-Control-Max-Age': '86400',
        },
      });
    }

    const context: any = {
      request,
      env,
      params: {},
      waitUntil: ctx.waitUntil.bind(ctx),
      next: () => env.ASSETS.fetch(request),
      data: {},
    };

    try {
      // Global Enforcement of Scopes, Hard-Blocks & Device/Rate Limits for ALL Personal User API Keys (wcg_ai_usr_...)
      const aiTokenCandidate = extractUserAiKeyFromRequest(request);

      if (aiTokenCandidate.startsWith('wcg_ai_usr_') && pathname.startsWith('/api') && method !== 'OPTIONS') {
        const policy = resolveUserAiEndpointPolicy(pathname, method);
        if (policy.kind === 'FORBIDDEN') {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'FORBIDDEN_OPERATION',
              error: `CẤM TUYỆT ĐỐI: ${policy.reason}`,
            }),
            {
              status: 403,
              headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Cache-Control': 'no-store',
                'Access-Control-Allow-Origin': '*',
              },
            }
          );
        }

        if (env.DB) {
          const aiAccess = await verifyUserAiApiAccess(request, env as any, {
            requiredScope: policy.kind === 'SCOPED' ? policy.scope : undefined,
          });
          if (!aiAccess.authorized) {
            return new Response(
              JSON.stringify({
                success: false,
                error: aiAccess.error || 'Khóa API không có quyền truy cập phạm vi này',
                required_scope: policy.kind === 'SCOPED' ? policy.scope : undefined,
                code: aiAccess.errorCode || 'FORBIDDEN_SCOPE',
              }),
              {
                status: aiAccess.status || 403,
                headers: {
                  'Content-Type': 'application/json; charset=utf-8',
                  'Cache-Control': 'no-store',
                  'Access-Control-Allow-Origin': '*',
                },
              }
            );
          }
          // Chuyển tiếp khóa X-User-AI-Key thành Authorization: Bearer cho mọi handler dùng authenticateCaller()
          if (!request.headers.get('Authorization')) {
            const forwardedHeaders = new Headers(request.headers);
            forwardedHeaders.set('Authorization', `Bearer ${aiTokenCandidate}`);
            request = new Request(request, { headers: forwardedHeaders });
            context.request = request;
          }
        }
      }

      const routeCtx: WorkerRouteContext = { request, env, ctx, context, url, pathname, method };

      // Dedicated Translations API (/api/translations & /api/admin/translations)
      if (pathname === '/api/translations' || pathname === '/api/admin/translations') {
        if (method === 'OPTIONS') return await translationsApi.onRequestOptions(context);
        if (method === 'POST' || method === 'PUT') return await translationsApi.onRequestPost(context);
        if (method === 'DELETE') return await translationsApi.onRequestDelete(context);
        return await translationsApi.onRequestGet(context);
      }

      // Dedicated Floating Notification API (/api/admin/floating-notification)
      if (pathname === '/api/admin/floating-notification') {
        if (method === 'OPTIONS') return await adminFloatingNotificationApi.onRequestOptions(context);
        if (method === 'PUT' || method === 'POST' || method === 'PATCH') {
          return await adminFloatingNotificationApi.onRequestPut(context);
        }
        return await adminFloatingNotificationApi.onRequestGet(context);
      }

      // Permanently lock legacy /api/migrate
      if (pathname === '/api/migrate') {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'ENDPOINT_PERMANENTLY_LOCKED',
            error: 'Tuyến đường /api/migrate đã bị khóa vĩnh viễn vì lý do bảo mật.',
          }),
          { status: 403, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' } }
        );
      }

      // 0a. Edge Rate Limiter (Zero-D1-Read in-isolate sliding window guard for heavy routes).
      // P1-3: runs BEFORE /api/health so liveness floods are capped at 60/min/IP like any other route.
      const edgeRateLimitRes = await enforceEdgeRateLimit(request, pathname, method);
      if (edgeRateLimitRes) {
        return edgeRateLimitRes;
      }

      // 0b. /api/health (Zero-DDL lightweight liveness, cached KV kill-switch read + memoized D1 probe)
      if (pathname === '/api/health' && (method === 'GET' || method === 'HEAD')) {
        return await handleHealthCheckRequest(env, url, method);
      }

      // 0. /api/db-status
      if (pathname === '/api/db-status') {
        if (!env.DB) {
          return new Response(JSON.stringify({ success: false, connected: false, message: 'D1 binding DB is missing' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        }
        const dbStatusAuth = await verifyAdminAuth(request, env as any, 'SYSTEM_DIAGNOSTICS_READ');
        if (!dbStatusAuth.authorized) {
          return new Response(JSON.stringify({ success: false, error: dbStatusAuth.error || 'Unauthorized: Yêu cầu quyền SYSTEM_DIAGNOSTICS_READ' }), {
            status: dbStatusAuth.statusCode || 401,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        }
        try {
          const res = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all<any>();
          const tables = (res.results || []).map((r: any) => r.name);
          const counts: Record<string, number> = {};
          for (const t of tables) {
            try {
              const c = await env.DB.prepare(`SELECT COUNT(*) as cnt FROM "${t}"`).first<any>();
              counts[t] = Number(c?.cnt ?? 0);
            } catch {
              counts[t] = -1;
            }
          }

          let apiKeysSummary: any[] = [];
          try {
            const keysRes = await env.DB.prepare('SELECT id, key_name, key_prefix, scope, is_active, expires_at FROM mission_ai_api_keys').all<any>();
            apiKeysSummary = (keysRes.results || []).map((k: any) => ({
              id: k.id,
              name: k.key_name,
              prefix: k.key_prefix,
              scope: k.scope,
              active: k.is_active,
              expires: k.expires_at || 'Permanent',
            }));
          } catch {}

          return new Response(JSON.stringify({
            success: true,
            connected: true,
            databaseId: 'f1c32d22-9ad3-41a7-93a4-e9025240c6b2',
            totalTables: tables.length,
            tables,
            counts,
            apiKeys: apiKeysSummary,
          }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        } catch (e: any) {
          return new Response(JSON.stringify({ success: false, connected: false, error: e?.message }), {
            status: 500,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        }
      }

      // 0.1. /api/init-database (Full Database Migration & Multi-industry Schema)
      if (pathname === '/api/init-database') {
        if (!env.DB) {
          return new Response(JSON.stringify({ success: false, message: 'D1 binding DB is missing' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        }
        const initAuth = await verifyAdminAuth(request, env as any, 'SYSTEM_MAINTENANCE_MANAGE');
        if (!initAuth.authorized) {
          return new Response(JSON.stringify({ success: false, error: initAuth.error || 'Unauthorized: Yêu cầu quyền SYSTEM_MAINTENANCE_MANAGE' }), {
            status: initAuth.statusCode || 401,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        }
        try {
          await initializeD1(env.DB);
          await ensureMarketplaceSchema(env.DB);
          await ensureSchemaUpgrades(env.DB);
          // Việc 3: Dọn sạch vĩnh viễn sản phẩm test khỏi store_products & inventory_codes
          await env.DB.prepare("DELETE FROM store_products WHERE id = 'sp_test_1' OR LOWER(id) LIKE '%test%' OR LOWER(title) LIKE '%test%';").run().catch(() => {});
          await env.DB.prepare("DELETE FROM inventory_codes WHERE product_id = 'sp_test_1' OR LOWER(product_id) LIKE '%test%';").run().catch(() => {});

          // Extra multi-industry tables
          const extraStmts = [
            `CREATE TABLE IF NOT EXISTS categories (
              id TEXT PRIMARY KEY,
              industry_id TEXT NOT NULL,
              name TEXT NOT NULL,
              slug TEXT UNIQUE NOT NULL,
              icon TEXT,
              description TEXT,
              sort_order INTEGER NOT NULL DEFAULT 0,
              is_active INTEGER NOT NULL DEFAULT 1,
              created_at TEXT NOT NULL DEFAULT (datetime('now'))
            )`,
            `CREATE TABLE IF NOT EXISTS products (
              id TEXT PRIMARY KEY,
              title TEXT NOT NULL,
              slug TEXT UNIQUE NOT NULL,
              industry_id TEXT NOT NULL,
              category_id TEXT,
              product_type TEXT NOT NULL DEFAULT 'physical',
              original_price INTEGER NOT NULL DEFAULT 0,
              current_price INTEGER NOT NULL DEFAULT 0,
              discount_percent INTEGER NOT NULL DEFAULT 0,
              stock_quantity INTEGER NOT NULL DEFAULT 0,
              thumbnail_url TEXT,
              images_json TEXT,
              description TEXT,
              specifications_json TEXT,
              brand_name TEXT,
              rating_avg REAL NOT NULL DEFAULT 5.0,
              rating_count INTEGER NOT NULL DEFAULT 0,
              sold_count INTEGER NOT NULL DEFAULT 0,
              is_active INTEGER NOT NULL DEFAULT 1,
              created_at TEXT NOT NULL DEFAULT (datetime('now')),
              updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            )`,
            `CREATE TABLE IF NOT EXISTS product_variants (
              id TEXT PRIMARY KEY,
              product_id TEXT NOT NULL,
              sku TEXT UNIQUE NOT NULL,
              variant_name TEXT NOT NULL,
              attributes_json TEXT,
              price INTEGER NOT NULL,
              original_price INTEGER,
              stock_quantity INTEGER NOT NULL DEFAULT 0,
              image_url TEXT,
              is_active INTEGER NOT NULL DEFAULT 1,
              created_at TEXT NOT NULL DEFAULT (datetime('now')),
              FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
            )`,
            `CREATE TABLE IF NOT EXISTS vouchers (
              id TEXT PRIMARY KEY,
              code TEXT UNIQUE NOT NULL,
              title TEXT NOT NULL,
              description TEXT,
              discount_type TEXT NOT NULL DEFAULT 'fixed',
              discount_value INTEGER NOT NULL DEFAULT 0,
              min_order_value INTEGER NOT NULL DEFAULT 0,
              max_discount_amount INTEGER,
              voucher_scope TEXT NOT NULL DEFAULT 'platform',
              applicable_industry_ids TEXT,
              start_time TEXT,
              end_time TEXT,
              usage_limit INTEGER NOT NULL DEFAULT 1000,
              used_count INTEGER NOT NULL DEFAULT 0,
              is_active INTEGER NOT NULL DEFAULT 1,
              created_at TEXT NOT NULL DEFAULT (datetime('now'))
            )`,
            `CREATE TABLE IF NOT EXISTS shipping_orders (
              id TEXT PRIMARY KEY,
              order_id TEXT UNIQUE NOT NULL,
              carrier_code TEXT NOT NULL,
              tracking_code TEXT NOT NULL,
              shipping_fee INTEGER NOT NULL DEFAULT 0,
              sender_name TEXT,
              sender_phone TEXT,
              sender_address TEXT,
              recipient_name TEXT NOT NULL,
              recipient_phone TEXT NOT NULL,
              recipient_address TEXT NOT NULL,
              weight_grams INTEGER NOT NULL DEFAULT 500,
              shipping_status TEXT NOT NULL DEFAULT 'created',
              status_timeline_json TEXT,
              created_at TEXT NOT NULL DEFAULT (datetime('now')),
              updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            )`,
            `CREATE TABLE IF NOT EXISTS platform_leads (
              id TEXT PRIMARY KEY,
              full_name TEXT NOT NULL,
              phone TEXT NOT NULL,
              email TEXT,
              service_type TEXT NOT NULL,
              estimated_budget TEXT,
              notes TEXT,
              status TEXT NOT NULL DEFAULT 'new',
              created_at TEXT NOT NULL DEFAULT (datetime('now'))
            )`
          ];

          for (const stmt of extraStmts) {
            await env.DB.prepare(stmt).run().catch(() => {});
          }

          const res = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all<any>();
          const tables = (res.results || []).map((r: any) => r.name);

          return new Response(JSON.stringify({
            success: true,
            message: 'Toàn bộ 47+ bảng D1 đã được khởi tạo thành công!',
            totalTables: tables.length,
            tables,
          }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        } catch (e: any) {
          return new Response(JSON.stringify({ success: false, error: e?.message }), {
            status: 500,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        }
      }

      // 1. /api/sync with Cloudflare Edge Cache API (caches.default)
      if (pathname === '/api/sync') {
        if (method === 'GET') {
          const authHeader = (request.headers.get('Authorization') || '').trim();
          const syncKeyHeader = (request.headers.get('X-Sync-Key') || '').trim();
          const apiKeyHeader = (request.headers.get('X-Api-Key') || request.headers.get('X-Admin-Key') || '').trim();
          const hasCredentialHeaders = Boolean(authHeader || syncKeyHeader || apiKeyHeader);
          const hasSpecificKey = url.searchParams.has('key');
          // P1-2 (H4-2): `?fresh=1` / `?nocache=1` / `Cache-Control: no-cache` are IGNORED for unauthenticated
          // callers — they always go through the epoch-keyed caches.default + isolate cache path.
          const isPublic = !hasCredentialHeaders && !hasSpecificKey;
          const includeGamesParam = url.searchParams.get('include_games') === '1' || url.searchParams.get('include_games') === 'true';
          const currentEpoch = env.DB ? await getCatalogEpoch(env.DB) : '0';
          const etag = includeGamesParam ? `W/"sync-full-${currentEpoch}"` : `W/"sync-${currentEpoch}"`;
          const buildTag = typeof __BUILD_ID__ !== 'undefined' && __BUILD_ID__ ? __BUILD_ID__ : 'live';

          const reqHeaders = new Headers(request.headers);
          reqHeaders.set('X-Internal-Catalog-Epoch', currentEpoch);
          const epochCtx = { ...context, request: new Request(request, { headers: reqHeaders }) };

          // Đồng bộ tức thì qua Catalog Epoch + ETag / 304 + Edge Cache (caches.default keyed by epoch) cho public GET /api/sync.
          // P2-7 (H4-4): client keeps `Cache-Control: public, max-age=60, stale-while-revalidate=300`, but the shared
          // CDN layer gets `CDN-Cache-Control: no-store` + `Vary` on credential headers (Worker already caches by epoch).
          if (isPublic) {
            if (matchesIfNoneMatch(request.headers.get('If-None-Match'), etag)) {
              return new Response(null, {
                status: 304,
                headers: {
                  'Access-Control-Allow-Origin': '*',
                  'Access-Control-Expose-Headers': 'ETag, X-Catalog-Epoch, X-Cache-Status, X-Sync-Cache, X-Build-Id',
                  'Cache-Control': SYNC_PUBLIC_CLIENT_CACHE_CONTROL,
                  'CDN-Cache-Control': 'no-store',
                  'Vary': SYNC_VARY_HEADER,
                  'ETag': etag,
                  'X-Catalog-Epoch': currentEpoch,
                  'X-Cache-Status': 'NOT-MODIFIED',
                },
              });
            }

            const cache = typeof caches !== 'undefined' ? (caches as any).default : null;
            const cacheUrl = new URL(request.url);
            const cacheKey = cache
              ? new Request(
                  `${cacheUrl.origin}${cacheUrl.pathname}?_epoch=${encodeURIComponent(currentEpoch)}&_b=${encodeURIComponent(buildTag)}&_g=${includeGamesParam ? '1' : '0'}`,
                  { method: 'GET' }
                )
              : null;

            if (cache && cacheKey) {
              const cached = await cache.match(cacheKey);
              if (cached) {
                const resHeaders = new Headers(cached.headers);
                resHeaders.set('Cache-Control', SYNC_PUBLIC_CLIENT_CACHE_CONTROL);
                resHeaders.set('CDN-Cache-Control', 'no-store');
                resHeaders.set('Vary', SYNC_VARY_HEADER);
                resHeaders.set('ETag', etag);
                resHeaders.set('X-Catalog-Epoch', currentEpoch);
                resHeaders.set('X-Sync-Cache', 'HIT');
                resHeaders.set('CF-Edge-Cache-Status', 'HIT');
                return new Response(cached.body, { status: cached.status, headers: resHeaders });
              }
            }

            const response = await syncApi.onRequestGet(epochCtx);
            if (response.status === 200) {
              const responseText = normalizeSyncUpcomingGamesJson(await response.text());
              const headers = new Headers(response.headers);
              headers.set('Cache-Control', SYNC_PUBLIC_CLIENT_CACHE_CONTROL);
              headers.set('CDN-Cache-Control', 'no-store');
              headers.set('Vary', SYNC_VARY_HEADER);
              headers.set('ETag', etag);
              headers.set('X-Catalog-Epoch', currentEpoch);
              headers.set('Access-Control-Expose-Headers', 'ETag, X-Catalog-Epoch, X-Cache-Status, X-Sync-Cache, X-Server-Time, X-Build-Id');

              if (cache && cacheKey) {
                // KNOWN_ISSUES §1.C.2: never hand `CDN-Cache-Control: no-store` to the Cache API copy.
                const edgeHeaders = new Headers(headers);
                edgeHeaders.delete('CDN-Cache-Control');
                edgeHeaders.set('Cache-Control', SYNC_PUBLIC_CLIENT_CACHE_CONTROL);
                ctx.waitUntil(cache.put(cacheKey, new Response(responseText, { status: response.status, headers: edgeHeaders })));
              }

              const resOut = new Response(responseText, {
                status: response.status,
                headers,
              });
              resOut.headers.set('X-Sync-Cache', 'MISS');
              resOut.headers.set('CF-Edge-Cache-Status', 'MISS');
              return resOut;
            }
            const publicErrHeaders = new Headers(response.headers);
            publicErrHeaders.set('Cache-Control', SYNC_PRIVATE_CACHE_CONTROL);
            publicErrHeaders.set('CDN-Cache-Control', 'no-store');
            publicErrHeaders.set('Vary', SYNC_VARY_HEADER);
            return new Response(response.body, { status: response.status, headers: publicErrHeaders });
          }

          // P2-7 (H4-4): the ENTIRE non-public branch (Authorization / X-Sync-Key / X-Admin-Key / X-Api-Key / ?key=)
          // is private + no-store regardless of status or whether the credential was accepted.
          const bypassRes = await syncApi.onRequestGet(epochCtx);
          const bypassHeaders = new Headers(bypassRes.headers);
          bypassHeaders.set('Cache-Control', SYNC_PRIVATE_CACHE_CONTROL);
          bypassHeaders.set('CDN-Cache-Control', 'no-store');
          bypassHeaders.set('Vary', SYNC_VARY_HEADER);
          bypassHeaders.set('X-Cache-Status', 'BYPASS');
          if (bypassRes.status === 200) {
            const normalizedBody = normalizeSyncUpcomingGamesJson(await bypassRes.text());
            bypassHeaders.set('ETag', etag);
            bypassHeaders.set('X-Catalog-Epoch', currentEpoch);
            bypassHeaders.set('Access-Control-Expose-Headers', 'ETag, X-Catalog-Epoch, X-Cache-Status, X-Server-Time, X-Build-Id');
            return new Response(normalizedBody, {
              status: bypassRes.status,
              headers: bypassHeaders,
            });
          }
          return new Response(bypassRes.body, { status: bypassRes.status, headers: bypassHeaders });
        }

        if (method === 'POST') {
          const postRes = await syncApi.onRequestPost(context);
          // Purge Edge Cache toàn cầu (Global REST API + PoP cục bộ)
          await invalidateCatalogEdgeCache(ctx, request, env);
          return postRes;
        }
      }

      // 1b. /api/sync-lite (Lightweight Homepage Data Sync - ~49KB, TTFB < 100ms)
      if (pathname === '/api/sync-lite') {
        if (method === 'OPTIONS') {
          return await syncLiteApi.onRequestOptions(context);
        }
        if (method === 'GET') {
          return await syncLiteApi.onRequestGet(context);
        }
      }

      // 1b. /api/realtime-events (CDN edge cached real events & stats endpoint with 15s Edge Cache)
      if (pathname === '/api/realtime-events') {
        if (method === 'GET') {
          if (typeof caches !== 'undefined' && (caches as any).default) {
            const reqUrl = new URL(request.url);
            // Chỉ bypass Edge Cache khi truyền rõ ?fresh=1 / ?nocache=1 / ?force=1 (chống poller ?t= làm mất cache)
            const isFreshRequested = reqUrl.searchParams.has('fresh') || reqUrl.searchParams.has('force') || reqUrl.searchParams.has('nocache');

            const cache = (caches as any).default;
            const cacheUrl = new URL(request.url);
            cacheUrl.search = '';
            const cacheKey = new Request(cacheUrl.toString(), { method: 'GET' });

            if (!isFreshRequested) {
              try {
                const cached = await cache.match(cacheKey);
                if (cached) {
                  const res = new Response(cached.body, cached);
                  res.headers.set('CF-Edge-Cache-Status', 'HIT');
                  return res;
                }
              } catch {}
            }

            const response = await realtimeEventsApi.onRequestGet(context);
            if (response.status === 200) {
              const responseText = await response.text();
              const headers = new Headers(response.headers);
              headers.delete('CDN-Cache-Control');
              headers.delete('Set-Cookie');
              headers.set('Cache-Control', 'public, max-age=10, s-maxage=15, stale-while-revalidate=30');

              const cacheToPut = new Response(responseText, {
                status: response.status,
                headers,
              });
              ctx.waitUntil(Promise.resolve(cache.put(cacheKey, cacheToPut)).catch(() => {}));

              const resOut = new Response(responseText, {
                status: response.status,
                headers,
              });
              resOut.headers.set('CF-Edge-Cache-Status', 'MISS');
              return resOut;
            }
            return response;
          }

          if (realtimeEventsApi.onRequestGet) return await realtimeEventsApi.onRequestGet(context);
        }
        if (method === 'OPTIONS' && realtimeEventsApi.onRequestOptions) return await realtimeEventsApi.onRequestOptions(context);
      }

      // 1c. /api/metrics/synced (Global deterministic snapshot with 30s Edge Cache)
      if (pathname === '/api/metrics/synced') {
        if (method === 'GET') {
          if (typeof caches !== 'undefined' && (caches as any).default) {
            const reqUrl = new URL(request.url);
            const isFreshRequested = reqUrl.searchParams.has('fresh') || reqUrl.searchParams.has('force') || reqUrl.searchParams.has('nocache');

            const cache = (caches as any).default;
            const cacheUrl = new URL(request.url);
            cacheUrl.search = '';
            const cacheKey = new Request(cacheUrl.toString(), { method: 'GET' });

            if (!isFreshRequested) {
              try {
                const cached = await cache.match(cacheKey);
                if (cached) {
                  const res = new Response(cached.body, cached);
                  res.headers.set('CF-Edge-Cache-Status', 'HIT');
                  return res;
                }
              } catch {}
            }

            const response = await metricsSyncedApi.onRequestGet(context);
            if (response.status === 200) {
              const responseText = await response.text();
              const headers = new Headers(response.headers);
              headers.delete('CDN-Cache-Control');
              headers.delete('Set-Cookie');
              headers.set('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=60');

              const cacheToPut = new Response(responseText, {
                status: response.status,
                headers,
              });
              ctx.waitUntil(Promise.resolve(cache.put(cacheKey, cacheToPut)).catch(() => {}));

              const resOut = new Response(responseText, {
                status: response.status,
                headers,
              });
              resOut.headers.set('CF-Edge-Cache-Status', 'MISS');
              return resOut;
            }
            return response;
          }

          return await metricsSyncedApi.onRequestGet(context);
        }
      }

      if (pathname === '/api/games') {
        if (method === 'OPTIONS' && gamesApi.onRequestOptions) return await gamesApi.onRequestOptions(context);
        if (!isLegacyGamePortalEnabled(env)) return buildLegacyPortalGoneResponse();
        if (method === 'GET' && gamesApi.onRequestGet) {
          const reqUrl = new URL(request.url);
          const isNoCache = reqUrl.searchParams.has('nocache') ||
                            reqUrl.searchParams.has('fresh') ||
                            request.headers.get('Cache-Control')?.includes('no-cache') ||
                            request.headers.get('Pragma')?.includes('no-cache');

          // Edge Cache API: caches.default with cache key by full query string
          if (!isNoCache && typeof caches !== 'undefined' && (caches as any).default) {
            const cache = (caches as any).default;
            const cacheKey = new Request(request.url, { method: 'GET' });

            const cached = await cache.match(cacheKey);
            if (cached) {
              const res = new Response(cached.body, cached);
              res.headers.set('CF-Edge-Cache-Status', 'HIT');
              return res;
            }

            const response = await gamesApi.onRequestGet(context);
            if (response.status === 200) {
              const responseText = await response.text();
              const headers = new Headers(response.headers);
              // Cache at edge for 120s, stale-while-revalidate for 600s
              headers.set('Cache-Control', 'public, max-age=60, s-maxage=120, stale-while-revalidate=600');

              const cacheToPut = new Response(responseText, {
                status: response.status,
                headers,
              });
              ctx.waitUntil(cache.put(cacheKey, cacheToPut));

              const resOut = new Response(responseText, {
                status: response.status,
                headers,
              });
              resOut.headers.set('CF-Edge-Cache-Status', 'MISS');
              return resOut;
            }
            return response;
          }

          return await gamesApi.onRequestGet(context);
        }
        if (method === 'OPTIONS' && gamesApi.onRequestOptions) return await gamesApi.onRequestOptions(context);
      }

      // 2. /api/stats
      if (pathname === '/api/stats') {
        if (method === 'GET' && statsApi.onRequestGet) return await statsApi.onRequestGet(context);
      }

      // 3. /api/vote
      if (pathname === '/api/vote') {
        if (method === 'POST' && voteApi.onRequestPost) return await voteApi.onRequestPost(context);
      }

      // 4. /api/auth/*
      if (pathname === '/api/auth/login') {
        if (method === 'POST') return await loginApi.onRequestPost(context);
      }
      if (pathname === '/api/auth/register') {
        if (method === 'POST') return await registerApi.onRequestPost(context);
      }
      if (pathname === '/api/auth/me') {
        if (method === 'GET') return await meApi.onRequestGet(context);
        if (method === 'POST' && meApi.onRequestPost) return await meApi.onRequestPost(context);
        if (method === 'PUT' && meApi.onRequestPut) return await meApi.onRequestPut(context);
      }
      if (pathname === '/api/auth/reset-password') {
        if (method === 'POST') return await resetPasswordApi.onRequestPost(context);
      }
      if (pathname === '/api/auth/verify-email') {
        if (method === 'OPTIONS' && verifyEmailApi.onRequestOptions) return await verifyEmailApi.onRequestOptions(context);
        if (method === 'POST' && verifyEmailApi.onRequestPost) return await verifyEmailApi.onRequestPost(context);
      }
      if (pathname === '/api/auth/turnstile-config') {
        if (method === 'OPTIONS') return await turnstileConfigApi.onRequestOptions(context);
        if (method === 'GET') return await turnstileConfigApi.onRequestGet(context);
      }
      if (pathname.startsWith('/api/auth/passkey')) {
        const passkeyRes = await handlePasskeyRoutes(routeCtx);
        if (passkeyRes) return passkeyRes;
      }

      // 5. /api/orders/*
      if (pathname === '/api/orders/create-qr') {
        if (method === 'OPTIONS' && ordersCreateQrApi.onRequestOptions) return await ordersCreateQrApi.onRequestOptions(context);
        if (method === 'POST') {
          const res = await ordersCreateQrApi.onRequestPost(context);
          if (res.status === 200) {
            await invalidateCatalogEdgeCache(ctx, request, env);
          }
          return res;
        }
      }
      if (pathname === '/api/orders/status') {
        if (method === 'OPTIONS' && ordersStatusApi.onRequestOptions) return await ordersStatusApi.onRequestOptions(context);
        if (method === 'GET' && ordersStatusApi.onRequestGet) return await ordersStatusApi.onRequestGet(context);
      }
      if (pathname === '/api/orders/create' || pathname === '/api/orders') {
        if (method === 'POST') {
          const res = await ordersCreateApi.onRequestPost(context);
          if (res.status === 200) {
            const stockDepleted = res.headers.get('X-Stock-Depleted') === '1';
            await invalidateCatalogEdgeCache(ctx, request, env, [], {
              coalesceCooldownMs: 15_000,
              forceImmediate: stockDepleted,
            });
          }
          return res;
        }
      }

      // 5b. /api/orders/:id/confirm-received (Bảo chứng 168h: Khách xác nhận đã nhận hàng -> Giải ngân cho người bán)
      if (pathname.match(/^\/api\/orders\/([^\/]+)\/confirm-received$/)) {
        if (method === 'OPTIONS') {
          return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': '*' } });
        }
        if (method === 'POST') {
          if (!env.DB) return new Response(JSON.stringify({ success: false, message: 'D1 binding DB is missing' }), { status: 500, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
          const authHeader = request.headers.get('Authorization') || '';
          const token = extractUserAiKeyFromRequest(request) || authHeader.replace(/^Bearer\s+/i, '').trim();
          const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET, { requiredScope: 'disputes' });
          if (!auth.authenticated || !auth.member) {
            const status = auth.required_scope ? 403 : 401;
            return new Response(JSON.stringify({ success: false, message: auth.error || 'Yêu cầu đăng nhập hợp lệ để xác nhận nhận hàng.', code: auth.required_scope ? 'MISSING_SCOPE' : 'UNAUTHORIZED' }), {
              status,
              headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
            });
          }
          const match = pathname.match(/^\/api\/orders\/([^\/]+)\/confirm-received$/);
          const orderId = match ? match[1] : '';
          const userId = auth.member.id;
          const roleUpper = String(auth.member.role || '').toUpperCase();
          const isAdmin = auth.authType !== 'USER_AI_KEY' && (roleUpper === 'ADMIN' || roleUpper === 'SUPER_ADMIN');
          const result = await confirmReceivedAndRelease(env.DB, orderId, userId, `user_${userId}`, isAdmin);
          return new Response(JSON.stringify(result), {
            status: result.success ? 200 : 400,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        }
      }

      // 5c. /api/orders/:id/dispute (Bảo chứng 168h: Khách khiếu nại trong 168h -> Đóng băng tiền, chờ Admin xử lý)
      if (pathname.match(/^\/api\/orders\/([^\/]+)\/dispute$/)) {
        if (method === 'OPTIONS') {
          return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': '*' } });
        }
        if (method === 'POST') {
          if (!env.DB) return new Response(JSON.stringify({ success: false, message: 'D1 binding DB is missing' }), { status: 500, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
          const authHeader = request.headers.get('Authorization') || '';
          const token = extractUserAiKeyFromRequest(request) || authHeader.replace(/^Bearer\s+/i, '').trim();
          const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET, { requiredScope: 'disputes' });
          if (!auth.authenticated || !auth.member) {
            const status = auth.required_scope ? 403 : 401;
            return new Response(JSON.stringify({ success: false, message: auth.error || 'Yêu cầu đăng nhập hợp lệ để khiếu nại đơn hàng.', code: auth.required_scope ? 'MISSING_SCOPE' : 'UNAUTHORIZED' }), {
              status,
              headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
            });
          }
          const match = pathname.match(/^\/api\/orders\/([^\/]+)\/dispute$/);
          const orderId = match ? match[1] : '';
          const userId = auth.member.id;
          const body: any = await request.json().catch(() => ({}));
          const reason = body?.reason || 'Hàng lỗi hoặc không nhận được hàng';
          const detail = body?.detail || '';
          const result = await fileOrderDispute(env.DB, { orderId, userId, reason, detail });
          return new Response(JSON.stringify(result), {
            status: result.success ? 200 : 400,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        }
      }

      // 5d. /api/orders/auto-release-escrow (Bảo chứng 168h: Tự động giải ngân sau 168h không khiếu nại — POST only)
      if (pathname === '/api/orders/auto-release-escrow') {
        if (method === 'OPTIONS') {
          return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Cron-Secret, X-Admin-Key' } });
        }
        if (method !== 'POST') {
          return new Response(JSON.stringify({ success: false, error: 'Method Not Allowed' }), { status: 405, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', Allow: 'POST, OPTIONS' } });
        }
        if (!env.DB) return new Response(JSON.stringify({ success: false, message: 'D1 binding DB is missing' }), { status: 500, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
        const authHeader = request.headers.get('Authorization') || '';
        const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
        const headerCronSecret = String(request.headers.get('X-Cron-Secret') || '').trim();
        const suppliedCron = bearerToken || headerCronSecret;
        const configuredCron = String(env.CRON_SECRET || '').trim();
        const isCronSecret = Boolean(configuredCron.length >= 16 && suppliedCron && timingSafeEqualStr(suppliedCron, configuredCron));
        const escrowAdminAuth = isCronSecret ? { authorized: true } : await verifyAdminAuth(request, env as any, 'ESCROW_MANAGE');
        if (!isCronSecret && !escrowAdminAuth.authorized) {
          return new Response(JSON.stringify({ success: false, message: 'Yêu cầu quyền ESCROW_MANAGE hoặc Cron Secret hợp lệ để chạy giải ngân tự động.' }), {
            status: (escrowAdminAuth as any).statusCode || 401,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        }
        const result = await autoReleaseDueEscrow(env.DB, 'system_auto_release_168h');
        return new Response(JSON.stringify({ success: true, ...result }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        });
      }

      // 5e. /api/admin/orders/:id/resolve-dispute (Admin xử lý khiếu nại: RELEASE hoặc REFUND)
      if (pathname.match(/^\/api\/admin\/orders\/([^\/]+)\/resolve-dispute$/)) {
        if (method === 'OPTIONS') {
          return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': '*' } });
        }
        if (method === 'POST') {
          if (!env.DB) return new Response(JSON.stringify({ success: false, message: 'D1 binding DB is missing' }), { status: 500, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
          const disputeAdminAuth = await verifyAdminAuth(request, env as any, 'ORDERS_DISPUTES_MANAGE');
          if (!disputeAdminAuth.authorized) {
            return new Response(JSON.stringify({ success: false, message: disputeAdminAuth.error || 'Yêu cầu quyền ORDERS_DISPUTES_MANAGE để xử lý khiếu nại đơn hàng.' }), {
              status: disputeAdminAuth.statusCode || 403,
              headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
            });
          }
          const match = pathname.match(/^\/api\/admin\/orders\/([^\/]+)\/resolve-dispute$/);
          const orderId = match ? match[1] : '';
          const adminId = disputeAdminAuth.adminId || 'admin';
          const body: any = await request.json().catch(() => ({}));
          const resolution = body?.resolution === 'REFUND' ? 'REFUND' : 'RELEASE';
          const note = body?.note || '';
          const result = await resolveAdminDispute(env.DB, { orderId, resolution, adminId, note });
          return new Response(JSON.stringify(result), {
            status: result.success ? 200 : 400,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        }
      }

      // 5f. /api/products/:id/reviews & /api/reviews (Public reviews & ratings)
      if (pathname.match(/^\/api\/products\/([^\/]+)\/reviews$/) || pathname === '/api/reviews') {
        const prodMatch = pathname.match(/^\/api\/products\/([^\/]+)\/reviews$/);
        const productId = prodMatch ? prodMatch[1] : url.searchParams.get('productId');
        if (method === 'OPTIONS') {
          return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': '*' } });
        }
        if (!env.DB) return new Response(JSON.stringify({ success: false, message: 'D1 binding DB is missing' }), { status: 500, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
        if (method === 'GET') {
          if (!productId) {
            return new Response(JSON.stringify({ success: false, message: 'Thiếu productId' }), { status: 400, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
          }
          const authHeader = request.headers.get('Authorization') || '';
          const token = authHeader.replace(/^Bearer\s+/i, '').trim();
          let currentUserId: string | undefined = undefined;
          if (token) {
            const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
            if (auth.authenticated && auth.member) {
              currentUserId = auth.member.id;
            }
          }
          const reviewsData = await getProductReviews(env.DB, productId, currentUserId);
          return new Response(JSON.stringify({ success: true, ...reviewsData }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        }
        if (method === 'POST') {
          const authHeader = request.headers.get('Authorization') || '';
          const token = authHeader.replace(/^Bearer\s+/i, '').trim();
          const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
          if (!auth.authenticated || !auth.member) {
            return new Response(JSON.stringify({ success: false, message: 'Vui lòng đăng nhập để gửi đánh giá sản phẩm.', code: 'UNAUTHORIZED' }), {
              status: 401,
              headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
            });
          }
          const userId = auth.member.id;
          const body: any = await request.json().catch(() => ({}));
          const targetProductId = productId || body?.productId;
          const rating = Number(body?.rating);
          const comment = String(body?.comment || '');
          const userName = auth.member.display_name || auth.member.username || 'Khách hàng';

          if (!targetProductId) {
            return new Response(JSON.stringify({ success: false, message: 'Thiếu productId', code: 'MISSING_PRODUCT_ID' }), {
              status: 400,
              headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
            });
          }

          const result = await createProductReview(env.DB, {
            productId: targetProductId,
            userId,
            userName,
            rating,
            comment,
          });

          return new Response(JSON.stringify(result), {
            status: result.success ? 200 : (result.code === 'NOT_PURCHASED' ? 403 : 400),
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        }
      }

      // 5g. /api/admin/reviews (Admin review moderation: list, approve, reject, delete)
      if (pathname === '/api/admin/reviews' || pathname.startsWith('/api/admin/reviews/')) {
        if (method === 'OPTIONS') {
          return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS', 'Access-Control-Allow-Headers': '*' } });
        }
        if (!env.DB) return new Response(JSON.stringify({ success: false, message: 'D1 binding DB is missing' }), { status: 500, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });

        const reviewsAdminAuth = await verifyAdminAuth(request, env as any, 'REVIEWS_MANAGE');
        if (!reviewsAdminAuth.authorized) {
          return new Response(JSON.stringify({ success: false, message: reviewsAdminAuth.error || 'Yêu cầu quyền REVIEWS_MANAGE để kiểm duyệt đánh giá.' }), {
            status: reviewsAdminAuth.statusCode || 403,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        }
        if (pathname === '/api/admin/reviews' && method === 'GET') {
          const status = url.searchParams.get('status') || undefined;
          const listRes = await listAdminReviews(env.DB, status);
          return new Response(JSON.stringify(listRes), {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        }
        const approveMatch = pathname.match(/^\/api\/admin\/reviews\/([^\/]+)\/approve$/);
        if (approveMatch && method === 'POST') {
          const res = await approveReview(env.DB, approveMatch[1]);
          return new Response(JSON.stringify(res), {
            status: res.success ? 200 : 400,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        }
        const rejectMatch = pathname.match(/^\/api\/admin\/reviews\/([^\/]+)\/reject$/);
        if (rejectMatch && method === 'POST') {
          const body: any = await request.json().catch(() => ({}));
          const res = await rejectReview(env.DB, rejectMatch[1], body?.adminNote);
          return new Response(JSON.stringify(res), {
            status: res.success ? 200 : 400,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        }
        const deleteMatch = pathname.match(/^\/api\/admin\/reviews\/([^\/]+)$/);
        if (deleteMatch && method === 'DELETE') {
          const res = await deleteReview(env.DB, deleteMatch[1]);
          return new Response(JSON.stringify(res), {
            status: res.success ? 200 : 400,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          });
        }
      }

      // 6c. /api/webhooks/shipping/:carrier (GHTK / GHN / Viettel Post Carrier Status Webhook)
      const matchShippingWebhook = pathname.match(/^\/api\/webhooks\/shipping\/([^/]+)$/);
      if (matchShippingWebhook) {
        context.params = { ...(context.params || {}), carrier: matchShippingWebhook[1] };
        if (method === 'OPTIONS') return await shippingCarrierWebhookApi.onRequestOptions(context);
        if (method === 'POST') return await shippingCarrierWebhookApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 6. /api/webhooks/sepay
      if (pathname === '/api/webhooks/sepay' || pathname === '/api/webhooks') {
        if (method === 'POST') return await sepayWebhookApi.onRequestPost(context);
        if (method === 'GET' && sepayWebhookApi.onRequestGet) return await sepayWebhookApi.onRequestGet(context);
      }

      // 6b. /api/webhooks/affiliate-postback (PA1 Affiliate Postback HMAC)
      if (pathname === '/api/webhooks/affiliate-postback') {
        if (method === 'OPTIONS') return await affiliatePostbackWebhookApi.onRequestOptions(context);
        if (method === 'POST') return await affiliatePostbackWebhookApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 7. /api/giveaways/claim (epoch bumped once inside claim.ts when a new code is claimed)
      if (pathname === '/api/giveaways/claim') {
        if (method === 'OPTIONS') return await giveawaysClaimApi.onRequestOptions(context);
        if (method === 'POST') {
          return await giveawaysClaimApi.onRequestPost(context);
        }
      }

      // 7b. /api/giveaways/simulate (epoch bumped once inside simulate.ts only when simulatedCount > 0)
      if (pathname === '/api/giveaways/simulate') {
        if (method === 'OPTIONS') return await giveawaysSimulateApi.onRequestOptions(context);
        if (method === 'GET') return await giveawaysSimulateApi.onRequestGet(context);
        if (method === 'POST') {
          return await giveawaysSimulateApi.onRequestPost(context);
        }
      }

      // 7c. /api/giveaways/manage & /api/giveaways (Giveaway Full Management Edge API)
      if (pathname === '/api/giveaways/manage' || pathname === '/api/giveaways') {
        if (method === 'OPTIONS') return await giveawaysManageApi.onRequestOptions(context);
        if (method === 'POST') return await giveawaysManageApi.onRequestPost(context);
        if (method === 'PUT') return await giveawaysManageApi.onRequestPut(context);
        if (method === 'DELETE') return await giveawaysManageApi.onRequestDelete(context);
        return await giveawaysManageApi.onRequestGet(context);
      }

      // 7d. /api/event-scheduler & /api/events/schedule (Event Scheduler & Countdown Full Management Edge API)
      if (pathname === '/api/event-scheduler' || pathname === '/api/events/schedule') {
        if (method === 'OPTIONS') return await eventSchedulerApi.onRequestOptions(context);
        if (method === 'POST') return await eventSchedulerApi.onRequestPost(context);
        if (method === 'PUT') return await eventSchedulerApi.onRequestPut(context);
        if (method === 'DELETE') return await eventSchedulerApi.onRequestDelete(context);
        return await eventSchedulerApi.onRequestGet(context);
      }

      // 7e. /api/store/manage & /api/store & /api/products/manage (Store & Inventory Full Management API)
      if (pathname === '/api/store/manage' || pathname === '/api/store' || pathname === '/api/products/manage') {
        if (method === 'OPTIONS') return await storeManageApi.onRequestOptions(context);
        if (method === 'POST') return await storeManageApi.onRequestPost(context);
        return await storeManageApi.onRequestGet(context);
      }

      // 7f. /api/store/my-offer (First Purchase Offer Eligibility Check API)
      if (pathname === '/api/store/my-offer') {
        if (method === 'OPTIONS') return await storeMyOfferApi.onRequestOptions(context);
        return await storeMyOfferApi.onRequestGet(context);
      }

      // 7g. /api/store/escalating (Escalating Price Query API)
      if (pathname === '/api/store/escalating') {
        if (method === 'OPTIONS') return await escalatingApi.onRequestOptions(context);
        return await escalatingApi.onRequestGet(context);
      }

      // 7h. Universal Mall Commerce Platform RESTful APIs
      // Products API (/api/products & /api/products/:id)
      if (pathname === '/api/products') {
        if (method === 'OPTIONS') return await productsIndexApi.onRequestOptions(context);
        if (method === 'POST') return await productsIndexApi.onRequestPost(context);
        return await productsIndexApi.onRequestGet(context);
      }
      if (pathname.startsWith('/api/products/') && pathname !== '/api/products') {
        const prodId = pathname.replace('/api/products/', '').trim();
        const customContext = { ...context, params: { id: prodId } };
        if (method === 'OPTIONS') return await productsIdApi.onRequestOptions(customContext);
        if (method === 'PUT' || method === 'PATCH') return await productsIdApi.onRequestPut(customContext);
        if (method === 'DELETE') return await productsIdApi.onRequestDelete(customContext);
        return await productsIdApi.onRequestGet(customContext);
      }

      // Categories API (/api/categories & /api/categories/:id)
      if (pathname === '/api/categories') {
        if (method === 'OPTIONS') return await categoriesIndexApi.onRequestOptions(context);
        if (method === 'POST') return await categoriesIndexApi.onRequestPost(context);
        return await categoriesIndexApi.onRequestGet(context);
      }
      if (pathname.startsWith('/api/categories/') && pathname !== '/api/categories') {
        const catId = pathname.replace('/api/categories/', '').trim();
        const customContext = { ...context, params: { id: catId } };
        if (method === 'OPTIONS') return await categoriesIdApi.onRequestOptions(customContext);
        if (method === 'PUT' || method === 'PATCH') return await categoriesIdApi.onRequestPut(customContext);
        if (method === 'DELETE') return await categoriesIdApi.onRequestDelete(customContext);
      }

      // Brand Identity Public & Admin APIs (/api/brand, /api/admin/brand)
      if (pathname === '/api/brand') {
        if (method === 'OPTIONS') return await brandPublicApi.onRequestOptions(context);
        return await brandPublicApi.onRequestGet(context);
      }
      if (pathname === '/api/admin/brand') {
        if (method === 'OPTIONS') return await adminBrandApi.onRequestOptions(context);
        if (method === 'PUT' || method === 'PATCH') return await adminBrandApi.onRequestPut(context);
        if (method === 'POST') return await adminBrandApi.onRequestPost(context);
        return await adminBrandApi.onRequestGet(context);
      }

      // Homepage Sections Public API (/api/homepage-sections)
      if (pathname === '/api/homepage-sections') {
        if (method === 'OPTIONS') return await homepageSectionsPublicApi.onRequestOptions(context);
        if (method === 'GET') return await homepageSectionsPublicApi.onRequestGet(context);
        if (method === 'PUT') return await homepageSectionsPublicApi.onRequestPut(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // Vouchers API (/api/vouchers, /api/admin/vouchers, /api/vouchers/verify, /api/vouchers/redeem & /api/vouchers/:id)
      if (pathname === '/api/vouchers/redeem' || pathname === '/api/admin/vouchers/redeem') {
        if (method === 'OPTIONS') return await vouchersRedeemApi.onRequestOptions(context);
        if (method === 'POST') return await vouchersRedeemApi.onRequestPost(context);
      }
      if (pathname === '/api/vouchers/verify' || pathname === '/api/admin/vouchers/verify') {
        if (method === 'OPTIONS') return await vouchersVerifyApi.onRequestOptions(context);
        if (method === 'POST') return await vouchersVerifyApi.onRequestPost(context);
      }
      if (pathname === '/api/vouchers' || pathname === '/api/admin/vouchers') {
        if (method === 'OPTIONS') return await vouchersIndexApi.onRequestOptions(context);
        if (method === 'POST') return await vouchersIndexApi.onRequestPost(context);
        return await vouchersIndexApi.onRequestGet(context);
      }
      if ((pathname.startsWith('/api/vouchers/') && pathname !== '/api/vouchers') ||
          (pathname.startsWith('/api/admin/vouchers/') && pathname !== '/api/admin/vouchers')) {
        const voucherId = pathname.replace(/^\/api\/(?:admin\/)?vouchers\//, '').trim();
        const customContext = { ...context, params: { id: voucherId } };
        if (method === 'OPTIONS') return await vouchersIdApi.onRequestOptions(customContext);
        if (method === 'PUT' || method === 'PATCH') return await vouchersIdApi.onRequestPut(customContext);
        if (method === 'DELETE') return await vouchersIdApi.onRequestDelete(customContext);
        return await vouchersIdApi.onRequestGet(customContext);
      }

      // Shipping Fee Calculation API (/api/shipping/calculate-fee)
      if (pathname === '/api/shipping/calculate-fee') {
        if (method === 'OPTIONS') return await shippingCalculateFeeApi.onRequestOptions(context);
        if (method === 'POST') return await shippingCalculateFeeApi.onRequestPost(context);
        return await shippingCalculateFeeApi.onRequestGet(context);
      }

      // Shipping Orders API (/api/shipping & /api/shipping/:id)
      if (pathname === '/api/shipping') {
        if (method === 'OPTIONS') return await shippingIndexApi.onRequestOptions(context);
        if (method === 'POST') return await shippingIndexApi.onRequestPost(context);
        return await shippingIndexApi.onRequestGet(context);
      }
      if (pathname.startsWith('/api/shipping/order/') && pathname !== '/api/shipping/order/') {
        const orderShipId = pathname.replace('/api/shipping/order/', '').trim();
        const customContext = { ...context, params: { id: orderShipId } };
        if (method === 'OPTIONS') return await shippingOrderIdApi.onRequestOptions(customContext);
        if (method === 'POST') return await shippingOrderIdApi.onRequestPost(customContext);
        if (method === 'GET') return await shippingOrderIdApi.onRequestGet(customContext);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname.startsWith('/api/shipping/') && pathname !== '/api/shipping') {
        const shipId = pathname.replace('/api/shipping/', '').trim();
        const customContext = { ...context, params: { id: shipId } };
        if (method === 'OPTIONS') return await shippingIdApi.onRequestOptions(customContext);
        if (method === 'DELETE') return await shippingIdApi.onRequestDelete(customContext);
        if (method === 'PATCH' || method === 'PUT') return await shippingIdApi.onRequestPatch(customContext);
        return await shippingIdApi.onRequestGet(customContext);
      }

      // Platform Leads API (/api/platform-leads/visibility, /api/platform-solutions/visibility, /api/platform-leads, /api/tenant-leads & /api/platform-leads/:id)
      if (pathname === '/api/platform-leads/visibility' || pathname === '/api/platform-solutions/visibility') {
        if (method === 'OPTIONS') return await platformLeadsVisibilityApi.onRequestOptions(context);
        if (method === 'GET' || method === 'HEAD') return await platformLeadsVisibilityApi.onRequestGet(context);
        if (method === 'PUT' || method === 'PATCH') return await platformLeadsVisibilityApi.onRequestPut(context);
        return new Response(
          JSON.stringify({ success: false, code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' }),
          {
            status: 405,
            headers: {
              'Content-Type': 'application/json',
              'Access-Control-Allow-Origin': '*',
              Allow: 'GET, HEAD, PUT, PATCH, OPTIONS',
              'Cache-Control': 'no-store',
            },
          }
        );
      }
      if (pathname === '/api/platform-leads' || pathname === '/api/tenant-leads') {
        if (method === 'OPTIONS') return await platformLeadsIndexApi.onRequestOptions(context);
        if (method === 'POST') return await platformLeadsIndexApi.onRequestPost(context);
        return await platformLeadsIndexApi.onRequestGet(context);
      }
      if ((pathname.startsWith('/api/platform-leads/') || pathname.startsWith('/api/tenant-leads/')) && pathname !== '/api/platform-leads' && pathname !== '/api/tenant-leads') {
        const leadId = pathname.replace(/^\/api\/(platform-leads|tenant-leads)\//, '').trim();
        const customContext = { ...context, params: { id: leadId } };
        if (method === 'OPTIONS') return await platformLeadsIdApi.onRequestOptions(customContext);
        if (method === 'PATCH' || method === 'PUT') return await platformLeadsIdApi.onRequestPatch(customContext);
        if (method === 'DELETE') return await platformLeadsIdApi.onRequestDelete(customContext);
        return new Response(
          JSON.stringify({ success: false, code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' }),
          {
            status: 405,
            headers: {
              'Content-Type': 'application/json',
              'Access-Control-Allow-Origin': '*',
              Allow: platformLeadsIdApi.PLATFORM_LEAD_ID_ALLOW_METHODS,
              'Cache-Control': 'no-store',
            },
          }
        );
      }

      // Multi-Tier Shopee & TikTok Deal Hunter APIs (/api/deal-hunter/*, /api/seller/deal-hunter*, /api/admin/deal-hunter/*, /api/webhooks/deal-hunter/:provider)
      const normalizedDealPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
      if (normalizedDealPath === '/api/deal-hunter/config') {
        return await dispatchDealHunterApiModule(dealHunterConfigApi, context, method, 'GET, HEAD, OPTIONS');
      }
      if (normalizedDealPath === '/api/deal-hunter/resolve') {
        return await dispatchDealHunterApiModule(dealHunterResolveApi, context, method, 'POST, OPTIONS');
      }
      if (normalizedDealPath === '/api/deal-hunter/my-cashback') {
        return await dispatchDealHunterApiModule(dealHunterMyCashbackApi, context, method, 'GET, HEAD, OPTIONS');
      }
      if (normalizedDealPath === '/api/seller/deal-hunter') {
        return await dispatchDealHunterApiModule(sellerDealHunterIndexApi, context, method, 'GET, HEAD, PUT, OPTIONS');
      }
      if (normalizedDealPath === '/api/seller/deal-hunter/offers') {
        return await dispatchDealHunterApiModule(
          sellerDealHunterOffersApi,
          context,
          method,
          'GET, HEAD, POST, PUT, DELETE, OPTIONS'
        );
      }
      if (normalizedDealPath === '/api/admin/deal-hunter/settings') {
        return await dispatchDealHunterApiModule(
          adminDealHunterSettingsApi,
          context,
          method,
          'GET, HEAD, PUT, POST, OPTIONS'
        );
      }
      if (normalizedDealPath === '/api/admin/deal-hunter/sellers') {
        return await dispatchDealHunterApiModule(
          adminDealHunterSellersApi,
          context,
          method,
          'GET, HEAD, PATCH, PUT, OPTIONS'
        );
      }
      if (normalizedDealPath === '/api/admin/deal-hunter/catalog') {
        return await dispatchDealHunterApiModule(
          adminDealHunterCatalogApi,
          context,
          method,
          'GET, HEAD, POST, PUT, DELETE, OPTIONS'
        );
      }
      if (normalizedDealPath === '/api/admin/deal-hunter/conversions') {
        return await dispatchDealHunterApiModule(
          adminDealHunterConversionsApi,
          context,
          method,
          'GET, HEAD, POST, OPTIONS'
        );
      }
      const matchDealHunterWebhook = normalizedDealPath.match(/^\/api\/webhooks\/deal-hunter\/([^/]+)$/);
      if (matchDealHunterWebhook) {
        const providerParam = decodeURIComponent(matchDealHunterWebhook[1]);
        const webhookContext = {
          ...context,
          params: { ...(context.params || {}), provider: providerParam },
        };
        return await dispatchDealHunterApiModule(
          dealHunterProviderWebhookApi,
          webhookContext,
          method,
          'POST, OPTIONS'
        );
      }

      // Passive Tick: Tự động chạy quét mô phỏng mỗi 5 phút một cách nhẹ nhàng
      if (env.DB && (Date.now() - lastGiveawaySimulationTick > 300000)) {
        lastGiveawaySimulationTick = Date.now();
        ctx.waitUntil(
          runGiveawaySimulation(env.DB).catch((e: any) => console.warn('[AutoSimTick error]', e?.message))
        );
      }

      // 8. /api/admin/migrate (PERMANENTLY LOCKED & DISABLED)
      if (pathname === '/api/admin/migrate') {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'ENDPOINT_PERMANENTLY_LOCKED',
            message: 'Tuyến đường /api/admin/migrate đã được khóa vĩnh viễn sau khi hoàn tất di chuyển dữ liệu sang D1.',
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

      // 8c-7. /api/admin/members/adjust-balance (Admin Member Balance Adjustment API)
      if (
        pathname === '/api/admin/members/adjust-balance' ||
        pathname === '/api/admin/members/adjust'
      ) {
        if (method === 'OPTIONS') return await adminMembersAdjustBalanceApi.onRequestOptions(context);
        if (method === 'POST') return await adminMembersAdjustBalanceApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), {
          status: 405,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      // 8c-8. /api/admin/utilities/first-purchase (Utilities First Purchase Offer Config API)
      if (
        pathname === '/api/admin/utilities/first-purchase' ||
        pathname.startsWith('/api/admin/utilities/first-purchase/')
      ) {
        if (method === 'OPTIONS') return await adminUtilitiesFirstPurchaseApi.onRequestOptions(context);
        if (method === 'PUT') return await adminUtilitiesFirstPurchaseApi.onRequestPut(context);
        if (method === 'GET') return await adminUtilitiesFirstPurchaseApi.onRequestGet(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), {
          status: 405,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      // 8c-9. /api/admin/store/first-purchase (Store Products First Purchase Offer Config API)
      if (
        pathname === '/api/admin/store/first-purchase' ||
        pathname.startsWith('/api/admin/store/first-purchase/')
      ) {
        if (method === 'OPTIONS') return await adminStoreFirstPurchaseApi.onRequestOptions(context);
        if (method === 'PUT') return await adminStoreFirstPurchaseApi.onRequestPut(context);
        if (method === 'GET') return await adminStoreFirstPurchaseApi.onRequestGet(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), {
          status: 405,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      // 8c-10. /api/admin/members (Dedicated Members Management API)
      if (pathname === '/api/admin/members') {
        if (method === 'OPTIONS') return await adminMembersIndexApi.onRequestOptions(context);
        if (method === 'GET') return await adminMembersIndexApi.onRequestGet(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname.startsWith('/api/admin/members/')) {
        // Skip adjust-balance handled by 8c-7
        if (pathname === '/api/admin/members/adjust-balance' || pathname === '/api/admin/members/adjust') {
          // Handled in 8c-7
        } else if (pathname.endsWith('/ban')) {
          if (method === 'OPTIONS') return await adminMembersBanApi.onRequestOptions(context);
          if (method === 'POST') return await adminMembersBanApi.onRequestPost(context);
          return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
        } else if (pathname.endsWith('/unban')) {
          if (method === 'OPTIONS') return await adminMembersUnbanApi.onRequestOptions(context);
          if (method === 'POST') return await adminMembersUnbanApi.onRequestPost(context);
          return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
        } else if (pathname.endsWith('/reset-password')) {
          if (method === 'OPTIONS') return await adminMembersResetPasswordApi.onRequestOptions(context as any);
          if (method === 'POST') return await adminMembersResetPasswordApi.onRequestPost(context);
          return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
        } else {
          // /api/admin/members/:id
          if (method === 'OPTIONS') return await adminMembersIdApi.onRequestOptions(context);
          if (method === 'GET') return await adminMembersIdApi.onRequestGet(context);
          if (method === 'PUT') return await adminMembersIdApi.onRequestPut(context);
          return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
        }
      }

      // 8c-11. /api/admin/wallets (Dedicated Wallet & Ledger API)
      if (pathname === '/api/admin/wallets/transactions') {
        if (method === 'OPTIONS') return await adminWalletsTransactionsApi.onRequestOptions(context);
        if (method === 'GET') return await adminWalletsTransactionsApi.onRequestGet(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname.startsWith('/api/admin/wallets/')) {
        if (method === 'OPTIONS') return await adminWalletsMemberIdApi.onRequestOptions(context);
        if (method === 'GET') return await adminWalletsMemberIdApi.onRequestGet(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-12. /api/admin/orders (Dedicated Orders API)
      if (pathname === '/api/admin/orders') {
        if (method === 'OPTIONS') return await adminOrdersIndexApi.onRequestOptions(context);
        if (method === 'GET') return await adminOrdersIndexApi.onRequestGet(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname.startsWith('/api/admin/orders/')) {
        if (pathname.endsWith('/refund')) {
          if (method === 'OPTIONS') return await adminOrdersRefundApi.onRequestOptions(context);
          if (method === 'GET') return await adminOrdersRefundApi.onRequestGet(context);
          if (method === 'POST') return await adminOrdersRefundApi.onRequestPost(context);
          return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
        }
        if (pathname.endsWith('/shipping')) {
          if (method === 'OPTIONS') return await adminOrdersShippingApi.onRequestOptions(context);
          if (method === 'GET') return await adminOrdersShippingApi.onRequestGet(context);
          if (method === 'PATCH' || method === 'POST' || method === 'PUT') return await adminOrdersShippingApi.onRequestPatch(context);
          return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
        }
        if (method === 'OPTIONS') return await adminOrdersIdApi.onRequestOptions(context);
        if (method === 'GET') return await adminOrdersIdApi.onRequestGet(context);
        if (method === 'DELETE' && (adminOrdersIdApi as any).onRequestDelete) return await (adminOrdersIdApi as any).onRequestDelete(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-13. /api/admin/sepay (Dedicated SePay Transactions & Config API)
      if (pathname === '/api/admin/sepay/transactions') {
        if (method === 'OPTIONS') return await adminSepayTransactionsApi.onRequestOptions(context);
        if (method === 'GET') return await adminSepayTransactionsApi.onRequestGet(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname === '/api/admin/sepay/config') {
        if (method === 'OPTIONS') return await adminSepayConfigApi.onRequestOptions(context);
        if (method === 'GET') return await adminSepayConfigApi.onRequestGet(context);
        if (method === 'PUT') return await adminSepayConfigApi.onRequestPut(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname === '/api/admin/shipping/config') {
        if (method === 'OPTIONS') return await adminShippingConfigApi.onRequestOptions(context);
        if (method === 'GET') return await adminShippingConfigApi.onRequestGet(context);
        if (method === 'PUT') return await adminShippingConfigApi.onRequestPut(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-14. /api/admin/free-codes (Dedicated Free Giftcodes API)
      if (pathname === '/api/admin/free-codes') {
        if (method === 'OPTIONS') return await adminFreeCodesIndexApi.onRequestOptions(context);
        if (method === 'GET') return await adminFreeCodesIndexApi.onRequestGet(context);
        if (method === 'POST') return await adminFreeCodesIndexApi.onRequestPost(context);
        if (method === 'DELETE') return await adminFreeCodesIndexApi.onRequestDelete(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname.startsWith('/api/admin/free-codes/')) {
        if (method === 'OPTIONS') return await adminFreeCodesIdApi.onRequestOptions(context);
        if (method === 'PUT') return await adminFreeCodesIdApi.onRequestPut(context);
        if (method === 'DELETE') return await adminFreeCodesIdApi.onRequestDelete(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-15. /api/admin/submissions (Dedicated Giftcode Submissions API)
      if (pathname === '/api/admin/submissions') {
        if (method === 'OPTIONS') return await adminSubmissionsIndexApi.onRequestOptions(context);
        if (method === 'GET') return await adminSubmissionsIndexApi.onRequestGet(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname.startsWith('/api/admin/submissions/')) {
        if (pathname.endsWith('/approve')) {
          if (method === 'OPTIONS') return await adminSubmissionsApproveApi.onRequestOptions(context);
          if (method === 'POST') return await adminSubmissionsApproveApi.onRequestPost(context);
          return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
        }
        if (pathname.endsWith('/reject')) {
          if (method === 'OPTIONS') return await adminSubmissionsRejectApi.onRequestOptions(context);
          if (method === 'POST') return await adminSubmissionsRejectApi.onRequestPost(context);
          return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
        }
      }

      // 8c-16. /api/admin/content (Dedicated Web CMS Content API)
      if (pathname === '/api/admin/content') {
        if (method === 'OPTIONS') return await adminContentIndexApi.onRequestOptions(context);
        if (method === 'GET') return await adminContentIndexApi.onRequestGet(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname.startsWith('/api/admin/content/')) {
        if (method === 'OPTIONS') return await adminContentKeyApi.onRequestOptions(context);
        if (method === 'GET') return await adminContentKeyApi.onRequestGet(context);
        if (method === 'PUT') return await adminContentKeyApi.onRequestPut(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-17. /api/admin/utilities (Dedicated Utilities Management API)
      if (pathname === '/api/admin/utilities') {
        if (method === 'OPTIONS') return await adminUtilitiesIndexApi.onRequestOptions(context);
        if (method === 'GET') return await adminUtilitiesIndexApi.onRequestGet(context);
        if (method === 'POST') return await adminUtilitiesIndexApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname.startsWith('/api/admin/utilities/')) {
        // Skip first-purchase handled in 8c-8
        if (pathname === '/api/admin/utilities/first-purchase' || pathname.startsWith('/api/admin/utilities/first-purchase/')) {
          // Handled in 8c-8
        } else if (pathname.endsWith('/stock')) {
          if (method === 'OPTIONS') return await adminUtilitiesStockApi.onRequestOptions(context);
          if (method === 'PUT' || method === 'POST') return await adminUtilitiesStockApi.onRequestPut(context);
          return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
        } else {
          // /api/admin/utilities/:id
          if (method === 'OPTIONS') return await adminUtilitiesIdApi.onRequestOptions(context);
          if (method === 'GET') return await adminUtilitiesIdApi.onRequestGet(context);
          if (method === 'PUT') return await adminUtilitiesIdApi.onRequestPut(context);
          if (method === 'DELETE') return await adminUtilitiesIdApi.onRequestDelete(context);
          return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
        }
      }

      // 8c-18. /api/admin/growth (Dedicated Growth & Viral API)
      if (pathname === '/api/admin/growth') {
        if (method === 'OPTIONS') return await adminGrowthApi.onRequestOptions(context);
        if (method === 'GET') return await adminGrowthApi.onRequestGet(context);
        if (method === 'PUT') return await adminGrowthApi.onRequestPut(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-19. /api/admin/dashboard/stats (Dashboard Stats API)
      if (pathname === '/api/admin/dashboard/stats') {
        if (method === 'OPTIONS') return await adminDashboardStatsApi.onRequestOptions(context);
        if (method === 'GET') return await adminDashboardStatsApi.onRequestGet(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-20. /api/admin/store/products/:id/codes (Inventory Codes Manage API)
      if (pathname.startsWith('/api/admin/store/products/') && pathname.endsWith('/codes')) {
        const productId = pathname.replace('/api/admin/store/products/', '').replace('/codes', '').trim();
        const customContext = { ...context, params: { id: productId } };
        if (method === 'OPTIONS') return await adminStoreProductCodesApi.onRequestOptions(context);
        if (method === 'GET') return await adminStoreProductCodesApi.onRequestGet(customContext);
        if (method === 'POST') return await adminStoreProductCodesApi.onRequestPost(customContext);
        if (method === 'DELETE') return await adminStoreProductCodesApi.onRequestDelete(customContext);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-21. /api/admin/marketing (Marketing Config & Realtime Trigger API)
      if (pathname === '/api/admin/marketing/config') {
        if (method === 'OPTIONS') return await adminMarketingConfigApi.onRequestOptions(context);
        if (method === 'GET') return await adminMarketingConfigApi.onRequestGet(context);
        if (method === 'PUT') return await adminMarketingConfigApi.onRequestPut(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname === '/api/admin/marketing/trigger') {
        if (method === 'OPTIONS') return await adminMarketingTriggerApi.onRequestOptions(context);
        if (method === 'POST') return await adminMarketingTriggerApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-22. /api/admin/crawler (Crawler Sources & Trigger API)
      if (pathname === '/api/admin/crawler/sources') {
        if (method === 'OPTIONS') return await adminCrawlerSourcesApi.onRequestOptions(context);
        if (method === 'GET') return await adminCrawlerSourcesApi.onRequestGet(context);
        if (method === 'POST') return await adminCrawlerSourcesApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname.startsWith('/api/admin/crawler/sources/') && pathname !== '/api/admin/crawler/sources') {
        const sourceId = pathname.replace('/api/admin/crawler/sources/', '').trim();
        const customContext = { ...context, params: { id: sourceId } };
        if (method === 'OPTIONS') return await adminCrawlerSourcesIdApi.onRequestOptions(context);
        if (method === 'PUT') return await adminCrawlerSourcesIdApi.onRequestPut(customContext);
        if (method === 'DELETE') return await adminCrawlerSourcesIdApi.onRequestDelete(customContext);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname === '/api/admin/crawler/trigger') {
        if (method === 'OPTIONS') return await adminCrawlerTriggerApi.onRequestOptions(context);
        if (method === 'POST') return await adminCrawlerTriggerApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-23. /api/admin/notifications (Subscribers, Broadcast & Settings API)
      if (pathname === '/api/admin/notifications/subscribers') {
        if (method === 'OPTIONS') return await adminNotificationsSubscribersApi.onRequestOptions(context);
        if (method === 'GET') return await adminNotificationsSubscribersApi.onRequestGet(context);
        if (method === 'DELETE') return await adminNotificationsSubscribersApi.onRequestDelete(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname === '/api/admin/notifications/broadcast') {
        if (method === 'OPTIONS') return await adminNotificationsBroadcastApi.onRequestOptions(context);
        if (method === 'POST') return await adminNotificationsBroadcastApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname === '/api/admin/notifications/settings') {
        if (method === 'OPTIONS') return await adminNotificationsSettingsApi.onRequestOptions(context);
        if (method === 'GET') return await adminNotificationsSettingsApi.onRequestGet(context);
        if (method === 'PUT') return await adminNotificationsSettingsApi.onRequestPut(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-24. /api/admin/security-logs (Security Logs & Audit API)
      if (pathname === '/api/admin/security-logs') {
        if (method === 'OPTIONS') return await adminSecurityLogsIndexApi.onRequestOptions(context);
        if (method === 'GET') return await adminSecurityLogsIndexApi.onRequestGet(context);
        if (method === 'POST') return await adminSecurityLogsIndexApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-25. /api/admin/settings (System Settings & Maintenance API)
      if (pathname === '/api/admin/settings') {
        if (method === 'OPTIONS') return await adminSettingsIndexApi.onRequestOptions(context);
        if (method === 'GET') return await adminSettingsIndexApi.onRequestGet(context);
        if (method === 'PUT') return await adminSettingsIndexApi.onRequestPut(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-26. /api/admin/homepage-sections (Homepage Sections Layout & Visibility API)
      if (pathname === '/api/admin/homepage-sections') {
        if (method === 'OPTIONS') return await homepageSectionsAdminApi.onRequestOptions(context);
        if (method === 'GET') return await homepageSectionsAdminApi.onRequestGet(context);
        if (method === 'PUT') return await homepageSectionsAdminApi.onRequestPut(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-27. /api/admin/homepage-sections/upload-image (Section Image Upload & WebP Compressor)
      if (pathname === '/api/admin/homepage-sections/upload-image') {
        if (method === 'OPTIONS') return await homepageSectionsUploadImageApi.onRequestOptions(context);
        if (method === 'POST') return await homepageSectionsUploadImageApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-28. /api/admin/homepage-sections/ai-suggest (AI Copywriting Suggestions)
      if (pathname === '/api/admin/homepage-sections/ai-suggest') {
        if (method === 'OPTIONS') return await homepageSectionsAiSuggestApi.onRequestOptions(context);
        if (method === 'POST') return await homepageSectionsAiSuggestApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-29. /api/admin/homepage-sections/ai-generate-image (AI Image Generation)
      if (pathname === '/api/admin/homepage-sections/ai-generate-image') {
        if (method === 'OPTIONS') return await homepageSectionsAiGenerateImageApi.onRequestOptions(context);
        if (method === 'POST') return await homepageSectionsAiGenerateImageApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-30. /api/admin/automation (Automation Center Hub API)
      if (pathname === '/api/admin/automation/status') {
        if (method === 'OPTIONS') return await adminAutomationStatusApi.onRequestOptions(context);
        if (method === 'GET') return await adminAutomationStatusApi.onRequestGet(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname === '/api/admin/automation/test') {
        if (method === 'OPTIONS') return await adminAutomationTestApi.onRequestOptions(context);
        if (method === 'POST') return await adminAutomationTestApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname === '/api/admin/automation/config') {
        if (method === 'OPTIONS') return await adminAutomationConfigApi.onRequestOptions(context);
        if (method === 'GET') return await adminAutomationConfigApi.onRequestGet(context);
        if (method === 'POST' || method === 'PUT') return await adminAutomationConfigApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-31. /api/admin/suppliers/* (External Supplier Connector PA1 & Supplier Fulfillment Webhook PA2)
      if (pathname === '/api/admin/suppliers/webhooks' || pathname.startsWith('/api/admin/suppliers/webhooks/')) {
        const subSegs = pathname
          .slice('/api/admin/suppliers/webhooks'.length)
          .split('/')
          .filter(Boolean)
          .map((s) => decodeURIComponent(s));
        return await adminSupplierWebhooksApi.handleAdminSupplierWebhooksRequest(context as any, subSegs);
      }
      if (pathname === '/api/admin/suppliers') {
        if (method === 'OPTIONS') return await adminSuppliersIndexApi.onRequestOptions(context);
        if (method === 'GET') return await adminSuppliersIndexApi.onRequestGet(context);
        if (method === 'POST') return await adminSuppliersIndexApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname.startsWith('/api/admin/suppliers/')) {
        const subSegs = pathname
          .slice('/api/admin/suppliers/'.length)
          .split('/')
          .filter(Boolean)
          .map((s) => decodeURIComponent(s));
        context.params = { ...(context.params || {}), id: subSegs[0] || '' };
        return await adminSuppliersIdApi.handleAdminSupplierByIdRequest(context as any, subSegs);
      }

      // 8c-32. /api/admin/affiliate/* (Quản trị Liên Kết Gian Hàng Nội Bộ — Mảnh 2)
      if (pathname === '/api/admin/affiliate' || pathname.startsWith('/api/admin/affiliate/')) {
        const subSegs = pathname
          .slice('/api/admin/affiliate'.length)
          .split('/')
          .filter(Boolean)
          .map((s) => decodeURIComponent(s));
        return await adminAffiliateApi.handleAdminAffiliateRequest(context as any, subSegs);
      }

      // 8d. /api/crawl-article (AI Article Crawler & Extractor)
      if (pathname === '/api/crawl-article') {
        return await crawlArticleApi.onRequest(context);
      }

      if (pathname === '/api/game-icon') {
        if (method === 'OPTIONS') return await gameIconApi.onRequestOptions();
        if (!isLegacyGamePortalEnabled(env)) return buildLegacyPortalGoneResponse();
        return await gameIconApi.onRequestGet(context);
      }

      // 8e.1. /api/games/upload-icon (Official Game Icon Binary Upload & Store Verifier)
      if (pathname === '/api/games/upload-icon') {
        if (method === 'OPTIONS') return await uploadIconApi.onRequestOptions();
        if (method === 'POST') return await uploadIconApi.onRequestPost(context);
        return await uploadIconApi.onRequestGet(context);
      }

      // 8f. /api/crawler/ingest-codes (Muse Bot & External Giftcode Ingestion API)
      if (pathname === '/api/crawler/ingest-codes') {
        if (method === 'OPTIONS') return await ingestCodesApi.onRequestOptions(context);
        if (method === 'POST') return await ingestCodesApi.onRequestPost(context);
        return await ingestCodesApi.onRequestGet(context);
      }

      // 8g. /api/crawler/ingest-upcoming-games (Muse Bot Upcoming Games Ingestion API)
      if (pathname === '/api/crawler/ingest-upcoming-games') {
        if (method === 'OPTIONS') return await ingestUpcomingGamesApi.onRequestOptions();
        if (method === 'POST') return await ingestUpcomingGamesApi.onRequestPost(context);
        return await ingestUpcomingGamesApi.onRequestGet(context);
      }

      // 8h. /api/crawler/marketing (Muse Bot Marketing & FOMO Independent Audit API)
      if (pathname === '/api/crawler/marketing') {
        if (method === 'OPTIONS') return await marketingApi.onRequestOptions(context);
        if (method === 'POST') return await marketingApi.onRequestPost(context);
        return await marketingApi.onRequestGet(context);
      }

      // 9, 12–19. Notifications, Track Download, Missions, News, Events, API Keys, Telegram, Code Reports, Comments, Today Codes
      const communityRes = await handleCommunityAndEngagementRoutes(routeCtx);
      if (communityRes) return communityRes;

      // 20.1–20.8. Marketplace Seller Center, Products, Codes, Orders, Keys, Affiliate, Stores, Buyer Vault
      const sellerPortalRes = await handleSellerPortalRoutes(routeCtx);
      if (sellerPortalRes) return sellerPortalRes;

      // 20.9. Admin Marketplace Moderation APIs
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
        if (method === 'OPTIONS') return await adminSellersQuotasApi.onRequestOptions(context as any);
        if (method === 'PUT') return await adminSellersQuotasApi.onRequestPut(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/promo-extensions') {
        if (method === 'OPTIONS') return await adminPromoExtensionsApi.onRequestOptions(context as any);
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
        if (method === 'OPTIONS') return await adminSellerProductsAiScanApi.onRequestOptions(context as any);
        if (method === 'POST') return await adminSellerProductsAiScanApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchAdminProdAiReview = pathname.match(/^\/api\/admin\/seller-products\/([^/]+)\/ai-review$/);
      if (matchAdminProdAiReview) {
        context.params = { ...(context.params || {}), id: matchAdminProdAiReview[1] };
        if (method === 'OPTIONS') return await adminSellerProductsAiReviewApi.onRequestOptions(context as any);
        if (method === 'POST') return await adminSellerProductsAiReviewApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchAdminProdId = pathname.match(/^\/api\/admin\/seller-products\/([^/]+)$/);
      if (matchAdminProdId && matchAdminProdId[1] !== 'ai-scan-pending') {
        context.params = { ...(context.params || {}), id: matchAdminProdId[1] };
        if (method === 'OPTIONS') return await adminSellerProductsIdApi.onRequestOptions(context as any);
        if (method === 'DELETE') return await adminSellerProductsIdApi.onRequestDelete(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/ai/config') {
        if (method === 'OPTIONS') return await adminAiConfigApi.onRequestOptions(context as any);
        if (method === 'GET') return await adminAiConfigApi.onRequestGet(context);
        if (method === 'PUT') return await adminAiConfigApi.onRequestPut(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/ai/logs') {
        if (method === 'OPTIONS') return await adminAiLogsApi.onRequestOptions(context as any);
        if (method === 'GET') return await adminAiLogsApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/ai/knowledge') {
        if (method === 'OPTIONS') return await adminAiKnowledgeApi.onRequestOptions(context as any);
        if (method === 'GET') return await adminAiKnowledgeApi.onRequestGet(context as any);
        if (method === 'POST') return await adminAiKnowledgeApi.onRequestPost(context as any);
        if (method === 'PUT') return await adminAiKnowledgeApi.onRequestPut(context as any);
        if (method === 'DELETE') return await adminAiKnowledgeApi.onRequestDelete(context as any);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/scam-risk/config') {
        if (method === 'OPTIONS') return await adminScamRiskConfigApi.onRequestOptions(context as any);
        if (method === 'GET') return await adminScamRiskConfigApi.onRequestGet(context);
        if (method === 'PUT') return await adminScamRiskConfigApi.onRequestPut(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/scam-risk/import-csv') {
        if (method === 'OPTIONS') return await adminScamRiskImportCsvApi.onRequestOptions(context as any);
        if (method === 'POST') return await adminScamRiskImportCsvApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/scam-risk/lookup') {
        if (method === 'OPTIONS') return await adminScamRiskLookupApi.onRequestOptions(context as any);
        if (method === 'POST') return await adminScamRiskLookupApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/scam-risk/expire-identifier') {
        if (method === 'OPTIONS') return await adminScamRiskExpireIdentifierApi.onRequestOptions(context as any);
        if (method === 'GET') return await adminScamRiskExpireIdentifierApi.onRequestGet(context);
        if (method === 'POST') return await adminScamRiskExpireIdentifierApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/scam-risk/queue') {
        if (method === 'OPTIONS') return await adminScamRiskQueueApi.onRequestOptions(context as any);
        if (method === 'GET') return await adminScamRiskQueueApi.onRequestGet(context);
        if (method === 'POST') return await adminScamRiskQueueApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/scam-risk/backfill') {
        if (method === 'OPTIONS') return await adminScamRiskBackfillApi.onRequestOptions(context as any);
        if (method === 'POST') return await adminScamRiskBackfillApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/scam-risk/logs') {
        if (method === 'OPTIONS') return await adminScamRiskLogsApi.onRequestOptions(context as any);
        if (method === 'GET') return await adminScamRiskLogsApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/scam-risk/sync-queue') {
        if (method === 'OPTIONS') return await adminScamRiskSyncQueueApi.onRequestOptions(context as any);
        if (method === 'GET') return await adminScamRiskSyncQueueApi.onRequestGet(context);
        if (method === 'POST') return await adminScamRiskSyncQueueApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/peer-market' || pathname.startsWith('/api/peer-market/')) {
        const sub = pathname.slice('/api/peer-market'.length).replace(/^\/+/, '');
        const segs = sub ? sub.split('/').filter(Boolean) : [];
        return await peerMarketApi.handlePeerMarketRequest({ request, env: env as any }, segs);
      }

      if (pathname === '/api/admin/peer-market' || pathname.startsWith('/api/admin/peer-market/')) {
        const sub = pathname.slice('/api/admin/peer-market'.length).replace(/^\/+/, '');
        const segs = sub ? sub.split('/').filter(Boolean) : [];
        return await adminPeerMarketApi.handleAdminPeerMarketRequest({ request, env: env as any }, segs);
      }

      if (pathname === '/api/sponsored' || pathname.startsWith('/api/sponsored/')) {
        const sub = pathname.slice('/api/sponsored'.length).replace(/^\/+/, '');
        const segs = sub ? sub.split('/').filter(Boolean) : [];
        return await sponsoredApi.handleSponsoredRequest({ request, env: env as any }, segs);
      }

      if (pathname === '/api/admin/sponsored' || pathname.startsWith('/api/admin/sponsored/')) {
        const sub = pathname.slice('/api/admin/sponsored'.length).replace(/^\/+/, '');
        const segs = sub ? sub.split('/').filter(Boolean) : [];
        return await adminSponsoredApi.handleAdminSponsoredRequest({ request, env: env as any }, segs);
      }

      if (pathname === '/api/digital' || pathname.startsWith('/api/digital/')) {
        const sub = pathname.slice('/api/digital'.length).replace(/^\/+/, '');
        return await digitalPublicApi.handleDigitalPublicRequest(request, env as any, sub);
      }

      if (pathname === '/api/admin/digital-features' || pathname.startsWith('/api/admin/digital-features/')) {
        const sub = pathname.slice('/api/admin/digital-features'.length).replace(/^\/+/, '');
        return await adminDigitalFeaturesApi.handleAdminDigitalFeaturesRequest(request, env as any, sub);
      }

      if (pathname === '/api/legal/terms-config') {
        if (method === 'OPTIONS') return await legalTermsConfigApi.onRequestOptions(context as any);
        if (method === 'GET') return await legalTermsConfigApi.onRequestGet(context as any);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/legal/terms-acceptance') {
        if (method === 'OPTIONS') return await legalTermsAcceptanceApi.onRequestOptions(context as any);
        if (method === 'POST') return await legalTermsAcceptanceApi.onRequestPost(context as any);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/marketplace/shop-risk') {
        if (method === 'OPTIONS') return await marketplaceShopRiskApi.onRequestOptions(context as any);
        if (method === 'GET') return await marketplaceShopRiskApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/scam-risk') {
        if (method === 'OPTIONS') return await sellerScamRiskIndexApi.onRequestOptions(context as any);
        if (method === 'GET') return await sellerScamRiskIndexApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/scam-risk/refresh') {
        if (method === 'OPTIONS') return await sellerScamRiskRefreshApi.onRequestOptions(context as any);
        if (method === 'POST') return await sellerScamRiskRefreshApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/scam-risk/appeal') {
        if (method === 'OPTIONS') return await sellerScamRiskAppealApi.onRequestOptions(context as any);
        if (method === 'POST') return await sellerScamRiskAppealApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/seller-config') {
        if (method === 'OPTIONS') return await adminSellerConfigApi.onRequestOptions(context);
        if (method === 'GET') return await adminSellerConfigApi.onRequestGet(context);
        if (method === 'PUT') return await adminSellerConfigApi.onRequestPut(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/d1-guard') {
        if (method === 'OPTIONS') return await adminD1GuardApi.onRequestOptions(context);
        if (method === 'GET') return await adminD1GuardApi.onRequestGet(context);
        if (method === 'PUT') return await adminD1GuardApi.onRequestPut(context);
        if (method === 'POST') return await adminD1GuardApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/seller-vouchers') {
        if (method === 'OPTIONS') return await adminSellerVouchersIndexApi.onRequestOptions(context);
        if (method === 'GET') return await adminSellerVouchersIndexApi.onRequestGet(context);
        if (method === 'PUT') return await adminSellerVouchersIndexApi.onRequestPut(context);
        return new Response('Method Not Allowed', { status: 405 });
      }
      const matchAdminSellerVoucherId = pathname.match(/^\/api\/admin\/seller-vouchers\/([^/]+)$/);
      if (matchAdminSellerVoucherId) {
        context.params = { ...(context.params || {}), id: matchAdminSellerVoucherId[1] };
        if (method === 'OPTIONS') return await adminSellerVouchersIdApi.onRequestOptions(context);
        if (method === 'PATCH') return await adminSellerVouchersIdApi.onRequestPatch(context);
        if (method === 'DELETE') return await adminSellerVouchersIdApi.onRequestDelete(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // Pinned Admin Trust APIs (guarded by test_trust_reputation.ts)
      if (pathname === '/api/admin/trust') {
        if (method === 'OPTIONS') return await adminTrustApi.onRequestOptions(context as any);
        if (method === 'GET') return await adminTrustApi.onRequestGet(context as any);
        return new Response('Method Not Allowed', { status: 405 });
      }
      if (pathname === '/api/admin/trust/adjust') {
        if (method === 'OPTIONS') return await adminTrustApi.onRequestOptions(context as any);
        if (method === 'POST') return await adminTrustApi.onRequestPost(context as any);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 20.10–20.15 & Media Assets: Multi-Store Orders, Direct Gateways, Telegram Bots, Messages, Billing, Finance, Withdrawals, Ratings, Disputes
      const sellerGatewaysRes = await handleSellerGatewaysRoutes(routeCtx);
      if (sellerGatewaysRes) return sellerGatewaysRes;

      // 21–26. Cart, User Addresses, Google OAuth, Search, User Wishlist, Outbound Redirect
      const customerExpRes = await handleCustomerExperienceRoutes(routeCtx);
      if (customerExpRes) return customerExpRes;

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

      // Fallback for any unknown /api route
      if (pathname.startsWith('/api')) {
        return new Response(
          JSON.stringify({ success: false, error: 'Endpoint not found', path: pathname }),
          {
            status: 404,
            headers: {
              'Content-Type': 'application/json',
              'Access-Control-Allow-Origin': '*',
            },
          }
        );
      }

      // Static assets fallback (SPA routing with Edge SEO & Social Meta Injection)
      const userAgent = request.headers.get('User-Agent') || '';
      const isCrawler = /facebookexternalhit|ZaloBot|TelegramBot|Twitterbot|LinkedInBot|Slackbot|WhatsApp|Viber/i.test(userAgent);
      const isGiveawayShareQuery = (
        url.searchParams.has('gw') ||
        url.searchParams.has('giveaway') ||
        url.searchParams.has('event') ||
        url.searchParams.has('id')
      ) && (pathname === '/giveaways' || pathname === '/giveaway');

      const isStoreShareQuery = (
        url.searchParams.has('pkg') ||
        url.searchParams.has('package') ||
        url.searchParams.has('product') ||
        url.searchParams.has('prod') ||
        url.searchParams.has('game') ||
        url.searchParams.has('g')
      ) && (pathname === '/store' || pathname.startsWith('/store/'));

      // Dynamic Server-Side Sitemap (XML) with real-time lastmod calculation
      if ((pathname === '/sitemap.xml' || pathname === '/sitemap') && (request.method === 'GET' || request.method === 'HEAD')) {
        return await handleDynamicSitemap(request, env, ctx, getStaticPolicySitemapEntries);
      }

      const agentProtocolRes = await handleAgentProtocolRoutes(routeCtx);
      if (agentProtocolRes) return agentProtocolRes;

      const trustBadgeRes = await handleTrustBadgeRequest(request, env as any, pathname);
      if (trustBadgeRes) return trustBadgeRes;

      // Edge IP Geo-Detection & Cookie Preference Redirect BEFORE cfCache.match (never cached in cfCache)
      const geoRedirect = resolveEdgeGeoLanguageRedirect(request, url);
      if (geoRedirect) return geoRedirect;

      if (request.method === 'GET' && (isStoreShareQuery || (isCrawler && isGiveawayShareQuery))) {
        return await renderSeoHtml(request, env, pathname);
      }

      // Root Homepage, 6-Locale Storefront (/vi, /en, /zh, /lo, /th, /ru), Standalone Seller Portal & Public Partner Storefronts — Dynamic Brand SSR + Epoch-Keyed Worker Cache
      const extraLangMatch = /^\/(vi|en|zh|lo|th|ru)(?:\/(.*))?$/i.exec(pathname);
      const extraLangSub = extraLangMatch ? `/${(extraLangMatch[2] || '').toLowerCase()}` : '';
      const isExtraLangShellPath =
        Boolean(extraLangMatch) &&
        extraLangSub !== '/admin' &&
        !extraLangSub.startsWith('/admin/') &&
        extraLangSub !== '/seller' &&
        !extraLangSub.startsWith('/seller/') &&
        extraLangSub !== '/ban-hang' &&
        !extraLangSub.startsWith('/ban-hang/') &&
        extraLangSub !== '/seller-center' &&
        !extraLangSub.startsWith('/seller-center/') &&
        !/\.[a-zA-Z0-9]+$/.test(pathname);

      const isDynamicShellPath =
        pathname === '/' ||
        pathname === '/index.html' ||
        pathname === '/vi' ||
        pathname === '/vi/' ||
        pathname === '/en' ||
        pathname === '/en/' ||
        pathname === '/seller' ||
        pathname.startsWith('/seller/') ||
        pathname === '/en/seller' ||
        pathname.startsWith('/en/seller/') ||
        pathname === '/vi/seller' ||
        pathname.startsWith('/vi/seller/') ||
        pathname === '/messages' ||
        pathname === '/messages/' ||
        pathname === '/en/messages' ||
        pathname === '/en/messages/' ||
        pathname === '/peer-market' ||
        pathname.startsWith('/peer-market/') ||
        pathname === '/en/peer-market' ||
        pathname.startsWith('/en/peer-market/') ||
        pathname === '/dieu-khoan' ||
        pathname === '/dieu-khoan/' ||
        pathname === '/terms' ||
        pathname === '/terms/' ||
        pathname === '/en/dieu-khoan' ||
        pathname === '/en/dieu-khoan/' ||
        pathname === '/en/terms' ||
        pathname === '/en/terms/' ||
        pathname === '/bao-mat' ||
        pathname === '/bao-mat/' ||
        pathname === '/privacy' ||
        pathname === '/privacy/' ||
        pathname === '/en/bao-mat' ||
        pathname === '/en/bao-mat/' ||
        pathname === '/en/privacy' ||
        pathname === '/en/privacy/' ||
        pathname === '/quy-dinh-nguoi-ban' ||
        pathname === '/quy-dinh-nguoi-ban/' ||
        pathname === '/rules' ||
        pathname === '/rules/' ||
        pathname === '/en/quy-dinh-nguoi-ban' ||
        pathname === '/en/quy-dinh-nguoi-ban/' ||
        pathname === '/en/rules' ||
        pathname === '/en/rules/' ||
        pathname === '/ho-tro' ||
        pathname === '/ho-tro/' ||
        pathname === '/ho-tro-truc-tuyen' ||
        pathname === '/ho-tro-truc-tuyen/' ||
        pathname === '/support' ||
        pathname === '/support/' ||
        pathname === '/online-support' ||
        pathname === '/online-support/' ||
        pathname === '/trung-tam-ho-tro' ||
        pathname === '/trung-tam-ho-tro/' ||
        pathname === '/en/ho-tro' ||
        pathname === '/en/ho-tro/' ||
        pathname === '/en/ho-tro-truc-tuyen' ||
        pathname === '/en/ho-tro-truc-tuyen/' ||
        pathname === '/en/support' ||
        pathname === '/en/support/' ||
        pathname === '/en/online-support' ||
        pathname === '/en/online-support/' ||
        pathname === '/en/trung-tam-ho-tro' ||
        pathname === '/en/trung-tam-ho-tro/' ||
        pathname === '/san-pham-cam-ban' ||
        pathname === '/san-pham-cam-ban/' ||
        pathname === '/prohibited-items' ||
        pathname === '/prohibited-items/' ||
        pathname === '/en/san-pham-cam-ban' ||
        pathname === '/en/san-pham-cam-ban/' ||
        pathname === '/en/prohibited-items' ||
        pathname === '/en/prohibited-items/' ||
        pathname === '/chinh-sach-gia' ||
        pathname === '/chinh-sach-gia/' ||
        pathname === '/pricing-policy' ||
        pathname === '/pricing-policy/' ||
        pathname === '/en/chinh-sach-gia' ||
        pathname === '/en/chinh-sach-gia/' ||
        pathname === '/en/pricing-policy' ||
        pathname === '/en/pricing-policy/' ||
        pathname === '/chinh-sach-thanh-toan' ||
        pathname === '/chinh-sach-thanh-toan/' ||
        pathname === '/payment-policy' ||
        pathname === '/payment-policy/' ||
        pathname === '/en/chinh-sach-thanh-toan' ||
        pathname === '/en/chinh-sach-thanh-toan/' ||
        pathname === '/en/payment-policy' ||
        pathname === '/en/payment-policy/' ||
        pathname === '/chinh-sach-cung-cap-hoan-tien' ||
        pathname === '/chinh-sach-cung-cap-hoan-tien/' ||
        pathname === '/delivery-refund-policy' ||
        pathname === '/delivery-refund-policy/' ||
        pathname === '/en/chinh-sach-cung-cap-hoan-tien' ||
        pathname === '/en/chinh-sach-cung-cap-hoan-tien/' ||
        pathname === '/en/delivery-refund-policy' ||
        pathname === '/en/delivery-refund-policy/' ||
        pathname === '/chinh-sach-khieu-nai' ||
        pathname === '/chinh-sach-khieu-nai/' ||
        pathname === '/complaint-policy' ||
        pathname === '/complaint-policy/' ||
        pathname === '/en/chinh-sach-khieu-nai' ||
        pathname === '/en/chinh-sach-khieu-nai/' ||
        pathname === '/en/complaint-policy' ||
        pathname === '/en/complaint-policy/' ||
        pathname === '/dieu-kien-han-che-cung-cap' ||
        pathname === '/dieu-kien-han-che-cung-cap/' ||
        pathname === '/service-restrictions' ||
        pathname === '/service-restrictions/' ||
        pathname === '/en/dieu-kien-han-che-cung-cap' ||
        pathname === '/en/dieu-kien-han-che-cung-cap/' ||
        pathname === '/en/service-restrictions' ||
        pathname === '/en/service-restrictions/' ||
        pathname === '/quang-cao' ||
        pathname === '/quang-cao/' ||
        pathname === '/ads' ||
        pathname === '/ads/' ||
        pathname === '/en/quang-cao' ||
        pathname === '/en/quang-cao/' ||
        pathname === '/en/ads' ||
        pathname === '/en/ads/' ||
        pathname === '/san-gia' ||
        pathname === '/san-gia/' ||
        pathname === '/en/san-gia' ||
        pathname === '/en/san-gia/' ||
        pathname.startsWith('/gian-hang/') ||
        pathname === '/en/news' ||
        pathname === '/en/store' ||
        pathname === '/en' ||
        (pathname.startsWith('/en/') &&
          pathname !== '/en/admin' &&
          !pathname.startsWith('/en/admin/') &&
          pathname.toLowerCase() !== '/en/ban-hang' &&
          !pathname.toLowerCase().startsWith('/en/ban-hang/') &&
          pathname.toLowerCase() !== '/en/seller-center' &&
          !pathname.toLowerCase().startsWith('/en/seller-center/') &&
          !/\.[a-zA-Z0-9]+$/.test(pathname)) ||
        isExtraLangShellPath;

      if ((request.method === 'GET' || request.method === 'HEAD') && isDynamicShellPath) {
        const reqStart = performance.now();
        // Tự động chuyển hướng 301 về Trang Chủ Sàn Universal Mall nếu người dùng hoặc bot truy cập qua ?game= hoặc ?g=
        if (pathname === '/' || pathname === '/index.html') {
          const gameQueryParam = url.searchParams.get('game') || url.searchParams.get('g');
          if (gameQueryParam) {
            return Response.redirect(`${url.origin}/`, 301);
          }
          const pageParam = url.searchParams.get('page');
          const pageNum = pageParam ? parseInt(pageParam, 10) : 1;
          if (pageNum > 1) {
            return await renderSeoHtml(request, env, pathname);
          }
        }

        const isFresh = url.searchParams.has('fresh') || url.searchParams.has('nocache') || url.searchParams.has('_t');
        const cfCache = (typeof caches !== 'undefined' && !isFresh) ? (caches as any).default : null;
        const buildTag = typeof __BUILD_ID__ !== 'undefined' && __BUILD_ID__ ? __BUILD_ID__ : 'live';
        const shellEpoch = env.DB ? await getCatalogEpoch(env.DB) : '0';
        const cacheKey = new Request(`${url.origin}/__edge_cache_v/${buildTag}/${shellEpoch}${pathname}`, { method: 'GET' });
        const isHead = request.method === 'HEAD';
        if (cfCache) {
          try {
            const cached = await cfCache.match(cacheKey);
            if (cached) {
              const cachedBuildId = cached.headers.get('x-build-id');
              const cachedEpoch = cached.headers.get('x-catalog-epoch');
              if ((!cachedBuildId || cachedBuildId === buildTag) && (!cachedEpoch || cachedEpoch === shellEpoch)) {
                const edgeDur = (performance.now() - reqStart).toFixed(1);
                const res = new Response(isHead ? null : cached.body, cached);
                res.headers.set('cf-cache-status', 'HIT');
                res.headers.set('X-Edge-Cache', 'HIT');
                res.headers.set('Server-Timing', `edge;dur=${edgeDur}, cache;desc="HIT"`);
                if (!/^\/(vi|en|zh|lo|th|ru)(?=\/|$)/i.test(pathname)) {
                  res.headers.set('Vary', 'CF-IPCountry, Cookie');
                  res.headers.set('CDN-Cache-Control', 'no-store');
                }
                return res;
              }
            }
          } catch {}
        }

        const seoRes = await renderSeoHtml(request, env, pathname);
        if (seoRes.status === 200) {
          const edgeDur = (performance.now() - reqStart).toFixed(1);
          const bodyText = await seoRes.text();
          const baseHeaders = new Headers(seoRes.headers);
          baseHeaders.set('Cache-Control', 'public, max-age=0, must-revalidate');
          baseHeaders.set('CDN-Cache-Control', 'no-store');
          baseHeaders.set('X-Catalog-Epoch', shellEpoch);
          baseHeaders.set('X-Build-Id', buildTag);
          baseHeaders.delete('Pragma');
          baseHeaders.delete('Expires');

          if (cfCache && bodyText.length > 50 && ctx.waitUntil) {
            try {
              const toCacheHeaders = new Headers(baseHeaders);
              // BẮT BUỘC xóa CDN-Cache-Control: no-store & Set-Cookie trước khi lưu vào caches.default
              // để tránh lỗi nội bộ 500 trên đường dẫn tổng hợp /__edge_cache_v/...
              toCacheHeaders.delete('CDN-Cache-Control');
              toCacheHeaders.delete('Set-Cookie');
              toCacheHeaders.delete('Vary');
              toCacheHeaders.set('Cache-Control', 'public, max-age=60, s-maxage=300');
              toCacheHeaders.set('cf-cache-status', 'HIT');
              toCacheHeaders.set('X-Edge-Cache', 'HIT');
              toCacheHeaders.set('Server-Timing', `edge;dur=0.1, cache;desc="HIT"`);
              ctx.waitUntil(
                Promise.resolve(
                  cfCache.put(cacheKey, new Response(bodyText, { status: 200, headers: toCacheHeaders }))
                ).catch(() => {})
              );
            } catch {}
          }

          const clientHeaders = new Headers(baseHeaders);
          const cacheStatus = isFresh ? 'BYPASS' : 'MISS';
          clientHeaders.set('cf-cache-status', cacheStatus);
          clientHeaders.set('X-Edge-Cache', cacheStatus);
          clientHeaders.set('Server-Timing', `edge;dur=${edgeDur}, cache;desc="${cacheStatus}"`);

          if (isHead) {
            return new Response(null, { status: 200, headers: clientHeaders });
          }
          return new Response(bodyText, { status: 200, headers: clientHeaders });
        }
        return seoRes;
      }

      // Chuyển hướng 301 đường dẫn Kênh Người Bán cũ (/ban-hang*, /seller-center*) sang Cổng Quản Trị Gian Hàng độc lập (/seller, /vi/seller & /en/seller)
      if (request.method === 'GET' || request.method === 'HEAD') {
        const lp = pathname.toLowerCase();
        if (
          lp === '/ban-hang' ||
          lp.startsWith('/ban-hang/') ||
          lp === '/seller-center' ||
          lp.startsWith('/seller-center/')
        ) {
          return Response.redirect(`${url.origin}/seller${url.search}`, 301);
        }
        if (
          lp === '/vi/ban-hang' ||
          lp.startsWith('/vi/ban-hang/') ||
          lp === '/vi/seller-center' ||
          lp.startsWith('/vi/seller-center/')
        ) {
          return Response.redirect(`${url.origin}/vi/seller${url.search}`, 301);
        }
        if (
          lp === '/en/ban-hang' ||
          lp.startsWith('/en/ban-hang/') ||
          lp === '/en/seller-center' ||
          lp.startsWith('/en/seller-center/')
        ) {
          return Response.redirect(`${url.origin}/en/seller${url.search}`, 301);
        }
      }

      // Chuyển hướng 301 mọi URL legacy (/test1*, /game/*, /g/*) về Trang Chủ Sàn Universal Mall (phủ cả GET & HEAD)
      if (
        (request.method === 'GET' || request.method === 'HEAD') &&
        (pathname === '/test1' ||
          pathname.startsWith('/test1/') ||
          pathname === '/game' ||
          pathname.startsWith('/game/') ||
          pathname === '/g' ||
          pathname.startsWith('/g/'))
      ) {
        return Response.redirect(`${url.origin}/`, 301);
      }

      const legacyUiRes = handleLegacyUiCutover(pathname, request.method, env);
      if (legacyUiRes) return legacyUiRes;

      // Luôn phục vụ tin tức, danh mục A-Z, chuyên mục thể loại, nhiệm vụ & sự kiện giveaway qua renderSeoHtml (Kèm Edge Cache TTL 3600s)
      if ((request.method === 'GET' || request.method === 'HEAD') && (
        pathname === '/news' ||
        pathname.startsWith('/news/') ||
        pathname.startsWith('/giveaways/') ||
        pathname.startsWith('/giveaway/') ||
        pathname.startsWith('/the-loai/') ||
        pathname === '/the-loai' ||
        pathname === '/danh-sach-game-a-z' ||
        pathname === '/ma-hom-nay' ||
        pathname.startsWith('/ma-hom-nay/') ||
        pathname === '/nhiem-vu' ||
        pathname.startsWith('/nhiem-vu/') ||
        pathname === '/missions' ||
        pathname.startsWith('/missions/')
      )) {
        const reqStart = performance.now();
        const isFresh = url.searchParams.has('fresh') || url.searchParams.has('nocache') || url.searchParams.has('_t');
        const cfCache = (typeof caches !== 'undefined' && !isFresh) ? (caches as any).default : null;
        const buildTag = typeof __BUILD_ID__ !== 'undefined' && __BUILD_ID__ ? __BUILD_ID__ : 'live';
        const seoEpoch = env.DB ? await getCatalogEpoch(env.DB) : '0';
        const cacheKey = new Request(`${url.origin}/__edge_cache_v/${buildTag}/${seoEpoch}${url.pathname}`, { method: 'GET' });
        const isHead = request.method === 'HEAD';
        if (cfCache) {
          try {
            const cached = await cfCache.match(cacheKey);
            if (cached) {
              const cachedBuildId = cached.headers.get('x-build-id');
              if (!cachedBuildId || cachedBuildId === buildTag) {
                const cachedText = isHead ? null : await cached.text();
                // Phòng vệ: Nếu cached body bị rỗng (< 50 bytes) do lỗi race condition hoặc HEAD request trước đó
                if (!isHead && (!cachedText || cachedText.length < 50)) {
                  try { ctx.waitUntil(cfCache.delete(cacheKey)); } catch {}
                } else {
                  const edgeDur = (performance.now() - reqStart).toFixed(1);
                  const res = new Response(isHead ? null : cachedText, cached);
                  res.headers.set('cf-cache-status', 'HIT');
                  res.headers.set('X-Edge-Cache', 'HIT');
                  res.headers.set('Server-Timing', `edge;dur=${edgeDur}, cache;desc="HIT"`);
                  if (!/^\/(vi|en|zh|lo|th|ru)(?=\/|$)/i.test(pathname)) {
                    res.headers.set('Vary', 'CF-IPCountry, Cookie');
                    res.headers.set('CDN-Cache-Control', 'no-store');
                  }
                  return res;
                }
              }
            }
          } catch {}
        }

        const seoRes = await renderSeoHtml(request, env, pathname);
        const seoHtml = await seoRes.text();
        const edgeDur = (performance.now() - reqStart).toFixed(1);
        const d1Dur = (globalThis as any).__wcg_last_d1_dur || 0;
        const cacheStatus = isFresh ? 'BYPASS' : 'MISS';

        if (cfCache && seoRes.status === 200 && seoHtml.length > 50 && ctx.waitUntil) {
          try {
            const toCacheHeaders = new Headers(seoRes.headers);
            toCacheHeaders.delete('CDN-Cache-Control');
            toCacheHeaders.delete('Set-Cookie');
            toCacheHeaders.delete('Vary');
            toCacheHeaders.set('Cache-Control', 'public, max-age=60, s-maxage=3600, stale-while-revalidate=86400');
            toCacheHeaders.set('cf-cache-status', 'HIT');
            toCacheHeaders.set('X-Edge-Cache', 'HIT');
            toCacheHeaders.set('X-Build-Id', buildTag);
            toCacheHeaders.set('Server-Timing', `edge;dur=0.1, cache;desc="HIT"`);
            const toCacheRes = new Response(seoHtml, {
              status: seoRes.status,
              statusText: seoRes.statusText,
              headers: toCacheHeaders,
            });
            ctx.waitUntil(Promise.resolve(cfCache.put(cacheKey, toCacheRes)).catch(() => {}));
          } catch {}
        }

        const clientHeaders = new Headers(seoRes.headers);
        clientHeaders.set('cf-cache-status', cacheStatus);
        clientHeaders.set('X-Edge-Cache', cacheStatus);
        const timingParts = [`edge;dur=${edgeDur}`];
        if (d1Dur > 0) {
          timingParts.push(`d1;dur=${d1Dur}`);
        }
        timingParts.push(`cache;desc="${cacheStatus}"`);
        clientHeaders.set('Server-Timing', timingParts.join(', '));

        if (isHead) {
          return new Response(null, {
            status: seoRes.status,
            statusText: seoRes.statusText,
            headers: clientHeaders,
          });
        }
        return new Response(seoHtml, {
          status: seoRes.status,
          statusText: seoRes.statusText,
          headers: clientHeaders,
        });
      }

      // Phục vụ icon game động và tĩnh tại /game_icons/<slug>.<ext>
      if (pathname.startsWith('/game_icons/') && (method === 'GET' || method === 'HEAD')) {
        return await handleGameIconRequest(request, env, ctx, pathname, {
          fetchStaticAsset: fetchStaticGameIconAsset,
          finalizeHeadResponse: finalizeGameIconHeadResponse,
        });
      }

      // Server-side resilience layer for missing JS chunks (Stale deployments)
      if (request.method === 'GET' && pathname.startsWith('/assets/') && pathname.endsWith('.js')) {
        const assetResponse = await env.ASSETS.fetch(request);
        if (assetResponse.status === 404) {
          console.warn(`[Worker] Stale JS chunk requested: ${pathname}. Returning auto-recovery stub.`);
          return new Response(
            `/* Stale deployment chunk auto-recovery stub */
console.warn('[AutoRecovery] Stale chunk requested: ${pathname}. Reloading page to load latest build...');
if (typeof window !== 'undefined') {
  const retryKey = 'wcg_edge_chunk_reload';
  const last = sessionStorage.getItem(retryKey);
  const now = Date.now();
  if (!last || now - parseInt(last, 10) > 8000) {
    sessionStorage.setItem(retryKey, String(now));
    window.location.reload();
  }
}
export default {};
`,
            {
              status: 200,
              headers: {
                'Content-Type': 'application/javascript; charset=utf-8',
                'Cache-Control': 'no-cache, no-store, must-revalidate, max-age=0',
              },
            }
          );
        }
        return assetResponse;
      }

      const assetResponse = await env.ASSETS.fetch(request);
      if (assetResponse.status === 404 && request.method === 'GET' && !pathname.match(/\.[a-zA-Z0-9]+$/)) {
        return await renderSeoHtml(request, env, pathname);
      }
      return assetResponse;
    } catch (err: any) {
      console.error('Worker API error:', err);
      return new Response(
        JSON.stringify({ success: false, error: err?.message || 'Server Internal Error' }),
        {
          status: 500,
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
          },
        }
      );
    }
}

export { shouldBumpCatalogEpoch };

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const res = await handleWorkerRequest(request, env, ctx);
    try {
      const url = new URL(request.url);
      const pathname = url.pathname.replace(/\/$/, '') || '/';
      const method = request.method.toUpperCase();
      if (
        res.status >= 200 &&
        res.status < 300 &&
        pathname !== '/api/giveaways/claim' &&
        pathname !== '/api/giveaways/simulate' &&
        res.headers.get('X-Epoch-Skip') !== '1' &&
        shouldBumpCatalogEpoch(pathname, method) &&
        !wasEpochBumpedForRequest(request)
      ) {
        const isOrderCheckout = isOrderCheckoutPath(pathname, method);
        const stockDepleted = res.headers.get('X-Stock-Depleted') === '1';
        await invalidateCatalogEdgeCache(
          ctx,
          request,
          env,
          [],
          isOrderCheckout ? { coalesceCooldownMs: 15_000, forceImmediate: stockDepleted } : undefined
        );
      }
    } catch (e: any) {
      console.warn('[CatalogEpochHook] non-fatal warning:', e?.message);
    }
    return attachBuildHeaders(res, request);
  },
};

async function readPlatformWalletEnabledForBootstrap(db?: D1Database): Promise<boolean> {
  if (!db) return false;
  const gate = await readPlatformWalletEnabledStrict(db).catch(() => null);
  return Boolean(gate && gate.ok && gate.enabled === true);
}

function getStaticPolicySitemapEntries(BASE_URL: string): SitemapEntry[] {
  return [
    { loc: `${BASE_URL}/dieu-khoan`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/vi/dieu-khoan`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/en/dieu-khoan`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/quy-dinh-nguoi-ban`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/vi/quy-dinh-nguoi-ban`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/en/quy-dinh-nguoi-ban`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/bao-mat`, priority: '0.6', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/vi/bao-mat`, priority: '0.6', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/en/bao-mat`, priority: '0.6', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/ho-tro`, priority: '0.7', changefreq: 'weekly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/vi/ho-tro`, priority: '0.7', changefreq: 'weekly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/en/ho-tro`, priority: '0.7', changefreq: 'weekly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/ho-tro-truc-tuyen`, priority: '0.7', changefreq: 'weekly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/vi/ho-tro-truc-tuyen`, priority: '0.7', changefreq: 'weekly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/en/ho-tro-truc-tuyen`, priority: '0.7', changefreq: 'weekly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/chinh-sach-gia`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/vi/chinh-sach-gia`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/en/chinh-sach-gia`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/chinh-sach-thanh-toan`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/vi/chinh-sach-thanh-toan`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/en/chinh-sach-thanh-toan`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/chinh-sach-cung-cap-hoan-tien`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/vi/chinh-sach-cung-cap-hoan-tien`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/en/chinh-sach-cung-cap-hoan-tien`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/chinh-sach-khieu-nai`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/vi/chinh-sach-khieu-nai`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/en/chinh-sach-khieu-nai`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/dieu-kien-han-che-cung-cap`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/vi/dieu-kien-han-che-cung-cap`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/en/dieu-kien-han-che-cung-cap`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/quang-cao`, priority: '0.75', changefreq: 'weekly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/vi/quang-cao`, priority: '0.75', changefreq: 'weekly', lastmod: '2026-12-05' },
    { loc: `${BASE_URL}/en/ads`, priority: '0.75', changefreq: 'weekly', lastmod: '2026-12-05' },
  ];
}

/**
 * Cloudflare Edge SEO Engine: Injects dynamic Open Graph, Twitter Cards,
 * Page Titles, Canonical URLs, and Schema.org JSON-LD for individual game pages
 * and major sections before returning HTML to crawlers & users.
 */
async function renderSeoHtml(
  request: Request,
  env: Env,
  pathname: string
): Promise<Response> {
  const origin = (env?.SITE_URL || 'https://universal-mall-shop.pages.dev').replace(/\/$/, '');

  // 1.5. Phục vụ trực tiếp các trang tĩnh chuyên mục thể loại, nhiệm vụ và mục lục A-Z từ prerender
  if (
    pathname.startsWith('/the-loai') ||
    pathname === '/danh-sach-game-a-z' ||
    pathname === '/nhiem-vu' ||
    pathname.startsWith('/nhiem-vu/') ||
    pathname === '/missions' ||
    pathname.startsWith('/missions/') ||
    pathname === '/su-kien' ||
    pathname.startsWith('/su-kien/') ||
    pathname === '/events' ||
    pathname.startsWith('/events/') ||
    pathname === '/ma-hom-nay' ||
    pathname.startsWith('/ma-hom-nay/') ||
    pathname === '/telegram' ||
    pathname.startsWith('/telegram/') ||
    pathname === '/news' ||
    pathname === '/news/'
  ) {
    const cleanPath = pathname.replace(/\/$/, '');
    const assetUrl = new URL(`${cleanPath}.html`, request.url);
    const assetRes = await env.ASSETS.fetch(new Request(assetUrl.toString()));
    if (assetRes.status === 200) {
      const headers = new Headers(assetRes.headers);
      headers.set('Cache-Control', 'public, max-age=0, must-revalidate, s-maxage=3600, stale-while-revalidate=86400');
      headers.set('Content-Type', 'text/html; charset=utf-8');
      headers.set('X-Content-Type-Options', 'nosniff');
      return new Response(assetRes.body, { status: 200, headers });
    }
    const idxUrl = new URL(`${cleanPath}/index.html`, request.url);
    const idxRes = await env.ASSETS.fetch(new Request(idxUrl.toString()));
    if (idxRes.status === 200) {
      const headers = new Headers(idxRes.headers);
      headers.set('Cache-Control', 'public, max-age=0, must-revalidate, s-maxage=3600, stale-while-revalidate=86400');
      headers.set('Content-Type', 'text/html; charset=utf-8');
      headers.set('X-Content-Type-Options', 'nosniff');
      return new Response(idxRes.body, { status: 200, headers });
    }
  }

  const gScope = globalThis as any;
  const [brand, brandEpoch, platformWalletEnabled] = await Promise.all([
    getBrandIdentity(env.DB),
    env.DB ? getCatalogEpoch(env.DB) : Promise.resolve('0'),
    readPlatformWalletEnabledForBootstrap(env.DB),
  ]);
  const brandName = brand.brandName;
  const shortName = brand.shortName;
  const buildTag = typeof __BUILD_ID__ !== 'undefined' && __BUILD_ID__ ? __BUILD_ID__ : 'live';
  let html = gScope.__wcg_base_html;
  if (!html || gScope.__wcg_base_html_build !== buildTag) {
    const indexUrl = new URL('/', request.url);
    const baseRes = await env.ASSETS.fetch(new Request(indexUrl, request));
    if (baseRes.status !== 200) {
      return baseRes;
    }
    html = await baseRes.text();
    gScope.__wcg_base_html = html;
    gScope.__wcg_base_html_build = buildTag;
  }

  // Always update static shell <html lang>, notranslate anti-browser-override tags, brand tags & Zero-FOUC window.__WCG_BRAND__ (C-B2 / §1)
  const langPrefixMatch = /^\/(vi|en|zh|lo|th|ru)(?=\/|$)/i.exec(pathname);
  const targetHtmlLang = langPrefixMatch ? langPrefixMatch[1].toLowerCase() : 'en';
  const isViPath = targetHtmlLang === 'vi';
  const isEnglishPath = targetHtmlLang === 'en';
  const isNonViPath = targetHtmlLang !== 'vi';
  const OG_LOCALE_BY_LANG: Record<string, string> = {
    vi: 'vi_VN',
    en: 'en_US',
    zh: 'zh_CN',
    lo: 'lo_LA',
    th: 'th_TH',
    ru: 'ru_RU',
  };
  const BCP47_BY_LANG: Record<string, string> = {
    vi: 'vi-VN',
    en: 'en-US',
    zh: 'zh-CN',
    lo: 'lo-LA',
    th: 'th-TH',
    ru: 'ru-RU',
  };
  const targetOgLocale = OG_LOCALE_BY_LANG[targetHtmlLang] || 'en_US';
  const targetBcp47 = BCP47_BY_LANG[targetHtmlLang] || 'en-US';

  html = html
    .replace(/<html\b([^>]*?)\blang="[^"]*"/i, `<html$1lang="${targetHtmlLang}"`)
    .replace(/<meta\s+name="apple-mobile-web-app-title"\s+content=".*?"\s*\/?>/i, `<meta name="apple-mobile-web-app-title" content="${shortName}" />`)
    .replace(/<meta\s+property="og:site_name"\s+content=".*?"\s*\/?>/i, `<meta property="og:site_name" content="${brandName}" />`)
    .replace(/alt="Pine Universal Mall Logo"/gi, `alt="${brandName} Logo"`);
  if (isEnglishPath) {
    if (!/<html\b[^>]*\btranslate="no"/i.test(html)) {
      html = html.replace(/<html\b/i, '<html translate="no"');
    }
    if (!/<meta\s+name="google"\s+content="notranslate"/i.test(html) && html.includes('<head>')) {
      html = html.replace('<head>', '<head>\n    <meta name="google" content="notranslate" />');
    }
  } else if (isNonViPath) {
    if (!/<html\b[^>]*\btranslate="no"/i.test(html)) {
      html = html.replace(/<html\b/i, '<html translate="no"');
    }
    if (!/<meta\s+name="google"\s+content="notranslate"/i.test(html) && html.includes('<head>')) {
      html = html.replace('<head>', '<head>\n    <meta name="google" content="notranslate" />');
    }
  }

  const inlineBrandScript = `<script>window.__WCG_BRAND__=${serializeBrandForInlineScript(brand)};window.__WCG_FEATURES__=${JSON.stringify({ platformWalletEnabled: Boolean(platformWalletEnabled) })};</script>`;
  if (html.includes('</head>')) {
    html = html.replace('</head>', `    ${inlineBrandScript}\n  </head>`);
  }

  const replaceTitleAndMeta = (
    title: string,
    description: string,
    canonicalPath: string,
    ogImage: string,
    extraLdJson?: any
  ) => {
    const fullCanonical = `${origin}${canonicalPath.startsWith('/') ? canonicalPath : `/${canonicalPath}`}`;
    const fullOgImage = ogImage.startsWith('http') ? ogImage : `${origin}${ogImage.startsWith('/') ? ogImage : `/${ogImage}`}`;

    // 1. Title
    html = html.replace(/<title>.*?<\/title>/i, `<title>${title}</title>`);

    // 2. Meta description
    html = html.replace(/<meta\s+name="description"\s+content=".*?"\s*\/?>/i, `<meta name="description" content="${description}">`);

    // 3. Canonical & 6-language hreflang alternate tags (en + x-default -> unprefixed EN, vi -> /vi/*, zh/lo/th/ru -> /{lang}/*)
    const cleanCanonPath = canonicalPath.startsWith('/') ? canonicalPath : `/${canonicalPath}`;
    const baseRelPath = cleanCanonPath.replace(/^\/(vi|en|zh|lo|th|ru)(?=\/|$)/i, '') || '/';
    const buildLangHref = (code: string): string => {
      if (code === 'en') return `${origin}${baseRelPath}`;
      const rel = baseRelPath === '/' ? `/${code}/` : `/${code}${baseRelPath}`;
      return `${origin}${rel}`;
    };
    const enHref = buildLangHref('en');
    html = html
      .replace(/<link\s+rel="alternate"\s+hreflang="[^"]*"\s+href="[^"]*"\s*\/?>\s*/gi, '')
      .replace(
        /<link\s+rel="canonical"\s+href=".*?"\s*\/?>/i,
        `<link rel="canonical" href="${fullCanonical}" />\n` +
          `    <link rel="alternate" hreflang="en" href="${enHref}" />\n` +
          `    <link rel="alternate" hreflang="zh" href="${buildLangHref('zh')}" />\n` +
          `    <link rel="alternate" hreflang="th" href="${buildLangHref('th')}" />\n` +
          `    <link rel="alternate" hreflang="vi" href="${buildLangHref('vi')}" />\n` +
          `    <link rel="alternate" hreflang="lo" href="${buildLangHref('lo')}" />\n` +
          `    <link rel="alternate" hreflang="ru" href="${buildLangHref('ru')}" />\n` +
          `    <link rel="alternate" hreflang="x-default" href="${enHref}" />`
      );

    // 4. Clean up ALL existing Open Graph image & Twitter image tags first to prevent duplicate width/height conflicts
    html = html.replace(/<meta\s+property="og:image[^>]*\/?>\s*/gi, '');
    html = html.replace(/<meta\s+name="twitter:image[^>]*\/?>\s*/gi, '');

    // 5. Open Graph tags
    html = html.replace(/<meta\s+property="og:title"\s+content=".*?"\s*\/?>/i, `<meta property="og:title" content="${title}">`);
    html = html.replace(/<meta\s+property="og:description"\s+content=".*?"\s*\/?>/i, `<meta property="og:description" content="${description}">`);
    html = html.replace(/<meta\s+property="og:url"\s+content=".*?"\s*\/?>/i, `<meta property="og:url" content="${fullCanonical}">`);
    html = html.replace(/<meta\s+property="og:locale"\s+content=".*?"\s*\/?>/i, `<meta property="og:locale" content="${targetOgLocale}">`);

    const ogImageBlock = `<meta property="og:image" content="${fullOgImage}">\n` +
      `    <meta property="og:image:secure_url" content="${fullOgImage}">\n` +
      `    <meta property="og:image:type" content="image/jpeg">\n` +
      `    <meta property="og:image:width" content="1200">\n` +
      `    <meta property="og:image:height" content="630">\n` +
      `    <meta property="og:image:alt" content="${title}">`;
    html = html.replace(/(<meta\s+property="og:url"[^>]*>)/i, `$1\n    ${ogImageBlock}`);

    // 6. Twitter tags
    html = html.replace(/<meta\s+name="twitter:title"\s+content=".*?"\s*\/?>/i, `<meta name="twitter:title" content="${title}">`);
    html = html.replace(/<meta\s+name="twitter:description"\s+content=".*?"\s*\/?>/i, `<meta name="twitter:description" content="${description}">`);
    html = html.replace(/<meta\s+name="twitter:url"\s+content=".*?"\s*\/?>/i, `<meta name="twitter:url" content="${fullCanonical}">`);

    const twitterImageBlock = `<meta name="twitter:image" content="${fullOgImage}">\n` +
      `    <meta name="twitter:image:alt" content="${title}">`;
    html = html.replace(/(<meta\s+name="twitter:url"[^>]*>)/i, `$1\n    ${twitterImageBlock}`);

    // 6. Inject Schema.org JSON-LD (Đảm bảo dọn sạch schema cũ để tránh trùng lặp WebSite/Organization)
    if (extraLdJson) {
      html = html.replace(/<script\s+type=["']application\/ld\+json["']>[\s\S]*?<\/script>\s*/gi, '');
      const schemas = Array.isArray(extraLdJson) ? extraLdJson : [extraLdJson];
      const ldStr = `\n    <!-- Page-Specific Schema.org JSON-LD -->\n` +
        schemas.map(s => `    <script type="application/ld+json">\n${JSON.stringify(s, null, 2)}\n    </script>`).join('\n') +
        `\n  </head>`;
      html = html.replace('</head>', ldStr);
    }
  };

  const PINNED_LEGAL_SEO_TITLES: PinnedLegalSeoTitles = {
    termsVi: 'Điều Khoản Sử Dụng (22 Điều)',
    termsEn: 'Terms of Service (22 Articles)',
    sellerRulesVi: 'Quy Định Người Bán & Nền Tảng (8 Mục)',
    sellerRulesEn: 'Seller & Platform Rules (8 Sections)',
    supportVi: 'Trung Tâm Hỗ Trợ & Câu Hỏi Thường Gặp',
    supportEn: 'Support Center & FAQ',
    privacyVi: 'Chính Sách Bảo Mật & An Toàn Thông Tin (9 Mục)',
    privacyEn: 'Privacy Policy & Data Security (9 Sections)',
  };

  let storefrontPathOverride: StorefrontPathOverride | undefined;
  if (pathname.startsWith('/gian-hang/') || pathname.startsWith('/en/gian-hang/') || pathname.startsWith('/vi/gian-hang/')) {
    const isViStore = pathname.startsWith('/vi/');
    const isEnPrefixStore = pathname.startsWith('/en/');
    const rawStoreSlug = pathname
      .replace(/^\/(?:(?:en|vi)\/)?gian-hang\//i, '')
      .replace(/\/+$/, '')
      .trim()
      .toLowerCase();
    const canonicalStorePath = isViStore
      ? `/vi/gian-hang/${rawStoreSlug}`
      : isEnPrefixStore
      ? `/en/gian-hang/${rawStoreSlug}`
      : `/gian-hang/${rawStoreSlug}`;
    storefrontPathOverride = { canonicalStorePath, isViStore, rawStoreSlug };
  }

  const seoMeta = await resolveSeoEntityMetadata({
    request,
    env,
    pathname,
    origin,
    brand,
    targetHtmlLang,
    targetBcp47,
    isViPath,
    isEnglishPath,
    isNonViPath,
    pinnedTitles: PINNED_LEGAL_SEO_TITLES,
    storefrontPathOverride,
  });
  if (seoMeta) {
    replaceTitleAndMeta(seoMeta.title, seoMeta.description, seoMeta.canonicalPath, seoMeta.ogImage, seoMeta.extraLdJson);
  }

  const ssrHeaders: Record<string, string> = {
    'Content-Type': 'text/html; charset=utf-8',
    // BCP-47 Content-Language khớp JSON-LD inLanguage (vi-VN, en-US, zh-CN, lo-LA, th-TH, ru-RU)
    'Content-Language': targetBcp47,
    'Cache-Control': 'public, max-age=0, must-revalidate',
    'CDN-Cache-Control': 'no-store',
    'X-Catalog-Epoch': brandEpoch,
    'X-Content-Type-Options': 'nosniff',
  };
  if (!langPrefixMatch) {
    ssrHeaders['Vary'] = 'CF-IPCountry, Cookie';
  }

  return new Response(html, {
    status: 200,
    headers: ssrHeaders,
  });
}

function finalizeGameIconHeadResponse(res: Response, isHeadRequest: boolean): Response {
  if (!isHeadRequest) return res;
  res.body?.cancel?.().catch(() => {});
  return new Response(null, { status: res.status, headers: res.headers });
}

async function fetchStaticGameIconAsset(
  request: Request, env: Env, ctx: ExecutionContext, opts: GameIconStaticAssetOpts
): Promise<Response | null> {
  const { cache, cacheKey, buildTag, baseSlug, filename, isValidImageResponse } = opts;
  const isHeadRequest = request.method.toUpperCase() === 'HEAD';
  const cacheAndReturnStaticAsset = (rawRes: Response, sourceTag: string): Response => {
    const headers = new Headers(rawRes.headers);
    headers.set('Access-Control-Allow-Origin', '*');
    headers.set('Cache-Control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('X-Icon-Source', sourceTag);
    headers.set('X-Build-Id', buildTag);
    headers.delete('Set-Cookie');
    const cachedOut = new Response(rawRes.body, { status: 200, headers });
    if (isHeadRequest) {
      if (cache && cacheKey) ctx.waitUntil(Promise.resolve(cache.put(cacheKey, cachedOut)).catch(() => {}));
      else cachedOut.body?.cancel?.().catch(() => {});
      return new Response(null, { status: 200, headers });
    }
    if (cache && cacheKey) ctx.waitUntil(Promise.resolve(cache.put(cacheKey, cachedOut.clone())).catch(() => {}));
    return cachedOut;
  };
  const cleanAssetUrl = new URL(request.url);
  const assetRes = await env.ASSETS.fetch(new Request(cleanAssetUrl.toString(), { method: 'GET' }));
  if (isValidImageResponse(assetRes)) return cacheAndReturnStaticAsset(assetRes, 'static-asset');
  if (filename.toLowerCase().endsWith('-thumb-256.webp')) {
    const origUrl = new URL(request.url);
    origUrl.pathname = `/game_icons/${baseSlug}-thumb.webp`;
    const origRes = await env.ASSETS.fetch(new Request(origUrl.toString(), { method: 'GET' }));
    if (isValidImageResponse(origRes)) return cacheAndReturnStaticAsset(origRes, 'static-asset-thumb');
  }
  if (filename.toLowerCase().endsWith('.jpg')) {
    const webpUrl = new URL(request.url);
    webpUrl.pathname = `/game_icons/${baseSlug}.webp`;
    const webpRes = await env.ASSETS.fetch(new Request(webpUrl.toString(), { method: 'GET' }));
    if (isValidImageResponse(webpRes)) return cacheAndReturnStaticAsset(webpRes, 'static-asset-webp');
  }
  return null;
}

export { handleOutboundProductRedirect } from './api/out/[productId]';
