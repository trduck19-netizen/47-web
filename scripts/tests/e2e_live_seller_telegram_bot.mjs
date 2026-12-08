#!/usr/bin/env node
/**
 * Live @BotFather E2E Verification Script (§4(e)) — Zero Hardcoded Secrets (Rule 10)
 *
 * Supply temporary test credentials strictly via environment variables (NEVER commit tokens):
 *   TEST_TG_BOT_TOKEN=<token from @BotFather>
 *   TEST_TG_OWNER_CHAT_ID=<owner numeric telegram chat id>
 *   TEST_SELLER_TOKEN=<Universal Mall Seller OWNER JWT>
 *   TEST_ADMIN_TOKEN=<Universal Mall Admin JWT>
 *   TEST_SELLER_ID=<seller id>
 *   SITE_ORIGIN=https://universal-mall-shop.pages.dev (default)
 *   ADMIN_ORIGIN=https://admin-universal-mall.pages.dev (default)
 *   E2E_LOG_OUT=docs/e2e_live_seller_bot.log (optional UTF-8 output)
 *
 * Automatically disconnects & cleans up the temporary test bot in `finally` (Rule 7).
 */
import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';

dns.setDefaultResultOrder('ipv4first');

const BOT_TOKEN = String(process.env.TEST_TG_BOT_TOKEN || '').trim();
const OWNER_CHAT_ID = String(process.env.TEST_TG_OWNER_CHAT_ID || '').trim();
const SELLER_TOKEN = String(process.env.TEST_SELLER_TOKEN || '').trim();
const ADMIN_TOKEN = String(process.env.TEST_ADMIN_TOKEN || '').trim();
const SELLER_ID = String(process.env.TEST_SELLER_ID || '').trim();
const SITE_ORIGIN = String(process.env.SITE_ORIGIN || 'https://universal-mall-shop.pages.dev').replace(/\/$/, '');
const ADMIN_ORIGIN = String(process.env.ADMIN_ORIGIN || 'https://admin-universal-mall.pages.dev').replace(/\/$/, '');
const LOG_OUT = String(process.env.E2E_LOG_OUT || '').trim();

const lines = [];
function log(line) {
  lines.push(line);
  console.log(line);
}

function maskToken(tok) {
  if (!tok) return '(empty)';
  const idx = tok.indexOf(':');
  return idx > 0 ? `${tok.slice(0, idx + 1)}***${tok.slice(-4)}` : '***';
}

async function main() {
  log(`[LiveSellerBotE2E] UTC=${new Date().toISOString()} SITE=${SITE_ORIGIN} ADMIN=${ADMIN_ORIGIN}`);
  const missing = [];
  if (!BOT_TOKEN) missing.push('TEST_TG_BOT_TOKEN');
  if (!OWNER_CHAT_ID) missing.push('TEST_TG_OWNER_CHAT_ID');
  if (!SELLER_TOKEN) missing.push('TEST_SELLER_TOKEN');
  if (!ADMIN_TOKEN) missing.push('TEST_ADMIN_TOKEN');
  if (!SELLER_ID) missing.push('TEST_SELLER_ID');

  if (missing.length > 0) {
    log(`SKIPPED_MISSING_ENV=${missing.join(',')}`);
    log('Provide temporary @BotFather bot token + seller/admin JWT via env to run live Telegram API E2E.');
    process.exit(2);
  }

  let connected = false;
  try {
    // 1. Telegram getMe direct check
    const meRes = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/getMe`, { signal: AbortSignal.timeout(10000) });
    const meJson = await meRes.json();
    if (!meJson?.ok || !meJson?.result?.username) {
      throw new Error(`Telegram getMe failed: ${JSON.stringify(meJson)}`);
    }
    log(`STEP_1_GETME=OK bot=@${meJson.result.username} token=${maskToken(BOT_TOKEN)}`);

    // 2. Seller PUT attach bot
    const putRes = await fetch(`${SITE_ORIGIN}/api/seller/telegram-bot`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SELLER_TOKEN}` },
      body: JSON.stringify({ bot_token: BOT_TOKEN, owner_notify_chat_id: OWNER_CHAT_ID, default_lang: 'vi' }),
      signal: AbortSignal.timeout(15000),
    });
    const putJson = await putRes.json();
    if (!putRes.ok || !putJson?.success) {
      throw new Error(`Seller PUT failed (${putRes.status}): ${JSON.stringify(putJson)}`);
    }
    connected = true;
    log(`STEP_2_SELLER_PUT=OK approval_status=${putJson.bot?.approval_status}`);

    // 3. Admin APPROVE -> syncs live Telegram setWebhook + Menu Button
    const apprRes = await fetch(
      `${ADMIN_ORIGIN}/api/admin/seller-telegram-bots/${encodeURIComponent(SELLER_ID)}/approve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_TOKEN}` },
        body: JSON.stringify({}),
        signal: AbortSignal.timeout(15000),
      }
    );
    const apprJson = await apprRes.json();
    if (!apprRes.ok || !apprJson?.success) {
      throw new Error(`Admin APPROVE failed (${apprRes.status}): ${JSON.stringify(apprJson)}`);
    }
    log(`STEP_3_ADMIN_APPROVE=OK webhook_synced=${Boolean(apprJson.webhook_sync?.ok)}`);

    // 4. Verify live getWebhookInfo via Telegram API
    const whRes = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/getWebhookInfo`, { signal: AbortSignal.timeout(10000) });
    const whJson = await whRes.json();
    const whUrl = String(whJson?.result?.url || '');
    if (!whUrl.includes('/api/webhooks/telegram/seller/')) {
      throw new Error(`Unexpected live webhook URL: ${whUrl}`);
    }
    log(`STEP_4_WEBHOOK_INFO=OK url=${whUrl.replace(/\/seller\/[^/]+$/, '/seller/***')}`);

    // 5. Verify Mini App storefront URL returns 200 with Telegram frame-ancestors
    const miniUrl = String(putJson.bot?.mini_app_url || '');
    const miniRes = await fetch(miniUrl, { signal: AbortSignal.timeout(10000) });
    const csp = miniRes.headers.get('content-security-policy') || '';
    if (miniRes.status !== 200 || !csp.includes('https://web.telegram.org')) {
      throw new Error(`Mini App URL check failed: status=${miniRes.status}`);
    }
    log(`STEP_5_MINIAPP_HTTP=OK status=200 telegram_frame_ancestors=true`);
    log('LIVE_SELLER_BOT_E2E_EXIT=0');
  } finally {
    if (connected) {
      try {
        const delRes = await fetch(`${SITE_ORIGIN}/api/seller/telegram-bot`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${SELLER_TOKEN}` },
          signal: AbortSignal.timeout(15000),
        });
        log(`CLEANUP_DELETE_BOT_HTTP=${delRes.status}`);
      } catch (e) {
        log(`CLEANUP_DELETE_BOT_ERR=${String(e)}`);
      }
    }
    if (LOG_OUT) {
      const target = path.resolve(LOG_OUT);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, `${lines.join('\n')}\n`, 'utf8');
    }
  }
}

main().catch((err) => {
  log(`LIVE_SELLER_BOT_E2E_ERROR=${err?.message || String(err)}`);
  process.exit(1);
});
