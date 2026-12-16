/**
 * WebAuthn Passkeys HTTP Routes (Chặng 3 Đợt 3.2)
 * - POST /api/auth/passkey/register/options (Auth required, non-Admin, non-User-AI-Key)
 * - POST /api/auth/passkey/register/verify
 * - GET  /api/auth/passkey/list
 * - DELETE /api/auth/passkey/:id
 * - POST /api/auth/passkey/login/options
 * - POST /api/auth/passkey/login/verify
 */
import type { WorkerRouteContext } from './route_types';
import { authenticateCaller, createSignedToken, getSigningSecret } from '../services/auth_service';
import { extractUserAiKeyFromRequest } from '../services/user_ai_api_service';
import {
  MemberPasskeyRow,
  consumeWebAuthnChallengeAtomic,
  importWebAuthnSpkiPublicKey,
  isAdminRoleBlockedForPasskey,
  issueWebAuthnChallenge,
  randomBase64Url,
  verifyWebAuthnAssertionSignature,
  verifyWebAuthnClientData,
  verifyWebAuthnRegistrationAuthenticatorData,
} from '../services/webauthn_service';

const PASSKEY_CORS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function jsonRes(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: PASSKEY_CORS });
}

function getBearer(request: Request): string {
  return (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
}

export async function handlePasskeyRoutes(routeCtx: WorkerRouteContext): Promise<Response | null> {
  const { request, env, pathname, method } = routeCtx;
  if (!pathname.startsWith('/api/auth/passkey')) return null;

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: PASSKEY_CORS });
  }
  const db = env.DB;
  if (!db) {
    return jsonRes({ success: false, error: 'Database unavailable' }, 503);
  }

  const reqUrl = new URL(request.url);
  const rpId = reqUrl.hostname;
  const expectedOrigin = reqUrl.origin;

  // Public Login Options: POST /api/auth/passkey/login/options
  if (pathname === '/api/auth/passkey/login/options' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as any;
    const identifier = String(body.email || body.username || '').trim().toLowerCase();
    let memberId: string | null = null;
    let allowCredentials: Array<{ id: string; type: 'public-key'; transports?: string[] }> = [];

    if (identifier) {
      const m = await db.prepare(
        'SELECT id, role FROM members WHERE LOWER(email) = ? OR LOWER(username) = ? LIMIT 1'
      )
        .bind(identifier, identifier)
        .first<{ id: string; role?: string }>()
        .catch(() => null);
      if (m && !isAdminRoleBlockedForPasskey(m.role)) {
        memberId = m.id;
        const rows = await db.prepare(
          'SELECT credential_id, transports_json FROM member_passkeys WHERE member_id = ?'
        )
          .bind(m.id)
          .all<{ credential_id: string; transports_json: string }>()
          .catch(() => ({ results: [] }));
        allowCredentials = (rows.results || []).map((r) => {
          let transports: string[] = [];
          try {
            transports = JSON.parse(r.transports_json || '[]');
          } catch {}
          return { id: r.credential_id, type: 'public-key' as const, transports };
        });
      }
    }

    const issued = await issueWebAuthnChallenge({
      db: db,
      flow: 'login',
      rpId,
      memberId,
    });

    return jsonRes({
      success: true,
      options: {
        challenge: issued.challenge,
        rpId,
        timeout: 60000,
        userVerification: 'preferred',
        allowCredentials,
      },
      expires_at: issued.expiresAt,
    });
  }

  // Public Login Verify: POST /api/auth/passkey/login/verify
  if (pathname === '/api/auth/passkey/login/verify' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as any;
    const credentialId = String(body.credential_id || body.id || '').trim();
    const clientDataJSON = String(body.clientDataJSON || body.response?.clientDataJSON || '').trim();
    const authenticatorData = String(body.authenticatorData || body.response?.authenticatorData || '').trim();
    const signature = String(body.signature || body.response?.signature || '').trim();
    if (!credentialId || !clientDataJSON || !authenticatorData || !signature) {
      return jsonRes({ success: false, code: 'MISSING_WEBAUTHN_FIELDS', error: 'Thiếu dữ liệu xác thực Passkey.' }, 400);
    }

    const clientCheck = await verifyWebAuthnClientData({
      clientDataJsonB64: clientDataJSON,
      expectedType: 'webauthn.get',
      expectedOrigin,
    });
    if (!clientCheck.ok || !clientCheck.challenge || !clientCheck.clientDataBytes) {
      return jsonRes({ success: false, code: clientCheck.error || 'INVALID_CLIENT_DATA', error: 'Dữ liệu clientDataJSON không hợp lệ.' }, 400);
    }

    const passkey = await db.prepare('SELECT * FROM member_passkeys WHERE credential_id = ? LIMIT 1')
      .bind(credentialId)
      .first<MemberPasskeyRow>();
    if (!passkey) {
      return jsonRes({ success: false, code: 'PASSKEY_NOT_FOUND', error: 'Passkey không tồn tại.' }, 401);
    }

    const member = await db.prepare('SELECT * FROM members WHERE id = ? LIMIT 1')
      .bind(passkey.member_id)
      .first<any>();
    if (!member) {
      return jsonRes({ success: false, code: 'MEMBER_NOT_FOUND', error: 'Tài khoản không tồn tại.' }, 401);
    }
    if (isAdminRoleBlockedForPasskey(member.role)) {
      return jsonRes(
        {
          success: false,
          code: 'PASSKEY_ADMIN_LOGIN_FORBIDDEN',
          error: 'Tài khoản quản trị bắt buộc đăng nhập mật khẩu + Turnstile, không hỗ trợ Passkey.',
        },
        403
      );
    }
    if (String(member.status || '').toUpperCase() === 'BANNED') {
      return jsonRes({ success: false, code: 'ACCOUNT_BANNED', error: 'Tài khoản đã bị khóa.' }, 403);
    }

    const consumed = await consumeWebAuthnChallengeAtomic({
      db: db,
      challenge: clientCheck.challenge,
      flow: 'login',
      memberId: String(member.id),
    });
    if (!consumed.ok) {
      return jsonRes({ success: false, code: 'CHALLENGE_INVALID_OR_EXPIRED', error: 'Thử thách Passkey đã hết hạn hoặc đã sử dụng.' }, 401);
    }

    const verifyRes = await verifyWebAuthnAssertionSignature({
      authenticatorDataB64: authenticatorData,
      clientDataBytes: clientCheck.clientDataBytes,
      signatureB64: signature,
      publicKeySpkiB64: passkey.public_key_spki_b64,
      alg: Number(passkey.alg || -7),
      expectedRpId: consumed.rpId || rpId,
      previousSignCount: Number(passkey.sign_count || 0),
    });
    if (!verifyRes.ok) {
      return jsonRes({ success: false, code: verifyRes.error || 'PASSKEY_VERIFY_FAILED', error: 'Xác thực chữ ký Passkey thất bại.' }, 401);
    }

    const secret = getSigningSecret(env);
    const sessionToken = await createSignedToken(String(member.id), secret);
    const nowIso = new Date().toISOString();
    await db.batch([
      db.prepare('UPDATE members SET session_token = ?, last_login = ?, updated_at = ? WHERE id = ?').bind(
        sessionToken,
        nowIso,
        nowIso,
        member.id
      ),
      db.prepare('UPDATE member_passkeys SET sign_count = ?, last_used_at = ? WHERE id = ?').bind(
        verifyRes.newSignCount ?? passkey.sign_count,
        nowIso,
        passkey.id
      ),
    ]);

    return jsonRes({
      success: true,
      token: sessionToken,
      member: {
        id: member.id,
        username: member.username,
        email: member.email,
        display_name: member.display_name || member.full_name || member.username,
        role: member.role || 'MEMBER',
        balance: Number(member.balance || 0),
      },
    });
  }

  // Authenticated member endpoints below — Auth FIRST (ISSUE-424)
  const bearer = getBearer(request);
  if (bearer.startsWith('wcg_ai_usr_') || Boolean(extractUserAiKeyFromRequest(request))) {
    return jsonRes(
      { success: false, code: 'USER_API_KEY_FORBIDDEN', error: 'Khóa API cá nhân không được phép quản lý Passkey.' },
      403
    );
  }
  const auth = await authenticateCaller(db, bearer, env.JWT_SECRET);
  if (!auth.authenticated || !auth.member) {
    return jsonRes({ success: false, code: 'UNAUTHORIZED', error: 'Vui lòng đăng nhập để quản lý Passkey.' }, 401);
  }
  if (auth.authSource === 'USER_API_KEY' || (auth as any).authType === 'USER_AI_KEY') {
    return jsonRes(
      { success: false, code: 'USER_API_KEY_FORBIDDEN', error: 'Khóa API cá nhân không được phép quản lý Passkey.' },
      403
    );
  }
  if (isAdminRoleBlockedForPasskey(auth.member.role)) {
    return jsonRes(
      { success: false, code: 'PASSKEY_ADMIN_LOGIN_FORBIDDEN', error: 'Tài khoản quản trị không hỗ trợ đăng ký Passkey.' },
      403
    );
  }

  const memberId = String(auth.member.id);

  if (pathname === '/api/auth/passkey/list' && method === 'GET') {
    const rows = await db.prepare(
      'SELECT id, credential_id, alg, sign_count, label, last_used_at, created_at FROM member_passkeys WHERE member_id = ? ORDER BY created_at DESC'
    )
      .bind(memberId)
      .all<any>();
    return jsonRes({ success: true, passkeys: rows.results || [] });
  }

  if (pathname === '/api/auth/passkey/register/options' && method === 'POST') {
    const existing = await db.prepare('SELECT credential_id FROM member_passkeys WHERE member_id = ?')
      .bind(memberId)
      .all<{ credential_id: string }>();
    const issued = await issueWebAuthnChallenge({
      db: db,
      flow: 'register',
      rpId,
      memberId,
    });
    return jsonRes({
      success: true,
      options: {
        challenge: issued.challenge,
        rp: { name: 'Pine Universal Mall', id: rpId },
        user: {
          id: memberId,
          name: auth.member.email || auth.member.username || memberId,
          displayName: auth.member.display_name || auth.member.full_name || auth.member.username || 'Member',
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        timeout: 60000,
        excludeCredentials: (existing.results || []).map((r) => ({ id: r.credential_id, type: 'public-key' })),
        authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
      },
      expires_at: issued.expiresAt,
    });
  }

  if (pathname === '/api/auth/passkey/register/verify' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as any;
    const credentialId = String(body.credential_id || body.id || '').trim();
    const publicKeySpkiB64 = String(body.public_key_spki_b64 || body.publicKey || '').trim();
    const clientDataJSON = String(body.clientDataJSON || body.response?.clientDataJSON || '').trim();
    const authenticatorData = String(body.authenticatorData || body.response?.authenticatorData || '').trim();
    const alg = Number(body.alg ?? -7);
    const label = String(body.label || 'Passkey').trim().slice(0, 60) || 'Passkey';
    const transports = Array.isArray(body.transports)
      ? body.transports.map((t: unknown) => String(t).slice(0, 24)).slice(0, 6)
      : [];

    if (!credentialId || !publicKeySpkiB64 || !clientDataJSON || !authenticatorData) {
      return jsonRes({ success: false, code: 'MISSING_PASSKEY_DATA', error: 'Thiếu thông tin đăng ký Passkey (bao gồm authenticatorData).' }, 400);
    }
    const authDataCheck = await verifyWebAuthnRegistrationAuthenticatorData({
      authenticatorDataB64: authenticatorData,
      expectedRpId: rpId,
      expectedCredentialId: credentialId,
    });
    if (!authDataCheck.ok) {
      return jsonRes(
        {
          success: false,
          code: authDataCheck.error || 'INVALID_AUTHENTICATOR_DATA',
          error: 'authenticatorData đăng ký Passkey không hợp lệ hoặc sai RP ID / cờ UP+AT / credentialId.',
        },
        400
      );
    }
    const clientCheck = await verifyWebAuthnClientData({
      clientDataJsonB64: clientDataJSON,
      expectedType: 'webauthn.create',
      expectedOrigin,
    });
    if (!clientCheck.ok || !clientCheck.challenge) {
      return jsonRes({ success: false, code: clientCheck.error || 'INVALID_CLIENT_DATA', error: 'clientDataJSON đăng ký Passkey không hợp lệ.' }, 400);
    }

    const consumed = await consumeWebAuthnChallengeAtomic({
      db: db,
      challenge: clientCheck.challenge,
      flow: 'register',
      memberId,
    });
    if (!consumed.ok) {
      return jsonRes({ success: false, code: 'CHALLENGE_INVALID_OR_EXPIRED', error: 'Thử thách đăng ký Passkey đã hết hạn hoặc đã dùng.' }, 400);
    }

    try {
      await importWebAuthnSpkiPublicKey(publicKeySpkiB64, alg);
    } catch {
      return jsonRes({ success: false, code: 'INVALID_PUBLIC_KEY', error: 'Khóa công khai SPKI Passkey không hợp lệ.' }, 400);
    }

    const pkId = `pk_${Date.now()}_${randomBase64Url(6)}`;
    const nowIso = new Date().toISOString();
    const initialSignCount = Math.max(0, Number(authDataCheck.signCount || 0));
    try {
      await db.prepare(
        `INSERT INTO member_passkeys (id, member_id, credential_id, public_key_spki_b64, alg, sign_count, transports_json, label, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(pkId, memberId, credentialId, publicKeySpkiB64, alg, initialSignCount, JSON.stringify(transports), label, nowIso)
        .run();
    } catch {
      return jsonRes({ success: false, code: 'CREDENTIAL_ALREADY_REGISTERED', error: 'Passkey này đã được đăng ký trước đó.' }, 409);
    }

    return jsonRes({ success: true, passkey: { id: pkId, credential_id: credentialId, label, alg, sign_count: initialSignCount, created_at: nowIso } }, 201);
  }

  const delMatch = pathname.match(/^\/api\/auth\/passkey\/([^/]+)$/);
  if (delMatch && method === 'DELETE') {
    const pkId = decodeURIComponent(delMatch[1]);
    const res: any = await db.prepare('DELETE FROM member_passkeys WHERE id = ? AND member_id = ?')
      .bind(pkId, memberId)
      .run();
    if (Number(res?.meta?.changes ?? res?.changes ?? 0) === 0) {
      return jsonRes({ success: false, error: 'Không tìm thấy Passkey.' }, 404);
    }
    return jsonRes({ success: true, deleted_id: pkId });
  }

  return jsonRes({ success: false, error: 'Endpoint not found' }, 404);
}
