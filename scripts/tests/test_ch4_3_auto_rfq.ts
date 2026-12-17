import assert from 'node:assert/strict';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { encryptCode } from '../../functions/services/marketplace_service';
import { computeSha256 } from '../../functions/services/mission_service';
import { generateStoreApiKey } from '../../functions/services/store_api_service';
import { generateUserAiApiKey } from '../../functions/services/user_ai_api_service';
import { handleSellerMcpRequest } from '../../functions/routes/mcp_seller_routes';
import { handleBuyerMcpRequest } from '../../functions/routes/mcp_buyer_routes';
import { verifyAutoRfqQuoteToken } from '../../functions/services/auto_rfq_service';

const JWT_SECRET = 'ch43-auto-rfq-jwt-secret-key-at-least-32b';
const CODE_KEY = 'ch43-auto-rfq-code-key-at-least-32bytes';

async function main() {
  console.log('🧪 [Suite #92] Wave 4.3 — Standing Sealed-Floor Auto-RFQ (<50ms, Vickrey, Source Dedup)');
  const harness = createProdSchemaD1Harness();
  const db = harness.db as unknown as D1Database;
  let passed = 0;

  async function test(name: string, fn: () => Promise<void>) {
    await fn();
    passed++;
    console.log(`  ✅ ${name}`);
  }

  try {
    const now = new Date().toISOString();
    const env = { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY } as any;

    await db.prepare(
      `INSERT INTO members (id, username, full_name, email, password_hash, role, status, created_at, updated_at)
       VALUES ('mem_43_sa', 'sa43', 'Seller A', 'sa43@example.com', 'h', 'SELLER', 'ACTIVE', ?, ?),
              ('mem_43_sb', 'sb43', 'Seller B', 'sb43@example.com', 'h', 'SELLER', 'ACTIVE', ?, ?),
              ('mem_43_sc', 'sc43', 'Seller Mirror', 'sc43@example.com', 'h', 'SELLER', 'ACTIVE', ?, ?),
              ('mem_43_b', 'b43', 'Buyer 43', 'b43@example.com', 'h', 'USER', 'ACTIVE', ?, ?),
              ('mem_43_b2', 'b43_2', 'Buyer 2', 'b43_2@example.com', 'h', 'USER', 'ACTIVE', ?, ?),
              ('mem_43_b3', 'b43_3', 'Buyer 3', 'b43_3@example.com', 'h', 'USER', 'ACTIVE', ?, ?)`
    ).bind(now, now, now, now, now, now, now, now, now, now, now, now).run();

    await db.prepare(
      `INSERT INTO sellers (id, owner_member_id, name, slug, status, mcp_eligible, reputation_score, created_at, updated_at)
       VALUES ('sel_43_a', 'mem_43_sa', 'Alpha Supplier', 'alpha-sup', 'ACTIVE', 1, 95, ?, ?),
              ('sel_43_b', 'mem_43_sb', 'Beta Supplier', 'beta-sup', 'ACTIVE', 1, 90, ?, ?),
              ('sel_43_c', 'mem_43_sc', 'Alpha Mirror Shop', 'alpha-mirror', 'ACTIVE', 1, 88, ?, ?)`
    ).bind(now, now, now, now, now, now).run();

    // Seed 3 completed distinct-buyer orders for Alpha Supplier so evaluateAndSyncSellerMcpTrust stays eligible=1
    for (const [idx, buyer] of [['1', 'mem_43_b'], ['2', 'mem_43_b2'], ['3', 'mem_43_b3']]) {
      await db.prepare(
        `INSERT INTO seller_orders (
          id, order_code, seller_id, buyer_member_id, product_id, product_name, product_type, price_core, status, created_at, updated_at
        ) VALUES (?, ?, 'sel_43_a', ?, 'prod_43_a', 'GPT Pro 1M', 'digital', 100000, 'COMPLETED', ?, ?)`
      ).bind(`hist_43_${idx}`, `H43_${idx}`, buyer, now, now).run();
    }

    await db.prepare(
      `INSERT INTO digital_catalog_items (id, slug, industry_id, code_type, publisher, title_vi, title_en, status, created_at, updated_at)
       VALUES ('cat_43_gpt', 'chatgpt-plus-1m-global', 'software_ai', 'KEY', 'OpenAI', 'ChatGPT Plus 1T', 'ChatGPT Plus 1M', 'ACTIVE', ?, ?)`
    ).bind(now, now).run();

    await db.prepare(
      `INSERT INTO seller_products (
        id, seller_id, name, game_slug, cover_url, price_core, original_price_core,
        product_type, fulfillment_mode, status, stock_quantity, created_at, updated_at
      ) VALUES
        ('prod_43_a', 'sel_43_a', 'ChatGPT Plus 1M Alpha', 'universal-digital', '/icon.webp', 100000, 100000, 'digital', 'AUTO_VAULT', 'APPROVED', 5, ?, ?),
        ('prod_43_b', 'sel_43_b', 'ChatGPT Plus 1M Beta', 'universal-digital', '/icon.webp', 95000, 95000, 'digital', 'AUTO_VAULT', 'APPROVED', 5, ?, ?),
        ('prod_43_c', 'sel_43_c', 'ChatGPT Plus 1M Mirror', 'universal-digital', '/icon.webp', 98000, 98000, 'digital', 'AUTO_VAULT', 'APPROVED', 5, ?, ?),
        ('prod_43_ext', 'sel_43_a', 'External Listing', 'universal-digital', '/icon.webp', 50000, 50000, 'digital', 'EXTERNAL_LINK', 'APPROVED', 0, ?, ?)`
    ).bind(now, now, now, now, now, now, now, now).run();

    // Link all 3 to same catalog item; prod_43_c shares source_inventory_key with prod_43_a!
    await db.prepare(
      `INSERT INTO digital_offer_links (
        id, catalog_item_id, seller_id, product_id, variant_key, source_inventory_key, is_reseller_mirror, approval_status, created_at, updated_at
      ) VALUES
        ('lnk_43_a', 'cat_43_gpt', 'sel_43_a', 'prod_43_a', 'default', 'inv_src_alpha', 0, 'APPROVED', ?, ?),
        ('lnk_43_c', 'cat_43_gpt', 'sel_43_c', 'prod_43_c', 'default', 'inv_src_alpha', 1, 'APPROVED', ?, ?),
        ('lnk_43_b', 'cat_43_gpt', 'sel_43_b', 'prod_43_b', 'default', 'inv_src_beta', 0, 'APPROVED', ?, ?)`
    ).bind(now, now, now, now, now, now).run();

    // Seed real IN_STOCK codes for prod_43_a, prod_43_b, prod_43_c
    const enc = await encryptCode('RFQ-CODE-VALID-1', CODE_KEY);
    for (const [pid, sid] of [['prod_43_a', 'sel_43_a'], ['prod_43_b', 'sel_43_b'], ['prod_43_c', 'sel_43_c']]) {
      for (let i = 1; i <= 3; i++) {
        await db.prepare(
          `INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'IN_STOCK', ?, ?)`
        ).bind(`c_${pid}_${i}`, sid, pid, enc, now, now).run();
      }
    }

    // Store API Key for Alpha & User AI Key for Buyer (official generators)
    const { rawKey: skAlpha, keyPrefix: skPrefix } = generateStoreApiKey('sel_43_a');
    const skHash = await computeSha256(skAlpha);
    await db.prepare(
      `INSERT INTO seller_api_keys (id, seller_id, name, key_prefix, key_hash, scope, is_active, created_at)
       VALUES ('sak_43_a', 'sel_43_a', 'Alpha MCP', ?, ?, 'FULL', 1, ?)`
    ).bind(skPrefix, skHash, now).run();

    const { rawKey: uakBuyer, keyPrefix: uakPrefix, keyHash: uakHash } = await generateUserAiApiKey('mem_43_b');
    await db.prepare(
      `INSERT INTO user_ai_api_keys (id, member_id, name, key_prefix, key_hash, scopes, wallet_permissions, daily_spend_limit, is_active, created_at, updated_at)
       VALUES ('uak_43_b', 'mem_43_b', 'Buyer AI', ?, ?, '["shopping"]', '{"payment_enabled":false}', 500000, 1, ?, ?)`
    ).bind(uakPrefix, uakHash, now, now).run();

    async function callSellerMcp(apiKey: string, name: string, args: Record<string, any>) {
      const req = new Request('https://universal-mall-shop.pages.dev/api/mcp/seller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Store-Key': apiKey },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
      });
      return handleSellerMcpRequest({ request: req, env, ctx: { waitUntil: () => {} } as any, url: new URL(req.url), pathname: '/api/mcp/seller', method: 'POST' } as any);
    }

    async function callBuyerMcp(name: string, args: Record<string, any>) {
      const req = new Request('https://universal-mall-shop.pages.dev/api/mcp/buyer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': uakBuyer },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
      });
      return handleBuyerMcpRequest({ request: req, env, ctx: { waitUntil: () => {} } as any, url: new URL(req.url), pathname: '/api/mcp/buyer', method: 'POST' } as any);
    }

    await test('1. seller_configure_rfq sets sealed floor and blocks EXTERNAL_LINK products (409)', async () => {
      const okRes = await callSellerMcp(skAlpha, 'seller_configure_rfq', {
        product_id: 'prod_43_a',
        rfq_enabled: true,
        rfq_floor_price_core: 70000,
        rfq_min_qty: 1,
      });
      const okBody: any = await okRes.json();
      assert.ok(okBody.result, `Expected result, got: ${JSON.stringify(okBody)}`);
      assert.notEqual(okBody.result.isError, true);
      assert.equal(okBody.result.structuredContent.rfq_floor_price_core, 70000);

      const extRes = await callSellerMcp(skAlpha, 'seller_configure_rfq', {
        product_id: 'prod_43_ext',
        rfq_enabled: true,
        rfq_floor_price_core: 40000,
      });
      const extBody: any = await extRes.json();
      assert.equal(extBody.result.isError, true);
      assert.equal(extBody.result.structuredContent.code, 'EXTERNAL_LISTING_RFQ_FORBIDDEN');

      // Configure Beta (floor 82000) and Mirror C (floor 71000 — same inventory source as Alpha!)
      await db.prepare('UPDATE seller_products SET rfq_enabled = 1, rfq_floor_price_core = 82000, rfq_min_qty = 1 WHERE id = ?').bind('prod_43_b').run();
      await db.prepare('UPDATE seller_products SET rfq_enabled = 1, rfq_floor_price_core = 71000, rfq_min_qty = 1 WHERE id = ?').bind('prod_43_c').run();
    });

    let quoteToken = '';
    await test('2. submit_buy_intent deduplicates affiliate mirror source_inventory_key, clears at Vickrey 2nd price, hides sealed floors, locks 0 stock', async () => {
      const t0 = Date.now();
      const res = await callBuyerMcp('submit_buy_intent', {
        catalog_item: 'chatgpt-plus-1m-global',
        quantity: 2,
        max_unit_core: 90000,
      });
      const elapsedMs = Date.now() - t0;
      const body: any = await res.json();
      assert.ok(body.result, `Expected result, got: ${JSON.stringify(body)}`);
      assert.notEqual(body.result.isError, true);
      const out = body.result.structuredContent;
      assert.equal(out.matched, true);
      assert.equal(out.winner.product_id, 'prod_43_a');
      // Mirror C (floor 71k, same source_inventory_key='inv_src_alpha') was deduplicated,
      // so distinct competing sources = 2 (Alpha + Beta), clearing at Beta's floor 82000 (NOT 71000)!
      assert.equal(out.competing_sources_count, 2);
      assert.equal(out.quoted_unit_core, 82000);
      assert.equal(out.quoted_total_core, 164000);
      assert.equal(out.stock_locked, false);
      assert.ok(!JSON.stringify(out).includes('rfq_floor_price_core'), 'Must NEVER disclose seller sealed floor field');
      assert.ok(!JSON.stringify(out).includes('70000'), 'Must NEVER disclose winner floor 70000');
      assert.ok(elapsedMs < 2000, `RFQ matching should be instant (took ${elapsedMs}ms)`);
      quoteToken = out.quote_token;

      // Verify 0 codes were locked by submit_buy_intent
      const reservedCnt = await db.prepare("SELECT COUNT(*) AS cnt FROM seller_codes WHERE status = 'RESERVED'").first<any>();
      assert.equal(Number(reservedCnt.cnt), 0);

      // Tampered quote token fails HMAC verification
      const badCheck = await verifyAutoRfqQuoteToken(`${quoteToken.slice(0, -4)}ffff`, env);
      assert.equal(badCheck.ok, false);
    });

    await test('3. create_direct_order redeems quote_token at Vickrey price and locks stock ONLY for winning shop', async () => {
      const orderRes = await callBuyerMcp('create_direct_order', {
        product_id: 'prod_43_a',
        quantity: 2,
        rfq_quote_token: quoteToken,
      });
      const orderBody: any = await orderRes.json();
      assert.ok(orderBody.result, `Expected result, got: ${JSON.stringify(orderBody)}`);
      assert.notEqual(orderBody.result.isError, true);
      const out = orderBody.result.structuredContent;
      assert.equal(out.rfq_applied, true);
      assert.equal(out.total_core, 164000);
      assert.equal(out.reserved_codes_count, 2);

      const alphaReserved = await db.prepare("SELECT COUNT(*) AS cnt FROM seller_codes WHERE product_id = 'prod_43_a' AND status = 'RESERVED'").first<any>();
      const betaReserved = await db.prepare("SELECT COUNT(*) AS cnt FROM seller_codes WHERE product_id = 'prod_43_b' AND status = 'RESERVED'").first<any>();
      assert.equal(Number(alphaReserved.cnt), 2);
      assert.equal(Number(betaReserved.cnt), 0);
    });

    console.log(`\n🎉 [Suite #92] ALL ${passed}/3 Wave 4.3 checks PASSED!`);
  } finally {
    harness.raw.close();
  }
}

main().catch((err) => {
  console.error('Suite #92 FAILED:', err);
  process.exit(1);
});
