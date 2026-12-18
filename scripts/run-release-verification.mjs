#!/usr/bin/env node
/**
 * scripts/run-release-verification.mjs
 *
 * Cross-platform Node release verification runner (8-Gate Clean-Worktree + Build-Once Export).
 * - Executes verification gates inside a clean detached `git worktree` of `HEAD` (`DIRTY_FILES=0`).
 * - Passes ONLY explicitly allowlisted public frontend env (`VITE_TURNSTILE_SITE_KEY`, `VITE_GOOGLE_CLIENT_ID`) — never copies `.env*`.
 * - Enforces strict `tscPass2 <= 1601` baseline (`baselineCurrentSha: 4b4e86c`) separately from raw `tscFullExitCode`.
 * - Runs final UTF-8 & hygiene gate (`utf8LogGuard`) AFTER all prior gates finish writing logs into `OUT_DOCS_DIR`, writing its output to
 *   `utf8_log_guard.log` without self-scanning an in-flight file.
 * - Sets `finishedAt` & `timestamp = finishedAt` AFTER the final gate completes, and records explicit
 *   `status: 'passed' | 'failed' | 'skipped'` + exact `executedGatesCount` / `executedSuitesCount`.
 * - Optionally exports the single verified `dist/` (`--export-dist=<dir>`) + full every-file SHA-256 manifest
 *   outside `dist/` (`--manifest-out=<path>`) and verifies parity before exit so `deploy-all.mjs` uploads
 *   the EXACT verified artifact without rebuilding.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  computeDistManifest,
  verifyDistAgainstManifest,
  writeDistManifestFile,
} from './lib/dist-manifest.mjs';
import { inspectLogFileEncoding, scanDocsLogEncodings } from './check-docs-logs-utf8.mjs';
import { formatLogPathLabel, inspectLogHygiene, sanitizeLogText } from './lib/log-sanitizer.mjs';

export const TSC_PASS2_BASELINE_HISTORICAL = 1612;
export const TSC_PASS2_BASELINE_CURRENT = 1601;
export const TSC_PASS2_BASELINE_CURRENT_SHA = '4b4e86c';

export const ALLOWLISTED_PUBLIC_FRONTEND_ENV_KEYS = [
  'VITE_TURNSTILE_SITE_KEY',
  'VITE_GOOGLE_CLIENT_ID',
];

export function evaluateTscPass2Baseline(totalErrors, baseline = TSC_PASS2_BASELINE_CURRENT) {
  const deltaVsCurrentBaseline = totalErrors - baseline;
  return {
    baselineCurrent: baseline,
    baselineCurrentSha: TSC_PASS2_BASELINE_CURRENT_SHA,
    deltaVsCurrentBaseline,
    baselineGatePassed: totalErrors <= baseline,
  };
}

export function evaluateTscPerFileDiffAndRatchet({
  totalErrors,
  byFile = {},
  changedFiles = [],
  baselineData = null,
  hardCeiling = TSC_PASS2_BASELINE_CURRENT,
  diffGateResult = null,
}) {
  const effectiveMaxTotal =
    baselineData && typeof baselineData.maxTotalErrors === 'number'
      ? Math.min(hardCeiling, baselineData.maxTotalErrors)
      : hardCeiling;
  const totalCeilingPassed = totalErrors <= effectiveMaxTotal;

  const tsChangedFiles = Array.from(
    new Set(
      (changedFiles || [])
        .map((f) => String(f || '').trim().replace(/\\/g, '/').replace(/^\.\//, ''))
        .filter((f) => /\.(?:ts|tsx)$/i.test(f))
    )
  ).sort();

  const perFileRegressions = [];
  if (baselineData && baselineData.byFile && typeof baselineData.byFile === 'object') {
    const baseMap = baselineData.byFile;
    for (const file of tsChangedFiles) {
      const isNewFile = !Object.prototype.hasOwnProperty.call(baseMap, file);
      const beforeCount = isNewFile ? 0 : Number(baseMap[file] ?? 0);
      const afterCount = Number(byFile?.[file] ?? 0);
      if (afterCount > beforeCount) {
        perFileRegressions.push({
          file,
          isNewFile,
          beforeCount,
          afterCount,
          delta: afterCount - beforeCount,
        });
      }
    }
  }

  const diffGateOk = !diffGateResult || diffGateResult.ok !== false;
  const perFileDiffZeroPassed = diffGateOk && perFileRegressions.length === 0;
  const ratchetGatePassed = totalCeilingPassed && perFileDiffZeroPassed;
  const canRatchetDown = ratchetGatePassed && totalErrors < effectiveMaxTotal;

  return {
    effectiveMaxTotal,
    totalCeilingPassed,
    diffBaseMode: diffGateResult?.diffBaseMode || 'explicit_list',
    diffBaseSha: diffGateResult?.diffBaseSha || null,
    scopeLimited: Boolean(diffGateResult?.scopeLimited),
    ...(diffGateResult?.error ? { diffGateError: diffGateResult.error } : {}),
    checkedChangedTsFiles: tsChangedFiles.length,
    checkedChangedTsFileList: tsChangedFiles,
    perFileDiffZeroPassed,
    perFileRegressions,
    ratchetGatePassed,
    canRatchetDown,
  };
}

/**
 * Collects all changed files for Per-File Diff-Zero from `baselineSha` (in `scripts/tsc-baseline.json`)
 * through `HEAD` plus working-tree modifications and untracked files.
 *
 * Strictly verifies `baselineSha` exists AND is an ancestor of `HEAD` and checks every git exit code
 * (fail-closed on shallow clones or git failures unless explicit diagnostic fallback is opted in).
 */
