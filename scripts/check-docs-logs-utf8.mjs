#!/usr/bin/env node
/**
 * Automated UTF-8 Log Guard (Koda K1 / K6 / RC-2 mechanical gate)
 *
 * Ensures committed release & verification log files in `docs/` (or `--dir <path>`) are strictly valid UTF-8
 * with ZERO UTF-16LE/UTF-16BE BOMs and ZERO NUL bytes (0x00).
 * Supports `--exclude <basename>` so an outer runner writing its own output log never self-scans an in-flight file.
 */
import fs from 'node:fs';
import path from 'node:path';
import { formatLogPathLabel, inspectLogHygiene } from './lib/log-sanitizer.mjs';

const DEFAULT_DOCS_DIR = path.resolve(process.cwd(), 'docs');

const MONITORED_EXACT = new Set([
  'build_success.log',
  'lean_check.log',
  'test_suite_full.log',
  'tsc_check_success.log',
  'tsc_full_check.log',
  'rule10_secrets_check.log',
  'i18n_check.log',
  'locale_parity_check.log',
  'legal_neutrality_check.log',
  'no_vietnamese_check.log',
  'hooks_check.log',
  'config_readiness_check.log',
  'guardrails_check.log',
  'report_integrity_check.log',
  'cart_risk_browser.log',
  'd1_migration_verify.log',
  'k3_hkh_price_d1_forensics.log',
  'utf8_log_guard.log',
  'trust_visual_check.log',
]);

const MONITORED_RE =
  /^(deploy_all_|live_api_audit_|live_security_probes_|verify_pages_release_|verify_policy_links_|audit_public_test_artifacts_|visual_cdp_verify_|admin_digital_ui_cdp_|k2_update_descriptions_|browser_qa_|ai_logs_pre0082_count_|tsc_ratchet_|log_hygiene_).+\.log$/i;

export function inspectLogFileEncoding(filePath) {
  const buf = fs.readFileSync(filePath);
  const hasUtf16LeBom = buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe;
  const hasUtf16BeBom = buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff;
  const hasNulBytes = buf.includes(0x00);
  const ok = !hasUtf16LeBom && !hasUtf16BeBom && !hasNulBytes;
  const encoding = hasUtf16LeBom
    ? 'UTF-16LE'
    : hasUtf16BeBom
      ? 'UTF-16BE'
      : hasNulBytes
        ? 'BINARY_OR_UTF16_NO_BOM'
        : 'UTF-8';
  return { ok, encoding, bytes: buf.length };
}

export function scanDocsLogEncodings(docsDir = DEFAULT_DOCS_DIR, extraFiles = [], options = {}) {
  const excludeNames = new Set((options.excludeNames || []).map((n) => String(n).toLowerCase()));
  const checkHygiene = Boolean(options.checkHygiene);
  const hygieneSha = typeof options.hygieneSha === 'string' ? options.hygieneSha.trim().toLowerCase() : '';
  const files = new Set();
  const baseMonitoredSet = new Set();
  const extraExplicitSet = new Set();
  if (fs.existsSync(docsDir)) {
    for (const entry of fs.readdirSync(docsDir)) {
      if (excludeNames.has(entry.toLowerCase())) continue;
      if (checkHygiene && entry === 'release_verification_summary.json') {
        const full = path.join(docsDir, entry);
        files.add(full);
        baseMonitoredSet.add(full);
        continue;
      }
      if (!entry.endsWith('.log')) continue;
      if (MONITORED_EXACT.has(entry) || MONITORED_RE.test(entry)) {
        const full = path.join(docsDir, entry);
        files.add(full);
        baseMonitoredSet.add(full);
      }
    }
  }
  for (const f of extraFiles) {
    const abs = path.resolve(f);
    if (excludeNames.has(path.basename(abs).toLowerCase())) continue;
    if (fs.existsSync(abs)) {
      if (!files.has(abs)) extraExplicitSet.add(abs);
      files.add(abs);
    }
  }

  const sorted = Array.from(files).sort();
  const failures = [];
  const checked = [];
  let hygieneCheckedCount = 0;
  for (const fullPath of sorted) {
    const rel = formatLogPathLabel(fullPath, process.cwd(), 'EXTERNAL_LOG');
    const baseName = path.basename(fullPath);
    const res = inspectLogFileEncoding(fullPath);
    let hygiene = { ok: true, ansiCount: 0, hostPathCount: 0, samples: [] };
    // Enforce ANSI & host-path hygiene on current-run exact logs, summary JSON, current-SHA logs, and explicit extraFiles
    const matchesHygieneSha =
      Boolean(hygieneSha) && baseName.toLowerCase().includes(`_${hygieneSha}.log`);
    const isHygieneTarget =
      checkHygiene &&
      res.ok &&
      (MONITORED_EXACT.has(baseName) ||
        baseName === 'release_verification_summary.json' ||
        matchesHygieneSha ||
        extraFiles.some((ef) => path.resolve(ef) === fullPath));
    if (isHygieneTarget) {
      hygieneCheckedCount += 1;
      hygiene = inspectLogHygiene(fs.readFileSync(fullPath, 'utf8'));
    }
    const ok = res.ok && hygiene.ok;
    const reason = !res.ok
      ? `detected ${res.encoding}`
      : !hygiene.ok
        ? `hygiene violation (ansi=${hygiene.ansiCount}, hostPaths=${hygiene.hostPathCount})`
        : null;
    checked.push({
      file: rel,
      ...res,
      ok,
      hygieneChecked: isHygieneTarget,
      ansiCount: hygiene.ansiCount,
      hostPathCount: hygiene.hostPathCount,
      reason,
    });
    if (!ok) {
      failures.push({
        file: rel,
        ...res,
        ok,
        hygieneChecked: isHygieneTarget,
        ansiCount: hygiene.ansiCount,
        hostPathCount: hygiene.hostPathCount,
        reason,
      });
    }
  }
  return {
    ok: failures.length === 0,
    checked,
    failures,
    baseMonitoredCount: baseMonitoredSet.size,
    extraExplicitCount: extraExplicitSet.size,
    hygieneCheckedCount,
  };
}

