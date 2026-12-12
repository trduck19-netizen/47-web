/**
 * PR 1 Regression Test Suite — Security Hardening & Data Safety (A1–A4, A7, A8)
 *
 * Runs 100% locally against isolated in-memory node:sqlite (zero prod D1 writes).
 * Covers:
 *   A1: SePay webhook fail-closed (503 unconfigured, 401 invalid, rejects ADMIN_SYNC_SECRET,
 *       zero D1 mutations on rejected requests, existing SUCCESS tx preserved, 413 byte limit,
 *       valid deposit + replay idempotency).
 *   A2: Telegram webhook fail-closed (503 unconfigured, 403 invalid secret, 413 byte limit,
 *       zero D1 writes on blocked paths, valid update persists cleanly).
 *   A3: Worker HTML security headers (CSP, HSTS hostname-scoped, X-Frame-Options: DENY,
 *       Referrer-Policy, Permissions-Policy, COOP) & single-CSP /sync-bridge iframe exception.
 *   A4: Zero VITE_PASSWORD_PEPPER define in vite.config.ts & removed client hashPassword.
 *   A7: News public visibility gating (PUBLISHED, DRAFT, future SCHEDULED, past SCHEDULED,
 *       invalid SCHEDULED, deleted tombstone) across /api/news, /api/news/:id, /api/sync,
 *       /api/sync-lite + public vs admin cache isolation.
 *   A8: Giveaway public allowlist projection across D1, empty/error fallback, settings,
 *       and static src/data/giveaways.json (zero codes_pool/claim_history for public,
 *       accurate remaining_codes, admin retains full access).
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { onRequestPost as sepayPost } from '../../functions/api/webhooks/sepay';
import { onRequestPost as telegramPost } from '../../functions/api/telegram/webhook';
import { onRequestGet as newsListGet } from '../../functions/api/news/index';
import { onRequestGet as newsDetailGet } from '../../functions/api/news/[id]';
import { onRequestGet as syncGet } from '../../functions/api/sync';
import { onRequestGet as syncLiteGet } from '../../functions/api/sync-lite';
import {
  applyHtmlSecurityHeaders,
  STANDARD_HTML_CSP,
  SYNC_BRIDGE_HTML_CSP,
} from '../../functions/services/html_security_headers';
import {
  timingSafeEqualStr,
  readJsonBodyWithLimit,
  resetAuthFailureBucketsForTest,
} from '../../functions/services/security_utils';
import { invalidateSettingMemoryCache } from '../../functions/services/d1_service';

const ROOT = process.cwd();

let passed = 0;
let failed = 0;
const failures: string[] = [];

function assert(cond: boolean, label: string, detail?: any) {
  if (cond) {
    passed++;
    console.log(`  [PASS] ${label}`);
  } else {
    failed++;
    const msg = `${label}${detail !== undefined ? ` -> ${JSON.stringify(detail)}` : ''}`;
    failures.push(msg);
    console.error(`  [FAIL] ${msg}`);
  }
}

/**
 * Lightweight D1Database adapter backed by isolated in-memory node:sqlite
 * that also counts every write statement executed.
 */
