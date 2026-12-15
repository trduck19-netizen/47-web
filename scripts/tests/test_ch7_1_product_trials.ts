/**
 * Suite #100 — Chặng 7 Pha B Đợt 7.1: One-Tap Product Trials
 * Verifies:
 * - PUT /api/seller/products/:id/trial-preview: ISSUE-424 Auth before R2 503, hard 15 MB TransformStream cap, isolated R2 key
 * - POST /api/trials/products/:productId: blocks INVENTORY & EXTERNAL_LINK, enforces UNIQUE(product_id, buyer_member_id) & trust_score >= 60 for REMOTE_MCP_TRIAL
 * - GET /api/trials/preview/:grantId: 10m HMAC verification, CAS trial_calls_used < trial_max_calls, streams with Cache-Control: private, no-store
 * - Starter v2.0.2: mall_provision_item(is_trial: true, trial_max_calls) + verifyAndConsumeLeaseToken countdown
 */
import assert from 'node:assert/strict';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  TRIAL_PREVIEW_MAX_BYTES,
  handleProductTrialRequestRoute,
  handleSellerTrialPreviewUploadRoute,
  handleTrialPreviewDownloadRoute,
  issueProductTrialGrant,
} from '../../functions/services/product_trial_service';
import { saveSellerRemoteMcpEndpoint } from '../../functions/services/seller_remote_mcp_service';
import starterWorker, { verifyAndConsumeLeaseToken } from '../../public/templates/seller-mcp-starter.mjs';

