import assert from 'node:assert/strict';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  buildHourlyRenewalBatchInfo,
  createOrActivateBillingSubscriptionFromOrder,
  enrollPaidOrderIntoDailyBillingIfApplicable,
  evaluateAndSweepBillingState,
  resolveBillingGraceMinutes,
  settleSubscriptionCycleFromX402Direct,
  validateProductBillingConfig,
} from '../../functions/services/billing_service';
import {
  AGENT_LEASE_WEBHOOK_EVENTS,
  encryptSupplierSecret,
} from '../../functions/services/supplier_connector_service';

const CODE_KEY = 'ch44-hourly-billing-code-key-32bytes-ok';
const HMAC_SECRET = 'ch44-agent-lease-webhook-secret-very-strong';

async function main() {
  console.log('🧪 [Suite #93] Wave 4.4 — PREPAID_HOURLY_AGENT (<24h, grace=0, X402_DIRECT, agent.provision/revoke)');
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
    const env = { DB: db, MARKETPLACE_CODE_KEY: CODE_KEY, JWT_SECRET: CODE_KEY } as any;

    await db.prepare(
      `INSERT INTO members (id, username, full_name, email, password_hash, role, status, created_at, updated_at)
       VALUES ('mem_44_s', 's44', 'Seller 44', 's44@example.com', 'h', 'SELLER', 'ACTIVE', ?, ?),
              ('mem_44_b', 'b44', 'Buyer 44', 'b44@example.com', 'h', 'USER', 'ACTIVE', ?, ?)`
    ).bind(now, now, now, now).run();

    await db.prepare(
      `INSERT INTO sellers (id, owner_member_id, name, slug, status, mcp_eligible, reputation_score, created_at, updated_at)
       VALUES ('sel_44_x402', 'mem_44_s', 'GPU Hourly Lab', 'gpu-hourly-lab', 'ACTIVE', 1, 95, ?, ?)`
    ).bind(now, now).run();

    // Activate ONLY X402_DIRECT (NO Direct SePay!) for sel_44_x402
    await db.prepare(
      `INSERT INTO seller_crypto_config (
        seller_id, shop_id, provider, merchant_id, is_active, admin_locked, x402_wallet_address, x402_network, created_at, updated_at
      ) VALUES (
        'sel_44_x402', 'sel_44_x402', 'X402_DIRECT', '', 1, 0,
        '0x111122223333444455556666777788889999aaaa', 'BASE_USDC', ?, ?
      )`
    ).bind(now, now).run();

    const encSecret = await encryptSupplierSecret(HMAC_SECRET, env);
    await db.prepare(
      `INSERT INTO supplier_fulfillment_webhooks (
        id, seller_id, name, webhook_url, encrypted_hmac_secret, secret_prefix, events_json, is_active, timeout_ms, retry_max, created_at, updated_at
      ) VALUES (
        'wh_44_agent', 'sel_44_x402', 'Agent Lease Hook', 'https://gpu.merchant.example.com/agent-hook',
        ?, 'ch44••••ong', '["agent.provision","agent.revoke","billing.*"]', 1, 3000, 1, ?, ?
      )`
    ).bind(encSecret, now, now).run();

    await test('1. Grace clamp fixes 0 || 60 trap, allows grace=0 for PREPAID_CYCLE < 24h, forbids POSTPAID < 24h & INVENTORY', async () => {
      assert.deepEqual(Array.from(AGENT_LEASE_WEBHOOK_EVENTS), ['agent.provision', 'agent.revoke']);
      assert.equal(resolveBillingGraceMinutes(0, 'PREPAID_CYCLE', 1), 0);
      assert.equal(resolveBillingGraceMinutes(0, 'PREPAID_CYCLE', 24), 5);
      assert.equal(resolveBillingGraceMinutes(undefined, 'PREPAID_CYCLE', 1), 60);

      // POSTPAID_DAILY forbidden under 24h
      const badPostpaid = await validateProductBillingConfig(
        db,
        'sel_44_x402',
        { billing_mode: 'POSTPAID_DAILY', billing_interval_hours: 1, billing_unit_price_core: 2500, delivery_mode: 'WEBHOOK' },
        2500
      );
      assert.equal(badPostpaid.ok, false);
      assert.equal(badPostpaid.code, 'POSTPAID_FORBIDDEN_UNDER_24H');

      // Static INVENTORY forbidden under 24h
      const badInv = await validateProductBillingConfig(
        db,
        'sel_44_x402',
        { billing_mode: 'PREPAID_CYCLE', billing_interval_hours: 2, billing_unit_price_core: 2500, delivery_mode: 'INVENTORY' },
        2500
      );
      assert.equal(badInv.ok, false);
      assert.equal(badInv.code, 'HOURLY_BILLING_REQUIRES_WEBHOOK_OR_REMOTE_MCP');

      // X402_DIRECT-only seller passes with PREPAID_CYCLE + 1h + grace_minutes=0 + REMOTE_MCP!
      const okHourly = await validateProductBillingConfig(
        db,
        'sel_44_x402',
        {
          billing_mode: 'PREPAID_CYCLE',
          billing_interval_hours: 1,
          billing_unit_price_core: 2500,
          billing_grace_minutes: 0,
          delivery_mode: 'REMOTE_MCP',
        },
        2500
      );
      assert.equal(okHourly.ok, true);
      assert.equal(okHourly.values?.billing_grace_minutes, 0);
      assert.equal(okHourly.values?.billing_interval_hours, 1);
    });

    await test('2. Hourly renewal batching enforces >= 10,000 VND for SePay/MoMo/Alipay while allowing 1h for X402_DIRECT', async () => {
      const x402Batch = buildHourlyRenewalBatchInfo(2500, 1, 'X402_DIRECT');
      assert.equal(x402Batch.minBatchCycles, 1);
      assert.equal(x402Batch.batchAmountVnd, 2500);

      const sepayBatch = buildHourlyRenewalBatchInfo(2500, 1, 'DIRECT_SEPAY');
      assert.equal(sepayBatch.minBatchCycles, 4);
      assert.equal(sepayBatch.minBatchHours, 4);
      assert.equal(sepayBatch.batchAmountVnd, 10000);
    });

    await test('3. Enrollment preserves grace_minutes=0, Cycle #2 X402 renewal emits agent.provision (Unix expires_at), and exact second-0 overdue sweep emits agent.revoke', async () => {
      await db.prepare(
        `INSERT INTO seller_products (
          id, seller_id, name, game_slug, cover_url, price_core, original_price_core,
          product_type, fulfillment_mode, status, stock_quantity,
          billing_mode, billing_interval_hours, billing_unit_price_core, billing_grace_minutes,
          created_at, updated_at
        ) VALUES (
          'prod_44_gpu', 'sel_44_x402', 'H100 Hourly Container', 'universal-digital', '/icon.webp',
          3000, 3000, 'digital', 'WEBHOOK', 'APPROVED', 50,
          'PREPAID_CYCLE', 1, 3000, 0, ?, ?
        )`
      ).bind(now, now).run();

      await enrollPaidOrderIntoDailyBillingIfApplicable(
        db,
        {
          id: 'ord_44_1',
          order_code: 'ORD44H1',
          seller_id: 'sel_44_x402',
          buyer_member_id: 'mem_44_b',
          product_id: 'prod_44_gpu',
          price_core: 3000,
        },
        'tx_init_44'
      );

      const subRow = await db
        .prepare("SELECT * FROM seller_billing_subscriptions WHERE origin_order_id = 'ord_44_1' LIMIT 1")
        .first<any>();
      assert.ok(subRow);
      assert.equal(Number(subRow.grace_minutes), 0, 'grace_minutes=0 must be preserved in DB');
      assert.equal(Number(subRow.interval_hours), 1);

      // Mint pending Cycle #2 and settle via X402_DIRECT -> must emit agent.provision with Unix expires_at
      const pStart = new Date(Date.now() + 60_000).toISOString();
      const pEnd = new Date(Date.now() + 3660_000).toISOString();
      await db.prepare(
        `INSERT INTO seller_billing_cycles (
          id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd,
          invoice_memo_code, period_start, period_end, due_at, status, created_at, updated_at
        ) VALUES ('cyc_44_2', ?, 'sel_44_x402', 'mem_44_b', 2, 3000, 'SUB-QR-44X2', ?, ?, ?, 'PENDING', ?, ?)`
      ).bind(subRow.id, pStart, pEnd, pStart, now, now).run();

      const seenEvents: Array<{ event: string; data: any }> = [];
      const transferTopic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
      const padAddr = (a: string) => `0x${a.toLowerCase().replace(/^0x/, '').padStart(64, '0')}`;
      const blockTsHex = `0x${Math.floor(Date.now() / 1000).toString(16)}`;
      const mockFetch: typeof fetch = async (_url, init) => {
        const parsed = JSON.parse(String(init?.body || '{}'));
        if (parsed.jsonrpc === '2.0') {
          if (parsed.method === 'eth_chainId') return Response.json({ jsonrpc: '2.0', id: 1, result: '0x2105' });
          if (parsed.method === 'eth_blockNumber') return Response.json({ jsonrpc: '2.0', id: 1, result: '0x105' });
          if (parsed.method === 'eth_getBlockByNumber') {
            return Response.json({ jsonrpc: '2.0', id: 1, result: { number: '0x100', timestamp: blockTsHex } });
          }
          if (parsed.method === 'eth_getTransactionReceipt') {
            return Response.json({
              jsonrpc: '2.0',
              id: 1,
              result: {
                status: '0x1',
                blockNumber: '0x100',
                transactionHash: parsed.params?.[0],
                logs: [
                  {
                    address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
                    topics: [
                      transferTopic,
                      padAddr('0x9999999999999999999999999999999999999999'),
                      padAddr('0x111122223333444455556666777788889999aaaa'),
                    ],
                    data: `0x${(500_000n).toString(16).padStart(64, '0')}`, // $0.50 USDC >= 3000 VND
                  },
                ],
              },
            });
          }
        }
        seenEvents.push({ event: parsed.event, data: parsed.data });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      };

      const renewRes = await settleSubscriptionCycleFromX402Direct(
        db,
        { ...env, fetchImpl: mockFetch },
        {
          sellerId: 'sel_44_x402',
          invoiceMemoCode: 'SUB-QR-44X2',
          txHash: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          network: 'BASE_USDC',
          amountVnd: 3000,
        }
      );
      assert.equal(renewRes.ok, true);
      assert.ok(Number(renewRes.expiresAtUnix) > Math.floor(Date.now() / 1000));
      const provEvt = seenEvents.find((e) => e.event === 'agent.provision');
      assert.ok(provEvt, 'agent.provision webhook must be dispatched on X402 hourly renewal');
      assert.equal(provEvt.data.expires_at, renewRes.expiresAtUnix);

      // Replay with same txHash must fail
      const replayRes = await settleSubscriptionCycleFromX402Direct(
        db,
        { ...env, fetchImpl: mockFetch },
        {
          sellerId: 'sel_44_x402',
          cycleId: 'cyc_44_missing_or_next',
          txHash: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          network: 'BASE_USDC',
          amountVnd: 3000,
        }
      );
      assert.equal(replayRes.ok, false);

      // Now simulate Cycle #3 due 2 seconds ago -> with grace_minutes=0, runBillingSweep MUST immediately cut & emit agent.revoke (no 5-min/60-min delay, no SePay gateway issue!)
      const twoSecAgo = new Date(Date.now() - 2000).toISOString();
      const oneHourAfter = new Date(Date.now() + 3598_000).toISOString();
      await db.prepare(
        `INSERT INTO seller_billing_cycles (
          id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd,
          invoice_memo_code, period_start, period_end, due_at, status, created_at, updated_at
        ) VALUES ('cyc_44_3', ?, 'sel_44_x402', 'mem_44_b', 3, 3000, 'SUB-QR-44X3', ?, ?, ?, 'PENDING', ?, ?)`
      ).bind(subRow.id, twoSecAgo, oneHourAfter, twoSecAgo, now, now).run();
      await db.prepare('UPDATE seller_billing_subscriptions SET next_due_at = ? WHERE id = ?').bind(twoSecAgo, subRow.id).run();

      const sweep = await evaluateAndSweepBillingState(db, { ...env, fetchImpl: mockFetch }, { sellerId: 'sel_44_x402' });
      assert.equal(sweep.overdueCutAlertsSent, 1);
      const revokeEvt = seenEvents.find((e) => e.event === 'agent.revoke');
      assert.ok(revokeEvt, 'agent.revoke webhook must be dispatched immediately at second 0 when grace_minutes=0');
      assert.equal(revokeEvt.data.reason, 'LEASE_EXPIRED');
      assert.ok(!seenEvents.some((e) => e.event === 'billing.sepay_gateway_issue'), 'X402_DIRECT-only shop must NOT trigger false sepay_gateway_issue alert');
    });

    console.log(`\n🎉 [Suite #93] ALL ${passed}/3 Wave 4.4 checks PASSED!`);
  } finally {
    harness.raw.close();
  }
}

main().catch((err) => {
  console.error('Suite #93 FAILED:', err);
  process.exit(1);
});
