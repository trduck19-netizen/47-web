/**
 * Automated Unit & Integration Test Suite: Shipping Carriers Plug-and-Play (GHTK / GHN / Viettel Post)
 * Covers:
 * 1. Rule 10.2 Fail-Closed AES-256-GCM credential encryption (503 when MARKETPLACE_CODE_KEY missing/short)
 * 2. GET/PUT /api/admin/shipping/config: 401 auth guard, masked tokens only, Env Var priority over D1
 * 3. Full 63-province Viettel Post resolver
 * 4. Real GHTK / GHN / Viettel Post fee quote & waybill creation with mocked fetch + fail-closed MISSING_CARRIER_TOKEN
 * 5. /api/shipping GET & POST auth guard (401 without SHIPPING_FULL) + manual_tracking_code mode
 * 6. /api/webhooks/shipping/:carrier fail-closed secret verification (503/401) + status sync to shipping_orders & orders
 */
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  calculateCarrierFee,
  createCarrierShipment,
  decryptShippingSecret,
  encryptShippingSecret,
  pingConfiguredShippingCarriers,
  resolveShippingCredentials,
  resolveVietnamProvince,
  saveShippingCarrierConfig,
  ShippingCarrierConfigError,
} from '../../functions/services/shipping_carrier_service';
import * as adminShippingConfigApi from '../../functions/api/admin/shipping/config';
import * as shippingIndexApi from '../../functions/api/shipping/index';
import * as shippingWebhookApi from '../../functions/api/webhooks/shipping/[carrier]';

const TEST_AES_KEY = 'synthetic_shipping_aes_key_32bytes_test';
const TEST_ADMIN_KEY = 'synthetic_admin_sync_key_32bytes_test';

