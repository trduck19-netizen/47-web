import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { createSignedToken } from '../../functions/services/auth_service';
import { computeSha256 } from '../../functions/services/mission_service';
import { generateUserAiApiKey, resolveUserAiEndpointPolicy } from '../../functions/services/user_ai_api_service';
import {
  ALLOWED_SCAM_ID_TYPES,
  lookupIdentifierRisk,
  normalizeScamIdentifier,
} from '../../functions/services/scam_risk_service';
import * as sellerMomoApi from '../../functions/api/seller/momo/index';
import * as sellerCryptoApi from '../../functions/api/seller/crypto/index';
import * as sellerAlipayApi from '../../functions/api/seller/alipay/index';
import * as sellerSepayApi from '../../functions/api/seller/sepay/index';
import * as sellerOrdersMultiApi from '../../functions/api/seller-orders/multi';
import { handleTrustBadgeRequest } from '../../functions/routes/trust_badge_routes';
import { handleBountyRoutes } from '../../functions/routes/bounty_routes';
import { expireMatchedPendingOrders, settleDirectGatewayOrders } from '../../functions/services/seller_gateway_shared';
import { checkAndExpireSellerOrdersD1 } from '../../functions/services/d1_service';

const JWT_SECRET = 'test_ch7a_jwt_secret_key_0123456789abcdef';
const MARKETPLACE_CODE_KEY = 'test_ch7a_code_key_0123456789abcdef';
const PEPPER_SALT = 'test_ch7a_pepper_salt_0123456789abcdef';

