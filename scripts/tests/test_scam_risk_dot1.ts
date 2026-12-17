/**
 * Automated Unit & Integration Test Suite for Dot 1 (Post-audit v1.4 fixes):
 * - Migration 0069_scam_risk_v1 + 0070_scam_risk_dot2_prep SQL execution
 * - Normalizers (BANK_BIN:ACCOUNT, PHONE +84/0, FB tracking strip, TIKTOK, DOMAIN, EMAIL) + PEPPER_SALT Fail-Closed
 * - §5 v1.4 Scoring Formula (4 mandatory cases: 20 SAFE, 40 CAUTION multi-source, 60 CAUTION, 40 CAUTION dual-ID; cap 99)
 * - CSV allowlist hardening (NCSC / VNEID ONLY; ignores is_official column in CSV)
 * - Time decay 12m (50%) / 24m (0%)
 * - INTERNAL_BAN_LINK across is_active IN (0, 1) historical links
 * - Section 2 & Section 3: CLEARED lock (HTTP 409) when INTERNAL_BAN_LINK/fraud_ban active, 2-way Unsuspend cross-reassessment,
 *   no duplicate PENDING queue loop, synchronized risk_decision_logs, and clean harness (0 Migration 0044 errors)
 * - Rules 8/9/10/12 compliance
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  ALLOWED_SCAM_ID_TYPES,
  assessShopRisk,
  checkCronSyncEarlyExit,
  computeDecayMultiplier,
  DEFAULT_SCAM_RISK_CONFIG,
  ensureScamRiskTables,
  getScamRiskConfig,
  hashNormalizedIdentifier,
  importScamCsvBatch,
  isPepperSaltConfigured,
  linkShopIdentifier,
  lookupIdentifierRisk,
  markCronSyncIdle,
  markCronSyncRunning,
  normalizeScamIdentifier,
  OFFICIAL_SCAM_SOURCE_ALLOWLIST,
  reassessCrossLinkedShopsForSeller,
  requirePepperSalt,
  resetScamRiskSchemaCacheForTests,
  resolveReviewQueueItem,
  runShopRiskBackfillBatch,
  saveScamRiskConfig,
  ScamRiskConfigError,
  syncSellerPaymentIdentifiersAndAssess,
} from '../../functions/services/scam_risk_service';
import { hasScope } from '../../functions/services/mission_service';
import { onRequestPost as suspendSeller } from '../../functions/api/admin/sellers/[id]/suspend';
import { onRequestPost as unsuspendSeller } from '../../functions/api/admin/sellers/[id]/unsuspend';

function createSqliteD1Adapter(): { db: D1Database; raw: DatabaseSync } {
  const sqlite = new DatabaseSync(':memory:');

  // Base tables matching D1 production schema (including full seller_disputes columns so Migration 0044 never errors in harness)
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS members (
      id TEXT PRIMARY KEY,
      email TEXT,
      username TEXT,
      status TEXT DEFAULT 'ACTIVE'
    );
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      executed_at TEXT DEFAULT (datetime('now'))
    );
    -- Production-only historical repair is unrelated to this synthetic test.
    INSERT INTO schema_migrations (id) VALUES ('heal_and_restore_wallets_v6');
    CREATE TABLE IF NOT EXISTS _d1_migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS sellers (
      id TEXT PRIMARY KEY,
      owner_member_id TEXT NOT NULL,
      name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      contact_phone TEXT,
      bank_name TEXT,
      bank_account TEXT,
      bank_account_name TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING',
      request_info_note TEXT,
      reject_reason TEXT,
      fraud_banned INTEGER NOT NULL DEFAULT 0,
      deleted_at TEXT,
      created_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS seller_disputes (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL DEFAULT '',
      buyer_member_id TEXT NOT NULL DEFAULT '',
      seller_id TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      detail TEXT DEFAULT NULL,
      seller_response TEXT DEFAULT NULL,
      seller_replacement_code TEXT DEFAULT NULL,
      seller_responded_at TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN',
      resolution TEXT DEFAULT NULL,
      resolved_by TEXT DEFAULT NULL,
      resolution_note TEXT DEFAULT NULL,
      is_flagged_abusive INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id TEXT PRIMARY KEY,
      actor_name TEXT,
      actor_email TEXT,
      action TEXT,
      target_id TEXT,
      details_json TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);

  const mig0069 = fs.readFileSync(path.resolve(process.cwd(), 'functions/migrations/0069_scam_risk_v1.sql'), 'utf8');
  const mig0070 = fs.readFileSync(path.resolve(process.cwd(), 'functions/migrations/0070_scam_risk_dot2_prep.sql'), 'utf8');
  const mig0071 = fs.readFileSync(path.resolve(process.cwd(), 'functions/migrations/0071_scam_risk_dot2_appeals_and_sync.sql'), 'utf8');
  const mig0072 = fs.readFileSync(path.resolve(process.cwd(), 'functions/migrations/0072_seller_suspension_prior_status.sql'), 'utf8');
  sqlite.exec(mig0069);
  sqlite.exec(mig0070);
  sqlite.exec(mig0071);
  sqlite.exec(mig0072);

  const buildBound = (sql: string, args: any[]) => ({
    async first<T = any>(): Promise<T | null> {
      const stmt = sqlite.prepare(sql);
      const row = stmt.get(...args);
      return (row as T) ?? null;
    },
    async all<T = any>(): Promise<{ results: T[]; success: boolean; meta: any }> {
      const stmt = sqlite.prepare(sql);
      const rows = stmt.all(...args);
      return { results: (rows as T[]) || [], success: true, meta: { changes: 0 } };
    },
    async run(): Promise<{ success: boolean; meta: any }> {
      const stmt = sqlite.prepare(sql);
      const info = stmt.run(...args);
      return {
        success: true,
        meta: { changes: Number(info?.changes || 0), last_row_id: Number(info?.lastInsertRowid || 0) },
      };
    },
  });

  const db = {
    prepare(sql: string) {
      return {
        ...buildBound(sql, []),
        bind(...args: any[]) {
          return buildBound(sql, args);
        },
      };
    },
    async batch(statements: Array<ReturnType<typeof buildBound>>) {
      const results = [];
      sqlite.exec('BEGIN');
      try {
        for (const s of statements) {
          results.push(await s.run());
        }
        sqlite.exec('COMMIT');
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
      return results;
    },
    async exec(sql: string) {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
    async dump() {
      return new ArrayBuffer(0);
    },
  } as unknown as D1Database;

  return { db, raw: sqlite };
}

async function runTests() {
  resetScamRiskSchemaCacheForTests();
  const { db, raw } = createSqliteD1Adapter();
  const TEST_PEPPER = 'test_pepper_salt_value_64chars_synthetic_only_do_not_use_prod_123456';
  const ALT_PEPPER = 'alt_pepper_salt_value_different_secret_key_for_hash_comparison_9876';
  const env = { PEPPER_SALT: TEST_PEPPER };

  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed++;
    console.log(`✅ [PASS ${passed}] ${name}`);
  };

  await ensureScamRiskTables(db);

  await check('1. Migration 0070 schema + PEPPER_SALT fail-closed + non-blocking skip', async () => {
    const sirCols = raw.prepare('PRAGMA table_info(scam_identifier_reports)').all().map((r: any) => r.name);
    for (const col of ['first_seen_at', 'last_synced_at', 'last_sync_run_id', 'status', 'last_reported_at']) {
      assert.ok(sirCols.includes(col), `Missing ${col} on scam_identifier_reports`);
    }
    const sssCols = raw.prepare('PRAGMA table_info(scam_sync_state)').all().map((r: any) => r.name);
    assert.ok(sssCols.includes('current_run_id'));

    const raoCols = raw.prepare('PRAGMA table_info(risk_admin_overrides)').all().map((r: any) => ({ name: r.name, pk: r.pk }));
    const pkCols = raoCols.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
    assert.deepEqual(pkCols, ['shop_id', 'id_hash', 'source'], 'risk_admin_overrides PK must be (shop_id, id_hash, source)');

    assert.equal(isPepperSaltConfigured({}), false);
    assert.equal(isPepperSaltConfigured(env), true);
    assert.throws(() => requirePepperSalt({ PEPPER_SALT: 'too-short' }), ScamRiskConfigError);

    const skipped = await syncSellerPaymentIdentifiersAndAssess({
      db,
      env: {},
      sellerId: 'sel_none',
      bankName: 'VCB',
      bankAccount: '999000001',
      linkSource: 'SELLER_REGISTER',
    });
    assert.equal(skipped.ok, false);
    assert.equal(skipped.skipped_reason, 'PEPPER_SALT_NOT_CONFIGURED');
  });

  await check('2. bank_alias_map >= 300 aliases & normalizers + hash determinism', async () => {
    const cnt = await db.prepare('SELECT COUNT(*) as c FROM bank_alias_map').first<{ c: number }>();
    assert.ok(Number(cnt?.c || 0) >= 300);
    assert.deepEqual(ALLOWED_SCAM_ID_TYPES, ['BANK_ACCOUNT', 'PHONE', 'FACEBOOK', 'TIKTOK', 'DOMAIN', 'EMAIL', 'CRYPTO_WALLET']);

    const b1 = await normalizeScamIdentifier({ db, idType: 'BANK_ACCOUNT', rawValue: '999-000-111', bankName: 'VCB' });
    assert.ok(b1.ok && b1.normalizedValue === '970436:999000111');
    const bMissing = await normalizeScamIdentifier({ db, idType: 'BANK_ACCOUNT', rawValue: '999000111', bankName: '' });
    assert.ok(!bMissing.ok && bMissing.reason === 'MISSING_BANK');

    const p1 = await normalizeScamIdentifier({ db, idType: 'PHONE', rawValue: '+84 900 111 222' });
    const p2 = await normalizeScamIdentifier({ db, idType: 'PHONE', rawValue: '0900111222' });
    assert.ok(p1.ok && p2.ok && p1.normalizedValue === '900111222' && p2.normalizedValue === '900111222');

    const fb = await normalizeScamIdentifier({
      db,
      idType: 'FACEBOOK',
      rawValue: 'https://www.facebook.com/profile.php?id=1000123456789&mibextid=ZbWKwL&fbclid=ABC',
    });
    assert.ok(fb.ok && fb.normalizedValue === '1000123456789');

    const h1 = await hashNormalizedIdentifier('970436:999000111', TEST_PEPPER);
    const hAlt = await hashNormalizedIdentifier('970436:999000111', ALT_PEPPER);
    assert.equal(h1.length, 64);
    assert.notEqual(h1, hAlt);
  });

  await check('3. Mandatory §5 v1.4 Formula 4 Cases (20 SAFE, 40 CAUTION, 60 CAUTION, 40 CAUTION)', async () => {
    const nowIso = new Date().toISOString();
    // Prepare CSV covering all 4 §5 test cases (synthetic 999000* only!)
    const csv = [
      'id_type,raw_value,bank_name,source,report_count,last_reported_at',
      // Case 1: STK 999000101 has 2 reports from 1 single source => 20 (SAFE)
      `BANK_ACCOUNT,999000101,VCB,COMMUNITY_A,2,${nowIso}`,
      // Case 2: STK 999000102 has 2 reports total across 2 independent sources (1+1) => 20 + 20 = 40 (CAUTION)
      `BANK_ACCOUNT,999000102,VCB,COMMUNITY_A,1,${nowIso}`,
      `BANK_ACCOUNT,999000102,VCB,COMMUNITY_B,1,${nowIso}`,
      // Case 3: STK 999000103 has 3 reports total across 2 independent sources (2+1) => 40 + 20 = 60 (CAUTION)
      `BANK_ACCOUNT,999000103,Techcombank,COMMUNITY_A,2,${nowIso}`,
      `BANK_ACCOUNT,999000103,Techcombank,COMMUNITY_B,1,${nowIso}`,
      // Case 4: STK 999000104 (2 reports, 1 source => 20) + PHONE 0900000104 (1 report, 1 source => 20) => 40 (CAUTION)
      `BANK_ACCOUNT,999000104,MBBank,COMMUNITY_A,2,${nowIso}`,
      `PHONE,0900000104,,COMMUNITY_A,1,${nowIso}`,
    ].join('\n');

    await importScamCsvBatch({ db, env, csvText: csv, actorName: 'test_admin' });

    const ins = db.prepare(`
      INSERT INTO sellers (id, owner_member_id, name, slug, bank_name, bank_account, contact_phone, status, fraud_banned, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 0, ?, ?)
    `);
    await ins.bind('sel_case1', 'm1', 'TEST-Case1', 'test-case1', 'VCB', '999000101', '0900000011', nowIso, nowIso).run();
    await ins.bind('sel_case2', 'm2', 'TEST-Case2', 'test-case2', 'VCB', '999000102', '0900000012', nowIso, nowIso).run();
    await ins.bind('sel_case3', 'm3', 'TEST-Case3', 'test-case3', 'Techcombank', '999000103', '0900000013', nowIso, nowIso).run();
    await ins.bind('sel_case4', 'm4', 'TEST-Case4', 'test-case4', 'MBBank', '999000104', '0900000104', nowIso, nowIso).run();

    const r1 = await syncSellerPaymentIdentifiersAndAssess({ db, env, sellerId: 'sel_case1', bankName: 'VCB', bankAccount: '999000101', contactPhone: '0900000011', linkSource: 'TEST' });
    assert.equal(r1.assessment?.risk_score, 20, 'Case 1: STK x2 same source must equal 20');
    assert.equal(r1.assessment?.risk_tier, 'SAFE');

    const r2 = await syncSellerPaymentIdentifiersAndAssess({ db, env, sellerId: 'sel_case2', bankName: 'VCB', bankAccount: '999000102', contactPhone: '0900000012', linkSource: 'TEST' });
    assert.equal(r2.assessment?.risk_score, 40, 'Case 2: STK x2 across 2 independent sources (1+1) must equal 40');
    assert.equal(r2.assessment?.risk_tier, 'CAUTION');

    const r3 = await syncSellerPaymentIdentifiersAndAssess({ db, env, sellerId: 'sel_case3', bankName: 'Techcombank', bankAccount: '999000103', contactPhone: '0900000013', linkSource: 'TEST' });
    assert.equal(r3.assessment?.risk_score, 60, 'Case 3: STK x3 across 2 independent sources (2+1) must equal 60');
    assert.equal(r3.assessment?.risk_tier, 'CAUTION');

    const r4 = await syncSellerPaymentIdentifiersAndAssess({ db, env, sellerId: 'sel_case4', bankName: 'MBBank', bankAccount: '999000104', contactPhone: '0900000104', linkSource: 'TEST' });
    assert.equal(r4.assessment?.risk_score, 40, 'Case 4: STK x2 (20) + PHONE x1 (20) must equal 40');
    assert.equal(r4.assessment?.risk_tier, 'CAUTION');
  });

  await check('4. CSV Official Allowlist (NCSC/VNEID ONLY; ignores CSV is_official column) + Decay + Cap 99', async () => {
    assert.equal(OFFICIAL_SCAM_SOURCE_ALLOWLIST.has('NCSC'), true);
    assert.equal(OFFICIAL_SCAM_SOURCE_ALLOWLIST.has('VNEID'), true);
    assert.equal(OFFICIAL_SCAM_SOURCE_ALLOWLIST.has('OFFICIAL_SOURCE'), false);
    assert.equal(computeDecayMultiplier(3, DEFAULT_SCAM_RISK_CONFIG), 1);
    assert.equal(computeDecayMultiplier(12, DEFAULT_SCAM_RISK_CONFIG), 0.5);
    assert.equal(computeDecayMultiplier(24, DEFAULT_SCAM_RISK_CONFIG), 0);

    const nowIso = new Date().toISOString();
    // Maliciously include is_official=1 column for untrusted community sources + lowercase " ncsc " official source
    const csv = [
      'id_type,raw_value,bank_name,source,report_count,last_reported_at,is_official',
      `PHONE,0900777111,,OFFICIAL_SOURCE,2,${nowIso},1`,
      `PHONE,0900777222,,fake_source,3,${nowIso},1`,
      `PHONE,0900777333,, ncsc ,1,${nowIso},0`,
      `BANK_ACCOUNT,999000801,,COMMUNITY_A,1,${nowIso},0`, // skipped_missing_bank
    ].join('\n');

    const imp = await importScamCsvBatch({ db, env, csvText: csv });
    assert.equal(imp.imported, 3);
    assert.equal(imp.skipped_missing_bank, 1);

    const nonOff = raw.prepare("SELECT source, is_official, severity FROM scam_identifier_reports WHERE source IN ('OFFICIAL_SOURCE', 'FAKE_SOURCE')").all() as any[];
    assert.equal(nonOff.length, 2);
    for (const r of nonOff) {
      assert.equal(r.is_official, 0, `Untrusted source ${r.source} must NOT become is_official=1 even if CSV passed is_official=1`);
      assert.equal(r.severity, 'COMMUNITY');
    }
    const offRow = raw.prepare("SELECT source, is_official, severity FROM scam_identifier_reports WHERE source = 'NCSC'").get() as any;
    assert.equal(offRow.is_official, 1);
    assert.equal(offRow.severity, 'OFFICIAL');

    // Verify cap 99 without hard flag: 2 dirty active IDs (60 + 40 = 100) + 3 disputes (30) = 130 => capped 99 HIGH (NOT BLOCKED!)
    await db
      .prepare("INSERT INTO sellers (id, owner_member_id, name, slug, bank_name, bank_account, contact_phone, status, fraud_banned, created_at, updated_at) VALUES ('sel_cap99', 'mc', 'TEST-Cap99', 'test-cap99', 'Techcombank', '999000103', '0900777222', 'ACTIVE', 0, ?, ?)")
      .bind(nowIso, nowIso)
      .run();
    await db.prepare("INSERT INTO seller_disputes (id, order_id, buyer_member_id, seller_id, status) VALUES ('dc1', 'o1', 'b1', 'sel_cap99', 'OPEN')").run();
    await db.prepare("INSERT INTO seller_disputes (id, order_id, buyer_member_id, seller_id, status) VALUES ('dc2', 'o2', 'b2', 'sel_cap99', 'OPEN')").run();
    await db.prepare("INSERT INTO seller_disputes (id, order_id, buyer_member_id, seller_id, status) VALUES ('dc3', 'o3', 'b3', 'sel_cap99', 'OPEN')").run();

    const capRes = await syncSellerPaymentIdentifiersAndAssess({
      db,
      env,
      sellerId: 'sel_cap99',
      bankName: 'Techcombank',
      bankAccount: '999000103',
      contactPhone: '0900777222',
      linkSource: 'TEST',
    });
    assert.equal(capRes.assessment?.risk_score, 99, 'Score > 99 must cap at 99');
    assert.equal(capRes.assessment?.risk_tier, 'HIGH', 'Non-hard-flag score 99 must stay HIGH, not BLOCKED');
    assert.equal(capRes.assessment?.hard_block_reason, null);
  });

  await check('5. Section 2 & 3: INTERNAL_BAN_LINK + CLEARED HTTP 409 Lock + No Loop + 2-Way Unsuspend Cross-Reassess', async () => {
    const nowIso = new Date().toISOString();
    // Shop BanSrc historically used MBBank:999000666 then swapped to 999000667, then got fraud_banned=1
    await db
      .prepare("INSERT INTO sellers (id, owner_member_id, name, slug, bank_name, bank_account, status, fraud_banned, created_at, updated_at) VALUES ('sel_ban_src', 'mbs', 'TEST-BanSrc', 'test-bansrc', 'MBBank', '999000666', 'SUSPENDED', 1, ?, ?)")
      .bind(nowIso, nowIso)
      .run();
    await linkShopIdentifier({ db, pepperSalt: TEST_PEPPER, sellerId: 'sel_ban_src', idType: 'BANK_ACCOUNT', rawValue: '999000666', bankName: 'MBBank', linkSource: 'SELLER_REGISTER', nowIso });
    await db.prepare("UPDATE sellers SET bank_account = '999000667' WHERE id = 'sel_ban_src'").run();
    await linkShopIdentifier({ db, pepperSalt: TEST_PEPPER, sellerId: 'sel_ban_src', idType: 'BANK_ACCOUNT', rawValue: '999000667', bankName: 'MBBank', linkSource: 'SELLER_SEPAY', nowIso });

    // Clone shop registers using banned shop's OLD (is_active=0) STK 999000666!
    await db
      .prepare("INSERT INTO sellers (id, owner_member_id, name, slug, bank_name, bank_account, status, fraud_banned, created_at, updated_at) VALUES ('sel_clone', 'mcl', 'TEST-Clone', 'test-clone', 'MBBank', '999000666', 'ACTIVE', 0, ?, ?)")
      .bind(nowIso, nowIso)
      .run();
    const cloneAssess = await syncSellerPaymentIdentifiersAndAssess({ db, env, sellerId: 'sel_clone', bankName: 'MBBank', bankAccount: '999000666', linkSource: 'SELLER_REGISTER' });
    assert.equal(cloneAssess.assessment?.risk_tier, 'BLOCKED');
    assert.equal(cloneAssess.assessment?.hard_block_reason, 'INTERNAL_BAN_LINK');
    assert.equal(cloneAssess.assessment?.held_pending, true);

    const qClone = await db
      .prepare("SELECT id FROM risk_review_queue WHERE seller_id = 'sel_clone' AND status = 'PENDING' LIMIT 1")
      .first<{ id: string }>();
    assert.ok(qClone?.id);

    // 2(a): Attempting CLEARED while INTERNAL_BAN_LINK is active MUST reject with HTTP 409!
    let got409 = false;
    try {
      await resolveReviewQueueItem({ db, queueId: qClone!.id, action: 'CLEARED', note: 'Attempt bypass' });
    } catch (err: any) {
      got409 = err instanceof ScamRiskConfigError && err.httpStatus === 409 && err.code === 'CANNOT_CLEAR_INTERNAL_BAN_LINK';
    }
    assert.equal(got409, true, 'CLEARED while INTERNAL_BAN_LINK active MUST fail with HTTP 409');

    // Verify queue count didn't loop or duplicate
    const qCntBefore = await db.prepare("SELECT COUNT(*) as c FROM risk_review_queue WHERE seller_id = 'sel_clone' AND status = 'PENDING'").first<{ c: number }>();
    assert.equal(qCntBefore?.c, 1);

    // Re-running backfill must NOT create a second PENDING row
    await runShopRiskBackfillBatch({ db, env, limit: 50 });
    const qCntAfterBackfill = await db.prepare("SELECT COUNT(*) as c FROM risk_review_queue WHERE seller_id = 'sel_clone' AND status = 'PENDING'").first<{ c: number }>();
    assert.equal(qCntAfterBackfill?.c, 1);

    // 3: Simulate Unsuspend on sel_ban_src (status='TRIAL', fraud_banned=0) + cross-reassess!
    await db.prepare("UPDATE sellers SET status = 'TRIAL', fraud_banned = 0, updated_at = ? WHERE id = 'sel_ban_src'").bind(nowIso).run();
    const unbanCross = await reassessCrossLinkedShopsForSeller({ db, sellerId: 'sel_ban_src', computedBy: 'ADMIN_UNSUSPEND', actorName: 'qa_admin' });
    assert.equal(unbanCross.primary.risk_tier, 'SAFE');
    const cloneAfterUnban = unbanCross.cross_linked_results.find((r) => r.seller_id === 'sel_clone');
    assert.ok(cloneAfterUnban && cloneAfterUnban.risk_tier === 'SAFE' && cloneAfterUnban.hard_block_reason === null);

    // Queue on sel_clone was automatically cleared (0 PENDING) when exiting BLOCKED!
    const clonePendingLeft = await db.prepare("SELECT COUNT(*) as c FROM risk_review_queue WHERE seller_id = 'sel_clone' AND status = 'PENDING'").first<{ c: number }>();
    assert.equal(clonePendingLeft?.c, 0);

    // Lookup proves full is_active 0 & 1 link history still visible
    const lk = await lookupIdentifierRisk({ db, env, idType: 'BANK_ACCOUNT', rawValue: '999000666', bankName: 'MBBank' });
    assert.equal(lk.linked_shops.length, 2);
  });

  await check('6. Section 2(b)&(c): CLEARED on HIGH community shop updates log accurately + zero loop queue', async () => {
    const qHigh = await db
      .prepare("SELECT id FROM risk_review_queue WHERE seller_id = 'sel_cap99' AND status = 'PENDING' LIMIT 1")
      .first<{ id: string }>();
    assert.ok(qHigh?.id);

    // Clear HIGH community shop (sel_cap99 still has 3 internal disputes -> score drops from 99 to 30 CAUTION, NOT SAFE!)
    // Log MUST record CAUTION (30) matching actual UI tier/score, NOT hardcoded 'SAFE'!
    const resClear = await resolveReviewQueueItem({ db, queueId: qHigh!.id, action: 'CLEARED', note: 'Verified community FP', adminName: 'qa_admin' });
    assert.equal(resClear.assessment.risk_tier, 'CAUTION');
    assert.equal(resClear.assessment.risk_score, 30);

    const lastLog = raw
      .prepare("SELECT event_type, previous_tier, new_tier, previous_score, new_score FROM risk_decision_logs WHERE seller_id = 'sel_cap99' ORDER BY rowid DESC LIMIT 1")
      .get() as any;
    assert.equal(lastLog.event_type, 'ADMIN_CLEARED');
    assert.equal(lastLog.new_tier, 'CAUTION', 'Log new_tier MUST equal actual computed tier (CAUTION), never fake SAFE');
    assert.equal(lastLog.new_score, 30);

    // Re-running assess/backfill does NOT spawn duplicate PENDING queue rows
    await runShopRiskBackfillBatch({ db, env, limit: 50 });
    const pendingLoop = await db.prepare("SELECT COUNT(*) as c FROM risk_review_queue WHERE seller_id = 'sel_cap99' AND status = 'PENDING'").first<{ c: number }>();
    assert.equal(pendingLoop?.c, 0);
  });

  await check('7. Config v2 D1 migration safety, Cron IDLE guard & Rules 8/9/10/12 structural check', async () => {
    // Store legacy v1 config directly in DB -> getScamRiskConfig MUST ignore old 25/12 formula weights & return v2 20/40/20!
    raw
      .prepare("INSERT OR REPLACE INTO system_settings (key, value) VALUES ('wcg_scam_risk_config_v1', ?)")
      .run(JSON.stringify({ enabled: true, caution_threshold: 30, high_threshold: 70, community_base_weight: 25, community_per_report_weight: 12 }));
    const cfgRead = await getScamRiskConfig(db);
    assert.equal(cfgRead.community_tier_1_2_weight, 20);
    assert.equal(cfgRead.community_tier_3_plus_weight, 40);
    assert.equal(cfgRead.community_multi_source_bonus, 20);

    const saved = await saveScamRiskConfig(db, { community_tier_1_2_weight: 22, high_threshold: 72 }, 'qa_admin');
    assert.equal(saved.community_tier_1_2_weight, 22);
    assert.equal(saved.high_threshold, 72);

    const early = await checkCronSyncEarlyExit(db, 'BACKFILL_SHOPS');
    assert.equal(early.shouldSkip, true);
    await markCronSyncRunning(db, 'CRON_FEED', 'cur_1');
    assert.equal((await checkCronSyncEarlyExit(db, 'CRON_FEED')).shouldSkip, false);
    await markCronSyncIdle(db, 'CRON_FEED', 5);

    assert.equal(hasScope(['SCAM_RISK_MANAGE'], 'SCAM_RISK_MANAGE'), true);
    const apiKeysSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/admin/modules/ApiKeysModule.tsx'), 'utf8');
    assert.ok(apiKeysSrc.includes("'SCAM_RISK_MANAGE'"));
    const modSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/admin/modules/ScamRiskModule.tsx'), 'utf8');
    assert.ok(modSrc.includes('table-fixed w-full'));
    const sellerModSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/admin/modules/SellerModerationModule.tsx'), 'utf8');
    const suspendSlice = sellerModSrc.slice(
      sellerModSrc.indexOf('const handleToggleSuspendSeller'),
      sellerModSrc.indexOf('const fetchAiModData')
    );
    assert.ok(suspendSlice.length > 0 && !suspendSlice.includes('confirm('), 'handleToggleSuspendSeller/executeSuspendOrUnsuspend must NOT use native confirm()');
    assert.ok(suspendSlice.includes('/unsuspend'), 'executeSuspendOrUnsuspend must call /unsuspend when unsuspending');

    const viJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'src/locales/vi.json'), 'utf8'));
    const enJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'src/locales/en.json'), 'utf8'));
    assert.deepEqual(Object.keys(viJson.scamRisk || {}).sort(), Object.keys(enJson.scamRisk || {}).sort());
    assert.ok(Object.keys(viJson.sellerSuspension).length > 0);
    assert.deepEqual(Object.keys(viJson.sellerSuspension).sort(), Object.keys(enJson.sellerSuspension).sort());
  });

  await check('8. Moderation handlers restore ACTIVE/TRIAL and require explicit selection for unknown prior status', async () => {
    const localAdminCredential = crypto.randomUUID();
    const call = async (handler: typeof suspendSeller, sellerId: string, body: unknown) => {
      const response = await handler({
        env: { DB: db, ADMIN_API_KEY: localAdminCredential },
        params: { id: sellerId },
        request: new Request('https://moderation.example.test/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': localAdminCredential },
          body: JSON.stringify(body),
        }),
      } as Parameters<typeof suspendSeller>[0]);
      return { status: response.status, body: await response.json() as Record<string, unknown> };
    };
    const insertShop = raw.prepare(
      'INSERT INTO sellers (id, owner_member_id, name, slug, status, fraud_banned) VALUES (?, ?, ?, ?, ?, ?)'
    );
    const getShop = (id: string) => raw
      .prepare('SELECT status, suspended_from_status, fraud_banned FROM sellers WHERE id = ?').get(id);
    for (const startingStatus of ['ACTIVE', 'TRIAL'] as const) {
      const sellerId = `sample_moderation_${startingStatus.toLowerCase()}`;
      insertShop.run(sellerId, sellerId, sellerId, sellerId, startingStatus, 0);
      for (let repeated = 0; repeated < 2; repeated += 1) {
        const suspended = await call(suspendSeller, sellerId, { fraud_ban: false });
        assert.equal(suspended.status, 200, JSON.stringify(suspended.body));
        assert.deepEqual({ ...getShop(sellerId) }, {
          status: 'SUSPENDED', suspended_from_status: startingStatus, fraud_banned: 0,
        });
      }
      const restored = await call(unsuspendSeller, sellerId, {
        target_status: startingStatus === 'ACTIVE' ? 'TRIAL' : 'ACTIVE',
      });
      assert.equal(restored.status, 200, JSON.stringify(restored.body));
      assert.equal(restored.body.status, startingStatus, 'Recorded status takes precedence over default or request');
      assert.deepEqual({ ...getShop(sellerId) }, { status: startingStatus, suspended_from_status: null, fraud_banned: 0 });
      assert.equal((await call(unsuspendSeller, sellerId, {})).status, 409, 'A repeat must not re-open moderation');
    }
    const legacyId = 'sample_moderation_legacy';
    insertShop.run(legacyId, legacyId, legacyId, legacyId, 'SUSPENDED', 1);
    const undecided = await call(unsuspendSeller, legacyId, {});
    assert.equal(undecided.status, 409, JSON.stringify(undecided.body));
    assert.equal(undecided.body.code, 'SELLER_RESTORE_STATUS_REQUIRED');
    assert.deepEqual({ ...getShop(legacyId) }, { status: 'SUSPENDED', suspended_from_status: null, fraud_banned: 1 });
    const elected = await call(unsuspendSeller, legacyId, { target_status: 'TRIAL', clear_fraud_ban: true });
    assert.equal(elected.status, 200, JSON.stringify(elected.body));
    assert.deepEqual({ ...getShop(legacyId) }, { status: 'TRIAL', suspended_from_status: null, fraud_banned: 0 });

    const alternateId = 'sample_moderation_alternate';
    insertShop.run(alternateId, alternateId, alternateId, alternateId, 'ACTIVE', 0);
    assert.equal((await call(suspendSeller, alternateId, { fraud_ban: false })).status, 200);
    raw.prepare("UPDATE sellers SET status = 'PENDING' WHERE id = ?").run(alternateId);
    assert.deepEqual({ ...getShop(alternateId) }, { status: 'PENDING', suspended_from_status: null, fraud_banned: 0 });
  });

  console.log(`\n🎉 ALL ${passed}/${passed} SCAM RISK DOT 1 (v1.4 AUDIT FIXES) CHECKS PASSED!`);
}

runTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
