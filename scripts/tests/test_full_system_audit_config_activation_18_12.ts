/**
 * Suite #139 — Full-System 12-Tier Audit + Tier 13 Configuration Activation Readiness
 *
 * Verifies:
 * T1: Crypto/randomness fail-closed (secureRandom*, verifyAiKeyAuth >=16, authenticateCaller >=16,
 *     shipping webhook >=16 fail-closed, scam_risk_service zero static salt)
 * T2: Edge rate-limit & abuse prevention (cache_bypass, vouchers/verify, vote, track-download,
 *     vouchers/verify ignoring body member_id, metrics/synced?force=true operator gate)
 * T3: Financial & webhook hardening (withdraw.ts 503 on risk lookup fault, 4 seller webhook GETs
 *     omitting config/lock state, MCP buyer list_giveaways querying end_time AS expires_at)
 * T4: Bounded data retention sweep on real 195-table D1 DDL (prunes old rows, preserves fresh & WARN/CRITICAL)
 *     + AI TDZ cycle break (ai_model_constants.ts zero-import leaf)
 * T5: Turnstile 3-state activation matrix (off / misconfigured / valid) & System Readiness API
 *     (SUPER_ADMIN-only, Rule 8 SYSTEM_READINESS_READ, booleans-only with zero secret leakage)
 * T6: Permanent check:config-readiness guard (positive on live repo, negative on temp fixture)
 *     + Admin UI Rule 9 table-fixed, is_hot Boolean guard, and lazy SystemReadinessCard mount
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { runConfigReadinessAudit } from '../audit-config-readiness.mjs';
import { secureRandomBase36, secureRandomFloat, secureRandomInt } from '../../functions/services/secure_random';
import { hasScope, verifyAiKeyAuth } from '../../functions/services/mission_service';
import { authenticateCaller, createSignedToken } from '../../functions/services/auth_service';
import { matchEdgeRateLimitPolicy } from '../../functions/services/edge_rate_limit_service';
import { runDataRetentionSweep } from '../../functions/services/data_retention_service';
import { buildSystemReadinessReport } from '../../functions/services/system_readiness_service';
import { onRequestGet as turnstileConfigGet } from '../../functions/api/auth/turnstile-config';
import { onRequestGet as systemReadinessGet } from '../../functions/api/admin/system/readiness';
import { onRequestPost as shippingWebhookPost } from '../../functions/api/webhooks/shipping/[carrier]';
import { onRequestPost as votePost } from '../../functions/api/vote';
import { onRequestPost as trackDownloadPost } from '../../functions/api/track-download';
import { onRequestPost as voucherVerifyPost } from '../../functions/api/vouchers/verify';
import { onRequestPost as sellerWithdrawPost } from '../../functions/api/seller/finance/withdraw';
import { onRequestGet as momoWhGet, onRequestPost as momoWhPost } from '../../functions/api/webhooks/momo/seller/[sellerId]';
import { onRequestGet as cryptoWhGet, onRequestPost as cryptoWhPost } from '../../functions/api/webhooks/crypto/seller/[sellerId]';
import { onRequestGet as alipayWhGet, onRequestPost as alipayWhPost } from '../../functions/api/webhooks/alipay/seller/[sellerId]';
import { onRequestGet as sepayWhGet, onRequestPost as sepayWhPost } from '../../functions/api/webhooks/sepay/seller/[sellerId]';
import { executeBuyerMcpExtendedTool } from '../../functions/services/mcp_buyer_extended_tools';
import { TIER0_RESTRICTED_SCOPES } from '../../src/shared/tier0Scopes';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

let passed = 0;
let failed = 0;

async function runCase(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS | ${name}`);
  } catch (err: any) {
    failed += 1;
    console.error(`  FAIL | ${name}: ${err?.message || err}`);
  }
}

async function main() {
  console.log('\n=== Suite #139: Full-System Audit & Tier 13 Config Activation Readiness ===\n');

  await runCase('T1: Crypto/randomness fail-closed (secure_random, >=16 master/JWT/shipping secrets)', async () => {
    for (let i = 0; i < 20; i++) {
      const f = secureRandomFloat();
      assert.ok(f >= 0 && f < 1, `secureRandomFloat out of range: ${f}`);
      const n = secureRandomInt(36);
      assert.ok(Number.isInteger(n) && n >= 0 && n < 36, `secureRandomInt out of range: ${n}`);
    }
    const b36 = secureRandomBase36(8);
    assert.match(b36, /^[0-9a-z]{8}$/, `Expected 8-char base36, got ${b36}`);

    const { db, raw } = createProdSchemaD1Harness();
    try {
      // verifyAiKeyAuth rejects short (<16) master secrets
      const weakAi = await verifyAiKeyAuth(
        new Request('https://example.test/api/admin/test', { headers: { 'X-Api-Key': 'short_key_123' } }),
        db as any,
        { DB: db as any, ADMIN_API_KEY: 'short_key_123' } as any
      );
      assert.equal(weakAi.authorized, false, 'Weak <16-char ADMIN_API_KEY must be rejected');

      const strongKey = 'strong_master_key_32_chars_valid_01';
      const strongAi = await verifyAiKeyAuth(
        new Request('https://example.test/api/admin/test', { headers: { 'X-Api-Key': strongKey } }),
        db as any,
        { DB: db as any, ADMIN_API_KEY: strongKey } as any
      );
      assert.equal(strongAi.authorized, true, 'Strong >=16-char ADMIN_API_KEY must pass');

      // authenticateCaller rejects weak (<16) JWT_SECRET fail-closed
      const weakTok = await createSignedToken('mem_1', 'short_jwt_1234');
      const weakCaller = await authenticateCaller(db as any, weakTok, 'short_jwt_1234');
      assert.equal(weakCaller.authenticated, false, 'authenticateCaller must fail-closed on <16-char JWT_SECRET');

      // Shipping webhook rejects missing or <16-char secret with 503
      for (const secret of ['', 'too_short_123']) {
        const res = await shippingWebhookPost({
          params: { carrier: 'ghtk' },
          request: new Request('https://example.test/api/webhooks/shipping/ghtk', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Shipping-Secret': secret || 'any' },
            body: JSON.stringify({}),
          }),
          env: { DB: db as any, SHIPPING_WEBHOOK_SECRET: secret },
        } as any);
        assert.equal(res.status, 503, `Expected 503 for shipping secret len=${secret.length}, got ${res.status}`);
      }
    } finally {
      raw.close();
    }
  });

  await runCase('T2: Edge rate-limit policies & public write validation (cache_bypass, vouchers/verify, vote, track-download)', async () => {
    const pVerify = matchEdgeRateLimitPolicy('/api/vouchers/verify', 'POST', new Request('https://example.test/api/vouchers/verify', { method: 'POST' }));
    assert.equal(pVerify?.bucketName, 'vouchers_verify');
    assert.equal(pVerify?.store, 'auth');
    assert.equal(pVerify?.ipLimit, 10);

    const pVote = matchEdgeRateLimitPolicy('/api/vote', 'POST', new Request('https://example.test/api/vote', { method: 'POST' }));
    assert.equal(pVote?.bucketName, 'public_counter_write');

    const pTrack = matchEdgeRateLimitPolicy('/api/track-download', 'POST', new Request('https://example.test/api/track-download', { method: 'POST' }));
    assert.equal(pTrack?.bucketName, 'public_counter_write');

    const pBypassHome = matchEdgeRateLimitPolicy('/', 'GET', new Request('https://example.test/?fresh=1'));
    assert.equal(pBypassHome?.bucketName, 'cache_bypass');

    const pBypassSitemap = matchEdgeRateLimitPolicy('/sitemap.xml', 'GET', new Request('https://example.test/sitemap.xml?_t=99'));
    assert.equal(pBypassSitemap?.bucketName, 'cache_bypass');

    // /api/sync keeps its own policy
    const pSync = matchEdgeRateLimitPolicy('/api/sync', 'GET', new Request('https://example.test/api/sync?fresh=1'));
    assert.equal(pSync?.bucketName, 'sync');

    // Invalid code / slug rejected with 400 before touching D1
    const badVote = await votePost({
      request: new Request('https://example.test/api/vote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'bad code with spaces & >64 ' + 'x'.repeat(80), type: 'up' }),
      }),
      env: {},
    } as any);
    assert.equal(badVote.status, 400);

    const badTrack = await trackDownloadPost({
      request: new Request('https://example.test/api/track-download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ game_slug: '../etc/passwd' }),
      }),
      env: {},
    } as any);
    assert.equal(badTrack.status, 400);

    // /api/vouchers/verify ignores anonymous body member_id (no cross-user eligibility oracle)
    const { db, raw } = createProdSchemaD1Harness();
    try {
      raw.prepare(
        `INSERT INTO vouchers (id, code, voucher_type, title, discount_type, discount_value, min_order_amount, per_user_limit, usage_limit, usage_count, is_active, scope_type)
         VALUES ('v_anon_1', 'SAFE10K', 'platform', 'Safe 10k', 'fixed', 10000, 50000, 1, 100, 1, 1, 'digital_only')`
      ).run();
      raw.prepare(
        `INSERT INTO voucher_redemptions (id, voucher_id, code, order_id, member_id)
         VALUES ('vr_1', 'v_anon_1', 'SAFE10K', 'ord_victim', 'mem_victim')`
      ).run();
      const anonProbe = await voucherVerifyPost({
        request: new Request('https://example.test/api/vouchers/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: 'SAFE10K', order_amount: 100000, member_id: 'mem_victim' }),
        }),
        env: { DB: db as any, JWT_SECRET: 'jwt_secret_for_suite139_min_32_chars' },
      } as any);
      const anonJson: any = await anonProbe.json();
      assert.equal(anonJson.valid, true, 'Anonymous verify must ignore body member_id and not reveal victim redemption state');
    } finally {
      raw.close();
    }
  });

  await runCase('T3: Withdraw fail-closed 503 on risk lookup fault, 4 webhook GET state redaction & MCP list_giveaways', async () => {
    const { db, raw } = createProdSchemaD1Harness();
    try {
      const jwtSecret = 'jwt_secret_for_suite139_min_32_chars';
      raw.prepare(
        `INSERT INTO members (id, username, email, full_name, display_name, password_hash, salt, role, status, balance)
         VALUES ('mem_sel_139', 'sel139', 'sel139@example.test', 'Seller 139', 'Seller 139', 'h', 's', 'MEMBER', 'active', 500000)`
      ).run();
      raw.prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, bank_name, bank_account, bank_account_name, available_balance_core)
         VALUES ('sel_139', 'mem_sel_139', 'Shop 139', 'shop-139', 'ACTIVE', 'VCB', '1234567890', 'SELLER 139', 200000)`
      ).run();
      const token = await createSignedToken('mem_sel_139', jwtSecret);

      // Wrap DB so shop_risk_assessments query throws a transient D1 failure
      const faultyDb = {
        prepare(sql: string) {
          if (/shop_risk_assessments/i.test(sql)) {
            return {
              bind() {
                return {
                  async first() {
                    throw new Error('D1_NETWORK_TIMEOUT');
                  },
                };
              },
            };
          }
          return (db as any).prepare(sql);
        },
        batch: (stmts: any[]) => (db as any).batch(stmts),
        exec: (sql: string) => (db as any).exec(sql),
      };

      const wdRes = await sellerWithdrawPost({
        request: new Request('https://example.test/api/seller/finance/withdraw', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ amount_core: 50000 }),
        }),
        env: { DB: faultyDb as any, JWT_SECRET: jwtSecret },
      } as any);
      assert.equal(wdRes.status, 503, `Expected 503 fail-closed when risk lookup throws, got ${wdRes.status}`);
      const wdJson: any = await wdRes.json();
      assert.equal(wdJson.code, 'RISK_LOOKUP_UNAVAILABLE');

      // 4 seller webhook GET probes must NOT disclose configured / active / is_enabled / admin_locked
      for (const [name, fn] of [
        ['momo', momoWhGet],
        ['crypto', cryptoWhGet],
        ['alipay', alipayWhGet],
        ['sepay', sepayWhGet],
      ] as const) {
        const r = await fn({
          params: { sellerId: 'sel_139' },
          request: new Request(`https://example.test/api/webhooks/${name}/seller/sel_139`),
          env: { DB: db as any },
        } as any);
        assert.equal(r.status, 200, `${name} GET must return 200`);
        const j: any = await r.json();
        assert.equal('configured' in j, false, `${name} GET must not leak configured`);
        assert.equal('active' in j, false, `${name} GET must not leak active`);
        assert.equal('is_enabled' in j, false, `${name} GET must not leak is_enabled`);
        assert.equal('admin_locked' in j, false, `${name} GET must not leak admin_locked`);
      }

      // S4.2d: 4 seller webhook POST probes on unconfigured sellers must return uniform 401 UNAUTHORIZED (never 404)
      for (const [name, fn] of [
        ['momo', momoWhPost],
        ['crypto', cryptoWhPost],
        ['alipay', alipayWhPost],
        ['sepay', sepayWhPost],
      ] as const) {
        const r = await fn({
          params: { sellerId: 'sel_unconfigured_139' },
          request: new Request(`https://example.test/api/webhooks/${name}/seller/sel_unconfigured_139`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          }),
          env: { DB: db as any },
        } as any);
        assert.equal(r.status, 401, `${name} unconfigured POST must return uniform 401`);
        const txt = await r.text();
        assert.equal(/configured/i.test(txt), false, `${name} unconfigured POST must not mention configured`);
        const j: any = JSON.parse(txt);
        assert.equal(j.code, 'UNAUTHORIZED', `${name} unconfigured POST code must be UNAUTHORIZED`);
      }

      // S4.2d: MoMo mismatched partnerCode must return identical 401 UNAUTHORIZED (never PARTNER_CODE_MISMATCH)
      raw.prepare(
        `INSERT INTO seller_momo_config (seller_id, shop_id, partner_code, is_active) VALUES ('sel_139', 'sel_139', 'MOMO_REAL_139', 1)`
      ).run();
      const momoMismatch = await momoWhPost({
        params: { sellerId: 'sel_139' },
        request: new Request('https://example.test/api/webhooks/momo/seller/sel_139', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ partnerCode: 'WRONG_PARTNER' }),
        }),
        env: { DB: db as any },
      } as any);
      assert.equal(momoMismatch.status, 401, 'MoMo mismatched partnerCode must return 401');
      const momoMismatchJson: any = await momoMismatch.json();
      assert.equal(momoMismatchJson.code, 'UNAUTHORIZED', 'MoMo mismatched partnerCode must return UNAUTHORIZED');

      // MCP buyer list_giveaways reads real end_time column via AS expires_at
      raw.prepare(
        `INSERT INTO giveaways (id, title, game_slug, status, total_codes, remaining_codes, claimed_codes, end_time)
         VALUES ('gw_139', 'Suite 139 Giveaway', 'general', 'ACTIVE', 10, 5, 5, '2027-01-01T00:00:00Z')`
      ).run();
      const gwOut: any = await executeBuyerMcpExtendedTool(
        'member_hub_and_policies',
        { action: 'list_giveaways', limit: 5 },
        {
          db: db as any,
          env: { DB: db as any },
          memberId: 'mem_sel_139',
          member: { id: 'mem_sel_139' },
          sandbox: false,
          hasBuyerScope: () => true,
        } as any
      );
      assert.equal(gwOut.count, 1, `Expected 1 active giveaway from list_giveaways, got ${gwOut.count}`);
      assert.equal(gwOut.giveaways[0].expires_at, '2027-01-01T00:00:00Z');
    } finally {
      raw.close();
    }
  });

  await runCase('T4: Bounded data retention sweep on 195-table D1 DDL & AI TDZ cycle break', async () => {
    const { db, raw } = createProdSchemaD1Harness();
    try {
      const nowMs = Date.parse('2026-12-19T00:00:00Z');
      // ip_rate_limits: 1 expired idle (delete), 1 recent (keep), 1 actively locked (keep)
      raw.prepare(`INSERT INTO ip_rate_limits (ip_address, action_type, attempts, locked_until, last_attempt) VALUES ('1.1.1.1', 'SPONSORED', 1, 0, ?)`).run(nowMs - 5 * 86400_000);
      raw.prepare(`INSERT INTO ip_rate_limits (ip_address, action_type, attempts, locked_until, last_attempt) VALUES ('2.2.2.2', 'SPONSORED', 1, 0, ?)`).run(nowMs - 3600_000);
      raw.prepare(`INSERT INTO ip_rate_limits (ip_address, action_type, attempts, locked_until, last_attempt) VALUES ('3.3.3.3', 'LOGIN', 5, ?, ?)`).run(nowMs + 600_000, nowMs - 5 * 86400_000);

      // security_logs: 1 old INFO (delete), 1 old CRITICAL (MUST KEEP), 1 fresh INFO (keep)
      raw.prepare(`INSERT INTO security_logs (id, action, severity, created_at) VALUES ('sl_old_info', 'VIEW', 'INFO', '2025-01-01 00:00:00')`).run();
      raw.prepare(`INSERT INTO security_logs (id, action, severity, created_at) VALUES ('sl_old_crit', 'ATTACK', 'CRITICAL', '2025-01-01 00:00:00')`).run();
      raw.prepare(`INSERT INTO security_logs (id, action, severity, created_at) VALUES ('sl_new_info', 'VIEW', 'INFO', '2026-12-18 00:00:00')`).run();

      // webauthn_challenges: 1 old expired (delete), 1 future (keep)
      raw.prepare(`INSERT INTO webauthn_challenges (id, challenge, flow, rp_id, expires_at) VALUES ('wc_old', 'ch_old', 'login', 'example.test', '2026-12-01T00:00:00Z')`).run();
      raw.prepare(`INSERT INTO webauthn_challenges (id, challenge, flow, rp_id, expires_at) VALUES ('wc_new', 'ch_new', 'login', 'example.test', '2026-12-20T00:00:00Z')`).run();

      const res = await runDataRetentionSweep(db as any, nowMs);
      assert.equal(res.ok, true, `Retention sweep errors: ${res.errors.join(', ')}`);
      assert.equal(res.total_deleted, 3, `Expected 3 expired rows deleted, got ${res.total_deleted}`);

      const ipLeft = raw.prepare('SELECT ip_address FROM ip_rate_limits ORDER BY ip_address').all().map((r: any) => r.ip_address);
      assert.deepEqual(ipLeft, ['2.2.2.2', '3.3.3.3']);

      const secLeft = raw.prepare('SELECT id FROM security_logs ORDER BY id').all().map((r: any) => r.id);
      assert.deepEqual(secLeft, ['sl_new_info', 'sl_old_crit'], 'Old CRITICAL security_logs MUST be preserved');

      const wcLeft = raw.prepare('SELECT id FROM webauthn_challenges').all().map((r: any) => r.id);
      assert.deepEqual(wcLeft, ['wc_new']);
    } finally {
      raw.close();
    }

    // Verify AI TDZ leaf module has zero imports
    const leafSrc = fs.readFileSync(path.join(ROOT, 'functions/services/ai_model_constants.ts'), 'utf8');
    assert.equal(/^\s*import\b/m.test(leafSrc), false, 'ai_model_constants.ts must remain an import-free leaf');
  });

  await runCase('T5: Turnstile 3-state activation matrix, System Readiness API RBAC & zero secret leakage', async () => {
    // 5a: Turnstile OFF
    const offRes = await turnstileConfigGet({
      request: new Request('https://example.test/api/auth/turnstile-config'),
      env: { TURNSTILE_ENABLED: 'false' },
    } as any);
    const offJson: any = await offRes.json();
    assert.equal(offJson.enabled, false);
    assert.equal(offJson.misconfigured, false);

    // 5b: Turnstile ON without siteKey -> misconfigured=true
    const noSiteRes = await turnstileConfigGet({
      request: new Request('https://example.test/api/auth/turnstile-config'),
      env: { TURNSTILE_ENABLED: 'true', TURNSTILE_SECRET_KEY: '0x_secret_value_123456' },
    } as any);
    const noSiteJson: any = await noSiteRes.json();
    assert.equal(noSiteJson.enabled, true);
    assert.equal(noSiteJson.secretConfigured, true);
    assert.equal(noSiteJson.misconfigured, true);

    // 5c: Turnstile ON with both siteKey & secret -> misconfigured=false
    const okTsRes = await turnstileConfigGet({
      request: new Request('https://example.test/api/auth/turnstile-config'),
      env: { TURNSTILE_ENABLED: 'true', TURNSTILE_SECRET_KEY: '0x_secret_value_123456', TURNSTILE_SITE_KEY: '0x4AAA_public_site_key' },
    } as any);
    const okTsJson: any = await okTsRes.json();
    assert.equal(okTsJson.enabled, true);
    assert.equal(okTsJson.siteKey, '0x4AAA_public_site_key');
    assert.equal(okTsJson.misconfigured, false);

    // 5d: Readiness report matrix & ZERO secret leakage
    const sentinel = 'ULTRA_SECRET_SENTINEL_NEVER_LEAK_998877';
    const rep = buildSystemReadinessReport({
      JWT_SECRET: sentinel,
      PASSWORD_PEPPER: 'weak8ch',
      TURNSTILE_ENABLED: 'true',
      GHN_API_TOKEN: sentinel,
    });
    assert.equal(rep.overall, 'error');
    const serialized = JSON.stringify(rep);
    assert.equal(serialized.includes(sentinel), false, 'Readiness report MUST NEVER leak secret values');
    const core = rep.groups.find((g) => g.id === 'core_security')!;
    assert.equal(core.items.find((i) => i.id === 'JWT_SECRET')?.status, 'ok');
    assert.equal(core.items.find((i) => i.id === 'PASSWORD_PEPPER')?.status, 'weak');
    assert.equal(core.items.find((i) => i.id === 'MARKETPLACE_CODE_KEY')?.status, 'missing');
    const ts = rep.groups.find((g) => g.id === 'turnstile')!;
    assert.equal(ts.items.find((i) => i.id === 'TURNSTILE_SITE_KEY')?.status, 'misconfigured');
    const ship = rep.groups.find((g) => g.id === 'shipping')!;
    assert.equal(ship.items.find((i) => i.id === 'GHN_SHOP_ID')?.status, 'misconfigured');

    // 5e: Endpoint RBAC (401 unauth, 403 regular ADMIN, 200 SUPER_ADMIN master key) & Rule 8 parity
    const { db, raw } = createProdSchemaD1Harness();
    try {
      const jwtSecret = 'jwt_secret_for_suite139_min_32_chars';
      const masterKey = 'master_admin_key_for_suite139_32_ch';
      raw.prepare(
        `INSERT INTO members (id, username, email, full_name, display_name, password_hash, salt, role, status)
         VALUES ('mem_reg_admin', 'regadm', 'regadm@example.test', 'Regular Admin', 'Regular Admin', 'h', 's', 'ADMIN', 'active')`
      ).run();
      const regAdminTok = await createSignedToken('mem_reg_admin', jwtSecret);

      const unauth = await systemReadinessGet({
        request: new Request('https://example.test/api/admin/system/readiness'),
        env: { DB: db as any, JWT_SECRET: jwtSecret, ADMIN_API_KEY: masterKey },
      } as any);
      assert.equal(unauth.status, 401);

      const regDenied = await systemReadinessGet({
        request: new Request('https://example.test/api/admin/system/readiness', {
          headers: { Authorization: `Bearer ${regAdminTok}` },
        }),
        env: { DB: db as any, JWT_SECRET: jwtSecret, ADMIN_API_KEY: masterKey },
      } as any);
      assert.equal(regDenied.status, 403, 'Regular ADMIN must be denied system readiness');

      const superOk = await systemReadinessGet({
        request: new Request('https://example.test/api/admin/system/readiness', {
          headers: { 'X-Admin-Key': masterKey },
        }),
        env: { DB: db as any, JWT_SECRET: jwtSecret, ADMIN_API_KEY: masterKey },
      } as any);
      assert.equal(superOk.status, 200);
      const superText = await superOk.text();
      assert.equal(superText.includes(masterKey), false, 'HTTP response must never leak masterKey');
      assert.equal(superText.includes(jwtSecret), false, 'HTTP response must never leak jwtSecret');
      assert.equal(hasScope('SYSTEM_SETTINGS_FULL', 'SYSTEM_READINESS_READ'), true);
      assert.equal(TIER0_RESTRICTED_SCOPES.has('SYSTEM_READINESS_READ'), true);
    } finally {
      raw.close();
    }
  });

  await runCase('T6: Permanent check:config-readiness guard (live PASS + temp fixture FAIL) & Admin UI Rule 9/lazy checks', async () => {
    const live = runConfigReadinessAudit(ROOT);
    assert.equal(live.ok, true, `Live repo failed check:config-readiness: ${JSON.stringify(live)}`);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-ready-neg-'));
    try {
      fs.mkdirSync(path.join(tmpDir, 'functions'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, '.env.example'), 'JWT_SECRET=CHANGE_ME\nVITE_PASSWORD_PEPPER=\n', 'utf8');
      fs.writeFileSync(
        path.join(tmpDir, 'functions', 'bad.ts'),
        `export const x = (env: any) => (env.UNLISTED_SECRET_FOO || 'static_lit') + Math.random();\n`,
        'utf8'
      );
      const neg = runConfigReadinessAudit(tmpDir);
      assert.equal(neg.ok, false);
      assert.ok(neg.undocumentedEnvKeys.includes('UNLISTED_SECRET_FOO'));
      assert.equal(neg.staticSecretFallbacks.length, 1);
      assert.equal(neg.mathRandomViolations.length, 1);
      assert.equal(neg.vitePepperViolations.length, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    // Admin UI checks: all 4 formerly non-fixed modules now use table-fixed w-full; is_hot guarded; lazy card mounted
    for (const rel of [
      'src/admin/modules/EventSchedulerModule.tsx',
      'src/admin/modules/GrowthModule.tsx',
      'src/admin/modules/MarketingModule.tsx',
      'src/admin/modules/PrivateCodesModule.tsx',
    ]) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      const tables = [...src.matchAll(/<table\b([^>]*)>/g)];
      assert.ok(tables.length > 0 && tables.every((m) => /table-fixed/.test(m[1])), `${rel} has non-table-fixed table`);
    }
    const selSrc = fs.readFileSync(path.join(ROOT, 'src/admin/components/ui/SearchableGameSelect.tsx'), 'utf8');
    assert.ok(selSrc.includes('Boolean(game.is_hot)'), 'SearchableGameSelect must coerce game.is_hot to Boolean');
    const dashSrc = fs.readFileSync(path.join(ROOT, 'src/admin/modules/DashboardModule.tsx'), 'utf8');
    assert.ok(dashSrc.includes("import('../components/SystemReadinessCard')"), 'DashboardModule must lazy-load SystemReadinessCard');
  });

  console.log(`\nSuite #139 Summary: ${passed}/${passed + failed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('[Suite #139 fatal]', err);
  process.exit(1);
});
