/**
 * Suite #134 - PLAN-11 Unified Full MCP/API Coverage & Granular Scope Toggles
 *
 * Covers all 4 PLAN-11 lanes end-to-end against real schema/d1_prod_schema.sql
 * via createProdSchemaD1Harness():
 *   - Lane 1: MCP annotations (22 Buyer, 22 Seller, 12 Admin), shared resources/list + resources/read + -32002,
 *             /.well-known/ucp (22 FX currencies, admin_endpoint, a2a_agent_card),
 *             public/.well-known/agent.json & public/openapi/{buyer,seller,admin}.json (OpenAPI 3.1.0),
 *             WebMCP 7 read-only tools, resolveUserAiEndpointPolicy guards.
 *   - Lane 2: Buyer MCP 22 tools, safe default preset gating (customer_messages, open_dispute, address_save),
 *             web PATCH /api/user/ai-keys/:id vs API-key 403 block, search_products(payment_country),
 *             create_direct_order (variant + 2-tier vouchers per_user_limit=1 & usage_limit=0 + UNIVERSAL_QR/MOMO/ALIPAY),
 *             create_bundle_direct_order payment_instructions, get_vault_item (REFUNDED mask + R2_FILE + REMOTE_MCP),
 *             bounty_board lifecycle + customer_messages 10/min rate cap.
 *   - Lane 3: Seller MCP 22 tools, READ_ONLY safe default (get_shop_intelligence_and_health query_clean/hit_count,
 *             unresolved Crypto/Alipay exceptions only, 0 secrets; blocks manage_digital_bundles(create) &
 *             seller_bounty_desk(submit_proposal)), PATCH /api/seller/api-keys/:id MEMBER_SESSION guard &
 *             granular CSV 'READ_ONLY,PRODUCTS' without escalating VOUCHERS/BUNDLES,
 *             FIXED_BUNDLE_PRICE maxPickTotal >30% Level-4 HITL SELLER_DEEP_BUNDLE_CREATE + atomic web approval,
 *             list_vault_codes masking, bulk_update_products strictly absent.
 *   - Lane 4: Admin MCP 12 tools, ADMIN_MCP_READ in hasScope(), TIER0_RESTRICTED_SCOPE_LIST === 28,
 *             ALL_API_SCOPES Rule 8 parity (ADMIN_MCP_READ, INVENTORY_FULL, STORE_PRODUCTS_FULL, REVIEW_ONLY; NO CRAWLER_WRITE),
 *             /api/mcp/admin auth rejection (unauth 401, wcg_ai_usr_* 403, wcg_sk_* 403),
 *             ADMIN_MCP_READ 6 read-only triage tools (incl. same-day ISO 'T' SLA breach) + 403 MISSING_SCOPE on 6 opt-in tools,
 *             opt-in scope unlocking, pine-game-store 403 PROTECTED_STORE across all 4 shop-targeting tools,
 *             zero wallet-adjust/payout tools, and repo ceiling invariants.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  MCP_PROTOCOL_VERSION,
  buildSharedPlatformMcpResources,
} from '../../functions/services/mcp_rpc_service';
import { SUPPORTED_FX_CURRENCIES } from '../../functions/services/fx_rate_service';
import { handleAgentProtocolRoutes } from '../../functions/routes/agent_protocol_routes';
import {
  BUYER_MCP_VISIBLE_TOOLS,
  handleBuyerMcpRequest,
} from '../../functions/routes/mcp_buyer_routes';
import {
  SELLER_MCP_TOOLS,
  handleSellerMcpRequest,
} from '../../functions/routes/mcp_seller_routes';
import {
  ADMIN_MCP_TOOLS,
  handleAdminMcpRoute,
} from '../../functions/routes/mcp_admin_routes';
import {
  generateUserAiApiKey,
  resolveUserAiEndpointPolicy,
} from '../../functions/services/user_ai_api_service';
import {
  generateStoreApiKey,
  hasSellerKeyScope,
  parseSellerKeyScopes,
} from '../../functions/services/store_api_service';
import {
  TIER0_RESTRICTED_SCOPE_LIST,
  computeSha256,
  hasScope,
} from '../../functions/services/mission_service';
import { handleUserAiApprovalsRoute } from '../../functions/services/agent_hitl_service';
import { ensureSchemaUpgrades } from '../../functions/services/d1_service';
import { createSignedToken } from '../../functions/services/auth_service';
import { encryptCode, hashCode } from '../../functions/services/marketplace_service';
import * as userAiKeyIdApi from '../../functions/api/user/ai-keys/[id]';
import * as sellerApiKeyIdApi from '../../functions/api/seller/api-keys/[id]';
import { registerStorefrontWebMcp } from '../../src/utils/webMcpRegistration';
import { ALL_SELLER_TABS } from '../../src/components/seller/sellerPortalTheme';

const REPO_ROOT = process.cwd();
const ORIGIN = 'https://universal-mall-shop.pages.dev';
const TEST_JWT_SECRET = 'plan11_suite134_jwt_secret_key_min_32_chars_01';
const TEST_CODE_KEY = 'plan11_suite134_aes256_marketplace_code_key_01';

let passed = 0;
let failed = 0;

async function runCheck(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    console.log(`  PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    console.error(err);
    failed++;
  }
}

function readRepo(rel: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
}

function makeRouteCtx(request: Request, env: any): any {
  const url = new URL(request.url);
  return {
    request,
    env,
    ctx: { waitUntil: () => {} },
    url,
    pathname: url.pathname,
    method: request.method.toUpperCase(),
  };
}

async function rpcCall(
  handler: (routeCtx: any) => Promise<Response | null>,
  endpointPath: string,
  env: any,
  headers: Record<string, string>,
  method: string,
  params: Record<string, any> = {},
  id: number | string = 1
): Promise<{ status: number; json: any }> {
  const req = new Request(`${ORIGIN}${endpointPath}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'CF-Connecting-IP': '198.51.100.42',
      'X-Device-Id': 'dev_plan11_suite134_01',
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
  const res = await handler(makeRouteCtx(req, env));
  assert.ok(res, `Handler returned null for ${endpointPath}`);
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

function parseToolPayload(rpcResp: { status: number; json: any }): { isError: boolean; data: any } {
  assert.equal(rpcResp.status, 200, `Expected HTTP 200 JSON-RPC envelope, got ${rpcResp.status}: ${JSON.stringify(rpcResp.json)}`);
  assert.ok(!rpcResp.json?.error, `Unexpected JSON-RPC protocol error: ${JSON.stringify(rpcResp.json?.error)}`);
  const result = rpcResp.json?.result;
  assert.ok(result, `Missing JSON-RPC result: ${JSON.stringify(rpcResp.json)}`);
  const isError = Boolean(result.isError);
  const data = result.structuredContent ?? JSON.parse(result.content?.[0]?.text || '{}');
  return { isError, data };
}

function assertAnnotationsValid(tools: any[], expectedCount: number, portalLabel: string): void {
  assert.equal(tools.length, expectedCount, `${portalLabel} tools/list expected ${expectedCount}, got ${tools.length}`);
  for (const t of tools) {
    assert.ok(t.annotations && typeof t.annotations === 'object', `${portalLabel} tool "${t.name}" missing annotations`);
    assert.equal(typeof t.annotations.title, 'string', `${portalLabel} tool "${t.name}" missing annotations.title`);
    assert.ok(t.annotations.title.trim().length > 0, `${portalLabel} tool "${t.name}" empty annotations.title`);
    assert.equal(typeof t.annotations.readOnlyHint, 'boolean', `${portalLabel} tool "${t.name}" readOnlyHint must be boolean`);
    assert.equal(typeof t.annotations.destructiveHint, 'boolean', `${portalLabel} tool "${t.name}" destructiveHint must be boolean`);
    assert.equal(typeof t.annotations.idempotentHint, 'boolean', `${portalLabel} tool "${t.name}" idempotentHint must be boolean`);
    assert.equal(typeof t.annotations.openWorldHint, 'boolean', `${portalLabel} tool "${t.name}" openWorldHint must be boolean`);
  }
}

async function seedUnifiedFixture() {
  const { db, raw } = createProdSchemaD1Harness();
  raw.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0044_schema_fixes_affiliate_ai_disputes')").run();
  await ensureSchemaUpgrades(db);
  const env: any = {
    DB: db,
    JWT_SECRET: TEST_JWT_SECRET,
    MARKETPLACE_CODE_KEY: TEST_CODE_KEY,
  };

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const pastIso = new Date(nowMs - 3600 * 1000).toISOString();
  const futureIso = new Date(nowMs + 14 * 86400 * 1000).toISOString();

  // Enable pick_bundle digital feature flag (authoritative system_settings row)
  raw
    .prepare(
      `INSERT OR REPLACE INTO system_settings (key, value, updated_at)
       VALUES ('digital_feature.pick_bundle', ?, ?)`
    )
    .run(
      JSON.stringify({
        enabled: true,
        version: 1,
        config: { max_pick_count: 10, allow_voucher_stacking: true },
      }),
      nowIso
    );

  // Enable 2-tier voucher policy (shop + platform stacking allowed)
  raw
    .prepare(
      `INSERT OR REPLACE INTO system_settings (key, value, updated_at)
       VALUES ('wcg_voucher_policy_v1', ?, ?)`
    )
    .run(
      JSON.stringify({
        allow_stacking_shop_and_platform: true,
        allow_seller_vouchers: true,
        allow_platform_vouchers: true,
      }),
      nowIso
    );

  // Seed members
  const insertMember = raw.prepare(
    `INSERT INTO members (id, username, display_name, full_name, email, password_hash, role, balance, status, trust_score, created_at)
     VALUES (?, ?, ?, ?, ?, 'hash_placeholder', ?, 500000, 'ACTIVE', 95, ?)`
  );
  insertMember.run('mem_p11_buyer1', 'p11_buyer1', 'Buyer One', 'Buyer One', 'buyer1@example.com', 'USER', nowIso);
  insertMember.run('mem_p11_buyer2', 'p11_buyer2', 'Buyer Two', 'Buyer Two', 'buyer2@example.com', 'USER', nowIso);
  insertMember.run('mem_p11_buyer3', 'p11_buyer3', 'Buyer Three', 'Buyer Three', 'buyer3@example.com', 'USER', nowIso);
  insertMember.run('mem_p11_seller_th', 'p11_seller_th', 'Thai Shop Owner', 'Thai Shop Owner', 'seller_th@example.com', 'USER', nowIso);
  insertMember.run('mem_p11_seller_vn', 'p11_seller_vn', 'VN Shop Owner', 'VN Shop Owner', 'seller_vn@example.com', 'USER', nowIso);
  insertMember.run('mem_p11_seller_pend', 'p11_seller_pend', 'Pending Shop Owner', 'Pending Shop Owner', 'seller_pend@example.com', 'USER', nowIso);
  insertMember.run('mem_p11_flagship', 'p11_flagship', 'Flagship Owner', 'Flagship Owner', 'flagship@example.com', 'ADMIN', nowIso);

  // Seed sellers:
  // 1. sel_th: ACTIVE MCP-eligible international shop with Universal QR (THB/PromptPay) + MoMo + Alipay
  // 2. sel_vn: ACTIVE MCP-eligible VN SePay-only shop
  // 3. sel_pending: PENDING shop for Admin MCP moderation
  // 4. sel_flagship: Protected flagship store ('pine-game-store')
  const insertSeller = raw.prepare(
    `INSERT INTO sellers (
       id, owner_member_id, name, slug, status, reputation_score, mcp_eligible,
       available_balance_core, pending_balance_core, withdrawn_balance_core,
       is_vacation, fraud_banned, bank_name, bank_account, bank_account_name,
       created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?)`
  );
  insertSeller.run(
    'sel_th',
    'mem_p11_seller_th',
    'Siam Digital Vault',
    'siam-digital-vault',
    'ACTIVE',
    96,
    1,
    120000,
    80000,
    50000,
    null,
    null,
    null,
    nowIso,
    nowIso
  );
  insertSeller.run(
    'sel_vn',
    'mem_p11_seller_vn',
    'Saigon Key Studio',
    'saigon-key-studio',
    'ACTIVE',
    94,
    1,
    90000,
    40000,
    10000,
    'MBBank',
    '0123456789',
    'SAIGON KEY STUDIO',
    nowIso,
    nowIso
  );
  insertSeller.run(
    'sel_pending',
    'mem_p11_seller_pend',
    'New Indie Store',
    'new-indie-store',
    'PENDING',
    80,
    0,
    0,
    0,
    0,
    null,
    null,
    null,
    nowIso,
    nowIso
  );
  insertSeller.run(
    'sel_flagship',
    'mem_p11_flagship',
    'Pine Official Store',
    'pine-game-store',
    'ACTIVE',
    100,
    1,
    0,
    0,
    0,
    'VCB',
    '999888777',
    'PINE OFFICIAL',
    nowIso,
    nowIso
  );

  // Seed >= 3 distinct buyer completed orders for sel_th & sel_vn so evaluateAndSyncSellerMcpTrust stays eligible
  const insertHistOrder = raw.prepare(
    `INSERT INTO seller_orders (
       id, order_code, buyer_member_id, seller_id, product_id, product_name,
       price_core, delivered_code, status, payment_method, payment_channel, product_type,
       created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, 'Seed Completed Item', 50000, 'SEED-CODE', 'COMPLETED', 'CORE', 'CORE', 'digital', ?, ?)`
  );
  for (const [idx, buyerId] of ['mem_p11_buyer1', 'mem_p11_buyer2', 'mem_p11_buyer3'].entries()) {
    insertHistOrder.run(`ord_hist_th_${idx}`, `HIST-TH-${idx}`, buyerId, 'sel_th', 'sp_th_1', pastIso, pastIso);
    insertHistOrder.run(`ord_hist_vn_${idx}`, `HIST-VN-${idx}`, buyerId, 'sel_vn', 'sp_vn_1', pastIso, pastIso);
  }

  // Seed gateways for sel_th (Universal QR THB PromptPay + MoMo is_active=1 + Alipay is_active=1 + Crypto config)
  raw
    .prepare(
      `INSERT INTO seller_qr_gateways (
         id, seller_id, shop_id, provider_code, preset_code, engine_type, display_label,
         settlement_currency, match_mode, public_account_json, is_enabled, admin_locked,
         priority_order, created_at, updated_at
       ) VALUES (?, 'sel_th', 'sel_th', 'LOCAL_PROMPTPAY', '', 'LOCAL_EMVCO', 'Thai PromptPay',
         'THB', 'EXACT_AMOUNT_ONLY', ?, 1, 0, 10, ?, ?)`
    )
    .run(
      'gw_th_promptpay',
      JSON.stringify({ proxy_type: 'MOBILE', proxy_value: '0812345678', merchant_name: 'SIAM DIGITAL' }),
      nowIso,
      nowIso
    );

  raw
    .prepare(
      `INSERT INTO seller_momo_config (
         seller_id, shop_id, partner_code, access_key_encrypted, secret_key_encrypted,
         environment, is_active, admin_locked, connection_verified, fee_debt_core, created_at, updated_at
       ) VALUES ('sel_th', 'sel_th', 'MOMO_PARTNER_TEST', 'enc_momo_access_secret_001', 'enc_momo_secret_val_001',
         'sandbox', 1, 0, 1, 0, ?, ?)`
    )
    .run(nowIso, nowIso);

  raw
    .prepare(
      `INSERT INTO seller_alipay_config (
         seller_id, shop_id, provider_mode, app_id, merchant_id, private_key_encrypted,
         webhook_secret_encrypted, settlement_currency, environment, is_active, admin_locked,
         connection_verified, fee_debt_core, created_at, updated_at
       ) VALUES ('sel_th', 'sel_th', 'STRIPE_ALIPAY', 'app_alipay_01', 'merch_alipay_01',
         'enc_alipay_private_secret_001', 'enc_alipay_wh_secret_001', 'CNY', 'sandbox', 1, 0, 1, 0, ?, ?)`
    )
    .run(nowIso, nowIso);

  raw
    .prepare(
      `INSERT INTO seller_crypto_config (
         seller_id, shop_id, provider, api_key_encrypted, ipn_secret_encrypted,
         is_active, admin_locked, connection_verified, fee_debt_core, created_at, updated_at
       ) VALUES ('sel_th', 'sel_th', 'NOWPAYMENTS', 'enc_crypto_api_secret_001', 'enc_crypto_wh_secret_001',
         1, 0, 1, 0, ?, ?)`
    )
    .run(nowIso, nowIso);

  // Seed SePay config for sel_vn so VN payment_country resolves cleanly to VN
  raw
    .prepare(
      `INSERT INTO seller_sepay_configs (
         seller_id, bank_name, account_number, account_holder, webhook_key_hash,
         payment_prefix, is_enabled, admin_locked, connection_verified, fee_debt_core, created_at, updated_at
       ) VALUES ('sel_vn', 'MBBank', '0123456789', 'SAIGON KEY STUDIO', 'sepay_hash_vn_01',
         'SKS', 1, 0, 1, 0, ?, ?)`
    )
    .run(nowIso, nowIso);

  // Seed Crypto & Alipay transactions for sel_th: 1 unresolved + 1 resolved each (verifying resolved_at IS NULL count = 1)
  raw
    .prepare(
      `INSERT INTO seller_crypto_transactions (
         id, shop_id, provider, amount_vnd, gateway_trans_id, status, exception_code, resolved_at, created_at
       ) VALUES
         ('ctx_unres', 'sel_th', 'NOWPAYMENTS', 100000, 'gw_ctx_1', 'EXCEPTION', 'UNDERPAID', NULL, ?),
         ('ctx_res',   'sel_th', 'NOWPAYMENTS', 100000, 'gw_ctx_2', 'RESOLVED',  'UNDERPAID', ?, ?)`
    )
    .run(nowIso, nowIso, nowIso);

  raw
    .prepare(
      `INSERT INTO seller_alipay_transactions (
         id, shop_id, provider_mode, amount_vnd, gateway_trans_id, status, exception_code, resolved_at, created_at
       ) VALUES
         ('atx_unres', 'sel_th', 'STRIPE_ALIPAY', 100000, 'gw_atx_1', 'EXCEPTION', 'AMOUNT_MISMATCH', NULL, ?),
         ('atx_res',   'sel_th', 'STRIPE_ALIPAY', 100000, 'gw_atx_2', 'RESOLVED',  'AMOUNT_MISMATCH', ?, ?)`
    )
    .run(nowIso, nowIso, nowIso);

  // Seed zero_result_search_stats for Lane 3 & Lane 4
  raw
    .prepare(
      `INSERT INTO zero_result_search_stats (query_hash, query_clean, category_hint, hit_count, last_searched_at, created_at)
       VALUES ('qhash_cursor_pro', 'cursor pro team seat', 'ai_tools', 42, ?, ?)`
    )
    .run(nowIso, nowIso);

  // Seed products:
  // - sp_th_1 (AUTO_VAULT with 2 variants: Standard 120k, Enterprise 220k)
  // - sp_th_2 (AUTO_VAULT 100k for bundle)
  // - sp_th_3 (AUTO_VAULT 50k for FIXED_BUNDLE_PRICE maxPickTotal test)
  // - sp_th_r2 (R2_FILE 80k)
  // - sp_th_rmcp (REMOTE_MCP 90k)
  // - sp_vn_1 (AUTO_VAULT 110k on VN-only shop)
  // - sp_pending_mod (PENDING on sel_th for Admin MCP moderate_product_listing)
  // - sp_flagship (PENDING on pine-game-store for 403 PROTECTED_STORE test)
  const insertProduct = raw.prepare(
    `INSERT INTO seller_products (
       id, seller_id, game_slug, game_name, name, cover_url, price_core, stock_quantity,
       status, is_paused, product_type, industry_id, fulfillment_mode, warranty_hours,
       variants_json, sku, created_at, updated_at
     ) VALUES (?, ?, 'universal-digital', 'Software', ?, '/package-placeholder.svg', ?, ?, ?, 0, 'digital', 'software_keys', ?, 24, ?, ?, ?, ?)`
  );
  insertProduct.run(
    'sp_th_1',
    'sel_th',
    'Thai Cloud IDE Key',
    120000,
    10,
    'APPROVED',
    'AUTO_VAULT',
    JSON.stringify([
      { id: 'v_std', label: 'Standard 1M', price_core: 120000, stock_quantity: 5 },
      { id: 'v_ent', label: 'Enterprise 1Y', price_core: 200000, stock_quantity: 5 },
    ]),
    'SKU-TH-1',
    nowIso,
    nowIso
  );
  insertProduct.run('sp_th_2', 'sel_th', 'Thai Dev Pack B', 100000, 10, 'APPROVED', 'AUTO_VAULT', null, 'SKU-TH-2', nowIso, nowIso);
  insertProduct.run('sp_th_3', 'sel_th', 'Thai Starter Pack C', 50000, 10, 'APPROVED', 'AUTO_VAULT', null, 'SKU-TH-3', nowIso, nowIso);
  insertProduct.run('sp_th_r2', 'sel_th', 'R2 Design Kit', 80000, 10, 'APPROVED', 'R2_FILE', null, 'SKU-TH-R2', nowIso, nowIso);
  insertProduct.run('sp_th_rmcp', 'sel_th', 'Remote MCP Agent Seat', 90000, 10, 'APPROVED', 'REMOTE_MCP', null, 'SKU-TH-RMCP', nowIso, nowIso);
  insertProduct.run('sp_vn_1', 'sel_vn', 'Vietnam Office License', 110000, 10, 'APPROVED', 'AUTO_VAULT', null, 'SKU-VN-1', nowIso, nowIso);
  insertProduct.run('sp_pending_mod', 'sel_th', 'Pending Review Software', 75000, 5, 'PENDING', 'AUTO_VAULT', null, 'SKU-PEND-1', nowIso, nowIso);
  insertProduct.run('sp_flagship', 'sel_flagship', 'Flagship Exclusive Pass', 99000, 5, 'PENDING', 'AUTO_VAULT', null, 'SKU-FLAG-1', nowIso, nowIso);

  // Seed IN_STOCK encrypted vault codes for sp_th_1 (8 codes) & sp_th_2 (4 codes) & sp_vn_1 (2 codes)
  const insertCode = raw.prepare(
    `INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, code_hash, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'IN_STOCK', ?, ?)`
  );
  for (let i = 1; i <= 8; i++) {
    const plain = `SECRET-TH1-CODE-000${i}`;
    const enc = await encryptCode(plain, TEST_CODE_KEY);
    const h = await hashCode(plain);
    insertCode.run(`sc_th1_${i}`, 'sel_th', 'sp_th_1', enc, h, nowIso, nowIso);
  }
  for (let i = 1; i <= 4; i++) {
    const plain = `SECRET-TH2-CODE-000${i}`;
    const enc = await encryptCode(plain, TEST_CODE_KEY);
    const h = await hashCode(plain);
    insertCode.run(`sc_th2_${i}`, 'sel_th', 'sp_th_2', enc, h, nowIso, nowIso);
  }
  for (let i = 1; i <= 2; i++) {
    const plain = `SECRET-VN1-CODE-000${i}`;
    const enc = await encryptCode(plain, TEST_CODE_KEY);
    const h = await hashCode(plain);
    insertCode.run(`sc_vn1_${i}`, 'sel_vn', 'sp_vn_1', enc, h, nowIso, nowIso);
  }

  // Seed active digital bundle campaign on sel_th for create_bundle_direct_order
  raw
    .prepare(
      `INSERT INTO digital_bundle_campaigns (
         id, seller_id, title_vi, title_en, description_vi, description_en,
         required_pick_count, discount_type, discount_value, allow_voucher_stacking,
         max_uses_per_buyer, total_quota, used_count, status, version, created_at, updated_at
       ) VALUES ('dbnd_th_active', 'sel_th', 'Combo 2 Dev Tools', 'Combo 2 Dev Tools', '', '',
         2, 'PERCENT', 15, 0, 5, 50, 0, 'ACTIVE', 1, ?, ?)`
    )
    .run(nowIso, nowIso);
  raw
    .prepare(
      `INSERT INTO digital_bundle_items (id, campaign_id, seller_id, product_id, variant_key, max_qty_per_bundle, sort_order, is_active, created_at)
       VALUES
         ('dbi_th_1', 'dbnd_th_active', 'sel_th', 'sp_th_1', '', 1, 0, 1, ?),
         ('dbi_th_2', 'dbnd_th_active', 'sel_th', 'sp_th_2', '', 1, 1, 1, ?)`
    )
    .run(nowIso, nowIso);

  // Seed 2-tier vouchers:
  // - Shop voucher THSHOP20K: admin_status='APPROVED', per_user_limit=1, usage_limit=100, FIXED 20k
  // - Platform voucher MALL15K: per_user_limit=1, usage_limit=100, FIXED 15k
  // - Platform voucher UNLIM10K: per_user_limit=5, usage_limit=0 (unlimited!), FIXED 10k
  // - Pending shop voucher PENDVCH10 on sel_th + flagship voucher FLAGVCH10 on pine-game-store
  raw
    .prepare(
      `INSERT INTO seller_vouchers (
         id, seller_id, code, title, discount_type, discount_value, min_order_core,
         usage_limit, used_count, per_user_limit, is_active, admin_status, expires_at, created_at
       ) VALUES
         ('sv_th_ok',   'sel_th',       'THSHOP20K', 'Shop 20K Off',    'FIXED', 20000, 50000, 100, 0, 1, 1, 'APPROVED', ?, ?),
         ('sv_th_pend', 'sel_th',       'PENDVCH10', 'Pending Voucher', 'FIXED', 10000, 50000, 100, 0, 1, 1, 'PENDING',  ?, ?),
         ('sv_flag',    'sel_flagship', 'FLAGVCH10', 'Flagship Voucher','FIXED', 10000, 50000, 100, 0, 1, 1, 'PENDING',  ?, ?)`
    )
    .run(futureIso, nowIso, futureIso, nowIso, futureIso, nowIso);

  raw
    .prepare(
      `INSERT INTO vouchers (
         id, code, voucher_type, discount_type, discount_value, min_order_amount,
         usage_limit, usage_count, is_active, start_date, end_date, per_user_limit, created_at
       ) VALUES
         ('pv_mall_1',  'MALL15K',  'DISCOUNT', 'FIXED', 15000, 50000, 100, 0, 1, ?, ?, 1, ?),
         ('pv_unlim_0', 'UNLIM10K', 'DISCOUNT', 'FIXED', 10000, 50000,   0, 0, 1, ?, ?, 5, ?)`
    )
    .run(pastIso, futureIso, nowIso, pastIso, futureIso, nowIso);

  // Seed orders for get_vault_item & open_dispute tests:
  // 1. ord_refunded (REFUNDED with non-empty delivered_code to verify masking!)
  // 2. ord_r2 (DELIVERED R2_FILE + ACTIVE digital_file_grant)
  // 3. ord_rmcp (DELIVERED REMOTE_MCP + seller_mcp_endpoints + seller_billing_subscriptions)
  // 4. ord_disp_target (DELIVERED order eligible for open_dispute)
  raw
    .prepare(
      `INSERT INTO seller_orders (
         id, order_code, buyer_member_id, seller_id, product_id, product_name,
         price_core, delivered_code, status, payment_method, payment_channel, product_type,
         created_at, updated_at
       ) VALUES
         ('ord_refunded',    'UM-REF-01',  'mem_p11_buyer1', 'sel_th', 'sp_th_1',    'Thai Cloud IDE Key',     120000, 'MUST-NEVER-LEAK-CODE', 'REFUNDED',  'CORE', 'CORE', 'digital', ?, ?),
         ('ord_r2',          'UM-R2-01',   'mem_p11_buyer1', 'sel_th', 'sp_th_r2',   'R2 Design Kit',           80000, NULL,                   'DELIVERED', 'CORE', 'CORE', 'digital', ?, ?),
         ('ord_rmcp',        'UM-RMCP-01', 'mem_p11_buyer1', 'sel_th', 'sp_th_rmcp', 'Remote MCP Agent Seat',   90000, 'RMCP-LEASE-TOK-01',    'DELIVERED', 'CORE', 'CORE', 'digital', ?, ?),
         ('ord_disp_target', 'UM-DISP-01', 'mem_p11_buyer1', 'sel_th', 'sp_th_1',    'Thai Cloud IDE Key',     120000, 'DISP-CODE-01',         'DELIVERED', 'CORE', 'CORE', 'digital', ?, ?)`
    )
    .run(nowIso, nowIso, nowIso, nowIso, nowIso, nowIso, nowIso, nowIso);

  raw
    .prepare(
      `INSERT INTO seller_product_releases (
         id, product_id, seller_id, version, file_name, r2_key, content_type,
         file_size_bytes, sha256_hex, status, created_at, updated_at
       ) VALUES ('rel_p11_1', 'sp_th_r2', 'sel_th', '1.0.0', 'kit.zip', 'sellers/sel_th/kit.zip', 'application/zip', 8192, 'sha256hex01', 'ACTIVE', ?, ?)`
    )
    .run(nowIso, nowIso);

  raw
    .prepare(
      `INSERT INTO digital_file_grants (
         id, order_id, product_id, seller_id, buyer_member_id, release_id,
         max_downloads, download_count, status, created_at, updated_at
       ) VALUES ('dfg_p11_1', 'ord_r2', 'sp_th_r2', 'sel_th', 'mem_p11_buyer1', 'rel_p11_1', 5, 0, 'ACTIVE', ?, ?)`
    )
    .run(nowIso, nowIso);

  raw
    .prepare(
      `INSERT INTO seller_mcp_endpoints (
         id, seller_id, endpoint_url, secret_encrypted, status, last_verified_at, created_at, updated_at
       ) VALUES ('sme_th_1', 'sel_th', 'https://mcp.siam-digital.example/rpc', 'enc_remote_mcp_secret', 'VERIFIED', ?, ?, ?)`
    )
    .run(nowIso, nowIso, nowIso);

  raw
    .prepare(
      `INSERT INTO seller_billing_subscriptions (
         id, seller_id, buyer_member_id, product_id, origin_order_id, origin_order_code,
         billing_mode, interval_hours, unit_price_core, status,
         current_period_start, current_period_end, next_due_at, created_at, updated_at
       ) VALUES ('sbs_rmcp_1', 'sel_th', 'mem_p11_buyer1', 'sp_th_rmcp', 'ord_rmcp', 'UM-RMCP-01',
         'PREPAID_CYCLE', 24, 90000, 'ACTIVE', ?, ?, ?, ?, ?)`
    )
    .run(nowIso, futureIso, futureIso, nowIso, nowIso);

  // Seed Admin moderation fixtures:
  // - Same-day ISO 'T' SLA-breached dispute (10 minutes ago in ISO 'YYYY-MM-DDTHH:MM:SS.sssZ' format!)
  const sameDayBreachIso = new Date(nowMs - 10 * 60 * 1000).toISOString();
  raw
    .prepare(
      `INSERT INTO seller_disputes (
         id, order_id, buyer_member_id, seller_id, reason, detail, status,
         seller_sla_deadline_at, created_at, updated_at
       ) VALUES ('sd_sla_same_day', 'ord_hist_th_0', 'mem_p11_buyer2', 'sel_th', 'CODE_INVALID',
         'Code failed activation check', 'OPEN', ?, ?, ?)`
    )
    .run(sameDayBreachIso, pastIso, nowIso);

  // - Pending product review + risk_review_queue items (normal shop + flagship pine-game-store)
  raw
    .prepare(
      `INSERT INTO product_reviews (
         id, product_id, user_id, user_name, rating, comment, status, created_at
       ) VALUES ('rev_pend_1', 'sp_th_1', 'mem_p11_buyer2', 'Buyer Two', 5, 'Fast automated key delivery', 'pending', ?)`
    )
    .run(nowIso);

  raw
    .prepare(
      `INSERT INTO shop_risk_assessments (seller_id, risk_score, risk_tier, updated_at)
       VALUES ('sel_th', 25, 'WATCH', ?), ('sel_flagship', 5, 'SAFE', ?)`
    )
    .run(nowIso, nowIso);

  raw
    .prepare(
      `INSERT INTO risk_review_queue (id, seller_id, risk_tier, risk_score, status, review_note, created_at, updated_at)
       VALUES
         ('rrq_normal_1',   'sel_th',       'WATCH', 25, 'PENDING', 'Routine velocity check', ?, ?),
         ('rrq_flagship_1', 'sel_flagship', 'SAFE',   5, 'PENDING', 'False positive test',    ?, ?)`
    )
    .run(nowIso, nowIso, nowIso, nowIso);

  raw
    .prepare(
      `INSERT INTO ip_copyright_reports (
         id, reporter_member_id, reporter_email, product_id, seller_id, claim_type, description, status, created_at, updated_at
       ) VALUES ('ipcr_1', 'mem_p11_buyer2', 'buyer2@example.com', 'sp_th_1', 'sel_th', 'IP_COPYRIGHT_REPORT', 'Sample open IP notice', 'OPEN', ?, ?)`
    )
    .run(nowIso, nowIso);

  // Seed Buyer Personal AI Key with Safe Default Preset: ['profile', 'shopping', 'digital', 'sponsored_read']
  const buyerKeyGen = await generateUserAiApiKey('mem_p11_buyer1');
  const buyerKeyId = 'uak_p11_safe_default';
  raw
    .prepare(
      `INSERT INTO user_ai_api_keys (
         id, member_id, name, key_hash, key_prefix, scopes, wallet_permissions,
         daily_spend_limit, daily_spent_today, daily_spent_date, daily_withdraw_limit, daily_withdrawn_today,
         max_devices, min_seller_trust_score, is_active, call_count, created_at, updated_at
       ) VALUES (?, 'mem_p11_buyer1', 'Safe Buyer Key', ?, ?, ?, ?, 2000000, 0, '', 0, 0, 5, 0, 1, 0, ?, ?)`
    )
    .run(
      buyerKeyId,
      buyerKeyGen.keyHash,
      buyerKeyGen.keyPrefix,
      JSON.stringify(['profile', 'shopping', 'digital', 'sponsored_read']),
      JSON.stringify({
        payment_enabled: false,
        auto_approve_pay: false,
        wallet_view: false,
        wallet_deposit: false,
        wallet_pay: false,
        seller_withdraw: false,
        per_order_spend_limit: 0,
      }),
      nowIso,
      nowIso
    );

  // Seed Seller Store API Key (default READ_ONLY) + Granular Write Key (READ_ONLY,PRODUCTS,CODES,BUNDLES,BOUNTIES)
  const sellerReadGen = generateStoreApiKey('sel_th');
  const sellerReadHash = await computeSha256(sellerReadGen.rawKey);
  const sellerReadKeyId = 'sak_p11_readonly';
  raw
    .prepare(
      `INSERT INTO seller_api_keys (id, seller_id, name, key_hash, key_prefix, scope, max_devices, is_active, call_count, created_at)
       VALUES (?, 'sel_th', 'Seller ReadOnly Default', ?, ?, 'READ_ONLY', 5, 1, 0, ?)`
    )
    .run(sellerReadKeyId, sellerReadHash, sellerReadGen.keyPrefix, nowIso);

  const sellerBundleGen = generateStoreApiKey('sel_th');
  const sellerBundleHash = await computeSha256(sellerBundleGen.rawKey);
  const sellerBundleKeyId = 'sak_p11_bundles_codes';
  raw
    .prepare(
      `INSERT INTO seller_api_keys (id, seller_id, name, key_hash, key_prefix, scope, max_devices, is_active, call_count, created_at)
       VALUES (?, 'sel_th', 'Seller Bundles & Codes', ?, ?, 'READ_ONLY,CODES,BUNDLES', 5, 1, 0, ?)`
    )
    .run(sellerBundleKeyId, sellerBundleHash, sellerBundleGen.keyPrefix, nowIso);

  // Seed Admin MCP API Key (default ADMIN_MCP_READ) in mission_ai_api_keys (dynamic runtime raw key -> Rule 10 safe)
  const adminRandBytes = new Uint8Array(18);
  crypto.getRandomValues(adminRandBytes);
  const adminRandHex = Array.from(adminRandBytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const adminReadRawKey = `adm_mcp_test_${adminRandHex}`;
  const adminReadHash = await computeSha256(adminReadRawKey);
  const adminKeyId = 'mak_p11_admin_read';
  raw
    .prepare(
      `INSERT INTO mission_ai_api_keys (id, key_name, key_prefix, api_key_hash, raw_key, scope, is_active, created_at)
       VALUES (?, 'Admin MCP ReadOnly Key', 'adm_mcp_****', ?, '', 'ADMIN_MCP_READ', 1, ?)`
    )
    .run(adminKeyId, adminReadHash, nowIso);

  const buyerWebToken = await createSignedToken('mem_p11_buyer1', TEST_JWT_SECRET);
  const sellerThWebToken = await createSignedToken('mem_p11_seller_th', TEST_JWT_SECRET);

  return {
    db,
    raw,
    env,
    buyerKeyId,
    buyerRawKey: buyerKeyGen.rawKey,
    buyerWebToken,
    sellerReadKeyId,
    sellerReadRawKey: sellerReadGen.rawKey,
    sellerBundleKeyId,
    sellerBundleRawKey: sellerBundleGen.rawKey,
    sellerThWebToken,
    adminKeyId,
    adminReadRawKey,
  };
}

async function main() {
  console.log('=== Suite #134: PLAN-11 Unified 3-Portal MCP/API Coverage & Granular Scope Toggles ===');
  const fixture = await seedUnifiedFixture();
  const {
    raw,
    env,
    buyerKeyId,
    buyerRawKey,
    buyerWebToken,
    sellerReadKeyId,
    sellerReadRawKey,
    sellerBundleRawKey,
    sellerThWebToken,
    adminKeyId,
    adminReadRawKey,
  } = fixture;

  try {
    // =========================================================================
    // LANE 1: Core Protocol, Annotations, Resources, UCP, A2A, OpenAPI, WebMCP, Policy Guards
    // =========================================================================
    await runCheck('L1.1: MCP annotations on all 3 portals (22 Buyer, 22 Seller, 12 Admin)', async () => {
      assert.equal(BUYER_MCP_VISIBLE_TOOLS.length, 22);
      assert.equal(SELLER_MCP_TOOLS.length, 22);
      assert.equal(ADMIN_MCP_TOOLS.length, 12);

      const buyerList = await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/list');
      assert.equal(buyerList.status, 200);
      assertAnnotationsValid(buyerList.json?.result?.tools || [], 22, 'Buyer MCP');

      const sellerList = await rpcCall(handleSellerMcpRequest, '/api/mcp/seller', env, { 'X-Store-Key': sellerReadRawKey }, 'tools/list');
      assert.equal(sellerList.status, 200);
      assertAnnotationsValid(sellerList.json?.result?.tools || [], 22, 'Seller MCP');

      const adminList = await rpcCall(handleAdminMcpRoute, '/api/mcp/admin', env, { 'X-Admin-Key': adminReadRawKey }, 'tools/list');
      assert.equal(adminList.status, 200);
      assertAnnotationsValid(adminList.json?.result?.tools || [], 12, 'Admin MCP');
    });

    await runCheck('L1.2: MCP resources/list + resources/read (4 URIs + -32002 unknown) across all 3 portals', async () => {
      const expectedUris = [
        'mall://catalog/categories',
        'mall://guides/ai-quickstart',
        'mall://policies/terms-v3',
        'mall://ucp/manifest',
      ];
      assert.deepEqual(
        buildSharedPlatformMcpResources(ORIGIN).map((r) => r.uri),
        expectedUris
      );

      const portals: Array<{
        label: string;
        handler: (ctx: any) => Promise<Response | null>;
        path: string;
        headers: Record<string, string>;
      }> = [
        { label: 'Buyer', handler: handleBuyerMcpRequest, path: '/api/mcp/buyer', headers: { 'X-User-AI-Key': buyerRawKey } },
        { label: 'Seller', handler: handleSellerMcpRequest, path: '/api/mcp/seller', headers: { 'X-Store-Key': sellerReadRawKey } },
        { label: 'Admin', handler: handleAdminMcpRoute, path: '/api/mcp/admin', headers: { 'X-Admin-Key': adminReadRawKey } },
      ];

      for (const p of portals) {
        const initRes = await rpcCall(p.handler, p.path, env, p.headers, 'initialize');
        assert.equal(initRes.json?.result?.protocolVersion, MCP_PROTOCOL_VERSION);
        assert.ok(initRes.json?.result?.capabilities?.resources, `${p.label} initialize missing resources capability`);

        const listRes = await rpcCall(p.handler, p.path, env, p.headers, 'resources/list');
        const uris = (listRes.json?.result?.resources || []).map((r: any) => r.uri);
        assert.deepEqual(uris, expectedUris, `${p.label} resources/list URIs mismatch`);

        for (const uri of expectedUris) {
          const readRes = await rpcCall(p.handler, p.path, env, p.headers, 'resources/read', { uri });
          const content = readRes.json?.result?.contents?.[0];
          assert.equal(content?.uri, uri, `${p.label} resources/read mismatch for ${uri}`);
          assert.ok(typeof content?.text === 'string' && content.text.length > 40, `${p.label} empty content for ${uri}`);
          if (uri === 'mall://catalog/categories') {
            const parsed = JSON.parse(content.text);
            assert.ok(Array.isArray(parsed.categories) && parsed.categories.length === 10);
          }
          if (uri === 'mall://ucp/manifest') {
            const parsed = JSON.parse(content.text);
            assert.equal(parsed?.ucp?.payment?.currencies?.length, 22);
          }
        }

        const missingRes = await rpcCall(p.handler, p.path, env, p.headers, 'resources/read', { uri: 'mall://unknown/missing' });
        assert.equal(missingRes.json?.error?.code, -32002, `${p.label} unknown resource must return -32002`);
      }
    });

    await runCheck('L1.3: /.well-known/ucp (22 FX, admin_endpoint, a2a_agent_card), agent.json, OpenAPI 3.1.0, WebMCP 7 tools & endpoint policies', async () => {
      assert.equal(SUPPORTED_FX_CURRENCIES.length, 22);
      const ucpReq = new Request(`${ORIGIN}/.well-known/ucp`, { method: 'GET' });
      const ucpRes = await handleAgentProtocolRoutes(makeRouteCtx(ucpReq, env));
      assert.ok(ucpRes && ucpRes.status === 200);
      const ucpJson: any = await ucpRes.json();
      assert.equal(ucpJson?.ucp?.payment?.currencies?.length, 22);
      assert.equal(ucpJson?.ucp?.a2a_agent_card, `${ORIGIN}/.well-known/agent.json`);
      assert.equal(ucpJson?.ucp?.services?.['dev.ucp.shopping']?.mcp?.admin_endpoint, `${ORIGIN}/api/mcp/admin`);
      assert.equal(ucpJson?.ucp?.services?.['dev.ucp.shopping']?.openapi?.admin_spec, `${ORIGIN}/openapi/admin.json`);

      const agentCard = JSON.parse(readRepo('public/.well-known/agent.json'));
      assert.equal(agentCard?.discovery?.mcp?.buyer_endpoint, `${ORIGIN}/api/mcp/buyer`);
      assert.equal(agentCard?.discovery?.mcp?.seller_endpoint, `${ORIGIN}/api/mcp/seller`);
      assert.equal(agentCard?.discovery?.mcp?.admin_endpoint, `${ORIGIN}/api/mcp/admin`);
      assert.equal(agentCard?.discovery?.openapi?.admin, `${ORIGIN}/openapi/admin.json`);

      for (const specRel of ['public/openapi/buyer.json', 'public/openapi/seller.json', 'public/openapi/admin.json']) {
        const spec = JSON.parse(readRepo(specRel));
        assert.equal(spec.openapi, '3.1.0', `${specRel} must be OpenAPI 3.1.0`);
        assert.ok(spec.paths && Object.keys(spec.paths).length > 0, `${specRel} must define paths`);
      }

      // WebMCP 7 read-only tools
      const prevWindow = (globalThis as any).window;
      const prevNav = (globalThis as any).navigator;
      const registeredTools: any[] = [];
      try {
        (globalThis as any).window = {};
        Object.defineProperty(globalThis, 'navigator', {
          configurable: true,
          value: {
            userAgent: 'MCP-Agent/1.0',
            modelContext: { registerTool: (tool: any) => registeredTools.push(tool) },
          },
        });
        const reg = registerStorefrontWebMcp();
        assert.equal(reg.registered, true);
        assert.equal(reg.toolNames.length, 7);
        assert.equal(registeredTools.length, 7);
        for (const tool of registeredTools) {
          assert.equal(tool.annotations?.readOnlyHint, true, `WebMCP ${tool.name} must be readOnlyHint=true`);
          assert.equal(tool.annotations?.destructiveHint, false, `WebMCP ${tool.name} must be destructiveHint=false`);
        }
      } finally {
        if (prevWindow === undefined) delete (globalThis as any).window;
        else (globalThis as any).window = prevWindow;
        if (prevNav !== undefined) {
          Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNav });
        }
      }

      // resolveUserAiEndpointPolicy checks
      assert.equal(resolveUserAiEndpointPolicy('/api/mcp/admin', 'POST').kind, 'FORBIDDEN');
      assert.equal(resolveUserAiEndpointPolicy('/api/deal-hunter/config', 'GET').kind, 'PUBLIC');
      assert.deepEqual(resolveUserAiEndpointPolicy('/api/deal-hunter/alerts', 'GET'), { kind: 'SCOPED', scope: 'shopping' });
      assert.deepEqual(resolveUserAiEndpointPolicy('/api/deal-hunter/snipe', 'POST'), { kind: 'SCOPED', scope: 'shopping' });
      assert.deepEqual(resolveUserAiEndpointPolicy('/api/ip-copyright-reports', 'POST'), { kind: 'SCOPED', scope: 'disputes' });
    });

    // =========================================================================
    // LANE 2: Buyer MCP 22 Tools, Safe Default Preset, Scope Toggles, Checkout & Vault
    // =========================================================================
    await runCheck('L2.1: Safe default preset blocks messages/disputes/addresses_wishlist; web PATCH unlocks; API-key PATCH rejected 403', async () => {
      const msgBlocked = parseToolPayload(
        await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/call', {
          name: 'customer_messages',
          arguments: { action: 'send_message', seller_slug: 'siam-digital-vault', body: 'Hello shop!' },
        })
      );
      assert.equal(msgBlocked.isError, true);
      assert.equal(msgBlocked.data.code, 'MISSING_SCOPE');
      assert.equal(msgBlocked.data.http_status, 403);
      assert.equal(msgBlocked.data.required_scope, 'messages');

      const dispBlocked = parseToolPayload(
        await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/call', {
          name: 'shipping_and_disputes',
          arguments: { action: 'open_dispute', order_id: 'ord_disp_target', reason: 'CODE_INVALID', detail: 'Key failed activation' },
        })
      );
      assert.equal(dispBlocked.isError, true);
      assert.equal(dispBlocked.data.code, 'MISSING_SCOPE');
      assert.equal(dispBlocked.data.http_status, 403);
      assert.equal(dispBlocked.data.required_scope, 'disputes');

      const addrBlocked = parseToolPayload(
        await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/call', {
          name: 'manage_cart_addresses_wishlist',
          arguments: {
            action: 'address_save',
            recipient_name: 'Buyer One',
            phone_number: '0901234567',
            province_city: 'Ho Chi Minh',
            district: 'District 1',
            ward: 'Ben Nghe',
            detail_address: '123 Le Loi',
          },
        })
      );
      assert.equal(addrBlocked.isError, true);
      assert.equal(addrBlocked.data.code, 'MISSING_SCOPE');
      assert.equal(addrBlocked.data.http_status, 403);
      assert.equal(addrBlocked.data.required_scope, 'addresses_wishlist');

      // API key trying to PATCH its own scopes -> 403 API_KEY_CANNOT_SELF_MANAGE
      const apiSelfPatchRes = await userAiKeyIdApi.onRequestPatch({
        request: new Request(`${ORIGIN}/api/user/ai-keys/${buyerKeyId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': buyerRawKey },
          body: JSON.stringify({ scopes: ['profile', 'shopping', 'digital', 'sponsored_read', 'messages'] }),
        }),
        params: { id: buyerKeyId },
        env,
      });
      assert.equal(apiSelfPatchRes.status, 403);
      const apiSelfPatchJson: any = await apiSelfPatchRes.json();
      assert.equal(apiSelfPatchJson.code, 'API_KEY_CANNOT_SELF_MANAGE');

      // Web session PATCH unlocks messages + disputes + addresses_wishlist
      const webPatchRes = await userAiKeyIdApi.onRequestPatch({
        request: new Request(`${ORIGIN}/api/user/ai-keys/${buyerKeyId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerWebToken}` },
          body: JSON.stringify({
            scopes: ['profile', 'shopping', 'digital', 'sponsored_read', 'messages', 'disputes', 'addresses_wishlist'],
          }),
        }),
        params: { id: buyerKeyId },
        env,
      });
      assert.equal(webPatchRes.status, 200);
      const webPatchJson: any = await webPatchRes.json();
      assert.equal(webPatchJson.success, true);
      assert.ok(webPatchJson.scopes.includes('messages'));
      assert.ok(webPatchJson.scopes.includes('disputes'));
      assert.ok(webPatchJson.scopes.includes('addresses_wishlist'));

      // Now address_save, open_dispute, and send_message all succeed!
      const addrOk = parseToolPayload(
        await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/call', {
          name: 'manage_cart_addresses_wishlist',
          arguments: {
            action: 'address_save',
            recipient_name: 'Buyer One',
            phone_number: '0901234567',
            province_city: 'Ho Chi Minh',
            district: 'District 1',
            ward: 'Ben Nghe',
            detail_address: '123 Le Loi',
          },
        })
      );
      assert.equal(addrOk.isError, false, `Expected address_save PASS: ${JSON.stringify(addrOk.data)}`);

      const dispOk = parseToolPayload(
        await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/call', {
          name: 'shipping_and_disputes',
          arguments: { action: 'open_dispute', order_id: 'ord_disp_target', reason: 'CODE_INVALID', detail: 'Key failed activation' },
        })
      );
      assert.equal(dispOk.isError, false, `Expected open_dispute PASS: ${JSON.stringify(dispOk.data)}`);
    });

    await runCheck('L2.2: search_products(payment_country=TH), create_direct_order (variant + 2-tier vouchers + UQR/MOMO/ALIPAY) & create_bundle_direct_order', async () => {
      const searchTh = parseToolPayload(
        await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/call', {
          name: 'search_products',
          arguments: { payment_country: 'TH', limit: 20 },
        })
      );
      assert.equal(searchTh.isError, false);
      const foundIds = (searchTh.data.products || []).map((p: any) => p.id);
      assert.ok(foundIds.includes('sp_th_1'), 'TH filter must include Thai UQR shop product sp_th_1');
      assert.ok(!foundIds.includes('sp_vn_1'), 'TH filter must exclude VN-only shop product sp_vn_1');

      // Order 1: Variant index 1 (200,000) + THSHOP20K (per_user_limit=1) + MALL15K (per_user_limit=1) + UNIVERSAL_QR -> total 165,000
      const ord1 = parseToolPayload(
        await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/call', {
          name: 'create_direct_order',
          arguments: {
            product_id: 'sp_th_1',
            quantity: 1,
            variant_index: 1,
            seller_voucher_code: 'THSHOP20K',
            platform_voucher_code: 'MALL15K',
            payment_gateway: 'UNIVERSAL_QR',
          },
        })
      );
      assert.equal(ord1.isError, false, `Expected Order 1 PASS: ${JSON.stringify(ord1.data)}`);
      assert.equal(ord1.data.gross_total_core, 200000);
      assert.equal(ord1.data.shop_discount_core, 20000);
      assert.equal(ord1.data.platform_discount_core, 15000);
      assert.equal(ord1.data.total_core, 165000);
      assert.equal(ord1.data.selected_variant?.label, 'Enterprise 1Y');
      assert.equal(ord1.data.payment_instructions?.channel, 'DIRECT_UNIVERSAL_QR');
      assert.equal(ord1.data.payment_instructions?.settlement_currency, 'THB');

      // Order 2: Reusing per_user_limit=1 shop voucher THSHOP20K MUST be rejected
      const ord2ShopDup = parseToolPayload(
        await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/call', {
          name: 'create_direct_order',
          arguments: { product_id: 'sp_th_1', quantity: 1, seller_voucher_code: 'THSHOP20K', payment_gateway: 'MOMO' },
        })
      );
      assert.equal(ord2ShopDup.isError, true, 'Reusing per_user_limit=1 shop voucher must fail');

      // Order 3: Reusing per_user_limit=1 platform voucher MALL15K MUST be rejected
      const ord3PlatDup = parseToolPayload(
        await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/call', {
          name: 'create_direct_order',
          arguments: { product_id: 'sp_th_1', quantity: 1, platform_voucher_code: 'MALL15K', payment_gateway: 'MOMO' },
        })
      );
      assert.equal(ord3PlatDup.isError, true, 'Reusing per_user_limit=1 platform voucher must fail');

      // Order 4: Unlimited usage_limit=0 platform voucher UNLIM10K + MOMO -> DIRECT_MOMO
      const ord4Momo = parseToolPayload(
        await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/call', {
          name: 'create_direct_order',
          arguments: { product_id: 'sp_th_1', quantity: 1, platform_voucher_code: 'UNLIM10K', payment_gateway: 'MOMO' },
        })
      );
      assert.equal(ord4Momo.isError, false, `Expected UNLIM10K + MOMO PASS: ${JSON.stringify(ord4Momo.data)}`);
      assert.equal(ord4Momo.data.platform_discount_core, 10000);
      assert.equal(ord4Momo.data.total_core, 110000);
      assert.equal(ord4Momo.data.payment_instructions?.channel, 'DIRECT_MOMO');

      // Order 5: ALIPAY -> DIRECT_ALIPAY (reaches the 3 active pending checkout cap)
      const ord5Alipay = parseToolPayload(
        await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/call', {
          name: 'create_direct_order',
          arguments: { product_id: 'sp_th_1', quantity: 1, payment_gateway: 'ALIPAY' },
        })
      );
      assert.equal(ord5Alipay.isError, false, `Expected ALIPAY PASS: ${JSON.stringify(ord5Alipay.data)}`);
      assert.equal(ord5Alipay.data.payment_instructions?.channel, 'DIRECT_ALIPAY');

      // 4th unpaid checkout (bundle) must be blocked by the shared <=3 pending checkout cap
      const bundleBlocked = parseToolPayload(
        await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/call', {
          name: 'create_bundle_direct_order',
          arguments: {
            campaign_id: 'dbnd_th_active',
            selections: [
              { product_id: 'sp_th_1', quantity: 1 },
              { product_id: 'sp_th_2', quantity: 1 },
            ],
            payment_gateway: 'UNIVERSAL_QR',
          },
        })
      );
      assert.equal(bundleBlocked.isError, true, '4th pending checkout via create_bundle_direct_order must be blocked');
      assert.equal(bundleBlocked.data.code, 'TOO_MANY_PENDING_ORDERS');
      assert.equal(bundleBlocked.data.http_status, 429);

      // Cancel ord5Alipay to free 1 slot, then verify create_bundle_direct_order succeeds with payment_instructions
      await env.DB
        .prepare("UPDATE seller_orders SET status = 'CANCELLED' WHERE id = ?")
        .bind(ord5Alipay.data.order_id)
        .run();

      // Bundle direct order returns payment_instructions
      const bundleOrd = parseToolPayload(
        await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/call', {
          name: 'create_bundle_direct_order',
          arguments: {
            campaign_id: 'dbnd_th_active',
            selections: [
              { product_id: 'sp_th_1', quantity: 1 },
              { product_id: 'sp_th_2', quantity: 1 },
            ],
            payment_gateway: 'UNIVERSAL_QR',
          },
        })
      );
      assert.equal(bundleOrd.isError, false, `Expected create_bundle_direct_order PASS: ${JSON.stringify(bundleOrd.data)}`);
      assert.ok(bundleOrd.data.payment_instructions, 'create_bundle_direct_order must return payment_instructions');
      assert.equal(bundleOrd.data.payment_instructions.channel, 'DIRECT_UNIVERSAL_QR');
    });

    await runCheck('L2.3: get_vault_item (REFUNDED mask + R2_FILE + REMOTE_MCP), bounty_board & customer_messages 10/min cap', async () => {
      // REFUNDED order must mask delivered_code
      const refVault = parseToolPayload(
        await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/call', {
          name: 'get_vault_item',
          arguments: { order_id: 'ord_refunded' },
        })
      );
      assert.equal(refVault.isError, true);
      assert.equal(refVault.data.code, 'ORDER_REFUNDED');
      assert.equal(refVault.data.delivered_code, null);
      assert.ok(!JSON.stringify(refVault.data).includes('MUST-NEVER-LEAK-CODE'));

      // R2_FILE metadata
      const r2Vault = parseToolPayload(
        await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/call', {
          name: 'get_vault_item',
          arguments: { order_id: 'ord_r2' },
        })
      );
      assert.equal(r2Vault.isError, false);
      assert.equal(r2Vault.data.fulfillment_mode, 'R2_FILE');
      assert.equal(r2Vault.data.has_r2_download, true);
      assert.ok(String(r2Vault.data.r2_download_hint || '').includes('get_order_download_link'));

      // REMOTE_MCP metadata
      const rmcpVault = parseToolPayload(
        await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/call', {
          name: 'get_vault_item',
          arguments: { order_id: 'ord_rmcp' },
        })
      );
      assert.equal(rmcpVault.isError, false);
      assert.equal(rmcpVault.data.fulfillment_mode, 'REMOTE_MCP');
      assert.equal(rmcpVault.data.remote_mcp?.endpoint_url, 'https://mcp.siam-digital.example/rpc');
      assert.equal(rmcpVault.data.remote_mcp?.lease_subscription_id, 'sbs_rmcp_1');
      assert.equal(rmcpVault.data.remote_mcp?.lease_status, 'ACTIVE');

      // bounty_board create -> list -> detail -> cancel
      const bCreate = parseToolPayload(
        await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/call', {
          name: 'bounty_board',
          arguments: {
            action: 'create',
            title: 'Need Verified Annual IDE License',
            requirements: 'Must include 30-day warranty and instant vault delivery',
            budget_max_core: 250000,
          },
        })
      );
      assert.equal(bCreate.isError, false, `Expected bounty create PASS: ${JSON.stringify(bCreate.data)}`);
      const bountyId = String(bCreate.data.bounty?.id || bCreate.data.bounty_id || '');
      assert.ok(bountyId.length > 0, 'Created bounty must have an id');

      const bList = parseToolPayload(
        await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/call', {
          name: 'bounty_board',
          arguments: { action: 'list', mine: true },
        })
      );
      assert.equal(bList.isError, false);
      assert.ok((bList.data.bounties || []).some((b: any) => b.id === bountyId));

      const bCancel = parseToolPayload(
        await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/call', {
          name: 'bounty_board',
          arguments: { action: 'cancel', bounty_id: bountyId },
        })
      );
      assert.equal(bCancel.isError, false);

      // customer_messages 10/min rate cap (send 10 OK, 11th rejected with MESSAGE_RATE_LIMITED)
      let convId = '';
      for (let i = 1; i <= 10; i++) {
        const sent = parseToolPayload(
          await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/call', {
            name: 'customer_messages',
            arguments: {
              action: 'send_message',
              ...(convId ? { conversation_id: convId } : { seller_slug: 'siam-digital-vault' }),
              body: `Rate check message #${i}`,
            },
          })
        );
        assert.equal(sent.isError, false, `Message #${i} should succeed: ${JSON.stringify(sent.data)}`);
        if (!convId) convId = String(sent.data.conversation_id || '');
      }
      const msg11 = parseToolPayload(
        await rpcCall(handleBuyerMcpRequest, '/api/mcp/buyer', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/call', {
          name: 'customer_messages',
          arguments: { action: 'send_message', conversation_id: convId, body: 'Rate check message #11' },
        })
      );
      assert.equal(msg11.isError, true);
      assert.equal(msg11.data.code, 'MESSAGE_RATE_LIMITED');
      assert.equal(msg11.data.http_status, 429);
    });

    // =========================================================================
    // LANE 3: Seller MCP 22 Tools, 10 Granular CSV Scopes, HITL Bundle Guard & Masked Vault
    // =========================================================================
    await runCheck('L3.1: READ_ONLY default allows get_shop_intelligence_and_health (query_clean/hit_count, unresolved exceptions, 0 secrets) & blocks writes', async () => {
      const intel = parseToolPayload(
        await rpcCall(handleSellerMcpRequest, '/api/mcp/seller', env, { 'X-Store-Key': sellerReadRawKey }, 'tools/call', {
          name: 'get_shop_intelligence_and_health',
          arguments: { demand_limit: 5 },
        })
      );
      assert.equal(intel.isError, false, `Expected intelligence PASS: ${JSON.stringify(intel.data)}`);
      const demand0 = intel.data.zero_result_search_demand?.[0];
      assert.ok(demand0, 'Expected zero_result_search_demand item');
      assert.equal(demand0.query?.untrusted_user_content, true);
      assert.equal(demand0.query?.text, 'cursor pro team seat');
      assert.equal(demand0.hit_count, 42);
      // Only resolved_at IS NULL exceptions counted (1 each, not 2!)
      assert.equal(intel.data.gateway_health?.crypto?.exception_count, 1);
      assert.equal(intel.data.gateway_health?.alipay?.exception_count, 1);
      // Zero gateway secrets leaked
      const serialized = JSON.stringify(intel.data);
      for (const secretVal of [
        'enc_momo_access_secret_001',
        'enc_momo_secret_val_001',
        'enc_alipay_private_secret_001',
        'enc_alipay_wh_secret_001',
        'enc_crypto_api_secret_001',
        'enc_crypto_wh_secret_001',
      ]) {
        assert.ok(!serialized.includes(secretVal), `Secret leaked in get_shop_intelligence_and_health: ${secretVal}`);
      }

      // READ_ONLY blocks manage_digital_bundles(create) and seller_bounty_desk(submit_proposal)
      const bundleBlocked = parseToolPayload(
        await rpcCall(handleSellerMcpRequest, '/api/mcp/seller', env, { 'X-Store-Key': sellerReadRawKey }, 'tools/call', {
          name: 'manage_digital_bundles',
          arguments: {
            action: 'create',
            title_vi: 'Unauthorized Bundle',
            required_pick_count: 2,
            discount_type: 'PERCENT',
            discount_value: 10,
            items: [{ product_id: 'sp_th_1' }, { product_id: 'sp_th_2' }],
          },
        })
      );
      assert.equal(bundleBlocked.isError, true);
      assert.equal(bundleBlocked.data.code, 'MISSING_SCOPE');
      assert.equal(bundleBlocked.data.http_status, 403);

      const bountyBlocked = parseToolPayload(
        await rpcCall(handleSellerMcpRequest, '/api/mcp/seller', env, { 'X-Store-Key': sellerReadRawKey }, 'tools/call', {
          name: 'seller_bounty_desk',
          arguments: {
            action: 'submit_proposal',
            bounty_id: 'bty_none',
            product_id: 'sp_th_1',
            offered_price_core: 100000,
          },
        })
      );
      assert.equal(bountyBlocked.isError, true);
      assert.equal(bountyBlocked.data.code, 'MISSING_SCOPE');
      assert.equal(bountyBlocked.data.http_status, 403);
    });

    await runCheck('L3.2: PATCH /api/seller/api-keys/:id enforces MEMBER_SESSION & granular CSV READ_ONLY,PRODUCTS without VOUCHERS/BUNDLES escalation', async () => {
      // Store API Key calling PATCH -> 403 INTERACTIVE_SESSION_REQUIRED
      const storeKeyPatch = await sellerApiKeyIdApi.onRequestPatch({
        request: new Request(`${ORIGIN}/api/seller/api-keys/${sellerReadKeyId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-Store-Key': sellerReadRawKey },
          body: JSON.stringify({ scopes: ['PRODUCTS'] }),
        }),
        params: { id: sellerReadKeyId },
        env,
      } as any);
      assert.equal(storeKeyPatch.status, 403);
      const storeKeyPatchJson: any = await storeKeyPatch.json();
      assert.equal(storeKeyPatchJson.code, 'INTERACTIVE_SESSION_REQUIRED');

      // Owner MEMBER_SESSION calling PATCH with scopes: ['PRODUCTS'] -> stores 'READ_ONLY,PRODUCTS'
      const webPatch = await sellerApiKeyIdApi.onRequestPatch({
        request: new Request(`${ORIGIN}/api/seller/api-keys/${sellerReadKeyId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerThWebToken}` },
          body: JSON.stringify({ scopes: ['PRODUCTS'] }),
        }),
        params: { id: sellerReadKeyId },
        env,
      } as any);
      assert.equal(webPatch.status, 200);
      const webPatchJson: any = await webPatch.json();
      assert.equal(webPatchJson.success, true);
      assert.equal(webPatchJson.key?.scope, 'READ_ONLY,PRODUCTS');
      assert.equal(hasSellerKeyScope(webPatchJson.key.scope, 'PRODUCTS'), true);
      assert.equal(hasSellerKeyScope(webPatchJson.key.scope, 'VOUCHERS'), false, 'Granular PRODUCTS must NOT escalate to VOUCHERS');
      assert.equal(hasSellerKeyScope(webPatchJson.key.scope, 'BUNDLES'), false, 'Granular PRODUCTS must NOT escalate to BUNDLES');
      assert.deepEqual(Array.from(parseSellerKeyScopes(webPatchJson.key.scope)).sort(), ['PRODUCTS', 'READ_ONLY']);
    });

    await runCheck('L3.3: FIXED_BUNDLE_PRICE maxPickTotal >30% Level-4 HITL SELLER_DEEP_BUNDLE_CREATE + atomic web approval, masked vault codes & zero bulk_update_products', async () => {
      // Items priced 120k (sp_th_1), 100k (sp_th_2), 50k (sp_th_3), pick 2 -> minPickTotal=150k, maxPickTotal=220k.
      // FIXED_BUNDLE_PRICE = 140k -> minPick discount = 6.7% (<=30%), maxPick discount = 36.36% (>30% -> MUST trigger HITL!)
      const hitlRes = parseToolPayload(
        await rpcCall(handleSellerMcpRequest, '/api/mcp/seller', env, { 'X-Store-Key': sellerBundleRawKey }, 'tools/call', {
          name: 'manage_digital_bundles',
          arguments: {
            action: 'create',
            title_vi: 'Deep Fixed Bundle',
            title_en: 'Deep Fixed Bundle',
            required_pick_count: 2,
            discount_type: 'FIXED_BUNDLE_PRICE',
            discount_value: 140000,
            items: [
              { product_id: 'sp_th_1', max_qty_per_bundle: 1 },
              { product_id: 'sp_th_2', max_qty_per_bundle: 1 },
              { product_id: 'sp_th_3', max_qty_per_bundle: 1 },
            ],
          },
        })
      );
      assert.equal(hitlRes.isError, false);
      assert.equal(hitlRes.data.status, 'AWAITING_HUMAN_APPROVAL');
      assert.equal(hitlRes.data.action_level, 4);
      assert.equal(hitlRes.data.action_type, 'SELLER_DEEP_BUNDLE_CREATE');
      const approvalId = String(hitlRes.data.approval_id || '');
      assert.ok(approvalId.length > 0);

      // Seller API key CANNOT self-approve HITL
      const selfApproveRes = await handleUserAiApprovalsRoute(
        new Request(`${ORIGIN}/api/user/ai-approvals/${approvalId}/approve`, {
          method: 'POST',
          headers: { 'X-Store-Key': sellerBundleRawKey },
        }),
        env,
        approvalId,
        'approve'
      );
      assert.equal(selfApproveRes.status, 403);

      // Real atomic web owner approval creates campaign & items in D1
      const webApproveRes = await handleUserAiApprovalsRoute(
        new Request(`${ORIGIN}/api/user/ai-approvals/${approvalId}/approve`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${sellerThWebToken}` },
        }),
        env,
        approvalId,
        'approve'
      );
      assert.equal(webApproveRes.status, 200);
      const webApproveJson: any = await webApproveRes.json();
      assert.equal(webApproveJson.success, true);
      assert.equal(webApproveJson.applied_draft, true);
      assert.ok(webApproveJson.campaign_id);

      const createdCampaign = raw
        .prepare('SELECT id, discount_type, discount_value, status FROM digital_bundle_campaigns WHERE id = ?')
        .get(webApproveJson.campaign_id) as any;
      assert.ok(createdCampaign, 'Approved HITL bundle must exist in digital_bundle_campaigns');
      assert.equal(createdCampaign.discount_type, 'FIXED_BUNDLE_PRICE');
      assert.equal(createdCampaign.discount_value, 140000);

      // list_vault_codes masks raw plaintext codes
      const vaultList = parseToolPayload(
        await rpcCall(handleSellerMcpRequest, '/api/mcp/seller', env, { 'X-Store-Key': sellerBundleRawKey }, 'tools/call', {
          name: 'manage_product_and_vault_lifecycle',
          arguments: { action: 'list_vault_codes', product_id: 'sp_th_1', limit: 10 },
        })
      );
      assert.equal(vaultList.isError, false);
      assert.ok((vaultList.data.codes || []).length > 0);
      for (const c of vaultList.data.codes) {
        assert.ok(String(c.masked_prefix || '').startsWith('vault:') && String(c.masked_prefix || '').endsWith('****'));
        assert.equal(c.code_encrypted, undefined);
        assert.equal(c.raw_code, undefined);
      }
      assert.ok(!JSON.stringify(vaultList.data).includes('SECRET-TH1-CODE-'), 'Plaintext code must never appear in list_vault_codes');

      // bulk_update_products strictly absent from Seller MCP
      assert.ok(!SELLER_MCP_TOOLS.some((t) => t.name === 'bulk_update_products'));
      const bulkCall = await rpcCall(handleSellerMcpRequest, '/api/mcp/seller', env, { 'X-Store-Key': sellerBundleRawKey }, 'tools/call', {
        name: 'bulk_update_products',
        arguments: {},
      });
      assert.equal(bulkCall.json?.error?.code, -32602);
    });

    // =========================================================================
    // LANE 4: Admin MCP 12 Tools, Rule 8 Parity, Protected Store Guard & Ceilings
    // =========================================================================
    await runCheck('L4.1: ADMIN_MCP_READ in hasScope(), TIER0 === 29, ALL_API_SCOPES Rule 8 parity & auth isolation on /api/mcp/admin', async () => {
      assert.equal(hasScope('ADMIN_MCP_READ', 'ADMIN_MCP_READ'), true);
      assert.equal(hasScope('ADMIN_FULL', 'ADMIN_MCP_READ'), true);
      assert.equal(hasScope('ADMIN_MCP_READ', 'MARKETPLACE_MANAGE'), false);
      assert.equal(TIER0_RESTRICTED_SCOPE_LIST.length, 29);

      const apiKeysSrc = readRepo('src/admin/modules/ApiKeysModule.tsx');
      for (const reqScope of ['ADMIN_MCP_READ', 'INVENTORY_FULL', 'STORE_PRODUCTS_FULL', 'REVIEW_ONLY']) {
        assert.ok(apiKeysSrc.includes(`id: '${reqScope}'`), `ALL_API_SCOPES missing ${reqScope}`);
      }
      assert.ok(!apiKeysSrc.includes(`'CRAWLER_WRITE'`), 'Deprecated CRAWLER_WRITE must NOT exist in ApiKeysModule.tsx');

      // Unauthenticated -> 401
      const unauth = await rpcCall(handleAdminMcpRoute, '/api/mcp/admin', env, {}, 'tools/list');
      assert.equal(unauth.status, 401);

      // Personal User AI Key (wcg_ai_usr_*) -> 403
      const userKeyAdmin = await rpcCall(handleAdminMcpRoute, '/api/mcp/admin', env, { 'X-User-AI-Key': buyerRawKey }, 'tools/list');
      assert.equal(userKeyAdmin.status, 403);

      // Store API Key (wcg_sk_*) -> 403
      const storeKeyAdmin = await rpcCall(handleAdminMcpRoute, '/api/mcp/admin', env, { 'X-Store-Key': sellerReadRawKey }, 'tools/list');
      assert.equal(storeKeyAdmin.status, 403);

      // Zero wallet-adjust / withdrawal / payout / api-key mutation tools in ADMIN_MCP_TOOLS
      const forbiddenPattern = /(wallet|adjust_balance|withdraw|payout|refund|api_key|reset_password)/i;
      for (const tool of ADMIN_MCP_TOOLS) {
        assert.ok(!forbiddenPattern.test(tool.name), `Forbidden high-risk tool found in ADMIN_MCP_TOOLS: ${tool.name}`);
      }
    });

    await runCheck('L4.2: ADMIN_MCP_READ runs all 6 Read-Only Triage tools (incl. same-day ISO T SLA breach) & blocks all 6 Opt-In tools with 403 MISSING_SCOPE', async () => {
      const readOnlyCalls: Array<{ name: string; args: Record<string, any> }> = [
        { name: 'get_platform_executive_summary', args: { days: 7 } },
        { name: 'list_moderation_queues', args: { queue: 'ALL', limit: 10 } },
        { name: 'list_disputes_and_sla_breaches', args: { status: 'BREACHED', limit: 10 } },
        { name: 'get_scam_risk_and_security_triage', args: { limit: 10 } },
        { name: 'get_d1_guard_and_system_health', args: {} },
        { name: 'get_finance_and_gateway_reconciliation', args: {} },
      ];

      for (const call of readOnlyCalls) {
        const res = parseToolPayload(
          await rpcCall(handleAdminMcpRoute, '/api/mcp/admin', env, { 'X-Admin-Key': adminReadRawKey }, 'tools/call', {
            name: call.name,
            arguments: call.args,
          })
        );
        assert.equal(res.isError, false, `Read-only tool ${call.name} should PASS: ${JSON.stringify(res.data)}`);
        if (call.name === 'list_disputes_and_sla_breaches') {
          const matched = (res.data.disputes || []).find((d: any) => d.id === 'sd_sla_same_day');
          assert.ok(matched, 'Same-day ISO "T" SLA-breached dispute must be returned by status=BREACHED');
          assert.equal(matched.is_sla_breached, true);
        }
      }

      const optInBlockedCalls: Array<{ name: string; args: Record<string, any> }> = [
        { name: 'moderate_seller_shop', args: { seller_id: 'sel_pending', action: 'APPROVE_ACTIVE' } },
        { name: 'moderate_product_listing', args: { product_id: 'sp_pending_mod', action: 'APPROVED' } },
        { name: 'moderate_vouchers_and_reviews', args: { target_type: 'VOUCHER', target_id: 'sv_th_pend', action: 'APPROVE' } },
        { name: 'triage_dispute_note', args: { dispute_id: 'sd_sla_same_day', note: 'Checking evidence logs' } },
        { name: 'moderate_scam_risk_queue', args: { queue_id: 'rrq_normal_1', action: 'DISMISS', note: 'Reviewed ok' } },
        { name: 'manage_platform_announcement', args: { enabled: true, title: 'Maintenance', message: 'Scheduled check' } },
      ];

      for (const call of optInBlockedCalls) {
        const res = parseToolPayload(
          await rpcCall(handleAdminMcpRoute, '/api/mcp/admin', env, { 'X-Admin-Key': adminReadRawKey }, 'tools/call', {
            name: call.name,
            arguments: call.args,
          })
        );
        assert.equal(res.isError, true, `Opt-in tool ${call.name} must be blocked for ADMIN_MCP_READ`);
        assert.equal(res.data.code, 'MISSING_SCOPE');
        assert.equal(res.data.http_status, 403);
      }
    });

    await runCheck('L4.3: Opt-in scopes unlock all 6 moderation tools & pine-game-store returns 403 PROTECTED_STORE across all 4 shop-targeting tools', async () => {
      const fullModScopes = [
        'ADMIN_MCP_READ',
        'MARKETPLACE_MANAGE',
        'STORE_PRODUCTS_FULL',
        'ADMIN_SELLER_VOUCHERS_MANAGE',
        'REVIEWS_MANAGE',
        'MARKETPLACE_DISPUTES_MANAGE',
        'SCAM_RISK_MANAGE',
        'FLOATING_NOTIFICATIONS_MANAGE',
      ].join(',');

      raw.prepare('UPDATE mission_ai_api_keys SET scope = ? WHERE id = ?').run(fullModScopes, adminKeyId);

      // 1. moderate_seller_shop -> approves sel_pending
      const shopOk = parseToolPayload(
        await rpcCall(handleAdminMcpRoute, '/api/mcp/admin', env, { 'X-Admin-Key': adminReadRawKey }, 'tools/call', {
          name: 'moderate_seller_shop',
          arguments: { seller_id: 'sel_pending', action: 'APPROVE_ACTIVE' },
        })
      );
      assert.equal(shopOk.isError, false, `moderate_seller_shop failed: ${JSON.stringify(shopOk.data)}`);
      assert.equal(shopOk.data.new_status, 'ACTIVE');

      // 2. moderate_product_listing -> approves sp_pending_mod
      const prodOk = parseToolPayload(
        await rpcCall(handleAdminMcpRoute, '/api/mcp/admin', env, { 'X-Admin-Key': adminReadRawKey }, 'tools/call', {
          name: 'moderate_product_listing',
          arguments: { product_id: 'sp_pending_mod', action: 'APPROVED' },
        })
      );
      assert.equal(prodOk.isError, false, `moderate_product_listing failed: ${JSON.stringify(prodOk.data)}`);
      assert.equal(prodOk.data.new_status, 'APPROVED');

      // 3. moderate_vouchers_and_reviews -> approves sv_th_pend + rev_pend_1
      const vchOk = parseToolPayload(
        await rpcCall(handleAdminMcpRoute, '/api/mcp/admin', env, { 'X-Admin-Key': adminReadRawKey }, 'tools/call', {
          name: 'moderate_vouchers_and_reviews',
          arguments: { target_type: 'VOUCHER', target_id: 'sv_th_pend', action: 'APPROVE' },
        })
      );
      assert.equal(vchOk.isError, false, `moderate voucher failed: ${JSON.stringify(vchOk.data)}`);
      assert.equal(vchOk.data.new_status, 'APPROVED');

      const revOk = parseToolPayload(
        await rpcCall(handleAdminMcpRoute, '/api/mcp/admin', env, { 'X-Admin-Key': adminReadRawKey }, 'tools/call', {
          name: 'moderate_vouchers_and_reviews',
          arguments: { target_type: 'REVIEW', target_id: 'rev_pend_1', action: 'APPROVE' },
        })
      );
      assert.equal(revOk.isError, false, `moderate review failed: ${JSON.stringify(revOk.data)}`);

      // 4. triage_dispute_note -> appends note with escrow_mutated=false, refund_issued=false
      const dispNoteOk = parseToolPayload(
        await rpcCall(handleAdminMcpRoute, '/api/mcp/admin', env, { 'X-Admin-Key': adminReadRawKey }, 'tools/call', {
          name: 'triage_dispute_note',
          arguments: { dispute_id: 'sd_sla_same_day', note: 'Requesting proof from seller', request_evidence: true },
        })
      );
      assert.equal(dispNoteOk.isError, false, `triage_dispute_note failed: ${JSON.stringify(dispNoteOk.data)}`);
      assert.equal(dispNoteOk.data.escrow_mutated, false);
      assert.equal(dispNoteOk.data.refund_issued, false);

      // 5. moderate_scam_risk_queue -> clears rrq_normal_1
      const riskOk = parseToolPayload(
        await rpcCall(handleAdminMcpRoute, '/api/mcp/admin', env, { 'X-Admin-Key': adminReadRawKey }, 'tools/call', {
          name: 'moderate_scam_risk_queue',
          arguments: { queue_id: 'rrq_normal_1', action: 'DISMISS', note: 'Verified clean merchant' },
        })
      );
      assert.equal(riskOk.isError, false, `moderate_scam_risk_queue failed: ${JSON.stringify(riskOk.data)}`);

      // 6. manage_platform_announcement -> updates floating announcement
      const annOk = parseToolPayload(
        await rpcCall(handleAdminMcpRoute, '/api/mcp/admin', env, { 'X-Admin-Key': adminReadRawKey }, 'tools/call', {
          name: 'manage_platform_announcement',
          arguments: { enabled: true, title: 'System Notice', message: 'All MCP servers operational' },
        })
      );
      assert.equal(annOk.isError, false, `manage_platform_announcement failed: ${JSON.stringify(annOk.data)}`);

      // Protected flagship store ('pine-game-store') -> 403 PROTECTED_STORE across ALL 4 shop-targeting tools
      const protectedCalls: Array<{ name: string; args: Record<string, any> }> = [
        { name: 'moderate_seller_shop', args: { seller_id: 'sel_flagship', action: 'REJECT', reason: 'Attempt reject flagship' } },
        { name: 'moderate_product_listing', args: { product_id: 'sp_flagship', action: 'REJECTED', reason: 'Attempt reject flagship product' } },
        { name: 'moderate_vouchers_and_reviews', args: { target_type: 'VOUCHER', target_id: 'sv_flag', action: 'REJECT', reason: 'Attempt reject flagship voucher' } },
        { name: 'moderate_scam_risk_queue', args: { queue_id: 'rrq_flagship_1', action: 'BLOCKED', note: 'Attempt block flagship' } },
      ];
      for (const pCall of protectedCalls) {
        const res = parseToolPayload(
          await rpcCall(handleAdminMcpRoute, '/api/mcp/admin', env, { 'X-Admin-Key': adminReadRawKey }, 'tools/call', {
            name: pCall.name,
            arguments: pCall.args,
          })
        );
        assert.equal(res.isError, true, `${pCall.name} must block pine-game-store`);
        assert.equal(res.data.code, 'PROTECTED_STORE', `${pCall.name} must return PROTECTED_STORE, got ${JSON.stringify(res.data)}`);
        assert.equal(res.data.http_status, 403);
      }
    });

    await runCheck('L4.4: Repo architectural ceilings (src/App.tsx <= 1350, functions/_worker.ts <= 3600, ALL_SELLER_TABS === 17)', () => {
      const appLines = readRepo('src/App.tsx').split(/\r?\n/).length;
      const workerLines = readRepo('functions/_worker.ts').split(/\r?\n/).length;
      assert.ok(appLines <= 1350, `src/App.tsx exceeds 1,350 line ceiling: ${appLines}`);
      assert.ok(workerLines <= 3600, `functions/_worker.ts exceeds 3,600 line ceiling: ${workerLines}`);
      assert.equal(ALL_SELLER_TABS.length, 17, `ALL_SELLER_TABS must remain 17, got ${ALL_SELLER_TABS.length}`);
    });
  } finally {
    raw.close();
  }

  console.log(`Suite #134 summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Suite #134 fatal error:', err);
  process.exit(1);
});
