#!/usr/bin/env node
/**
 * scripts/check-release-report-integrity.mjs
 *
 * Automated RC-4 Guardrail — Machine Verification of Release Reports, Cold-Review Sums & Live Probe Logs.
 *
 * Enforces:
 * 1. Every `docs/cold_review_<sha>.md` FAIL-round severity breakdown (`x P0 / y P1 / z P2 [/ w LOW]`)
 *    is summed by machine. Any aggregate prose claim (`N điểm` / `N phát hiện` / `N findings`) inside
 *    that cold-review file, any `docs/bao_cao_*.md` citing it, or any `CHANGELOG.md` entry citing it
 *    MUST match the exact machine total (`totalP0P2` or `totalAll`), and any aggregate `(X P0 / Y P1 / Z P2)`
 *    breakdown right after the total MUST match exact per-severity sums.
 * 2. Every live HTTP security probe claim (`Live HTTP Security Probes`, `live security probe`, `live probes PASS`)
 *    in `docs/bao_cao_*.md` or `CHANGELOG.md` MUST cite at least one existing non-empty `.log` file under `docs/`.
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

    // Must represent a FAIL verdict line (never match SIGN_OFF: PASS or general prose without FAIL)
    if (!/\bFAIL\b/i.test(line)) continue;
    // Skip lines that only mention FAIL inside a PASS summary without FAIL counts
    const failIdx = line.search(/\bFAIL\b/i);
    const afterFail = line.slice(failIdx);

    // Extract severity tokens appearing inside parentheses after FAIL (e.g. `FAIL (6 P0 / 4 P1 / 2 P2)`,
    // `**Verdict: FAIL** (3 P1, 2 P2, 4 LOW)`, `FAIL (fixes required) (caught 1 P0, 3 P1, 8 P2, 6 LOW)`).
    const parenMatches = [...afterFail.matchAll(/\(([^)]+)\)/g)];
    let matchedSegment = '';
    for (const m of parenMatches) {
      if (/\d+\s*(?:P0|P1|P2|LOW)\b/i.test(m[1])) {
        matchedSegment = m[1];
        break;
      }
    }
    if (!matchedSegment) continue;

    const p0Match = matchedSegment.match(/(\d+)\s*P0\b/i);
    const p1Match = matchedSegment.match(/(\d+)\s*P1\b/i);
    const p2Match = matchedSegment.match(/(\d+)\s*P2\b/i);
    const lowMatch = matchedSegment.match(/(\d+)\s*LOW\b/i);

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
 * Extract aggregate finding-count claims from a text line (e.g. `đóng dứt điểm 35 điểm`,
 * `đóng hoàn toàn toàn bộ 35 điểm`, `đóng sạch 35 điểm (10 P0 / 10 P1 / 15 P2)`).
 */
export function extractAggregateCountClaims(line) {
  const claims = [];
  const regex =
    /(?:toàn\s+bộ|tổng(?:\s+cộng|\s+số)?|đóng(?:\s+sạch|\s+hoàn\s+toàn|\s+dứt\s+điểm)?(?:\s+toàn\s+bộ)?|khắc\s+phục(?:\s+dứt\s+điểm|\s+sạch|\s+hoàn\s+toàn)?(?:\s+toàn\s+bộ)?)\s*(?:`)?(?:\*\*)?(\d+)(?:\*\*)?(?:`)?\s*(?:điểm|phát\s+hiện|lỗi\s+thực\s+tế|findings?)(?:\s+thực\s+tế)?(?:\s*\(([^)]+)\))?/gi;

  let m;
  while ((m = regex.exec(line)) !== null) {
    const claimedTotal = Number(m[1]);
    if (!Number.isFinite(claimedTotal) || claimedTotal <= 0) continue;

    // Ignore explicit historical erratum comparisons like "ghi nhầm 31 thay vì 35" or "sửa 31 → 35"
    const prefixWindow = line.slice(Math.max(0, m.index - 40), m.index);
    if (/(?:ghi\s+nhầm|đếm\s+nhầm|lệch|thay\s+vì|sửa\s+từ|erratum)/i.test(prefixWindow)) {
      continue;
    }

    let breakdown = null;
    if (m[2] && /\d+\s*P0\b/i.test(m[2]) && !/\bPASS\b/i.test(m[2])) {
      const bp0 = m[2].match(/(\d+)\s*P0\b/i);
      const bp1 = m[2].match(/(\d+)\s*P1\b/i);
      const bp2 = m[2].match(/(\d+)\s*P2\b/i);
      const blow = m[2].match(/(\d+)\s*LOW\b/i);
      if (bp0 && bp1 && bp2) {
        breakdown = {
          p0: Number(bp0[1]),
          p1: Number(bp1[1]),
          p2: Number(bp2[1]),
          low: blow ? Number(blow[1]) : null,
          raw: m[2].trim(),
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

  // 2. Check cross-document parity in docs/bao_cao_*.md and CHANGELOG.md
  const probeClaimRegex = /\b(?:Live\s+HTTP\s+Security\s+Probes?|live\s+security\s+probes?|live\s+probes?\s+PASS)\b/i;
  const logRefRegex = /\b((?:live|probe)[a-zA-Z0-9_.-]*\.log)\b/gi;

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
      }
    }
  };

  const inspectFileLinesForColdReviewParity = (relFile, lines) => {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const citedColdReviews = [...line.matchAll(/\b(cold_review_[a-zA-Z0-9_.-]+\.md)\b/g)].map((m) => m[1]);
      if (citedColdReviews.length === 0) continue;
      const uniqueCited = [...new Set(citedColdReviews)];
      const claims = extractAggregateCountClaims(line);
      for (const crName of uniqueCited) {
        const totals = coldReviews[crName];
        if (!totals) {
          errors.push(`[RC-4 Missing Cold Review] ${relFile}:${i + 1} cites docs/${crName}, which does not exist.`);
          continue;
        }
        if (totals.failingRoundCount === 0 || totals.totalAll === 0) continue;
        for (const claim of claims) {
          validateClaimAgainstTotals({
            relFile,
            lineNo: i + 1,
            coldReviewName: crName,
            claim,
            totals,
            errors,
          });
        }
      }
    }
  };

  for (const entry of docEntries.filter((f) => /^bao_cao_.*\.md$/i.test(f)).sort()) {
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

    // Split CHANGELOG.md into per-entry `### ` sections so each release section must cite its own live probe log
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
        ? `${totals.totalP0P2} điểm P0–P2 (${totals.p0} P0 / ${totals.p1} P1 / ${totals.p2} P2) + ${totals.low} LOW = ${totals.totalAll} tổng`
        : `${totals.totalP0P2} điểm (${totals.p0} P0 / ${totals.p1} P1 / ${totals.p2} P2)`;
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