function parseCliArgs(argv) {
  let targetDir = DEFAULT_DOCS_DIR;
  let logFileOut = null;
  let checkHygiene = false;
  let hygieneSha = '';
  const excludeNames = [];
  const extraFiles = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check-hygiene') {
      checkHygiene = true;
    } else if (a === '--sha' && argv[i + 1]) {
      hygieneSha = argv[++i].trim();
    } else if (a.startsWith('--sha=')) {
      hygieneSha = a.slice('--sha='.length).trim();
    } else if (a === '--dir' && argv[i + 1]) {
      targetDir = path.resolve(argv[++i]);
    } else if (a.startsWith('--dir=')) {
      targetDir = path.resolve(a.slice('--dir='.length));
    } else if (a === '--log-file' && argv[i + 1]) {
      logFileOut = path.resolve(argv[++i]);
    } else if (a.startsWith('--log-file=')) {
      logFileOut = path.resolve(a.slice('--log-file='.length));
    } else if (a === '--exclude' && argv[i + 1]) {
      excludeNames.push(argv[++i]);
    } else if (a.startsWith('--exclude=')) {
      excludeNames.push(a.slice('--exclude='.length));
    } else if (!a.startsWith('--')) {
      extraFiles.push(a);
    }
  }
  if (logFileOut) {
    excludeNames.push(path.basename(logFileOut));
  }
  return { targetDir, logFileOut, checkHygiene, hygieneSha, excludeNames, extraFiles };
}

const isDirectEntry =
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('check-docs-logs-utf8.mjs');

if (isDirectEntry) {
  const { targetDir, logFileOut, checkHygiene, hygieneSha, excludeNames, extraFiles } = parseCliArgs(process.argv.slice(2));
  const result = scanDocsLogEncodings(targetDir, extraFiles, { excludeNames, checkHygiene, hygieneSha });
  const lines = [];
  lines.push(`[UTF-8 Log Guard] Dir=${formatLogPathLabel(targetDir, process.cwd(), 'EXTERNAL_DIR')}`);
  lines.push(
    `[UTF-8 Log Guard] Scanned ${result.checked.length} monitored release log file(s)${
      checkHygiene
        ? ` (hygiene=strict; hygieneChecked=${result.hygieneCheckedCount}, baseMonitored=${result.baseMonitoredCount}, extraExplicit=${result.extraExplicitCount}${hygieneSha ? `, sha=${hygieneSha}` : ''})`
        : ''
    }.`
  );
  for (const fail of result.failures) {
    lines.push(`  FAIL: ${fail.file} -> ${fail.reason || `detected ${fail.encoding}`} (${fail.bytes} B)`);
  }
  const exitCode = result.ok ? 0 : 1;
  lines.push(`MONITORED_TOTAL_CHECKED=${result.checked.length}`);
  if (checkHygiene) {
    lines.push(`HYGIENE_STRICT_CHECKED=${result.hygieneCheckedCount}`);
  }
  lines.push(`SCANNED_AT_UTC=${new Date().toISOString()}`);
  lines.push(`UTF8_LOG_GUARD_EXIT=${exitCode} (checked=${result.checked.length}, failed=${result.failures.length})`);

  const outText = lines.join('\n') + '\n';
  if (logFileOut) {
    fs.mkdirSync(path.dirname(logFileOut), { recursive: true });
    fs.writeFileSync(logFileOut, outText, 'utf8');
    // Confirm the newly written guard report itself is clean UTF-8 & hygiene-clean
    const selfCheck = inspectLogFileEncoding(logFileOut);
    if (!selfCheck.ok) {
      process.stderr.write(`UTF8_LOG_GUARD_SELF_CHECK_FAILED: ${selfCheck.encoding}\n`);
      process.exit(1);
    }
    if (checkHygiene) {
      const selfHygiene = inspectLogHygiene(outText);
      if (!selfHygiene.ok) {
        process.stderr.write(
          `UTF8_LOG_GUARD_SELF_HYGIENE_FAILED: ansi=${selfHygiene.ansiCount}, hostPaths=${selfHygiene.hostPathCount}\n`
        );
        process.exit(1);
      }
    }
  }
  if (exitCode !== 0) {
    process.stderr.write(outText);
    process.exit(1);
  }
  process.stdout.write(outText);
}
