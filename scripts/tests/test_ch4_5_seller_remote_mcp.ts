import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  REMOTE_MCP_MAX_RESPONSE_BYTES,
  invokeSellerRemoteMcpTool,
  revokeSellerRemoteMcpItem,
  saveSellerRemoteMcpEndpoint,
  syncSellerRemoteMcpInventory,
  validateRemoteMcpEndpointUrlSync,
  verifySellerRemoteMcpEndpoint,
} from '../../functions/services/seller_remote_mcp_service';
import { settleDirectGatewayOrders } from '../../functions/services/seller_gateway_shared';
import { handleSellerRemoteMcpEndpointRequest } from '../../functions/api/seller/mcp-endpoint/index';
import { generateStoreApiKey } from '../../functions/services/store_api_service';
import { generateUserAiApiKey } from '../../functions/services/user_ai_api_service';
import { computeSha256 } from '../../functions/services/mission_service';
import starterWorker from '../../public/templates/seller-mcp-starter.mjs';

const MASTER_KEY = 'ch45-remote-mcp-master-key-32bytes-ok';

async function main() {
  console.log('🧪 [Suite #94] Wave 4.5 — Seller Remote MCP Bridge, Starter v2.0.1 & 2-Phase Settlement');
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
    const env = {
      DB: db,
      MARKETPLACE_CODE_KEY: MASTER_KEY,
      MCP_CREDENTIAL_MASTER_KEY: MASTER_KEY,
      JWT_SECRET: MASTER_KEY,
    } as any;

    await db.prepare(
      `INSERT INTO members (id, username, full_name, email, password_hash, role, status, created_at, updated_at)
       VALUES ('mem_45_s', 's45', 'Seller 45', 's45@example.com', 'h', 'SELLER', 'ACTIVE', ?, ?),
              ('mem_45_b', 'b45', 'Buyer 45', 'b45@example.com', 'h', 'USER', 'ACTIVE', ?, ?)`
    ).bind(now, now, now, now).run();

    await db.prepare(
      `INSERT INTO sellers (id, owner_member_id, name, slug, status, mcp_eligible, reputation_score, created_at, updated_at)
       VALUES ('sel_45', 'mem_45_s', 'Remote MCP Shop', 'remote-mcp-shop', 'ACTIVE', 1, 95, ?, ?)`
    ).bind(now, now).run();

    await db.prepare(
      `INSERT INTO seller_products (
        id, seller_id, name, game_slug, cover_url, sku, price_core, original_price_core,
        product_type, fulfillment_mode, status, stock_quantity, created_at, updated_at
      ) VALUES
        ('prod_45_static', 'sel_45', 'SF4 VIP Key', 'universal-digital', '/icon.webp', 'sf4_vip', 50000, 50000, 'digital', 'REMOTE_MCP', 'APPROVED', 0, ?, ?),
        ('prod_45_lease', 'sel_45', 'AI Tool 1H', 'universal-digital', '/icon.webp', 'ai_tool_1h', 10000, 10000, 'digital', 'REMOTE_MCP', 'APPROVED', 0, ?, ?)`
    ).bind(now, now, now, now).run();

    await db.prepare(
      `INSERT INTO seller_product_digital_configs (product_id, seller_id, delivery_mode, warranty_hours, created_at, updated_at)
       VALUES ('prod_45_static', 'sel_45', 'REMOTE_MCP', 24, ?, ?),
              ('prod_45_lease', 'sel_45', 'REMOTE_MCP', 1, ?, ?)`
    ).bind(now, now, now, now).run();

    await test('1. SSRF blocks port 8443, platform domains (*.pages.dev / codegame.shop), HTTP & private IPs; static CDN routes/headers verified', async () => {
      assert.equal(validateRemoteMcpEndpointUrlSync('https://mcp.shop.example.com/mcp').ok, true);
      assert.equal(validateRemoteMcpEndpointUrlSync('https://mcp.shop.example.com:443/mcp').ok, true);
      const port8443 = validateRemoteMcpEndpointUrlSync('https://mcp.shop.example.com:8443/mcp');
      assert.equal(port8443.ok, false);
      assert.equal(port8443.reason, 'REMOTE_MCP_PORT_443_ONLY');
      const pagesDev = validateRemoteMcpEndpointUrlSync('https://universal-mall-shop.pages.dev/mcp');
      assert.equal(pagesDev.ok, false);
      assert.equal(pagesDev.reason, 'PLATFORM_DOMAIN_FORBIDDEN');
      const cgShop = validateRemoteMcpEndpointUrlSync('https://api.codegame.shop/mcp');
      assert.equal(cgShop.ok, false);
      assert.equal(cgShop.reason, 'PLATFORM_DOMAIN_FORBIDDEN');
      assert.equal(validateRemoteMcpEndpointUrlSync('http://mcp.shop.example.com/mcp').ok, false);
      assert.equal(validateRemoteMcpEndpointUrlSync('https://127.0.0.1/mcp').ok, false);

      const routesJson = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public', '_routes.json'), 'utf8'));
      assert.ok(Array.isArray(routesJson.exclude) && routesJson.exclude.includes('/templates/*'));
      const headersTxt = fs.readFileSync(path.join(process.cwd(), 'public', '_headers'), 'utf8');
      assert.ok(headersTxt.includes('/templates/*') && headersTxt.includes('Content-Disposition: attachment'));
    });

    let signingSecret = '';
    await test('2. Handshake, inventory sync, 2-phase PAID->provision & revoke work end-to-end against real starter v2.0.1', async () => {
      const saved = await saveSellerRemoteMcpEndpoint({
        db,
        env,
        sellerId: 'sel_45',
        endpointUrl: 'https://mcp.merchant.example.com/mcp',
        skipDnsCheck: true,
      });
      assert.equal(saved.ok, true);
      if (!saved.ok) return;
      signingSecret = saved.raw_secret!;
      assert.ok(signingSecret.startsWith('wcg_rmcp_'));

      // Bridge fetch directly into the real public/templates/seller-mcp-starter.mjs fetch handler
      const starterEnv = {
        MALL_SIGNING_SECRET: signingSecret,
        MALL_SELLER_ID: 'sel_45',
        ALLOW_IN_MEMORY_DEMO: 'true',
      };
      const starterFetch: typeof fetch = async (input, init) => {
        const req = new Request(String(input), init);
        return starterWorker.fetch(req, starterEnv);
      };

      // Verify handshake
      const ver = await verifySellerRemoteMcpEndpoint({
        db,
        env,
        sellerId: 'sel_45',
        fetchImpl: starterFetch,
        skipDnsCheck: true,
      });
      assert.equal(ver.ok, true);
      if (ver.ok) assert.equal(ver.server_version, '2.0.1');

      // Sync inventory
      const synced = await syncSellerRemoteMcpInventory({
        db,
        env,
        sellerId: 'sel_45',
        fetchImpl: starterFetch,
        skipDnsCheck: true,
      });
      assert.equal(synced.ok, true);
      if (synced.ok) assert.equal(synced.synced_count, 2);
      const staticProd = await db.prepare("SELECT stock_quantity FROM seller_products WHERE id = 'prod_45_static'").first<any>();
      assert.equal(Number(staticProd.stock_quantity), 3);

      // 2-Phase settleDirectGatewayOrders: Phase 1 locks PAID + pending_manual_code=1 BEFORE network call!
      await db.prepare(
        `INSERT INTO seller_orders (
          id, order_code, seller_id, buyer_member_id, product_id, product_name, product_type, price_core, status, created_at, updated_at
        ) VALUES ('ord_45_1', 'ORD45R1', 'sel_45', 'mem_45_b', 'prod_45_lease', 'AI Tool 1H', 'digital', 10000, 'PENDING_PAYMENT', ?, ?)`
      ).bind(now, now).run();
      const co = await db.prepare("SELECT * FROM seller_orders WHERE id = 'ord_45_1'").first<any>();

      let seenPhase1Status = '';
      let seenPhase1PendingManual = -1;
      const outcome = await settleDirectGatewayOrders({
        db,
        env,
        sellerId: 'sel_45',
        paymentMethod: 'CRYPTO_DIRECT',
        paymentChannel: 'DIRECT_CRYPTO',
        gatewayTransId: 'tx_45_1',
        pendingOrders: [co],
        parentOrderId: null,
        gatewayFeeVnd: 0,
        actorTag: 'TEST',
        skipDnsCheck: true,
        fetchImpl: async (input, init) => {
          const rowDuringFetch = await db
            .prepare("SELECT status, pending_manual_code FROM seller_orders WHERE id = 'ord_45_1'")
            .first<any>();
          seenPhase1Status = String(rowDuringFetch.status);
          seenPhase1PendingManual = Number(rowDuringFetch.pending_manual_code);
          return starterFetch(input, init);
        },
      });
      assert.equal(seenPhase1Status, 'PAID', 'Phase 1 must commit PAID in D1 BEFORE outbound network call');
      assert.equal(seenPhase1PendingManual, 1, 'Phase 1 must set pending_manual_code=1 BEFORE outbound network call');
      assert.equal(outcome.settledCount, 1);
      assert.equal(outcome.anyManualCode, false);
      assert.ok(String(outcome.deliveredCodes[0].deliveredCode || '').startsWith('lease_'));

      const finalOrder = await db
        .prepare("SELECT status, pending_manual_code, delivered_code FROM seller_orders WHERE id = 'ord_45_1'")
        .first<any>();
      assert.equal(finalOrder.status, 'PAID');
      assert.equal(Number(finalOrder.pending_manual_code), 0);
      assert.ok(String(finalOrder.delivered_code).startsWith('lease_'));

      // Revoke lease via starter v2.0.1
      const rev = await revokeSellerRemoteMcpItem({
        db,
        env,
        sellerId: 'sel_45',
        orderId: 'ord_45_1',
        sku: 'ai_tool_1h',
        reason: 'LEASE_EXPIRED',
        fetchImpl: starterFetch,
        skipDnsCheck: true,
      });
      assert.equal(rev.ok, true);
      if (rev.ok) assert.equal(rev.status, 'REVOKED');
    });

    await test('3. Phase 2 failure keeps PAID + pending_manual_code=1; 64KB cap & 3xx blocked; Circuit Breaker trips after 5 failures', async () => {
      await db.prepare(
        `INSERT INTO seller_orders (
          id, order_code, seller_id, buyer_member_id, product_id, product_name, product_type, price_core, status, created_at, updated_at
        ) VALUES ('ord_45_fail', 'ORD45F1', 'sel_45', 'mem_45_b', 'prod_45_static', 'SF4 VIP Key', 'digital', 50000, 'PENDING_PAYMENT', ?, ?)`
      ).bind(now, now).run();
      const coFail = await db.prepare("SELECT * FROM seller_orders WHERE id = 'ord_45_fail'").first<any>();

      const outFail = await settleDirectGatewayOrders({
        db,
        env,
        sellerId: 'sel_45',
        paymentMethod: 'CRYPTO_DIRECT',
        paymentChannel: 'DIRECT_CRYPTO',
        gatewayTransId: 'tx_45_fail',
        pendingOrders: [coFail],
        parentOrderId: null,
        gatewayFeeVnd: 0,
        actorTag: 'TEST',
        skipDnsCheck: true,
        fetchImpl: async () => new Response('Gateway Timeout', { status: 504 }),
      });
      assert.equal(outFail.settledCount, 1);
      assert.equal(outFail.anyManualCode, true);
      const ordRow = await db.prepare("SELECT status, pending_manual_code FROM seller_orders WHERE id = 'ord_45_fail'").first<any>();
      assert.equal(ordRow.status, 'PAID');
      assert.equal(Number(ordRow.pending_manual_code), 1);

      // 3xx redirect blocked (failure #2)
      const redirRes = await invokeSellerRemoteMcpTool({
        db,
        env,
        sellerId: 'sel_45',
        toolName: 'mall_pull_inventory',
        args: { skus: ['sf4_vip'] },
        idempotencyKey: 'idem_redir_1',
        skipDnsCheck: true,
        fetchImpl: async () => new Response('', { status: 302, headers: { Location: 'https://evil.example.com' } }),
      });
      assert.equal(redirRes.ok, false);
      if (!redirRes.ok) assert.equal(redirRes.code, 'REDIRECT_BLOCKED');

      // Oversized > 64KB response blocked (failure #3)
      const hugeRes = await invokeSellerRemoteMcpTool({
        db,
        env,
        sellerId: 'sel_45',
        toolName: 'mall_pull_inventory',
        args: { skus: ['sf4_vip'] },
        idempotencyKey: 'idem_huge_1',
        skipDnsCheck: true,
        fetchImpl: async () => new Response('x'.repeat(REMOTE_MCP_MAX_RESPONSE_BYTES + 100), { status: 200 }),
      });
      assert.equal(hugeRes.ok, false);
      if (!hugeRes.ok) assert.equal(hugeRes.code, 'RESPONSE_TOO_LARGE');

      // Failures #4 & #5 trip Circuit Breaker to CIRCUIT_OPEN
      for (const k of ['idem_f4', 'idem_f5']) {
        await invokeSellerRemoteMcpTool({
          db,
          env,
          sellerId: 'sel_45',
          toolName: 'mall_pull_inventory',
          args: { skus: ['sf4_vip'] },
          idempotencyKey: k,
          skipDnsCheck: true,
          fetchImpl: async () => new Response('err', { status: 500 }),
        });
      }
      let fetchCalledAfterOpen = false;
      const openRes = await invokeSellerRemoteMcpTool({
        db,
        env,
        sellerId: 'sel_45',
        toolName: 'mall_pull_inventory',
        args: { skus: ['sf4_vip'] },
        idempotencyKey: 'idem_after_open',
        skipDnsCheck: true,
        fetchImpl: async () => {
          fetchCalledAfterOpen = true;
          return new Response('{}', { status: 200 });
        },
      });
      assert.equal(openRes.ok, false);
      if (!openRes.ok) assert.equal(openRes.code, 'CIRCUIT_OPEN');
      assert.equal(fetchCalledAfterOpen, false, 'CIRCUIT_OPEN must short-circuit without calling fetch');
    });

    await test('4. ISSUE-424 Auth 401/403 FIRST on /api/seller/mcp-endpoint (blocks unauth, wcg_uak_* & wcg_sk_* mutations)', async () => {
      const unauth = await handleSellerRemoteMcpEndpointRequest(
        { request: new Request('https://universal-mall-shop.pages.dev/api/seller/mcp-endpoint', { method: 'GET' }), env },
        []
      );
      assert.equal(unauth.status, 401);

      const { rawKey: uak } = await generateUserAiApiKey('mem_45_b');
      const uakRes = await handleSellerRemoteMcpEndpointRequest(
        {
          request: new Request('https://universal-mall-shop.pages.dev/api/seller/mcp-endpoint', {
            method: 'PUT',
            headers: { 'X-User-AI-Key': uak, 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint_url: 'https://mcp.shop.example.com/mcp' }),
          }),
          env,
        },
        []
      );
      assert.equal(uakRes.status, 403);

      const { rawKey: sk, keyPrefix } = generateStoreApiKey('sel_45');
      await db.prepare(
        `INSERT INTO seller_api_keys (id, seller_id, name, key_prefix, key_hash, scope, is_active, created_at)
         VALUES ('sak_45', 'sel_45', 'Full Key', ?, ?, 'FULL', 1, ?)`
      ).bind(keyPrefix, await computeSha256(sk), now).run();

      const skPutRes = await handleSellerRemoteMcpEndpointRequest(
        {
          request: new Request('https://universal-mall-shop.pages.dev/api/seller/mcp-endpoint', {
            method: 'PUT',
            headers: { 'X-Store-Key': sk, 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint_url: 'https://mcp.shop.example.com/mcp' }),
          }),
          env,
        },
        []
      );
      assert.equal(skPutRes.status, 403);
      const skPutBody: any = await skPutRes.json();
      assert.equal(skPutBody.code, 'INTERACTIVE_SESSION_REQUIRED');
    });

    console.log(`\n🎉 [Suite #94] ALL ${passed}/4 Wave 4.5 checks PASSED!`);
  } finally {
    harness.raw.close();
  }
}

main().catch((err) => {
  console.error('Suite #94 FAILED:', err);
  process.exit(1);
});
