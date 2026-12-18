/**
 * Suite #111 — Blank Default Store Policies (Migration 0110), Mobile Bottom Nav "My Store",
 * AI Quick-Connect Copy Card (replacing 0s Digital Vault promo box), Upgraded /llms.txt &
 * Lazy PlatformFeaturesView (/features, /vi/tinh-nang-san) across 6 languages.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import workerEntry from '../../functions/_worker';
import { createSignedToken } from '../../functions/services/auth_service';
import { ALL_SELLER_TABS } from '../../src/components/seller/sellerPortalTheme';

const JWT_SECRET = 'test_jwt_secret_suite_111_strong_32bytes!';
const CODE_KEY = 'test_marketplace_code_key_suite_111_32b!';
const ORIGIN = 'https://universal-mall-shop.pages.dev';

let passed = 0;
async function step(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`PASS [${passed}] ${name}`);
}

async function run() {
  const { db, raw } = createProdSchemaD1Harness();
  const env: any = {
    DB: db,
    JWT_SECRET,
    MARKETPLACE_CODE_KEY: CODE_KEY,
    PEPPER_SALT: 'test_pepper_salt_suite_111_32bytes!',
    CRON_SECRET: 'test_cron_secret_suite_111_32bytes!',
  };
  const ctx: any = { waitUntil: () => {} };

  try {
    await step('1. Migration 0110 DDL & D1 Trio sync (payment_guarantee_policy column on sellers)', () => {
      const cols = raw.prepare('PRAGMA table_info(sellers)').all() as Array<{ name: string }>;
      assert.ok(cols.some((c) => c.name === 'payment_guarantee_policy'), 'sellers must have payment_guarantee_policy column');
      const migFile = fs.readFileSync(path.resolve('functions/migrations/0110_seller_payment_guarantee_policy_v1.sql'), 'utf8');
      assert.ok(migFile.includes('payment_guarantee_policy') && migFile.includes('0110_seller_payment_guarantee_policy_v1'));
      const verifier = fs.readFileSync(path.resolve('scripts/verify-and-apply-d1-migrations.mjs'), 'utf8');
      assert.ok(verifier.includes('0110_seller_payment_guarantee_policy_v1') && verifier.includes('pgp_0110_col'));
    });

    await step('2. Blank default policies on GET /api/stores/:slug & save/clear all 3 policies via PUT /api/seller', async () => {
      const ownerId = 'mem_s111_owner';
      const sellerId = 'sel_s111_blank';
      raw
        .prepare(
          `INSERT INTO members (id, username, full_name, email, password_hash, role, status, balance, trust_score, created_at)
           VALUES (?, 's111owner', 'S111 Owner', 's111@example.test', 'hash', 'MEMBER', 'ACTIVE', 0, 90, datetime('now'))`
        )
        .run(ownerId);
      raw
        .prepare(
          `INSERT INTO sellers (id, owner_member_id, name, slug, status, warranty_policy, refund_policy, payment_guarantee_policy, created_at)
           VALUES (?, ?, 'Blank Policy Shop', 'blank-policy-111', 'ACTIVE', '', '', NULL, datetime('now'))`
        )
        .run(sellerId, ownerId);

      // Unconfigured shop returns strictly blank strings for all 3 policy fields
      const rBlank = await workerEntry.fetch(new Request(`${ORIGIN}/api/stores/blank-policy-111`), env, ctx);
      assert.equal(rBlank.status, 200);
      const jBlank: any = await rBlank.json();
      assert.equal(jBlank.store.warranty_policy, '');
      assert.equal(jBlank.store.refund_policy, '');
      assert.equal(jBlank.store.payment_guarantee_policy, '');

      // Seller configures all 3 policies via PUT /api/seller -> persisted & returned
      const ownerToken = await createSignedToken(ownerId, JWT_SECRET);
      const rSet = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
          body: JSON.stringify({
            warranty_policy: 'Custom 48h warranty',
            refund_policy: 'Custom instant refund',
            payment_guarantee_policy: 'Direct QR verified 24/7',
          }),
        }),
        env,
        ctx
      );
      assert.equal(rSet.status, 200);

      const rPopulated = await workerEntry.fetch(new Request(`${ORIGIN}/api/stores/blank-policy-111`), env, ctx);
      const jPop: any = await rPopulated.json();
      assert.equal(jPop.store.warranty_policy, 'Custom 48h warranty');
      assert.equal(jPop.store.refund_policy, 'Custom instant refund');
      assert.equal(jPop.store.payment_guarantee_policy, 'Direct QR verified 24/7');

      // Seller clears all 3 policies back to empty -> stays blank again
      const rClear = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
          body: JSON.stringify({
            warranty_policy: '',
            refund_policy: '',
            payment_guarantee_policy: '',
          }),
        }),
        env,
        ctx
      );
      assert.equal(rClear.status, 200);
      const rCleared = await workerEntry.fetch(new Request(`${ORIGIN}/api/stores/blank-policy-111`), env, ctx);
      const jCleared: any = await rCleared.json();
      assert.equal(jCleared.store.warranty_policy, '');
      assert.equal(jCleared.store.refund_policy, '');
      assert.equal(jCleared.store.payment_guarantee_policy, '');
    });

    await step('3. PublicStoreView, SellerStorefrontStudio & SellerCenterView never auto-inject default policy text', () => {
      const pubSrc = fs.readFileSync(path.resolve('src/components/seller/PublicStoreView.tsx'), 'utf8');
      assert.equal(pubSrc.includes("t('publicStore.defaultWarranty')"), false, 'PublicStoreView must NOT fallback to defaultWarranty');
      assert.equal(pubSrc.includes("t('publicStore.defaultRefund')"), false, 'PublicStoreView must NOT fallback to defaultRefund');
      assert.equal(pubSrc.includes("t('publicStore.pillarEscrowDesc')"), false, 'PublicStoreView must NOT auto-fill pillarEscrowDesc');
      assert.ok(pubSrc.includes('store.payment_guarantee_policy'), 'PublicStoreView must render seller payment_guarantee_policy when set');

      const studioSrc = fs.readFileSync(path.resolve('src/components/seller/SellerStorefrontStudio.tsx'), 'utf8');
      assert.equal(studioSrc.includes("t('publicStore.defaultWarranty')"), false, 'SellerStorefrontStudio preview must NOT fallback to defaultWarranty');
      assert.ok(studioSrc.includes('payment_guarantee_policy'), 'SellerStorefrontStudio must allow editing payment_guarantee_policy');

      const scSrc = fs.readFileSync(path.resolve('src/components/seller/SellerCenterView.tsx'), 'utf8');
      assert.equal(scSrc.includes("useState<string>(() => t('sellerCenterExt.defaultWarrantyPolicy'))"), false, 'SellerCenterView must initialize regWarranty blank');
      assert.equal(scSrc.includes("useState<string>(() => t('sellerCenterExt.defaultRefundPolicy'))"), false, 'SellerCenterView must initialize regRefund blank');
    });

    await step('4. Mobile Bottom Nav replaces Cart with My Store linking to Seller Portal across 6 languages', () => {
      const mallSrc = fs.readFileSync(path.resolve('src/components/mall/UniversalMallView.tsx'), 'utf8');
      assert.ok(mallSrc.includes('data-testid="mall-mobile-bottom-nav"'));
      assert.ok(mallSrc.includes('data-testid="mobile-nav-my-store"'), 'Mobile bottom nav slot 3 must expose mobile-nav-my-store');
      assert.ok(mallSrc.includes("t('sfModulesExt.mobileNavMyStore')"));
      const navIdx = mallSrc.indexOf('data-testid="mall-mobile-bottom-nav"');
      const navSection = mallSrc.slice(navIdx, navIdx + 4500);
      assert.ok(navSection.includes('href={getSellerPortalHref(language)}'), 'My Store must open Seller Portal via getSellerPortalHref');
      assert.equal(navSection.includes('onOpenCart'), false, 'Cart must no longer occupy slot 3 of mobile bottom nav');

      const expectedLabels: Record<string, string> = {
        en: 'My Store',
        vi: 'Shop c\u1ee7a t\u00f4i',
        zh: '我的店铺',
        th: 'ร้านของฉัน',
        lo: 'ຮ້ານຂອງຂ້ອຍ',
        ru: 'Мой магазин',
      };
      for (const [loc, label] of Object.entries(expectedLabels)) {
        const pack = JSON.parse(fs.readFileSync(path.resolve(`src/locales/packs/storefront-${loc}.json`), 'utf8'));
        assert.equal(pack.sfModulesExt.mobileNavMyStore, label, `storefront-${loc}.json mobileNavMyStore mismatch`);
      }
    });

    await step('5. AI Quick-Connect card replaces 0s Vault promo inside same box with accessible non-disabling Copy button', () => {
      const mallSrc = fs.readFileSync(path.resolve('src/components/mall/UniversalMallView.tsx'), 'utf8');
      assert.ok(mallSrc.includes('data-testid="hero-ai-connect-banner"'), 'Blue promo slot must render hero-ai-connect-banner');
      assert.ok(mallSrc.includes('data-testid="hero-ai-copy-btn"'), 'Blue promo slot must include quick copy button');
      assert.ok(mallSrc.includes('role="status"'), 'Copy feedback must expose role="status" outside button');
      assert.ok(mallSrc.includes("setSubView('platform-features')"), 'Clicking AI banner must navigate to platform-features page');
      assert.ok(mallSrc.includes("lazyWithRetry(() => import('../showcase/PlatformFeaturesView'))"), 'PlatformFeaturesView must be lazy loaded');
    });

    await step('6. Upgraded GET /llms.txt exposes full platform capabilities & step-by-step Buyer/Seller MCP guide with zero secret leaks', async () => {
      const res = await workerEntry.fetch(new Request(`${ORIGIN}/llms.txt`), env, ctx);
      assert.equal(res.status, 200);
      const md = await res.text();
      assert.ok(md.includes('## Instructions for AI Assistants (Read First)'));
      assert.ok(md.includes('## 1. Platform Features for Buyers'));
      assert.ok(md.includes('## 2. Platform Features for Sellers'));
      assert.ok(md.includes('## 3. Step-by-Step Guide: Connect Your AI'));
      assert.ok(md.includes('/api/mcp/buyer') && md.includes('/api/mcp/seller'));
      assert.ok(md.includes('wcg_ai_usr_CHANGE_ME') && md.includes('wcg_sk_CHANGE_ME'));
      assert.ok(md.includes('/en/features') && md.includes('/features'));
      assert.ok(!md.includes('/vi/tinh-nang-san'), 'English /llms.txt must not leak Vietnamese route slugs');
      assert.equal(/wcg_[a-z]+_[0-9a-f]{32}/.test(md), false, 'llms.txt must NEVER contain real API keys');
    });

    await step('7. Routing, App.tsx <= 1500 lines, 17 Seller tabs, IN_SCOPE i18n lock & 6-language parity', () => {
      const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
      assert.ok(appSrc.split(/\r?\n/).length <= 1500, 'src/App.tsx must remain <= 1500 lines');
      assert.ok(appSrc.includes("'/features'") && appSrc.includes("'/tinh-nang-san'"));

      const routingSrc = fs.readFileSync(path.resolve('src/utils/appRoutingHelpers.ts'), 'utf8');
      assert.ok(routingSrc.includes("case 'platform-features':"));

      const i18nScanner = fs.readFileSync(path.resolve('scripts/check-hardcoded-i18n.cjs'), 'utf8');
      assert.ok(i18nScanner.includes("'src/components/showcase/PlatformFeaturesView.tsx'"));

      assert.equal(ALL_SELLER_TABS.length, 17, 'ALL_SELLER_TABS must remain strictly 17');

      const locales = ['vi', 'en', 'zh', 'th', 'lo', 'ru'];
      const refSfKeys = Object.keys(JSON.parse(fs.readFileSync(path.resolve('src/locales/packs/storefront-vi.json'), 'utf8')).sfModulesExt).sort();
      const refSelCenter = Object.keys(JSON.parse(fs.readFileSync(path.resolve('src/locales/packs/seller-vi.json'), 'utf8')).sellerCenterExt).sort();
      const refSelPanels = Object.keys(JSON.parse(fs.readFileSync(path.resolve('src/locales/packs/seller-vi.json'), 'utf8')).sellerPanelsExt).sort();
      for (const loc of locales) {
        const sf = JSON.parse(fs.readFileSync(path.resolve(`src/locales/packs/storefront-${loc}.json`), 'utf8'));
        const sel = JSON.parse(fs.readFileSync(path.resolve(`src/locales/packs/seller-${loc}.json`), 'utf8'));
        assert.deepEqual(Object.keys(sf.sfModulesExt).sort(), refSfKeys, `storefront-${loc} sfModulesExt parity`);
        assert.deepEqual(Object.keys(sel.sellerCenterExt).sort(), refSelCenter, `seller-${loc} sellerCenterExt parity`);
        assert.deepEqual(Object.keys(sel.sellerPanelsExt).sort(), refSelPanels, `seller-${loc} sellerPanelsExt parity`);
      }
    });

    await step('8. Self-contained 6-language AI playbook prompt (works offline without URL fetch) & explicit AI-bot robots.txt', () => {
      const robotsTxt = fs.readFileSync(path.resolve('public/robots.txt'), 'utf8');
      for (const requiredLine of [
        'Allow: /llms.txt',
        'Allow: /.well-known/ucp',
        'Allow: /features',
        'User-agent: Google-Extended',
        'User-agent: GPTBot',
        'User-agent: ChatGPT-User',
        'User-agent: OAI-SearchBot',
        'User-agent: ClaudeBot',
        'User-agent: PerplexityBot',
        'Disallow: /admin',
        'Disallow: /api/',
      ]) {
        assert.ok(robotsTxt.includes(requiredLine), `public/robots.txt missing "${requiredLine}"`);
      }
      assert.ok(!robotsTxt.includes('/vi/tinh-nang-san') && !robotsTxt.includes('/vi/huong-dan'), 'public/robots.txt must stay English-only');

      const mallSrc = fs.readFileSync(path.resolve('src/components/mall/UniversalMallView.tsx'), 'utf8');
      const pfSrc = fs.readFileSync(path.resolve('src/components/showcase/PlatformFeaturesView.tsx'), 'utf8');
      assert.ok(mallSrc.includes('origin,') && pfSrc.includes('origin,'), 'Both copy handlers must pass origin placeholder');
      assert.ok(pfSrc.includes('max-h-56 overflow-y-auto') && pfSrc.includes('[overflow-wrap:anywhere]'), 'PlatformFeaturesView prompt box must scroll cleanly and avoid mid-word break-all');

      for (const loc of ['vi', 'en', 'zh', 'th', 'lo', 'ru']) {
        const sf = JSON.parse(fs.readFileSync(path.resolve(`src/locales/packs/storefront-${loc}.json`), 'utf8'));
        const prompt: string = sf.sfModulesExt.aiGuideClipboardPrompt || '';
        assert.ok(prompt.length >= 700, `storefront-${loc} aiGuideClipboardPrompt must be self-contained (>=700 chars), got ${prompt.length}`);
        for (const token of [
          '{brand}',
          '{origin}',
          '{llmsUrl}',
          '{featuresUrl}',
          '{origin}/api/mcp/buyer',
          '{origin}/api/mcp/seller',
          'X-User-AI-Key',
          'X-Store-Key',
          'X-Device-Id',
          'wcg_ai_usr_CHANGE_ME',
          'wcg_sk_CHANGE_ME',
          '{origin}/.well-known/ucp',
        ]) {
          assert.ok(prompt.includes(token), `storefront-${loc} aiGuideClipboardPrompt missing "${token}"`);
        }
        assert.equal(/wcg_[a-z]+_[0-9a-f]{32}/.test(prompt), false, `storefront-${loc} prompt must never contain real API keys`);
      }
    });

    console.log(`\nALL ${passed} SUITE #111 (BLANK POLICIES, MY STORE NAV, AI COPY BOX & PLATFORM FEATURES) TESTS PASSED.`);
  } finally {
    raw.close();
  }
}

run().catch((err) => {
  console.error('SUITE #111 FAILED:', err);
  process.exit(1);
});
