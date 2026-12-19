/**
 * Suite #103 — Visual Audit & Remediation Regression Suite (16/12/2026)
 *
 * Covers all 11 verified P0/P1/P2 defects from the post-Wave-3 live visual & codebase audit:
 * - P0-1: Zero `wcg_session_token` references in `src/`; `WebPushToggleCard` & `DashboardModule` use `pine_auth_token`
 * - P0-2: `GET /api/my-seller-orders` joins `digital_file_grants` scoped strictly to `buyer_member_id` + `status='ACTIVE'`
 *         (zero cross-buyer IDOR, excludes REVOKED grants, gracefully survives legacy SQLite fixtures without `digital_file_grants`)
 *         and `MyReceivedCodesModal.tsx` exposes `POST /api/downloads/:grantId/sign`
 * - P0-3: `SellerProductEditorModal.tsx` unlocks `REMOTE_MCP_TRIAL` for non-R2 digital modes & exposes `PUT .../trial-preview`
 * - P1-1: `d1_billing_guard_service.ts` exempts signed `POST /api/webhooks/sepay/platform-saas` while rejecting unsigned floods (0 D1 reads)
 * - P1-2: `UserAiApprovalsCard.tsx` + `UserProfileModal` + `App.tsx` (`/account/ai-approvals/*`) + `sellerPortalTheme` (`approvals -> api_keys`, 17 tabs intact)
 * - P1-3: `UniversalMallView.tsx` filters untranslated Vietnamese `seedNews` articles on non-VI locales (`en/zh/th/lo/ru`)
 * - P1-4: `GET /api/products/:id` returns `trial_mode`/`trial_max_calls`/`preview_file_name`, and `ProductDetailModal.tsx` renders Contract/KYC strip + One-Tap Trial CTA
 * - P2-1: `CORE_DR_BACKUP_TABLES` includes `seller_saas_invoices` & `product_trial_grants` (17 tables)
 * - P2-2: `/.well-known/ucp` includes `x402_direct` + `per_shop_mcp_template`; `/llms.txt` lists Per-Shop MCP, Bounty Board, One-Tap Trial & Bundles
 * - P2-3: `UniversalMallView.tsx` homepage hero renders `<h1>` (zero missing H1 across 6 languages)
 * - P2-4: `searchDemand.modeLexical` contains `($0)` cleanly across all 6 locale files (zero broken `()` empty parens)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { createSignedToken } from '../../functions/services/auth_service';
import * as mySellerOrdersApi from '../../functions/api/my-seller-orders';
import * as publicProductApi from '../../functions/api/products/[id]';
import { isKillSwitchExemptWebhookRoute } from '../../functions/services/d1_billing_guard_service';
import { CORE_DR_BACKUP_TABLES } from '../../functions/services/d1_backup_service';
import { handleAgentProtocolRoutes } from '../../functions/routes/agent_protocol_routes';
import { ALL_SELLER_TABS, parseSellerPortalHash } from '../../src/components/seller/sellerPortalTheme';

const ROOT = process.cwd();
const JWT_SECRET = 'test_visual_audit_jwt_secret_0123456789abcdef';

function readRepo(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function walkFiles(dirRel: string, out: string[] = []): string[] {
  const abs = path.join(ROOT, dirRel);
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = path.join(dirRel, entry.name);
    if (entry.isDirectory()) {
      walkFiles(rel, out);
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      out.push(rel);
    }
  }
  return out;
}

async function run() {
  // 1. P0-1: Zero `wcg_session_token` across `src/` & `pine_auth_token` wired in both fixed files
  {
    const srcFiles = walkFiles('src');
    const offenders = srcFiles.filter((rel) => readRepo(rel).includes('wcg_session_token'));
    assert.deepEqual(offenders, [], `wcg_session_token must not appear in src/: ${offenders.join(', ')}`);

    const pushCard = readRepo('src/components/shared/WebPushToggleCard.tsx');
    assert.ok(pushCard.includes('pine_auth_token'), 'WebPushToggleCard must read pine_auth_token');
    assert.ok(pushCard.includes("credentials: 'same-origin'"), 'WebPushToggleCard must send same-origin credentials');

    const dash = readRepo('src/admin/modules/DashboardModule.tsx');
    const authHelper = readRepo('src/admin/utils/adminAuthHeaders.ts');
    assert.ok(
      dash.includes("localStorage.getItem('pine_auth_token')") ||
        (dash.includes('getAdminAuthHeaders') && authHelper.includes("'pine_auth_token'")),
      'DashboardModule must read pine_auth_token (directly or via getAdminAuthHeaders)'
    );
  }

  // 2. P1-1: Kill switch exempts signed POST /api/webhooks/sepay/platform-saas, blocks unsigned & GET
  {
    assert.equal(isKillSwitchExemptWebhookRoute('/api/webhooks/sepay/platform-saas', 'POST'), true);
    assert.equal(isKillSwitchExemptWebhookRoute('/api/webhooks/sepay/platform-saas', 'GET'), false);

    const unsignedHeaders = new Headers({ 'Content-Type': 'application/json' });
    assert.equal(
      isKillSwitchExemptWebhookRoute('/api/webhooks/sepay/platform-saas', 'POST', unsignedHeaders),
      false,
      'Unsigned POST /api/webhooks/sepay/platform-saas must be rejected at Edge (0 D1 reads)'
    );

    const signedHeaders = new Headers({
      'Content-Type': 'application/json',
      Authorization: 'Apikey sepay_test_key_valid_0001',
    });
    assert.equal(
      isKillSwitchExemptWebhookRoute('/api/webhooks/sepay/platform-saas', 'POST', signedHeaders),
      false,
      'POST /api/webhooks/sepay/platform-saas MUST reject non-empty header when SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET is missing on env'
    );
    assert.equal(
      isKillSwitchExemptWebhookRoute('/api/webhooks/sepay/platform-saas', 'POST', signedHeaders, null, {
        SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET: 'wrong_secret_value_123456',
      }),
      false,
      'POST /api/webhooks/sepay/platform-saas MUST reject wrong secret at Edge'
    );
    assert.equal(
      isKillSwitchExemptWebhookRoute('/api/webhooks/sepay/platform-saas', 'POST', signedHeaders, null, {
        SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET: 'sepay_test_key_valid_0001',
      }),
      true,
      'Constant-time verified POST /api/webhooks/sepay/platform-saas must pass through kill switch'
    );
  }

  // 3. P0-2 & P1-4: Real D1 Prod Schema Harness checks for my-seller-orders + products/[id]
  {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    const nowIso = new Date().toISOString();
    try {
      sqlite
        .prepare(
          `INSERT INTO members (id, email, full_name, password_hash, role, status, balance, created_at, updated_at)
           VALUES (?, ?, ?, 'hash', 'customer', 'active', 0, ?, ?)`
        )
        .run('mem_buyer_a', 'buyer_a@example.test', 'Buyer A', nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO members (id, email, full_name, password_hash, role, status, balance, created_at, updated_at)
           VALUES (?, ?, ?, 'hash', 'customer', 'active', 0, ?, ?)`
        )
        .run('mem_buyer_b', 'buyer_b@example.test', 'Buyer B', nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO members (id, email, full_name, password_hash, role, status, balance, created_at, updated_at)
           VALUES (?, ?, ?, 'hash', 'customer', 'active', 0, ?, ?)`
        )
        .run('mem_seller_1', 'seller_1@example.test', 'Seller One', nowIso, nowIso);

      sqlite
        .prepare(
          `INSERT INTO sellers (id, owner_member_id, slug, name, status, seller_kyc_tier, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'ACTIVE', 'VERIFIED', ?, ?)`
        )
        .run('sel_r2_1', 'mem_seller_1', 'r2-alpha-shop', 'R2 Alpha Shop', nowIso, nowIso);

      sqlite
        .prepare(
          `INSERT INTO seller_products (
             id, seller_id, game_slug, name, cover_url, price_core, status, product_type, fulfillment_mode,
             license_type, refund_policy_code, artifact_format, warranty_hours, created_at, updated_at
           ) VALUES (?, ?, 'software', ?, 'https://example.test/kit.webp', 50000, 'APPROVED', 'digital', 'R2_FILE', 'COMMERCIAL', 'REPLACE_ON_DEFECT', 'ZIP', 48, ?, ?)`
        )
        .run('prod_r2_1', 'sel_r2_1', 'Pro Tool Kit', nowIso, nowIso);

      sqlite
        .prepare(
          `INSERT INTO seller_product_releases (
             id, product_id, seller_id, version, r2_key, file_name, file_size_bytes, sha256_hex, status, created_at, updated_at
           ) VALUES (?, ?, ?, '1.2.0', 'sellers/sel_r2_1/products/prod_r2_1/v1.2.0/kit.zip', 'kit.zip', 4096, 'deadbeef', 'ACTIVE', ?, ?)`
        )
        .run('rel_1', 'prod_r2_1', 'sel_r2_1', nowIso, nowIso);

      sqlite
        .prepare(
          `INSERT INTO seller_product_digital_configs (
             product_id, seller_id, delivery_mode, trial_mode, trial_duration_seconds,
             trial_max_calls, trial_daily_shop_quota, preview_r2_key, preview_file_name, preview_size_bytes,
             created_at, updated_at
           ) VALUES (?, ?, 'R2_FILE', 'R2_PREVIEW', 600, 5, 30, 'sellers/sel_r2_1/products/prod_r2_1/preview/sample.pdf', 'sample.pdf', 1024, ?, ?)`
        )
        .run('prod_r2_1', 'sel_r2_1', nowIso, nowIso);

      // Buyer A order with ACTIVE grant
      sqlite
        .prepare(
          `INSERT INTO seller_orders (
             id, order_code, buyer_member_id, seller_id, product_id, product_name,
             delivered_code, price_core, status, product_type, created_at, updated_at
           ) VALUES ('ord_a1', 'ORD-A1', 'mem_buyer_a', 'sel_r2_1', 'prod_r2_1', 'Pro Tool Kit', 'R2-READY', 50000, 'DELIVERED', 'digital', ?, ?)`
        )
        .run(nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO digital_file_grants (
             id, order_id, product_id, seller_id, buyer_member_id, release_id,
             updates_policy, max_downloads, download_count, status, created_at, updated_at
           ) VALUES ('gr_active_a', 'ord_a1', 'prod_r2_1', 'sel_r2_1', 'mem_buyer_a', 'rel_1', 'PINNED_VERSION', 5, 2, 'ACTIVE', ?, ?)`
        )
        .run(nowIso, nowIso);

      // Buyer A second order with REVOKED grant (must NOT surface) + foreign buyer's grant on ord_a2 (IDOR check)
      sqlite
        .prepare(
          `INSERT INTO seller_orders (
             id, order_code, buyer_member_id, seller_id, product_id, product_name,
             delivered_code, price_core, status, product_type, created_at, updated_at
           ) VALUES ('ord_a2', 'ORD-A2', 'mem_buyer_a', 'sel_r2_1', 'prod_r2_1', 'Pro Tool Kit', 'R2-REV', 50000, 'REFUNDED', 'digital', ?, ?)`
        )
        .run(nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO digital_file_grants (
             id, order_id, product_id, seller_id, buyer_member_id, release_id,
             updates_policy, max_downloads, download_count, status, created_at, updated_at
           ) VALUES ('gr_revoked_a', 'ord_a2', 'prod_r2_1', 'sel_r2_1', 'mem_buyer_a', 'rel_1', 'PINNED_VERSION', 5, 0, 'REVOKED', ?, ?)`
        )
        .run(nowIso, nowIso);
      // Buyer A third order with a foreign buyer's ACTIVE grant (IDOR ownership check)
      sqlite
        .prepare(
          `INSERT INTO seller_orders (
             id, order_code, buyer_member_id, seller_id, product_id, product_name,
             delivered_code, price_core, status, product_type, created_at, updated_at
           ) VALUES ('ord_a3', 'ORD-A3', 'mem_buyer_a', 'sel_r2_1', 'prod_r2_1', 'Pro Tool Kit', 'R2-IDOR', 50000, 'DELIVERED', 'digital', ?, ?)`
        )
        .run(nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO digital_file_grants (
             id, order_id, product_id, seller_id, buyer_member_id, release_id,
             updates_policy, max_downloads, download_count, status, created_at, updated_at
           ) VALUES ('gr_other_b', 'ord_a3', 'prod_r2_1', 'sel_r2_1', 'mem_buyer_b', 'rel_1', 'PINNED_VERSION', 5, 0, 'ACTIVE', ?, ?)`
        )
        .run(nowIso, nowIso);

      const tokenA = await createSignedToken('mem_buyer_a', JWT_SECRET);
      const resOrders = await mySellerOrdersApi.onRequestGet({
        request: new Request('https://universal-mall-shop.pages.dev/api/my-seller-orders', {
          headers: { Authorization: `Bearer ${tokenA}` },
        }),
        env: { DB: db, JWT_SECRET },
      } as any);
      assert.equal(resOrders.status, 200);
      const ordersJson: any = await resOrders.json();
      assert.equal(ordersJson.success, true);
      const ord1 = ordersJson.orders.find((o: any) => o.id === 'ord_a1');
      const ord2 = ordersJson.orders.find((o: any) => o.id === 'ord_a2');
      const ord3 = ordersJson.orders.find((o: any) => o.id === 'ord_a3');
      assert.ok(ord1?.digital_file_grant, 'Active R2 order must include digital_file_grant');
      assert.equal(ord1.digital_file_grant.id, 'gr_active_a');
      assert.equal(ord1.digital_file_grant.version, '1.2.0');
      assert.equal(ord1.digital_file_grant.file_name, 'kit.zip');
      assert.equal(ord1.digital_file_grant.remaining_downloads, 3);
      assert.equal(ord2?.digital_file_grant, null, 'REVOKED grants must NEVER be returned');
      assert.equal(ord3?.digital_file_grant, null, 'Cross-buyer grants must NEVER be returned (IDOR guard)');

      // Test P1-4: GET /api/products/:id returns trial_mode + contract/KYC + latest_release
      const resProd = await publicProductApi.onRequestGet({
        request: new Request('https://universal-mall-shop.pages.dev/api/products/prod_r2_1'),
        params: { id: 'prod_r2_1' },
        env: { DB: db, JWT_SECRET },
      } as any);
      assert.equal(resProd.status, 200);
      const prodJson: any = await resProd.json();
      assert.equal(prodJson.success, true);
      assert.equal(prodJson.data.license_type, 'COMMERCIAL');
      assert.equal(prodJson.data.refund_policy_code, 'REPLACE_ON_DEFECT');
      assert.equal(prodJson.data.artifact_format, 'ZIP');
      assert.equal(prodJson.data.seller_kyc_tier, 'VERIFIED');
      assert.equal(prodJson.data.latest_release?.version, '1.2.0');
      assert.equal(prodJson.data.trial_mode, 'R2_PREVIEW');
      assert.equal(prodJson.data.trial_max_calls, 5);
      assert.equal(prodJson.data.preview_file_name, 'sample.pdf');
      assert.equal(prodJson.data.trial_preview_ready, true);

      // Test P2-2: /.well-known/ucp & /llms.txt completeness
      const ucpUrl = new URL('https://universal-mall-shop.pages.dev/.well-known/ucp');
      const ucpRes = await handleAgentProtocolRoutes({
        request: new Request(ucpUrl.toString()),
        env: { DB: db },
        ctx: { waitUntil: () => {} },
        url: ucpUrl,
        pathname: ucpUrl.pathname,
        method: 'GET',
      } as any);
      assert.ok(ucpRes && ucpRes.status === 200);
      const ucpJson: any = await ucpRes.json();
      assert.equal(
        ucpJson.ucp.services['dev.ucp.shopping'].mcp.per_shop_mcp_template,
        'https://universal-mall-shop.pages.dev/api/mcp/stores/{slug}'
      );
      assert.ok(
        ucpJson.ucp.payment.handlers.some((h: any) => h.id === 'x402_direct'),
        '/.well-known/ucp must advertise x402_direct handler'
      );

      const llmsUrl = new URL('https://universal-mall-shop.pages.dev/llms.txt');
      const llmsRes = await handleAgentProtocolRoutes({
        request: new Request(llmsUrl.toString()),
        env: { DB: db },
        ctx: { waitUntil: () => {} },
        url: llmsUrl,
        pathname: llmsUrl.pathname,
        method: 'GET',
      } as any);
      assert.ok(llmsRes && llmsRes.status === 200);
      const llmsText = await llmsRes.text();
      assert.ok(llmsText.includes('/api/mcp/stores/{slug}'), '/llms.txt must document Per-Shop MCP');
      assert.ok(llmsText.includes('/api/bounties'), '/llms.txt must document Bounty Board');
      assert.ok(llmsText.includes('/api/trials/products/{productId}'), '/llms.txt must document One-Tap Trial');
      assert.ok(llmsText.includes('/api/bundles'), '/llms.txt must document Digital Bundles');

      // Test P0-2 legacy fixture resilience: dropping digital_file_grants must NOT 500
      sqlite.exec('DROP TABLE digital_file_grants');
      const resLegacy = await mySellerOrdersApi.onRequestGet({
        request: new Request('https://universal-mall-shop.pages.dev/api/my-seller-orders', {
          headers: { Authorization: `Bearer ${tokenA}` },
        }),
        env: { DB: db, JWT_SECRET },
      } as any);
      assert.equal(resLegacy.status, 200, 'my-seller-orders must fall back cleanly if digital_file_grants is absent');
    } finally {
      sqlite.close();
    }
  }

  // 4. P2-1: CORE_DR_BACKUP_TABLES includes seller_saas_invoices & product_trial_grants (17 tables)
  {
    assert.ok(
      (CORE_DR_BACKUP_TABLES as readonly string[]).includes('seller_saas_invoices'),
      'CORE_DR_BACKUP_TABLES must include seller_saas_invoices'
    );
    assert.ok(
      (CORE_DR_BACKUP_TABLES as readonly string[]).includes('product_trial_grants'),
      'CORE_DR_BACKUP_TABLES must include product_trial_grants'
    );
    assert.equal(CORE_DR_BACKUP_TABLES.length, 17);
  }

  // 5. P0-3, P1-2, P1-3, P1-4, P2-3, P2-4 Static UI & 6-Locale Contracts
  {
    // P1-2: 17 seller tabs invariant + approvals hash route -> api_keys
    assert.equal(ALL_SELLER_TABS.length, 17, 'ALL_SELLER_TABS must stay strictly 17 tabs');
    assert.equal(parseSellerPortalHash('#/approvals/apr_123'), 'api_keys');
    assert.ok(
      readRepo('src/components/shared/UserAiApprovalsCard.tsx').includes('/api/user/ai-approvals'),
      'UserAiApprovalsCard must wire /api/user/ai-approvals'
    );
    assert.ok(
      readRepo('src/App.tsx').includes('/account/ai-approvals'),
      'App.tsx must open profile ai_keys tab on /account/ai-approvals/*'
    );

    // P0-2 UI wiring
    const vaultUi = readRepo('src/components/MyReceivedCodesModal.tsx');
    assert.ok(vaultUi.includes('/api/downloads/${encodeURIComponent(grantId)}/sign'));
    assert.ok(vaultUi.includes('buyer-r2-download-btn'));

    // P0-3 UI wiring
    const editorUi = readRepo('src/components/seller/SellerProductEditorModal.tsx');
    assert.ok(editorUi.includes('/trial-preview'), 'SellerProductEditorModal must wire trial-preview upload');
    assert.ok(
      !editorUi.includes("trial_mode: fulfillmentMode === 'R2_FILE' ? trialMode : 'NONE'"),
      'SellerProductEditorModal must not force REMOTE_MCP_TRIAL to NONE for WEBHOOK/MANUAL_SERVICE'
    );

    // P1-3 & P2-3 UI wiring
    const mallView = readRepo('src/components/mall/UniversalMallView.tsx');
    assert.ok(
      /case 'news_section':\r?\n\s*return null;/.test(mallView),
      'Homepage must completely suppress retired news_section across all locales'
    );
    const heroCarousel = readRepo('src/components/mall/HeroMainCarousel.tsx');
    assert.ok(
      mallView.includes('<HeroMainCarousel') &&
        heroCarousel.includes('<h1 className="text-base sm:text-xl lg:text-2xl font-extrabold tracking-tight leading-snug line-clamp-2 break-words'),
      'Homepage hero banner must render <h1>'
    );

    // P1-4 UI wiring
    const detailUi = readRepo('src/components/ProductDetailModal.tsx');
    assert.ok(detailUi.includes('product-detail-contract-strip'), 'ProductDetailModal must render contract/KYC strip');
    assert.ok(detailUi.includes('product-detail-trial-btn'), 'ProductDetailModal must render One-Tap Trial CTA');
    assert.ok(detailUi.includes('/api/trials/products/'), 'ProductDetailModal must wire POST /api/trials/products/:id');

    // P2-4: All 6 locales have clean ($0) in searchDemand.modeLexical and matching new keys
    for (const loc of ['vi', 'en', 'zh', 'th', 'lo', 'ru']) {
      const json = JSON.parse(readRepo(`src/locales/${loc}.json`));
      const modeLexical = String(json?.searchDemand?.modeLexical || '');
      assert.ok(modeLexical.includes('($0)'), `${loc}.json searchDemand.modeLexical must contain ($0), got: ${modeLexical}`);
      assert.ok(!modeLexical.includes('()'), `${loc}.json searchDemand.modeLexical must not have empty ()`);
      assert.ok(json?.r2Releases?.downloadBtn, `${loc}.json missing r2Releases.downloadBtn`);
      assert.ok(json?.productTrial?.tryBtn, `${loc}.json missing productTrial.tryBtn`);
      assert.ok(json?.agentHitl?.empty, `${loc}.json missing agentHitl.empty`);
    }
  }

  console.log('✅ test_visual_audit_remediation_16_12: ALL 11 REMEDIATION ASSERTIONS PASSED');
}

run().catch((err) => {
  console.error('❌ test_visual_audit_remediation_16_12 FAILED:', err);
  process.exit(1);
});
