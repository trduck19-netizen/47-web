#!/usr/bin/env node
/**
 * F12 English-Clean Level 1 Guard (`npm run check:f12-en`)
 *
 * Scans built `dist/` artifacts (excluding the 8 intentional lazy Vietnamese locale packs)
 * to guarantee ZERO compiled Vietnamese diacritics leak into non-VI JS/CSS/HTML/Manifest/robots
 * after Vite resolves Unicode escapes (`\u....` / CSS `\000110`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');

const VI_DIACRITIC_RE =
  /[\u00C0-\u00C3\u00C8-\u00CA\u00CC-\u00CD\u00D2-\u00D5\u00D9-\u00DA\u00DD\u00E0-\u00E3\u00E8-\u00EA\u00EC-\u00ED\u00F2-\u00F5\u00F9-\u00FA\u00FD\u0102-\u0103\u0110-\u0111\u0128-\u0129\u0168-\u0169\u01A0-\u01A1\u01AF-\u01B0\u1EA0-\u1EF9]/;
const VI_WORD_RE =
  /[a-zA-Z]*[\u00C0-\u00C3\u00C8-\u00CA\u00CC-\u00CD\u00D2-\u00D5\u00D9-\u00DA\u00DD\u00E0-\u00E3\u00E8-\u00EA\u00EC-\u00ED\u00F2-\u00F5\u00F9-\u00FA\u00FD\u0102-\u0103\u0110-\u0111\u0128-\u0129\u0168-\u0169\u01A0-\u01A1\u01AF-\u01B0\u1EA0-\u1EF9][a-zA-Z\u00C0-\u00C3\u00C8-\u00CA\u00CC-\u00CD\u00D2-\u00D5\u00D9-\u00DA\u00DD\u00E0-\u00E3\u00E8-\u00EA\u00EC-\u00ED\u00F2-\u00F5\u00F9-\u00FA\u00FD\u0102-\u0103\u0110-\u0111\u0128-\u0129\u0168-\u0169\u01A0-\u01A1\u01AF-\u01B0\u1EA0-\u1EF9]*/g;

const VI_LAZY_PACK_RE =
  /^(?:locale-vi|storefront-vi|seller-vi|guide-vi|admin-core-vi|admin-growth-vi|admin-ops-vi|admin-ops-b-vi)-/i;

// Allowed isolated technical symbols: language nativeName "Tieng Viet" (in LanguageSelector config) and ASCII-folding regex classes
function stripAllowedTechnicalSymbols(raw) {
  return raw
    .replace(/Ti\u1ebfng Vi\u1ec7t(?:\s*\(vi\))?/g, '')
    .replace(/\/\[[^\n/]*?[\u00E0\u00E1\u0111\u00EA\u00F4\u01A1\u01B0\u0103\u00C0\u00C1\u0110\u00CA\u00D4\u01A0\u01AF\u0102][^\n/]*?\]\/[gimsuy]*/g, '')
    .replace(/\/[\u0111\u0110]\/[gimsuy]*/g, '')
    .replace(/["'`][\u0111\u0110]["'`]/g, '')
    .replace(/\{a:"\u00e1",b:"\u1e05",c:"\u00e7",d:"\u0111",e:"\u00e9"[^}]*\}/g, '');
}

export function scanDistForVietnameseLeaks(distDir = DIST_DIR) {
  if (!fs.existsSync(distDir)) {
    return { ok: false, error: `dist directory not found at ${distDir} (run npm run build first)`, scanned: 0, violations: [] };
  }
  const files = [];
  for (const top of ['index.html', 'manifest.json', 'sw.js', 'robots.txt']) {
    const p = path.join(distDir, top);
    if (fs.existsSync(p)) files.push(p);
  }
  const assetsDir = path.join(distDir, 'assets');
  if (fs.existsSync(assetsDir)) {
    for (const f of fs.readdirSync(assetsDir)) {
      if (/\.(?:js|css)$/i.test(f) && !VI_LAZY_PACK_RE.test(f)) {
        files.push(path.join(assetsDir, f));
      }
    }
  }

  const violations = [];
  for (const fp of files) {
    const base = path.basename(fp);
    const raw = fs.readFileSync(fp, 'utf8');
    const cleaned = stripAllowedTechnicalSymbols(raw);
    if (VI_DIACRITIC_RE.test(cleaned)) {
      const words = Array.from(new Set((cleaned.match(VI_WORD_RE) || []).filter((w) => w.length >= 2))).slice(0, 10);
      if (words.length > 0) {
        violations.push({ file: base, sampleWords: words });
      }
    }
  }

  // Also ensure public/robots.txt has 0 Vietnamese slugs
  const robotsPath = path.join(distDir, 'robots.txt');
  if (fs.existsSync(robotsPath)) {
    const robotsTxt = fs.readFileSync(robotsPath, 'utf8');
    const viSlugs = robotsTxt.match(/\/(?:vi\/)?(?:tinh-nang-san|huong-dan|gian-hang|dieu-khoan|bao-mat|ho-tro|san-gia|giai-phap-san)/gi) || [];
    if (viSlugs.length > 0) {
      violations.push({ file: 'robots.txt', sampleWords: Array.from(new Set(viSlugs)) });
    }
  }

  return { ok: violations.length === 0, scanned: files.length, violations };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const res = scanDistForVietnameseLeaks();
  if (!res.ok) {
    console.error('[check:f12-en] FAIL', JSON.stringify(res, null, 2));
    process.exit(1);
  }
  console.log(`[check:f12-en] PASS scannedDistFiles=${res.scanned} violations=0`);
}
