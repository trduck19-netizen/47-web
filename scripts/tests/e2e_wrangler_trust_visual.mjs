/**
 * Wrangler Pages Dev E2E + Proactive D1 Migration Suite — Two-Way Trust & Reputation System
 *
 * Run completely with a single command: `npm run test:e2e-wrangler-trust`
 * - Auto-verify & apply Migration 0063 via scripts/verify-and-apply-d1-migrations.mjs --local
 * - Verify the full end-to-end flow on real Worker + D1:
 *   1. Block -> Unblock -> Block loop deducts -3 only once per 30 days
 *   2. Clicking Admin SePay Lock twice deducts -15 only once (already_locked = true)
 *   3. Admin Config updates trust_min_order_core & trust_daily_billing_min_vnd
 *   4. AdminTrustDrawer endpoint + [-50, 50] bounds + public VI/EN SSR
 * - Write verification log to docs/trust_visual_check.log (auto-cleans temporary D1 in finally).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const PORT = 8794;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const ROOT_DIR = process.cwd();
const LOG_PATH = process.env.TRUST_E2E_LOG_PATH
  ? path.resolve(process.env.TRUST_E2E_LOG_PATH)
  : path.join(ROOT_DIR, 'docs', 'trust_visual_check.log');

const logLines = [];
function record(line) {
  console.log(line);
  logLines.push(line);
}

function assert(cond, label, detail) {
  if (!cond) {
    throw new Error(`ASSERTION_FAILED [${label}]: ${JSON.stringify(detail)}`);
  }
  record(`PASS | ${label}`);
}

function runLocalD1Sql(persistDir, sqlFilePath) {
  const res = spawnSync(
    process.platform === 'win32' ? 'cmd' : 'npx',
    process.platform === 'win32'
      ? ['/c', 'npx', '-y', 'wrangler', 'd1', 'execute', '47webdanganh', '--local', '-y', `--persist-to=${persistDir}`, `--file=${sqlFilePath}`]
      : ['-y', 'wrangler', 'd1', 'execute', '47webdanganh', '--local', '-y', `--persist-to=${persistDir}`, `--file=${sqlFilePath}`],
    { cwd: ROOT_DIR, encoding: 'utf8', timeout: 30000 }
  );
  if (res.status !== 0) {
    throw new Error(`wrangler d1 execute --local failed: ${res.stderr || res.stdout}`);
  }
}

function killProcessTree(child) {
  if (!child || !child.pid) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      process.kill(-child.pid, 'SIGTERM');
    }
  } catch {}
}

async function waitForServer(url, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/api/brand`, { signal: AbortSignal.timeout(2500) });
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Wrangler server did not become ready at ${url} within ${timeoutMs}ms`);
}

async function main() {
  const workerBundle = path.join(ROOT_DIR, 'dist', '_worker.js');
  if (!fs.existsSync(workerBundle)) {
    throw new Error('Missing dist/_worker.js. Run `npm run build` before `npm run test:e2e-wrangler-trust`.');
  }

  const persistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wcg-e2e-trust-'));
  const initSqlPath = path.join(persistDir, 'init_trust.sql');
  const setupSqlPath = path.join(persistDir, 'setup_trust.sql');
  record(`[E2E-WRANGLER-TRUST] Started UTC=${new Date().toISOString()} Base=${BASE_URL}`);

  // Pre-seed base members/sellers tables WITHOUT trust columns to prove proactive migration works cleanly
  fs.writeFileSync(
    initSqlPath,
    `CREATE TABLE IF NOT EXISTS system_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  full_name TEXT DEFAULT '',
  email TEXT UNIQUE NOT NULL,
  phone TEXT DEFAULT '',
  role TEXT NOT NULL DEFAULT 'MEMBER',
  balance INTEGER NOT NULL DEFAULT 0,
  total_spent INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  salt TEXT DEFAULT '',
  password_hash TEXT DEFAULT '',
  avatar_url TEXT DEFAULT '',
  session_token TEXT DEFAULT NULL,
  registered_ip TEXT DEFAULT '',
  last_login TEXT DEFAULT NULL,
  admin_scopes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS ip_rate_limits (
  ip_address TEXT NOT NULL,
  action_type TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 1,
  locked_until INTEGER DEFAULT 0,
  last_attempt INTEGER NOT NULL,
  PRIMARY KEY (ip_address, action_type)
);
CREATE TABLE IF NOT EXISTS security_logs (
  id TEXT PRIMARY KEY,
  actor_name TEXT,
  actor_email TEXT,
  action TEXT NOT NULL,
  target_id TEXT,
  target_user TEXT,
  ip_address TEXT,
  severity TEXT NOT NULL DEFAULT 'INFO',
  details TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`,
    'utf8'
  );
  runLocalD1Sql(persistDir, initSqlPath);
  record('PASS | initialized_isolated_local_d1_pre_0063');

  // Run proactive migration verifier script BEFORE starting server (simulates deploy-time migration)
  const migRes = spawnSync(
    'node',
    ['scripts/verify-and-apply-d1-migrations.mjs', '--local', `--persist-to=${persistDir}`],
    { cwd: ROOT_DIR, encoding: 'utf8', timeout: 60000 }
  );
  if (migRes.status !== 0) {
    throw new Error(`Proactive migration verifier failed: ${migRes.stderr || migRes.stdout}`);
  }
  record('PASS | proactive_d1_migration_0063_applied_and_verified');

  const wranglerArgs = [
    '-y',
    'wrangler',
    'pages',
    'dev',
    'dist',
    '--port',
    String(PORT),
    '--ip',
    '127.0.0.1',
    '--local',
    `--persist-to=${persistDir}`,
    '--binding',
    'JWT_SECRET=e2e_wrangler_trust_jwt_secret_32_chars',
    '--binding',
    'PASSWORD_PEPPER=e2e_wrangler_trust_pepper_32_chars',
    '--binding',
    'ADMIN_API_KEY=e2e_wrangler_trust_admin_master_32c',
  ];

  const child =
    process.platform === 'win32'
      ? spawn('cmd', ['/c', 'npx', ...wranglerArgs], { cwd: ROOT_DIR, stdio: ['ignore', 'pipe', 'pipe'] })
      : spawn('npx', wranglerArgs, { cwd: ROOT_DIR, stdio: ['ignore', 'pipe', 'pipe'], detached: true });

  try {
    await waitForServer(BASE_URL, 45000);
    record('PASS | wrangler_pages_dev_ready');

    const pass = 'TrustVisual123!@#';
    const ts = Date.now();
    const buyerEmail = `trust_e2e_buyer_${ts}@example.com`;
    const sellerEmail = `trust_e2e_seller_${ts}@example.com`;
    const adminEmail = `trust_e2e_admin_${ts}@example.com`;

    const regBuyer = await (
      await fetch(`${BASE_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: `te2eb_${ts % 100000}`, displayName: 'Trust E2E Buyer', email: buyerEmail, password: pass }),
      })
    ).json();
    const regSeller = await (
      await fetch(`${BASE_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: `te2es_${ts % 100000}`, displayName: 'Trust E2E Seller', email: sellerEmail, password: pass }),
      })
    ).json();
    // Reset IP counter in local test DB before registering 3rd account (Admin)
    fs.writeFileSync(setupSqlPath, `UPDATE members SET registered_ip = '10.0.0.1';`, 'utf8');
    runLocalD1Sql(persistDir, setupSqlPath);
    const regAdmin = await (
      await fetch(`${BASE_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: `te2ea_${ts % 100000}`, displayName: 'Trust E2E Admin', email: adminEmail, password: pass }),
      })
    ).json();

    assert(regBuyer.token && regSeller.token && regAdmin.token, 'register_3_test_accounts', {
      b: Boolean(regBuyer.token),
      s: Boolean(regSeller.token),
      a: Boolean(regAdmin.token),
    });

    const shopSlug = `trust-e2e-shop-${ts % 100000}`;
    const createShopRes = await fetch(`${BASE_URL}/api/seller`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regSeller.token}` },
      body: JSON.stringify({ name: 'Trust E2E Shop', slug: shopSlug, contact_phone: '0900000001' }),
    });
    const createShopJson = await createShopRes.json();
    const shopId = createShopJson.seller_id;
    assert(createShopRes.status === 201 && shopId, 'seller_created_at_75', createShopJson);

    // Promote admin & activate shop + seed seller_sepay_configs row
    fs.writeFileSync(
      setupSqlPath,
      `UPDATE members SET role = 'SUPER_ADMIN' WHERE email = '${adminEmail}';
UPDATE sellers SET status = 'ACTIVE' WHERE id = '${shopId}';
INSERT OR IGNORE INTO seller_sepay_configs (seller_id, is_enabled, admin_locked, bank_name, account_number, account_holder, webhook_key_hash, created_at, updated_at)
VALUES ('${shopId}', 1, 0, 'MB', '0900000001', 'TRUST SHOP', 'hash_local_test', datetime('now'), datetime('now'));`,
      'utf8'
    );
    runLocalD1Sql(persistDir, setupSqlPath);

    // 1. SSR checks VI & EN
    const viStoreRes = await fetch(`${BASE_URL}/gian-hang/${shopSlug}`);
    const enStoreRes = await fetch(`${BASE_URL}/en/gian-hang/${shopSlug}`);
    assert(viStoreRes.status === 200 && enStoreRes.status === 200, 'ssr_storefront_vi_en_200', {
      vi: viStoreRes.status,
      en: enStoreRes.status,
    });

    // 2. Chat block -> unblock -> block loop (only -3 once!)
    const convRes = await (
      await fetch(`${BASE_URL}/api/messages/conversations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regBuyer.token}` },
        body: JSON.stringify({ mode: 'SELLER', seller_slug: shopSlug }),
      })
    ).json();
    const convId = convRes.conversation?.id;
    assert(Boolean(convId), 'chat_conv_opened', convRes);

    // 2a. BL-33 cold-room skip: 0-message room block does NOT penalize buyer trust score
    await fetch(`${BASE_URL}/api/seller/messages/conversations/${convId}/block`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regSeller.token}` },
      body: JSON.stringify({ reason: 'Cold room block check' }),
    });
    const meAfterColdBlock = await (await fetch(`${BASE_URL}/api/auth/me`, { headers: { Authorization: `Bearer ${regBuyer.token}` } })).json();
    assert(meAfterColdBlock?.user?.trust_score === 70, 'cold_room_block_skips_penalty_70', meAfterColdBlock?.user);
    await fetch(`${BASE_URL}/api/seller/messages/conversations/${convId}/unblock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regSeller.token}` },
      body: JSON.stringify({ reason: 'Unblock before active buyer message' }),
    });

    // 2b. Buyer sends 1 real message so seller block triggers -3 penalty (70 -> 67)
    const buyerSendRes = await fetch(`${BASE_URL}/api/messages/conversations/${convId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regBuyer.token}` },
      body: JSON.stringify({ body: 'Chao shop, cho minh hoi ve don hang!', client_msg_id: 'trust_e2e_msg_1' }),
    });
    assert(buyerSendRes.status === 201, 'buyer_sends_message_before_block', buyerSendRes.status);

    await fetch(`${BASE_URL}/api/seller/messages/conversations/${convId}/block`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regSeller.token}` },
      body: JSON.stringify({ reason: 'Loop test block #1' }),
    });
    const meAfter1 = await (await fetch(`${BASE_URL}/api/auth/me`, { headers: { Authorization: `Bearer ${regBuyer.token}` } })).json();
    assert(meAfter1?.user?.trust_score === 67 && meAfter1?.user?.trust_tier === 'STANDARD', 'first_block_drops_70_to_67_standard', meAfter1?.user);

    await fetch(`${BASE_URL}/api/seller/messages/conversations/${convId}/unblock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regSeller.token}` },
      body: JSON.stringify({ reason: 'Loop test unblock' }),
    });
    await fetch(`${BASE_URL}/api/seller/messages/conversations/${convId}/block`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regSeller.token}` },
      body: JSON.stringify({ reason: 'Loop test block #2' }),
    });
    const meAfter2 = await (await fetch(`${BASE_URL}/api/auth/me`, { headers: { Authorization: `Bearer ${regBuyer.token}` } })).json();
    assert(meAfter2?.user?.trust_score === 67, 'reblock_loop_preserves_67_no_double_penalty', meAfter2?.user);

    // 3. SePay Admin lock 2x consecutively -> only -15 once!
    const lock1 = await (
      await fetch(`${BASE_URL}/api/admin/seller-sepay/${shopId}/lock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAdmin.token}` },
        body: JSON.stringify({ locked: true, reason: 'First emergency lock' }),
      })
    ).json();
    const lock2 = await (
      await fetch(`${BASE_URL}/api/admin/seller-sepay/${shopId}/lock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAdmin.token}` },
        body: JSON.stringify({ locked: true, reason: 'Second click lock' }),
      })
    ).json();
    const storeAfterLocks = await (await fetch(`${BASE_URL}/api/stores/${shopSlug}`)).json();
    assert(lock1.success && lock2.already_locked === true && lock2.trust_penalty_skipped === true, 'sepay_lock_idempotent_flags', { lock1, lock2 });
    assert(storeAfterLocks?.store?.reputation_score === 60 && storeAfterLocks?.store?.reputation_tier === 'STANDARD', 'sepay_lock_2x_penalizes_once_75_to_60', storeAfterLocks?.store);

    // 4. Unified delta [-50, 50] & Admin Config thresholds
    const adjOver = await fetch(`${BASE_URL}/api/admin/trust/adjust`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAdmin.token}` },
      body: JSON.stringify({ entity_type: 'SELLER', entity_id: shopId, delta: 60, reason: 'Over range test' }),
    });
    assert(adjOver.status === 400, 'admin_trust_adjust_rejects_delta_60', adjOver.status);

    const cfgUpdate = await fetch(`${BASE_URL}/api/admin/seller-config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAdmin.token}` },
      body: JSON.stringify({ trust_min_order_core: 15000, trust_daily_billing_min_vnd: 5000 }),
    });
    const cfgUpdateJson = await cfgUpdate.json();
    assert(
      cfgUpdate.status === 200 &&
        cfgUpdateJson?.config?.trust_min_order_core === 15000 &&
        cfgUpdateJson?.config?.trust_daily_billing_min_vnd === 5000,
      'admin_config_saves_custom_trust_thresholds',
      cfgUpdateJson?.config
    );

    // 5. Global Holiday Themes: Default OFF -> Seller Opt-In -> Admin Toggle/Schedule Gate
    const storeDefault = await (await fetch(`${BASE_URL}/api/stores/${shopSlug}`)).json();
    assert(
      storeDefault?.store?.holiday_opt_in === false &&
        storeDefault?.store?.effective_banner_preset === 'aurora_indigo',
      'holiday_theme_defaults_off_until_seller_opts_in',
      storeDefault?.store
    );

    const optInPut = await fetch(`${BASE_URL}/api/seller`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regSeller.token}` },
      body: JSON.stringify({
        banner_preset: 'shopee_flame',
        holiday_opt_in: true,
        holiday_preset: 'lunar_tet',
        holiday_fx_enabled: true,
      }),
    });
    const optInJson = await optInPut.json();
    const storeOptedIn = await (await fetch(`${BASE_URL}/api/stores/${shopSlug}`)).json();
    assert(
      optInPut.status === 200 &&
        optInJson?.seller?.effective_banner_preset === 'lunar_tet' &&
        storeOptedIn?.store?.effective_banner_preset === 'lunar_tet' &&
        storeOptedIn?.store?.holiday_active === true,
      'holiday_theme_activates_after_seller_opt_in',
      { seller: optInJson?.seller, store: storeOptedIn?.store }
    );

    // Admin disables all holiday themes globally -> store cleanly falls back to Seller's brand theme (shopee_flame), preserving holiday preference
    const adminTurnOff = await fetch(`${BASE_URL}/api/admin/seller-config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAdmin.token}` },
      body: JSON.stringify({ holiday_themes_enabled: false, holiday_schedule_mode: 'off' }),
    });
    const storeAdminOff = await (await fetch(`${BASE_URL}/api/stores/${shopSlug}`)).json();
    assert(
      adminTurnOff.status === 200 &&
        storeAdminOff?.store?.effective_banner_preset === 'shopee_flame' &&
        storeAdminOff?.store?.holiday_active === false &&
        storeAdminOff?.store?.holiday_opt_in === true,
      'admin_global_off_hides_holiday_preserving_seller_brand_and_opt_in',
      storeAdminOff?.store
    );

    // Admin schedules active window including now -> holiday theme automatically turns back ON
    const fromIso = new Date(Date.now() - 3600 * 1000).toISOString();
    const untilIso = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    const adminScheduleOn = await fetch(`${BASE_URL}/api/admin/seller-config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAdmin.token}` },
      body: JSON.stringify({
        holiday_themes_enabled: true,
        holiday_schedule_mode: 'scheduled',
        holiday_active_from: fromIso,
        holiday_active_until: untilIso,
      }),
    });
    const storeScheduledOn = await (await fetch(`${BASE_URL}/api/stores/${shopSlug}`)).json();
    assert(
      adminScheduleOn.status === 200 &&
        storeScheduledOn?.store?.effective_banner_preset === 'lunar_tet' &&
        storeScheduledOn?.store?.holiday_active === true,
      'admin_scheduled_window_re_enables_seller_holiday_automatically',
      storeScheduledOn?.store
    );

    record('SUMMARY: ALL E2E WRANGLER TRUST & MIGRATION CHECKS PASSED');
  } finally {
    killProcessTree(child);
    try {
      fs.rmSync(persistDir, { recursive: true, force: true });
    } catch {}
    fs.mkdirSync(path.dirname(LOG_PATH), { recursive: true });
    fs.writeFileSync(LOG_PATH, `${logLines.join('\n')}\n`, 'utf8');
  }
}

main().catch((err) => {
  record(`FATAL | ${err?.message || err}`);
  fs.mkdirSync(path.dirname(LOG_PATH), { recursive: true });
  fs.writeFileSync(LOG_PATH, `${logLines.join('\n')}\n`, 'utf8');
  console.error(err);
  process.exit(1);
});
