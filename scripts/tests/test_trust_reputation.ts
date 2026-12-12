import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { ensureSchemaUpgrades } from '../../functions/services/d1_service';
import {
  ADMIN_ADJUST_MAX_DELTA,
  ADMIN_ADJUST_MIN_DELTA,
  applyPairCappedPositiveTrust,
  applyTrustScoreChange,
  clampTrustScore,
  evaluatePostpaidTrustEligibility,
  getTrustTierInfo,
  MEMBER_INITIAL_TRUST,
  PAIR_POSITIVE_CAP_30D,
  POSTPAID_MIN_TRUST_SCORE,
  resetTrustSchemaReadyForTests,
  SELLER_INITIAL_REPUTATION,
} from '../../functions/services/trust_service';
import { confirmReceivedAndRelease } from '../../functions/services/escrow_service';
import {
  blockConversation,
  getConversationContextItems,
  moderateHideMessage,
  resetMessagingSchemaReadyForTests,
  unblockConversation,
  updateMessagingOversightConfig,
} from '../../functions/services/messaging_service';
import {
  evaluateAndSweepBillingState,
  resetBillingSchemaReadyForTests,
  settleSubscriptionCycleFromSepay,
} from '../../functions/services/billing_service';
import { hasScope } from '../../functions/services/mission_service';
import { onRequestGet as adminConfigGet, onRequestPut as adminConfigPut } from '../../functions/api/admin/seller-config';
import { onRequestPost as moderateRatingPost } from '../../functions/api/admin/seller-ratings/[id]/moderate';
import { onRequestPost as resolveDisputePost } from '../../functions/api/admin/seller-disputes/[id]/resolve';
import { onRequestPost as singleOrderPost } from '../../functions/api/seller-orders/index';
import { onRequestGet as adminTrustGet, onRequestPost as adminTrustAdjustPost } from '../../functions/api/admin/trust';
import { onRequestGet as storePublicGet } from '../../functions/api/stores/[slug]/index';
import { onRequestPost as sellerRegisterPost } from '../../functions/api/seller/index';
import { handleAdminSellerSepayRequest } from '../../functions/api/admin/seller-sepay/index';
import { getClientTrustTier, resolveTrustScore } from '../../src/utils/trustTier';

interface CheckResult {
  name: string;
  pass: boolean;
  actual: unknown;
  expected: unknown;
}

const results: CheckResult[] = [];
function check(name: string, actual: unknown, expected: unknown) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  results.push({ name, pass, actual, expected });
}

async function mintEdgeSessionToken(userId: string, jwtSecret: string): Promise<string> {
  const timestamp = Date.now().toString(36);
  const random = 't1u2v3w4x5y6';
  const payload = `${userId}.${timestamp}.${random}`;
  const data = new TextEncoder().encode(`${payload}:${jwtSecret}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const sig = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .substring(0, 16);
  return `pine_edge_tok_${userId}_${timestamp}_${random}_${sig}`;
}

function createSqliteD1Adapter() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS system_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS members (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE,
      display_name TEXT NOT NULL DEFAULT '',
      email TEXT UNIQUE,
      password_hash TEXT,
      salt TEXT,
      role TEXT DEFAULT 'MEMBER',
      status TEXT DEFAULT 'ACTIVE',
      balance INTEGER DEFAULT 0,
      admin_scopes TEXT DEFAULT '',
      session_token TEXT,
      created_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS games (id TEXT PRIMARY KEY, slug TEXT UNIQUE, name TEXT, icon_url TEXT, created_at TEXT);
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      member_id TEXT,
      seller_id TEXT,
      total_amount INTEGER DEFAULT 0,
      status TEXT DEFAULT 'PROCESSING',
      escrow_status TEXT DEFAULT 'HELD',
      released_at TEXT,
      created_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS security_audit_logs (
      id TEXT PRIMARY KEY, actor_name TEXT, actor_email TEXT, actor_ip TEXT,
      action TEXT, target_id TEXT, severity TEXT, details TEXT, created_at TEXT
    );
  `);

  const normalizeBindings = (args: unknown[]) =>
    args.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));

  const db: any = {
    prepare(sql: string) {
      let bindings: unknown[] = [];
      return {
        bind(...args: unknown[]) {
          bindings = normalizeBindings(args);
          return this;
        },
        async run() {
          const stmt = sqlite.prepare(sql);
          const info = stmt.run(...(bindings as any[]));
          return {
            success: true,
            changes: Number(info.changes || 0),
            meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) },
          };
        },
        async first() {
          const stmt = sqlite.prepare(sql);
          return stmt.get(...(bindings as any[])) ?? null;
        },
        async all() {
          const stmt = sqlite.prepare(sql);
          return { success: true, results: stmt.all(...(bindings as any[])) };
        },
      };
    },
    async batch(stmts: any[]) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
  };
  return { sqlite, db };
}