function createSqliteD1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT);
    CREATE TABLE admin_audit_logs (
      id TEXT PRIMARY KEY, actor_name TEXT, actor_email TEXT, action TEXT,
      target_id TEXT, details_json TEXT, created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE shipping_orders (
      id TEXT PRIMARY KEY, order_id TEXT NOT NULL, carrier TEXT NOT NULL, tracking_code TEXT NOT NULL,
      customer_name TEXT, customer_phone TEXT, destination_address TEXT,
      package_weight_grams INTEGER, shipping_fee INTEGER, current_status TEXT,
      timeline_json TEXT, created_at TEXT, updated_at TEXT
    );
    CREATE TABLE orders (
      id TEXT PRIMARY KEY, order_code TEXT, tracking_code TEXT, shipping_carrier TEXT,
      shipping_status TEXT, updated_at TEXT
    );
    CREATE TABLE seller_orders (
      id TEXT PRIMARY KEY, order_code TEXT, seller_id TEXT, buyer_member_id TEXT,
      product_id TEXT, product_name TEXT, product_type TEXT, price_core REAL,
      tracking_code TEXT, status TEXT, updated_at TEXT
    );
    CREATE TABLE members (id TEXT PRIMARY KEY, email TEXT, username TEXT, role TEXT, status TEXT, session_token TEXT);
    CREATE TABLE mission_ai_api_keys (
      id TEXT PRIMARY KEY, name TEXT, key_prefix TEXT, api_key_hash TEXT, scope TEXT,
      description TEXT, is_active INTEGER DEFAULT 1, expires_at TEXT, last_used_at TEXT, created_at TEXT
    );
    INSERT INTO orders (id, order_code, shipping_status) VALUES ('ORD-PHYS-1001', 'ORD-PHYS-1001', 'PENDING');
  `);

  const makeBound = (sql: string, args: any[]) => ({
    __sql: sql,
    __args: args,
    async first<T = any>(): Promise<T | null> {
      return (sqlite.prepare(sql).get(...args) as T) ?? null;
    },
    async all<T = any>(): Promise<{ results: T[]; success: boolean; meta: any }> {
      return { results: (sqlite.prepare(sql).all(...args) as T[]) || [], success: true, meta: { changes: 0 } };
    },
    async run(): Promise<{ success: boolean; meta: any }> {
      const info = sqlite.prepare(sql).run(...args);
      return { success: true, meta: { changes: Number(info?.changes || 0) } };
    },
  });

  const db = {
    prepare(sql: string) {
      return {
        ...makeBound(sql, []),
        bind(...args: any[]) {
          return makeBound(sql, args);
        },
      };
    },
    async batch(stmts: any[]) {
      const results: any[] = [];
      sqlite.exec('BEGIN');
      try {
        for (const st of stmts) {
          results.push(await st.run());
        }
        sqlite.exec('COMMIT');
        return results;
      } catch (err) {
        try {
          sqlite.exec('ROLLBACK');
        } catch {}
        throw err;
      }
    },
    async exec(sql: string) {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
  } as unknown as D1Database;

  return { db, sqlite };
}

async function runTests() {
  const { db, sqlite } = createSqliteD1();

  try {
    // 1. Fail-closed AES-256-GCM encryption
    let caughtFailClosed = false;
    try {
      await encryptShippingSecret('sample_ghtk_token_123456', 'too_short');
    } catch (err: any) {
      caughtFailClosed = err instanceof ShippingCarrierConfigError && err.httpStatus === 503;
    }
    assert.equal(caughtFailClosed, true, 'Rule 10.2: encryption must fail-closed with 503 when MARKETPLACE_CODE_KEY < 16 chars');

    const cipher = await encryptShippingSecret('sample_ghtk_token_9876543210', TEST_AES_KEY);
    assert.ok(cipher.startsWith('enc_ship_v1:'), 'Ciphertext must use enc_ship_v1 format');
    assert.ok(!cipher.includes('sample_ghtk_token'), 'Ciphertext must never expose plaintext');
    assert.equal(await decryptShippingSecret(cipher, TEST_AES_KEY), 'sample_ghtk_token_9876543210');

    // 2. Full 63-province VTP lookup
    assert.equal(resolveVietnamProvince('123 Cầu Giấy, Hà Nội').id, 1);
    assert.equal(resolveVietnamProvince('Quận 1, TP.HCM').id, 2);
    assert.equal(resolveVietnamProvince('Hải Châu, Đà Nẵng').id, 4);
    assert.equal(resolveVietnamProvince('Thành phố Cà Mau').id, 16);
    assert.equal(resolveVietnamProvince('TP Yên Bái').id, 63);

    // 3. Admin Shipping Config API: 401 without auth
    const unauthCfg = await adminShippingConfigApi.onRequestGet({
      request: new Request('https://admin.test/api/admin/shipping/config'),
      env: { DB: db, ADMIN_API_KEY: TEST_ADMIN_KEY, ADMIN_SYNC_SECRET: TEST_ADMIN_KEY, MARKETPLACE_CODE_KEY: TEST_AES_KEY },
    } as any);
    assert.equal(unauthCfg.status, 401, '/api/admin/shipping/config must reject unauthenticated requests');

    // Save encrypted credentials via PUT /api/admin/shipping/config
    const putRes = await adminShippingConfigApi.onRequestPut({
      request: new Request('https://admin.test/api/admin/shipping/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
        body: JSON.stringify({
          mode: 'production',
          defaultCarrier: 'GHTK',
          ghtkToken: 'sample_d1_ghtk_token_12345678',
          ghnToken: 'sample_d1_ghn_token_12345678',
          ghnShopId: '881234',
          vtpToken: 'sample_d1_vtp_token_12345678',
          webhookSecret: 'sample_ship_webhook_secret_2026',
          senderName: 'Kho Trung Tam Mall',
          senderPhone: '0900000001',
          senderProvince: 'Hà Nội',
          senderDistrict: 'Cầu Giấy',
        }),
      }),
      env: { DB: db, ADMIN_API_KEY: TEST_ADMIN_KEY, ADMIN_SYNC_SECRET: TEST_ADMIN_KEY, MARKETPLACE_CODE_KEY: TEST_AES_KEY },
    } as any);
    assert.equal(putRes.status, 200);
    const putJson: any = await putRes.json();
    assert.equal(putJson.success, true);
    assert.equal(putJson.config.ghtkConfigured, true);
    assert.equal(putJson.config.ghnConfigured, true);
    assert.equal(putJson.config.vtpConfigured, true);
    assert.equal(putJson.config.webhookSecretConfigured, true);
    assert.ok(putJson.config.ghtkToken.includes('••••'), 'API must only return masked token');
    assert.ok(!JSON.stringify(putJson).includes('sample_d1_ghtk_token_12345678'), 'Plaintext token must NEVER be returned');

    // Env Var override priority over D1
    const envOverrideCreds = await resolveShippingCredentials({
      DB: db,
      MARKETPLACE_CODE_KEY: TEST_AES_KEY,
      GHTK_API_TOKEN: 'env_priority_ghtk_token_9999',
    });
    assert.equal(envOverrideCreds.ghtkSource, 'env');
    assert.equal(envOverrideCreds.ghtkToken, 'env_priority_ghtk_token_9999');
    assert.equal(envOverrideCreds.ghnSource, 'd1');
    assert.equal(envOverrideCreds.vtpSource, 'd1');

    // 4. Mocked live GHTK / GHN / Viettel Post fee + waybill creation
    const mockFetch: typeof fetch = (async (urlInput: any, init?: any) => {
      const url = String(urlInput);
      if (url.includes('giaohangtietkiem.vn/services/shipment/fee')) {
        return new Response(JSON.stringify({ success: true, fee: { fee: 24000, insurance_fee: 0, delivery_type: 'xteam' } }), { status: 200 });
      }
      if (url.includes('giaohangtietkiem.vn/services/shipment/order')) {
        return new Response(JSON.stringify({ success: true, order: { label: 'S123456.HN1.261204.999999', fee: 24000 } }), { status: 200 });
      }
      if (url.includes('online-gateway.ghn.vn/shiip/public-api/v2/shipping-order/fee')) {
        const body = JSON.parse(String(init?.body || '{}'));
        assert.equal(body.to_district_id, 1454, 'GHN fee must pass caller to_district_id');
        assert.equal(body.to_ward_code, '21012', 'GHN fee must pass caller to_ward_code');
        return new Response(JSON.stringify({ code: 200, data: { total: 29500, insurance_fee: 1000 } }), { status: 200 });
      }
      if (url.includes('online-gateway.ghn.vn/shiip/public-api/v2/shipping-order/create')) {
        return new Response(JSON.stringify({ code: 200, data: { order_code: 'GHN261204ABCD', total_fee: 29500 } }), { status: 200 });
      }
      if (url.includes('partner.viettelpost.vn/v2/order/getPrice')) {
        const body = JSON.parse(String(init?.body || '{}'));
        assert.equal(body.RECEIVER_PROVINCE, 4, 'Viettel Post must map Đà Nẵng to province ID 4');
        return new Response(JSON.stringify({ status: 200, error: false, data: { MONEY_TOTAL: 31000, MONEY_FEE_INSURANCE: 0 } }), { status: 200 });
      }
      if (url.includes('partner.viettelpost.vn/v2/order/createOrder')) {
        return new Response(JSON.stringify({ status: 200, error: false, data: { ORDER_NUMBER: 'VTP2612048888', MONEY_TOTAL: 31000 } }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'unexpected url' }), { status: 404 });
    }) as any;

    const envWithD1 = { DB: db, MARKETPLACE_CODE_KEY: TEST_AES_KEY };
    const ghtkFee = await calculateCarrierFee(envWithD1, { carrier: 'GHTK', province: 'Hà Nội', weightGrams: 500 }, mockFetch);
    assert.equal(ghtkFee.payload.success, true);
    assert.equal(ghtkFee.payload.fee, 24000);

    const ghnFee = await calculateCarrierFee(
      envWithD1,
      { carrier: 'GHN', province: 'Hồ Chí Minh', toDistrictId: 1454, toWardCode: '21012', weightGrams: 700 },
      mockFetch
    );
    assert.equal(ghnFee.payload.success, true);
    assert.equal(ghnFee.payload.fee, 29500, 'GHN fee must be normalized at top-level fee');

    const vtpFee = await calculateCarrierFee(envWithD1, { carrier: 'VTP', province: 'Đà Nẵng', weightGrams: 500 }, mockFetch);
    assert.equal(vtpFee.payload.success, true);
    assert.equal(vtpFee.payload.fee, 31000);

    const ghtkOrder = await createCarrierShipment(
      envWithD1,
      { orderId: 'ORD-PHYS-1001', carrier: 'GHTK', customerName: 'Test Buyer', customerPhone: '0900000002', destinationAddress: '100 Cầu Giấy, Hà Nội' },
      mockFetch
    );
    assert.equal(ghtkOrder.success, true);
    assert.equal(ghtkOrder.trackingCode, 'S123456.HN1.261204.999999');

    const ghnOrder = await createCarrierShipment(
      envWithD1,
      { orderId: 'ORD-PHYS-1002', carrier: 'GHN', customerName: 'Test Buyer', customerPhone: '0900000002', destinationAddress: 'Quận 1, TP.HCM', toDistrictId: 1454, toWardCode: '21012' },
      mockFetch
    );
    assert.equal(ghnOrder.success, true);
    assert.equal(ghnOrder.trackingCode, 'GHN261204ABCD');

    const vtpOrder = await createCarrierShipment(
      envWithD1,
      { orderId: 'ORD-PHYS-1003', carrier: 'VTP', customerName: 'Test Buyer', customerPhone: '0900000002', destinationAddress: 'Hải Châu, Đà Nẵng' },
      mockFetch
    );
    assert.equal(vtpOrder.success, true);
    assert.equal(vtpOrder.trackingCode, 'VTP2612048888');

    const pingAll = await pingConfiguredShippingCarriers(envWithD1, mockFetch);
    assert.equal(pingAll.success, true);
    assert.equal(pingAll.configuredCarriers.length, 3);

    // 5. /api/shipping auth guard + fail-closed when token absent + manual waybill
    const shipGetUnauth = await shippingIndexApi.onRequestGet({
      request: new Request('https://admin.test/api/shipping'),
      env: { DB: db, ADMIN_API_KEY: TEST_ADMIN_KEY, ADMIN_SYNC_SECRET: TEST_ADMIN_KEY },
    } as any);
    assert.equal(shipGetUnauth.status, 401, 'GET /api/shipping must enforce SHIPPING_FULL auth');

    // Empty env (no tokens saved in empty DB) -> POST /api/shipping must return 400 MISSING_CARRIER_TOKEN
    const emptyDbRes = createSqliteD1();
    try {
      const missingTokRes = await shippingIndexApi.onRequestPost({
        request: new Request('https://admin.test/api/shipping', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({
            order_id: 'ORD-PHYS-1001',
            carrier: 'GHTK',
            customer_name: 'Buyer',
            customer_phone: '0900000002',
            destination_address: 'Hà Nội',
          }),
        }),
        env: { DB: emptyDbRes.db, ADMIN_API_KEY: TEST_ADMIN_KEY, ADMIN_SYNC_SECRET: TEST_ADMIN_KEY },
      } as any);
      assert.equal(missingTokRes.status, 400);
      const missingJson: any = await missingTokRes.json();
      assert.equal(missingJson.code, 'MISSING_CARRIER_TOKEN');
      assert.equal(missingJson.configured, false);
    } finally {
      emptyDbRes.sqlite.close();
    }

    // Manual waybill creation succeeds & updates orders table
    const manualRes = await shippingIndexApi.onRequestPost({
      request: new Request('https://admin.test/api/shipping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
        body: JSON.stringify({
          order_id: 'ORD-PHYS-1001',
          carrier: 'GHTK',
          customer_name: 'Buyer',
          customer_phone: '0900000002',
          destination_address: 'Hà Nội',
          manual_tracking_code: 'S123456.HN1.261204.999999',
          shipping_fee: 24000,
        }),
      }),
      env: { DB: db, ADMIN_API_KEY: TEST_ADMIN_KEY, ADMIN_SYNC_SECRET: TEST_ADMIN_KEY, MARKETPLACE_CODE_KEY: TEST_AES_KEY },
    } as any);
    assert.equal(manualRes.status, 201);

    // 6. Shipping Webhook: 401 wrong secret, 200 valid secret updates shipping_orders & orders.shipping_status = DELIVERED
    const whBad = await shippingWebhookApi.onRequestPost({
      params: { carrier: 'ghtk' },
      request: new Request('https://shop.test/api/webhooks/shipping/ghtk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Shipping-Secret': 'wrong_secret' },
        body: JSON.stringify({ label_id: 'S123456.HN1.261204.999999', status_id: 5 }),
      }),
      env: { DB: db, MARKETPLACE_CODE_KEY: TEST_AES_KEY },
    } as any);
    assert.equal(whBad.status, 401);

    const whOk = await shippingWebhookApi.onRequestPost({
      params: { carrier: 'ghtk' },
      request: new Request('https://shop.test/api/webhooks/shipping/ghtk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Shipping-Secret': 'sample_ship_webhook_secret_2026' },
        body: JSON.stringify({ label_id: 'S123456.HN1.261204.999999', status_id: 5, reason: 'Giao hàng thành công' }),
      }),
      env: { DB: db, MARKETPLACE_CODE_KEY: TEST_AES_KEY },
    } as any);
    assert.equal(whOk.status, 200);
    const whJson: any = await whOk.json();
    assert.equal(whJson.matched, true);
    assert.equal(whJson.status, 'DELIVERED');

    const updatedOrder = sqlite.prepare("SELECT shipping_status FROM orders WHERE id = 'ORD-PHYS-1001'").get() as any;
    assert.equal(updatedOrder.shipping_status, 'DELIVERED');

    // Clear secret -> webhook fails closed with 503
    await saveShippingCarrierConfig({ DB: db, MARKETPLACE_CODE_KEY: TEST_AES_KEY }, { webhookSecret: '' });
    const whUnconfigured = await shippingWebhookApi.onRequestPost({
      params: { carrier: 'ghtk' },
      request: new Request('https://shop.test/api/webhooks/shipping/ghtk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label_id: 'S123456.HN1.261204.999999', status_id: 5 }),
      }),
      env: { DB: db, MARKETPLACE_CODE_KEY: TEST_AES_KEY },
    } as any);
    assert.equal(whUnconfigured.status, 503);

    console.log('ALL SHIPPING CARRIERS PLUG-AND-PLAY TESTS PASSED (GHTK / GHN / VIETTEL POST + AES-GCM + WEBHOOKS)');
  } finally {
    sqlite.close();
  }
}

runTests().catch((err) => {
  console.error('SHIPPING TEST FAILED:', err);
  process.exit(1);
});
