#!/usr/bin/env node
/**
 * Smart & Quiet Test Runner (`scripts/run-smart-tests.mjs`)
 *
 * - `--all`: runs the full test suite declared in `package.json` `scripts.test`
 * - `--changed` (with `--base=<gitRef>`): runs only suites related to changed files,
 *   but AUTOMATICALLY escalates to `--all` when touching `functions/services/`, `functions/_worker.ts`,
 *   `schema/`, `package.json`, `tsconfig*.json`, core harness files, or unmapped code.
 * - `--quiet` / `-q`: prints a single summary line on PASS; expands full logs & stacktrace only on FAIL.
 * - `--dry-run`: outputs the JSON suite selection plan without executing tests.
 * - `--no-fail-fast`: continues running remaining suites if a suite fails.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = process.cwd();

export const CORE_ESCALATION_PATTERNS = [
  { name: 'functions/services/', regex: /^functions\/services\// },
  { name: 'functions/_worker.ts', regex: /^functions\/_worker\.ts$/ },
  { name: 'schema/', regex: /^schema\// },
  { name: 'package.json', regex: /^package\.json$/ },
  { name: 'tsconfig', regex: /^tsconfig.*\.json$/ },
  {
    name: 'core-harness',
    regex: /^scripts\/(?:run-smart-tests\.mjs|check-hardcoded-i18n\.cjs|check-lean-budgets\.cjs|pre-commit-guard\.mjs)$/,
  },
];

const GENERIC_STEMS = new Set(['index', 'types', 'utils', 'helpers', 'config', 'constants', 'shared', 'common']);

function normalizePosix(p) {
  return String(p || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

/**
 * Parse ordered suite definitions directly from `package.json` `scripts.test`.
 */
