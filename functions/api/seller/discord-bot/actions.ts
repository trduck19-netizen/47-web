/**
 * Seller Discord Bot Actions API (OWNER Interactive Web Session Only)
 * POST /api/seller/discord-bot/actions
 * Actions:
 *   - generate_link_token: creates a 10-minute one-time `/link-shop PUM-XXXX-XXXX` code
 *   - unlink_guild: deactivates a linked guild owned by this seller
 *   - sync_commands: registers the 6 Slash Commands on the seller's BYO Discord Bot
 *   - test_owner_webhook: sends a test Embed to the seller's configured Discord Webhook
 */

import { isValidDiscordWebhookUrl } from '../../../services/discord_crypto_utils';
import {
  SellerDiscordBotRow,
  SellerDiscordServiceEnv,
  discordRegisterGlobalCommands,
  discordSendOwnerWebhook,
  generateDiscordShopLinkToken,
  getSellerDiscordBotGlobalPolicy,
} from '../../../services/seller_discord_bot_service';
import { decryptGatewaySecret } from '../../../services/seller_gateway_shared';
import { verifyStoreApiAccess } from '../../../services/store_api_service';

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
};

function jsonRes(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS });
}

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestPost: PagesFunction<SellerDiscordServiceEnv> = async (context) => {
  const { request, env } = context;
  if (!env.DB) return jsonRes({ success: false, error: 'Database not ready' }, 500);

  // ISSUE-424: Auth BEFORE policy/business gates
  const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
  if (!storeAuth.authorized || !storeAuth.seller) {
    return jsonRes({ success: false, error: storeAuth.error || 'Unauthorized' }, storeAuth.status || 403);
  }
  if (storeAuth.authType !== 'MEMBER_SESSION') {
    return jsonRes({ success: false, code: 'INTERACTIVE_SESSION_REQUIRED', error: 'Interactive Web session required.' }, 403);
  }

  const seller = storeAuth.seller;
  if (seller.status !== 'ACTIVE' || Number((seller as any).fraud_banned || 0) === 1) {
    return jsonRes({ success: false, code: 'SELLER_NOT_ACTIVE', error: 'Only ACTIVE stores can perform Discord Bot actions.' }, 403);
  }

  const policy = await getSellerDiscordBotGlobalPolicy(env.DB);
  if (!policy.global_enabled) {
    return jsonRes({ success: false, code: 'DISCORD_BOT_GLOBAL_DISABLED', error: 'Platform-wide Discord Bot feature is currently disabled.' }, 503);
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return jsonRes({ success: false, error: 'Invalid JSON payload' }, 400);
  }

  const action = String(body?.action || '').trim().toLowerCase();

  if (action === 'generate_link_token') {
    const token = await generateDiscordShopLinkToken({
      db: env.DB,
      sellerId: seller.id,
      memberId: String(storeAuth.memberId || seller.owner_member_id),
    });
    return jsonRes({
      success: true,
      action,
      code: token.code,
      command: `/link-shop code:${token.code}`,
      expires_at: token.expires_at,
    });
  }

  if (action === 'unlink_guild') {
    const guildId = String(body?.guild_id || '').trim();
    if (!guildId) return jsonRes({ success: false, error: 'Missing guild_id' }, 400);
    await env.DB
      .prepare(`UPDATE seller_discord_guild_links SET is_active = 0 WHERE seller_id = ? AND guild_id = ?`)
      .bind(seller.id, guildId)
      .run();
    return jsonRes({ success: true, action, guild_id: guildId });
  }

  if (action === 'sync_commands') {
    const bot = await env.DB
      .prepare('SELECT * FROM seller_discord_bots WHERE seller_id = ? LIMIT 1')
      .bind(seller.id)
      .first<SellerDiscordBotRow>();
    if (!bot || !bot.application_id || !bot.bot_token_encrypted) {
      return jsonRes({ success: false, code: 'BYO_BOT_NOT_CONFIGURED', error: 'Please save your BYO Bot configuration before syncing commands.' }, 400);
    }
    if (Number(bot.admin_locked || 0) === 1) {
      return jsonRes({ success: false, code: 'DISCORD_BOT_ADMIN_LOCKED', error: 'This store Discord Bot has been locked by Platform Admin.' }, 403);
    }
    let token = '';
    try {
      token = await decryptGatewaySecret(bot.bot_token_encrypted, env.MARKETPLACE_CODE_KEY);
    } catch {
      return jsonRes({ success: false, code: 'DISCORD_SECRET_DECRYPT_FAILED', error: 'Unable to decrypt Bot Token. Please save a new Bot Token configuration.' }, 500);
    }
    if (!token) {
      return jsonRes({ success: false, code: 'DISCORD_SECRET_DECRYPT_FAILED', error: 'Decrypted Bot Token is empty. Please update your Bot Token.' }, 400);
    }
    const syncRes = await discordRegisterGlobalCommands(bot.application_id, token, false);
    if (!syncRes.ok) {
      return jsonRes({ success: false, code: 'DISCORD_SYNC_FAILED', error: syncRes.error || 'Sync failed' }, 502);
    }
    const nowIso = new Date().toISOString();
    await env.DB
      .prepare(`UPDATE seller_discord_bots SET commands_synced_at = ?, last_error = NULL, updated_at = ? WHERE seller_id = ?`)
      .bind(nowIso, nowIso, seller.id)
      .run();
    return jsonRes({ success: true, action, commands_count: syncRes.count, commands_synced_at: nowIso });
  }

  if (action === 'test_owner_webhook') {
    const bot = await env.DB
      .prepare('SELECT admin_locked, owner_webhook_url_encrypted FROM seller_discord_bots WHERE seller_id = ? LIMIT 1')
      .bind(seller.id)
      .first<{ admin_locked: number | null; owner_webhook_url_encrypted: string | null }>();
    if (Number(bot?.admin_locked || 0) === 1) {
      return jsonRes({ success: false, code: 'DISCORD_BOT_ADMIN_LOCKED', error: 'This store Discord Bot has been locked by Platform Admin.' }, 403);
    }
    if (!bot?.owner_webhook_url_encrypted) {
      return jsonRes({ success: false, code: 'OWNER_WEBHOOK_NOT_CONFIGURED', error: 'Notification Discord Webhook is not configured.' }, 400);
    }
    let url = '';
    try {
      url = await decryptGatewaySecret(bot.owner_webhook_url_encrypted, env.MARKETPLACE_CODE_KEY);
    } catch {
      return jsonRes({ success: false, code: 'DISCORD_SECRET_DECRYPT_FAILED', error: 'Unable to decrypt Discord Webhook URL. Please save your configuration again.' }, 500);
    }
    if (!isValidDiscordWebhookUrl(url)) {
      return jsonRes({ success: false, code: 'INVALID_DISCORD_WEBHOOK_URL', error: 'Invalid Discord Webhook URL.' }, 400);
    }
    const sent = await discordSendOwnerWebhook(url, {
      title: `Webhook Connection Test — ${seller.name}`,
      description: 'Your store order, stock, and 24h warranty SLA notification channel is connected!',
      color: 0x10b981,
      timestamp: new Date().toISOString(),
    });
    if (!sent.ok) {
      return jsonRes({ success: false, code: 'DISCORD_WEBHOOK_FAILED', error: sent.error || 'Webhook failed' }, 502);
    }
    return jsonRes({ success: true, action });
  }

  return jsonRes({ success: false, error: 'Unsupported action' }, 400);
};
