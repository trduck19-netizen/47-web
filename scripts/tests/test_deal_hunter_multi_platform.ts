/**
 * Suite #63 — Multi-Tier Shopee & TikTok Deal Hunter Engine (Migration 0084)
 * Runs against real production D1 schema (`schema/d1_prod_schema.sql` via `createProdSchemaD1Harness()`)
 * and real Cloudflare Pages Function handlers + Edge Worker (`functions/_worker.ts`).
 *
 * Covers 12 end-to-end checks:
 *  1. Migration 0084 tables, indexes, verify-and-apply-d1-migrations wiring & seeded deals/vouchers
 *  2. Messy copied app text URL extraction + Anti-SSRF blocking (http://, IPs, evil domains, credentials, custom ports, evil redirect hops)
 *  3. Toggling each of the 5 mechanisms ON/OFF in Admin dynamically filters POST /api/deal-hunter/resolve (+ Master Kill-Switch)
 *  4. SKU & Price-Band Guard (45%–135%) filters out 15,000 VND phone-case junk on a 450,000 VND item
 *  5. Sub-shop lifecycle (PENDING -> Admin APPROVE -> live on ?seller_slug= -> Per-Shop Override -> Admin Hot-Lock blocks public tab & seller PUT)
 *  6. P0 Financial Invariant: SELLER_CUSTOM strictly forces core_cashback = false & estimated_cashback_core = 0 & blocks Core minting
 *  7. AES-256-GCM credential encryption (0 raw secrets leaked in SQLite plaintext or GET responses)
 *  8. Webhook postback timingSafeEqualStr signature check (503 unconfigured, 401 bad signature, 201 valid HMAC, 409 duplicate replay)
 *  9. Atomic 2-step APPROVE settlement credits members.balance + wallet_transactions + sellers.available_balance_core + seller_ledger + security_logs & rejects double-settle (409)
 * 10. RBAC Tier-1 DEAL_HUNTER_MANAGE vs Tier-0 DEAL_HUNTER_SETTLE (operational keys blocked 403 from settling Core or enabling auto_settle_postback)
 * 11. 6-locale parity on dealHunter.* (>= 5,551 keys, 0 VI leak on zh/lo/th/ru) & Edge SSR /san-gia + /{en,zh,lo,th,ru}/san-gia (7/7 hreflang + BCP-47)
 * 12. Zero interference with main Mall/Store/Shop search bar & UI structural contracts (React.lazy, table-fixed, AccessibleModalShell, 0 window.confirm, useMemo [t] deps)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { createSignedToken, hashPasswordPBKDF2 } from '../../functions/services/auth_service';
import { computeSha256, hasScope } from '../../functions/services/mission_service';
import { TIER0_RESTRICTED_SCOPES } from '../../src/shared/tier0Scopes';
import { getScopeSecurityTier } from '../../src/shared/apiScopeTiers';
import { generateUserAiApiKey } from '../../functions/services/user_ai_api_service';
import {
  detectInitialLanguage,
  isCanonicalVietnameseOnlyPath,
} from '../../src/context/LanguageContext';
import {
  extractAndResolvePlatformUrl,
  isWithinPriceBand,
  settleDealHunterConversionAtomic,
} from '../../functions/services/deal_hunter_service';

import * as publicConfigApi from '../../functions/api/deal-hunter/config';
import * as publicResolveApi from '../../functions/api/deal-hunter/resolve';
import * as myCashbackApi from '../../functions/api/deal-hunter/my-cashback';
import * as sellerDealHunterApi from '../../functions/api/seller/deal-hunter/index';
import * as sellerOffersApi from '../../functions/api/seller/deal-hunter/offers';
import * as adminSettingsApi from '../../functions/api/admin/deal-hunter/settings';
import * as adminSellersApi from '../../functions/api/admin/deal-hunter/sellers';
import * as adminCatalogApi from '../../functions/api/admin/deal-hunter/catalog';
import * as adminConversionsApi from '../../functions/api/admin/deal-hunter/conversions';
import * as webhookProviderApi from '../../functions/api/webhooks/deal-hunter/[provider]';
import workerEntry from '../../functions/_worker';
import { HOT_QUERIES, classifyPlan } from '../audit-hot-query-plans.mjs';

const REPO_ROOT = process.cwd();
const TEST_JWT_SECRET = 'synthetic_dh63_jwt_secret_key_for_unit_test_001';
const TEST_PEPPER = 'synthetic_dh63_password_pepper_key_001';
const TEST_MASTER_KEY = 'synthetic_dh63_master_admin_api_key_00001';
const TEST_CODE_KEY = 'synthetic_dh63_aes_gcm_code_key_32chars_01';

let passed = 0;
async function step(name: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed += 1;
  console.log(`  ✅ [${passed}] ${name}`);
}

function readRepoUtf8(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8').replace(/\r\n/g, '\n');
}

function collectLeafEntries(
  obj: Record<string, any>,
  prefix = '',
  out: Array<[string, string]> = []
): Array<[string, string]> {
  for (const [k, v] of Object.entries(obj || {})) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      collectLeafEntries(v, next, out);
    } else {
      out.push([next, String(v ?? '')]);
    }
  }
  return out;
}

async function computeHmacSha256Hex(secret: string, bodyText: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(bodyText));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function seedScopedAdminKey(
  sqlite: any,
  id: string,
  rawToken: string,
  scope: string,
  name: string
): Promise<void> {
  const hash = await computeSha256(rawToken);
  sqlite
    .prepare(
      `INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, raw_key, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, '', 1, datetime('now'))`
    )
    .run(id, name, hash, `${rawToken.slice(0, 10)}••••`, scope);
}

async function main(): Promise<void> {
  console.log('=== Suite #63: Multi-Tier Shopee & TikTok Deal Hunter Engine (Migration 0084) ===');
  const { db, raw: sqlite } = createProdSchemaD1Harness();

  // Apply Migration 0084 SQL idempotently on top of schema/d1_prod_schema.sql
  const mig0084Sql = readRepoUtf8('functions/migrations/0084_deal_hunter_multi_platform_v1.sql');
  sqlite.exec(mig0084Sql);
  sqlite
    .prepare(
      `INSERT OR REPLACE INTO system_settings (key, value, updated_at)
       VALUES ('wcg_marketplace_config_v1', '{"platform_wallet_enabled":true}', datetime('now'))`
    )
    .run();

  const mockShortenerFetch: typeof fetch = async (input: any) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (urlStr === 'https://s.shopee.vn/4fSonyShort01') {
      return new Response(null, {
        status: 302,
        headers: {
          Location: 'https://shopee.vn/Sony-WH-CH720N-Wireless-ANC-Headphones-i.88201921.24918273610',
        },
      });
    }
    if (urlStr === 'https://vt.tiktok.com/ZSAnkerShort02') {
      return new Response(null, {
        status: 302,
        headers: {
          Location: 'https://shop.tiktok.com/view/product/1729502938475610293',
        },
      });
    }
    if (urlStr === 'https://s.shopee.vn/EvilHopInternal') {
      return new Response(null, {
        status: 302,
        headers: {
          Location: 'http://127.0.0.1:8080/internal-metadata',
        },
      });
    }
    if (urlStr === 'https://vt.tiktok.com/EvilHopAttackerDomain') {
      return new Response(null, {
        status: 302,
        headers: {
          Location: 'https://evil-phishing.example.org/steal',
        },
      });
    }
    return new Response('Not Found', { status: 404 });
  };

  const baseIndexHtml = readRepoUtf8('index.html');
  const env: any = {
    DB: db,
    JWT_SECRET: TEST_JWT_SECRET,
    PASSWORD_PEPPER: TEST_PEPPER,
    ADMIN_API_KEY: TEST_MASTER_KEY,
    MARKETPLACE_CODE_KEY: TEST_CODE_KEY,
    __DEAL_HUNTER_FETCH: mockShortenerFetch,
    ASSETS: {
      fetch: async () =>
        new Response(baseIndexHtml, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
    },
  };

  // Seed Members (Super Admin, Regular Admin, Buyer, Seller Owner, View-Orders Staff)
  const pwHash = await hashPasswordPBKDF2('DealHunterPass!63', TEST_PEPPER);
  const superToken = await createSignedToken('usr_dh63_super', TEST_JWT_SECRET);
  const adminToken = await createSignedToken('usr_dh63_admin', TEST_JWT_SECRET);
  const buyerToken = await createSignedToken('usr_dh63_buyer', TEST_JWT_SECRET);
  const sellerToken = await createSignedToken('usr_dh63_seller', TEST_JWT_SECRET);
  const staffViewToken = await createSignedToken('usr_dh63_staff_view', TEST_JWT_SECRET);

  const seedMemberStmt = sqlite.prepare(
    `INSERT INTO members (id, username, full_name, display_name, email, role, status, balance, password_hash, session_token, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, datetime('now'))`
  );
  seedMemberStmt.run('usr_dh63_super', 'dh63_super', 'Super 63', 'Super 63', 'super63@example.com', 'SUPER_ADMIN', 0, pwHash, superToken);
  seedMemberStmt.run('usr_dh63_admin', 'dh63_admin', 'Admin 63', 'Admin 63', 'admin63@example.com', 'ADMIN', 0, pwHash, adminToken);
  seedMemberStmt.run('usr_dh63_buyer', 'dh63_buyer', 'Buyer 63', 'Buyer 63', 'buyer63@example.com', 'MEMBER', 100000, pwHash, buyerToken);
  seedMemberStmt.run('usr_dh63_seller', 'dh63_seller', 'Seller 63', 'Seller 63', 'seller63@example.com', 'MEMBER', 50000, pwHash, sellerToken);
  seedMemberStmt.run('usr_dh63_staff_view', 'dh63_staff', 'Staff 63', 'Staff 63', 'staff63@example.com', 'MEMBER', 0, pwHash, staffViewToken);

  // Seed Active Sub-Shop + Internal Matching Product
  sqlite
    .prepare(
      `INSERT INTO sellers (
         id, owner_member_id, name, slug, status, reputation_score,
         pending_balance_core, available_balance_core, withdrawn_balance_core, created_at, updated_at
       ) VALUES (?, ?, ?, ?, 'ACTIVE', 98, 0, 25000, 0, datetime('now'), datetime('now'))`
    )
    .run('sel_dh63_audio', 'usr_dh63_seller', 'Audio Flagship SubShop', 'audio-flagship-dh63');

  sqlite
    .prepare(
      `INSERT INTO seller_subaccounts (id, seller_id, member_id, member_email, role, invited_by, created_at, updated_at)
       VALUES ('sub_dh63_view', 'sel_dh63_audio', 'usr_dh63_staff_view', 'staff63@example.com', 'VIEW_ORDERS', 'usr_dh63_seller', datetime('now'), datetime('now'))`
    )
    .run();

  sqlite
    .prepare(
      `INSERT INTO seller_products (
         id, seller_id, game_slug, game_name, name, description, category_name, product_type, fulfillment_mode,
         price_core, original_price_core, stock_quantity, cover_url, status, is_paused, created_at, updated_at
       ) VALUES (
         'sprod_dh63_sony', 'sel_dh63_audio', 'physical-electronics', 'Electronics',
         'Sony WH-CH720N Wireless ANC Headphones Ch\u00ednh H\u00e3ng',
         'Tai nghe ch\u1ed1ng \u1ed3n ch\u1ee7 \u0111\u1ed9ng b\u1ea3o h\u00e0nh 12 th\u00e1ng',
         'electronics', 'physical', 'PHYSICAL_SHIP',
         1890000, 2990000, 12, '/package-placeholder.svg', 'APPROVED', 0, datetime('now'), datetime('now')
       )`
    )
    .run();

  // Seed Scoped Admin API Keys (Tier-1 Manage vs Tier-0 Settle)
  const tier1ManageKey = 'dh_test_key_tier1_manage_only_0000000001';
  const tier1OpsBundleKey = 'dh_test_key_bundle_full_ops_000000000002';
  const tier0SettleKey = 'dh_test_key_tier0_settle_only_0000000003';
  await seedScopedAdminKey(sqlite, 'ak_dh63_manage', tier1ManageKey, 'DEAL_HUNTER_MANAGE', 'DH Tier-1 Manage');
  await seedScopedAdminKey(sqlite, 'ak_dh63_ops', tier1OpsBundleKey, 'BUNDLE_FULL_OPERATIONS', 'DH Full Ops Bundle');
  await seedScopedAdminKey(sqlite, 'ak_dh63_settle', tier0SettleKey, 'DEAL_HUNTER_SETTLE', 'DH Tier-0 Settle');

  // ---------------------------------------------------------------------------
  // 1. Migration 0084 Tables, Indexes, Migration Script Wiring & Seeded Data
  // ---------------------------------------------------------------------------
  await step('Check 1: Migration 0084 creates all 6 tables, 9 indexes, migration script wiring, 4 providers & seeded deals/vouchers', () => {
    const expectedTables = [
      'deal_hunter_providers',
      'seller_deal_hunter_configs',
      'deal_hunter_curated_offers',
      'deal_hunter_vouchers',
      'deal_hunter_clicks',
      'deal_hunter_conversions',
    ];
    for (const tbl of expectedTables) {
      const row = sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(tbl) as any;
      assert.equal(row?.name, tbl, `Missing table ${tbl} in D1 schema`);
    }

    const providers = sqlite
      .prepare('SELECT provider_id, enabled FROM deal_hunter_providers ORDER BY provider_id ASC')
      .all() as any[];
    assert.equal(providers.length, 4);
    const d1Cat = providers.find((p) => p.provider_id === 'D1_CATALOG');
    assert.equal(Number(d1Cat?.enabled), 1, 'D1_CATALOG must be enabled=1 out-of-the-box');

    const offerCount = (sqlite.prepare('SELECT COUNT(*) AS cnt FROM deal_hunter_curated_offers WHERE scope_seller_id IS NULL').get() as any)?.cnt;
    const voucherCount = (sqlite.prepare('SELECT COUNT(*) AS cnt FROM deal_hunter_vouchers WHERE scope_seller_id IS NULL').get() as any)?.cnt;
    assert.ok(Number(offerCount) >= 6, `Expected >= 6 seeded curated offers, got ${offerCount}`);
    assert.ok(Number(voucherCount) >= 4, `Expected >= 4 seeded vouchers, got ${voucherCount}`);

    const migScriptSrc = readRepoUtf8('scripts/verify-and-apply-d1-migrations.mjs');
    assert.ok(migScriptSrc.includes('0084_deal_hunter_multi_platform_v1'), 'verify-and-apply-d1-migrations.mjs must include 0084');
    assert.ok(migScriptSrc.includes('has_0084'), 'verify-and-apply-d1-migrations.mjs must verify has_0084');

    const prodSchemaSrc = readRepoUtf8('schema/d1_prod_schema.sql');
    for (const tbl of expectedTables) {
      assert.ok(prodSchemaSrc.includes(tbl), `schema/d1_prod_schema.sql must include ${tbl}`);
    }
  });

  // ---------------------------------------------------------------------------
  // 2. Messy App Text URL Extraction & Strict Anti-SSRF Blocking
  // ---------------------------------------------------------------------------
  await step('Check 2: Messy copied app text extraction + shortener unshortening + strict Anti-SSRF blocking on input & redirect hops', async () => {
    const messyShopee =
      '🔥 Si\u00eau sale ch\u00ednh h\u00e3ng tai nghe Sony WH-CH720N gi\u1ea3m s\u00e2u ch\u1ec9 h\u00f4m nay! Xem ngay t\u1ea1i: https://s.shopee.vn/4fSonyShort01 nh\u00e9 c\u1ea3 nh\u00e0 \u01a1i!';
    const parsedShopee = await extractAndResolvePlatformUrl(messyShopee, mockShortenerFetch);
    assert.equal(parsedShopee.platform, 'SHOPEE');
    assert.equal(parsedShopee.redirect_hops, 1);
    assert.equal(parsedShopee.external_shop_id, '88201921');
    assert.equal(parsedShopee.external_item_id, '24918273610');
    assert.ok(parsedShopee.extracted_keywords.includes('sony'));

    const messyTikTok = 'Ch\u1ed1t \u0111\u01a1n s\u1ea1c d\u1ef1 ph\u00f2ng Anker MagGo Qi2 tr\u00ean TikTok Shop https://vt.tiktok.com/ZSAnkerShort02 c\u1ef1c h\u1eddi!';
    const parsedTikTok = await extractAndResolvePlatformUrl(messyTikTok, mockShortenerFetch);
    assert.equal(parsedTikTok.platform, 'TIKTOK');
    assert.equal(parsedTikTok.external_item_id, '1729502938475610293');

    const maliciousInputs = [
      'http://shopee.vn/Sony-WH-CH720N-i.88201921.24918273610', // Non-HTTPS
      'https://127.0.0.1/admin', // Loopback IPv4
      'https://169.254.169.254/latest/meta-data/', // Cloud metadata IP
      'https://[::1]/secret', // IPv6 loopback
      'https://shopee.vn.evil.attacker.com/product/1/2', // Subdomain spoofing
      'https://admin:secret@shopee.vn/product/1/2', // Embedded credentials
      'https://shopee.vn:8443/product/1/2', // Non-standard port
      'Check out https://s.shopee.vn/EvilHopInternal right now', // Redirect hop -> 127.0.0.1
      'Check out https://vt.tiktok.com/EvilHopAttackerDomain', // Redirect hop -> evil domain
    ];

    for (const badText of maliciousInputs) {
      const res = await publicResolveApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/deal-hunter/resolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
          body: JSON.stringify({ input_text: badText }),
        }),
        env,
      } as any);
      assert.equal(res.status, 400, `Expected 400 Anti-SSRF block for input: ${badText} (got ${res.status})`);
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Dynamic 5-Mechanism Admin Toggles + Master Kill-Switch
  // ---------------------------------------------------------------------------
  await step('Check 3: Toggling each of the 5 mechanisms ON/OFF in Admin dynamically filters POST /api/deal-hunter/resolve', async () => {
    const sonyMessyInput =
      'M\u00ecnh v\u1eeba t\u00ecm th\u1ea5y tai nghe Sony WH-CH720N ch\u00ednh h\u00e3ng tr\u00ean Shopee: https://s.shopee.vn/4fSonyShort01';

    // Baseline: All 5 mechanisms ON -> all 5 outputs populated
    const baseRes = await publicResolveApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/deal-hunter/resolve', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.11',
          Authorization: `Bearer ${buyerToken}`,
        },
        body: JSON.stringify({ input_text: sonyMessyInput }),
      }),
      env,
    } as any);
    assert.equal(baseRes.status, 200);
    const baseData: any = await baseRes.json();
    assert.equal(baseData.success, true);
    assert.ok(baseData.internal_matches.length >= 1, 'Expected internal shop match when internal_shop_match=ON');
    assert.ok(baseData.cross_platform_offers.length >= 1, 'Expected cross-platform offer when cross_platform_compare=ON');
    assert.ok(baseData.source_offer?.estimated_cashback_core > 0, 'Expected >0 estimated Core cashback when core_cashback=ON');
    assert.ok(baseData.matched_vouchers.length >= 1, 'Expected matched vouchers when hidden_vouchers=ON');
    assert.ok(baseData.video_live_deals.length >= 1, 'Expected video/live deals when video_live_deals=ON');

    const toggleChecks: Array<{
      key:
        | 'internal_shop_match'
        | 'cross_platform_compare'
        | 'core_cashback'
        | 'hidden_vouchers'
        | 'video_live_deals';
      assertOff: (d: any) => void;
    }> = [
      {
        key: 'internal_shop_match',
        assertOff: (d) => {
          assert.equal(d.effective_mechanisms.internal_shop_match, false);
          assert.equal(d.internal_matches.length, 0);
        },
      },
      {
        key: 'cross_platform_compare',
        assertOff: (d) => {
          assert.equal(d.effective_mechanisms.cross_platform_compare, false);
          assert.equal(d.cross_platform_offers.length, 0);
        },
      },
      {
        key: 'core_cashback',
        assertOff: (d) => {
          assert.equal(d.effective_mechanisms.core_cashback, false);
          assert.equal(d.source_offer?.estimated_cashback_core ?? 0, 0);
          for (const c of d.cross_platform_offers || []) {
            assert.equal(c.estimated_cashback_core, 0);
          }
        },
      },
      {
        key: 'hidden_vouchers',
        assertOff: (d) => {
          assert.equal(d.effective_mechanisms.hidden_vouchers, false);
          assert.equal(d.matched_vouchers.length, 0);
        },
      },
      {
        key: 'video_live_deals',
        assertOff: (d) => {
          assert.equal(d.effective_mechanisms.video_live_deals, false);
          assert.equal(d.video_live_deals.length, 0);
        },
      },
    ];

    for (const tc of toggleChecks) {
      // Turn single mechanism OFF
      const offPut = await adminSettingsApi.onRequestPut({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
          body: JSON.stringify({ mechanisms: { [tc.key]: false } }),
        }),
        env,
      } as any);
      assert.equal(offPut.status, 200);

      const checkRes = await publicResolveApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/deal-hunter/resolve', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'CF-Connecting-IP': '203.0.113.12',
            Authorization: `Bearer ${buyerToken}`,
          },
          body: JSON.stringify({ input_text: sonyMessyInput }),
        }),
        env,
      } as any);
      assert.equal(checkRes.status, 200);
      const checkJson: any = await checkRes.json();
      tc.assertOff(checkJson);

      // Restore ON
      const onPut = await adminSettingsApi.onRequestPut({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
          body: JSON.stringify({ mechanisms: { [tc.key]: true } }),
        }),
        env,
      } as any);
      assert.equal(onPut.status, 200);
    }

    // Master kill-switch instant disable & restore
    await adminSettingsApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
        body: JSON.stringify({ master_enabled: false }),
      }),
      env,
    } as any);
    const cfgOffRes = await publicConfigApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/deal-hunter/config', {
        headers: { 'CF-Connecting-IP': '203.0.113.13' },
      }),
      env,
    } as any);
    const cfgOffJson: any = await cfgOffRes.json();
    assert.equal(cfgOffJson.surface_enabled, false);

    await adminSettingsApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
        body: JSON.stringify({ master_enabled: true }),
      }),
      env,
    } as any);
  });

  // ---------------------------------------------------------------------------
  // 4. SKU & Price-Band Guard (45%–135%) Eliminates Cheap Accessory Junk
  // ---------------------------------------------------------------------------
  await step('Check 4: SKU & Price-Band Guard (45%–135%) filters out 15,000 VND phone-case/silicone cover junk on a 450,000 VND item', async () => {
    assert.equal(isWithinPriceBand(15000, 450000), false, '15,000 VND accessory on 450,000 VND product must be rejected');
    assert.equal(isWithinPriceBand(202500, 450000), true, 'Exact 45% boundary must pass');
    assert.equal(isWithinPriceBand(607500, 450000), true, 'Exact 135% boundary must pass');
    assert.equal(isWithinPriceBand(620000, 450000), false, '>135% bundle outlier must be rejected');

    // Seed 450,000 VND Soundcore R50i NC source offer + 390,000 VND valid TikTok deal + 15,000 VND silicone case junk via Admin Catalog API
    const createOffer = async (payload: Record<string, any>) => {
      const r = await adminCatalogApi.onRequestPost({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/catalog', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
          body: JSON.stringify({ entity_type: 'offer', ...payload }),
        }),
        env,
      } as any);
      assert.ok(r.status === 200 || r.status === 201);
    };

    await createOffer({
      platform: 'SHOPEE',
      external_shop_id: '99110022',
      external_item_id: '7744556611',
      title: 'Tai nghe Bluetooth Soundcore R50i NC Ch\u1ed1ng \u1ed2n Ch\u00ednh H\u00e3ng',
      normalized_keywords: 'tai nghe bluetooth soundcore r50i nc chong on',
      listed_price_vnd: 450000,
      original_price_vnd: 590000,
      shop_name: 'Soundcore VN Mall',
      is_mall: true,
      commission_pct: 8,
      target_url: 'https://shopee.vn/Tai-nghe-Bluetooth-Soundcore-R50i-NC-i.99110022.7744556611',
    });

    await createOffer({
      platform: 'TIKTOK',
      external_shop_id: '88001122',
      external_item_id: '1729998887776665551',
      title: 'Tai nghe Bluetooth Soundcore R50i NC Official TikTok Mall',
      normalized_keywords: 'tai nghe bluetooth soundcore r50i nc chong on',
      listed_price_vnd: 390000,
      original_price_vnd: 590000,
      shop_name: 'Soundcore TikTok Flagship',
      is_mall: true,
      commission_pct: 9,
      target_url: 'https://shop.tiktok.com/view/product/1729998887776665551',
    });

    await createOffer({
      platform: 'TIKTOK',
      external_shop_id: '88009999',
      external_item_id: '1729998887770000015',
      title: '\u1ed0p silicon bao case tai nghe Bluetooth Soundcore R50i NC ch\u1ed1ng s\u1ed1c',
      normalized_keywords: 'op silicon case tai nghe bluetooth soundcore r50i nc chong on',
      listed_price_vnd: 15000,
      original_price_vnd: 30000,
      shop_name: 'Ph\u1ee5 Ki\u1ec7n Gi\u00e1 S\u1ec9 15K',
      is_mall: false,
      commission_pct: 10,
      target_url: 'https://shop.tiktok.com/view/product/1729998887770000015',
    });

    const res = await publicResolveApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/deal-hunter/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.14' },
        body: JSON.stringify({
          input_text: 'https://shopee.vn/Tai-nghe-Bluetooth-Soundcore-R50i-NC-i.99110022.7744556611',
        }),
      }),
      env,
    } as any);
    assert.equal(res.status, 200);
    const data: any = await res.json();
    assert.equal(data.source_offer?.listed_price_vnd, 450000);
    const allPrices = (data.cross_platform_offers || []).map((o: any) => o.listed_price_vnd);
    assert.ok(allPrices.includes(390000), 'Valid 390,000 VND cross-platform SKU must be included');
    assert.ok(!allPrices.includes(15000), '15,000 VND phone/earbud case junk MUST be filtered out by 45%–135% guard');
  });

  // ---------------------------------------------------------------------------
  // 5. Sub-Shop Lifecycle: PENDING -> APPROVE -> Per-Shop Override -> Hot-Lock
  // ---------------------------------------------------------------------------
  await step('Check 5: Sub-shop lifecycle (PENDING -> Admin APPROVE -> live on ?seller_slug= -> Per-Shop Override -> Hot-Lock blocks public tab & seller PUT)', async () => {
    // VIEW_ORDERS staff cannot mutate Seller Deal Hunter config
    const staffDenied = await sellerDealHunterApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/deal-hunter', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staffViewToken}` },
        body: JSON.stringify({ enabled: true }),
      }),
      env,
    } as any);
    assert.equal(staffDenied.status, 403);

    // Seller OWNER enables tab -> starts PENDING (not live yet because require_seller_approval=true)
    const enableRes = await sellerDealHunterApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/deal-hunter', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
        body: JSON.stringify({ enabled: true, credential_mode: 'PLATFORM_POOL' }),
      }),
      env,
    } as any);
    assert.equal(enableRes.status, 200);
    const enableJson: any = await enableRes.json();
    assert.equal(enableJson.config.approval_status, 'PENDING');
    assert.equal(enableJson.config.surface_enabled, false);

    // Public ?seller_slug= while PENDING -> surface_enabled: false
    const pubPendingRes = await publicConfigApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/deal-hunter/config?seller_slug=audio-flagship-dh63', {
        headers: { 'CF-Connecting-IP': '203.0.113.15' },
      }),
      env,
    } as any);
    assert.equal(((await pubPendingRes.json()) as any).surface_enabled, false);

    // Seller adds a shop-scoped curated offer
    const addOfferRes = await sellerOffersApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/deal-hunter/offers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
        body: JSON.stringify({
          entity_type: 'offer',
          platform: 'TIKTOK',
          title: 'Sony WH-CH720N Audio Flagship Exclusive Live Deal',
          normalized_keywords: 'sony wh ch720n wireless anc headphones bluetooth',
          listed_price_vnd: 1950000,
          original_price_vnd: 2990000,
          shop_name: 'Audio Flagship TikTok',
          target_url: 'https://shop.tiktok.com/view/product/1729481928374659999',
          video_live_deal_url: 'https://www.tiktok.com/@audioflagship/video/7391827364519289999',
          video_live_discount_vnd: 100000,
        }),
      }),
      env,
    } as any);
    assert.ok(addOfferRes.status === 200 || addOfferRes.status === 201);

    // Admin APPROVES sub-shop
    const approveRes = await adminSellersApi.onRequestPatch({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/sellers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
        body: JSON.stringify({ seller_id: 'sel_dh63_audio', action: 'approve' }),
      }),
      env,
    } as any);
    assert.equal(approveRes.status, 200);

    // Public ?seller_slug= is NOW LIVE!
    const pubLiveRes = await publicConfigApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/deal-hunter/config?seller_slug=audio-flagship-dh63', {
        headers: { 'CF-Connecting-IP': '203.0.113.16' },
      }),
      env,
    } as any);
    const pubLiveJson: any = await pubLiveRes.json();
    assert.equal(pubLiveJson.surface_enabled, true);

    // Admin Per-Shop Override: force video_live_deals = false for this shop only
    const ovRes = await adminSellersApi.onRequestPatch({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/sellers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
        body: JSON.stringify({
          seller_id: 'sel_dh63_audio',
          action: 'override',
          admin_override: { video_live_deals: false },
        }),
      }),
      env,
    } as any);
    assert.equal(ovRes.status, 200);

    const sellerAfterOv = await sellerDealHunterApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/deal-hunter', {
        headers: { Authorization: `Bearer ${sellerToken}` },
      }),
      env,
    } as any);
    const sellerAfterOvJson: any = await sellerAfterOv.json();
    assert.equal(sellerAfterOvJson.config.admin_locked_mechanisms.video_live_deals, true);
    assert.equal(sellerAfterOvJson.config.effective_mechanisms.video_live_deals, false);

    // Clear override
    await adminSellersApi.onRequestPatch({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/sellers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
        body: JSON.stringify({ seller_id: 'sel_dh63_audio', action: 'override', clear_admin_override: true }),
      }),
      env,
    } as any);

    // Admin HOT-LOCKS sub-shop -> blocks both public tab AND seller PUT / offers POST
    const lockRes = await adminSellersApi.onRequestPatch({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/sellers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
        body: JSON.stringify({
          seller_id: 'sel_dh63_audio',
          action: 'lock',
          lock_reason: 'Detected mismatched product link',
        }),
      }),
      env,
    } as any);
    assert.equal(lockRes.status, 200);

    const pubLockedRes = await publicConfigApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/deal-hunter/config?seller_slug=audio-flagship-dh63', {
        headers: { 'CF-Connecting-IP': '203.0.113.17' },
      }),
      env,
    } as any);
    assert.equal(((await pubLockedRes.json()) as any).surface_enabled, false);

    const sellerPutWhileLocked = await sellerDealHunterApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/deal-hunter', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
        body: JSON.stringify({ enabled: true }),
      }),
      env,
    } as any);
    assert.equal(sellerPutWhileLocked.status, 403);
    assert.equal(((await sellerPutWhileLocked.json()) as any).code, 'SELLER_DEAL_HUNTER_LOCKED');

    // Admin UNLOCKS sub-shop for subsequent checks
    const unlockRes = await adminSellersApi.onRequestPatch({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/sellers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
        body: JSON.stringify({ seller_id: 'sel_dh63_audio', action: 'unlock' }),
      }),
      env,
    } as any);
    assert.equal(unlockRes.status, 200);
  });

  // ---------------------------------------------------------------------------
  // 6 & 7. P0 Financial Invariant (SELLER_CUSTOM -> 0 Core Cashback) + AES-256-GCM Zero Raw Leak
  // ---------------------------------------------------------------------------
  const SELLER_CANARY_SECRET = 'CANARY_SELLER_AT_SECRET_998877665544';
  const ADMIN_CANARY_SECRET = 'CANARY_ADMIN_AT_SECRET_112233445566';
  const WEBHOOK_POSTBACK_SECRET = 'postback_hmac_secret_dh63_verified_990011';

  await step('Check 6: P0 financial invariant — SELLER_CUSTOM forces core_cashback=false, estimated_cashback_core=0 & blocks Core minting (409)', async () => {
    // Switch Seller to SELLER_CUSTOM with canary secret
    const customPut = await sellerDealHunterApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/deal-hunter', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
        body: JSON.stringify({
          enabled: true,
          credential_mode: 'SELLER_CUSTOM',
          mech_core_cashback: true, // Attempt to force ON — server must force OFF!
          custom_credentials: {
            accesstrade_api_key: SELLER_CANARY_SECRET,
            utm_source: 'audio_kol_vn',
            shopee_affiliate_id: 'sp_aff_77889900',
          },
        }),
      }),
      env,
    } as any);
    assert.equal(customPut.status, 200);

    // Resolve inside SELLER_CUSTOM sub-shop forces core_cashback = false & estimated_cashback_core = 0
    const customResolveRes = await publicResolveApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/deal-hunter/resolve', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.18',
          Authorization: `Bearer ${buyerToken}`,
        },
        body: JSON.stringify({
          input_text: 'https://shopee.vn/Sony-WH-CH720N-Wireless-ANC-Headphones-i.88201921.24918273610',
          seller_slug: 'audio-flagship-dh63',
        }),
      }),
      env,
    } as any);
    assert.equal(customResolveRes.status, 200);
    const customResolveJson: any = await customResolveRes.json();
    assert.equal(customResolveJson.credential_mode, 'SELLER_CUSTOM');
    assert.equal(customResolveJson.effective_mechanisms.core_cashback, false);
    assert.equal(customResolveJson.source_offer?.estimated_cashback_core ?? 0, 0);
    for (const c of customResolveJson.cross_platform_offers || []) {
      assert.equal(c.estimated_cashback_core, 0);
    }

    // Even if a tampered SELLER_CUSTOM conversion has buyer_cashback_core > 0, atomic settle rejects 409
    sqlite
      .prepare(
        `INSERT INTO deal_hunter_conversions (
           id, provider, external_order_id, click_code, buyer_member_id, context_seller_id,
           credential_mode, order_amount_vnd, gross_commission_vnd,
           platform_share_core, seller_commission_core, buyer_cashback_core,
           status, created_at, updated_at
         ) VALUES (
           'dhconv_tampered_custom', 'ACCESSTRADE', 'ORD_TAMPER_CUSTOM_01', ?, 'usr_dh63_buyer', 'sel_dh63_audio',
           'SELLER_CUSTOM', 2000000, 100000, 0, 0, 50000, 'PENDING', datetime('now'), datetime('now')
         )`
      )
      .run(customResolveJson.click_code);

    const tamperOutcome = await settleDealHunterConversionAtomic(
      db,
      'dhconv_tampered_custom',
      'APPROVE',
      'SUPER_ADMIN'
    );
    assert.equal(tamperOutcome.ok, false);
    assert.equal(tamperOutcome.statusCode, 409);
    assert.equal(tamperOutcome.code, 'SELLER_CUSTOM_CASHBACK_FORBIDDEN');
    sqlite.prepare("DELETE FROM deal_hunter_conversions WHERE id = 'dhconv_tampered_custom'").run();
  });

  await step('Check 7: AES-256-GCM credential encryption — 0 raw secrets in SQLite ciphertext or any GET endpoint', async () => {
    // Save Admin ACCESSTRADE provider credentials (using Tier-0 key because postback_secret is set)
    const adminProvPut = await adminSettingsApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier0SettleKey },
        body: JSON.stringify({
          provider: {
            provider_id: 'ACCESSTRADE',
            enabled: true,
            commission_default_pct: 8,
            credentials: {
              api_key: ADMIN_CANARY_SECRET,
              utm_source: 'universal_mall_pool',
              postback_secret: WEBHOOK_POSTBACK_SECRET,
            },
          },
        }),
      }),
      env,
    } as any);
    assert.equal(adminProvPut.status, 200);

    // Raw SQLite ciphertexts must NOT contain plaintext canary secrets
    const rawSellerCipher = (
      sqlite
        .prepare('SELECT encrypted_credentials_json FROM seller_deal_hunter_configs WHERE seller_id = ?')
        .get('sel_dh63_audio') as any
    )?.encrypted_credentials_json;
    const rawAdminCipher = (
      sqlite
        .prepare("SELECT encrypted_credentials_json FROM deal_hunter_providers WHERE provider_id = 'ACCESSTRADE'")
        .get() as any
    )?.encrypted_credentials_json;
    assert.ok(rawSellerCipher && !String(rawSellerCipher).includes(SELLER_CANARY_SECRET));
    assert.ok(rawAdminCipher && !String(rawAdminCipher).includes(ADMIN_CANARY_SECRET));
    assert.ok(!String(rawAdminCipher).includes(WEBHOOK_POSTBACK_SECRET));

    // Zero raw secret leak across all GET endpoints
    const sellerGetText = await (
      await sellerDealHunterApi.onRequestGet({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/deal-hunter', {
          headers: { Authorization: `Bearer ${sellerToken}` },
        }),
        env,
      } as any)
    ).text();
    const adminSettingsGetText = await (
      await adminSettingsApi.onRequestGet({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/settings', {
          headers: { 'X-Api-Key': tier1ManageKey },
        }),
        env,
      } as any)
    ).text();
    const adminSellersGetText = await (
      await adminSellersApi.onRequestGet({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/sellers', {
          headers: { 'X-Api-Key': tier1ManageKey },
        }),
        env,
      } as any)
    ).text();

    for (const bodyText of [sellerGetText, adminSettingsGetText, adminSellersGetText]) {
      assert.equal(bodyText.includes(SELLER_CANARY_SECRET), false, 'Leaked SELLER_CANARY_SECRET in GET response');
      assert.equal(bodyText.includes(ADMIN_CANARY_SECRET), false, 'Leaked ADMIN_CANARY_SECRET in GET response');
      assert.equal(bodyText.includes(WEBHOOK_POSTBACK_SECRET), false, 'Leaked WEBHOOK_POSTBACK_SECRET in GET response');
    }

    // Switch sub-shop back to PLATFORM_POOL for Check 9 2-step Core cashback settlement
    const poolPut = await sellerDealHunterApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/deal-hunter', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
        body: JSON.stringify({
          enabled: true,
          credential_mode: 'PLATFORM_POOL',
          mech_core_cashback: true,
        }),
      }),
      env,
    } as any);
    assert.equal(poolPut.status, 200);
  });

  // ---------------------------------------------------------------------------
  // 8. Webhook Postback Signature Verification (timingSafeEqualStr)
  // ---------------------------------------------------------------------------
  await step('Check 8: Webhook timingSafeEqualStr blocks unconfigured (503), rejects bad signature (401), records valid HMAC (201) & blocks duplicate (409)', async () => {
    // Unconfigured provider (with signature header present) -> 503 fail-closed
    const unconfRes = await webhookProviderApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/deal-hunter/tiktok_partner', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.19',
          'X-Webhook-Secret': 'probe_secret_for_unconfigured_provider',
        },
        body: JSON.stringify({ external_order_id: 'TT_ORD_01', gross_commission_vnd: 20000 }),
      }),
      params: { provider: 'tiktok_partner' },
      env,
    } as any);
    assert.equal(unconfRes.status, 503);

    // Bad signature on configured ACCESSTRADE -> 401
    const badSigRes = await webhookProviderApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/deal-hunter/accesstrade', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.19',
          'X-Webhook-Secret': 'wrong_secret_attempt_123456',
        },
        body: JSON.stringify({ external_order_id: 'AT_ORD_BAD', gross_commission_vnd: 20000 }),
      }),
      params: { provider: 'accesstrade' },
      env,
    } as any);
    assert.equal(badSigRes.status, 401);

    // Valid HMAC-SHA256 postback -> 201 PENDING
    const validPayload = JSON.stringify({
      external_order_id: 'AT_ORD_VALID_001',
      order_amount_vnd: 1500000,
      gross_commission_vnd: 60000,
    });
    const validHmac = await computeHmacSha256Hex(WEBHOOK_POSTBACK_SECRET, validPayload);
    const okHookRes = await webhookProviderApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/deal-hunter/accesstrade', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.19',
          'X-Signature-Hmac256': validHmac,
        },
        body: validPayload,
      }),
      params: { provider: 'accesstrade' },
      env,
    } as any);
    assert.ok(okHookRes.status === 200 || okHookRes.status === 201);

    // Replay same (provider, external_order_id) -> 409 duplicate guard
    const dupHookRes = await webhookProviderApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/deal-hunter/accesstrade', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.19',
          'X-Signature-Hmac256': validHmac,
        },
        body: validPayload,
      }),
      params: { provider: 'accesstrade' },
      env,
    } as any);
    assert.equal(dupHookRes.status, 409);
  });

  // ---------------------------------------------------------------------------
  // 9 & 10. RBAC Tier-1 vs Tier-0 + Atomic 2-Step Settlement (db.batch())
  // ---------------------------------------------------------------------------
  let settleConvId = '';
  await step('Check 9: Atomic 2-step APPROVE settlement credits members.balance + wallet_transactions + sellers.available_balance_core + seller_ledger + security_logs & rejects double-settle 409', async () => {
    // Buyer resolves link inside PLATFORM_POOL sub-shop -> records click_code
    const poolResolveRes = await publicResolveApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/deal-hunter/resolve', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.20',
          Authorization: `Bearer ${buyerToken}`,
        },
        body: JSON.stringify({
          input_text: 'https://shopee.vn/Sony-WH-CH720N-Wireless-ANC-Headphones-i.88201921.24918273610',
          seller_slug: 'audio-flagship-dh63',
        }),
      }),
      env,
    } as any);
    assert.equal(poolResolveRes.status, 200);
    const poolResolveJson: any = await poolResolveRes.json();
    assert.equal(poolResolveJson.credential_mode, 'PLATFORM_POOL');
    const clickCode = poolResolveJson.click_code;
    assert.ok(clickCode);

    // Tier-1 DEAL_HUNTER_MANAGE creates PENDING conversion (Step 1)
    const createConvRes = await adminConversionsApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/conversions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
        body: JSON.stringify({
          action: 'create_pending',
          provider: 'SHOPEE_OPENAPI',
          external_order_id: 'SP_SETTLE_ORD_6301',
          click_code: clickCode,
          order_amount_vnd: 2190000,
          gross_commission_vnd: 40000,
        }),
      }),
      env,
    } as any);
    assert.equal(createConvRes.status, 201);
    const createdConv = ((await createConvRes.json()) as any).conversion;
    settleConvId = createdConv.id;
    assert.equal(createdConv.status, 'PENDING');
    assert.equal(createdConv.buyer_cashback_core, 20000);
    assert.equal(createdConv.seller_commission_core, 8000);
    assert.equal(createdConv.platform_share_core, 12000);

    // Unauth GET /api/deal-hunter/my-cashback -> 401; Buyer JWT -> shows 20.000 pending Core
    const unauthMyCb = await myCashbackApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/deal-hunter/my-cashback'),
      env,
    } as any);
    assert.equal(unauthMyCb.status, 401);

    const pendingMyCb = await myCashbackApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/deal-hunter/my-cashback', {
        headers: { Authorization: `Bearer ${buyerToken}` },
      }),
      env,
    } as any);
    assert.equal(pendingMyCb.status, 200);
    const pendingMyCbJson: any = await pendingMyCb.json();
    assert.equal(pendingMyCbJson.summary.pending_core, 20000);
  });

  await step('Check 10: RBAC DEAL_HUNTER_MANAGE (Tier-1) vs DEAL_HUNTER_SETTLE (Tier-0) blocks operational keys 403 from minting Core', async () => {
    assert.equal(TIER0_RESTRICTED_SCOPES.has('DEAL_HUNTER_SETTLE'), true);
    assert.equal(TIER0_RESTRICTED_SCOPES.has('DEAL_HUNTER_MANAGE'), false);
    assert.equal(getScopeSecurityTier('DEAL_HUNTER_SETTLE'), 'TIER_0');
    assert.equal(getScopeSecurityTier('DEAL_HUNTER_MANAGE'), 'TIER_1');
    assert.equal(hasScope('DEAL_HUNTER_MANAGE', 'DEAL_HUNTER_SETTLE'), false);
    assert.equal(hasScope('BUNDLE_FULL_OPERATIONS', 'DEAL_HUNTER_MANAGE'), true);
    assert.equal(hasScope('BUNDLE_FULL_OPERATIONS', 'DEAL_HUNTER_SETTLE'), false);
    assert.equal(hasScope('DEAL_HUNTER_SETTLE', 'DEAL_HUNTER_SETTLE'), true);
    assert.equal(hasScope('DEAL_HUNTER_SETTLE', 'DEAL_HUNTER_MANAGE'), true);

    // Tier-1 DEAL_HUNTER_MANAGE, BUNDLE_FULL_OPERATIONS & regular ADMIN JWT MUST be blocked (403) from Step 2 approve_settle!
    const nonTier0HeaderList: Array<Record<string, string>> = [
      { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
      { 'Content-Type': 'application/json', 'X-Api-Key': tier1OpsBundleKey },
      { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    ];
    for (const nonTier0Headers of nonTier0HeaderList) {
      const blockedSettle = await adminConversionsApi.onRequestPost({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/conversions', {
          method: 'POST',
          headers: nonTier0Headers,
          body: JSON.stringify({ action: 'approve_settle', conversion_id: settleConvId }),
        }),
        env,
      } as any);
      assert.equal(blockedSettle.status, 403, 'Non-Tier-0 caller must be blocked 403 from minting Core');
    }

    // Tier-1 key also blocked from enabling auto_settle_postback
    const blockedAutoSettle = await adminSettingsApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
        body: JSON.stringify({ provider: { provider_id: 'ACCESSTRADE', auto_settle_postback: true } }),
      }),
      env,
    } as any);
    assert.equal(blockedAutoSettle.status, 403);

    // Tier-0 DEAL_HUNTER_SETTLE approves & settles atomically in 1 db.batch()
    const settleOkRes = await adminConversionsApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/conversions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier0SettleKey },
        body: JSON.stringify({ action: 'approve_settle', conversion_id: settleConvId }),
      }),
      env,
    } as any);
    assert.equal(settleOkRes.status, 200);
    const settleOkJson: any = await settleOkRes.json();
    assert.equal(settleOkJson.conversion.status, 'APPROVED');

    // Verify atomic D1 state across all 5 tables
    const buyerAfter = Number((sqlite.prepare('SELECT balance FROM members WHERE id = ?').get('usr_dh63_buyer') as any).balance);
    const sellerAfter = Number(
      (sqlite.prepare('SELECT available_balance_core FROM sellers WHERE id = ?').get('sel_dh63_audio') as any)
        .available_balance_core
    );
    assert.equal(buyerAfter, 120000, 'Buyer balance must increase by +20.000 Core');
    assert.equal(sellerAfter, 33000, 'Seller available_balance_core must increase by +8.000 Core');

    const wtx = sqlite
      .prepare('SELECT type, amount, balance_before, balance_after FROM wallet_transactions WHERE order_id = ?')
      .get(settleConvId) as any;
    assert.equal(wtx?.type, 'AFFILIATE_CASHBACK');
    assert.equal(Number(wtx?.amount), 20000);
    assert.equal(Number(wtx?.balance_before), 100000);
    assert.equal(Number(wtx?.balance_after), 120000);

    const sled = sqlite
      .prepare('SELECT type, amount_core, balance_available_after FROM seller_ledger WHERE order_id = ?')
      .get(settleConvId) as any;
    assert.equal(sled?.type, 'DEAL_HUNTER_COMMISSION');
    assert.equal(Number(sled?.amount_core), 8000);
    assert.equal(Number(sled?.balance_available_after), 33000);

    const auditRow = sqlite
      .prepare("SELECT action FROM security_logs WHERE action = 'DEAL_HUNTER_CONVERSION_SETTLED' AND target_id = ?")
      .get(settleConvId) as any;
    assert.equal(auditRow?.action, 'DEAL_HUNTER_CONVERSION_SETTLED');

    // Double-settle attempt -> 409 CONVERSION_ALREADY_SETTLED, 0 balance mutation!
    const doubleSettleRes = await adminConversionsApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/conversions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier0SettleKey },
        body: JSON.stringify({ action: 'approve_settle', conversion_id: settleConvId }),
      }),
      env,
    } as any);
    assert.equal(doubleSettleRes.status, 409);
    assert.equal(
      Number((sqlite.prepare('SELECT balance FROM members WHERE id = ?').get('usr_dh63_buyer') as any).balance),
      120000
    );
    assert.equal(
      Number(
        (sqlite.prepare('SELECT available_balance_core FROM sellers WHERE id = ?').get('sel_dh63_audio') as any)
          .available_balance_core
      ),
      33000
    );
  });

  // ---------------------------------------------------------------------------
  // 11. 6-Locale Parity on dealHunter.* & Edge SSR /san-gia + /{en,zh,lo,th,ru}/san-gia
  // ---------------------------------------------------------------------------
  await step('Check 11: 6-locale parity on dealHunter.* (>= 5,551 keys, 0 VI leak on zh/lo/th/ru) & Edge SSR /san-gia across 6 locales', async () => {
    const langs = ['vi', 'en', 'zh', 'lo', 'th', 'ru'] as const;
    const dicts: Record<string, any> = {};
    for (const l of langs) {
      dicts[l] = JSON.parse(readRepoUtf8(`src/locales/${l}.json`));
      assert.ok(dicts[l].dealHunter && typeof dicts[l].dealHunter === 'object', `Missing dealHunter.* in ${l}.json`);
    }

    const viTotalLeaves = collectLeafEntries(dicts.vi);
    assert.ok(viTotalLeaves.length >= 5551, `Expected >= 5,551 total locale keys, got ${viTotalLeaves.length}`);

    const viDhEntries = collectLeafEntries(dicts.vi.dealHunter);
    assert.ok(viDhEntries.length >= 40, `Expected rich dealHunter.* dictionary, got ${viDhEntries.length}`);
    const viOnlyAccentRe = /[\u0103\u1eaf\u1eb1\u1eb3\u1eb5\u1eb7\u00e2\u1ea5\u1ea7\u1ea9\u1eab\u1ead\u0111\u00ea\u1ebf\u1ec1\u1ec3\u1ec5\u1ec7\u00f4\u1ed1\u1ed3\u1ed5\u1ed7\u1ed9\u01a1\u1edb\u1edd\u1edf\u1ee1\u1ee3\u01b0\u1ee9\u1eeb\u1eed\u1eef\u1ef1]/i;

    for (const l of ['en', 'zh', 'lo', 'th', 'ru'] as const) {
      const entries = collectLeafEntries(dicts[l].dealHunter);
      assert.deepEqual(
        entries.map(([k]) => k),
        viDhEntries.map(([k]) => k),
        `dealHunter.* key order/set mismatch in ${l}.json`
      );
      for (const [k, val] of entries) {
        assert.ok(val.trim().length > 0, `Empty dealHunter.${k} in ${l}.json`);
        assert.equal(
          viOnlyAccentRe.test(val),
          false,
          `Vietnamese diacritic leak detected in ${l}.json dealHunter.${k}: "${val}"`
        );
      }
    }

    // Edge Worker SSR & API routing verification
    const mockCtx = { waitUntil() {}, passThroughOnException() {} } as any;
    const expectedBcp47: Record<string, string> = {
      '/san-gia': 'en-US',
      '/vi/san-gia': 'vi-VN',
      '/en/san-gia': 'en-US',
      '/zh/san-gia': 'zh-CN',
      '/lo/san-gia': 'lo-LA',
      '/th/san-gia': 'th-TH',
      '/ru/san-gia': 'ru-RU',
    };
    for (const [routePath, bcp] of Object.entries(expectedBcp47)) {
      const ssrRes = await workerEntry.fetch(
        new Request(`https://universal-mall-shop.pages.dev${routePath}`, { method: 'GET' }),
        env,
        mockCtx
      );
      assert.equal(ssrRes.status, 200, `SSR ${routePath} must return 200`);
      assert.equal(ssrRes.headers.get('Content-Language'), bcp, `SSR ${routePath} Content-Language must be ${bcp}`);
      const html = await ssrRes.text();
      for (const hl of ['vi', 'en', 'zh', 'lo', 'th', 'ru', 'x-default']) {
        assert.ok(
          html.includes(`hreflang="${hl}"`),
          `SSR ${routePath} must emit hreflang="${hl}"`
        );
      }
    }

    // Worker API routing + 405 Method Not Allowed check
    const workerCfgRes = await workerEntry.fetch(
      new Request('https://universal-mall-shop.pages.dev/api/deal-hunter/config', {
        method: 'GET',
        headers: { 'CF-Connecting-IP': '203.0.113.25' },
      }),
      env,
      mockCtx
    );
    assert.equal(workerCfgRes.status, 200);

    const worker405Res = await workerEntry.fetch(
      new Request('https://universal-mall-shop.pages.dev/api/deal-hunter/config', {
        method: 'DELETE',
        headers: { 'CF-Connecting-IP': '203.0.113.25' },
      }),
      env,
      mockCtx
    );
    assert.equal(worker405Res.status, 405);
    assert.ok(worker405Res.headers.get('Allow')?.includes('GET'));
  });

  // ---------------------------------------------------------------------------
  // 12. Zero Interference With Main Search Bars & Clean UI Contracts
  // ---------------------------------------------------------------------------
  await step('Check 12: Zero interference with main Mall/Shop search bars + React.lazy, table-fixed, AccessibleModalShell, 0 window.confirm & useMemo [t] deps', () => {
    const mallViewSrc = readRepoUtf8('src/components/mall/UniversalMallView.tsx');
    const storeViewSrc = readRepoUtf8('src/components/StoreView.tsx');
    assert.equal(
      mallViewSrc.includes('/api/deal-hunter/resolve'),
      false,
      'UniversalMallView main search bar must NOT intercept or call /api/deal-hunter/resolve'
    );
    assert.equal(storeViewSrc.includes('/api/deal-hunter/resolve'), false, 'StoreView search bar must NOT intercept links');

    const pubStoreSrc = readRepoUtf8('src/components/seller/PublicStoreView.tsx');
    assert.ok(pubStoreSrc.includes("'deal_hunter'"), 'PublicStoreView must support dedicated deal_hunter tab');
    assert.ok(pubStoreSrc.includes('showingCatalog'), 'PublicStoreView must preserve showingCatalog');
    assert.ok(/lazy(WithRetry)?\s*\(/.test(pubStoreSrc), 'PublicStoreView must lazy-load DealHunterWorkspace');

    const adminAppSrc = readRepoUtf8('src/admin/AdminApp.tsx');
    assert.ok(
      adminAppSrc.includes("React.lazy(() => import('./modules/AdminDealHunterModule')"),
      'AdminApp.tsx must lazy-load AdminDealHunterModule'
    );

    const sellerCenterSrc = readRepoUtf8('src/components/seller/SellerCenterView.tsx');
    assert.ok(
      sellerCenterSrc.includes("import('./SellerDealHunterManager')"),
      'SellerCenterView.tsx must lazy-load SellerDealHunterManager'
    );

    const uiFilesToInspect = [
      'src/components/deal-hunter/DealHunterWorkspace.tsx',
      'src/components/deal-hunter/DealHunterPageView.tsx',
      'src/components/seller/SellerDealHunterManager.tsx',
      'src/admin/modules/AdminDealHunterModule.tsx',
    ];
    for (const rel of uiFilesToInspect) {
      const src = readRepoUtf8(rel);
      assert.equal(/window\.(confirm|prompt)\s*\(/.test(src), false, `${rel} must have 0 window.confirm/prompt`);
    }

    const adminModSrc = readRepoUtf8('src/admin/modules/AdminDealHunterModule.tsx');
    const sellerModSrc = readRepoUtf8('src/components/seller/SellerDealHunterManager.tsx');
    assert.ok(adminModSrc.includes('table-fixed w-full'), 'AdminDealHunterModule must use table-fixed w-full');
    assert.ok(adminModSrc.includes('AccessibleModalShell'), 'AdminDealHunterModule must use AccessibleModalShell');
    assert.ok(adminModSrc.includes('bg-white dark:bg-slate-900'), 'AdminDealHunterModule must use explicit light/dark classes');
    assert.equal(/\bbg-card\b/.test(adminModSrc), false, 'AdminDealHunterModule must NOT use bare storefront bg-card');
    assert.ok(sellerModSrc.includes('table-fixed w-full'), 'SellerDealHunterManager must use table-fixed w-full');
    assert.ok(sellerModSrc.includes('AccessibleModalShell'), 'SellerDealHunterManager must use AccessibleModalShell');

    // ISSUE-409 guard: every useMemo calling t( in DealHunterWorkspace/PageView must include t in deps
    for (const rel of [
      'src/components/deal-hunter/DealHunterWorkspace.tsx',
      'src/components/deal-hunter/DealHunterPageView.tsx',
    ]) {
      const src = readRepoUtf8(rel);
      const re = /\buseMemo\s*\(/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(src)) !== null) {
        const openIdx = m.index + m[0].length - 1;
        let depth = 0;
        let closeIdx = -1;
        for (let i = openIdx; i < src.length; i++) {
          if (src[i] === '(') depth++;
          else if (src[i] === ')') {
            depth--;
            if (depth === 0) {
              closeIdx = i;
              break;
            }
          }
        }
        assert.ok(closeIdx > openIdx, `Unbalanced useMemo( in ${rel}`);
        const body = src.slice(openIdx + 1, closeIdx).trim();
        if (/\bt\s*\(/.test(body)) {
          const depsMatch = body.match(/\[([^\]]*)\]\s*$/);
          assert.ok(
            depsMatch && /\bt\b/.test(depsMatch[1]),
            `${rel} has a useMemo calling t() without 't' in dependency array`
          );
        }
      }
    }
  });

  // ---------------------------------------------------------------------------
  // 13. Round 1 P0-1: Tier-0 Webhook Auto-Settle & Secret Bypass Hardening
  // ---------------------------------------------------------------------------
  await step('Check 13 (P0-1): Tier-1 DEAL_HUNTER_MANAGE blocked 403 on padded/cased postback_secret, numeric auto_settle_postback, re-enabling auto-settle provider, or clearing secret-bearing provider', async () => {
    // Tier-0 seeds TIKTOK_PARTNER with auto_settle_postback=true, postback_secret, and enabled=false
    const seedTier0Prov = await adminSettingsApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier0SettleKey },
        body: JSON.stringify({
          provider: {
            provider_id: 'TIKTOK_PARTNER',
            enabled: false,
            auto_settle_postback: true,
            credentials: { postback_secret: 'tier0_seeded_tt_secret_63' },
          },
        }),
      }),
      env,
    } as any);
    assert.equal(seedTier0Prov.status, 200);

    // (a) Whitespace-padded / mixed-case postback_secret & webhook_secret MUST be blocked 403 for Tier-1
    for (const bypassCreds of [
      { ' postback_secret ': 'attacker_hijack_secret_001' },
      { 'WEBHOOK_SECRET': 'attacker_hijack_secret_002' },
    ]) {
      const paddedRes = await adminSettingsApi.onRequestPut({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
          body: JSON.stringify({
            provider: {
              provider_id: 'SHOPEE_OPENAPI',
              credentials: bypassCreds,
            },
          }),
        }),
        env,
      } as any);
      assert.equal(paddedRes.status, 403, 'Padded/cased postback/webhook secret must require Tier-0 (403)');
    }

    // (b) Numeric/string auto_settle_postback (1 or 0) MUST be blocked 403 for Tier-1
    for (const rawAutoVal of [1, 0, '1', false]) {
      const numAutoRes = await adminSettingsApi.onRequestPut({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
          body: JSON.stringify({
            provider: {
              provider_id: 'SHOPEE_OPENAPI',
              auto_settle_postback: rawAutoVal,
            },
          }),
        }),
        env,
      } as any);
      assert.equal(numAutoRes.status, 403, `Tier-1 sending auto_settle_postback=${String(rawAutoVal)} must return 403`);
    }

    // (c) Re-enabling a disabled provider that has auto_settle_postback=1 MUST be blocked 403 for Tier-1
    const reEnableRes = await adminSettingsApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
        body: JSON.stringify({
          provider: {
            provider_id: 'TIKTOK_PARTNER',
            enabled: true,
          },
        }),
      }),
      env,
    } as any);
    assert.equal(reEnableRes.status, 403, 'Tier-1 enabling an auto_settle_postback=1 provider must return 403');

    // (d) Clearing credentials on a secret-bearing / auto-settle provider MUST be blocked 403 for Tier-1
    const clearSecretRes = await adminSettingsApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
        body: JSON.stringify({
          provider: {
            provider_id: 'TIKTOK_PARTNER',
            clear_credentials: true,
          },
        }),
      }),
      env,
    } as any);
    assert.equal(clearSecretRes.status, 403, 'Tier-1 clear_credentials on secret-bearing provider must return 403');

    // (e) Unknown arbitrary credential field MUST be rejected 400
    const rogueCredRes = await adminSettingsApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
        body: JSON.stringify({
          provider: {
            provider_id: 'SHOPEE_OPENAPI',
            credentials: { rogue_unlisted_field: 'xyz' },
          },
        }),
      }),
      env,
    } as any);
    assert.equal(rogueCredRes.status, 400, 'Unknown credential key must return 400');
  });

  // ---------------------------------------------------------------------------
  // 14. Round 1 P1-1: Seller Subaccount MANAGE_STOCK RBAC, USER_API_KEY Guard & admin_override Payload
  // ---------------------------------------------------------------------------
  await step('Check 14 (P1-1): MANAGE_STOCK subaccount blocked 403, MARKETING allowed 200, USER_API_KEY blocked 403 on credential mutation, and GET returns admin_override & custom_split_pct', async () => {
    const staffStockToken = await createSignedToken('usr_dh63_staff_stock', TEST_JWT_SECRET);
    const staffMktToken = await createSignedToken('usr_dh63_staff_mkt', TEST_JWT_SECRET);
    seedMemberStmt.run('usr_dh63_staff_stock', 'dh63_stock', 'Stock Staff', 'Stock Staff', 'stock63@example.com', 'MEMBER', 0, pwHash, staffStockToken);
    seedMemberStmt.run('usr_dh63_staff_mkt', 'dh63_mkt', 'Mkt Staff', 'Mkt Staff', 'mkt63@example.com', 'MEMBER', 0, pwHash, staffMktToken);

    sqlite
      .prepare(
        `INSERT INTO seller_subaccounts (id, seller_id, member_id, member_email, role, invited_by, created_at, updated_at)
         VALUES (?, 'sel_dh63_audio', ?, ?, ?, 'usr_dh63_seller', datetime('now'), datetime('now'))`
      )
      .run('sub_dh63_stock', 'usr_dh63_staff_stock', 'stock63@example.com', 'MANAGE_STOCK');
    sqlite
      .prepare(
        `INSERT INTO seller_subaccounts (id, seller_id, member_id, member_email, role, invited_by, created_at, updated_at)
         VALUES (?, 'sel_dh63_audio', ?, ?, ?, 'usr_dh63_seller', datetime('now'), datetime('now'))`
      )
      .run('sub_dh63_mkt', 'usr_dh63_staff_mkt', 'mkt63@example.com', 'MARKETING');

    // MANAGE_STOCK must receive 403 on GET/PUT /api/seller/deal-hunter and GET/POST/PUT/DELETE /api/seller/deal-hunter/offers
    const stockGetCfg = await sellerDealHunterApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/deal-hunter', {
        headers: { Authorization: `Bearer ${staffStockToken}` },
      }),
      env,
    } as any);
    assert.equal(stockGetCfg.status, 403, 'MANAGE_STOCK must get 403 on GET /api/seller/deal-hunter');

    const stockPutCfg = await sellerDealHunterApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/deal-hunter', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staffStockToken}` },
        body: JSON.stringify({ enabled: true }),
      }),
      env,
    } as any);
    assert.equal(stockPutCfg.status, 403, 'MANAGE_STOCK must get 403 on PUT /api/seller/deal-hunter');

    for (const [m, handler] of [
      ['GET', sellerOffersApi.onRequestGet],
      ['POST', sellerOffersApi.onRequestPost],
      ['PUT', sellerOffersApi.onRequestPut],
      ['DELETE', sellerOffersApi.onRequestDelete],
    ] as const) {
      const stockOfferRes = await handler({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/deal-hunter/offers?id=dummy', {
          method: m,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staffStockToken}` },
          ...(m === 'GET' || m === 'DELETE' ? {} : { body: JSON.stringify({ entity_type: 'voucher', code: 'X' }) }),
        }),
        env,
      } as any);
      assert.equal(stockOfferRes.status, 403, `MANAGE_STOCK must get 403 on ${m} /api/seller/deal-hunter/offers`);
    }

    // MARKETING subaccount IS allowed (200)
    const mktGetCfg = await sellerDealHunterApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/deal-hunter', {
        headers: { Authorization: `Bearer ${staffMktToken}` },
      }),
      env,
    } as any);
    assert.equal(mktGetCfg.status, 200, 'MARKETING subaccount must be allowed 200 on GET /api/seller/deal-hunter');

    // Personal USER_API_KEY (wcg_ai_usr_*) with 'seller' scope MUST be blocked 403 from SELLER_CUSTOM / custom_credentials / clear_credentials
    const genAiKey = await generateUserAiApiKey('usr_dh63_seller');
    const nowIso = new Date().toISOString();
    sqlite
      .prepare(
        `INSERT INTO user_ai_api_keys (
           id, member_id, name, key_hash, key_prefix, scopes, wallet_permissions,
           daily_spend_limit, daily_spent_today, daily_spent_date, daily_withdraw_limit, daily_withdrawn_today,
           max_devices, is_active, call_count, expires_at, revoked_at, created_at, updated_at
         ) VALUES (
           'uak_dh63_seller', 'usr_dh63_seller', 'Seller AI Key', ?, ?, '["seller"]', '{}',
           0, 0, '', 0, 0,
           5, 1, 0, NULL, NULL, ?, ?
         )`
      )
      .run(genAiKey.keyHash, genAiKey.keyPrefix, nowIso, nowIso);

    for (const forbiddenBody of [
      { credential_mode: 'SELLER_CUSTOM' },
      { custom_credentials: { utm_source: 'ai_key_hijack' } },
      { clear_credentials: true },
    ]) {
      const aiMutRes = await sellerDealHunterApi.onRequestPut({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/deal-hunter', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${genAiKey.rawKey}`,
            'CF-Connecting-IP': '203.0.113.77',
          },
          body: JSON.stringify(forbiddenBody),
        }),
        env,
      } as any);
      assert.equal(aiMutRes.status, 403, 'USER_API_KEY must be blocked 403 from affiliate credential mutation');
    }

    // Admin sets explicit admin_override & custom_split_pct; GET /api/seller/deal-hunter returns both accurately
    const ovSplitRes = await adminSellersApi.onRequestPatch({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/sellers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
        body: JSON.stringify({
          seller_id: 'sel_dh63_audio',
          action: 'override',
          admin_override: { video_live_deals: false },
          custom_split_pct: { platform: 25, seller: 35, buyer_cashback: 40 },
        }),
      }),
      env,
    } as any);
    assert.equal(ovSplitRes.status, 200);

    const sellerCfgRes = await sellerDealHunterApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/deal-hunter', {
        headers: { Authorization: `Bearer ${sellerToken}` },
      }),
      env,
    } as any);
    assert.equal(sellerCfgRes.status, 200);
    const sellerCfgJson: any = await sellerCfgRes.json();
    assert.equal(sellerCfgJson.config.admin_override?.video_live_deals, false);
    assert.equal(sellerCfgJson.config.custom_split_pct?.seller, 35);

    // Clear override back to clean defaults for subsequent checks
    await adminSellersApi.onRequestPatch({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/sellers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
        body: JSON.stringify({
          seller_id: 'sel_dh63_audio',
          action: 'override',
          admin_override: {},
          custom_split_pct: null,
        }),
      }),
      env,
    } as any);
  });

  // ---------------------------------------------------------------------------
  // 15. Round 1 P1-2 & P2-2: i18n Scanner Enrollment, Canonical /san-gia VI Path & ?pkg= Deep-Link
  // ---------------------------------------------------------------------------
  await step('Check 15 (P1-2 & P2-2): All 4 Deal Hunter UI files enrolled in check-hardcoded-i18n.cjs, /san-gia canonical VI path & ?pkg= internal deep-links', () => {
    const scannerSrc = readRepoUtf8('scripts/check-hardcoded-i18n.cjs');
    for (const rel of [
      'src/components/deal-hunter/DealHunterPageView.tsx',
      'src/components/deal-hunter/DealHunterWorkspace.tsx',
      'src/components/seller/SellerDealHunterManager.tsx',
      'src/admin/modules/AdminDealHunterModule.tsx',
    ]) {
      assert.ok(scannerSrc.includes(`'${rel}'`), `check-hardcoded-i18n.cjs must enroll ${rel}`);
    }

    const strictBlock = scannerSrc.slice(scannerSrc.indexOf('STRICT_NO_TERNARY_FILES'));
    assert.ok(strictBlock.includes("'src/components/deal-hunter/DealHunterPageView.tsx'"));
    assert.ok(strictBlock.includes("'src/components/deal-hunter/DealHunterWorkspace.tsx'"));

    // Unprefixed /san-gia defaults to 'en', while /vi/san-gia resolves 'vi' & /en/san-gia resolves 'en'
    assert.equal(isCanonicalVietnameseOnlyPath('/san-gia'), true);
    assert.equal(
      detectInitialLanguage({ pathname: '/san-gia', savedLang: 'vi', browserLang: 'vi-VN' }),
      'en'
    );
    assert.equal(
      detectInitialLanguage({ pathname: '/vi/san-gia', savedLang: 'en', browserLang: 'en-US' }),
      'vi'
    );
    assert.equal(
      detectInitialLanguage({ pathname: '/en/san-gia', savedLang: 'vi', browserLang: 'vi-VN' }),
      'en'
    );

    // Internal product match links MUST use canonical ?pkg= (0 legacy ?product=)
    const workspaceSrc = readRepoUtf8('src/components/deal-hunter/DealHunterWorkspace.tsx');
    const serviceSrc = readRepoUtf8('functions/services/deal_hunter_service.ts');
    assert.ok(workspaceSrc.includes('?pkg='), 'DealHunterWorkspace must use canonical ?pkg= deep-link');
    assert.equal(workspaceSrc.includes('?product='), false, 'DealHunterWorkspace must not use legacy ?product=');
    assert.ok(serviceSrc.includes('?pkg='), 'deal_hunter_service.ts must emit canonical ?pkg= internal_url');
    assert.equal(serviceSrc.includes('?product='), false, 'deal_hunter_service.ts must not emit legacy ?product=');
  });

  // ---------------------------------------------------------------------------
  // 16. Round 1 P2-1 & P2-3: NaN 400 Validation, Cross-Platform ALL Vouchers & Admin/Seller Modal Fields
  // ---------------------------------------------------------------------------
  await step('Check 16 (P2-1 & P2-3): NaN numeric inputs return 400 (never 500), platform=ALL vouchers match Shopee & TikTok, and UI supports campaign_id/auto_settle_postback/ALL', async () => {
    // (a) Non-finite numeric strings return 400 instead of 500 D1 NaN bind crash
    const nanSellerOffer = await sellerOffersApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/deal-hunter/offers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
        body: JSON.stringify({
          entity_type: 'offer',
          platform: 'SHOPEE',
          title: 'NaN Price Test',
          normalized_keywords: 'nan price test item',
          listed_price_vnd: 'not_a_number',
          target_url: 'https://shopee.vn/product/111/222',
        }),
      }),
      env,
    } as any);
    assert.equal(nanSellerOffer.status, 400, 'NaN listed_price_vnd on seller offers must return 400');

    const nanAdminCat = await adminCatalogApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
        body: JSON.stringify({
          entity_type: 'voucher',
          platform: 'ALL',
          code: 'NANVOUCH',
          title: 'NaN Voucher',
          discount_type: 'PERCENT',
          discount_value: 'NaN_str',
        }),
      }),
      env,
    } as any);
    assert.equal(nanAdminCat.status, 400, 'NaN discount_value on admin catalog must return 400');

    const nanConvLimit = await adminConversionsApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/conversions?limit=abc', {
        headers: { 'X-Api-Key': tier1ManageKey },
      }),
      env,
    } as any);
    assert.equal(nanConvLimit.status, 200, '?limit=abc on conversions GET must safely fallback to 200');

    // (b) Cross-platform platform='ALL' voucher matches BOTH Shopee and TikTok resolutions
    const createAllVoucher = await adminCatalogApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
        body: JSON.stringify({
          entity_type: 'voucher',
          platform: 'ALL',
          code: 'ALLPLAT63',
          title: 'Cross-Platform Universal Deal Voucher',
          category_keyword: '',
          discount_type: 'FIXED',
          discount_value: 95000,
          min_order_vnd: 99000,
          is_active: true,
        }),
      }),
      env,
    } as any);
    assert.ok(createAllVoucher.status === 200 || createAllVoucher.status === 201);

    const resolveShopeeAll = await publicResolveApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/deal-hunter/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.88' },
        body: JSON.stringify({ input_text: 'Sony WH-CH720N https://s.shopee.vn/4fSonyShort01' }),
      }),
      env,
    } as any);
    assert.equal(resolveShopeeAll.status, 200);
    const shopeeAllJson: any = await resolveShopeeAll.json();
    const shopeeVoucherCodes = (shopeeAllJson.matched_vouchers || []).map((v: any) => v.code);
    assert.ok(shopeeVoucherCodes.includes('ALLPLAT63'), 'platform=ALL voucher must match Shopee link');

    const resolveTiktokAll = await publicResolveApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/deal-hunter/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.89' },
        body: JSON.stringify({ input_text: 'Anker Soundcore R50i NC https://vt.tiktok.com/ZSAnkerShort02' }),
      }),
      env,
    } as any);
    assert.equal(resolveTiktokAll.status, 200);
    const tiktokAllJson: any = await resolveTiktokAll.json();
    const tiktokVoucherCodes = (tiktokAllJson.matched_vouchers || []).map((v: any) => v.code);
    assert.ok(tiktokVoucherCodes.includes('ALLPLAT63'), 'platform=ALL voucher must match TikTok link');

    // (c) UI contract checks for SellerDealHunterManager.tsx & AdminDealHunterModule.tsx
    const sellerSrc = readRepoUtf8('src/components/seller/SellerDealHunterManager.tsx');
    const adminSrc = readRepoUtf8('src/admin/modules/AdminDealHunterModule.tsx');

    // Seller checks cfg.admin_override BEFORE cfg.admin_locked_mechanisms (prevents false lock after SELLER_CUSTOM -> PLATFORM_POOL)
    const idxAdminOverride = sellerSrc.indexOf('if (cfg.admin_override');
    const idxLockedMechs = sellerSrc.indexOf('cfg.admin_locked_mechanisms');
    assert.ok(
      idxAdminOverride > 0 && idxLockedMechs > idxAdminOverride,
      'SellerDealHunterManager must check cfg.admin_override BEFORE cfg.admin_locked_mechanisms'
    );
    assert.ok(sellerSrc.includes('campaign_id'), 'SellerDealHunterManager must support AccessTrade campaign_id');
    assert.ok(sellerSrc.includes('<option value="ALL">'), 'SellerDealHunterManager must support platform="ALL" vouchers');

    assert.ok(adminSrc.includes('auto_settle_postback'), 'AdminDealHunterModule must expose auto_settle_postback toggle');
    assert.ok(adminSrc.includes('campaign_id'), 'AdminDealHunterModule must expose campaign_id input');
    assert.ok(adminSrc.includes('shopee_affiliate_id'), 'AdminDealHunterModule must expose shopee_affiliate_id input');
    assert.ok(adminSrc.includes('tiktok_affiliate_id'), 'AdminDealHunterModule must expose tiktok_affiliate_id input');
    assert.ok(adminSrc.includes('<option value="ALL">'), 'AdminDealHunterModule must support platform="ALL" vouchers');
  });

  // ---------------------------------------------------------------------------
  // 17. Audit P1-6 (H1-1) & LOW-1 (H1-3): 2-Phase Postback Lifecycle, Immediate Reject,
  //     Settlement Failure Surfacing, Missing Signature Pre-Body 401 & 64KB Body Limit 413
  // ---------------------------------------------------------------------------
  await step('Check 17 (P1-6 & LOW-1): Webhook 2-phase lifecycle (PENDING->APPROVED/REJECTED, idempotent 200, conflict 409, immediate REJECT, settlement failure surfaced) & signature/64KB guards', async () => {
    // (a) LOW-1: Missing signature header & oversized Content-Length reject BEFORE touching D1 (0 prepares) OR reading body stream
    let d1PrepareCount = 0;
    const countingDb = new Proxy(db as any, {
      get(target, prop, receiver) {
        if (prop === 'prepare') {
          return (...args: any[]) => {
            d1PrepareCount += 1;
            return target.prepare(...args);
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    const countingEnv = { ...env, DB: countingDb };

    let bodyStreamRead = false;
    const probeStream = new ReadableStream(
      {
        pull(controller) {
          bodyStreamRead = true;
          controller.enqueue(new TextEncoder().encode('{"external_order_id":"SHOULD_NOT_READ"}'));
          controller.close();
        },
      },
      { highWaterMark: 0 }
    );
    const noSigReq = new Request('https://universal-mall-shop.pages.dev/api/webhooks/deal-hunter/shopee', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '203.0.113.171',
      },
      body: probeStream,
      duplex: 'half',
    } as any);
    const noSigRes = await webhookProviderApi.onRequestPost({
      request: noSigReq,
      params: { provider: 'shopee' },
      env: countingEnv,
    } as any);
    assert.equal(noSigRes.status, 401, 'Missing signature header must return 401');
    assert.equal(d1PrepareCount, 0, 'Unsigned webhook spoof must execute 0 D1 prepares');
    assert.equal(noSigReq.bodyUsed, false, 'Missing signature header must leave request.bodyUsed === false');
    assert.equal(bodyStreamRead, false, 'Missing signature header must reject BEFORE reading request body stream');
    await probeStream.cancel().catch(() => {});

    // Also verify oversized Content-Length (> 65536) returns 413 PAYLOAD_TOO_LARGE with 0 D1 prepares
    const bigClRes = await webhookProviderApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/deal-hunter/accesstrade', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.171',
          'X-Webhook-Secret': WEBHOOK_POSTBACK_SECRET,
          'Content-Length': '70000',
        },
        body: '{}',
      }),
      params: { provider: 'accesstrade' },
      env: countingEnv,
    } as any);
    assert.equal(bigClRes.status, 413, 'Content-Length > 65536 must return 413');
    assert.equal(d1PrepareCount, 0, 'Oversized Content-Length spoof must execute 0 D1 prepares');
    // Oversized body stream (> 65536 bytes without trusting Content-Length) returns 413
    const oversizedPayload = JSON.stringify({ external_order_id: 'BIG_1', pad: 'x'.repeat(70000) });
    const bigBodyRes = await webhookProviderApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/deal-hunter/accesstrade', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.171',
          'X-Webhook-Secret': WEBHOOK_POSTBACK_SECRET,
        },
        body: oversizedPayload,
      }),
      params: { provider: 'accesstrade' },
      env,
    } as any);
    assert.equal(bigBodyRes.status, 413, 'Actual body > 65536 bytes must return 413');

    // Enable auto_settle_postback = 1 on ACCESSTRADE via Tier-0 key
    const enableAutoRes = await adminSettingsApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier0SettleKey },
        body: JSON.stringify({
          provider: { provider_id: 'ACCESSTRADE', enabled: true, auto_settle_postback: true },
        }),
      }),
      env,
    } as any);
    assert.equal(enableAutoRes.status, 200);

    // Record a buyer click in Mall surface (PLATFORM_POOL)
    const buyerClickRes = await publicResolveApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/deal-hunter/resolve', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.172',
          Authorization: `Bearer ${buyerToken}`,
        },
        body: JSON.stringify({
          input_text: 'https://shopee.vn/Sony-WH-CH720N-Wireless-ANC-Headphones-i.88201921.24918273610',
        }),
      }),
      env,
    } as any);
    assert.equal(buyerClickRes.status, 200);
    const buyerClickCode = ((await buyerClickRes.json()) as any).click_code;
    assert.ok(buyerClickCode);

    const balBeforeP16 = Number(
      (sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_dh63_buyer'").get() as any).balance
    );

    // (b) 2-phase PENDING -> APPROVED auto-settle -> COMPLETED idempotent replay -> CANCELLED conflict 409
    const p1Payload = JSON.stringify({
      external_order_id: 'AT_2PHASE_APPROVE_01',
      click_code: buyerClickCode,
      order_amount_vnd: 1000000,
      gross_commission_vnd: 20000,
      status: 'PENDING',
    });
    const p1Res = await webhookProviderApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/deal-hunter/accesstrade', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.172',
          'X-Webhook-Secret': WEBHOOK_POSTBACK_SECRET,
        },
        body: p1Payload,
      }),
      params: { provider: 'accesstrade' },
      env,
    } as any);
    assert.equal(p1Res.status, 201);
    const p1Json: any = await p1Res.json();
    assert.equal(p1Json.conversion.status, 'PENDING');
    assert.equal(
      Number((sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_dh63_buyer'").get() as any).balance),
      balBeforeP16
    );

    // Phase 2: APPROVED transitions PENDING -> APPROVED and credits buyer +10.000 Core (50% of 20.000)
    const p2Res = await webhookProviderApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/deal-hunter/accesstrade', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.172',
          'X-Webhook-Secret': WEBHOOK_POSTBACK_SECRET,
        },
        body: JSON.stringify({
          external_order_id: 'AT_2PHASE_APPROVE_01',
          click_code: buyerClickCode,
          order_amount_vnd: 1000000,
          gross_commission_vnd: 20000,
          status: 'APPROVED',
        }),
      }),
      params: { provider: 'accesstrade' },
      env,
    } as any);
    assert.equal(p2Res.status, 200);
    const p2Json: any = await p2Res.json();
    assert.equal(p2Json.transitioned, true);
    assert.equal(p2Json.conversion.status, 'APPROVED');
    assert.equal(
      Number((sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_dh63_buyer'").get() as any).balance),
      balBeforeP16 + 10000
    );

    // Phase 3: Idempotent replay COMPLETED -> 200 idempotent: true, ZERO double-credit!
    const p3Res = await webhookProviderApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/deal-hunter/accesstrade', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.172',
          'X-Webhook-Secret': WEBHOOK_POSTBACK_SECRET,
        },
        body: JSON.stringify({
          external_order_id: 'AT_2PHASE_APPROVE_01',
          order_amount_vnd: 1000000,
          gross_commission_vnd: 20000,
          status: 'COMPLETED',
        }),
      }),
      params: { provider: 'accesstrade' },
      env,
    } as any);
    assert.equal(p3Res.status, 200);
    const p3Json: any = await p3Res.json();
    assert.equal(p3Json.idempotent, true);
    assert.equal(
      Number((sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_dh63_buyer'").get() as any).balance),
      balBeforeP16 + 10000
    );

    // Opposite terminal state conflict (APPROVED -> CANCELLED) -> 409
    const conflictRes = await webhookProviderApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/deal-hunter/accesstrade', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.172',
          'X-Webhook-Secret': WEBHOOK_POSTBACK_SECRET,
        },
        body: JSON.stringify({
          external_order_id: 'AT_2PHASE_APPROVE_01',
          status: 'CANCELLED',
        }),
      }),
      params: { provider: 'accesstrade' },
      env,
    } as any);
    assert.equal(conflictRes.status, 409);

    // (c) 2-phase PENDING -> CANCELLED -> REFUNDED idempotent 200
    const r1Res = await webhookProviderApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/deal-hunter/accesstrade', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.173',
          'X-Webhook-Secret': WEBHOOK_POSTBACK_SECRET,
        },
        body: JSON.stringify({
          external_order_id: 'AT_2PHASE_REJECT_01',
          click_code: buyerClickCode,
          order_amount_vnd: 500000,
          gross_commission_vnd: 10000,
          status: 'PENDING',
        }),
      }),
      params: { provider: 'accesstrade' },
      env,
    } as any);
    assert.equal(r1Res.status, 201);

    const r2Res = await webhookProviderApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/deal-hunter/accesstrade', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.173',
          'X-Webhook-Secret': WEBHOOK_POSTBACK_SECRET,
        },
        body: JSON.stringify({
          external_order_id: 'AT_2PHASE_REJECT_01',
          status: 'CANCELLED',
          reason: 'Buyer cancelled order',
        }),
      }),
      params: { provider: 'accesstrade' },
      env,
    } as any);
    assert.equal(r2Res.status, 200);
    const r2Json: any = await r2Res.json();
    assert.equal(r2Json.conversion.status, 'REJECTED');

    const r3Res = await webhookProviderApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/deal-hunter/accesstrade', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.173',
          'X-Webhook-Secret': WEBHOOK_POSTBACK_SECRET,
        },
        body: JSON.stringify({
          external_order_id: 'AT_2PHASE_REJECT_01',
          status: 'REFUNDED',
        }),
      }),
      params: { provider: 'accesstrade' },
      env,
    } as any);
    assert.equal(r3Res.status, 200);
    assert.equal(((await r3Res.json()) as any).idempotent, true);

    // (d) Newly created conversion arriving with status=CANCELED is immediately REJECTED
    const immRejRes = await webhookProviderApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/deal-hunter/accesstrade', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.173',
          'X-Webhook-Secret': WEBHOOK_POSTBACK_SECRET,
        },
        body: JSON.stringify({
          external_order_id: 'AT_IMMEDIATE_CANCEL_01',
          order_amount_vnd: 500000,
          gross_commission_vnd: 10000,
          status: 'CANCELED',
        }),
      }),
      params: { provider: 'accesstrade' },
      env,
    } as any);
    assert.equal(immRejRes.status, 201);
    assert.equal(((await immRejRes.json()) as any).conversion.status, 'REJECTED');

    // (e) Surface settlement failure (409 BUYER_MEMBER_NOT_FOUND) instead of silent 201 success: true
    sqlite
      .prepare(
        `INSERT INTO deal_hunter_clicks (
           click_code, buyer_member_id, context_seller_id, source_surface, input_platform,
           input_url, external_item_id, target_platform, credential_mode, listed_price_vnd,
           estimated_cashback_core, snapshot_split_json, created_at
         ) VALUES (
           'dhc_ghost_buyer_p16', 'usr_nonexistent_p16', NULL, 'MALL_PAGE', 'SHOPEE',
           'https://shopee.vn/item', '999', 'SHOPEE', 'PLATFORM_POOL', 500000,
           10000, '{"platform":30,"seller":20,"buyer_cashback":50}', datetime('now')
         )`
      )
      .run();
    const failSettleRes = await webhookProviderApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/deal-hunter/accesstrade', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.174',
          'X-Webhook-Secret': WEBHOOK_POSTBACK_SECRET,
        },
        body: JSON.stringify({
          external_order_id: 'AT_SETTLE_FAIL_01',
          click_code: 'dhc_ghost_buyer_p16',
          order_amount_vnd: 500000,
          gross_commission_vnd: 20000,
          status: 'APPROVED',
        }),
      }),
      params: { provider: 'accesstrade' },
      env,
    } as any);
    assert.equal(failSettleRes.status, 409, 'Failed auto-settlement must surface 409 instead of silent 201 success:true');
    const failSettleJson: any = await failSettleRes.json();
    assert.equal(failSettleJson.success, false);
    assert.equal(failSettleJson.code, 'BUYER_MEMBER_NOT_FOUND');
  });

  // ---------------------------------------------------------------------------
  // 18. Audit P1-7 (H1-2) & LOW-3: Sub-Shop Surface State in createPendingDealHunterConversion
  //     & Non-Numeric Shopee Fallback Title
  // ---------------------------------------------------------------------------
  await step('Check 18 (P1-7 & LOW-3): Clickless conversion honors SELLER_CUSTOM, admin_override core_cashback=false & mech_core_cashback=0; Shopee /product/<shop>/<item> never becomes numeric title', async () => {
    // (a) Switch sel_dh63_audio to SELLER_CUSTOM -> clickless conversion MUST force SELLER_CUSTOM & 0 Core
    const toCustomRes = await sellerDealHunterApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/deal-hunter', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
        body: JSON.stringify({
          enabled: true,
          credential_mode: 'SELLER_CUSTOM',
          custom_credentials: { utm_source: 'seller_p17_custom' },
        }),
      }),
      env,
    } as any);
    assert.equal(toCustomRes.status, 200);

    const clicklessCustomRes = await adminConversionsApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/conversions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
        body: JSON.stringify({
          action: 'create_pending',
          provider: 'SHOPEE_OPENAPI',
          external_order_id: 'P17_CLICKLESS_CUSTOM_01',
          buyer_member_id: 'usr_dh63_buyer',
          context_seller_id: 'sel_dh63_audio',
          credential_mode: 'PLATFORM_POOL', // Attempted override MUST be ignored!
          order_amount_vnd: 2000000,
          gross_commission_vnd: 100000,
        }),
      }),
      env,
    } as any);
    assert.equal(clicklessCustomRes.status, 201);
    const clicklessCustomConv = ((await clicklessCustomRes.json()) as any).conversion;
    assert.equal(clicklessCustomConv.credential_mode, 'SELLER_CUSTOM');
    assert.equal(clicklessCustomConv.buyer_cashback_core, 0);
    assert.equal(clicklessCustomConv.seller_commission_core, 0);
    assert.equal(clicklessCustomConv.platform_share_core, 0);

    // (b) Switch back to PLATFORM_POOL + Admin locks core_cashback=false -> buyer_cashback_core = 0
    await sellerDealHunterApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/deal-hunter', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
        body: JSON.stringify({ enabled: true, credential_mode: 'PLATFORM_POOL', mech_core_cashback: true }),
      }),
      env,
    } as any);
    await adminSellersApi.onRequestPatch({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/sellers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
        body: JSON.stringify({
          seller_id: 'sel_dh63_audio',
          action: 'override',
          admin_override: { core_cashback: false },
        }),
      }),
      env,
    } as any);
    const adminLockedCbRes = await adminConversionsApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/conversions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
        body: JSON.stringify({
          action: 'create_pending',
          provider: 'SHOPEE_OPENAPI',
          external_order_id: 'P17_ADMIN_LOCK_CB_01',
          buyer_member_id: 'usr_dh63_buyer',
          context_seller_id: 'sel_dh63_audio',
          order_amount_vnd: 2000000,
          gross_commission_vnd: 100000,
        }),
      }),
      env,
    } as any);
    assert.equal(adminLockedCbRes.status, 201);
    assert.equal(((await adminLockedCbRes.json()) as any).conversion.buyer_cashback_core, 0);

    // (c) Clear admin override + seller disables mech_core_cashback=false -> buyer_cashback_core = 0
    await adminSellersApi.onRequestPatch({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/sellers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
        body: JSON.stringify({ seller_id: 'sel_dh63_audio', action: 'override', admin_override: {} }),
      }),
      env,
    } as any);
    await sellerDealHunterApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/deal-hunter', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
        body: JSON.stringify({ enabled: true, credential_mode: 'PLATFORM_POOL', mech_core_cashback: false }),
      }),
      env,
    } as any);
    const sellerDisabledCbRes = await adminConversionsApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/deal-hunter/conversions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': tier1ManageKey },
        body: JSON.stringify({
          action: 'create_pending',
          provider: 'SHOPEE_OPENAPI',
          external_order_id: 'P17_SELLER_OFF_CB_01',
          buyer_member_id: 'usr_dh63_buyer',
          context_seller_id: 'sel_dh63_audio',
          order_amount_vnd: 2000000,
          gross_commission_vnd: 100000,
        }),
      }),
      env,
    } as any);
    assert.equal(sellerDisabledCbRes.status, 201);
    assert.equal(((await sellerDisabledCbRes.json()) as any).conversion.buyer_cashback_core, 0);

    // (d) LOW-3: Bare numeric Shopee URL /product/123456/7890123 never produces numeric fallback title "123456"
    const numericUrlRes = await publicResolveApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/deal-hunter/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.175' },
        body: JSON.stringify({ input_text: 'https://shopee.vn/product/123456/7890123' }),
      }),
      env,
    } as any);
    assert.equal(numericUrlRes.status, 200);
    const numericUrlJson: any = await numericUrlRes.json();
    assert.notEqual(numericUrlJson.source_offer?.title?.trim(), '123456');
    assert.equal(numericUrlJson.source_offer?.title, 'SHOPEE Verified Link');
  });

  // ---------------------------------------------------------------------------
  // 19. Audit P2-1 (H1-4): GET /api/deal-hunter/my-cashback D1 Rate Limit (60/60s + Retry-After)
  // ---------------------------------------------------------------------------
  await step('Check 19 (P2-1): GET /api/deal-hunter/my-cashback enforces 60 req/60s D1 rate limit with Retry-After', async () => {
    const rlIp = '203.0.113.199';
    for (let i = 0; i < 60; i++) {
      const r = await myCashbackApi.onRequestGet({
        request: new Request('https://universal-mall-shop.pages.dev/api/deal-hunter/my-cashback', {
          headers: { Authorization: `Bearer ${buyerToken}`, 'CF-Connecting-IP': rlIp },
        }),
        env,
      } as any);
      assert.equal(r.status, 200, `Request #${i + 1} should pass within 60/min budget`);
    }
    const overLimit = await myCashbackApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/deal-hunter/my-cashback', {
        headers: { Authorization: `Bearer ${buyerToken}`, 'CF-Connecting-IP': rlIp },
      }),
      env,
    } as any);
    assert.equal(overLimit.status, 429, '61st request in 60s window must return 429');
    assert.ok(Number(overLimit.headers.get('Retry-After')) > 0, '429 response must include Retry-After header');
  });

  // ---------------------------------------------------------------------------
  // 20. Audit P2-9, P2-10, P2-11, LOW-2: Migration 0087 Indexes + EXPLAIN QUERY PLAN (0 FULL_SCAN, 0 TEMP_BTREE)
  // ---------------------------------------------------------------------------
  await step('Check 20 (P2-9..11 & LOW-2): Migration 0087 6 composite indexes eliminate FULL_SCAN & TEMP_BTREE on storefront & Deal Hunter hot queries + standalone 0085/0086/0087 schema_migrations & 0086/0087 batch projection', () => {
    const mig0085Sql = readRepoUtf8('functions/migrations/0085_seller_auto_approve_metadata.sql');
    const mig0086Sql = readRepoUtf8('functions/migrations/0086_hot_query_composite_indexes.sql');
    const mig0087Sql = readRepoUtf8('functions/migrations/0087_audit_hot_indexes_v1.sql');
    for (const [name, sql] of [
      ['0085', mig0085Sql],
      ['0086', mig0086Sql],
      ['0087', mig0087Sql],
    ] as const) {
      assert.ok(
        sql.includes('CREATE TABLE IF NOT EXISTS schema_migrations'),
        `Migration ${name} must prepend CREATE TABLE IF NOT EXISTS schema_migrations`
      );
    }

    // Apply Migration 0087 idempotently on production schema harness
    sqlite.exec(mig0087Sql);
    sqlite.exec(mig0087Sql);

    const expected0087Indexes = [
      'idx_seller_products_storefront_featured_created',
      'idx_dh_vouchers_active_scope_discount',
      'idx_dh_offers_active_scope_price',
      'idx_dh_clicks_created',
      'idx_dh_conv_created',
      'idx_dh_conv_buyer_created',
    ];
    const prodSchemaSrc = readRepoUtf8('schema/d1_prod_schema.sql');
    const verifyMigSrc = readRepoUtf8('scripts/verify-and-apply-d1-migrations.mjs');

    for (const idxName of expected0087Indexes) {
      const row = sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = ?")
        .get(idxName) as any;
      assert.equal(row?.name, idxName, `Index ${idxName} must exist in SQLite after 0087`);
      assert.ok(prodSchemaSrc.includes(idxName), `schema/d1_prod_schema.sql must mirror ${idxName}`);
      assert.ok(verifyMigSrc.includes(idxName), `verify-and-apply-d1-migrations.mjs must include ${idxName}`);
    }

    // Verify P2-11 in-batch projection & strict stamping in verify-and-apply-d1-migrations.mjs
    assert.ok(verifyMigSrc.includes('projectedTableSet'), 'verify-and-apply-d1-migrations must project in-batch tables');
    assert.ok(verifyMigSrc.includes('projectedTableCols'), 'verify-and-apply-d1-migrations must project in-batch columns');
    assert.ok(verifyMigSrc.includes('all0086IndexesPresentOrScheduled'), '0086 must only stamp when all indexes exist/scheduled');
    assert.ok(verifyMigSrc.includes('all0087IndexesPresentOrScheduled'), '0087 must only stamp when all indexes exist/scheduled');
    assert.ok(verifyMigSrc.includes("'0087_audit_hot_indexes_v1'"), 'verify-and-apply-d1-migrations must stamp 0087');

    // Run real EXPLAIN QUERY PLAN for verbatim storefront featured query + all 5 Deal Hunter hot queries
    const targetQueryIds = [
      'seller_products_storefront_list',
      'deal_hunter_vouchers_public_active',
      'deal_hunter_offers_public_active',
      'deal_hunter_clicks_admin_recent',
      'deal_hunter_conversions_admin_recent',
      'deal_hunter_conversions_buyer_recent',
    ];
    for (const qId of targetQueryIds) {
      const qDef = HOT_QUERIES.find((q: any) => q.id === qId);
      assert.ok(qDef, `HOT_QUERIES in audit-hot-query-plans.mjs must contain ${qId}`);
      if (qId === 'seller_products_storefront_list') {
        assert.ok(
          qDef.sql.includes('ORDER BY COALESCE(sp.is_featured, 0) DESC, sp.created_at DESC'),
          'seller_products_storefront_list must audit verbatim COALESCE(sp.is_featured, 0) DESC, sp.created_at DESC SQL'
        );
      }
      const planRows = sqlite.prepare(`EXPLAIN QUERY PLAN ${qDef.sql}`).all() as Array<{ detail?: string }>;
      const planLines = planRows.map((r) => String(r.detail || '')).filter(Boolean);
      const status = classifyPlan(planLines);
      assert.equal(
        status,
        'INDEX_OPTIMIZED',
        `Query ${qId} expected INDEX_OPTIMIZED (0 FULL_SCAN, 0 TEMP_BTREE), got ${status}: ${planLines.join(' | ')}`
      );
    }
  });

  console.log(`\n🎉 Suite #63 PASSED (${passed}/${passed} checks)!`);
}

main().catch((err) => {
  console.error('❌ Suite #63 FAILED:', err);
  process.exit(1);
});
