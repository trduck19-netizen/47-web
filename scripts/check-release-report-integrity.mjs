#!/usr/bin/env node
/**
 * scripts/check-release-report-integrity.mjs
 *
 * Automated RC-4 Guardrail — Machine Verification of Release Reports, Cold-Review Sums & Live Probe Logs.
 *
 * Enforces:
 * 1. Every `docs/cold_review_<sha>.md` FAIL-round severity breakdown (`x P0 / y P1 / z P2 [/ w LOW]`)
 *    is summed by machine (ignoring fraction denominators like `7/8 P2` and `verified ... closed` clauses).
 *    Any aggregate prose claim (`N findings` / `N issues`, including legacy Vietnamese labels) inside
 *    that cold-review file, any `docs/bao_cao_*.md` citing it (same line OR continuation lines), or any
 *    `CHANGELOG.md` entry citing it MUST match the exact machine total (`totalP0P2` or `totalAll`), and any
 *    aggregate severity breakdown `(X P0 / Y P1 / Z P2)` or `(Y P1 / Z P2 / W LOW)` MUST match exact sums.
 * 2. Every live HTTP security probe claim (`Live HTTP Security Probes`, `live security probe`, `live probes PASS`)
 *    in `docs/bao_cao_*.md` or `CHANGELOG.md` MUST cite at least one existing non-empty `.log` file under `docs/`,
 *    AND the log file contents MUST prove PASS (0 `[FAIL]`, `PROBES_FAILED=0`, `_EXIT=0`, and matching
 *    `SHOP_X_BUILD_ID` / `ADMIN_X_BUILD_ID` when `<sha>` is hex in `live_security_probes_<sha>.log`).
 *
 * CLI modes:
 *   node scripts/check-release-report-integrity.mjs
 *   node scripts/check-release-report-integrity.mjs --summary docs/cold_review_<sha>.md
 */

import fs from 'node:fs';
import path from 'node:path';

/**
 * Parse a single `docs/cold_review_*.md` file and compute exact machine totals across all FAIL rounds.
 */
export function parseColdReviewTotals(content) {
  const lines = String(content || '').split(/\r?\n/);
  const failingRounds = [];
  let inCodeFence = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;

    if (!/\bFAIL\b/i.test(line)) continue;
    const failIdx = line.search(/\bFAIL\b/i);
    const afterFail = line.slice(failIdx);

    // Extract severity tokens appearing inside parentheses after FAIL while ignoring fraction denominators
    // (`7/8 P2`, `5/6 LOW`) and `verified ... closed` progress clauses.
    const parenMatches = [...afterFail.matchAll(/\(([^)]+)\)/g)];
    let matchedSegment = '';
    for (const m of parenMatches) {
      let candidate = m[1];
      // Strip leading `verified ... closed;` progress summaries so prior-round closure ratios are never counted as new FAILs
      candidate = candidate.replace(/\bverified\b[^;)]*\bclosed\b\s*;?/gi, ' ').trim();
      if (/(?<![/\d])\d+\s*(?:P0|P1|P2|LOW)\b/i.test(candidate)) {
        matchedSegment = candidate;
        break;
      }
    }
    if (!matchedSegment) continue;

    // Strip any remaining `N/M` fraction ratios before matching severity counts
    const cleanSeg = matchedSegment.replace(/\b\d+\s*\/\s*\d+\s*(?:P0|P1|P2|LOW)\b/gi, ' ');

    const p0Match = cleanSeg.match(/(?<![/\d])(\d+)\s*P0\b/i);
    const p1Match = cleanSeg.match(/(?<![/\d])(\d+)\s*P1\b/i);
    const p2Match = cleanSeg.match(/(?<![/\d])(\d+)\s*P2\b/i);
    const lowMatch = cleanSeg.match(/(?<![/\d])(\d+)\s*LOW\b/i);

    const p0 = p0Match ? Number(p0Match[1]) : 0;
    const p1 = p1Match ? Number(p1Match[1]) : 0;
    const p2 = p2Match ? Number(p2Match[1]) : 0;
    const low = lowMatch ? Number(lowMatch[1]) : 0;

    if (p0 + p1 + p2 + low === 0) continue;

    failingRounds.push({
      line: i + 1,
      raw: matchedSegment.trim(),
      p0,
      p1,
      p2,
      low,
      subtotalP0P2: p0 + p1 + p2,
      subtotalAll: p0 + p1 + p2 + low,
    });
  }

  const p0 = failingRounds.reduce((acc, r) => acc + r.p0, 0);
  const p1 = failingRounds.reduce((acc, r) => acc + r.p1, 0);
  const p2 = failingRounds.reduce((acc, r) => acc + r.p2, 0);
  const low = failingRounds.reduce((acc, r) => acc + r.low, 0);
  const totalP0P2 = p0 + p1 + p2;
  const totalAll = totalP0P2 + low;

  return {
    failingRoundCount: failingRounds.length,
    failingRounds,
    p0,
    p1,
    p2,
    low,
    totalP0P2,
    totalAll,
  };
}

