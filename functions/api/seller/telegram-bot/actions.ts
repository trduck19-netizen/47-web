/**
 * Seller Telegram Bot Quick Actions API (OWNER only)
 * POST /api/seller/telegram-bot/actions
 * - action: 'test_owner_notify' | 'sync_webhook' | 'toggle_product_visibility'
 */

import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { decryptGatewaySecret } from '../../../services/seller_gateway_shared';
import {
  SellerTelegramBotRow,
  SellerTelegramServiceEnv,
  ensureSellerTelegramBotSchema,
  escapeTelegramHtml,
  getSellerTelegramBotGlobalPolicy,
  listSellerProductsWithTelegramChannels,
  normalizeCheckoutMode,
  syncBotWebhookAndMenu,
  telegramSendMessage,
} from '../../../services/seller_telegram_bot_service';
import { secureRandomFloat } from '../../../services/secure_random';

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
};

const TEST_NOTIFY_MAX_PER_WINDOW = 5;

export function resetTestNotifyRateLimitForTest() {
  // Rate limit is now durably tracked in D1 security_logs; kept as no-op export for test compatibility.
}

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestPost: PagesFunction<SellerTelegramServiceEnv> = async (context) => {
  const { request, env } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database not ready' }), {
        status: 500,
        headers: CORS_HEADERS,
      });
    }
    await ensureSellerTelegramBotSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Only the Store Owner (OWNER) can perform Telegram Bot actions.' }),
        { status: storeAuth.status || 403, headers: CORS_HEADERS }
      );
    }

    const seller = storeAuth.seller;
    const body = (await request.json().catch(() => null)) as Record<string, any> | null;
    const action = String(body?.action || '').trim();

    const policy = await getSellerTelegramBotGlobalPolicy(env.DB);
    if (seller.status !== 'ACTIVE' || Number((seller as any).fraud_banned || 0) === 1) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SELLER_NOT_ACTIVE',
          error: 'Only active (ACTIVE), non-banned stores can operate the Telegram Bot.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const bot = await env.DB.prepare('SELECT * FROM seller_telegram_bots WHERE seller_id = ? LIMIT 1')
      .bind(seller.id)
      .first<SellerTelegramBotRow>();

    if (bot && Number(bot.admin_locked) === 1) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'BOT_ADMIN_LOCKED',
          error: 'This store Telegram Bot has been locked by Platform Admin.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    if (action === 'toggle_product_visibility') {
      const productId = String(body?.product_id || '').trim();
      const visible = Boolean(body?.bot_visible);
      if (!productId) {
        return new Response(JSON.stringify({ success: false, error: 'Missing product_id.' }), {
          status: 400,
          headers: CORS_HEADERS,
        });
      }
      const ownProd = await env.DB.prepare(
        'SELECT id FROM seller_products WHERE id = ? AND seller_id = ? AND deleted_at IS NULL LIMIT 1'
      )
        .bind(productId, seller.id)
        .first<{ id: string }>();
      if (!ownProd) {
        return new Response(JSON.stringify({ success: false, error: 'Product not found in your store.' }), {
          status: 404,
          headers: CORS_HEADERS,
        });
      }

      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO seller_telegram_product_overrides (seller_id, product_id, bot_visible, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(seller_id, product_id) DO UPDATE SET
           bot_visible = excluded.bot_visible,
           updated_at = excluded.updated_at`
      )
        .bind(seller.id, productId, visible ? 1 : 0, nowIso)
        .run();

      const products = await listSellerProductsWithTelegramChannels(
        env.DB,
        seller.id,
        normalizeCheckoutMode(bot?.checkout_mode)
      );
      const updated = products.find((p) => p.id === productId) || null;
      return new Response(
        JSON.stringify({
          success: true,
          product: updated,
          channel_summary: {
            total: products.length,
            bot_chat_direct: products.filter((p) => p.channel_mode === 'BOT_CHAT_DIRECT').length,
            mini_app_redirect: products.filter((p) => p.channel_mode === 'MINI_APP_REDIRECT').length,
            hidden: products.filter((p) => p.channel_mode === 'HIDDEN').length,
          },
          effective_channel_summary: {
            total: products.length,
            bot_chat_direct: products.filter((p) => (p.effective_channel_mode || p.channel_mode) === 'BOT_CHAT_DIRECT').length,
            mini_app_redirect: products.filter((p) => (p.effective_channel_mode || p.channel_mode) === 'MINI_APP_REDIRECT').length,
            hidden: products.filter((p) => (p.effective_channel_mode || p.channel_mode) === 'HIDDEN').length,
          },
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    if (!bot) {
      return new Response(
        JSON.stringify({ success: false, code: 'BOT_NOT_CONFIGURED', error: 'Store has not connected a Telegram Bot yet.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (!policy.global_enabled) {
      return new Response(
        JSON.stringify({ success: false, code: 'GLOBAL_DISABLED', error: 'Telegram Bot feature is currently disabled by Admin.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    if (action === 'test_owner_notify') {
      if (bot.approval_status === 'REJECTED') {
        return new Response(
          JSON.stringify({ success: false, code: 'BOT_REJECTED', error: 'Bot approval was rejected and cannot send test messages.' }),
          { status: 403, headers: CORS_HEADERS }
        );
      }
      // §4(a): Strictly restrict test_owner_notify to the saved owner_notify_chat_id on this seller's bot (never arbitrary body chat_id)
      const savedChatId = String(bot.owner_notify_chat_id || '').trim();
      const requestedChatId = String(body?.owner_notify_chat_id || '').trim();
      if (!savedChatId || !/^-?\d{5,20}$/.test(savedChatId)) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'OWNER_CHAT_NOT_SAVED',
            error: 'Please enter and save the store owner Telegram Chat ID before sending a test message.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      if (requestedChatId && requestedChatId !== savedChatId) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'OWNER_CHAT_MISMATCH',
            error: 'The entered Chat ID has not been saved yet. Please save settings before sending a test message.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      // For private user chats (> 0), require that this chat already initiated /start with this bot
      if (!savedChatId.startsWith('-')) {
        const knownOwnerChat = await env.DB.prepare(
          'SELECT id FROM seller_telegram_customers WHERE seller_id = ? AND telegram_chat_id = ? LIMIT 1'
        )
          .bind(seller.id, savedChatId)
          .first<{ id: string }>();
        if (!knownOwnerChat) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'OWNER_CHAT_NOT_STARTED',
              error: `Chat ID ${savedChatId} has not sent /start to @${bot.bot_username} yet. Open the bot on Telegram, press /start, and try again.`,
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
      }

      // P2-8: Durable D1 rate limit (5 test_owner_notify attempts per 10 minutes across all Edge isolates)
      const recentTests = await env.DB.prepare(
        `SELECT COUNT(*) AS cnt FROM security_logs
         WHERE action = 'SELLER_TG_TEST_OWNER_NOTIFY'
           AND target_id = ?
           AND created_at >= datetime('now', '-10 minutes')`
      )
        .bind(seller.id)
        .first<{ cnt: number }>();
      if (Number(recentTests?.cnt || 0) >= TEST_NOTIFY_MAX_PER_WINDOW) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'TEST_NOTIFY_RATE_LIMITED',
            error: 'You have sent more than 5 test messages in 10 minutes. Please wait a few minutes and try again.',
          }),
          { status: 429, headers: CORS_HEADERS }
        );
      }

      const logId = `sec_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 7)}`;
      await env.DB.prepare(
        `INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, severity, details, created_at)
         VALUES (?, ?, '', 'SELLER_TG_TEST_OWNER_NOTIFY', ?, 'INFO', ?, datetime('now'))`
      )
        .bind(logId, seller.name || seller.id, seller.id, JSON.stringify({ target_chat_id: savedChatId, bot_username: bot.bot_username }))
        .run();

      const botToken = await decryptGatewaySecret(bot.bot_token_encrypted, env.MARKETPLACE_CODE_KEY);
      const sendRes = await telegramSendMessage(
        botToken,
        savedChatId,
        `✅ <b>Store Bot connection test succeeded!</b>\n` +
          `🏪 Shop: <b>${escapeTelegramHtml(seller.name)}</b>\n` +
          `🤖 Bot: <b>@${escapeTelegramHtml(bot.bot_username)}</b>\n` +
          `🔔 New orders and low-stock alerts will be delivered here automatically.`,
        undefined,
        env.fetchImpl || fetch
      );
      if (!sendRes.ok) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'TELEGRAM_SEND_FAILED',
            error:
              sendRes.description ||
              'Could not send test message. Please open the bot on Telegram and press /start at least once first.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      return new Response(JSON.stringify({ success: true, delivered: true, target_chat_id: savedChatId }), {
        status: 200,
        headers: CORS_HEADERS,
      });
    }

    if (action === 'sync_webhook') {
      if (Number(bot.is_enabled) !== 1) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'BOT_PAUSED',
            error: 'Bot is currently paused. Please re-enable the bot before syncing its webhook.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }
      if (bot.approval_status !== 'APPROVED') {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'BOT_NOT_APPROVED',
            error: 'Bot is pending Platform Admin approval. The webhook will activate automatically once approved.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }

      const syncRes = await syncBotWebhookAndMenu({
        db: env.DB,
        env,
        bot,
        sellerSlug: String(seller.slug || seller.id),
        origin: new URL(request.url).origin,
      });
      return new Response(JSON.stringify({ success: syncRes.ok, ...syncRes }), {
        status: syncRes.ok ? 200 : 502,
        headers: CORS_HEADERS,
      });
    }

    return new Response(JSON.stringify({ success: false, error: 'Unsupported action.' }), {
      status: 400,
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to execute Telegram Bot action.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
