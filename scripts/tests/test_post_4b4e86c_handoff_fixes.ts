/**
 * Post-4b4e86c / 6124f6c Consolidated Handoff Verification Suite
 * (Muse #5, #6, #7 + Koda #1, #2, #5, #6, #7 — plus cross-check of M3/M4 guards)
 *
 * Covers:
 * 1. M5: Auth return state controller (`createAuthReturnController`, `getProductRestoreFocusSelectors`)
 *        for desktop-buy, mobile-buy, watch, offer-banner, reviews — single-consumption guarantee on
 *        `onSuccess` + `onClose('success')`, cancel restore on Escape/X/backdrop, header/external clear.
 * 2. M6: Server-backed product-seller trust badge SSOT (`resolveStorefrontTrustBadge`,
 *        `resolveStorefrontPromoBadge`, `resolveCartStoreTrustBadge`) + real SQLite D1 backend verification
 *        of `GET /api/products/[id]` and `filterLiveClientCartItems` (`functions/api/cart/index.ts`):
 *        - official `seller_universal_mall` ACTIVE -> `Mall`
 *        - partner `anhlinh` ACTIVE -> `Verified` (localized VI/EN)
 *        - `TRIAL` shop -> `null`
 *        - missing status -> `null`
 *        - slug-only (`seller_slug: 'universal-mall-official'`) -> `null`
 *        - legacy cart item carrying fallback `sellerId: 'seller_universal_mall'` for real `anhlinh` product
 *          -> resolved to `Verified` (NOT `Mall`!), and unknown product -> `null`
 *        - custom promo badge separated from certification badge & anti-impersonation filter.
 * 3. M7: Escrow protection shortcut & Vault copy (`vi.json`, `en.json`, `UniversalMallView.tsx`):
 *        48h / 168h copy, legacy exact title normalization, custom Admin title preservation.
 * 4. K7: `PeerMarketModule` independent 3-slice state validators (`validatePeerConfigResponse`,
 *        `validatePeerSellersResponse`, `validatePeerReportsResponse`, `canEditPeerConfigFields`,
 *        `canEditPeerPilotSellers`, `canSavePeerConfig`) + runtime guard in `PeerMarketModule.tsx`.
 * 5. K1/K6: Full every-file SHA-256 `dist/` manifest verification via `deploy-all.mjs --use-verified-dist`
 *        (`--verify-manifest-only --skip-sha-check`) on an isolated fixture:
 *        - clean fixture -> PASS
 *        - same-byte-length JS tamper -> FAIL (`HASH_OR_SIZE_MISMATCH`)
 *        - extra file -> FAIL (`EXTRA_FILES`)
 *        - missing file -> FAIL (`MISSING_FILES`)
 *        - missing `--manifest` / manifest inside `dist/` -> FAIL.
 * 6. K5/K6: Strict `tscPass2 <= 1601` baseline gate (`evaluateTscPass2Baseline`) & UTF-8 log guard
 *        self-exclusion + UTF-16LE/NUL detection (`check-docs-logs-utf8.mjs`).
 * 7. K2: Atomic CAS description transition (`executeK2AtomicDescriptionTransition`) on isolated SQLite fixture
 *        matching production `store_products.seller_id IS NULL`:
 *        - mid-flight concurrent edit / snapshot drift -> atomic rollback (0 rows changed across all 3 locations)
 *        - clean apply -> updates ONLY `description` across `seller_products`, `store_products`, snapshot JSON
 *          (prices untouched) + bumps `catalog_epoch`
 *        - clean rollback -> restores `'k'` / `'a'`, and aborts atomically if seller edited post-apply.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

import {
  createAuthReturnController,
  getProductRestoreFocusSelectors,
} from '../../src/utils/authReturnContext';
import {
  presentStorefrontProductCard,
  resolveCartStoreTrustBadge,
  resolveStorefrontPromoBadge,
  resolveStorefrontTrustBadge,
} from '../../src/utils/productCardPresenter';
import {
  canEditPeerConfigFields,
  canEditPeerPilotSellers,
  canSavePeerConfig,
  validatePeerConfigResponse,
  validatePeerReportsResponse,
  validatePeerSellersResponse,
} from '../../src/admin/utils/peerMarketAdminState';
import { filterLiveClientCartItems } from '../../functions/api/cart/index';
import { onRequestGet as getProductDetail } from '../../functions/api/products/[id]';
import {
  computeDistManifest,
  verifyDistAgainstManifest,
  writeDistManifestFile,
} from '../lib/dist-manifest.mjs';
import {
  evaluateTscPass2Baseline,
  TSC_PASS2_BASELINE_CURRENT,
} from '../run-release-verification.mjs';
import {
  executeK2AtomicDescriptionTransition,
  K2_CATALOG_EPOCH_KEY,
  K2_DEFAULT_PROPOSALS,
  K2_SNAPSHOT_KEY,
  K2_TARGET_SELLER_ID,
} from '../update-real-products-descriptions.mjs';

const REPO_ROOT = path.resolve(process.cwd());

let passed = 0;
let failed = 0;

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`  ❌ ${name}\n     ${err?.stack || err?.message || err}`);
    failed++;
  }
}

function createSqliteD1(opts: { onBeforeRun?: (sql: string, params: any[]) => void | Promise<void> } = {}) {
  const sqlite = new DatabaseSync(':memory:');

  const runExec = (sql: string, params: any[]) => {
    const stmt = sqlite.prepare(sql);
    const trimmed = sql.trim().toUpperCase();
    const isSelect = trimmed.startsWith('SELECT') || trimmed.startsWith('PRAGMA') || trimmed.startsWith('WITH');
    if (isSelect) {
      return { success: true, results: stmt.all(...params), meta: { changes: 0 } };
    }
    const info = stmt.run(...params);
    return {
      success: true,
      results: [],
      meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) },
    };
  };

  const makePrepared = (sql: string, bound: any[] = []): any => ({
    _sql: sql,
    _bound: bound,
    bind(...args: any[]) {
      return makePrepared(sql, args);
    },
    async first<T = any>(col?: string): Promise<T | null> {
      if (opts.onBeforeRun) await opts.onBeforeRun(sql, bound);
      const row = sqlite.prepare(sql).get(...bound) as any;
      if (!row) return null;
      return col ? (row[col] ?? null) : row;
    },
    async all<T = any>(): Promise<{ success: boolean; results: T[] }> {
      if (opts.onBeforeRun) await opts.onBeforeRun(sql, bound);
      const results = sqlite.prepare(sql).all(...bound) as T[];
      return { success: true, results };
    },
    async run() {
      if (opts.onBeforeRun) await opts.onBeforeRun(sql, bound);
      return runExec(sql, bound);
    },
  });

  return {
    sqlite,
    prepare(sql: string) {
      return makePrepared(sql, []);
    },
    async batch(stmts: any[]) {
      const results: any[] = [];
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        for (const s of stmts) {
          if (opts.onBeforeRun) await opts.onBeforeRun(s._sql, s._bound || []);
          results.push(runExec(s._sql, s._bound || []));
        }
        sqlite.exec('COMMIT');
        return results;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
    async exec(sql: string) {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
  };
}

function runNodeScript(scriptRelPath: string, args: string[]) {
  const res = spawnSync(process.execPath, [path.join(REPO_ROOT, scriptRelPath), ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  });
  return {
    status: typeof res.status === 'number' ? res.status : 1,
    stdout: String(res.stdout || ''),
    stderr: String(res.stderr || ''),
    combined: `${res.stdout || ''}\n${res.stderr || ''}`,
  };
}

async function main() {
  console.log('\n=== Post-4b4e86c Handoff Verification Suite ===\n');

  // -------------------------------------------------------------------------
  // 1. Muse #5: Auth Return Context & Focus Selector Priority
  // -------------------------------------------------------------------------
  await test('M5.1: AuthReturnController preserves exact product/package/slot on cancel & consumes strictly once on success', () => {
    const ctrl = createAuthReturnController<{ id: string; title: string }>();
    const prod = { id: 'sprod_1795767222488_bfar8', title: 'Hiep Khach Hanh VIP Giftcode Bundle' };

    // Cancel flow (Escape / X / backdrop)
    ctrl.captureFromProduct({ product: prod, packageId: 'pkg_vip_2', triggerSlot: 'mobile-buy' });
    assert(ctrl.peek()?.packageId === 'pkg_vip_2', 'peek should expose pending packageId');
    const cancelled = ctrl.consumeOnClose('cancel');
    assert(cancelled?.product.id === prod.id, 'cancel must return exact product');
    assert(cancelled?.packageId === 'pkg_vip_2', 'cancel must return exact packageId');
    assert(cancelled?.triggerSlot === 'mobile-buy', 'cancel must return exact triggerSlot');
    assert(ctrl.consumeOnClose('cancel') === null, 'second cancel consume must return null');

    // Success flow: AuthModal calls onSuccess(user) then onClose('success')
    ctrl.captureFromProduct({ product: prod, packageId: 'pkg_vip_3', triggerSlot: 'desktop-buy' });
    const succeeded = ctrl.consumeOnSuccess();
    assert(succeeded?.product.id === prod.id && succeeded?.packageId === 'pkg_vip_3', 'success must return context');
    // Even if onClose() is called without reason or with 'success', cancel path MUST NOT run!
    assert(ctrl.consumeOnClose('success') === null, 'onClose(success) after onSuccess must return null');
    assert(ctrl.consumeOnClose('cancel') === null, 'stale cancel after success must return null');

    // Header / standalone auth entry clears stale product context
    ctrl.captureFromProduct({ product: prod, packageId: 'pkg_vip_4', triggerSlot: 'reviews' });
    ctrl.clearForHeaderOrExternal();
    assert(ctrl.peek() === null, 'header entry must clear pending product context');
    assert(ctrl.consumeOnClose('cancel') === null, 'closing header auth must NOT reopen product modal');

    // Focus selector fallback chains
    assert(
      getProductRestoreFocusSelectors('mobile-buy')[0] === '[data-auth-trigger="mobile-buy"]',
      'mobile-buy prioritizes mobile CTA'
    );
    assert(
      getProductRestoreFocusSelectors('desktop-buy')[0] === '[data-auth-trigger="desktop-buy"]',
      'desktop-buy prioritizes desktop CTA'
    );
    const revCancelSelectors = getProductRestoreFocusSelectors('reviews', 'cancel');
    const revSuccessSelectors = getProductRestoreFocusSelectors('reviews', 'success');
    assert(
      revCancelSelectors[0] === '[data-auth-trigger="reviews"]' &&
        revCancelSelectors.includes('[data-auth-trigger="reviews-retry"]') &&
        revCancelSelectors.includes('[data-auth-trigger="reviews-heading"]') &&
        !revCancelSelectors.includes('[data-auth-trigger="desktop-buy"]') &&
        !revCancelSelectors.includes('[data-auth-trigger="mobile-buy"]'),
      'reviews cancel focus chain must stay strictly inside reviews region (never fall back to buy CTA)'
    );
    assert(
      revSuccessSelectors[0] === '[data-auth-trigger="reviews-input"]' &&
        revSuccessSelectors.includes('[data-auth-trigger="reviews-heading"]') &&
        !revSuccessSelectors.includes('[data-auth-trigger="desktop-buy"]'),
      'reviews success focus chain must prioritize reviews-input then reviews-heading without buy CTA fallback'
    );
  });

  // -------------------------------------------------------------------------
  // 2. Muse #6: Server-Backed Trust Badges & Cart Legacy Owner Guard
  // -------------------------------------------------------------------------
  await test('M6.1: resolveStorefrontTrustBadge enforces strict server evidence (0 slug inference) & separates promoBadge', () => {
    // 1. Official ACTIVE -> Mall
    const mallVi = resolveStorefrontTrustBadge(
      { seller_id: 'seller_universal_mall', seller_status: 'ACTIVE', is_official: true, seller_verified: false },
      'vi'
    );
    assert(mallVi?.tone === 'mall' && mallVi.label === 'Mall', 'official ACTIVE must resolve to Mall');

    // 2. Partner ACTIVE (anhlinh) -> Verified (VI/EN)
    const partnerEn = resolveStorefrontTrustBadge(
      { seller_id: 'sel_1795766960320_2612w', seller_slug: 'anhlinh', seller_status: 'ACTIVE', seller_verified: true, is_official: false },
      'en'
    );
    const partnerVi = resolveStorefrontTrustBadge(
      { seller_id: 'sel_1795766960320_2612w', seller_slug: 'anhlinh', seller_status: 'ACTIVE', seller_verified: true, is_official: false },
      'vi'
    );
    assert(partnerEn?.tone === 'verified' && partnerEn.label === 'Verified', 'partner ACTIVE EN must be Verified');
    assert(partnerVi?.tone === 'verified' && partnerVi.label === '\u0110\u00e3 x\u00e1c minh', 'partner ACTIVE VI must resolve to localized Verified label');

    // 3. TRIAL / PENDING / SUSPENDED -> null
    for (const badStatus of ['TRIAL', 'PENDING', 'SUSPENDED', 'REJECTED']) {
      assert(
        resolveStorefrontTrustBadge({ seller_id: 'sel_x', seller_status: badStatus, seller_verified: false }, 'en') === null,
        `status=${badStatus} must hide trust badge`
      );
      assert(
        resolveStorefrontTrustBadge({ seller_id: 'sel_x', seller_status: badStatus, seller_verified: true }, 'en') === null,
        `status=${badStatus} must override seller_verified=true`
      );
    }

    // 4. Missing status (seller_id present, no seller_status / seller_verified) -> null
    assert(
      resolveStorefrontTrustBadge({ seller_id: 'sel_1795766960320_2612w', seller_slug: 'anhlinh' }, 'en') === null,
      'missing status must hide trust badge'
    );

    // 5. Slug-only ('universal-mall' / 'universal-mall-official') without is_official -> null
    assert(
      resolveStorefrontTrustBadge({ seller_slug: 'universal-mall', seller_id: 'seller_universal_mall' }, 'en') === null,
      'bare seller_slug=universal-mall or seller_id without is_official must NOT infer Mall'
    );
    assert(
      resolveStorefrontTrustBadge({ seller_slug: 'universal-mall-official' }, 'en') === null,
      'bare seller_slug=universal-mall-official must NOT infer Mall'
    );

    // 6. Promo badge separation & anti-impersonation
    assert(resolveStorefrontPromoBadge('VIP Deal') === 'VIP Deal', 'custom promo pill preserved');
    for (const impersonated of ['Mall', 'Verified', '\u0110\u00e3 x\u00e1c minh', 'Official', 'Ch\u00ednh h\u00e3ng', 'H\u00e0ng s\u1ed1']) {
      assert(
        resolveStorefrontPromoBadge(impersonated) === null,
        `impersonated/generic promo badge "${impersonated}" must be stripped`
      );
    }

    const card = presentStorefrontProductCard(
      {
        id: 'p1',
        title: 'Partner Item',
        current_price: 90,
        original_price: 99,
        stock_quantity: 5,
        seller_id: 'sel_1795766960320_2612w',
        seller_status: 'ACTIVE',
        seller_verified: true,
        is_official: false,
        badge: 'Hot Drop',
      },
      { language: 'en', formatCurrency: (n) => `${n} Core`, buttonBehavior: 'buy_now' }
    );
    assert(card.trustBadge?.tone === 'verified' && card.trustBadge.label === 'Verified', 'card trustBadge Verified');
    assert(card.promoBadge === 'Hot Drop', 'card promoBadge separated cleanly');
  });

  await test('M6.2: Real SQLite D1 backend /api/products/[id] & /api/cart prevent fallback seller_universal_mall Mall hijack', async () => {
    const db = createSqliteD1();
    db.sqlite.exec(`
      CREATE TABLE sellers (
        id TEXT PRIMARY KEY,
        name TEXT,
        slug TEXT,
        status TEXT,
        deleted_at TEXT
      );
      CREATE TABLE seller_products (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        origin_product_id TEXT,
        name TEXT NOT NULL,
        description TEXT,
        price_core REAL NOT NULL,
        original_price_core REAL,
        cover_url TEXT,
        images_json TEXT,
        specs_json TEXT,
        variants_json TEXT,
        product_type TEXT,
        fulfillment_mode TEXT,
        stock_quantity INTEGER DEFAULT 0,
        status TEXT DEFAULT 'APPROVED',
        is_paused INTEGER DEFAULT 0,
        deleted_at TEXT,
        created_at TEXT,
        updated_at TEXT
      );
      CREATE TABLE seller_codes (
        id TEXT PRIMARY KEY,
        product_id TEXT,
        status TEXT,
        deleted_at TEXT
      );
      CREATE TABLE seller_orders (
        id TEXT PRIMARY KEY,
        product_id TEXT,
        status TEXT
      );
      CREATE TABLE products (
        id TEXT PRIMARY KEY,
        title TEXT,
        slug TEXT,
        is_active INTEGER DEFAULT 1
      );
      CREATE TABLE store_products (
        id TEXT PRIMARY KEY,
        seller_id TEXT,
        title TEXT,
        cover_image_url TEXT,
        game_icon_url TEXT,
        is_active INTEGER DEFAULT 1
      );

      INSERT INTO sellers (id, name, slug, status) VALUES
        ('seller_universal_mall', 'Universal Mall Official', 'universal-mall-official', 'ACTIVE'),
        ('sel_1795766960320_2612w', 'anhlinh', 'anhlinh', 'ACTIVE'),
        ('sel_trial_01', 'Trial Shop', 'trial-shop', 'TRIAL');

      INSERT INTO seller_products (id, seller_id, name, description, price_core, original_price_core, cover_url, product_type, status) VALUES
        ('prod_official_1', 'seller_universal_mall', 'Official Item', 'desc', 100, 120, 'https://img/1.webp', 'digital', 'APPROVED'),
        ('sprod_1795767222488_bfar8', 'sel_1795766960320_2612w', 'Hiep Khach Hanh VIP Giftcode Bundle', 'a', 90, 99, 'https://img/2.webp', 'digital', 'APPROVED'),
        ('prod_trial_1', 'sel_trial_01', 'Trial Item', 'desc', 50, 60, 'https://img/3.webp', 'digital', 'APPROVED');

      INSERT INTO seller_codes (id, product_id, status) VALUES
        ('c1', 'prod_official_1', 'IN_STOCK'),
        ('c2', 'sprod_1795767222488_bfar8', 'IN_STOCK'),
        ('c3', 'prod_trial_1', 'IN_STOCK');

      INSERT INTO store_products (id, seller_id, title, is_active) VALUES
        ('sprod_1795767222488_bfar8', NULL, 'Hiep Khach Hanh VIP Giftcode Bundle', 1),
        ('prod_orphan_store_only', NULL, 'Legacy Store Mirror Only', 1);
    `);

    // A) /api/products/[id] returns exact server-derived flags for official, ACTIVE partner, and TRIAL
    const fetchDetail = async (id: string) => {
      const res = await getProductDetail({
        request: new Request(`https://example.com/api/products/${id}`),
        env: { DB: db } as any,
        params: { id },
      } as any);
      return (await res.json()) as any;
    };

    const dOfficial = await fetchDetail('prod_official_1');
    assert(dOfficial.success && dOfficial.data.is_official === true && dOfficial.data.seller_verified === false && dOfficial.data.seller_status === 'ACTIVE', 'official product detail must have is_official=true');

    const dAnhlinh = await fetchDetail('sprod_1795767222488_bfar8');
    assert(dAnhlinh.success && dAnhlinh.data.is_official === false && dAnhlinh.data.seller_verified === true && dAnhlinh.data.seller_status === 'ACTIVE', 'anhlinh detail must have seller_verified=true, is_official=false');

    const dTrial = await fetchDetail('prod_trial_1');
    assert(dTrial.success && dTrial.data.is_official === false && dTrial.data.seller_verified === false && dTrial.data.seller_status === 'TRIAL', 'TRIAL detail must have seller_verified=false, is_official=false');

    // B) Legacy cart item carrying fallback `sellerId: 'seller_universal_mall'` for `anhlinh` product MUST NOT get Mall!
    const filtered = await filterLiveClientCartItems(db as any, [
      {
        productId: 'sprod_1795767222488_bfar8',
        productName: 'Hiep Khach Hanh VIP Giftcode Bundle',
        priceCore: 90,
        sellerId: 'seller_universal_mall', // legacy fallback grouping id!
        sellerSlug: 'universal-mall-official',
        quantity: 1,
      },
      {
        productId: 'prod_orphan_store_only',
        productName: 'Legacy Store Mirror Only',
        priceCore: 20,
        sellerId: 'seller_universal_mall', // legacy fallback with NO seller_products owner!
        quantity: 1,
      },
    ]);

    assert(filtered.length === 2, 'both live items remain in cart');
    const anhlinhCartItem = filtered.find((i) => i.productId === 'sprod_1795767222488_bfar8')!;
    // Checkout grouping sellerId is untouched, while trust metadata reflects real owner anhlinh
    assert(anhlinhCartItem.sellerId === 'seller_universal_mall', 'checkout grouping sellerId preserved');
    assert(anhlinhCartItem.trustOwnerSellerId === 'sel_1795766960320_2612w', 'real trust owner resolved to anhlinh');
    assert(anhlinhCartItem.isOfficial === false && anhlinhCartItem.sellerVerified === true, 'cart item marked verified, NOT official');

    const badgeAnhlinhCart = resolveCartStoreTrustBadge([anhlinhCartItem], [], 'en');
    assert(badgeAnhlinhCart?.tone === 'verified' && badgeAnhlinhCart.label === 'Verified', 'legacy cart group for anhlinh resolves to Verified (NOT Mall)');

    const orphanCartItem = filtered.find((i) => i.productId === 'prod_orphan_store_only')!;
    const badgeOrphanCart = resolveCartStoreTrustBadge([orphanCartItem], [], 'en');
    assert(badgeOrphanCart === null, 'legacy cart item without verified owner resolves to null (NEVER Mall)');

    // C) Public /api/sync-lite storeProducts projection preserves server-derived seller trust evidence
    const syncLiteSrc = fs.readFileSync(path.join(REPO_ROOT, 'functions/api/sync-lite.ts'), 'utf8');
    assert(
      syncLiteSrc.includes('seller_status: p.seller_status') &&
        syncLiteSrc.includes('seller_verified: Boolean(p.seller_verified)') &&
        syncLiteSrc.includes('is_official: Boolean(p.is_official)'),
      'sync-lite.ts must project seller_status, seller_verified, and is_official into public storeProducts'
    );
  });

  // -------------------------------------------------------------------------
  // 3. Muse #7: Escrow Protection 48h / 168h Copy Consistency
  // -------------------------------------------------------------------------
  await test('M7.1: vi.json, en.json & UniversalMallView.tsx align protection labels to 48h / 168h while preserving custom Admin titles', () => {
    const vi = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/locales/vi.json'), 'utf8'));
    const en = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/locales/en.json'), 'utf8'));
    const umv = fs.readFileSync(path.join(REPO_ROOT, 'src/components/mall/UniversalMallView.tsx'), 'utf8');

    assert(vi.mall.services.protection168h.includes('48h') && vi.mall.services.protection168h.includes('168h'), 'vi protection168h includes 48h & 168h');
    assert(en.mall.services.protection168h.includes('48h') && en.mall.services.protection168h.includes('168h'), 'en protection168h includes 48h & 168h');
    assert(vi.homepageSectionsModule.subsections.shortcut_protection_168h.name.includes('48h'), 'vi admin subsection name includes 48h');
    assert(en.homepageSectionsModule.subsections.shortcut_protection_168h.name.includes('48h'), 'en admin subsection name includes 48h');
    assert(!/^B\u1ea3o H\u1ed9 168H$/i.test(vi.mall.services.protection168h.trim()), 'legacy 168H Protection VI label replaced in vi.json');
    assert(!/^168H Protection$/i.test(en.mall.services.protection168h.trim()), 'legacy 168H Protection replaced in en.json');
    assert(umv.includes('isLegacy168Only') && umv.includes('resolvedProtectionLabel'), 'UniversalMallView normalizes legacy exact 168H override while preserving custom Admin titles');
    assert(
      umv.includes('48h digital / 168h physical escrow') &&
        umv.includes('48h/168h'),
      'UniversalMallView vault/guarantee cards mention 48h/168h escrow'
    );
  });

  // -------------------------------------------------------------------------
  // 4. Koda #7: PeerMarketModule Independent Slice State & Save Guard
  // -------------------------------------------------------------------------
  await test('K7.1: PeerMarketModule state guards lock Save until BOTH config & sellers are valid while isolating reports errors', () => {
    assert(!validatePeerConfigResponse(false, null).ok, 'HTTP error invalidates config');
    assert(!validatePeerConfigResponse(true, { success: true, config: { enabled: 'yes' } }).ok, 'malformed schema invalidates config');
    const validCfg = validatePeerConfigResponse(true, {
      success: true,
      config: { enabled: true, allow_create: false, pilot_open_all_sellers: false, pilot_seller_ids: ['sel_1'], default_hold_hours: 24, default_offer_ttl_hours: 48 },
    });
    assert(validCfg.ok && validCfg.config.enabled === true && validCfg.config.pilot_seller_ids[0] === 'sel_1', 'valid config parsed');

    assert(!validatePeerSellersResponse(true, { success: true, sellers: null }).ok, 'non-array sellers rejected');
    assert(validatePeerSellersResponse(true, { success: true, sellers: [] }).ok, 'genuinely empty sellers array accepted');
    assert(!validatePeerReportsResponse(false, { error: '500' }).ok, 'reports error detected');

    // Matrix for Save button & runtime guard
    assert(!canSavePeerConfig({ status: 'loading' }, { status: 'ready' }, false), 'loading config locks Save');
    assert(!canSavePeerConfig({ status: 'error' }, { status: 'ready' }, false), 'config error locks Save');
    assert(!canSavePeerConfig({ status: 'ready' }, { status: 'loading' }, false), 'loading sellers locks Save');
    assert(!canSavePeerConfig({ status: 'ready' }, { status: 'error' }, false), 'sellers error locks Save');
    assert(!canSavePeerConfig({ status: 'ready' }, { status: 'ready' }, true), 'in-flight saving locks Save');
    assert(canSavePeerConfig({ status: 'ready' }, { status: 'ready' }, false), 'both ready allows Save (independent of reports slice)');
    assert(!canEditPeerConfigFields({ status: 'error' }) && canEditPeerConfigFields({ status: 'ready' }), 'config fields gated by configSlice');
    assert(!canEditPeerPilotSellers({ status: 'ready' }, { status: 'error' }) && canEditPeerPilotSellers({ status: 'ready' }, { status: 'ready' }), 'pilot chips gated by both slices');

    const modSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/modules/PeerMarketModule.tsx'), 'utf8');
    assert(
      /if\s*\(!canSavePeerConfig\(configSlice,\s*sellersSlice,\s*saving\)\)\s*\{\s*return;\s*\}/.test(modSrc),
      'handleSaveConfig enforces runtime guard'
    );
  });

  // -------------------------------------------------------------------------
  // 5. Koda #1 / #6: Full Every-File SHA-256 Dist Manifest Gate
  // -------------------------------------------------------------------------
  await test('K1/K6: deploy-all.mjs full-file SHA-256 manifest gate blocks same-length tamper, extra file, missing file & inside-dist manifest', () => {
    const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'um-manifest-test-'));
    const fixtureDist = path.join(tmpBase, 'dist');
    const manifestPath = path.join(tmpBase, '.verified-dist-manifest.json');
    try {
      fs.mkdirSync(path.join(fixtureDist, 'assets'), { recursive: true });
      fs.writeFileSync(path.join(fixtureDist, 'index.html'), '<!doctype html><html><body>OK</body></html>', 'utf8');
      fs.writeFileSync(path.join(fixtureDist, '_worker.js'), 'export default { fetch() { return new Response("ok"); } };', 'utf8');
      fs.writeFileSync(path.join(fixtureDist, 'assets', 'AdminApp-ABC12345.js'), 'console.log("admin-v1");', 'utf8');
      fs.writeFileSync(path.join(fixtureDist, 'assets', 'index-XYZ98765.js'), 'console.log("storefront-v1");', 'utf8');

      const manifest = computeDistManifest({ distDir: fixtureDist, sha: 'fixture1', buildTime: '2026-12-06T00:00:00Z' });
      writeDistManifestFile(manifest, manifestPath, fixtureDist);

      // Case 0: Refusing manifest placed inside dist/
      let threwInside = false;
      try {
        writeDistManifestFile(manifest, path.join(fixtureDist, '.manifest.json'), fixtureDist);
      } catch {
        threwInside = true;
      }
      assert(threwInside, 'writeDistManifestFile must reject path inside distDir');

      // Case 1: Clean unmodified fixture passes via deploy-all.mjs --verify-manifest-only
      const rClean = runNodeScript('scripts/deploy-all.mjs', [
        '--use-verified-dist',
        fixtureDist,
        '--manifest',
        manifestPath,
        '--verify-manifest-only',
        '--skip-sha-check',
      ]);
      assert(rClean.status === 0 && rClean.combined.includes('DIST_MANIFEST_VERIFIED=true'), `clean fixture must pass, got: ${rClean.combined}`);

      // Case 2: Same-byte-length tamper on storefront JS MUST fail!
      const sfPath = path.join(fixtureDist, 'assets', 'index-XYZ98765.js');
      const origContent = fs.readFileSync(sfPath, 'utf8');
      const tamperedSameLen = 'console.log("storefront-v2");';
      assert(Buffer.byteLength(origContent, 'utf8') === Buffer.byteLength(tamperedSameLen, 'utf8'), 'tampered JS must have exact same byte length');
      fs.writeFileSync(sfPath, tamperedSameLen, 'utf8');
      const rTamper = runNodeScript('scripts/deploy-all.mjs', [
        '--use-verified-dist',
        fixtureDist,
        '--manifest',
        manifestPath,
        '--verify-manifest-only',
        '--skip-sha-check',
      ]);
      assert(
        rTamper.status !== 0 && rTamper.combined.includes('HASH_OR_SIZE_MISMATCH') && rTamper.combined.includes('DIST_MANIFEST_VERIFIED=false'),
        `same-length tamper must be blocked, got: ${rTamper.combined}`
      );
      fs.writeFileSync(sfPath, origContent, 'utf8');

      // Case 3: Extra file MUST fail!
      const extraFile = path.join(fixtureDist, 'assets', 'stale-old-chunk.js');
      fs.writeFileSync(extraFile, 'stale', 'utf8');
      const rExtra = runNodeScript('scripts/deploy-all.mjs', [
        '--use-verified-dist',
        fixtureDist,
        '--manifest',
        manifestPath,
        '--verify-manifest-only',
        '--skip-sha-check',
      ]);
      assert(rExtra.status !== 0 && rExtra.combined.includes('EXTRA_FILES'), `extra file must fail, got: ${rExtra.combined}`);
      fs.rmSync(extraFile, { force: true });

      // Case 4: Missing file MUST fail!
      fs.rmSync(sfPath, { force: true });
      const rMissing = runNodeScript('scripts/deploy-all.mjs', [
        '--use-verified-dist',
        fixtureDist,
        '--manifest',
        manifestPath,
        '--verify-manifest-only',
        '--skip-sha-check',
      ]);
      assert(rMissing.status !== 0 && rMissing.combined.includes('MISSING_FILES'), `missing file must fail, got: ${rMissing.combined}`);
      fs.writeFileSync(sfPath, origContent, 'utf8');

      // Case 5: Missing --manifest argument MUST fail!
      const rNoManifest = runNodeScript('scripts/deploy-all.mjs', [
        '--use-verified-dist',
        fixtureDist,
        '--verify-manifest-only',
        '--skip-sha-check',
      ]);
      assert(rNoManifest.status !== 0 && rNoManifest.combined.includes('requires explicit --manifest'), 'missing --manifest must fail');

      // Direct API check for inside-dist manifest rejection on verify
      fs.writeFileSync(path.join(fixtureDist, 'bad-manifest.json'), fs.readFileSync(manifestPath, 'utf8'), 'utf8');
      const vInside = verifyDistAgainstManifest({ distDir: fixtureDist, manifestPath: path.join(fixtureDist, 'bad-manifest.json') });
      assert(!vInside.ok && vInside.errors.some((e) => e.includes('MANIFEST_INSIDE_DIST')), 'verify must reject manifest inside dist/');
    } finally {
      fs.rmSync(tmpBase, { recursive: true, force: true });
    }
  });

  // -------------------------------------------------------------------------
  // 6. Koda #5 / #6: Strict tscPass2 <= 1601 Gate & UTF-8 Log Guard
  // -------------------------------------------------------------------------
  await test('K5/K6: tscPass2 baseline blocks 1602, passes <=1601, and UTF-8 log guard detects UTF-16LE without self-scan race', () => {
    assert(TSC_PASS2_BASELINE_CURRENT === 1601, 'current tscPass2 baseline must be 1601');
    const e1602 = evaluateTscPass2Baseline(1602);
    assert(e1602.baselineGatePassed === false && e1602.deltaVsCurrentBaseline === 1, '1602 errors MUST fail strict <= 1601 gate');
    const e1601 = evaluateTscPass2Baseline(1601);
    assert(e1601.baselineGatePassed === true && e1601.deltaVsCurrentBaseline === 0, '1601 errors passes baseline');
    const e1595 = evaluateTscPass2Baseline(1595);
    assert(e1595.baselineGatePassed === true && e1595.deltaVsCurrentBaseline === -6, '1595 errors passes baseline');

    const tmpLogs = fs.mkdtempSync(path.join(os.tmpdir(), 'um-utf8-guard-'));
    try {
      fs.writeFileSync(path.join(tmpLogs, 'verify_pages_release_test.log'), 'OK utf8\n', 'utf8');
      const logOut = path.join(tmpLogs, 'utf8_log_guard.log');
      const rPass = runNodeScript('scripts/check-docs-logs-utf8.mjs', ['--dir', tmpLogs, '--log-file', logOut]);
      assert(rPass.status === 0 && fs.existsSync(logOut), `UTF-8 guard should pass & write log: ${rPass.combined}`);

      // Now inject a UTF-16LE BOM log file -> must FAIL!
      const badUtf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('bad utf16 log\n', 'utf16le')]);
      fs.writeFileSync(path.join(tmpLogs, 'deploy_all_bad.log'), badUtf16);
      const rFail = runNodeScript('scripts/check-docs-logs-utf8.mjs', ['--dir', tmpLogs, '--log-file', logOut]);
      assert(rFail.status !== 0 && rFail.combined.includes('UTF-16LE'), `UTF-16LE BOM must fail guard: ${rFail.combined}`);
    } finally {
      fs.rmSync(tmpLogs, { recursive: true, force: true });
    }
  });

  // -------------------------------------------------------------------------
  // 7. Koda #2: Atomic CAS Description Transition on Isolated SQLite Fixture
  // -------------------------------------------------------------------------
  await test('K2.1: executeK2AtomicDescriptionTransition handles store_products.seller_id IS NULL, atomic CAS abort, apply & rollback', async () => {
    const setupK2Db = (opts?: { onBeforeRun?: (sql: string, params: any[]) => void }) => {
      const db = createSqliteD1(opts);
      db.sqlite.exec(`
        CREATE TABLE seller_products (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          name TEXT NOT NULL,
          description TEXT,
          price_core REAL NOT NULL,
          original_price_core REAL,
          deleted_at TEXT,
          updated_at TEXT
        );
        CREATE TABLE store_products (
          id TEXT PRIMARY KEY,
          seller_id TEXT,
          title TEXT NOT NULL,
          description TEXT,
          current_price REAL NOT NULL,
          original_price REAL,
          updated_at TEXT
        );
        CREATE TABLE system_settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at TEXT
        );
      `);

      const initialSnapshot = [
        {
          id: 'sprod_1795767321621_14zva',
          seller_id: K2_TARGET_SELLER_ID,
          name: 'Shadow Fight 4: Arena-VTC Game VIP Giftcode Bundle',
          description: 'k',
          price_core: 100,
          original_price_core: 120,
        },
        {
          id: 'sprod_1795767222488_bfar8',
          seller_id: K2_TARGET_SELLER_ID,
          name: 'Hiep Khach Hanh VIP Giftcode Bundle',
          description: 'a',
          price_core: 90,
          original_price_core: 99,
        },
        {
          id: 'other_unrelated_prod',
          seller_id: 'other_seller',
          name: 'Unrelated',
          description: 'keep-me',
          price_core: 50,
          original_price_core: 50,
        },
      ];

      db.sqlite
        .prepare(
          `INSERT INTO seller_products (id, seller_id, name, description, price_core, original_price_core, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run('sprod_1795767321621_14zva', K2_TARGET_SELLER_ID, 'Shadow Fight 4: Arena-VTC Game VIP Giftcode Bundle', 'k', 100, 120, '2026-12-01T00:00:00Z');
      db.sqlite
        .prepare(
          `INSERT INTO seller_products (id, seller_id, name, description, price_core, original_price_core, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run('sprod_1795767222488_bfar8', K2_TARGET_SELLER_ID, 'Hiep Khach Hanh VIP Giftcode Bundle', 'a', 90, 99, '2026-12-01T00:00:00Z');

      // Production exact shape: store_products.seller_id IS NULL for both rows!
      db.sqlite
        .prepare(
          `INSERT INTO store_products (id, seller_id, title, description, current_price, original_price, updated_at) VALUES (?, NULL, ?, ?, ?, ?, ?)`
        )
        .run('sprod_1795767321621_14zva', 'Shadow Fight 4: Arena-VTC Game VIP Giftcode Bundle', 'k', 100, 120, '2026-12-01T00:00:00Z');
      db.sqlite
        .prepare(
          `INSERT INTO store_products (id, seller_id, title, description, current_price, original_price, updated_at) VALUES (?, NULL, ?, ?, ?, ?, ?)`
        )
        .run('sprod_1795767222488_bfar8', 'Hiep Khach Hanh VIP Giftcode Bundle', 'a', 90, 99, '2026-12-01T00:00:00Z');

      db.sqlite
        .prepare(`INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)`)
        .run(K2_SNAPSHOT_KEY, JSON.stringify(initialSnapshot), '2026-12-05T10:00:00Z');

      return db;
    };

    const observedOwners = {
      sprod_1795767321621_14zva: null,
      sprod_1795767222488_bfar8: null,
    };

    // Case A: Mid-flight concurrent edit on the 2nd product's store_products row MUST abort 100% atomically!
    const dbAbort = setupK2Db();
    dbAbort.sqlite
      .prepare(`UPDATE store_products SET description = 'seller_live_edit' WHERE id = 'sprod_1795767222488_bfar8'`)
      .run();
    const abortRes = await executeK2AtomicDescriptionTransition(dbAbort as any, {
      mode: 'apply',
      observedStoreCopyOwners: observedOwners,
      observedSnapshotUpdatedAt: '2026-12-05T10:00:00Z',
      nowIso: '2026-12-06T03:00:00Z',
    });
    assert(!abortRes.ok && abortRes.abortedAtomically === true, 'drifted 2nd store_products row must abort atomically');
    // Confirm ZERO rows changed even on the 1st product (`14zva`) and snapshot!
    const sp1AfterAbort = dbAbort.sqlite.prepare(`SELECT description FROM seller_products WHERE id = 'sprod_1795767321621_14zva'`).get() as any;
    const st1AfterAbort = dbAbort.sqlite.prepare(`SELECT description FROM store_products WHERE id = 'sprod_1795767321621_14zva'`).get() as any;
    const snapAfterAbort = JSON.parse(
      (dbAbort.sqlite.prepare(`SELECT value FROM system_settings WHERE key = ?`).get(K2_SNAPSHOT_KEY) as any).value
    );
    assert(sp1AfterAbort.description === 'k' && st1AfterAbort.description === 'k', '1st product must remain untouched after atomic abort');
    assert(snapAfterAbort[0].description === 'k' && snapAfterAbort[1].description === 'a', 'snapshot must remain untouched after atomic abort');

    // Case B: Clean apply updates ALL 3 locations (with store_products.seller_id IS NULL) + bumps catalog_epoch, prices untouched
    const dbOk = setupK2Db();
    const applyRes = await executeK2AtomicDescriptionTransition(dbOk as any, {
      mode: 'apply',
      observedStoreCopyOwners: observedOwners,
      observedSnapshotUpdatedAt: '2026-12-05T10:00:00Z',
      nowIso: '2026-12-06T03:05:00Z',
    });
    assert(applyRes.ok && applyRes.epochBumped === true, `clean apply must succeed: ${JSON.stringify(applyRes)}`);

    for (const p of K2_DEFAULT_PROPOSALS) {
      const spRow = dbOk.sqlite.prepare(`SELECT description, price_core, original_price_core FROM seller_products WHERE id = ?`).get(p.id) as any;
      const stRow = dbOk.sqlite.prepare(`SELECT seller_id, description, current_price, original_price FROM store_products WHERE id = ?`).get(p.id) as any;
      assert(spRow.description === p.newDescription, `seller_products updated for ${p.id}`);
      assert(stRow.description === p.newDescription && stRow.seller_id === null, `store_products updated with seller_id IS NULL preserved for ${p.id}`);
      if (p.id === 'sprod_1795767222488_bfar8') {
        assert(spRow.price_core === 90 && spRow.original_price_core === 99 && stRow.current_price === 90, 'HKH price 90/99 strictly untouched');
      }
    }
    const snapAfterApply = JSON.parse(
      (dbOk.sqlite.prepare(`SELECT value FROM system_settings WHERE key = ?`).get(K2_SNAPSHOT_KEY) as any).value
    );
    assert(snapAfterApply[0].description === K2_DEFAULT_PROPOSALS[0].newDescription, 'snapshot[0] updated');
    assert(snapAfterApply[1].description === K2_DEFAULT_PROPOSALS[1].newDescription, 'snapshot[1] updated');
    assert(snapAfterApply[2].description === 'keep-me', 'unrelated snapshot row untouched');
    const epochRow = dbOk.sqlite
      .prepare(`SELECT value FROM system_settings WHERE key = ?`)
      .get(K2_CATALOG_EPOCH_KEY) as any;
    assert(Boolean(epochRow?.value), 'wcg_catalog_epoch_v1 bumped');

    // Case C: Clean rollback restores exact `'k'` and `'a'`
    const rollbackRes = await executeK2AtomicDescriptionTransition(dbOk as any, {
      mode: 'rollback',
      observedStoreCopyOwners: observedOwners,
      observedSnapshotUpdatedAt: '2026-12-06T03:05:00Z',
      nowIso: '2026-12-06T03:10:00Z',
    });
    assert(rollbackRes.ok && rollbackRes.epochBumped === true, 'clean rollback must succeed');
    const spHkhRollback = dbOk.sqlite.prepare(`SELECT description FROM seller_products WHERE id = 'sprod_1795767222488_bfar8'`).get() as any;
    const stSf4Rollback = dbOk.sqlite.prepare(`SELECT description FROM store_products WHERE id = 'sprod_1795767321621_14zva'`).get() as any;
    assert(spHkhRollback.description === 'a' && stSf4Rollback.description === 'k', 'rollback restored exact old descriptions');

    // Case D: Apply again, then seller edits description -> rollback MUST abort atomically without overwriting seller's edit!
    const applyRes2 = await executeK2AtomicDescriptionTransition(dbOk as any, {
      mode: 'apply',
      observedStoreCopyOwners: observedOwners,
      observedSnapshotUpdatedAt: '2026-12-06T03:10:00Z',
      nowIso: '2026-12-06T03:15:00Z',
    });
    assert(applyRes2.ok, 're-apply succeeded');
    dbOk.sqlite
      .prepare(`UPDATE seller_products SET description = 'seller_custom_copy_after_apply' WHERE id = 'sprod_1795767321621_14zva'`)
      .run();
    const blockedRollback = await executeK2AtomicDescriptionTransition(dbOk as any, {
      mode: 'rollback',
      observedStoreCopyOwners: observedOwners,
      observedSnapshotUpdatedAt: '2026-12-06T03:15:00Z',
      nowIso: '2026-12-06T03:20:00Z',
    });
    assert(!blockedRollback.ok && blockedRollback.abortedAtomically === true, 'rollback must abort if seller edited post-apply');
    const keptSellerEdit = dbOk.sqlite.prepare(`SELECT description FROM seller_products WHERE id = 'sprod_1795767321621_14zva'`).get() as any;
    assert(keptSellerEdit.description === 'seller_custom_copy_after_apply', 'seller post-apply edit preserved');
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
