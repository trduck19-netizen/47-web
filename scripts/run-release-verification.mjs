#!/usr/bin/env node
/**
 * scripts/run-release-verification.mjs
 *
 * Cross-platform Node release verification runner (P2.3 / Rule 14).
 * - Replaces `cmd /c ... !ERRORLEVEL!` shell calls so every `.log` file records REAL numeric exit codes.
 * - Captures raw verbatim stdout+stderr of every verification tool into `docs/*.log`:
 *   1. `docs/tsc_check_success.log` (Pass 1: tsconfig.homepage.json)
 *   2. `docs/tsc_full_check.log`    (Pass 2: full tsconfig.json + per-file/per-code summary vs a3f59aa baseline 1,612)
 *   3. `docs/rule10_secrets_check.log`
 *   4. `docs/i18n_check.log`
 *   5. `docs/lean_check.log`
 *   6. `docs/test_suite_full.log`
 *   7. `docs/cart_risk_browser.log`
 * - Prints a machine-readable JSON summary to stdout for direct report extraction (Rule 14 Chốt Chặn 2).
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const REPO_ROOT = process.cwd();
const DOCS_DIR = path.join(REPO_ROOT, 'docs');
fs.mkdirSync(DOCS_DIR, { recursive: true });

const TSC_BIN = path.join(REPO_ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
const NPM_CMD = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const DEFAULT_CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const ARGS = new Set(process.argv.slice(2));
const SKIP_BROWSER = ARGS.has('--skip-browser');
const SKIP_FULL_TEST = ARGS.has('--skip-tests');

function getGitSha() {
  const r = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: REPO_ROOT, encoding: 'utf8' });
  const dirty = spawnSync('git', ['status', '--porcelain'], { cwd: REPO_ROOT, encoding: 'utf8' });
  return {
    sha: (r.stdout || '').trim() || 'unknown',
    dirtyCount: (dirty.stdout || '').trim() ? (dirty.stdout || '').trim().split(/\r?\n/).length : 0,
  };
}

function runAndLog({ cmd, args, logFile, exitLabel, envExtra = {}, timeoutMs = 600000 }) {
  const startedAt = new Date().toISOString();
  const useCmdWrapper = process.platform === 'win32' && cmd.endsWith('.cmd');
  const spawnCmd = useCmdWrapper ? 'cmd.exe' : cmd;
  const spawnArgs = useCmdWrapper ? ['/c', cmd, ...args] : args;
  const res = spawnSync(spawnCmd, spawnArgs, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: timeoutMs,
    env: { ...process.env, ...envExtra },
  });
  const exitCode = typeof res.status === 'number' ? res.status : 1;
  const rawOutput = `${res.stdout || ''}${res.stderr || ''}`;
  const git = getGitSha();
  const fullLog =
    rawOutput +
    `\n---\n` +
    `VERIFIED_SHA=${git.sha} DIRTY_FILES=${git.dirtyCount} STARTED_AT=${startedAt} FINISHED_AT=${new Date().toISOString()}\n` +
    `${exitLabel}=${exitCode}\n`;
  fs.writeFileSync(path.join(DOCS_DIR, logFile), fullLog, 'utf8');
  return { exitCode, rawOutput, logFile: `docs/${logFile}` };
}

function analyzeTscErrors(rawOutput) {
  const lines = rawOutput.split(/\r?\n/);
  const byFile = {};
  const byCode = {};
  let totalErrors = 0;
  let ts7016Migration0073 = 0;
  let ts2339CodeInventory = 0;

  for (const line of lines) {
    const m = line.match(/^([^(\r\n]+)\(\d+,\d+\):\s+error\s+(TS\d+):/);
    if (!m) continue;
    totalErrors += 1;
    const file = m[1].replace(/\\/g, '/');
    const code = m[2];
    byFile[file] = (byFile[file] || 0) + 1;
    byCode[code] = (byCode[code] || 0) + 1;
    if (code === 'TS7016' && line.includes('migration_0073_spec')) ts7016Migration0073 += 1;
    if (code === 'TS2339' && file.includes('CodeInventoryModule.tsx') && line.includes('refreshFromServer')) {
      ts2339CodeInventory += 1;
    }
  }

  const topFiles = Object.entries(byFile)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);
  const topCodes = Object.entries(byCode)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);

  return {
    totalErrors,
    baselineA3f59aa: 1612,
    deltaVsA3f59aa: totalErrors - 1612,
    ts7016Migration0073,
    ts2339CodeInventory,
    topFiles,
    topCodes,
  };
}

function main() {
  const git = getGitSha();
  const summary = {
    sha: git.sha,
    dirtyFiles: git.dirtyCount,
    timestamp: new Date().toISOString(),
    checks: {},
  };

  console.log(`[Release Verifier] SHA=${git.sha} (dirty=${git.dirtyCount})`);

  // 1. Pass 1: tsc -p tsconfig.homepage.json --noEmit
  console.log('1/7 Running tsc Pass 1 (tsconfig.homepage.json)...');
  const tsc1 = runAndLog({
    cmd: process.execPath,
    args: [TSC_BIN, '-p', 'tsconfig.homepage.json', '--noEmit'],
    logFile: 'tsc_check_success.log',
    exitLabel: 'PASS1_EXIT',
  });
  summary.checks.tscPass1 = { exitCode: tsc1.exitCode, logFile: tsc1.logFile };

  // 2. Pass 2: Full repo tsc --noEmit + per-file/per-code summary
  console.log('2/7 Running tsc Pass 2 (full repo tsconfig.json)...');
  const tsc2 = runAndLog({
    cmd: process.execPath,
    args: [TSC_BIN, '--noEmit'],
    logFile: 'tsc_full_check.log',
    exitLabel: 'PASS2_EXIT',
  });
  const tsc2Stats = analyzeTscErrors(tsc2.rawOutput);
  fs.appendFileSync(
    path.join(DOCS_DIR, 'tsc_full_check.log'),
    `TSC_FULL_SUMMARY=${JSON.stringify(tsc2Stats)}\n`,
    'utf8'
  );
  summary.checks.tscPass2 = {
    exitCode: tsc2.exitCode,
    logFile: tsc2.logFile,
    ...tsc2Stats,
  };

  // 3. Rule 10 secrets check
  console.log('3/7 Running check:rule10...');
  const rule10 = runAndLog({
    cmd: NPM_CMD,
    args: ['run', 'check:rule10'],
    logFile: 'rule10_secrets_check.log',
    exitLabel: 'RULE10_EXIT',
  });
  summary.checks.rule10 = { exitCode: rule10.exitCode, logFile: rule10.logFile };

  // 4. i18n check
  console.log('4/7 Running check:i18n...');
  const i18n = runAndLog({
    cmd: NPM_CMD,
    args: ['run', 'check:i18n'],
    logFile: 'i18n_check.log',
    exitLabel: 'I18N_EXIT',
  });
  summary.checks.i18n = { exitCode: i18n.exitCode, logFile: i18n.logFile };

  // 5. Lean budgets check
  console.log('5/7 Running check:lean...');
  const lean = runAndLog({
    cmd: NPM_CMD,
    args: ['run', 'check:lean'],
    logFile: 'lean_check.log',
    exitLabel: 'LEAN_EXIT',
  });
  summary.checks.lean = { exitCode: lean.exitCode, logFile: lean.logFile };

  // 6. Full automated test suite
  if (!SKIP_FULL_TEST) {
    console.log('6/7 Running npm test (full 31-script regression suite)...');
    const tests = runAndLog({
      cmd: NPM_CMD,
      args: ['test'],
      logFile: 'test_suite_full.log',
      exitLabel: 'FULL_SUITE_EXIT',
      timeoutMs: 600000,
    });
    const passCount = (tests.rawOutput.match(/✅/g) || []).length;
    const failCount = (tests.rawOutput.match(/❌/g) || []).length;
    summary.checks.fullTestSuite = {
      exitCode: tests.exitCode,
      logFile: tests.logFile,
      checkmarksPassed: passCount,
      checkmarksFailed: failCount,
    };
  }

  // 7. Real Chromium cart risk browser test
  if (!SKIP_BROWSER) {
    console.log('7/7 Running test:cart-risk-browser...');
    const chromeBin = process.env.CHROMIUM || (fs.existsSync(DEFAULT_CHROME) ? DEFAULT_CHROME : '');
    const browserTest = runAndLog({
      cmd: NPM_CMD,
      args: ['run', 'test:cart-risk-browser'],
      logFile: 'cart_risk_browser.log',
      exitLabel: 'CART_BROWSER_EXIT',
      envExtra: chromeBin ? { CHROMIUM: chromeBin } : {},
      timeoutMs: 180000,
    });
    summary.checks.cartRiskBrowser = {
      exitCode: browserTest.exitCode,
      logFile: browserTest.logFile,
    };
  }

  const summaryPath = path.join(DOCS_DIR, 'release_verification_summary.json');
  fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2) + '\n', 'utf8');
  console.log('\nRELEASE_VERIFICATION_SUMMARY=' + JSON.stringify(summary));

  // Fail if any required gate fails (Note: Pass 2 tsc baseline has legacy errors; assert no regression vs 1,612 and 0 TS7016/TS2339!)
  const failures = [];
  if (tsc1.exitCode !== 0) failures.push('tscPass1');
  if (tsc2Stats.deltaVsA3f59aa > 0) failures.push(`tscPass2 regressed (+${tsc2Stats.deltaVsA3f59aa})`);
  if (tsc2Stats.ts7016Migration0073 > 0) failures.push('TS7016 on migration_0073_spec still present');
  if (tsc2Stats.ts2339CodeInventory > 0) failures.push('TS2339 refreshFromServer still present');
  if (rule10.exitCode !== 0) failures.push('rule10');
  if (i18n.exitCode !== 0) failures.push('i18n');
  if (lean.exitCode !== 0) failures.push('lean');
  if (summary.checks.fullTestSuite && summary.checks.fullTestSuite.exitCode !== 0) failures.push('fullTestSuite');
  if (summary.checks.cartRiskBrowser && summary.checks.cartRiskBrowser.exitCode !== 0) failures.push('cartRiskBrowser');

  if (failures.length > 0) {
    console.error(`\n❌ Release verification failed gates: ${failures.join(', ')}`);
    process.exit(1);
  }
  console.log('\n✅ All release verification gates PASSED with real numeric exit codes!');
}

main();
