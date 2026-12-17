/**
 * Seller Telegram Bot Configuration API
 * - GET    /api/seller/telegram-bot  (ANY seller role — read-only for staff, full view for OWNER)
 * - PUT    /api/seller/telegram-bot  (OWNER only — connect/update bot token, texts, notify settings)
 * - DELETE /api/seller/telegram-bot  (OWNER only — disconnect bot & call deleteWebhook)
 */

import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { getMarketplaceConfig, readPlatformWalletEnabledStrict } from '../../../services/marketplace_service';
import {
  SellerGatewayConfigError,
  encryptGatewaySecret,
  hashSecretSha256,
} from '../../../services/seller_gateway_shared';
import { SellerSepayConfigRow, evaluateSellerQrEligibility } from '../../../services/seller_sepay_service';
import { SellerMomoConfigRow, evaluateSellerMomoEligibility } from '../../../services/seller_momo_service';
import { SellerCryptoConfigRow, evaluateSellerCryptoEligibility } from '../../../services/seller_crypto_service';
import { SellerAlipayConfigRow, evaluateSellerAlipayEligibility } from '../../../services/seller_alipay_service';
import {
  SellerBotCheckoutMode,
  SellerBotLang,
  SellerTelegramBotRow,
  SellerTelegramServiceEnv,
  buildSellerMiniAppUrl,
  buildSellerWebhookUrl,
  disconnectBotWebhookSafe,
  ensureSellerTelegramBotSchema,
  generateRandomHex,
  getSellerTelegramBotGlobalPolicy,
  isPlatformOfficialBotToken,
  isSafeHttpsUrl,
  listSellerProductsWithTelegramChannels,
  maskTelegramBotToken,
  normalizeCheckoutMode,
  normalizeSellerBotLang,
  sanitizeShortText,
  syncBotWebhookAndMenu,
  telegramGetMe,
  toLegacyBotLang,
  validateTelegramBotTokenFormat,
} from '../../../services/seller_telegram_bot_service';

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

function buildSafeSellerBotView(params: {
  seller: any;
  bot: SellerTelegramBotRow | null;
  origin: string;
}) {
  const { seller, bot, origin } = params;
  const lang: SellerBotLang = normalizeSellerBotLang(bot?.lang_code || bot?.default_lang, 'vi');
  const checkoutMode: SellerBotCheckoutMode = normalizeCheckoutMode(bot?.checkout_mode);
  const miniAppUrl = buildSellerMiniAppUrl(origin, String(seller.slug || seller.id), lang);
  if (!bot) {
    return {
      configured: false,
      mini_app_url: miniAppUrl,
      webhook_url: null,
      bot_public_id: null,
      bot_username: null,
      bot_display_name: null,
      bot_token_prefix: null,
      is_enabled: false,
      approval_status: null,
      approval_note: null,
      admin_locked: false,
      admin_lock_reason: null,
      default_lang: 'vi' as SellerBotLang,
      lang_code: 'vi' as SellerBotLang,
      checkout_mode: 'HYBRID_CHAT_FIRST' as SellerBotCheckoutMode,
      welcome_message_vi: '',
      welcome_message_en: '',
      support_contact: '',
      warranty_note_vi: '',
      warranty_note_en: '',
      channel_url: '',
      owner_notify_chat_id: '',
      notify_new_order: true,
      notify_low_stock: true,
      webhook_synced_at: null,
      last_webhook_at: null,
      last_webhook_error: null,
      total_bot_orders: 0,
      total_bot_revenue_vnd: 0,
    };
  }
  return {
    configured: true,
    mini_app_url: miniAppUrl,
    webhook_url: buildSellerWebhookUrl(origin, bot.bot_public_id),
    bot_public_id: bot.bot_public_id,
    bot_username: bot.bot_username,
    bot_display_name: bot.bot_display_name || null,
    bot_token_prefix: bot.bot_token_prefix,
    is_enabled: Number(bot.is_enabled) === 1,
    approval_status: bot.approval_status,
    approval_note: bot.approval_note || null,
    approved_at: bot.approved_at || null,
    admin_locked: Number(bot.admin_locked) === 1,
    admin_lock_reason: bot.admin_lock_reason || null,
    default_lang: lang,
    lang_code: lang,
    checkout_mode: checkoutMode,
    welcome_message_vi: bot.welcome_message_vi || '',
    welcome_message_en: bot.welcome_message_en || '',
    support_contact: bot.support_contact || '',
    warranty_note_vi: bot.warranty_note_vi || '',
    warranty_note_en: bot.warranty_note_en || '',
    channel_url: bot.channel_url || '',
    owner_notify_chat_id: bot.owner_notify_chat_id || '',
    notify_new_order: Number(bot.notify_new_order) === 1,
    notify_low_stock: Number(bot.notify_low_stock) === 1,
    webhook_synced_at: bot.webhook_synced_at || null,
    last_webhook_at: bot.last_webhook_at || null,
    last_webhook_error: bot.last_webhook_error || null,
    total_bot_orders: Number(bot.total_bot_orders || 0),
    total_bot_revenue_vnd: Number(bot.total_bot_revenue_vnd || 0),
    updated_at: bot.updated_at,
  };
}

