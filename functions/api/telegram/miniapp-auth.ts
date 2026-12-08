/**
 * Telegram Mini App initData Verification & Seller-Scoped Buyer Recognition API (Wave 2.1)
 * POST /api/telegram/miniapp-auth
 *
 * Security invariants (Zero Account Takeover / Zero Cross-Channel Wallet Hijack):
 * 1. Cryptographically verifies Telegram WebApp initData using HMAC-SHA256("WebAppData", botToken)
 *    with timing-safe comparison BEFORE checking auth_date (<= 24h, future skew <= 5m),
 *    and rejects duplicate query parameter keys (parameter-pollution hardening).
 * 2. NEVER issues a site-wide Universal Mall Member JWT and NEVER mutates `linked_member_id`
 *    from a Seller-owned bot_token! Because a malicious Seller knows their own bot_token and
 *    could forge `#tgWebAppData=...` for any attacker `telegram_user_id`, Core Wallet binding
 *    MUST go strictly through the buyer-initiated Telegram deep-link flow
 *    (`POST /api/telegram/seller-link` -> `https://t.me/<bot>?start=link_<token>`).
 * 3. Stores `'miniapp_only'` as `telegram_chat_id` on new rows (preserving any real numeric
 *    chat_id on conflict) so Mini App visits cannot spoof `/start` ownership for `test_owner_notify`.
 */

import { getSigningSecret } from '../../services/auth_service';
import { decryptGatewaySecret, timingSafeEqualStr } from '../../services/seller_gateway_shared';
import { consumeD1RateBucket, resolveRateLimitClientKey } from '../../services/d1_ip_rate_limit';
import {
  SellerTelegramBotRow,
  SellerTelegramServiceEnv,
  ensureSellerTelegramBotSchema,
  getSellerTelegramBotGlobalPolicy,
} from '../../services/seller_telegram_bot_service';

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Telegram-Init-Data',
  'Access-Control-Expose-Headers': 'Retry-After',
};

const MAX_INIT_DATA_AGE_SEC = 24 * 60 * 60;
const MAX_INIT_DATA_FUTURE_SKEW_SEC = 5 * 60;
const MINIAPP_SESSION_TTL_SEC = 6 * 60 * 60;
export const MINIAPP_AUTH_RATE_WINDOW_SEC = 60;
export const MINIAPP_AUTH_MAX_PER_WINDOW = 30;
const MINIAPP_RATE_ACTION = 'TG_MINIAPP_AUTH';
// Second axis (§4e): per seller bot, so rotating IPs cannot hammer one bot's AES decrypt + HMAC path
export const MINIAPP_AUTH_BOT_MAX_PER_WINDOW = 60;
export const MINIAPP_RATE_BOT_ACTION = 'TG_MINIAPP_AUTH_BOT';
const RATE_LIMIT_UNAVAILABLE_MSG = 'Hệ thống kiểm soát tần suất tạm thời gián đoạn. Vui lòng thử lại sau.';

type MiniAppRateCheck =
  | { ok: true }
  | { ok: false; status: 429 | 503; code: string; error: string; retryAfter?: number };

/** Axis 1: per client IP (30/60s). IP-less clients are bucketed by hashed User-Agent instead of one shared 'unknown'. */
async function checkMiniAppAuthIpRateLimit(db: D1Database, request: Request): Promise<MiniAppRateCheck> {
  let clientKey = 'unknown';
  try {
    clientKey = await resolveRateLimitClientKey(request);
  } catch {
    return { ok: false, status: 503, code: 'RATE_LIMIT_UNAVAILABLE', error: RATE_LIMIT_UNAVAILABLE_MSG };
  }
  const res = await consumeD1RateBucket(
    db,
    clientKey,
    MINIAPP_RATE_ACTION,
    MINIAPP_AUTH_MAX_PER_WINDOW,
    MINIAPP_AUTH_RATE_WINDOW_SEC
  );
  if (res.ok) return { ok: true };
  if (res.status === 429) {
    return {
      ok: false,
      status: 429,
      code: 'RATE_LIMITED',
      error: `Bạn gửi quá nhiều yêu cầu xác thực Mini App (tối đa ${MINIAPP_AUTH_MAX_PER_WINDOW} lượt/phút). Vui lòng thử lại sau ${res.retryAfter} giây.`,
      retryAfter: res.retryAfter,
    };
  }
  return { ok: false, status: 503, code: 'RATE_LIMIT_UNAVAILABLE', error: RATE_LIMIT_UNAVAILABLE_MSG };
}