/**
 * Extract aggregate finding-count claims from a text line (supports English & legacy Vietnamese phrasings,
 * colons, round ranges `Round 1-6: 31 issues`, bare `issues`/`findings`, and breakdowns with or without `P0`).
 */
export function extractAggregateCountClaims(line) {
  const claims = [];
  const regex =
    /(?:to\u00e0n\s+b\u1ed9|t\u1ed5ng(?:\s+c\u1ed9ng|\s+s\u1ed1)?\s*:?|\u0111\u00f3ng(?:\s+s\u1ea1ch|\s+ho\u00e0n\s+to\u00e0n|\s+d\u1ee9t\s+\u0111i\u1ec3m)?(?:\s+to\u00e0n\s+b\u1ed9)?|kh\u1eafc\s+ph\u1ee5c(?:\s+d\u1ee9t\s+\u0111i\u1ec3m|\s+s\u1ea1ch|\s+ho\u00e0n\s+to\u00e0n)?(?:\s+to\u00e0n\s+b\u1ed9)?|x\u1eed\s+l\u00fd(?:\s+d\u1ee9t\s+\u0111i\u1ec3m|\s+s\u1ea1ch|\s+ho\u00e0n\s+to\u00e0n)?(?:\s+to\u00e0n\s+b\u1ed9)?|(?:V\u00f2ng|Round)\s+\d+\s*[–-]\s*\d+\s*:|(?:fixed|closed|resolved|total)\s*(?::|\s+all)?)\s*(?:`)?(?:\*\*)?(\d+)(?:\*\*)?(?:`)?\s*(?:\u0111i\u1ec3m|ph\u00e1t\s+hi\u1ec7n|l\u1ed7i(?:\s+th\u1ef1c\s+t\u1ebf)?|findings?|issues?)(?:\s+th\u1ef1c\s+t\u1ebf)?(?:\s*\(([^)]+)\))?/gi;

  let m;
  while ((m = regex.exec(line)) !== null) {
    const claimedTotal = Number(m[1]);
    if (!Number.isFinite(claimedTotal) || claimedTotal <= 0) continue;

    // Ignore explicit historical erratum comparisons like "miscounted 31 instead of 35" or "corrected 31 -> 35"
    const prefixWindow = line.slice(Math.max(0, m.index - 45), m.index);
    if (/(?:ghi\s+nh\u1ea7m|\u0111\u1ebfm\s+nh\u1ea7m|l\u1ec7ch|thay\s+v\u00ec|s\u1eeda\s+t\u1eeb|erratum|miscounted|instead\s+of)/i.test(prefixWindow)) {
      continue;
    }

    let breakdown = null;
    if (m[2] && !/\bPASS\b/i.test(m[2])) {
      const seg = m[2];
      const bp0 = seg.match(/(?<![/\d])(\d+)\s*P0\b/i);
      const bp1 = seg.match(/(?<![/\d])(\d+)\s*P1\b/i);
      const bp2 = seg.match(/(?<![/\d])(\d+)\s*P2\b/i);
      const blow = seg.match(/(?<![/\d])(\d+)\s*LOW\b/i);
      const presentCount = [bp0, bp1, bp2, blow].filter(Boolean).length;
      if (presentCount >= 2) {
        breakdown = {
          p0: bp0 ? Number(bp0[1]) : 0,
          p1: bp1 ? Number(bp1[1]) : 0,
          p2: bp2 ? Number(bp2[1]) : 0,
          low: blow ? Number(blow[1]) : null,
          raw: seg.trim(),
        };
      }
    }

    claims.push({
      claimedTotal,
      breakdown,
      snippet: m[0].trim(),
    });
  }
  return claims;
}