export const onRequestGet: PagesFunction<SellerTelegramServiceEnv> = async (context) => {
  const { request, env } = context;
  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error: 'Database not ready' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }
    await ensureSellerTelegramBotSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, {
      requiredRole: 'ANY',
      allowReadOnly: true,
    });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Please sign in to the Seller Portal.' }),
        { status: storeAuth.status || 403, headers: CORS_HEADERS }
      );
    }

    const seller = storeAuth.seller;
    const bot = await env.DB.prepare('SELECT * FROM seller_telegram_bots WHERE seller_id = ? LIMIT 1')
      .bind(seller.id)
      .first<SellerTelegramBotRow>();
    const activeCheckoutMode = normalizeCheckoutMode(bot?.checkout_mode);

    const [
      policy,
      products,
      sepayCfg,
      momoCfg,
      cryptoCfg,
      alipayCfg,
      uqrCntRow,
      mConfig,
      custStats,
      watchStats,
      recentOrders,
    ] = await Promise.all([
      getSellerTelegramBotGlobalPolicy(env.DB),
      listSellerProductsWithTelegramChannels(env.DB, seller.id, activeCheckoutMode),
      env.DB.prepare('SELECT * FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
        .bind(seller.id)
        .first<SellerSepayConfigRow>(),
      env.DB.prepare('SELECT * FROM seller_momo_config WHERE seller_id = ? LIMIT 1')
        .bind(seller.id)
        .first<SellerMomoConfigRow>(),
      env.DB.prepare('SELECT * FROM seller_crypto_config WHERE seller_id = ? LIMIT 1')
        .bind(seller.id)
        .first<SellerCryptoConfigRow>()
        .catch(() => null),
      env.DB.prepare('SELECT * FROM seller_alipay_config WHERE seller_id = ? LIMIT 1')
        .bind(seller.id)
        .first<SellerAlipayConfigRow>()
        .catch(() => null),
      env.DB.prepare('SELECT COUNT(*) AS cnt FROM seller_qr_gateways WHERE seller_id = ? AND is_enabled = 1 AND admin_locked = 0')
        .bind(seller.id)
        .first<{ cnt: number }>()
        .catch(() => ({ cnt: 0 })),
      getMarketplaceConfig(env.DB),
      env.DB.prepare(
        `SELECT COUNT(*) AS total_customers,
                SUM(CASE WHEN linked_member_id IS NOT NULL THEN 1 ELSE 0 END) AS linked_customers
         FROM seller_telegram_customers WHERE seller_id = ?`
      )
        .bind(seller.id)
        .first<{ total_customers: number; linked_customers: number }>(),
      env.DB.prepare(
        `SELECT COUNT(*) AS active_watches
         FROM seller_telegram_stock_watches
         WHERE seller_id = ? AND status = 'ACTIVE'`
      )
        .bind(seller.id)
        .first<{ active_watches: number }>()
        .catch(() => ({ active_watches: 0 })),
      env.DB.prepare(
        `SELECT stbo.order_id, stbo.telegram_user_id, stbo.delivery_notify_status, stbo.owner_notify_status,
                stbo.last_notify_error, stbo.created_at,
                so.order_code, so.product_name, so.price_core, so.status, so.payment_method
         FROM seller_telegram_bot_orders stbo
         JOIN seller_orders so ON so.id = stbo.order_id
         WHERE stbo.seller_id = ? AND so.deleted_at IS NULL
         ORDER BY stbo.created_at DESC
         LIMIT 20`
      )
        .bind(seller.id)
        .all<any>(),
    ]);

    const sepayReady = evaluateSellerQrEligibility({ sepayConfig: sepayCfg, marketplaceConfig: mConfig }).eligible;
    const momoReady = evaluateSellerMomoEligibility({
      momoConfig: momoCfg,
      marketplaceConfig: mConfig,
    }).eligible;
    const cryptoReady = evaluateSellerCryptoEligibility({
      cryptoConfig: cryptoCfg,
      marketplaceConfig: mConfig,
    }).eligible;
    const alipayReady = evaluateSellerAlipayEligibility({
      alipayConfig: alipayCfg,
      marketplaceConfig: mConfig,
    }).eligible;
    const universalQrReady = Number(uqrCntRow?.cnt || 0) > 0;

    // Preserve legacy channel_summary from classifyProductTelegramChannel (Suite #57 contract),
    // and expose checkout_mode-aware effective_channel_summary for PLAN-07 UI badges.
    const channelSummary = {
      total: products.length,
      bot_chat_direct: products.filter((p) => p.channel_mode === 'BOT_CHAT_DIRECT').length,
      mini_app_redirect: products.filter((p) => p.channel_mode === 'MINI_APP_REDIRECT').length,
      hidden: products.filter((p) => p.channel_mode === 'HIDDEN').length,
    };
    const effectiveChannelSummary = {
      total: products.length,
      bot_chat_direct: products.filter((p) => (p.effective_channel_mode || p.channel_mode) === 'BOT_CHAT_DIRECT').length,
      mini_app_redirect: products.filter((p) => (p.effective_channel_mode || p.channel_mode) === 'MINI_APP_REDIRECT').length,
      hidden: products.filter((p) => (p.effective_channel_mode || p.channel_mode) === 'HIDDEN').length,
    };

    const origin = new URL(request.url).origin;
    return new Response(
      JSON.stringify({
        success: true,
        can_edit: storeAuth.role === 'OWNER',
        role: storeAuth.role,
        seller: {
          id: seller.id,
          name: seller.name,
          slug: seller.slug,
          status: seller.status,
        },
        policy,
        payment_readiness: {
          sepay_ready: sepayReady,
          momo_ready: momoReady,
          universal_qr_ready: universalQrReady,
          crypto_ready: cryptoReady,
          alipay_ready: alipayReady,
          core_wallet_supported: (await readPlatformWalletEnabledStrict(env.DB)).enabled,
        },
        bot: buildSafeSellerBotView({ seller, bot: bot || null, origin }),
        channel_summary: channelSummary,
        effective_channel_summary: effectiveChannelSummary,
        products,
        stats: {
          total_customers: Number(custStats?.total_customers || 0),
          linked_customers: Number(custStats?.linked_customers || 0),
          active_stock_watches: Number(watchStats?.active_watches || 0),
          total_bot_orders: Number(bot?.total_bot_orders || 0),
          total_bot_revenue_vnd: Number(bot?.total_bot_revenue_vnd || 0),
        },
        recent_orders: recentOrders?.results || [],
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to load Telegram Bot configuration.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestPut: PagesFunction<SellerTelegramServiceEnv> = async (context) => {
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
        JSON.stringify({ success: false, error: storeAuth.error || 'Only the Store Owner (OWNER) can configure the Telegram Bot.' }),
        { status: storeAuth.status || 403, headers: CORS_HEADERS }
      );
    }

    const seller = storeAuth.seller;
    if (seller.status !== 'ACTIVE' || Number((seller as any).fraud_banned || 0) === 1) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SELLER_NOT_ACTIVE',
          error: 'Only active (ACTIVE), unrestricted stores can activate the Telegram Bot.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const policy = await getSellerTelegramBotGlobalPolicy(env.DB);
    if (!policy.global_enabled) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SELLER_TG_BOT_GLOBALLY_DISABLED',
          error: 'Store Telegram Bot feature is currently disabled platform-wide by Admin.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => null)) as Record<string, any> | null;
    if (!body || typeof body !== 'object') {
      return new Response(JSON.stringify({ success: false, error: 'Invalid request payload.' }), {
        status: 400,
        headers: CORS_HEADERS,
      });
    }

    const existing = await env.DB.prepare('SELECT * FROM seller_telegram_bots WHERE seller_id = ? LIMIT 1')
      .bind(seller.id)
      .first<SellerTelegramBotRow>();

    if (existing && Number(existing.admin_locked) === 1) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'BOT_ADMIN_LOCKED',
          error: `Store bot has been locked by Platform Admin (${existing.admin_lock_reason || 'Policy violation'}). Please contact Admin.`,
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const rawToken = typeof body.bot_token === 'string' ? body.bot_token.trim() : '';
    const tokenChanged = rawToken.length > 0;
    if (!existing && !tokenChanged) {
      return new Response(
        JSON.stringify({ success: false, code: 'BOT_TOKEN_REQUIRED', error: 'Please enter the Bot Token from @BotFather.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const effectiveLang: SellerBotLang = normalizeSellerBotLang(
      body.lang_code ?? body.default_lang ?? existing?.lang_code ?? existing?.default_lang,
      'vi'
    );
    const defaultLangLegacy = toLegacyBotLang(effectiveLang);
    const checkoutMode: SellerBotCheckoutMode = normalizeCheckoutMode(
      body.checkout_mode ?? existing?.checkout_mode ?? 'HYBRID_CHAT_FIRST'
    );
    const welcomeVi = sanitizeShortText(body.welcome_message_vi, 1200);
    const welcomeEn = sanitizeShortText(body.welcome_message_en, 1200);
    const supportContact = sanitizeShortText(body.support_contact, 200);
    const warrantyVi = sanitizeShortText(body.warranty_note_vi, 600);
    const warrantyEn = sanitizeShortText(body.warranty_note_en, 600);
    const rawChannelUrl = sanitizeShortText(body.channel_url, 300);
    if (rawChannelUrl && !isSafeHttpsUrl(rawChannelUrl)) {
      return new Response(
        JSON.stringify({ success: false, code: 'INVALID_CHANNEL_URL', error: 'Channel/group URL must start with https://.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }
    const rawOwnerChatId = sanitizeShortText(body.owner_notify_chat_id, 64);
    if (rawOwnerChatId && !/^-?\d{5,20}$/.test(rawOwnerChatId)) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INVALID_OWNER_CHAT_ID',
          error: 'Store owner Telegram Chat ID must be a valid numeric ID (e.g., 123456789).',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const isEnabled = body.is_enabled === undefined ? (existing ? Number(existing.is_enabled) === 1 : true) : Boolean(body.is_enabled);
    const notifyNewOrder = body.notify_new_order === undefined ? (existing ? Number(existing.notify_new_order) === 1 : true) : Boolean(body.notify_new_order);
    const notifyLowStock = body.notify_low_stock === undefined ? (existing ? Number(existing.notify_low_stock) === 1 : true) : Boolean(body.notify_low_stock);

    const nowIso = new Date().toISOString();
    const fetchImpl = env.fetchImpl || fetch;
    const origin = new URL(request.url).origin;

    let botPublicId = existing?.bot_public_id || generateRandomHex(16);
    let tokenEncrypted = existing?.bot_token_encrypted || '';
    let tokenHash = existing?.bot_token_hash || '';
    let tokenPrefix = existing?.bot_token_prefix || '';
    let botId = existing?.bot_id || null;
    let botUsername = existing?.bot_username || '';
    let botDisplayName = existing?.bot_display_name || null;
    let webhookSecretEncrypted = existing?.webhook_secret_encrypted || '';
    let webhookSecretHash = existing?.webhook_secret_hash || '';
    let approvalStatus = existing?.approval_status || (policy.require_approval ? 'PENDING_APPROVAL' : 'APPROVED');
    let approvalNote = existing?.approval_note || null;
    let approvedBy: string | null = existing?.approved_by || null;
    let approvedAt: string | null = existing?.approved_at || null;
    let webhookSyncedAt: string | null = existing?.webhook_synced_at || null;

    if (tokenChanged) {
      if (!validateTelegramBotTokenFormat(rawToken)) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'INVALID_BOT_TOKEN_FORMAT',
            error: 'Invalid Bot Token format. A valid @BotFather token looks like 123456789:ABCdef...',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      if (await isPlatformOfficialBotToken(env, rawToken)) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'PLATFORM_BOT_TOKEN_FORBIDDEN',
            error: 'The official platform bot cannot be used for an individual store.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }

      tokenHash = await hashSecretSha256(rawToken);
      const dup = await env.DB.prepare(
        'SELECT seller_id FROM seller_telegram_bots WHERE bot_token_hash = ? AND seller_id <> ? LIMIT 1'
      )
        .bind(tokenHash, seller.id)
        .first<{ seller_id: string }>();
      if (dup) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'DUPLICATE_BOT_TOKEN',
            error: 'This Bot Token is already connected to another store on the platform.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }

      const me = await telegramGetMe(rawToken, fetchImpl);
      if (!me.ok || !me.result || !me.result.is_bot || !me.result.username) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'TELEGRAM_GETME_FAILED',
            error: me.description || 'Unable to verify Bot Token with Telegram API (getMe failed).',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      // Encrypt fail-closed with MARKETPLACE_CODE_KEY
      tokenEncrypted = await encryptGatewaySecret(rawToken, env.MARKETPLACE_CODE_KEY);
      tokenPrefix = maskTelegramBotToken(rawToken);
      botId = String(me.result.id);
      botUsername = String(me.result.username).trim();
      botDisplayName = String(me.result.first_name || '').slice(0, 100) || null;

      // Rotate public ID + webhook secret on new token
      botPublicId = generateRandomHex(16);
      const plainWebhookSecret = generateRandomHex(24);
      webhookSecretEncrypted = await encryptGatewaySecret(plainWebhookSecret, env.MARKETPLACE_CODE_KEY);
      webhookSecretHash = await hashSecretSha256(plainWebhookSecret);

      // Disconnect previous webhook & clear stale owner/checkout sessions whenever token rotates (DB-05)
      if (existing) {
        await disconnectBotWebhookSafe({ db: env.DB, env, bot: existing, dropPending: false }).catch(() => {});
        await env.DB.prepare('DELETE FROM seller_telegram_owner_sessions WHERE seller_id = ?')
          .bind(seller.id)
          .run()
          .catch(() => {});
        await env.DB.prepare('DELETE FROM seller_telegram_checkout_sessions WHERE seller_id = ?')
          .bind(seller.id)
          .run()
          .catch((err: any) => {
            if (!/no such table/i.test(String(err?.message || ''))) {
              throw err;
            }
          });
      }

      // If approval policy is ON, a newly attached/replaced bot requires Admin approval before setWebhook!
      // §4(b) & LOW-1: Always clear stale approved_by / approved_at / approval_note / webhook_synced_at on token replacement.
      approvalNote = null;
      approvedBy = null;
      approvedAt = null;
      webhookSyncedAt = null;
      if (policy.require_approval) {
        approvalStatus = 'PENDING_APPROVAL';
      } else {
        approvalStatus = 'APPROVED';
      }
    }

    await env.DB.prepare(
      `INSERT INTO seller_telegram_bots (
         seller_id, bot_public_id, bot_token_encrypted, bot_token_hash, bot_token_prefix,
         bot_id, bot_username, bot_display_name, webhook_secret_encrypted, webhook_secret_hash,
         is_enabled, approval_status, approval_note, approved_by, approved_at, webhook_synced_at,
         default_lang, lang_code, checkout_mode, welcome_message_vi, welcome_message_en,
         support_contact, warranty_note_vi, warranty_note_en, channel_url,
         owner_notify_chat_id, notify_new_order, notify_low_stock,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(seller_id) DO UPDATE SET
         bot_public_id = excluded.bot_public_id,
         bot_token_encrypted = excluded.bot_token_encrypted,
         bot_token_hash = excluded.bot_token_hash,
         bot_token_prefix = excluded.bot_token_prefix,
         bot_id = excluded.bot_id,
         bot_username = excluded.bot_username,
         bot_display_name = excluded.bot_display_name,
         webhook_secret_encrypted = excluded.webhook_secret_encrypted,
         webhook_secret_hash = excluded.webhook_secret_hash,
         is_enabled = excluded.is_enabled,
         approval_status = excluded.approval_status,
         approval_note = excluded.approval_note,
         approved_by = excluded.approved_by,
         approved_at = excluded.approved_at,
         webhook_synced_at = excluded.webhook_synced_at,
         default_lang = excluded.default_lang,
         lang_code = excluded.lang_code,
         checkout_mode = excluded.checkout_mode,
         welcome_message_vi = excluded.welcome_message_vi,
         welcome_message_en = excluded.welcome_message_en,
         support_contact = excluded.support_contact,
         warranty_note_vi = excluded.warranty_note_vi,
         warranty_note_en = excluded.warranty_note_en,
         channel_url = excluded.channel_url,
         owner_notify_chat_id = excluded.owner_notify_chat_id,
         notify_new_order = excluded.notify_new_order,
         notify_low_stock = excluded.notify_low_stock,
         updated_at = excluded.updated_at`
    )
      .bind(
        seller.id,
        botPublicId,
        tokenEncrypted,
        tokenHash,
        tokenPrefix,
        botId,
        botUsername,
        botDisplayName,
        webhookSecretEncrypted,
        webhookSecretHash,
        isEnabled ? 1 : 0,
        approvalStatus,
        approvalNote,
        approvedBy,
        approvedAt,
        webhookSyncedAt,
        defaultLangLegacy,
        effectiveLang,
        checkoutMode,
        welcomeVi,
        welcomeEn,
        supportContact,
        warrantyVi,
        warrantyEn,
        rawChannelUrl,
        rawOwnerChatId,
        notifyNewOrder ? 1 : 0,
        notifyLowStock ? 1 : 0,
        nowIso,
        nowIso
      )
      .run();

    const saved = await env.DB.prepare('SELECT * FROM seller_telegram_bots WHERE seller_id = ? LIMIT 1')
      .bind(seller.id)
      .first<SellerTelegramBotRow>();

    let webhookSync: { ok: boolean; webhook_ok?: boolean; menu_ok?: boolean; error?: string; skipped_reason?: string } = {
      ok: true,
    };

    if (saved) {
      if (saved.approval_status === 'APPROVED' && Number(saved.is_enabled) === 1 && Number(saved.admin_locked) === 0) {
        webhookSync = await syncBotWebhookAndMenu({
          db: env.DB,
          env,
          bot: saved,
          sellerSlug: String(seller.slug || seller.id),
          origin,
        });
      } else if (Number(saved.is_enabled) === 0) {
        await disconnectBotWebhookSafe({ db: env.DB, env, bot: saved, dropPending: false });
        webhookSync = { ok: true, skipped_reason: 'BOT_PAUSED_BY_SELLER' };
      } else {
        webhookSync = { ok: true, skipped_reason: 'PENDING_ADMIN_APPROVAL' };
      }
    }

    const refreshed = await env.DB.prepare('SELECT * FROM seller_telegram_bots WHERE seller_id = ? LIMIT 1')
      .bind(seller.id)
      .first<SellerTelegramBotRow>();

    return new Response(
      JSON.stringify({
        success: true,
        policy,
        webhook_sync: webhookSync,
        bot: buildSafeSellerBotView({ seller, bot: refreshed || null, origin }),
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    if (err instanceof SellerGatewayConfigError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.httpStatus, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to save Telegram Bot configuration.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestDelete: PagesFunction<SellerTelegramServiceEnv> = async (context) => {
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
        JSON.stringify({ success: false, error: storeAuth.error || 'Only the Store Owner (OWNER) can disconnect the bot.' }),
        { status: storeAuth.status || 403, headers: CORS_HEADERS }
      );
    }

    const existing = await env.DB.prepare('SELECT * FROM seller_telegram_bots WHERE seller_id = ? LIMIT 1')
      .bind(storeAuth.seller.id)
      .first<SellerTelegramBotRow>();

    if (!existing) {
      return new Response(JSON.stringify({ success: true, disconnected: false }), {
        status: 200,
        headers: CORS_HEADERS,
      });
    }

    // P0-1: Prevent banned/hot-locked sellers from wiping admin_locked & audit/order history via DELETE
    if (Number(existing.admin_locked) === 1) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'BOT_ADMIN_LOCKED',
          error: `Bot is locked by Platform Admin (${existing.admin_lock_reason || 'Policy violation'}) and cannot be self-disconnected or reset. Please contact an Administrator.`,
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    // Delete D1 row & stale owner/checkout sessions FIRST (fail-closed), then invoke Telegram deleteWebhook (DB-05)
    const hasCheckoutSessionsTable = await env.DB
      .prepare(
        "SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'seller_telegram_checkout_sessions' LIMIT 1"
      )
      .first<{ ok?: number }>()
      .then((row) => Boolean(row?.ok))
      .catch((err: any) => {
        if (/no such table/i.test(String(err?.message || ''))) return false;
        throw err;
      });
    const deleteStmts = [
      env.DB.prepare('DELETE FROM seller_telegram_bots WHERE seller_id = ?').bind(storeAuth.seller.id),
      env.DB.prepare('DELETE FROM seller_telegram_owner_sessions WHERE seller_id = ?').bind(storeAuth.seller.id),
    ];
    if (hasCheckoutSessionsTable) {
      deleteStmts.push(
        env.DB.prepare('DELETE FROM seller_telegram_checkout_sessions WHERE seller_id = ?').bind(storeAuth.seller.id)
      );
    }
    await env.DB.batch(deleteStmts);
    const delRes = await disconnectBotWebhookSafe({ db: env.DB, env, bot: existing, dropPending: false });

    return new Response(
      JSON.stringify({ success: true, disconnected: true, telegram_webhook_deleted: delRes.ok }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to disconnect Telegram Bot.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
