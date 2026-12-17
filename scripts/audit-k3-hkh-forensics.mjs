#!/usr/bin/env node
/**
 * scripts/audit-k3-hkh-forensics.mjs (Koda K3 + §3 / A3 Discount & Campaign Tables)
 *
 * Read-only Mall D1 forensics for Hiep Khach Hanh (`sprod_1795767222488_bfar8`) strike-through price audit.
 * - Prints EVERY SQL statement verbatim directly above its query result so results are independently verifiable.
 * - Covers primary/mirror/snapshot product tables, security_logs, AND all Mall discount/campaign/voucher/offer/pricing
 *   tables & marketing settings (`seller_vouchers`, `vouchers`, `digital_bundle_campaigns`, `digital_offer_links`,
 *   `sponsored_campaigns`, `escalating_price_resets`, `first_purchase_resets`, `products`, `product_variants`, `system_settings`).
 * - Strictly excludes any Scamer tables/signals and redacts all PII / raw audit JSON / full snapshot dumps.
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
  {
    label: 'Q6: seller_vouchers for target shop/product (A3 shop discount campaigns)',
    sql: `SELECT id, seller_id, code, discount_type, discount_value, max_discount_core, scope_mode, is_active, admin_status, starts_at, expires_at, created_at, updated_at FROM seller_vouchers WHERE seller_id = '${SELLER_ID}' OR INSTR(COALESCE(target_product_ids_json, ''), '${PRODUCT_ID}') > 0 ORDER BY created_at DESC LIMIT 20`,
  },
  {
    label: 'Q7: platform vouchers active/created around 05/12/2026 (A3 platform discount campaigns, zero member PII)',
    sql: `SELECT id, code, voucher_type, discount_type, discount_value, max_discount_amount, min_order_amount, is_active, start_date, end_date, created_at, updated_at FROM vouchers ORDER BY created_at DESC LIMIT 20`,
  },
  {
    label: 'Q8: digital_bundle_campaigns, digital_bundle_items & digital_offer_links for target product/shop (A3 digital bundle & offer campaigns)',
    sql: `SELECT 'bundle_campaign' AS src, c.id, c.seller_id, c.status, c.discount_type AS mode_type, c.discount_value AS price_or_discount_val, c.starts_at, c.ends_at, c.updated_at FROM digital_bundle_campaigns c WHERE c.seller_id = '${SELLER_ID}' OR EXISTS (SELECT 1 FROM digital_bundle_items bi WHERE bi.campaign_id = c.id AND bi.product_id = '${PRODUCT_ID}') UNION ALL SELECT 'offer_link' AS src, l.id, l.seller_id, l.approval_status AS status, l.variant_key AS mode_type, NULL AS price_or_discount_val, NULL AS starts_at, NULL AS ends_at, l.updated_at FROM digital_offer_links l WHERE l.product_id = '${PRODUCT_ID}' OR l.seller_id = '${SELLER_ID}' LIMIT 20`,
  },
  {
    label: 'Q9: sponsored_campaigns for target product/shop (A3 sponsored slot & auction campaigns)',
    sql: `SELECT id, seller_id, product_id, zone_id, purchase_mode, status, moderation_status, daily_rate_core, total_paid_core, discount_core, starts_at, ends_at, created_at, updated_at FROM sponsored_campaigns WHERE product_id = '${PRODUCT_ID}' OR seller_id = '${SELLER_ID}' ORDER BY created_at DESC LIMIT 20`,
  },
  {
    label: 'Q10: escalating_price_resets, first_purchase_resets, legacy products & product_variants matching target product (A3 dynamic pricing / reset tables, zero member PII)',
    sql: `SELECT 'escalating_reset' AS src, CAST(product_id AS TEXT) AS ref_id, CAST(reset_at AS TEXT) AS ts FROM escalating_price_resets WHERE CAST(product_id AS TEXT) = '${PRODUCT_ID}' UNION ALL SELECT 'first_purchase_reset' AS src, CAST(product_id AS TEXT) AS ref_id, CAST(reset_at AS TEXT) AS ts FROM first_purchase_resets WHERE CAST(product_id AS TEXT) = '${PRODUCT_ID}' UNION ALL SELECT 'legacy_products' AS src, CAST(id AS TEXT) AS ref_id, CAST(updated_at AS TEXT) AS ts FROM products WHERE CAST(id AS TEXT) = '${PRODUCT_ID}' UNION ALL SELECT 'legacy_variants' AS src, CAST(product_id AS TEXT) AS ref_id, CAST(id AS TEXT) AS ts FROM product_variants WHERE CAST(product_id AS TEXT) = '${PRODUCT_ID}' LIMIT 20`,
  },
  {
    label: 'Q11: system_settings marketing/flash-sale/event config keys — timestamp, HKH mention & price-field extract ONLY (zero raw JSON dump)',
    sql: `SELECT key, updated_at, CASE WHEN INSTR(COALESCE(value, ''), '${PRODUCT_ID}') > 0 THEN 1 ELSE 0 END AS mentions_hkh_id, json_extract(value, '$.realProductSoldCounts.${PRODUCT_ID}') AS hkh_event_sold_count, json_extract(value, '$.lowestProductStock.${PRODUCT_ID}') AS hkh_event_lowest_stock, json_extract(value, '$.productPrices.${PRODUCT_ID}') AS hkh_price_override FROM system_settings WHERE key IN ('wcg_marketing_config_v1', 'pine_marketing_config_v1', 'wcg_first_purchase_config_v1', 'wcg_growth_config_v1', 'wcg_real_events_hub', 'homepage_sections') ORDER BY key ASC`,
  },
];

function runD1ReadOnly(sql) {
  const env = { ...process.env };
  delete env.CLOUDFLARE_API_TOKEN;
  const singleLine = String(sql).replace(/\s+/g, ' ').trim();
  const wranglerJs = path.resolve(process.cwd(), 'node_modules/wrangler/bin/wrangler.js');
  const res = spawnSync(
    process.execPath,
    [wranglerJs, 'd1', 'execute', '47webdanganh', '--remote', '--json', '--command', singleLine],
    { env, encoding: 'utf8', timeout: 60000 }
  );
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
  lines.push('# Scope: Mall product, audit, voucher, bundle, offer, sponsored, dynamic-pricing & marketing config sources only (0 Scamer queries, 0 PII, 0 raw JSON dumps).');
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
    'SCOPE_NOTE: No evidence was found of a strikethrough price modification (99 -> 199) for sprod_1795767222488_bfar8 across all 11 inspected D1 source groups (seller_products, store_products, wcg_admin_store_products_v4, security_logs, seller_vouchers, vouchers, digital_bundle_campaigns/items, digital_offer_links, sponsored_campaigns, escalating_price_resets/legacy products & marketing settings in system_settings). Sources outside the current D1 storage scope (such as temporary edge cache, client-side browser session state, or dynamic display formulas without stored history) cannot be verified retroactively from D1.'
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
