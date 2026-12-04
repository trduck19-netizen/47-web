#!/usr/bin/env node
/**
 * Apply and verify D1 migrations for scamer-db (local or remote).
 * Uses Wrangler OAuth cleanly when CLOUDFLARE_API_TOKEN lacks D1 permissions.
 * Safely checks exit code on --file execution and verifies schema with a clean JSON query.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');
const MIGRATIONS_DIR = path.join(APP_ROOT, 'migrations');
const DB_NAME = 'scamer-db';

const args = process.argv.slice(2);
const isRemote = args.includes('--remote');
const modeFlag = isRemote ? '--remote' : '--local';
const logArg = args.find((a) => a.startsWith('--log='));
const logPath = logArg ? path.resolve(APP_ROOT, logArg.slice(6)) : null;

const logLines = [];
function log(msg) {
  console.log(msg);
  logLines.push(msg);
}

function runWrangler(wranglerArgs) {
  const env = { ...process.env };
  // On this machine, CLOUDFLARE_API_TOKEN may be Pages-scoped; Wrangler OAuth handles D1 cleanly
  if (isRemote && env.CLOUDFLARE_API_TOKEN && !args.includes('--keep-token')) {
    delete env.CLOUDFLARE_API_TOKEN;
  }
  return execFileSync('cmd.exe', ['/c', 'npx', 'wrangler', ...wranglerArgs], {
    cwd: APP_ROOT,
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function main() {
  log(`[scamer-d1] Starting migration check (${modeFlag}) UTC=${new Date().toISOString()}`);
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  // Discover already-applied migration IDs so ALTER TABLE migrations stay 100% idempotent
  const appliedIds = new Set();
  try {
    const existingRaw = runWrangler([
      'd1',
      'execute',
      DB_NAME,
      modeFlag,
      '--yes',
      '--json',
      '--command=SELECT id FROM schema_migrations;',
    ]);
    const eStart = existingRaw.indexOf('[');
    const eParsed = JSON.parse(eStart >= 0 ? existingRaw.slice(eStart) : existingRaw);
    for (const r of eParsed?.[0]?.results || []) {
      if (r?.id) appliedIds.add(String(r.id));
    }
  } catch {
    // First-time cold database before 0001 creates schema_migrations
  }

  for (const file of files) {
    const migId = file.replace(/\.sql$/i, '');
    if (appliedIds.has(migId)) {
      log(`[scamer-d1] Skipping already-applied ${file} (${modeFlag})`);
      continue;
    }
    const abs = path.join(MIGRATIONS_DIR, file);
    log(`[scamer-d1] Applying ${file} (${modeFlag})...`);
    const out = runWrangler(['d1', 'execute', DB_NAME, modeFlag, '--yes', `--file=${abs}`]);
    log(`[scamer-d1] Applied ${file} OK (${out.length} bytes output)`);
  }

  // Separate clean JSON verification query (avoids Wrangler progress output pollution)
  const verifyRaw = runWrangler([
    'd1',
    'execute',
    DB_NAME,
    modeFlag,
    '--yes',
    '--json',
    '--command=SELECT id, executed_at FROM schema_migrations ORDER BY id ASC;',
  ]);
  const jsonStart = verifyRaw.indexOf('[');
  const parsed = JSON.parse(jsonStart >= 0 ? verifyRaw.slice(jsonStart) : verifyRaw);
  const rows = parsed?.[0]?.results || [];

  const tablesRaw = runWrangler([
    'd1',
    'execute',
    DB_NAME,
    modeFlag,
    '--yes',
    '--json',
    "--command=SELECT COUNT(*) AS table_count FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%';",
  ]);
  const tStart = tablesRaw.indexOf('[');
  const tParsed = JSON.parse(tStart >= 0 ? tablesRaw.slice(tStart) : tablesRaw);
  const tableCount = Number(tParsed?.[0]?.results?.[0]?.table_count || 0);

  const banksRaw = runWrangler([
    'd1',
    'execute',
    DB_NAME,
    modeFlag,
    '--yes',
    '--json',
    '--command=SELECT COUNT(*) AS bank_aliases FROM bank_alias_map;',
  ]);
  const bStart = banksRaw.indexOf('[');
  const bParsed = JSON.parse(bStart >= 0 ? banksRaw.slice(bStart) : banksRaw);
  const bankAliases = Number(bParsed?.[0]?.results?.[0]?.bank_aliases || 0);

  log(
    `[scamer-d1] VERIFIED: migrations=${rows.length}/${files.length}, tables=${tableCount}, bank_aliases=${bankAliases}`
  );
  for (const r of rows) {
    log(`  - ${r.id} (${r.executed_at})`);
  }

  if (logPath) {
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.writeFileSync(logPath, logLines.join('\n') + '\n', 'utf8');
  }
}

try {
  main();
} catch (err) {
  console.error('[scamer-d1] FAILED:', err?.stderr || err?.message || err);
  process.exit(1);
}
