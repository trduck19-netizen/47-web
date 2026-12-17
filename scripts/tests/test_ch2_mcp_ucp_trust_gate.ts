import assert from 'node:assert/strict';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import worker from '../../functions/_worker';
import { createSignedToken, hashPasswordPBKDF2 } from '../../functions/services/auth_service';
import { computeSha256 } from '../../functions/services/mission_service';
import { generateStoreApiKey } from '../../functions/services/store_api_service';
import {
  generateUserAiApiKey,
  resolveUserAiEndpointPolicy,
} from '../../functions/services/user_ai_api_service';
import { ensureOfficialSeller } from '../../functions/services/escrow_service';
import { SELLER_INITIAL_REPUTATION } from '../../functions/services/trust_service';
import { resolveEdgeGeoLanguageRedirect } from '../../functions/services/geo_language_service';
import {
  enforceEdgeRateLimit,
  matchEdgeRateLimitPolicy,
  resetEdgeRateLimitStoreForTests,
} from '../../functions/services/edge_rate_limit_service';

const TEST_JWT_SECRET = 'synthetic_ch2_jwt_secret_key_32_chars_0001';
const TEST_PEPPER = 'synthetic_ch2_pepper_key_32_chars_0001';
const TEST_MASTER_KEY = 'synthetic_ch2_master_admin_key_0001';
const TEST_CODE_KEY = 'synthetic_ch2_code_key_32_chars_0001';

const noopCtx: any = {
  waitUntil: () => {},
  passThroughOnException: () => {},
};

async function callMcp(url: string, headers: Record<string, string>, env: any, body: any) {
  return await worker.fetch(
    new Request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
    env,
    noopCtx
  );
}

