import * as notifSubscribeApi from '../api/notifications/subscribe';
import * as notifUnsubscribeApi from '../api/notifications/unsubscribe';
import * as notifSubscribersApi from '../api/notifications/subscribers';
import * as notifSettingsApi from '../api/notifications/settings';
import * as notifSendApi from '../api/notifications/send';
import * as notifLogsApi from '../api/notifications/logs';
import * as trackDownloadApi from '../api/track-download';
import * as missionsIndexApi from '../api/missions/index';
import * as missionsIdApi from '../api/missions/[id]';
import * as missionsSubmitApi from '../api/missions/submit';
import * as missionsMySubmissionsApi from '../api/missions/my-submissions';
import * as missionsSubmissionsApi from '../api/missions/submissions';
import * as missionsPoolsApi from '../api/missions/pools';
import * as missionsAiPendingApi from '../api/missions/ai/pending';
import * as missionsAiReviewApi from '../api/missions/ai/review';
import * as missionsAiKeysApi from '../api/missions/ai-keys';
import * as missionsAuditLogsApi from '../api/missions/audit-logs';
import * as newsIndexApi from '../api/news/index';
import * as newsIdApi from '../api/news/[id]';
import * as eventsIndexApi from '../api/events/index';
import * as eventsIdApi from '../api/events/[id]';
import * as apiKeysIndexApi from '../api/api-keys/index';
import * as apiKeysIdApi from '../api/api-keys/[id]';
import * as apiKeysSetPermissionsApi from '../api/api-keys/set-permissions';
import * as telegramConfigApi from '../api/telegram/config';
import * as telegramNotifyApi from '../api/telegram/notify';
import * as telegramWebhookApi from '../api/telegram/webhook';
import * as telegramAdminApi from '../api/telegram/admin';
import * as telegramManageApi from '../api/telegram/manage';
import * as telegramUserApi from '../api/telegram/user';
import * as telegramNotifyFollowersApi from '../api/telegram/notify-followers';
import * as telegramSendPendingDigestApi from '../api/telegram/send-pending-digest';
import * as codeReportsApi from '../api/code-reports';
import * as adminCodeReportsApi from '../api/admin/code-reports/index';
import * as adminCodeReportsResolveApi from '../api/admin/code-reports/[id]/resolve';
import * as gameCommentsApi from '../api/games/[slug]/comments/index';
import * as gameCommentsIdApi from '../api/games/[slug]/comments/[id]';
import * as adminCommentsApi from '../api/admin/comments/index';
import * as adminCommentsApproveApi from '../api/admin/comments/[id]/approve';
import * as adminCommentsRejectApi from '../api/admin/comments/[id]/reject';
import * as codesTodayApi from '../api/codes/today';
import * as cartIndexApi from '../api/cart/index';
import * as cartSyncApi from '../api/cart/sync';
import * as cartItemsApi from '../api/cart/items/index';
import * as cartItemsIdApi from '../api/cart/items/[id]';
import * as userAddressesIndexApi from '../api/user/addresses/index';
import * as userAddressesIdApi from '../api/user/addresses/[id]/index';
import * as userAddressesDefaultApi from '../api/user/addresses/[id]/default';
import * as googleAuthApi from '../api/auth/oauth/google';
import * as searchIndexApi from '../api/search/index';
import * as wishlistIndexApi from '../api/user/wishlist/index';
import * as wishlistToggleApi from '../api/user/wishlist/toggle';
import * as wishlistSyncApi from '../api/user/wishlist/sync';
import { handleOutboundProductRedirect } from '../api/out/[productId]';
import { methodNotAllowedText, type WorkerRouteContext } from './route_types';
import {
  buildLegacyPortalGoneResponse,
  isLegacyGamePortalEnabled,
} from '../services/legacy_gate_service';

/**
 * Handles Sections 9, 12–19 (notifications, download tracking, missions, news,
 * events, system API keys, telegram, code reports, game comments, daily codes)
 * in exact route order before Marketplace Section 20.
 */
