import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  actOnPeerTrade,
  resolveAdminPeerReport,
  updatePeerListing,
} from '../../functions/services/peer_trade_service';
import {
  buildOutboundAffiliateLink,
  createPendingDealHunterConversion,
  ensureDealHunterSchema,
  settleDealHunterConversionAtomic,
} from '../../functions/services/deal_hunter_service';
import { onRequestPost as sellerDealHunterOffersPost } from '../../functions/api/seller/deal-hunter/offers';
import { claimGiveawayD1 } from '../../functions/services/d1_service';
import { executeApproveReward, executeRejectSubmission } from '../../functions/services/mission_service';
import { onRequestPost as missionSubmitPost } from '../../functions/api/missions/submit';
import {
  approveReview,
  createProductReview,
  deleteReview,
  getProductReviews,
} from '../../functions/services/review_service';
import { onRequestPost as productReviewsPost } from '../../functions/api/products/[id]/reviews/index';
import {
  blockConversation,
  openOrCreateConversation,
  unblockConversation,
} from '../../functions/services/messaging_service';
import { runDailyReconciliation } from '../../functions/services/marketplace_service';
import { confirmReceivedAndRelease, resolveAdminDispute } from '../../functions/services/escrow_service';
import { claimPlatformVoucherSlot, claimSellerVoucherSlot } from '../../functions/services/voucher_helper';
import { onRequestPost as ordersCreatePost } from '../../functions/api/orders/create';
import { createDigitalBundleQuote } from '../../functions/services/digital_bundle_service';
import { updateWatchRule } from '../../functions/services/digital_watch_service';
import { onRequestPost as telegramWebhookPost } from '../../functions/api/telegram/webhook';
import { onRequestPost as telegramUserPost } from '../../functions/api/telegram/user';
import { createSignedToken } from '../../functions/services/auth_service';

const TEST_JWT_SECRET = 'w4_test_jwt_secret_minimum_32_chars_0001';
const TEST_MK_KEY = 'w4_test_marketplace_code_key_32_chars!';
const TEST_TG_SECRET = 'w4_tg_webhook_secret_min_16';

let passed = 0;

function applyMigration0088Idempotent(sqlite: any): void {
  const memberCols = new Set(
    (sqlite.prepare('PRAGMA table_info(members)').all() as Array<{ name: string }>).map((r) => r.name)
  );
  if (!memberCols.has('session_revoked_at')) {
    sqlite.exec('ALTER TABLE members ADD COLUMN session_revoked_at INTEGER DEFAULT NULL;');
  }
  const spCols = new Set(
    (sqlite.prepare('PRAGMA table_info(sponsored_campaigns)').all() as Array<{ name: string }>).map((r) => r.name)
  );
  if (!spCols.has('current_term_paid_core')) {
    sqlite.exec('ALTER TABLE sponsored_campaigns ADD COLUMN current_term_paid_core INTEGER DEFAULT NULL;');
  }
  const smtCols = new Set(
    (sqlite.prepare('PRAGMA table_info(seller_momo_transactions)').all() as Array<{ name: string }>).map((r) => r.name)
  );
  if (!smtCols.has('refund_request_id')) {
    sqlite.exec('ALTER TABLE seller_momo_transactions ADD COLUMN refund_request_id TEXT DEFAULT NULL;');
  }
  sqlite.exec(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0088_business_logic_hardening_v1');`);
}

function serializeBatchDb<T extends { batch: (stmts: any[]) => Promise<any> }>(db: T): T {
  let batchQueue: Promise<unknown> = Promise.resolve();
  return {
    ...db,
    prepare: db.prepare.bind(db),
    exec: (db as any).exec?.bind(db),
    batch(stmts: any[]) {
      const run = batchQueue.then(() => db.batch(stmts));
      batchQueue = run.catch(() => {});
      return run;
    },
  };
}

async function test(name: string, fn: () => Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`  PASS | [${passed}] ${name}`);
}

function seedMembersAndSellers(sqlite: any): void {
  const nowIso = new Date().toISOString();
  sqlite.exec(`
    INSERT INTO members (
      id, username, full_name, display_name, email, password_hash, salt, phone,
      role, status, balance, total_spent, email_verified, auth_provider,
      trust_score, session_token, created_at, updated_at
    ) VALUES
      ('mem_w4_buyer', 'w4_buyer', 'Buyer W4', 'Buyer W4', 'buyer@w4.local', 'pbkdf2_sha256$100$salt$hash', 'salt_b', '0901000011', 'MEMBER', 'ACTIVE', 5000000, 0, 1, 'local', 75, 'sess_w4_buyer', '${nowIso}', '${nowIso}'),
      ('mem_w4_buyer2', 'w4_buyer2', 'Buyer2 W4', 'Buyer2 W4', 'buyer2@w4.local', 'pbkdf2_sha256$100$salt$hash', 'salt_b2', '0901000012', 'MEMBER', 'ACTIVE', 5000000, 0, 1, 'local', 75, 'sess_w4_buyer2', '${nowIso}', '${nowIso}'),
      ('mem_w4_seller', 'w4_seller', 'Seller W4', 'Seller W4', 'seller@w4.local', 'pbkdf2_sha256$100$salt$hash', 'salt_s', '0902000011', 'MEMBER', 'ACTIVE', 1000000, 0, 1, 'local', 80, 'sess_w4_seller', '${nowIso}', '${nowIso}'),
      ('mem_w4_sup', 'w4_sup', 'Supplier W4', 'Supplier W4', 'sup@w4.local', 'pbkdf2_sha256$100$salt$hash', 'salt_u', '0902000012', 'MEMBER', 'ACTIVE', 1000000, 0, 1, 'local', 80, 'sess_w4_sup', '${nowIso}', '${nowIso}'),
      ('mem_w4_admin', 'w4_admin', 'Admin W4', 'Admin W4', 'admin@w4.local', 'pbkdf2_sha256$100$salt$hash', 'salt_a', '0909000011', 'SUPER_ADMIN', 'ACTIVE', 0, 0, 1, 'local', 90, 'sess_w4_admin', '${nowIso}', '${nowIso}');

    INSERT INTO sellers (
      id, owner_member_id, name, slug, contact_phone, status, fraud_banned, reputation_score,
      bank_name, bank_account, bank_account_name,
      pending_balance_core, available_balance_core, withdrawn_balance_core, created_at, updated_at
    ) VALUES
      ('sel_w4_main', 'mem_w4_seller', 'W4 Main Shop', 'w4-main-shop', '0908000011', 'ACTIVE', 0, 95, 'MBBank', '9991110001', 'SELLER W4', 0, 500000, 0, '${nowIso}', '${nowIso}'),
      ('sel_w4_sup', 'mem_w4_sup', 'W4 Sup Shop', 'w4-sup-shop', '0908000012', 'ACTIVE', 0, 95, 'MBBank', '9991110002', 'SUPPLIER W4', 0, 500000, 0, '${nowIso}', '${nowIso}');
  `);
}

