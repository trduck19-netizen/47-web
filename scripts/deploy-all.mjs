#!/usr/bin/env node
/**
 * Unified Multi-Pages Deployment Runner (`npm run deploy:all`)
 * Deploys universal-mall-shop, admin-universal-mall, and guide-universal-mall from the same verified `dist/` bundle.
 *
 * Guarantees verbatim machine-printed markers in every UTF-8 deploy log:
 *   DIRTY_PRE=<n>
 *   UTF8_LOG_GUARD_EXIT=<code>
 *   DIST_MANIFEST_VERIFIED=<true|false|skipped>
 *   CANONICAL_LEAN_METRICS=<json>
 *   DIRTY_WARNINGS=<n>
 *   DEPLOY_SHOP_UPLOADED=<n|unknown>
 *   DEPLOY_ADMIN_UPLOADED=<n|unknown>
 *   DEPLOY_GUIDE_UPLOADED=<n|unknown|skipped>
 *   DIRTY_POST=<n>
 *   DEPLOY_ALL_EXIT=<code>
 *
 * Flags:
 *   --check-dirty-only          : Inspects git status & prints DIRTY_PRE/DIRTY_POST markers without deploying.
 *   --use-verified-dist <dir>   : Deploy an already-verified `dist/` artifact WITHOUT rebuilding (MUST pair with `--manifest <path>`).
 *   --manifest <path>           : Path to full every-file SHA-256 manifest stored OUTSIDE `dist/`.
 *   --verify-manifest-only      : Verify `--use-verified-dist` against `--manifest` (and HEAD SHA unless `--skip-sha-check`) and exit without uploading.
 *   --skip-sha-check            : For isolated fixture testing only (skips git HEAD SHA check on manifest).
 *   --skip-guide                : Deploy only Shop + Admin (skip the 3rd `guide-universal-mall` subdomain).
 *   --log-file <path>           : Write full stdout+stderr directly as UTF-8 AFTER `DIRTY_POST` measurement.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { verifyDistAgainstManifest } from './lib/dist-manifest.mjs';
import { formatLogPathLabel, inspectLogHygiene, sanitizeLogText } from './lib/log-sanitizer.mjs';

function getGitMeta() {
  const dirty = spawnSync('git', ['status', '--porcelain'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  const shaRes = spawnSync('git', ['rev-parse', '--short', 'HEAD'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  const lines =
    dirty.status === 0
      ? String(dirty.stdout || '')
          .split(/\r?\n/)
          .map((l) => l.trimEnd())
          .filter(Boolean)
      : [];
  return {
    ok: dirty.status === 0,
    count: dirty.status === 0 ? lines.length : -1,
    lines,
    shortSha: shaRes.status === 0 ? String(shaRes.stdout || '').trim() : null,
  };
}

const logChunks = [];
function writeOut(str) {
  logChunks.push(str);
  process.stdout.write(str);
}
function writeErr(str) {
  logChunks.push(str);
  process.stderr.write(str);
}

function runShellStep(label, commandLine) {
  writeOut(`\n=== [deploy:all] ${label} ===\n`);
  const isWin = process.platform === 'win32';
  const res = spawnSync(
    isWin ? 'cmd.exe' : 'sh',
    isWin ? ['/d', '/s', '/c', commandLine] : ['-lc', commandLine],
    {
      encoding: 'utf8',
      windowsHide: true,
      maxBuffer: 25 * 1024 * 1024,
      env: {
        ...process.env,
        WRANGLER_SEND_METRICS: 'false',
        NO_COLOR: '1',
        FORCE_COLOR: '0',
      },
    }
  );
  const out = String(res.stdout || '');
  const err = String(res.stderr || '');
  if (out) writeOut(out);
  if (err) writeErr(err);
  return {
    status: typeof res.status === 'number' ? res.status : 1,
    combined: `${out}\n${err}`,
  };
}

function countDirtyWarnings(text) {
  const lines = String(text || '').split(/\r?\n/);
  const pattern = /(warning.*dirty|dirty working tree|has uncommitted changes|--commit-dirty)/i;
  let count = 0;
  for (const line of lines) {
    if (pattern.test(line)) count += 1;
  }
  return count;
}

function parseWranglerUploadedCount(text) {
  const raw = String(text || '');
  const m1 = raw.match(/Success!\s+Uploaded\s+(\d+)\s+files?/i);
  if (m1) return Number(m1[1]);
  const m2 = raw.match(/Uploaded\s+(\d+)\s+files?\s+\((\d+)\s+already uploaded\)/i);
  if (m2) return Number(m2[1]);
  return null;
}

function parseFlagValue(argv, flag) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === flag && argv[i + 1]) return argv[i + 1];
    if (a.startsWith(`${flag}=`)) return a.slice(flag.length + 1);
  }
  return null;
}

function main() {
  const argv = process.argv.slice(2);
  const args = new Set(argv);
  const checkDirtyOnly = args.has('--check-dirty-only');
  const verifyManifestOnly = args.has('--verify-manifest-only');
  const skipShaCheck = args.has('--skip-sha-check');
  const skipGuide = args.has('--skip-guide');
  const logFileArg = parseFlagValue(argv, '--log-file') || process.env.DEPLOY_LOG_PATH || null;
  const verifiedDistArg = parseFlagValue(argv, '--use-verified-dist');
  const manifestArg = parseFlagValue(argv, '--manifest');

  const preGit = getGitMeta();
  const dirtyPreCount = preGit.count;
  writeOut(`DIRTY_PRE=${dirtyPreCount}\n`);

  if (checkDirtyOnly) {
    const postGit = getGitMeta();
    writeOut(`DIRTY_WARNINGS=0\n`);
    writeOut(`DIRTY_POST=${postGit.count}\n`);
    writeOut(`DEPLOY_ALL_EXIT=0\n`);
    if (logFileArg) {
      const target = path.resolve(logFileArg);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, sanitizeLogText(logChunks.join(''), { repoRoot: process.cwd() }), 'utf8');
    }
    process.exit(0);
  }

  let exitCode = 0;
  let totalDirtyWarnings = 0;
  let shopUploaded = 'unknown';
  let adminUploaded = 'unknown';
  let guideUploaded = skipGuide ? 'skipped' : 'unknown';
  let manifestVerified = 'skipped';
  let manifestDigest = 'none';
  let canonicalLeanJson = null;

  try {
    // 1. Verified-dist manifest gate (required when `--use-verified-dist` or `--verify-manifest-only` is set)
    const deployDistDir = verifiedDistArg ? path.resolve(verifiedDistArg) : path.resolve('dist');
    if (verifiedDistArg || verifyManifestOnly) {
      if (!manifestArg) {
        writeErr('[deploy:all] ERROR: --use-verified-dist / --verify-manifest-only requires explicit --manifest <path> outside dist/.\n');
        exitCode = 1;
        manifestVerified = 'false';
      } else {
        writeOut(`\n=== [deploy:all] Verify Full Every-File SHA-256 Dist Manifest ===\n`);
        writeOut(`DIST_DIR=${formatLogPathLabel(deployDistDir, process.cwd(), 'EXTERNAL_DIST')}\n`);
        writeOut(`DIST_MANIFEST_PATH=${formatLogPathLabel(path.resolve(manifestArg), process.cwd(), 'EXTERNAL_MANIFEST')}\n`);
        const vRes = verifyDistAgainstManifest({
          distDir: deployDistDir,
          manifestPath: manifestArg,
          expectedShortSha: skipShaCheck ? null : preGit.shortSha,
        });
        if (!vRes.ok) {
          manifestVerified = 'false';
          exitCode = 1;
          writeErr(`[deploy:all] HALTED BEFORE UPLOAD — Dist manifest verification FAILED:\n`);
          for (const e of vRes.errors) writeErr(`  - ${e}\n`);
        } else {
          manifestVerified = 'true';
          manifestDigest = vRes.manifestDigestSha256 || 'none';
          if (vRes.canonicalLeanMetrics) {
            canonicalLeanJson = JSON.stringify(vRes.canonicalLeanMetrics);
          }
          writeOut(
            `[deploy:all] PASS: Verified ${vRes.checkedFiles}/${vRes.expectedFiles} files (${vRes.totalBytes} B) SHA=${vRes.sha || 'n/a'} digest=${manifestDigest}\n`
          );
          if (canonicalLeanJson) {
            writeOut(`CANONICAL_LEAN_METRICS=${canonicalLeanJson}\n`);
          }
        }
      }

      if (verifyManifestOnly) {
        // Exit immediately after manifest verification (no D1 or Pages upload)
        return;
      }
      if (exitCode !== 0) {
        return;
      }
      if (dirtyPreCount !== 0) {
        writeErr(`[deploy:all] ERROR: Working tree must be clean (DIRTY_PRE=0) when deploying verified dist (got ${dirtyPreCount}).\n`);
        exitCode = 1;
        return;
      }
    }

    const steps = [];
    // Gate A: UTF-8 & Log Hygiene Guard runs in EVERY deploy.
    // Enforce strict hygiene automatically once `docs/release_verification_summary.json` is clean
    // (or when `--require-hygiene` is passed), while always self-checking the freshly written deploy log.
    let useStrictDocsHygiene = args.has('--require-hygiene');
    if (!useStrictDocsHygiene) {
      try {
        const docsSummaryPath = path.resolve('docs', 'release_verification_summary.json');
        if (fs.existsSync(docsSummaryPath)) {
          const docsSummaryHygiene = inspectLogHygiene(fs.readFileSync(docsSummaryPath, 'utf8'));
          if (docsSummaryHygiene.ok) useStrictDocsHygiene = true;
        }
      } catch {}
    }
    steps.push({
      key: 'utf8',
      label: useStrictDocsHygiene
        ? 'UTF-8 & Hygiene Release Log Guard (check:log-hygiene)'
        : 'UTF-8 Release Log Guard (check:utf8-logs)',
      cmd: useStrictDocsHygiene ? 'npm run check:log-hygiene' : 'npm run check:utf8-logs',
    });

    if (!verifiedDistArg) {
      steps.push({
        key: 'build',
        label: 'Clean Build (--require-clean)',
        cmd: 'npm run build -- --require-clean',
      });
    }

    const relDist = path.relative(process.cwd(), deployDistDir).replace(/\\/g, '/');
    const wranglerDistArg = relDist && !relDist.startsWith('..') && !/\s/.test(relDist) ? relDist : `"${deployDistDir}"`;

    steps.push(
      {
        key: 'd1',
        label: 'Shared D1 Migration Verify & Apply',
        cmd: 'npm run d1:migrate-verify:deploy',
      },
      {
        key: 'shop',
        label: 'Deploy universal-mall-shop (Client Storefront)',
        cmd: `npx wrangler pages deploy ${wranglerDistArg} --project-name=universal-mall-shop --branch=main`,
      },
      {
        key: 'admin',
        label: 'Deploy admin-universal-mall (Admin Console)',
        cmd: `npx wrangler pages deploy ${wranglerDistArg} --project-name=admin-universal-mall --branch=main`,
      }
    );

    if (!skipGuide) {
      steps.push({
        key: 'guide',
        label: 'Deploy guide-universal-mall (6-Language Guide & AI Hub Subdomain)',
        cmd: `npx wrangler pages deploy ${wranglerDistArg} --project-name=guide-universal-mall --branch=main`,
      });
    }

    for (const step of steps) {
      const res = runShellStep(step.label, step.cmd);
      totalDirtyWarnings += countDirtyWarnings(res.combined);

      if (step.key === 'build') {
        const mLean = res.combined.match(/^CANONICAL_LEAN_METRICS=(\{.*\})$/m);
        if (mLean) canonicalLeanJson = mLean[1];
      } else if (step.key === 'shop') {
        const parsed = parseWranglerUploadedCount(res.combined);
        if (parsed !== null) shopUploaded = String(parsed);
      } else if (step.key === 'admin') {
        const parsed = parseWranglerUploadedCount(res.combined);
        if (parsed !== null) adminUploaded = String(parsed);
      } else if (step.key === 'guide') {
        const parsed = parseWranglerUploadedCount(res.combined);
        if (parsed !== null) guideUploaded = String(parsed);
      }

      if (res.status !== 0) {
        exitCode = res.status;
        writeErr(`\n[deploy:all] Halted at step "${step.label}" with exit code ${exitCode}.\n`);
        break;
      }
    }
  } finally {
    const postGit = getGitMeta();
    writeOut(`\n=== DEPLOY_ALL_MACHINE_SUMMARY ===\n`);
    writeOut(`DIRTY_PRE=${dirtyPreCount}\n`);
    writeOut(`DIST_MANIFEST_VERIFIED=${manifestVerified}\n`);
    writeOut(`DIST_MANIFEST_DIGEST=${manifestDigest}\n`);
    if (canonicalLeanJson) {
      writeOut(`CANONICAL_LEAN_METRICS=${canonicalLeanJson}\n`);
    }
    writeOut(`DIRTY_WARNINGS=${totalDirtyWarnings}\n`);
    writeOut(`DEPLOY_SHOP_UPLOADED=${shopUploaded}\n`);
    writeOut(`DEPLOY_ADMIN_UPLOADED=${adminUploaded}\n`);
    writeOut(`DEPLOY_GUIDE_UPLOADED=${guideUploaded}\n`);
    writeOut(`DIRTY_POST=${postGit.count}\n`);
    // Check deploy log hygiene BEFORE stamping DEPLOY_ALL_EXIT so exitCode and log marker always agree
    let sanitizedBody = sanitizeLogText(logChunks.join(''), { repoRoot: process.cwd() });
    if (logFileArg) {
      const deployHygiene = inspectLogHygiene(sanitizedBody);
      if (!deployHygiene.ok) {
        const warnLine = `[deploy:all] WARN: deploy log hygiene issue (ansi=${deployHygiene.ansiCount}, hostPaths=${deployHygiene.hostPathCount})\n`;
        process.stderr.write(warnLine);
        if (exitCode === 0) exitCode = 1;
        sanitizedBody += warnLine;
      }
    }
    const exitLine = `DEPLOY_ALL_EXIT=${exitCode}\n`;
    writeOut(exitLine);
    // Always write UTF-8 AFTER postDirty measurement so writing into docs/ never dirties git during deploy!
    if (logFileArg) {
      const target = path.resolve(logFileArg);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, `${sanitizedBody}${exitLine}`, 'utf8');
    }
    process.exitCode = exitCode;
  }
}

main();