/** Axis 2: per seller bot (`ip_address = 'bot:<seller_id>'`, 60/60s), checked after seller resolution and BEFORE AES decrypt. */
async function checkMiniAppAuthBotRateLimit(db: D1Database, sellerId: string): Promise<MiniAppRateCheck> {
  const res = await consumeD1RateBucket(
    db,
    `bot:${String(sellerId).trim().toLowerCase()}`,
    MINIAPP_RATE_BOT_ACTION,
    MINIAPP_AUTH_BOT_MAX_PER_WINDOW,
    MINIAPP_AUTH_RATE_WINDOW_SEC
  );
  if (res.ok) return { ok: true };
  if (res.status === 429) {
    return {
      ok: false,
      status: 429,
      code: 'BOT_RATE_LIMITED',
      error: `Bot Telegram của gian hàng đang nhận quá nhiều yêu cầu xác thực Mini App (tối đa ${MINIAPP_AUTH_BOT_MAX_PER_WINDOW} lượt/phút). Vui lòng thử lại sau ${res.retryAfter} giây.`,
      retryAfter: res.retryAfter,
    };
  }
  return { ok: false, status: 503, code: 'RATE_LIMIT_UNAVAILABLE', error: RATE_LIMIT_UNAVAILABLE_MSG };
}

function rateLimitedResponse(rateCheck: Exclude<MiniAppRateCheck, { ok: true }>): Response {
  return new Response(JSON.stringify({ success: false, code: rateCheck.code, error: rateCheck.error }), {
    status: rateCheck.status,
    headers: {
      ...CORS_HEADERS,
      ...(rateCheck.retryAfter ? { 'Retry-After': String(rateCheck.retryAfter) } : {}),
    },
  });
}

export interface VerifiedTelegramWebAppUser {
  id: string;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  language_code: string | null;
}

export interface VerifyInitDataResult {
  ok: boolean;
  code?: 'EMPTY_INIT_DATA' | 'MISSING_HASH' | 'DUPLICATE_PARAM' | 'INVALID_SIGNATURE' | 'INVALID_AUTH_DATE' | 'EXPIRED_INIT_DATA' | 'INVALID_USER';
  auth_date?: number;
  user?: VerifiedTelegramWebAppUser;
}