export async function handleCommunityAndEngagementRoutes(routeCtx: WorkerRouteContext): Promise<Response | null> {
  const { context, pathname, method } = routeCtx;
  const ctxAny = context as any;

  // 9. /api/notifications/* (Email Notification Hub)
  if (pathname === '/api/notifications/subscribe') {
    if (method === 'OPTIONS') return await notifSubscribeApi.onRequestOptions();
    if (method === 'POST') return await notifSubscribeApi.onRequestPost(ctxAny);
    return await notifSubscribeApi.onRequestGet(ctxAny);
  }

  if (pathname === '/api/notifications/unsubscribe') {
    if (method === 'OPTIONS') return await notifUnsubscribeApi.onRequestOptions();
    if (method === 'GET') return await notifUnsubscribeApi.onRequestGet(ctxAny);
    if (method === 'POST') return await notifUnsubscribeApi.onRequestPost(ctxAny);
  }

  if (pathname === '/api/notifications/subscribers') {
    if (method === 'OPTIONS') return await notifSubscribersApi.onRequestOptions();
    if (method === 'GET') return await notifSubscribersApi.onRequestGet(ctxAny);
    if (method === 'DELETE') return await notifSubscribersApi.onRequestDelete(ctxAny);
  }

  if (pathname === '/api/notifications/settings') {
    if (method === 'OPTIONS') return await notifSettingsApi.onRequestOptions();
    if (method === 'GET') return await notifSettingsApi.onRequestGet(ctxAny);
    if (method === 'POST') return await notifSettingsApi.onRequestPost(ctxAny);
  }

  if (pathname === '/api/notifications/send') {
    if (method === 'OPTIONS') return await notifSendApi.onRequestOptions();
    if (method === 'POST') return await notifSendApi.onRequestPost(ctxAny);
  }

  if (pathname === '/api/notifications/logs') {
    if (method === 'OPTIONS') return await notifLogsApi.onRequestOptions();
    return await notifLogsApi.onRequestGet(ctxAny);
  }

  // 12. /api/track-download (Download click tracking & stats)
  if (pathname === '/api/track-download') {
    if (method === 'OPTIONS') return await trackDownloadApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await trackDownloadApi.onRequestPost(ctxAny);
    if (method === 'GET') return await trackDownloadApi.onRequestGet(ctxAny);
  }

  // 13. Missions System APIs
  if (pathname === '/api/missions') {
    if (method === 'OPTIONS') return await missionsIndexApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await missionsIndexApi.onRequestPost(ctxAny);
    return await missionsIndexApi.onRequestGet(ctxAny);
  }

  if (pathname.startsWith('/api/missions/') && !pathname.startsWith('/api/missions/ai') && !['submit', 'my-submissions', 'submissions', 'pools', 'ai-keys', 'audit-logs'].includes(pathname.replace('/api/missions/', ''))) {
    const missionId = pathname.replace('/api/missions/', '');
    const customContext = { ...context, params: { id: missionId } } as any;
    if (method === 'OPTIONS') return await missionsIdApi.onRequestOptions(customContext);
    if (method === 'PUT' || method === 'PATCH') return await missionsIdApi.onRequestPut(customContext);
    if (method === 'DELETE') return await missionsIdApi.onRequestDelete(customContext);
    return await missionsIdApi.onRequestGet(customContext);
  }

  if (pathname === '/api/missions/submit') {
    if (method === 'OPTIONS') return await missionsSubmitApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await missionsSubmitApi.onRequestPost(ctxAny);
  }

  if (pathname === '/api/missions/my-submissions') {
    if (method === 'OPTIONS') return await missionsMySubmissionsApi.onRequestOptions(ctxAny);
    return await missionsMySubmissionsApi.onRequestGet(ctxAny);
  }

  if (pathname === '/api/missions/submissions') {
    if (method === 'OPTIONS') return await missionsSubmissionsApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await missionsSubmissionsApi.onRequestPost(ctxAny);
    return await missionsSubmissionsApi.onRequestGet(ctxAny);
  }

  if (pathname === '/api/missions/pools') {
    if (method === 'OPTIONS') return await missionsPoolsApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await missionsPoolsApi.onRequestPost(ctxAny);
    if (method === 'DELETE') return await missionsPoolsApi.onRequestDelete(ctxAny);
    return await missionsPoolsApi.onRequestGet(ctxAny);
  }

  if (pathname === '/api/missions/ai/pending') {
    if (method === 'OPTIONS') return await missionsAiPendingApi.onRequestOptions(ctxAny);
    return await missionsAiPendingApi.onRequestGet(ctxAny);
  }

  if (pathname === '/api/missions/ai/review') {
    if (method === 'OPTIONS') return await missionsAiReviewApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await missionsAiReviewApi.onRequestPost(ctxAny);
  }

  if (pathname === '/api/missions/ai-keys') {
    if (method === 'OPTIONS') return await missionsAiKeysApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await missionsAiKeysApi.onRequestPost(ctxAny);
    if (method === 'PUT') return await missionsAiKeysApi.onRequestPut(ctxAny);
    if (method === 'DELETE') return await missionsAiKeysApi.onRequestDelete(ctxAny);
    return await missionsAiKeysApi.onRequestGet(ctxAny);
  }

  if (pathname === '/api/missions/audit-logs') {
    if (method === 'OPTIONS') return await missionsAuditLogsApi.onRequestOptions(ctxAny);
    return await missionsAuditLogsApi.onRequestGet(ctxAny);
  }

  // 14. News Articles CRUD & Scheduling APIs
  if (pathname === '/api/news') {
    if (method === 'OPTIONS') return await newsIndexApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await newsIndexApi.onRequestPost(ctxAny);
    return await newsIndexApi.onRequestGet(ctxAny);
  }

  if (pathname.startsWith('/api/news/') && pathname !== '/api/news') {
    const newsId = pathname.replace('/api/news/', '').trim();
    const customContext = { ...context, params: { id: newsId } } as any;
    if (method === 'OPTIONS') return await newsIdApi.onRequestOptions(customContext);
    if (method === 'PUT' || method === 'PATCH') return await newsIdApi.onRequestPut(customContext);
    if (method === 'DELETE') return await newsIdApi.onRequestDelete(customContext);
    return await newsIdApi.onRequestGet(customContext);
  }

  // 14.1. Game Events CRUD & Review APIs (Sự Kiện Game)
  if (pathname === '/api/events') {
    if (method === 'OPTIONS') return await eventsIndexApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await eventsIndexApi.onRequestPost(ctxAny);
    return await eventsIndexApi.onRequestGet(ctxAny);
  }

  if (pathname.startsWith('/api/events/') && pathname !== '/api/events') {
    const eventId = pathname.replace('/api/events/', '').trim();
    const customContext = { ...context, params: { id: eventId } } as any;
    if (method === 'OPTIONS') return await eventsIdApi.onRequestOptions(customContext);
    if (method === 'PUT' || method === 'PATCH') return await eventsIdApi.onRequestPut(customContext);
    if (method === 'DELETE') return await eventsIdApi.onRequestDelete(customContext);
    return await eventsIdApi.onRequestGet(customContext);
  }

  // 15. System API Keys & Permissions Management
  if (pathname === '/api/api-keys') {
    if (method === 'OPTIONS') return await apiKeysIndexApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await apiKeysIndexApi.onRequestPost(ctxAny);
    return await apiKeysIndexApi.onRequestGet(ctxAny);
  }

  if (pathname === '/api/api-keys/set-permissions') {
    if (method === 'OPTIONS') return await apiKeysSetPermissionsApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await apiKeysSetPermissionsApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname.startsWith('/api/api-keys/') && pathname !== '/api/api-keys') {
    const keyId = pathname.replace('/api/api-keys/', '').trim();
    const customContext = { ...context, params: { id: keyId } } as any;
    if (method === 'OPTIONS') return await apiKeysIdApi.onRequestOptions(customContext);
    if (method === 'PATCH' || method === 'PUT') return await apiKeysIdApi.onRequestPatch(customContext);
    if (method === 'POST') return await apiKeysIdApi.onRequestPost(customContext);
    if (method === 'DELETE') return await apiKeysIdApi.onRequestDelete(customContext);
  }

  // 16. Telegram Bot Integration APIs
  if (pathname === '/api/telegram/config') {
    if (method === 'OPTIONS') return await telegramConfigApi.onRequestOptions();
    return await telegramConfigApi.onRequestGet(ctxAny);
  }

  if (pathname === '/api/telegram/notify') {
    if (method === 'OPTIONS') return await telegramNotifyApi.onRequestOptions();
    if (method === 'POST') return await telegramNotifyApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/telegram/webhook') {
    if (method === 'OPTIONS') return await telegramWebhookApi.onRequestOptions();
    if (method === 'POST') return await telegramWebhookApi.onRequestPost(ctxAny);
    return await telegramWebhookApi.onRequestGet();
  }

  if (pathname === '/api/telegram/admin') {
    if (method === 'OPTIONS') return await telegramAdminApi.onRequestOptions();
    if (method === 'GET') return await telegramAdminApi.onRequestGet(ctxAny);
    if (method === 'POST') return await telegramAdminApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/telegram/manage') {
    if (method === 'OPTIONS') return await telegramManageApi.onRequestOptions();
    if (method === 'POST') return await telegramManageApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/telegram/user') {
    if (method === 'OPTIONS') return await telegramUserApi.onRequestOptions();
    if (method === 'GET') return await telegramUserApi.onRequestGet(ctxAny);
    if (method === 'POST') return await telegramUserApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/telegram/notify-followers') {
    if (method === 'OPTIONS') return await telegramNotifyFollowersApi.onRequestOptions();
    if (method === 'POST') return await telegramNotifyFollowersApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/telegram/send-pending-digest') {
    if (method === 'OPTIONS') return await telegramSendPendingDigestApi.onRequestOptions();
    if (method === 'POST') return await telegramSendPendingDigestApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  // 17. Feature 1: Code Reports API (1-Tap Giftcode Error Reports)
  if (pathname === '/api/code-reports') {
    if (method === 'OPTIONS') return await codeReportsApi.onRequestOptions(ctxAny);
    if (!isLegacyGamePortalEnabled(routeCtx.env)) {
      return buildLegacyPortalGoneResponse();
    }
    if (method === 'POST') return await codeReportsApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/admin/code-reports') {
    if (method === 'OPTIONS') return await adminCodeReportsApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await adminCodeReportsApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  const matchCodeReportResolve = pathname.match(/^\/api\/admin\/code-reports\/([^/]+)\/resolve$/);
  if (matchCodeReportResolve) {
    context.params = { ...(context.params || {}), id: matchCodeReportResolve[1] };
    if (method === 'OPTIONS') return await adminCodeReportsResolveApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await adminCodeReportsResolveApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  // 18. Feature 2: Game Comments & Community Reviews API
  const matchGameComments = pathname.match(/^\/api\/games\/([^/]+)\/comments$/);
  if (matchGameComments) {
    context.params = { ...(context.params || {}), slug: matchGameComments[1] };
    if (method === 'OPTIONS') return await gameCommentsApi.onRequestOptions(ctxAny);
    if (method === 'GET') {
      if (!isLegacyGamePortalEnabled(routeCtx.env)) return buildLegacyPortalGoneResponse();
      return await gameCommentsApi.onRequestGet(ctxAny);
    }
    if (method === 'POST') return await gameCommentsApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchGameCommentsId = pathname.match(/^\/api\/games\/([^/]+)\/comments\/([^/]+)$/);
  if (matchGameCommentsId) {
    context.params = { ...(context.params || {}), slug: matchGameCommentsId[1], id: matchGameCommentsId[2] };
    if (method === 'OPTIONS') return await gameCommentsIdApi.onRequestOptions(ctxAny);
    if (method === 'PUT') return await gameCommentsIdApi.onRequestPut(ctxAny);
    if (method === 'DELETE') return await gameCommentsIdApi.onRequestDelete(ctxAny);
    return methodNotAllowedText();
  }

  if (pathname === '/api/admin/comments') {
    if (method === 'OPTIONS') return await adminCommentsApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await adminCommentsApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  const matchCommentApprove = pathname.match(/^\/api\/admin\/comments\/([^/]+)\/approve$/);
  if (matchCommentApprove) {
    context.params = { ...(context.params || {}), id: matchCommentApprove[1] };
    if (method === 'OPTIONS') return await adminCommentsApproveApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await adminCommentsApproveApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  const matchCommentReject = pathname.match(/^\/api\/admin\/comments\/([^/]+)\/reject$/);
  if (matchCommentReject) {
    context.params = { ...(context.params || {}), id: matchCommentReject[1] };
    if (method === 'OPTIONS') return await adminCommentsRejectApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await adminCommentsRejectApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  // 19. Feature 3: Daily Codes API (Mã Hôm Nay)
  if (pathname === '/api/codes/today') {
    if (method === 'OPTIONS') return await codesTodayApi.onRequestOptions(ctxAny);
    if (!isLegacyGamePortalEnabled(routeCtx.env)) {
      return buildLegacyPortalGoneResponse();
    }
    if (method === 'GET') return await codesTodayApi.onRequestGet(ctxAny);
    return methodNotAllowedText();
  }

  return null;
}

/**
 * Handles Sections 21–25: Cart, User Addresses, Google OAuth, Search, User Wishlist.
 * Executed right before the unknown /api 404 fallback.
 */
export async function handleCustomerExperienceRoutes(routeCtx: WorkerRouteContext): Promise<Response | null> {
  const { context, pathname, method } = routeCtx;
  const ctxAny = context as any;

  // 21. Cart API (Customer Experience)
  if (pathname === '/api/cart') {
    if (method === 'OPTIONS' && cartIndexApi.onRequestOptions) return await cartIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET' && cartIndexApi.onRequestGet) return await cartIndexApi.onRequestGet(ctxAny);
    if (method === 'DELETE' && cartIndexApi.onRequestDelete) return await cartIndexApi.onRequestDelete(ctxAny);
  }
  if (pathname === '/api/cart/sync') {
    if (method === 'OPTIONS' && cartSyncApi.onRequestOptions) return await cartSyncApi.onRequestOptions(ctxAny);
    if (method === 'POST' && cartSyncApi.onRequestPost) return await cartSyncApi.onRequestPost(ctxAny);
  }
  if (pathname === '/api/cart/items') {
    if (method === 'OPTIONS' && cartItemsApi.onRequestOptions) return await cartItemsApi.onRequestOptions(ctxAny);
    if (method === 'POST' && cartItemsApi.onRequestPost) return await cartItemsApi.onRequestPost(ctxAny);
  }
  if (pathname.startsWith('/api/cart/items/')) {
    const itemId = pathname.replace('/api/cart/items/', '').trim();
    const itemContext = { ...context, params: { id: itemId } } as any;
    if (method === 'OPTIONS' && cartItemsIdApi.onRequestOptions) return await cartItemsIdApi.onRequestOptions(itemContext);
    if (method === 'PUT' && cartItemsIdApi.onRequestPut) return await cartItemsIdApi.onRequestPut(itemContext);
    if (method === 'DELETE' && cartItemsIdApi.onRequestDelete) return await cartItemsIdApi.onRequestDelete(itemContext);
  }

  // 22. User Addresses API (Customer Experience)
  if (pathname === '/api/user/addresses') {
    if (method === 'OPTIONS' && userAddressesIndexApi.onRequestOptions) return await userAddressesIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET' && userAddressesIndexApi.onRequestGet) return await userAddressesIndexApi.onRequestGet(ctxAny);
    if (method === 'POST' && userAddressesIndexApi.onRequestPost) return await userAddressesIndexApi.onRequestPost(ctxAny);
  }
  if (pathname.match(/^\/api\/user\/addresses\/([^/]+)\/default$/)) {
    const addrMatch = pathname.match(/^\/api\/user\/addresses\/([^/]+)\/default$/);
    const addrContext = { ...context, params: { id: addrMatch ? addrMatch[1] : '' } } as any;
    if (method === 'OPTIONS' && userAddressesDefaultApi.onRequestOptions) return await userAddressesDefaultApi.onRequestOptions(addrContext);
    if (method === 'POST' && userAddressesDefaultApi.onRequestPost) return await userAddressesDefaultApi.onRequestPost(addrContext);
  }
  if (pathname.startsWith('/api/user/addresses/') && !pathname.endsWith('/default')) {
    const addrId = pathname.replace('/api/user/addresses/', '').trim();
    const addrContext = { ...context, params: { id: addrId } } as any;
    if (method === 'OPTIONS' && userAddressesIdApi.onRequestOptions) return await userAddressesIdApi.onRequestOptions(addrContext);
    if (method === 'PUT' && userAddressesIdApi.onRequestPut) return await userAddressesIdApi.onRequestPut(addrContext);
    if (method === 'DELETE' && userAddressesIdApi.onRequestDelete) return await userAddressesIdApi.onRequestDelete(addrContext);
  }

  // 23. Google OAuth API
  if (pathname === '/api/auth/oauth/google') {
    if (method === 'OPTIONS' && googleAuthApi.onRequestOptions) return await googleAuthApi.onRequestOptions(ctxAny);
    if (method === 'POST' && googleAuthApi.onRequestPost) return await googleAuthApi.onRequestPost(ctxAny);
  }

  // 24. Search API
  if (pathname === '/api/search') {
    if (method === 'OPTIONS' && searchIndexApi.onRequestOptions) return await searchIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET' && searchIndexApi.onRequestGet) return await searchIndexApi.onRequestGet(ctxAny);
  }

  // 25. User Wishlist API
  if (pathname === '/api/user/wishlist') {
    if (method === 'OPTIONS' && wishlistIndexApi.onRequestOptions) return await wishlistIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET' && wishlistIndexApi.onRequestGet) return await wishlistIndexApi.onRequestGet(ctxAny);
    if (method === 'DELETE' && wishlistIndexApi.onRequestDelete) return await wishlistIndexApi.onRequestDelete(ctxAny);
  }
  if (pathname === '/api/user/wishlist/toggle') {
    if (method === 'OPTIONS' && wishlistToggleApi.onRequestOptions) return await wishlistToggleApi.onRequestOptions(ctxAny);
    if (method === 'POST' && wishlistToggleApi.onRequestPost) return await wishlistToggleApi.onRequestPost(ctxAny);
  }
  if (pathname === '/api/user/wishlist/sync') {
    if (method === 'OPTIONS' && wishlistSyncApi.onRequestOptions) return await wishlistSyncApi.onRequestOptions(ctxAny);
    if (method === 'POST' && wishlistSyncApi.onRequestPost) return await wishlistSyncApi.onRequestPost(ctxAny);
  }

  // 26. Outbound Affiliate / External Marketplace Redirect (GET & HEAD /api/out/:productId)
  const outMatch = pathname.match(/^\/api\/out\/([^/]+)$/);
  if (outMatch) {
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
    if (method === 'GET' || method === 'HEAD') {
      return await handleOutboundProductRedirect(routeCtx.request, routeCtx.env, routeCtx.ctx, decodeURIComponent(outMatch[1]));
    }
    return new Response(JSON.stringify({ success: false, error: 'Method Not Allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json', Allow: 'GET, HEAD, OPTIONS' },
    });
  }

  return null;
}
