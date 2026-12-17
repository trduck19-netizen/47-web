/**
 * D1 Migration Applier & Verifier (Proactive Deploy Gate)
 *
 * Inspects PRAGMA table_info / sqlite_master / schema_migrations on Cloudflare D1
 * (either --local --persist-to=<dir> or --remote) in 3 fast batched Wrangler calls
 * and idempotently applies any missing DDL for Migration 0063_trust_reputation_system_v1.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  MIGRATION_0073_ID,
  buildMigration0073Statements,
} from '../functions/migrations/migration_0073_spec.mjs';

const args = process.argv.slice(2);
const isLocal = args.includes('--local');
const isVerifyOnly = args.includes('--verify-only');
const persistArg = args.find((a) => a.startsWith('--persist-to='));
const logOutArg = args.find((a) => a.startsWith('--log='));
const ROOT_DIR = process.cwd();

function redactSensitiveText(input) {
  return String(input || '')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/wcg_[a-z]+_[0-9a-f]{16,}/gi, 'wcg_[REDACTED]')
    .replace(/CLOUDFLARE_API_TOKEN\s*=\s*\S+/gi, 'CLOUDFLARE_API_TOKEN=[REDACTED]')
    .replace(/[A-Za-z0-9_-]{36,}/g, (m) => (/^[a-f0-9-]{36}$/i.test(m) ? m : '[REDACTED_TOKEN]'));
}

function extractWranglerErrorSummary(raw) {
  const clean = redactSensitiveText(raw);
  const codeMatches = Array.from(clean.matchAll(/\[code:\s*(\d+)\]/gi)).map((m) => m[1]);
  const uniqCodes = Array.from(new Set(codeMatches));
  const codeTag = uniqCodes.length > 0 ? `cf_codes=${uniqCodes.join(',')}` : 'cf_codes=none';
  const concise = clean
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('🪵'))
    .slice(0, 12)
    .join(' | ');
  return `${codeTag} | ${concise.slice(0, 600)}`;
}

function splitSqlStatementsPreservingOrder(rawSql) {
  const src = String(rawSql || '');
  const statements = [];
  let buf = '';
  let inSingle = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    const next = src[i + 1];
    if (!inSingle && ch === '-' && next === '-') {
      while (i < src.length && src[i] !== '\n') i += 1;
      buf += ' ';
      continue;
    }
    if (ch === "'") {
      buf += ch;
      if (inSingle && next === "'") {
        buf += next;
        i += 1;
      } else {
        inSingle = !inSingle;
      }
      continue;
    }
    if (!inSingle && ch === ';') {
      const cleaned = buf.replace(/\s+/g, ' ').trim();
      if (cleaned) statements.push(`${cleaned};`);
      buf = '';
      continue;
    }
    buf += ch;
  }
  const tail = buf.replace(/\s+/g, ' ').trim();
  if (tail) statements.push(`${tail};`);
  return statements;
}

function packSqlStatementChunks(statements, maxChars = 6000) {
  const chunks = [];
  let current = '';
  for (const stmt of statements) {
    if (!current) {
      current = stmt;
    } else if (current.length + 1 + stmt.length <= maxChars) {
      current = `${current} ${stmt}`;
    } else {
      chunks.push(current);
      current = stmt;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function runWranglerD1(wranglerBin, wranglerArgs) {
  // Invoke node directly on wrangler.js (bypassing Windows cmd.exe 8,191-char command limit & npx shim).
  const res = fs.existsSync(wranglerBin)
    ? spawnSync(process.execPath, [wranglerBin, ...wranglerArgs], {
        cwd: ROOT_DIR,
        encoding: 'utf8',
        timeout: 60000,
      })
    : process.platform === 'win32'
      ? spawnSync('cmd', ['/c', 'npx', '-y', 'wrangler', ...wranglerArgs], {
          cwd: ROOT_DIR,
          encoding: 'utf8',
          timeout: 60000,
        })
      : spawnSync('npx', ['-y', 'wrangler', ...wranglerArgs], {
          cwd: ROOT_DIR,
          encoding: 'utf8',
          timeout: 60000,
        });

  if (res.status !== 0) {
    const summary = extractWranglerErrorSummary(`${res.stderr || ''}\n${res.stdout || ''}`);
    throw new Error(`D1 execute failed (exit=${res.status ?? 1}): ${summary}`);
  }
  return res;
}

function parseWranglerJsonOutput(stdoutRaw) {
  const stdout = String(stdoutRaw || '').trim();
  const idx = stdout.indexOf('[');
  const lastIdx = stdout.lastIndexOf(']');
  const jsonSlice = idx >= 0 && lastIdx > idx ? stdout.slice(idx, lastIdx + 1) : stdout;
  const parsed = JSON.parse(jsonSlice);
  return Array.isArray(parsed) ? parsed : [parsed];
}

function executeD1Batch({ sql, filePath }) {
  const wranglerBin = path.join(ROOT_DIR, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  const baseArgs = ['d1', 'execute', '47webdanganh'];
  if (isLocal) {
    baseArgs.push('--local');
    if (persistArg) baseArgs.push(persistArg);
  } else {
    baseArgs.push('--remote');
  }
  baseArgs.push('-y', '--json');

  let tempSpillDir = '';
  const singleLine = filePath ? '' : String(sql || '').replace(/\s+/g, ' ').trim();
  // Note: Cloudflare D1 `--remote --file` uses the `/import` endpoint which omits per-statement SELECT/PRAGMA
  // result rows. Only spill read batches to `--file=` in `--local` mode; in `--remote` mode, split large
  // read batches into ordered `--command=` chunks (<= 6000 chars) so positional results match 1:1.
  const useLocalTempSpill = isLocal && !filePath && singleLine.length > 3500;
  try {
    if (filePath) {
      runWranglerD1(wranglerBin, [...baseArgs, `--file=${filePath}`]);
      // Explicit write file imports can emit progress lines even with --json. The caller verifies the schema separately.
      return;
    }

    if (useLocalTempSpill) {
      tempSpillDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wcg-d1-cmd-'));
      const spillFile = path.join(tempSpillDir, 'batch.sql');
      fs.writeFileSync(spillFile, `${String(sql || '').trim()}\n`, 'utf8');
      const res = runWranglerD1(wranglerBin, [...baseArgs, `--file=${spillFile}`]);
      return parseWranglerJsonOutput(res.stdout);
    }

    if (!isLocal && singleLine.length > 6000) {
      const statements = splitSqlStatementsPreservingOrder(sql);
      const chunks = packSqlStatementChunks(statements, 6000);
      const combined = [];
      for (const chunk of chunks) {
        const res = runWranglerD1(wranglerBin, [...baseArgs, `--command=${chunk}`]);
        combined.push(...parseWranglerJsonOutput(res.stdout));
      }
      return combined;
    }

    const res = runWranglerD1(wranglerBin, [...baseArgs, `--command=${singleLine}`]);
    return parseWranglerJsonOutput(res.stdout);
  } finally {
    if (tempSpillDir) {
      try {
        fs.rmSync(tempSpillDir, { recursive: true, force: true });
      } catch {}
    }
  }
}

function writeD1LogFile(lines) {
  const resolvedLogTarget =
    process.env.D1_MIGRATE_LOG_PATH !== undefined
      ? process.env.D1_MIGRATE_LOG_PATH
      : logOutArg
        ? logOutArg.slice('--log='.length)
        : '';
  if (resolvedLogTarget) {
    const outPath = path.resolve(ROOT_DIR, resolvedLogTarget);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${lines.join('\n')}\n`, 'utf8');
  }
}

function main() {
  const lines = [];
  const log = (msg) => {
    console.log(msg);
    lines.push(msg);
  };

  log(`[D1-MIGRATE-VERIFY] Mode=${isLocal ? 'LOCAL' : 'REMOTE'} VerifyOnly=${isVerifyOnly} UTC=${new Date().toISOString()}`);
  try {

  // 1. Inspect current schema in a single D1 call
  const inspectRes = executeD1Batch({
    sql: `
      CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, executed_at TEXT DEFAULT (datetime('now')));
      SELECT name FROM sqlite_master WHERE type = 'table';
      PRAGMA table_info(members);
      PRAGMA table_info(sellers);
      PRAGMA table_info(vouchers);
      PRAGMA table_info(voucher_redemptions);
      PRAGMA table_info(seller_vouchers);
      PRAGMA table_info(seller_orders);
      PRAGMA table_info(seller_parent_orders);
      SELECT
        MAX(CASE WHEN id = '0065_digital_voucher_ecosystem_v1' THEN 1 ELSE 0 END) AS has_0065,
        MAX(CASE WHEN id = '${MIGRATION_0073_ID}' THEN 1 ELSE 0 END) AS has_0073,
        MAX(CASE WHEN id = '0084_deal_hunter_multi_platform_v1' THEN 1 ELSE 0 END) AS has_0084,
        MAX(CASE WHEN id = '0086_hot_query_composite_indexes' THEN 1 ELSE 0 END) AS has_0086,
        MAX(CASE WHEN id = '0087_audit_hot_indexes_v1' THEN 1 ELSE 0 END) AS has_0087,
        MAX(CASE WHEN id = '0088_business_logic_hardening_v1' THEN 1 ELSE 0 END) AS has_0088,
        MAX(CASE WHEN id = '0089_seller_quotas_and_promo_extension_v1' THEN 1 ELSE 0 END) AS has_0089,
        MAX(CASE WHEN id = '0090_platform_wallet_kill_switch_v1' THEN 1 ELSE 0 END) AS has_0090,
        MAX(CASE WHEN id = '0091_seller_crypto_and_alipay_gateways_v1' THEN 1 ELSE 0 END) AS has_0091,
        MAX(CASE WHEN id = '0092_intershop_affiliate_direct_settlement_v1' THEN 1 ELSE 0 END) AS has_0092,
        MAX(CASE WHEN id = '0093_lane1_mcp_trust_gate_v1' THEN 1 ELSE 0 END) AS has_0093,
        MAX(CASE WHEN id = '0094_lane2_external_link_products' THEN 1 ELSE 0 END) AS has_0094,
        MAX(CASE WHEN id = '0095_lane3_buyer_bounty_board' THEN 1 ELSE 0 END) AS has_0095,
        MAX(CASE WHEN id = '0096_ch3_x402_direct_passkeys_trust_v1' THEN 1 ELSE 0 END) AS has_0096,
        MAX(CASE WHEN id = '0097_ch4_3_auto_rfq_v1' THEN 1 ELSE 0 END) AS has_0097,
        MAX(CASE WHEN id = '0098_ch4_5_seller_remote_mcp_v1' THEN 1 ELSE 0 END) AS has_0098,
        MAX(CASE WHEN id = '0099_ch5_1_r2_digital_delivery_v1' THEN 1 ELSE 0 END) AS has_0099,
        MAX(CASE WHEN id = '0100_ch5_2_license_contract_sla_v1' THEN 1 ELSE 0 END) AS has_0100,
        MAX(CASE WHEN id = '0101_ch5_3_hybrid_search_zero_results_v1' THEN 1 ELSE 0 END) AS has_0101,
        MAX(CASE WHEN id = '0102_ch5_4_agent_hitl_approvals_v1' THEN 1 ELSE 0 END) AS has_0102,
        MAX(CASE WHEN id = '0103_ch7_1_product_trials_v1' THEN 1 ELSE 0 END) AS has_0103,
        MAX(CASE WHEN id = '0104_ch7_4_web_push_subscriptions_v1' THEN 1 ELSE 0 END) AS has_0104,
        MAX(CASE WHEN id = '0105_ch7_5_seller_pro_saas_v1' THEN 1 ELSE 0 END) AS has_0105,
        MAX(CASE WHEN id = '0106_seller_discord_bot_dual_mode_v1' THEN 1 ELSE 0 END) AS has_0106,
        MAX(CASE WHEN id = '0107_api_key_device_limit_v1' THEN 1 ELSE 0 END) AS has_0107,
        MAX(CASE WHEN id = '0108_universal_qr_payment_core_v1' THEN 1 ELSE 0 END) AS has_0108,
        MAX(CASE WHEN id = '0109_digital_categories_and_payment_country_v1' THEN 1 ELSE 0 END) AS has_0109,
        MAX(CASE WHEN id = '0110_seller_payment_guarantee_policy_v1' THEN 1 ELSE 0 END) AS has_0110,
        MAX(CASE WHEN id = '0111_ch10b_autoshop_and_sourcing_bot_v1' THEN 1 ELSE 0 END) AS has_0111,
        MAX(CASE WHEN id = '0112_perf_indexes_and_x402_unique_v1' THEN 1 ELSE 0 END) AS has_0112,
        MAX(CASE WHEN id = '0113_seller_event_webhooks_v1' THEN 1 ELSE 0 END) AS has_0113,
        MAX(CASE WHEN id = '0114_seller_telegram_bot_6lang_and_checkout' THEN 1 ELSE 0 END) AS has_0114,
        MAX(CASE WHEN id = '0115_product_warranty_policy_and_guide' THEN 1 ELSE 0 END) AS has_0115
      FROM schema_migrations;
      PRAGMA table_info(scam_identifier_reports);
      PRAGMA table_info(scam_sync_state);
      PRAGMA table_info(risk_admin_overrides);
      PRAGMA table_info(shop_risk_assessments);
      PRAGMA table_info(scam_expire_recompute_jobs);
      PRAGMA table_info(sponsored_campaigns);
      PRAGMA table_info(seller_core_payment_attempts);
      PRAGMA table_info(seller_telegram_customers);
      PRAGMA table_info(ai_automation_logs);
      SELECT name FROM sqlite_master WHERE type = 'index';
      PRAGMA table_info(inventory_codes);
      PRAGMA table_info(seller_sepay_configs);
      PRAGMA table_info(games);
      PRAGMA table_info(store_products);
      PRAGMA table_info(products);
      PRAGMA table_info(seller_products);
      PRAGMA table_info(orders);
      PRAGMA table_info(wallet_transactions);
      PRAGMA table_info(security_logs);
      PRAGMA table_info(chat_messages);
      PRAGMA table_info(chat_conversations);
      PRAGMA table_info(deal_hunter_vouchers);
      PRAGMA table_info(deal_hunter_curated_offers);
      PRAGMA table_info(deal_hunter_clicks);
      PRAGMA table_info(deal_hunter_conversions);
      PRAGMA table_info(seller_momo_transactions);
      PRAGMA table_info(seller_affiliate_partnerships);
      PRAGMA table_info(seller_affiliate_settlements);
      PRAGMA table_info(seller_crypto_config);
      PRAGMA table_info(user_ai_api_keys);
      PRAGMA table_info(seller_disputes);
      PRAGMA table_info(seller_product_digital_configs);
      PRAGMA table_info(sponsored_ad_vouchers);
      PRAGMA table_info(seller_api_keys);
      SELECT id FROM schema_migrations;
      PRAGMA table_info(seller_sourcing_candidates);
      PRAGMA table_info(seller_telegram_bots);
      PRAGMA table_info(seller_telegram_stock_watches);
    `,
  });

  const tableSet = new Set((inspectRes[1]?.results || []).map((r) => String(r.name || '')));
  if (!tableSet.has('members')) {
    throw new Error('Core table members does not exist yet in target D1.');
  }

  const memberCols = new Set((inspectRes[2]?.results || []).map((r) => String(r.name || '')));
  const sellerCols = new Set((inspectRes[3]?.results || []).map((r) => String(r.name || '')));
  const voucherCols = new Set((inspectRes[4]?.results || []).map((r) => String(r.name || '')));
  const vrCols = new Set((inspectRes[5]?.results || []).map((r) => String(r.name || '')));
  const svCols = new Set((inspectRes[6]?.results || []).map((r) => String(r.name || '')));
  const soCols = new Set((inspectRes[7]?.results || []).map((r) => String(r.name || '')));
  const spoCols = new Set((inspectRes[8]?.results || []).map((r) => String(r.name || '')));
  const alreadyHas0065 = Number(inspectRes[9]?.results?.[0]?.has_0065 || 0) === 1;
  const alreadyHas0073 = Number(inspectRes[9]?.results?.[0]?.has_0073 || 0) === 1;
  const alreadyHas0084 = Number(inspectRes[9]?.results?.[0]?.has_0084 || 0) === 1;
  const alreadyHas0086 = Number(inspectRes[9]?.results?.[0]?.has_0086 || 0) === 1;
  const alreadyHas0087 = Number(inspectRes[9]?.results?.[0]?.has_0087 || 0) === 1;
  const alreadyHas0088 = Number(inspectRes[9]?.results?.[0]?.has_0088 || 0) === 1;
  const alreadyHas0089 = Number(inspectRes[9]?.results?.[0]?.has_0089 || 0) === 1;
  const alreadyHas0090 = Number(inspectRes[9]?.results?.[0]?.has_0090 || 0) === 1;
  const alreadyHas0091 = Number(inspectRes[9]?.results?.[0]?.has_0091 || 0) === 1;
  const alreadyHas0092 = Number(inspectRes[9]?.results?.[0]?.has_0092 || 0) === 1;
  const alreadyHas0093 = Number(inspectRes[9]?.results?.[0]?.has_0093 || 0) === 1;
  const alreadyHas0094 = Number(inspectRes[9]?.results?.[0]?.has_0094 || 0) === 1;
  const alreadyHas0095 = Number(inspectRes[9]?.results?.[0]?.has_0095 || 0) === 1;
  const alreadyHas0096 = Number(inspectRes[9]?.results?.[0]?.has_0096 || 0) === 1;
  const alreadyHas0097 = Number(inspectRes[9]?.results?.[0]?.has_0097 || 0) === 1;
  const alreadyHas0098 = Number(inspectRes[9]?.results?.[0]?.has_0098 || 0) === 1;
  const alreadyHas0099 = Number(inspectRes[9]?.results?.[0]?.has_0099 || 0) === 1;
  const alreadyHas0100 = Number(inspectRes[9]?.results?.[0]?.has_0100 || 0) === 1;
  const alreadyHas0101 = Number(inspectRes[9]?.results?.[0]?.has_0101 || 0) === 1;
  const alreadyHas0102 = Number(inspectRes[9]?.results?.[0]?.has_0102 || 0) === 1;
  const alreadyHas0103 = Number(inspectRes[9]?.results?.[0]?.has_0103 || 0) === 1;
  const alreadyHas0104 = Number(inspectRes[9]?.results?.[0]?.has_0104 || 0) === 1;
  const alreadyHas0105 = Number(inspectRes[9]?.results?.[0]?.has_0105 || 0) === 1;
  const alreadyHas0106 = Number(inspectRes[9]?.results?.[0]?.has_0106 || 0) === 1;
  const alreadyHas0107 = Number(inspectRes[9]?.results?.[0]?.has_0107 || 0) === 1;
  const alreadyHas0108 = Number(inspectRes[9]?.results?.[0]?.has_0108 || 0) === 1;
  const alreadyHas0109 = Number(inspectRes[9]?.results?.[0]?.has_0109 || 0) === 1;
  const alreadyHas0110 = Number(inspectRes[9]?.results?.[0]?.has_0110 || 0) === 1;
  const alreadyHas0111 = Number(inspectRes[9]?.results?.[0]?.has_0111 || 0) === 1;
  const alreadyHas0112 = Number(inspectRes[9]?.results?.[0]?.has_0112 || 0) === 1;
  const alreadyHas0113 = Number(inspectRes[9]?.results?.[0]?.has_0113 || 0) === 1;
  const alreadyHas0114 = Number(inspectRes[9]?.results?.[0]?.has_0114 || 0) === 1;
  const alreadyHas0115 = Number(inspectRes[9]?.results?.[0]?.has_0115 || 0) === 1;
  const sirCols = new Set((inspectRes[10]?.results || []).map((r) => String(r.name || '')));
  const sssCols = new Set((inspectRes[11]?.results || []).map((r) => String(r.name || '')));
  const raoCols = new Set((inspectRes[12]?.results || []).map((r) => String(r.name || '')));
  const sraCols = new Set((inspectRes[13]?.results || []).map((r) => String(r.name || '')));
  const serjCols = new Set((inspectRes[14]?.results || []).map((r) => String(r.name || '')));
  const spCampCols = new Set((inspectRes[15]?.results || []).map((r) => String(r.name || '')));
  const corePayAttemptCols = new Set((inspectRes[16]?.results || []).map((r) => String(r.name || '')));
  const stcCols = new Set((inspectRes[17]?.results || []).map((r) => String(r.name || '')));
  const aiLogCols = new Set((inspectRes[18]?.results || []).map((r) => String(r.name || '')));
  const existingIndexSet = new Set((inspectRes[19]?.results || []).map((r) => String(r.name || '')));
  const tableCols0086 = {
    inventory_codes: new Set((inspectRes[20]?.results || []).map((r) => String(r.name || ''))),
    seller_sepay_configs: new Set((inspectRes[21]?.results || []).map((r) => String(r.name || ''))),
    games: new Set((inspectRes[22]?.results || []).map((r) => String(r.name || ''))),
    store_products: new Set((inspectRes[23]?.results || []).map((r) => String(r.name || ''))),
    products: new Set((inspectRes[24]?.results || []).map((r) => String(r.name || ''))),
    sellers: new Set(sellerCols),
    seller_products: new Set((inspectRes[25]?.results || []).map((r) => String(r.name || ''))),
    orders: new Set((inspectRes[26]?.results || []).map((r) => String(r.name || ''))),
    seller_orders: new Set(soCols),
    wallet_transactions: new Set((inspectRes[27]?.results || []).map((r) => String(r.name || ''))),
    security_logs: new Set((inspectRes[28]?.results || []).map((r) => String(r.name || ''))),
    chat_messages: new Set((inspectRes[29]?.results || []).map((r) => String(r.name || ''))),
    chat_conversations: new Set((inspectRes[30]?.results || []).map((r) => String(r.name || ''))),
    deal_hunter_vouchers: new Set((inspectRes[31]?.results || []).map((r) => String(r.name || ''))),
    deal_hunter_curated_offers: new Set((inspectRes[32]?.results || []).map((r) => String(r.name || ''))),
    deal_hunter_clicks: new Set((inspectRes[33]?.results || []).map((r) => String(r.name || ''))),
    deal_hunter_conversions: new Set((inspectRes[34]?.results || []).map((r) => String(r.name || ''))),
  };
  const smtCols = new Set((inspectRes[35]?.results || []).map((r) => String(r.name || '')));
  const sapCols = new Set((inspectRes[36]?.results || []).map((r) => String(r.name || '')));
  const sasCols = new Set((inspectRes[37]?.results || []).map((r) => String(r.name || '')));
  const sccCols = new Set((inspectRes[38]?.results || []).map((r) => String(r.name || '')));
  const uakCols = new Set((inspectRes[39]?.results || []).map((r) => String(r.name || '')));
  const sdCols = new Set((inspectRes[40]?.results || []).map((r) => String(r.name || '')));
  const spdcCols = new Set((inspectRes[41]?.results || []).map((r) => String(r.name || '')));
  const savCols = new Set((inspectRes[42]?.results || []).map((r) => String(r.name || '')));
  const sakCols = new Set((inspectRes[43]?.results || []).map((r) => String(r.name || '')));
  const appliedMigrationSet = new Set((inspectRes[44]?.results || []).map((r) => String(r.id || '')));
  const sscCols = new Set((inspectRes[45]?.results || []).map((r) => String(r.name || '')));
  const stbCols = new Set((inspectRes[46]?.results || []).map((r) => String(r.name || '')));
  const stswCols = new Set((inspectRes[47]?.results || []).map((r) => String(r.name || '')));
  const statementsToApply = [];

  if (!memberCols.has('trust_score')) {
    statementsToApply.push(`ALTER TABLE members ADD COLUMN trust_score INTEGER NOT NULL DEFAULT 70;`);
  }
  if (!memberCols.has('trust_updated_at')) {
    statementsToApply.push(`ALTER TABLE members ADD COLUMN trust_updated_at TEXT NOT NULL DEFAULT '';`);
  }
  if (tableSet.has('sellers') && !sellerCols.has('reputation_updated_at')) {
    statementsToApply.push(`ALTER TABLE sellers ADD COLUMN reputation_updated_at TEXT NOT NULL DEFAULT '';`);
  }
  if (tableSet.has('sellers') && !sellerCols.has('holiday_opt_in')) {
    statementsToApply.push(`ALTER TABLE sellers ADD COLUMN holiday_opt_in INTEGER NOT NULL DEFAULT 0;`);
  }
  if (tableSet.has('sellers') && !sellerCols.has('holiday_fx_enabled')) {
    statementsToApply.push(`ALTER TABLE sellers ADD COLUMN holiday_fx_enabled INTEGER NOT NULL DEFAULT 1;`);
  }
  if (tableSet.has('sellers') && !sellerCols.has('holiday_preset')) {
    statementsToApply.push(`ALTER TABLE sellers ADD COLUMN holiday_preset TEXT NOT NULL DEFAULT '';`);
  }
  if (!tableSet.has('trust_score_logs')) {
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS trust_score_logs (
      id TEXT PRIMARY KEY,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      delta INTEGER NOT NULL,
      score_before INTEGER NOT NULL,
      score_after INTEGER NOT NULL,
      reason_code TEXT NOT NULL,
      reason_text TEXT NOT NULL DEFAULT '',
      counterparty_id TEXT NOT NULL DEFAULT '',
      ref_type TEXT DEFAULT NULL,
      ref_id TEXT DEFAULT NULL,
      actor_id TEXT DEFAULT NULL,
      idempotency_key TEXT UNIQUE DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`);
  }
  statementsToApply.push(
    `CREATE INDEX IF NOT EXISTS idx_tsl_entity_time ON trust_score_logs(entity_type, entity_id, created_at DESC);`,
    `CREATE INDEX IF NOT EXISTS idx_tsl_pair_cap ON trust_score_logs(entity_type, entity_id, counterparty_id, reason_code, created_at);`
  );

  // Migration 0065: Digital-First Voucher Ecosystem DDL
  if (tableSet.has('vouchers')) {
    const voucherAlterList = [
      ['title', 'ALTER TABLE vouchers ADD COLUMN title TEXT DEFAULT NULL;'],
      ['description', 'ALTER TABLE vouchers ADD COLUMN description TEXT DEFAULT NULL;'],
      ['scope_type', "ALTER TABLE vouchers ADD COLUMN scope_type TEXT NOT NULL DEFAULT 'digital_only';"],
      ['target_category', 'ALTER TABLE vouchers ADD COLUMN target_category TEXT DEFAULT NULL;'],
      ['per_user_limit', 'ALTER TABLE vouchers ADD COLUMN per_user_limit INTEGER NOT NULL DEFAULT 1;'],
      ['badge_text', 'ALTER TABLE vouchers ADD COLUMN badge_text TEXT DEFAULT NULL;'],
      ['updated_at', 'ALTER TABLE vouchers ADD COLUMN updated_at TEXT DEFAULT NULL;'],
    ];
    for (const [col, ddl] of voucherAlterList) {
      if (!voucherCols.has(col)) statementsToApply.push(ddl);
    }
  }
  if (!tableSet.has('voucher_redemptions')) {
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS voucher_redemptions (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      code TEXT NOT NULL,
      member_id TEXT,
      discount_amount INTEGER DEFAULT 0,
      voucher_id TEXT DEFAULT NULL,
      slot_no INTEGER NOT NULL DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(order_id, code)
    );`);
  } else {
    if (!vrCols.has('voucher_id')) statementsToApply.push('ALTER TABLE voucher_redemptions ADD COLUMN voucher_id TEXT DEFAULT NULL;');
    if (!vrCols.has('slot_no')) statementsToApply.push('ALTER TABLE voucher_redemptions ADD COLUMN slot_no INTEGER NOT NULL DEFAULT 1;');
  }
  statementsToApply.push(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_vr_voucher_member_slot ON voucher_redemptions(voucher_id, member_id, slot_no) WHERE voucher_id IS NOT NULL AND member_id IS NOT NULL;`
  );

  if (!tableSet.has('platform_voucher_ledger')) {
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS platform_voucher_ledger (
      id TEXT PRIMARY KEY,
      voucher_id TEXT NOT NULL,
      voucher_code TEXT NOT NULL,
      order_id TEXT NOT NULL,
      parent_order_id TEXT DEFAULT NULL,
      order_table TEXT NOT NULL DEFAULT 'orders',
      buyer_member_id TEXT DEFAULT NULL,
      seller_id TEXT DEFAULT NULL,
      platform_discount_core INTEGER NOT NULL,
      gross_amount_core INTEGER NOT NULL,
      net_amount_core INTEGER NOT NULL,
      note TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`);
  }
  statementsToApply.push(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_pvl_order_voucher ON platform_voucher_ledger(order_id, voucher_code);`,
    `CREATE INDEX IF NOT EXISTS idx_pvl_voucher_time ON platform_voucher_ledger(voucher_id, created_at DESC);`
  );

  if (tableSet.has('seller_vouchers')) {
    const svAlterList = [
      ['admin_status', "ALTER TABLE seller_vouchers ADD COLUMN admin_status TEXT NOT NULL DEFAULT 'PENDING';"],
      ['admin_note', 'ALTER TABLE seller_vouchers ADD COLUMN admin_note TEXT DEFAULT NULL;'],
      ['reviewed_at', 'ALTER TABLE seller_vouchers ADD COLUMN reviewed_at TEXT DEFAULT NULL;'],
      ['reviewed_by', 'ALTER TABLE seller_vouchers ADD COLUMN reviewed_by TEXT DEFAULT NULL;'],
      ['is_featured_on_mall', 'ALTER TABLE seller_vouchers ADD COLUMN is_featured_on_mall INTEGER NOT NULL DEFAULT 0;'],
      ['starts_at', 'ALTER TABLE seller_vouchers ADD COLUMN starts_at TEXT DEFAULT NULL;'],
      ['description', 'ALTER TABLE seller_vouchers ADD COLUMN description TEXT DEFAULT NULL;'],
      ['per_user_limit', 'ALTER TABLE seller_vouchers ADD COLUMN per_user_limit INTEGER NOT NULL DEFAULT 1;'],
      ['min_qty', 'ALTER TABLE seller_vouchers ADD COLUMN min_qty INTEGER NOT NULL DEFAULT 1;'],
      ['first_shop_order_only', 'ALTER TABLE seller_vouchers ADD COLUMN first_shop_order_only INTEGER NOT NULL DEFAULT 0;'],
      ['scope_mode', "ALTER TABLE seller_vouchers ADD COLUMN scope_mode TEXT NOT NULL DEFAULT 'ALL_SHOP';"],
      ['target_product_ids_json', 'ALTER TABLE seller_vouchers ADD COLUMN target_product_ids_json TEXT DEFAULT NULL;'],
      ['target_shop_category', 'ALTER TABLE seller_vouchers ADD COLUMN target_shop_category TEXT DEFAULT NULL;'],
      ['is_public', 'ALTER TABLE seller_vouchers ADD COLUMN is_public INTEGER NOT NULL DEFAULT 1;'],
      ['updated_at', 'ALTER TABLE seller_vouchers ADD COLUMN updated_at TEXT DEFAULT NULL;'],
    ];
    for (const [col, ddl] of svAlterList) {
      if (!svCols.has(col)) statementsToApply.push(ddl);
    }
  }
  if (!tableSet.has('seller_voucher_redemptions')) {
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS seller_voucher_redemptions (
      id TEXT PRIMARY KEY,
      voucher_id TEXT NOT NULL,
      voucher_code TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      member_id TEXT NOT NULL,
      order_id TEXT NOT NULL,
      parent_order_id TEXT DEFAULT NULL,
      discount_core INTEGER NOT NULL DEFAULT 0,
      slot_no INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`);
  }
  statementsToApply.push(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_svr_voucher_member_slot ON seller_voucher_redemptions(voucher_id, member_id, slot_no) WHERE status = 'ACTIVE';`,
    `CREATE INDEX IF NOT EXISTS idx_svr_order ON seller_voucher_redemptions(order_id);`
  );

  if (tableSet.has('seller_orders')) {
    if (!soCols.has('platform_voucher_code')) statementsToApply.push('ALTER TABLE seller_orders ADD COLUMN platform_voucher_code TEXT DEFAULT NULL;');
    if (!soCols.has('platform_discount_core')) statementsToApply.push('ALTER TABLE seller_orders ADD COLUMN platform_discount_core INTEGER NOT NULL DEFAULT 0;');
  }
  if (tableSet.has('seller_parent_orders')) {
    if (!spoCols.has('platform_voucher_code')) statementsToApply.push('ALTER TABLE seller_parent_orders ADD COLUMN platform_voucher_code TEXT DEFAULT NULL;');
    if (!spoCols.has('platform_discount_core')) statementsToApply.push('ALTER TABLE seller_parent_orders ADD COLUMN platform_discount_core INTEGER NOT NULL DEFAULT 0;');
  }

  // Migration 0066: Seller MoMo Gateway DDL
  if (!tableSet.has('seller_momo_config')) {
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS seller_momo_config (
      seller_id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL,
      partner_code TEXT NOT NULL DEFAULT '',
      access_key_encrypted TEXT DEFAULT NULL,
      access_key_prefix TEXT DEFAULT NULL,
      secret_key_encrypted TEXT DEFAULT NULL,
      secret_key_prefix TEXT DEFAULT NULL,
      webhook_secret_hash TEXT DEFAULT NULL,
      environment TEXT NOT NULL DEFAULT 'sandbox',
      is_active INTEGER NOT NULL DEFAULT 0,
      admin_locked INTEGER NOT NULL DEFAULT 0,
      admin_lock_reason TEXT DEFAULT NULL,
      connection_verified INTEGER NOT NULL DEFAULT 0,
      last_verified_at TEXT DEFAULT NULL,
      last_webhook_at TEXT DEFAULT NULL,
      unauth_fail_count_1h INTEGER NOT NULL DEFAULT 0,
      unauth_fail_window_started_at TEXT DEFAULT NULL,
      fee_debt_core INTEGER NOT NULL DEFAULT 0,
      total_orders INTEGER NOT NULL DEFAULT 0,
      total_volume_vnd INTEGER NOT NULL DEFAULT 0,
      total_fee_vnd INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`);
  }
  if (!tableSet.has('seller_momo_transactions')) {
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS seller_momo_transactions (
      id TEXT PRIMARY KEY,
      order_id TEXT DEFAULT NULL,
      parent_order_id TEXT DEFAULT NULL,
      shop_id TEXT NOT NULL,
      buyer_member_id TEXT DEFAULT NULL,
      amount_vnd INTEGER NOT NULL DEFAULT 0,
      gateway_trans_id TEXT NOT NULL,
      request_id TEXT DEFAULT NULL,
      pay_type TEXT DEFAULT NULL,
      gateway_fee_vnd INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING',
      exception_code TEXT DEFAULT NULL,
      raw_payload_hash TEXT DEFAULT NULL,
      seller_resolution_note TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`);
  }
  statementsToApply.push(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_smt_gateway_trans_id ON seller_momo_transactions(gateway_trans_id);',
    'CREATE INDEX IF NOT EXISTS idx_smt_shop_time ON seller_momo_transactions(shop_id, created_at DESC);',
    'CREATE INDEX IF NOT EXISTS idx_smt_order ON seller_momo_transactions(order_id);',
    `CREATE TABLE IF NOT EXISTS seller_momo_payment_sessions (
      session_key TEXT PRIMARY KEY,
      parent_order_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      order_ref TEXT NOT NULL,
      amount_vnd INTEGER NOT NULL DEFAULT 0,
      pay_url TEXT NOT NULL,
      qr_code_url TEXT DEFAULT NULL,
      deeplink TEXT DEFAULT NULL,
      request_id TEXT DEFAULT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    'CREATE INDEX IF NOT EXISTS idx_smps_expires ON seller_momo_payment_sessions(expires_at);',
    `CREATE TABLE IF NOT EXISTS ai_automation_logs (
      id TEXT PRIMARY KEY,
      module TEXT NOT NULL,
      target_id TEXT NOT NULL,
      actor_id TEXT DEFAULT NULL,
      model TEXT NOT NULL DEFAULT 'rule_engine',
      score INTEGER NOT NULL DEFAULT 0,
      decision TEXT NOT NULL,
      escalated INTEGER NOT NULL DEFAULT 0,
      summary_vi TEXT DEFAULT NULL,
      summary_en TEXT DEFAULT NULL,
      policy_flags TEXT DEFAULT NULL,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      trace_id TEXT DEFAULT NULL,
      prompt_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      cached_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      input_snapshot TEXT DEFAULT NULL,
      output_snapshot TEXT DEFAULT NULL,
      guardrail_flags TEXT DEFAULT NULL,
      http_status INTEGER NOT NULL DEFAULT 200,
      routing_tier TEXT DEFAULT NULL,
      tools_used TEXT DEFAULT NULL,
      rag_sources TEXT DEFAULT NULL,
      cache_mode TEXT DEFAULT NULL
    );`,
    'CREATE INDEX IF NOT EXISTS idx_ai_logs_module_created ON ai_automation_logs(module, created_at DESC);',
    'CREATE INDEX IF NOT EXISTS idx_ai_logs_target ON ai_automation_logs(target_id, created_at DESC);',
    `CREATE TABLE IF NOT EXISTS scam_identifier_reports (
      id TEXT PRIMARY KEY,
      id_hash TEXT NOT NULL,
      id_type TEXT NOT NULL,
      source TEXT NOT NULL,
      raw_preview TEXT DEFAULT NULL,
      bank_bin TEXT DEFAULT NULL,
      report_count INTEGER NOT NULL DEFAULT 1,
      severity TEXT NOT NULL DEFAULT 'COMMUNITY',
      is_official INTEGER NOT NULL DEFAULT 0,
      hash_version INTEGER NOT NULL DEFAULT 1,
      last_reported_at TEXT NOT NULL,
      first_seen_at TEXT DEFAULT NULL,
      last_synced_at TEXT DEFAULT NULL,
      last_sync_run_id TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'REPORTED',
      expire_audit_id TEXT DEFAULT NULL,
      expired_at TEXT DEFAULT NULL,
      expired_by TEXT DEFAULT NULL,
      expire_reason TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(id_hash, id_type, source)
    );`,
    'CREATE INDEX IF NOT EXISTS idx_sir_hash_type ON scam_identifier_reports(id_hash, id_type);',
    `CREATE TABLE IF NOT EXISTS shop_identifier_links (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      id_hash TEXT NOT NULL,
      id_type TEXT NOT NULL,
      bank_bin TEXT DEFAULT NULL,
      masked_value TEXT DEFAULT NULL,
      link_source TEXT NOT NULL DEFAULT 'SELLER_PROFILE',
      hash_version INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      linked_at TEXT NOT NULL DEFAULT (datetime('now')),
      unlinked_at TEXT DEFAULT NULL
    );`,
    'CREATE INDEX IF NOT EXISTS idx_sil_seller_active ON shop_identifier_links(seller_id, is_active);',
    'CREATE INDEX IF NOT EXISTS idx_sil_hash_active ON shop_identifier_links(id_hash, id_type, is_active);',
    `CREATE TABLE IF NOT EXISTS shop_risk_assessments (
      seller_id TEXT PRIMARY KEY,
      risk_score INTEGER NOT NULL DEFAULT 0,
      risk_tier TEXT NOT NULL DEFAULT 'SAFE',
      community_score INTEGER NOT NULL DEFAULT 0,
      internal_score INTEGER NOT NULL DEFAULT 0,
      official_flag INTEGER NOT NULL DEFAULT 0,
      internal_ban_flag INTEGER NOT NULL DEFAULT 0,
      hard_block_reason TEXT DEFAULT NULL,
      matched_signals_json TEXT DEFAULT NULL,
      computed_by TEXT NOT NULL DEFAULT 'REALTIME',
      hash_version INTEGER NOT NULL DEFAULT 1,
      assessed_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_seller_refresh_at TEXT DEFAULT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    `CREATE TABLE IF NOT EXISTS risk_admin_overrides (
      shop_id TEXT NOT NULL DEFAULT '*',
      id_hash TEXT NOT NULL,
      id_type TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT '*',
      action TEXT NOT NULL DEFAULT 'CLEARED',
      cleared_report_count INTEGER NOT NULL DEFAULT 0,
      note TEXT DEFAULT NULL,
      admin_id TEXT DEFAULT NULL,
      admin_name TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (shop_id, id_hash, source)
    );`,
    `CREATE TABLE IF NOT EXISTS risk_review_queue (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      risk_tier TEXT NOT NULL,
      risk_score INTEGER NOT NULL DEFAULT 0,
      hard_block_reason TEXT DEFAULT NULL,
      trigger_source TEXT NOT NULL DEFAULT 'REALTIME',
      id_hash TEXT DEFAULT NULL,
      id_type TEXT DEFAULT NULL,
      report_count_snapshot INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING',
      reviewer_id TEXT DEFAULT NULL,
      reviewer_name TEXT DEFAULT NULL,
      review_note TEXT DEFAULT NULL,
      reviewed_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    `CREATE TABLE IF NOT EXISTS order_risk_acknowledgements (
      id TEXT PRIMARY KEY,
      order_id TEXT DEFAULT NULL,
      parent_order_id TEXT DEFAULT NULL,
      buyer_member_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      risk_tier TEXT NOT NULL,
      risk_score INTEGER NOT NULL DEFAULT 0,
      acknowledged_at TEXT NOT NULL DEFAULT (datetime('now')),
      ip_hash TEXT DEFAULT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS risk_decision_logs (
      id TEXT PRIMARY KEY,
      seller_id TEXT DEFAULT NULL,
      actor_id TEXT DEFAULT NULL,
      actor_name TEXT DEFAULT NULL,
      event_type TEXT NOT NULL,
      previous_tier TEXT DEFAULT NULL,
      new_tier TEXT DEFAULT NULL,
      previous_score INTEGER DEFAULT NULL,
      new_score INTEGER DEFAULT NULL,
      hard_block_reason TEXT DEFAULT NULL,
      details_json TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    `CREATE TABLE IF NOT EXISTS scam_sync_state (
      source_key TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'IDLE',
      last_cursor TEXT DEFAULT NULL,
      last_run_at TEXT DEFAULT NULL,
      last_success_at TEXT DEFAULT NULL,
      last_cycle_date TEXT DEFAULT NULL,
      items_processed INTEGER NOT NULL DEFAULT 0,
      last_error TEXT DEFAULT NULL,
      current_run_id TEXT DEFAULT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    `CREATE TABLE IF NOT EXISTS bank_alias_map (
      alias TEXT PRIMARY KEY,
      bank_bin TEXT NOT NULL,
      bank_code TEXT NOT NULL,
      short_name TEXT NOT NULL,
      official_name TEXT NOT NULL
    );`,
    `CREATE TABLE IF NOT EXISTS shop_risk_appeals (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      queue_id TEXT DEFAULT NULL,
      risk_tier_snapshot TEXT NOT NULL,
      risk_score_snapshot INTEGER NOT NULL DEFAULT 0,
      reason TEXT NOT NULL,
      evidence_url TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'APPEALED',
      sla_deadline_at TEXT NOT NULL,
      admin_id TEXT DEFAULT NULL,
      admin_name TEXT DEFAULT NULL,
      admin_note TEXT DEFAULT NULL,
      resolved_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    'CREATE INDEX IF NOT EXISTS idx_sra_appeals_seller ON shop_risk_appeals(seller_id, created_at DESC);',
    'CREATE INDEX IF NOT EXISTS idx_sra_appeals_status ON shop_risk_appeals(status, sla_deadline_at ASC);'
  );
  if (tableSet.has('scam_identifier_reports')) {
    if (!sirCols.has('first_seen_at')) statementsToApply.push('ALTER TABLE scam_identifier_reports ADD COLUMN first_seen_at TEXT DEFAULT NULL;');
    if (!sirCols.has('last_synced_at')) statementsToApply.push('ALTER TABLE scam_identifier_reports ADD COLUMN last_synced_at TEXT DEFAULT NULL;');
    if (!sirCols.has('last_sync_run_id')) statementsToApply.push('ALTER TABLE scam_identifier_reports ADD COLUMN last_sync_run_id TEXT DEFAULT NULL;');
    if (!sirCols.has('status')) statementsToApply.push("ALTER TABLE scam_identifier_reports ADD COLUMN status TEXT NOT NULL DEFAULT 'REPORTED';");
  }
  if (tableSet.has('scam_sync_state') && !sssCols.has('current_run_id')) {
    statementsToApply.push('ALTER TABLE scam_sync_state ADD COLUMN current_run_id TEXT DEFAULT NULL;');
  }
  if (tableSet.has('shop_risk_assessments') && !sraCols.has('last_seller_refresh_at')) {
    statementsToApply.push('ALTER TABLE shop_risk_assessments ADD COLUMN last_seller_refresh_at TEXT DEFAULT NULL;');
  }
  if (tableSet.has('risk_admin_overrides') && (!raoCols.has('shop_id') || !raoCols.has('source'))) {
    // Non-destructive copy-preserving upgrade (never drop existing overrides!)
    statementsToApply.push(
      'ALTER TABLE risk_admin_overrides RENAME TO risk_admin_overrides_legacy_0071;',
      `CREATE TABLE IF NOT EXISTS risk_admin_overrides (
        shop_id TEXT NOT NULL DEFAULT '*',
        id_hash TEXT NOT NULL,
        id_type TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT '*',
        action TEXT NOT NULL DEFAULT 'CLEARED',
        cleared_report_count INTEGER NOT NULL DEFAULT 0,
        note TEXT DEFAULT NULL,
        admin_id TEXT DEFAULT NULL,
        admin_name TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (shop_id, id_hash, source)
      );`,
      `INSERT OR IGNORE INTO risk_admin_overrides (
        shop_id, id_hash, id_type, source, action, cleared_report_count, note, admin_id, admin_name, created_at, updated_at
      )
      SELECT
        ${raoCols.has('shop_id') ? "COALESCE(shop_id, '*')" : "'*'"},
        id_hash,
        id_type,
        ${raoCols.has('source') ? "COALESCE(source, '*')" : "'*'"},
        COALESCE(action, 'CLEARED'),
        COALESCE(cleared_report_count, 0),
        note,
        admin_id,
        admin_name,
        COALESCE(created_at, datetime('now')),
        COALESCE(updated_at, datetime('now'))
      FROM risk_admin_overrides_legacy_0071;`,
      'DROP TABLE IF EXISTS risk_admin_overrides_legacy_0071;',
      'CREATE INDEX IF NOT EXISTS idx_rao_hash_type ON risk_admin_overrides(id_hash, id_type, action);'
    );
  }
  if (tableSet.has('seller_orders')) {
    if (!soCols.has('gateway_fee_core')) statementsToApply.push('ALTER TABLE seller_orders ADD COLUMN gateway_fee_core INTEGER NOT NULL DEFAULT 0;');
    if (!soCols.has('gateway_trans_id')) statementsToApply.push('ALTER TABLE seller_orders ADD COLUMN gateway_trans_id TEXT DEFAULT NULL;');
  }
  if (tableSet.has('seller_parent_orders')) {
    if (!spoCols.has('gateway_fee_core')) statementsToApply.push('ALTER TABLE seller_parent_orders ADD COLUMN gateway_fee_core INTEGER NOT NULL DEFAULT 0;');
  }

  if (!alreadyHas0065 && tableSet.has('seller_vouchers')) {
    statementsToApply.push(
      "UPDATE seller_vouchers SET admin_status = 'APPROVED', reviewed_at = COALESCE(reviewed_at, datetime('now')), reviewed_by = COALESCE(reviewed_by, 'migration_0065_grandfather') WHERE is_active = 1 AND reviewed_by IS NULL;"
    );
  }
  if (!alreadyHas0065 && tableSet.has('vouchers')) {
    statementsToApply.push(
      "UPDATE vouchers SET is_active = 0 WHERE id IN ('v_free_01', 'v_free_02', 'v_disc_01', 'v_disc_02') OR LOWER(COALESCE(voucher_type, 'platform')) NOT IN ('platform', 'discount');"
    );
  }

  if (tableSet.has('sellers')) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0063_trust_reputation_system_v1');`);
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0064_storefront_holiday_themes_v1');`);
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0065_digital_voucher_ecosystem_v1');`);
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0066_seller_momo_v1');`);
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0067_seller_momo_sessions_and_refund_v1');`);
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0068_ai_automation_v1');`);
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0069_scam_risk_v1');`);
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0070_scam_risk_dot2_prep');`);
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0071_scam_risk_dot2_appeals_and_sync');`);
    const sellerSuspensionSql = fs.readFileSync(
      path.join(ROOT_DIR, 'functions/migrations/0072_seller_suspension_prior_status.sql'), 'utf8'
    );
    const initialAlterEnd = sellerSuspensionSql.indexOf(';') + 1;
    if (!sellerCols.has('suspended_from_status')) statementsToApply.push(sellerSuspensionSql.slice(0, initialAlterEnd));
    if (!appliedMigrationSet.has('0072_seller_suspension_prior_status')) {
      statementsToApply.push(sellerSuspensionSql.slice(initialAlterEnd));
    }

    // Migration 0073 (A5): Single source of truth, one-time cleanup strictly gated by !alreadyHas0073
    if (!alreadyHas0073) {
      statementsToApply.push(...buildMigration0073Statements(tableSet));
    }

    // Migration 0074: Atomic Scam Risk EXPIRE audit binding & resumable recompute jobs
    if (tableSet.has('scam_identifier_reports')) {
      if (!sirCols.has('expire_audit_id')) {
        statementsToApply.push(`ALTER TABLE scam_identifier_reports ADD COLUMN expire_audit_id TEXT DEFAULT NULL;`);
      }
      if (!sirCols.has('expired_at')) {
        statementsToApply.push(`ALTER TABLE scam_identifier_reports ADD COLUMN expired_at TEXT DEFAULT NULL;`);
      }
      if (!sirCols.has('expired_by')) {
        statementsToApply.push(`ALTER TABLE scam_identifier_reports ADD COLUMN expired_by TEXT DEFAULT NULL;`);
      }
      if (!sirCols.has('expire_reason')) {
        statementsToApply.push(`ALTER TABLE scam_identifier_reports ADD COLUMN expire_reason TEXT DEFAULT NULL;`);
      }
    }
    if (!tableSet.has('scam_expire_recompute_jobs')) {
      statementsToApply.push(`CREATE TABLE IF NOT EXISTS scam_expire_recompute_jobs (
        id TEXT PRIMARY KEY,
        report_id TEXT NOT NULL UNIQUE,
        id_hash TEXT NOT NULL,
        id_type TEXT NOT NULL,
        source TEXT NOT NULL,
        audit_log_id TEXT NOT NULL,
        actor_id TEXT DEFAULT NULL,
        actor_name TEXT DEFAULT NULL,
        reason TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        phase TEXT NOT NULL DEFAULT 'LINK_LOOKUP',
        target_seller_ids_json TEXT NOT NULL DEFAULT '[]',
        completed_seller_ids_json TEXT NOT NULL DEFAULT '[]',
        failed_sellers_json TEXT NOT NULL DEFAULT '[]',
        attempt_count INTEGER NOT NULL DEFAULT 0,
        last_error TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        completed_at TEXT DEFAULT NULL
      );`);
    }
    statementsToApply.push(
      `CREATE INDEX IF NOT EXISTS idx_serj_status_updated ON scam_expire_recompute_jobs(status, updated_at DESC);`
    );
    statementsToApply.push(
      `INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0074_scam_risk_expire_recompute_jobs');`
    );

    // Migration 0075: Peer-to-Peer Direct Market (0 VND Platform Fee, Pilot-Gated)
    if (!tableSet.has('peer_listings')) {
      statementsToApply.push(`CREATE TABLE IF NOT EXISTS peer_listings (
        id TEXT PRIMARY KEY,
        seller_member_id TEXT NOT NULL,
        seller_id TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        condition_code TEXT NOT NULL DEFAULT 'GOOD',
        price_vnd INTEGER NOT NULL CHECK (price_vnd >= 1000 AND price_vnd <= 500000000),
        area_label TEXT NOT NULL DEFAULT '',
        delivery_options_json TEXT NOT NULL DEFAULT '["MEETUP"]',
        images_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'DRAFT',
        allow_reopen_after_release INTEGER NOT NULL DEFAULT 1,
        active_trade_id TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );`);
    }
    if (!tableSet.has('peer_offers')) {
      statementsToApply.push(`CREATE TABLE IF NOT EXISTS peer_offers (
        id TEXT PRIMARY KEY,
        listing_id TEXT NOT NULL,
        conversation_id TEXT NOT NULL,
        sender_member_id TEXT NOT NULL,
        recipient_member_id TEXT NOT NULL,
        parent_offer_id TEXT DEFAULT NULL,
        offered_price_vnd INTEGER NOT NULL CHECK (offered_price_vnd >= 1000 AND offered_price_vnd <= 500000000),
        shipping_fee_vnd INTEGER DEFAULT NULL CHECK (shipping_fee_vnd IS NULL OR (shipping_fee_vnd >= 0 AND shipping_fee_vnd <= 50000000)),
        shipping_payer TEXT NOT NULL DEFAULT 'MEETUP',
        delivery_method TEXT NOT NULL DEFAULT 'MEETUP',
        hold_hours INTEGER NOT NULL DEFAULT 24 CHECK (hold_hours >= 1 AND hold_hours <= 168),
        note TEXT DEFAULT NULL,
        expires_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );`);
    }
    if (!tableSet.has('peer_trades')) {
      statementsToApply.push(`CREATE TABLE IF NOT EXISTS peer_trades (
        id TEXT PRIMARY KEY,
        trade_code TEXT NOT NULL UNIQUE,
        listing_id TEXT NOT NULL,
        accepted_offer_id TEXT NOT NULL UNIQUE,
        seller_member_id TEXT NOT NULL,
        seller_id TEXT NOT NULL,
        buyer_member_id TEXT NOT NULL,
        conversation_id TEXT NOT NULL,
        item_title_snapshot TEXT NOT NULL,
        item_condition_snapshot TEXT NOT NULL DEFAULT 'GOOD',
        item_area_snapshot TEXT NOT NULL DEFAULT '',
        item_image_snapshot TEXT DEFAULT NULL,
        item_price_vnd INTEGER NOT NULL CHECK (item_price_vnd >= 1000 AND item_price_vnd <= 500000000),
        platform_fee_vnd INTEGER NOT NULL DEFAULT 0 CHECK (platform_fee_vnd = 0),
        shipping_fee_vnd INTEGER DEFAULT NULL CHECK (shipping_fee_vnd IS NULL OR (shipping_fee_vnd >= 0 AND shipping_fee_vnd <= 50000000)),
        shipping_payer TEXT NOT NULL DEFAULT 'MEETUP',
        delivery_method TEXT NOT NULL DEFAULT 'MEETUP',
        meeting_details_private TEXT DEFAULT NULL,
        hold_hours INTEGER NOT NULL DEFAULT 24,
        hold_expires_at TEXT NOT NULL,
        locked_at TEXT NOT NULL,
        seller_confirmed_delivered_at TEXT DEFAULT NULL,
        buyer_confirmed_received_at TEXT DEFAULT NULL,
        canceled_by_member_id TEXT DEFAULT NULL,
        cancel_reason TEXT DEFAULT NULL,
        status TEXT NOT NULL DEFAULT 'RESERVED',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );`);
    }
    if (!tableSet.has('peer_trade_events')) {
      statementsToApply.push(`CREATE TABLE IF NOT EXISTS peer_trade_events (
        id TEXT PRIMARY KEY,
        listing_id TEXT NOT NULL,
        offer_id TEXT DEFAULT NULL,
        trade_id TEXT DEFAULT NULL,
        actor_member_id TEXT DEFAULT NULL,
        actor_role TEXT NOT NULL,
        event_type TEXT NOT NULL,
        details_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );`);
    }
    if (!tableSet.has('peer_trade_reports')) {
      statementsToApply.push(`CREATE TABLE IF NOT EXISTS peer_trade_reports (
        id TEXT PRIMARY KEY,
        reporter_member_id TEXT NOT NULL,
        reporter_role TEXT NOT NULL,
        listing_id TEXT NOT NULL,
        offer_id TEXT DEFAULT NULL,
        trade_id TEXT NOT NULL,
        event_id TEXT DEFAULT NULL,
        reason_code TEXT NOT NULL,
        reason_detail TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'OPEN',
        admin_resolution TEXT DEFAULT NULL,
        resolved_by TEXT DEFAULT NULL,
        resolved_by_name TEXT DEFAULT NULL,
        resolved_at TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );`);
    }
    if (!tableSet.has('peer_media_assets')) {
      statementsToApply.push(`CREATE TABLE IF NOT EXISTS peer_media_assets (
        id TEXT PRIMARY KEY,
        owner_member_id TEXT NOT NULL,
        sha256_hash TEXT NOT NULL,
        content_type TEXT NOT NULL DEFAULT 'image/webp',
        size_bytes INTEGER NOT NULL DEFAULT 0,
        width INTEGER DEFAULT NULL,
        height INTEGER DEFAULT NULL,
        image_base64 TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );`);
    }
    statementsToApply.push(
      `CREATE INDEX IF NOT EXISTS idx_peer_listings_status_updated ON peer_listings(status, updated_at DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_peer_listings_seller_member ON peer_listings(seller_member_id, updated_at DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_peer_listings_area_cond ON peer_listings(status, area_label, condition_code);`,
      `CREATE INDEX IF NOT EXISTS idx_peer_offers_listing_status ON peer_offers(listing_id, status, created_at DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_peer_offers_conv ON peer_offers(conversation_id, created_at DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_peer_offers_recipient ON peer_offers(recipient_member_id, status, expires_at);`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_peer_trades_single_active_hold ON peer_trades(listing_id) WHERE status IN ('RESERVED', 'DISPUTED');`,
      `CREATE INDEX IF NOT EXISTS idx_peer_trades_buyer ON peer_trades(buyer_member_id, updated_at DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_peer_trades_seller ON peer_trades(seller_member_id, updated_at DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_peer_trades_status_hold ON peer_trades(status, hold_expires_at);`,
      `CREATE INDEX IF NOT EXISTS idx_peer_trade_events_trade ON peer_trade_events(trade_id, created_at ASC);`,
      `CREATE INDEX IF NOT EXISTS idx_peer_trade_events_listing ON peer_trade_events(listing_id, created_at DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_peer_trade_reports_status ON peer_trade_reports(status, created_at DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_peer_trade_reports_trade ON peer_trade_reports(trade_id, created_at DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_peer_media_owner_sha ON peer_media_assets(owner_member_id, sha256_hash);`,
      `INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0075_peer_direct_market_v1');`
    );

    // Migration 0076: Post-Audit Durability (Pay-Core attempts, Shipping webhook events, Queue Worker leases)
    if (!tableSet.has('seller_core_payment_attempts')) {
      statementsToApply.push(`CREATE TABLE IF NOT EXISTS seller_core_payment_attempts (
        id TEXT PRIMARY KEY,
        parent_order_id TEXT NOT NULL,
        buyer_member_id TEXT NOT NULL,
        amount_core REAL NOT NULL,
        status TEXT NOT NULL DEFAULT 'LOCKED'
          CHECK (status IN ('LOCKED', 'DEBITED', 'FULFILLED', 'SETTLED', 'COMPENSATING', 'COMPENSATED', 'NEEDS_RECONCILIATION')),
        voucher_code TEXT DEFAULT NULL,
        voucher_id TEXT DEFAULT NULL,
        voucher_discount_core REAL NOT NULL DEFAULT 0,
        debited_at TEXT DEFAULT NULL,
        fulfilled_at TEXT DEFAULT NULL,
        settled_at TEXT DEFAULT NULL,
        compensated_at TEXT DEFAULT NULL,
        lease_expires_at TEXT NOT NULL,
        hold_recorded_order_ids_json TEXT NOT NULL DEFAULT '[]',
        last_error TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );`);
    }
    statementsToApply.push(
      `CREATE UNIQUE INDEX IF NOT EXISTS uq_core_pay_active_parent ON seller_core_payment_attempts(parent_order_id) WHERE status IN ('LOCKED', 'DEBITED', 'FULFILLED', 'COMPENSATING');`,
      `CREATE INDEX IF NOT EXISTS idx_core_pay_parent_updated ON seller_core_payment_attempts(parent_order_id, updated_at DESC);`
    );
    if (!tableSet.has('shipping_webhook_events')) {
      statementsToApply.push(`CREATE TABLE IF NOT EXISTS shipping_webhook_events (
        id TEXT PRIMARY KEY,
        carrier TEXT NOT NULL,
        tracking_code TEXT NOT NULL,
        event_key TEXT NOT NULL,
        provider_event_id TEXT DEFAULT NULL,
        normalized_status TEXT NOT NULL,
        event_timestamp TEXT DEFAULT NULL,
        sync_status TEXT NOT NULL DEFAULT 'PENDING'
          CHECK (sync_status IN ('PENDING', 'PROCESSED', 'FAILED')),
        last_error TEXT DEFAULT NULL,
        processed_at TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(carrier, tracking_code, event_key)
      );`);
    }
    statementsToApply.push(
      `CREATE INDEX IF NOT EXISTS idx_shipping_wh_events_tracking ON shipping_webhook_events(tracking_code, created_at DESC);`
    );
    if (tableSet.has('scam_expire_recompute_jobs')) {
      if (!serjCols.has('lease_token')) {
        statementsToApply.push(`ALTER TABLE scam_expire_recompute_jobs ADD COLUMN lease_token TEXT DEFAULT NULL;`);
      }
      if (!serjCols.has('lease_expires_at')) {
        statementsToApply.push(`ALTER TABLE scam_expire_recompute_jobs ADD COLUMN lease_expires_at TEXT DEFAULT NULL;`);
      }
      if (!serjCols.has('max_attempts')) {
        statementsToApply.push(`ALTER TABLE scam_expire_recompute_jobs ADD COLUMN max_attempts INTEGER NOT NULL DEFAULT 5;`);
      }
    } else {
      // Fresh DB where 0074 just created scam_expire_recompute_jobs above — append lease columns immediately
      statementsToApply.push(
        `ALTER TABLE scam_expire_recompute_jobs ADD COLUMN lease_token TEXT DEFAULT NULL;`,
        `ALTER TABLE scam_expire_recompute_jobs ADD COLUMN lease_expires_at TEXT DEFAULT NULL;`,
        `ALTER TABLE scam_expire_recompute_jobs ADD COLUMN max_attempts INTEGER NOT NULL DEFAULT 5;`
      );
    }
    statementsToApply.push(
      `INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0076_post_audit_durability');`
    );

    // Migration 0077: Self-Serve Sponsored Slots & Daily Auction System (v1)
    const mig0077Path = path.join(process.cwd(), 'functions', 'migrations', '0077_sponsored_slots_and_auctions_v1.sql');
    if (fs.existsSync(mig0077Path)) {
      const mig0077Sql = fs
        .readFileSync(mig0077Path, 'utf8')
        .split('\n')
        .filter((l) => !l.trim().startsWith('--'))
        .join('\n')
        .trim();
      if (mig0077Sql) {
        statementsToApply.push(mig0077Sql);
      }
    }

    // Migration 0078: Sponsored Slots Financial Atomicity, Auction Settlement Locks, ROAS Attributions & Forfeit Flag
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS sponsored_financial_ops (
      id TEXT PRIMARY KEY,
      op_type TEXT NOT NULL
        CHECK (op_type IN ('PURCHASE_DEBIT', 'BID_HOLD', 'BID_RAISE_HOLD', 'RENEW_DEBIT', 'OUTBID_REFUND', 'EXPIRED_BID_REFUND', 'CANCEL_REFUND', 'REJECT_REFUND')),
      ref_id TEXT NOT NULL,
      wallet_source TEXT NOT NULL
        CHECK (wallet_source IN ('MEMBER_CORE', 'SELLER_REVENUE', 'ADMIN_GRANT')),
      member_id TEXT NOT NULL,
      seller_id TEXT DEFAULT NULL,
      amount_core INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'COMPLETED', 'NEEDS_RECONCILIATION')),
      ledger_tx_id TEXT NOT NULL DEFAULT '',
      last_error TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`);
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_sponsored_fin_ops_ref ON sponsored_financial_ops(ref_id, op_type);');
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_sponsored_fin_ops_status ON sponsored_financial_ops(status, updated_at DESC);');
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS sponsored_auction_settlements (
      settlement_key TEXT PRIMARY KEY,
      auction_date TEXT NOT NULL,
      zone_id TEXT NOT NULL,
      target_industry_id TEXT NOT NULL DEFAULT 'all',
      status TEXT NOT NULL DEFAULT 'LOCKED'
        CHECK (status IN ('LOCKED', 'COMPLETED', 'PARTIAL_RETRY')),
      lease_token TEXT NOT NULL,
      lease_expires_at TEXT NOT NULL,
      winners_count INTEGER NOT NULL DEFAULT 0,
      refunded_count INTEGER NOT NULL DEFAULT 0,
      failed_refunds_count INTEGER NOT NULL DEFAULT 0,
      last_error TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`);
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_sponsored_settlements_date ON sponsored_auction_settlements(auction_date, status);');
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS sponsored_order_attributions (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL UNIQUE,
      parent_order_id TEXT DEFAULT NULL,
      campaign_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      product_id TEXT DEFAULT NULL,
      order_amount_core INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING_PAYMENT'
        CHECK (status IN ('PENDING_PAYMENT', 'CREDITED', 'REVERSED')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      credited_at TEXT DEFAULT NULL,
      reversed_at TEXT DEFAULT NULL
    );`);
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_sponsored_attr_campaign ON sponsored_order_attributions(campaign_id, status);');
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_sponsored_attr_parent ON sponsored_order_attributions(parent_order_id, status);');
    if (!spCampCols.has('needs_manual_forfeit')) {
      statementsToApply.push('ALTER TABLE sponsored_campaigns ADD COLUMN needs_manual_forfeit INTEGER NOT NULL DEFAULT 0;');
    }
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0078_sponsored_hardening_and_reaper_v1');`);

    // Migration 0079: Post-fb59add Pay-Core Lease Ownership + Digital Commerce Feature Flags & Phase-1 Tables
    // Note: Migration 0076 above guarantees `seller_core_payment_attempts` exists before these ALTERs execute.
    if (!corePayAttemptCols.has('lease_owner_token')) {
      statementsToApply.push('ALTER TABLE seller_core_payment_attempts ADD COLUMN lease_owner_token TEXT DEFAULT NULL;');
    }
    if (!corePayAttemptCols.has('voucher_released_at')) {
      statementsToApply.push('ALTER TABLE seller_core_payment_attempts ADD COLUMN voucher_released_at TEXT DEFAULT NULL;');
    }
    if (soCols.size > 0 && !soCols.has('bundle_campaign_id')) {
      statementsToApply.push('ALTER TABLE seller_orders ADD COLUMN bundle_campaign_id TEXT DEFAULT NULL;');
    }
    if (soCols.size > 0 && !soCols.has('bundle_quote_id')) {
      statementsToApply.push('ALTER TABLE seller_orders ADD COLUMN bundle_quote_id TEXT DEFAULT NULL;');
    }
    if (!appliedMigrationSet.has('0079_post_fb59add_and_digital_features_v1')) {
      statementsToApply.push(`INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES
        ('digital_feature.offer_compare', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{}}', datetime('now')),
        ('digital_feature.digital_watch', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{"max_rules_per_user":30,"batch_limit":50}}', datetime('now')),
        ('digital_feature.pick_bundle', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{"quote_ttl_minutes":15,"allow_voucher_stacking":false}}', datetime('now')),
        ('digital_feature.renewal_reminder', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{}}', datetime('now')),
        ('digital_feature.gift_choice', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{}}', datetime('now')),
        ('digital_feature.group_buy', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{}}', datetime('now')),
        ('digital_feature.denomination_mix', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{}}', datetime('now'));`);
    }
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS digital_catalog_items (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      industry_id TEXT NOT NULL DEFAULT 'digital_accounts',
      code_type TEXT NOT NULL DEFAULT 'GIFTCODE',
      publisher TEXT NOT NULL DEFAULT '',
      platform TEXT NOT NULL DEFAULT 'ALL',
      region TEXT NOT NULL DEFAULT 'VN',
      region_exceptions_json TEXT NOT NULL DEFAULT '[]',
      edition TEXT NOT NULL DEFAULT 'STANDARD',
      denomination_label TEXT NOT NULL DEFAULT '',
      currency_code TEXT NOT NULL DEFAULT 'CORE',
      duration_days INTEGER DEFAULT NULL,
      device_scope TEXT NOT NULL DEFAULT '',
      activation_method TEXT NOT NULL DEFAULT 'CODE_REDEEM',
      title_vi TEXT NOT NULL,
      title_en TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`);
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_digital_catalog_norm ON digital_catalog_items(industry_id, publisher, platform, region, edition, status);');
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS digital_offer_links (
      id TEXT PRIMARY KEY,
      catalog_item_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      variant_key TEXT NOT NULL DEFAULT 'default',
      source_inventory_key TEXT DEFAULT NULL,
      is_reseller_mirror INTEGER NOT NULL DEFAULT 0,
      approval_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED')),
      approved_by TEXT DEFAULT NULL,
      approved_at TEXT DEFAULT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(seller_id, product_id, variant_key)
    );`);
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_digital_offer_links_catalog ON digital_offer_links(catalog_item_id, approval_status);');
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_digital_offer_links_product ON digital_offer_links(product_id, seller_id);');
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS digital_watch_rules (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      variant_key TEXT NOT NULL DEFAULT 'default',
      condition_type TEXT NOT NULL CHECK (condition_type IN ('RESTOCK', 'PRICE_DROP', 'BOTH')),
      target_price_core INTEGER DEFAULT NULL,
      currency_code TEXT NOT NULL DEFAULT 'CORE',
      notify_in_app INTEGER NOT NULL DEFAULT 1,
      notify_email INTEGER NOT NULL DEFAULT 0,
      consent_given_at TEXT NOT NULL DEFAULT (datetime('now')),
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED', 'CANCELLED')),
      last_condition_met INTEGER NOT NULL DEFAULT 0,
      last_matched_epoch INTEGER NOT NULL DEFAULT 0,
      last_notified_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, seller_id, product_id, variant_key, condition_type)
    );`);
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_digital_watch_rules_user ON digital_watch_rules(user_id, status, updated_at DESC);');
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_digital_watch_rules_product ON digital_watch_rules(product_id, seller_id, status);');
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS digital_watch_notifications (
      id TEXT PRIMARY KEY,
      rule_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      variant_key TEXT NOT NULL DEFAULT 'default',
      match_epoch INTEGER NOT NULL,
      channel TEXT NOT NULL DEFAULT 'IN_APP' CHECK (channel IN ('IN_APP', 'EMAIL')),
      snapshot_price_core INTEGER NOT NULL DEFAULT 0,
      snapshot_stock INTEGER NOT NULL DEFAULT 0,
      title_vi TEXT NOT NULL,
      title_en TEXT NOT NULL,
      body_vi TEXT NOT NULL,
      body_en TEXT NOT NULL,
      read_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(rule_id, match_epoch, channel)
    );`);
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_digital_watch_notifs_user ON digital_watch_notifications(user_id, created_at DESC);');
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS digital_bundle_campaigns (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      title_vi TEXT NOT NULL,
      title_en TEXT NOT NULL,
      description_vi TEXT NOT NULL DEFAULT '',
      description_en TEXT NOT NULL DEFAULT '',
      required_pick_count INTEGER NOT NULL DEFAULT 3 CHECK (required_pick_count >= 2 AND required_pick_count <= 10),
      discount_type TEXT NOT NULL DEFAULT 'PERCENT' CHECK (discount_type IN ('PERCENT', 'FIXED_CORE', 'FIXED_BUNDLE_PRICE')),
      discount_value INTEGER NOT NULL DEFAULT 10 CHECK (discount_value >= 0),
      allow_voucher_stacking INTEGER NOT NULL DEFAULT 0,
      max_uses_per_buyer INTEGER NOT NULL DEFAULT 5,
      total_quota INTEGER DEFAULT NULL,
      used_count INTEGER NOT NULL DEFAULT 0,
      starts_at TEXT DEFAULT NULL,
      ends_at TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ACTIVE', 'PAUSED', 'ENDED')),
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`);
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_digital_bundle_campaigns_seller ON digital_bundle_campaigns(seller_id, status, updated_at DESC);');
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS digital_bundle_items (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      variant_key TEXT NOT NULL DEFAULT 'default',
      max_qty_per_bundle INTEGER NOT NULL DEFAULT 1 CHECK (max_qty_per_bundle >= 1 AND max_qty_per_bundle <= 5),
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(campaign_id, product_id, variant_key)
    );`);
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_digital_bundle_items_campaign ON digital_bundle_items(campaign_id, is_active, sort_order ASC);');
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS digital_bundle_quotes (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL,
      campaign_version INTEGER NOT NULL DEFAULT 1,
      seller_id TEXT NOT NULL,
      buyer_member_id TEXT NOT NULL,
      items_json TEXT NOT NULL,
      subtotal_core INTEGER NOT NULL DEFAULT 0,
      discount_core INTEGER NOT NULL DEFAULT 0,
      total_payable_core INTEGER NOT NULL DEFAULT 0,
      currency_code TEXT NOT NULL DEFAULT 'CORE',
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CONVERTED', 'EXPIRED', 'CANCELLED')),
      parent_order_id TEXT DEFAULT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`);
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_digital_bundle_quotes_buyer ON digital_bundle_quotes(buyer_member_id, status, expires_at DESC);');
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0079_post_fb59add_and_digital_features_v1');`);

    // Migration 0080: Per-Seller Telegram Bot Storefront (Hybrid Chat + Mini App, 0-VPS) & Admin Governance
    if (!appliedMigrationSet.has('0080_seller_telegram_bot_v1')) {
      statementsToApply.push(`INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES
        ('seller_telegram_bot_global_enabled', 'true', datetime('now')),
        ('seller_telegram_bot_require_approval', 'true', datetime('now'));`);
    }
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS seller_telegram_bots (
      seller_id TEXT PRIMARY KEY,
      bot_public_id TEXT NOT NULL UNIQUE,
      bot_token_encrypted TEXT NOT NULL,
      bot_token_hash TEXT NOT NULL UNIQUE,
      bot_token_prefix TEXT NOT NULL,
      bot_id TEXT DEFAULT NULL,
      bot_username TEXT NOT NULL,
      bot_display_name TEXT DEFAULT NULL,
      webhook_secret_encrypted TEXT NOT NULL,
      webhook_secret_hash TEXT NOT NULL,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      approval_status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (approval_status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED')),
      approval_note TEXT DEFAULT NULL,
      approved_by TEXT DEFAULT NULL,
      approved_at TEXT DEFAULT NULL,
      admin_locked INTEGER NOT NULL DEFAULT 0,
      admin_lock_reason TEXT DEFAULT NULL,
      admin_locked_by TEXT DEFAULT NULL,
      admin_locked_at TEXT DEFAULT NULL,
      default_lang TEXT NOT NULL DEFAULT 'vi' CHECK (default_lang IN ('vi', 'en')),
      welcome_message_vi TEXT DEFAULT NULL,
      welcome_message_en TEXT DEFAULT NULL,
      support_contact TEXT DEFAULT NULL,
      warranty_note_vi TEXT DEFAULT NULL,
      warranty_note_en TEXT DEFAULT NULL,
      channel_url TEXT DEFAULT NULL,
      owner_notify_chat_id TEXT DEFAULT NULL,
      notify_new_order INTEGER NOT NULL DEFAULT 1,
      notify_low_stock INTEGER NOT NULL DEFAULT 1,
      webhook_synced_at TEXT DEFAULT NULL,
      last_webhook_at TEXT DEFAULT NULL,
      last_webhook_error TEXT DEFAULT NULL,
      unauth_fail_count_1h INTEGER NOT NULL DEFAULT 0,
      unauth_fail_window_started_at TEXT DEFAULT NULL,
      total_bot_orders INTEGER NOT NULL DEFAULT 0,
      total_bot_revenue_vnd REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      lang_code TEXT DEFAULT NULL CHECK (lang_code IS NULL OR lang_code IN ('vi','en','zh','th','lo','ru')),
      checkout_mode TEXT NOT NULL DEFAULT 'HYBRID_CHAT_FIRST'
    );`);
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_stb_approval_locked ON seller_telegram_bots(approval_status, admin_locked, is_enabled, updated_at DESC);');
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS seller_telegram_product_overrides (
      seller_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      bot_visible INTEGER NOT NULL DEFAULT 1,
      last_low_stock_alert_at TEXT DEFAULT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (seller_id, product_id)
    );`);
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS seller_telegram_customers (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      telegram_user_id TEXT NOT NULL,
      telegram_chat_id TEXT NOT NULL,
      telegram_username TEXT DEFAULT NULL,
      telegram_first_name TEXT DEFAULT NULL,
      preferred_lang TEXT NOT NULL DEFAULT 'vi' CHECK (preferred_lang IN ('vi', 'en')),
      linked_member_id TEXT DEFAULT NULL,
      linked_at TEXT DEFAULT NULL,
      last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      lang_code TEXT DEFAULT NULL CHECK (lang_code IS NULL OR lang_code IN ('vi','en','zh','th','lo','ru')),
      saved_shipping_address_json TEXT DEFAULT NULL,
      UNIQUE(seller_id, telegram_user_id)
    );`);
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_stc_seller_member ON seller_telegram_customers(seller_id, linked_member_id);');
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS seller_telegram_bot_orders (
      order_id TEXT PRIMARY KEY,
      parent_order_id TEXT DEFAULT NULL,
      seller_id TEXT NOT NULL,
      bot_public_id TEXT NOT NULL,
      telegram_user_id TEXT NOT NULL,
      telegram_chat_id TEXT NOT NULL,
      delivery_notify_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (delivery_notify_status IN ('PENDING', 'SENDING', 'SENT', 'FAILED')),
      delivery_notified_at TEXT DEFAULT NULL,
      owner_notify_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (owner_notify_status IN ('PENDING', 'SENDING', 'SENT', 'FAILED')),
      owner_notified_at TEXT DEFAULT NULL,
      last_notify_error TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`);
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_stbo_seller_user ON seller_telegram_bot_orders(seller_id, telegram_user_id, created_at DESC);');
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_stbo_parent ON seller_telegram_bot_orders(parent_order_id);');
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS seller_telegram_webhook_dedup (
      bot_public_id TEXT NOT NULL,
      update_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (bot_public_id, update_id)
    );`);
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_stwd_created ON seller_telegram_webhook_dedup(created_at);');
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS seller_telegram_link_tokens (
      token TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      member_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`);
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_stlt_seller_member ON seller_telegram_link_tokens(seller_id, member_id, expires_at DESC);');
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0080_seller_telegram_bot_v1');`);

    // Migration 0081: Seller Telegram Bot Wave 2 (per-chat rate limit + /stock owner sessions + restock watches)
    if (!stcCols.has('rate_window_started_at')) {
      statementsToApply.push('ALTER TABLE seller_telegram_customers ADD COLUMN rate_window_started_at TEXT DEFAULT NULL;');
    }
    if (!stcCols.has('rate_window_count')) {
      statementsToApply.push('ALTER TABLE seller_telegram_customers ADD COLUMN rate_window_count INTEGER NOT NULL DEFAULT 0;');
    }
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS seller_telegram_owner_sessions (
      seller_id TEXT NOT NULL,
      telegram_chat_id TEXT NOT NULL,
      action_type TEXT NOT NULL CHECK (action_type IN ('STOCK_LINES', 'STOCK_BLOCK')),
      target_product_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (seller_id, telegram_chat_id)
    );`);
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_stos_expires ON seller_telegram_owner_sessions(expires_at);');
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS seller_telegram_stock_watches (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      telegram_user_id TEXT NOT NULL,
      telegram_chat_id TEXT NOT NULL,
      lang TEXT NOT NULL DEFAULT 'vi' CHECK (lang IN ('vi', 'en')),
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'NOTIFIED', 'CANCELLED')),
      notified_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      lang_code TEXT DEFAULT NULL CHECK (lang_code IS NULL OR lang_code IN ('vi','en','zh','th','lo','ru')),
      UNIQUE(seller_id, product_id, telegram_user_id)
    );`);
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_stsw_seller_product_status ON seller_telegram_stock_watches(seller_id, product_id, status, created_at ASC);');
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_stsw_seller_user ON seller_telegram_stock_watches(seller_id, telegram_user_id, status);');
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0081_seller_telegram_bot_wave2');`);
  }

  // Base DDL above unconditionally ensures `ai_automation_logs` exists with all 26 columns (0068+0082+0083).
  const aiLogsTableEnsuredInBatch = statementsToApply.some((stmt) =>
    /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+ai_automation_logs\b/i.test(stmt)
  );

  // Migration 0082: AI Production Observability & Guardrails Wave 1 (Steps 2, 3, 7, 8)
  if (tableSet.has('ai_automation_logs')) {
    const aiCols0082 = [
      ['trace_id', 'ALTER TABLE ai_automation_logs ADD COLUMN trace_id TEXT DEFAULT NULL;'],
      ['prompt_tokens', 'ALTER TABLE ai_automation_logs ADD COLUMN prompt_tokens INTEGER NOT NULL DEFAULT 0;'],
      ['output_tokens', 'ALTER TABLE ai_automation_logs ADD COLUMN output_tokens INTEGER NOT NULL DEFAULT 0;'],
      ['cached_tokens', 'ALTER TABLE ai_automation_logs ADD COLUMN cached_tokens INTEGER NOT NULL DEFAULT 0;'],
      ['total_tokens', 'ALTER TABLE ai_automation_logs ADD COLUMN total_tokens INTEGER NOT NULL DEFAULT 0;'],
      ['input_snapshot', 'ALTER TABLE ai_automation_logs ADD COLUMN input_snapshot TEXT DEFAULT NULL;'],
      ['output_snapshot', 'ALTER TABLE ai_automation_logs ADD COLUMN output_snapshot TEXT DEFAULT NULL;'],
      ['guardrail_flags', 'ALTER TABLE ai_automation_logs ADD COLUMN guardrail_flags TEXT DEFAULT NULL;'],
      ['http_status', 'ALTER TABLE ai_automation_logs ADD COLUMN http_status INTEGER NOT NULL DEFAULT 200;'],
    ];
    for (const [col, ddl] of aiCols0082) {
      if (!aiLogCols.has(col)) {
        statementsToApply.push(ddl);
      }
    }
  }
  if (tableSet.has('ai_automation_logs') || aiLogsTableEnsuredInBatch) {
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_ai_logs_trace_id ON ai_automation_logs(trace_id);');
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0082_ai_observability_and_guardrails_v1');`);
  }

  // Migration 0083: AI Production Wave 2 (Steps 4, 5, 9, 10: D1 RAG KB + routing/tools/rag/cache columns)
  statementsToApply.push(`CREATE TABLE IF NOT EXISTS ai_knowledge_chunks (
    id TEXT PRIMARY KEY,
    source_doc TEXT NOT NULL,
    section_code TEXT NOT NULL DEFAULT '',
    canonical_path_vi TEXT NOT NULL,
    canonical_path_en TEXT NOT NULL,
    title_vi TEXT NOT NULL,
    title_en TEXT NOT NULL,
    content_vi TEXT NOT NULL,
    content_en TEXT NOT NULL,
    keywords_ascii TEXT NOT NULL DEFAULT '',
    priority INTEGER NOT NULL DEFAULT 50,
    is_active INTEGER NOT NULL DEFAULT 1,
    is_custom INTEGER NOT NULL DEFAULT 0,
    content_hash TEXT NOT NULL DEFAULT '',
    updated_by TEXT DEFAULT 'system',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );`);
  statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_ai_kb_active_doc ON ai_knowledge_chunks(is_active, source_doc, priority DESC);');
  if (tableSet.has('ai_automation_logs')) {
    const aiCols0083 = [
      ['routing_tier', 'ALTER TABLE ai_automation_logs ADD COLUMN routing_tier TEXT DEFAULT NULL;'],
      ['tools_used', 'ALTER TABLE ai_automation_logs ADD COLUMN tools_used TEXT DEFAULT NULL;'],
      ['rag_sources', 'ALTER TABLE ai_automation_logs ADD COLUMN rag_sources TEXT DEFAULT NULL;'],
      ['cache_mode', 'ALTER TABLE ai_automation_logs ADD COLUMN cache_mode TEXT DEFAULT NULL;'],
    ];
    for (const [col, ddl] of aiCols0083) {
      if (!aiLogCols.has(col)) {
        statementsToApply.push(ddl);
      }
    }
  }
  if (tableSet.has('ai_automation_logs') || aiLogsTableEnsuredInBatch) {
    statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_ai_logs_routing_tier ON ai_automation_logs(routing_tier, created_at DESC);');
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0083_ai_rag_tools_cache_routing_v2');`);
  }

  // Migration 0084: Multi-Tier Shopee & TikTok Deal Hunter Engine v1
  statementsToApply.push(`CREATE TABLE IF NOT EXISTS deal_hunter_providers (
    provider_id TEXT PRIMARY KEY CHECK (provider_id IN ('D1_CATALOG', 'ACCESSTRADE', 'SHOPEE_OPENAPI', 'TIKTOK_PARTNER')),
    enabled INTEGER NOT NULL DEFAULT 0,
    encrypted_credentials_json TEXT NOT NULL DEFAULT '',
    commission_default_pct REAL NOT NULL DEFAULT 8.0,
    auto_settle_postback INTEGER NOT NULL DEFAULT 0,
    last_health_status TEXT DEFAULT 'NOT_CONFIGURED',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );`);
  statementsToApply.push(`CREATE TABLE IF NOT EXISTS seller_deal_hunter_configs (
    seller_id TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 0,
    approval_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED')),
    approved_by TEXT DEFAULT NULL,
    approved_at TEXT DEFAULT NULL,
    admin_locked INTEGER NOT NULL DEFAULT 0,
    lock_reason TEXT DEFAULT NULL,
    credential_mode TEXT NOT NULL DEFAULT 'PLATFORM_POOL' CHECK (credential_mode IN ('PLATFORM_POOL', 'SELLER_CUSTOM')),
    encrypted_credentials_json TEXT NOT NULL DEFAULT '',
    mech_internal_shop_match INTEGER NOT NULL DEFAULT 1,
    mech_cross_platform_compare INTEGER NOT NULL DEFAULT 1,
    mech_core_cashback INTEGER NOT NULL DEFAULT 1,
    mech_hidden_vouchers INTEGER NOT NULL DEFAULT 1,
    mech_video_live_deals INTEGER NOT NULL DEFAULT 1,
    admin_override_json TEXT NOT NULL DEFAULT '{}',
    custom_split_json TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );`);
  statementsToApply.push(`CREATE TABLE IF NOT EXISTS deal_hunter_curated_offers (
    id TEXT PRIMARY KEY,
    scope_seller_id TEXT DEFAULT NULL,
    platform TEXT NOT NULL CHECK (platform IN ('SHOPEE', 'TIKTOK')),
    external_shop_id TEXT NOT NULL DEFAULT '',
    external_item_id TEXT NOT NULL DEFAULT '',
    normalized_keywords TEXT NOT NULL,
    title TEXT NOT NULL,
    image_url TEXT NOT NULL DEFAULT '',
    listed_price_vnd INTEGER NOT NULL,
    original_price_vnd INTEGER NOT NULL DEFAULT 0,
    shop_name TEXT NOT NULL DEFAULT '',
    is_mall INTEGER NOT NULL DEFAULT 0,
    rating_star REAL NOT NULL DEFAULT 4.9,
    sold_count INTEGER NOT NULL DEFAULT 0,
    commission_pct REAL NOT NULL DEFAULT 8.0,
    target_url TEXT NOT NULL,
    video_live_deal_url TEXT NOT NULL DEFAULT '',
    video_live_discount_vnd INTEGER NOT NULL DEFAULT 0,
    linked_internal_product_id TEXT DEFAULT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );`);
  statementsToApply.push(`CREATE TABLE IF NOT EXISTS deal_hunter_vouchers (
    id TEXT PRIMARY KEY,
    scope_seller_id TEXT DEFAULT NULL,
    platform TEXT NOT NULL CHECK (platform IN ('SHOPEE', 'TIKTOK', 'ALL')),
    code TEXT NOT NULL,
    title TEXT NOT NULL,
    category_keyword TEXT NOT NULL DEFAULT '',
    external_shop_id TEXT NOT NULL DEFAULT '',
    discount_type TEXT NOT NULL DEFAULT 'PERCENT' CHECK (discount_type IN ('PERCENT', 'FIXED')),
    discount_value INTEGER NOT NULL,
    max_discount_vnd INTEGER NOT NULL DEFAULT 50000,
    min_order_vnd INTEGER NOT NULL DEFAULT 0,
    valid_until TEXT DEFAULT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );`);
  statementsToApply.push(`CREATE TABLE IF NOT EXISTS deal_hunter_clicks (
    click_code TEXT PRIMARY KEY,
    buyer_member_id TEXT DEFAULT NULL,
    context_seller_id TEXT DEFAULT NULL,
    source_surface TEXT NOT NULL CHECK (source_surface IN ('MALL_PAGE', 'SELLER_TAB')),
    input_platform TEXT NOT NULL CHECK (input_platform IN ('SHOPEE', 'TIKTOK')),
    input_url TEXT NOT NULL,
    external_item_id TEXT NOT NULL DEFAULT '',
    target_platform TEXT NOT NULL,
    credential_mode TEXT NOT NULL CHECK (credential_mode IN ('PLATFORM_POOL', 'SELLER_CUSTOM')),
    listed_price_vnd INTEGER NOT NULL DEFAULT 0,
    estimated_cashback_core INTEGER NOT NULL DEFAULT 0,
    snapshot_split_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );`);
  statementsToApply.push(`CREATE TABLE IF NOT EXISTS deal_hunter_conversions (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    external_order_id TEXT NOT NULL,
    click_code TEXT DEFAULT NULL,
    buyer_member_id TEXT DEFAULT NULL,
    context_seller_id TEXT DEFAULT NULL,
    credential_mode TEXT NOT NULL DEFAULT 'PLATFORM_POOL' CHECK (credential_mode IN ('PLATFORM_POOL', 'SELLER_CUSTOM')),
    order_amount_vnd INTEGER NOT NULL DEFAULT 0,
    gross_commission_vnd INTEGER NOT NULL DEFAULT 0,
    platform_share_core INTEGER NOT NULL DEFAULT 0,
    seller_commission_core INTEGER NOT NULL DEFAULT 0,
    buyer_cashback_core INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    reject_reason TEXT DEFAULT NULL,
    settled_by TEXT DEFAULT NULL,
    settled_at TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(provider, external_order_id)
  );`);
  statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_dh_seller_cfg_status ON seller_deal_hunter_configs(approval_status, admin_locked, enabled, updated_at DESC);');
  statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_dh_offers_lookup ON deal_hunter_curated_offers(is_active, platform, external_item_id);');
  statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_dh_offers_scope ON deal_hunter_curated_offers(scope_seller_id, is_active, updated_at DESC);');
  statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_dh_vouchers_lookup ON deal_hunter_vouchers(is_active, platform, scope_seller_id);');
  statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_dh_clicks_buyer ON deal_hunter_clicks(buyer_member_id, created_at DESC);');
  statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_dh_clicks_seller ON deal_hunter_clicks(context_seller_id, created_at DESC);');
  statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_dh_conv_status ON deal_hunter_conversions(status, created_at DESC);');
  statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_dh_conv_buyer ON deal_hunter_conversions(buyer_member_id, status, created_at DESC);');
  statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_dh_conv_seller ON deal_hunter_conversions(context_seller_id, status, created_at DESC);');
  statementsToApply.push(`CREATE TABLE IF NOT EXISTS system_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );`);
  if (!alreadyHas0084) {
    statementsToApply.push(`INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES
      ('deal_hunter_master_enabled', 'true', datetime('now')),
      ('deal_hunter_public_page_enabled', 'true', datetime('now')),
      ('deal_hunter_require_seller_approval', 'true', datetime('now')),
      ('deal_hunter_allow_seller_custom_keys', 'true', datetime('now')),
      ('deal_hunter_allow_cross_mall_in_subshop', 'false', datetime('now')),
      ('deal_hunter_mech_internal_shop_match', 'true', datetime('now')),
      ('deal_hunter_mech_cross_platform_compare', 'true', datetime('now')),
      ('deal_hunter_mech_core_cashback', 'true', datetime('now')),
      ('deal_hunter_mech_hidden_vouchers', 'true', datetime('now')),
      ('deal_hunter_mech_video_live_deals', 'true', datetime('now')),
      ('deal_hunter_split_json', '{"platform":30,"seller":20,"buyer_cashback":50}', datetime('now'));`);
    statementsToApply.push(`INSERT OR IGNORE INTO deal_hunter_providers (provider_id, enabled, encrypted_credentials_json, commission_default_pct, auto_settle_postback, last_health_status, updated_at) VALUES
      ('D1_CATALOG', 1, '', 8.0, 0, 'ACTIVE_D1_VAULT', datetime('now')),
      ('ACCESSTRADE', 0, '', 7.5, 0, 'NOT_CONFIGURED', datetime('now')),
      ('SHOPEE_OPENAPI', 0, '', 8.5, 0, 'NOT_CONFIGURED', datetime('now')),
      ('TIKTOK_PARTNER', 0, '', 9.0, 0, 'NOT_CONFIGURED', datetime('now'));`);
    statementsToApply.push(`INSERT OR IGNORE INTO deal_hunter_curated_offers (
      id, scope_seller_id, platform, external_shop_id, external_item_id, normalized_keywords,
      title, image_url, listed_price_vnd, original_price_vnd, shop_name, is_mall,
      rating_star, sold_count, commission_pct, target_url, video_live_deal_url,
      video_live_discount_vnd, linked_internal_product_id, is_active, created_at, updated_at
    ) VALUES
      ('dho_seed_sony_shopee', NULL, 'SHOPEE', '88201921', '24918273610', 'sony wh ch720n wireless anc headphones bluetooth', 'Sony WH-CH720N Wireless ANC Headphones (Official Mall)', '/package-placeholder.svg', 2190000, 2990000, 'Sony Official Mall', 1, 4.9, 4820, 8.0, 'https://shopee.vn/Sony-WH-CH720N-Wireless-ANC-Headphones-i.88201921.24918273610', 'https://sv.shopee.vn/share-video/sony-wh-ch720n-live-deal-24918273610', 120000, NULL, 1, datetime('now'), datetime('now')),
      ('dho_seed_sony_tiktok', NULL, 'TIKTOK', '7495820192', '1729481928374651920', 'sony wh ch720n wireless anc headphones bluetooth', 'Sony WH-CH720N Wireless ANC Headphones - TikTok Mall', '/package-placeholder.svg', 2050000, 2990000, 'Sony Audio Official', 1, 4.9, 6150, 9.0, 'https://shop.tiktok.com/view/product/1729481928374651920', 'https://www.tiktok.com/@sonyaudio.official/video/7391827364519283985', 150000, NULL, 1, datetime('now'), datetime('now')),
      ('dho_seed_anker_shopee', NULL, 'SHOPEE', '31928471', '25819203847', 'anker maggo qi2 10000mah magnetic wireless power bank a1654', 'Anker MagGo Qi2 10000mAh Magnetic Power Bank A1654', '/package-placeholder.svg', 1150000, 1590000, 'Anker Flagship Mall', 1, 4.9, 9340, 8.5, 'https://shopee.vn/Anker-MagGo-Qi2-10000mAh-Magnetic-Power-Bank-A1654-i.31928471.25819203847', 'https://sv.shopee.vn/share-video/anker-maggo-qi2-a1654-25819203847', 80000, NULL, 1, datetime('now'), datetime('now')),
      ('dho_seed_anker_tiktok', NULL, 'TIKTOK', '7491029384', '1729502938475610293', 'anker maggo qi2 10000mah magnetic wireless power bank a1654', 'Anker MagGo Qi2 10000mAh Magnetic Power Bank A1654', '/package-placeholder.svg', 1260000, 1590000, 'Anker Official Store', 1, 4.8, 5120, 9.0, 'https://shop.tiktok.com/view/product/1729502938475610293', 'https://www.tiktok.com/@anker.official/video/7395029384756102931', 90000, NULL, 1, datetime('now'), datetime('now')),
      ('dho_seed_logitech_shopee', NULL, 'SHOPEE', '55192837', '23192837465', 'logitech mx anywhere 3s silent wireless bluetooth mouse', 'Logitech MX Anywhere 3S Silent Wireless Mouse', '/package-placeholder.svg', 1490000, 1990000, 'Logitech Official Shop', 1, 5.0, 7290, 8.0, 'https://shopee.vn/Logitech-MX-Anywhere-3S-Silent-Wireless-Mouse-i.55192837.23192837465', 'https://sv.shopee.vn/share-video/logitech-mx-anywhere-3s-23192837465', 100000, NULL, 1, datetime('now'), datetime('now')),
      ('dho_seed_logitech_tiktok', NULL, 'TIKTOK', '7493847561', '1729618273645519283', 'logitech mx anywhere 3s silent wireless bluetooth mouse', 'Logitech MX Anywhere 3S Silent Wireless Mouse', '/package-placeholder.svg', 1390000, 1990000, 'Logitech Official Mall', 1, 4.9, 4410, 9.0, 'https://shop.tiktok.com/view/product/1729618273645519283', 'https://www.tiktok.com/@logitech.official/video/7396182736455192830', 110000, NULL, 1, datetime('now'), datetime('now'));`);
    statementsToApply.push(`INSERT OR IGNORE INTO deal_hunter_vouchers (
      id, scope_seller_id, platform, code, title, category_keyword, external_shop_id,
      discount_type, discount_value, max_discount_vnd, min_order_vnd, valid_until, is_active, created_at
    ) VALUES
      ('dhv_seed_shopee_mall12', NULL, 'SHOPEE', 'SPMALL12', 'SHOPEE MALL 12% OFF (MAX 100K)', '', '', 'PERCENT', 12, 100000, 500000, NULL, 1, datetime('now')),
      ('dhv_seed_shopee_video50', NULL, 'SHOPEE', 'SPVIDEO50K', 'SHOPEE VIDEO 50K EXTRA', '', '', 'FIXED', 50000, 50000, 300000, NULL, 1, datetime('now')),
      ('dhv_seed_tiktok_live15', NULL, 'TIKTOK', 'TTLIVE15', 'TIKTOK LIVE 15% OFF (MAX 120K)', '', '', 'PERCENT', 15, 120000, 500000, NULL, 1, datetime('now')),
      ('dhv_seed_tiktok_shop60', NULL, 'TIKTOK', 'TTSHOP60K', 'TIKTOK SHOPMALL 60K OFF', '', '', 'FIXED', 60000, 60000, 400000, NULL, 1, datetime('now'));`);
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0084_deal_hunter_multi_platform_v1');`);
  }

  // Migration 0085: Seller Auto-Approve Metadata
  if (tableSet.has('sellers')) {
    if (!sellerCols.has('approval_mode')) {
      statementsToApply.push('ALTER TABLE sellers ADD COLUMN approval_mode TEXT DEFAULT NULL;');
    }
    if (!sellerCols.has('auto_approved_at')) {
      statementsToApply.push('ALTER TABLE sellers ADD COLUMN auto_approved_at TEXT DEFAULT NULL;');
    }
    if (!sellerCols.has('auto_approved_risk_score')) {
      statementsToApply.push('ALTER TABLE sellers ADD COLUMN auto_approved_risk_score INTEGER DEFAULT NULL;');
    }
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0085_seller_auto_approve_metadata');`);
  }

  // Migration 0086: Hot Query Composite Indexes (Group 4)
  const migration0086Indexes = [
    ['inventory_codes', 'idx_inventory_codes_created_at', ['created_at'], 'CREATE INDEX IF NOT EXISTS idx_inventory_codes_created_at ON inventory_codes(created_at DESC);'],
    ['seller_sepay_configs', 'idx_seller_sepay_enabled_seller', ['is_enabled', 'seller_id'], 'CREATE INDEX IF NOT EXISTS idx_seller_sepay_enabled_seller ON seller_sepay_configs(is_enabled, seller_id);'],
    ['games', 'idx_games_active_last_code_release', ['is_active', 'last_code_at', 'release_date'], 'CREATE INDEX IF NOT EXISTS idx_games_active_last_code_release ON games(is_active, last_code_at DESC, release_date DESC);'],
    ['games', 'idx_games_active_release_last_code', ['is_active', 'release_date', 'last_code_at'], 'CREATE INDEX IF NOT EXISTS idx_games_active_release_last_code ON games(is_active, release_date DESC, last_code_at DESC);'],
    ['games', 'idx_games_active_rating_codes', ['is_active', 'rating', 'active_codes_count'], 'CREATE INDEX IF NOT EXISTS idx_games_active_rating_codes ON games(is_active, rating DESC, active_codes_count DESC);'],
    ['games', 'idx_games_active_category_status', ['is_active', 'category', 'status'], 'CREATE INDEX IF NOT EXISTS idx_games_active_category_status ON games(is_active, category, status);'],
    ['store_products', 'idx_store_products_active_created', ['is_active', 'created_at'], 'CREATE INDEX IF NOT EXISTS idx_store_products_active_created ON store_products(is_active, created_at DESC);'],
    ['store_products', 'idx_store_products_active_sold_created', ['is_active', 'sold_count', 'created_at'], 'CREATE INDEX IF NOT EXISTS idx_store_products_active_sold_created ON store_products(is_active, sold_count DESC, created_at DESC);'],
    ['products', 'idx_products_active_industry_created', ['is_active', 'industry_id', 'created_at'], 'CREATE INDEX IF NOT EXISTS idx_products_active_industry_created ON products(is_active, industry_id, created_at DESC);'],
    ['products', 'idx_products_active_category_created', ['is_active', 'category_id', 'created_at'], 'CREATE INDEX IF NOT EXISTS idx_products_active_category_created ON products(is_active, category_id, created_at DESC);'],
    ['sellers', 'idx_sellers_deleted_created', ['deleted_at', 'created_at'], 'CREATE INDEX IF NOT EXISTS idx_sellers_deleted_created ON sellers(deleted_at, created_at DESC);'],
    ['sellers', 'idx_sellers_status_deleted_created', ['status', 'deleted_at', 'created_at'], 'CREATE INDEX IF NOT EXISTS idx_sellers_status_deleted_created ON sellers(status, deleted_at, created_at DESC);'],
    ['seller_products', 'idx_seller_products_seller_status_del_created', ['seller_id', 'status', 'deleted_at', 'created_at'], 'CREATE INDEX IF NOT EXISTS idx_seller_products_seller_status_del_created ON seller_products(seller_id, status, deleted_at, created_at DESC);'],
    ['seller_products', 'idx_seller_products_status_del_created', ['status', 'deleted_at', 'created_at'], 'CREATE INDEX IF NOT EXISTS idx_seller_products_status_del_created ON seller_products(status, deleted_at, created_at DESC);'],
    ['orders', 'idx_orders_member_created', ['member_id', 'created_at'], 'CREATE INDEX IF NOT EXISTS idx_orders_member_created ON orders(member_id, created_at DESC);'],
    ['orders', 'idx_orders_created_at', ['created_at'], 'CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at DESC);'],
    ['seller_orders', 'idx_seller_orders_supplier_created', ['supplier_seller_id', 'created_at'], 'CREATE INDEX IF NOT EXISTS idx_seller_orders_supplier_created ON seller_orders(supplier_seller_id, created_at DESC);'],
    ['seller_orders', 'idx_seller_orders_deleted_created', ['deleted_at', 'created_at'], 'CREATE INDEX IF NOT EXISTS idx_seller_orders_deleted_created ON seller_orders(deleted_at, created_at DESC);'],
    ['wallet_transactions', 'idx_wallet_tx_member_created', ['member_id', 'created_at'], 'CREATE INDEX IF NOT EXISTS idx_wallet_tx_member_created ON wallet_transactions(member_id, created_at DESC);'],
    ['wallet_transactions', 'idx_wallet_tx_email_created', ['member_email', 'created_at'], 'CREATE INDEX IF NOT EXISTS idx_wallet_tx_email_created ON wallet_transactions(member_email, created_at DESC);'],
    ['wallet_transactions', 'idx_wallet_tx_created_at', ['created_at'], 'CREATE INDEX IF NOT EXISTS idx_wallet_tx_created_at ON wallet_transactions(created_at DESC);'],
    ['wallet_transactions', 'idx_wallet_tx_type_status_created', ['type', 'status', 'created_at'], 'CREATE INDEX IF NOT EXISTS idx_wallet_tx_type_status_created ON wallet_transactions(type, status, created_at DESC);'],
    ['security_logs', 'idx_security_logs_action_created', ['action', 'created_at'], 'CREATE INDEX IF NOT EXISTS idx_security_logs_action_created ON security_logs(action, created_at DESC);'],
    ['security_logs', 'idx_security_logs_created_at', ['created_at'], 'CREATE INDEX IF NOT EXISTS idx_security_logs_created_at ON security_logs(created_at DESC);'],
    ['security_logs', 'idx_security_logs_target_created', ['target_id', 'created_at'], 'CREATE INDEX IF NOT EXISTS idx_security_logs_target_created ON security_logs(target_id, created_at DESC);'],
    ['chat_messages', 'idx_chat_msg_sender_created', ['sender_member_id', 'created_at', 'message_type'], 'CREATE INDEX IF NOT EXISTS idx_chat_msg_sender_created ON chat_messages(sender_member_id, created_at, message_type);'],
    ['chat_conversations', 'idx_chat_conv_seller_channel_time', ['seller_id', 'channel_type', 'last_message_at'], 'CREATE INDEX IF NOT EXISTS idx_chat_conv_seller_channel_time ON chat_conversations(seller_id, channel_type, last_message_at DESC);'],
    ['chat_conversations', 'idx_chat_conv_buyer_channel_time', ['buyer_member_id', 'channel_type', 'last_message_at'], 'CREATE INDEX IF NOT EXISTS idx_chat_conv_buyer_channel_time ON chat_conversations(buyer_member_id, channel_type, last_message_at DESC);'],
  ];
  // P2-11 (H5-3): Project tables and columns created/altered earlier in `statementsToApply`
  // so 0086 & 0087 indexes are NOT skipped on fresh/bootstrap upgrades and migrations are ONLY
  // stamped when 100% of their indexes exist or are scheduled in this batch.
  const projectedTableSet = new Set(tableSet);
  const projectedTableCols = Object.fromEntries(
    Object.entries(tableCols0086).map(([tbl, cols]) => [tbl, new Set(cols)])
  );
  const ensureProjectedCols = (tbl) => {
    if (!projectedTableCols[tbl]) projectedTableCols[tbl] = new Set();
    return projectedTableCols[tbl];
  };
  for (const stmt of statementsToApply) {
    const createMatch = String(stmt).match(
      /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+["`]?([a-zA-Z0-9_]+)["`]?\s*\(([\s\S]*)\)/i
    );
    if (createMatch) {
      const tbl = createMatch[1];
      projectedTableSet.add(tbl);
      const colSet = ensureProjectedCols(tbl);
      const bodyLines = createMatch[2].split(/\r?\n/);
      for (const rawLine of bodyLines) {
        const trimmed = rawLine.trim();
        if (!trimmed || /^(?:PRIMARY|UNIQUE|FOREIGN|CHECK|CONSTRAINT)\b/i.test(trimmed)) continue;
        const colMatch = trimmed.match(/^["`]?([a-zA-Z_][a-zA-Z0-9_]*)["`]?\s+(?:TEXT|INTEGER|REAL|NUMERIC|BLOB)\b/i);
        if (colMatch) colSet.add(colMatch[1]);
      }
      continue;
    }
    const alterMatch = String(stmt).match(
      /ALTER\s+TABLE\s+["`]?([a-zA-Z0-9_]+)["`]?\s+ADD\s+COLUMN\s+["`]?([a-zA-Z0-9_]+)["`]?/i
    );
    if (alterMatch) {
      const [, tbl, col] = alterMatch;
      projectedTableSet.add(tbl);
      ensureProjectedCols(tbl).add(col);
    }
  }

  const applicable0086Indexes = migration0086Indexes.filter(
    ([tblName, , reqCols]) =>
      projectedTableSet.has(tblName) && reqCols.every((c) => projectedTableCols[tblName]?.has(c))
  );
  const scheduled0086Indexes = new Set();
  for (const [, idxName, , ddlSql] of applicable0086Indexes) {
    if (!existingIndexSet.has(idxName)) {
      statementsToApply.push(ddlSql);
      scheduled0086Indexes.add(idxName);
    }
  }
  const all0086IndexesPresentOrScheduled =
    applicable0086Indexes.length === migration0086Indexes.length &&
    migration0086Indexes.every(([, idxName]) => existingIndexSet.has(idxName) || scheduled0086Indexes.has(idxName));
  if (!alreadyHas0086 && all0086IndexesPresentOrScheduled) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0086_hot_query_composite_indexes');`);
  }

  // Migration 0087: Audit Hot Query Composite & Expression Indexes (P2-9, P2-10, LOW-2)
  const migration0087Indexes = [
    [
      'seller_products',
      'idx_seller_products_storefront_featured_created',
      ['seller_id', 'status', 'deleted_at', 'is_featured', 'created_at'],
      'CREATE INDEX IF NOT EXISTS idx_seller_products_storefront_featured_created ON seller_products(seller_id, status, deleted_at, COALESCE(is_featured, 0) DESC, created_at DESC);',
    ],
    [
      'deal_hunter_vouchers',
      'idx_dh_vouchers_active_scope_discount',
      ['is_active', 'scope_seller_id', 'discount_value'],
      'CREATE INDEX IF NOT EXISTS idx_dh_vouchers_active_scope_discount ON deal_hunter_vouchers(is_active, scope_seller_id, discount_value DESC);',
    ],
    [
      'deal_hunter_curated_offers',
      'idx_dh_offers_active_scope_price',
      ['is_active', 'scope_seller_id', 'listed_price_vnd'],
      'CREATE INDEX IF NOT EXISTS idx_dh_offers_active_scope_price ON deal_hunter_curated_offers(is_active, scope_seller_id, listed_price_vnd ASC);',
    ],
    [
      'deal_hunter_clicks',
      'idx_dh_clicks_created',
      ['created_at'],
      'CREATE INDEX IF NOT EXISTS idx_dh_clicks_created ON deal_hunter_clicks(created_at DESC);',
    ],
    [
      'deal_hunter_conversions',
      'idx_dh_conv_created',
      ['created_at'],
      'CREATE INDEX IF NOT EXISTS idx_dh_conv_created ON deal_hunter_conversions(created_at DESC);',
    ],
    [
      'deal_hunter_conversions',
      'idx_dh_conv_buyer_created',
      ['buyer_member_id', 'created_at'],
      'CREATE INDEX IF NOT EXISTS idx_dh_conv_buyer_created ON deal_hunter_conversions(buyer_member_id, created_at DESC);',
    ],
  ];
  const applicable0087Indexes = migration0087Indexes.filter(
    ([tblName, , reqCols]) =>
      projectedTableSet.has(tblName) && reqCols.every((c) => projectedTableCols[tblName]?.has(c))
  );
  const scheduled0087Indexes = new Set();
  for (const [, idxName, , ddlSql] of applicable0087Indexes) {
    if (!existingIndexSet.has(idxName)) {
      statementsToApply.push(ddlSql);
      scheduled0087Indexes.add(idxName);
    }
  }
  const all0087IndexesPresentOrScheduled =
    applicable0087Indexes.length === migration0087Indexes.length &&
    migration0087Indexes.every(([, idxName]) => existingIndexSet.has(idxName) || scheduled0087Indexes.has(idxName));
  if (!alreadyHas0087 && all0087IndexesPresentOrScheduled) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0087_audit_hot_indexes_v1');`);
  }

  // Migration 0088: Business Logic Hardening v1 (Wave 1 P0: BL-01..BL-12)
  if (!memberCols.has('session_revoked_at')) {
    statementsToApply.push('ALTER TABLE members ADD COLUMN session_revoked_at INTEGER DEFAULT NULL;');
  }
  if (projectedTableSet.has('sponsored_campaigns') && !spCampCols.has('current_term_paid_core')) {
    statementsToApply.push('ALTER TABLE sponsored_campaigns ADD COLUMN current_term_paid_core INTEGER DEFAULT NULL;');
  }
  if (projectedTableSet.has('seller_momo_transactions') && !smtCols.has('refund_request_id')) {
    statementsToApply.push('ALTER TABLE seller_momo_transactions ADD COLUMN refund_request_id TEXT DEFAULT NULL;');
  }
  if (memberCols.has('username') && !existingIndexSet.has('idx_members_username_lower_unique')) {
    statementsToApply.push(
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_members_username_lower_unique ON members(LOWER(TRIM(username))) WHERE username IS NOT NULL AND TRIM(username) != '';`
    );
  }
  if (projectedTableSet.has('giveaway_codes') && !existingIndexSet.has('idx_giveaway_codes_unique_content')) {
    statementsToApply.push(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_giveaway_codes_unique_content ON giveaway_codes(giveaway_id, code_content);'
    );
  }
  if (projectedTableSet.has('mission_submissions') && !existingIndexSet.has('idx_mission_sub_user_mission_created')) {
    statementsToApply.push(
      'CREATE INDEX IF NOT EXISTS idx_mission_sub_user_mission_created ON mission_submissions(mission_id, user_id, created_at DESC);'
    );
  }
  if (!alreadyHas0088) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0088_business_logic_hardening_v1');`);
  }

  // Migration 0089: Seller Quotas, Lifecycle & Promo Auto-Extension v1
  if (projectedTableSet.has('sellers')) {
    const seller0089Cols = [
      ['is_auto_provisioned', 'ALTER TABLE sellers ADD COLUMN is_auto_provisioned INTEGER NOT NULL DEFAULT 0;'],
      ['trial_clock_started_at', 'ALTER TABLE sellers ADD COLUMN trial_clock_started_at TEXT DEFAULT NULL;'],
      ['expires_at', 'ALTER TABLE sellers ADD COLUMN expires_at TEXT DEFAULT NULL;'],
      ['max_products_override', 'ALTER TABLE sellers ADD COLUMN max_products_override INTEGER DEFAULT NULL;'],
      ['max_images_per_product_override', 'ALTER TABLE sellers ADD COLUMN max_images_per_product_override INTEGER DEFAULT NULL;'],
      ['promo_abuse_strikes', 'ALTER TABLE sellers ADD COLUMN promo_abuse_strikes INTEGER NOT NULL DEFAULT 0;'],
      ['promo_extension_banned', 'ALTER TABLE sellers ADD COLUMN promo_extension_banned INTEGER NOT NULL DEFAULT 0;'],
    ];
    for (const [colName, ddlSql] of seller0089Cols) {
      if (!sellerCols.has(colName)) {
        statementsToApply.push(ddlSql);
      }
    }
    if (!existingIndexSet.has('idx_sellers_status_expires')) {
      statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_sellers_status_expires ON sellers(status, expires_at);');
    }
  }
  statementsToApply.push(`
    CREATE TABLE IF NOT EXISTS seller_promo_codes (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      expires_at TEXT NOT NULL,
      used_at TEXT DEFAULT NULL,
      submission_id TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  if (!existingIndexSet.has('idx_seller_promo_codes_seller')) {
    statementsToApply.push(
      'CREATE INDEX IF NOT EXISTS idx_seller_promo_codes_seller ON seller_promo_codes(seller_id, status, expires_at);'
    );
  }
  statementsToApply.push(`
    CREATE TABLE IF NOT EXISTS seller_promo_submissions (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      member_id TEXT NOT NULL,
      verification_code TEXT NOT NULL,
      platform TEXT NOT NULL,
      raw_url TEXT NOT NULL,
      canonical_url TEXT NOT NULL,
      normalized_url_hash TEXT NOT NULL,
      fetched_title TEXT DEFAULT '',
      fetched_author TEXT DEFAULT '',
      author_url TEXT DEFAULT '',
      author_key_hash TEXT DEFAULT '',
      fetched_excerpt TEXT DEFAULT '',
      content_length INTEGER NOT NULL DEFAULT 0,
      rule_score INTEGER NOT NULL DEFAULT 0,
      ai_score INTEGER NOT NULL DEFAULT 0,
      final_score INTEGER NOT NULL DEFAULT 0,
      scoring_mode TEXT NOT NULL DEFAULT 'HYBRID_AI',
      awarded_days INTEGER NOT NULL DEFAULT 0,
      effective_days_added REAL NOT NULL DEFAULT 0,
      prev_expires_at TEXT DEFAULT NULL,
      next_expires_at TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'REJECTED',
      reject_code TEXT DEFAULT NULL,
      reject_reason TEXT DEFAULT NULL,
      ai_reasoning TEXT DEFAULT '',
      audit_due_at TEXT DEFAULT NULL,
      audit_status TEXT NOT NULL DEFAULT 'SKIPPED',
      audit_retry_count INTEGER NOT NULL DEFAULT 0,
      audited_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  if (!existingIndexSet.has('idx_seller_promo_sub_url_unique')) {
    statementsToApply.push(
      "CREATE UNIQUE INDEX IF NOT EXISTS idx_seller_promo_sub_url_unique ON seller_promo_submissions(normalized_url_hash) WHERE status IN ('APPROVED', 'CLAWED_BACK');"
    );
  }
  if (!existingIndexSet.has('idx_seller_promo_sub_seller')) {
    statementsToApply.push(
      'CREATE INDEX IF NOT EXISTS idx_seller_promo_sub_seller ON seller_promo_submissions(seller_id, created_at DESC);'
    );
  }
  if (!existingIndexSet.has('idx_seller_promo_sub_audit')) {
    statementsToApply.push(
      'CREATE INDEX IF NOT EXISTS idx_seller_promo_sub_audit ON seller_promo_submissions(status, audit_status, audit_due_at);'
    );
  }
  if (!existingIndexSet.has('idx_seller_promo_sub_author')) {
    statementsToApply.push(
      'CREATE INDEX IF NOT EXISTS idx_seller_promo_sub_author ON seller_promo_submissions(author_key_hash, status);'
    );
  }
  if (!isVerifyOnly && !alreadyHas0089 && projectedTableSet.has('system_settings')) {
    try {
      const cfgQueryRes = executeD1Batch({
        sql: "SELECT value FROM system_settings WHERE key = 'wcg_marketplace_config_v1' LIMIT 1;",
      });
      const rawCfgVal = cfgQueryRes?.[0]?.results?.[0]?.value;
      if (typeof rawCfgVal === 'string' && rawCfgVal.trim()) {
        const parsedCfg = JSON.parse(rawCfgVal);
        if (parsedCfg && typeof parsedCfg === 'object' && !Array.isArray(parsedCfg)) {
          let changed = false;
          if (parsedCfg.default_trial_order_max === 200) {
            parsedCfg.default_trial_order_max = 0;
            changed = true;
          }
          const defaults0089 = {
            default_trial_max_images: 4,
            default_trial_initial_days: 7,
            trial_extended_threshold_days: 30,
            trial_extended_product_limit: 20,
            trial_extended_max_images: 9,
            default_active_product_limit: 0,
            default_active_max_images: 10,
            promo_max_cap_days: 60,
            auto_provision_default_shop_on_register: true,
            promo_auto_approve_enabled: true,
            promo_daily_submit_limit: 5,
            promo_min_pass_score: 40,
            promo_audit_hours: 48,
            promo_max_strikes: 3,
            promo_max_shops_per_author: 2,
            promo_tier_days: { tier1: 3, tier2: 5, tier3: 7, tier4: 10, tier5: 14 },
          };
          for (const [k, defVal] of Object.entries(defaults0089)) {
            if (parsedCfg[k] === undefined) {
              parsedCfg[k] = defVal;
              changed = true;
            }
          }
          if (changed) {
            const escapedJson = JSON.stringify(parsedCfg).replace(/'/g, "''");
            statementsToApply.push(
              `UPDATE system_settings SET value = '${escapedJson}', updated_at = datetime('now') WHERE key = 'wcg_marketplace_config_v1';`
            );
          }
        }
      }
    } catch {
      // Ignore non-JSON or missing settings row during bootstrap migration
    }
  }
  if (!alreadyHas0089) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0089_seller_quotas_and_promo_extension_v1');`);
  }

  // ── 0090_platform_wallet_kill_switch_v1 (Fail-Closed Platform Wallet Kill-Switch) ──
  if (!isVerifyOnly && !alreadyHas0090 && projectedTableSet.has('system_settings')) {
    statementsToApply.push(
      `UPDATE system_settings SET value = json_set(value, '$.platform_wallet_enabled', json('false')), updated_at = datetime('now') WHERE key = 'wcg_marketplace_config_v1' AND json_valid(value) = 1 AND json_type(value) = 'object' AND COALESCE(json_type(value, '$.platform_wallet_enabled'), '') NOT IN ('true', 'false');`
    );
  }
  if (!alreadyHas0090) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0090_platform_wallet_kill_switch_v1');`);
  }

  // ── 0091_seller_crypto_and_alipay_gateways_v1 (Direct Crypto & Alipay Gateways) ──
  statementsToApply.push(
    `CREATE TABLE IF NOT EXISTS seller_crypto_config (
      seller_id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'NOWPAYMENTS',
      merchant_id TEXT NOT NULL DEFAULT '',
      api_key_encrypted TEXT DEFAULT NULL,
      api_key_prefix TEXT DEFAULT NULL,
      ipn_secret_encrypted TEXT DEFAULT NULL,
      ipn_secret_prefix TEXT DEFAULT NULL,
      public_key_encrypted TEXT DEFAULT NULL,
      public_key_prefix TEXT DEFAULT NULL,
      accepted_currencies TEXT NOT NULL DEFAULT 'USDTTRC20,USDTBEP20,USDTSOL,USDC,BTC',
      settlement_currency TEXT NOT NULL DEFAULT 'USD',
      min_order_usd REAL NOT NULL DEFAULT 2.0,
      underpaid_tolerance_pct REAL NOT NULL DEFAULT 0.0,
      environment TEXT NOT NULL DEFAULT 'sandbox',
      is_active INTEGER NOT NULL DEFAULT 0,
      admin_locked INTEGER NOT NULL DEFAULT 0,
      admin_lock_reason TEXT DEFAULT NULL,
      connection_verified INTEGER NOT NULL DEFAULT 0,
      last_verified_at TEXT DEFAULT NULL,
      last_webhook_at TEXT DEFAULT NULL,
      unauth_fail_count_1h INTEGER NOT NULL DEFAULT 0,
      unauth_fail_window_started_at TEXT DEFAULT NULL,
      fee_debt_core INTEGER NOT NULL DEFAULT 0,
      total_orders INTEGER NOT NULL DEFAULT 0,
      total_volume_vnd INTEGER NOT NULL DEFAULT 0,
      total_fee_vnd INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    `CREATE TABLE IF NOT EXISTS seller_crypto_payment_sessions (
      session_key TEXT PRIMARY KEY,
      parent_order_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'NOWPAYMENTS',
      order_ref TEXT NOT NULL,
      amount_vnd INTEGER NOT NULL DEFAULT 0,
      amount_usd_cents INTEGER NOT NULL DEFAULT 0,
      fx_rate_vnd_per_usd REAL NOT NULL DEFAULT 25500,
      fx_spread_pct REAL NOT NULL DEFAULT 0.5,
      pay_currency TEXT NOT NULL DEFAULT 'USDTTRC20',
      pay_amount_crypto TEXT DEFAULT NULL,
      pay_address TEXT DEFAULT NULL,
      pay_url TEXT NOT NULL,
      qr_code_url TEXT DEFAULT NULL,
      deeplink TEXT DEFAULT NULL,
      provider_payment_id TEXT DEFAULT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    `CREATE INDEX IF NOT EXISTS idx_scps_expires ON seller_crypto_payment_sessions(expires_at);`,
    `CREATE TABLE IF NOT EXISTS seller_crypto_transactions (
      id TEXT PRIMARY KEY,
      order_id TEXT DEFAULT NULL,
      parent_order_id TEXT DEFAULT NULL,
      shop_id TEXT NOT NULL,
      buyer_member_id TEXT DEFAULT NULL,
      provider TEXT NOT NULL DEFAULT 'NOWPAYMENTS',
      amount_vnd INTEGER NOT NULL DEFAULT 0,
      expected_usd_cents INTEGER NOT NULL DEFAULT 0,
      paid_usd_cents INTEGER NOT NULL DEFAULT 0,
      pay_currency TEXT DEFAULT NULL,
      pay_amount_crypto TEXT DEFAULT NULL,
      tx_hash TEXT DEFAULT NULL,
      gateway_trans_id TEXT NOT NULL,
      gateway_fee_vnd INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING',
      exception_code TEXT DEFAULT NULL,
      raw_payload_hash TEXT DEFAULT NULL,
      seller_resolution_note TEXT DEFAULT NULL,
      resolved_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(provider, gateway_trans_id)
    );`,
    `CREATE INDEX IF NOT EXISTS idx_sct_shop_time ON seller_crypto_transactions(shop_id, created_at DESC);`,
    `CREATE INDEX IF NOT EXISTS idx_sct_order ON seller_crypto_transactions(order_id);`,
    `CREATE TABLE IF NOT EXISTS seller_alipay_config (
      seller_id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL,
      provider_mode TEXT NOT NULL DEFAULT 'STRIPE_ALIPAY',
      app_id TEXT NOT NULL DEFAULT '',
      merchant_id TEXT NOT NULL DEFAULT '',
      private_key_encrypted TEXT DEFAULT NULL,
      private_key_prefix TEXT DEFAULT NULL,
      public_key_encrypted TEXT DEFAULT NULL,
      public_key_prefix TEXT DEFAULT NULL,
      webhook_secret_encrypted TEXT DEFAULT NULL,
      webhook_secret_prefix TEXT DEFAULT NULL,
      settlement_currency TEXT NOT NULL DEFAULT 'CNY',
      environment TEXT NOT NULL DEFAULT 'sandbox',
      is_active INTEGER NOT NULL DEFAULT 0,
      admin_locked INTEGER NOT NULL DEFAULT 0,
      admin_lock_reason TEXT DEFAULT NULL,
      connection_verified INTEGER NOT NULL DEFAULT 0,
      last_verified_at TEXT DEFAULT NULL,
      last_webhook_at TEXT DEFAULT NULL,
      unauth_fail_count_1h INTEGER NOT NULL DEFAULT 0,
      unauth_fail_window_started_at TEXT DEFAULT NULL,
      fee_debt_core INTEGER NOT NULL DEFAULT 0,
      total_orders INTEGER NOT NULL DEFAULT 0,
      total_volume_vnd INTEGER NOT NULL DEFAULT 0,
      total_fee_vnd INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    `CREATE TABLE IF NOT EXISTS seller_alipay_payment_sessions (
      session_key TEXT PRIMARY KEY,
      parent_order_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      provider_mode TEXT NOT NULL DEFAULT 'STRIPE_ALIPAY',
      order_ref TEXT NOT NULL,
      amount_vnd INTEGER NOT NULL DEFAULT 0,
      currency_foreign TEXT NOT NULL DEFAULT 'CNY',
      amount_minor_units INTEGER NOT NULL DEFAULT 0,
      fx_rate_vnd REAL NOT NULL DEFAULT 3550,
      fx_spread_pct REAL NOT NULL DEFAULT 0.5,
      pay_url TEXT NOT NULL,
      qr_code_url TEXT DEFAULT NULL,
      deeplink TEXT DEFAULT NULL,
      provider_session_id TEXT DEFAULT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    `CREATE INDEX IF NOT EXISTS idx_saps_expires ON seller_alipay_payment_sessions(expires_at);`,
    `CREATE TABLE IF NOT EXISTS seller_alipay_transactions (
      id TEXT PRIMARY KEY,
      order_id TEXT DEFAULT NULL,
      parent_order_id TEXT DEFAULT NULL,
      shop_id TEXT NOT NULL,
      buyer_member_id TEXT DEFAULT NULL,
      provider_mode TEXT NOT NULL DEFAULT 'STRIPE_ALIPAY',
      amount_vnd INTEGER NOT NULL DEFAULT 0,
      currency_foreign TEXT NOT NULL DEFAULT 'CNY',
      expected_minor_units INTEGER NOT NULL DEFAULT 0,
      paid_minor_units INTEGER NOT NULL DEFAULT 0,
      gateway_trans_id TEXT NOT NULL,
      gateway_fee_vnd INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING',
      exception_code TEXT DEFAULT NULL,
      raw_payload_hash TEXT DEFAULT NULL,
      seller_resolution_note TEXT DEFAULT NULL,
      resolved_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(provider_mode, gateway_trans_id)
    );`,
    `CREATE INDEX IF NOT EXISTS idx_sat_shop_time ON seller_alipay_transactions(shop_id, created_at DESC);`,
    `CREATE INDEX IF NOT EXISTS idx_sat_order ON seller_alipay_transactions(order_id);`
  );
  if (!isVerifyOnly && !alreadyHas0091 && projectedTableSet.has('system_settings')) {
    statementsToApply.push(
      `INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES ('wcg_fx_rates_v1', '{"vnd_per_usd":25500,"vnd_per_cny":3550,"fx_spread_pct":0.5}', datetime('now'));`
    );
  }
  if (!alreadyHas0091) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0091_seller_crypto_and_alipay_gateways_v1');`);
  }

  // ── 0092_intershop_affiliate_direct_settlement_v1 (Inter-Shop Affiliate Direct-to-Shop Settlement) ──
  if (projectedTableSet.has('seller_affiliate_partnerships')) {
    const sap0092Cols = [
      ['settlement_mode', "ALTER TABLE seller_affiliate_partnerships ADD COLUMN settlement_mode TEXT NOT NULL DEFAULT 'SUPPLIER_DIRECT';"],
      ['reseller_credit_limit_vnd', 'ALTER TABLE seller_affiliate_partnerships ADD COLUMN reseller_credit_limit_vnd INTEGER NOT NULL DEFAULT 0;'],
      ['open_reseller_debt_vnd', 'ALTER TABLE seller_affiliate_partnerships ADD COLUMN open_reseller_debt_vnd INTEGER NOT NULL DEFAULT 0;'],
      ['open_supplier_commission_owed_vnd', 'ALTER TABLE seller_affiliate_partnerships ADD COLUMN open_supplier_commission_owed_vnd INTEGER NOT NULL DEFAULT 0;'],
      ['settlement_paused', 'ALTER TABLE seller_affiliate_partnerships ADD COLUMN settlement_paused INTEGER NOT NULL DEFAULT 0;'],
    ];
    for (const [colName, ddlSql] of sap0092Cols) {
      if (!sapCols.has(colName)) {
        statementsToApply.push(ddlSql);
      }
    }
  }
  if (projectedTableSet.has('seller_orders')) {
    const so0092Cols = [
      ['gateway_payee_seller_id', 'ALTER TABLE seller_orders ADD COLUMN gateway_payee_seller_id TEXT DEFAULT NULL;'],
      ['affiliate_settlement_mode', 'ALTER TABLE seller_orders ADD COLUMN affiliate_settlement_mode TEXT DEFAULT NULL;'],
      ['affiliate_credit_reserved_vnd', 'ALTER TABLE seller_orders ADD COLUMN affiliate_credit_reserved_vnd INTEGER NOT NULL DEFAULT 0;'],
      ['affiliate_partnership_id', 'ALTER TABLE seller_orders ADD COLUMN affiliate_partnership_id TEXT DEFAULT NULL;'],
    ];
    for (const [colName, ddlSql] of so0092Cols) {
      if (!soCols.has(colName)) {
        statementsToApply.push(ddlSql);
      }
    }
    if (!existingIndexSet.has('idx_so_gateway_payee_status')) {
      statementsToApply.push(
        'CREATE INDEX IF NOT EXISTS idx_so_gateway_payee_status ON seller_orders(gateway_payee_seller_id, status, created_at DESC);'
      );
    }
  }
  if (sasCols.size === 0) {
    statementsToApply.push(`CREATE TABLE IF NOT EXISTS seller_affiliate_settlements (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL UNIQUE,
      order_code TEXT NOT NULL,
      partnership_id TEXT NOT NULL,
      supplier_seller_id TEXT NOT NULL,
      reseller_seller_id TEXT NOT NULL,
      settlement_mode TEXT NOT NULL,
      debtor_seller_id TEXT NOT NULL,
      creditor_seller_id TEXT NOT NULL,
      gross_amount_vnd INTEGER NOT NULL DEFAULT 0,
      settlement_amount_vnd INTEGER NOT NULL DEFAULT 0,
      payment_channel TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'OWED',
      payment_reference TEXT NOT NULL DEFAULT '',
      payment_note TEXT NOT NULL DEFAULT '',
      marked_paid_at TEXT,
      marked_paid_by TEXT,
      confirmed_at TEXT,
      confirmed_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`);
  }
  statementsToApply.push(
    'CREATE INDEX IF NOT EXISTS idx_sas_debtor_status ON seller_affiliate_settlements(debtor_seller_id, status, created_at DESC);',
    'CREATE INDEX IF NOT EXISTS idx_sas_creditor_status ON seller_affiliate_settlements(creditor_seller_id, status, created_at DESC);',
    'CREATE INDEX IF NOT EXISTS idx_sas_partnership ON seller_affiliate_settlements(partnership_id, status, created_at DESC);'
  );
  if (!isVerifyOnly && !alreadyHas0092 && projectedTableSet.has('system_settings')) {
    statementsToApply.push(
      `UPDATE system_settings SET value = json_set(value, '$.affiliate_direct_settlement_enabled', json('true')), updated_at = datetime('now') WHERE key = 'wcg_marketplace_config_v1' AND json_valid(value) = 1 AND json_type(value) = 'object' AND COALESCE(json_type(value, '$.affiliate_direct_settlement_enabled'), '') NOT IN ('true', 'false');`
    );
  }
  if (!alreadyHas0092) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0092_intershop_affiliate_direct_settlement_v1');`);
  }

  // ── 0093_lane1_mcp_trust_gate_v1 (MCP Seller Trust Gate & Soft-Quarantine) ──
  if (tableSet.has('sellers')) {
    if (!sellerCols.has('mcp_eligible')) {
      statementsToApply.push('ALTER TABLE sellers ADD COLUMN mcp_eligible INTEGER NOT NULL DEFAULT 0;');
    }
    if (!sellerCols.has('mcp_quarantined_until')) {
      statementsToApply.push('ALTER TABLE sellers ADD COLUMN mcp_quarantined_until TEXT;');
    }
    if (sellerCols.has('status') && sellerCols.has('deleted_at') && !existingIndexSet.has('idx_sellers_mcp_eligible')) {
      statementsToApply.push(
        'CREATE INDEX IF NOT EXISTS idx_sellers_mcp_eligible ON sellers(mcp_eligible, status, deleted_at);'
      );
    }
  }
  if (!alreadyHas0093) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0093_lane1_mcp_trust_gate_v1');`);
  }

  // ── 0094_lane2_external_link_products (Ch6 External Link Products) ──
  const spCols0094 = tableCols0086.seller_products;
  if (tableSet.has('seller_products')) {
    if (!spCols0094.has('external_url')) {
      statementsToApply.push('ALTER TABLE seller_products ADD COLUMN external_url TEXT;');
    }
    if (!spCols0094.has('external_platform')) {
      statementsToApply.push('ALTER TABLE seller_products ADD COLUMN external_platform TEXT;');
    }
    if (!spCols0094.has('external_domain')) {
      statementsToApply.push('ALTER TABLE seller_products ADD COLUMN external_domain TEXT;');
    }
    if (!spCols0094.has('outbound_click_count')) {
      statementsToApply.push('ALTER TABLE seller_products ADD COLUMN outbound_click_count INTEGER NOT NULL DEFAULT 0;');
    }
    if (spCols0094.has('status') && !existingIndexSet.has('idx_seller_products_ext_platform_status')) {
      statementsToApply.push(
        'CREATE INDEX IF NOT EXISTS idx_seller_products_ext_platform_status ON seller_products(external_platform, status);'
      );
    }
  }
  if (!alreadyHas0094) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0094_lane2_external_link_products');`);
  }

  // ── 0095_lane3_buyer_bounty_board (Ch7A Buyer Bounty Board) ──
  statementsToApply.push(
    `CREATE TABLE IF NOT EXISTS buyer_bounty_requests (
      id TEXT PRIMARY KEY,
      buyer_member_id TEXT NOT NULL,
      category_id TEXT NOT NULL,
      title TEXT NOT NULL,
      requirements_clean TEXT NOT NULL,
      required_format_hint TEXT,
      budget_max_core INTEGER NOT NULL,
      source_zero_query TEXT,
      status TEXT NOT NULL DEFAULT 'OPEN',
      accepted_proposal_id TEXT,
      matched_order_id TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    `CREATE INDEX IF NOT EXISTS idx_buyer_bounty_requests_status_cat ON buyer_bounty_requests(status, category_id, created_at DESC);`,
    `CREATE INDEX IF NOT EXISTS idx_buyer_bounty_requests_buyer ON buyer_bounty_requests(buyer_member_id, status);`,
    `CREATE TABLE IF NOT EXISTS buyer_bounty_proposals (
      id TEXT PRIMARY KEY,
      bounty_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      offered_price_core INTEGER NOT NULL,
      note_clean TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING',
      created_at TEXT NOT NULL
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_buyer_bounty_proposals_seller_unique ON buyer_bounty_proposals(bounty_id, seller_id);`
  );
  if (tableSet.has('seller_orders')) {
    if (!soCols.has('bounty_id')) {
      statementsToApply.push('ALTER TABLE seller_orders ADD COLUMN bounty_id TEXT;');
    }
    if (!soCols.has('bounty_proposal_id')) {
      statementsToApply.push('ALTER TABLE seller_orders ADD COLUMN bounty_proposal_id TEXT;');
    }
    if (!existingIndexSet.has('idx_seller_orders_bounty_id')) {
      statementsToApply.push('CREATE INDEX IF NOT EXISTS idx_seller_orders_bounty_id ON seller_orders(bounty_id);');
    }
  }
  if (!alreadyHas0095) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0095_lane3_buyer_bounty_board');`);
  }

  // ── 0096_ch3_x402_direct_passkeys_trust_v1 (Ch3: X402_DIRECT, min_seller_trust_score & Passkeys WebAuthn) ──
  if (!sccCols.has('x402_wallet_address')) {
    statementsToApply.push('ALTER TABLE seller_crypto_config ADD COLUMN x402_wallet_address TEXT DEFAULT NULL;');
  }
  if (!sccCols.has('x402_network')) {
    statementsToApply.push('ALTER TABLE seller_crypto_config ADD COLUMN x402_network TEXT DEFAULT NULL;');
  }
  if (tableSet.has('user_ai_api_keys') && !uakCols.has('min_seller_trust_score')) {
    statementsToApply.push('ALTER TABLE user_ai_api_keys ADD COLUMN min_seller_trust_score INTEGER NOT NULL DEFAULT 0;');
  }
  statementsToApply.push(
    `CREATE TABLE IF NOT EXISTS member_passkeys (
      id TEXT PRIMARY KEY,
      member_id TEXT NOT NULL,
      credential_id TEXT NOT NULL,
      public_key_spki_b64 TEXT NOT NULL,
      alg INTEGER NOT NULL DEFAULT -7,
      sign_count INTEGER NOT NULL DEFAULT 0,
      transports_json TEXT NOT NULL DEFAULT '[]',
      label TEXT NOT NULL DEFAULT 'Passkey',
      last_used_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    `CREATE TABLE IF NOT EXISTS webauthn_challenges (
      id TEXT PRIMARY KEY,
      challenge TEXT NOT NULL,
      member_id TEXT DEFAULT NULL,
      flow TEXT NOT NULL,
      rp_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_sct_currency_tx_hash_unique ON seller_crypto_transactions(pay_currency, tx_hash) WHERE tx_hash IS NOT NULL;`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_member_passkeys_cred_unique ON member_passkeys(credential_id);`,
    `CREATE INDEX IF NOT EXISTS idx_member_passkeys_member ON member_passkeys(member_id, created_at DESC);`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_webauthn_challenges_value ON webauthn_challenges(challenge);`,
    `CREATE INDEX IF NOT EXISTS idx_webauthn_challenges_expires ON webauthn_challenges(expires_at);`
  );
  if (!alreadyHas0096) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0096_ch3_x402_direct_passkeys_trust_v1');`);
  }

  // ── 0097_ch4_3_auto_rfq_v1 (Wave 4.3: Standing Sealed-Floor Auto-RFQ on seller_products) ──
  if (tableSet.has('seller_products')) {
    if (!tableCols0086.seller_products.has('rfq_enabled')) {
      statementsToApply.push('ALTER TABLE seller_products ADD COLUMN rfq_enabled INTEGER NOT NULL DEFAULT 0;');
    }
    if (!tableCols0086.seller_products.has('rfq_floor_price_core')) {
      statementsToApply.push('ALTER TABLE seller_products ADD COLUMN rfq_floor_price_core INTEGER DEFAULT NULL;');
    }
    if (!tableCols0086.seller_products.has('rfq_min_qty')) {
      statementsToApply.push('ALTER TABLE seller_products ADD COLUMN rfq_min_qty INTEGER NOT NULL DEFAULT 1;');
    }
    if (
      tableCols0086.seller_products.has('status') &&
      tableCols0086.seller_products.has('deleted_at') &&
      tableCols0086.seller_products.has('is_paused') &&
      tableCols0086.seller_products.has('price_core')
    ) {
      statementsToApply.push(
        `CREATE INDEX IF NOT EXISTS idx_seller_products_rfq_active ON seller_products(rfq_enabled, status, deleted_at, is_paused, price_core);`
      );
    }
  }
  if (!alreadyHas0097) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0097_ch4_3_auto_rfq_v1');`);
  }

  // ── 0098_ch4_5_seller_remote_mcp_v1 (Wave 4.5: Seller Remote MCP Bridge) ──
  statementsToApply.push(
    `CREATE TABLE IF NOT EXISTS seller_mcp_endpoints (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      endpoint_url TEXT NOT NULL,
      secret_encrypted TEXT NOT NULL,
      enabled_capabilities TEXT NOT NULL DEFAULT '["INVENTORY","LIVENESS","PROVISION","REVOKE"]',
      status TEXT NOT NULL DEFAULT 'PENDING',
      consecutive_failures INTEGER NOT NULL DEFAULT 0,
      circuit_open_until TEXT,
      last_verified_at TEXT,
      last_sync_at TEXT,
      last_error_code TEXT,
      last_error_message TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_seller_mcp_endpoints_seller_unique ON seller_mcp_endpoints(seller_id);`,
    `CREATE TABLE IF NOT EXISTS seller_mcp_call_logs (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      order_id TEXT,
      http_status INTEGER,
      duration_ms INTEGER NOT NULL,
      outcome TEXT NOT NULL,
      error_summary TEXT,
      created_at TEXT NOT NULL
    );`,
    `CREATE INDEX IF NOT EXISTS idx_seller_mcp_call_logs_seller_created ON seller_mcp_call_logs(seller_id, created_at DESC);`,
    `CREATE INDEX IF NOT EXISTS idx_seller_mcp_call_logs_seller_idem ON seller_mcp_call_logs(seller_id, idempotency_key);`
  );
  if (!alreadyHas0098) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0098_ch4_5_seller_remote_mcp_v1');`);
  }

  // ── 0099_ch5_1_r2_digital_delivery_v1 (Wave 5.1: R2 Digital File Releases & Buyer Grants) ──
  statementsToApply.push(
    `CREATE TABLE IF NOT EXISTS seller_product_releases (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      version TEXT NOT NULL,
      file_name TEXT NOT NULL,
      r2_key TEXT NOT NULL,
      content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
      file_size_bytes INTEGER NOT NULL,
      sha256_hex TEXT NOT NULL,
      changelog TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_spr_product_version_unique ON seller_product_releases(product_id, version) WHERE status != 'DELETED';`,
    `CREATE INDEX IF NOT EXISTS idx_spr_seller_product ON seller_product_releases(seller_id, product_id, created_at DESC);`,
    `CREATE TABLE IF NOT EXISTS digital_file_grants (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      buyer_member_id TEXT NOT NULL,
      release_id TEXT NOT NULL,
      updates_policy TEXT NOT NULL DEFAULT 'PINNED_VERSION',
      max_downloads INTEGER NOT NULL DEFAULT 5,
      download_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      last_downloaded_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_dfg_order_product_unique ON digital_file_grants(order_id, product_id);`,
    `CREATE INDEX IF NOT EXISTS idx_dfg_buyer_status ON digital_file_grants(buyer_member_id, status, created_at DESC);`
  );
  if (!alreadyHas0099) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0099_ch5_1_r2_digital_delivery_v1');`);
  }

  // ── 0100_ch5_2_license_contract_sla_v1 (Wave 5.2: License Metadata, Contract Snapshot, seller_disputes SLA & IP Reports) ──
  if (tableSet.has('seller_products')) {
    if (!tableCols0086.seller_products.has('license_type')) {
      statementsToApply.push(`ALTER TABLE seller_products ADD COLUMN license_type TEXT NOT NULL DEFAULT 'PERSONAL';`);
    }
    if (!tableCols0086.seller_products.has('artifact_format')) {
      statementsToApply.push(`ALTER TABLE seller_products ADD COLUMN artifact_format TEXT DEFAULT NULL;`);
    }
    if (!tableCols0086.seller_products.has('refund_policy_code')) {
      statementsToApply.push(`ALTER TABLE seller_products ADD COLUMN refund_policy_code TEXT NOT NULL DEFAULT 'REPLACE_ON_DEFECT';`);
    }
    if (!tableCols0086.seller_products.has('compatibility_tags_json')) {
      statementsToApply.push(`ALTER TABLE seller_products ADD COLUMN compatibility_tags_json TEXT NOT NULL DEFAULT '[]';`);
    }
  }
  if (tableSet.has('sellers') && !sellerCols.has('seller_kyc_tier')) {
    statementsToApply.push(`ALTER TABLE sellers ADD COLUMN seller_kyc_tier TEXT NOT NULL DEFAULT 'BASIC';`);
  }
  if (tableSet.has('seller_orders') && !soCols.has('contract_snapshot_json')) {
    statementsToApply.push(`ALTER TABLE seller_orders ADD COLUMN contract_snapshot_json TEXT DEFAULT NULL;`);
  }
  if (tableSet.has('seller_disputes')) {
    if (!sdCols.has('seller_sla_deadline_at')) {
      statementsToApply.push(`ALTER TABLE seller_disputes ADD COLUMN seller_sla_deadline_at TEXT DEFAULT NULL;`);
    }
    if (!sdCols.has('sla_breached_at')) {
      statementsToApply.push(`ALTER TABLE seller_disputes ADD COLUMN sla_breached_at TEXT DEFAULT NULL;`);
    }
    if (!sdCols.has('evidence_json')) {
      statementsToApply.push(`ALTER TABLE seller_disputes ADD COLUMN evidence_json TEXT DEFAULT NULL;`);
    }
    if (!sdCols.has('resolution_action')) {
      statementsToApply.push(`ALTER TABLE seller_disputes ADD COLUMN resolution_action TEXT DEFAULT NULL;`);
    }
    statementsToApply.push(
      `CREATE INDEX IF NOT EXISTS idx_seller_disputes_sla_open ON seller_disputes(status, seller_sla_deadline_at);`
    );
  }
  statementsToApply.push(
    `CREATE TABLE IF NOT EXISTS ip_copyright_reports (
      id TEXT PRIMARY KEY,
      reporter_member_id TEXT DEFAULT NULL,
      reporter_email TEXT NOT NULL,
      product_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      claim_type TEXT NOT NULL DEFAULT 'IP_COPYRIGHT_REPORT',
      evidence_url TEXT DEFAULT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN',
      resolved_by TEXT DEFAULT NULL,
      resolution_note TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    `CREATE INDEX IF NOT EXISTS idx_ip_copyright_reports_status ON ip_copyright_reports(status, created_at DESC);`
  );
  if (!alreadyHas0100) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0100_ch5_2_license_contract_sla_v1');`);
  }

  // ── 0101_ch5_3_hybrid_search_zero_results_v1 (Wave 5.3: Zero-Result Demand Stats for Hybrid Search) ──
  statementsToApply.push(
    `CREATE TABLE IF NOT EXISTS zero_result_search_stats (
      query_hash TEXT PRIMARY KEY,
      query_clean TEXT NOT NULL,
      category_hint TEXT DEFAULT NULL,
      hit_count INTEGER NOT NULL DEFAULT 1,
      last_searched_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );`,
    `CREATE INDEX IF NOT EXISTS idx_zrss_hits_recent ON zero_result_search_stats(hit_count DESC, last_searched_at DESC);`
  );
  if (!alreadyHas0101) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0101_ch5_3_hybrid_search_zero_results_v1');`);
  }

  // ── 0102_ch5_4_agent_hitl_approvals_v1 (Wave 5.4: Agent 5-Level Governance & HITL Approvals) ──
  if (tableSet.has('user_ai_api_keys') && !uakCols.has('require_confirm_new_seller')) {
    statementsToApply.push('ALTER TABLE user_ai_api_keys ADD COLUMN require_confirm_new_seller INTEGER NOT NULL DEFAULT 1;');
  }
  statementsToApply.push(
    `CREATE TABLE IF NOT EXISTS agent_action_approvals (
      id TEXT PRIMARY KEY,
      actor_type TEXT NOT NULL,
      owner_member_id TEXT NOT NULL,
      seller_id TEXT DEFAULT NULL,
      api_key_id TEXT DEFAULT NULL,
      action_level INTEGER NOT NULL DEFAULT 3,
      action_type TEXT NOT NULL,
      summary TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      estimated_amount_core INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING',
      approval_reason TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      decided_by_member_id TEXT DEFAULT NULL,
      decided_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    `CREATE INDEX IF NOT EXISTS idx_aaa_owner_status ON agent_action_approvals(owner_member_id, status, expires_at DESC);`,
    `CREATE INDEX IF NOT EXISTS idx_aaa_seller_status ON agent_action_approvals(seller_id, status, expires_at DESC);`
  );
  if (!alreadyHas0102) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0102_ch5_4_agent_hitl_approvals_v1');`);
  }

  // ── 0103_ch7_1_product_trials_v1 (Wave 7.1: One-Tap Product Trials) ──
  if (tableSet.has('seller_product_digital_configs')) {
    const spdc0103 = [
      ['trial_mode', `ALTER TABLE seller_product_digital_configs ADD COLUMN trial_mode TEXT NOT NULL DEFAULT 'NONE';`],
      ['trial_duration_seconds', `ALTER TABLE seller_product_digital_configs ADD COLUMN trial_duration_seconds INTEGER NOT NULL DEFAULT 900;`],
      ['trial_max_calls', `ALTER TABLE seller_product_digital_configs ADD COLUMN trial_max_calls INTEGER NOT NULL DEFAULT 3;`],
      ['trial_daily_shop_quota', `ALTER TABLE seller_product_digital_configs ADD COLUMN trial_daily_shop_quota INTEGER NOT NULL DEFAULT 20;`],
      ['preview_r2_key', `ALTER TABLE seller_product_digital_configs ADD COLUMN preview_r2_key TEXT DEFAULT NULL;`],
      ['preview_file_name', `ALTER TABLE seller_product_digital_configs ADD COLUMN preview_file_name TEXT DEFAULT NULL;`],
      ['preview_size_bytes', `ALTER TABLE seller_product_digital_configs ADD COLUMN preview_size_bytes INTEGER NOT NULL DEFAULT 0;`],
    ];
    for (const [col, ddl] of spdc0103) {
      if (!spdcCols.has(col)) statementsToApply.push(ddl);
    }
  }
  statementsToApply.push(
    `CREATE TABLE IF NOT EXISTS product_trial_grants (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      buyer_member_id TEXT NOT NULL,
      trial_mode TEXT NOT NULL,
      trial_token TEXT DEFAULT NULL,
      trial_max_calls INTEGER NOT NULL DEFAULT 3,
      trial_calls_used INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_ptg_product_buyer_unique ON product_trial_grants(product_id, buyer_member_id);`,
    `CREATE INDEX IF NOT EXISTS idx_ptg_seller_created ON product_trial_grants(seller_id, created_at DESC);`
  );
  if (!alreadyHas0103) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0103_ch7_1_product_trials_v1');`);
  }

  // ── 0104_ch7_4_web_push_subscriptions_v1 (Wave 7.4: Web Push PWA Subscriptions) ──
  statementsToApply.push(
    `CREATE TABLE IF NOT EXISTS user_push_subscriptions (
      id TEXT PRIMARY KEY,
      member_id TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT 'WEB_PWA',
      endpoint TEXT NOT NULL,
      p256dh_b64 TEXT NOT NULL,
      auth_b64 TEXT NOT NULL,
      user_agent TEXT DEFAULT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_sent_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_ups_member_endpoint_unique ON user_push_subscriptions(member_id, endpoint);`,
    `CREATE INDEX IF NOT EXISTS idx_ups_member_active ON user_push_subscriptions(member_id, is_active);`
  );
  if (!alreadyHas0104) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0104_ch7_4_web_push_subscriptions_v1');`);
  }

  // ── 0105_ch7_5_seller_pro_saas_v1 (Wave 7.5: Seller Pro SaaS B2B) ──
  if (tableSet.has('sellers')) {
    const seller0105 = [
      ['saas_plan_tier', `ALTER TABLE sellers ADD COLUMN saas_plan_tier TEXT NOT NULL DEFAULT 'FREE';`],
      ['saas_plan_expires_at', `ALTER TABLE sellers ADD COLUMN saas_plan_expires_at TEXT DEFAULT NULL;`],
      ['r2_quota_bytes', `ALTER TABLE sellers ADD COLUMN r2_quota_bytes INTEGER NOT NULL DEFAULT 209715200;`],
      ['r2_used_bytes', `ALTER TABLE sellers ADD COLUMN r2_used_bytes INTEGER NOT NULL DEFAULT 0;`],
    ];
    for (const [col, ddl] of seller0105) {
      if (!sellerCols.has(col)) statementsToApply.push(ddl);
    }
    if (!alreadyHas0105) {
      const hasPreviewCol = tableSet.has('seller_product_digital_configs');
      statementsToApply.push(
        hasPreviewCol
          ? `UPDATE sellers SET r2_used_bytes = COALESCE((SELECT SUM(file_size_bytes) FROM seller_product_releases WHERE seller_id = sellers.id AND status != 'DELETED'), 0) + COALESCE((SELECT SUM(preview_size_bytes) FROM seller_product_digital_configs WHERE seller_id = sellers.id), 0);`
          : `UPDATE sellers SET r2_used_bytes = COALESCE((SELECT SUM(file_size_bytes) FROM seller_product_releases WHERE seller_id = sellers.id AND status != 'DELETED'), 0);`
      );
    }
  }
  if (tableSet.has('sponsored_ad_vouchers') || tableSet.has('sellers')) {
    if (!savCols.has('target_seller_id')) {
      statementsToApply.push(`ALTER TABLE sponsored_ad_vouchers ADD COLUMN target_seller_id TEXT DEFAULT NULL;`);
    }
    statementsToApply.push(
      `CREATE INDEX IF NOT EXISTS idx_sponsored_ad_vouchers_target_seller ON sponsored_ad_vouchers(target_seller_id);`
    );
  }
  statementsToApply.push(
    `CREATE TABLE IF NOT EXISTS seller_saas_invoices (
      id TEXT PRIMARY KEY,
      invoice_code TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      owner_member_id TEXT NOT NULL,
      plan_tier TEXT NOT NULL DEFAULT 'PRO',
      duration_days INTEGER NOT NULL DEFAULT 30,
      amount_vnd INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      sepay_tx_id TEXT DEFAULT NULL,
      issued_voucher_code TEXT DEFAULT NULL,
      paid_at TEXT DEFAULT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_ssi_invoice_code_unique ON seller_saas_invoices(invoice_code);`,
    `CREATE INDEX IF NOT EXISTS idx_ssi_seller_status ON seller_saas_invoices(seller_id, status, created_at DESC);`
  );
  if (!alreadyHas0105) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0105_ch7_5_seller_pro_saas_v1');`);
  }

  // ── 0106_seller_discord_bot_dual_mode_v1 (Dual-Mode Serverless Discord Sales Bot) ──
  statementsToApply.push(
    `CREATE TABLE IF NOT EXISTS seller_discord_bots (
      seller_id TEXT PRIMARY KEY,
      mode TEXT NOT NULL DEFAULT 'PLATFORM_SHARED' CHECK (mode IN ('PLATFORM_SHARED', 'BYO_BOT', 'BOTH')),
      bot_public_id TEXT UNIQUE DEFAULT NULL,
      application_id TEXT UNIQUE DEFAULT NULL,
      public_key TEXT UNIQUE DEFAULT NULL,
      bot_token_encrypted TEXT DEFAULT NULL,
      bot_token_hash TEXT UNIQUE DEFAULT NULL,
      bot_token_prefix TEXT DEFAULT NULL,
      bot_username TEXT DEFAULT NULL,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      approval_status TEXT NOT NULL DEFAULT 'APPROVED' CHECK (approval_status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED')),
      approval_note TEXT DEFAULT NULL,
      approved_by TEXT DEFAULT NULL,
      approved_at TEXT DEFAULT NULL,
      admin_locked INTEGER NOT NULL DEFAULT 0,
      admin_lock_reason TEXT DEFAULT NULL,
      admin_locked_by TEXT DEFAULT NULL,
      admin_locked_at TEXT DEFAULT NULL,
      default_lang TEXT NOT NULL DEFAULT 'vi' CHECK (default_lang IN ('vi', 'en', 'zh', 'th', 'lo', 'ru')),
      welcome_message_vi TEXT DEFAULT NULL,
      welcome_message_en TEXT DEFAULT NULL,
      support_contact TEXT DEFAULT NULL,
      owner_webhook_url_encrypted TEXT DEFAULT NULL,
      owner_webhook_prefix TEXT DEFAULT NULL,
      notify_new_order INTEGER NOT NULL DEFAULT 1,
      notify_low_stock INTEGER NOT NULL DEFAULT 1,
      notify_new_dispute INTEGER NOT NULL DEFAULT 1,
      commands_synced_at TEXT DEFAULT NULL,
      last_interaction_at TEXT DEFAULT NULL,
      last_error TEXT DEFAULT NULL,
      total_bot_orders INTEGER NOT NULL DEFAULT 0,
      total_bot_revenue_vnd REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    `CREATE TABLE IF NOT EXISTS seller_discord_guild_links (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      guild_id TEXT NOT NULL UNIQUE,
      guild_name TEXT DEFAULT NULL,
      channel_id TEXT DEFAULT NULL,
      panel_message_id TEXT DEFAULT NULL,
      bot_mode TEXT NOT NULL DEFAULT 'PLATFORM_SHARED' CHECK (bot_mode IN ('PLATFORM_SHARED', 'BYO_BOT')),
      linked_by_discord_user_id TEXT NOT NULL,
      linked_at TEXT NOT NULL DEFAULT (datetime('now')),
      is_active INTEGER NOT NULL DEFAULT 1
    );`,
    `CREATE TABLE IF NOT EXISTS seller_discord_link_tokens (
      token_hash TEXT PRIMARY KEY,
      token_prefix TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      created_by_member_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT DEFAULT NULL,
      used_guild_id TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    `CREATE TABLE IF NOT EXISTS seller_discord_bot_sessions (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      parent_order_id TEXT NOT NULL,
      order_id TEXT NOT NULL UNIQUE,
      order_code TEXT NOT NULL,
      bot_mode TEXT NOT NULL CHECK (bot_mode IN ('PLATFORM_SHARED', 'BYO_BOT')),
      application_id TEXT NOT NULL,
      discord_user_id TEXT NOT NULL,
      guild_id TEXT DEFAULT NULL,
      channel_id TEXT DEFAULT NULL,
      interaction_token_encrypted TEXT DEFAULT NULL,
      token_expires_at TEXT NOT NULL,
      x402_pending_tx_hash TEXT DEFAULT NULL,
      dispute_id TEXT DEFAULT NULL,
      delivery_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (delivery_status IN ('PENDING', 'DELIVERED_EPHEMERAL', 'DELIVERED_DM', 'EXPIRED_WEB_ONLY', 'CANCELLED_EXPIRED')),
      delivered_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    `CREATE TABLE IF NOT EXISTS seller_discord_bot_updates (
      bot_scope_key TEXT NOT NULL,
      interaction_id TEXT NOT NULL,
      received_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (bot_scope_key, interaction_id)
    );`,
    `CREATE INDEX IF NOT EXISTS idx_sdgl_seller_active ON seller_discord_guild_links(seller_id, is_active);`,
    `CREATE INDEX IF NOT EXISTS idx_sdlt_seller_expires ON seller_discord_link_tokens(seller_id, expires_at);`,
    `CREATE INDEX IF NOT EXISTS idx_sdbs_parent_order ON seller_discord_bot_sessions(parent_order_id);`,
    `CREATE INDEX IF NOT EXISTS idx_sdbs_user_created ON seller_discord_bot_sessions(discord_user_id, created_at DESC);`,
    `CREATE INDEX IF NOT EXISTS idx_sdbs_order_code ON seller_discord_bot_sessions(order_code);`
  );
  if (!alreadyHas0106) {
    statementsToApply.push(
      `INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES ('seller_discord_bot_global_enabled', 'true', datetime('now')), ('seller_discord_bot_require_approval', 'true', datetime('now')), ('seller_discord_byo_require_pro', 'false', datetime('now'));`,
      `INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0106_seller_discord_bot_dual_mode_v1');`
    );
  }

  // ── 0107_api_key_device_limit_v1 (Seller API Key max_devices default 1 + seller_api_key_devices) ──
  if (tableSet.has('seller_api_keys') && !sakCols.has('max_devices')) {
    statementsToApply.push(`ALTER TABLE seller_api_keys ADD COLUMN max_devices INTEGER NOT NULL DEFAULT 1;`);
  }
  statementsToApply.push(
    `CREATE TABLE IF NOT EXISTS seller_api_key_devices (
      id TEXT PRIMARY KEY,
      key_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      ip_address TEXT NOT NULL,
      device_id TEXT NOT NULL DEFAULT '',
      first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
      is_blocked INTEGER NOT NULL DEFAULT 0
    );`,
    `CREATE INDEX IF NOT EXISTS idx_sak_dev_key ON seller_api_key_devices(key_id);`,
    `CREATE INDEX IF NOT EXISTS idx_sak_dev_key_ip_dev ON seller_api_key_devices(key_id, ip_address, device_id);`
  );
  if (!alreadyHas0107) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0107_api_key_device_limit_v1');`);
  }

  // ── 0108_universal_qr_payment_core_v1 (Universal 4-Engine Non-Custodial QR Payment Core v1.2 Final) ──
  statementsToApply.push(
    `CREATE TABLE IF NOT EXISTS seller_qr_gateways (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      shop_id TEXT,
      provider_code TEXT NOT NULL,
      preset_code TEXT NOT NULL DEFAULT '',
      engine_type TEXT NOT NULL CHECK (engine_type IN ('LOCAL_EMVCO', 'API_DYNAMIC_QR', 'BALANCE_WEBHOOK', 'SLIP_OCR')),
      display_label TEXT NOT NULL,
      settlement_currency TEXT NOT NULL,
      match_mode TEXT NOT NULL DEFAULT 'MEMO_AND_AMOUNT' CHECK (match_mode IN ('MEMO_AND_AMOUNT', 'EXACT_AMOUNT_ONLY', 'API_ORDER_ID', 'SLIP_OCR_VERIFY', 'MANUAL_CONFIRM')),
      public_account_json TEXT NOT NULL DEFAULT '{}',
      credentials_encrypted TEXT,
      webhook_secret_hash TEXT,
      is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
      admin_locked INTEGER NOT NULL DEFAULT 0 CHECK (admin_locked IN (0, 1)),
      admin_lock_reason TEXT,
      priority_order INTEGER NOT NULL DEFAULT 100,
      last_verified_at TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      CHECK ((provider_code = 'CUSTOM_WEBHOOK' AND length(preset_code) > 0) OR (provider_code <> 'CUSTOM_WEBHOOK' AND preset_code = '')),
      UNIQUE(seller_id, provider_code, preset_code)
    );`,
    `CREATE INDEX IF NOT EXISTS idx_seller_qr_gateways_active ON seller_qr_gateways(seller_id, is_enabled, admin_locked, priority_order);`,
    `CREATE TABLE IF NOT EXISTS seller_qr_payment_intents (
      id TEXT PRIMARY KEY,
      parent_order_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      order_ids_json TEXT NOT NULL,
      gateway_id TEXT NOT NULL,
      provider_code TEXT NOT NULL,
      preset_code TEXT NOT NULL DEFAULT '',
      engine_type TEXT NOT NULL,
      match_mode TEXT NOT NULL,
      amount_core INTEGER NOT NULL CHECK (amount_core > 0),
      settlement_currency TEXT NOT NULL,
      currency_exponent INTEGER NOT NULL CHECK (currency_exponent IN (0, 2)),
      fx_vnd_per_unit_snapshot REAL NOT NULL CHECK (fx_vnd_per_unit_snapshot > 0),
      fx_spread_pct_snapshot REAL NOT NULL DEFAULT 0,
      base_minor_amount INTEGER NOT NULL CHECK (base_minor_amount > 0),
      unique_suffix_minor INTEGER NOT NULL DEFAULT 0 CHECK (unique_suffix_minor >= 0),
      payable_minor_amount INTEGER NOT NULL CHECK (payable_minor_amount > 0),
      paid_minor_amount INTEGER NOT NULL DEFAULT 0,
      payment_memo_code TEXT NOT NULL UNIQUE,
      external_intent_id TEXT,
      qr_payload TEXT,
      qr_image_url TEXT,
      checkout_url TEXT,
      buyer_proof_ref TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PAID', 'UNDERPAID', 'EXPIRED', 'LATE_PAID_REVIEW', 'CANCELLED', 'MANUAL_REVIEW')),
      expires_at TEXT NOT NULL,
      paid_at TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );`,
    `CREATE INDEX IF NOT EXISTS idx_qr_intents_parent_payee ON seller_qr_payment_intents(parent_order_id, seller_id, status);`,
    `CREATE INDEX IF NOT EXISTS idx_qr_intents_memo_lookup ON seller_qr_payment_intents(seller_id, payment_memo_code, status);`,
    `CREATE INDEX IF NOT EXISTS idx_qr_intents_external_id ON seller_qr_payment_intents(seller_id, provider_code, external_intent_id);`,
    `CREATE INDEX IF NOT EXISTS idx_qr_intents_expiry ON seller_qr_payment_intents(status, expires_at);`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_qr_intents_pending_exact_amt ON seller_qr_payment_intents(seller_id, settlement_currency, payable_minor_amount) WHERE status = 'PENDING' AND match_mode = 'EXACT_AMOUNT_ONLY';`,
    `CREATE TABLE IF NOT EXISTS seller_qr_webhook_events (
      id TEXT PRIMARY KEY,
      provider_code TEXT NOT NULL,
      external_tx_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      intent_id TEXT,
      received_minor_amount INTEGER NOT NULL,
      currency TEXT NOT NULL,
      process_result TEXT NOT NULL,
      payload_digest_sha256 TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE(provider_code, external_tx_id)
    );`,
    `CREATE INDEX IF NOT EXISTS idx_qr_webhook_events_seller ON seller_qr_webhook_events(seller_id, created_at);`
  );
  if (!alreadyHas0108) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0108_universal_qr_payment_core_v1');`);
  }

  // ── 0109_digital_categories_and_payment_country_v1 (10 Digital Categories SSOT + Payment Country Flags) ──
  if (tableSet.has('sellers')) {
    const seller0109 = [
      ['payment_country_mode', `ALTER TABLE sellers ADD COLUMN payment_country_mode TEXT NOT NULL DEFAULT 'AUTO';`],
      ['payment_country_primary', `ALTER TABLE sellers ADD COLUMN payment_country_primary TEXT DEFAULT NULL;`],
      ['payment_country_admin_lock', `ALTER TABLE sellers ADD COLUMN payment_country_admin_lock INTEGER NOT NULL DEFAULT 0;`],
      ['payment_country_lock_reason', `ALTER TABLE sellers ADD COLUMN payment_country_lock_reason TEXT DEFAULT NULL;`],
    ];
    for (const [col, ddl] of seller0109) {
      if (!sellerCols.has(col)) statementsToApply.push(ddl);
    }
    statementsToApply.push(
      `CREATE INDEX IF NOT EXISTS idx_sellers_payment_country_mode ON sellers(payment_country_mode);`
    );
  }
  if (!alreadyHas0109) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0109_digital_categories_and_payment_country_v1');`);
  }

  // ── 0110_seller_payment_guarantee_policy_v1 (Optional seller payment_guarantee_policy column) ──
  if (tableSet.has('sellers') && !sellerCols.has('payment_guarantee_policy')) {
    statementsToApply.push(`ALTER TABLE sellers ADD COLUMN payment_guarantee_policy TEXT DEFAULT NULL;`);
  }
  if (!alreadyHas0110) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0110_seller_payment_guarantee_policy_v1');`);
  }

  // ── 0111_ch10b_autoshop_and_sourcing_bot_v1 (Auto-Shop Anti-Spam Logs + Bot Telegram API Sourcing) ──
  statementsToApply.push(
    `CREATE TABLE IF NOT EXISTS seller_sourcing_configs (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL UNIQUE,
      supplier_id TEXT DEFAULT NULL,
      source_api_url TEXT NOT NULL,
      auth_type TEXT NOT NULL DEFAULT 'BEARER' CHECK (auth_type IN ('BEARER', 'API_KEY_HEADER', 'BASIC', 'NONE')),
      auth_header_name TEXT NOT NULL DEFAULT 'Authorization',
      credentials_encrypted TEXT DEFAULT NULL,
      credentials_prefix TEXT DEFAULT NULL,
      publish_mode TEXT NOT NULL DEFAULT 'APPROVAL_REQUIRED' CHECK (publish_mode IN ('APPROVAL_REQUIRED', 'AUTO_PUBLISH')),
      markup_type TEXT NOT NULL DEFAULT 'PERCENT' CHECK (markup_type IN ('PERCENT', 'FIXED')),
      markup_value REAL NOT NULL DEFAULT 15 CHECK (markup_value >= 0),
      min_margin_pct REAL NOT NULL DEFAULT 5 CHECK (min_margin_pct >= 0),
      max_unit_price_core INTEGER NOT NULL DEFAULT 5000000 CHECK (max_unit_price_core >= 1000),
      daily_publish_limit INTEGER NOT NULL DEFAULT 20 CHECK (daily_publish_limit >= 1 AND daily_publish_limit <= 200),
      default_category TEXT NOT NULL DEFAULT 'digital_service',
      default_delivery_type TEXT NOT NULL DEFAULT 'AUTO_VAULT' CHECK (default_delivery_type IN ('AUTO_VAULT', 'MANUAL_SERVICE', 'EXTERNAL_LINK')),
      is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
      admin_locked INTEGER NOT NULL DEFAULT 0 CHECK (admin_locked IN (0, 1)),
      admin_lock_reason TEXT DEFAULT NULL,
      last_synced_at TEXT DEFAULT NULL,
      last_sync_status TEXT DEFAULT NULL,
      last_sync_error TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );`,
    `CREATE INDEX IF NOT EXISTS idx_seller_sourcing_configs_enabled ON seller_sourcing_configs(is_enabled, admin_locked, updated_at);`,
    `CREATE TABLE IF NOT EXISTS seller_sourcing_candidates (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      config_id TEXT NOT NULL,
      external_item_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      cost_core INTEGER NOT NULL CHECK (cost_core >= 0),
      sell_price_core INTEGER NOT NULL CHECK (sell_price_core >= 1000),
      stock_codes_encrypted TEXT DEFAULT NULL,
      stock_count INTEGER NOT NULL DEFAULT 0 CHECK (stock_count >= 0),
      category TEXT NOT NULL DEFAULT 'digital_service',
      delivery_type TEXT NOT NULL DEFAULT 'AUTO_VAULT',
      external_url TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (status IN ('PENDING_APPROVAL', 'APPROVED_PUBLISHED', 'AUTO_PUBLISHED', 'REJECTED', 'FAILED')),
      published_product_id TEXT DEFAULT NULL,
      telegram_chat_id TEXT DEFAULT NULL,
      telegram_message_id TEXT DEFAULT NULL,
      decision_by TEXT DEFAULT NULL,
      decision_at TEXT DEFAULT NULL,
      error_message TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE(seller_id, config_id, external_item_id)
    );`,
    `CREATE INDEX IF NOT EXISTS idx_seller_sourcing_candidates_seller_status ON seller_sourcing_candidates(seller_id, status, created_at DESC);`,
    `CREATE INDEX IF NOT EXISTS idx_seller_sourcing_candidates_seller_published_day ON seller_sourcing_candidates(seller_id, status, decision_at);`,
    `CREATE TABLE IF NOT EXISTS auto_shop_onboarding_logs (
      id TEXT PRIMARY KEY,
      member_id TEXT NOT NULL,
      ip_hash TEXT DEFAULT NULL,
      device_hash TEXT DEFAULT NULL,
      requested_slug TEXT NOT NULL,
      risk_score INTEGER NOT NULL DEFAULT 0 CHECK (risk_score >= 0 AND risk_score <= 100),
      risk_reasons_json TEXT NOT NULL DEFAULT '[]',
      decision TEXT NOT NULL CHECK (decision IN ('AUTO_APPROVED', 'QUEUED_REVIEW', 'BLOCKED_SPAM')),
      seller_id TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );`,
    `CREATE INDEX IF NOT EXISTS idx_auto_shop_logs_ip_time ON auto_shop_onboarding_logs(ip_hash, created_at);`,
    `CREATE INDEX IF NOT EXISTS idx_auto_shop_logs_device_time ON auto_shop_onboarding_logs(device_hash, created_at);`
  );
  if (!alreadyHas0111) {
    statementsToApply.push(
      `INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES ('sourcing_bot_global_enabled', 'true', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));`,
      `INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES ('sourcing_bot_allow_auto_publish', 'true', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));`,
      `INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0111_ch10b_autoshop_and_sourcing_bot_v1');`
    );
  }

  // ── 0112_perf_indexes_and_x402_unique_v1 (Hot-Query Perf Indexes, uq_sbc_matched_tx & Sourcing Bot external_url) ──
  if (tableSet.has('seller_sourcing_candidates') && !sscCols.has('external_url')) {
    statementsToApply.push(`ALTER TABLE seller_sourcing_candidates ADD COLUMN external_url TEXT DEFAULT NULL;`);
  }
  const migration0112Indexes = [
    ['seller_billing_cycles', 'uq_sbc_matched_tx', `CREATE UNIQUE INDEX IF NOT EXISTS uq_sbc_matched_tx ON seller_billing_cycles(matched_sepay_tx_id) WHERE matched_sepay_tx_id IS NOT NULL AND matched_sepay_tx_id != '';`],
    ['seller_codes', 'idx_seller_codes_order_status', `CREATE INDEX IF NOT EXISTS idx_seller_codes_order_status ON seller_codes(order_id, status);`],
    ['ip_rate_limits', 'idx_ip_rate_limits_action_locked', `CREATE INDEX IF NOT EXISTS idx_ip_rate_limits_action_locked ON ip_rate_limits(action_type, locked_until);`],
    ['ip_rate_limits', 'idx_ip_rate_limits_last_attempt', `CREATE INDEX IF NOT EXISTS idx_ip_rate_limits_last_attempt ON ip_rate_limits(last_attempt);`],
    ['seller_orders', 'idx_seller_orders_escrow_due', `CREATE INDEX IF NOT EXISTS idx_seller_orders_escrow_due ON seller_orders(status, hold_until) WHERE deleted_at IS NULL AND released_at IS NULL;`],
    ['orders', 'idx_orders_pending_expires', `CREATE INDEX IF NOT EXISTS idx_orders_pending_expires ON orders(status, payment_method, expires_at);`],
    ['orders', 'idx_orders_payment_status_method_expires', `CREATE INDEX IF NOT EXISTS idx_orders_payment_status_method_expires ON orders(payment_status, payment_method, expires_at);`],
    ['sponsored_campaigns', 'idx_sponsored_campaigns_status_ends', `CREATE INDEX IF NOT EXISTS idx_sponsored_campaigns_status_ends ON sponsored_campaigns(status, ends_at);`],
    ['sellers', 'idx_sellers_saas_tier_expires', `CREATE INDEX IF NOT EXISTS idx_sellers_saas_tier_expires ON sellers(saas_plan_tier, saas_plan_expires_at);`],
    ['seller_discord_bot_sessions', 'idx_sdbs_delivery_expires', `CREATE INDEX IF NOT EXISTS idx_sdbs_delivery_expires ON seller_discord_bot_sessions(delivery_status, token_expires_at);`],
    ['voucher_redemptions', 'idx_voucher_redemptions_member_code', `CREATE INDEX IF NOT EXISTS idx_voucher_redemptions_member_code ON voucher_redemptions(member_id, code);`],
  ];
  const tablesAvailableBy0112 = new Set([...tableSet, ...projectedTableSet]);
  for (const rawStmt of statementsToApply) {
    const m = /^CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+([a-zA-Z0-9_]+)\b/i.exec(String(rawStmt || '').trim());
    if (m) tablesAvailableBy0112.add(m[1]);
  }
  const applicable0112Indexes = migration0112Indexes.filter(
    ([tbl]) => tablesAvailableBy0112.has(tbl)
  );
  for (const [, idxName, ddl] of applicable0112Indexes) {
    if (!existingIndexSet.has(idxName)) {
      statementsToApply.push(ddl);
    }
  }
  if (!alreadyHas0112) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0112_perf_indexes_and_x402_unique_v1');`);
  }

  // -- 0113_seller_event_webhooks_v1 (Seller Event Webhooks and Delivery Logs) --
  statementsToApply.push(
    `CREATE TABLE IF NOT EXISTS seller_event_webhooks (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL UNIQUE,
      target_url TEXT NOT NULL,
      events_json TEXT NOT NULL DEFAULT '["order.paid"]',
      signing_secret_enc TEXT NOT NULL,
      signing_secret_prefix TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      consecutive_failures INTEGER NOT NULL DEFAULT 0,
      circuit_open_until TEXT DEFAULT NULL,
      last_status_code INTEGER DEFAULT NULL,
      last_error TEXT DEFAULT NULL,
      last_delivered_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    `CREATE TABLE IF NOT EXISTS seller_event_webhook_logs (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      event_id TEXT NOT NULL,
      http_status INTEGER DEFAULT NULL,
      duration_ms INTEGER DEFAULT NULL,
      outcome TEXT NOT NULL,
      error_summary TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`
  );
  const tablesAvailableBy0113 = new Set([...tablesAvailableBy0112]);
  for (const rawStmt of statementsToApply) {
    const m = /^CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+([a-zA-Z0-9_]+)\b/i.exec(String(rawStmt || '').trim());
    if (m) tablesAvailableBy0113.add(m[1]);
  }
  if (tablesAvailableBy0113.has('seller_event_webhook_logs') && !existingIndexSet.has('idx_sewl_seller_created')) {
    statementsToApply.push(
      `CREATE INDEX IF NOT EXISTS idx_sewl_seller_created ON seller_event_webhook_logs (seller_id, created_at DESC);`
    );
  }
  if (!alreadyHas0113) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0113_seller_event_webhooks_v1');`);
  }

  // -- 0114_seller_telegram_bot_6lang_and_checkout (Telegram Bot 6-Lang Additive Columns and Checkout Sessions) --
  if (tableSet.has('seller_telegram_bots')) {
    if (!stbCols.has('lang_code')) {
      statementsToApply.push(
        `ALTER TABLE seller_telegram_bots ADD COLUMN lang_code TEXT DEFAULT NULL CHECK (lang_code IS NULL OR lang_code IN ('vi','en','zh','th','lo','ru'));`
      );
    }
    if (!stbCols.has('checkout_mode')) {
      statementsToApply.push(
        `ALTER TABLE seller_telegram_bots ADD COLUMN checkout_mode TEXT NOT NULL DEFAULT 'HYBRID_CHAT_FIRST';`
      );
    }
  }
  if (tableSet.has('seller_telegram_customers')) {
    if (!stcCols.has('lang_code')) {
      statementsToApply.push(
        `ALTER TABLE seller_telegram_customers ADD COLUMN lang_code TEXT DEFAULT NULL CHECK (lang_code IS NULL OR lang_code IN ('vi','en','zh','th','lo','ru'));`
      );
    }
    if (!stcCols.has('saved_shipping_address_json')) {
      statementsToApply.push(
        `ALTER TABLE seller_telegram_customers ADD COLUMN saved_shipping_address_json TEXT DEFAULT NULL;`
      );
    }
  }
  if (tableSet.has('seller_telegram_stock_watches')) {
    if (!stswCols.has('lang_code')) {
      statementsToApply.push(
        `ALTER TABLE seller_telegram_stock_watches ADD COLUMN lang_code TEXT DEFAULT NULL CHECK (lang_code IS NULL OR lang_code IN ('vi','en','zh','th','lo','ru'));`
      );
    }
  }
  statementsToApply.push(
    `CREATE TABLE IF NOT EXISTS seller_telegram_checkout_sessions (
      seller_id TEXT NOT NULL,
      telegram_chat_id TEXT NOT NULL,
      telegram_user_id TEXT NOT NULL,
      step TEXT NOT NULL,
      product_id TEXT NOT NULL,
      variant_index INTEGER DEFAULT NULL,
      variant_label TEXT DEFAULT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      buyer_note TEXT DEFAULT NULL,
      shipping_address_json TEXT DEFAULT NULL,
      voucher_code TEXT DEFAULT NULL,
      pending_order_id TEXT DEFAULT NULL,
      expires_at TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (seller_id, telegram_chat_id)
    );`
  );
  const tablesAvailableBy0114 = new Set([...tablesAvailableBy0113]);
  for (const rawStmt of statementsToApply) {
    const m = /^CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+([a-zA-Z0-9_]+)\b/i.exec(String(rawStmt || '').trim());
    if (m) tablesAvailableBy0114.add(m[1]);
  }
  if (tablesAvailableBy0114.has('seller_telegram_checkout_sessions') && !existingIndexSet.has('idx_stcs_expires')) {
    statementsToApply.push(
      `CREATE INDEX IF NOT EXISTS idx_stcs_expires ON seller_telegram_checkout_sessions (expires_at);`
    );
  }
  if (!alreadyHas0114) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0114_seller_telegram_bot_6lang_and_checkout');`);
  }

  // -- 0115_product_warranty_policy_and_guide (Per-Product Warranty Policy and Usage Guide Text) --
  if (tableSet.has('seller_products')) {
    if (!tableCols0086.seller_products.has('warranty_policy_text')) {
      statementsToApply.push(`ALTER TABLE seller_products ADD COLUMN warranty_policy_text TEXT DEFAULT NULL;`);
    }
    if (!tableCols0086.seller_products.has('usage_guide_text')) {
      statementsToApply.push(`ALTER TABLE seller_products ADD COLUMN usage_guide_text TEXT DEFAULT NULL;`);
    }
  }
  if (!alreadyHas0115) {
    statementsToApply.push(`INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0115_product_warranty_policy_and_guide');`);
  }

  // Filter out statements already satisfied by live schema state so re-running on an up-to-date DB executes 0 writes
  const effectiveStatementsToApply = statementsToApply.filter((rawStmt) => {
    const stmt = String(rawStmt || '').trim();
    if (!stmt) return false;
    const createTblMatch = /^CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+([a-zA-Z0-9_]+)\b/i.exec(stmt);
    if (createTblMatch && tableSet.has(createTblMatch[1])) return false;
    const createIdxMatch = /^CREATE\s+(?:UNIQUE\s+)?INDEX\s+IF\s+NOT\s+EXISTS\s+([a-zA-Z0-9_]+)\b/i.exec(stmt);
    if (createIdxMatch && existingIndexSet.has(createIdxMatch[1])) return false;
    const migInsertMatch = /^INSERT\s+OR\s+IGNORE\s+INTO\s+schema_migrations\s*\(\s*id\s*\)\s*VALUES\s*\(\s*'([^']+)'\s*\)\s*;?$/i.exec(stmt);
    if (migInsertMatch && appliedMigrationSet.has(migInsertMatch[1])) return false;
    return true;
  });

  // 2. Apply all missing DDL cleanly via temporary SQL file (skipped in --verify-only mode or when nothing to apply)
  if (!isVerifyOnly && effectiveStatementsToApply.length > 0) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wcg-mig-apply-'));
    try {
      const sqlPath = path.join(tmpDir, 'apply_0065.sql');
      fs.writeFileSync(sqlPath, `${effectiveStatementsToApply.join('\n')}\n`, 'utf8');
      executeD1Batch({ filePath: sqlPath });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  } else {
    log(
      `INFO | Skipped apply step (verifyOnly=${isVerifyOnly}, statementsToApply=${effectiveStatementsToApply.length}, skippedRedundant=${statementsToApply.length - effectiveStatementsToApply.length}, alreadyHas0073=${alreadyHas0073})`
    );
  }

  // 3. Verify post-migration state in a single D1 call
  const verifyRes = executeD1Batch({
    sql: `
      PRAGMA table_info(members);
      PRAGMA table_info(sellers);
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'trust_score_logs';
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'platform_voucher_ledger';
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'seller_voucher_redemptions';
      PRAGMA table_info(seller_vouchers);
      SELECT COUNT(*) AS total,
        MAX(CASE WHEN id = '0063_trust_reputation_system_v1' THEN 1 ELSE 0 END) AS has_0063,
        MAX(CASE WHEN id = '0064_storefront_holiday_themes_v1' THEN 1 ELSE 0 END) AS has_0064,
        MAX(CASE WHEN id = '0065_digital_voucher_ecosystem_v1' THEN 1 ELSE 0 END) AS has_0065,
        MAX(CASE WHEN id = '0066_seller_momo_v1' THEN 1 ELSE 0 END) AS has_0066,
        MAX(CASE WHEN id = '0069_scam_risk_v1' THEN 1 ELSE 0 END) AS has_0069,
        MAX(CASE WHEN id = '0070_scam_risk_dot2_prep' THEN 1 ELSE 0 END) AS has_0070,
        MAX(CASE WHEN id = '0071_scam_risk_dot2_appeals_and_sync' THEN 1 ELSE 0 END) AS has_0071,
        MAX(CASE WHEN id = '0072_seller_suspension_prior_status' THEN 1 ELSE 0 END) AS has_0072,
        MAX(CASE WHEN id = '0073_purge_unverified_sepay_and_orphan_carts' THEN 1 ELSE 0 END) AS has_0073,
        MAX(CASE WHEN id = '0074_scam_risk_expire_recompute_jobs' THEN 1 ELSE 0 END) AS has_0074,
        MAX(CASE WHEN id = '0075_peer_direct_market_v1' THEN 1 ELSE 0 END) AS has_0075,
        MAX(CASE WHEN id = '0076_post_audit_durability' THEN 1 ELSE 0 END) AS has_0076,
        MAX(CASE WHEN id = '0077_sponsored_slots_and_auctions_v1' THEN 1 ELSE 0 END) AS has_0077,
        MAX(CASE WHEN id = '0078_sponsored_hardening_and_reaper_v1' THEN 1 ELSE 0 END) AS has_0078,
        MAX(CASE WHEN id = '0079_post_fb59add_and_digital_features_v1' THEN 1 ELSE 0 END) AS has_0079,
        MAX(CASE WHEN id = '0080_seller_telegram_bot_v1' THEN 1 ELSE 0 END) AS has_0080,
        MAX(CASE WHEN id = '0081_seller_telegram_bot_wave2' THEN 1 ELSE 0 END) AS has_0081,
        MAX(CASE WHEN id = '0082_ai_observability_and_guardrails_v1' THEN 1 ELSE 0 END) AS has_0082,
        MAX(CASE WHEN id = '0083_ai_rag_tools_cache_routing_v2' THEN 1 ELSE 0 END) AS has_0083,
        MAX(CASE WHEN id = '0084_deal_hunter_multi_platform_v1' THEN 1 ELSE 0 END) AS has_0084,
        MAX(CASE WHEN id = '0085_seller_auto_approve_metadata' THEN 1 ELSE 0 END) AS has_0085,
        MAX(CASE WHEN id = '0086_hot_query_composite_indexes' THEN 1 ELSE 0 END) AS has_0086,
        MAX(CASE WHEN id = '0087_audit_hot_indexes_v1' THEN 1 ELSE 0 END) AS has_0087,
        MAX(CASE WHEN id = '0088_business_logic_hardening_v1' THEN 1 ELSE 0 END) AS has_0088,
        MAX(CASE WHEN id = '0089_seller_quotas_and_promo_extension_v1' THEN 1 ELSE 0 END) AS has_0089,
        MAX(CASE WHEN id = '0090_platform_wallet_kill_switch_v1' THEN 1 ELSE 0 END) AS has_0090,
        MAX(CASE WHEN id = '0091_seller_crypto_and_alipay_gateways_v1' THEN 1 ELSE 0 END) AS has_0091,
        MAX(CASE WHEN id = '0092_intershop_affiliate_direct_settlement_v1' THEN 1 ELSE 0 END) AS has_0092,
        MAX(CASE WHEN id = '0093_lane1_mcp_trust_gate_v1' THEN 1 ELSE 0 END) AS has_0093,
        MAX(CASE WHEN id = '0094_lane2_external_link_products' THEN 1 ELSE 0 END) AS has_0094,
        MAX(CASE WHEN id = '0095_lane3_buyer_bounty_board' THEN 1 ELSE 0 END) AS has_0095,
        MAX(CASE WHEN id = '0096_ch3_x402_direct_passkeys_trust_v1' THEN 1 ELSE 0 END) AS has_0096,
        MAX(CASE WHEN id = '0097_ch4_3_auto_rfq_v1' THEN 1 ELSE 0 END) AS has_0097,
        MAX(CASE WHEN id = '0098_ch4_5_seller_remote_mcp_v1' THEN 1 ELSE 0 END) AS has_0098,
        MAX(CASE WHEN id = '0099_ch5_1_r2_digital_delivery_v1' THEN 1 ELSE 0 END) AS has_0099,
        MAX(CASE WHEN id = '0100_ch5_2_license_contract_sla_v1' THEN 1 ELSE 0 END) AS has_0100,
        MAX(CASE WHEN id = '0101_ch5_3_hybrid_search_zero_results_v1' THEN 1 ELSE 0 END) AS has_0101,
        MAX(CASE WHEN id = '0102_ch5_4_agent_hitl_approvals_v1' THEN 1 ELSE 0 END) AS has_0102,
        MAX(CASE WHEN id = '0103_ch7_1_product_trials_v1' THEN 1 ELSE 0 END) AS has_0103,
        MAX(CASE WHEN id = '0104_ch7_4_web_push_subscriptions_v1' THEN 1 ELSE 0 END) AS has_0104,
        MAX(CASE WHEN id = '0105_ch7_5_seller_pro_saas_v1' THEN 1 ELSE 0 END) AS has_0105,
        MAX(CASE WHEN id = '0106_seller_discord_bot_dual_mode_v1' THEN 1 ELSE 0 END) AS has_0106,
        MAX(CASE WHEN id = '0107_api_key_device_limit_v1' THEN 1 ELSE 0 END) AS has_0107,
        MAX(CASE WHEN id = '0108_universal_qr_payment_core_v1' THEN 1 ELSE 0 END) AS has_0108,
        MAX(CASE WHEN id = '0109_digital_categories_and_payment_country_v1' THEN 1 ELSE 0 END) AS has_0109,
        MAX(CASE WHEN id = '0110_seller_payment_guarantee_policy_v1' THEN 1 ELSE 0 END) AS has_0110,
        MAX(CASE WHEN id = '0111_ch10b_autoshop_and_sourcing_bot_v1' THEN 1 ELSE 0 END) AS has_0111,
        MAX(CASE WHEN id = '0112_perf_indexes_and_x402_unique_v1' THEN 1 ELSE 0 END) AS has_0112,
        MAX(CASE WHEN id = '0113_seller_event_webhooks_v1' THEN 1 ELSE 0 END) AS has_0113,
        MAX(CASE WHEN id = '0114_seller_telegram_bot_6lang_and_checkout' THEN 1 ELSE 0 END) AS has_0114,
        MAX(CASE WHEN id = '0115_product_warranty_policy_and_guide' THEN 1 ELSE 0 END) AS has_0115
      FROM schema_migrations;
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'seller_momo_config';
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'seller_momo_transactions';
      PRAGMA table_info(scam_identifier_reports);
      PRAGMA table_info(scam_sync_state);
      PRAGMA table_info(risk_admin_overrides);
      PRAGMA table_info(shop_risk_assessments);
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'shop_risk_appeals';
      SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'sellers'
        AND name = 'trg_sellers_clear_suspension_prior_status';
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'scam_expire_recompute_jobs';
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table'
        AND name IN ('peer_listings', 'peer_offers', 'peer_trades', 'peer_trade_events', 'peer_trade_reports', 'peer_media_assets');
      SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_peer_trades_single_active_hold';
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'seller_core_payment_attempts';
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'shipping_webhook_events';
      PRAGMA table_info(scam_expire_recompute_jobs);
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table'
        AND name IN ('sponsored_zones_config', 'sponsored_campaigns', 'sponsored_auction_bids', 'sponsored_external_domain_allowlist', 'sponsored_click_dedup_logs', 'sponsored_ad_vouchers');
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table'
        AND name IN ('sponsored_financial_ops', 'sponsored_auction_settlements', 'sponsored_order_attributions');
      PRAGMA table_info(sponsored_campaigns);
      PRAGMA table_info(seller_core_payment_attempts);
      PRAGMA table_info(seller_orders);
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table'
        AND name IN ('digital_catalog_items', 'digital_offer_links', 'digital_watch_rules', 'digital_watch_notifications', 'digital_bundle_campaigns', 'digital_bundle_items', 'digital_bundle_quotes');
      SELECT COUNT(*) AS cnt FROM system_settings WHERE key LIKE 'digital_feature.%';
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table'
        AND name IN ('seller_telegram_bots', 'seller_telegram_product_overrides', 'seller_telegram_customers', 'seller_telegram_bot_orders', 'seller_telegram_webhook_dedup', 'seller_telegram_link_tokens');
      SELECT COUNT(*) AS cnt FROM system_settings WHERE key IN ('seller_telegram_bot_global_enabled', 'seller_telegram_bot_require_approval');
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table'
        AND name IN ('seller_telegram_owner_sessions', 'seller_telegram_stock_watches');
      PRAGMA table_info(seller_telegram_customers);
      PRAGMA table_info(ai_automation_logs);
      SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_ai_logs_trace_id';
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'ai_knowledge_chunks';
      SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_ai_kb_active_doc';
      SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_ai_logs_routing_tier';
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table'
        AND name IN ('deal_hunter_providers', 'seller_deal_hunter_configs', 'deal_hunter_curated_offers', 'deal_hunter_vouchers', 'deal_hunter_clicks', 'deal_hunter_conversions');
      SELECT COUNT(*) AS cnt FROM system_settings WHERE key LIKE 'deal_hunter_%';
      SELECT name FROM sqlite_master WHERE type = 'index';
      PRAGMA table_info(seller_momo_transactions);
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'giveaway_codes';
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'mission_submissions';
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name IN ('seller_promo_codes', 'seller_promo_submissions');
      SELECT value FROM system_settings WHERE key = 'wcg_marketplace_config_v1' LIMIT 1;
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name IN ('seller_crypto_config', 'seller_crypto_payment_sessions', 'seller_crypto_transactions', 'seller_alipay_config', 'seller_alipay_payment_sessions', 'seller_alipay_transactions');
      SELECT value FROM system_settings WHERE key = 'wcg_fx_rates_v1' LIMIT 1;
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name IN ('idx_scps_expires', 'idx_sct_shop_time', 'idx_sct_order', 'idx_saps_expires', 'idx_sat_shop_time', 'idx_sat_order');
      PRAGMA table_info(seller_affiliate_partnerships);
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'seller_affiliate_settlements';
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name IN ('idx_sas_debtor_status', 'idx_sas_creditor_status', 'idx_sas_partnership');
      PRAGMA table_info(seller_products);
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name IN ('buyer_bounty_requests', 'buyer_bounty_proposals');
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name IN ('idx_buyer_bounty_requests_status_cat', 'idx_buyer_bounty_requests_buyer', 'idx_buyer_bounty_proposals_seller_unique');
      PRAGMA table_info(seller_crypto_config);
      PRAGMA table_info(user_ai_api_keys);
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name IN ('member_passkeys', 'webauthn_challenges');
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name IN ('idx_sct_currency_tx_hash_unique', 'idx_member_passkeys_cred_unique', 'idx_member_passkeys_member', 'idx_webauthn_challenges_value', 'idx_webauthn_challenges_expires');
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name IN ('seller_mcp_endpoints', 'seller_mcp_call_logs');
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name IN ('idx_seller_mcp_endpoints_seller_unique', 'idx_seller_mcp_call_logs_seller_created', 'idx_seller_mcp_call_logs_seller_idem');
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name IN ('seller_product_releases', 'digital_file_grants');
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name IN ('idx_spr_product_version_unique', 'idx_spr_seller_product', 'idx_dfg_order_product_unique', 'idx_dfg_buyer_status');
      PRAGMA table_info(seller_disputes);
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'ip_copyright_reports';
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name IN ('idx_seller_disputes_sla_open', 'idx_ip_copyright_reports_status');
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'zero_result_search_stats';
      SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_zrss_hits_recent';
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'agent_action_approvals';
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name IN ('idx_aaa_owner_status', 'idx_aaa_seller_status');
      PRAGMA table_info(seller_product_digital_configs);
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'product_trial_grants';
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name IN ('idx_ptg_product_buyer_unique', 'idx_ptg_seller_created');
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'user_push_subscriptions';
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name IN ('idx_ups_member_endpoint_unique', 'idx_ups_member_active');
      PRAGMA table_info(sponsored_ad_vouchers);
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'seller_saas_invoices';
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name IN ('idx_sponsored_ad_vouchers_target_seller', 'idx_ssi_invoice_code_unique', 'idx_ssi_seller_status');
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name IN ('seller_discord_bots', 'seller_discord_guild_links', 'seller_discord_link_tokens', 'seller_discord_bot_sessions', 'seller_discord_bot_updates');
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name IN ('idx_sdgl_seller_active', 'idx_sdlt_seller_expires', 'idx_sdbs_parent_order', 'idx_sdbs_user_created', 'idx_sdbs_order_code');
      PRAGMA table_info(seller_api_keys);
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'seller_api_key_devices';
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name IN ('idx_sak_dev_key', 'idx_sak_dev_key_ip_dev');
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name IN ('seller_qr_gateways', 'seller_qr_payment_intents', 'seller_qr_webhook_events');
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name IN ('idx_seller_qr_gateways_active', 'idx_qr_intents_parent_payee', 'idx_qr_intents_memo_lookup', 'idx_qr_intents_external_id', 'idx_qr_intents_expiry', 'idx_qr_intents_pending_exact_amt', 'idx_qr_webhook_events_seller');
      SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_sellers_payment_country_mode';
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name IN ('seller_sourcing_configs', 'seller_sourcing_candidates', 'auto_shop_onboarding_logs');
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name IN ('idx_seller_sourcing_configs_enabled', 'idx_seller_sourcing_candidates_seller_status', 'idx_seller_sourcing_candidates_seller_published_day', 'idx_auto_shop_logs_ip_time', 'idx_auto_shop_logs_device_time');
      PRAGMA table_info(seller_sourcing_candidates);
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name IN ('uq_sbc_matched_tx', 'idx_seller_codes_order_status', 'idx_ip_rate_limits_action_locked', 'idx_ip_rate_limits_last_attempt', 'idx_seller_orders_escrow_due', 'idx_orders_pending_expires', 'idx_orders_payment_status_method_expires', 'idx_sponsored_campaigns_status_ends', 'idx_sellers_saas_tier_expires', 'idx_sdbs_delivery_expires', 'idx_voucher_redemptions_member_code');
      SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name IN ('seller_event_webhooks', 'seller_event_webhook_logs');
      SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_sewl_seller_created';
      PRAGMA table_info(seller_telegram_bots);
      PRAGMA table_info(seller_telegram_stock_watches);
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'seller_telegram_checkout_sessions';
      SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_stcs_expires';
    `,
  });

  const postMemberCols = new Set((verifyRes[0]?.results || []).map((r) => String(r.name || '')));
  const postSellerCols = new Set((verifyRes[1]?.results || []).map((r) => String(r.name || '')));
  const hasTrustLogsTable = (verifyRes[2]?.results || []).length === 1;
  const hasPlatformLedger = (verifyRes[3]?.results || []).length === 1;
  const hasSellerRedemptions = (verifyRes[4]?.results || []).length === 1;
  const postSvCols = new Set((verifyRes[5]?.results || []).map((r) => String(r.name || '')));
  const totalMigrations = Number(verifyRes[6]?.results?.[0]?.total || 0);
  const has0063 = Number(verifyRes[6]?.results?.[0]?.has_0063 || 0) === 1;
  const has0064 = Number(verifyRes[6]?.results?.[0]?.has_0064 || 0) === 1;
  const has0065 = Number(verifyRes[6]?.results?.[0]?.has_0065 || 0) === 1;
  const has0066 = Number(verifyRes[6]?.results?.[0]?.has_0066 || 0) === 1;
  const has0069 = Number(verifyRes[6]?.results?.[0]?.has_0069 || 0) === 1;
  const has0070 = Number(verifyRes[6]?.results?.[0]?.has_0070 || 0) === 1;
  const has0071 = Number(verifyRes[6]?.results?.[0]?.has_0071 || 0) === 1;
  const has0072 = Number(verifyRes[6]?.results?.[0]?.has_0072 || 0) === 1;
  const has0073 = Number(verifyRes[6]?.results?.[0]?.has_0073 || 0) === 1;
  const has0074 = Number(verifyRes[6]?.results?.[0]?.has_0074 || 0) === 1;
  const has0075 = Number(verifyRes[6]?.results?.[0]?.has_0075 || 0) === 1;
  const has0076 = Number(verifyRes[6]?.results?.[0]?.has_0076 || 0) === 1;
  const has0077 = Number(verifyRes[6]?.results?.[0]?.has_0077 || 0) === 1;
  const has0078 = Number(verifyRes[6]?.results?.[0]?.has_0078 || 0) === 1;
  const has0079 = Number(verifyRes[6]?.results?.[0]?.has_0079 || 0) === 1;
  const has0080 = Number(verifyRes[6]?.results?.[0]?.has_0080 || 0) === 1;
  const has0081 = Number(verifyRes[6]?.results?.[0]?.has_0081 || 0) === 1;
  const has0082 = Number(verifyRes[6]?.results?.[0]?.has_0082 || 0) === 1;
  const has0083 = Number(verifyRes[6]?.results?.[0]?.has_0083 || 0) === 1;
  const has0084 = Number(verifyRes[6]?.results?.[0]?.has_0084 || 0) === 1;
  const has0085 = Number(verifyRes[6]?.results?.[0]?.has_0085 || 0) === 1;
  const has0086 = Number(verifyRes[6]?.results?.[0]?.has_0086 || 0) === 1;
  const has0087 = Number(verifyRes[6]?.results?.[0]?.has_0087 || 0) === 1;
  const has0088 = Number(verifyRes[6]?.results?.[0]?.has_0088 || 0) === 1;
  const has0089 = Number(verifyRes[6]?.results?.[0]?.has_0089 || 0) === 1;
  const has0090 = Number(verifyRes[6]?.results?.[0]?.has_0090 || 0) === 1;
  const has0091 = Number(verifyRes[6]?.results?.[0]?.has_0091 || 0) === 1;
  const has0092 = Number(verifyRes[6]?.results?.[0]?.has_0092 || 0) === 1;
  const has0093 = Number(verifyRes[6]?.results?.[0]?.has_0093 || 0) === 1;
  const has0094 = Number(verifyRes[6]?.results?.[0]?.has_0094 || 0) === 1;
  const has0095 = Number(verifyRes[6]?.results?.[0]?.has_0095 || 0) === 1;
  const has0096 = Number(verifyRes[6]?.results?.[0]?.has_0096 || 0) === 1;
  const has0097 = Number(verifyRes[6]?.results?.[0]?.has_0097 || 0) === 1;
  const has0098 = Number(verifyRes[6]?.results?.[0]?.has_0098 || 0) === 1;
  const has0099 = Number(verifyRes[6]?.results?.[0]?.has_0099 || 0) === 1;
  const has0100 = Number(verifyRes[6]?.results?.[0]?.has_0100 || 0) === 1;
  const has0101 = Number(verifyRes[6]?.results?.[0]?.has_0101 || 0) === 1;
  const has0102 = Number(verifyRes[6]?.results?.[0]?.has_0102 || 0) === 1;
  const has0103 = Number(verifyRes[6]?.results?.[0]?.has_0103 || 0) === 1;
  const has0104 = Number(verifyRes[6]?.results?.[0]?.has_0104 || 0) === 1;
  const has0105 = Number(verifyRes[6]?.results?.[0]?.has_0105 || 0) === 1;
  const has0106 = Number(verifyRes[6]?.results?.[0]?.has_0106 || 0) === 1;
  const has0107 = Number(verifyRes[6]?.results?.[0]?.has_0107 || 0) === 1;
  const has0108 = Number(verifyRes[6]?.results?.[0]?.has_0108 || 0) === 1;
  const has0109 = Number(verifyRes[6]?.results?.[0]?.has_0109 || 0) === 1;
  const has0110 = Number(verifyRes[6]?.results?.[0]?.has_0110 || 0) === 1;
  const has0111 = Number(verifyRes[6]?.results?.[0]?.has_0111 || 0) === 1;
  const has0112 = Number(verifyRes[6]?.results?.[0]?.has_0112 || 0) === 1;
  const has0113 = Number(verifyRes[6]?.results?.[0]?.has_0113 || 0) === 1;
  const has0114 = Number(verifyRes[6]?.results?.[0]?.has_0114 || 0) === 1;
  const has0115 = Number(verifyRes[6]?.results?.[0]?.has_0115 || 0) === 1;
  const hasSellerMomoConfig = (verifyRes[7]?.results || []).length === 1;
  const hasSellerMomoTx = (verifyRes[8]?.results || []).length === 1;
  const postSirCols = new Set((verifyRes[9]?.results || []).map((r) => String(r.name || '')));
  const postSssCols = new Set((verifyRes[10]?.results || []).map((r) => String(r.name || '')));
  const postRaoCols = new Set((verifyRes[11]?.results || []).map((r) => String(r.name || '')));
  const postSraCols = new Set((verifyRes[12]?.results || []).map((r) => String(r.name || '')));
  const hasAppealsTable = (verifyRes[13]?.results || []).length === 1;
  const hasSellerSuspensionTrigger = (verifyRes[14]?.results || []).length === 1;
  const hasExpireRecomputeJobsTable = (verifyRes[15]?.results || []).length === 1;
  const peerTablesCount = Number(verifyRes[16]?.results?.[0]?.cnt || 0);
  const hasPeerSingleHoldIndex = (verifyRes[17]?.results || []).length === 1;
  const hasCorePayAttemptsTable = (verifyRes[18]?.results || []).length === 1;
  const hasShippingWebhookEventsTable = (verifyRes[19]?.results || []).length === 1;
  const postSerjCols = new Set((verifyRes[20]?.results || []).map((r) => String(r.name || '')));
  const sponsoredTablesCount = Number(verifyRes[21]?.results?.[0]?.cnt || 0);
  const sponsoredHardeningTablesCount = Number(verifyRes[22]?.results?.[0]?.cnt || 0);
  const postSpCampCols = new Set((verifyRes[23]?.results || []).map((r) => String(r.name || '')));
  const postAttemptCols = new Set((verifyRes[24]?.results || []).map((r) => String(r.name || '')));
  const postSoCols = new Set((verifyRes[25]?.results || []).map((r) => String(r.name || '')));
  const digitalTablesCount = Number(verifyRes[26]?.results?.[0]?.cnt || 0);
  const digitalFlagsCount = Number(verifyRes[27]?.results?.[0]?.cnt || 0);
  const sellerTgTablesCount = Number(verifyRes[28]?.results?.[0]?.cnt || 0);
  const sellerTgSettingsCount = Number(verifyRes[29]?.results?.[0]?.cnt || 0);
  const sellerTgWave2TablesCount = Number(verifyRes[30]?.results?.[0]?.cnt || 0);
  const postStcCols = new Set((verifyRes[31]?.results || []).map((r) => String(r.name || '')));
  const postAiLogCols = new Set((verifyRes[32]?.results || []).map((r) => String(r.name || '')));
  const hasAiTraceIdIndex = (verifyRes[33]?.results || []).length === 1;
  const hasAiKbTable = (verifyRes[34]?.results || []).length === 1;
  const hasAiKbIndex = (verifyRes[35]?.results || []).length === 1;
  const hasAiRoutingIdx = (verifyRes[36]?.results || []).length === 1;
  const dealHunterTablesCount = Number(verifyRes[37]?.results?.[0]?.cnt || 0);
  const dealHunterSettingsCount = Number(verifyRes[38]?.results?.[0]?.cnt || 0);
  const postIndexSet = new Set((verifyRes[39]?.results || []).map((r) => String(r.name || '')));
  const postSmtCols = new Set((verifyRes[40]?.results || []).map((r) => String(r.name || '')));
  const hasGiveawayCodesTable = (verifyRes[41]?.results || []).length === 1;
  const hasMissionSubmissionsTable = (verifyRes[42]?.results || []).length === 1;
  const promo0089TablesCount = Number(verifyRes[43]?.results?.[0]?.cnt || 0);
  const marketplaceCfgRaw0090 = verifyRes[44]?.results?.[0]?.value;
  let has0090ConfigState = true;
  if (typeof marketplaceCfgRaw0090 === 'string' && marketplaceCfgRaw0090.trim()) {
    try {
      const parsedCfg0090 = JSON.parse(marketplaceCfgRaw0090);
      has0090ConfigState =
        Boolean(parsedCfg0090) &&
        typeof parsedCfg0090 === 'object' &&
        !Array.isArray(parsedCfg0090) &&
        typeof parsedCfg0090.platform_wallet_enabled === 'boolean';
    } catch {
      has0090ConfigState = false;
    }
  }
  const hotIdx0086Count = applicable0086Indexes.filter(([, idxName]) => postIndexSet.has(idxName)).length;
  const hotIdx0087Count = applicable0087Indexes.filter(([, idxName]) => postIndexSet.has(idxName)).length;
  const has0084State = dealHunterTablesCount === 6 && dealHunterSettingsCount >= 11 && has0084;
  const hasAi0082Cols =
    postAiLogCols.has('trace_id') &&
    postAiLogCols.has('prompt_tokens') &&
    postAiLogCols.has('output_tokens') &&
    postAiLogCols.has('cached_tokens') &&
    postAiLogCols.has('total_tokens') &&
    postAiLogCols.has('input_snapshot') &&
    postAiLogCols.has('output_snapshot') &&
    postAiLogCols.has('guardrail_flags') &&
    postAiLogCols.has('http_status');
  const hasAi0083Cols =
    postAiLogCols.has('routing_tier') &&
    postAiLogCols.has('tools_used') &&
    postAiLogCols.has('rag_sources') &&
    postAiLogCols.has('cache_mode');
  const has0082State = hasAi0082Cols && hasAiTraceIdIndex && has0082;
  const has0083State = hasAiKbTable && hasAiKbIndex && hasAi0083Cols && hasAiRoutingIdx && has0083;
  const hasStcRateCols = postStcCols.size === 0 || (postStcCols.has('rate_window_started_at') && postStcCols.has('rate_window_count'));
  const hasSpForfeitCol = postSpCampCols.size === 0 || postSpCampCols.has('needs_manual_forfeit');
  const hasAttemptLeaseOwnerCol =
    postAttemptCols.size === 0 || (postAttemptCols.has('lease_owner_token') && postAttemptCols.has('voucher_released_at'));
  const hasSoBundleCols =
    postSoCols.size === 0 || (postSoCols.has('bundle_campaign_id') && postSoCols.has('bundle_quote_id'));
  const has0074ExpireCols =
    postSirCols.size === 0 ||
    (postSirCols.has('expire_audit_id') && postSirCols.has('expired_at') && postSirCols.has('expire_reason'));
  const has0074State = !tableSet.has('sellers') || (hasExpireRecomputeJobsTable && has0074ExpireCols);
  const has0075State = !tableSet.has('sellers') || (peerTablesCount === 6 && hasPeerSingleHoldIndex && has0075);
  const has0076LeaseCols =
    postSerjCols.size === 0 ||
    (postSerjCols.has('lease_token') && postSerjCols.has('lease_expires_at') && postSerjCols.has('max_attempts'));
  const has0076State =
    !tableSet.has('sellers') ||
    (hasCorePayAttemptsTable && hasShippingWebhookEventsTable && has0076LeaseCols && has0076);
  const has0077State =
    !tableSet.has('sellers') ||
    (sponsoredTablesCount === 6 && has0077);
  const has0078State =
    !tableSet.has('sellers') ||
    (sponsoredHardeningTablesCount === 3 && hasSpForfeitCol && has0078);
  const has0079State =
    !tableSet.has('sellers') ||
    (digitalTablesCount === 7 && digitalFlagsCount >= 7 && hasAttemptLeaseOwnerCol && hasSoBundleCols && has0079);
  const has0080State =
    !tableSet.has('sellers') ||
    (sellerTgTablesCount === 6 && sellerTgSettingsCount >= 2 && has0080);
  const has0081State =
    !tableSet.has('sellers') ||
    (sellerTgWave2TablesCount === 2 && hasStcRateCols && has0081);
  const hasSellerSuspensionState =
    !tableSet.has('sellers') || (postSellerCols.has('suspended_from_status') && hasSellerSuspensionTrigger);
  const has0085State =
    !tableSet.has('sellers') ||
    (postSellerCols.has('approval_mode') &&
      postSellerCols.has('auto_approved_at') &&
      postSellerCols.has('auto_approved_risk_score') &&
      has0085);
  const has0086State =
    !tableSet.has('sellers') ||
    (hotIdx0086Count === applicable0086Indexes.length &&
      (!all0086IndexesPresentOrScheduled || has0086));
  const has0087State =
    hotIdx0087Count === applicable0087Indexes.length &&
    (!all0087IndexesPresentOrScheduled || has0087);
  const has0088State =
    postMemberCols.has('session_revoked_at') &&
    (!postMemberCols.has('username') || postIndexSet.has('idx_members_username_lower_unique')) &&
    (!tableSet.has('sponsored_campaigns') || postSpCampCols.has('current_term_paid_core')) &&
    (!hasSellerMomoTx || postSmtCols.has('refund_request_id')) &&
    (!hasGiveawayCodesTable || postIndexSet.has('idx_giveaway_codes_unique_content')) &&
    (!hasMissionSubmissionsTable || postIndexSet.has('idx_mission_sub_user_mission_created')) &&
    has0088;
  const has0089SellerState =
    !tableSet.has('sellers') ||
    (postSellerCols.has('is_auto_provisioned') &&
      postSellerCols.has('trial_clock_started_at') &&
      postSellerCols.has('expires_at') &&
      postSellerCols.has('max_products_override') &&
      postSellerCols.has('max_images_per_product_override') &&
      postSellerCols.has('promo_abuse_strikes') &&
      postSellerCols.has('promo_extension_banned') &&
      postIndexSet.has('idx_sellers_status_expires'));
  const has0089State =
    has0089SellerState &&
    promo0089TablesCount === 2 &&
    postIndexSet.has('idx_seller_promo_codes_seller') &&
    postIndexSet.has('idx_seller_promo_sub_url_unique') &&
    postIndexSet.has('idx_seller_promo_sub_seller') &&
    postIndexSet.has('idx_seller_promo_sub_audit') &&
    postIndexSet.has('idx_seller_promo_sub_author') &&
    has0089;
  const has0090State = has0090ConfigState && has0090;
  const gw0091TablesCount = Number(verifyRes[45]?.results?.[0]?.cnt || 0);
  const fxRatesRaw0091 = verifyRes[46]?.results?.[0]?.value;
  let has0091FxState = false;
  if (typeof fxRatesRaw0091 === 'string' && fxRatesRaw0091.trim()) {
    try {
      const parsedFx0091 = JSON.parse(fxRatesRaw0091);
      has0091FxState =
        Boolean(parsedFx0091) &&
        typeof parsedFx0091 === 'object' &&
        Number.isFinite(Number(parsedFx0091.vnd_per_usd)) &&
        Number.isFinite(Number(parsedFx0091.vnd_per_cny));
    } catch {
      has0091FxState = false;
    }
  }
  const gw0091IdxCount = Number(verifyRes[47]?.results?.[0]?.cnt || 0);
  const has0091State = gw0091TablesCount === 6 && gw0091IdxCount === 6 && has0091FxState && has0091;
  const postSapCols = new Set((verifyRes[48]?.results || []).map((r) => String(r.name || '')));
  const has0092SettlementsTable = (verifyRes[49]?.results || []).length === 1;
  const sas0092IdxCount = Number(verifyRes[50]?.results?.[0]?.cnt || 0);
  const has0092SapCols =
    !tableSet.has('seller_affiliate_partnerships') ||
    (postSapCols.has('settlement_mode') &&
      postSapCols.has('reseller_credit_limit_vnd') &&
      postSapCols.has('open_reseller_debt_vnd') &&
      postSapCols.has('open_supplier_commission_owed_vnd') &&
      postSapCols.has('settlement_paused'));
  const has0092SoCols =
    !tableSet.has('seller_orders') ||
    (postSoCols.has('gateway_payee_seller_id') &&
      postSoCols.has('affiliate_settlement_mode') &&
      postSoCols.has('affiliate_credit_reserved_vnd') &&
      postSoCols.has('affiliate_partnership_id') &&
      postIndexSet.has('idx_so_gateway_payee_status'));
  let has0092ConfigState = true;
  if (typeof marketplaceCfgRaw0090 === 'string' && marketplaceCfgRaw0090.trim()) {
    try {
      const parsedCfg0092 = JSON.parse(marketplaceCfgRaw0090);
      has0092ConfigState =
        Boolean(parsedCfg0092) &&
        typeof parsedCfg0092 === 'object' &&
        !Array.isArray(parsedCfg0092) &&
        typeof parsedCfg0092.affiliate_direct_settlement_enabled === 'boolean';
    } catch {
      has0092ConfigState = false;
    }
  }
  const has0092State =
    has0092SapCols &&
    has0092SoCols &&
    has0092SettlementsTable &&
    sas0092IdxCount === 3 &&
    has0092ConfigState &&
    has0092;
  const has0093State =
    (!tableSet.has('sellers') ||
      (postSellerCols.has('mcp_eligible') &&
        postSellerCols.has('mcp_quarantined_until') &&
        (!postSellerCols.has('status') || !postSellerCols.has('deleted_at') || postIndexSet.has('idx_sellers_mcp_eligible')))) &&
    has0093;
  const postSpCols = new Set((verifyRes[51]?.results || []).map((r) => String(r.name || '')));
  const bounty0095TablesCount = Number(verifyRes[52]?.results?.[0]?.cnt || 0);
  const bounty0095IdxCount = Number(verifyRes[53]?.results?.[0]?.cnt || 0);
  const has0094State =
    (!tableSet.has('seller_products') ||
      (postSpCols.has('external_url') &&
        postSpCols.has('external_platform') &&
        postSpCols.has('external_domain') &&
        postSpCols.has('outbound_click_count') &&
        (!postSpCols.has('status') || postIndexSet.has('idx_seller_products_ext_platform_status')))) &&
    has0094;
  const has0095State =
    bounty0095TablesCount === 2 &&
    bounty0095IdxCount === 3 &&
    (!tableSet.has('seller_orders') ||
      (postSoCols.has('bounty_id') &&
        postSoCols.has('bounty_proposal_id') &&
        postIndexSet.has('idx_seller_orders_bounty_id'))) &&
    has0095;
  const postSccCols = new Set((verifyRes[54]?.results || []).map((r) => String(r.name || '')));
  const postUakCols = new Set((verifyRes[55]?.results || []).map((r) => String(r.name || '')));
  const passkey0096TablesCount = Number(verifyRes[56]?.results?.[0]?.cnt || 0);
  const ch3_0096IdxCount = Number(verifyRes[57]?.results?.[0]?.cnt || 0);
  const has0096State =
    postSccCols.has('x402_wallet_address') &&
    postSccCols.has('x402_network') &&
    (!tableSet.has('user_ai_api_keys') || postUakCols.has('min_seller_trust_score')) &&
    passkey0096TablesCount === 2 &&
    ch3_0096IdxCount === 5 &&
    has0096;
  const has0097State =
    (!tableSet.has('seller_products') ||
      (postSpCols.has('rfq_enabled') &&
        postSpCols.has('rfq_floor_price_core') &&
        postSpCols.has('rfq_min_qty') &&
        (!postSpCols.has('is_paused') || postIndexSet.has('idx_seller_products_rfq_active')))) &&
    has0097;
  const mcp0098TablesCount = Number(verifyRes[58]?.results?.[0]?.cnt || 0);
  const mcp0098IdxCount = Number(verifyRes[59]?.results?.[0]?.cnt || 0);
  const has0098State = mcp0098TablesCount === 2 && mcp0098IdxCount === 3 && has0098;
  const r2_0099TablesCount = Number(verifyRes[60]?.results?.[0]?.cnt || 0);
  const r2_0099IdxCount = Number(verifyRes[61]?.results?.[0]?.cnt || 0);
  const has0099State = r2_0099TablesCount === 2 && r2_0099IdxCount === 4 && has0099;
  const postSdCols = new Set((verifyRes[62]?.results || []).map((r) => String(r.name || '')));
  const hasIpCopyrightReportsTable = (verifyRes[63]?.results || []).length === 1;
  const ch52_0100IdxCount = Number(verifyRes[64]?.results?.[0]?.cnt || 0);
  const has0100State =
    (!tableSet.has('seller_products') ||
      (postSpCols.has('license_type') &&
        postSpCols.has('artifact_format') &&
        postSpCols.has('refund_policy_code') &&
        postSpCols.has('compatibility_tags_json'))) &&
    (!tableSet.has('sellers') || postSellerCols.has('seller_kyc_tier')) &&
    (!tableSet.has('seller_orders') || postSoCols.has('contract_snapshot_json')) &&
    (!tableSet.has('seller_disputes') ||
      (postSdCols.has('seller_sla_deadline_at') &&
        postSdCols.has('sla_breached_at') &&
        postSdCols.has('evidence_json') &&
        postSdCols.has('resolution_action'))) &&
    hasIpCopyrightReportsTable &&
    ch52_0100IdxCount >= (tableSet.has('seller_disputes') ? 2 : 1) &&
    has0100;
  const hasZrssTable = (verifyRes[65]?.results || []).length === 1;
  const hasZrssIdx = (verifyRes[66]?.results || []).length === 1;
  const has0101State = hasZrssTable && hasZrssIdx && has0101;
  const hasAaaTable = (verifyRes[67]?.results || []).length === 1;
  const aaaIdxCount = Number(verifyRes[68]?.results?.[0]?.cnt || 0);
  const has0102State =
    (!tableSet.has('user_ai_api_keys') || postUakCols.has('require_confirm_new_seller')) &&
    hasAaaTable &&
    aaaIdxCount === 2 &&
    has0102;
  const postSpdcCols = new Set((verifyRes[69]?.results || []).map((r) => String(r.name || '')));
  const hasPtgTable = (verifyRes[70]?.results || []).length === 1;
  const ptgIdxCount = Number(verifyRes[71]?.results?.[0]?.cnt || 0);
  const has0103State =
    (!tableSet.has('seller_product_digital_configs') ||
      (postSpdcCols.has('trial_mode') &&
        postSpdcCols.has('preview_r2_key') &&
        postSpdcCols.has('preview_size_bytes'))) &&
    hasPtgTable &&
    ptgIdxCount === 2 &&
    has0103;
  const hasUpsTable = (verifyRes[72]?.results || []).length === 1;
  const upsIdxCount = Number(verifyRes[73]?.results?.[0]?.cnt || 0);
  const has0104State = hasUpsTable && upsIdxCount === 2 && has0104;
  const postSavCols = new Set((verifyRes[74]?.results || []).map((r) => String(r.name || '')));
  const hasSsiTable = (verifyRes[75]?.results || []).length === 1;
  const ssiIdxCount = Number(verifyRes[76]?.results?.[0]?.cnt || 0);
  const has0105State =
    (!tableSet.has('sellers') ||
      (postSellerCols.has('saas_plan_tier') &&
        postSellerCols.has('saas_plan_expires_at') &&
        postSellerCols.has('r2_quota_bytes') &&
        postSellerCols.has('r2_used_bytes'))) &&
    (postSavCols.size === 0 || postSavCols.has('target_seller_id')) &&
    hasSsiTable &&
    ssiIdxCount >= (postSavCols.size > 0 ? 3 : 2) &&
    has0105;
  const dc0106TablesCount = Number(verifyRes[77]?.results?.[0]?.cnt || 0);
  const dc0106IdxCount = Number(verifyRes[78]?.results?.[0]?.cnt || 0);
  const has0106State = dc0106TablesCount === 5 && dc0106IdxCount === 5 && has0106;
  const postSakCols = new Set((verifyRes[79]?.results || []).map((r) => String(r.name || '')));
  const hasSak0107Col = !tableSet.has('seller_api_keys') || postSakCols.has('max_devices');
  const hasSak0107Tbl = (verifyRes[80]?.results || []).length === 1;
  const sak0107IdxCount = Number(verifyRes[81]?.results?.[0]?.cnt || 0);
  const has0107State = hasSak0107Col && hasSak0107Tbl && sak0107IdxCount === 2 && has0107;
  const uqr0108TablesCount = Number(verifyRes[82]?.results?.[0]?.cnt || 0);
  const uqr0108IdxCount = Number(verifyRes[83]?.results?.[0]?.cnt || 0);
  const has0108State = uqr0108TablesCount === 3 && uqr0108IdxCount === 7 && has0108;
  const has0109Idx = (verifyRes[84]?.results || []).length === 1;
  const has0109Cols =
    !tableSet.has('sellers') ||
    (postSellerCols.has('payment_country_mode') &&
      postSellerCols.has('payment_country_primary') &&
      postSellerCols.has('payment_country_admin_lock') &&
      postSellerCols.has('payment_country_lock_reason'));
  const has0109State = has0109Cols && (!tableSet.has('sellers') || has0109Idx) && has0109;
  const has0110Col = !tableSet.has('sellers') || postSellerCols.has('payment_guarantee_policy');
  const has0110State = has0110Col && has0110;
  const s0111TablesCount = Number(verifyRes[85]?.results?.[0]?.cnt || 0);
  const s0111IdxCount = Number(verifyRes[86]?.results?.[0]?.cnt || 0);
  const has0111State = s0111TablesCount === 3 && s0111IdxCount === 5 && has0111;
  const postSscCols = new Set((verifyRes[87]?.results || []).map((r) => String(r.name || '')));
  const perf0112IdxCount = Number(verifyRes[88]?.results?.[0]?.cnt || 0);
  const has0112State = postSscCols.has('external_url') && perf0112IdxCount >= applicable0112Indexes.length && has0112;
  const wh0113TablesCount = Number(verifyRes[89]?.results?.[0]?.cnt || 0);
  const has0113Idx = (verifyRes[90]?.results || []).length === 1;
  const has0113State = wh0113TablesCount === 2 && has0113Idx && has0113;
  const postStbCols = new Set((verifyRes[91]?.results || []).map((r) => String(r.name || '')));
  const postStswCols = new Set((verifyRes[92]?.results || []).map((r) => String(r.name || '')));
  const has0114CheckoutTable = (verifyRes[93]?.results || []).length === 1;
  const has0114CheckoutIdx = (verifyRes[94]?.results || []).length === 1;
  const has0114BotCols =
    !tableSet.has('sellers') ||
    (postStbCols.has('lang_code') &&
      postStbCols.has('checkout_mode') &&
      postStcCols.has('lang_code') &&
      postStcCols.has('saved_shipping_address_json') &&
      postStswCols.has('lang_code'));
  const has0114State = has0114BotCols && has0114CheckoutTable && has0114CheckoutIdx && has0114;
  const has0115Cols =
    !tableSet.has('seller_products') ||
    (postSpCols.has('warranty_policy_text') && postSpCols.has('usage_guide_text'));
  const has0115State = has0115Cols && has0115;

  const hasMemberTrustScore = postMemberCols.has('trust_score');
  const hasMemberTrustUpdatedAt = postMemberCols.has('trust_updated_at');
  const hasSellerRepUpdatedAt = !tableSet.has('sellers') || postSellerCols.has('reputation_updated_at');
  const hasSellerHolidayCols =
    !tableSet.has('sellers') ||
    (postSellerCols.has('holiday_opt_in') &&
      postSellerCols.has('holiday_fx_enabled') &&
      postSellerCols.has('holiday_preset'));
  const hasSvModerationCols =
    !tableSet.has('seller_vouchers') ||
    (postSvCols.has('admin_status') && postSvCols.has('per_user_limit') && postSvCols.has('is_public'));
  const hasDot2PrepCols =
    postSirCols.has('first_seen_at') &&
    postSirCols.has('last_synced_at') &&
    postSirCols.has('last_sync_run_id') &&
    postSirCols.has('status') &&
    postSssCols.has('current_run_id') &&
    postRaoCols.has('shop_id') &&
    postRaoCols.has('source');

  const hasDot2AppealsCols = hasAppealsTable && postSraCols.has('last_seller_refresh_at');

  log(`PASS | members.trust_score=${hasMemberTrustScore} members.trust_updated_at=${hasMemberTrustUpdatedAt}`);
  log(`PASS | sellers.reputation_updated_at=${hasSellerRepUpdatedAt} sellers.holiday_cols=${hasSellerHolidayCols}`);
  log(`PASS | trust_score_logs=${hasTrustLogsTable} platform_voucher_ledger=${hasPlatformLedger} seller_voucher_redemptions=${hasSellerRedemptions}`);
  log(`PASS | seller_momo_config=${hasSellerMomoConfig} seller_momo_transactions=${hasSellerMomoTx}`);
  log(`PASS | seller_vouchers.0065_cols=${hasSvModerationCols}`);
  log(`PASS | scam_risk_dot2_prep_cols=${hasDot2PrepCols} dot2_appeals=${hasDot2AppealsCols} has_0069=${has0069} has_0070=${has0070} has_0071=${has0071}`);
  log(`PASS | seller_suspension_state=${hasSellerSuspensionState} has_0072=${has0072} has_0073=${has0073} has_0074=${has0074} expire_recompute_jobs=${has0074State} has_0075=${has0075} peer_market_tables=${peerTablesCount}/6 peer_hold_idx=${hasPeerSingleHoldIndex} has_0076=${has0076} core_pay_attempts=${hasCorePayAttemptsTable} shipping_wh_events=${hasShippingWebhookEventsTable} serj_lease_cols=${has0076LeaseCols} has_0077=${has0077} sponsored_tables=${sponsoredTablesCount}/6 has_0078=${has0078} sponsored_hardening_tables=${sponsoredHardeningTablesCount}/3 sp_forfeit_col=${hasSpForfeitCol} has_0079=${has0079} digital_tables=${digitalTablesCount}/7 digital_flags=${digitalFlagsCount}/7 attempt_lease_owner=${hasAttemptLeaseOwnerCol} so_bundle_cols=${hasSoBundleCols} has_0080=${has0080} seller_tg_tables=${sellerTgTablesCount}/6 seller_tg_settings=${sellerTgSettingsCount}/2 has_0081=${has0081} seller_tg_wave2_tables=${sellerTgWave2TablesCount}/2 stc_rate_cols=${hasStcRateCols} has_0082=${has0082} ai_0082_cols=${hasAi0082Cols} ai_trace_idx=${hasAiTraceIdIndex} has_0083=${has0083} ai_kb_tbl=${hasAiKbTable} ai_kb_idx=${hasAiKbIndex} ai_0083_cols=${hasAi0083Cols} ai_routing_idx=${hasAiRoutingIdx} has_0084=${has0084} deal_hunter_tables=${dealHunterTablesCount}/6 deal_hunter_settings=${dealHunterSettingsCount}/11`);
  log(`PASS | schema_migrations total=${totalMigrations} has_0063=${has0063} has_0064=${has0064} has_0065=${has0065} has_0066=${has0066} has_0069=${has0069} has_0070=${has0070} has_0071=${has0071} has_0072=${has0072} has_0073=${has0073} has_0074=${has0074} has_0075=${has0075} has_0076=${has0076} has_0077=${has0077} has_0078=${has0078} has_0079=${has0079} has_0080=${has0080} has_0081=${has0081} has_0082=${has0082} has_0083=${has0083} has_0084=${has0084} has_0085=${has0085} has_0086=${has0086} hot_idx_0086=${hotIdx0086Count}/${applicable0086Indexes.length} has_0087=${has0087} hot_idx_0087=${hotIdx0087Count}/${applicable0087Indexes.length} has_0088=${has0088} has_0088_state=${has0088State} has_0089=${has0089} has_0089_state=${has0089State} has_0090=${has0090} has_0090_state=${has0090State} has_0091=${has0091} gw_0091_tables=${gw0091TablesCount}/6 gw_0091_idx=${gw0091IdxCount}/6 has_0091_state=${has0091State} has_0092=${has0092} sas_0092_tbl=${has0092SettlementsTable} sas_0092_idx=${sas0092IdxCount}/3 has_0092_state=${has0092State} has_0093=${has0093} has_0093_state=${has0093State} has_0094=${has0094} has_0094_state=${has0094State} has_0095=${has0095} bounty_0095_tbl=${bounty0095TablesCount}/2 bounty_0095_idx=${bounty0095IdxCount}/3 has_0095_state=${has0095State} has_0096=${has0096} ch3_0096_tbl=${passkey0096TablesCount}/2 ch3_0096_idx=${ch3_0096IdxCount}/5 has_0096_state=${has0096State} has_0097=${has0097} has_0097_state=${has0097State} has_0098=${has0098} mcp_0098_tbl=${mcp0098TablesCount}/2 mcp_0098_idx=${mcp0098IdxCount}/3 has_0098_state=${has0098State} has_0099=${has0099} r2_0099_tbl=${r2_0099TablesCount}/2 r2_0099_idx=${r2_0099IdxCount}/4 has_0099_state=${has0099State} has_0100=${has0100} ip_0100_tbl=${hasIpCopyrightReportsTable} ch52_0100_idx=${ch52_0100IdxCount} has_0100_state=${has0100State} has_0101=${has0101} zrss_0101_tbl=${hasZrssTable} zrss_0101_idx=${hasZrssIdx} has_0101_state=${has0101State} has_0102=${has0102} aaa_0102_tbl=${hasAaaTable} aaa_0102_idx=${aaaIdxCount}/2 has_0102_state=${has0102State} has_0103=${has0103} ptg_0103_tbl=${hasPtgTable} ptg_0103_idx=${ptgIdxCount}/2 has_0103_state=${has0103State} has_0104=${has0104} ups_0104_tbl=${hasUpsTable} ups_0104_idx=${upsIdxCount}/2 has_0104_state=${has0104State} has_0105=${has0105} ssi_0105_tbl=${hasSsiTable} ssi_0105_idx=${ssiIdxCount}/3 has_0105_state=${has0105State} has_0106=${has0106} dc_0106_tbl=${dc0106TablesCount}/5 dc_0106_idx=${dc0106IdxCount}/5 has_0106_state=${has0106State} has_0107=${has0107} sak_0107_col=${hasSak0107Col} sak_0107_tbl=${hasSak0107Tbl} sak_0107_idx=${sak0107IdxCount}/2 has_0107_state=${has0107State} has_0108=${has0108} uqr_0108_tbl=${uqr0108TablesCount}/3 uqr_0108_idx=${uqr0108IdxCount}/7 has_0108_state=${has0108State} has_0109=${has0109} pc_0109_cols=${has0109Cols} pc_0109_idx=${has0109Idx} has_0109_state=${has0109State} has_0110=${has0110} pgp_0110_col=${has0110Col} has_0110_state=${has0110State} has_0111=${has0111} ch10b_0111_tbl=${s0111TablesCount}/3 ch10b_0111_idx=${s0111IdxCount}/5 has_0111_state=${has0111State} has_0112=${has0112} perf_0112_idx=${perf0112IdxCount}/${applicable0112Indexes.length} has_0112_state=${has0112State} has_0113=${has0113} wh_0113_tbl=${wh0113TablesCount}/2 wh_0113_idx=${has0113Idx} has_0113_state=${has0113State} has_0114=${has0114} tg_0114_cols=${has0114BotCols} tg_0114_tbl=${has0114CheckoutTable} tg_0114_idx=${has0114CheckoutIdx} has_0114_state=${has0114State} has_0115=${has0115} wp_0115_cols=${has0115Cols} has_0115_state=${has0115State}`);

  if (
    !hasMemberTrustScore ||
    !hasMemberTrustUpdatedAt ||
    !hasSellerRepUpdatedAt ||
    !hasSellerHolidayCols ||
    !hasTrustLogsTable ||
    !hasPlatformLedger ||
    !hasSellerRedemptions ||
    !hasSellerMomoConfig ||
    !hasSellerMomoTx ||
    !hasSvModerationCols ||
    !hasDot2PrepCols ||
    !hasDot2AppealsCols ||
    !hasSellerSuspensionState ||
    !has0074State ||
    !has0075State ||
    !has0076State ||
    !has0077State ||
    !has0078State ||
    !has0079State ||
    !has0080State ||
    !has0081State ||
    !has0082State ||
    !has0083State ||
    !has0084State ||
    !has0085State ||
    !has0086State ||
    !has0087State ||
    !has0088State ||
    !has0089State ||
    !has0090State ||
    !has0091State ||
    !has0092State ||
    !has0093State ||
    !has0094State ||
    !has0095State ||
    !has0096State ||
    !has0097State ||
    !has0098State ||
    !has0099State ||
    !has0100State ||
    !has0101State ||
    !has0102State ||
    !has0103State ||
    !has0104State ||
    !has0105State ||
    !has0106State ||
    !has0107State ||
    !has0108State ||
    !has0109State ||
    !has0110State ||
    !has0111State ||
    !has0112State ||
    !has0113State ||
    !has0114State ||
    !has0115State ||
    (tableSet.has('sellers') && (!has0063 || !has0064 || !has0065 || !has0066 || !has0069 || !has0070 || !has0071 || !has0072 || !has0073 || !has0074 || !has0075 || !has0076 || !has0077 || !has0078 || !has0079 || !has0080 || !has0081 || !has0082 || !has0083 || !has0084 || !has0085 || (all0086IndexesPresentOrScheduled && !has0086) || (all0087IndexesPresentOrScheduled && !has0087) || !has0088 || !has0089 || !has0090 || !has0091 || !has0092 || !has0093 || !has0094 || !has0095 || !has0096 || !has0097 || !has0098 || !has0099 || !has0100 || !has0101 || !has0102 || !has0103 || !has0104 || !has0105 || !has0106 || !has0107 || !has0108 || !has0109 || !has0110 || !has0111 || !has0112 || !has0113 || !has0114 || !has0115))
  ) {
    throw new Error('Post-migration verification failed: required 0063-0115 columns/table/trigger/index/record missing.');
  }

  log(`D1_MIGRATE_VERIFY_EXIT=0`);
  } catch (err) {
    const msg = redactSensitiveText(err?.message || err);
    const errLine = `FAIL | ${msg}`;
    console.error(errLine);
    lines.push(errLine);
    lines.push('D1_MIGRATE_VERIFY_EXIT=1');
    throw err;
  } finally {
    writeD1LogFile(lines);
  }
}

try {
  main();
} catch {
  process.exit(1);
}
