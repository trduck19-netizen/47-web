#!/usr/bin/env node
/**
 * scripts/export-d1-schema.mjs
 *
 * Exports the authoritative DDL-only schema snapshot (`CREATE TABLE`, `CREATE INDEX`,
 * `CREATE TRIGGER`, `CREATE VIEW` — ZERO row data, ZERO secrets) directly from
 * `sqlite_master` on remote Cloudflare D1 (`47webdanganh` by default) into
 * `schema/d1_prod_schema.sql`, then validates it on `node:sqlite` (`DatabaseSync(':memory:')`).
 *
 * Usage:
 *   node scripts/export-d1-schema.mjs [--db=47webdanganh] [--out=schema/d1_prod_schema.sql]
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

function parseArg(argv, prefix, fallback) {
  const hit = argv.find((a) => a.startsWith(`${prefix}=`));
  return hit ? hit.slice(prefix.length + 1) : fallback;
}

function main() {
  const argv = process.argv.slice(2);
  const dbName = parseArg(argv, '--db', '47webdanganh');
  const outRel = parseArg(argv, '--out', 'schema/d1_prod_schema.sql');
  const outPath = path.resolve(process.cwd(), outRel);

  const query =
    "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%' ORDER BY CASE type WHEN 'table' THEN 1 WHEN 'index' THEN 2 WHEN 'trigger' THEN 3 WHEN 'view' THEN 4 ELSE 5 END, name ASC;";

  const childEnv = { ...process.env };
  // Use Wrangler OAuth session locally so D1 read succeeds even if CLOUDFLARE_API_TOKEN is Queue-scoped
  delete childEnv.CLOUDFLARE_API_TOKEN;

  const localWrangler = path.resolve(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  const res = fs.existsSync(localWrangler)
    ? spawnSync(
        process.execPath,
        [localWrangler, 'd1', 'execute', dbName, '--remote', '-y', '--json', `--command=${query}`],
        {
          cwd: process.cwd(),
          encoding: 'utf8',
          env: childEnv,
          maxBuffer: 32 * 1024 * 1024,
          timeout: 45000,
        }
      )
    : spawnSync(
        process.platform === 'win32' ? 'cmd.exe' : 'npx',
        process.platform === 'win32'
          ? ['/d', '/s', '/c', `npx -y wrangler d1 execute ${dbName} --remote -y --command "${query}" --json`]
          : ['-y', 'wrangler', 'd1', 'execute', dbName, '--remote', '-y', `--command=${query}`, '--json'],
        {
          cwd: process.cwd(),
          encoding: 'utf8',
          env: childEnv,
          maxBuffer: 32 * 1024 * 1024,
          timeout: 45000,
        }
      );

  if (res.status !== 0) {
    console.error('[export-d1-schema] Failed to query remote D1 sqlite_master:', res.stderr || res.stdout);
    process.exit(1);
  }

  const jsonStart = res.stdout.indexOf('[');
  if (jsonStart < 0) {
    console.error('[export-d1-schema] Unexpected Wrangler JSON output:', res.stdout);
    process.exit(1);
  }

  const parsed = JSON.parse(res.stdout.slice(jsonStart));
  const rows = parsed?.[0]?.results || [];
  if (!Array.isArray(rows) || rows.length === 0) {
    console.error('[export-d1-schema] 0 schema objects returned from remote D1.');
    process.exit(1);
  }

  // Order tables so any FK parent tables appear cleanly (PRAGMA foreign_keys = OFF during bootstrap)
  const tables = rows.filter((r) => r.type === 'table');
  const indexes = rows.filter((r) => r.type === 'index');
  const others = rows.filter((r) => r.type !== 'table' && r.type !== 'index');

  const ddlBlocks = [
    `-- ============================================================================`,
    `-- Authoritative Cloudflare D1 Production Schema Snapshot (DDL ONLY — ZERO DATA)`,
    `-- Database: ${dbName} | Tables: ${tables.length} | Indexes: ${indexes.length}`,
    `-- Generated via: node scripts/export-d1-schema.mjs`,
    `-- ============================================================================`,
    `PRAGMA foreign_keys = OFF;`,
    ``,
    `-- [1] TABLES (${tables.length})`,
    ...tables.map((t) => `${String(t.sql).trim().replace(/;+\s*$/, '')};`),
    ``,
    `-- [2] INDEXES (${indexes.length})`,
    ...indexes.map((idx) => `${String(idx.sql).trim().replace(/;+\s*$/, '')};`),
  ];

  if (others.length > 0) {
    ddlBlocks.push(``, `-- [3] TRIGGERS & VIEWS (${others.length})`);
    for (const o of others) {
      ddlBlocks.push(`${String(o.sql).trim().replace(/;+\s*$/, '')};`);
    }
  }

  ddlBlocks.push(``, `PRAGMA foreign_keys = ON;`, ``);
  const fullSql = ddlBlocks.join('\n');

  // Verify 100% compatibility on real Node SQLite C-engine before writing
  const memDb = new DatabaseSync(':memory:');
  memDb.exec(fullSql);
  const verifyTables = memDb
    .prepare("SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .get();
  memDb.close();

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, fullSql, 'utf8');

  console.log(
    JSON.stringify({
      ok: true,
      database: dbName,
      output: outRel,
      tablesExported: tables.length,
      indexesExported: indexes.length,
      verifiedInMemoryTables: Number(verifyTables?.cnt || 0),
      bytes: Buffer.byteLength(fullSql, 'utf8'),
    })
  );
}

main();