/**
 * Validate a single claim against machine totals.
 */
function validateClaimAgainstTotals({ relFile, lineNo, coldReviewName, claim, totals, errors }) {
  const validTotals = totals.low > 0 ? [totals.totalP0P2, totals.totalAll] : [totals.totalP0P2];
  if (!validTotals.includes(claim.claimedTotal)) {
    const expectedDesc =
      totals.low > 0
        ? `${totals.totalP0P2} P0-P2 (${totals.p0} P0 / ${totals.p1} P1 / ${totals.p2} P2) or ${totals.totalAll} incl. ${totals.low} LOW`
        : `${totals.totalP0P2} (${totals.p0} P0 / ${totals.p1} P1 / ${totals.p2} P2)`;
    errors.push(
      `[RC-4 Sum Mismatch] ${relFile}:${lineNo} claims "${claim.snippet}" for ${coldReviewName}, but machine sum of ${totals.failingRoundCount} FAIL round(s) is ${expectedDesc}.`
    );
  }
  if (claim.breakdown) {
    const b = claim.breakdown;
    const sevMismatch =
      b.p0 !== totals.p0 ||
      b.p1 !== totals.p1 ||
      b.p2 !== totals.p2 ||
      (b.low !== null && b.low !== totals.low);
    if (sevMismatch) {
      errors.push(
        `[RC-4 Severity Breakdown Mismatch] ${relFile}:${lineNo} cites "(${b.raw})" for ${coldReviewName}, but machine sum is (${totals.p0} P0 / ${totals.p1} P1 / ${totals.p2} P2${totals.low > 0 ? ` / ${totals.low} LOW` : ''}).`
      );
    }
  }
}

/**
 * Inspect the actual contents of a cited live probe log file so FAILED or mismatched-SHA logs are rejected.
 */
