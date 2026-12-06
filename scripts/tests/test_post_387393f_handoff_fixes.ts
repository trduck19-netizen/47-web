/**
 * scripts/tests/test_post_387393f_handoff_fixes.ts
 *
 * Automated Verification Suite (#48) for Post-387393f Handoff Fixes (Plan v2):
 * Backed by real production D1 schema (`schema/d1_prod_schema.sql`) via `createProdSchemaD1Harness()`.
 *
 * Covers:
 *  1. P1.1: Strict P2P D1 write failure (SQL throw & 0-row no-op) -> 500 PEER_CONFIG_WRITE_FAILED,
 *           zero memory-cache poisoning, D1 remains 24h on read-back.
 *  2. P1.2: P2P write succeeds (36h) but post-write read fails -> 503 PEER_CONFIG_WRITE_UNVERIFIED
 *           (recheck_required=true); once read recovers, GET returns 36h matching draft without re-POST.
 *  3. P1.3: Two-session Admin OCC/CAS conflict -> stale draft returns 409 PEER_CONFIG_CONFLICT
 *           (both pre-write expected_version mismatch & mid-flight SQL CAS 0-row race),
 *           never overwriting another tab's toggle.
 *  4. P1.4: RBAC (SUPER_ADMIN 200 vs regular ADMIN 403), validation (400, 0 writes),
 *           partial 1-field patch without expected_version (200), and UI failure classifier.
 *  5. C1.1: Real D1 Cart DELETE + atomic `wcg_cart_clear_guards_v1` TTL pruning, DELETE failure (500),
 *           late `POST /api/cart/sync` discard, mid-flight concurrent `clearCart` rollback of `syncCartForUser`,
 *           and normal post-clear add/sync recovery.
 *  6. F1.1: Post-auth `focusRestoredAuthTrigger` lifecycle (0 leaked listeners), scoped CSS selector,
 *           exact ProductDetailModal <dialog> listener (no blind 60ms delay), and 0 `window.confirm` in CartDrawerModal.
 *  7. I1.1: Zero global `notranslate` in `index.html`, scoped `translate="no"` on `LanguageSelector`,
 *           `detectInitialLanguage` resilient to `localStorage.setItem` errors on 4 `/en/*` routes,
 *           and explicit `language` propagation in `getProductPackages`/`groupStoreProductsByGame` preserving shop names.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  PEER_MARKET_CONFIG_KEY,
  getPeerMarketConfig,
  readPeerMarketConfigState,
  resetPeerMarketSchemaReadyForTests,
  savePeerMarketConfigStrict,
} from '../../functions/services/peer_trade_service';
import { getSettingD1 } from '../../functions/services/d1_service';
import { handleAdminPeerMarketRequest } from '../../functions/api/admin/peer-market/[[path]]';
import {
  CART_CLEAR_GUARDS_KEY,
  CART_CLEAR_GUARD_TTL_MS,
  addCartItem,
  clearCart,
  getCartForUser,
  readUserCartClearedAtMs,
  syncCartForUser,
} from '../../functions/services/cart_service';
import { onRequestDelete as deleteCartEndpoint, onRequestGet as getCartEndpoint } from '../../functions/api/cart/index';
import { onRequestPost as syncCartEndpoint } from '../../functions/api/cart/sync';
import {
  arePeerConfigsEqual,
  classifyPeerSaveFailure,
  validatePeerConfigResponse,
} from '../../src/admin/utils/peerMarketAdminState';
import { focusRestoredAuthTrigger } from '../../src/utils/authReturnContext';
import { detectExplicitLanguageFromUrl, detectInitialLanguage } from '../../src/context/LanguageContext';
import {
  getProductPackages,
  groupStoreProductsByGame,
  localizePackageNote,
} from '../../src/utils/productPackageUtils';
import { extractReleaseMetrics } from '../extract-release-metrics.mjs';

const REPO_ROOT = process.cwd();
const JWT_SECRET = 'synthetic_post_387393f_jwt_secret_32bytes_2026';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed += 1;
  } catch (err: any) {
    console.error(`  ❌ ${name}\n     ${err?.stack || err?.message || err}`);
    failed += 1;
  }
}

async function mintEdgeToken(userId: string): Promise<string> {
  const timestamp = Date.now().toString(36);
  const random = 'f1e2d3c4b5a6';
  const payload = `${userId}.${timestamp}.${random}`;
  const hashBuffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${payload}:${JWT_SECRET}`));
  const sig = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .substring(0, 16);
  return `pine_edge_tok_${userId}_${timestamp}_${random}_${sig}`;
}

interface D1FaultHooks {
  onBeforeFirst?: (sql: string, args: any[]) => Promise<void> | void;
  onBeforeRun?: (sql: string, args: any[]) => Promise<any | undefined> | any | undefined;
  onBeforeBatch?: (stmts: any[]) => Promise<void> | void;
}

function wrapD1WithFaults(baseDb: any, hooks: D1FaultHooks) {
  const wrapStmt = (stmt: any, sql: string, args: any[]) => ({
    _sql: sql,
    _args: args,
    _inner: stmt,
    bind(...nextArgs: any[]) {
      return wrapStmt(stmt.bind(...nextArgs), sql, nextArgs);
    },
    async first(col?: string) {
      if (hooks.onBeforeFirst) await hooks.onBeforeFirst(sql, args);
      return stmt.first(col);
    },
    async all() {
      return stmt.all();
    },
    async run() {
      if (hooks.onBeforeRun) {
        const override = await hooks.onBeforeRun(sql, args);
        if (override !== undefined) return override;
      }
      return stmt.run();
    },
  });

  return {
    prepare(sql: string) {
      return wrapStmt(baseDb.prepare(sql), sql, []);
    },
    async batch(stmts: any[]) {
      if (hooks.onBeforeBatch) await hooks.onBeforeBatch(stmts);
      const unwrapped = stmts.map((s) => s?._inner || s);
      return baseDb.batch(unwrapped);
    },
    async exec(sql: string) {
      return baseDb.exec(sql);
    },
  };
}

async function main() {
  console.log('\n=== Post-387393f Handoff Verification Suite (#48, Real D1 Prod Schema) ===\n');

  // -------------------------------------------------------------------------
  // 1. P1.1 — Strict P2P D1 Write Failures (SQL throw & silent 0-row no-op)
  // -------------------------------------------------------------------------
  await test('P1.1: P2P strict write rejects D1 throw & 0-row no-op with 500, zero cache poison, D1 stays 24h', async () => {
    resetPeerMarketSchemaReadyForTests();
    const { db } = createProdSchemaD1Harness();

    // Seed initial valid 24h config
    const init = await savePeerMarketConfigStrict(
      db as any,
      {
        enabled: false,
        allow_create: false,
        pilot_open_all_sellers: false,
        pilot_seller_ids: [],
        default_hold_hours: 24,
        default_offer_ttl_hours: 24,
      },
      'super_tester'
    );
    assert.equal(init.ok, true, 'Initial 24h config seed must succeed');
    if (!init.ok) return;
    const v1 = init.config_version;
    assert.ok(v1.startsWith('v1:'), `Expected v1:* version token, got ${v1}`);

    // Case A: D1 UPDATE throws error while trying 24h -> 36h
    const throwDb = wrapD1WithFaults(db, {
      onBeforeRun(sql) {
        if (/UPDATE\s+system_settings/i.test(sql)) {
          throw new Error('INJECTED_D1_WRITE_DENIED');
        }
      },
    });
    const resThrow = await savePeerMarketConfigStrict(
      throwDb as any,
      { default_hold_hours: 36, expected_version: v1 },
      'super_tester'
    );
    assert.equal(resThrow.ok, false, 'Throw must return ok=false');
    if (!resThrow.ok) {
      assert.equal(resThrow.status, 500);
      assert.equal(resThrow.outcome, 'write_failed');
      assert.equal(resThrow.error_code, 'PEER_CONFIG_WRITE_FAILED');
    }

    // Isolate cache AND D1 read-back must both remain 24h!
    const cachedAfterThrow = await getSettingD1<any>(db as any, PEER_MARKET_CONFIG_KEY, null, false);
    assert.equal(cachedAfterThrow?.default_hold_hours, 24, 'settingMemoryCache must NOT be poisoned with 36h');
    const liveAfterThrow = await getPeerMarketConfig(db as any);
    assert.equal(liveAfterThrow.default_hold_hours, 24, 'D1 read-back must still be 24h');

    // Case B: D1 UPDATE returns success=true with meta.changes=0 (silent no-op)
    const zeroChangesDb = wrapD1WithFaults(db, {
      onBeforeRun(sql) {
        if (/UPDATE\s+system_settings/i.test(sql)) {
          return { success: true, meta: { changes: 0 } };
        }
      },
    });
    const resZero = await savePeerMarketConfigStrict(
      zeroChangesDb as any,
      { default_hold_hours: 36, expected_version: v1 },
      'super_tester'
    );
    assert.equal(resZero.ok, false, '0-row unchanged write must fail');
    if (!resZero.ok) {
      assert.equal(resZero.status, 500);
      assert.equal(resZero.outcome, 'write_failed');
      assert.equal(resZero.error_code, 'PEER_CONFIG_WRITE_FAILED');
    }
    const liveAfterZero = await readPeerMarketConfigState(db as any);
    assert.equal(liveAfterZero.ok, true);
    if (liveAfterZero.ok) {
      assert.equal(liveAfterZero.config.default_hold_hours, 24, 'D1 still holds 24h after 0-row no-op');
      assert.equal(liveAfterZero.versionToken, v1, 'Version token unchanged after 0-row no-op');
    }
  });

  // -------------------------------------------------------------------------
  // 2. P1.2 — Post-Write Read Fault -> 503 Unverified -> GET Re-check Confirms 36h (0 duplicate POST)
  // -------------------------------------------------------------------------
  await test('P1.2: P2P write 36h succeeds but confirm-read fails -> 503 unverified; read recovery sees 36h matching draft', async () => {
    resetPeerMarketSchemaReadyForTests();
    const { db } = createProdSchemaD1Harness();

    const init = await savePeerMarketConfigStrict(
      db as any,
      {
        enabled: false,
        allow_create: false,
        pilot_open_all_sellers: false,
        pilot_seller_ids: [],
        default_hold_hours: 24,
        default_offer_ttl_hours: 24,
      },
      'super_tester'
    );
    assert.equal(init.ok, true);
    if (!init.ok) return;

    let writeExecuted = false;
    let failReadAfterWrite = true;
    const flakyReadDb = wrapD1WithFaults(db, {
      onBeforeRun(sql) {
        if (/UPDATE\s+system_settings/i.test(sql)) {
          writeExecuted = true;
        }
      },
      onBeforeFirst(sql) {
        if (writeExecuted && failReadAfterWrite && /SELECT\s+value/i.test(sql)) {
          throw new Error('INJECTED_POST_WRITE_READ_FAULT');
        }
      },
    });

    const resUnverified = await savePeerMarketConfigStrict(
      flakyReadDb as any,
      { default_hold_hours: 36, expected_version: init.config_version },
      'super_tester'
    );
    assert.equal(resUnverified.ok, false);
    if (!resUnverified.ok) {
      assert.equal(resUnverified.status, 503);
      assert.equal(resUnverified.outcome, 'unverified');
      assert.equal(resUnverified.recheck_required, true);
      assert.equal(resUnverified.error_code, 'PEER_CONFIG_WRITE_UNVERIFIED');
      assert.equal(
        classifyPeerSaveFailure(resUnverified.status, {
          outcome: resUnverified.outcome,
          error_code: resUnverified.error_code,
          recheck_required: resUnverified.recheck_required,
        }),
        'unverified'
      );
    }

    // Isolate cache was NOT updated during unverified 503
    const cachedStillOld = await getSettingD1<any>(db as any, PEER_MARKET_CONFIG_KEY, null, false);
    assert.equal(cachedStillOld?.default_hold_hours, 24, 'Cache must not be mutated before verification succeeds');

    // Recover read path -> GET sees 36h already persisted and equals draft (UI confirms with 0 extra POST)
    failReadAfterWrite = false;
    const recovered = await readPeerMarketConfigState(flakyReadDb as any);
    assert.equal(recovered.ok, true);
    if (recovered.ok) {
      assert.equal(recovered.config.default_hold_hours, 36, 'D1 actually persisted 36h');
      assert.notEqual(recovered.versionToken, init.config_version, 'Version token advanced to v2:*');
      assert.equal(
        arePeerConfigsEqual(recovered.config, {
          enabled: false,
          allow_create: false,
          pilot_open_all_sellers: false,
          pilot_seller_ids: [],
          default_hold_hours: 36,
          default_offer_ttl_hours: 24,
        }),
        true,
        'UI arePeerConfigsEqual recognizes 36h already saved so no duplicate POST is needed'
      );
    }
  });

  // -------------------------------------------------------------------------
  // 3. P1.3 — Two-Session Admin OCC & Mid-Flight SQL CAS Conflict (409)
  // -------------------------------------------------------------------------
  await test('P1.3: Two-session concurrent edit returns 409 conflict (both OCC & SQL CAS) without overwriting toggle', async () => {
    resetPeerMarketSchemaReadyForTests();
    const { db } = createProdSchemaD1Harness();

    const s0 = await savePeerMarketConfigStrict(
      db as any,
      {
        enabled: false,
        allow_create: false,
        pilot_open_all_sellers: false,
        pilot_seller_ids: [],
        default_hold_hours: 24,
        default_offer_ttl_hours: 24,
      },
      'admin_init'
    );
    assert.equal(s0.ok, true);
    if (!s0.ok) return;
    const v1 = s0.config_version;

    // Session B enables `enabled: true` using v1 -> succeeds with v2
    const sB = await savePeerMarketConfigStrict(
      db as any,
      { enabled: true, expected_version: v1 },
      'admin_session_b'
    );
    assert.equal(sB.ok, true);
    if (!sB.ok) return;
    const v2 = sB.config_version;
    assert.equal(sB.config.enabled, true);

    // Session A still holds stale draft (enabled: false, default_hold_hours: 36) with expected_version=v1 -> 409!
    const sAStale = await savePeerMarketConfigStrict(
      db as any,
      {
        enabled: false,
        allow_create: false,
        pilot_open_all_sellers: false,
        pilot_seller_ids: [],
        default_hold_hours: 36,
        default_offer_ttl_hours: 24,
        expected_version: v1,
      },
      'admin_session_a'
    );
    assert.equal(sAStale.ok, false);
    if (!sAStale.ok) {
      assert.equal(sAStale.status, 409);
      assert.equal(sAStale.outcome, 'conflict');
      assert.equal(sAStale.error_code, 'PEER_CONFIG_CONFLICT');
      assert.equal(sAStale.current_config?.enabled, true, '409 returns current enabled=true from Session B');
      assert.equal(sAStale.current_version, v2);
    }

    // Verify D1 STILL preserves Session B's enabled=true!
    const afterStale = await getPeerMarketConfig(db as any);
    assert.equal(afterStale.enabled, true, 'Session B toggle must NOT be overwritten');
    assert.equal(afterStale.default_hold_hours, 24);

    // Mid-flight SQL CAS race: Session A passes pre-check at v2, then Session B commits allow_create=true right before A's UPDATE
    let injectedRace = false;
    const raceDb = wrapD1WithFaults(db, {
      async onBeforeRun(sql) {
        if (!injectedRace && /UPDATE\s+system_settings/i.test(sql)) {
          injectedRace = true;
          await savePeerMarketConfigStrict(
            db as any,
            { allow_create: true, expected_version: v2 },
            'admin_session_b_race'
          );
        }
      },
    });

    const sARace = await savePeerMarketConfigStrict(
      raceDb as any,
      { allow_create: false, default_hold_hours: 48, expected_version: v2 },
      'admin_session_a_race'
    );
    assert.equal(sARace.ok, false, 'Mid-flight SQL CAS race must fail with 409');
    if (!sARace.ok) {
      assert.equal(sARace.status, 409);
      assert.equal(sARace.outcome, 'conflict');
      assert.equal(sARace.error_code, 'PEER_CONFIG_CONFLICT');
      assert.equal(sARace.current_config?.allow_create, true, 'SQL CAS race returns Session B allow_create=true');
    }
    const afterRace = await getPeerMarketConfig(db as any);
    assert.equal(afterRace.allow_create, true, 'Mid-flight CAS protected Session B allow_create=true');
    assert.equal(afterRace.default_hold_hours, 24);
  });

  // -------------------------------------------------------------------------
  // 4. P1.4 — HTTP Route RBAC, Validation, Partial Patch & Response Contract
  // -------------------------------------------------------------------------
  await test('P1.4: Admin API enforces SUPER_ADMIN 200 vs ADMIN 403, validation 400, partial patch 200 & returns config_version', async () => {
    resetPeerMarketSchemaReadyForTests();
    const { db, raw } = createProdSchemaD1Harness();

    const superTok = await mintEdgeToken('usr_super_p1');
    const normalAdminTok = await mintEdgeToken('usr_admin_p1');
    raw.prepare(
      `INSERT INTO members (id, username, email, full_name, password_hash, display_name, role, status, session_token)
       VALUES (?, ?, ?, ?, 'hash_fixture', ?, ?, 'ACTIVE', ?)`
    ).run('usr_super_p1', 'superp1', 'superp1@example.com', 'Super P1', 'Super P1', 'SUPER_ADMIN', superTok);
    raw.prepare(
      `INSERT INTO members (id, username, email, full_name, password_hash, display_name, role, status, session_token)
       VALUES (?, ?, ?, ?, 'hash_fixture', ?, ?, 'ACTIVE', ?)`
    ).run('usr_admin_p1', 'adminp1', 'adminp1@example.com', 'Admin P1', 'Admin P1', 'ADMIN', normalAdminTok);

    const env = { DB: db as any, JWT_SECRET };

    // GET overview exposes config_version
    const getRes = await handleAdminPeerMarketRequest(
      {
        request: new Request('https://admin.test/api/admin/peer-market/config', {
          headers: { Authorization: `Bearer ${superTok}` },
        }),
        env,
      },
      ['config']
    );
    assert.equal(getRes.status, 200);
    const getJson: any = await getRes.json();
    const parsedGet = validatePeerConfigResponse(true, getJson);
    assert.equal(parsedGet.ok, true);
    if (parsedGet.ok) {
      assert.equal(parsedGet.configVersion, 'v0:uninitialized');
    }

    // Regular ADMIN gets 403 forbidden
    const forbRes = await handleAdminPeerMarketRequest(
      {
        request: new Request('https://admin.test/api/admin/peer-market/config', {
          method: 'POST',
          headers: { Authorization: `Bearer ${normalAdminTok}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ default_hold_hours: 36 }),
        }),
        env,
      },
      ['config']
    );
    assert.equal(forbRes.status, 403);
    const forbJson: any = await forbRes.json();
    assert.equal(classifyPeerSaveFailure(forbRes.status, forbJson), 'forbidden');

    // SUPER_ADMIN invalid payload -> 400 validation, 0 D1 writes
    const badRes = await handleAdminPeerMarketRequest(
      {
        request: new Request('https://admin.test/api/admin/peer-market/config', {
          method: 'POST',
          headers: { Authorization: `Bearer ${superTok}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ default_hold_hours: 999 }),
        }),
        env,
      },
      ['config']
    );
    assert.equal(badRes.status, 400);
    const badJson: any = await badRes.json();
    assert.equal(classifyPeerSaveFailure(badRes.status, badJson), 'validation');

    // SUPER_ADMIN partial 1-field patch WITHOUT expected_version -> 200 OK
    const patchRes = await handleAdminPeerMarketRequest(
      {
        request: new Request('https://admin.test/api/admin/peer-market/config', {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${superTok}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ default_offer_ttl_hours: 48 }),
        }),
        env,
      },
      ['config']
    );
    assert.equal(patchRes.status, 200);
    const patchJson: any = await patchRes.json();
    assert.equal(patchJson.success, true);
    assert.equal(patchJson.config.default_offer_ttl_hours, 48);
    assert.equal(patchJson.config.default_hold_hours, 24);
    assert.ok(typeof patchJson.config_version === 'string' && patchJson.config_version.startsWith('v1:'));
  });

  // -------------------------------------------------------------------------
  // 5. C1.1 — Cart Clear Verified on Real D1 + Anti-Race Sync Guard
  // -------------------------------------------------------------------------
  await test('C1.1: DELETE /api/cart verifies D1 clear, fails honestly on D1 error, blocks late & concurrent POST /api/cart/sync', async () => {
    const { db, raw } = createProdSchemaD1Harness();
    const userId = 'usr_cart_fixture_1';
    const userTok = await mintEdgeToken(userId);
    const nowIso = new Date().toISOString();

    raw.prepare(
      `INSERT INTO members (id, username, email, full_name, password_hash, display_name, role, status, session_token)
       VALUES (?, 'cartfix', 'cartfix@example.com', 'Cart Fix', 'hash_fixture', 'Cart Fix', 'USER', 'ACTIVE', ?)`
    ).run(userId, userTok);
    raw.prepare(
      `INSERT INTO sellers (id, owner_member_id, name, slug, status)
       VALUES ('sel_cart_1', 'usr_seller_cart', 'Cart Shop', 'cart-shop', 'ACTIVE')`
    ).run();
    raw.prepare(
      `INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, stock_quantity, status, created_at, updated_at)
       VALUES ('prod_c1', 'sel_cart_1', 'shadow-fight-4', 'Pack Alpha', '/package-placeholder.svg', 50, 10, 'APPROVED', ?, ?),
              ('prod_c2', 'sel_cart_1', 'shadow-fight-4', 'Pack Beta', '/package-placeholder.svg', 80, 10, 'APPROVED', ?, ?)`
    ).run(nowIso, nowIso, nowIso, nowIso);

    // Seed an expired guard + another active user guard in system_settings to test atomic TTL pruning
    const expiredTs = Date.now() - CART_CLEAR_GUARD_TTL_MS - 60_000;
    const activeOtherTs = Date.now() - 10_000;
    raw.prepare(
      `INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)`
    ).run(
      CART_CLEAR_GUARDS_KEY,
      JSON.stringify({ usr_expired_old: expiredTs, usr_other_active: activeOtherTs }),
      nowIso
    );

    // Add 2 items
    await addCartItem(db as any, userId, {
      productId: 'prod_c1',
      productName: 'Pack Alpha',
      priceCore: 50,
      sellerId: 'sel_cart_1',
      quantity: 1,
    });
    await addCartItem(db as any, userId, {
      productId: 'prod_c2',
      productName: 'Pack Beta',
      priceCore: 80,
      sellerId: 'sel_cart_1',
      quantity: 2,
    });
    assert.equal((await getCartForUser(db as any, userId)).items.length, 2, '2 items seeded in cart_items');

    // A) DELETE /api/cart when D1 batch fails -> HTTP 500, items preserved intact!
    const failingDeleteDb = wrapD1WithFaults(db, {
      onBeforeBatch() {
        throw new Error('INJECTED_CART_DELETE_FAILURE');
      },
    });
    const failDelRes = await deleteCartEndpoint({
      request: new Request('https://shop.test/api/cart', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${userTok}` },
      }),
      env: { DB: failingDeleteDb as any, JWT_SECRET },
    } as any);
    assert.equal(failDelRes.status, 500);
    const failDelJson: any = await failDelRes.json();
    assert.equal(failDelJson.success, false);
    assert.equal(failDelJson.error_code, 'CART_CLEAR_FAILED');
    assert.equal((await getCartForUser(db as any, userId)).items.length, 2, 'Items remain intact after failed DELETE');

    // B) Capture timestamp of an in-flight sync started BEFORE clear
    const staleSyncStartMs = Date.now() - 2500;

    // C) DELETE /api/cart succeeds -> 0 items + guard updated + expired entry pruned + other active user preserved
    const okDelRes = await deleteCartEndpoint({
      request: new Request('https://shop.test/api/cart', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${userTok}` },
      }),
      env: { DB: db as any, JWT_SECRET },
    } as any);
    assert.equal(okDelRes.status, 200);
    const okDelJson: any = await okDelRes.json();
    assert.equal(okDelJson.success, true);
    assert.equal(okDelJson.totalCount, 0);
    assert.ok(Number(okDelJson.cleared_at_ms) > staleSyncStartMs);

    const guardRow = raw
      .prepare('SELECT value FROM system_settings WHERE key = ?')
      .get(CART_CLEAR_GUARDS_KEY) as any;
    const guards = JSON.parse(guardRow.value);
    assert.equal(guards.usr_expired_old, undefined, 'Expired TTL guard pruned automatically');
    assert.equal(guards.usr_other_active, activeOtherTs, 'Active guard for other user preserved');
    assert.ok(guards[userId] > staleSyncStartMs, 'Guard timestamp recorded for cleared user');

    // D) Late POST /api/cart/sync arrives carrying old client items with stale client_started_at_ms -> discarded!
    const lateSyncRes = await syncCartEndpoint({
      request: new Request('https://shop.test/api/cart/sync', {
        method: 'POST',
        headers: { Authorization: `Bearer ${userTok}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_started_at_ms: staleSyncStartMs,
          items: [
            { productId: 'prod_c1', productName: 'Pack Alpha', priceCore: 50, sellerId: 'sel_cart_1', quantity: 1 },
          ],
        }),
      }),
      env: { DB: db as any, JWT_SECRET },
    } as any);
    assert.equal(lateSyncRes.status, 200);
    const lateSyncJson: any = await lateSyncRes.json();
    assert.equal(lateSyncJson.stale_sync_discarded, true, 'Late sync must be flagged stale_sync_discarded');
    assert.equal(lateSyncJson.items.length, 0, 'Late sync must NOT resurrect deleted items');

    // Reload via GET /api/cart confirms 0 items on D1
    const reloadRes = await getCartEndpoint({
      request: new Request('https://shop.test/api/cart', {
        headers: { Authorization: `Bearer ${userTok}` },
      }),
      env: { DB: db as any, JWT_SECRET },
    } as any);
    const reloadJson: any = await reloadRes.json();
    assert.equal(reloadJson.items.length, 0, 'GET /api/cart after reload must still be 0');

    // E) Mid-flight concurrent race: syncCartForUser passes pre-check, then clearCart commits right before sync's db.batch()!
    const concurrentStartMs = (await readUserCartClearedAtMs(db as any, userId)) + 1;
    let clearedMidFlight = false;
    const raceSyncDb = wrapD1WithFaults(db, {
      async onBeforeBatch() {
        if (!clearedMidFlight) {
          clearedMidFlight = true;
          // Ensure clearCart timestamp is strictly greater than concurrentStartMs
          await new Promise((r) => setTimeout(r, 10));
          await clearCart(db as any, userId);
        }
      },
    });
    const raceSyncSummary = await syncCartForUser(
      raceSyncDb as any,
      userId,
      [{ productId: 'prod_c1', productName: 'Pack Alpha', priceCore: 50, sellerId: 'sel_cart_1', quantity: 1 }],
      { syncStartedAtMs: concurrentStartMs }
    );
    assert.equal(raceSyncSummary.staleSyncDiscarded, true, 'Mid-flight concurrent clear must abort sync batch atomically');
    assert.equal(raceSyncSummary.items.length, 0);
    assert.equal((await getCartForUser(db as any, userId)).items.length, 0, 'D1 cart_items remains 0 after rolled-back sync');

    // F) Genuine new item added & synced AFTER clear (t > clearedAtMs) succeeds normally
    await new Promise((r) => setTimeout(r, 10));
    const freshSync = await syncCartForUser(
      db as any,
      userId,
      [{ productId: 'prod_c2', productName: 'Pack Beta', priceCore: 80, sellerId: 'sel_cart_1', quantity: 1 }],
      { syncStartedAtMs: Date.now() }
    );
    assert.equal(Boolean(freshSync.staleSyncDiscarded), false);
    assert.equal(freshSync.items.length, 1, 'Fresh sync after clear persists new item normally');
  });

  // -------------------------------------------------------------------------
  // 6. F1.1 — Post-Auth Focus Ring Lifecycle, CSS Scope & Zero window.confirm
  // -------------------------------------------------------------------------
  await test('F1.1: focusRestoredAuthTrigger cleans all listeners (0 leaks), CSS scopes ring & CartDrawerModal removes window.confirm', () => {
    const attrs = new Map<string, string>();
    const listeners = new Map<string, Set<Function>>();
    let focusCalls = 0;

    const fakeBtn: any = {
      isConnected: true,
      setAttribute(k: string, v: string) {
        attrs.set(k, v);
      },
      removeAttribute(k: string) {
        attrs.delete(k);
      },
      addEventListener(ev: string, fn: Function) {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev)!.add(fn);
      },
      removeEventListener(ev: string, fn: Function) {
        listeners.get(ev)?.delete(fn);
      },
      focus() {
        focusCalls += 1;
      },
    };

    // Lifecycle 1: blur clears attribute & removes all listeners
    const dispose1 = focusRestoredAuthTrigger(fakeBtn);
    assert.equal(attrs.get('data-auth-focus-restored'), 'true');
    assert.equal(focusCalls, 1);
    for (const fn of Array.from(listeners.get('blur') || [])) fn();
    assert.equal(attrs.has('data-auth-focus-restored'), false, 'blur clears data-auth-focus-restored');
    const leakedAfterBlur = Array.from(listeners.values()).reduce((sum, s) => sum + s.size, 0);
    assert.equal(leakedAfterBlur, 0, 'Zero listeners remain after blur');
    dispose1(); // idempotent

    // Lifecycle 2: explicit dispose() on modal unmount clears attribute & all listeners
    const dispose2 = focusRestoredAuthTrigger(fakeBtn);
    assert.equal(attrs.get('data-auth-focus-restored'), 'true');
    dispose2();
    assert.equal(attrs.has('data-auth-focus-restored'), false, 'dispose() clears data-auth-focus-restored');
    const leakedAfterDispose = Array.from(listeners.values()).reduce((sum, s) => sum + s.size, 0);
    assert.equal(leakedAfterDispose, 0, 'Zero listeners remain after dispose()');

    // Static contracts: CSS, ProductDetailModal, CartDrawerModal
    const cssSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/index.css'), 'utf8');
    assert.ok(
      cssSrc.includes('[data-auth-trigger][data-auth-focus-restored="true"]:focus'),
      'index.css scopes restored focus ring strictly to [data-auth-trigger][data-auth-focus-restored="true"]:focus'
    );
    const pdmSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/ProductDetailModal.tsx'), 'utf8');
    assert.ok(
      pdmSrc.includes("getElementById('product-detail-modal-title')") &&
        pdmSrc.includes('productDialog.addEventListener(\'pointerdown\'') &&
        pdmSrc.includes('restoreFocusRingOnInitialFocus={isMatchingRestoreReq}'),
      'ProductDetailModal scopes listeners to its exact <dialog> and scopes ring to post-auth restore'
    );
    const cartSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/cart/CartDrawerModal.tsx'), 'utf8');
    assert.equal(/window\.confirm\s*\(/.test(cartSrc), false, 'CartDrawerModal must NOT call window.confirm');
    assert.ok(cartSrc.includes('data-testid="cart-clear-confirm-panel"'), 'CartDrawerModal renders in-app confirm panel');
  });

  // -------------------------------------------------------------------------
  // 7. I1.1 — Source i18n, Storage Fault Resilience & Shop Proper Name Preservation
  // -------------------------------------------------------------------------
  await test('I1.1: Zero global notranslate, resilient /en/* URL detection under storage errors & package i18n preserves shop names', () => {
    const indexHtml = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
    assert.equal(/<html[^>]*translate\s*=\s*["']no["']/i.test(indexHtml), false, 'index.html must NOT place translate="no" globally on <html>');
    assert.equal(/name\s*=\s*["']google["'][^>]*notranslate/i.test(indexHtml), false, 'index.html must NOT add global google notranslate meta');

    const selectorSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/LanguageSelector.tsx'), 'utf8');
    assert.ok(selectorSrc.includes('translate="no"'), 'LanguageSelector scopes translate="no" to short language badge/native labels');

    // All 4 EN URLs resolve to 'en' even when localStorage.setItem throws!
    const origWindow = (globalThis as any).window;
    const origStorage = (globalThis as any).localStorage;
    try {
      (globalThis as any).localStorage = {
        getItem() {
          throw new Error('SecurityError: storage blocked');
        },
        setItem() {
          throw new Error('SecurityError: storage blocked');
        },
      };
      for (const p of ['/en/dieu-khoan', '/en/bao-mat', '/en/ho-tro', '/en/ads']) {
        assert.equal(detectExplicitLanguageFromUrl(p, ''), 'en', `Explicit URL lang for ${p}`);
        (globalThis as any).window = { location: { pathname: p, search: '' } };
        assert.equal(detectInitialLanguage(), 'en', `detectInitialLanguage must still return en on ${p} when storage throws`);
      }
      assert.equal(detectExplicitLanguageFromUrl('/dieu-khoan', ''), null);
      assert.equal(detectInitialLanguage({ pathname: '/dieu-khoan', search: '', savedLang: null, browserLang: 'vi-VN' }), 'vi');
    } finally {
      (globalThis as any).window = origWindow;
      (globalThis as any).localStorage = origStorage;
    }

    // Explicit language propagation into getProductPackages & groupStoreProductsByGame while keeping seller-authored text intact
    const shopTitle = 'Gói Nạp Shadow Fight 4 — Shop AnhLinh Đặc Biệt';
    const customNote = 'Tặng kèm hướng dẫn riêng của shop';
    const sampleProducts: any[] = [
      {
        id: 'p1',
        title: shopTitle,
        game_slug: 'shadow-fight-4',
        game_name: 'Shadow Fight 4',
        current_price: 9,
        original_price: 99,
        stock_quantity: 2,
        package_type: 'Gói nạp game',
        description: 'Mô tả nguyên bản của shop',
      },
      {
        id: 'p2',
        title: 'Gói VIP 2 Shadow Fight 4',
        game_slug: 'shadow-fight-4',
        game_name: 'Shadow Fight 4',
        current_price: 19,
        original_price: 199,
        stock_quantity: 3,
        package_type: customNote,
        description: 'Mô tả gói 2',
      },
    ];
    const groupedEn = groupStoreProductsByGame(sampleProducts, 'en');
    const groupedVi = groupStoreProductsByGame(sampleProducts, 'vi');
    assert.equal(groupedEn.length, 1);
    assert.equal(groupedEn[0].packages?.[0]?.name, shopTitle, 'Proper shop package name preserved in EN');
    assert.equal(groupedEn[0].packages?.[0]?.note, 'Game top-up pack', 'Generic package note switches to EN immediately');
    assert.equal(groupedEn[0].packages?.[1]?.note, customNote, 'Custom shop-authored note preserved verbatim in EN');
    assert.equal(groupedVi[0].packages?.[0]?.note, 'Gói nạp game', 'Generic package note switches back to VI immediately');

    const pkgsEn = getProductPackages(groupedVi[0], 'en');
    assert.equal(pkgsEn[0].note, 'Game top-up pack', 'getProductPackages(product, "en") re-localizes standard note immediately');
    assert.equal(localizePackageNote('Xử lý tiêu chuẩn', 'en'), 'Standard processing');
    assert.equal(localizePackageNote('Standard processing', 'vi'), 'Xử lý tiêu chuẩn');

    // Extractor contract sanity check: returns separated UTF-8 fields + perFileRatchet key
    const sampleMetrics = extractReleaseMetrics(path.join(REPO_ROOT, 'docs'), '387393f');
    assert.ok('utf8GateScratchCheckedFiles' in sampleMetrics, 'extractReleaseMetrics exposes utf8GateScratchCheckedFiles');
    assert.ok('utf8DeployDocsCheckedFiles' in sampleMetrics, 'extractReleaseMetrics exposes utf8DeployDocsCheckedFiles');
    assert.ok('perFileRatchet' in sampleMetrics, 'extractReleaseMetrics exposes perFileRatchet');
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
