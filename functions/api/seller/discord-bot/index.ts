/**
 * Seller Discord Bot Configuration API (Dual Mode: Mode 1 Shared + Mode 2 BYO Bot)
 * - GET    /api/seller/discord-bot  (Any seller role — read-only for staff, full view for OWNER)
 * - PUT    /api/seller/discord-bot  (OWNER interactive session ONLY — blocks wcg_ai_usr_* / wcg_sk_*)
 * - DELETE /api/seller/discord-bot  (OWNER interactive session ONLY — removes BYO credentials & cache)
 */

import {
  isValidDiscordPublicKeyHex,
  isValidDiscordSnowflake,
  isValidDiscordWebhookUrl,
  maskDiscordToken,
  maskDiscordWebhookUrl,
  sanitizeDiscordText,
} from '../../../services/discord_crypto_utils';
import {
  SellerDiscordBotMode,
  SellerDiscordBotRow,
  SellerDiscordGuildLinkRow,
  SellerDiscordServiceEnv,
  buildSafeSellerDiscordBotView,
  generateDiscordRandomHex,
  getSellerActiveDiscordGateways,
  getSellerDiscordBotGlobalPolicy,
  invalidateDiscordByoCache,
  isPlatformDiscordBotConflict,
  listSellerProductsWithDiscordChannels,
} from '../../../services/seller_discord_bot_service';
import { encryptGatewaySecret, hashSecretSha256 } from '../../../services/seller_gateway_shared';
import { isSellerProActive } from '../../../services/seller_saas_service';
import { verifyStoreApiAccess } from '../../../services/store_api_service';

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
};

const VALID_LOCALES = new Set(['vi', 'en', 'zh', 'th', 'lo', 'ru']);

function jsonRes(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS });
}

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestGet: PagesFunction<SellerDiscordServiceEnv> = async (context) => {
  const { request, env } = context;
  if (!env.DB) return jsonRes({ success: false, error: 'Database not ready' }, 500);

  // ISSUE-424: Auth BEFORE any feature/policy gate
  const storeAuth = await verifyStoreApiAccess(request, env as any, { allowReadOnly: true });
  if (!storeAuth.authorized || !storeAuth.seller) {
    return jsonRes({ success: false, error: storeAuth.error || 'Unauthorized' }, storeAuth.status || 401);
  }

  const seller = storeAuth.seller;
  const origin = new URL(request.url).origin;
  const [policy, bot, guildsRes, gwInfo, products] = await Promise.all([
    getSellerDiscordBotGlobalPolicy(env.DB),
    env.DB.prepare('SELECT * FROM seller_discord_bots WHERE seller_id = ? LIMIT 1').bind(seller.id).first<SellerDiscordBotRow>(),
    env.DB
      .prepare('SELECT * FROM seller_discord_guild_links WHERE seller_id = ? AND is_active = 1 ORDER BY linked_at DESC')
      .bind(seller.id)
      .all<SellerDiscordGuildLinkRow>(),
    getSellerActiveDiscordGateways(env.DB, seller.id),
    listSellerProductsWithDiscordChannels(env.DB, seller.id),
  ]);

  const proActive = isSellerProActive((seller as any).saas_plan_tier, (seller as any).saas_plan_expires_at);

  return jsonRes({
    success: true,
    can_edit: storeAuth.role === 'OWNER' && storeAuth.authType === 'MEMBER_SESSION',
    role: storeAuth.role,
    policy,
    seller_is_pro: proActive,
    active_gateways: gwInfo.gateways,
    bot: buildSafeSellerDiscordBotView({
      seller,
      bot: bot || null,
      guildLinks: guildsRes.results || [],
      origin,
      env,
    }),
    products,
  });
};

