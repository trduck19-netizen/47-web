import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { handleBuyerMcpRequest } from '../../functions/routes/mcp_buyer_routes';
import { handleSellerMcpRequest } from '../../functions/routes/mcp_seller_routes';
import { handleAdminMcpRoute } from '../../functions/routes/mcp_admin_routes';
import { handleGuideRoutes } from '../../functions/routes/guide_routes';
import { onRequestGet as brandGet } from '../../functions/api/brand';
import { onRequestPut as sellerConfigPut } from '../../functions/api/admin/seller-config';
import { onRequestGet as legalTermsConfigGet } from '../../functions/api/legal/terms-config';
import { containsVietnameseDiacritics } from '../../functions/services/f12_locale_filter_service';
import {
  computeCampaignEffectiveDiscountPct,
  pauseExceedingBundlesOnProductPriceChange,
} from '../../functions/services/digital_bundle_service';
import {
  evaluateEdgeActiveDefense,
  reportSecurityDefenseEvent,
  resetActiveDefenseStoresForTests,
} from '../../functions/services/active_defense_service';
import {
  isSyntheticProbeQuery,
  listTopZeroResultDemand,
  recordZeroResultSearch,
} from '../../functions/services/hybrid_search_service';
import { formatLocalizedLedgerNote } from '../../src/admin/components/RecentBalanceChangesWidget';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

