import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSupportCenterBundle } from '../../src/data/supportCenterData';
import { st } from '../../src/i18n/storefrontMultilangText';
import { AI_BUYER_MCP_TOOLS, AI_SELLER_MCP_TOOLS } from '../../src/guide/guideCatalog';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

let passed = 0;
async function runTest(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

const VARS = {
  brandName: 'Pine Universal Mall',
  coreUnitName: 'Core',
  hotline: '0386.767.888',
  supportEmail: 'support@example.com',
  zaloUrl: '',
  telegramUrl: '',
  siteUrl: 'https://universal-mall-shop.pages.dev',
};

async function main() {
  console.log('\n=== Suite #135: Full UX Polish, 6-Lang Support/Account i18n & Routing Wave 2 ===\n');

  await runTest('T1: Support Center resolves authentic Vietnamese & all 6 languages via storefront-*.json packs', () => {
    const viBundle = buildSupportCenterBundle('vi', VARS);
    const enBundle = buildSupportCenterBundle('en', VARS);
    const ruBundle = buildSupportCenterBundle('ru', VARS);
    const zhBundle = buildSupportCenterBundle('zh', VARS);
    const thBundle = buildSupportCenterBundle('th', VARS);
    const loBundle = buildSupportCenterBundle('lo', VARS);

    assert.equal(viBundle.categories.length, 5);
    assert.equal(viBundle.quickSteps.length, 3);
    assert.notEqual(viBundle.categories[0].title, enBundle.categories[0].title, 'vi category title must differ from en');
    assert.notEqual(viBundle.quickSteps[0].title, enBundle.quickSteps[0].title, 'vi quickStep title must differ from en');
    assert.ok(/[\u00C0-\u1EF9]/.test(viBundle.categories[0].title), 'vi Support Center title must contain Vietnamese diacritics');
    assert.ok(/[\u00C0-\u1EF9]/.test(viBundle.categories[0].items[0].question), 'vi Support FAQ question must be Vietnamese');
    assert.ok(/[\u0400-\u04FF]/.test(ruBundle.categories[0].title), 'ru Support Center title must be Russian');
    assert.ok(/[\u4E00-\u9FFF]/.test(zhBundle.categories[0].title), 'zh Support Center title must be Chinese');
    assert.ok(/[\u0E00-\u0E7F]/.test(thBundle.categories[0].title), 'th Support Center title must be Thai');
    assert.ok(/[\u0E80-\u0EFF]/.test(loBundle.categories[0].title), 'lo Support Center title must be Lao');
  });

  await runTest('T2: storefrontMultilangText st("vi", ...) returns authentic Vietnamese from storefront-vi.json', () => {
    const memberTitle = st('vi', 'accountMemberTitle', { brand: 'Pine Universal Mall' });
    const loginBtn = st('vi', 'accountLoginRegisterBtn');
    const securityTitle = st('vi', 'accountSecurityTitle');
    const bankLabel = st('vi', 'walletBankLabel');
    assert.ok(/[\u00C0-\u1EF9]/.test(memberTitle) && memberTitle.includes('Pine Universal Mall'), `Expected VI member title, got: ${memberTitle}`);
    assert.ok(/[\u00C0-\u1EF9]/.test(loginBtn), `Expected VI login button, got: ${loginBtn}`);
    assert.ok(/[\u00C0-\u1EF9]/.test(securityTitle), `Expected VI security title, got: ${securityTitle}`);
    assert.ok(/[\u00C0-\u1EF9]/.test(bankLabel), `Expected VI bank label, got: ${bankLabel}`);
  });

  await runTest('T3: /cua-hang routes to store subView, PlatformSolutionsView supports embedded mode (no double navbar)', () => {
    const appSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/App.tsx'), 'utf8');
    assert.ok(appSrc.includes("path === '/cua-hang'") && appSrc.includes("path.startsWith('/cua-hang/')"), 'App.tsx must map /cua-hang to store');

    const solutionsSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/showcase/PlatformSolutionsView.tsx'), 'utf8');
    assert.ok(solutionsSrc.includes('embedded?: boolean') && solutionsSrc.includes('{!embedded && ('), 'PlatformSolutionsView must suppress nested header when embedded');

    const mallSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/mall/UniversalMallView.tsx'), 'utf8');
    assert.ok(mallSrc.includes('<PlatformSolutionsView\n                embedded') || mallSrc.includes('<PlatformSolutionsView\r\n                embedded'), 'UniversalMallView must pass embedded to PlatformSolutionsView');
    assert.ok(!mallSrc.includes("st(language, 'accountTrackedGamesTitle')"), 'Legacy Tracked Games card must be removed from /account');
    assert.ok(mallSrc.includes('testId="store-catalog-hero"'), 'Store subView must render dedicated catalog hero');
    assert.ok(mallSrc.includes('data-testid="mall-hero-trust-panel"'), 'Main Hero must include balanced desktop trust panel');
    assert.ok(mallSrc.includes('data-testid="hero-ai-connect-banner"'), 'Hero AI quick-connect banner must remain preserved');
  });

  await runTest('T4: ProductDetailModal hides global mobile bottom nav in page mode with cleanup and sits at bottom-0', () => {
    const pdmSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/ProductDetailModal.tsx'), 'utf8');
    const cssSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/index.css'), 'utf8');
    assert.ok(pdmSrc.includes("document.body.dataset.hideMobileBottomNav = 'true'"), 'ProductDetailModal must set hideMobileBottomNav in page mode');
    assert.ok(pdmSrc.includes('delete document.body.dataset.hideMobileBottomNav'), 'ProductDetailModal must clean up hideMobileBottomNav on unmount');
    assert.ok(pdmSrc.includes('fixed bottom-0 inset-x-0 z-[38] lg:hidden'), 'Mobile sticky CTA bar must dock cleanly at bottom-0 with z-[38]');
    assert.ok(cssSrc.includes('body[data-hide-mobile-bottom-nav="true"] .mall-mobile-bottom-nav'), 'index.css must hide mobile bottom nav when flag is active');
  });

  await runTest('T5: PublicStoreView collapses unconfigured policy pillars visually while never auto-filling text', () => {
    const pubSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/seller/PublicStoreView.tsx'), 'utf8');
    assert.ok(pubSrc.includes('configuredCount >= 3'), 'PublicStoreView must dynamically size grid columns based on configured policy count');
    assert.ok(pubSrc.includes('data-testid="store-policy-warranty-content"'), 'Warranty policy testid preserved');
    assert.ok(pubSrc.includes('data-testid="store-policy-refund-content"'), 'Refund policy testid preserved');
    assert.ok(pubSrc.includes('data-testid="store-policy-guarantee-content"'), 'Guarantee policy testid preserved');
  });

  await runTest('T6: AiQuickExecuteHub dynamic 22/22 MCP tool counts, Light Mode hero, Guide 2-line sidebar, Seller 3-steps, Admin notice', () => {
    const aiHubSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/guide/AiQuickExecuteHub.tsx'), 'utf8');
    assert.equal(AI_BUYER_MCP_TOOLS.length, 22);
    assert.equal(AI_SELLER_MCP_TOOLS.length, 22);
    assert.ok(!aiHubSrc.includes('Buyer MCP (16 tools)') && !aiHubSrc.includes('Seller MCP (18 tools)'), 'AiQuickExecuteHub must not hardcode stale 16/18 tool counts');
    assert.ok(aiHubSrc.includes('AI_BUYER_MCP_TOOLS.length') && aiHubSrc.includes('AI_SELLER_MCP_TOOLS.length'), 'AiQuickExecuteHub must compute tool counts dynamically');
    assert.ok(aiHubSrc.includes('from-indigo-50 via-white to-violet-50'), 'AiQuickExecuteHub must provide Light Mode hero surface');

    const guideSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/guide/GuidePortalApp.tsx'), 'utf8');
    assert.ok(guideSrc.includes('line-clamp-2 leading-snug flex-1 min-w-0 break-words'), 'Guide sidebar articles must allow 2-line wrapping');

    const sellerSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/seller/SellerOnboardingLanding.tsx'), 'utf8');
    assert.ok(sellerSrc.includes('data-testid="seller-landing-3steps"'), 'Seller landing must render 3-step onboarding strip');

    const adminLoginSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/components/AdminLoginGuard.tsx'), 'utf8');
    assert.ok(adminLoginSrc.includes('data-testid="admin-login-security-notice"'), 'Admin login security notice must use distinct callout styling');

    const authCss = fs.readFileSync(path.join(REPO_ROOT, 'src/components/auth/cinematicAuth.css'), 'utf8');
    assert.ok(authCss.includes('object-position: 50% 42%'), 'Mobile ECHOID background orb must be centered');

    const utilSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/UtilitiesView.tsx'), 'utf8');
    assert.ok(utilSrc.includes('SubAppHeroHeader') && utilSrc.includes('utilitiesCat.'), 'UtilitiesView must use unified SubAppHeroHeader & localized category labels');
  });

  console.log(`\nALL ${passed}/6 SUITE #135 TESTS PASSED!\n`);
}

main().catch((err) => {
  console.error('Suite #135 failed:', err);
  process.exit(1);
});
