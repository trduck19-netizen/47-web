import { authenticateCaller, hasLocalPassword } from '../../../services/auth_service';
import { ensureSchemaUpgrades } from '../../../services/d1_service';
import {
  generateUserAiApiKey,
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
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * GET /api/user/ai-keys
 * List API keys for the signed-in user (Group 1)
 * ONLY usable from an authenticated web session; API keys cannot list keys
 */
export async function onRequestGet(context: { request: Request; env: { DB: D1Database; JWT_SECRET?: string } }) {
  const { request, env } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database is not ready.' }), { status: 500, headers: CORS_HEADERS });
    }

    await ensureSchemaUpgrades(env.DB);

    // Authenticate web session
    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    // ANTI-BACKDOOR: disallow calling via personal API key (wcg_ai_usr_) from any header
    if (token.startsWith('wcg_ai_usr_') || Boolean(extractUserAiKeyFromRequest(request))) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'API_KEY_CANNOT_SELF_MANAGE',
          error: 'Personal API keys cannot query or manage API keys.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
    if (!auth.authenticated || !auth.member) {
      return new Response(JSON.stringify({ success: false, error: 'Sign-in required to view API keys.' }), { status: 401, headers: CORS_HEADERS });
    }
    if (auth.authType === 'USER_AI_KEY') {
      return new Response(
        JSON.stringify({ success: false, code: 'API_KEY_CANNOT_SELF_MANAGE', error: 'Personal API keys cannot self-manage keys.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const memberId = auth.member.id;

    // Load key list
    const rows = await env.DB
      .prepare(`
        SELECT id, member_id, name, key_prefix, scopes, wallet_permissions,
               daily_spend_limit, daily_spent_today, daily_spent_date, daily_withdraw_limit, daily_withdrawn_today,
               max_devices, COALESCE(min_seller_trust_score, 0) AS min_seller_trust_score,
               is_active, call_count, expires_at, revoked_at,
               last_used_at, last_used_endpoint, last_used_ip, created_at, updated_at
        FROM user_ai_api_keys
        WHERE member_id = ?
        ORDER BY created_at DESC
      `)
      .bind(memberId)
      .all<UserAiApiKeyRecord>();

    const keysList = rows.results || [];

    // Attach connected device count and unacknowledged security alert count per key
    const enrichedKeys = await Promise.all(
      keysList.map(async (k) => {
        let parsedScopes: string[] = [];
        try { parsedScopes = JSON.parse(k.scopes || '[]'); } catch {}

        const parsedWallet: UserAiWalletPermissions = parseUserAiWalletPermissions(k.wallet_permissions);

        const devCountRes = await env.DB
          .prepare('SELECT COUNT(*) as count FROM user_ai_api_devices WHERE key_id = ?')
          .bind(k.id)
          .first<{ count: number }>()
          .catch(() => ({ count: 0 }));

        const alertCountRes = await env.DB
          .prepare("SELECT COUNT(*) as count FROM user_ai_api_security_alerts WHERE key_id = ? AND status = 'UNACKNOWLEDGED'")
          .bind(k.id)
          .first<{ count: number }>()
          .catch(() => ({ count: 0 }));

        return {
          id: k.id,
          name: k.name,
          key_prefix: k.key_prefix,
          scopes: parsedScopes,
          wallet_permissions: parsedWallet,
          daily_spend_limit: k.daily_spend_limit,
          daily_spent_today: k.daily_spent_today,
          daily_spent_date: k.daily_spent_date,
          daily_withdraw_limit: k.daily_withdraw_limit,
          daily_withdrawn_today: k.daily_withdrawn_today || 0,
          max_devices: k.max_devices,
          min_seller_trust_score: Math.max(0, Math.min(100, Number(k.min_seller_trust_score || 0))),
          connected_devices: devCountRes?.count || 0,
          unacknowledged_alerts: alertCountRes?.count || 0,
          is_active: Boolean(k.is_active),
          call_count: k.call_count,
          expires_at: k.expires_at,
          revoked_at: k.revoked_at,
          last_used_at: k.last_used_at,
          last_used_endpoint: k.last_used_endpoint,
          last_used_ip: k.last_used_ip,
          created_at: k.created_at,
        };
      })
    );

    const hasPasswordAuth = hasLocalPassword(auth.member.password_hash);
    return new Response(
      JSON.stringify({
        success: true,
        keys: enrichedKeys,
        available_scopes: USER_AI_FULL_ACCOUNT_SCOPES,
        account_security: {
          auth_mode: hasPasswordAuth ? 'password' : 'oauth',
          email: auth.member.email || '',
        },
      }),
      { headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: String(err?.message || err) }), { status: 500, headers: CORS_HEADERS });
  }
}

/**
 * POST /api/user/ai-keys
 * Create a new personal AI API key (Group 1)
 * Returns rawKey ONCE ONLY immediately after creation
 */
export async function onRequestPost(context: { request: Request; env: { DB: D1Database; JWT_SECRET?: string } }) {
  const { request, env } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database is not ready.' }), { status: 500, headers: CORS_HEADERS });
    }

    await ensureSchemaUpgrades(env.DB);

    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    // ANTI-BACKDOOR: disallow creating keys via an API key
    if (token.startsWith('wcg_ai_usr_') || Boolean(extractUserAiKeyFromRequest(request))) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'API_KEY_CANNOT_SELF_MANAGE',
          error: 'Personal API keys cannot create new keys.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
    if (!auth.authenticated || !auth.member) {
      return new Response(JSON.stringify({ success: false, error: 'Sign-in required to create an API key.' }), { status: 401, headers: CORS_HEADERS });
    }
    if (auth.authType === 'USER_AI_KEY') {
      return new Response(
        JSON.stringify({ success: false, code: 'API_KEY_CANNOT_SELF_MANAGE', error: 'Personal API keys cannot create new keys.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const memberId = auth.member.id;
    const body: any = await request.json().catch(() => ({}));

    const name = String(body.name || '').trim();
    if (!name || name.length < 2 || name.length > 60) {
      return new Response(JSON.stringify({ success: false, error: 'Key label must be between 2 and 60 characters (e.g., My AI Assistant).' }), { status: 400, headers: CORS_HEADERS });
    }

    // Expiration date: optional, default null = never expires
    let expiresAt: string | null = null;
    if (body.expires_at) {
      const parsedDate = new Date(body.expires_at);
      if (!isNaN(parsedDate.getTime()) && parsedDate.getTime() > Date.now()) {
        expiresAt = parsedDate.toISOString();
      } else {
        return new Response(JSON.stringify({ success: false, error: 'Expiration date must be a valid future timestamp.' }), { status: 400, headers: CORS_HEADERS });
      }
    }

    // Scopes: default enables all 12 non-payment personal account scopes
    let requestedScopes: string[] = ALL_USER_AI_SCOPES.slice();
    if (Array.isArray(body.scopes)) {
      if (body.scopes.includes('full_account') || body.scopes.includes('*')) {
        requestedScopes = USER_AI_FULL_ACCOUNT_SCOPES.slice();
      } else {
        requestedScopes = body.scopes.filter((s: string) => (ALL_USER_AI_SCOPES as readonly string[]).includes(s));
      }
    }

    // MANDATORY SAFETY (Fail-Closed): payment toggle is ALWAYS OFF on newly created keys (server-enforced).
    // Account owner must manually opt in later with password/OAuth verification via PUT /api/user/ai-keys/:id.
    const walletPermissions: UserAiWalletPermissions = {
      payment_enabled: false,
      auto_approve_pay: false,
      wallet_view: false,
      wallet_deposit: false,
      wallet_pay: false,
      seller_withdraw: false,
      per_order_spend_limit: 0,
      payment_confirmed_at: null,
    };
    const dailySpendLimit = 0;
    const dailyWithdrawLimit = 0;

    // Device/connection limit (Group 4): default 1 (maximum safety), configurable 1..50
    const parsedMaxDevices = parseInt(String(body.max_devices ?? ''), 10);
    const maxDevices = Number.isFinite(parsedMaxDevices) && parsedMaxDevices >= 1 ? Math.min(50, parsedMaxDevices) : 1;
    const minSellerTrustScore =
      body.min_seller_trust_score !== undefined
        ? Math.max(0, Math.min(100, Math.floor(Number(body.min_seller_trust_score) || 0)))
        : 0;

    // Generate random key
    const { rawKey, keyPrefix, keyHash } = await generateUserAiApiKey(memberId);
    const keyId = `uak_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 6)}`;
    const nowIso = new Date().toISOString();

    // Save to D1 (STORE HASH ONLY, NEVER STORE RAW KEY)
    await env.DB
      .prepare(`
        INSERT INTO user_ai_api_keys (
          id, member_id, name, key_hash, key_prefix, scopes, wallet_permissions,
          daily_spend_limit, daily_spent_today, daily_spent_date, daily_withdraw_limit, daily_withdrawn_today,
          max_devices, min_seller_trust_score, is_active, call_count, expires_at, revoked_at, created_at, updated_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?,
          ?, 0, '', ?, 0,
          ?, ?, 1, 0, ?, NULL, ?, ?
        )
      `)
      .bind(
        keyId,
        memberId,
        name,
        keyHash,
        keyPrefix,
        JSON.stringify(requestedScopes),
        JSON.stringify(walletPermissions),
        dailySpendLimit,
        dailyWithdrawLimit,
        maxDevices,
        minSellerTrustScore,
        expiresAt,
        nowIso,
        nowIso
      )
      .run();

    return new Response(
      JSON.stringify({
        success: true,
        message: 'AI API key created successfully! The full key is shown ONCE ONLY. Please copy and store it securely now.',
        key: {
          id: keyId,
          name,
          rawKey, // Returned once only
          key_prefix: keyPrefix,
          scopes: requestedScopes,
          wallet_permissions: walletPermissions,
          daily_spend_limit: dailySpendLimit,
          daily_withdraw_limit: dailyWithdrawLimit,
          max_devices: maxDevices,
          min_seller_trust_score: minSellerTrustScore,
          expires_at: expiresAt,
          created_at: nowIso,
        },
      }),
      { headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: String(err?.message || err) }), { status: 500, headers: CORS_HEADERS });
  }
}
