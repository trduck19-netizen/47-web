import * as sellerOrdersMultiApi from '../api/seller-orders/multi';
import * as sellerOrdersMultiIdApi from '../api/seller-orders/multi/[id]';
import * as sellerOrdersMultiPayCoreApi from '../api/seller-orders/multi/[id]/pay-core';
import * as sellerOrdersMultiVerifySepayApi from '../api/seller-orders/multi/[id]/verify-sepay';
import * as sellerOrdersMultiGatewayInitApi from '../api/seller-orders/multi/[id]/gateway-init';
import * as sellerOrdersMultiX402VerifyApi from '../api/seller-orders/multi/[id]/x402-verify';
import * as sellerSepayIndexApi from '../api/seller/sepay/index';
import * as sellerSepayRotateKeyApi from '../api/seller/sepay/rotate-key';
import * as sellerSepayTestConnApi from '../api/seller/sepay/test-connection';
import * as sellerSepayTxApi from '../api/seller/sepay/transactions';
import * as sellerSepayPayDebtApi from '../api/seller/sepay/pay-debt';
import * as adminSellerSepayApi from '../api/admin/seller-sepay/index';
import * as sellerMomoIndexApi from '../api/seller/momo/index';
import * as sellerMomoRotateKeyApi from '../api/seller/momo/rotate-key';
import * as sellerMomoTestConnApi from '../api/seller/momo/test-connection';
import * as sellerMomoTxApi from '../api/seller/momo/transactions';
import * as adminSellerMomoApi from '../api/admin/seller-momo/index';
import * as sellerCryptoIndexApi from '../api/seller/crypto/index';
import * as sellerCryptoTestConnApi from '../api/seller/crypto/test-connection';
import * as sellerCryptoTxApi from '../api/seller/crypto/transactions';
import * as adminSellerCryptoApi from '../api/admin/seller-crypto/index';
import * as sellerAlipayIndexApi from '../api/seller/alipay/index';
import * as sellerAlipayTestConnApi from '../api/seller/alipay/test-connection';
import * as sellerAlipayTxApi from '../api/seller/alipay/transactions';
import * as adminSellerAlipayApi from '../api/admin/seller-alipay/index';
import * as adminFxRatesApi from '../api/admin/fx-rates';
import * as sellerPaymentCountryApi from '../api/seller/payment-country';
import * as adminSellerPaymentCountryLockApi from '../api/admin/sellers/[id]/payment-country-lock';
import * as sellerTelegramBotIndexApi from '../api/seller/telegram-bot/index';
import * as sellerTelegramBotActionsApi from '../api/seller/telegram-bot/actions';
import * as adminSellerTelegramBotsApi from '../api/admin/seller-telegram-bots/index';
import * as adminMessagesAiDraftApi from '../api/admin/messages/[id]/ai-draft';
import * as messagesRouter from '../api/messages/_router';
import * as sellerBillingApi from '../api/seller/billing/index';
import * as buyerBillingApi from '../api/billing/index';
import * as cronBillingSweepApi from '../api/cron/billing-sweep';
import * as sellerFinanceIndexApi from '../api/seller/finance/index';
import * as sellerFinanceWithdrawApi from '../api/seller/finance/withdraw';
import * as sellerFinanceWithdrawalsApi from '../api/seller/finance/withdrawals';
import * as adminSellerFinanceIndexApi from '../api/admin/seller-finance/index';
import * as adminSellerFinanceReleaseHeldApi from '../api/admin/seller-finance/release-held';
import * as adminSellerFinanceReconciliationApi from '../api/admin/seller-finance/reconciliation';
import * as adminSellerFinanceReconciliationRunApi from '../api/admin/seller-finance/reconciliation/run';
import * as adminWithdrawalsIndexApi from '../api/admin/withdrawals/index';
import * as adminWithdrawalsApproveApi from '../api/admin/withdrawals/[id]/approve';
import * as adminWithdrawalsRejectApi from '../api/admin/withdrawals/[id]/reject';
import * as adminWithdrawalsMarkPaidApi from '../api/admin/withdrawals/[id]/mark-paid';
import * as sellerOrdersRateApi from '../api/seller-orders/[id]/rate';
import * as storesSlugRatingsApi from '../api/stores/[slug]/ratings';
import * as adminSellerRatingsIndexApi from '../api/admin/seller-ratings/index';
import * as adminSellerRatingsModerateApi from '../api/admin/seller-ratings/[id]/moderate';
import * as sellerOrdersDisputeApi from '../api/seller-orders/[id]/dispute';
import * as sellerDisputesIndexApi from '../api/seller/disputes/index';
import * as sellerDisputesRespondApi from '../api/seller/disputes/[id]/respond';
import * as adminSellerDisputesIndexApi from '../api/admin/seller-disputes/index';
import * as adminSellerDisputesResolveApi from '../api/admin/seller-disputes/[id]/resolve';
import * as homepageImagesApi from '../api/homepage-images/[file]';
import * as homepageImagesProbeApi from '../api/homepage-images/probe';
import * as productMediaApi from '../api/product-media/[file]';
import * as sellerSepayWebhookApi from '../api/webhooks/sepay/seller/[sellerId]';
import * as sellerMomoWebhookApi from '../api/webhooks/momo/seller/[sellerId]';
import * as sellerCryptoWebhookApi from '../api/webhooks/crypto/seller/[sellerId]';
import * as sellerAlipayWebhookApi from '../api/webhooks/alipay/seller/[sellerId]';
import * as sellerTelegramBotWebhookApi from '../api/webhooks/telegram/seller/[botPublicId]';
import * as telegramSellerLinkApi from '../api/telegram/seller-link';
import * as telegramMiniAppAuthApi from '../api/telegram/miniapp-auth';
import { handlePlatformSaasSepayWebhookRoute } from '../services/seller_saas_service';
import { handleDiscordBotRoutes } from './discord_bot_routes';
import { handleSourcingBotRoutes } from './sourcing_bot_routes';
import { handleUniversalQrRoutes } from './universal_qr_routes';
import { methodNotAllowedText, type WorkerRouteContext } from './route_types';

