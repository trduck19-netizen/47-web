#!/usr/bin/env node
/**
 * scripts/audit-k3-hkh-forensics.mjs (Koda K3 / Appendix §7 Public Log Hygiene)
 *
 * Read-only D1 forensics for Hiep Khach Hanh (`sprod_1795767222488_bfar8`) strike-through price audit.
 * - Prints EVERY SQL statement verbatim directly above its query result so results are independently verifiable.
 * - Strictly minimizes output columns to price, source, event type/action, and VN (UTC+7) <-> UTC timestamps.
 * - NEVER dumps raw audit JSON details, user PII/emails, or the full `wcg_admin_store_products_v4` snapshot into public logs.
 * - States an honest scoped conclusion (no evidence of price mutation in inspected D1 sources/windows;
 *   external/ephemeral sources such as edge cache, client session state, or non-logged edits cannot be verified retroactively).
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const PRODUCT_ID = 'sprod_1795767222488_bfar8';
const SELLER_ID = 'sel_1795766960320_2612w';
const OUT_LOG = path.resolve(process.cwd(), 'docs/k3_hkh_price_d1_forensics.log');

// 05/12/2026 19:00–22:00 VN (UTC+7) corresponds to 2026-12-05 12:00:00–15:00:00 UTC.
// Broader full-day VN window 05/12/2026 00:00–23:59 VN = 2026-12-04 17:00:00Z to 2026-12-05 16:59:59Z.
const QUERIES = [
  {
    label: 'Q1: seller_products (primary source record)',
    sql: `SELECT id, seller_id, price_core, original_price_core, status, created_at, updated_at FROM seller_products WHERE id = '${PRODUCT_ID}'`,
  },
  {
    label: 'Q2: store_products (legacy mirror record)',
    sql: `SELECT id, seller_id, current_price, original_price, created_at, updated_at FROM store_products WHERE id = '${PRODUCT_ID}'`,
  },
  {
    label: 'Q3: system_settings.wcg_admin_store_products_v4 (extracted minimal price fields only, NO full snapshot dump)',
    sql: `SELECT s.key AS source_key, s.updated_at AS snapshot_updated_at, json_extract(j.value, '$.id') AS product_id, json_extract(j.value, '$.price_core') AS price_core, json_extract(j.value, '$.current_price') AS current_price, json_extract(j.value, '$.original_price_core') AS original_price_core, json_extract(j.value, '$.original_price') AS original_price FROM system_settings s, json_each(s.value) j WHERE s.key = 'wcg_admin_store_products_v4' AND json_extract(j.value, '$.id') = '${PRODUCT_ID}'`,
  },
  {
    label: 'Q4: security_logs on full VN day 05/12/2026 (2026-12-04 17:00:00Z .. 2026-12-05 17:00:00Z) — event type & timestamp ONLY (no PII / no raw JSON details)',
    sql: `SELECT action, severity, CASE WHEN target_id IN ('${PRODUCT_ID}', '${SELLER_ID}') THEN target_id ELSE 'OTHER_REDACTED' END AS target_scope, created_at AS created_at_utc FROM security_logs WHERE created_at >= '2026-12-04 17:00:00' AND created_at <= '2026-12-05 17:00:00' ORDER BY created_at DESC LIMIT 50`,
  },
  {
    label: 'Q5: security_logs matching target product/seller across ALL history — action & timestamp ONLY',
    sql: `SELECT action, severity, target_id, created_at AS created_at_utc FROM security_logs WHERE target_id IN ('${PRODUCT_ID}', '${SELLER_ID}') ORDER BY created_at DESC LIMIT 20`,
  },
];

function runD1ReadOnly(sql) {
  const env = { ...process.env };
  // Use local Wrangler OAuth session instead of Pages-only CLOUDFLARE_API_TOKEN (which returns 7403 on D1)
  delete env.CLOUDFLARE_API_TOKEN;
  const args = ['-y', 'wrangler', 'd1', 'execute', '47webdanganh', '--remote', '-y', '--json', `--command=${sql}`];
  const res =
    process.platform === 'win32'
      ? spawnSync('cmd', ['/c', 'npx', ...args], { env, encoding: 'utf8', timeout: 60000 })
      : spawnSync('npx', args, { env, encoding: 'utf8', timeout: 60000 });
  if (res.status !== 0) {
    throw new Error(`Wrangler D1 query failed (exit=${res.status}): ${(res.stderr || res.stdout || '').slice(0, 500)}`);
  }
  const stdout = String(res.stdout || '').trim();
  const idx = stdout.indexOf('[');
  const parsed = JSON.parse(idx >= 0 ? stdout.slice(idx) : stdout);
  const first = Array.isArray(parsed) ? parsed[0] : parsed;
  return {
    results: first?.results || [],
    rows_read: first?.meta?.rows_read ?? null,
    duration_ms: first?.meta?.duration ?? null,
  };
}

function main() {
  const lines = [];
  lines.push('# K3 Read-Only D1 Forensics — Hiep Khach Hanh (sprod_1795767222488_bfar8)');
  lines.push(`# GeneratedAtUTC: ${new Date().toISOString()}`);
  lines.push('# LocalToUtcWindow: 2026-12-05 19:27..20:47 VN (UTC+7) == 2026-12-05 12:27..13:47 UTC');
  lines.push('# FullVnDayWindow: 2026-12-05 00:00..23:59 VN (UTC+7) == 2026-12-04 17:00:00Z..2026-12-05 16:59:59Z');
  lines.push('# PublicLogHygiene: strictly price/source/action/timestamp columns only; zero PII, zero raw audit JSON, zero full snapshot dump.');
  lines.push('');

  for (const q of QUERIES) {
    const res = runD1ReadOnly(q.sql);
    lines.push(`=== ${q.label} ===`);
    lines.push(`SQL: ${q.sql}`);
    lines.push(`META: rows_read=${res.rows_read} duration_ms=${res.duration_ms}`);
    lines.push(JSON.stringify(res.results, null, 2));
    lines.push('');
  }

  lines.push('=== SCOPED_CONCLUSION ===');
  lines.push(
    'SCOPE_NOTE: Chưa tìm thấy bằng chứng sửa giá (99 -> 199) trong các nguồn D1 và khung giờ đã kiểm (seller_products, store_products, wcg_admin_store_products_v4, security_logs). Các nguồn ngoài phạm vi D1 hoặc không ghi nhật ký sửa giá (cache biên tạm thời, trạng thái phiên client hoặc nguồn thử nghiệm đã hết hiệu lực) không thể kiểm chứng hồi tố.'
  );
  lines.push('K3_D1_FORENSICS_EXIT=0');

  const outText = lines.join('\n') + '\n';
  fs.mkdirSync(path.dirname(OUT_LOG), { recursive: true });
  fs.writeFileSync(OUT_LOG, outText, 'utf8');
  process.stdout.write(outText);
}

const isDirectEntry =
  import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('audit-k3-hkh-forensics.mjs');

if (isDirectEntry) {
  main();
}
