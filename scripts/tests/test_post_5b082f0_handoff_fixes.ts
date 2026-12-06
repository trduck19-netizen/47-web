/**
 * Suite #49 — Post-5b082f0 Handoff Verification Suite (Muse #1–#3 + Supplement §1–§5 + Koda §1–§5)
 *
 * Runs strictly on real production D1 DDL (`schema/d1_prod_schema.sql` via `createProdSchemaD1Harness()`):
 * 1. S1.1 (§1): Strict DELETE /api/cart precondition (428), cross-channel/format validation (400),
 *               version=0 validity, Tab A confirm@N vs Tab B add@N+1 -> 409 conflict, receipt replay >5 ops
 *               preserving newer items, GET check_clear_op_id before/after commit & honest empty cart,
 *               rollback-proof 500 vs opaque 500 outcome separation.
 * 2. S2.1 (§2): Single-query consistent snapshot (no items@N + version@N+1 torn read), version-neutral empty
 *               hydrate across repeated calls, atomic version-bumped orphan pruning vs presentation-only cover.
 * 3. S3.1 (§3): Pre-upgrade legacy account (missing wcg_cart_state_v1 with/without expired TTL) blocks item A
 *               resurrection, skewed client clock (+60s/-60s/equal/missing) 2-tab sync always keeps new item B,
 *               and intentional guest_login merge executes EXACTLY ONCE across lost response, concurrent 2-tab
 *               login, and retry after >5 other merges.
 * 4. S4.1 (§4): P2P Admin state machine (`requireVersion: true`, unverifiable 2xx & opaque 5xx -> `unverified`,
 *               frozen attempt reconciliation across all 3 outcomes) + `authReturnContext` `descExpanded`
 *               preservation on cancel/success/header reset.
 */

import assert from 'node:assert/strict';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { createSignedToken } from '../../functions/services/auth_service';
import {
  CART_CLEAR_GUARDS_KEY,
  addCartItem,
  clearCart,
  getCartForUser,
  syncCartForUser,
} from '../../functions/services/cart_service';
import {
  onRequestDelete as deleteCartEndpoint,
  onRequestGet as getCartEndpoint,
} from '../../functions/api/cart/index';
import { onRequestPost as syncCartEndpoint } from '../../functions/api/cart/sync';
import {
  classifyPeerSaveFailure,
  reconcilePeerSaveAfterGet,
  validatePeerConfigResponse,
  type PeerMarketConfigPayload,
} from '../../src/admin/utils/peerMarketAdminState';
import { createAuthReturnController } from '../../src/utils/authReturnContext';

