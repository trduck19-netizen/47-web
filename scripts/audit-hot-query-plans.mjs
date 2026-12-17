/**
 * Read-Only Hot Query EXPLAIN QUERY PLAN Auditor (Group 4)
 *
 * Executes read-only `SELECT COUNT(*)` and `EXPLAIN QUERY PLAN` against remote
 * Cloudflare D1 `47webdanganh` via Wrangler CLI (unsetting CLOUDFLARE_API_TOKEN
 * so Wrangler uses its OAuth session per D1 auth split rule).
 *
 * Usage:
 *   node scripts/audit-hot-query-plans.mjs --out docs/hot_query_plans_before_11_12.log
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT_DIR = process.cwd();
const args = process.argv.slice(2);

function readArgValue(flag) {
  const eq = args.find((a) => a.startsWith(`${flag}=`));
  if (eq) return eq.slice(flag.length + 1);
  const idx = args.indexOf(flag);
  if (idx >= 0 && args[idx + 1] && !args[idx + 1].startsWith('--')) {
    return args[idx + 1];
  }
  return '';
}

const outArg = readArgValue('--out');
const OUT_PATH = outArg ? path.resolve(ROOT_DIR, outArg) : '';

const AUDITED_TABLES = [
  'inventory_codes',
  'seller_sepay_configs',
  'games',
  'store_products',
  'products',
  'sellers',
  'seller_products',
  'orders',
  'seller_orders',
  'wallet_transactions',
  'security_logs',
  'chat_messages',
  'chat_conversations',
  'deal_hunter_vouchers',
  'deal_hunter_curated_offers',
  'deal_hunter_clicks',
  'deal_hunter_conversions',
];

export const HOT_QUERIES = [
  {
    id: 'sync_inventory_codes_recent',
    area: 'sync',
    source: 'functions/api/sync.ts:1152',
    table: 'inventory_codes',
    condition: 'ORDER BY created_at DESC LIMIT 5000',
    sql: 'SELECT * FROM inventory_codes ORDER BY created_at DESC LIMIT 5000',
  },
  {
    id: 'sync_seller_sepay_enabled',
    area: 'sync',
    source: 'functions/api/sync.ts',
    table: 'seller_sepay_configs',
    condition: 'WHERE is_enabled = 1',
    sql: 'SELECT seller_id, bank_name, account_number FROM seller_sepay_configs WHERE is_enabled = 1',
  },
  {
    id: 'store_products_active_newest',
    area: 'catalog',
    source: 'functions/api/products/index.ts / search_service.ts',
    table: 'store_products',
    condition: 'WHERE is_active = 1 ORDER BY created_at DESC LIMIT 24',
    sql: 'SELECT id, title, current_price FROM store_products WHERE is_active = 1 ORDER BY created_at DESC LIMIT 24',
  },
  {
    id: 'store_products_active_bestseller',
    area: 'catalog',
    source: 'functions/services/search_service.ts',
    table: 'store_products',
    condition: 'WHERE is_active = 1 ORDER BY sold_count DESC, created_at DESC LIMIT 24',
    sql: 'SELECT id, title, sold_count FROM store_products WHERE is_active = 1 ORDER BY sold_count DESC, created_at DESC LIMIT 24',
  },
  {
    id: 'products_active_industry',
    area: 'catalog',
    source: 'functions/api/products/index.ts',
    table: 'products',
    condition: "WHERE is_active = 1 AND industry_id = 'game' ORDER BY created_at DESC LIMIT 24",
    sql: "SELECT id, title, current_price FROM products WHERE is_active = 1 AND industry_id = 'game' ORDER BY created_at DESC LIMIT 24",
  },
  {
    id: 'products_active_category',
    area: 'catalog',
    source: 'functions/api/products/index.ts',
    table: 'products',
    condition: "WHERE is_active = 1 AND category_id = 'cat_1' ORDER BY created_at DESC LIMIT 24",
    sql: "SELECT id, title, current_price FROM products WHERE is_active = 1 AND category_id = 'cat_1' ORDER BY created_at DESC LIMIT 24",
  },
  {
    id: 'sellers_admin_all_recent',
    area: 'sellers_products',
    source: 'functions/api/admin/sellers/index.ts',
    table: 'sellers',
    condition: 'WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 50',
    sql: 'SELECT id, name, status FROM sellers WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 50',
  },
  {
    id: 'sellers_admin_by_status',
    area: 'sellers_products',
    source: 'functions/api/admin/sellers/index.ts',
    table: 'sellers',
    condition: "WHERE status = 'ACTIVE' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 50",
    sql: "SELECT id, name, status FROM sellers WHERE status = 'ACTIVE' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 50",
  },
  {
    id: 'seller_products_storefront_list',
    area: 'sellers_products',
    source: 'functions/api/stores/[slug]/products.ts:78-79',
    table: 'seller_products',
    condition: "WHERE sp.seller_id = ? AND sp.status = 'APPROVED' AND COALESCE(sp.is_paused, 0) = 0 AND sp.deleted_at IS NULL ORDER BY COALESCE(sp.is_featured, 0) DESC, sp.created_at DESC",
    sql: "SELECT sp.id, sp.name, sp.price_core FROM seller_products sp WHERE sp.seller_id = 'sel_1796908804351_w5l85' AND sp.status = 'APPROVED' AND COALESCE(sp.is_paused, 0) = 0 AND sp.deleted_at IS NULL ORDER BY COALESCE(sp.is_featured, 0) DESC, sp.created_at DESC",
  },
  {
    id: 'seller_products_active_global',
    area: 'sellers_products',
    source: 'functions/services/search_service.ts',
    table: 'seller_products',
    condition: "WHERE status = 'ACTIVE' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 30",
    sql: "SELECT id, name, price_core FROM seller_products WHERE status = 'ACTIVE' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 30",
  },
  {
    id: 'orders_member_history',
    area: 'orders_wallet',
    source: 'functions/api/auth/me.ts',
    table: 'orders',
    condition: "WHERE member_id = ? ORDER BY created_at DESC LIMIT 20",
    sql: "SELECT id, order_code, status FROM orders WHERE member_id = 'mem_sample' ORDER BY created_at DESC LIMIT 20",
  },
  {
    id: 'orders_admin_recent',
    area: 'orders_wallet',
    source: 'functions/api/admin/orders/index.ts:287',
    table: 'orders',
    condition: 'ORDER BY created_at DESC LIMIT 50',
    sql: 'SELECT id, order_code, status FROM orders ORDER BY created_at DESC LIMIT 50',
  },
  {
    id: 'seller_orders_seller_or_supplier',
    area: 'orders_wallet',
    source: 'functions/api/seller/orders/index.ts:52',
    table: 'seller_orders',
    condition: 'WHERE (seller_id = ? OR supplier_seller_id = ?) ORDER BY created_at DESC LIMIT 30',
    sql: "SELECT id, order_code, status FROM seller_orders WHERE (seller_id = 'sel_1796908804351_w5l85' OR supplier_seller_id = 'sel_1796908804351_w5l85') ORDER BY created_at DESC LIMIT 30",
  },
  {
    id: 'seller_orders_admin_recent',
    area: 'orders_wallet',
    source: 'functions/api/admin/orders/index.ts:462',
    table: 'seller_orders',
    condition: 'WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 50',
    sql: 'SELECT id, order_code, status FROM seller_orders WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 50',
  },
  {
    id: 'wallet_tx_member_recent',
    area: 'orders_wallet',
    source: 'functions/api/admin/wallets/transactions.ts:175',
    table: 'wallet_transactions',
    condition: 'WHERE member_id = ? ORDER BY created_at DESC LIMIT 20',
    sql: "SELECT id, type, amount FROM wallet_transactions WHERE member_id = 'mem_sample' ORDER BY created_at DESC LIMIT 20",
  },
  {
    id: 'wallet_tx_admin_recent',
    area: 'orders_wallet',
    source: 'functions/api/admin/wallets/transactions.ts:177',
    table: 'wallet_transactions',
    condition: 'ORDER BY created_at DESC LIMIT 20',
    sql: 'SELECT id, type, amount FROM wallet_transactions ORDER BY created_at DESC LIMIT 20',
  },
  {
    id: 'security_logs_action_recent',
    area: 'audit_chat',
    source: 'functions/api/admin/audit-log.ts:80',
    table: 'security_logs',
    condition: "WHERE action = 'SELLER_AUTO_APPROVED' ORDER BY created_at DESC LIMIT 50",
    sql: "SELECT id, action, created_at FROM security_logs WHERE action = 'SELLER_AUTO_APPROVED' ORDER BY created_at DESC LIMIT 50",
  },
  {
    id: 'security_logs_all_recent',
    area: 'audit_chat',
    source: 'functions/api/admin/audit-log.ts:80',
    table: 'security_logs',
    condition: 'ORDER BY created_at DESC LIMIT 50',
    sql: 'SELECT id, action, created_at FROM security_logs ORDER BY created_at DESC LIMIT 50',
  },
  {
    id: 'chat_messages_rate_limit',
    area: 'audit_chat',
    source: 'functions/services/messaging_service.ts:1019',
    table: 'chat_messages',
    condition: "WHERE sender_member_id = ? AND message_type != 'SYSTEM' AND created_at >= ?",
    sql: "SELECT COUNT(*) as cnt FROM chat_messages WHERE sender_member_id = 'mem_sample' AND message_type != 'SYSTEM' AND created_at >= '2026-12-01T00:00:00Z'",
  },
  {
    id: 'chat_messages_idempotency',
    area: 'audit_chat',
    source: 'functions/services/messaging_service.ts:1003',
    table: 'chat_messages',
    condition: 'WHERE conversation_id = ? AND client_msg_id = ? LIMIT 1',
    sql: "SELECT * FROM chat_messages WHERE conversation_id = 'conv_sample' AND client_msg_id = 'msg_1' LIMIT 1",
  },
  {
    id: 'chat_conv_seller_channel',
    area: 'audit_chat',
    source: 'functions/services/messaging_service.ts:2009',
    table: 'chat_conversations',
    condition: "WHERE seller_id = ? AND channel_type = 'BUYER_SELLER' ORDER BY last_message_at DESC LIMIT 30",
    sql: "SELECT id, last_message_at FROM chat_conversations WHERE seller_id = 'sel_1796908804351_w5l85' AND channel_type = 'BUYER_SELLER' ORDER BY last_message_at DESC LIMIT 30",
  },
  {
    id: 'deal_hunter_vouchers_public_active',
    area: 'deal_hunter',
    source: 'functions/services/deal_hunter_service.ts:1850-1853',
    table: 'deal_hunter_vouchers',
    condition: 'WHERE is_active = 1 AND scope_seller_id IS NULL ORDER BY discount_value DESC LIMIT 100',
    sql: 'SELECT id, code, discount_value FROM deal_hunter_vouchers WHERE is_active = 1 AND scope_seller_id IS NULL ORDER BY discount_value DESC LIMIT 100',
  },
  {
    id: 'deal_hunter_offers_public_active',
    area: 'deal_hunter',
    source: 'functions/services/deal_hunter_service.ts:1271-1274',
    table: 'deal_hunter_curated_offers',
    condition: 'WHERE is_active = 1 AND scope_seller_id IS NULL ORDER BY listed_price_vnd ASC LIMIT 200',
    sql: 'SELECT id, title, listed_price_vnd FROM deal_hunter_curated_offers WHERE is_active = 1 AND scope_seller_id IS NULL ORDER BY listed_price_vnd ASC LIMIT 200',
  },
  {
    id: 'deal_hunter_clicks_admin_recent',
    area: 'deal_hunter',
    source: 'functions/api/admin/deal-hunter/conversions.ts:107-115',
    table: 'deal_hunter_clicks',
    condition: 'ORDER BY created_at DESC LIMIT 50',
    sql: 'SELECT click_code, input_platform, created_at FROM deal_hunter_clicks ORDER BY created_at DESC LIMIT 50',
  },
  {
    id: 'deal_hunter_conversions_admin_recent',
    area: 'deal_hunter',
    source: 'functions/api/admin/deal-hunter/conversions.ts:97-103',
    table: 'deal_hunter_conversions',
    condition: 'ORDER BY created_at DESC LIMIT 100',
    sql: 'SELECT id, provider, status, created_at FROM deal_hunter_conversions ORDER BY created_at DESC LIMIT 100',
  },
  {
    id: 'deal_hunter_conversions_buyer_recent',
    area: 'deal_hunter',
    source: 'functions/api/deal-hunter/my-cashback.ts:90-95',
    table: 'deal_hunter_conversions',
    condition: 'WHERE buyer_member_id = ? ORDER BY created_at DESC LIMIT 50',
    sql: "SELECT id, provider, buyer_cashback_core, status, created_at FROM deal_hunter_conversions WHERE buyer_member_id = 'mem_sample' ORDER BY created_at DESC LIMIT 50",
  },
];

export const LEGACY_GAMES_HOT_QUERIES = [
  {
    id: 'games_list_default',
    area: 'games_search',
    source: 'functions/api/games.ts:1542',
    table: 'games',
    condition: "WHERE is_active = 1 AND status ACTIVE/PUBLISHED ORDER BY last_code_at DESC, release_date DESC LIMIT 24",
    sql: "SELECT id, name, slug FROM games WHERE is_active = 1 AND (status IS NULL OR UPPER(status) IN ('ACTIVE', 'PUBLISHED')) ORDER BY last_code_at DESC, release_date DESC LIMIT 24 OFFSET 0",
  },
  {
    id: 'games_list_newest',
    area: 'games_search',
    source: 'functions/api/games.ts:1476',
    table: 'games',
    condition: "WHERE is_active = 1 AND status ACTIVE/PUBLISHED ORDER BY release_date DESC, last_code_at DESC LIMIT 24",
    sql: "SELECT id, name, slug FROM games WHERE is_active = 1 AND (status IS NULL OR UPPER(status) IN ('ACTIVE', 'PUBLISHED')) ORDER BY release_date DESC, last_code_at DESC LIMIT 24 OFFSET 0",
  },
  {
    id: 'games_list_rating',
    area: 'games_search',
    source: 'functions/api/games.ts:1484',
    table: 'games',
    condition: "WHERE is_active = 1 AND status ACTIVE/PUBLISHED ORDER BY rating DESC, active_codes_count DESC LIMIT 24",
    sql: "SELECT id, name, slug FROM games WHERE is_active = 1 AND (status IS NULL OR UPPER(status) IN ('ACTIVE', 'PUBLISHED')) ORDER BY rating DESC, active_codes_count DESC LIMIT 24 OFFSET 0",
  },
  {
    id: 'games_distinct_categories',
    area: 'games_search',
    source: 'functions/api/games.ts:1504',
    table: 'games',
    condition: "SELECT DISTINCT category WHERE is_active = 1 AND category != '' ORDER BY category ASC",
    sql: "SELECT DISTINCT category FROM games WHERE is_active = 1 AND (status IS NULL OR UPPER(status) IN ('ACTIVE', 'PUBLISHED')) AND category IS NOT NULL AND category != '' ORDER BY category ASC",
  },
];

export function classifyPlan(planLines) {
  let hasFullScan = false;
  let hasTempBtree = false;
  for (const rawLine of planLines) {
    const line = String(rawLine || '').trim();
    if (
      !/\bCONSTANT\s+ROW\b/i.test(line) &&
      !/\bSUBQUERY\b/i.test(line) &&
      /\bSCAN\b/i.test(line) &&
      !/\bUSING\s+(?:COVERING\s+)?INDEX\b/i.test(line)
    ) {
      hasFullScan = true;
    }
    if (/\bUSE\s+TEMP\s+B-TREE\b/i.test(line)) {
      hasTempBtree = true;
    }
  }
  if (hasFullScan) return 'FULL_SCAN';
  if (hasTempBtree) return 'TEMP_BTREE';
  return 'INDEX_OPTIMIZED';
}

function executeD1StatementsJson(statements) {
  const childEnv = { ...process.env };
  delete childEnv.CLOUDFLARE_API_TOKEN;
  const wranglerBin = path.join(ROOT_DIR, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  const allResults = [];

  // Execute in chunks of up to 12 statements via `--command=` (keeps CLI arg compact and returns multi-result JSON array)
  for (let offset = 0; offset < statements.length; offset += 12) {
    const chunk = statements.slice(offset, offset + 12);
    const singleLine = chunk.map((s) => String(s).replace(/\s+/g, ' ').trim()).join('; ') + ';';
    const res = spawnSync(
      process.execPath,
      [wranglerBin, 'd1', 'execute', '47webdanganh', '--remote', '-y', '--json', `--command=${singleLine}`],
      {
        cwd: ROOT_DIR,
        env: childEnv,
        encoding: 'utf8',
        timeout: 90000,
      }
    );
    if (res.status !== 0) {
      throw new Error(`wrangler d1 execute failed (exit=${res.status ?? 1}): ${res.stderr || res.stdout}`);
    }
    const raw = String(res.stdout || '').trim();
    const firstBracket = raw.indexOf('[');
    const lastBracket = raw.lastIndexOf(']');
    if (firstBracket < 0 || lastBracket <= firstBracket) {
      throw new Error(`Unexpected JSON output from wrangler d1 execute: ${raw.slice(0, 400)}`);
    }
    const parsed = JSON.parse(raw.slice(firstBracket, lastBracket + 1));
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    allResults.push(...arr);
  }
  return allResults;
}

function main() {
  const statements = [
    ...AUDITED_TABLES.map((t) => `SELECT '${t}' AS table_name, COUNT(*) AS cnt FROM ${t}`),
    ...HOT_QUERIES.map((q) => `EXPLAIN QUERY PLAN ${q.sql}`),
  ];

  const results = executeD1StatementsJson(statements);
  const expectedCount = AUDITED_TABLES.length + HOT_QUERIES.length;
  if (!Array.isArray(results) || results.length !== expectedCount) {
    throw new Error(`Expected ${expectedCount} result sets from D1, got ${Array.isArray(results) ? results.length : 'non-array'}`);
  }

  const rowCounts = {};
  for (let i = 0; i < AUDITED_TABLES.length; i += 1) {
    const t = AUDITED_TABLES[i];
    const row = results[i]?.results?.[0];
    rowCounts[t] = Number(row?.cnt ?? 0);
  }

  let fullScanCount = 0;
  let tempBtreeCount = 0;
  let indexOptimizedCount = 0;

  const queryReports = [];
  for (let i = 0; i < HOT_QUERIES.length; i += 1) {
    const q = HOT_QUERIES[i];
    const eqpRows = results[AUDITED_TABLES.length + i]?.results || [];
    const planLines = eqpRows.map((r) => String(r.detail || '')).filter(Boolean);
    const status = classifyPlan(planLines);
    if (status === 'FULL_SCAN') fullScanCount += 1;
    else if (status === 'TEMP_BTREE') tempBtreeCount += 1;
    else indexOptimizedCount += 1;

    queryReports.push({
      ...q,
      tableRows: rowCounts[q.table] ?? 0,
      status,
      plan: planLines.join(' | '),
      planLines,
    });
  }

  const lines = [];
  lines.push(`[HOT-QUERY-AUDIT] UTC=${new Date().toISOString()} DB=47webdanganh TOTAL_QUERIES=${HOT_QUERIES.length}`);
  lines.push(
    `TABLE_ROW_COUNTS=${JSON.stringify(rowCounts)}`
  );
  lines.push(
    `SUMMARY total=${HOT_QUERIES.length} FULL_SCAN=${fullScanCount} TEMP_BTREE=${tempBtreeCount} INDEX_OPTIMIZED=${indexOptimizedCount}`
  );
  lines.push('');
  for (const r of queryReports) {
    lines.push(`[${r.status}] ${r.id} | table=${r.table}(rows=${r.tableRows}) | source=${r.source} | plan="${r.plan}"`);
  }
  lines.push('');
  lines.push(`HOT_QUERY_AUDIT_JSON=${JSON.stringify({ total: HOT_QUERIES.length, fullScanCount, tempBtreeCount, indexOptimizedCount, rowCounts })}`);
  lines.push('HOT_QUERY_AUDIT_EXIT=0');

  const content = `${lines.join('\n')}\n`;
  if (OUT_PATH) {
    fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
    fs.writeFileSync(OUT_PATH, content, 'utf8');
  }
  console.log(content);
}

const isMainEntry =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMainEntry) {
  main();
}
