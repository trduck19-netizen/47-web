#!/usr/bin/env node
/**
 * Scamer Rule 12 Automated i18n Guard Scanner
 * Ensures ZERO hardcoded Vietnamese UI strings in any TSX/JSX component under src/.
 * All displayed labels must come from src/locales/vi.json and src/locales/en.json via useLanguage().
 */
const fs = require('node:fs');
const path = require('node:path');

const APP_ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(APP_ROOT, 'src');
const VIETNAMESE_REGEX =
  /[\u00c0-\u00c3\u00c8-\u00ca\u00cc-\u00cd\u00d2-\u00d5\u00d9-\u00da\u00dd\u00e0-\u00e3\u00e8-\u00ea\u00ec-\u00ed\u00f2-\u00f5\u00f9-\u00fa\u00fd\u0102-\u0103\u0110-\u0111\u0128-\u0129\u0168-\u0169\u01a0-\u01a1\u01af-\u01b0\u1ea0-\u1ef9]/;

function walkTsx(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === 'locales') continue;
      out.push(...walkTsx(abs));
    } else if (/\.(tsx|jsx)$/.test(ent.name)) {
      out.push(abs);
    }
  }
  return out;
}

function stripComments(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '');
}

const files = walkTsx(SRC_DIR);
let violations = [];

for (const abs of files) {
  const rel = path.relative(APP_ROOT, abs).replace(/\\/g, '/');
  const raw = fs.readFileSync(abs, 'utf8');
  const cleaned = stripComments(raw);
  const lines = cleaned.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (VIETNAMESE_REGEX.test(line)) {
      violations.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`);
    }
  }
}

// Also verify vi.json and en.json key symmetry
const viPath = path.join(SRC_DIR, 'locales', 'vi.json');
const enPath = path.join(SRC_DIR, 'locales', 'en.json');
if (fs.existsSync(viPath) && fs.existsSync(enPath)) {
  const vi = JSON.parse(fs.readFileSync(viPath, 'utf8'));
  const en = JSON.parse(fs.readFileSync(enPath, 'utf8'));
  const flatten = (obj, prefix = '') => {
    const keys = [];
    for (const [k, v] of Object.entries(obj || {})) {
      const p = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        keys.push(...flatten(v, p));
      } else {
        keys.push(p);
      }
    }
    return keys;
  };
  const viKeys = new Set(flatten(vi));
  const enKeys = new Set(flatten(en));
  for (const k of viKeys) {
    if (!enKeys.has(k)) violations.push(`locales/en.json missing key: ${k}`);
  }
  for (const k of enKeys) {
    if (!viKeys.has(k)) violations.push(`locales/vi.json missing key: ${k}`);
  }
}

console.log(`[scamer-i18n] Scanned ${files.length} TSX/JSX files + locale symmetry.`);
if (violations.length > 0) {
  console.error(`[scamer-i18n] FAILED with ${violations.length} violation(s):`);
  for (const v of violations.slice(0, 30)) console.error(`  - ${v}`);
  process.exit(1);
}
console.log(`[scamer-i18n] PASSED (${files.length}/${files.length} files clean, 0 hardcoded Vietnamese strings).`);
