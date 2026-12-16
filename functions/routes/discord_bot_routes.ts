/**
 * Sub-router for Dual-Mode Serverless Discord Sales Bot endpoints (ISSUE-429 pattern: returns Response | null).
 * Mounted inside `functions/routes/seller_gateways_routes.ts` so `functions/_worker.ts` stays untouched (+0 lines).
 */

import * as adminSellerDiscordBotsApi from '../api/admin/seller-discord-bots/index';
import * as sellerDiscordBotActionsApi from '../api/seller/discord-bot/actions';
import * as sellerDiscordBotIndexApi from '../api/seller/discord-bot/index';
import * as discordPlatformWebhookApi from '../api/webhooks/discord/platform';
import * as discordSellerWebhookApi from '../api/webhooks/discord/seller/[botPublicId]';
import { methodNotAllowedText, type WorkerRouteContext } from './route_types';

export async function handleDiscordBotRoutes(routeCtx: WorkerRouteContext): Promise<Response | null> {
  const { context, pathname, method } = routeCtx;
  const ctxAny = context as any;

  // Mode 1: Platform Shared Discord Interactions Endpoint
  if (pathname === '/api/webhooks/discord/platform') {
    if (method === 'OPTIONS') return await discordPlatformWebhookApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await discordPlatformWebhookApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  // Mode 2: Per-Seller BYO Discord Interactions Endpoint
  const matchByoWebhook = pathname.match(/^\/api\/webhooks\/discord\/seller\/([^/]+)$/);
  if (matchByoWebhook) {
    context.params = { ...(context.params || {}), botPublicId: matchByoWebhook[1] };
    if (method === 'OPTIONS') return await discordSellerWebhookApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await discordSellerWebhookApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  // Seller Portal Discord Bot Config
  if (pathname === '/api/seller/discord-bot') {
    if (method === 'OPTIONS') return await sellerDiscordBotIndexApi.onRequestOptions(ctxAny);
    if (method === 'GET') return await sellerDiscordBotIndexApi.onRequestGet(ctxAny);
    if (method === 'PUT') return await sellerDiscordBotIndexApi.onRequestPut(ctxAny);
    if (method === 'DELETE') return await sellerDiscordBotIndexApi.onRequestDelete(ctxAny);
    return methodNotAllowedText();
  }

  // Seller Portal Discord Bot Actions
  if (pathname === '/api/seller/discord-bot/actions') {
    if (method === 'OPTIONS') return await sellerDiscordBotActionsApi.onRequestOptions(ctxAny);
    if (method === 'POST') return await sellerDiscordBotActionsApi.onRequestPost(ctxAny);
    return methodNotAllowedText();
  }

  // Admin Full-Governance Discord Bots API
  if (pathname === '/api/admin/seller-discord-bots' || pathname.startsWith('/api/admin/seller-discord-bots/')) {
    const tail = pathname.slice('/api/admin/seller-discord-bots'.length).replace(/^\/+/, '');
    const segments = tail ? tail.split('/').filter(Boolean) : [];
    return await adminSellerDiscordBotsApi.handleAdminSellerDiscordBotsRequest(ctxAny, segments);
  }

  return null;
}
