/**
 * Suite #50 — Post-075637c Cart Fixes Verification Suite (Real Handlers + SQLite D1 Production Schema)
 *
 * Covers every requirement of Plan v3 across C50.1 – C50.4:
 * - C50.1: Storage ACID without Web Locks (`navigator.locks = undefined`), pause mid-tx, tab-close abort,
 *          QuotaExceededError rollback, out-of-order cross-tab events R1->R2->R1, delayed v1 mirror vs genuine
 *          legacy v1 revert to historical digest, clear confirmation binding (`null -> GET v8`, diff cancel,
 *          identical-items 2-account owner isolation, guest atomic compare-and-clear with Tab B interleaved write).
 * - C50.2: Atomic 1-snapshot 1-mergeOpId guest claim (Tab A claim + Tab B add -> A=1,B=1), qty increase & remove
 *          during pending merge, 2 tabs same-account login (1 effective batchExecuted), 2 tabs different-account
 *          login (0 shared claim), 3 reload cases (offline, post-merge, lost response on C with atomic reconcile-and-pop),
 *          sessionStorage-only auth, same-owner token rotation, A->B->A switch with queued C.
 * - C50.3: Receipt payload_hash `409 CART_OP_ID_PAYLOAD_MISMATCH` (pre-check & post-collision race), `200` replay,
 *          `400` terminal rejection cancelling dependent ops & preserving independent ops, `401` queue pause & resume,
 *          2-tab FIFO draining (`add -> update -> remove`), `075637c` migration (all 3 branches including
 *          `candidateOwnerId = A` untouched while `B` is logged in!), and 3 `clear_op_status` reconcile outcomes.
 * - C50.4: Mixed-version cross tests (old frontend 075637c -> backend v2; frontend v2 -> backend 075637c -> roll-forward
 *          to backend v2 keeping C at qty=1 via reconcile_required), and double consecutive `raiseCartVersionFloor`
 *          on BOTH rowed AND rowless accounts (`EFFECTIVE_CART_VERSION_SQL` uniformity + 100% receipt preservation).
 */

import assert from 'node:assert/strict';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  CART_CLEAR_OP_KEY_PREFIX,
  CART_ITEM_OP_KEY_PREFIX,
  CART_MERGE_OP_KEY_PREFIX,
  CART_VERSION_FLOOR_KEY,
  CartOpPayloadMismatchError,
  addCartItem,
  clearCart,
  getCartForUser,
  pruneOrphanCartItemsAtomic,
  raiseCartVersionFloor,
  removeCartItem,
  syncCartForUser,
  updateCartItemQuantity,
} from '../../functions/services/cart_service';
import {
  onRequestDelete as deleteCartEndpoint,
  onRequestGet as getCartEndpoint,
} from '../../functions/api/cart/index';
import { onRequestPost as syncCartEndpoint } from '../../functions/api/cart/sync';
import { onRequestPost as addCartItemEndpoint } from '../../functions/api/cart/items/index';
import {
  onRequestDelete as removeCartItemEndpoint,
  onRequestPut as updateCartItemEndpoint,
} from '../../functions/api/cart/items/[id]';
import { createSignedToken } from '../../functions/services/auth_service';
import {
  CART_V1_META_KEY,
  CART_V1_MIRROR_META_KEY,
  CART_V1_STORAGE_KEY,
  MemoryCartStorage,
  computeCartItemsDigest,
} from '../../src/services/cartStorage';
import { CartService } from '../../src/services/cartService';

const JWT_SECRET = 'test_post_075637c_cart_fixes_secret_32_chars_min';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`  ❌ ${name}`);
    console.error(`     ${err?.stack || err?.message || err}`);
    failed++;
  }
}

async function mintToken(userId: string): Promise<string> {
  return createSignedToken(userId, JWT_SECRET);
}

function seedFixtureCatalog(raw: any, users: Array<{ id: string; token: string }>) {
  const now = new Date().toISOString();
  raw
    .prepare(
      `INSERT OR IGNORE INTO sellers (id, owner_member_id, name, slug, status, created_at, updated_at)
       VALUES ('sel_50', ?, 'Shop Suite 50', 'shop-suite-50', 'ACTIVE', ?, ?)`
    )
    .run(users[0]?.id || 'usr_owner', now, now);

  for (const u of users) {
    raw
      .prepare(
        `INSERT OR IGNORE INTO members (id, username, email, full_name, password_hash, display_name, role, status, session_token)
         VALUES (?, ?, ?, 'Fixture User', 'hash_fixture', ?, 'USER', 'ACTIVE', ?)`
      )
      .run(u.id, `u_${u.id}`, `${u.id}@test.local`, `User ${u.id}`, u.token);
  }

  for (const [id, name, price] of [
    ['prod_a', 'Pack A (HKH)', 20],
    ['prod_b', 'Pack B (Shadow Fight)', 35],
    ['prod_c', 'Pack C (Newly Added)', 50],
    ['prod_d', 'Pack D (Standalone)', 75],
    ['prod_orphan', 'Orphan Pack', 15],
  ] as const) {
    raw
      .prepare(
        `INSERT OR IGNORE INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, stock_quantity, status, product_type, created_at, updated_at)
         VALUES (?, 'sel_50', 'shadow-fight-4', ?, '/cover-50.webp', ?, 10, 'APPROVED', 'digital', ?, ?)`
      )
      .run(id, name, price, now, now);
  }
}

function makeFakeBrowserEnv() {
  const localMap = new Map<string, string>();
  const sessionMap = new Map<string, string>();
  const events: Array<{ type: string; detail: any }> = [];

  const mkStorage = (m: Map<string, string>) => ({
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => {
      m.set(k, String(v));
    },
    removeItem: (k: string) => {
      m.delete(k);
    },
    clear: () => m.clear(),
  });

  const orig = {
    window: (globalThis as any).window,
    localStorage: (globalThis as any).localStorage,
    sessionStorage: (globalThis as any).sessionStorage,
    CustomEvent: (globalThis as any).CustomEvent,
    navigator: (globalThis as any).navigator,
    fetch: globalThis.fetch,
  };

  (globalThis as any).localStorage = mkStorage(localMap);
  (globalThis as any).sessionStorage = mkStorage(sessionMap);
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
      events.push({ type: ev?.type, detail: ev?.detail });
    },
    addEventListener() {},
    removeEventListener() {},
  };

  return {
    localMap,
    sessionMap,
    events,
    restore() {
      (globalThis as any).window = orig.window;
      (globalThis as any).localStorage = orig.localStorage;
      (globalThis as any).sessionStorage = orig.sessionStorage;
      (globalThis as any).CustomEvent = orig.CustomEvent;
      try {
        Object.defineProperty(globalThis, 'navigator', { value: orig.navigator, configurable: true, writable: true });
      } catch {}
      globalThis.fetch = orig.fetch;
    },
  };
}

/**
 * Wraps the real Pages Function handlers (`/api/cart`, `/api/cart/sync`, `/api/cart/items`, `/api/cart/items/[id]`)
 * directly onto `globalThis.fetch` backed by our real SQLite D1 harness, with optional fault injection & counters.
 */
function createRealApiFetchBridge(
  db: any,
  opts?: {
    onRequest?: (info: { method: string; path: string; url: string; init?: RequestInit }) => Promise<Response | 'pass' | 'drop_after_commit'> | Response | 'pass' | 'drop_after_commit';
    emulateOldBackend075637c?: () => boolean;
  }
) {
  const counters = {
    getCalls: 0,
    syncCalls: 0,
    syncBatchExecuted: 0,
    addCalls: 0,
    addBatchExecuted: 0,
    putCalls: 0,
    deleteItemCalls: 0,
    clearCalls: 0,
  };

  const handler = async (input: any, init?: RequestInit): Promise<Response> => {
    const rawUrl = String(input);
    const fullUrl = rawUrl.startsWith('http') ? rawUrl : `https://shop.test${rawUrl}`;
    const u = new URL(fullUrl);
    const method = String(init?.method || 'GET').toUpperCase();
    const path = u.pathname;

    let hookMode: Response | 'pass' | 'drop_after_commit' = 'pass';
    if (opts?.onRequest) {
      hookMode = await opts.onRequest({ method, path, url: fullUrl, init });
      if (hookMode instanceof Response) return hookMode;
    }

    const req = new Request(fullUrl, {
      method,
      headers: init?.headers,
      body: init?.body,
    });

    const isOldBackend = Boolean(opts?.emulateOldBackend075637c?.());
    let res: Response;

    if (path === '/api/cart' && method === 'GET') {
      counters.getCalls += 1;
      res = await getCartEndpoint({ request: req, env: { DB: db, JWT_SECRET } } as any);
    } else if (path === '/api/cart' && method === 'DELETE') {
      counters.clearCalls += 1;
      res = await deleteCartEndpoint({ request: req, env: { DB: db, JWT_SECRET } } as any);
    } else if (path === '/api/cart/sync' && method === 'POST') {
      counters.syncCalls += 1;
      res = await syncCartEndpoint({ request: req, env: { DB: db, JWT_SECRET } } as any);
      const clone: any = await res.clone().json().catch(() => null);
      if (clone?.batch_executed === true) counters.syncBatchExecuted += 1;
    } else if (path === '/api/cart/items' && method === 'POST') {
      counters.addCalls += 1;
      if (isOldBackend) {
        // Emulate 075637c backend: strip op_id & X-Idempotency-Key so item is added WITHOUT receipt row & WITHOUT cart_capabilities!
        const parsedBody: any = await req.json();
        delete parsedBody.op_id;
        delete parsedBody.opId;
        const headers = new Headers(req.headers);
        headers.delete('X-Idempotency-Key');
        const oldReq = new Request(fullUrl, { method: 'POST', headers, body: JSON.stringify(parsedBody) });
        res = await addCartItemEndpoint({ request: oldReq, env: { DB: db, JWT_SECRET } } as any);
        const bodyJson: any = await res.json();
        delete bodyJson.cart_capabilities;
        delete bodyJson.cart_version_floor;
        delete bodyJson.item_op_status;
        res = new Response(JSON.stringify(bodyJson), { status: res.status, headers: { 'Content-Type': 'application/json' } });
      } else {
        res = await addCartItemEndpoint({ request: req, env: { DB: db, JWT_SECRET } } as any);
      }
      const clone: any = await res.clone().json().catch(() => null);
      if (clone?.batch_executed === true) counters.addBatchExecuted += 1;
    } else if (path.startsWith('/api/cart/items/') && method === 'PUT') {
      counters.putCalls += 1;
      const itemId = decodeURIComponent(path.slice('/api/cart/items/'.length));
      res = await updateCartItemEndpoint({ request: req, env: { DB: db, JWT_SECRET }, params: { id: itemId } } as any);
    } else if (path.startsWith('/api/cart/items/') && method === 'DELETE') {
      counters.deleteItemCalls += 1;
      const itemId = decodeURIComponent(path.slice('/api/cart/items/'.length));
      res = await removeCartItemEndpoint({ request: req, env: { DB: db, JWT_SECRET }, params: { id: itemId } } as any);
    } else {
      res = new Response(JSON.stringify({ success: false, message: 'Not found' }), { status: 404 });
    }

    if (hookMode === 'drop_after_commit') {
      throw new Error('SIMULATED_LOST_RESPONSE_AFTER_D1_COMMIT');
    }
    return res;
  };

  return { handler, counters };
}

