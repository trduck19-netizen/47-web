#!/usr/bin/env node
/**
 * scripts/run-release-verification.mjs
 *
 * Cross-platform Node release verification runner (P2.3 / Rule 14 / Koda §7c & §8).
 * - Supports `--clean-worktree` to execute ALL verification gates inside a clean detached
 *   `git worktree` of `HEAD` (`DIRTY_FILES=0` from start to finish — zero mid-run dirty drift!),
 *   then writes all raw `.log` artifacts and `release_verification_summary.json` into `docs/`.
 * - Replaces `cmd /c ... !ERRORLEVEL!` shell calls so every `.log` file records REAL numeric exit codes.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const PRIMARY_REPO_ROOT = process.cwd();
const outDirArg = process.argv.slice(2).find((a) => a.startsWith('--out-dir='));
const OUT_DOCS_DIR = outDirArg
  ? path.resolve(PRIMARY_REPO_ROOT, outDirArg.slice('--out-dir='.length))
  : path.join(PRIMARY_REPO_ROOT, 'docs');
fs.mkdirSync(OUT_DOCS_DIR, { recursive: true });

const NPM_CMD = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const DEFAULT_CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const ARGS = new Set(process.argv.slice(2));
const SKIP_BROWSER = ARGS.has('--skip-browser');
const SKIP_FULL_TEST = ARGS.has('--skip-tests');
const USE_CLEAN_WORKTREE = ARGS.has('--clean-worktree');

function getGitSha(cwd) {
  const r = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd, encoding: 'utf8' });
  const dirty = spawnSync('git', ['status', '--porcelain'], { cwd, encoding: 'utf8' });
  return {
    sha: (r.stdout || '').trim() || 'unknown',
    dirtyCount: (dirty.stdout || '').trim() ? (dirty.stdout || '').trim().split(/\r?\n/).length : 0,
  };
}

function countTestScripts(cwd) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'));
    const testCmd = String(pkg?.scripts?.test || '');
    return testCmd ? testCmd.split('&&').map((s) => s.trim()).filter(Boolean).length : 0;
  } catch {
    return 0;
  }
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
  let execRoot = PRIMARY_REPO_ROOT;
  let tempWorktreeDir = null;

  if (USE_CLEAN_WORKTREE) {
    const baseTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wcg-clean-verify-'));
    tempWorktreeDir = path.join(baseTmp, 'repo');
    console.log(`[Release Verifier] Creating clean detached git worktree at ${tempWorktreeDir}...`);
    const wtAdd = spawnSync('git', ['worktree', 'add', '--detach', tempWorktreeDir, 'HEAD'], {
      cwd: PRIMARY_REPO_ROOT,
      encoding: 'utf8',
    });
    if (wtAdd.status !== 0) {
      console.error('Failed to create clean git worktree:', wtAdd.stderr || wtAdd.stdout);
      fs.rmSync(baseTmp, { recursive: true, force: true });
      process.exit(1);
    }
    // Link node_modules via directory junction (zero copy, leaves git status completely clean because node_modules is gitignored)
    const srcNm = path.join(PRIMARY_REPO_ROOT, 'node_modules');
    const dstNm = path.join(tempWorktreeDir, 'node_modules');
    if (fs.existsSync(srcNm) && !fs.existsSync(dstNm)) {
      fs.symlinkSync(srcNm, dstNm, process.platform === 'win32' ? 'junction' : 'dir');
    }
    // Also copy dist/ if present so post-build lean check sees built output, or build fresh inside clean worktree!
    const buildInWt = spawnSync(
      process.platform === 'win32' ? 'cmd.exe' : NPM_CMD,
      process.platform === 'win32' ? ['/c', NPM_CMD, 'run', 'build', '--', '--require-clean'] : ['run', 'build', '--', '--require-clean'],
      { cwd: tempWorktreeDir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 300000 }
    );
    if (buildInWt.status !== 0) {
      console.error('Clean worktree build failed:', buildInWt.stdout, buildInWt.stderr);
      spawnSync('git', ['worktree', 'remove', '--force', tempWorktreeDir], { cwd: PRIMARY_REPO_ROOT });
      fs.rmSync(baseTmp, { recursive: true, force: true });
      process.exit(1);
    }
    fs.writeFileSync(
      path.join(OUT_DOCS_DIR, 'build_success.log'),
      `${buildInWt.stdout || ''}${buildInWt.stderr || ''}\n---\nVERIFIED_SHA=${getGitSha(tempWorktreeDir).sha} DIRTY_FILES=${getGitSha(tempWorktreeDir).dirtyCount} BUILD_EXIT=${buildInWt.status}\n`,
      'utf8'
    );
    execRoot = tempWorktreeDir;
  }

  try {
    const TSC_BIN = path.join(execRoot, 'node_modules', 'typescript', 'bin', 'tsc');
    const git = getGitSha(execRoot);
    const totalTestSuites = countTestScripts(execRoot);

    function runAndLog({ cmd, args, logFile, exitLabel, envExtra = {}, timeoutMs = 600000 }) {
      const startedAt = new Date().toISOString();
      const useCmdWrapper = process.platform === 'win32' && cmd.endsWith('.cmd');
      const spawnCmd = useCmdWrapper ? 'cmd.exe' : cmd;
      const spawnArgs = useCmdWrapper ? ['/c', cmd, ...args] : args;
      const res = spawnSync(spawnCmd, spawnArgs, {
        cwd: execRoot,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        timeout: timeoutMs,
        env: { ...process.env, ...envExtra },
      });
      const exitCode = typeof res.status === 'number' ? res.status : 1;
      const rawOutput = `${res.stdout || ''}${res.stderr || ''}`;
      const gitNow = getGitSha(execRoot);
      const fullLog =
        rawOutput +
        `\n---\n` +
        `VERIFIED_SHA=${gitNow.sha} DIRTY_FILES=${gitNow.dirtyCount} CLEAN_WORKTREE=${USE_CLEAN_WORKTREE} STARTED_AT=${startedAt} FINISHED_AT=${new Date().toISOString()}\n` +
        `${exitLabel}=${exitCode}\n`;
      // Always write logs to PRIMARY_REPO_ROOT/docs so execRoot stays 100% clean (DIRTY_FILES=0)!
      fs.writeFileSync(path.join(OUT_DOCS_DIR, logFile), fullLog, 'utf8');
      return { exitCode, rawOutput, logFile: `docs/${logFile}`, dirtyFilesAfter: gitNow.dirtyCount };
    }

    const summary = {
      sha: git.sha,
      dirtyFiles: git.dirtyCount,
      cleanWorktree: USE_CLEAN_WORKTREE,
      totalTestSuites,
      timestamp: new Date().toISOString(),
      checks: {},
    };

    console.log(`[Release Verifier] SHA=${git.sha} (dirty=${git.dirtyCount}, cleanWorktree=${USE_CLEAN_WORKTREE}, suites=${totalTestSuites})`);

    // 1. Pass 1: tsc -p tsconfig.homepage.json --noEmit
    console.log('1/7 Running tsc Pass 1 (tsconfig.homepage.json)...');
    const tsc1 = runAndLog({
      cmd: process.execPath,
      args: [TSC_BIN, '-p', 'tsconfig.homepage.json', '--noEmit'],
      logFile: 'tsc_check_success.log',
      exitLabel: 'PASS1_EXIT',
    });
    summary.checks.tscPass1 = { exitCode: tsc1.exitCode, logFile: tsc1.logFile, dirtyFiles: tsc1.dirtyFilesAfter };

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
      path.join(OUT_DOCS_DIR, 'tsc_full_check.log'),
      `TSC_FULL_SUMMARY=${JSON.stringify(tsc2Stats)}\n`,
      'utf8'
    );
    summary.checks.tscPass2 = {
      exitCode: tsc2.exitCode,
      logFile: tsc2.logFile,
      dirtyFiles: tsc2.dirtyFilesAfter,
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
    summary.checks.rule10 = { exitCode: rule10.exitCode, logFile: rule10.logFile, dirtyFiles: rule10.dirtyFilesAfter };

    // 4. i18n check
    console.log('4/7 Running check:i18n...');
    const i18n = runAndLog({
      cmd: NPM_CMD,
      args: ['run', 'check:i18n'],
      logFile: 'i18n_check.log',
      exitLabel: 'I18N_EXIT',
    });
    summary.checks.i18n = { exitCode: i18n.exitCode, logFile: i18n.logFile, dirtyFiles: i18n.dirtyFilesAfter };

    // 5. Lean budgets check
    console.log('5/7 Running check:lean...');
    const lean = runAndLog({
      cmd: NPM_CMD,
      args: ['run', 'check:lean'],
      logFile: 'lean_check.log',
      exitLabel: 'LEAN_EXIT',
    });
    summary.checks.lean = { exitCode: lean.exitCode, logFile: lean.logFile, dirtyFiles: lean.dirtyFilesAfter };

    // 6. Full automated test suite
    if (!SKIP_FULL_TEST) {
      console.log(`6/7 Running npm test (full ${totalTestSuites}-script regression suite)...`);
      const tests = runAndLog({
        cmd: NPM_CMD,
        args: ['test'],
        logFile: 'test_suite_full.log',
        exitLabel: 'FULL_SUITE_EXIT',
        envExtra: {
          TRUST_E2E_LOG_PATH: path.join(OUT_DOCS_DIR, 'trust_visual_check.log'),
        },
        timeoutMs: 600000,
      });
      const passCount = (tests.rawOutput.match(/✅/g) || []).length;
      const failCount = (tests.rawOutput.match(/❌/g) || []).length;
      summary.checks.fullTestSuite = {
        exitCode: tests.exitCode,
        logFile: tests.logFile,
        dirtyFiles: tests.dirtyFilesAfter,
        suitesCount: totalTestSuites,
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
        dirtyFiles: browserTest.dirtyFilesAfter,
      };
    }

    const summaryPath = path.join(OUT_DOCS_DIR, 'release_verification_summary.json');
    fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2) + '\n', 'utf8');
    console.log('\nRELEASE_VERIFICATION_SUMMARY=' + JSON.stringify(summary));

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
      process.exitCode = 1;
      return;
    }
    console.log('\n✅ All release verification gates PASSED with real numeric exit codes!');
  } finally {
    if (tempWorktreeDir) {
      const parentTmp = path.dirname(tempWorktreeDir);
      try {
        const dstNm = path.join(tempWorktreeDir, 'node_modules');
        if (fs.existsSync(dstNm)) fs.unlinkSync(dstNm);
      } catch {}
      spawnSync('git', ['worktree', 'remove', '--force', tempWorktreeDir], { cwd: PRIMARY_REPO_ROOT });
      try {
        fs.rmSync(parentTmp, { recursive: true, force: true });
      } catch {}
    }
  }
}

main();
