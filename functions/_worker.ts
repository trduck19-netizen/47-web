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
import { authenticateCaller, authenticateAdmin } from './services/auth_service';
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
import * as adminMigrateApi from './api/admin/migrate';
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
import * as notifSubscribeApi from './api/notifications/subscribe';
import * as notifUnsubscribeApi from './api/notifications/unsubscribe';
import * as notifSubscribersApi from './api/notifications/subscribers';
import * as notifSettingsApi from './api/notifications/settings';
import * as notifSendApi from './api/notifications/send';
import * as notifLogsApi from './api/notifications/logs';
import * as trackDownloadApi from './api/track-download';
import * as newsIndexApi from './api/news/index';
import * as newsIdApi from './api/news/[id]';
import * as eventsIndexApi from './api/events/index';
import * as eventsIdApi from './api/events/[id]';
import * as missionsIndexApi from './api/missions/index';
import * as cartIndexApi from './api/cart/index';
import * as cartSyncApi from './api/cart/sync';
import * as cartItemsApi from './api/cart/items/index';
import * as cartItemsIdApi from './api/cart/items/[id]';
import * as userAddressesIndexApi from './api/user/addresses/index';
import * as userAddressesIdApi from './api/user/addresses/[id]/index';
import * as userAddressesDefaultApi from './api/user/addresses/[id]/default';
import * as googleAuthApi from './api/auth/oauth/google';
import * as searchIndexApi from './api/search/index';
import * as wishlistIndexApi from './api/user/wishlist/index';
import * as adminAutomationStatusApi from './api/admin/automation/status';
import * as adminAutomationTestApi from './api/admin/automation/test';
import * as adminAutomationConfigApi from './api/admin/automation/config';
import * as adminSuppliersIndexApi from './api/admin/suppliers/index';
import * as adminSuppliersIdApi from './api/admin/suppliers/[id]';
import * as adminSupplierWebhooksApi from './api/admin/suppliers/webhooks';
import * as adminAffiliateApi from './api/admin/affiliate/index';
import * as sellerWebhooksApi from './api/seller/webhooks/index';
import * as sellerAffiliateOrdersApi from './api/seller/affiliate/orders';
import * as sellerAffiliateSettlementsApi from './api/seller/affiliate/settlements';
import * as sellerAffiliateInventoryPushApi from './api/seller/affiliate/inventory-push';
import * as affiliatePostbackWebhookApi from './api/webhooks/affiliate-postback';
import * as wishlistToggleApi from './api/user/wishlist/toggle';
import * as wishlistSyncApi from './api/user/wishlist/sync';
import * as missionsIdApi from './api/missions/[id]';
import * as missionsSubmitApi from './api/missions/submit';
import * as missionsMySubmissionsApi from './api/missions/my-submissions';
import * as missionsSubmissionsApi from './api/missions/submissions';
import * as missionsPoolsApi from './api/missions/pools';
import * as missionsAiPendingApi from './api/missions/ai/pending';
import * as missionsAiReviewApi from './api/missions/ai/review';
import * as missionsAiKeysApi from './api/missions/ai-keys';
import * as missionsAuditLogsApi from './api/missions/audit-logs';
import * as apiKeysIndexApi from './api/api-keys/index';
import * as apiKeysIdApi from './api/api-keys/[id]';
import * as apiKeysSetPermissionsApi from './api/api-keys/set-permissions';
import * as eventSchedulerApi from './api/event-scheduler/index';
import * as telegramConfigApi from './api/telegram/config';
import * as telegramNotifyApi from './api/telegram/notify';
import * as telegramWebhookApi from './api/telegram/webhook';
import * as telegramAdminApi from './api/telegram/admin';
import * as telegramManageApi from './api/telegram/manage';
import * as telegramUserApi from './api/telegram/user';
import * as telegramNotifyFollowersApi from './api/telegram/notify-followers';
import * as telegramSendPendingDigestApi from './api/telegram/send-pending-digest';
import * as firstPurchaseAdminApi from './api/admin/first-purchase';
import * as adminUtilitiesFirstPurchaseApi from './api/admin/utilities/first-purchase';
import * as adminStoreFirstPurchaseApi from './api/admin/store/first-purchase';
import * as auditLogAdminApi from './api/admin/audit-log';
import * as adminMembersAdjustBalanceApi from './api/admin/members/adjust-balance';
import * as storeMyOfferApi from './api/store/my-offer';
import * as escalatingApi from './api/store/escalating';

// 3 New Features (10/11/2026): Code Reports, Game Comments, Today Codes
import * as codeReportsApi from './api/code-reports';
import * as adminCodeReportsApi from './api/admin/code-reports/index';
import * as adminCodeReportsResolveApi from './api/admin/code-reports/[id]/resolve';
import * as gameCommentsApi from './api/games/[slug]/comments/index';
import * as gameCommentsIdApi from './api/games/[slug]/comments/[id]';
import * as adminCommentsApi from './api/admin/comments/index';
import * as adminCommentsApproveApi from './api/admin/comments/[id]/approve';
import * as adminCommentsRejectApi from './api/admin/comments/[id]/reject';
import * as codesTodayApi from './api/codes/today';

// Marketplace Phase 1 (11/11/2026): Seller Center, Stores, Orders, Admin Moderation
import * as sellerIndexApi from './api/seller/index';
import * as sellerPortalConfigApi from './api/seller/portal-config';
import * as sellerProductsIndexApi from './api/seller/products/index';
import * as sellerProductsIdApi from './api/seller/products/[id]';
import * as sellerProductsCodesApi from './api/seller/products/[id]/codes';
import * as sellerCodesRevealApi from './api/seller/codes/[id]/reveal';
import * as sellerCodesIdApi from './api/seller/codes/[id]';
import * as sellerOrdersIndexApi from './api/seller/orders/index';
import * as sellerOrdersIdApi from './api/seller/orders/[id]';
import * as sellerOrdersResolveReportApi from './api/seller/orders/[id]/resolve-report';
import * as sellerSubaccountsIndexApi from './api/seller/subaccounts/index';
import * as sellerSubaccountsIdApi from './api/seller/subaccounts/[id]';
import * as sellerApiKeysIndexApi from './api/seller/api-keys/index';
import * as sellerApiKeysIdApi from './api/seller/api-keys/[id]';
import * as sellerAppsIndexApi from './api/seller/apps/index';
import * as sellerAppsIdApi from './api/seller/apps/[id]';
import * as sellerProductsResellApi from './api/seller/products/[id]/resell';
import * as sellerAffiliateRequestsApi from './api/seller/affiliate/requests';
import * as sellerAffiliateApproveApi from './api/seller/affiliate/requests/[id]/approve';
import * as sellerAffiliateRejectApi from './api/seller/affiliate/requests/[id]/reject';
import * as sellerAffiliatePartnersApi from './api/seller/affiliate/partners/index';
import * as sellerAffiliatePartnerIdApi from './api/seller/affiliate/partners/[id]';
import * as sellerAffiliateCatalogApi from './api/seller/affiliate/catalog';
import * as sellerAffiliateListingsApi from './api/seller/affiliate/listings/index';
import * as sellerAffiliateListingIdApi from './api/seller/affiliate/listings/[id]';
import * as userAiKeysIndexApi from './api/user/ai-keys/index';
import * as userAiKeysIdApi from './api/user/ai-keys/[id]';
import * as userAiKeysRevokeAllApi from './api/user/ai-keys/revoke-all';
import * as userAiKeysLogsApi from './api/user/ai-keys/[id]/logs';
import * as userAiKeysDevicesApi from './api/user/ai-keys/[id]/devices';
import * as userAiKeysAlertsApi from './api/user/ai-keys/alerts';
import * as storesSlugIndexApi from './api/stores/[slug]/index';
import * as storesSlugProductsApi from './api/stores/[slug]/products';
import * as sellerOrdersCreateApi from './api/seller-orders/index';
import * as sellerOrdersReportApi from './api/seller-orders/[id]/report';
import * as mySellerOrdersApi from './api/my-seller-orders';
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
import * as sellerDigitalBundlesIndexApi from './api/seller/digital-bundles/index';
import * as sellerDigitalBundlesIdApi from './api/seller/digital-bundles/[id]';
import * as sellerDigitalWatchSummaryApi from './api/seller/digital-watch-summary';
import * as legalTermsConfigApi from './api/legal/terms-config';
import * as legalTermsAcceptanceApi from './api/legal/terms-acceptance';
import * as marketplaceShopRiskApi from './api/marketplace/shop-risk';
import * as sellerScamRiskIndexApi from './api/seller/scam-risk/index';
import * as sellerScamRiskRefreshApi from './api/seller/scam-risk/refresh';
import * as sellerScamRiskAppealApi from './api/seller/scam-risk/appeal';
import * as adminMessagesAiDraftApi from './api/admin/messages/[id]/ai-draft';
import * as adminSellerConfigApi from './api/admin/seller-config';
import * as adminD1GuardApi from './api/admin/d1-guard';
import {
  isKillSwitchExemptRequest,
  readCachedKillSwitchState,
  buildKillSwitch503Response,
} from './services/d1_billing_guard_service';
import { enforceEdgeRateLimit } from './services/edge_rate_limit_service';
import { resolveEdgeGeoLanguageRedirect } from './services/geo_language_service';

// Marketplace Phase 2 (11/11/2026): Multi-store Orders, 3-tier Ledger, Reconciliation, Withdrawals
import * as sellerOrdersMultiApi from './api/seller-orders/multi';
import * as sellerOrdersMultiIdApi from './api/seller-orders/multi/[id]';
import * as sellerOrdersMultiPayCoreApi from './api/seller-orders/multi/[id]/pay-core';
import * as sellerOrdersMultiVerifySepayApi from './api/seller-orders/multi/[id]/verify-sepay';
import * as sellerOrdersMultiGatewayInitApi from './api/seller-orders/multi/[id]/gateway-init';
import * as sellerSepayIndexApi from './api/seller/sepay/index';
import * as sellerSepayRotateKeyApi from './api/seller/sepay/rotate-key';
import * as sellerSepayTestConnApi from './api/seller/sepay/test-connection';
import * as sellerSepayTxApi from './api/seller/sepay/transactions';
import * as sellerSepayPayDebtApi from './api/seller/sepay/pay-debt';
import * as sellerSepayWebhookApi from './api/webhooks/sepay/seller/[sellerId]';
import * as adminSellerSepayApi from './api/admin/seller-sepay/index';
import * as sellerMomoIndexApi from './api/seller/momo/index';
import * as sellerMomoRotateKeyApi from './api/seller/momo/rotate-key';
import * as sellerMomoTestConnApi from './api/seller/momo/test-connection';
import * as sellerMomoTxApi from './api/seller/momo/transactions';
import * as sellerMomoWebhookApi from './api/webhooks/momo/seller/[sellerId]';
import * as adminSellerMomoApi from './api/admin/seller-momo/index';
import * as sellerCryptoIndexApi from './api/seller/crypto/index';
import * as sellerCryptoTestConnApi from './api/seller/crypto/test-connection';
import * as sellerCryptoTxApi from './api/seller/crypto/transactions';
import * as sellerCryptoWebhookApi from './api/webhooks/crypto/seller/[sellerId]';
import * as adminSellerCryptoApi from './api/admin/seller-crypto/index';
import * as sellerAlipayIndexApi from './api/seller/alipay/index';
import * as sellerAlipayTestConnApi from './api/seller/alipay/test-connection';
import * as sellerAlipayTxApi from './api/seller/alipay/transactions';
import * as sellerAlipayWebhookApi from './api/webhooks/alipay/seller/[sellerId]';
import * as adminSellerAlipayApi from './api/admin/seller-alipay/index';
import * as sellerTelegramBotIndexApi from './api/seller/telegram-bot/index';
import * as sellerTelegramBotActionsApi from './api/seller/telegram-bot/actions';
import * as sellerTelegramBotWebhookApi from './api/webhooks/telegram/seller/[botPublicId]';
import * as adminSellerTelegramBotsApi from './api/admin/seller-telegram-bots/index';
import * as telegramSellerLinkApi from './api/telegram/seller-link';
import * as telegramMiniAppAuthApi from './api/telegram/miniapp-auth';
import * as messagesRouter from './api/messages/_router';
import * as sellerBillingApi from './api/seller/billing/index';
import * as buyerBillingApi from './api/billing/index';
import * as cronBillingSweepApi from './api/cron/billing-sweep';
import * as sellerFinanceIndexApi from './api/seller/finance/index';
import * as sellerFinanceWithdrawApi from './api/seller/finance/withdraw';
import * as sellerFinanceWithdrawalsApi from './api/seller/finance/withdrawals';
import * as adminSellerFinanceIndexApi from './api/admin/seller-finance/index';
import * as adminSellerFinanceReleaseHeldApi from './api/admin/seller-finance/release-held';
import * as adminSellerFinanceReconciliationApi from './api/admin/seller-finance/reconciliation';
import * as adminSellerFinanceReconciliationRunApi from './api/admin/seller-finance/reconciliation/run';
import * as adminWithdrawalsIndexApi from './api/admin/withdrawals/index';
import * as adminWithdrawalsApproveApi from './api/admin/withdrawals/[id]/approve';
import * as adminWithdrawalsRejectApi from './api/admin/withdrawals/[id]/reject';
import * as adminWithdrawalsMarkPaidApi from './api/admin/withdrawals/[id]/mark-paid';

// Marketplace Ratings & Automated Disputes (12/11/2026)
import * as sellerOrdersRateApi from './api/seller-orders/[id]/rate';
import * as storesSlugRatingsApi from './api/stores/[slug]/ratings';
import * as adminSellerRatingsIndexApi from './api/admin/seller-ratings/index';
import * as adminSellerRatingsModerateApi from './api/admin/seller-ratings/[id]/moderate';
import * as sellerOrdersDisputeApi from './api/seller-orders/[id]/dispute';
import * as sellerDisputesIndexApi from './api/seller/disputes/index';
import * as sellerDisputesRespondApi from './api/seller/disputes/[id]/respond';
import * as adminSellerDisputesIndexApi from './api/admin/seller-disputes/index';
import * as adminSellerDisputesResolveApi from './api/admin/seller-disputes/[id]/resolve';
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
import * as homepageImagesApi from './api/homepage-images/[file]';
import * as homepageImagesProbeApi from './api/homepage-images/probe';
import * as productMediaApi from './api/product-media/[file]';
import * as sellerMediaUploadApi from './api/seller/media/upload';
import * as sellerVouchersIndexApi from './api/seller/vouchers/index';
import * as sellerVouchersIdApi from './api/seller/vouchers/[id]';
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
import * as sellerPromoExtensionsApi from './api/seller/promo-extensions/index';
import * as adminPromoExtensionsApi from './api/admin/promo-extensions/index';
import * as adminSellersQuotasApi from './api/admin/sellers/[id]/quotas';
import {
  getBrandIdentity,
  buildDynamicManifestJson,
  serializeBrandForInlineScript,
} from './services/brand_service';
import { readPlatformWalletEnabledStrict } from './services/marketplace_service';
import { getMultipleSettingsD1 } from './services/d1_service';
import {
  invalidateCatalogEdgeCache,
  getCatalogEpoch,
  matchesIfNoneMatch,
  shouldBumpCatalogEpoch,
  wasEpochBumpedForRequest,
} from './services/cache_service';
import fallbackGiveawaysData from '../src/data/giveaways.json';
import fallbackGamesData from './data/compact_games_fallback.json';
import fallbackCodesData from './data/compact_fallback_codes.json';
import { applyHtmlSecurityHeaders } from './services/html_security_headers';
import { isNewsArticlePubliclyVisible } from './services/news_visibility_service';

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

