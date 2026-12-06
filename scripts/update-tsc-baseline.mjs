#!/usr/bin/env node
/**
 * scripts/update-tsc-baseline.mjs
 *
 * One-way TypeScript Ratchet Baseline Updater (`scripts/tsc-baseline.json`).
 * - First run (when `scripts/tsc-baseline.json` does not exist): captures exact current `maxTotalErrors` + `byFile` map.
 * - Subsequent runs (`npm run tsc:ratchet`): ONLY lowers `maxTotalErrors` and per-file counts (refuses to raise any count
 *   unless `--init` is explicitly passed).
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

function parseTscByFile(rawOutput) {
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

function main() {
  const argv = new Set(process.argv.slice(2));
  const forceInit = argv.has('--init');
  const rootDir = process.cwd();
  const baselinePath = path.join(rootDir, 'scripts', 'tsc-baseline.json');
  const tscBin = path.join(rootDir, 'node_modules', 'typescript', 'bin', 'tsc');

  const res = spawnSync(process.execPath, [tscBin, '--noEmit'], {
    cwd: rootDir,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 180000,
  });

  const { totalErrors, byFile } = parseTscByFile(`${res.stdout || ''}${res.stderr || ''}`);
  const shaRes = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: rootDir, encoding: 'utf8' });
  const baselineSha = (shaRes.stdout || '').trim() || 'unknown';

  if (fs.existsSync(baselinePath) && !forceInit) {
    const prev = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
    if (totalErrors > prev.maxTotalErrors) {
      console.error(
        `[tsc:ratchet] Refusing to raise total TS baseline (${totalErrors} > ${prev.maxTotalErrors}). Fix regressions first.`
      );
      process.exit(1);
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
      process.exit(1);
    }
  }

  const nextBaseline = {
    maxTotalErrors: totalErrors,
    baselineSha,
    updatedAt: new Date().toISOString(),
    filesWithDebtCount: Object.keys(byFile).length,
    byFile,
  };

  fs.writeFileSync(baselinePath, JSON.stringify(nextBaseline, null, 2) + '\n', 'utf8');
  console.log(
    JSON.stringify({
      ok: true,
      baselinePath: 'scripts/tsc-baseline.json',
      maxTotalErrors: totalErrors,
      filesWithDebtCount: nextBaseline.filesWithDebtCount,
      baselineSha,
    })
  );
}

main();
