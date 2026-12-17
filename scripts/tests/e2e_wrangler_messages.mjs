/**
 * Wrangler Pages Dev E2E Suite — Dynamic Messaging Platform (/messages, Seller & Admin)
 *
 * Run completely with a single command: `npm run test:e2e-wrangler-messages`
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const PORT = 8791;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const ROOT_DIR = process.cwd();

function assert(cond, label, detail) {
  if (!cond) {
    throw new Error(`ASSERTION_FAILED [${label}]: ${JSON.stringify(detail)}`);
  }
  console.log(`PASS | ${label}`);
}

function runLocalD1Sql(persistDir, sqlFilePath) {
  const res = spawnSync(
    process.platform === 'win32' ? 'cmd' : 'npx',
    process.platform === 'win32'
      ? ['/c', 'npx', '-y', 'wrangler', 'd1', 'execute', '47webdanganh', '--local', '-y', `--persist-to=${persistDir}`, `--file=${sqlFilePath}`]
      : ['-y', 'wrangler', 'd1', 'execute', '47webdanganh', '--local', '-y', `--persist-to=${persistDir}`, `--file=${sqlFilePath}`],
    { cwd: ROOT_DIR, encoding: 'utf8', timeout: 25000 }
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

async function waitForServer(url, timeoutMs = 40000) {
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
    throw new Error('Missing dist/_worker.js. Run `npm run build` before `npm run test:e2e-wrangler-messages`.');
  }

  const persistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wcg-e2e-messages-'));
  const initSqlPath = path.join(persistDir, 'init_e2e_msg.sql');
  const approveSqlPath = path.join(persistDir, 'approve_msg_accounts.sql');
  console.log(`[E2E-WRANGLER-MESSAGES] Started at ${new Date().toISOString()} | Base: ${BASE_URL}`);

  fs.writeFileSync(
    initSqlPath,
    `CREATE TABLE IF NOT EXISTS system_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, executed_at TEXT DEFAULT (datetime('now')));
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
  console.log('PASS | initialized_isolated_local_sqlite_d1');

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
    'JWT_SECRET=e2e_wrangler_msg_jwt_secret_key_32_chars_min',
    '--binding',
    'PASSWORD_PEPPER=e2e_wrangler_msg_pepper_32_chars_min',
    '--binding',
    'ADMIN_API_KEY=e2e_wrangler_admin_msg_master_key_32c',
  ];

  const child =
    process.platform === 'win32'
      ? spawn('cmd', ['/c', 'npx', ...wranglerArgs], { cwd: ROOT_DIR, stdio: ['ignore', 'pipe', 'pipe'] })
      : spawn('npx', wranglerArgs, { cwd: ROOT_DIR, stdio: ['ignore', 'pipe', 'pipe'], detached: true });

  const serverLogs = [];
  child.stdout?.on('data', (chunk) => serverLogs.push(chunk.toString()));
  child.stderr?.on('data', (chunk) => serverLogs.push(chunk.toString()));

  try {
    await waitForServer(BASE_URL, 45000);
    console.log('PASS | wrangler_pages_dev_ready');

    // 1. SSR checks for /vi/messages, /messages (EN default) and /en/messages
    const ssrVi = await fetch(`${BASE_URL}/vi/messages`);
    const ssrRootEn = await fetch(`${BASE_URL}/messages`);
    const ssrEn = await fetch(`${BASE_URL}/en/messages`);
    const ssrViHtml = await ssrVi.text();
    const ssrRootEnHtml = await ssrRootEn.text();
    const ssrEnHtml = await ssrEn.text();
    assert(
      ssrVi.status === 200 && ssrRootEn.status === 200 && ssrEn.status === 200,
      'ssr_messages_vi_en_200',
      { vi: ssrVi.status, rootEn: ssrRootEn.status, en: ssrEn.status }
    );
    assert(
      ssrViHtml.includes('Messages') && ssrViHtml.includes('lang="vi"') && ssrRootEnHtml.includes('Messages') && ssrEnHtml.includes('Messages'),
      'ssr_messages_localized_titles',
      {
        hasViLang: ssrViHtml.includes('lang="vi"'),
        hasViTitle: ssrViHtml.includes('Messages'),
        hasRootEn: ssrRootEnHtml.includes('Messages'),
        hasEn: ssrEnHtml.includes('Messages'),
      }
    );

    // 2. Register Buyer & Seller Owner accounts
    const buyerEmail = `e2e_msg_buyer_${Date.now()}@example.com`;
    const sellerEmail = `e2e_msg_seller_${Date.now()}@example.com`;
    const pass = 'TestPass123!@#';

    const regBuyer = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: `msgbuyer${Date.now() % 100000}`, displayName: 'E2E Buyer', email: buyerEmail, password: pass }),
    });
    const regBuyerJson = await regBuyer.json();
    assert((regBuyer.status === 200 || regBuyer.status === 201) && regBuyerJson.token, 'register_e2e_buyer', regBuyerJson);

    const regSeller = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: `msgseller${Date.now() % 100000}`, displayName: 'E2E Seller', email: sellerEmail, password: pass }),
    });
    const regSellerJson = await regSeller.json();
    assert((regSeller.status === 200 || regSeller.status === 201) && regSellerJson.token, 'register_e2e_seller', regSellerJson);

    const buyerToken = regBuyerJson.token;
    const sellerToken = regSellerJson.token;
    const tsShop = Date.now();
    const shopSlug = `e2e-msg-shop-${tsShop}`;

    const createShopRes = await fetch(`${BASE_URL}/api/seller`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
      body: JSON.stringify({
        name: 'E2E Messaging Store',
        slug: shopSlug,
        contact_phone: '0900000003',
      }),
    });
    const createShopJson = await createShopRes.json();
    const shopId = createShopJson.seller_id;
    assert(createShopRes.status === 201 && Boolean(shopId), 'post_api_seller_201', createShopJson);

    // Trigger schema upgrade via /api/messages/unread-summary then approve shop in local SQLite
    const coldUnreadRes = await fetch(`${BASE_URL}/api/messages/unread-summary`, {
      headers: { Authorization: `Bearer ${buyerToken}` },
    });
    assert(coldUnreadRes.status === 200, 'cold_db_unread_summary_200', await coldUnreadRes.clone().json());

    fs.writeFileSync(
      approveSqlPath,
      `UPDATE sellers SET status = 'ACTIVE' WHERE id = '${shopId}';`,
      'utf8'
    );
    runLocalD1Sql(persistDir, approveSqlPath);

    // 3. Buyer opens conversation with Shop
    const openShopConv = await fetch(`${BASE_URL}/api/messages/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
      body: JSON.stringify({ mode: 'SELLER', seller_slug: shopSlug }),
    });
    const openShopJson = await openShopConv.json();
    assert(openShopConv.status === 201 && openShopJson.conversation?.id, 'buyer_opens_shop_conversation', openShopJson);
    const convId = openShopJson.conversation.id;

    // 4. Buyer sends message
    const buyerSend = await fetch(`${BASE_URL}/api/messages/conversations/${convId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
      body: JSON.stringify({ body: 'Hello shop, I would like to ask about this package!', client_msg_id: 'e2e_c1' }),
    });
    const buyerSendJson = await buyerSend.json();
    assert(buyerSend.status === 201 && buyerSendJson.message?.id > 0, 'buyer_sends_message', buyerSendJson);
    const firstMsgId = buyerSendJson.message.id;

    // 5. Seller fetches inbox & replies
    const sellerInbox = await fetch(`${BASE_URL}/api/seller/messages/conversations`, {
      headers: { Authorization: `Bearer ${sellerToken}` },
    });
    const sellerInboxJson = await sellerInbox.json();
    assert(
      sellerInbox.status === 200 && sellerInboxJson.total_unread === 1 && sellerInboxJson.conversations.some((c) => c.id === convId),
      'seller_receives_unread_conversation',
      sellerInboxJson
    );

    const sellerReply = await fetch(`${BASE_URL}/api/seller/messages/conversations/${convId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
      body: JSON.stringify({ body: 'Hello, we have stock ready for instant 0s delivery!', client_msg_id: 'e2e_s1' }),
    });
    const sellerReplyJson = await sellerReply.json();
    assert(sellerReply.status === 201 && sellerReplyJson.message?.id > firstMsgId, 'seller_replies_message', sellerReplyJson);

    // 5.5 Buyer & Seller fetch /context
    const [buyerCtxRes, sellerCtxRes] = await Promise.all([
      fetch(`${BASE_URL}/api/messages/conversations/${convId}/context`, { headers: { Authorization: `Bearer ${buyerToken}` } }),
      fetch(`${BASE_URL}/api/seller/messages/conversations/${convId}/context`, { headers: { Authorization: `Bearer ${sellerToken}` } }),
    ]);
    const buyerCtxJson = await buyerCtxRes.json();
    const sellerCtxJson = await sellerCtxRes.json();
    assert(
      buyerCtxRes.status === 200 && Array.isArray(buyerCtxJson.orders) && Array.isArray(buyerCtxJson.products),
      'buyer_fetches_conversation_context_200',
      buyerCtxJson
    );
    assert(
      sellerCtxRes.status === 200 && Array.isArray(sellerCtxJson.orders) && Array.isArray(sellerCtxJson.products),
      'seller_fetches_conversation_context_200',
      sellerCtxJson
    );

    // 6. Buyer polls ?after_id=firstMsgId & receives reply, then marks read -> unread === 0
    const buyerPoll = await fetch(`${BASE_URL}/api/messages/conversations/${convId}/messages?after_id=${firstMsgId}`, {
      headers: { Authorization: `Bearer ${buyerToken}` },
    });
    const buyerPollJson = await buyerPoll.json();
    assert(
      buyerPoll.status === 200 && buyerPollJson.messages.length === 1 && buyerPollJson.messages[0].id === sellerReplyJson.message.id,
      'buyer_polls_after_id_receives_reply',
      buyerPollJson
    );

    const buyerRead = await fetch(`${BASE_URL}/api/messages/conversations/${convId}/read`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${buyerToken}` },
    });
    assert(buyerRead.status === 200, 'buyer_marks_conversation_read', await buyerRead.clone().json());

    const unreadAfterRead = await fetch(`${BASE_URL}/api/messages/unread-summary`, {
      headers: { Authorization: `Bearer ${buyerToken}` },
    });
    const unreadAfterReadJson = await unreadAfterRead.json();
    assert(unreadAfterRead.status === 200 && unreadAfterReadJson.total_unread === 0, 'buyer_unread_summary_reset_to_0', unreadAfterReadJson);

    // 7. Buyer opens Admin CSKH chat & Admin replies
    const openAdminConv = await fetch(`${BASE_URL}/api/messages/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
      body: JSON.stringify({ mode: 'ADMIN', initial_message: 'Please help check my wallet, Admin' }),
    });
    const openAdminJson = await openAdminConv.json();
    assert(openAdminConv.status === 201 && openAdminJson.conversation?.id, 'buyer_opens_admin_support_chat', openAdminJson);
    const adminConvId = openAdminJson.conversation.id;

    const adminInbox = await fetch(`${BASE_URL}/api/admin/messages/conversations`, {
      headers: { 'X-Admin-Key': 'e2e_wrangler_admin_msg_master_key_32c' },
    });
    const adminInboxJson = await adminInbox.json();
    assert(adminInbox.status === 200 && adminInboxJson.conversations.some((c) => c.id === adminConvId), 'admin_sees_buyer_support_thread', adminInboxJson);

    const adminReply = await fetch(`${BASE_URL}/api/admin/messages/conversations/${adminConvId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Key': 'e2e_wrangler_admin_msg_master_key_32c' },
      body: JSON.stringify({ body: 'Platform Support has checked and resolved your request!' }),
    });
    const adminReplyJson = await adminReply.json();
    assert(adminReply.status === 201 && adminReplyJson.conversation?.buyer_unread_count === 1, 'admin_replies_to_buyer_support', adminReplyJson);

    console.log('\nSummary: 14/14 PASS (Wrangler Local Worker + D1 Messaging E2E)');
  } catch (err) {
    console.error('\n[E2E-WRANGLER-MESSAGES FAILED]', err?.message || err);
    if (serverLogs.length > 0) {
      console.error('--- Recent Wrangler Output ---\n' + serverLogs.slice(-10).join(''));
    }
    process.exitCode = 1;
  } finally {
    killProcessTree(child);
    try {
      fs.rmSync(persistDir, { recursive: true, force: true });
    } catch {}
  }
}

main();
