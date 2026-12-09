#!/usr/bin/env node
/**
 * scripts/update-tsc-baseline.mjs
 *
 * One-way TypeScript Ratchet Baseline Updater & Per-Commit Audit Logger (`scripts/tsc-baseline.json`).
 * - Default (`npm run tsc:ratchet`): ONLY lowers `maxTotalErrors` and per-file counts (refuses to raise any count
 *   unless `--init` is explicitly passed).
 * - `--verify-only`: runs full `tsc --noEmit` + Per-File Diff-Zero evaluation against current `scripts/tsc-baseline.json`
 *   without rewriting `scripts/tsc-baseline.json`.
 * - `--write-log` or `--log-file <path>`: writes a clean, UTF-8, ANSI-free, host-path-free audit log
 *   (`docs/tsc_ratchet_<headSha>.log`) documenting every commit and every changed `.ts`/`.tsx` file checked since
 *   `prev.baselineSha` (closing INFO-4 traceability across multi-commit release series).
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  collectChangedFilesForDiffGate,
  evaluateTscPerFileDiffAndRatchet,
  TSC_PASS2_BASELINE_CURRENT,
} from './run-release-verification.mjs';
import { formatLogPathLabel, inspectLogHygiene, sanitizeLogText } from './lib/log-sanitizer.mjs';

export function parseTscByFile(rawOutput) {
  const byFile = {};
  let totalErrors = 0;
  for (const line of String(rawOutput || '').split(/\r?\n/)) {
    const m = line.match(/^([^(\r\n]+)\(\d+,\d+\):\s+error\s+(TS\d+):/);
    if (!m) continue;
    totalErrors += 1;
    const file = m[1].replace(/\\/g, '/');
    byFile[file] = (byFile[file] || 0) + 1;
  }
  const sortedByFile = {};
  for (const k of Object.keys(byFile).sort()) {
    sortedByFile[k] = byFile[k];
  }
  return { totalErrors, byFile: sortedByFile };
}

function parseCliArgs(argv) {
  let forceInit = false;
  let verifyOnly = false;
  let writeLog = false;
  let logFile = null;
  let baseShaOverride = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--init') forceInit = true;
    else if (a === '--verify-only') verifyOnly = true;
    else if (a === '--write-log') writeLog = true;
    else if (a === '--log-file' && argv[i + 1]) {
      logFile = argv[++i];
      writeLog = true;
    } else if (a.startsWith('--log-file=')) {
      logFile = a.slice('--log-file='.length);
      writeLog = true;
    } else if (a === '--base-sha' && argv[i + 1]) {
      baseShaOverride = argv[++i].trim();
    } else if (a.startsWith('--base-sha=')) {
      baseShaOverride = a.slice('--base-sha='.length).trim();
    }
  }
  return { forceInit, verifyOnly, writeLog, logFile, baseShaOverride };
}

export function listCommitsInRange(cwd, prevSha, headSha, spawnImpl = spawnSync) {
  if (!prevSha || !headSha || prevSha === headSha) {
    return { ok: true, commits: [], error: null };
  }
  const r = spawnImpl('git', ['log', '--oneline', `${prevSha}..${headSha}`], {
    cwd,
    encoding: 'utf8',
  });
  if (r?.error || r?.signal || r?.status !== 0) {
    const rawErr = String(r?.error?.message || r?.stderr || `git log exited with status ${r?.status ?? 'unknown'}`)
      .replace(/\s+/g, ' ')
      .trim();
    const errMsg = sanitizeLogText(rawErr, { repoRoot: cwd }).replace(/\s+/g, ' ').trim();
    return { ok: false, commits: [], error: errMsg || 'git log failed' };
  }
  const commits = String(r.stdout || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return { ok: true, commits, error: null };
}

export function buildTscRatchetLogText({
  timestampUtc,
  mode,
  headSha,
  prevBaselineSha,
  commitsInRange,
  gitLogError = null,
  prevMaxTotal,
  currentTotal,
  newMaxTotal,
  ratchetEval,
  prevByFile,
  currentByFile,
  exitCode,
  extraNotes = [],
}) {
  const deltaVsPrev = typeof prevMaxTotal === 'number' ? currentTotal - prevMaxTotal : 0;
  const lines = [];
  lines.push('# TypeScript Per-File Diff-Zero & Ratchet Audit Log');
  lines.push(`TIMESTAMP_UTC=${timestampUtc}`);
  lines.push(`MODE=${mode}`);
  lines.push(`HEAD_SHA=${headSha}`);
  lines.push(`PREV_BASELINE_SHA=${prevBaselineSha || 'none'}`);
  lines.push(`COMMIT_RANGE=${prevBaselineSha ? `${prevBaselineSha}..${headSha}` : headSha}`);
  lines.push(`COMMITS_IN_RANGE=${gitLogError ? 'ERROR' : commitsInRange.length}`);
  if (gitLogError) {
    lines.push(`GIT_LOG_ERROR=${gitLogError}`);
  }
  for (const c of commitsInRange) {
    lines.push(`  - ${c}`);
  }
  lines.push(`PREV_MAX_TOTAL=${prevMaxTotal ?? 'none'}`);
  lines.push(`CURRENT_TOTAL=${currentTotal}`);
  lines.push(`NEW_MAX_TOTAL=${newMaxTotal}`);
  lines.push(`DELTA_VS_PREV=${deltaVsPrev}`);
  lines.push(`CHECKED_CHANGED_TS_FILES=${ratchetEval.checkedChangedTsFiles}`);
  lines.push(`PER_FILE_DIFF_ZERO_PASSED=${ratchetEval.perFileDiffZeroPassed}`);
  lines.push(`RATCHET_GATE_PASSED=${ratchetEval.ratchetGatePassed}`);
  lines.push(`CAN_RATCHET_DOWN=${ratchetEval.canRatchetDown}`);
  lines.push('PER_FILE_BREAKDOWN:');
  if (ratchetEval.checkedChangedTsFileList.length === 0) {
    lines.push('  (no changed .ts/.tsx files in range)');
  } else {
    for (const file of ratchetEval.checkedChangedTsFileList) {
      const inBaseline = Boolean(prevByFile && Object.prototype.hasOwnProperty.call(prevByFile, file));
      const before = inBaseline ? Number(prevByFile[file] ?? 0) : 0;
      const after = Number(currentByFile[file] ?? 0);
      const d = after - before;
      lines.push(`  - ${file}: ${before} -> ${after} (delta=${d >= 0 ? `+${d}` : String(d)}, inBaseline=${inBaseline})`);
    }
  }
  if (ratchetEval.perFileRegressions.length > 0) {
    lines.push('PER_FILE_REGRESSIONS:');
    for (const reg of ratchetEval.perFileRegressions) {
      lines.push(`  FAIL: ${reg.file} (${reg.beforeCount} -> ${reg.afterCount}, +${reg.delta})`);
    }
  }
  for (const note of extraNotes) {
    lines.push(`NOTE=${note}`);
  }
  lines.push(`TSC_RATCHET_EXIT=${exitCode}`);
  return sanitizeLogText(lines.join('\n') + '\n', { repoRoot: process.cwd() });
}

function main() {
  const { forceInit, verifyOnly, writeLog, logFile, baseShaOverride } = parseCliArgs(process.argv.slice(2));
  const rootDir = process.cwd();
  const baselinePath = path.join(rootDir, 'scripts', 'tsc-baseline.json');
  const tscBin = path.join(rootDir, 'node_modules', 'typescript', 'bin', 'tsc');

  const res = spawnSync(process.execPath, [tscBin, '--noEmit'], {
    cwd: rootDir,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 180000,
  });
  if (res.error || res.signal || (res.status !== 0 && res.status !== 2)) {
    console.error(
      `[tsc:ratchet] tsc execution failed unexpectedly (status=${res.status}, signal=${res.signal || 'none'}, error=${res.error?.message || 'none'}).`
    );
    process.exit(1);
  }

  const { totalErrors, byFile } = parseTscByFile(`${res.stdout || ''}${res.stderr || ''}`);
  const shaRes = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: rootDir, encoding: 'utf8' });
  const headShaFailed = Boolean(shaRes.error || shaRes.signal || shaRes.status !== 0 || !(shaRes.stdout || '').trim());
  const headSha = (shaRes.stdout || '').trim() || 'unknown';
  const prev = fs.existsSync(baselinePath) ? JSON.parse(fs.readFileSync(baselinePath, 'utf8')) : null;
  const effectiveBaseSha = baseShaOverride || prev?.baselineSha || '';

  const diffGateResult = effectiveBaseSha
    ? collectChangedFilesForDiffGate(rootDir, { baselineSha: effectiveBaseSha })
    : { ok: true, files: [], diffBaseMode: 'init', diffBaseSha: null, scopeLimited: false };

  const ratchetEval = evaluateTscPerFileDiffAndRatchet({
    totalErrors,
    byFile,
    changedFiles: diffGateResult.files,
    baselineData: forceInit ? null : prev,
    hardCeiling: TSC_PASS2_BASELINE_CURRENT,
    diffGateResult,
  });

  const commitRangeRes = headShaFailed
    ? { ok: false, commits: [], error: 'skipped git log: git rev-parse HEAD failed' }
    : listCommitsInRange(rootDir, effectiveBaseSha, headSha);
  const commitsInRange = commitRangeRes.commits;
  let exitCode = 0;
  const extraNotes = [];
  if (headShaFailed) {
    const rawHeadErr = String(
      shaRes.error?.message || shaRes.stderr || `git rev-parse exited with status ${shaRes.status ?? 'unknown'}`
    )
      .replace(/\s+/g, ' ')
      .trim();
    const headErrMsg = sanitizeLogText(rawHeadErr, { repoRoot: rootDir }).replace(/\s+/g, ' ').trim() || 'git rev-parse HEAD failed';
    console.warn(`[tsc:ratchet] WARN: git rev-parse HEAD failed (${headErrMsg})`);
    extraNotes.push(`GIT_HEAD_ERROR=${headErrMsg}`);
  } else if (!commitRangeRes.ok) {
    console.warn(`[tsc:ratchet] WARN: git log ${effectiveBaseSha}..${headSha} failed (${commitRangeRes.error})`);
  }

  if (prev && !forceInit) {
    if (totalErrors > prev.maxTotalErrors) {
      console.error(
        `[tsc:ratchet] Refusing to raise total TS baseline (${totalErrors} > ${prev.maxTotalErrors}). Fix regressions first.`
      );
      exitCode = 1;
    }
    const regressions = [];
    for (const [file, count] of Object.entries(byFile)) {
      const prevCount = Number(prev.byFile?.[file] ?? 0);
      if (count > prevCount) {
        regressions.push(`${file} (${prevCount} -> ${count})`);
      }
    }
    if (regressions.length > 0) {
      console.error(`[tsc:ratchet] Refusing to raise per-file TS counts:\n  - ${regressions.join('\n  - ')}`);
      exitCode = 1;
    }
    if (!ratchetEval.ratchetGatePassed) {
      if (ratchetEval.diffGateError) {
        console.error(`[tsc:ratchet] Diff gate failed: ${ratchetEval.diffGateError}`);
      }
      exitCode = 1;
    }
  }

  const mode = forceInit ? 'init' : verifyOnly ? 'verify-only' : 'ratchet';
  const newMaxTotal = verifyOnly && prev ? prev.maxTotalErrors : totalErrors;
  const timestampUtc = new Date().toISOString();

  if (exitCode === 0 && !verifyOnly) {
    const nextBaseline = {
      maxTotalErrors: totalErrors,
      baselineSha: headSha,
      updatedAt: timestampUtc,
      filesWithDebtCount: Object.keys(byFile).length,
      byFile,
    };
    fs.writeFileSync(baselinePath, JSON.stringify(nextBaseline, null, 2) + '\n', 'utf8');
  } else if (verifyOnly) {
    extraNotes.push('verify-only mode: scripts/tsc-baseline.json unchanged');
  }

  let writtenLogRel = null;
  if (writeLog) {
    const resolvedLogPath = logFile
      ? path.resolve(rootDir, logFile)
      : path.join(rootDir, 'docs', `tsc_ratchet_${headSha}.log`);
    const logText = buildTscRatchetLogText({
      timestampUtc,
      mode,
      headSha,
      prevBaselineSha: effectiveBaseSha,
      commitsInRange,
      gitLogError: commitRangeRes.ok ? null : commitRangeRes.error,
      prevMaxTotal: prev?.maxTotalErrors ?? null,
      currentTotal: totalErrors,
      newMaxTotal,
      ratchetEval,
      prevByFile: prev?.byFile || {},
      currentByFile: byFile,
      exitCode,
      extraNotes,
    });
    const hygiene = inspectLogHygiene(logText);
    if (!hygiene.ok) {
      console.error(
        `[tsc:ratchet] Refusing to write unclean log (ansi=${hygiene.ansiCount}, hostPaths=${hygiene.hostPathCount}).`
      );
      process.exit(1);
    }
    fs.mkdirSync(path.dirname(resolvedLogPath), { recursive: true });
    fs.writeFileSync(resolvedLogPath, logText, 'utf8');
    writtenLogRel = formatLogPathLabel(resolvedLogPath, rootDir, 'EXTERNAL_LOG');
  }

  console.log(
    JSON.stringify({
      ok: exitCode === 0,
      mode,
      baselinePath: 'scripts/tsc-baseline.json',
      prevBaselineSha: effectiveBaseSha || null,
      headSha,
      maxTotalErrors: newMaxTotal,
      currentTotalErrors: totalErrors,
      filesWithDebtCount: Object.keys(byFile).length,
      checkedChangedTsFiles: ratchetEval.checkedChangedTsFiles,
      perFileDiffZeroPassed: ratchetEval.perFileDiffZeroPassed,
      canRatchetDown: ratchetEval.canRatchetDown,
      ...(commitRangeRes.ok ? {} : { gitLogError: commitRangeRes.error }),
      ...(writtenLogRel ? { logFile: writtenLogRel } : {}),
    })
  );

  if (exitCode !== 0) {
    process.exit(exitCode);
  }
}

const isDirectEntry =
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('update-tsc-baseline.mjs');

if (isDirectEntry) {
  main();
}
