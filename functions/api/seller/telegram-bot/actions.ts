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
  syncBotWebhookAndMenu,
  telegramSendMessage,
} from '../../../services/seller_telegram_bot_service';

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
};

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
        JSON.stringify({ success: false, error: storeAuth.error || 'Chỉ Chủ gian hàng (OWNER) mới được thao tác Bot Telegram.' }),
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
          error: 'Chỉ gian hàng đang hoạt động (ACTIVE) và không bị khóa gian lận mới được thao tác Bot Telegram.',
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
          error: 'Bot của gian hàng đang bị Chủ sàn khóa nóng.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    if (action === 'toggle_product_visibility') {
      const productId = String(body?.product_id || '').trim();
      const visible = Boolean(body?.bot_visible);
      if (!productId) {
        return new Response(JSON.stringify({ success: false, error: 'Thiếu product_id.' }), {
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
        return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy sản phẩm thuộc gian hàng của bạn.' }), {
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

      const products = await listSellerProductsWithTelegramChannels(env.DB, seller.id);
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
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    if (!bot) {
      return new Response(
        JSON.stringify({ success: false, code: 'BOT_NOT_CONFIGURED', error: 'Gian hàng chưa kết nối Bot Telegram.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (!policy.global_enabled) {
      return new Response(
        JSON.stringify({ success: false, code: 'GLOBAL_DISABLED', error: 'Tính năng Bot Telegram đang tạm tắt bởi Admin.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    if (action === 'test_owner_notify') {
      if (bot.approval_status === 'REJECTED') {
        return new Response(
          JSON.stringify({ success: false, code: 'BOT_REJECTED', error: 'Bot đã bị từ chối duyệt, không thể gửi tin thử.' }),
          { status: 403, headers: CORS_HEADERS }
        );
      }
      const targetChatId = String(body?.owner_notify_chat_id || bot.owner_notify_chat_id || '').trim();
      if (!targetChatId || !/^-?\d{5,20}$/.test(targetChatId)) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'INVALID_OWNER_CHAT_ID',
            error: 'Vui lòng nhập Telegram Chat ID chủ shop hợp lệ trước khi gửi thử.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const botToken = await decryptGatewaySecret(bot.bot_token_encrypted, env.MARKETPLACE_CODE_KEY);
      const sendRes = await telegramSendMessage(
        botToken,
        targetChatId,
        `✅ <b>Kiểm tra kết nối Bot Gian Hàng thành công!</b>\n` +
          `🏪 Shop: <b>${escapeTelegramHtml(seller.name)}</b>\n` +
          `🤖 Bot: <b>@${escapeTelegramHtml(bot.bot_username)}</b>\n` +
          `🔔 Đơn hàng mới & cảnh báo tồn kho sẽ được gửi tự động về đây.`,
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
              'Không gửi được tin nhắn thử. Hãy mở Bot trên Telegram và bấm /start ít nhất 1 lần trước.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      return new Response(JSON.stringify({ success: true, delivered: true }), {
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
            error: 'Bot đang ở trạng thái tạm tắt. Hãy bật lại Bot trước khi đồng bộ Webhook.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }
      if (bot.approval_status !== 'APPROVED') {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'BOT_NOT_APPROVED',
            error: 'Bot đang chờ Chủ sàn phê duyệt. Webhook sẽ tự kích hoạt ngay khi được duyệt.',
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

    return new Response(JSON.stringify({ success: false, error: 'Hành động không được hỗ trợ.' }), {
      status: 400,
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi thao tác Bot Telegram.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
