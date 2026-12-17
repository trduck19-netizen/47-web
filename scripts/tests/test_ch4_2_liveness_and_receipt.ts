import assert from 'node:assert/strict';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { encryptCode } from '../../functions/services/marketplace_service';
import { encryptSupplierSecret, signHmacPayload } from '../../functions/services/supplier_connector_service';
import { settleDirectGatewayOrders } from '../../functions/services/seller_gateway_shared';
import {
  generateEcdsaP256KeyPairJwk,
  verifyOrderReceiptEcdsaP256,
  sha256HexString,
} from '../../functions/services/receipt_signing_service';
import { handleAgentProtocolRoutes } from '../../functions/routes/agent_protocol_routes';

const CODE_KEY = 'ch42-test-marketplace-code-key-32bytes';
const HMAC_SECRET = 'ch42-liveness-hmac-secret-very-strong-123';

async function buildSignedJsonResponse(bodyObj: Record<string, unknown>, secret: string): Promise<Response> {
  const raw = JSON.stringify(bodyObj);
  const signed = await signHmacPayload(raw, secret);
  return new Response(raw, {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'X-Mall-Signature': signed.headerValue,
      'X-Mall-Timestamp': String(signed.timestamp),
    },
  });
}

async function main() {
  console.log('🧪 [Suite #91] Wave 4.2 — Pre-Delivery Liveness Hook (CAS Lock) & ECDSA P-256 Signed Receipt');
  const harness = createProdSchemaD1Harness();
  const db = harness.db as unknown as D1Database;
  let passed = 0;

  async function test(name: string, fn: () => Promise<void>) {
    await fn();
    passed++;
    console.log(`  ✅ ${name}`);
  }

  try {
    const { privateJwk, publicJwk } = await generateEcdsaP256KeyPairJwk('mall-receipt-test-k1');
    const env = {
      DB: db,
      MARKETPLACE_CODE_KEY: CODE_KEY,
      RECEIPT_SIGNING_PRIVATE_KEY: JSON.stringify(privateJwk),
      RECEIPT_SIGNING_KEY_ID: 'mall-receipt-test-k1',
      SITE_URL: 'https://universal-mall-shop.pages.dev',
    };

    const now = new Date().toISOString();
    await db.prepare(
      `INSERT INTO members (id, username, full_name, email, password_hash, role, status, created_at, updated_at)
       VALUES ('mem_42_s', 'seller42', 'Seller 42', 's42@example.com', 'h', 'SELLER', 'ACTIVE', ?, ?),
              ('mem_42_b', 'buyer42', 'Buyer 42', 'b42@example.com', 'h', 'USER', 'ACTIVE', ?, ?)`
    ).bind(now, now, now, now).run();

    await db.prepare(
      `INSERT INTO sellers (id, owner_member_id, name, slug, status, mcp_eligible, reputation_score, created_at, updated_at)
       VALUES ('sel_42', 'mem_42_s', 'Liveness Store', 'liveness-store', 'ACTIVE', 1, 95, ?, ?)`
    ).bind(now, now).run();

    await db.prepare(
      `INSERT INTO seller_products (
        id, seller_id, name, game_slug, cover_url, price_core, original_price_core,
        product_type, fulfillment_mode, status, stock_quantity, created_at, updated_at
      ) VALUES (
        'prod_42', 'sel_42', 'Live Verified Key', 'universal-digital', '/icon.webp',
        50000, 50000, 'digital', 'AUTO_VAULT', 'APPROVED', 10, ?, ?
      )`
    ).bind(now, now).run();

    const encSecret = await encryptSupplierSecret(HMAC_SECRET, env);
    await db.prepare(
      `INSERT INTO supplier_fulfillment_webhooks (
        id, seller_id, name, webhook_url, encrypted_hmac_secret, secret_prefix, events_json, is_active, timeout_ms, retry_max, created_at, updated_at
      ) VALUES (
        'wh_42_live', 'sel_42', 'Liveness Hook', 'https://liveness.merchant.example.com/check',
        ?, 'ch42••••123', '["code.liveness_check"]', 1, 1500, 1, ?, ?
      )`
    ).bind(encSecret, now, now).run();

    async function seedCode(id: string, plain: string, status: 'IN_STOCK' | 'RESERVED', orderId: string | null) {
      const enc = await encryptCode(plain, CODE_KEY);
      const hash = await sha256HexString(plain);
      await db.prepare(
        `INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, code_hash, status, order_id, created_at, updated_at)
         VALUES (?, 'sel_42', 'prod_42', ?, ?, ?, ?, ?, ?)`
      ).bind(id, enc, hash, status, orderId, now, now).run();
    }

    async function seedOrder(id: string, orderCode: string, codeId: string | null) {
      await db.prepare(
        `INSERT INTO seller_orders (
          id, order_code, seller_id, buyer_member_id, product_id, product_name, product_type,
          price_core, status, code_id, created_at, updated_at
        ) VALUES (?, ?, 'sel_42', 'mem_42_b', 'prod_42', 'Live Verified Key', 'digital', 50000, 'PENDING_PAYMENT', ?, ?, ?)`
      ).bind(id, orderCode, codeId, now, now).run();
      return await db.prepare('SELECT * FROM seller_orders WHERE id = ?').bind(id).first<any>();
    }

    await test('1. Alive hook passes without leaking plaintext code & emits verifiable ECDSA P-256 receipt', async () => {
      await seedCode('code_42_alive', 'SECRET-PLAIN-ALIVE-1', 'RESERVED', 'ord_42_1');
      const co = await seedOrder('ord_42_1', 'ORD42A1', 'code_42_alive');
      let seenBody = '';
      const outcome = await settleDirectGatewayOrders({
        db,
        env,
        sellerId: 'sel_42',
        paymentMethod: 'CRYPTO_DIRECT',
        paymentChannel: 'DIRECT_CRYPTO',
        gatewayTransId: 'tx_42_1',
        pendingOrders: [co],
        parentOrderId: null,
        gatewayFeeVnd: 0,
        actorTag: 'TEST',
        skipDnsCheck: true,
        fetchImpl: async (_url, init) => {
          seenBody = String(init?.body || '');
          assert.equal(init?.redirect, 'manual');
          return buildSignedJsonResponse({ alive: true }, HMAC_SECRET);
        },
      });
      assert.equal(outcome.settledCount, 1);
      assert.equal(outcome.deliveredCodes[0].deliveredCode, 'SECRET-PLAIN-ALIVE-1');
      assert.equal(outcome.deliveredCodes[0].livenessStatus, 'VERIFIED_ALIVE');
      assert.ok(!seenBody.includes('SECRET-PLAIN-ALIVE-1'), 'Plaintext code must NEVER be sent to liveness hook');
      assert.ok(seenBody.includes('code_42_alive'));
      const receipt = outcome.deliveredCodes[0].signedReceipt;
      assert.ok(receipt, 'Signed ECDSA P-256 receipt must be attached');
      assert.equal(receipt.alg, 'ES256');
      assert.equal(receipt.kid, 'mall-receipt-test-k1');
      assert.equal(await verifyOrderReceiptEcdsaP256(receipt, publicJwk), true);
      const tampered = { ...receipt, payload: { ...receipt.payload, code_id: 'tampered' } };
      assert.equal(await verifyOrderReceiptEcdsaP256(tampered, publicJwk), false);
    });

    await test('2. Dead code -> RECALLED + recalled_at & atomic CAS lock of next IN_STOCK code', async () => {
      await seedCode('code_42_dead1', 'DEAD-CODE-1', 'RESERVED', 'ord_42_2');
      await seedCode('code_42_good2', 'GOOD-CODE-2', 'IN_STOCK', null);
      const co = await seedOrder('ord_42_2', 'ORD42A2', 'code_42_dead1');
      const probedIds: string[] = [];
      const outcome = await settleDirectGatewayOrders({
        db,
        env,
        sellerId: 'sel_42',
        paymentMethod: 'CRYPTO_DIRECT',
        paymentChannel: 'DIRECT_CRYPTO',
        gatewayTransId: 'tx_42_2',
        pendingOrders: [co],
        parentOrderId: null,
        gatewayFeeVnd: 0,
        actorTag: 'TEST',
        skipDnsCheck: true,
        fetchImpl: async (_url, init) => {
          const parsed = JSON.parse(String(init?.body || '{}'));
          probedIds.push(parsed.code_id);
          const row = await db.prepare('SELECT status, order_id FROM seller_codes WHERE id = ?').bind(parsed.code_id).first<any>();
          assert.equal(row.status, 'RESERVED');
          assert.equal(row.order_id, 'ord_42_2');
          return buildSignedJsonResponse({ alive: parsed.code_id === 'code_42_good2' }, HMAC_SECRET);
        },
      });
      assert.deepEqual(probedIds, ['code_42_dead1', 'code_42_good2']);
      assert.equal(outcome.settledCount, 1);
      assert.equal(outcome.deliveredCodes[0].deliveredCode, 'GOOD-CODE-2');
      assert.equal(outcome.deliveredCodes[0].livenessStatus, 'VERIFIED_ALIVE');
      const deadRow = await db.prepare('SELECT status, recalled_at FROM seller_codes WHERE id = ?').bind('code_42_dead1').first<any>();
      assert.equal(deadRow.status, 'RECALLED');
      assert.ok(deadRow.recalled_at, 'recalled_at must be stamped');
    });

    await test('3. Hook timeout / 5xx delivers current code tagged UNVERIFIED_TIMEOUT (and ignores unsigned alive=false)', async () => {
      await seedCode('code_42_to', 'TIMEOUT-CODE-3', 'RESERVED', 'ord_42_3');
      const co = await seedOrder('ord_42_3', 'ORD42A3', 'code_42_to');
      const outcome = await settleDirectGatewayOrders({
        db,
        env,
        sellerId: 'sel_42',
        paymentMethod: 'CRYPTO_DIRECT',
        paymentChannel: 'DIRECT_CRYPTO',
        gatewayTransId: 'tx_42_3',
        pendingOrders: [co],
        parentOrderId: null,
        gatewayFeeVnd: 0,
        actorTag: 'TEST',
        skipDnsCheck: true,
        fetchImpl: async () => new Response('upstream error', { status: 503 }),
      });
      assert.equal(outcome.settledCount, 1);
      assert.equal(outcome.deliveredCodes[0].deliveredCode, 'TIMEOUT-CODE-3');
      assert.equal(outcome.deliveredCodes[0].livenessStatus, 'UNVERIFIED_TIMEOUT');

      await seedCode('code_42_forged', 'FORGED-CODE-4', 'RESERVED', 'ord_42_3b');
      const co2 = await seedOrder('ord_42_3b', 'ORD42A3B', 'code_42_forged');
      const outcome2 = await settleDirectGatewayOrders({
        db,
        env,
        sellerId: 'sel_42',
        paymentMethod: 'CRYPTO_DIRECT',
        paymentChannel: 'DIRECT_CRYPTO',
        gatewayTransId: 'tx_42_3b',
        pendingOrders: [co2],
        parentOrderId: null,
        gatewayFeeVnd: 0,
        actorTag: 'TEST',
        skipDnsCheck: true,
        fetchImpl: async () => new Response(JSON.stringify({ alive: false }), { status: 200 }),
      });
      assert.equal(outcome2.deliveredCodes[0].livenessStatus, 'UNVERIFIED_TIMEOUT');
      assert.equal(outcome2.deliveredCodes[0].deliveredCode, 'FORGED-CODE-4');
    });

    await test('4. 3 consecutive dead codes exhaust stock -> PAID manual_code + Soft-Quarantine + /.well-known/mall-receipt-pubkey.json', async () => {
      await seedCode('code_42_d1', 'DEAD-A', 'RESERVED', 'ord_42_4');
      await seedCode('code_42_d2', 'DEAD-B', 'IN_STOCK', null);
      await seedCode('code_42_d3', 'DEAD-C', 'IN_STOCK', null);
      const co = await seedOrder('ord_42_4', 'ORD42A4', 'code_42_d1');
      const outcome = await settleDirectGatewayOrders({
        db,
        env,
        sellerId: 'sel_42',
        paymentMethod: 'CRYPTO_DIRECT',
        paymentChannel: 'DIRECT_CRYPTO',
        gatewayTransId: 'tx_42_4',
        pendingOrders: [co],
        parentOrderId: null,
        gatewayFeeVnd: 0,
        actorTag: 'TEST',
        skipDnsCheck: true,
        fetchImpl: async () => buildSignedJsonResponse({ alive: false }, HMAC_SECRET),
      });
      assert.equal(outcome.settledCount, 1);
      assert.equal(outcome.anyManualCode, true);
      assert.equal(outcome.livenessSummary?.[0].status, 'EXHAUSTED_QUARANTINED');
      assert.equal(outcome.livenessSummary?.[0].deadCodesRecalled, 3);
      const seller = await db.prepare('SELECT mcp_eligible, mcp_quarantined_until FROM sellers WHERE id = ?').bind('sel_42').first<any>();
      assert.equal(Number(seller.mcp_eligible), 0);
      assert.ok(seller.mcp_quarantined_until, 'Seller must be soft-quarantined');
      const secLog = await db.prepare("SELECT action, severity FROM security_logs WHERE action = 'MCP_SOFT_QUARANTINE_DEAD_STOCK'").first<any>();
      assert.equal(secLog?.severity, 'CRITICAL');

      const pubReq = new Request('https://universal-mall-shop.pages.dev/.well-known/mall-receipt-pubkey.json');
      const pubRes = await handleAgentProtocolRoutes({
        request: pubReq,
        env: env as any,
        ctx: { waitUntil: () => {} } as any,
        url: new URL(pubReq.url),
        pathname: '/.well-known/mall-receipt-pubkey.json',
        method: 'GET',
      } as any);
      assert.equal(pubRes?.status, 200);
      const jwks: any = await pubRes!.json();
      assert.equal(jwks.configured, true);
      assert.equal(jwks.algorithm, 'ES256');
      assert.equal(jwks.keys.length, 1);
      assert.equal(jwks.keys[0].kid, 'mall-receipt-test-k1');
      assert.equal(jwks.keys[0].x, publicJwk.x);
      assert.equal(jwks.keys[0].y, publicJwk.y);
      assert.equal('d' in jwks.keys[0], false, 'Private key component d must NEVER be exposed');
    });

    console.log(`\n🎉 [Suite #91] ALL ${passed}/4 Wave 4.2 checks PASSED!`);
  } finally {
    harness.raw.close();
  }
}

main().catch((err) => {
  console.error('Suite #91 FAILED:', err);
  process.exit(1);
});
