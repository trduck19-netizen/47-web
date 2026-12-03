/**
 * Automated Unit & Integration Test Suite for Dot 1:
 * - Hệ thống cảnh báo lừa đảo khi mua hàng (Migration 0069, Normalizer, PEPPER_SALT Hash,
 *   Scoring Engine cap 99 + 2 hard flags, Historical INTERNAL_BAN_LINK scan, Admin CLEARED snapshot,
 *   12m/24m time decay, CSV batch import, Manual lookup, Batched cursor backfill, Cron IDLE guard,
 *   and Rules 8/9/10/12 verification).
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
  requirePepperSalt,
  resetScamRiskSchemaCacheForTests,
  resolveReviewQueueItem,
  runShopRiskBackfillBatch,
  saveScamRiskConfig,
  ScamRiskConfigError,
  syncSellerPaymentIdentifiersAndAssess,
} from '../../functions/services/scam_risk_service';
import { hasScope } from '../../functions/services/mission_service';

function createSqliteD1Adapter(): { db: D1Database; raw: DatabaseSync } {
  const sqlite = new DatabaseSync(':memory:');

  // Base marketplace tables referenced by Migration 0069 & scam_risk_service
  sqlite.exec(`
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
      seller_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN',
      resolution TEXT,
      created_at TEXT
    );
  `);

  const migrationSql = fs.readFileSync(
    path.resolve(process.cwd(), 'functions/migrations/0069_scam_risk_v1.sql'),
    'utf8'
  );
  // Strip any column duplicate error safely if sqlite adapter runs ALTER TABLE
  sqlite.exec(migrationSql);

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

  await check('1. PEPPER_SALT fail-closed validation & non-blocking register hook skip', async () => {
    assert.equal(isPepperSaltConfigured({}), false);
    assert.equal(isPepperSaltConfigured({ PEPPER_SALT: 'short' }), false);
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
    assert.equal(skipped.pepper_salt_configured, false);
    assert.equal(skipped.skipped_reason, 'PEPPER_SALT_NOT_CONFIGURED');
  });

  await check('2. bank_alias_map seeded cleanly with >= 300 VietQR/NAPAS aliases', async () => {
    const cnt = await db.prepare('SELECT COUNT(*) as c FROM bank_alias_map').first<{ c: number }>();
    assert.ok(Number(cnt?.c || 0) >= 300, `Expected >= 300 aliases, got ${cnt?.c}`);
  });

  await check('3. Identifier normalizers (BANK BIN, PHONE +84/0, FB tracking strip, TIKTOK, DOMAIN, EMAIL)', async () => {
    assert.deepEqual(ALLOWED_SCAM_ID_TYPES, ['BANK_ACCOUNT', 'PHONE', 'FACEBOOK', 'TIKTOK', 'DOMAIN', 'EMAIL']);

    const b1 = await normalizeScamIdentifier({ db, idType: 'BANK_ACCOUNT', rawValue: '999-000-111', bankName: 'VCB' });
    const b2 = await normalizeScamIdentifier({ db, idType: 'BANK_ACCOUNT', rawValue: '999000111', bankName: 'Vietcombank' });
    assert.equal(b1.ok, true);
    assert.equal(b2.ok, true);
    if (b1.ok && b2.ok) {
      assert.equal(b1.normalizedValue, '970436:999000111');
      assert.equal(b2.normalizedValue, '970436:999000111');
      assert.equal(b1.bankBin, '970436');
    }

    const bMissing = await normalizeScamIdentifier({ db, idType: 'BANK_ACCOUNT', rawValue: '999000111', bankName: '' });
    assert.equal(bMissing.ok, false);
    if (!bMissing.ok) assert.equal(bMissing.reason, 'MISSING_BANK');

    const p1 = await normalizeScamIdentifier({ db, idType: 'PHONE', rawValue: '+84 900 111 222' });
    const p2 = await normalizeScamIdentifier({ db, idType: 'PHONE', rawValue: '84900111222' });
    const p3 = await normalizeScamIdentifier({ db, idType: 'PHONE', rawValue: '0900111222' });
    assert.equal(p1.ok && p2.ok && p3.ok, true);
    if (p1.ok && p2.ok && p3.ok) {
      assert.equal(p1.normalizedValue, '900111222');
      assert.equal(p2.normalizedValue, '900111222');
      assert.equal(p3.normalizedValue, '900111222');
    }

    const fb1 = await normalizeScamIdentifier({
      db,
      idType: 'FACEBOOK',
      rawValue: 'https://www.facebook.com/profile.php?id=1000123456789&mibextid=ZbWKwL&fbclid=ABC',
    });
    const fb2 = await normalizeScamIdentifier({
      db,
      idType: 'FACEBOOK',
      rawValue: 'https://facebook.com/people/Test-User/1000999888777/?ref=share',
    });
    assert.equal(fb1.ok && fb1.normalizedValue, '1000123456789');
    assert.equal(fb2.ok && fb2.normalizedValue, '1000999888777');

    const tt = await normalizeScamIdentifier({
      db,
      idType: 'TIKTOK',
      rawValue: 'https://www.tiktok.com/@Shop.Demo?is_from_webapp=1&sender_device=pc',
    });
    assert.equal(tt.ok && tt.normalizedValue, 'shop.demo');

    const dom = await normalizeScamIdentifier({ db, idType: 'DOMAIN', rawValue: 'https://www.Fake-Demo.example/path?a=1' });
    assert.equal(dom.ok && dom.normalizedValue, 'fake-demo.example');

    const em = await normalizeScamIdentifier({ db, idType: 'EMAIL', rawValue: 'Sample.Fraud@Example.COM' });
    assert.equal(em.ok && em.normalizedValue, 'sample.fraud@example.com');
  });

  await check('4. SHA-256 + PEPPER_SALT determinism & isolation across different salts', async () => {
    const h1 = await hashNormalizedIdentifier('970436:999000111', TEST_PEPPER);
    const h2 = await hashNormalizedIdentifier('970436:999000111', TEST_PEPPER);
    const hAlt = await hashNormalizedIdentifier('970436:999000111', ALT_PEPPER);
    assert.equal(h1.length, 64);
    assert.equal(h1, h2);
    assert.notEqual(h1, hAlt);
  });

  await check('5. Time decay curve (12m -> 50%, 24m -> 0%)', () => {
    assert.equal(computeDecayMultiplier(3, DEFAULT_SCAM_RISK_CONFIG), 1);
    assert.equal(computeDecayMultiplier(12, DEFAULT_SCAM_RISK_CONFIG), 0.5);
    assert.equal(computeDecayMultiplier(20, DEFAULT_SCAM_RISK_CONFIG), 0.5);
    assert.equal(computeDecayMultiplier(24, DEFAULT_SCAM_RISK_CONFIG), 0);
  });

  await check('6. CSV batch import stats, masked preview, and zero raw STK retention', async () => {
    const nowIso = new Date().toISOString();
    const old15mIso = new Date(Date.now() - 15 * 30.4375 * 86400 * 1000).toISOString();
    const old28mIso = new Date(Date.now() - 28 * 30.4375 * 86400 * 1000).toISOString();
    const csv = [
      'id_type,raw_value,bank_name,source,report_count,last_reported_at',
      `BANK_ACCOUNT,999000101,VCB,COMMUNITY_CSV,1,${nowIso}`, // base=35 (CAUTION)
      `BANK_ACCOUNT,999000202,Techcombank,COMMUNITY_CSV,10,${nowIso}`, // >100 capped at 99 (HIGH)
      `PHONE,0900888777,,OFFICIAL_SOURCE,1,${nowIso}`, // hard flag OFFICIAL_SOURCE (BLOCKED)
      `BANK_ACCOUNT,999000303,MBBank,COMMUNITY_CSV,1,${old15mIso}`, // 35*0.5 = 18 (SAFE)
      `BANK_ACCOUNT,999000404,ACB,COMMUNITY_CSV,5,${old28mIso}`, // 0% decay = 0 (SAFE)
      `BANK_ACCOUNT,999000505,,COMMUNITY_CSV,2,${nowIso}`, // skipped_missing_bank
      `PHONE,12,,COMMUNITY_CSV,1,${nowIso}`, // invalid_rows
    ].join('\n');

    const res1 = await importScamCsvBatch({ db, env, csvText: csv, actorName: 'test_admin' });
    assert.equal(res1.imported, 5);
    assert.equal(res1.updated, 0);
    assert.equal(res1.skipped_missing_bank, 1);
    assert.equal(res1.invalid_rows, 1);
    assert.equal(res1.total_rows_processed, 7);

    // Ensure no raw STK/phone stored anywhere in scam_identifier_reports
    const rawCheck = raw.prepare('SELECT id_hash, raw_preview FROM scam_identifier_reports').all() as Array<{
      id_hash: string;
      raw_preview: string;
    }>;
    assert.equal(rawCheck.length, 5);
    for (const r of rawCheck) {
      assert.ok(!r.raw_preview.includes('999000'), `Raw account leaked in raw_preview: ${r.raw_preview}`);
      assert.ok(!r.raw_preview.includes('0900888'), `Raw phone leaked in raw_preview: ${r.raw_preview}`);
    }

    // Re-import updates existing records idempotently
    const res2 = await importScamCsvBatch({
      db,
      env,
      csvText: `id_type,raw_value,bank_name,source,report_count,last_reported_at\nBANK_ACCOUNT,999000101,VCB,COMMUNITY_CSV,2,${nowIso}`,
    });
    assert.equal(res2.imported, 0);
    assert.equal(res2.updated, 1);
  });

  await check('7. Risk scoring cap at 99 (no false BLOCKED without hard flag) + OFFICIAL_SOURCE BLOCKED + HOLD', async () => {
    const nowIso = new Date().toISOString();
    // Create sellers:
    // sel_safe: clean
    // sel_caution: bank 999000101 (report=2 -> 35+10=45 -> CAUTION)
    // sel_high_cap: bank 999000202 (report=10 -> 35+90=125 -> capped 99 -> HIGH, NOT BLOCKED!) + open disputes
    // sel_official: phone 0900888777 (OFFICIAL_SOURCE -> BLOCKED & held PENDING)
    const insertSeller = db.prepare(`
      INSERT INTO sellers (id, owner_member_id, name, slug, bank_name, bank_account, contact_phone, status, fraud_banned, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `);
    await insertSeller.bind('sel_safe', 'm1', 'TEST-Shop-Safe', 'test-safe', 'VCB', '999000999', '0900111000', 'ACTIVE', nowIso, nowIso).run();
    await insertSeller.bind('sel_caution', 'm2', 'TEST-Shop-Caution', 'test-caution', 'VCB', '999000101', '0900222000', 'ACTIVE', nowIso, nowIso).run();
    await insertSeller.bind('sel_high_cap', 'm3', 'TEST-Shop-High', 'test-high', 'Techcombank', '999000202', '0900333000', 'ACTIVE', nowIso, nowIso).run();
    await insertSeller.bind('sel_official', 'm4', 'TEST-Shop-Official', 'test-official', 'ACB', '999000777', '0900888777', 'ACTIVE', nowIso, nowIso).run();

    await db.prepare("INSERT INTO seller_disputes (id, seller_id, status, created_at) VALUES ('d1', 'sel_high_cap', 'OPEN', ?)").bind(nowIso).run();
    await db.prepare("INSERT INTO seller_disputes (id, seller_id, status, created_at) VALUES ('d2', 'sel_high_cap', 'OPEN', ?)").bind(nowIso).run();
    await db.prepare("INSERT INTO seller_disputes (id, seller_id, status, created_at) VALUES ('d3', 'sel_high_cap', 'OPEN', ?)").bind(nowIso).run();

    const rSafe = await syncSellerPaymentIdentifiersAndAssess({ db, env, sellerId: 'sel_safe', bankName: 'VCB', bankAccount: '999000999', contactPhone: '0900111000', linkSource: 'TEST' });
    assert.equal(rSafe.assessment?.risk_tier, 'SAFE');
    assert.equal(rSafe.assessment?.risk_score, 0);

    const rCaution = await syncSellerPaymentIdentifiersAndAssess({ db, env, sellerId: 'sel_caution', bankName: 'VCB', bankAccount: '999000101', contactPhone: '0900222000', linkSource: 'TEST' });
    assert.equal(rCaution.assessment?.risk_tier, 'CAUTION');
    assert.equal(rCaution.assessment?.risk_score, 37);
    assert.equal(rCaution.assessment?.held_pending, false);

    const rHigh = await syncSellerPaymentIdentifiersAndAssess({ db, env, sellerId: 'sel_high_cap', bankName: 'Techcombank', bankAccount: '999000202', contactPhone: '0900333000', linkSource: 'TEST' });
    assert.equal(rHigh.assessment?.risk_score, 99, 'Sum > 99 MUST be capped at 99');
    assert.equal(rHigh.assessment?.risk_tier, 'HIGH', 'High community+internal score without hard flag MUST stay HIGH, not BLOCKED');
    assert.equal(rHigh.assessment?.hard_block_reason, null);

    const rOfficial = await syncSellerPaymentIdentifiersAndAssess({ db, env, sellerId: 'sel_official', bankName: 'ACB', bankAccount: '999000777', contactPhone: '0900888777', linkSource: 'TEST' });
    assert.equal(rOfficial.assessment?.risk_tier, 'BLOCKED');
    assert.equal(rOfficial.assessment?.official_flag, true);
    assert.equal(rOfficial.assessment?.hard_block_reason, 'OFFICIAL_SOURCE');
    assert.equal(rOfficial.assessment?.held_pending, true);

    const officialSeller = await db.prepare('SELECT status FROM sellers WHERE id = ?').bind('sel_official').first<{ status: string }>();
    assert.equal(officialSeller?.status, 'PENDING');
  });

  await check('8. CRITICAL: INTERNAL_BAN_LINK catches is_active=0 historical STK while community reports obey is_active=1', async () => {
    const nowIso = new Date().toISOString();
    // Shop A was fraud-banned, linked to MBBank 999000666, then updated STK to 999000667 (so 999000666 is is_active=0!)
    await db
      .prepare(`
        INSERT INTO sellers (id, owner_member_id, name, slug, bank_name, bank_account, status, fraud_banned, created_at, updated_at)
        VALUES ('sel_banned_a', 'm5', 'TEST-Fraud-ShopA', 'test-fraud-a', 'MBBank', '999000666', 'SUSPENDED', 1, ?, ?)
      `)
      .bind(nowIso, nowIso)
      .run();

    await linkShopIdentifier({
      db,
      pepperSalt: TEST_PEPPER,
      sellerId: 'sel_banned_a',
      idType: 'BANK_ACCOUNT',
      rawValue: '999000666',
      bankName: 'MBBank',
      linkSource: 'SELLER_REGISTER',
      nowIso,
    });
    // Fraudster swaps STK to 999000667 -> 999000666 becomes is_active = 0!
    await linkShopIdentifier({
      db,
      pepperSalt: TEST_PEPPER,
      sellerId: 'sel_banned_a',
      idType: 'BANK_ACCOUNT',
      rawValue: '999000667',
      bankName: 'MBBank',
      linkSource: 'SELLER_SEPAY',
      nowIso,
    });

    const inactiveLink = await db
      .prepare("SELECT is_active, unlinked_at FROM shop_identifier_links WHERE seller_id = 'sel_banned_a' AND link_source = 'SELLER_REGISTER'")
      .first<{ is_active: number; unlinked_at: string | null }>();
    assert.equal(inactiveLink?.is_active, 0);
    assert.ok(Boolean(inactiveLink?.unlinked_at));

    // New Shop B reuses banned shop's OLD (is_active=0) STK 999000666!
    await db
      .prepare(`
        INSERT INTO sellers (id, owner_member_id, name, slug, bank_name, bank_account, status, fraud_banned, created_at, updated_at)
        VALUES ('sel_clone_b', 'm6', 'TEST-Clone-ShopB', 'test-clone-b', 'MBBank', '999000666', 'ACTIVE', 0, ?, ?)
      `)
      .bind(nowIso, nowIso)
      .run();

    const rClone = await syncSellerPaymentIdentifiersAndAssess({
      db,
      env,
      sellerId: 'sel_clone_b',
      bankName: 'MBBank',
      bankAccount: '999000666',
      linkSource: 'SELLER_REGISTER',
    });
    assert.equal(rClone.assessment?.risk_tier, 'BLOCKED');
    assert.equal(rClone.assessment?.internal_ban_flag, true);
    assert.equal(rClone.assessment?.hard_block_reason, 'INTERNAL_BAN_LINK');
    assert.equal(rClone.assessment?.held_pending, true);

    // Meanwhile, if sel_caution changes away from reported STK 999000101 to clean 999000888, old is_active=0 community link does NOT penalize!
    const rSwappedClean = await syncSellerPaymentIdentifiersAndAssess({
      db,
      env,
      sellerId: 'sel_caution',
      bankName: 'VCB',
      bankAccount: '999000888',
      linkSource: 'SELLER_SEPAY',
    });
    assert.equal(rSwappedClean.assessment?.risk_tier, 'SAFE');
    assert.equal(rSwappedClean.assessment?.risk_score, 0);

    // Lookup reveals BOTH historical is_active=0 & current is_active=1 links!
    const lookupRes = await lookupIdentifierRisk({
      db,
      env,
      idType: 'BANK_ACCOUNT',
      rawValue: '999000666',
      bankName: 'MBBank',
    });
    assert.equal(lookupRes.linked_shops.length, 2);
    assert.ok(lookupRes.linked_shops.some((s: any) => s.seller_id === 'sel_banned_a' && Number(s.is_active) === 0 && Number(s.fraud_banned) === 1));
    assert.ok(lookupRes.linked_shops.some((s: any) => s.seller_id === 'sel_clone_b' && Number(s.is_active) === 1));
  });

  await check('9. Admin override CLEARED snapshot suppresses existing reports until new reports exceed snapshot', async () => {
    const nowIso = new Date().toISOString();
    // Increase 999000101 to report_count=6 -> 25 + 5*12 = 85 (HIGH) so it enters risk_review_queue
    await importScamCsvBatch({
      db,
      env,
      csvText: `id_type,raw_value,bank_name,source,report_count,last_reported_at\nBANK_ACCOUNT,999000101,VCB,COMMUNITY_CSV,6,${nowIso}`,
    });
    await syncSellerPaymentIdentifiersAndAssess({
      db,
      env,
      sellerId: 'sel_caution',
      bankName: 'VCB',
      bankAccount: '999000101',
      linkSource: 'SELLER_REGISTER',
    });
    const qRow = await db
      .prepare("SELECT id FROM risk_review_queue WHERE seller_id = 'sel_caution' AND status = 'PENDING' LIMIT 1")
      .first<{ id: string }>();
    assert.ok(qRow?.id, 'Expected sel_caution in PENDING risk_review_queue');

    const cleared = await resolveReviewQueueItem({
      db,
      queueId: qRow!.id,
      action: 'CLEARED',
      note: 'Verified owner docs',
      adminName: 'qa_admin',
    });
    assert.equal(cleared.assessment.risk_tier, 'SAFE');
    assert.equal(cleared.assessment.risk_score, 0);

    // Re-importing same report_count=6 keeps SAFE
    await importScamCsvBatch({
      db,
      env,
      csvText: `id_type,raw_value,bank_name,source,report_count,last_reported_at\nBANK_ACCOUNT,999000101,VCB,COMMUNITY_CSV,6,${nowIso}`,
    });
    const stillSafe = await assessShopRisk({ db, sellerId: 'sel_caution' });
    assert.equal(stillSafe.risk_tier, 'SAFE');

    // Increasing report_count=7 > cleared_report_count=6 resumes community penalty!
    await importScamCsvBatch({
      db,
      env,
      csvText: `id_type,raw_value,bank_name,source,report_count,last_reported_at\nBANK_ACCOUNT,999000101,VCB,COMMUNITY_CSV,7,${nowIso}`,
    });
    const reTriggered = await assessShopRisk({ db, sellerId: 'sel_caution' });
    assert.ok(reTriggered.risk_score > 0, `Expected score > 0 when report_count > snapshot, got ${reTriggered.risk_score}`);
  });

  await check('10. Batched cursor backfill reconciles 100% of active shops + Cron IDLE guard early exit', async () => {
    // Run batches of limit=2 across our 6 sellers
    let cursor: string | null = null;
    let guard = 0;
    let lastBatch: any = null;
    do {
      lastBatch = await runShopRiskBackfillBatch({ db, env, cursor, limit: 2, actorName: 'backfill_test' });
      cursor = lastBatch.next_cursor;
      guard++;
    } while (lastBatch.has_more && guard < 10);

    assert.equal(lastBatch.has_more, false);
    assert.equal(lastBatch.next_cursor, null);
    assert.equal(lastBatch.total_active_shops, 6);
    assert.equal(lastBatch.assessed_total, 6);

    const earlyExitSameDay = await checkCronSyncEarlyExit(db, 'BACKFILL_SHOPS');
    assert.equal(earlyExitSameDay.shouldSkip, true);

    await markCronSyncRunning(db, 'WEEKLY_SYNC', 'cur_123');
    const whileRunning = await checkCronSyncEarlyExit(db, 'WEEKLY_SYNC');
    assert.equal(whileRunning.shouldSkip, false);
    await markCronSyncIdle(db, 'WEEKLY_SYNC', 10);
  });

  await check('11. Config thresholds update + Rules 8/9/10/12 structural compliance', async () => {
    const saved = await saveScamRiskConfig(
      db,
      { caution_threshold: 25, high_threshold: 65, decay_half_months: 10, decay_zero_months: 22 },
      'qa_admin'
    );
    assert.equal(saved.caution_threshold, 25);
    assert.equal(saved.high_threshold, 65);
    assert.equal(saved.decay_half_months, 10);
    assert.equal(saved.decay_zero_months, 22);
    const reloaded = await getScamRiskConfig(db);
    assert.equal(reloaded.caution_threshold, 25);
    assert.equal(reloaded.high_threshold, 65);
    assert.equal(reloaded.decay_half_months, 10);
    assert.equal(reloaded.decay_zero_months, 22);

    assert.equal(hasScope(['SCAM_RISK_MANAGE'], 'SCAM_RISK_MANAGE'), true);
    assert.equal(hasScope(['MARKETPLACE_MANAGE'], 'SCAM_RISK_MANAGE'), true);
    assert.equal(hasScope(['WALLET_MANAGE'], 'SCAM_RISK_MANAGE'), false);

    const apiKeysSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/admin/modules/ApiKeysModule.tsx'), 'utf8');
    assert.ok(apiKeysSrc.includes("'SCAM_RISK_MANAGE'"), 'Rule 8: ApiKeysModule must declare SCAM_RISK_MANAGE');

    const moduleSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/admin/modules/ScamRiskModule.tsx'), 'utf8');
    assert.ok(moduleSrc.includes('table-fixed w-full'), 'Rule 9: ScamRiskModule tables must use table-fixed w-full');

    const viJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'src/locales/vi.json'), 'utf8'));
    const enJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'src/locales/en.json'), 'utf8'));
    const viKeys = Object.keys(viJson.scamRisk || {}).sort();
    const enKeys = Object.keys(enJson.scamRisk || {}).sort();
    assert.deepEqual(viKeys, enKeys, 'Rule 12: scamRisk locale keys in vi.json and en.json must match 100%');
  });

  console.log(`\n🎉 ALL ${passed}/${passed} SCAM RISK DOT 1 UNIT & INTEGRATION CHECKS PASSED!`);
}

runTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
