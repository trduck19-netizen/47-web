import {
  authenticateCaller,
  computeHash,
  hasLocalPassword,
  verifyPasswordPBKDF2,
  isBcryptHash,
  verifyBcryptPassword,
} from '../../../services/auth_service';
import { ensureSchemaUpgrades } from '../../../services/d1_service';
import {
  ALL_USER_AI_SCOPES,
  USER_AI_FULL_ACCOUNT_SCOPES,
  UserAiApiKeyRecord,
  UserAiWalletPermissions,
  extractUserAiKeyFromRequest,
  parseUserAiWalletPermissions,
} from '../../../services/user_ai_api_service';
import { secureRandomFloat } from '../../../services/secure_random';

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
};

async function verifyStepUpForPaymentToggle(
  member: any,
  body: any,
  env: { PASSWORD_PEPPER?: string }
): Promise<{ ok: boolean; status?: number; code?: string; error?: string }> {
  const storedHash = String(member?.password_hash || '').trim();
  if (hasLocalPassword(storedHash)) {
    const currentPassword = String(body?.current_password || body?.confirm_password || '').trim();
    if (!currentPassword) {
      return {
        ok: false,
        status: 403,
        code: 'STEP_UP_AUTH_REQUIRED',
        error: 'Enabling Payment access or raising spending limits requires confirming your current account password.',
      };
    }
    const pepper = String(env?.PASSWORD_PEPPER || '').trim();
    const salt = String(member?.salt || '');
    let matched = false;
    if (storedHash.startsWith('pbkdf2_sha256$')) {
      if (pepper) {
        matched = await verifyPasswordPBKDF2(currentPassword, storedHash, pepper);
      }
      if (!matched) {
        matched = await verifyPasswordPBKDF2(currentPassword, storedHash, '');
      }
    } else if (isBcryptHash(storedHash)) {
      matched = await verifyBcryptPassword(currentPassword, storedHash);
    } else if (salt) {
      if (pepper && (await computeHash(currentPassword, salt, pepper)) === storedHash) {
        matched = true;
      } else if ((await computeHash(currentPassword, salt, '')) === storedHash) {
        matched = true;
      }
    }
    if (!matched) {
      return {
        ok: false,
        status: 401,
        code: 'INVALID_PASSWORD',
        error: 'Confirmation password is incorrect. Unable to enable Payment access for this API key.',
      };
    }
    return { ok: true };
  }

  // Google OAuth account (no local password): requires matching account email + explicit confirmation phrase
  const memberEmail = String(member?.email || '').trim().toLowerCase();
  const confirmEmail = String(body?.oauth_confirm_email || '').trim().toLowerCase();
  const confirmPhrase = String(body?.confirm_phrase || '').trim().toUpperCase();
  if (!memberEmail || confirmEmail !== memberEmail || confirmPhrase !== 'ENABLE_PAYMENT') {
    return {
      ok: false,
      status: 403,
      code: 'STEP_UP_AUTH_REQUIRED',
      error: 'OAuth accounts must provide the exact account email and confirmation phrase "ENABLE_PAYMENT" to enable Payment access.',
    };
  }
  return { ok: true };
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * PUT /api/user/ai-keys/:id
 * Update key name, expiry date, scopes, wallet limits, and device cap
 */
export async function onRequestPut(context: {
  request: Request;
  params: any;
  env: { DB: D1Database; JWT_SECRET?: string; PASSWORD_PEPPER?: string };
}) {
  const { request, params, env } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database is not ready.' }), { status: 500, headers: CORS_HEADERS });
    }

    await ensureSchemaUpgrades(env.DB);

    const keyId = params.id as string;
    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    if (token.startsWith('wcg_ai_usr_') || Boolean(extractUserAiKeyFromRequest(request))) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'API_KEY_CANNOT_SELF_MANAGE',
          error: 'Personal API keys cannot enable payment access or modify key configuration.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
    if (!auth.authenticated || !auth.member) {
      return new Response(JSON.stringify({ success: false, error: 'Sign-in required.' }), { status: 401, headers: CORS_HEADERS });
    }
    if (auth.authType === 'USER_AI_KEY') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'API_KEY_CANNOT_SELF_MANAGE',
          error: 'Personal API keys cannot enable payment access or modify key configuration.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const memberId = auth.member.id;
    const current = await env.DB
      .prepare('SELECT * FROM user_ai_api_keys WHERE id = ? AND member_id = ? LIMIT 1')
      .bind(keyId, memberId)
      .first<UserAiApiKeyRecord>();

    if (!current) {
      return new Response(JSON.stringify({ success: false, error: 'API key not found or you do not have permission to modify it.' }), { status: 404, headers: CORS_HEADERS });
    }

    if (!current.is_active || current.revoked_at) {
      return new Response(JSON.stringify({ success: false, error: 'This key was already revoked and cannot be modified.' }), { status: 400, headers: CORS_HEADERS });
    }

    const body: any = await request.json().catch(() => ({}));

    // Update name if provided
    let newName = current.name;
    if (typeof body.name === 'string' && body.name.trim().length >= 2) {
      newName = body.name.trim().slice(0, 60);
    }

    // Extend expiry if provided
    let newExpiresAt = current.expires_at;
    if (body.expires_at !== undefined) {
      if (body.expires_at === null || body.expires_at === '') {
        newExpiresAt = null;
      } else {
        const d = new Date(body.expires_at);
        if (!isNaN(d.getTime()) && d.getTime() > Date.now()) {
          newExpiresAt = d.toISOString();
        }
      }
    }

    // Device limit & minimum seller trust score (Phase 3.2 + P0: default 1, range 1..50)
    let newMaxDevices = current.max_devices;
    if (body.max_devices !== undefined) {
      const parsedMaxDevices = parseInt(String(body.max_devices ?? ''), 10);
      newMaxDevices = Number.isFinite(parsedMaxDevices) && parsedMaxDevices >= 1 ? Math.min(50, parsedMaxDevices) : 1;
    }
    let newMinSellerTrustScore = Math.max(0, Math.min(100, Number(current.min_seller_trust_score || 0)));
    if (body.min_seller_trust_score !== undefined) {
      newMinSellerTrustScore = Math.max(0, Math.min(100, Math.floor(Number(body.min_seller_trust_score) || 0)));
    }

    // Scopes (12 non-payment permissions)
    let newScopes = current.scopes;
    if (Array.isArray(body.scopes)) {
      if (body.scopes.includes('full_account') || body.scopes.includes('*')) {
        newScopes = JSON.stringify(USER_AI_FULL_ACCOUNT_SCOPES);
      } else {
        const validScopes = body.scopes.filter((s: string) => (ALL_USER_AI_SCOPES as readonly string[]).includes(s));
        newScopes = JSON.stringify(validScopes);
      }
    }

    // Payment access & limits (manual opt-in with Step-Up Auth)
    const prevWallet = parseUserAiWalletPermissions(current.wallet_permissions);
    let nextWallet: UserAiWalletPermissions = { ...prevWallet };

    if (body.wallet_permissions && typeof body.wallet_permissions === 'object') {
      const wp = body.wallet_permissions;
      const masterOn =
        wp.payment_enabled !== undefined ? Boolean(wp.payment_enabled) : prevWallet.payment_enabled;
      const nextPerOrder =
        wp.per_order_spend_limit !== undefined
          ? Math.max(0, Math.floor(Number(wp.per_order_spend_limit) || 0))
          : Number(prevWallet.per_order_spend_limit || 0);

      nextWallet = {
        payment_enabled: masterOn,
        auto_approve_pay: masterOn && Boolean(wp.auto_approve_pay !== undefined ? wp.auto_approve_pay : prevWallet.auto_approve_pay),
        wallet_view: masterOn && Boolean(wp.wallet_view !== undefined ? wp.wallet_view : prevWallet.wallet_view),
        wallet_deposit: masterOn && Boolean(wp.wallet_deposit !== undefined ? wp.wallet_deposit : prevWallet.wallet_deposit),
        wallet_pay: masterOn && Boolean(wp.wallet_pay !== undefined ? wp.wallet_pay : prevWallet.wallet_pay),
        seller_withdraw: masterOn && Boolean(wp.seller_withdraw !== undefined ? wp.seller_withdraw : prevWallet.seller_withdraw),
        per_order_spend_limit: masterOn ? nextPerOrder : 0,
        payment_confirmed_at: prevWallet.payment_confirmed_at || null,
      };
    }

    let newDailySpendLimit = Number(current.daily_spend_limit || 0);
    if (body.daily_spend_limit !== undefined) {
      newDailySpendLimit = Math.max(0, Math.floor(Number(body.daily_spend_limit) || 0));
    }

    let newDailyWithdrawLimit = Number(current.daily_withdraw_limit || 0);
    if (body.daily_withdraw_limit !== undefined) {
      newDailyWithdrawLimit = Math.max(0, Math.floor(Number(body.daily_withdraw_limit) || 0));
    }

    const enablingAnyPaymentFlag =
      (!prevWallet.payment_enabled && nextWallet.payment_enabled) ||
      (!prevWallet.auto_approve_pay && nextWallet.auto_approve_pay) ||
      (!prevWallet.wallet_view && nextWallet.wallet_view) ||
      (!prevWallet.wallet_deposit && nextWallet.wallet_deposit) ||
      (!prevWallet.wallet_pay && nextWallet.wallet_pay) ||
      (!prevWallet.seller_withdraw && nextWallet.seller_withdraw);

    const removingPerOrderCap =
      nextWallet.payment_enabled &&
      Number(prevWallet.per_order_spend_limit || 0) > 0 &&
      Number(nextWallet.per_order_spend_limit || 0) === 0;

    const increasingAnyLimit =
      newDailySpendLimit > Number(current.daily_spend_limit || 0) ||
      newDailyWithdrawLimit > Number(current.daily_withdraw_limit || 0) ||
      Number(nextWallet.per_order_spend_limit || 0) > Number(prevWallet.per_order_spend_limit || 0) ||
      removingPerOrderCap;

    const paymentSettingsChanged =
      enablingAnyPaymentFlag ||
      increasingAnyLimit ||
      prevWallet.payment_enabled !== nextWallet.payment_enabled ||
      prevWallet.auto_approve_pay !== nextWallet.auto_approve_pay ||
      prevWallet.wallet_view !== nextWallet.wallet_view ||
      prevWallet.wallet_deposit !== nextWallet.wallet_deposit ||
      prevWallet.wallet_pay !== nextWallet.wallet_pay ||
      prevWallet.seller_withdraw !== nextWallet.seller_withdraw ||
      newDailySpendLimit !== Number(current.daily_spend_limit || 0) ||
      newDailyWithdrawLimit !== Number(current.daily_withdraw_limit || 0) ||
      Number(nextWallet.per_order_spend_limit || 0) !== Number(prevWallet.per_order_spend_limit || 0);

    const nowIso = new Date().toISOString();
    if (enablingAnyPaymentFlag || increasingAnyLimit) {
      const stepUp = await verifyStepUpForPaymentToggle(auth.member, body, env);
      if (!stepUp.ok) {
        return new Response(
          JSON.stringify({
            success: false,
            code: stepUp.code || 'STEP_UP_AUTH_REQUIRED',
            error: stepUp.error,
          }),
          { status: stepUp.status || 403, headers: CORS_HEADERS }
        );
      }
      nextWallet.payment_confirmed_at = nowIso;
    }

    const newWalletPermsStr = JSON.stringify(nextWallet);
    const updateStmt = env.DB
      .prepare(`
        UPDATE user_ai_api_keys
        SET name = ?, expires_at = ?, max_devices = ?, min_seller_trust_score = ?, scopes = ?, wallet_permissions = ?,
            daily_spend_limit = ?, daily_withdraw_limit = ?, updated_at = datetime('now')
        WHERE id = ? AND member_id = ?
      `)
      .bind(
        newName,
        newExpiresAt,
        newMaxDevices,
        newMinSellerTrustScore,
        newScopes,
        newWalletPermsStr,
        newDailySpendLimit,
        newDailyWithdrawLimit,
        keyId,
        memberId
      );

    if (paymentSettingsChanged) {
      const secId = `sec_upay_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 7)}`;
      const clientIp = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || '';
      const logStmt = env.DB
        .prepare(`
          INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, ip_address, severity, details, created_at)
          VALUES (?, ?, ?, 'USER_API_PAYMENT_TOGGLE', ?, ?, 'WARN', ?, ?)
        `)
        .bind(
          secId,
          auth.member.username || auth.member.display_name || memberId,
          auth.member.email || '',
          keyId,
          clientIp,
          JSON.stringify({
            key_name: newName,
            key_prefix: current.key_prefix,
            before: {
              wallet_permissions: prevWallet,
              daily_spend_limit: current.daily_spend_limit,
              daily_withdraw_limit: current.daily_withdraw_limit,
            },
            after: {
              wallet_permissions: nextWallet,
              daily_spend_limit: newDailySpendLimit,
              daily_withdraw_limit: newDailyWithdrawLimit,
            },
          }),
          nowIso
        );
      await env.DB.batch([updateStmt, logStmt]);
    } else {
      await updateStmt.run();
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Personal API key settings updated successfully!',
        scopes: (() => {
          try {
            const parsed = JSON.parse(newScopes);
            return Array.isArray(parsed) ? parsed : [];
          } catch {
            return [];
          }
        })(),
        wallet_permissions: nextWallet,
        daily_spend_limit: newDailySpendLimit,
        daily_withdraw_limit: newDailyWithdrawLimit,
        min_seller_trust_score: newMinSellerTrustScore,
      }),
      { headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: String(err?.message || err) }), { status: 500, headers: CORS_HEADERS });
  }
}

