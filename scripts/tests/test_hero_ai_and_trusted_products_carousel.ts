/**
 * Suite #140: Main Hero AI Automation & 5-Minute High-Trust Product Carousel + Hidden Footer Shipping Strip
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { StoreProduct } from '../../src/types/game';
import {
  HERO_MIN_REPUTATION_SCORE,
  HERO_ROTATION_WINDOW_MS,
  getHeroRotationBucket,
  getMsUntilNextHeroRotation,
  isHighTrustHeroProduct,
  isLegacyHeroPromoOverride,
  selectTrustedHeroProducts,
} from '../../src/utils/heroFeaturedProducts';

const REPO_ROOT = process.cwd();
const LOCALES = ['vi', 'en', 'zh', 'th', 'lo', 'ru'] as const;

let passed = 0;
function runTest(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  PASS ${name}`);
}

function makeProduct(overrides: Partial<StoreProduct> & Record<string, unknown>): StoreProduct {
  return {
    id: 'sp_default',
    title: 'Trusted Digital Product',
    game_slug: 'ai-tools',
    game_name: 'AI Tools',
    description: 'Verified package',
    original_price: 100000,
    discount_percent: 0,
    current_price: 80000,
    stock_quantity: 5,
    is_active: true,
    package_type: 'pack',
    product_type: 'digital',
    seller_id: 'sel_verified_1',
    seller_status: 'ACTIVE',
    seller_verified: true,
    is_official: false,
    seller_reputation_score: 95,
    ...overrides,
  } as StoreProduct;
}

console.log('=== Suite #140: Hero AI Automation, 5-Min Trusted Carousel & Hidden Shipping Strip ===');

runTest('T1: High-trust eligibility filters out synthetic, out-of-stock, low-rep, unverified, external, and risky sellers', () => {
  assert.equal(HERO_MIN_REPUTATION_SCORE, 85);
  assert.equal(HERO_ROTATION_WINDOW_MS, 5 * 60 * 1000);

  const valid = makeProduct({ id: 'sp_ok_1', title: 'Pro API Pack', seller_reputation_score: 100, stock_quantity: 1 });
  const dummyTitle = makeProduct({ id: 'sp_test_1', title: 'Test' });
  const dummyPrefix = makeProduct({ id: 'probe_123', title: 'Valid Title' });
  const zeroStock = makeProduct({ id: 'sp_empty', stock_quantity: 0 });
  const lowRep = makeProduct({ id: 'sp_low_rep', seller_reputation_score: 75 });
  const missingRep = makeProduct({ id: 'sp_no_rep', seller_reputation_score: null });
  const officialNoRep = makeProduct({ id: 'sp_official', is_official: true, seller_verified: false, seller_reputation_score: null });
  const trialSeller = makeProduct({ id: 'sp_trial', seller_status: 'TRIAL' });
  const unverifiedSeller = makeProduct({ id: 'sp_unv', seller_verified: false });
  const externalProd = makeProduct({ id: 'sp_ext', fulfillment_mode: 'EXTERNAL_LINK', external_url: 'https://example.com' });
  const riskyProd = makeProduct({ id: 'sp_risk', seller_id: 'sel_risky' });

  const riskMap = {
    sel_risky: { risk_tier: 'HIGH', hard_blocked: false },
    sel_med: { risk_tier: 'MEDIUM', hard_blocked: false },
    sel_blocked: { risk_tier: 'SAFE', hard_blocked: true },
  };
  const medRiskProd = makeProduct({ id: 'sp_med', seller_id: 'sel_med' });
  const hardBlockedProd = makeProduct({ id: 'sp_blk', seller_id: 'sel_blocked' });

  assert.equal(isHighTrustHeroProduct(valid, riskMap), true);
  assert.equal(isHighTrustHeroProduct(officialNoRep, riskMap), true);
  assert.equal(isHighTrustHeroProduct(dummyTitle, riskMap), false);
  assert.equal(isHighTrustHeroProduct(dummyPrefix, riskMap), false);
  assert.equal(isHighTrustHeroProduct(zeroStock, riskMap), false);
  assert.equal(isHighTrustHeroProduct(lowRep, riskMap), false);
  assert.equal(isHighTrustHeroProduct(missingRep, riskMap), false);
  assert.equal(isHighTrustHeroProduct(trialSeller, riskMap), false);
  assert.equal(isHighTrustHeroProduct(unverifiedSeller, riskMap), false);
  assert.equal(isHighTrustHeroProduct(externalProd, riskMap), false);
  assert.equal(isHighTrustHeroProduct(riskyProd, riskMap), false);
  assert.equal(isHighTrustHeroProduct(medRiskProd, riskMap), false);
  assert.equal(isHighTrustHeroProduct(hardBlockedProd, riskMap), false);
});

runTest('T2: Deterministic 5-minute rotation handles 0, 1, 2, 3, and 10 products and rotates across buckets', () => {
  const baseMs = 1_797_660_000_000;
  const b0 = getHeroRotationBucket(baseMs);
  assert.equal(b0, getHeroRotationBucket(baseMs + 60_000));
  assert.equal(b0 + 1, getHeroRotationBucket(baseMs + HERO_ROTATION_WINDOW_MS));
  const waitMs = getMsUntilNextHeroRotation(baseMs + 1000);
  assert.ok(waitMs >= 1000 && waitMs <= HERO_ROTATION_WINDOW_MS);

  // 0 products
  assert.deepEqual(selectTrustedHeroProducts([], { bucket: b0 }), []);

  // 1 product
  const one = [makeProduct({ id: 'p1', title: 'Alpha Tool' })];
  assert.equal(selectTrustedHeroProducts(one, { bucket: b0 }).length, 1);

  // Live snapshot (2 qualified + 1 Test out-of-stock)
  const liveLike = [
    makeProduct({ id: 'sprod_a', title: 'Hiep Khach Hanh VIP', seller_reputation_score: 100, stock_quantity: 1 }),
    makeProduct({ id: 'sprod_b', title: 'Shadow Fight 4 VIP', seller_reputation_score: 100, stock_quantity: 2 }),
    makeProduct({ id: 'sprod_test', title: 'Test', seller_reputation_score: 75, stock_quantity: 0 }),
  ];
  const livePicked = selectTrustedHeroProducts(liveLike, { bucket: b0 });
  assert.equal(livePicked.length, 2);
  assert.equal(livePicked.some((p) => p.id === 'sprod_test'), false);

  // 3 products: next bucket introduces at least 1 different item
  const three = [1, 2, 3].map((n) => makeProduct({ id: `p${n}`, title: `Item ${n}` }));
  const t0 = new Set(selectTrustedHeroProducts(three, { bucket: b0 }).map((p) => p.id));
  const t1 = new Set(selectTrustedHeroProducts(three, { bucket: b0 + 1 }).map((p) => p.id));
  assert.equal(t0.size, 2);
  assert.equal(t1.size, 2);
  const diff3 = [...t1].filter((id) => !t0.has(id));
  assert.ok(diff3.length >= 1, 'Expected rotation across 3 eligible products');

  // 10 products: same bucket deterministic, next bucket differs
  const ten = Array.from({ length: 10 }, (_, i) => makeProduct({ id: `p${i}`, title: `Package ${i}` }));
  const runA = selectTrustedHeroProducts(ten, { bucket: b0 }).map((p) => p.id);
  const runB = selectTrustedHeroProducts(ten, { bucket: b0 }).map((p) => p.id);
  assert.deepEqual(runA, runB, 'Same 5-minute bucket must be stable across refreshes');

  const nextRun = selectTrustedHeroProducts(ten, { bucket: b0 + 1 }).map((p) => p.id);
  assert.equal(nextRun.length, 2);
  assert.notEqual(nextRun[0], nextRun[1]);
  assert.equal(
    nextRun.every((id) => runA.includes(id)),
    false,
    'Next 5-minute bucket must rotate away from the exact previous pair when >= 4 eligible'
  );
});

runTest('T3: Legacy override detector & zero Math.random() in hero selector', () => {
  const helperSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/utils/heroFeaturedProducts.ts'), 'utf8');
  assert.equal(/\bMath\.random\s*\(/.test(helperSrc), false, 'heroFeaturedProducts.ts must not use Math.random()');

  assert.equal(
    isLegacyHeroPromoOverride({ image_url: '/api/homepage-images/sec_main_hero_banner_real_e2e_v1.webp' }),
    true
  );
  assert.equal(isLegacyHeroPromoOverride({ badge_vi: 'HOT 50%' }), true);
  assert.equal(isLegacyHeroPromoOverride({ title_en: 'Universal Mall Grand Shopping Festival - Up to 50% Off' }), true);
  assert.equal(isLegacyHeroPromoOverride({ badge_vi: 'NEW AI', title_en: 'AI Marketplace Automation' }), false);
});

runTest('T4: HeroMainCarousel removes Lucky Wheel / 50% / 0s slides, MallFooter hides shipping strip, and i18n guard registers component', () => {
  const heroSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/mall/HeroMainCarousel.tsx'), 'utf8');
  assert.equal(/slide1Badge|digitalSlide1|digitalSlide2|toastOpenLuckyWheel|HOT 50%|onOpenGrowth/.test(heroSrc), false);

  const mallSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/mall/UniversalMallView.tsx'), 'utf8');
  assert.ok(mallSrc.includes('<HeroMainCarousel'), 'UniversalMallView must render HeroMainCarousel');
  assert.ok(mallSrc.includes('data-testid="mall-hero-trust-panel"'), 'Trust panel testid preserved in UniversalMallView');
  assert.equal(mallSrc.includes('setHeroSlide(1)'), false, 'shortcut_lucky_wheel must not switch hero to slide 1');
  assert.equal(mallSrc.includes("t('mall.hero.slide1Title')"), false, 'Lucky Wheel hero slide removed from UniversalMallView');
  assert.equal(mallSrc.includes("t('mall.hero.digitalSlide2Title')"), false, '0s delivery hero slide removed from UniversalMallView');

  const footerSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/mall/MallFooter.tsx'), 'utf8');
  assert.equal(/shippingBadges|shippingPartners|Viettel Post|'GHTK'|'GHN'/.test(footerSrc), false, 'MallFooter must hide shipping carrier strip');
  assert.ok(footerSrc.includes("t('mall.footer.paymentMethods')"), 'MallFooter must keep paymentMethods strip');

  const i18nGuardSrc = fs.readFileSync(path.join(REPO_ROOT, 'scripts/check-hardcoded-i18n.cjs'), 'utf8');
  assert.ok(i18nGuardSrc.includes("'src/components/mall/HeroMainCarousel.tsx'"), 'HeroMainCarousel must be in IN_SCOPE_UI_FILES');
});

runTest('T5: All 6 storefront locale packs have symmetric heroAiCarousel keys and zero 0s/50%/wheel hero copy', () => {
  const expectedKeys = [
    'slide0Badge',
    'slide0Title',
    'slide0Desc',
    'slide0Btn',
    'productBadgeVerified',
    'productBadgeOfficial',
    'productRotateTag',
    'productStockLabel',
    'productCta',
    'productSlideAria',
    'aiSlideAria',
    'prevSlide',
    'nextSlide',
    'regionLabel',
  ];
  for (const loc of LOCALES) {
    const pack = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, `src/locales/packs/storefront-${loc}.json`), 'utf8'));
    const aiBlock = pack.heroAiCarousel;
    assert.ok(aiBlock && typeof aiBlock === 'object', `storefront-${loc}.json missing heroAiCarousel`);
    assert.deepEqual(Object.keys(aiBlock).sort(), [...expectedKeys].sort(), `storefront-${loc}.json heroAiCarousel keys mismatch`);
    for (const [k, v] of Object.entries(aiBlock)) {
      const s = String(v || '');
      assert.ok(s.trim().length > 0, `storefront-${loc}.json heroAiCarousel.${k} empty`);
      assert.equal(/50\s*%|0\s*s\b|0\s*gi\u00e2y|0\s*sec|v\u00f2ng quay|lucky wheel/i.test(s), false, `storefront-${loc}.json heroAiCarousel.${k} contains forbidden old hero promo copy: ${s}`);
    }
    const stat1Val = String(pack.storefrontPolish?.heroPanelStat1Value || '');
    const stat1Label = String(pack.storefrontPolish?.heroPanelStat1Label || '');
    assert.ok(stat1Val.includes('44 MCP'), `storefront-${loc}.json heroPanelStat1Value must highlight 44 MCP`);
    assert.equal(/0\s*gi\u00e2y|0\s*sec|0\s*\u0e27\u0e34|0\s*\u79d2|0\s*\u0ea7\u0eb4|0\s*\u0441\u0435\u043a/i.test(stat1Val), false, `storefront-${loc}.json heroPanelStat1Value must not say 0s`);
    assert.ok(stat1Label.trim().length > 0);
  }
});

console.log(`\nALL ${passed}/5 SUITE #140 TESTS PASSED.`);
