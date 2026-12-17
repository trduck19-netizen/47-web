#!/usr/bin/env node
/**
 * scripts/release.mjs
 *
 * Cut a new release version for 47-web:
 *   npm run release -- [patch|minor|major] "Release description"
 *
 * Safe workflow:
 * 1. Verify current branch is `main` and working tree is clean (0 uncommitted changes).
 * 2. Bump `version` in `package.json` (and sync `package-lock.json` if present).
 * 3. Verify tag `vX.Y.Z` does not exist locally or on `origin`.
 * 4. Create commit `chore(release): 47-web vX.Y.Z` (without `[skip ci]`) + annotated tag `vX.Y.Z`.
 * 5. Push `main` and tag `vX.Y.Z` to `origin` to trigger `.github/workflows/gemini-release-notify.yml`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const BUMP_TYPES = new Set(['patch', 'minor', 'major']);

function runGit(args, cwd, allowFail = false) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trimEnd();
  } catch (err) {
    if (allowFail) return '';
    const msg = String(err?.stderr || err?.stdout || err?.message || 'git command failed').trim();
    throw new Error(`git ${args.join(' ')} failed: ${msg}`);
  }
}

export function bumpSemver(currentVersion, bumpType) {
  const m = String(currentVersion || '').trim().match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!m) {
    throw new Error(`Invalid semver version "${currentVersion}" in package.json (expected X.Y.Z).`);
  }
  let major = Number(m[1]);
  let minor = Number(m[2]);
  let patch = Number(m[3]);

  if (bumpType === 'major') {
    major += 1;
    minor = 0;
    patch = 0;
  } else if (bumpType === 'minor') {
    minor += 1;
    patch = 0;
  } else {
    patch += 1;
  }
  return `${major}.${minor}.${patch}`;
}

export function parseReleaseArgs(argv) {
  const dryRun = argv.includes('--dry-run');
  const help = argv.includes('--help') || argv.includes('-h');
  const positional = argv.filter((a) => !a.startsWith('--') && a !== '-h');

  let bumpType = 'patch';
  let noteArgs = positional;
  if (positional.length > 0 && BUMP_TYPES.has(positional[0].toLowerCase())) {
    bumpType = positional[0].toLowerCase();
    noteArgs = positional.slice(1);
  }
  const description = noteArgs.join(' ').trim();
  return { bumpType, description, dryRun, help };
}

function main() {
  const { bumpType, description, dryRun, help } = parseReleaseArgs(process.argv.slice(2));
  if (help) {
    console.log('Usage: npm run release -- [patch|minor|major] "Release description" [--dry-run]');
    return;
  }

  const rootDir = process.cwd();
  const branch = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], rootDir).trim();
  if (branch !== 'main') {
    console.error(`[release] BLOCKED: Must be on branch "main" to cut a release (current: "${branch}").`);
    process.exitCode = 1;
    return;
  }

  const dirty = runGit(['status', '--porcelain'], rootDir).trim();
  if (dirty) {
    console.error('[release] BLOCKED: Working tree is not clean. Commit or clean the following files before cutting a release:');
    console.error(dirty);
    process.exitCode = 1;
    return;
  }

  const pkgPath = path.join(rootDir, 'package.json');
  const pkgRaw = fs.readFileSync(pkgPath, 'utf8');
  const pkg = JSON.parse(pkgRaw);
  const currentVersion = String(pkg.version || '').trim();
  const nextVersion = bumpSemver(currentVersion, bumpType);
  const tagName = `v${nextVersion}`;
  const releaseNote = description || `Release 47-web ${tagName}`;
  const commitMsg = `chore(release): 47-web ${tagName}`;

  const localTagExists = Boolean(runGit(['rev-parse', '-q', '--verify', `refs/tags/${tagName}`], rootDir, true).trim());
  if (localTagExists) {
    console.error(`[release] BLOCKED: Tag "${tagName}" already exists locally.`);
    process.exitCode = 1;
    return;
  }

  const remoteTagExists = Boolean(
    runGit(['ls-remote', '--tags', 'origin', `refs/tags/${tagName}`], rootDir, true).trim()
  );
  if (remoteTagExists) {
    console.error(`[release] BLOCKED: Tag "${tagName}" already exists on origin.`);
    process.exitCode = 1;
    return;
  }

  if (dryRun) {
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          branch,
          bumpType,
          currentVersion,
          nextVersion,
          tagName,
          commitMsg,
          releaseNote,
        },
        null,
        2
      )
    );
    return;
  }

  const pkgEol = pkgRaw.includes('\r\n') ? '\r\n' : '\n';
  pkg.version = nextVersion;
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2).replace(/\n/g, pkgEol) + pkgEol, 'utf8');

  const filesToStage = ['package.json'];
  const lockPath = path.join(rootDir, 'package-lock.json');
  if (fs.existsSync(lockPath)) {
    const lockRaw = fs.readFileSync(lockPath, 'utf8');
    const lock = JSON.parse(lockRaw);
    let lockChanged = false;
    if (lock.version !== nextVersion) {
      lock.version = nextVersion;
      lockChanged = true;
    }
    if (lock.packages && lock.packages[''] && lock.packages[''].version !== nextVersion) {
      lock.packages[''].version = nextVersion;
      lockChanged = true;
    }
    if (lockChanged) {
      const lockEol = lockRaw.includes('\r\n') ? '\r\n' : '\n';
      fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2).replace(/\n/g, lockEol) + lockEol, 'utf8');
      filesToStage.push('package-lock.json');
    }
  }

  runGit(['add', ...filesToStage], rootDir);
  runGit(['commit', '-m', commitMsg], rootDir);
  runGit(['tag', '-a', tagName, '-m', releaseNote], rootDir);
  runGit(['push', 'origin', 'main'], rootDir);
  runGit(['push', 'origin', tagName], rootDir);

  console.log(`[release] RELEASED AND PUSHED ${tagName} (${currentVersion} -> ${nextVersion})`);
  console.log('[release] GitHub Release: https://github.com/trduck19-netizen/47-web/releases/tag/' + tagName);
  console.log('[release] Actions Notify: https://github.com/trduck19-netizen/47-web/actions/workflows/gemini-release-notify.yml');
}

main();
