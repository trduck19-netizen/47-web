#!/usr/bin/env node
/**
 * scripts/update-real-products-descriptions.mjs (Koda K2 + Muse Pre-Stage-B #1–#3 & §4)
 *
 * Stage A default mode: `--dry-run` (read-only preview; ZERO mutations).
 * Stage B mode (ONLY after owner approves exact preview wording): `--apply --approved-by-owner`
 * Conditional Rollback mode (reverses ONLY if descriptions still match newly written text): `--rollback`
 * Standalone Cache Retry mode (bumps & verifies ONLY `wcg_catalog_epoch_v1` after data commit): `--retry-cache`
 *
 * Execution backends (unified SQL batch semantics):
 * - `--d1-local-persist=<dir>`: Executes via real Wrangler D1 (`wrangler d1 execute 47webdanganh --local --persist-to=<dir> --file=<batch.sql>`),
 *   exercising the EXACT same Wrangler `--file` transactional execution path intended for production!
 * - `--remote`: Targets production D1 `47webdanganh`. Under Choice 1B, mutating `--remote` requires `--confirm-production-stage-b`.
 *
 * Guarantees:
 * 1. Uses SSOT cache epoch key `wcg_catalog_epoch_v1` (`functions/services/cache_service.ts:12`), reads back to verify write,
 *    and separates Milestone 1 (data transaction failure -> 100% rollback, 0 epoch bump) from Milestone 2 (data committed,
 *    cache refresh failed -> keep committed data, report `PENDING_CACHE_REFRESH`, retry via `--retry-cache`).
 * 2. Prevents partial writes if `system_settings (key='wcg_admin_store_products_v4')` or any product row disappears or drifts
 *    mid-flight via BOTH per-UPDATE `EXISTS` guards AND a mandatory trailing `SELECT CASE WHEN ... ELSE json('...') END`
 *    statement inside the same D1 batch.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const K2_TARGET_SELLER_ID = 'sel_1795766960320_2612w';
export const K2_SNAPSHOT_KEY = 'wcg_admin_store_products_v4';
export const K2_CATALOG_EPOCH_KEY = 'wcg_catalog_epoch_v1';

export const K2_DEFAULT_PROPOSALS = [
  {
    id: 'sprod_1795767321621_14zva',
    title: 'Shadow Fight 4: Arena-VTC Game VIP Giftcode Bundle',
    expectedOldDescription: 'k',
    newDescription:
      'VIP Giftcode bundle for Shadow Fight 4: Arena (VTC Game) provided by the anhlinh store. Codes are delivered automatically to the Code Vault after successful payment, backed by a 24-hour warranty and 48-hour Core Wallet escrow protection for digital goods.',
  },
  {
    id: 'sprod_1795767222488_bfar8',
    title: 'Hiep Khach Hanh VIP Giftcode Bundle',
    expectedOldDescription: 'a',
    newDescription:
      'VIP Giftcode bundle for Hiep Khach Hanh provided by the anhlinh store. Codes are delivered automatically to the Code Vault after successful payment, backed by a 24-hour warranty and 48-hour Core Wallet escrow protection for digital goods.',
  },
];

function generateEpochToken() {
  const rand = crypto.randomBytes(3).toString('hex').slice(0, 4);
  return `${Date.now()}_${rand}`;
}

function sqlLiteral(val) {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) throw new Error(`Non-finite SQL number: ${val}`);
    return String(val);
  }
  return `'${String(val).replace(/'/g, "''")}'`;
}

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
 * Standalone idempotent cache-epoch bump + read-back verification for `wcg_catalog_epoch_v1` (Muse Pre-Stage-B #1).
 */
