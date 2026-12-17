import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { ensureSchemaUpgrades } from '../../functions/services/d1_service';
import { shouldBumpCatalogEpoch } from '../../functions/services/cache_service';
import { computeSha256, hasScope } from '../../functions/services/mission_service';
import { ALL_API_SCOPES } from '../../src/admin/modules/ApiKeysModule';
import {
  resetMessagingSchemaReadyForTests,
} from '../../functions/services/messaging_service';
import { handlePortalMessagingRequest } from '../../functions/api/messages/_router';
import { onRequestGet as getProductByIdHandler } from '../../functions/api/products/[id]';

interface CheckResult {
  name: string;
  pass: boolean;
  actual: unknown;
  expected: unknown;
}

const results: CheckResult[] = [];
function check(name: string, actual: unknown, expected: unknown) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  results.push({ name, pass, actual, expected });
}

async function mintEdgeSessionToken(userId: string, jwtSecret: string): Promise<string> {
  const timestamp = Date.now().toString(36);
  const random = 'f1e2d3c4b5a6';
  const payload = `${userId}.${timestamp}.${random}`;
  const data = new TextEncoder().encode(`${payload}:${jwtSecret}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const sig = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .substring(0, 16);
  return `pine_edge_tok_${userId}_${timestamp}_${random}_${sig}`;
}

function createRealSqliteD1Adapter() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS system_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS members (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE,
      display_name TEXT NOT NULL DEFAULT '',
      email TEXT UNIQUE,
      password_hash TEXT,
      salt TEXT,
      role TEXT DEFAULT 'MEMBER',
      status TEXT DEFAULT 'ACTIVE',
      balance INTEGER DEFAULT 0,
      session_token TEXT,
      created_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS games (id TEXT PRIMARY KEY, slug TEXT UNIQUE, name TEXT, icon_url TEXT, created_at TEXT);
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY, slug TEXT, title TEXT, description TEXT,
      current_price REAL, original_price REAL, stock_quantity INTEGER DEFAULT 0,
      images_json TEXT, specifications_json TEXT, created_at TEXT, updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS product_variants (
      id TEXT PRIMARY KEY, product_id TEXT, sku TEXT, variant_name TEXT,
      attributes_json TEXT, price REAL, original_price REAL, stock_quantity INTEGER DEFAULT 0,
      image_url TEXT, is_active INTEGER DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS security_audit_logs (
      id TEXT PRIMARY KEY, actor_name TEXT, actor_email TEXT, actor_ip TEXT,
      action TEXT, target_id TEXT, severity TEXT, details TEXT, created_at TEXT
    );
  `);

  const wrapStatement = (sql: string, boundArgs: any[] = []) => ({
    bind(...nextArgs: any[]) {
      return wrapStatement(sql, nextArgs.map((a) => (a === undefined ? null : a)));
    },
    async first<T = any>(colName?: string): Promise<T | null> {
      const stmt = sqlite.prepare(sql);
      const row: any = stmt.get(...boundArgs) ?? null;
      if (!row) return null;
      if (colName) return (row[colName] ?? null) as T;
      return row as T;
    },
    async all<T = any>(): Promise<{ results: T[]; success: boolean }> {
      const stmt = sqlite.prepare(sql);
      const rows = stmt.all(...boundArgs) as T[];
      return { results: rows, success: true };
    },
    async run(): Promise<{ success: boolean; meta: { changes: number; last_row_id: number } }> {
      const stmt = sqlite.prepare(sql);
      const info = stmt.run(...boundArgs);
      return {
        success: true,
        meta: {
          changes: Number(info.changes || 0),
          last_row_id: Number(info.lastInsertRowid || 0),
        },
      };
    },
  });

  const d1 = {
    prepare(sql: string) {
      return wrapStatement(sql, []);
    },
    async batch(stmts: any[]) {
      sqlite.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
    async exec(rawSql: string) {
      sqlite.exec(rawSql);
      return { count: 1, duration: 0 };
    },
  } as unknown as D1Database;

  return { sqlite, d1 };
}

async function callRoute(
  portal: 'BUYER' | 'SELLER' | 'ADMIN',
  env: any,
  method: string,
  subPath: string,
  headers: Record<string, string>,
  body?: any
) {
  const cleanSub = subPath.replace(/^\/+/, '');
  const prefix =
    portal === 'BUYER' ? '/api/messages' : portal === 'SELLER' ? '/api/seller/messages' : '/api/admin/messages';
  const reqUrl = `https://universal-mall-shop.pages.dev${prefix}/${cleanSub}`;
  const req = new Request(reqUrl, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const segs = cleanSub.split('?')[0].split('/').filter(Boolean);
  const res = await handlePortalMessagingRequest(portal, { request: req, env }, segs);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, data };
}

async function main() {
  resetMessagingSchemaReadyForTests();
  const { sqlite, d1 } = createRealSqliteD1Adapter();
  const JWT_SECRET = 'test_jwt_secret_messaging_platform_minimum_32_chars';
  const ADMIN_API_KEY = 'test_admin_master_messaging_secret_key_32c';
  const env = { DB: d1, JWT_SECRET, ADMIN_API_KEY };

  try {
    // 1. Cold-DB fast-path & Rule 8 / Cache Epoch checks
    check(
      'epoch_excluded_for_chat_routes',
      !shouldBumpCatalogEpoch('/api/messages/conversations', 'POST') &&
        !shouldBumpCatalogEpoch('/api/seller/messages/conversations/1/messages', 'POST') &&
        !shouldBumpCatalogEpoch('/api/admin/messages/conversations/1/block', 'POST'),
      true
    );
    check(
      'rule8_messages_manage_and_oversight_scopes_registered',
      ALL_API_SCOPES.some((s) => s.id === 'MESSAGES_MANAGE') &&
        ALL_API_SCOPES.some((s) => s.id === 'MESSAGES_OVERSIGHT') &&
        hasScope('MESSAGES_MANAGE', 'MESSAGES_MANAGE') &&
        !hasScope('MESSAGES_MANAGE', 'MESSAGES_OVERSIGHT') &&
        hasScope('MESSAGES_OVERSIGHT', 'MESSAGES_MANAGE') &&
        hasScope('MESSAGES_OVERSIGHT', 'MESSAGES_OVERSIGHT') &&
        hasScope('ADMIN_FULL', 'MESSAGES_OVERSIGHT') &&
        !hasScope('NEWS_FULL', 'MESSAGES_MANAGE'),
      true
    );

    // Trigger initial migration via unread-summary on cold DB (must not crash 500)
    await ensureSchemaUpgrades(d1);

    // Seed members, sellers, subaccounts, products, orders, API keys
    const now = new Date().toISOString();
    const buyerAToken = await mintEdgeSessionToken('usr_buyer_a', JWT_SECRET);
    const buyerBToken = await mintEdgeSessionToken('usr_buyer_b', JWT_SECRET);
    const ownerAToken = await mintEdgeSessionToken('usr_owner_a', JWT_SECRET);
    const viewStaffToken = await mintEdgeSessionToken('usr_staff_view', JWT_SECRET);
    const stockStaffToken = await mintEdgeSessionToken('usr_staff_stock', JWT_SECRET);
    const ownerBToken = await mintEdgeSessionToken('usr_owner_b', JWT_SECRET);
    const subAdminToken = await mintEdgeSessionToken('usr_sub_admin', JWT_SECRET);
    const superAdminToken = await mintEdgeSessionToken('usr_super_admin', JWT_SECRET);

    sqlite
      .prepare(
        `INSERT INTO members (id, username, display_name, email, role, status, balance, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'ACTIVE', 500000, ?, ?)`
      )
      .run('usr_buyer_a', 'buyera', 'Buyer Alpha', 'buyera@example.com', 'MEMBER', now, now);
    sqlite
      .prepare(
        `INSERT INTO members (id, username, display_name, email, role, status, balance, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'ACTIVE', 500000, ?, ?)`
      )
      .run('usr_buyer_b', 'buyerb', 'Buyer Beta', 'buyerb@example.com', 'MEMBER', now, now);
    sqlite
      .prepare(
        `INSERT INTO members (id, username, display_name, email, role, status, balance, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'ACTIVE', 500000, ?, ?)`
      )
      .run('usr_owner_a', 'ownera', 'Owner Alpha', 'ownera@example.com', 'MEMBER', now, now);
    sqlite
      .prepare(
        `INSERT INTO members (id, username, display_name, email, role, status, balance, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'ACTIVE', 1000, ?, ?)`
      )
      .run('usr_staff_view', 'staffview', 'Staff ViewOrders', 'staffview@example.com', 'MEMBER', now, now);
    sqlite
      .prepare(
        `INSERT INTO members (id, username, display_name, email, role, status, balance, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'ACTIVE', 1000, ?, ?)`
      )
      .run('usr_staff_stock', 'staffstock', 'Staff ManageStock', 'staffstock@example.com', 'MEMBER', now, now);
    sqlite
      .prepare(
        `INSERT INTO members (id, username, display_name, email, role, status, balance, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'ACTIVE', 1000, ?, ?)`
      )
      .run('usr_owner_b', 'ownerb', 'Owner Beta', 'ownerb@example.com', 'MEMBER', now, now);
    sqlite
      .prepare(
        `INSERT INTO members (id, username, display_name, email, role, status, balance, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'ACTIVE', 0, ?, ?)`
      )
      .run('usr_sub_admin', 'subadmin', 'Support Admin', 'subadmin@example.com', 'ADMIN', now, now);
    sqlite
      .prepare(
        `INSERT INTO members (id, username, display_name, email, role, status, balance, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'ACTIVE', 0, ?, ?)`
      )
      .run('usr_super_admin', 'ownerweb', 'Site Owner', 'ownerweb@example.com', 'SUPER_ADMIN', now, now);

    // Seed sellers (Shop A + Shop B + 11 extra shops for 10 rooms/hr rate limit test)
    sqlite
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?)`
      )
      .run('sel_a', 'usr_owner_a', 'Shop Alpha Official', 'shop-alpha', now, now);
    sqlite
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?)`
      )
      .run('sel_b', 'usr_owner_b', 'Shop Beta Store', 'shop-beta', now, now);

    // Subaccounts on Shop A
    sqlite
      .prepare(
        `INSERT INTO seller_subaccounts (id, seller_id, member_id, member_email, role, invited_by, created_at)
         VALUES (?, 'sel_a', ?, ?, ?, 'usr_owner_a', ?)`
      )
      .run('sub_view', 'usr_staff_view', 'staffview@example.com', 'VIEW_ORDERS', now);
    sqlite
      .prepare(
        `INSERT INTO seller_subaccounts (id, seller_id, member_id, member_email, role, invited_by, created_at)
         VALUES (?, 'sel_a', ?, ?, ?, 'usr_owner_a', ?)`
      )
      .run('sub_stock', 'usr_staff_stock', 'staffstock@example.com', 'MANAGE_STOCK', now);

    // Product on Shop A & Order for Buyer A -> Shop A
    sqlite
      .prepare(
        `INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, status, created_at, updated_at)
         VALUES ('prod_1', 'sel_a', 'general', 'Tai Nghe Gaming Pro', '/logo.webp', 199000, 'APPROVED', ?, ?)`
      )
      .run(now, now);
    sqlite
      .prepare(
        `INSERT INTO seller_orders (id, order_code, buyer_member_id, seller_id, product_id, product_name, price_core, status, created_at, updated_at)
         VALUES ('ord_1', 'ORD-MSG-001', 'usr_buyer_a', 'sel_a', 'prod_1', 'Tai Nghe Gaming Pro', 199000, 'PAID', ?, ?)`
      )
      .run(now, now);

    // Seed 2 Admin AI API keys (one without MESSAGES_MANAGE, one with MESSAGES_MANAGE)
    const keyNoScope = 'wcg_gw_noscope_000000000000000000000001';
    const keyWithScope = 'wcg_gw_msgscope_000000000000000000000002';
    sqlite
      .prepare(
        `INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, is_active, created_at)
         VALUES ('k_no', 'No Msg Key', ?, 'wcg_gw_nosc', 'NEWS_FULL', 1, ?)`
      )
      .run(await computeSha256(keyNoScope), now);
    sqlite
      .prepare(
        `INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, is_active, created_at)
         VALUES ('k_yes', 'Msg Admin Key', ?, 'wcg_gw_msgs', 'MESSAGES_MANAGE', 1, ?)`
      )
      .run(await computeSha256(keyWithScope), now);

    // 2. Test Buyer cold unread summary + Cache-Control header
    const sumRes = await callRoute('BUYER', env, 'GET', 'unread-summary', { Authorization: `Bearer ${buyerAToken}` });
    check('buyer_unread_summary_200_no_store', sumRes.status === 200 && sumRes.data.total_unread === 0 && String(sumRes.headers.get('cache-control')).includes('no-store'), true);

    // 3. Open BUYER_SELLER thread: server UUID (forged id ignored) + anti-duplicate concurrent open + anti-self-chat
    const selfChatRes = await callRoute('BUYER', env, 'POST', 'conversations', { Authorization: `Bearer ${ownerAToken}` }, {
      mode: 'SELLER',
      seller_id: 'sel_a',
    });
    check('anti_self_chat_rejected_400', selfChatRes.status === 400 && selfChatRes.data.error_code === 'SELF_CHAT_NOT_ALLOWED', true);

    const [open1, open2] = await Promise.all([
      callRoute('BUYER', env, 'POST', 'conversations', { Authorization: `Bearer ${buyerAToken}` }, {
        id: 'forged_client_conv_id',
        mode: 'SELLER',
        seller_slug: 'shop-alpha',
        product_id: 'prod_1',
      }),
      callRoute('BUYER', env, 'POST', 'conversations', { Authorization: `Bearer ${buyerAToken}` }, {
        id: 'forged_client_conv_id_2',
        mode: 'SELLER',
        seller_slug: 'shop-alpha',
        product_id: 'prod_1',
      }),
    ]);
    const bsConvId = open1.data?.conversation?.id;
    check(
      'open_conv_server_uuid_and_no_duplicate',
      Boolean(bsConvId) &&
        bsConvId !== 'forged_client_conv_id' &&
        open2.data?.conversation?.id === bsConvId &&
        (open1.status === 201 || open2.status === 201),
      true
    );

    // 4. Send message with forged display name & client card JSON -> must use server D1 data
    const msg1Res = await callRoute('BUYER', env, 'POST', `conversations/${bsConvId}/messages`, { Authorization: `Bearer ${buyerAToken}` }, {
      body: 'Asking about this headset, shop',
      sender_display_name: 'HACKER_FORGED_NAME',
      client_msg_id: 'cid_1',
      context_product_id: 'prod_1',
      metadata_json: '{"forged":true}',
    });
    check(
      'send_msg_uses_server_identity_and_d1_product_card',
      msg1Res.status === 201 &&
        msg1Res.data.message.sender_display_name === 'Buyer Alpha' &&
        msg1Res.data.message.message_type === 'PRODUCT_CARD' &&
        JSON.parse(msg1Res.data.message.metadata_json).product?.name === 'Tai Nghe Gaming Pro',
      true
    );

    // 5. Idempotency check (sending same client_msg_id does not duplicate or double-increment unread)
    const msg1Dup = await callRoute('BUYER', env, 'POST', `conversations/${bsConvId}/messages`, { Authorization: `Bearer ${buyerAToken}` }, {
      body: 'Asking about this headset, shop',
      client_msg_id: 'cid_1',
    });
    check(
      'idempotent_client_msg_id_deduplicated',
      msg1Dup.status === 200 && msg1Dup.data.deduplicated === true && msg1Dup.data.conversation.seller_unread_count === 1,
      true
    );

    // 6. Concurrent 2-message send to same conversation + 120-char preview truncation (§6.1)
    const longMsg = 'A'.repeat(160);
    const [conc1, conc2] = await Promise.all([
      callRoute('BUYER', env, 'POST', `conversations/${bsConvId}/messages`, { Authorization: `Bearer ${buyerAToken}` }, {
        body: 'First concurrent message',
        client_msg_id: 'cid_conc_1',
      }),
      callRoute('BUYER', env, 'POST', `conversations/${bsConvId}/messages`, { Authorization: `Bearer ${buyerAToken}` }, {
        body: longMsg,
        client_msg_id: 'cid_conc_2',
      }),
    ]);
    const maxConcId = Math.max(conc1.data.message.id, conc2.data.message.id);
    const convAfterConc = sqlite.prepare('SELECT last_message_id, last_message_preview, seller_unread_count, buyer_unread_count, admin_unread_count FROM chat_conversations WHERE id = ?').get(bsConvId) as any;
    check(
      'concurrent_2_msgs_last_id_and_120_preview_and_unread_map',
      convAfterConc.last_message_id === maxConcId &&
        convAfterConc.last_message_preview.length <= 120 &&
        convAfterConc.seller_unread_count === 3 &&
        convAfterConc.buyer_unread_count === 0 &&
        convAfterConc.admin_unread_count === 0,
      true
    );

    // 7. IDOR & Subaccount RBAC matrix
    const buyerBAttempt = await callRoute('BUYER', env, 'GET', `conversations/${bsConvId}/messages`, { Authorization: `Bearer ${buyerBToken}` });
    const shopBAttempt = await callRoute('SELLER', env, 'GET', `conversations/${bsConvId}/messages`, { Authorization: `Bearer ${ownerBToken}` });
    const stockStaffAttempt = await callRoute('SELLER', env, 'GET', 'conversations', { Authorization: `Bearer ${stockStaffToken}` });
    const viewStaffOpenAdmin = await callRoute('SELLER', env, 'POST', 'conversations', { Authorization: `Bearer ${viewStaffToken}` }, { mode: 'ADMIN' });
    const viewStaffReplyBuyer = await callRoute('SELLER', env, 'POST', `conversations/${bsConvId}/messages`, { Authorization: `Bearer ${viewStaffToken}` }, {
      body: 'Order staff has checked this for you!',
      client_msg_id: 'cid_staff_reply',
    });
    check(
      'idor_and_seller_subrole_rbac_enforced',
      buyerBAttempt.status === 403 &&
        shopBAttempt.status === 403 &&
        stockStaffAttempt.status === 403 &&
        viewStaffOpenAdmin.status === 403 &&
        viewStaffReplyBuyer.status === 201 &&
        viewStaffReplyBuyer.data.conversation.buyer_unread_count === 1,
      true
    );

    // 8. Incremental after_id polling & markConversationRead
    const deltaPoll = await callRoute('BUYER', env, 'GET', `conversations/${bsConvId}/messages?after_id=${maxConcId}`, { Authorization: `Bearer ${buyerAToken}` });
    const readByBuyer = await callRoute('BUYER', env, 'POST', `conversations/${bsConvId}/read`, { Authorization: `Bearer ${buyerAToken}` });
    check(
      'delta_after_id_and_mark_read_resets_only_caller_unread',
      deltaPoll.status === 200 &&
        deltaPoll.data.messages.length === 1 &&
        deltaPoll.data.messages[0].id === viewStaffReplyBuyer.data.message.id &&
        readByBuyer.status === 200 &&
        readByBuyer.data.conversation.buyer_unread_count === 0 &&
        readByBuyer.data.conversation.seller_unread_count === 3,
      true
    );

    // 8.5 Conversation context endpoint (/context) & IDOR protection + ORDER_CARD send
    const buyerCtx = await callRoute('BUYER', env, 'GET', `conversations/${bsConvId}/context`, { Authorization: `Bearer ${buyerAToken}` });
    const sellerCtx = await callRoute('SELLER', env, 'GET', `conversations/${bsConvId}/context`, { Authorization: `Bearer ${ownerAToken}` });
    const otherBuyerCtx = await callRoute('BUYER', env, 'GET', `conversations/${bsConvId}/context`, { Authorization: `Bearer ${buyerBToken}` });
    const otherSellerCtx = await callRoute('SELLER', env, 'GET', `conversations/${bsConvId}/context`, { Authorization: `Bearer ${ownerBToken}` });
    const adminCtxBeforeReport = await callRoute('ADMIN', env, 'GET', `conversations/${bsConvId}/context`, { 'X-Admin-Key': ADMIN_API_KEY });
    const orderCardMsg = await callRoute('BUYER', env, 'POST', `conversations/${bsConvId}/messages`, { Authorization: `Bearer ${buyerAToken}` }, {
      body: 'Please help check this order, shop',
      client_msg_id: 'cid_ctx_order_1',
      context_order_id: buyerCtx.data?.orders?.[0]?.id,
    });
    check(
      'conversation_context_returns_orders_products_and_enforces_idor',
      buyerCtx.status === 200 &&
        buyerCtx.data.orders?.length === 1 &&
        buyerCtx.data.orders[0].order_code === 'ORD-MSG-001' &&
        buyerCtx.data.products?.length === 1 &&
        buyerCtx.data.products[0].id === 'prod_1' &&
        sellerCtx.status === 200 &&
        sellerCtx.data.orders?.length === 1 &&
        otherBuyerCtx.status === 403 &&
        otherSellerCtx.status === 403 &&
        adminCtxBeforeReport.status === 403 &&
        orderCardMsg.status === 201 &&
        orderCardMsg.data.message.message_type === 'ORDER_CARD',
      true
    );

    // 9. Verify all 6 unread mapping cases across BUYER_ADMIN & SELLER_ADMIN + API key scope
    const openBA = await callRoute('BUYER', env, 'POST', 'conversations', { Authorization: `Bearer ${buyerAToken}` }, { mode: 'ADMIN' });
    const baId = openBA.data.conversation.id;
    await callRoute('BUYER', env, 'POST', `conversations/${baId}/messages`, { Authorization: `Bearer ${buyerAToken}` }, { body: 'Buyer asks Admin', client_msg_id: 'ba_1' });
    const noScopeAdminRes = await callRoute('ADMIN', env, 'GET', 'conversations', { 'X-Api-Key': keyNoScope });
    const scopedAdminReplyBA = await callRoute('ADMIN', env, 'POST', `conversations/${baId}/messages`, { 'X-Api-Key': keyWithScope }, { body: 'Admin replies to Buyer', client_msg_id: 'ba_2' });

    const openSA = await callRoute('SELLER', env, 'POST', 'conversations', { Authorization: `Bearer ${ownerAToken}` }, { mode: 'ADMIN' });
    const saId = openSA.data.conversation.id;
    await callRoute('SELLER', env, 'POST', `conversations/${saId}/messages`, { Authorization: `Bearer ${ownerAToken}` }, { body: 'Shop asks Admin', client_msg_id: 'sa_1' });
    const adminReplySA = await callRoute('ADMIN', env, 'POST', `conversations/${saId}/messages`, { 'X-Admin-Key': ADMIN_API_KEY }, { body: 'Admin replies to Shop', client_msg_id: 'sa_2' });

    check(
      'admin_channels_unread_map_and_scope_guard',
      noScopeAdminRes.status === 403 &&
        scopedAdminReplyBA.status === 201 &&
        scopedAdminReplyBA.data.conversation.admin_unread_count === 1 &&
        scopedAdminReplyBA.data.conversation.buyer_unread_count === 1 &&
        adminReplySA.status === 201 &&
        adminReplySA.data.conversation.admin_unread_count === 1 &&
        adminReplySA.data.conversation.seller_unread_count === 1,
      true
    );

    // 10. Admin Dispute Audit (403 before dispute -> 200 read-only after report/dispute, POST 403)
    const auditBefore = await callRoute('ADMIN', env, 'GET', `conversations/${bsConvId}/messages`, { 'X-Admin-Key': ADMIN_API_KEY });
    const reportRes = await callRoute('BUYER', env, 'POST', `conversations/${bsConvId}/report`, { Authorization: `Bearer ${buyerAToken}` }, { reason: 'Shop nghi spam' });
    const auditAfter = await callRoute('ADMIN', env, 'GET', `conversations/${bsConvId}/messages`, { 'X-Admin-Key': ADMIN_API_KEY });
    const auditList = await callRoute('ADMIN', env, 'GET', 'conversations?filter=DISPUTE_AUDIT', { 'X-Admin-Key': ADMIN_API_KEY });
    const auditWriteAttempt = await callRoute('ADMIN', env, 'POST', `conversations/${bsConvId}/messages`, { 'X-Admin-Key': ADMIN_API_KEY }, { body: 'Admin chen ngang' });
    check(
      'admin_dispute_audit_read_only_rules',
      auditBefore.status === 403 &&
        reportRes.status === 201 &&
        auditAfter.status === 200 &&
        auditAfter.data.read_only === true &&
        auditList.data.conversations.some((c: any) => c.id === bsConvId) &&
        auditWriteAttempt.status === 403 &&
        auditWriteAttempt.data.error_code === 'DISPUTE_AUDIT_READONLY',
      true
    );

    // 11. Block tests (Buyer blocks -> Seller 403; Admin blocks another room -> both 403)
    const blockByBuyer = await callRoute('BUYER', env, 'POST', `conversations/${bsConvId}/block`, { Authorization: `Bearer ${buyerAToken}` }, { reason: 'Spam blocked' });
    const sellerAfterBuyerBlock = await callRoute('SELLER', env, 'POST', `conversations/${bsConvId}/messages`, { Authorization: `Bearer ${ownerAToken}` }, { body: 'Alo alo', client_msg_id: 'blk_1' });

    const openBB_S = await callRoute('BUYER', env, 'POST', 'conversations', { Authorization: `Bearer ${buyerBToken}` }, { mode: 'SELLER', seller_id: 'sel_b' });
    const conv2Id = openBB_S.data.conversation.id;
    const blockByAdmin = await callRoute('ADMIN', env, 'POST', `conversations/${conv2Id}/block`, { 'X-Admin-Key': ADMIN_API_KEY }, { reason: 'Policy violation' });
    const buyerAfterAdminBlock = await callRoute('BUYER', env, 'POST', `conversations/${conv2Id}/messages`, { Authorization: `Bearer ${buyerBToken}` }, { body: 'Test B' });
    const sellerAfterAdminBlock = await callRoute('SELLER', env, 'POST', `conversations/${conv2Id}/messages`, { Authorization: `Bearer ${ownerBToken}` }, { body: 'Test S' });

    check(
      'block_enforced_by_buyer_and_admin',
      blockByBuyer.status === 200 &&
        sellerAfterBuyerBlock.status === 403 &&
        blockByAdmin.status === 200 &&
        buyerAfterAdminBlock.status === 403 &&
        sellerAfterAdminBlock.status === 403,
      true
    );

    // 12. Rate limit checks: > 10 new rooms/hr (429 on 11th) & > 20 messages/min (429 on 21st)
    // Buyer Beta has 1 room so far (sel_b). Seed 9 more sellers + open 9 rooms (total 10), then 11th must 429!
    for (let i = 1; i <= 10; i++) {
      const mId = `usr_rate_${i}`;
      const sId = `sel_rate_${i}`;
      sqlite.prepare(`INSERT INTO members (id, username, display_name, email, role, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'MEMBER', 'ACTIVE', ?, ?)`).run(mId, `rateu${i}`, `Rate Shop ${i}`, `rate${i}@example.com`, now, now);
      sqlite.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?)`).run(sId, mId, `Rate Shop ${i}`, `rate-shop-${i}`, now, now);
    }
    let ninthStatus = 0;
    for (let i = 1; i <= 9; i++) {
      const r = await callRoute('BUYER', env, 'POST', 'conversations', { Authorization: `Bearer ${buyerBToken}` }, { mode: 'SELLER', seller_id: `sel_rate_${i}` });
      ninthStatus = r.status;
    }
    const eleventhRoom = await callRoute('BUYER', env, 'POST', 'conversations', { Authorization: `Bearer ${buyerBToken}` }, { mode: 'SELLER', seller_id: 'sel_rate_10' });
    check(
      'room_rate_limit_11th_returns_429_with_retry_after',
      ninthStatus === 201 &&
        eleventhRoom.status === 429 &&
        eleventhRoom.headers.get('retry-after') === '3600',
      true
    );

    // Spam messages > 20/min using Owner Beta inside unlocked Shop Beta <-> Admin channel
    const openSB = await callRoute('SELLER', env, 'POST', 'conversations', { Authorization: `Bearer ${ownerBToken}` }, { mode: 'ADMIN' });
    const sbId = openSB.data.conversation.id;
    let status20 = 0;
    for (let i = 1; i <= 20; i++) {
      const r = await callRoute('SELLER', env, 'POST', `conversations/${sbId}/messages`, { Authorization: `Bearer ${ownerBToken}` }, { body: `Spam msg ${i}`, client_msg_id: `sp_${i}` });
      status20 = r.status;
    }
    const msg21 = await callRoute('SELLER', env, 'POST', `conversations/${sbId}/messages`, { Authorization: `Bearer ${ownerBToken}` }, { body: 'Spam msg 21', client_msg_id: 'sp_21' });
    check(
      'message_rate_limit_21st_returns_429_with_retry_after',
      status20 === 201 && msg21.status === 429 && msg21.headers.get('retry-after') === '60',
      true
    );

    // 13. Owner Oversight (Default OFF, SUPER_ADMIN-only toggle, granular ADMIN perms, view-only + block/unblock + hide message, security_logs)
    const normalBSRoom = await callRoute('BUYER', env, 'POST', 'conversations', { Authorization: `Bearer ${buyerAToken}` }, {
      mode: 'SELLER',
      seller_id: 'sel_rate_1',
    });
    const normalBSId = normalBSRoom.data.conversation.id;
    const violatingSend = await callRoute('BUYER', env, 'POST', `conversations/${normalBSId}/messages`, { Authorization: `Bearer ${buyerAToken}` }, {
      body: 'Lien he ngoai san qua Telegram @example',
      client_msg_id: 'ov_msg_1',
    });
    const violatingMsgId = violatingSend.data.message.id;

    // Default state must be OFF & all ADMIN perms false; ADMIN/keyWithoutOversight cannot toggle or view non-dispute BUYER_SELLER
    const defaultOversight = await callRoute('ADMIN', env, 'GET', 'oversight-setting', { Authorization: `Bearer ${superAdminToken}` });
    const subAdminDefaultCfg = await callRoute('ADMIN', env, 'GET', 'oversight-setting', { Authorization: `Bearer ${subAdminToken}` });
    const subAdminToggleAttempt = await callRoute('ADMIN', env, 'PUT', 'oversight-setting', { Authorization: `Bearer ${subAdminToken}` }, { enabled: true });
    const keyToggleAttempt = await callRoute('ADMIN', env, 'PUT', 'oversight-setting', { 'X-Api-Key': keyWithScope }, { enabled: true });
    const superAdminReadWhileOff = await callRoute('ADMIN', env, 'GET', `conversations/${normalBSId}/messages`, { Authorization: `Bearer ${superAdminToken}` });
    const listAllWhileOff = await callRoute('ADMIN', env, 'GET', 'conversations?filter=ALL_BUYER_SELLER', { Authorization: `Bearer ${superAdminToken}` });

    check(
      'oversight_default_off_and_super_admin_only_toggle',
      defaultOversight.status === 200 &&
        defaultOversight.data.config.enabled === false &&
        defaultOversight.data.config.adminPermissions.canViewAllBuyerSeller === false &&
        defaultOversight.data.config.adminPermissions.canBlockUnblock === false &&
        defaultOversight.data.config.adminPermissions.canModerateHide === false &&
        defaultOversight.data.capabilities.canToggleOversight === true &&
        subAdminDefaultCfg.data.capabilities.canToggleOversight === false &&
        subAdminDefaultCfg.data.capabilities.canViewAllBuyerSeller === false &&
        subAdminToggleAttempt.status === 403 &&
        subAdminToggleAttempt.data.error_code === 'SUPER_ADMIN_ONLY' &&
        keyToggleAttempt.status === 403 &&
        superAdminReadWhileOff.status === 403 &&
        listAllWhileOff.data.conversations.length === 0,
      true
    );

    // SUPER_ADMIN turns ON oversight -> reads BUYER_SELLER & /context, blocked from sending message (read-only), block -> unblock -> hide message -> turns OFF restores 403
    const enableRes = await callRoute('ADMIN', env, 'PUT', 'oversight-setting', { Authorization: `Bearer ${superAdminToken}` }, { enabled: true });
    const listAllWhileOn = await callRoute('ADMIN', env, 'GET', 'conversations?filter=ALL_BUYER_SELLER', { Authorization: `Bearer ${superAdminToken}` });
    const superReadOn = await callRoute('ADMIN', env, 'GET', `conversations/${normalBSId}/messages`, { Authorization: `Bearer ${superAdminToken}` });
    const superCtxOn = await callRoute('ADMIN', env, 'GET', `conversations/${normalBSId}/context`, { Authorization: `Bearer ${superAdminToken}` });
    const superWriteAttempt = await callRoute('ADMIN', env, 'POST', `conversations/${normalBSId}/messages`, { Authorization: `Bearer ${superAdminToken}` }, { body: 'Khong duoc chen ngang' });
    const blockOnRes = await callRoute('ADMIN', env, 'POST', `conversations/${normalBSId}/block`, { Authorization: `Bearer ${superAdminToken}` }, { reason: 'Nghi giao dich ngoai san' });
    const unblockOnRes = await callRoute('ADMIN', env, 'POST', `conversations/${normalBSId}/unblock`, { Authorization: `Bearer ${superAdminToken}` }, { reason: 'Da xac minh' });
    const hideMsgRes = await callRoute('ADMIN', env, 'POST', `conversations/${normalBSId}/messages/${violatingMsgId}/moderate`, { Authorization: `Bearer ${superAdminToken}` }, { reason: 'Chua lien ket ngoai san' });
    const subAdminStillDenied = await callRoute('ADMIN', env, 'GET', `conversations/${normalBSId}/messages`, { Authorization: `Bearer ${subAdminToken}` });

    check(
      'oversight_super_admin_controls_view_block_unblock_moderate_no_write',
      enableRes.status === 200 &&
        enableRes.data.config.enabled === true &&
        listAllWhileOn.data.conversations.some((c: any) => c.id === normalBSId) &&
        superReadOn.status === 200 &&
        superCtxOn.status === 200 &&
        superWriteAttempt.status === 403 &&
        superWriteAttempt.data.error_code === 'DISPUTE_AUDIT_READONLY' &&
        blockOnRes.status === 200 &&
        blockOnRes.data.conversation.status === 'BLOCKED' &&
        unblockOnRes.status === 200 &&
        unblockOnRes.data.conversation.status === 'OPEN' &&
        hideMsgRes.status === 200 &&
        JSON.parse(hideMsgRes.data.message.metadata_json).moderated === true &&
        JSON.parse(hideMsgRes.data.message.metadata_json).original_body === 'Lien he ngoai san qua Telegram @example' &&
        subAdminStillDenied.status === 403,
      true
    );

    // Customizing granular ADMIN permissions + turning back OFF restores privacy + audit logs exist
    const delegateViewOnly = await callRoute('ADMIN', env, 'PUT', 'oversight-setting', { Authorization: `Bearer ${superAdminToken}` }, {
      adminPermissions: { canViewAllBuyerSeller: true, canBlockUnblock: false, canModerateHide: false },
    });
    const subAdminCanReadNow = await callRoute('ADMIN', env, 'GET', `conversations/${normalBSId}/messages`, { Authorization: `Bearer ${subAdminToken}` });
    const subAdminUnblockDenied = await callRoute('ADMIN', env, 'POST', `conversations/${normalBSId}/unblock`, { Authorization: `Bearer ${subAdminToken}` }, {});
    const disableRes = await callRoute('ADMIN', env, 'PUT', 'oversight-setting', { Authorization: `Bearer ${superAdminToken}` }, {
      enabled: false,
      adminPermissions: { canViewAllBuyerSeller: false, canBlockUnblock: false, canModerateHide: false },
    });
    const superReadAfterOff = await callRoute('ADMIN', env, 'GET', `conversations/${normalBSId}/messages`, { Authorization: `Bearer ${superAdminToken}` });
    const secLogsCount = sqlite.prepare(`SELECT COUNT(*) as cnt FROM security_logs WHERE action LIKE 'MESSAGING_%'`).get() as { cnt: number };

    check(
      'oversight_custom_admin_perms_disable_and_security_audit_logs',
      delegateViewOnly.status === 200 &&
        subAdminCanReadNow.status === 200 &&
        subAdminUnblockDenied.status === 403 &&
        disableRes.status === 200 &&
        disableRes.data.config.enabled === false &&
        superReadAfterOff.status === 403 &&
        Number(secLogsCount?.cnt || 0) >= 6,
      true
    );

    // 20. Product Card clickability: metadata carries seller_slug + GET /api/products/:id resolves seller_products fallback & hides missing
    const msg1Meta = JSON.parse(msg1Res.data.message.metadata_json);
    const prodFetchRes = await getProductByIdHandler({ params: { id: 'prod_1' }, env } as any);
    const prodFetchJson: any = await prodFetchRes.json();
    const missingProdRes = await getProductByIdHandler({ params: { id: 'nonexistent_prod_999' }, env } as any);
    const ctxAfterRes = await callRoute('BUYER', env, 'GET', `conversations/${bsConvId}/context`, { Authorization: `Bearer ${buyerAToken}` });
    check(
      'product_card_metadata_seller_slug_and_api_fallback_resolver',
      msg1Meta?.product?.seller_slug === 'shop-alpha' &&
        ctxAfterRes.data?.products?.[0]?.seller_slug === 'shop-alpha' &&
        prodFetchRes.status === 200 &&
        prodFetchJson?.success === true &&
        prodFetchJson?.data?.id === 'prod_1' &&
        prodFetchJson?.data?.seller_id === 'sel_a' &&
        prodFetchJson?.data?.seller_slug === 'shop-alpha' &&
        prodFetchJson?.data?.title === 'Tai Nghe Gaming Pro' &&
        Number(prodFetchJson?.data?.current_price) === 199000 &&
        missingProdRes.status === 404,
      true
    );

    // 21. Blocker-only & Admin-lock unblock rules + UI wiring across Buyer / Seller / QuickChatWidget / ChatThreadPane
    // (a) Buyer blocks -> Seller denied (403) -> Buyer self-unblocks (200)
    const buyerBlockRes21 = await callRoute('BUYER', env, 'POST', `conversations/${bsConvId}/block`, { Authorization: `Bearer ${buyerAToken}` }, { reason: 'Tam khoa tu buyer' });
    const sellerUnblockBuyerDenied = await callRoute('SELLER', env, 'POST', `conversations/${bsConvId}/unblock`, { Authorization: `Bearer ${ownerAToken}` }, {});
    const buyerSelfUnblockRes = await callRoute('BUYER', env, 'POST', `conversations/${bsConvId}/unblock`, { Authorization: `Bearer ${buyerAToken}` }, { reason: 'Mo lai trao doi' });

    // (b) Seller blocks -> Buyer denied (403) -> Seller self-unblocks (200)
    const sellerBlockRes21 = await callRoute('SELLER', env, 'POST', `conversations/${bsConvId}/block`, { Authorization: `Bearer ${ownerAToken}` }, { reason: 'Tam khoa tu shop' });
    const buyerUnblockSellerDenied = await callRoute('BUYER', env, 'POST', `conversations/${bsConvId}/unblock`, { Authorization: `Bearer ${buyerAToken}` }, {});
    const sellerSelfUnblockRes = await callRoute('SELLER', env, 'POST', `conversations/${bsConvId}/unblock`, { Authorization: `Bearer ${ownerAToken}` }, {});

    // (c) Admin blocks (oversight ON) -> Both Buyer & Seller denied (403 ADMIN_LOCK_CANNOT_BE_SELF_UNBLOCKED) -> SUPER_ADMIN unlocks (200)
    await callRoute('ADMIN', env, 'PUT', 'oversight-setting', { Authorization: `Bearer ${superAdminToken}` }, { enabled: true });
    const adminBlockRes21 = await callRoute('ADMIN', env, 'POST', `conversations/${bsConvId}/block`, { Authorization: `Bearer ${superAdminToken}` }, { reason: 'Admin khoa kiem tra' });
    const buyerUnblockAdminDenied = await callRoute('BUYER', env, 'POST', `conversations/${bsConvId}/unblock`, { Authorization: `Bearer ${buyerAToken}` }, {});
    const sellerUnblockAdminDenied = await callRoute('SELLER', env, 'POST', `conversations/${bsConvId}/unblock`, { Authorization: `Bearer ${ownerAToken}` }, {});
    const superAdminUnblock21 = await callRoute('ADMIN', env, 'POST', `conversations/${bsConvId}/unblock`, { Authorization: `Bearer ${superAdminToken}` }, {});
    await callRoute('ADMIN', env, 'PUT', 'oversight-setting', { Authorization: `Bearer ${superAdminToken}` }, { enabled: false });

    const chatPaneSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/chat/ChatThreadPane.tsx'), 'utf8');
    const centerViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/chat/MessagesCenterView.tsx'), 'utf8');
    const sellerTabSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/seller/SellerMessagesTab.tsx'), 'utf8');
    const quickWidgetSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/chat/QuickChatWidget.tsx'), 'utf8');

    check(
      'blocker_party_can_unblock_own_lock_while_other_party_and_admin_locks_denied',
      buyerBlockRes21.status === 200 &&
        buyerBlockRes21.data?.conversation?.blocked_by_role === 'BUYER' &&
        sellerUnblockBuyerDenied.status === 403 &&
        buyerSelfUnblockRes.status === 200 &&
        buyerSelfUnblockRes.data?.conversation?.status === 'OPEN' &&
        sellerBlockRes21.status === 200 &&
        sellerBlockRes21.data?.conversation?.blocked_by_role === 'SELLER' &&
        buyerUnblockSellerDenied.status === 403 &&
        sellerSelfUnblockRes.status === 200 &&
        sellerSelfUnblockRes.data?.conversation?.status === 'OPEN' &&
        adminBlockRes21.status === 200 &&
        buyerUnblockAdminDenied.status === 403 &&
        buyerUnblockAdminDenied.data?.error_code === 'ADMIN_LOCK_CANNOT_BE_SELF_UNBLOCKED' &&
        sellerUnblockAdminDenied.status === 403 &&
        sellerUnblockAdminDenied.data?.error_code === 'ADMIN_LOCK_CANNOT_BE_SELF_UNBLOCKED' &&
        superAdminUnblock21.status === 200 &&
        superAdminUnblock21.data?.conversation?.status === 'OPEN' &&
        chatPaneSrc.includes('canViewerUnblock') &&
        centerViewSrc.includes('onUnblockConversation={thread.unblockThread}') &&
        sellerTabSrc.includes('onUnblockConversation={thread.unblockThread}') &&
        quickWidgetSrc.includes('onUnblockConversation={thread.unblockThread}'),
      true
    );

    // Print results & assert all passed
    for (const r of results) {
      console.log(`${r.pass ? 'PASS' : 'FAIL'} | ${r.name} | actual=${JSON.stringify(r.actual)} | expected=${JSON.stringify(r.expected)}`);
    }
    const failed = results.filter((r) => !r.pass);
    console.log(`\nSummary: ${results.length - failed.length}/${results.length} PASS`);
    if (failed.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    try {
      sqlite.exec('DELETE FROM chat_messages; DELETE FROM chat_conversations;');
      sqlite.close();
    } catch {}
    resetMessagingSchemaReadyForTests();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
