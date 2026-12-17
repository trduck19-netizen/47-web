/**
 * scripts/tests/test_ch0_harness_upgrades.ts
 *
 * Suite #84: Verification suite for Phase 0 (Template 1) Harness Upgrades:
 * 1. `scripts/run-smart-tests.mjs` + `package.json` (`test:quiet`, `test:smart`, `test:ch0-harness`)
 * 2. `scripts/check-lean-budgets.cjs` (`_worker.js` `> 8.20 MiB` & `+35 KB` jump warnings, `10.00 MB` hard limit)
 * 3. `scripts/check-hardcoded-i18n.cjs` + `scripts/i18n-baseline.json` (100% src TSX/JSX one-way ratchet + `IN_SCOPE_UI_FILES`)
 * 4. `scripts/verify-visual-cdp.mjs` (live Headless Chrome CDP check for `\uFFFD`/`▯`/`☒` glyphs & duplicate adjacent button `<svg>` icons)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  CORE_ESCALATION_PATTERNS,
  parseTestPlanFromPackageJson,
  selectSuitesForChangedFiles,
  formatQuietSummary,
} from '../run-smart-tests.mjs';
import {
  AUDIT_GARBLED_GLYPHS_AND_DUP_SVG_EXPR,
  auditPageGlyphsAndDuplicateSvgs,
  launchCdpBrowser,
} from '../verify-visual-cdp.mjs';

const require = createRequire(import.meta.url);
const leanGuard = require('../check-lean-budgets.cjs') as {
  WORKER_HARD_LIMIT_MB: number;
  WORKER_WARN_MIB: number;
  WORKER_JUMP_WARN_BYTES: number;
  evaluateWorkerBundleBudget: (
    workerBytes: number,
    prevWorkerBytes?: number | null
  ) => {
    passed: boolean;
    workerBytes: number;
    workerMiB: number;
    prevWorkerBytes: number | null;
    deltaBytes: number | null;
    failures: string[];
    warnings: string[];
  };
};

interface I18nBaselinePayload {
  schemaVersion: number;
  updatedAt: string | null;
  totalScannedFiles: number | null;
  filesWithDebtCount: number;
  maxTotalViolations: number;
  byFile: Record<string, number>;
}

interface I18nRatchetResult {
  passed: boolean;
  totalFilesScanned: number;
  filesWithDebtCount: number;
  totalViolations: number;
  maxTotalViolations: number;
  totalCeilingExceeded: boolean;
  inScopeRegressions: Array<{ file: string; current: number; allowed: number; delta: number }>;
  ternaryRegressions: Array<{ file: string; current: number; allowed: number; delta: number }>;
  perFileRegressions: Array<{ file: string; current: number; allowed: number; delta: number; isNewOrCleanFile: boolean }>;
  canRatchetDown: boolean;
}

const i18nScanner = require('../check-hardcoded-i18n.cjs') as {
  IN_SCOPE_UI_FILES: string[];
  STRICT_NO_TERNARY_FILES: string[];
  DEFAULT_BASELINE_PATH: string;
  loadI18nBaseline: (p?: string) => I18nBaselinePayload | null;
  evaluateRepoI18nRatchet: (input: {
    inScopeFiles?: string[];
    strictNoTernaryFiles?: string[];
    currentByFile: Record<string, number>;
    strictTernaryByFile?: Record<string, number>;
    baseline: I18nBaselinePayload | null;
  }) => I18nRatchetResult;
  scanUiFile: (p: string) => unknown[];
};

const REPO_ROOT = process.cwd();
let passed = 0;

async function runCase(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ✅ ${name}`);
}

async function main() {
  console.log('=== Suite #84: Phase 0 Harness Upgrades Verification ===');

  // 1. Smart Test Runner
  await runCase('1. run-smart-tests parses all package.json suites and registers test:quiet, test:smart & test:ch0-harness', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    assert.ok(pkg.scripts['test:quiet']?.includes('run-smart-tests.mjs --all --quiet'));
    assert.ok(pkg.scripts['test:smart']?.includes('run-smart-tests.mjs --changed --quiet'));
    assert.ok(pkg.scripts['test:ch0-harness']?.includes('test_ch0_harness_upgrades.ts'));
    assert.ok(CORE_ESCALATION_PATTERNS.length >= 5);

    const { totalCount, plan } = parseTestPlanFromPackageJson(REPO_ROOT);
    assert.ok(totalCount >= 84, `Expected >= 84 scripts in npm test plan, got ${totalCount}`);
    assert.ok(plan.some((s) => s.name === 'test:ch0-harness'));
    assert.ok(plan.some((s) => s.name === 'test:high-traffic-resilience'));
    assert.ok(plan.some((s) => s.name === 'test:e2e-wrangler-messages'));
    assert.ok(plan.some((s) => s.name === 'test:e2e-wrangler-trust'));
  });

  await runCase('2. run-smart-tests escalates to --all on core changes and narrows safely on isolated test/UI edits', () => {
    const { plan } = parseTestPlanFromPackageJson(REPO_ROOT);

    const coreServiceRes = selectSuitesForChangedFiles(['functions/services/cache_service.ts'], plan, REPO_ROOT);
    assert.equal(coreServiceRes.escalatedToAll, true);
    assert.equal(coreServiceRes.mode, 'escalated');
    assert.equal(coreServiceRes.selectedSuites.length, plan.length);

    const workerRes = selectSuitesForChangedFiles(['functions/_worker.ts'], plan, REPO_ROOT);
    assert.equal(workerRes.escalatedToAll, true);
    assert.equal(workerRes.selectedSuites.length, plan.length);

    const pkgRes = selectSuitesForChangedFiles(['package.json'], plan, REPO_ROOT);
    assert.equal(pkgRes.escalatedToAll, true);

    const isolatedSuiteRes = selectSuitesForChangedFiles(
      ['scripts/tests/test_high_traffic_resilience.ts'],
      plan,
      REPO_ROOT
    );
    assert.equal(isolatedSuiteRes.escalatedToAll, false);
    assert.equal(isolatedSuiteRes.mode, 'changed');
    assert.ok(isolatedSuiteRes.selectedSuites.some((s) => s.name === 'test:high-traffic-resilience'));
    assert.ok(isolatedSuiteRes.selectedSuites.length < plan.length);

    const targetedUiRes = selectSuitesForChangedFiles(
      ['src/components/seller/SellerTelegramBotManager.tsx'],
      plan,
      REPO_ROOT
    );
    assert.equal(targetedUiRes.escalatedToAll, false);
    assert.ok(targetedUiRes.selectedSuites.some((s) => s.name === 'test:seller-telegram-bot'));
    assert.ok(targetedUiRes.selectedSuites.length < plan.length);

    const summary = formatQuietSummary({
      mode: 'all',
      passedCount: 84,
      selectedCount: 84,
      totalPlanCount: 84,
      failedCount: 0,
      elapsedMs: 1234,
      exitCode: 0,
    });
    assert.match(summary, /^SMART_TEST_SUMMARY mode=all suites=84\/84 totalPlan=84 failed=0 elapsedMs=1234 SMART_TEST_EXIT=0$/);

    const dryRun = spawnSync(process.execPath, ['scripts/run-smart-tests.mjs', '--changed', '--dry-run'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    assert.equal(dryRun.status, 0, `run-smart-tests --dry-run failed: ${dryRun.stderr}`);
    const parsedDry = JSON.parse(dryRun.stdout) as { selectedScripts: string[]; totalPlanCount: number };
    assert.ok(Array.isArray(parsedDry.selectedScripts));
    assert.ok(parsedDry.totalPlanCount >= 84);
  });

  // 2. Lean Budget Worker Warnings
  await runCase('3. check-lean-budgets enforces 8.20 MiB monitor warning, +35 KB delta warning, and 10.00 MB hard cap', () => {
    assert.equal(leanGuard.WORKER_HARD_LIMIT_MB, 10.0);
    assert.equal(leanGuard.WORKER_WARN_MIB, 8.2);
    assert.equal(leanGuard.WORKER_JUMP_WARN_BYTES, 35 * 1024);

    const mib = 1024 * 1024;
    const healthy = leanGuard.evaluateWorkerBundleBudget(Math.round(7.99 * mib), Math.round(7.99 * mib) - 10 * 1024);
    assert.equal(healthy.passed, true);
    assert.equal(healthy.failures.length, 0);
    assert.equal(healthy.warnings.length, 0);

    const overWarnMib = leanGuard.evaluateWorkerBundleBudget(Math.round(8.25 * mib), Math.round(8.25 * mib) - 10 * 1024);
    assert.equal(overWarnMib.passed, true);
    assert.equal(overWarnMib.failures.length, 0);
    assert.equal(overWarnMib.warnings.length, 1);
    assert.ok(overWarnMib.warnings[0].includes('8.20 MiB'));

    const overJump = leanGuard.evaluateWorkerBundleBudget(Math.round(8.05 * mib), Math.round(8.05 * mib) - 40 * 1024);
    assert.equal(overJump.passed, true);
    assert.equal(overJump.failures.length, 0);
    assert.equal(overJump.warnings.length, 1);
    assert.ok(overJump.warnings[0].includes('+35.00 KB'));

    const overHardCap = leanGuard.evaluateWorkerBundleBudget(Math.round(10.05 * mib), Math.round(10.04 * mib));
    assert.equal(overHardCap.passed, false);
    assert.equal(overHardCap.failures.length, 1);
  });

  // 3. Full-repo i18n Ratchet + IN_SCOPE compatibility
  await runCase('4. check-hardcoded-i18n preserves IN_SCOPE_UI_FILES (0 violations) and enforces full-repo ratchet baseline', () => {
    assert.ok(Array.isArray(i18nScanner.IN_SCOPE_UI_FILES));
    assert.ok(i18nScanner.IN_SCOPE_UI_FILES.length >= 96);

    const baseline = i18nScanner.loadI18nBaseline(i18nScanner.DEFAULT_BASELINE_PATH);
    assert.ok(baseline !== null, 'scripts/i18n-baseline.json must exist and parse');
    assert.ok(baseline.maxTotalViolations >= 0);
    for (const k of Object.keys(baseline.byFile)) {
      assert.equal(k.includes('\\'), false, `Baseline key must use POSIX forward slashes: ${k}`);
    }

    const baseCounts: Record<string, number> = { ...baseline.byFile, 'src/components/StoreView.tsx': 0 };

    // Clean baseline matches -> pass
    const sameRes = i18nScanner.evaluateRepoI18nRatchet({
      currentByFile: baseCounts,
      baseline,
    });
    assert.equal(sameRes.passed, true);
    assert.equal(sameRes.perFileRegressions.length, 0);

    // New TSX file with 1 violation -> rejected (0 tolerance)
    const newFileReg = i18nScanner.evaluateRepoI18nRatchet({
      currentByFile: { ...baseCounts, 'src/components/BrandNewUntranslatedModal.tsx': 1 },
      baseline,
    });
    assert.equal(newFileReg.passed, false);
    assert.equal(newFileReg.perFileRegressions.length, 1);
    assert.equal(newFileReg.perFileRegressions[0].isNewOrCleanFile, true);

    // Existing debt file increases by +1 -> rejected (uses synthetic debt baseline when live repo has 0 debt)
    const sampleDebtKey = Object.keys(baseline.byFile)[0] || 'src/components/SyntheticLegacyDebtFile.tsx';
    const debtBaseline: I18nBaselinePayload = Object.keys(baseline.byFile).length > 0
      ? baseline
      : {
          ...baseline,
          maxTotalViolations: 5,
          filesWithDebtCount: 1,
          byFile: { [sampleDebtKey]: 5 },
        };
    const debtCounts: Record<string, number> = { ...baseCounts, [sampleDebtKey]: debtBaseline.byFile[sampleDebtKey] };
    const incDebtReg = i18nScanner.evaluateRepoI18nRatchet({
      currentByFile: { ...debtCounts, [sampleDebtKey]: debtBaseline.byFile[sampleDebtKey] + 1 },
      baseline: debtBaseline,
    });
    assert.equal(incDebtReg.passed, false);
    assert.equal(incDebtReg.perFileRegressions.some((r) => r.file === sampleDebtKey), true);

    // IN_SCOPE file cannot carry debt even if poisoned baseline has it
    const poisonedBaseline: I18nBaselinePayload = {
      ...debtBaseline,
      byFile: { ...debtBaseline.byFile, 'src/components/StoreView.tsx': 5 },
    };
    const inScopeViolation = i18nScanner.evaluateRepoI18nRatchet({
      currentByFile: { ...debtCounts, 'src/components/StoreView.tsx': 1 },
      baseline: poisonedBaseline,
    });
    assert.equal(inScopeViolation.passed, false);
    assert.equal(inScopeViolation.inScopeRegressions.length, 1);

    // Decreasing a debt file by -1 passes & marks canRatchetDown=true
    const reducedRes = i18nScanner.evaluateRepoI18nRatchet({
      currentByFile: { ...debtCounts, [sampleDebtKey]: Math.max(0, debtBaseline.byFile[sampleDebtKey] - 1) },
      baseline: debtBaseline,
    });
    assert.equal(reducedRes.passed, true);
    assert.equal(reducedRes.canRatchetDown, true);

    // LF and CRLF line endings must yield exact identical violation counts even with URLs (`https://`)
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ch0-i18n-eol-'));
    try {
      const sampleTsx = [
        'export function SampleEol() {',
        '  return (',
        '    <input',
        '      placeholder="D\u00e1n link tr\u1ef1c ti\u1ebfp (https://example.com)"',
        '      title="Nh\u1eadp li\u00ean k\u1ebft"',
        '    />',
        '  );',
        '}',
      ].join('\n');
      const lfFile = path.join(tmpDir, 'SampleLf.tsx');
      const crlfFile = path.join(tmpDir, 'SampleCrlf.tsx');
      fs.writeFileSync(lfFile, sampleTsx + '\n', 'utf8');
      fs.writeFileSync(crlfFile, sampleTsx.replace(/\n/g, '\r\n') + '\r\n', 'utf8');
      assert.equal(
        i18nScanner.scanUiFile(lfFile).length,
        i18nScanner.scanUiFile(crlfFile).length,
        'LF vs CRLF line endings must produce identical scanUiFile count'
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  // 4. CDP Garbled Glyph & Duplicate Adjacent SVG Audit (Real Headless Chrome)
  await runCase('5. verify-visual-cdp detects garbled font glyphs (\\uFFFD/▯/☒) & 2 adjacent identical button <svg>s while passing clean UI & 5-star ratings', async () => {
    assert.ok(typeof AUDIT_GARBLED_GLYPHS_AND_DUP_SVG_EXPR === 'string' && AUDIT_GARBLED_GLYPHS_AND_DUP_SVG_EXPR.length > 100);
    const cdp = await launchCdpBrowser(1366, 768);
    try {
      const cleanHtml = [
        '<!doctype html><html><body style="font-family:sans-serif">',
        '<h1>Pine Universal Mall - Instant Delivery</h1>',
        '<span style="display:none">\uFFFD\u25AF\u2612</span>',
        '<button type="button">',
        '<svg class="lucide lucide-search" width="16" height="16" viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"></circle><path d="m21 21-4.3-4.3"></path></svg>',
        '<svg class="lucide lucide-chevron-down" width="16" height="16" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"></path></svg>',
        '<span>Search</span>',
        '</button>',
        '<button type="button" aria-label="Rate 5 stars">',
        '<svg class="lucide lucide-star" width="14" height="14" viewBox="0 0 24 24"><polygon points="12 2 15 9 22 9 16 14 18 21 12 17 6 21 8 14 2 9 9 9"></polygon></svg>'.repeat(5),
        '</button>',
        '</body></html>',
      ].join('');

      await cdp.send('Page.navigate', { url: `data:text/html;charset=utf-8,${encodeURIComponent(cleanHtml)}` });
      await cdp.waitFor(() => cdp.evaluate(`document.readyState === 'complete' && Boolean(document.querySelector('h1'))`), 'clean fixture loaded');
      const cleanAudit = await auditPageGlyphsAndDuplicateSvgs(cdp);
      assert.equal(cleanAudit.garbledGlyphCount, 0, `Clean HTML must report 0 garbled glyphs: ${JSON.stringify(cleanAudit)}`);
      assert.equal(cleanAudit.duplicateAdjacentSvgCount, 0, `Clean HTML must report 0 duplicate adjacent SVGs: ${JSON.stringify(cleanAudit)}`);

      const faultyHtml = [
        '<!doctype html><html><body style="font-family:sans-serif">',
        '<p>Broken text: \uFFFD and \u25AF and \u2612</p>',
        '<button type="button">',
        '<svg class="lucide lucide-copy" width="16" height="16" viewBox="0 0 24 24"><rect x="8" y="8" width="14" height="14" rx="2" ry="2"></rect><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"></path></svg>',
        '<svg class="lucide lucide-copy" width="16" height="16" viewBox="0 0 24 24"><rect x="8" y="8" width="14" height="14" rx="2" ry="2"></rect><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"></path></svg>',
        '<span>Copy</span>',
        '</button>',
        '</body></html>',
      ].join('');

      await cdp.send('Page.navigate', { url: `data:text/html;charset=utf-8,${encodeURIComponent(faultyHtml)}` });
      await cdp.waitFor(() => cdp.evaluate(`document.readyState === 'complete' && Boolean(document.querySelector('p'))`), 'faulty fixture loaded');
      const faultyAudit = await auditPageGlyphsAndDuplicateSvgs(cdp);
      assert.equal(faultyAudit.garbledGlyphCount, 3, `Faulty HTML must detect all 3 garbled glyphs: ${JSON.stringify(faultyAudit)}`);
      assert.equal(faultyAudit.duplicateAdjacentSvgCount, 1, `Faulty HTML must detect 1 duplicate adjacent SVG pair: ${JSON.stringify(faultyAudit)}`);
    } finally {
      await cdp.close();
    }
  });

  console.log(`\n🎉 Suite #84 PASSED (${passed}/${passed} checks)!\n`);
}

main().catch((err) => {
  console.error('\n❌ Suite #84 FAILED:', err);
  process.exit(1);
});
