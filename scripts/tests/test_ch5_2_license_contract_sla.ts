/**
 * Suite #96 — Phase 5 Wave 5.2: License Metadata, Frozen Order Contract Snapshot,
 * warranty_hours = 0 Preservation, Non-Custodial 2-Action Quick-Resolve, 24h SLA Breach & IP Copyright Reports
 */
import assert from 'node:assert/strict';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  buildOrderContractSnapshot,
  computeDisputeSlaDeadlineIso,
  handleIpCopyrightReportRoute,
  handleSellerDisputeQuickResolveRoute,
  normalizeWarrantyHours,
  readWarrantyHoursFromOrderSnapshot,
  sweepBreachedDisputeSlas,
} from '../../functions/services/contract_sla_service';
import { onRequestPost as openDisputePost } from '../../functions/api/seller-orders/[id]/dispute';
import { settleDirectGatewayOrders } from '../../functions/services/seller_gateway_shared';

async function runTests() {
  const harness = createProdSchemaD1Harness();
  const db = harness.db as unknown as D1Database;
  const nowIso = new Date().toISOString();
  const jwtSecret = 'test_jwt_secret_ch5_2_sla_32chars_ok';
  const codeKey = 'test_code_key_ch5_2_sla_32chars_ok';

  try {
    const sellerToken = 'tok_sel_52';
    const buyerToken = 'tok_buy_52';
    await db
      .prepare(
        `INSERT INTO members (id, username, email, full_name, password_hash, role, status, balance, session_token, created_at)
         VALUES ('mem_sel_52', 'sel52', 'sel52@example.com', 'Seller 52', 'h', 'SELLER', 'ACTIVE', 500000, ?, ?),
                ('mem_buy_52', 'buy52', 'buy52@example.com', 'Buyer 52', 'h', 'USER', 'ACTIVE', 100000, ?, ?)`
      )
      .bind(sellerToken, nowIso, buyerToken, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, reputation_score, seller_kyc_tier, created_at, updated_at)
         VALUES ('sel_52', 'mem_sel_52', 'License Shop 52', 'license-shop-52', 'ACTIVE', 85, 'VERIFIED_KYC', ?, ?)`
      )
      .bind(nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO seller_products (
           id, seller_id, name, game_slug, cover_url, price_core, product_type, fulfillment_mode, delivery_type,
           status, stock_quantity, warranty_hours, license_type, artifact_format, refund_policy_code,
           compatibility_tags_json, created_at, updated_at
         ) VALUES (
           'prod_52_zero', 'sel_52', 'Zero-Warranty Key', 'universal-digital', '/icon.webp', 30000, 'digital', 'MANUAL_SERVICE', 'MANUAL',
           'APPROVED', 10, 0, 'COMMERCIAL', 'ZIP', 'FINAL_AFTER_REVEAL', '["Windows","macOS"]', ?, ?
         )`
      )
      .bind(nowIso, nowIso)
      .run();

    // Test 1: warranty_hours = 0 preserved across snapshot & settlement (never becomes 48h or 24h)
    assert.equal(normalizeWarrantyHours(0, 24), 0);
    assert.equal(normalizeWarrantyHours('0', 24), 0);
    assert.equal(normalizeWarrantyHours(null, 24), 24);
    const snap = buildOrderContractSnapshot({
      product: {
        id: 'prod_52_zero',
        seller_id: 'sel_52',
        warranty_hours: 0,
        license_type: 'COMMERCIAL',
        artifact_format: 'ZIP',
        refund_policy_code: 'FINAL_AFTER_REVEAL',
        compatibility_tags_json: '["Windows","macOS"]',
      },
      seller: { id: 'sel_52', seller_kyc_tier: 'VERIFIED_KYC' },
      paymentChannel: 'DIRECT_SEPAY',
      nowIso,
    });
    assert.equal(snap.warranty_hours, 0);
    assert.equal(snap.license_type, 'COMMERCIAL');
    assert.equal(snap.seller_kyc_tier, 'VERIFIED_KYC');
    assert.equal(readWarrantyHoursFromOrderSnapshot({ contract_snapshot_json: JSON.stringify(snap), warranty_hours: 48 }), 0);

    const expIso = new Date(Date.now() + 3600_000).toISOString();
    await db
      .prepare(
        `INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, total_amount, status, expires_at, created_at, updated_at)
         VALUES ('po_52_zero', 'ORD-52-0', 'mem_buy_52', 30000, 'PENDING_PAYMENT', ?, ?, ?)`
      )
      .bind(expIso, nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO seller_orders (
           id, parent_order_id, order_code, buyer_member_id, seller_id, product_id, product_name,
           price_core, fee_core, status, contract_snapshot_json, created_at, updated_at
         ) VALUES (
           'so_52_zero', 'po_52_zero', 'ORD-52-0-1', 'mem_buy_52', 'sel_52', 'prod_52_zero', 'Zero-Warranty Key',
           30000, 0, 'PENDING_PAYMENT', ?, ?, ?
         )`
      )
      .bind(JSON.stringify(snap), nowIso, nowIso)
      .run();

    const beforeSettleMs = Date.now();
    const coZero = await db.prepare(`SELECT * FROM seller_orders WHERE id = 'so_52_zero'`).first<any>();
    await settleDirectGatewayOrders({
      db,
      env: { DB: db, JWT_SECRET: jwtSecret, MARKETPLACE_CODE_KEY: codeKey } as any,
      parentOrderId: 'po_52_zero',
      sellerId: 'sel_52',
      gatewayTransId: 'TX_52_ZERO',
      paymentMethod: 'DIRECT_SEPAY',
      paymentChannel: 'SEPAY',
      pendingOrders: [{ ...coZero, warranty_hours: 0 }],
      gatewayFeeVnd: 0,
      actorTag: 'TEST_52',
    });
    const settledZero = await db.prepare(`SELECT hold_until FROM seller_orders WHERE id = 'so_52_zero'`).first<{ hold_until: string }>();
    const holdDeltaMs = Date.parse(settledZero!.hold_until) - beforeSettleMs;
    assert.ok(holdDeltaMs < 60_000, `Expected ~0h hold_until, got delta ${holdDeltaMs}ms`);
    console.log('✅ Test 1 PASS: warranty_hours = 0 preserved in snapshot & settleDirectGatewayOrders');

    // Test 2: Dispute reads snapshot warranty_hours = 0 + FINAL_AFTER_REVEAL on DELIVERED, and opens normal dispute with 24h SLA deadline
    await db.prepare(`UPDATE seller_orders SET status = 'DELIVERED' WHERE id = 'so_52_zero'`).run();
    const envObj: any = { DB: db, JWT_SECRET: jwtSecret, MARKETPLACE_CODE_KEY: codeKey };
    const zeroDisputeRes = await openDisputePost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/so_52_zero/dispute', {
        method: 'POST',
        headers: { Authorization: `Bearer ${buyerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'WRONG_CODE', detail: 'Testing zero warranty policy' }),
      }),
      env: envObj,
      params: { id: 'so_52_zero' },
    } as any);
    assert.equal(zeroDisputeRes.status, 400);
    assert.equal(((await zeroDisputeRes.json()) as any).code, 'WARRANTY_ZERO_FINAL_AFTER_REVEAL');

    // Create normal refundable order & open dispute -> verifies 24h seller_sla_deadline_at
    const normalSnap = buildOrderContractSnapshot({
      product: { id: 'prod_52_zero', seller_id: 'sel_52', warranty_hours: 24, refund_policy_code: 'REPLACE_ON_DEFECT' },
      paymentChannel: 'DIRECT_SEPAY',
      nowIso,
    });
    await db
      .prepare(
        `INSERT INTO seller_orders (
           id, parent_order_id, order_code, buyer_member_id, seller_id, product_id, product_name,
           price_core, fee_core, status, contract_snapshot_json, created_at, updated_at
         ) VALUES (
           'so_52_norm', 'po_52_zero', 'ORD-52-N-1', 'mem_buy_52', 'sel_52', 'prod_52_zero', 'Normal Key',
           30000, 0, 'DELIVERED', ?, ?, ?
         )`
      )
      .bind(JSON.stringify(normalSnap), nowIso, nowIso)
      .run();

    const openRes = await openDisputePost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/so_52_norm/dispute', {
        method: 'POST',
        headers: { Authorization: `Bearer ${buyerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'WRONG_CODE', detail: 'Code invalid' }),
      }),
      env: envObj,
      params: { id: 'so_52_norm' },
    } as any);
    assert.equal(openRes.status, 201);
    const dispRow = await db.prepare(`SELECT * FROM seller_disputes WHERE order_id = 'so_52_norm'`).first<any>();
    assert.ok(dispRow?.seller_sla_deadline_at, 'seller_sla_deadline_at must be set on new dispute');

    // Seller 1-tap Non-Custodial CONFIRM_DIRECT_REFUND -> 0 platform wallet debit + evidence_json stored
    const resolveRes = await handleSellerDisputeQuickResolveRoute(
      {
        request: new Request(`https://universal-mall-shop.pages.dev/api/seller/disputes/${dispRow.id}/quick-resolve`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${sellerToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'CONFIRM_DIRECT_REFUND',
            tx_reference: 'VCB_REFUND_20261216_001',
            refund_channel: 'DIRECT_BANK',
            note: 'Refunded directly to buyer bank',
          }),
        }),
        env: envObj,
      },
      dispRow.id
    );
    assert.equal(resolveRes.status, 200);
    const resolveJson: any = await resolveRes.json();
    assert.equal(resolveJson.non_custodial_wallet_debited, false);
    const sellerBalanceAfter = await db.prepare(`SELECT balance FROM members WHERE id = 'mem_sel_52'`).first<{ balance: number }>();
    assert.equal(sellerBalanceAfter?.balance, 500000, 'Platform Wallet must NOT be debited on Non-Custodial direct refund');
    const resolvedDisp = await db.prepare(`SELECT status, resolution_action, evidence_json FROM seller_disputes WHERE id = ?`).bind(dispRow.id).first<any>();
    assert.equal(resolvedDisp.status, 'RESOLVED_DIRECT_REFUND');
    assert.equal(resolvedDisp.resolution_action, 'CONFIRM_DIRECT_REFUND');
    assert.ok(JSON.parse(resolvedDisp.evidence_json).tx_reference === 'VCB_REFUND_20261216_001');
    console.log('✅ Test 2 PASS: Snapshot dispute check, 24h SLA deadline & Non-Custodial CONFIRM_DIRECT_REFUND');

    // Test 3: 24h SLA Breach Sweeper -> SLA_BREACHED + reputation penalty (-10) + Soft-Quarantine (72h) + IP Copyright Report
    const overdueCreated = new Date(Date.now() - 26 * 3600 * 1000).toISOString();
    const overdueDeadline = computeDisputeSlaDeadlineIso(overdueCreated);
    await db
      .prepare(
        `INSERT INTO seller_orders (
           id, parent_order_id, order_code, buyer_member_id, seller_id, product_id, product_name,
           price_core, fee_core, status, created_at, updated_at
         ) VALUES (
           'so_52_sla', 'po_52_zero', 'ORD-52-SLA', 'mem_buy_52', 'sel_52', 'prod_52_zero', 'Overdue Item',
           30000, 0, 'DISPUTED', ?, ?
         )`
      )
      .bind(overdueCreated, overdueCreated)
      .run();
    await db
      .prepare(
        `INSERT INTO seller_disputes (
           id, order_id, buyer_member_id, seller_id, reason, status, seller_sla_deadline_at, created_at, updated_at
         ) VALUES ('sdisp_52_overdue', 'so_52_sla', 'mem_buy_52', 'sel_52', 'WRONG_CODE', 'OPEN', ?, ?, ?)`
      )
      .bind(overdueDeadline, overdueCreated, overdueCreated)
      .run();

    const sweep = await sweepBreachedDisputeSlas(db);
    assert.equal(sweep.breachedCount, 1);
    const breachedDisp = await db.prepare(`SELECT status, sla_breached_at FROM seller_disputes WHERE id = 'sdisp_52_overdue'`).first<any>();
    assert.equal(breachedDisp.status, 'SLA_BREACHED');
    assert.ok(breachedDisp.sla_breached_at);
    const sellerAfterSla = await db.prepare(`SELECT reputation_score, mcp_quarantined_until FROM sellers WHERE id = 'sel_52'`).first<any>();
    assert.equal(sellerAfterSla.reputation_score, 75, 'Reputation penalized 85 -> 75');
    assert.ok(sellerAfterSla.mcp_quarantined_until, 'Seller placed in Soft-Quarantine on SLA breach');

    // IP Copyright Report
    const ipRes = await handleIpCopyrightReportRoute(
      new Request('https://universal-mall-shop.pages.dev/api/ip-copyright-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_id: 'prod_52_zero',
          reporter_email: 'legal@owner.example.com',
          description: 'Unauthorized redistribution of copyrighted software bundle.',
        }),
      }),
      envObj
    );
    assert.equal(ipRes.status, 201);
    const ipJson: any = await ipRes.json();
    assert.equal(ipJson.claim_type, 'IP_COPYRIGHT_REPORT');
    console.log('✅ Test 3 PASS: 24h SLA breach -> penalty + Soft-Quarantine + IP Copyright Report');
  } finally {
    harness.raw.close();
  }
}

runTests().catch((err) => {
  console.error('❌ Suite #96 failed:', err);
  process.exit(1);
});
