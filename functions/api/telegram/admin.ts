/**
 * Admin Endpoint: /api/telegram/admin
 * For Pine Universal Mall Administrator to view Telegram stats, trigger test messages to TELEGRAM_ADMIN_CHAT_ID only,
 * and view/set Webhook safely.
 */

import {
  ensureTelegramSchema,
  sendTelegramApiMessage,
  getTelegramWebhookInfo,
  setTelegramWebhook,
  recordPostedLog,
  getEffectiveTelegramConfig,
  saveTelegramConfigToDb,
} from '../../services/telegram_service';
import { getBrandIdentity } from '../../services/brand_service';
import { verifyAdminAuth } from '../../services/mission_service';

interface Env {
  DB?: D1Database;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_GROUP_ID?: string;
  TELEGRAM_BOT_USERNAME?: string;
  TELEGRAM_GROUP_LINK?: string;
  TELEGRAM_ADMIN_CHAT_ID?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  TELEGRAM_NOTIFY_KEY?: string;
  ADMIN_SYNC_SECRET?: string;
  JWT_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key',
};

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet(context: { request: Request; env: Env }): Promise<Response> {
  const { request, env } = context;

  const adminCheck = await verifyAdminAuth(request, env as any, 'TELEGRAM_FULL');
  if (!adminCheck.authorized) {
    return new Response(JSON.stringify({ success: false, error: adminCheck.error || 'Unauthorized' }), {
      status: 401,
      headers: CORS_HEADERS,
    });
  }

  if (!env.DB) {
    return new Response(JSON.stringify({ success: false, error: 'Database not available' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }

  await ensureTelegramSchema(env.DB);

  try {
    // 1. Linked user statistics
    const linkedUserRes: any = await env.DB.prepare(
      "SELECT COUNT(*) as count FROM members WHERE telegram_chat_id IS NOT NULL AND telegram_chat_id != '' AND telegram_chat_id NOT LIKE 'web:%'"
    ).first();
    const totalLinkedUsers = linkedUserRes?.count || 0;

    // 2. Follow counts by game (Top 20 most followed games)
    const subsRes: any = await env.DB.prepare(`
      SELECT game_slug, COUNT(*) as count 
      FROM telegram_subscriptions 
      GROUP BY game_slug 
      ORDER BY count DESC 
      LIMIT 20
    `).all();
    const subscriptionsByGame = subsRes.results || [];

    // 3. DMs sent in the last 7 days
    const dm7dRes: any = await env.DB.prepare(`
      SELECT COUNT(*) as count 
      FROM telegram_posted_log 
      WHERE kind IN ('personal_dm', 'personal_dm_digest') 
        AND posted_at >= datetime('now', '-7 days')
    `).first().catch(() => ({ count: 0 }));
    const totalDmSent7d = dm7dRes?.count || 0;

    // 4. Pending DMs in telegram_pending_dm
    const pendingDmRes: any = await env.DB.prepare(
      'SELECT COUNT(*) as count FROM telegram_pending_dm'
    ).first().catch(() => ({ count: 0 }));
    const totalPendingDm = pendingDmRes?.count || 0;

    // 5. 20 most recent group posts
    const logsRes: any = await env.DB.prepare(`
      SELECT id, message_id, kind, ref_key, target, thread_id, content_snippet, posted_at 
      FROM telegram_posted_log 
      WHERE kind NOT IN ('personal_dm', 'personal_dm_digest')
      ORDER BY id DESC 
      LIMIT 20
    `).all();
    const recentPosts = logsRes.results || [];

    // 6. 20 most recent DMs (masking full user chat_id)
    const dmLogsRes: any = await env.DB.prepare(`
      SELECT id, message_id, kind, ref_key, 
        CASE 
          WHEN LENGTH(target) > 4 THEN SUBSTR(target, 1, 4) || '***'
          ELSE '***'
        END as target,
        content_snippet, posted_at 
      FROM telegram_posted_log 
      WHERE kind IN ('personal_dm', 'personal_dm_digest')
      ORDER BY id DESC 
      LIMIT 20
    `).all().catch(() => ({ results: [] }));
    const recentDms = dmLogsRes.results || [];

    // 4. Load Telegram connection config (merged from Cloudflare Env and D1 system_settings)
    const effectiveConfig = await getEffectiveTelegramConfig(env);
    const botToken = effectiveConfig.bot_token;

    let webhookInfo: any = null;
    if (botToken) {
      webhookInfo = await getTelegramWebhookInfo(botToken);
    }

    const configStatus = {
      has_token: Boolean(botToken),
      has_group_id: Boolean(effectiveConfig.group_id),
      has_admin_chat_id: Boolean(effectiveConfig.admin_chat_id),
      has_webhook_secret: Boolean(effectiveConfig.webhook_secret),
      has_notify_key: Boolean(effectiveConfig.notify_key),
      bot_username: effectiveConfig.bot_username || null,
      group_link: effectiveConfig.group_link || null,
      admin_chat_id_configured: effectiveConfig.admin_chat_id
        ? `Configured (${effectiveConfig.admin_chat_id.slice(0, 4)}***)`
        : 'Not configured',
    };

    const rawConfig = {
      bot_token: effectiveConfig.bot_token
        ? `${effectiveConfig.bot_token.slice(0, 6)}***${effectiveConfig.bot_token.slice(-4)}`
        : '',
      has_bot_token: Boolean(effectiveConfig.bot_token),
      group_id: effectiveConfig.group_id,
      bot_username: effectiveConfig.bot_username,
      group_link: effectiveConfig.group_link,
      admin_chat_id: effectiveConfig.admin_chat_id,
      webhook_secret: effectiveConfig.webhook_secret
        ? `${effectiveConfig.webhook_secret.slice(0, 4)}***${effectiveConfig.webhook_secret.slice(-4)}`
        : '',
      has_webhook_secret: Boolean(effectiveConfig.webhook_secret),
      notify_key: effectiveConfig.notify_key
        ? `${effectiveConfig.notify_key.slice(0, 4)}***${effectiveConfig.notify_key.slice(-4)}`
        : '',
      has_notify_key: Boolean(effectiveConfig.notify_key),
    };

    return new Response(
      JSON.stringify({
        success: true,
        stats: {
          total_linked_users: totalLinkedUsers,
          subscriptions_by_game: subscriptionsByGame,
          total_dm_sent_7d: totalDmSent7d,
          total_pending_dm: totalPendingDm,
          recent_posts: recentPosts,
          recent_dms: recentDms,
        },
        webhook_info: webhookInfo,
        config: configStatus,
        raw_config: rawConfig,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
}

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  const { request, env } = context;

  const adminCheck = await verifyAdminAuth(request, env as any, 'TELEGRAM_FULL');
  if (!adminCheck.authorized) {
    return new Response(JSON.stringify({ success: false, error: adminCheck.error || 'Unauthorized' }), {
      status: 401,
      headers: CORS_HEADERS,
    });
  }

  if (!env.DB) {
    return new Response(JSON.stringify({ success: false, error: 'Database not available' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }

  await ensureTelegramSchema(env.DB);

  let body: any = {};
  try {
    body = await request.json();
  } catch {}

  const action = (body.action || '').trim();
  const effectiveConfig = await getEffectiveTelegramConfig(env);
  const botToken = effectiveConfig.bot_token;

  // ACTION 0: Save Telegram Connection Config to D1 Database (system_settings)
  if (action === 'save_config') {
    const cfg = body.config || {};
    const ok = await saveTelegramConfigToDb(env, cfg);
    if (!ok) {
      return new Response(
        JSON.stringify({ success: false, error: 'Unable to save configuration to D1 database.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const refreshed = await getEffectiveTelegramConfig(env);
    let webhookResult: any = null;
    if (body.auto_set_webhook && refreshed.bot_token) {
      webhookResult = await setTelegramWebhook(
        refreshed.bot_token,
        'https://universal-mall-shop.pages.dev/api/telegram/webhook',
        refreshed.webhook_secret || undefined
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Telegram connection configuration saved successfully!',
        webhook_result: webhookResult,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  }

  // ACTION 1: Send test message to TELEGRAM_ADMIN_CHAT_ID (never send to live group per Section 3.5)
  if (action === 'send_test') {
    const adminChatId = effectiveConfig.admin_chat_id;
    if (!adminChatId) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'admin_chat_id_missing',
          message: 'Admin personal Chat ID is not configured. Test messages may only be sent to the personal admin chat ID.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (!botToken) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'bot_token_missing',
          message: 'Telegram Bot Token is not configured.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const brand = await getBrandIdentity(env.DB);
    const customText = typeof body?.message === 'string' ? body.message.trim().slice(0, 1000) : '';
    const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const testMessage = customText
      ? [
          `🧪 <b>[TEST] ${escHtml(brand.brandName)}</b>`,
          '',
          escHtml(customText),
          '',
          `⏰ Time: ${new Date().toISOString()}`,
        ].join('\n')
      : [
          `🧪 <b>[TEST] Admin Test Message from ${escHtml(brand.brandName)}</b>`,
          '',
          `This message verifies the Telegram Bot connection with ${escHtml(brand.brandName)} (universal-mall-shop.pages.dev).`,
          `⏰ Time: ${new Date().toISOString()}`,
          '✅ <b>Status:</b> Telegram Bot connection is working properly!',
          '📌 <i>Note: You may delete this test message after verification.</i>',
        ].join('\n');

    const sendRes = await sendTelegramApiMessage(botToken, adminChatId, testMessage, { parse_mode: 'HTML' });

    if (!sendRes.ok) {
      return new Response(
        JSON.stringify({
          success: false,
          error: sendRes.error,
          message: `Error sending test message to admin: ${sendRes.error}`,
        }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const messageId = String(sendRes.message_id || Date.now());
    await recordPostedLog(
      env.DB,
      messageId,
      'admin_test',
      `admin_test|${Date.now()}`,
      adminChatId,
      null,
      testMessage
    );

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Test message sent successfully to TELEGRAM_ADMIN_CHAT_ID.',
        message_id: messageId,
        target_chat_id: adminChatId,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  }

  // ACTION 2: Register / Update Webhook (Section 3.5)
  if (action === 'set_webhook') {
    if (!botToken) {
      return new Response(
        JSON.stringify({ success: false, error: 'TELEGRAM_BOT_TOKEN is not configured' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const customUrl = (body.webhook_url || 'https://universal-mall-shop.pages.dev/api/telegram/webhook').trim();
    const reqHost = (() => {
      try { return new URL(request.url).hostname.toLowerCase(); } catch { return ''; }
    })();
    const allowedTelegramHosts = new Set<string>([
      'universal-mall-shop.pages.dev',
      'admin-universal-mall.pages.dev',
      ...(reqHost ? [reqHost] : []),
    ]);
    let parsedWebhookUrl: URL;
    try {
      parsedWebhookUrl = new URL(customUrl);
    } catch {
      return new Response(
        JSON.stringify({ success: false, code: 'INVALID_WEBHOOK_URL', error: 'Invalid Telegram Webhook URL.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }
    if (
      parsedWebhookUrl.protocol !== 'https:' ||
      !allowedTelegramHosts.has(parsedWebhookUrl.hostname.toLowerCase()) ||
      parsedWebhookUrl.pathname !== '/api/telegram/webhook'
    ) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INVALID_WEBHOOK_URL',
          error: 'Telegram Webhook URL must use an authorized platform HTTPS domain with path /api/telegram/webhook.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }
    const secret = (effectiveConfig.webhook_secret || env.TELEGRAM_WEBHOOK_SECRET || '').trim();
    if (!secret || secret.length < 16) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'MISSING_WEBHOOK_SECRET',
          error: 'Missing webhook_secret (>= 16 characters). Please save Telegram settings first to generate a secure secret before activating the Webhook.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const res = await setTelegramWebhook(botToken, parsedWebhookUrl.toString(), secret);
    return new Response(JSON.stringify({ success: res.ok, result: res }), {
      status: res.ok ? 200 : 400,
      headers: CORS_HEADERS,
    });
  }

  // ACTION 3: Query current Webhook status
  if (action === 'get_webhook_info') {
    if (!botToken) {
      return new Response(
        JSON.stringify({ success: false, error: 'TELEGRAM_BOT_TOKEN is not configured' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }
    const res = await getTelegramWebhookInfo(botToken);
    return new Response(JSON.stringify({ success: res.ok, result: res }), {
      status: 200,
      headers: CORS_HEADERS,
    });
  }

  return new Response(JSON.stringify({ success: false, error: 'Invalid action' }), {
    status: 400,
    headers: CORS_HEADERS,
  });
}
