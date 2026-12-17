/**
 * Suite #95 — Phase 5 Wave 5.1: Cloudflare R2 Digital File Delivery, Signed URL 15m, CAS Download Limit & SemVer Releases
 * Runs on real `createProdSchemaD1Harness()` + in-memory mock `R2Bucket` (0 network, 0 paid bindings).
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  buildReleaseR2Key,
  computeStreamSha256Hex,
  handleSellerProductReleasesRoute,
  handleSignedDownloadRoute,
  isBlockedReleaseExtension,
  isValidSemVer,
  signDownloadGrantUrl,
} from '../../functions/services/r2_digital_delivery_service';
import { settleDirectGatewayOrders } from '../../functions/services/seller_gateway_shared';

function createMockR2Bucket() {
  const store = new Map<string, { bytes: Uint8Array; httpMetadata?: any; customMetadata?: any }>();
  const bucket: any = {
    store,
    async put(key: string, value: ReadableStream<Uint8Array> | Uint8Array | ArrayBuffer | string, opts?: any) {
      let bytes: Uint8Array;
      if (value instanceof ReadableStream) {
        const chunks: Uint8Array[] = [];
        const reader = value.getReader();
        while (true) {
          const { done, value: chunk } = await reader.read();
          if (done) break;
          if (chunk) chunks.push(chunk);
        }
        const total = chunks.reduce((acc, c) => acc + c.byteLength, 0);
        bytes = new Uint8Array(total);
        let offset = 0;
        for (const c of chunks) {
          bytes.set(c, offset);
          offset += c.byteLength;
        }
      } else if (typeof value === 'string') {
        bytes = new TextEncoder().encode(value);
      } else if (value instanceof Uint8Array) {
        bytes = value;
      } else {
        bytes = new Uint8Array(value);
      }
      store.set(key, { bytes, httpMetadata: opts?.httpMetadata, customMetadata: opts?.customMetadata });
      return { key, size: bytes.byteLength };
    },
    async get(key: string) {
      const entry = store.get(key);
      if (!entry) return null;
      return {
        key,
        size: entry.bytes.byteLength,
        httpMetadata: entry.httpMetadata,
        customMetadata: entry.customMetadata,
        body: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(entry.bytes);
            controller.close();
          },
        }),
      };
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
  return bucket;
}

async function runTests() {
  const harness = createProdSchemaD1Harness();
  const db = harness.db as unknown as D1Database;
  const nowIso = new Date().toISOString();
  const jwtSecret = 'test_jwt_secret_ch5_1_r2_delivery_32chars';
  const codeKey = 'test_marketplace_code_key_ch5_1_32chars';

  try {
    // Seed seller, member, session, store key & R2_FILE product
    const sellerToken = 'tok_seller_r2_51_test';
    const buyerToken = 'tok_buyer_r2_51_test';
    await db
      .prepare(
        `INSERT INTO members (id, email, full_name, password_hash, role, status, balance, session_token, created_at)
         VALUES ('mem_sel_51', 'sel51@example.com', 'Seller 51', 'hash', 'USER', 'ACTIVE', 0, ?, ?)`
      )
      .bind(sellerToken, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO members (id, email, full_name, password_hash, role, status, balance, session_token, created_at)
         VALUES ('mem_buy_51', 'buy51@example.com', 'Buyer 51', 'hash', 'USER', 'ACTIVE', 0, ?, ?)`
      )
      .bind(buyerToken, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, created_at, updated_at)
         VALUES ('sel_51', 'mem_sel_51', 'Shop R2 51', 'shop-r2-51', 'ACTIVE', ?, ?)`
      )
      .bind(nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO seller_products (id, seller_id, name, game_slug, cover_url, price_core, product_type, fulfillment_mode, delivery_type, status, stock_quantity, created_at, updated_at)
         VALUES ('prod_r2_51', 'sel_51', 'Prompt Kit Pro', 'universal-digital', '/icon.webp', 50000, 'digital', 'R2_FILE', 'AUTO', 'APPROVED', 0, ?, ?)`
      )
      .bind(nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO seller_product_digital_configs (product_id, seller_id, delivery_mode, warranty_hours, created_at, updated_at)
         VALUES ('prod_r2_51', 'sel_51', 'R2_FILE', 24, ?, ?)`
      )
      .bind(nowIso, nowIso)
      .run();

    // Test 1: SemVer, Executable Extension Blocking & R2 Key Isolation
    assert.equal(isValidSemVer('1.0.0'), true);
    assert.equal(isValidSemVer('2.4.1-beta.1'), true);
    assert.equal(isValidSemVer('v1.0'), false);
    assert.equal(isBlockedReleaseExtension('trojan.exe'), true);
    assert.equal(isBlockedReleaseExtension('script.PS1'), true);
    assert.equal(isBlockedReleaseExtension('installer.msi'), true);
    assert.equal(isBlockedReleaseExtension('kit.zip'), false);
    assert.equal(
      buildReleaseR2Key('sel_51', 'prod_r2_51', '1.0.0', '../../evil/kit.zip'),
      'sellers/sel_51/products/prod_r2_51/1.0.0/kit.zip'
    );
    console.log('✅ Test 1 PASS: SemVer, executable blocklist & isolated R2 key');

    // Test 2: ISSUE-424 Auth 401 BEFORE R2 binding 503 check
    const envNoR2: any = { DB: db, JWT_SECRET: jwtSecret, MARKETPLACE_CODE_KEY: codeKey };
    const unauthRes = await handleSellerProductReleasesRoute(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/products/prod_r2_51/releases', {
          method: 'POST',
          headers: { 'X-Release-Version': '1.0.0', 'X-File-Name': 'pack.zip' },
          body: 'hello',
        }),
        env: envNoR2,
      },
      'prod_r2_51'
    );
    assert.equal(unauthRes.status, 401, 'Unauthenticated upload must return 401 BEFORE 503 R2 check');

    // Authenticated upload when R2 not bound -> 503 R2_BUCKET_NOT_CONFIGURED
    const noR2Res = await handleSellerProductReleasesRoute(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/products/prod_r2_51/releases', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${sellerToken}`,
            'X-Release-Version': '1.0.0',
            'X-File-Name': 'pack.zip',
          },
          body: 'hello-r2-optional',
        }),
        env: envNoR2,
      },
      'prod_r2_51'
    );
    assert.equal(noR2Res.status, 503);
    const noR2Json: any = await noR2Res.json();
    assert.equal(noR2Json.code, 'R2_BUCKET_NOT_CONFIGURED');
    console.log('✅ Test 2 PASS: ISSUE-424 Auth 401 before R2 503 optional binding check');

    // Test 3: Streaming upload via tee() + SHA-256 verification + executable block
    const mockR2 = createMockR2Bucket();
    const envWithR2: any = {
      DB: db,
      JWT_SECRET: jwtSecret,
      MARKETPLACE_CODE_KEY: codeKey,
      DIGITAL_ASSETS_BUCKET: mockR2,
    };

    const blockedExeRes = await handleSellerProductReleasesRoute(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/products/prod_r2_51/releases', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${sellerToken}`,
            'X-Release-Version': '1.0.0',
            'X-File-Name': 'malware.exe',
          },
          body: 'MZ-fake',
        }),
        env: envWithR2,
      },
      'prod_r2_51'
    );
    assert.equal(blockedExeRes.status, 400);
    assert.equal(((await blockedExeRes.json()) as any).code, 'EXECUTABLE_FILE_BLOCKED');

    const payloadBytes = new TextEncoder().encode('ZIP-ARCHIVE-CONTENT-PROMPT-KIT-V1.0.0');
    const expectedSha = crypto.createHash('sha256').update(payloadBytes).digest('hex');
    const uploadRes = await handleSellerProductReleasesRoute(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/products/prod_r2_51/releases', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${sellerToken}`,
            'Content-Type': 'application/zip',
            'X-Release-Version': '1.0.0',
            'X-File-Name': 'prompt-kit.zip',
            'X-Release-Changelog': 'Initial release',
          },
          body: payloadBytes,
        }),
        env: envWithR2,
      },
      'prod_r2_51'
    );
    assert.equal(uploadRes.status, 201);
    const uploadJson: any = await uploadRes.json();
    assert.equal(uploadJson.release.sha256_hex, expectedSha);
    assert.equal(uploadJson.release.file_size_bytes, payloadBytes.byteLength);
    assert.equal(uploadJson.release.r2_key, 'sellers/sel_51/products/prod_r2_51/1.0.0/prompt-kit.zip');
    assert.ok(mockR2.store.has('sellers/sel_51/products/prod_r2_51/1.0.0/prompt-kit.zip'));

    // Standalone computeStreamSha256Hex check
    const standaloneHash = await computeStreamSha256Hex(
      new ReadableStream({
        start(c) {
          c.enqueue(payloadBytes);
          c.close();
        },
      })
    );
    assert.equal(standaloneHash.sha256Hex, expectedSha);
    console.log('✅ Test 3 PASS: tee() streaming upload, SHA-256 verification & .exe block');

    // Test 4: Direct Gateway Settlement auto-issues digital_file_grants + Signed URL 15m + CAS max_downloads
    const expIso = new Date(Date.now() + 3600_000).toISOString();
    await db
      .prepare(
        `INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, total_amount, status, expires_at, created_at, updated_at)
         VALUES ('po_r2_51', 'ORD-R2-51', 'mem_buy_51', 50000, 'PENDING_PAYMENT', ?, ?, ?)`
      )
      .bind(expIso, nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO seller_orders (
           id, parent_order_id, order_code, buyer_member_id, seller_id, product_id, product_name,
           price_core, fee_core, status, created_at, updated_at
         ) VALUES (
           'so_r2_51', 'po_r2_51', 'ORD-R2-51-1', 'mem_buy_51', 'sel_51', 'prod_r2_51', 'Prompt Kit Pro',
           50000, 0, 'PENDING_PAYMENT', ?, ?
         )`
      )
      .bind(nowIso, nowIso)
      .run();

    const childOrder = await db.prepare(`SELECT * FROM seller_orders WHERE id = 'so_r2_51'`).first<any>();
    const settle = await settleDirectGatewayOrders({
      db,
      env: envWithR2,
      parentOrderId: 'po_r2_51',
      sellerId: 'sel_51',
      gatewayTransId: 'SEPAY_R2_51_TX1',
      paymentMethod: 'DIRECT_SEPAY',
      paymentChannel: 'SEPAY',
      pendingOrders: [{ ...childOrder, warranty_hours: 24 }],
      gatewayFeeVnd: 0,
      actorTag: 'TEST_CH5_1',
    });
    assert.equal(settle.settledCount, 1);
    assert.equal(settle.deliveredCodes.length, 1);
    assert.ok(settle.deliveredCodes[0].deliveredCode.startsWith('/api/downloads/dfg_'));

    const grant = await db
      .prepare(`SELECT * FROM digital_file_grants WHERE order_id = 'so_r2_51' LIMIT 1`)
      .first<any>();
    assert.ok(grant?.id);
    assert.equal(grant.max_downloads, 5);
    assert.equal(grant.download_count, 0);

    // Tampered signature must fail 403
    const badSigRes = await handleSignedDownloadRoute(
      new Request(`https://universal-mall-shop.pages.dev/api/downloads/${grant.id}?exp=9999999999&sig=${'0'.repeat(64)}`),
      envWithR2,
      grant.id,
      false
    );
    assert.equal(badSigRes.status, 403);

    // Valid signed download streams exact file bytes with Cache-Control: private, no-store & increments CAS count
    const signedUrl = settle.deliveredCodes[0].deliveredCode;
    const dlRes = await handleSignedDownloadRoute(
      new Request(`https://universal-mall-shop.pages.dev${signedUrl}`),
      envWithR2,
      grant.id,
      false
    );
    assert.equal(dlRes.status, 200);
    assert.equal(dlRes.headers.get('Cache-Control'), 'private, no-store');
    assert.equal(dlRes.headers.get('X-File-SHA256'), expectedSha);
    assert.equal(await dlRes.text(), 'ZIP-ARCHIVE-CONTENT-PROMPT-KIT-V1.0.0');

    // Force download_count = max_downloads -> next attempt blocked by CAS 403 DOWNLOAD_LIMIT_EXCEEDED
    await db.prepare(`UPDATE digital_file_grants SET download_count = max_downloads WHERE id = ?`).bind(grant.id).run();
    const freshSigned = await signDownloadGrantUrl({ grantId: grant.id, env: envWithR2 });
    assert.equal(freshSigned.ok, true);
    if (freshSigned.ok) {
      const limitRes = await handleSignedDownloadRoute(
        new Request(`https://universal-mall-shop.pages.dev${freshSigned.url}`),
        envWithR2,
        grant.id,
        false
      );
      assert.equal(limitRes.status, 403);
      assert.equal(((await limitRes.json()) as any).code, 'DOWNLOAD_LIMIT_EXCEEDED');
    }
    console.log('✅ Test 4 PASS: R2_FILE settlement, HMAC 15m signed download, Cache-Control & CAS limit');
  } finally {
    harness.raw.close();
  }
}

runTests().catch((err) => {
  console.error('❌ Suite #95 failed:', err);
  process.exit(1);
});
