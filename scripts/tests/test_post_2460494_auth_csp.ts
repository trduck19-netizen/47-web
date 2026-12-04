/**
 * Automated Regression & Security Suite for Post-2460494 Auth & CSP Remediation:
 * - §8 (C-A8): Legacy 64-char SHA-256 fallback removed from functions/api/auth/login.ts (with & without pepper -> 401)
 * - §3 (B4): Cross-domain ADMIN / SUPER_ADMIN verification hop between universal-mall-shop.pages.dev and
 *            admin-universal-mall.pages.dev with X-Internal-Auth-Hop: 1 recursion guard & zero duplicate failure logs
 * - §4 (B5): Zero inline style= / .style. in index.html, public/sync-bridge.html, src/services/crossOriginSync.ts,
 *            and single /sync-bridge* CSP rule with style-src 'self' & ! X-Frame-Options in public/_headers
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import {
  createInternalAuthHopProof,
  onRequestPost as loginHandler,
} from '../../functions/api/auth/login';
import {
  computeHash,
  hashPasswordPBKDF2,
  verifyToken,
} from '../../functions/services/auth_service';

function createSqliteD1Adapter(raw: DatabaseSync): D1Database {
  const statement = (sql: string, args: SQLInputValue[] = []) => ({
    bind: (...values: SQLInputValue[]) => statement(sql, values),
    first: async (column?: string) => {
      const row = raw.prepare(sql).get(...args) as Record<string, unknown> | undefined;
      return column ? (row?.[column] ?? null) : (row ?? null);
    },
    all: async () => ({ success: true, results: raw.prepare(sql).all(...args) }),
    run: async () => ({
      success: true,
      meta: { changes: Number(raw.prepare(sql).run(...args).changes) },
    }),
  });
  return {
    prepare: statement,
    async batch(statements: ReturnType<typeof statement>[]) {
      raw.exec('BEGIN');
      try {
        const results = [];
        for (const stmt of statements) results.push(await stmt.run());
        raw.exec('COMMIT');
        return results;
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    },
  } as unknown as D1Database;
}

function makeContext<E>(env: E, request: Request): EventContext<E, any, any> {
  return {
    env,
    request,
    functionPath: new URL(request.url).pathname,
    params: {},
    data: {},
    waitUntil() {},
    passThroughOnException() {},
    next: async () => new Response(null, { status: 404 }),
  } as unknown as EventContext<E, any, any>;
}

async function runTests() {
  const repoRoot = process.cwd();
  const dbRaw = new DatabaseSync(':memory:');
  const originalFetch = globalThis.fetch;
  let passed = 0;

  const check = (name: string, cond: unknown) => {
    assert.ok(cond, `FAILED: ${name}`);
    passed += 1;
    console.log(`[PASS] ${name}`);
  };

  try {
    dbRaw.exec(`
      CREATE TABLE schema_migrations (id TEXT PRIMARY KEY);
      CREATE TABLE members (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL,
        display_name TEXT,
        full_name TEXT,
        email TEXT UNIQUE,
        phone TEXT,
        role TEXT DEFAULT 'MEMBER',
        status TEXT DEFAULT 'ACTIVE',
        balance REAL DEFAULT 0,
        total_spent REAL DEFAULT 0,
        avatar_url TEXT,
        registered_ip TEXT,
        salt TEXT,
        password_hash TEXT,
        session_token TEXT,
        last_login TEXT,
        created_at TEXT,
        updated_at TEXT
      );
      CREATE TABLE wallet_transactions (member_id TEXT);
      CREATE TABLE sellers (id TEXT PRIMARY KEY, deleted_at TEXT);
      CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT);
      CREATE TABLE ip_rate_limits (
        ip_address TEXT,
        action_type TEXT,
        attempts INTEGER,
        locked_until INTEGER,
        last_attempt INTEGER,
        PRIMARY KEY (ip_address, action_type)
      );
      CREATE TABLE security_logs (
        id TEXT PRIMARY KEY,
        actor_name TEXT,
        actor_email TEXT,
        action TEXT,
        target_id TEXT,
        target_user TEXT,
        severity TEXT,
        ip_address TEXT,
        details TEXT,
        created_at TEXT
      );
    `);

    const d1MigrationSrc = fs.readFileSync(
      path.join(repoRoot, 'functions', 'services', 'd1_service.ts'),
      'utf8'
    );
    const insertMigration = dbRaw.prepare('INSERT OR IGNORE INTO schema_migrations VALUES (?)');
    for (const [, marker] of d1MigrationSrc.matchAll(/appliedMigSet\.has\('([^']+)'\)/g)) {
      insertMigration.run(marker);
    }

    const db = createSqliteD1Adapter(dbRaw);
    const shopPepper = 'fixture-shop-pepper-alpha-01';
    const adminPepper = 'fixture-admin-pepper-bravo-02';
    const shopJwtSecret = 'fixture-shop-jwt-secret-min16chars-01';
    const adminJwtSecret = 'fixture-admin-jwt-secret-min16chars-02';

    const shopEnv = {
      DB: db,
      PASSWORD_PEPPER: shopPepper,
      JWT_SECRET: shopJwtSecret,
    };
    const adminEnv = {
      DB: db,
      PASSWORD_PEPPER: adminPepper,
      JWT_SECRET: adminJwtSecret,
    };

    // =========================================================================
    // (a) §8 (C-A8): Reject raw 64-char SHA-256 hex hash with 401 (with & without pepper)
    // =========================================================================
    const shaSalt = 'fixture-legacy-salt-01';
    const shaPass = 'FixtureLegacyPass!123';
    const rawShaWithPepper = await computeHash(shaPass, shaSalt, shopPepper);
    const rawShaWithoutPepper = await computeHash(shaPass, shaSalt, '');
    assert.equal(rawShaWithPepper.length, 64);
    assert.equal(rawShaWithoutPepper.length, 64);

    dbRaw
      .prepare(
        `INSERT INTO members (id, username, email, role, status, salt, password_hash)
         VALUES (?, ?, ?, 'MEMBER', 'ACTIVE', ?, ?)`
      )
      .run('usr_legacy_peppered', 'legacy_peppered', 'legacy1@example.com', shaSalt, rawShaWithPepper);

    dbRaw
      .prepare(
        `INSERT INTO members (id, username, email, role, status, salt, password_hash)
         VALUES (?, ?, ?, 'MEMBER', 'ACTIVE', ?, ?)`
      )
      .run('usr_legacy_plain', 'legacy_plain', 'legacy2@example.com', shaSalt, rawShaWithoutPepper);

    const resShaPeppered = await loginHandler(
      makeContext(
        shopEnv,
        new Request('https://universal-mall-shop.pages.dev/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.10' },
          body: JSON.stringify({ identifier: 'legacy_peppered', password: shaPass }),
        })
      )
    );
    check('§8(a1) login.ts rejects 64-char SHA-256 hash WITH pepper -> HTTP 401', resShaPeppered.status === 401);
    const rowAfterSha1 = dbRaw
      .prepare('SELECT password_hash, session_token FROM members WHERE id = ?')
      .get('usr_legacy_peppered') as any;
    check(
      '§8(a2) Peppered SHA-256 account is NOT auto-upgraded and gets no session_token',
      rowAfterSha1.password_hash === rawShaWithPepper && rowAfterSha1.session_token === null
    );

    const resShaPlain = await loginHandler(
      makeContext(
        shopEnv,
        new Request('https://universal-mall-shop.pages.dev/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.11' },
          body: JSON.stringify({ identifier: 'legacy_plain', password: shaPass }),
        })
      )
    );
    check('§8(a3) login.ts rejects 64-char SHA-256 hash WITHOUT pepper -> HTTP 401', resShaPlain.status === 401);
    const rowAfterSha2 = dbRaw
      .prepare('SELECT password_hash, session_token FROM members WHERE id = ?')
      .get('usr_legacy_plain') as any;
    check(
      '§8(a4) Unpeppered SHA-256 account is NOT auto-upgraded and gets no session_token',
      rowAfterSha2.password_hash === rawShaWithoutPepper && rowAfterSha2.session_token === null
    );

    const loginSrc = fs.readFileSync(
      path.join(repoRoot, 'functions', 'api', 'auth', 'login.ts'),
      'utf8'
    );
    check(
      '§8(a5) login.ts contains zero computeHash / hashPasswordPBKDF2 / isLegacySha256Match references',
      !loginSrc.includes('computeHash') &&
        !loginSrc.includes('hashPasswordPBKDF2') &&
        !loginSrc.includes('isLegacySha256Match')
    );

    // =========================================================================
    // (b) login.ts accepts valid pbkdf2_sha256$100000$...
    // =========================================================================
    const buyerPass = 'FixtureBuyerPbkdf2!456';
    const buyerSalt = 'wcg_salt_0102030405060708090a0b0c0d0e0f10';
    const buyerPbkdf2 = await hashPasswordPBKDF2(buyerPass, buyerSalt, shopPepper);
    assert.equal(buyerPbkdf2.startsWith('pbkdf2_sha256$100000$'), true);

    dbRaw
      .prepare(
        `INSERT INTO members (id, username, email, role, status, salt, password_hash)
         VALUES (?, ?, ?, 'MEMBER', 'ACTIVE', ?, ?)`
      )
      .run('usr_pbkdf2_buyer', 'pbkdf2_buyer', 'sample.buyer@example.com', buyerSalt, buyerPbkdf2);

    const resBuyerOk = await loginHandler(
      makeContext(
        shopEnv,
        new Request('https://universal-mall-shop.pages.dev/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.12' },
          body: JSON.stringify({ identifier: 'pbkdf2_buyer', password: buyerPass }),
        })
      )
    );
    const jsonBuyerOk: any = await resBuyerOk.json();
    const buyerTokenVerify = await verifyToken(jsonBuyerOk.token, shopJwtSecret);
    check(
      '§8(b1) login.ts accepts valid pbkdf2_sha256$100000$... with HTTP 200 and valid signed token',
      resBuyerOk.status === 200 &&
        jsonBuyerOk.success === true &&
        buyerTokenVerify.valid === true &&
        buyerTokenVerify.userId === 'usr_pbkdf2_buyer'
    );

    // =========================================================================
    // (c) §3 (B4): Cross-domain ADMIN login delegation & X-Internal-Auth-Hop recursion block
    // =========================================================================
    const adminPass = 'FixtureSuperAdminPass!789';
    const adminSalt = 'wcg_salt_a1a2a3a4a5a6a7a8a9aaabacadaeafb0';
    const adminHashOnAdminPepper = await hashPasswordPBKDF2(adminPass, adminSalt, adminPepper);

    dbRaw
      .prepare(
        `INSERT INTO members (id, username, display_name, email, role, status, salt, password_hash)
         VALUES (?, ?, ?, ?, 'SUPER_ADMIN', 'ACTIVE', ?, ?)`
      )
      .run(
        'usr_admin',
        'admin_fixture',
        'Admin Fixture',
        'sample.admin@example.com',
        adminSalt,
        adminHashOnAdminPepper
      );

    const hopCalls: Array<{
      url: string;
      hopHeader: string | null;
      hopProof: string | null;
      hasSignal: boolean;
      body: any;
    }> = [];
    let activeAdminEnv: Record<string, unknown> = adminEnv;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      const parsedBody = await req.clone().json().catch(() => null);
      hopCalls.push({
        url: req.url,
        hopHeader: req.headers.get('X-Internal-Auth-Hop'),
        hopProof: req.headers.get('X-Internal-Auth-Hop-Proof'),
        hasSignal: Boolean(init?.signal || req.signal),
        body: parsedBody,
      });
      const host = new URL(req.url).hostname.toLowerCase();
      if (host === 'admin-universal-mall.pages.dev') {
        return loginHandler(makeContext(activeAdminEnv as any, req));
      }
      if (host === 'universal-mall-shop.pages.dev') {
        return loginHandler(makeContext(shopEnv, req));
      }
      throw new Error(`Unexpected external fetch in test: ${req.url}`);
    }) as typeof fetch;

    // c1: Admin hashed with adminPepper logs into universal-mall-shop.pages.dev/en/admin -> delegates to admin-universal-mall
    const successLogsBefore = Number(
      (
        dbRaw
          .prepare("SELECT COUNT(*) AS n FROM security_logs WHERE action = 'MEMBER_LOGIN_SUCCESS' AND target_id = 'usr_admin'")
          .get() as any
      ).n
    );

    const resCrossAdminOk = await loginHandler(
      makeContext(
        shopEnv,
        new Request('https://universal-mall-shop.pages.dev/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.20' },
          body: JSON.stringify({
            identifier: 'admin_fixture',
            password: adminPass,
            isAdminLogin: true,
          }),
        })
      )
    );
    const jsonCrossAdminOk: any = await resCrossAdminOk.json();
    const shopSigCheck = await verifyToken(jsonCrossAdminOk.token, shopJwtSecret);
    const adminSigCheck = await verifyToken(jsonCrossAdminOk.token, adminJwtSecret);
    const adminDbRow = dbRaw
      .prepare('SELECT session_token FROM members WHERE id = ?')
      .get('usr_admin') as any;
    const successLogsAfter = Number(
      (
        dbRaw
          .prepare("SELECT COUNT(*) AS n FROM security_logs WHERE action = 'MEMBER_LOGIN_SUCCESS' AND target_id = 'usr_admin'")
          .get() as any
      ).n
    );

    check(
      '§3(c1) universal-mall-shop delegates ADMIN login to admin-universal-mall once with signed X-Internal-Auth-Hop-Proof',
      hopCalls.length === 1 &&
        hopCalls[0].url === 'https://admin-universal-mall.pages.dev/api/auth/login' &&
        hopCalls[0].hopHeader === '1' &&
        /^\d+\.[0-9a-f]{64}$/.test(String(hopCalls[0].hopProof || '')) &&
        hopCalls[0].hasSignal === true &&
        hopCalls[0].body?.isAdminLogin === true
    );
    check(
      '§3(c2) Delegated ADMIN login issues native JWT signed with universal-mall-shop JWT_SECRET (not peer secret)',
      resCrossAdminOk.status === 200 &&
        jsonCrossAdminOk.success === true &&
        jsonCrossAdminOk.user?.id === 'usr_admin' &&
        shopSigCheck.valid === true &&
        adminSigCheck.valid === false &&
        adminDbRow.session_token === jsonCrossAdminOk.token &&
        successLogsAfter - successLogsBefore === 1
    );

    // c2: Reverse direction (admin hashed with shopPepper logging into admin-universal-mall.pages.dev)
    hopCalls.length = 0;
    const shopAdminHash = await hashPasswordPBKDF2(adminPass, adminSalt, shopPepper);
    dbRaw
      .prepare(
        `INSERT INTO members (id, username, display_name, email, role, status, salt, password_hash)
         VALUES (?, ?, ?, ?, 'ADMIN', 'ACTIVE', ?, ?)`
      )
      .run(
        'usr_admin_reverse',
        'admin_reverse',
        'Admin Reverse',
        'sample.reverse@example.com',
        adminSalt,
        shopAdminHash
      );

    const resReverseOk = await loginHandler(
      makeContext(
        adminEnv,
        new Request('https://admin-universal-mall.pages.dev/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.21' },
          body: JSON.stringify({ identifier: 'admin_reverse', password: adminPass, isAdminLogin: true }),
        })
      )
    );
    const jsonReverseOk: any = await resReverseOk.json();
    const reverseAdminSig = await verifyToken(jsonReverseOk.token, adminJwtSecret);
    check(
      '§3(c3) admin-universal-mall delegates ADMIN login to universal-mall-shop and signs with admin JWT_SECRET',
      resReverseOk.status === 200 &&
        hopCalls.length === 1 &&
        hopCalls[0].url === 'https://universal-mall-shop.pages.dev/api/auth/login' &&
        hopCalls[0].hopHeader === '1' &&
        reverseAdminSig.valid === true
    );

    // c3: Wrong password on ADMIN hops ONCE (peer blocks recursion via X-Internal-Auth-Hop: 1) and logs/counts failure ONCE
    hopCalls.length = 0;
    const failedLogsBefore = Number(
      (
        dbRaw
          .prepare("SELECT COUNT(*) AS n FROM security_logs WHERE action = 'LOGIN_FAILED' AND target_id = 'usr_admin'")
          .get() as any
      ).n
    );

    const resWrongAdmin = await loginHandler(
      makeContext(
        shopEnv,
        new Request('https://universal-mall-shop.pages.dev/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.22' },
          body: JSON.stringify({
            identifier: 'admin_fixture',
            password: 'WrongPassword!999',
            isAdminLogin: true,
          }),
        })
      )
    );
    const failedLogsAfter = Number(
      (
        dbRaw
          .prepare("SELECT COUNT(*) AS n FROM security_logs WHERE action = 'LOGIN_FAILED' AND target_id = 'usr_admin'")
          .get() as any
      ).n
    );
    const rateRow22 = dbRaw
      .prepare("SELECT attempts FROM ip_rate_limits WHERE ip_address = '198.51.100.22' AND action_type = 'LOGIN'")
      .get() as any;

    check(
      '§3(c4) Wrong ADMIN password hops once, blocks peer recursion, and records exactly 1 LOGIN_FAILED & 1 attempt',
      resWrongAdmin.status === 401 &&
        hopCalls.length === 1 &&
        failedLogsAfter - failedLogsBefore === 1 &&
        Number(rateRow22?.attempts) === 1
    );

    // c4: Valid signed internal hop (X-Internal-Auth-Hop: 1 + X-Internal-Auth-Hop-Proof) never triggers fetch and writes 0 duplicate failure logs
    hopCalls.length = 0;
    const validSignedProof = await createInternalAuthHopProof(
      'usr_admin',
      adminHashOnAdminPepper,
      Date.now()
    );
    const resDirectHopFail = await loginHandler(
      makeContext(
        shopEnv,
        new Request('https://universal-mall-shop.pages.dev/api/auth/login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Internal-Auth-Hop': '1',
            'X-Internal-Auth-Hop-Proof': validSignedProof,
            'cf-connecting-ip': '198.51.100.22',
          },
          body: JSON.stringify({
            identifier: 'admin_fixture',
            password: 'WrongPassword!999',
            isAdminLogin: true,
          }),
        })
      )
    );
    const failedLogsAfterDirectHop = Number(
      (
        dbRaw
          .prepare("SELECT COUNT(*) AS n FROM security_logs WHERE action = 'LOGIN_FAILED' AND target_id = 'usr_admin'")
          .get() as any
      ).n
    );
    const rateRow22AfterDirectHop = dbRaw
      .prepare("SELECT attempts FROM ip_rate_limits WHERE ip_address = '198.51.100.22' AND action_type = 'LOGIN'")
      .get() as any;

    check(
      '§3(c5) Verified signed X-Internal-Auth-Hop: 1 blocks recursion (0 fetch calls) and writes 0 duplicate failure logs/attempts',
      resDirectHopFail.status === 401 &&
        hopCalls.length === 0 &&
        failedLogsAfterDirectHop === failedLogsAfter &&
        Number(rateRow22AfterDirectHop?.attempts) === 1
    );

    // c5: Non-admin buyer does NOT trigger peer hop on failed password
    hopCalls.length = 0;
    const resWrongBuyer = await loginHandler(
      makeContext(
        shopEnv,
        new Request('https://universal-mall-shop.pages.dev/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.23' },
          body: JSON.stringify({ identifier: 'pbkdf2_buyer', password: 'WrongBuyerPassword!' }),
        })
      )
    );
    check(
      '§3(c6) Non-admin MEMBER failure never triggers cross-origin peer hop (0 fetch calls)',
      resWrongBuyer.status === 401 && hopCalls.length === 0
    );

    // c7: Spoofed external X-Internal-Auth-Hop: 1 WITHOUT proof (or expired >30s proof) blocks recursion, enforces rate-limit & LOGIN_FAILED, and NEVER returns 200 even with valid password
    hopCalls.length = 0;
    const spoofLogsBefore = Number(
      (
        dbRaw
          .prepare("SELECT COUNT(*) AS n FROM security_logs WHERE action = 'LOGIN_FAILED' AND target_id = 'usr_admin'")
          .get() as any
      ).n
    );
    const resSpoofNoProof = await loginHandler(
      makeContext(
        adminEnv,
        new Request('https://admin-universal-mall.pages.dev/api/auth/login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Internal-Auth-Hop': '1',
            'cf-connecting-ip': '198.51.100.24',
          },
          body: JSON.stringify({
            identifier: 'admin_fixture',
            password: adminPass, // Even with the REAL admin password, spoofed hop MUST return 401!
            isAdminLogin: true,
          }),
        })
      )
    );
    const expiredProof = await createInternalAuthHopProof(
      'usr_admin',
      adminHashOnAdminPepper,
      Date.now() - 60_000
    );
    const resSpoofExpiredProof = await loginHandler(
      makeContext(
        shopEnv,
        new Request('https://universal-mall-shop.pages.dev/api/auth/login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Internal-Auth-Hop': '1',
            'X-Internal-Auth-Hop-Proof': expiredProof,
            'cf-connecting-ip': '198.51.100.24',
          },
          body: JSON.stringify({
            identifier: 'admin_fixture',
            password: 'WrongPassword!999',
            isAdminLogin: true,
          }),
        })
      )
    );
    const spoofLogsAfter = Number(
      (
        dbRaw
          .prepare("SELECT COUNT(*) AS n FROM security_logs WHERE action = 'LOGIN_FAILED' AND target_id = 'usr_admin'")
          .get() as any
      ).n
    );
    const spoofRateRow = dbRaw
      .prepare("SELECT attempts FROM ip_rate_limits WHERE ip_address = '198.51.100.24' AND action_type = 'LOGIN'")
      .get() as any;

    check(
      '§3(c7) Spoofed/expired X-Internal-Auth-Hop: 1 blocks recursion (0 fetch), never returns 200, and increments ip_rate_limits + LOGIN_FAILED',
      resSpoofNoProof.status === 401 &&
        resSpoofExpiredProof.status === 401 &&
        hopCalls.length === 0 &&
        spoofLogsAfter - spoofLogsBefore === 2 &&
        Number(spoofRateRow?.attempts) === 2
    );

    // c8: Peer ADMIN_TURNSTILE_ENABLED='true' skips redundant Turnstile ONLY on verified signed internal hop, while enforcing Turnstile on spoofed hop
    hopCalls.length = 0;
    activeAdminEnv = { ...adminEnv, ADMIN_TURNSTILE_ENABLED: 'true' };
    const resHopWithPeerTurnstile = await loginHandler(
      makeContext(
        shopEnv,
        new Request('https://universal-mall-shop.pages.dev/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.25' },
          body: JSON.stringify({
            identifier: 'admin_fixture',
            password: adminPass,
            isAdminLogin: true,
          }),
        })
      )
    );
    const resSpoofTurnstile = await loginHandler(
      makeContext(
        activeAdminEnv as any,
        new Request('https://admin-universal-mall.pages.dev/api/auth/login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Internal-Auth-Hop': '1',
            'cf-connecting-ip': '198.51.100.25',
          },
          body: JSON.stringify({
            identifier: 'admin_fixture',
            password: adminPass,
            isAdminLogin: true,
          }),
        })
      )
    );
    activeAdminEnv = adminEnv;

    check(
      '§3(c8) Verified internal hop bypasses redundant peer Turnstile (200), whereas spoofed hop hits Turnstile gate (503)',
      resHopWithPeerTurnstile.status === 200 &&
        hopCalls.length === 1 &&
        resSpoofTurnstile.status === 503
    );

    // =========================================================================
    // (d) §4 (B5): Static scan for zero inline styles & single /sync-bridge* CSP rule
    // =========================================================================
    const indexHtml = fs.readFileSync(path.join(repoRoot, 'index.html'), 'utf8');
    const syncBridgeHtml = fs.readFileSync(path.join(repoRoot, 'public', 'sync-bridge.html'), 'utf8');
    const crossOriginSyncSrc = fs.readFileSync(
      path.join(repoRoot, 'src', 'services', 'crossOriginSync.ts'),
      'utf8'
    );
    const indexCss = fs.readFileSync(path.join(repoRoot, 'src', 'index.css'), 'utf8');
    const headersTxt = fs.readFileSync(path.join(repoRoot, 'public', '_headers'), 'utf8');

    const hasInlineStyleAttr = (src: string) => /\bstyle\s*=/i.test(src);
    const hasDotStyleAccess = (src: string) => /\.style\b/.test(src);
    const hasStyleTag = (src: string) => /<style\b/i.test(src);

    check(
      '§4(d1) index.html has 0 style= attributes, 0 <style> tags, and 0 .style.* assignments',
      !hasInlineStyleAttr(indexHtml) && !hasDotStyleAccess(indexHtml) && !hasStyleTag(indexHtml)
    );
    check(
      '§4(d2) public/sync-bridge.html has 0 style= attributes, 0 <style> tags, and 0 .style.* assignments',
      !hasInlineStyleAttr(syncBridgeHtml) &&
        !hasDotStyleAccess(syncBridgeHtml) &&
        !hasStyleTag(syncBridgeHtml)
    );
    check(
      '§4(d3) src/services/crossOriginSync.ts has 0 style= / .style.* and uses hidden + className + aria-hidden',
      !hasInlineStyleAttr(crossOriginSyncSrc) &&
        !hasDotStyleAccess(crossOriginSyncSrc) &&
        crossOriginSyncSrc.includes('iframe.hidden = true;') &&
        crossOriginSyncSrc.includes("iframe.className = 'hidden w-0 h-0 border-0';") &&
        crossOriginSyncSrc.includes("iframe.setAttribute('aria-hidden', 'true');")
    );
    check(
      '§4(d4) src/index.css defines preloader-hide, #app-preloader-letters, and loader-delay-0..11 classes',
      indexCss.includes('#app-preloader.preloader-hide') &&
        indexCss.includes('#app-preloader-letters') &&
        Array.from({ length: 12 }, (_, idx) => `.loader-delay-${idx}`).every((cls) =>
          indexCss.includes(cls)
        )
    );

    const syncBridgePathHeaders = headersTxt
      .split(/\r?\n/)
      .map((line) => line.trimEnd())
      .filter((line) => /^\/sync-bridge/.test(line));
    const syncBridgeBlockMatch = headersTxt.match(
      /^\/sync-bridge\*\r?\n((?:[ \t]+.+\r?\n?)+)/m
    );
    const syncBridgeBlock = syncBridgeBlockMatch ? syncBridgeBlockMatch[1] : '';

    check(
      "§4(d5) public/_headers has a SINGLE /sync-bridge* rule with '! X-Frame-Options', '! Content-Security-Policy', and \"style-src 'self'\"",
      syncBridgePathHeaders.length === 1 &&
        syncBridgePathHeaders[0] === '/sync-bridge*' &&
        syncBridgeBlock.includes('! X-Frame-Options') &&
        syncBridgeBlock.includes('! Content-Security-Policy') &&
        syncBridgeBlock.includes("style-src 'self';") &&
        syncBridgeBlock.includes("default-src 'self';")
    );

    console.log(`\nALL ${passed} AUTH & CSP REGRESSION CHECKS PASSED.`);
  } finally {
    globalThis.fetch = originalFetch;
    dbRaw.close();
  }
}

runTests().catch((err) => {
  console.error('TEST SUITE FAILED:', err);
  process.exit(1);
});