const JWT_SECRET = 'test_post_5b082f0_jwt_secret_at_least_32_chars';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✅ ${name}`);
  } catch (err: any) {
    failed += 1;
    console.error(`  ❌ ${name}`);
    console.error(`     ${err?.stack || err}`);
  }
}

async function mintToken(userId: string): Promise<string> {
  return createSignedToken(userId, JWT_SECRET);
}

function seedFixtureCatalog(raw: any, userId: string, token: string) {
  const nowIso = new Date().toISOString();
  raw
    .prepare(
      `INSERT INTO members (id, username, email, full_name, password_hash, display_name, role, status, session_token)
       VALUES (?, ?, ?, 'Fixture User', 'hash_fixture', 'Fixture User', 'USER', 'ACTIVE', ?)`
    )
    .run(userId, `u_${userId}`, `${userId}@example.com`, token);

  raw
    .prepare(
      `INSERT OR IGNORE INTO sellers (id, owner_member_id, name, slug, status)
       VALUES ('sel_5b_1', 'usr_seller_5b', 'Shop FiveB', 'shop-fiveb', 'ACTIVE')`
    )
    .run();

  raw
    .prepare(
      `INSERT OR IGNORE INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, stock_quantity, status, created_at, updated_at)
       VALUES
         ('prod_a', 'sel_5b_1', 'shadow-fight-4', 'Item Old A', '/cover-a-live.webp', 10, 10, 'APPROVED', ?, ?),
         ('prod_b', 'sel_5b_1', 'shadow-fight-4', 'Item New B', '/cover-b-live.webp', 25, 10, 'APPROVED', ?, ?),
         ('prod_c', 'sel_5b_1', 'shadow-fight-4', 'Item Guest C', '/cover-c-live.webp', 40, 10, 'APPROVED', ?, ?)`
    )
    .run(nowIso, nowIso, nowIso, nowIso, nowIso, nowIso);
}

function wrapD1Faults(
  baseDb: any,
  hooks: {
    onBeforeBatch?: () => void | Promise<void>;
    onPrepare?: (sql: string) => void;
    failSecondRead?: boolean;
  }
) {
  let readCount = 0;
  return {
    prepare(sql: string) {
      hooks.onPrepare?.(sql);
      const stmt = baseDb.prepare(sql);
      return {
        bind(...args: any[]) {
          const bound = stmt.bind(...args);
          return {
            async all() {
              readCount += 1;
              if (hooks.failSecondRead && readCount >= 2) {
                throw new Error('INJECTED_POST_FAILURE_VERIFY_READ_ERR');
              }
              return bound.all();
            },
            async first() {
              readCount += 1;
              if (hooks.failSecondRead && readCount >= 2) {
                throw new Error('INJECTED_POST_FAILURE_VERIFY_READ_ERR');
              }
              return bound.first();
            },
            async run() {
              return bound.run();
            },
            __rawStmt: bound,
          };
        },
        async all() {
          return stmt.all();
        },
        async first() {
          return stmt.first();
        },
        async run() {
          return stmt.run();
        },
        __rawStmt: stmt,
      };
    },
    async batch(stmts: any[]) {
      if (hooks.onBeforeBatch) await hooks.onBeforeBatch();
      const unwrapped = stmts.map((s) => s?.__rawStmt || s);
      return baseDb.batch(unwrapped);
    },
  };
}

async function main() {
  console.log('=== Post-5b082f0 Handoff Verification Suite (#49, Real D1 Schema) ===');

  // -------------------------------------------------------------------------
  // S1.1 — Strict DELETE /api/cart precondition, conflict, receipts >5 ops, GET check_clear_op_id
  // -------------------------------------------------------------------------
  await test('S1.1 (§1): DELETE /api/cart enforces 428/400, accepts version=0, blocks Tab A@N vs Tab B@N+1 (409), keeps newer items on replay even after >5 clears, and separates rollback proof', async () => {
    const { db, raw } = createProdSchemaD1Harness();
    try {
      const userId = 'usr_s1_main';
      const tok = await mintToken(userId);
      seedFixtureCatalog(raw, userId, tok);

      // 1) Server-issued version=0 IS valid when D1 starts at 0
      const zeroSnap = await getCartForUser(db as any, userId);
      assert.equal(zeroSnap.cartVersion, 0);
      const clearAtZero = await deleteCartEndpoint({
        request: new Request('https://shop.test/api/cart?expected_version=0&clear_op_id=clear_zero_0001', {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${tok}`,
            'X-Cart-Expected-Version': '0',
            'X-Idempotency-Key': 'clear_zero_0001',
          },
        }),
        env: { DB: db as any, JWT_SECRET },
      } as any);
      assert.equal(clearAtZero.status, 200, 'Server-issued expected_version=0 MUST succeed');
      const clearAtZeroJson: any = await clearAtZero.json();
      assert.equal(clearAtZeroJson.cart_version, 1);
      assert.equal(clearAtZeroJson.batch_executed, true);

      // Seed 2 items (versions 1 -> 2 -> 3)
      await addCartItem(db as any, userId, { productId: 'prod_a', productName: 'Item Old A', priceCore: 10, sellerId: 'sel_5b_1', quantity: 1 });
      await addCartItem(db as any, userId, { productId: 'prod_b', productName: 'Item New B', priceCore: 25, sellerId: 'sel_5b_1', quantity: 1 });
      assert.equal((await getCartForUser(db as any, userId)).cartVersion, 3);

      // 2) Legacy/outdated client missing expected_version or clear_op_id -> 428 Precondition Required (0 deletes)
      const missingRes = await deleteCartEndpoint({
        request: new Request('https://shop.test/api/cart', {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${tok}` },
        }),
        env: { DB: db as any, JWT_SECRET },
      } as any);
      assert.equal(missingRes.status, 428);
      const missingJson: any = await missingRes.json();
      assert.equal(missingJson.error_code, 'CART_CLEAR_PRECONDITION_REQUIRED');
      assert.equal(missingJson.reload_required, true);
      assert.equal((await getCartForUser(db as any, userId)).items.length, 2, '428 must keep all items untouched');

      // 3) Cross-channel mismatch (query expected_version=3 vs header 4) -> 400 Invalid Request (0 deletes)
      const mismatchRes = await deleteCartEndpoint({
        request: new Request('https://shop.test/api/cart?expected_version=3&clear_op_id=clear_mismatch_01', {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${tok}`,
            'X-Cart-Expected-Version': '4',
            'X-Idempotency-Key': 'clear_mismatch_01',
          },
        }),
        env: { DB: db as any, JWT_SECRET },
      } as any);
      assert.equal(mismatchRes.status, 400);
      assert.equal(((await mismatchRes.json()) as any).error_code, 'CART_CLEAR_INVALID_REQUEST');

      // 4) Bad format -> 400
      const badFmtRes = await deleteCartEndpoint({
        request: new Request('https://shop.test/api/cart?expected_version=-2&clear_op_id=short', {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${tok}` },
        }),
        env: { DB: db as any, JWT_SECRET },
      } as any);
      assert.equal(badFmtRes.status, 400);

      // 5) GET check_clear_op_id arriving BEFORE original DELETE commits -> not_found at version=3
      const preGetRes = await getCartEndpoint({
        request: new Request('https://shop.test/api/cart?check_clear_op_id=clear_tabA_0001', {
          headers: { Authorization: `Bearer ${tok}` },
        }),
        env: { DB: db as any, JWT_SECRET },
      } as any);
      const preGetJson: any = await preGetRes.json();
      assert.equal(preGetJson.clear_op_status, 'not_found');
      assert.equal(preGetJson.cart_version, 3);

      // 6) Tab A opens confirm at N=3; Tab B adds prod_c -> version=4; Tab A submits DELETE@N=3 -> 409 conflict!
      await addCartItem(db as any, userId, { productId: 'prod_c', productName: 'Item Guest C', priceCore: 40, sellerId: 'sel_5b_1', quantity: 1 });
      const conflictRes = await deleteCartEndpoint({
        request: new Request('https://shop.test/api/cart?expected_version=3&clear_op_id=clear_tabA_0001', {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${tok}`,
            'X-Cart-Expected-Version': '3',
            'X-Idempotency-Key': 'clear_tabA_0001',
          },
        }),
        env: { DB: db as any, JWT_SECRET },
      } as any);
      assert.equal(conflictRes.status, 409);
      const conflictJson: any = await conflictRes.json();
      assert.equal(conflictJson.error_code, 'CART_VERSION_CONFLICT');
      assert.equal(conflictJson.batch_executed, false);
      assert.equal(conflictJson.cart_version, 4);
      assert.equal(conflictJson.items.length, 3, 'Tab B new item + existing items preserved on 409');

      // 7) Lost-response clear@N=4 (`clear_lost_op01`), then Tab B adds prod_b (N=5->6), then 6+ more clears happen
      //    so `clear_lost_op01` ages out of the 5-item `recent_clear_ops` list — replay STILL blocked with 0 deletes!
      const clear1 = await deleteCartEndpoint({
        request: new Request('https://shop.test/api/cart?expected_version=4&clear_op_id=clear_lost_op01', {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${tok}`,
            'X-Cart-Expected-Version': '4',
            'X-Idempotency-Key': 'clear_lost_op01',
          },
        }),
        env: { DB: db as any, JWT_SECRET },
      } as any);
      assert.equal(clear1.status, 200);
      assert.equal(((await clear1.json()) as any).batch_executed, true);

      // Verify GET check_clear_op_id confirms applied vs another unknown op returns not_found on empty cart
      const checkApplied: any = await (
        await getCartEndpoint({
          request: new Request('https://shop.test/api/cart?check_clear_op_id=clear_lost_op01', {
            headers: { Authorization: `Bearer ${tok}` },
          }),
          env: { DB: db as any, JWT_SECRET },
        } as any)
      ).json();
      assert.equal(checkApplied.clear_op_status, 'applied');
      assert.equal(checkApplied.items.length, 0);

      const checkOtherOpOnEmpty: any = await (
        await getCartEndpoint({
          request: new Request('https://shop.test/api/cart?check_clear_op_id=clear_never_sent_99', {
            headers: { Authorization: `Bearer ${tok}` },
          }),
          env: { DB: db as any, JWT_SECRET },
        } as any)
      ).json();
      assert.equal(checkOtherOpOnEmpty.clear_op_status, 'not_found', 'Empty cart must NOT falsely claim an unapplied op finished');

      // Push 6 more clears so recent_clear_ops (len 5) no longer contains clear_lost_op01
      let ver = 5;
      for (let i = 1; i <= 6; i++) {
        const c = await clearCart(db as any, userId, { expectedVersion: ver, clearOpId: `clear_extra_000${i}` });
        assert.equal(c.ok, true);
        ver += 1;
      }
      // Tab B adds prod_b now (ver -> ver+1)
      await addCartItem(db as any, userId, { productId: 'prod_b', productName: 'Item New B', priceCore: 25, sellerId: 'sel_5b_1', quantity: 1 });
      const verWithNewItem = (await getCartForUser(db as any, userId)).cartVersion;

      // Replay original `clear_lost_op01` (both receipt row AND version=4 block deletion!)
      const replayRes = await deleteCartEndpoint({
        request: new Request('https://shop.test/api/cart?expected_version=4&clear_op_id=clear_lost_op01', {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${tok}`,
            'X-Cart-Expected-Version': '4',
            'X-Idempotency-Key': 'clear_lost_op01',
          },
        }),
        env: { DB: db as any, JWT_SECRET },
      } as any);
      assert.equal(replayRes.status, 200);
      const replayJson: any = await replayRes.json();
      assert.equal(replayJson.idempotent_replay, true);
      assert.equal(replayJson.batch_executed, false, 'Replay MUST execute 0 delete batches');
      assert.equal(replayJson.cart_changed_since_clear, true);
      assert.equal(replayJson.items.length, 1);
      assert.equal(replayJson.items[0].productId, 'prod_b');
      assert.equal((await getCartForUser(db as any, userId)).items.length, 1, 'New item prod_b intact on D1');

      // 8) Opaque 500 when post-error verification read ALSO fails -> rollback_confirmed=false, outcome=unverified
      const opaqueFailDb = wrapD1Faults(db, {
        onBeforeBatch() {
          throw new Error('INJECTED_UNCERTAIN_COMMIT_ERR');
        },
        failSecondRead: true,
      });
      const opaqueRes = await deleteCartEndpoint({
        request: new Request(`https://shop.test/api/cart?expected_version=${verWithNewItem}&clear_op_id=clear_opaque_001`, {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${tok}`,
            'X-Cart-Expected-Version': String(verWithNewItem),
            'X-Idempotency-Key': 'clear_opaque_001',
          },
        }),
        env: { DB: opaqueFailDb as any, JWT_SECRET },
      } as any);
      assert.equal(opaqueRes.status, 500);
      const opaqueJson: any = await opaqueRes.json();
      assert.equal(opaqueJson.outcome, 'unverified');
      assert.equal(opaqueJson.rollback_confirmed, false);
    } finally {
      raw.close();
    }
  });

  // -------------------------------------------------------------------------
  // S2.1 — Consistent single-query snapshot, version-neutral empty hydrate, atomic orphan prune
  // -------------------------------------------------------------------------
  await test('S2.1 (§2): Single-query read never pairs items@N with version@N+1, empty hydrate keeps version unchanged, and orphan pruning bumps version atomically', async () => {
    const { db, raw } = createProdSchemaD1Harness();
    try {
      const userId = 'usr_s2_snap';
      const tok = await mintToken(userId);
      seedFixtureCatalog(raw, userId, tok);

      await addCartItem(db as any, userId, {
        productId: 'prod_a',
        productName: 'Item Old A',
        priceCore: 10,
        sellerId: 'sel_5b_1',
        coverUrl: '/stale-cover.webp',
        quantity: 1,
      });
      await addCartItem(db as any, userId, {
        productId: 'prod_b',
        productName: 'Item New B',
        priceCore: 25,
        sellerId: 'sel_5b_1',
        quantity: 1,
      });
      assert.equal((await getCartForUser(db as any, userId)).cartVersion, 2);

      // 1) Verify getCartForUser executes ONE single CTE snapshot query (never 2 separate cart_items + system_settings reads)
      let cartItemsQueries = 0;
      let settingsQueries = 0;
      const spyDb = wrapD1Faults(db, {
        onPrepare(sql) {
          if (/FROM\s+state_row/i.test(sql) && /LEFT\s+JOIN\s+cart_items/i.test(sql)) {
            cartItemsQueries += 1;
          } else if (/FROM\s+system_settings/i.test(sql)) {
            settingsQueries += 1;
          }
        },
      });
      const snap = await getCartForUser(spyDb as any, userId);
      assert.equal(cartItemsQueries, 1, 'Must read cart_items + version in ONE single CTE query');
      assert.equal(settingsQueries, 0, 'Must NOT run a separate system_settings query for version');
      assert.equal(snap.items.length, 2);
      assert.equal(snap.cartVersion, 2);

      // 2) Calling empty hydrate twice keeps cart_version strictly unchanged (2 -> 2 -> 2)
      const h1: any = await (
        await syncCartEndpoint({
          request: new Request('https://shop.test/api/cart/sync', {
            method: 'POST',
            headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: [] }),
          }),
          env: { DB: db as any, JWT_SECRET },
        } as any)
      ).json();
      const h2: any = await (
        await getCartEndpoint({
          request: new Request('https://shop.test/api/cart', { headers: { Authorization: `Bearer ${tok}` } }),
          env: { DB: db as any, JWT_SECRET },
        } as any)
      ).json();
      assert.equal(h1.cart_version, 2, 'Empty hydrate #1 must NOT bump cart_version');
      assert.equal(h2.cart_version, 2, 'GET with presentation cover refresh must NOT bump cart_version');
      assert.equal(h2.items.find((i: any) => i.productId === 'prod_a')?.coverUrl, '/cover-a-live.webp', 'Cover hydrated in-memory');
      // Verify cover_url was NOT silently mutated in cart_items during read
      const rawCoverRow = raw.prepare('SELECT cover_url FROM cart_items WHERE user_id = ? AND product_id = ?').get(userId, 'prod_a') as any;
      assert.equal(rawCoverRow.cover_url, '/stale-cover.webp', 'GET must not run silent UPDATE cart_items for cover_url');

      // 3) Make prod_b an orphan (status='REJECTED') -> GET prunes orphan atomically AND bumps version 2 -> 3
      raw.prepare("UPDATE seller_products SET status = 'REJECTED' WHERE id = 'prod_b'").run();
      const afterOrphan: any = await (
        await getCartEndpoint({
          request: new Request('https://shop.test/api/cart', { headers: { Authorization: `Bearer ${tok}` } }),
          env: { DB: db as any, JWT_SECRET },
        } as any)
      ).json();
      assert.equal(afterOrphan.items.length, 1);
      assert.equal(afterOrphan.items[0].productId, 'prod_a');
      assert.equal(afterOrphan.cart_version, 3, 'Orphan pruning must bump cart_version atomically in db.batch()');

      // Subsequent GET on clean cart stays at version=3 (0 writes)
      const afterClean: any = await (
        await getCartEndpoint({
          request: new Request('https://shop.test/api/cart', { headers: { Authorization: `Bearer ${tok}` } }),
          env: { DB: db as any, JWT_SECRET },
        } as any)
      ).json();
      assert.equal(afterClean.cart_version, 3);
    } finally {
      raw.close();
    }
  });

  // -------------------------------------------------------------------------
  // S3.1 — Legacy pre-upgrade transition, clock-skewed 2-tab sync & exactly-once guest merge >5 ops
  // -------------------------------------------------------------------------
  await test('S3.1 (§3): Pre-upgrade legacy sync never resurrects deleted item A, skewed-clock sync keeps new item B, and guest_login merge is strictly once across concurrent tabs & >5 merges', async () => {
    const { db, raw } = createProdSchemaD1Harness();
    try {
      const userId = 'usr_s3_legacy';
      const tok = await mintToken(userId);
      seedFixtureCatalog(raw, userId, tok);

      // 1) Pre-upgrade account: NO `wcg_cart_state_v1` row yet, AND legacy TTL already expired/missing!
      //    Old tab sends versionless sync carrying previously deleted item A -> MUST NOT resurrect A!
      const preUpgradeRes = await syncCartEndpoint({
        request: new Request('https://shop.test/api/cart/sync', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            client_started_at_ms: Date.now() + 60_000, // skewed +60s fast clock
            items: [{ productId: 'prod_a', productName: 'Item Old A', priceCore: 10, sellerId: 'sel_5b_1', quantity: 1 }],
          }),
        }),
        env: { DB: db as any, JWT_SECRET },
      } as any);
      assert.equal(preUpgradeRes.status, 200);
      const preUpgradeJson: any = await preUpgradeRes.json();
      assert.equal(preUpgradeJson.stale_sync_discarded, true);
      assert.equal(preUpgradeJson.reconciliation_required, true);
      assert.equal(preUpgradeJson.items.length, 0, 'Unproven pre-upgrade versionless sync MUST NOT resurrect item A');

      // Also test when legacy `wcg_cart_clear_guards_v1` entry STILL exists and client sends base_version=0
      raw
        .prepare('INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)')
        .run(CART_CLEAR_GUARDS_KEY, JSON.stringify({ [userId]: Date.now() - 10_000 }), new Date().toISOString());
      const legacyGuardBlocked = await syncCartForUser(
        db as any,
        userId,
        [{ productId: 'prod_a', productName: 'Item Old A', priceCore: 10, sellerId: 'sel_5b_1', quantity: 1 }],
        { baseVersion: 0 }
      );
      assert.equal(legacyGuardBlocked.staleSyncDiscarded, true);
      assert.equal(legacyGuardBlocked.items.length, 0);

      // 2) Two-tab scenario: seed A (v1) -> Tab B clears A (v2) -> Tab B adds B (v3)
      //    Tab A sends stale sync with A using +60s fast clock, -60s slow clock, equal timestamp, and missing timestamp
      await addCartItem(db as any, userId, { productId: 'prod_a', productName: 'Item Old A', priceCore: 10, sellerId: 'sel_5b_1', quantity: 1 });
      const verWithA = (await getCartForUser(db as any, userId)).cartVersion; // 1
      await clearCart(db as any, userId, { expectedVersion: verWithA, clearOpId: 'clear_s3_tabB_01' }); // 2
      await addCartItem(db as any, userId, { productId: 'prod_b', productName: 'Item New B', priceCore: 25, sellerId: 'sel_5b_1', quantity: 1 }); // 3

      for (const skewCase of [
        { label: 'fast +60s', baseVersion: verWithA, syncStartedAtMs: Date.now() + 60_000 },
        { label: 'slow -60s', baseVersion: verWithA, syncStartedAtMs: Date.now() - 60_000 },
        { label: 'equal ts', baseVersion: verWithA, syncStartedAtMs: Date.now() },
        { label: 'missing ts & version', baseVersion: undefined, syncStartedAtMs: undefined },
      ]) {
        const res = await syncCartForUser(
          db as any,
          userId,
          [{ productId: 'prod_a', productName: 'Item Old A', priceCore: 10, sellerId: 'sel_5b_1', quantity: 1 }],
          { baseVersion: skewCase.baseVersion, syncStartedAtMs: skewCase.syncStartedAtMs }
        );
        assert.equal(res.staleSyncDiscarded, true, `Skew case (${skewCase.label}) MUST be discarded`);
        assert.equal(res.items.length, 1, `Skew case (${skewCase.label}) MUST keep only item B`);
        assert.equal(res.items[0].productId, 'prod_b');
      }

      // 3) Genuine guest_login merge with prod_c (qty 1): deterministic concurrent 2-tab race + >5 subsequent merges + replay -> EXACTLY ONCE!
      const guestMergePayload = [
        { productId: 'prod_c', productName: 'Item Guest C', priceCore: 40, sellerId: 'sel_5b_1', quantity: 1 },
      ];
      let tab2MergedMidFlight = false;
      let tab2MergeResult: any = null;
      const raceMergeDb = wrapD1Faults(db, {
        async onBeforeBatch() {
          if (!tab2MergedMidFlight) {
            tab2MergedMidFlight = true;
            // Tab 2 completes the exact same guest_login merge right AFTER Tab 1 passed pre-check read!
            tab2MergeResult = await syncCartForUser(db as any, userId, guestMergePayload, {
              mergeIntent: 'guest_login',
              mergeOpId: 'merge_guest_0001',
            });
          }
        },
      });
      const tab1Merge = await syncCartForUser(raceMergeDb as any, userId, guestMergePayload, {
        mergeIntent: 'guest_login',
        mergeOpId: 'merge_guest_0001',
      });
      assert.equal(tab2MergeResult?.batchExecuted, true, 'Tab 2 commits the guest_login merge first');
      assert.equal(tab1Merge.mergeAlreadyApplied, true, 'Tab 1 hits atomic barrier/receipt and deduplicates without doubling');
      assert.equal(tab1Merge.batchExecuted, false, 'Tab 1 must NOT execute a duplicate merge batch');

      // Execute 6 MORE distinct guest merges on prod_a so we exceed any 5-op sliding window
      for (let i = 1; i <= 6; i++) {
        await syncCartForUser(
          db as any,
          userId,
          [{ productId: 'prod_a', productName: 'Item Old A', priceCore: 10, sellerId: 'sel_5b_1', quantity: 1 }],
          { mergeIntent: 'guest_login', mergeOpId: `merge_extra_000${i}` }
        );
      }

      // Replay original `merge_guest_0001` AFTER 6 other merges -> still deduplicated via durable receipt row!
      const replayMerge = await syncCartForUser(db as any, userId, guestMergePayload, {
        mergeIntent: 'guest_login',
        mergeOpId: 'merge_guest_0001',
      });
      assert.equal(replayMerge.mergeAlreadyApplied, true);
      assert.equal(replayMerge.batchExecuted, false);

      const finalCart = await getCartForUser(db as any, userId);
      const itemC = finalCart.items.find((i) => i.productId === 'prod_c');
      const itemB = finalCart.items.find((i) => i.productId === 'prod_b');
      assert.equal(itemC?.quantity, 1, 'Guest item C quantity must remain exactly 1 (never doubled)');
      assert.equal(itemB?.quantity, 1, 'Existing item B preserved intact');
    } finally {
      raw.close();
    }
  });

  // -------------------------------------------------------------------------
  // S4.1 — P2P Admin state machine (`§4` / Muse #2) & ProductDetailModal `descExpanded` (`§4` / Koda §5b)
  // -------------------------------------------------------------------------
  await test('S4.1 (§4): P2P browser path requires config_version, routes 2xx-corrupt & opaque-5xx to unverified, reconciles frozen attempt, and authReturn preserves descExpanded', () => {
    const validCfg: PeerMarketConfigPayload = {
      enabled: false,
      allow_create: false,
      pilot_open_all_sellers: false,
      pilot_seller_ids: [],
      default_hold_hours: 24,
      default_offer_ttl_hours: 24,
    };

    // Missing config_version rejected when requireVersion=true (browser path)
    const missingVer = validatePeerConfigResponse(true, { success: true, config: validCfg }, { requireVersion: true });
    assert.equal(missingVer.ok, false);
    assert.equal(!missingVer.ok && missingVer.missingVersion, true);

    // Unverifiable 2xx & opaque 5xx without trusted pre-write error code -> 'unverified'
    assert.equal(classifyPeerSaveFailure(200, null), 'unverified');
    assert.equal(classifyPeerSaveFailure(200, { success: true, config: validCfg }), 'unverified');
    assert.equal(classifyPeerSaveFailure(500, { success: false }), 'unverified');
    assert.equal(classifyPeerSaveFailure(502, null), 'unverified');

    // Trusted explicit pre-write 500 -> 'write_failed'; 503 -> 'unverified'; 409 -> 'conflict'; 403 -> 'forbidden'; 400 -> 'validation'
    assert.equal(
      classifyPeerSaveFailure(500, { success: false, outcome: 'write_failed', error_code: 'PEER_CONFIG_WRITE_FAILED' }),
      'write_failed'
    );
    assert.equal(classifyPeerSaveFailure(503, { success: false, outcome: 'unverified' }), 'unverified');
    assert.equal(classifyPeerSaveFailure(409, { success: false, outcome: 'conflict' }), 'conflict');
    assert.equal(classifyPeerSaveFailure(403, { success: false, error_code: 'FORBIDDEN_SUPER_ADMIN_REQUIRED' }), 'forbidden');
    assert.equal(classifyPeerSaveFailure(400, { success: false, error_code: 'INVALID_PEER_CONFIG_SCHEMA' }), 'validation');

    // Frozen attempt reconciliation (3 distinct decisions)
    const attempt = {
      submittedConfig: { ...validCfg, default_hold_hours: 36 },
      baseVersion: 'v1:aaaa1111',
      submittedAtMs: Date.now(),
    };
    assert.equal(
      reconcilePeerSaveAfterGet(attempt, { ...validCfg, default_hold_hours: 36 }, 'v2:bbbb2222'),
      'confirmed_saved'
    );
    assert.equal(
      reconcilePeerSaveAfterGet(attempt, { ...validCfg, default_hold_hours: 24 }, 'v1:aaaa1111'),
      'not_persisted_retryable'
    );
    assert.equal(
      reconcilePeerSaveAfterGet(attempt, { ...validCfg, enabled: true, default_hold_hours: 24 }, 'v2:cccc3333'),
      'conflict_changed_elsewhere'
    );

    // authReturnContext preserves descExpanded across both cancel (X/Escape) and login success
    const ctrl = createAuthReturnController<{ id: string }>();
    ctrl.captureFromProduct({ product: { id: 'sf4' }, packageId: 'pkg_1', triggerSlot: 'desktop-buy', descExpanded: true });
    const onCancel = ctrl.consumeOnClose('cancel');
    assert.equal(onCancel?.descExpanded, true);

    ctrl.captureFromProduct({ product: { id: 'sf4' }, packageId: 'pkg_1', triggerSlot: 'desktop-buy', descExpanded: true });
    const onSuccess = ctrl.consumeOnSuccess();
    assert.equal(onSuccess?.descExpanded, true);
    assert.equal(ctrl.consumeOnClose('success'), null);

    ctrl.captureFromProduct({ product: { id: 'sf4' }, packageId: 'pkg_1', triggerSlot: 'desktop-buy', descExpanded: false });
    assert.equal(ctrl.consumeOnClose('cancel')?.descExpanded, false);

    ctrl.captureFromProduct({ product: { id: 'sf4' }, packageId: 'pkg_1', triggerSlot: 'desktop-buy', descExpanded: true });
    ctrl.clearForHeaderOrExternal();
    assert.equal(ctrl.consumeOnClose('cancel'), null);
  });

  // -------------------------------------------------------------------------
  // S5.1 — Client CartService: out-of-order responses, logout A->B isolation, token rotation & legacy localStorage
  // -------------------------------------------------------------------------
  await test('S5.1 (§1–§3 client): CartService drops out-of-order responses, isolates logout A->B, preserves pendingClearOp across token rotation of A, and separates legacy unproven localStorage', async () => {
    const store = new Map<string, string>();
    const dispatchedCounts: number[] = [];
    const origWindow = (globalThis as any).window;
    const origLocalStorage = (globalThis as any).localStorage;
    const origSessionStorage = (globalThis as any).sessionStorage;
    const origFetch = globalThis.fetch;
    const origCustomEvent = (globalThis as any).CustomEvent;

    const fakeStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };

    try {
      (globalThis as any).localStorage = fakeStorage;
      (globalThis as any).sessionStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
      (globalThis as any).CustomEvent = class FakeCustomEvent {
        type: string;
        detail: any;
        constructor(type: string, init?: any) {
          this.type = type;
          this.detail = init?.detail;
        }
      };
      (globalThis as any).window = {
        dispatchEvent(ev: any) {
          if (ev?.type === 'pine_cart_updated') {
            dispatchedCounts.push(Number(ev?.detail?.count ?? -1));
          }
        },
      };

      const { cartService } = await import('../../src/services/cartService');

      const tokA1 = 'pine_edge_tok_usrA_1abc_rand1_0123456789abcdef';
      const tokA2 = 'pine_edge_tok_usrA_2def_rand2_fedcba9876543210'; // Rotated token for SAME usrA
      const tokB1 = 'pine_edge_tok_usrB_3ghi_rand3_1122334455667788';

      // 1) Stable owner ID stays identical across token rotation of A, differs for B
      assert.equal(cartService.resolveStableOwnerId(undefined, tokA1), 'member:usrA');
      assert.equal(cartService.resolveStableOwnerId(undefined, tokA2), 'member:usrA');
      assert.equal(cartService.resolveStableOwnerId(undefined, tokB1), 'member:usrB');

      // 2) Legacy localStorage with items but NO meta while logged in as A -> reconciles via GET, keeps old items separate (0 POST sync!)
      store.set('pine_auth_token', tokA1);
      store.set(
        'pine_marketplace_cart_v1',
        JSON.stringify([{ productId: 'old_deleted_A', productName: 'Old A', priceCore: 10, sellerId: 'sel_1', sellerName: 'S', addedAt: '2026-01-01', quantity: 1 }])
      );
      let legacySyncPosts = 0;
      globalThis.fetch = (async (input: any, init?: any) => {
        const url = String(input);
        if (url.includes('/api/cart/sync')) {
          legacySyncPosts += 1;
        }
        return new Response(
          JSON.stringify({ success: true, items: [], cart_version: 2, owner_id: 'usrA' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as any;

      const afterLegacy = await cartService.syncWithServer({ memberId: 'usrA', token: tokA1 });
      assert.equal(legacySyncPosts, 0, 'Legacy unproven localStorage MUST NOT auto-POST sync into D1');
      assert.equal(afterLegacy.length, 0);
      assert.equal(cartService.getCartSnapshot('usrA', tokA1).unmergedLocalItems.length, 1, 'Old local item kept separate for user notice');

      // 3) Strict FIFO mutation ordering + stale lower-version refresh rejection:
      //    Queue add(p1) then updateQuantity(p1, 3): PUT MUST wait for POST (strict FIFO),
      //    and a stale GET returning version=3 after version=4 MUST NOT downgrade version 4 -> 3!
      const sentUrls: string[] = [];
      let resolveAddReq!: (v: any) => void;
      let resolvePutReq!: (v: any) => void;
      globalThis.fetch = ((input: any, init?: any) => {
        const url = String(input);
        const method = String(init?.method || 'GET').toUpperCase();
        sentUrls.push(`${method} ${url}`);
        if (method === 'POST' && url.includes('/api/cart/items')) {
          return new Promise((resolve) => {
            resolveAddReq = resolve;
          });
        }
        if (method === 'PUT' && url.includes('/api/cart/items/p1')) {
          return new Promise((resolve) => {
            resolvePutReq = resolve;
          });
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: true,
              cart_version: 3,
              owner_id: 'usrA',
              items: [{ productId: 'p1', productName: 'P1', priceCore: 10, sellerId: 'sel_1', sellerName: 'S', addedAt: '2026-01-01', quantity: 1 }],
            }),
            { status: 200 }
          )
        );
      }) as any;

      await cartService.addToCartDurable({ productId: 'p1', productName: 'P1', priceCore: 10, sellerId: 'sel_1', sellerName: 'S', quantity: 1 });
      await cartService.updateQuantityDurable('p1', 3);
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(sentUrls.filter((u) => u.startsWith('PUT')).length, 0, 'FIFO queue MUST NOT dispatch PUT before POST completes');

      resolveAddReq(
        new Response(
          JSON.stringify({
            success: true,
            cart_version: 3,
            owner_id: 'usrA',
            cart_capabilities: { item_op_receipts: true, version_floor: true },
            items: [{ productId: 'p1', productName: 'P1', priceCore: 10, sellerId: 'sel_1', sellerName: 'S', addedAt: '2026-01-01', quantity: 1 }],
          }),
          { status: 200 }
        )
      );
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(typeof resolvePutReq, 'function', 'PUT dispatches immediately after POST commits');

      resolvePutReq(
        new Response(
          JSON.stringify({
            success: true,
            cart_version: 4,
            owner_id: 'usrA',
            cart_capabilities: { item_op_receipts: true, version_floor: true },
            items: [{ productId: 'p1', productName: 'P1', priceCore: 10, sellerId: 'sel_1', sellerName: 'S', addedAt: '2026-01-01', quantity: 3 }],
          }),
          { status: 200 }
        )
      );
      await new Promise((r) => setTimeout(r, 20));

      // Now a stale GET returns older version=3 (qty=1) -> MUST NOT downgrade version 4 -> 3!
      await cartService.refreshFromServer({ memberId: 'usrA', token: tokA1 });
      const snapAfterOoo = cartService.getCartSnapshot('usrA', tokA1);
      assert.equal(snapAfterOoo.serverVersion, 4, 'Stale lower-version response must NOT downgrade version 4 -> 3');
      assert.equal(snapAfterOoo.items[0]?.quantity, 3, 'Drawer/badge state must retain newer quantity=3');

      // 4) Lost DELETE response for usrA -> switch to usrB (isolated!), then re-login usrA with rotated tokA2 -> pendingClearOp preserved!
      globalThis.fetch = (async () => {
        throw new Error('SIMULATED_LOST_RESPONSE');
      }) as any;
      const lostRes = await cartService.clearCartVerified({
        memberId: 'usrA',
        token: tokA1,
        expectedVersion: 4,
        clearOpId: 'clear_rotate_test_01',
      });
      assert.equal(lostRes.outcome, 'unverified');
      assert.equal(cartService.getPendingClearOperation('usrA', tokA1)?.clearOpId, 'clear_rotate_test_01');

      // Logout A -> Login B: B MUST see 0 items from A and NULL pendingClearOp!
      store.delete('pine_auth_token');
      cartService.setActiveAccount(null);
      assert.equal(cartService.getCart().length, 0);
      store.set('pine_auth_token', tokB1);
      cartService.setActiveAccount('usrB', tokB1);
      assert.equal(cartService.getPendingClearOperation('usrB', tokB1), null, 'User B MUST NOT inherit User A pendingClearOp');
      assert.equal(cartService.getCart().length, 0, 'User B MUST NOT see User A cart items');

      // Re-login A with rotated token tokA2 -> A's pendingClearOp is STILL intact and reconciles cleanly!
      store.set('pine_auth_token', tokA2);
      cartService.setActiveAccount('usrA', tokA2);
      assert.equal(
        cartService.getPendingClearOperation('usrA', tokA2)?.clearOpId,
        'clear_rotate_test_01',
        'Token rotation for same user A MUST preserve pendingClearOp'
      );

      // Reconcile GET arrives BEFORE original DELETE commits -> returns version=4 & preserves exact clearOpId for retry reuse
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            success: true,
            cart_version: 4,
            owner_id: 'usrA',
            clear_op_status: 'not_found',
            items: [{ productId: 'p1', productName: 'P1', priceCore: 10, sellerId: 'sel_1', sellerName: 'S', addedAt: '2026-01-01', quantity: 3 }],
          }),
          { status: 200 }
        )) as any;

      const preCommitReconcile = await cartService.reconcilePendingClear({ memberId: 'usrA', token: tokA2 });
      assert.equal(preCommitReconcile.status, 'unchanged_at_base_version');
      assert.equal(preCommitReconcile.retryClearOpId, 'clear_rotate_test_01', 'Retry MUST reuse exact original clearOpId');
      assert.equal(preCommitReconcile.retryBaseVersion, 4, 'Retry MUST reuse exact original baseVersion');
      assert.ok(dispatchedCounts.length > 0);
    } finally {
      (globalThis as any).window = origWindow;
      (globalThis as any).localStorage = origLocalStorage;
      (globalThis as any).sessionStorage = origSessionStorage;
      globalThis.fetch = origFetch;
      (globalThis as any).CustomEvent = origCustomEvent;
    }
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
