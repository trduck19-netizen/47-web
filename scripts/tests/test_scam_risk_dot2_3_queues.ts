/**
 * Automated Unit & Integration Test Suite for Waves 2–3:
 * - Sanitized PublicShopRiskSummary (Zero raw PII / id_hash / masked_value / evidence_url leak)
 * - Checkout Risk Gate: BLOCKED (403 SCAM_RISK_BLOCKED), HIGH (400 RISK_ACKNOWLEDGEMENT_REQUIRED -> 200), CAUTION
 * - Atomic order_risk_acknowledgements insertion + hashed client IP (never raw IP)
 * - Cloudflare Queues Producer (`enqueueScamRiskJob`), Consumer (`processScamRiskQueueBatch`), and Scheduled Cron (`runScheduledScamSync` + IDLE early exit)
 * - Worker entrypoint (`workers/scam-sync-worker.ts`) queue + scheduled + health check
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  addBusinessDaysIso,
  buildOrderRiskAckStatements,
  computeClientIpHash,
  enforceBuyerCheckoutRiskGate,
  enqueueScamRiskJob,
  getPublicShopRiskSummaries,
  getSellerRiskPortalSummary,
  hashNormalizedIdentifier,
  importScamCsvBatch,
  normalizeScamIdentifier,
  processScamRiskQueueBatch,
  refreshSellerRiskWithCooldown,
  resetScamRiskSchemaCacheForTests,
  resolveReviewQueueItem,
  runScheduledScamSync,
  runShopRiskBackfillBatch,
  ScamRiskConfigError,
  submitSellerRiskAppeal,
  syncSellerPaymentIdentifiersAndAssess,
  type ScamSyncQueueMessage,
} from '../../functions/services/scam_risk_service';
import {
  checkProductTextAgainstScamReports,
  extractPaymentIdentifiersFromText,
} from '../../functions/services/gemini_ai_service';
import scamSyncWorker from '../../workers/scam-sync-worker';

const TEST_PEPPER = 'synthetic_unit_test_pepper_salt_not_a_real_secret_32ch';

function createSqliteD1Adapter(): { db: D1Database; raw: DatabaseSync } {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS members (
      id TEXT PRIMARY KEY,
      email TEXT,
      username TEXT,
      status TEXT DEFAULT 'ACTIVE'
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
  sqlite.exec(mig0069);
  sqlite.exec(mig0070);
  sqlite.exec(mig0071);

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
  const envBase = { DB: db, PEPPER_SALT: TEST_PEPPER };

  // Seed 4 test shops: SAFE, CAUTION (60), HIGH (80), BLOCKED (official NCSC)
  const nowIso = new Date().toISOString();
  raw.exec(`
    INSERT INTO sellers (id, owner_member_id, name, slug, bank_name, bank_account, contact_phone, status, fraud_banned, created_at, updated_at) VALUES
      ('seller_safe', 'm_safe', 'Safe Test Shop', 'safe-test-shop', 'VCB', '9900001001', '0900001001', 'ACTIVE', 0, '${nowIso}', '${nowIso}'),
      ('seller_caution', 'm_caution', 'Caution Test Shop', 'caution-test-shop', 'VCB', '9900002002', '0900002002', 'ACTIVE', 0, '${nowIso}', '${nowIso}'),
      ('seller_high', 'm_high', 'High Risk Test Shop', 'high-test-shop', 'TCB', '9900003003', '0900003003', 'ACTIVE', 0, '${nowIso}', '${nowIso}'),
      ('seller_blocked', 'm_blocked', 'Blocked Test Shop', 'blocked-test-shop', 'MB', '9900004004', '0900004004', 'ACTIVE', 0, '${nowIso}', '${nowIso}');
  `);

  // Import CSV with CAUTION (3 reports + 2 sources = 60), HIGH (dual IDs 40+40=80), and BLOCKED (NCSC)
  const csv = [
    'id_type,raw_value,bank_name,source,report_count,last_reported_at',
    `BANK_ACCOUNT,9900002002,VCB,COMMUNITY_A,2,${nowIso}`,
    `BANK_ACCOUNT,9900002002,VCB,COMMUNITY_B,3,${nowIso}`,
    `BANK_ACCOUNT,9900003003,TCB,COMMUNITY_A,3,${nowIso}`,
    `PHONE,0900003003,,COMMUNITY_A,3,${nowIso}`,
    `BANK_ACCOUNT,9900004004,MB,NCSC,1,${nowIso}`,
  ].join('\n');

  const csvSummary = await importScamCsvBatch({
    db,
    env: envBase,
    csvText: csv,
    actorName: 'UnitTest',
  });
  assert.equal(csvSummary.imported, 5, 'Should import 5 synthetic report rows');

  // Sync each seller using Queue Producer + Consumer!
  const sentMessages: ScamSyncQueueMessage[] = [];
  const mockQueue = {
    async send(body: ScamSyncQueueMessage) {
      sentMessages.push(body);
    },
    async sendBatch(items: Iterable<{ body: ScamSyncQueueMessage }>) {
      for (const it of items) sentMessages.push(it.body);
    },
  } as unknown as Queue<ScamSyncQueueMessage>;

  const envWithQueue = { ...envBase, SCAM_SYNC_QUEUE: mockQueue };

  // Test seller sync + Queue dispatch
  for (const row of [
    { id: 'seller_safe', bank: 'VCB', acct: '9900001001', phone: '0900001001' },
    { id: 'seller_caution', bank: 'VCB', acct: '9900002002', phone: '0900002002' },
    { id: 'seller_high', bank: 'TCB', acct: '9900003003', phone: '0900003003' },
    { id: 'seller_blocked', bank: 'MB', acct: '9900004004', phone: '0900004004' },
  ]) {
    await syncSellerPaymentIdentifiersAndAssess({
      db,
      env: envWithQueue,
      sellerId: row.id,
      bankName: row.bank,
      bankAccount: row.acct,
      contactPhone: row.phone,
      linkSource: 'SELLER_PROFILE',
    });
    const qRes = await enqueueScamRiskJob(envWithQueue, {
      type: 'REASSESS_SELLER',
      sellerId: row.id,
      includeCrossLinked: true,
    });
    assert.equal(qRes.queued, true);
  }
  assert.equal(sentMessages.length, 4, 'Queue producer should enqueue 4 messages');

  // Process messages through real worker queue() handler
  const ackedIds: string[] = [];
  const retriedIds: string[] = [];
  await scamSyncWorker.queue(
    {
      queue: 'scam-risk-sync-queue',
      messages: sentMessages.map((body, idx) => ({
        id: `msg_${idx}`,
        timestamp: new Date(),
        attempts: 1,
        body,
        ack: () => ackedIds.push(`msg_${idx}`),
        retry: () => retriedIds.push(`msg_${idx}`),
      })),
      ackAll: () => {},
      retryAll: () => {},
    } as any,
    envWithQueue
  );
  assert.equal(ackedIds.length, 4, 'All 4 queue messages should be acked');
  assert.equal(retriedIds.length, 0);

  // 1. Verify sanitized buyer summary has ZERO raw PII / id_hash / evidence_url
  const summaries = await getPublicShopRiskSummaries(db, [
    'seller_safe',
    'seller_caution',
    'seller_high',
    'seller_blocked',
  ]);
  const serialized = JSON.stringify(summaries);
  assert(!serialized.includes('990000'), 'Sanitized summary must NEVER leak raw bank account numbers');
  assert(!serialized.includes('090000'), 'Sanitized summary must NEVER leak raw phones');
  assert(!serialized.includes('8490000'), 'Sanitized summary must NEVER leak normalized phones');
  assert(!serialized.includes('id_hash'), 'Sanitized summary must NEVER expose id_hash');
  assert(!serialized.includes('masked_value'), 'Sanitized summary must NEVER expose masked_value');

  assert.equal(summaries.seller_safe.risk_tier, 'SAFE');
  assert.equal(summaries.seller_caution.risk_tier, 'CAUTION');
  assert.equal(summaries.seller_caution.risk_score, 60);
  assert.equal(summaries.seller_high.risk_tier, 'HIGH');
  assert.equal(summaries.seller_high.risk_score, 80);
  assert.equal(summaries.seller_blocked.risk_tier, 'BLOCKED');
  assert.equal(summaries.seller_blocked.risk_score, 100, 'BLOCKED shop summary must report risk_score 100');
  assert.equal(summaries.seller_blocked.hard_blocked, true);

  // 2. Enforce Buyer Checkout Gate: BLOCKED (403 even with ack!), HIGH (400 -> 200), CAUTION (200)
  const blockedRes = await enforceBuyerCheckoutRiskGate({
    db,
    sellerIds: ['seller_safe', 'seller_blocked'],
    acknowledgeHighRisk: true,
    acknowledgedSellerIds: ['seller_blocked'],
  });
  assert.equal(blockedRes.allowed, false);
  assert.equal(blockedRes.httpStatus, 403);
  assert.equal(blockedRes.code, 'SCAM_RISK_BLOCKED');

  const highBlockedWithoutAck = await enforceBuyerCheckoutRiskGate({
    db,
    sellerIds: ['seller_high'],
  });
  assert.equal(highBlockedWithoutAck.allowed, false);
  assert.equal(highBlockedWithoutAck.httpStatus, 400);
  assert.equal(highBlockedWithoutAck.code, 'RISK_ACKNOWLEDGEMENT_REQUIRED');

  const highAllowedWithAck = await enforceBuyerCheckoutRiskGate({
    db,
    sellerIds: ['seller_caution', 'seller_high'],
    acknowledgedSellerIds: ['seller_high'],
  });
  assert.equal(highAllowedWithAck.allowed, true);

  // 3. Atomic order_risk_acknowledgements + SHA-256 IP hash
  const req = new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi', {
    headers: { 'CF-Connecting-IP': '203.0.113.42' },
  });
  const ipHash = await computeClientIpHash(req, envBase);
  assert.ok(ipHash && ipHash.length === 64 && !ipHash.includes('203.0.113.42'), 'IP must be SHA-256 hashed');

  const ackStmts = buildOrderRiskAckStatements({
    db,
    buyerMemberId: 'buyer_1',
    orders: [
      { orderId: 'ord_caution_1', parentOrderId: 'pord_1', sellerId: 'seller_caution' },
      { orderId: 'ord_high_1', parentOrderId: 'pord_1', sellerId: 'seller_high' },
    ],
    risksBySeller: highAllowedWithAck.risksBySeller,
    ipHash,
    nowIso,
  });
  assert.equal(ackStmts.length, 2, 'Should emit 1 HIGH acknowledgement statement + 1 CAUTION_BANNER_SHOWN log statement');
  await db.batch(ackStmts);

  const oraCount = raw.prepare('SELECT COUNT(*) as c FROM order_risk_acknowledgements').get() as any;
  assert.equal(oraCount.c, 1, 'order_risk_acknowledgements MUST record HIGH risk only (1 row)');
  const cautionLogs = raw
    .prepare("SELECT COUNT(*) as c FROM risk_decision_logs WHERE event_type = 'CAUTION_BANNER_SHOWN' AND seller_id = 'seller_caution'")
    .get() as any;
  assert.equal(cautionLogs.c, 1, 'CAUTION checkout must record CAUTION_BANNER_SHOWN in risk_decision_logs');

  // 4. Test Deterministic RECOMPUTE_AFTER_CSV via affectedHashes + Cron early exit IDLE guard
  const affectedPhoneHash = await hashNormalizedIdentifier('900003003', TEST_PEPPER);
  const batchAcked: string[] = [];
  const batchResult = await processScamRiskQueueBatch(
    {
      messages: [
        {
          id: 'qbatch_1',
          timestamp: new Date(),
          attempts: 1,
          body: {
            type: 'RECOMPUTE_AFTER_CSV',
            sourceKey: 'CSV_IMPORT_SYNC',
            affectedHashes: [affectedPhoneHash],
            syncRunId: 'qrun_test_1',
            runId: 'qrun_test_1',
            depth: 0,
          },
          ack: () => batchAcked.push('qbatch_1'),
          retry: () => {},
        },
      ],
    },
    envBase
  );
  assert.equal(batchResult.processed, 1, 'Deterministic RECOMPUTE_AFTER_CSV must only recompute the 1 affected shop');
  assert.equal(batchAcked.length, 1);
  const queueStateRow = raw
    .prepare("SELECT status, current_run_id, items_processed FROM scam_sync_state WHERE source_key = 'CSV_IMPORT_SYNC'")
    .get() as any;
  assert.equal(queueStateRow.status, 'IDLE');
  assert.equal(queueStateRow.current_run_id, null);

  // 5. Layer 1 AI Text Extraction & Scam Match
  const extracted = extractPaymentIdentifiersFromText(
    'Ban tai khoan VIP, chuyen khoan TCB 9900003003 hoac lien he 0900 003 003 de mua ngay'
  );
  assert.ok(extracted.phones.includes('0900003003'));
  assert.ok(extracted.bankAccounts.some((b) => b.accountNumber === '9900003003' && b.bankHint === 'Techcombank'));
  const aiTextCheck = await checkProductTextAgainstScamReports({
    db,
    env: envBase,
    productId: 'prod_scam_test',
    sellerId: 'seller_safe',
    name: 'Goi Nap Gia Re',
    description: 'Lien he Zalo 0900003003 hoac STK TCB 9900003003',
  });
  assert.equal(aiTextCheck.matched, true, 'Layer 1 AI moderation MUST reject listing containing scammer phone/bank');
  assert.ok(aiTextCheck.flags.some((f) => f.startsWith('SCAM_IDENTIFIER_MATCH_')));

  // C-A2 Regression: 11-digit VN phone (09012041235), attached Vietnamese phone label, +84 with separators, and buyerNotePrompt
  const elevenDigitCsv = [
    'id_type,raw_value,bank_name,source,report_count,last_reported_at',
    `PHONE,09012041235,,COMMUNITY_A,2,${nowIso}`,
  ].join('\n');
  const elevenImport = await importScamCsvBatch({
    db,
    env: envBase,
    csvText: elevenDigitCsv,
    actorName: 'UnitTestCA2',
  });
  assert.equal(elevenImport.imported, 1, '11-digit VN phone must normalize & import cleanly');

  const extracted11 = extractPaymentIdentifiersFromText('Li\u00ean h\u1ec7 ngay S\u0110T:09012041235 ho\u1eb7c (+84) 901.204.1235');
  assert.ok(
    extracted11.phones.includes('09012041235'),
    `extractPaymentIdentifiersFromText must extract 11-digit attached phone (got: ${JSON.stringify(extracted11.phones)})`
  );
  const phoneOnlyReject = await checkProductTextAgainstScamReports({
    db,
    env: envBase,
    productId: 'prod_ca2_phone_11',
    sellerId: 'seller_safe',
    name: 'Goi Test Phone 11 Digits',
    description: 'S\u0110T: 09012041235',
  });
  assert.equal(phoneOnlyReject.matched, true, 'C-A2: PHONE-only listing with 11-digit scam phone MUST be rejected');
  assert.ok(phoneOnlyReject.matchedTypes.includes('PHONE'));

  const buyerPromptReject = await checkProductTextAgainstScamReports({
    db,
    env: envBase,
    productId: 'prod_ca2_buyer_prompt',
    sellerId: 'seller_safe',
    name: 'Goi Sach',
    description: 'Mo ta sach',
    buyerNotePrompt: 'Vui long nhan Zalo +84 900-003-003 sau khi dat hang',
  });
  assert.equal(buyerPromptReject.matched, true, 'C-A2: scam PHONE inside buyerNotePrompt MUST be rejected');
  assert.ok(buyerPromptReject.matchedTypes.includes('PHONE'));

  const splitPayment = extractPaymentIdentifiersFromText(
    '\u0110i\u1ec7n tho\u1ea1i: 055 000 0011\nS\u1ed1 t\u00e0i kho\u1ea3n MBBank Test: 0770000010'
  );
  assert.deepEqual(splitPayment.phones, ['0550000011']);
  assert.deepEqual(splitPayment.bankAccounts, [{ accountNumber: '0770000010', bankHint: 'MBBank' }]);
  const labelOnOwnLine = extractPaymentIdentifiersFromText('Vui l\u00f2ng ki\u1ec3m tra\nS\u1ed1 t\u00e0i kho\u1ea3n MBBank Test:\n0770000010');
  assert.deepEqual(labelOnOwnLine.phones, []);
  assert.deepEqual(labelOnOwnLine.bankAccounts, [{ accountNumber: '0770000010', bankHint: 'MBBank' }]);
  const mbTestAlias = await normalizeScamIdentifier({
    db,
    idType: 'BANK_ACCOUNT',
    rawValue: '0770000010',
    bankName: 'MB Bank Test',
  });
  assert.ok(mbTestAlias.ok);
  assert.equal(mbTestAlias.bankBin, '970422');
  const unrelatedName = await normalizeScamIdentifier({
    db,
    idType: 'BANK_ACCOUNT',
    rawValue: '0770000010',
    bankName: 'Unrelated MBBank Text',
  });
  assert.equal(unrelatedName.ok, false);
  console.log('PASS listing extraction separates phone and bank account; exact MBBank aliases only');

  // 6. Seller Self-Refresh (1/24h cooldown) + Appeal (APPEALED + 3-business-day SLA) + Admin Appeal Approve/Reject + Email linking
  raw.exec("INSERT INTO members (id, email, username) VALUES ('m_caution', 'caution-owner@example.com', 'caution_owner')");
  await syncSellerPaymentIdentifiersAndAssess({
    db,
    env: envBase,
    sellerId: 'seller_caution',
    bankName: 'VCB',
    bankAccount: '9900002002',
    contactPhone: '0900002002',
    contactEmail: 'caution-owner@example.com',
    linkSource: 'SELLER_PROFILE',
  });
  const emailLinkCnt = raw
    .prepare("SELECT COUNT(*) as c FROM shop_identifier_links WHERE seller_id = 'seller_caution' AND id_type = 'EMAIL' AND is_active = 1")
    .get() as any;
  assert.equal(emailLinkCnt.c, 1, 'Owner email must be linked in shop_identifier_links');

  const refresh1 = await refreshSellerRiskWithCooldown({
    db,
    env: envBase,
    sellerId: 'seller_caution',
    actorId: 'm_caution',
    actorName: 'Caution Owner',
    nowIso,
  });
  assert.equal(refresh1.can_refresh_now, false);
  let got429 = false;
  try {
    await refreshSellerRiskWithCooldown({
      db,
      env: envBase,
      sellerId: 'seller_caution',
      actorId: 'm_caution',
      actorName: 'Caution Owner',
      nowIso: new Date(Date.parse(nowIso) + 60_000).toISOString(),
    });
  } catch (err: any) {
    got429 = err instanceof ScamRiskConfigError && err.httpStatus === 429 && err.code === 'SELLER_REFRESH_RATE_LIMITED';
  }
  assert.equal(got429, true, 'Second seller refresh within 24h must fail with HTTP 429');

  const appealRes = await submitSellerRiskAppeal({
    db,
    sellerId: 'seller_high',
    actorId: 'm_high',
    actorName: 'High Owner',
    reason: 'Chung toi da xac minh hoa don doi soat hop le va khong giao dich ben ngoai.',
    evidenceUrl: 'https://example.com/evidence/high-appeal-01',
    nowIso,
  });
  assert.equal(appealRes.sla_deadline_at, addBusinessDaysIso(nowIso, 3));
  assert.equal(appealRes.summary.latest_appeal?.status, 'APPEALED');

  await resolveReviewQueueItem({
    db,
    queueId: appealRes.queue_id,
    action: 'APPEAL_REJECT',
    note: 'Bang chung chua du',
    adminName: 'qa_admin',
    nowIso,
  });
  const afterRejectPortal = await getSellerRiskPortalSummary({ db, sellerId: 'seller_high' });
  assert.equal(afterRejectPortal.latest_appeal?.status, 'REJECTED_UPHELD');

  const appealApproveRes = await submitSellerRiskAppeal({
    db,
    sellerId: 'seller_high',
    actorId: 'm_high',
    actorName: 'High Owner',
    reason: 'Bo sung sao ke ngan hang va xac nhan don vi van chuyen hop le.',
    evidenceUrl: 'https://example.com/evidence/high-appeal-02',
    nowIso,
  });
  await resolveReviewQueueItem({
    db,
    queueId: appealApproveRes.queue_id,
    action: 'APPEAL_APPROVE',
    note: 'Da xac minh chung tu hop le',
    adminName: 'qa_admin',
    nowIso,
  });
  const afterApprovePortal = await getSellerRiskPortalSummary({ db, sellerId: 'seller_high' });
  assert.equal(afterApprovePortal.latest_appeal?.status, 'APPROVED_CLEARED');
  assert.equal(afterApprovePortal.risk_tier, 'SAFE');

  // 7. Full Snapshot Sync -> EXPIRED lifecycle & unassessed_shops KPI parity
  const snapshotRes = await importScamCsvBatch({
    db,
    env: envBase,
    csvText: `id_type,raw_value,bank_name,source,report_count,last_reported_at\nPHONE,0900999888,,COMMUNITY_A,1,${nowIso}`,
    actorName: 'SnapshotTest',
    fullSnapshotSync: true,
  });
  assert.ok(snapshotRes.expired_count >= 2, 'fullSnapshotSync must mark absent records in COMMUNITY_A as EXPIRED');
  const expiredRows = raw
    .prepare("SELECT COUNT(*) as c FROM scam_identifier_reports WHERE source = 'COMMUNITY_A' AND status = 'EXPIRED'")
    .get() as any;
  assert.ok(expiredRows.c >= 2);

  // Backfill KPI parity check: add 1 unassessed shop
  raw.exec(`INSERT INTO sellers (id, owner_member_id, name, slug, status, fraud_banned, created_at, updated_at) VALUES ('seller_unassessed', 'm_un', 'Unassessed', 'unassessed', 'ACTIVE', 0, '${nowIso}', '${nowIso}')`);
  const bfSummary = await runShopRiskBackfillBatch({ db, env: envBase, limit: 1, cursor: 'zzz_none' });
  const kpiBfSum =
    Number(bfSummary.tier_breakdown.SAFE || 0) +
    Number(bfSummary.tier_breakdown.CAUTION || 0) +
    Number(bfSummary.tier_breakdown.HIGH || 0) +
    Number(bfSummary.tier_breakdown.BLOCKED || 0);
  assert.equal(kpiBfSum, bfSummary.assessed_total, 'backfill tier_breakdown sum MUST equal assessed_total');
  assert.equal(bfSummary.total_active_shops - bfSummary.assessed_total, 1, 'unassessed_shops count must equal total_active - assessed');

  // Scheduled cron first run (inline) -> IDLE; second run same UTC day -> skipped early!
  const cronRun1 = await runScheduledScamSync(envBase, { nowIso });
  assert.equal(cronRun1.skipped, false);
  const cronRun2 = await runScheduledScamSync(envBase, { nowIso });
  assert.equal(cronRun2.skipped, true);
  assert.equal(cronRun2.reason, 'IDLE_ALREADY_SYNCED_TODAY');

  // Worker /health endpoint check (zero secrets exposed)
  const healthRes = await scamSyncWorker.fetch(new Request('https://scam-sync.internal/health'), envWithQueue);
  assert.equal(healthRes.status, 200);
  const healthJson: any = await healthRes.json();
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.pepper_configured, true);
  assert.equal(healthJson.queue_producer_bound, true);
  assert.ok(typeof healthJson.pepper_fingerprint === 'string' && healthJson.pepper_fingerprint.length === 8);

  // Check VI & EN localization parity + exact v1.4 HIGH label + zero SAFE banner keys + Homepage/Cart structural guards
  const viJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'src/locales/vi.json'), 'utf8'));
  const enJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'src/locales/en.json'), 'utf8'));
  assert.deepEqual(Object.keys(viJson.shopRisk).sort(), Object.keys(enJson.shopRisk).sort());
  assert.deepEqual(Object.keys(viJson.scamRisk).sort(), Object.keys(enJson.scamRisk).sort());
  assert.deepEqual(Object.keys(viJson.cart).sort(), Object.keys(enJson.cart).sort());
  assert.equal(viJson.shopRisk.highAckLabel, 'T\u00f4i \u0111\u00e3 hi\u1ec3u r\u1ee7i ro');
  assert.equal(enJson.shopRisk.highAckLabel, 'I have read this HIGH risk warning and acknowledge the risk before proceeding');
  assert.equal(viJson.shopRisk.safeBannerDesc, undefined);
  assert.equal(viJson.shopRisk.tierSafeBadge, undefined);

  const bannerSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ShopRiskBanner.tsx'), 'utf8');
  assert.ok(!bannerSrc.includes('showSafeBadge'), 'ShopRiskBanner must not render SAFE pill');
  const detailSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ProductDetailModal.tsx'), 'utf8');
  const shopRiskCheckSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/hooks/useShopRiskCheck.ts'), 'utf8');
  assert.ok(shopRiskCheckSrc.includes('/api/marketplace/shop-risk'));
  assert.ok(detailSrc.includes('useShopRiskCheck') && detailSrc.includes('ShopRiskBanner') && detailSrc.includes('ShopRiskRetry'));
  const cartSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/cart/CartDrawerModal.tsx'), 'utf8');
  assert.ok(cartSrc.includes('blockedSellerIdSet') && cartSrc.includes('eligibleStores'));

  console.log('ALL WAVES 2–3 BUYER RISK, AI TEXT, APPEAL, SYNC & CLOUDFLARE QUEUES TESTS PASSED');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
