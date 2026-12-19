/**
 * Suite #78 — Digital-First Storefront Subsections, EN Default, VI at #4 & Edge Geo-IP Routing
 *
 * Plan §7 Track 3 verification across all 5 test blocks:
 *  1. Language config (`DEFAULT_LANGUAGE = 'en'`, `vi` at index 3, Admin/Seller/Telegram Bot EN->VI order)
 *  2. Real Edge Worker (`worker.fetch`) Geo-IP redirects BEFORE `cfCache.match` (`Vary`, `private, no-store`, 0 `cfCache.put` on 302)
 *  3. Cookie override (`pine_lang_pref`), exclusions (bots, policy verifier, non-HTML, canonical legal slugs, query overrides), `/vi/*` & `/en/*` SSR + `hreflang` + `/sitemap.xml` + `/vi/gian-hang/`
 *  4. Digital-first 8 shortcuts + 6 categories + formal `shortcut_digital_deals` + zero `=== 7` hack + `!platformWalletEnabled` digital Hero + 5 digital seller industries first
 *  5. 6-locale parity, zero VI diacritic leaks in new non-VI keys, and `index.html` EN boot contract
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import worker from '../../functions/_worker';
import {
  COUNTRY_TO_LANG_MAP,
  LANG_PREF_COOKIE_NAME,
  mapCountryToLanguage,
  readLangPrefCookie,
  resolveEdgeGeoLanguageRedirect,
  shouldSkipGeoRedirect,
} from '../../functions/services/geo_language_service';
import { isTelegramMiniAppStorePathname } from '../../functions/services/html_security_headers';
import {
  ACTIVE_LANGUAGES,
  DEFAULT_LANGUAGE,
  NON_DEFAULT_ACTIVE_CODES,
} from '../../src/i18n/config';
import {
  detectExplicitLanguageFromUrl,
  detectInitialLanguage,
  resolveSyncedUrlForLanguage,
  tStatic,
} from '../../src/context/LanguageContext';
import {
  getSellerPortalHref,
  getStorefrontLangPrefix,
  normalizeStorefrontLang,
} from '../../src/i18n/storefrontMultilangText';
import { resolveExtraLangPortalPathname } from '../../src/components/seller/sellerPortalTheme';
import { SEO_HREFLANG_CODES, buildLanguageSeoUrls } from '../../src/components/seo/LanguageSeoHead';
import { resolveDefaultFulfillmentModeForIndustry } from '../../src/components/seller/SellerProductEditorModal';
import {
  HOMEPAGE_SUBSECTIONS_REGISTRY,
  VALID_HOMEPAGE_SUBSECTION_IDS,
  getDefaultSubsectionsForParent,
} from '../../src/config/homepageSections';
import { SELLER_INDUSTRY_OPTIONS } from '../../src/config/sellerIndustries';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';

const REPO_ROOT = path.resolve(process.cwd());

function readRepo(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    console.log(`  PASS: ${name}`);
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    throw err;
  }
}

async function main() {
  console.log('=== Suite #78: Digital-First Subsections, EN Default, VI at #4 & Edge Geo-IP ===');

  const indexHtml = readRepo('index.html');
  const noopCtx = { waitUntil: () => {}, passThroughOnException: () => {} } as any;

  // ---------------------------------------------------------------------------
  // Block 1: Language Config, VI at #4 (index 3) & Admin/Seller/Bot EN-first Order
  // ---------------------------------------------------------------------------
  await test('B1: DEFAULT_LANGUAGE is en, ACTIVE_LANGUAGES puts vi at index 3, URL helpers & Admin/Seller/Bot follow EN->VI', () => {
    assert.equal(DEFAULT_LANGUAGE, 'en');
    assert.deepEqual(
      ACTIVE_LANGUAGES.map((l) => l.code),
      ['en', 'zh', 'th', 'vi', 'lo', 'ru']
    );
    assert.equal(ACTIVE_LANGUAGES[3].code, 'vi');
    assert.deepEqual([...NON_DEFAULT_ACTIVE_CODES], ['zh', 'th', 'vi', 'lo', 'ru']);

    // Unprefixed paths resolve passively to 'en' even when savedLang/browserLang prefer 'vi'
    assert.equal(
      detectInitialLanguage({ pathname: '/', search: '', savedLang: 'vi', browserLang: 'vi-VN' }),
      'en'
    );
    assert.equal(
      detectInitialLanguage({ pathname: '/store', search: '', savedLang: 'vi', browserLang: 'vi-VN' }),
      'en'
    );
    assert.equal(
      detectInitialLanguage({ pathname: '/vi/', search: '', savedLang: 'en', browserLang: 'en-US' }),
      'vi'
    );
    assert.equal(detectExplicitLanguageFromUrl('/vi/store', ''), 'vi');
    assert.equal(detectExplicitLanguageFromUrl('/en/admin', ''), 'en');
    assert.equal(detectExplicitLanguageFromUrl('/', ''), null);

    // URL sync helper keeps EN unprefixed on storefront (preserving /en/admin) and prefixes VI with /vi
    assert.equal(resolveSyncedUrlForLanguage('https://universal-mall-shop.pages.dev/vi/store?page=2', 'en'), '/store?page=2');
    assert.equal(resolveSyncedUrlForLanguage('https://universal-mall-shop.pages.dev/vi/', 'en'), '/');
    assert.equal(resolveSyncedUrlForLanguage('https://universal-mall-shop.pages.dev/', 'vi'), '/vi/');
    assert.equal(resolveSyncedUrlForLanguage('https://universal-mall-shop.pages.dev/store?sort=hot', 'vi'), '/vi/store?sort=hot');
    assert.equal(resolveSyncedUrlForLanguage('https://admin-universal-mall.pages.dev/en/admin#/dashboard', 'en'), '/en/admin#/dashboard');
    assert.equal(resolveSyncedUrlForLanguage('https://admin-universal-mall.pages.dev/en/admin#/dashboard', 'vi'), '/vi/admin#/dashboard');

    assert.equal(normalizeStorefrontLang(undefined), 'en');
    assert.equal(getStorefrontLangPrefix('en'), '');
    assert.equal(getStorefrontLangPrefix('vi'), '/vi');
    assert.equal(getSellerPortalHref('en'), '/seller');
    assert.equal(getSellerPortalHref('vi'), '/vi/seller');
    assert.equal(getSellerPortalHref('th'), '/th/seller');

    assert.equal(resolveExtraLangPortalPathname('/zh/admin/orders'), null);
    assert.equal(resolveExtraLangPortalPathname('/ru/seller/products'), null);

    // Admin, Seller & Telegram Bot sources expose 6 languages while preserving EN-first default
    const selectorSrc = readRepo('src/components/LanguageSelector.tsx');
    assert.ok(selectorSrc.includes('const displayLanguages = baseLanguages;'), 'LanguageSelector exposes all 6 ACTIVE_LANGUAGES on Admin & Seller too');

    const adminAppSrc = readRepo('src/admin/AdminApp.tsx');
    assert.ok(adminAppSrc.includes('getStorefrontLangPrefix(language)'), 'AdminApp routes client link preserving active language prefix');

    const sellerAppSrc = readRepo('src/components/seller/SellerPortalApp.tsx');
    const sellerTopbarSrc = readRepo('src/components/seller/SellerPortalTopbar.tsx');
    assert.ok(sellerAppSrc.includes('getSellerPortalHref(nextLang)'), 'SellerPortalApp routes all 6 languages cleanly');
    assert.ok(sellerTopbarSrc.includes('<LanguageSelector variant="compact" />'), 'SellerPortalTopbar uses full 6-language LanguageSelector');

    const tgBotSrc = readRepo('src/components/seller/SellerTelegramBotManager.tsx');
    const tgEnIdx = tgBotSrc.indexOf('<option value="en">');
    const tgViIdx = tgBotSrc.indexOf('<option value="vi">');
    assert.ok(
      tgBotSrc.includes("useState<SellerBotLang>('en')") || tgBotSrc.includes("useState<'vi' | 'en'>('en')"),
      'SellerTelegramBotManager defaults defaultLang to en'
    );
    assert.ok(tgEnIdx !== -1 && tgViIdx !== -1 && tgEnIdx < tgViIdx, 'SellerTelegramBotManager places EN option before VI');

    // LegalDocumentShell & UserProfileModal seam parity
    const legalShellSrc = readRepo('src/components/legal/LegalDocumentShell.tsx');
    assert.ok(legalShellSrc.includes('getStorefrontLangPrefix(language)'), 'LegalDocumentShell builds locale-aware href via getStorefrontLangPrefix');
    const userProfileSrc = readRepo('src/components/UserProfileModal.tsx');
    assert.ok(userProfileSrc.includes('getSellerPortalHref(language)'), 'UserProfileModal builds seller portal href via getSellerPortalHref(language)');
    assert.equal(isTelegramMiniAppStorePathname('/vi/gian-hang/my-shop'), true);
    assert.equal(isTelegramMiniAppStorePathname('/en/gian-hang/my-shop'), true);
    assert.equal(isTelegramMiniAppStorePathname('/gian-hang/my-shop'), true);
  });

  // ---------------------------------------------------------------------------
  // Block 2: Real Edge Worker Geo-IP Redirects BEFORE cfCache.match
  // ---------------------------------------------------------------------------
  await test('B2: Real worker.fetch Geo-IP redirects 11 countries before cfCache.match without cache poisoning', async () => {
    const harness = await createProdSchemaD1Harness();
    const originalCaches = (globalThis as any).caches;
    const cacheMap = new Map<string, Response>();
    let cacheMatchCalls = 0;
    const cachePutUrls: string[] = [];

    // Pre-seed poisoned EN root response inside Edge cache to prove Geo-IP executes BEFORE cfCache.match!
    cacheMap.set(
      'https://universal-mall-shop.pages.dev/',
      new Response('<!DOCTYPE html><html lang="en"><body>cached-en-root</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      })
    );

    (globalThis as any).caches = {
      default: {
        async match(req: Request | string) {
          cacheMatchCalls += 1;
          const key = typeof req === 'string' ? req : req.url;
          const hit = cacheMap.get(key);
          return hit ? hit.clone() : undefined;
        },
        async put(req: Request | string, res: Response) {
          const key = typeof req === 'string' ? req : req.url;
          cachePutUrls.push(key);
          cacheMap.set(key, res.clone());
        },
      },
    };

    const env = {
      DB: harness.db,
      ASSETS: {
        fetch: async () =>
          new Response(indexHtml, {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          }),
      },
    } as any;

    try {
      const expectedRedirects: Array<[string, string]> = [
        ['VN', 'vi'],
        ['CN', 'zh'],
        ['TW', 'zh'],
        ['HK', 'zh'],
        ['MO', 'zh'],
        ['TH', 'th'],
        ['LA', 'lo'],
        ['RU', 'ru'],
        ['BY', 'ru'],
        ['KZ', 'ru'],
        ['KG', 'ru'],
      ];

      assert.equal(Object.keys(COUNTRY_TO_LANG_MAP).length, 11);

      for (const [country, lang] of expectedRedirects) {
        assert.equal(mapCountryToLanguage(country), lang);
        const matchBefore = cacheMatchCalls;
        const putBefore = cachePutUrls.length;
        const res = await worker.fetch(
          new Request('https://universal-mall-shop.pages.dev/', {
            headers: {
              Accept: 'text/html,application/xhtml+xml',
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
              'CF-IPCountry': country,
            },
          }),
          env,
          noopCtx
        );
        assert.equal(res.status, 302, `${country} must redirect 302`);
        assert.equal(
          res.headers.get('Location'),
          `https://universal-mall-shop.pages.dev/${lang}/`,
          `${country} Location header mismatch`
        );
        const vary = res.headers.get('Vary') || '';
        assert.ok(vary.includes('CF-IPCountry') && vary.includes('Cookie'), `${country} Vary must include CF-IPCountry & Cookie`);
        assert.equal(res.headers.get('Cache-Control'), 'private, no-store', `${country} 302 must be private, no-store`);
        assert.equal(res.headers.get('X-Geo-Lang-Detected'), lang);
        assert.equal(cacheMatchCalls, matchBefore, `${country} redirect must run BEFORE cfCache.match`);
        assert.equal(cachePutUrls.length, putBefore, `${country} 302 must NEVER be stored in cfCache.put`);
      }

      // Preserve query params & subpaths on geo redirect
      const subRes = await worker.fetch(
        new Request('https://universal-mall-shop.pages.dev/store?cat=software_ai&sort=hot', {
          headers: {
            Accept: 'text/html',
            'User-Agent': 'Mozilla/5.0',
            'CF-IPCountry': 'VN',
          },
        }),
        env,
        noopCtx
      );
      assert.equal(subRes.status, 302);
      assert.equal(
        subRes.headers.get('Location'),
        'https://universal-mall-shop.pages.dev/vi/store?cat=software_ai&sort=hot'
      );

      // Non-redirect countries (US, GB, JP, XX, T1, empty) serve EN 200 directly with Vary: CF-IPCountry, Cookie
      for (const country of ['US', 'GB', 'JP', 'XX', 'T1', '']) {
        assert.equal(mapCountryToLanguage(country || undefined), 'en');
        const headers: Record<string, string> = {
          Accept: 'text/html',
          'User-Agent': 'Mozilla/5.0',
        };
        if (country) headers['CF-IPCountry'] = country;
        const res = await worker.fetch(new Request('https://universal-mall-shop.pages.dev/', { headers }), env, noopCtx);
        assert.equal(res.status, 200, `Country "${country}" must return 200 EN root`);
        const vary = res.headers.get('Vary') || '';
        assert.ok(vary.includes('CF-IPCountry') && vary.includes('Cookie'), `Country "${country}" 200 response must vary on CF-IPCountry, Cookie`);
      }
    } finally {
      (globalThis as any).caches = originalCaches;
      harness.raw.close();
    }
  });

  // ---------------------------------------------------------------------------
  // Block 3: Cookie Override, Exclusions, /vi/* & /en/* SSR Parity + hreflang + Sitemap
  // ---------------------------------------------------------------------------
  await test('B3: Cookie override, crawler/legal/non-HTML exclusions, /vi/* & /en/* SSR hreflang x-default=/ & sitemap', async () => {
    const harness = await createProdSchemaD1Harness();
    const env = {
      DB: harness.db,
      ASSETS: {
        fetch: async () =>
          new Response(indexHtml, {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          }),
      },
    } as any;

    try {
      // Cookie extraction & overrides
      assert.equal(readLangPrefCookie(`foo=1; ${LANG_PREF_COOKIE_NAME}=en; bar=2`), 'en');
      assert.equal(readLangPrefCookie(`${LANG_PREF_COOKIE_NAME}=VI`), 'vi');
      assert.equal(readLangPrefCookie(`${LANG_PREF_COOKIE_NAME}=invalid`), null);

      const vnWithEnCookie = await worker.fetch(
        new Request('https://universal-mall-shop.pages.dev/', {
          headers: {
            Accept: 'text/html',
            'User-Agent': 'Mozilla/5.0',
            'CF-IPCountry': 'VN',
            Cookie: `${LANG_PREF_COOKIE_NAME}=en`,
          },
        }),
        env,
        noopCtx
      );
      assert.equal(vnWithEnCookie.status, 200, 'pine_lang_pref=en overrides VN IP -> 200 EN');
      const vnEnHtml = await vnWithEnCookie.text();
      assert.ok(/<html\b[^>]*\blang="en"/i.test(vnEnHtml));
      assert.equal(vnWithEnCookie.headers.get('Content-Language'), 'en-US');

      const usWithViCookie = await worker.fetch(
        new Request('https://universal-mall-shop.pages.dev/', {
          headers: {
            Accept: 'text/html',
            'User-Agent': 'Mozilla/5.0',
            'CF-IPCountry': 'US',
            Cookie: `${LANG_PREF_COOKIE_NAME}=vi`,
          },
        }),
        env,
        noopCtx
      );
      assert.equal(usWithViCookie.status, 302);
      assert.equal(usWithViCookie.headers.get('Location'), 'https://universal-mall-shop.pages.dev/vi/');

      // Exclusions: bots, policy verifier, non-HTML, query flags, unprefixed legal slugs, admin/seller/static
      const skipUrls = [
        'https://universal-mall-shop.pages.dev/?lang=en',
        'https://universal-mall-shop.pages.dev/?no_geo=1',
        'https://universal-mall-shop.pages.dev/vi/',
        'https://universal-mall-shop.pages.dev/en/',
        'https://universal-mall-shop.pages.dev/dieu-khoan',
        'https://universal-mall-shop.pages.dev/terms',
        'https://universal-mall-shop.pages.dev/bao-mat',
        'https://universal-mall-shop.pages.dev/chinh-sach-thanh-toan',
        'https://universal-mall-shop.pages.dev/ho-tro',
        'https://universal-mall-shop.pages.dev/admin',
        'https://universal-mall-shop.pages.dev/seller',
        'https://universal-mall-shop.pages.dev/sitemap.xml',
        'https://universal-mall-shop.pages.dev/robots.txt',
        'https://admin-universal-mall.pages.dev/',
      ];
      for (const u of skipUrls) {
        const req = new Request(u, {
          headers: {
            Accept: 'text/html',
            'User-Agent': 'Mozilla/5.0',
            'CF-IPCountry': 'VN',
          },
        });
        assert.equal(shouldSkipGeoRedirect(req, new URL(u)), true, `Must skip Geo redirect for ${u}`);
        assert.equal(resolveEdgeGeoLanguageRedirect(req, new URL(u)), null);
      }

      for (const botUa of [
        'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
        'UniversalMall-PolicyLinkVerifier/1.0',
        'curl/8.5.0',
      ]) {
        const botRes = await worker.fetch(
          new Request('https://universal-mall-shop.pages.dev/', {
            headers: { Accept: 'text/html', 'User-Agent': botUa, 'CF-IPCountry': 'VN' },
          }),
          env,
          noopCtx
        );
        assert.equal(botRes.status, 200, `Bot UA "${botUa}" must not get 302`);
      }

      // Non-HTML Accept header skips geo redirect
      const nonHtmlReq = new Request('https://universal-mall-shop.pages.dev/', {
        headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0', 'CF-IPCountry': 'VN' },
      });
      assert.equal(shouldSkipGeoRedirect(nonHtmlReq, new URL(nonHtmlReq.url)), true);

      // Canonical unprefixed legal slug under VN IP returns 200 directly
      const legalRes = await worker.fetch(
        new Request('https://universal-mall-shop.pages.dev/dieu-khoan', {
          headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0', 'CF-IPCountry': 'VN' },
        }),
        env,
        noopCtx
      );
      assert.equal(legalRes.status, 200);

      // /vi/ & /en/ SSR parity + hreflang x-default = /
      const viRes = await worker.fetch(
        new Request('https://universal-mall-shop.pages.dev/vi/', {
          headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0' },
        }),
        env,
        noopCtx
      );
      assert.equal(viRes.status, 200);
      assert.equal(viRes.headers.get('Content-Language'), 'vi-VN');
      const viHtml = await viRes.text();
      assert.ok(/<html\b[^>]*\blang="vi"/i.test(viHtml));
      assert.ok(viHtml.includes('property="og:locale" content="vi_VN"'));
      assert.ok(viHtml.includes('hreflang="en" href="https://universal-mall-shop.pages.dev/"'));
      assert.ok(viHtml.includes('hreflang="x-default" href="https://universal-mall-shop.pages.dev/"'));
      assert.ok(viHtml.includes('hreflang="vi" href="https://universal-mall-shop.pages.dev/vi/"'));

      const enStoreRes = await worker.fetch(
        new Request('https://universal-mall-shop.pages.dev/en/store', {
          headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0' },
        }),
        env,
        noopCtx
      );
      assert.equal(enStoreRes.status, 200);
      assert.equal(enStoreRes.headers.get('Content-Language'), 'en-US');
      const enStoreHtml = await enStoreRes.text();
      assert.ok(/<html\b[^>]*\blang="en"/i.test(enStoreHtml));
      assert.ok(enStoreHtml.includes('hreflang="en" href="https://universal-mall-shop.pages.dev/store"'));
      assert.ok(enStoreHtml.includes('hreflang="x-default" href="https://universal-mall-shop.pages.dev/store"'));
      assert.ok(enStoreHtml.includes('hreflang="vi" href="https://universal-mall-shop.pages.dev/vi/store"'));

      // 6-lang Portal SSR & legacy 301 redirects at Edge Worker
      const zhAdminRes = await worker.fetch(
        new Request('https://universal-mall-shop.pages.dev/zh/admin', {
          headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0' },
        }),
        env,
        noopCtx
      );
      assert.equal(zhAdminRes.status, 200);
      assert.ok(/<html\b[^>]*\blang="zh"/i.test(await zhAdminRes.text()));

      const ruSellerRes = await worker.fetch(
        new Request('https://universal-mall-shop.pages.dev/ru/seller', {
          headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0' },
        }),
        env,
        noopCtx
      );
      assert.equal(ruSellerRes.status, 200);
      assert.ok(/<html\b[^>]*\blang="ru"/i.test(await ruSellerRes.text()));

      const viBanHangRes = await worker.fetch(
        new Request('https://universal-mall-shop.pages.dev/vi/ban-hang', {
          headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0' },
        }),
        env,
        noopCtx
      );
      assert.equal(viBanHangRes.status, 301);
      assert.equal(viBanHangRes.headers.get('Location'), 'https://universal-mall-shop.pages.dev/vi/seller');

      // Sitemap lists both /vi/ and /en/ URLs
      const sitemapRes = await worker.fetch(
        new Request('https://universal-mall-shop.pages.dev/sitemap.xml'),
        env,
        noopCtx
      );
      assert.equal(sitemapRes.status, 200);
      const sitemapXml = await sitemapRes.text();
      assert.ok(sitemapXml.includes('https://universal-mall-shop.pages.dev/vi/'), 'sitemap includes /vi/');
      assert.ok(sitemapXml.includes('https://universal-mall-shop.pages.dev/en/'), 'sitemap includes /en/');
    } finally {
      harness.raw.close();
    }
  });

  // ---------------------------------------------------------------------------
  // Block 4: Digital-First 4 Non-Duplicate Shortcuts + 10 Categories + Hero + 5 Digital Seller Industries
  // ---------------------------------------------------------------------------
  await test('B4: Digital-first 4 non-duplicate shortcuts, 10 categories, formal shortcut_digital_deals, digital Hero & 5 digital seller industries', () => {
    assert.equal(VALID_HOMEPAGE_SUBSECTION_IDS.has('shortcut_digital_deals'), true);
    const formalDealsDef = HOMEPAGE_SUBSECTIONS_REGISTRY.find((s) => s.id === 'shortcut_digital_deals');
    assert.ok(formalDealsDef && formalDealsDef.group === 'shortcuts' && formalDealsDef.defaultEnabled === true);

    const subs = getDefaultSubsectionsForParent('categories_grid');
    const enabledShortcuts = subs
      .filter((s) => s.group === 'shortcuts' && s.enabled)
      .sort((a, b) => a.order - b.order)
      .map((s) => s.id);
    assert.deepEqual(enabledShortcuts, [
      'shortcut_protection_168h',
      'shortcut_digital_deals',
      'shortcut_vouchers',
      'shortcut_deal_hunter',
    ]);

    const disabledShortcuts = new Set(
      subs.filter((s) => s.group === 'shortcuts' && !s.enabled).map((s) => s.id)
    );
    assert.equal(disabledShortcuts.size, 8, 'Exactly 8 shortcuts must default disabled (4 header/hero duplicates + 4 physical/legacy)');
    for (const id of [
      'shortcut_instant_delivery',
      'shortcut_telegram_bot',
      'shortcut_open_shop',
      'shortcut_support_247',
      'shortcut_courier_shipping',
      'shortcut_lucky_wheel',
      'shortcut_vietqr_topup',
      'shortcut_game_zone',
    ]) {
      assert.ok(disabledShortcuts.has(id), `Duplicate/physical/legacy shortcut ${id} defaults disabled`);
    }

    const enabledCats = subs
      .filter((s) => s.group === 'categories' && s.enabled)
      .sort((a, b) => a.order - b.order)
      .map((s) => s.id);
    assert.deepEqual(enabledCats, [
      'cat_all',
      'cat_software_keys',
      'cat_ai_tools',
      'cat_agent_resources',
      'cat_code_templates',
      'cat_work_templates',
      'cat_design_media',
      'cat_ebooks_courses',
      'cat_vouchers_cards',
      'cat_tickets_vip',
      'cat_other_digital',
    ]);
    for (const phyCat of ['cat_fashion', 'cat_beauty', 'cat_tech']) {
      const cat = subs.find((s) => s.id === phyCat);
      assert.equal(cat?.enabled, false, `Physical category ${phyCat} defaults disabled`);
    }

    // Zero hardcoded === 7 shortcut hack & formal !platformWalletEnabled digital Hero copy
    const mallViewSrc = readRepo('src/components/mall/UniversalMallView.tsx');
    assert.equal(mallViewSrc.includes('visibleShortcuts.length === 7'), false, 'No === 7 shortcut splice hack');
    assert.ok(mallViewSrc.includes("case 'shortcut_digital_deals':"), 'UniversalMallView handles shortcut_digital_deals');
    assert.ok(mallViewSrc.includes("t('mall.services.digitalWarranty')"), 'Uses digitalWarranty when wallet off');
    assert.ok(mallViewSrc.includes('<HeroMainCarousel'), 'UniversalMallView uses HeroMainCarousel for AI automation & 5-min trusted products');
    assert.ok(mallViewSrc.includes('data-testid="hero-ai-connect-banner"') && mallViewSrc.includes("t('sfModulesExt.heroAiGuideTitle')"), 'Uses AI quick-connect guide banner in side1 slot');
    assert.ok(mallViewSrc.includes("t('mall.hero.digitalSide2Title')"), 'Uses digitalSide2Title when wallet off');

    // SellerProductEditorModal starts on digital industry & non-SHIPPING fulfillment (R2.4 / ISSUE-423 / PLAN-08 AUTO_VAULT default)
    assert.equal(
      resolveDefaultFulfillmentModeForIndustry(SELLER_INDUSTRY_OPTIONS[0].defaultProductType),
      'AUTO_VAULT'
    );
    assert.equal(resolveDefaultFulfillmentModeForIndustry('physical'), 'SHIPPING');
    const editorSrc = readRepo('src/components/seller/SellerProductEditorModal.tsx');
    assert.equal(editorSrc.includes("useState<string>('fashion')"), false, 'SellerProductEditorModal must not initialize industryId to fashion');
    assert.equal(editorSrc.includes("setFulfillmentMode('SHIPPING');"), false, 'SellerProductEditorModal create reset must not force SHIPPING');

    // LanguageSeoHead runtime parity with SSR hreflang/canonical (en unprefixed, vi=/vi/*, x-default=unprefixed)
    assert.deepEqual([...SEO_HREFLANG_CODES], ['en', 'zh', 'th', 'vi', 'lo', 'ru']);
    const rootEnSeo = buildLanguageSeoUrls({
      language: 'en',
      origin: 'https://universal-mall-shop.pages.dev',
      currentPathname: '/',
    });
    assert.equal(rootEnSeo.canonicalHref, 'https://universal-mall-shop.pages.dev/');
    assert.equal(
      rootEnSeo.alternates.find((a) => a.hreflang === 'en')?.href,
      'https://universal-mall-shop.pages.dev/'
    );
    assert.equal(
      rootEnSeo.alternates.find((a) => a.hreflang === 'vi')?.href,
      'https://universal-mall-shop.pages.dev/vi/'
    );
    assert.equal(
      rootEnSeo.alternates.find((a) => a.hreflang === 'x-default')?.href,
      'https://universal-mall-shop.pages.dev/'
    );
    assert.equal(new Set(rootEnSeo.alternates.map((a) => a.hreflang)).size, 7);

    const viSeo = buildLanguageSeoUrls({
      language: 'vi',
      origin: 'https://universal-mall-shop.pages.dev',
      currentPathname: '/vi/store',
    });
    assert.equal(viSeo.canonicalHref, 'https://universal-mall-shop.pages.dev/vi/store');
    assert.equal(
      viSeo.alternates.find((a) => a.hreflang === 'en')?.href,
      'https://universal-mall-shop.pages.dev/store'
    );
    assert.equal(
      viSeo.alternates.find((a) => a.hreflang === 'x-default')?.href,
      'https://universal-mall-shop.pages.dev/store'
    );

    const explicitEnSeo = buildLanguageSeoUrls({
      language: 'en',
      origin: 'https://universal-mall-shop.pages.dev',
      currentPathname: '/en/store',
    });
    assert.equal(explicitEnSeo.canonicalHref, 'https://universal-mall-shop.pages.dev/en/store');

    // UniversalMallView maps Lucide icon identifiers (KeyRound/Sparkles/Bot/Code2/...) to crisp vector icons
    assert.ok(mallViewSrc.includes('renderDigitalCategoryIcon'));

    // First 10 seller industries are canonical digital categories (followed by 6 physical industries = 16)
    assert.equal(SELLER_INDUSTRY_OPTIONS.length, 16);
    assert.deepEqual(
      SELLER_INDUSTRY_OPTIONS.slice(0, 10).map((i) => i.id),
      [
        'software-keys',
        'ai-tools',
        'agent-resources',
        'code-templates',
        'work-templates',
        'design-media',
        'ebooks-courses',
        'vouchers-cards',
        'tickets-vip',
        'other-digital',
      ]
    );
    for (const ind of SELLER_INDUSTRY_OPTIONS.slice(0, 10)) {
      assert.equal(ind.defaultProductType, 'digital', `${ind.id} defaults to digital`);
    }
  });

  // ---------------------------------------------------------------------------
  // Block 5: 6-Locale Parity, Zero VI Diacritic Leaks & index.html EN Boot Contract
  // ---------------------------------------------------------------------------
  await test('B5: All 6 locales include new digital keys without VI leaks, and index.html boots EN with root x-default', () => {
    const langs = ['en', 'zh', 'th', 'vi', 'lo', 'ru'] as const;
    const dicts = Object.fromEntries(
      langs.map((l) => [l, JSON.parse(readRepo(`src/locales/${l}.json`))])
    ) as Record<(typeof langs)[number], any>;

    const viDiacriticRe = /[\u00e0\u00e1\u1ea1\u1ea3\u00e3\u00e2\u1ea7\u1ea5\u1ead\u1ea9\u1eab\u0103\u1eb1\u1eaf\u1eb7\u1eb3\u1eb5\u00e8\u00e9\u1eb9\u1ebb\u1ebd\u00ea\u1ec1\u1ebf\u1ec7\u1ec3\u1ec5\u00ec\u00ed\u1ecb\u1ec9\u0129\u00f2\u00f3\u1ecd\u1ecf\u00f5\u00f4\u1ed3\u1ed1\u1ed9\u1ed5\u1ed7\u01a1\u1edd\u1edb\u1ee3\u1edf\u1ee1\u00f9\u00fa\u1ee5\u1ee7\u0169\u01b0\u1eeb\u1ee9\u1ef1\u1eed\u1eef\u1ef3\u00fd\u1ef5\u1ef7\u1ef9\u0111]/i;
    const keyPaths = [
      ['mall', 'services', 'digitalWarranty'],
      ['mall', 'services', 'digitalDeals'],
      ['mall', 'toasts', 'digitalDealsEnabled'],
      ['mall', 'hero', 'digitalSlide2Badge'],
      ['mall', 'hero', 'digitalSlide2Title'],
      ['mall', 'hero', 'digitalSlide2Desc'],
      ['mall', 'hero', 'digitalSide1Badge'],
      ['mall', 'hero', 'digitalSide1Title'],
      ['mall', 'hero', 'digitalSide1Desc'],
      ['mall', 'hero', 'digitalSide2Badge'],
      ['mall', 'hero', 'digitalSide2Title'],
      ['mall', 'hero', 'digitalSide2Desc'],
      ['homepageSectionsModule', 'subsections', 'shortcut_digital_deals', 'name'],
      ['homepageSectionsModule', 'subsections', 'shortcut_digital_deals', 'description'],
    ] as const;

    const getAt = (obj: any, parts: readonly string[]) =>
      parts.reduce((acc, k) => (acc && typeof acc === 'object' ? acc[k] : undefined), obj);

    for (const parts of keyPaths) {
      const viVal = getAt(dicts.vi, parts);
      assert.ok(typeof viVal === 'string' && viVal.trim().length > 0, `vi.${parts.join('.')} non-empty`);
      for (const lang of langs) {
        const val = getAt(dicts[lang], parts);
        assert.ok(typeof val === 'string' && val.trim().length > 0, `${lang}.${parts.join('.')} non-empty`);
        if (lang !== 'vi') {
          assert.equal(
            viDiacriticRe.test(val),
            false,
            `${lang}.${parts.join('.')} must not contain Vietnamese diacritics: "${val}"`
          );
          assert.notEqual(
            val.trim(),
            viVal.trim(),
            `${lang}.${parts.join('.')} must not leave untranslated Vietnamese string`
          );
        }
      }
    }

    assert.ok(tStatic('mall.services.digitalWarranty', 'en').length > 0);
    assert.ok(tStatic('mall.services.digitalWarranty', 'vi').length > 0);

    // index.html EN boot + SEO metadata + schema.org availableLanguage order
    assert.ok(/^<!DOCTYPE html>\s*<html\s+lang="en"/i.test(indexHtml), 'index.html declares <html lang="en">');
    assert.ok(indexHtml.includes("pathLangMatch ? pathLangMatch[1].toLowerCase() : 'en'"), 'index.html bootLang defaults to en');
    // Wave 5 [P3-03]: storefront-en.json is lazy-loaded too, so preloader stays active on '/' until locale pack resolves
    assert.ok(indexHtml.includes('window.__PINE_LOCALE_BOOT_PENDING__ = true;'), 'index.html gates boot preloader until locale pack loads');
    assert.ok(indexHtml.includes('hreflang="en" href="https://universal-mall-shop.pages.dev/"'));
    assert.ok(indexHtml.includes('hreflang="x-default" href="https://universal-mall-shop.pages.dev/"'));
    assert.ok(indexHtml.includes('hreflang="vi" href="https://universal-mall-shop.pages.dev/vi/"'));
    assert.ok(indexHtml.includes('content="en_US"'));
    assert.ok(indexHtml.includes('["English", "Chinese", "Thai", "Vietnamese", "Lao", "Russian"]'));
  });

  console.log('ALL SUITE #78 DIGITAL SUBSECTIONS + EN DEFAULT + GEO-IP TESTS PASSED (5/5)');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
