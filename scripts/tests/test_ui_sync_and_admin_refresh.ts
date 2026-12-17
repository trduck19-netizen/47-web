/**
 * Regression & contract test suite for Storefront UI/UX Synchronization (A1–A8)
 * and Admin UI Refresh (B1–B6).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  resolveProductFulfillmentAndEscrow,
  pickPolicyText,
} from '../../src/utils/fulfillmentAndEscrowPolicy';
import {
  buildLocalizedStoreCategoryTabs,
  matchesStoreCategoryTab,
  getLocalizedStoreCategoryLabel,
} from '../../src/utils/storeCategoryLocalization';
import {
  presentStorefrontProductCard,
  formatUnifiedStorefrontPrice,
} from '../../src/utils/productCardPresenter';
import {
  DEFAULT_FLOATING_NOTIFICATION,
  resolveLocalizedFloatingNotification,
} from '../../src/types/floatingNotification';
import { formatOrdersSyncStatus } from '../../src/admin/utils/ordersSyncFormat';

const REPO_ROOT = process.cwd();
const readRepo = (rel: string) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  FAIL: ${name}\n    ${err?.message || err}`);
  }
}

console.log('=== Storefront UI Sync (A1–A8) & Admin UI Refresh (B1–B6) Tests ===');

// ---------------------------------------------------------------------------
// A1: Top Layer Modal Shell, Toast Popover & Layer Coordination
// ---------------------------------------------------------------------------
test('A1: AccessibleModalShell uses native <dialog> showModal(), Safari rect fallback, and scroll containment CSS', () => {
  const shellSrc = readRepo('src/components/ui/AccessibleModalShell.tsx');
  assert.ok(shellSrc.includes('<dialog'), 'Must render native <dialog>');
  assert.ok(shellSrc.includes('.showModal()'), 'Must promote to browser Top Layer via showModal()');
  assert.ok(shellSrc.includes('getBoundingClientRect'), 'Must implement Safari pointerdown/pointerup bounding-rect light-dismiss fallback');
  assert.ok(shellSrc.includes('dataset.topLayerModalOpen'), 'Must toggle data-top-layer-modal-open for toast/popup coordination');

  const css = readRepo('src/index.css');
  assert.ok(css.includes('.accessible-modal-dialog[open]'), 'Dialog display rule must be scoped to [open]');
  assert.ok(css.includes('dialog:modal') && css.includes('overscroll-behavior: contain'), 'Must contain scroll on dialog:modal');
  assert.ok(css.includes('.toast-popover-layer[popover]'), 'Must style popover toast layer');

  const toastSrc = readRepo('src/components/Toast.tsx');
  assert.ok(toastSrc.includes("'manual'") && toastSrc.includes('showPopover'), 'ToastContainer must use manual Popover API to stay above <dialog>');

  const appSrc = readRepo('src/App.tsx');
  assert.ok(appSrc.includes('setSelectedProduct(null)'), 'App.tsx must coordinate closing ProductDetail when opening Cart/Auth/Wallet');
});

// ---------------------------------------------------------------------------
// A2: Shopee 3-Block ProductDetailModal (Gallery order-1 -> Purchase Panel order-2 -> Details order-3) + Pinned Bottom CTA Bar
// ---------------------------------------------------------------------------
test('A2: ProductDetailModal renders Shopee 3-block grid (top gallery on mobile, variant selector before CTA) and pins bottom CTA bar with safe-area padding', () => {
  const detailSrc = readRepo('src/components/ProductDetailModal.tsx');
  assert.ok(detailSrc.includes('AccessibleModalShell'), 'ProductDetailModal must use AccessibleModalShell');
  assert.ok(
    detailSrc.includes('order-1 lg:col-span-5') &&
      detailSrc.includes('order-2 lg:col-span-7') &&
      detailSrc.includes('order-3 lg:col-span-12'),
    'Must render 12-col product layout (Gallery order-1 lg:col-span-5 -> Sticky Buy Box order-2 lg:col-span-7 -> Full-Width Info order-3 lg:col-span-12)'
  );
  assert.ok(detailSrc.includes('data-testid="mobile-sticky-cta-bar"'), 'Must render pinned mobile bottom CTA bar');
  assert.ok(detailSrc.includes('data-testid="product-detail-mobile-chat-btn"'), 'Must render mobile sticky Chat button');
  const css = readRepo('src/index.css');
  assert.ok(css.includes('safe-area-inset-bottom') && css.includes('scroll-padding-bottom'), 'Must handle mobile safe-area inset and scroll-padding-bottom');
});

// ---------------------------------------------------------------------------
// A3: Fulfillment & Escrow Policy SSOT (48h Digital vs 168h Physical)
// ---------------------------------------------------------------------------
test('A3: resolveProductFulfillmentAndEscrow separates delivery speed, validity, and 48h/168h escrow without conflicting copy', () => {
  const digitalAuto = resolveProductFulfillmentAndEscrow({
    product_type: 'digital',
    fulfillment_mode: 'AUTO_VAULT',
    warranty_text: 'B\u1ea3o h\u00e0nh 24h',
  });
  assert.equal(digitalAuto.escrow.hours, 48);
  assert.equal(digitalAuto.fulfillment.code, 'DIGITAL_AUTO_INSTANT');
  assert.ok(pickPolicyText(digitalAuto.escrow.shortBadge, 'en').includes('48h'));
  assert.ok(pickPolicyText(digitalAuto.escrow.detail, 'en').includes('48-hour'));
  assert.ok(!pickPolicyText(digitalAuto.escrow.detail, 'en').includes('168'));
  assert.ok(pickPolicyText(digitalAuto.fulfillment.badge, 'en').toLowerCase().includes('instant'));

  const digitalManual = resolveProductFulfillmentAndEscrow({
    product_type: 'digital',
    fulfillment_mode: 'MANUAL_ON_DEMAND',
  });
  assert.equal(digitalManual.escrow.hours, 48);
  assert.equal(digitalManual.fulfillment.code, 'DIGITAL_MANUAL');
  assert.ok(!pickPolicyText(digitalManual.fulfillment.badge, 'en').toLowerCase().includes('instant'));

  const physicalProd = resolveProductFulfillmentAndEscrow({
    product_type: 'physical',
  });
  assert.equal(physicalProd.escrow.hours, 168);
  assert.equal(physicalProd.fulfillment.code, 'PHYSICAL_COURIER');
  assert.ok(pickPolicyText(physicalProd.escrow.shortBadge, 'en').includes('168h'));
  assert.ok(pickPolicyText(physicalProd.escrow.detail, 'en').includes('168-hour'));

  const directSepay = resolveProductFulfillmentAndEscrow({ product_type: 'digital' }, 'DIRECT_SEPAY');
  assert.equal(directSepay.escrow.eligible, false);
  assert.equal(directSepay.escrow.hours, 0);

  const viLocale = JSON.parse(readRepo('src/locales/vi.json'));
  const enLocale = JSON.parse(readRepo('src/locales/en.json'));
  assert.ok(String(viLocale.mall.hero.slide2Badge).includes('48H–168H'), 'VI Hero slide 2 badge must cite 48H–168H');
  assert.ok(String(enLocale.mall.hero.slide2Badge).includes('48H–168H'), 'EN Hero slide 2 badge must cite 48H–168H');
});

// ---------------------------------------------------------------------------
// A4: Epoch-Versioned Stale Cache Guard & Public Audit Script
// ---------------------------------------------------------------------------
test('A4: dataService guards pre-epoch localStorage cache and public test artifact auditor exists', () => {
  const dataServiceSrc = readRepo('src/services/dataService.ts');
  assert.ok(dataServiceSrc.includes('pine_catalog_epoch_v1'), 'dataService.ts must track catalog epoch in localStorage');
  assert.ok(fs.existsSync(path.join(REPO_ROOT, 'scripts/audit-public-test-artifacts.mjs')), 'Public test artifact audit script must exist');
});

// ---------------------------------------------------------------------------
// A5: Bilingual Store Categories (0 VI Leak, 0 Duplicate Digital Goods) & Popup
// ---------------------------------------------------------------------------
test('A5: Store categories translate 100% of live IDs in EN, deduplicate Digital Goods, and localize FloatingAnnouncement', () => {
  const liveLikeCategories = [
    { id: 'pack', label: 'G\u00f3i n\u1ea1p' },
    { id: 'monthly', label: 'Th\u1ebb th\u00e1ng / VIP' },
    { id: 'gift', label: 'Giftcode \u0110\u1eb7c Bi\u1ec7t' },
    { id: 'account', label: 'T\u00e0i kho\u1ea3n Game' },
    { id: 'digital', label: 'H\u00e0ng S\u1ed1' },
    { id: 'digital_service', label: 'D\u1ecbch v\u1ee5 s\u1ed1' },
    { id: 'entertainment', label: 'Gi\u1ea3i Tr\u00ed S\u1ed1 & Gift Card' },
    { id: 'fashion', label: 'Th\u1eddi Trang & Ph\u1ee5 Ki\u1ec7n' },
    { id: 'beauty', label: 'S\u1ee9c Kh\u1ecfe & L\u00e0m \u0110\u1eb9p' },
    { id: 'tech', label: '\u0110i\u1ec7n T\u1eed & C\u00f4ng Ngh\u1ec7' },
    { id: 'other', label: 'H\u00e0ng S\u1ed1' },
  ];

  const enTabs = buildLocalizedStoreCategoryTabs(liveLikeCategories, 'en');
  const digitalTabs = enTabs.filter((t) => t.label.toLowerCase() === 'digital goods');
  assert.equal(digitalTabs.length, 1, 'Duplicate Digital Goods (digital + other) must be merged into 1 tab');
  assert.ok(
    digitalTabs[0].id === 'digital' && Array.isArray(digitalTabs[0].mergedIds) && digitalTabs[0].mergedIds.includes('other'),
    'Merged Digital Goods tab must merge other into digital'
  );
  assert.ok(matchesStoreCategoryTab({ category: 'other' }, 'digital', enTabs), 'Merged tab must match legacy other product');

  const vietDiacriticsRegex = /[\u00e0-\u00e3\u00e8-\u00ea\u00ec-\u00ed\u00f2-\u00f5\u00f9-\u00fa\u00fd\u0103\u0111\u0129\u0169\u01a1\u01b0\u1ea1\u1ea3\u1ea5\u1ea7\u1ea9\u1eab\u1ead\u1eaf\u1eb1\u1eb3\u1eb5\u1eb7\u1eb9\u1ebb\u1ebd\u1ebf\u1ec1\u1ec3\u1ec5\u1ec7\u1ec9\u1ecb\u1ecd\u1ecf\u1ed1\u1ed3\u1ed5\u1ed7\u1ed9\u1edb\u1edd\u1edf\u1ee1\u1ee3\u1ee5\u1ee7\u1ee9\u1eeb\u1eed\u1eef\u1ef1\u1ef3\u1ef5\u1ef7\u1ef9]/i;
  for (const tab of enTabs) {
    assert.ok(!vietDiacriticsRegex.test(tab.label), `EN category tab "${tab.id}" leaked Vietnamese label: "${tab.label}"`);
  }
  assert.equal(getLocalizedStoreCategoryLabel({ id: 'fashion', label: 'Th\u1eddi Trang & Ph\u1ee5 Ki\u1ec7n' }, 'en'), 'Fashion & Accessories');

  // FloatingAnnouncement bilingual resolution
  const enDefault = resolveLocalizedFloatingNotification(DEFAULT_FLOATING_NOTIFICATION, 'en');
  assert.equal(enDefault.isSourceFallbackVi, false);
  assert.ok(!vietDiacriticsRegex.test(enDefault.title), `Default EN floating notification leaked VI title: ${enDefault.title}`);
  assert.ok(!vietDiacriticsRegex.test(enDefault.message), `Default EN floating notification leaked VI message: ${enDefault.message}`);

  const explicitEn = resolveLocalizedFloatingNotification(
    {
      ...DEFAULT_FLOATING_NOTIFICATION,
      title: 'Khuy\u1ebfn m\u00e3i \u0111\u1eb7c bi\u1ec7t',
      title_en: 'Special Promotion',
      message: 'Gi\u1ea3m 20% h\u00f4m nay',
      message_en: '20% off today',
    },
    'en'
  );
  assert.equal(explicitEn.title, 'Special Promotion');
  assert.equal(explicitEn.message, '20% off today');
  assert.equal(explicitEn.isSourceFallbackVi, false);

  const customViOnly = resolveLocalizedFloatingNotification(
    {
      ...DEFAULT_FLOATING_NOTIFICATION,
      title: 'Th\u00f4ng b\u00e1o b\u1ea3o tr\u00ec ri\u00eang',
      title_en: '',
      message: 'H\u1ec7 th\u1ed1ng n\u00e2ng c\u1ea5p l\u00fac 23h',
      message_en: '',
    },
    'en'
  );
  assert.equal(customViOnly.isSourceFallbackVi, true, 'Untranslated custom VI notice must flag isSourceFallbackVi for lang="vi"');
});

// ---------------------------------------------------------------------------
// A6: Unified Product Card Presentation Across Home & Store
// ---------------------------------------------------------------------------
test('A6: Home and Store render identical trust badge, fulfillment chip and currency format for the same product', () => {
  const sampleProductMissingStatus: any = {
    id: 'prod_no_status',
    title: 'Unknown Status Pack',
    current_price: 50000,
    original_price: 65000,
    stock_quantity: 12,
    product_type: 'digital',
    fulfillment_mode: 'AUTO_VAULT',
    seller_id: 'sel_1',
    is_official: false,
  };
  const sampleProduct: any = {
    ...sampleProductMissingStatus,
    id: 'prod_1',
    title: '3Q Top-up Pack',
    seller_status: 'ACTIVE',
    seller_verified: true,
  };
  const mockFormatCurrency = (val: number, lang?: any) =>
    lang === 'en' ? `${val.toLocaleString('en-US')} VND` : `${val.toLocaleString('vi-VN')}₫`;

  const unverifiedEn = presentStorefrontProductCard(sampleProductMissingStatus, {
    language: 'en',
    formatCurrency: mockFormatCurrency,
    buttonBehavior: 'add_to_cart',
  });
  assert.equal(unverifiedEn.trustBadge, null, 'Product with seller_id but missing server status must NOT show Verified or Mall badge');

  const homeEn = presentStorefrontProductCard(sampleProduct, {
    language: 'en',
    formatCurrency: mockFormatCurrency,
    buttonBehavior: 'add_to_cart',
  });
  const storeEn = presentStorefrontProductCard(sampleProduct, {
    language: 'en',
    formatCurrency: mockFormatCurrency,
    buttonBehavior: 'buy_now',
  });
  assert.ok(homeEn.trustBadge && storeEn.trustBadge, 'Server-verified ACTIVE seller must render trust badge');
  assert.equal(homeEn.trustBadge.tone, storeEn.trustBadge.tone, 'Trust badge tone must match across Home and Store');
  assert.equal(homeEn.trustBadge.label, storeEn.trustBadge.label, 'Trust badge label must match across Home and Store');
  assert.equal(homeEn.fulfillmentBadge, storeEn.fulfillmentBadge, 'Fulfillment badge must match across Home and Store');
  const expectedPrice = formatUnifiedStorefrontPrice(50000, { language: 'en', formatCurrency: mockFormatCurrency });
  assert.equal(homeEn.formattedCurrentPrice, expectedPrice);
  assert.equal(storeEn.formattedCurrentPrice, expectedPrice);
});

// ---------------------------------------------------------------------------
// A7 & A8: Mobile Touch Targets, Admin Login Guard & Zero FOMO Toast in Admin
// ---------------------------------------------------------------------------
test('A7 & A8: Mobile header touch targets >= 44px, Admin password toggle accessible, zero MarketingNotificationToast in AdminApp', () => {
  const mallSrc = readRepo('src/components/mall/UniversalMallView.tsx');
  assert.ok(mallSrc.includes('min-w-[44px] min-h-[44px]'), 'Mobile header buttons must enforce >= 44x44px hit targets');

  const loginSrc = readRepo('src/admin/components/AdminLoginGuard.tsx');
  assert.ok(loginSrc.includes('aria-pressed={showPassword}'), 'Admin password eye toggle must expose aria-pressed');
  assert.ok(loginSrc.includes('touch-target-44') && loginSrc.includes('min-w-[40px] min-h-[40px]'), 'Admin password eye toggle must widen hit area');
  assert.ok(loginSrc.includes('htmlFor="admin-login-identifier"') && loginSrc.includes('htmlFor="admin-login-password"'), 'Admin login inputs must bind explicit label/htmlFor');

  const adminAppSrc = readRepo('src/admin/AdminApp.tsx');
  assert.ok(!adminAppSrc.includes('MarketingNotificationToast'), 'AdminApp.tsx must NEVER import or render MarketingNotificationToast');
});

// ---------------------------------------------------------------------------
// B1–B5: Admin Shell, Shared Dialogs, Dashboard, Orders & Lazy Config Panel
// ---------------------------------------------------------------------------
test('B1–B5: AdminTopbar, FormModal/ConfirmModal, DigitalFeatures, StatCard, Orders sync formatting & Config panel contracts', () => {
  const topbarSrc = readRepo('src/admin/components/AdminTopbar.tsx');
  assert.ok(topbarSrc.includes('<h1') && topbarSrc.includes('min-w-0 flex-1') && topbarSrc.includes('admin-topbar-title-region'), 'AdminTopbar must give title generous min-w-0 flex-1 space');
  assert.ok(topbarSrc.includes('isQuickActionOpen') && topbarSrc.includes("t('admShellExt.moreToolsBtn')"), 'AdminTopbar must consolidate secondary tools into More menu');

  const sidebarSrc = readRepo('src/admin/components/AdminSidebar.tsx');
  assert.ok(sidebarSrc.includes('aria-current={isActive ? \'page\' : undefined}'), 'AdminSidebar must expose aria-current="page"');
  assert.ok(sidebarSrc.includes('activeNavBtnRef'), 'AdminSidebar must auto-scroll active item into view');

  const formModalSrc = readRepo('src/admin/components/ui/FormModal.tsx');
  const confirmModalSrc = readRepo('src/admin/components/ui/ConfirmModal.tsx');
  assert.ok(formModalSrc.includes('AccessibleModalShell'), 'FormModal must be backed by AccessibleModalShell (<dialog>)');
  assert.ok(confirmModalSrc.includes('AccessibleModalShell') && confirmModalSrc.includes("autoFocus={variant === 'danger' || variant === 'warning'}"), 'ConfirmModal must focus Cancel by default for danger/warning');

  const dfSrc = readRepo('src/admin/modules/DigitalFeaturesModule.tsx');
  assert.ok(dfSrc.includes('<FormModal') && dfSrc.includes('aria-describedby='), 'DigitalFeaturesModule must use FormModal and aria-describedby on locked switches');
  assert.ok(dfSrc.includes('min-h-[36px] min-w-[44px]'), 'DigitalFeaturesModule switches must have widened hit targets');

  const statCardSrc = readRepo('src/admin/components/ui/StatCard.tsx');
  assert.ok(statCardSrc.includes('compact?: boolean') && statCardSrc.includes("t('admShellExt.vsYesterday')"), 'StatCard must support compact mode and 6-lang default change label');

  // Orders sync formatter: zero raw COMPLETE_EMPTY in UI label
  const emptyStatusVi = formatOrdersSyncStatus(
    { state: 'COMPLETE_EMPTY', platformOk: true, sellerOk: true, platformCount: 0, sellerCount: 0, platformHasMore: false, sellerHasMore: false, windowLimitPerSource: 500, errors: [], fetchedAt: '' },
    'vi'
  );
  const emptyStatusEn = formatOrdersSyncStatus(
    { state: 'COMPLETE_EMPTY', platformOk: true, sellerOk: true, platformCount: 0, sellerCount: 0, platformHasMore: false, sellerHasMore: false, windowLimitPerSource: 500, errors: [], fetchedAt: '' },
    'en'
  );
  assert.ok(!emptyStatusVi.label.includes('COMPLETE_EMPTY'), 'VI sync label must not expose raw COMPLETE_EMPTY');
  assert.ok(!emptyStatusEn.label.includes('COMPLETE_EMPTY'), 'EN sync label must not expose raw COMPLETE_EMPTY');
  assert.equal(emptyStatusEn.diagnosticCode, 'COMPLETE_EMPTY');

  const ordersSrc = readRepo('src/admin/modules/OrdersModule.tsx');
  assert.ok(ordersSrc.includes('formatOrdersSyncStatus') && ordersSrc.includes('advancedFilters='), 'OrdersModule must use formatOrdersSyncStatus and DataTable advancedFilters');

  const sellerModSrc = readRepo('src/admin/modules/SellerModerationModule.tsx');
  assert.ok(sellerModSrc.includes("React.lazy(() => import('./SellerMarketplaceConfigPanel'))"), 'SellerModerationModule must lazy-load SellerMarketplaceConfigPanel');
  const cfgPanelSrc = readRepo('src/admin/modules/SellerMarketplaceConfigPanel.tsx');
  assert.ok(cfgPanelSrc.includes('role="tablist"') && cfgPanelSrc.includes('sticky bottom-0') && cfgPanelSrc.includes('totalDirtyCount'), 'Config panel must provide 4 accessible groups, dirty tracking, and sticky save bar');
});

console.log(`\nSUMMARY: ${passed} passed, ${failed} failed (total ${passed + failed})`);
if (failed > 0) process.exit(1);
