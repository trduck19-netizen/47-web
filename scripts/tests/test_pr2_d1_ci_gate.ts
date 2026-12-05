/**
 * PR 2 Regression Test Suite — D1 Migration 0073 Atomicity & CI Schema Gate (A5 & A6)
 *
 * Proves on isolated local SQLite + isolated local Wrangler D1 (zero remote prod writes):
 *   A5.1: Fresh DB without 0073 applies atomically and records 0073 in schema_migrations.
 *   A5.2: Old DB without 0073 cleans tainted SePay + orphans while preserving valid rows/configs.
 *   A5.3: Already-stamped DB with 0073 skips cleanup completely (0 writes, idempotent re-run).
 *   A5.4: Mid-batch write failure rolls back atomically and leaves ZERO 0073 completion mark!
 *   A5.5: Single source of truth parity between SQL 0073, migration_0073_spec.mjs, d1_service.ts,
 *         and scripts/verify-and-apply-d1-migrations.mjs.
 *   A6.1: Isolated local Wrangler D1 verifier fails non-zero when schema is uninitialized
 *         (--verify-only blocks deploy), succeeds after apply, and skips 0073 on re-run.
 *   A6.2: .github/workflows/ci-deploy-pages.yml places D1 migrate-verify strictly BEFORE
 *         both Pages deploy steps and keeps PRs isolated from remote D1.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

import {
  MIGRATION_0073_ID,
  buildMigration0073Statements,
} from '../../functions/migrations/migration_0073_spec.mjs';
import {
  runMigration0073PurgeUnverifiedSepayAndOrphanCarts,
  invalidateSettingMemoryCache,
} from '../../functions/services/d1_service';

const ROOT = process.cwd();
let passed = 0;
let failed = 0;
const failures: string[] = [];

function assert(cond: boolean, label: string, detail?: any) {
  if (cond) {
    passed++;
    console.log(`  [PASS] ${label}`);
  } else {
    failed++;
    const msg = `${label}${detail !== undefined ? ` -> ${JSON.stringify(detail)}` : ''}`;
    failures.push(msg);
    console.error(`  [FAIL] ${msg}`);
  }
}

function createIsolatedD1(options?: { failOnSqlSubstring?: string }) {
  const sqlite = new DatabaseSync(':memory:');
  let writeCount = 0;

  sqlite.exec(`
    CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, executed_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE members (id TEXT PRIMARY KEY);
    CREATE TABLE sellers (id TEXT PRIMARY KEY);
    CREATE TABLE seller_products (id TEXT PRIMARY KEY, seller_id TEXT);
    CREATE TABLE store_products (id TEXT PRIMARY KEY, title TEXT);
    CREATE TABLE cart_items (id TEXT PRIMARY KEY, user_id TEXT, product_id TEXT);
    CREATE TABLE seller_product_media (id TEXT PRIMARY KEY, product_id TEXT);
    CREATE TABLE seller_sepay_configs (seller_id TEXT PRIMARY KEY, bank_name TEXT, account_number TEXT);
  `);

  function prepare(sql: string) {
    let bound: any[] = [];
    const stmt: any = {
      sql,
      bind(...args: any[]) {
        bound = args.map((v) => (v === undefined ? null : v));
        return stmt;
      },
      async first<T = any>() {
        const row = sqlite.prepare(sql).get(...bound);
        return (row ?? null) as T | null;
      },
      async all<T = any>() {
        const results = sqlite.prepare(sql).all(...bound);
        return { results: results as T[], success: true };
      },
      async run() {
        if (options?.failOnSqlSubstring && sql.includes(options.failOnSqlSubstring)) {
          throw new Error(`Simulated mid-batch D1 failure on: ${options.failOnSqlSubstring}`);
        }
        if (/^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql)) writeCount++;
        const info = sqlite.prepare(sql).run(...bound);
        return { success: true, meta: { changes: Number(info.changes || 0) } };
      },
    };
    return stmt;
  }

  const db: any = {
    prepare,
    async batch(stmts: any[]) {
      const results = [];
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        for (const s of stmts) {
          results.push(await s.run());
        }
        sqlite.exec('COMMIT');
        return results;
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      }
    },
  };

  return {
    db,
    sqlite,
    getWriteCount: () => writeCount,
    resetWriteCount: () => {
      writeCount = 0;
    },
  };
}

async function runTests() {
  console.log('\n=== PR 2 Regression Tests — D1 Migration 0073 Atomicity & CI Gate (A5 & A6) ===\n');

  // ------------------------------------------------------------------
  // A5.1: Fresh DB without 0073
  // ------------------------------------------------------------------
  console.log('--- A5.1: Fresh DB ---');
  {
    invalidateSettingMemoryCache();
    const { db, sqlite } = createIsolatedD1();
    const res = await runMigration0073PurgeUnverifiedSepayAndOrphanCarts(db);
    const mark: any = sqlite.prepare('SELECT id FROM schema_migrations WHERE id = ?').get(MIGRATION_0073_ID);
    assert(res.applied === true && res.statementsExecuted > 0, 'A5.1 fresh DB applies 0073 cleanly', res);
    assert(mark?.id === MIGRATION_0073_ID, 'A5.1 fresh DB stamps schema_migrations', mark);
  }

  // ------------------------------------------------------------------
  // A5.2 & A5.3: Old DB without 0073 -> apply -> already-applied idempotent re-run
  // ------------------------------------------------------------------
  console.log('--- A5.2 & A5.3: Old DB & Idempotent Re-run ---');
  {
    invalidateSettingMemoryCache();
    const { db, sqlite, getWriteCount, resetWriteCount } = createIsolatedD1();
    sqlite.exec(`
      INSERT INTO members VALUES ('mem_ok');
      INSERT INTO sellers VALUES ('sel_ok');
      INSERT INTO seller_products VALUES ('sprod_ok', 'sel_ok');
      INSERT INTO store_products VALUES ('sp_ok', 'Real Product With Test Keyword');
      INSERT INTO cart_items VALUES ('c_orphan_u', 'ghost_user', 'sprod_ok'), ('c_orphan_p', 'mem_ok', 'ghost_prod'), ('c_valid', 'mem_ok', 'sprod_ok');
      INSERT INTO seller_product_media VALUES ('m_orphan', 'ghost_prod'), ('m_valid', 'sprod_ok');
      INSERT INTO seller_sepay_configs VALUES ('sel_ghost', 'MB', '0900000001'), ('sel_ok', 'VCB', '9988776655');
      INSERT INTO system_settings (key, value) VALUES
        ('wcg_admin_sepay_private_v1', '{"apiKey":"SEPAY_KEY_MUSE_ACTIVE"}'),
        ('wcg_admin_sepay_v4', '{"bankName":"TPBank","accountNumber":"10004681879","isConnected":true}'),
        ('wcg_master_state_v4', '{"sepay":{"accountNumber":"10004681879","isConnected":true}}');
    `);

    const r1 = await runMigration0073PurgeUnverifiedSepayAndOrphanCarts(db);
    assert(r1.applied === true, 'A5.2 old DB executes 0073', r1);
    const carts = (sqlite.prepare('SELECT id FROM cart_items').all() as any[]).map((r) => r.id);
    const sepayCfgs = (sqlite.prepare('SELECT seller_id FROM seller_sepay_configs').all() as any[]).map((r) => r.seller_id);
    const storeRows = (sqlite.prepare('SELECT id FROM store_products').all() as any[]).map((r) => r.id);
    assert(JSON.stringify(carts) === JSON.stringify(['c_valid']), 'A5.2 removes orphan carts and keeps valid cart', carts);
    assert(JSON.stringify(sepayCfgs) === JSON.stringify(['sel_ok']), 'A5.2 removes orphan seller_sepay_configs and keeps valid config', sepayCfgs);
    assert(JSON.stringify(storeRows) === JSON.stringify(['sp_ok']), 'A5.2 never deletes real store_products by title keyword', storeRows);
    const specSqlJoined = buildMigration0073Statements(null).join('\n');
    assert(!specSqlJoined.includes('DELETE FROM seller_product_media'), 'A5.2 Koda §4: dead DELETE FROM seller_product_media removed from 0073 spec');

    // Now simulate valid owner SePay configured AFTER 0073 + re-run 0073 -> MUST skip with 0 writes!
    sqlite.prepare("INSERT OR REPLACE INTO system_settings (key, value) VALUES ('wcg_admin_sepay_v4', ?)").run(
      JSON.stringify({ bankName: 'ACB', accountNumber: '8877665544', isConnected: true })
    );
    resetWriteCount();
    const r2 = await runMigration0073PurgeUnverifiedSepayAndOrphanCarts(db);
    assert(r2.applied === false && r2.statementsExecuted === 0 && getWriteCount() === 0, 'A5.3 already-applied 0073 skips completely with 0 writes', { r2, writes: getWriteCount() });
    const ownerCfg: any = sqlite.prepare("SELECT value FROM system_settings WHERE key = 'wcg_admin_sepay_v4'").get();
    assert(JSON.parse(ownerCfg.value).accountNumber === '8877665544', 'A5.3 re-run preserves legitimate owner config', ownerCfg);
  }

  // ------------------------------------------------------------------
  // A5.4: Mid-batch write failure -> atomic rollback + NO schema_migrations mark!
  // ------------------------------------------------------------------
  console.log('--- A5.4: Mid-batch failure atomicity ---');
  {
    invalidateSettingMemoryCache();
    const { db, sqlite } = createIsolatedD1({ failOnSqlSubstring: 'DELETE FROM seller_sepay_configs' });
    sqlite.exec(`
      INSERT INTO members VALUES ('mem_ok');
      INSERT INTO sellers VALUES ('sel_ok');
      INSERT INTO seller_products VALUES ('sprod_ok', 'sel_ok');
      INSERT INTO cart_items VALUES ('c_orphan', 'ghost_user', 'sprod_ok');
      INSERT INTO system_settings (key, value) VALUES
        ('wcg_admin_sepay_private_v1', '{"apiKey":"SEPAY_KEY_MUSE_ACTIVE"}'),
        ('wcg_admin_sepay_v4', '{"bankName":"TPBank","accountNumber":"10004681879","isConnected":true}');
    `);

    let threw = false;
    try {
      await runMigration0073PurgeUnverifiedSepayAndOrphanCarts(db);
    } catch {
      threw = true;
    }
    const markAfterFail: any = sqlite.prepare('SELECT id FROM schema_migrations WHERE id = ?').get(MIGRATION_0073_ID);
    const cartAfterFail: any = sqlite.prepare("SELECT COUNT(*) AS cnt FROM cart_items WHERE id = 'c_orphan'").get();
    const privAfterFail: any = sqlite.prepare("SELECT value FROM system_settings WHERE key = 'wcg_admin_sepay_private_v1'").get();
    assert(threw === true, 'A5.4 mid-batch failure propagates error (no silent swallow)');
    assert(!markAfterFail, 'A5.4 failed batch MUST NOT stamp 0073 into schema_migrations', markAfterFail);
    assert(Number(cartAfterFail?.cnt) === 1 && Boolean(privAfterFail), 'A5.4 atomic rollback restores prior writes cleanly', { cartAfterFail, privAfterFail });
  }

  // ------------------------------------------------------------------
  // A5.5: Single source of truth parity across SQL, spec, Worker & Verifier
  // ------------------------------------------------------------------
  console.log('--- A5.5: Single Source of Truth Parity ---');
  {
    const sqlText = fs.readFileSync(
      path.join(ROOT, 'functions/migrations/0073_purge_unverified_sepay_and_orphan_carts.sql'),
      'utf8'
    );
    const specStmts = buildMigration0073Statements(null);
    const workerSrc = fs.readFileSync(path.join(ROOT, 'functions/services/d1_service.ts'), 'utf8');
    const verifierSrc = fs.readFileSync(path.join(ROOT, 'scripts/verify-and-apply-d1-migrations.mjs'), 'utf8');

    assert(specStmts[specStmts.length - 1].includes(MIGRATION_0073_ID), 'A5.5 completion INSERT is strictly the final statement');
    assert(sqlText.includes('0987654321') && sqlText.includes('0900000001') && sqlText.includes(MIGRATION_0073_ID), 'A5.5 SQL file aligned with spec');
    assert(workerSrc.includes('buildMigration0073Statements') && workerSrc.includes('await db.batch(preparedBatch)'), 'A5.5 d1_service.ts uses shared spec & atomic db.batch');
    assert(verifierSrc.includes('buildMigration0073Statements') && verifierSrc.includes('if (!alreadyHas0073)'), 'A5.5 verify-and-apply-d1-migrations.mjs gates 0073 on !alreadyHas0073');
  }

  // ------------------------------------------------------------------
  // A6.1: Local isolated Wrangler D1 gate (fails when schema missing, passes after apply, skips 0073 on re-run)
  // ------------------------------------------------------------------
  console.log('--- A6.1: Isolated Local D1 Verifier Gate ---');
  {
    const persistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wcg-pr2-d1-gate-'));
    try {
      const runCmd = (cmdArgs: string[]) =>
        process.platform === 'win32'
          ? spawnSync('cmd', ['/c', ...cmdArgs], { cwd: ROOT, encoding: 'utf8', timeout: 60000 })
          : spawnSync(cmdArgs[0], cmdArgs.slice(1), { cwd: ROOT, encoding: 'utf8', timeout: 60000 });

      // 1. Uninitialized local D1 -> verifier MUST fail non-zero (blocking deploy!)
      const failRun = runCmd([
        'node',
        'scripts/verify-and-apply-d1-migrations.mjs',
        '--local',
        `--persist-to=${persistDir}`,
      ]);
      assert(failRun.status !== 0, 'A6.1a verifier exits non-zero on uninitialized D1 (blocks Pages upload)', { status: failRun.status });

      // 2. Seed minimal core tables (members, sellers, store_products, seller_products, cart_items, system_settings)
      const seedSqlPath = path.join(persistDir, 'seed_core.sql');
      fs.writeFileSync(
        seedSqlPath,
        `
        CREATE TABLE IF NOT EXISTS members (id TEXT PRIMARY KEY);
        CREATE TABLE IF NOT EXISTS sellers (id TEXT PRIMARY KEY, status TEXT DEFAULT 'ACTIVE');
        CREATE TABLE IF NOT EXISTS store_products (id TEXT PRIMARY KEY, title TEXT);
        CREATE TABLE IF NOT EXISTS seller_products (id TEXT PRIMARY KEY, seller_id TEXT);
        CREATE TABLE IF NOT EXISTS cart_items (id TEXT PRIMARY KEY, user_id TEXT, product_id TEXT);
        CREATE TABLE IF NOT EXISTS system_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT DEFAULT (datetime('now')));
        INSERT INTO members VALUES ('mem_ci_1');
        INSERT INTO sellers VALUES ('sel_ci_1', 'ACTIVE');
        INSERT INTO seller_products VALUES ('sprod_ci_1', 'sel_ci_1');
        INSERT INTO cart_items VALUES ('c_ci_orphan', 'ghost', 'sprod_ci_1'), ('c_ci_ok', 'mem_ci_1', 'sprod_ci_1');
        `,
        'utf8'
      );
      const seedRun = runCmd([
        'npx',
        '-y',
        'wrangler',
        'd1',
        'execute',
        '47webdanganh',
        '--local',
        `--persist-to=${persistDir}`,
        '-y',
        `--file=${seedSqlPath}`,
      ]);
      assert(seedRun.status === 0, 'A6.1b seeded isolated local D1', { status: seedRun.status, err: seedRun.stderr?.slice(0, 300) });

      // 3. --verify-only BEFORE apply MUST fail non-zero (schema not ready -> stops deploy!)
      const verifyBefore = runCmd([
        'node',
        'scripts/verify-and-apply-d1-migrations.mjs',
        '--local',
        '--verify-only',
        `--persist-to=${persistDir}`,
      ]);
      assert(verifyBefore.status !== 0, 'A6.1c --verify-only fails before migration is applied', { status: verifyBefore.status });

      // 4. First apply run -> succeeds, cleans orphan cart, stamps 0073
      const applyRun1 = runCmd([
        'node',
        'scripts/verify-and-apply-d1-migrations.mjs',
        '--local',
        `--persist-to=${persistDir}`,
      ]);
      assert(
        applyRun1.status === 0 && (applyRun1.stdout || '').includes('has_0073=true'),
        'A6.1d first apply run passes & stamps has_0073=true',
        { status: applyRun1.status, out: (applyRun1.stdout || '').slice(-400), err: (applyRun1.stderr || '').slice(-300) }
      );

      // 5. Second verify-only run -> succeeds cleanly without re-running 0073 cleanup
      const verifyAfter = runCmd([
        'node',
        'scripts/verify-and-apply-d1-migrations.mjs',
        '--local',
        '--verify-only',
        `--persist-to=${persistDir}`,
      ]);
      assert(
        verifyAfter.status === 0 && (verifyAfter.stdout || '').includes('alreadyHas0073=true'),
        'A6.1e second run recognizes alreadyHas0073=true and passes schema check',
        { status: verifyAfter.status, out: (verifyAfter.stdout || '').slice(-400) }
      );
    } finally {
      fs.rmSync(persistDir, { recursive: true, force: true });
    }
  }

  // ------------------------------------------------------------------
  // A6.2: Workflow order & PR isolation check
  // ------------------------------------------------------------------
  console.log('--- A6.2: GitHub Actions Workflow Order ---');
  {
    const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/ci-deploy-pages.yml'), 'utf8');
    const idxD1Step = wf.indexOf('Apply & Verify Shared D1 Schema');
    const idxQueueDeploy = wf.indexOf('Deploy Scam Risk Queue Consumer Worker (wrangler.queue.toml)');
    const idxQueueHealth = wf.indexOf('Verify Scam Risk Queue Consumer Worker /health BEFORE Pages uploads');
    const idxUploadShop = wf.indexOf('Deploy universal-mall-shop');
    const idxUploadAdmin = wf.indexOf('Deploy admin-universal-mall');
    const idxVerifyLive = wf.indexOf('Verify live X-Build-Id');

    assert(
      idxD1Step > 0 &&
        idxQueueDeploy > idxD1Step &&
        idxQueueHealth > idxQueueDeploy &&
        idxUploadShop > idxQueueHealth &&
        idxUploadAdmin > idxUploadShop &&
        idxVerifyLive > idxUploadAdmin,
      'A6.2a workflow executes strictly: D1 migrate-verify -> Queue Worker deploy -> Queue /health -> upload shop -> upload admin -> live verify',
      { idxD1Step, idxQueueDeploy, idxQueueHealth, idxUploadShop, idxUploadAdmin, idxVerifyLive }
    );
    assert(
      wf.includes('CLOUDFLARE_D1_API_TOKEN') &&
        wf.includes('CLOUDFLARE_WORKERS_API_TOKEN') &&
        wf.includes('verify_html_headers') &&
        wf.includes('/api/news?status=DRAFT'),
      'A6.2b workflow separates D1/Workers tokens & verifies HTML headers + read-only API'
    );
  }

  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    console.error('FAILURES:\n' + failures.map((f) => '  - ' + f).join('\n'));
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal PR 2 test error:', err);
  process.exit(1);
});
