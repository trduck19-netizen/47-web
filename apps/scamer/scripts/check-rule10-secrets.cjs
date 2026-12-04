#!/usr/bin/env node
/**
 * Scamer Rule 10 Security Scanner (Zero Secrets in Code & Working Tree)
 */
const fs = require('node:fs');
const path = require('node:path');

const APP_ROOT = path.resolve(__dirname, '..');
const IGNORED = new Set(['node_modules', 'dist', '.wrangler', '.vite', '.git']);
const BIN_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.svg', '.woff', '.woff2', '.sqlite', '.db']);

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.isDirectory()) {
      if (!IGNORED.has(ent.name)) out.push(...walk(path.join(dir, ent.name)));
    } else if (ent.isFile()) {
      if (!BIN_EXTS.has(path.extname(ent.name).toLowerCase())) out.push(path.join(dir, ent.name));
    }
  }
  return out;
}

const CHECKS = [
  { name: 'scamer_live_key', regex: /scm_live_[0-9a-f]{32}/ },
  { name: 'wcg_live_key', regex: /wcg_[a-z]+_[0-9a-f]{32}/ },
  { name: 'telegram_token', regex: /[0-9]{8,10}:[A-Za-z0-9_-]{35}/ },
  { name: 'private_key', regex: /BEGIN (RSA |OPENSSH |EC )?PRIVATE KEY/ },
];

const files = walk(APP_ROOT);
let violations = 0;
console.log(`Scamer Rule 10 Scan UTC=${new Date().toISOString()} files=${files.length}`);

for (const chk of CHECKS) {
  const hits = [];
  for (const abs of files) {
    const rel = path.relative(APP_ROOT, abs).replace(/\\/g, '/');
    const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (chk.regex.test(lines[i])) {
        hits.push(`${rel}:${i + 1}`);
      }
    }
  }
  violations += hits.length;
  console.log(`  ${chk.name} -> ${hits.length} matches`);
  for (const h of hits.slice(0, 10)) console.log(`    MATCH: ${h}`);
}

console.log(`TOTAL_VIOLATIONS=${violations}`);
if (violations > 0) process.exit(1);
console.log('RULE10_DONE');
