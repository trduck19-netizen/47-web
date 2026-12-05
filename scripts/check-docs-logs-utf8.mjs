#!/usr/bin/env node
/**
 * Automated UTF-8 Log Guard (Koda K1 / RC-2 mechanical gate)
 *
 * Ensures committed release & verification log files in `docs/` are strictly valid UTF-8
 * with ZERO UTF-16LE/UTF-16BE BOMs and ZERO NUL bytes (0x00), so standard `grep` / `git grep`
 * never silently returns 0 hits due to Windows PowerShell `>` redirection encoding.
 */
import fs from 'node:fs';
import path from 'node:path';

const DOCS_DIR = path.resolve(process.cwd(), 'docs');

// Patterns covered by the release evidence UTF-8 gate (all rolling logs + deploy/audit/verify logs from 84465ed onwards)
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
]);

const MONITORED_RE =
  /^(deploy_all_|live_api_audit_|verify_pages_release_|verify_policy_links_|audit_public_test_artifacts_|visual_cdp_verify_|admin_digital_ui_cdp_).+\.log$/i;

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

export function scanDocsLogEncodings(docsDir = DOCS_DIR, extraFiles = []) {
  const files = new Set();
  if (fs.existsSync(docsDir)) {
    for (const entry of fs.readdirSync(docsDir)) {
      if (!entry.endsWith('.log')) continue;
      if (MONITORED_EXACT.has(entry) || MONITORED_RE.test(entry)) {
        files.add(path.join(docsDir, entry));
      }
    }
  }
  for (const f of extraFiles) {
    const abs = path.resolve(f);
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

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('check-docs-logs-utf8.mjs')) {
  const extra = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const result = scanDocsLogEncodings(DOCS_DIR, extra);
  console.log(`[UTF-8 Log Guard] Scanned ${result.checked.length} monitored release log file(s).`);
  for (const fail of result.failures) {
    console.error(`  FAIL: ${fail.file} -> detected ${fail.encoding} (${fail.bytes} B)`);
  }
  if (!result.ok) {
    console.error(`UTF8_LOG_GUARD_EXIT=1 (failed=${result.failures.length})`);
    process.exit(1);
  }
  console.log(`UTF8_LOG_GUARD_EXIT=0 (checked=${result.checked.length}, failed=0)`);
}
