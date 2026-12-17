/**
 * Endpoint: POST /api/telegram/notify-followers
 * Endpoint dispatching new-code notifications to game followers (Wave 2 spec).
 * Invoked by Muse after publishing newly collected codes to the platform.
 * 
 * Authentication:
 * - API key with TELEGRAM_NOTIFY or TELEGRAM_FULL scope
 * - Or static TELEGRAM_NOTIFY_KEY from env/config
 * - Or Master Secret (ADMIN_API_KEY)
 */

import {
  ensureTelegramSchema,
  formatFollowerDm,
  isDuplicatePost,
  recordPostedLog,
  sendTelegramApiMessage,
  isWithinVietnamNotificationWindow,
  getEffectiveTelegramConfig,
  normalizeCodes,
} from '../../services/telegram_service';
import { verifyAiKeyAuth } from '../../services/mission_service';

interface Env {
  DB?: D1Database;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_GROUP_ID?: string;
  TELEGRAM_NOTIFY_KEY?: string;
  ADMIN_API_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Api-Key, X-Telegram-Notify-Key, X-Sync-Key',
};

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  const { request, env } = context;

  if (!env.DB) {
    return new Response(JSON.stringify({ ok: false, error: 'Database not available' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }

  await ensureTelegramSchema(env.DB);

  // 1. Verify caller authorization
  const effectiveConfig = await getEffectiveTelegramConfig(env);
  const notifyKey = effectiveConfig.notify_key;

  const notifyHeader = request.headers.get('X-Telegram-Notify-Key') || '';
  const authHeader = request.headers.get('Authorization') || '';
  const apiKeyHeader = request.headers.get('X-Api-Key') || '';
  const syncHeader = request.headers.get('X-Sync-Key') || '';
  const rawKey = (notifyHeader || apiKeyHeader || syncHeader || authHeader.replace(/^Bearer\s+/i, '')).trim();

  let isAuthorized = false;

  if (notifyKey && rawKey === notifyKey.trim()) {
    isAuthorized = true;
  } else if (env.ADMIN_API_KEY && env.ADMIN_API_KEY.length >= 16 && rawKey === env.ADMIN_API_KEY.trim()) {
    isAuthorized = true;
  } else {
    const authResult = await verifyAiKeyAuth(request, env.DB, env as any, 'TELEGRAM_NOTIFY');
    if (authResult.authorized) {
      isAuthorized = true;
    }
  }

  if (!isAuthorized) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: 'Unauthorized: Invalid API key or missing TELEGRAM_NOTIFY scope.',
      }),
      { status: 401, headers: CORS_HEADERS }
    );
  }

  const botToken = effectiveConfig.bot_token;
  if (!botToken) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: 'telegram_not_configured: TELEGRAM_BOT_TOKEN is not configured.',
      }),
      { status: 400, headers: CORS_HEADERS }
    );
  }

  // 2. Parse and validate payload
  let payload: any = {};
  try {
    payload = await request.json();
  } catch {
    return new Response(
      JSON.stringify({ ok: false, error: 'Invalid JSON payload' }),
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const gameSlug = (payload.game_slug || '').toLowerCase().trim();
  const gameName = (payload.game_name || '').trim();
  let rawCodes = Array.isArray(payload.codes) ? payload.codes : [];

  if (!gameSlug || rawCodes.length === 0) {
    return new Response(
      JSON.stringify({ ok: false, error: 'Missing game_slug or codes list' }),
      { status: 400, headers: CORS_HEADERS }
    );
  }

  // Cap at 20 codes per request
  let truncated = false;
  if (rawCodes.length > 20) {
    rawCodes = rawCodes.slice(0, 20);
    truncated = true;
  }

  const normalizedCodes = normalizeCodes(rawCodes).filter((c) => Boolean(c.code));
  if (normalizedCodes.length === 0) {
    return new Response(
      JSON.stringify({ ok: false, error: 'No valid codes found in codes list' }),
      { status: 400, headers: CORS_HEADERS }
    );
  }

  // 3. Query followers subscribed to this game
  let subscribers: any[] = [];
  try {
    const subsRes: any = await env.DB.prepare(`
      SELECT user_id, chat_id, notify_types 
      FROM telegram_subscriptions 
      WHERE game_slug = ?
    `).bind(gameSlug).all();
    subscribers = subsRes.results || [];
  } catch (err: any) {
    return new Response(
      JSON.stringify({ ok: false, error: `Error querying followers: ${err.message}` }),
      { status: 500, headers: CORS_HEADERS }
    );
  }

  if (subscribers.length === 0) {
    return new Response(
      JSON.stringify({
        ok: true,
        sent: 0,
        held: 0,
        skipped: 0,
        duplicate: false,
        truncated,
        message: 'No users are currently following this game.',
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  }

  // 4. Filter followers meeting all 3 criteria:
  // (a) Linked: valid chat_id (non-null, non-empty, not starting with 'web:')
  // (b) Actively following this game (already in subscribers list)
  // (c) new_code enabled in notify_types
  let skipped = 0;
  const eligibleSubscribers: Array<{ user_id?: string; chat_id: string }> = [];

  for (const sub of subscribers) {
    const chatId = String(sub.chat_id || '').trim();
    const notifyTypes = String(sub.notify_types || '').toLowerCase();

    // Criterion 1: valid chat_id
    const isTelegramLinked = Boolean(chatId && !chatId.startsWith('web:'));
    // Criterion 3: new_code enabled
    const isNewCodeEnabled = notifyTypes.includes('new_code');

    if (isTelegramLinked && isNewCodeEnabled) {
      eligibleSubscribers.push({ user_id: sub.user_id, chat_id: chatId });
    } else {
      skipped++;
    }
  }

  if (eligibleSubscribers.length === 0) {
    return new Response(
      JSON.stringify({
        ok: true,
        sent: 0,
        held: 0,
        skipped,
        duplicate: false,
        truncated,
        message: 'No followers meet DM criteria (missing Telegram chat_id or new_code disabled).',
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  }

  // 5. Deduplicate per (game + code + chat_id) tuple
  // ref_key format: <game_slug>|<code>|dm:<chat_id>
  let totalCandidates = 0;
  let duplicateCount = 0;
  const toProcess: Array<{
    user_id?: string;
    chat_id: string;
    codesToSend: typeof normalizedCodes;
  }> = [];

  for (const sub of eligibleSubscribers) {
    const unpostedCodes: typeof normalizedCodes = [];
    for (const c of normalizedCodes) {
      totalCandidates++;
      const refKey = `${gameSlug}|${c.code}|dm:${sub.chat_id}`;
      const isDup = await isDuplicatePost(env.DB, refKey);
      if (isDup) {
        duplicateCount++;
      } else {
        unpostedCodes.push(c);
      }
    }
    if (unpostedCodes.length > 0) {
      toProcess.push({
        user_id: sub.user_id,
        chat_id: sub.chat_id,
        codesToSend: unpostedCodes,
      });
    }
  }

  // If all pairs were already sent previously -> duplicate = true
  if (totalCandidates > 0 && duplicateCount === totalCandidates) {
    return new Response(
      JSON.stringify({
        ok: true,
        sent: 0,
        held: 0,
        skipped,
        duplicate: true,
        truncated,
        message: 'All codes were already sent via DM to followers previously (deduplicated).',
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  }

  // 6. Check 09:00 - 22:00 ICT (Vietnam time) delivery window
  const inWindow = isWithinVietnamNotificationWindow();

  if (!inWindow) {
    // Outside window: queue in telegram_pending_dm for morning digest
    let held = 0;
    for (const item of toProcess) {
      for (const c of item.codesToSend) {
        const payloadJson = JSON.stringify({
          game_slug: gameSlug,
          game_name: gameName,
          code: c.code,
          rewards: c.rewards || '',
          expiry: c.expiry || '',
          game_url: payload.game_url || `https://universal-mall-shop.pages.dev/game/${gameSlug}`,
          source_name: payload.source_name || '',
        });

        await env.DB.prepare(`
          INSERT INTO telegram_pending_dm (user_id, chat_id, game_slug, code, payload_json, created_at)
          VALUES (?, ?, ?, ?, ?, datetime('now'))
        `).bind(item.user_id || null, item.chat_id, gameSlug, c.code, payloadJson).run().catch(() => {});
        held++;
      }
    }

    return new Response(
      JSON.stringify({
        ok: true,
        sent: 0,
        held,
        skipped,
        duplicate: false,
        truncated,
        message: `Outside 09:00–22:00 ICT window: queued ${held} DM notification(s) in telegram_pending_dm.`,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  }

  // 7. Within window: dispatch DMs immediately
  let sent = 0;
  for (const item of toProcess) {
    const dmText = formatFollowerDm({
      game_name: gameName,
      game_slug: gameSlug,
      codes: item.codesToSend,
      game_url: payload.game_url || `https://universal-mall-shop.pages.dev/game/${gameSlug}`,
    });

    const res = await sendTelegramApiMessage(botToken, item.chat_id, dmText, { parse_mode: 'HTML' });
    if (res.ok) {
      sent++;
      const msgId = String(res.message_id || Date.now());
      // Record deduplication log for each sent code
      for (const c of item.codesToSend) {
        const refKey = `${gameSlug}|${c.code}|dm:${item.chat_id}`;
        await recordPostedLog(
          env.DB,
          msgId,
          'personal_dm',
          refKey,
          item.chat_id,
          null,
          dmText
        );
      }
    } else {
      skipped++;
    }
  }

  return new Response(
    JSON.stringify({
      ok: true,
      sent,
      held: 0,
      skipped,
      duplicate: false,
      truncated,
      message: `Sent ${sent} new-code DM notification(s) to followers successfully.`,
    }),
    { status: 200, headers: CORS_HEADERS }
  );
}