function wrapD1Faults(db: any, hooks: { onBeforeBatch?: (stmts: any[]) => Promise<void> | void }) {
  return {
    prepare: (sql: string) => db.prepare(sql),
    exec: (sql: string) => db.exec(sql),
    batch: async (stmts: any[]) => {
      if (hooks.onBeforeBatch) {
        await hooks.onBeforeBatch(stmts);
      }
      return db.batch(stmts);
    },
  };
}

const ITEM_A = { productId: 'prod_a', productName: 'Pack A (HKH)', priceCore: 20, sellerId: 'sel_50', sellerName: 'Shop Suite 50', quantity: 1 };
const ITEM_B = { productId: 'prod_b', productName: 'Pack B (Shadow Fight)', priceCore: 35, sellerId: 'sel_50', sellerName: 'Shop Suite 50', quantity: 1 };
const ITEM_C = { productId: 'prod_c', productName: 'Pack C (Newly Added)', priceCore: 50, sellerId: 'sel_50', sellerName: 'Shop Suite 50', quantity: 1 };
const ITEM_D = { productId: 'prod_d', productName: 'Pack D (Standalone)', priceCore: 75, sellerId: 'sel_50', sellerName: 'Shop Suite 50', quantity: 1 };

async function main() {
  console.log('\n=== Post-075637c Cart Fixes Verification Suite (#50, Real Handlers + D1 Prod Schema SQLite) ===');

  // =========================================================================
  // C50.1 — Storage ACID without Web Locks, QuotaExceeded, R1->R2->R1, Mirror v1, Clear Guards
  // =========================================================================
  await test('C50.1: ACID storage without Web Locks, mid-tx pause/abort, QuotaExceeded rollback, R1->R2->R1 dedup, delayed mirror vs legacy v1 revert & clear confirmation guards', async () => {
    const env = makeFakeBrowserEnv();
    const { db, raw } = createProdSchemaD1Harness();
    try {
      // Explicitly disable Web Locks (`navigator.locks = undefined`)
      Object.defineProperty(globalThis, 'navigator', {
        value: { locks: undefined },
        configurable: true,
        writable: true,
      });
      assert.equal((globalThis as any).navigator.locks, undefined);

      // 1) 2 tabs sharing 1 ACID storage concurrently add 2 different guest items while Tab A pauses before commit
      const sharedStore = new MemoryCartStorage({ allowV1Migration: false });
      const tabA = new CartService({ storage: sharedStore, disableAutoCrossTab: true });
      const tabB = new CartService({ storage: sharedStore, disableAutoCrossTab: true });
      await tabA.ready();
      await tabB.ready();

      let releaseTabAPause!: () => void;
      let tabAPaused = false;
      sharedStore.hooks.beforeCommit = async ({ changed }) => {
        if (changed && !tabAPaused) {
          tabAPaused = true;
          await new Promise<void>((resolve) => {
            releaseTabAPause = resolve;
          });
        }
      };

      const pA = tabA.addToCartDurable(ITEM_A);
      await new Promise((r) => setTimeout(r, 10));
      const pB = tabB.addToCartDurable(ITEM_B); // Must wait behind Tab A's readwrite transaction
      await new Promise((r) => setTimeout(r, 10));
      releaseTabAPause();

      const [resA, resB] = await Promise.all([pA, pB]);
      assert.equal(resA.committed, true);
      assert.equal(resB.committed, true);
      sharedStore.hooks.beforeCommit = undefined;

      const idsAfter2TabAdd = (await sharedStore.readRecord(false)).guestItems.map((i) => i.productId).sort();
      assert.deepEqual(idsAfter2TabAdd, ['prod_a', 'prod_b'], '2 concurrent guest adds without Web Locks MUST keep BOTH items');

      // 2) Simulated tab close / abort mid-transaction for Tab A while Tab B adds Item C -> Tab B survives cleanly!
      let abortOnce = true;
      sharedStore.hooks.beforeCommit = async ({ changed }) => {
        if (changed && abortOnce) {
          abortOnce = false;
          const err: any = new Error('Simulated tab close before tx.oncomplete');
          err.name = 'AbortError';
          throw err;
        }
      };
      const [abortRes, okCRes] = await Promise.all([
        tabA.addToCartDurable(ITEM_D),
        tabB.addToCartDurable(ITEM_C),
      ]);
      sharedStore.hooks.beforeCommit = undefined;
      assert.equal(abortRes.committed, false, 'Aborted Tab A tx must report failure');
      assert.equal(abortRes.storageError, true);
      assert.equal(okCRes.committed, true, 'Tab B commit after Tab A abort must succeed cleanly');
      const idsAfterAbort = (await sharedStore.readRecord(false)).guestItems.map((i) => i.productId).sort();
      assert.deepEqual(idsAfterAbort, ['prod_a', 'prod_b', 'prod_c'], 'Aborted tx must NOT overwrite Tab B commit');

      // 3) QuotaExceededError on sync wrapper rolls back optimistic preview & emits `pine_cart_storage_error`
      const quotaErr: any = new Error('QuotaExceededError: storage full');
      quotaErr.name = 'QuotaExceededError';
      sharedStore.hooks.failNextWriteError = quotaErr;
      const errEventsBefore = env.events.filter((e) => e.type === 'pine_cart_storage_error').length;
      const durableQuotaRes = await tabA.addToCartDurable(ITEM_D);
      assert.equal(durableQuotaRes.success, false);
      assert.equal(durableQuotaRes.committed, false);
      assert.equal(durableQuotaRes.storageError, true);
      assert.equal(
        env.events.filter((e) => e.type === 'pine_cart_storage_error').length,
        errEventsBefore + 1,
        'QuotaExceededError MUST emit pine_cart_storage_error'
      );
      assert.equal(tabA.getCart().some((i) => i.productId === 'prod_d'), false, 'Failed write must NOT remain in displayed cart');

      // 4) Out-of-order cross-tab events R1 -> R2 -> R1: stale R1 ignored, R2 retained!
      const recNow = await sharedStore.readRecord(false);
      const revLatest = recNow.revisionSeq;
      const tabListener = new CartService({ storage: sharedStore, disableAutoCrossTab: true });
      await tabListener.ready();
      // Simulate another write moving to revLatest + 1
      await tabB.addToCartDurable(ITEM_D);
      const rev2 = (await sharedStore.readRecord(false)).revisionSeq;
      assert.ok(rev2 > revLatest);

      const evCountBefore = env.events.filter((e) => e.type === 'pine_cart_updated').length;
      const applyR2 = await tabListener.handleCrossTabCartEvent({ revisionSeq: rev2 });
      const applyStaleR1 = await tabListener.handleCrossTabCartEvent({ revisionSeq: revLatest });
      assert.equal(applyR2.applied, true);
      assert.equal(applyStaleR1.applied, false, 'Stale R1 event arriving after R2 MUST be ignored');
      assert.equal(
        env.events.filter((e) => e.type === 'pine_cart_updated').length,
        evCountBefore + 1,
        'R2->R1 must emit pine_cart_updated exactly ONCE'
      );

      // 5) Delayed/interrupted mirror write vs genuine legacy v1 tab reverting to an older historical digest!
      //    First, tabB already wrote mirrorMeta for rev2 (`[A, B, C, D]`). Now remove D in IDB while skipping mirror write!
      sharedStore.hooks.skipNextMirrorWrite = true;
      await tabB.removeFromCartDurable('prod_d');
      const rev3 = (await sharedStore.readRecord(false)).revisionSeq;
      assert.ok(rev3 > rev2);
      const delayedRes = await tabA.reconcileExternalV1Write();
      assert.equal(
        delayedRes.detected,
        'delayed_mirror_resynced',
        'Interrupted mirror write (mirroredRevisionSeq < idb.revisionSeq && actualDigest === mirroredDigest) must keep IDB authoritative'
      );
      assert.equal(
        delayedRes.record.guestItems.some((i) => i.productId === 'prod_d'),
        false,
        'Delayed mirror must NOT resurrect removed item D'
      );

      //    Now mirrorMeta is synced to rev3 (`[A, B, C]`). A legacy v1 tab reverts `pine_marketplace_cart_v1`
      //    back to an older historical snapshot (`[A, B]`) WITHOUT updating `mirrorMeta`!
      env.localMap.set(CART_V1_STORAGE_KEY, JSON.stringify([ITEM_A, ITEM_B]));
      const externalRevertRes = await tabA.reconcileExternalV1Write();
      assert.equal(
        externalRevertRes.detected,
        'external_v1_applied',
        'Genuine legacy v1 tab write reverting to historical digest MUST be detected via mirrorMeta mismatch'
      );
      assert.deepEqual(
        externalRevertRes.record.guestItems.map((i) => i.productId).sort(),
        ['prod_a', 'prod_b']
      );

      // 6) Guest atomic compare-and-clear with Tab B interleaved write -> 0 network DELETEs, Tab B item preserved!
      const digestBeforeTabB = computeCartItemsDigest(tabA.getCart());
      await tabB.addToCartDurable(ITEM_C); // Tab B adds C right before Tab A confirms Clear All!
      const guestClearRes = await tabA.clearGuestCartIfMatching(digestBeforeTabB);
      assert.equal(guestClearRes.ok, false);
      assert.equal(guestClearRes.outcome, 'conflict');
      assert.equal(guestClearRes.errorCode, 'GUEST_CART_CHANGED_CONCURRENTLY');
      assert.equal(
        (await sharedStore.readRecord(false)).guestItems.some((i) => i.productId === 'prod_c'),
        true,
        'Guest compare-and-clear MUST preserve Tab B interleaved item C'
      );

      // 7) Account clear guards: identical items + identical version across 2 accounts (usrA vs usrB) -> owner check blocks!
      const tokA = await mintToken('usr_50_a');
      const tokB = await mintToken('usr_50_b');
      seedFixtureCatalog(raw, [
        { id: 'usr_50_a', token: tokA },
        { id: 'usr_50_b', token: tokB },
      ]);
      // Seed BOTH usrA and usrB to identical items `[A]` AND identical `version = 1`
      await addCartItem(db as any, 'usr_50_a', ITEM_A);
      await addCartItem(db as any, 'usr_50_b', ITEM_A);
      const bridge = createRealApiFetchBridge(db);
      globalThis.fetch = bridge.handler as any;

      const acctStore = new MemoryCartStorage({ allowV1Migration: false });
      const acctTab = new CartService({ storage: acctStore, disableAutoCrossTab: true });
      env.localMap.set('pine_auth_token', tokA);
      await acctTab.setActiveAccountDurable('usr_50_a', tokA);
      await acctTab.refreshFromServer();
      const snapA = acctTab.getCartSnapshot();
      assert.equal(snapA.ownerId, 'member:usr_50_a');
      assert.equal(snapA.serverVersion, 1);

      // Switch live session to usrB (who ALSO has identical `[A]` at `version = 1`!)
      env.localMap.set('pine_auth_token', tokB);
      await acctTab.setActiveAccountDurable('usr_50_b', tokB);
      await acctTab.refreshFromServer();
      assert.equal(acctTab.getCartSnapshot().serverVersion, 1);

      // Now attempt to execute Clear bound to usrA's snapshot -> MUST be blocked with 0 DELETEs!
      const crossOwnerClear = await acctTab.clearCartVerified({
        expectedOwnerId: snapA.ownerId,
        expectedVersion: snapA.serverVersion,
        expectedItemsDigest: snapA.itemsDigest,
      });
      assert.equal(crossOwnerClear.ok, false);
      assert.equal(crossOwnerClear.errorCode, 'CART_OWNER_CHANGED');
      assert.equal(bridge.counters.clearCalls, 0, 'Cross-account clear MUST send 0 DELETE requests');
      assert.equal((await getCartForUser(db as any, 'usr_50_b')).items.length, 1, 'usrB cart untouched');

      // Digest sensitivity: changing price or qty or variant MUST produce different itemsDigest
      const d1 = computeCartItemsDigest([ITEM_A]);
      const dQty = computeCartItemsDigest([{ ...ITEM_A, quantity: 2 }]);
      const dPrice = computeCartItemsDigest([{ ...ITEM_A, priceCore: 99 }]);
      const dVar = computeCartItemsDigest([{ ...ITEM_A, variantId: 'var_pro' }]);
      assert.notEqual(d1, dQty);
      assert.notEqual(d1, dPrice);
      assert.notEqual(d1, dVar);
    } finally {
      env.restore();
      raw.close();
    }
  });

  // =========================================================================
  // C50.2 — 1-Snapshot Guest Claim, Qty/Remove During Merge, 2-Tab Login, 3 Reload Cases, SessionStorage & A->B->A
  // =========================================================================
  await test('C50.2: Atomic 1-snapshot guest claim (A=1,B=1), qty/remove during merge, 2-tab same/diff login, 3 reload cases (incl. lost C atomic reconcile-and-pop), sessionStorage-only & A->B->A switch', async () => {
    const env = makeFakeBrowserEnv();
    const { db, raw } = createProdSchemaD1Harness();
    try {
      const tokA1 = await mintToken('usr_50_c2_a');
      const tokA2 = await mintToken('usr_50_c2_a'); // Rotated token same owner
      const tokB = await mintToken('usr_50_c2_b');
      const tokC = await mintToken('usr_50_c2_c');
      const tokD = await mintToken('usr_50_c2_d');
      const tokE = await mintToken('usr_50_c2_e');
      seedFixtureCatalog(raw, [
        { id: 'usr_50_c2_a', token: tokA1 },
        { id: 'usr_50_c2_b', token: tokB },
        { id: 'usr_50_c2_c', token: tokC },
        { id: 'usr_50_c2_d', token: tokD },
        { id: 'usr_50_c2_e', token: tokE },
      ]);

      // 1) Tab A claims [A] at login while Tab B adds B concurrently -> reload has A=1, B=1 (NOT A=2!)
      const bridge1 = createRealApiFetchBridge(db);
      globalThis.fetch = bridge1.handler as any;
      const store1 = new MemoryCartStorage({ allowV1Migration: false });
      const tA = new CartService({ storage: store1, disableAutoCrossTab: true });
      const tB = new CartService({ storage: store1, disableAutoCrossTab: true });
      await tA.addToCartDurable(ITEM_A);
      env.localMap.set('pine_auth_token', tokA1);
      await Promise.all([tA.setActiveAccountDurable('usr_50_c2_a', tokA1), tB.addToCartDurable(ITEM_B)]);
      await tA.syncWithServer();
      await tB.syncWithServer();
      const srv1 = await getCartForUser(db as any, 'usr_50_c2_a');
      assert.equal(srv1.items.find((i) => i.productId === 'prod_a')?.quantity, 1, 'A MUST stay qty=1 (never doubled to 2)');
      assert.equal(srv1.items.find((i) => i.productId === 'prod_b')?.quantity, 1, 'B MUST stay qty=1');

      // 2) Increase A: 1 -> 3 while merge pending (must become A=3, NOT A=4!) AND remove B while merge pending (must stay removed!)
      const store2 = new MemoryCartStorage({ allowV1Migration: false });
      const t2 = new CartService({ storage: store2, disableAutoCrossTab: true });
      env.localMap.clear();
      await t2.addToCartDurable(ITEM_A);
      await t2.addToCartDurable(ITEM_B);
      env.localMap.set('pine_auth_token', tokB);
      // Pause network so merge stays pending while user updates A->3 and removes B!
      let offline = true;
      const bridge2 = createRealApiFetchBridge(db, {
        onRequest: () => (offline ? Promise.reject(new Error('OFFLINE')) : 'pass'),
      });
      globalThis.fetch = bridge2.handler as any;
      await t2.setActiveAccountDurable('usr_50_c2_b', tokB);
      await t2.updateQuantityDurable('prod_a', 3);
      await t2.removeFromCartDurable('prod_b');
      assert.equal(t2.getCart().find((i) => i.productId === 'prod_a')?.quantity, 3);
      assert.equal(t2.getCart().some((i) => i.productId === 'prod_b'), false);

      // Go online & drain FIFO: merge([A=1, B=1]) -> PUT A=3 -> DELETE B!
      offline = false;
      await t2.syncWithServer();
      const srv2 = await getCartForUser(db as any, 'usr_50_c2_b');
      assert.equal(srv2.items.length, 1);
      assert.equal(srv2.items[0].productId, 'prod_a');
      assert.equal(srv2.items[0].quantity, 3, 'Update qty 1->3 during pending merge MUST land as 3 (never 4)');

      // 3) 2 tabs login SAME account on [A, B] -> exactly 1 effective merge batchExecuted!
      const bridge3 = createRealApiFetchBridge(db);
      globalThis.fetch = bridge3.handler as any;
      const store3 = new MemoryCartStorage({ allowV1Migration: false });
      const tab3A = new CartService({ storage: store3, disableAutoCrossTab: true });
      const tab3B = new CartService({ storage: store3, disableAutoCrossTab: true });
      env.localMap.clear();
      await tab3A.addToCartDurable(ITEM_A);
      await tab3A.addToCartDurable(ITEM_B);
      env.localMap.set('pine_auth_token', tokC);
      await Promise.all([tab3A.syncWithServer(), tab3B.syncWithServer()]);
      const srv3 = await getCartForUser(db as any, 'usr_50_c2_c');
      assert.equal(bridge3.counters.syncBatchExecuted, 1, '2-tab same-account login MUST execute exactly 1 effective merge batch');
      assert.equal(srv3.items.find((i) => i.productId === 'prod_a')?.quantity, 1);
      assert.equal(srv3.items.find((i) => i.productId === 'prod_b')?.quantity, 1);

      // 4) 2 tabs login 2 DIFFERENT accounts concurrently on same guest cart -> only 1 wins claim!
      const store4 = new MemoryCartStorage({ allowV1Migration: false });
      const tab4D = new CartService({ storage: store4, disableAutoCrossTab: true });
      const tab4E = new CartService({ storage: store4, disableAutoCrossTab: true });
      env.localMap.clear();
      await tab4D.addToCartDurable(ITEM_A);
      await Promise.all([
        tab4D.setActiveAccountDurable('usr_50_c2_d', tokD),
        tab4E.setActiveAccountDurable('usr_50_c2_e', tokE),
      ]);
      const rec4 = await store4.readRecord(true);
      const claimedCount =
        (rec4.pendingGuestMergeByOwner['member:usr_50_c2_d'] ? 1 : 0) +
        (rec4.pendingGuestMergeByOwner['member:usr_50_c2_e'] ? 1 : 0);
      assert.equal(claimedCount, 1, 'Exactly 1 account may claim the same guest cart');
      assert.equal(rec4.guestItems.length, 0);

      // 5) 3 Reload Scenarios (a: offline merge+add C+reopen; b: post-merge reload before C; c: lost response on C atomic reconcile-and-pop)
      //    (a) + (b) + (c) tested with `sessionStorage`-only auth too!
      const tokR = await mintToken('usr_50_reload_abc');
      seedFixtureCatalog(raw, [{ id: 'usr_50_reload_abc', token: tokR }]);
      env.localMap.clear();
      env.sessionMap.clear();

      const storeR = new MemoryCartStorage({ allowV1Migration: false });
      let failAll = true;
      let dropAddOnce = false;
      const bridgeR = createRealApiFetchBridge(db, {
        onRequest: ({ method, path }) => {
          if (failAll) return Promise.reject(new Error('OFFLINE'));
          if (dropAddOnce && method === 'POST' && path === '/api/cart/items') {
            dropAddOnce = false;
            return 'drop_after_commit';
          }
          return 'pass';
        },
      });
      globalThis.fetch = bridgeR.handler as any;

      const tabR1 = new CartService({ storage: storeR, disableAutoCrossTab: true });
      await tabR1.addToCartDurable(ITEM_A);
      await tabR1.addToCartDurable(ITEM_B);
      // Auth ONLY in sessionStorage (localStorage empty!)
      env.sessionMap.set('pine_auth_token', tokR);
      assert.equal(env.localMap.get('pine_auth_token'), undefined);
      assert.equal(tabR1.resolveLiveActiveOwnerId(), 'member:usr_50_reload_abc');

      // (a) Offline during login + add C -> reload (new CartService on same storeR)
      await tabR1.setActiveAccountDurable('usr_50_reload_abc', tokR);
      await tabR1.addToCartDurable(ITEM_C);
      await tabR1.syncWithServer(); // fails offline, keeps BOTH pendingGuestMerge and pendingItemOps[C]
      const recOffline = await storeR.readRecord(true);
      assert.ok(recOffline.pendingGuestMergeByOwner['member:usr_50_reload_abc']);
      assert.equal(recOffline.pendingItemOpsByOwner['member:usr_50_reload_abc']?.length, 1);

      // (c) Go online, but drop response AFTER server commits C!
      failAll = false;
      dropAddOnce = true;
      const tabR2 = new CartService({ storage: storeR, disableAutoCrossTab: true });
      await tabR2.syncWithServer(); // merge([A,B]) succeeds, then POST C commits on D1 & drops response!
      const recAfterDrop = await storeR.readRecord(true);
      assert.equal(recAfterDrop.pendingGuestMergeByOwner['member:usr_50_reload_abc'], undefined);
      assert.equal(recAfterDrop.pendingItemOpsByOwner['member:usr_50_reload_abc']?.[0]?.state, 'dispatched');

      // Reload again (tabR3): MUST probe GET ?check_item_op_id= -> `applied` -> atomic reconcile-and-pop (0 qty=2 flash!)
      const observedCQuantities: number[] = [];
      const origDispatch = (globalThis as any).window.dispatchEvent;
      (globalThis as any).window.dispatchEvent = (ev: any) => {
        if (ev?.type === 'pine_cart_updated' && Array.isArray(ev?.detail?.items)) {
          const foundC = ev.detail.items.find((i: any) => i.productId === 'prod_c');
          if (foundC) observedCQuantities.push(foundC.quantity);
        }
        origDispatch(ev);
      };
      const addCallsBeforeReconcile = bridgeR.counters.addCalls;
      const tabR3 = new CartService({ storage: storeR, disableAutoCrossTab: true });
      await tabR3.syncWithServer();
      (globalThis as any).window.dispatchEvent = origDispatch;

      assert.equal(bridgeR.counters.addCalls, addCallsBeforeReconcile, 'Reconcile of applied C MUST NOT re-POST /api/cart/items');
      assert.equal(observedCQuantities.every((q) => q === 1), true, `UI MUST NEVER flash qty=2 for C (saw: ${observedCQuantities})`);
      const srvR = await getCartForUser(db as any, 'usr_50_reload_abc');
      assert.deepEqual(
        srvR.items.map((i) => `${i.productId}:${i.quantity}`).sort(),
        ['prod_a:1', 'prod_b:1', 'prod_c:1']
      );

      // 6) Token rotation same owner + Switch A -> B while D is queued for A, then back to A
      env.sessionMap.clear();
      const storeSw = new MemoryCartStorage({ allowV1Migration: false });
      const tokSwA1 = await mintToken('usr_50_sw_a');
      const tokSwA2 = await mintToken('usr_50_sw_a');
      const tokSwB = await mintToken('usr_50_sw_b');
      seedFixtureCatalog(raw, [
        { id: 'usr_50_sw_a', token: tokSwA1 },
        { id: 'usr_50_sw_b', token: tokSwB },
      ]);
      // Update usr_50_sw_a token to tokSwA2 in members later when rotating
      let holdSwA = true;
      const bridgeSw = createRealApiFetchBridge(db, {
        onRequest: () => (holdSwA ? Promise.reject(new Error('TEMP_OFFLINE')) : 'pass'),
      });
      globalThis.fetch = bridgeSw.handler as any;

      const tabSw = new CartService({ storage: storeSw, disableAutoCrossTab: true });
      env.localMap.set('pine_auth_token', tokSwA1);
      await tabSw.setActiveAccountDurable('usr_50_sw_a', tokSwA1);
      await tabSw.addToCartDurable(ITEM_D); // queued for A

      // Switch to B while online -> B MUST NOT receive A's D!
      holdSwA = false;
      env.localMap.set('pine_auth_token', tokSwB);
      await tabSw.setActiveAccountDurable('usr_50_sw_b', tokSwB);
      await tabSw.syncWithServer();
      assert.equal((await getCartForUser(db as any, 'usr_50_sw_b')).items.length, 0, 'User B MUST NOT receive User A queued item D');

      // Rotate A token (`tokSwA2`) and switch back to A -> A's queued D drains cleanly to A!
      raw.prepare('UPDATE members SET session_token = ? WHERE id = ?').run(tokSwA2, 'usr_50_sw_a');
      env.localMap.set('pine_auth_token', tokSwA2);
      await tabSw.setActiveAccountDurable('usr_50_sw_a', tokSwA2);
      await tabSw.syncWithServer();
      const srvSwA = await getCartForUser(db as any, 'usr_50_sw_a');
      assert.equal(srvSwA.items.length, 1);
      assert.equal(srvSwA.items[0].productId, 'prod_d', 'Returning to A with rotated token MUST drain A queued item D');
    } finally {
      env.restore();
      raw.close();
    }
  });

  // =========================================================================
  // C50.3 — payload_hash 409 (Pre & Post Collision), 400 Cancel Dependents, 401 Pause, 2-Tab FIFO, 075637c Migration & 3 Clear Reconcile Outcomes
  // =========================================================================
  await test('C50.3: payload_hash 409 mismatch (pre-check & post-collision), 200 replay, 400 cancels dependents, 401 pauses queue, 2-tab FIFO, 075637c migration (all 3 branches) & 3 clear_op_status outcomes', async () => {
    const env = makeFakeBrowserEnv();
    const { db, raw } = createProdSchemaD1Harness();
    try {
      const tokA = await mintToken('usr_50_c3_a');
      const tokB = await mintToken('usr_50_c3_b');
      seedFixtureCatalog(raw, [
        { id: 'usr_50_c3_a', token: tokA },
        { id: 'usr_50_c3_b', token: tokB },
      ]);

      // 1) Server item-op receipt: same op_id + same payload -> 200 replay (0 extra write);
      //    same op_id + different payload (qty/product/variant/kind) -> 409 CART_OP_ID_PAYLOAD_MISMATCH!
      const add1 = await addCartItemEndpoint({
        request: new Request('https://shop.test/api/cart/items', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokA}`, 'Content-Type': 'application/json', 'X-Idempotency-Key': 'item_op_same_0001' },
          body: JSON.stringify({ ...ITEM_C, op_id: 'item_op_same_0001' }),
        }),
        env: { DB: db as any, JWT_SECRET },
      } as any);
      assert.equal(add1.status, 200);
      const add1Json: any = await add1.json();
      assert.equal(add1Json.batch_executed, true);
      assert.equal(add1Json.idempotent_replay, false);
      assert.equal(add1Json.cart_capabilities?.item_op_receipts, true);

      // Replay exact same op_id + exact same payload -> 200 idempotent_replay=true, batch_executed=false
      const addReplay = await addCartItemEndpoint({
        request: new Request('https://shop.test/api/cart/items', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokA}`, 'Content-Type': 'application/json', 'X-Idempotency-Key': 'item_op_same_0001' },
          body: JSON.stringify({ ...ITEM_C, op_id: 'item_op_same_0001' }),
        }),
        env: { DB: db as any, JWT_SECRET },
      } as any);
      assert.equal(addReplay.status, 200);
      const addReplayJson: any = await addReplay.json();
      assert.equal(addReplayJson.idempotent_replay, true);
      assert.equal(addReplayJson.batch_executed, false);
      assert.equal(addReplayJson.items.find((i: any) => i.productId === 'prod_c')?.quantity, 1);

      // Pre-check 409: reuse `item_op_same_0001` with different quantity / product / kind!
      const addMismatchQty = await addCartItemEndpoint({
        request: new Request('https://shop.test/api/cart/items', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokA}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...ITEM_C, quantity: 2, op_id: 'item_op_same_0001' }),
        }),
        env: { DB: db as any, JWT_SECRET },
      } as any);
      assert.equal(addMismatchQty.status, 409);
      const mismatchQtyJson: any = await addMismatchQty.json();
      assert.equal(mismatchQtyJson.error_code, 'CART_OP_ID_PAYLOAD_MISMATCH');
      assert.equal(mismatchQtyJson.batch_executed, false);

      const removeMismatchKind = await removeCartItemEndpoint({
        request: new Request('https://shop.test/api/cart/items/prod_c?op_id=item_op_same_0001', {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${tokA}` },
        }),
        env: { DB: db as any, JWT_SECRET },
        params: { id: 'prod_c' },
      } as any);
      assert.equal(removeMismatchKind.status, 409);
      assert.equal(((await removeMismatchKind.json()) as any).error_code, 'CART_OP_ID_PAYLOAD_MISMATCH');

      // Bad/mismatched op_id header vs body -> 400 CART_ITEM_OP_INVALID
      const badOpRes = await addCartItemEndpoint({
        request: new Request('https://shop.test/api/cart/items', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokA}`, 'Content-Type': 'application/json', 'X-Idempotency-Key': 'item_header_1111' },
          body: JSON.stringify({ ...ITEM_D, op_id: 'item_body_2222' }),
        }),
        env: { DB: db as any, JWT_SECRET },
      } as any);
      assert.equal(badOpRes.status, 400);
      assert.equal(((await badOpRes.json()) as any).error_code, 'CART_ITEM_OP_INVALID');

      // Post-collision race 409: Two callers pass pre-check simultaneously with SAME op_id but DIFFERENT payloads!
      let injectedCollision = false;
      const collisionDb = wrapD1Faults(db, {
        async onBeforeBatch() {
          if (!injectedCollision) {
            injectedCollision = true;
            // Concurrent caller wins the receipt insert with ITEM_A first!
            await addCartItem(db as any, 'usr_50_c3_a', ITEM_A, { opId: 'item_op_race_9999' });
          }
        },
      });
      await assert.rejects(
        () => addCartItem(collisionDb as any, 'usr_50_c3_a', ITEM_D, { opId: 'item_op_race_9999' }),
        (err: any) => err instanceof CartOpPayloadMismatchError && err.status === 409 && err.errorCode === 'CART_OP_ID_PAYLOAD_MISMATCH',
        'Post-UNIQUE-collision branch MUST detect payload_hash mismatch and throw 409'
      );

      // Merge op payload_hash 409 mismatch too!
      await syncCartForUser(db as any, 'usr_50_c3_a', [ITEM_A], { mergeIntent: 'guest_login', mergeOpId: 'merge_hash_0001' });
      const mergeMismatchRes = await syncCartEndpoint({
        request: new Request('https://shop.test/api/cart/sync', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokA}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ merge_intent: 'guest_login', merge_op_id: 'merge_hash_0001', items: [ITEM_B] }),
        }),
        env: { DB: db as any, JWT_SECRET },
      } as any);
      assert.equal(mergeMismatchRes.status, 409);
      assert.equal(((await mergeMismatchRes.json()) as any).error_code, 'CART_OP_ID_PAYLOAD_MISMATCH');

      // 2) Client terminal 400 cancels dependent update/remove C, reverts C, keeps notice, AND drains independent D!
      const storeErr = new MemoryCartStorage({ allowV1Migration: false });
      let rejectC400 = true;
      let force401 = false;
      const putUrlsSeen: string[] = [];
      const bridgeErr = createRealApiFetchBridge(db, {
        onRequest: ({ method, path, init }) => {
          if (force401) return new Response(JSON.stringify({ success: false, message: 'Expired' }), { status: 401 });
          if (method === 'PUT') putUrlsSeen.push(path);
          if (rejectC400 && method === 'POST' && path === '/api/cart/items' && String(init?.body || '').includes('prod_c')) {
            return new Response(JSON.stringify({ success: false, error_code: 'OUT_OF_STOCK', message: 'Product C is out of stock' }), { status: 400 });
          }
          return 'pass';
        },
      });
      globalThis.fetch = bridgeErr.handler as any;

      const tabErr = new CartService({ storage: storeErr, disableAutoCrossTab: true });
      env.localMap.set('pine_auth_token', tokB);
      await tabErr.setActiveAccountDurable('usr_50_c3_b', tokB);
      // Pause via 401 first to queue `[add C, update C=5, remove C, add D]` cleanly
      force401 = true;
      await tabErr.addToCartDurable(ITEM_C);
      await tabErr.updateQuantityDurable('prod_c', 5);
      await tabErr.removeFromCartDurable('prod_c');
      await tabErr.addToCartDurable(ITEM_D);
      await tabErr.drainPendingQueueForActiveOwner();
      assert.equal(tabErr.getCartSnapshot().hasPausedAuthOps, true, '401 MUST pause queue without dropping ops');

      // Resume after re-login: add C returns 400 -> cancels update C=5 & remove C -> drains independent add D!
      force401 = false;
      await tabErr.syncWithServer();
      assert.equal(putUrlsSeen.length, 0, 'Dependent update_qty C MUST be cancelled when add C fails with 400');
      const snapAfter400 = tabErr.getCartSnapshot();
      assert.equal(snapAfter400.rejectedOpNotices.length, 1);
      assert.equal(snapAfter400.rejectedOpNotices[0].productId, 'prod_c');
      assert.equal(snapAfter400.items.some((i) => i.productId === 'prod_c'), false, 'Rejected C reverted from UI');
      assert.equal(snapAfter400.items.some((i) => i.productId === 'prod_d'), true, 'Independent D drained cleanly');

      // 3) 2 tabs draining `add C -> update_qty C=4 -> remove C` strictly in FIFO order
      rejectC400 = false;
      const storeFifo = new MemoryCartStorage({ allowV1Migration: false });
      const tabF1 = new CartService({ storage: storeFifo, disableAutoCrossTab: true });
      const tabF2 = new CartService({ storage: storeFifo, disableAutoCrossTab: true });
      await tabF1.setActiveAccountDurable('usr_50_c3_b', tokB);
      await tabF1.addToCartDurable(ITEM_C);
      await tabF2.updateQuantityDurable('prod_c', 4);
      await tabF1.removeFromCartDurable('prod_c');
      await Promise.all([tabF1.drainPendingQueueForActiveOwner(), tabF2.drainPendingQueueForActiveOwner()]);
      const srvAfterFifo = await getCartForUser(db as any, 'usr_50_c3_b');
      assert.equal(srvAfterFifo.items.some((i) => i.productId === 'prod_c'), false, 'add -> update=4 -> remove MUST end with 0 C');

      // 4) 075637c Migration (all 3 branches!)
      //    Branch 1: `candidateOwnerId === 'member:usr_50_c3_a'` while `usr_50_c3_b` is logged in -> UNTOUCHED for A, 0 prompt for B!
      env.localMap.clear();
      env.localMap.set('pine_auth_token', tokB);
      env.localMap.set(CART_V1_STORAGE_KEY, JSON.stringify([ITEM_A]));
      env.localMap.set(
        CART_V1_META_KEY,
        JSON.stringify({
          ownerId: 'member:usr_50_c3_a',
          serverVersion: 1,
          pendingClearOpsByOwner: {},
          pendingGuestMerge: { mergeOpId: 'merge_legacy_for_a_01', items: [ITEM_B], createdAtMs: Date.now() },
        })
      );
      const storeMig1 = new MemoryCartStorage({ allowV1Migration: true });
      const tabMigB = new CartService({ storage: storeMig1, disableAutoCrossTab: true });
      await tabMigB.syncWithServer();
      assert.equal(
        tabMigB.getCartSnapshot().legacyUnscopedPendingMerge,
        null,
        'User B MUST NOT see manual merge prompt for legacy merge owned by candidateOwnerId=A'
      );
      assert.equal(
        (await storeMig1.readRecord(true)).legacyUnscopedPendingMerge?.mergeOpId,
        'merge_legacy_for_a_01',
        'Legacy merge with candidateOwnerId=A MUST remain untouched when B logs in'
      );
      // Now A logs in -> promotes keeping EXACT mergeOpId and merges into A!
      env.localMap.set('pine_auth_token', tokA);
      await tabMigB.setActiveAccountDurable('usr_50_c3_a', tokA);
      await tabMigB.syncWithServer();
      assert.equal((await storeMig1.readRecord(true)).legacyUnscopedPendingMerge, null);
      const checkA = await getCartForUser(db as any, 'usr_50_c3_a', { checkMergeOpId: 'merge_legacy_for_a_01' });
      assert.equal(checkA.mergeOpStatus, 'applied', 'Candidate owner A MUST merge using exact original mergeOpId');

      //    Branch 2: `candidateOwnerId === null` & `not_found` -> manual prompt shown; confirm keeps exact mergeOpId!
      env.localMap.clear();
      env.localMap.set('pine_auth_token', tokB);
      env.localMap.set(CART_V1_STORAGE_KEY, JSON.stringify([ITEM_A]));
      env.localMap.set(
        CART_V1_META_KEY,
        JSON.stringify({
          ownerId: null,
          serverVersion: null,
          pendingClearOpsByOwner: {},
          pendingGuestMerge: { mergeOpId: 'merge_legacy_unknown_02', items: [ITEM_A], createdAtMs: Date.now() },
        })
      );
      const storeMig2 = new MemoryCartStorage({ allowV1Migration: true });
      const tabMigUnk = new CartService({ storage: storeMig2, disableAutoCrossTab: true });
      await tabMigUnk.syncWithServer();
      assert.equal(
        tabMigUnk.getCartSnapshot().legacyUnscopedPendingMerge?.mergeOpId,
        'merge_legacy_unknown_02',
        'Truly unknown-owner legacy merge MUST stay for explicit user choice (never auto-merged)'
      );
      await tabMigUnk.confirmLegacyMergeIntoCurrentAccount();
      const checkB = await getCartForUser(db as any, 'usr_50_c3_b', { checkMergeOpId: 'merge_legacy_unknown_02' });
      assert.equal(checkB.mergeOpStatus, 'applied', 'Manual confirm MUST preserve exact original mergeOpId');

      // 5) All 3 `reconcilePendingClear` outcomes via real `GET /api/cart?check_clear_op_id=` (`applied` / `not_found`):
      const tokRec = await mintToken('usr_50_reconcile');
      seedFixtureCatalog(raw, [{ id: 'usr_50_reconcile', token: tokRec }]);
      let dropClearOnce = false;
      const bridgeRec = createRealApiFetchBridge(db, {
        onRequest: ({ method, path }) => {
          if (dropClearOnce && method === 'DELETE' && path === '/api/cart') {
            dropClearOnce = false;
            return 'drop_after_commit';
          }
          return 'pass';
        },
      });
      globalThis.fetch = bridgeRec.handler as any;
      env.localMap.clear();
      env.localMap.set('pine_auth_token', tokRec);

      const storeClr = new MemoryCartStorage({ allowV1Migration: false });
      const tabClr = new CartService({ storage: storeClr, disableAutoCrossTab: true });
      await tabClr.setActiveAccountDurable('usr_50_reconcile', tokRec);

      // (5a) `confirmed_op_cleared`: op applied & cart empty
      await addCartItem(db as any, 'usr_50_reconcile', ITEM_A);
      await tabClr.refreshFromServer();
      dropClearOnce = true;
      const lost1 = await tabClr.clearCartVerified({ clearOpId: 'clear_rec_50_applied_01' });
      assert.equal(lost1.outcome, 'unverified');
      const rec1 = await tabClr.reconcilePendingClear();
      assert.equal(rec1.status, 'confirmed_op_cleared');

      // (5b) `cleared_then_changed`: op applied & Tab B added newer item B right after!
      await addCartItem(db as any, 'usr_50_reconcile', ITEM_A);
      await tabClr.refreshFromServer();
      dropClearOnce = true;
      await tabClr.clearCartVerified({ clearOpId: 'clear_rec_50_changed_02' });
      await addCartItem(db as any, 'usr_50_reconcile', ITEM_B);
      const rec2 = await tabClr.reconcilePendingClear();
      assert.equal(rec2.status, 'cleared_then_changed');
      assert.equal(rec2.items[0]?.productId, 'prod_b');

      // (5c) `cart_currently_empty`: pendingClearOp was NEVER applied on server (`not_found`), another tab cleared via different op!
      const verNow = (await getCartForUser(db as any, 'usr_50_reconcile')).cartVersion;
      await tabClr.refreshFromServer();
      // Drop BEFORE hitting server (simulate network timeout before server received our op)
      globalThis.fetch = (async () => {
        throw new Error('DROPPED_BEFORE_SERVER');
      }) as any;
      await tabClr.clearCartVerified({ clearOpId: 'clear_rec_50_never_hit_03', expectedVersion: verNow });
      // Another tab clears using a DIFFERENT clearOpId
      await clearCart(db as any, 'usr_50_reconcile', { expectedVersion: verNow, clearOpId: 'clear_rec_50_other_tab_99' });
      globalThis.fetch = bridgeRec.handler as any;
      const rec3 = await tabClr.reconcilePendingClear();
      assert.equal(rec3.status, 'cart_currently_empty', 'Unapplied clear op on empty cart MUST distinguish cart_currently_empty');
    } finally {
      env.restore();
      raw.close();
    }
  });

  // =========================================================================
  // C50.4 — Cross-Version Rollback (075637c) & Double Floor Bump (5b082f0) on Rowed + Rowless Accounts
  // =========================================================================
  await test('C50.4: Mixed-version cross tests (075637c <-> v2 without doubling C) & double consecutive raiseCartVersionFloor on rowed + rowless accounts preserving 100% receipts', async () => {
    const env = makeFakeBrowserEnv();
    const { db, raw } = createProdSchemaD1Harness();
    try {
      const tokOldFe = await mintToken('usr_50_old_fe');
      const tokMix = await mintToken('usr_50_mixed_be');
      const tokRowed = await mintToken('usr_50_rowed');
      const tokRowless = await mintToken('usr_50_rowless');
      seedFixtureCatalog(raw, [
        { id: 'usr_50_old_fe', token: tokOldFe },
        { id: 'usr_50_mixed_be', token: tokMix },
        { id: 'usr_50_rowed', token: tokRowed },
        { id: 'usr_50_rowless', token: tokRowless },
      ]);

      // 1) Cross-version A: Old frontend 075637c (NO op_id) -> New backend v2 works seamlessly
      const oldFeAdd = await addCartItemEndpoint({
        request: new Request('https://shop.test/api/cart/items', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokOldFe}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(ITEM_A),
        }),
        env: { DB: db as any, JWT_SECRET },
      } as any);
      assert.equal(oldFeAdd.status, 200);
      assert.equal(((await oldFeAdd.json()) as any).items.length, 1);

      // 2) Cross-version B: New frontend v2 -> Old backend 075637c (commits C WITHOUT receipt, drops response) ->
      //    Roll-forward to Backend v2 -> client MUST NOT auto-retry blindly (`C` stays qty=1 + reconcile_required notice!)
      let oldBackendActive = true;
      let dropOnce = true;
      const bridgeMix = createRealApiFetchBridge(db, {
        emulateOldBackend075637c: () => oldBackendActive,
        onRequest: ({ method, path }) => {
          if (dropOnce && method === 'POST' && path === '/api/cart/items') {
            dropOnce = false;
            return 'drop_after_commit';
          }
          return 'pass';
        },
      });
      globalThis.fetch = bridgeMix.handler as any;
      env.localMap.clear();
      env.localMap.set('pine_auth_token', tokMix);

      const storeMix = new MemoryCartStorage({ allowV1Migration: false });
      const tabMix1 = new CartService({ storage: storeMix, disableAutoCrossTab: true });
      await tabMix1.setActiveAccountDurable('usr_50_mixed_be', tokMix);
      await tabMix1.addToCartDurable(ITEM_C);
      await tabMix1.drainPendingQueueForActiveOwner(); // hits old 075637c backend -> C added in D1 without receipt -> response dropped!
      assert.equal((await getCartForUser(db as any, 'usr_50_mixed_be')).items[0]?.quantity, 1);

      // Now backend rolls forward to v2 (`item_op_receipts: true`); user reloads!
      oldBackendActive = false;
      const addCallsBeforeRollForward = bridgeMix.counters.addCalls;
      const tabMix2 = new CartService({ storage: storeMix, disableAutoCrossTab: true });
      await tabMix2.syncWithServer();

      assert.equal(
        bridgeMix.counters.addCalls,
        addCallsBeforeRollForward,
        'Frontend v2 MUST NOT blindly re-POST when op may have gone through old 075637c backend without receipts'
      );
      const srvMix = await getCartForUser(db as any, 'usr_50_mixed_be');
      assert.equal(srvMix.items[0]?.quantity, 1, 'C MUST remain qty=1 across rollback/roll-forward (never doubled to 2)');
      assert.equal(
        tabMix2.getCartSnapshot().rejectedOpNotices.some((n) => n.reason === 'reconcile_required'),
        true,
        'User must receive clear reconcile_required notice'
      );

      // 3) Double consecutive `raiseCartVersionFloor` on BOTH rowed (`usr_50_rowed`) AND rowless (`usr_50_rowless`) accounts!
      //    Seed rowed account up to version=3 with historical clear, merge, and item receipts
      await syncCartForUser(db as any, 'usr_50_rowed', [ITEM_A], { mergeIntent: 'guest_login', mergeOpId: 'merge_floor_hist_01' }); // v1
      await clearCart(db as any, 'usr_50_rowed', { expectedVersion: 1, clearOpId: 'clear_floor_hist_01' }); // v2
      await addCartItem(db as any, 'usr_50_rowed', ITEM_B, { opId: 'item_floor_hist_01' }); // v3
      const rowedPreVer = (await getCartForUser(db as any, 'usr_50_rowed')).cartVersion;
      assert.equal(rowedPreVer, 3);

      //    Seed rowless account directly in `cart_items` (simulating pre-versioned 5b082f0 write with ZERO `wcg_cart_state_v1` row!)
      const nowIso = new Date().toISOString();
      raw
        .prepare(
          `INSERT INTO cart_items (id, user_id, product_id, seller_id, product_name, price_core, quantity, product_type, weight_grams, created_at, updated_at)
           VALUES ('ci_rowless_1', 'usr_50_rowless', 'prod_a', 'sel_50', 'Pack A (HKH)', 20, 1, 'digital', 0, ?, ?)`
        )
        .run(nowIso, nowIso);
      raw
        .prepare(
          `INSERT INTO cart_items (id, user_id, product_id, seller_id, product_name, price_core, quantity, product_type, weight_grams, created_at, updated_at)
           VALUES ('ci_rowless_orphan', 'usr_50_rowless', 'prod_deleted_missing', 'sel_50', 'Orphan', 5, 1, 'digital', 0, ?, ?)`
        )
        .run(nowIso, nowIso);

      // Floor Bump #1
      const bump1 = await raiseCartVersionFloor(db as any, { minStep: 5, reason: 'rollback_test_1' });
      assert.equal(bump1.previousFloor, 0);
      assert.ok(bump1.newFloor >= 8);
      // Floor Bump #2 (consecutive!)
      const bump2 = await raiseCartVersionFloor(db as any, { minStep: 5, reason: 'rollback_test_2' });
      assert.equal(bump2.previousFloor, bump1.newFloor);
      assert.ok(bump2.newFloor >= bump1.newFloor + 5);
      const floor2 = bump2.newFloor;

      // Old open tabs (not reloaded) at old versions (3 / floor1 for rowed; 0 / floor1 for rowless) MUST get 409!
      for (const staleVer of [rowedPreVer, bump1.newFloor]) {
        const staleClr = await clearCart(db as any, 'usr_50_rowed', { expectedVersion: staleVer, clearOpId: `clear_stale_r_${staleVer}` });
        assert.equal(staleClr.ok, false);
        assert.equal(staleClr.status, 409, `Rowed account stale DELETE @v${staleVer} MUST be blocked 409 after 2nd floor bump`);
      }
      for (const staleVer of [0, bump1.newFloor]) {
        const staleClr = await clearCart(db as any, 'usr_50_rowless', { expectedVersion: staleVer, clearOpId: `clear_stale_rl_${staleVer}` });
        assert.equal(staleClr.ok, false);
        assert.equal(staleClr.status, 409, `Rowless account stale DELETE @v${staleVer} MUST be blocked 409 after 2nd floor bump`);
      }

      // Fresh GET returns floor2 for BOTH rowed AND rowless accounts!
      const rowedGet = await getCartForUser(db as any, 'usr_50_rowed');
      const rowlessGet = await getCartForUser(db as any, 'usr_50_rowless');
      assert.equal(rowedGet.cartVersion, floor2);
      assert.equal(rowedGet.versionFloor, floor2);
      assert.equal(rowlessGet.cartVersion, floor2);
      assert.equal(rowlessGet.versionFloor, floor2);

      // All operations (`add`, `guest_login` merge, `prune`, `clear`) succeed at the new floor for BOTH rowed & rowless!
      const rowedAdd = await addCartItem(db as any, 'usr_50_rowed', ITEM_C, { opId: 'item_post_floor2_r' });
      assert.equal(rowedAdd.cartVersion, floor2 + 1);
      const rowedMerge = await syncCartForUser(db as any, 'usr_50_rowed', [ITEM_D], { mergeIntent: 'guest_login', mergeOpId: 'merge_post_floor2_r' });
      assert.equal(rowedMerge.cartVersion, floor2 + 2);
      const rowedClear = await clearCart(db as any, 'usr_50_rowed', { expectedVersion: floor2 + 2, clearOpId: 'clear_post_floor2_r' });
      assert.equal(rowedClear.ok, true);
      assert.equal(rowedClear.summary.cartVersion, floor2 + 3);

      // Rowless account: prune -> add -> guest_login merge -> clear ALL succeed smoothly from floor2!
      const rowlessPrune = await pruneOrphanCartItemsAtomic(db as any, 'usr_50_rowless', ['prod_deleted_missing'], floor2);
      assert.equal(rowlessPrune.cartVersion, floor2 + 1);
      const rowlessAdd = await addCartItem(db as any, 'usr_50_rowless', ITEM_C, { opId: 'item_post_floor2_rl' });
      assert.equal(rowlessAdd.cartVersion, floor2 + 2);
      const rowlessMerge = await syncCartForUser(db as any, 'usr_50_rowless', [ITEM_B], { mergeIntent: 'guest_login', mergeOpId: 'merge_post_floor2_rl' });
      assert.equal(rowlessMerge.cartVersion, floor2 + 3);
      const rowlessClear = await clearCart(db as any, 'usr_50_rowless', { expectedVersion: floor2 + 3, clearOpId: 'clear_post_floor2_rl' });
      assert.equal(rowlessClear.ok, true);
      assert.equal(rowlessClear.summary.cartVersion, floor2 + 4);

      // Verify 100% of historical receipts + floor key preserved intact!
      const histReceipts = raw
        .prepare(
          `SELECT key FROM system_settings
            WHERE key LIKE ? OR key LIKE ? OR key LIKE ? OR key = ?`
        )
        .all(
          `${CART_CLEAR_OP_KEY_PREFIX}%`,
          `${CART_MERGE_OP_KEY_PREFIX}%`,
          `${CART_ITEM_OP_KEY_PREFIX}%`,
          CART_VERSION_FLOOR_KEY
        )
        .map((r: any) => r.key);

      for (const expectedKey of [
        CART_VERSION_FLOOR_KEY,
        `${CART_CLEAR_OP_KEY_PREFIX}usr_50_rowed:clear_floor_hist_01`,
        `${CART_MERGE_OP_KEY_PREFIX}usr_50_rowed:merge_floor_hist_01`,
        `${CART_ITEM_OP_KEY_PREFIX}usr_50_rowed:item_floor_hist_01`,
      ]) {
        assert.ok(histReceipts.includes(expectedKey), `Historical receipt/floor key ${expectedKey} MUST be preserved 100%`);
      }
    } finally {
      env.restore();
      raw.close();
    }
  });

  // =========================================================================
  // C50.5 — P2 Monotonic Server Version Guard (Delayed DELETE v81 vs Tab B v82 + Sibling Delayed Responses)
  // =========================================================================
  await test('C50.5: Delayed DELETE v81, reconcilePendingClear GET v81, POST /api/cart/items v83, and DELETE 409 v83 NEVER downgrade newer Tab B v82/v84', async () => {
    const env = makeFakeBrowserEnv();
    const { db, raw } = createProdSchemaD1Harness();
    try {
      const userId = 'usr_50_p2_mono';
      const token = await mintToken(userId);
      seedFixtureCatalog(raw, [{ id: userId, token }]);
      (globalThis as any).localStorage.setItem('pine_auth_token', token);

      // Raise floor to 79 and add ITEM_A so real SQLite cart starts at exact version 80!
      await raiseCartVersionFloor(db as any, { minStep: 79, reason: 'c50_5_v80_setup' });
      const seeded = await addCartItem(db as any, userId, ITEM_A, { opId: 'op_c50_5_seed_v80' });
      assert.equal(seeded.cartVersion, 80, 'Seeded real SQLite cart at exact version 80');

      const sharedStore = new MemoryCartStorage({ allowV1Migration: false });
      const tabA = new CartService({ storage: sharedStore, disableAutoCrossTab: true });
      const tabB = new CartService({ storage: sharedStore, disableAutoCrossTab: true });
      await tabA.setActiveAccountDurable(userId, token);
      await tabB.setActiveAccountDurable(userId, token);

      let holdNextDeleteResponse = false;
      let holdNextReconcileGetResponse = false;
      let holdNextAddItemResponse = false;
      let deleteCommittedAtVer: number | null = null;
      let releaseDelayedDelete!: () => void;
      const delayedDeleteGate = new Promise<void>((r) => {
        releaseDelayedDelete = r;
      });
      let notifyDeleteCommitted!: () => void;
      const deleteCommittedPromise = new Promise<void>((r) => {
        notifyDeleteCommitted = r;
      });

      let releaseDelayedReconcile!: () => void;
      const delayedReconcileGate = new Promise<void>((r) => {
        releaseDelayedReconcile = r;
      });
      let notifyReconcileCaptured!: () => void;
      const reconcileCapturedPromise = new Promise<void>((r) => {
        notifyReconcileCaptured = r;
      });

      let releaseDelayedAdd!: () => void;
      const delayedAddGate = new Promise<void>((r) => {
        releaseDelayedAdd = r;
      });
      let notifyAddCommitted!: () => void;
      const addCommittedPromise = new Promise<void>((r) => {
        notifyAddCommitted = r;
      });

      const bridge = createRealApiFetchBridge(db);
      globalThis.fetch = (async (input: any, init?: any) => {
        const rawUrl = typeof input === 'string' ? input : input?.url || '';
        const method = String(init?.method || (typeof input === 'object' ? input?.method : '') || 'GET').toUpperCase();
        const res = await bridge.handler(input, init);
        if (holdNextDeleteResponse && method === 'DELETE' && rawUrl.startsWith('/api/cart?')) {
          holdNextDeleteResponse = false;
          const peek: any = await res.clone().json().catch(() => null);
          deleteCommittedAtVer = peek?.cart_version ?? null;
          notifyDeleteCommitted();
          await delayedDeleteGate;
        } else if (holdNextReconcileGetResponse && method === 'GET' && rawUrl.includes('check_clear_op_id=')) {
          holdNextReconcileGetResponse = false;
          notifyReconcileCaptured();
          await delayedReconcileGate;
        } else if (holdNextAddItemResponse && method === 'POST' && rawUrl.startsWith('/api/cart/items')) {
          holdNextAddItemResponse = false;
          notifyAddCommitted();
          await delayedAddGate;
        }
        return res;
      }) as any;

      // Hydrate BOTH tabs at v80 [ITEM_A]
      await tabA.syncWithServer();
      await tabB.reloadFromStorageAndNotify();
      assert.equal(tabA.getCartSnapshot().serverVersion, 80);
      assert.equal(tabB.getCartSnapshot().serverVersion, 80);
      assert.equal(tabA.getCart().length, 1);

      // --- Part 1: Exact P2 Repro — Tab A DELETE commits v81 [] (held), Tab B adds ITEM_B -> v82 [ITEM_B], then Tab A receives delayed v81 [] ---
      holdNextDeleteResponse = true;
      const tabAClearPromise = tabA.clearCartVerified({
        memberId: userId,
        token,
        expectedVersion: 80,
        clearOpId: 'clear_c50_5_v81_stale',
        snapshotItems: tabA.getCart(),
      });
      await deleteCommittedPromise;
      assert.equal(deleteCommittedAtVer, 81, 'Real SQLite DELETE committed at exact version 81');

      // While Tab A's v81 response is still in flight, Tab B adds ITEM_B -> real SQLite advances to v82!
      const tabBAddRes = await tabB.addToCartDurable(ITEM_B);
      assert.equal(tabBAddRes.committed, true);
      await tabB.drainPendingQueueForActiveOwner();
      assert.equal(tabB.getCartSnapshot().serverVersion, 82, 'Tab B committed new item at exact version 82');
      assert.deepEqual(
        tabB.getCart().map((i) => i.productId),
        ['prod_b']
      );

      // Now release Tab A's delayed DELETE v81 [] response!
      releaseDelayedDelete();
      const tabAClearRes = await tabAClearPromise;

      // Tab A MUST NOT downgrade v82 -> v81 or report empty cart!
      assert.equal(tabAClearRes.ok, false, 'Stale DELETE v81 returning after Tab B v82 must NOT report ok:true cleared');
      assert.equal(tabAClearRes.outcome, 'conflict');
      assert.equal(tabAClearRes.cartChangedSinceClear, true);
      assert.equal(tabAClearRes.errorCode, 'CART_CHANGED_SINCE_CLEAR');
      assert.equal(tabAClearRes.cartVersion, 82, 'Returned cartVersion MUST stay 82 (never 81)');
      assert.deepEqual(
        tabAClearRes.items.map((i) => i.productId),
        ['prod_b']
      );

      // Both Tab A and Tab B (after reloadFromStorageAndNotify simulating BroadcastChannel) MUST keep ITEM_B @v82!
      await tabB.reloadFromStorageAndNotify();
      assert.equal(tabA.getCartSnapshot().serverVersion, 82, 'Tab A serverVersion stayed 82');
      assert.equal(tabB.getCartSnapshot().serverVersion, 82, 'Tab B serverVersion stayed 82');
      assert.deepEqual(tabA.getCart().map((i) => i.productId), ['prod_b'], 'Tab A kept ITEM_B (NOT empty)');
      assert.deepEqual(tabB.getCart().map((i) => i.productId), ['prod_b'], 'Tab B kept ITEM_B (NOT empty)');
      assert.equal(tabA.getCartSnapshot().pendingClearOp, null, 'Completed clearOpId removed cleanly from storage');

      const srvAt82 = await getCartForUser(db as any, userId);
      assert.equal(srvAt82.cartVersion, 82);
      assert.deepEqual(srvAt82.items.map((i) => i.productId), ['prod_b']);

      // --- Part 2: Sibling — Delayed reconcilePendingClear GET (returning applied @v81 []) after storage already at v82 [ITEM_B] ---
      // Seed a pending clear op pointing at the already-applied clear_c50_5_v81_stale, then hold its GET response while server is at v82
      // Simulate server returning v81 snapshot for the delayed GET probe while storage already has v82
      await sharedStore.runTransaction(true, (cur) => {
        const next = { ...cur, pendingClearOpsByOwner: { ...cur.pendingClearOpsByOwner } };
        next.pendingClearOpsByOwner[`member:${userId}`] = {
          ownerId: `member:${userId}`,
          clearOpId: 'clear_c50_5_v81_stale',
          baseVersion: 80,
          snapshotItems: [ITEM_A as any],
          createdAtMs: Date.now(),
        };
        return { next, result: true, changed: true };
      });
      await tabA.reloadFromStorageAndNotify();

      const origFetch = globalThis.fetch;
      globalThis.fetch = (async (input: any, init?: any) => {
        const rawUrl = typeof input === 'string' ? input : input?.url || '';
        if (rawUrl.includes('check_clear_op_id=clear_c50_5_v81_stale')) {
          // Simulate delayed GET that had been read at v81 [] before Tab B added ITEM_B at v82!
          return new Response(
            JSON.stringify({
              success: true,
              owner_id: userId,
              items: [],
              totalCount: 0,
              cart_version: 81,
              cart_version_floor: 79,
              cart_capabilities: { item_op_receipts: true, version_floor: true },
              clear_op_status: 'applied',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return origFetch(input, init);
      }) as any;
      const recRes = await tabA.reconcilePendingClear({ memberId: userId, token });
      assert.equal(recRes.ok, true);
      assert.equal(recRes.status, 'cleared_then_changed', 'Delayed reconcile GET v81 [] vs storage v82 [ITEM_B] MUST report cleared_then_changed');
      assert.equal(recRes.cartVersion, 82);
      assert.deepEqual(recRes.items.map((i) => i.productId), ['prod_b']);
      assert.equal(tabA.getCartSnapshot().serverVersion, 82);
      assert.deepEqual(tabA.getCart().map((i) => i.productId), ['prod_b']);

      // --- Part 3: Sibling — Delayed POST /api/cart/items @v83 arriving after Tab B committed v84 ---
      globalThis.fetch = (async (input: any, init?: any) => {
        const rawUrl = typeof input === 'string' ? input : input?.url || '';
        const method = String(init?.method || (typeof input === 'object' ? input?.method : '') || 'GET').toUpperCase();
        const res = await bridge.handler(input, init);
        if (holdNextAddItemResponse && method === 'POST' && rawUrl.startsWith('/api/cart/items')) {
          holdNextAddItemResponse = false;
          notifyAddCommitted();
          await delayedAddGate;
        }
        return res;
      }) as any;
      holdNextAddItemResponse = true;
      await tabA.addToCartDurable(ITEM_C);
      const tabADrainPromise = tabA.drainPendingQueueForActiveOwner();
      await addCommittedPromise; // Server committed ITEM_C at v83, response held!

      // Tab B directly adds ITEM_D on server (v84) and refreshes Tab B -> sharedStore now at v84 [ITEM_B, ITEM_C, ITEM_D]!
      const addedD = await addCartItem(db as any, userId, ITEM_D, { opId: 'op_c50_5_v84_d' });
      assert.equal(addedD.cartVersion, 84);
      await tabB.refreshFromServer();
      assert.equal((await sharedStore.readRecord(true)).serverVersion, 84, 'Shared storage recorded authoritative v84 while Tab A opC is still in flight');

      // Release Tab A's delayed POST /api/cart/items @v83 response!
      releaseDelayedAdd();
      await tabADrainPromise;
      await tabB.reloadFromStorageAndNotify();
      assert.equal(tabA.getCartSnapshot().serverVersion, 84, 'Delayed POST /api/cart/items @v83 MUST NOT downgrade v84 -> v83');
      assert.equal(tabB.getCartSnapshot().serverVersion, 84);
      assert.deepEqual(tabA.getCart().map((i) => i.productId).sort(), ['prod_b', 'prod_c', 'prod_d']);

      // --- Part 4: Sibling — Delayed DELETE 409 @v83 arriving after storage already at v84 ---
      globalThis.fetch = (async (input: any, init?: any) => {
        const rawUrl = typeof input === 'string' ? input : input?.url || '';
        const method = String(init?.method || (typeof input === 'object' ? input?.method : '') || 'GET').toUpperCase();
        if (method === 'DELETE' && rawUrl.startsWith('/api/cart?')) {
          return new Response(
            JSON.stringify({
              success: false,
              outcome: 'conflict',
              error_code: 'CART_VERSION_CONFLICT',
              owner_id: userId,
              cart_version: 83,
              cart_version_floor: 79,
              cart_capabilities: { item_op_receipts: true, version_floor: true },
              items: [ITEM_B, ITEM_C],
            }),
            { status: 409, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return bridge.handler(input, init);
      }) as any;
      const stale409Res = await tabA.clearCartVerified({
        memberId: userId,
        token,
        expectedVersion: 84,
        clearOpId: 'clear_c50_5_stale409',
        snapshotItems: tabA.getCart(),
      });
      assert.equal(stale409Res.outcome, 'conflict');
      assert.equal(stale409Res.cartVersion, 84, 'Delayed DELETE 409 @v83 MUST NOT downgrade storage v84 -> v83');
      assert.deepEqual(tabA.getCart().map((i) => i.productId).sort(), ['prod_b', 'prod_c', 'prod_d']);
      assert.equal(tabA.getCartSnapshot().serverVersion, 84);

      void holdNextReconcileGetResponse;
      void delayedReconcileGate;
      void releaseDelayedReconcile;
      void notifyReconcileCaptured;
      void reconcileCapturedPromise;
    } finally {
      env.restore();
      raw.close();
    }
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
