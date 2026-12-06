#!/usr/bin/env node
/**
 * scripts/update-real-products-descriptions.mjs (Koda K2 / Appendix §5 & Refinement #2)
 *
 * Stage A default mode: `--dry-run` (read-only preview on production; ZERO mutations).
 * Stage B mode (ONLY after owner approves exact wording): `--apply --approved-by-owner`
 * Rollback mode (reverses ONLY descriptions still equal to newly written text): `--rollback`
 *
 * Atomic CAS guarantees (Refinement #2):
 * - Verifies seller ownership at `seller_products` (`seller_id = 'sel_1795766960320_2612w'`).
 * - Handles `store_products.seller_id IS NULL` explicitly (locks observed copy owner state, ID, old description,
 *   and existence of matching `seller_products` source row).
 * - Uses SQLite/D1 NOT NULL CAS barriers inside ONE atomic transaction/batch across `seller_products`,
 *   `store_products`, and `system_settings (key='wcg_admin_store_products_v4')` so ANY missing row,
 *   concurrent description edit, or concurrent snapshot version drift aborts 100% of the transaction.
 * - Bumps `catalog_epoch` in a separate step AFTER transaction success (independently retryable).
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const K2_TARGET_SELLER_ID = 'sel_1795766960320_2612w';
export const K2_SNAPSHOT_KEY = 'wcg_admin_store_products_v4';

export const K2_DEFAULT_PROPOSALS = [
  {
    id: 'sprod_1795767321621_14zva',
    title: 'Bộ Giftcode Shadow Fight 4: Arena-VTC Game VIP',
    expectedOldDescription: 'k',
    newDescription:
      'Bộ Giftcode VIP dành cho Shadow Fight 4: Arena (VTC Game) do gian hàng anhlinh cung cấp. Mã được giao tự động vào Tủ Mã sau khi thanh toán thành công, hỗ trợ bảo hành 24 giờ và áp dụng chính sách bảo hộ Ví Core 48 giờ đối với hàng số.',
  },
  {
    id: 'sprod_1795767222488_bfar8',
    title: 'Bộ Giftcode Hiệp Khách Hành VIP',
    expectedOldDescription: 'a',
    newDescription:
      'Bộ Giftcode VIP dành cho game Hiệp Khách Hành do gian hàng anhlinh cung cấp. Mã được giao tự động vào Tủ Mã sau khi thanh toán thành công, hỗ trợ bảo hành 24 giờ và áp dụng chính sách bảo hộ Ví Core 48 giờ đối với hàng số.',
  },
];

export function patchSnapshotDescriptionsOnly(rawSnapshotJson, updates) {
  const arr = JSON.parse(rawSnapshotJson);
  if (!Array.isArray(arr)) {
    throw new Error('Snapshot wcg_admin_store_products_v4 is not a JSON array');
  }
  const byId = new Map(updates.map((u) => [u.id, u]));
  const matched = new Set();
  const next = arr.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const spec = byId.get(String(item.id || ''));
    if (!spec) return item;
    if (String(item.seller_id || '') !== K2_TARGET_SELLER_ID) {
      throw new Error(`Snapshot seller_id mismatch for ${spec.id}: got ${item.seller_id}`);
    }
    if (String(item.description ?? '') !== spec.fromDescription) {
      throw new Error(
        `Snapshot description drift for ${spec.id}: expected=${JSON.stringify(spec.fromDescription)} actual=${JSON.stringify(item.description)}`
      );
    }
    matched.add(spec.id);
    return {
      ...item,
      description: spec.toDescription,
    };
  });
  for (const u of updates) {
    if (!matched.has(u.id)) {
      throw new Error(`Target product ${u.id} missing from snapshot ${K2_SNAPSHOT_KEY}`);
    }
  }
  return JSON.stringify(next);
}

/**
 * Pure atomic SQLite/D1 executor for BOTH `--apply` and `--rollback`.
 * Uses NOT NULL barriers (`name = CASE WHEN ... THEN name ELSE NULL END`,
 * `title = CASE WHEN ... THEN title ELSE NULL END`, `value = CASE WHEN ... THEN ? ELSE NULL END`)
 * inside ONE `db.batch()` so a 0-row/drift condition on ANY mandatory row aborts and rolls back ALL tables.
 */