/**
 * Handles Section 20.10–20.15 + media assets:
 * Multi-store checkout & direct gateways (SePay, MoMo, Crypto, Alipay),
 * seller telegram bots, messaging center, daily billing, seller finance,
 * admin withdrawals/reconciliation/ratings/disputes, and homepage/product media endpoints.
 * Note: /api/admin/trust* remains pinned in functions/_worker.ts.
 */
export async function handleSellerGatewaysRoutes(routeCtx: WorkerRouteContext): Promise<Response | null> {
  const { context, pathname, method } = routeCtx;
  const ctxAny = context as any;

  // Wave 7.5: Independent B2B Seller Pro SaaS SePay Webhook (registered BEFORE /api/webhooks/sepay/seller/:sellerId)
  if (pathname === '/api/webhooks/sepay/platform-saas') {
    return await handlePlatformSaasSepayWebhookRoute(context.request, context.env);
  }

  // Dual-Mode Serverless Discord Sales Bot routes (+0 lines added to functions/_worker.ts)
  const discordRes = await handleDiscordBotRoutes(routeCtx);
  if (discordRes) return discordRes;

  // Phase 8.3: Universal QR Payment Core routes (+0 lines added to functions/_worker.ts)
  const uqrRes = await handleUniversalQrRoutes(routeCtx);
  if (uqrRes) return uqrRes;

  // Phase 10B: Telegram API Sourcing Bot & Auto-Shop Governance routes (+0 lines added to functions/_worker.ts)
  const sourcingRes = await handleSourcingBotRoutes(routeCtx);
  if (sourcingRes) return sourcingRes;

  // Phase 8.1: Admin 21-Currency FX Rates API (+0 lines added to functions/_worker.ts)
  if (pathname === '/api/admin/fx-rates') {
    if (method === 'OPTIONS') return await adminFxRatesApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await adminFxRatesApi.onRequestGet(ctxAny);
    if (method === 'PUT') return await adminFxRatesApi.onRequestPut(ctxAny);
    return methodNotAllowedText();
  }

  // Migration 0109: Seller Payment Country Preference & Admin Lock (+0 lines added to functions/_worker.ts)
  if (pathname === '/api/seller/payment-country') {
    if (method === 'OPTIONS') return await sellerPaymentCountryApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerPaymentCountryApi.onRequestGet(ctxAny);
    if (method === 'PUT') return await sellerPaymentCountryApi.onRequestPut(ctxAny);
    return methodNotAllowedText();
  }

  const matchAdminSellerPaymentCountryLock = pathname.match(/^\/api\/admin\/sellers\/([^/]+)\/payment-country-lock$/);
  if (matchAdminSellerPaymentCountryLock) {
    context.params = { ...(context.params || {}), id: matchAdminSellerPaymentCountryLock[1] };
    if (method === 'OPTIONS') return await adminSellerPaymentCountryLockApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await adminSellerPaymentCountryLockApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  // Per-Seller Direct Gateway Webhooks (SePay, MoMo, Crypto, Alipay) & Seller Telegram Webhooks/Auth
  const matchSellerSepayWebhook = pathname.match(/^\/api\/webhooks\/sepay\/seller\/([^/]+)$/);
  if (matchSellerSepayWebhook) {
    context.params = { ...(context.params || {}), sellerId: matchSellerSepayWebhook[1] };
    if (method === 'OPTIONS') return await sellerSepayWebhookApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerSepayWebhookApi.onRequestGet(ctxAny);
    if (method === 'POST') return await sellerSepayWebhookApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerMomoWebhook = pathname.match(/^\/api\/webhooks\/momo\/seller\/([^/]+)$/);
  if (matchSellerMomoWebhook) {
    context.params = { ...(context.params || {}), sellerId: matchSellerMomoWebhook[1] };
    if (method === 'OPTIONS') return await sellerMomoWebhookApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerMomoWebhookApi.onRequestGet(ctxAny);
    if (method === 'POST') return await sellerMomoWebhookApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerCryptoWebhook = pathname.match(/^\/api\/webhooks\/crypto\/seller\/([^/]+)$/);
  if (matchSellerCryptoWebhook) {
    context.params = { ...(context.params || {}), sellerId: matchSellerCryptoWebhook[1] };
    if (method === 'OPTIONS') return await sellerCryptoWebhookApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerCryptoWebhookApi.onRequestGet(ctxAny);
    if (method === 'POST') return await sellerCryptoWebhookApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerAlipayWebhook = pathname.match(/^\/api\/webhooks\/alipay\/seller\/([^/]+)$/);
  if (matchSellerAlipayWebhook) {
    context.params = { ...(context.params || {}), sellerId: matchSellerAlipayWebhook[1] };
    if (method === 'OPTIONS') return await sellerAlipayWebhookApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerAlipayWebhookApi.onRequestGet(ctxAny);
    if (method === 'POST') return await sellerAlipayWebhookApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerTgWebhook = pathname.match(/^\/api\/webhooks\/telegram\/seller\/([^/]+)$/);
  if (matchSellerTgWebhook) {
    context.params = { ...(context.params || {}), botPublicId: matchSellerTgWebhook[1] };
    if (method === 'OPTIONS') return await sellerTelegramBotWebhookApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerTelegramBotWebhookApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/telegram/seller-link') {
    if (method === 'OPTIONS') return await telegramSellerLinkApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await telegramSellerLinkApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/telegram/miniapp-auth') {
    if (method === 'OPTIONS') return await telegramMiniAppAuthApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await telegramMiniAppAuthApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  // 20.10. Marketplace Phase 2: Multi-Store Orders & Payments
  if (pathname === '/api/seller-orders/multi') {
    if (method === 'OPTIONS') return await sellerOrdersMultiApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerOrdersMultiApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerOrderMultiPay = pathname.match(/^\/api\/seller-orders\/multi\/([^/]+)\/pay-core$/);
  if (matchSellerOrderMultiPay) {
    context.params = { ...(context.params || {}), id: matchSellerOrderMultiPay[1] };
    if (method === 'OPTIONS') return await sellerOrdersMultiPayCoreApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerOrdersMultiPayCoreApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerOrderMultiVerify = pathname.match(/^\/api\/seller-orders\/multi\/([^/]+)\/verify-sepay$/);
  if (matchSellerOrderMultiVerify) {
    context.params = { ...(context.params || {}), id: matchSellerOrderMultiVerify[1] };
    if (method === 'OPTIONS') return await sellerOrdersMultiVerifySepayApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerOrdersMultiVerifySepayApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerOrderMultiGatewayInit = pathname.match(/^\/api\/seller-orders\/multi\/([^/]+)\/gateway-init$/);
  if (matchSellerOrderMultiGatewayInit) {
    context.params = { ...(context.params || {}), id: matchSellerOrderMultiGatewayInit[1] };
    if (method === 'OPTIONS') return await sellerOrdersMultiGatewayInitApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerOrdersMultiGatewayInitApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerOrderMultiX402Verify = pathname.match(/^\/api\/seller-orders\/multi\/([^/]+)\/x402-verify$/);
  if (matchSellerOrderMultiX402Verify) {
    context.params = { ...(context.params || {}), id: matchSellerOrderMultiX402Verify[1] };
    if (method === 'OPTIONS') return await sellerOrdersMultiX402VerifyApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerOrdersMultiX402VerifyApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerOrderMultiId = pathname.match(/^\/api\/seller-orders\/multi\/([^/]+)$/);
  if (matchSellerOrderMultiId) {
    context.params = { ...(context.params || {}), id: matchSellerOrderMultiId[1] };
    if (method === 'OPTIONS') return await sellerOrdersMultiIdApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerOrdersMultiIdApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  // 20.11. Marketplace Phase 2: Seller Finance & Withdrawals (Store Owner)
  if (pathname === '/api/seller/finance') {
    if (method === 'OPTIONS') return await sellerFinanceIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerFinanceIndexApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/finance/withdraw') {
    if (method === 'OPTIONS') return await sellerFinanceWithdrawApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerFinanceWithdrawApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/finance/withdrawals') {
    if (method === 'OPTIONS') return await sellerFinanceWithdrawalsApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerFinanceWithdrawalsApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  // 20.11b. Seller Direct SePay Gateway (Store Owner Self-Managed SePay)
  if (pathname === '/api/seller/sepay') {
    if (method === 'OPTIONS') return await sellerSepayIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerSepayIndexApi.onRequestGet(ctxAny);
    if (method === 'PUT') return await sellerSepayIndexApi.onRequestPut(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/sepay/rotate-key') {
    if (method === 'OPTIONS') return await sellerSepayRotateKeyApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerSepayRotateKeyApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/sepay/test-connection') {
    if (method === 'OPTIONS') return await sellerSepayTestConnApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerSepayTestConnApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/sepay/pay-debt') {
    if (method === 'OPTIONS') return await sellerSepayPayDebtApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerSepayPayDebtApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerSepayResolve = pathname.match(/^\/api\/seller\/sepay\/transactions\/([^/]+)\/resolve$/);
  if (matchSellerSepayResolve) {
    if (method === 'OPTIONS') return await sellerSepayTxApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerSepayTxApi.handleResolveSellerSepayTx(ctxAny, matchSellerSepayResolve[1]);
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/sepay/transactions') {
    if (method === 'OPTIONS') return await sellerSepayTxApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerSepayTxApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  // Admin Seller Direct SePay Oversight (/api/admin/seller-sepay/*)
  if (pathname === '/api/admin/seller-sepay' || pathname.startsWith('/api/admin/seller-sepay/')) {
    const segs = pathname
      .replace(/^\/api\/admin\/seller-sepay\/?/, '')
      .split('/')
      .filter(Boolean);
    return await adminSellerSepayApi.handleAdminSellerSepayRequest(ctxAny, segs);
  }

  // Seller Telegram Bot Storefront & Admin Governance (/api/seller/telegram-bot/*, /api/admin/seller-telegram-bots/*)
  if (pathname === '/api/seller/telegram-bot') {
    if (method === 'OPTIONS') return await sellerTelegramBotIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerTelegramBotIndexApi.onRequestGet(ctxAny);
    if (method === 'PUT') return await sellerTelegramBotIndexApi.onRequestPut(ctxAny);
    if (method === 'DELETE') return await sellerTelegramBotIndexApi.onRequestDelete(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/telegram-bot/actions') {
    if (method === 'OPTIONS') return await sellerTelegramBotActionsApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerTelegramBotActionsApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/admin/seller-telegram-bots' || pathname.startsWith('/api/admin/seller-telegram-bots/')) {
    const segs = pathname
      .replace(/^\/api\/admin\/seller-telegram-bots\/?/, '')
      .split('/')
      .filter(Boolean);
    return await adminSellerTelegramBotsApi.handleAdminSellerTelegramBotsRequest(ctxAny, segs);
  }

  // 20.11c. Seller Direct MoMo Gateway & Admin Oversight (/api/seller/momo/*, /api/admin/seller-momo/*)
  if (pathname === '/api/seller/momo') {
    if (method === 'OPTIONS') return await sellerMomoIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerMomoIndexApi.onRequestGet(ctxAny);
    if (method === 'PUT') return await sellerMomoIndexApi.onRequestPut(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/momo/rotate-key') {
    if (method === 'OPTIONS') return await sellerMomoRotateKeyApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerMomoRotateKeyApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/momo/test-connection') {
    if (method === 'OPTIONS') return await sellerMomoTestConnApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerMomoTestConnApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerMomoRefund = pathname.match(/^\/api\/seller\/momo\/transactions\/([^/]+)\/refund$/);
  if (matchSellerMomoRefund) {
    if (method === 'OPTIONS') return await sellerMomoTxApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerMomoTxApi.handleRefundSellerMomoTx(ctxAny, decodeURIComponent(matchSellerMomoRefund[1]));
    return methodNotAllowedText();
  }

  const matchSellerMomoResolve = pathname.match(/^\/api\/seller\/momo\/transactions\/([^/]+)\/resolve$/);
  if (matchSellerMomoResolve) {
    if (method === 'OPTIONS') return await sellerMomoTxApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerMomoTxApi.handleResolveSellerMomoTx(ctxAny, decodeURIComponent(matchSellerMomoResolve[1]));
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/momo/transactions') {
    if (method === 'OPTIONS') return await sellerMomoTxApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerMomoTxApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/admin/seller-momo' || pathname.startsWith('/api/admin/seller-momo/')) {
    const segs = pathname
      .replace(/^\/api\/admin\/seller-momo\/?/, '')
      .split('/')
      .filter(Boolean);
    return await adminSellerMomoApi.handleAdminSellerMomoRequest(ctxAny, segs);
  }

  // 20.11d. Seller Direct Crypto Gateway & Admin Oversight (/api/seller/crypto/*, /api/admin/seller-crypto/*)
  if (pathname === '/api/seller/crypto') {
    if (method === 'OPTIONS') return await sellerCryptoIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerCryptoIndexApi.onRequestGet(ctxAny);
    if (method === 'PUT') return await sellerCryptoIndexApi.onRequestPut(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/crypto/test-connection') {
    if (method === 'OPTIONS') return await sellerCryptoTestConnApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerCryptoTestConnApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerCryptoResolve = pathname.match(/^\/api\/seller\/crypto\/transactions\/([^/]+)\/resolve$/);
  if (matchSellerCryptoResolve) {
    if (method === 'OPTIONS') return await sellerCryptoTxApi.onRequestOptions(ctxAny);
    if (method === 'POST') {
      return await sellerCryptoTxApi.handleResolveSellerCryptoTx(
        ctxAny,
        decodeURIComponent(matchSellerCryptoResolve[1])
      );
    }
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/crypto/transactions') {
    if (method === 'OPTIONS') return await sellerCryptoTxApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerCryptoTxApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/admin/seller-crypto' || pathname.startsWith('/api/admin/seller-crypto/')) {
    const segs = pathname
      .replace(/^\/api\/admin\/seller-crypto\/?/, '')
      .split('/')
      .filter(Boolean);
    return await adminSellerCryptoApi.handleAdminSellerCryptoRequest(ctxAny, segs);
  }

  // 20.11e. Seller Direct Alipay Gateway & Admin Oversight (/api/seller/alipay/*, /api/admin/seller-alipay/*)
  if (pathname === '/api/seller/alipay') {
    if (method === 'OPTIONS') return await sellerAlipayIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerAlipayIndexApi.onRequestGet(ctxAny);
    if (method === 'PUT') return await sellerAlipayIndexApi.onRequestPut(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/alipay/test-connection') {
    if (method === 'OPTIONS') return await sellerAlipayTestConnApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerAlipayTestConnApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerAlipayResolve = pathname.match(/^\/api\/seller\/alipay\/transactions\/([^/]+)\/resolve$/);
  if (matchSellerAlipayResolve) {
    if (method === 'OPTIONS') return await sellerAlipayTxApi.onRequestOptions(ctxAny);
    if (method === 'POST') {
      return await sellerAlipayTxApi.handleResolveSellerAlipayTx(
        ctxAny,
        decodeURIComponent(matchSellerAlipayResolve[1])
      );
    }
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/alipay/transactions') {
    if (method === 'OPTIONS') return await sellerAlipayTxApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerAlipayTxApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/admin/seller-alipay' || pathname.startsWith('/api/admin/seller-alipay/')) {
    const segs = pathname
      .replace(/^\/api\/admin\/seller-alipay\/?/, '')
      .split('/')
      .filter(Boolean);
    return await adminSellerAlipayApi.handleAdminSellerAlipayRequest(ctxAny, segs);
  }

  const matchAdminMsgAiDraft = pathname.match(/^\/api\/admin\/messages\/([^/]+)\/ai-draft$/);
  if (matchAdminMsgAiDraft) {
    context.params = { ...(context.params || {}), id: matchAdminMsgAiDraft[1] };
    if (method === 'OPTIONS') return await adminMessagesAiDraftApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await adminMessagesAiDraftApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  // Dynamic Platform Messaging Center (/api/messages/*, /api/seller/messages/*, /api/admin/messages/*)
  if (pathname === '/api/messages' || pathname.startsWith('/api/messages/')) {
    const segs = pathname.replace(/^\/api\/messages\/?/, '').split('/').filter(Boolean);
    return await messagesRouter.handlePortalMessagingRequest('BUYER', ctxAny, segs);
  }
  if (pathname === '/api/seller/messages' || pathname.startsWith('/api/seller/messages/')) {
    const segs = pathname.replace(/^\/api\/seller\/messages\/?/, '').split('/').filter(Boolean);
    return await messagesRouter.handlePortalMessagingRequest('SELLER', ctxAny, segs);
  }
  if (pathname === '/api/admin/messages' || pathname.startsWith('/api/admin/messages/')) {
    const segs = pathname.replace(/^\/api\/admin\/messages\/?/, '').split('/').filter(Boolean);
    return await messagesRouter.handlePortalMessagingRequest('ADMIN', ctxAny, segs);
  }

  // Daily/Cycle Billing & Direct SePay Cut-Alert Engine (/api/seller/billing/*, /api/billing/*, /api/cron/billing-sweep)
  if (pathname === '/api/seller/billing' || pathname.startsWith('/api/seller/billing/')) {
    const segs = pathname.replace(/^\/api\/seller\/billing\/?/, '').split('/').filter(Boolean);
    return await sellerBillingApi.handleSellerBillingRequest(ctxAny, segs);
  }
  if (
    (pathname === '/api/billing' || pathname.startsWith('/api/billing/')) &&
    !/^\/api\/billing\/subscriptions\/[^/]+\/x402-renew$/.test(pathname)
  ) {
    const segs = pathname.replace(/^\/api\/billing\/?/, '').split('/').filter(Boolean);
    return await buyerBillingApi.handleBuyerBillingRequest(ctxAny, segs);
  }
  if (pathname === '/api/cron/billing-sweep') {
    if (method === 'OPTIONS') return await cronBillingSweepApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await cronBillingSweepApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  // 20.12. Marketplace Phase 2: Admin Seller Finance & Ledger
  if (pathname === '/api/admin/seller-finance') {
    if (method === 'OPTIONS') return await adminSellerFinanceIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await adminSellerFinanceIndexApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/admin/seller-finance/release-held') {
    if (method === 'OPTIONS') return await adminSellerFinanceReleaseHeldApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await adminSellerFinanceReleaseHeldApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  // 20.13. Marketplace Phase 2: Admin Reconciliation (3 Sources)
  if (pathname === '/api/admin/seller-finance/reconciliation/run') {
    if (method === 'OPTIONS') return await adminSellerFinanceReconciliationRunApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await adminSellerFinanceReconciliationRunApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/admin/seller-finance/reconciliation') {
    if (method === 'OPTIONS') return await adminSellerFinanceReconciliationApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await adminSellerFinanceReconciliationApi.onRequestGet(ctxAny);
    if (method === 'POST') return await adminSellerFinanceReconciliationApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  // 20.14. Marketplace Phase 2: Admin Withdrawals Management
  if (pathname === '/api/admin/withdrawals') {
    if (method === 'OPTIONS') return await adminWithdrawalsIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await adminWithdrawalsIndexApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  const matchAdminWithdrawApprove = pathname.match(/^\/api\/admin\/withdrawals\/([^/]+)\/approve$/);
  if (matchAdminWithdrawApprove) {
    context.params = { ...(context.params || {}), id: matchAdminWithdrawApprove[1] };
    if (method === 'OPTIONS') return await adminWithdrawalsApproveApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await adminWithdrawalsApproveApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchAdminWithdrawReject = pathname.match(/^\/api\/admin\/withdrawals\/([^/]+)\/reject$/);
  if (matchAdminWithdrawReject) {
    context.params = { ...(context.params || {}), id: matchAdminWithdrawReject[1] };
    if (method === 'OPTIONS') return await adminWithdrawalsRejectApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await adminWithdrawalsRejectApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchAdminWithdrawMarkPaid = pathname.match(/^\/api\/admin\/withdrawals\/([^/]+)\/mark-paid$/);
  if (matchAdminWithdrawMarkPaid) {
    context.params = { ...(context.params || {}), id: matchAdminWithdrawMarkPaid[1] };
    if (method === 'OPTIONS') return await adminWithdrawalsMarkPaidApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await adminWithdrawalsMarkPaidApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  // 20.15. Marketplace Ratings & Automated Disputes (12/11/2026)
  const matchSellerOrderRate = pathname.match(/^\/api\/seller-orders\/([^/]+)\/rate$/);
  if (matchSellerOrderRate) {
    context.params = { ...(context.params || {}), id: matchSellerOrderRate[1] };
    if (method === 'OPTIONS') return await sellerOrdersRateApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerOrdersRateApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchStoreRatings = pathname.match(/^\/api\/stores\/([^/]+)\/ratings$/);
  if (matchStoreRatings) {
    context.params = { ...(context.params || {}), slug: matchStoreRatings[1] };
    if (method === 'OPTIONS') return await storesSlugRatingsApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await storesSlugRatingsApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/admin/seller-ratings') {
    if (method === 'OPTIONS') return await adminSellerRatingsIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await adminSellerRatingsIndexApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  const matchAdminRatingModerate = pathname.match(/^\/api\/admin\/seller-ratings\/([^/]+)\/moderate$/);
  if (matchAdminRatingModerate) {
    context.params = { ...(context.params || {}), id: matchAdminRatingModerate[1] };
    if (method === 'OPTIONS') return await adminSellerRatingsModerateApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await adminSellerRatingsModerateApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerOrderDispute = pathname.match(/^\/api\/seller-orders\/([^/]+)\/dispute$/);
  if (matchSellerOrderDispute) {
    context.params = { ...(context.params || {}), id: matchSellerOrderDispute[1] };
    if (method === 'OPTIONS') return await sellerOrdersDisputeApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerOrdersDisputeApi.onRequestGet(ctxAny);
    if (method === 'POST') return await sellerOrdersDisputeApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/seller/disputes') {
    if (method === 'OPTIONS') return await sellerDisputesIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerDisputesIndexApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  const matchSellerDisputeRespond = pathname.match(/^\/api\/seller\/disputes\/([^/]+)\/respond$/);
  if (matchSellerDisputeRespond) {
    context.params = { ...(context.params || {}), id: matchSellerDisputeRespond[1] };
    if (method === 'OPTIONS') return await sellerDisputesRespondApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerDisputesRespondApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/admin/seller-disputes') {
    if (method === 'OPTIONS') return await adminSellerDisputesIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await adminSellerDisputesIndexApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  const matchAdminDisputeResolve = pathname.match(/^\/api\/admin\/seller-disputes\/([^/]+)\/resolve$/);
  if (matchAdminDisputeResolve) {
    context.params = { ...(context.params || {}), id: matchAdminDisputeResolve[1] };
    if (method === 'OPTIONS') return await adminSellerDisputesResolveApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await adminSellerDisputesResolveApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  // Probe homepage section image storage & compression status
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
    if (method === 'GET') return await homepageImagesProbeApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  // Serve homepage section images at /api/homepage-images/<file>
  if (pathname.startsWith('/api/homepage-images/')) {
    const fileParam = pathname.replace(/^\/api\/homepage-images\//, '');
    const imageContext = {
      ...context,
      params: { file: fileParam },
    };
    if (method === 'OPTIONS') return await homepageImagesApi.onRequestOptions();
    if (method === 'GET' || method === 'HEAD') return await homepageImagesApi.onRequestGet(imageContext as any);
    return methodNotAllowedText();
  }

  // Serve store product images (up to 10 WebP/product) at /api/product-media/<file>
  if (pathname.startsWith('/api/product-media/')) {
    const fileParam = pathname.replace(/^\/api\/product-media\//, '');
    const mediaContext = {
      ...context,
      params: { file: fileParam },
    };
    if (method === 'OPTIONS') return await productMediaApi.onRequestOptions();
    if (method === 'GET' || method === 'HEAD') return await productMediaApi.onRequestGet(mediaContext as any);
    return methodNotAllowedText();
  }

  return null;
}
