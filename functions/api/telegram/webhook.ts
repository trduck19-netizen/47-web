/**
 * Webhook Endpoint: POST /api/telegram/webhook
 * Single entry point for receiving Telegram Bot updates (commands and private interactions).
 * 
 * Security:
 * - Verified via X-Telegram-Bot-Api-Secret-Token header matching TELEGRAM_WEBHOOK_SECRET.
 */

import { getBrandIdentity } from '../../services/brand_service';
import {
  ensureTelegramSchema,
  sendTelegramApiMessage,
  escapeHtml,
  getEffectiveTelegramConfig,
  saveTelegramWebhookMessage,
} from '../../services/telegram_service';
import {
  timingSafeEqualStr,
  readJsonBodyWithLimit,
  recordRateLimitedAuthFailure,
} from '../../services/security_utils';

interface Env {
  DB?: D1Database;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
}

const MAX_TELEGRAM_WEBHOOK_BODY_BYTES = 65536;

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Telegram-Bot-Api-Secret-Token',
};

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet(): Promise<Response> {
  return new Response(JSON.stringify({ status: 'active', message: 'Telegram Webhook is listening.' }), {
    status: 200,
    headers: CORS_HEADERS,
  });
}

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  const { request, env } = context;

  const effectiveConfig = await getEffectiveTelegramConfig(env);
  const webhookSecret = (effectiveConfig.webhook_secret || '').trim();

  // 1. Fail-closed: Đóng webhook nếu chưa cấu hình secret hợp lệ (0 đọc body, 0 ghi D1)
  if (!webhookSecret || webhookSecret.length < 8) {
    const { count, shouldLog } = recordRateLimitedAuthFailure('telegram_webhook_unconfigured');
    if (shouldLog) {
      console.warn('[Telegram Webhook] Rejected request: webhook secret not configured', {
        code: 'TELEGRAM_WEBHOOK_NOT_CONFIGURED',
        windowCount: count,
      });
    }
    return new Response(
      JSON.stringify({
        ok: false,
        success: false,
        code: 'TELEGRAM_WEBHOOK_NOT_CONFIGURED',
        error: 'Service Unavailable: Telegram webhook secret is not configured.',
      }),
      { status: 503, headers: CORS_HEADERS }
    );
  }

  // 2. Xác thực Secret Token từ Telegram bằng so sánh hằng thời gian TRƯỚC KHI đọc body / ghi D1
  const secretHeader = (request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '').trim();
  if (!secretHeader || !timingSafeEqualStr(secretHeader, webhookSecret)) {
    const { count, shouldLog } = recordRateLimitedAuthFailure('telegram_webhook_unauthorized');
    if (shouldLog) {
      console.warn('[Telegram Webhook] Rejected request: invalid secret token', {
        code: 'TELEGRAM_WEBHOOK_UNAUTHORIZED',
        windowCount: count,
      });
    }
    return new Response(
      JSON.stringify({
        ok: false,
        success: false,
        code: 'TELEGRAM_WEBHOOK_UNAUTHORIZED',
        error: 'Forbidden: Invalid secret token',
      }),
      { status: 403, headers: CORS_HEADERS }
    );
  }

  if (!env.DB) {
    return new Response(JSON.stringify({ ok: false, success: false, error: 'Database not available' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }

  // 3. Đọc JSON body có giới hạn byte trước khi chạm schema/D1
  const bodyRes = await readJsonBodyWithLimit<any>(request, MAX_TELEGRAM_WEBHOOK_BODY_BYTES);
  if (!bodyRes.ok) {
    return new Response(
      JSON.stringify({ ok: false, success: false, code: bodyRes.code, error: bodyRes.error }),
      { status: bodyRes.status, headers: CORS_HEADERS }
    );
  }
  const update = bodyRes.data;

  await ensureTelegramSchema(env.DB);

  const message = update?.message || update?.channel_post || update?.edited_message;
  if (!message) {
    return new Response(JSON.stringify({ ok: true, ignored: true }), { status: 200, headers: CORS_HEADERS });
  }

  // Luôn lưu mọi tin nhắn nhận được vào bảng telegram_messages để API get_recent_messages phục vụ Muse
  await saveTelegramWebhookMessage(env.DB, message);

  // Chỉ phản hồi lệnh/menu tự động trong chat riêng (private) và tin nhắn mới (tránh spam nhóm/kênh/tin đã sửa)
  const isEditedOrChannelPost = Boolean(!update?.message && (update?.edited_message || update?.channel_post));
  const chatType = String(message.chat?.type || '').toLowerCase();
  if (isEditedOrChannelPost || (chatType && chatType !== 'private')) {
    return new Response(JSON.stringify({ ok: true, saved: true, ignored_non_private: true }), {
      status: 200,
      headers: CORS_HEADERS,
    });
  }

  const text = (message.text || message.caption || '').trim();
  if (!text) {
    return new Response(JSON.stringify({ ok: true, saved: true }), { status: 200, headers: CORS_HEADERS });
  }

  const chatId = message.chat?.id;
  const fromUser = message.from;
  const username = fromUser?.username || '';
  const botToken = effectiveConfig.bot_token;

  if (!chatId || !botToken) {
    return new Response(JSON.stringify({ ok: true, saved: true }), { status: 200, headers: CORS_HEADERS });
  }

  // 2. Xử lý lệnh /start link_<token> (Liên kết tài khoản 1 lần, hết hạn 15 phút)
  if (text.startsWith('/start theodoi_')) {
    const slug = text.replace(/^\/start\s+theodoi_/i, '').trim().toLowerCase();
    if (slug) {
      try {
        const member: any = await env.DB.prepare('SELECT id FROM members WHERE telegram_chat_id = ? LIMIT 1').bind(String(chatId)).first();
        const userId = member?.id || null;

        await env.DB.prepare(`
          INSERT INTO telegram_subscriptions (user_id, chat_id, game_slug, notify_types, created_at, updated_at)
          VALUES (?, ?, ?, 'new_code,expiring,event', datetime('now'), datetime('now'))
          ON CONFLICT(chat_id, game_slug) DO UPDATE SET updated_at = datetime('now')
        `).bind(userId, String(chatId), slug).run();

        await sendTelegramApiMessage(
          botToken,
          chatId,
          `✅ <b>Đã theo dõi thành công tựa game: <code>${escapeHtml(slug)}</code>!</b>\nBạn sẽ nhận được tin nhắn riêng ngay khi có Giftcode mới hoặc sự kiện hot được duyệt trên web.\n\n• Hủy theo dõi: <code>/huytheodoi ${escapeHtml(slug)}</code>\n• Danh sách game: <code>/danhsach</code>`,
          { parse_mode: 'HTML' }
        );
        return new Response(JSON.stringify({ ok: true, followed: slug }), { status: 200, headers: CORS_HEADERS });
      } catch (err: any) {
        console.error('[Telegram Webhook Start Theodoi Error]', err);
        return new Response(JSON.stringify({ ok: true, error: err?.message }), { status: 200, headers: CORS_HEADERS });
      }
    }
  }

  const brand = await getBrandIdentity(env.DB);
  const safeBrandLabel = escapeHtml(brand.brandName);
  if (text.startsWith('/start link_') || text.startsWith('/start link=')) {
    const token = text.replace(/^\/start\s+link[=_]/i, '').trim();
    if (!token) {
      await sendTelegramApiMessage(
        botToken,
        chatId,
        `⚠️ <b>Mã liên kết không hợp lệ.</b>\nVui lòng truy cập lại trang Tài khoản trên website <a href="https://universal-mall-shop.pages.dev">${safeBrandLabel}</a> để lấy link liên kết mới.`,
        { parse_mode: 'HTML' }
      );
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: CORS_HEADERS });
    }

    try {
      const tokenRecord: any = await env.DB.prepare(`
        SELECT token, user_id, expires_at, used_at 
        FROM telegram_link_tokens 
        WHERE token = ? 
        LIMIT 1
      `).bind(token).first();

      const now = new Date().toISOString();

      if (!tokenRecord || tokenRecord.used_at || tokenRecord.expires_at < now) {
        await sendTelegramApiMessage(
          botToken,
          chatId,
          '⚠️ <b>Mã liên kết đã hết hạn (quá 15 phút) hoặc đã được sử dụng.</b>\nVui lòng vào lại trang Tài khoản trên website để lấy mã liên kết mới.',
          { parse_mode: 'HTML' }
        );
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: CORS_HEADERS });
      }

      // Chiếm mã nguyên tử (chống TOCTOU khi bắn 2 webhook đồng thời)
      const claimTokenRes: any = await env.DB.prepare(`
        UPDATE telegram_link_tokens
        SET used_at = ?
        WHERE token = ? AND used_at IS NULL AND expires_at >= ?
      `).bind(now, token, now).run();
      if (Number(claimTokenRes?.meta?.changes ?? claimTokenRes?.changes ?? 0) !== 1) {
        await sendTelegramApiMessage(
          botToken,
          chatId,
          '⚠️ <b>Mã liên kết vừa được sử dụng hoặc đã hết hạn.</b>\nVui lòng vào lại trang Tài khoản trên website để lấy mã liên kết mới.',
          { parse_mode: 'HTML' }
        );
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: CORS_HEADERS });
      }

      // Gỡ chat_id khỏi tài khoản cũ (nếu có) + gắn chat_id mới + đồng bộ subscription trong 1 db.batch()
      const userId = tokenRecord.user_id;
      const cleanChatIdStr = String(chatId);
      await env.DB.batch([
        env.DB.prepare(`
          UPDATE members
          SET telegram_chat_id = NULL,
              telegram_username = NULL,
              telegram_linked_at = NULL
          WHERE telegram_chat_id = ? AND id != ?
        `).bind(cleanChatIdStr, userId),
        env.DB.prepare(`
          UPDATE members
          SET telegram_chat_id = ?,
              telegram_username = ?,
              telegram_linked_at = ?
          WHERE id = ?
        `).bind(cleanChatIdStr, username, now, userId),
        env.DB.prepare(`
          UPDATE telegram_subscriptions
          SET chat_id = ?
          WHERE user_id = ? AND (chat_id LIKE 'web:%' OR chat_id = '')
        `).bind(cleanChatIdStr, userId),
      ]);

      // Gửi tin nhắn xác nhận kèm hướng dẫn lệnh
      const replyMsg = [
        '🎉 <b>Liên kết tài khoản thành công!</b>',
        '',
        `Tài khoản ${safeBrandLabel} của bạn đã được kết nối với Telegram (@${username || chatId}).`,
        'Từ bây giờ, bạn có thể nhận thông báo riêng về Giftcode mới và các sự kiện game bạn quan tâm.',
        '',
        '📌 <b>Các lệnh hỗ trợ:</b>',
        '• <code>/theodoi &lt;slug&gt;</code>: Theo dõi nhận mã game (VD: <code>/theodoi genshin-impact</code>)',
        '• <code>/huytheodoi &lt;slug&gt;</code>: Bỏ theo dõi game',
        '• <code>/danhsach</code>: Xem danh sách game đang theo dõi',
        '• <code>/dung</code>: Dừng toàn bộ thông báo riêng',
        '',
        `🔗 Truy cập website: <a href="https://universal-mall-shop.pages.dev">${safeBrandLabel}</a>`,
      ].join('\n');

      await sendTelegramApiMessage(botToken, chatId, replyMsg, { parse_mode: 'HTML' });
      return new Response(JSON.stringify({ ok: true, linked: true }), { status: 200, headers: CORS_HEADERS });
    } catch (err: any) {
      console.error('[Telegram Webhook Link Error]', err);
      await sendTelegramApiMessage(
        botToken,
        chatId,
        '❌ <b>Đã có sự cố xảy ra khi liên kết tài khoản.</b> Vui lòng thử lại sau giây lát.',
        { parse_mode: 'HTML' }
      );
      return new Response(JSON.stringify({ ok: true, error: err?.message }), { status: 200, headers: CORS_HEADERS });
    }
  }

  // 3. Xử lý lệnh theo dõi game: /theodoi <slug> hoặc /follow <slug>
  if (text.startsWith('/theodoi') || text.startsWith('/follow')) {
    const parts = text.split(/\s+/);
    const slug = (parts[1] || '').toLowerCase().trim();
    if (!slug) {
      await sendTelegramApiMessage(
        botToken,
        chatId,
        '⚠️ Vui lòng nhập mã định danh (slug) của game bạn muốn theo dõi.\nVí dụ: <code>/theodoi genshin-impact</code> hoặc <code>/theodoi free-fire</code>',
        { parse_mode: 'HTML' }
      );
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: CORS_HEADERS });
    }

    try {
      // Tìm user_id liên kết với chat_id nếu có
      const member: any = await env.DB.prepare('SELECT id FROM members WHERE telegram_chat_id = ? LIMIT 1').bind(String(chatId)).first();
      const userId = member?.id || null;

      await env.DB.prepare(`
        INSERT INTO telegram_subscriptions (user_id, chat_id, game_slug, notify_types, created_at, updated_at)
        VALUES (?, ?, ?, 'new_code,expiring,event', datetime('now'), datetime('now'))
        ON CONFLICT(chat_id, game_slug) DO UPDATE SET updated_at = datetime('now')
      `).bind(userId, String(chatId), slug).run();

      await sendTelegramApiMessage(
        botToken,
        chatId,
        `✅ <b>Đã theo dõi thành công tựa game: <code>${escapeHtml(slug)}</code>!</b>\nBạn sẽ nhận được tin nhắn riêng ngay khi có Giftcode mới hoặc sự kiện hot được duyệt trên web.`,
        { parse_mode: 'HTML' }
      );
      return new Response(JSON.stringify({ ok: true, followed: slug }), { status: 200, headers: CORS_HEADERS });
    } catch (err: any) {
      console.error('[Telegram Webhook TheoDoi Error]', err);
      return new Response(JSON.stringify({ ok: true, error: err?.message }), { status: 200, headers: CORS_HEADERS });
    }
  }

  // 4. Xử lý lệnh hủy theo dõi: /huytheodoi <slug> hoặc /unfollow <slug>
  if (text.startsWith('/huytheodoi') || text.startsWith('/unfollow')) {
    const parts = text.split(/\s+/);
    const slug = (parts[1] || '').toLowerCase().trim();
    if (!slug) {
      await sendTelegramApiMessage(
        botToken,
        chatId,
        '⚠️ Vui lòng nhập slug game bạn muốn bỏ theo dõi.\nVí dụ: <code>/huytheodoi genshin-impact</code>',
        { parse_mode: 'HTML' }
      );
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: CORS_HEADERS });
    }

    try {
      await env.DB.prepare('DELETE FROM telegram_subscriptions WHERE chat_id = ? AND game_slug = ?').bind(String(chatId), slug).run();
      await sendTelegramApiMessage(
        botToken,
        chatId,
        `✅ Đã hủy theo dõi tựa game: <code>${escapeHtml(slug)}</code>. Bạn sẽ không nhận thông báo riêng của game này nữa.`,
        { parse_mode: 'HTML' }
      );
      return new Response(JSON.stringify({ ok: true, unfollowed: slug }), { status: 200, headers: CORS_HEADERS });
    } catch (err: any) {
      console.error('[Telegram Webhook HuyTheoDoi Error]', err);
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: CORS_HEADERS });
    }
  }

  // 5. Xử lý lệnh xem danh sách theo dõi: /danhsach hoặc /list
  if (text.startsWith('/danhsach') || text.startsWith('/list')) {
    try {
      const rows: any = await env.DB.prepare(`
        SELECT game_slug, notify_types, created_at 
        FROM telegram_subscriptions 
        WHERE chat_id = ?
        ORDER BY created_at DESC
      `).bind(String(chatId)).all();

      const items = rows.results || [];
      if (items.length === 0) {
        await sendTelegramApiMessage(
          botToken,
          chatId,
          '📋 Bạn hiện chưa theo dõi tựa game nào.\nHãy dùng lệnh <code>/theodoi &lt;slug&gt;</code> để bắt đầu nhận mã nhé!',
          { parse_mode: 'HTML' }
        );
      } else {
        const listText = items.map((it: any, i: number) => `${i + 1}. <b>${escapeHtml(it.game_slug)}</b> (${escapeHtml(it.notify_types)})`).join('\n');
        await sendTelegramApiMessage(
          botToken,
          chatId,
          `📋 <b>Danh sách game bạn đang theo dõi (${items.length}):</b>\n\n${listText}\n\n• Bỏ theo dõi: <code>/huytheodoi &lt;slug&gt;</code>\n• Dừng tất cả: <code>/dung</code>`,
          { parse_mode: 'HTML' }
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: CORS_HEADERS });
    } catch (err: any) {
      console.error('[Telegram Webhook DanhSach Error]', err);
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: CORS_HEADERS });
    }
  }

  // 6. Xử lý lệnh dừng thông báo: /dung hoặc /stop
  if (text.startsWith('/dung') || text.startsWith('/stop')) {
    try {
      await env.DB.prepare('DELETE FROM telegram_subscriptions WHERE chat_id = ?').bind(String(chatId)).run();
      await sendTelegramApiMessage(
        botToken,
        chatId,
        '🛑 <b>Đã dừng toàn bộ thông báo riêng.</b>\nBạn có thể theo dõi lại bất cứ lúc nào bằng lệnh <code>/theodoi &lt;slug&gt;</code>.',
        { parse_mode: 'HTML' }
      );
      return new Response(JSON.stringify({ ok: true, stopped: true }), { status: 200, headers: CORS_HEADERS });
    } catch (err: any) {
      console.error('[Telegram Webhook Dung Error]', err);
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: CORS_HEADERS });
    }
  }

  // 7. Lệnh mặc định hoặc trợ giúp (/help, /start bình thường, hoặc câu hỏi lạ)
  const helpText = [
    `👋 <b>Xin chào bạn! Đây là Bot hỗ trợ ${safeBrandLabel}</b>`,
    '',
    '📌 <b>Các lệnh bạn có thể sử dụng:</b>',
    '• <code>/theodoi &lt;slug&gt;</code>: Theo dõi nhận mã game',
    '• <code>/huytheodoi &lt;slug&gt;</code>: Bỏ theo dõi game',
    '• <code>/danhsach</code>: Xem danh sách game đang theo dõi',
    '• <code>/dung</code>: Dừng toàn bộ thông báo riêng',
    '',
    `🔗 Để liên kết tài khoản web, vui lòng vào trang Cá nhân trên <a href="https://universal-mall-shop.pages.dev">${safeBrandLabel}</a> và ấn "Liên kết Telegram".`,
  ].join('\n');

  await sendTelegramApiMessage(botToken, chatId, helpText, { parse_mode: 'HTML' });
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: CORS_HEADERS });
}