interface Env {
  DB?: D1Database;
  ASSETS: {
    fetch: (request: Request) => Promise<Response>;
  };
  SYNC_SECRET?: string;
  ADMIN_API_KEY?: string;
  CRON_SECRET?: string;
  JWT_SECRET?: string;
  PASSWORD_PEPPER?: string;
  ENVIRONMENT?: string;
  CLOUDFLARE_ZONE_ID?: string;
  CLOUDFLARE_API_TOKEN?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_GROUP_ID?: string;
  TELEGRAM_BOT_USERNAME?: string;
  TELEGRAM_GROUP_LINK?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  TELEGRAM_ADMIN_CHAT_ID?: string;
  TELEGRAM_NOTIFY_KEY?: string;
  D1_GUARD_KV?: KVNamespace;
  D1_GUARD_WORKER_URL?: string;
  D1_GUARD_CRON_SECRET?: string;
  CF_ACCOUNT_ID?: string;
  CF_ANALYTICS_API_TOKEN?: string;
}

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

      // 1d. /api/games (Server-Side Pagination, Edge Cache API with Full Query String)
      if (pathname === '/api/games') {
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
            await invalidateCatalogEdgeCache(ctx, request, env);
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

      // 6a. /api/webhooks/sepay/seller/:sellerId (Per-Seller Direct SePay Webhook — DIRECT_SEPAY)
      const matchSellerSepayWebhook = pathname.match(/^\/api\/webhooks\/sepay\/seller\/([^/]+)$/);
      if (matchSellerSepayWebhook) {
        context.params = { ...(context.params || {}), sellerId: matchSellerSepayWebhook[1] };
        if (method === 'OPTIONS') return await sellerSepayWebhookApi.onRequestOptions(context);
        if (method === 'GET') return await sellerSepayWebhookApi.onRequestGet(context);
        if (method === 'POST') return await sellerSepayWebhookApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 6a-momo. /api/webhooks/momo/seller/:sellerId (Per-Seller Direct MoMo IPN Webhook — MOMO_DIRECT)
      const matchSellerMomoWebhook = pathname.match(/^\/api\/webhooks\/momo\/seller\/([^/]+)$/);
      if (matchSellerMomoWebhook) {
        context.params = { ...(context.params || {}), sellerId: matchSellerMomoWebhook[1] };
        if (method === 'OPTIONS') return await sellerMomoWebhookApi.onRequestOptions(context);
        if (method === 'GET') return await sellerMomoWebhookApi.onRequestGet(context);
        if (method === 'POST') return await sellerMomoWebhookApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 6a-crypto. /api/webhooks/crypto/seller/:sellerId (Per-Seller Direct Crypto IPN Webhook — CRYPTO_DIRECT)
      const matchSellerCryptoWebhook = pathname.match(/^\/api\/webhooks\/crypto\/seller\/([^/]+)$/);
      if (matchSellerCryptoWebhook) {
        context.params = { ...(context.params || {}), sellerId: matchSellerCryptoWebhook[1] };
        if (method === 'OPTIONS') return await sellerCryptoWebhookApi.onRequestOptions(context);
        if (method === 'GET') return await sellerCryptoWebhookApi.onRequestGet(context);
        if (method === 'POST') return await sellerCryptoWebhookApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 6a-alipay. /api/webhooks/alipay/seller/:sellerId (Per-Seller Direct Alipay Webhook — ALIPAY_DIRECT)
      const matchSellerAlipayWebhook = pathname.match(/^\/api\/webhooks\/alipay\/seller\/([^/]+)$/);
      if (matchSellerAlipayWebhook) {
        context.params = { ...(context.params || {}), sellerId: matchSellerAlipayWebhook[1] };
        if (method === 'OPTIONS') return await sellerAlipayWebhookApi.onRequestOptions(context);
        if (method === 'GET') return await sellerAlipayWebhookApi.onRequestGet(context);
        if (method === 'POST') return await sellerAlipayWebhookApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 6a-tg-seller. /api/webhooks/telegram/seller/:botPublicId (Per-Seller Telegram Bot Storefront Webhook)
      const matchSellerTgWebhook = pathname.match(/^\/api\/webhooks\/telegram\/seller\/([^/]+)$/);
      if (matchSellerTgWebhook) {
        context.params = { ...(context.params || {}), botPublicId: matchSellerTgWebhook[1] };
        if (method === 'OPTIONS') return await sellerTelegramBotWebhookApi.onRequestOptions(context);
        if (method === 'POST') return await sellerTelegramBotWebhookApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 6a-tg-link. /api/telegram/seller-link (Member 1-time link token to a specific Seller Bot)
      if (pathname === '/api/telegram/seller-link') {
        if (method === 'OPTIONS') return await telegramSellerLinkApi.onRequestOptions(context);
        if (method === 'POST') return await telegramSellerLinkApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 6a-tg-miniapp. /api/telegram/miniapp-auth (Wave 2.1: Telegram WebApp initData HMAC verification, seller-scoped)
      if (pathname === '/api/telegram/miniapp-auth') {
        if (method === 'OPTIONS') return await telegramMiniAppAuthApi.onRequestOptions(context);
        if (method === 'POST') return await telegramMiniAppAuthApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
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
        if (method === 'OPTIONS') return await giveawaysManageApi.onRequestOptions();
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
        if (method === 'OPTIONS') return await storeMyOfferApi.onRequestOptions();
        return await storeMyOfferApi.onRequestGet(context);
      }

      // 7g. /api/store/escalating (Escalating Price Query API)
      if (pathname === '/api/store/escalating') {
        if (method === 'OPTIONS') return await escalatingApi.onRequestOptions();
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
        if (method === 'OPTIONS') return await homepageSectionsPublicApi.onRequestOptions();
        if (method === 'GET') return await homepageSectionsPublicApi.onRequestGet(context);
        if (method === 'PUT') return await homepageSectionsPublicApi.onRequestPut(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // Vouchers API (/api/vouchers, /api/admin/vouchers, /api/vouchers/verify, /api/vouchers/redeem & /api/vouchers/:id)
      if (pathname === '/api/vouchers/redeem' || pathname === '/api/admin/vouchers/redeem') {
        if (method === 'OPTIONS') return await vouchersRedeemApi.onRequestOptions();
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
        if (method === 'OPTIONS') return await escalatingApi.onRequestOptions();
        if (method === 'POST') return await escalatingApi.onRequestPost(context);
        return await escalatingApi.onRequestGet(context);
      }

      // 8c-6. /api/admin/audit-log (Security & Audit Logs API)
      if (pathname === '/api/admin/audit-log') {
        if (method === 'OPTIONS') return await auditLogAdminApi.onRequestOptions();
        return await auditLogAdminApi.onRequestGet(context);
      }

      // 8c-7. /api/admin/members/adjust-balance (Admin Member Balance Adjustment API)
      if (
        pathname === '/api/admin/members/adjust-balance' ||
        pathname === '/api/admin/members/adjust'
      ) {
        if (method === 'OPTIONS') return await adminMembersAdjustBalanceApi.onRequestOptions();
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
        if (method === 'OPTIONS') return await adminMembersIndexApi.onRequestOptions();
        if (method === 'GET') return await adminMembersIndexApi.onRequestGet(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname.startsWith('/api/admin/members/')) {
        // Skip adjust-balance handled by 8c-7
        if (pathname === '/api/admin/members/adjust-balance' || pathname === '/api/admin/members/adjust') {
          // Handled in 8c-7
        } else if (pathname.endsWith('/ban')) {
          if (method === 'OPTIONS') return await adminMembersBanApi.onRequestOptions();
          if (method === 'POST') return await adminMembersBanApi.onRequestPost(context);
          return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
        } else if (pathname.endsWith('/unban')) {
          if (method === 'OPTIONS') return await adminMembersUnbanApi.onRequestOptions();
          if (method === 'POST') return await adminMembersUnbanApi.onRequestPost(context);
          return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
        } else if (pathname.endsWith('/reset-password')) {
          if (method === 'OPTIONS') return await adminMembersResetPasswordApi.onRequestOptions(context as any);
          if (method === 'POST') return await adminMembersResetPasswordApi.onRequestPost(context);
          return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
        } else {
          // /api/admin/members/:id
          if (method === 'OPTIONS') return await adminMembersIdApi.onRequestOptions();
          if (method === 'GET') return await adminMembersIdApi.onRequestGet(context);
          if (method === 'PUT') return await adminMembersIdApi.onRequestPut(context);
          return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
        }
      }

      // 8c-11. /api/admin/wallets (Dedicated Wallet & Ledger API)
      if (pathname === '/api/admin/wallets/transactions') {
        if (method === 'OPTIONS') return await adminWalletsTransactionsApi.onRequestOptions();
        if (method === 'GET') return await adminWalletsTransactionsApi.onRequestGet(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname.startsWith('/api/admin/wallets/')) {
        if (method === 'OPTIONS') return await adminWalletsMemberIdApi.onRequestOptions();
        if (method === 'GET') return await adminWalletsMemberIdApi.onRequestGet(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-12. /api/admin/orders (Dedicated Orders API)
      if (pathname === '/api/admin/orders') {
        if (method === 'OPTIONS') return await adminOrdersIndexApi.onRequestOptions();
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
        if (method === 'OPTIONS') return await adminSepayTransactionsApi.onRequestOptions();
        if (method === 'GET') return await adminSepayTransactionsApi.onRequestGet(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname === '/api/admin/sepay/config') {
        if (method === 'OPTIONS') return await adminSepayConfigApi.onRequestOptions();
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
        if (method === 'OPTIONS') return await adminFreeCodesIndexApi.onRequestOptions();
        if (method === 'GET') return await adminFreeCodesIndexApi.onRequestGet(context);
        if (method === 'POST') return await adminFreeCodesIndexApi.onRequestPost(context);
        if (method === 'DELETE') return await adminFreeCodesIndexApi.onRequestDelete(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname.startsWith('/api/admin/free-codes/')) {
        if (method === 'OPTIONS') return await adminFreeCodesIdApi.onRequestOptions();
        if (method === 'PUT') return await adminFreeCodesIdApi.onRequestPut(context);
        if (method === 'DELETE') return await adminFreeCodesIdApi.onRequestDelete(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-15. /api/admin/submissions (Dedicated Giftcode Submissions API)
      if (pathname === '/api/admin/submissions') {
        if (method === 'OPTIONS') return await adminSubmissionsIndexApi.onRequestOptions();
        if (method === 'GET') return await adminSubmissionsIndexApi.onRequestGet(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname.startsWith('/api/admin/submissions/')) {
        if (pathname.endsWith('/approve')) {
          if (method === 'OPTIONS') return await adminSubmissionsApproveApi.onRequestOptions();
          if (method === 'POST') return await adminSubmissionsApproveApi.onRequestPost(context);
          return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
        }
        if (pathname.endsWith('/reject')) {
          if (method === 'OPTIONS') return await adminSubmissionsRejectApi.onRequestOptions();
          if (method === 'POST') return await adminSubmissionsRejectApi.onRequestPost(context);
          return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
        }
      }

      // 8c-16. /api/admin/content (Dedicated Web CMS Content API)
      if (pathname === '/api/admin/content') {
        if (method === 'OPTIONS') return await adminContentIndexApi.onRequestOptions();
        if (method === 'GET') return await adminContentIndexApi.onRequestGet(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname.startsWith('/api/admin/content/')) {
        if (method === 'OPTIONS') return await adminContentKeyApi.onRequestOptions();
        if (method === 'GET') return await adminContentKeyApi.onRequestGet(context);
        if (method === 'PUT') return await adminContentKeyApi.onRequestPut(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-17. /api/admin/utilities (Dedicated Utilities Management API)
      if (pathname === '/api/admin/utilities') {
        if (method === 'OPTIONS') return await adminUtilitiesIndexApi.onRequestOptions();
        if (method === 'GET') return await adminUtilitiesIndexApi.onRequestGet(context);
        if (method === 'POST') return await adminUtilitiesIndexApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname.startsWith('/api/admin/utilities/')) {
        // Skip first-purchase handled in 8c-8
        if (pathname === '/api/admin/utilities/first-purchase' || pathname.startsWith('/api/admin/utilities/first-purchase/')) {
          // Handled in 8c-8
        } else if (pathname.endsWith('/stock')) {
          if (method === 'OPTIONS') return await adminUtilitiesStockApi.onRequestOptions();
          if (method === 'PUT' || method === 'POST') return await adminUtilitiesStockApi.onRequestPut(context);
          return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
        } else {
          // /api/admin/utilities/:id
          if (method === 'OPTIONS') return await adminUtilitiesIdApi.onRequestOptions();
          if (method === 'GET') return await adminUtilitiesIdApi.onRequestGet(context);
          if (method === 'PUT') return await adminUtilitiesIdApi.onRequestPut(context);
          if (method === 'DELETE') return await adminUtilitiesIdApi.onRequestDelete(context);
          return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
        }
      }

      // 8c-18. /api/admin/growth (Dedicated Growth & Viral API)
      if (pathname === '/api/admin/growth') {
        if (method === 'OPTIONS') return await adminGrowthApi.onRequestOptions();
        if (method === 'GET') return await adminGrowthApi.onRequestGet(context);
        if (method === 'PUT') return await adminGrowthApi.onRequestPut(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-19. /api/admin/dashboard/stats (Dashboard Stats API)
      if (pathname === '/api/admin/dashboard/stats') {
        if (method === 'OPTIONS') return await adminDashboardStatsApi.onRequestOptions();
        if (method === 'GET') return await adminDashboardStatsApi.onRequestGet(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-20. /api/admin/store/products/:id/codes (Inventory Codes Manage API)
      if (pathname.startsWith('/api/admin/store/products/') && pathname.endsWith('/codes')) {
        const productId = pathname.replace('/api/admin/store/products/', '').replace('/codes', '').trim();
        const customContext = { ...context, params: { id: productId } };
        if (method === 'OPTIONS') return await adminStoreProductCodesApi.onRequestOptions();
        if (method === 'GET') return await adminStoreProductCodesApi.onRequestGet(customContext);
        if (method === 'POST') return await adminStoreProductCodesApi.onRequestPost(customContext);
        if (method === 'DELETE') return await adminStoreProductCodesApi.onRequestDelete(customContext);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-21. /api/admin/marketing (Marketing Config & Realtime Trigger API)
      if (pathname === '/api/admin/marketing/config') {
        if (method === 'OPTIONS') return await adminMarketingConfigApi.onRequestOptions();
        if (method === 'GET') return await adminMarketingConfigApi.onRequestGet(context);
        if (method === 'PUT') return await adminMarketingConfigApi.onRequestPut(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname === '/api/admin/marketing/trigger') {
        if (method === 'OPTIONS') return await adminMarketingTriggerApi.onRequestOptions();
        if (method === 'POST') return await adminMarketingTriggerApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-22. /api/admin/crawler (Crawler Sources & Trigger API)
      if (pathname === '/api/admin/crawler/sources') {
        if (method === 'OPTIONS') return await adminCrawlerSourcesApi.onRequestOptions();
        if (method === 'GET') return await adminCrawlerSourcesApi.onRequestGet(context);
        if (method === 'POST') return await adminCrawlerSourcesApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname.startsWith('/api/admin/crawler/sources/') && pathname !== '/api/admin/crawler/sources') {
        const sourceId = pathname.replace('/api/admin/crawler/sources/', '').trim();
        const customContext = { ...context, params: { id: sourceId } };
        if (method === 'OPTIONS') return await adminCrawlerSourcesIdApi.onRequestOptions();
        if (method === 'PUT') return await adminCrawlerSourcesIdApi.onRequestPut(customContext);
        if (method === 'DELETE') return await adminCrawlerSourcesIdApi.onRequestDelete(customContext);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname === '/api/admin/crawler/trigger') {
        if (method === 'OPTIONS') return await adminCrawlerTriggerApi.onRequestOptions();
        if (method === 'POST') return await adminCrawlerTriggerApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-23. /api/admin/notifications (Subscribers, Broadcast & Settings API)
      if (pathname === '/api/admin/notifications/subscribers') {
        if (method === 'OPTIONS') return await adminNotificationsSubscribersApi.onRequestOptions();
        if (method === 'GET') return await adminNotificationsSubscribersApi.onRequestGet(context);
        if (method === 'DELETE') return await adminNotificationsSubscribersApi.onRequestDelete(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname === '/api/admin/notifications/broadcast') {
        if (method === 'OPTIONS') return await adminNotificationsBroadcastApi.onRequestOptions();
        if (method === 'POST') return await adminNotificationsBroadcastApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname === '/api/admin/notifications/settings') {
        if (method === 'OPTIONS') return await adminNotificationsSettingsApi.onRequestOptions();
        if (method === 'GET') return await adminNotificationsSettingsApi.onRequestGet(context);
        if (method === 'PUT') return await adminNotificationsSettingsApi.onRequestPut(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-24. /api/admin/security-logs (Security Logs & Audit API)
      if (pathname === '/api/admin/security-logs') {
        if (method === 'OPTIONS') return await adminSecurityLogsIndexApi.onRequestOptions();
        if (method === 'GET') return await adminSecurityLogsIndexApi.onRequestGet(context);
        if (method === 'POST') return await adminSecurityLogsIndexApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-25. /api/admin/settings (System Settings & Maintenance API)
      if (pathname === '/api/admin/settings') {
        if (method === 'OPTIONS') return await adminSettingsIndexApi.onRequestOptions();
        if (method === 'GET') return await adminSettingsIndexApi.onRequestGet(context);
        if (method === 'PUT') return await adminSettingsIndexApi.onRequestPut(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-26. /api/admin/homepage-sections (Homepage Sections Layout & Visibility API)
      if (pathname === '/api/admin/homepage-sections') {
        if (method === 'OPTIONS') return await homepageSectionsAdminApi.onRequestOptions();
        if (method === 'GET') return await homepageSectionsAdminApi.onRequestGet(context);
        if (method === 'PUT') return await homepageSectionsAdminApi.onRequestPut(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-27. /api/admin/homepage-sections/upload-image (Section Image Upload & WebP Compressor)
      if (pathname === '/api/admin/homepage-sections/upload-image') {
        if (method === 'OPTIONS') return await homepageSectionsUploadImageApi.onRequestOptions();
        if (method === 'POST') return await homepageSectionsUploadImageApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-28. /api/admin/homepage-sections/ai-suggest (AI Copywriting Suggestions)
      if (pathname === '/api/admin/homepage-sections/ai-suggest') {
        if (method === 'OPTIONS') return await homepageSectionsAiSuggestApi.onRequestOptions();
        if (method === 'POST') return await homepageSectionsAiSuggestApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-29. /api/admin/homepage-sections/ai-generate-image (AI Image Generation)
      if (pathname === '/api/admin/homepage-sections/ai-generate-image') {
        if (method === 'OPTIONS') return await homepageSectionsAiGenerateImageApi.onRequestOptions();
        if (method === 'POST') return await homepageSectionsAiGenerateImageApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }

      // 8c-30. /api/admin/automation (Automation Center Hub API)
      if (pathname === '/api/admin/automation/status') {
        if (method === 'OPTIONS') return await adminAutomationStatusApi.onRequestOptions();
        if (method === 'GET') return await adminAutomationStatusApi.onRequestGet(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname === '/api/admin/automation/test') {
        if (method === 'OPTIONS') return await adminAutomationTestApi.onRequestOptions();
        if (method === 'POST') return await adminAutomationTestApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
      }
      if (pathname === '/api/admin/automation/config') {
        if (method === 'OPTIONS') return await adminAutomationConfigApi.onRequestOptions();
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

      // 8e. /api/game-icon (Edge Game Icon Proxy & Caching)
      if (pathname === '/api/game-icon') {
        if (method === 'OPTIONS') return await gameIconApi.onRequestOptions();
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
        if (method === 'OPTIONS') return await ingestCodesApi.onRequestOptions();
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
        if (method === 'OPTIONS') return await marketingApi.onRequestOptions();
        if (method === 'POST') return await marketingApi.onRequestPost(context);
        return await marketingApi.onRequestGet(context);
      }

      // 9. /api/notifications/* (Email Notification Hub)
      if (pathname === '/api/notifications/subscribe') {
        if (method === 'OPTIONS') return await notifSubscribeApi.onRequestOptions();
        if (method === 'POST') return await notifSubscribeApi.onRequestPost(context);
        return await notifSubscribeApi.onRequestGet(context);
      }

      if (pathname === '/api/notifications/unsubscribe') {
        if (method === 'OPTIONS') return await notifUnsubscribeApi.onRequestOptions();
        if (method === 'GET') return await notifUnsubscribeApi.onRequestGet(context);
        if (method === 'POST') return await notifUnsubscribeApi.onRequestPost(context);
      }

      if (pathname === '/api/notifications/subscribers') {
        if (method === 'OPTIONS') return await notifSubscribersApi.onRequestOptions();
        if (method === 'GET') return await notifSubscribersApi.onRequestGet(context);
        if (method === 'DELETE') return await notifSubscribersApi.onRequestDelete(context);
      }

      if (pathname === '/api/notifications/settings') {
        if (method === 'OPTIONS') return await notifSettingsApi.onRequestOptions();
        if (method === 'GET') return await notifSettingsApi.onRequestGet(context);
        if (method === 'POST') return await notifSettingsApi.onRequestPost(context);
      }

      if (pathname === '/api/notifications/send') {
        if (method === 'OPTIONS') return await notifSendApi.onRequestOptions();
        if (method === 'POST') return await notifSendApi.onRequestPost(context);
      }

      if (pathname === '/api/notifications/logs') {
        if (method === 'OPTIONS') return await notifLogsApi.onRequestOptions();
        return await notifLogsApi.onRequestGet(context);
      }

      // 12. /api/track-download (Download click tracking & stats)
      if (pathname === '/api/track-download') {
        if (method === 'OPTIONS') return await trackDownloadApi.onRequestOptions();
        if (method === 'POST') return await trackDownloadApi.onRequestPost(context);
        if (method === 'GET') return await trackDownloadApi.onRequestGet(context);
      }

      // 13. Missions System APIs
      if (pathname === '/api/missions') {
        if (method === 'OPTIONS') return await missionsIndexApi.onRequestOptions();
        if (method === 'POST') return await missionsIndexApi.onRequestPost(context);
        return await missionsIndexApi.onRequestGet(context);
      }

      if (pathname.startsWith('/api/missions/') && !pathname.startsWith('/api/missions/ai') && !['submit', 'my-submissions', 'submissions', 'pools', 'ai-keys', 'audit-logs'].includes(pathname.replace('/api/missions/', ''))) {
        const missionId = pathname.replace('/api/missions/', '');
        const customContext = { ...context, params: { id: missionId } };
        if (method === 'OPTIONS') return await missionsIdApi.onRequestOptions();
        if (method === 'PUT' || method === 'PATCH') return await missionsIdApi.onRequestPut(customContext);
        if (method === 'DELETE') return await missionsIdApi.onRequestDelete(customContext);
        return await missionsIdApi.onRequestGet(customContext);
      }

      if (pathname === '/api/missions/submit') {
        if (method === 'OPTIONS') return await missionsSubmitApi.onRequestOptions();
        if (method === 'POST') return await missionsSubmitApi.onRequestPost(context);
      }

      if (pathname === '/api/missions/my-submissions') {
        if (method === 'OPTIONS') return await missionsMySubmissionsApi.onRequestOptions();
        return await missionsMySubmissionsApi.onRequestGet(context);
      }

      if (pathname === '/api/missions/submissions') {
        if (method === 'OPTIONS') return await missionsSubmissionsApi.onRequestOptions();
        if (method === 'POST') return await missionsSubmissionsApi.onRequestPost(context);
        return await missionsSubmissionsApi.onRequestGet(context);
      }

      if (pathname === '/api/missions/pools') {
        if (method === 'OPTIONS') return await missionsPoolsApi.onRequestOptions();
        if (method === 'POST') return await missionsPoolsApi.onRequestPost(context);
        if (method === 'DELETE') return await missionsPoolsApi.onRequestDelete(context);
        return await missionsPoolsApi.onRequestGet(context);
      }

      if (pathname === '/api/missions/ai/pending') {
        if (method === 'OPTIONS') return await missionsAiPendingApi.onRequestOptions();
        return await missionsAiPendingApi.onRequestGet(context);
      }

      if (pathname === '/api/missions/ai/review') {
        if (method === 'OPTIONS') return await missionsAiReviewApi.onRequestOptions();
        if (method === 'POST') return await missionsAiReviewApi.onRequestPost(context);
      }

      if (pathname === '/api/missions/ai-keys') {
        if (method === 'OPTIONS') return await missionsAiKeysApi.onRequestOptions();
        if (method === 'POST') return await missionsAiKeysApi.onRequestPost(context);
        if (method === 'PUT') return await missionsAiKeysApi.onRequestPut(context);
        if (method === 'DELETE') return await missionsAiKeysApi.onRequestDelete(context);
        return await missionsAiKeysApi.onRequestGet(context);
      }

      if (pathname === '/api/missions/audit-logs') {
        if (method === 'OPTIONS') return await missionsAuditLogsApi.onRequestOptions();
        return await missionsAuditLogsApi.onRequestGet(context);
      }

      // 14. News Articles CRUD & Scheduling APIs
      if (pathname === '/api/news') {
        if (method === 'OPTIONS') return await newsIndexApi.onRequestOptions();
        if (method === 'POST') return await newsIndexApi.onRequestPost(context);
        return await newsIndexApi.onRequestGet(context);
      }

      if (pathname.startsWith('/api/news/') && pathname !== '/api/news') {
        const newsId = pathname.replace('/api/news/', '').trim();
        const customContext = { ...context, params: { id: newsId } };
        if (method === 'OPTIONS') return await newsIdApi.onRequestOptions();
        if (method === 'PUT' || method === 'PATCH') return await newsIdApi.onRequestPut(customContext);
        if (method === 'DELETE') return await newsIdApi.onRequestDelete(customContext);
        return await newsIdApi.onRequestGet(customContext);
      }

      // 14.1. Game Events CRUD & Review APIs (Sự Kiện Game)
      if (pathname === '/api/events') {
        if (method === 'OPTIONS') return await eventsIndexApi.onRequestOptions();
        if (method === 'POST') return await eventsIndexApi.onRequestPost(context);
        return await eventsIndexApi.onRequestGet(context);
      }

      if (pathname.startsWith('/api/events/') && pathname !== '/api/events') {
        const eventId = pathname.replace('/api/events/', '').trim();
        const customContext = { ...context, params: { id: eventId } };
        if (method === 'OPTIONS') return await eventsIdApi.onRequestOptions();
        if (method === 'PUT' || method === 'PATCH') return await eventsIdApi.onRequestPut(customContext);
        if (method === 'DELETE') return await eventsIdApi.onRequestDelete(customContext);
        return await eventsIdApi.onRequestGet(customContext);
      }

      // 15. System API Keys & Permissions Management
      if (pathname === '/api/api-keys') {
        if (method === 'OPTIONS') return await apiKeysIndexApi.onRequestOptions();
        if (method === 'POST') return await apiKeysIndexApi.onRequestPost(context);
        return await apiKeysIndexApi.onRequestGet(context);
      }

      if (pathname === '/api/api-keys/set-permissions') {
        if (method === 'OPTIONS') return await apiKeysSetPermissionsApi.onRequestOptions(context);
        if (method === 'POST') return await apiKeysSetPermissionsApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname.startsWith('/api/api-keys/') && pathname !== '/api/api-keys') {
        const keyId = pathname.replace('/api/api-keys/', '').trim();
        const customContext = { ...context, params: { id: keyId } };
        if (method === 'OPTIONS') return await apiKeysIdApi.onRequestOptions();
        if (method === 'PATCH' || method === 'PUT') return await apiKeysIdApi.onRequestPatch(customContext);
        if (method === 'POST') return await apiKeysIdApi.onRequestPost(customContext);
        if (method === 'DELETE') return await apiKeysIdApi.onRequestDelete(customContext);
      }

      // 16. Telegram Bot Integration APIs
      if (pathname === '/api/telegram/config') {
        if (method === 'OPTIONS') return await telegramConfigApi.onRequestOptions();
        return await telegramConfigApi.onRequestGet(context);
      }

      if (pathname === '/api/telegram/notify') {
        if (method === 'OPTIONS') return await telegramNotifyApi.onRequestOptions();
        if (method === 'POST') return await telegramNotifyApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/telegram/webhook') {
        if (method === 'OPTIONS') return await telegramWebhookApi.onRequestOptions();
        if (method === 'POST') return await telegramWebhookApi.onRequestPost(context);
        return await telegramWebhookApi.onRequestGet();
      }

      if (pathname === '/api/telegram/admin') {
        if (method === 'OPTIONS') return await telegramAdminApi.onRequestOptions();
        if (method === 'GET') return await telegramAdminApi.onRequestGet(context);
        if (method === 'POST') return await telegramAdminApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/telegram/manage') {
        if (method === 'OPTIONS') return await telegramManageApi.onRequestOptions();
        if (method === 'POST') return await telegramManageApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/telegram/user') {
        if (method === 'OPTIONS') return await telegramUserApi.onRequestOptions();
        if (method === 'GET') return await telegramUserApi.onRequestGet(context);
        if (method === 'POST') return await telegramUserApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/telegram/notify-followers') {
        if (method === 'OPTIONS') return await telegramNotifyFollowersApi.onRequestOptions();
        if (method === 'POST') return await telegramNotifyFollowersApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/telegram/send-pending-digest') {
        if (method === 'OPTIONS') return await telegramSendPendingDigestApi.onRequestOptions();
        if (method === 'POST') return await telegramSendPendingDigestApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 17. Feature 1: Code Reports API (1-Tap Giftcode Error Reports)
      if (pathname === '/api/code-reports') {
        if (method === 'OPTIONS') return await codeReportsApi.onRequestOptions();
        if (method === 'POST') return await codeReportsApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/code-reports') {
        if (method === 'OPTIONS') return await adminCodeReportsApi.onRequestOptions();
        if (method === 'GET') return await adminCodeReportsApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchCodeReportResolve = pathname.match(/^\/api\/admin\/code-reports\/([^/]+)\/resolve$/);
      if (matchCodeReportResolve) {
        context.params = { ...(context.params || {}), id: matchCodeReportResolve[1] };
        if (method === 'OPTIONS') return await adminCodeReportsResolveApi.onRequestOptions();
        if (method === 'POST') return await adminCodeReportsResolveApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 18. Feature 2: Game Comments & Community Reviews API
      const matchGameComments = pathname.match(/^\/api\/games\/([^/]+)\/comments$/);
      if (matchGameComments) {
        context.params = { ...(context.params || {}), slug: matchGameComments[1] };
        if (method === 'OPTIONS') return await gameCommentsApi.onRequestOptions();
        if (method === 'GET') return await gameCommentsApi.onRequestGet(context);
        if (method === 'POST') return await gameCommentsApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchGameCommentsId = pathname.match(/^\/api\/games\/([^/]+)\/comments\/([^/]+)$/);
      if (matchGameCommentsId) {
        context.params = { ...(context.params || {}), slug: matchGameCommentsId[1], id: matchGameCommentsId[2] };
        if (method === 'OPTIONS') return await gameCommentsIdApi.onRequestOptions();
        if (method === 'PUT') return await gameCommentsIdApi.onRequestPut(context);
        if (method === 'DELETE') return await gameCommentsIdApi.onRequestDelete(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/comments') {
        if (method === 'OPTIONS') return await adminCommentsApi.onRequestOptions();
        if (method === 'GET') return await adminCommentsApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchCommentApprove = pathname.match(/^\/api\/admin\/comments\/([^/]+)\/approve$/);
      if (matchCommentApprove) {
        context.params = { ...(context.params || {}), id: matchCommentApprove[1] };
        if (method === 'OPTIONS') return await adminCommentsApproveApi.onRequestOptions();
        if (method === 'POST') return await adminCommentsApproveApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchCommentReject = pathname.match(/^\/api\/admin\/comments\/([^/]+)\/reject$/);
      if (matchCommentReject) {
        context.params = { ...(context.params || {}), id: matchCommentReject[1] };
        if (method === 'OPTIONS') return await adminCommentsRejectApi.onRequestOptions();
        if (method === 'POST') return await adminCommentsRejectApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 19. Feature 3: Daily Codes API (Mã Hôm Nay)
      if (pathname === '/api/codes/today') {
        if (method === 'OPTIONS') return await codesTodayApi.onRequestOptions();
        if (method === 'GET') return await codesTodayApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // ==========================================
      // 20. Marketplace Phase 1 (Sàn TMĐT Số) APIs
      // ==========================================

      // 20.1. Seller Center Profile, Registration & Public Portal Config
      if (pathname === '/api/seller/portal-config') {
        if (method === 'OPTIONS') return await sellerPortalConfigApi.onRequestOptions(context);
        if (method === 'GET') return await sellerPortalConfigApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller') {
        if (method === 'OPTIONS') return await sellerIndexApi.onRequestOptions();
        if (method === 'GET') return await sellerIndexApi.onRequestGet(context);
        if (method === 'POST') return await sellerIndexApi.onRequestPost(context);
        if (method === 'PUT') return await sellerIndexApi.onRequestPut(context);
        if (method === 'PATCH') return await sellerIndexApi.onRequestPatch(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/promo-extensions') {
        if (method === 'OPTIONS') return await sellerPromoExtensionsApi.onRequestOptions(context as any);
        if (method === 'GET') return await sellerPromoExtensionsApi.onRequestGet(context);
        if (method === 'POST') return await sellerPromoExtensionsApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 20.1b. Seller Product Media Upload & Shop Vouchers
      if (pathname === '/api/seller/media/upload') {
        if (method === 'OPTIONS') return await sellerMediaUploadApi.onRequestOptions(context);
        if (method === 'POST') return await sellerMediaUploadApi.onRequestPost(context);
        return new Response(JSON.stringify({ success: false, error: 'Method Not Allowed' }), {
          status: 405,
          headers: { 'Content-Type': 'application/json', Allow: 'POST, OPTIONS', 'Access-Control-Allow-Origin': '*' },
        });
      }

      if (pathname === '/api/seller/vouchers') {
        if (method === 'OPTIONS') return await sellerVouchersIndexApi.onRequestOptions(context);
        if (method === 'GET') return await sellerVouchersIndexApi.onRequestGet(context);
        if (method === 'POST') return await sellerVouchersIndexApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerVoucherId = pathname.match(/^\/api\/seller\/vouchers\/([^/]+)$/);
      if (matchSellerVoucherId) {
        context.params = { ...(context.params || {}), id: matchSellerVoucherId[1] };
        if (method === 'OPTIONS') return await sellerVouchersIdApi.onRequestOptions(context);
        if (method === 'PATCH') return await sellerVouchersIdApi.onRequestPatch(context);
        if (method === 'DELETE') return await sellerVouchersIdApi.onRequestDelete(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 20.2. Seller Products Management
      if (pathname === '/api/seller/products') {
        if (method === 'OPTIONS') return await sellerProductsIndexApi.onRequestOptions();
        if (method === 'GET') return await sellerProductsIndexApi.onRequestGet(context);
        if (method === 'POST') return await sellerProductsIndexApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerProdCodes = pathname.match(/^\/api\/seller\/products\/([^/]+)\/codes$/);
      if (matchSellerProdCodes) {
        context.params = { ...(context.params || {}), id: matchSellerProdCodes[1] };
        if (method === 'OPTIONS') return await sellerProductsCodesApi.onRequestOptions();
        if (method === 'GET') return await sellerProductsCodesApi.onRequestGet(context);
        if (method === 'POST') return await sellerProductsCodesApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerProdResell = pathname.match(/^\/api\/seller\/products\/([^/]+)\/resell$/);
      if (matchSellerProdResell) {
        context.params = { ...(context.params || {}), id: matchSellerProdResell[1] };
        if (method === 'OPTIONS') return await sellerProductsResellApi.onRequestOptions();
        if (method === 'PUT') return await sellerProductsResellApi.onRequestPut(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerProdId = pathname.match(/^\/api\/seller\/products\/([^/]+)$/);
      if (matchSellerProdId) {
        context.params = { ...(context.params || {}), id: matchSellerProdId[1] };
        if (method === 'OPTIONS') return await sellerProductsIdApi.onRequestOptions();
        if (method === 'GET') return await sellerProductsIdApi.onRequestGet(context);
        if (method === 'PUT') return await sellerProductsIdApi.onRequestPut(context);
        if (method === 'PATCH') return await sellerProductsIdApi.onRequestPatch(context);
        if (method === 'DELETE') return await sellerProductsIdApi.onRequestDelete(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 20.3. Seller Codes Actions (Reveal & Delete)
      const matchSellerCodeReveal = pathname.match(/^\/api\/seller\/codes\/([^/]+)\/reveal$/);
      if (matchSellerCodeReveal) {
        context.params = { ...(context.params || {}), id: matchSellerCodeReveal[1] };
        if (method === 'OPTIONS') return await sellerCodesRevealApi.onRequestOptions();
        if (method === 'POST') return await sellerCodesRevealApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerCodeId = pathname.match(/^\/api\/seller\/codes\/([^/]+)$/);
      if (matchSellerCodeId) {
        context.params = { ...(context.params || {}), id: matchSellerCodeId[1] };
        if (method === 'OPTIONS') return await sellerCodesIdApi.onRequestOptions();
        if (method === 'DELETE') return await sellerCodesIdApi.onRequestDelete(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 20.4. Seller Orders & Report Resolution
      if (pathname === '/api/seller/orders') {
        if (method === 'OPTIONS') return await sellerOrdersIndexApi.onRequestOptions();
        if (method === 'GET') return await sellerOrdersIndexApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerOrderResolve = pathname.match(/^\/api\/seller\/orders\/([^/]+)\/resolve-report$/);
      if (matchSellerOrderResolve) {
        context.params = { ...(context.params || {}), id: matchSellerOrderResolve[1] };
        if (method === 'OPTIONS') return await sellerOrdersResolveReportApi.onRequestOptions();
        if (method === 'POST') return await sellerOrdersResolveReportApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerOrderId = pathname.match(/^\/api\/seller\/orders\/([^/]+)$/);
      if (matchSellerOrderId) {
        context.params = { ...(context.params || {}), id: matchSellerOrderId[1] };
        if (method === 'OPTIONS') return await sellerOrdersIdApi.onRequestOptions();
        if (method === 'GET') return await sellerOrdersIdApi.onRequestGet(context);
        if (method === 'POST') return await sellerOrdersIdApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 20.4b. Seller API Keys & Rotations
      if (pathname === '/api/seller/api-keys') {
        if (method === 'OPTIONS') return await sellerApiKeysIndexApi.onRequestOptions();
        if (method === 'GET') return await sellerApiKeysIndexApi.onRequestGet(context);
        if (method === 'POST') return await sellerApiKeysIndexApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerApiKeyRotate = pathname.match(/^\/api\/seller\/api-keys\/([^/]+)\/rotate$/);
      if (matchSellerApiKeyRotate) {
        context.params = { ...(context.params || {}), id: matchSellerApiKeyRotate[1] };
        if (method === 'OPTIONS') return await sellerApiKeysIdApi.onRequestOptions();
        if (method === 'POST') return await sellerApiKeysIdApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerApiKeyId = pathname.match(/^\/api\/seller\/api-keys\/([^/]+)$/);
      if (matchSellerApiKeyId) {
        context.params = { ...(context.params || {}), id: matchSellerApiKeyId[1] };
        if (method === 'OPTIONS') return await sellerApiKeysIdApi.onRequestOptions();
        if (method === 'POST') return await sellerApiKeysIdApi.onRequestPost(context);
        if (method === 'DELETE') return await sellerApiKeysIdApi.onRequestDelete(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 20.4b-2. User AI API Keys (API Riêng Cho AI Của Từng Người Dùng)
      if (pathname === '/api/user/ai-keys') {
        if (method === 'OPTIONS') return await userAiKeysIndexApi.onRequestOptions();
        if (method === 'GET') return await userAiKeysIndexApi.onRequestGet(context);
        if (method === 'POST') return await userAiKeysIndexApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/user/ai-keys/revoke-all') {
        if (method === 'OPTIONS') return await userAiKeysRevokeAllApi.onRequestOptions();
        if (method === 'POST') return await userAiKeysRevokeAllApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/user/ai-keys/alerts') {
        if (method === 'OPTIONS') return await userAiKeysAlertsApi.onRequestOptions();
        if (method === 'GET') return await userAiKeysAlertsApi.onRequestGet(context);
        if (method === 'POST') return await userAiKeysAlertsApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchUserAiKeyLogs = pathname.match(/^\/api\/user\/ai-keys\/([^/]+)\/logs$/);
      if (matchUserAiKeyLogs) {
        context.params = { ...(context.params || {}), id: matchUserAiKeyLogs[1] };
        if (method === 'OPTIONS') return await userAiKeysLogsApi.onRequestOptions();
        if (method === 'GET') return await userAiKeysLogsApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchUserAiKeyDevices = pathname.match(/^\/api\/user\/ai-keys\/([^/]+)\/devices$/);
      if (matchUserAiKeyDevices) {
        context.params = { ...(context.params || {}), id: matchUserAiKeyDevices[1] };
        if (method === 'OPTIONS') return await userAiKeysDevicesApi.onRequestOptions();
        if (method === 'GET') return await userAiKeysDevicesApi.onRequestGet(context);
        if (method === 'DELETE') return await userAiKeysDevicesApi.onRequestDelete(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchUserAiKeyId = pathname.match(/^\/api\/user\/ai-keys\/([^/]+)$/);
      if (matchUserAiKeyId) {
        context.params = { ...(context.params || {}), id: matchUserAiKeyId[1] };
        if (method === 'OPTIONS') return await userAiKeysIdApi.onRequestOptions();
        if (method === 'PUT') return await userAiKeysIdApi.onRequestPut(context);
        if (method === 'DELETE') return await userAiKeysIdApi.onRequestDelete(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 20.4c. Seller Third-Party Apps & Authorizations
      if (pathname === '/api/seller/apps') {
        if (method === 'OPTIONS') return await sellerAppsIndexApi.onRequestOptions();
        if (method === 'GET') return await sellerAppsIndexApi.onRequestGet(context);
        if (method === 'POST') return await sellerAppsIndexApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerAppApprove = pathname.match(/^\/api\/seller\/apps\/([^/]+)\/approve$/);
      if (matchSellerAppApprove) {
        context.params = { ...(context.params || {}), id: matchSellerAppApprove[1] };
        if (method === 'OPTIONS') return await sellerAppsIdApi.onRequestOptions();
        if (method === 'POST') return await sellerAppsIdApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerAppRevoke = pathname.match(/^\/api\/seller\/apps\/([^/]+)\/revoke$/);
      if (matchSellerAppRevoke) {
        context.params = { ...(context.params || {}), id: matchSellerAppRevoke[1] };
        if (method === 'OPTIONS') return await sellerAppsIdApi.onRequestOptions();
        if (method === 'DELETE') return await sellerAppsIdApi.onRequestDelete(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerAppId = pathname.match(/^\/api\/seller\/apps\/([^/]+)$/);
      if (matchSellerAppId) {
        context.params = { ...(context.params || {}), id: matchSellerAppId[1] };
        if (method === 'OPTIONS') return await sellerAppsIdApi.onRequestOptions();
        if (method === 'POST') return await sellerAppsIdApi.onRequestPost(context);
        if (method === 'DELETE') return await sellerAppsIdApi.onRequestDelete(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 20.4d. Cross-Shop Reseller / Affiliate API (Gán Shop & Bán Lại Liên Shop GĐ1)
      if (pathname === '/api/seller/affiliate/requests') {
        if (method === 'OPTIONS') return await sellerAffiliateRequestsApi.onRequestOptions();
        if (method === 'GET') return await sellerAffiliateRequestsApi.onRequestGet(context);
        if (method === 'POST') return await sellerAffiliateRequestsApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchAffiliateApprove = pathname.match(/^\/api\/seller\/affiliate\/requests\/([^/]+)\/approve$/);
      if (matchAffiliateApprove) {
        context.params = { ...(context.params || {}), id: matchAffiliateApprove[1] };
        if (method === 'OPTIONS') return await sellerAffiliateApproveApi.onRequestOptions();
        if (method === 'POST') return await sellerAffiliateApproveApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchAffiliateReject = pathname.match(/^\/api\/seller\/affiliate\/requests\/([^/]+)\/reject$/);
      if (matchAffiliateReject) {
        context.params = { ...(context.params || {}), id: matchAffiliateReject[1] };
        if (method === 'OPTIONS') return await sellerAffiliateRejectApi.onRequestOptions();
        if (method === 'POST') return await sellerAffiliateRejectApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/affiliate/partners') {
        if (method === 'OPTIONS') return await sellerAffiliatePartnersApi.onRequestOptions();
        if (method === 'GET') return await sellerAffiliatePartnersApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchAffiliatePartnerId = pathname.match(/^\/api\/seller\/affiliate\/partners\/([^/]+)$/);
      if (matchAffiliatePartnerId) {
        context.params = { ...(context.params || {}), id: matchAffiliatePartnerId[1] };
        if (method === 'OPTIONS') return await sellerAffiliatePartnerIdApi.onRequestOptions();
        if (method === 'GET') return await sellerAffiliatePartnerIdApi.onRequestGet(context);
        if (method === 'PATCH') return await sellerAffiliatePartnerIdApi.onRequestPatch(context);
        if (method === 'DELETE') return await sellerAffiliatePartnerIdApi.onRequestDelete(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/affiliate/catalog') {
        if (method === 'OPTIONS') return await sellerAffiliateCatalogApi.onRequestOptions();
        if (method === 'GET') return await sellerAffiliateCatalogApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/affiliate/inventory-push') {
        if (method === 'OPTIONS') return await sellerAffiliateInventoryPushApi.onRequestOptions(context);
        if (method === 'POST') return await sellerAffiliateInventoryPushApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/affiliate/orders') {
        if (method === 'OPTIONS') return await sellerAffiliateOrdersApi.onRequestOptions();
        if (method === 'GET') return await sellerAffiliateOrdersApi.onRequestGet(context as any);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/affiliate/settlements' || pathname.startsWith('/api/seller/affiliate/settlements/')) {
        const subSegs = pathname
          .slice('/api/seller/affiliate/settlements'.length)
          .split('/')
          .filter(Boolean)
          .map((s) => decodeURIComponent(s));
        return await sellerAffiliateSettlementsApi.handleSellerAffiliateSettlementsRequest(context as any, subSegs);
      }

      if (pathname === '/api/seller/webhooks' || pathname.startsWith('/api/seller/webhooks/')) {
        const subSegs = pathname
          .slice('/api/seller/webhooks'.length)
          .split('/')
          .filter(Boolean)
          .map((s) => decodeURIComponent(s));
        return await sellerWebhooksApi.handleSellerWebhooksRequest(context as any, subSegs);
      }

      if (pathname === '/api/seller/affiliate/listings') {
        if (method === 'OPTIONS') return await sellerAffiliateListingsApi.onRequestOptions();
        if (method === 'GET') return await sellerAffiliateListingsApi.onRequestGet(context);
        if (method === 'POST') return await sellerAffiliateListingsApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchAffiliateListingId = pathname.match(/^\/api\/seller\/affiliate\/listings\/([^/]+)$/);
      if (matchAffiliateListingId) {
        context.params = { ...(context.params || {}), id: matchAffiliateListingId[1] };
        if (method === 'OPTIONS') return await sellerAffiliateListingIdApi.onRequestOptions();
        if (method === 'PUT') return await sellerAffiliateListingIdApi.onRequestPut(context);
        if (method === 'DELETE') return await sellerAffiliateListingIdApi.onRequestDelete(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 20.5. Seller Subaccounts
      if (pathname === '/api/seller/subaccounts') {
        if (method === 'OPTIONS') return await sellerSubaccountsIndexApi.onRequestOptions();
        if (method === 'GET') return await sellerSubaccountsIndexApi.onRequestGet(context);
        if (method === 'POST') return await sellerSubaccountsIndexApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerSubId = pathname.match(/^\/api\/seller\/subaccounts\/([^/]+)$/);
      if (matchSellerSubId) {
        context.params = { ...(context.params || {}), id: matchSellerSubId[1] };
        if (method === 'OPTIONS') return await sellerSubaccountsIdApi.onRequestOptions();
        if (method === 'PUT') return await sellerSubaccountsIdApi.onRequestPut(context);
        if (method === 'DELETE') return await sellerSubaccountsIdApi.onRequestDelete(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 20.6. Public Store Front (/api/stores/:slug)
      const matchStoreProducts = pathname.match(/^\/api\/stores\/([^/]+)\/products$/);
      if (matchStoreProducts) {
        context.params = { ...(context.params || {}), slug: matchStoreProducts[1] };
        if (method === 'OPTIONS') return await storesSlugProductsApi.onRequestOptions();
        if (method === 'GET') return await storesSlugProductsApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchStoreIndex = pathname.match(/^\/api\/stores\/([^/]+)$/);
      if (matchStoreIndex) {
        context.params = { ...(context.params || {}), slug: matchStoreIndex[1] };
        if (method === 'OPTIONS') return await storesSlugIndexApi.onRequestOptions();
        if (method === 'GET') return await storesSlugIndexApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 20.7. Core Wallet Purchase & Dispute Reporting
      if (pathname === '/api/seller-orders') {
        if (method === 'OPTIONS') return await sellerOrdersCreateApi.onRequestOptions();
        if (method === 'POST') return await sellerOrdersCreateApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerOrderReport = pathname.match(/^\/api\/seller-orders\/([^/]+)\/report$/);
      if (matchSellerOrderReport) {
        context.params = { ...(context.params || {}), id: matchSellerOrderReport[1] };
        if (method === 'OPTIONS') return await sellerOrdersReportApi.onRequestOptions();
        if (method === 'POST') return await sellerOrdersReportApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 20.8. Buyer's Purchased Codes Vault
      if (pathname === '/api/my-seller-orders') {
        if (method === 'OPTIONS') return await mySellerOrdersApi.onRequestOptions();
        if (method === 'GET') return await mySellerOrdersApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // 20.9. Admin Marketplace Moderation APIs
      if (pathname === '/api/admin/sellers') {
        if (method === 'OPTIONS') return await adminSellersIndexApi.onRequestOptions();
        if (method === 'GET') return await adminSellersIndexApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchAdminSellerApprove = pathname.match(/^\/api\/admin\/sellers\/([^/]+)\/approve$/);
      if (matchAdminSellerApprove) {
        context.params = { ...(context.params || {}), id: matchAdminSellerApprove[1] };
        if (method === 'OPTIONS') return await adminSellersApproveApi.onRequestOptions();
        if (method === 'POST') return await adminSellersApproveApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchAdminSellerReject = pathname.match(/^\/api\/admin\/sellers\/([^/]+)\/reject$/);
      if (matchAdminSellerReject) {
        context.params = { ...(context.params || {}), id: matchAdminSellerReject[1] };
        if (method === 'OPTIONS') return await adminSellersRejectApi.onRequestOptions();
        if (method === 'POST') return await adminSellersRejectApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchAdminSellerReqInfo = pathname.match(/^\/api\/admin\/sellers\/([^/]+)\/request-info$/);
      if (matchAdminSellerReqInfo) {
        context.params = { ...(context.params || {}), id: matchAdminSellerReqInfo[1] };
        if (method === 'OPTIONS') return await adminSellersRequestInfoApi.onRequestOptions();
        if (method === 'POST') return await adminSellersRequestInfoApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchAdminSellerSuspend = pathname.match(/^\/api\/admin\/sellers\/([^/]+)\/suspend$/);
      if (matchAdminSellerSuspend) {
        context.params = { ...(context.params || {}), id: matchAdminSellerSuspend[1] };
        if (method === 'OPTIONS') return await adminSellersSuspendApi.onRequestOptions();
        if (method === 'POST') return await adminSellersSuspendApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchAdminSellerUnsuspend = pathname.match(/^\/api\/admin\/sellers\/([^/]+)\/unsuspend$/);
      if (matchAdminSellerUnsuspend) {
        context.params = { ...(context.params || {}), id: matchAdminSellerUnsuspend[1] };
        if (method === 'OPTIONS') return await adminSellersUnsuspendApi.onRequestOptions();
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
        if (method === 'OPTIONS') return await adminSellerProductsIndexApi.onRequestOptions();
        if (method === 'GET') return await adminSellerProductsIndexApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchAdminProdApprove = pathname.match(/^\/api\/admin\/seller-products\/([^/]+)\/approve$/);
      if (matchAdminProdApprove) {
        context.params = { ...(context.params || {}), id: matchAdminProdApprove[1] };
        if (method === 'OPTIONS') return await adminSellerProductsApproveApi.onRequestOptions();
        if (method === 'POST') return await adminSellerProductsApproveApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchAdminProdReject = pathname.match(/^\/api\/admin\/seller-products\/([^/]+)\/reject$/);
      if (matchAdminProdReject) {
        context.params = { ...(context.params || {}), id: matchAdminProdReject[1] };
        if (method === 'OPTIONS') return await adminSellerProductsRejectApi.onRequestOptions();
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

      if (pathname === '/api/seller/digital-bundles') {
        if (method === 'OPTIONS') return await sellerDigitalBundlesIndexApi.onRequestOptions(context as any);
        if (method === 'GET') return await sellerDigitalBundlesIndexApi.onRequestGet(context as any);
        if (method === 'POST') return await sellerDigitalBundlesIndexApi.onRequestPost(context as any);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const sellerDigitalBundleMatch = pathname.match(/^\/api\/seller\/digital-bundles\/([^/]+)$/);
      if (sellerDigitalBundleMatch) {
        const ctxWithId = { ...context, params: { ...(context.params || {}), id: decodeURIComponent(sellerDigitalBundleMatch[1]) } };
        if (method === 'OPTIONS') return await sellerDigitalBundlesIdApi.onRequestOptions(ctxWithId as any);
        if (method === 'PATCH') return await sellerDigitalBundlesIdApi.onRequestPatch(ctxWithId as any);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/digital-watch-summary') {
        if (method === 'OPTIONS') return await sellerDigitalWatchSummaryApi.onRequestOptions(context as any);
        if (method === 'GET') return await sellerDigitalWatchSummaryApi.onRequestGet(context as any);
        return new Response('Method Not Allowed', { status: 405 });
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
        if (method === 'OPTIONS') return await adminSellerConfigApi.onRequestOptions();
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
        if (method === 'OPTIONS') return await adminSellerVouchersIndexApi.onRequestOptions();
        if (method === 'GET') return await adminSellerVouchersIndexApi.onRequestGet(context);
        if (method === 'PUT') return await adminSellerVouchersIndexApi.onRequestPut(context);
        return new Response('Method Not Allowed', { status: 405 });
      }
      const matchAdminSellerVoucherId = pathname.match(/^\/api\/admin\/seller-vouchers\/([^/]+)$/);
      if (matchAdminSellerVoucherId) {
        context.params = { ...(context.params || {}), id: matchAdminSellerVoucherId[1] };
        if (method === 'OPTIONS') return await adminSellerVouchersIdApi.onRequestOptions();
        if (method === 'PATCH') return await adminSellerVouchersIdApi.onRequestPatch(context);
        if (method === 'DELETE') return await adminSellerVouchersIdApi.onRequestDelete(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // =========================================================================
      // 20.10. Marketplace Phase 2: Multi-Store Orders & Payments
      // =========================================================================
      if (pathname === '/api/seller-orders/multi') {
        if (method === 'OPTIONS') return await sellerOrdersMultiApi.onRequestOptions();
        if (method === 'POST') return await sellerOrdersMultiApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerOrderMultiPay = pathname.match(/^\/api\/seller-orders\/multi\/([^/]+)\/pay-core$/);
      if (matchSellerOrderMultiPay) {
        context.params = { ...(context.params || {}), id: matchSellerOrderMultiPay[1] };
        if (method === 'OPTIONS') return await sellerOrdersMultiPayCoreApi.onRequestOptions();
        if (method === 'POST') return await sellerOrdersMultiPayCoreApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerOrderMultiVerify = pathname.match(/^\/api\/seller-orders\/multi\/([^/]+)\/verify-sepay$/);
      if (matchSellerOrderMultiVerify) {
        context.params = { ...(context.params || {}), id: matchSellerOrderMultiVerify[1] };
        if (method === 'OPTIONS') return await sellerOrdersMultiVerifySepayApi.onRequestOptions(context);
        if (method === 'POST') return await sellerOrdersMultiVerifySepayApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerOrderMultiGatewayInit = pathname.match(/^\/api\/seller-orders\/multi\/([^/]+)\/gateway-init$/);
      if (matchSellerOrderMultiGatewayInit) {
        context.params = { ...(context.params || {}), id: matchSellerOrderMultiGatewayInit[1] };
        if (method === 'OPTIONS') return await sellerOrdersMultiGatewayInitApi.onRequestOptions(context);
        if (method === 'POST') return await sellerOrdersMultiGatewayInitApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerOrderMultiId = pathname.match(/^\/api\/seller-orders\/multi\/([^/]+)$/);
      if (matchSellerOrderMultiId) {
        context.params = { ...(context.params || {}), id: matchSellerOrderMultiId[1] };
        if (method === 'OPTIONS') return await sellerOrdersMultiIdApi.onRequestOptions();
        if (method === 'GET') return await sellerOrdersMultiIdApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // =========================================================================
      // 20.11. Marketplace Phase 2: Seller Finance & Withdrawals (Store Owner)
      // =========================================================================
      if (pathname === '/api/seller/finance') {
        if (method === 'OPTIONS') return await sellerFinanceIndexApi.onRequestOptions();
        if (method === 'GET') return await sellerFinanceIndexApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/finance/withdraw') {
        if (method === 'OPTIONS') return await sellerFinanceWithdrawApi.onRequestOptions();
        if (method === 'POST') return await sellerFinanceWithdrawApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/finance/withdrawals') {
        if (method === 'OPTIONS') return await sellerFinanceWithdrawalsApi.onRequestOptions();
        if (method === 'GET') return await sellerFinanceWithdrawalsApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // =========================================================================
      // 20.11b. Seller Direct SePay Gateway (Store Owner Self-Managed SePay)
      // =========================================================================
      if (pathname === '/api/seller/sepay') {
        if (method === 'OPTIONS') return await sellerSepayIndexApi.onRequestOptions(context);
        if (method === 'GET') return await sellerSepayIndexApi.onRequestGet(context);
        if (method === 'PUT') return await sellerSepayIndexApi.onRequestPut(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/sepay/rotate-key') {
        if (method === 'OPTIONS') return await sellerSepayRotateKeyApi.onRequestOptions(context);
        if (method === 'POST') return await sellerSepayRotateKeyApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/sepay/test-connection') {
        if (method === 'OPTIONS') return await sellerSepayTestConnApi.onRequestOptions(context);
        if (method === 'POST') return await sellerSepayTestConnApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/sepay/pay-debt') {
        if (method === 'OPTIONS') return await sellerSepayPayDebtApi.onRequestOptions(context);
        if (method === 'POST') return await sellerSepayPayDebtApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerSepayResolve = pathname.match(/^\/api\/seller\/sepay\/transactions\/([^/]+)\/resolve$/);
      if (matchSellerSepayResolve) {
        if (method === 'OPTIONS') return await sellerSepayTxApi.onRequestOptions(context);
        if (method === 'POST') return await sellerSepayTxApi.handleResolveSellerSepayTx(context as any, matchSellerSepayResolve[1]);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/sepay/transactions') {
        if (method === 'OPTIONS') return await sellerSepayTxApi.onRequestOptions(context);
        if (method === 'GET') return await sellerSepayTxApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // Admin Seller Direct SePay Oversight (/api/admin/seller-sepay/*)
      if (pathname === '/api/admin/seller-sepay' || pathname.startsWith('/api/admin/seller-sepay/')) {
        const segs = pathname
          .replace(/^\/api\/admin\/seller-sepay\/?/, '')
          .split('/')
          .filter(Boolean);
        return await adminSellerSepayApi.handleAdminSellerSepayRequest(context as any, segs);
      }

      // Seller Telegram Bot Storefront & Admin Governance (/api/seller/telegram-bot/*, /api/admin/seller-telegram-bots/*)
      if (pathname === '/api/seller/telegram-bot') {
        if (method === 'OPTIONS') return await sellerTelegramBotIndexApi.onRequestOptions(context);
        if (method === 'GET') return await sellerTelegramBotIndexApi.onRequestGet(context);
        if (method === 'PUT') return await sellerTelegramBotIndexApi.onRequestPut(context);
        if (method === 'DELETE') return await sellerTelegramBotIndexApi.onRequestDelete(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/telegram-bot/actions') {
        if (method === 'OPTIONS') return await sellerTelegramBotActionsApi.onRequestOptions(context);
        if (method === 'POST') return await sellerTelegramBotActionsApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/seller-telegram-bots' || pathname.startsWith('/api/admin/seller-telegram-bots/')) {
        const segs = pathname
          .replace(/^\/api\/admin\/seller-telegram-bots\/?/, '')
          .split('/')
          .filter(Boolean);
        return await adminSellerTelegramBotsApi.handleAdminSellerTelegramBotsRequest(context as any, segs);
      }

      // =========================================================================
      // 20.11c. Seller Direct MoMo Gateway & Admin Oversight (/api/seller/momo/*, /api/admin/seller-momo/*)
      // =========================================================================
      if (pathname === '/api/seller/momo') {
        if (method === 'OPTIONS') return await sellerMomoIndexApi.onRequestOptions(context);
        if (method === 'GET') return await sellerMomoIndexApi.onRequestGet(context);
        if (method === 'PUT') return await sellerMomoIndexApi.onRequestPut(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/momo/rotate-key') {
        if (method === 'OPTIONS') return await sellerMomoRotateKeyApi.onRequestOptions(context);
        if (method === 'POST') return await sellerMomoRotateKeyApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/momo/test-connection') {
        if (method === 'OPTIONS') return await sellerMomoTestConnApi.onRequestOptions(context);
        if (method === 'POST') return await sellerMomoTestConnApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerMomoRefund = pathname.match(/^\/api\/seller\/momo\/transactions\/([^/]+)\/refund$/);
      if (matchSellerMomoRefund) {
        if (method === 'OPTIONS') return await sellerMomoTxApi.onRequestOptions(context);
        if (method === 'POST') return await sellerMomoTxApi.handleRefundSellerMomoTx(context as any, decodeURIComponent(matchSellerMomoRefund[1]));
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerMomoResolve = pathname.match(/^\/api\/seller\/momo\/transactions\/([^/]+)\/resolve$/);
      if (matchSellerMomoResolve) {
        if (method === 'OPTIONS') return await sellerMomoTxApi.onRequestOptions(context);
        if (method === 'POST') return await sellerMomoTxApi.handleResolveSellerMomoTx(context as any, decodeURIComponent(matchSellerMomoResolve[1]));
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/momo/transactions') {
        if (method === 'OPTIONS') return await sellerMomoTxApi.onRequestOptions(context);
        if (method === 'GET') return await sellerMomoTxApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/seller-momo' || pathname.startsWith('/api/admin/seller-momo/')) {
        const segs = pathname
          .replace(/^\/api\/admin\/seller-momo\/?/, '')
          .split('/')
          .filter(Boolean);
        return await adminSellerMomoApi.handleAdminSellerMomoRequest(context as any, segs);
      }

      // =========================================================================
      // 20.11d. Seller Direct Crypto Gateway & Admin Oversight (/api/seller/crypto/*, /api/admin/seller-crypto/*)
      // =========================================================================
      if (pathname === '/api/seller/crypto') {
        if (method === 'OPTIONS') return await sellerCryptoIndexApi.onRequestOptions(context);
        if (method === 'GET') return await sellerCryptoIndexApi.onRequestGet(context);
        if (method === 'PUT') return await sellerCryptoIndexApi.onRequestPut(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/crypto/test-connection') {
        if (method === 'OPTIONS') return await sellerCryptoTestConnApi.onRequestOptions(context);
        if (method === 'POST') return await sellerCryptoTestConnApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerCryptoResolve = pathname.match(/^\/api\/seller\/crypto\/transactions\/([^/]+)\/resolve$/);
      if (matchSellerCryptoResolve) {
        if (method === 'OPTIONS') return await sellerCryptoTxApi.onRequestOptions(context);
        if (method === 'POST') {
          return await sellerCryptoTxApi.handleResolveSellerCryptoTx(
            context as any,
            decodeURIComponent(matchSellerCryptoResolve[1])
          );
        }
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/crypto/transactions') {
        if (method === 'OPTIONS') return await sellerCryptoTxApi.onRequestOptions(context);
        if (method === 'GET') return await sellerCryptoTxApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/seller-crypto' || pathname.startsWith('/api/admin/seller-crypto/')) {
        const segs = pathname
          .replace(/^\/api\/admin\/seller-crypto\/?/, '')
          .split('/')
          .filter(Boolean);
        return await adminSellerCryptoApi.handleAdminSellerCryptoRequest(context as any, segs);
      }

      // =========================================================================
      // 20.11e. Seller Direct Alipay Gateway & Admin Oversight (/api/seller/alipay/*, /api/admin/seller-alipay/*)
      // =========================================================================
      if (pathname === '/api/seller/alipay') {
        if (method === 'OPTIONS') return await sellerAlipayIndexApi.onRequestOptions(context);
        if (method === 'GET') return await sellerAlipayIndexApi.onRequestGet(context);
        if (method === 'PUT') return await sellerAlipayIndexApi.onRequestPut(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/alipay/test-connection') {
        if (method === 'OPTIONS') return await sellerAlipayTestConnApi.onRequestOptions(context);
        if (method === 'POST') return await sellerAlipayTestConnApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchSellerAlipayResolve = pathname.match(/^\/api\/seller\/alipay\/transactions\/([^/]+)\/resolve$/);
      if (matchSellerAlipayResolve) {
        if (method === 'OPTIONS') return await sellerAlipayTxApi.onRequestOptions(context);
        if (method === 'POST') {
          return await sellerAlipayTxApi.handleResolveSellerAlipayTx(
            context as any,
            decodeURIComponent(matchSellerAlipayResolve[1])
          );
        }
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/seller/alipay/transactions') {
        if (method === 'OPTIONS') return await sellerAlipayTxApi.onRequestOptions(context);
        if (method === 'GET') return await sellerAlipayTxApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/seller-alipay' || pathname.startsWith('/api/admin/seller-alipay/')) {
        const segs = pathname
          .replace(/^\/api\/admin\/seller-alipay\/?/, '')
          .split('/')
          .filter(Boolean);
        return await adminSellerAlipayApi.handleAdminSellerAlipayRequest(context as any, segs);
      }

      const matchAdminMsgAiDraft = pathname.match(/^\/api\/admin\/messages\/([^/]+)\/ai-draft$/);
      if (matchAdminMsgAiDraft) {
        context.params = { ...(context.params || {}), id: matchAdminMsgAiDraft[1] };
        if (method === 'OPTIONS') return await adminMessagesAiDraftApi.onRequestOptions(context as any);
        if (method === 'POST') return await adminMessagesAiDraftApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // Dynamic Platform Messaging Center (/api/messages/*, /api/seller/messages/*, /api/admin/messages/*)
      if (pathname === '/api/messages' || pathname.startsWith('/api/messages/')) {
        const segs = pathname.replace(/^\/api\/messages\/?/, '').split('/').filter(Boolean);
        return await messagesRouter.handlePortalMessagingRequest('BUYER', context as any, segs);
      }
      if (pathname === '/api/seller/messages' || pathname.startsWith('/api/seller/messages/')) {
        const segs = pathname.replace(/^\/api\/seller\/messages\/?/, '').split('/').filter(Boolean);
        return await messagesRouter.handlePortalMessagingRequest('SELLER', context as any, segs);
      }
      if (pathname === '/api/admin/messages' || pathname.startsWith('/api/admin/messages/')) {
        const segs = pathname.replace(/^\/api\/admin\/messages\/?/, '').split('/').filter(Boolean);
        return await messagesRouter.handlePortalMessagingRequest('ADMIN', context as any, segs);
      }

      // Daily/Cycle Billing & Direct SePay Cut-Alert Engine (/api/seller/billing/*, /api/billing/*, /api/cron/billing-sweep)
      if (pathname === '/api/seller/billing' || pathname.startsWith('/api/seller/billing/')) {
        const segs = pathname.replace(/^\/api\/seller\/billing\/?/, '').split('/').filter(Boolean);
        return await sellerBillingApi.handleSellerBillingRequest(context as any, segs);
      }
      if (pathname === '/api/billing' || pathname.startsWith('/api/billing/')) {
        const segs = pathname.replace(/^\/api\/billing\/?/, '').split('/').filter(Boolean);
        return await buyerBillingApi.handleBuyerBillingRequest(context as any, segs);
      }
      if (pathname === '/api/cron/billing-sweep') {
        if (method === 'OPTIONS') return await cronBillingSweepApi.onRequestOptions(context as any);
        if (method === 'POST') return await cronBillingSweepApi.onRequestPost(context as any);
        return new Response('Method Not Allowed', { status: 405 });
      }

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

      // =========================================================================
      // 20.12. Marketplace Phase 2: Admin Seller Finance & Ledger
      // =========================================================================
      if (pathname === '/api/admin/seller-finance') {
        if (method === 'OPTIONS') return await adminSellerFinanceIndexApi.onRequestOptions();
        if (method === 'GET') return await adminSellerFinanceIndexApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/seller-finance/release-held') {
        if (method === 'OPTIONS') return await adminSellerFinanceReleaseHeldApi.onRequestOptions();
        if (method === 'POST') return await adminSellerFinanceReleaseHeldApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // =========================================================================
      // 20.13. Marketplace Phase 2: Admin Reconciliation (3 Sources)
      // =========================================================================
      if (pathname === '/api/admin/seller-finance/reconciliation/run') {
        if (method === 'OPTIONS') return await adminSellerFinanceReconciliationRunApi.onRequestOptions();
        if (method === 'POST') return await adminSellerFinanceReconciliationRunApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      if (pathname === '/api/admin/seller-finance/reconciliation') {
        if (method === 'OPTIONS') return await adminSellerFinanceReconciliationApi.onRequestOptions();
        if (method === 'GET') return await adminSellerFinanceReconciliationApi.onRequestGet(context);
        if (method === 'POST') return await adminSellerFinanceReconciliationApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // =========================================================================
      // 20.14. Marketplace Phase 2: Admin Withdrawals Management
      // =========================================================================
      if (pathname === '/api/admin/withdrawals') {
        if (method === 'OPTIONS') return await adminWithdrawalsIndexApi.onRequestOptions();
        if (method === 'GET') return await adminWithdrawalsIndexApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchAdminWithdrawApprove = pathname.match(/^\/api\/admin\/withdrawals\/([^/]+)\/approve$/);
      if (matchAdminWithdrawApprove) {
        context.params = { ...(context.params || {}), id: matchAdminWithdrawApprove[1] };
        if (method === 'OPTIONS') return await adminWithdrawalsApproveApi.onRequestOptions();
        if (method === 'POST') return await adminWithdrawalsApproveApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchAdminWithdrawReject = pathname.match(/^\/api\/admin\/withdrawals\/([^/]+)\/reject$/);
      if (matchAdminWithdrawReject) {
        context.params = { ...(context.params || {}), id: matchAdminWithdrawReject[1] };
        if (method === 'OPTIONS') return await adminWithdrawalsRejectApi.onRequestOptions();
        if (method === 'POST') return await adminWithdrawalsRejectApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchAdminWithdrawMarkPaid = pathname.match(/^\/api\/admin\/withdrawals\/([^/]+)\/mark-paid$/);
      if (matchAdminWithdrawMarkPaid) {
        context.params = { ...(context.params || {}), id: matchAdminWithdrawMarkPaid[1] };
        if (method === 'OPTIONS') return await adminWithdrawalsMarkPaidApi.onRequestOptions();
        if (method === 'POST') return await adminWithdrawalsMarkPaidApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // =========================================================================
      // 20.15. Marketplace Ratings & Automated Disputes (12/11/2026)
      // =========================================================================
      // Đánh giá gian hàng từ đơn con
      const matchSellerOrderRate = pathname.match(/^\/api\/seller-orders\/([^/]+)\/rate$/);
      if (matchSellerOrderRate) {
        context.params = { ...(context.params || {}), id: matchSellerOrderRate[1] };
        if (method === 'OPTIONS') return await sellerOrdersRateApi.onRequestOptions();
        if (method === 'POST') return await sellerOrdersRateApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // Đánh giá công khai của gian hàng
      const matchStoreRatings = pathname.match(/^\/api\/stores\/([^/]+)\/ratings$/);
      if (matchStoreRatings) {
        context.params = { ...(context.params || {}), slug: matchStoreRatings[1] };
        if (method === 'OPTIONS') return await storesSlugRatingsApi.onRequestOptions();
        if (method === 'GET') return await storesSlugRatingsApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // Quản trị kiểm duyệt đánh giá
      if (pathname === '/api/admin/seller-ratings') {
        if (method === 'OPTIONS') return await adminSellerRatingsIndexApi.onRequestOptions();
        if (method === 'GET') return await adminSellerRatingsIndexApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      const matchAdminRatingModerate = pathname.match(/^\/api\/admin\/seller-ratings\/([^/]+)\/moderate$/);
      if (matchAdminRatingModerate) {
        context.params = { ...(context.params || {}), id: matchAdminRatingModerate[1] };
        if (method === 'OPTIONS') return await adminSellerRatingsModerateApi.onRequestOptions();
        if (method === 'POST') return await adminSellerRatingsModerateApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // Khiếu nại từ người mua (Gửi khiếu nại hoặc xem chi tiết khiếu nại của đơn)
      const matchSellerOrderDispute = pathname.match(/^\/api\/seller-orders\/([^/]+)\/dispute$/);
      if (matchSellerOrderDispute) {
        context.params = { ...(context.params || {}), id: matchSellerOrderDispute[1] };
        if (method === 'OPTIONS') return await sellerOrdersDisputeApi.onRequestOptions();
        if (method === 'GET') return await sellerOrdersDisputeApi.onRequestGet(context);
        if (method === 'POST') return await sellerOrdersDisputeApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // Danh sách khiếu nại phía người bán
      if (pathname === '/api/seller/disputes') {
        if (method === 'OPTIONS') return await sellerDisputesIndexApi.onRequestOptions();
        if (method === 'GET') return await sellerDisputesIndexApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // Người bán phản hồi khiếu nại
      const matchSellerDisputeRespond = pathname.match(/^\/api\/seller\/disputes\/([^/]+)\/respond$/);
      if (matchSellerDisputeRespond) {
        context.params = { ...(context.params || {}), id: matchSellerDisputeRespond[1] };
        if (method === 'OPTIONS') return await sellerDisputesRespondApi.onRequestOptions();
        if (method === 'POST') return await sellerDisputesRespondApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // Quản trị viên quản lý danh sách khiếu nại
      if (pathname === '/api/admin/seller-disputes') {
        if (method === 'OPTIONS') return await adminSellerDisputesIndexApi.onRequestOptions();
        if (method === 'GET') return await adminSellerDisputesIndexApi.onRequestGet(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // Quản trị viên xử lý khiếu nại (REFUND / REPLACE / REJECT)
      const matchAdminDisputeResolve = pathname.match(/^\/api\/admin\/seller-disputes\/([^/]+)\/resolve$/);
      if (matchAdminDisputeResolve) {
        context.params = { ...(context.params || {}), id: matchAdminDisputeResolve[1] };
        if (method === 'OPTIONS') return await adminSellerDisputesResolveApi.onRequestOptions();
        if (method === 'POST') return await adminSellerDisputesResolveApi.onRequestPost(context);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // Probe trạng thái lưu trữ & nén ảnh mục trang chủ
      if (pathname === '/api/homepage-images/probe') {
        if (method === 'OPTIONS') {
          return new Response(null, {
            status: 204,
            headers: {
              'Access-Control-Allow-Origin': '*',
              'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
              'Access-Control-Allow-Headers': 'Content-Type',
            },
          });
        }
        if (method === 'GET') return await homepageImagesProbeApi.onRequestGet(context as any);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // Phục vụ ảnh mục trang chủ tại /api/homepage-images/<file>
      if (pathname.startsWith('/api/homepage-images/')) {
        const fileParam = pathname.replace(/^\/api\/homepage-images\//, '');
        const imageContext = {
          ...context,
          params: { file: fileParam },
        };
        if (method === 'OPTIONS') return await homepageImagesApi.onRequestOptions();
        if (method === 'GET' || method === 'HEAD') return await homepageImagesApi.onRequestGet(imageContext);
        return new Response('Method Not Allowed', { status: 405 });
      }

      // Phục vụ ảnh sản phẩm gian hàng (tối đa 10 ảnh WebP/SP) tại /api/product-media/<file>
      if (pathname.startsWith('/api/product-media/')) {
        const fileParam = pathname.replace(/^\/api\/product-media\//, '');
        const mediaContext = {
          ...context,
          params: { file: fileParam },
        };
        if (method === 'OPTIONS') return await productMediaApi.onRequestOptions();
        if (method === 'GET' || method === 'HEAD') return await productMediaApi.onRequestGet(mediaContext);
        return new Response('Method Not Allowed', { status: 405 });
      }

            // 21. Cart API (Customer Experience)
      if (pathname === '/api/cart') {
        if (method === 'OPTIONS' && cartIndexApi.onRequestOptions) return await cartIndexApi.onRequestOptions(context);
        if (method === 'GET' && cartIndexApi.onRequestGet) return await cartIndexApi.onRequestGet(context);
        if (method === 'DELETE' && cartIndexApi.onRequestDelete) return await cartIndexApi.onRequestDelete(context);
      }
      if (pathname === '/api/cart/sync') {
        if (method === 'OPTIONS' && cartSyncApi.onRequestOptions) return await cartSyncApi.onRequestOptions(context);
        if (method === 'POST' && cartSyncApi.onRequestPost) return await cartSyncApi.onRequestPost(context);
      }
      if (pathname === '/api/cart/items') {
        if (method === 'OPTIONS' && cartItemsApi.onRequestOptions) return await cartItemsApi.onRequestOptions(context);
        if (method === 'POST' && cartItemsApi.onRequestPost) return await cartItemsApi.onRequestPost(context);
      }
      if (pathname.startsWith('/api/cart/items/')) {
        const itemId = pathname.replace('/api/cart/items/', '').trim();
        const itemContext = { ...context, params: { id: itemId } };
        if (method === 'OPTIONS' && cartItemsIdApi.onRequestOptions) return await cartItemsIdApi.onRequestOptions(itemContext);
        if (method === 'PUT' && cartItemsIdApi.onRequestPut) return await cartItemsIdApi.onRequestPut(itemContext);
        if (method === 'DELETE' && cartItemsIdApi.onRequestDelete) return await cartItemsIdApi.onRequestDelete(itemContext);
      }

      // 22. User Addresses API (Customer Experience)
      if (pathname === '/api/user/addresses') {
        if (method === 'OPTIONS' && userAddressesIndexApi.onRequestOptions) return await userAddressesIndexApi.onRequestOptions(context);
        if (method === 'GET' && userAddressesIndexApi.onRequestGet) return await userAddressesIndexApi.onRequestGet(context);
        if (method === 'POST' && userAddressesIndexApi.onRequestPost) return await userAddressesIndexApi.onRequestPost(context);
      }
      if (pathname.match(/^\/api\/user\/addresses\/([^/]+)\/default$/)) {
        const addrMatch = pathname.match(/^\/api\/user\/addresses\/([^/]+)\/default$/);
        const addrContext = { ...context, params: { id: addrMatch ? addrMatch[1] : '' } };
        if (method === 'OPTIONS' && userAddressesDefaultApi.onRequestOptions) return await userAddressesDefaultApi.onRequestOptions(addrContext);
        if (method === 'POST' && userAddressesDefaultApi.onRequestPost) return await userAddressesDefaultApi.onRequestPost(addrContext);
      }
      if (pathname.startsWith('/api/user/addresses/') && !pathname.endsWith('/default')) {
        const addrId = pathname.replace('/api/user/addresses/', '').trim();
        const addrContext = { ...context, params: { id: addrId } };
        if (method === 'OPTIONS' && userAddressesIdApi.onRequestOptions) return await userAddressesIdApi.onRequestOptions(addrContext);
        if (method === 'PUT' && userAddressesIdApi.onRequestPut) return await userAddressesIdApi.onRequestPut(addrContext);
        if (method === 'DELETE' && userAddressesIdApi.onRequestDelete) return await userAddressesIdApi.onRequestDelete(addrContext);
      }

      // 23. Google OAuth API
      if (pathname === '/api/auth/oauth/google') {
        if (method === 'OPTIONS' && googleAuthApi.onRequestOptions) return await googleAuthApi.onRequestOptions(context);
        if (method === 'POST' && googleAuthApi.onRequestPost) return await googleAuthApi.onRequestPost(context);
      }

      // 24. Search API
      if (pathname === '/api/search') {
        if (method === 'OPTIONS' && searchIndexApi.onRequestOptions) return await searchIndexApi.onRequestOptions(context);
        if (method === 'GET' && searchIndexApi.onRequestGet) return await searchIndexApi.onRequestGet(context);
      }

      // 25. User Wishlist API
      if (pathname === '/api/user/wishlist') {
        if (method === 'OPTIONS' && wishlistIndexApi.onRequestOptions) return await wishlistIndexApi.onRequestOptions(context);
        if (method === 'GET' && wishlistIndexApi.onRequestGet) return await wishlistIndexApi.onRequestGet(context);
        if (method === 'DELETE' && wishlistIndexApi.onRequestDelete) return await wishlistIndexApi.onRequestDelete(context);
      }
      if (pathname === '/api/user/wishlist/toggle') {
        if (method === 'OPTIONS' && wishlistToggleApi.onRequestOptions) return await wishlistToggleApi.onRequestOptions(context);
        if (method === 'POST' && wishlistToggleApi.onRequestPost) return await wishlistToggleApi.onRequestPost(context);
      }
      if (pathname === '/api/user/wishlist/sync') {
        if (method === 'OPTIONS' && wishlistSyncApi.onRequestOptions) return await wishlistSyncApi.onRequestOptions(context);
        if (method === 'POST' && wishlistSyncApi.onRequestPost) return await wishlistSyncApi.onRequestPost(context);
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
        return await handleDynamicSitemap(request, env, ctx);
      }

      // Edge IP Geo-Detection & Cookie Preference Redirect BEFORE cfCache.match (never cached in cfCache)
      const geoRedirect = resolveEdgeGeoLanguageRedirect(request, url);
      if (geoRedirect) {
        return geoRedirect;
      }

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
        return await handleGameIconRequest(request, env, ctx, pathname);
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
        shouldBumpCatalogEpoch(pathname, method) &&
        !wasEpochBumpedForRequest(request)
      ) {
        await invalidateCatalogEdgeCache(ctx, request, env);
      }
    } catch (e: any) {
      console.warn('[CatalogEpochHook] non-fatal warning:', e?.message);
    }
    return attachBuildHeaders(res, request);
  },
};

/**
 * Danh sách bí danh (aliases) chuẩn hóa về Slug chính để tránh Google index trùng lặp
 */
const GAME_CANONICAL_ALIASES: Record<string, string> = {
  'dau-truong-chan-ly-mobile': 'dau-truong-chan-ly',
  'ta-la-hac-ngo-khong-vplay': 'ta-la-hac-ngo-khong',
  'tam-quoc-huyen-tuong': 'tam-quoc-huyen-tuong-vng',
  'x-wukong-dai-chien-tam-gioi': 'x-wukong',
  'huyen-thoai-hai-tac': 'pirate-legends',
  'seven-deadly-sins-grand-cross': 'the-seven-deadly-sins-grand-cross',
  'where-winds-meet-mobile': 'yen-van-thap-luc-thanh',
  'loan-the-3q': 'loan-the-3q-than-ma-lenh-oeg',
};

const TOPIC_CLUSTERS = [
  {
    slug: 'kiem-hiep-tien-hiep',
    name: 'Kiếm Hiệp & Tiên Hiệp',
    match: (c: string) => /kiếm hiệp|tiên hiệp|võ hiệp|tu tiên/i.test(c),
  },
  {
    slug: 'nhap-vai-gacha-anime',
    name: 'Nhập Vai Gacha & Anime',
    match: (c: string) => /anime|gacha|waifu/i.test(c),
  },
  {
    slug: 'ban-sung-sinh-ton',
    name: 'Bắn Súng & Sinh Tồn',
    match: (c: string) => /bắn súng|sinh tồn|battle royale/i.test(c),
  },
  {
    slug: 'tam-quoc-chien-thuat',
    name: 'Tam Quốc & Chiến Thuật',
    match: (c: string) => /tam quốc|chiến thuật|chiến lược|slg|đế chế|thẻ tướng/i.test(c),
  },
  {
    slug: 'roblox-mini-game',
    name: 'Roblox & Mini Game',
    match: (c: string) => /roblox|mini game/i.test(c),
  },
  {
    slug: 'nhap-vai-mmorpg',
    name: 'Nhập Vai & MMORPG',
    match: (c: string) => /mmorpg|nhập vai|arpg/i.test(c),
  },
];

function getClusterSlug(category: string = ''): string {
  const c = String(category || '').toLowerCase();
  for (const cluster of TOPIC_CLUSTERS) {
    if (cluster.match(c)) return cluster.slug;
  }
  return 'nhap-vai-mmorpg';
}

function parseDateMs(val: any): number {
  if (!val) return 0;
  if (typeof val === 'number') {
    return val > 0 && val < 3000000000000 ? val : 0;
  }
  const str = String(val).trim();
  if (!str) return 0;
  const normalized = str.includes(' ') && !str.includes('T') ? str.replace(' ', 'T') + 'Z' : str;
  const t = new Date(normalized).getTime();
  return isNaN(t) ? 0 : t;
}

function formatDate(ms: number, todayStr: string): string {
  if (!ms || ms <= 0) return '2026-10-22';
  const dStr = new Date(ms).toISOString().slice(0, 10);
  return dStr > todayStr ? todayStr : dStr;
}

/**
 * Xử lý request sitemap.xml động với chiến lược bộ đệm đa tầng (RAM Isolate + Edge Cache)
 */
async function handleDynamicSitemap(
  request: Request,
  env: Env,
  ctx: ExecutionContext
): Promise<Response> {
  const url = new URL(request.url);
  const isHead = request.method === 'HEAD';

  // Cổng quản trị admin-universal-mall không lập chỉ mục SEO — trả urlset rỗng 200 thay vì 404/lẫn URL shop
  if (url.hostname.toLowerCase().includes('admin-universal-mall')) {
    const emptyXml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>';
    return new Response(isHead ? null : emptyXml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const forceFresh = url.searchParams.get('fresh') === '1' || url.searchParams.has('_t');

  const cfCache = typeof caches !== 'undefined' ? (caches as any).default : null;
  const buildTag = typeof __BUILD_ID__ !== 'undefined' && __BUILD_ID__ ? __BUILD_ID__ : 'live';
  const cacheKey = new Request(`https://universal-mall-shop.pages.dev/__edge_cache_v/${buildTag}/sitemap.xml`, { method: 'GET' });

  // 1. Kiểm tra Cloudflare Edge Cache nếu không yêu cầu fresh
  if (cfCache && !forceFresh) {
    try {
      const cached = await cfCache.match(cacheKey);
      if (cached) {
        const res = new Response(isHead ? null : cached.body, cached);
        res.headers.set('cf-cache-status', 'HIT');
        return res;
      }
    } catch {}
  }

  // 2. Kiểm tra bộ nhớ Worker isolate (RAM cache)
  const gScope = globalThis as any;
  const now = Date.now();
  if (!forceFresh && gScope.__wcg_sitemap_xml && (now - (gScope.__wcg_sitemap_time || 0) < 30 * 60 * 1000)) {
    const cachedXml = String(gScope.__wcg_sitemap_xml);
    const res = new Response(isHead ? null : cachedXml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=1800, s-maxage=3600, stale-while-revalidate=86400',
        'X-Content-Type-Options': 'nosniff',
        'X-Sitemap-Source': 'isolate-cache',
      },
    });
    if (cfCache && ctx.waitUntil && cachedXml.length > 50) {
      try {
        const toCacheSitemap = new Response(cachedXml, {
          status: 200,
          headers: res.headers,
        });
        ctx.waitUntil(Promise.resolve(cfCache.put(cacheKey, toCacheSitemap)).catch(() => {}));
      } catch {}
    }
    return res;
  }

  // 3. Tái tạo sitemap XML thời gian thực từ D1 + Fallback State
  try {
    const xml = await generateDynamicSitemapXml(env);
    gScope.__wcg_sitemap_xml = xml;
    gScope.__wcg_sitemap_time = now;

    const res = new Response(isHead ? null : xml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=1800, s-maxage=3600, stale-while-revalidate=86400',
        'X-Content-Type-Options': 'nosniff',
        'X-Sitemap-Source': 'live-d1',
      },
    });

    if (cfCache && ctx.waitUntil && xml && xml.length > 50) {
      try {
        const toCacheSitemap = new Response(xml, {
          status: 200,
          headers: res.headers,
        });
        ctx.waitUntil(Promise.resolve(cfCache.put(cacheKey, toCacheSitemap)).catch(() => {}));
      } catch {}
    }
    return res;
  } catch (err: any) {
    console.error('[Worker] Lỗi tạo sitemap động:', err);
    return await env.ASSETS.fetch(request);
  }
}

async function readPlatformWalletEnabledForBootstrap(db?: D1Database): Promise<boolean> {
  if (!db) return false;
  const gate = await readPlatformWalletEnabledStrict(db).catch(() => null);
  return Boolean(gate && gate.ok && gate.enabled === true);
}

function escapeSitemapXml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Tạo nội dung sitemap XML động với lastmod thực tế từ D1 và fallbacks
 */
async function generateDynamicSitemapXml(env: Env): Promise<string> {
  const BASE_URL = (env?.SITE_URL || 'https://universal-mall-shop.pages.dev').replace(/\/$/, '');
  const todayStr = new Date().toISOString().slice(0, 10);

  const maxCodeTimeBySlug = new Map<string, number>();

  // 1. Nạp timestamp ban đầu từ fallbackCodesData
  if (Array.isArray(fallbackCodesData)) {
    for (const c of fallbackCodesData as any[]) {
      if (!c) continue;
      const slug = String(c.gameSlug || c.slug || c.gameId || '').trim().toLowerCase();
      if (!slug) continue;
      const t = parseDateMs(c.added_at || c.updated_at || c.created_at);
      if (t > 0 && t > (maxCodeTimeBySlug.get(slug) || 0)) {
        maxCodeTimeBySlug.set(slug, t);
      }
    }
  }

  let d1Games: any[] = [];
  let d1Giveaways: any[] = [];
  let newsArticles: any[] = [];
  let d1Sellers: Array<{ slug: string; updated_at?: string | null }> = [];
  let d1SellerProducts: Array<{ id: string; updated_at?: string | null }> = [];

  if (env.DB) {
    try {
      const [codesRes, settingsRes, gamesRes, gwRes, sellersRes, sellerProductsRes] = await Promise.allSettled([
        env.DB.prepare(
          'SELECT game_slug, MAX(COALESCE(added_at, created_at)) as max_time FROM codes GROUP BY game_slug'
        ).all<any>(),

        getMultipleSettingsD1(env.DB, [
          'wcg_admin_custom_free_codes_v1',
          'wcg_admin_free_codes_v5',
          'wcg_admin_free_codes_v4',
          'wcg_news_articles_v1',
          'wcg_admin_games_v5',
          'wcg_games_catalog_v2',
        ]),

        env.DB.prepare(
          "SELECT id, name, slug, publisher, category, is_active, status, created_at, updated_at, last_code_at FROM games WHERE is_active = 1 AND (status IS NULL OR UPPER(status) IN ('ACTIVE', 'PUBLISHED', 'APPROVED'))"
        ).all<any>(),

        env.DB.prepare(
          "SELECT id, created_at, updated_at, start_time FROM giveaways WHERE status != 'DELETED'"
        ).all<any>(),

        env.DB.prepare(
          "SELECT slug, updated_at FROM sellers WHERE status IN ('ACTIVE', 'TRIAL') AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 500"
        ).all<{ slug: string; updated_at?: string | null }>(),

        env.DB.prepare(
          "SELECT sp.id, sp.updated_at FROM seller_products sp INNER JOIN sellers s ON s.id = sp.seller_id WHERE sp.status IN ('APPROVED', 'ACTIVE') AND sp.deleted_at IS NULL AND COALESCE(sp.is_paused, 0) = 0 AND s.status IN ('ACTIVE', 'TRIAL') AND s.deleted_at IS NULL ORDER BY sp.updated_at DESC LIMIT 1000"
        ).all<{ id: string; updated_at?: string | null }>().catch(async () =>
          await env.DB!.prepare(
            "SELECT id, updated_at FROM seller_products WHERE status IN ('APPROVED', 'ACTIVE') AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1000"
          ).all<{ id: string; updated_at?: string | null }>()
        ),
      ]);

      if (codesRes.status === 'fulfilled' && codesRes.value?.results) {
        for (const row of codesRes.value.results) {
          const s = String(row.game_slug || '').trim().toLowerCase();
          const t = parseDateMs(row.max_time);
          if (s && t > 0 && t > (maxCodeTimeBySlug.get(s) || 0)) {
            maxCodeTimeBySlug.set(s, t);
          }
        }
      }

      if (settingsRes.status === 'fulfilled' && settingsRes.value) {
        const settings = settingsRes.value;
        const customCodes = settings['wcg_admin_custom_free_codes_v1'];
        if (Array.isArray(customCodes)) {
          for (const item of customCodes) {
            const s = String(item.gameSlug || item.game_slug || item.slug || '').trim().toLowerCase();
            const t = parseDateMs(item.added_at || item.added || item.updatedAt || item.updated_at || item.createdAt || item.created_at || item.timestamp);
            if (s && t > 0 && t > (maxCodeTimeBySlug.get(s) || 0)) {
              maxCodeTimeBySlug.set(s, t);
            }
          }
        }

        const d1CrawlerCodes = settings['wcg_admin_free_codes_v5'] || settings['wcg_admin_free_codes_v4'];
        if (Array.isArray(d1CrawlerCodes)) {
          for (const item of d1CrawlerCodes) {
            const s = String(item.gameSlug || item.game_slug || item.slug || '').trim().toLowerCase();
            const t = parseDateMs(item.added_at || item.added || item.updatedAt || item.updated_at || item.createdAt || item.created_at || item.timestamp);
            if (s && t > 0 && t > (maxCodeTimeBySlug.get(s) || 0)) {
              maxCodeTimeBySlug.set(s, t);
            }
          }
        }

        if (Array.isArray(settings['wcg_news_articles_v1'])) {
          newsArticles = settings['wcg_news_articles_v1'];
        }

        const d1AdminGames = settings['wcg_admin_games_v5'];
        if (Array.isArray(d1AdminGames)) {
          for (const ag of d1AdminGames) {
            if (ag && (ag.slug || ag.id)) {
              d1Games.push(ag);
            }
          }
        }
      }

      if (gamesRes.status === 'fulfilled' && gamesRes.value?.results) {
        d1Games.push(...gamesRes.value.results);
      }

      if (gwRes.status === 'fulfilled' && gwRes.value?.results) {
        d1Giveaways = gwRes.value.results;
      }

      if (sellersRes.status === 'fulfilled' && sellersRes.value?.results) {
        d1Sellers = sellersRes.value.results;
      }

      if (sellerProductsRes.status === 'fulfilled' && sellerProductsRes.value?.results) {
        d1SellerProducts = sellerProductsRes.value.results;
      }
    } catch (dbErr) {
      console.warn('[generateDynamicSitemapXml] Lỗi truy vấn D1:', dbErr);
    }
  }

  const getEffectiveCodeTime = (rawSlug: string, rawId?: string): number => {
    const s1 = String(rawSlug || '').trim().toLowerCase();
    const s2 = s1.replace(/-mobile$/i, '');
    const s3 = String(rawId || '').trim().toLowerCase();
    const canon = GAME_CANONICAL_ALIASES[s1] || s1;
    const isWwm = s1 === 'yen-van-thap-luc-thanh' || s1 === 'where-winds-meet' || s1 === 'where-winds-meet-mobile';
    const isTienNghich = s1 === 'tien-nghich' || s1 === 'tien-nghich-mobile';
    const isKiemDe = s1 === 'kiem-de' || s1 === 'kiem-de-origin';
    const isDttl = s1 === 'dau-truong-chan-ly' || s1 === 'dau-truong-chan-ly-mobile';
    const isSds = s1 === 'the-seven-deadly-sins-grand-cross' || s1 === 'seven-deadly-sins-grand-cross';
    const isTqht = s1 === 'tam-quoc-huyen-tuong-vng' || s1 === 'tam-quoc-huyen-tuong';
    const isWukong = s1 === 'x-wukong' || s1 === 'x-wukong-dai-chien-tam-gioi';
    const isHkht = s1 === 'pirate-legends' || s1 === 'huyen-thoai-hai-tac';
    const isHnk = s1 === 'ta-la-hac-ngo-khong' || s1 === 'ta-la-hac-ngo-khong-vplay';

    return Math.max(
      maxCodeTimeBySlug.get(s1) || 0,
      maxCodeTimeBySlug.get(s2) || 0,
      maxCodeTimeBySlug.get(s3) || 0,
      maxCodeTimeBySlug.get(canon) || 0,
      isWwm ? (maxCodeTimeBySlug.get('where-winds-meet-mobile') || maxCodeTimeBySlug.get('yen-van-thap-luc-thanh') || maxCodeTimeBySlug.get('where-winds-meet') || 0) : 0,
      isTienNghich ? (maxCodeTimeBySlug.get('tien-nghich-mobile') || maxCodeTimeBySlug.get('tien-nghich') || 0) : 0,
      isKiemDe ? (maxCodeTimeBySlug.get('kiem-de-origin') || maxCodeTimeBySlug.get('kiem-de') || 0) : 0,
      isDttl ? (maxCodeTimeBySlug.get('dau-truong-chan-ly-mobile') || maxCodeTimeBySlug.get('dau-truong-chan-ly') || 0) : 0,
      isSds ? (maxCodeTimeBySlug.get('seven-deadly-sins-grand-cross') || maxCodeTimeBySlug.get('the-seven-deadly-sins-grand-cross') || 0) : 0,
      isTqht ? (maxCodeTimeBySlug.get('tam-quoc-huyen-tuong') || maxCodeTimeBySlug.get('tam-quoc-huyen-tuong-vng') || 0) : 0,
      isWukong ? (maxCodeTimeBySlug.get('x-wukong-dai-chien-tam-gioi') || maxCodeTimeBySlug.get('x-wukong') || 0) : 0,
      isHkht ? (maxCodeTimeBySlug.get('huyen-thoai-hai-tac') || maxCodeTimeBySlug.get('pirate-legends') || 0) : 0,
      isHnk ? (maxCodeTimeBySlug.get('ta-la-hac-ngo-khong-vplay') || maxCodeTimeBySlug.get('ta-la-hac-ngo-khong') || 0) : 0
    );
  };

  // Hợp nhất danh sách game (D1 + fallback)
  const gamesBySlug = new Map<string, any>();
  if (Array.isArray(fallbackGamesData)) {
    for (const g of fallbackGamesData as any[]) {
      if (g && (g.slug || g.id)) {
        const slug = String(g.slug || g.id).trim().toLowerCase();
        gamesBySlug.set(slug, g);
      }
    }
  }
  for (const g of d1Games) {
    if (g && (g.slug || g.id)) {
      const slug = String(g.slug || g.id).trim().toLowerCase();
      gamesBySlug.set(slug, { ...(gamesBySlug.get(slug) || {}), ...g });
    }
  }

  let latestGlobalGameOrCodeTime = 0;
  const clusterMaxTimes = new Map<string, number>();

  for (const [slug, game] of gamesBySlug.entries()) {
    if (!slug || GAME_CANONICAL_ALIASES[slug]) continue;
    if (game.is_active === 0 || game.is_active === false || game.status === 'DELETED' || game.status === 'INACTIVE') continue;

    const codeTime = getEffectiveCodeTime(slug, game.id);
    const maxTime = Math.max(
      codeTime,
      parseDateMs(game.updated_at),
      parseDateMs(game.created_at),
      parseDateMs(game.last_code_at)
    ) || new Date('2026-10-22T00:00:00Z').getTime();

    if (maxTime > latestGlobalGameOrCodeTime) {
      latestGlobalGameOrCodeTime = maxTime;
    }

    const clusterSlug = getClusterSlug(game.category);
    const prevClusterTime = clusterMaxTimes.get(clusterSlug) || 0;
    if (maxTime > prevClusterTime) {
      clusterMaxTimes.set(clusterSlug, maxTime);
    }
  }

  let latestNewsTime = 0;
  const newsUrls: Array<{ loc: string; lastmod: string; changefreq: string; priority: string }> = [];
  const nowMs = Date.now();
  for (const a of newsArticles) {
    if (!a) continue;
    const aSlug = a.slug || a.id;
    if (!aSlug) continue;
    if (!isNewsArticlePubliclyVisible(a, undefined, nowMs)) {
      continue;
    }
    const aTime = Math.max(parseDateMs(a.updated_at), parseDateMs(a.published_at), parseDateMs(a.created_at));
    if (aTime > latestNewsTime) latestNewsTime = aTime;
    const aLastmod = formatDate(aTime || new Date('2026-10-13T00:00:00Z').getTime(), todayStr);
    newsUrls.push({
      loc: `${BASE_URL}/news/${encodeURIComponent(aSlug)}`,
      lastmod: aLastmod,
      changefreq: 'weekly',
      priority: '0.8',
    });
  }

  let latestGwTime = 0;
  const gwMap = new Map<string, any>();
  if (Array.isArray(fallbackGiveawaysData)) {
    for (const gw of fallbackGiveawaysData as any[]) {
      if (gw && gw.id) gwMap.set(String(gw.id), gw);
    }
  }
  for (const gw of d1Giveaways) {
    if (gw && gw.id) gwMap.set(String(gw.id), { ...(gwMap.get(String(gw.id)) || {}), ...gw });
  }

  const giveawayUrls: Array<{ loc: string; lastmod: string; changefreq: string; priority: string }> = [];
  for (const [gwId, gw] of gwMap.entries()) {
    if (!gwId || gw.status === 'DELETED') continue;
    const gwTime = Math.max(parseDateMs(gw.updated_at), parseDateMs(gw.start_time), parseDateMs(gw.created_at));
    if (gwTime > latestGwTime) latestGwTime = gwTime;
    const gwLastmod = formatDate(gwTime || new Date('2026-10-25T00:00:00Z').getTime(), todayStr);
    giveawayUrls.push({
      loc: `${BASE_URL}/giveaways/${encodeURIComponent(gwId)}`,
      lastmod: gwLastmod,
      changefreq: 'daily',
      priority: '0.8',
    });
  }

  let latestMarketplaceTime = 0;
  const sellerUrls: Array<{ loc: string; lastmod: string; changefreq: string; priority: string }> = [];
  for (const sRow of d1Sellers) {
    const sSlug = String(sRow?.slug || '').trim();
    if (!sSlug) continue;
    const sTime = parseDateMs(sRow?.updated_at);
    if (sTime > latestMarketplaceTime) latestMarketplaceTime = sTime;
    const sLastmod = formatDate(sTime, todayStr);
    const encodedSlug = encodeURIComponent(sSlug);
    sellerUrls.push({
      loc: `${BASE_URL}/gian-hang/${encodedSlug}`,
      lastmod: sLastmod,
      changefreq: 'daily',
      priority: '0.8',
    });
    sellerUrls.push({
      loc: `${BASE_URL}/vi/gian-hang/${encodedSlug}`,
      lastmod: sLastmod,
      changefreq: 'daily',
      priority: '0.75',
    });
    sellerUrls.push({
      loc: `${BASE_URL}/en/gian-hang/${encodedSlug}`,
      lastmod: sLastmod,
      changefreq: 'daily',
      priority: '0.75',
    });
  }

  const sellerProductUrls: Array<{ loc: string; lastmod: string; changefreq: string; priority: string }> = [];
  for (const pRow of d1SellerProducts) {
    const pId = String(pRow?.id || '').trim();
    if (!pId) continue;
    const pTime = parseDateMs(pRow?.updated_at);
    if (pTime > latestMarketplaceTime) latestMarketplaceTime = pTime;
    const pLastmod = formatDate(pTime, todayStr);
    sellerProductUrls.push({
      loc: `${BASE_URL}/store?pkg=${encodeURIComponent(pId)}`,
      lastmod: pLastmod,
      changefreq: 'daily',
      priority: '0.75',
    });
  }

  const homeLastmod = formatDate(
    Math.max(latestGlobalGameOrCodeTime, latestNewsTime, latestGwTime, latestMarketplaceTime),
    todayStr
  );
  const storeLastmod = formatDate(
    Math.max(latestMarketplaceTime, latestGlobalGameOrCodeTime),
    todayStr
  );
  const azLastmod = formatDate(latestGlobalGameOrCodeTime, todayStr);
  const newsIndexLastmod = formatDate(latestNewsTime || latestGlobalGameOrCodeTime, todayStr);
  const suKienLastmod = formatDate(latestGwTime || latestGlobalGameOrCodeTime, todayStr);
  const gwIndexLastmod = formatDate(latestGwTime || latestGlobalGameOrCodeTime, todayStr);

  const sitemapMap = new Map<string, { loc: string; lastmod: string; changefreq: string; priority: string }>();

  const addEntry = (item: { loc: string; lastmod: string; changefreq: string; priority: string }) => {
    if (!item || !item.loc) return;
    sitemapMap.set(item.loc, item);
  };

  // 1. Static Core Pages & 6-Language Storefront / Price-Comparison Hubs
  const sitemapLangPrefixes = ['', '/en', '/zh', '/th', '/vi', '/lo', '/ru'];
  for (const prefix of sitemapLangPrefixes) {
    addEntry({
      loc: `${BASE_URL}${prefix}/`,
      priority: prefix ? '0.95' : '1.0',
      changefreq: 'daily',
      lastmod: homeLastmod,
    });
  }
  addEntry({ loc: `${BASE_URL}/danh-sach-game-a-z`, priority: '0.9', changefreq: 'daily', lastmod: azLastmod });
  addEntry({ loc: `${BASE_URL}/ma-hom-nay`, priority: '0.9', changefreq: 'daily', lastmod: todayStr });
  addEntry({ loc: `${BASE_URL}/news/`, priority: '0.9', changefreq: 'daily', lastmod: newsIndexLastmod });
  addEntry({ loc: `${BASE_URL}/su-kien`, priority: '0.9', changefreq: 'daily', lastmod: suKienLastmod });
  addEntry({ loc: `${BASE_URL}/giveaways`, priority: '0.9', changefreq: 'daily', lastmod: gwIndexLastmod });
  addEntry({ loc: `${BASE_URL}/store`, priority: '0.9', changefreq: 'daily', lastmod: storeLastmod });
  addEntry({ loc: `${BASE_URL}/vi/store`, priority: '0.85', changefreq: 'daily', lastmod: storeLastmod });
  addEntry({ loc: `${BASE_URL}/en/store`, priority: '0.85', changefreq: 'daily', lastmod: storeLastmod });
  for (const prefix of sitemapLangPrefixes) {
    addEntry({
      loc: `${BASE_URL}${prefix}/san-gia`,
      priority: prefix ? '0.8' : '0.85',
      changefreq: 'daily',
      lastmod: storeLastmod,
    });
  }
  addEntry({ loc: `${BASE_URL}/utilities`, priority: '0.9', changefreq: 'daily', lastmod: '2026-10-27' });
  addEntry({ loc: `${BASE_URL}/dieu-khoan`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/vi/dieu-khoan`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/en/dieu-khoan`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/quy-dinh-nguoi-ban`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/vi/quy-dinh-nguoi-ban`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/en/quy-dinh-nguoi-ban`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/bao-mat`, priority: '0.6', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/vi/bao-mat`, priority: '0.6', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/en/bao-mat`, priority: '0.6', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/ho-tro`, priority: '0.7', changefreq: 'weekly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/vi/ho-tro`, priority: '0.7', changefreq: 'weekly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/en/ho-tro`, priority: '0.7', changefreq: 'weekly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/ho-tro-truc-tuyen`, priority: '0.7', changefreq: 'weekly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/vi/ho-tro-truc-tuyen`, priority: '0.7', changefreq: 'weekly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/en/ho-tro-truc-tuyen`, priority: '0.7', changefreq: 'weekly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/chinh-sach-gia`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/vi/chinh-sach-gia`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/en/chinh-sach-gia`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/chinh-sach-thanh-toan`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/vi/chinh-sach-thanh-toan`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/en/chinh-sach-thanh-toan`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/chinh-sach-cung-cap-hoan-tien`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/vi/chinh-sach-cung-cap-hoan-tien`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/en/chinh-sach-cung-cap-hoan-tien`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/chinh-sach-khieu-nai`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/vi/chinh-sach-khieu-nai`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/en/chinh-sach-khieu-nai`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/dieu-kien-han-che-cung-cap`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/vi/dieu-kien-han-che-cung-cap`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/en/dieu-kien-han-che-cung-cap`, priority: '0.7', changefreq: 'monthly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/quang-cao`, priority: '0.75', changefreq: 'weekly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/vi/quang-cao`, priority: '0.75', changefreq: 'weekly', lastmod: '2026-12-05' });
  addEntry({ loc: `${BASE_URL}/en/ads`, priority: '0.75', changefreq: 'weekly', lastmod: '2026-12-05' });

  // 2. Chuyên Mục Thể Loại (Topic Clusters)
  for (const c of TOPIC_CLUSTERS) {
    const clusterTime = clusterMaxTimes.get(c.slug) || latestGlobalGameOrCodeTime;
    const clusterLastmod = formatDate(clusterTime, todayStr);
    addEntry({
      loc: `${BASE_URL}/the-loai/${c.slug}`,
      priority: '0.85',
      changefreq: 'daily',
      lastmod: clusterLastmod,
    });
  }

  // 3. Games URLs removed (routes /game/:slug redirect 301 to /)

  // 4. News Articles
  for (const nUrl of newsUrls) addEntry(nUrl);

  // 5. Giveaways
  for (const gwUrl of giveawayUrls) addEntry(gwUrl);

  // 6. Active & Trial Sellers
  for (const sUrl of sellerUrls) addEntry(sUrl);

  // 7. Approved & Active Marketplace Products
  for (const pUrl of sellerProductUrls) addEntry(pUrl);

  const allEntries = Array.from(sitemapMap.values());
  return `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    allEntries.map((u) => `  <url>\n    <loc>${escapeSitemapXml(u.loc)}</loc>\n    <lastmod>${u.lastmod}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`).join('\n') +
    `\n</urlset>`;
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
  const url = new URL(request.url);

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
  const coreUnit = brand.coreUnitName;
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

  if (pathname === '/news' || pathname.startsWith('/news/')) {
    const newsSlug = pathname.replace(/^\/news\//i, '').replace(/\/$/, '').trim().toLowerCase();
    let article: any = null;
    if (newsSlug && env.DB) {
      try {
        const stmt = env.DB.prepare("SELECT value FROM system_settings WHERE key = 'wcg_news_articles_v1' LIMIT 1");
        const row: any = await stmt.first();
        const delStmt = env.DB.prepare("SELECT value FROM system_settings WHERE key = 'wcg_deleted_news_articles_v1' LIMIT 1");
        const delRow: any = await delStmt.first();
        const delSet = new Set(delRow?.value ? JSON.parse(delRow.value) : []);

        if (row?.value) {
          const list = JSON.parse(row.value);
          const found = list.find((a: any) => a.slug?.toLowerCase() === newsSlug || a.id?.toLowerCase() === newsSlug);
          if (found && !delSet.has(found.id) && !delSet.has(found.slug)) {
            article = found;
          }
        }
      } catch {}
    }

    if (article) {
      const title = `${article.title} | ${brandName}`;
      const description = article.summary || article.content?.slice(0, 160) || 'Tin tức game và sự kiện giftcode mới nhất.';
      const thumb = (article.cover_url && article.cover_url.trim()) || article.thumbnail_url || (article.game_slug ? `/game_icons/${article.game_slug}-thumb.webp` : '/og-image-thumb.webp');
      const artCover = thumb.startsWith('http') ? thumb : `${origin}${thumb.startsWith('/') ? thumb : `/${thumb}`}`;

      const newsSchema = [
        {
          "@context": "https://schema.org",
          "@type": "NewsArticle",
          "headline": article.title,
          "description": description,
          "image": [artCover],
          "datePublished": article.published_at || article.created_at || "2026-10-13T00:00:00.000Z",
          "dateModified": article.updated_at || article.published_at || article.created_at || "2026-10-13T00:00:00.000Z",
          "author": {
            "@type": "Person",
            "name": article.author || `Ban Biên Tập ${brandName}`
          },
          "publisher": {
            "@type": "Organization",
            "name": brandName,
            "logo": {
              "@type": "ImageObject",
              "url": `${origin}/logo.webp`
            }
          },
          "mainEntityOfPage": {
            "@type": "WebPage",
            "@id": `${origin}/news/${article.slug || article.id}`
          }
        },
        {
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          "itemListElement": [
            { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/` },
            { "@type": "ListItem", "position": 2, "name": "News", "item": `${origin}/news` },
            { "@type": "ListItem", "position": 3, "name": article.title, "item": `${origin}/news/${article.slug || article.id}` }
          ]
        }
      ];

      replaceTitleAndMeta(title, description, `/news/${article.slug || article.id}`, thumb, newsSchema);
    } else {
      const title = `Digital Goods News & Giftcode Events 2026 | ${brandName}`;
      const description = `Latest digital marketplace news, software launches, reward events, and verified giftcodes updated daily on ${brandName}.`;
      const newsListSchema = [
        {
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          "itemListElement": [
            { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/` },
            { "@type": "ListItem", "position": 2, "name": "News", "item": `${origin}/news` }
          ]
        }
      ];
      replaceTitleAndMeta(title, description, '/news', '/og-image.jpg', newsListSchema);
    }
  } else if (
    pathname === '/su-kien' ||
    pathname.startsWith('/su-kien/') ||
    pathname === '/events' ||
    pathname.startsWith('/events/')
  ) {
    const title = `Sự Kiện Game & Lịch Khởi Tranh Mới Nhất 2026 | ${brandName}`;
    const description = 'Tổng hợp sự kiện game mobile, giải đấu, lịch khởi tranh và quà tặng chính thức từ Fanpage, Group, Web game 2026.';
    const eventsListSchema = [
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/` },
          { "@type": "ListItem", "position": 2, "name": "Sự Kiện Game", "item": `${origin}/su-kien` }
        ]
      }
    ];
    replaceTitleAndMeta(title, description, '/su-kien', '/og-image.jpg', eventsListSchema);
  } else if (
    pathname === '/telegram' ||
    pathname.startsWith('/telegram/')
  ) {
    const title = `Cộng Đồng Telegram & Nhận Giftcode Tự Động | ${brandName}`;
    const description = `Tham gia nhóm Telegram ${brandName} để nhận Giftcode mới nhất, sự kiện hot và theo dõi mã quà tặng tự động.`;
    const telegramSchema = [
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/` },
          { "@type": "ListItem", "position": 2, "name": "Cộng Đồng Telegram", "item": `${origin}/telegram` }
        ]
      }
    ];
    replaceTitleAndMeta(title, description, '/telegram', '/og-image.jpg', telegramSchema);
  } else if (
    pathname === '/ma-hom-nay' ||
    pathname.startsWith('/ma-hom-nay/')
  ) {
    const todayVNFormatted = new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date());
    const title = `Mã Giftcode Hôm Nay ${todayVNFormatted} — Tổng Hợp Code Ngày Mới Nhất | ${brandName}`;
    const description = `Tổng hợp toàn bộ mã giftcode còn hạn phát hành và có hiệu lực hôm nay ${todayVNFormatted} của các tựa game hot tại Việt Nam. Cập nhật liên tục, kiểm tra thực tế, lấy mã nhanh trong ngày.`;
    const todaySchema = [
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/` },
          { "@type": "ListItem", "position": 2, "name": "Mã Hôm Nay", "item": `${origin}/ma-hom-nay` },
        ],
      },
    ];
    replaceTitleAndMeta(title, description, '/ma-hom-nay', '/og-image.jpg', todaySchema);
  } else if (
    pathname === '/giveaways' ||
    pathname.startsWith('/giveaways/') ||
    pathname === '/giveaway' ||
    pathname.startsWith('/giveaway/')
  ) {
    const urlObj = new URL(request.url);
    const rawGwId =
      pathname.replace(/^\/(?:giveaways|giveaway)\/?/i, '').split('/')[0].trim() ||
      urlObj.searchParams.get('gw') ||
      urlObj.searchParams.get('giveaway') ||
      urlObj.searchParams.get('event') ||
      urlObj.searchParams.get('id') ||
      urlObj.searchParams.get('game');

    let campaign: any = null;
    if (rawGwId) {
      const cleanGwId = decodeURIComponent(rawGwId).trim().toLowerCase();
      // 1. Thử lấy từ Cloudflare D1
      if (env.DB) {
        try {
          const stmt = env.DB.prepare("SELECT value FROM system_settings WHERE key = 'wcg_admin_giveaways_v4' LIMIT 1");
          const row: any = await stmt.first();
          if (row?.value) {
            const list = JSON.parse(row.value);
            if (Array.isArray(list)) {
              campaign = list.find((g: any) => g && (g.id?.toLowerCase() === cleanGwId || g.game_slug?.toLowerCase() === cleanGwId));
            }
          }
        } catch {}
      }

      // 2. Fallback sang danh sách tĩnh fallbackGiveawaysData
      if (!campaign && Array.isArray(fallbackGiveawaysData)) {
        campaign = (fallbackGiveawaysData as any[]).find(
          (g) => g && (g.id?.toLowerCase() === cleanGwId || g.game_slug?.toLowerCase() === cleanGwId)
        );
      }
    }

    if (campaign) {
      const gameName = campaign.game_name || 'Game Mobile';
      const gameSlug = campaign.game_slug || '';
      const title = `🎁 Nhận Code: ${campaign.title} - ${gameName} | ${brandName}`;
      const description = campaign.description
        ? `${campaign.description} Nhận mã quà tặng độc quyền ${gameName} miễn phí tại ${brandName}.`
        : `Nhận ngay ${campaign.title} cho tựa game ${gameName}. Số lượng có hạn, kiểm tra điều kiện tài khoản và nhận mã tức thì!`;

      // Thuật toán xác định ảnh đại diện chính xác 100% cho Giveaway
      let rawImage = campaign.cover_image_url || campaign.game_icon_url || '';
      if (!rawImage && gameSlug) {
        const matchedGame = (fallbackGamesData as any[]).find(
          (g) => g && (g.slug?.toLowerCase() === gameSlug.toLowerCase() || g.id?.toLowerCase() === gameSlug.toLowerCase())
        );
        if (matchedGame?.icon_url) {
          rawImage = matchedGame.icon_url;
        } else {
          rawImage = `/game_icons/${gameSlug}.jpg`;
        }
      }
      if (!rawImage) rawImage = '/og-image.jpg';
      const jpgImage = rawImage.replace(/\.webp$/i, '.jpg');
      const iconUrl = jpgImage.startsWith('http') ? jpgImage : `${origin}${jpgImage.startsWith('/') ? jpgImage : `/${jpgImage}`}`;

      const giveawaySchema = [
        {
          "@context": "https://schema.org",
          "@type": "Event",
          "name": `Săn Mã: ${campaign.title} - ${gameName}`,
          "description": description,
          "image": iconUrl,
          "startDate": campaign.start_time || "2026-01-01",
          "endDate": campaign.end_time || "2026-12-31",
          "eventStatus": "https://schema.org/EventScheduled",
          "eventAttendanceMode": "https://schema.org/OnlineEventAttendanceMode",
          "location": { "@type": "VirtualLocation", "url": `${origin}/giveaways/${campaign.id}` },
          "organizer": { "@type": "Organization", "name": brandName, "url": origin },
          "offers": { "@type": "Offer", "price": "0", "priceCurrency": "VND", "availability": "https://schema.org/InStock" }
        },
        {
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          "itemListElement": [
            { "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/` },
            { "@type": "ListItem", "position": 2, "name": "Đợt Phát Code", "item": `${origin}/giveaways` },
            { "@type": "ListItem", "position": 3, "name": gameName, "item": `${origin}/giveaways/${campaign.id}` }
          ]
        }
      ];

      replaceTitleAndMeta(title, description, `/giveaways/${campaign.id}`, iconUrl, giveawaySchema);
    } else {
      const title = `Sự Kiện Giveaway Nhận Giftcode Game Miễn Phí 2026 | ${brandName}`;
      const description = `Tham gia sự kiện giveaway nhận quà tân thủ, giftcode VIP độc quyền và thẻ game miễn phí mỗi ngày tại ${brandName}.`;
      const giveawayListSchema = [
        {
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          "itemListElement": [
            { "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/` },
            { "@type": "ListItem", "position": 2, "name": "Đợt Phát Code", "item": `${origin}/giveaways` }
          ]
        }
      ];
      replaceTitleAndMeta(title, description, '/giveaways', '/og-image.jpg', giveawayListSchema);
    }
  } else if (pathname === '/store' || pathname.startsWith('/store/') || pathname === '/vi/store' || pathname.startsWith('/vi/store/')) {
    const isViStoreRoute = pathname === '/vi/store' || pathname.startsWith('/vi/store/');
    const storePrefix = isViStoreRoute ? '/vi' : '';
    const gameSlugParam = (url.searchParams.get('game') || url.searchParams.get('g') || '').trim();
    const pkgIdParam = (url.searchParams.get('pkg') || url.searchParams.get('package') || url.searchParams.get('product') || url.searchParams.get('prod') || '').trim();

    let title = isViStoreRoute
      ? `Cửa Hàng Sản Phẩm Số & Giao Dịch Tự Động 24/7 | ${brandName}`
      : `Digital Marketplace & Instant 0s Delivery 24/7 | ${brandName}`;
    let description = isViStoreRoute
      ? 'Mua bán phần mềm, tài khoản số, giftcode và tiện ích số chính hãng. Giao dịch tự động 24/7 qua VietQR / SePay.'
      : 'Shop verified software, AI tools, license keys, gift cards, and digital services with 0s automated delivery on ' + brandName + '.';
    let canonical = `${storePrefix}/store`;
    let ogImage = '/og-image.jpg';

    if (env.DB && (pkgIdParam || gameSlugParam)) {
      try {
        let matchedPkg: any = null;
        if (pkgIdParam) {
          matchedPkg = await env.DB.prepare(
            'SELECT id, title, game_slug, game_name, current_price, original_price, discount_percent, stock_quantity, cover_image_url, game_icon_url FROM store_products WHERE id = ? LIMIT 1'
          ).bind(pkgIdParam).first<any>().catch(() => null);
        }

        if (matchedPkg) {
          const priceStr = matchedPkg.current_price ? `${Number(matchedPkg.current_price).toLocaleString(isViStoreRoute ? 'vi-VN' : 'en-US')} ${coreUnit}` : (isViStoreRoute ? 'Giá tốt' : 'Best Price');
          const gName = matchedPkg.game_name || '';
          title = `${matchedPkg.title} — ${priceStr} | ${gName} | ${brandName}`;
          description = isViStoreRoute
            ? `Mua ngay gói ${matchedPkg.title} ${gName} giá chỉ ${priceStr}${matchedPkg.discount_percent ? ` (giảm ${matchedPkg.discount_percent}%)` : ''}. Tình trạng: ${matchedPkg.stock_quantity > 0 ? 'Còn hàng' : 'Hết hàng'}. Nhận mã tự động 100% tại ${brandName}.`
            : `Buy ${matchedPkg.title} ${gName} for ${priceStr}${matchedPkg.discount_percent ? ` (${matchedPkg.discount_percent}% off)` : ''}. Status: ${matchedPkg.stock_quantity > 0 ? 'In Stock' : 'Out of Stock'}. Instant 0s delivery on ${brandName}.`;
          canonical = `${storePrefix}/store?game=${encodeURIComponent(gameSlugParam || matchedPkg.game_slug || '')}&pkg=${encodeURIComponent(matchedPkg.id)}`;
          ogImage = matchedPkg.game_icon_url || (matchedPkg.game_slug ? `/game_icons/${matchedPkg.game_slug}.webp` : '') || matchedPkg.cover_image_url || '/og-image.jpg';
        } else if (gameSlugParam) {
          const matchedGame = await env.DB.prepare(
            'SELECT slug, name, icon_url FROM games WHERE slug = ? OR id = ? LIMIT 1'
          ).bind(gameSlugParam, gameSlugParam).first<any>().catch(() => null);

          if (matchedGame) {
            title = isViStoreRoute
              ? `Gói Nạp & Code VIP ${matchedGame.name} | ${brandName}`
              : `Top-Up & VIP Codes ${matchedGame.name} | ${brandName}`;
            description = isViStoreRoute
              ? `Danh sách gói nạp, code VIP và mã quà tặng game ${matchedGame.name} chiết khấu tốt nhất. Nhận mã tự động 100% tại ${brandName}.`
              : `Best deals on top-up packages, VIP codes, and gift cards for ${matchedGame.name} with instant 0s delivery on ${brandName}.`;
            canonical = `${storePrefix}/store?game=${encodeURIComponent(matchedGame.slug)}`;
            ogImage = matchedGame.icon_url || `/game_icons/${matchedGame.slug}.webp` || '/og-image.jpg';
          }
        }
      } catch (e) {
        console.warn('[Edge Worker] Error resolving store package OG meta:', e);
      }
    }

    const storeSchema = [
      {
        "@context": "https://schema.org",
        "@type": "Store",
        "name": isViStoreRoute ? `Cửa Hàng - ${brandName}` : `Store - ${brandName}`,
        "description": isViStoreRoute
          ? "Cửa hàng giao dịch sản phẩm số và tiện ích tự động 24/7 qua SePay."
          : "Automated 24/7 digital goods and services marketplace.",
        "url": `${origin}${storePrefix}/store`,
        "priceRange": "10.000 VND - 500.000 VND",
        "paymentAccepted": isViStoreRoute ? "Chuyển khoản Ngân hàng (SePay), MoMo Direct" : "Bank Transfer (SePay), MoMo Direct",
        "currenciesAccepted": "VND"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": isViStoreRoute ? "Trang chủ" : "Home", "item": `${origin}${storePrefix || ''}/` },
          { "@type": "ListItem", "position": 2, "name": isViStoreRoute ? "Cửa Hàng" : "Store", "item": `${origin}${storePrefix}/store` }
        ]
      }
    ];
    replaceTitleAndMeta(title, description, canonical, ogImage, storeSchema);
  } else if (pathname === '/utilities' || pathname.startsWith('/utilities/')) {
    const title = `Digital Utilities & Licensed Services | ${brandName}`;
    const description = `Verified digital utilities, licensed accounts, and 24/7 automated services on ${brandName}.`;
    const utilSchema = [
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/` },
          { "@type": "ListItem", "position": 2, "name": "Utilities", "item": `${origin}/utilities` }
        ]
      }
    ];
    replaceTitleAndMeta(title, description, '/utilities', '/og-image.jpg', utilSchema);
  } else if (pathname.startsWith('/gian-hang/') || pathname.startsWith('/en/gian-hang/') || pathname.startsWith('/vi/gian-hang/')) {
    const isViStore = pathname.startsWith('/vi/');
    const isEnPrefixStore = pathname.startsWith('/en/');
    const rawStoreSlug = pathname
      .replace(/^\/(?:(?:en|vi)\/)?gian-hang\//i, '')
      .replace(/\/+$/, '')
      .trim()
      .toLowerCase();
    let storeRow: any = null;
    if (env.DB && rawStoreSlug) {
      try {
        storeRow = await env.DB.prepare(
          "SELECT name, description, avatar_url, cover_url FROM sellers WHERE slug = ? AND status IN ('TRIAL', 'ACTIVE') AND deleted_at IS NULL LIMIT 1"
        )
          .bind(rawStoreSlug)
          .first<any>();
      } catch {}
    }
    const storeDisplayName = storeRow?.name || rawStoreSlug || (isViStore ? 'Gian Hàng Đối Tác' : 'Official Partner Store');
    const title = isViStore
      ? `Gian Hàng ${storeDisplayName} Chính Hãng | ${brandName}`
      : `${storeDisplayName} - Official Store | ${brandName}`;
    const description =
      (storeRow?.description && String(storeRow.description).trim().slice(0, 160)) ||
      (isViStore
        ? `Mua sắm mã số & sản phẩm chính hãng tại Gian hàng ${storeDisplayName} trên ${brandName} — giao tự động 0s và bảo chứng người mua.`
        : `Shop verified digital keys & products from ${storeDisplayName} on ${brandName} with instant 0s delivery & digital code warranty.`);
    const ogImg =
      (storeRow?.cover_url && /^https?:\/\/|^\//.test(String(storeRow.cover_url)))
        ? String(storeRow.cover_url)
        : (storeRow?.avatar_url && /^https?:\/\/|^\//.test(String(storeRow.avatar_url)))
        ? String(storeRow.avatar_url)
        : '/og-image.jpg';
    const canonicalStorePath = isViStore
      ? `/vi/gian-hang/${rawStoreSlug}`
      : isEnPrefixStore
      ? `/en/gian-hang/${rawStoreSlug}`
      : `/gian-hang/${rawStoreSlug}`;
    replaceTitleAndMeta(title, description, canonicalStorePath, ogImg);
  } else if (pathname === '/vi/messages' || pathname === '/vi/messages/') {
    const title = `Tin Nhắn & Hỗ Trợ Trực Tiếp | ${brandName}`;
    const description = `Nhắn tin trực tiếp với Gian hàng và đội ngũ CSKH ngay trên sàn ${brandName}.`;
    replaceTitleAndMeta(title, description, '/vi/messages', '/og-image.jpg');
  } else if (pathname === '/en/messages' || pathname === '/en/messages/' || pathname === '/messages' || pathname === '/messages/') {
    const canonMsgPath = pathname.startsWith('/en/') ? '/en/messages' : '/messages';
    const title = `Messages & Live Support | ${brandName}`;
    const description = `Real-time buyer, store, and customer support messaging directly on ${brandName}.`;
    replaceTitleAndMeta(title, description, canonMsgPath, '/og-image.jpg');
  } else if (pathname === '/vi/dieu-khoan' || pathname === '/vi/dieu-khoan/' || pathname === '/vi/terms' || pathname === '/vi/terms/') {
    const title = `Điều Khoản Sử Dụng (22 Điều) | ${brandName}`;
    const description = `Điều Khoản Sử Dụng chính thức của ${brandName}: bảo chứng giữ tiền 48h/168h, Ví ${coreUnit}, Direct SePay/MoMo, Mua bán trực tiếp 0 ₫, Điểm Uy Tín, Cảnh báo Scam Risk, hàng hóa bị cấm và giải quyết tranh chấp.`;
    const termsViSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}/vi/dieu-khoan`,
        "inLanguage": "vi-VN"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` },
          { "@type": "ListItem", "position": 2, "name": "Điều Khoản Sử Dụng", "item": `${origin}/vi/dieu-khoan` }
        ]
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
          {
            "@type": "Question",
            "name": "Cơ chế bảo chứng giữ tiền (48 giờ / 168 giờ) hoạt động như thế nào?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": `Đơn hàng qua quỹ bảo chứng trên ${brandName} được tạm giữ an toàn 48 giờ mặc định cho hàng số và 168 giờ (7 ngày) cho hàng vật lý cho đến khi người mua xác nhận nhận hàng hoặc hết hạn không phát sinh tranh chấp.`
            }
          },
          {
            "@type": "Question",
            "name": "Khu vực Mua bán trực tiếp 0 ₫ phí sàn có giữ tiền hộ không?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Không. Khu vực Mua bán trực tiếp 0 ₫ thu 0 ₫ phí sàn và không giữ tiền hộ; hai bên tự thanh toán trực tiếp với cơ chế giữ món nguyên tử và xác nhận 2 chiều."
            }
          }
        ]
      }
    ];
    replaceTitleAndMeta(title, description, '/vi/dieu-khoan', '/og-image.jpg', termsViSchema);
  } else if (
    pathname === '/en/dieu-khoan' || pathname === '/en/dieu-khoan/' || pathname === '/en/terms' || pathname === '/en/terms/' ||
    pathname === '/dieu-khoan' || pathname === '/dieu-khoan/' || pathname === '/terms' || pathname === '/terms/'
  ) {
    const isEnPrefixedTerms = pathname.startsWith('/en/');
    const canonTermsPath = isEnPrefixedTerms ? '/en/dieu-khoan' : '/dieu-khoan';
    const homeTermsHref = isEnPrefixedTerms ? `${origin}/en/` : `${origin}/`;
    const title = `Terms of Service (22 Articles) | ${brandName}`;
    const description = `Official Terms of Service of ${brandName}: 48h/168h multi-tier escrow, ${coreUnit} Wallet, Direct SePay/MoMo, Zero-Fee Direct Peer Trading, Trust Score, Scam Risk, prohibited items & dispute resolution.`;
    const termsEnSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}${canonTermsPath}`,
        "inLanguage": "en-US"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": homeTermsHref },
          { "@type": "ListItem", "position": 2, "name": "Terms of Service", "item": `${origin}${canonTermsPath}` }
        ]
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
          {
            "@type": "Question",
            "name": "How does multi-tier escrow protection (48h / 168h) work?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": `Standard marketplace orders on ${brandName} hold funds for 48 hours by default for digital products and 168 hours (7 days) for physical goods until buyer confirmation or hold expiry without dispute.`
            }
          },
          {
            "@type": "Question",
            "name": "Does Zero-Fee Direct Peer Trading hold escrow funds?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "No. Zero-Fee Direct Peer Trading charges 0 VND platform fees and is strictly non-custodial; buyers and sellers settle directly off-platform with atomic item hold and two-way confirmation."
            }
          }
        ]
      }
    ];
    replaceTitleAndMeta(title, description, canonTermsPath, '/og-image.jpg', termsEnSchema);
  } else if (pathname === '/vi/san-pham-cam-ban' || pathname === '/vi/san-pham-cam-ban/' || pathname === '/vi/prohibited-items' || pathname === '/vi/prohibited-items/') {
    const title = `Sản Phẩm Cấm Bán & Hành Vi Nghiêm Cấm (Điều 09) | ${brandName}`;
    const description = `Danh mục hàng hóa, tài khoản, dữ liệu cá nhân, tài khoản ngân hàng, phần mềm độc hại, hàng giả và dịch vụ không phép bị cấm giao dịch trên ${brandName}.`;
    replaceTitleAndMeta(title, description, '/vi/dieu-khoan', '/og-image.jpg');
  } else if (
    pathname === '/en/san-pham-cam-ban' || pathname === '/en/san-pham-cam-ban/' || pathname === '/en/prohibited-items' || pathname === '/en/prohibited-items/' ||
    pathname === '/san-pham-cam-ban' || pathname === '/san-pham-cam-ban/' || pathname === '/prohibited-items' || pathname === '/prohibited-items/'
  ) {
    const canonProhPath = pathname.startsWith('/en/') ? '/en/dieu-khoan' : '/dieu-khoan';
    const title = `Prohibited Goods & Restricted Items (Article 09) | ${brandName}`;
    const description = `List of strictly prohibited goods, third-party accounts, personal data (PII), financial accounts, malware, counterfeits, and unlicensed services on ${brandName}.`;
    replaceTitleAndMeta(title, description, canonProhPath, '/og-image.jpg');
  } else if (pathname === '/vi/quy-dinh-nguoi-ban' || pathname === '/vi/quy-dinh-nguoi-ban/' || pathname === '/vi/rules' || pathname === '/vi/rules/') {
    const title = `Quy Định Người Bán & Nền Tảng (8 Mục) | ${brandName}`;
    const description = `Quy định chính thức cho Gian hàng trên ${brandName}: tồn kho thật, kho mã AUTO_VAULT AES-256-GCM, giao vận GHTK/GHN/Viettel Post, bảo chứng 48h/168h, Direct SePay/MoMo 0%, Điểm Uy Tín 75 và chế tài 4 cấp độ.`;
    const rulesViSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}/vi/quy-dinh-nguoi-ban`,
        "inLanguage": "vi-VN"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` },
          { "@type": "ListItem", "position": 2, "name": "Quy Định Người Bán", "item": `${origin}/vi/quy-dinh-nguoi-ban` }
        ]
      }
    ];
    replaceTitleAndMeta(title, description, '/vi/quy-dinh-nguoi-ban', '/og-image.jpg', rulesViSchema);
  } else if (
    pathname === '/en/quy-dinh-nguoi-ban' || pathname === '/en/quy-dinh-nguoi-ban/' || pathname === '/en/rules' || pathname === '/en/rules/' ||
    pathname === '/quy-dinh-nguoi-ban' || pathname === '/quy-dinh-nguoi-ban/' || pathname === '/rules' || pathname === '/rules/'
  ) {
    const isEnPrefixedRules = pathname.startsWith('/en/');
    const canonRulesPath = isEnPrefixedRules ? '/en/quy-dinh-nguoi-ban' : '/quy-dinh-nguoi-ban';
    const title = `Seller & Platform Rules (8 Sections) | ${brandName}`;
    const description = `Official Seller Rules on ${brandName}: real inventory standards, AES-256-GCM AUTO_VAULT, GHTK/GHN/Viettel Post fulfillment, 48h/168h escrow, Direct SePay/MoMo 0%, Trust Score 75 & 4-level sanctions.`;
    const rulesEnSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}${canonRulesPath}`,
        "inLanguage": "en-US"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPrefixedRules ? '/en/' : '/'}` },
          { "@type": "ListItem", "position": 2, "name": "Seller Rules", "item": `${origin}${canonRulesPath}` }
        ]
      }
    ];
    replaceTitleAndMeta(title, description, canonRulesPath, '/og-image.jpg', rulesEnSchema);
  } else if (
    pathname === '/vi/ho-tro' || pathname === '/vi/ho-tro/' ||
    pathname === '/vi/ho-tro-truc-tuyen' || pathname === '/vi/ho-tro-truc-tuyen/' ||
    pathname === '/vi/support' || pathname === '/vi/support/' ||
    pathname === '/vi/online-support' || pathname === '/vi/online-support/' ||
    pathname === '/vi/trung-tam-ho-tro' || pathname === '/vi/trung-tam-ho-tro/'
  ) {
    const title = `Trung Tâm Hỗ Trợ & Câu Hỏi Thường Gặp | ${brandName}`;
    const description = `Trung Tâm Hỗ Trợ 24/7 và kho câu hỏi thường gặp của ${brandName}: Tủ Mã 0s, bảo chứng 48h/168h, vận đơn GHTK/GHN/Viettel Post, Ví ${coreUnit}, Direct SePay/MoMo và Chat CSKH trực tiếp.`;
    const supportViSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}/vi/ho-tro`,
        "inLanguage": "vi-VN"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` },
          { "@type": "ListItem", "position": 2, "name": "Trung Tâm Hỗ Trợ", "item": `${origin}/vi/ho-tro` }
        ]
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
          {
            "@type": "Question",
            "name": "Tôi nhận mã thẻ hoặc tài khoản số đã mua ở đâu?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Sản phẩm số giao tự động (AUTO_VAULT) được giải mã và giao tức thì 0 giây vào mục Tủ Mã / Đơn hàng ngay sau khi thanh toán."
            }
          },
          {
            "@type": "Question",
            "name": "Thời hạn bảo chứng 48 giờ và 168 giờ được tính từ lúc nào?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Mốc 48 giờ tính từ lúc giao mã vào Tủ Mã đối với hàng số, và mốc 168 giờ (7 ngày) tính từ khi đơn vị vận chuyển giao thành công đối với hàng vật lý."
            }
          }
        ]
      }
    ];
    replaceTitleAndMeta(title, description, '/vi/ho-tro', '/og-image.jpg', supportViSchema);
  } else if (
    pathname === '/en/ho-tro' || pathname === '/en/ho-tro/' ||
    pathname === '/en/ho-tro-truc-tuyen' || pathname === '/en/ho-tro-truc-tuyen/' ||
    pathname === '/en/support' || pathname === '/en/support/' ||
    pathname === '/en/online-support' || pathname === '/en/online-support/' ||
    pathname === '/en/trung-tam-ho-tro' || pathname === '/en/trung-tam-ho-tro/' ||
    pathname === '/ho-tro' || pathname === '/ho-tro/' ||
    pathname === '/ho-tro-truc-tuyen' || pathname === '/ho-tro-truc-tuyen/' ||
    pathname === '/support' || pathname === '/support/' ||
    pathname === '/online-support' || pathname === '/online-support/' ||
    pathname === '/trung-tam-ho-tro' || pathname === '/trung-tam-ho-tro/'
  ) {
    const isEnPrefixedSupport = pathname.startsWith('/en/');
    const canonSupportPath = isEnPrefixedSupport ? '/en/ho-tro' : '/ho-tro';
    const title = `Support Center & FAQ | ${brandName}`;
    const description = `24/7 Support Center and searchable FAQ for buyers and sellers on ${brandName}: 0s Code Vault, 48h/168h escrow, GHTK/GHN/Viettel Post shipping, ${coreUnit} Wallet, SePay/MoMo, and live support chat.`;
    const supportEnSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}${canonSupportPath}`,
        "inLanguage": "en-US"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPrefixedSupport ? '/en/' : '/'}` },
          { "@type": "ListItem", "position": 2, "name": "Support Center", "item": `${origin}${canonSupportPath}` }
        ]
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
          {
            "@type": "Question",
            "name": "Where do I receive purchased digital codes or accounts?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Automated digital items (AUTO_VAULT) decrypt and appear instantly inside My Code Vault / Orders right after payment."
            }
          },
          {
            "@type": "Question",
            "name": "When do the 48-hour digital and 168-hour physical escrow holds start?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "The 48-hour hold starts on digital Vault delivery and the 168-hour hold starts once the courier marks the physical parcel delivered."
            }
          }
        ]
      }
    ];
    replaceTitleAndMeta(title, description, canonSupportPath, '/og-image.jpg', supportEnSchema);
  } else if (pathname === '/vi/bao-mat' || pathname === '/vi/bao-mat/' || pathname === '/vi/privacy' || pathname === '/vi/privacy/') {
    const title = `Chính Sách Bảo Mật & An Toàn Thông Tin (9 Mục) | ${brandName}`;
    const description = `Chính sách bảo mật dữ liệu cá nhân theo NĐ 13/2023 & Luật BVDLCN 2025 của ${brandName}: băm mật khẩu kèm Pepper máy chủ, kho mã AES-256-GCM, Scam Risk SHA-256 và khóa API chỉ lưu mã băm trên Cloudflare Edge.`;
    const privacyViSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}/vi/bao-mat`,
        "inLanguage": "vi-VN"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` },
          { "@type": "ListItem", "position": 2, "name": "Chính Sách Bảo Mật", "item": `${origin}/vi/bao-mat` }
        ]
      }
    ];
    replaceTitleAndMeta(title, description, '/vi/bao-mat', '/og-image.jpg', privacyViSchema);
  } else if (
    pathname === '/en/bao-mat' || pathname === '/en/bao-mat/' || pathname === '/en/privacy' || pathname === '/en/privacy/' ||
    pathname === '/bao-mat' || pathname === '/bao-mat/' || pathname === '/privacy' || pathname === '/privacy/'
  ) {
    const isEnPrefixedPrivacy = pathname.startsWith('/en/');
    const canonPrivacyPath = isEnPrefixedPrivacy ? '/en/bao-mat' : '/bao-mat';
    const title = `Privacy Policy & Data Security (9 Sections) | ${brandName}`;
    const description = `Privacy Policy of ${brandName} under Decree 13/2023/ND-CP & PDPL 2025: server-side peppered passwords, AES-256-GCM AUTO_VAULT, SHA-256+Pepper Scam Risk, and hash-only API keys on Cloudflare Edge.`;
    const privacyEnSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}${canonPrivacyPath}`,
        "inLanguage": "en-US"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPrefixedPrivacy ? '/en/' : '/'}` },
          { "@type": "ListItem", "position": 2, "name": "Privacy Policy", "item": `${origin}${canonPrivacyPath}` }
        ]
      }
    ];
    replaceTitleAndMeta(title, description, canonPrivacyPath, '/og-image.jpg', privacyEnSchema);
  } else if (
    pathname === '/vi/chinh-sach-gia' || pathname === '/vi/chinh-sach-gia/' ||
    pathname === '/vi/pricing-policy' || pathname === '/vi/pricing-policy/'
  ) {
    const title = `Chính Sách Giá & Biểu Phí Minh Bạch | ${brandName}`;
    const description = `Chính sách niêm yết giá VNĐ và Ví ${coreUnit} (1 ${coreUnit} = 1 VNĐ), voucher 2 tầng, cước vận chuyển GHTK/GHN/Viettel Post và biểu phí người bán tại ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}/vi/chinh-sach-gia`, "inLanguage": "vi-VN" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` }, { "@type": "ListItem", "position": 2, "name": "Chính Sách Giá", "item": `${origin}/vi/chinh-sach-gia` }] }
    ];
    replaceTitleAndMeta(title, description, '/vi/chinh-sach-gia', '/og-image.jpg', schema);
  } else if (
    pathname === '/en/chinh-sach-gia' || pathname === '/en/chinh-sach-gia/' ||
    pathname === '/en/pricing-policy' || pathname === '/en/pricing-policy/' ||
    pathname === '/chinh-sach-gia' || pathname === '/chinh-sach-gia/' ||
    pathname === '/pricing-policy' || pathname === '/pricing-policy/'
  ) {
    const isEnPref = pathname.startsWith('/en/');
    const canonPath = isEnPref ? '/en/chinh-sach-gia' : '/chinh-sach-gia';
    const title = `Pricing & Fee Schedule Policy | ${brandName}`;
    const description = `Transparent VND & ${coreUnit} Wallet (1 ${coreUnit} = 1 VND) pricing, two-tier Shopee-style vouchers, shipping fees, and seller fee structure on ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}${canonPath}`, "inLanguage": "en-US" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPref ? '/en/' : '/'}` }, { "@type": "ListItem", "position": 2, "name": "Pricing Policy", "item": `${origin}${canonPath}` }] }
    ];
    replaceTitleAndMeta(title, description, canonPath, '/og-image.jpg', schema);
  } else if (
    pathname === '/vi/chinh-sach-thanh-toan' || pathname === '/vi/chinh-sach-thanh-toan/' ||
    pathname === '/vi/payment-policy' || pathname === '/vi/payment-policy/'
  ) {
    const title = `Chính Sách Thanh Toán & An Toàn Giao Dịch | ${brandName}`;
    const description = `Hướng dẫn các phương thức thanh toán trên ${brandName}: Ví ${coreUnit}, VietQR / SePay đối soát tức thì, MoMo Direct và cơ chế bảo chứng 48h/168h (COD đang mở lộ trình).`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}/vi/chinh-sach-thanh-toan`, "inLanguage": "vi-VN" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` }, { "@type": "ListItem", "position": 2, "name": "Chính Sách Thanh Toán", "item": `${origin}/vi/chinh-sach-thanh-toan` }] }
    ];
    replaceTitleAndMeta(title, description, '/vi/chinh-sach-thanh-toan', '/og-image.jpg', schema);
  } else if (
    pathname === '/en/chinh-sach-thanh-toan' || pathname === '/en/chinh-sach-thanh-toan/' ||
    pathname === '/en/payment-policy' || pathname === '/en/payment-policy/' ||
    pathname === '/chinh-sach-thanh-toan' || pathname === '/chinh-sach-thanh-toan/' ||
    pathname === '/payment-policy' || pathname === '/payment-policy/'
  ) {
    const isEnPref = pathname.startsWith('/en/');
    const canonPath = isEnPref ? '/en/chinh-sach-thanh-toan' : '/chinh-sach-thanh-toan';
    const title = `Payment & Transaction Security Policy | ${brandName}`;
    const description = `Official payment methods on ${brandName}: ${coreUnit} Wallet, VietQR / SePay instant bank transfer, MoMo Direct, and 48h/168h escrow safety (COD coming soon).`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}${canonPath}`, "inLanguage": "en-US" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPref ? '/en/' : '/'}` }, { "@type": "ListItem", "position": 2, "name": "Payment Policy", "item": `${origin}${canonPath}` }] }
    ];
    replaceTitleAndMeta(title, description, canonPath, '/og-image.jpg', schema);
  } else if (
    pathname === '/vi/chinh-sach-cung-cap-hoan-tien' || pathname === '/vi/chinh-sach-cung-cap-hoan-tien/' ||
    pathname === '/vi/delivery-refund-policy' || pathname === '/vi/delivery-refund-policy/'
  ) {
    const title = `Chính Sách Cung Cấp, Giao Nhận & Hoàn Tiền | ${brandName}`;
    const description = `Quy trình giao mã số tự động 0 giây (AUTO_VAULT), vận chuyển hàng vật lý GHTK/GHN/Viettel Post, bảo chứng 48h/168h và điều kiện hoàn tiền tại ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}/vi/chinh-sach-cung-cap-hoan-tien`, "inLanguage": "vi-VN" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` }, { "@type": "ListItem", "position": 2, "name": "Cung Cấp & Hoàn Tiền", "item": `${origin}/vi/chinh-sach-cung-cap-hoan-tien` }] }
    ];
    replaceTitleAndMeta(title, description, '/vi/chinh-sach-cung-cap-hoan-tien', '/og-image.jpg', schema);
  } else if (
    pathname === '/en/chinh-sach-cung-cap-hoan-tien' || pathname === '/en/chinh-sach-cung-cap-hoan-tien/' ||
    pathname === '/en/delivery-refund-policy' || pathname === '/en/delivery-refund-policy/' ||
    pathname === '/chinh-sach-cung-cap-hoan-tien' || pathname === '/chinh-sach-cung-cap-hoan-tien/' ||
    pathname === '/delivery-refund-policy' || pathname === '/delivery-refund-policy/'
  ) {
    const isEnPref = pathname.startsWith('/en/');
    const canonPath = isEnPref ? '/en/chinh-sach-cung-cap-hoan-tien' : '/chinh-sach-cung-cap-hoan-tien';
    const title = `Fulfillment, Delivery & Refund Policy | ${brandName}`;
    const description = `Instant 0s AUTO_VAULT digital delivery, GHTK/GHN/Viettel Post physical shipping, 48h/168h escrow windows, and transparent refund conditions on ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}${canonPath}`, "inLanguage": "en-US" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPref ? '/en/' : '/'}` }, { "@type": "ListItem", "position": 2, "name": "Delivery & Refund Policy", "item": `${origin}${canonPath}` }] }
    ];
    replaceTitleAndMeta(title, description, canonPath, '/og-image.jpg', schema);
  } else if (
    pathname === '/vi/chinh-sach-khieu-nai' || pathname === '/vi/chinh-sach-khieu-nai/' ||
    pathname === '/vi/complaint-policy' || pathname === '/vi/complaint-policy/'
  ) {
    const title = `Chính Sách Giải Quyết Khiếu Nại & Tranh Chấp | ${brandName}`;
    const description = `Quy trình 4 bước tiếp nhận, đóng băng bảo chứng, đối chất bằng chứng và xử lý khiếu nại công bằng giữa người mua và người bán tại ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}/vi/chinh-sach-khieu-nai`, "inLanguage": "vi-VN" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` }, { "@type": "ListItem", "position": 2, "name": "Giải Quyết Khiếu Nại", "item": `${origin}/vi/chinh-sach-khieu-nai` }] }
    ];
    replaceTitleAndMeta(title, description, '/vi/chinh-sach-khieu-nai', '/og-image.jpg', schema);
  } else if (
    pathname === '/en/chinh-sach-khieu-nai' || pathname === '/en/chinh-sach-khieu-nai/' ||
    pathname === '/en/complaint-policy' || pathname === '/en/complaint-policy/' ||
    pathname === '/chinh-sach-khieu-nai' || pathname === '/chinh-sach-khieu-nai/' ||
    pathname === '/complaint-policy' || pathname === '/complaint-policy/'
  ) {
    const isEnPref = pathname.startsWith('/en/');
    const canonPath = isEnPref ? '/en/chinh-sach-khieu-nai' : '/chinh-sach-khieu-nai';
    const title = `Complaint & Dispute Resolution Policy | ${brandName}`;
    const description = `Step-by-step complaint reception, 24h SLA response, evidence review, escrow freeze, and impartial dispute mediation process on ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}${canonPath}`, "inLanguage": "en-US" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPref ? '/en/' : '/'}` }, { "@type": "ListItem", "position": 2, "name": "Complaint Policy", "item": `${origin}${canonPath}` }] }
    ];
    replaceTitleAndMeta(title, description, canonPath, '/og-image.jpg', schema);
  } else if (
    pathname === '/vi/dieu-kien-han-che-cung-cap' || pathname === '/vi/dieu-kien-han-che-cung-cap/' ||
    pathname === '/vi/service-restrictions' || pathname === '/vi/service-restrictions/'
  ) {
    const title = `Điều Kiện & Hạn Chế Cung Cấp Dịch Vụ, Hàng Hóa | ${brandName}`;
    const description = `Phạm vi địa lý giao nhận, giới hạn định mức, điều kiện độ tuổi, danh mục hàng hóa hạn chế/cấm kinh doanh và bất khả kháng tại ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}/vi/dieu-kien-han-che-cung-cap`, "inLanguage": "vi-VN" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` }, { "@type": "ListItem", "position": 2, "name": "Điều Kiện Hạn Chế Cung Cấp", "item": `${origin}/vi/dieu-kien-han-che-cung-cap` }] }
    ];
    replaceTitleAndMeta(title, description, '/vi/dieu-kien-han-che-cung-cap', '/og-image.jpg', schema);
  } else if (
    pathname === '/en/dieu-kien-han-che-cung-cap' || pathname === '/en/dieu-kien-han-che-cung-cap/' ||
    pathname === '/en/service-restrictions' || pathname === '/en/service-restrictions/' ||
    pathname === '/dieu-kien-han-che-cung-cap' || pathname === '/dieu-kien-han-che-cung-cap/' ||
    pathname === '/service-restrictions' || pathname === '/service-restrictions/'
  ) {
    const isEnPref = pathname.startsWith('/en/');
    const canonPath = isEnPref ? '/en/dieu-kien-han-che-cung-cap' : '/dieu-kien-han-che-cung-cap';
    const title = `Conditions & Limitations on Supply of Goods & Services | ${brandName}`;
    const description = `Geographic coverage, service hours, purchase limits, prohibited categories, age requirements, and force majeure conditions on ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}${canonPath}`, "inLanguage": "en-US" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPref ? '/en/' : '/'}` }, { "@type": "ListItem", "position": 2, "name": "Supply Conditions & Limitations", "item": `${origin}${canonPath}` }] }
    ];
    replaceTitleAndMeta(title, description, canonPath, '/og-image.jpg', schema);
  } else if (
    pathname === '/vi/quang-cao' || pathname === '/vi/quang-cao/' ||
    pathname === '/vi/ads' || pathname === '/vi/ads/'
  ) {
    const title = `Cổng Quảng Cáo Slot Tài Trợ & Đấu Giá Vị Trí Nổi Bật | ${brandName}`;
    const description = `Đặt mua Gói Ngày hoặc Đấu Giá Phiên Ngày lên Top Flash Sale, Kệ Ngành Hàng/Tìm Kiếm và Dải Gian Hàng Nổi Bật trên ${brandName} — tự phục vụ 24/7 bằng Ví ${coreUnit}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}/vi/quang-cao`, "inLanguage": "vi-VN" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` }, { "@type": "ListItem", "position": 2, "name": "Quảng Cáo Slot Tài Trợ", "item": `${origin}/vi/quang-cao` }] }
    ];
    replaceTitleAndMeta(title, description, '/vi/quang-cao', '/og-image.jpg', schema);
  } else if (
    pathname === '/en/ads' || pathname === '/en/ads/' ||
    pathname === '/en/quang-cao' || pathname === '/en/quang-cao/' ||
    pathname === '/quang-cao' || pathname === '/quang-cao/' ||
    pathname === '/ads' || pathname === '/ads/'
  ) {
    const isEnPref = pathname.startsWith('/en/');
    const canonPath = isEnPref ? '/en/ads' : (pathname.startsWith('/quang-cao') ? '/quang-cao' : '/ads');
    const title = `Sponsored Slots & Daily Auction Portal | ${brandName}`;
    const description = `Self-serve Sponsored Slots & Daily Auction for verified external partners and stores on ${brandName}: Flash Sale Top, Category & Search Top, and Featured Stores Strip.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}${canonPath}`, "inLanguage": "en-US" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPref ? '/en/' : '/'}` }, { "@type": "ListItem", "position": 2, "name": "Sponsored Ads Portal", "item": `${origin}${canonPath}` }] }
    ];
    replaceTitleAndMeta(title, description, canonPath, '/og-image.jpg', schema);
  } else if (/^\/(?:(vi|en|zh|lo|th|ru)\/)?san-gia\/?$/i.test(pathname)) {
    const dhMatch = /^\/(?:(vi|en|zh|lo|th|ru)\/)?san-gia\/?$/i.exec(pathname);
    const dhLang = (dhMatch?.[1] || 'en').toLowerCase();
    const canonicalDhPath = dhMatch?.[1] ? `/${dhLang}/san-gia` : '/san-gia';
    const homeHref = dhMatch?.[1] ? `${origin}/${dhLang}/` : `${origin}/`;
    const DEAL_HUNTER_SSR_COPY: Record<
      string,
      { title: string; description: string; homeName: string; crumbName: string }
    > = {
      vi: {
        title: `Săn Giá Rẻ Shopee & TikTok Shop — Hoàn ${coreUnit} & So Giá Đa Sàn | ${brandName}`,
        description: `Dán link sản phẩm Shopee hoặc TikTok Shop để so sánh giá thực trả rẻ nhất, tự động khớp mã giảm giá ẩn, link Video/Live và nhận hoàn ${coreUnit} minh bạch trên ${brandName}.`,
        homeName: 'Trang chủ',
        crumbName: 'Săn Giá Shopee & TikTok',
      },
      en: {
        title: `Shopee & TikTok Shop Deal Hunter — ${coreUnit} Cashback & Price Compare | ${brandName}`,
        description: `Paste any Shopee or TikTok Shop product link to find the lowest net effective price, unlock hidden vouchers, Video/Live deals, and earn ${coreUnit} cashback on ${brandName}.`,
        homeName: 'Home',
        crumbName: 'Shopee & TikTok Deal Hunter',
      },
      zh: {
        title: `Shopee 与 TikTok Shop 智能比价猎手 — 返还 ${coreUnit} 与跨平台比价 | ${brandName}`,
        description: `粘贴任意 Shopee 或 TikTok Shop 商品链接，在 ${brandName} 对比最低实付价、自动匹配隐藏优惠券、短视频/直播专享价并获得透明 ${coreUnit} 返利。`,
        homeName: '首页',
        crumbName: 'Shopee 与 TikTok 比价猎手',
      },
      lo: {
        title: `ລ່າລາຄາຖືກ Shopee & TikTok Shop — ຮັບເງິນຄືນ ${coreUnit} ແລະ ທຽບລາຄາ | ${brandName}`,
        description: `ວາງລິ້ງສິນຄ້າ Shopee ຫຼື TikTok Shop ເພື່ອປຽບທຽບລາຄາຈ່າຍຈິງທີ່ຖືກທີ່ສຸດ, ຈັບຄູ່ລະຫັດສ່ວນຫຼຸດລັບ, ລິ້ງວິດີໂອ/ໄລຟ໌ສົດ ແລະ ຮັບເງິນຄືນ ${coreUnit} ເທິງ ${brandName}.`,
        homeName: 'ໜ້າຫຼັກ',
        crumbName: 'ລ່າລາຄາຖືກ Shopee & TikTok',
      },
      th: {
        title: `ล่าดีลราคาถูก Shopee & TikTok Shop — รับเงินคืน ${coreUnit} และเทียบราคา | ${brandName}`,
        description: `วางลิงก์สินค้า Shopee หรือ TikTok Shop เพื่อเปรียบเทียบราคาจ่ายจริงที่ถูกที่สุด จับคู่โค้ดส่วนลดลับ ดีลวิดีโอ/ไลฟ์สด และรับเงินคืน ${coreUnit} บน ${brandName}`,
        homeName: 'หน้าแรก',
        crumbName: 'ล่าดีลราคาถูก Shopee & TikTok',
      },
      ru: {
        title: `Охотник за скидками Shopee и TikTok Shop — кешбэк в ${coreUnit} и сравнение цен | ${brandName}`,
        description: `Вставьте ссылку на товар из Shopee или TikTok Shop на ${brandName}, чтобы найти минимальную итоговую цену, подобрать скрытые промокоды, скидки из видео/эфиров и получить кешбэк в ${coreUnit}.`,
        homeName: 'Главная',
        crumbName: 'Сравнение цен Shopee и TikTok',
      },
    };
    const dhMeta = DEAL_HUNTER_SSR_COPY[dhLang] || DEAL_HUNTER_SSR_COPY.en;
    const dhSchema = [
      {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: dhMeta.title,
        description: dhMeta.description,
        url: `${origin}${canonicalDhPath}`,
        inLanguage: targetBcp47,
      },
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: dhMeta.homeName, item: homeHref },
          { '@type': 'ListItem', position: 2, name: dhMeta.crumbName, item: `${origin}${canonicalDhPath}` },
        ],
      },
    ];
    replaceTitleAndMeta(dhMeta.title, dhMeta.description, canonicalDhPath, '/og-image.jpg', dhSchema);
  } else if (pathname === '/vi/seller' || pathname.startsWith('/vi/seller/')) {
    const title = `Kênh Người Bán & Quản Lý Gian Hàng | ${brand.sellerPortalName}`;
    const description = `Quản trị gian hàng số, sản phẩm, kho mã tự động và doanh thu trực tiếp trên ${brandName}.`;
    replaceTitleAndMeta(title, description, '/vi/seller', '/og-image.jpg');
  } else if (
    pathname === '/en/seller' || pathname.startsWith('/en/seller/') ||
    pathname === '/seller' || pathname.startsWith('/seller/')
  ) {
    const canonSellerPath = pathname.startsWith('/en/') ? '/en/seller' : '/seller';
    const title = `Seller Portal & Store Management | ${brand.sellerPortalName}`;
    const description = `Manage your digital storefront, license keys, instant code vault, and direct payouts on ${brandName}.`;
    replaceTitleAndMeta(title, description, canonSellerPath, '/og-image.jpg');
  } else if (pathname === '/vi/news' || pathname.startsWith('/vi/news/')) {
    const title = `Tin Tức Sản Phẩm Số & Sự Kiện Ưu Đãi Mới Nhất 2026 | ${brandName}`;
    const description = `Cập nhật tin tức sản phẩm số, phần mềm AI, giftcode và sự kiện ưu đãi mới nhất tại ${brandName}.`;
    replaceTitleAndMeta(title, description, pathname.replace(/\/$/, '') || '/vi/news', '/og-image.jpg');
  } else if (pathname === '/en/news' || pathname.startsWith('/en/news/')) {
    const title = `Digital Goods News & Giftcode Events | ${brandName}`;
    const description = `Latest digital marketplace news, software launches, reward events, and verified giftcodes updated daily on ${brandName}.`;
    replaceTitleAndMeta(title, description, pathname.replace(/\/$/, '') || '/en/news', '/og-image.jpg');
  } else if (pathname === '/en/store' || pathname.startsWith('/en/store/')) {
    const title = `Digital Marketplace & Instant 0s Delivery | ${brandName}`;
    const description = `Shop software, AI tools, license keys, and gift cards with instant 0s automated delivery on ${brandName}.`;
    replaceTitleAndMeta(title, description, '/en/store', '/og-image.jpg');
  } else if (pathname.startsWith('/en/') && pathname !== '/en/' && pathname !== '/en/seller' && !pathname.startsWith('/en/seller/')) {
    const title = `${brandName} - ${brand.taglineEn}`;
    const description = `${brandName} — ${brand.taglineEn}. Official digital goods marketplace, instant 0s delivery & direct SePay/MoMo checkout.`;
    replaceTitleAndMeta(title, description, pathname.replace(/\/$/, '') || '/en/', '/og-image.jpg');
  } else if (pathname === '/en' || pathname === '/en/') {
    const title = `${brandName} - ${brand.taglineEn}`;
    const description = `${brandName} — ${brand.taglineEn}. Verified digital marketplace, software, keys, e-vouchers & instant 0s automated delivery.`;
    const enHomeSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        "@id": `${origin}/en/#website`,
        "url": `${origin}/en/`,
        "name": brandName,
        "description": brand.taglineEn,
        "inLanguage": "en-US"
      },
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        "@id": `${origin}/#organization`,
        "name": brandName,
        "url": `${origin}/en/`,
        "logo": {
          "@type": "ImageObject",
          "url": brand.logoUrl?.startsWith('http') ? brand.logoUrl : `${origin}${brand.logoUrl?.startsWith('/') ? brand.logoUrl : '/logo.webp'}`,
          "width": 512,
          "height": 512
        }
      }
    ];
    replaceTitleAndMeta(title, description, '/en/', '/og-image.jpg', enHomeSchema);
  } else if (isViPath && pathname !== '/vi' && pathname !== '/vi/') {
    const title = `${brandName} - ${brand.taglineVi}`;
    const description = `${brandName} — ${brand.taglineVi}. Mua sắm sản phẩm số, phần mềm AI, key bản quyền và nhận mã tự động 0 giây.`;
    replaceTitleAndMeta(title, description, pathname.replace(/\/$/, '') || '/vi/', '/og-image.jpg');
  } else if (pathname === '/vi' || pathname === '/vi/') {
    const title = `${brandName} - ${brand.taglineVi}`;
    const description = `${brandName} — ${brand.taglineVi}. Sàn sản phẩm số chính hãng, phần mềm AI, tài khoản & key bản quyền, giao mã tự động 0s.`;
    const viHomeSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        "@id": `${origin}/vi/#website`,
        "url": `${origin}/vi/`,
        "name": brandName,
        "description": brand.taglineVi,
        "potentialAction": {
          "@type": "SearchAction",
          "target": {
            "@type": "EntryPoint",
            "urlTemplate": `${origin}/vi/?search={search_term_string}`
          },
          "query-input": "required name=search_term_string"
        },
        "inLanguage": "vi-VN"
      },
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        "@id": `${origin}/#organization`,
        "name": brandName,
        "url": `${origin}/vi/`,
        "logo": {
          "@type": "ImageObject",
          "url": brand.logoUrl?.startsWith('http') ? brand.logoUrl : `${origin}${brand.logoUrl?.startsWith('/') ? brand.logoUrl : '/logo.webp'}`,
          "width": 512,
          "height": 512
        },
        "sameAs": [
          ...(brand.telegramUrl ? [brand.telegramUrl] : []),
          "https://zalo.me/g/qdtlmj2tebfa0baraedg",
          ...(brand.zaloUrl ? [brand.zaloUrl] : [])
        ],
        "contactPoint": {
          "@type": "ContactPoint",
          "telephone": brand.supportHotline || "+84-386-767-888",
          "contactType": "customer service",
          "availableLanguage": ["English", "Chinese", "Thai", "Vietnamese", "Lao", "Russian"]
        }
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` },
          { "@type": "ListItem", "position": 2, "name": shortName, "item": `${origin}/vi/` }
        ]
      }
    ];
    replaceTitleAndMeta(title, description, '/vi/', '/og-image.jpg', viHomeSchema);
  } else if (isNonViPath && !isEnglishPath) {
    const isLangRoot = pathname.toLowerCase() === `/${targetHtmlLang}` || pathname.toLowerCase() === `/${targetHtmlLang}/`;
    const canonicalForLang = isLangRoot
      ? `/${targetHtmlLang}/`
      : (pathname.replace(/\/$/, '') || `/${targetHtmlLang}/`);
    // Per-locale tagline & meta description for zh/lo/th/ru (brand name & Core wallet unit interpolated; never fall back to taglineEn)
    const EXTRA_LANG_SEO_COPY: Record<string, { tagline: string; description: string }> = {
      zh: {
        tagline: '官方多行业电子商务平台',
        description: `${brandName} — 官方多行业电子商务平台。正品多品类购物、数字服务，支持 VietQR 0 秒即时付款及 ${coreUnit} 钱包结算。`,
      },
      lo: {
        tagline: 'ຕະຫຼາດອີຄອມເມີຊຫຼາຍອຸດສາຫະກຳຢ່າງເປັນທາງການ',
        description: `${brandName} — ຕະຫຼາດອີຄອມເມີຊຫຼາຍອຸດສາຫະກຳຢ່າງເປັນທາງການ. ຊື້ສິນຄ້າຫຼາຍໝວດໝູ່, ບໍລິການດິຈິຕອນ, ຊຳລະເງິນທັນທີ 0 ວິນາທີຜ່ານ VietQR ແລະ ກະເປົາເງິນ ${coreUnit}.`,
      },
      th: {
        tagline: 'ตลาดอีคอมเมิร์ซหลากหลายอุตสาหกรรมอย่างเป็นทางการ',
        description: `${brandName} — ตลาดอีคอมเมิร์ซหลากหลายอุตสาหกรรมอย่างเป็นทางการ ช้อปสินค้าหลากหลายหมวดหมู่ บริการดิจิทัล ชำระเงินทันที 0 วินาทีผ่าน VietQR และกระเป๋าเงิน ${coreUnit}`,
      },
      ru: {
        tagline: 'Официальный многоотраслевой маркетплейс',
        description: `${brandName} — официальный многоотраслевой маркетплейс. Покупки в разных категориях, цифровые услуги, мгновенная оплата за 0 с через VietQR и кошелёк ${coreUnit}.`,
      },
    };
    const extraLangSeo = EXTRA_LANG_SEO_COPY[targetHtmlLang] || {
      tagline: brand.taglineEn,
      description: `${brandName} — ${brand.taglineEn}. Official multi-industry shopping, digital services, instant 0s VietQR & ${coreUnit} wallet checkout.`,
    };
    const title = `${brandName} - ${extraLangSeo.tagline}`;
    const description = extraLangSeo.description;
    const extraLangHomeSchema = isLangRoot
      ? [
          {
            "@context": "https://schema.org",
            "@type": "WebSite",
            "@id": `${origin}/${targetHtmlLang}/#website`,
            "url": `${origin}/${targetHtmlLang}/`,
            "name": brandName,
            "description": extraLangSeo.tagline,
            "inLanguage": targetBcp47
          },
          {
            "@context": "https://schema.org",
            "@type": "Organization",
            "@id": `${origin}/#organization`,
            "name": brandName,
            "url": `${origin}/${targetHtmlLang}/`,
            "logo": {
              "@type": "ImageObject",
              "url": brand.logoUrl?.startsWith('http') ? brand.logoUrl : `${origin}${brand.logoUrl?.startsWith('/') ? brand.logoUrl : '/logo.webp'}`,
              "width": 512,
              "height": 512
            }
          }
        ]
      : undefined;
    replaceTitleAndMeta(title, description, canonicalForLang, '/og-image.jpg', extraLangHomeSchema);
  } else if (pathname === '/' || pathname === '' || pathname === '/index.html') {
    const urlObj = new URL(request.url);
    const pageParam = urlObj.searchParams.get('page');
    const pageNum = pageParam ? parseInt(pageParam, 10) : 1;
    const canonicalPath = pageNum > 1 ? `/?page=${pageNum}` : '/';
    const title = `${brandName} - ${brand.taglineEn}`;
    const description = `${brandName} — ${brand.taglineEn}. Verified digital products marketplace: AI tools, software licenses, accounts, gift cards & instant 0s delivery.`;
    const homeSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        "@id": `${origin}/#website`,
        "url": `${origin}/`,
        "name": brandName,
        "description": brand.taglineEn,
        "potentialAction": {
          "@type": "SearchAction",
          "target": {
            "@type": "EntryPoint",
            "urlTemplate": `${origin}/?search={search_term_string}`
          },
          "query-input": "required name=search_term_string"
        },
        "inLanguage": "en-US"
      },
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        "@id": `${origin}/#organization`,
        "name": brandName,
        "url": `${origin}/`,
        "logo": {
          "@type": "ImageObject",
          "url": brand.logoUrl?.startsWith('http') ? brand.logoUrl : `${origin}${brand.logoUrl?.startsWith('/') ? brand.logoUrl : '/logo.webp'}`,
          "width": 512,
          "height": 512
        },
        "sameAs": [
          ...(brand.telegramUrl ? [brand.telegramUrl] : []),
          "https://zalo.me/g/qdtlmj2tebfa0baraedg",
          ...(brand.zaloUrl ? [brand.zaloUrl] : [])
        ],
        "contactPoint": {
          "@type": "ContactPoint",
          "telephone": brand.supportHotline || "+84-386-767-888",
          "contactType": "customer service",
          "availableLanguage": ["English", "Chinese", "Thai", "Vietnamese", "Lao", "Russian"]
        }
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
          {
            "@type": "Question",
            "name": `How does instant 0s delivery work on ${brandName}?`,
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Automated digital products (AUTO_VAULT) decrypt and deliver directly into your Code Vault / Orders immediately after payment."
            }
          },
          {
            "@type": "Question",
            "name": "Are giftcodes and digital deals verified?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": `All digital items, software keys, and free giftcodes on ${brandName} are verified for instant redemption and digital code warranty.`
            }
          },
          {
            "@type": "Question",
            "name": `What payment methods does ${brandName} support?`,
            "acceptedAnswer": {
              "@type": "Answer",
              "text": `Orders support direct VietQR / SePay and MoMo checkout with verified store transparency on ${brandName}.`
            }
          }
        ]
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/` },
          { "@type": "ListItem", "position": 2, "name": shortName, "item": `${origin}/` }
        ]
      }
    ];
    replaceTitleAndMeta(title, description, canonicalPath, '/og-image.jpg', homeSchema);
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

/**
 * Phục vụ trực tiếp file icon game từ static asset của Cloudflare Pages hoặc Cloudflare D1
 * Route: /game_icons/<slug>.<ext>
 * Đảm bảo 100% hình ảnh hiển thị ngay sau khi upload mà không cần redeploy.
 * Hỗ trợ Edge Cache 30 ngày (zero D1 reads cho các request lặp lại).
 */
async function handleGameIconRequest(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  pathname: string
): Promise<Response> {
  const filename = pathname.replace(/^\/game_icons\//, '').trim();

  // Chống path traversal: từ chối .., /, \, %2f, %5c
  if (
    !filename ||
    filename.includes('..') ||
    filename.includes('/') ||
    filename.includes('\\') ||
    filename.includes('%2e') ||
    filename.includes('%2f') ||
    filename.includes('%5c')
  ) {
    return new Response('Not Found', { status: 404 });
  }

  const dotIndex = filename.lastIndexOf('.');
  const slug = (dotIndex >= 0 ? filename.slice(0, dotIndex) : filename).toLowerCase().trim();
  const isThumb = slug.includes('-thumb');
  const baseSlug = slug.replace(/-thumb(?:-256)?$/i, '');

  // 1. Kiểm tra Cloudflare Edge Cache (gắn khóa theo __BUILD_ID__ để tự động cách ly cache cũ sau mỗi đợt deploy)
  const buildTag = typeof __BUILD_ID__ !== 'undefined' && __BUILD_ID__ ? __BUILD_ID__ : 'live';
  const urlObj = new URL(request.url);
  const bypassCache = urlObj.searchParams.has('nocache') ||
                      urlObj.searchParams.has('fresh') ||
                      request.headers.get('Cache-Control')?.includes('no-cache');
  const cache = typeof caches !== 'undefined' ? (caches as any).default : null;
  const cacheUrl = new URL(request.url);
  cacheUrl.searchParams.set('b', buildTag);
  const cacheKey = cache ? new Request(cacheUrl.toString(), { method: 'GET' }) : null;
  const isValidImageResponse = (res: Response | null | undefined): res is Response => {
    if (!res || res.status !== 200) return false;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    return ct.startsWith('image/');
  };

  const isHeadRequest = request.method.toUpperCase() === 'HEAD';
  const finalizeIconResponse = (res: Response): Response => {
    if (!isHeadRequest) return res;
    res.body?.cancel?.().catch(() => {});
    return new Response(null, { status: res.status, headers: res.headers });
  };

  if (cache && cacheKey && !bypassCache) {
    try {
      const cached = await cache.match(cacheKey);
      if (isValidImageResponse(cached)) {
        return finalizeIconResponse(cached);
      }
    } catch {}
  }

  // 2. Tra cứu D1 bảng uploaded_game_icons trước (ƯU TIÊN TUYỆT ĐỐI icon upload mới nhất override file tĩnh cũ)
  // Ngoại lệ phòng thủ: idle-cat-gunner đã có bản nén tĩnh tối ưu 24.4 KiB trong Edge Assets, bỏ qua bản D1 cũ nặng 275 KiB
  if (env.DB && baseSlug !== 'idle-cat-gunner') {
    try {
      // Nếu là thumb, CHỈ tìm chính xác slug thumbnail trong D1, KHÔNG fallback sang file gốc baseSlug
      const row: any = isThumb
        ? await env.DB.prepare('SELECT content_type, image_base64, size_bytes FROM uploaded_game_icons WHERE slug = ? LIMIT 1').bind(slug).first()
        : await env.DB.prepare('SELECT content_type, image_base64, size_bytes FROM uploaded_game_icons WHERE slug = ? OR slug = ? LIMIT 1').bind(slug, baseSlug).first();

      if (row && row.image_base64) {
        const cleanB64 = String(row.image_base64).replace(/^data:image\/[a-zA-Z+]+;base64,/, '').trim();
        const binaryStr = atob(cleanB64);
        const len = binaryStr.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }

        const cacheControl = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400';

        const rawRowContentType =
          typeof row.content_type === 'string' ? row.content_type.split(';')[0].trim().toLowerCase() : '';
        const safeRowContentType = /^image\/[a-z0-9.+-]+$/.test(rawRowContentType)
          ? rawRowContentType
          : 'image/webp';
        const contentType = filename.toLowerCase().endsWith('.webp') ? 'image/webp' : safeRowContentType;
        const headers = new Headers({
          'Content-Type': contentType,
          'Content-Length': len.toString(),
          'Cache-Control': cacheControl,
          'Access-Control-Allow-Origin': '*',
          'X-Content-Type-Options': 'nosniff',
          'X-Icon-Source': 'd1-uploaded',
          'X-Build-Id': buildTag,
        });

        if (isHeadRequest) {
          if (cache && cacheKey) {
            ctx.waitUntil(Promise.resolve(cache.put(cacheKey, new Response(bytes, { status: 200, headers }))).catch(() => {}));
          }
          return new Response(null, { status: 200, headers });
        }

        const iconResponse = new Response(bytes, { status: 200, headers });

        if (cache && cacheKey) {
          ctx.waitUntil(Promise.resolve(cache.put(cacheKey, iconResponse.clone())).catch(() => {}));
        }

        return iconResponse;
      }
    } catch (err) {
      console.warn('[GameIconRoute] Lỗi đọc uploaded_game_icons từ D1:', err);
    }
  }

  // 3. Fallback static assets (BẮT BUỘC kiểm content-type image/* để chặn SPA fallback 200 text/html)
  // Lưu Edge Cache (cache.put) sau lần đọc static đầu tiên để 2,386 icon phục vụ từ Edge Cache với 0 truy vấn D1!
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
      if (cache && cacheKey) {
        ctx.waitUntil(Promise.resolve(cache.put(cacheKey, cachedOut)).catch(() => {}));
      } else {
        cachedOut.body?.cancel?.().catch(() => {});
      }
      return new Response(null, { status: 200, headers });
    }
    if (cache && cacheKey) {
      ctx.waitUntil(Promise.resolve(cache.put(cacheKey, cachedOut.clone())).catch(() => {}));
    }
    return cachedOut;
  };

  try {
    // Strip conditional headers (If-None-Match / If-Modified-Since) when reading static assets
    // so ASSETS.fetch never returns 304 without Content-Type: image/* and triggers a false 404.
    const cleanAssetUrl = new URL(request.url);
    const assetRes = await env.ASSETS.fetch(new Request(cleanAssetUrl.toString(), { method: 'GET' }));
    if (isValidImageResponse(assetRes)) {
      return cacheAndReturnStaticAsset(assetRes, 'static-asset');
    }
    // Nếu yêu cầu -thumb-256.webp mà chưa có trong assets, thử -thumb.webp (128px nhẹ) thay vì file gốc
    if (filename.toLowerCase().endsWith('-thumb-256.webp')) {
      const origUrl = new URL(request.url);
      origUrl.pathname = `/game_icons/${baseSlug}-thumb.webp`;
      const origRes = await env.ASSETS.fetch(new Request(origUrl.toString(), { method: 'GET' }));
      if (isValidImageResponse(origRes)) {
        return cacheAndReturnStaticAsset(origRes, 'static-asset-thumb');
      }
    }
    // Nếu yêu cầu .jpg mà không có trong assets, thử .webp trong assets trước khi 404
    if (filename.toLowerCase().endsWith('.jpg')) {
      const webpUrl = new URL(request.url);
      webpUrl.pathname = `/game_icons/${baseSlug}.webp`;
      const webpRes = await env.ASSETS.fetch(new Request(webpUrl.toString(), { method: 'GET' }));
      if (isValidImageResponse(webpRes)) {
        return cacheAndReturnStaticAsset(webpRes, 'static-asset-webp');
      }
    }
  } catch {}

  return new Response('Icon not found', {
    status: 404,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    },
  });
}