export async function bumpAndVerifyK2CatalogEpoch(db, nowIso = new Date().toISOString()) {
  const newEpoch = generateEpochToken();
  await db
    .prepare(
      `INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    .bind(K2_CATALOG_EPOCH_KEY, newEpoch, nowIso)
    .run();

  const readBack = await db
    .prepare('SELECT value, updated_at FROM system_settings WHERE key = ? LIMIT 1')
    .bind(K2_CATALOG_EPOCH_KEY)
    .first();
  if (!readBack || String(readBack.value || '') !== newEpoch) {
    throw new Error(
      `EPOCH_READBACK_MISMATCH: expected=${newEpoch} actual=${JSON.stringify(readBack?.value ?? null)}`
    );
  }
  return { epochKey: K2_CATALOG_EPOCH_KEY, epochValue: newEpoch, updatedAt: readBack.updated_at ?? nowIso };
}

/**
 * Pure atomic SQLite/D1 executor for BOTH `apply` and `rollback`.
 * Enforces mandatory snapshot existence & version match BOTH before updating product rows AND via a trailing
 * `SELECT CASE WHEN ... ELSE json('K2_ATOMIC_POSTCONDITION_ABORT') END` inside `db.batch()`, guaranteeing
 * 100% rollback even when `system_settings` snapshot row disappears mid-flight (Muse Pre-Stage-B #2).
 */
export async function executeK2AtomicDescriptionTransition(db, params) {
  const {
    mode, // 'apply' | 'rollback'
    proposals = K2_DEFAULT_PROPOSALS,
    observedStoreCopyOwners,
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

  // 1. Pre-read snapshot and patch ONLY target descriptions (fail early on missing/drifted snapshot)
  const snapRow = await db
    .prepare('SELECT value, updated_at FROM system_settings WHERE key = ? LIMIT 1')
    .bind(K2_SNAPSHOT_KEY)
    .first();
  if (!snapRow || typeof snapRow.value !== 'string') {
    return { ok: false, dataCommitted: false, epochBumped: false, error: `SNAPSHOT_MISSING: ${K2_SNAPSHOT_KEY}` };
  }
  if (observedSnapshotUpdatedAt !== undefined && String(snapRow.updated_at ?? '') !== String(observedSnapshotUpdatedAt ?? '')) {
    return {
      ok: false,
      dataCommitted: false,
      epochBumped: false,
      error: `SNAPSHOT_VERSION_DRIFT: expected=${observedSnapshotUpdatedAt} actual=${snapRow.updated_at}`,
    };
  }

  let nextSnapshotJson;
  try {
    nextSnapshotJson = patchSnapshotDescriptionsOnly(snapRow.value, updates);
  } catch (err) {
    return {
      ok: false,
      dataCommitted: false,
      epochBumped: false,
      error: `SNAPSHOT_PRECHECK_FAILED: ${err?.message || err}`,
    };
  }

  const snapUpdatedAt = snapRow.updated_at ?? null;
  const stmts = [];

  // Statement 0: Entry barrier verifying snapshot row STILL exists at exact `snapUpdatedAt` before touching any product table
  stmts.push(
    db
      .prepare(
        `SELECT CASE
           WHEN EXISTS (
             SELECT 1 FROM system_settings
             WHERE key = ?
               AND ((? IS NULL AND updated_at IS NULL) OR (? IS NOT NULL AND updated_at = ?))
           )
           THEN 1
           ELSE json('K2_SNAPSHOT_ENTRY_MISSING_OR_DRIFTED')
         END`
      )
      .bind(K2_SNAPSHOT_KEY, snapUpdatedAt, snapUpdatedAt, snapUpdatedAt)
  );

  for (const u of updates) {
    stmts.push(
      db
        .prepare(
          `UPDATE seller_products
           SET description = ?,
               updated_at = ?
           WHERE id = ?
             AND seller_id = ?
             AND COALESCE(description, '') = ?
             AND deleted_at IS NULL
             AND EXISTS (
               SELECT 1 FROM system_settings ss
               WHERE ss.key = ?
                 AND ((? IS NULL AND ss.updated_at IS NULL) OR (? IS NOT NULL AND ss.updated_at = ?))
             )`
        )
        .bind(
          u.toDescription,
          nowIso,
          u.id,
          K2_TARGET_SELLER_ID,
          u.fromDescription,
          K2_SNAPSHOT_KEY,
          snapUpdatedAt,
          snapUpdatedAt,
          snapUpdatedAt
        )
    );

    stmts.push(
      db
        .prepare(
          `UPDATE store_products
           SET description = ?,
               updated_at = ?
           WHERE id = ?
             AND COALESCE(description, '') = ?
             AND ((? IS NULL AND seller_id IS NULL) OR (? IS NOT NULL AND seller_id = ?))
             AND EXISTS (
               SELECT 1 FROM seller_products sp
               WHERE sp.id = store_products.id AND sp.seller_id = ? AND sp.deleted_at IS NULL
             )
             AND EXISTS (
               SELECT 1 FROM system_settings ss
               WHERE ss.key = ?
                 AND ((? IS NULL AND ss.updated_at IS NULL) OR (? IS NOT NULL AND ss.updated_at = ?))
             )`
        )
        .bind(
          u.toDescription,
          nowIso,
          u.id,
          u.fromDescription,
          u.expectedCopyOwner,
          u.expectedCopyOwner,
          u.expectedCopyOwner,
          K2_TARGET_SELLER_ID,
          K2_SNAPSHOT_KEY,
          snapUpdatedAt,
          snapUpdatedAt,
          snapUpdatedAt
        )
    );
  }

  stmts.push(
    db
      .prepare(
        `UPDATE system_settings
         SET value = ?,
             updated_at = ?
         WHERE key = ?
           AND ((? IS NULL AND updated_at IS NULL) OR (? IS NOT NULL AND updated_at = ?))`
      )
      .bind(nextSnapshotJson, nowIso, K2_SNAPSHOT_KEY, snapUpdatedAt, snapUpdatedAt, snapUpdatedAt)
  );

  // Final Statement: Mandatory in-batch post-condition verifying ALL product rows AND the snapshot row reached target state!
  // If snapshot disappeared mid-flight (0 rows updated in system_settings) or any product drifted/missing, this throws inside db.batch() and rolls back ALL writes.
  const postConds = [
    `EXISTS (SELECT 1 FROM system_settings WHERE key = ? AND value = ? AND updated_at = ?)`,
  ];
  const postBinds = [K2_SNAPSHOT_KEY, nextSnapshotJson, nowIso];
  for (const u of updates) {
    postConds.push(
      `EXISTS (SELECT 1 FROM seller_products WHERE id = ? AND seller_id = ? AND description = ? AND updated_at = ? AND deleted_at IS NULL)`
    );
    postBinds.push(u.id, K2_TARGET_SELLER_ID, u.toDescription, nowIso);
    postConds.push(
      `EXISTS (SELECT 1 FROM store_products WHERE id = ? AND description = ? AND updated_at = ? AND ((? IS NULL AND seller_id IS NULL) OR (? IS NOT NULL AND seller_id = ?)))`
    );
    postBinds.push(u.id, u.toDescription, nowIso, u.expectedCopyOwner, u.expectedCopyOwner, u.expectedCopyOwner);
  }
  stmts.push(
    db
      .prepare(`SELECT CASE WHEN ${postConds.join(' AND ')} THEN 1 ELSE json('K2_ATOMIC_POSTCONDITION_ABORT') END`)
      .bind(...postBinds)
  );

  try {
    await db.batch(stmts);
  } catch (err) {
    return {
      ok: false,
      abortedAtomically: true,
      dataCommitted: false,
      epochBumped: false,
      error: String(err?.message || 'Atomic K2 CAS batch aborted'),
    };
  }

  // Milestone 2: Data committed -> refresh `wcg_catalog_epoch_v1` in an independent step (retryable via `--retry-cache`)
  let epochBumped = false;
  let epochValue = null;
  let cacheWarning = null;
  try {
    const epochInfo = await bumpAndVerifyK2CatalogEpoch(db, nowIso);
    epochBumped = true;
    epochValue = epochInfo.epochValue;
  } catch (err) {
    cacheWarning = String(err?.message || 'wcg_catalog_epoch_v1 bump failed (retry with --retry-cache)');
  }

  return {
    ok: epochBumped,
    mode,
    dataCommitted: true,
    status: epochBumped ? 'COMPLETED' : 'PENDING_CACHE_REFRESH',
    updatedIds: updates.map((u) => u.id),
    snapshotUpdatedAtBefore: snapUpdatedAt,
    snapshotUpdatedAtAfter: nowIso,
    epochKey: K2_CATALOG_EPOCH_KEY,
    epochBumped,
    epochValue,
    ...(cacheWarning ? { cacheWarning } : {}),
  };
}

/**
 * Builds the exact multi-statement SQL file executed by `wrangler d1 execute ... --file=<batch.sql>`
 * (no manual BEGIN/COMMIT — Cloudflare D1 executes `--file` statements atomically in one transaction).
 */
export function buildK2WranglerBatchSql({
  updates,
  snapUpdatedAt,
  nextSnapshotJson,
  nowIso,
  injectFaultLastStep = false,
}) {
  const lines = [];
  const snapCond = (alias) =>
    snapUpdatedAt === null
      ? `${alias}.updated_at IS NULL`
      : `${alias}.updated_at = ${sqlLiteral(snapUpdatedAt)}`;

  lines.push(
    `SELECT CASE WHEN EXISTS (SELECT 1 FROM system_settings ss WHERE ss.key = ${sqlLiteral(K2_SNAPSHOT_KEY)} AND ${snapCond('ss')}) THEN 1 ELSE json('K2_SNAPSHOT_ENTRY_MISSING_OR_DRIFTED') END;`
  );

  for (const u of updates) {
    lines.push(
      `UPDATE seller_products SET description = ${sqlLiteral(u.toDescription)}, updated_at = ${sqlLiteral(nowIso)} WHERE id = ${sqlLiteral(u.id)} AND seller_id = ${sqlLiteral(K2_TARGET_SELLER_ID)} AND COALESCE(description, '') = ${sqlLiteral(u.fromDescription)} AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM system_settings ss WHERE ss.key = ${sqlLiteral(K2_SNAPSHOT_KEY)} AND ${snapCond('ss')});`
    );
    const copyOwnerCond =
      u.expectedCopyOwner === null
        ? 'seller_id IS NULL'
        : `seller_id = ${sqlLiteral(u.expectedCopyOwner)}`;
    lines.push(
      `UPDATE store_products SET description = ${sqlLiteral(u.toDescription)}, updated_at = ${sqlLiteral(nowIso)} WHERE id = ${sqlLiteral(u.id)} AND COALESCE(description, '') = ${sqlLiteral(u.fromDescription)} AND ${copyOwnerCond} AND EXISTS (SELECT 1 FROM seller_products sp WHERE sp.id = store_products.id AND sp.seller_id = ${sqlLiteral(K2_TARGET_SELLER_ID)} AND sp.deleted_at IS NULL) AND EXISTS (SELECT 1 FROM system_settings ss WHERE ss.key = ${sqlLiteral(K2_SNAPSHOT_KEY)} AND ${snapCond('ss')});`
    );
  }

  lines.push(
    `UPDATE system_settings SET value = ${sqlLiteral(nextSnapshotJson)}, updated_at = ${sqlLiteral(nowIso)} WHERE key = ${sqlLiteral(K2_SNAPSHOT_KEY)} AND ${snapCond('system_settings')};`
  );

  if (injectFaultLastStep) {
    lines.push(`SELECT json('K2_INJECTED_LAST_STEP_FAULT');`);
  }

  const postChecks = [
    `EXISTS (SELECT 1 FROM system_settings WHERE key = ${sqlLiteral(K2_SNAPSHOT_KEY)} AND value = ${sqlLiteral(nextSnapshotJson)} AND updated_at = ${sqlLiteral(nowIso)})`,
  ];
  for (const u of updates) {
    const copyOwnerCond =
      u.expectedCopyOwner === null
        ? 'seller_id IS NULL'
        : `seller_id = ${sqlLiteral(u.expectedCopyOwner)}`;
    postChecks.push(
      `EXISTS (SELECT 1 FROM seller_products WHERE id = ${sqlLiteral(u.id)} AND seller_id = ${sqlLiteral(K2_TARGET_SELLER_ID)} AND description = ${sqlLiteral(u.toDescription)} AND updated_at = ${sqlLiteral(nowIso)} AND deleted_at IS NULL)`
    );
    postChecks.push(
      `EXISTS (SELECT 1 FROM store_products WHERE id = ${sqlLiteral(u.id)} AND description = ${sqlLiteral(u.toDescription)} AND updated_at = ${sqlLiteral(nowIso)} AND ${copyOwnerCond})`
    );
  }

  lines.push(
    `SELECT CASE WHEN ${postChecks.join(' AND ')} THEN 1 ELSE json('K2_ATOMIC_POSTCONDITION_ABORT') END;`
  );

  return `${lines.join('\n')}\n`;
}

function buildTargetArgs(targetSpec) {
  if (targetSpec.localPersistDir) {
    return ['--local', `--persist-to=${targetSpec.localPersistDir}`];
  }
  return ['--remote'];
}

function invokeWranglerCli(wranglerSubArgs) {
  const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', NO_UPDATE_NOTIFIER: '1' };
  delete env.CLOUDFLARE_API_TOKEN;
  const localWranglerBin = path.resolve(process.cwd(), 'node_modules/wrangler/bin/wrangler.js');
  const res = fs.existsSync(localWranglerBin)
    ? spawnSync(process.execPath, [localWranglerBin, ...wranglerSubArgs], {
        env,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 60000,
      })
    : process.platform === 'win32'
      ? spawnSync('cmd', ['/c', 'npx', '-y', 'wrangler', ...wranglerSubArgs], { env, encoding: 'utf8', timeout: 60000 })
      : spawnSync('npx', ['-y', 'wrangler', ...wranglerSubArgs], { env, encoding: 'utf8', timeout: 60000 });
  return res;
}

function runWranglerD1Command(sql, targetSpec) {
  const singleLine = String(sql).replace(/\s+/g, ' ').trim();
  const res = invokeWranglerCli(['d1', 'execute', '47webdanganh', ...buildTargetArgs(targetSpec), '-y', '--json', `--command=${singleLine}`]);
  if (res.status !== 0) {
    throw new Error(`D1 execute failed (exit=${res.status}): ${(res.stderr || res.stdout || '').slice(0, 450)}`);
  }
  const stdout = String(res.stdout || '').trim();
  const idx = stdout.indexOf('[');
  const parsed = JSON.parse(idx >= 0 ? stdout.slice(idx) : stdout);
  return Array.isArray(parsed) ? parsed : [parsed];
}

function runWranglerD1File(sqlContent, targetSpec) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'k2-d1-batch-'));
  const filePath = path.join(tmpDir, 'k2_atomic_batch.sql');
  try {
    fs.writeFileSync(filePath, sqlContent, 'utf8');
    const res = invokeWranglerCli(['d1', 'execute', '47webdanganh', ...buildTargetArgs(targetSpec), '-y', '--json', `--file=${filePath}`]);
    if (res.status !== 0) {
      throw new Error(`D1 batch --file failed (exit=${res.status}): ${(res.stderr || res.stdout || '').slice(0, 450)}`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function writeAndPrintOutput(outputObj, exitMarker, logFileOut) {
  const txt = `${JSON.stringify(outputObj, null, 2)}\n${exitMarker}\n`;
  if (logFileOut) {
    const abs = path.resolve(logFileOut);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, txt, 'utf8');
  }
  process.stdout.write(txt);
}

function runDryRunPreview(targetSpec, logFileOut) {
  const idsSql = K2_DEFAULT_PROPOSALS.map((p) => sqlLiteral(p.id)).join(', ');
  const q1 = `SELECT id, seller_id, name, description, price_core, original_price_core, status, updated_at FROM seller_products WHERE id IN (${idsSql})`;
  const q2 = `SELECT id, seller_id, title, description, current_price, original_price, updated_at FROM store_products WHERE id IN (${idsSql})`;
  const q3 = `SELECT s.updated_at AS snapshot_updated_at, json_extract(j.value, '$.id') AS id, json_extract(j.value, '$.seller_id') AS seller_id, json_extract(j.value, '$.description') AS description, json_extract(j.value, '$.price_core') AS price_core, json_extract(j.value, '$.original_price_core') AS original_price_core FROM system_settings s, json_each(s.value) j WHERE s.key = ${sqlLiteral(K2_SNAPSHOT_KEY)} AND json_extract(j.value, '$.id') IN (${idsSql})`;
  const q4 = `SELECT key, value, updated_at FROM system_settings WHERE key = ${sqlLiteral(K2_CATALOG_EPOCH_KEY)} LIMIT 1`;

  const batchResults = runWranglerD1Command(`${q1}; ${q2}; ${q3}; ${q4}`, targetSpec);
  const r1 = batchResults[0]?.results || [];
  const r2 = batchResults[1]?.results || [];
  const r3 = batchResults[2]?.results || [];
  const r4 = batchResults[3]?.results || [];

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
    target: targetSpec.localPersistDir ? 'LOCAL_ISOLATED_D1' : 'REMOTE_PRODUCTION_D1',
    mutations_executed: 0,
    generated_at_utc: new Date().toISOString(),
    epoch_key: K2_CATALOG_EPOCH_KEY,
    current_epoch: r4[0] || null,
    all_targets_match_expected_state: allMatchExpected,
    note: 'Stage A preview only — production D1 write waits for separate owner approval of exact description wording.',
    targets: previewRows,
  };
  writeAndPrintOutput(output, 'K2_PREVIEW_EXIT=0', logFileOut);
}

function bumpWranglerCatalogEpochAndVerify(targetSpec, nowIso, injectCacheFault = false) {
  if (injectCacheFault) {
    throw new Error('K2_INJECTED_CACHE_BUMP_FAULT');
  }
  const newEpoch = generateEpochToken();
  const upsertSql = `INSERT INTO system_settings (key, value, updated_at) VALUES (${sqlLiteral(K2_CATALOG_EPOCH_KEY)}, ${sqlLiteral(newEpoch)}, ${sqlLiteral(nowIso)}) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`;
  runWranglerD1Command(upsertSql, targetSpec);
  const verifyRows = runWranglerD1Command(
    `SELECT value, updated_at FROM system_settings WHERE key = ${sqlLiteral(K2_CATALOG_EPOCH_KEY)} LIMIT 1`,
    targetSpec
  )[0]?.results || [];
  if (!verifyRows[0] || String(verifyRows[0].value || '') !== newEpoch) {
    throw new Error(
      `EPOCH_READBACK_MISMATCH: expected=${newEpoch} actual=${JSON.stringify(verifyRows[0]?.value ?? null)}`
    );
  }
  return { epochKey: K2_CATALOG_EPOCH_KEY, epochValue: newEpoch, updatedAt: verifyRows[0].updated_at };
}

function runCliRetryCache(targetSpec, logFileOut) {
  const nowIso = new Date().toISOString();
  const info = bumpWranglerCatalogEpochAndVerify(targetSpec, nowIso, false);
  const output = {
    mode: 'RETRY_CACHE_ONLY',
    ok: true,
    target: targetSpec.localPersistDir ? 'LOCAL_ISOLATED_D1' : 'REMOTE_PRODUCTION_D1',
    epochKey: info.epochKey,
    epochValue: info.epochValue,
    updatedAt: info.updatedAt,
    verifiedReadBack: true,
  };
  writeAndPrintOutput(output, 'K2_RETRY_CACHE_EXIT=0', logFileOut);
}

function runCliAtomicMutation(mode, targetSpec, opts, logFileOut) {
  const nowIso = new Date().toISOString();
  const idsSql = K2_DEFAULT_PROPOSALS.map((p) => sqlLiteral(p.id)).join(', ');
  const preReadResults = runWranglerD1Command(
    `SELECT id, seller_id FROM store_products WHERE id IN (${idsSql}); SELECT value, updated_at FROM system_settings WHERE key = ${sqlLiteral(K2_SNAPSHOT_KEY)} LIMIT 1`,
    targetSpec
  );
  const stRows = preReadResults[0]?.results || [];
  const snapRows = preReadResults[1]?.results || [];

  if (!snapRows[0] || typeof snapRows[0].value !== 'string') {
    const out = {
      ok: false,
      mode,
      dataCommitted: false,
      rolledBack: true,
      epochBumped: false,
      error: `SNAPSHOT_MISSING: ${K2_SNAPSHOT_KEY}`,
    };
    writeAndPrintOutput(out, 'K2_MUTATION_EXIT=1', logFileOut);
    process.exit(1);
  }

  const snapRow = snapRows[0];
  if (
    opts.expectedSnapshotUpdatedAt !== null &&
    String(snapRow.updated_at ?? '') !== String(opts.expectedSnapshotUpdatedAt ?? '')
  ) {
    const out = {
      ok: false,
      mode,
      dataCommitted: false,
      rolledBack: true,
      epochBumped: false,
      error: `SNAPSHOT_VERSION_DRIFT: expected=${opts.expectedSnapshotUpdatedAt} actual=${snapRow.updated_at}`,
    };
    writeAndPrintOutput(out, 'K2_MUTATION_EXIT=1', logFileOut);
    process.exit(1);
  }

  const stOwnerMap = new Map(stRows.map((r) => [r.id, r.seller_id ?? null]));
  const updates = K2_DEFAULT_PROPOSALS.map((p) => ({
    id: p.id,
    fromDescription: mode === 'apply' ? p.expectedOldDescription : p.newDescription,
    toDescription: mode === 'apply' ? p.newDescription : p.expectedOldDescription,
    expectedCopyOwner: stOwnerMap.has(p.id) ? stOwnerMap.get(p.id) : null,
  }));

  let nextSnapshotJson;
  try {
    nextSnapshotJson = patchSnapshotDescriptionsOnly(snapRow.value, updates);
  } catch (err) {
    const out = {
      ok: false,
      mode,
      dataCommitted: false,
      rolledBack: true,
      epochBumped: false,
      error: `SNAPSHOT_PRECHECK_FAILED: ${err?.message || err}`,
    };
    writeAndPrintOutput(out, 'K2_MUTATION_EXIT=1', logFileOut);
    process.exit(1);
  }

  // Optional local-only mid-flight fault hooks to prove atomic rollback on real Wrangler D1 `--file`
  if (targetSpec.localPersistDir && opts.injectFault === 'delete-snapshot-midflight') {
    runWranglerD1Command(`DELETE FROM system_settings WHERE key = ${sqlLiteral(K2_SNAPSHOT_KEY)}`, targetSpec);
  } else if (targetSpec.localPersistDir && opts.injectFault === 'concurrent-seller-edit') {
    runWranglerD1Command(
      `UPDATE seller_products SET description = 'concurrent_shop_edit' WHERE id = ${sqlLiteral(K2_DEFAULT_PROPOSALS[1].id)}`,
      targetSpec
    );
  }

  const batchSql = buildK2WranglerBatchSql({
    updates,
    snapUpdatedAt: snapRow.updated_at ?? null,
    nextSnapshotJson,
    nowIso,
    injectFaultLastStep: Boolean(targetSpec.localPersistDir && opts.injectFault === 'last-step'),
  });

  // Milestone 1: Execute atomic D1 batch via `--file`. Any error rolls back ALL tables; do NOT bump cache epoch.
  try {
    runWranglerD1File(batchSql, targetSpec);
  } catch (err) {
    const out = {
      ok: false,
      mode,
      dataCommitted: false,
      rolledBack: true,
      epochBumped: false,
      error: String(err?.message || 'D1 batch aborted and rolled back'),
    };
    writeAndPrintOutput(out, 'K2_MUTATION_EXIT=1', logFileOut);
    process.exit(1);
  }

  // Milestone 2: Data is now committed! Refresh `wcg_catalog_epoch_v1` and verify read-back.
  // If cache bump fails, preserve committed data and instruct caller to run `--retry-cache` ONLY.
  try {
    const epochInfo = bumpWranglerCatalogEpochAndVerify(
      targetSpec,
      nowIso,
      Boolean(targetSpec.localPersistDir && opts.injectFault === 'cache-bump')
    );
    const out = {
      ok: true,
      mode,
      status: 'COMPLETED',
      dataCommitted: true,
      epochKey: epochInfo.epochKey,
      epochBumped: true,
      epochValue: epochInfo.epochValue,
      updatedIds: updates.map((u) => u.id),
      snapshotUpdatedAtBefore: snapRow.updated_at ?? null,
      snapshotUpdatedAtAfter: nowIso,
    };
    writeAndPrintOutput(out, 'K2_MUTATION_EXIT=0', logFileOut);
  } catch (cacheErr) {
    const out = {
      ok: false,
      mode,
      status: 'PENDING_CACHE_REFRESH',
      dataCommitted: true,
      epochKey: K2_CATALOG_EPOCH_KEY,
      epochBumped: false,
      updatedIds: updates.map((u) => u.id),
      cacheWarning: String(cacheErr?.message || 'Cache epoch refresh failed after commit'),
      retryCommand: targetSpec.localPersistDir
        ? `node scripts/update-real-products-descriptions.mjs --retry-cache --d1-local-persist=${targetSpec.localPersistDir}`
        : 'node scripts/update-real-products-descriptions.mjs --retry-cache --remote --confirm-production-stage-b',
    };
    writeAndPrintOutput(out, 'K2_MUTATION_EXIT=3', logFileOut);
    process.exit(3);
  }
}

const isDirectEntry =
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('update-real-products-descriptions.mjs');

if (isDirectEntry) {
  const argv = process.argv.slice(2);
  const isApply = argv.includes('--apply');
  const isRollback = argv.includes('--rollback');
  const isRetryCache = argv.includes('--retry-cache');
  const isApproved = argv.includes('--approved-by-owner');
  const isProdConfirmed = argv.includes('--confirm-production-stage-b');

  const localPersistArg = argv.find((a) => a.startsWith('--d1-local-persist='));
  const localPersistDir = localPersistArg ? localPersistArg.slice('--d1-local-persist='.length).trim() : null;

  const expectedSnapArg = argv.find((a) => a.startsWith('--expected-snapshot-updated-at='));
  const expectedSnapshotUpdatedAt = expectedSnapArg
    ? expectedSnapArg.slice('--expected-snapshot-updated-at='.length)
    : null;

  const injectFaultArg = argv.find((a) => a.startsWith('--inject-fault='));
  const injectFault = injectFaultArg ? injectFaultArg.slice('--inject-fault='.length).trim() : null;

  const logArgIdx = argv.findIndex((a) => a === '--log-file');
  const logFileOut =
    logArgIdx >= 0 && argv[logArgIdx + 1]
      ? argv[logArgIdx + 1]
      : argv.find((a) => a.startsWith('--log-file='))?.slice('--log-file='.length) || null;

  if (injectFault && !localPersistDir) {
    console.error('Refusing --inject-fault without --d1-local-persist (fault injection is strictly for isolated local D1 tests).');
    process.exit(2);
  }

  const modeCount = [isApply, isRollback, isRetryCache].filter(Boolean).length;
  if (modeCount > 1) {
    console.error('Specify at most one action flag among --apply, --rollback, or --retry-cache.');
    process.exit(2);
  }

  if (isApply && !isApproved) {
    console.error('Refusing --apply without explicit --approved-by-owner confirmation (Stage B requires owner wording sign-off).');
    process.exit(2);
  }

  if ((isApply || isRollback || isRetryCache) && !localPersistDir && !isProdConfirmed) {
    console.error(
      'Refusing remote production D1 mutation under Stage A / Choice 1B without explicit --confirm-production-stage-b.'
    );
    process.exit(2);
  }

  const targetSpec = { localPersistDir };

  if (isRetryCache) {
    runCliRetryCache(targetSpec, logFileOut);
  } else if (isApply) {
    runCliAtomicMutation('apply', targetSpec, { expectedSnapshotUpdatedAt, injectFault }, logFileOut);
  } else if (isRollback) {
    runCliAtomicMutation('rollback', targetSpec, { expectedSnapshotUpdatedAt, injectFault }, logFileOut);
  } else {
    runDryRunPreview(targetSpec, logFileOut);
  }
}