function createMockR2() {
  const store = new Map<string, Uint8Array>();
  return {
    store,
    async put(key: string, value: any) {
      let bytes: Uint8Array;
      if (value instanceof ReadableStream) {
        const chunks: Uint8Array[] = [];
        const reader = value.getReader();
        while (true) {
          const { done, value: chunk } = await reader.read();
          if (done) break;
          if (chunk) chunks.push(chunk);
        }
        const total = chunks.reduce((a, c) => a + c.byteLength, 0);
        bytes = new Uint8Array(total);
        let off = 0;
        for (const c of chunks) {
          bytes.set(c, off);
          off += c.byteLength;
        }
      } else {
        bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
      }
      store.set(key, bytes);
      return { key, size: bytes.byteLength };
    },
    async get(key: string) {
      const b = store.get(key);
      if (!b) return null;
      return {
        key,
        size: b.byteLength,
        httpMetadata: { contentType: 'application/pdf' },
        body: new ReadableStream({
          start(c) {
            c.enqueue(b);
            c.close();
          },
        }),
      };
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

async function runTests() {
  const harness = createProdSchemaD1Harness();
  const db = harness.db as unknown as D1Database;
  const nowIso = new Date().toISOString();
  const secretKey = 'test_secret_ch7_1_trials_32bytes_ok';

  try {
    await db
      .prepare(
        `INSERT INTO members (id, username, email, full_name, password_hash, role, status, trust_score, session_token, created_at)
         VALUES ('mem_sel_71', 'sel71', 'sel71@example.com', 'Seller 71', 'h', 'SELLER', 'ACTIVE', 90, 'tok_sel_71', ?),
                ('mem_buy_71_hi', 'b71hi', 'b71hi@example.com', 'Buyer High', 'h', 'USER', 'ACTIVE', 80, 'tok_buy_71_hi', ?),
                ('mem_buy_71_lo', 'b71lo', 'b71lo@example.com', 'Buyer Low', 'h', 'USER', 'ACTIVE', 40, 'tok_buy_71_lo', ?)`
      )
      .bind(nowIso, nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, reputation_score, created_at, updated_at)
         VALUES ('sel_71', 'mem_sel_71', 'Trial Shop 71', 'trial-shop-71', 'ACTIVE', 95, ?, ?)`
      )
      .bind(nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO seller_products (
           id, seller_id, name, game_slug, cover_url, sku, price_core, product_type, fulfillment_mode,
           status, is_paused, stock_quantity, created_at, updated_at
         ) VALUES
           ('prod_71_r2', 'sel_71', 'Ebook Sample', 'universal-digital', '/icon.webp', NULL, 50000, 'digital', 'R2_FILE', 'APPROVED', 0, 10, ?, ?),
           ('prod_71_mcp', 'sel_71', 'AI Lease 1H', 'universal-digital', '/icon.webp', 'ai_tool_1h', 20000, 'digital', 'REMOTE_MCP', 'APPROVED', 0, 10, ?, ?),
           ('prod_71_inv', 'sel_71', 'Static Key', 'universal-digital', '/icon.webp', NULL, 10000, 'digital', 'AUTO_VAULT', 'APPROVED', 0, 10, ?, ?)`
      )
      .bind(nowIso, nowIso, nowIso, nowIso, nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO seller_product_digital_configs (
           product_id, seller_id, delivery_mode, trial_mode, trial_duration_seconds, trial_max_calls, trial_daily_shop_quota, created_at, updated_at
         ) VALUES
           ('prod_71_r2', 'sel_71', 'R2_FILE', 'R2_PREVIEW', 900, 2, 10, ?, ?),
           ('prod_71_mcp', 'sel_71', 'REMOTE_MCP', 'REMOTE_MCP_TRIAL', 900, 2, 10, ?, ?),
           ('prod_71_inv', 'sel_71', 'INVENTORY', 'R2_PREVIEW', 900, 2, 10, ?, ?)`
      )
      .bind(nowIso, nowIso, nowIso, nowIso, nowIso, nowIso)
      .run();

    const mockR2 = createMockR2();
    const env: any = {
      DB: db,
      JWT_SECRET: secretKey,
      MARKETPLACE_CODE_KEY: secretKey,
      MCP_CREDENTIAL_MASTER_KEY: secretKey,
      DIGITAL_ASSETS_BUCKET: mockR2,
    };

    // Test 1: Auth 401 before R2 503 + 15 MB stream cap + R2_PREVIEW upload
    const unauthUp = await handleSellerTrialPreviewUploadRoute(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/products/prod_71_r2/trial-preview', {
          method: 'PUT',
          headers: { 'X-File-Name': 'sample.pdf' },
          body: 'abc',
        }),
        env: { DB: db },
      },
      'prod_71_r2'
    );
    assert.equal(unauthUp.status, 401);

    // Oversized > 15 MB stream rejected 413
    const overStream = new ReadableStream<Uint8Array>({
      start(controller) {
        const chunk = new Uint8Array(1024 * 1024);
        for (let i = 0; i < 16; i++) controller.enqueue(chunk);
        controller.close();
      },
    });
    const overRes = await handleSellerTrialPreviewUploadRoute(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/products/prod_71_r2/trial-preview', {
          method: 'PUT',
          headers: { Authorization: 'Bearer tok_sel_71', 'X-File-Name': 'huge.pdf' },
          body: overStream,
          duplex: 'half',
        } as any),
        env,
      },
      'prod_71_r2'
    );
    assert.equal(overRes.status, 413);
    assert.equal(TRIAL_PREVIEW_MAX_BYTES, 15 * 1024 * 1024);

    // Valid small preview uploads cleanly to isolated preview key
    const previewBytes = new TextEncoder().encode('%PDF-1.4 SAMPLE PREVIEW');
    const okUp = await handleSellerTrialPreviewUploadRoute(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/products/prod_71_r2/trial-preview', {
          method: 'PUT',
          headers: { Authorization: 'Bearer tok_sel_71', 'Content-Type': 'application/pdf', 'X-File-Name': 'sample.pdf' },
          body: previewBytes,
        }),
        env,
      },
      'prod_71_r2'
    );
    assert.equal(okUp.status, 200);
    const okUpJson: any = await okUp.json();
    assert.equal(okUpJson.preview_r2_key, 'sellers/sel_71/products/prod_71_r2/preview/sample.pdf');
    console.log('✅ Test 1 PASS: Auth before R2, 15 MB TransformStream cap & isolated preview R2 key');

    // Test 2: INVENTORY prohibited, R2_PREVIEW signed download + CAS trial_calls_used < trial_max_calls + UNIQUE claim
    const invTrial = await handleProductTrialRequestRoute(
      new Request('https://universal-mall-shop.pages.dev/api/trials/products/prod_71_inv', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok_buy_71_hi' },
      }),
      env,
      'prod_71_inv'
    );
    assert.equal(invTrial.status, 400);
    assert.equal(((await invTrial.json()) as any).code, 'TRIAL_UNSUPPORTED_MODE');

    const r2TrialRes = await handleProductTrialRequestRoute(
      new Request('https://universal-mall-shop.pages.dev/api/trials/products/prod_71_r2', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok_buy_71_hi' },
      }),
      env,
      'prod_71_r2'
    );
    assert.equal(r2TrialRes.status, 201);
    const r2Trial: any = await r2TrialRes.json();
    assert.ok(r2Trial.preview_url.startsWith('/api/trials/preview/trg_'));

    // Duplicate trial claim by same buyer -> 409 TRIAL_ALREADY_CLAIMED
    const dupTrial = await handleProductTrialRequestRoute(
      new Request('https://universal-mall-shop.pages.dev/api/trials/products/prod_71_r2', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok_buy_71_hi' },
      }),
      env,
      'prod_71_r2'
    );
    assert.equal(dupTrial.status, 409);

    // Download preview 2 times (trial_max_calls = 2), 3rd blocked by CAS 403
    for (let i = 0; i < 2; i++) {
      const dl = await handleTrialPreviewDownloadRoute(
        new Request(`https://universal-mall-shop.pages.dev${r2Trial.preview_url}`),
        env,
        r2Trial.grant_id
      );
      assert.equal(dl.status, 200);
      assert.equal(dl.headers.get('Cache-Control'), 'private, no-store');
      assert.equal(await dl.text(), '%PDF-1.4 SAMPLE PREVIEW');
    }
    const dl3 = await handleTrialPreviewDownloadRoute(
      new Request(`https://universal-mall-shop.pages.dev${r2Trial.preview_url}`),
      env,
      r2Trial.grant_id
    );
    assert.equal(dl3.status, 403);
    assert.equal(((await dl3.json()) as any).code, 'TRIAL_LIMIT_OR_EXPIRED');
    console.log('✅ Test 2 PASS: INVENTORY blocked, UNIQUE trial claim, 10m HMAC preview & CAS max_calls');

    // Test 3: REMOTE_MCP_TRIAL trust_score >= 60 gate + Starter v2.0.2 remaining_calls & verifyAndConsumeLeaseToken
    const lowTrustRes = await issueProductTrialGrant({
      db,
      env,
      member: { id: 'mem_buy_71_lo', status: 'ACTIVE', trust_score: 40 },
      productId: 'prod_71_mcp',
    });
    assert.equal(lowTrustRes.ok, false);
    if (!lowTrustRes.ok) assert.equal(lowTrustRes.code, 'TRIAL_TRUST_SCORE_INSUFFICIENT');

    const savedEp = await saveSellerRemoteMcpEndpoint({
      db,
      env,
      sellerId: 'sel_71',
      endpointUrl: 'https://mcp.trial-shop.example.com/mcp',
      skipDnsCheck: true,
    });
    assert.equal(savedEp.ok, true);
    const shopSecret = savedEp.ok ? savedEp.raw_secret! : '';
    await db.prepare(`UPDATE seller_mcp_endpoints SET status = 'ACTIVE' WHERE seller_id = 'sel_71'`).run();

    const starterEnv = {
      MALL_SIGNING_SECRET: shopSecret,
      MALL_SELLER_ID: 'sel_71',
      ALLOW_IN_MEMORY_DEMO: 'true',
    };
    const mcpTrial = await issueProductTrialGrant({
      db,
      env,
      member: { id: 'mem_buy_71_hi', status: 'ACTIVE', trust_score: 80 },
      productId: 'prod_71_mcp',
      skipDnsCheck: true,
      fetchImpl: (async (url: any, init: any) => {
        return await starterWorker.fetch(new Request(String(url), init), starterEnv);
      }) as typeof fetch,
    });
    assert.equal(mcpTrial.ok, true);
    if (mcpTrial.ok) {
      assert.equal(mcpTrial.trial_mode, 'REMOTE_MCP_TRIAL');
      assert.ok(mcpTrial.trial_token?.startsWith('lease_'));
      // Starter v2.0.2 verifyAndConsumeLeaseToken allows 2 calls then blocks 3rd
      const c1 = await verifyAndConsumeLeaseToken(starterEnv, mcpTrial.trial_token);
      assert.equal(c1.ok, true);
      assert.equal(c1.remaining_calls, 1);
      const c2 = await verifyAndConsumeLeaseToken(starterEnv, mcpTrial.trial_token);
      assert.equal(c2.ok, true);
      assert.equal(c2.remaining_calls, 0);
      const c3 = await verifyAndConsumeLeaseToken(starterEnv, mcpTrial.trial_token);
      assert.equal(c3.ok, false);
      assert.equal(c3.code, 'TRIAL_CALLS_EXHAUSTED');
    }
    console.log('✅ Test 3 PASS: REMOTE_MCP_TRIAL trust_score >= 60 + Starter v2.0.2 verifyAndConsumeLeaseToken');
  } finally {
    harness.raw.close();
  }
}

runTests().catch((err) => {
  console.error('❌ Suite #100 failed:', err);
  process.exit(1);
});