export function collectChangedFilesForDiffGate(cwd, options = {}) {
  const baselineSha = typeof options?.baselineSha === 'string' ? options.baselineSha.trim() : '';
  const diagnosticHeadFallback = Boolean(options?.diagnosticHeadFallback);
  const runGitChecked = (args) => {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
    return {
      ok: r.status === 0,
      status: r.status,
      stdout: String(r.stdout || ''),
      stderr: String(r.stderr || '').trim(),
    };
  };

  let diffRangeArgs = null;
  let diffBaseMode = 'baselineSha';
  let diffBaseSha = baselineSha || null;
  let scopeLimited = false;

  if (baselineSha) {
    const verifyCommit = runGitChecked(['rev-parse', '--verify', `${baselineSha}^{commit}`]);
    const isAncestor = verifyCommit.ok
      ? runGitChecked(['merge-base', '--is-ancestor', baselineSha, 'HEAD'])
      : { ok: false, stderr: verifyCommit.stderr };

    if (verifyCommit.ok && isAncestor.ok) {
      diffRangeArgs = ['diff', '--name-only', baselineSha, 'HEAD'];
    } else if (!diagnosticHeadFallback) {
      return {
        ok: false,
        files: [],
        diffBaseMode: 'baseline_missing',
        diffBaseSha: baselineSha,
        scopeLimited: true,
        error: `TSC_BASELINE_ANCESTOR_MISSING: baselineSha "${baselineSha}" is not an ancestor of HEAD (shallow clone or missing history). Fetch full history (git fetch --unshallow / actions/checkout fetch-depth: 0) before release verification.`,
      };
    }
  } else if (!diagnosticHeadFallback) {
    return {
      ok: false,
      files: [],
      diffBaseMode: 'baseline_missing',
      diffBaseSha: null,
      scopeLimited: true,
      error: 'TSC_BASELINE_SHA_MISSING: scripts/tsc-baseline.json must specify a valid baselineSha.',
    };
  }

  if (!diffRangeArgs) {
    const hasParent = runGitChecked(['rev-parse', '--verify', 'HEAD~1^{commit}']);
    diffBaseMode = hasParent.ok ? 'HEAD~1_diagnostic_limited' : 'working_tree_only_diagnostic_limited';
    diffBaseSha = hasParent.ok ? 'HEAD~1' : 'HEAD';
    scopeLimited = true;
    diffRangeArgs = hasParent.ok ? ['diff', '--name-only', 'HEAD~1', 'HEAD'] : null;
  }

  const out = new Set();
  const cmds = [
    ...(diffRangeArgs ? [diffRangeArgs] : []),
    ['diff', '--name-only', 'HEAD'],
    ['ls-files', '--others', '--exclude-standard'],
  ];

  for (const args of cmds) {
    const r = runGitChecked(args);
    if (!r.ok) {
      return {
        ok: false,
        files: [],
        diffBaseMode,
        diffBaseSha,
        scopeLimited: true,
        error: `GIT_DIFF_GATE_FAILED: git ${args.join(' ')} exited with status ${r.status}: ${r.stderr}`,
      };
    }
    for (const line of r.stdout.split(/\r?\n/)) {
      const clean = line.trim().replace(/\\/g, '/');
      if (clean) out.add(clean);
    }
  }

  return {
    ok: true,
    files: Array.from(out).sort(),
    diffBaseMode,
    diffBaseSha,
    scopeLimited,
  };
}

export function analyzeTscErrors(rawOutput) {
  const lines = String(rawOutput || '').split(/\r?\n/);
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

  const baselineEval = evaluateTscPass2Baseline(totalErrors, TSC_PASS2_BASELINE_CURRENT);

  return {
    totalErrors,
    ...baselineEval,
    baselineA3f59aa: TSC_PASS2_BASELINE_HISTORICAL,
    deltaVsA3f59aa: totalErrors - TSC_PASS2_BASELINE_HISTORICAL,
    ts7016Migration0073,
    ts2339CodeInventory,
    byFile,
    topFiles,
    topCodes,
  };
}

function parseFlagValue(argv, flag) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === flag && argv[i + 1]) return argv[i + 1];
    if (a.startsWith(`${flag}=`)) return a.slice(flag.length + 1);
  }
  return null;
}

function readAllowlistedPublicEnv(repoRoot) {
  const out = {};
  // 1. Read from explicit key-only parse of local `.env.production` if present (never copy the file!)
  const envProdPath = path.join(repoRoot, '.env.production');
  if (fs.existsSync(envProdPath)) {
    try {
      const lines = fs.readFileSync(envProdPath, 'utf8').split(/\r?\n/);
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eq = line.indexOf('=');
        if (eq <= 0) continue;
        const key = line.slice(0, eq).trim();
        if (!ALLOWLISTED_PUBLIC_FRONTEND_ENV_KEYS.includes(key)) continue;
        let val = line.slice(eq + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (val) out[key] = val;
      }
    } catch {}
  }
  // 2. Explicit process.env overrides local file for allowlisted public keys
  for (const key of ALLOWLISTED_PUBLIC_FRONTEND_ENV_KEYS) {
    if (process.env[key] && String(process.env[key]).trim()) {
      out[key] = String(process.env[key]).trim();
    }
  }
  return out;
}