function createInMemoryD1() {
  const raw = new DatabaseSync(':memory:');
  let writeCount = 0;

  raw.exec(`
    CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, executed_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE members (
      id TEXT PRIMARY KEY,
      username TEXT,
      email TEXT,
      display_name TEXT,
      role TEXT DEFAULT 'MEMBER',
      status TEXT DEFAULT 'ACTIVE',
      balance INTEGER DEFAULT 0,
      wallet_balance INTEGER DEFAULT 0,
      total_spent INTEGER DEFAULT 0,
      session_token TEXT,
      telegram_chat_id TEXT,
      telegram_username TEXT,
      telegram_linked_at TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE sepay_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id TEXT UNIQUE,
      gateway TEXT,
      account_number TEXT,
      amount_in INTEGER DEFAULT 0,
      transaction_content TEXT,
      member_id TEXT,
      order_id TEXT,
      status TEXT,
      note TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE wallet_transactions (
      id TEXT PRIMARY KEY,
      member_id TEXT,
      member_email TEXT,
      type TEXT,
      amount INTEGER,
      balance_before INTEGER,
      balance_after INTEGER,
      status TEXT,
      reference_id TEXT,
      description TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE orders (
      id TEXT PRIMARY KEY,
      member_id TEXT,
      product_id TEXT,
      total_amount INTEGER DEFAULT 0,
      payment_method TEXT,
      payment_status TEXT,
      status TEXT,
      expires_at TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_orders (
      id TEXT PRIMARY KEY,
      order_code TEXT,
      parent_order_id TEXT,
      buyer_member_id TEXT,
      seller_id TEXT,
      product_id TEXT,
      product_name TEXT,
      product_type TEXT DEFAULT 'digital',
      price_core INTEGER DEFAULT 0,
      payment_method TEXT DEFAULT 'CORE',
      payment_channel TEXT DEFAULT 'WALLET',
      status TEXT DEFAULT 'PENDING_PAYMENT',
      sepay_transaction_id TEXT,
      expires_at TEXT,
      deleted_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_parent_orders (
      id TEXT PRIMARY KEY,
      parent_order_code TEXT,
      buyer_member_id TEXT,
      total_core INTEGER DEFAULT 0,
      status TEXT DEFAULT 'PENDING_PAYMENT',
      expires_at TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE security_logs (
      id TEXT PRIMARY KEY,
      actor_name TEXT,
      actor_email TEXT,
      action TEXT,
      target_id TEXT,
      severity TEXT,
      details TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE telegram_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message_id INTEGER NOT NULL,
      chat_id TEXT NOT NULL,
      user_id TEXT,
      username TEXT,
      first_name TEXT,
      last_name TEXT,
      text TEXT,
      reply_to_message_id INTEGER,
      message_thread_id INTEGER,
      raw_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE telegram_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT,
      chat_id TEXT NOT NULL,
      game_slug TEXT NOT NULL,
      notify_types TEXT NOT NULL DEFAULT 'new_code',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE telegram_posted_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      ref_key TEXT NOT NULL,
      target TEXT NOT NULL,
      thread_id INTEGER,
      content_snippet TEXT,
      posted_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE telegram_link_tokens (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      used_at TEXT
    );
    CREATE TABLE telegram_admin_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action TEXT,
      target_type TEXT,
      target_id TEXT,
      caller_identity TEXT,
      payload_summary TEXT,
      success INTEGER,
      result_json TEXT,
      error_message TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE telegram_pending_dm (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat_id TEXT,
      message TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE giveaways (
      id TEXT PRIMARY KEY,
      title TEXT,
      game_slug TEXT,
      game_name TEXT,
      description TEXT,
      rewards TEXT,
      total_codes INTEGER DEFAULT 0,
      remaining_codes INTEGER DEFAULT 0,
      claimed_codes INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      status TEXT DEFAULT 'ACTIVE',
      codes_pool TEXT,
      claim_history TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE deleted_records_history (
      id TEXT PRIMARY KEY,
      record_type TEXT,
      record_id TEXT,
      record_slug TEXT,
      title TEXT,
      original_data TEXT,
      deleted_by TEXT,
      delete_reason TEXT,
      deleted_at TEXT DEFAULT (datetime('now')),
      restored_at TEXT,
      restored_by TEXT
    );
    CREATE TABLE mission_ai_api_keys (
      id TEXT PRIMARY KEY,
      key_name TEXT,
      api_key_hash TEXT,
      key_prefix TEXT,
      scope TEXT,
      description TEXT,
      expires_at TEXT,
      raw_key TEXT,
      is_active INTEGER DEFAULT 1,
      last_used_at TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE store_products (
      id TEXT PRIMARY KEY,
      title TEXT,
      game_slug TEXT,
      category TEXT,
      current_price INTEGER DEFAULT 0,
      stock_quantity INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE utilities (
      id TEXT PRIMARY KEY,
      title TEXT,
      stock_quantity INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE inventory_codes (
      id TEXT PRIMARY KEY,
      product_id TEXT,
      code_content TEXT,
      status TEXT DEFAULT 'AVAILABLE',
      order_id TEXT,
      sold_at TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);

  function isWriteSql(sql: string) {
    return /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP)\b/i.test(sql);
  }

  function prepare(sql: string) {
    let bound: any[] = [];
    const stmtWrapper: any = {
      bind(...args: any[]) {
        bound = args.map((v) => (v === undefined ? null : v));
        return stmtWrapper;
      },
      async first<T = any>() {
        const st = raw.prepare(sql);
        const row = st.get(...bound);
        return (row ?? null) as T | null;
      },
      async all<T = any>() {
        const st = raw.prepare(sql);
        const results = st.all(...bound);
        return { results: results as T[], success: true };
      },
      async run() {
        if (isWriteSql(sql)) writeCount++;
        const st = raw.prepare(sql);
        const info = st.run(...bound);
        return { success: true, meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) } };
      },
    };
    return stmtWrapper;
  }

  const db: any = {
    prepare,
    async batch(stmts: any[]) {
      const results = [];
      raw.exec('BEGIN');
      try {
        for (const s of stmts) {
          results.push(await s.run());
        }
        raw.exec('COMMIT');
        return results;
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
    async exec(sql: string) {
      if (isWriteSql(sql)) writeCount++;
      raw.exec(sql);
    },
  };

  return {
    db,
    raw,
    getWriteCount: () => writeCount,
    resetWriteCount: () => {
      writeCount = 0;
    },
  };
}

async function runTests() {
  console.log('\n=== PR 1 Regression Tests (A1–A4, A7, A8) ===\n');

  // ------------------------------------------------------------------
  // A1: SePay Webhook Hardening
  // ------------------------------------------------------------------
  console.log('--- A1: SePay Webhook ---');
  resetAuthFailureBucketsForTest();
  {
    const { db, raw, getWriteCount, resetWriteCount } = createInMemoryD1();

    // Seed existing SUCCESS transaction + member
    raw.exec(`
      INSERT INTO members (id, username, email, display_name, balance, wallet_balance)
      VALUES ('mem_001', 'buyer01', 'buyer01@example.com', 'Buyer 01', 10000, 10000);
      INSERT INTO sepay_transactions (transaction_id, gateway, account_number, amount_in, transaction_content, member_id, status, note)
      VALUES ('TX_EXISTING_001', 'MBBank', '0900000001', 50000, 'UM mem_001', 'mem_001', 'SUCCESS', 'Original valid deposit');
    `);
    // Mark all migrations applied so ensureSchemaUpgrades doesn't run DDL during valid test
    raw.exec(`
      INSERT INTO system_settings (key, value) VALUES
      ('wcg_admin_sepay_v4', '{"paymentPrefix":"UM","autoCreditCoreRatio":1,"isActive":false,"isConnected":false}'),
      ('wcg_marketplace_config_v1', '{"platform_wallet_enabled":true}');
    `);

    // 1. Unconfigured secret -> 503, 0 writes
    resetWriteCount();
    const resUnconf = await sepayPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/sepay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Apikey some_random_key' },
        body: JSON.stringify({ id: 'TX_EXISTING_001', transferAmount: 999999, content: 'HACK' }),
      }),
      env: { DB: db, ADMIN_SYNC_SECRET: 'should_never_be_accepted_123456' } as any,
    } as any);
    const jsonUnconf: any = await resUnconf.json();
    assert(resUnconf.status === 503 && jsonUnconf.code === 'SEPAY_WEBHOOK_NOT_CONFIGURED', 'A1.1 unconfigured returns 503', { status: resUnconf.status, jsonUnconf });
    assert(getWriteCount() === 0, 'A1.1 unconfigured performs 0 D1 writes', getWriteCount());

    // 2. Configured secret, attacker sends ADMIN_SYNC_SECRET targeting existing SUCCESS tx -> 401, 0 writes, existing row untouched
    const testWebhookKey = 'ephemeral_wh_key_0123456789abcdef';
    const envWithSecret: any = {
      DB: db,
      SEPAY_WEBHOOK_SECRET: testWebhookKey,
      ADMIN_SYNC_SECRET: 'admin_sync_secret_must_be_rejected_ok',
    };
    resetWriteCount();
    const resSyncFallback = await sepayPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/sepay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Apikey admin_sync_secret_must_be_rejected_ok' },
        body: JSON.stringify({ id: 'TX_EXISTING_001', transferAmount: 1, content: 'OVERWRITE_ATTEMPT' }),
      }),
      env: envWithSecret,
    } as any);
    assert(resSyncFallback.status === 401, 'A1.2 rejects ADMIN_SYNC_SECRET with 401', resSyncFallback.status);
    assert(getWriteCount() === 0, 'A1.2 rejected ADMIN_SYNC_SECRET performs 0 D1 writes', getWriteCount());

    // 3. Invalid key targeting existing SUCCESS tx AND new tx -> 401, 0 writes, existing row unchanged
    resetWriteCount();
    const resBadKey = await sepayPost({
      request: new Request(`https://universal-mall-shop.pages.dev/api/webhooks/sepay?api_key=${testWebhookKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Apikey: 'wrong_key_attempt' },
        body: JSON.stringify({ id: 'TX_EXISTING_001', transferAmount: 1, content: 'POISON' }),
      }),
      env: envWithSecret,
    } as any);
    assert(resBadKey.status === 401, 'A1.3 wrong header key returns 401 (even if query param matches)', resBadKey.status);
    assert(getWriteCount() === 0, 'A1.3 wrong key performs 0 D1 writes', getWriteCount());
    const existingAfter: any = raw.prepare("SELECT status, amount_in, note FROM sepay_transactions WHERE transaction_id = 'TX_EXISTING_001'").get();
    const totalTxAfter: any = raw.prepare('SELECT COUNT(*) AS cnt FROM sepay_transactions').get();
    const secLogsAfter: any = raw.prepare('SELECT COUNT(*) AS cnt FROM security_logs').get();
    assert(
      existingAfter?.status === 'SUCCESS' && existingAfter?.amount_in === 50000 && existingAfter?.note === 'Original valid deposit',
      'A1.3 invariant: existing SUCCESS transaction is 100% unmodified',
      existingAfter
    );
    assert(Number(totalTxAfter?.cnt) === 1 && Number(secLogsAfter?.cnt) === 0, 'A1.3 invariant: no new sepay_transactions or security_logs inserted', { totalTxAfter, secLogsAfter });

    // 4. Oversized body (> 64KB) with valid key -> 413
    resetWriteCount();
    const hugeBody = JSON.stringify({ id: 'TX_HUGE', pad: 'x'.repeat(70000) });
    const resHuge = await sepayPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/sepay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Apikey ${testWebhookKey}` },
        body: hugeBody,
      }),
      env: envWithSecret,
    } as any);
    assert(resHuge.status === 413, 'A1.4 oversized payload rejected with 413', resHuge.status);
    assert(getWriteCount() === 0, 'A1.4 oversized payload performs 0 D1 writes', getWriteCount());

    // 5. Valid key + valid replay of existing SUCCESS tx -> 200 DUPLICATE_IDEMPOTENT, balance unchanged
    const resReplay = await sepayPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/sepay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Apikey ${testWebhookKey}` },
        body: JSON.stringify({ id: 'TX_EXISTING_001', transferType: 'in', transferAmount: 50000, content: 'UM mem_001' }),
      }),
      env: envWithSecret,
    } as any);
    const jsonReplay: any = await resReplay.json();
    const balAfterReplay: any = raw.prepare("SELECT balance FROM members WHERE id = 'mem_001'").get();
    assert(resReplay.status === 200 && jsonReplay.status === 'DUPLICATE_IDEMPOTENT', 'A1.5 valid key replay returns DUPLICATE_IDEMPOTENT', jsonReplay);
    assert(Number(balAfterReplay?.balance) === 10000, 'A1.5 replay does not double-credit balance', balAfterReplay);

    // 5b. Valid new deposit credits wallet once; sending the exact same TX again is idempotent
    const resDeposit1 = await sepayPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/sepay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Apikey ${testWebhookKey}` },
        body: JSON.stringify({ id: 'TX_NEW_VALID_002', transferType: 'in', transferAmount: 25000, content: 'UM mem_001' }),
      }),
      env: envWithSecret,
    } as any);
    const jsonDep1: any = await resDeposit1.json();
    const balAfterDep1: any = raw.prepare("SELECT balance FROM members WHERE id = 'mem_001'").get();
    const resDeposit2 = await sepayPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/sepay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Apikey ${testWebhookKey}` },
        body: JSON.stringify({ id: 'TX_NEW_VALID_002', transferType: 'in', transferAmount: 25000, content: 'UM mem_001' }),
      }),
      env: envWithSecret,
    } as any);
    const jsonDep2: any = await resDeposit2.json();
    const balAfterDep2: any = raw.prepare("SELECT balance FROM members WHERE id = 'mem_001'").get();
    assert(resDeposit1.status === 200 && jsonDep1.success === true && Number(balAfterDep1?.balance) === 35000, 'A1.5b valid new deposit credits exact amount once (+25000 -> 35000)', { jsonDep1, balAfterDep1 });
    assert(resDeposit2.status === 200 && jsonDep2.status === 'DUPLICATE_IDEMPOTENT' && Number(balAfterDep2?.balance) === 35000, 'A1.5b duplicate resend is idempotent (balance remains 35000)', { jsonDep2, balAfterDep2 });

    // 6. Constant-time helper verification
    assert(timingSafeEqualStr('abc123', 'abc123') === true, 'A1.6 timingSafeEqualStr equal');
    assert(timingSafeEqualStr('abc123', 'abc124') === false, 'A1.6 timingSafeEqualStr mismatch');
    assert(timingSafeEqualStr('abc', 'abcd') === false, 'A1.6 timingSafeEqualStr diff length');
    assert(timingSafeEqualStr('', '') === false, 'A1.6 timingSafeEqualStr rejects empty');
  }

  // ------------------------------------------------------------------
  // A2: Telegram Webhook Fail-Closed
  // ------------------------------------------------------------------
  console.log('\n--- A2: Telegram Webhook ---');
  {
    const { db, raw, getWriteCount, resetWriteCount } = createInMemoryD1();

    // 1. Unconfigured secret -> 503, 0 writes
    resetWriteCount();
    const resUnconf = await telegramPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/telegram/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: { message_id: 101, chat: { id: 999 }, text: 'unauth msg' } }),
      }),
      env: { DB: db },
    });
    assert(resUnconf.status === 503, 'A2.1 unconfigured Telegram webhook returns 503', resUnconf.status);
    assert(getWriteCount() === 0, 'A2.1 unconfigured performs 0 D1 writes', getWriteCount());

    // 2. Configured secret, wrong header -> 403, 0 writes
    const tgEnv: any = { DB: db, TELEGRAM_WEBHOOK_SECRET: 'sample_tg_secret_token_2026_ok' };
    resetWriteCount();
    const resWrong = await telegramPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/telegram/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': 'wrong_token' },
        body: JSON.stringify({ message: { message_id: 102, chat: { id: 999 }, text: 'spoofed' } }),
      }),
      env: tgEnv,
    });
    assert(resWrong.status === 403, 'A2.2 wrong Telegram secret returns 403', resWrong.status);
    assert(getWriteCount() === 0, 'A2.2 wrong secret performs 0 D1 writes', getWriteCount());

    // 3. Valid secret + oversized payload -> 413, 0 writes
    resetWriteCount();
    const resHuge = await telegramPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/telegram/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': 'sample_tg_secret_token_2026_ok' },
        body: JSON.stringify({ message: { message_id: 103, chat: { id: 999 }, text: 'a'.repeat(70000) } }),
      }),
      env: tgEnv,
    });
    assert(resHuge.status === 413, 'A2.3 oversized Telegram payload returns 413', resHuge.status);
    assert(getWriteCount() === 0, 'A2.3 oversized payload performs 0 D1 writes', getWriteCount());

    // 4. Valid secret + valid update -> 200, persists message cleanly
    const resValid = await telegramPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/telegram/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': 'sample_tg_secret_token_2026_ok' },
        body: JSON.stringify({ message: { message_id: 104, chat: { id: 999 }, from: { id: 77, username: 'tester' }, text: 'hello' } }),
      }),
      env: tgEnv,
    });
    const savedRows: any = raw.prepare('SELECT COUNT(*) AS cnt FROM telegram_messages').get();
    assert(resValid.status === 200 && Number(savedRows?.cnt) === 1, 'A2.4 valid secret persists message cleanly (1 row)', { status: resValid.status, savedRows });
  }

  // ------------------------------------------------------------------
  // A3: Worker HTML Security Headers & /sync-bridge exception
  // ------------------------------------------------------------------
  console.log('\n--- A3: HTML Security Headers ---');
  {
    for (const [label, urlStr] of [
      ['shop_vi', 'https://universal-mall-shop.pages.dev/'],
      ['shop_en', 'https://universal-mall-shop.pages.dev/en/'],
      ['admin_vi', 'https://admin-universal-mall.pages.dev/admin'],
      ['admin_en', 'https://admin-universal-mall.pages.dev/en/admin'],
    ]) {
      const h = new Headers({ 'Content-Type': 'text/html; charset=utf-8' });
      const u = new URL(urlStr);
      const applied = applyHtmlSecurityHeaders(h, u.pathname, u);
      assert(applied === true, `A3.${label} applied to text/html`);
      assert(h.get('Content-Security-Policy') === STANDARD_HTML_CSP, `A3.${label} standard CSP set`);
      assert(
        (h.get('Content-Security-Policy') || '').includes('challenges.cloudflare.com') &&
          (h.get('Content-Security-Policy') || '').includes('accounts.google.com') &&
          (h.get('Content-Security-Policy') || '').includes("frame-ancestors 'none'"),
        `A3.${label} CSP allows Turnstile/OAuth & blocks framing`
      );
      assert(h.get('X-Frame-Options') === 'DENY', `A3.${label} X-Frame-Options=DENY`);
      assert(h.get('Strict-Transport-Security') === 'max-age=31536000', `A3.${label} hostname-scoped HSTS without includeSubDomains/preload`);
      assert(h.get('Cross-Origin-Opener-Policy') === 'same-origin-allow-popups', `A3.${label} COOP allows OAuth popups`);
      assert(h.get('Referrer-Policy') === 'strict-origin-when-cross-origin', `A3.${label} Referrer-Policy set`);
      assert(Boolean(h.get('Permissions-Policy')), `A3.${label} Permissions-Policy set`);
    }

    // /sync-bridge approved iframe exception
    const hBridge = new Headers({
      'Content-Type': 'text/html; charset=utf-8',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "frame-ancestors 'none'",
    });
    const bridgeUrl = new URL('https://universal-mall-shop.pages.dev/sync-bridge');
    applyHtmlSecurityHeaders(hBridge, bridgeUrl.pathname, bridgeUrl);
    assert(hBridge.get('X-Frame-Options') === null, 'A3.sync-bridge removes X-Frame-Options');
    assert(hBridge.get('Content-Security-Policy') === SYNC_BRIDGE_HTML_CSP, 'A3.sync-bridge sets single approved iframe CSP');
    assert(
      (hBridge.get('Content-Security-Policy') || '').includes('https://admin-universal-mall.pages.dev') &&
        !(hBridge.get('Content-Security-Policy') || '').includes("frame-ancestors 'none'"),
      'A3.sync-bridge allows official Mall iframe origins'
    );

    // Non-HTML response untouched
    const hJson = new Headers({ 'Content-Type': 'application/json' });
    const appliedJson = applyHtmlSecurityHeaders(hJson, '/api/brand', 'https://universal-mall-shop.pages.dev/api/brand');
    assert(appliedJson === false && hJson.get('Content-Security-Policy') === null, 'A3.json non-HTML untouched');
  }

  // ------------------------------------------------------------------
  // A4: Zero VITE_PASSWORD_PEPPER in client config & cryptoUtils
  // ------------------------------------------------------------------
  console.log('\n--- A4: Zero VITE_PASSWORD_PEPPER in Client ---');
  {
    const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
    const cryptoSrc = fs.readFileSync(path.join(ROOT, 'src/utils/cryptoUtils.ts'), 'utf8');
    assert(!viteCfg.includes('VITE_PASSWORD_PEPPER'), 'A4.1 vite.config.ts has zero VITE_PASSWORD_PEPPER');
    assert(!cryptoSrc.includes('VITE_PASSWORD_PEPPER') && !cryptoSrc.includes('export async function hashPassword'), 'A4.2 cryptoUtils.ts has no VITE_PASSWORD_PEPPER or client hashPassword');
    assert(
      cryptoSrc.includes('calculatePasswordStrength') && cryptoSrc.includes('generateSessionToken') && cryptoSrc.includes('isValidEmail'),
      'A4.3 cryptoUtils.ts preserves active utility helpers'
    );
  }

  // ------------------------------------------------------------------
  // A7: News Public Visibility & Cache Isolation
  // ------------------------------------------------------------------
  console.log('\n--- A7: News Visibility Gating ---');
  {
    const { db, raw } = createInMemoryD1();
    const now = Date.now();
    const pastIso = new Date(now - 3600_000).toISOString();
    const futureIso = new Date(now + 24 * 3600_000).toISOString();

    const fixtureArticles = [
      { id: 'art_pub', slug: 'art-pub', title: 'Published Article', content: 'pub', status: 'PUBLISHED', published_at: pastIso },
      { id: 'art_draft', slug: 'art-draft', title: 'Secret Draft', content: 'draft', status: 'DRAFT', created_at: pastIso },
      { id: 'art_future', slug: 'art-future', title: 'Future Scheduled', content: 'future', status: 'SCHEDULED', scheduled_publish_at: futureIso },
      { id: 'art_due', slug: 'art-due', title: 'Past Due Scheduled', content: 'due', status: 'SCHEDULED', scheduled_publish_at: pastIso },
      { id: 'art_bad_sched', slug: 'art-bad-sched', title: 'Invalid Scheduled Date', content: 'bad', status: 'SCHEDULED', scheduled_publish_at: 'not-a-date' },
      { id: 'art_deleted', slug: 'art-deleted', title: 'Deleted Article', content: 'del', status: 'PUBLISHED', published_at: pastIso },
    ];
    raw.prepare("INSERT OR REPLACE INTO system_settings (key, value) VALUES ('wcg_news_articles_v1', ?)").run(JSON.stringify(fixtureArticles));
    raw.prepare("INSERT OR REPLACE INTO system_settings (key, value) VALUES ('wcg_deleted_news_articles_v1', ?)").run(JSON.stringify(['art_deleted']));
    invalidateSettingMemoryCache('wcg_news_articles_v1');
    invalidateSettingMemoryCache('wcg_deleted_news_articles_v1');

    const adminKey = 'sample_admin_api_key_for_test_123456';
    const newsEnv: any = { DB: db, ADMIN_API_KEY: adminKey, SYNC_SECRET: adminKey };

    // 1. Public GET /api/news?status=ALL & ?status=DRAFT -> ONLY art_pub + art_due (total = 2)
    const pubAllRes = await newsListGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/news?status=ALL&nocache=1'),
      env: newsEnv,
    } as any);
    const pubAllJson: any = await pubAllRes.json();
    const pubIds = (pubAllJson.articles || []).map((a: any) => a.id).sort();
    assert(pubAllJson.total === 2 && JSON.stringify(pubIds) === JSON.stringify(['art_due', 'art_pub']), 'A7.1 public /api/news?status=ALL returns only PUBLISHED + due SCHEDULED', { total: pubAllJson.total, pubIds });

    const pubDraftRes = await newsListGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/news?status=DRAFT&nocache=1'),
      env: newsEnv,
    } as any);
    const pubDraftJson: any = await pubDraftRes.json();
    assert(pubDraftJson.total === 2 && !(pubDraftJson.articles || []).some((a: any) => a.id === 'art_draft'), 'A7.2 public /api/news?status=DRAFT never exposes drafts', pubDraftJson.articles?.map((a: any) => a.id));

    // 2. Public GET /api/news/:id for draft & future scheduled -> 404
    const detDraftRes = await newsDetailGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/news/art-draft'),
      params: { id: 'art-draft' },
      env: newsEnv,
    } as any);
    const detFutureRes = await newsDetailGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/news/art-future'),
      params: { id: 'art-future' },
      env: newsEnv,
    } as any);
    const detDueRes = await newsDetailGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/news/art-due'),
      params: { id: 'art-due' },
      env: newsEnv,
    } as any);
    assert(detDraftRes.status === 404 && detFutureRes.status === 404, 'A7.3 public /api/news/:id hides draft & future scheduled with 404', { draft: detDraftRes.status, future: detFutureRes.status });
    assert(detDueRes.status === 200, 'A7.3 public /api/news/:id allows due scheduled article', detDueRes.status);

    // 3. Admin GET /api/news?status=ALL sees draft + future + published, with private no-store header
    const admAllRes = await newsListGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/news?status=ALL', {
        headers: { 'X-API-Key': adminKey },
      }),
      env: newsEnv,
    } as any);
    const admAllJson: any = await admAllRes.json();
    assert(admAllJson.total === 5, 'A7.4 admin /api/news?status=ALL sees all 5 non-deleted articles', admAllJson.total);
    assert((admAllRes.headers.get('Cache-Control') || '').includes('private') && (admAllRes.headers.get('Cache-Control') || '').includes('no-store'), 'A7.4 admin response sets private no-store cache header', admAllRes.headers.get('Cache-Control'));

    // 4. Public /api/sync?key=wcg_news_articles_v1 and /api/sync-lite enforce the exact same rule
    const syncNewsPubRes = await syncGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/sync?key=wcg_news_articles_v1&fresh=1'),
      env: newsEnv,
    } as any);
    const syncNewsPubJson: any = await syncNewsPubRes.json();
    const syncPubIds = (syncNewsPubJson.data || []).map((a: any) => a.id).sort();
    assert(JSON.stringify(syncPubIds) === JSON.stringify(['art_due', 'art_pub']), 'A7.5 public /api/sync?key=wcg_news_articles_v1 excludes draft & future scheduled', syncPubIds);

    const syncLiteRes = await syncLiteGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/sync-lite?fresh=1'),
      env: newsEnv,
    } as any);
    const syncLiteJson: any = await syncLiteRes.json();
    const liteIds = (syncLiteJson.newsArticles || []).map((a: any) => a.id).sort();
    assert(JSON.stringify(liteIds) === JSON.stringify(['art_due', 'art_pub']), 'A7.6 public /api/sync-lite excludes draft & future scheduled', liteIds);
  }

  // ------------------------------------------------------------------
  // A8: Giveaway Public Allowlist Projection (D1, Empty/Error, Fallback)
  // ------------------------------------------------------------------
  console.log('\n--- A8: Giveaway Public Projection ---');
  {
    // 1. Static src/data/giveaways.json has zero codes_pool or claim_history
    const staticGw = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/giveaways.json'), 'utf8'));
    const hasStaticLeak = staticGw.some((g: any) => g.codes_pool !== undefined || g.claim_history !== undefined);
    assert(!hasStaticLeak && staticGw.length > 0, 'A8.1 src/data/giveaways.json contains zero codes_pool/claim_history', { count: staticGw.length, hasStaticLeak });

    const { db, raw } = createInMemoryD1();
    const adminKey = 'sample_sync_secret_key_for_test_123456';
    const gwEnv: any = { DB: db, SYNC_SECRET: adminKey, ADMIN_API_KEY: adminKey };

    const fixtureGws = [
      {
        id: 'gw_test_active',
        title: 'Test Active Campaign',
        game_slug: 'test-game',
        game_name: 'Test Game',
        is_active: true,
        status: 'ACTIVE',
        remaining_codes: 2,
        claimed_codes: 1,
        total_codes: 3,
        codes_pool: ['FAKE_TEST_CODE_001', 'FAKE_TEST_CODE_002'],
        claim_history: [{ user: 'u1', code: 'FAKE_TEST_CODE_000' }],
      },
      {
        id: 'gw_test_paused',
        title: 'Test Paused Campaign',
        game_slug: 'test-game-2',
        game_name: 'Test Game 2',
        is_active: false,
        status: 'PAUSED',
        remaining_codes: 5,
        claimed_codes: 0,
        total_codes: 5,
        codes_pool: ['FAKE_PAUSED_CODE_001', 'FAKE_PAUSED_CODE_002'],
        claim_history: [{ user: 'u2', code: 'FAKE_PAUSED_OLD' }],
      },
    ];
    raw.prepare("INSERT OR REPLACE INTO system_settings (key, value) VALUES ('wcg_admin_giveaways_v4', ?)").run(JSON.stringify(fixtureGws));
    raw.prepare(`
      INSERT INTO giveaways (id, title, game_slug, game_name, total_codes, remaining_codes, claimed_codes, is_active, status, codes_pool, claim_history)
      VALUES ('gw_test_active', 'Test Active Campaign', 'test-game', 'Test Game', 3, 2, 1, 1, 'ACTIVE', ?, ?),
             ('gw_test_paused', 'Test Paused Campaign', 'test-game-2', 'Test Game 2', 5, 5, 0, 0, 'PAUSED', ?, ?)
    `).run(
      JSON.stringify(['FAKE_TEST_CODE_001', 'FAKE_TEST_CODE_002']),
      JSON.stringify([{ user: 'u1', code: 'FAKE_TEST_CODE_000' }]),
      JSON.stringify(['FAKE_PAUSED_CODE_001', 'FAKE_PAUSED_CODE_002']),
      JSON.stringify([{ user: 'u2', code: 'FAKE_PAUSED_OLD' }])
    );
    invalidateSettingMemoryCache('wcg_admin_giveaways_v4');

    // 2. Public GET /api/sync?key=wcg_admin_giveaways_v4
    const pubGwRes = await syncGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/sync?key=wcg_admin_giveaways_v4&fresh=1'),
      env: gwEnv,
    } as any);
    const pubGwText = await pubGwRes.text();
    const pubGwJson = JSON.parse(pubGwText);
    const activePub = (pubGwJson.data || []).find((g: any) => g.id === 'gw_test_active');
    const pausedPub = (pubGwJson.data || []).find((g: any) => g.id === 'gw_test_paused');
    assert(!pubGwText.includes('FAKE_TEST_CODE_') && !pubGwText.includes('FAKE_PAUSED_'), 'A8.2 public /api/sync giveaways leaks zero fake codes');
    assert(activePub && !('codes_pool' in activePub) && !('claim_history' in activePub) && activePub.remaining_codes === 2, 'A8.2 public active campaign strips private fields and keeps remaining_codes=2', activePub);
    assert(pausedPub && pausedPub.remaining_codes === 0, 'A8.2 public paused campaign masks remaining_codes=0', pausedPub);

    // 3. Public GET /api/sync?key=wcg_admin_giveaways_v4 when DB is unavailable (fallback path!)
    const fbGwRes = await syncGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/sync?key=wcg_admin_giveaways_v4&fresh=1'),
      env: { DB: undefined } as any,
    } as any);
    const fbGwJson: any = await fbGwRes.json();
    const fbHasPrivate = (fbGwJson.data || []).some((g: any) => 'codes_pool' in g || 'claim_history' in g);
    assert(Array.isArray(fbGwJson.data) && fbGwJson.data.length > 0 && !fbHasPrivate, 'A8.3 fallback path projects strictly through public allowlist (0 codes_pool/claim_history)', { len: fbGwJson.data?.length, fbHasPrivate });

    // 4. Admin GET /api/sync?key=wcg_admin_giveaways_v4 retains codes_pool & real paused stock
    const admGwRes = await syncGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/sync?key=wcg_admin_giveaways_v4&fresh=1', {
        headers: { 'X-Sync-Key': adminKey },
      }),
      env: gwEnv,
    } as any);
    const admGwJson: any = await admGwRes.json();
    const activeAdm = (admGwJson.data || []).find((g: any) => g.id === 'gw_test_active');
    assert(activeAdm && Array.isArray(activeAdm.codes_pool) && activeAdm.codes_pool.length === 2, 'A8.4 authorized admin still receives codes_pool', activeAdm?.codes_pool);

    // 5. Public /api/sync-lite also strips private fields
    const liteGwRes = await syncLiteGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/sync-lite?fresh=1'),
      env: gwEnv,
    } as any);
    const liteGwText = await liteGwRes.text();
    assert(!liteGwText.includes('FAKE_TEST_CODE_') && !liteGwText.includes('codes_pool') && !liteGwText.includes('claim_history'), 'A8.5 /api/sync-lite exposes zero codes_pool/claim_history');
  }

  // Extra check: readJsonBodyWithLimit handles Content-Length & stream ceilings
  {
    const reqBig = new Request('https://example.test/x', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: 'z'.repeat(1024) }),
    });
    const r = await readJsonBodyWithLimit(reqBig, 512);
    assert(!r.ok && r.status === 413, 'Helper readJsonBodyWithLimit enforces byte ceiling');
  }

  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    console.error('FAILURES:\n' + failures.map((f) => '  - ' + f).join('\n'));
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
