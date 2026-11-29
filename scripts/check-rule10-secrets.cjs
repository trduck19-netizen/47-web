#!/usr/bin/env node
/**
 * Rule 10 Security Scanner (Zero Secrets in Code & Working Tree)
 * Scans tracked AND untracked files directly via Node.js fs so it works both
 * inside a git checkout and in an exported tarball without `.git`.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = process.cwd();
const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  '.wrangler',
  '.vite',
  'android',
  'ios',
]);

const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.svg', '.avif',
  '.woff', '.woff2', '.ttf', '.eot', '.otf',
  '.mp3', '.mp4', '.webm', '.wav', '.ogg',
  '.zip', '.gz', '.tar', '.7z', '.pdf', '.wasm', '.sqlite', '.sqlite3', '.db',
]);

function walkFiles(relStartDir) {
  const startAbs = path.join(ROOT_DIR, relStartDir);
  if (!fs.existsSync(startAbs)) return [];
  const out = [];
  const stack = [startAbs];
  while (stack.length > 0) {
    const dir = stack.pop();
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const ent of entries) {
      if (ent.isDirectory()) {
        if (!IGNORED_DIRS.has(ent.name)) {
          stack.push(path.join(dir, ent.name));
        }
        continue;
      }
      if (!ent.isFile()) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (BINARY_EXTS.has(ext)) continue;
      const abs = path.join(dir, ent.name);
      const rel = path.relative(ROOT_DIR, abs).replace(/\\/g, '/');
      out.push({ abs, rel });
    }
  }
  out.sort((a, b) => a.rel.localeCompare(b.rel));
  return out;
}

const CHECKS = [
  {
    name: 'internal_api_key_pattern',
    pattern: 'wcg_[a-z]+_[0-9a-f]{32}',
    regex: /wcg_[a-z]+_[0-9a-f]{32}/,
    dirs: ['functions', 'src'],
  },
  {
    name: 'telegram_bot_token_pattern',
    pattern: '[0-9]{8,10}:[A-Za-z0-9_-]{35}',
    regex: /[0-9]{8,10}:[A-Za-z0-9_-]{35}/,
    dirs: ['functions', 'src'],
  },
  {
    name: 'private_key_block_pattern',
    pattern: 'BEGIN (RSA |OPENSSH |EC )?PRIVATE KEY',
    regex: /BEGIN (RSA |OPENSSH |EC )?PRIVATE KEY/,
    dirs: ['.'],
  },
];

const fileCache = new Map();
function getLines(absPath) {
  let cached = fileCache.get(absPath);
  if (!cached) {
    try {
      const content = fs.readFileSync(absPath, 'utf8');
      cached = content.split(/\r?\n/);
    } catch {
      cached = [];
    }
    fileCache.set(absPath, cached);
  }
  return cached;
}

let totalViolations = 0;

console.log(`Rule 10 Security Scan UTC=${new Date().toISOString()}`);

for (const chk of CHECKS) {
  const seen = new Set();
  const matches = [];
  for (const dir of chk.dirs) {
    for (const file of walkFiles(dir)) {
      if (seen.has(file.rel)) continue;
      seen.add(file.rel);
      const lines = getLines(file.abs);
      for (let i = 0; i < lines.length; i++) {
        if (chk.regex.test(lines[i])) {
          matches.push(`${file.rel}:${i + 1}:${lines[i]}`);
        }
      }
    }
  }

  totalViolations += matches.length;
  console.log(`${chk.pattern} -> ${matches.length} matches`);
  for (const line of matches.slice(0, 20)) {
    console.log(`  MATCH: ${line.slice(0, 120)}`);
  }
}

console.log(`TOTAL_VIOLATIONS=${totalViolations}`);
console.log(totalViolations === 0 ? 'RULE10_DONE' : 'RULE10_FAILED');

if (totalViolations > 0) {
  process.exit(1);
}
