#!/usr/bin/env node
/**
 * scripts/extract-release-metrics.mjs (Koda K1 / K5 / Rule 14 Gate 2)
 *
 * Mechanically extracts exact verbatim numbers from raw release evidence files for a given SHA
 * so reports and CHANGELOG entries never rely on manual copy or stale historical runs.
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

  return {
    sha,
    summarySha: summary?.sha || null,
    summaryStartedAt: summary?.startedAt || null,
    summaryFinishedAt: summary?.finishedAt || summary?.timestamp || null,
    tscPass1Exit: summary?.checks?.tscPass1?.exitCode ?? null,
    tscPass2Errors: summary?.checks?.tscPass2?.totalErrors ?? null,
    tscPass2Baseline: summary?.checks?.tscPass2?.baselineCurrent ?? null,
    tscPass2BaselinePassed: summary?.checks?.tscPass2?.baselineGatePassed ?? null,
    tscPass2RawExit: summary?.checks?.tscPass2?.tscFullExitCode ?? summary?.checks?.tscPass2?.exitCode ?? null,
    suitesExecuted: summary?.executedSuitesCount ?? summary?.checks?.fullTestSuite?.suitesCount ?? null,
    checkmarksPassed: summary?.checks?.fullTestSuite?.checkmarksPassed ?? null,
    checkmarksFailed: summary?.checks?.fullTestSuite?.checkmarksFailed ?? null,
    utf8GuardSummary: matchScalar(utf8Log, 'UTF8_LOG_GUARD_EXIT'),
    canonicalLeanFromVerify: leanMetrics,
    canonicalLeanFromDeploy: deployLeanMetrics,
    leanMatchesDeployExact: leanMatchesDeploy,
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
  const sha = process.argv[2] || '';
  if (!sha) {
    console.error('Usage: node scripts/extract-release-metrics.mjs <short-sha>');
    process.exit(2);
  }
  const metrics = extractReleaseMetrics(path.resolve(process.cwd(), 'docs'), sha);
  console.log(JSON.stringify(metrics, null, 2));
}