function validateLiveProbeLogContents({ relFile, lineNo, logFile, logFullPath, errors }) {
  const text = fs.readFileSync(logFullPath, 'utf8');

  if (/^\[FAIL\]/m.test(text)) {
    errors.push(
      `[RC-4 Failed Live Probe Log] ${relFile}:${lineNo} cites docs/${logFile}, which contains [FAIL] probe entries.`
    );
  }
  const failedCountMatch = text.match(/^PROBES_FAILED=(\d+)$/m);
  if (failedCountMatch && Number(failedCountMatch[1]) > 0) {
    errors.push(
      `[RC-4 Failed Live Probe Log] ${relFile}:${lineNo} cites docs/${logFile}, which reports PROBES_FAILED=${failedCountMatch[1]}.`
    );
  }
  const nonZeroExitMatch = text.match(/^([A-Z0-9_]*EXIT)=([1-9]\d*)$/m);
  if (nonZeroExitMatch) {
    errors.push(
      `[RC-4 Failed Live Probe Log] ${relFile}:${lineNo} cites docs/${logFile}, which exited non-zero (${nonZeroExitMatch[1]}=${nonZeroExitMatch[2]}).`
    );
  }

  // Strict schema & X-Build-Id parity for standardized `live_security_probes_<sha>.log` artifacts
  const stdMatch = logFile.match(/^live_security_probes_([a-zA-Z0-9_-]+)\.log$/i);
  if (stdMatch) {
    const expectedSha = stdMatch[1];
    if (!/^LIVE_SECURITY_PROBES_EXIT=0$/m.test(text)) {
      errors.push(
        `[RC-4 Incomplete Live Probe Log] ${relFile}:${lineNo} cites docs/${logFile}, which is missing LIVE_SECURITY_PROBES_EXIT=0.`
      );
    }
    if (!/^PROBES_FAILED=0$/m.test(text)) {
      errors.push(
        `[RC-4 Incomplete Live Probe Log] ${relFile}:${lineNo} cites docs/${logFile}, which is missing PROBES_FAILED=0.`
      );
    }
    if (!/^\[PASS\]/m.test(text)) {
      errors.push(
        `[RC-4 Incomplete Live Probe Log] ${relFile}:${lineNo} cites docs/${logFile}, which contains 0 [PASS] probes.`
      );
    }
    if (/^[0-9a-f]{7,40}$/i.test(expectedSha)) {
      const shopBuild = (text.match(/^SHOP_X_BUILD_ID=(.+)$/m) || [])[1]?.trim() || '';
      const adminBuild = (text.match(/^ADMIN_X_BUILD_ID=(.+)$/m) || [])[1]?.trim() || '';
      const matchesSha = (actual) =>
        Boolean(actual) &&
        actual !== 'UNKNOWN' &&
        actual !== 'MISSING' &&
        (actual.toLowerCase().startsWith(expectedSha.toLowerCase()) ||
          expectedSha.toLowerCase().startsWith(actual.toLowerCase()));
      if (!matchesSha(shopBuild) || !matchesSha(adminBuild)) {
        errors.push(
          `[RC-4 Live Probe Build-ID Mismatch] ${relFile}:${lineNo} cites docs/${logFile} (expected SHA ${expectedSha}), but log has SHOP_X_BUILD_ID=${shopBuild || 'MISSING'}, ADMIN_X_BUILD_ID=${adminBuild || 'MISSING'}.`
        );
      }
    }
  }
}

/**
 * Run full RC-4 report integrity check on a repository root directory.
 */
