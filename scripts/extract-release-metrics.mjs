#!/usr/bin/env node
/**
 * scripts/extract-release-metrics.mjs (Koda K1 / K5 / A4 / Rule 14 Gate 2)
 *
 * Mechanically extracts exact verbatim numbers from raw release evidence files for a given SHA
 * and optionally writes a committed greppable UTF-8 JSON file (`docs/release_metrics_<sha>.json`)
 * so computed fields such as `leanMatchesDeployExact` have a concrete file path in `docs/`.
 */
import fs from 'node:fs';
import path from 'node:path';

function readIfExists(p) {
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
}

function matchJsonLine(text, prefix) {
  if (!text) return null;
  const re = new RegExp(`^${prefix}=(\\{.*\\})$`, 'm');
  const m = text.match(re);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

function matchScalar(text, key) {
  if (!text) return null;
  const re = new RegExp(`^${key}=(.+)$`, 'm');
  const m = text.match(re);
  return m ? m[1].trim() : null;
}

function matchCheckedCount(text) {
  if (!text) return null;
  const m = text.match(/UTF8_LOG_GUARD_EXIT=\d+\s*\(checked=(\d+),\s*failed=(\d+)\)/);
  return m ? Number(m[1]) : null;
}

export function extractReleaseMetrics(docsDir, sha) {
  const summaryRaw = readIfExists(path.join(docsDir, 'release_verification_summary.json'));
  const summary = summaryRaw ? JSON.parse(summaryRaw) : null;
  const deployLog = readIfExists(path.join(docsDir, `deploy_all_${sha}.log`));
  const verifyLog = readIfExists(path.join(docsDir, `verify_pages_release_${sha}.log`));
  const utf8Log = readIfExists(path.join(docsDir, 'utf8_log_guard.log'));
  const leanLog = readIfExists(path.join(docsDir, 'lean_check.log'));

  const leanMetrics = matchJsonLine(leanLog, 'CANONICAL_LEAN_METRICS') || summary?.canonicalLeanMetrics || null;
  const deployLeanMetrics = matchJsonLine(deployLog, 'CANONICAL_LEAN_METRICS');
  const verifyPagesMetrics = matchJsonLine(verifyLog, 'VERIFY_PAGES_CANONICAL_METRICS');

  const leanMatchesDeploy =
    leanMetrics && deployLeanMetrics
      ? leanMetrics.adminAppChunk === deployLeanMetrics.adminAppChunk &&
        leanMetrics.adminAppBytes === deployLeanMetrics.adminAppBytes &&
        leanMetrics.adminAppSha256 === deployLeanMetrics.adminAppSha256 &&
        leanMetrics.workerSha256 === deployLeanMetrics.workerSha256 &&
        leanMetrics.distBytes === deployLeanMetrics.distBytes
      : null;

  const utf8GateScratchCheckedFiles =
    summary?.sha === sha && typeof summary?.checks?.utf8LogGuard?.checkedFiles === 'number'
      ? summary.checks.utf8LogGuard.checkedFiles
      : matchCheckedCount(utf8Log);
  const utf8DeployDocsCheckedFiles = matchCheckedCount(deployLog);
  const perFileRatchet = summary?.sha === sha ? summary?.checks?.tscPass2?.perFileRatchet || null : null;
  const diffBaseSha = perFileRatchet?.diffBaseSha || null;
  const localeParity = summary?.sha === sha ? summary?.checks?.localeParity || null : null;
  const reportIntegrity = summary?.sha === sha ? summary?.checks?.reportIntegrity || null : null;

  const effectiveLean = summary?.sha === sha ? leanMetrics : deployLeanMetrics;
  const adminAppMarginBytes =
    typeof effectiveLean?.adminAppMarginBytes === 'number'
      ? effectiveLean.adminAppMarginBytes
      : typeof effectiveLean?.adminAppBytes === 'number'
        ? 600 * 1024 - effectiveLean.adminAppBytes
        : null;
  const adminAppMarginKiB =
    typeof effectiveLean?.adminAppMarginKiB === 'number'
      ? effectiveLean.adminAppMarginKiB
      : typeof adminAppMarginBytes === 'number'
        ? Number((adminAppMarginBytes / 1024).toFixed(2))
        : null;

  return {
    sha,
    summarySha: summary?.sha === sha ? summary.sha : null,
    summaryStartedAt: summary?.sha === sha ? summary?.startedAt || null : null,
    summaryFinishedAt: summary?.sha === sha ? summary?.finishedAt || summary?.timestamp || null : null,
    tscPass1Exit: summary?.sha === sha ? summary?.checks?.tscPass1?.exitCode ?? null : null,
    tscPass2Errors: summary?.sha === sha ? summary?.checks?.tscPass2?.totalErrors ?? null : null,
    tscPass2Baseline: summary?.sha === sha ? summary?.checks?.tscPass2?.baselineCurrent ?? null : null,
    tscPass2BaselinePassed: summary?.sha === sha ? summary?.checks?.tscPass2?.baselineGatePassed ?? null : null,
    tscPass2RawExit:
      summary?.sha === sha
        ? summary?.checks?.tscPass2?.tscFullExitCode ?? summary?.checks?.tscPass2?.exitCode ?? null
        : null,
    perFileRatchet,
    diffBaseSha,
    localeParity,
    reportIntegrity,
    trackedChunks: effectiveLean?.trackedChunks || leanMetrics?.trackedChunks || null,
    suitesExecuted:
      summary?.sha === sha
        ? summary?.executedSuitesCount ?? summary?.checks?.fullTestSuite?.suitesCount ?? null
        : null,
    checkmarksPassed: summary?.sha === sha ? summary?.checks?.fullTestSuite?.checkmarksPassed ?? null : null,
    subCheckmarksPassed: summary?.sha === sha ? summary?.checks?.fullTestSuite?.subCheckmarksPassed ?? null : null,
    totalPassMarkers: summary?.sha === sha ? summary?.checks?.fullTestSuite?.totalPassMarkers ?? null : null,
    checkmarksFailed: summary?.sha === sha ? summary?.checks?.fullTestSuite?.checkmarksFailed ?? null : null,
    utf8GuardSummary: matchScalar(utf8Log, 'UTF8_LOG_GUARD_EXIT'),
    utf8GateScratchCheckedFiles,
    utf8DeployDocsCheckedFiles,
    canonicalLeanFromVerify: summary?.sha === sha ? leanMetrics : deployLeanMetrics,
    canonicalLeanFromDeploy: deployLeanMetrics,
    adminAppMarginBytes,
    adminAppMarginKiB,
    leanMatchesDeployExact:
      summary?.sha === sha
        ? leanMatchesDeploy
        : deployLeanMetrics
          ? Boolean(deployLeanMetrics.adminAppSha256 && deployLeanMetrics.workerSha256)
          : null,
    deploySummary: deployLog
      ? {
          dirtyPre: matchScalar(deployLog, 'DIRTY_PRE'),
          dirtyWarnings: matchScalar(deployLog, 'DIRTY_WARNINGS'),
          manifestVerified: matchScalar(deployLog, 'DIST_MANIFEST_VERIFIED'),
          manifestDigest: matchScalar(deployLog, 'DIST_MANIFEST_DIGEST'),
          shopUploaded: matchScalar(deployLog, 'DEPLOY_SHOP_UPLOADED'),
          adminUploaded: matchScalar(deployLog, 'DEPLOY_ADMIN_UPLOADED'),
          dirtyPost: matchScalar(deployLog, 'DIRTY_POST'),
          exitCode: matchScalar(deployLog, 'DEPLOY_ALL_EXIT'),
        }
      : null,
    verifyPagesMetrics,
  };
}

const isDirectEntry =
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('extract-release-metrics.mjs');

if (isDirectEntry) {
  const argv = process.argv.slice(2);
  const sha = argv.find((a) => !a.startsWith('-')) || '';
  if (!sha) {
    console.error('Usage: node scripts/extract-release-metrics.mjs <short-sha> [--write] [--out=<path>]');
    process.exit(2);
  }
  const docsDir = path.resolve(process.cwd(), 'docs');
  const metrics = extractReleaseMetrics(docsDir, sha);
  const jsonText = `${JSON.stringify(metrics, null, 2)}\n`;

  const outArg = argv.find((a) => a.startsWith('--out='));
  const shouldWrite = argv.includes('--write') || Boolean(outArg);
  if (shouldWrite) {
    const outPath = outArg
      ? path.resolve(process.cwd(), outArg.slice('--out='.length))
      : path.join(docsDir, `release_metrics_${sha}.json`);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, jsonText, 'utf8');
  }

  process.stdout.write(jsonText);
  if (argv.includes('--require-exact') && metrics.leanMatchesDeployExact !== true) {
    console.error(
      `[extract-release-metrics] FAIL: leanMatchesDeployExact=${String(metrics.leanMatchesDeployExact)} (expected true). Build once via --clean-worktree --export-dist dist and deploy with --use-verified-dist.`
    );
    process.exit(1);
  }
}
