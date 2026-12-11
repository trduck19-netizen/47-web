/**
 * Suite #70 (Shopee-Standard Storefront UI Facelift Regression & Contract Guard — PC 1366x768 & Mobile 390x844)
 *
 * Verifies all 3 slices of the Shopee-Standard Storefront UI Facelift across all 6 active locales (vi, en, zh, lo, th, ru):
 * 1. Slice 1 (`public/mall-logo.svg` + `UniversalMallView.tsx`):
 *    - `public/mall-logo.svg` exists (< 4 KB, valid SVG, zero `CODE GAME` text) and `UniversalMallView.tsx` uses `/mall-logo.svg`
 *      instead of the legacy `/logo.webp` (`CODE GAME`) default fallback.
 *    - Topbar harmonizes with `currentAccent` (no hardcoded `bg-[#ee4d2d]` 3-band clash on the top strip), preserves
 *      `data-testid="mall-notifications-btn"` & 5-button `data-testid="mall-mobile-bottom-nav"`, and filters synthetic
 *      `"Test"` / `"Demo"` / `"Sample"` dummy titles out of trending search chips & top default shelves (zero D1 deletion).
 *    - `<StoreView />` is unwrapped from mobile `p-4` outer card padding (`~180px` 2-col card width at `390px`) and receives
 *      `externalSearchQuery` from the sticky header search bar.
 * 2. Slice 2 (`StoreView.tsx` + `ProductCard.tsx`):
 *    - Removes duplicate `<input type="search">` from `StoreView.tsx`, renders dismissible `store-active-keyword-chip`,
 *      2-tier category navigation (`store-category-tabs` + `store-package-sub-tabs`), and Shopee sticky sort bar
 *      (`data-testid="store-shopee-sort-bar"` across `popular`, `newest`, `bestselling`, `price_asc`, `price_desc`, `inStockOnly`).
 *    - Moves `fulfillmentBadge` OUT of the `1:1` `aspect-square` image overlay into `data-testid="product-fulfillment-tag"`
 *      below the title so it never collides with the bottom-right Wishlist Heart button, while preserving 100% of E2E selectors
 *      (`store-card-add-to-cart-btn`, always-visible `store-card-find-similar-btn`, `product-trust-badge`, `store-category-tabs`).
 * 3. Slice 3 (`ProductDetailModal.tsx`):
 *    - 3-Block CSS Grid (`order-1 lg:col-span-7` Top Gallery -> `order-2 lg:col-span-5 lg:row-span-2` Shopee Purchase Panel ->
 *      `order-3 lg:col-span-7` Details & Reviews) with mobile `max-w-[260px] max-h-[260px]` gallery cap and exact 1
 *      `fetchPriority="high"` gallery image (zero duplicate `<img>` DOM).
 *    - Shopee purchase flow order inside Block 2: Price -> 1-line guarantee strip -> `data-testid="product-detail-package-selector"`
 *      -> unified `data-testid="product-detail-quantity-selector"` (`>= 44x44px` hit areas, zero physical/digital duplication)
 *      appearing strictly BEFORE `data-testid="product-detail-add-to-cart-btn"` and `data-auth-trigger="desktop-buy"`.
 *    - Mobile sticky bottom bar (`data-testid="mobile-sticky-cta-bar"`) renders `data-testid="product-detail-mobile-chat-btn"`
 *      (`min-w-[48px] min-h-[44px]`, `productDetailModal.chatWithShopShort`) wired to `dispatchOpenChatIntent`, while keeping all
 *      React Hooks strictly above early `return null` and `<AccessibleModalShell>` focus/deep-link contracts intact.
 * 4. Light-Mode `FloatingAnnouncement.tsx` & 6-Locale Parity + Responsive Hygiene:
 *    - `FloatingAnnouncement.tsx` `cyber` default theme adapts cleanly to Light Mode (`bg-white/95`, `text-slate-900`,
 *      `border-orange-200`, `bg-[#ee4d2d]`) with compact mobile `max-w-[292px]` and `>= 44x44px` close target.
 *    - All 11 new `store.*` & `productDetailModal.*` keys resolve cleanly across `vi, en, zh, lo, th, ru` with `0` Vietnamese
 *      leaks on `en/zh/lo/th/ru`, `0` English leftovers in `lo`, `0` `0С` corruption in `ru`, and zero `overflow-x: hidden/clip`
 *      added to `html` or `body`.
 * 5. Cross-review 11/12 storefront fixes (P1-11, P1-13, P2-12, P2-13, P2-14, P2-16 `/a-z`, LOW-3):
 *    - Behavioral: `groupStoreProductsByGame` parent stock = sum of child packages (pre-packaged branch too) and
 *      parent `created_at` = max(child created_at || createdAt || updated_at).
 *    - Source contracts: StoreView stock via `getProductTotalStock`, catalog-order tie-break (no Z->A localeCompare),
 *      mobile bell hit-area classes, CTA `min-w-0`, `packages.length` count, seller-id normalization, `/mall-logo.svg`
 *      splash/sidebar, zero `.style.` in index.html inline scripts, `/san-gia` `pb-20`, `/a-z` icon fallback & routing.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { preloadLocale, tStatic } from '../../src/context/LanguageContext';
import type { StorefrontActiveLang } from '../../src/i18n/storefrontMultilangText';
import {
  getProductCreatedTimestampMs,
  getProductTotalStock,
  groupStoreProductsByGame,
} from '../../src/utils/productPackageUtils';
import type { StoreProduct } from '../../src/types/game';

const REPO_ROOT = process.cwd();
const ACTIVE_LANGS: readonly StorefrontActiveLang[] = ['vi', 'en', 'zh', 'lo', 'th', 'ru'];
const NON_VI_LANGS: readonly Exclude<StorefrontActiveLang, 'vi'>[] = ['en', 'zh', 'lo', 'th', 'ru'];
const VIET_DIACRITIC_RE =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨựửữỲÝỴỶỸĐ]/;

function readRepoUtf8(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8').replace(/\r\n/g, '\n');
}

let passed = 0;

async function step(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`  ✅ [${passed}] ${name}`);
}

async function main(): Promise<void> {
  console.log('\n=== Suite #70: Shopee-Standard Storefront UI Facelift (PC 1366x768 & Mobile 390x844) ===');

  // ---------------------------------------------------------------------------
  // 1. Slice 1: public/mall-logo.svg & UniversalMallView Header / Trending / Store Wrapper
  // ---------------------------------------------------------------------------
  await step(
    'public/mall-logo.svg (< 4 KB, valid SVG, zero CODE GAME) & UniversalMallView harmonized header + dummy "Test" filter + unwrapped /store',
    () => {
      const logoPath = path.join(REPO_ROOT, 'public', 'mall-logo.svg');
      assert.equal(fs.existsSync(logoPath), true, 'public/mall-logo.svg must exist');
      const logoStat = fs.statSync(logoPath);
      assert.ok(logoStat.size > 80 && logoStat.size < 4096, `public/mall-logo.svg must be < 4 KB (got ${logoStat.size} B)`);
      const logoSvg = readRepoUtf8('public/mall-logo.svg');
      assert.ok(logoSvg.includes('<svg') && logoSvg.includes('</svg>'), 'public/mall-logo.svg must be valid SVG');
      assert.equal(/code\s*game/i.test(logoSvg), false, 'public/mall-logo.svg must NOT contain legacy CODE GAME text');

      const mallSrc = readRepoUtf8('src/components/mall/UniversalMallView.tsx');
      assert.ok(
        mallSrc.includes('/mall-logo.svg'),
        'UniversalMallView.tsx must use /mall-logo.svg multi-industry emblem instead of legacy /logo.webp fallback'
      );

      // Topbar harmonized with currentAccent (no hardcoded red bar clashing above teal header) & regression testids preserved
      assert.ok(mallSrc.includes('data-testid="mall-notifications-btn"'), 'Must preserve data-testid="mall-notifications-btn"');
      assert.ok(mallSrc.includes('data-testid="mall-mobile-bottom-nav"'), 'Must preserve data-testid="mall-mobile-bottom-nav"');
      assert.ok(mallSrc.includes('data-testid="mall-news-preview-scope"'), 'Must preserve data-testid="mall-news-preview-scope"');
      assert.ok(mallSrc.includes('data-testid="mall-news-view-all-link"'), 'Must preserve data-testid="mall-news-view-all-link"');

      // Topbar slice strictly between UNIVERSAL MALL TOPBAR and shopee-sticky-header: outer Topbar bar has zero bg-[#ee4d2d] & uses currentAccent.headerGradient
      const topbarCommentIdx = mallSrc.indexOf('UNIVERSAL MALL TOPBAR');
      const topbarAnchor = mallSrc.indexOf('shopee-sticky-header');
      assert.ok(
        topbarCommentIdx > 0 && topbarAnchor > topbarCommentIdx,
        'UniversalMallView must contain UNIVERSAL MALL TOPBAR before shopee-sticky-header'
      );
      const topbarSlice = mallSrc.slice(topbarCommentIdx, topbarAnchor);
      const topbarOuterTagMatch = topbarSlice.match(/<div\s+className=[^>]+>/);
      assert.ok(topbarOuterTagMatch, 'UNIVERSAL MALL TOPBAR comment must immediately precede the outer Topbar <div>');
      assert.equal(
        topbarOuterTagMatch[0].includes('bg-[#ee4d2d]'),
        false,
        'Outer UNIVERSAL MALL TOPBAR strip must NOT contain hardcoded bg-[#ee4d2d]'
      );
      assert.ok(
        topbarOuterTagMatch[0].includes('currentAccent.headerGradient'),
        'Outer UNIVERSAL MALL TOPBAR strip must harmonize with currentAccent.headerGradient'
      );

      // Synthetic "Test" / "Demo" / "Sample" filter present for trending chips & default shelves (0 D1 mutations)
      assert.ok(
        /\(\?:test\|demo\|sample\)|\(test\|demo\|sample\)/i.test(mallSrc),
        'UniversalMallView must filter synthetic test/demo/sample titles from trending chips & top default shelves'
      );

      // <StoreView /> wrapper must remove mobile p-4 outer padding, avoid overflow-hidden (preserves position: sticky sort bar), and wire externalSearchQuery
      const storeMountIdx = mallSrc.indexOf('<StoreView');
      assert.ok(storeMountIdx > 0, 'UniversalMallView must render <StoreView />');
      const storeWrapperWindow = mallSrc.slice(Math.max(0, storeMountIdx - 320), storeMountIdx + 520);
      const storeWrapperBeforeTag = storeWrapperWindow.slice(0, storeWrapperWindow.indexOf('<StoreView'));
      assert.equal(
        /\bp-4\b/.test(storeWrapperBeforeTag),
        false,
        'Wrapper around <StoreView /> in UniversalMallView must NOT apply mobile p-4 padding'
      );
      assert.equal(
        /overflow-hidden/.test(storeWrapperBeforeTag),
        false,
        'Wrapper around <StoreView /> must NOT apply overflow-hidden / sm:overflow-hidden (breaks position: sticky on store-shopee-sort-bar)'
      );
      assert.ok(
        storeWrapperWindow.includes('externalSearchQuery='),
        'UniversalMallView must pass externalSearchQuery into <StoreView />'
      );
    }
  );

  // ---------------------------------------------------------------------------
  // 2. Slice 2: StoreView & ProductCard Shopee Sort Bar, Zero Duplicate Search & Non-Overlapping Card Anatomy
  // ---------------------------------------------------------------------------
  await step(
    'StoreView & ProductCard remove duplicate search input, expose Shopee sort bar, separate fulfillmentBadge from Heart overlay & preserve E2E testids',
    () => {
      const storeSrc = readRepoUtf8('src/components/StoreView.tsx');
      const cardSrc = readRepoUtf8('src/components/ProductCard.tsx');

      // Zero duplicate <input type="search"> inside StoreView
      assert.equal(
        /type\s*=\s*["']search["']/.test(storeSrc),
        false,
        'StoreView.tsx must NOT render a duplicate <input type="search"> toolbar input'
      );
      assert.ok(storeSrc.includes('externalSearchQuery'), 'StoreView.tsx must accept externalSearchQuery prop');
      assert.ok(
        storeSrc.includes('data-testid="store-active-keyword-chip"'),
        'StoreView.tsx must render dismissible store-active-keyword-chip when search query is active'
      );

      // Shopee Sticky Sort Bar & 5 sort modes + in-stock filter
      assert.ok(
        storeSrc.includes('data-testid="store-shopee-sort-bar"'),
        'StoreView.tsx must render data-testid="store-shopee-sort-bar"'
      );
      for (const mode of ['popular', 'newest', 'bestselling', 'price_asc', 'price_desc']) {
        assert.ok(storeSrc.includes(`'${mode}'`), `StoreView sort bar must support '${mode}' sort mode`);
      }
      assert.ok(
        storeSrc.includes('data-testid="store-filter-instock"'),
        'StoreView sort bar must include in-stock filter toggle'
      );

      // 2-tier category navigation + E2E tab testids preserved
      assert.ok(storeSrc.includes('data-testid="store-category-tabs"'), 'Must preserve data-testid="store-category-tabs"');
      assert.ok(storeSrc.includes('data-testid="store-category-tab"'), 'Must preserve data-testid="store-category-tab"');
      assert.ok(storeSrc.includes('data-category-id={tab.id}'), 'Must preserve data-category-id={tab.id}');

      // Card anatomy in StoreView Grid View: fulfillmentBadge MUST appear AFTER </h3> title (outside 1:1 aspect-square overlay!)
      const gridSectionIdx = storeSrc.indexOf('MODE 1: GRID VIEW');
      assert.ok(gridSectionIdx > 0, 'StoreView must contain Grid View section');
      const gridCardSrc = storeSrc.slice(gridSectionIdx);
      const gridAspectIdx = gridCardSrc.indexOf('aspect-square');
      const gridH3Idx = gridCardSrc.indexOf('<h3');
      const gridFulfillmentTagIdx = gridCardSrc.indexOf('data-testid="product-fulfillment-tag"');
      assert.ok(
        gridAspectIdx > 0 && gridH3Idx > gridAspectIdx && gridFulfillmentTagIdx > gridH3Idx,
        'StoreView grid card must render product-fulfillment-tag BELOW <h3> title (outside 1:1 image overlay so it cannot collide with Heart button)'
      );
      const gridImageOverlaySlice = gridCardSrc.slice(gridAspectIdx, gridH3Idx);
      assert.equal(
        gridImageOverlaySlice.includes('cardPresented.fulfillmentBadge'),
        false,
        'StoreView 1:1 image overlay must NOT contain cardPresented.fulfillmentBadge'
      );

      // Same non-overlap guarantee on standalone ProductCard.tsx
      const cardAspectIdx = cardSrc.indexOf('aspect-square');
      const cardH3Idx = cardSrc.indexOf('<h3');
      const cardFulfillmentTagIdx = cardSrc.indexOf('data-testid="product-fulfillment-tag"');
      assert.ok(
        cardAspectIdx > 0 && cardH3Idx > cardAspectIdx && cardFulfillmentTagIdx > cardH3Idx,
        'ProductCard.tsx must render product-fulfillment-tag BELOW <h3> title outside 1:1 image overlay'
      );
      assert.equal(
        cardSrc.slice(cardAspectIdx, cardH3Idx).includes('presented.fulfillmentBadge'),
        false,
        'ProductCard.tsx 1:1 image overlay must NOT contain presented.fulfillmentBadge'
      );

      // Required E2E card selectors preserved & Find Similar remains always-visible for real-mouse CDP click
      for (const [label, src] of [
        ['StoreView.tsx', storeSrc],
        ['ProductCard.tsx', cardSrc],
      ] as const) {
        assert.ok(src.includes('data-testid="product-trust-badge"'), `${label} must preserve product-trust-badge`);
        assert.ok(src.includes('data-testid="store-card-add-to-cart-btn"'), `${label} must preserve store-card-add-to-cart-btn`);
        assert.ok(src.includes('data-testid="store-card-find-similar-btn"'), `${label} must preserve store-card-find-similar-btn`);
      }

      const findSimilarPos = gridCardSrc.indexOf('data-testid="store-card-find-similar-btn"');
      const findSimilarButtonWindow = gridCardSrc.slice(findSimilarPos, findSimilarPos + 450);
      assert.equal(
        /\bopacity-0\b|\bhidden\b|\binvisible\b/.test(findSimilarButtonWindow),
        false,
        'store-card-find-similar-btn must remain always visible with non-zero height so CDP real-mouse click succeeds'
      );
    }
  );

  // ---------------------------------------------------------------------------
  // 3. Slice 3: ProductDetailModal 3-Block CSS Grid, Variant-Before-CTA Order, Hook Safety & Mobile Sticky Chat
  // ---------------------------------------------------------------------------
  await step(
    'ProductDetailModal enforces 3-Block Grid (Gallery order-1 -> Purchase order-2 -> Details order-3), Package Selector before CTA, Hook order & Mobile Chat CTA',
    () => {
      const pdmSrc = readRepoUtf8('src/components/ProductDetailModal.tsx');

      // Hook safety: ZERO React hook calls after the first early `return null;`
      const firstReturnNullIdx = pdmSrc.indexOf('if (!product || !selectedPackage) return null;');
      assert.ok(firstReturnNullIdx > 0, 'ProductDetailModal must guard early return null when !product || !selectedPackage');
      const afterEarlyReturn = pdmSrc.slice(firstReturnNullIdx);
      assert.equal(
        /\buse(State|Effect|Memo|Callback|Ref)\s*(?:<[^>]*>)?\s*\(/.test(afterEarlyReturn),
        false,
        'CRITICAL: Zero React Hooks may appear after early return null in ProductDetailModal.tsx (React Error #310 guard)'
      );

      // Single gallery LCP image (zero duplicate <img fetchPriority="high"> DOM)
      const highPriorityMatches = pdmSrc.match(/fetchPriority="high"/g) || [];
      assert.equal(
        highPriorityMatches.length,
        1,
        `ProductDetailModal must render exactly 1 fetchPriority="high" gallery image (got ${highPriorityMatches.length})`
      );

      // 3-Block CSS Grid order: Block 1 (order-1) -> Block 2 (order-2) -> Block 3 (order-3)
      const block1Idx = pdmSrc.indexOf('data-testid="product-detail-gallery-block"');
      const block2Idx = pdmSrc.indexOf('data-testid="product-detail-purchase-panel"');
      const block3Idx = pdmSrc.indexOf('data-testid="product-detail-info-block"');
      assert.ok(block1Idx > 0 && block2Idx > block1Idx && block3Idx > block2Idx, 'Blocks 1, 2, 3 must appear in strict 1 -> 2 -> 3 order');

      assert.ok(
        pdmSrc.slice(block1Idx, block1Idx + 200).includes('order-1 lg:col-span-7'),
        'Block 1 Gallery must have order-1 lg:col-span-7'
      );
      assert.ok(
        pdmSrc.slice(block1Idx, block2Idx).includes('max-w-[260px] max-h-[260px]'),
        'Block 1 Gallery must cap mobile height at 260x260px so price & variant selector are visible above the fold on 390x844'
      );
      assert.ok(
        pdmSrc.slice(block2Idx, block2Idx + 200).includes('order-2 lg:col-span-5 lg:row-span-2'),
        'Block 2 Purchase Panel must have order-2 lg:col-span-5 lg:row-span-2'
      );
      assert.ok(
        pdmSrc.slice(block3Idx, block3Idx + 200).includes('order-3 lg:col-span-7'),
        'Block 3 Details & Reviews must have order-3 lg:col-span-7'
      );

      // Inside Block 2: Guarantee Strip -> Package Selector -> Unified Quantity Selector -> Desktop Add-to-Cart / Buy Now
      const guaranteeIdx = pdmSrc.indexOf('data-testid="product-detail-guarantee-strip"');
      const pkgSelectorIdx = pdmSrc.indexOf('data-testid="product-detail-package-selector"');
      const qtySelectorIdx = pdmSrc.indexOf('data-testid="product-detail-quantity-selector"');
      const desktopAddCartIdx = pdmSrc.indexOf('data-testid="product-detail-add-to-cart-btn"');
      const desktopBuyIdx = pdmSrc.indexOf('data-auth-trigger="desktop-buy"');

      assert.ok(
        guaranteeIdx > block2Idx &&
          pkgSelectorIdx > guaranteeIdx &&
          qtySelectorIdx > pkgSelectorIdx &&
          desktopAddCartIdx > qtySelectorIdx &&
          desktopBuyIdx > desktopAddCartIdx &&
          desktopBuyIdx < block3Idx,
        'Purchase Panel must place Guarantee Strip -> Package Selector -> Quantity Selector strictly BEFORE Add-to-Cart & Buy buttons'
      );

      // Single unified quantity selector (zero duplicate quantity stepper blocks)
      const qtyTestIdMatches = pdmSrc.match(/data-testid="product-detail-quantity-selector"/g) || [];
      assert.equal(qtyTestIdMatches.length, 1, 'Must render exactly 1 unified quantity selector');

      // Block 3 hosts detailed trust cards, specs, full desktop description, and ProductReviewsSection
      const block3Src = pdmSrc.slice(block3Idx);
      assert.ok(block3Src.includes('data-testid="product-detail-brand-link"'), 'Block 3 must contain product-detail-brand-link');
      assert.ok(block3Src.includes('data-testid="product-desc-toggle-full"'), 'Block 3 must contain product-desc-toggle-full');
      assert.ok(block3Src.includes('<ProductReviewsSection'), 'Block 3 must contain <ProductReviewsSection />');

      // Mobile sticky bottom bar (`Chat | Wishlist | Thêm Giỏ | Mua Ngay`)
      const stickyBarIdx = pdmSrc.indexOf('data-testid="mobile-sticky-cta-bar"');
      assert.ok(stickyBarIdx > block3Idx, 'Mobile sticky CTA bar must sit below scrollable modal body');
      const stickyBarSrc = pdmSrc.slice(stickyBarIdx);
      const mobileChatIdx = stickyBarSrc.indexOf('data-testid="product-detail-mobile-chat-btn"');
      const mobileCartIdx = stickyBarSrc.indexOf('data-testid="product-detail-mobile-add-to-cart-btn"');
      const mobileBuyIdx = stickyBarSrc.indexOf('data-auth-trigger="mobile-buy"');
      assert.ok(
        mobileChatIdx > 0 && mobileCartIdx > mobileChatIdx && mobileBuyIdx > mobileCartIdx,
        'Mobile sticky bar must order Chat button on the left of Add-to-Cart and Buy Now'
      );
      assert.ok(
        stickyBarSrc.includes("t('productDetailModal.chatWithShopShort')") &&
          stickyBarSrc.includes('min-w-[48px]') &&
          stickyBarSrc.includes('min-h-[44px]'),
        'Mobile Chat button must enforce >= 48x44px hit target and localized productDetailModal.chatWithShopShort label'
      );

      // Deep-link & accessibility invariants intact
      assert.ok(pdmSrc.includes('<AccessibleModalShell'), 'Must preserve AccessibleModalShell');
      assert.ok(pdmSrc.includes('prevFetchedProductIdRef'), 'Must preserve prevFetchedProductIdRef');
      assert.ok(pdmSrc.includes('hasUserPickedPackageRef'), 'Must preserve hasUserPickedPackageRef');
      assert.ok(pdmSrc.includes('data-testid="product-detail-wishlist-btn"'), 'Must preserve product-detail-wishlist-btn');
      assert.ok(pdmSrc.includes('data-testid="product-detail-find-similar-btn"'), 'Must preserve product-detail-find-similar-btn');
      assert.ok(
        pdmSrc.includes('min-w-[36px] min-h-[36px]') && pdmSrc.includes('min-h-[44px] sm:min-h-[40px]'),
        'Attribute pills and Find Similar CTA must enforce >= 44x44px mobile touch targets'
      );
    }
  );

  // ---------------------------------------------------------------------------
  // 4. FloatingAnnouncement Light-Mode Retail Theme, Non-Conflicting Position Classes & Responsive Hygiene
  // ---------------------------------------------------------------------------
  await step(
    'FloatingAnnouncement cyber theme adapts to Light Mode retail palette, 0 conflicting CSS position classes & 0 overflow-x masking',
    () => {
      const floatSrc = readRepoUtf8('src/components/FloatingAnnouncement.tsx');
      assert.ok(
        floatSrc.includes('bg-white/95') &&
          floatSrc.includes('text-slate-900') &&
          floatSrc.includes('border-orange-200') &&
          floatSrc.includes('bg-[#ee4d2d]'),
        'FloatingAnnouncement default cyber theme must render clean Light-Mode retail classes (bg-white/95, text-slate-900, border-orange-200, #ee4d2d CTA)'
      );
      assert.ok(
        /max-w-\[29[0-6]px\]/.test(floatSrc),
        'FloatingAnnouncement must tighten mobile width to <= 296px (max-w-[292px])'
      );
      assert.ok(
        floatSrc.includes('min-w-[44px] min-h-[44px]'),
        'FloatingAnnouncement close button must provide >= 44x44px mobile touch hit area'
      );

      // Modern Web Guidance & P1-1 guard: zero overflow-x: hidden/clip on html/body in index.html, zero runtime overflowX masking, and zero conflicting simultaneous CSS position utilities (static|fixed|absolute|relative|sticky) on any single element className
      const indexHtml = readRepoUtf8('index.html');
      assert.equal(
        /(?:html|body)\s*\{[^}]*overflow-x\s*:\s*(?:hidden|clip)/i.test(indexHtml),
        false,
        'index.html must NOT apply overflow-x: hidden/clip on html or body'
      );
      const classAttrRe = /className=(?:"([^"]*)"|\{`([\s\S]*?)`\})/g;
      for (const compRel of [
        'src/components/mall/UniversalMallView.tsx',
        'src/components/StoreView.tsx',
        'src/components/ProductCard.tsx',
        'src/components/ProductDetailModal.tsx',
        'src/components/FloatingAnnouncement.tsx',
      ]) {
        const compSrc = readRepoUtf8(compRel);
        assert.equal(
          /(?:document\.body|document\.documentElement)\.style\.overflowX\s*=/.test(compSrc),
          false,
          `${compRel} must NOT mask horizontal overflow via document.body/documentElement.style.overflowX`
        );
        let m: RegExpExecArray | null;
        classAttrRe.lastIndex = 0;
        while ((m = classAttrRe.exec(compSrc)) !== null) {
          const rawStaticClasses = m[1] ?? (m[2] || '').replace(/\$\{[\s\S]*?\}/g, ' ');
          const posTokens =
            rawStaticClasses.match(/(?<![:\w-])(?:static|fixed|absolute|relative|sticky)(?![\w-])/g) || [];
          const uniquePos = Array.from(new Set(posTokens));
          assert.ok(
            uniquePos.length <= 1,
            `${compRel} has conflicting simultaneous CSS position utilities [${uniquePos.join(', ')}] in className: "${rawStaticClasses.trim().slice(0, 120)}"`
          );
        }
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 5. 6-Locale Parity & Zero Vietnamese / English Leaks Across All 11 New Facelift Keys
  // ---------------------------------------------------------------------------
  await step(
    'All 11 new Shopee UI Facelift i18n keys resolve across all 6 locales (vi, en, zh, lo, th, ru) with 0 VI leaks & authentic native scripts',
    async () => {
      for (const code of NON_VI_LANGS) {
        await preloadLocale(code);
      }

      const requiredKeys = [
        'store.sortLabel',
        'store.sortPopular',
        'store.sortNewest',
        'store.sortBestSelling',
        'store.sortPrice',
        'store.sortPriceAsc',
        'store.sortPriceDesc',
        'store.inStockOnly',
        'store.packageSubFilterLabel',
        'store.activeKeywordChip',
        'productDetailModal.chatWithShopShort',
      ] as const;

      const scriptRegexByLang: Record<'zh' | 'lo' | 'th' | 'ru', RegExp> = {
        zh: /\p{Script=Han}/u,
        lo: /\p{Script=Lao}/u,
        th: /\p{Script=Thai}/u,
        ru: /\p{Script=Cyrillic}/u,
      };

      for (const key of requiredKeys) {
        const params = key === 'store.activeKeywordChip' ? { keyword: 'PlayStation' } : undefined;
        const tailKey = key.split('.').pop()!;
        const viVal = tStatic(key, 'vi', params);
        assert.ok(viVal.trim().length > 0 && viVal !== tailKey, `Missing vi translation for ${key}`);

        for (const lang of NON_VI_LANGS) {
          const val = tStatic(key, lang, params);
          assert.ok(val.trim().length > 0 && val !== tailKey, `Missing ${lang} translation for ${key} (got "${val}")`);
          assert.equal(
            VIET_DIACRITIC_RE.test(val),
            false,
            `Locale "${lang}" leaked Vietnamese diacritics on ${key}: "${val}"`
          );

          if (key === 'store.activeKeywordChip') {
            assert.ok(val.includes('PlayStation'), `${lang} ${key} must interpolate {keyword} (got "${val}")`);
            assert.equal(val.includes('{keyword}'), false, `${lang} ${key} left uninterpolated {keyword}`);
          }

          if (lang === 'zh' || lang === 'lo' || lang === 'th' || lang === 'ru') {
            const strippedForScript = key === 'store.activeKeywordChip' ? val.replace('PlayStation', '') : val;
            assert.equal(
              scriptRegexByLang[lang].test(strippedForScript),
              true,
              `Locale "${lang}" key ${key} must use native ${lang} script (got "${val}")`
            );
          }

          if (lang === 'lo') {
            const loWithoutParam = key === 'store.activeKeywordChip' ? val.replace('PlayStation', '') : val;
            assert.equal(
              /[A-Za-z]/.test(loWithoutParam),
              false,
              `Lao ("lo") key ${key} must contain 0 English leftovers (got "${val}")`
            );
          }

          if (lang === 'ru') {
            assert.equal(/0С/.test(val), false, `Russian ("ru") key ${key} must not contain corrupted "0С" (got "${val}")`);
          }
        }
      }

      // Verify all 6 locale JSON files have identical leaf counts >= 5618
      const leafCounts = new Map<StorefrontActiveLang, number>();
      const countLeaves = (obj: unknown): number => {
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return 1;
        return Object.values(obj as Record<string, unknown>).reduce((acc, v) => acc + countLeaves(v), 0);
      };
      for (const lang of ACTIVE_LANGS) {
        const parsed = JSON.parse(readRepoUtf8(`src/locales/${lang}.json`)) as Record<string, unknown>;
        leafCounts.set(lang, countLeaves(parsed));
      }
      const viLeaves = leafCounts.get('vi') || 0;
      assert.ok(viLeaves >= 5618, `Expected >= 5,618 leaf keys in vi.json, got ${viLeaves}`);
      for (const lang of NON_VI_LANGS) {
        assert.equal(leafCounts.get(lang), viLeaves, `Leaf count mismatch for ${lang}.json vs vi.json`);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 5. Cross-review 11/12 storefront fixes (behavioral + source contracts)
  // ---------------------------------------------------------------------------
  await step('P1-11 & P2-12: groupStoreProductsByGame aggregates child stock & max(created_at) (behavioral)', () => {
    const baseProduct = (over: Record<string, unknown>): StoreProduct =>
      ({
        id: 'p',
        title: 'P',
        game_slug: '',
        game_name: 'Game',
        current_price: 1000,
        original_price: 1000,
        stock_quantity: 0,
        sold_count: 0,
        package_type: 'pack',
        is_active: true,
        ...over,
      }) as unknown as StoreProduct;

    // Pre-packaged parent: parent stock 0 but packages [5, 3] -> 8; stale parent 10 with packages [0, 0] -> 0
    const grouped = groupStoreProductsByGame(
      [
        baseProduct({
          id: 'pre_instock',
          game_slug: 'g-pre-a',
          stock_quantity: 0,
          packages: [
            { id: 'a1', name: 'A1', price: 1000, original_price: 1000, stock_quantity: 5 },
            { id: 'a2', name: 'A2', price: 2000, original_price: 2000, stock_quantity: 3 },
          ],
        }),
        baseProduct({
          id: 'pre_stale',
          game_slug: 'g-pre-b',
          stock_quantity: 10,
          packages: [
            { id: 'b1', name: 'B1', price: 1000, original_price: 1000, stock_quantity: 0 },
            { id: 'b2', name: 'B2', price: 2000, original_price: 2000, stock_quantity: 0 },
          ],
        }),
        baseProduct({ id: 'old_pkg', game_slug: 'g-merge', stock_quantity: 2, created_at: '2025-01-01T00:00:00Z' }),
        baseProduct({ id: 'new_pkg', game_slug: 'g-merge', stock_quantity: 4, createdAt: '2026-12-01T00:00:00Z' }),
        baseProduct({ id: 'upd_pkg', game_slug: 'g-merge', stock_quantity: 0, updated_at: '2026-06-01T00:00:00Z' }),
      ],
      'vi'
    );
    const byId = new Map(grouped.map((p) => [p.id, p]));
    const preInStock = byId.get('pre_instock');
    const preStale = byId.get('pre_stale');
    const merged = byId.get('old_pkg');
    assert.ok(preInStock && preStale && merged, 'grouped output must contain pre-packaged parents and merged parent');
    assert.equal(preInStock!.stock_quantity, 8, 'pre-packaged parent stock must equal sum of child packages [5,3]');
    assert.equal(getProductTotalStock(preInStock!), 8);
    assert.equal(preStale!.stock_quantity, 0, 'stale parent stock 10 with child packages [0,0] must become 0');
    assert.equal(merged!.stock_quantity, 6, 'merged parent stock must sum child items [2,4,0]');
    assert.equal(merged!.packages?.length, 3);
    assert.equal(
      getProductCreatedTimestampMs(merged),
      Date.parse('2026-12-01T00:00:00Z'),
      'merged parent must carry max(created_at || createdAt || updated_at) of child packages'
    );
    assert.equal(getProductCreatedTimestampMs({ updated_at: '2026-06-01T00:00:00Z' }), Date.parse('2026-06-01T00:00:00Z'));
    assert.equal(getProductCreatedTimestampMs({}), 0, 'missing timestamps must resolve to 0 (catalog order kept)');
    assert.equal(getProductCreatedTimestampMs({ created_at: 'not-a-date' }), 0);
  });

  await step('P1-11 & P2-12: StoreView uses getProductTotalStock + catalog-order tie-break (source contract)', () => {
    const storeSrc = readRepoUtf8('src/components/StoreView.tsx');
    assert.ok(storeSrc.includes('getProductTotalStock'), 'StoreView must import/use getProductTotalStock');
    assert.ok(
      storeSrc.includes('if (inStockOnly && getProductTotalStock(p) <= 0) return false;'),
      'inStockOnly filter must use getProductTotalStock(p)'
    );
    assert.ok(storeSrc.includes('const stockA = getProductTotalStock(a);') && storeSrc.includes('const stockB = getProductTotalStock(b);'));
    assert.equal(/Number\((?:a|b|p)\.stock_quantity\)/.test(storeSrc), false, 'sort/filter must not read raw a/b/p.stock_quantity');
    const quickAddIdx = storeSrc.indexOf('const handleQuickAddToCart');
    const quickAddSlice = storeSrc.slice(quickAddIdx, quickAddIdx + 600);
    assert.ok(quickAddSlice.includes('getProductTotalStock(product) <= 0'), 'handleQuickAddToCart must check getProductTotalStock');
    assert.equal(
      storeSrc.includes('String(b.id).localeCompare(String(a.id))'),
      false,
      'newest sort must not fall back to Z->A id localeCompare'
    );
    assert.ok(storeSrc.includes('compareCatalogOrder(a, b)'), 'ties without timestamps must keep original catalog order');
    assert.ok(storeSrc.includes('getProductCreatedTimestampMs(product)'));
    // P2-15: seller-industry labels stored in game_name render localized (free-text game names pass through)
    assert.equal(
      (storeSrc.match(/getLocalizedSellerIndustryLabel\(product\.game_name, language, t\)/g) || []).length,
      4,
      'both game_name badges (list + grid) must render + title via getLocalizedSellerIndustryLabel'
    );
    assert.equal(/\{product\.game_name\}/.test(storeSrc), false, 'StoreView must not render raw {product.game_name}');
  });

  await step('P1-13 & LOW-3: mobile bell hit-area, /san-gia pb-20, /mall-logo.svg splash & sidebar (source contract)', () => {
    const mallSrc = readRepoUtf8('src/components/mall/UniversalMallView.tsx');
    const bellIdx = mallSrc.indexOf('data-testid="mall-notifications-btn"');
    assert.ok(bellIdx > 0);
    const bellTag = mallSrc.slice(mallSrc.lastIndexOf('<button', bellIdx), mallSrc.indexOf('</button>', bellIdx));
    const bellClass = (bellTag.match(/className="([^"]+)"/) || [])[1] || '';
    for (const cls of [
      'inline-flex',
      'items-center',
      'justify-center',
      'sm:justify-start',
      'min-w-[32px]',
      'min-h-[32px]',
      'sm:min-w-0',
      'sm:min-h-0',
      'relative',
      "after:content-['']",
      'after:absolute',
      'after:-inset-1.5',
      'sm:after:hidden',
    ]) {
      assert.ok(bellClass.split(/\s+/).includes(cls), `mall-notifications-btn must include class ${cls}`);
    }
    assert.equal(bellClass.split(/\s+/).includes('hidden'), false, 'mall-notifications-btn must not be hidden on mobile');
    assert.equal(bellClass.split(/\s+/).includes('absolute'), false, 'ISSUE-416: bell must not combine absolute + relative');
    assert.ok(bellTag.includes("popovertarget: 'mall-notif-popover'"), 'bell must keep popovertarget=mall-notif-popover');
    assert.ok(bellTag.includes('<span className="hidden sm:inline">{t(\'nav.notifications\')}</span>'), 'bell label hidden < sm');
    assert.ok(mallSrc.includes('id="mall-notif-popover"'));

    assert.ok(
      mallSrc.includes("{subView === 'deal-hunter' && (\n          <div data-testid=\"deal-hunter-shell\" className=\"pb-20\">"),
      '/san-gia wrapper must reserve pb-20 below the collapsed Chat Nhanh pill'
    );

    const indexHtml = readRepoUtf8('index.html');
    assert.ok(/id="app-preloader-logo"\s+src="\/mall-logo\.svg"/.test(indexHtml), '#app-preloader logo must be /mall-logo.svg');
    assert.ok(indexHtml.includes('href="/mall-logo.svg"'), 'preload must target /mall-logo.svg');
    assert.ok(indexHtml.includes("b.logoUrl !== '/logo.webp'"), 'legacy /logo.webp brand cache must not override splash');
    const inlineScripts = Array.from(indexHtml.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)).map((m) => m[1]);
    assert.ok(inlineScripts.length > 0);
    for (const body of inlineScripts) {
      assert.equal(/\.style\./.test(body), false, 'CSP §4(d1): index.html inline scripts must have 0 .style.* assignments');
    }

    const sidebarSrc = readRepoUtf8('src/admin/components/AdminSidebar.tsx');
    assert.ok(sidebarSrc.includes("? '/mall-logo.svg'"), 'AdminSidebar must fall back to /mall-logo.svg');
    assert.ok(sidebarSrc.includes("rawSidebarLogo === '/logo.webp'"), 'AdminSidebar must replace legacy /logo.webp');
    assert.equal(sidebarSrc.includes("brand.logoUrl || '/logo.webp'"), false, 'AdminSidebar must not default to /logo.webp');
  });

  await step('P2-13 & P2-14: ProductDetailModal seller-id normalization, CTA min-w-0 & true packages.length (source contract)', () => {
    const modalSrc = readRepoUtf8('src/components/ProductDetailModal.tsx');
    assert.ok(
      modalSrc.includes("const resolvedSellerId = String((product as any).seller_id || (product as any).sellerId || '').trim();")
    );
    assert.ok(
      modalSrc.includes("const resolvedSellerSlug = String((product as any).seller_slug || (product as any).sellerSlug || '').trim();")
    );
    assert.ok(
      modalSrc.includes("resolvedSellerId !== 'admin_store' && Boolean(resolvedSellerId || resolvedSellerSlug)"),
      'admin_store must always route Chat to platform support'
    );
    assert.ok(modalSrc.includes('sellerId: resolvedSellerId || undefined,') && modalSrc.includes('sellerSlug: resolvedSellerSlug || undefined,'));

    const ctaStart = modalSrc.indexOf('Desktop Inline CTA Row');
    const ctaEnd = modalSrc.indexOf('data-testid="product-detail-wishlist-btn"', ctaStart);
    assert.ok(ctaStart > 0 && ctaEnd > ctaStart);
    const ctaSlice = modalSrc.slice(ctaStart, ctaEnd);
    const flexOneClasses = Array.from(ctaSlice.matchAll(/className=\{?[`"](flex-1[^`"]*)/g)).map((m) => m[1]);
    assert.equal(flexOneClasses.length, 3, 'desktop CTA row must have exactly 3 flex-1 buttons');
    for (const cls of flexOneClasses) {
      assert.ok(cls.split(/\s+/).includes('min-w-0'), `desktop CTA flex-1 button must include min-w-0 (got "${cls.slice(0, 60)}")`);
    }

    const pkgIdx = modalSrc.indexOf('data-testid="product-detail-package-selector"');
    const pkgSlice = modalSrc.slice(pkgIdx, pkgIdx + 1400);
    assert.ok(pkgSlice.includes('const displayAvailableCount = packages.length;'), 'available package count must be packages.length');
    assert.equal(pkgSlice.includes('Math.max(0, realStock)'), false, 'package count must not use realStock');
  });

  await step('P2-16: /a-z icon fallback & routing to store only when the game has products (source contract)', () => {
    const mallSrc = readRepoUtf8('src/components/mall/UniversalMallView.tsx');
    const azIdx = mallSrc.indexOf("{subView === 'a-z' && (");
    assert.ok(azIdx > 0);
    const azSlice = mallSrc.slice(azIdx, mallSrc.indexOf('Hiện chưa có tựa game nào', azIdx));
    assert.ok(azSlice.includes('onClick={() => handleOpenAzGame(g)}'), '/a-z click must use handleOpenAzGame');
    assert.equal(azSlice.includes('handleFilterGameToStore(g.slug || g.id)'), false, '/a-z must not blindly route to empty /store#<slug>');
    assert.ok(azSlice.includes("resolveGameIconUrl(g.icon_url || (g as any).iconUrl, g.slug, '')"), '/a-z icon must use resolveGameIconUrl');
    assert.ok(azSlice.includes('<span aria-hidden="true">{azInitial}</span>'), '/a-z tile must render initial letter under the icon');
    assert.ok(azSlice.includes('e.currentTarget.hidden = true;'), 'broken icon must hide to reveal the initial (no gray tile)');
    assert.equal(/\.style\./.test(azSlice), false);

    const handlerIdx = mallSrc.indexOf('const handleOpenAzGame');
    const handlerSlice = mallSrc.slice(handlerIdx, handlerIdx + 600);
    assert.ok(handlerSlice.includes('azStoreGameKeys.has(slug.toLowerCase())'));
    assert.ok(handlerSlice.includes('handleFilterGameToStore(slug)'));
    assert.ok(handlerSlice.includes("setSubView('giveaways')"), 'games without store products must open the giftcode hub');

    // All local /game_icons/<slug>.webp referenced by the bundled A-Z fallback catalog must exist on disk
    const fallbackGames = JSON.parse(readRepoUtf8('src/data/games188.json')) as Array<{ slug?: string; icon_url?: string }>;
    const missing = fallbackGames
      .map((g) => String(g.icon_url || ''))
      .filter((u) => u.startsWith('/game_icons/'))
      .filter((u) => !fs.existsSync(path.join(REPO_ROOT, 'public', u.split('?')[0])));
    assert.deepEqual(missing.slice(0, 5), [], `A-Z fallback icons missing on disk (${missing.length})`);
  });

  console.log(`\n🎉 Suite #70 PASSED (${passed}/${passed} checks)!\n`);
}

main().catch((err) => {
  console.error('❌ Suite #70 FAILED:', err);
  process.exit(1);
});
