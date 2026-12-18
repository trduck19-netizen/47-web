/**
 * Suite #125 — PLAN-01 v2: 100% English-First Codebase Guard & ASCII Normalization
 *
 * Verifies:
 * 1. Repo-wide `scripts/check-no-vietnamese.mjs` passes with 0 violating files (preserving 9 VI packs).
 * 2. Fail-closed detection catches synthetic Vietnamese diacritics in isolated temp files.
 * 3. `src/utils/asciiNormalize.ts` accurately folds accented Vietnamese inputs to ASCII lowercase.
 * 4. Both `scripts/pre-commit-guard.mjs` and `.github/workflows/ci-deploy-pages.yml` enforce the gate.
 * 5. All 9 user-facing Vietnamese locale packs remain intact under Option Pa A + PLAN-07 + PLAN-10.
 * 6. `docs/SHARED_PLANS.md` accurately marks PLAN-02 and PLAN-01 v2 completed while keeping PLAN-03 paused ($0).
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeAsciiLower, stripVietnameseDiacritics } from '../../src/utils/asciiNormalize';

const REPO_ROOT = process.cwd();
const readRepo = (rel: string): string => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

let passed = 0;
let failed = 0;

function runCheck(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    console.error(err);
    failed++;
  }
}

console.log('=== Suite #125: PLAN-01 v2 English-First Codebase Guard ===');

runCheck('T1: Repo-wide scripts/check-no-vietnamese.mjs passes with 0 violating files & 9 allowlisted VI packs', () => {
  const res = spawnSync(process.execPath, ['scripts/check-no-vietnamese.mjs', '--json'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });
  assert.equal(res.status, 0, `check-no-vietnamese exited ${res.status}: ${res.stderr || res.stdout}`);
  const report = JSON.parse(res.stdout) as {
    ok: boolean;
    violatingFiles: number;
    violatingLines: number;
    allowlistedViLocalePacks: number;
  };
  assert.equal(report.ok, true);
  assert.equal(report.violatingFiles, 0, `Expected 0 violating files, found ${report.violatingFiles}`);
  assert.equal(report.violatingLines, 0, `Expected 0 violating lines, found ${report.violatingLines}`);
  assert.equal(report.allowlistedViLocalePacks, 9);
});

runCheck('T2: check-no-vietnamese.mjs fails closed on synthetic Vietnamese diacritics in temp file', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plan01-novi-'));
  try {
    const badFile = path.join(tmpDir, 'bad_sample.ts');
    // Construct accented sample via Unicode escapes so this test file itself stays 100% ASCII
    const badContent = `export const msg = 'L\u1ed7i h\u1ec7 th\u1ed1ng \u0111\u0103ng nh\u1eadp';\n`;
    fs.writeFileSync(badFile, badContent, 'utf8');

    const res = spawnSync(process.execPath, ['scripts/check-no-vietnamese.mjs', `--scope=${badFile}`, '--json'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    assert.equal(res.status, 1, 'Expected non-zero exit code on Vietnamese diacritic violation');
    const report = JSON.parse(res.stdout) as { ok: boolean; violatingFiles: number; violatingLines: number };
    assert.equal(report.ok, false);
    assert.equal(report.violatingFiles, 1);
    assert.equal(report.violatingLines, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

runCheck('T2b: check-no-vietnamese.mjs skips local secret files (*.secret, .env, scratch/) and never echoes secret content', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plan01-secret-skip-'));
  try {
    const secretFile = path.join(tmpDir, '.admin_credentials.secret');
    const envFile = path.join(tmpDir, '.env.local');
    const scratchDir = path.join(tmpDir, 'scratch');
    fs.mkdirSync(scratchDir, { recursive: true });
    const scratchLog = path.join(scratchDir, 'temp.log');

    const secretMarker = 'SUPER_SECRET_TOKEN_NEVER_ECHO_12345';
    fs.writeFileSync(secretFile, `# Th\u00f4ng tin b\u00ed m\u1eadt: ${secretMarker}\n`, 'utf8');
    fs.writeFileSync(envFile, `# Bi\u1ebfn m\u00f4i tr\u01b0\u1eddng: ${secretMarker}\n`, 'utf8');
    fs.writeFileSync(scratchLog, `L\u1ed7i nh\u00e1p t\u1ea1m\n`, 'utf8');

    const res = spawnSync(process.execPath, ['scripts/check-no-vietnamese.mjs', `--scope=${tmpDir}`, '--json'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    assert.equal(res.status, 0, `Expected local secret/scratch files to be skipped, got exit ${res.status}: ${res.stdout}`);
    assert.ok(!res.stdout.includes(secretMarker), 'Guard must never echo secret file lines to stdout');
    const report = JSON.parse(res.stdout) as { ok: boolean; violatingFiles: number };
    assert.equal(report.ok, true);
    assert.equal(report.violatingFiles, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

runCheck('T3: src/utils/asciiNormalize.ts strips all Vietnamese diacritics including D/d-stroke accurately', () => {
  const hcm = 'H\u1ed3 Ch\u00ed Minh';
  const daNang = '\u0110\u00e0 N\u1eb5ng';
  const expired = '\u0110\u00e3 h\u1ebft h\u1ea1n';
  const bank = 'Ng\u00e2n h\u00e0ng Ngo\u1ea1i th\u01b0\u01a1ng Vi\u1ec7t Nam';

  assert.equal(stripVietnameseDiacritics(hcm), 'Ho Chi Minh');
  assert.equal(stripVietnameseDiacritics(daNang), 'Da Nang');
  assert.equal(normalizeAsciiLower(expired), 'da het han');
  assert.equal(normalizeAsciiLower(bank), 'ngan hang ngoai thuong viet nam');
  assert.equal(normalizeAsciiLower('  Thi\u1ebfu Hi\u1ec7p  '), 'thieu hiep');
});

runCheck('T4: pre-commit-guard.mjs and ci-deploy-pages.yml enforce check-no-vietnamese gate', () => {
  const preCommitSrc = readRepo('scripts/pre-commit-guard.mjs');
  const ciSrc = readRepo('.github/workflows/ci-deploy-pages.yml');
  const pkgSrc = readRepo('package.json');

  assert.ok(preCommitSrc.includes('check-no-vietnamese.mjs'), 'pre-commit-guard.mjs must invoke check-no-vietnamese.mjs');
  assert.ok(ciSrc.includes('npm run check:no-vietnamese'), 'ci-deploy-pages.yml must run npm run check:no-vietnamese');
  assert.ok(pkgSrc.includes('"check:no-vietnamese": "node scripts/check-no-vietnamese.mjs"'), 'package.json must register check:no-vietnamese');
});

runCheck('T5: Option Pa A + PLAN-07 + PLAN-10 preserves all 9 user-facing Vietnamese locale packs intact', () => {
  const viPacks = [
    'src/locales/vi.json',
    'src/locales/packs/storefront-vi.json',
    'src/locales/packs/seller-vi.json',
    'src/locales/packs/guide-vi.json',
    'src/locales/packs/admin-core-vi.json',
    'src/locales/packs/admin-growth-vi.json',
    'src/locales/packs/admin-ops-vi.json',
    'src/locales/packs/admin-ops-b-vi.json',
    'functions/locales/telegram-bot-vi.json',
  ];
  const viDiacriticRe =
    /[\u00c0-\u00c3\u00c8-\u00ca\u00cc-\u00cd\u00d2-\u00d5\u00d9-\u00da\u00dd\u00e0-\u00e3\u00e8-\u00ea\u00ec-\u00ed\u00f2-\u00f5\u00f9-\u00fa\u00fd\u0102-\u0103\u0110-\u0111\u0128-\u0129\u0168-\u0169\u01a0-\u01a1\u01af-\u01b0\u1ea0-\u1ef9]/;

  for (const rel of viPacks) {
    const abs = path.join(REPO_ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing allowlisted VI locale pack: ${rel}`);
    const text = fs.readFileSync(abs, 'utf8');
    const parsed = JSON.parse(text) as Record<string, unknown>;
    assert.ok(Object.keys(parsed).length > 0, `Empty VI locale pack: ${rel}`);
    assert.ok(viDiacriticRe.test(text), `User-facing VI locale pack must retain authentic Vietnamese copy: ${rel}`);
  }
});

runCheck('T6: docs/SHARED_PLANS.md marks PLAN-02 & PLAN-01 v2 completed and keeps PLAN-03 paused ($0)', () => {
  const sharedPlans = readRepo('docs/SHARED_PLANS.md');
  assert.ok(sharedPlans.includes('16f097cc'), 'SHARED_PLANS.md must cite PLAN-02 commit SHA 16f097cc');
  assert.ok(sharedPlans.includes('e70b64d5'), 'SHARED_PLANS.md must cite PLAN-01 Wave 0 SHA e70b64d5');
  assert.ok(sharedPlans.includes('PLAN-03') && /PAUSED/i.test(sharedPlans), 'SHARED_PLANS.md must keep PLAN-03 PAUSED per Rule 15');
});

console.log(`Suite #125 summary: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
