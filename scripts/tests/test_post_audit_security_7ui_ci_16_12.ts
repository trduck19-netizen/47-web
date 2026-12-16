/**
 * Suite #105 — Post-Sprint Security Hardening, Legacy Dashboard Cleanup, 7 UI Fixes & CDP Glyph Guard (16/12/2026)
 *
 * Covers:
 * 1. SePay Platform SaaS D1 Kill Switch Edge RAM constant-time verification (0 D1 reads/writes & 0 KV reads on missing/wrong secret).
 * 2. X402_DIRECT hardening: atomic tx_hash replay lock (including case-normalized duplicate + UNIQUE index),
 *    strict eth_chainId & request network/chain_id check, owning seller wallet & payee check, amount >= required,
 *    plus wrangler.toml Rule 15 audit (0 new paid bindings hard-enabled).
 * 3. Admin Dashboard legacy cleanup (4 commerce KPIs, full-width chart, collapsed <details> legacy archive drawer, 6-lang keys).
 * 4. 7 UI Fixes (UI-1..UI-7): Thai/Lao font stack + Latin companion labels, 0ms Header lang badge sync on /vi/,
 *    Toast vs QuickChat spacing >= 12-16px preserving Suite #56 invariants, 0 Dingbat/tofu glyphs on Storefront & Admin,
 *    ProductDetailModal non-truncating CTAs across 6 langs, MultiLineAnalyticsChart legend spacing.
 * 5. Upgraded verify-visual-cdp.mjs glyph scanner verified in real Headless Chrome CDP + hard repo size/tab invariants.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import workerEntry from '../../functions/_worker';
import {
  D1_GUARD_STATE_KEY,
  evaluatePlatformSaasWebhookEdgeAuth,
  invalidateKillSwitchIsolateCache,
  isKillSwitchExemptRequest,
  isKillSwitchExemptWebhookRoute,
} from '../../functions/services/d1_billing_guard_service';
import { createSignedToken } from '../../functions/services/auth_service';
import { encryptCode } from '../../functions/services/marketplace_service';
import {
  X402_NETWORK_SPECS,
  usdCentsToTokenRawUnits,
  verifyAndSettleX402DirectPayment,
} from '../../functions/services/seller_crypto_service';
import { onRequestPost as x402VerifyPost } from '../../functions/api/seller-orders/multi/[id]/x402-verify';
import { ALL_SELLER_TABS } from '../../src/components/seller/sellerPortalTheme';
import { auditPageGlyphsAndDuplicateSvgs, launchCdpBrowser } from '../verify-visual-cdp.mjs';

const ROOT = process.cwd();
const JWT_SECRET = 'suite105_jwt_secret_0123456789abcdef';
const CODE_KEY = 'suite105_marketplace_code_key_0123456789abcdef';
const SAAS_SECRET = 'sepay_platform_saas_secret_0123456789';
const SELLER_WALLET = '0x1111111111111111111111111111111111111111';
const OTHER_WALLET = '0x2222222222222222222222222222222222222222';
const BASE_USDC_CONTRACT = X402_NETWORK_SPECS.BASE_USDC.tokenContract;
const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

function readRepo(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function padAddressTopic(addr: string): string {
  return '0x' + addr.toLowerCase().replace(/^0x/, '').padStart(64, '0');
}

function toHexUnits(units: bigint): string {
  return '0x' + units.toString(16).padStart(64, '0');
}

function makeCtx(): ExecutionContext {
  return {
    waitUntil: () => {},
    passThroughOnException: () => {},
  } as unknown as ExecutionContext;
}

class SpyKVNamespace {
  private map = new Map<string, string>();
  public getCalls = 0;
  async get(key: string): Promise<string | null> {
    this.getCalls += 1;
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  async put(key: string, value: string): Promise<void> {
    this.map.set(key, String(value));
  }
  async delete(key: string): Promise<void> {
    this.map.delete(key);
  }
}

function makeSpyDb(realDb: any) {
  const sqlLog: string[] = [];
  const spy = new Proxy(realDb, {
    get(target, prop) {
      if (prop === 'prepare') {
        return (sql: string) => {
          sqlLog.push(sql);
          return target.prepare(sql);
        };
      }
      const val = target[prop];
      return typeof val === 'function' ? val.bind(target) : val;
    },
  });
  return { spy, sqlLog };
}

async function run() {
  let passed = 0;
  const step = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`  ✅ ${name}`);
  };

  console.log('🧪 [Suite #105] Post-Sprint Security, Legacy Dashboard Cleanup, 7 UI Fixes & CDP Glyph Guard');

  // 1. SePay Platform SaaS Edge RAM Auth (0 D1 read/write & 0 KV read on missing/invalid secret)
  await step('1. POST /api/webhooks/sepay/platform-saas enforces constant-time Edge RAM secret with 0 D1 & 0 KV reads on failure', async () => {
    const urlStr = 'https://universal-mall-shop.pages.dev/api/webhooks/sepay/platform-saas';
    const url = new URL(urlStr);

    // Helper checks: non-empty header MUST NOT bypass without matching env secret
    const fakeHeaders = new Headers({
      'Content-Type': 'application/json',
      Authorization: 'Apikey spoofed_non_empty_header_value_1234',
    });
    assert.equal(evaluatePlatformSaasWebhookEdgeAuth(fakeHeaders, {}).ok, false);
    assert.equal(isKillSwitchExemptWebhookRoute('/api/webhooks/sepay/platform-saas', 'POST', fakeHeaders, url, {}), false);
    assert.equal(
      isKillSwitchExemptWebhookRoute('/api/webhooks/sepay/platform-saas', 'POST', fakeHeaders, url, {
        SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET: SAAS_SECRET,
      }),
      false
    );
    const validHeaders = new Headers({
      'Content-Type': 'application/json',
      Authorization: `Apikey ${SAAS_SECRET}`,
    });
    assert.equal(
      isKillSwitchExemptRequest(url, 'POST', validHeaders, {
        SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET: SAAS_SECRET,
      }),
      true
    );

    const harness = createProdSchemaD1Harness();
    try {
      const kv = new SpyKVNamespace();
      invalidateKillSwitchIsolateCache();
      await kv.put(
        D1_GUARD_STATE_KEY,
        JSON.stringify({
          active: true,
          mode: 'AUTO',
          reason: 'THRESHOLD_EXCEEDED',
          rows_read: 22_000_000_000,
          rows_written: 0,
          warn_rows_read: 5_000_000_000,
          trip_rows_read: 20_000_000_000,
          billing_period_start: '2026-12-01',
          checked_at: '2026-12-16T00:00:00.000Z',
        })
      );
      const { spy, sqlLog } = makeSpyDb(harness.db);

      // 1a. Missing env secret -> 503 immediately at Edge with 0 D1 prepares & 0 KV reads
      const kvBeforeMissing = kv.getCalls;
      const resMissing = await workerEntry.fetch(
        new Request(urlStr, {
          method: 'POST',
          headers: fakeHeaders,
          body: JSON.stringify({ transferType: 'in', transferAmount: 199000, content: 'SAASPRO123456' }),
        }),
        { DB: spy, D1_GUARD_KV: kv as any, ASSETS: { fetch: async () => new Response('ok') } } as any,
        makeCtx()
      );
      assert.equal(resMissing.status, 503);
      assert.equal(resMissing.headers.get('X-Edge-Auth-Rejected'), '1');
      assert.equal(sqlLog.length, 0, 'Missing secret must trigger 0 D1 prepares');
      assert.equal(kv.getCalls, kvBeforeMissing, 'Missing secret must trigger 0 KV reads');

      // 1b. Configured secret + wrong/spoofed header -> 401 immediately at Edge with 0 D1 prepares & 0 KV reads
      for (const badHeaders of [
        new Headers({ 'Content-Type': 'application/json' }),
        new Headers({ 'Content-Type': 'application/json', Authorization: 'Bearer wrong_secret_value_0000' }),
        new Headers({ 'Content-Type': 'application/json', 'x-webhook-secret': SAAS_SECRET }), // unsupported header name
        new Headers({ 'Content-Type': 'application/json', 'x-sepay-key': `${SAAS_SECRET}_tampered` }),
      ]) {
        const kvBeforeBad = kv.getCalls;
        const sqlBeforeBad = sqlLog.length;
        const resBad = await workerEntry.fetch(
          new Request(urlStr, {
            method: 'POST',
            headers: badHeaders,
            body: JSON.stringify({ transferType: 'in', transferAmount: 199000, content: 'SAASPRO123456' }),
          }),
          {
            DB: spy,
            D1_GUARD_KV: kv as any,
            SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET: SAAS_SECRET,
            ASSETS: { fetch: async () => new Response('ok') },
          } as any,
          makeCtx()
        );
        assert.equal(resBad.status, 401, 'Wrong/missing secret must fail closed with 401 at Edge');
        assert.equal(resBad.headers.get('X-Edge-Auth-Rejected'), '1');
        assert.equal(sqlLog.length, sqlBeforeBad, 'Wrong secret must trigger 0 D1 prepares');
        assert.equal(kv.getCalls, kvBeforeBad, 'Wrong secret must trigger 0 KV reads');
      }

      // 1c. Exact constant-time matching secret passes through ACTIVE kill switch to SaaS webhook handler
      const resValid = await workerEntry.fetch(
        new Request(urlStr, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-sepay-key': SAAS_SECRET },
          body: JSON.stringify({ transferType: 'out', transferAmount: 199000 }),
        }),
        {
          DB: spy,
          D1_GUARD_KV: kv as any,
          SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET: SAAS_SECRET,
          SAAS_BILLING_ENABLED: 'true',
          ASSETS: { fetch: async () => new Response('ok') },
        } as any,
        makeCtx()
      );
      assert.equal(resValid.status, 200, 'Verified Platform SaaS webhook must bypass active kill switch');
      assert.notEqual(resValid.headers.get('X-D1-Kill-Switch'), 'active');
      const validJson: any = await resValid.json();
      assert.equal(validJson.ignored, 'NON_INCOMING_TRANSFER');
    } finally {
      harness.raw.close();
    }
  });

  // 2. X402_DIRECT hardening + wrangler.toml Rule 15 audit
  await step('2. X402_DIRECT enforces chain/network, owning seller wallet, amount >= required, atomic replay lock & Rule 15 wrangler.toml', async () => {
    const wranglerToml = readRepo('wrangler.toml');
    for (const forbidden of [
      '[[r2_buckets]]',
      '[[vectorize]]',
      '[ai]',
      '[[durable_objects]]',
      '[[hyperdrive]]',
      '[[analytics_engine_datasets]]',
    ]) {
      assert.equal(
        wranglerToml.includes(forbidden),
        false,
        `Rule 15 violation: wrangler.toml must NOT hard-enable paid binding ${forbidden}`
      );
    }

    const harness = createProdSchemaD1Harness();
    const { db, raw: sqlite } = harness;
    const nowIso = new Date().toISOString();
    const expIso = new Date(Date.now() + 30 * 60_000).toISOString();

    try {
      sqlite
        .prepare(
          `INSERT INTO members (id, email, full_name, password_hash, role, status, balance, created_at, updated_at)
           VALUES ('mem_x105_buyer', 'buyer105@example.test', 'Buyer 105', 'h', 'customer', 'active', 0, ?, ?),
                  ('mem_x105_seller', 'seller105@example.test', 'Seller 105', 'h', 'customer', 'active', 0, ?, ?)`
        )
        .run(nowIso, nowIso, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO sellers (id, owner_member_id, slug, name, status, created_at, updated_at)
           VALUES ('sel_x105', 'mem_x105_seller', 'shop-x105', 'Shop X105', 'ACTIVE', ?, ?)`
        )
        .run(nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, stock_quantity, status, product_type, fulfillment_mode, created_at, updated_at)
           VALUES ('prod_x105', 'sel_x105', 'digital', 'X402 API Pack', '/logo.webp', 100000, 5, 'APPROVED', 'digital', 'AUTO_VAULT', ?, ?)`
        )
        .run(nowIso, nowIso);
      const encCode1 = await encryptCode('CODE-X105-A', CODE_KEY);
      const encCode2 = await encryptCode('CODE-X105-B', CODE_KEY);
      sqlite
        .prepare(
          `INSERT INTO seller_codes (id, product_id, seller_id, code_encrypted, code_hash, status, created_at)
           VALUES ('sc_x105_1', 'prod_x105', 'sel_x105', ?, 'hash_x105_1', 'IN_STOCK', ?),
                  ('sc_x105_2', 'prod_x105', 'sel_x105', ?, 'hash_x105_2', 'IN_STOCK', ?)`
        )
        .run(encCode1, nowIso, encCode2, nowIso);
      sqlite
        .prepare(
          `INSERT INTO seller_crypto_config (
             seller_id, shop_id, provider, merchant_id, accepted_currencies, settlement_currency,
             min_order_usd, underpaid_tolerance_pct, environment, is_active, admin_locked,
             x402_wallet_address, x402_network, created_at, updated_at
           ) VALUES ('sel_x105', 'sel_x105', 'X402_DIRECT', '', '["USDC"]', 'USD', 1, 0, 'production', 1, 0, ?, 'BASE_USDC', ?, ?)`
        )
        .run(SELLER_WALLET, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, buyer_email, total_amount, payment_method, payment_channel, status, expires_at, created_at, updated_at)
           VALUES ('pord_x105_1', 'PORD105A', 'mem_x105_buyer', 'buyer105@example.test', 100000, 'CRYPTO_DIRECT', 'DIRECT_CRYPTO', 'PENDING_PAYMENT', ?, ?, ?),
                  ('pord_x105_2', 'PORD105B', 'mem_x105_buyer', 'buyer105@example.test', 100000, 'CRYPTO_DIRECT', 'DIRECT_CRYPTO', 'PENDING_PAYMENT', ?, ?, ?)`
        )
        .run(expIso, nowIso, nowIso, expIso, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO seller_orders (
             id, order_code, parent_order_id, buyer_member_id, buyer_name, buyer_email,
             seller_id, gateway_payee_seller_id, product_id, product_name, game_slug,
             price_core, status, payment_method, payment_channel, product_type, expires_at, created_at, updated_at
           ) VALUES
             ('sord_x105_1', 'SORD105A', 'pord_x105_1', 'mem_x105_buyer', 'Buyer 105', 'buyer105@example.test', 'sel_x105', 'sel_x105', 'prod_x105', 'X402 API Pack', 'digital', 100000, 'PENDING_PAYMENT', 'CRYPTO_DIRECT', 'DIRECT_CRYPTO', 'digital', ?, ?, ?),
             ('sord_x105_2', 'SORD105B', 'pord_x105_2', 'mem_x105_buyer', 'Buyer 105', 'buyer105@example.test', 'sel_x105', 'sel_x105', 'prod_x105', 'X402 API Pack', 'digital', 100000, 'PENDING_PAYMENT', 'CRYPTO_DIRECT', 'DIRECT_CRYPTO', 'digital', ?, ?, ?)`
        )
        .run(expIso, nowIso, nowIso, expIso, nowIso, nowIso);

      const token = await createSignedToken('mem_x105_buyer', JWT_SECRET);
      const txHash = '0x' + 'cc'.repeat(32);

      // 2a. Route rejects mismatched client-declared network & chain_id with 400 BEFORE RPC
      const badNetRes = await x402VerifyPost({
        params: { id: 'pord_x105_1' },
        request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi/pord_x105_1/x402-verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ tx_hash: txHash, network: 'ARB_USDC' }),
        }),
        env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
      } as any);
      assert.equal(badNetRes.status, 400);
      assert.equal(((await badNetRes.json()) as any).code, 'X402_NETWORK_MISMATCH');

      const badChainHeader = btoa(JSON.stringify({ tx_hash: txHash, chain_id: 1 }));
      const badChainRes = await x402VerifyPost({
        params: { id: 'pord_x105_1' },
        request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi/pord_x105_1/x402-verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-PAYMENT': badChainHeader },
          body: '{}',
        }),
        env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
      } as any);
      assert.equal(badChainRes.status, 400);
      assert.equal(((await badChainRes.json()) as any).code, 'X402_CHAIN_MISMATCH');

      // Retrieve challenge amount
      const chRes = await x402VerifyPost({
        params: { id: 'pord_x105_1' },
        request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi/pord_x105_1/x402-verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: '{}',
        }),
        env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
      } as any);
      assert.equal(chRes.status, 402);
      const chJson: any = await chRes.json();
      const expectedUnits = usdCentsToTokenRawUnits(chJson.x402.amount_usd_cents, 6);

      const cfgRow = await db.prepare('SELECT * FROM seller_crypto_config WHERE seller_id = ?').bind('sel_x105').first<any>();
      const pending1 = (await db.prepare('SELECT * FROM seller_orders WHERE parent_order_id = ?').bind('pord_x105_1').all<any>()).results || [];
      const pending2 = (await db.prepare('SELECT * FROM seller_orders WHERE parent_order_id = ?').bind('pord_x105_2').all<any>()).results || [];

      const makeRpc = (opts: { chainIdHex: string; toWallet: string; units: bigint; receiptHash?: string }): typeof fetch => {
        return async (_u, init) => {
          const rpcBody = JSON.parse(String(init?.body || '{}'));
          if (rpcBody.method === 'eth_chainId') {
            return Response.json({ jsonrpc: '2.0', id: 1, result: opts.chainIdHex });
          }
          if (rpcBody.method === 'eth_blockNumber') {
            return Response.json({ jsonrpc: '2.0', id: 1, result: '0x205' });
          }
          if (rpcBody.method === 'eth_getBlockByNumber') {
            return Response.json({
              jsonrpc: '2.0',
              id: 1,
              result: { timestamp: '0x' + Math.floor(Date.now() / 1000).toString(16) },
            });
          }
          return Response.json({
            jsonrpc: '2.0',
            id: 1,
            result: {
              transactionHash: opts.receiptHash || txHash,
              status: '0x1',
              blockNumber: '0x200',
              logs: [
                {
                  address: BASE_USDC_CONTRACT,
                  topics: [TRANSFER_TOPIC, padAddressTopic('0x9999999999999999999999999999999999999999'), padAddressTopic(opts.toWallet)],
                  data: toHexUnits(opts.units),
                },
              ],
            },
          });
        };
      };

      // 2b. Wrong RPC eth_chainId -> rejected 400 X402_CHAIN_MISMATCH
      const wrongChainRpc = await verifyAndSettleX402DirectPayment({
        db,
        env: { MARKETPLACE_CODE_KEY: CODE_KEY },
        cfg: cfgRow,
        parentOrderId: 'pord_x105_1',
        pendingOrders: pending1,
        txHash,
        fetchImpl: makeRpc({ chainIdHex: '0x1', toWallet: SELLER_WALLET, units: expectedUnits }),
      });
      assert.equal(wrongChainRpc.httpStatus, 400);
      assert.equal(wrongChainRpc.code, 'X402_CHAIN_MISMATCH');

      // 2c. Wrong recipient wallet -> rejected 400 X402_WALLET_OR_TOKEN_MISMATCH
      const wrongWalletRes = await verifyAndSettleX402DirectPayment({
        db,
        env: { MARKETPLACE_CODE_KEY: CODE_KEY },
        cfg: cfgRow,
        parentOrderId: 'pord_x105_1',
        pendingOrders: pending1,
        txHash,
        fetchImpl: makeRpc({ chainIdHex: '0x2105', toWallet: OTHER_WALLET, units: expectedUnits }),
      });
      assert.equal(wrongWalletRes.httpStatus, 400);
      assert.equal(wrongWalletRes.code, 'X402_WALLET_OR_TOKEN_MISMATCH');

      // 2d. Underpaid amount -> rejected 400 X402_AMOUNT_INSUFFICIENT
      const underpaidRes = await verifyAndSettleX402DirectPayment({
        db,
        env: { MARKETPLACE_CODE_KEY: CODE_KEY },
        cfg: cfgRow,
        parentOrderId: 'pord_x105_1',
        pendingOrders: pending1,
        txHash,
        fetchImpl: makeRpc({ chainIdHex: '0x2105', toWallet: SELLER_WALLET, units: expectedUnits - 1n }),
      });
      assert.equal(underpaidRes.httpStatus, 400);
      assert.equal(underpaidRes.code, 'X402_AMOUNT_INSUFFICIENT');

      // 2e. Mismatched payee seller_id -> rejected 403 X402_SELLER_PAYEE_MISMATCH
      const mismatchPayeeRes = await verifyAndSettleX402DirectPayment({
        db,
        env: { MARKETPLACE_CODE_KEY: CODE_KEY },
        cfg: cfgRow,
        parentOrderId: 'pord_x105_1',
        pendingOrders: [{ ...pending1[0], gateway_payee_seller_id: 'sel_other_attacker' }],
        txHash,
        fetchImpl: makeRpc({ chainIdHex: '0x2105', toWallet: SELLER_WALLET, units: expectedUnits }),
      });
      assert.equal(mismatchPayeeRes.httpStatus, 403);
      assert.equal(mismatchPayeeRes.code, 'X402_SELLER_PAYEE_MISMATCH');

      // 2f. Exact payment to owning seller wallet on BASE_USDC -> 200 COMPLETED
      const okRes = await verifyAndSettleX402DirectPayment({
        db,
        env: { MARKETPLACE_CODE_KEY: CODE_KEY },
        cfg: cfgRow,
        parentOrderId: 'pord_x105_1',
        pendingOrders: pending1,
        txHash,
        fetchImpl: makeRpc({ chainIdHex: '0x2105', toWallet: SELLER_WALLET, units: expectedUnits }),
      });
      assert.equal(okRes.httpStatus, 200);
      assert.equal(okRes.status, 'COMPLETED');

      // 2g. Replay with UPPERCASE tx_hash on Order #2 -> 409 X402_TX_REPLAY_DETECTED + UNIQUE index enforcement
      const replayRes = await verifyAndSettleX402DirectPayment({
        db,
        env: { MARKETPLACE_CODE_KEY: CODE_KEY },
        cfg: cfgRow,
        parentOrderId: 'pord_x105_2',
        pendingOrders: pending2,
        txHash: txHash.toUpperCase(),
        fetchImpl: makeRpc({ chainIdHex: '0x2105', toWallet: SELLER_WALLET, units: expectedUnits }),
      });
      assert.equal(replayRes.httpStatus, 409);
      assert.equal(replayRes.code, 'X402_TX_REPLAY_DETECTED');

      let uniqueThrew = false;
      try {
        sqlite
          .prepare(
            `INSERT INTO seller_crypto_transactions (id, shop_id, provider, pay_currency, tx_hash, gateway_trans_id, status)
             VALUES ('dup_row_105', 'sel_x105', 'X402_DIRECT', 'BASE_USDC', ?, 'BASE_USDC:dup_2', 'PROCESSING')`
          )
          .run(txHash);
      } catch (e: any) {
        uniqueThrew = /UNIQUE constraint failed/i.test(String(e?.message || e));
      }
      assert.equal(uniqueThrew, true, 'D1 UNIQUE index idx_sct_currency_tx_hash_unique must enforce atomic replay lock');
    } finally {
      harness.raw.close();
    }
  });

  // 3. Admin Dashboard legacy cleanup & 6-lang pack symmetry
  await step('3. DashboardModule focuses on 4 real commerce KPIs & collapses Stage-1 legacy blocks in closed <details>', () => {
    const dashSrc = readRepo('src/admin/modules/DashboardModule.tsx');
    assert.ok(dashSrc.includes('data-testid="dashboard-primary-kpi-grid"'));
    assert.ok(dashSrc.includes('testId="dashboard-orders-stat-card"'));
    assert.ok(dashSrc.includes('testId="dashboard-wallet-balance-stat-card"'));
    assert.ok(dashSrc.includes('data-testid="dashboard-legacy-archive-drawer"'));
    const drawerStart = dashSrc.indexOf('data-testid="dashboard-legacy-archive-drawer"');
    const gamesCardIdx = dashSrc.indexOf("t('admShellExt.dashStatGamesTitle')");
    const giftcodesCardIdx = dashSrc.indexOf("t('admShellExt.dashStatGiftcodesTitle')");
    const managedGamesIdx = dashSrc.indexOf("t('admShellExt.dashManagedGamesTitle')");
    const pendingSubsIdx = dashSrc.indexOf("t('admShellExt.dashPendingSubsTitle')");
    assert.ok(drawerStart > 0 && gamesCardIdx > drawerStart && giftcodesCardIdx > drawerStart && managedGamesIdx > drawerStart && pendingSubsIdx > drawerStart,
      'All legacy Game/Free Giftcode blocks must sit inside the collapsed legacy archive drawer');

    for (const lang of ['en', 'vi', 'zh', 'th', 'lo', 'ru']) {
      const pack = JSON.parse(readRepo(`src/locales/packs/admin-core-${lang}.json`));
      const ext = pack.admShellExt || {};
      for (const k of [
        'dashStatCompletedOrdersTitle',
        'dashStatCompletedOrdersSub',
        'dashStatWalletLedgerTitle',
        'dashStatWalletLedgerSub',
        'dashLegacyArchiveSummary',
        'dashLegacyArchiveHint',
      ]) {
        assert.ok(typeof ext[k] === 'string' && ext[k].trim().length > 0, `Missing admin-core-${lang}.json key admShellExt.${k}`);
      }
      assert.equal(String(ext.viewAllLedgerCount || '').includes('➔'), false, `admin-core-${lang}.json viewAllLedgerCount must not contain Dingbat ➔`);
    }
  });

  // 4. All 7 UI Fixes (UI-1 .. UI-7) static & i18n checks
  await step('4. All 7 UI fixes (UI-1..UI-7) satisfy font fallback, 0ms /vi/ sync, toast spacing, zero Dingbats, CTA wrap & legend spacing', () => {
    // UI-1
    const indexCss = readRepo('src/index.css');
    const twCfg = readRepo('tailwind.config.js');
    for (const fontName of ['Noto Sans Thai', 'Leelawadee UI', 'Tahoma', 'Noto Sans Lao', 'Lao UI', 'Phetsarath OT']) {
      assert.ok(indexCss.includes(fontName), `src/index.css must include fallback font ${fontName}`);
      assert.ok(twCfg.includes(fontName), `tailwind.config.js must include fallback font ${fontName}`);
    }
    const langSel = readRepo('src/components/LanguageSelector.tsx');
    assert.ok(langSel.includes('formatLanguageDisplayLabel'), 'LanguageSelector must render native + Latin companion label');
    assert.ok(langSel.includes('data-active-lang={resolvedCurrentMeta.code}'), 'LanguageSelector trigger must expose resolved 0ms active lang');

    // UI-2
    const langCtx = readRepo('src/context/LanguageContext.tsx');
    assert.ok(langCtx.includes('const [pendingLanguage, setPendingLanguage] = useState<string | null>(null);'));
    assert.ok(langCtx.includes('const effectiveDisplayLang = pendingLanguage || urlExplicitLang || language;'));

    // UI-3 (preserve Suite #56 right-16 & max-w-[292px] + clear QuickChat)
    const floatSrc = readRepo('src/components/FloatingAnnouncement.tsx');
    assert.ok(floatSrc.includes('left-2.5 right-16 max-w-[292px]'));
    assert.ok(floatSrc.includes('bottom-[calc(66px+env(safe-area-inset-bottom,0px))] sm:bottom-[72px] sm:mb-1.5'));
    const mktToast = readRepo('src/components/MarketingNotificationToast.tsx');
    assert.ok(mktToast.includes('bottom-[132px] left-3 right-3 sm:left-auto sm:right-4 sm:bottom-[78px] lg:bottom-[80px]'));
    const toastSrc = readRepo('src/components/Toast.tsx');
    assert.ok(toastSrc.includes('sm:right-4 sm:bottom-[78px]'));
    assert.ok(toastSrc.includes('role="region"'));

    // UI-4 & UI-7 (0 Dingbat ✕/➔ in FloatingAnnouncement, RecentBalanceChangesWidget & locales)
    assert.ok(floatSrc.includes('<Square className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />'));
    assert.ok(floatSrc.includes("t('floatingAnnouncement.dismissTodayLabel')"));
    const recentBal = readRepo('src/admin/components/RecentBalanceChangesWidget.tsx');
    assert.equal(recentBal.includes('➔'), false, 'RecentBalanceChangesWidget must replace ➔ with SVG ArrowRight');
    assert.ok(recentBal.includes('<ArrowRight className="h-3 w-3'));
    assert.ok(recentBal.includes('<ArrowRight className="h-3.5 w-3.5'));
    for (const lang of ['en', 'vi', 'zh', 'th', 'lo', 'ru']) {
      const baseLoc = JSON.parse(readRepo(`src/locales/${lang}.json`));
      assert.equal(String(baseLoc.floatingAnnouncement?.dismissTodayCompact || '').includes('✕'), false, `${lang}.json dismissTodayCompact must not contain ✕`);
      assert.ok(String(baseLoc.publicStore?.loginToBuyBtn || '').trim().length > 0, `${lang}.json must have publicStore.loginToBuyBtn`);
      assert.ok(String(baseLoc.publicStore?.buyNowBtn || '').trim().length > 0, `${lang}.json must have publicStore.buyNowBtn`);
      const growthPack = JSON.parse(readRepo(`src/locales/packs/admin-growth-${lang}.json`));
      assert.equal(String(growthPack.admGrowthExt?.fnPreviewDismissToday || '').includes('✕'), false, `admin-growth-${lang}.json fnPreviewDismissToday must not contain ✕`);
    }

    // UI-5 (ProductDetailModal primary CTA non-truncating)
    const pdm = readRepo('src/components/ProductDetailModal.tsx');
    assert.ok(pdm.includes('flex-1 sm:flex-[1.55] min-w-0 min-h-[46px] h-auto'));
    assert.ok(pdm.includes("t('publicStore.loginToBuyBtn')"));
    assert.ok(pdm.includes("t('publicStore.buyNowBtn')"));

    // UI-6 (MultiLineAnalyticsChart legend grid & zero truncate)
    const chart = readRepo('src/admin/components/MultiLineAnalyticsChart.tsx');
    assert.ok(chart.includes('grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5'));
    assert.ok(chart.includes('flex items-start gap-1.5 flex-1 min-w-0 pr-1'));
    assert.equal(/\btruncate\b/.test(chart), false, 'MultiLineAnalyticsChart must remain 0 truncate');
  });

  // 5. Real Headless Chrome CDP check on upgraded glyph scanner + hard repo invariants
  await step('5. Upgraded verify-visual-cdp.mjs detects Dingbat ✕/➔/☐/☑/▯ in Headless Chrome CDP + repo invariants hold', async () => {
    assert.equal(ALL_SELLER_TABS.length, 17, 'ALL_SELLER_TABS must stay 17');
    const appLines = readRepo('src/App.tsx').split(/\r?\n/).length;
    const workerLines = readRepo('functions/_worker.ts').split(/\r?\n/).length;
    assert.ok(appLines <= 1500, `src/App.tsx (${appLines} lines) must remain <= 1500`);
    assert.ok(workerLines <= 3600, `functions/_worker.ts (${workerLines} lines) must remain <= 3600`);
    assert.ok(readRepo('scripts/build.cjs').includes('--minify --keep-names'), 'scripts/build.cjs must use --minify --keep-names');

    const cdp = await launchCdpBrowser(1366, 768);
    try {
      const htmlWithDingbats = [
        '<!doctype html><html><body style="font-family:sans-serif">',
        '<button type="button">\u2715 Don\'t show again today</button>',
        '<a href="#">View all 10 balance changes in Ledger \u2794</a>',
        '<span>\u2610 \u2611 \u25AF</span>',
        '</body></html>',
      ].join('');
      await cdp.send('Page.navigate', { url: `data:text/html;charset=utf-8,${encodeURIComponent(htmlWithDingbats)}` });
      await cdp.waitFor(() => cdp.evaluate(`document.readyState === 'complete' && Boolean(document.querySelector('a'))`), 'dingbat fixture');
      const dirtyAudit = await auditPageGlyphsAndDuplicateSvgs(cdp);
      assert.equal(dirtyAudit.garbledGlyphCount, 5, `Upgraded CDP scanner must detect all 5 tofu/Dingbat glyphs: ${JSON.stringify(dirtyAudit)}`);

      const cleanSvgHtml = [
        '<!doctype html><html><body style="font-family:sans-serif">',
        '<button type="button"><svg width="14" height="14" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"></rect></svg><span>Don\'t show again today</span></button>',
        '<button type="button"><span>View all 10 balance changes in Ledger</span><svg width="14" height="14" viewBox="0 0 24 24"><path d="M5 12h14"></path></svg></button>',
        '</body></html>',
      ].join('');
      await cdp.send('Page.navigate', { url: `data:text/html;charset=utf-8,${encodeURIComponent(cleanSvgHtml)}` });
      await cdp.waitFor(() => cdp.evaluate(`document.readyState === 'complete' && Boolean(document.querySelector('button'))`), 'clean svg fixture');
      const cleanAudit = await auditPageGlyphsAndDuplicateSvgs(cdp);
      assert.equal(cleanAudit.garbledGlyphCount, 0, `Clean SVG UI must pass with 0 garbled glyphs: ${JSON.stringify(cleanAudit)}`);
    } finally {
      await cdp.close();
    }
  });

  console.log(`\n🎉 [Suite #105] ALL ${passed}/${passed} post-sprint security, legacy cleanup, 7 UI & CDP checks PASSED!`);
}

run().catch((err) => {
  console.error('❌ [Suite #105] FAILED:', err);
  process.exit(1);
});