async function sha256Hex(raw: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

function makeRouteCtx(request: Request, env: any, waitUntilList: Promise<unknown>[] = []): any {
  const url = new URL(request.url);
  return {
    request,
    env,
    ctx: { waitUntil: (p: Promise<unknown>) => waitUntilList.push(p) },
    context: { request, env, waitUntil: (p: Promise<unknown>) => waitUntilList.push(p) },
    url,
    pathname: url.pathname,
    method: request.method.toUpperCase(),
  };
}

async function rpcCall(
  handler: (rc: any) => Promise<Response | null>,
  endpoint: string,
  env: any,
  headers: Record<string, string>,
  toolName: string,
  args: Record<string, unknown> = {},
  waitUntilList: Promise<unknown>[] = []
): Promise<{ status: number; isError: boolean; data: any; rawJson: any }> {
  const req = new Request(`https://universal-mall-shop.pages.dev${endpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'CF-Connecting-IP': '203.0.113.77',
      'X-Device-Id': 'dev_suite137_01',
      ...headers,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: toolName, arguments: args },
    }),
  });
  const res = await handler(makeRouteCtx(req, env, waitUntilList));
  assert.ok(res, `Handler returned null for ${endpoint}`);
  const rawJson: any = await res.json();
  if (rawJson?.error) {
    return { status: res.status, isError: true, data: rawJson.error.data || rawJson.error, rawJson };
  }
  const result = rawJson?.result || {};
  const data = result.structuredContent ?? JSON.parse(result.content?.[0]?.text || '{}');
  return { status: res.status, isError: Boolean(result.isError), data, rawJson };
}

let passed = 0;
async function runTest(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

async function main() {
  console.log('\n=== Suite #137: Priority MCP Security, Active Defense, Guide Toggle & Live UI ===\n');

  const harness = createProdSchemaD1Harness();
  const db = harness.db as unknown as D1Database;
  const sqlite = harness.raw;
  const MASTER_ADMIN_KEY = 'wcg_test_master_admin_secret_137_00001';
  const env: any = {
    DB: db,
    ADMIN_API_KEY: MASTER_ADMIN_KEY,
    ADMIN_SYNC_SECRET: MASTER_ADMIN_KEY,
    JWT_SECRET: 'suite137_jwt_secret_key_for_local_tests_only_999',
    MARKETPLACE_CODE_KEY: 'suite137_code_key_for_local_tests_only_999',
    PASSWORD_PEPPER: 'suite137_pepper_for_local_tests_only_999',
  };

  try {
    // Seed common seller, products, vault codes, buyer keys & store key
    const nowIso = new Date().toISOString();
    sqlite
      .prepare(
        `INSERT INTO members (id, username, email, full_name, password_hash, role, status, display_name, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'hash', ?, 'ACTIVE', ?, ?, ?)`
      )
      .run('mem_seller_137', 'seller137', 'seller137@example.test', 'Seller 137', 'MEMBER', 'Seller 137', nowIso, nowIso);
    sqlite
      .prepare(
        `INSERT INTO members (id, username, email, full_name, password_hash, role, status, display_name, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'hash', ?, 'ACTIVE', ?, ?, ?)`
      )
      .run('mem_buyer_a_137', 'buyera137', 'buyera137@example.test', 'Buyer A', 'MEMBER', 'Buyer A', nowIso, nowIso);
    sqlite
      .prepare(
        `INSERT INTO members (id, username, email, full_name, password_hash, role, status, display_name, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'hash', ?, 'ACTIVE', ?, ?, ?)`
      )
      .run('mem_buyer_b_137', 'buyerb137', 'buyerb137@example.test', 'Buyer B', 'MEMBER', 'Buyer B', nowIso, nowIso);

    sqlite
      .prepare(
        `INSERT INTO sellers (
           id, owner_member_id, name, slug, status, is_vacation, reputation_score,
           mcp_eligible, bank_name, bank_account, bank_account_name, created_at, updated_at
         ) VALUES (?, ?, ?, ?, 'ACTIVE', 0, 95, 1, 'MBBank', '0987654321', 'SELLER 137', ?, ?)`
      )
      .run('sel_137', 'mem_seller_137', 'Digital Vault 137', 'digital-vault-137', nowIso, nowIso);

    // Seed 3 distinct historical completed buyers so Trust Gate stays eligible
    for (let i = 1; i <= 3; i++) {
      sqlite
        .prepare(
          `INSERT INTO seller_orders (
             id, order_code, buyer_member_id, seller_id, product_id, product_name,
             price_core, status, created_at, updated_at
           ) VALUES (?, ?, ?, 'sel_137', 'sp_137_1', 'Prod 1', 50000, 'COMPLETED', ?, ?)`
        )
        .run(`hist_137_${i}`, `H137-${i}`, `hist_buyer_${i}`, nowIso, nowIso);
    }

    for (const [pid, name, price] of [
      ['sp_137_1', 'License Key Alpha', 50000],
      ['sp_137_2', 'License Key Beta', 50000],
    ] as const) {
      sqlite
        .prepare(
          `INSERT INTO seller_products (
             id, seller_id, game_slug, name, cover_url, price_core, warranty_type, warranty_hours,
             delivery_type, fulfillment_mode, product_type, status, is_paused, stock_quantity, created_at, updated_at
           ) VALUES (?, 'sel_137', 'software', ?, '/mall-logo.svg', ?, 'STANDARD', 24, 'AUTO', 'AUTO_VAULT', 'digital', 'APPROVED', 0, 30, ?, ?)`
        )
        .run(pid, name, price, nowIso, nowIso);

      for (let c = 1; c <= 20; c++) {
        sqlite
          .prepare(
            `INSERT INTO seller_codes (
               id, seller_id, product_id, code_encrypted, code_hash, status, created_at, updated_at
             ) VALUES (?, 'sel_137', ?, ?, ?, 'IN_STOCK', ?, ?)`
          )
          .run(`sc_${pid}_${c}`, pid, `enc_v1:00:aa${c}`, `h_${pid}_${c}`, nowIso, nowIso);
      }
    }

    // Buyer A & Buyer B User AI API Keys
    const buyerAKey = 'wcg_ai_usr_suite137_buyera_00000000000001';
    const buyerBKey = 'wcg_ai_usr_suite137_buyerb_00000000000002';
    const walletPermsJson = JSON.stringify({
      view_balance: false,
      deposit: false,
      spend: false,
      withdraw: false,
      auto_approve_pay: true,
      per_order_spend_limit: 0,
    });
    for (const [kid, mid, rawKey] of [
      ['uak_137_a', 'mem_buyer_a_137', buyerAKey],
      ['uak_137_b', 'mem_buyer_b_137', buyerBKey],
    ] as const) {
      const kh = await sha256Hex(rawKey);
      sqlite
        .prepare(
          `INSERT INTO user_ai_api_keys (
             id, member_id, name, key_hash, key_prefix, scopes, wallet_permissions,
             is_active, max_devices, daily_spend_limit, require_confirm_new_seller, created_at, updated_at
           ) VALUES (?, ?, 'Suite137 Key', ?, 'wcg_ai_usr_s137', '["shopping"]', ?, 1, 5, 5000000, 0, ?, ?)`
        )
        .run(kid, mid, kh, walletPermsJson, nowIso, nowIso);
    }

    // Seller Store API Key
    const storeKey = 'wcg_sk_suite137_seller_0000000000000001';
    const storeKeyHash = await sha256Hex(storeKey);
    sqlite
      .prepare(
        `INSERT INTO seller_api_keys (
           id, seller_id, name, key_hash, key_prefix,
           scope, is_active, max_devices, created_at
         ) VALUES ('sak_137', 'sel_137', 'Seller Key 137', ?, 'wcg_sk_s137', 'FULL', 1, 5, ?)`
      )
      .run(storeKeyHash, nowIso);

    // Enable pick_bundle digital feature flag (authoritative system_settings row)
    sqlite
      .prepare(
        `INSERT OR REPLACE INTO system_settings (key, value, updated_at)
         VALUES ('digital_feature.pick_bundle', ?, ?)`
      )
      .run(
        JSON.stringify({
          enabled: true,
          version: 1,
          config: { quote_ttl_minutes: 15, allow_voucher_stacking: false },
        }),
        nowIso
      );

    sqlite
      .prepare(
        `INSERT INTO digital_bundle_campaigns (
           id, seller_id, title_vi, title_en, required_pick_count, discount_type, discount_value,
           allow_voucher_stacking, max_uses_per_buyer, status, version, created_at, updated_at
         ) VALUES
           ('bnd_fixed_price_137', 'sel_137', 'Combo Fixed Price', 'Combo Fixed Price', 2, 'FIXED_BUNDLE_PRICE', 70000, 0, 10, 'ACTIVE', 1, ?, ?),
           ('bnd_fixed_core_137', 'sel_137', 'Combo Fixed Core', 'Combo Fixed Core', 2, 'FIXED_CORE', 30000, 0, 10, 'ACTIVE', 1, ?, ?)`
      )
      .run(nowIso, nowIso, nowIso, nowIso);

    for (const cid of ['bnd_fixed_price_137', 'bnd_fixed_core_137']) {
      sqlite
        .prepare(
          `INSERT INTO digital_bundle_items (
             id, campaign_id, seller_id, product_id, variant_key, max_qty_per_bundle, sort_order, is_active, created_at
           ) VALUES
             (?, ?, 'sel_137', 'sp_137_1', 'default', 1, 0, 1, ?),
             (?, ?, 'sel_137', 'sp_137_2', 'default', 1, 1, 1, ?)`
        )
        .run(`bi_${cid}_1`, cid, nowIso, `bi_${cid}_2`, cid, nowIso);
    }

    // -------------------------------------------------------------------------
    // T1: Buyer MCP AUTO_VAULT stock-lock anti-DoS (<=3 checkouts, qty<=5, <=10 units)
    // -------------------------------------------------------------------------
    await runTest('T1: Buyer MCP blocks qty>5, >10 unpaid reserved units, and 4th pending checkout across direct & bundle orders', async () => {
      const overQty = await rpcCall(
        handleBuyerMcpRequest,
        '/api/mcp/buyer',
        env,
        { 'X-User-AI-Key': buyerAKey },
        'create_direct_order',
        { product_id: 'sp_137_1', quantity: 6 }
      );
      assert.equal(overQty.isError, true);
      assert.equal(overQty.data.code, 'TOO_MANY_PENDING_ORDERS');
      assert.equal(overQty.data.http_status, 429);
      assert.ok(String(overQty.data.incident_id || '').startsWith('INC-'));
      assert.equal(overQty.data.action_required, 'REDUCE_QUANTITY_TO_5_OR_LESS');

      // 2 orders of qty 5 -> 10 reserved units (allowed)
      const q5a = await rpcCall(
        handleBuyerMcpRequest,
        '/api/mcp/buyer',
        env,
        { 'X-User-AI-Key': buyerAKey },
        'create_direct_order',
        { product_id: 'sp_137_1', quantity: 5 }
      );
      assert.equal(q5a.isError, false, `First qty=5 order must pass: ${JSON.stringify(q5a.data)}`);
      assert.equal(q5a.data.status, 'PENDING_PAYMENT', `First qty=5 must be PENDING_PAYMENT: ${JSON.stringify(q5a.data)}`);
      const q5b = await rpcCall(
        handleBuyerMcpRequest,
        '/api/mcp/buyer',
        env,
        { 'X-User-AI-Key': buyerAKey },
        'create_direct_order',
        { product_id: 'sp_137_1', quantity: 5 }
      );
      assert.equal(q5b.isError, false, `Second qty=5 order must pass: ${JSON.stringify(q5b.data)}`);
      assert.equal(q5b.data.status, 'PENDING_PAYMENT', `Second qty=5 must be PENDING_PAYMENT: ${JSON.stringify(q5b.data)}`);

      // 3rd order of qty 1 -> 11 units > 10 cap -> 429
      const overUnits = await rpcCall(
        handleBuyerMcpRequest,
        '/api/mcp/buyer',
        env,
        { 'X-User-AI-Key': buyerAKey },
        'create_direct_order',
        { product_id: 'sp_137_1', quantity: 1 }
      );
      assert.equal(overUnits.isError, true);
      assert.equal(overUnits.data.code, 'TOO_MANY_PENDING_ORDERS');
      assert.equal(overUnits.data.http_status, 429);
      assert.equal(overUnits.data.action_required, 'COMPLETE_OR_CANCEL_EXISTING_ORDERS');

      // Buyer B: 3 orders of qty 1 -> allowed; 4th direct AND 4th bundle order -> blocked 429
      for (let i = 0; i < 3; i++) {
        const ok = await rpcCall(
          handleBuyerMcpRequest,
          '/api/mcp/buyer',
          env,
          { 'X-User-AI-Key': buyerBKey },
          'create_direct_order',
          { product_id: 'sp_137_2', quantity: 1 }
        );
        assert.equal(ok.isError, false, `Buyer B order #${i + 1} must pass`);
      }
      const fourthDirect = await rpcCall(
        handleBuyerMcpRequest,
        '/api/mcp/buyer',
        env,
        { 'X-User-AI-Key': buyerBKey },
        'create_direct_order',
        { product_id: 'sp_137_2', quantity: 1 }
      );
      assert.equal(fourthDirect.isError, true);
      assert.equal(fourthDirect.data.code, 'TOO_MANY_PENDING_ORDERS');

      const fourthBundle = await rpcCall(
        handleBuyerMcpRequest,
        '/api/mcp/buyer',
        env,
        { 'X-User-AI-Key': buyerBKey },
        'create_bundle_direct_order',
        {
          campaign_id: 'bnd_fixed_price_137',
          selections: [
            { product_id: 'sp_137_1', quantity: 1 },
            { product_id: 'sp_137_2', quantity: 1 },
          ],
        }
      );
      assert.equal(fourthBundle.isError, true);
      assert.equal(fourthBundle.data.code, 'TOO_MANY_PENDING_ORDERS');
      assert.equal(fourthBundle.data.http_status, 429);
    });

    // -------------------------------------------------------------------------
    // T2: Bundle HITL price-drift auto-pause (both increase & decrease) + toggle block
    // -------------------------------------------------------------------------
    await runTest('T2: Price increase (FIXED_BUNDLE_PRICE) & price decrease (FIXED_CORE) auto-pause >30% bundles and block MCP toggle reactivation', async () => {
      // Increase sp_137_1 from 50,000 -> 100,000 via Seller MCP seller_dynamic_pricing
      const upRes = await rpcCall(
        handleSellerMcpRequest,
        '/api/mcp/seller',
        env,
        { 'X-Store-Key': storeKey },
        'seller_dynamic_pricing',
        { product_id: 'sp_137_1', price_core: 100000 }
      );
      assert.equal(upRes.isError, false, `Price increase via seller_dynamic_pricing failed: ${JSON.stringify(upRes.data)}`);

      const fpRow = sqlite
        .prepare("SELECT status FROM digital_bundle_campaigns WHERE id = 'bnd_fixed_price_137'")
        .get() as any;
      assert.equal(fpRow?.status, 'PAUSED', 'FIXED_BUNDLE_PRICE bundle exceeding 30% after price increase must auto-pause');

      const auditFp = sqlite
        .prepare(
          "SELECT action, target_id FROM security_logs WHERE action = 'BUNDLE_AUTO_PAUSED_HITL_PRICE_DRIFT' AND target_id = 'bnd_fixed_price_137'"
        )
        .get() as any;
      assert.ok(auditFp, 'Auto-pause must write BUNDLE_AUTO_PAUSED_HITL_PRICE_DRIFT into security_logs');

      // Attempt to reactivate paused >30% bundle via Seller MCP manage_digital_bundles toggle -> MUST be blocked
      const toggleBlocked = await rpcCall(
        handleSellerMcpRequest,
        '/api/mcp/seller',
        env,
        { 'X-Store-Key': storeKey },
        'manage_digital_bundles',
        { action: 'toggle', campaign_id: 'bnd_fixed_price_137', status: 'ACTIVE' }
      );
      assert.equal(toggleBlocked.isError, true);
      assert.equal(toggleBlocked.data.code, 'SELLER_DEEP_BUNDLE_HITL_REQUIRED');
      assert.equal(toggleBlocked.data.http_status, 403);

      // Decrease sp_137_1 back to 40,000 and sp_137_2 to 30,000 -> FIXED_CORE (30k / 70k = 42.86% > 30%) must auto-pause!
      sqlite.prepare("UPDATE seller_products SET price_core = 40000 WHERE id = 'sp_137_1'").run();
      sqlite.prepare("UPDATE seller_products SET price_core = 30000 WHERE id = 'sp_137_2'").run();
      const pauseRes = await pauseExceedingBundlesOnProductPriceChange(db, 'sel_137', 'sp_137_2', 'rest_product_patch');
      assert.ok(pauseRes.pausedCampaignIds.includes('bnd_fixed_core_137'));
      const fcRow = sqlite
        .prepare("SELECT status FROM digital_bundle_campaigns WHERE id = 'bnd_fixed_core_137'")
        .get() as any;
      assert.equal(fcRow?.status, 'PAUSED', 'FIXED_CORE bundle exceeding 30% after price decrease must auto-pause');

      const checkPct = await computeCampaignEffectiveDiscountPct(db, 'sel_137', 'bnd_fixed_core_137');
      assert.ok(checkPct.effectiveDiscountPct > 30);
    });

    // -------------------------------------------------------------------------
    // T3: timingSafeEqualStr, Admin MCP fail-closed kill-switch, XSS strip & terms-config EN fallback
    // -------------------------------------------------------------------------
    await runTest('T3: mission_service uses timingSafeEqualStr, Admin MCP write kill-switch fails closed & strips HTML, terms-config returns EN title', async () => {
      const missionSrc = fs.readFileSync(path.join(REPO_ROOT, 'functions/services/mission_service.ts'), 'utf8');
      assert.ok(missionSrc.includes('timingSafeEqualStr(secret, token)'));
      assert.equal(missionSrc.includes('candidateMasterSecrets.includes(token)'), false);

      // 1) Corrupt config JSON -> Admin MCP write fails closed 503
      sqlite
        .prepare(
          `INSERT INTO system_settings (key, value, updated_at) VALUES ('wcg_marketplace_config_v1', '{bad-json', ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`
        )
        .run(nowIso);
      const corruptWrite = await rpcCall(
        handleAdminMcpRoute,
        '/api/mcp/admin',
        env,
        { 'X-Admin-Key': MASTER_ADMIN_KEY },
        'manage_platform_announcement',
        { enabled: true, title: 'Test', message: 'Hello' }
      );
      assert.equal(corruptWrite.isError, true);
      assert.equal(corruptWrite.data.code, 'ADMIN_MCP_CONFIG_UNAVAILABLE');
      assert.equal(corruptWrite.data.http_status, 503);

      // 2) Valid config with admin_mcp_write_enabled = false -> write blocked 403, read still 200 OK
      sqlite
        .prepare(
          `INSERT INTO system_settings (key, value, updated_at) VALUES ('wcg_marketplace_config_v1', ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`
        )
        .run(JSON.stringify({ admin_mcp_write_enabled: false }), nowIso);

      const blockedWrite = await rpcCall(
        handleAdminMcpRoute,
        '/api/mcp/admin',
        env,
        { 'X-Admin-Key': MASTER_ADMIN_KEY },
        'manage_platform_announcement',
        { enabled: true, title: 'Blocked', message: 'Blocked' }
      );
      assert.equal(blockedWrite.isError, true);
      assert.equal(blockedWrite.data.code, 'ADMIN_MCP_WRITES_DISABLED');
      assert.equal(blockedWrite.data.http_status, 403);
      assert.equal(blockedWrite.data.action_required, 'STOP_IMMEDIATELY');

      const readOk = await rpcCall(
        handleAdminMcpRoute,
        '/api/mcp/admin',
        env,
        { 'X-Admin-Key': MASTER_ADMIN_KEY },
        'get_platform_executive_summary',
        { days: 7 }
      );
      assert.equal(readOk.isError, false, `Admin MCP read tool must still succeed when writes disabled: ${JSON.stringify(readOk.data)}`);

      // 3) Re-enable writes -> manage_platform_announcement strips < and >
      sqlite
        .prepare(
          `UPDATE system_settings SET value = ? WHERE key = 'wcg_marketplace_config_v1'`
        )
        .run(JSON.stringify({ admin_mcp_write_enabled: true }));

      const cleanWrite = await rpcCall(
        handleAdminMcpRoute,
        '/api/mcp/admin',
        env,
        { 'X-Admin-Key': MASTER_ADMIN_KEY },
        'manage_platform_announcement',
        {
          enabled: true,
          title: '<script>alert(1)</script>Flash Sale',
          message: '<b>Save</b> <img src=x onerror=alert(1)> today',
          cta_label: '<span>Go</span>',
          cta_url: '/deals',
        }
      );
      assert.equal(cleanWrite.isError, false, `Expected clean announcement write PASS: ${JSON.stringify(cleanWrite.data)}`);
      assert.equal(cleanWrite.data.config.title.includes('<') || cleanWrite.data.config.title.includes('>'), false);
      assert.equal(cleanWrite.data.config.message.includes('<') || cleanWrite.data.config.message.includes('>'), false);
      assert.equal(cleanWrite.data.config.cta_label.includes('<') || cleanWrite.data.config.cta_label.includes('>'), false);

      // 4) /api/legal/terms-config non-VI falls back to clean English v3.0 title instead of ""
      sqlite
        .prepare(
          `INSERT INTO system_settings (key, value, updated_at) VALUES ('wcg_admin_content_v4', ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`
        )
        .run(
          JSON.stringify([
            {
              key: 'terms_of_service',
              title: '\u0110i\u1ec1u kho\u1ea3n d\u1ecbch v\u1ee5 ti\u1ebfng Vi\u1ec7t',
              extraData: { version: 'v3.0', effectiveDate: '2026-12-17' },
            },
          ]),
          nowIso
        );
      const termsRes = await legalTermsConfigGet({
        request: new Request('https://universal-mall-shop.pages.dev/api/legal/terms-config?doc=terms'),
        env,
      } as any);
      const termsJson: any = await termsRes.json();
      assert.equal(termsJson.data.title, 'Terms of Service');
      assert.equal(containsVietnameseDiacritics(JSON.stringify(termsJson)), false);
    });

    // -------------------------------------------------------------------------
    // T4: Active Defense (dotfile 404, scanner 403, canary 403 + 30m soft-ban + 10m cooldown TG anti-flood)
    // -------------------------------------------------------------------------
    await runTest('T4: Edge Active Defense enforces dotfile/scanner/canary traps, RAM soft-ban, Admin bypass & 10m Telegram cooldown anti-flood', async () => {
      resetActiveDefenseStoresForTests();
      const origFetch = globalThis.fetch;
      let telegramCalls = 0;
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = String(input);
        if (u.includes('api.telegram.org/bot')) {
          telegramCalls++;
          return new Response(JSON.stringify({ ok: true, result: { message_id: telegramCalls } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return origFetch(input as any, init);
      }) as typeof fetch;

      try {
        const tgEnv = {
          ...env,
          TELEGRAM_BOT_TOKEN: '123456:TEST_BOT_TOKEN_SUITE137',
          TELEGRAM_ADMIN_CHAT_ID: '-100999888777',
        };
        const attackerHeaders = { 'CF-Connecting-IP': '198.51.100.88', 'User-Agent': 'EvilScanner/1.0' };

        // Dotfile -> 404 (0 Telegram calls)
        const dotRes = await evaluateEdgeActiveDefense(
          new Request('https://universal-mall-shop.pages.dev/.env', { headers: attackerHeaders }),
          tgEnv,
          undefined,
          '/.env',
          'GET',
          1_000_000
        );
        assert.ok(dotRes && dotRes.status === 404);
        assert.equal(telegramCalls, 0);

        // Scanner -> 403 + incident_id; 3rd hit triggers 15m soft-ban on /api/auth/login
        for (let i = 0; i < 2; i++) {
          const scanRes = await evaluateEdgeActiveDefense(
            new Request('https://universal-mall-shop.pages.dev/wp-login.php', { headers: attackerHeaders }),
            tgEnv,
            undefined,
            '/wp-login.php',
            'GET',
            1_000_000 + i * 100
          );
          assert.ok(scanRes && scanRes.status === 403);
          const body: any = await scanRes.json();
          assert.ok(String(body.incident_id).startsWith('INC-'));
        }

        // Now /api/auth/login is soft-banned (429), /api/health is NOT blocked, and valid Admin X-Sync-Key bypasses soft-ban!
        const bannedLogin = await evaluateEdgeActiveDefense(
          new Request('https://universal-mall-shop.pages.dev/api/auth/login', { method: 'POST', headers: attackerHeaders }),
          tgEnv,
          undefined,
          '/api/auth/login',
          'POST',
          1_001_000
        );
        assert.ok(bannedLogin && bannedLogin.status === 429);
        const healthPass = await evaluateEdgeActiveDefense(
          new Request('https://universal-mall-shop.pages.dev/api/health', { headers: attackerHeaders }),
          tgEnv,
          undefined,
          '/api/health',
          'GET',
          1_001_000
        );
        assert.equal(healthPass, null, '/api/health must never be soft-banned');

        const adminBypass = await evaluateEdgeActiveDefense(
          new Request('https://universal-mall-shop.pages.dev/api/auth/login', {
            method: 'POST',
            headers: { ...attackerHeaders, 'X-Sync-Key': MASTER_ADMIN_KEY },
          }),
          tgEnv,
          undefined,
          '/api/auth/login',
          'POST',
          1_001_000
        );
        assert.equal(adminBypass, null, 'Valid Admin master/sync header must bypass IP soft-ban');

        // Internal Canary trap with fresh IP -> 25 rapid hits produce EXACTLY 1 security_logs row & 1 Telegram alert!
        const canaryIp = { 'CF-Connecting-IP': '198.51.100.99' };
        const beforeLogs = (sqlite.prepare("SELECT COUNT(*) AS cnt FROM security_logs WHERE action = 'CANARY_TRAP'").get() as any).cnt;
        const waits: Promise<unknown>[] = [];
        const ctxMock = { waitUntil: (p: Promise<unknown>) => waits.push(p) };

        const firstCanary = await evaluateEdgeActiveDefense(
          new Request('https://universal-mall-shop.pages.dev/api/admin/export-secrets', { headers: canaryIp }),
          tgEnv,
          ctxMock,
          '/api/admin/export-secrets',
          'GET',
          2_000_000
        );
        assert.ok(firstCanary && firstCanary.status === 403);
        const firstBody: any = await firstCanary.json();
        assert.equal(firstBody.code, 'SECURITY_CANARY_TRIGGERED');
        assert.equal(firstBody.action_required, 'STOP_IMMEDIATELY');

        for (let i = 1; i <= 25; i++) {
          const flood = await evaluateEdgeActiveDefense(
            new Request('https://universal-mall-shop.pages.dev/api/admin/export-secrets', { headers: canaryIp }),
            tgEnv,
            ctxMock,
            '/api/admin/export-secrets',
            'GET',
            2_000_000 + i * 500
          );
          assert.ok(flood && flood.status === 429, 'Subsequent canary flood hits must be soft-banned at RAM Edge (429)');
        }
        await Promise.all(waits);

        const afterLogs = (sqlite.prepare("SELECT COUNT(*) AS cnt FROM security_logs WHERE action = 'CANARY_TRAP'").get() as any).cnt;
        assert.equal(afterLogs - beforeLogs, 1, '26 rapid canary hits must write at most 1 D1 security_logs row');
        assert.equal(telegramCalls, 1, '26 rapid canary hits must fire at most 1 Telegram alert (10m cooldown)');

        // Disable active_defense_telegram_alerts_enabled -> Telegram skipped cleanly
        sqlite
          .prepare("UPDATE system_settings SET value = ? WHERE key = 'wcg_marketplace_config_v1'")
          .run(JSON.stringify({ admin_mcp_write_enabled: true, active_defense_telegram_alerts_enabled: false }));
        const rep = reportSecurityDefenseEvent(
          tgEnv,
          undefined,
          new Request('https://universal-mall-shop.pages.dev/api/mcp/admin', { headers: { 'CF-Connecting-IP': '198.51.100.120' } }),
          {
            category: 'ADMIN_MCP_ABUSE',
            severity: 'HIGH',
            pathname: '/api/mcp/admin',
            detail: 'Test alerts disabled',
            nowMs: 3_000_000,
          }
        );
        assert.equal(rep.dispatched, true);
        const outcome = await rep.promise;
        assert.equal(outcome?.telegramSent, false);
        assert.equal(outcome?.telegramReason, 'ALERTS_DISABLED_BY_ADMIN');
        assert.equal(telegramCalls, 1);
      } finally {
        globalThis.fetch = origFetch;
        resetActiveDefenseStoresForTests();
      }
    });

    // -------------------------------------------------------------------------
    // T5: Guide Protection Window Toggle (Default OFF, Admin ON 24h/72h, 6 packs clean)
    // -------------------------------------------------------------------------
    await runTest('T5: Guide protection window defaults OFF (digital-first across 6 packs) and updates SSR + /api/brand immediately when toggled ON', async () => {
      // Ensure clean default config
      sqlite.prepare("DELETE FROM system_settings WHERE key = 'wcg_marketplace_config_v1'").run();

      const brandOffRes = await brandGet({
        request: new Request('https://universal-mall-shop.pages.dev/api/brand?fresh=1'),
        env,
      } as any);
      const brandOffJson: any = await brandOffRes.json();
      assert.equal(brandOffJson.features.guide_protection_window_enabled, false);
      assert.equal(brandOffJson.features.guide_digital_protection_hours, 48);
      assert.equal(brandOffJson.features.guide_physical_protection_hours, 168);

      const ssrOffRes = await handleGuideRoutes(
        makeRouteCtx(new Request('https://guide-universal-mall.pages.dev/guide/warranty-disputes-reviews'), env)
      );
      assert.ok(ssrOffRes && ssrOffRes.status === 200);
      const ssrOffHtml = await ssrOffRes.text();
      assert.ok(ssrOffHtml.includes('Warranty, Claims &amp; Disputes'), 'Default OFF SSR title must omit 48h/168h');
      assert.ok(ssrOffHtml.includes('"protectionWindowEnabled":false'));

      // Admin enables Guide Protection Window with 24h / 72h via PUT /api/admin/seller-config
      const putRes = await sellerConfigPut({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': MASTER_ADMIN_KEY },
          body: JSON.stringify({
            guide_protection_window_enabled: true,
            guide_digital_protection_hours: 24,
            guide_physical_protection_hours: 72,
          }),
        }),
        env,
      } as any);
      assert.equal(putRes.status, 200);
      const putJson: any = await putRes.json();
      assert.equal(putJson.config.guide_protection_window_enabled, true);
      assert.equal(putJson.config.guide_digital_protection_hours, 24);
      assert.equal(putJson.config.guide_physical_protection_hours, 72);

      const brandOnRes = await brandGet({
        request: new Request('https://universal-mall-shop.pages.dev/api/brand?fresh=1'),
        env,
      } as any);
      const brandOnJson: any = await brandOnRes.json();
      assert.equal(brandOnJson.features.guide_protection_window_enabled, true);
      assert.equal(brandOnJson.features.guide_digital_protection_hours, 24);
      assert.equal(brandOnJson.features.guide_physical_protection_hours, 72);
      assert.notEqual(brandOffRes.headers.get('ETag'), brandOnRes.headers.get('ETag'));

      const ssrOnRes = await handleGuideRoutes(
        makeRouteCtx(new Request('https://guide-universal-mall.pages.dev/guide/warranty-disputes-reviews'), env)
      );
      const ssrOnHtml = await ssrOnRes!.text();
      assert.ok(ssrOnHtml.includes('Warranty, 24h/72h Protection &amp; Disputes'), 'Enabled ON SSR title must reflect 24h/72h');
      assert.ok(ssrOnHtml.includes('"protectionWindowEnabled":true'));

      // Verify all 6 guide packs have zero static hardcoded 168 mentions
      for (const lang of ['en', 'vi', 'zh', 'th', 'lo', 'ru']) {
        const raw = fs.readFileSync(path.join(REPO_ROOT, `src/locales/packs/guide-${lang}.json`), 'utf8');
        assert.equal(raw.includes('168'), false, `guide-${lang}.json must not contain hardcoded 168`);
      }
    });

    // -------------------------------------------------------------------------
    // T6: SQL probe_* filter before LIMIT, Pure-ASCII ledger localization, UI contracts & ceilings
    // -------------------------------------------------------------------------
    await runTest('T6: hybrid_search_service filters synthetic probes in SQL before LIMIT, ledger notes localize cleanly, and UI/ceiling contracts hold', async () => {
      assert.equal(isSyntheticProbeQuery('probe_live_123'), true);
      assert.equal(isSyntheticProbeQuery('zzz_no_such_product_audit_99'), true);
      assert.equal(isSyntheticProbeQuery('xyz_nonexistent_abc'), true);
      assert.equal(isSyntheticProbeQuery('Cursor Pro Key'), false);

      const blockedRec = await recordZeroResultSearch(db, 'probe_audit_smoke_137', 'software');
      assert.equal(blockedRec.recorded, false);

      // Seed 10 high-hit synthetic probes + 2 real queries directly into D1
      for (let i = 1; i <= 10; i++) {
        sqlite
          .prepare(
            `INSERT INTO zero_result_search_stats (query_hash, query_clean, hit_count, last_searched_at, created_at)
             VALUES (?, ?, 9999, ?, ?)`
          )
          .run(`hash_probe_${i}`, i % 2 === 0 ? `probe_noise_${i}` : `zzz_no_such_product_audit_${i}`, nowIso, nowIso);
      }
      await recordZeroResultSearch(db, 'Adobe Creative Cloud 1Y', 'software');
      await recordZeroResultSearch(db, 'JetBrains All Products Pack', 'software');

      const top5 = await listTopZeroResultDemand(db, 5);
      assert.equal(top5.length, 2, `SQL WHERE before LIMIT must still return the 2 real queries despite 10 higher-hit probes`);
      assert.ok(top5.every((r) => !isSyntheticProbeQuery(r.query_clean)));

      // Ledger localization (pure ASCII stripAccents — zero \uXXXX Vietnamese in widget source)
      const dict: Record<string, string> = {
        'admShellExt.defaultBalanceChangeNote': 'Account balance change',
        'admShellExt.ledgerOrderPayment': 'Order payment {code}',
        'admShellExt.ledgerRefundOrder': 'Order refund {code}',
        'admShellExt.ledgerRefund': 'Order refund',
        'admShellExt.ledgerDeposit': 'Wallet top-up',
        'admShellExt.ledgerWithdrawal': 'Wallet withdrawal',
      };
      const fakeT = (k: string, p?: Record<string, string | number>) =>
        (dict[k] || k).replace(/\{(\w+)\}/g, (_, m) => String(p?.[m] ?? ''));
      assert.equal(formatLocalizedLedgerNote('Thanh to\u00e1n \u0111\u01a1n h\u00e0ng ORD-8899', 'en', fakeT), 'Order payment ORD-8899');
      assert.equal(formatLocalizedLedgerNote('N\u1ea1p ti\u1ec1n SePay', 'en', fakeT), 'Wallet top-up');
      assert.equal(formatLocalizedLedgerNote('Custom admin adjustment', 'en', fakeT), 'Custom admin adjustment');

      const ledgerSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/components/RecentBalanceChangesWidget.tsx'), 'utf8');
      assert.ok(ledgerSrc.includes('stripAccents('));
      assert.equal(/\\u[0-9a-f]{4}/i.test(ledgerSrc), false, 'RecentBalanceChangesWidget must not contain \\uXXXX escapes');

      const floatSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/FloatingAnnouncement.tsx'), 'utf8');
      assert.ok(floatSrc.includes('floating-announcement-expand-pill') && floatSrc.includes('sm:w-auto'));
      assert.ok(floatSrc.includes('left-2.5 right-16 max-w-[292px]'));

      const kpiSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/components/AiMarketplaceKpiCard.tsx'), 'utf8');
      assert.ok(kpiSrc.includes('<span className="leading-tight">{t(\'aiKpis.disputeSla\')}</span>'));

      const adminCoreEn = fs.readFileSync(path.join(REPO_ROOT, 'src/locales/packs/admin-core-en.json'), 'utf8');
      for (const legacyTerm of ['giftcode inventory', '"Code Copies"', '"New Codes"', '"New Games"']) {
        assert.equal(adminCoreEn.includes(legacyTerm), false, `admin-core-en.json must not contain legacy label ${legacyTerm}`);
      }

      const envJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, '.agents/environment.json'), 'utf8'));
      assert.equal(envJson.install, 'npm ci --no-fund --no-audit');

      const appLines = fs.readFileSync(path.join(REPO_ROOT, 'src/App.tsx'), 'utf8').split(/\r?\n/).length;
      const workerLines = fs.readFileSync(path.join(REPO_ROOT, 'functions/_worker.ts'), 'utf8').split(/\r?\n/).length;
      assert.ok(appLines <= 1350, `src/App.tsx lines=${appLines} must stay <= 1350`);
      assert.ok(workerLines <= 3200, `functions/_worker.ts lines=${workerLines} must stay <= 3200`);
    });

    console.log(`\nALL ${passed}/${passed} SUITE #137 PRIORITY SECURITY + ACTIVE DEFENSE + GUIDE TOGGLE + LIVE UI TESTS PASSED!\n`);
  } finally {
    harness.raw.close();
  }
}

main().catch((err) => {
  console.error('\nSuite #137 FAILED:', err);
  process.exit(1);
});
