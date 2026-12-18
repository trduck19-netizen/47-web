#!/usr/bin/env node
/**
 * scripts/pre-commit-guard.mjs
 *
 * Shift-Left Git Pre-Commit & Memory-Compaction Gate.
 * Blocks commits if:
 * 1. `CHANGELOG.md` exceeds 20 active `### ` release entries.
 * 2. `KNOWN_ISSUES.md` exceeds 20 active `### ISSUE-` entries, exceeds 350 lines (per AGENTS.md), or drops Topic Invariants (A–D).
 * 3. `AGENTS.md` or `GEMINI.md` exceeds 22,000 bytes (Antigravity per-file cap is 24,000 B) or contains stale `13 web code game` paths.
 * 4. Any `.log` file under `docs/` has UTF-16LE/BE BOM or NUL bytes.
 * 5. `schema/d1_prod_schema.sql` is missing or contains `INSERT INTO` row data leaks.
 * 6. `scripts/check-rule10-secrets.cjs` detects any hardcoded secret/token.
 * 7. `scripts/check-release-report-integrity.mjs` catches RC-4 cold-review count mismatches or uncited live probe claims.
 * 8. `scripts/check-no-vietnamese.mjs` detects any Vietnamese diacritic outside the 7 allowlisted VI locale packs.
 * 9. `scripts/check-legal-neutrality.mjs` detects any Vietnam-specific laws/decrees/MOIT/agency lock-in in legal/SEO/locales.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { inspectLogFileEncoding } from './check-docs-logs-utf8.mjs';
import { checkReleaseReportIntegrity } from './check-release-report-integrity.mjs';

export const GUARDRAIL_BUDGETS = {
  maxChangelogEntries: 20,
  maxKnownIssuesEntries: 20,
  maxKnownIssuesLines: 350,
  maxSingleRuleBytes: 22000,
  maxCombinedRuleBytes: 22000,
};

export function runPreCommitGuard(options = {}) {
  const rootDir = path.resolve(options.rootDir || process.cwd());
  const skipRule10Process = Boolean(options.skipRule10Process);
  const errors = [];
  const summary = {};

  // 1. CHANGELOG.md <= 20 active entries
  const changelogPath = path.join(rootDir, 'CHANGELOG.md');
  if (fs.existsSync(changelogPath)) {
    const text = fs.readFileSync(changelogPath, 'utf8');
    const count = (text.match(/^###\s+/gm) || []).length;
    summary.changelogEntries = count;
    if (count > GUARDRAIL_BUDGETS.maxChangelogEntries) {
      errors.push(
        `CHANGELOG.md has ${count} active entries (max ${GUARDRAIL_BUDGETS.maxChangelogEntries}). Archive older entries to docs/archive/.`
      );
    }
  }

  // 2. KNOWN_ISSUES.md <= 20 active ISSUE-* entries, <= 350 lines (per AGENTS.md), Topic Invariants A-D intact
  const knownIssuesPath = path.join(rootDir, 'KNOWN_ISSUES.md');
  if (fs.existsSync(knownIssuesPath)) {
    const text = fs.readFileSync(knownIssuesPath, 'utf8');
    const newlinesWcL = (text.match(/\n/g) || []).length;
    const lines = text.split(/\r?\n/).length;
    const issueCount = (text.match(/^###\s+ISSUE-\d+/gm) || []).length;
    summary.knownIssuesLines = lines;
    summary.knownIssuesSplitLines = lines;
    summary.knownIssuesNewlinesWcL = newlinesWcL;
    summary.knownIssuesEntries = issueCount;

    if (issueCount > GUARDRAIL_BUDGETS.maxKnownIssuesEntries) {
      errors.push(
        `KNOWN_ISSUES.md has ${issueCount} active ISSUE-* entries (max ${GUARDRAIL_BUDGETS.maxKnownIssuesEntries}). Archive older issues to docs/archive/KNOWN_ISSUES_ARCHIVE_2026.md.`
      );
    }
    if (lines > GUARDRAIL_BUDGETS.maxKnownIssuesLines) {
      errors.push(
        `KNOWN_ISSUES.md is ${lines} lines (max ${GUARDRAIL_BUDGETS.maxKnownIssuesLines} per AGENTS.md to stay compact inside 1 read).`
      );
    }
    for (const prefix of ['### A.', '### B.', '### C.', '### D.']) {
      if (!text.includes(prefix)) {
        errors.push(`KNOWN_ISSUES.md is missing mandatory Topic Invariant section "${prefix}".`);
      }
    }
  }

  // 3. AGENTS.md & GEMINI.md token/byte cap & stale link check
  let combinedRuleBytes = 0;
  for (const ruleFile of ['AGENTS.md', 'GEMINI.md']) {
    const p = path.join(rootDir, ruleFile);
    if (!fs.existsSync(p)) continue;
    const buf = fs.readFileSync(p);
    const text = buf.toString('utf8');
    combinedRuleBytes += buf.length;
    summary[`${ruleFile}Bytes`] = buf.length;

    if (buf.length > GUARDRAIL_BUDGETS.maxSingleRuleBytes) {
      errors.push(
        `${ruleFile} is ${buf.length} bytes (max ${GUARDRAIL_BUDGETS.maxSingleRuleBytes} B; Antigravity truncates above 24,000 B). Move deep guidance into .agents/rules/*.md.`
      );
    }
    if (/(?:file:\/\/\/|[A-Za-z]:[\\/])[^\s)"'`]*13(?:%20|\s+)web(?:%20|\s+)code(?:%20|\s+)game/i.test(text)) {
      errors.push(`${ruleFile} contains stale file:// or path link to legacy folder "13 web code game".`);
    }
  }
  summary.combinedRuleBytes = combinedRuleBytes;
  if (combinedRuleBytes > GUARDRAIL_BUDGETS.maxCombinedRuleBytes) {
    errors.push(
      `AGENTS.md + GEMINI.md combined size is ${combinedRuleBytes} bytes (max ${GUARDRAIL_BUDGETS.maxCombinedRuleBytes} B to prevent Rules token budget overflow).`
    );
  }

  // 4. All docs/*.log files must be clean UTF-8 (0 UTF-16LE BOM, 0 NUL bytes)
  const docsDir = path.join(rootDir, 'docs');
  let checkedLogs = 0;
  if (fs.existsSync(docsDir)) {
    for (const entry of fs.readdirSync(docsDir)) {
      if (!entry.toLowerCase().endsWith('.log')) continue;
      const fullPath = path.join(docsDir, entry);
      if (!fs.statSync(fullPath).isFile()) continue;
      checkedLogs++;
      const res = inspectLogFileEncoding(fullPath);
      if (!res.ok) {
        errors.push(`docs/${entry} is ${res.encoding} (${res.bytes} B) — UTF-8 without UTF-16 BOM/NUL required.`);
      }
    }
  }
  summary.checkedDocsLogs = checkedLogs;

  // 5. Authoritative D1 Schema Snapshot check (DDL-only, zero INSERT row leaks)
  const schemaPath = path.join(rootDir, 'schema', 'd1_prod_schema.sql');
  if (!fs.existsSync(schemaPath)) {
    errors.push('Missing schema/d1_prod_schema.sql. Run `npm run schema:export-d1` to generate.');
  } else {
    const ddl = fs.readFileSync(schemaPath, 'utf8');
    if (!/\bCREATE\s+TABLE\b/i.test(ddl)) {
      errors.push('schema/d1_prod_schema.sql contains no CREATE TABLE statements.');
    }
    if (/^\s*INSERT\s+INTO\b/im.test(ddl)) {
      errors.push('schema/d1_prod_schema.sql contains INSERT INTO data statements! Must be pure DDL only.');
    }
  }

  // 6. Rule 10 Secrets Scan
  const rule10Script = path.join(rootDir, 'scripts', 'check-rule10-secrets.cjs');
  if (!skipRule10Process && fs.existsSync(rule10Script)) {
    const r10 = spawnSync(process.execPath, [rule10Script], {
      cwd: rootDir,
      encoding: 'utf8',
      timeout: 15000,
    });
    if (r10.status !== 0) {
      errors.push(`Rule 10 secret scan failed:\n${(r10.stdout || '') + (r10.stderr || '')}`);
    }
  }

  // 7. RC-4 Release Report Integrity Gate (cold-review machine sum parity & committed live probe logs)
  const reportIntegrity = checkReleaseReportIntegrity(rootDir);
  summary.coldReviewsChecked = reportIntegrity.summary.coldReviewsChecked;
  summary.liveProbeClaimsChecked = reportIntegrity.summary.liveProbeClaimsChecked;
  if (!reportIntegrity.ok) {
    errors.push(...reportIntegrity.errors);
  }

  // 8. English-First Codebase Guard (zero Vietnamese diacritics outside 7 allowlisted VI locale packs)
  const skipNoVietnameseProcess = Boolean(options.skipNoVietnameseProcess);
  const noViScript = path.join(rootDir, 'scripts', 'check-no-vietnamese.mjs');
  if (!skipNoVietnameseProcess && fs.existsSync(noViScript)) {
    const noVi = spawnSync(process.execPath, [noViScript, '--summary'], {
      cwd: rootDir,
      encoding: 'utf8',
      timeout: 30000,
    });
    summary.noVietnameseGuard = noVi.status === 0 ? 'PASS' : 'FAIL';
    if (noVi.status !== 0) {
      errors.push(`English-first guard (check:no-vietnamese) failed:\n${(noVi.stdout || '') + (noVi.stderr || '')}`);
    }
  }

  // 9. EU & Global Legal Neutrality Guard (zero Vietnam-specific laws/decrees/MOIT/agency lock-in)
  const skipLegalNeutralityProcess = Boolean(options.skipLegalNeutralityProcess);
  const legalNeutralityScript = path.join(rootDir, 'scripts', 'check-legal-neutrality.mjs');
  if (!skipLegalNeutralityProcess && fs.existsSync(legalNeutralityScript)) {
    const ln = spawnSync(process.execPath, [legalNeutralityScript, '--summary'], {
      cwd: rootDir,
      encoding: 'utf8',
      timeout: 30000,
    });
    summary.legalNeutralityGuard = ln.status === 0 ? 'PASS' : 'FAIL';
    if (ln.status !== 0) {
      errors.push(`Legal neutrality guard (check:legal-neutrality) failed:\n${(ln.stdout || '') + (ln.stderr || '')}`);
    }
  }

  // 10. Configuration Activation Readiness Guard (env doc parity, zero static secret fallback, zero backend Math.random)
  const skipConfigReadinessProcess = Boolean(options.skipConfigReadinessProcess);
  const configReadinessScript = path.join(rootDir, 'scripts', 'audit-config-readiness.mjs');
  if (
    !skipConfigReadinessProcess &&
    fs.existsSync(configReadinessScript) &&
    fs.existsSync(path.join(rootDir, '.env.example'))
  ) {
    const cr = spawnSync(process.execPath, [configReadinessScript, '--summary'], {
      cwd: rootDir,
      encoding: 'utf8',
      timeout: 30000,
    });
    summary.configReadinessGuard = cr.status === 0 ? 'PASS' : 'FAIL';
    if (cr.status !== 0) {
      errors.push(`Config readiness guard (check:config-readiness) failed:\n${(cr.stdout || '') + (cr.stderr || '')}`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    summary,
  };
}

const isDirectEntry =
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('pre-commit-guard.mjs');

if (isDirectEntry) {
  const res = runPreCommitGuard();
  if (!res.ok) {
    console.error('[Pre-Commit Guard] BLOCKED:');
    for (const err of res.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  console.log(`[Pre-Commit Guard] PASS ${JSON.stringify(res.summary)}`);
}
