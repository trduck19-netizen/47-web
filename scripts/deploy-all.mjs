#!/usr/bin/env node
/**
 * Unified Dual-Pages Deployment Runner (`npm run deploy:all`)
 *
 * Guarantees verbatim machine-printed markers in every deploy log:
 *   DIRTY_PRE=<n>
 *   DIRTY_WARNINGS=<n>
 *   DEPLOY_SHOP_UPLOADED=<n|unknown>
 *   DEPLOY_ADMIN_UPLOADED=<n|unknown>
 *   DIRTY_POST=<n>
 *   DEPLOY_ALL_EXIT=<code>
 *
 * Flags:
 *   --check-dirty-only : Only inspects git status & prints DIRTY_PRE/DIRTY_POST markers without deploying.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

function getGitDirtyLines() {
  const res = spawnSync('git', ['status', '--porcelain'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (res.status !== 0) {
    return { ok: false, count: -1, lines: [] };
  }
  const lines = String(res.stdout || '')
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter(Boolean);
  return { ok: true, count: lines.length, lines };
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

function parseLogFileArg(argv) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--log-file' && argv[i + 1]) return argv[i + 1];
    if (a.startsWith('--log-file=')) return a.slice('--log-file='.length);
  }
  return process.env.DEPLOY_LOG_PATH || null;
}

function main() {
  const argv = process.argv.slice(2);
  const args = new Set(argv);
  const checkDirtyOnly = args.has('--check-dirty-only');
  const logFileArg = parseLogFileArg(argv);

  const preDirty = getGitDirtyLines();
  const dirtyPreCount = preDirty.count;
  writeOut(`DIRTY_PRE=${dirtyPreCount}\n`);

  if (checkDirtyOnly) {
    const postDirty = getGitDirtyLines();
    writeOut(`DIRTY_WARNINGS=0\n`);
    writeOut(`DIRTY_POST=${postDirty.count}\n`);
    writeOut(`DEPLOY_ALL_EXIT=0\n`);
    if (logFileArg) {
      const target = path.resolve(logFileArg);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, logChunks.join(''), 'utf8');
    }
    process.exit(0);
  }

  let exitCode = 0;
  let totalDirtyWarnings = 0;
  let shopUploaded = 'unknown';
  let adminUploaded = 'unknown';

  try {
    const steps = [
      {
        key: 'build',
        label: 'Clean Build (--require-clean)',
        cmd: 'npm run build -- --require-clean',
      },
      {
        key: 'd1',
        label: 'Shared D1 Migration Verify & Apply',
        cmd: 'npm run d1:migrate-verify:deploy',
      },
      {
        key: 'shop',
        label: 'Deploy universal-mall-shop (Client Storefront)',
        cmd: 'npx wrangler pages deploy dist --project-name=universal-mall-shop --branch=main',
      },
      {
        key: 'admin',
        label: 'Deploy admin-universal-mall (Admin Console)',
        cmd: 'npx wrangler pages deploy dist --project-name=admin-universal-mall --branch=main',
      },
    ];

    for (const step of steps) {
      const res = runShellStep(step.label, step.cmd);
      totalDirtyWarnings += countDirtyWarnings(res.combined);

      if (step.key === 'shop') {
        const parsed = parseWranglerUploadedCount(res.combined);
        if (parsed !== null) shopUploaded = String(parsed);
      } else if (step.key === 'admin') {
        const parsed = parseWranglerUploadedCount(res.combined);
        if (parsed !== null) adminUploaded = String(parsed);
      }

      if (res.status !== 0) {
        exitCode = res.status;
        writeErr(`\n[deploy:all] Halted at step "${step.label}" with exit code ${exitCode}.\n`);
        break;
      }
    }
  } finally {
    const postDirty = getGitDirtyLines();
    writeOut(`\n=== DEPLOY_ALL_MACHINE_SUMMARY ===\n`);
    writeOut(`DIRTY_PRE=${dirtyPreCount}\n`);
    writeOut(`DIRTY_WARNINGS=${totalDirtyWarnings}\n`);
    writeOut(`DEPLOY_SHOP_UPLOADED=${shopUploaded}\n`);
    writeOut(`DEPLOY_ADMIN_UPLOADED=${adminUploaded}\n`);
    writeOut(`DIRTY_POST=${postDirty.count}\n`);
    writeOut(`DEPLOY_ALL_EXIT=${exitCode}\n`);
    // Always write UTF-8 AFTER postDirty measurement so writing into docs/ never dirties git during deploy!
    if (logFileArg) {
      const target = path.resolve(logFileArg);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, logChunks.join(''), 'utf8');
    }
  }

  process.exit(exitCode);
}

main();