async function run(): Promise<void> {
  const { db, raw } = createProdSchemaD1Harness();
  const nowIso = new Date().toISOString();

  const env: any = {
    DB: db,
    JWT_SECRET,
    MARKETPLACE_CODE_KEY,
    PEPPER_SALT,
  };

  try {
    // Seed marketplace config with Platform Wallet OFF + Direct gateways enabled
    await db
      .prepare(
        `INSERT OR REPLACE INTO system_settings (key, value, updated_at)
         VALUES ('wcg_marketplace_config_v1', ?, ?)`
      )
      .bind(
        JSON.stringify({
          platform_wallet_enabled: false,
          direct_sepay_enabled: true,
          direct_momo_global_enabled: true,
          direct_crypto_global_enabled: true,
          direct_alipay_global_enabled: true,
          direct_sepay_fee_pct: 0,
          affiliate_enabled: false,
          hold_hours: 48,
        }),
        nowIso
      )
      .run();

    // Seed Buyer 1, Buyer 2, Seller Owner 1, Seller Owner 2
    const members = [
      { id: 'mem_ch7a_buyer1', username: '__TEST_VERIFY__buyer1', email: 'buyer1_ch7a@test.local', trust: 85 },
      { id: 'mem_ch7a_buyer2', username: '__TEST_VERIFY__buyer2', email: 'buyer2_ch7a@test.local', trust: 80 },
      { id: 'mem_ch7a_seller1', username: '__TEST_VERIFY__seller1', email: 'seller1_ch7a@test.local', trust: 90 },
      { id: 'mem_ch7a_seller2', username: '__TEST_VERIFY__seller2', email: 'seller2_ch7a@test.local', trust: 90 },
    ];
    for (const m of members) {
      await db
        .prepare(
          `INSERT INTO members (id, username, full_name, email, password_hash, role, status, balance, trust_score, created_at)
           VALUES (?, ?, ?, ?, 'hash_stub', 'USER', 'ACTIVE', 500000, ?, ?)`
        )
        .bind(m.id, m.username, m.username, m.email, m.trust, nowIso)
        .run();
    }

    const seller1Token = await createSignedToken('mem_ch7a_seller1', JWT_SECRET);
    const seller2Token = await createSignedToken('mem_ch7a_seller2', JWT_SECRET);
    const buyer1Token = await createSignedToken('mem_ch7a_buyer1', JWT_SECRET);
    const buyer2Token = await createSignedToken('mem_ch7a_buyer2', JWT_SECRET);

    await db.prepare('UPDATE members SET session_token = ? WHERE id = ?').bind(seller1Token, 'mem_ch7a_seller1').run();
    await db.prepare('UPDATE members SET session_token = ? WHERE id = ?').bind(seller2Token, 'mem_ch7a_seller2').run();
    await db.prepare('UPDATE members SET session_token = ? WHERE id = ?').bind(buyer1Token, 'mem_ch7a_buyer1').run();
    await db.prepare('UPDATE members SET session_token = ? WHERE id = ?').bind(buyer2Token, 'mem_ch7a_buyer2').run();

    // Seed Seller 1 (XSS name for SVG test) & Seller 2 (fraud_banned = 1)
    await db
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, reputation_score, fraud_banned, is_vacation, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'ACTIVE', 92, 0, 0, ?, ?)`
      )
      .bind('sel_ch7a_1', 'mem_ch7a_seller1', '<script onload=alert(1)>Shop', 'test-verify-shop-1', nowIso, nowIso)
      .run();

    await db
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, reputation_score, fraud_banned, is_vacation, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'ACTIVE', 60, 1, 0, ?, ?)`
      )
      .bind('sel_ch7a_2', 'mem_ch7a_seller2', '__TEST_VERIFY__BannedShop', 'test-verify-shop-2', nowIso, nowIso)
      .run();

    // Seed Store API Key (FULL scope) for Seller 1
    const rawStoreKey = 'wcg_sk_ch7a_full_secret_000111222333';
    const storeKeyHash = await computeSha256(rawStoreKey);
    await db
      .prepare(
        `INSERT INTO seller_api_keys (id, seller_id, name, key_hash, key_prefix, scope, is_active, created_at)
         VALUES ('sak_ch7a_1', 'sel_ch7a_1', '__TEST_VERIFY__FullKey', ?, 'wcg_sk_ch7a_••••', 'FULL', 1, ?)`
      )
      .bind(storeKeyHash, nowIso)
      .run();

    // Seed User AI Key (wcg_ai_usr_*) for Seller 1 (who owns sel_ch7a_1)
    const userAi = await generateUserAiApiKey('mem_ch7a_seller1');
    await db
      .prepare(
        `INSERT INTO user_ai_api_keys (id, member_id, name, key_hash, key_prefix, scopes, wallet_permissions, is_active, created_at)
         VALUES ('uak_ch7a_1', 'mem_ch7a_seller1', '__TEST_VERIFY__SellerAiKey', ?, ?, ?, '{}', 1, ?)`
      )
      .bind(userAi.keyHash, userAi.keyPrefix, JSON.stringify(['shopping', 'seller']), nowIso)
      .run();

    // Seed Direct SePay + MoMo config for Seller 1 so multi.ts works with Platform Wallet OFF
    await db
      .prepare(
        `INSERT INTO seller_sepay_configs (seller_id, bank_name, account_number, account_holder, payment_prefix, is_enabled, admin_locked, created_at, updated_at)
         VALUES ('sel_ch7a_1', 'MB', '0911223344', 'NGUYEN VAN A', 'CH7', 1, 0, ?, ?)`
      )
      .bind(nowIso, nowIso)
      .run();

    await db
      .prepare(
        `INSERT INTO seller_momo_config (seller_id, shop_id, partner_code, access_key_encrypted, secret_key_encrypted, webhook_secret_hash, environment, is_active, connection_verified, created_at, updated_at)
         VALUES ('sel_ch7a_1', 'sel_ch7a_1', 'MOMO_PARTNER', 'enc_ak', 'enc_sk', 'wh_hash', 'sandbox', 1, 1, ?, ?)`
      )
      .bind(nowIso, nowIso)
      .run();

    // =========================================================================
    // WAVE 7.2 TESTS
    // =========================================================================

    // 1. wcg_sk_* FULL blocked 403 INTERACTIVE_SESSION_REQUIRED on PUT momo/crypto/alipay/sepay, GET allowed
    for (const [label, handler, url] of [
      ['momo', sellerMomoApi.onRequestPut, 'https://universal-mall-shop.pages.dev/api/seller/momo'],
      ['crypto', sellerCryptoApi.onRequestPut, 'https://universal-mall-shop.pages.dev/api/seller/crypto'],
      ['alipay', sellerAlipayApi.onRequestPut, 'https://universal-mall-shop.pages.dev/api/seller/alipay'],
      ['sepay', sellerSepayApi.onRequestPut, 'https://universal-mall-shop.pages.dev/api/seller/sepay'],
    ] as const) {
      const res = await handler({
        request: new Request(url, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-Store-Key': rawStoreKey },
          body: JSON.stringify({ is_active: true }),
        }),
        env,
      } as any);
      assert.equal(res.status, 403, `STORE_API_KEY FULL must get 403 on PUT ${label}`);
      const json: any = await res.json();
      assert.equal(json.code, 'INTERACTIVE_SESSION_REQUIRED', `Expected INTERACTIVE_SESSION_REQUIRED on ${label}`);
    }

    const getMomoWithKey = await sellerMomoApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/momo', {
        method: 'GET',
        headers: { 'X-Store-Key': rawStoreKey },
      }),
      env,
    } as any);
    assert.equal(getMomoWithKey.status, 200, 'STORE_API_KEY GET /api/seller/momo must remain allowed');

    // 2. fraud_banned = 1 blocked with 403 SELLER_PAYOUT_RISK_BLOCKED + security_logs
    for (const [label, handler, url] of [
      ['momo', sellerMomoApi.onRequestPut, 'https://universal-mall-shop.pages.dev/api/seller/momo'],
      ['crypto', sellerCryptoApi.onRequestPut, 'https://universal-mall-shop.pages.dev/api/seller/crypto'],
      ['alipay', sellerAlipayApi.onRequestPut, 'https://universal-mall-shop.pages.dev/api/seller/alipay'],
    ] as const) {
      const res = await handler({
        request: new Request(url, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${seller2Token}` },
          body: JSON.stringify({ partner_code: 'P_TEST', is_active: false }),
        }),
        env,
      } as any);
      assert.equal(res.status, 403, `fraud_banned=1 seller must be blocked 403 on PUT ${label}`);
      const json: any = await res.json();
      assert.equal(json.code, 'SELLER_PAYOUT_RISK_BLOCKED');
    }

    const secLogsRes = await db
      .prepare("SELECT COUNT(*) AS cnt FROM security_logs WHERE target_id = 'sel_ch7a_2' AND action = 'SELLER_PAYOUT_RISK_BLOCKED'")
      .first<{ cnt: number }>();
    assert.equal(Number(secLogsRes?.cnt || 0) >= 3, true, 'security_logs must record SELLER_PAYOUT_RISK_BLOCKED');

    // 3. BLOCKED risk tier on Seller 1 also blocks payout update
    await db
      .prepare(
        `INSERT INTO shop_risk_assessments (seller_id, risk_score, risk_tier, assessed_at, updated_at)
         VALUES ('sel_ch7a_1', 95, 'BLOCKED', ?, ?)`
      )
      .bind(nowIso, nowIso)
      .run();

    const blockedTierRes = await sellerMomoApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/momo', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${seller1Token}` },
        body: JSON.stringify({ partner_code: 'TEST_P', is_active: false }),
      }),
      env,
    } as any);
    assert.equal(blockedTierRes.status, 403);
    assert.equal(((await blockedTierRes.json()) as any).code, 'SELLER_PAYOUT_RISK_BLOCKED');

    // Reset Seller 1 risk tier to SAFE for subsequent tests
    await db.prepare("UPDATE shop_risk_assessments SET risk_tier = 'SAFE', risk_score = 0 WHERE seller_id = 'sel_ch7a_1'").run();

    // 4. CRYPTO_WALLET in ALLOWED_SCAM_ID_TYPES + normalizeScamIdentifier (EVM & Tron without bankName)
    assert.equal(ALLOWED_SCAM_ID_TYPES.includes('CRYPTO_WALLET'), true);
    const evmNorm = await normalizeScamIdentifier({
      db,
      idType: 'CRYPTO_WALLET',
      rawValue: '0xAbCdEf1234567890AbCdEf1234567890AbCdEf12',
    });
    assert.equal(evmNorm.ok, true);
    if (evmNorm.ok) {
      assert.equal(evmNorm.normalizedValue, '0xabcdef1234567890abcdef1234567890abcdef12');
      assert.equal(evmNorm.bankBin, null);
    }
    const tronNorm = await normalizeScamIdentifier({
      db,
      idType: 'CRYPTO_WALLET',
      rawValue: 'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE',
    });
    assert.equal(tronNorm.ok, true);
    const badWallet = await normalizeScamIdentifier({
      db,
      idType: 'CRYPTO_WALLET',
      rawValue: 'not_a_wallet',
    });
    assert.equal(badWallet.ok, false);
    const lookupWalletRes = await lookupIdentifierRisk({
      db,
      env,
      idType: 'CRYPTO_WALLET',
      rawValue: '0xAbCdEf1234567890AbCdEf1234567890AbCdEf12',
    });
    assert.equal(lookupWalletRes.id_type, 'CRYPTO_WALLET');

    // 5. Trust Badge SVG XSS escape + CSP + s-maxage=60 + ETag + sw.js bypass
    const badgeRes = await handleTrustBadgeRequest(
      new Request('https://universal-mall-shop.pages.dev/stores/test-verify-shop-1/trust-badge.svg', { method: 'GET' }),
      env,
      '/stores/test-verify-shop-1/trust-badge.svg'
    );
    assert.ok(badgeRes, 'Trust badge route must match');
    assert.equal(badgeRes.status, 200);
    assert.equal(badgeRes.headers.get('content-type'), 'image/svg+xml; charset=utf-8');
    assert.equal(badgeRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(badgeRes.headers.get('cross-origin-resource-policy'), 'cross-origin');
    assert.match(badgeRes.headers.get('content-security-policy') || '', /default-src 'none'/);
    assert.match(badgeRes.headers.get('cache-control') || '', /s-maxage=60/);
    const etag = badgeRes.headers.get('etag');
    assert.ok(etag, 'ETag must be set');
    const svgText = await badgeRes.text();
    assert.equal(svgText.includes('<script'), false, 'Raw <script must NEVER appear in SVG');
    assert.equal(svgText.includes('&lt;script onload=alert(1)&gt;Shop'), true, 'XML-escaped store name must appear');

    const badge304 = await handleTrustBadgeRequest(
      new Request('https://universal-mall-shop.pages.dev/stores/test-verify-shop-1/trust-badge.svg', {
        method: 'GET',
        headers: { 'If-None-Match': etag! },
      }),
      env,
      '/stores/test-verify-shop-1/trust-badge.svg'
    );
    assert.equal(badge304?.status, 304);

    const swSrc = fs.readFileSync(path.resolve(process.cwd(), 'public/sw.js'), 'utf8');
    assert.equal(swSrc.includes("!url.pathname.endsWith('/trust-badge.svg')"), true, 'public/sw.js must bypass trust-badge.svg');

    // =========================================================================
    // WAVE 7.3 TESTS (Buyer Bounty Board)
    // =========================================================================

    // 6. resolveUserAiEndpointPolicy classifications
    assert.equal(resolveUserAiEndpointPolicy('/api/bounties/bnty_1/proposals', 'POST').kind, 'FORBIDDEN');
    assert.deepEqual(resolveUserAiEndpointPolicy('/api/bounties', 'GET'), { kind: 'SCOPED', scope: 'shopping' });
    assert.deepEqual(resolveUserAiEndpointPolicy('/api/bounties', 'POST'), { kind: 'SCOPED', scope: 'shopping' });

    // 7. Contact-leak guard rejects phone/bank/wallet/email/URL/lure with 422 CONTACT_LEAK_PROHIBITED
    const leakPayloads = [
      { title: 'Need key', requirements_clean: 'Contact me 098.123.4567 fast' },
      { title: 'Need key', requirements_clean: 'Chuyen khoan VCB 1029384756 nhe' },
      { title: 'Need key', requirements_clean: 'Wallet 0x1234567890abcdef1234567890abcdef12345678' },
      { title: 'Need key', requirements_clean: 'Send to user@example.com' },
      { title: 'Need key', requirements_clean: 'Visit https://evil-shop.com/deal' },
      { title: 'Need key', requirements_clean: 'Nhan tin qua Zalo giup minh nhe' },
    ];
    for (const lp of leakPayloads) {
      const leakRes = await handleBountyRoutes(
        new Request('https://universal-mall-shop.pages.dev/api/bounties', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyer1Token}` },
          body: JSON.stringify({ ...lp, category_id: 'digital', budget_max_core: 150000 }),
        }),
        env,
        '/api/bounties'
      );
      assert.equal(leakRes?.status, 422, `Leak payload should return 422: ${lp.requirements_clean}`);
      assert.equal(((await leakRes!.json()) as any).code, 'CONTACT_LEAK_PROHIBITED');
    }

    // 8. Create valid bounty
    const createBountyRes = await handleBountyRoutes(
      new Request('https://universal-mall-shop.pages.dev/api/bounties', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyer1Token}` },
        body: JSON.stringify({
          title: '__TEST_VERIFY__ Windows 11 Pro Retail Key',
          category_id: 'software_ai',
          budget_max_core: 180000,
          required_format_hint: 'Instant 0s key',
          requirements_clean: 'Looking for genuine 1PC activation key with 30 day warranty.',
          source_zero_query: 'win 11 pro retail',
        }),
      }),
      env,
      '/api/bounties'
    );
    assert.equal(createBountyRes?.status, 201);
    const createdBountyJson: any = await createBountyRes!.json();
    const bountyId = createdBountyJson.bounty.id;
    assert.equal(createdBountyJson.bounty.status, 'OPEN');

    // Seed Seller 1 approved MANUAL_SERVICE product (stock_quantity = 5) + paused/external products
    await db
      .prepare(
        `INSERT INTO seller_products (
           id, seller_id, game_slug, name, cover_url, price_core, status, product_type,
           fulfillment_mode, delivery_type, stock_quantity, is_paused, created_at, updated_at
         ) VALUES ('prod_ch7a_1', 'sel_ch7a_1', 'software-ai', '__TEST_VERIFY__ Win11 Key', '/logo.webp', 200000, 'APPROVED', 'digital', 'MANUAL_SERVICE', 'MANUAL', 5, 0, ?, ?)`
      )
      .bind(nowIso, nowIso)
      .run();

    await db
      .prepare(
        `INSERT INTO seller_products (
           id, seller_id, game_slug, name, cover_url, price_core, status, product_type,
           fulfillment_mode, delivery_type, stock_quantity, is_paused, created_at, updated_at
         ) VALUES ('prod_ch7a_ext', 'sel_ch7a_1', 'software-ai', '__TEST_VERIFY__ Ext Link', '/logo.webp', 100000, 'APPROVED', 'digital', 'EXTERNAL_LINK', 'EXTERNAL', 0, 0, ?, ?)`
      )
      .bind(nowIso, nowIso)
      .run();

    const extPropRes = await handleBountyRoutes(
      new Request(`https://universal-mall-shop.pages.dev/api/bounties/${bountyId}/proposals`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${seller1Token}` },
        body: JSON.stringify({ product_id: 'prod_ch7a_ext', offered_price_core: 90000 }),
      }),
      env,
      `/api/bounties/${bountyId}/proposals`
    );
    assert.equal(extPropRes?.status, 400);
    assert.equal(((await extPropRes!.json()) as any).code, 'EXTERNAL_LINK_BOUNTY_FORBIDDEN');

    // 9. User AI key blocked from POST /api/bounties/:id/proposals
    const aiPropRes = await handleBountyRoutes(
      new Request(`https://universal-mall-shop.pages.dev/api/bounties/${bountyId}/proposals`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': userAi.rawKey },
        body: JSON.stringify({ product_id: 'prod_ch7a_1', offered_price_core: 145000 }),
      }),
      env,
      `/api/bounties/${bountyId}/proposals`
    );
    assert.equal(aiPropRes?.status, 403);

    // 10. Seller 1 submits valid proposal (offered_price_core = 145000 < product price 200000)
    const propRes = await handleBountyRoutes(
      new Request(`https://universal-mall-shop.pages.dev/api/bounties/${bountyId}/proposals`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${seller1Token}` },
        body: JSON.stringify({
          product_id: 'prod_ch7a_1',
          offered_price_core: 145000,
          note_clean: 'Fast delivery and 30 day replacement guarantee.',
        }),
      }),
      env,
      `/api/bounties/${bountyId}/proposals`
    );
    assert.equal(propRes?.status, 201);
    const propJson: any = await propRes!.json();
    const proposalId = propJson.proposal.id;

    // 11. Buyer 1 requests quote token -> keeps bounty status = OPEN
    const quoteRes = await handleBountyRoutes(
      new Request(`https://universal-mall-shop.pages.dev/api/bounties/${bountyId}/proposals/${proposalId}/quote`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${buyer1Token}` },
      }),
      env,
      `/api/bounties/${bountyId}/proposals/${proposalId}/quote`
    );
    assert.equal(quoteRes?.status, 200);
    const quoteJson: any = await quoteRes!.json();
    const quoteToken = quoteJson.bounty_quote_token;
    assert.ok(quoteToken);
    assert.equal(quoteJson.bounty_status, 'OPEN');

    const bountyStillOpen = await db
      .prepare('SELECT status FROM buyer_bounty_requests WHERE id = ?')
      .bind(bountyId)
      .first<{ status: string }>();
    assert.equal(bountyStillOpen?.status, 'OPEN', 'Quote issuance must keep bounty OPEN');

    // 12. Cross-account quote token rejected 403
    const crossBuyerOrderRes = await sellerOrdersMultiApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyer2Token}` },
        body: JSON.stringify({
          bounty_quote_token: quoteToken,
          items: [{ product_id: 'prod_ch7a_1', quantity: 1 }],
        }),
      }),
      env,
    } as any);
    assert.equal(crossBuyerOrderRes.status, 403);
    assert.equal(((await crossBuyerOrderRes.json()) as any).code, 'BOUNTY_TOKEN_OWNER_MISMATCH');

    // 13. > 1 item / quantity > 1 rejected 409 BOUNTY_SINGLE_ITEM_ONLY
    const multiQtyRes = await sellerOrdersMultiApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyer1Token}` },
        body: JSON.stringify({
          bounty_quote_token: quoteToken,
          items: [{ product_id: 'prod_ch7a_1', quantity: 2 }],
        }),
      }),
      env,
    } as any);
    assert.equal(multiQtyRes.status, 409);
    assert.equal(((await multiQtyRes.json()) as any).code, 'BOUNTY_SINGLE_ITEM_ONLY');

    // 14. Valid bounty checkout via seller-orders/multi.ts with Platform Wallet OFF
    const validCheckoutRes = await sellerOrdersMultiApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyer1Token}` },
        body: JSON.stringify({
          bounty_quote_token: quoteToken,
          items: [{ product_id: 'prod_ch7a_1', quantity: 1 }],
        }),
      }),
      env,
    } as any);
    assert.equal(validCheckoutRes.status, 200);
    const checkoutJson: any = await validCheckoutRes.json();
    assert.equal(checkoutJson.parent_order.total_amount, 145000, 'Unit price must be overridden by offered_price_core');
    const firstOrderId = checkoutJson.child_orders[0].id;

    const matchedRow = await db
      .prepare('SELECT status, matched_order_id FROM buyer_bounty_requests WHERE id = ?')
      .bind(bountyId)
      .first<{ status: string; matched_order_id: string }>();
    assert.equal(matchedRow?.status, 'MATCHED');
    assert.equal(matchedRow?.matched_order_id, firstOrderId);

    const linkedOrderRow = await db
      .prepare('SELECT bounty_id, bounty_proposal_id, price_core FROM seller_orders WHERE id = ?')
      .bind(firstOrderId)
      .first<any>();
    assert.equal(linkedOrderRow?.bounty_id, bountyId);
    assert.equal(linkedOrderRow?.bounty_proposal_id, proposalId);
    assert.equal(linkedOrderRow?.price_core, 145000);

    // 15. Duplicate checkout fails 409 BOUNTY_ALREADY_MATCHED
    const dupCheckoutRes = await sellerOrdersMultiApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyer1Token}` },
        body: JSON.stringify({
          bounty_quote_token: quoteToken,
          items: [{ product_id: 'prod_ch7a_1', quantity: 1 }],
        }),
      }),
      env,
    } as any);
    assert.equal(dupCheckoutRes.status, 409);
    assert.equal(((await dupCheckoutRes.json()) as any).code, 'BOUNTY_ALREADY_MATCHED');

    // 16. Expire matched order via expireMatchedPendingOrders -> reverts MATCHED -> OPEN
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    await db.prepare('UPDATE seller_orders SET expires_at = ? WHERE id = ?').bind(pastIso, firstOrderId).run();
    await db
      .prepare('UPDATE seller_parent_orders SET expires_at = ? WHERE id = ?')
      .bind(pastIso, checkoutJson.parent_order.id)
      .run();

    await expireMatchedPendingOrders(db as any, [{ id: firstOrderId }]);
    const revertedRow = await db
      .prepare('SELECT status, matched_order_id FROM buyer_bounty_requests WHERE id = ?')
      .bind(bountyId)
      .first<{ status: string; matched_order_id: string | null }>();
    assert.equal(revertedRow?.status, 'OPEN', 'Expired matched order must revert bounty back to OPEN');
    assert.equal(revertedRow?.matched_order_id, null);

    // 16.5 Cross-lane: seller-orders/multi blocks EXTERNAL_LINK 409 BEFORE bounty_quote_token
    const extOrderWithBountyRes = await sellerOrdersMultiApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyer1Token}` },
        body: JSON.stringify({
          bounty_quote_token: 'invalid.token.should_not_run_first',
          items: [{ product_id: 'prod_ch7a_ext', quantity: 1 }],
        }),
      }),
      env,
    } as any);
    assert.equal(extOrderWithBountyRes.status, 409);
    assert.equal(((await extOrderWithBountyRes.json()) as any).code, 'EXTERNAL_LISTING_REDIRECT_ONLY');

    // 16.6 Cross-lane: checkAndExpireSellerOrdersD1 directly reverts expired MATCHED bounty order -> OPEN
    const checkoutForD1ExpireRes = await sellerOrdersMultiApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyer1Token}` },
        body: JSON.stringify({
          bounty_quote_token: quoteToken,
          items: [{ product_id: 'prod_ch7a_1', quantity: 1 }],
        }),
      }),
      env,
    } as any);
    assert.equal(checkoutForD1ExpireRes.status, 200);
    const checkoutForD1ExpireJson: any = await checkoutForD1ExpireRes.json();
    const d1ExpOrderId = checkoutForD1ExpireJson.child_orders[0].id;
    await db
      .prepare("UPDATE seller_orders SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?")
      .bind(d1ExpOrderId)
      .run();
    const d1ExpCount = await checkAndExpireSellerOrdersD1(db, d1ExpOrderId, { skipEpochBump: true });
    assert.equal(d1ExpCount, 1);
    const revertedAfterD1Exp = await db
      .prepare('SELECT status, matched_order_id FROM buyer_bounty_requests WHERE id = ?')
      .bind(bountyId)
      .first<{ status: string; matched_order_id: string | null }>();
    assert.equal(revertedAfterD1Exp?.status, 'OPEN', 'checkAndExpireSellerOrdersD1 must revert expired matched order back to OPEN');
    assert.equal(revertedAfterD1Exp?.matched_order_id, null);

    // 17. Re-checkout and settle via settleDirectGatewayOrders -> bounty COMPLETED & proposal ACCEPTED
    const reCheckoutRes = await sellerOrdersMultiApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyer1Token}` },
        body: JSON.stringify({
          bounty_quote_token: quoteToken,
          items: [{ product_id: 'prod_ch7a_1', quantity: 1 }],
        }),
      }),
      env,
    } as any);
    assert.equal(reCheckoutRes.status, 200);
    const reCheckoutJson: any = await reCheckoutRes.json();
    const secondOrderId = reCheckoutJson.child_orders[0].id;
    const secondOrderRow = await db.prepare('SELECT * FROM seller_orders WHERE id = ?').bind(secondOrderId).first<any>();

    const settleOutcome = await settleDirectGatewayOrders({
      db: db as any,
      env,
      sellerId: 'sel_ch7a_1',
      pendingOrders: [secondOrderRow],
      parentOrderId: reCheckoutJson.parent_order.id,
      gatewayTransId: 'MOMO_TX_CH7A_001',
      paymentMethod: 'MOMO_DIRECT',
      paymentChannel: 'DIRECT_MOMO',
      gatewayFeeVnd: 0,
      nowIso: new Date().toISOString(),
    });
    assert.equal(settleOutcome.settledCount, 1);

    const completedBounty = await db
      .prepare('SELECT status FROM buyer_bounty_requests WHERE id = ?')
      .bind(bountyId)
      .first<{ status: string }>();
    const acceptedProp = await db
      .prepare('SELECT status FROM buyer_bounty_proposals WHERE id = ?')
      .bind(proposalId)
      .first<{ status: string }>();
    assert.equal(completedBounty?.status, 'COMPLETED');
    assert.equal(acceptedProp?.status, 'ACCEPTED');

    console.log('✅ test_ch7a_trust_badge_and_bounties: ALL ASSERTIONS PASSED');
  } finally {
    // Clean up test records explicitly and verify 0 residual test records
    await db.prepare("DELETE FROM buyer_bounty_proposals WHERE bounty_id IN (SELECT id FROM buyer_bounty_requests WHERE title LIKE '__TEST_VERIFY__%')").run().catch(() => {});
    await db.prepare("DELETE FROM buyer_bounty_requests WHERE title LIKE '__TEST_VERIFY__%'").run().catch(() => {});
    await db.prepare("DELETE FROM seller_orders WHERE seller_id IN ('sel_ch7a_1', 'sel_ch7a_2')").run().catch(() => {});
    await db.prepare("DELETE FROM seller_parent_orders WHERE buyer_member_id IN ('mem_ch7a_buyer1', 'mem_ch7a_buyer2')").run().catch(() => {});
    await db.prepare("DELETE FROM seller_products WHERE id IN ('prod_ch7a_1', 'prod_ch7a_ext')").run().catch(() => {});
    await db.prepare("DELETE FROM seller_api_keys WHERE id = 'sak_ch7a_1'").run().catch(() => {});
    await db.prepare("DELETE FROM user_ai_api_keys WHERE id = 'uak_ch7a_1'").run().catch(() => {});
    await db.prepare("DELETE FROM sellers WHERE id IN ('sel_ch7a_1', 'sel_ch7a_2')").run().catch(() => {});
    await db.prepare("DELETE FROM members WHERE id IN ('mem_ch7a_buyer1', 'mem_ch7a_buyer2', 'mem_ch7a_seller1', 'mem_ch7a_seller2')").run().catch(() => {});

    const remBounties = await db
      .prepare("SELECT COUNT(*) AS cnt FROM buyer_bounty_requests WHERE title LIKE '__TEST_VERIFY__%'")
      .first<{ cnt: number }>()
      .catch(() => ({ cnt: 0 }));
    const remMembers = await db
      .prepare("SELECT COUNT(*) AS cnt FROM members WHERE username LIKE '__TEST_VERIFY__%'")
      .first<{ cnt: number }>()
      .catch(() => ({ cnt: 0 }));
    assert.equal(Number(remBounties?.cnt || 0), 0, 'Zero residual __TEST_VERIFY__ bounty rows');
    assert.equal(Number(remMembers?.cnt || 0), 0, 'Zero residual __TEST_VERIFY__ member rows');

    raw.close();
  }
}

run().catch((err) => {
  console.error('❌ test_ch7a_trust_badge_and_bounties FAILED:', err);
  process.exit(1);
});
