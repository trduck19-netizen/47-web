#!/usr/bin/env node
/**
 * Repository guard: enforces English-first codebase with zero Vietnamese diacritics
 * outside the 9 user-facing Vietnamese locale pack files (PLAN-01 v2 Option Pa A + PLAN-07 + PLAN-10).
 *
 * Usage:
 *   node scripts/check-no-vietnamese.mjs
 *   node scripts/check-no-vietnamese.mjs --scope=functions,src
 *   node scripts/check-no-vietnamese.mjs --summary
 *   node scripts/check-no-vietnamese.mjs --json
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = process.cwd();

// Vietnamese diacritic character class defined strictly via Unicode escapes
// so this guard script itself passes with zero literal Vietnamese characters.
const VI_DIACRITIC_RE =
  /[\u00c0-\u00c3\u00c8-\u00ca\u00cc-\u00cd\u00d2-\u00d5\u00d9-\u00da\u00dd\u00e0-\u00e3\u00e8-\u00ea\u00ec-\u00ed\u00f2-\u00f5\u00f9-\u00fa\u00fd\u0102-\u0103\u0110-\u0111\u0128-\u0129\u0168-\u0169\u01a0-\u01a1\u01af-\u01b0\u1ea0-\u1ef9]/;

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  '.wrangler',
  '.cf',
  '.vite',
  'coverage',
  'android',
  'scratch',
  '__pycache__',
]);

// Local secret / credential files excluded by .gitignore must never be opened or echoed to stdout (Rule 10).
const IGNORED_SECRET_FILE_RE =
  /(?:^|\/)(?:\.env(?:\.[^/]+)?|\.dev\.vars(?:\.[^/]+)?|\.test_vault\.[^/]+\.json|[^/]+\.(?:secret|pem|key|cert|pfx))$/i;
const ALLOWED_EXAMPLE_FILES = new Set(['.env.example', '.test_vault.example.json']);

function isIgnoredLocalSecret(rel) {
  const norm = rel.replace(/\\/g, '/');
  if (ALLOWED_EXAMPLE_FILES.has(norm)) return false;
  return IGNORED_SECRET_FILE_RE.test(norm);
}

const BINARY_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.ico',
  '.woff',
  '.woff2',
  '.ttf',
  '.eot',
  '.otf',
  '.pdf',
  '.zip',
  '.gz',
  '.tar',
  '.mp4',
  '.webm',
  '.mp3',
  '.wav',
  '.db',
  '.sqlite',
  '.sqlite3',
  '.wasm',
  '.bin',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.avif',
  '.pyc',
]);

// Upstream third-party font/icon metadata catalogs containing European/Yoruba designer names
// and French icon tags (not Vietnamese copy), excluded separately from ALLOWED_VI_LOCALE_FILES.
const IGNORED_UPSTREAM_CATALOG_FILES = new Set([
  '.agents/skills/ui-ux-pro-max/data/google-font-licenses.json',
  '.agents/skills/ui-ux-pro-max/data/google-fonts.csv',
  '.agents/skills/ui-ux-pro-max/data/phosphor-icons-upstream.json',
]);

// Option Pa A + PLAN-07 + PLAN-10 allowlist: 9 user-facing Vietnamese locale packs preserved for /vi/ storefront, portals, Guide Portal & Telegram Bot.
const ALLOWED_VI_LOCALE_FILES = new Set([
  'src/locales/vi.json',
  'src/locales/packs/storefront-vi.json',
  'src/locales/packs/seller-vi.json',
  'src/locales/packs/guide-vi.json',
  'src/locales/packs/admin-core-vi.json',
  'src/locales/packs/admin-growth-vi.json',
  'src/locales/packs/admin-ops-vi.json',
  'src/locales/packs/admin-ops-b-vi.json',
  'functions/locales/telegram-bot-vi.json',
]);

function normalizeRel(absPath) {
  return path.relative(REPO_ROOT, absPath).replace(/\\/g, '/');
}

function collectFiles(targetPath, out) {
  if (!fs.existsSync(targetPath)) return;
  const stat = fs.statSync(targetPath);
  if (stat.isFile()) {
    const rel = normalizeRel(targetPath);
    if (ALLOWED_VI_LOCALE_FILES.has(rel)) return;
    if (IGNORED_UPSTREAM_CATALOG_FILES.has(rel)) return;
    if (isIgnoredLocalSecret(rel)) return;
    const ext = path.extname(rel).toLowerCase();
    if (BINARY_EXTS.has(ext)) return;
    out.push(rel);
    return;
  }
  if (!stat.isDirectory()) return;
  const entries = fs.readdirSync(targetPath, { withFileTypes: true });
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    collectFiles(path.join(targetPath, entry.name), out);
  }
}

function collectGitVisibleFiles(out) {
  const res = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 25 * 1024 * 1024,
  });
  if (res.status !== 0 || typeof res.stdout !== 'string') return false;
  const entries = res.stdout.split('\0').filter(Boolean);
  for (const raw of entries) {
    const rel = raw.replace(/\\/g, '/');
    if (ALLOWED_VI_LOCALE_FILES.has(rel)) continue;
    if (IGNORED_UPSTREAM_CATALOG_FILES.has(rel)) continue;
    if (isIgnoredLocalSecret(rel)) continue;
    const segments = rel.split('/');
    if (segments.some((seg) => IGNORED_DIRS.has(seg))) continue;
    const ext = path.extname(rel).toLowerCase();
    if (BINARY_EXTS.has(ext)) continue;
    const abs = path.join(REPO_ROOT, rel);
    try {
      if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
    } catch {
      continue;
    }
    out.push(rel);
  }
  return true;
}

const args = process.argv.slice(2);
const asJson = args.includes('--json');
const asSummary = args.includes('--summary');
const scopeArg = args.find((a) => a.startsWith('--scope='));
const maxListArg = args.find((a) => a.startsWith('--max-list='));
const maxList = maxListArg ? Number.parseInt(maxListArg.slice('--max-list='.length), 10) || 40 : 40;

const targets = scopeArg
  ? scopeArg
      .slice('--scope='.length)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => path.resolve(REPO_ROOT, s))
  : [REPO_ROOT];

const filesToScan = [];
if (!scopeArg && collectGitVisibleFiles(filesToScan)) {
  // Respect .gitignore automatically on developer workstations (skipping local secrets & scratch/)
} else {
  for (const target of targets) {
    collectFiles(target, filesToScan);
  }
}
filesToScan.sort();

const violations = [];
let totalMatchingLines = 0;
const byBucket = {};

for (const rel of filesToScan) {
  const abs = path.join(REPO_ROOT, rel);
  let buf;
  try {
    buf = fs.readFileSync(abs);
  } catch {
    continue;
  }
  // Skip binary files containing NUL bytes
  if (buf.includes(0)) continue;
  const text = buf.toString('utf8').normalize('NFC');
  if (!VI_DIACRITIC_RE.test(text)) continue;

  const lines = text.split(/\r?\n/);
  const matchedLines = [];
  for (let i = 0; i < lines.length; i++) {
    if (VI_DIACRITIC_RE.test(lines[i])) {
      matchedLines.push({ line: i + 1, preview: lines[i].trim().slice(0, 120) });
    }
  }
  if (matchedLines.length > 0) {
    totalMatchingLines += matchedLines.length;
    violations.push({ file: rel, count: matchedLines.length, sample: matchedLines.slice(0, 3) });
    const top = rel.includes('/') ? rel.split('/')[0] : '(root)';
    if (!byBucket[top]) byBucket[top] = { files: 0, lines: 0 };
    byBucket[top].files += 1;
    byBucket[top].lines += matchedLines.length;
  }
}

const result = {
  ok: violations.length === 0,
  scannedFiles: filesToScan.length,
  violatingFiles: violations.length,
  violatingLines: totalMatchingLines,
  allowlistedViLocalePacks: ALLOWED_VI_LOCALE_FILES.size,
  buckets: byBucket,
};

if (asJson) {
  console.log(JSON.stringify({ ...result, violations: asSummary ? undefined : violations }, null, 2));
} else if (violations.length === 0) {
  console.log(
    `[check:no-vietnamese] PASS scannedFiles=${result.scannedFiles} violatingFiles=0 violatingLines=0 allowlistedViLocalePacks=${result.allowlistedViLocalePacks}`
  );
} else {
  console.error(
    `[check:no-vietnamese] FAIL scannedFiles=${result.scannedFiles} violatingFiles=${result.violatingFiles} violatingLines=${result.violatingLines}`
  );
  if (asSummary) {
    for (const [bucket, info] of Object.entries(byBucket).sort((a, b) => b[1].lines - a[1].lines)) {
      console.error(`  - ${bucket}: ${info.files} files (${info.lines} lines)`);
    }
  } else {
    for (const v of violations.slice(0, maxList)) {
      const first = v.sample[0];
      console.error(`  - ${v.file}:${first.line} (${v.count} lines) -> ${first.preview}`);
    }
    if (violations.length > maxList) {
      console.error(`  ... and ${violations.length - maxList} more files`);
    }
  }
}

process.exitCode = violations.length === 0 ? 0 : 1;