async function main() {
  resetTrustSchemaReadyForTests();
  resetMessagingSchemaReadyForTests();
  resetBillingSchemaReadyForTests();

  const { sqlite, db } = createSqliteD1Adapter();
  await ensureSchemaUpgrades(db);

  const jwtSecret = 'trust_test_jwt_secret_key_1234567890';
  const nowIso = new Date().toISOString();

  // Seed buyer, normal admin, super admin, seller owner, API key
  await db.prepare(`INSERT INTO members (id, username, display_name, email, role, status, balance, created_at, updated_at) VALUES (?, ?, ?, ?, 'MEMBER', 'ACTIVE', 500000, ?, ?)`).bind('mem_buyer1', 'buyer1', 'Buyer One', 'buyer1@example.com', nowIso, nowIso).run();
  await db.prepare(`INSERT INTO members (id, username, display_name, email, role, status, balance, created_at, updated_at) VALUES (?, ?, ?, ?, 'MEMBER', 'ACTIVE', 500000, ?, ?)`).bind('mem_seller_owner', 'shopowner1', 'Shop Owner', 'owner1@example.com', nowIso, nowIso).run();
  await db.prepare(`INSERT INTO members (id, username, display_name, email, role, status, balance, created_at, updated_at) VALUES (?, ?, ?, ?, 'MEMBER', 'ACTIVE', 500000, ?, ?)`).bind('mem_new_owner', 'newowner', 'New Owner', 'newowner@example.com', nowIso, nowIso).run();
  await db.prepare(`INSERT INTO members (id, username, display_name, email, role, status, balance, created_at, updated_at) VALUES (?, ?, ?, ?, 'ADMIN', 'ACTIVE', 0, ?, ?)`).bind('mem_admin_std', 'stdadmin', 'Std Admin', 'stdadmin@example.com', nowIso, nowIso).run();
  await db.prepare(`INSERT INTO members (id, username, display_name, email, role, status, balance, created_at, updated_at) VALUES (?, ?, ?, ?, 'SUPER_ADMIN', 'ACTIVE', 0, ?, ?)`).bind('mem_super_admin', 'superadmin', 'Super Admin', 'superadmin@example.com', nowIso, nowIso).run();

  await db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, reputation_score, pending_balance_core, available_balance_core, withdrawn_balance_core, created_at, updated_at) VALUES (?, ?, ?, ?, 'ACTIVE', 80, 100000, 50000, 0, ?, ?)`).bind('sel_1', 'mem_seller_owner', 'Shop Trust Demo', 'shop-trust-demo', nowIso, nowIso).run();
  await db.prepare(`INSERT INTO members (id, username, display_name, email, role, status, balance, created_at, updated_at) VALUES (?, ?, ?, ?, 'MEMBER', 'ACTIVE', 0, ?, ?)`).bind('mem_zero_owner', 'zeroowner', 'Zero Owner', 'zeroowner@example.com', nowIso, nowIso).run();
  await db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, reputation_score, created_at, updated_at) VALUES (?, ?, ?, ?, 'ACTIVE', 0, ?, ?)`).bind('sel_zero', 'mem_zero_owner', 'Zero Score Shop', 'zero-score-shop', nowIso, nowIso).run();

  const buyerTok = await mintEdgeSessionToken('mem_buyer1', jwtSecret);
  const newOwnerTok = await mintEdgeSessionToken('mem_new_owner', jwtSecret);
  const stdAdminTok = await mintEdgeSessionToken('mem_admin_std', jwtSecret);
  const superAdminTok = await mintEdgeSessionToken('mem_super_admin', jwtSecret);

  // 1. Migration 0063 schema & initial defaults
  const trustCols = sqlite.prepare(`PRAGMA table_info(trust_score_logs)`).all() as any[];
  check('Migration 0063 creates trust_score_logs table', trustCols.length > 5, true);
  const buyerRow = await db.prepare(`SELECT trust_score FROM members WHERE id = 'mem_buyer1'`).first<any>();
  check('Default member trust_score is 70', buyerRow?.trust_score, MEMBER_INITIAL_TRUST);

  // 2. Seller registration starts at 75 & existing active seller untouched
  const regReq = new Request('https://example.com/api/seller', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${newOwnerTok}` },
    body: JSON.stringify({
      name: 'New Fresh Store',
      slug: 'new-fresh-store',
      bank_name: 'MB',
      bank_account: '0900000001',
      bank_account_name: 'NEW OWNER',
    }),
  });
  const regRes = await sellerRegisterPost({ request: regReq, env: { DB: db, JWT_SECRET: jwtSecret } } as any);
  check('POST /api/seller returns 201 for new seller', regRes.status, 201);
  const regStore = await db.prepare(`SELECT reputation_score FROM sellers WHERE slug = 'new-fresh-store'`).first<any>();
  check('New seller starts with reputation_score = 75', regStore?.reputation_score, SELLER_INITIAL_REPUTATION);
  const existingStore = await db.prepare(`SELECT reputation_score FROM sellers WHERE id = 'sel_1'`).first<any>();
  check('Existing active seller retains score 80', existingStore?.reputation_score, 80);

  // 3. UI helper nullish coalescing handles 0 score without falling back to 100
  check('resolveTrustScore preserves exact 0 score', resolveTrustScore(0, 75), 0);
  check('getClientTrustTier classifies 0 as HIGH_RISK', getClientTrustTier(0, 75).tier, 'HIGH_RISK');
  check('clampTrustScore clamps [0..100]', [clampTrustScore(-20), clampTrustScore(150)], [0, 100]);

  const zeroStoreRes = await storePublicGet({
    request: new Request('https://example.com/api/stores/zero-score-shop'),
    env: { DB: db },
    params: { slug: 'zero-score-shop' },
  } as any);
  const zeroStoreJson: any = await zeroStoreRes.json();
  check('GET /api/stores/:slug preserves 0 reputation_score', zeroStoreJson?.store?.reputation_score, 0);
  check('GET /api/stores/:slug returns HIGH_RISK tier for 0', zeroStoreJson?.store?.reputation_tier, 'HIGH_RISK');

  // 4. Idempotency + Anti-gaming min order & 30d pair cap
  const microOrder = await applyPairCappedPositiveTrust(db, {
    entityType: 'SELLER',
    entityId: 'sel_1',
    counterpartyId: 'mem_buyer1',
    delta: 1,
    reasonCode: 'ORDER_COMPLETED',
    reasonText: 'Micro order test',
    amountCore: 5000,
    idempotencyKey: 'micro_1',
  });
  check('Micro order (< 10,000 Core) skipped by anti-gaming guard', microOrder, {
    applied: false,
    skippedReason: 'BELOW_MIN_ORDER_CORE',
  });

  // 3 valid boosts within 30d succeed, 4th is capped
  for (let i = 1; i <= PAIR_POSITIVE_CAP_30D; i++) {
    const res = await applyPairCappedPositiveTrust(db, {
      entityType: 'SELLER',
      entityId: 'sel_1',
      counterpartyId: 'mem_buyer1',
      delta: 1,
      reasonCode: 'ORDER_COMPLETED',
      reasonText: `Order #${i}`,
      amountCore: 25000,
      idempotencyKey: `cap_order_${i}`,
    });
    check(`Pair cap boost #${i} succeeds`, res.applied, true);
  }
  const dupIdemp = await applyTrustScoreChange(db, {
    entityType: 'SELLER',
    entityId: 'sel_1',
    delta: 5,
    reasonCode: 'ORDER_COMPLETED',
    reasonText: 'Dup idempotency',
    counterpartyId: 'mem_buyer1',
    idempotencyKey: 'cap_order_1',
  });
  check('Duplicate idempotencyKey blocked cleanly', dupIdemp.duplicate, true);
  const fourthBoost = await applyPairCappedPositiveTrust(db, {
    entityType: 'SELLER',
    entityId: 'sel_1',
    counterpartyId: 'mem_buyer1',
    delta: 1,
    reasonCode: 'ORDER_COMPLETED',
    reasonText: 'Order #4 exceeds 30d cap',
    amountCore: 25000,
    idempotencyKey: 'cap_order_4',
  });
  check('4th positive boost within 30d blocked by pair cap', fourthBoost.skippedReason, 'PAIR_MONTHLY_CAP_REACHED');

  // 5. Escrow release boosts both Buyer (+1) & Seller (+1) cleanly with fresh buyer
  await db.prepare(`INSERT INTO members (id, username, display_name, email, role, status, balance, created_at, updated_at) VALUES (?, ?, ?, ?, 'MEMBER', 'ACTIVE', 200000, ?, ?)`).bind('mem_buyer2', 'buyer2', 'Buyer Two', 'buyer2@example.com', nowIso, nowIso).run();
  await db.prepare(`INSERT INTO seller_orders (id, order_code, seller_id, buyer_member_id, product_id, product_name, price_core, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'PAID', ?, ?)`).bind('so_rel_1', 'SO-REL-1', 'sel_1', 'mem_buyer2', 'prod_x', 'Product X', 30000, nowIso, nowIso).run();
  const relRes = await confirmReceivedAndRelease(db, 'so_rel_1', 'mem_buyer2', 'customer_confirm');
  check('confirmReceivedAndRelease succeeds', relRes.success, true);
  const sAfterRel = await db.prepare(`SELECT reputation_score FROM sellers WHERE id = 'sel_1'`).first<any>();
  const bAfterRel = await db.prepare(`SELECT trust_score FROM members WHERE id = 'mem_buyer2'`).first<any>();
  check('Escrow release increments seller score from 83 to 84', sAfterRel?.reputation_score, 84);
  check('Escrow release increments buyer2 score from 70 to 71', bAfterRel?.trust_score, 71);

  // 6. Seller rating moderation (+1 for 5*, -3 for 1*, idempotent re-moderation)
  await db.prepare(`INSERT INTO seller_orders (id, order_code, seller_id, buyer_member_id, product_id, product_name, price_core, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'COMPLETED', ?, ?)`).bind('so_rate_1', 'SO-RATE-1', 'sel_1', 'mem_buyer2', 'prod_x', 'Product X', 20000, nowIso, nowIso).run();
  await db.prepare(`INSERT INTO seller_orders (id, order_code, seller_id, buyer_member_id, product_id, product_name, price_core, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'COMPLETED', ?, ?)`).bind('so_rate_2', 'SO-RATE-2', 'sel_1', 'mem_buyer2', 'prod_x', 'Product X', 20000, nowIso, nowIso).run();
  await db.prepare(`INSERT INTO seller_ratings (id, seller_id, order_id, buyer_member_id, stars, comment, status, created_at) VALUES (?, ?, ?, ?, 5, 'Great!', 'PENDING', ?)`).bind('rat_5', 'sel_1', 'so_rate_1', 'mem_buyer2', nowIso).run();
  await db.prepare(`INSERT INTO seller_ratings (id, seller_id, order_id, buyer_member_id, stars, comment, status, created_at) VALUES (?, ?, ?, ?, 1, 'Broken!', 'PENDING', ?)`).bind('rat_1', 'sel_1', 'so_rate_2', 'mem_buyer2', nowIso).run();

  const mod5Res = await moderateRatingPost({
    request: new Request('https://example.com/api/admin/seller-ratings/rat_5/moderate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${stdAdminTok}` },
      body: JSON.stringify({ decision: 'APPROVED' }),
    }),
    env: { DB: db, JWT_SECRET: jwtSecret },
    params: { id: 'rat_5' },
  } as any);
  check('Moderating 5-star rating APPROVED returns 200', mod5Res.status, 200);
  check('Seller score bumped 84 -> 85 after 5-star review', (await db.prepare(`SELECT reputation_score FROM sellers WHERE id = 'sel_1'`).first<any>())?.reputation_score, 85);

  const mod1Res = await moderateRatingPost({
    request: new Request('https://example.com/api/admin/seller-ratings/rat_1/moderate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${stdAdminTok}` },
      body: JSON.stringify({ decision: 'APPROVED' }),
    }),
    env: { DB: db, JWT_SECRET: jwtSecret },
    params: { id: 'rat_1' },
  } as any);
  check('Moderating 1-star rating APPROVED returns 200', mod1Res.status, 200);
  check('Seller score dropped 85 -> 82 after 1-star review', (await db.prepare(`SELECT reputation_score FROM sellers WHERE id = 'sel_1'`).first<any>())?.reputation_score, 82);

  // 7. Dispute resolutions: REFUND (-6 + -3 no response), REJECT (Buyer -5)
  await db.prepare(`INSERT INTO seller_orders (id, order_code, seller_id, buyer_member_id, product_id, product_name, price_core, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'REPORTED', ?, ?)`).bind('so_disp_1', 'SO-DISP-1', 'sel_1', 'mem_buyer2', 'prod_x', 'Product X', 10000, nowIso, nowIso).run();
  await db.prepare(`INSERT INTO seller_disputes (id, order_id, seller_id, buyer_member_id, reason, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'Invalid code', 'OPEN', ?, ?)`).bind('disp_1', 'so_disp_1', 'sel_1', 'mem_buyer2', nowIso, nowIso).run();
  const dispRefundRes = await resolveDisputePost({
    request: new Request('https://example.com/api/admin/seller-disputes/disp_1/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${stdAdminTok}` },
      body: JSON.stringify({ decision: 'REFUND', note: 'Confirmed defective code' }),
    }),
    env: { DB: db, JWT_SECRET: jwtSecret },
    params: { id: 'disp_1' },
  } as any);
  check('Dispute REFUND returns 200', dispRefundRes.status, 200);
  check('Dispute REFUND + no seller_response penalizes seller -9 (82 -> 73)', (await db.prepare(`SELECT reputation_score FROM sellers WHERE id = 'sel_1'`).first<any>())?.reputation_score, 73);

  await db.prepare(`INSERT INTO seller_orders (id, order_code, seller_id, buyer_member_id, product_id, product_name, price_core, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'REPORTED', ?, ?)`).bind('so_disp_2', 'SO-DISP-2', 'sel_1', 'mem_buyer2', 'prod_x', 'Product X', 10000, nowIso, nowIso).run();
  await db.prepare(`INSERT INTO seller_disputes (id, order_id, seller_id, buyer_member_id, reason, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'Fake claim', 'OPEN', ?, ?)`).bind('disp_2', 'so_disp_2', 'sel_1', 'mem_buyer2', nowIso, nowIso).run();
  const dispRejectRes = await resolveDisputePost({
    request: new Request('https://example.com/api/admin/seller-disputes/disp_2/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${stdAdminTok}` },
      body: JSON.stringify({ decision: 'REJECT', note: 'Code was valid' }),
    }),
    env: { DB: db, JWT_SECRET: jwtSecret },
    params: { id: 'disp_2' },
  } as any);
  check('Dispute REJECT returns 200', dispRejectRes.status, 200);
  check('Dispute REJECT penalizes buyer2 -5 (71 -> 66)', (await db.prepare(`SELECT trust_score FROM members WHERE id = 'mem_buyer2'`).first<any>())?.trust_score, 66);

  // 8. Chat block & moderate + partner_trust context
  await db.prepare(`INSERT INTO chat_conversations (id, channel_type, participant_key, buyer_member_id, seller_id, last_message_at, status, created_at, updated_at) VALUES ('conv_trust_1', 'BUYER_SELLER', 'BUYER_SELLER:mem_buyer2:sel_1', 'mem_buyer2', 'sel_1', ?, 'OPEN', ?, ?)`).bind(nowIso, nowIso, nowIso).run();
  await db.prepare(`INSERT INTO chat_messages (id, conversation_id, sender_member_id, sender_role, sender_display_name, message_type, body, created_at) VALUES (901, 'conv_trust_1', 'mem_buyer2', 'BUYER', 'Buyer Two', 'TEXT', 'spam link', ?)`).bind(nowIso).run();

  const ctxSeller = await getConversationContextItems(db, { role: 'SELLER', memberId: 'mem_seller_owner', sellerId: 'sel_1', isSuperAdminOwner: false }, 'conv_trust_1');
  check('Chat context exposes buyer partner_trust score 66 to seller', ctxSeller.data?.partner_trust?.score, 66);
  const ctxBuyer = await getConversationContextItems(db, { role: 'BUYER', memberId: 'mem_buyer2', isSuperAdminOwner: false }, 'conv_trust_1');
  check('Chat context exposes seller partner_trust score 73 to buyer', ctxBuyer.data?.partner_trust?.score, 73);

  const blockRes = await blockConversation(db, { role: 'SELLER', memberId: 'mem_seller_owner', sellerId: 'sel_1', isSuperAdminOwner: false }, 'conv_trust_1', 'Spamming');
  check('Seller block conversation returns ok', blockRes.ok, true);
  check('Seller blocking chat reduces buyer2 trust -3 (66 -> 63)', (await db.prepare(`SELECT trust_score FROM members WHERE id = 'mem_buyer2'`).first<any>())?.trust_score, 63);

  // Double block while already BLOCKED -> no-op
  const blockAgainWhileBlocked = await blockConversation(db, { role: 'SELLER', memberId: 'mem_seller_owner', sellerId: 'sel_1', isSuperAdminOwner: false }, 'conv_trust_1', 'Still blocked');
  check('Blocking while already BLOCKED is no-op and keeps buyer2 at 63', [blockAgainWhileBlocked.ok, (await db.prepare(`SELECT trust_score FROM members WHERE id = 'mem_buyer2'`).first<any>())?.trust_score], [true, 63]);

  // Anti-farming loop: Seller unlocks then re-blocks within 30d -> NO second -3 penalty!
  const unblockLoop = await unblockConversation(db, { role: 'SELLER', memberId: 'mem_seller_owner', sellerId: 'sel_1', isSuperAdminOwner: false }, 'conv_trust_1', 'Test unblock');
  check('Seller unblock succeeds before re-block loop check', unblockLoop.ok, true);
  const reblockRes = await blockConversation(db, { role: 'SELLER', memberId: 'mem_seller_owner', sellerId: 'sel_1', isSuperAdminOwner: false }, 'conv_trust_1', 'Loop block attempt');
  check('Re-block in 30d loop skips penalty and preserves buyer2 trust at 63', [reblockRes.ok, reblockRes.data?.trust_penalty_skipped, (await db.prepare(`SELECT trust_score FROM members WHERE id = 'mem_buyer2'`).first<any>())?.trust_score], [true, true, 63]);

  await updateMessagingOversightConfig(
    db,
    { role: 'ADMIN', memberId: 'mem_super_admin', displayName: 'Super Admin', isSuperAdminOwner: true },
    { enabled: true, adminPermissions: { canViewAllBuyerSeller: true, canBlockUnblock: true, canModerateHide: true } }
  );
  const modMsgRes = await moderateHideMessage(db, { role: 'ADMIN', memberId: 'mem_super_admin', displayName: 'Super Admin', isSuperAdminOwner: true }, 'conv_trust_1', 901, 'Phishing link');
  check('Super Admin moderateHideMessage returns ok', modMsgRes.ok, true);
  check('Moderated message reduces buyer2 trust -8 (63 -> 55)', (await db.prepare(`SELECT trust_score FROM members WHERE id = 'mem_buyer2'`).first<any>())?.trust_score, 55);

  // 9. POSTPAID_DAILY trust gate (< 60 blocked with HTTP 403 POSTPAID_TRUST_THRESHOLD_REQUIRED)
  await db.prepare(`INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES ('wcg_marketplace_config_v1', '{"platform_wallet_enabled":true}', ?)`).bind(nowIso).run();
  await db.prepare(`INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, status, product_type, fulfillment_mode, stock_quantity, billing_mode, billing_interval_hours, billing_unit_price_core, created_at, updated_at) VALUES ('prod_postpaid_1', 'sel_1', 'proxy', 'Postpaid Proxy Daily', '/assets/placeholder.webp', 10000, 'APPROVED', 'digital', 'MANUAL_SERVICE', 5, 'POSTPAID_DAILY', 24, 5000, ?, ?)`).bind(nowIso, nowIso).run();
  const gate55 = await evaluatePostpaidTrustEligibility(db, 'mem_buyer2');
  check('evaluatePostpaidTrustEligibility denies buyer2 at score 55', gate55.allowed, false);
  const blockedPostpaidRes = await singleOrderPost({
    request: new Request('https://example.com/api/seller-orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerTok}` },
      body: JSON.stringify({ product_id: 'prod_postpaid_1' }),
    }),
    env: { DB: db, JWT_SECRET: jwtSecret },
  } as any);
  // buyer1 has 70 (allowed for trust gate -> proceeds to SePay check which is 400); buyer2 has 55 -> 403!
  const b2Tok = await mintEdgeSessionToken('mem_buyer2', jwtSecret);
  const blockedPostpaidB2 = await singleOrderPost({
    request: new Request('https://example.com/api/seller-orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${b2Tok}` },
      body: JSON.stringify({ product_id: 'prod_postpaid_1' }),
    }),
    env: { DB: db, JWT_SECRET: jwtSecret },
  } as any);
  const blockedB2Json: any = await blockedPostpaidB2.json();
  check('POST /api/seller-orders blocks POSTPAID_DAILY when trust < 60 with 403', blockedPostpaidB2.status, 403);
  check('Blocked response code is POSTPAID_TRUST_THRESHOLD_REQUIRED', blockedB2Json?.code, 'POSTPAID_TRUST_THRESHOLD_REQUIRED');
  check('Buyer1 at 70 passes trust gate and reaches SePay check (status 400, not 403)', blockedPostpaidRes.status, 400);

  // 10. Daily billing overdue cut sweep penalizes buyer -12
  const overdueAt = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
  await db.prepare(`INSERT INTO seller_billing_subscriptions (id, seller_id, buyer_member_id, product_id, origin_order_code, billing_mode, interval_hours, unit_price_core, grace_minutes, status, current_period_start, current_period_end, next_due_at, created_at, updated_at) VALUES ('sub_ov_1', 'sel_1', 'mem_buyer1', 'prod_postpaid_1', 'ORD-OV-1', 'POSTPAID_DAILY', 24, 5000, 15, 'ACTIVE', ?, ?, ?, ?, ?)`).bind(overdueAt, overdueAt, overdueAt, nowIso, nowIso).run();
  await db.prepare(`INSERT INTO seller_billing_cycles (id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd, invoice_memo_code, period_start, period_end, due_at, status, created_at, updated_at) VALUES ('cyc_ov_1', 'sub_ov_1', 'sel_1', 'mem_buyer1', 2, 5000, 'SUB-QR-TEST1', ?, ?, ?, 'PENDING', ?, ?)`).bind(overdueAt, overdueAt, overdueAt, nowIso, nowIso).run();
  await evaluateAndSweepBillingState(db, {});
  check('Overdue billing sweep penalizes buyer1 -12 (70 -> 58)', (await db.prepare(`SELECT trust_score FROM members WHERE id = 'mem_buyer1'`).first<any>())?.trust_score, 58);

  // 11. Admin Direct SePay Lock penalizes seller -15
  await db.prepare(`INSERT INTO seller_sepay_configs (seller_id, is_enabled, admin_locked, bank_name, account_number, account_holder, webhook_key_hash, created_at, updated_at) VALUES ('sel_1', 1, 0, 'MB', '0900000002', 'SHOP TRUST', 'hash123', ?, ?)`).bind(nowIso, nowIso).run();
  const lockRes = await handleAdminSellerSepayRequest(
    {
      request: new Request('https://example.com/api/admin/seller-sepay/sel_1/lock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superAdminTok}` },
        body: JSON.stringify({ locked: true, reason: 'Suspicious SePay activity' }),
      }),
      env: { DB: db, JWT_SECRET: jwtSecret },
    } as any,
    ['sel_1', 'lock']
  );
  check('Admin Direct SePay lock returns 200', lockRes.status, 200);
  check('Direct SePay admin lock penalizes seller -15 (73 -> 58)', (await db.prepare(`SELECT reputation_score FROM sellers WHERE id = 'sel_1'`).first<any>())?.reputation_score, 58);

  const dupLockRes = await handleAdminSellerSepayRequest(
    {
      request: new Request('https://example.com/api/admin/seller-sepay/sel_1/lock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superAdminTok}` },
        body: JSON.stringify({ locked: true, reason: 'Duplicate click check' }),
      }),
      env: { DB: db, JWT_SECRET: jwtSecret },
    } as any,
    ['sel_1', 'lock']
  );
  const dupLockJson: any = await dupLockRes.json();
  check('Duplicate Admin Direct SePay lock skips -15 penalty', [dupLockRes.status, dupLockJson?.already_locked, dupLockJson?.trust_penalty_skipped, (await db.prepare(`SELECT reputation_score FROM sellers WHERE id = 'sel_1'`).first<any>())?.reputation_score], [200, true, true, 58]);

  // 12. Admin Trust API RBAC (Option A: 401 unauth, 403 std ADMIN on adjust, 200 SUPER_ADMIN) & Rule 8 static wiring check
  const unauthGet = await adminTrustGet({
    request: new Request('https://example.com/api/admin/trust?entity_type=SELLER&entity_id=sel_1'),
    env: { DB: db, JWT_SECRET: jwtSecret },
  } as any);
  check('Unauthenticated GET /api/admin/trust fails closed 401', unauthGet.status, 401);

  const stdRead = await adminTrustGet({
    request: new Request('https://example.com/api/admin/trust?entity_type=SELLER&entity_id=sel_1', {
      headers: { Authorization: `Bearer ${stdAdminTok}` },
    }),
    env: { DB: db, JWT_SECRET: jwtSecret },
  } as any);
  const stdReadJson: any = await stdRead.json();
  check('Standard ADMIN GET /api/admin/trust?entity_type=SELLER allowed (200)', stdRead.status, 200);
  check('Admin Trust GET returns entity summary score 58', stdReadJson?.entity_summary?.score, 58);

  const stdAdjust = await adminTrustAdjustPost({
    request: new Request('https://example.com/api/admin/trust/adjust', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${stdAdminTok}` },
      body: JSON.stringify({ entity_type: 'SELLER', entity_id: 'sel_1', delta: 20, reason: 'Should be rejected' }),
    }),
    env: { DB: db, JWT_SECRET: jwtSecret },
  } as any);
  check('Standard ADMIN without TRUST_MANAGE blocked from POST /api/admin/trust/adjust (403)', stdAdjust.status, 403);

  const superAdjust = await adminTrustAdjustPost({
    request: new Request('https://example.com/api/admin/trust/adjust', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superAdminTok}` },
      body: JSON.stringify({ entity_type: 'SELLER', entity_id: 'sel_1', delta: 12, reason: 'Manual audit recovery' }),
    }),
    env: { DB: db, JWT_SECRET: jwtSecret },
  } as any);
  const superAdjustJson: any = await superAdjust.json();
  check('SUPER_ADMIN POST /api/admin/trust/adjust succeeds (200)', superAdjust.status, 200);
  check('Seller score adjusted 58 -> 70', superAdjustJson?.score_after, 70);

  // Rule 8 check
  check('hasScope grants TRUST_MANAGE only to TRUST_MANAGE/ADMIN_FULL', [
    hasScope('MARKETPLACE_MANAGE', 'TRUST_MANAGE'),
    hasScope('TRUST_MANAGE', 'TRUST_MANAGE'),
    hasScope('ADMIN_FULL', 'TRUST_MANAGE'),
  ], [false, true, true]);
  const apiKeysSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'admin', 'modules', 'ApiKeysModule.tsx'), 'utf8');
  const workerSrc = fs.readFileSync(path.join(process.cwd(), 'functions', '_worker.ts'), 'utf8');
  check('ApiKeysModule registers TRUST_MANAGE in ALL_API_SCOPES (Rule 8)', apiKeysSrc.includes("id: 'TRUST_MANAGE'"), true);
  check('_worker.ts registers /api/admin/trust & /api/admin/trust/adjust', workerSrc.includes("'/api/admin/trust/adjust'"), true);
  check('POSTPAID_MIN_TRUST_SCORE matches 60', POSTPAID_MIN_TRUST_SCORE, 60);
  check('ADMIN_ADJUST delta unified to [-50, 50]', [ADMIN_ADJUST_MIN_DELTA, ADMIN_ADJUST_MAX_DELTA], [-50, 50]);

  const overDeltaAdjust = await adminTrustAdjustPost({
    request: new Request('https://example.com/api/admin/trust/adjust', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superAdminTok}` },
      body: JSON.stringify({ entity_type: 'SELLER', entity_id: 'sel_1', delta: 60, reason: 'Exceeds max 50' }),
    }),
    env: { DB: db, JWT_SECRET: jwtSecret },
  } as any);
  check('POST /api/admin/trust/adjust rejects delta 60 with 400 matching [-50, 50]', overDeltaAdjust.status, 400);

  // 13. Cross-space self-dealing blocked + Rating missing order fails closed + Atomic parallel pair cap + Configurable Billing threshold
  const selfDealingSeller = await applyPairCappedPositiveTrust(db, {
    entityType: 'SELLER',
    entityId: 'sel_1',
    counterpartyId: 'mem_seller_owner',
    delta: 1,
    reasonCode: 'ORDER_COMPLETED',
    reasonText: 'Self deal attempt',
    amountCore: 50000,
    idempotencyKey: 'self_deal_seller_1',
  });
  check('Owner cannot boost own shop (SELF_DEALING_BLOCKED)', selfDealingSeller.skippedReason, 'SELF_DEALING_BLOCKED');

  const selfDealingBuyer = await applyPairCappedPositiveTrust(db, {
    entityType: 'MEMBER',
    entityId: 'mem_seller_owner',
    counterpartyId: 'sel_1',
    delta: 1,
    reasonCode: 'ORDER_COMPLETED',
    reasonText: 'Self deal buyer attempt',
    amountCore: 50000,
    idempotencyKey: 'self_deal_buyer_1',
  });
  check('Owner cannot boost own member score via own shop (SELF_DEALING_BLOCKED)', selfDealingBuyer.skippedReason, 'SELF_DEALING_BLOCKED');

  await db.prepare(`INSERT INTO seller_ratings (id, seller_id, order_id, buyer_member_id, stars, comment, status, created_at) VALUES (?, ?, ?, ?, 5, 'No real order', 'PENDING', ?)`).bind('rat_no_order', 'sel_1', 'missing_order_xyz', 'mem_buyer2', nowIso).run();
  const scoreBeforeNoOrder = (await db.prepare(`SELECT reputation_score FROM sellers WHERE id = 'sel_1'`).first<any>())?.reputation_score;
  await moderateRatingPost({
    request: new Request('https://example.com/api/admin/seller-ratings/rat_no_order/moderate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${stdAdminTok}` },
      body: JSON.stringify({ decision: 'APPROVED' }),
    }),
    env: { DB: db, JWT_SECRET: jwtSecret },
    params: { id: 'rat_no_order' },
  } as any);
  check('Rating with non-existent order fails closed (score unchanged)', (await db.prepare(`SELECT reputation_score FROM sellers WHERE id = 'sel_1'`).first<any>())?.reputation_score, scoreBeforeNoOrder);

  // Concurrent atomic pair-cap (5 simultaneous boosts -> only 3 applied!)
  await db.prepare(`INSERT INTO members (id, username, display_name, email, role, status, balance, created_at, updated_at) VALUES ('mem_conc', 'concbuyer', 'Conc Buyer', 'conc@example.com', 'MEMBER', 'ACTIVE', 100000, ?, ?)`).bind(nowIso, nowIso).run();
  await db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, reputation_score, created_at, updated_at) VALUES ('sel_conc', 'mem_conc', 'Conc Shop', 'conc-shop', 'ACTIVE', 75, ?, ?)`).bind(nowIso, nowIso).run();
  // Create non-owner buyer for concurrent test
  await db.prepare(`INSERT INTO members (id, username, display_name, email, role, status, balance, created_at, updated_at) VALUES ('mem_conc_b', 'concbuyer2', 'Conc Buyer2', 'conc2@example.com', 'MEMBER', 'ACTIVE', 100000, ?, ?)`).bind(nowIso, nowIso).run();
  const concResults = await Promise.all(
    [1, 2, 3, 4, 5].map((n) =>
      applyPairCappedPositiveTrust(db, {
        entityType: 'SELLER',
        entityId: 'sel_conc',
        counterpartyId: 'mem_conc_b',
        delta: 1,
        reasonCode: 'ORDER_COMPLETED',
        reasonText: `Concurrent order ${n}`,
        amountCore: 50000,
        idempotencyKey: `conc_ord_${n}`,
      })
    )
  );
  const concApplied = concResults.filter((r) => r.applied).length;
  check('Parallel 5 boosts capped atomically at 3 (no TOCTOU)', [concApplied, (await db.prepare(`SELECT reputation_score FROM sellers WHERE id = 'sel_conc'`).first<any>())?.reputation_score], [3, 78]);

  // Dynamic Admin config for trust_min_order_core & trust_daily_billing_min_vnd (default 10000)
  const cfgGetRes = await adminConfigGet({
    request: new Request('https://example.com/api/admin/seller-config', { headers: { Authorization: `Bearer ${stdAdminTok}` } }),
    env: { DB: db, JWT_SECRET: jwtSecret },
  } as any);
  const cfgGetJson: any = await cfgGetRes.json();
  check('Marketplace config defaults trust thresholds to 10000', [cfgGetJson?.config?.trust_min_order_core, cfgGetJson?.config?.trust_daily_billing_min_vnd], [10000, 10000]);

  await db.prepare(`INSERT INTO seller_billing_subscriptions (id, seller_id, buyer_member_id, product_id, origin_order_code, billing_mode, interval_hours, unit_price_core, grace_minutes, status, current_period_start, current_period_end, next_due_at, created_at, updated_at) VALUES ('sub_dyn_1', 'sel_1', 'mem_conc_b', 'prod_postpaid_1', 'ORD-DYN-1', 'PREPAID_CYCLE', 24, 5000, 60, 'ACTIVE', ?, ?, ?, ?, ?)`).bind(nowIso, nowIso, nowIso, nowIso, nowIso).run();
  await db.prepare(`INSERT INTO seller_billing_cycles (id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd, invoice_memo_code, period_start, period_end, due_at, status, created_at, updated_at) VALUES ('cyc_dyn_2', 'sub_dyn_1', 'sel_1', 'mem_conc_b', 2, 5000, 'SUBQRDYN2', ?, ?, ?, 'PENDING', ?, ?)`).bind(nowIso, nowIso, nowIso, nowIso, nowIso).run();
  const fakeSepayCfg: any = { seller_id: 'sel_1', account_number: '0900000002', account_holder: 'SHOP', bank_name: 'MB', is_enabled: 1, admin_locked: 0 };

  await settleSubscriptionCycleFromSepay(db, {}, fakeSepayCfg, { sellerId: 'sel_1', sepayTxId: 'tx_dyn_2', gateway: 'MB', accountNumber: '0900000002', amount: 5000, content: 'SUBQRDYN2' }, 'SUBQRDYN2');
  check('Daily billing 5,000 VND < default 10,000 VND does NOT add trust point', (await db.prepare(`SELECT trust_score FROM members WHERE id = 'mem_conc_b'`).first<any>())?.trust_score, 70);

  const cfgPutRes = await adminConfigPut({
    request: new Request('https://example.com/api/admin/seller-config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${stdAdminTok}` },
      body: JSON.stringify({ trust_daily_billing_min_vnd: 4000, trust_min_order_core: 10000 }),
    }),
    env: { DB: db, JWT_SECRET: jwtSecret },
  } as any);
  check('PUT /api/admin/seller-config updates trust_daily_billing_min_vnd = 4000', cfgPutRes.status, 200);

  await db.prepare(`INSERT INTO seller_billing_subscriptions (id, seller_id, buyer_member_id, product_id, origin_order_code, billing_mode, interval_hours, unit_price_core, grace_minutes, status, current_period_start, current_period_end, next_due_at, created_at, updated_at) VALUES ('sub_dyn_2', 'sel_1', 'mem_conc_b', 'prod_postpaid_1', 'ORD-DYN-2', 'PREPAID_CYCLE', 24, 5000, 60, 'ACTIVE', ?, ?, ?, ?, ?)`).bind(nowIso, nowIso, nowIso, nowIso, nowIso).run();
  await db.prepare(`INSERT INTO seller_billing_cycles (id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd, invoice_memo_code, period_start, period_end, due_at, status, created_at, updated_at) VALUES ('cyc_dyn_3', 'sub_dyn_2', 'sel_1', 'mem_conc_b', 2, 5000, 'SUBQRDYN3', ?, ?, ?, 'PENDING', ?, ?)`).bind(nowIso, nowIso, nowIso, nowIso, nowIso).run();
  await settleSubscriptionCycleFromSepay(db, {}, fakeSepayCfg, { sellerId: 'sel_1', sepayTxId: 'tx_dyn_3', gateway: 'MB', accountNumber: '0900000002', amount: 5000, content: 'SUBQRDYN3' }, 'SUBQRDYN3');
  check('After Admin lowers daily billing threshold to 4,000, 5,000 VND renewal earns +1 trust', (await db.prepare(`SELECT trust_score FROM members WHERE id = 'mem_conc_b'`).first<any>())?.trust_score, 71);

  check('Tier boundaries accurate', [
    getTrustTierInfo(90).tier,
    getTrustTierInfo(75).tier,
    getTrustTierInfo(70).tier,
    getTrustTierInfo(60).tier,
    getTrustTierInfo(59).tier,
    getTrustTierInfo(40).tier,
    getTrustTierInfo(39).tier,
    getTrustTierInfo(0).tier,
  ], ['DIAMOND', 'TRUSTED', 'STANDARD', 'STANDARD', 'WARNING', 'WARNING', 'HIGH_RISK', 'HIGH_RISK']);

  let failed = 0;
  for (const r of results) {
    if (r.pass) {
      console.log(`PASS: ${r.name}`);
    } else {
      failed++;
      console.error(`FAIL: ${r.name} | expected=${JSON.stringify(r.expected)} | actual=${JSON.stringify(r.actual)}`);
    }
  }
  console.log(`\nSUMMARY: ${results.length - failed}/${results.length} checks passed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('FATAL TEST ERROR:', err);
  process.exit(1);
});
