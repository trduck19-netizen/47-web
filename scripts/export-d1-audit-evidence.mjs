import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const env = { ...process.env };
delete env.CLOUDFLARE_API_TOKEN;
const wranglerJs = path.resolve('node_modules/wrangler/bin/wrangler.js');

const queries = [
  {
    label: 'KODA §4: seller_media_assets total & orphan count (production D1 47webdanganh)',
    sql: 'SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN seller_id NOT IN (SELECT id FROM sellers) THEN 1 ELSE 0 END), 0) AS orphans FROM seller_media_assets',
  },
  {
    label: 'KODA §5: Current live orders + seller_orders + seller_parent_orders row counts',
    sql: 'SELECT (SELECT COUNT(*) FROM orders) AS orders_count, (SELECT COUNT(*) FROM seller_orders) AS seller_orders_count, (SELECT COUNT(*) FROM seller_parent_orders) AS seller_parent_orders_count',
  },
  {
    label: 'KODA §5: security_logs historical ORDER / SELLER_ORDER_PURCHASE records (proving all prior orders were E2E/TEST orders purged in Batch 537)',
    sql: "SELECT id, action, target_id, details, created_at FROM security_logs WHERE action LIKE '%ORDER%' ORDER BY created_at DESC LIMIT 30",
  },
];

const lines = [
  '# Read-Only Production D1 Audit Evidence (Koda §4 seller_media_assets orphans & Koda §5 security_logs E2E orders)',
  `CAPTURED_AT_UTC=${new Date().toISOString()}`,
  '',
];

let failed = false;
for (const q of queries) {
  const res = spawnSync(
    process.execPath,
    [wranglerJs, 'd1', 'execute', '47webdanganh', '--remote', '--json', '--command', q.sql],
    { env, encoding: 'utf8', timeout: 30000 }
  );
  lines.push(`=== ${q.label} ===`);
  lines.push(`COMMAND: wrangler d1 execute 47webdanganh --remote --json --command "${q.sql}"`);
  lines.push(`EXIT_CODE: ${res.status ?? 1}`);
  lines.push((res.stdout || '').trim());
  if (res.stderr && res.stderr.trim()) {
    lines.push(`STDERR: ${res.stderr.trim()}`);
  }
  lines.push('');
  if (res.status !== 0) failed = true;
}

const outPath = path.resolve('docs/d1_orphan_and_order_audit.log');
fs.writeFileSync(outPath, `${lines.join('\n')}\n`, 'utf8');
console.log(`Wrote ${outPath} (${fs.statSync(outPath).size} bytes), failed=${failed}`);
process.exit(failed ? 1 : 0);