/**
 * PATCH /api/user/ai-keys/:id
 * Partial live update (e.g., granular scope toggle switches from web session)
 */
export const onRequestPatch = onRequestPut;

/**
 * DELETE /api/user/ai-keys/:id
 * Revoke personal AI key immediately (Group 1)
 */
export async function onRequestDelete(context: { request: Request; params: any; env: { DB: D1Database; JWT_SECRET?: string } }) {
  const { request, params, env } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database is not ready.' }), { status: 500, headers: CORS_HEADERS });
    }

    const keyId = params.id as string;
    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    if (token.startsWith('wcg_ai_usr_') || Boolean(extractUserAiKeyFromRequest(request))) {
      return new Response(
        JSON.stringify({ success: false, code: 'API_KEY_CANNOT_SELF_MANAGE', error: 'Personal API keys cannot revoke keys.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
    if (!auth.authenticated || !auth.member) {
      return new Response(JSON.stringify({ success: false, error: 'Sign-in required.' }), { status: 401, headers: CORS_HEADERS });
    }
    if (auth.authType === 'USER_AI_KEY') {
      return new Response(
        JSON.stringify({ success: false, code: 'API_KEY_CANNOT_SELF_MANAGE', error: 'Personal API keys cannot revoke keys.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const memberId = auth.member.id;
    const nowIso = new Date().toISOString();

    const res: any = await env.DB
      .prepare(`
        UPDATE user_ai_api_keys
        SET is_active = 0, revoked_at = ?, updated_at = ?
        WHERE id = ? AND member_id = ? AND is_active = 1
      `)
      .bind(nowIso, nowIso, keyId, memberId)
      .run();

    const changes = res?.meta?.changes || 0;
    if (changes === 0) {
      return new Response(JSON.stringify({ success: false, error: 'API key does not exist or has already been revoked.' }), { status: 404, headers: CORS_HEADERS });
    }

    return new Response(JSON.stringify({ success: true, message: 'Personal AI API key revoked successfully. The key is now immediately disabled!' }), { headers: CORS_HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: String(err?.message || err) }), { status: 500, headers: CORS_HEADERS });
  }
}