async function main() {
  console.log('=== Phase 2 Suite: UCP, llms.txt, Markdown for Agents, Buyer/Seller MCP, Trust Gate & Sandbox ===');
  const { db, raw: sqlite } = createProdSchemaD1Harness();

  try {
    resetEdgeRateLimitStoreForTests();

    const env: any = {
      DB: db,
      JWT_SECRET: TEST_JWT_SECRET,
      PASSWORD_PEPPER: TEST_PEPPER,
      ADMIN_API_KEY: TEST_MASTER_KEY,
      MARKETPLACE_CODE_KEY: TEST_CODE_KEY,
      ASSETS: {
        fetch: async () =>
          new Response('<!doctype html><html><body>SPA</body></html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          }),
      },
    };

    // 1. Official Store reputation default = SELLER_INITIAL_REPUTATION (75)
    await ensureOfficialSeller(db);
    const officialRow = sqlite
      .prepare("SELECT reputation_score FROM sellers WHERE id = 'seller_universal_mall' LIMIT 1")
      .get() as any;
    assert.equal(Number(officialRow?.reputation_score), SELLER_INITIAL_REPUTATION);

    // Seed seller + 4 buyers (3 trusted >= 70)
    const pwHash = await hashPasswordPBKDF2('PassCh2!123', TEST_PEPPER);
    const ownerTok = await createSignedToken('__TEST_VERIFY__owner2', TEST_JWT_SECRET);
    const buyerTok1 = await createSignedToken('__TEST_VERIFY__buyer1', TEST_JWT_SECRET);
    sqlite
      .prepare(
        `INSERT INTO members (id, username, full_name, display_name, email, role, status, balance, trust_score, password_hash, session_token, created_at)
         VALUES (?, ?, ?, ?, ?, 'MEMBER', 'ACTIVE', 0, ?, ?, ?, datetime('now'))`
      )
      .run('__TEST_VERIFY__owner2', 'tv_owner2', 'Owner 2', 'Owner 2', 'tv_owner2@test.local', 80, pwHash, ownerTok);

    for (const [idx, trustScore] of [
      [1, 80],
      [2, 85],
      [3, 90],
      [4, 80],
    ] as Array<[number, number]>) {
      const id = `__TEST_VERIFY__buyer${idx}`;
      const tok = idx === 1 ? buyerTok1 : await createSignedToken(id, TEST_JWT_SECRET);
      sqlite
        .prepare(
          `INSERT INTO members (id, username, full_name, display_name, email, role, status, balance, trust_score, password_hash, session_token, created_at)
           VALUES (?, ?, ?, ?, ?, 'MEMBER', 'ACTIVE', 500000, ?, ?, ?, datetime('now'))`
        )
        .run(id, `tv_buyer${idx}`, `Buyer ${idx}`, `Buyer ${idx}`, `tv_buyer${idx}@test.local`, trustScore, pwHash, tok);
    }

    sqlite
      .prepare(
        `INSERT INTO sellers (
           id, owner_member_id, name, slug, status, is_vacation, bank_name, bank_account, bank_account_name,
           reputation_score, mcp_eligible, created_at, updated_at
         ) VALUES ('__TEST_VERIFY__sel2', '__TEST_VERIFY__owner2', 'Alpha AI Store', 'alpha-ai-store', 'ACTIVE', 0, 'TPBANK', '0987654321', 'ALPHA AI', 88, 0, datetime('now'), datetime('now'))`
      )
      .run();

    sqlite
      .prepare(
        `INSERT INTO seller_products (
           id, seller_id, game_slug, name, cover_url, description, price_core, status,
           product_type, industry_id, fulfillment_mode, stock_quantity, created_at, updated_at
         ) VALUES ('__TEST_VERIFY__prod2', '__TEST_VERIFY__sel2', 'universal-digital', 'Claude Pro 1M', '/package-placeholder.svg', 'Verified key', 50000, 'APPROVED', 'digital', 'software_ai', 'AUTO_VAULT', 5, datetime('now'), datetime('now'))`
      )
      .run();

    for (let i = 1; i <= 5; i++) {
      sqlite
        .prepare(
          `INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, code_hash, status, created_at, updated_at)
           VALUES (?, '__TEST_VERIFY__sel2', '__TEST_VERIFY__prod2', 'enc_dummy', ?, 'IN_STOCK', datetime('now'), datetime('now'))`
        )
        .run(`__TEST_VERIFY__sc_${i}`, `hash_${i}`);
    }

    // Store API key (wcg_sk_*) & User AI Keys (wcg_uak_* payment OFF)
    const { rawKey: storeSk, keyPrefix: skPrefix } = generateStoreApiKey('__TEST_VERIFY__sel2');
    sqlite
      .prepare(
        `INSERT INTO seller_api_keys (id, seller_id, name, key_hash, key_prefix, scope, is_active, created_at)
         VALUES ('__TEST_VERIFY__sak2', '__TEST_VERIFY__sel2', 'Seller MCP Key', ?, ?, 'FULL', 1, datetime('now'))`
      )
      .run(await computeSha256(storeSk), skPrefix);

    const { rawKey: buyerKeyUnlimited, keyPrefix: b1Prefix, keyHash: b1Hash } = await generateUserAiApiKey('__TEST_VERIFY__buyer1');
    sqlite
      .prepare(
        `INSERT INTO user_ai_api_keys (id, member_id, name, key_hash, key_prefix, scopes, wallet_permissions, daily_spend_limit, is_active, created_at)
         VALUES ('__TEST_VERIFY__uak1', '__TEST_VERIFY__buyer1', 'Buyer Shopping Key', ?, ?, ?, ?, 500000, 1, datetime('now'))`
      )
      .run(
        b1Hash,
        b1Prefix,
        JSON.stringify(['shopping']),
        JSON.stringify({ payment_enabled: false, wallet_view: false, per_order_spend_limit: 0 })
      );

    const { rawKey: buyerKeyCapped, keyPrefix: b2Prefix, keyHash: b2Hash } = await generateUserAiApiKey('__TEST_VERIFY__buyer2');
    sqlite
      .prepare(
        `INSERT INTO user_ai_api_keys (id, member_id, name, key_hash, key_prefix, scopes, wallet_permissions, daily_spend_limit, is_active, created_at)
         VALUES ('__TEST_VERIFY__uak2', '__TEST_VERIFY__buyer2', 'Buyer Capped Key', ?, ?, ?, ?, 60000, 1, datetime('now'))`
      )
      .run(
        b2Hash,
        b2Prefix,
        JSON.stringify(['shopping']),
        JSON.stringify({ payment_enabled: false, wallet_view: false, per_order_spend_limit: 55000 })
      );

    // 2. Wave 2.1: UCP, llms.txt, Markdown for Agents, Geo exempt, Rate limit
    const ucpRes = await worker.fetch(new Request('https://universal-mall-shop.pages.dev/.well-known/ucp'), env, noopCtx);
    assert.equal(ucpRes.status, 200);
    assert.ok((ucpRes.headers.get('Content-Type') || '').includes('application/json'));
    const ucpJson: any = await ucpRes.json();
    assert.equal(ucpJson.ucp.payment.settlement_model, 'NON_CUSTODIAL_DIRECT_TO_SHOP');
    assert.ok(ucpJson.ucp.services['dev.ucp.shopping'].mcp.buyer_endpoint.endsWith('/api/mcp/buyer'));

    const llmsRes = await worker.fetch(new Request('https://universal-mall-shop.pages.dev/llms.txt'), env, noopCtx);
    assert.equal(llmsRes.status, 200);
    assert.ok((llmsRes.headers.get('Content-Type') || '').includes('text/markdown'));
    assert.ok((await llmsRes.text()).includes('Alpha AI Store'));

    const storeLlmsRes = await worker.fetch(new Request('https://universal-mall-shop.pages.dev/gian-hang/alpha-ai-store/llms.txt'), env, noopCtx);
    assert.equal(storeLlmsRes.status, 200);
    assert.ok((await storeLlmsRes.text()).includes('Claude Pro 1M'));

    const mdNegotiated = await worker.fetch(
      new Request('https://universal-mall-shop.pages.dev/gian-hang/alpha-ai-store', {
        headers: { Accept: 'text/markdown', 'CF-IPCountry': 'US' },
      }),
      env,
      noopCtx
    );
    assert.equal(mdNegotiated.status, 200);
    assert.ok((mdNegotiated.headers.get('Content-Type') || '').includes('text/markdown'));
    assert.equal(mdNegotiated.headers.get('Vary'), 'Accept');
    assert.equal(
      resolveEdgeGeoLanguageRedirect(
        new Request('https://universal-mall-shop.pages.dev/gian-hang/alpha-ai-store', {
          headers: { Accept: 'text/markdown', 'CF-IPCountry': 'US' },
        }),
        new URL('https://universal-mall-shop.pages.dev/gian-hang/alpha-ai-store')
      ),
      null
    );

    // Rate limit policy for agent_discovery (60 req/min/IP)
    const discPolicy = matchEdgeRateLimitPolicy('/.well-known/ucp', 'GET', new Request('https://universal-mall-shop.pages.dev/.well-known/ucp'));
    assert.equal(discPolicy?.bucketName, 'agent_discovery');
    assert.equal(discPolicy?.ipLimit, 60);
    for (let i = 0; i < 60; i++) {
      const blocked = await enforceEdgeRateLimit(
        new Request('https://universal-mall-shop.pages.dev/llms.txt', { headers: { 'CF-Connecting-IP': '198.51.100.5' } }),
        '/llms.txt',
        'GET',
        1_800_000_000_000 + i
      );
      assert.equal(blocked, null);
    }
    const overLimit = await enforceEdgeRateLimit(
      new Request('https://universal-mall-shop.pages.dev/llms.txt', { headers: { 'CF-Connecting-IP': '198.51.100.5' } }),
      '/llms.txt',
      'GET',
      1_800_000_000_100
    );
    assert.equal(overLimit?.status, 429);

    // 3. Wave 2.2: User AI policy & Seller MCP isolation
    assert.equal(resolveUserAiEndpointPolicy('/api/mcp/seller', 'POST').kind, 'FORBIDDEN');
    assert.deepEqual(resolveUserAiEndpointPolicy('/api/mcp/buyer', 'POST'), { kind: 'SCOPED', scope: 'shopping' });

    const uakOnSellerMcp = await callMcp(
      'https://universal-mall-shop.pages.dev/api/mcp/seller',
      { 'X-User-AI-Key': buyerKeyUnlimited },
      env,
      { jsonrpc: '2.0', id: 1, method: 'tools/list' }
    );
    assert.equal(uakOnSellerMcp.status, 403);

    // Seller MCP initialize, tools/list, create_product, push_vault_codes
    const sellerInit = await callMcp(
      'https://universal-mall-shop.pages.dev/api/mcp/seller',
      { 'X-Store-Key': storeSk },
      env,
      { jsonrpc: '2.0', id: 1, method: 'initialize' }
    );
    assert.equal(sellerInit.status, 200);
    const sellerPush = await callMcp(
      'https://universal-mall-shop.pages.dev/api/mcp/seller',
      { 'X-Store-Key': storeSk },
      env,
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'push_vault_codes',
          arguments: { product_id: '__TEST_VERIFY__prod2', codes: ['KEY-ALPHA-001', 'KEY-ALPHA-002'] },
        },
      }
    );
    assert.equal(sellerPush.status, 200);
    const sellerPushJson: any = await sellerPush.json();
    assert.equal(sellerPushJson.result.structuredContent.inserted_count, 2);

    // 4. Trust Gate: create_direct_order blocked while seller mcp_eligible = 0 (< 3 qualifying buyers)
    const beforeEligibleRes = await callMcp(
      'https://universal-mall-shop.pages.dev/api/mcp/buyer',
      { 'X-User-AI-Key': buyerKeyUnlimited },
      env,
      {
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: { name: 'create_direct_order', arguments: { product_id: '__TEST_VERIFY__prod2', quantity: 1 } },
      }
    );
    const beforeEligibleJson: any = await beforeEligibleRes.json();
    assert.equal(beforeEligibleJson.result.isError, true);
    assert.equal(beforeEligibleJson.result.structuredContent.code, 'SELLER_MCP_NOT_ELIGIBLE');

    // Seed 3 distinct PAID buyers (reported_at IS NULL) -> auto-promotes mcp_eligible = 1
    for (const i of [1, 2, 3]) {
      sqlite
        .prepare(
          `INSERT INTO seller_orders (
             id, order_code, buyer_member_id, seller_id, product_id, product_name, price_core, status, created_at, updated_at
           ) VALUES (?, ?, ?, '__TEST_VERIFY__sel2', '__TEST_VERIFY__prod2', 'Claude Pro 1M', 50000, 'PAID', datetime('now'), datetime('now'))`
        )
        .run(`__TEST_VERIFY__hist_${i}`, `HIST-${i}`, `__TEST_VERIFY__buyer${i}`);
    }

    // 5. Buyer MCP create_direct_order WITHOUT payment_enabled === true -> PENDING_PAYMENT + gateway_payee_seller_id
    const directRes = await callMcp(
      'https://universal-mall-shop.pages.dev/api/mcp/buyer',
      { 'X-User-AI-Key': buyerKeyUnlimited },
      env,
      {
        jsonrpc: '2.0',
        id: 11,
        method: 'tools/call',
        params: {
          name: 'create_direct_order',
          arguments: { product_id: '__TEST_VERIFY__prod2', quantity: 1, max_total_core: 50000 },
        },
      }
    );
    const directJson: any = await directRes.json();
    assert.equal(directJson.result.isError, undefined);
    assert.equal(directJson.result.structuredContent.status, 'PENDING_PAYMENT');
    assert.equal(directJson.result.structuredContent.gateway_payee_seller_id, '__TEST_VERIFY__sel2');
    assert.ok(directJson.result.structuredContent.payment_instructions.vietqr_payload);

    // Seller should now be auto-promoted to mcp_eligible = 1
    const sellerAfterPromo = sqlite
      .prepare("SELECT mcp_eligible FROM sellers WHERE id = '__TEST_VERIFY__sel2'")
      .get() as any;
    assert.equal(Number(sellerAfterPromo?.mcp_eligible), 1);

    // Enforces max_total_core, per_order_spend_limit, and atomic daily_spend_limit
    const maxTotalBlocked = await callMcp(
      'https://universal-mall-shop.pages.dev/api/mcp/buyer',
      { 'X-User-AI-Key': buyerKeyUnlimited },
      env,
      {
        jsonrpc: '2.0',
        id: 12,
        method: 'tools/call',
        params: { name: 'create_direct_order', arguments: { product_id: '__TEST_VERIFY__prod2', quantity: 1, max_total_core: 40000 } },
      }
    );
    assert.equal(((await maxTotalBlocked.json()) as any).result.structuredContent.code, 'MAX_TOTAL_CORE_EXCEEDED');

    // buyerKeyCapped: daily=60000, per_order=55000 -> quantity 1 (50000) succeeds, second quantity 1 (50000) fails daily limit!
    const capOk = await callMcp(
      'https://universal-mall-shop.pages.dev/api/mcp/buyer',
      { 'X-User-AI-Key': buyerKeyCapped },
      env,
      {
        jsonrpc: '2.0',
        id: 13,
        method: 'tools/call',
        params: { name: 'create_direct_order', arguments: { product_id: '__TEST_VERIFY__prod2', quantity: 1 } },
      }
    );
    assert.equal(((await capOk.json()) as any).result.structuredContent.status, 'PENDING_PAYMENT');

    const capExceeded = await callMcp(
      'https://universal-mall-shop.pages.dev/api/mcp/buyer',
      { 'X-User-AI-Key': buyerKeyCapped },
      env,
      {
        jsonrpc: '2.0',
        id: 14,
        method: 'tools/call',
        params: { name: 'create_direct_order', arguments: { product_id: '__TEST_VERIFY__prod2', quantity: 1 } },
      }
    );
    assert.equal(((await capExceeded.json()) as any).result.structuredContent.code, 'WALLET_DAILY_LIMIT_EXCEEDED');

    // 6. Wave 2.3: Sandbox Mode (X-Mall-Mode: sandbox) produces sbx_* with ZERO D1 writes
    const ordersBeforeSbx = (sqlite.prepare('SELECT COUNT(*) AS cnt FROM seller_orders').get() as any).cnt;
    const codesBeforeSbx = (sqlite.prepare('SELECT COUNT(*) AS cnt FROM seller_codes').get() as any).cnt;

    const sbxOrderRes = await callMcp(
      'https://universal-mall-shop.pages.dev/api/mcp/buyer',
      { 'X-User-AI-Key': buyerKeyUnlimited, 'X-Mall-Mode': 'sandbox' },
      env,
      {
        jsonrpc: '2.0',
        id: 15,
        method: 'tools/call',
        params: { name: 'create_direct_order', arguments: { product_id: '__TEST_VERIFY__prod2', quantity: 1 } },
      }
    );
    const sbxOrderJson: any = await sbxOrderRes.json();
    assert.equal(sbxOrderJson.result.structuredContent.sandbox, true);
    assert.equal(sbxOrderJson.result.structuredContent.payment_mode, 'mock_payment');
    assert.ok(String(sbxOrderJson.result.structuredContent.order_id).startsWith('sbx_'));

    const sbxPushRes = await callMcp(
      'https://universal-mall-shop.pages.dev/api/mcp/seller',
      { 'X-Store-Key': storeSk, 'X-Mall-Mode': 'sandbox' },
      env,
      {
        jsonrpc: '2.0',
        id: 16,
        method: 'tools/call',
        params: { name: 'push_vault_codes', arguments: { product_id: '__TEST_VERIFY__prod2', codes: ['SBX-CODE-1'] } },
      }
    );
    assert.equal(((await sbxPushRes.json()) as any).result.structuredContent.sandbox, true);
    assert.equal((sqlite.prepare('SELECT COUNT(*) AS cnt FROM seller_orders').get() as any).cnt, ordersBeforeSbx);
    assert.equal((sqlite.prepare('SELECT COUNT(*) AS cnt FROM seller_codes').get() as any).cnt, codesBeforeSbx);

    // 6.5 Cross-lane Lane 1 + Lane 2: Seller MCP EXTERNAL_LINK validation & Buyer MCP redirect block
    const origFetchCh2 = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const uStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (uStr.startsWith('https://cloudflare-dns.com/dns-query')) {
        const u = new URL(uStr);
        const type = u.searchParams.get('type') === 'AAAA' ? 28 : 1;
        return new Response(
          JSON.stringify({ Status: 0, Answer: [{ type, data: type === 1 ? '104.18.2.1' : '2606:4700:10::6812:201' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return origFetchCh2(input, init);
    }) as typeof fetch;
    try {
      const blindExtRes = await callMcp(
        'https://universal-mall-shop.pages.dev/api/mcp/seller',
        { 'X-Store-Key': storeSk },
        env,
        {
          jsonrpc: '2.0',
          id: 161,
          method: 'tools/call',
          params: {
            name: 'seller_upsert_product',
            arguments: {
              name: '__TEST_VERIFY__ Blind Ext',
              price_core: 50000,
              fulfillment_mode: 'EXTERNAL_LINK',
              external_url: 'https://bit.ly/blind123',
            },
          },
        }
      );
      const blindExtJson: any = await blindExtRes.json();
      assert.equal(blindExtJson.result.isError, true);
      assert.equal(blindExtJson.result.structuredContent.code, 'BLIND_SHORTENER_NOT_ALLOWED');

      const okExtRes = await callMcp(
        'https://universal-mall-shop.pages.dev/api/mcp/seller',
        { 'X-Store-Key': storeSk },
        env,
        {
          jsonrpc: '2.0',
          id: 162,
          method: 'tools/call',
          params: {
            name: 'seller_upsert_product',
            arguments: {
              name: '__TEST_VERIFY__ Shopee Ext Item',
              price_core: 120000,
              fulfillment_mode: 'EXTERNAL_LINK',
              external_url: 'https://shopee.vn/product/111/222',
            },
          },
        }
      );
      const okExtJson: any = await okExtRes.json();
      assert.equal(okExtJson.result.isError, undefined);
      const extProdId = okExtJson.result.structuredContent.product.id;
      assert.equal(okExtJson.result.structuredContent.product.fulfillment_mode, 'EXTERNAL_LINK');
      assert.equal(okExtJson.result.structuredContent.product.delivery_type, 'EXTERNAL');
      assert.equal(okExtJson.result.structuredContent.product.external_platform, 'SHOPEE');

      const extRowDb = sqlite
        .prepare('SELECT fulfillment_mode, delivery_type, external_platform, external_domain, resell_enabled FROM seller_products WHERE id = ?')
        .get(extProdId) as any;
      assert.equal(extRowDb.fulfillment_mode, 'EXTERNAL_LINK');
      assert.equal(extRowDb.delivery_type, 'EXTERNAL');
      assert.equal(extRowDb.external_platform, 'SHOPEE');
      assert.equal(Number(extRowDb.resell_enabled), 0);

      sqlite.prepare("UPDATE seller_products SET status = 'APPROVED' WHERE id = ?").run(extProdId);

      const buyerExtDetail = await callMcp(
        'https://universal-mall-shop.pages.dev/api/mcp/buyer',
        { 'X-User-AI-Key': buyerKeyUnlimited },
        env,
        {
          jsonrpc: '2.0',
          id: 163,
          method: 'tools/call',
          params: { name: 'get_product_detail', arguments: { product_id: extProdId } },
        }
      );
      const buyerExtDetailJson: any = await buyerExtDetail.json();
      assert.equal(buyerExtDetailJson.result.structuredContent.product.external_platform, 'SHOPEE');
      assert.equal(buyerExtDetailJson.result.structuredContent.product.outbound_path, `/api/out/${extProdId}`);
      assert.equal(buyerExtDetailJson.result.structuredContent.product.external_url, undefined);

      const buyerExtOrder = await callMcp(
        'https://universal-mall-shop.pages.dev/api/mcp/buyer',
        { 'X-User-AI-Key': buyerKeyUnlimited },
        env,
        {
          jsonrpc: '2.0',
          id: 164,
          method: 'tools/call',
          params: { name: 'create_direct_order', arguments: { product_id: extProdId, quantity: 1 } },
        }
      );
      const buyerExtOrderJson: any = await buyerExtOrder.json();
      assert.equal(buyerExtOrderJson.result.isError, true);
      assert.equal(buyerExtOrderJson.result.structuredContent.code, 'EXTERNAL_LISTING_REDIRECT_ONLY');
      assert.equal(buyerExtOrderJson.result.structuredContent.outbound_path, `/api/out/${extProdId}`);

      // Switch back to internal AUTO_VAULT clears external_* columns
      const switchBackRes = await callMcp(
        'https://universal-mall-shop.pages.dev/api/mcp/seller',
        { 'X-Store-Key': storeSk },
        env,
        {
          jsonrpc: '2.0',
          id: 165,
          method: 'tools/call',
          params: {
            name: 'seller_upsert_product',
            arguments: { product_id: extProdId, fulfillment_mode: 'AUTO_VAULT' },
          },
        }
      );
      const switchBackJson: any = await switchBackRes.json();
      assert.equal(switchBackJson.result.structuredContent.updated.fulfillment_mode, 'AUTO_VAULT');
      const clearedExt = sqlite
        .prepare('SELECT fulfillment_mode, delivery_type, external_url, external_platform, external_domain FROM seller_products WHERE id = ?')
        .get(extProdId) as any;
      assert.equal(clearedExt.fulfillment_mode, 'AUTO_VAULT');
      assert.equal(clearedExt.delivery_type, 'AUTO');
      assert.equal(clearedExt.external_url, null);
      assert.equal(clearedExt.external_platform, null);
      assert.equal(clearedExt.external_domain, null);

      // 6.6 F3 & F4 Regression: AUTO_VAULT live seller_codes count, get_vault_item, SPEC aliases, seller_dynamic_pricing, seller_affiliate_auto_resell, update OTHER_EXTERNAL -> PENDING_REVIEW & TRIAL max-5 limit
      // Deliberately set stale stock_quantity = 999 on AUTO_VAULT product; get_product_details must return real remaining IN_STOCK seller_codes count (7 seeded - 2 reserved by live qty=1 orders = 5)
      sqlite.prepare("UPDATE seller_products SET stock_quantity = 999 WHERE id = '__TEST_VERIFY__prod2'").run();
      const detailsLiveStockRes = await callMcp(
        'https://universal-mall-shop.pages.dev/api/mcp/buyer',
        { 'X-User-AI-Key': buyerKeyUnlimited },
        env,
        {
          jsonrpc: '2.0',
          id: 166,
          method: 'tools/call',
          params: { name: 'get_product_details', arguments: { product_id: '__TEST_VERIFY__prod2' } },
        }
      );
      const detailsLiveStockJson: any = await detailsLiveStockRes.json();
      assert.equal(detailsLiveStockJson.result.structuredContent.product.stock_quantity, 5, 'get_product_details must report real IN_STOCK seller_codes count');
      const reservedLiveCodesRow = sqlite
        .prepare("SELECT COUNT(*) AS cnt FROM seller_codes WHERE product_id = '__TEST_VERIFY__prod2' AND status = 'RESERVED'")
        .get() as any;
      assert.equal(Number(reservedLiveCodesRow?.cnt || 0), 2, 'Two live qty=1 create_direct_order calls must atomically reserve 2 codes');

      const searchAliasRes = await callMcp(
        'https://universal-mall-shop.pages.dev/api/mcp/buyer',
        { 'X-User-AI-Key': buyerKeyUnlimited },
        env,
        { jsonrpc: '2.0', id: 167, method: 'tools/call', params: { name: 'search_digital_goods', arguments: { query: 'Claude' } } }
      );
      assert.ok(((await searchAliasRes.json()) as any).result.structuredContent.count >= 1);

      const trustAliasRes = await callMcp(
        'https://universal-mall-shop.pages.dev/api/mcp/buyer',
        { 'X-User-AI-Key': buyerKeyUnlimited },
        env,
        { jsonrpc: '2.0', id: 168, method: 'tools/call', params: { name: 'check_seller_trust', arguments: { seller_slug: 'alpha-ai-store' } } }
      );
      assert.equal(((await trustAliasRes.json()) as any).result.structuredContent.store.slug, 'alpha-ai-store');

      // get_vault_item checks: unpaid -> 403, cross-buyer -> 403, not-found -> 404, sandbox -> mock, paid own -> delivered_code
      const pendingVaultRes = await callMcp(
        'https://universal-mall-shop.pages.dev/api/mcp/buyer',
        { 'X-User-AI-Key': buyerKeyUnlimited },
        env,
        { jsonrpc: '2.0', id: 169, method: 'tools/call', params: { name: 'get_vault_item', arguments: { order_id: directJson.result.structuredContent.order_id } } }
      );
      const pendingVaultJson: any = await pendingVaultRes.json();
      assert.equal(pendingVaultJson.result.isError, true);
      assert.equal(pendingVaultJson.result.structuredContent.code, 'ORDER_NOT_PAID');

      const crossVaultRes = await callMcp(
        'https://universal-mall-shop.pages.dev/api/mcp/buyer',
        { 'X-User-AI-Key': buyerKeyUnlimited },
        env,
        { jsonrpc: '2.0', id: 170, method: 'tools/call', params: { name: 'get_vault_item', arguments: { order_id: '__TEST_VERIFY__hist_3' } } }
      );
      const crossVaultJson: any = await crossVaultRes.json();
      assert.equal(crossVaultJson.result.isError, true);
      assert.equal(crossVaultJson.result.structuredContent.code, 'FORBIDDEN_ORDER_ACCESS');

      const missingVaultRes = await callMcp(
        'https://universal-mall-shop.pages.dev/api/mcp/buyer',
        { 'X-User-AI-Key': buyerKeyUnlimited },
        env,
        { jsonrpc: '2.0', id: 171, method: 'tools/call', params: { name: 'get_vault_item', arguments: { order_id: 'does_not_exist' } } }
      );
      assert.equal(((await missingVaultRes.json()) as any).result.structuredContent.code, 'ORDER_NOT_FOUND');

      const sbxVaultRes = await callMcp(
        'https://universal-mall-shop.pages.dev/api/mcp/buyer',
        { 'X-User-AI-Key': buyerKeyUnlimited, 'X-Mall-Mode': 'sandbox' },
        env,
        { jsonrpc: '2.0', id: 172, method: 'tools/call', params: { name: 'get_vault_item', arguments: { order_id: '__TEST_VERIFY__hist_1' } } }
      );
      assert.equal(((await sbxVaultRes.json()) as any).result.structuredContent.sandbox, true);

      sqlite.prepare("UPDATE seller_orders SET delivered_code = 'VAULT-CODE-XYZ-99' WHERE id = '__TEST_VERIFY__hist_1'").run();
      const okVaultRes = await callMcp(
        'https://universal-mall-shop.pages.dev/api/mcp/buyer',
        { 'X-User-AI-Key': buyerKeyUnlimited },
        env,
        { jsonrpc: '2.0', id: 173, method: 'tools/call', params: { name: 'get_vault_item', arguments: { order_id: '__TEST_VERIFY__hist_1' } } }
      );
      assert.equal(((await okVaultRes.json()) as any).result.structuredContent.delivered_code, 'VAULT-CODE-XYZ-99');

      // Seller MCP: seller_sync_vault_codes, seller_affiliate_auto_resell, seller_dynamic_pricing
      const syncVaultRes = await callMcp(
        'https://universal-mall-shop.pages.dev/api/mcp/seller',
        { 'X-Store-Key': storeSk },
        env,
        {
          jsonrpc: '2.0',
          id: 174,
          method: 'tools/call',
          params: { name: 'seller_sync_vault_codes', arguments: { product_id: extProdId, codes: ['KEY-SYNC-01'] } },
        }
      );
      assert.equal(((await syncVaultRes.json()) as any).result.structuredContent.inserted_count, 1);

      const resellOkRes = await callMcp(
        'https://universal-mall-shop.pages.dev/api/mcp/seller',
        { 'X-Store-Key': storeSk },
        env,
        {
          jsonrpc: '2.0',
          id: 175,
          method: 'tools/call',
          params: {
            name: 'seller_affiliate_auto_resell',
            arguments: {
              product_id: extProdId,
              resell_enabled: true,
              resell_discount_pct: 10,
              resell_commission_pct: 5,
              resell_map_price: 90000,
            },
          },
        }
      );
      assert.equal(((await resellOkRes.json()) as any).result.structuredContent.updated.resell_enabled, true);

      const belowMapRes = await callMcp(
        'https://universal-mall-shop.pages.dev/api/mcp/seller',
        { 'X-Store-Key': storeSk },
        env,
        {
          jsonrpc: '2.0',
          id: 176,
          method: 'tools/call',
          params: { name: 'seller_dynamic_pricing', arguments: { product_id: extProdId, price_core: 50000 } },
        }
      );
      assert.equal(((await belowMapRes.json()) as any).result.structuredContent.code, 'PRICE_BELOW_MAP_FLOOR');

      const priceOkRes = await callMcp(
        'https://universal-mall-shop.pages.dev/api/mcp/seller',
        { 'X-Store-Key': storeSk },
        env,
        {
          jsonrpc: '2.0',
          id: 177,
          method: 'tools/call',
          params: { name: 'seller_dynamic_pricing', arguments: { product_id: extProdId, price_core: 110000 } },
        }
      );
      assert.equal(((await priceOkRes.json()) as any).result.structuredContent.updated.price_core, 110000);

      // F4: Update path converting to OTHER_EXTERNAL forces PENDING_REVIEW
      const updateOtherExtRes = await callMcp(
        'https://universal-mall-shop.pages.dev/api/mcp/seller',
        { 'X-Store-Key': storeSk },
        env,
        {
          jsonrpc: '2.0',
          id: 178,
          method: 'tools/call',
          params: {
            name: 'update_product',
            arguments: {
              product_id: extProdId,
              fulfillment_mode: 'EXTERNAL_LINK',
              external_url: 'https://custom-store.example.com/item-99',
            },
          },
        }
      );
      const updateOtherExtJson: any = await updateOtherExtRes.json();
      assert.equal(updateOtherExtJson.result.structuredContent.updated.status, 'PENDING_REVIEW');
      assert.equal(updateOtherExtJson.result.structuredContent.updated.external_platform, 'OTHER_EXTERNAL');

      // Resell rejected on EXTERNAL_LINK
      const resellExtRes = await callMcp(
        'https://universal-mall-shop.pages.dev/api/mcp/seller',
        { 'X-Store-Key': storeSk },
        env,
        {
          jsonrpc: '2.0',
          id: 179,
          method: 'tools/call',
          params: { name: 'seller_affiliate_auto_resell', arguments: { product_id: extProdId, resell_enabled: true } },
        }
      );
      assert.equal(((await resellExtRes.json()) as any).result.structuredContent.code, 'EXTERNAL_LINK_RESELL_FORBIDDEN');

      // F4: TRIAL seller max 5 EXTERNAL_LINK limit on update_product
      sqlite.prepare("UPDATE sellers SET status = 'TRIAL' WHERE id = '__TEST_VERIFY__sel2'").run();
      for (let k = 1; k <= 4; k++) {
        sqlite
          .prepare(
            `INSERT INTO seller_products (id, seller_id, game_slug, game_name, name, cover_url, price_core, warranty_type, warranty_hours, delivery_type, status, product_type, industry_id, fulfillment_mode, external_url, external_platform, external_domain)
             VALUES (?, '__TEST_VERIFY__sel2', 'universal-digital', 'digital_service', ?, '/package-placeholder.svg', 50000, '24H', 24, 'EXTERNAL', 'PENDING_REVIEW', 'digital', 'digital_service', 'EXTERNAL_LINK', 'https://shopee.vn/p/1', 'SHOPEE', 'shopee.vn')`
          )
          .run(`__TEST_VERIFY__trial_ext_${k}`, `Trial Ext ${k}`);
      }
      const trialCapUpdateRes = await callMcp(
        'https://universal-mall-shop.pages.dev/api/mcp/seller',
        { 'X-Store-Key': storeSk },
        env,
        {
          jsonrpc: '2.0',
          id: 180,
          method: 'tools/call',
          params: {
            name: 'update_product',
            arguments: {
              product_id: '__TEST_VERIFY__prod2',
              fulfillment_mode: 'EXTERNAL_LINK',
              external_url: 'https://shopee.vn/p/overflow',
            },
          },
        }
      );
      const trialCapUpdateJson: any = await trialCapUpdateRes.json();
      assert.equal(trialCapUpdateJson.result.isError, true);
      assert.equal(trialCapUpdateJson.result.structuredContent.code, 'TRIAL_EXTERNAL_LINK_LIMIT_EXCEEDED');
      sqlite.prepare("UPDATE sellers SET status = 'ACTIVE' WHERE id = '__TEST_VERIFY__sel2'").run();
    } finally {
      globalThis.fetch = origFetchCh2;
    }

    // 7. Soft-Quarantine: >= 2 REPORTED orders from >= 2 distinct trusted buyers (trust_score >= 70) in 24h
    await callMcp(
      'https://universal-mall-shop.pages.dev/api/mcp/buyer',
      { 'X-User-AI-Key': buyerKeyUnlimited },
      env,
      {
        jsonrpc: '2.0',
        id: 17,
        method: 'tools/call',
        params: { name: 'report_order', arguments: { order_id: '__TEST_VERIFY__hist_1', reason: 'INVALID_CODE' } },
      }
    );
    const buyer3Tok = await createSignedToken('__TEST_VERIFY__buyer3', TEST_JWT_SECRET);
    const rep2Res = await callMcp(
      'https://universal-mall-shop.pages.dev/api/mcp/buyer',
      { Authorization: `Bearer ${buyer3Tok}` },
      env,
      {
        jsonrpc: '2.0',
        id: 18,
        method: 'tools/call',
        params: { name: 'report_order', arguments: { order_id: '__TEST_VERIFY__hist_3', reason: 'DUPLICATE_CODE' } },
      }
    );
    const rep2Json: any = await rep2Res.json();
    assert.equal(rep2Json.result.structuredContent.seller_mcp_trust.quarantined, true);

    const quarantinedSeller = sqlite
      .prepare("SELECT mcp_eligible, mcp_quarantined_until FROM sellers WHERE id = '__TEST_VERIFY__sel2'")
      .get() as any;
    assert.equal(Number(quarantinedSeller.mcp_eligible), 0);
    assert.ok(quarantinedSeller.mcp_quarantined_until);

    const suspendedKey = sqlite
      .prepare("SELECT is_active FROM seller_api_keys WHERE id = '__TEST_VERIFY__sak2'")
      .get() as any;
    assert.equal(Number(suspendedKey.is_active), 0);

    const quarantineLog = sqlite
      .prepare("SELECT severity FROM security_logs WHERE action = 'SELLER_MCP_SOFT_QUARANTINE' AND target_id = '__TEST_VERIFY__sel2'")
      .get() as any;
    assert.equal(quarantineLog?.severity, 'CRITICAL');

    console.log('ALL PHASE 2 UCP + LLMS + MARKDOWN + MCP + TRUST GATE + SANDBOX TESTS PASSED');
  } finally {
    sqlite.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