export function checkReleaseReportIntegrity(rootDir = process.cwd()) {
  const resolvedRoot = path.resolve(rootDir);
  const docsDir = path.join(resolvedRoot, 'docs');
  const errors = [];
  const coldReviews = {};
  let checkedReportFiles = 0;
  let checkedProbeLines = 0;

  if (!fs.existsSync(docsDir)) {
    return {
      ok: true,
      errors,
      summary: {
        coldReviewsChecked: 0,
        reportFilesChecked: 0,
        liveProbeClaimsChecked: 0,
      },
      coldReviews,
    };
  }

  const docEntries = fs.readdirSync(docsDir);

  // 1. Parse all docs/cold_review_*.md and check internal consistency
  const coldReviewFiles = docEntries
    .filter((f) => /^cold_review_.*\.md$/i.test(f))
    .sort();

  for (const fileName of coldReviewFiles) {
    const fullPath = path.join(docsDir, fileName);
    if (!fs.statSync(fullPath).isFile()) continue;
    const content = fs.readFileSync(fullPath, 'utf8');
    const totals = parseColdReviewTotals(content);
    coldReviews[fileName] = totals;

    if (totals.failingRoundCount === 0 || totals.totalAll === 0) continue;

    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const claims = extractAggregateCountClaims(lines[i]);
      for (const claim of claims) {
        validateClaimAgainstTotals({
          relFile: `docs/${fileName}`,
          lineNo: i + 1,
          coldReviewName: fileName,
          claim,
          totals,
          errors,
        });
      }
    }
  }

  // 2. Check cross-document parity in docs/bao_cao_*.md, docs/report_*.md, and CHANGELOG.md
  const probeClaimRegex = /\b(?:Live\s+HTTP\s+Security\s+Probes?|live\s+security\s+probes?|live\s+probes?\s+PASS)\b/i;
  const logRefRegex = /(?<![a-zA-Z0-9_.-])(?:docs\/)?((?:visual_evidence\/[a-zA-Z0-9_-]+\/)?(?:live|probe)[a-zA-Z0-9_.-]*\.log)\b/gi;

  const inspectScopeForLiveProbeLogs = (relFile, scopeText, firstClaimLineNo, scopeLabel) => {
    checkedProbeLines++;
    const logRefs = [...scopeText.matchAll(logRefRegex)].map((m) => m[1]);
    const uniqueLogs = [...new Set(logRefs)];
    if (uniqueLogs.length === 0) {
      errors.push(
        `[RC-4 Missing Live Probe Log] ${relFile}:${firstClaimLineNo} (${scopeLabel}) reports live HTTP security probes without citing a committed docs/live_*.log file (Rule 14.3).`
      );
      return;
    }
    for (const logFile of uniqueLogs) {
      const logFullPath = path.join(docsDir, logFile);
      if (!fs.existsSync(logFullPath)) {
        errors.push(
          `[RC-4 Missing Live Probe Log] ${relFile}:${firstClaimLineNo} cites docs/${logFile}, which does not exist.`
        );
      } else if (fs.statSync(logFullPath).size === 0) {
        errors.push(
          `[RC-4 Empty Live Probe Log] ${relFile}:${firstClaimLineNo} cites docs/${logFile}, which is 0 bytes.`
        );
      } else {
        validateLiveProbeLogContents({
          relFile,
          lineNo: firstClaimLineNo,
          logFile: path.basename(logFile),
          logFullPath,
          errors,
        });
      }
    }
  };

  // P1-3: Check BOTH the citing line AND up to 4 continuation lines inside the same paragraph/bullet block
  // (closing the multi-line citation bypass where the link is on line N and the wrong total is on line N+1).
  const inspectFileLinesForColdReviewParity = (relFile, lines) => {
    const seenLineChecks = new Set();
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const citedColdReviews = [...line.matchAll(/\b(cold_review_[a-zA-Z0-9_.-]+\.md)\b/g)].map((m) => m[1]);
      if (citedColdReviews.length === 0) continue;
      const uniqueCited = [...new Set(citedColdReviews)];

      // Gather the citing line + immediate continuation lines belonging to the same paragraph/sub-bullet
      const windowIndices = [i];
      for (let j = i + 1; j < Math.min(lines.length, i + 5); j++) {
        const nextLine = lines[j];
        if (!nextLine.trim()) break; // blank line ends paragraph
        if (/^\s*#{1,6}\s+/.test(nextLine) || /^\s*---+\s*$/.test(nextLine)) break; // heading / hr
        if (/\bcold_review_[a-zA-Z0-9_.-]+\.md\b/.test(nextLine)) break; // next citation has its own loop iter
        // Stop at a new top-level bullet unless it looks like a sub-bullet or direct cold-review continuation
        if (/^-\s+/.test(nextLine) && !/(?:cold\s*review|ph\u1ea3n\s*bi\u1ec7n|(?:v\u00f2ng|round)\s+\d|sign_off|p0|p1|p2)/i.test(nextLine)) {
          break;
        }
        windowIndices.push(j);
      }

      for (const crName of uniqueCited) {
        const totals = coldReviews[crName];
        if (!totals) {
          errors.push(`[RC-4 Missing Cold Review] ${relFile}:${i + 1} cites docs/${crName}, which does not exist.`);
          continue;
        }
        if (totals.failingRoundCount === 0 || totals.totalAll === 0) continue;
        for (const idx of windowIndices) {
          const dedupeKey = `${crName}:${idx}`;
          if (seenLineChecks.has(dedupeKey)) continue;
          seenLineChecks.add(dedupeKey);
          const claims = extractAggregateCountClaims(lines[idx]);
          for (const claim of claims) {
            validateClaimAgainstTotals({
              relFile,
              lineNo: idx + 1,
              coldReviewName: crName,
              claim,
              totals,
              errors,
            });
          }
        }
      }
    }
  };

  for (const entry of docEntries.filter((f) => /^(?:bao_cao_|report_).*\.md$/i.test(f)).sort()) {
    const fullPath = path.join(docsDir, entry);
    if (!fs.statSync(fullPath).isFile()) continue;
    checkedReportFiles++;
    const relFile = `docs/${entry}`;
    const content = fs.readFileSync(fullPath, 'utf8');
    const lines = content.split(/\r?\n/);
    inspectFileLinesForColdReviewParity(relFile, lines);

    const firstProbeIdx = lines.findIndex((l) => probeClaimRegex.test(l));
    if (firstProbeIdx !== -1) {
      inspectScopeForLiveProbeLogs(relFile, content, firstProbeIdx + 1, 'report');
    }
  }

  const changelogPath = path.join(resolvedRoot, 'CHANGELOG.md');
  if (fs.existsSync(changelogPath) && fs.statSync(changelogPath).isFile()) {
    checkedReportFiles++;
    const content = fs.readFileSync(changelogPath, 'utf8');
    const lines = content.split(/\r?\n/);
    inspectFileLinesForColdReviewParity('CHANGELOG.md', lines);

    const sectionStarts = [];
    for (let i = 0; i < lines.length; i++) {
      if (/^###\s+/.test(lines[i])) sectionStarts.push(i);
    }
    for (let s = 0; s < sectionStarts.length; s++) {
      const start = sectionStarts[s];
      const end = s + 1 < sectionStarts.length ? sectionStarts[s + 1] : lines.length;
      const sectionLines = lines.slice(start, end);
      const localProbeIdx = sectionLines.findIndex((l) => probeClaimRegex.test(l));
      if (localProbeIdx !== -1) {
        const headingLabel = sectionLines[0].replace(/^###\s+/, '').slice(0, 48);
        inspectScopeForLiveProbeLogs(
          'CHANGELOG.md',
          sectionLines.join('\n'),
          start + localProbeIdx + 1,
          headingLabel
        );
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    summary: {
      coldReviewsChecked: Object.keys(coldReviews).length,
      reportFilesChecked: checkedReportFiles,
      liveProbeClaimsChecked: checkedProbeLines,
    },
    coldReviews,
  };
}

const isDirectEntry =
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('check-release-report-integrity.mjs');

if (isDirectEntry) {
  const args = process.argv.slice(2);
  const summaryIdx = args.indexOf('--summary');
  if (summaryIdx !== -1 && args[summaryIdx + 1]) {
    const targetPath = path.resolve(args[summaryIdx + 1]);
    if (!fs.existsSync(targetPath)) {
      console.error(`[Report Integrity] File not found: ${targetPath}`);
      process.exit(1);
    }
    const content = fs.readFileSync(targetPath, 'utf8');
    const totals = parseColdReviewTotals(content);
    const label =
      totals.low > 0
        ? `${totals.totalP0P2} P0-P2 findings (${totals.p0} P0 / ${totals.p1} P1 / ${totals.p2} P2) + ${totals.low} LOW = ${totals.totalAll} total`
        : `${totals.totalP0P2} findings (${totals.p0} P0 / ${totals.p1} P1 / ${totals.p2} P2)`;
    console.log(JSON.stringify({ file: path.basename(targetPath), label, ...totals }, null, 2));
    process.exit(0);
  }

  const res = checkReleaseReportIntegrity(process.cwd());
  if (!res.ok) {
    console.error('[Report Integrity Gate] FAILED:');
    for (const err of res.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  console.log(`[Report Integrity Gate] PASS ${JSON.stringify(res.summary)}`);
}
