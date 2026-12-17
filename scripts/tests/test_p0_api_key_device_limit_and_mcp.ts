/**
 * Suite #107 — Wave P0: API Key Device Limit (Default 1, 1..50), Strict X-Device-Id Priority,
 * Seller raw_key Create/Rotate Fix, Devices Management API & 1-Click Seller MCP Copy
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import workerEntry from '../../functions/_worker';
import { createSignedToken } from '../../functions/services/auth_service';
import { resetEdgeRateLimitStoreForTests } from '../../functions/services/edge_rate_limit_service';
import { ALL_SELLER_TABS } from '../../src/components/seller/sellerPortalTheme';

const JWT_SECRET = 'test_jwt_secret_p0_suite_107_strong_32bytes';
const ORIGIN = 'https://universal-mall-shop.pages.dev';

let passed = 0;
async function step(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`PASS [${passed}] ${name}`);
}

async function run() {
  resetEdgeRateLimitStoreForTests();
  const { db, raw } = createProdSchemaD1Harness();
  const env: any = {
    DB: db,
    JWT_SECRET,
    MARKETPLACE_CODE_KEY: 'test_marketplace_code_key_p0_107_32b',
    PEPPER_SALT: 'test_pepper_salt_p0_107_32bytes!!',
  };
  const ctx: any = { waitUntil: () => {} };

  const ownerId = 'mem_p0_owner_107';
  const sellerId = 'sel_p0_shop_107';
  const buyerId = 'mem_p0_buyer_107';

  try {
    // Seed owner + active seller + buyer
    raw
      .prepare(
        `INSERT INTO members (id, username, full_name, email, password_hash, role, status, balance, trust_score, created_at)
         VALUES (?, 'p0owner107', 'P0 Owner', 'p0owner107@example.test', 'hash', 'MEMBER', 'ACTIVE', 100000, 90, datetime('now'))`
      )
      .run(ownerId);
    raw
      .prepare(
        `INSERT INTO members (id, username, full_name, email, password_hash, role, status, balance, trust_score, created_at)
         VALUES (?, 'p0buyer107', 'P0 Buyer', 'p0buyer107@example.test', 'hash', 'MEMBER', 'ACTIVE', 50000, 85, datetime('now'))`
      )
      .run(buyerId);
    raw
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, reputation_score, created_at)
         VALUES (?, ?, 'P0 Test Shop', 'p0-test-shop', 'ACTIVE', 95, datetime('now'))`
      )
      .run(sellerId, ownerId);

    const ownerToken = await createSignedToken(ownerId, JWT_SECRET);
    const buyerToken = await createSignedToken(buyerId, JWT_SECRET);

    await step('1. Migration 0107 schema exists in prod snapshot (seller_api_keys.max_devices + seller_api_key_devices + 2 indexes)', async () => {
      const cols = raw.prepare('PRAGMA table_info(seller_api_keys)').all() as any[];
      const maxDevCol = cols.find((c) => c.name === 'max_devices');
      assert.ok(maxDevCol, 'seller_api_keys.max_devices column must exist');
      assert.equal(String(maxDevCol.dflt_value), '1', 'seller_api_keys.max_devices default must be 1');

      const tbl = raw
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'seller_api_key_devices'")
        .get();
      assert.ok(tbl, 'seller_api_key_devices table must exist');

      const idxCount = raw
        .prepare(
          "SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name IN ('idx_sak_dev_key', 'idx_sak_dev_key_ip_dev')"
        )
        .get() as any;
      assert.equal(Number(idxCount.cnt), 2, 'Both Migration 0107 indexes must exist');
    });

    let sellerKeyId = '';
    let sellerRawKey = '';

    await step('2. POST /api/seller/api-keys defaults max_devices=1 and returns BOTH top-level raw_key and key.raw_key', async () => {
      const res = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/api-keys`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ownerToken}`,
          },
          body: JSON.stringify({ name: 'Main MCP Key', scope: 'PRODUCTS_ONLY' }),
        }),
        env,
        ctx
      );
      assert.equal(res.status, 201);
      const data: any = await res.json();
      assert.equal(data.success, true);
      assert.ok(typeof data.raw_key === 'string' && data.raw_key.startsWith('wcg_sk_'), 'top-level raw_key must be present');
      assert.equal(data.key.raw_key, data.raw_key, 'key.raw_key must match top-level raw_key');
      assert.equal(data.key.max_devices, 1, 'new seller API key must default max_devices = 1');
      assert.equal(data.key.connected_devices, 0);
      assert.equal(data.key.scope, 'PRODUCTS', 'PRODUCTS_ONLY must normalize to PRODUCTS');
      sellerKeyId = data.key.id;
      sellerRawKey = data.raw_key;
    });

    await step('3. Seller key enforces strict X-Device-Id priority on /api/mcp/seller (roaming allowed, shared NAT different device blocked 403)', async () => {
      const callMcp = (key: string, ip: string, deviceId?: string, ua = 'Cursor/1.0') =>
        workerEntry.fetch(
          new Request(`${ORIGIN}/api/mcp/seller`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Store-Key': key,
              'cf-connecting-ip': ip,
              'user-agent': ua,
              ...(deviceId ? { 'X-Device-Id': deviceId } : {}),
            },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
          }),
          env,
          ctx
        );

      // Device 1 connects on Wi-Fi
      const r1 = await callMcp(sellerRawKey, '198.51.100.10', 'macbook-pro-1');
      assert.equal(r1.status, 200, 'Device 1 initial connection must succeed');

      // Device 1 roams to 4G IP with same X-Device-Id -> stays in same 1/1 slot
      const r2 = await callMcp(sellerRawKey, '203.0.113.55', 'macbook-pro-1');
      assert.equal(r2.status, 200, 'Same X-Device-Id roaming to new IP must stay in 1 slot');

      // Device 2 on SAME office NAT IP (203.0.113.55) with DIFFERENT X-Device-Id -> 403 DEVICE_LIMIT_EXCEEDED
      const r3 = await callMcp(sellerRawKey, '203.0.113.55', 'windows-desktop-2');
      assert.equal(r3.status, 403, 'Different X-Device-Id on same NAT IP must be blocked at max_devices=1');
      const r3Json: any = await r3.json();
      assert.equal(r3Json.error?.data?.code, 'DEVICE_LIMIT_EXCEEDED');

      const secLog = raw
        .prepare("SELECT action, severity FROM security_logs WHERE action = 'SELLER_API_KEY_DEVICE_LIMIT' AND target_id = ? LIMIT 1")
        .get(sellerKeyId) as any;
      assert.ok(secLog, 'DEVICE_LIMIT_EXCEEDED must log SELLER_API_KEY_DEVICE_LIMIT to security_logs');
      assert.equal(secLog.severity, 'WARN');

      // Verify GET /api/seller/api-keys reports connected_devices = 1, max_devices = 1
      const listRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/api-keys`, {
          headers: { Authorization: `Bearer ${ownerToken}` },
        }),
        env,
        ctx
      );
      assert.equal(listRes.status, 200);
      const listJson: any = await listRes.json();
      const row = listJson.keys.find((k: any) => k.id === sellerKeyId);
      assert.equal(Number(row.connected_devices), 1);
      assert.equal(Number(row.max_devices), 1);
    });

    await step('4. Privilege separation: wcg_sk_* cannot PATCH max_devices or call /devices (403 INTERACTIVE_SESSION_REQUIRED)', async () => {
      const p1 = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/api-keys/${sellerKeyId}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-Store-Key': sellerRawKey,
            'X-Device-Id': 'macbook-pro-1',
          },
          body: JSON.stringify({ max_devices: 10 }),
        }),
        env,
        ctx
      );
      assert.equal(p1.status, 403);
      const p1Json: any = await p1.json();
      assert.equal(p1Json.code, 'INTERACTIVE_SESSION_REQUIRED');

      const d1 = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/api-keys/${sellerKeyId}/devices`, {
          method: 'GET',
          headers: {
            'X-Store-Key': sellerRawKey,
            'X-Device-Id': 'macbook-pro-1',
          },
        }),
        env,
        ctx
      );
      assert.equal(d1.status, 403);
      const d1Json: any = await d1.json();
      assert.equal(d1Json.code, 'INTERACTIVE_SESSION_REQUIRED');
    });

    await step('5. Owner PATCH max_devices (1..50 validation), Device Block/Unblock & Delete slot unlock', async () => {
      // Out of range rejected
      const badPatch = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/api-keys/${sellerKeyId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
          body: JSON.stringify({ max_devices: 51 }),
        }),
        env,
        ctx
      );
      assert.equal(badPatch.status, 400);

      // Increase max_devices -> 2
      const okPatch = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/api-keys/${sellerKeyId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
          body: JSON.stringify({ max_devices: 2 }),
        }),
        env,
        ctx
      );
      assert.equal(okPatch.status, 200);
      const okPatchJson: any = await okPatch.json();
      assert.equal(okPatchJson.key.max_devices, 2);

      // Now Device 2 succeeds
      const rDev2 = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/mcp/seller`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Store-Key': sellerRawKey,
            'cf-connecting-ip': '203.0.113.55',
            'X-Device-Id': 'windows-desktop-2',
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
        }),
        env,
        ctx
      );
      assert.equal(rDev2.status, 200, 'Device 2 must succeed after max_devices raised to 2');

      // List devices
      const devListRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/api-keys/${sellerKeyId}/devices`, {
          headers: { Authorization: `Bearer ${ownerToken}` },
        }),
        env,
        ctx
      );
      assert.equal(devListRes.status, 200);
      const devListJson: any = await devListRes.json();
      assert.equal(devListJson.devices.length, 2);
      const dev2Row = devListJson.devices.find((d: any) => d.device_id === 'windows-desktop-2');
      assert.ok(dev2Row, 'windows-desktop-2 row must be recorded');

      // Block Device 2 -> 403 DEVICE_BLOCKED
      const blkRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/api-keys/${sellerKeyId}/devices`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
          body: JSON.stringify({ deviceRowId: dev2Row.id, is_blocked: 1 }),
        }),
        env,
        ctx
      );
      assert.equal(blkRes.status, 200);

      const blockedCall = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/mcp/seller`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Store-Key': sellerRawKey,
            'cf-connecting-ip': '198.51.100.77',
            'X-Device-Id': 'windows-desktop-2',
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} }),
        }),
        env,
        ctx
      );
      assert.equal(blockedCall.status, 403);
      const blockedJson: any = await blockedCall.json();
      assert.equal(blockedJson.error?.data?.code, 'DEVICE_BLOCKED');

      // Delete Device 2 -> frees slot for Device 3
      const delRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/api-keys/${sellerKeyId}/devices`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
          body: JSON.stringify({ deviceRowId: dev2Row.id }),
        }),
        env,
        ctx
      );
      assert.equal(delRes.status, 200);

      const rDev3 = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/mcp/seller`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Store-Key': sellerRawKey,
            'cf-connecting-ip': '198.51.100.88',
            'X-Device-Id': 'linux-ci-3',
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/list', params: {} }),
        }),
        env,
        ctx
      );
      assert.equal(rDev3.status, 200, 'Device 3 must succeed after Device 2 slot freed');
    });

    await step('6. Rotate key inherits max_devices=2 and returns raw_key at top level, key.raw_key, and new_key.raw_key', async () => {
      const rotRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/api-keys/${sellerKeyId}/rotate`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${ownerToken}` },
        }),
        env,
        ctx
      );
      assert.equal(rotRes.status, 200);
      const rotJson: any = await rotRes.json();
      assert.equal(rotJson.success, true);
      assert.ok(typeof rotJson.raw_key === 'string' && rotJson.raw_key.startsWith('wcg_sk_'));
      assert.equal(rotJson.new_key.raw_key, rotJson.raw_key);
      assert.equal(rotJson.key.raw_key, rotJson.raw_key);
      assert.equal(rotJson.new_key.max_devices, 2, 'Rotated key must inherit max_devices=2');
      assert.notEqual(rotJson.raw_key, sellerRawKey);

      // Old key is immediately revoked
      const oldCall = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/mcp/seller`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Store-Key': sellerRawKey,
            'X-Device-Id': 'macbook-pro-1',
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'tools/list', params: {} }),
        }),
        env,
        ctx
      );
      assert.equal(oldCall.status, 401);
    });

    await step('7. Buyer AI Key defaults max_devices=1, enforces strict Q1 X-Device-Id priority, and clamps 1..50', async () => {
      const createBuyerKey = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/user/ai-keys`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ name: 'Buyer Default 1 Key', scopes: ['profile'] }),
        }),
        env,
        ctx
      );
      assert.equal(createBuyerKey.status, 200);
      const bkJson: any = await createBuyerKey.json();
      assert.equal(bkJson.key.max_devices, 1, 'New buyer AI key must default to max_devices=1');
      const buyerRawKey = bkJson.key.rawKey;
      const buyerKeyId = bkJson.key.id;

      const callMe = (ip: string, devId?: string, ua = 'Claude/1.0') =>
        workerEntry.fetch(
          new Request(`${ORIGIN}/api/auth/me`, {
            headers: {
              'X-User-AI-Key': buyerRawKey,
              'cf-connecting-ip': ip,
              'user-agent': ua,
              ...(devId ? { 'X-Device-Id': devId } : {}),
            },
          }),
          env,
          ctx
        );

      assert.equal((await callMe('198.51.100.1', 'buyer-mac-1')).status, 200);
      assert.equal((await callMe('203.0.113.2', 'buyer-mac-1')).status, 200, 'Same X-Device-Id roaming IP keeps 1 slot');

      const blockedNat = await callMe('203.0.113.2', 'buyer-win-2');
      assert.equal(blockedNat.status, 403, '2nd X-Device-Id on same NAT IP must fail at max_devices=1');

      // Update max_devices=99 -> clamped to 50
      const updRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/user/ai-keys/${buyerKeyId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ max_devices: 99 }),
        }),
        env,
        ctx
      );
      assert.equal(updRes.status, 200);
      const dbMax = raw.prepare('SELECT max_devices FROM user_ai_api_keys WHERE id = ?').get(buyerKeyId) as any;
      assert.equal(Number(dbMax.max_devices), 50, 'max_devices must clamp at upper bound 50');

      assert.equal((await callMe('203.0.113.2', 'buyer-win-2')).status, 200, '2nd device allowed after limit increased');

      // Fallback test without X-Device-Id (UA + IP)
      const fbKeyRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/user/ai-keys`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ name: 'Buyer No Device Header', scopes: ['profile'] }),
        }),
        env,
        ctx
      );
      assert.equal(fbKeyRes.status, 200);
      const fbRaw = ((await fbKeyRes.json()) as any).key.rawKey;
      const callFb = (ip: string, ua: string) =>
        workerEntry.fetch(
          new Request(`${ORIGIN}/api/auth/me`, {
            headers: { 'X-User-AI-Key': fbRaw, 'cf-connecting-ip': ip, 'user-agent': ua },
          }),
          env,
          ctx
        );
      assert.equal((await callFb('198.51.100.30', 'BotA/1.0')).status, 200);
      assert.equal((await callFb('198.51.100.30', 'BotA/1.0')).status, 200, 'Same IP+UA matches fallback slot');
      assert.equal((await callFb('198.51.100.31', 'BotA/1.0')).status, 403, 'Different IP without X-Device-Id blocked at max_devices=1');
    });

    await step('8. UI, 6-language parity, and ALL_SELLER_TABS === 17 invariants', async () => {
      assert.equal(ALL_SELLER_TABS.length, 17, 'ALL_SELLER_TABS must remain 17');

      const sellerView = fs.readFileSync(path.resolve('src/components/seller/SellerCenterView.tsx'), 'utf8');
      assert.ok(sellerView.includes('data?.key?.raw_key || data?.raw_key'), 'Create handler must read data.key.raw_key');
      assert.ok(sellerView.includes('data?.new_key?.raw_key'), 'Rotate handler must read data.new_key.raw_key');
      assert.ok(sellerView.includes('/api/mcp/seller'), 'SellerCenterView must provide 1-click Copy MCP config for /api/mcp/seller');
      assert.ok(
        sellerView.includes("'X-Device-Id':") && sellerView.includes('generateUniqueDeviceId'),
        'MCP JSON template must include dynamic unique X-Device-Id'
      );

      const buyerView = fs.readFileSync(path.resolve('src/components/UserAiKeysManager.tsx'), 'utf8');
      assert.ok(buyerView.includes('useState(1)'), 'UserAiKeysManager formMaxDevices must default to 1');
      assert.ok(!buyerView.includes('setFormMaxDevices(3)'), 'handleOpenCreate must reset formMaxDevices to 1, never 3');
      const apiKeyByIdSrc = fs.readFileSync(path.resolve('functions/api/seller/api-keys/[id].ts'), 'utf8');
      assert.ok(
        apiKeyByIdSrc.split("auth.errorCode ? { code: auth.errorCode } : {}").length >= 4,
        'DELETE, POST (rotate), and PATCH in api-keys/[id].ts must all propagate auth.errorCode'
      );

      const locales = ['vi', 'en', 'zh', 'th', 'lo', 'ru'];
      const refPackKeys = Object.keys(
        JSON.parse(fs.readFileSync(path.resolve('src/locales/packs/seller-vi.json'), 'utf8')).sellerApiKeysExt || {}
      ).sort();
      assert.ok(refPackKeys.length >= 20, 'sellerApiKeysExt must have >= 20 keys');

      for (const loc of locales) {
        const coreJson = JSON.parse(fs.readFileSync(path.resolve(`src/locales/${loc}.json`), 'utf8'));
        assert.ok(
          String(coreJson?.aiApiKeys?.maxDevicesDesc || '').includes('1'),
          `${loc}.json aiApiKeys.maxDevicesDesc must reflect default 1`
        );
        const packJson = JSON.parse(fs.readFileSync(path.resolve(`src/locales/packs/seller-${loc}.json`), 'utf8'));
        assert.deepEqual(
          Object.keys(packJson.sellerApiKeysExt || {}).sort(),
          refPackKeys,
          `seller-${loc}.json sellerApiKeysExt keys must match vi`
        );
      }
    });

    console.log(`\nALL ${passed} SUITE #107 P0 TESTS PASSED.`);
  } finally {
    raw.close();
  }
}

run().catch((err) => {
  console.error('SUITE #107 FAILED:', err);
  process.exit(1);
});
