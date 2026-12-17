/**
 * Automated End-to-End & Invariant Verification Suite — Zero-Fee Peer Direct Market (0 VND Platform Fee v1)
 *
 * Covers ALL T01–T12 requirements from ke_hoach_universal_mall_mua_ban_truc_tiep_05_12.md:
 * - T01: Public/owner/stranger visibility & RBAC (401/403/404 boundaries + admin scope gates)
 * - T02: Strict integer VND validation (1,000..500,000,000), nullable shipping fee, rejection of bad types/decimals/negatives
 * - T03: Concurrent accept race (Promise.all 2 offers on 1 listing -> 1 winner 200 RESERVED, 1 loser 409 LISTING_ALREADY_RESERVED, partial unique index)
 * - T04: Idempotent double-accept of same offer (returns same trade.id / trade_code) & idempotent resend_card
 * - T05: Expired offer (lazy server clock), countered offer, rejected offer, withdrawn offer, hidden listing guardrails
 * - T06: Hold cancel -> reopen (or HIDDEN when allow_reopen_after_release=0), expired hold -> reopen, cancel blocked after 1 confirmation (409),
 *        mutual seller+buyer confirmations -> COMPLETED & SOLD, incident report -> DISPUTED (keeps RESERVED), admin resolve reopen/complete + audit fields
 * - T07: 3-line fee breakdown across all shipping payer modes + platform_fee_vnd === 0 + payment_verified === false + ZERO rows written to orders/seller_orders/wallet_transactions/seller_ledger
 * - T08: Chat PEER_OFFER_CARD created on offer/accept + authoritative D1 live hydration in listConversationMessages + existing TEXT/PRODUCT_CARD intact
 * - T09: Rule 8 API scopes (PEER_MARKET_MANAGE, PEER_MARKET_DISPUTES_MANAGE) registered in ApiKeysModule & mission_service & enforced on admin routes
 * - T10: VI/EN 100% key symmetry on peerMarket.* + Rule 9 table-fixed w-full + native <dialog> showModal() checks
 * - T11: Pilot flag OFF default -> 403 PEER_MARKET_DISABLED; enable pilot -> create trade -> pause allow_create=false (and enabled=false) ->
 *        new listing/offer/accept blocked 403 while existing trade can still view, update_meeting, confirm_delivery, confirm_receipt, and report
 * - T12: Migration 0075 SQL idempotency (run twice), 6 tables + partial unique index + CHECK (platform_fee_vnd = 0) enforcement
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { handlePeerMarketRequest } from '../../functions/api/peer-market/_router';
import { handleAdminPeerMarketRequest } from '../../functions/api/admin/peer-market/[[path]]';
import { handlePortalMessagingRequest } from '../../functions/api/messages/_router';
import { computeSha256, hasScope } from '../../functions/services/mission_service';
import { resetMessagingSchemaReadyForTests } from '../../functions/services/messaging_service';
import {
  computePeerTotals,
  resetPeerMarketSchemaReadyForTests,
} from '../../functions/services/peer_trade_service';
import { ALL_API_SCOPES } from '../../src/admin/modules/ApiKeysModule';

const REPO_ROOT = process.cwd();
const MIGRATION_0075_SQL = fs.readFileSync(
  path.join(REPO_ROOT, 'functions', 'migrations', '0075_peer_direct_market_v1.sql'),
  'utf8'
);

const MASTER_KEY = 'wcg_test_master_peer_00000000000000000000000';
const JWT_SECRET = 'jwt_secret_peer_market_isolated_unit_test_999999';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`  ✅ ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  ❌ ${name}`);
    console.error('     ', err?.stack || err?.message || err);
  }
}

async function mintEdgeSessionToken(userId: string): Promise<string> {
  const timestamp = Date.now().toString(36);
  const random = 'a1b2c3d4e5f6';
  const payload = `${userId}.${timestamp}.${random}`;
  const data = new TextEncoder().encode(`${payload}:${JWT_SECRET}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const sig = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .substring(0, 16);
  return `pine_edge_tok_${userId}_${timestamp}_${random}_${sig}`;
}

interface TestHarness {
  db: any;
  raw: DatabaseSync;
  env: Record<string, any>;
  tokens: Record<string, string>;
  callPeer: (method: string, subPath: string, opts?: { token?: string; body?: any; query?: string }) => Promise<{ status: number; json: any; headers: Headers }>;
  callAdmin: (method: string, subPath: string, opts?: { token?: string; apiKey?: string; body?: any; query?: string }) => Promise<{ status: number; json: any }>;
  callMessages: (method: string, subPath: string, opts?: { token?: string; body?: any; query?: string }) => Promise<{ status: number; json: any }>;
}

async function createPeerHarness(): Promise<TestHarness> {
  resetPeerMarketSchemaReadyForTests();
  resetMessagingSchemaReadyForTests();

  const raw = new DatabaseSync(':memory:');
  raw.exec(`
    CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, executed_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE members (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE,
      email TEXT UNIQUE,
      display_name TEXT DEFAULT '',
      role TEXT DEFAULT 'USER',
      status TEXT DEFAULT 'ACTIVE',
      balance INTEGER DEFAULT 0,
      session_token TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE mission_ai_api_keys (
      id TEXT PRIMARY KEY,
      key_name TEXT,
      api_key_hash TEXT,
      key_prefix TEXT,
      scope TEXT,
      description TEXT,
      expires_at TEXT,
      raw_key TEXT DEFAULT '',
      is_active INTEGER DEFAULT 1,
      last_used_at TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE sellers (
      id TEXT PRIMARY KEY,
      owner_member_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      avatar_url TEXT DEFAULT '',
      status TEXT DEFAULT 'ACTIVE',
      deleted_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_products (
      id TEXT PRIMARY KEY,
      seller_id TEXT,
      name TEXT,
      status TEXT DEFAULT 'ACTIVE',
      deleted_at TEXT DEFAULT NULL
    );
    CREATE TABLE orders (
      id TEXT PRIMARY KEY,
      member_id TEXT,
      total_amount INTEGER DEFAULT 0,
      status TEXT DEFAULT 'PENDING',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_orders (
      id TEXT PRIMARY KEY,
      seller_id TEXT,
      buyer_member_id TEXT,
      total_amount INTEGER DEFAULT 0,
      status TEXT DEFAULT 'PENDING',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE wallet_transactions (
      id TEXT PRIMARY KEY,
      member_id TEXT,
      amount INTEGER DEFAULT 0,
      type TEXT,
      status TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_ledger (
      id TEXT PRIMARY KEY,
      seller_id TEXT,
      amount INTEGER DEFAULT 0,
      type TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE security_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT,
      actor_name TEXT,
      action TEXT,
      target_id TEXT,
      severity TEXT,
      details TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE chat_conversations (
      id TEXT PRIMARY KEY,
      channel_type TEXT NOT NULL,
      buyer_member_id TEXT,
      seller_id TEXT,
      participant_key TEXT NOT NULL UNIQUE,
      subject TEXT DEFAULT '',
      context_order_id TEXT,
      context_product_id TEXT,
      last_message_id INTEGER DEFAULT 0,
      last_message_preview TEXT DEFAULT '',
      last_sender_role TEXT DEFAULT 'BUYER',
      last_message_at TEXT DEFAULT (datetime('now')),
      buyer_unread_count INTEGER DEFAULT 0,
      seller_unread_count INTEGER DEFAULT 0,
      admin_unread_count INTEGER DEFAULT 0,
      status TEXT DEFAULT 'OPEN',
      blocked_by_role TEXT DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id TEXT NOT NULL,
      client_msg_id TEXT,
      sender_member_id TEXT NOT NULL,
      sender_role TEXT NOT NULL,
      sender_display_name TEXT DEFAULT '',
      message_type TEXT NOT NULL DEFAULT 'TEXT',
      body TEXT NOT NULL DEFAULT '',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      is_read_by_recipient INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE chat_rate_limits (
      bucket_key TEXT PRIMARY KEY,
      count INTEGER NOT NULL DEFAULT 0,
      window_started_at TEXT NOT NULL
    );
    CREATE TABLE chat_quick_replies (
      id TEXT PRIMARY KEY,
      owner_type TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);

  // Execute actual Migration 0075 SQL file
  raw.exec(MIGRATION_0075_SQL);

  // Seed members & sellers
  const seedMembers = [
    { id: 'mem_admin', username: 'admin_peer', email: 'admin@example.com', display_name: 'Admin Pilot', role: 'SUPER_ADMIN', balance: 500000 },
    { id: 'mem_seller1', username: 'seller_pilot', email: 'seller1@example.com', display_name: 'Seller Pilot 1', role: 'USER', balance: 250000 },
    { id: 'mem_seller2', username: 'seller_other', email: 'seller2@example.com', display_name: 'Seller Other 2', role: 'USER', balance: 180000 },
    { id: 'mem_buyer1', username: 'buyer_one', email: 'buyer1@example.com', display_name: 'Buyer One', role: 'USER', balance: 320000 },
    { id: 'mem_buyer2', username: 'buyer_two', email: 'buyer2@example.com', display_name: 'Buyer Two', role: 'USER', balance: 410000 },
    { id: 'mem_stranger', username: 'stranger_x', email: 'stranger@example.com', display_name: 'Stranger X', role: 'USER', balance: 100000 },
  ];

  const tokens: Record<string, string> = {};
  for (const m of seedMembers) {
    const tok = await mintEdgeSessionToken(m.id);
    tokens[m.id] = tok;
    raw
      .prepare(
        `INSERT INTO members (id, username, email, display_name, role, status, balance, session_token)
         VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`
      )
      .run(m.id, m.username, m.email, m.display_name, m.role, m.balance, tok);
  }

  raw
    .prepare(
      `INSERT INTO sellers (id, owner_member_id, name, slug, status)
       VALUES ('sel_pilot_1', 'mem_seller1', 'Pilot Shop One', 'pilot-shop-one', 'ACTIVE'),
              ('sel_other_2', 'mem_seller2', 'Other Shop Two', 'other-shop-two', 'ACTIVE')`
    )
    .run();

  // Create real D1 adapter with serialized single-writer txQueue for db.batch()
  function prepare(sql: string) {
    let bound: any[] = [];
    const stmt: any = {
      sql,
      bind(...args: any[]) {
        bound = args.map((v) => (v === undefined ? null : v));
        return stmt;
      },
      async first<T = any>() {
        const row = raw.prepare(sql).get(...bound);
        return (row ?? null) as T | null;
      },
      async all<T = any>() {
        const results = raw.prepare(sql).all(...bound) as T[];
        return { results, success: true, meta: { rows_read: results.length } };
      },
      async run() {
        const info = raw.prepare(sql).run(...bound);
        return {
          success: true,
          meta: {
            changes: Number(info.changes || 0),
            last_row_id: Number(info.lastInsertRowid || 0),
          },
        };
      },
    };
    return stmt;
  }

  let txQueue = Promise.resolve();
  const db: any = {
    prepare,
    async exec(sql: string) {
      raw.exec(sql);
      return { count: 1, duration: 1 };
    },
    async batch(stmts: any[]) {
      const prev = txQueue;
      let release!: () => void;
      txQueue = new Promise<void>((r) => {
        release = r;
      });
      await prev;
      try {
        const results = [];
        raw.exec('BEGIN IMMEDIATE');
        try {
          for (const s of stmts) {
            results.push(await s.run());
          }
          raw.exec('COMMIT');
          return results;
        } catch (err) {
          try {
            raw.exec('ROLLBACK');
          } catch {}
          throw err;
        }
      } finally {
        release();
      }
    },
  };

  const env = {
    DB: db,
    JWT_SECRET,
    ADMIN_API_KEY: MASTER_KEY,
  };

  async function callPeer(
    method: string,
    subPath: string,
    opts: { token?: string; body?: any; query?: string } = {}
  ) {
    const cleanPath = subPath.replace(/^\/+/, '');
    const qs = opts.query ? `?${opts.query.replace(/^\?/, '')}` : '';
    const headers: Record<string, string> = {};
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const req = new Request(`https://universal-mall-shop.pages.dev/api/peer-market/${cleanPath}${qs}`, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const segments = cleanPath ? cleanPath.split('/').filter(Boolean) : [];
    const res = await handlePeerMarketRequest({ request: req, env }, segments);
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json, headers: res.headers };
  }

  async function callAdmin(
    method: string,
    subPath: string,
    opts: { token?: string; apiKey?: string; body?: any; query?: string } = {}
  ) {
    const cleanPath = subPath.replace(/^\/+/, '');
    const qs = opts.query ? `?${opts.query.replace(/^\?/, '')}` : '';
    const headers: Record<string, string> = {};
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.apiKey) headers['X-Api-Key'] = opts.apiKey;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const req = new Request(`https://admin-universal-mall.pages.dev/api/admin/peer-market/${cleanPath}${qs}`, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const segments = cleanPath ? cleanPath.split('/').filter(Boolean) : [];
    const res = await handleAdminPeerMarketRequest({ request: req, env }, segments);
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  }

  async function callMessages(
    method: string,
    subPath: string,
    opts: { token?: string; body?: any; query?: string } = {}
  ) {
    const cleanPath = subPath.replace(/^\/+/, '');
    const qs = opts.query ? `?${opts.query.replace(/^\?/, '')}` : '';
    const headers: Record<string, string> = {};
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const req = new Request(`https://universal-mall-shop.pages.dev/api/messages/${cleanPath}${qs}`, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const segments = cleanPath ? cleanPath.split('/').filter(Boolean) : [];
    const res = await handlePortalMessagingRequest('BUYER', { request: req, env }, segments);
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  }

  return { db, raw, env, tokens, callPeer, callAdmin, callMessages };
}

async function enablePilotForSeller1(h: TestHarness, extra: Record<string, any> = {}) {
  const res = await h.callAdmin('POST', 'config', {
    token: h.tokens.mem_admin,
    body: {
      enabled: true,
      allow_create: true,
      pilot_seller_ids: ['sel_pilot_1'],
      pilot_open_all_sellers: false,
      default_hold_hours: 24,
      default_offer_ttl_hours: 24,
      ...extra,
    },
  });
  assert.equal(res.status, 200, `enablePilot failed: ${JSON.stringify(res.json)}`);
  return res.json;
}

async function createSampleListing(h: TestHarness, overrides: Record<string, any> = {}) {
  const res = await h.callPeer('POST', 'listings', {
    token: h.tokens.mem_seller1,
    body: {
      title: 'Used Nintendo Switch OLED fullbox 98%',
      description: 'Lightly used console with original dock and Joy-Con controllers.',
      condition_code: 'LIKE_NEW',
      price_vnd: 5_200_000,
      delivery_options: ['MEETUP', 'SELF_SHIP'],
      area_label: 'District 1, HCMC',
      status: 'ACTIVE',
      images: ['https://universal-mall-shop.pages.dev/package-placeholder.svg'],
      ...overrides,
    },
  });
  return res;
}

async function run() {
  console.log('\n=== Peer Direct Market (0 VND Platform Fee) Verification Suite T01–T12 ===\n');

  // ==================== T01: Visibility & Access Control ====================
  await test('T01: Public views ACTIVE; owner views DRAFT/HIDDEN; stranger gets 404 on draft/hidden and 403 on trade/meeting; admin 401/403', async () => {
    const h = await createPeerHarness();
    await enablePilotForSeller1(h);

    const activeRes = await createSampleListing(h, { title: 'Active Item A', status: 'ACTIVE' });
    assert.equal(activeRes.status, 201);
    const activeId = activeRes.json.listing.id;

    const draftRes = await createSampleListing(h, { title: 'Secret Draft Item', status: 'DRAFT' });
    assert.equal(draftRes.status, 201);
    const draftId = draftRes.json.listing.id;

    const hiddenRes = await createSampleListing(h, { title: 'Secret Hidden Item', status: 'DRAFT' });
    assert.equal(hiddenRes.status, 201);
    const hiddenId = hiddenRes.json.listing.id;
    const hidePatch = await h.callPeer('PATCH', `listings/${hiddenId}`, {
      token: h.tokens.mem_seller1,
      body: { status: 'HIDDEN' },
    });
    assert.equal(hidePatch.status, 200);

    // Public sees ACTIVE only
    const pubList = await h.callPeer('GET', 'listings');
    assert.equal(pubList.status, 200);
    assert.equal(pubList.json.listings.length, 1);
    assert.equal(pubList.json.listings[0].id, activeId);

    const pubDetail = await h.callPeer('GET', `listings/${activeId}`);
    assert.equal(pubDetail.status, 200);
    assert.equal(pubDetail.json.listing.platform_fee_vnd, 0);

    // Owner views own DRAFT and HIDDEN
    const ownerDraft = await h.callPeer('GET', `listings/${draftId}`, { token: h.tokens.mem_seller1 });
    assert.equal(ownerDraft.status, 200);
    assert.equal(ownerDraft.json.listing.status, 'DRAFT');

    const ownerMine = await h.callPeer('GET', 'listings', { token: h.tokens.mem_seller1, query: 'mine=1' });
    assert.equal(ownerMine.status, 200);
    assert.equal(ownerMine.json.listings.length, 3);

    // Stranger cannot guess DRAFT or HIDDEN (404)
    const strangerDraft = await h.callPeer('GET', `listings/${draftId}`, { token: h.tokens.mem_stranger });
    assert.equal(strangerDraft.status, 404);
    const strangerHidden = await h.callPeer('GET', `listings/${hiddenId}`, { token: h.tokens.mem_stranger });
    assert.equal(strangerHidden.status, 404);
    const anonDraft = await h.callPeer('GET', `listings/${draftId}`);
    assert.equal(anonDraft.status, 404);

    // Buyer1 creates offer, Seller1 accepts -> creates trade with private meeting details
    const offerRes = await h.callPeer('POST', `listings/${activeId}/offers`, {
      token: h.tokens.mem_buyer1,
      body: { offered_price_vnd: 5_000_000, delivery_method: 'MEETUP', shipping_payer: 'MEETUP', shipping_fee_vnd: 0 },
    });
    assert.equal(offerRes.status, 201);
    const acceptRes = await h.callPeer('POST', `offers/${offerRes.json.offer.id}/accept`, {
      token: h.tokens.mem_seller1,
    });
    assert.equal(acceptRes.status, 200);
    const tradeId = acceptRes.json.trade.id;

    // Buyer1 updates private meeting details
    const meetRes = await h.callPeer('POST', `trades/${tradeId}/update_meeting`, {
      token: h.tokens.mem_buyer1,
      body: { meeting_details_private: 'Coffee shop at Le Loi corner, 18:00, call 0900000001' },
    });
    assert.equal(meetRes.status, 200);

    // Stranger cannot read trade detail or act on trade (403)
    const strangerTrade = await h.callPeer('GET', `trades/${tradeId}`, { token: h.tokens.mem_stranger });
    assert.equal(strangerTrade.status, 403);
    const strangerAct = await h.callPeer('POST', `trades/${tradeId}/confirm_receipt`, {
      token: h.tokens.mem_stranger,
    });
    assert.equal(strangerAct.status, 403);

    // Admin endpoint: unauth -> 401, non-admin member -> 403
    const unauthAdmin = await h.callAdmin('GET', 'config');
    assert.equal(unauthAdmin.status, 401);
    const memberAdmin = await h.callAdmin('GET', 'config', { token: h.tokens.mem_buyer1 });
    assert.equal(memberAdmin.status, 403);
  });

  // ==================== T02: Strict Integer VND Validation ====================
  await test('T02: Rejects negative, decimal, out-of-range, non-integer VND & shipping fees; accepts valid integer VND & null shipping', async () => {
    const h = await createPeerHarness();
    await enablePilotForSeller1(h);

    const badPrices: any[] = [-1000, 0, 999, 500_000_001, 10_000.5, '50000.5', 'abc', true, null, NaN];
    for (const p of badPrices) {
      const r = await createSampleListing(h, { price_vnd: p });
      assert.equal(r.status, 400, `Expected 400 for price_vnd=${JSON.stringify(p)}, got ${r.status}`);
    }

    // Valid boundaries on listing: 1,000 VND and 500,000,000 VND
    const minOk = await createSampleListing(h, { price_vnd: 1_000 });
    assert.equal(minOk.status, 201);
    assert.equal(minOk.json.listing.price_vnd, 1_000);

    const maxOk = await createSampleListing(h, { price_vnd: 500_000_000 });
    assert.equal(maxOk.status, 201);
    assert.equal(maxOk.json.listing.price_vnd, 500_000_000);
    assert.equal(maxOk.json.listing.platform_fee_vnd, 0);

    // Shipping fee & offer price validation on POST /listings/:id/offers
    const badShipping: any[] = [-1, 50_000_001, 15_000.25, 'abc', false];
    for (const sf of badShipping) {
      const r = await h.callPeer('POST', `listings/${minOk.json.listing.id}/offers`, {
        token: h.tokens.mem_buyer1,
        body: {
          offered_price_vnd: 1_000,
          delivery_method: 'SELF_SHIP',
          shipping_payer: 'BUYER',
          shipping_fee_vnd: sf,
        },
      });
      assert.equal(r.status, 400, `Expected 400 for shipping_fee_vnd=${JSON.stringify(sf)}, got ${r.status}`);
    }

    const tbdOffer = await h.callPeer('POST', `listings/${minOk.json.listing.id}/offers`, {
      token: h.tokens.mem_buyer1,
      body: {
        offered_price_vnd: 1_000,
        delivery_method: 'SELF_SHIP',
        shipping_payer: 'BUYER',
        shipping_fee_vnd: null,
      },
    });
    assert.equal(tbdOffer.status, 201);
    assert.equal(tbdOffer.json.offer.shipping_fee_vnd, null);
    assert.equal(tbdOffer.json.offer.totals.buyer_total_is_determined, false);

    const maxShipOffer = await h.callPeer('POST', `listings/${maxOk.json.listing.id}/offers`, {
      token: h.tokens.mem_buyer1,
      body: {
        offered_price_vnd: 500_000_000,
        delivery_method: 'SELF_SHIP',
        shipping_payer: 'BUYER',
        shipping_fee_vnd: 50_000_000,
      },
    });
    assert.equal(maxShipOffer.status, 201);
    assert.equal(maxShipOffer.json.offer.totals.buyer_total_vnd, 550_000_000);
    assert.equal(maxShipOffer.json.offer.totals.platform_fee_vnd, 0);
  });

  // ==================== T03: Concurrent Accept Race ====================
  await test('T03: Concurrent Promise.all accepting 2 competing offers -> 1 winner (200 RESERVED), 1 loser (409), 1 trade row & partial unique index', async () => {
    const h = await createPeerHarness();
    await enablePilotForSeller1(h);

    const listingRes = await createSampleListing(h, { title: 'Used Sony A6400 Camera' });
    assert.equal(listingRes.status, 201);
    const listingId = listingRes.json.listing.id;

    const [o1, o2] = await Promise.all([
      h.callPeer('POST', `listings/${listingId}/offers`, {
        token: h.tokens.mem_buyer1,
        body: { offered_price_vnd: 5_000_000, delivery_method: 'MEETUP', shipping_payer: 'MEETUP', shipping_fee_vnd: 0 },
      }),
      h.callPeer('POST', `listings/${listingId}/offers`, {
        token: h.tokens.mem_buyer2,
        body: { offered_price_vnd: 5_100_000, delivery_method: 'MEETUP', shipping_payer: 'MEETUP', shipping_fee_vnd: 0 },
      }),
    ]);
    assert.equal(o1.status, 201);
    assert.equal(o2.status, 201);

    // Fire 2 simultaneous accepts!
    const [a1, a2] = await Promise.all([
      h.callPeer('POST', `offers/${o1.json.offer.id}/accept`, { token: h.tokens.mem_seller1 }),
      h.callPeer('POST', `offers/${o2.json.offer.id}/accept`, { token: h.tokens.mem_seller1 }),
    ]);

    const statuses = [a1.status, a2.status].sort((x, y) => x - y);
    assert.deepEqual(statuses, [200, 409], `Expected [200, 409], got ${JSON.stringify(statuses)}`);

    const winner = a1.status === 200 ? a1 : a2;
    const loser = a1.status === 409 ? a1 : a2;
    assert.equal(winner.json.trade.status, 'RESERVED');
    assert.equal(loser.json.error_code, 'LISTING_ALREADY_RESERVED');

    // Verify DB has strictly 1 active trade & listing status is RESERVED
    const tradeCount: any = h.raw.prepare('SELECT COUNT(*) AS cnt FROM peer_trades WHERE listing_id = ?').get(listingId);
    assert.equal(Number(tradeCount.cnt), 1);

    const listingRow: any = h.raw.prepare('SELECT status FROM peer_listings WHERE id = ?').get(listingId);
    assert.equal(listingRow.status, 'RESERVED');

    // Verify SQL partial UNIQUE index physically blocks a 2nd RESERVED trade on same listing
    assert.throws(() => {
      h.raw
        .prepare(
          `INSERT INTO peer_trades
           (id, trade_code, listing_id, accepted_offer_id, conversation_id, item_title_snapshot, seller_id, seller_member_id, buyer_member_id,
            item_price_vnd, platform_fee_vnd, shipping_fee_vnd, shipping_payer, delivery_method, status, hold_expires_at, locked_at)
           VALUES ('pt_illegal', 'PT-ILLEGAL', ?, 'po_fake_2', 'conv_fake', 'Item', 'sel_pilot_1', 'mem_seller1', 'mem_buyer2',
                   5000000, 0, 0, 'MEETUP', 'MEETUP', 'RESERVED', '2099-01-01T00:00:00.000Z', '2026-12-05T00:00:00.000Z')`
        )
        .run(listingId);
    }, /UNIQUE/i);
  });

  // ==================== T04: Idempotency (Double Accept & Resend Card) ====================
  await test('T04: Double-accept of same offer returns 200 idempotent same trade; resend_card does not duplicate message or trade', async () => {
    const h = await createPeerHarness();
    await enablePilotForSeller1(h);

    const listingRes = await createSampleListing(h);
    const listingId = listingRes.json.listing.id;

    const offerRes = await h.callPeer('POST', `listings/${listingId}/offers`, {
      token: h.tokens.mem_buyer1,
      body: { offered_price_vnd: 4_900_000, delivery_method: 'MEETUP', shipping_payer: 'MEETUP', shipping_fee_vnd: 0 },
    });
    const offerId = offerRes.json.offer.id;

    const first = await h.callPeer('POST', `offers/${offerId}/accept`, { token: h.tokens.mem_seller1 });
    assert.equal(first.status, 200);
    const tradeId = first.json.trade.id;
    const tradeCode = first.json.trade.trade_code;

    const second = await h.callPeer('POST', `offers/${offerId}/accept`, { token: h.tokens.mem_seller1 });
    assert.equal(second.status, 200);
    assert.equal(second.json.idempotent, true);
    assert.equal(second.json.trade.id, tradeId);
    assert.equal(second.json.trade.trade_code, tradeCode);

    const tradesCnt: any = h.raw.prepare('SELECT COUNT(*) AS cnt FROM peer_trades WHERE listing_id = ?').get(listingId);
    assert.equal(Number(tradesCnt.cnt), 1);

    const msgsBefore: any = h.raw.prepare("SELECT COUNT(*) AS cnt FROM chat_messages WHERE message_type = 'PEER_OFFER_CARD'").get();
    const resend1 = await h.callPeer('POST', `trades/${tradeId}/resend_card`, { token: h.tokens.mem_buyer1 });
    assert.equal(resend1.status, 200);
    const resend2 = await h.callPeer('POST', `trades/${tradeId}/resend_card`, { token: h.tokens.mem_buyer1 });
    assert.equal(resend2.status, 200);
    const msgsAfter: any = h.raw.prepare("SELECT COUNT(*) AS cnt FROM chat_messages WHERE message_type = 'PEER_OFFER_CARD'").get();
    assert.equal(Number(msgsAfter.cnt), Number(msgsBefore.cnt), 'resend_card must be idempotent when card already exists');
  });

  // ==================== T05: Offer & Listing Guardrails ====================
  await test('T05: Expired offer, countered offer, rejected offer, withdrawn offer, and hidden listing all blocked with 409', async () => {
    const h = await createPeerHarness();
    await enablePilotForSeller1(h);

    const listingRes = await createSampleListing(h);
    const listingId = listingRes.json.listing.id;

    // 1. Expired offer
    const oExp = await h.callPeer('POST', `listings/${listingId}/offers`, {
      token: h.tokens.mem_buyer1,
      body: { offered_price_vnd: 4_500_000, delivery_method: 'MEETUP', shipping_payer: 'MEETUP', shipping_fee_vnd: 0 },
    });
    h.raw.prepare("UPDATE peer_offers SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?").run(oExp.json.offer.id);
    const acceptExp = await h.callPeer('POST', `offers/${oExp.json.offer.id}/accept`, { token: h.tokens.mem_seller1 });
    assert.equal(acceptExp.status, 409);
    assert.equal(acceptExp.json.error_code, 'OFFER_EXPIRED');

    // 2. Countered offer -> old offer cannot be accepted
    const oOrig = await h.callPeer('POST', `listings/${listingId}/offers`, {
      token: h.tokens.mem_buyer1,
      body: { offered_price_vnd: 4_700_000, delivery_method: 'MEETUP', shipping_payer: 'MEETUP', shipping_fee_vnd: 0 },
    });
    const counterRes = await h.callPeer('POST', `offers/${oOrig.json.offer.id}/counter`, {
      token: h.tokens.mem_seller1,
      body: { offered_price_vnd: 5_050_000, delivery_method: 'MEETUP', shipping_payer: 'MEETUP', shipping_fee_vnd: 0 },
    });
    assert.equal(counterRes.status, 201);
    const counteredOfferObj = counterRes.json.offer || counterRes.json.counter_offer;
    assert.equal(counteredOfferObj.offered_price_vnd, 5_050_000);
    const acceptOld = await h.callPeer('POST', `offers/${oOrig.json.offer.id}/accept`, { token: h.tokens.mem_seller1 });
    assert.equal(acceptOld.status, 409);

    // 3. Rejected offer
    const rejectCounter = await h.callPeer('POST', `offers/${counteredOfferObj.id}/reject`, {
      token: h.tokens.mem_buyer1,
    });
    assert.equal(rejectCounter.status, 200);
    const acceptRejected = await h.callPeer('POST', `offers/${counteredOfferObj.id}/accept`, {
      token: h.tokens.mem_buyer1,
    });
    assert.equal(acceptRejected.status, 409);

    // 4. Withdrawn offer
    const oWithdraw = await h.callPeer('POST', `listings/${listingId}/offers`, {
      token: h.tokens.mem_buyer2,
      body: { offered_price_vnd: 4_800_000, delivery_method: 'MEETUP', shipping_payer: 'MEETUP', shipping_fee_vnd: 0 },
    });
    const withdrawRes = await h.callPeer('POST', `offers/${oWithdraw.json.offer.id}/withdraw`, {
      token: h.tokens.mem_buyer2,
    });
    assert.equal(withdrawRes.status, 200);
    const acceptWithdrawn = await h.callPeer('POST', `offers/${oWithdraw.json.offer.id}/accept`, {
      token: h.tokens.mem_seller1,
    });
    assert.equal(acceptWithdrawn.status, 409);

    // 5. Hidden listing blocks offer creation and offer acceptance
    const oBeforeHide = await h.callPeer('POST', `listings/${listingId}/offers`, {
      token: h.tokens.mem_buyer1,
      body: { offered_price_vnd: 5_000_000, delivery_method: 'MEETUP', shipping_payer: 'MEETUP', shipping_fee_vnd: 0 },
    });
    const hideRes = await h.callPeer('PATCH', `listings/${listingId}`, {
      token: h.tokens.mem_seller1,
      body: { status: 'HIDDEN' },
    });
    assert.equal(hideRes.status, 200);

    const offerHidden = await h.callPeer('POST', `listings/${listingId}/offers`, {
      token: h.tokens.mem_buyer2,
      body: { offered_price_vnd: 5_100_000, delivery_method: 'MEETUP', shipping_payer: 'MEETUP', shipping_fee_vnd: 0 },
    });
    assert.equal(offerHidden.status, 409);

    const acceptOnHidden = await h.callPeer('POST', `offers/${oBeforeHide.json.offer.id}/accept`, {
      token: h.tokens.mem_seller1,
    });
    assert.equal(acceptOnHidden.status, 409);
  });

  // ==================== T06: Hold Lifecycle, Confirmations & Disputes ====================
  await test('T06: Cancel reopens (or HIDDEN), expired hold reopens, cancel blocked after 1 confirmation, mutual confirm -> COMPLETED/SOLD, dispute & admin resolve', async () => {
    const h = await createPeerHarness();
    await enablePilotForSeller1(h);

    // Case A: Cancel before confirmation reopens ACTIVE
    const lA = (await createSampleListing(h, { title: 'Listing A Reopen' })).json.listing.id;
    const oA = (await h.callPeer('POST', `listings/${lA}/offers`, {
      token: h.tokens.mem_buyer1,
      body: { offered_price_vnd: 5_000_000, delivery_method: 'MEETUP', shipping_payer: 'MEETUP', shipping_fee_vnd: 0 },
    })).json.offer.id;
    const tA = (await h.callPeer('POST', `offers/${oA}/accept`, { token: h.tokens.mem_seller1 })).json.trade.id;

    const cancelA = await h.callPeer('POST', `trades/${tA}/cancel`, {
      token: h.tokens.mem_buyer1,
      body: { reason: 'Schedule changed, could not meet in time' },
    });
    assert.equal(cancelA.status, 200);
    assert.equal(cancelA.json.trade.status, 'CANCELED');
    const lARow: any = h.raw.prepare('SELECT status FROM peer_listings WHERE id = ?').get(lA);
    assert.equal(lARow.status, 'ACTIVE');

    // Case A2: Cancel with allow_reopen_after_release = 0 moves listing to HIDDEN
    h.raw.prepare('UPDATE peer_listings SET allow_reopen_after_release = 0 WHERE id = ?').run(lA);
    const oA2 = (await h.callPeer('POST', `listings/${lA}/offers`, {
      token: h.tokens.mem_buyer2,
      body: { offered_price_vnd: 5_000_000, delivery_method: 'MEETUP', shipping_payer: 'MEETUP', shipping_fee_vnd: 0 },
    })).json.offer.id;
    const tA2 = (await h.callPeer('POST', `offers/${oA2}/accept`, { token: h.tokens.mem_seller1 })).json.trade.id;
    const cancelA2 = await h.callPeer('POST', `trades/${tA2}/cancel`, { token: h.tokens.mem_seller1 });
    assert.equal(cancelA2.status, 200);
    const lA2Row: any = h.raw.prepare('SELECT status FROM peer_listings WHERE id = ?').get(lA);
    assert.equal(lA2Row.status, 'HIDDEN');

    // Case B: Expired unconfirmed hold lazily expires & reopens ACTIVE
    const lB = (await createSampleListing(h, { title: 'Listing B Expire Hold' })).json.listing.id;
    const oB = (await h.callPeer('POST', `listings/${lB}/offers`, {
      token: h.tokens.mem_buyer1,
      body: { offered_price_vnd: 4_800_000, delivery_method: 'MEETUP', shipping_payer: 'MEETUP', shipping_fee_vnd: 0 },
    })).json.offer.id;
    const tB = (await h.callPeer('POST', `offers/${oB}/accept`, { token: h.tokens.mem_seller1 })).json.trade.id;
    h.raw.prepare("UPDATE peer_trades SET hold_expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?").run(tB);
    const detailB = await h.callPeer('GET', `trades/${tB}`, { token: h.tokens.mem_buyer1 });
    assert.equal(detailB.status, 200);
    assert.equal(detailB.json.trade.status, 'EXPIRED');
    const lBRow: any = h.raw.prepare('SELECT status FROM peer_listings WHERE id = ?').get(lB);
    assert.equal(lBRow.status, 'ACTIVE');

    // Case C: 1-sided confirmation blocks cancel (409), 2nd confirmation -> COMPLETED & SOLD
    const lC = (await createSampleListing(h, { title: 'Listing C Mutual Complete' })).json.listing.id;
    const oC = (await h.callPeer('POST', `listings/${lC}/offers`, {
      token: h.tokens.mem_buyer1,
      body: { offered_price_vnd: 5_100_000, delivery_method: 'MEETUP', shipping_payer: 'MEETUP', shipping_fee_vnd: 0 },
    })).json.offer.id;
    const tC = (await h.callPeer('POST', `offers/${oC}/accept`, { token: h.tokens.mem_seller1 })).json.trade.id;

    const sellerConfirm = await h.callPeer('POST', `trades/${tC}/confirm_delivery`, { token: h.tokens.mem_seller1 });
    assert.equal(sellerConfirm.status, 200);
    assert.equal(sellerConfirm.json.trade.status, 'RESERVED');
    assert.ok(sellerConfirm.json.trade.seller_confirmed_delivered_at);

    const blockedCancel = await h.callPeer('POST', `trades/${tC}/cancel`, { token: h.tokens.mem_buyer1 });
    assert.equal(blockedCancel.status, 409);
    assert.equal(blockedCancel.json.error_code, 'CANCEL_BLOCKED_AFTER_CONFIRMATION');

    const buyerConfirm = await h.callPeer('POST', `trades/${tC}/confirm_receipt`, { token: h.tokens.mem_buyer1 });
    assert.equal(buyerConfirm.status, 200);
    assert.equal(buyerConfirm.json.trade.status, 'COMPLETED');
    assert.equal(buyerConfirm.json.trade.totals.payment_verified, false);
    assert.equal(buyerConfirm.json.trade.totals.confirmation_source, 'PARTIES_SELF_REPORTED');
    const lCRow: any = h.raw.prepare('SELECT status FROM peer_listings WHERE id = ?').get(lC);
    assert.equal(lCRow.status, 'SOLD');

    // Case D: Report incident -> DISPUTED (keeps listing RESERVED) -> Admin resolves REOPEN_LISTING
    const lD = (await createSampleListing(h, { title: 'Listing D Dispute Reopen' })).json.listing.id;
    const oD = (await h.callPeer('POST', `listings/${lD}/offers`, {
      token: h.tokens.mem_buyer1,
      body: { offered_price_vnd: 4_500_000, delivery_method: 'MEETUP', shipping_payer: 'MEETUP', shipping_fee_vnd: 0 },
    })).json.offer.id;
    const tD = (await h.callPeer('POST', `offers/${oD}/accept`, { token: h.tokens.mem_seller1 })).json.trade.id;

    const repD = await h.callPeer('POST', `trades/${tD}/report`, {
      token: h.tokens.mem_buyer1,
      body: { reason_code: 'NO_SHOW', reason_detail: 'Scheduled at 18:00 but waited 45 minutes with no response.' },
    });
    assert.equal(repD.status, 201);
    const lDAfterRep: any = h.raw.prepare('SELECT status FROM peer_listings WHERE id = ?').get(lD);
    assert.equal(lDAfterRep.status, 'RESERVED');
    const tDAfterRep: any = h.raw.prepare('SELECT status FROM peer_trades WHERE id = ?').get(tD);
    assert.equal(tDAfterRep.status, 'DISPUTED');

    const resolveReopen = await h.callAdmin('POST', `reports/${repD.json.report_id}/resolve`, {
      token: h.tokens.mem_admin,
      body: { status: 'RESOLVED_REOPEN_LISTING', admin_resolution: 'Verified both parties canceled meetup; listing reopened.' },
    });
    assert.equal(resolveReopen.status, 200);
    assert.equal(resolveReopen.json.report.status, 'RESOLVED_REOPEN_LISTING');
    assert.ok(resolveReopen.json.report.resolved_by);
    assert.ok(resolveReopen.json.report.resolved_at);
    const lDAfterResolve: any = h.raw.prepare('SELECT status FROM peer_listings WHERE id = ?').get(lD);
    assert.equal(lDAfterResolve.status, 'ACTIVE');

    // Case E: Admin resolves another dispute with RESOLVED_MARK_COMPLETED
    const oE = (await h.callPeer('POST', `listings/${lD}/offers`, {
      token: h.tokens.mem_buyer2,
      body: { offered_price_vnd: 4_600_000, delivery_method: 'MEETUP', shipping_payer: 'MEETUP', shipping_fee_vnd: 0 },
    })).json.offer.id;
    const tE = (await h.callPeer('POST', `offers/${oE}/accept`, { token: h.tokens.mem_seller1 })).json.trade.id;
    const repE = await h.callPeer('POST', `trades/${tE}/report`, {
      token: h.tokens.mem_seller1,
      body: { reason_code: 'OTHER', reason_detail: 'Buyer received item but forgot to tap confirm.' },
    });
    assert.equal(repE.status, 201);
    const resolveComplete = await h.callAdmin('POST', `reports/${repE.json.report_id}/resolve`, {
      token: h.tokens.mem_admin,
      body: { status: 'RESOLVED_MARK_COMPLETED', admin_resolution: 'Both parties confirmed via handover receipt.' },
    });
    assert.equal(resolveComplete.status, 200);
    const lEAfterResolve: any = h.raw.prepare('SELECT status FROM peer_listings WHERE id = ?').get(lD);
    assert.equal(lEAfterResolve.status, 'SOLD');
    const tEAfterResolve: any = h.raw.prepare('SELECT status FROM peer_trades WHERE id = ?').get(tE);
    assert.equal(tEAfterResolve.status, 'COMPLETED');
  });

  // ==================== T07: 3-Line Totals & Zero Core Ledger Touch ====================
  await test('T07: 3-line totals across shipping modes, platform_fee_vnd === 0, payment_verified === false, ZERO core ledger writes', async () => {
    // Pure calculation checks
    const buyerPays = computePeerTotals({ itemPriceVnd: 1_000_000, shippingFeeVnd: 35_000, shippingPayer: 'BUYER' });
    assert.equal(buyerPays.platform_fee_vnd, 0);
    assert.equal(buyerPays.buyer_total_vnd, 1_035_000);
    assert.equal(buyerPays.buyer_total_is_determined, true);
    assert.equal(buyerPays.payment_verified, false);
    assert.equal(buyerPays.payment_source, 'SELF_ARRANGED');

    const buyerPaysTbd = computePeerTotals({ itemPriceVnd: 1_000_000, shippingFeeVnd: null, shippingPayer: 'BUYER' });
    assert.equal(buyerPaysTbd.buyer_total_vnd, null);
    assert.equal(buyerPaysTbd.buyer_total_is_determined, false);
    assert.equal(buyerPaysTbd.platform_fee_vnd, 0);

    const sellerPays = computePeerTotals({ itemPriceVnd: 1_000_000, shippingFeeVnd: 40_000, shippingPayer: 'SELLER' });
    assert.equal(sellerPays.buyer_total_vnd, 1_000_000);
    assert.equal(sellerPays.buyer_total_is_determined, true);

    const splitKnown = computePeerTotals({ itemPriceVnd: 1_000_000, shippingFeeVnd: 30_000, shippingPayer: 'SPLIT' });
    assert.equal(splitKnown.buyer_total_vnd, 1_015_000);
    assert.equal(splitKnown.buyer_total_is_determined, true);

    const splitTbd = computePeerTotals({ itemPriceVnd: 1_000_000, shippingFeeVnd: null, shippingPayer: 'SPLIT' });
    assert.equal(splitTbd.buyer_total_vnd, null);
    assert.equal(splitTbd.buyer_total_is_determined, false);

    const meetup = computePeerTotals({ itemPriceVnd: 1_000_000, shippingFeeVnd: 0, shippingPayer: 'MEETUP' });
    assert.equal(meetup.buyer_total_vnd, 1_000_000);
    assert.equal(meetup.platform_fee_vnd, 0);

    // End-to-end lifecycle must NOT touch orders, seller_orders, wallet_transactions, seller_ledger, or members.balance
    const h = await createPeerHarness();
    await enablePilotForSeller1(h);
    const balancesBefore = h.raw.prepare('SELECT id, balance FROM members ORDER BY id').all();

    const listingId = (await createSampleListing(h, {
      price_vnd: 2_000_000,
      delivery_options: ['SELF_SHIP'],
    })).json.listing.id;
    const offerId = (await h.callPeer('POST', `listings/${listingId}/offers`, {
      token: h.tokens.mem_buyer1,
      body: { offered_price_vnd: 1_900_000, delivery_method: 'SELF_SHIP', shipping_payer: 'BUYER', shipping_fee_vnd: 45_000 },
    })).json.offer.id;
    const tradeId = (await h.callPeer('POST', `offers/${offerId}/accept`, { token: h.tokens.mem_seller1 })).json.trade.id;
    await h.callPeer('POST', `trades/${tradeId}/confirm_delivery`, { token: h.tokens.mem_seller1 });
    await h.callPeer('POST', `trades/${tradeId}/confirm_receipt`, { token: h.tokens.mem_buyer1 });

    for (const tbl of ['orders', 'seller_orders', 'wallet_transactions', 'seller_ledger']) {
      const cnt: any = h.raw.prepare(`SELECT COUNT(*) AS cnt FROM ${tbl}`).get();
      assert.equal(Number(cnt.cnt), 0, `Table ${tbl} must stay untouched (0 rows)`);
    }
    const balancesAfter = h.raw.prepare('SELECT id, balance FROM members ORDER BY id').all();
    assert.deepEqual(balancesAfter, balancesBefore, 'Member wallet balances must be completely untouched');
  });

  // ==================== T08: Chat PEER_OFFER_CARD Hydration ====================
  await test('T08: Chat PEER_OFFER_CARD created & hydrated with authoritative D1 state across reload/status change; TEXT messages intact', async () => {
    const h = await createPeerHarness();
    await enablePilotForSeller1(h);

    const listingId = (await createSampleListing(h, { title: 'Used Keychron K2 Mechanical Keyboard' })).json.listing.id;
    const offerRes = await h.callPeer('POST', `listings/${listingId}/offers`, {
      token: h.tokens.mem_buyer1,
      body: { offered_price_vnd: 1_200_000, delivery_method: 'MEETUP', shipping_payer: 'MEETUP', shipping_fee_vnd: 0 },
    });
    assert.equal(offerRes.status, 201);
    const offerId = offerRes.json.offer.id;
    const convId = offerRes.json.offer.conversation_id;
    assert.ok(convId, 'Expected chat conversation_id on offer creation');

    // Send normal TEXT message alongside PEER_OFFER_CARD
    const txtRes = await h.callMessages('POST', `conversations/${convId}/messages`, {
      token: h.tokens.mem_buyer1,
      body: { body: 'Hi, do you still have spare keycaps?' },
    });
    assert.equal(txtRes.status, 201);

    // Accept offer -> trade becomes RESERVED
    const acceptRes = await h.callPeer('POST', `offers/${offerId}/accept`, { token: h.tokens.mem_seller1 });
    assert.equal(acceptRes.status, 200);
    const tradeCode = acceptRes.json.trade.trade_code;

    // Buyer reads conversation messages (simulating reload / second device) -> PEER_OFFER_CARD must be hydrated with live D1 state!
    const msgList = await h.callMessages('GET', `conversations/${convId}/messages`, {
      token: h.tokens.mem_buyer1,
    });
    assert.equal(msgList.status, 200);
    const peerCards = (msgList.json.messages || []).filter((m: any) => m.message_type === 'PEER_OFFER_CARD');
    const textMsgs = (msgList.json.messages || []).filter((m: any) => m.message_type === 'TEXT');
    assert.ok(peerCards.length >= 1, 'Expected PEER_OFFER_CARD message in conversation');
    assert.equal(textMsgs.length, 1, 'Existing TEXT message must remain intact');

    const hydratedMeta = JSON.parse(peerCards[0].metadata_json);
    assert.equal(hydratedMeta.peer_offer.status, 'ACCEPTED');
    assert.equal(hydratedMeta.peer_offer.trade_code, tradeCode);
    assert.equal(hydratedMeta.peer_offer.trade_status, 'RESERVED');
    assert.equal(hydratedMeta.peer_offer.platform_fee_vnd, 0);
  });

  // ==================== T09: Rule 8 Scopes ====================
  await test('T09: Rule 8 scopes PEER_MARKET_MANAGE & PEER_MARKET_DISPUTES_MANAGE registered & enforced on API keys', async () => {
    const scopeIds = ALL_API_SCOPES.map((s) => s.id);
    assert.ok(scopeIds.includes('PEER_MARKET_MANAGE'), 'ALL_API_SCOPES missing PEER_MARKET_MANAGE');
    assert.ok(scopeIds.includes('PEER_MARKET_DISPUTES_MANAGE'), 'ALL_API_SCOPES missing PEER_MARKET_DISPUTES_MANAGE');

    assert.equal(hasScope('PEER_MARKET_MANAGE', 'PEER_MARKET_MANAGE'), true);
    assert.equal(hasScope('PEER_MARKET_MANAGE', 'PEER_MARKET_DISPUTES_MANAGE'), true);
    assert.equal(hasScope('PEER_MARKET_DISPUTES_MANAGE', 'PEER_MARKET_DISPUTES_MANAGE'), true);
    assert.equal(hasScope('PEER_MARKET_DISPUTES_MANAGE', 'PEER_MARKET_MANAGE'), false);
    assert.equal(hasScope('ALL', 'PEER_MARKET_MANAGE'), true);

    const h = await createPeerHarness();
    const manageKey = 'wcg_test_pm_manage_0000000000000000000000';
    const disputeKey = 'wcg_test_pm_dispute_000000000000000000000';
    const unrelatedKey = 'wcg_test_pm_other_00000000000000000000000';

    const insertKey = async (id: string, rawKey: string, scope: string) => {
      const hash = await computeSha256(rawKey);
      h.raw
        .prepare(
          `INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, is_active)
           VALUES (?, ?, ?, 'wcg_test••••', ?, 1)`
        )
        .run(id, id, hash, scope);
    };
    await insertKey('k_pm_manage', manageKey, 'PEER_MARKET_MANAGE');
    await insertKey('k_pm_dispute', disputeKey, 'PEER_MARKET_DISPUTES_MANAGE');
    await insertKey('k_pm_other', unrelatedKey, 'GAMES_READ');

    assert.equal((await h.callAdmin('GET', 'config', { apiKey: manageKey })).status, 200);
    assert.equal((await h.callAdmin('GET', 'config', { apiKey: disputeKey })).status, 403);
    assert.equal((await h.callAdmin('GET', 'reports', { apiKey: disputeKey })).status, 200);
    assert.equal((await h.callAdmin('GET', 'reports', { apiKey: manageKey })).status, 200);
    assert.equal((await h.callAdmin('GET', 'config', { apiKey: unrelatedKey })).status, 403);
    assert.equal((await h.callAdmin('GET', 'reports', { apiKey: unrelatedKey })).status, 403);
  });

  // ==================== T10: Bilingual VI/EN Parity & UI Contracts ====================
  await test('T10: 100% VI/EN peerMarket.* key parity, Rule 9 table-fixed w-full, native <dialog> showModal()', async () => {
    const vi = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src', 'locales', 'vi.json'), 'utf8'));
    const en = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src', 'locales', 'en.json'), 'utf8'));
    assert.ok(vi.peerMarket && en.peerMarket, 'peerMarket namespace missing from locales');

    const flatten = (obj: any, prefix = ''): Record<string, string> => {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(obj || {})) {
        const key = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          Object.assign(out, flatten(v, key));
        } else {
          out[key] = String(v ?? '');
        }
      }
      return out;
    };

    const viFlat = flatten(vi.peerMarket);
    const enFlat = flatten(en.peerMarket);
    const viKeys = Object.keys(viFlat).sort();
    const enKeys = Object.keys(enFlat).sort();
    assert.deepEqual(viKeys, enKeys, 'vi.json and en.json peerMarket keys must match 100%');
    assert.ok(viKeys.length >= 150, `Expected rich bilingual dictionary, found ${viKeys.length} keys`);
    for (const k of viKeys) {
      assert.ok(viFlat[k].trim().length > 0, `Empty vi key peerMarket.${k}`);
      assert.ok(enFlat[k].trim().length > 0, `Empty en key peerMarket.${k}`);
    }

    const adminSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'admin', 'modules', 'PeerMarketModule.tsx'), 'utf8');
    const clientSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'components', 'peer-market', 'PeerMarketView.tsx'), 'utf8');
    assert.ok(adminSrc.includes('table-fixed w-full'), 'Admin PeerMarketModule must enforce Rule 9 table-fixed w-full');
    assert.ok(adminSrc.includes('showModal()') && adminSrc.includes('<dialog'), 'Admin PeerMarketModule must use native <dialog>');
    assert.ok(clientSrc.includes('showModal()') && clientSrc.includes('<dialog'), 'Client PeerMarketView must use native <dialog>');
    assert.ok(!adminSrc.includes('role="dialog"') && !clientSrc.includes('role="dialog"'), 'Must not add redundant role="dialog" on native <dialog>');
  });

  // ==================== T11: Pilot Flag Pause & Existing-Trade Continuity ====================
  await test('T11: Default OFF blocks creation (403); pilot pause blocks new listing/offer/accept while existing trade still completes', async () => {
    const h = await createPeerHarness();

    // 1. Default config is OFF
    const pubCfg = await h.callPeer('GET', 'config');
    assert.equal(pubCfg.status, 200);
    assert.equal(pubCfg.json.config.enabled, false);
    assert.equal(pubCfg.json.config.allow_create, false);
    assert.equal(pubCfg.json.config.platform_fee_vnd, 0);

    const blockedOff = await createSampleListing(h);
    assert.equal(blockedOff.status, 403);
    assert.equal(blockedOff.json.error_code, 'PEER_MARKET_CREATE_PAUSED');

    // 2. Enable pilot ONLY for sel_pilot_1 -> sel_other_2 is blocked (403 PEER_MARKET_PILOT_ONLY)
    await enablePilotForSeller1(h);
    const nonPilotCreate = await h.callPeer('POST', 'listings', {
      token: h.tokens.mem_seller2,
      body: {
        title: 'Non-pilot seller item',
        condition_code: 'GOOD',
        price_vnd: 500_000,
        delivery_options: ['MEETUP'],
        area_label: 'Hanoi',
      },
    });
    assert.equal(nonPilotCreate.status, 403);
    assert.equal(nonPilotCreate.json.error_code, 'PEER_MARKET_PILOT_ONLY');

    // 3. Pilot seller creates 2 listings; listing 1 gets a RESERVED trade, listing 2 gets a PENDING offer
    const l1 = (await createSampleListing(h, { title: 'Active Trade Before Pause' })).json.listing.id;
    const l2 = (await createSampleListing(h, { title: 'Pending Offer Before Pause' })).json.listing.id;
    const o1 = (await h.callPeer('POST', `listings/${l1}/offers`, {
      token: h.tokens.mem_buyer1,
      body: { offered_price_vnd: 5_000_000, delivery_method: 'MEETUP', shipping_payer: 'MEETUP', shipping_fee_vnd: 0 },
    })).json.offer.id;
    const t1 = (await h.callPeer('POST', `offers/${o1}/accept`, { token: h.tokens.mem_seller1 })).json.trade.id;
    const o2 = (await h.callPeer('POST', `listings/${l2}/offers`, {
      token: h.tokens.mem_buyer2,
      body: { offered_price_vnd: 4_800_000, delivery_method: 'MEETUP', shipping_payer: 'MEETUP', shipping_fee_vnd: 0 },
    })).json.offer.id;

    // 4. Admin pauses allow_create=false
    await enablePilotForSeller1(h, { enabled: true, allow_create: false });

    // New listing, new offer, and accepting open offer are ALL blocked with 403 PEER_MARKET_CREATE_PAUSED
    const blockedListing = await createSampleListing(h, { title: 'Blocked While Paused' });
    assert.equal(blockedListing.status, 403);
    assert.equal(blockedListing.json.error_code, 'PEER_MARKET_CREATE_PAUSED');

    const blockedOffer = await h.callPeer('POST', `listings/${l2}/offers`, {
      token: h.tokens.mem_buyer1,
      body: { offered_price_vnd: 4_900_000, delivery_method: 'MEETUP', shipping_payer: 'MEETUP', shipping_fee_vnd: 0 },
    });
    assert.equal(blockedOffer.status, 403);
    assert.equal(blockedOffer.json.error_code, 'PEER_MARKET_CREATE_PAUSED');

    const blockedAccept = await h.callPeer('POST', `offers/${o2}/accept`, { token: h.tokens.mem_seller1 });
    assert.equal(blockedAccept.status, 403);
    assert.equal(blockedAccept.json.error_code, 'PEER_MARKET_CREATE_PAUSED');

    // Even if Admin sets enabled=false completely, existing trade STILL works end-to-end!
    await enablePilotForSeller1(h, { enabled: false, allow_create: false });

    const viewCfgBuyer = await h.callPeer('GET', 'config', { token: h.tokens.mem_buyer1 });
    assert.equal(viewCfgBuyer.json.viewer.has_existing_trades, true);

    const viewTrade = await h.callPeer('GET', `trades/${t1}`, { token: h.tokens.mem_buyer1 });
    assert.equal(viewTrade.status, 200);

    const updMeet = await h.callPeer('POST', `trades/${t1}/update_meeting`, {
      token: h.tokens.mem_seller1,
      body: { meeting_details_private: 'Meet at building lobby at 19:00' },
    });
    assert.equal(updMeet.status, 200);

    const deliv = await h.callPeer('POST', `trades/${t1}/confirm_delivery`, { token: h.tokens.mem_seller1 });
    assert.equal(deliv.status, 200);
    const recv = await h.callPeer('POST', `trades/${t1}/confirm_receipt`, { token: h.tokens.mem_buyer1 });
    assert.equal(recv.status, 200);
    assert.equal(recv.json.trade.status, 'COMPLETED');
  });

  // ==================== T12: Migration 0075 Idempotency & CHECK Constraints ====================
  await test('T12: Migration 0075 SQL is idempotent (run twice) and enforces CHECK(platform_fee_vnd = 0)', async () => {
    const raw = new DatabaseSync(':memory:');
    raw.exec(`CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, executed_at TEXT DEFAULT (datetime('now')));`);
    raw.exec(MIGRATION_0075_SQL);
    raw.exec(MIGRATION_0075_SQL); // Run a second time -> must not throw

    const tables = raw
      .prepare(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN
         ('peer_listings','peer_offers','peer_trades','peer_trade_events','peer_trade_reports','peer_media_assets')
         ORDER BY name`
      )
      .all()
      .map((r: any) => r.name);
    assert.equal(tables.length, 6, `Expected 6 peer tables, got ${tables.join(', ')}`);

    const idx: any = raw
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_peer_trades_single_active_hold'`)
      .get();
    assert.ok(idx, 'Partial unique index idx_peer_trades_single_active_hold missing');

    const mig: any = raw
      .prepare(`SELECT id FROM schema_migrations WHERE id = '0075_peer_direct_market_v1'`)
      .get();
    assert.ok(mig, 'schema_migrations missing 0075_peer_direct_market_v1');

    // SQL CHECK constraint physically rejects non-zero platform_fee_vnd!
    assert.throws(() => {
      raw
        .prepare(
          `INSERT INTO peer_trades
           (id, trade_code, listing_id, accepted_offer_id, conversation_id, item_title_snapshot, seller_id, seller_member_id, buyer_member_id,
            item_price_vnd, platform_fee_vnd, shipping_fee_vnd, shipping_payer, delivery_method, status, hold_expires_at, locked_at)
           VALUES ('pt_fee_bad', 'PT-FEEBAD', 'pl_1', 'po_1', 'conv_1', 'Test Item', 'sel_1', 'm_1', 'm_2',
                   100000, 5000, 0, 'MEETUP', 'MEETUP', 'RESERVED', '2099-01-01T00:00:00.000Z', '2026-12-05T00:00:00.000Z')`
        )
        .run();
    }, /CHECK/i);
  });

  console.log(`\n=== Peer Direct Market Suite Summary: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
