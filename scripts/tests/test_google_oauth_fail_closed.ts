/**
 * Suite #71 — Google OAuth Fail-Closed Security, Role Lock, WebCrypto,
 * Session Sync (/api/auth/me), Edge + D1 Rate Limit & AuthModal Auto-Hide.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  authenticateWithGoogle,
  isElevatedAdminRole,
  isValidGoogleClientId,
  verifyGoogleCredential,
} from '../../functions/services/google_auth_service';
import { onRequestPost as googleOAuthPost } from '../../functions/api/auth/oauth/google';
import { onRequestGet as authMeGet } from '../../functions/api/auth/me';
import {
  enforceEdgeRateLimit,
  matchEdgeRateLimitPolicy,
  resetEdgeRateLimitStoreForTests,
} from '../../functions/services/edge_rate_limit_service';

const TEST_JWT_SECRET = 'synthetic_suite71_jwt_secret_for_google_oauth_01';
const TEST_CLIENT_ID = '123456789012-synthetictestclient.apps.googleusercontent.com';

let passed = 0;
async function step(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`  ✅ [${passed}] ${name}`);
}

function makeMockTokeninfoFetch(payloadOrStatus: Record<string, any> | number) {
  let calls = 0;
  const fetchFn: typeof fetch = (async () => {
    calls += 1;
    if (typeof payloadOrStatus === 'number') {
      return new Response(JSON.stringify({ error_description: 'Invalid Value' }), { status: payloadOrStatus });
    }
    return new Response(JSON.stringify(payloadOrStatus), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as any;
  return { fetchFn, getCalls: () => calls };
}

async function main() {
  console.log('=== Suite #71: Google OAuth Fail-Closed & AuthModal Auto-Hide ===');

  await step('isValidGoogleClientId & verifyGoogleCredential enforce Fail-Closed without GOOGLE_CLIENT_ID or aud mismatch', async () => {
    assert.equal(isValidGoogleClientId(undefined), false);
    assert.equal(isValidGoogleClientId(''), false);
    assert.equal(isValidGoogleClientId('too-short'), false);
    assert.equal(isValidGoogleClientId('.apps.googleusercontent.com'), false);
    assert.equal(isValidGoogleClientId('ab.apps.googleusercontent.com'), false);
    assert.equal(isValidGoogleClientId('1234 56789012-space.apps.googleusercontent.com'), false);
    assert.equal(isValidGoogleClientId('123456789012-invalid-domain.example.com'), false);
    assert.equal(isValidGoogleClientId(TEST_CLIENT_ID), true);

    const noNetwork = makeMockTokeninfoFetch({ sub: '123', email: 'u@example.com', email_verified: 'true', aud: TEST_CLIENT_ID });
    const resMissingId = await verifyGoogleCredential('fake.jwt.token', '', noNetwork.fetchFn);
    assert.equal(resMissingId.valid, false);
    assert.equal(resMissingId.code, 'GOOGLE_OAUTH_NOT_CONFIGURED');
    assert.equal(noNetwork.getCalls(), 0, 'Must NOT call Google tokeninfo when GOOGLE_CLIENT_ID is invalid/missing');

    const badAud = makeMockTokeninfoFetch({
      sub: 'sub-other-app',
      email: 'u@example.com',
      email_verified: 'true',
      aud: '999999999999-attacker.apps.googleusercontent.com',
    });
    const resMismatch = await verifyGoogleCredential('other-app.jwt.token', TEST_CLIENT_ID, badAud.fetchFn);
    assert.equal(resMismatch.valid, false);
    assert.equal(resMismatch.code, 'GOOGLE_CLIENT_ID_MISMATCH');
    assert.equal(badAud.getCalls(), 1);
  });

  await step('POST /api/auth/oauth/google returns 503 GOOGLE_OAUTH_NOT_CONFIGURED with 0 D1 reads when unset/invalid', async () => {
    const harness = createProdSchemaD1Harness();
    let prepareCount = 0;
    const spyDb = {
      prepare(sql: string) {
        prepareCount += 1;
        return harness.db.prepare(sql);
      },
      batch: harness.db.batch.bind(harness.db),
      exec: harness.db.exec.bind(harness.db),
    } as any;

    for (const badClientId of [undefined, '', 'not-a-google-client-id']) {
      const req = new Request('https://universal-mall-shop.pages.dev/api/auth/oauth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.11' },
        body: JSON.stringify({ credential: 'fake.token' }),
      });
      const res = await googleOAuthPost({
        request: req,
        env: { DB: spyDb, JWT_SECRET: TEST_JWT_SECRET, GOOGLE_CLIENT_ID: badClientId },
      } as any);
      assert.equal(res.status, 503);
      assert.ok((res.headers.get('Cache-Control') || '').includes('no-store'));
      const json: any = await res.json();
      assert.equal(json.success, false);
      assert.equal(json.code, 'GOOGLE_OAUTH_NOT_CONFIGURED');
    }
    assert.equal(prepareCount, 0, 'Disabled Google OAuth endpoint must incur 0 D1 prepares');
    harness.raw.close();
  });

  await step('ADMIN / SUPER_ADMIN / OWNER_MASTER accounts are strictly blocked (403) without linking google_id', async () => {
    assert.equal(isElevatedAdminRole('ADMIN'), true);
    assert.equal(isElevatedAdminRole('super_admin'), true);
    assert.equal(isElevatedAdminRole('OWNER_MASTER'), true);
    assert.equal(isElevatedAdminRole('MEMBER'), false);

    const harness = createProdSchemaD1Harness();
    const cases = [
      { id: 'adm_1', email: 'admin@example.com', role: 'ADMIN', googleId: null },
      { id: 'adm_2', email: 'superadmin@example.com', role: 'SUPER_ADMIN', googleId: 'prelinked_sub_2' },
    ];

    for (const c of cases) {
      await harness.db
        .prepare(
          `INSERT INTO members (id, username, display_name, full_name, email, password_hash, role, status, google_id)
           VALUES (?, ?, ?, ?, ?, 'pbkdf2_hash_placeholder', ?, 'ACTIVE', ?)`
        )
        .bind(c.id, c.id, c.id, c.id, c.email, c.role, c.googleId)
        .run();

      const mock = makeMockTokeninfoFetch({
        sub: `google_sub_${c.id}`,
        email: c.email,
        email_verified: 'true',
        name: 'Attempted Admin',
        aud: TEST_CLIENT_ID,
      });

      const result = await authenticateWithGoogle(
        harness.db as any,
        'valid-token-for-admin-email',
        TEST_JWT_SECRET,
        TEST_CLIENT_ID,
        mock.fetchFn
      );
      assert.equal(result.success, false);
      assert.equal(result.statusCode, 403);
      assert.equal(result.code, 'GOOGLE_ADMIN_LOGIN_FORBIDDEN');
      assert.equal(result.token, undefined);

      const row = await harness.db.prepare('SELECT google_id, session_token FROM members WHERE id = ?').bind(c.id).first<any>();
      assert.equal(row.google_id, c.googleId, 'Admin google_id must remain untouched');
      assert.equal(row.session_token, null, 'Admin session_token must remain null');
    }

    // BANNED member is also rejected with 403 ACCOUNT_BANNED
    await harness.db
      .prepare(
        `INSERT INTO members (id, username, display_name, full_name, email, password_hash, role, status)
         VALUES ('ban_1', 'banned', 'Banned', 'Banned User', 'banned@example.com', 'hash', 'MEMBER', 'BANNED')`
      )
      .run();
    const bannedMock = makeMockTokeninfoFetch({
      sub: 'google_sub_banned',
      email: 'banned@example.com',
      email_verified: 'true',
      aud: TEST_CLIENT_ID,
    });
    const bannedRes = await authenticateWithGoogle(
      harness.db as any,
      'valid-token-banned',
      TEST_JWT_SECRET,
      TEST_CLIENT_ID,
      bannedMock.fetchFn
    );
    assert.equal(bannedRes.success, false);
    assert.equal(bannedRes.statusCode, 403);
    assert.equal(bannedRes.code, 'ACCOUNT_BANNED');

    harness.raw.close();
  });

  await step('New Google MEMBER satisfies real D1 NOT NULL schema, persists session_token, passes /api/auth/me, and supports revocation', async () => {
    const harness = createProdSchemaD1Harness();
    const mock = makeMockTokeninfoFetch({
      sub: 'google_sub_new_member_1',
      email: 'newbuyer@example.com',
      email_verified: 'true',
      name: 'New Buyer',
      picture: 'https://lh3.googleusercontent.com/a/avatar.png',
      aud: TEST_CLIENT_ID,
    });

    const firstLogin = await authenticateWithGoogle(
      harness.db as any,
      'valid-new-member-token',
      TEST_JWT_SECRET,
      TEST_CLIENT_ID,
      mock.fetchFn,
      '203.0.113.55'
    );
    assert.equal(firstLogin.success, true);
    assert.equal(firstLogin.statusCode, 200);
    assert.ok(firstLogin.token && firstLogin.token.length > 20);
    assert.match(firstLogin.member.id, /^usr_[a-f0-9]{16}$/);

    const dbMember = await harness.db.prepare('SELECT * FROM members WHERE id = ?').bind(firstLogin.member.id).first<any>();
    assert.ok(dbMember);
    assert.equal(dbMember.full_name, 'New Buyer');
    assert.ok(String(dbMember.password_hash).startsWith('oauth_google_disabled_'));
    assert.equal(dbMember.email_verified, 1);
    assert.equal(dbMember.session_token, firstLogin.token);
    assert.ok(dbMember.last_login);
    assert.equal(dbMember.registered_ip, '203.0.113.55');

    // Verify /api/auth/me accepts the issued session token
    const meOkRes = await authMeGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/auth/me', {
        headers: { Authorization: `Bearer ${firstLogin.token}` },
      }),
      env: { DB: harness.db as any, JWT_SECRET: TEST_JWT_SECRET },
    } as any);
    assert.equal(meOkRes.status, 200);

    // Revoke session_token in D1 -> /api/auth/me fails closed with 401
    await harness.db.prepare('UPDATE members SET session_token = NULL WHERE id = ?').bind(firstLogin.member.id).run();
    const meRevokedRes = await authMeGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/auth/me', {
        headers: { Authorization: `Bearer ${firstLogin.token}` },
      }),
      env: { DB: harness.db as any, JWT_SECRET: TEST_JWT_SECRET },
    } as any);
    assert.equal(meRevokedRes.status, 401);

    // Re-login via google_id refreshes session_token
    const secondLogin = await authenticateWithGoogle(
      harness.db as any,
      'valid-returning-member-token',
      TEST_JWT_SECRET,
      TEST_CLIENT_ID,
      mock.fetchFn
    );
    assert.equal(secondLogin.success, true);
    assert.equal(secondLogin.member.id, firstLogin.member.id);
    const refreshed = await harness.db.prepare('SELECT session_token FROM members WHERE id = ?').bind(firstLogin.member.id).first<any>();
    assert.equal(refreshed.session_token, secondLogin.token);

    harness.raw.close();
  });

  await step('Edge sliding-window rate limiter & D1 IP rate limiter block bursts > 15/min with 429', async () => {
    resetEdgeRateLimitStoreForTests();
    const sampleReq = new Request('https://universal-mall-shop.pages.dev/api/auth/oauth/google', {
      method: 'POST',
      headers: { 'CF-Connecting-IP': '203.0.113.99' },
    });
    const policy = matchEdgeRateLimitPolicy('/api/auth/oauth/google', 'POST', sampleReq);
    assert.ok(policy);
    assert.equal(policy.bucketName, 'auth_google_oauth');
    assert.equal(policy.store, 'auth');
    assert.equal(policy.ipLimit, 15);

    const now = Date.now();
    for (let i = 0; i < 15; i += 1) {
      const blocked = await enforceEdgeRateLimit(sampleReq, '/api/auth/oauth/google', 'POST', now + i);
      assert.equal(blocked, null);
    }
    const edgeBlocked = await enforceEdgeRateLimit(sampleReq, '/api/auth/oauth/google', 'POST', now + 20);
    assert.ok(edgeBlocked && edgeBlocked.status === 429);

    // D1 IP rate limit blocks attempt #16 on enabled endpoint
    const harness = createProdSchemaD1Harness();
    for (let i = 0; i < 15; i += 1) {
      const req = new Request('https://universal-mall-shop.pages.dev/api/auth/oauth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.77' },
        body: '{}',
      });
      const r = await googleOAuthPost({
        request: req,
        env: { DB: harness.db as any, JWT_SECRET: TEST_JWT_SECRET, GOOGLE_CLIENT_ID: TEST_CLIENT_ID },
      } as any);
      assert.equal(r.status, 400);
    }
    const req16 = new Request('https://universal-mall-shop.pages.dev/api/auth/oauth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.77' },
      body: '{}',
    });
    const res16 = await googleOAuthPost({
      request: req16,
      env: { DB: harness.db as any, JWT_SECRET: TEST_JWT_SECRET, GOOGLE_CLIENT_ID: TEST_CLIENT_ID },
    } as any);
    assert.equal(res16.status, 429);
    assert.ok(res16.headers.get('Retry-After'));

    harness.raw.close();
  });

  await step('Static guards: zero Math.random(), zero ensureSchemaUpgrades, and AuthModal hides Google buttons & GSI SDK when unconfigured', () => {
    const svcSrc = fs.readFileSync(path.resolve(process.cwd(), 'functions/services/google_auth_service.ts'), 'utf8');
    const routeSrc = fs.readFileSync(path.resolve(process.cwd(), 'functions/api/auth/oauth/google.ts'), 'utf8');
    const modalSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/AuthModal.tsx'), 'utf8');

    assert.equal(svcSrc.includes('Math.random'), false, 'google_auth_service.ts must not use Math.random()');
    assert.equal(routeSrc.includes('ensureSchemaUpgrades'), false, 'oauth/google.ts must not call ensureSchemaUpgrades');
    assert.ok(modalSrc.includes('IS_GOOGLE_OAUTH_ENABLED'));
    assert.ok(modalSrc.includes('!isOpen || !IS_GOOGLE_OAUTH_ENABLED'));
    assert.ok(modalSrc.includes('{IS_GOOGLE_OAUTH_ENABLED && ('));
    assert.ok(modalSrc.includes("t('authExtra.continueWithGoogle')"));
    assert.ok(modalSrc.includes("t('authExtra.signUpWithGoogle')"));
  });

  console.log(`\n🎉 Suite #71 PASSED (${passed}/6 assertions)\n`);
}

main().catch((err) => {
  console.error('❌ Suite #71 FAILED:', err);
  process.exit(1);
});