export function parseTestPlanFromPackageJson(rootDir = REPO_ROOT) {
  const pkgPath = path.join(rootDir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const scripts = pkg?.scripts || {};
  const testLine = String(scripts.test || '');
  const parts = testLine
    .split(/\s*&&\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  const plan = [];
  for (const part of parts) {
    const m = part.match(/^npm\s+run\s+([a-zA-Z0-9:_-]+)$/);
    if (!m) {
      throw new Error(`Unsupported command entry in package.json scripts.test: "${part}"`);
    }
    const name = m[1];
    const command = scripts[name];
    if (!command || typeof command !== 'string') {
      throw new Error(`Script "${name}" referenced in scripts.test is missing from package.json scripts.`);
    }
    const fileMatch = command.match(/(scripts\/[^\s"']+\.(?:ts|tsx|mjs|cjs))/);
    plan.push({
      name,
      command,
      testFile: fileMatch ? normalizePosix(fileMatch[1]) : null,
    });
  }
  return { totalCount: plan.length, plan };
}

function buildSearchHintsForChangedFile(relPath) {
  const norm = normalizePosix(relPath);
  const noExt = norm.replace(/\.(?:[cm]?[jt]sx?|json)$/i, '');
  const hints = [norm, noExt];
  const segments = noExt.split('/');
  const stem = segments[segments.length - 1] || '';
  if (segments.length >= 2) {
    hints.push(segments.slice(-2).join('/'));
  }
  if (stem.length >= 6 && !GENERIC_STEMS.has(stem.toLowerCase())) {
    hints.push(stem);
  }
  return [...new Set(hints.filter(Boolean))];
}

function isDocOrArtifactOnly(normPath) {
  if (/^docs\//i.test(normPath) || /\.md$/i.test(normPath)) return true;
  if (/\.webp$|\.png$|\.jpe?g$|\.log$/i.test(normPath)) return true;
  return false;
}

/**
 * Select suites matching changed files, automatically escalating to `--all` on core or unmapped code edits.
 */
export function selectSuitesForChangedFiles(changedFiles, suiteDefs, rootDir = REPO_ROOT) {
  const normalizedChanged = [...new Set((changedFiles || []).map(normalizePosix).filter(Boolean))];
  if (normalizedChanged.length === 0) {
    return {
      mode: 'changed',
      escalatedToAll: false,
      escalationReason: null,
      changedFiles: [],
      selectedSuites: [],
      unmappedCodeFiles: [],
    };
  }

  for (const rel of normalizedChanged) {
    for (const rule of CORE_ESCALATION_PATTERNS) {
      if (rule.regex.test(rel)) {
        return {
          mode: 'escalated',
          escalatedToAll: true,
          escalationReason: `Matched core pattern "${rule.name}" on "${rel}"`,
          changedFiles: normalizedChanged,
          selectedSuites: [...suiteDefs],
          unmappedCodeFiles: [],
        };
      }
    }
  }

  const changedSet = new Set(normalizedChanged);
  const selectedNames = new Set();
  const mappedCodeFiles = new Set();

  // Pre-read suite test files to match imports/source references
  const testContents = new Map();
  for (const suite of suiteDefs) {
    if (!suite.testFile) continue;
    const abs = path.join(rootDir, suite.testFile);
    if (fs.existsSync(abs)) {
      testContents.set(suite.name, fs.readFileSync(abs, 'utf8'));
    }
  }

  for (const suite of suiteDefs) {
    if (suite.testFile && changedSet.has(suite.testFile)) {
      selectedNames.add(suite.name);
      mappedCodeFiles.add(suite.testFile);
    }
  }

  for (const rel of normalizedChanged) {
    if (changedSet.has(rel) && isDocOrArtifactOnly(rel)) continue;
    const hints = buildSearchHintsForChangedFile(rel);
    for (const suite of suiteDefs) {
      if (selectedNames.has(suite.name)) {
        if (suite.testFile === rel) mappedCodeFiles.add(rel);
        continue;
      }
      const content = testContents.get(suite.name);
      if (!content) continue;
      if (hints.some((h) => content.includes(h))) {
        selectedNames.add(suite.name);
        mappedCodeFiles.add(rel);
      }
    }
  }

  const touchesRulesOrDocs = normalizedChanged.some(
    (f) => /^(?:AGENTS\.md|GEMINI\.md|KNOWN_ISSUES\.md|CHANGELOG\.md)$/i.test(f) || f.startsWith('scripts/') || f.startsWith('.agents/')
  );
  if (touchesRulesOrDocs && suiteDefs.some((s) => s.name === 'test:guardrails')) {
    selectedNames.add('test:guardrails');
  }

  const touchesHarness = normalizedChanged.some((f) =>
    /^scripts\/(?:run-smart-tests\.mjs|check-lean-budgets\.cjs|check-hardcoded-i18n\.cjs|verify-visual-cdp\.mjs|i18n-baseline\.json|tests\/test_ch0_harness_upgrades\.ts)$/.test(f)
  );
  if (touchesHarness) {
    if (suiteDefs.some((s) => s.name === 'test:ch0-harness')) {
      selectedNames.add('test:ch0-harness');
    }
    for (const f of normalizedChanged) {
      if (f.startsWith('scripts/')) mappedCodeFiles.add(f);
    }
  }

  const unmappedCodeFiles = normalizedChanged.filter((f) => !isDocOrArtifactOnly(f) && !mappedCodeFiles.has(f));
  if (unmappedCodeFiles.length > 0) {
    return {
      mode: 'escalated',
      escalatedToAll: true,
      escalationReason: `Unmapped code file(s) require full verification: ${unmappedCodeFiles.slice(0, 3).join(', ')}`,
      changedFiles: normalizedChanged,
      selectedSuites: [...suiteDefs],
      unmappedCodeFiles,
    };
  }

  if (selectedNames.size === 0 && suiteDefs.some((s) => s.name === 'test:guardrails')) {
    selectedNames.add('test:guardrails');
  }

  const selectedSuites = suiteDefs.filter((s) => selectedNames.has(s.name));
  return {
    mode: 'changed',
    escalatedToAll: false,
    escalationReason: null,
    changedFiles: normalizedChanged,
    selectedSuites,
    unmappedCodeFiles: [],
  };
}

export function collectChangedFilesFromGit(rootDir = REPO_ROOT, baseRef = null) {
  const files = new Set();

  const statusRes = spawnSync('git', ['-c', 'core.quotePath=false', 'status', '--porcelain'], {
    cwd: rootDir,
    encoding: 'utf8',
  });
  if (statusRes.status === 0 && statusRes.stdout) {
    for (const rawLine of statusRes.stdout.split(/\r?\n/)) {
      if (!rawLine || rawLine.length < 4) continue;
      let pathPart = rawLine.slice(3).trim();
      if (pathPart.includes(' -> ')) {
        pathPart = pathPart.split(' -> ').pop().trim();
      }
      pathPart = pathPart.replace(/^"|"$/g, '');
      if (pathPart) files.add(normalizePosix(pathPart));
    }
  }

  const diffArgsList = [
    ['diff', '--name-only'],
    ['diff', '--cached', '--name-only'],
  ];
  if (baseRef) {
    diffArgsList.push(['diff', '--name-only', `${baseRef}...HEAD`]);
  }
  for (const args of diffArgsList) {
    const r = spawnSync('git', ['-c', 'core.quotePath=false', ...args], {
      cwd: rootDir,
      encoding: 'utf8',
    });
    if (r.status === 0 && r.stdout) {
      for (const line of r.stdout.split(/\r?\n/)) {
        const clean = line.trim().replace(/^"|"$/g, '');
        if (clean) files.add(normalizePosix(clean));
      }
    }
  }

  return [...files].sort();
}

export function formatQuietSummary({ mode, passedCount, selectedCount, totalPlanCount, failedCount, elapsedMs, exitCode }) {
  return `SMART_TEST_SUMMARY mode=${mode} suites=${passedCount}/${selectedCount} totalPlan=${totalPlanCount} failed=${failedCount} elapsedMs=${elapsedMs} SMART_TEST_EXIT=${exitCode}`;
}

function executeSuiteCommand(suite, { rootDir, quiet, env, timeoutMs = 180000 }) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const isSimpleNodeCmd =
      suite.command.startsWith('node ') && !/[|&;<>()$`\\"']/.test(suite.command);
    const child = isSimpleNodeCmd
      ? spawn(process.execPath, suite.command.slice(5).trim().split(/\s+/), {
          cwd: rootDir,
          env,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        })
      : spawn(suite.command, {
          cwd: rootDir,
          env,
          shell: true,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        });

    const outChunks = [];
    const errChunks = [];
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill('SIGTERM');
      } catch {}
    }, timeoutMs);

    child.stdout?.on('data', (chunk) => {
      outChunks.push(chunk);
      if (!quiet) process.stdout.write(chunk);
    });
    child.stderr?.on('data', (chunk) => {
      errChunks.push(chunk);
      if (!quiet) process.stderr.write(chunk);
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({
        name: suite.name,
        command: suite.command,
        exitCode: 1,
        timedOut,
        elapsedMs: Date.now() - startedAt,
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr: `${Buffer.concat(errChunks).toString('utf8')}\n${err?.stack || err}`,
      });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        name: suite.name,
        command: suite.command,
        exitCode: timedOut ? 124 : code ?? 1,
        timedOut,
        elapsedMs: Date.now() - startedAt,
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr: Buffer.concat(errChunks).toString('utf8'),
      });
    });
  });
}

function parseCliArgs(argv) {
  const quiet = argv.includes('--quiet') || argv.includes('-q');
  const dryRun = argv.includes('--dry-run');
  const changed = argv.includes('--changed');
  const all = argv.includes('--all') || !changed;
  const failFast = !argv.includes('--no-fail-fast');
  const baseArg = argv.find((a) => a.startsWith('--base='));
  const baseRef = baseArg ? baseArg.slice('--base='.length).trim() : null;
  const timeoutArg = argv.find((a) => a.startsWith('--timeout-ms='));
  const timeoutMs = timeoutArg ? Math.max(5000, Number(timeoutArg.slice('--timeout-ms='.length)) || 180000) : 180000;
  return { quiet, dryRun, changed, all, failFast, baseRef, timeoutMs };
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const { totalCount, plan } = parseTestPlanFromPackageJson(REPO_ROOT);

  let selection;
  if (opts.changed && !process.argv.includes('--all')) {
    const changedFiles = collectChangedFilesFromGit(REPO_ROOT, opts.baseRef);
    selection = selectSuitesForChangedFiles(changedFiles, plan, REPO_ROOT);
  } else {
    selection = {
      mode: 'all',
      escalatedToAll: false,
      escalationReason: null,
      changedFiles: [],
      selectedSuites: [...plan],
      unmappedCodeFiles: [],
    };
  }

  if (opts.dryRun) {
    console.log(
      JSON.stringify(
        {
          mode: selection.mode,
          escalatedToAll: selection.escalatedToAll,
          escalationReason: selection.escalationReason,
          changedFiles: selection.changedFiles,
          totalPlanCount: totalCount,
          selectedCount: selection.selectedSuites.length,
          selectedScripts: selection.selectedSuites.map((s) => s.name),
        },
        null,
        2
      )
    );
    return;
  }

  const startedAt = Date.now();
  const tempE2eDir = process.env.TRUST_E2E_LOG_PATH
    ? null
    : fs.mkdtempSync(path.join(os.tmpdir(), 'um-smart-test-'));
  const childEnv = {
    ...process.env,
    TRUST_E2E_LOG_PATH:
      process.env.TRUST_E2E_LOG_PATH || path.join(tempE2eDir, 'trust_visual_check.log'),
  };

  let passedCount = 0;
  const failures = [];

  try {
    if (!opts.quiet) {
      console.log(
        `[run-smart-tests] mode=${selection.mode} selected=${selection.selectedSuites.length}/${totalCount}${selection.escalationReason ? ` (${selection.escalationReason})` : ''}`
      );
    }

    for (let i = 0; i < selection.selectedSuites.length; i++) {
      const suite = selection.selectedSuites[i];
      if (!opts.quiet) {
        console.log(`\n▶ [${i + 1}/${selection.selectedSuites.length}] ${suite.name} (${suite.command})`);
      }
      const res = await executeSuiteCommand(suite, {
        rootDir: REPO_ROOT,
        quiet: opts.quiet,
        env: childEnv,
        timeoutMs: opts.timeoutMs,
      });

      if (res.exitCode === 0) {
        passedCount += 1;
      } else {
        failures.push(res);
        if (opts.quiet) {
          console.error(
            `\n❌ [FAILED SUITE ${res.name}] exitCode=${res.exitCode} timedOut=${res.timedOut} elapsedMs=${res.elapsedMs} cmd="${res.command}"`
          );
          if (res.stdout.trim()) {
            console.error('--- STDOUT ---\n' + res.stdout.trimEnd());
          }
          if (res.stderr.trim()) {
            console.error('--- STDERR ---\n' + res.stderr.trimEnd());
          }
        }
        if (opts.failFast) break;
      }
    }
  } finally {
    if (tempE2eDir) {
      fs.rmSync(tempE2eDir, { recursive: true, force: true });
    }
  }

  const elapsedMs = Date.now() - startedAt;
  const exitCode = failures.length === 0 ? 0 : 1;
  const summaryLine = formatQuietSummary({
    mode: selection.mode,
    passedCount,
    selectedCount: selection.selectedSuites.length,
    totalPlanCount: totalCount,
    failedCount: failures.length,
    elapsedMs,
    exitCode,
  });

  if (failures.length === 0) {
    console.log(summaryLine);
  } else {
    console.error(summaryLine);
  }
  process.exit(exitCode);
}

const isMainModule =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  main().catch((err) => {
    console.error('SMART_TEST_FATAL:', err?.stack || err);
    process.exit(1);
  });
}
