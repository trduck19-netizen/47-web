/**
 * Admin Full-Governance API for Seller Discord Bots (Mode 1 Platform + Mode 2 BYO)
 * Scope: SELLER_DISCORD_BOT_MANAGE (Tier-0 strict or ADMIN_FULL)
 *
 * - GET  /api/admin/seller-discord-bots
 * - PUT  /api/admin/seller-discord-bots/policy
 * - POST /api/admin/seller-discord-bots/sync-platform-commands
 * - POST /api/admin/seller-discord-bots/:sellerId/:action  (approve | reject | lock | unlock | unlink_guild)
 */

import { logAdminAudit } from '../../../services/d1_service';
import { sanitizeDiscordText } from '../../../services/discord_crypto_utils';
import { verifyAdminAuth } from '../../../services/mission_service';
import {
  SellerDiscordBotRow,
  SellerDiscordGuildLinkRow,
  SellerDiscordServiceEnv,
  buildDiscordWebhookEndpointUrl,
  discordRegisterGlobalCommands,
  getPlatformDiscordConfigStatus,
  getSellerDiscordBotGlobalPolicy,
  invalidateDiscordByoCache,
  setSellerDiscordBotGlobalPolicy,
} from '../../../services/seller_discord_bot_service';

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Key, X-Sync-Key, X-Api-Key',
};