async function hmacSha256Bytes(keyData: Uint8Array, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', keyData as unknown as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return new Uint8Array(sig);
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * Official Telegram WebApp initData HMAC-SHA256 verification.
 * Strictly verifies signature with timing-safe equality BEFORE checking auth_date.
 */
export async function verifyTelegramWebAppInitData(
  rawInitData: string,
  botToken: string,
  nowSec: number = Math.floor(Date.now() / 1000)
): Promise<VerifyInitDataResult> {
  const clean = String(rawInitData || '').trim();
  if (!clean || clean.length > 8192 || !botToken) {
    return { ok: false, code: 'EMPTY_INIT_DATA' };
  }

  const params = new URLSearchParams(clean);
  const seenKeys = new Set<string>();
  const pairs: Array<[string, string]> = [];
  for (const [key, value] of params.entries()) {
    if (seenKeys.has(key)) {
      return { ok: false, code: 'DUPLICATE_PARAM' };
    }
    seenKeys.add(key);
    if (key !== 'hash') {
      pairs.push([key, value]);
    }
  }
  const providedHash = String(params.get('hash') || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(providedHash)) {
    return { ok: false, code: 'MISSING_HASH' };
  }
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const dataCheckString = pairs.map(([k, v]) => `${k}=${v}`).join('\n');

  const secretKey = await hmacSha256Bytes(new TextEncoder().encode('WebAppData'), botToken);
  const expectedBytes = await hmacSha256Bytes(secretKey, dataCheckString);
  const expectedHex = bytesToHex(expectedBytes);

  // 1. Timing-safe HMAC check FIRST (zero auth_date oracle)
  if (!timingSafeEqualStr(providedHash, expectedHex)) {
    return { ok: false, code: 'INVALID_SIGNATURE' };
  }

  // 2. Check auth_date freshness AFTER signature is verified
  const authDateRaw = String(params.get('auth_date') || '').trim();
  if (!/^\d{9,12}$/.test(authDateRaw)) {
    return { ok: false, code: 'INVALID_AUTH_DATE' };
  }
  const authDate = Number(authDateRaw);
  if (
    !Number.isFinite(authDate) ||
    nowSec - authDate > MAX_INIT_DATA_AGE_SEC ||
    authDate > nowSec + MAX_INIT_DATA_FUTURE_SKEW_SEC
  ) {
    return { ok: false, code: 'EXPIRED_INIT_DATA' };
  }

  // 3. Parse Telegram user payload
  const userRaw = params.get('user');
  if (!userRaw) {
    return { ok: false, code: 'INVALID_USER' };
  }
  let parsedUser: any = null;
  try {
    parsedUser = JSON.parse(userRaw);
  } catch {
    return { ok: false, code: 'INVALID_USER' };
  }
  const tgId = parsedUser?.id !== undefined && parsedUser?.id !== null ? String(parsedUser.id).trim() : '';
  if (!/^\d{4,20}$/.test(tgId)) {
    return { ok: false, code: 'INVALID_USER' };
  }

  return {
    ok: true,
    auth_date: authDate,
    user: {
      id: tgId,
      username: typeof parsedUser.username === 'string' && parsedUser.username.trim() ? parsedUser.username.trim().slice(0, 64) : null,
      first_name: typeof parsedUser.first_name === 'string' && parsedUser.first_name.trim() ? parsedUser.first_name.trim().slice(0, 64) : null,
      last_name: typeof parsedUser.last_name === 'string' && parsedUser.last_name.trim() ? parsedUser.last_name.trim().slice(0, 64) : null,
      language_code: typeof parsedUser.language_code === 'string' && parsedUser.language_code.trim() ? parsedUser.language_code.trim().slice(0, 12) : null,
    },
  };
}

export async function signMiniAppStoreSession(
  payload: { seller_id: string; tg_user_id: string; bot_public_id: string; exp: number },
  jwtSecret: string
): Promise<string> {
  const body = toBase64Url(JSON.stringify({ scope: 'TG_MINIAPP_STORE', ...payload }));
  const sigBytes = await hmacSha256Bytes(new TextEncoder().encode(`tgma_v1:${jwtSecret}`), body);
  return `tgma_v1.${body}.${bytesToHex(sigBytes)}`;
}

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
    // Per-IP atomic D1 rate limit BEFORE seller/bot lookup or AES decrypt (30 req / 60s)
    const rateCheck = await checkMiniAppAuthIpRateLimit(env.DB, request);
    if (!rateCheck.ok) {
      return rateLimitedResponse(rateCheck);
    }
    await ensureSellerTelegramBotSchema(env.DB);
    const policy = await getSellerTelegramBotGlobalPolicy(env.DB);
    if (!policy.global_enabled) {
      return new Response(
        JSON.stringify({ success: false, code: 'GLOBAL_DISABLED', error: 'Tính năng Bot Telegram Seller đang tạm tắt.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => null)) as {
      seller_id?: string;
      seller_slug?: string;
      init_data?: string;
      auto_link?: boolean;
    } | null;
    const rawInitData = String(body?.init_data || request.headers.get('X-Telegram-Init-Data') || '').trim();
    const sellerIdInput = String(body?.seller_id || '').trim();
    const sellerSlugInput = String(body?.seller_slug || '').trim();

    if (!rawInitData) {
      return new Response(
        JSON.stringify({ success: false, code: 'EMPTY_INIT_DATA', error: 'Thiếu Telegram initData.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }
    if (!sellerIdInput && !sellerSlugInput) {
      return new Response(
        JSON.stringify({ success: false, code: 'MISSING_SELLER', error: 'Thiếu seller_slug hoặc seller_id.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const seller = sellerIdInput
      ? await env.DB.prepare(
          `SELECT id, name, slug FROM sellers
           WHERE id = ? AND status = 'ACTIVE' AND COALESCE(fraud_banned, 0) = 0 AND deleted_at IS NULL LIMIT 1`
        )
          .bind(sellerIdInput)
          .first<{ id: string; name: string; slug: string }>()
      : await env.DB.prepare(
          `SELECT id, name, slug FROM sellers
           WHERE slug = ? AND status = 'ACTIVE' AND COALESCE(fraud_banned, 0) = 0 AND deleted_at IS NULL LIMIT 1`
        )
          .bind(sellerSlugInput)
          .first<{ id: string; name: string; slug: string }>();

    if (!seller) {
      return new Response(
        JSON.stringify({ success: false, code: 'SELLER_NOT_FOUND', error: 'Gian hàng không tồn tại hoặc chưa hoạt động.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    // Per-bot atomic D1 rate limit (60 req / 60s per seller bot) BEFORE AES decrypt + HMAC verify
    const botRateCheck = await checkMiniAppAuthBotRateLimit(env.DB, seller.id);
    if (!botRateCheck.ok) {
      return rateLimitedResponse(botRateCheck);
    }

    const bot = await env.DB.prepare('SELECT * FROM seller_telegram_bots WHERE seller_id = ? LIMIT 1')
      .bind(seller.id)
      .first<SellerTelegramBotRow>();

    if (!bot || bot.approval_status !== 'APPROVED' || Number(bot.is_enabled) !== 1 || Number(bot.admin_locked) === 1) {
      return new Response(
        JSON.stringify({ success: false, code: 'BOT_NOT_ACTIVE', error: 'Bot Telegram của gian hàng chưa kích hoạt.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const botToken = await decryptGatewaySecret(bot.bot_token_encrypted, env.MARKETPLACE_CODE_KEY);
    const verified = await verifyTelegramWebAppInitData(rawInitData, botToken);
    if (!verified.ok || !verified.user) {
      return new Response(
        JSON.stringify({
          success: false,
          code: verified.code || 'INVALID_INIT_DATA',
          error: 'Xác thực Telegram Mini App initData thất bại hoặc phiên đã quá hạn 24 giờ.',
        }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const tgUser = verified.user;
    const nowIso = new Date().toISOString();
    if (body?.auto_link === true) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'DIRECT_AUTOLINK_DISABLED',
          error:
            'Vì lý do bảo mật Ví Core, liên kết tài khoản phải thực hiện qua nút Mở Bot Telegram (/api/telegram/seller-link) để xác nhận chính chủ từ ứng dụng Telegram của bạn.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const custId = `tgc_${seller.id}_${tgUser.id}`;
    const preferredLang = tgUser.language_code?.toLowerCase().startsWith('en') ? 'en' : bot.default_lang || 'vi';

    // Upsert recognized Telegram customer (preserves existing linked_member_id and numeric telegram_chat_id)
    await env.DB.prepare(
      `INSERT INTO seller_telegram_customers (
         id, seller_id, telegram_user_id, telegram_chat_id,
         telegram_username, telegram_first_name, preferred_lang, last_seen_at, created_at
       ) VALUES (?, ?, ?, 'miniapp_only', ?, ?, ?, ?, ?)
       ON CONFLICT(seller_id, telegram_user_id) DO UPDATE SET
         telegram_username = excluded.telegram_username,
         telegram_first_name = excluded.telegram_first_name,
         last_seen_at = excluded.last_seen_at`
    )
      .bind(custId, seller.id, tgUser.id, tgUser.username, tgUser.first_name, preferredLang, nowIso, nowIso)
      .run();

    const custRow = await env.DB.prepare(
      'SELECT linked_member_id, preferred_lang FROM seller_telegram_customers WHERE seller_id = ? AND telegram_user_id = ? LIMIT 1'
    )
      .bind(seller.id, tgUser.id)
      .first<{ linked_member_id: string | null; preferred_lang: string }>();

    const signingSecret = getSigningSecret(env as any);
    const expSec = Math.floor(Date.now() / 1000) + MINIAPP_SESSION_TTL_SEC;
    const miniAppSessionToken = await signMiniAppStoreSession(
      {
        seller_id: seller.id,
        tg_user_id: tgUser.id,
        bot_public_id: bot.bot_public_id,
        exp: expSec,
      },
      signingSecret
    );

    const displayName =
      [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ').trim() ||
      (tgUser.username ? `@${tgUser.username}` : `TG #${tgUser.id}`);

    return new Response(
      JSON.stringify({
        success: true,
        mode: 'telegram_miniapp_scoped',
        seller_id: seller.id,
        seller_slug: seller.slug,
        bot_username: bot.bot_username,
        miniapp_session_token: miniAppSessionToken,
        expires_at: new Date(expSec * 1000).toISOString(),
        telegram_user: {
          id: tgUser.id,
          username: tgUser.username,
          first_name: tgUser.first_name,
          last_name: tgUser.last_name,
          display_name: displayName,
          preferred_lang: custRow?.preferred_lang === 'en' ? 'en' : 'vi',
        },
        wallet_linked: Boolean(custRow?.linked_member_id),
        auto_linked_now: false,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi xác thực Telegram Mini App.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
