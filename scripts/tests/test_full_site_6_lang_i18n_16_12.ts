import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALL_LOCALE_DOMAIN_PACKS,
  resolveRequiredDomainPacks,
  translateForLanguage,
} from '../../src/context/LanguageContext';
import { ALL_SELLER_TABS } from '../../src/components/seller/sellerPortalTheme';
import { getSellerPortalHref, getStorefrontLangPrefix } from '../../src/i18n/storefrontMultilangText';
import {
  buildKillSwitch503Response,
  isKillSwitchExemptRequest,
} from '../../functions/services/d1_billing_guard_service';
import {
  enforceEdgeRateLimit,
  resetEdgeRateLimitStoreForTests,
} from '../../functions/services/edge_rate_limit_service';
import {
  buildKillSwitch503LocalizedCopy,
  buildRateLimit429LocalizedCopy,
  extractRequestLang,
  getAdminPortalSsrTitle,
  getBcp47ForLang,
  getSellerPortalSsrMeta,
  getStorefrontSsrMeta,
  resolveLegacySellerPortalRedirect,
} from '../../functions/services/ssr_i18n_service';

const ROOT = process.cwd();
const LANGS = ['en', 'zh', 'th', 'vi', 'lo', 'ru'] as const;
const PACKS = ['storefront', 'seller', 'guide', 'admin-core', 'admin-growth', 'admin-ops', 'admin-ops-b'] as const;

let passed = 0;
async function check(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`  PASS [${passed}] ${name}`);
}

