/**
 * Per-Seller Telegram Bot Webhook Endpoint
 * POST /api/webhooks/telegram/seller/:botPublicId
 *
 * Security (Fail-Closed):
 * 1. Lookup bot by opaque bot_public_id (does not leak seller_id).
 * 2. Verify X-Telegram-Bot-Api-Secret-Token via SHA-256 + timingSafeEqualStr + 1h rate limit
 *    BEFORE reading JSON body or decrypting bot token.
 * 3. Enforce Global Kill-Switch (bypassCache=true), APPROVED status, is_enabled=1, admin_locked=0,
 *    and seller ACTIVE / non-banned / non-vacation status.
 * 4. Deduplicate (bot_public_id, update_id) via INSERT OR IGNORE before executing any mutations.
 */

import { readJsonBodyWithLimit } from '../../../../services/security_utils';
import {
  decryptGatewaySecret,
  evaluateGatewayRateLimit,
  hashSecretSha256,
  timingSafeEqualStr,
} from '../../../../services/seller_gateway_shared';
import {
  SellerTelegramBotRow,
  SellerTelegramServiceEnv,
  ensureSellerTelegramBotSchema,
  getSellerTelegramBotGlobalPolicy,
  processSellerTelegramUpdate,
  recordSellerBotAuthFailure,
} from '../../../../services/seller_telegram_bot_service';

