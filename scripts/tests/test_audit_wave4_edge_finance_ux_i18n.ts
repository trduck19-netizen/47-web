/**
 * Suite #121 — Wave 4 (Edge Security/CORS/CSP/Cache/SSRF/HITL, Financial/Gateway P2,
 * Storefront UX/SEO 6-Lang/SW/Polling, i18n 6 Missing Keys & Light Mode/Top Layer/Escape):
 *  1. [P2-03] Edge Security: CORS headers, CSP youtube-nocookie & 6-lang Mini App, Edge cacheKey
 *             share params + HEAD no-cache, stale-chunk JSON.stringify, Buyer MCP single verify,
 *             POST /api/notifications/subscribe auth+ownership, sourcing-* blocked on all 3 key types,
 *             numeric IPv6 SSRF parser (uncompressed/NAT64/IPv4-mapped/6to4/Teredo), Sourcing 1MiB cap,
 *             HITL payload_digest binding against selection tampering.
 *  2. [P2-04] Financial & Gateway P2: depositSepayD1 member-exists barrier, completeQrOrderD1
 *             canonical order.id + fallback stock decrement, Setu product_instance_id & PayOS code==='00',
 *             SAASPRO exact 10-hex memo regex, adminSetBillingSubscriptionStatus billing_mode/current_period_end,
 *             withdraw.ts NaN/Infinity 400 guard, settleDirectGatewayOrders warranty_hours snapshot + IN_STOCK retry,
 *             escrow_service dispute refund clears delivered_code + revokes R2 + reverses ROAS,
 *             X402_DIRECT reuse HTTP 402 + headers, seller_sepay_service 0%-fee affiliate debt === 0.
 *  3. [P2-06] Storefront UX, SEO 6-Lang & Service Worker: SSR /tin-tuc/:slug & /zh|th|lo|ru/* subpages,
 *             LanguageSeoHead popstate/pine_route_changed + App.tsx dynamic path + /en/* preservation,
 *             public/sw.js offline 503 Response + push tag + //evil.com block + client.navigate,
 *             CartDrawerModal & PublicStoreView polling stops on terminal/401/403/404,
 *             ProductCheckoutModal finalGrandTotal VietQR + MoMo shipping validation,
 *             AuthModal & authService password >= 8 + Turnstile loading gate + localized messages,
 *             dataService cross-tab AUTH_LOGOUT on 401/403, dead #/account & /game/ links fixed,
 *             PublicStoreView unified formatStorePrice & z-[120] toast.
 *  4. [P2-07] & [P2-08] i18n, Top Layer & Light Mode: LanguageSelector t('header.language'),
 *             all 6 missing i18n keys resolved across 6 languages in packs/, UserProfileModal
 *             upgraded to AccessibleModalShell Top Layer + Light Mode contrast, 7 other Light Mode
 *             files upgraded with explicit Light/Dark classes, 5 Seller modals wired with useModalEscape.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { parseIpv6ToGroups, isPrivateIpv6, isSafeExternalUrl } from '../../functions/services/ssrf_service';
import { evaluateBuyerOrderHitlGate } from '../../functions/services/agent_hitl_service';
import { resolveUserAiEndpointPolicy } from '../../functions/services/user_ai_api_service';
import { depositSepayD1, completeQrOrderD1 } from '../../functions/services/d1_core_commerce_service';
import { adminSetBillingSubscriptionStatus } from '../../functions/services/billing_service';
import { resolveAdminDispute } from '../../functions/services/escrow_service';
import { resolveSeoEntityMetadata } from '../../functions/routes/seo_entity_resolvers';
import * as notifSubscribeApi from '../../functions/api/notifications/subscribe';
import * as sellerWithdrawApi from '../../functions/api/seller/finance/withdraw';
import { createSignedToken } from '../../functions/services/auth_service';
import { resolveSyncedUrlForLanguage } from '../../src/context/LanguageContext';
import { buildLanguageSeoUrls } from '../../src/components/seo/LanguageSeoHead';

const ROOT = process.cwd();
const ORIGIN = 'https://universal-mall-shop.pages.dev';
const JWT_SECRET = 'synthetic_wave4_jwt_secret_key_for_unit_test_04!';
const ADMIN_KEY = 'synthetic_wave4_admin_master_key_32chars_long!!';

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

function readRepo(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

async function main() {
  console.log('=== Suite #121: Wave 4 (Edge Security, Financial P2, Storefront UX/SEO/SW, i18n & Light Mode) ===');

  // 1. [P2-03] Numeric IPv6 SSRF + HITL payload_digest + Sourcing block + Notifications auth
  await step('1. [P2-03] Numeric IPv6 SSRF parser blocks uncompressed, NAT64, IPv4-mapped, 6to4 & Teredo', () => {
    assert.deepEqual(parseIpv6ToGroups('::1'), [0, 0, 0, 0, 0, 0, 0, 1]);
    assert.equal(isPrivateIpv6('0000:0000:0000:0000:0000:0000:0000:0001'), true, 'uncompressed loopback');
    assert.equal(isPrivateIpv6('0000:0000:0000:0000:0000:0000:0000:0000'), true, 'uncompressed unspecified');
    assert.equal(isPrivateIpv6('64:ff9b::127.0.0.1'), true, 'NAT64 loopback');
    assert.equal(isPrivateIpv6('64:ff9b::169.254.169.254'), true, 'NAT64 metadata IP');
    assert.equal(isPrivateIpv6('64:ff9b:1::10.0.0.1'), true, 'NAT64 local-use private');
    assert.equal(isPrivateIpv6('::ffff:127.0.0.1'), true, 'IPv4-mapped loopback');
    assert.equal(isPrivateIpv6('0:0:0:0:0:ffff:7f00:0001'), true, 'uncompressed IPv4-mapped loopback');
    assert.equal(isPrivateIpv6('2002:7f00:0001::1'), true, '6to4 embedded loopback');
    assert.equal(isPrivateIpv6('2002:a9fe:a9fe::1'), true, '6to4 embedded metadata');
    assert.equal(isPrivateIpv6('2001:0000:4136:e378::1'), true, 'Teredo prefix');
    assert.equal(isPrivateIpv6('fc00::1'), true, 'ULA fc00::/7');
    assert.equal(isPrivateIpv6('fe80::1'), true, 'link-local fe80::/10');
    assert.equal(isPrivateIpv6('2606:4700:4700::1111'), false, 'Cloudflare public IPv6 allowed');

    assert.equal(isSafeExternalUrl('http://[0000:0000:0000:0000:0000:0000:0000:0001]/secret'), false);
    assert.equal(isSafeExternalUrl('http://[64:ff9b::169.254.169.254]/latest/meta-data/'), false);
    assert.equal(isSafeExternalUrl('https://[2606:4700:4700::1111]/ok'), true);
  });

  await step('2. [P2-03] HITL bundle approval enforces canonical payload_digest & rejects selection tampering', async () => {
    const harness = createProdSchemaD1Harness();
    try {
      const db = harness.db as any;
      const nowIso = new Date().toISOString();
      const memberId = '__TEST_VERIFY__mem_hitl_w4';
      const keyRecord = {
        id: '__TEST_VERIFY__key_hitl_w4',
        key_prefix: 'wcg_ai_usr_w4',
        human_approval_threshold_core: 10000,
      };
      // Create a pending HITL approval for bundle [prod_a x1, prod_b x2]
      const gate1 = await evaluateBuyerOrderHitlGate({
        db,
        memberId,
        keyRecord,
        sellerId: '__TEST_VERIFY__seller_w4',
        sellerName: 'Wave4 Shop',
        productId: 'prod_a',
        productName: 'Bundle A+B',
        quantity: 3,
        totalCore: 50000,
        selections: [
          { product_id: 'prod_a', quantity: 1 },
          { product_id: 'prod_b', quantity: 2 },
        ],
        actionType: 'CREATE_BUNDLE_DIRECT_ORDER',
      });
      assert.equal(gate1.allowed, false);
      if (gate1.allowed) throw new Error('expected approval required');
      assert.equal(gate1.status, 'AWAITING_HUMAN_APPROVAL');
      assert.ok(gate1.approval_id);

      // Manually approve the HITL request in D1 (simulating user clicking Approve)
      harness.raw
        .prepare("UPDATE agent_action_approvals SET status = 'APPROVED', decided_at = ? WHERE id = ?")
        .run(nowIso, gate1.approval_id);

      // Tampering attempt: same totalCore & quantity=3, but swapped product_id (prod_evil x3)!
      const tampered = await evaluateBuyerOrderHitlGate({
        db,
        memberId,
        keyRecord,
        sellerId: '__TEST_VERIFY__seller_w4',
        sellerName: 'Wave4 Shop',
        productId: 'prod_a',
        productName: 'Bundle A+B',
        quantity: 3,
        totalCore: 50000,
        selections: [{ product_id: 'prod_evil', quantity: 3 }],
        approvalId: gate1.approval_id,
        actionType: 'CREATE_BUNDLE_DIRECT_ORDER',
      });
      assert.equal(tampered.allowed, false, 'Tampered bundle selections must NOT consume prior HITL approval');

      // Legitimate consumption with canonical same selections (in reversed order) succeeds!
      const validConsume = await evaluateBuyerOrderHitlGate({
        db,
        memberId,
        keyRecord,
        sellerId: '__TEST_VERIFY__seller_w4',
        sellerName: 'Wave4 Shop',
        productId: 'prod_a',
        productName: 'Bundle A+B',
        quantity: 3,
        totalCore: 50000,
        selections: [
          { product_id: 'prod_b', quantity: 2 },
          { product_id: 'prod_a', quantity: 1 },
        ],
        approvalId: gate1.approval_id,
        actionType: 'CREATE_BUNDLE_DIRECT_ORDER',
      });
      assert.equal(validConsume.allowed, true);
      if (!validConsume.allowed) throw new Error('expected allow');
      assert.equal(validConsume.approvedById, gate1.approval_id);
    } finally {
      harness.raw.close();
    }
  });

  await step('3. [P2-03] Notifications subscribe requires auth/ownership; sourcing-* blocked; Edge CORS/CSP/Cache/HEAD hardened', async () => {
    const harness = createProdSchemaD1Harness();
    try {
      const db = harness.db as any;
      const env = { DB: db, JWT_SECRET, ADMIN_MASTER_KEY: ADMIN_KEY };
      harness.raw
        .prepare(
          `INSERT INTO members (id, email, full_name, password_hash, role, status, balance, created_at)
           VALUES ('__TEST_VERIFY__mem_sub', 'owner@example.com', 'Owner', 'hash_w4', 'MEMBER', 'ACTIVE', 0, datetime('now'))`
        )
        .run();

      // Unauthenticated -> 401
      const unauthRes = await notifSubscribeApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/notifications/subscribe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'victim@example.com', subscriptionType: 'new_code' }),
        }),
        env,
      } as any);
      assert.equal(unauthRes.status, 401);

      // Authenticated member trying to overwrite another email -> 403
      const ownerToken = await createSignedToken('__TEST_VERIFY__mem_sub', JWT_SECRET);
      harness.raw
        .prepare("UPDATE members SET session_token = ? WHERE id = '__TEST_VERIFY__mem_sub'")
        .run(ownerToken);
      const crossRes = await notifSubscribeApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/notifications/subscribe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
          body: JSON.stringify({ email: 'other@example.com', subscriptionType: 'new_code' }),
        }),
        env,
      } as any);
      assert.equal(crossRes.status, 403);

      // Authenticated member subscribing own email -> 200 and no user_id leak
      const ownRes = await notifSubscribeApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/notifications/subscribe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
          body: JSON.stringify({ email: 'owner@example.com', subscriptionType: 'new_code', targetGame: 'all' }),
        }),
        env,
      } as any);
      assert.equal(ownRes.status, 200);
      const ownJson = (await ownRes.json()) as any;
      assert.equal(ownJson.success, true);
      assert.equal('user_id' in (ownJson.subscriber || {}), false, 'Must not leak user_id in response');

      // Sourcing endpoints blocked on GET & POST for user AI keys
      for (const p of ['/api/seller/sourcing-config', '/api/seller/sourcing-scan', '/api/seller/sourcing-candidates']) {
        assert.equal(resolveUserAiEndpointPolicy(p, 'GET').kind, 'FORBIDDEN');
        assert.equal(resolveUserAiEndpointPolicy(p, 'POST').kind, 'FORBIDDEN');
      }

      // Edge CORS, CSP, Cache, HEAD, Buyer MCP single verify & Sourcing 1MiB cap
      const workerSrc = readRepo('functions/_worker.ts');
      for (const hdr of ['X-File-Name', 'X-Release-Version', 'X-PAYMENT', 'X-Payment-Protocol', 'Mcp-Session-Id', 'X-SePay-Key']) {
        assert.ok(workerSrc.includes(hdr), `_worker.ts CORS must include ${hdr}`);
      }
      assert.ok(workerSrc.includes('verifiedUserAiAccess = aiAccess'), '_worker.ts caches verifiedUserAiAccess');
      assert.ok(workerSrc.includes("['pkg', 'package', 'product'"), '_worker.ts preserves share query params in Edge cacheKey');
      assert.ok(workerSrc.includes('safePathLiteral = JSON.stringify('), '_worker.ts escapes pathname via JSON.stringify in stale-chunk page');

      const headersTs = readRepo('functions/services/html_security_headers.ts');
      const pubHeaders = readRepo('public/_headers');
      assert.ok(headersTs.includes('https://www.youtube-nocookie.com'), 'CSP frame-src allows youtube-nocookie.com');
      assert.ok(pubHeaders.includes('https://www.youtube-nocookie.com'), 'public/_headers frame-src allows youtube-nocookie.com');
      assert.ok(headersTs.includes('zh|th|lo|ru'), 'isTelegramMiniAppStorePathname matches all 6 language prefixes');

      const agentProtoSrc = readRepo('functions/routes/agent_protocol_routes.ts');
      assert.ok(agentProtoSrc.includes("method !== 'HEAD'"), 'agent_protocol_routes skips cfCache.put on HEAD');

      const mcpBuyerSrc = readRepo('functions/routes/mcp_buyer_routes.ts');
      assert.ok(mcpBuyerSrc.includes('verifiedUserAiAccess'), 'mcp_buyer_routes reuses pre-verified AI access');

      const storeApiSrc = readRepo('functions/services/store_api_service.ts');
      assert.ok(
        storeApiSrc.includes('sourcing-config|sourcing-scan|sourcing-candidates') &&
          storeApiSrc.includes("pLower.startsWith('/api/seller/sourcing-config')"),
        'store_api_service blocks sourcing-* on wcg_sk/app_tok'
      );

      const sourcingSrc = readRepo('functions/services/seller_sourcing_bot_service.ts');
      assert.ok(sourcingSrc.includes('1024 * 1024'), 'seller_sourcing_bot_service caps upstream JSON body at 1 MiB');
    } finally {
      harness.raw.close();
    }
  });

  // 2. [P2-04] Financial & Gateway P2
  await step('4. [P2-04] depositSepayD1 rejects missing member; completeQrOrderD1 canonical order.id + fallback stock decrement', async () => {
    const harness = createProdSchemaD1Harness();
    try {
      const db = harness.db as any;
      // Missing member must fail atomically and NOT insert a phantom transaction
      const badDep = await depositSepayD1(db, {
        transactionId: 99004411,
        gateway: 'MBBank',
        accountNumber: '0123456789',
        amount: 50000,
        content: 'NAP ghost',
        memberId: '__TEST_VERIFY__missing_member',
      });
      assert.equal(badDep.success, false);
      const phantomTx = harness.raw
        .prepare('SELECT id FROM sepay_transactions WHERE transaction_id = 99004411')
        .get();
      assert.equal(phantomTx, undefined, 'No phantom sepay_transactions row created when member is missing');

      // completeQrOrderD1 fallback AVAILABLE code decrements stock_quantity & uses canonical order.id
      harness.raw
        .prepare(
          `INSERT INTO store_products (id, title, original_price, current_price, stock_quantity, is_active, created_at)
           VALUES ('sp_w4_fallback_01', 'Wave4 Digital Key', 25000, 25000, 3, 1, datetime('now'))`
        )
        .run();
      harness.raw
        .prepare(
          `INSERT INTO inventory_codes (id, product_id, code_content, status, created_at)
           VALUES ('sc_w4_fallback_01', 'sp_w4_fallback_01', 'KEY-W4-FALLBACK-01', 'AVAILABLE', datetime('now'))`
        )
        .run();
      harness.raw
        .prepare(
          `INSERT INTO orders (id, order_code, member_id, product_id, product_title, product_type, quantity, unit_price, subtotal_amount, total_amount, price_paid, status, payment_method, payment_status, customer_name, customer_phone, created_at)
           VALUES ('ORD_W4_CANONICAL_01', 'ORD_W4_CANONICAL_01', 'guest', 'sp_w4_fallback_01', 'Wave4 Digital Key', 'digital', 1, 25000, 25000, 25000, 25000, 'PENDING', 'SEPAY_QR', 'PENDING', 'Guest', '0900000000', datetime('now'))`
        )
        .run();

      // Pass lowercase orderId to verify canonical order.id is written into inventory_codes.order_id
      const compRes = await completeQrOrderD1(db, {
        orderId: 'ord_w4_canonical_01',
        sepayTxId: '99004422',
        gateway: 'MBBank',
        accountNumber: '0123456789',
        amount: 25000,
        content: 'PAY ORD_W4_CANONICAL_01',
      });
      assert.equal(compRes.success, true);
      assert.deepEqual(compRes.deliveredCodes, ['KEY-W4-FALLBACK-01']);

      const codeRow = harness.raw
        .prepare("SELECT status, order_id FROM inventory_codes WHERE id = 'sc_w4_fallback_01'")
        .get() as any;
      assert.equal(codeRow.status, 'SOLD');
      assert.equal(codeRow.order_id, 'ORD_W4_CANONICAL_01', 'Must store canonical order.id');

      const prodRow = harness.raw
        .prepare("SELECT stock_quantity FROM store_products WHERE id = 'sp_w4_fallback_01'")
        .get() as any;
      assert.equal(Number(prodRow.stock_quantity), 2, 'Fallback AVAILABLE code must decrement store_products.stock_quantity');
    } finally {
      harness.raw.close();
    }
  });

  await step('5. [P2-04] Billing status preserves billing_mode/period, withdraw rejects NaN, escrow refund revokes code/R2/ROAS, gateway P2', async () => {
    const harness = createProdSchemaD1Harness();
    try {
      const db = harness.db as any;
      const env = { DB: db, JWT_SECRET };
      const nowIso = new Date().toISOString();

      // 5a. withdraw.ts NaN/Infinity guard
      harness.raw
        .prepare(
          `INSERT INTO members (id, email, full_name, password_hash, role, status, balance, created_at)
           VALUES ('__TEST_VERIFY__mem_wd', 'wd@example.com', 'WD User', 'hash_wd', 'MEMBER', 'ACTIVE', 100000, datetime('now'))`
        )
        .run();
      harness.raw
        .prepare(
          `INSERT INTO sellers (id, owner_member_id, name, slug, status, pending_balance_core, available_balance_core, created_at)
           VALUES ('__TEST_VERIFY__sel_wd', '__TEST_VERIFY__mem_wd', 'WD Shop', 'wd-shop', 'ACTIVE', 50000, 500000, datetime('now'))`
        )
        .run();
      const wdToken = await createSignedToken('__TEST_VERIFY__mem_wd', JWT_SECRET);
      harness.raw
        .prepare("UPDATE members SET session_token = ? WHERE id = '__TEST_VERIFY__mem_wd'")
        .run(wdToken);
      const nanRes = await sellerWithdrawApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/seller/finance/withdraw`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${wdToken}` },
          body: JSON.stringify({ amount_core: 'not-a-number', bank_code: 'MB', account_number: '12345', account_name: 'TEST' }),
        }),
        env,
      } as any);
      assert.equal(nanRes.status, 400, 'Non-finite amount_core must return 400, never 500 D1');

      // 5b. adminSetBillingSubscriptionStatus preserves billing_mode & current_period_end
      harness.raw
        .prepare(
          `INSERT INTO seller_billing_subscriptions (id, seller_id, buyer_member_id, product_id, status, billing_mode, interval_hours, unit_price_core, current_period_start, current_period_end, next_due_at, created_at)
           VALUES ('__TEST_VERIFY__sub_w4', '__TEST_VERIFY__sel_wd', '__TEST_VERIFY__mem_wd', 'prod_sub', 'PAUSED', 'HOURLY', 24, 10000, '2026-01-01T00:00:00.000Z', '2099-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z', datetime('now'))`
        )
        .run();
      const subRes = await adminSetBillingSubscriptionStatus(db, '__TEST_VERIFY__sub_w4', 'ACTIVE', 'wave4_test');
      assert.equal(subRes.ok, true);
      const billingSrc = readRepo('functions/services/billing_service.ts');
      assert.ok(
        billingSrc.includes('SELECT id, seller_id, interval_hours, billing_mode, status, current_period_end, next_due_at FROM seller_billing_subscriptions'),
        'adminSetBillingSubscriptionStatus must SELECT billing_mode and current_period_end'
      );

      // 5c. escrow_service dispute refund clears delivered_code, revokes digital_file_grants, reverses ROAS
      harness.raw
        .prepare(
          `INSERT INTO seller_orders (id, order_code, buyer_member_id, seller_id, product_id, product_name, price_core, status, delivered_code, hold_until, created_at)
           VALUES ('__TEST_VERIFY__sord_w4', '__TEST_VERIFY__SORD_W4', '__TEST_VERIFY__mem_wd', '__TEST_VERIFY__sel_wd', 'prod_r2', 'R2 File', 50000, 'DISPUTED', 'SECRET-CODE-W4', '2099-01-01T00:00:00.000Z', ?)`
        )
        .run(nowIso);
      harness.raw
        .prepare(
          `INSERT INTO digital_file_grants (id, order_id, product_id, seller_id, buyer_member_id, release_id, max_downloads, download_count, status, created_at, updated_at)
           VALUES ('__TEST_VERIFY__grant_w4', '__TEST_VERIFY__sord_w4', 'prod_r2', '__TEST_VERIFY__sel_wd', '__TEST_VERIFY__mem_wd', 'rel_w4', 5, 0, 'ACTIVE', ?, ?)`
        )
        .run(nowIso, nowIso);
      harness.raw
        .prepare(
          `INSERT INTO seller_disputes (id, order_id, buyer_member_id, seller_id, reason, status, created_at)
           VALUES ('__TEST_VERIFY__disp_w4', '__TEST_VERIFY__sord_w4', '__TEST_VERIFY__mem_wd', '__TEST_VERIFY__sel_wd', 'Broken key', 'OPEN', ?)`
        )
        .run(nowIso);

      const dispRes = await resolveAdminDispute(db, {
        orderId: '__TEST_VERIFY__sord_w4',
        resolution: 'REFUND',
        adminId: 'admin_w4',
        note: 'Wave4 verified refund',
      });
      assert.equal(dispRes.success, true, `Expected dispute refund success, got: ${dispRes.message}`);

      const sOrdAfter = harness.raw
        .prepare("SELECT status, delivered_code FROM seller_orders WHERE id = '__TEST_VERIFY__sord_w4'")
        .get() as any;
      assert.equal(sOrdAfter.status, 'REFUNDED');
      assert.equal(sOrdAfter.delivered_code, null, 'Dispute refund must wipe seller_orders.delivered_code');

      const grantAfter = harness.raw
        .prepare("SELECT status FROM digital_file_grants WHERE id = '__TEST_VERIFY__grant_w4'")
        .get() as any;
      assert.equal(grantAfter.status, 'REVOKED', 'Dispute refund must revoke digital_file_grants');

      // Also verify orders table refund wipes delivered_codes = '[]' & calls reverseOrderSponsoredAttribution
      const escrowSrc = readRepo('functions/services/escrow_service.ts');
      assert.ok(escrowSrc.includes("delivered_codes = '[]'"), 'escrow_service wipes orders.delivered_codes on refund');
      assert.ok(escrowSrc.includes('reverseOrderSponsoredAttribution'), 'escrow_service reverses sponsored ROAS on refund');

      // 5d. Static verification of Setu, PayOS, SAASPRO regex, gateway shared retry/warranty, X402 402 reuse, affiliate 0% fee
      const uqrSrc = readRepo('functions/services/seller_universal_qr_service.ts');
      assert.ok(uqrSrc.includes('product_instance_id'), 'Setu supports dedicated product_instance_id');
      assert.ok(uqrSrc.includes("topCode !== '00'") && uqrSrc.includes('PAYOS_NON_SUCCESS_CODE_'), 'PayOS webhook rejects non-00 codes');

      const saasSrc = readRepo('functions/services/seller_saas_service.ts');
      assert.ok(saasSrc.includes('SAASPRO[0-9A-F]{10}'), 'SAASPRO memo regex matches exact 10-hex code without swallowing trailing text');

      const sharedSrc = readRepo('functions/services/seller_gateway_shared.ts');
      assert.ok(sharedSrc.includes('readWarrantyHoursFromOrderSnapshot'), 'seller_gateway_shared reads warranty_hours from snapshot instead of nonexistent column');
      assert.ok(sharedSrc.includes('attempt < 3'), 'settleDirectGatewayOrders retries IN_STOCK code pick on race conflict');

      const gwInitSrc = readRepo('functions/api/seller-orders/multi/[id]/gateway-init.ts');
      assert.ok(gwInitSrc.includes("'X-Payment-Required': 'x402'"), 'X402_DIRECT session reuse returns HTTP 402 + x402 headers');

      const sepaySrc = readRepo('functions/services/seller_sepay_service.ts');
      assert.ok(sepaySrc.includes('nonAffiliateOrderIndices'), 'seller_sepay_service excludes 0%-fee affiliate orders from fee_debt_core');
    } finally {
      harness.raw.close();
    }
  });

  // 3. [P2-06] Storefront UX, SEO 6-Lang, Service Worker & Polling
  await step('6. [P2-06] SSR SEO (/tin-tuc/:slug, /zh|th|lo|ru/*), LanguageSeoHead/App sync, SW, polling, Auth & dead links', async () => {
    const harness = createProdSchemaD1Harness();
    try {
      const db = harness.db as any;
      const env = { DB: db };
      const brand = { brandName: 'Universal Mall', taglineVi: 'S\u00e0n S\u1ed1', taglineEn: 'Digital Mall', logoUrl: '', heroBannerUrl: '' };

      harness.raw
        .prepare(
          `INSERT INTO system_settings (key, value)
           VALUES ('wcg_news_articles_v1', ?)`
        )
        .run(
          JSON.stringify([
            {
              id: '__TEST_VERIFY__news_w4',
              slug: 'huong-dan-mcp-wave4',
              title: 'H\u01b0\u1edbng d\u1eabn MCP Wave 4',
              summary: 'T\u00f3m t\u1eaft SEO b\u00e0i vi\u1ebft Wave 4',
              status: 'published',
            },
          ])
        );

      // Retired /tin-tuc/:slug returns null from resolveSeoEntityMetadata (handled as 410 Gone at Edge)
      const viArticle = await resolveSeoEntityMetadata({
        request: new Request(`${ORIGIN}/tin-tuc/huong-dan-mcp-wave4`),
        env,
        pathname: '/tin-tuc/huong-dan-mcp-wave4',
        origin: ORIGIN,
        brand,
        targetHtmlLang: 'vi',
        targetBcp47: 'vi-VN',
        isViPath: true,
        isEnglishPath: false,
        isNonViPath: false,
        pinnedTitles: {},
        defaultImage: `${ORIGIN}/og-default.png`,
      });
      assert.ok(viArticle && !viArticle.title.includes('H\u01b0\u1edbng d\u1eabn MCP Wave 4'), 'Retired /tin-tuc/:slug must not resolve legacy article metadata');

      // SSR resolves localized /zh/store & /th/san-gia with distinct non-homepage subpage titles
      const zhStore = await resolveSeoEntityMetadata({
        request: new Request(`${ORIGIN}/zh/store`),
        env,
        pathname: '/zh/store',
        origin: ORIGIN,
        brand,
        targetHtmlLang: 'zh',
        targetBcp47: 'zh-CN',
        isViPath: false,
        isEnglishPath: false,
        isNonViPath: true,
        pinnedTitles: {},
        defaultImage: `${ORIGIN}/og-default.png`,
      });
      assert.ok(zhStore && zhStore.title.includes('官方数字商城'), 'SSR resolves /zh/store localized title');

      const thDeal = await resolveSeoEntityMetadata({
        request: new Request(`${ORIGIN}/th/san-gia`),
        env,
        pathname: '/th/san-gia',
        origin: ORIGIN,
        brand,
        targetHtmlLang: 'th',
        targetBcp47: 'th-TH',
        isViPath: false,
        isEnglishPath: false,
        isNonViPath: true,
        pinnedTitles: {},
        defaultImage: `${ORIGIN}/og-default.png`,
      });
      assert.ok(thDeal && thDeal.title.includes('ล่าดีล'), 'SSR resolves /th/san-gia localized title');

      // Explicit /en/* URL preservation + /vi/* -> en switch consistency
      assert.equal(resolveSyncedUrlForLanguage(`${ORIGIN}/en/store`, 'en'), '/en/store');
      assert.equal(resolveSyncedUrlForLanguage(`${ORIGIN}/vi/store`, 'en'), '/store');
      const enSeo = buildLanguageSeoUrls({ language: 'en', origin: ORIGIN, path: '/store', currentPathname: '/en/store' });
      assert.equal(enSeo.canonicalHref, `${ORIGIN}/en/store`);

      // LanguageSeoHead & App.tsx reactive path sync
      const seoHeadSrc = readRepo('src/components/seo/LanguageSeoHead.tsx');
      assert.ok(seoHeadSrc.includes("window.addEventListener('popstate'") && seoHeadSrc.includes("window.addEventListener('pine_route_changed'"));
      const appSrc = readRepo('src/App.tsx');
      assert.ok(appSrc.includes('path={') && appSrc.includes('pine_open_profile_modal'));

      // public/sw.js hardening
      const swSrc = readRepo('public/sw.js');
      assert.ok(swSrc.includes('sanitizeSwRelativeUrl'), 'sw.js blocks protocol-relative //evil.com URLs');
      assert.ok(swSrc.includes('client.navigate('), 'sw.js navigates existing window client on notificationclick');
      assert.ok(swSrc.includes('status: 503'), 'sw.js returns valid 503 Response on offline fetch catch');
      assert.ok(swSrc.includes('parsed.tag') && swSrc.includes('...(tag ? { tag } : {})'), 'sw.js preserves push notification tag');

      // Polling stops on terminal statuses + Checkout + Auth + Cross-tab logout + Dead links
      const cartSrc = readRepo('src/components/cart/CartDrawerModal.tsx');
      assert.ok(cartSrc.includes('401') && cartSrc.includes('EXPIRED') && cartSrc.includes('isCountdownActive'));

      const storeViewSrc = readRepo('src/components/seller/PublicStoreView.tsx');
      assert.ok(storeViewSrc.includes('z-[120]') && storeViewSrc.includes('formatStorePrice'));

      const checkoutSrc = readRepo('src/components/ProductCheckoutModal.tsx');
      assert.ok(checkoutSrc.includes('finalGrandTotal') && checkoutSrc.includes('freshQrIdemKey'));

      const authModalSrc = readRepo('src/components/AuthModal.tsx');
      assert.ok(authModalSrc.includes('regPassword.length < 8') && authModalSrc.includes('forgotNewPassword.length < 8'));
      assert.ok(authModalSrc.includes('isTurnstileConfigLoading'), 'AuthModal gates submit on Turnstile config load');

      const authSvcSrc = readRepo('src/services/authService.ts');
      assert.ok(authSvcSrc.includes('password.length < 8') && authSvcSrc.includes('private authMsg('));

      const dataSvcSrc = readRepo('src/services/dataService.ts');
      assert.ok(dataSvcSrc.includes("broadcastCrossTabEvent('AUTH_LOGOUT')"), 'dataService broadcasts AUTH_LOGOUT on 401/403');

      const detailSrc = readRepo('src/components/ProductDetailModal.tsx');
      assert.equal(detailSrc.includes("#/account"), false, 'Dead #/account hash removed from ProductDetailModal');
      assert.ok(detailSrc.includes('pine_open_profile_modal'));
    } finally {
      harness.raw.close();
    }
  });

  // 4. [P2-07] & [P2-08] i18n, LanguageSelector, 6 Missing Keys, Top Layer, Light Mode & Seller Escape
  await step('7. [P2-07] & [P2-08] LanguageSelector t(), 6 missing i18n keys in 6 langs, Top Layer UserProfileModal, Light Mode & 5 Seller Escape', () => {
    const lsSrc = readRepo('src/components/LanguageSelector.tsx');
    assert.equal(lsSrc.includes('t?.header?.language'), false, 'Broken t?.header?.language removed');
    assert.ok(lsSrc.includes("t('header.language')"), 'LanguageSelector calls t(\'header.language\')');

    const langs = ['vi', 'en', 'zh', 'th', 'lo', 'ru'];
    for (const lang of langs) {
      const sf = JSON.parse(readRepo(`src/locales/packs/storefront-${lang}.json`));
      const ao = JSON.parse(readRepo(`src/locales/packs/admin-ops-${lang}.json`));
      assert.ok(sf.peerMarket?.pageTitle?.trim(), `storefront-${lang} has peerMarket.pageTitle`);
      assert.ok(sf.common?.login?.trim(), `storefront-${lang} has common.login`);
      assert.ok(sf.home?.flashSale?.trim(), `storefront-${lang} has home.flashSale`);
      assert.ok(sf.home?.reviews?.trim(), `storefront-${lang} has home.reviews`);
      assert.ok(sf.home?.sold?.trim(), `storefront-${lang} has home.sold`);
      assert.ok(ao.peerMarket?.errorTitle?.trim(), `admin-ops-${lang} has peerMarket.errorTitle`);

      const base = JSON.parse(readRepo(`src/locales/${lang}.json`));
      assert.ok(base.authStrict?.k15?.includes('8'), `${lang}.json authStrict.k15 mentions 8 chars`);
      assert.ok(base.authStrict?.k26?.includes('8'), `${lang}.json authStrict.k26 mentions 8 chars`);
    }

    const profileSrc = readRepo('src/components/UserProfileModal.tsx');
    assert.ok(profileSrc.includes('<AccessibleModalShell'), 'UserProfileModal upgraded to AccessibleModalShell Top Layer');
    assert.equal(profileSrc.includes('href={`/game/'), false, 'Dead /game/ links removed from UserProfileModal');
    assert.ok(profileSrc.includes('dark:text-emerald-400'), 'UserProfileModal has Light Mode contrast classes');

    // All 5 Seller modals/drawers now have useModalEscape
    for (const f of [
      'src/components/seller/SellerMessagesTab.tsx',
      'src/components/seller/SellerMomoPanel.tsx',
      'src/components/seller/SellerPortalSidebar.tsx',
      'src/components/seller/SellerVouchersManager.tsx',
      'src/components/seller/SellerSepayManager.tsx',
    ]) {
      assert.ok(readRepo(f).includes('useModalEscape('), `${f} must wire useModalEscape`);
    }

    // All remaining active Admin Light Mode files have explicit Rule 9 Light/Dark surfaces
    for (const f of [
      'src/admin/components/TemporaryAuditTokenManager.tsx',
      'src/admin/modules/VouchersModule.tsx',
      'src/admin/modules/PlatformLeadsModule.tsx',
      'src/admin/modules/TranslationsModule.tsx',
    ]) {
      const src = readRepo(f);
      assert.ok(src.includes('dark:bg-slate-900') || src.includes('dark:bg-slate-950'), `${f} has explicit Light/Dark surface classes`);
    }
  });

  console.log(`\n🎉 Suite #121 PASS: ${passed}/7 steps passed.`);
}

main().catch((err) => {
  console.error('❌ Suite #121 FAILED:', err);
  process.exit(1);
});
