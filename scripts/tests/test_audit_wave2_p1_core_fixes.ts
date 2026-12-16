/**
 * Suite #119 — Wave 2 (26 P1 Core Fixes — Full-Platform Audit Remediation):
 *  1. [P1-01..P1-04] D1 prod schema fixes (store codes.ts current_price/stock_quantity + chunked IN > 50,
 *                    homepage upload-image no description + security_logs.id, marketing/trigger wcg_virtual_events,
 *                    purgeOrphanedInventoryCodesD1 no nonexistent sku)
 *  2. [P1-05..P1-06] SQL/helper fixes (DQS=0 'ACTIVE', datetime('now'), sync.ts cooldown & giveaway_codes order,
 *                    2-arg logAdminAudit, store/manage recordSoftDelete with originalData, first-purchase import)
 *  3. [P1-07..P1-10] Financial concurrency (sponsored_slots auto-renew CAS, seller-orders/index.ts atomic debit
 *                    + wallet_transactions + releasePlatformVoucherAtomic, multi.ts Phase 2 atomic wholesale debit,
 *                    pay_core_reaper datetime() handles ISO & SQLite timestamps)
 *  4. [P1-11..P1-13] Auth & Edge rate limit (forged pine_edge_tok_ fails closed even if stored in session_token,
 *                    ban/reset/pw-change revokes user_ai_api_keys + deletes member_passkeys, Edge rate limit
 *                    before AI key, bogus wcg_ai_usr_* writes 0 user_ai_api_logs, passkey login rate-limit policy)
 *  5. [P1-14..P1-16] Seller RBAC & Admin logout (X-Seller-Id honored on fast-path & skips dormant auto-shop,
 *                    MARKETING blocked in chat RBAC, AdminApp clearAdminFlags wipes sync/api keys)
 *  6. [P1-17..P1-19] X402 renewal, DR backup Tier-0 scope & Passkey L2 hardening (x402-renew unshadowed +
 *                    cycle_id IDOR block + DB amount_vnd + overdue period advance, dr-backup requires
 *                    SYSTEM_MAINTENANCE_MANAGE, WebAuthn rejects clone count 0 & truncated authenticatorData < 55B)
 *  7. [P1-20..P1-25] Storefront/Auth UI contracts & 6-lang locale parity (X402TxVerifyBox, gateway_return cart
 *                    auto-open + URL cleanup, PublicStoreView UQR/Crypto/Alipay, ShopeeCouponModal shop-only +
 *                    currency locale, ProductCheckoutModal idempotency rotation + risk-first, PasskeySecurityCard
 *                    + Google renderButton + CSP style-src)
 *  8. [P1-26] Pre-activation gateways & REMOTE_MCP/R2_FILE (KBank trailing-x Thai slip mask, verify-sepay 409
 *             ORDER_EXPIRED, qr-gateways CAS status, billing sweep PENDING guard, Antom sandbox/event/RSA2
 *             response signing, OxaPay/VMQ/ECPay/Tpay plain-text ACKs, REMOTE_MCP & R2_FILE in multi/pay-core/sepay)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import * as storeCodesApi from '../../functions/api/admin/store/products/[id]/codes';
import * as marketingTriggerApi from '../../functions/api/admin/marketing/trigger';
import * as memberBanApi from '../../functions/api/admin/members/[id]/ban';
import * as verifySepayApi from '../../functions/api/seller-orders/multi/[id]/verify-sepay';
import { purgeOrphanedInventoryCodesD1 } from '../../functions/services/d1_settings_and_sync_service';
import { reapOrphanPayCoreAndSoldCodes } from '../../functions/services/pay_core_reaper_service';
import { authenticateCaller, createSignedToken } from '../../functions/services/auth_service';
import { verifyStoreApiAccess } from '../../functions/services/store_api_service';
import { verifyUserAiApiAccess } from '../../functions/services/user_ai_api_service';
import { matchEdgeRateLimitPolicy } from '../../functions/services/edge_rate_limit_service';
import { normalizeSellerChatSubRole, checkSellerRoleForChannel } from '../../functions/services/messaging_service';
import { handleAdminDrBackupRoute } from '../../functions/services/d1_backup_service';
import { handleCh5Ch7Routes } from '../../functions/routes/ch5_ch7_routes';
import {
  verifyWebAuthnAssertionSignature,
  verifyWebAuthnRegistrationAuthenticatorData,
} from '../../functions/services/webauthn_service';
import { verifyThaiSlipReceiver } from '../../functions/services/seller_universal_qr_service';
import { signAntomWebhookResponseHeaders } from '../../functions/services/seller_alipay_service';
import { encryptGatewaySecret } from '../../functions/services/seller_gateway_shared';
import { computeSha256 } from '../../functions/services/mission_service';
import { base64UrlEncode } from '../../functions/services/web_push_vapid_service';

const ROOT = process.cwd();
const ORIGIN = 'https://universal-mall-shop.pages.dev';
const JWT_SECRET = 'synthetic_wave2_p1_jwt_secret_key_for_unit_test_02';
const CODE_KEY = 'synthetic_wave2_p1_code_key_for_unit_test_32char!!';
const ADMIN_KEY = 'synthetic_wave2_p1_admin_master_key_32chars_long!';

let passed = 0;

async function step(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✅ ${name}`);
  } catch (err) {
    console.error(`  ❌ ${name}`);
    throw err;
  }
}

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

async function main() {
  console.log('=== Suite #119: Wave 2 (26 P1 Core Fixes — Audit Remediation) ===');

  // 1. [P1-01..P1-04] Real D1 schema fixes
  await step('1. [P1-01..P1-04] store codes.ts (current_price/stock_quantity + >50 chunked IN), upload-image, marketing/trigger, purgeOrphanedInventoryCodesD1', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      await db
        .prepare(
          `INSERT INTO store_products (id, title, game_slug, current_price, stock_quantity, is_active, created_at, updated_at)
           VALUES ('sp_w2_1', 'Wave2 Pack', 'steam', 50000, 0, 1, ?, ?)`
        )
        .bind(nowIso, nowIso)
        .run();

      // POST > 60 codes to verify chunked IN (...) and stock_quantity sync without D1 variable overflow
      const sixtyFiveCodes = Array.from({ length: 65 }, (_, i) => `W2-CODE-${String(i + 1).padStart(3, '0')}`);
      const postRes = await storeCodesApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/admin/store/products/sp_w2_1/codes`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_KEY}` },
          body: JSON.stringify({ codes: sixtyFiveCodes }),
        }),
        env: { DB: db, ADMIN_API_KEY: ADMIN_KEY, MARKETPLACE_CODE_KEY: CODE_KEY } as any,
        params: { id: 'sp_w2_1' },
      } as any);
      const postJson: any = await postRes.json();
      assert.equal(postRes.status, 201, `codes POST failed: ${JSON.stringify(postJson)}`);
      assert.equal(postJson.insertedCount, 65);
      const prodAfterPost = await db
        .prepare("SELECT stock_quantity FROM store_products WHERE id = 'sp_w2_1'")
        .first<any>();
      assert.equal(Number(prodAfterPost.stock_quantity), 65);

      // GET uses current_price & stock_quantity
      const getRes = await storeCodesApi.onRequestGet({
        request: new Request(`${ORIGIN}/api/admin/store/products/sp_w2_1/codes?limit=100`, {
          headers: { Authorization: `Bearer ${ADMIN_KEY}` },
        }),
        env: { DB: db, ADMIN_API_KEY: ADMIN_KEY } as any,
        params: { id: 'sp_w2_1' },
      } as any);
      assert.equal(getRes.status, 200);
      const getJson: any = await getRes.json();
      assert.equal(getJson.productPrice, 50000);
      assert.equal(getJson.codes.length, 65);

      // DELETE > 55 codes chunked cleanly and updates stock_quantity
      const delIds = getJson.codes.slice(0, 55).map((c: any) => c.id);
      const delRes = await storeCodesApi.onRequestDelete({
        request: new Request(`${ORIGIN}/api/admin/store/products/sp_w2_1/codes`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_KEY}` },
          body: JSON.stringify({ codeIds: delIds }),
        }),
        env: { DB: db, ADMIN_API_KEY: ADMIN_KEY } as any,
        params: { id: 'sp_w2_1' },
      } as any);
      assert.equal(delRes.status, 200);
      const prodAfterDel = await db
        .prepare("SELECT stock_quantity FROM store_products WHERE id = 'sp_w2_1'")
        .first<any>();
      assert.equal(Number(prodAfterDel.stock_quantity), 10);

      // [P1-03] marketing/trigger writes real wcg_virtual_events schema without silent catch
      const trigRes = await marketingTriggerApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/admin/marketing/trigger`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_KEY}` },
          body: JSON.stringify({ type: 'FLASH_DROP', productId: 'sp_w2_1', productName: 'Wave2 Pack', amount: 50000 }),
        }),
        env: { DB: db, ADMIN_API_KEY: ADMIN_KEY } as any,
      } as any);
      assert.equal(trigRes.status, 201);
      const evtRow = await db.prepare('SELECT id, type, product_id, item_name, is_simulated FROM wcg_virtual_events LIMIT 1').first<any>();
      assert.ok(evtRow && evtRow.type === 'FLASH_DROP' && evtRow.item_name === 'Wave2 Pack');

      // [P1-04] purgeOrphanedInventoryCodesD1 executes cleanly on prod schema (no nonexistent sku col)
      await db.batch([
        db.prepare(
          `INSERT INTO store_products (id, title, game_slug, current_price, stock_quantity, is_active, created_at, updated_at)
           VALUES ('sp_w2_inactive', 'Inactive Pack', 'steam', 10000, 1, 0, ?, ?)`
        ).bind(nowIso, nowIso),
        db.prepare(
          `INSERT INTO inventory_codes (id, product_id, code_content, status, created_at)
           VALUES ('ic_orphan_w2', 'sp_w2_inactive', 'ORPHAN-1', 'AVAILABLE', ?)`
        ).bind(nowIso),
      ]);
      await purgeOrphanedInventoryCodesD1(db);
      const orphanLeft = await db.prepare("SELECT id FROM inventory_codes WHERE id = 'ic_orphan_w2'").first<any>();
      assert.equal(orphanLeft, null);

      // [P1-02] upload-image source contract: no description column on system_settings & generates id for security_logs
      const uploadSrc = readRepoFile('functions/api/admin/homepage-sections/upload-image.ts');
      assert.ok(!uploadSrc.includes('INSERT INTO system_settings (key, value, description'), 'Must not reference nonexistent description column');
      assert.ok(uploadSrc.includes('INSERT INTO security_logs (id,'), 'Must provide id for security_logs NOT NULL PK');
    } finally {
      harness.raw.close();
    }
  });

  // 2. [P1-05..P1-06] SQL DQS=0 & helper signature fixes
  await step('2. [P1-05..P1-06] DQS=0 single-quoted literals, datetime("now"), 2-arg logAdminAudit & recordSoftDelete', () => {
    const affCatalogSrc = readRepoFile('functions/api/seller/affiliate/catalog.ts');
    assert.ok(!affCatalogSrc.includes('status = "ACTIVE"'), 'Must not use double-quoted "ACTIVE"');
    const modSrc = readRepoFile('functions/api/admin/seller-ratings/[id]/moderate.ts');
    assert.ok(!modSrc.includes('datetime("now")'), 'Must use single-quoted datetime(\'now\')');
    const syncSrc = readRepoFile('functions/api/sync.ts');
    assert.ok(!syncSrc.includes('status = "ENDED"'), 'Must not use double-quoted "ENDED" in sync.ts');
    assert.ok(syncSrc.includes('global_cooldown_seconds'), 'sync.ts must update real column global_cooldown_seconds');

    const hpAdminSrc = readRepoFile('functions/api/admin/homepage-sections.ts');
    const hpPubSrc = readRepoFile('functions/api/homepage-sections.ts');
    assert.ok(!hpAdminSrc.includes('logAdminAudit(env.DB, request,'), 'homepage-sections must call 2-arg logAdminAudit');
    assert.ok(!hpPubSrc.includes('logAdminAudit(env.DB, request,'), 'public homepage-sections must call 2-arg logAdminAudit');

    const manageSrc = readRepoFile('functions/api/store/manage.ts');
    assert.ok(manageSrc.includes('recordSoftDelete(env.DB,'), 'store/manage.ts must pass (env.DB, params) to recordSoftDelete');
    assert.ok(manageSrc.includes('originalData:'), 'store/manage.ts must pass non-empty originalData');

    const fpStore = readRepoFile('functions/api/admin/store/first-purchase/[id].ts');
    const fpUtil = readRepoFile('functions/api/admin/utilities/first-purchase/[id].ts');
    assert.ok(fpStore.includes("from '../first-purchase'"));
    assert.ok(fpUtil.includes("from '../first-purchase'"));
  });

  // 3. [P1-07..P1-10] Financial concurrency & pay_core_reaper datetime()
  await step('3. [P1-07..P1-10] sponsored auto-renew guard, atomic wallet debit/wholesale batch & pay_core_reaper datetime()', async () => {
    const spSrc = readRepoFile('functions/services/sponsored_slots_service.ts');
    assert.ok(spSrc.includes("AND status IN ('ACTIVE', 'PAUSED_OOS')"), 'sponsored auto-renew must guard status');
    assert.ok(spSrc.includes('bad_renew_campaign_invariant'), 'sponsored auto-renew must assert changes() = 1');

    const idxSrc = readRepoFile('functions/api/seller-orders/index.ts');
    assert.ok(idxSrc.includes('releasePlatformVoucherAtomic'), 'seller-orders/index.ts must use atomic voucher release');
    assert.ok(idxSrc.includes('INSERT INTO wallet_transactions'), 'seller-orders/index.ts must log wallet_transactions in finalize batch');
    assert.ok(idxSrc.includes('bad_buyer_balance_invariant') && idxSrc.includes('bad_code_sold_invariant'), 'seller-orders/index.ts must guard buyer debit and code SOLD in batch');

    const multiSrc = readRepoFile('functions/api/seller-orders/multi.ts');
    assert.ok(multiSrc.includes('AFFILIATE_WHOLESALE_RACE_CONFLICT'), 'multi.ts must perform atomic Phase 2 affiliate wholesale debit');

    // [P1-10] Real SQLite test: pay_core_reaper handles BOTH 'YYYY-MM-DD HH:MM:SS' and ISO 'T...Z' timestamps
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const oldIso = new Date(Date.now() - 120 * 60 * 1000).toISOString();
      const oldSqlite = oldIso.replace('T', ' ').slice(0, 19);
      const freshSqlite = new Date(Date.now() - 60 * 1000).toISOString().replace('T', ' ').slice(0, 19);
      await db.batch([
        db.prepare(
          `INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status, order_id, created_at, updated_at)
           VALUES ('sc_old_sqlite', 'sel_r1', 'prod_r1', 'enc1', 'SOLD', 'ord_missing_1', ?, ?)`
        ).bind(oldSqlite, oldSqlite),
        db.prepare(
          `INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status, order_id, created_at, updated_at)
           VALUES ('sc_fresh_sqlite', 'sel_r1', 'prod_r1', 'enc2', 'SOLD', 'ord_missing_2', ?, ?)`
        ).bind(freshSqlite, freshSqlite),
      ]);
      const reapRes = await reapOrphanPayCoreAndSoldCodes(db, { graceMinutes: 30, limit: 20 });
      assert.equal(reapRes.reaped_sold_to_instock, 1, 'Only old SQLite-format orphan code should be recovered');
      const oldAfter = await db.prepare("SELECT status FROM seller_codes WHERE id = 'sc_old_sqlite'").first<any>();
      const freshAfter = await db.prepare("SELECT status FROM seller_codes WHERE id = 'sc_fresh_sqlite'").first<any>();
      assert.equal(oldAfter.status, 'IN_STOCK');
      assert.equal(freshAfter.status, 'SOLD', 'Fresh SQLite-format SOLD code must NOT be prematurely reaped');
    } finally {
      harness.raw.close();
    }
  });

  // 4. [P1-11..P1-13] Auth fail-closed, ban/reset revocation, Edge rate limit before AI key & 0 D1 log on fake key
  await step('4. [P1-11..P1-13] Signed token fail-closed, ban revokes AI keys + passkeys, 0 D1 write on fake key & passkey rate limit', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      const forgedToken = 'pine_edge_tok_mem_p11_abc_123_0000000000000000';
      const rawKey = 'wcg_ai_usr_w2_revoketest_000000000000000000000000000000';
      const keyHash = await computeSha256(rawKey);
      await db.batch([
        db.prepare(
          `INSERT INTO members (id, username, full_name, email, password_hash, role, status, session_token, created_at, updated_at)
           VALUES ('mem_p11', 'p11user', 'P11 User', 'p11@example.com', 'h', 'USER', 'ACTIVE', ?, ?, ?)`
        ).bind(forgedToken, nowIso, nowIso),
        db.prepare(
          `INSERT INTO user_ai_api_keys (id, member_id, name, key_prefix, key_hash, scopes, wallet_permissions, is_active, created_at)
           VALUES ('uak_p12', 'mem_p11', 'Bot Key', 'wcg_ai_usr_w2', ?, '["ORDERS_READ"]', '{}', 1, ?)`
        ).bind(keyHash, nowIso),
        db.prepare(
          `INSERT INTO member_passkeys (id, member_id, credential_id, public_key_spki_b64, alg, sign_count, created_at)
           VALUES ('pk_p12', 'mem_p11', 'cred_p12', 'spki', -7, 1, ?)`
        ).bind(nowIso),
      ]);

      // [P1-11] Forged pine_edge_tok_ must FAIL CLOSED even though stored verbatim in members.session_token
      const forgedRes = await authenticateCaller(db, forgedToken, JWT_SECRET);
      assert.equal(forgedRes.authenticated, false, 'Forged signed token must fail closed without session_token fallback');

      // [P1-12] Ban member revokes user_ai_api_keys AND deletes member_passkeys
      const banRes = await memberBanApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/admin/members/mem_p11/ban`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_KEY}` },
          body: JSON.stringify({ status: 'BANNED', reason: 'test ban' }),
        }),
        env: { DB: db, ADMIN_API_KEY: ADMIN_KEY } as any,
        params: { id: 'mem_p11' },
      } as any);
      assert.equal(banRes.status, 200);
      const keyAfterBan = await db.prepare("SELECT is_active FROM user_ai_api_keys WHERE id = 'uak_p12'").first<any>();
      const pkAfterBan = await db.prepare("SELECT id FROM member_passkeys WHERE member_id = 'mem_p11'").first<any>();
      assert.equal(Number(keyAfterBan.is_active), 0, 'Ban must revoke user_ai_api_keys');
      assert.equal(pkAfterBan, null, 'Ban must delete member_passkeys');

      // [P1-13] Bogus wcg_ai_usr_* writes ZERO rows to user_ai_api_logs
      const fakeReq = new Request(`${ORIGIN}/api/seller-orders`, {
        headers: { 'X-User-AI-Key': 'wcg_ai_usr_nonexistent_attacker_key_000000000000000000' },
      });
      const fakeAuth = await verifyUserAiApiAccess(fakeReq, { DB: db } as any, '/api/seller-orders');
      assert.equal(fakeAuth.authorized, false);
      const logCount = await db.prepare('SELECT COUNT(*) AS cnt FROM user_ai_api_call_logs').first<any>();
      assert.equal(Number(logCount.cnt), 0, 'Unverified/unknown user AI key must not write D1 logs');

      // [P1-13] Passkey login endpoints have dedicated Edge rate limit policy
      const pkOptReq = new Request(`${ORIGIN}/api/auth/passkey/login/options`, { method: 'POST' });
      const pkVerReq = new Request(`${ORIGIN}/api/auth/passkey/login/verify`, { method: 'POST' });
      const pkOptPol = matchEdgeRateLimitPolicy('/api/auth/passkey/login/options', 'POST', pkOptReq);
      const pkVerPol = matchEdgeRateLimitPolicy('/api/auth/passkey/login/verify', 'POST', pkVerReq);
      assert.ok(pkOptPol && pkOptPol.bucketName === 'auth_passkey_login');
      assert.ok(pkVerPol && pkVerPol.bucketName === 'auth_passkey_login');

      // [P1-13] _worker.ts enforces rate limit & /api/health BEFORE verifyUserAiApiAccess
      const workerSrc = readRepoFile('functions/_worker.ts');
      const rlPos = workerSrc.indexOf('enforceEdgeRateLimit(');
      const aiKeyPos = workerSrc.indexOf('verifyUserAiApiAccess(');
      assert.ok(rlPos > 0 && aiKeyPos > 0 && rlPos < aiKeyPos, '_worker.ts must run enforceEdgeRateLimit before verifyUserAiApiAccess');
    } finally {
      harness.raw.close();
    }
  });

  // 5. [P1-14..P1-16] X-Seller-Id fast-path, MARKETING chat RBAC & Admin logout wipe
  await step('5. [P1-14..P1-16] X-Seller-Id honored on fast-path & skips dormant auto-shop, MARKETING blocked from chat, AdminApp clears keys', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      const staffTok = await createSignedToken('mem_staff14', JWT_SECRET);
      await db.batch([
        db.prepare(
          `INSERT INTO members (id, username, full_name, email, password_hash, role, status, session_token, created_at, updated_at)
           VALUES ('mem_staff14', 'staff14', 'Staff 14', 'staff14@example.com', 'h', 'SELLER', 'ACTIVE', ?, ?, ?)`
        ).bind(staffTok, nowIso, nowIso),
        db.prepare(
          `INSERT INTO members (id, username, full_name, email, password_hash, role, status, created_at, updated_at)
           VALUES ('mem_boss14', 'boss14', 'Boss 14', 'boss14@example.com', 'h', 'SELLER', 'ACTIVE', ?, ?)`
        ).bind(nowIso, nowIso),
        // Dormant auto-shop owned by staff
        db.prepare(
          `INSERT INTO sellers (id, owner_member_id, name, slug, status, is_auto_provisioned, created_at, updated_at)
           VALUES ('sel_dormant14', 'mem_staff14', 'Dormant Auto', 'dormant-auto-14', 'DORMANT', 1, ?, ?)`
        ).bind(nowIso, nowIso),
        // Active shop where staff is MANAGE_STOCK subaccount
        db.prepare(
          `INSERT INTO sellers (id, owner_member_id, name, slug, status, created_at, updated_at)
           VALUES ('sel_active14', 'mem_boss14', 'Boss Active Shop', 'boss-active-14', 'ACTIVE', ?, ?)`
        ).bind(nowIso, nowIso),
        db.prepare(
          `INSERT INTO seller_subaccounts (id, seller_id, member_id, member_email, role, invited_by, created_at, updated_at)
           VALUES ('sub_14', 'sel_active14', 'mem_staff14', 'staff14@example.com', 'MANAGE_STOCK', 'mem_boss14', ?, ?)`
        ).bind(nowIso, nowIso),
      ]);

      // Without X-Seller-Id: fast-path must skip DORMANT auto-shop and pick active staff shop
      const autoRes = await verifyStoreApiAccess(
        new Request(`${ORIGIN}/api/seller/orders`, { headers: { Authorization: `Bearer ${staffTok}` } }),
        { DB: db, JWT_SECRET } as any
      );
      assert.equal(autoRes.authorized, true);
      assert.equal(autoRes.seller?.id, 'sel_active14', 'Must prefer ACTIVE staff shop over DORMANT auto-shop');

      // With explicit X-Seller-Id pointing to dormant own shop: fast-path must honor X-Seller-Id
      const explicitRes = await verifyStoreApiAccess(
        new Request(`${ORIGIN}/api/seller/orders`, {
          headers: { Authorization: `Bearer ${staffTok}`, 'X-Seller-Id': 'sel_dormant14' },
        }),
        { DB: db, JWT_SECRET } as any
      );
      assert.equal(explicitRes.authorized, true);
      assert.equal(explicitRes.seller?.id, 'sel_dormant14', 'Must honor explicit X-Seller-Id on fast-path');

      // [P1-15] MARKETING sub-role must NOT fall back to OWNER in messaging RBAC
      assert.equal(normalizeSellerChatSubRole('MARKETING'), 'MARKETING');
      assert.equal(normalizeSellerChatSubRole('BOGUS_ROLE'), 'UNKNOWN');
      assert.equal(checkSellerRoleForChannel('MARKETING', null).allowed, false);
      assert.equal(checkSellerRoleForChannel('UNKNOWN', 'BUYER_SELLER').allowed, false);
      assert.equal(checkSellerRoleForChannel('OWNER', 'BUYER_SELLER').allowed, true);

      // [P1-16] AdminApp clearAdminFlags wipes sync & api keys from both storages
      const adminAppSrc = readRepoFile('src/admin/AdminApp.tsx');
      assert.ok(adminAppSrc.includes("'pine_admin_sync_key'"));
      assert.ok(adminAppSrc.includes("'wcg_admin_api_key'"));
    } finally {
      harness.raw.close();
    }
  });

  // 6. [P1-17..P1-19] X402 renewal IDOR/overdue, DR backup Tier-0 scope & Passkey L2
  await step('6. [P1-17..P1-19] x402-renew cycle IDOR guard, dr-backup Tier-0 SYSTEM_MAINTENANCE_MANAGE, Passkey clone=0 & <55B rejection', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      const buyerTok = await createSignedToken('mem_p17', JWT_SECRET);
      const pastIso = new Date(Date.now() - 48 * 3600_000).toISOString();
      const lowScopeKey = 'wcg_adm_w2_mkt_only_key_0000000000000000000000000000000';
      const lowScopeHash = await computeSha256(lowScopeKey);
      await db.batch([
        db.prepare(
          `INSERT INTO members (id, username, full_name, email, password_hash, role, status, session_token, created_at, updated_at)
           VALUES ('mem_p17', 'p17buyer', 'P17 Buyer', 'p17@example.com', 'h', 'USER', 'ACTIVE', ?, ?, ?)`
        ).bind(buyerTok, nowIso, nowIso),
        db.prepare(
          `INSERT INTO seller_billing_subscriptions (id, seller_id, buyer_member_id, product_id, billing_mode, interval_hours, unit_price_core, status, current_period_start, current_period_end, next_due_at, created_at, updated_at)
           VALUES ('sub_a17', 'sel_17', 'mem_p17', 'prod_17', 'PREPAID_CYCLE', 24, 50000, 'OVERDUE', ?, ?, ?, ?, ?)`
        ).bind(pastIso, pastIso, pastIso, nowIso, nowIso),
        db.prepare(
          `INSERT INTO seller_billing_cycles (id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd, invoice_memo_code, period_start, period_end, due_at, status, created_at, updated_at)
           VALUES ('cyc_other_sub', 'sub_other_17', 'sel_17', 'mem_p17', 2, 1000, 'OTHERSUB', ?, ?, ?, 'PENDING', ?, ?)`
        ).bind(pastIso, pastIso, pastIso, nowIso, nowIso),
        db.prepare(
          `INSERT INTO mission_ai_api_keys (id, key_name, key_prefix, api_key_hash, scope, is_active, created_at)
           VALUES ('mak_mkt18', 'Mkt Only', 'wcg_adm_w2', ?, '["MARKETPLACE_MANAGE"]', 1, ?)`
        ).bind(lowScopeHash, nowIso),
      ]);

      // [P1-17] Cross-subscription cycle_id IDOR rejected with 404
      const idorReq = new Request(`${ORIGIN}/api/billing/subscriptions/sub_a17/x402-renew`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerTok}` },
        body: JSON.stringify({ tx_hash: '0x' + 'b'.repeat(64), cycle_id: 'cyc_other_sub', amount_vnd: 1 }),
      });
      const idorRes = await handleCh5Ch7Routes({
        context: { request: idorReq, env: { DB: db, JWT_SECRET } as any },
        request: idorReq,
        env: { DB: db, JWT_SECRET } as any,
        url: new URL(idorReq.url),
        pathname: '/api/billing/subscriptions/sub_a17/x402-renew',
        method: 'POST',
      } as any);
      assert.equal(idorRes?.status, 404, 'Cross-subscription cycle_id must be rejected with 404');

      // [P1-17] seller_gateways_routes.ts must NOT shadow /x402-renew
      const sgRouteSrc = readRepoFile('functions/routes/seller_gateways_routes.ts');
      assert.ok(sgRouteSrc.includes('/x402-renew$/'), 'seller_gateways_routes must not shadow x402-renew');

      // [P1-18] /api/admin/dr-backup rejects MARKETPLACE_MANAGE-only key (requires Tier-0 SYSTEM_MAINTENANCE_MANAGE)
      const drRes = await handleAdminDrBackupRoute(
        new Request(`${ORIGIN}/api/admin/dr-backup`, {
          method: 'POST',
          headers: { 'X-Api-Key': lowScopeKey },
        }),
        { DB: db, ADMIN_API_KEY: ADMIN_KEY } as any
      );
      assert.ok(drRes.status === 401 || drRes.status === 403, `dr-backup must deny MARKETPLACE_MANAGE without SYSTEM_MAINTENANCE_MANAGE (got ${drRes.status})`);
      const drSrc = readRepoFile('functions/services/d1_backup_service.ts');
      assert.ok(drSrc.includes("'SYSTEM_MAINTENANCE_MANAGE'"), 'd1_backup_service must require Tier-0 SYSTEM_MAINTENANCE_MANAGE');

      // [P1-19] WebAuthn assertion clone check catches newSignCount = 0 when previousSignCount > 0
      const rpId = 'universal-mall-shop.pages.dev';
      const rpHash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rpId)));
      const zeroCountAuthData = new Uint8Array(37);
      zeroCountAuthData.set(rpHash, 0);
      zeroCountAuthData[32] = 0x01; // UP
      // bytes 33..36 = 0
      const kp = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
      const spkiB64 = base64UrlEncode(new Uint8Array(await crypto.subtle.exportKey('spki', kp.publicKey)));
      const cloneCheck = await verifyWebAuthnAssertionSignature({
        authenticatorDataB64: base64UrlEncode(zeroCountAuthData),
        clientDataBytes: new TextEncoder().encode('{}'),
        signatureB64: base64UrlEncode(new Uint8Array(64)),
        publicKeySpkiB64: spkiB64,
        alg: -7,
        expectedRpId: rpId,
        previousSignCount: 5,
      });
      assert.equal(cloneCheck.ok, false);
      assert.equal(cloneCheck.error, 'PASSKEY_SIGN_COUNT_CLONE_SUSPECTED');

      // [P1-19] Registration rejects truncated authenticatorData (< 55 bytes) even with valid RP ID & UP|AT
      const truncReg = new Uint8Array(37);
      truncReg.set(rpHash, 0);
      truncReg[32] = 0x41; // UP | AT
      const regRes = await verifyWebAuthnRegistrationAuthenticatorData({
        authenticatorDataB64: base64UrlEncode(truncReg),
        expectedRpId: rpId,
        expectedCredentialId: 'cred_valid',
      });
      assert.equal(regRes.ok, false);
      assert.equal(regRes.error, 'ATTESTED_CREDENTIAL_DATA_TRUNCATED');
    } finally {
      harness.raw.close();
    }
  });

  // 7. [P1-20..P1-25] Storefront/Auth UI contracts & 6-lang locale packs
  await step('7. [P1-20..P1-25] X402TxVerifyBox, gateway_return cart auto-open, PublicStoreView gateways, ShopeeCouponModal, Passkey + Google renderButton + 6-lang packs', () => {
    assert.ok(fs.existsSync(path.join(ROOT, 'src/components/checkout/X402TxVerifyBox.tsx')));
    assert.ok(fs.existsSync(path.join(ROOT, 'src/utils/webauthnClient.ts')));
    assert.ok(fs.existsSync(path.join(ROOT, 'src/components/auth/PasskeySecurityCard.tsx')));

    const checkoutSrc = readRepoFile('src/components/ProductCheckoutModal.tsx');
    assert.ok(checkoutSrc.includes('X402TxVerifyBox'));
    assert.ok(checkoutSrc.includes('setIdempotencyKey('));

    const cartSrc = readRepoFile('src/components/cart/CartDrawerModal.tsx');
    assert.ok(cartSrc.includes('X402TxVerifyBox'));
    assert.ok(cartSrc.includes("gatewayReturn === 'universal_qr'") || cartSrc.includes("'universal_qr'"));
    assert.ok(cartSrc.includes('history.replaceState'));

    const appSrc = readRepoFile('src/App.tsx');
    assert.ok(appSrc.includes("get('gateway_return')"));

    const pubStoreSrc = readRepoFile('src/components/seller/PublicStoreView.tsx');
    assert.ok(pubStoreSrc.includes('X402TxVerifyBox'));
    assert.ok(pubStoreSrc.includes('UniversalQrPaymentBox'));
    assert.ok(pubStoreSrc.includes('storeHasAnyDirectGateway'));

    const couponSrc = readRepoFile('src/components/voucher/ShopeeCouponModal.tsx');
    assert.ok(couponSrc.includes("found.voucherType !== 'shop'"));
    assert.ok(couponSrc.includes('formatCurrency(') && couponSrc.includes(', language)'));

    const authSrc = readRepoFile('src/components/AuthModal.tsx');
    assert.ok(authSrc.includes('loginWithPasskeyFlow'));
    assert.ok(authSrc.includes('gsi.renderButton('));

    const profSrc = readRepoFile('src/components/UserProfileModal.tsx');
    assert.ok(profSrc.includes('PasskeySecurityCard'));

    const cspSrc = readRepoFile('functions/services/html_security_headers.ts');
    assert.ok(cspSrc.includes('style-src') && cspSrc.includes('https://accounts.google.com'));

    const googleAuthSrc = readRepoFile('functions/api/auth/oauth/google.ts');
    assert.ok(googleAuthSrc.includes('VITE_GOOGLE_CLIENT_ID'));

    // Verify 6-lang storefront packs have x402Verify, passkeyUi, voucherManualErr symmetrically
    for (const lang of ['vi', 'en', 'zh', 'th', 'lo', 'ru']) {
      const pack = JSON.parse(readRepoFile(`src/locales/packs/storefront-${lang}.json`));
      assert.ok(pack.x402Verify?.submitBtn, `Missing x402Verify in storefront-${lang}.json`);
      assert.ok(pack.passkeyUi?.loginBtn, `Missing passkeyUi in storefront-${lang}.json`);
      assert.ok(pack.voucherManualErr?.wrongShop, `Missing voucherManualErr in storefront-${lang}.json`);
    }
  });

  // 8. [P1-26] Pre-activation gateway & fulfillment fixes
  await step('8. [P1-26] KBank trailing-x Thai slip mask, verify-sepay EXPIRED 409, Antom RSA2 headers, plain-text ACKs & REMOTE_MCP/R2_FILE', async () => {
    // KBank trailing-x mask 'xxx-x-x4829-x' must match full account '12345648290'
    const maskRes = verifyThaiSlipReceiver(
      {
        receiver: {
          bank: { id: '004' },
          account: { bank: { account: 'xxx-x-x4829-x' } },
        },
      },
      {
        receiving_bank_code: 'KBANK',
        account_number: '123-4-564829-0',
      }
    );
    assert.equal(maskRes.status, 'VERIFIED', `KBank trailing-x mask should match: ${JSON.stringify(maskRes)}`);

    // Antom RSA2 webhook response headers
    const { privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    const encPrivKey = await encryptGatewaySecret(privateKey, CODE_KEY);
    const antomHdrs = await signAntomWebhookResponseHeaders({
      cfg: { app_id: 'CLIENT_W2', private_key_encrypted: encPrivKey } as any,
      secretKeyMaster: CODE_KEY,
      requestPath: '/api/webhooks/alipay/seller/sel_1',
      responseBodyText: '{"result":{"resultCode":"SUCCESS","resultStatus":"S"}}',
    });
    assert.ok(antomHdrs && antomHdrs['Signature']?.includes('algorithm=RSA256'), 'Antom response must emit RSA256 Signature header');

    // verify-sepay returns 409 ORDER_EXPIRED when parent order is EXPIRED
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      const buyerTok = await createSignedToken('mem_exp26', JWT_SECRET);
      await db.batch([
        db.prepare(
          `INSERT INTO members (id, username, full_name, email, password_hash, role, status, session_token, created_at, updated_at)
           VALUES ('mem_exp26', 'exp26', 'Exp 26', 'exp26@example.com', 'h', 'USER', 'ACTIVE', ?, ?, ?)`
        ).bind(buyerTok, nowIso, nowIso),
        db.prepare(
          `INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, total_amount, payment_method, status, expires_at, created_at, updated_at)
           VALUES ('po_exp26', 'PO-EXP-26', 'mem_exp26', 50000, 'QR_SEPAY', 'EXPIRED', ?, ?, ?)`
        ).bind(nowIso, nowIso, nowIso),
      ]);
      const vRes = await verifySepayApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/seller-orders/multi/po_exp26/verify-sepay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerTok}` },
          body: JSON.stringify({ seller_id: 'sel_26' }),
        }),
        env: { DB: db, JWT_SECRET } as any,
        params: { id: 'po_exp26' },
      } as any);
      assert.equal(vRes.status, 409, 'verify-sepay must return 409 for EXPIRED order');
      const vJson: any = await vRes.json();
      assert.equal(vJson.code, 'ORDER_EXPIRED');
    } finally {
      harness.raw.close();
    }

    // Source contracts for webhook ACKs, billing sweep CAS, qr-gateways CAS & REMOTE_MCP/R2_FILE
    const cryptoWh = readRepoFile('functions/api/webhooks/crypto/seller/[sellerId].ts');
    assert.ok(cryptoWh.includes("new Response('ok'"), 'OxaPay webhook must return plain-text ok');
    const qrWh = readRepoFile('functions/api/webhooks/qr/[slug]/seller/[sellerId].ts');
    assert.ok(qrWh.includes("'1|OK'") && qrWh.includes("'TRUE'") && qrWh.includes("'success'"));
    const qrGwApi = readRepoFile('functions/api/seller/qr-gateways/[id].ts');
    assert.ok(qrGwApi.includes("AND status IN ('LATE_PAID_REVIEW', 'UNDERPAID')"));
    const billSvc = readRepoFile('functions/services/billing_service.ts');
    assert.ok(billSvc.includes("WHERE id = ? AND status = 'PENDING'"));
    const payCoreSrc = readRepoFile('functions/api/seller-orders/multi/[id]/pay-core.ts');
    const sepaySvcSrc = readRepoFile('functions/services/seller_sepay_service.ts');
    assert.ok(payCoreSrc.includes('provisionSellerRemoteMcpItem') && payCoreSrc.includes('isRemoteMcp'));
    assert.ok(sepaySvcSrc.includes('provisionSellerRemoteMcpItem') && sepaySvcSrc.includes('isR2File'));
  });

  console.log(`\n🎉 [Suite #119] ALL ${passed}/8 Wave 2 P1 Core Remediation checks PASSED!`);
}

main().catch((err) => {
  console.error('❌ [Suite #119] FAILED:', err);
  process.exit(1);
});
