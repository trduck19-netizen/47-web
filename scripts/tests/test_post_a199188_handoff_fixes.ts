/**
 * Post-a199188 / d8e4994 Consolidated Handoff Verification Suite (#46)
 * Covers Muse Refinements §1–§5 + Koda §1–§8 (A1–A8):
 *
 * 1. A2.1 & A2.2 (Muse §1 / Koda §2):
 *    - Schema-independent in-batch entry/exit barriers in `releasePlatformVoucherAtomic`:
 *      * Table WITHOUT `NOT NULL` on `status` + TOCTOU concurrent redemption -> aborts atomically, `status` stays `'LOCKED'` (NEVER `NULL`), `ok: false, released: false`, Reaper retries cleanly.
 *      * 0-row attempt match (concurrent lease takeover) -> rolls back `vouchers.usage_count` & `voucher_redemptions` DELETE, returns `lostLease: true`.
 *      * Post-commit read fault -> does NOT turn an already-committed batch into `ok: false` retryable failure.
 *      * All 5 parameter branches (`!attemptId`, `!cleanCode`, `skipVoucherDecrement`, `alreadyReleasedAt`, `finalizeCompensated=false`).
 * 2. K7.1 (Muse §2 / Koda §5):
 *    - End-to-end Peer Market config validation from D1 storage -> Admin/Public API -> UI `validatePeerConfigResponse`:
 *      * `UNINITIALIZED` vs `CORRUPT_DATA` (`"false"`, missing hours, non-string IDs) vs `READ_ERROR`.
 *      * Public fail-closed on corrupt/unreadable storage.
 *      * Admin `PATCH /config` rejects invalid field types (`0` D1 mutations) while preserving partial-patch contract for valid single-field updates.
 *      * Symmetric VI/EN P2P badge labels (Allowed / Not allowed) & Verified trust badge across VI/EN.
 * 3. A8.1 (Muse §3 / Koda §8):
 *    - `evaluateDigitalWatchRules` distinguishes uninitialized cursor from `WATCH_CURSOR_READ_FAILED`, propagates `WATCH_CURSOR_SAVE_FAILED` while preserving committed `notified` count, and produces `0` duplicate notifications on recovery sweep.
 * 4. K2.1 & K2.2 (Muse Pre-Stage-B #1–#3 & §4):
 *    - Snapshot disappearance mid-flight aborts inside `db.batch()` with 100% rollback across `seller_products`, `store_products`, and `wcg_catalog_epoch_v1`.
 *    - Full end-to-end CLI execution on isolated local Cloudflare D1 (`wrangler d1 execute 47webdanganh --local --persist-to=<dir> --file=<batch.sql>`):
 *      `--dry-run`, `last-step` fault rollback, `delete-snapshot-midflight` rollback, `concurrent-seller-edit` rollback, Milestone-2 `cache-bump` fault (`PENDING_CACHE_REFRESH`) + `--retry-cache`, `/api/products/[id]` + `getCatalogCacheEpoch` verification, conditional `--rollback`, and Choice 1B production guard (`exit 2` without `--confirm-production-stage-b`).
 * 5. M5 / A3 / A4 / A6 / A7:
 *    - `ProductRestoreFocusRequest` `productId` scoping & `ProductReviewsSection` abort/error-retry contracts, StoreView tab `data-testid`s, Dashboard period vs all-time labels, K3 11 Mall-only queries (`0` Scamer queries), and `extract-release-metrics.mjs --out` JSON file output.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

import { releasePlatformVoucherAtomic } from '../../functions/services/voucher_helper';
import { reapOrphanPayCoreAndSoldCodes } from '../../functions/services/pay_core_reaper_service';
import {
  DIGITAL_WATCH_CRON_CURSOR_KEY,
  evaluateDigitalWatchRules,
} from '../../functions/services/digital_watch_service';
import {
  getPeerMarketConfig,
  PEER_MARKET_CONFIG_KEY,
} from '../../functions/services/peer_trade_service';
import { handleAdminPeerMarketRequest } from '../../functions/api/admin/peer-market/[[path]]';
import {
  canSavePeerConfig,
  validatePeerConfigResponse,
} from '../../src/admin/utils/peerMarketAdminState';
import { resolveStorefrontTrustBadge } from '../../src/utils/productCardPresenter';
import { getProductRestoreFocusSelectors } from '../../src/utils/authReturnContext';
import {
  CATALOG_EPOCH_SETTING_KEY,
  getCatalogEpoch,
} from '../../functions/services/cache_service';
import { onRequestGet as getSyncLite } from '../../functions/api/sync-lite';
import { onRequestGet as getProductDetail } from '../../functions/api/products/[id]';
import {
  executeK2AtomicDescriptionTransition,
  K2_CATALOG_EPOCH_KEY,
  K2_DEFAULT_PROPOSALS,
  K2_SNAPSHOT_KEY,
  K2_TARGET_SELLER_ID,
} from '../update-real-products-descriptions.mjs';

const REPO_ROOT = path.resolve(process.cwd());
const TEST_ADMIN_KEY = 'wcg_sample_00000000000000000000000000000000';

let passed = 0;
let failed = 0;

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`  ❌ ${name}\n     ${err?.stack || err?.message || err}`);
    failed++;
  }
}

function createSqliteD1(opts: {
  onBeforeRun?: (sql: string, params: any[], phase: 'query' | 'batch') => void | Promise<void>;
  onBeforeBatchBegin?: (stmts: any[]) => void | Promise<void>;
  onAfterBatchCommit?: () => void | Promise<void>;
} = {}) {
  const sqlite = new DatabaseSync(':memory:');

  const runExec = (sql: string, params: any[]) => {
    const stmt = sqlite.prepare(sql);
    const trimmed = sql.trim().toUpperCase();
    const isSelect = trimmed.startsWith('SELECT') || trimmed.startsWith('PRAGMA') || trimmed.startsWith('WITH');
    if (isSelect) {
      return { success: true, results: stmt.all(...params), meta: { changes: 0 } };
    }
    const info = stmt.run(...params);
    return {
      success: true,
      results: [],
      meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) },
    };
  };

  const makePrepared = (sql: string, bound: any[] = []): any => ({
    _sql: sql,
    _bound: bound,
    bind(...args: any[]) {
      return makePrepared(sql, args);
    },
    async first<T = any>(col?: string): Promise<T | null> {
      if (opts.onBeforeRun) await opts.onBeforeRun(sql, bound, 'query');
      const row = sqlite.prepare(sql).get(...bound) as any;
      if (!row) return null;
      return col ? (row[col] ?? null) : row;
    },
    async all<T = any>(): Promise<{ success: boolean; results: T[] }> {
      if (opts.onBeforeRun) await opts.onBeforeRun(sql, bound, 'query');
      const results = sqlite.prepare(sql).all(...bound) as T[];
      return { success: true, results };
    },
    async run() {
      if (opts.onBeforeRun) await opts.onBeforeRun(sql, bound, 'query');
      return runExec(sql, bound);
    },
  });

  return {
    sqlite,
    prepare(sql: string) {
      return makePrepared(sql, []);
    },
    async batch(stmts: any[]) {
      if (opts.onBeforeBatchBegin) await opts.onBeforeBatchBegin(stmts);
      const results: any[] = [];
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        for (const s of stmts) {
          if (opts.onBeforeRun) await opts.onBeforeRun(s._sql, s._bound || [], 'batch');
          results.push(runExec(s._sql, s._bound || []));
        }
        sqlite.exec('COMMIT');
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
      if (opts.onAfterBatchCommit) await opts.onAfterBatchCommit();
      return results;
    },
    async exec(sql: string) {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
  };
}

function runNodeCli(scriptRel: string, args: string[]) {
  const res = spawnSync(process.execPath, [path.join(REPO_ROOT, scriptRel), ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
  });
  return {
    status: typeof res.status === 'number' ? res.status : 1,
    stdout: String(res.stdout || ''),
    stderr: String(res.stderr || ''),
    combined: `${res.stdout || ''}\n${res.stderr || ''}`,
  };
}

function findPersistedD1Sqlite(persistDir: string): string | null {
  const d1Dir = path.join(persistDir, 'v3', 'd1', 'miniflare-D1DatabaseObject');
  if (!fs.existsSync(d1Dir)) return null;
  const match = fs
    .readdirSync(d1Dir)
    .find((name) => name.endsWith('.sqlite') && name !== 'metadata.sqlite');
  return match ? path.join(d1Dir, match) : null;
}

function runLocalD1Sql(persistDir: string, sql: string) {
  const singleLine = sql.replace(/\s+/g, ' ').trim();
  const persistedSqlite = findPersistedD1Sqlite(persistDir);
  if (persistedSqlite) {
    const db = new DatabaseSync(persistedSqlite);
    try {
      if (/^\s*SELECT\b/i.test(singleLine) && !singleLine.replace(/;+$/, '').includes(';')) {
        return db.prepare(singleLine).all();
      }
      db.exec(singleLine);
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      return [];
    } finally {
      db.close();
    }
  }
  const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', NO_UPDATE_NOTIFIER: '1' };
  delete env.CLOUDFLARE_API_TOKEN;
  const localWranglerBin = path.join(REPO_ROOT, 'node_modules/wrangler/bin/wrangler.js');
  const subArgs = ['d1', 'execute', '47webdanganh', '--local', `--persist-to=${persistDir}`, '-y', '--json', `--command=${singleLine}`];
  const res = fs.existsSync(localWranglerBin)
    ? spawnSync(process.execPath, [localWranglerBin, ...subArgs], { cwd: REPO_ROOT, env, encoding: 'utf8', windowsHide: true, timeout: 60000 })
    : spawnSync('cmd', ['/c', 'npx', '-y', 'wrangler', ...subArgs], { cwd: REPO_ROOT, env, encoding: 'utf8', timeout: 60000 });
  if (res.status !== 0) {
    throw new Error(`Local D1 seed/query failed (exit=${res.status}): ${(res.stderr || res.stdout || '').slice(0, 400)}`);
  }
  const stdout = String(res.stdout || '').trim();
  const idx = stdout.indexOf('[');
  const parsed = JSON.parse(idx >= 0 ? stdout.slice(idx) : stdout);
  return (Array.isArray(parsed) ? parsed[0] : parsed)?.results || [];
}

async function main() {
  console.log('\n=== Post-a199188 Handoff Verification Suite (#46) ===\n');

  // -------------------------------------------------------------------------
  // 1. A2.1: Schema without NOT NULL + TOCTOU / 0-row / Post-commit read fault
  // -------------------------------------------------------------------------
  await test('A2.1: releasePlatformVoucherAtomic never poisons status=NULL on nullable schemas, rolls back 0-row lease loss & ignores post-commit read faults', async () => {
    let injectToctouRedemption = true;
    let injectLeaseLossMidFlight = false;
    let failAllSelectsAfterCommit = false;

    const db = createSqliteD1({
      onBeforeRun(sql, _params, phase) {
        if (phase === 'query' && failAllSelectsAfterCommit && /^\s*SELECT/i.test(sql)) {
          throw new Error('INJECTED_POST_COMMIT_READ_FAULT');
        }
      },
      onBeforeBatchBegin(stmts) {
        const hasEntryBarrier = stmts.some((s) => /VOUCHER_ENTRY_BARRIER_ABORT/.test(s._sql));
        // Inject concurrent TOCTOU redemption AFTER pre-SELECTs and BEFORE BEGIN IMMEDIATE so it remains committed on batch ROLLBACK!
        if (injectToctouRedemption && hasEntryBarrier) {
          injectToctouRedemption = false;
          db.sqlite
            .prepare(`INSERT INTO voucher_redemptions (id, voucher_id, code, order_id, member_id) VALUES ('vr_toctou', 'v1', 'TOCTOU10', 'po_1', 'b1')`)
            .run();
        }
        if (injectLeaseLossMidFlight && hasEntryBarrier) {
          injectLeaseLossMidFlight = false;
          db.sqlite
            .prepare(`UPDATE seller_core_payment_attempts SET lease_owner_token = 'other_winner', status = 'SETTLED' WHERE id = 'att_lease'`)
            .run();
        }
      },
      onAfterBatchCommit() {
        // Flip post-commit read fault if armed for Case C
        if ((db as any)._armPostCommitReadFault) {
          failAllSelectsAfterCommit = true;
        }
      },
    });

    // Deliberately omit NOT NULL on `status` to prove RC-3 NULL-poisoning is impossible!
    db.sqlite.exec(`
      CREATE TABLE vouchers (id TEXT PRIMARY KEY, code TEXT UNIQUE, usage_count INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE voucher_redemptions (id TEXT PRIMARY KEY, voucher_id TEXT, code TEXT, order_id TEXT, member_id TEXT);
      CREATE TABLE seller_parent_orders (id TEXT PRIMARY KEY, buyer_member_id TEXT, total_amount REAL, status TEXT, updated_at TEXT);
      CREATE TABLE seller_orders (
        id TEXT PRIMARY KEY, parent_order_id TEXT, seller_id TEXT, order_code TEXT,
        code_id TEXT, delivered_code TEXT, status TEXT, seller_receive_core REAL, updated_at TEXT
      );
      CREATE TABLE seller_codes (id TEXT PRIMARY KEY, seller_id TEXT, product_id TEXT, order_id TEXT, status TEXT, sold_at TEXT, deleted_at TEXT, updated_at TEXT);
      CREATE TABLE security_logs (
        id TEXT PRIMARY KEY, actor_name TEXT, actor_email TEXT, action TEXT,
        target_id TEXT, target_user TEXT, ip_address TEXT, severity TEXT, details TEXT, created_at TEXT
      );
      CREATE TABLE seller_core_payment_attempts (
        id TEXT PRIMARY KEY,
        parent_order_id TEXT,
        buyer_member_id TEXT,
        amount_core REAL,
        status TEXT DEFAULT 'LOCKED',
        voucher_code TEXT,
        voucher_id TEXT,
        voucher_discount_core REAL DEFAULT 0,
        compensated_at TEXT,
        voucher_released_at TEXT,
        lease_expires_at TEXT,
        lease_owner_token TEXT,
        last_error TEXT,
        updated_at TEXT
      );
    `);

    db.sqlite.prepare(`INSERT INTO vouchers VALUES ('v1', 'TOCTOU10', 1)`).run();
    db.sqlite.prepare(`INSERT INTO seller_parent_orders VALUES ('po_1', 'b1', 100, 'PAYING_CORE', '2026-12-06T00:00:00Z')`).run();
    db.sqlite
      .prepare(
        `INSERT INTO seller_core_payment_attempts (id, parent_order_id, buyer_member_id, amount_core, status, voucher_code, voucher_id, lease_expires_at, lease_owner_token)
         VALUES ('att_1', 'po_1', 'b1', 90, 'LOCKED', 'TOCTOU10', 'v1', '2026-12-05T00:00:00Z', 'old_tok')`
      )
      .run();

    // Case A: Reaper hits TOCTOU barrier failure on nullable-status table -> MUST NOT poison status to NULL!
    const r1 = await reapOrphanPayCoreAndSoldCodes(db as any, { nowMs: Date.now() });
    assert(!r1.ok && r1.recovered_locked === 0 && r1.needs_reconciliation === 1, `Reaper must fail closed on TOCTOU barrier: ${JSON.stringify(r1)}`);
    const attAfterFail = db.sqlite.prepare(`SELECT status, voucher_released_at FROM seller_core_payment_attempts WHERE id = 'att_1'`).get() as any;
    assert(attAfterFail.status === 'LOCKED', `status MUST stay 'LOCKED' (never poisoned to NULL), got ${JSON.stringify(attAfterFail.status)}`);
    assert(attAfterFail.voucher_released_at === null, 'voucher_released_at must remain NULL after barrier abort');

    // Reaper retry now sees the redemption in pre-SELECT, decrements usage_count 1 -> 0, deletes vr_toctou, and finalizes COMPENSATED!
    const r2 = await reapOrphanPayCoreAndSoldCodes(db as any, { nowMs: Date.now() + 5000 });
    assert(r2.ok && r2.recovered_locked === 1, `Reaper retry must recover attempt cleanly: ${JSON.stringify(r2)}`);
    const attRecovered = db.sqlite.prepare(`SELECT status, voucher_released_at FROM seller_core_payment_attempts WHERE id = 'att_1'`).get() as any;
    const usageAfter = (db.sqlite.prepare(`SELECT usage_count FROM vouchers WHERE id = 'v1'`).get() as any).usage_count;
    const redLeft = (db.sqlite.prepare(`SELECT COUNT(*) AS c FROM voucher_redemptions WHERE order_id = 'po_1'`).get() as any).c;
    assert(attRecovered.status === 'COMPENSATED' && Boolean(attRecovered.voucher_released_at), 'attempt finalized COMPENSATED');
    assert(usageAfter === 0 && redLeft === 0, 'voucher released exactly once on retry');

    // Case B: Mid-flight lease takeover (0-row match on attempt) -> rolls back voucher decrement & delete!
    db.sqlite.prepare(`UPDATE vouchers SET usage_count = 1 WHERE id = 'v1'`).run();
    db.sqlite.prepare(`INSERT INTO voucher_redemptions VALUES ('vr_lease', 'v1', 'TOCTOU10', 'po_lease', 'b1')`).run();
    db.sqlite
      .prepare(
        `INSERT INTO seller_core_payment_attempts (id, parent_order_id, buyer_member_id, amount_core, status, voucher_code, voucher_id, lease_expires_at, lease_owner_token)
         VALUES ('att_lease', 'po_lease', 'b1', 90, 'LOCKED', 'TOCTOU10', 'v1', '2026-12-05T00:00:00Z', 'my_tok')`
      )
      .run();
    injectLeaseLossMidFlight = true;
    const leaseRes = await releasePlatformVoucherAtomic(db as any, {
      parentOrderId: 'po_lease',
      voucherCode: 'TOCTOU10',
      voucherId: 'v1',
      attemptId: 'att_lease',
      ownerToken: 'my_tok',
      allowedStatuses: ['LOCKED'],
      finalizeCompensated: true,
    });
    assert(!leaseRes.ok && leaseRes.lostLease === true && !leaseRes.released, `mid-flight lease loss must abort: ${JSON.stringify(leaseRes)}`);
    assert((db.sqlite.prepare(`SELECT usage_count FROM vouchers WHERE id = 'v1'`).get() as any).usage_count === 1, 'voucher usage_count untouched when lease lost');
    assert((db.sqlite.prepare(`SELECT COUNT(*) AS c FROM voucher_redemptions WHERE id = 'vr_lease'`).get() as any).c === 1, 'redemption untouched when lease lost');

    // Case C: Post-commit SELECT fault MUST NOT report false retryable failure when batch already committed!
    db.sqlite.prepare(`INSERT INTO voucher_redemptions VALUES ('vr_post', 'v1', 'TOCTOU10', 'po_post', 'b1')`).run();
    db.sqlite.prepare(`UPDATE vouchers SET usage_count = 2 WHERE id = 'v1'`).run();
    db.sqlite.prepare(`INSERT INTO seller_parent_orders VALUES ('po_post', 'b1', 100, 'PAYING_CORE', '2026-12-06T00:00:00Z')`).run();
    db.sqlite
      .prepare(
        `INSERT INTO seller_core_payment_attempts (id, parent_order_id, buyer_member_id, amount_core, status, voucher_code, voucher_id, lease_expires_at, lease_owner_token)
         VALUES ('att_post', 'po_post', 'b1', 90, 'LOCKED', 'TOCTOU10', 'v1', '2026-12-05T00:00:00Z', 'tok_post')`
      )
      .run();
    (db as any)._armPostCommitReadFault = true;
    const postRes = await releasePlatformVoucherAtomic(db as any, {
      parentOrderId: 'po_post',
      voucherCode: 'TOCTOU10',
      voucherId: 'v1',
      attemptId: 'att_post',
      ownerToken: 'tok_post',
      allowedStatuses: ['LOCKED'],
      finalizeCompensated: true,
    });
    failAllSelectsAfterCommit = false;
    (db as any)._armPostCommitReadFault = false;
    assert(postRes.ok && postRes.released === true, `committed batch must succeed despite post-commit read fault: ${JSON.stringify(postRes)}`);
    assert((db.sqlite.prepare(`SELECT usage_count FROM vouchers WHERE id = 'v1'`).get() as any).usage_count === 1, 'decremented strictly once');
  });

  // -------------------------------------------------------------------------
  // 2. A2.2: All 5 parameter branches of releasePlatformVoucherAtomic
  // -------------------------------------------------------------------------
  await test('A2.2: releasePlatformVoucherAtomic honors all 5 branch contracts (!attemptId, !cleanCode, skipVoucherDecrement, alreadyReleasedAt, !finalizeCompensated)', async () => {
    const db = createSqliteD1();
    db.sqlite.exec(`
      CREATE TABLE vouchers (id TEXT PRIMARY KEY, code TEXT UNIQUE, usage_count INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE voucher_redemptions (id TEXT PRIMARY KEY, voucher_id TEXT, code TEXT, order_id TEXT, member_id TEXT);
      CREATE TABLE seller_parent_orders (id TEXT PRIMARY KEY, buyer_member_id TEXT, total_amount REAL, status TEXT, updated_at TEXT);
      CREATE TABLE seller_core_payment_attempts (
        id TEXT PRIMARY KEY, parent_order_id TEXT, buyer_member_id TEXT, amount_core REAL, status TEXT,
        voucher_code TEXT, voucher_id TEXT, compensated_at TEXT, voucher_released_at TEXT,
        lease_expires_at TEXT, lease_owner_token TEXT, last_error TEXT, updated_at TEXT
      );
    `);
    db.sqlite.prepare(`INSERT INTO vouchers VALUES ('v_b', 'BR10', 3)`).run();

    // Branch 1: !attemptId pre-lock release
    db.sqlite.prepare(`INSERT INTO voucher_redemptions VALUES ('vr_b1', 'v_b', 'BR10', 'po_b1', 'u1')`).run();
    const b1 = await releasePlatformVoucherAtomic(db as any, {
      parentOrderId: 'po_b1',
      voucherCode: 'BR10',
      voucherId: 'v_b',
    });
    assert(b1.ok && b1.released === true, 'Branch 1 (!attemptId) releases redemption');
    assert((db.sqlite.prepare(`SELECT usage_count FROM vouchers WHERE id = 'v_b'`).get() as any).usage_count === 2, 'usage 3 -> 2');

    // Branch 2: attemptId with NO voucherCode -> voucher_released_at stays NULL validly
    db.sqlite.prepare(`INSERT INTO seller_parent_orders VALUES ('po_b2', 'u1', 50, 'PAYING_CORE', 't0')`).run();
    db.sqlite.prepare(`INSERT INTO seller_core_payment_attempts (id, parent_order_id, status, lease_owner_token) VALUES ('att_b2', 'po_b2', 'LOCKED', 'tok2')`).run();
    const b2 = await releasePlatformVoucherAtomic(db as any, {
      parentOrderId: 'po_b2',
      voucherCode: null,
      attemptId: 'att_b2',
      ownerToken: 'tok2',
      allowedStatuses: ['LOCKED'],
      finalizeCompensated: true,
    });
    const rowB2 = db.sqlite.prepare(`SELECT status, voucher_released_at FROM seller_core_payment_attempts WHERE id = 'att_b2'`).get() as any;
    assert(b2.ok && !b2.released && rowB2.status === 'COMPENSATED' && rowB2.voucher_released_at === null, 'Branch 2 (!cleanCode) keeps voucher_released_at NULL');

    // Branch 3: skipVoucherDecrement=true preserves prior redemption & usage_count
    db.sqlite.prepare(`INSERT INTO voucher_redemptions VALUES ('vr_b3', 'v_b', 'BR10', 'po_b3', 'u1')`).run();
    db.sqlite.prepare(`INSERT INTO seller_parent_orders VALUES ('po_b3', 'u1', 50, 'PAYING_CORE', 't0')`).run();
    db.sqlite.prepare(`INSERT INTO seller_core_payment_attempts (id, parent_order_id, status, voucher_code, voucher_id, lease_owner_token) VALUES ('att_b3', 'po_b3', 'LOCKED', 'BR10', 'v_b', 'tok3')`).run();
    const b3 = await releasePlatformVoucherAtomic(db as any, {
      parentOrderId: 'po_b3',
      voucherCode: 'BR10',
      voucherId: 'v_b',
      skipVoucherDecrement: true,
      attemptId: 'att_b3',
      ownerToken: 'tok3',
      allowedStatuses: ['LOCKED'],
      finalizeCompensated: true,
    });
    assert(b3.ok && !b3.released, 'Branch 3 (skipVoucherDecrement) succeeds without releasing');
    assert((db.sqlite.prepare(`SELECT COUNT(*) AS c FROM voucher_redemptions WHERE id = 'vr_b3'`).get() as any).c === 1, 'prior redemption preserved');
    assert((db.sqlite.prepare(`SELECT usage_count FROM vouchers WHERE id = 'v_b'`).get() as any).usage_count === 2, 'usage_count preserved at 2');

    // Branch 4: alreadyReleasedAt set -> skips second decrement & preserves timestamp
    db.sqlite.prepare(`INSERT INTO seller_parent_orders VALUES ('po_b4', 'u1', 50, 'PAYING_CORE', 't0')`).run();
    db.sqlite.prepare(`INSERT INTO seller_core_payment_attempts (id, parent_order_id, status, voucher_code, voucher_id, voucher_released_at, lease_owner_token) VALUES ('att_b4', 'po_b4', 'COMPENSATING', 'BR10', 'v_b', '2026-12-06T01:00:00Z', 'tok4')`).run();
    const b4 = await releasePlatformVoucherAtomic(db as any, {
      parentOrderId: 'po_b4',
      voucherCode: 'BR10',
      voucherId: 'v_b',
      alreadyReleasedAt: '2026-12-06T01:00:00Z',
      attemptId: 'att_b4',
      ownerToken: 'tok4',
      allowedStatuses: ['COMPENSATING'],
      finalizeCompensated: true,
    });
    const rowB4 = db.sqlite.prepare(`SELECT status, voucher_released_at FROM seller_core_payment_attempts WHERE id = 'att_b4'`).get() as any;
    assert(b4.ok && !b4.released && rowB4.status === 'COMPENSATED' && rowB4.voucher_released_at === '2026-12-06T01:00:00Z', 'Branch 4 preserves original voucher_released_at');

    // Branch 5: finalizeCompensated=false -> stamps voucher_released_at while keeping status='LOCKED'
    db.sqlite.prepare(`INSERT INTO voucher_redemptions VALUES ('vr_b5', 'v_b', 'BR10', 'po_b5', 'u1')`).run();
    db.sqlite.prepare(`INSERT INTO seller_core_payment_attempts (id, parent_order_id, status, voucher_code, voucher_id, lease_owner_token) VALUES ('att_b5', 'po_b5', 'LOCKED', 'BR10', 'v_b', 'tok5')`).run();
    const b5 = await releasePlatformVoucherAtomic(db as any, {
      parentOrderId: 'po_b5',
      voucherCode: 'BR10',
      voucherId: 'v_b',
      attemptId: 'att_b5',
      ownerToken: 'tok5',
      allowedStatuses: ['LOCKED'],
      finalizeCompensated: false,
    });
    const rowB5 = db.sqlite.prepare(`SELECT status, voucher_released_at FROM seller_core_payment_attempts WHERE id = 'att_b5'`).get() as any;
    assert(b5.ok && b5.released && rowB5.status === 'LOCKED' && Boolean(rowB5.voucher_released_at), 'Branch 5 stamps voucher_released_at without closing COMPENSATED');
    assert((db.sqlite.prepare(`SELECT usage_count FROM vouchers WHERE id = 'v_b'`).get() as any).usage_count === 1, 'usage 2 -> 1');
  });

  // -------------------------------------------------------------------------
  // 3. K7.1 & A5: End-to-End Peer Market Storage -> API -> Public -> UI Validation
  // -------------------------------------------------------------------------
  await test('K7.1 & A5: Peer Market enforces strict schema across D1/Admin API/Public fail-closed/UI & aligns VI/EN badges', async () => {
    let failSettingsRead = false;
    const db = createSqliteD1({
      onBeforeRun(sql) {
        if (failSettingsRead && /FROM\s+system_settings/i.test(sql)) {
          throw new Error('INJECTED_SETTINGS_READ_ERROR');
        }
      },
    });
    db.sqlite.exec(`
      CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT);
      CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, executed_at TEXT);
      CREATE TABLE members (id TEXT PRIMARY KEY, username TEXT, display_name TEXT, email TEXT, role TEXT, status TEXT);
      CREATE TABLE sellers (id TEXT PRIMARY KEY, owner_member_id TEXT, name TEXT, slug TEXT, status TEXT, deleted_at TEXT, created_at TEXT);
    `);

    const env = { DB: db as any, ADMIN_API_KEY: TEST_ADMIN_KEY };
    const callAdmin = async (method: string, subPath: string, body?: any) => {
      const req = new Request(`https://admin-universal-mall.pages.dev/api/admin/peer-market/${subPath}`, {
        method,
        headers: {
          'X-Admin-Key': TEST_ADMIN_KEY,
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const res = await handleAdminPeerMarketRequest({ request: req, env }, subPath ? subPath.split('/') : []);
      const json: any = await res.json();
      return { res, json };
    };

    // (a) UNINITIALIZED state -> valid defaults for Admin (Save unlocked), closed for Public
    const initGet = await callAdmin('GET', 'config');
    assert(initGet.res.status === 200 && initGet.json.config_state === 'UNINITIALIZED', 'uninitialized config returns 200');
    const uiInit = validatePeerConfigResponse(true, initGet.json);
    assert(uiInit.ok && canSavePeerConfig({ status: 'ready' }, { status: 'ready' }, false), 'UI unlocks Save for valid uninitialized state');

    // (b) Corrupt stored config (`pilot_open_all_sellers: "false"`) -> Public fail-closed, Admin 500, UI rejects!
    db.sqlite
      .prepare(`INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, '2026-12-06T00:00:00Z')`)
      .run(
        PEER_MARKET_CONFIG_KEY,
        JSON.stringify({
          enabled: 'false',
          allow_create: false,
          pilot_open_all_sellers: 'false',
          pilot_seller_ids: ['sel_1'],
          default_hold_hours: 24,
          default_offer_ttl_hours: 24,
        })
      );
    const pubCorrupt = await getPeerMarketConfig(db as any);
    assert(
      pubCorrupt.enabled === false && pubCorrupt.pilot_open_all_sellers === false && pubCorrupt.pilot_seller_ids.length === 0,
      'Public getPeerMarketConfig MUST fail closed on corrupt string "false" (never coerce to true)'
    );
    const adminCorrupt = await callAdmin('GET', 'config');
    assert(adminCorrupt.res.status === 500 && adminCorrupt.json.error_code === 'CORRUPT_PEER_MARKET_CONFIG', 'Admin GET returns 500 on corrupt stored config');

    // UI validator directly tested against string "false", missing fields, out-of-range hours, non-string IDs
    for (const badConfig of [
      { enabled: true, allow_create: false, pilot_open_all_sellers: 'false', pilot_seller_ids: [], default_hold_hours: 24, default_offer_ttl_hours: 24 },
      { enabled: true, allow_create: false, pilot_seller_ids: [] }, // missing pilot_open_all_sellers & hours
      { enabled: false, allow_create: false, pilot_open_all_sellers: false, pilot_seller_ids: [], default_hold_hours: 0, default_offer_ttl_hours: 24 },
      { enabled: false, allow_create: false, pilot_open_all_sellers: false, pilot_seller_ids: [], default_hold_hours: 24, default_offer_ttl_hours: 73 },
      { enabled: false, allow_create: false, pilot_open_all_sellers: false, pilot_seller_ids: [123], default_hold_hours: 24, default_offer_ttl_hours: 24 },
      { enabled: false, allow_create: false, pilot_open_all_sellers: false, pilot_seller_ids: [''], default_hold_hours: 24, default_offer_ttl_hours: 24 },
    ]) {
      const uiRes = validatePeerConfigResponse(true, { success: true, config: badConfig });
      assert(!uiRes.ok, `UI validatePeerConfigResponse MUST reject malformed config: ${JSON.stringify(badConfig)}`);
    }

    // Seed clean valid stored config
    db.sqlite
      .prepare(`UPDATE system_settings SET value = ?, updated_at = '2026-12-06T01:00:00Z' WHERE key = ?`)
      .run(
        JSON.stringify({
          enabled: false,
          allow_create: false,
          pilot_open_all_sellers: false,
          pilot_seller_ids: ['sel_ok'],
          default_hold_hours: 24,
          default_offer_ttl_hours: 36,
        }),
        PEER_MARKET_CONFIG_KEY
      );

    // (c) Storage read error -> Admin GET 500, Admin PATCH 500 with 0 D1 mutations!
    failSettingsRead = true;
    const errGet = await callAdmin('GET', 'config');
    const errPost = await callAdmin('POST', 'config', { default_hold_hours: 48 });
    failSettingsRead = false;
    assert(errGet.res.status === 500 && errPost.res.status === 500, 'Read error blocks both Admin GET and POST');
    const afterReadErr = JSON.parse(
      (db.sqlite.prepare(`SELECT value FROM system_settings WHERE key = ?`).get(PEER_MARKET_CONFIG_KEY) as any).value
    );
    assert(afterReadErr.default_hold_hours === 24 && afterReadErr.pilot_seller_ids[0] === 'sel_ok', '0 D1 changes during read error');

    // (d) Invalid PATCH payloads from valid Admin -> HTTP 400 & 0 D1 changes!
    for (const invalidPatch of [
      { pilot_open_all_sellers: 'false' },
      { enabled: 1 },
      { default_hold_hours: '48' },
      { default_hold_hours: 169 },
      { default_offer_ttl_hours: 0 },
      { pilot_seller_ids: [999] },
    ]) {
      const badPatchRes = await callAdmin('PATCH', 'config', invalidPatch);
      assert(badPatchRes.res.status === 400, `Invalid patch ${JSON.stringify(invalidPatch)} must return 400`);
    }
    const afterBadPatches = JSON.parse(
      (db.sqlite.prepare(`SELECT value FROM system_settings WHERE key = ?`).get(PEER_MARKET_CONFIG_KEY) as any).value
    );
    assert(
      afterBadPatches.pilot_open_all_sellers === false &&
        afterBadPatches.default_hold_hours === 24 &&
        afterBadPatches.default_offer_ttl_hours === 36,
      '0 D1 mutations after rejected patches'
    );

    // (e) Valid single-field partial PATCH preserves all other fields & reloads cleanly!
    const goodPatch = await callAdmin('PATCH', 'config', { default_hold_hours: 48 });
    assert(goodPatch.res.status === 200 && goodPatch.json.config.default_hold_hours === 48, 'valid single-field patch succeeds');
    const reloadOk = await callAdmin('GET', 'config');
    const uiReload = validatePeerConfigResponse(true, reloadOk.json);
    assert(
      uiReload.ok &&
        uiReload.config.default_hold_hours === 48 &&
        uiReload.config.default_offer_ttl_hours === 36 &&
        uiReload.config.pilot_seller_ids[0] === 'sel_ok',
      'partial patch preserved omitted fields on reload'
    );

    // (f) A5 label alignment
    const vi = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/locales/vi.json'), 'utf8'));
    const en = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/locales/en.json'), 'utf8'));
    assert(vi.peerMarket.admin.pilotSellerBadgeAllowed === '\u0110\u00e3 c\u1ea5p quy\u1ec1n' && en.peerMarket.admin.pilotSellerBadgeAllowed === 'Allowed', 'Allowed badge aligned');
    assert(vi.peerMarket.admin.pilotSellerBadgeCandidate === 'Ch\u01b0a c\u1ea5p quy\u1ec1n' && en.peerMarket.admin.pilotSellerBadgeCandidate === 'Not allowed', 'Not allowed badge aligned');
    assert(
      resolveStorefrontTrustBadge({ seller_status: 'ACTIVE', seller_verified: true, is_official: false }, 'vi')?.label === '\u0110\u00e3 x\u00e1c minh',
      'Choice 2A keeps localized VI label for Verified badge'
    );
  });

  // -------------------------------------------------------------------------
  // 4. A8.1: Watch cursor read error, cursor save error after committed alerts, & recovery
  // -------------------------------------------------------------------------
  await test('A8.1: evaluateDigitalWatchRules propagates cursor read/save errors, preserves committed count & avoids duplicate alerts on recovery', async () => {
    let failCursorRead = false;
    let failCursorWrite = false;
    const db = createSqliteD1({
      onBeforeRun(sql, params) {
        if (failCursorRead && /SELECT\s+value\s+FROM\s+system_settings/i.test(sql) && params?.[0] === DIGITAL_WATCH_CRON_CURSOR_KEY) {
          throw new Error('INJECTED_CURSOR_READ_D1_ERROR');
        }
        if (failCursorWrite && /INSERT\s+INTO\s+system_settings/i.test(sql) && params?.[0] === DIGITAL_WATCH_CRON_CURSOR_KEY) {
          throw new Error('INJECTED_CURSOR_WRITE_D1_ERROR');
        }
      },
    });

    db.sqlite.exec(`
      CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT);
      CREATE TABLE sellers (id TEXT PRIMARY KEY, name TEXT, status TEXT, is_vacation INTEGER DEFAULT 0, deleted_at TEXT);
      CREATE TABLE shop_risk_assessments (seller_id TEXT PRIMARY KEY, risk_tier TEXT);
      CREATE TABLE seller_products (
        id TEXT PRIMARY KEY, seller_id TEXT, name TEXT, price_core REAL, stock_quantity INTEGER DEFAULT 0,
        variants_json TEXT, status TEXT, is_paused INTEGER DEFAULT 0, deleted_at TEXT, product_type TEXT DEFAULT 'digital',
        is_affiliate INTEGER DEFAULT 0, origin_product_id TEXT
      );
      CREATE TABLE seller_product_digital_configs (product_id TEXT PRIMARY KEY, seller_id TEXT, delivery_mode TEXT DEFAULT 'INVENTORY');
      CREATE TABLE seller_codes (id TEXT PRIMARY KEY, product_id TEXT, status TEXT, deleted_at TEXT);
      CREATE TABLE digital_offer_links (id TEXT PRIMARY KEY, product_id TEXT, seller_id TEXT, approval_status TEXT, is_reseller_mirror INTEGER DEFAULT 0);
      CREATE TABLE digital_watch_rules (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL, seller_id TEXT NOT NULL, product_id TEXT NOT NULL,
        variant_key TEXT DEFAULT 'default', condition_type TEXT NOT NULL, target_price_core REAL,
        notify_in_app INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'ACTIVE',
        last_condition_met INTEGER NOT NULL DEFAULT 0, last_matched_epoch INTEGER NOT NULL DEFAULT 0,
        last_notified_at TEXT, created_at TEXT, updated_at TEXT
      );
      CREATE TABLE digital_watch_notifications (
        id TEXT PRIMARY KEY, rule_id TEXT NOT NULL, user_id TEXT NOT NULL, seller_id TEXT NOT NULL,
        product_id TEXT NOT NULL, variant_key TEXT, match_epoch INTEGER NOT NULL, channel TEXT,
        snapshot_price_core REAL, snapshot_stock INTEGER, title_vi TEXT, title_en TEXT,
        body_vi TEXT, body_en TEXT, read_at TEXT, created_at TEXT
      );
    `);

    db.sqlite
      .prepare(`INSERT INTO system_settings VALUES ('digital_feature.digital_watch', ?, '2026-12-06T00:00:00Z')`)
      .run(JSON.stringify({ enabled: true, version: 1, config: { batch_limit: 5 } }));
    db.sqlite.prepare(`INSERT INTO sellers VALUES ('s1', 'Shop Watch', 'ACTIVE', 0, NULL)`).run();
    db.sqlite.prepare(`INSERT INTO seller_products VALUES ('p1', 's1', 'Pack Watch', 80, 0, NULL, 'APPROVED', 0, NULL, 'digital', 0, NULL)`).run();
    db.sqlite.prepare(`INSERT INTO seller_codes VALUES ('c1', 'p1', 'IN_STOCK', NULL), ('c2', 'p1', 'IN_STOCK', NULL)`).run();
    db.sqlite
      .prepare(`INSERT INTO digital_watch_rules (id, user_id, seller_id, product_id, condition_type, target_price_core) VALUES ('dwr_01', 'u1', 's1', 'p1', 'PRICE_DROP', 100), ('dwr_02', 'u2', 's1', 'p1', 'RESTOCK', NULL)`)
      .run();

    // 1. Cursor read error -> ok: false, 0 notifications created
    failCursorRead = true;
    const readFailRes = await evaluateDigitalWatchRules(db as any, { useCronCursor: true });
    failCursorRead = false;
    assert(!readFailRes.ok && readFailRes.error === 'WATCH_CURSOR_READ_FAILED' && readFailRes.notified === 0, `cursor read fault must fail phase: ${JSON.stringify(readFailRes)}`);

    // 2. Notifications commit (`notified: 2`), then cursor write fails -> ok: false, notified: 2 preserved!
    failCursorWrite = true;
    const saveFailRes = await evaluateDigitalWatchRules(db as any, { useCronCursor: true });
    failCursorWrite = false;
    assert(
      !saveFailRes.ok &&
        saveFailRes.error === 'WATCH_CURSOR_SAVE_FAILED' &&
        saveFailRes.evaluated === 2 &&
        saveFailRes.notified === 2,
      `cursor save fault must report ok=false while preserving notified=2: ${JSON.stringify(saveFailRes)}`
    );

    // 3. Recovery sweep -> re-scans from uninitialized cursor, creates 0 duplicate notifications, saves cursor cleanly & returns ok: true!
    const recovRes = await evaluateDigitalWatchRules(db as any, { useCronCursor: true });
    assert(recovRes.ok && recovRes.evaluated === 2 && recovRes.notified === 0, `recovery sweep must succeed with 0 duplicates: ${JSON.stringify(recovRes)}`);
    const notifCount = (db.sqlite.prepare(`SELECT COUNT(*) AS c FROM digital_watch_notifications`).get() as any).c;
    const savedCursor = db.sqlite.prepare(`SELECT value FROM system_settings WHERE key = ?`).get(DIGITAL_WATCH_CRON_CURSOR_KEY) as any;
    assert(notifCount === 2, `each rule must receive strictly 1 notification total (got ${notifCount})`);
    assert(Boolean(savedCursor?.value), 'cursor persisted cleanly on recovery run');
  });

  // -------------------------------------------------------------------------
  // 5. K2.1 & K2.2: Mid-flight snapshot deletion rollback + Real Wrangler D1 `--file` CLI E2E
  // -------------------------------------------------------------------------
  await test('K2.1: executeK2AtomicDescriptionTransition rolls back 100% when snapshot row disappears mid-flight', async () => {
    let deletedMidFlight = false;
    const db = createSqliteD1({
      onBeforeRun(sql, _params, phase) {
        if (phase === 'batch' && !deletedMidFlight && /K2_SNAPSHOT_ENTRY_MISSING_OR_DRIFTED/.test(sql)) {
          deletedMidFlight = true;
          db.sqlite.prepare(`DELETE FROM system_settings WHERE key = ?`).run(K2_SNAPSHOT_KEY);
        }
      },
    });
    db.sqlite.exec(`
      CREATE TABLE seller_products (id TEXT PRIMARY KEY, seller_id TEXT NOT NULL, name TEXT NOT NULL, description TEXT, price_core REAL, original_price_core REAL, deleted_at TEXT, updated_at TEXT);
      CREATE TABLE store_products (id TEXT PRIMARY KEY, seller_id TEXT, title TEXT NOT NULL, description TEXT, current_price REAL, original_price REAL, updated_at TEXT);
      CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT);
    `);
    db.sqlite.prepare(`INSERT INTO seller_products VALUES ('sprod_1795767321621_14zva', ?, 'SF4', 'k', 9, 99, NULL, 't0')`).run(K2_TARGET_SELLER_ID);
    db.sqlite.prepare(`INSERT INTO seller_products VALUES ('sprod_1795767222488_bfar8', ?, 'HKH', 'a', 90, 99, NULL, 't0')`).run(K2_TARGET_SELLER_ID);
    db.sqlite.prepare(`INSERT INTO store_products VALUES ('sprod_1795767321621_14zva', NULL, 'SF4', 'k', 9, 99, 't0')`).run();
    db.sqlite.prepare(`INSERT INTO store_products VALUES ('sprod_1795767222488_bfar8', NULL, 'HKH', 'a', 90, 99, 't0')`).run();
    db.sqlite
      .prepare(`INSERT INTO system_settings VALUES (?, ?, '2026-12-06T00:00:00Z'), (?, 'epoch_initial', '2026-12-06T00:00:00Z')`)
      .run(
        K2_SNAPSHOT_KEY,
        JSON.stringify([
          { id: 'sprod_1795767321621_14zva', seller_id: K2_TARGET_SELLER_ID, description: 'k', price_core: 9 },
          { id: 'sprod_1795767222488_bfar8', seller_id: K2_TARGET_SELLER_ID, description: 'a', price_core: 90 },
        ]),
        K2_CATALOG_EPOCH_KEY
      );

    const res = await executeK2AtomicDescriptionTransition(db as any, {
      mode: 'apply',
      observedStoreCopyOwners: { sprod_1795767321621_14zva: null, sprod_1795767222488_bfar8: null },
      observedSnapshotUpdatedAt: '2026-12-06T00:00:00Z',
    });
    assert(!res.ok && res.abortedAtomically === true && !res.epochBumped, `missing snapshot mid-flight MUST abort: ${JSON.stringify(res)}`);
    const sp1 = db.sqlite.prepare(`SELECT description FROM seller_products WHERE id = 'sprod_1795767321621_14zva'`).get() as any;
    const st2 = db.sqlite.prepare(`SELECT description FROM store_products WHERE id = 'sprod_1795767222488_bfar8'`).get() as any;
    const ep = db.sqlite.prepare(`SELECT value FROM system_settings WHERE key = ?`).get(K2_CATALOG_EPOCH_KEY) as any;
    assert(sp1.description === 'k' && st2.description === 'a', 'both product tables rolled back to k and a');
    assert(ep.value === 'epoch_initial', 'wcg_catalog_epoch_v1 untouched when transaction aborts');
  });

  await test('K2.2: End-to-end Wrangler D1 `--local --persist-to` `--file` CLI covers dry-run, fault rollbacks, Milestone-2 cache retry, API read-back & Choice 1B guard', async () => {
    // Choice 1B remote guard: mutating CLI without --d1-local-persist and without --confirm-production-stage-b MUST exit 2 immediately
    const remoteGuard = runNodeCli('scripts/update-real-products-descriptions.mjs', ['--apply', '--approved-by-owner']);
    assert(remoteGuard.status === 2, `Choice 1B remote guard must exit 2, got ${remoteGuard.status}`);

    const tmpPersist = fs.mkdtempSync(path.join(os.tmpdir(), 'k2-wrangler-e2e-'));
    try {
      const snapInit = JSON.stringify([
        { id: 'sprod_1795767321621_14zva', seller_id: K2_TARGET_SELLER_ID, description: 'k', price_core: 9, original_price_core: 99 },
        { id: 'sprod_1795767222488_bfar8', seller_id: K2_TARGET_SELLER_ID, description: 'a', price_core: 90, original_price_core: 99 },
      ]).replace(/'/g, "''");

      runLocalD1Sql(
        tmpPersist,
        `CREATE TABLE sellers (id TEXT PRIMARY KEY, name TEXT, slug TEXT, status TEXT, deleted_at TEXT);
         CREATE TABLE seller_products (id TEXT PRIMARY KEY, seller_id TEXT NOT NULL, name TEXT NOT NULL, description TEXT, price_core REAL NOT NULL, original_price_core REAL, status TEXT DEFAULT 'APPROVED', deleted_at TEXT, updated_at TEXT);
         CREATE TABLE store_products (id TEXT PRIMARY KEY, seller_id TEXT, title TEXT NOT NULL, description TEXT, current_price REAL, original_price REAL, updated_at TEXT);
         CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT);
         INSERT INTO sellers VALUES ('${K2_TARGET_SELLER_ID}', 'anhlinh', 'anhlinh', 'ACTIVE', NULL);
         INSERT INTO seller_products VALUES ('sprod_1795767321621_14zva', '${K2_TARGET_SELLER_ID}', 'Shadow Fight 4: Arena-VTC Game VIP Giftcode Bundle', 'k', 9, 99, 'APPROVED', NULL, '2026-12-04T00:00:00Z');
         INSERT INTO seller_products VALUES ('sprod_1795767222488_bfar8', '${K2_TARGET_SELLER_ID}', 'Hiep Khach Hanh VIP Giftcode Bundle', 'a', 90, 99, 'APPROVED', NULL, '2026-12-04T00:00:00Z');
         INSERT INTO store_products VALUES ('sprod_1795767321621_14zva', NULL, 'Shadow Fight 4: Arena-VTC Game VIP Giftcode Bundle', 'k', 9, 99, '2026-12-04T00:00:00Z');
         INSERT INTO store_products VALUES ('sprod_1795767222488_bfar8', NULL, 'Hiep Khach Hanh VIP Giftcode Bundle', 'a', 90, 99, '2026-12-04T00:00:00Z');
         INSERT INTO system_settings VALUES ('${K2_SNAPSHOT_KEY}', '${snapInit}', '2026-12-04 15:19:37');
         INSERT INTO system_settings VALUES ('${K2_CATALOG_EPOCH_KEY}', 'epoch_v0', '2026-12-05 04:23:35');`
      );

      const persistFlag = `--d1-local-persist=${tmpPersist}`;

      // 1. --dry-run
      const dryRes = runNodeCli('scripts/update-real-products-descriptions.mjs', ['--dry-run', persistFlag]);
      assert(dryRes.status === 0 && dryRes.stdout.includes('K2_PREVIEW_EXIT=0') && dryRes.stdout.includes('"mutations_executed": 0'), 'CLI --dry-run succeeded');

      // 2. --inject-fault=last-step -> rolls back ALL prior UPDATEs in --file!
      const lastStepFail = runNodeCli('scripts/update-real-products-descriptions.mjs', ['--apply', '--approved-by-owner', persistFlag, '--inject-fault=last-step']);
      assert(lastStepFail.status === 1 && lastStepFail.stdout.includes('"rolledBack": true'), 'CLI last-step fault exited 1');
      const checkAfterLastStep = runLocalD1Sql(tmpPersist, `SELECT id, description FROM seller_products ORDER BY id`);
      const epochAfterLastStep = runLocalD1Sql(tmpPersist, `SELECT value FROM system_settings WHERE key = '${K2_CATALOG_EPOCH_KEY}'`);
      assert(
        checkAfterLastStep.some((r: any) => r.description === 'k') && checkAfterLastStep.some((r: any) => r.description === 'a'),
        'Wrangler --file rolled back seller_products on last-step fault'
      );
      assert(epochAfterLastStep[0]?.value === 'epoch_v0', 'epoch untouched on Milestone-1 rollback');

      // 3. --inject-fault=delete-snapshot-midflight -> rolls back product tables!
      const missingSnapFail = runNodeCli('scripts/update-real-products-descriptions.mjs', ['--apply', '--approved-by-owner', persistFlag, '--inject-fault=delete-snapshot-midflight']);
      assert(missingSnapFail.status === 1, 'CLI missing-snapshot fault exited 1');
      const checkAfterSnapDel = runLocalD1Sql(tmpPersist, `SELECT id, description FROM store_products ORDER BY id`);
      assert(
        checkAfterSnapDel.some((r: any) => r.description === 'k') && checkAfterSnapDel.some((r: any) => r.description === 'a'),
        'store_products remained k and a when snapshot disappeared mid-flight'
      );
      runLocalD1Sql(tmpPersist, `INSERT INTO system_settings VALUES ('${K2_SNAPSHOT_KEY}', '${snapInit}', '2026-12-04 15:19:37')`);

      // 4. --inject-fault=concurrent-seller-edit -> rolls back 1st product & snapshot!
      const concEditFail = runNodeCli('scripts/update-real-products-descriptions.mjs', ['--apply', '--approved-by-owner', persistFlag, '--inject-fault=concurrent-seller-edit']);
      assert(concEditFail.status === 1, 'CLI concurrent-seller-edit fault exited 1');
      const sf4AfterConc = runLocalD1Sql(tmpPersist, `SELECT description FROM seller_products WHERE id = 'sprod_1795767321621_14zva'`);
      assert(sf4AfterConc[0]?.description === 'k', '1st product SF4 rolled back cleanly when 2nd product was edited concurrently');
      runLocalD1Sql(tmpPersist, `UPDATE seller_products SET description = 'a' WHERE id = 'sprod_1795767222488_bfar8'`);

      // 5. Milestone-2 fault (`--inject-fault=cache-bump`): data stays committed (`exit 3`, `PENDING_CACHE_REFRESH`), then `--retry-cache` bumps `wcg_catalog_epoch_v1`!
      const cacheFaultApply = runNodeCli('scripts/update-real-products-descriptions.mjs', ['--apply', '--approved-by-owner', persistFlag, '--inject-fault=cache-bump']);
      assert(
        cacheFaultApply.status === 3 && cacheFaultApply.stdout.includes('PENDING_CACHE_REFRESH'),
        `Milestone-2 cache fault must exit 3 PENDING_CACHE_REFRESH, got ${cacheFaultApply.status}: ${cacheFaultApply.stdout}`
      );
      const spCommitted = runLocalD1Sql(tmpPersist, `SELECT id, description, price_core, original_price_core FROM seller_products WHERE id = 'sprod_1795767222488_bfar8'`);
      const stCommitted = runLocalD1Sql(tmpPersist, `SELECT seller_id, description FROM store_products WHERE id = 'sprod_1795767222488_bfar8'`);
      const epochBeforeRetry = runLocalD1Sql(tmpPersist, `SELECT value FROM system_settings WHERE key = '${K2_CATALOG_EPOCH_KEY}'`);
      assert(spCommitted[0]?.description === K2_DEFAULT_PROPOSALS[1].newDescription && spCommitted[0]?.price_core === 90, 'data stayed committed & price 90 untouched');
      assert(stCommitted[0]?.seller_id === null && stCommitted[0]?.description === K2_DEFAULT_PROPOSALS[1].newDescription, 'store_products NULL owner preserved');
      assert(epochBeforeRetry[0]?.value === 'epoch_v0', 'epoch still v0 prior to --retry-cache');

      const retryCacheOk = runNodeCli('scripts/update-real-products-descriptions.mjs', ['--retry-cache', persistFlag]);
      assert(retryCacheOk.status === 0 && retryCacheOk.stdout.includes('K2_RETRY_CACHE_EXIT=0'), '--retry-cache succeeded');
      const epochAfterRetry = runLocalD1Sql(tmpPersist, `SELECT value FROM system_settings WHERE key = '${K2_CATALOG_EPOCH_KEY}'`);
      assert(epochAfterRetry[0]?.value && epochAfterRetry[0].value !== 'epoch_v0', 'wcg_catalog_epoch_v1 updated and verified on --retry-cache');

      // Verify cache_service.ts + cached catalog (`/api/sync-lite` ETag/If-None-Match) + detail (`/api/products/[id]`) across BOTH apply & rollback!
      assert(K2_CATALOG_EPOCH_KEY === CATALOG_EPOCH_SETTING_KEY, 'K2 CLI epoch key matches cache_service CATALOG_EPOCH_SETTING_KEY');

      const syncSnapshotToBridge = (dbBridge: ReturnType<typeof createSqliteD1>) => {
        const curSp = runLocalD1Sql(tmpPersist, `SELECT * FROM seller_products ORDER BY id`);
        const curSt = runLocalD1Sql(tmpPersist, `SELECT * FROM store_products ORDER BY id`);
        const curSettings = runLocalD1Sql(tmpPersist, `SELECT key, value, updated_at FROM system_settings`);
        dbBridge.sqlite.exec(`DELETE FROM seller_products; DELETE FROM store_products; DELETE FROM system_settings;`);
        for (const r of curSp as any[]) {
          dbBridge.sqlite
            .prepare(`INSERT INTO seller_products (id, seller_id, name, description, price_core, original_price_core, status, stock_quantity, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'APPROVED', 2, ?)`)
            .run(r.id, r.seller_id, r.name, r.description, r.price_core, r.original_price_core, r.updated_at);
        }
        for (const r of curSt as any[]) {
          dbBridge.sqlite
            .prepare(`INSERT INTO store_products (id, seller_id, title, description, current_price, original_price, stock_quantity, is_active, updated_at) VALUES (?, ?, ?, ?, ?, ?, 2, 1, ?)`)
            .run(r.id, r.seller_id, r.title, r.description, r.current_price, r.original_price, r.updated_at);
        }
        for (const s of curSettings as any[]) {
          dbBridge.sqlite.prepare(`INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)`).run(s.key, s.value, s.updated_at);
        }
      };

      const apiBridgeDb = createSqliteD1();
      apiBridgeDb.sqlite.exec(`
        CREATE TABLE sellers (
          id TEXT PRIMARY KEY, owner_member_id TEXT, name TEXT, slug TEXT, status TEXT,
          banner_preset TEXT, holiday_opt_in INTEGER DEFAULT 0, holiday_fx_enabled INTEGER DEFAULT 1,
          holiday_preset TEXT, deleted_at TEXT
        );
        CREATE TABLE seller_products (
          id TEXT PRIMARY KEY, seller_id TEXT NOT NULL, origin_product_id TEXT, origin_seller_id TEXT,
          game_slug TEXT DEFAULT 'general', game_name TEXT, industry_id TEXT, category_name TEXT,
          shop_category TEXT, sku TEXT, name TEXT NOT NULL, description TEXT,
          price_core REAL NOT NULL, original_price_core REAL, cover_url TEXT, images_json TEXT, specs_json TEXT,
          variants_json TEXT, product_type TEXT DEFAULT 'digital', fulfillment_mode TEXT DEFAULT 'AUTO_VAULT',
          buyer_note_prompt TEXT, is_featured INTEGER DEFAULT 0, weight_grams INTEGER, warehouse_address TEXT,
          warranty_type TEXT, warranty_hours INTEGER DEFAULT 24, delivery_type TEXT DEFAULT 'AUTO',
          billing_mode TEXT, billing_interval_hours INTEGER, billing_unit_price_core REAL,
          billing_deposit_core REAL, billing_grace_minutes INTEGER, is_affiliate INTEGER DEFAULT 0,
          stock_quantity INTEGER DEFAULT 2, is_paused INTEGER DEFAULT 0, status TEXT DEFAULT 'APPROVED',
          deleted_at TEXT, created_at TEXT, updated_at TEXT
        );
        CREATE TABLE store_products (
          id TEXT PRIMARY KEY, seller_id TEXT, title TEXT, description TEXT, current_price REAL, original_price REAL,
          cover_image_url TEXT, game_icon_url TEXT, stock_quantity INTEGER DEFAULT 2, is_active INTEGER DEFAULT 1, updated_at TEXT
        );
        CREATE TABLE products (
          id TEXT PRIMARY KEY, title TEXT, slug TEXT, is_active INTEGER DEFAULT 1
        );
        CREATE TABLE seller_codes (id TEXT PRIMARY KEY, product_id TEXT, status TEXT, deleted_at TEXT);
        CREATE TABLE seller_orders (id TEXT PRIMARY KEY, product_id TEXT, status TEXT);
        CREATE TABLE deleted_records_history (
          id TEXT PRIMARY KEY, record_type TEXT, record_id TEXT, record_slug TEXT, title TEXT, deleted_at TEXT, deleted_by TEXT, restored_at TEXT
        );
        CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT);
        INSERT INTO sellers (id, owner_member_id, name, slug, status, deleted_at)
        VALUES ('${K2_TARGET_SELLER_ID}', 'usr_anhlinh', 'anhlinh', 'anhlinh', 'ACTIVE', NULL);
      `);

      syncSnapshotToBridge(apiBridgeDb);
      const liveEpochFromCacheSvc = await getCatalogEpoch(apiBridgeDb as any);
      assert(liveEpochFromCacheSvc === epochAfterRetry[0].value, 'cache_service.ts getCatalogEpoch reads exact wcg_catalog_epoch_v1 written by K2 CLI');

      const syncLiteApplyResp = await getSyncLite({
        request: new Request('https://universal-mall-shop.pages.dev/api/sync-lite', {
          headers: { 'If-None-Match': '"wcg-sync-lite-epoch_v0"' },
        }),
        env: { DB: apiBridgeDb as any } as any,
      } as any);
      const syncLiteApplyEtag = syncLiteApplyResp.headers.get('ETag') || '';
      const syncLiteApplyJson: any = await syncLiteApplyResp.json();
      const hkhCatalogApply = (syncLiteApplyJson.storeProducts || []).find((p: any) => p.id === 'sprod_1795767222488_bfar8');
      assert(
        syncLiteApplyResp.status === 200 &&
          syncLiteApplyResp.headers.get('X-Catalog-Epoch') === epochAfterRetry[0].value &&
          hkhCatalogApply?.description === K2_DEFAULT_PROPOSALS[1].newDescription,
        'GET /api/sync-lite invalidates stale ETag and returns updated catalog description after --retry-cache'
      );

      const prodApiResp = await getProductDetail({
        request: new Request('https://universal-mall-shop.pages.dev/api/products/sprod_1795767222488_bfar8'),
        env: { DB: apiBridgeDb as any } as any,
        params: { id: 'sprod_1795767222488_bfar8' },
      } as any);
      const prodApiJson: any = await prodApiResp.json();
      assert(
        prodApiResp.status === 200 && prodApiJson.data?.description === K2_DEFAULT_PROPOSALS[1].newDescription,
        'GET /api/products/[id] returns updated description after apply'
      );

      // 6. Conditional --rollback via Wrangler CLI restores 'k' and 'a', bumps epoch again, and invalidates apply ETag on both catalog & detail!
      const rbOk = runNodeCli('scripts/update-real-products-descriptions.mjs', ['--rollback', persistFlag]);
      assert(rbOk.status === 0 && rbOk.stdout.includes('K2_MUTATION_EXIT=0'), 'CLI --rollback succeeded');
      const spRolledBack = runLocalD1Sql(tmpPersist, `SELECT id, description FROM seller_products ORDER BY id`);
      const epochAfterRb = runLocalD1Sql(tmpPersist, `SELECT value FROM system_settings WHERE key = '${K2_CATALOG_EPOCH_KEY}'`);
      assert(
        spRolledBack.some((r: any) => r.description === 'k') && spRolledBack.some((r: any) => r.description === 'a'),
        'CLI --rollback restored exact k and a'
      );
      assert(epochAfterRb[0]?.value !== epochAfterRetry[0]?.value, 'CLI --rollback bumped wcg_catalog_epoch_v1 again');

      syncSnapshotToBridge(apiBridgeDb);
      const syncLiteRbResp = await getSyncLite({
        request: new Request('https://universal-mall-shop.pages.dev/api/sync-lite', {
          headers: { 'If-None-Match': syncLiteApplyEtag },
        }),
        env: { DB: apiBridgeDb as any } as any,
      } as any);
      const syncLiteRbJson: any = await syncLiteRbResp.json();
      const hkhCatalogRb = (syncLiteRbJson.storeProducts || []).find((p: any) => p.id === 'sprod_1795767222488_bfar8');
      const prodDetailRbResp = await getProductDetail({
        request: new Request('https://universal-mall-shop.pages.dev/api/products/sprod_1795767222488_bfar8'),
        env: { DB: apiBridgeDb as any } as any,
        params: { id: 'sprod_1795767222488_bfar8' },
      } as any);
      const prodDetailRbJson: any = await prodDetailRbResp.json();
      assert(
        syncLiteRbResp.status === 200 &&
          syncLiteRbResp.headers.get('X-Catalog-Epoch') === epochAfterRb[0].value &&
          hkhCatalogRb?.description === 'a' &&
          prodDetailRbJson.data?.description === 'a',
        'Both cached catalog (/api/sync-lite with If-None-Match) and detail (/api/products/[id]) reflect rollback immediately'
      );
    } finally {
      fs.rmSync(tmpPersist, { recursive: true, force: true });
    }
  });

  // -------------------------------------------------------------------------
  // 6. M5 / A3 / A4 / A6 / A7 Static & Extractor Contracts
  // -------------------------------------------------------------------------
  await test('M5/A3/A4/A6/A7: Focus scoping, StoreView tab testids, Dashboard period labels, Mall-only K3 queries & greppable release_metrics JSON', () => {
    // M5 selectors
    assert(!getProductRestoreFocusSelectors('reviews', 'cancel').includes('[data-auth-trigger="desktop-buy"]'), 'M5 cancel never falls back to buy');
    assert(getProductRestoreFocusSelectors('reviews', 'success')[0] === '[data-auth-trigger="reviews-input"]', 'M5 success prioritizes reviews-input');
    const pdmSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/ProductDetailModal.tsx'), 'utf8');
    const prsSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/ProductReviewsSection.tsx'), 'utf8');
    assert(pdmSrc.includes('userMovedFocusRef') && pdmSrc.includes('isMatchingRestoreReq'), 'ProductDetailModal scopes by productId and guards manual focus move');
    assert(prsSrc.includes('AbortController') && prsSrc.includes('data-auth-trigger="reviews-retry"'), 'ProductReviewsSection aborts stale requests & renders retry trigger');

    // A6 StoreView testids & A7 Dashboard labels
    const storeSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/StoreView.tsx'), 'utf8');
    const chartSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/components/MultiLineAnalyticsChart.tsx'), 'utf8');
    const dashSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/modules/DashboardModule.tsx'), 'utf8');
    assert(storeSrc.includes('data-testid="store-category-tabs"') && storeSrc.includes('data-category-id={tab.id}'), 'StoreView exposes deterministic tab testids');
    const adminCoreEn = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/locales/packs/admin-core-en.json'), 'utf8'));
    const adminCoreVi = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/locales/packs/admin-core-vi.json'), 'utf8'));
    assert(
      chartSrc.includes("t('admShellExt.chartPeriodTotal', { days: timeRange })") &&
        String(adminCoreEn?.admShellExt?.chartPeriodTotal || '').includes('{days}') &&
        String(adminCoreVi?.admShellExt?.chartPeriodTotal || '').includes('{days}'),
      'MultiLineAnalyticsChart labels period total dynamically via 6-lang pack'
    );
    assert(
      dashSrc.includes("t('admShellExt.dashWalletTopupsOnly'") &&
        dashSrc.includes("t('admShellExt.dashWalletTopupsWithSepay'"),
      'DashboardModule clarifies cumulative all-time top-ups via 6-lang pack'
    );

    // A3 K3 forensics: 11 Mall queries, ZERO Scamer table queries!
    const k3Src = fs.readFileSync(path.join(REPO_ROOT, 'scripts/audit-k3-hkh-forensics.mjs'), 'utf8');
    for (const requiredTable of ['seller_vouchers', 'vouchers', 'digital_bundle_campaigns', 'digital_offer_links', 'sponsored_campaigns', 'escalating_price_resets']) {
      assert(k3Src.includes(requiredTable), `K3 script must inspect ${requiredTable}`);
    }
    assert(!/shop_identifier_links|scam_identifier_reports/i.test(k3Src), 'K3 script must NOT query any Scamer tables');

    // A4 extract-release-metrics.mjs --out writes greppable JSON
    const tmpOut = path.join(os.tmpdir(), `release-metrics-test-${Date.now()}.json`);
    try {
      const extRes = runNodeCli('scripts/extract-release-metrics.mjs', ['a199188', `--out=${tmpOut}`]);
      assert(extRes.status === 0 && fs.existsSync(tmpOut), 'extract-release-metrics --out created file');
      const rawJson = fs.readFileSync(tmpOut, 'utf8');
      assert(rawJson.includes('"leanMatchesDeployExact":'), 'written JSON contains literal leanMatchesDeployExact');
    } finally {
      fs.rmSync(tmpOut, { force: true });
    }
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