export const onRequestPut: PagesFunction<SellerDiscordServiceEnv> = async (context) => {
  const { request, env } = context;
  if (!env.DB) return jsonRes({ success: false, error: 'Database not ready' }, 500);

  // ISSUE-424 & ISSUE-421: Auth + Interactive OWNER Session BEFORE feature gate
  const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
  if (!storeAuth.authorized || !storeAuth.seller) {
    return jsonRes({ success: false, error: storeAuth.error || 'Only the Store Owner (OWNER) can configure the Discord Bot.' }, storeAuth.status || 403);
  }
  if (storeAuth.authType !== 'MEMBER_SESSION') {
    return jsonRes(
      {
        success: false,
        code: 'INTERACTIVE_SESSION_REQUIRED',
        error: 'Discord Bot configuration requires an interactive web login session (automated API keys are not allowed).',
      },
      403
    );
  }

  const seller = storeAuth.seller;
  if (seller.status !== 'ACTIVE' || Number((seller as any).fraud_banned || 0) === 1) {
    return jsonRes(
      {
        success: false,
        code: 'SELLER_NOT_ACTIVE',
        error: 'Only active (ACTIVE), unrestricted stores can activate the Discord Bot.',
      },
      403
    );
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

  const existing = await env.DB
    .prepare('SELECT * FROM seller_discord_bots WHERE seller_id = ? LIMIT 1')
    .bind(seller.id)
    .first<SellerDiscordBotRow>();

  const reqModeRaw = String(body.mode || existing?.mode || 'PLATFORM_SHARED').trim().toUpperCase();
  const mode: SellerDiscordBotMode =
    reqModeRaw === 'BYO_BOT' || reqModeRaw === 'BOTH' ? reqModeRaw : 'PLATFORM_SHARED';

  const appIdInput = typeof body.application_id === 'string' ? body.application_id.trim() : '';
  const pubKeyInput = typeof body.public_key === 'string' ? body.public_key.trim().toLowerCase() : '';
  const botTokenInput = typeof body.bot_token === 'string' ? body.bot_token.trim() : '';
  const isUpdatingByo = Boolean(appIdInput || pubKeyInput || botTokenInput || mode === 'BYO_BOT' || mode === 'BOTH');

  if (isUpdatingByo && policy.byo_require_pro) {
    const proActive = isSellerProActive((seller as any).saas_plan_tier, (seller as any).saas_plan_expires_at);
    if (!proActive) {
      return jsonRes(
        {
          success: false,
          code: 'SELLER_PRO_REQUIRED_FOR_BYO_DISCORD',
          error: 'Custom BYO Discord Bot mode requires the Seller Pro SaaS plan.',
        },
        403
      );
    }
  }

  let nextBotPublicId = existing?.bot_public_id || null;
  let nextAppId = existing?.application_id || null;
  let nextPubKey = existing?.public_key || null;
  let nextTokenEnc = existing?.bot_token_encrypted || null;
  let nextTokenHash = existing?.bot_token_hash || null;
  let nextTokenPrefix = existing?.bot_token_prefix || null;
  let nextApprovalStatus = existing?.approval_status || 'APPROVED';

  if (appIdInput || pubKeyInput || botTokenInput) {
    const effAppId = appIdInput || existing?.application_id || '';
    const effPubKey = pubKeyInput || existing?.public_key || '';
    if (!isValidDiscordSnowflake(effAppId)) {
      return jsonRes({ success: false, code: 'INVALID_DISCORD_APP_ID', error: 'Invalid Discord Application ID (must be 17-22 digits).' }, 400);
    }
    if (!isValidDiscordPublicKeyHex(effPubKey)) {
      return jsonRes({ success: false, code: 'INVALID_DISCORD_PUBLIC_KEY', error: 'Discord Public Key must be exactly 64 hex characters.' }, 400);
    }
    if (botTokenInput && botTokenInput.length < 20) {
      return jsonRes({ success: false, code: 'INVALID_DISCORD_BOT_TOKEN', error: 'Invalid Discord Bot Token.' }, 400);
    }
    if (!existing?.bot_token_encrypted && !botTokenInput) {
      return jsonRes({ success: false, code: 'MISSING_DISCORD_BOT_TOKEN', error: 'Please enter a Bot Token when configuring a BYO Bot for the first time.' }, 400);
    }

    // Block Platform Bot hijacking
    if (await isPlatformDiscordBotConflict(env, { applicationId: effAppId, publicKey: effPubKey, botToken: botTokenInput || undefined })) {
      return jsonRes(
        {
          success: false,
          code: 'DISCORD_PLATFORM_BOT_RESERVED',
          error: 'These Discord Bot credentials match the official platform bot and cannot be registered as a BYO Bot.',
        },
        409
      );
    }

    nextBotPublicId = existing?.bot_public_id || `dcb_${generateDiscordRandomHex(10)}`;
    nextAppId = effAppId;
    nextPubKey = effPubKey;
    if (botTokenInput) {
      nextTokenHash = await hashSecretSha256(botTokenInput);
      nextTokenEnc = await encryptGatewaySecret(botTokenInput, env.MARKETPLACE_CODE_KEY);
      nextTokenPrefix = maskDiscordToken(botTokenInput);
    }
    const credsChanged =
      effAppId !== existing?.application_id ||
      effPubKey !== existing?.public_key ||
      Boolean(botTokenInput && nextTokenHash !== existing?.bot_token_hash);
    if (credsChanged) {
      nextApprovalStatus = policy.require_approval ? 'PENDING_APPROVAL' : 'APPROVED';
    }
  }

  let nextOwnerWebhookEnc = existing?.owner_webhook_url_encrypted || null;
  let nextOwnerWebhookPrefix = existing?.owner_webhook_prefix || null;
  if (typeof body.owner_webhook_url === 'string') {
    const rawWh = body.owner_webhook_url.trim();
    if (rawWh === '') {
      nextOwnerWebhookEnc = null;
      nextOwnerWebhookPrefix = null;
    } else {
      if (!isValidDiscordWebhookUrl(rawWh)) {
        return jsonRes(
          {
            success: false,
            code: 'INVALID_DISCORD_WEBHOOK_URL',
            error: 'Discord Webhook URL must belong to a valid https://discord.com/api/webhooks/... endpoint.',
          },
          400
        );
      }
      nextOwnerWebhookEnc = await encryptGatewaySecret(rawWh, env.MARKETPLACE_CODE_KEY);
      nextOwnerWebhookPrefix = maskDiscordWebhookUrl(rawWh);
    }
  }

  const defaultLangRaw = String(body.default_lang || existing?.default_lang || 'vi').trim().toLowerCase();
  const defaultLang = VALID_LOCALES.has(defaultLangRaw) ? defaultLangRaw : 'vi';
  const isEnabled = typeof body.is_enabled === 'boolean' ? (body.is_enabled ? 1 : 0) : existing ? existing.is_enabled : 1;
  const notifyNewOrder =
    typeof body.notify_new_order === 'boolean' ? (body.notify_new_order ? 1 : 0) : existing ? existing.notify_new_order : 1;
  const notifyLowStock =
    typeof body.notify_low_stock === 'boolean' ? (body.notify_low_stock ? 1 : 0) : existing ? existing.notify_low_stock : 1;
  const notifyNewDispute =
    typeof body.notify_new_dispute === 'boolean' ? (body.notify_new_dispute ? 1 : 0) : existing ? existing.notify_new_dispute : 1;
  const botUsername =
    typeof body.bot_username === 'string' ? sanitizeDiscordText(body.bot_username, 80) || null : existing?.bot_username || null;
  const welcomeVi =
    typeof body.welcome_message_vi === 'string'
      ? sanitizeDiscordText(body.welcome_message_vi, 400) || null
      : existing?.welcome_message_vi || null;
  const welcomeEn =
    typeof body.welcome_message_en === 'string'
      ? sanitizeDiscordText(body.welcome_message_en, 400) || null
      : existing?.welcome_message_en || null;
  const supportContact =
    typeof body.support_contact === 'string'
      ? sanitizeDiscordText(body.support_contact, 160) || null
      : existing?.support_contact || null;

  const nowIso = new Date().toISOString();
  try {
    await env.DB
      .prepare(
        `INSERT INTO seller_discord_bots (
           seller_id, mode, bot_public_id, application_id, public_key,
           bot_token_encrypted, bot_token_hash, bot_token_prefix, bot_username,
           is_enabled, approval_status, default_lang,
           welcome_message_vi, welcome_message_en, support_contact,
           owner_webhook_url_encrypted, owner_webhook_prefix,
           notify_new_order, notify_low_stock, notify_new_dispute,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(seller_id) DO UPDATE SET
           mode = excluded.mode,
           bot_public_id = excluded.bot_public_id,
           application_id = excluded.application_id,
           public_key = excluded.public_key,
           bot_token_encrypted = excluded.bot_token_encrypted,
           bot_token_hash = excluded.bot_token_hash,
           bot_token_prefix = excluded.bot_token_prefix,
           bot_username = excluded.bot_username,
           is_enabled = excluded.is_enabled,
           approval_status = excluded.approval_status,
           default_lang = excluded.default_lang,
           welcome_message_vi = excluded.welcome_message_vi,
           welcome_message_en = excluded.welcome_message_en,
           support_contact = excluded.support_contact,
           owner_webhook_url_encrypted = excluded.owner_webhook_url_encrypted,
           owner_webhook_prefix = excluded.owner_webhook_prefix,
           notify_new_order = excluded.notify_new_order,
           notify_low_stock = excluded.notify_low_stock,
           notify_new_dispute = excluded.notify_new_dispute,
           updated_at = excluded.updated_at`
      )
      .bind(
        seller.id,
        mode,
        nextBotPublicId,
        nextAppId,
        nextPubKey,
        nextTokenEnc,
        nextTokenHash,
        nextTokenPrefix,
        botUsername,
        isEnabled,
        nextApprovalStatus,
        defaultLang,
        welcomeVi,
        welcomeEn,
        supportContact,
        nextOwnerWebhookEnc,
        nextOwnerWebhookPrefix,
        notifyNewOrder,
        notifyLowStock,
        notifyNewDispute,
        existing?.created_at || nowIso,
        nowIso
      )
      .run();
  } catch (err: any) {
    if (/UNIQUE/i.test(String(err?.message || ''))) {
      return jsonRes(
        {
          success: false,
          code: 'DISCORD_BOT_CREDENTIALS_IN_USE',
          error: 'This Application ID, Public Key, or Bot Token is already in use by another store.',
        },
        409
      );
    }
    throw err;
  }

  invalidateDiscordByoCache(existing?.bot_public_id);
  invalidateDiscordByoCache(nextBotPublicId);

  const [updated, guildsRes] = await Promise.all([
    env.DB.prepare('SELECT * FROM seller_discord_bots WHERE seller_id = ? LIMIT 1').bind(seller.id).first<SellerDiscordBotRow>(),
    env.DB
      .prepare('SELECT * FROM seller_discord_guild_links WHERE seller_id = ? AND is_active = 1 ORDER BY linked_at DESC')
      .bind(seller.id)
      .all<SellerDiscordGuildLinkRow>(),
  ]);

  return jsonRes({
    success: true,
    bot: buildSafeSellerDiscordBotView({
      seller,
      bot: updated || null,
      guildLinks: guildsRes.results || [],
      origin: new URL(request.url).origin,
      env,
    }),
  });
};

export const onRequestDelete: PagesFunction<SellerDiscordServiceEnv> = async (context) => {
  const { request, env } = context;
  if (!env.DB) return jsonRes({ success: false, error: 'Database not ready' }, 500);

  const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
  if (!storeAuth.authorized || !storeAuth.seller) {
    return jsonRes({ success: false, error: storeAuth.error || 'Unauthorized' }, storeAuth.status || 403);
  }
  if (storeAuth.authType !== 'MEMBER_SESSION') {
    return jsonRes({ success: false, code: 'INTERACTIVE_SESSION_REQUIRED', error: 'Interactive Web session required.' }, 403);
  }

  const existing = await env.DB
    .prepare('SELECT bot_public_id FROM seller_discord_bots WHERE seller_id = ? LIMIT 1')
    .bind(storeAuth.seller.id)
    .first<{ bot_public_id: string | null }>();

  await env.DB
    .prepare(
      `UPDATE seller_discord_bots
       SET mode = 'PLATFORM_SHARED',
           bot_public_id = NULL,
           application_id = NULL,
           public_key = NULL,
           bot_token_encrypted = NULL,
           bot_token_hash = NULL,
           bot_token_prefix = NULL,
           commands_synced_at = NULL,
           updated_at = ?
       WHERE seller_id = ?`
    )
    .bind(new Date().toISOString(), storeAuth.seller.id)
    .run();

  invalidateDiscordByoCache(existing?.bot_public_id);
  return jsonRes({ success: true });
};
