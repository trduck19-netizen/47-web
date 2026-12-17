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

const IGNORED_FILE_BASENAMES = [
  /^\.env(?:\..+)?$/i,
  /^\.dev\.vars(?:\..+)?$/i,
];

const SAFE_PLACEHOLDER_RE = /^(?:wcg_sample_0{16,}|whsec_sample_0{16,}|wcg_(?:[a-z]+_)+CHANGE_ME|whsec_CHANGE_ME|YOUR_SELLER_API_KEY)$/;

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
        if (ent.name === 'scratch' && dir === ROOT_DIR) continue;
        if (!IGNORED_DIRS.has(ent.name)) {
          stack.push(path.join(dir, ent.name));
        }
        continue;
      }
      if (!ent.isFile()) continue;
      if (IGNORED_FILE_BASENAMES.some((re) => re.test(ent.name))) continue;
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
    pattern: 'wcg_(?:[a-z]+_)+[0-9a-fA-F]{24,}',
    regex: /wcg_(?:[a-z]+_)+[0-9a-fA-F]{24,}/g,
    dirs: ['functions', 'src'],
  },
  {
    name: 'webhook_signing_secret_pattern',
    pattern: 'whsec_[A-Za-z0-9_-]{24,}',
    regex: /whsec_[A-Za-z0-9_-]{24,}/g,
    dirs: ['functions', 'src'],
  },
  {
    name: 'telegram_bot_token_pattern',
    pattern: '[0-9]{8,10}:[A-Za-z0-9_-]{35}',
    regex: /[0-9]{8,10}:[A-Za-z0-9_-]{35}/g,
    dirs: ['functions', 'src'],
  },
  {
    name: 'private_key_block_pattern',
    pattern: 'BEGIN (RSA |OPENSSH |EC )?PRIVATE KEY',
    regex: /BEGIN (RSA |OPENSSH |EC )?PRIVATE KEY/g,
    dirs: ['.'],
  },
];

function redactSecretToken(token) {
  if (!token || token.length <= 12) return '***REDACTED***';
  return `${token.slice(0, 8)}***REDACTED***`;
}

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
        const lineText = lines[i];
        chk.regex.lastIndex = 0;
        const foundTokens = [];
        let m;
        while ((m = chk.regex.exec(lineText)) !== null) {
          if (!SAFE_PLACEHOLDER_RE.test(m[0])) {
            foundTokens.push(m[0]);
          }
        }
        if (foundTokens.length > 0) {
          const maskedLine = lineText.replace(chk.regex, (tok) =>
            SAFE_PLACEHOLDER_RE.test(tok) ? tok : redactSecretToken(tok)
          );
          matches.push(`${file.rel}:${i + 1}:${maskedLine}`);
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