function getGitSha(cwd) {
  const r = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd, encoding: 'utf8' });
  const full = spawnSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' });
  const dirty = spawnSync('git', ['status', '--porcelain'], { cwd, encoding: 'utf8' });
  return {
    sha: (r.stdout || '').trim() || 'unknown',
    fullSha: (full.stdout || '').trim() || null,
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

function parseCanonicalLeanMetrics(rawOutput) {
  const m = String(rawOutput || '').match(/^CANONICAL_LEAN_METRICS=(\{.*\})$/m);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

function copyDirClean(srcDir, dstDir, repoRoot) {
  const absDst = path.resolve(dstDir);
  if (absDst === path.resolve(repoRoot) || absDst === path.parse(absDst).root) {
    throw new Error(`Refusing unsafe export-dist target: ${absDst}`);
  }
  if (fs.existsSync(absDst)) {
    fs.rmSync(absDst, { recursive: true, force: true });
  }
  fs.cpSync(srcDir, absDst, { recursive: true });
}

function main() {
  const argv = process.argv.slice(2);
  const PRIMARY_REPO_ROOT = process.cwd();
  const outDirArg = parseFlagValue(argv, '--out-dir');
  const OUT_DOCS_DIR = outDirArg
    ? path.resolve(PRIMARY_REPO_ROOT, outDirArg)
    : path.join(PRIMARY_REPO_ROOT, 'docs');
  fs.mkdirSync(OUT_DOCS_DIR, { recursive: true });

  const exportDistArg = parseFlagValue(argv, '--export-dist');
  const manifestOutArg = parseFlagValue(argv, '--manifest-out');

  const NPM_CMD = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const DEFAULT_CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

  const ARGS = new Set(argv);
  const SKIP_BROWSER = ARGS.has('--skip-browser');
  const SKIP_FULL_TEST = ARGS.has('--skip-tests');
  const USE_CLEAN_WORKTREE = ARGS.has('--clean-worktree');

  const runStartedAt = new Date().toISOString();
  const publicFrontendEnv = readAllowlistedPublicEnv(PRIMARY_REPO_ROOT);
  const publicEnvKeys = Object.keys(publicFrontendEnv).sort();
  const deterministicBuildTime = process.env.BUILD_TIME || new Date().toISOString();

  let execRoot = PRIMARY_REPO_ROOT;
  let tempWorktreeDir = null;
  let exportedManifestInfo = null;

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
    const srcNm = path.join(PRIMARY_REPO_ROOT, 'node_modules');
    const dstNm = path.join(tempWorktreeDir, 'node_modules');
    if (fs.existsSync(srcNm) && !fs.existsSync(dstNm)) {
      fs.symlinkSync(srcNm, dstNm, process.platform === 'win32' ? 'junction' : 'dir');
    }
    const buildInWt = spawnSync(
      process.platform === 'win32' ? 'cmd.exe' : NPM_CMD,
      process.platform === 'win32'
        ? ['/c', NPM_CMD, 'run', 'build', '--', '--require-clean']
        : ['run', 'build', '--', '--require-clean'],
      {
        cwd: tempWorktreeDir,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        timeout: 300000,
        env: {
          ...process.env,
          ...publicFrontendEnv,
          BUILD_TIME: deterministicBuildTime,
          NO_COLOR: '1',
          FORCE_COLOR: '0',
        },
      }
    );
    if (buildInWt.status !== 0) {
      console.error('Clean worktree build failed:', buildInWt.stdout, buildInWt.stderr);
      spawnSync('git', ['worktree', 'remove', '--force', tempWorktreeDir], { cwd: PRIMARY_REPO_ROOT });
      fs.rmSync(baseTmp, { recursive: true, force: true });
      process.exit(1);
    }
    const wtGit = getGitSha(tempWorktreeDir);
    const cleanBuildOutput = sanitizeLogText(`${buildInWt.stdout || ''}${buildInWt.stderr || ''}`, {
      repoRoot: PRIMARY_REPO_ROOT,
      extraRoots: [tempWorktreeDir],
    });
    fs.writeFileSync(
      path.join(OUT_DOCS_DIR, 'build_success.log'),
      `${cleanBuildOutput}\n---\nVERIFIED_SHA=${wtGit.sha} DIRTY_FILES=${wtGit.dirtyCount} PUBLIC_ENV_KEYS=${publicEnvKeys.join(',') || 'none'} BUILD_TIME=${deterministicBuildTime} BUILD_EXIT=${buildInWt.status}\n`,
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
        env: { ...process.env, ...publicFrontendEnv, NO_COLOR: '1', FORCE_COLOR: '0', ...envExtra },
      });
      const exitCode = typeof res.status === 'number' ? res.status : 1;
      const rawOutput = sanitizeLogText(`${res.stdout || ''}${res.stderr || ''}`, {
        repoRoot: PRIMARY_REPO_ROOT,
        extraRoots: tempWorktreeDir ? [tempWorktreeDir] : [],
      });
      const gitNow = getGitSha(execRoot);
      const finishedAt = new Date().toISOString();
      const fullLog =
        rawOutput +
        `\n---\n` +
        `VERIFIED_SHA=${gitNow.sha} DIRTY_FILES=${gitNow.dirtyCount} CLEAN_WORKTREE=${USE_CLEAN_WORKTREE} STARTED_AT=${startedAt} FINISHED_AT=${finishedAt}\n` +
        `${exitLabel}=${exitCode}\n`;
      fs.writeFileSync(path.join(OUT_DOCS_DIR, logFile), fullLog, 'utf8');
      return {
        exitCode,
        rawOutput,
        logFile: `docs/${logFile}`,
        dirtyFilesAfter: gitNow.dirtyCount,
        startedAt,
        finishedAt,
      };
    }

    const checks = {};

    console.log(
      `[Release Verifier] SHA=${git.sha} (dirty=${git.dirtyCount}, cleanWorktree=${USE_CLEAN_WORKTREE}, suites=${totalTestSuites}, publicEnvKeys=${publicEnvKeys.join(',') || 'none'})`
    );

    // 1. Pass 1: tsc -p tsconfig.homepage.json --noEmit
    console.log('1/10 Running tsc Pass 1 (tsconfig.homepage.json)...');
    const tsc1 = runAndLog({
      cmd: process.execPath,
      args: [TSC_BIN, '-p', 'tsconfig.homepage.json', '--noEmit'],
      logFile: 'tsc_check_success.log',
      exitLabel: 'PASS1_EXIT',
    });
    checks.tscPass1 = {
      status: tsc1.exitCode === 0 ? 'passed' : 'failed',
      exitCode: tsc1.exitCode,
      logFile: tsc1.logFile,
      dirtyFiles: tsc1.dirtyFilesAfter,
      finishedAt: tsc1.finishedAt,
    };

    // 2. Pass 2: Full repo tsc --noEmit + strict <= 1601 baseline + Per-File Diff-Zero Auto-Ratchet gate
    console.log(`2/10 Running tsc Pass 2 (full repo tsconfig.json, strict baseline <= ${TSC_PASS2_BASELINE_CURRENT} + per-file diff-zero)...`);
    const tsc2 = runAndLog({
      cmd: process.execPath,
      args: [TSC_BIN, '--noEmit'],
      logFile: 'tsc_full_check.log',
      exitLabel: 'PASS2_EXIT',
    });
    const { byFile: tsc2ByFile, ...tsc2Stats } = analyzeTscErrors(tsc2.rawOutput);
    const baselineJsonPath = fs.existsSync(path.join(execRoot, 'scripts', 'tsc-baseline.json'))
      ? path.join(execRoot, 'scripts', 'tsc-baseline.json')
      : path.join(PRIMARY_REPO_ROOT, 'scripts', 'tsc-baseline.json');
    const baselineData = fs.existsSync(baselineJsonPath)
      ? JSON.parse(fs.readFileSync(baselineJsonPath, 'utf8'))
      : null;
    const diffGateResult = collectChangedFilesForDiffGate(execRoot, {
      baselineSha: baselineData?.baselineSha || '',
      diagnosticHeadFallback: ARGS.has('--diagnostic-head-diff'),
    });
    const ratchetEval = evaluateTscPerFileDiffAndRatchet({
      totalErrors: tsc2Stats.totalErrors,
      byFile: tsc2ByFile,
      changedFiles: diffGateResult.files,
      baselineData,
      hardCeiling: TSC_PASS2_BASELINE_CURRENT,
      diffGateResult,
    });

    if (ARGS.has('--ratchet') && ratchetEval.canRatchetDown) {
      const sortedByFile = {};
      for (const k of Object.keys(tsc2ByFile).sort()) sortedByFile[k] = tsc2ByFile[k];
      const nextBaseline = {
        maxTotalErrors: tsc2Stats.totalErrors,
        baselineSha: git.sha,
        updatedAt: new Date().toISOString(),
        filesWithDebtCount: Object.keys(sortedByFile).length,
        byFile: sortedByFile,
      };
      fs.writeFileSync(
        path.join(PRIMARY_REPO_ROOT, 'scripts', 'tsc-baseline.json'),
        JSON.stringify(nextBaseline, null, 2) + '\n',
        'utf8'
      );
      ratchetEval.ratchetedTo = tsc2Stats.totalErrors;
    }

    fs.appendFileSync(
      path.join(OUT_DOCS_DIR, 'tsc_full_check.log'),
      `TSC_FULL_SUMMARY=${JSON.stringify({ tscFullExitCode: tsc2.exitCode, ...tsc2Stats, perFileRatchet: ratchetEval })}\n`,
      'utf8'
    );
    const tsc2GateOk =
      tsc2Stats.baselineGatePassed &&
      ratchetEval.ratchetGatePassed &&
      tsc2Stats.ts7016Migration0073 === 0 &&
      tsc2Stats.ts2339CodeInventory === 0;
    checks.tscPass2 = {
      status: tsc2GateOk ? 'passed' : 'failed',
      tscFullExitCode: tsc2.exitCode,
      exitCode: tsc2.exitCode,
      logFile: tsc2.logFile,
      dirtyFiles: tsc2.dirtyFilesAfter,
      finishedAt: tsc2.finishedAt,
      ...tsc2Stats,
      perFileRatchet: ratchetEval,
    };

    // 3. Rule 10 secrets check
    console.log('3/10 Running check:rule10...');
    const rule10 = runAndLog({
      cmd: NPM_CMD,
      args: ['run', 'check:rule10'],
      logFile: 'rule10_secrets_check.log',
      exitLabel: 'RULE10_EXIT',
    });
    checks.rule10 = {
      status: rule10.exitCode === 0 ? 'passed' : 'failed',
      exitCode: rule10.exitCode,
      logFile: rule10.logFile,
      dirtyFiles: rule10.dirtyFilesAfter,
      finishedAt: rule10.finishedAt,
    };

    // 4. i18n check
    console.log('4/10 Running check:i18n...');
    const i18n = runAndLog({
      cmd: NPM_CMD,
      args: ['run', 'check:i18n'],
      logFile: 'i18n_check.log',
      exitLabel: 'I18N_EXIT',
    });
    checks.i18n = {
      status: i18n.exitCode === 0 ? 'passed' : 'failed',
      exitCode: i18n.exitCode,
      logFile: i18n.logFile,
      dirtyFiles: i18n.dirtyFilesAfter,
      finishedAt: i18n.finishedAt,
    };

    // 4b (§5b post-55979bb). Locale parity check (6-language symmetric leaf-key & placeholder verification)
    console.log('5/10 Running check:locale-parity...');
    const localeParity = runAndLog({
      cmd: NPM_CMD,
      args: ['run', 'check:locale-parity'],
      logFile: 'locale_parity_check.log',
      exitLabel: 'LOCALE_PARITY_EXIT',
    });
    let localeParityMeta = null;
    try {
      const jsonStart = localeParity.rawOutput.indexOf('{');
      const jsonEnd = localeParity.rawOutput.lastIndexOf('}');
      if (jsonStart !== -1 && jsonEnd > jsonStart) {
        const parsed = JSON.parse(localeParity.rawOutput.slice(jsonStart, jsonEnd + 1));
        if (parsed && typeof parsed.referenceLeafCount === 'number') {
          localeParityMeta = {
            referenceLeafCount: parsed.referenceLeafCount,
            checkedLanguages: Array.isArray(parsed.checkedLanguages) ? parsed.checkedLanguages : [],
          };
        }
      }
    } catch {}
    checks.localeParity = {
      status: localeParity.exitCode === 0 ? 'passed' : 'failed',
      exitCode: localeParity.exitCode,
      logFile: localeParity.logFile,
      dirtyFiles: localeParity.dirtyFilesAfter,
      finishedAt: localeParity.finishedAt,
      ...(localeParityMeta || {}),
    };

    // 5a (PLAN-01 v2 / CI-05). English-First Codebase Guard (0 Vietnamese diacritics outside 8 VI locale packs)
    console.log('5a/10 Running check:no-vietnamese...');
    const noVietnamese = runAndLog({
      cmd: NPM_CMD,
      args: ['run', 'check:no-vietnamese'],
      logFile: 'no_vietnamese_check.log',
      exitLabel: 'NO_VIETNAMESE_EXIT',
    });
    checks.noVietnamese = {
      status: noVietnamese.exitCode === 0 ? 'passed' : 'failed',
      exitCode: noVietnamese.exitCode,
      logFile: noVietnamese.logFile,
      dirtyFiles: noVietnamese.dirtyFilesAfter,
      finishedAt: noVietnamese.finishedAt,
    };

    // 5b (Suite #126). EU & Global Legal Neutrality Guard (0 VN laws/decrees/MOIT/agency lock-in)
    console.log('5b/10 Running check:legal-neutrality (Suite #126 guard)...');
    const legalNeutrality = runAndLog({
      cmd: NPM_CMD,
      args: ['run', 'check:legal-neutrality'],
      logFile: 'legal_neutrality_check.log',
      exitLabel: 'LEGAL_NEUTRALITY_EXIT',
    });
    checks.legalNeutrality = {
      status: legalNeutrality.exitCode === 0 ? 'passed' : 'failed',
      exitCode: legalNeutrality.exitCode,
      logFile: legalNeutrality.logFile,
      dirtyFiles: legalNeutrality.dirtyFilesAfter,
      finishedAt: legalNeutrality.finishedAt,
    };

    // 5c (CI-05). React Hooks AST Order Guard (0 hooks called after conditional return)
    console.log('5c/10 Running check:hooks...');
    const hooks = runAndLog({
      cmd: NPM_CMD,
      args: ['run', 'check:hooks'],
      logFile: 'hooks_check.log',
      exitLabel: 'HOOKS_EXIT',
    });
    checks.hooks = {
      status: hooks.exitCode === 0 ? 'passed' : 'failed',
      exitCode: hooks.exitCode,
      logFile: hooks.logFile,
      dirtyFiles: hooks.dirtyFilesAfter,
      finishedAt: hooks.finishedAt,
    };

    // 5d (Tier 13). Configuration Activation Readiness Guard (.env.example parity, zero static secret fallback, zero backend Math.random)
    console.log('5d/10 Running check:config-readiness...');
    const configReadiness = runAndLog({
      cmd: NPM_CMD,
      args: ['run', 'check:config-readiness'],
      logFile: 'config_readiness_check.log',
      exitLabel: 'CONFIG_READINESS_EXIT',
    });
    checks.configReadiness = {
      status: configReadiness.exitCode === 0 ? 'passed' : 'failed',
      exitCode: configReadiness.exitCode,
      logFile: configReadiness.logFile,
      dirtyFiles: configReadiness.dirtyFilesAfter,
      finishedAt: configReadiness.finishedAt,
    };

    // 6. Lean budgets check (+ canonical metrics)
    console.log('6/10 Running check:lean...');
    const lean = runAndLog({
      cmd: NPM_CMD,
      args: ['run', 'check:lean'],
      logFile: 'lean_check.log',
      exitLabel: 'LEAN_EXIT',
    });
    const canonicalLeanMetrics = parseCanonicalLeanMetrics(lean.rawOutput);
    checks.lean = {
      status: lean.exitCode === 0 ? 'passed' : 'failed',
      exitCode: lean.exitCode,
      logFile: lean.logFile,
      dirtyFiles: lean.dirtyFilesAfter,
      finishedAt: lean.finishedAt,
      canonicalLeanMetrics,
    };

    // 6. Full automated test suite (spawn via Node run-smart-tests.mjs --all so Windows cmd.exe never hits 0xC0000409 stack overflow on 93+ && chains)
    let executedSuitesCount = 0;
    if (!SKIP_FULL_TEST) {
      console.log(`7/10 Running full ${totalTestSuites}-script regression suite via run-smart-tests.mjs --all...`);
      const tests = runAndLog({
        cmd: process.execPath,
        args: ['scripts/run-smart-tests.mjs', '--all'],
        logFile: 'test_suite_full.log',
        exitLabel: 'FULL_SUITE_EXIT',
        envExtra: {
          TRUST_E2E_LOG_PATH: path.join(OUT_DOCS_DIR, 'trust_visual_check.log'),
        },
        timeoutMs: 900000, // 15 min ceiling for 127+ suites (including Wrangler D1 E2E on Windows)
      });
      const passCount = (tests.rawOutput.match(/✅/g) || []).length;
      const subCheckCount = (tests.rawOutput.match(/✓/g) || []).length;
      const failCount = (tests.rawOutput.match(/❌/g) || []).length;
      executedSuitesCount = totalTestSuites;
      checks.fullTestSuite = {
        status: tests.exitCode === 0 ? 'passed' : 'failed',
        exitCode: tests.exitCode,
        logFile: tests.logFile,
        dirtyFiles: tests.dirtyFilesAfter,
        finishedAt: tests.finishedAt,
        suitesCount: totalTestSuites,
        executedSuitesCount,
        checkmarksPassed: passCount,
        subCheckmarksPassed: subCheckCount,
        totalPassMarkers: passCount + subCheckCount,
        checkmarksFailed: failCount,
      };
    } else {
      checks.fullTestSuite = {
        status: 'skipped',
        exitCode: null,
        logFile: null,
        suitesCount: totalTestSuites,
        executedSuitesCount: 0,
      };
    }

    // 7. Real Chromium cart risk browser test
    if (!SKIP_BROWSER) {
      console.log('8/10 Running test:cart-risk-browser...');
      const chromeBin = process.env.CHROMIUM || (fs.existsSync(DEFAULT_CHROME) ? DEFAULT_CHROME : '');
      const browserTest = runAndLog({
        cmd: NPM_CMD,
        args: ['run', 'test:cart-risk-browser'],
        logFile: 'cart_risk_browser.log',
        exitLabel: 'CART_BROWSER_EXIT',
        envExtra: chromeBin ? { CHROMIUM: chromeBin } : {},
        timeoutMs: 180000,
      });
      checks.cartRiskBrowser = {
        status: browserTest.exitCode === 0 ? 'passed' : 'failed',
        exitCode: browserTest.exitCode,
        logFile: browserTest.logFile,
        dirtyFiles: browserTest.dirtyFilesAfter,
        finishedAt: browserTest.finishedAt,
      };
    } else {
      checks.cartRiskBrowser = {
        status: 'skipped',
        exitCode: null,
        logFile: null,
      };
    }

    // 9 (§4p post-55979bb). Release report & cold-review integrity check
    console.log('9/10 Running check:report-integrity...');
    const reportIntegrity = runAndLog({
      cmd: NPM_CMD,
      args: ['run', 'check:report-integrity'],
      logFile: 'report_integrity_check.log',
      exitLabel: 'REPORT_INTEGRITY_EXIT',
    });
    checks.reportIntegrity = {
      status: reportIntegrity.exitCode === 0 ? 'passed' : 'failed',
      exitCode: reportIntegrity.exitCode,
      logFile: reportIntegrity.logFile,
      dirtyFiles: reportIntegrity.dirtyFilesAfter,
      finishedAt: reportIntegrity.finishedAt,
    };

    // 9b (CI-05). Pre-commit & memory compaction guardrails check
    console.log('9b/10 Running check:guardrails...');
    const guardrails = runAndLog({
      cmd: NPM_CMD,
      args: ['run', 'check:guardrails'],
      logFile: 'guardrails_check.log',
      exitLabel: 'GUARDRAILS_EXIT',
    });
    checks.guardrails = {
      status: guardrails.exitCode === 0 ? 'passed' : 'failed',
      exitCode: guardrails.exitCode,
      logFile: guardrails.logFile,
      dirtyFiles: guardrails.dirtyFilesAfter,
      finishedAt: guardrails.finishedAt,
    };

    // 10. UTF-8 Log Guard on OUT_DOCS_DIR (AFTER prior gates finished writing logs; excludes utf8_log_guard.log while writing!)
    console.log('10/10 Running UTF-8 Log Guard on generated logs...');
    const utf8StartedAt = new Date().toISOString();
    const utf8LogPath = path.join(OUT_DOCS_DIR, 'utf8_log_guard.log');
    const extraGateLogs = [
      'locale_parity_check.log',
      'no_vietnamese_check.log',
      'legal_neutrality_check.log',
      'hooks_check.log',
      'report_integrity_check.log',
      'guardrails_check.log',
    ]
      .map((name) => path.join(OUT_DOCS_DIR, name))
      .filter((p) => fs.existsSync(p));
    const utf8Scan = scanDocsLogEncodings(OUT_DOCS_DIR, extraGateLogs, {
      excludeNames: ['utf8_log_guard.log', 'release_verification_summary.json'],
      checkHygiene: true,
    });
    const utf8Exit = utf8Scan.ok ? 0 : 1;
    const utf8FinishedAt = new Date().toISOString();
    const gitNow8 = getGitSha(execRoot);
    const utf8Lines = [
      `[UTF-8 Log Guard] Dir=${formatLogPathLabel(OUT_DOCS_DIR, PRIMARY_REPO_ROOT, 'SCRATCH_VERIFY')}`,
      `[UTF-8 Log Guard] Scanned ${utf8Scan.checked.length} monitored release log file(s) (excluding self log while writing, hygiene=strict).`,
      ...utf8Scan.failures.map((f) => `  FAIL: ${f.file} -> ${f.reason || `detected ${f.encoding}`} (${f.bytes} B)`),
      `---`,
      `VERIFIED_SHA=${gitNow8.sha} DIRTY_FILES=${gitNow8.dirtyCount} CLEAN_WORKTREE=${USE_CLEAN_WORKTREE} STARTED_AT=${utf8StartedAt} FINISHED_AT=${utf8FinishedAt}`,
      `UTF8_LOG_GUARD_EXIT=${utf8Exit} (checked=${utf8Scan.checked.length}, failed=${utf8Scan.failures.length})`,
    ];
    fs.writeFileSync(utf8LogPath, utf8Lines.join('\n') + '\n', 'utf8');
    const selfUtf8 = inspectLogFileEncoding(utf8LogPath);
    const utf8FinalOk = utf8Scan.ok && selfUtf8.ok;
    checks.utf8LogGuard = {
      status: utf8FinalOk ? 'passed' : 'failed',
      exitCode: utf8FinalOk ? 0 : 1,
      logFile: 'docs/utf8_log_guard.log',
      dirtyFiles: gitNow8.dirtyCount,
      checkedFiles: utf8Scan.checked.length,
      failedFiles: utf8Scan.failures.length,
      selfLogEncoding: selfUtf8.encoding,
      finishedAt: utf8FinishedAt,
    };

    // Optional Build-Once Export: copy verified dist/ + write full every-file SHA-256 manifest OUTSIDE dist/
    const builtDistDir = path.join(execRoot, 'dist');
    const resolvedManifestPath = manifestOutArg
      ? path.resolve(PRIMARY_REPO_ROOT, manifestOutArg)
      : exportDistArg
        ? path.resolve(PRIMARY_REPO_ROOT, '.verified-dist-manifest.json')
        : null;

    if (fs.existsSync(builtDistDir) && (exportDistArg || resolvedManifestPath)) {
      const targetDistDir = exportDistArg
        ? path.resolve(PRIMARY_REPO_ROOT, exportDistArg)
        : builtDistDir;
      if (exportDistArg && path.resolve(builtDistDir) !== targetDistDir) {
        copyDirClean(builtDistDir, targetDistDir, PRIMARY_REPO_ROOT);
      }
      const manifest = computeDistManifest({
        distDir: targetDistDir,
        sha: git.sha,
        fullSha: git.fullSha,
        buildTime: deterministicBuildTime,
        publicEnvKeys,
      });
      const writtenPath = writeDistManifestFile(manifest, resolvedManifestPath, targetDistDir);
      const parity = verifyDistAgainstManifest({
        distDir: targetDistDir,
        manifestPath: writtenPath,
        expectedShortSha: git.sha,
      });
      if (!parity.ok) {
        throw new Error(`Exported dist parity verification failed: ${parity.errors.join(' | ')}`);
      }
      exportedManifestInfo = {
        distDir: formatLogPathLabel(targetDistDir, PRIMARY_REPO_ROOT, 'EXTERNAL_DIST') || 'dist',
        manifestPath: formatLogPathLabel(writtenPath, PRIMARY_REPO_ROOT, 'EXTERNAL_MANIFEST'),
        totalFiles: manifest.totalFiles,
        totalBytes: manifest.totalBytes,
        manifestDigestSha256: manifest.manifestDigestSha256,
        canonicalLeanMetrics: manifest.canonicalLeanMetrics,
      };
      console.log(
        `[Release Verifier] Verified dist exported to "${exportedManifestInfo.distDir}" with full manifest "${exportedManifestInfo.manifestPath}" (files=${manifest.totalFiles}, digest=${manifest.manifestDigestSha256.slice(0, 16)})`
      );
    }

    const allGateEntries = Object.values(checks);
    const executedGatesCount = allGateEntries.filter((c) => c.status !== 'skipped').length;
    const passedGatesCount = allGateEntries.filter((c) => c.status === 'passed').length;
    const failedGatesCount = allGateEntries.filter((c) => c.status === 'failed').length;
    const skippedGatesCount = allGateEntries.filter((c) => c.status === 'skipped').length;

    const mergedCanonicalLeanMetrics = exportedManifestInfo?.canonicalLeanMetrics
      ? {
          ...exportedManifestInfo.canonicalLeanMetrics,
          ...(canonicalLeanMetrics?.adminAppMarginBytes !== undefined
            ? {
                adminAppMarginBytes: canonicalLeanMetrics.adminAppMarginBytes,
                adminAppMarginKiB: canonicalLeanMetrics.adminAppMarginKiB,
              }
            : {}),
          ...(canonicalLeanMetrics?.trackedChunks ? { trackedChunks: canonicalLeanMetrics.trackedChunks } : {}),
        }
      : canonicalLeanMetrics || null;

    // Set finishedAt & timestamp strictly AFTER the final gate has completed (Koda K6 / Appendix §4)
    const runFinishedAt = new Date().toISOString();
    const summary = {
      sha: git.sha,
      fullSha: git.fullSha,
      dirtyFiles: git.dirtyCount,
      cleanWorktree: USE_CLEAN_WORKTREE,
      publicEnvKeys,
      buildTime: deterministicBuildTime,
      totalGates: allGateEntries.length,
      executedGatesCount,
      passedGatesCount,
      failedGatesCount,
      skippedGatesCount,
      totalTestSuites,
      executedSuitesCount,
      startedAt: runStartedAt,
      finishedAt: runFinishedAt,
      timestamp: runFinishedAt,
      canonicalLeanMetrics: mergedCanonicalLeanMetrics,
      verifiedArtifact: exportedManifestInfo,
      checks,
    };

    const summaryPath = path.join(OUT_DOCS_DIR, 'release_verification_summary.json');
    const summaryJsonText = JSON.stringify(summary, null, 2) + '\n';
    const summaryHygiene = inspectLogHygiene(summaryJsonText);
    fs.writeFileSync(summaryPath, summaryJsonText, 'utf8');
    console.log('\nRELEASE_VERIFICATION_SUMMARY=' + JSON.stringify(summary));

    const failures = [];
    if (tsc1.exitCode !== 0) failures.push('tscPass1');
    if (!tsc2Stats.baselineGatePassed) {
      failures.push(
        `tscPass2 regressed (${tsc2Stats.totalErrors} > baseline ${TSC_PASS2_BASELINE_CURRENT}, delta=+${tsc2Stats.deltaVsCurrentBaseline})`
      );
    }
    if (!checks.tscPass2.perFileRatchet.totalCeilingPassed) {
      failures.push(
        `tscPass2 exceeded ratcheted ceiling (${tsc2Stats.totalErrors} > ${checks.tscPass2.perFileRatchet.effectiveMaxTotal})`
      );
    }
    if (!checks.tscPass2.perFileRatchet.perFileDiffZeroPassed) {
      const regList = checks.tscPass2.perFileRatchet.perFileRegressions
        .map((r) => `${r.file}:${r.beforeCount}->${r.afterCount}`)
        .join(', ');
      failures.push(`tscPass2 per-file diff-zero regressed (${regList})`);
    }
    if (tsc2Stats.ts7016Migration0073 > 0) failures.push('TS7016 on migration_0073_spec still present');
    if (tsc2Stats.ts2339CodeInventory > 0) failures.push('TS2339 refreshFromServer still present');
    if (rule10.exitCode !== 0) failures.push('rule10');
    if (i18n.exitCode !== 0) failures.push('i18n');
    if (localeParity.exitCode !== 0) failures.push('localeParity');
    if (noVietnamese.exitCode !== 0) failures.push('noVietnamese');
    if (legalNeutrality.exitCode !== 0) failures.push('legalNeutrality');
    if (hooks.exitCode !== 0) failures.push('hooks');
    if (configReadiness.exitCode !== 0) failures.push('configReadiness');
    if (lean.exitCode !== 0) failures.push('lean');
    if (checks.fullTestSuite.status === 'failed') failures.push('fullTestSuite');
    if (checks.cartRiskBrowser.status === 'failed') failures.push('cartRiskBrowser');
    if (reportIntegrity.exitCode !== 0) failures.push('reportIntegrity');
    if (guardrails.exitCode !== 0) failures.push('guardrails');
    if (!utf8FinalOk) failures.push('utf8LogGuard');
    if (!summaryHygiene.ok) {
      failures.push(`summaryLogHygiene (ansi=${summaryHygiene.ansiCount}, hostPaths=${summaryHygiene.hostPathCount})`);
    }

    if (failures.length > 0) {
      console.error(`\n❌ Release verification failed gates: ${failures.join(', ')}`);
      process.exitCode = 1;
      return;
    }
    console.log(
      `\n✅ All ${passedGatesCount}/${executedGatesCount} executed release verification gates PASSED (${skippedGatesCount} skipped)!`
    );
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

const isDirectEntry =
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('run-release-verification.mjs');

if (isDirectEntry) {
  main();
}
