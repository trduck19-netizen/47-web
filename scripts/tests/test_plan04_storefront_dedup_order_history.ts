/**
 * Suite #126 — PLAN-04: Storefront Deduplication & 6-Language "Order History" Redesign
 *
 * Verifies:
 * 1. homepageSections.ts defaults enable strictly 4 non-duplicate shortcuts and disable vouchers_section.
 * 2. mergeHomepageSectionsConfig reconciles untouched legacy 8-shortcut & vouchers_section D1 payloads
 *    while preserving custom admin overrides and explicit Admin CMS saves (dedup_v1_preserved).
 * 3. functions/api/homepage-sections.ts bumps ETag to sections-v2- and cache key to _v=2.
 * 4. UniversalMallView.tsx deduplication markers (sparkles icon, adaptive grid, removed allProductsCount
 *    & duplicate Desktop Topbar Messages, ClipboardList trigger) and preserved MOIT footer links.
 * 5. MyReceivedCodesModal.tsx Top Layer AccessibleModalShell redesign, 3 tabs, Guest Card, KPI strip,
 *    search/filters, guarded/masked delivered_code, R2 download, lazy ShippingTrackingModal & pagination.
 * 6. 6-language Order History & Help Center FAQ parity across base locales and storefront packs.
 * 7. Zero Vietnamese diacritics in code/test files.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  getDefaultHomepageSectionsState,
  mergeHomepageSectionsConfig,
  validateHomepageSectionsPayload,
} from '../../src/config/homepageSections';

const REPO_ROOT = process.cwd();
const readRepo = (rel: string): string => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

const VI_DIACRITIC_RE =
  /[\u00c0-\u00c3\u00c8-\u00ca\u00cc-\u00cd\u00d2-\u00d5\u00d9-\u00da\u00dd\u00e0-\u00e3\u00e8-\u00ea\u00ec-\u00ed\u00f2-\u00f5\u00f9-\u00fa\u00fd\u0102-\u0103\u0110-\u0111\u0128-\u0129\u0168-\u0169\u01a0-\u01a1\u01af-\u01b0\u1ea0-\u1ef9]/;

let passed = 0;
let failed = 0;

function runCheck(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    console.error(err);
    failed++;
  }
}

console.log('=== Suite #126: PLAN-04 Storefront Deduplication & Order History Redesign ===');

runCheck('T1: homepageSections defaults enable 4 non-duplicate shortcuts and hide vouchers_section', () => {
  const defaults = getDefaultHomepageSectionsState();
  const vouchers = defaults.find((s) => s.id === 'vouchers_section');
  assert.ok(vouchers, 'vouchers_section must exist');
  assert.equal(vouchers.enabled, false, 'vouchers_section must default disabled');

  const categoriesGrid = defaults.find((s) => s.id === 'categories_grid');
  assert.ok(categoriesGrid && Array.isArray(categoriesGrid.subsections), 'categories_grid must have subsections');
  const enabledShortcuts = categoriesGrid.subsections
    .filter((s) => s.group === 'shortcuts' && s.enabled)
    .sort((a, b) => a.order - b.order)
    .map((s) => s.id);
  assert.deepEqual(enabledShortcuts, [
    'shortcut_protection_168h',
    'shortcut_digital_deals',
    'shortcut_vouchers',
    'shortcut_deal_hunter',
  ]);
});

runCheck('T2: mergeHomepageSectionsConfig reconciles untouched legacy 8-shortcut + vouchers_section D1 JSON & honors Admin saves', () => {
  // Exact footprint persisted on live D1 prior to PLAN-04
  const legacyD1Payload = [
    {
      id: 'categories_grid',
      enabled: true,
      order: 3,
      subsections: [
        { id: 'shortcut_instant_delivery', parentId: 'categories_grid', group: 'shortcuts', enabled: true, order: 1 },
        { id: 'shortcut_protection_168h', parentId: 'categories_grid', group: 'shortcuts', enabled: true, order: 2 },
        { id: 'shortcut_digital_deals', parentId: 'categories_grid', group: 'shortcuts', enabled: true, order: 3 },
        { id: 'shortcut_vouchers', parentId: 'categories_grid', group: 'shortcuts', enabled: true, order: 4 },
        { id: 'shortcut_deal_hunter', parentId: 'categories_grid', group: 'shortcuts', enabled: true, order: 5 },
        { id: 'shortcut_telegram_bot', parentId: 'categories_grid', group: 'shortcuts', enabled: true, order: 6 },
        { id: 'shortcut_open_shop', parentId: 'categories_grid', group: 'shortcuts', enabled: true, order: 7 },
        { id: 'shortcut_support_247', parentId: 'categories_grid', group: 'shortcuts', enabled: true, order: 8 },
        { id: 'shortcut_courier_shipping', parentId: 'categories_grid', group: 'shortcuts', enabled: false, order: 9 },
        { id: 'shortcut_lucky_wheel', parentId: 'categories_grid', group: 'shortcuts', enabled: false, order: 10 },
        { id: 'shortcut_vietqr_topup', parentId: 'categories_grid', group: 'shortcuts', enabled: false, order: 11 },
        { id: 'shortcut_game_zone', parentId: 'categories_grid', group: 'shortcuts', enabled: false, order: 12 },
      ],
    },
    {
      id: 'vouchers_section',
      enabled: true,
      order: 5,
    },
  ];

  const mergedLegacy = mergeHomepageSectionsConfig(legacyD1Payload);
  const mergedGrid = mergedLegacy.find((s) => s.id === 'categories_grid');
  const mergedVouchers = mergedLegacy.find((s) => s.id === 'vouchers_section');
  assert.equal(mergedVouchers?.enabled, false, 'Untouched legacy vouchers_section must reconcile to disabled');
  const reconciledIds = (mergedGrid?.subsections || [])
    .filter((s) => s.group === 'shortcuts' && s.enabled)
    .sort((a, b) => a.order - b.order)
    .map((s) => s.id);
  assert.deepEqual(reconciledIds, [
    'shortcut_protection_168h',
    'shortcut_digital_deals',
    'shortcut_vouchers',
    'shortcut_deal_hunter',
  ]);

  // Custom admin override on legacy shortcut must NOT be overwritten
  const customLegacy = JSON.parse(JSON.stringify(legacyD1Payload));
  customLegacy[0].subsections[6].link_url = '/custom-promo';
  const mergedCustom = mergeHomepageSectionsConfig(customLegacy);
  const customEnabled = (mergedCustom.find((s) => s.id === 'categories_grid')?.subsections || [])
    .filter((s) => s.group === 'shortcuts' && s.enabled);
  assert.equal(customEnabled.length, 8, 'Admin-customized legacy shortcuts must be preserved');

  // Explicit Admin CMS save stamps dedup_v1_preserved and retains Admin re-enabled toggles
  const validated = validateHomepageSectionsPayload({ sections: legacyD1Payload });
  assert.equal(validated.valid, true);
  const reMergedAfterAdminSave = mergeHomepageSectionsConfig(validated.sanitized);
  assert.equal(
    reMergedAfterAdminSave.find((s) => s.id === 'vouchers_section')?.enabled,
    true,
    'Explicit Admin save enabling vouchers_section must stick'
  );
  const afterSaveShortcuts = (reMergedAfterAdminSave.find((s) => s.id === 'categories_grid')?.subsections || [])
    .filter((s) => s.group === 'shortcuts' && s.enabled);
  assert.equal(afterSaveShortcuts.length, 8, 'Explicit Admin save enabling all 8 shortcuts must stick');
});

runCheck('T3: homepage-sections API bumps ETag to sections-v2- and Edge cache key to _v=2', () => {
  const apiSrc = readRepo('functions/api/homepage-sections.ts');
  assert.ok(apiSrc.includes('W/"sections-v2-${currentEpoch}"'), 'ETag must use sections-v2- prefix');
  assert.ok(apiSrc.includes('?_v=2&_epoch='), 'Edge cacheKey must include _v=2');
});

runCheck('T4: UniversalMallView deduplicates shortcuts, search hot-link, Desktop Topbar Messages & preserves MOIT footer', () => {
  const mallSrc = readRepo('src/components/mall/UniversalMallView.tsx');
  assert.ok(mallSrc.includes("renderIconBox('\u2728'"), 'shortcut_digital_deals must use sparkles icon');
  assert.ok(mallSrc.includes("'grid-cols-2 sm:grid-cols-4'"), 'Shortcut strip must use adaptive grid-cols-2 sm:grid-cols-4');
  assert.equal(mallSrc.includes('mall.search.allProductsCount_'), false, 'Trailing All (N packs) chip must be removed');
  assert.equal(mallSrc.includes("t('messaging.navLabel')"), false, 'Duplicate Desktop Topbar Messages button must be removed');
  assert.ok(mallSrc.includes('<ClipboardList'), 'Topbar Order History must use ClipboardList icon');

  const footerSrc = readRepo('src/components/mall/MallFooter.tsx');
  assert.ok(footerSrc.includes('/ho-tro-truc-tuyen'), 'MOIT /ho-tro-truc-tuyen link must remain preserved');
});

runCheck('T5: MyReceivedCodesModal upgrades to centered AccessibleModalShell, 3 tabs, filters, masking, R2 & ShippingTrackingModal', () => {
  const modalSrc = readRepo('src/components/MyReceivedCodesModal.tsx');
  assert.ok(modalSrc.includes('<AccessibleModalShell'), 'Must use native Top Layer AccessibleModalShell');
  assert.equal(modalSrc.includes('sm:pt-[180px]'), false, 'Must remove legacy sm:pt-[180px] offset');
  assert.ok(modalSrc.includes("initialTab = 'marketplace'"), 'Default tab must be marketplace (My Orders)');
  assert.ok(modalSrc.includes('data-testid="order-history-guest-card"'), 'Must render Guest Card for signed-out users');
  assert.ok(modalSrc.includes('data-testid="buyer-r2-download-btn"'), 'Must preserve buyer-r2-download-btn');
  assert.ok(modalSrc.includes('/api/downloads/${encodeURIComponent(grantId)}/sign'), 'Must preserve R2 download sign API');
  assert.ok(modalSrc.includes('ShippingTrackingModal'), 'Must wire lazy ShippingTrackingModal for physical shipments');
  assert.ok(modalSrc.includes('safeParseVariantChips'), 'Must safely parse selected_variant_json');
  assert.ok(modalSrc.includes('maskDeliveryPayload') && modalSrc.includes('!isRefunded'), 'Must mask delivered_code and hide on REFUNDED/empty');
  assert.ok(modalSrc.includes('/api/my-seller-orders?page=${pageToLoad}&limit=20'), 'Must paginate /api/my-seller-orders');
  assert.ok(modalSrc.includes('useBrand()'), 'Must use platformWalletEnabled from BrandContext for price formatting');
});

runCheck('T6: 6-language Order History rename & storefront pack symmetry across vi, en, zh, th, lo, ru', () => {
  const expectedTitleByLang: Record<string, string> = {
    vi: 'L\u1ecbch S\u1eed \u0110\u01a1n H\u00e0ng',
    en: 'Order History',
    zh: '\u8ba2\u5355\u8bb0\u5f55',
    th: '\u0e1b\u0e23\u0e30\u0e27\u0e31\u0e15\u0e34\u0e04\u0e33\u0e2a\u0e31\u0e48\u0e07\u0e0b\u0e37\u0e49\u0e2d',
    lo: '\u0e9b\u0eb0\u0eab\u0ea7\u0eb1\u0e94\u0e84\u0eb3\u0eaa\u0eb1\u0ec8\u0e87\u0e8a\u0eb7\u0ec9',
    ru: '\u0418\u0441\u0442\u043e\u0440\u0438\u044f \u0437\u0430\u043a\u0430\u0437\u043e\u0432',
  };
  const langs = Object.keys(expectedTitleByLang);
  const viPack = JSON.parse(readRepo('src/locales/packs/storefront-vi.json'));
  const refOrderHistoryKeys = Object.keys(viPack.sfViewsExt || {})
    .filter((k) => k.startsWith('orderHistory_'))
    .sort();
  assert.ok(refOrderHistoryKeys.length >= 40, `Expected >= 40 orderHistory_* keys, got ${refOrderHistoryKeys.length}`);

  for (const lang of langs) {
    const base = JSON.parse(readRepo(`src/locales/${lang}.json`));
    assert.equal(base?.mall?.topNav?.myVault, expectedTitleByLang[lang], `${lang}.json mall.topNav.myVault mismatch`);
    assert.ok(
      String(base?.mall?.footer?.supportCenterLink || '').length >= 4,
      `${lang}.json mall.footer.supportCenterLink must be non-empty`
    );

    const pack = JSON.parse(readRepo(`src/locales/packs/storefront-${lang}.json`));
    assert.equal(pack?.sfViewsExt?.vault_modalTitle, expectedTitleByLang[lang], `storefront-${lang}.json vault_modalTitle mismatch`);
    const langKeys = Object.keys(pack.sfViewsExt || {})
      .filter((k) => k.startsWith('orderHistory_'))
      .sort();
    assert.deepEqual(langKeys, refOrderHistoryKeys, `storefront-${lang}.json orderHistory_* keys must match vi`);
  }
});

runCheck('T7: Zero Vietnamese diacritics in modified/created PLAN-04 TypeScript files', () => {
  for (const rel of [
    'src/config/homepageSections.ts',
    'functions/api/homepage-sections.ts',
    'src/components/MyReceivedCodesModal.tsx',
    'src/i18n/storefrontMultilangText.ts',
    'scripts/tests/test_plan04_storefront_dedup_order_history.ts',
  ]) {
    assert.equal(VI_DIACRITIC_RE.test(readRepo(rel)), false, `Unexpected Vietnamese diacritic in ${rel}`);
  }
});

console.log(`Suite #126 summary: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
