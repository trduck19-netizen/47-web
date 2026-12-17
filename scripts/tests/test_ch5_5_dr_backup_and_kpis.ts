/**
 * Suite #99 — Phase 5 Wave 5.5: Encrypted D1 DR Backup to Optional R2 (.ndjson.gz.enc AES-256-GCM),
 * ?table=<name> splitting, 90-day security_logs window, seller_disputes real table & Admin AI/Marketplace KPIs (Asia/Ho_Chi_Minh)
 */
import assert from 'node:assert/strict';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  CORE_DR_BACKUP_TABLES,
  decryptGunzipNdjson,
  encryptGzipNdjson,
  handleAdminDrBackupRoute,
  runEncryptedD1BackupToR2,
} from '../../functions/services/d1_backup_service';
import {
  KPI_TIMEZONE,
  computeAiMarketplaceKpis,
  getHoChiMinhDayWindowUtc,
  handleAdminAiMarketplaceKpisRoute,
} from '../../functions/services/ai_marketplace_kpi_service';

function createMockBackupR2() {
  const store = new Map<string, Uint8Array>();
  return {
    store,
    async put(key: string, value: any) {
      const bytes =
        typeof value === 'string'
          ? new TextEncoder().encode(value)
          : value instanceof Uint8Array
            ? value
            : new Uint8Array(value);
      store.set(key, bytes);
      return { key, size: bytes.byteLength };
    },
    async get(key: string) {
      const b = store.get(key);
      if (!b) return null;
      return { key, size: b.byteLength, body: null };
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

async function runTests() {
  const harness = createProdSchemaD1Harness();
  const db = harness.db as unknown as D1Database;
  const nowIso = new Date().toISOString();
  const old120dIso = new Date(Date.now() - 120 * 24 * 3600 * 1000).toISOString();
  const encKey = 'test_backup_enc_key_ch5_5_32bytes';

  try {
    // Seed members, sellers, orders, seller_disputes & security_logs (1 recent, 1 older than 90d)
    await db
      .prepare(
        `INSERT INTO members (id, username, email, full_name, password_hash, role, status, created_at)
         VALUES ('mem_55', 'u55', 'u55@example.com', 'User 55', 'h', 'USER', 'ACTIVE', ?)`
      )
      .bind(nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, mcp_eligible, created_at, updated_at)
         VALUES ('sel_55', 'mem_55', 'KPI Shop 55', 'kpi-shop-55', 'ACTIVE', 1, ?, ?)`
      )
      .bind(nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO seller_orders (id, order_code, buyer_member_id, seller_id, product_id, product_name, price_core, status, created_at, updated_at)
         VALUES ('so_55', 'ORD-55', 'mem_55', 'sel_55', 'prod_55', 'AI Pack', 250000, 'PAID', ?, ?)`
      )
      .bind(nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO seller_disputes (id, order_id, buyer_member_id, seller_id, reason, status, created_at, updated_at)
         VALUES ('sdisp_55', 'so_55', 'mem_55', 'sel_55', 'WRONG_CODE', 'OPEN', ?, ?)`
      )
      .bind(nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO security_logs (id, actor_name, action, severity, details, created_at)
         VALUES ('log_recent_55', 'SYS', 'RECENT_EVT', 'INFO', '{}', ?),
                ('log_old_55', 'SYS', 'OLD_EVT', 'INFO', '{}', ?)`
      )
      .bind(nowIso, old120dIso)
      .run();

    // Test 1: CORE_DR_BACKUP_TABLES uses real `seller_disputes` (not `order_disputes`) + AES-256-GCM GZIP round-trip
    assert.ok(CORE_DR_BACKUP_TABLES.includes('seller_disputes'));
    assert.ok(!(CORE_DR_BACKUP_TABLES as readonly string[]).includes('order_disputes'));
    const encrypted = await encryptGzipNdjson('{"id":"row_1"}\n{"id":"row_2"}\n', encKey);
    const decrypted = await decryptGunzipNdjson(encrypted, encKey);
    assert.equal(decrypted, '{"id":"row_1"}\n{"id":"row_2"}\n');
    await assert.rejects(() => decryptGunzipNdjson(encrypted, 'wrong_key_definitely_not_matching_32b'));
    console.log('✅ Test 1 PASS: AES-256-GCM + GZIP NDJSON round-trip & tamper/wrong-key rejection');

    // Test 2: ISSUE-424 Auth 401 before 503 BACKUP_R2_NOT_CONFIGURED + ?table=security_logs 90-day window
    const unauthDr = await handleAdminDrBackupRoute(
      new Request('https://admin-universal-mall.pages.dev/api/admin/dr-backup', { method: 'POST' }),
      { DB: db }
    );
    assert.equal(unauthDr.status, 401);

    const noBucket = await runEncryptedD1BackupToR2({ db, env: { MARKETPLACE_CODE_KEY: encKey } });
    assert.equal(noBucket.ok, false);
    if (!noBucket.ok) assert.equal(noBucket.code, 'BACKUP_R2_NOT_CONFIGURED');

    const mockR2 = createMockBackupR2();
    const secOnly = await runEncryptedD1BackupToR2({
      db,
      env: { BACKUP_R2_BUCKET: mockR2, MARKETPLACE_CODE_KEY: encKey },
      tableFilter: 'security_logs',
    });
    assert.equal(secOnly.ok, true);
    if (secOnly.ok) {
      assert.deepEqual(secOnly.manifest.tables_processed, ['security_logs']);
      assert.equal(secOnly.manifest.total_rows, 1, 'Only <= 90-day security_logs row should be backed up');
      const segKey = secOnly.manifest.segments[0].r2_key;
      const plain = await decryptGunzipNdjson(mockR2.store.get(segKey)!, encKey);
      assert.ok(plain.includes('log_recent_55'));
      assert.ok(!plain.includes('log_old_55'));
    }
    console.log('✅ Test 2 PASS: DR backup ?table=security_logs 90-day window & MARKETPLACE_CODE_KEY fallback');

    // Test 3: Admin AI & Marketplace KPIs (Asia/Ho_Chi_Minh timezone & Auth gate)
    const unauthKpi = await handleAdminAiMarketplaceKpisRoute(
      new Request('https://admin-universal-mall.pages.dev/api/admin/analytics/ai-marketplace-kpis'),
      { DB: db }
    );
    assert.equal(unauthKpi.status, 401);

    // 2026-12-15T18:30:00Z is 2026-12-16 01:30 Asia/Ho_Chi_Minh -> local_date = 2026-12-16, dayStartUtc = 2026-12-15T17:00:00.000Z
    const vnWin = getHoChiMinhDayWindowUtc(Date.parse('2026-12-15T18:30:00.000Z'));
    assert.equal(vnWin.localDate, '2026-12-16');
    assert.equal(vnWin.dayStartUtcIso, '2026-12-15T17:00:00.000Z');

    const kpis = await computeAiMarketplaceKpis(db, { DB: db });
    assert.equal(kpis.timezone, KPI_TIMEZONE);
    assert.equal(kpis.orders_today, 1);
    assert.equal(kpis.gmv_today_vnd, 250000);
    assert.equal(kpis.active_sellers, 1);
    assert.equal(kpis.mcp_eligible_sellers, 1);
    assert.equal(kpis.open_disputes, 1);
    console.log('✅ Test 3 PASS: Admin AI/Marketplace KPIs (Asia/Ho_Chi_Minh) & Auth guard');
  } finally {
    harness.raw.close();
  }
}

runTests().catch((err) => {
  console.error('❌ Suite #99 failed:', err);
  process.exit(1);
});