function jsonRes(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS });
}

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export async function handleAdminSellerDiscordBotsRequest(
  context: { request: Request; env: SellerDiscordServiceEnv },
  segments: string[]
): Promise<Response> {
  const { request, env } = context;
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (!env.DB) return jsonRes({ success: false, error: 'Database not ready' }, 500);

  // ISSUE-424: Auth BEFORE any business logic
  const auth = await verifyAdminAuth(request, env as any, 'SELLER_DISCORD_BOT_MANAGE');
  if (!auth.authorized) {
    return jsonRes(
      { success: false, code: 'UNAUTHORIZED', error: auth.error || 'Missing SELLER_DISCORD_BOT_MANAGE scope.' },
      auth.statusCode || 401
    );
  }
  const adminActor = auth.adminName || auth.adminId || 'Admin';

  // Always generate Discord Interactions Endpoint URLs on canonical public Shop domain (never admin-* host)
  const origin = String((env as any)?.PUBLIC_SHOP_ORIGIN || 'https://universal-mall-shop.pages.dev').replace(/\/+$/, '');

  // 1. GET /api/admin/seller-discord-bots
  if (method === 'GET' && segments.length === 0) {
    const [policy, botsRes, guildsRes] = await Promise.all([
      getSellerDiscordBotGlobalPolicy(env.DB),
      env.DB
        .prepare(
          `SELECT b.*, s.name AS seller_name, s.slug AS seller_slug, s.status AS seller_status
           FROM seller_discord_bots b
           LEFT JOIN sellers s ON s.id = b.seller_id
           ORDER BY b.updated_at DESC
           LIMIT 200`
        )
        .all<SellerDiscordBotRow & { seller_name?: string; seller_slug?: string; seller_status?: string }>(),
      env.DB
        .prepare(
          `SELECT gl.*, s.name AS seller_name, s.slug AS seller_slug
           FROM seller_discord_guild_links gl
           LEFT JOIN sellers s ON s.id = gl.seller_id
           WHERE gl.is_active = 1
           ORDER BY gl.linked_at DESC
           LIMIT 200`
        )
        .all<SellerDiscordGuildLinkRow & { seller_name?: string; seller_slug?: string }>(),
    ]);

    const bots = (botsRes.results || []).map((b) => ({
      seller_id: b.seller_id,
      seller_name: b.seller_name || b.seller_id,
      seller_slug: b.seller_slug || '',
      seller_status: b.seller_status || 'UNKNOWN',
      mode: b.mode,
      bot_public_id: b.bot_public_id,
      interactions_endpoint_url: b.bot_public_id ? buildDiscordWebhookEndpointUrl(origin, b.bot_public_id) : null,
      application_id: b.application_id,
      bot_token_prefix: b.bot_token_prefix,
      bot_username: b.bot_username,
      is_enabled: Number(b.is_enabled) === 1,
      approval_status: b.approval_status,
      approval_note: b.approval_note,
      admin_locked: Number(b.admin_locked) === 1,
      admin_lock_reason: b.admin_lock_reason,
      total_bot_orders: Number(b.total_bot_orders || 0),
      total_bot_revenue_vnd: Number(b.total_bot_revenue_vnd || 0),
      commands_synced_at: b.commands_synced_at,
      last_interaction_at: b.last_interaction_at,
      updated_at: b.updated_at,
    }));

    return jsonRes({
      success: true,
      platform_bot: {
        ...getPlatformDiscordConfigStatus(env),
        interactions_endpoint_url: `${origin.replace(/\/+$/, '')}/api/webhooks/discord/platform`,
      },
      policy,
      bots,
      guild_links: guildsRes.results || [],
    });
  }

  // 2. PUT /api/admin/seller-discord-bots/policy
  if (method === 'PUT' && segments.length === 1 && segments[0] === 'policy') {
    let body: any;
    try {
      body = await request.json();
    } catch {
      return jsonRes({ success: false, error: 'Invalid JSON' }, 400);
    }
    const nextPolicy = await setSellerDiscordBotGlobalPolicy(env.DB, {
      ...(typeof body.global_enabled === 'boolean' ? { global_enabled: body.global_enabled } : {}),
      ...(typeof body.require_approval === 'boolean' ? { require_approval: body.require_approval } : {}),
      ...(typeof body.byo_require_pro === 'boolean' ? { byo_require_pro: body.byo_require_pro } : {}),
    });
    await logAdminAudit(env.DB, {
      actorName: adminActor,
      action: 'ADMIN_UPDATE_DISCORD_BOT_POLICY',
      targetId: 'seller_discord_bots_policy',
      details: nextPolicy,
    }).catch(() => {});
    return jsonRes({ success: true, policy: nextPolicy });
  }

  // 3. POST /api/admin/seller-discord-bots/sync-platform-commands
  if (method === 'POST' && segments.length === 1 && segments[0] === 'sync-platform-commands') {
    const plat = getPlatformDiscordConfigStatus(env);
    if (!plat.configured || !plat.app_id || !env.DISCORD_PLATFORM_BOT_TOKEN) {
      return jsonRes(
        {
          success: false,
          code: 'DISCORD_PLATFORM_BOT_NOT_CONFIGURED',
          error: 'Missing one or more required variables: DISCORD_PLATFORM_APP_ID, DISCORD_PLATFORM_PUBLIC_KEY, DISCORD_PLATFORM_BOT_TOKEN.',
        },
        503
      );
    }
    const syncRes = await discordRegisterGlobalCommands(plat.app_id, String(env.DISCORD_PLATFORM_BOT_TOKEN).trim(), true);
    if (!syncRes.ok) {
      return jsonRes({ success: false, code: 'DISCORD_SYNC_FAILED', error: syncRes.error || 'Sync failed' }, 502);
    }
    await logAdminAudit(env.DB, {
      actorName: adminActor,
      action: 'ADMIN_SYNC_DISCORD_PLATFORM_COMMANDS',
      targetId: plat.app_id,
      details: { commands_count: syncRes.count },
    }).catch(() => {});
    return jsonRes({ success: true, commands_count: syncRes.count });
  }

  // 4. POST /api/admin/seller-discord-bots/:sellerId/:action
  if (method === 'POST' && segments.length === 2) {
    const sellerId = decodeURIComponent(segments[0] || '').trim();
    const action = String(segments[1] || '').trim().toLowerCase();
    let body: any = {};
    try {
      body = await request.json();
    } catch {}

    const bot = await env.DB
      .prepare('SELECT * FROM seller_discord_bots WHERE seller_id = ? LIMIT 1')
      .bind(sellerId)
      .first<SellerDiscordBotRow>();
    const nowIso = new Date().toISOString();
    const actor = adminActor;

    if (action === 'unlink_guild') {
      const guildId = String(body?.guild_id || '').trim();
      if (!guildId) return jsonRes({ success: false, error: 'Missing guild_id' }, 400);
      await env.DB
        .prepare(`UPDATE seller_discord_guild_links SET is_active = 0 WHERE seller_id = ? AND guild_id = ?`)
        .bind(sellerId, guildId)
        .run();
      await logAdminAudit(env.DB, {
        actorName: adminActor,
        action: 'ADMIN_UNLINK_DISCORD_GUILD',
        targetId: `${sellerId}:${guildId}`,
      }).catch(() => {});
      return jsonRes({ success: true, seller_id: sellerId, guild_id: guildId });
    }

    if (!bot) return jsonRes({ success: false, error: 'Bot record not found' }, 404);

    if (action === 'approve') {
      await env.DB
        .prepare(
          `UPDATE seller_discord_bots
           SET approval_status = 'APPROVED', approval_note = ?, approved_by = ?, approved_at = ?, updated_at = ?
           WHERE seller_id = ?`
        )
        .bind(sanitizeDiscordText(body?.note || '', 200) || null, actor, nowIso, nowIso, sellerId)
        .run();
    } else if (action === 'reject') {
      await env.DB
        .prepare(
          `UPDATE seller_discord_bots
           SET approval_status = 'REJECTED', approval_note = ?, approved_by = ?, approved_at = ?, updated_at = ?
           WHERE seller_id = ?`
        )
        .bind(sanitizeDiscordText(body?.note || 'Rejected by admin', 200), actor, nowIso, nowIso, sellerId)
        .run();
    } else if (action === 'lock') {
      await env.DB
        .prepare(
          `UPDATE seller_discord_bots
           SET admin_locked = 1, admin_lock_reason = ?, admin_locked_by = ?, admin_locked_at = ?, updated_at = ?
           WHERE seller_id = ?`
        )
        .bind(sanitizeDiscordText(body?.reason || 'Locked by admin', 200), actor, nowIso, nowIso, sellerId)
        .run();
    } else if (action === 'unlock') {
      await env.DB
        .prepare(
          `UPDATE seller_discord_bots
           SET admin_locked = 0, admin_lock_reason = NULL, updated_at = ?
           WHERE seller_id = ?`
        )
        .bind(nowIso, sellerId)
        .run();
    } else {
      return jsonRes({ success: false, error: 'Unsupported admin action' }, 400);
    }

    invalidateDiscordByoCache(bot.bot_public_id);
    await logAdminAudit(env.DB, {
      actorName: adminActor,
      action: `ADMIN_DISCORD_BOT_${action.toUpperCase()}`,
      targetId: sellerId,
      details: { bot_public_id: bot.bot_public_id },
    }).catch(() => {});

    return jsonRes({ success: true, seller_id: sellerId, action });
  }

  return jsonRes({ success: false, error: 'Route not found' }, 404);
}
