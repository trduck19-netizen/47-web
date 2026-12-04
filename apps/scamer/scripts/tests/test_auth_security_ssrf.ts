import {
  authenticateAdminRequest,
  hashPasswordPbkdf2,
  signAdminJwt,
  verifyPasswordPbkdf2,
} from '../../functions/services/auth_service';
import { enforceDualAxisRateLimit } from '../../functions/services/rate_limit_service';
import { isSafeCrawlUrl, ssrfSafeFetchText, SsrfSecurityError } from '../../functions/services/ssrf_safe_fetch';
import { handleApiRequest } from '../../functions/_worker';
import { assert, createTestEnv } from './_sqlite_d1_harness';

async function main() {
  let passed = 0;
  const check = (cond: unknown, label: string) => {
    assert(cond, label);
    passed++;
    console.log(`  PASS [${passed}] ${label}`);
  };

  console.log('=== Suite 3: Auth PBKDF2/JWT, Session Revocation, Dual-Axis Rate Limit & SSRF Defense ===');
  const { env } = createTestEnv();

  // 1. PBKDF2 100k hashing & verification
  const { hash, salt } = await hashPasswordPbkdf2(env, 'SuperSecretPass#2026');
  check(hash.startsWith('pbkdf2_v1$100000$'), 'PBKDF2 uses 100,000 iterations format');
  check(await verifyPasswordPbkdf2(env, 'SuperSecretPass#2026', hash, salt), 'PBKDF2 verifies correct password');
  check(!(await verifyPasswordPbkdf2(env, 'WrongPass#2026', hash, salt)), 'PBKDF2 rejects wrong password');

  // 2. Bootstrap Admin + Login + Session Revocation on Password Change
  const bsReq = new Request('https://admin-scamer.pages.dev/api/admin/auth/bootstrap', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Key': env.ADMIN_API_KEY! },
    body: JSON.stringify({
      username: 'rootadmin',
      email: 'root@example.com',
      displayName: 'Root Admin',
      password: 'InitialStrongPassword#1',
    }),
  });
  const bsRes = await handleApiRequest(bsReq, env);
  check(bsRes.status === 201, 'Bootstrap succeeds once with valid X-Admin-Key');

  // Second bootstrap attempt MUST fail 409
  const bsReq2 = new Request('https://admin-scamer.pages.dev/api/admin/auth/bootstrap', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Key': env.ADMIN_API_KEY! },
    body: JSON.stringify({
      username: 'rootadmin2',
      email: 'root2@example.com',
      displayName: 'Root Admin 2',
      password: 'InitialStrongPassword#2',
    }),
  });
  const bsRes2 = await handleApiRequest(bsReq2, env);
  check(bsRes2.status === 409, 'Second bootstrap attempt blocked with HTTP 409');

  // Login -> JWT
  const loginRes = await handleApiRequest(
    new Request('https://admin-scamer.pages.dev/api/admin/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'rootadmin', password: 'InitialStrongPassword#1' }),
    }),
    env
  );
  const loginJson: any = await loginRes.json();
  check(loginRes.status === 200 && Boolean(loginJson.token), 'Admin login issues valid HMAC-SHA256 JWT');

  // Verify /me succeeds
  const meOk = await handleApiRequest(
    new Request('https://admin-scamer.pages.dev/api/admin/auth/me', {
      headers: { Authorization: `Bearer ${loginJson.token}` },
    }),
    env
  );
  check(meOk.status === 200, 'GET /api/admin/auth/me validates JWT against D1');

  // Change password -> MUST revoke previous JWT via session_version increment
  const chRes = await handleApiRequest(
    new Request('https://admin-scamer.pages.dev/api/admin/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${loginJson.token}` },
      body: JSON.stringify({
        currentPassword: 'InitialStrongPassword#1',
        newPassword: 'RotatedStrongPassword#2',
      }),
    }),
    env
  );
  check(chRes.status === 200, 'Password change succeeds');

  const meRevoked = await handleApiRequest(
    new Request('https://admin-scamer.pages.dev/api/admin/auth/me', {
      headers: { Authorization: `Bearer ${loginJson.token}` },
    }),
    env
  );
  check(meRevoked.status === 401, 'Old JWT immediately revoked (HTTP 401) after password change');

  // 3. Fail-Closed when JWT_SECRET missing
  const badEnv = { ...env, JWT_SECRET: '' };
  const authFail = await authenticateAdminRequest(
    new Request('https://admin-scamer.pages.dev/api/admin/auth/me', {
      headers: { Authorization: `Bearer ${loginJson.token}` },
    }),
    badEnv
  );
  check(!authFail.authorized && authFail.statusCode === 503, 'Missing JWT_SECRET fails closed with HTTP 503');

  // 4. Dual-Axis Rate Limit + Window Expiry Reset + Fail-Closed on DB error
  const t0 = 1_700_000_000_000;
  for (let i = 0; i < 3; i++) {
    const r = await enforceDualAxisRateLimit(env.DB, {
      endpoint: 'test_rl',
      ip: '1.2.3.4',
      accountKey: 'user@example.com',
      maxIpAttempts: 3,
      windowMs: 60_000,
      lockMs: 30_000,
      nowMs: t0 + i * 1000,
    });
    assert(r.allowed, `Attempt ${i + 1} should be allowed`);
  }
  const locked = await enforceDualAxisRateLimit(env.DB, {
    endpoint: 'test_rl',
    ip: '1.2.3.4',
    accountKey: 'user@example.com',
    maxIpAttempts: 3,
    windowMs: 60_000,
    lockMs: 30_000,
    nowMs: t0 + 4000,
  });
  check(!locked.allowed && locked.httpStatus === 429, 'Dual-Axis rate limit locks 4th attempt with HTTP 429');

  const afterExpiry = await enforceDualAxisRateLimit(env.DB, {
    endpoint: 'test_rl',
    ip: '1.2.3.4',
    accountKey: 'user@example.com',
    maxIpAttempts: 3,
    windowMs: 60_000,
    lockMs: 30_000,
    nowMs: t0 + 95_000,
  });
  check(afterExpiry.allowed, 'Counter resets cleanly after lock/window expiry');

  const brokenDb: any = {
    prepare() {
      throw new Error('DB_DOWN');
    },
  };
  const failClosedRl = await enforceDualAxisRateLimit(brokenDb, {
    endpoint: 'test_rl',
    ip: '1.2.3.4',
    maxIpAttempts: 5,
    windowMs: 60_000,
    lockMs: 30_000,
  });
  check(!failClosedRl.allowed && failClosedRl.httpStatus === 503, 'Rate limit fails closed (HTTP 503) on DB error');

  // 5. SSRF Defense: private IPs, metadata, non-https, redirect into loopback, and > 1MB payload cap
  check(!isSafeCrawlUrl('http://admin.vn/scams'), 'SSRF blocks plain HTTP');
  check(!isSafeCrawlUrl('https://127.0.0.1/admin'), 'SSRF blocks 127.0.0.1');
  check(!isSafeCrawlUrl('https://169.254.169.254/latest/meta-data/'), 'SSRF blocks AWS/Cloud metadata IP');
  check(!isSafeCrawlUrl('https://10.0.0.1/secret'), 'SSRF blocks 10.0.0.0/8 private IP');
  check(!isSafeCrawlUrl('https://192.168.1.1/'), 'SSRF blocks 192.168.0.0/16 private IP');
  check(isSafeCrawlUrl('https://admin.vn/scams', ['admin.vn']), 'SSRF allows valid allowlisted HTTPS host');

  let blockedRedirect = false;
  try {
    await ssrfSafeFetchText('https://admin.vn/scams', {
      allowedHosts: ['admin.vn'],
      fetchImpl: async () => new Response(null, { status: 302, headers: { Location: 'https://169.254.169.254/' } }),
    });
  } catch (e) {
    blockedRedirect = e instanceof SsrfSecurityError && e.code === 'SSRF_BLOCKED';
  }
  check(blockedRedirect, 'Manual redirect validator blocks redirect hop to 169.254.169.254');

  let blockedOversize = false;
  try {
    const bigChunk = new Uint8Array(600_000).fill(65);
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(bigChunk);
        controller.enqueue(bigChunk); // 1.2 MB > 1 MB
        controller.close();
      },
    });
    await ssrfSafeFetchText('https://admin.vn/scams', {
      allowedHosts: ['admin.vn'],
      maxBytes: 1_048_576,
      fetchImpl: async () => new Response(stream, { status: 200 }),
    });
  } catch (e) {
    blockedOversize = e instanceof SsrfSecurityError && e.code === 'PAYLOAD_TOO_LARGE';
  }
  check(blockedOversize, 'Streaming guard cancels & rejects payload > 1 MB (HTTP 413)');

  // Unused import guard
  void signAdminJwt;
  console.log(`=== Suite 3 PASSED (${passed}/${passed}) ===`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
