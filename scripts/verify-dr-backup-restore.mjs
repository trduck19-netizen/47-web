#!/usr/bin/env node
/**
 * Disaster Recovery Backup & Restore Verification Drill (Phase 5 — Wave 5.5)
 * Runs an offline encrypted D1 -> R2 (mock) -> AES-256-GCM decrypt + gunzip -> fresh SQLite restore drill.
 * Usage: node --import tsx scripts/verify-dr-backup-restore.mjs
 */
import assert from 'node:assert/strict';
import { createProdSchemaD1Harness } from './lib/d1-schema-test-helper.mjs';
import {
  decryptGunzipNdjson,
  runEncryptedD1BackupToR2,
} from '../functions/services/d1_backup_service.ts';

function createInMemoryBackupR2() {
  const objects = new Map();
  return {
    objects,
    async put(key, value, opts) {
      const bytes =
        typeof value === 'string'
          ? new TextEncoder().encode(value)
          : value instanceof Uint8Array
            ? value
            : new Uint8Array(value);
      objects.set(key, { bytes, opts });
      return { key, size: bytes.byteLength };
    },
    async get(key) {
      const entry = objects.get(key);
      if (!entry) return null;
      return {
        key,
        size: entry.bytes.byteLength,
        body: new ReadableStream({
          start(c) {
            c.enqueue(entry.bytes);
            c.close();
          },
        }),
        async arrayBuffer() {
          return entry.bytes.buffer.slice(entry.bytes.byteOffset, entry.bytes.byteOffset + entry.bytes.byteLength);
        },
        async text() {
          return new TextDecoder().decode(entry.bytes);
        },
      };
    },
    async delete(key) {
      objects.delete(key);
    },
  };
}

async function main() {
  const source = createProdSchemaD1Harness();
  const target = createProdSchemaD1Harness();
  const encKey = 'dr-drill-encryption-key-32-bytes-ok';
  const nowIso = new Date().toISOString();

  try {
    // Seed representative rows in source DB (including seller_disputes & security_logs)
    await source.db
      .prepare(
        `INSERT INTO members (id, username, email, full_name, password_hash, role, status, created_at)
         VALUES ('mem_dr_1', 'dr1', 'dr1@example.com', 'DR User', 'h', 'USER', 'ACTIVE', ?)`
      )
      .bind(nowIso)
      .run();
    await source.db
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, created_at, updated_at)
         VALUES ('sel_dr_1', 'mem_dr_1', 'DR Shop', 'dr-shop', 'ACTIVE', ?, ?)`
      )
      .bind(nowIso, nowIso)
      .run();
    await source.db
      .prepare(
        `INSERT INTO seller_disputes (id, order_id, buyer_member_id, seller_id, reason, status, created_at, updated_at)
         VALUES ('sdisp_dr_1', 'so_dr_1', 'mem_dr_1', 'sel_dr_1', 'WRONG_CODE', 'OPEN', ?, ?)`
      )
      .bind(nowIso, nowIso)
      .run();

    const mockR2 = createInMemoryBackupR2();
    const res = await runEncryptedD1BackupToR2({
      db: source.db,
      env: { BACKUP_R2_BUCKET: mockR2, BACKUP_ENCRYPTION_KEY: encKey },
    });
    assert.equal(res.ok, true, 'Backup to R2 must succeed');
    if (!res.ok) return;

    // Restore seller_disputes segment from encrypted R2 into clean target SQLite
    const disputeSeg = res.manifest.segments.find((s) => s.table === 'seller_disputes');
    assert.ok(disputeSeg, 'seller_disputes segment must be present in DR manifest');
    const encObj = mockR2.objects.get(disputeSeg.r2_key);
    const plainNdjson = await decryptGunzipNdjson(encObj.bytes, encKey);
    const restoredRows = plainNdjson
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    assert.equal(restoredRows.length, 1);
    assert.equal(restoredRows[0].id, 'sdisp_dr_1');

    // Insert restored row into clean target SQLite DB
    const r = restoredRows[0];
    await target.db
      .prepare(
        `INSERT INTO seller_disputes (id, order_id, buyer_member_id, seller_id, reason, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(r.id, r.order_id, r.buyer_member_id, r.seller_id, r.reason, r.status, r.created_at, r.updated_at)
      .run();
    const check = await target.db.prepare(`SELECT id, reason FROM seller_disputes WHERE id = 'sdisp_dr_1'`).first();
    assert.equal(check?.id, 'sdisp_dr_1');
    console.log(`DR_BACKUP_RESTORE_DRILL_PASS | segments=${res.manifest.segments.length} rows=${res.manifest.total_rows}`);
  } finally {
    source.raw.close();
    target.raw.close();
  }
}

main().catch((err) => {
  console.error('DR_BACKUP_RESTORE_DRILL_FAIL:', err);
  process.exit(1);
});