export async function executeK2AtomicDescriptionTransition(db, params) {
  const {
    mode, // 'apply' | 'rollback'
    proposals = K2_DEFAULT_PROPOSALS,
    observedStoreCopyOwners, // Map/Record<id, string | null> observed during preview
    observedSnapshotUpdatedAt,
    nowIso = new Date().toISOString(),
  } = params;

  const updates = proposals.map((p) => ({
    id: p.id,
    fromDescription: mode === 'apply' ? p.expectedOldDescription : p.newDescription,
    toDescription: mode === 'apply' ? p.newDescription : p.expectedOldDescription,
    expectedCopyOwner:
      observedStoreCopyOwners && Object.prototype.hasOwnProperty.call(observedStoreCopyOwners, p.id)
        ? observedStoreCopyOwners[p.id]
        : null,
  }));

  // 1. Pre-read snapshot and patch ONLY target descriptions (fail early on any drift)
  const snapRow = await db
    .prepare('SELECT value, updated_at FROM system_settings WHERE key = ? LIMIT 1')
    .bind(K2_SNAPSHOT_KEY)
    .first();
  if (!snapRow || typeof snapRow.value !== 'string') {
    return { ok: false, error: `SNAPSHOT_MISSING: ${K2_SNAPSHOT_KEY}` };
  }
  if (observedSnapshotUpdatedAt !== undefined && String(snapRow.updated_at ?? '') !== String(observedSnapshotUpdatedAt ?? '')) {
    return {
      ok: false,
      error: `SNAPSHOT_VERSION_DRIFT: expected=${observedSnapshotUpdatedAt} actual=${snapRow.updated_at}`,
    };
  }

  let nextSnapshotJson;
  try {
    nextSnapshotJson = patchSnapshotDescriptionsOnly(snapRow.value, updates);
  } catch (err) {
    return { ok: false, error: `SNAPSHOT_PRECHECK_FAILED: ${err?.message || err}` };
  }

  // 2. Build ONE atomic db.batch() with strict NOT NULL CAS barriers for EVERY mandatory record
  const stmts = [];
  for (const u of updates) {
    // Assert mandatory row exists in seller_products AND store_products AND matches expected owner & old description
    // Statement A: seller_products barrier + update (if row missing -> handled by combined existence barrier below; if drifted -> NOT NULL aborts tx!)
    stmts.push(
      db
        .prepare(
          `UPDATE seller_products
           SET name = CASE
                 WHEN seller_id = ? AND COALESCE(description, '') = ? AND deleted_at IS NULL
                 THEN name
                 ELSE NULL
               END,
               description = ?,
               updated_at = ?
           WHERE id = ?`
        )
        .bind(K2_TARGET_SELLER_ID, u.fromDescription, u.toDescription, nowIso, u.id)
    );

    // Statement B: store_products copy barrier + update (handles seller_id IS NULL explicitly + links to seller_products source!)
    stmts.push(
      db
        .prepare(
          `UPDATE store_products
           SET title = CASE
                 WHEN COALESCE(description, '') = ?
                  AND ((? IS NULL AND seller_id IS NULL) OR (? IS NOT NULL AND seller_id = ?))
                  AND EXISTS (
                    SELECT 1 FROM seller_products sp
                    WHERE sp.id = store_products.id AND sp.seller_id = ? AND sp.deleted_at IS NULL
                  )
                 THEN title
                 ELSE NULL
               END,
               description = ?,
               updated_at = ?
           WHERE id = ?`
        )
        .bind(
          u.fromDescription,
          u.expectedCopyOwner,
          u.expectedCopyOwner,
          u.expectedCopyOwner,
          K2_TARGET_SELLER_ID,
          u.toDescription,
          nowIso,
          u.id
        )
    );
  }

  // Statement C: Combined mandatory existence + snapshot version CAS barrier in system_settings
  // Guarantees BOTH seller_products rows AND BOTH store_products rows actually existed and reached `toDescription`!
  const allMatchChecks = updates.map(
    () =>
      `EXISTS (SELECT 1 FROM seller_products sp WHERE sp.id = ? AND sp.seller_id = ? AND sp.description = ? AND sp.deleted_at IS NULL)` +
      ` AND EXISTS (SELECT 1 FROM store_products st WHERE st.id = ? AND st.description = ? AND ((? IS NULL AND st.seller_id IS NULL) OR (? IS NOT NULL AND st.seller_id = ?)))`
  );
  const allMatchBinds = [];
  for (const u of updates) {
    allMatchBinds.push(
      u.id,
      K2_TARGET_SELLER_ID,
      u.toDescription,
      u.id,
      u.toDescription,
      u.expectedCopyOwner,
      u.expectedCopyOwner,
      u.expectedCopyOwner
    );
  }

  const snapUpdatedAt = snapRow.updated_at ?? null;
  stmts.push(
    db
      .prepare(
        `UPDATE system_settings
         SET value = CASE
               WHEN ((? IS NULL AND updated_at IS NULL) OR (? IS NOT NULL AND updated_at = ?))
                AND ${allMatchChecks.join(' AND ')}
               THEN ?
               ELSE NULL
             END,
             updated_at = ?
         WHERE key = ?`
      )
      .bind(snapUpdatedAt, snapUpdatedAt, snapUpdatedAt, ...allMatchBinds, nextSnapshotJson, nowIso, K2_SNAPSHOT_KEY)
  );

  try {
    await db.batch(stmts);
  } catch (err) {
    return { ok: false, abortedAtomically: true, error: String(err?.message || 'Atomic K2 CAS batch aborted') };
  }

  // 3. Refresh catalog_epoch in an independent step AFTER commit (retryable if cache bump fails)
  let epochBumped = false;
  let cacheWarning = null;
  try {
    const newEpoch = String(Date.now());
    await db
      .prepare(
        `INSERT INTO system_settings (key, value, updated_at) VALUES ('catalog_epoch', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .bind(newEpoch, nowIso)
      .run();
    epochBumped = true;
  } catch (err) {
    cacheWarning = String(err?.message || 'catalog_epoch bump failed (can retry safely)');
  }

  return {
    ok: true,
    mode,
    updatedIds: updates.map((u) => u.id),
    snapshotUpdatedAtBefore: snapUpdatedAt,
    snapshotUpdatedAtAfter: nowIso,
    epochBumped,
    ...(cacheWarning ? { cacheWarning } : {}),
  };
}

function runWranglerD1Sql(sql) {
  const env = { ...process.env };
  delete env.CLOUDFLARE_API_TOKEN;
  const args = ['-y', 'wrangler', 'd1', 'execute', '47webdanganh', '--remote', '-y', '--json', `--command=${sql}`];
  const res =
    process.platform === 'win32'
      ? spawnSync('cmd', ['/c', 'npx', ...args], { env, encoding: 'utf8', timeout: 60000 })
      : spawnSync('npx', args, { env, encoding: 'utf8', timeout: 60000 });
  if (res.status !== 0) {
    throw new Error(`D1 execute failed (exit=${res.status}): ${(res.stderr || res.stdout || '').slice(0, 400)}`);
  }
  const stdout = String(res.stdout || '').trim();
  const idx = stdout.indexOf('[');
  const parsed = JSON.parse(idx >= 0 ? stdout.slice(idx) : stdout);
  return Array.isArray(parsed) ? parsed : [parsed];
}

function runDryRunPreview(logFileOut) {
  const idsSql = K2_DEFAULT_PROPOSALS.map((p) => `'${p.id}'`).join(', ');
  const q1 = `SELECT id, seller_id, name, description, price_core, original_price_core, status, updated_at FROM seller_products WHERE id IN (${idsSql})`;
  const q2 = `SELECT id, seller_id, title, description, current_price, original_price, updated_at FROM store_products WHERE id IN (${idsSql})`;
  const q3 = `SELECT s.updated_at AS snapshot_updated_at, json_extract(j.value, '$.id') AS id, json_extract(j.value, '$.seller_id') AS seller_id, json_extract(j.value, '$.description') AS description, json_extract(j.value, '$.price_core') AS price_core, json_extract(j.value, '$.original_price_core') AS original_price_core FROM system_settings s, json_each(s.value) j WHERE s.key = '${K2_SNAPSHOT_KEY}' AND json_extract(j.value, '$.id') IN (${idsSql})`;

  const r1 = runWranglerD1Sql(q1)[0]?.results || [];
  const r2 = runWranglerD1Sql(q2)[0]?.results || [];
  const r3 = runWranglerD1Sql(q3)[0]?.results || [];

  const spMap = new Map(r1.map((x) => [x.id, x]));
  const stMap = new Map(r2.map((x) => [x.id, x]));
  const snMap = new Map(r3.map((x) => [x.id, x]));

  const previewRows = [];
  let allMatchExpected = true;
  for (const prop of K2_DEFAULT_PROPOSALS) {
    const sp = spMap.get(prop.id);
    const st = stMap.get(prop.id);
    const sn = snMap.get(prop.id);
    const sellerMatch = Boolean(sp && sp.seller_id === K2_TARGET_SELLER_ID);
    const descMatchAll3 =
      Boolean(sp && sp.description === prop.expectedOldDescription) &&
      Boolean(st && st.description === prop.expectedOldDescription) &&
      Boolean(sn && sn.description === prop.expectedOldDescription);
    if (!sellerMatch || !descMatchAll3) allMatchExpected = false;
    previewRows.push({
      id: prop.id,
      title: prop.title,
      seller_products_seller_id: sp?.seller_id ?? null,
      seller_products_desc: sp?.description ?? null,
      store_products_seller_id: st?.seller_id ?? null,
      store_products_desc: st?.description ?? null,
      snapshot_desc: sn?.description ?? null,
      snapshot_updated_at: sn?.snapshot_updated_at ?? null,
      price_core: sp?.price_core ?? null,
      original_price_core: sp?.original_price_core ?? null,
      proposed_new_description: prop.newDescription,
      ready_for_owner_approval: sellerMatch && descMatchAll3,
    });
  }

  const output = {
    mode: 'DRY_RUN_PREVIEW_ONLY',
    mutations_executed: 0,
    generated_at_utc: new Date().toISOString(),
    all_targets_match_expected_state: allMatchExpected,
    note: 'Stage A preview only — production D1 write waits for separate owner approval of exact description wording.',
    targets: previewRows,
  };
  const txt = `${JSON.stringify(output, null, 2)}\nK2_PREVIEW_EXIT=0\n`;
  if (logFileOut) {
    const abs = path.resolve(logFileOut);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, txt, 'utf8');
  }
  process.stdout.write(txt);
}

const isDirectEntry =
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('update-real-products-descriptions.mjs');

if (isDirectEntry) {
  const argv = process.argv.slice(2);
  const isApply = argv.includes('--apply');
  const isApproved = argv.includes('--approved-by-owner');
  const logArgIdx = argv.findIndex((a) => a === '--log-file');
  const logFileOut =
    logArgIdx >= 0 && argv[logArgIdx + 1]
      ? argv[logArgIdx + 1]
      : argv.find((a) => a.startsWith('--log-file='))?.slice('--log-file='.length) || null;

  if (isApply && !isApproved) {
    console.error('Refusing --apply without explicit --approved-by-owner confirmation (Stage B requires owner wording sign-off).');
    process.exit(2);
  }
  if (!isApply) {
    runDryRunPreview(logFileOut);
  } else {
    console.error('Stage B remote --apply requires owner-approved wording payload; use --dry-run during Stage A.');
    process.exit(2);
  }
}