const MAX_WEBHOOK_BODY_BYTES = 65536;

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Telegram-Bot-Api-Secret-Token',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestPost: PagesFunction<SellerTelegramServiceEnv> = async (context) => {
  const { params, request, env } = context;
  const botPublicId = String(params?.botPublicId || '').trim();

  if (!botPublicId || botPublicId.length < 12 || !env.DB) {
    return new Response(
      JSON.stringify({ ok: false, code: 'BOT_NOT_FOUND', error: 'Not found' }),
      { status: 404, headers: CORS_HEADERS }
    );
  }

  await ensureSellerTelegramBotSchema(env.DB);

  // 1. Lookup bot by opaque public ID
  const bot = await env.DB.prepare(
    'SELECT * FROM seller_telegram_bots WHERE bot_public_id = ? LIMIT 1'
  )
    .bind(botPublicId)
    .first<SellerTelegramBotRow>();

  if (!bot) {
    return new Response(
      JSON.stringify({ ok: false, code: 'BOT_NOT_FOUND', error: 'Bot webhook not found' }),
      { status: 404, headers: CORS_HEADERS }
    );
  }

  // 2. Enforce auth failure rate limit BEFORE reading body
  const rateState = evaluateGatewayRateLimit(bot);
  if (rateState.blocked) {
    return new Response(
      JSON.stringify({ ok: false, code: 'WEBHOOK_RATE_LIMITED', error: 'Too many failed auth attempts' }),
      {
        status: 429,
        headers: { ...CORS_HEADERS, 'Retry-After': String(rateState.retryAfterSeconds) },
      }
    );
  }

  // 3. Verify Telegram secret header using SHA-256 + timing-safe comparison BEFORE reading body
  const headerSecret = (request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '').trim();
  const headerHash = headerSecret ? await hashSecretSha256(headerSecret) : '';
  if (!headerHash || !timingSafeEqualStr(headerHash, bot.webhook_secret_hash)) {
    await recordSellerBotAuthFailure(env.DB, bot);
    return new Response(
      JSON.stringify({ ok: false, code: 'TELEGRAM_WEBHOOK_UNAUTHORIZED', error: 'Forbidden' }),
      { status: 403, headers: CORS_HEADERS }
    );
  }

  // 4. Read bounded JSON payload
  const bodyRes = await readJsonBodyWithLimit<any>(request, MAX_WEBHOOK_BODY_BYTES);
  if (!bodyRes.ok) {
    return new Response(
      JSON.stringify({ ok: false, code: bodyRes.code, error: bodyRes.error }),
      { status: bodyRes.status, headers: CORS_HEADERS }
    );
  }
  const update = bodyRes.data;

  // 5. Check global kill-switch & bot/seller active state (return 200 ok:true ignored so Telegram doesn't infinitely retry while locked/disabled)
  const policy = await getSellerTelegramBotGlobalPolicy(env.DB);
  if (!policy.global_enabled) {
    return new Response(
      JSON.stringify({ ok: true, ignored: true, reason: 'GLOBAL_DISABLED' }),
      { status: 200, headers: CORS_HEADERS }
    );
  }
  if (
    Number(bot.is_enabled) !== 1 ||
    Number(bot.admin_locked) === 1 ||
    bot.approval_status !== 'APPROVED'
  ) {
    return new Response(
      JSON.stringify({ ok: true, ignored: true, reason: 'BOT_INACTIVE_OR_LOCKED' }),
      { status: 200, headers: CORS_HEADERS }
    );
  }

  const seller = await env.DB.prepare(
    `SELECT id, name, slug, owner_member_id, status, COALESCE(fraud_banned, 0) AS fraud_banned, COALESCE(is_vacation, 0) AS is_vacation
     FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1`
  )
    .bind(bot.seller_id)
    .first<{
      id: string;
      name: string;
      slug: string;
      owner_member_id: string;
      status: string;
      fraud_banned: number;
      is_vacation: number;
    }>();

  if (!seller || seller.status !== 'ACTIVE' || Number(seller.fraud_banned) === 1 || Number(seller.is_vacation) === 1) {
    return new Response(
      JSON.stringify({ ok: true, ignored: true, reason: 'SELLER_INACTIVE' }),
      { status: 200, headers: CORS_HEADERS }
    );
  }

  // 6. Idempotency deduplication by (bot_public_id, update_id)
  const updateId = typeof update?.update_id === 'number' ? Math.trunc(update.update_id) : null;
  if (updateId !== null) {
    const dedupRes = await env.DB.prepare(
      'INSERT OR IGNORE INTO seller_telegram_webhook_dedup (bot_public_id, update_id) VALUES (?, ?)'
    )
      .bind(bot.bot_public_id, updateId)
      .run();
    const inserted = Number((dedupRes as any)?.meta?.changes ?? (dedupRes as any)?.changes ?? 0);
    if (inserted === 0) {
      return new Response(
        JSON.stringify({ ok: true, duplicate: true, update_id: updateId }),
        { status: 200, headers: CORS_HEADERS }
      );
    }
  }

  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE seller_telegram_bots
     SET last_webhook_at = ?, last_webhook_error = NULL, unauth_fail_count_1h = 0, unauth_fail_window_started_at = NULL, updated_at = ?
     WHERE seller_id = ?`
  )
    .bind(nowIso, nowIso, bot.seller_id)
    .run()
    .catch(() => {});

  // Opportunistic TTL cleanup for dedup records older than 7 days
  if (updateId !== null && updateId % 50 === 0) {
    await env.DB.prepare(
      `DELETE FROM seller_telegram_webhook_dedup WHERE created_at < datetime('now', '-7 days')`
    )
      .run()
      .catch(() => {});
  }

  // 7. Decrypt bot token & process update
  let botToken = '';
  try {
    botToken = await decryptGatewaySecret(bot.bot_token_encrypted, env.MARKETPLACE_CODE_KEY);
  } catch (err: any) {
    await env.DB.prepare(
      'UPDATE seller_telegram_bots SET last_webhook_error = ?, updated_at = ? WHERE seller_id = ?'
    )
      .bind(String(err?.message || 'Decrypt failed').slice(0, 300), nowIso, bot.seller_id)
      .run()
      .catch(() => {});
    return new Response(
      JSON.stringify({ ok: true, ignored: true, reason: 'DECRYPT_UNAVAILABLE' }),
      { status: 200, headers: CORS_HEADERS }
    );
  }

  const origin = new URL(request.url).origin;
  try {
    const outcome = await processSellerTelegramUpdate({
      db: env.DB,
      env,
      bot,
      seller,
      botToken,
      update,
      origin,
    });
    return new Response(JSON.stringify({ ok: true, ...outcome }), { status: 200, headers: CORS_HEADERS });
  } catch (err: any) {
    await env.DB.prepare(
      'UPDATE seller_telegram_bots SET last_webhook_error = ?, updated_at = ? WHERE seller_id = ?'
    )
      .bind(String(err?.message || 'Update processing error').slice(0, 300), new Date().toISOString(), bot.seller_id)
      .run()
      .catch(() => {});
    // Return 200 so Telegram doesn't hammer the webhook in an infinite retry loop
    return new Response(
      JSON.stringify({ ok: true, handled: false, error: 'Internal handler error logged' }),
      { status: 200, headers: CORS_HEADERS }
    );
  }
};
