import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  clearModalEscapeStackForTests,
  dispatchModalEscapeEvent,
  getActiveModalEscapeDepth,
  registerModalEscape,
} from '../../src/hooks/useModalEscape';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
}

let passed = 0;
function check(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  PASS [${passed}] ${name}`);
}

console.log('=== Running post-2460494 UI Polish (§2 B1 & §5 B8) Verification Suite ===');

// ---------------------------------------------------------------------------
// (a) useModalEscape LIFO stack behavior & global window listener lifecycle
// ---------------------------------------------------------------------------
check('useModalEscape LIFO stack closes ONLY topmost modal and cleans up listener', () => {
  clearModalEscapeStackForTests();
  assert.equal(getActiveModalEscapeDepth(), 0);

  let windowListenerCount = 0;
  let capturedKeydownListener: ((ev: any) => void) | null = null;
  const prevWindow = (globalThis as any).window;

  (globalThis as any).window = {
    addEventListener: (type: string, fn: (ev: any) => void, options?: boolean) => {
      if (type === 'keydown' && options === true) {
        windowListenerCount += 1;
        capturedKeydownListener = fn;
      }
    },
    removeEventListener: (type: string, fn: (ev: any) => void, options?: boolean) => {
      if (type === 'keydown' && options === true && capturedKeydownListener === fn) {
        windowListenerCount -= 1;
        capturedKeydownListener = null;
      }
    },
  };

  try {
    const closedOrder: string[] = [];
    const unregBase = registerModalEscape(() => closedOrder.push('base_modal'));
    assert.equal(getActiveModalEscapeDepth(), 1);
    assert.equal(windowListenerCount, 1, 'Global capture listener attaches once on first open modal');

    const unregMiddle = registerModalEscape(() => closedOrder.push('middle_modal'));
    const unregTop = registerModalEscape(() => closedOrder.push('top_modal'));
    assert.equal(getActiveModalEscapeDepth(), 3);
    assert.equal(windowListenerCount, 1, 'Global capture listener is not duplicated when stacking modals');

    // Non-Escape key should be ignored
    let prevented = false;
    let stopped = false;
    let stoppedImmediate = false;
    const enterHandled = dispatchModalEscapeEvent({
      key: 'Enter',
      preventDefault: () => { prevented = true; },
      stopPropagation: () => { stopped = true; },
      stopImmediatePropagation: () => { stoppedImmediate = true; },
    });
    assert.equal(enterHandled, false);
    assert.equal(prevented, false);
    assert.deepEqual(closedOrder, []);

    // Already defaultPrevented Escape should be ignored
    const defaultPreventedHandled = dispatchModalEscapeEvent({
      key: 'Escape',
      defaultPrevented: true,
      preventDefault: () => { prevented = true; },
      stopPropagation: () => { stopped = true; },
    });
    assert.equal(defaultPreventedHandled, false);
    assert.deepEqual(closedOrder, []);

    // 1st Escape via captured window listener closes ONLY top_modal
    assert.ok(capturedKeydownListener, 'Captured keydown listener must exist');
    capturedKeydownListener!({
      key: 'Escape',
      defaultPrevented: false,
      preventDefault: () => { prevented = true; },
      stopPropagation: () => { stopped = true; },
      stopImmediatePropagation: () => { stoppedImmediate = true; },
    });
    assert.equal(prevented, true);
    assert.equal(stopped, true);
    assert.equal(stoppedImmediate, true);
    assert.deepEqual(closedOrder, ['top_modal']);

    // Unregister top_modal (idempotent even if called twice)
    unregTop();
    unregTop();
    assert.equal(getActiveModalEscapeDepth(), 2);

    // 2nd Escape closes ONLY middle_modal
    const secondHandled = dispatchModalEscapeEvent({
      key: 'Escape',
      preventDefault: () => {},
      stopPropagation: () => {},
    });
    assert.equal(secondHandled, true);
    assert.deepEqual(closedOrder, ['top_modal', 'middle_modal']);

    unregMiddle();
    assert.equal(getActiveModalEscapeDepth(), 1);

    // 3rd Escape closes base_modal
    const thirdHandled = dispatchModalEscapeEvent({
      key: 'Escape',
      preventDefault: () => {},
      stopPropagation: () => {},
    });
    assert.equal(thirdHandled, true);
    assert.deepEqual(closedOrder, ['top_modal', 'middle_modal', 'base_modal']);

    unregBase();
    assert.equal(getActiveModalEscapeDepth(), 0);
    assert.equal(windowListenerCount, 0, 'Global capture listener detaches cleanly when stack is empty');

    // Escape on empty stack is a no-op
    let emptyPrevented = false;
    const emptyHandled = dispatchModalEscapeEvent({
      key: 'Escape',
      preventDefault: () => { emptyPrevented = true; },
      stopPropagation: () => {},
    });
    assert.equal(emptyHandled, false);
    assert.equal(emptyPrevented, false);
  } finally {
    clearModalEscapeStackForTests();
    (globalThis as any).window = prevWindow;
  }
});

// ---------------------------------------------------------------------------
// (b) EmailSubscriptionModal: useModalEscape above early return + backdrop + clearance
// ---------------------------------------------------------------------------
check('EmailSubscriptionModal wires useModalEscape above early return with backdrop dismiss & header clearance', () => {
  const src = readRepoFile('src/components/notification/EmailSubscriptionModal.tsx');
  const hookIdx = src.indexOf('useModalEscape(isOpen, onClose)');
  const earlyReturnIdx = src.indexOf('if (!isOpen) return null;');
  assert.ok(hookIdx > 0, 'EmailSubscriptionModal must call useModalEscape(isOpen, onClose)');
  assert.ok(earlyReturnIdx > 0, 'EmailSubscriptionModal must keep early return guard');
  assert.ok(hookIdx < earlyReturnIdx, 'useModalEscape MUST be called unconditionally above if (!isOpen) return null');

  assert.match(
    src,
    /onClick=\{onClose\}[\s\S]{0,200}fixed inset-0 z-(?:40|50)\b[^"]*pt-20 sm:pt-\[180px\]/,
    'EmailSubscriptionModal outer backdrop must bind onClick={onClose}, z-40/z-50 (< z-[70]), and pt-20 sm:pt-[180px]'
  );
  assert.ok(
    src.includes('sm:max-h-[calc(100vh-192px)]'),
    'EmailSubscriptionModal dialog card must constrain height with sm:max-h-[calc(100vh-192px)]'
  );
});

// ---------------------------------------------------------------------------
// (c) UniversalMallView & App.tsx: shopee-sticky-header z-[70], search modal auto-dismiss, §0 preserved
// ---------------------------------------------------------------------------
check('UniversalMallView raises shopee-sticky-header to z-[70], dispatches search close event, and preserves B2', () => {
  const mallSrc = readRepoFile('src/components/mall/UniversalMallView.tsx');
  assert.match(
    mallSrc,
    /className="sticky top-0 z-\[70\] shopee-sticky-header"/,
    'shopee-sticky-header must have z-[70]'
  );
  assert.ok(
    mallSrc.includes("new CustomEvent('wcg_close_storefront_modals')"),
    'UniversalMallView search must dispatch wcg_close_storefront_modals'
  );
  assert.ok(
    mallSrc.includes("addEventListener('wcg_close_storefront_modals'"),
    'UniversalMallView must listen for wcg_close_storefront_modals to close guarantee/support/coupon modals'
  );
  assert.ok(
    mallSrc.includes('normalizeVietnamese'),
    '§0 B2 dynamic search suggestion normalization must remain intact'
  );

  const appSrc = readRepoFile('src/App.tsx');
  const walletHookIdx = appSrc.indexOf('useModalEscape(isWalletModalOpen');
  const sellerEarlyReturnIdx = appSrc.indexOf("if (currentTab === 'seller')");
  const adminEarlyReturnIdx = appSrc.indexOf("if (currentTab === 'admin')");
  assert.ok(walletHookIdx > 0, 'App.tsx must register centralized useModalEscape for isWalletModalOpen');
  assert.ok(
    walletHookIdx < sellerEarlyReturnIdx && walletHookIdx < adminEarlyReturnIdx,
    'App.tsx useModalEscape hooks must be placed above seller/admin early returns'
  );
  assert.ok(
    appSrc.includes("addEventListener('wcg_close_storefront_modals'"),
    'App.tsx must listen for wcg_close_storefront_modals'
  );
  assert.ok(
    !appSrc.includes('relative z-10 flex-1 flex flex-col w-full max-w-full'),
    'App.tsx main wrapper must not trap shopee-sticky-header inside a z-10 stacking context'
  );
});

// ---------------------------------------------------------------------------
// (d) Storefront modals: hook order safety (no useModalEscape below early return) & z-index < 70
// ---------------------------------------------------------------------------
const STOREFRONT_MODAL_FILES = [
  'src/components/notification/EmailSubscriptionModal.tsx',
  'src/components/AuthModal.tsx',
  'src/components/MyReceivedCodesModal.tsx',
  'src/components/ProductDetailModal.tsx',
  'src/components/ProductCheckoutModal.tsx',
  'src/components/cart/CartDrawerModal.tsx',
  'src/components/wishlist/WishlistDrawerModal.tsx',
  'src/components/BookmarkDrawer.tsx',
  'src/components/mall/MallGuaranteeModal.tsx',
  'src/components/mall/MallSupportModal.tsx',
  'src/components/voucher/ShopeeCouponModal.tsx',
  'src/components/PackageShareModal.tsx',
  'src/components/ShareModal.tsx',
  'src/components/DownloadAppModal.tsx',
  'src/components/AllUpcomingGamesModal.tsx',
  'src/components/MissionDetailModal.tsx',
  'src/components/NewsDetailModal.tsx',
  'src/components/shipping/ShippingTrackingModal.tsx',
  'src/components/UserProfileModal.tsx',
  'src/components/GrowthCenterModal.tsx',
  'src/components/SubmitCodeModal.tsx',
];

check('All 21 owned storefront modals use native <dialog> Top Layer or useModalEscape above early returns & keep non-dialog overlays below z-[70]', () => {
  for (const rel of STOREFRONT_MODAL_FILES) {
    const src = readRepoFile(rel);
    const usesNativeTopLayer = src.includes('AccessibleModalShell');
    const lastEscapeHookIdx = src.lastIndexOf('useModalEscape(');
    assert.ok(
      usesNativeTopLayer || lastEscapeHookIdx > 0,
      `${rel} must use AccessibleModalShell (<dialog> Top Layer) or call useModalEscape(...)`
    );

    // Find component-level early return null guard (e.g., `if (!isOpen...) return null;` or `if (!product...) return null;`)
    const earlyReturnMatch = /^\s*if\s*\([^)]*(?:!isOpen|!product|!article|typeof document === 'undefined')[^)]*\)\s*return\s+null;/m.exec(src);
    if (earlyReturnMatch && typeof earlyReturnMatch.index === 'number') {
      if (lastEscapeHookIdx > 0) {
        assert.ok(
          lastEscapeHookIdx < earlyReturnMatch.index,
          `${rel}: useModalEscape must appear BEFORE early return (${earlyReturnMatch[0].trim()})`
        );
      }
      const restOfFile = src.slice(earlyReturnMatch.index + earlyReturnMatch[0].length);
      const componentEndIdx = restOfFile.search(/\r?\n\};\r?\n/);
      const afterReturn = componentEndIdx !== -1 ? restOfFile.slice(0, componentEndIdx) : restOfFile;
      assert.ok(
        !/\buse(?:State|Effect|Memo|Callback|Ref|ModalEscape|LockBodyScroll|Language|Brand|ShopRiskCheck)\s*\(/.test(afterReturn),
        `${rel}: ZERO React hooks may appear after component early return null`
      );
    }

    // Verify no fixed inset-0 overlay in owned storefront modals uses z >= 70 (except NewsDetailModal which is full-page view without fixed inset-0)
    const highZMatches = src.match(/fixed inset-0[^"\n]*\bz-\[(?:7\d|[89]\d|\d{3,})\]/g);
    assert.equal(
      highZMatches,
      null,
      `${rel} must not render fixed inset-0 overlay at or above z-[70], found: ${highZMatches?.join(', ')}`
    );
  }

  // Verify §0 B12 SWR prefetch preserved in CartDrawerModal.tsx (now native <dialog> Top Layer) + UserWalletModal z-50 & sm:pt-[180px]
  const cartSrc = readRepoFile('src/components/cart/CartDrawerModal.tsx');
  assert.ok(cartSrc.includes('prefetchShopRisk('), 'CartDrawerModal.tsx must preserve B12 prefetchShopRisk');
  assert.ok(
    cartSrc.includes('AccessibleModalShell') || cartSrc.includes('sm:pt-[174px]'),
    'CartDrawerModal.tsx must use AccessibleModalShell (Top Layer above sticky header) or clear 173px sticky header'
  );
  const walletSrc = readRepoFile('src/components/UserWalletModal.tsx');
  assert.ok(
    walletSrc.includes('AccessibleModalShell') ||
      (walletSrc.includes('fixed inset-0 z-50') && walletSrc.includes('sm:pt-[180px]') && walletSrc.includes('onClick={onClose}')),
    'UserWalletModal.tsx must use AccessibleModalShell (Top Layer above sticky header) or z-50 with sm:pt-[180px]'
  );
});

// ---------------------------------------------------------------------------
// (e) §5 (B8): AdminSidebar, MultiLineAnalyticsChart, OrdersModule break-words & Rule 9 100% widths
// ---------------------------------------------------------------------------
check('AdminSidebar, MultiLineAnalyticsChart, and OrdersModule replace truncate with break-words & obey Rule 9', () => {
  const sidebarSrc = readRepoFile('src/admin/components/AdminSidebar.tsx');
  const chartSrc = readRepoFile('src/admin/components/MultiLineAnalyticsChart.tsx');
  const ordersSrc = readRepoFile('src/admin/modules/OrdersModule.tsx');

  // Zero `truncate` in all 3 files
  assert.ok(!/\btruncate\b/.test(sidebarSrc), 'AdminSidebar.tsx must have 0 truncate classes');
  assert.ok(!/\btruncate\b/.test(chartSrc), 'MultiLineAnalyticsChart.tsx must have 0 truncate classes');
  assert.ok(!/\btruncate\b/.test(ordersSrc), 'OrdersModule.tsx must have 0 truncate classes');

  // Specific required break-words patterns
  assert.ok(
    sidebarSrc.includes('{!collapsed && <span className="break-words leading-snug text-left">{item.label}</span>}'),
    'AdminSidebar.tsx item.label must use break-words leading-snug text-left'
  );
  assert.ok(
    chartSrc.includes('break-words leading-tight') && chartSrc.includes('{localizedLabel}'),
    'MultiLineAnalyticsChart.tsx localizedLabel & metric value must use break-words leading-tight'
  );
  assert.ok(
    ordersSrc.includes('break-words whitespace-normal leading-snug'),
    'OrdersModule.tsx description/customer/product cells must use break-words whitespace-normal leading-snug'
  );

  // Preserve §0 B9 (`...` loading state in OrdersModule) & B10 (AdminSidebar navSearch)
  assert.ok(
    ordersSrc.includes("!hasInitialLoaded && isLoading ? '...'"),
    'OrdersModule.tsx must preserve §0 B9 loading placeholder'
  );
  assert.ok(
    sidebarSrc.includes('navSearch'),
    'AdminSidebar.tsx must preserve §0 B10 sidebar search'
  );

  // Verify Rule 9: OrdersModule column widths sum to exact 100%
  const widthMatches = [...ordersSrc.matchAll(/width:\s*'(\d+(?:\.\d+)?)%'/g)];
  assert.equal(widthMatches.length, 5, 'OrdersModule.tsx must declare percentage widths on all 5 columns');
  const totalPct = widthMatches.reduce((sum, m) => sum + Number(m[1]), 0);
  assert.equal(totalPct, 100, `OrdersModule.tsx column widths must sum to 100%, got ${totalPct}%`);
});

console.log(`\nALL ${passed} UI POLISH VERIFICATION CHECKS PASSED!`);
