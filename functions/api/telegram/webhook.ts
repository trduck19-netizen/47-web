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

  // 1. Fail-closed: reject webhook when no valid secret is configured (0 body reads, 0 D1 writes)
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

  // 2. Verify Telegram Secret Token using constant-time comparison BEFORE reading body / writing D1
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

  // 3. Read byte-bounded JSON body before touching schema/D1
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

  // Always persist incoming messages to telegram_messages for get_recent_messages API used by Muse
  await saveTelegramWebhookMessage(env.DB, message);

  // Only auto-reply to commands/menus in private chats for new messages (prevents spamming groups/channels/edits)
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

  // 2. Handle /start link_<token> command (one-time account linking, expires in 15 minutes)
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
          `✅ <b>Now following: <code>${escapeHtml(slug)}</code>!</b>\nYou will receive direct alerts whenever new codes or events are published.\n\n• Unfollow: <code>/unfollow ${escapeHtml(slug)}</code>\n• Following list: <code>/list</code>`,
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
        `⚠️ <b>Invalid linking code.</b>\nPlease visit your Account page on <a href="https://universal-mall-shop.pages.dev">${safeBrandLabel}</a> to generate a new link.`,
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
          '⚠️ <b>Linking code has expired (over 15 minutes) or has already been used.</b>\nPlease visit your Account page on the website to generate a new link.',
          { parse_mode: 'HTML' }
        );
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: CORS_HEADERS });
      }

      // Claim token atomically (prevents TOCTOU on concurrent webhook deliveries)
      const claimTokenRes: any = await env.DB.prepare(`
        UPDATE telegram_link_tokens
        SET used_at = ?
        WHERE token = ? AND used_at IS NULL AND expires_at >= ?
      `).bind(now, token, now).run();
      if (Number(claimTokenRes?.meta?.changes ?? claimTokenRes?.changes ?? 0) !== 1) {
        await sendTelegramApiMessage(
          botToken,
          chatId,
          '⚠️ <b>Linking code was just used or has expired.</b>\nPlease visit your Account page on the website to generate a new link.',
          { parse_mode: 'HTML' }
        );
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: CORS_HEADERS });
      }

      // Detach chat_id from any previous account + bind new chat_id + sync subscriptions in one db.batch()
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

      // Send confirmation message with command instructions
      const replyMsg = [
        '🎉 <b>Account linked successfully!</b>',
        '',
        `Your ${safeBrandLabel} account is now connected to Telegram (@${username || chatId}).`,
        'You can now receive direct alerts for new codes and events you follow.',
        '',
        '📌 <b>Available commands:</b>',
        '• <code>/follow &lt;slug&gt;</code>: Follow updates (e.g., <code>/follow genshin-impact</code>)',
        '• <code>/unfollow &lt;slug&gt;</code>: Unfollow',
        '• <code>/list</code>: View followed items',
        '• <code>/stop</code>: Stop all direct notifications',
        '',
        `🔗 Visit website: <a href="https://universal-mall-shop.pages.dev">${safeBrandLabel}</a>`,
      ].join('\n');

      await sendTelegramApiMessage(botToken, chatId, replyMsg, { parse_mode: 'HTML' });
      return new Response(JSON.stringify({ ok: true, linked: true }), { status: 200, headers: CORS_HEADERS });
    } catch (err: any) {
      console.error('[Telegram Webhook Link Error]', err);
      await sendTelegramApiMessage(
        botToken,
        chatId,
        '❌ <b>An error occurred while linking your account.</b> Please try again shortly.',
        { parse_mode: 'HTML' }
      );
      return new Response(JSON.stringify({ ok: true, error: err?.message }), { status: 200, headers: CORS_HEADERS });
    }
  }

  // 3. Handle follow command: /theodoi <slug> or /follow <slug>
  if (text.startsWith('/theodoi') || text.startsWith('/follow')) {
    const parts = text.split(/\s+/);
    const slug = (parts[1] || '').toLowerCase().trim();
    if (!slug) {
      await sendTelegramApiMessage(
        botToken,
        chatId,
        '⚠️ Please enter the slug you want to follow.\nExample: <code>/follow genshin-impact</code> or <code>/follow free-fire</code>',
        { parse_mode: 'HTML' }
      );
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: CORS_HEADERS });
    }

    try {
      // Find user_id linked to chat_id if any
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
        `✅ <b>Now following: <code>${escapeHtml(slug)}</code>!</b>\nYou will receive direct alerts whenever new codes or events are published.`,
        { parse_mode: 'HTML' }
      );
      return new Response(JSON.stringify({ ok: true, followed: slug }), { status: 200, headers: CORS_HEADERS });
    } catch (err: any) {
      console.error('[Telegram Webhook TheoDoi Error]', err);
      return new Response(JSON.stringify({ ok: true, error: err?.message }), { status: 200, headers: CORS_HEADERS });
    }
  }

  // 4. Handle unfollow command: /huytheodoi <slug> or /unfollow <slug>
  if (text.startsWith('/huytheodoi') || text.startsWith('/unfollow')) {
    const parts = text.split(/\s+/);
    const slug = (parts[1] || '').toLowerCase().trim();
    if (!slug) {
      await sendTelegramApiMessage(
        botToken,
        chatId,
        '⚠️ Please enter the slug you want to unfollow.\nExample: <code>/unfollow genshin-impact</code>',
        { parse_mode: 'HTML' }
      );
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: CORS_HEADERS });
    }

    try {
      await env.DB.prepare('DELETE FROM telegram_subscriptions WHERE chat_id = ? AND game_slug = ?').bind(String(chatId), slug).run();
      await sendTelegramApiMessage(
        botToken,
        chatId,
        `✅ Unfollowed <code>${escapeHtml(slug)}</code>. You will no longer receive direct alerts for it.`,
        { parse_mode: 'HTML' }
      );
      return new Response(JSON.stringify({ ok: true, unfollowed: slug }), { status: 200, headers: CORS_HEADERS });
    } catch (err: any) {
      console.error('[Telegram Webhook HuyTheoDoi Error]', err);
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: CORS_HEADERS });
    }
  }

  // 5. Handle list command: /danhsach or /list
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
          '📋 You are not following anything yet.\nUse <code>/follow &lt;slug&gt;</code> to start receiving alerts!',
          { parse_mode: 'HTML' }
        );
      } else {
        const listText = items.map((it: any, i: number) => `${i + 1}. <b>${escapeHtml(it.game_slug)}</b> (${escapeHtml(it.notify_types)})`).join('\n');
        await sendTelegramApiMessage(
          botToken,
          chatId,
          `📋 <b>Currently following (${items.length}):</b>\n\n${listText}\n\n• Unfollow: <code>/unfollow &lt;slug&gt;</code>\n• Stop all: <code>/stop</code>`,
          { parse_mode: 'HTML' }
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: CORS_HEADERS });
    } catch (err: any) {
      console.error('[Telegram Webhook DanhSach Error]', err);
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: CORS_HEADERS });
    }
  }

  // 6. Handle stop command: /dung or /stop
  if (text.startsWith('/dung') || text.startsWith('/stop')) {
    try {
      await env.DB.prepare('DELETE FROM telegram_subscriptions WHERE chat_id = ?').bind(String(chatId)).run();
      await sendTelegramApiMessage(
        botToken,
        chatId,
        '🛑 <b>All direct notifications stopped.</b>\nYou can follow again anytime using <code>/follow &lt;slug&gt;</code>.',
        { parse_mode: 'HTML' }
      );
      return new Response(JSON.stringify({ ok: true, stopped: true }), { status: 200, headers: CORS_HEADERS });
    } catch (err: any) {
      console.error('[Telegram Webhook Dung Error]', err);
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: CORS_HEADERS });
    }
  }

  // 7. Default / help command (/help, plain /start, or unrecognized input)
  const helpText = [
    `👋 <b>Hello! Welcome to the ${safeBrandLabel} Support Bot</b>`,
    '',
    '📌 <b>Available commands:</b>',
    '• <code>/follow &lt;slug&gt;</code>: Follow updates',
    '• <code>/unfollow &lt;slug&gt;</code>: Unfollow',
    '• <code>/list</code>: View followed items',
    '• <code>/stop</code>: Stop all direct notifications',
    '',
    `🔗 To link your web account, open your Profile on <a href="https://universal-mall-shop.pages.dev">${safeBrandLabel}</a> and click "Link Telegram".`,
  ].join('\n');

  await sendTelegramApiMessage(botToken, chatId, helpText, { parse_mode: 'HTML' });
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: CORS_HEADERS });
}
