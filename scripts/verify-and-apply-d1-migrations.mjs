/**
 * D1 Migration Applier & Verifier (Proactive Deploy Gate)
 *
 * Inspects PRAGMA table_info / sqlite_master / schema_migrations on Cloudflare D1
 * (either --local --persist-to=<dir> or --remote) in 3 fast batched Wrangler calls
 * and idempotently applies any missing DDL for Migration 0063_trust_reputation_system_v1.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const isLocal = args.includes('--local');
const persistArg = args.find((a) => a.startsWith('--persist-to='));
const logOutArg = args.find((a) => a.startsWith('--log='));
const ROOT_DIR = process.cwd();

function executeD1Batch({ sql, filePath }) {
  const wranglerArgs = ['-y', 'wrangler', 'd1', 'execute', '47webdanganh'];
  if (isLocal) {
    wranglerArgs.push('--local');
    if (persistArg) wranglerArgs.push(persistArg);
  } else {
    wranglerArgs.push('--remote');
  }
  wranglerArgs.push('-y', '--json');
  if (filePath) {
    wranglerArgs.push(`--file=${filePath}`);
  } else {
    const singleLine = String(sql || '').replace(/\s+/g, ' ').trim();
    wranglerArgs.push(`--command=${singleLine}`);
  }

  const res =
    process.platform === 'win32'
      ? spawnSync('cmd', ['/c', 'npx', ...wranglerArgs], { cwd: ROOT_DIR, encoding: 'utf8', timeout: 60000 })
      : spawnSync('npx', wranglerArgs, { cwd: ROOT_DIR, encoding: 'utf8', timeout: 60000 });

  if (res.status !== 0) {
    throw new Error(`D1 execute failed: ${res.stderr || res.stdout}`);
  }
  const stdout = String(res.stdout || '').trim();
  const parsed = JSON.parse(stdout);
  return Array.isArray(parsed) ? parsed : [parsed];
}

function main() {
  const lines = [];
  const log = (msg) => {
    console.log(msg);
    lines.push(msg);
  };

  log(`[D1-MIGRATE-VERIFY] Mode=${isLocal ? 'LOCAL' : 'REMOTE'} UTC=${new Date().toISOString()}`);

  // 1. Inspect current schema in a single D1 call
  const inspectRes = executeD1Batch({
    sql: `
      CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, executed_at TEXT DEFAULT (datetime('now')));
      SELECT name FROM sqlite_master WHERE type = 'table';
      PRAGMA table_info(members);
      PRAGMA table_info(sellers);
    `,
  });

  const tableSet = new Set((inspectRes[1]?.results || []).map((r) => String(r.name || '')));
  if (!tableSet.has('members')) {
    throw new Error('Core table members does not exist yet in target D1.');
  }

  const memberCols = new Set((inspectRes[2]?.results || []).map((r) => String(r.name || '')));
  const sellerCols = new Set((inspectRes[3]?.results || []).map((r) => String(r.name || '')));
  const statementsToApply = [];

  if (!memberCols.has('trust_score')) {
    statementsToApply.push(`ALTER TABLE members ADD COLUMN trust_score INTEGER NOT NULL DEFAULT 70;`);
  }
  if (!memberCols.has('trust_updated_at')) {
    statementsToApply.push(`ALTER TABLE members ADD COLUMN trust_updated_at TEXT NOT NULL DEFAULT '';`);
  }
  if (tableSet.has('sellers') && !sellerCols.has('reputation_updated_at')) {
    statementsToApply.push(`ALTER TABLE sellers ADD COLUMN reputation_updated_at TEXT NOT NULL DEFAULT '';`);
  }
  if (tableSet.has('sellers') && !sellerCols.has('holiday_opt_in')) {
    statementsToApply.push(`ALTER TABLE sellers ADD COLUMN holiday_opt_in INTEGER NOT NULL DEFAULT 0;`);
  }
  if (tableSet.has('sellers') && !sellerCols.has('holiday_fx_enabled')) {
    statementsToApply.push(`ALTER TABLE sellers ADD COLUMN holiday_fx_enabled INTEGER NOT NULL DEFAULT 1;`);
  }
  if (tableSet.has('sellers') && !sellerCols.has('holiday_preset')) {
    statementsToApply.push(`ALTER TABLE sellers ADD COLUMN holiday_preset TEXT NOT NULL DEFAULT '';`);
  }
  if (!tableSet.has('trust_score_logs')) {
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS trust_score_logs (
      id TEXT PRIMARY KEY,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      delta INTEGER NOT NULL,
      score_before INTEGER NOT NULL,
      score_after INTEGER NOT NULL,
      reason_code TEXT NOT NULL,
      reason_text TEXT NOT NULL DEFAULT '',
      counterparty_id TEXT NOT NULL DEFAULT '',
      ref_type TEXT DEFAULT NULL,
      ref_id TEXT DEFAULT NULL,
      actor_id TEXT DEFAULT NULL,
      idempotency_key TEXT UNIQUE DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`);
  }
  statementsToApply.push(
    `CREATE INDEX IF NOT EXISTS idx_tsl_entity_time ON trust_score_logs(entity_type, entity_id, created_at DESC);`,
    `CREATE INDEX IF NOT EXISTS idx_tsl_pair_cap ON trust_score_logs(entity_type, entity_id, counterparty_id, reason_code, created_at);`
  );
  if (tableSet.has('sellers')) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0063_trust_reputation_system_v1');`);
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0064_storefront_holiday_themes_v1');`);
  }

  // 2. Apply all missing DDL cleanly via temporary SQL file (immune to CLI quoting limits)
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wcg-mig-apply-'));
  try {
    const sqlPath = path.join(tmpDir, 'apply_0063.sql');
    fs.writeFileSync(sqlPath, `${statementsToApply.join('\n')}\n`, 'utf8');
    executeD1Batch({ filePath: sqlPath });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 3. Verify post-migration state in a single D1 call
  const verifyRes = executeD1Batch({
    sql: `
      PRAGMA table_info(members);
      PRAGMA table_info(sellers);
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'trust_score_logs';
      SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'trust_score_logs';
      SELECT COUNT(*) AS total,
        MAX(CASE WHEN id = '0063_trust_reputation_system_v1' THEN 1 ELSE 0 END) AS has_0063,
        MAX(CASE WHEN id = '0064_storefront_holiday_themes_v1' THEN 1 ELSE 0 END) AS has_0064
      FROM schema_migrations;
    `,
  });

  const postMemberCols = new Set((verifyRes[0]?.results || []).map((r) => String(r.name || '')));
  const postSellerCols = new Set((verifyRes[1]?.results || []).map((r) => String(r.name || '')));
  const hasTrustLogsTable = (verifyRes[2]?.results || []).length === 1;
  const idxNames = (verifyRes[3]?.results || []).map((r) => String(r.name || ''));
  const totalMigrations = Number(verifyRes[4]?.results?.[0]?.total || 0);
  const has0063 = Number(verifyRes[4]?.results?.[0]?.has_0063 || 0) === 1;
  const has0064 = Number(verifyRes[4]?.results?.[0]?.has_0064 || 0) === 1;

  const hasMemberTrustScore = postMemberCols.has('trust_score');
  const hasMemberTrustUpdatedAt = postMemberCols.has('trust_updated_at');
  const hasSellerRepUpdatedAt = !tableSet.has('sellers') || postSellerCols.has('reputation_updated_at');
  const hasSellerHolidayCols =
    !tableSet.has('sellers') ||
    (postSellerCols.has('holiday_opt_in') &&
      postSellerCols.has('holiday_fx_enabled') &&
      postSellerCols.has('holiday_preset'));

  log(`PASS | members.trust_score=${hasMemberTrustScore} members.trust_updated_at=${hasMemberTrustUpdatedAt}`);
  log(`PASS | sellers.reputation_updated_at=${hasSellerRepUpdatedAt} sellers.holiday_cols=${hasSellerHolidayCols}`);
  log(`PASS | trust_score_logs=${hasTrustLogsTable} indexes=${idxNames.filter((n) => n.startsWith('idx_tsl_')).join(',')}`);
  log(`PASS | schema_migrations total=${totalMigrations} has_0063=${has0063} has_0064=${has0064}`);

  if (
    !hasMemberTrustScore ||
    !hasMemberTrustUpdatedAt ||
    !hasSellerRepUpdatedAt ||
    !hasSellerHolidayCols ||
    !hasTrustLogsTable ||
    (tableSet.has('sellers') && (!has0063 || !has0064))
  ) {
    throw new Error('Post-migration verification failed: required 0063/0064 columns/table/record missing.');
  }

  if (logOutArg) {
    const outPath = path.resolve(ROOT_DIR, logOutArg.slice('--log='.length));
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${lines.join('\n')}\n`, 'utf8');
  }
}

main();