async function main() {
  console.log('=== Suite #104: Full-Site 6-Language Localization (Waves 1-4A + PLAN-10 Guide, 16/12) ===');

  await check('i18n-baseline.json is ratcheted to 0 violations & 0 debt files across entire repo', () => {
    const baseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/i18n-baseline.json'), 'utf8'));
    assert.equal(baseline.maxTotalViolations, 0, 'maxTotalViolations must be 0');
    assert.equal(baseline.filesWithDebtCount, 0, 'filesWithDebtCount must be 0');
    assert.equal(Object.keys(baseline.byFile || {}).length, 0, 'byFile debt map must be empty');
  });

  await check('All 7 lazy domain packs x 6 languages exist, are UTF-8 no-BOM, and stay < 300 KiB each', () => {
    assert.deepEqual([...ALL_LOCALE_DOMAIN_PACKS], [...PACKS]);
    const packsDir = path.join(ROOT, 'src/locales/packs');
    let totalKeysAcrossPacks = 0;
    for (const pack of PACKS) {
      const refJson = JSON.parse(fs.readFileSync(path.join(packsDir, `${pack}-vi.json`), 'utf8'));
      const countLeaves = (obj: any): number =>
        Object.values(obj).reduce<number>(
          (acc, v) => acc + (v && typeof v === 'object' && !Array.isArray(v) ? countLeaves(v) : 1),
          0
        );
      const refCount = countLeaves(refJson);
      totalKeysAcrossPacks += refCount;
      for (const lang of LANGS) {
        const p = path.join(packsDir, `${pack}-${lang}.json`);
        assert.ok(fs.existsSync(p), `Missing domain pack ${pack}-${lang}.json`);
        const rawBuf = fs.readFileSync(p);
        assert.ok(!(rawBuf[0] === 0xef && rawBuf[1] === 0xbb && rawBuf[2] === 0xbf), `${pack}-${lang}.json must have no UTF-8 BOM`);
        assert.ok(rawBuf.byteLength < 300 * 1024, `${pack}-${lang}.json (${rawBuf.byteLength} B) must stay < 300 KiB`);
        const parsed = JSON.parse(rawBuf.toString('utf8'));
        assert.equal(countLeaves(parsed), refCount, `${pack}-${lang}.json leaf parity mismatch`);
      }
    }
    assert.ok(totalKeysAcrossPacks >= 9100, `Expected >= 9,100 domain-pack keys, got ${totalKeysAcrossPacks}`);
  });

  await check('resolveRequiredDomainPacks routes Storefront, Seller, Guide, and Admin packs cleanly', () => {
    assert.deepEqual(resolveRequiredDomainPacks('/', 'universal-mall-shop.pages.dev'), ['storefront']);
    assert.deepEqual(resolveRequiredDomainPacks('/th/gian-hang/pine-game-store', 'universal-mall-shop.pages.dev'), [
      'storefront',
    ]);
    assert.deepEqual(resolveRequiredDomainPacks('/zh/seller', 'universal-mall-shop.pages.dev'), [
      'storefront',
      'seller',
    ]);
    assert.deepEqual(resolveRequiredDomainPacks('/', 'guide-universal-mall.pages.dev'), [
      'storefront',
      'guide',
    ]);
    assert.deepEqual(resolveRequiredDomainPacks('/vi/huong-dan', 'universal-mall-shop.pages.dev'), [
      'storefront',
      'guide',
    ]);
    assert.deepEqual(resolveRequiredDomainPacks('/ai', 'universal-mall-shop.pages.dev'), [
      'storefront',
      'guide',
    ]);
    assert.deepEqual(resolveRequiredDomainPacks('/ru/admin', 'universal-mall-shop.pages.dev'), [
      'storefront',
      'admin-core',
      'admin-growth',
      'admin-ops',
      'admin-ops-b',
    ]);
    assert.deepEqual(resolveRequiredDomainPacks('/', 'admin-universal-mall.pages.dev'), [
      'storefront',
      'admin-core',
      'admin-growth',
      'admin-ops',
      'admin-ops-b',
    ]);
  });

  await check('translateForLanguage resolves keys across ALL 7 domain packs in all 6 languages with native scripts', () => {
    const sampleKeys = [
      'storefrontThemes.lunar_tet',
      'sfViewsExt.common_close',
      'sfModulesExt.sc_errMissingRequired',
      'sfModulesExt.guidePortalLink',
      'sfCoreExt.articleIllustrationAlt',
      'sellerCenterExt.defaultWarrantyPolicy',
      'sellerPortal.topbar.guideLink',
      'sellerDealExt.errLoadConfigTitle',
      'sellerPanelsExt.sessionExpiredError',
      'guidePortal.ui.heroTitle',
      'guidePortal.aiHub.title',
      'admShellExt.adminConsoleSuffix',
      'admCommExt.commonSuccess',
      'admApiExt.dhErrLoadSettings',
      'admGrowthExt.vlaServerError',
      'admOpsAExt.common_actionError',
      'admOpsBExt.fc_justNow',
    ];
    for (const key of sampleKeys) {
      const vals: Record<string, string> = {};
      for (const lang of LANGS) {
        const out = translateForLanguage(lang, key);
        assert.ok(out && out !== key && out !== key.split('.').pop(), `Unresolved ${key} in ${lang}: ${out}`);
        vals[lang] = out;
      }
      // Verify CJK, Thai, Lao, Cyrillic native scripts appear on zh/th/lo/ru
      assert.ok(/[\u4e00-\u9fff]/.test(vals.zh), `Expected Chinese script for ${key}.zh, got "${vals.zh}"`);
      assert.ok(/[\u0e00-\u0e7f]/.test(vals.th), `Expected Thai script for ${key}.th, got "${vals.th}"`);
      assert.ok(/[\u0e80-\u0eff]/.test(vals.lo), `Expected Lao script for ${key}.lo, got "${vals.lo}"`);
      assert.ok(/[\u0400-\u04ff]/.test(vals.ru), `Expected Cyrillic script for ${key}.ru, got "${vals.ru}"`);
    }
  });

  await check('6-language URL helpers & legacy 301 seller redirects preserve language prefix', () => {
    assert.equal(getSellerPortalHref('en'), '/seller');
    for (const lang of ['zh', 'th', 'vi', 'lo', 'ru'] as const) {
      assert.equal(getStorefrontLangPrefix(lang), `/${lang}`);
      assert.equal(getSellerPortalHref(lang), `/${lang}/seller`);
      const redir = resolveLegacySellerPortalRedirect(`/${lang}/ban-hang/orders`, 'https://example.test', '?p=1');
      assert.ok(redir, `Expected redirect for /${lang}/ban-hang/orders`);
      assert.equal(redir.status, 301);
      assert.equal(redir.headers.get('location'), `https://example.test/${lang}/seller/orders?p=1`);
    }
  });

  await check('Edge SSR metadata, 503 Kill Switch, and 429 Rate Limit localize cleanly for all 6 languages', async () => {
    const fakeState: any = {
      active: true,
      mode: 'FORCE_ON',
      reason: 'TEST',
      billing_period_start: '2026-12-01',
      checked_at: '2026-12-16T00:00:00Z',
    };
    for (const lang of LANGS) {
      assert.equal(extractRequestLang(`/${lang}/admin`), lang);
      assert.ok(getBcp47ForLang(lang).includes('-'));
      assert.ok(getAdminPortalSsrTitle(lang, 'Pine Admin').includes('Pine Admin'));
      assert.ok(getSellerPortalSsrMeta(lang, 'Pine Seller', 'Pine Mall').title.includes('Pine Seller'));
      assert.ok(getStorefrontSsrMeta(lang, 'Pine Game Store', 'Pine Mall').title.includes('Pine Game Store'));

      // Kill Switch must exempt /{lang}/admin for ALL 6 languages
      const adminPath = lang === 'en' ? '/admin' : `/${lang}/admin`;
      assert.equal(
        isKillSwitchExemptRequest(new URL(`https://universal-mall-shop.pages.dev${adminPath}`), 'GET'),
        true,
        `Kill switch must exempt ${adminPath}`
      );

      // 503 HTML localized per language
      const pagePath = lang === 'en' ? '/store' : `/${lang}/store`;
      const res503 = buildKillSwitch503Response(new Request(`https://universal-mall-shop.pages.dev${pagePath}`), fakeState);
      assert.equal(res503.status, 503);
      const html503 = await res503.text();
      assert.ok(html503.includes(`<html lang="${lang}">`), `503 HTML missing lang="${lang}"`);
      const copy503 = buildKillSwitch503LocalizedCopy(lang);
      assert.ok(html503.includes(copy503.heading), `503 HTML missing heading for ${lang}`);

      // 429 localized via Accept-Language
      const copy429 = buildRateLimit429LocalizedCopy(lang);
      assert.ok(copy429.message.length > 5 && copy429.messageEn.length > 5);
    }

    resetEdgeRateLimitStoreForTests();
    let hit429: Response | null = null;
    for (let i = 0; i < 15; i++) {
      const r = await enforceEdgeRateLimit(
        new Request('https://universal-mall-shop.pages.dev/api/auth/register', {
          method: 'POST',
          headers: { 'CF-Connecting-IP': '198.51.100.42', 'Accept-Language': 'th-TH,th;q=0.9' },
        }),
        '/api/auth/register',
        'POST'
      );
      if (r) {
        hit429 = r;
        break;
      }
    }
    assert.ok(hit429 && hit429.status === 429, 'Expected 429 response on burst');
    const json429: any = await hit429.json();
    assert.equal(json429.lang, 'th');
    assert.ok(/[\u0e00-\u0e7f]/.test(json429.message), `Expected Thai 429 message, got "${json429.message}"`);
    assert.ok(json429.message_en.includes('Too many requests'));
    resetEdgeRateLimitStoreForTests();
  });

  await check('Hard architectural budgets remain intact (17 Seller tabs, App <= 1500, _worker <= 3600)', () => {
    assert.equal(ALL_SELLER_TABS.length, 17, 'ALL_SELLER_TABS.length must stay 17');
    const appLines = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8').split(/\r?\n/).length;
    const workerLines = fs.readFileSync(path.join(ROOT, 'functions/_worker.ts'), 'utf8').split(/\r?\n/).length;
    assert.ok(appLines <= 1500, `src/App.tsx (${appLines}) exceeded 1500-line ceiling`);
    assert.ok(workerLines <= 3600, `functions/_worker.ts (${workerLines}) exceeded 3600-line ceiling`);
  });

  console.log(`\n🎉 Suite #104 PASSED (${passed}/${passed} checks)!`);
}

main().catch((err) => {
  console.error('❌ Suite #104 FAILED:', err);
  process.exit(1);
});
