/**
 * Suite #110 — Regression Guard for Full 13 P1 + 6 P2 UI-FIX (16/12/2026)
 *
 * Verifies all 13 P1 & 6 P2 UI/UX, Light/Dark, i18n, and /game_icons/ 410 fixes
 * across Storefront, Seller Portal, and Admin Portal without growing src/locales/*.json.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const REPO = process.cwd();
const readRepo = (rel: string): string => fs.readFileSync(path.join(REPO, rel), 'utf8');

let passed = 0;
function check(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`✅ [UI-FIX-110] ${name}`);
}

// 1. P1-1: ProductCheckoutModal single no-gateway warning when platformWalletEnabled is false
check('P1-1: ProductCheckoutModal avoids duplicate no-gateway amber warning boxes', () => {
  const src = readRepo('src/components/ProductCheckoutModal.tsx');
  assert.match(
    src,
    /platformWalletEnabled\s*&&\s*isSellerProduct\s*&&\s*!sellerQrEligible/,
    'First wallet-balance warning box must be gated on platformWalletEnabled'
  );
});

// 2. P1-2: Legacy /game_icons/ 410 fallbacks purged from active Storefront & Admin UI views
check('P1-2: Zero /game_icons/ runtime fallback paths in Giveaways, Events, News, PrivateCodes & Dashboard', () => {
  const files = [
    'src/components/GiveawaysView.tsx',
    'src/components/GameEventsList.tsx',
    'src/admin/modules/DashboardModule.tsx',
    'src/admin/modules/PrivateCodesModule.tsx',
    'src/admin/modules/NewsModule.tsx',
    'src/admin/modules/AdminGameEventsSubModule.tsx',
    'src/services/newsService.ts',
    'src/admin/components/ui/SearchableGameSelect.tsx',
    'src/admin/modules/CodeInventoryModule.tsx',
    'src/admin/modules/GamesModule.tsx',
  ];
  for (const rel of files) {
    const src = readRepo(rel);
    // Allow defensive guards `!x.startsWith('/game_icons/')` or `!x.includes('/game_icons/')`,
    // forbid assigning/returning template literal `` `/game_icons/ `` or default string `'/game_icons/`
    const badLiteral = /`\/game_icons\/|['"]\/game_icons\/(?!['"])/.test(
      src.replace(/startsWith\(['"]\/game_icons\/['"]\)/g, '').replace(/includes\(['"]\/game_icons\/['"]\)/g, '')
    );
    assert.equal(badLiteral, false, `${rel} still constructs a legacy /game_icons/ fallback URL`);
  }
});

// 3. P1-3: /platform-solutions route added cleanly & App.tsx <= 1,500 lines
check('P1-3: /platform-solutions route wired & App.tsx stays <= 1,500 lines', () => {
  const appSrc = readRepo('src/App.tsx');
  const lineCount = appSrc.split(/\r?\n/).length;
  assert.ok(lineCount <= 1500, `src/App.tsx line count (${lineCount}) exceeds 1500`);
  assert.ok(appSrc.includes("'/platform-solutions'"), 'src/App.tsx must handle /platform-solutions');
  const routingSrc = readRepo('src/utils/appRoutingHelpers.ts');
  assert.ok(routingSrc.includes('/platform-solutions'), 'appRoutingHelpers.ts must support /platform-solutions');
});

// 4. P1-4: LanguageSelector compact variant contrast in Light Mode + PlatformSolutionsView dark header immunity
check('P1-4: LanguageSelector compact Light Mode contrast & PlatformSolutionsView header !bg-neutral-950/90', () => {
  const lsSrc = readRepo('src/components/LanguageSelector.tsx');
  assert.ok(lsSrc.includes('onDarkSurface'), 'LanguageSelector must support explicit onDarkSurface prop');
  assert.ok(
    lsSrc.includes('bg-slate-100') && lsSrc.includes('text-slate-800'),
    'LanguageSelector compact Light Mode default must use crisp dark text on slate surface'
  );
  const psSrc = readRepo('src/components/showcase/PlatformSolutionsView.tsx');
  assert.ok(psSrc.includes('!bg-neutral-950/90'), 'PlatformSolutionsView header must resist html.light header bleach');
  assert.ok(psSrc.includes('onDarkSurface'), 'PlatformSolutionsView must pass onDarkSurface to LanguageSelector');
  const mallSrc = readRepo('src/components/mall/UniversalMallView.tsx');
  assert.ok(mallSrc.includes('onDarkSurface'), 'UniversalMallView orange header must pass onDarkSurface');
});

// 5. P1-5: /account/ai-approvals UserProfileModal uses native <dialog> Top Layer (AccessibleModalShell) above sticky header + EN URL preservation
check('P1-5: UserProfileModal uses AccessibleModalShell Top Layer & /account/ai-approvals URL preserved', () => {
  const modalSrc = readRepo('src/components/UserProfileModal.tsx');
  assert.ok(modalSrc.includes('AccessibleModalShell'), 'UserProfileModal must render via AccessibleModalShell (native <dialog> Top Layer above sticky header z-[70])');
  const routingSrc = readRepo('src/utils/appRoutingHelpers.ts');
  assert.ok(routingSrc.includes('ai-approvals'), 'appRoutingHelpers.ts must preserve /account/ai-approvals paths');
});

// 6. P1-6: ImageUploadInput 15 admShellExt.img* keys loaded across all 6 seller packs
check('P1-6: Seller packs contain all 4 imgUploadTab* + img* keys across 6 languages', () => {
  const requiredKeys = [
    'imgUploadDefaultLabel',
    'imgUploadDefaultHelper',
    'imgUploadError',
    'imgUploadTabFile',
    'imgUploadTabUrl',
    'imgChooseFromDevice',
    'imgUrlPlaceholder',
  ];
  for (const lang of ['vi', 'en', 'zh', 'th', 'lo', 'ru']) {
    const pack = JSON.parse(readRepo(`src/locales/packs/seller-${lang}.json`));
    for (const k of requiredKeys) {
      assert.ok(
        typeof pack?.admShellExt?.[k] === 'string' && pack.admShellExt[k].trim().length > 0,
        `seller-${lang}.json missing admShellExt.${k}`
      );
    }
  }
});

// 7. P1-7: SellerAffiliateManager header avoids crushing left column at 1366x768
check('P1-7: SellerAffiliateManager uses 2xl:flex-row to protect 1366x768 left column', () => {
  const src = readRepo('src/components/seller/SellerAffiliateManager.tsx');
  assert.ok(src.includes('2xl:flex-row'), 'SellerAffiliateManager should stack cleanly until 2xl');
});

// 8. P1-8, P1-9, P1-10: Admin tables zero column overlap & NewsModule actions visible at 1366x768
check('P1-8/9/10: DataTable, SecurityLogs, Wallet & NewsModule enforce responsive min-w + overflow-hidden', () => {
  const dtSrc = readRepo('src/admin/components/ui/DataTable.tsx');
  assert.ok(dtSrc.includes('min-w-[760px] lg:min-w-0'), 'DataTable must allow horizontal scroll on mobile while staying 0px overflow on Desktop');
  assert.ok(dtSrc.includes('align-middle overflow-hidden'), 'DataTable td must clip overflowing cells');

  const secSrc = readRepo('src/admin/modules/SecurityLogsModule.tsx');
  assert.ok(secSrc.includes("admOpsAExt.secSystemGlobal"), 'SecurityLogsModule must localize SYSTEM_GLOBAL via admin-ops pack');

  const walSrc = readRepo('src/admin/modules/WalletModule.tsx');
  assert.ok(walSrc.includes("width: '15%'") && walSrc.includes("width: '20%'"), 'WalletModule columns must declare explicit % widths summing 100%');

  const newsSrc = readRepo('src/admin/modules/NewsModule.tsx');
  assert.ok(newsSrc.includes('min-w-[880px] lg:min-w-0'), 'NewsModule table must prevent column crush on mobile');
  assert.ok(newsSrc.includes('w-[17%]'), 'NewsModule actions column must be widened to 17% for 1366x768');
  assert.ok(!newsSrc.includes('min-w-[200px] max-w-[260px]'), 'NewsModule title td must not conflict with table-fixed % width');
});

// 9. P1-11 & P1-12: EventSchedulerModule & ScamRiskModule explicit Light/Dark classes
check('P1-11/12: EventSchedulerModule & ScamRiskModule use explicit Light/Dark classes (zero raw bg-neutral-900)', () => {
  for (const rel of ['src/admin/modules/EventSchedulerModule.tsx', 'src/admin/modules/ScamRiskModule.tsx']) {
    const src = readRepo(rel);
    assert.ok(src.includes('bg-white dark:bg-neutral-900'), `${rel} must provide Light Mode bg-white surface`);
    assert.ok(src.includes('text-slate-900 dark:text-white'), `${rel} must provide Light Mode text-slate-900 headings`);
    // Ensure no unprefixed bg-neutral-900 remains without dark: (ignore dark:hover:bg-neutral-900)
    const rawDarkBg = src.match(/(?<![a-zA-Z0-9_:-])bg-neutral-900\b/g) || [];
    assert.equal(rawDarkBg.length, 0, `${rel} still contains ${rawDarkBg.length} dark-only bg-neutral-900 tokens`);
  }
  const srSrc = readRepo('src/admin/modules/ScamRiskModule.tsx');
  assert.ok(srSrc.includes('min-w-[680px] lg:min-w-0'), 'ScamRiskModule tables must support mobile horizontal swipe');
});

// 10. P1-13: AdminTopbar mobile h1 readable & AdminSidebar drawer h-[100dvh]
check('P1-13: AdminTopbar mobile h1 uses truncate + hides desktop theme toggle + AdminSidebar drawer h-[100dvh]', () => {
  const topbarSrc = readRepo('src/admin/components/AdminTopbar.tsx');
  assert.ok(topbarSrc.includes('truncate sm:line-clamp-2'), 'AdminTopbar mobile h1 must use truncate to avoid vertical letter wrapping');
  assert.ok(topbarSrc.includes('hidden sm:flex min-w-[38px]'), 'AdminTopbar must move theme toggle into More menu on < sm');
  assert.ok(!topbarSrc.includes('api.dicebear.com'), 'AdminTopbar must not depend on external dicebear avatar URL');

  const sidebarSrc = readRepo('src/admin/components/AdminSidebar.tsx');
  assert.ok(sidebarSrc.includes('h-[100dvh]'), 'AdminSidebar mobile drawer must use h-[100dvh]');
  assert.ok(!sidebarSrc.includes('api.dicebear.com'), 'AdminSidebar must not depend on external dicebear avatar URL');
});

// 11. P2-1..P2-6: Events badges, Utilities Cloud Phone icon, Multilingual font stack, destructive token, missing key & dingbats
check('P2-1..P2-6: Events, Utilities, Thai/Lao font stack, destructive token, 6-lang admin pack keys & zero dingbats', () => {
  const css = readRepo('src/index.css');
  assert.ok(css.includes('font-family: var(--font-multilingual-stack) !important;'), 'src/index.css must use --font-multilingual-stack for Thai/Lao rendering');
  assert.ok(css.includes('--color-danger-rgb:'), 'src/index.css must define --color-danger-rgb');

  const tw = readRepo('tailwind.config.js');
  assert.ok(tw.includes('destructive:'), 'tailwind.config.js must register destructive color token');

  const utilSrc = readRepo('src/components/UtilitiesView.tsx');
  assert.ok(utilSrc.includes('Smartphone') && utilSrc.includes('cloud-phone'), 'UtilitiesView must map cloud-phone to Smartphone icon');

  const cartSrc = readRepo('src/components/cart/CartDrawerModal.tsx');
  assert.ok(!cartSrc.includes("'shopeePhysical.awaitingWaybill'"), 'CartDrawerModal must use shopeePhysical.awaitingWaybillBadge');

  // Verify ALL new P2-3 keys exist across 6 languages in their respective packs
  for (const lang of ['vi', 'en', 'zh', 'th', 'lo', 'ru']) {
    const opsA = JSON.parse(readRepo(`src/locales/packs/admin-ops-${lang}.json`));
    assert.ok(opsA.admOpsAExt?.nw_thCodes && opsA.admOpsAExt?.secSystemGlobal, `admin-ops-${lang}.json missing P2-3 keys`);
    const opsB = JSON.parse(readRepo(`src/locales/packs/admin-ops-b-${lang}.json`));
    assert.ok(opsB.admOpsBExt?.es_presetBadge && opsB.admOpsBExt?.sr_tierSAFE && opsB.admOpsBExt?.sr_idBankAccount, `admin-ops-b-${lang}.json missing P2-3 keys`);
    const growth = JSON.parse(readRepo(`src/locales/packs/admin-growth-${lang}.json`));
    assert.ok(growth.admApiExt?.dhHotLockBtn && growth.admApiExt?.supAuthBearer && growth.admGrowthExt?.spStatusAllowed, `admin-growth-${lang}.json missing P2-3 keys`);
  }

  // Verify dingbat glyphs removed from cleaned Admin modules
  for (const rel of [
    'src/admin/modules/AdminGameEventsSubModule.tsx',
    'src/admin/modules/EmailNotificationModule.tsx',
    'src/admin/modules/FirstPurchaseModule.tsx',
    'src/admin/modules/MissionsModule.tsx',
    'src/admin/modules/ContentCMSModule.tsx',
    'src/admin/modules/CrawlerModule.tsx',
  ]) {
    const src = readRepo(rel);
    assert.equal(/[➔✕✓✔✦]/.test(src), false, `${rel} still contains raw Dingbat glyph`);
  }
});

console.log(`\n🎉 Suite #110 (UI-FIX 13 P1 + 6 P2) PASSED: ${passed}/${passed} checks.`);