async function main(): Promise<void> {
  console.log('=== Suite #75: Wave 4 P1/P2 P2P, Deal Hunter, Giveaways, Missions, Reviews, Chat, Recon & Telegram (BL-28..BL-36) ===');

  // T1 (BL-28): Peer Market fixes
  await test('T1 (BL-28): P2P blocks SOLD reopen, clears DISPUTED on RESOLVED_CLOSED, expires by trade_code & invalidates PENDING offers on edit', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    applyMigration0088Idempotent(sqlite);
    seedMembersAndSellers(sqlite);
    const nowIso = new Date().toISOString();
    const pastIso = new Date(Date.now() - 3600_000).toISOString();
    const futureIso = new Date(Date.now() + 86_400_000).toISOString();

    sqlite.exec(`
      INSERT INTO system_settings (key, value, updated_at) VALUES
        ('wcg_peer_market_config_v1', '${JSON.stringify({ enabled: true, allow_create: true, pilot_seller_ids: [], pilot_open_all_sellers: true, default_hold_hours: 24, default_offer_ttl_hours: 24 })}', '${nowIso}');

      INSERT INTO peer_listings (id, seller_member_id, seller_id, title, description, condition_code, price_vnd, area_label, delivery_options_json, images_json, status, allow_reopen_after_release, active_trade_id, created_at, updated_at) VALUES
        ('pl_sold', 'mem_w4_seller', 'sel_w4_main', 'Sold Console', 'Full box', 'GOOD', 4000000, 'HN', '["MEETUP"]', '[]', 'SOLD', 1, 'pt_sold', '${nowIso}', '${nowIso}'),
        ('pl_disp', 'mem_w4_seller', 'sel_w4_main', 'Disputed Phone', 'Clean', 'GOOD', 5000000, 'HCM', '["MEETUP"]', '[]', 'RESERVED', 1, 'pt_disp', '${nowIso}', '${nowIso}'),
        ('pl_exp', 'mem_w4_seller', 'sel_w4_main', 'Expired Hold Item', 'Sealed', 'LIKE_NEW', 2000000, 'HN', '["MEETUP"]', '[]', 'RESERVED', 1, 'pt_exp', '${nowIso}', '${nowIso}'),
        ('pl_edit', 'mem_w4_seller', 'sel_w4_main', 'Editable Listing', 'Original specs', 'GOOD', 3000000, 'HN', '["MEETUP"]', '[]', 'ACTIVE', 1, NULL, '${nowIso}', '${nowIso}');

      INSERT INTO peer_offers (id, listing_id, conversation_id, sender_member_id, recipient_member_id, offered_price_vnd, shipping_payer, delivery_method, hold_hours, expires_at, status, created_at, updated_at) VALUES
        ('po_sold', 'pl_sold', 'conv_p1', 'mem_w4_buyer', 'mem_w4_seller', 4000000, 'MEETUP', 'MEETUP', 24, '${futureIso}', 'ACCEPTED', '${nowIso}', '${nowIso}'),
        ('po_disp', 'pl_disp', 'conv_p2', 'mem_w4_buyer', 'mem_w4_seller', 5000000, 'MEETUP', 'MEETUP', 24, '${futureIso}', 'ACCEPTED', '${nowIso}', '${nowIso}'),
        ('po_exp', 'pl_exp', 'conv_p3', 'mem_w4_buyer', 'mem_w4_seller', 2000000, 'MEETUP', 'MEETUP', 24, '${futureIso}', 'ACCEPTED', '${nowIso}', '${nowIso}'),
        ('po_pend', 'pl_edit', 'conv_p4', 'mem_w4_buyer', 'mem_w4_seller', 2800000, 'MEETUP', 'MEETUP', 24, '${futureIso}', 'PENDING', '${nowIso}', '${nowIso}');

      INSERT INTO peer_trades (id, trade_code, listing_id, accepted_offer_id, seller_member_id, seller_id, buyer_member_id, conversation_id, item_title_snapshot, item_price_vnd, platform_fee_vnd, hold_hours, hold_expires_at, locked_at, status, created_at, updated_at) VALUES
        ('pt_sold', 'PT-SOLD-01', 'pl_sold', 'po_sold', 'mem_w4_seller', 'sel_w4_main', 'mem_w4_buyer', 'conv_p1', 'Sold Console', 4000000, 0, 24, '${futureIso}', '${nowIso}', 'COMPLETED', '${nowIso}', '${nowIso}'),
        ('pt_disp', 'PT-DISP-01', 'pl_disp', 'po_disp', 'mem_w4_seller', 'sel_w4_main', 'mem_w4_buyer', 'conv_p2', 'Disputed Phone', 5000000, 0, 24, '${pastIso}', '${nowIso}', 'DISPUTED', '${nowIso}', '${nowIso}'),
        ('pt_exp', 'PT-EXP-01', 'pl_exp', 'po_exp', 'mem_w4_seller', 'sel_w4_main', 'mem_w4_buyer', 'conv_p3', 'Expired Hold Item', 2000000, 0, 24, '${pastIso}', '${nowIso}', 'RESERVED', '${nowIso}', '${nowIso}');

      INSERT INTO peer_trade_reports (id, reporter_member_id, reporter_role, listing_id, offer_id, trade_id, reason_code, reason_detail, status, created_at, updated_at) VALUES
        ('prep_sold', 'mem_w4_buyer', 'BUYER', 'pl_sold', 'po_sold', 'pt_sold', 'OTHER', 'Post-sale inquiry on sold item', 'OPEN', '${nowIso}', '${nowIso}'),
        ('prep_disp', 'mem_w4_buyer', 'BUYER', 'pl_disp', 'po_disp', 'pt_disp', 'NO_SHOW', 'Late response from counterparty', 'OPEN', '${nowIso}', '${nowIso}');
    `);

    // 1. Reopening a SOLD listing / COMPLETED trade must fail 409
    const reopenSold = await resolveAdminPeerReport(
      db,
      'prep_sold',
      { id: 'mem_w4_admin', name: 'Admin W4' },
      { status: 'RESOLVED_REOPEN_LISTING', admin_resolution: 'Should block SOLD reopen' }
    );
    assert.equal(reopenSold.ok, false);
    assert.equal(reopenSold.status, 409);
    assert.equal((sqlite.prepare('SELECT status FROM peer_listings WHERE id = ?').get('pl_sold') as any).status, 'SOLD');

    // 2. RESOLVED_CLOSED unsticks DISPUTED trade back to RESERVED (and extends expired hold)
    const closedDisp = await resolveAdminPeerReport(
      db,
      'prep_disp',
      { id: 'mem_w4_admin', name: 'Admin W4' },
      { status: 'RESOLVED_CLOSED', admin_resolution: 'Hai ben da thoa thuan tiep tuc.' }
    );
    assert.equal(closedDisp.ok, true);
    const dispTradeAfter = sqlite.prepare('SELECT status, hold_expires_at FROM peer_trades WHERE id = ?').get('pt_disp') as any;
    assert.equal(dispTradeAfter.status, 'RESERVED');
    assert.ok(String(dispTradeAfter.hold_expires_at) > nowIso, 'hold_expires_at must extend when previously expired');

    // Double resolve must return 409 REPORT_ALREADY_RESOLVED
    const replayClose = await resolveAdminPeerReport(
      db,
      'prep_disp',
      { id: 'mem_w4_admin', name: 'Admin W4' },
      { status: 'RESOLVED_MARK_COMPLETED', admin_resolution: 'Replay attempt' }
    );
    assert.equal(replayClose.ok, false);
    assert.equal(replayClose.status, 409);

    // 3. actOnPeerTrade invoked via trade_code MUST trigger expireStalePeerState and block expired hold
    const expAct = await actOnPeerTrade(
      db,
      'PT-EXP-01',
      'confirm_delivery',
      { id: 'mem_w4_seller', display_name: 'Seller W4' }
    );
    assert.equal(expAct.ok, false);
    assert.equal(expAct.status, 409);
    assert.equal((sqlite.prepare('SELECT status FROM peer_trades WHERE id = ?').get('pt_exp') as any).status, 'EXPIRED');

    // 4. Editing material fields on ACTIVE listing expires open PENDING offers
    const editRes = await updatePeerListing(
      db,
      'pl_edit',
      { id: 'mem_w4_seller', display_name: 'Seller W4' },
      { title: 'Changed Completely Bait Title', description: 'Altered specs after offer' }
    );
    assert.equal(editRes.ok, true);
    assert.equal((sqlite.prepare('SELECT status FROM peer_offers WHERE id = ?').get('po_pend') as any).status, 'EXPIRED');
  });

  // T2 (BL-29): Deal Hunter self-purchase, snapshot credential_mode, banned shop forfeit & PLATFORM_POOL canonical domain check
  await test('T2 (BL-29): Deal Hunter zeroes self-purchase/banned commission, honors click snapshot & blocks shortlinks in PLATFORM_POOL', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    applyMigration0088Idempotent(sqlite);
    seedMembersAndSellers(sqlite);
    await ensureDealHunterSchema(db);
    const nowIso = new Date().toISOString();

    sqlite.exec(`
      INSERT INTO system_settings (key, value, updated_at) VALUES
        ('wcg_marketplace_config_v1', '{"platform_wallet_enabled":true}', '${nowIso}'),
        ('wcg_deal_hunter_policy_v1', '${JSON.stringify({
          master_enabled: true,
          public_page_enabled: true,
          allow_seller_custom_keys: true,
          allow_cross_mall_in_subshop: true,
          mechanisms: {
            internal_shop_match: true,
            cross_platform_compare: true,
            core_cashback: true,
            hidden_vouchers: true,
            video_live_deals: true,
          },
          split_pct: { platform: 30, seller: 20, buyer_cashback: 50 },
        })}', '${nowIso}');

      INSERT INTO seller_deal_hunter_configs (
        seller_id, enabled, approval_status, admin_locked, credential_mode, encrypted_credentials_json
      ) VALUES
        ('sel_w4_main', 1, 'APPROVED', 0, 'PLATFORM_POOL', ''),
        ('sel_w4_sup', 1, 'APPROVED', 0, 'SELLER_CUSTOM', 'enc_dummy_secret');
    `);

    // 1. Shortlinks rejected in PLATFORM_POOL both in buildOutboundAffiliateLink & seller offers API, allowed in SELLER_CUSTOM
    assert.throws(
      () =>
        buildOutboundAffiliateLink({
          baseTargetUrl: 'https://s.shopee.vn/hijack123',
          clickCode: 'clk_1',
          platform: 'SHOPEE',
          credentialMode: 'PLATFORM_POOL',
          activeCredentials: {},
        }),
      /SHORTLINK_FORBIDDEN_IN_PLATFORM_POOL|shortlinks/i
    );
    const customShort = buildOutboundAffiliateLink({
      baseTargetUrl: 'https://s.shopee.vn/partnerOk1',
      clickCode: 'clk_2',
      platform: 'SHOPEE',
      credentialMode: 'SELLER_CUSTOM',
      activeCredentials: { shopee_affiliate_id: 'partner1' },
    });
    assert.ok(customShort.includes('s.shopee.vn/partnerOk1'));

    const sellerToken = await createSignedToken('mem_w4_seller', TEST_JWT_SECRET);
    const shortOfferRes = await sellerDealHunterOffersPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/deal-hunter/offers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
        body: JSON.stringify({
          platform: 'SHOPEE',
          title: 'Shortlink Injection Attempt',
          listed_price_vnd: 250000,
          target_url: 'https://fast.accesstrade.com.vn/deep_link/999?url=https://shopee.vn/item-i.1.2',
        }),
      }),
      env: { DB: db, JWT_SECRET: TEST_JWT_SECRET },
    } as any);
    assert.equal(shortOfferRes.status, 400);
    const shortOfferJson = (await shortOfferRes.json()) as any;
    assert.equal(shortOfferJson.code, 'SHORTLINK_FORBIDDEN_IN_PLATFORM_POOL');

    // 2. Seller self-purchase zeroes seller_commission_core (retaining buyer cashback in PLATFORM_POOL)
    const selfConv = await createPendingDealHunterConversion({
      db,
      provider: 'SHOPEE_OPENAPI',
      externalOrderId: 'W4_SELF_01',
      buyerMemberId: 'mem_w4_seller',
      contextSellerId: 'sel_w4_main',
      orderAmountVnd: 1000000,
      grossCommissionVnd: 100000,
    });
    assert.equal(selfConv.ok, true);
    assert.equal(selfConv.conversion.seller_commission_core, 0);
    assert.equal(selfConv.conversion.buyer_cashback_core, 50000);
    assert.equal(selfConv.conversion.platform_share_core, 50000);

    // 3. Click snapshot credential_mode = PLATFORM_POOL honored even if seller flips to SELLER_CUSTOM before webhook
    sqlite.exec(`
      INSERT INTO deal_hunter_clicks (
        click_code, buyer_member_id, context_seller_id, source_surface,
        input_platform, input_url, external_item_id, target_platform,
        credential_mode, listed_price_vnd, estimated_cashback_core, snapshot_split_json
      ) VALUES (
        'clk_snap_pool', 'mem_w4_buyer', 'sel_w4_main', 'SELLER_TAB',
        'SHOPEE', 'https://shopee.vn/item-i.1.2', '2', 'SHOPEE',
        'PLATFORM_POOL', 1000000, 50000, '${JSON.stringify({ platform: 30, seller: 20, buyer_cashback: 50 })}'
      );
      UPDATE seller_deal_hunter_configs
      SET credential_mode = 'SELLER_CUSTOM', encrypted_credentials_json = 'enc_flipped'
      WHERE seller_id = 'sel_w4_main';
    `);
    const snapConv = await createPendingDealHunterConversion({
      db,
      provider: 'SHOPEE_OPENAPI',
      externalOrderId: 'W4_SNAP_01',
      clickCode: 'clk_snap_pool',
      buyerMemberId: 'mem_w4_buyer',
      contextSellerId: 'sel_w4_main',
      orderAmountVnd: 1000000,
      grossCommissionVnd: 100000,
    });
    assert.equal(snapConv.ok, true);
    assert.equal(snapConv.conversion.credential_mode, 'PLATFORM_POOL');
    assert.equal(snapConv.conversion.buyer_cashback_core, 50000);

    // 4. Fraud-banned seller at settlement time forfeits seller_commission_core to platform (buyer still gets cashback)
    sqlite.exec(`UPDATE sellers SET fraud_banned = 1 WHERE id = 'sel_w4_main';`);
    const settleBanned = await settleDealHunterConversionAtomic(db, snapConv.conversion.id, 'APPROVE', 'admin_w4');
    assert.equal(settleBanned.ok, true);
    assert.equal(settleBanned.conversion.seller_commission_core, 0);
    assert.equal(settleBanned.conversion.platform_share_core, 50000);
    assert.equal((sqlite.prepare('SELECT available_balance_core FROM sellers WHERE id = ?').get('sel_w4_main') as any).available_balance_core, 500000);
    assert.equal((sqlite.prepare('SELECT balance FROM members WHERE id = ?').get('mem_w4_buyer') as any).balance, 5050000);
  });

  // T3 (BL-30): Giveaways atomic user cooldown & global cooldown inside db.batch()
  await test('T3 (BL-30): Giveaways enforce per-user & global cooldowns atomically under concurrent claimGiveawayD1 calls', async () => {
    const { db: rawDb, raw: sqlite } = createProdSchemaD1Harness();
    const db = serializeBatchDb(rawDb);
    applyMigration0088Idempotent(sqlite);
    seedMembersAndSellers(sqlite);
    const nowIso = new Date().toISOString();

    sqlite.exec(`
      INSERT INTO giveaways (
        id, title, game_slug, max_per_user, max_per_ip, cooldown_hours, cooldown_minutes,
        global_cooldown_seconds, last_global_claim_at, remaining_codes, total_codes, status
      ) VALUES (
        'gw_cd_1', 'Cooldown Giveaway', 'genshin', 5, 5, 0, 10,
        30, '', 3, 3, 'ACTIVE'
      );
      INSERT INTO giveaway_codes (id, giveaway_id, code_content, status) VALUES
        ('gwc_1', 'gw_cd_1', 'CD-CODE-1', 'AVAILABLE'),
        ('gwc_2', 'gw_cd_1', 'CD-CODE-2', 'AVAILABLE'),
        ('gwc_3', 'gw_cd_1', 'CD-CODE-3', 'AVAILABLE');
    `);

    const t0 = new Date(Date.now() - 120_000).toISOString();
    const [r1, r2] = await Promise.all([
      claimGiveawayD1(db, {
        claimId: 'clm_u_1',
        giveawayId: 'gw_cd_1',
        memberId: 'mem_w4_buyer',
        clientIp: '1.1.1.1',
        maxPerUser: 5,
        maxPerIp: 5,
        cooldownMinutes: 10,
        globalCooldownSeconds: 30,
        claimerDisplayName: 'Buyer1',
        nowIso: t0,
      }),
      claimGiveawayD1(db, {
        claimId: 'clm_u_2',
        giveawayId: 'gw_cd_1',
        memberId: 'mem_w4_buyer',
        clientIp: '1.1.1.2',
        maxPerUser: 5,
        maxPerIp: 5,
        cooldownMinutes: 10,
        globalCooldownSeconds: 30,
        claimerDisplayName: 'Buyer1',
        nowIso: new Date(Date.parse(t0) + 100).toISOString(),
      }),
    ]);
    assert.equal([r1.success, r2.success].filter(Boolean).length, 1);
    const failUser = r1.success ? r2 : r1;
    assert.equal(failUser.errorCode, 'COOLDOWN_ACTIVE');

    // Different member within globalCooldownSeconds (10s < 30s) blocked with GLOBAL_COOLDOWN_ACTIVE
    const rGlobalBlocked = await claimGiveawayD1(db, {
      claimId: 'clm_u_3',
      giveawayId: 'gw_cd_1',
      memberId: 'mem_w4_buyer2',
      clientIp: '1.1.1.3',
      maxPerUser: 5,
      maxPerIp: 5,
      cooldownMinutes: 10,
      globalCooldownSeconds: 30,
      claimerDisplayName: 'Buyer2',
      nowIso: new Date(Date.parse(t0) + 10_000).toISOString(),
    });
    assert.equal(rGlobalBlocked.success, false);
    assert.equal(rGlobalBlocked.errorCode, 'GLOBAL_COOLDOWN_ACTIVE');

    // Different member AFTER globalCooldownSeconds (35s >= 30s) succeeds cleanly
    const rGlobalOk = await claimGiveawayD1(db, {
      claimId: 'clm_u_4',
      giveawayId: 'gw_cd_1',
      memberId: 'mem_w4_buyer2',
      clientIp: '1.1.1.4',
      maxPerUser: 5,
      maxPerIp: 5,
      cooldownMinutes: 10,
      globalCooldownSeconds: 30,
      claimerDisplayName: 'Buyer2',
      nowIso,
    });
    assert.equal(rGlobalOk.success, true);
    assert.equal((sqlite.prepare('SELECT COUNT(*) AS cnt FROM giveaway_claims WHERE giveaway_id = ?').get('gw_cd_1') as any).cnt, 2);
  });

  // T4 (BL-31): Missions atomic approve quota & reject clawback/REVOKED code/resubmission_count
  await test('T4 (BL-31): Missions enforce atomic quota on approve, relative clawback & REVOKED pool code on reject', async () => {
    const { db: rawDb, raw: sqlite } = createProdSchemaD1Harness();
    const db = serializeBatchDb(rawDb);
    applyMigration0088Idempotent(sqlite);
    seedMembersAndSellers(sqlite);
    const pastSubIso = new Date(Date.now() - 180_000).toISOString();

    sqlite.exec(`
      INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES
        ('wcg_marketplace_config_v1', '{"platform_wallet_enabled":true}', '${pastSubIso}');

      INSERT INTO missions (id, title, reward_type, reward_value, quota, completed_count, max_resubmissions, resubmission_cooldown_seconds, allowed_domains, status) VALUES
        ('mis_wallet', 'Wallet Quota 1', 'WALLET_BALANCE', 25000, 1, 0, 2, 10, 'facebook.com', 'ACTIVE'),
        ('mis_code', 'Code Pool', 'CODE', 0, 5, 0, 2, 10, 'facebook.com', 'ACTIVE');

      INSERT INTO mission_submissions (id, mission_id, user_id, proof_link, status, resubmission_count, reviewed_at, created_at, updated_at) VALUES
        ('sub_w1', 'mis_wallet', 'mem_w4_buyer', 'https://facebook.com/p/1', 'PENDING', 0, '', '${pastSubIso}', '${pastSubIso}'),
        ('sub_w2', 'mis_wallet', 'mem_w4_buyer2', 'https://facebook.com/p/2', 'PENDING', 0, '', '${pastSubIso}', '${pastSubIso}'),
        ('sub_c1', 'mis_code', 'mem_w4_buyer', 'https://facebook.com/p/3', 'PENDING', 0, '', '${pastSubIso}', '${pastSubIso}');

      INSERT INTO mission_reward_pools (id, mission_id, code_content, status) VALUES
        ('mrp_1', 'mis_code', 'MISSION-SECRET-CODE-1', 'AVAILABLE');
    `);

    // 1. Concurrent approve against quota = 1 -> strictly 1 APPROVED, 1 fails
    const [a1, a2] = await Promise.all([
      executeApproveReward(db, 'sub_w1', 'admin_w4'),
      executeApproveReward(db, 'sub_w2', 'admin_w4'),
    ]);
    assert.equal([a1.success, a2.success].filter(Boolean).length, 1);
    assert.equal((sqlite.prepare('SELECT completed_count FROM missions WHERE id = ?').get('mis_wallet') as any).completed_count, 1);
    const approvedSubId = a1.success ? 'sub_w1' : 'sub_w2';
    const approvedUserId = a1.success ? 'mem_w4_buyer' : 'mem_w4_buyer2';
    assert.equal((sqlite.prepare('SELECT balance FROM members WHERE id = ?').get(approvedUserId) as any).balance, 5025000);

    // Simulate concurrent deposit +100000 BEFORE reject clawback -> relative deduction must preserve +100000!
    sqlite.prepare('UPDATE members SET balance = balance + 100000 WHERE id = ?').run(approvedUserId);
    const rejWallet = await executeRejectSubmission(db, approvedSubId, 'admin_w4', 'Deleted post after review');
    assert.equal(rejWallet.success, true);
    assert.equal((sqlite.prepare('SELECT balance FROM members WHERE id = ?').get(approvedUserId) as any).balance, 5100000);
    assert.equal((sqlite.prepare('SELECT resubmission_count FROM mission_submissions WHERE id = ?').get(approvedSubId) as any).resubmission_count, 0);

    // Advance past 10s resubmission cooldown before testing resubmission (resubmission_count: 0 -> 1 once)
    const pastCooldownIso = new Date(Date.now() - 30_000).toISOString();
    sqlite.prepare('UPDATE mission_submissions SET reviewed_at = ?, updated_at = ? WHERE id = ?').run(pastCooldownIso, pastCooldownIso, approvedSubId);

    // 2. Resubmit increments resubmission_count ONCE (0 -> 1)
    const tokenForApprovedUser = await createSignedToken(approvedUserId, TEST_JWT_SECRET);
    const resubRes = await missionSubmitPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/missions/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenForApprovedUser}` },
        body: JSON.stringify({ mission_id: 'mis_wallet', proof_link: 'https://facebook.com/p/resub' }),
      }),
      env: { DB: db, JWT_SECRET: TEST_JWT_SECRET },
    } as any);
    assert.equal(resubRes.status, 200);
    assert.equal((sqlite.prepare('SELECT resubmission_count FROM mission_submissions WHERE id = ?').get(approvedSubId) as any).resubmission_count, 1);

    // 3. Approve then reject CODE submission -> pool code becomes REVOKED (NOT AVAILABLE)
    const appCode = await executeApproveReward(db, 'sub_c1', 'admin_w4');
    assert.equal(appCode.success, true);
    const rejCode = await executeRejectSubmission(db, 'sub_c1', 'admin_w4', 'Fraud proof');
    assert.equal(rejCode.success, true);
    assert.equal((sqlite.prepare('SELECT status FROM mission_reward_pools WHERE id = ?').get('mrp_1') as any).status, 'REVOKED');
  });

  // T5 (BL-32): Reviews exclude REFUNDED orders, reject rating=0 (no || 5 coercion), sync products.rating_avg & compute true SQL aggregate >100 rows
  await test('T5 (BL-32): Reviews block refunded orders, reject rating=0, sync products rating & aggregate >100 rows', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    applyMigration0088Idempotent(sqlite);
    seedMembersAndSellers(sqlite);
    const nowIso = new Date().toISOString();

    sqlite.exec(`
      INSERT INTO products (id, title, slug, industry_id, product_type, original_price, current_price, stock_quantity, rating_avg, rating_count, is_active) VALUES
        ('prod_rev_1', 'Review Target Product', 'review-target-prod', 'gaming', 'digital', 100000, 100000, 5, 5.0, 0, 1),
        ('prod_rev_many', 'Many Reviews Product', 'many-reviews-prod', 'gaming', 'digital', 100000, 100000, 5, 5.0, 0, 1);

      INSERT INTO orders (id, order_code, user_id, member_id, customer_name, customer_phone, product_id, product_title, product_type, unit_price, quantity, subtotal_amount, total_amount, payment_status, status, escrow_status, delivered_codes, created_at) VALUES
        ('ord_ref_1', 'ORD-REF-1', 'mem_w4_buyer', 'mem_w4_buyer', 'Buyer', '0901', 'prod_rev_1', 'Review Target Product', 'digital', 100000, 1, 100000, 100000, 'PAID', 'REFUNDED', 'REFUNDED', '', '${nowIso}'),
        ('ord_ok_1', 'ORD-OK-1', 'mem_w4_buyer2', 'mem_w4_buyer2', 'Buyer2', '0902', 'prod_rev_1', 'Review Target Product', 'digital', 100000, 1, 100000, 100000, 'PAID', 'COMPLETED', 'RELEASED', 'KEY1', '${nowIso}');
    `);

    // 1. Refunded order CANNOT review even with payment_status = 'PAID'
    const refSummary = await getProductReviews(db, 'prod_rev_1', 'mem_w4_buyer');
    assert.equal(refSummary.hasPurchased, false);
    const refCreate = await createProductReview(db, {
      productId: 'prod_rev_1',
      userId: 'mem_w4_buyer',
      rating: 5,
      comment: 'Should fail',
    });
    assert.equal(refCreate.success, false);
    assert.equal(refCreate.code, 'NOT_PURCHASED');

    // 2. Endpoint with rating: 0 MUST return 400 INVALID_RATING (never coerce 0 -> 5)
    const buyer2Token = await createSignedToken('mem_w4_buyer2', TEST_JWT_SECRET);
    const zeroRes = await productReviewsPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/products/prod_rev_1/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyer2Token}` },
        body: JSON.stringify({ rating: 0, comment: 'Bad zero attempt' }),
      }),
      env: { DB: db, JWT_SECRET: TEST_JWT_SECRET },
      params: { id: 'prod_rev_1' },
    } as any);
    assert.equal(zeroRes.status, 400);
    assert.equal(((await zeroRes.json()) as any).code, 'INVALID_RATING');

    // 3. Valid 4-star review approved & deleted syncs products.rating_avg and rating_count
    const okCreate = await createProductReview(db, {
      productId: 'prod_rev_1',
      userId: 'mem_w4_buyer2',
      userName: 'Buyer2',
      rating: 4,
      comment: 'Good product',
    });
    assert.equal(okCreate.success, true);
    const appRev = await approveReview(db, okCreate.review.id);
    assert.equal(appRev.success, true);
    const prodAfterApprove = sqlite.prepare('SELECT rating_avg, rating_count FROM products WHERE id = ?').get('prod_rev_1') as any;
    assert.equal(prodAfterApprove.rating_count, 1);
    assert.equal(prodAfterApprove.rating_avg, 4);

    await deleteReview(db, okCreate.review.id);
    const prodAfterDelete = sqlite.prepare('SELECT rating_avg, rating_count FROM products WHERE id = ?').get('prod_rev_1') as any;
    assert.equal(prodAfterDelete.rating_count, 0);
    assert.equal(prodAfterDelete.rating_avg, 5);

    // 4. 105 approved reviews compute true totalReviews=105 instead of capping at LIMIT 100
    const insertMany = sqlite.prepare(
      "INSERT INTO product_reviews (id, product_id, user_id, user_name, rating, comment, status, created_at) VALUES (?, 'prod_rev_many', ?, 'U', ?, 'ok', 'approved', ?)"
    );
    for (let i = 1; i <= 105; i++) {
      insertMany.run(`rev_m_${i}`, `mem_m_${i}`, i <= 5 ? 1 : 5, new Date(Date.now() + i * 1000).toISOString());
    }
    const manySummary = await getProductReviews(db, 'prod_rev_many');
    assert.equal(manySummary.totalReviews, 105);
    assert.equal(manySummary.reviews.length, 100);
    assert.equal(manySummary.starDistribution[1], 5);
    assert.equal(manySummary.starDistribution[5], 100);
  });

  // T6 (BL-33): Messaging self-chat block, cold room trust skip, Admin BUYER_ADMIN unblock parity
  await test('T6 (BL-33): Messaging blocks seller self-chat, skips penalty on 0-message cold room & lets Admin unblock BUYER_ADMIN', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    applyMigration0088Idempotent(sqlite);
    seedMembersAndSellers(sqlite);
    const nowIso = new Date().toISOString();

    // 1. Seller opening conversation with own owner_member_id returns 400 SELF_CHAT_NOT_ALLOWED
    const selfChatRes = await openOrCreateConversation(
      db,
      { role: 'SELLER', memberId: 'mem_w4_seller', sellerId: 'sel_w4_main', displayName: 'W4 Main Shop', isSuperAdminOwner: false },
      { buyerMemberId: 'mem_w4_seller' }
    );
    assert.equal(selfChatRes.ok, false);
    assert.equal(selfChatRes.status, 400);
    assert.equal(selfChatRes.error_code, 'SELF_CHAT_NOT_ALLOWED');

    // 2. Blocking cold room (0 BUYER messages) does NOT penalize buyer trust_score
    const coldConvRes = await openOrCreateConversation(
      db,
      { role: 'SELLER', memberId: 'mem_w4_seller', sellerId: 'sel_w4_main', displayName: 'W4 Main Shop', isSuperAdminOwner: false },
      { buyerMemberId: 'mem_w4_buyer' }
    );
    assert.equal(coldConvRes.ok, true);
    const coldBlockRes = await blockConversation(
      db,
      { role: 'SELLER', memberId: 'mem_w4_seller', sellerId: 'sel_w4_main', displayName: 'W4 Main Shop', isSuperAdminOwner: false },
      coldConvRes.data!.conversation.id,
      'Cold spam test'
    );
    assert.equal(coldBlockRes.ok, true);
    assert.equal(coldBlockRes.data?.trust_penalty_skipped, true);
    assert.equal((sqlite.prepare('SELECT trust_score FROM members WHERE id = ?').get('mem_w4_buyer') as any).trust_score, 75);

    // 3. Admin without canBlockUnblock (oversight disabled) can both block and unblock BUYER_ADMIN room
    sqlite.exec(`
      INSERT INTO chat_conversations (id, channel_type, participant_key, buyer_member_id, last_message_at, status, created_at, updated_at)
      VALUES ('conv_ba_w4', 'BUYER_ADMIN', 'BUYER_ADMIN:mem_w4_buyer', 'mem_w4_buyer', '${nowIso}', 'OPEN', '${nowIso}', '${nowIso}');
    `);
    const stdAdminActor = { role: 'ADMIN' as const, memberId: 'mem_w4_staff_admin', displayName: 'Staff Admin', isSuperAdminOwner: false };
    const blkAdmin = await blockConversation(db, stdAdminActor, 'conv_ba_w4', 'Temp mute');
    assert.equal(blkAdmin.ok, true);
    const unblkAdmin = await unblockConversation(db, stdAdminActor, 'conv_ba_w4', 'Restored');
    assert.equal(unblkAdmin.ok, true);
    assert.equal(unblkAdmin.data?.conversation.status, 'OPEN');
  });

  // T7 (BL-34): Daily reconciliation ignores DIRECT_* & post-release refunds/DealHunter; resolveAdminDispute('RELEASE') succeeds atomically
  await test('T7 (BL-34): Reconciliation handles DIRECT_*, post-release refund & DealHunter; resolveAdminDispute RELEASE closes DISPUTED atomically', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    applyMigration0088Idempotent(sqlite);
    seedMembersAndSellers(sqlite);
    const todayVn = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();

    sqlite.exec(`
      UPDATE sellers SET pending_balance_core = 100000, available_balance_core = 540000 WHERE id = 'sel_w4_main';

      INSERT INTO seller_orders (id, order_code, seller_id, buyer_member_id, product_id, product_name, price_core, fee_core, payment_method, payment_channel, status, created_at) VALUES
        ('so_direct_1', 'ORD-DIR-1', 'sel_w4_main', 'mem_w4_buyer', 'sp_d', 'Direct Item', 80000, 0, 'MOMO', 'DIRECT_MOMO', 'PAID', '${nowIso}'),
        ('so_disp_rel', 'ORD-DISP-1', 'sel_w4_main', 'mem_w4_buyer', 'sp_e', 'Disputed Item', 100000, 0, 'CORE', 'CORE', 'DISPUTED', '${nowIso}');

      INSERT INTO seller_disputes (id, order_id, buyer_member_id, seller_id, reason, status, created_at, updated_at) VALUES
        ('sdisp_w4_1', 'so_disp_rel', 'mem_w4_buyer', 'sel_w4_main', 'Test dispute', 'OPEN', '${nowIso}', '${nowIso}');

      INSERT INTO seller_ledger (id, seller_id, order_id, type, amount_core, balance_held_after, balance_available_after, balance_withdrawn_after, actor, reason, created_at) VALUES
        ('l_prev_rel_init', 'sel_w4_sup', 'ord_prev', 'HOLD', 50000, 50000, 0, 0, 'sys', 'Hold', '${nowIso}'),
        ('l_prev_rel_rel', 'sel_w4_sup', 'ord_prev', 'RELEASE', 50000, 0, 50000, 0, 'sys', 'Release', '${nowIso}'),
        ('l_prev_rel_ref', 'sel_w4_sup', 'ord_prev', 'REFUND', -20000, 0, 30000, 0, 'sys', 'Hoan tien sau giai ngan available', '${nowIso}'),
        ('l_dh_comm', 'sel_w4_sup', 'dh_1', 'DEAL_HUNTER_COMMISSION', 15000, 0, 45000, 0, 'sys', 'Deal Hunter commission', '${nowIso}'),
        ('l_main_hold', 'sel_w4_main', 'so_disp_rel', 'HOLD', 100000, 100000, 540000, 0, 'sys', 'Hold disputed', '${nowIso}'),
        ('l_main_adj', 'sel_w4_main', 'adj_1', 'ADJUST', 540000, 100000, 540000, 0, 'sys', 'Seed match', '${nowIso}');

      UPDATE sellers SET pending_balance_core = 0, available_balance_core = 45000 WHERE id = 'sel_w4_sup';
    `);

    const rec = await runDailyReconciliation(db, todayVn, 'test_w4');
    assert.equal(rec.exceptionCount, 0, `Unexpected reconciliation exceptions: ${JSON.stringify(rec.exceptions)}`);

    // Buyer self-confirm on DISPUTED MUST remain blocked
    const buyerBypass = await confirmReceivedAndRelease(db, 'so_disp_rel', 'mem_w4_buyer', 'customer_confirm', false);
    assert.equal(buyerBypass.success, false);

    // Admin resolveAdminDispute('RELEASE') succeeds atomically and closes seller_disputes
    const admRelease = await resolveAdminDispute(db, {
      orderId: 'so_disp_rel',
      resolution: 'RELEASE',
      adminId: 'mem_w4_admin',
      note: 'Seller delivered valid proof',
    });
    assert.equal(admRelease.success, true);
    assert.equal((sqlite.prepare('SELECT status FROM seller_orders WHERE id = ?').get('so_disp_rel') as any).status, 'COMPLETED');
    assert.equal((sqlite.prepare('SELECT status FROM seller_disputes WHERE id = ?').get('sdisp_w4_1') as any).status, 'RESOLVED_SELLER_RELEASE');
  });

  // T8 (BL-35): Voucher lowest-slot reuse, orders/create ignores client orderType, bundle cross-variant stock, watch rule reactivation limit
  await test('T8 (BL-35): Reuses lowest voucher slot, locks product_type on orders/create, aggregates bundle stock & watch rule cap', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    applyMigration0088Idempotent(sqlite);
    seedMembersAndSellers(sqlite);
    const nowIso = new Date().toISOString();
    const futureIso = new Date(Date.now() + 86_400_000).toISOString();

    sqlite.exec(`
      INSERT INTO vouchers (id, code, voucher_type, discount_type, discount_value, usage_limit, usage_count, is_active, scope_type, per_user_limit) VALUES
        ('v_slot', 'SLOT2TEST', 'GLOBAL', 'FIXED', 5000, 100, 1, 1, 'ALL', 2);
      INSERT INTO voucher_redemptions (id, order_id, code, member_id, discount_amount, voucher_id, slot_no) VALUES
        ('vr_2', 'ord_s2', 'SLOT2TEST', 'mem_w4_buyer', 5000, 'v_slot', 2);

      INSERT INTO seller_vouchers (id, seller_id, code, title, discount_type, discount_value, usage_limit, used_count, is_active, admin_status, per_user_limit) VALUES
        ('sv_slot', 'sel_w4_main', 'SSLOT2', 'Shop 2 Uses', 'FIXED', 5000, 100, 1, 1, 'APPROVED', 2);
      INSERT INTO seller_voucher_redemptions (id, voucher_id, voucher_code, seller_id, member_id, order_id, discount_core, slot_no, status) VALUES
        ('svr_2', 'sv_slot', 'SSLOT2', 'sel_w4_main', 'mem_w4_buyer', 'so_s2', 5000, 2, 'ACTIVE');

      INSERT INTO products (id, title, slug, industry_id, product_type, original_price, current_price, stock_quantity, is_active) VALUES
        ('prod_dig_spoof', 'Digital Pack', 'digital-pack', 'gaming', 'digital', 50000, 50000, 10, 1);

      INSERT INTO system_settings (key, value, updated_at) VALUES
        ('wcg_marketplace_config_v1', '{"platform_wallet_enabled":true}', '${nowIso}'),
        ('digital_feature.pick_bundle', '${JSON.stringify({ enabled: true, version: 1, config: { quote_ttl_minutes: 15, allow_voucher_stacking: false } })}', '${nowIso}'),
        ('digital_feature.digital_watch', '${JSON.stringify({ enabled: true, version: 1, config: { max_rules_per_user: 1, batch_limit: 50, email_enabled: false } })}', '${nowIso}');

      INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, product_type, status, fulfillment_mode, is_paused, stock_quantity) VALUES
        ('sp_bnd_1', 'sel_w4_main', 'valorant', 'Multi-Var Key', 'https://cdn.example.com/a.webp', 30000, 'digital', 'ACTIVE', 'AUTO_VAULT', 0, 2);

      INSERT INTO seller_codes (id, product_id, seller_id, code_encrypted, status) VALUES
        ('sc_b1', 'sp_bnd_1', 'sel_w4_main', 'enc_k1', 'IN_STOCK'),
        ('sc_b2', 'sp_bnd_1', 'sel_w4_main', 'enc_k2', 'IN_STOCK');

      INSERT INTO digital_bundle_campaigns (id, seller_id, title_vi, title_en, required_pick_count, discount_type, discount_value, max_uses_per_buyer, status, version) VALUES
        ('dbc_1', 'sel_w4_main', 'Bundle 3', 'Bundle 3', 3, 'PERCENT', 10, 5, 'ACTIVE', 1);
      INSERT INTO digital_bundle_items (id, campaign_id, seller_id, product_id, variant_key, max_qty_per_bundle, is_active) VALUES
        ('dbi_a', 'dbc_1', 'sel_w4_main', 'sp_bnd_1', 'var_a', 2, 1),
        ('dbi_b', 'dbc_1', 'sel_w4_main', 'sp_bnd_1', 'var_b', 2, 1);

      INSERT INTO digital_watch_rules (id, user_id, seller_id, product_id, variant_key, condition_type, target_price_core, status, last_condition_met, last_matched_epoch) VALUES
        ('dwr_active', 'mem_w4_buyer', 'sel_w4_main', 'sp_bnd_1', 'default', 'RESTOCK', NULL, 'ACTIVE', 1, 0),
        ('dwr_paused', 'mem_w4_buyer', 'sel_w4_main', 'sp_bnd_1', 'var_a', 'PRICE_DROP', 50000, 'PAUSED', 0, 0);
    `);

    // 1. Lowest unused slot (1) reused cleanly when slot 2 exists
    const platClaim = await claimPlatformVoucherSlot(db, {
      voucherId: 'v_slot',
      code: 'SLOT2TEST',
      memberId: 'mem_w4_buyer',
      orderId: 'ord_s1',
      discountAmount: 5000,
      perUserLimit: 2,
    });
    assert.equal(platClaim.ok, true);
    assert.equal((sqlite.prepare('SELECT slot_no FROM voucher_redemptions WHERE order_id = ?').get('ord_s1') as any).slot_no, 1);

    const shopClaim = await claimSellerVoucherSlot(db, {
      voucherId: 'sv_slot',
      code: 'SSLOT2',
      sellerId: 'sel_w4_main',
      memberId: 'mem_w4_buyer',
      orderId: 'so_s1',
      discountCore: 5000,
      perUserLimit: 2,
    });
    assert.equal(shopClaim.ok, true);
    assert.equal((sqlite.prepare('SELECT slot_no FROM seller_voucher_redemptions WHERE order_id = ?').get('so_s1') as any).slot_no, 1);

    // 2. Client orderType='physical' on digital product cannot spoof physical stock branch
    const buyerToken = await createSignedToken('mem_w4_buyer', TEST_JWT_SECRET);
    const spoofRes = await ordersCreatePost({
      request: new Request('https://universal-mall-shop.pages.dev/api/orders/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${buyerToken}`,
          'Idempotency-Key': 'w4_spoof_test_idem_0001',
        },
        body: JSON.stringify({
          productId: 'prod_dig_spoof',
          quantity: 1,
          expectedPrice: 50000,
          idempotencyKey: 'w4_spoof_test_idem_0001',
          orderType: 'physical',
          shippingName: 'Spoof Name',
          shippingPhone: '0912345678',
          shippingAddress: '123 Duong Le Loi',
          carrier: 'GHTK',
          shippingFee: 30000,
        }),
      }),
      env: { DB: db, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_MK_KEY },
    } as any);
    assert.equal(spoofRes.status, 400);
    assert.equal(((await spoofRes.json()) as any).code, 'OUT_OF_STOCK');

    // 3. Bundle quote sums quantities across variants sharing the same seller_codes product pool
    const bundleRes = await createDigitalBundleQuote(db, {
      campaignId: 'dbc_1',
      buyerId: 'mem_w4_buyer',
      selections: [
        { product_id: 'sp_bnd_1', variant_key: 'var_a', quantity: 2 },
        { product_id: 'sp_bnd_1', variant_key: 'var_b', quantity: 1 },
      ],
    });
    assert.equal(bundleRes.ok, false);
    assert.equal(bundleRes.status, 409);
    assert.equal(bundleRes.code, 'BUNDLE_INSUFFICIENT_STOCK');

    // 4. Watch rule blocks reactivating beyond max_rules_per_user, and when under limit recomputes last_condition_met
    const blockedReactivate = await updateWatchRule(db, 'mem_w4_buyer', 'dwr_paused', { status: 'ACTIVE' });
    assert.equal(blockedReactivate.ok, false);
    assert.equal(blockedReactivate.code, 'WATCH_LIMIT_REACHED');

    await updateWatchRule(db, 'mem_w4_buyer', 'dwr_active', { status: 'PAUSED' });
    const okReactivate = await updateWatchRule(db, 'mem_w4_buyer', 'dwr_paused', { status: 'ACTIVE', target_price_core: 40000 });
    assert.equal(okReactivate.ok, true);
    assert.equal(Number(okReactivate.rule.last_condition_met), 1);
  });

  // T9 (BL-36): Platform Telegram link-token atomic claim & unlink safe empty chat_id
  await test('T9 (BL-36): Telegram link token claims atomically & detaches old account; unlink with empty chat_id preserves others', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    applyMigration0088Idempotent(sqlite);
    seedMembersAndSellers(sqlite);
    const futureIso = new Date(Date.now() + 600_000).toISOString();

    sqlite.exec(`
      UPDATE members SET telegram_chat_id = '999001', telegram_username = 'olduser' WHERE id = 'mem_w4_buyer2';
      INSERT INTO telegram_link_tokens (token, user_id, expires_at) VALUES ('tok_atomic_1', 'mem_w4_buyer', '${futureIso}');
      INSERT INTO telegram_subscriptions (user_id, chat_id, game_slug, notify_types) VALUES
        ('mem_w4_buyer', 'web:mem_w4_buyer', 'genshin', 'new_code'),
        ('mem_w4_sup', '', 'valorant', 'new_code');
    `);

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true }), { status: 200 })) as any;
    try {
      const makeWebhookReq = () =>
        new Request('https://universal-mall-shop.pages.dev/api/telegram/webhook', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Telegram-Bot-Api-Secret-Token': TEST_TG_SECRET,
          },
          body: JSON.stringify({
            message: {
              chat: { id: 999001 },
              from: { id: 999001, username: 'newuser' },
              text: '/start link_tok_atomic_1',
            },
          }),
        });

      const w1 = await telegramWebhookPost({
        request: makeWebhookReq(),
        env: { DB: db, TELEGRAM_BOT_TOKEN: '123456:TESTTOKEN', TELEGRAM_WEBHOOK_SECRET: TEST_TG_SECRET },
      });
      assert.equal(w1.status, 200);
      assert.equal((sqlite.prepare('SELECT telegram_chat_id FROM members WHERE id = ?').get('mem_w4_buyer') as any).telegram_chat_id, '999001');
      assert.equal((sqlite.prepare('SELECT telegram_chat_id FROM members WHERE id = ?').get('mem_w4_buyer2') as any).telegram_chat_id, null);

      // Replay same link token MUST NOT succeed
      sqlite.prepare('UPDATE members SET telegram_chat_id = NULL WHERE id = ?').run('mem_w4_buyer');
      const w2 = await telegramWebhookPost({
        request: makeWebhookReq(),
        env: { DB: db, TELEGRAM_BOT_TOKEN: '123456:TESTTOKEN', TELEGRAM_WEBHOOK_SECRET: TEST_TG_SECRET },
      });
      assert.equal(w2.status, 200);
      assert.equal((sqlite.prepare('SELECT telegram_chat_id FROM members WHERE id = ?').get('mem_w4_buyer') as any).telegram_chat_id, null);

      // Unlink by mem_w4_buyer whose telegram_chat_id is empty MUST NOT delete mem_w4_sup's row where chat_id = ''
      const buyerToken = await createSignedToken('mem_w4_buyer', TEST_JWT_SECRET);
      const unlinkRes = await telegramUserPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/telegram/user', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ action: 'unlink' }),
        }),
        env: { DB: db, JWT_SECRET: TEST_JWT_SECRET },
      });
      assert.equal(unlinkRes.status, 200);
      assert.equal((sqlite.prepare('SELECT COUNT(*) AS cnt FROM telegram_subscriptions WHERE user_id = ?').get('mem_w4_buyer') as any).cnt, 0);
      assert.equal((sqlite.prepare('SELECT COUNT(*) AS cnt FROM telegram_subscriptions WHERE user_id = ?').get('mem_w4_sup') as any).cnt, 1);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  console.log(`\n🎉 Suite #75 PASSED (${passed}/9 checks)!`);
}

main().catch((err) => {
  console.error('❌ Suite #75 FAILED:', err);
  process.exit(1);
});
