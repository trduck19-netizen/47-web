/**
 * Member One-Time Link Generator for a Specific Seller Telegram Bot
 * POST /api/telegram/seller-link
 * Body: { seller_id?: string, seller_slug?: string }
 *
 * Generates a 15-minute 1-time deep-link https://t.me/<bot_username>?start=link_<token>
 * so a logged-in Universal Mall buyer can link their Core Wallet to a Shop's Bot without
 * colliding with the platform's official Telegram bot binding.
 */

import { verifyMemberAuth } from '../../services/mission_service';
import { assertPlatformWalletEnabled } from '../../services/marketplace_service';
import {
  SellerTelegramBotRow,
  SellerTelegramServiceEnv,
  ensureSellerTelegramBotSchema,
  generateRandomHex,
  getSellerTelegramBotGlobalPolicy,
} from '../../services/seller_telegram_bot_service';

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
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
    const auth = await verifyMemberAuth(request, env as any);
    if (!auth.authorized || !auth.member) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Please sign in to link your Core Wallet with the Bot.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }
    const walletGateRes = await assertPlatformWalletEnabled(env.DB, CORS_HEADERS);
    if (walletGateRes) return walletGateRes;
    await ensureSellerTelegramBotSchema(env.DB);

    const policy = await getSellerTelegramBotGlobalPolicy(env.DB);
    if (!policy.global_enabled) {
      return new Response(
        JSON.stringify({ success: false, code: 'GLOBAL_DISABLED', error: 'Seller Telegram Bot feature is temporarily disabled.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => null)) as { seller_id?: string; seller_slug?: string } | null;
    const sellerIdInput = String(body?.seller_id || '').trim();
    const sellerSlugInput = String(body?.seller_slug || '').trim();
    if (!sellerIdInput && !sellerSlugInput) {
      return new Response(JSON.stringify({ success: false, error: 'Missing seller_id or seller_slug.' }), {
        status: 400,
        headers: CORS_HEADERS,
      });
    }

    const seller = sellerIdInput
      ? await env.DB.prepare(
          `SELECT id, name, slug FROM sellers
           WHERE id = ? AND status = 'ACTIVE' AND COALESCE(fraud_banned, 0) = 0 AND COALESCE(is_vacation, 0) = 0 AND deleted_at IS NULL LIMIT 1`
        )
          .bind(sellerIdInput)
          .first<{ id: string; name: string; slug: string }>()
      : await env.DB.prepare(
          `SELECT id, name, slug FROM sellers
           WHERE slug = ? AND status = 'ACTIVE' AND COALESCE(fraud_banned, 0) = 0 AND COALESCE(is_vacation, 0) = 0 AND deleted_at IS NULL LIMIT 1`
        )
          .bind(sellerSlugInput)
          .first<{ id: string; name: string; slug: string }>();

    if (!seller) {
      return new Response(JSON.stringify({ success: false, error: 'Store does not exist or is inactive.' }), {
        status: 404,
        headers: CORS_HEADERS,
      });
    }

    const bot = await env.DB.prepare(
      `SELECT bot_username, approval_status, is_enabled, admin_locked
       FROM seller_telegram_bots WHERE seller_id = ? LIMIT 1`
    )
      .bind(seller.id)
      .first<Pick<SellerTelegramBotRow, 'bot_username' | 'approval_status' | 'is_enabled' | 'admin_locked'>>();

    if (!bot || bot.approval_status !== 'APPROVED' || Number(bot.is_enabled) !== 1 || Number(bot.admin_locked) === 1) {
      return new Response(
        JSON.stringify({ success: false, code: 'BOT_NOT_ACTIVE', error: 'Store has not activated a Telegram Bot.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const token = generateRandomHex(16);
    const nowIso = new Date().toISOString();
    const expiresIso = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    await env.DB.prepare(
      `INSERT INTO seller_telegram_link_tokens (token, seller_id, member_id, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?)`
    )
      .bind(token, seller.id, auth.member.id, expiresIso, nowIso)
      .run();

    const deepLink = `https://t.me/${encodeURIComponent(bot.bot_username)}?start=link_${token}`;
    return new Response(
      JSON.stringify({
        success: true,
        bot_username: bot.bot_username,
        deep_link: deepLink,
        expires_at: expiresIso,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Error creating Telegram Bot link.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
