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

const DEFAULT_DOCS_DIR = path.resolve(process.cwd(), 'docs');

const MONITORED_EXACT = new Set([
  'build_success.log',
  'lean_check.log',
  'test_suite_full.log',
  'tsc_check_success.log',
  'tsc_full_check.log',
  'rule10_secrets_check.log',
  'i18n_check.log',
  'cart_risk_browser.log',
  'd1_migration_verify.log',
  'k3_hkh_price_d1_forensics.log',
  'utf8_log_guard.log',
  'trust_visual_check.log',
]);

const MONITORED_RE =
  /^(deploy_all_|live_api_audit_|verify_pages_release_|verify_policy_links_|audit_public_test_artifacts_|visual_cdp_verify_|admin_digital_ui_cdp_|k2_update_descriptions_).+\.log$/i;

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
  const files = new Set();
  if (fs.existsSync(docsDir)) {
    for (const entry of fs.readdirSync(docsDir)) {
      if (!entry.endsWith('.log')) continue;
      if (excludeNames.has(entry.toLowerCase())) continue;
      if (MONITORED_EXACT.has(entry) || MONITORED_RE.test(entry)) {
        files.add(path.join(docsDir, entry));
      }
    }
  }
  for (const f of extraFiles) {
    const abs = path.resolve(f);
    if (excludeNames.has(path.basename(abs).toLowerCase())) continue;
    if (fs.existsSync(abs)) files.add(abs);
  }

  const sorted = Array.from(files).sort();
  const failures = [];
  const checked = [];
  for (const fullPath of sorted) {
    const rel = path.relative(process.cwd(), fullPath).replace(/\\/g, '/');
    const res = inspectLogFileEncoding(fullPath);
    checked.push({ file: rel, ...res });
    if (!res.ok) {
      failures.push({ file: rel, ...res });
    }
  }
  return { ok: failures.length === 0, checked, failures };
}

function parseCliArgs(argv) {
  let targetDir = DEFAULT_DOCS_DIR;
  let logFileOut = null;
  const excludeNames = [];
  const extraFiles = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dir' && argv[i + 1]) {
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
  return { targetDir, logFileOut, excludeNames, extraFiles };
}

const isDirectEntry =
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('check-docs-logs-utf8.mjs');

if (isDirectEntry) {
  const { targetDir, logFileOut, excludeNames, extraFiles } = parseCliArgs(process.argv.slice(2));
  const result = scanDocsLogEncodings(targetDir, extraFiles, { excludeNames });
  const lines = [];
  lines.push(`[UTF-8 Log Guard] Dir=${targetDir}`);
  lines.push(`[UTF-8 Log Guard] Scanned ${result.checked.length} monitored release log file(s).`);
  for (const fail of result.failures) {
    lines.push(`  FAIL: ${fail.file} -> detected ${fail.encoding} (${fail.bytes} B)`);
  }
  const exitCode = result.ok ? 0 : 1;
  lines.push(`SCANNED_AT_UTC=${new Date().toISOString()}`);
  lines.push(`UTF8_LOG_GUARD_EXIT=${exitCode} (checked=${result.checked.length}, failed=${result.failures.length})`);

  const outText = lines.join('\n') + '\n';
  if (logFileOut) {
    fs.mkdirSync(path.dirname(logFileOut), { recursive: true });
    fs.writeFileSync(logFileOut, outText, 'utf8');
    // Confirm the newly written guard report itself is clean UTF-8
    const selfCheck = inspectLogFileEncoding(logFileOut);
    if (!selfCheck.ok) {
      process.stderr.write(`UTF8_LOG_GUARD_SELF_CHECK_FAILED: ${selfCheck.encoding}\n`);
      process.exit(1);
    }
  }
  if (exitCode !== 0) {
    process.stderr.write(outText);
    process.exit(1);
  }
  process.stdout.write(outText);
}
