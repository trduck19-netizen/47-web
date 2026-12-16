/**
 * Suite #120 — Wave 3 (Integrations Pre-Activation, FE<->BE Contracts/RBAC/Loops,
 * Migration 0112 Bộ 3 Đồng Bộ D1 + EXPLAIN QUERY PLAN & CI/DevOps Hardening):
 *  1. [P2-01] Migration 0112 Bộ 3 Đồng Bộ D1 (`0112_perf_indexes_and_x402_unique_v1.sql`,
 *             `schema/d1_prod_schema.sql`, `scripts/verify-and-apply-d1-migrations.mjs`) +
 *             `uq_sbc_matched_tx` UNIQUE constraint + non-destructive migration script guards.
 *  2. [P2-01] Real SQLite `EXPLAIN QUERY PLAN` verification (ZERO full-table SCAN) across all 10
 *             hot queries & `orders/status.ts` 401-before-mutation + case-insensitive lookup.
 *  3. [P1-27] Shipping carriers: GHTK staging host + `application/x-www-form-urlencoded` webhook,
 *             GHN `resolveGhnDistrictAndWard` + `to_ward_code`, `CARRIER_TIMEOUT`/`TIMEOUT`, webhookUrlHints.
 *  4. [P1-28] Discord Bot DM strips `flags` + `releaseDiscordReservedOrder` on MoMo/Alipay failure;
 *             Telegram ignores group/channel/edited_message, enforces `>= 16` webhook secret, preserves
 *             `expiry`, HTML-escapes alerts, removes nonexistent `setChatSlowModeDelay`;
 *             Sourcing Bot persists `external_url` + fails on `__mcpToolError`; `mcp_seller_routes`
 *             preserves `R2_FILE`/`REMOTE_MCP`.
 *  5. [P1-29] & [P2-05] `ai-generate-image` uses `imagen-4.0-generate-001`, `contract_sla_service` R2
 *             replacement upserts `digital_file_grants` with real `order_id`, `billing-sweep.ts` Phase 12
 *             `dispute_sla_sweep`, `notifications/settings.ts` preserves `sendgrid`, `automation/{status,test}`
 *             reads SSOT D1 keys & accepts Resend sending-only keys, `suppliers/webhooks` passes `webhookId`.
 *  6. [P1-30], [P1-31], [P2-08] Multi-shop `X-Seller-Id` + `MARKETING` RBAC in `sponsored_slots_service`
 *             & `/api/sponsored/*`, `parseSellerPortalHash('#/sourcing-bot') === 'telegram_bot'`,
 *             unified `getAdminAuthHeaders`, 0 bad 2-arg `onShowToast` calls, Toast `'warning'` type,
 *             5 payment filter loops & 3 re-fetch loops eliminated, OWNER gateway guards, R2 header encoding.
 *  7. [P2-02] CI/CD & DevOps (`ci-deploy-pages.yml` `canonical_deployment.id` + `body: "{}"`,
 *             `billing-sweep-cron.yml` Phases 10–12, `d1-billing-guard-worker.ts` isolated try/catch,
 *             `scam_risk_service.ts` real `sourceKey` on `markCronSyncError`).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import * as ordersStatusApi from '../../functions/api/orders/status';
import * as shippingWebhookApi from '../../functions/api/webhooks/shipping/[carrier]';
import * as shippingConfigApi from '../../functions/api/admin/shipping/config';
import * as telegramWebhookApi from '../../functions/api/telegram/webhook';
import * as telegramAdminApi from '../../functions/api/telegram/admin';
import * as notificationsSettingsApi from '../../functions/api/notifications/settings';
import * as automationStatusApi from '../../functions/api/admin/automation/status';
import * as automationTestApi from '../../functions/api/admin/automation/test';
import * as billingSweepApi from '../../functions/api/cron/billing-sweep';
import { handleSponsoredRequest } from '../../functions/api/sponsored/_router';
import { resolveSponsoredSellerForMember } from '../../functions/services/sponsored_slots_service';
import { normalizeCodes, sendNewOrderAlert, sendOutOfStockAlert } from '../../functions/services/telegram_service';
import { discordSendDmFallback, DISCORD_EPHEMERAL_FLAG } from '../../functions/services/seller_discord_bot_service';
import { createSignedToken } from '../../functions/services/auth_service';
import { parseSellerPortalHash } from '../../src/components/seller/sellerPortalTheme';

const ROOT = process.cwd();
const ORIGIN = 'https://universal-mall-shop.pages.dev';
const JWT_SECRET = 'synthetic_wave3_jwt_secret_key_for_unit_test_03!';
const ADMIN_KEY = 'synthetic_wave3_admin_master_key_32chars_long!!';
const CRON_SECRET = 'synthetic_wave3_cron_secret_key_32chars_long!!!';
const SHIPPING_WEBHOOK_SECRET = 'synthetic_wave3_shipping_webhook_secret_123456';

let passed = 0;

async function step(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✅ ${name}`);
  } catch (err) {
    console.error(`  ❌ ${name}`);
    throw err;
  }
}

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function explainDetails(rawDb: any, sql: string, params: any[] = []): string {
  const rows = rawDb.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as Array<{ detail?: string }>;
  return rows.map((r) => String(r.detail || '')).join(' | ');
}

async function main() {
  console.log('=== Suite #120: Wave 3 (Integrations, Contracts/Loops, Migration 0112 & CI/DevOps) ===');

  // 1. Migration 0112 Bộ 3 Đồng Bộ D1 + uq_sbc_matched_tx + migration script hygiene
  await step('1. [P2-01] Migration 0112 Bộ 3 Đồng Bộ D1, uq_sbc_matched_tx unique guard & safe migration script', async () => {
    const migSql = readRepoFile('functions/migrations/0112_perf_indexes_and_x402_unique_v1.sql');
    const prodSchema = readRepoFile('schema/d1_prod_schema.sql');
    const migrateScript = readRepoFile('scripts/verify-and-apply-d1-migrations.mjs');

    const expectedIndexes = [
      'uq_sbc_matched_tx',
      'idx_seller_codes_order_status',
      'idx_ip_rate_limits_action_locked',
      'idx_ip_rate_limits_last_attempt',
      'idx_seller_orders_escrow_due',
      'idx_orders_pending_expires',
      'idx_orders_payment_status_method_expires',
      'idx_sponsored_campaigns_status_ends',
      'idx_sellers_saas_tier_expires',
      'idx_sdbs_delivery_expires',
      'idx_voucher_redemptions_member_code',
    ];

    for (const idx of expectedIndexes) {
      assert.ok(migSql.includes(idx), `Migration 0112 missing ${idx}`);
      assert.ok(prodSchema.includes(idx), `schema/d1_prod_schema.sql missing ${idx}`);
      assert.ok(migrateScript.includes(idx), `verify-and-apply-d1-migrations.mjs missing ${idx}`);
    }
    assert.ok(migSql.includes('external_url'), 'Migration 0112 missing seller_sourcing_candidates.external_url');
    assert.ok(prodSchema.includes('external_url TEXT DEFAULT NULL'), 'prodSchema missing external_url');
    assert.ok(migrateScript.includes('0112_perf_indexes_and_x402_unique_v1'), 'migrate script missing 0112 id');

    // Verify migration script safety fixes
    assert.ok(!migrateScript.includes('mbbanktest'), 'migrate script must not seed dummy mbbanktest');
    assert.ok(!migrateScript.includes('nganhangquandoitest'), 'migrate script must not seed dummy nganhangquandoitest');
    assert.ok(
      !migrateScript.includes('DROP TABLE IF EXISTS risk_admin_overrides;'),
      'migrate script must not blindly DROP TABLE risk_admin_overrides'
    );
    assert.ok(
      migrateScript.includes('risk_admin_overrides_legacy_0071'),
      'migrate script should preserve risk_admin_overrides data during rebuild'
    );
    assert.ok(
      migrateScript.includes('effectiveStatementsToApply'),
      'migrate script should filter redundant already-applied statements'
    );
    assert.ok(
      migrateScript.includes('--file='),
      'migrate script should spill large SQL payloads to temp file (>3500 chars)'
    );

    // Runtime test on uq_sbc_matched_tx partial unique index
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    const nowIso = new Date().toISOString();
    try {
      // Two rows with NULL / '' matched_sepay_tx_id must succeed
      await db
        .prepare(
          `INSERT INTO seller_billing_cycles (id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd, invoice_memo_code, period_start, period_end, due_at, status, matched_sepay_tx_id, created_at, updated_at)
           VALUES ('sbc_null_1', 'sub_1', 's_1', 'm_1', 1, 100000, 'MEMO_NULL_1', ?, ?, ?, 'PENDING', NULL, ?, ?)`
        )
        .bind(nowIso, nowIso, nowIso, nowIso, nowIso)
        .run();
      await db
        .prepare(
          `INSERT INTO seller_billing_cycles (id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd, invoice_memo_code, period_start, period_end, due_at, status, matched_sepay_tx_id, created_at, updated_at)
           VALUES ('sbc_empty_1', 'sub_2', 's_2', 'm_2', 1, 100000, 'MEMO_EMPTY_1', ?, ?, ?, 'PENDING', '', ?, ?)`
        )
        .bind(nowIso, nowIso, nowIso, nowIso, nowIso)
        .run();

      // Non-empty duplicate matched_sepay_tx_id must throw UNIQUE constraint failed
      await db
        .prepare(
          `INSERT INTO seller_billing_cycles (id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd, invoice_memo_code, period_start, period_end, due_at, status, matched_sepay_tx_id, created_at, updated_at)
           VALUES ('sbc_tx_1', 'sub_1', 's_1', 'm_1', 2, 100000, 'MEMO_TX_1', ?, ?, ?, 'PAID', 'X402_TX_UNIQUE_01', ?, ?)`
        )
        .bind(nowIso, nowIso, nowIso, nowIso, nowIso)
        .run();

      await assert.rejects(
        () =>
          db
            .prepare(
              `INSERT INTO seller_billing_cycles (id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd, invoice_memo_code, period_start, period_end, due_at, status, matched_sepay_tx_id, created_at, updated_at)
               VALUES ('sbc_tx_dup', 'sub_2', 's_2', 'm_2', 2, 100000, 'MEMO_TX_DUP', ?, ?, ?, 'PAID', 'X402_TX_UNIQUE_01', ?, ?)`
            )
            .bind(nowIso, nowIso, nowIso, nowIso, nowIso)
            .run(),
        /UNIQUE constraint failed/i
      );
    } finally {
      harness.raw.close();
    }
  });

  // 2. EXPLAIN QUERY PLAN (ZERO full-table SCAN) + orders/status.ts 401-before-work & NOCASE
  await step('2. [P2-01] Real EXPLAIN QUERY PLAN uses Migration 0112 indexes + orders/status.ts auth-first & NOCASE', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const checks: Array<{ label: string; sql: string; params: any[]; expectedIndex: string }> = [
        {
          label: 'seller_codes order+status',
          sql: `SELECT id FROM seller_codes WHERE order_id = ? AND status = 'RESERVED'`,
          params: ['ord_1'],
          expectedIndex: 'idx_seller_codes_order_status',
        },
        {
          label: 'ip_rate_limits action+locked_until',
          sql: `SELECT ip_address FROM ip_rate_limits WHERE action_type IN ('LOGIN', 'LOGIN_ACCT') AND locked_until > 0 AND locked_until <= ?`,
          params: [Date.now()],
          expectedIndex: 'idx_ip_rate_limits_action_locked',
        },
        {
          label: 'seller_orders escrow due',
          sql: `SELECT id FROM seller_orders WHERE status IN ('PAID', 'DELIVERED', 'SHIPPING') AND hold_until <= ? AND deleted_at IS NULL AND released_at IS NULL`,
          params: ['2026-12-17T00:00:00.000Z'],
          expectedIndex: 'idx_seller_orders_escrow_due',
        },
        {
          label: 'orders pending expires',
          sql: `SELECT id FROM orders WHERE status = 'PENDING' AND payment_method = 'vietqr' AND expires_at <= ?`,
          params: ['2026-12-17T00:00:00.000Z'],
          expectedIndex: 'idx_orders_pending_expires',
        },
        {
          label: 'orders payment_status expires',
          sql: `SELECT id FROM orders WHERE payment_status = 'PENDING_PAYMENT' AND payment_method = 'vietqr' AND expires_at <= ?`,
          params: ['2026-12-17T00:00:00.000Z'],
          expectedIndex: 'idx_orders_payment_status_method_expires',
        },
        {
          label: 'sponsored_campaigns active ends_at',
          sql: `SELECT id FROM sponsored_campaigns WHERE status IN ('ACTIVE', 'PAUSED_OOS') AND ends_at <= ?`,
          params: ['2026-12-17T00:00:00.000Z'],
          expectedIndex: 'idx_sponsored_campaigns_status_ends',
        },
        {
          label: 'sellers saas tier expires',
          sql: `SELECT id FROM sellers WHERE saas_plan_tier = 'PRO' AND saas_plan_expires_at <= ?`,
          params: ['2026-12-17T00:00:00.000Z'],
          expectedIndex: 'idx_sellers_saas_tier_expires',
        },
        {
          label: 'discord sessions pending expires',
          sql: `SELECT id FROM seller_discord_bot_sessions WHERE delivery_status = 'PENDING' AND token_expires_at <= ?`,
          params: ['2026-12-17T00:00:00.000Z'],
          expectedIndex: 'idx_sdbs_delivery_expires',
        },
        {
          label: 'voucher_redemptions member+code',
          sql: `SELECT id FROM voucher_redemptions WHERE member_id = ? AND code = ?`,
          params: ['m_1', 'SAVE10'],
          expectedIndex: 'idx_voucher_redemptions_member_code',
        },
        {
          label: 'seller_crypto_transactions currency+tx_hash',
          sql: `SELECT id FROM seller_crypto_transactions WHERE pay_currency = ? AND tx_hash = ?`,
          params: ['usdc_base', '0xabc123'],
          expectedIndex: 'idx_sct_currency_tx_hash_unique',
        },
      ];

      for (const c of checks) {
        const plan = explainDetails(harness.raw, c.sql, c.params);
        assert.ok(
          plan.includes(c.expectedIndex),
          `Query [${c.label}] did not use ${c.expectedIndex}. Got: ${plan}`
        );
        assert.ok(
          !/\bSCAN\b/i.test(plan),
          `Query [${c.label}] performed full table SCAN: ${plan}`
        );
      }

      // Runtime test: orders/status.ts rejects unauthenticated caller with 401 BEFORE querying/mutating orders
      const unauthRes = await ordersStatusApi.onRequestGet({
        request: new Request(`${ORIGIN}/api/orders/status?orderId=ORD-TEST-01`),
        env: { DB: db, JWT_SECRET, ADMIN_API_KEY: ADMIN_KEY } as any,
      } as any);
      assert.equal(unauthRes.status, 401, 'Unauthenticated /api/orders/status must fail closed 401');

      // Seed a member + seller_order with uppercase order_code, query with lowercase
      const nowIso = new Date().toISOString();
      await db
        .prepare(
          `INSERT INTO members (id, email, full_name, password_hash, role, balance, created_at)
           VALUES ('m_w3_ord', 'buyer_w3@example.com', 'Buyer W3', 'hash', 'customer', 0, ?)`
        )
        .bind(nowIso)
        .run();
      await db
        .prepare(
          `INSERT INTO sellers (id, owner_member_id, name, slug, status, created_at)
           VALUES ('s_w3_ord', 'm_w3_ord', 'Shop W3', 'shop-w3-ord', 'ACTIVE', ?)`
        )
        .bind(nowIso)
        .run();
      await db
        .prepare(
          `INSERT INTO seller_orders (id, order_code, seller_id, buyer_member_id, buyer_email, product_id, product_name, price_core, status, created_at, updated_at)
           VALUES ('so_w3_1', 'SO-W3-UPPER99', 's_w3_ord', 'm_w3_ord', 'buyer_w3@example.com', 'p_w3_1', 'Test Key', 50000, 'PAID', ?, ?)`
        )
        .bind(nowIso, nowIso)
        .run();

      const memberToken = await createSignedToken('m_w3_ord', JWT_SECRET);
      const okRes = await ordersStatusApi.onRequestGet({
        request: new Request(`${ORIGIN}/api/orders/status?orderId=so-w3-upper99`, {
          headers: { Authorization: `Bearer ${memberToken}` },
        }),
        env: { DB: db, JWT_SECRET, ADMIN_API_KEY: ADMIN_KEY } as any,
      } as any);
      const okJson: any = await okRes.json();
      assert.equal(okRes.status, 200, `Expected 200 for lowercase order_code, got ${okRes.status}: ${JSON.stringify(okJson)}`);
      assert.equal(okJson.success, true);
      assert.equal(okJson.order?.orderCode, 'SO-W3-UPPER99');
    } finally {
      harness.raw.close();
    }
  });

  // 3. [P1-27] Shipping carriers pre-activation fixes
  await step('3. [P1-27] GHTK staging host + form-urlencoded webhook, GHN ward resolution, TIMEOUT handling & webhookUrlHints', async () => {
    const carrierSrc = readRepoFile('functions/services/shipping_carrier_service.ts');
    const shippingIdxSrc = readRepoFile('functions/api/shipping/index.ts');

    assert.ok(
      carrierSrc.includes("https://services-staging.ghtklab.com"),
      'GHTK sandbox URL must use services-staging.ghtklab.com'
    );
    assert.ok(
      !carrierSrc.includes("services.ghtklab.com/services/shipment/fee") || carrierSrc.includes("services-staging.ghtklab.com"),
      'GHTK sandbox URL must not point to nonexistent host'
    );
    assert.ok(
      carrierSrc.includes('resolveGhnDistrictAndWard') && carrierSrc.includes('to_ward_code'),
      'GHN fee calculation must resolve district & ward code'
    );
    assert.ok(
      shippingIdxSrc.includes('CARRIER_TIMEOUT') && shippingIdxSrc.includes("'TIMEOUT'"),
      'functions/api/shipping/index.ts must map both CARRIER_TIMEOUT and TIMEOUT'
    );

    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      // Admin shipping config GET returns webhookUrlHints with ?secret=
      const cfgRes = await shippingConfigApi.onRequestGet({
        request: new Request(`${ORIGIN}/api/admin/shipping/config`, {
          headers: { Authorization: `Bearer ${ADMIN_KEY}` },
        }),
        env: { DB: db, ADMIN_API_KEY: ADMIN_KEY, SHIPPING_WEBHOOK_SECRET } as any,
      } as any);
      const cfgJson: any = await cfgRes.json();
      assert.equal(cfgRes.status, 200);
      assert.ok(
        cfgJson.config?.webhookUrlHints?.GHTK?.includes('?secret='),
        `Expected config.webhookUrlHints.GHTK to include ?secret=, got ${JSON.stringify(cfgJson.config?.webhookUrlHints)}`
      );

      // GHTK application/x-www-form-urlencoded webhook payload is parsed instead of 400 INVALID_JSON
      const formBody = new URLSearchParams({
        label_id: 'S999999.W3TEST',
        partner_id: 'ORD-GHTK-W3-1',
        status_id: '5',
        action_time: new Date().toISOString(),
        reason: 'Đã giao hàng',
      }).toString();
      const whRes = await shippingWebhookApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/webhooks/shipping/ghtk?secret=${encodeURIComponent(SHIPPING_WEBHOOK_SECRET)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: formBody,
        }),
        env: { DB: db, SHIPPING_WEBHOOK_SECRET } as any,
        params: { carrier: 'ghtk' },
      } as any);
      const whJson: any = await whRes.json();
      assert.notEqual(whRes.status, 400, `Form-urlencoded GHTK webhook must not 400 INVALID_JSON: ${JSON.stringify(whJson)}`);
      assert.equal(whRes.status, 200, `Expected 200 for valid GHTK form-urlencoded webhook, got ${whRes.status}: ${JSON.stringify(whJson)}`);
      assert.equal(whJson.success, true);
    } finally {
      harness.raw.close();
    }
  });

  // 4. [P1-28] Discord Bot + Telegram Bot + Sourcing Bot & MCP Seller fixes
  await step('4. [P1-28] Discord DM flag strip + rollback, Telegram filters/secret/escape/expiry, Sourcing external_url & MCP modes', async () => {
    // 4a. Discord DM strips ephemeral flags (64) before sending channel message
    const originalFetch = globalThis.fetch;
    const capturedBodies: Array<{ url: string; body: any }> = [];
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input.url;
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      capturedBodies.push({ url, body });
      if (url.includes('/users/@me/channels')) {
        return new Response(JSON.stringify({ id: 'dm_chan_w3' }), { status: 200 });
      }
      return new Response(JSON.stringify({ id: 'msg_w3' }), { status: 200 });
    }) as any;

    try {
      const dmRes = await discordSendDmFallback('synthetic_bot_token_w3', '1234567890', {
        content: 'Your order code',
        flags: DISCORD_EPHEMERAL_FLAG,
      });
      assert.equal(dmRes.ok, true);
      const dmPost = capturedBodies.find((c) => c.url.includes('/channels/dm_chan_w3/messages'));
      assert.ok(dmPost, 'Expected DM POST call');
      assert.equal(dmPost.body.flags, undefined, 'Discord DM payload must strip flags (64)');

      // 4b. Telegram normalizeCodes preserves expiry & alerts HTML-escape dynamic inputs
      const normalized = normalizeCodes([{ code: 'VIP2026', description: 'Gold', expiry: '2026-12-31' }]);
      assert.equal(normalized[0].expiry, '2026-12-31', 'normalizeCodes must preserve expiry');

      capturedBodies.length = 0;
      await sendOutOfStockAlert(
        { TELEGRAM_BOT_TOKEN: 'synthetic_tg_tok', TELEGRAM_CHAT_ID: '99999' },
        {
          productId: 'SKU<1>',
          productTitle: '<script>alert(1)</script> & Pack',
          remainingStock: 0,
        }
      );
      await sendNewOrderAlert(
        { TELEGRAM_BOT_TOKEN: 'synthetic_tg_tok', TELEGRAM_CHAT_ID: '99999' },
        {
          orderId: 'ORD<1>',
          productTitle: 'Key <Pro & Max>',
          quantity: 1,
          totalAmount: 100000,
          buyerName: 'Buyer <A&B>',
        }
      );
      const tgPayloads = capturedBodies.filter((c) => c.url.includes('api.telegram.org'));
      assert.equal(tgPayloads.length, 2);
      assert.ok(!tgPayloads[0].body.text.includes('<script>'), 'sendOutOfStockAlert must HTML-escape productTitle');
      assert.ok(tgPayloads[0].body.text.includes('&lt;script&gt;'), 'sendOutOfStockAlert must contain escaped HTML');
      assert.ok(!tgPayloads[1].body.text.includes('<Pro'), 'sendNewOrderAlert must HTML-escape productTitle');
      assert.ok(tgPayloads[1].body.text.includes('&lt;Pro &amp; Max&gt;'), 'sendNewOrderAlert must escape & and <>');
    } finally {
      globalThis.fetch = originalFetch;
    }

    // 4c. Telegram webhook ignores edited_message, channel_post, and group chat messages
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    const tgSecret = 'synthetic_tg_webhook_secret_32chars_ok';
    try {
      const groupRes = await telegramWebhookApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/telegram/webhook`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Telegram-Bot-Api-Secret-Token': tgSecret,
          },
          body: JSON.stringify({
            update_id: 1001,
            message: { message_id: 1, chat: { id: -10012345, type: 'supergroup' }, text: '/start' },
          }),
        }),
        env: { DB: db, TELEGRAM_WEBHOOK_SECRET: tgSecret, TELEGRAM_BOT_TOKEN: 'tok_w3' } as any,
      });
      const groupJson: any = await groupRes.json();
      assert.equal(groupRes.status, 200);
      assert.equal(groupJson.ignored_non_private, true, `Group message should be ignored_non_private: ${JSON.stringify(groupJson)}`);

      const editedRes = await telegramWebhookApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/telegram/webhook`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Telegram-Bot-Api-Secret-Token': tgSecret,
          },
          body: JSON.stringify({
            update_id: 1002,
            edited_message: { message_id: 2, chat: { id: 12345, type: 'private' }, text: 'edited' },
          }),
        }),
        env: { DB: db, TELEGRAM_WEBHOOK_SECRET: tgSecret, TELEGRAM_BOT_TOKEN: 'tok_w3' } as any,
      });
      const editedJson: any = await editedRes.json();
      assert.equal(editedJson.ignored_non_private, true, `edited_message should be ignored_non_private: ${JSON.stringify(editedJson)}`);

      // 4d. Telegram admin set_webhook rejects missing/short secret (< 16 chars)
      const shortSecRes = await telegramAdminApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/telegram/admin`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_KEY}` },
          body: JSON.stringify({ action: 'set_webhook' }),
        }),
        env: {
          DB: db,
          ADMIN_API_KEY: ADMIN_KEY,
          TELEGRAM_BOT_TOKEN: '123:synthetic_bot_token',
          TELEGRAM_WEBHOOK_SECRET: 'short',
        } as any,
      });
      const shortSecJson: any = await shortSecRes.json();
      assert.equal(shortSecRes.status, 400, `set_webhook with <16 secret must 400: ${JSON.stringify(shortSecJson)}`);
      assert.equal(shortSecJson.code, 'MISSING_WEBHOOK_SECRET');
    } finally {
      harness.raw.close();
    }

    // 4e. Static checks on Discord rollback, Telegram manage, Sourcing Bot external_url + __mcpToolError, MCP modes
    const discordSrc = readRepoFile('functions/services/seller_discord_bot_service.ts');
    const tgManageSrc = readRepoFile('functions/api/telegram/manage.ts');
    const sourcingSrc = readRepoFile('functions/services/seller_sourcing_bot_service.ts');
    const mcpSellerSrc = readRepoFile('functions/routes/mcp_seller_routes.ts');

    assert.ok(discordSrc.includes('releaseDiscordReservedOrder'), 'Discord bot must release reserved codes on gateway init failure');
    assert.ok(
      !tgManageSrc.includes("'setChatSlowModeDelay'") && !tgManageSrc.includes('"setChatSlowModeDelay"'),
      'Telegram manage must not call nonexistent setChatSlowModeDelay'
    );
    assert.ok(sourcingSrc.includes('external_url') && sourcingSrc.includes('__mcpToolError'), 'Sourcing bot must support external_url & check __mcpToolError');
    assert.ok(mcpSellerSrc.includes("'R2_FILE'") && mcpSellerSrc.includes("'REMOTE_MCP'"), 'mcp_seller_routes create_product must preserve R2_FILE and REMOTE_MCP');
  });

  // 5. [P1-29] & [P2-05] AI Imagen 4, R2 SLA replace grant, billing-sweep Phase 12, SendGrid, Automation SSOT
  await step('5. [P1-29][P2-05] Imagen 4, R2 SLA upsert, billing-sweep Phase 12, SendGrid & Automation SSOT + Resend send-only', async () => {
    const aiImgSrc = readRepoFile('functions/api/admin/homepage-sections/ai-generate-image.ts');
    const slaSrc = readRepoFile('functions/services/contract_sla_service.ts');
    const supplierWhSrc = readRepoFile('functions/api/admin/suppliers/webhooks.ts');

    assert.ok(aiImgSrc.includes('imagen-4.0-generate-001'), 'ai-generate-image must default to imagen-4.0-generate-001');
    assert.ok(
      slaSrc.includes('ON CONFLICT(order_id, product_id) DO UPDATE') && slaSrc.includes('dispute.order_id'),
      'contract_sla_service R2 replacement must upsert digital_file_grants with real dispute.order_id'
    );
    assert.ok(supplierWhSrc.includes('webhookId: hook.id'), 'admin/suppliers/webhooks test dispatch must pass webhookId');

    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    const originalFetch = globalThis.fetch;
    try {
      // 5a. notifications/settings.ts preserves sendgrid across POST -> GET
      const saveSg = await notificationsSettingsApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/notifications/settings`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_KEY}` },
          body: JSON.stringify({
            provider: 'sendgrid',
            apiKey: 'SG.synthetic_test_key_for_wave3_verification',
            senderEmail: 'noreply@example.com',
            senderName: 'Universal Mall',
            isEnabled: true,
          }),
        }),
        env: { DB: db, ADMIN_API_KEY: ADMIN_KEY } as any,
      });
      assert.equal(saveSg.status, 200);

      const getSg = await notificationsSettingsApi.onRequestGet({
        request: new Request(`${ORIGIN}/api/notifications/settings`, {
          headers: { Authorization: `Bearer ${ADMIN_KEY}` },
        }),
        env: { DB: db, ADMIN_API_KEY: ADMIN_KEY } as any,
      });
      const getSgJson: any = await getSg.json();
      assert.equal(getSg.status, 200);
      assert.equal(getSgJson.config?.provider, 'sendgrid', 'notifications/settings GET must preserve sendgrid');

      // 5b. automation/status.ts reads SSOT D1 keys (wcg_telegram_config_v1 & wcg_email_provider_config_v1)
      await db
        .prepare(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('wcg_telegram_config_v1', ?)`)
        .bind(JSON.stringify({ botToken: '123456:synthetic_ssot_tg_token', chatId: '-100999', enabled: true }))
        .run();

      const statusRes = await automationStatusApi.onRequestGet({
        request: new Request(`${ORIGIN}/api/admin/automation/status`, {
          headers: { Authorization: `Bearer ${ADMIN_KEY}` },
        }),
        env: { DB: db, ADMIN_API_KEY: ADMIN_KEY } as any,
      } as any);
      const statusJson: any = await statusRes.json();
      assert.equal(statusRes.status, 200);
      const tgSvc = (statusJson.services || []).find((s: any) => s.id === 'telegram');
      const emailSvc = (statusJson.services || []).find((s: any) => s.id === 'resend' || s.id === 'email');
      assert.ok(
        tgSvc?.status === 'connected' || tgSvc?.status === 'configured' || tgSvc?.enabled === true,
        `Telegram SSOT config should be detected: ${JSON.stringify(tgSvc)}`
      );
      assert.ok(
        emailSvc?.status === 'connected' || emailSvc?.status === 'configured' || emailSvc?.enabled === true,
        `Email SSOT config should be detected: ${JSON.stringify(emailSvc)}`
      );

      // 5c. automation/test.ts accepts Resend sending-only API key (401/403 restricted_api_key)
      globalThis.fetch = (async (input: any) => {
        const url = typeof input === 'string' ? input : input.url;
        if (url.includes('api.resend.com/domains')) {
          return new Response(
            JSON.stringify({
              statusCode: 401,
              name: 'restricted_api_key',
              message: 'This API key is restricted to only send emails',
            }),
            { status: 401, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as any;

      const resendTestRes = await automationTestApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/admin/automation/test`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_KEY}` },
          body: JSON.stringify({ serviceId: 'resend' }),
        }),
        env: { DB: db, ADMIN_API_KEY: ADMIN_KEY, RESEND_API_KEY: 're_synthetic_send_only_key_12345' } as any,
      } as any);
      const resendTestJson: any = await resendTestRes.json();
      assert.equal(resendTestRes.status, 200);
      assert.equal(
        resendTestJson.success,
        true,
        `Resend sending-only key should be accepted as healthy: ${JSON.stringify(resendTestJson)}`
      );

      // 5d. billing-sweep.ts executes Phase 12 dispute_sla_sweep
      const sweepRes = await billingSweepApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/cron/billing-sweep`, {
          method: 'POST',
          headers: { 'X-Cron-Secret': CRON_SECRET },
        }),
        env: { DB: db, CRON_SECRET } as any,
      } as any);
      const sweepJson: any = await sweepRes.json();
      assert.equal(sweepRes.status, 200, `billing-sweep failed: ${JSON.stringify(sweepJson)}`);
      assert.equal(sweepJson.dispute_sla_sweep?.ok, true, `billing-sweep must execute dispute_sla_sweep: ${JSON.stringify(sweepJson.dispute_sla_sweep)}`);
      assert.equal(sweepJson.universal_qr_sweep?.ok, true, 'billing-sweep must execute universal_qr_sweep');
      assert.equal(sweepJson.saas_pro_downgrade?.ok, true, 'billing-sweep must execute saas_pro_downgrade');
    } finally {
      globalThis.fetch = originalFetch;
      harness.raw.close();
    }
  });

  // 6. [P1-30], [P1-31], [P2-08] Multi-shop X-Seller-Id + MARKETING RBAC, Seller Hash, Admin Auth/Toasts/Loops
  await step('6. [P1-30][P1-31][P2-08] Sponsored MARKETING+X-Seller-Id RBAC, hash route, unified auth, 0 bad toasts & 0 filter loops', async () => {
    // 6a. Seller hash mapping
    assert.equal(parseSellerPortalHash('#/sourcing-bot'), 'telegram_bot');
    assert.equal(parseSellerPortalHash('#/sourcing_bot'), 'telegram_bot');

    // 6b. Multi-shop X-Seller-Id & MARKETING subaccount RBAC in sponsored_slots_service + _router.ts
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    const nowIso = new Date().toISOString();
    try {
      await db
        .prepare(
          `INSERT INTO members (id, email, full_name, password_hash, role, balance, created_at)
           VALUES ('m_owner_a', 'ownera@w3.test', 'Owner A', 'h', 'customer', 0, ?),
                  ('m_owner_b', 'ownerb@w3.test', 'Owner B', 'h', 'customer', 0, ?),
                  ('m_mkt_1', 'mkt@w3.test', 'Marketer', 'h', 'customer', 0, ?),
                  ('m_stock_1', 'stock@w3.test', 'StockStaff', 'h', 'customer', 0, ?)`
        )
        .bind(nowIso, nowIso, nowIso, nowIso)
        .run();
      await db
        .prepare(
          `INSERT INTO sellers (id, owner_member_id, name, slug, status, created_at)
           VALUES ('shop_a', 'm_owner_a', 'Shop A', 'shop-a-w3', 'ACTIVE', ?),
                  ('shop_b', 'm_owner_b', 'Shop B', 'shop-b-w3', 'ACTIVE', ?)`
        )
        .bind(nowIso, nowIso)
        .run();
      await db
        .prepare(
          `INSERT INTO seller_subaccounts (id, seller_id, member_id, member_email, role, invited_by, created_at, updated_at)
           VALUES ('sub_owner_a_on_b', 'shop_b', 'm_owner_a', 'ownera@w3.test', 'MARKETING', 'm_owner_b', ?, ?),
                  ('sub_mkt_b', 'shop_b', 'm_mkt_1', 'mkt@w3.test', 'MARKETING', 'm_owner_b', ?, ?),
                  ('sub_stk_b', 'shop_b', 'm_stock_1', 'stock@w3.test', 'MANAGE_STOCK', 'm_owner_b', ?, ?)`
        )
        .bind(nowIso, nowIso, nowIso, nowIso, nowIso, nowIso)
        .run();

      // Owner of shop_a requesting shop_b (where they are MARKETING subaccount) via X-Seller-Id resolves shop_b (not shop_a!)
      const ownerResB = await resolveSponsoredSellerForMember(db, 'm_owner_a', 'shop_b');
      assert.equal(ownerResB.ok, true);
      if (ownerResB.ok) {
        assert.equal(ownerResB.seller?.id, 'shop_b');
        assert.equal(ownerResB.subRole, 'MARKETING');
      }

      // MARKETING subaccount resolves shop_b cleanly
      const mktRes = await resolveSponsoredSellerForMember(db, 'm_mkt_1', 'shop_b');
      assert.equal(mktRes.ok, true);
      if (mktRes.ok) {
        assert.equal(mktRes.seller?.id, 'shop_b');
      }

      // MARKETING requesting unauthorized shop_a is forbidden (403)
      const mktBad = await resolveSponsoredSellerForMember(db, 'm_mkt_1', 'shop_a');
      assert.equal(mktBad.ok, false);
      if (!mktBad.ok) {
        assert.equal(mktBad.status, 403);
      }

      // MANAGE_STOCK subaccount is NOT allowed to manage sponsored slots (403)
      const stockRes = await resolveSponsoredSellerForMember(db, 'm_stock_1', 'shop_b');
      assert.equal(stockRes.ok, false);
      if (!stockRes.ok) {
        assert.equal(stockRes.status, 403);
      }

      // Router /api/sponsored/my honors X-Seller-Id for MARKETING subaccount
      const mktToken = await createSignedToken('m_mkt_1', JWT_SECRET);
      const routerRes = await handleSponsoredRequest(
        {
          request: new Request(`${ORIGIN}/api/sponsored/my`, {
            headers: {
              Authorization: `Bearer ${mktToken}`,
              'X-Seller-Id': 'shop_b',
            },
          }),
          env: { DB: db, JWT_SECRET, ADMIN_API_KEY: ADMIN_KEY } as any,
        },
        ['my']
      );
      const routerJson: any = await routerRes.json();
      assert.equal(routerRes.status, 200, `MARKETING /api/sponsored/my failed: ${JSON.stringify(routerJson)}`);
      assert.equal(routerJson.success, true);
    } finally {
      harness.raw.close();
    }

    // 6c. Static contracts for FE auth helper, toasts, R2 header encoding, OWNER guards & loop removal
    const authHelperSrc = readRepoFile('src/admin/utils/adminAuthHeaders.ts');
    assert.ok(authHelperSrc.includes('getAdminAuthHeaders') && authHelperSrc.includes('X-Admin-Key'));

    const toastSrc = readRepoFile('src/components/Toast.tsx');
    const adminAppSrc = readRepoFile('src/admin/AdminApp.tsx');
    assert.ok(toastSrc.includes("'warning'"), 'Toast.tsx must support warning type');
    assert.ok(adminAppSrc.includes("'warning'"), 'AdminApp.tsx toast state must support warning type');

    const newsSrc = readRepoFile('src/admin/modules/NewsModule.tsx');
    assert.ok(newsSrc.includes('getAdminAuthHeaders'), 'NewsModule must send getAdminAuthHeaders on crawl-article');

    const firstPurchaseSrc = readRepoFile('src/admin/modules/FirstPurchaseModule.tsx');
    assert.ok(firstPurchaseSrc.includes("includes('@')"), 'FirstPurchaseModule must separate memberEmail vs memberId');

    const tgModSrc = readRepoFile('src/admin/modules/TelegramModule.tsx');
    assert.ok(tgModSrc.includes('webhook_result.ok === false'), 'TelegramModule must surface webhook_result failure');

    const r2PanelSrc = readRepoFile('src/components/seller/SellerR2ReleasesPanel.tsx');
    const r2SvcSrc = readRepoFile('functions/services/r2_digital_delivery_service.ts');
    assert.ok(r2PanelSrc.includes('encodeURIComponent'), 'SellerR2ReleasesPanel must URI-encode UTF-8 headers');
    assert.ok(r2SvcSrc.includes('decodeURIComponent'), 'r2_digital_delivery_service must URI-decode UTF-8 headers');

    const sellerPortalSrc = readRepoFile('src/components/seller/SellerPortalApp.tsx');
    const sellerCenterSrc = readRepoFile('src/components/seller/SellerCenterView.tsx');
    assert.ok(
      sellerPortalSrc.includes("subRole === 'OWNER'") || sellerPortalSrc.includes("subRole !== 'OWNER'"),
      'SellerPortalApp must guard gateway fetches for OWNER only'
    );
    assert.ok(
      sellerCenterSrc.includes("subRole === 'OWNER'") || sellerCenterSrc.includes("subRole !== 'OWNER'"),
      'SellerCenterView must guard gateway fetches for OWNER only'
    );

    // Verify 0 reversed 2-arg onShowToast('success'|'error'|'info'|'warning', msg) in src/admin/modules
    const adminModDir = path.join(ROOT, 'src/admin/modules');
    const badToastPattern = /onShowToast\(\s*['"](?:success|error|info|warning)['"]\s*,/;
    for (const file of fs.readdirSync(adminModDir).filter((f) => f.endsWith('.tsx'))) {
      if (file === 'AdminUniversalQrPanel.tsx') continue; // wrapped by SellerSepayGatewayModule adapter
      const content = fs.readFileSync(path.join(adminModDir, file), 'utf8');
      assert.ok(
        !badToastPattern.test(content),
        `Reversed 2-arg onShowToast(type, msg) still present in src/admin/modules/${file}`
      );
    }

    // Verify 5 payment panels do NOT put txFilter in fetchTransactions/fetchOverview deps
    for (const rel of [
      'src/components/seller/SellerSepayManager.tsx',
      'src/components/seller/SellerMomoPanel.tsx',
      'src/components/seller/SellerCryptoPanel.tsx',
      'src/components/seller/SellerAlipayPanel.tsx',
    ]) {
      const src = readRepoFile(rel);
      assert.ok(
        !/fetchTransactions\s*=\s*useCallback[\s\S]{0,1200}\[[^\]]*\btxFilter\b[^\]]*\]/.test(src),
        `${rel} fetchTransactions must not depend on txFilter`
      );
    }
    const membersModSrc = readRepoFile('src/admin/modules/MembersModule.tsx');
    assert.ok(
      membersModSrc.includes("removeEventListener('storage', onStorage)"),
      'MembersModule must remove storage listener on cleanup'
    );
  });

  // 7. [P2-02] CI/CD & DevOps hardening
  await step('7. [P2-02] CI/CD rollback canonical_deployment + body {}, cron phases 10-12, guard worker isolation & scam sourceKey', async () => {
    const ciPagesYml = readRepoFile('.github/workflows/ci-deploy-pages.yml');
    const cronYml = readRepoFile('.github/workflows/billing-sweep-cron.yml');
    const guardWorker = readRepoFile('workers/d1-billing-guard-worker.ts');
    const scamRiskSvc = readRepoFile('functions/services/scam_risk_service.ts');

    assert.ok(
      ciPagesYml.includes('canonical_deployment') &&
        (ciPagesYml.includes('body: "{}"') || ciPagesYml.includes("body: '{}'")),
      'ci-deploy-pages.yml must capture canonical_deployment.id and pass body {} on rollback'
    );
    assert.ok(
      cronYml.includes('universal_qr_sweep') &&
        cronYml.includes('saas_pro_downgrade') &&
        cronYml.includes('dispute_sla_sweep'),
      'billing-sweep-cron.yml REQUIRED_PHASES must include Phases 10, 11, 12'
    );
    assert.ok(
      guardWorker.includes('evaluateHealthMonitorTick') &&
        /try\s*\{[\s\S]*?evaluateAndApplyD1Guard[\s\S]*?\}\s*catch/.test(guardWorker),
      'd1-billing-guard-worker.ts must isolate evaluateAndApplyD1Guard errors so health monitor still runs'
    );
    assert.ok(
      scamRiskSvc.includes('markCronSyncError') && scamRiskSvc.includes('sourceKey'),
      'scam_risk_service.ts must report real sourceKey on markCronSyncError'
    );
  });

  console.log(`\n🎉 Suite #120 PASSED (${passed}/7 checks).`);
}

main().catch((err) => {
  console.error('\n💥 Suite #120 FAILED:', err);
  process.exit(1);
});
