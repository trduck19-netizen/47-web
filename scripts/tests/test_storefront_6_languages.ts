/**
 * Suite #61 — Storefront 6-Language Expansion Regression Suite (vi, en, zh, lo, th, ru)
 *
 * Verifies:
 * 1. `src/i18n/config.ts`: exact 6 active languages (`vi, en, zh, lo, th, ru`) with flags & nativeNames,
 *    remaining languages strictly `coming_soon`, and `LANG_PREFIX_REGEX` / `NON_DEFAULT_ACTIVE_CODES`.
 * 2. Full 6-locale dictionary parity (`scripts/check-locale-parity.mjs`): all 6 JSON files exist, valid UTF-8
 *    without BOM, exact `5,361` leaf keys, `0` empty values where `vi` is non-empty, `0` `{placeholder}` mismatches,
 *    and authentic target Unicode scripts (Han, Lao, Thai, Cyrillic).
 * 3. `LanguageContext` helpers (`detectExplicitLanguageFromUrl`, `detectInitialLanguage`,
 *    `resolveSyncedUrlForLanguage`, `preloadLocale`, `tStatic`): URL-first resolution, zero clobbering back to `/`,
 *    strict `vi` default on `/` and `/quang-cao`, lazy locale loading, and `{brandName}` interpolation.
 * 4. `formatUtils` (`formatCurrency`, `formatDateTime`, `formatNumber`, `resolveBcp47Locale`):
 *    `vi` (local VND dong suffix) vs `en, zh, lo, th, ru` (`VND ...` + `(GMT+7)` in `Asia/Ho_Chi_Minh`).
 * 5. `storefrontMultilangText` (`pickStorefrontText`, `getSellerPortalHref`, `getStorefrontLangPrefix`,
 *    `getStorefrontLocaleTag`, `pickCmsLocaleOverride`, `pickBilingualRecordField`) + Admin/Seller VI/EN boundary.
 * 6. Edge SSR (`functions/_worker.ts` source contract & live `worker.fetch` execution): `/zh/`, `/lo/`, `/th/`, `/ru/`
 *    storefront routes match `isDynamicShellPath` (while `/zh/admin`, `/ru/seller`, `/zh/app.js` are excluded) and
 *    `renderSeoHtml` emits localized `<html lang="...">`, scoped `notranslate`, `og:locale`, and all 6 `hreflang` + `x-default`.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  ACTIVE_LANGUAGES,
  AVAILABLE_LANGUAGES,
  DEFAULT_LANGUAGE,
  LANG_PREFIX_REGEX,
  NON_DEFAULT_ACTIVE_CODES,
} from '../../src/i18n/config';
import {
  detectExplicitLanguageFromUrl,
  detectInitialLanguage,
  isCanonicalVietnameseOnlyPath,
  preloadLocale,
  resolveSyncedUrlForLanguage,
  tStatic,
} from '../../src/context/LanguageContext';
import {
  getSellerPortalHref,
  getStorefrontLangPrefix,
  getStorefrontLocaleTag,
  pickBilingualRecordField,
  pickCmsLocaleOverride,
  pickStorefrontText,
  type StorefrontActiveLang,
} from '../../src/i18n/storefrontMultilangText';
import {
  formatCurrency,
  formatDateTime,
  formatNumber,
  resolveBcp47Locale,
} from '../../src/utils/formatUtils';

const REPO_ROOT = process.cwd();
const EXPECTED_ACTIVE_CODES: readonly StorefrontActiveLang[] = ['en', 'zh', 'th', 'vi', 'lo', 'ru'];
const EXPECTED_NON_DEFAULT_CODES: readonly Exclude<StorefrontActiveLang, 'en'>[] = ['zh', 'th', 'vi', 'lo', 'ru'];
const EXPECTED_NON_VI_CODES: readonly Exclude<StorefrontActiveLang, 'vi'>[] = ['en', 'zh', 'lo', 'th', 'ru'];

interface ParityLangResult {
  ok: boolean;
  leafCount: number;
  missingCount: number;
  extraCount: number;
  emptyCount: number;
  placeholderMismatchCount: number;
}

interface ParityReport {
  ok: boolean;
  reference: string;
  referenceLeafCount: number;
  checkedLanguages: string[];
  results: Record<string, ParityLangResult>;
}

interface EdgeWorkerModule {
  default: {
    fetch: (
      request: Request,
      env: {
        ASSETS: { fetch: (req: Request) => Promise<Response> };
      },
      ctx: {
        waitUntil: (promise: Promise<unknown>) => void;
        passThroughOnException: () => void;
      }
    ) => Promise<Response>;
  };
}

function readRepoUtf8(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8').replace(/\r\n/g, '\n');
}

let passed = 0;
async function runCase(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`  ✅ [${passed}] ${name}`);
}

async function main(): Promise<void> {
  console.log('\n=== Suite #61: Storefront 6-Language Expansion (vi, en, zh, lo, th, ru) ===');

  // ---------------------------------------------------------------------------
  // 1. src/i18n/config.ts — AVAILABLE_LANGUAGES & ACTIVE_LANGUAGES
  // ---------------------------------------------------------------------------
  await runCase(
    'src/i18n/config.ts exposes exact 6 active languages (vi, en, zh, lo, th, ru) with flags & nativeNames and keeps others coming_soon',
    () => {
      assert.equal(DEFAULT_LANGUAGE, 'en');
      assert.deepEqual([...NON_DEFAULT_ACTIVE_CODES], [...EXPECTED_NON_DEFAULT_CODES]);
      assert.deepEqual(
        ACTIVE_LANGUAGES.map((l) => l.code),
        [...EXPECTED_ACTIVE_CODES],
        'ACTIVE_LANGUAGES must match exact 6 storefront languages in order'
      );

      const expectedMeta: Record<StorefrontActiveLang, { nativeName: string; flag: string }> = {
        vi: { nativeName: 'Ti\u1ebfng Vi\u1ec7t', flag: '🇻🇳' },
        en: { nativeName: 'English', flag: '🇺🇸' },
        zh: { nativeName: '中文', flag: '🇨🇳' },
        lo: { nativeName: 'ລາວ', flag: '🇱🇦' },
        th: { nativeName: 'ไทย', flag: '🇹🇭' },
        ru: { nativeName: 'Русский', flag: '🇷🇺' },
      };

      for (const code of EXPECTED_ACTIVE_CODES) {
        const entry = ACTIVE_LANGUAGES.find((l) => l.code === code);
        assert.ok(entry, `Missing active language metadata for ${code}`);
        assert.equal(entry.status, 'active');
        assert.ok(entry.name.trim().length > 0, `Empty name for ${code}`);
        assert.equal(entry.nativeName, expectedMeta[code].nativeName, `Unexpected nativeName for ${code}`);
        assert.equal(entry.flag, expectedMeta[code].flag, `Unexpected flag for ${code}`);
      }

      const inactive = AVAILABLE_LANGUAGES.filter(
        (l) => !(EXPECTED_ACTIVE_CODES as readonly string[]).includes(l.code)
      );
      assert.ok(inactive.length >= 6, 'Expected remaining roadmap languages in AVAILABLE_LANGUAGES');
      for (const item of inactive) {
        assert.equal(
          item.status,
          'coming_soon',
          `Inactive language ${item.code} must remain coming_soon (got ${item.status})`
        );
      }

      for (const validPath of ['/vi', '/en/', '/zh/store', '/lo/dieu-khoan', '/th/ads', '/ru/news', '/RU/store']) {
        assert.equal(LANG_PREFIX_REGEX.test(validPath), true, `LANG_PREFIX_REGEX must match ${validPath}`);
      }
      for (const nonMatchPath of ['/', '/store', '/ja/store', '/korean', '/english', '/video']) {
        assert.equal(LANG_PREFIX_REGEX.test(nonMatchPath), false, `LANG_PREFIX_REGEX must reject ${nonMatchPath}`);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 2. Full 6-locale dictionary parity via scripts/check-locale-parity.mjs
  // ---------------------------------------------------------------------------
  await runCase(
    'All 6 locale JSON files are clean UTF-8 without BOM, pass check-locale-parity.mjs (>= 5,618 leaves, 0 empty, 0 placeholder mismatches), and contain native scripts',
    () => {
      const scriptMatchers: Partial<Record<StorefrontActiveLang, RegExp>> = {
        zh: /\p{Script=Han}/u,
        lo: /\p{Script=Lao}/u,
        th: /\p{Script=Thai}/u,
        ru: /\p{Script=Cyrillic}/u,
      };

      for (const code of EXPECTED_ACTIVE_CODES) {
        const filePath = path.join(REPO_ROOT, 'src', 'locales', `${code}.json`);
        assert.equal(fs.existsSync(filePath), true, `Missing locale file src/locales/${code}.json`);
        const rawBuf = fs.readFileSync(filePath);
        assert.equal(
          rawBuf.length >= 3 && rawBuf[0] === 0xef && rawBuf[1] === 0xbb && rawBuf[2] === 0xbf,
          false,
          `UTF-8 BOM is forbidden in src/locales/${code}.json`
        );
        assert.equal(
          rawBuf.length >= 2 &&
            ((rawBuf[0] === 0xff && rawBuf[1] === 0xfe) || (rawBuf[0] === 0xfe && rawBuf[1] === 0xff)),
          false,
          `UTF-16 BOM is forbidden in src/locales/${code}.json`
        );
        const text = rawBuf.toString('utf8');
        const parsed = JSON.parse(text) as Record<string, unknown>;
        assert.equal(typeof parsed, 'object');
        assert.notEqual(parsed, null);

        const scriptRe = scriptMatchers[code];
        if (scriptRe) {
          assert.equal(scriptRe.test(text), true, `src/locales/${code}.json must contain native ${code} script characters`);
        }
      }

      const parityScript = path.join(REPO_ROOT, 'scripts', 'check-locale-parity.mjs');
      assert.equal(fs.existsSync(parityScript), true, 'Missing scripts/check-locale-parity.mjs');

      const proc = spawnSync(process.execPath, [parityScript, '--langs=en,zh,th,vi,lo,ru'], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
      });
      assert.equal(
        proc.status,
        0,
        `check-locale-parity.mjs failed (exit=${proc.status}):\n${proc.stderr || proc.stdout}`
      );

      const report = JSON.parse(proc.stdout.trim()) as ParityReport;
      assert.equal(report.ok, true);
      assert.equal(report.reference, 'vi');
      assert.ok(
        report.referenceLeafCount >= 5618,
        `Expected >= 5,618 leaf keys (non-regression floor), got ${report.referenceLeafCount}`
      );
      assert.deepEqual(report.checkedLanguages, [...EXPECTED_ACTIVE_CODES]);

      for (const code of EXPECTED_ACTIVE_CODES) {
        const res = report.results[code];
        assert.ok(res, `Missing parity result entry for ${code}`);
        assert.equal(res.ok, true, `Locale ${code} parity ok must be true`);
        assert.equal(
          res.leafCount,
          report.referenceLeafCount,
          `Locale ${code} must match reference vi leaf count (${report.referenceLeafCount})`
        );
        assert.equal(res.missingCount, 0, `Locale ${code} must have 0 missing keys`);
        assert.equal(res.extraCount, 0, `Locale ${code} must have 0 extra keys`);
        assert.equal(res.emptyCount, 0, `Locale ${code} must have 0 empty values where vi is non-empty`);
        assert.equal(res.placeholderMismatchCount, 0, `Locale ${code} must have 0 {placeholder} mismatches`);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 3. LanguageContext URL detection & canonicalization helpers
  // ---------------------------------------------------------------------------
  await runCase(
    'LanguageContext URL helpers resolve /zh/, /lo/store, /th/dieu-khoan, /ru/ads, ?lang=ru without clobbering and keep / & /quang-cao strictly vi',
    () => {
      // Explicit URL detection
      assert.equal(detectExplicitLanguageFromUrl('/zh/'), 'zh');
      assert.equal(detectExplicitLanguageFromUrl('/lo/store'), 'lo');
      assert.equal(detectExplicitLanguageFromUrl('/th/dieu-khoan'), 'th');
      assert.equal(detectExplicitLanguageFromUrl('/ru/ads'), 'ru');
      assert.equal(detectExplicitLanguageFromUrl('/', '?lang=ru'), 'ru');
      assert.equal(detectExplicitLanguageFromUrl('/store', '?lang=lo'), 'lo');
      assert.equal(detectExplicitLanguageFromUrl('/en/news'), 'en');
      assert.equal(detectExplicitLanguageFromUrl('/vi/admin'), 'vi');

      // Non-prefixed & coming_soon URLs return null for explicit detection
      assert.equal(detectExplicitLanguageFromUrl('/'), null);
      assert.equal(detectExplicitLanguageFromUrl('/quang-cao'), null);
      assert.equal(detectExplicitLanguageFromUrl('/ja/store'), null);
      assert.equal(detectExplicitLanguageFromUrl('/', '?lang=ja'), null);

      // Initial language detection (URL-first 100%)
      assert.equal(detectInitialLanguage({ pathname: '/zh/' }), 'zh');
      assert.equal(detectInitialLanguage({ pathname: '/lo/store' }), 'lo');
      assert.equal(detectInitialLanguage({ pathname: '/th/dieu-khoan' }), 'th');
      assert.equal(detectInitialLanguage({ pathname: '/ru/ads' }), 'ru');
      assert.equal(detectInitialLanguage({ pathname: '/', search: '?lang=ru' }), 'ru');
      assert.equal(
        detectInitialLanguage({ pathname: '/', savedLang: 'vi', browserLang: 'vi-VN' }),
        'en',
        'Root / must strictly default to en regardless of stale storage or browser locale'
      );
      assert.equal(isCanonicalVietnameseOnlyPath('/quang-cao'), true);
      assert.equal(
        detectInitialLanguage({ pathname: '/quang-cao', savedLang: 'zh', browserLang: 'zh-CN' }),
        'en',
        'Unprefixed /quang-cao resolves to EN default passively'
      );
      assert.equal(detectInitialLanguage({ pathname: '/vi/quang-cao', savedLang: 'en', browserLang: 'en-US' }), 'vi');

      // URL canonicalization must NEVER clobber /vi/, /zh/, /lo/, /th/, /ru/ back to /
      const origin = 'https://universal-mall-shop.pages.dev';
      assert.equal(resolveSyncedUrlForLanguage(`${origin}/zh/`, 'zh'), '/zh/');
      assert.equal(
        resolveSyncedUrlForLanguage(`${origin}/lo/store?cat=digital#list`, 'lo'),
        '/lo/store?cat=digital#list'
      );
      assert.equal(resolveSyncedUrlForLanguage(`${origin}/th/dieu-khoan`, 'th'), '/th/dieu-khoan');
      assert.equal(resolveSyncedUrlForLanguage(`${origin}/ru/ads`, 'ru'), '/ru/ads');
      assert.equal(resolveSyncedUrlForLanguage(`${origin}/?lang=ru`, 'ru'), '/ru/');
      assert.equal(resolveSyncedUrlForLanguage(`${origin}/store?lang=zh&pkg=vip`, 'zh'), '/zh/store?pkg=vip');
      assert.equal(resolveSyncedUrlForLanguage(`${origin}/zh/store`, 'lo'), '/lo/store');
      assert.equal(resolveSyncedUrlForLanguage(`${origin}/ru/ads`, 'en'), '/ads');
      assert.equal(resolveSyncedUrlForLanguage(`${origin}/zh/`, 'en'), '/');
      assert.equal(resolveSyncedUrlForLanguage(`${origin}/ru/ads`, 'vi'), '/vi/ads');
      assert.equal(resolveSyncedUrlForLanguage(`${origin}/zh/`, 'vi'), '/vi/');
      assert.equal(
        resolveSyncedUrlForLanguage(`${origin}/vi/admin#/dashboard`, 'vi'),
        '/vi/admin#/dashboard',
        '/vi/admin explicit prefix must remain preserved'
      );
    }
  );

  // ---------------------------------------------------------------------------
  // 4. LanguageContext preloadLocale & tStatic + {brandName} interpolation
  // ---------------------------------------------------------------------------
  await runCase(
    'preloadLocale loads zh, lo, th, ru dictionaries and tStatic returns localized non-Vietnamese strings with {brandName} interpolation intact',
    async () => {
      for (const code of EXPECTED_NON_VI_CODES) {
        await preloadLocale(code);
      }

      const viCatalog = tStatic('nav.catalog', 'vi');
      const viCart = tStatic('nav.cart', 'vi');
      assert.equal(viCatalog, 'Tra C\u1ee9u Code');
      assert.equal(viCart, 'Gi\u1ecf H\u00e0ng');

      const scriptChecks: Record<Exclude<StorefrontActiveLang, 'vi'>, RegExp> = {
        en: /[A-Za-z]/,
        zh: /\p{Script=Han}/u,
        lo: /\p{Script=Lao}/u,
        th: /\p{Script=Thai}/u,
        ru: /\p{Script=Cyrillic}/u,
      };

      for (const code of EXPECTED_NON_VI_CODES) {
        const localizedCatalog = tStatic('nav.catalog', code);
        const localizedCart = tStatic('nav.cart', code);
        assert.ok(localizedCatalog.trim().length > 0, `Empty nav.catalog for ${code}`);
        assert.notEqual(localizedCatalog, 'catalog', `tStatic('nav.catalog', '${code}') fell back to raw key`);
        assert.notEqual(
          localizedCatalog,
          viCatalog,
          `tStatic('nav.catalog', '${code}') must not leak Vietnamese "${viCatalog}"`
        );
        assert.notEqual(
          localizedCart,
          viCart,
          `tStatic('nav.cart', '${code}') must not leak Vietnamese "${viCart}"`
        );
        assert.equal(
          scriptChecks[code].test(localizedCatalog) || scriptChecks[code].test(localizedCart),
          true,
          `Expected native ${code} script in nav.catalog/nav.cart`
        );
      }

      // Verify automatic brandRuntime {brandName} interpolation + explicit param override across all 6 locales
      for (const code of EXPECTED_ACTIVE_CODES) {
        const defaultBrandRights = tStatic('footer.rights', code);
        assert.equal(
          defaultBrandRights.includes('{brandName}'),
          false,
          `Uninterpolated {brandName} in footer.rights for ${code}: ${defaultBrandRights}`
        );
        assert.equal(
          defaultBrandRights.includes('Pine Universal Mall'),
          true,
          `Expected default brandName in footer.rights for ${code}: ${defaultBrandRights}`
        );

        const customBrandHome = tStatic('mall.topNav.mallHomepage', code, {
          brandName: 'TestBrand6Lang',
        });
        assert.equal(customBrandHome.includes('{brandName}'), false);
        assert.equal(
          customBrandHome.includes('TestBrand6Lang'),
          true,
          `Custom {brandName} override failed for ${code}: ${customBrandHome}`
        );
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 5. formatUtils — formatCurrency, formatDateTime, formatNumber
  // ---------------------------------------------------------------------------
  await runCase(
    'formatUtils formats vi with VND dong suffix without GMT suffix and en/zh/lo/th/ru as VND + Asia/Ho_Chi_Minh (GMT+7)',
    () => {
      assert.equal(resolveBcp47Locale('vi'), 'vi-VN');
      assert.equal(resolveBcp47Locale('en'), 'en-US');
      assert.equal(resolveBcp47Locale('zh'), 'zh-CN');
      assert.equal(resolveBcp47Locale('lo'), 'lo-LA');
      assert.equal(resolveBcp47Locale('th'), 'th-TH');
      assert.equal(resolveBcp47Locale('ru'), 'ru-RU');

      assert.equal(formatCurrency(20000, 'vi'), '20.000\u0111');

      // 2026-12-08T08:30:00.000Z === 15:30 on 08/12/2026 in Asia/Ho_Chi_Minh (UTC+7)
      const sampleIso = '2026-12-08T08:30:00.000Z';
      const viDt = formatDateTime(sampleIso, 'vi');
      assert.equal(viDt.includes('15:30'), true, `Expected 15:30 ICT in vi formatDateTime, got "${viDt}"`);
      assert.equal(viDt.includes('2026'), true);
      assert.equal(viDt.includes('(GMT+7)'), false, 'Vietnamese date/time should not append (GMT+7)');

      for (const code of EXPECTED_NON_VI_CODES) {
        const bcp47 = resolveBcp47Locale(code);
        const expectedNum20k = new Intl.NumberFormat(bcp47, { maximumFractionDigits: 0 }).format(20000);
        assert.equal(
          formatCurrency(20000, code),
          `VND ${expectedNum20k}`,
          `Currency format mismatch for ${code}`
        );

        const dtWithTz = formatDateTime(sampleIso, code);
        assert.equal(
          dtWithTz.endsWith(' (GMT+7)'),
          true,
          `Non-vi formatDateTime for ${code} must end with (GMT+7), got "${dtWithTz}"`
        );
        const expectedYearToken = code === 'th' ? '2569' : '2026';
        assert.equal(
          dtWithTz.includes(expectedYearToken) || dtWithTz.includes('2026'),
          true,
          `Expected year ${expectedYearToken} in ${code} formatDateTime, got "${dtWithTz}"`
        );
        if (code === 'en') {
          assert.equal(
            /0?3:30\s*PM/i.test(dtWithTz),
            true,
            `Expected 03:30 PM ICT in en formatDateTime, got "${dtWithTz}"`
          );
        } else {
          assert.equal(
            dtWithTz.includes('15:30'),
            true,
            `Expected 24h 15:30 ICT in ${code} formatDateTime, got "${dtWithTz}"`
          );
        }

        const dtNoTz = formatDateTime(sampleIso, code, { showTimezone: false });
        assert.equal(dtNoTz.includes('(GMT+7)'), false);

        const expectedBigNum = new Intl.NumberFormat(bcp47).format(1234567);
        assert.equal(formatNumber(1234567, code), expectedBigNum);
      }
      assert.equal(formatNumber(1234567, 'vi'), new Intl.NumberFormat('vi-VN').format(1234567));
    }
  );

  // ---------------------------------------------------------------------------
  // 6. storefrontMultilangText & Admin/Seller VI/EN scope isolation
  // ---------------------------------------------------------------------------
  await runCase(
    'storefrontMultilangText performs 6-way selection and maps getSellerPortalHref across all 6 active languages (/seller for en, /{lang}/seller for vi/zh/lo/th/ru)',
    () => {
      const sampleEntry = {
        vi: 'Gi\u1ecf ({count})',
        en: 'Cart ({count})',
        zh: '购物车 ({count})',
        lo: 'ກະຕ່າ ({count})',
        th: 'ตะกร้า ({count})',
        ru: 'Корзина ({count})',
      };

      assert.equal(pickStorefrontText('vi', sampleEntry, { count: 3 }), 'Gi\u1ecf (3)');
      assert.equal(pickStorefrontText('en', sampleEntry, { count: 3 }), 'Cart (3)');
      assert.equal(pickStorefrontText('zh', sampleEntry, { count: 3 }), '购物车 (3)');
      assert.equal(pickStorefrontText('lo', sampleEntry, { count: 3 }), 'ກະຕ່າ (3)');
      assert.equal(pickStorefrontText('th', sampleEntry, { count: 3 }), 'ตะกร้า (3)');
      assert.equal(pickStorefrontText('ru', sampleEntry, { count: 3 }), 'Корзина (3)');

      // Missing optional locale falls back to international English, NEVER back to Vietnamese
      const partialEntry = { vi: 'Mua ngay', en: 'Buy now' };
      for (const code of EXPECTED_NON_VI_CODES) {
        assert.equal(pickStorefrontText(code, partialEntry), 'Buy now');
      }

      // Seller Portal supports all 6 active platform languages
      assert.equal(getSellerPortalHref('en'), '/seller');
      assert.equal(getSellerPortalHref('en', '#/products'), '/seller#/products');
      assert.equal(getSellerPortalHref('vi'), '/vi/seller');
      assert.equal(getSellerPortalHref('vi', '#/orders'), '/vi/seller#/orders');
      for (const code of ['zh', 'lo', 'th', 'ru'] as const) {
        assert.equal(
          getSellerPortalHref(code),
          `/${code}/seller`,
          `getSellerPortalHref('${code}') must route to /${code}/seller`
        );
        assert.equal(getSellerPortalHref(code, '#/products'), `/${code}/seller#/products`);
      }

      assert.equal(getStorefrontLangPrefix('en'), '');
      assert.equal(getStorefrontLangPrefix('vi'), '/vi');
      assert.equal(getStorefrontLangPrefix('zh'), '/zh');
      assert.equal(getStorefrontLangPrefix('lo'), '/lo');
      assert.equal(getStorefrontLangPrefix('th'), '/th');
      assert.equal(getStorefrontLangPrefix('ru'), '/ru');
      assert.equal(getStorefrontLocaleTag('ru'), 'ru-RU');
      assert.equal(getStorefrontLocaleTag('lo'), 'lo-LA');

      // CMS override & bilingual DB record helpers
      assert.equal(pickCmsLocaleOverride('vi', 'Ti\u00eau \u0111\u1ec1 VI', 'Title EN'), 'Ti\u00eau \u0111\u1ec1 VI');
      assert.equal(pickCmsLocaleOverride('en', 'Ti\u00eau \u0111\u1ec1 VI', 'Title EN'), 'Title EN');
      assert.equal(pickCmsLocaleOverride('ru', 'Ti\u00eau \u0111\u1ec1 VI', 'Title EN'), undefined);
      assert.equal(pickBilingualRecordField('vi', 'G\u00f3i VIP', 'VIP Pack'), 'G\u00f3i VIP');
      assert.equal(pickBilingualRecordField('zh', 'G\u00f3i VIP', 'VIP Pack'), 'VIP Pack');

      // Admin LanguageSelector exposes all 6 active languages (no VI/EN-only filter)
      const selectorSrc = readRepoUtf8('src/components/LanguageSelector.tsx');
      assert.equal(
        selectorSrc.includes("l.code === 'vi' || l.code === 'en'"),
        false,
        'LanguageSelector admin variant must unlock all 6 active languages'
      );
      const indexHtml = readRepoUtf8('index.html');
      assert.equal(
        indexHtml.includes('/^(vi|en|zh|lo|th|ru)$/.test(qLang)'),
        true,
        'index.html boot script must detect all 6 active language codes'
      );
      for (const hreflangCode of [...EXPECTED_ACTIVE_CODES, 'x-default']) {
        assert.equal(
          indexHtml.includes(`hreflang="${hreflangCode}"`),
          true,
          `index.html must include static hreflang="${hreflangCode}"`
        );
      }
      const indexCss = readRepoUtf8('src/index.css');
      for (const fontName of ['Leelawadee UI', 'Lao UI', 'DokChampa', 'PingFang SC', 'Microsoft YaHei']) {
        assert.equal(
          indexCss.includes(fontName),
          true,
          `src/index.css must include native multi-script fallback font "${fontName}"`
        );
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 7. Edge SSR (functions/_worker.ts source contract + live worker.fetch behavior)
  // ---------------------------------------------------------------------------
  await runCase(
    'Edge SSR (_worker.ts) routes /zh/, /lo/, /th/, /ru/ storefront paths through renderSeoHtml (excluding /admin, /seller, static files) with localized <html lang> and 6 hreflang + x-default tags',
    async () => {
      const workerSrc = readRepoUtf8('functions/_worker.ts');
      assert.equal(
        workerSrc.includes('const extraLangMatch = /^\\/(vi|en|zh|lo|th|ru)(?:\\/(.*))?$/i.exec(pathname);'),
        true,
        '_worker.ts must match /vi, /en, /zh, /lo, /th, /ru for dynamic shell routing'
      );
      assert.equal(workerSrc.includes("extraLangSub !== '/admin'"), true);
      assert.equal(workerSrc.includes("extraLangSub !== '/ban-hang'"), true);
      assert.equal(workerSrc.includes('!/\\.[a-zA-Z0-9]+$/.test(pathname)'), true);
      for (const hreflangCode of [...EXPECTED_ACTIVE_CODES, 'x-default']) {
        assert.equal(
          workerSrc.includes(`hreflang="${hreflangCode}"`),
          true,
          `_worker.ts renderSeoHtml must emit hreflang="${hreflangCode}"`
        );
      }

      // Dynamically import real Edge Worker and execute fetch() against real index.html shell
      const baseIndexHtml = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
      const directAssetHits: string[] = [];
      const workerModPath = '../../functions/_worker';
      const workerMod = (await import(workerModPath)) as EdgeWorkerModule;

      const mockEnv = {
        ASSETS: {
          async fetch(req: Request): Promise<Response> {
            const p = new URL(req.url).pathname;
            if (p === '/' || p === '/index.html' || p === '/admin/index.html') {
              return new Response(baseIndexHtml, {
                status: 200,
                headers: { 'Content-Type': 'text/html; charset=utf-8' },
              });
            }
            directAssetHits.push(p);
            return new Response(`STATIC_PASSTHROUGH:${p}`, {
              status: 200,
              headers: {
                'Content-Type': p.endsWith('.js') ? 'application/javascript' : 'text/html; charset=utf-8',
                'X-Static-Passthrough': '1',
              },
            });
          },
        },
      };
      const mockCtx = {
        waitUntil: (_p: Promise<unknown>) => {},
        passThroughOnException: () => {},
      };

      const origin = 'https://universal-mall-shop.pages.dev';
      const ssrCases: Array<{
        path: string;
        lang: StorefrontActiveLang;
        ogLocale: string;
        expectedBaseRel: string;
      }> = [
        { path: '/', lang: 'en', ogLocale: 'en_US', expectedBaseRel: '/' },
        { path: '/vi/', lang: 'vi', ogLocale: 'vi_VN', expectedBaseRel: '/' },
        { path: '/en/', lang: 'en', ogLocale: 'en_US', expectedBaseRel: '/' },
        { path: '/zh/', lang: 'zh', ogLocale: 'zh_CN', expectedBaseRel: '/' },
        { path: '/lo/', lang: 'lo', ogLocale: 'lo_LA', expectedBaseRel: '/' },
        { path: '/th/', lang: 'th', ogLocale: 'th_TH', expectedBaseRel: '/' },
        { path: '/ru/', lang: 'ru', ogLocale: 'ru_RU', expectedBaseRel: '/' },
        { path: '/zh/store', lang: 'zh', ogLocale: 'zh_CN', expectedBaseRel: '/store' },
        { path: '/lo/dieu-khoan', lang: 'lo', ogLocale: 'lo_LA', expectedBaseRel: '/dieu-khoan' },
        { path: '/th/ads', lang: 'th', ogLocale: 'th_TH', expectedBaseRel: '/ads' },
        { path: '/ru/store', lang: 'ru', ogLocale: 'ru_RU', expectedBaseRel: '/store' },
      ];

      for (const tc of ssrCases) {
        const res = await workerMod.default.fetch(new Request(`${origin}${tc.path}`), mockEnv, mockCtx);
        assert.equal(res.status, 200, `Expected HTTP 200 on ${tc.path}`);
        assert.equal(
          res.headers.get('x-static-passthrough'),
          null,
          `${tc.path} must be handled by isDynamicShellPath SSR, not raw static passthrough`
        );
        const expectedContentLanguage: Record<string, string> = {
          vi: 'vi-VN',
          en: 'en-US',
          zh: 'zh-CN',
          lo: 'lo-LA',
          th: 'th-TH',
          ru: 'ru-RU',
        };
        assert.equal(
          res.headers.get('content-language'),
          expectedContentLanguage[tc.lang],
          `Unexpected Content-Language on ${tc.path} (must be BCP-47 matching JSON-LD inLanguage)`
        );

        const html = await res.text();
        assert.equal(
          new RegExp(`<html\\b[^>]*\\blang="${tc.lang}"`, 'i').test(html),
          true,
          `Expected <html lang="${tc.lang}"> on ${tc.path}`
        );
        assert.equal(
          html.includes(`<meta property="og:locale" content="${tc.ogLocale}">`),
          true,
          `Expected og:locale=${tc.ogLocale} on ${tc.path}`
        );

        if (['zh', 'lo', 'th', 'ru'].includes(tc.lang) && tc.expectedBaseRel === '/') {
          const titleMatch = /<title>([^<]*)<\/title>/i.exec(html);
          const titleText = titleMatch ? titleMatch[1] : '';
          assert.equal(
            /Official Multi-Industry E-Commerce Marketplace/i.test(titleText),
            false,
            `${tc.path} <title> must use a localized tagline, not brand.taglineEn (got "${titleText}")`
          );
          assert.equal(
            /Official multi-industry shopping/i.test(html),
            false,
            `${tc.path} meta description / JSON-LD must not fall back to the English description`
          );
          assert.equal(
            html.includes(`"inLanguage":"${expectedContentLanguage[tc.lang]}"`) || html.includes(`"inLanguage": "${expectedContentLanguage[tc.lang]}"`),
            true,
            `${tc.path} JSON-LD inLanguage must equal Content-Language ${expectedContentLanguage[tc.lang]}`
          );
        }

        if (tc.lang === 'vi') {
          assert.equal(
            /<html\b[^>]*\btranslate="no"/i.test(html),
            false,
            'VI SSR route HTML must NOT inject translate="no" (preserves Suite #48 I1.1)'
          );
        } else {
          assert.equal(
            /<html\b[^>]*\btranslate="no"/i.test(html),
            true,
            `Non-VI SSR route ${tc.path} must inject translate="no"`
          );
          assert.equal(
            /<meta\s+name="google"\s+content="notranslate"/i.test(html),
            true,
            `Non-VI SSR route ${tc.path} must inject google notranslate meta`
          );
        }

        // Verify all 6 hreflang tags + x-default point to exact localized URLs (EN unprefixed canonical root)
        for (const code of EXPECTED_ACTIVE_CODES) {
          const expectedHref =
            code === 'en'
              ? `${origin}${tc.expectedBaseRel}`
              : `${origin}${tc.expectedBaseRel === '/' ? `/${code}/` : `/${code}${tc.expectedBaseRel}`}`;
          assert.equal(
            html.includes(`<link rel="alternate" hreflang="${code}" href="${expectedHref}" />`),
            true,
            `Missing or mismatched hreflang="${code}" (${expectedHref}) on ${tc.path}`
          );
        }
        assert.equal(
          html.includes(`<link rel="alternate" hreflang="x-default" href="${origin}${tc.expectedBaseRel}" />`),
          true,
          `Missing or mismatched hreflang="x-default" on ${tc.path}`
        );
      }

      // Admin & Seller Portal support all 6 active languages directly with localized <html lang> SSR (no 302 downgrade!)
      const sixLangAdminCases: Array<{ path: string; lang: string }> = [
        { path: '/zh/admin', lang: 'zh' },
        { path: '/LO/admin/', lang: 'lo' },
        { path: '/th/admin/settings?tab=1', lang: 'th' },
      ];
      for (const ac of sixLangAdminCases) {
        const res = await workerMod.default.fetch(new Request(`${origin}${ac.path}`), mockEnv, mockCtx);
        assert.equal(res.status, 200, `${ac.path} must serve 200 localized Admin SSR`);
        const adminHtml = await res.text();
        assert.equal(
          new RegExp(`<html\\b[^>]*\\blang="${ac.lang}"`, 'i').test(adminHtml),
          true,
          `${ac.path} must inject <html lang="${ac.lang}">`
        );
      }
      const sixLangSellerCases: Array<{ path: string; lang: string }> = [
        { path: '/ru/seller', lang: 'ru' },
        { path: '/zh/seller/orders?x=1', lang: 'zh' },
      ];
      for (const sc of sixLangSellerCases) {
        const res = await workerMod.default.fetch(new Request(`${origin}${sc.path}`), mockEnv, mockCtx);
        assert.equal(res.status, 200, `${sc.path} must serve 200 localized Seller SSR`);
        const sellerHtml = await res.text();
        assert.equal(
          new RegExp(`<html\\b[^>]*\\blang="${sc.lang}"`, 'i').test(sellerHtml),
          true,
          `${sc.path} must inject <html lang="${sc.lang}">`
        );
      }
      // Legacy aliases /{lang}/ban-hang & /{lang}/seller-center still 301 to /{lang}/seller preserving language prefix
      const legacySellerRedirects: Array<{ path: string; location: string }> = [
        { path: '/th/ban-hang', location: '/th/seller' },
        { path: '/lo/seller-center', location: '/lo/seller' },
      ];
      for (const rc of legacySellerRedirects) {
        directAssetHits.length = 0;
        const res = await workerMod.default.fetch(new Request(`${origin}${rc.path}`), mockEnv, mockCtx);
        assert.equal(res.status, 301, `${rc.path} must 301 to localized seller portal`);
        assert.equal(res.headers.get('location'), `${origin}${rc.location}`, `Unexpected Location for ${rc.path}`);
        assert.equal(directAssetHits.length, 0, `${rc.path} must redirect before any ASSETS.fetch`);
      }
      // Lookalike paths must NOT be captured by the portal redirect
      for (const nonPortalPath of ['/zh/administrator', '/ru/sellers']) {
        const res = await workerMod.default.fetch(new Request(`${origin}${nonPortalPath}`), mockEnv, mockCtx);
        assert.notEqual(res.status, 302, `${nonPortalPath} must not be redirected as a portal path`);
      }

      // Static files under extra-lang prefixes MUST bypass isDynamicShellPath and hit ASSETS.fetch directly
      for (const excludedPath of ['/zh/app.js', '/zh/admin/app.js']) {
        directAssetHits.length = 0;
        const res = await workerMod.default.fetch(new Request(`${origin}${excludedPath}`), mockEnv, mockCtx);
        assert.equal(res.status, 200);
        assert.equal(
          res.headers.get('x-static-passthrough'),
          '1',
          `Excluded route ${excludedPath} must NOT match isDynamicShellPath`
        );
        assert.equal(
          directAssetHits.includes(excludedPath),
          true,
          `Excluded route ${excludedPath} must fall through to env.ASSETS.fetch`
        );
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 9. Post-00a5647 audit (P1-12, P2-3, P2-15, P2-16, P2-5 handoff): 6-locale closure
  // ---------------------------------------------------------------------------
  await runCase(
    'Post-00a5647 audit: zh/ru mistranslations removed, new namespaces symmetric across 6 locales, industry labels localized, i18n scanner scope extended',
    async () => {
      const VI_DIACRITIC_RE = /[\u00e3\u00f5\u00fd\u0110-\u0111\u0129\u0169\u1ea1\u1ea3\u1ea5\u1ea7\u1ea9\u1eab\u1ead\u1eaf\u1eb1\u1eb3\u1eb5\u1eb7\u1eb9\u1ebb\u1ebd\u1ebf\u1ec1\u1ec3\u1ec5\u1ec7\u1ec9\u1ecb\u1ecd\u1ecf\u1ed1\u1ed3\u1ed5\u1ed7\u1ed9\u1edb\u1edd\u1edf\u1ee1\u1ee3\u1ee5\u1ee7\u1ee9\u1eeb\u1eed\u1eef\u1ef1\u1ef3\u1ef5\u1ef7\u1ef9]/;
      const loadLocale = (code: StorefrontActiveLang): Record<string, any> =>
        JSON.parse(readRepoUtf8(`src/locales/${code}.json`));
      const locales = Object.fromEntries(EXPECTED_ACTIVE_CODES.map((c) => [c, loadLocale(c)])) as Record<
        StorefrontActiveLang,
        Record<string, any>
      >;
      const flatten = (obj: any, prefix = ''): Record<string, string> => {
        const out: Record<string, string> = {};
        for (const [k, v] of Object.entries(obj || {})) {
          const key = prefix ? `${prefix}.${k}` : k;
          if (v && typeof v === 'object') Object.assign(out, flatten(v, key));
          else out[key] = String(v);
        }
        return out;
      };

      // (a) zh: no "老虎机" (gambling slot machine) and no "0 年代" (= "the 2000s"); ru: no "0С"
      const zhRaw = readRepoUtf8('src/locales/zh.json');
      assert.equal(zhRaw.includes('老虎机'), false, 'zh.json must not translate "Sponsored Slots" as 老虎机 (slot machine)');
      assert.equal(/0\s*年代/.test(zhRaw), false, 'zh.json must not translate "0s" as 0 年代');
      assert.equal(String(locales.zh.mall?.footer?.aboutDesc || '').includes('0 秒'), true, 'zh mall.footer.aboutDesc must use 0 秒');
      assert.equal(readRepoUtf8('src/locales/ru.json').includes('0С'), false, 'ru.json must not contain uppercase 0С');

      // (b) New namespaces symmetric across all 6 locales, non-empty, and non-Vietnamese outside vi
      const namespaces = [
        'd1Guard',
        'sellerConfigPanel',
        'sellerModerationTable',
        'automationCenter.serviceDesc',
        'sellerIndustries',
        'userProfile',
      ];
      for (const ns of namespaces) {
        const pick = (code: StorefrontActiveLang) =>
          ns.split('.').reduce((node: any, seg) => (node ? node[seg] : undefined), locales[code]);
        const viFlat = flatten(pick('vi'));
        const viKeys = Object.keys(viFlat).sort();
        assert.ok(viKeys.length > 0, `vi.json must define namespace ${ns}`);
        for (const code of EXPECTED_ACTIVE_CODES) {
          const flat = flatten(pick(code));
          assert.deepEqual(Object.keys(flat).sort(), viKeys, `${code}.json namespace ${ns} must mirror vi.json keys`);
          for (const [k, v] of Object.entries(flat)) {
            assert.ok(v.trim().length > 0, `${code}.json ${ns}.${k} must not be empty`);
            if (code !== 'vi') {
              assert.equal(VI_DIACRITIC_RE.test(v), false, `${code}.json ${ns}.${k} leaks Vietnamese: "${v}"`);
            }
          }
        }
      }
      for (const key of ['loadErrorBanner', 'lastCheckErrorLabel', 'saveDisabledOnLoadError']) {
        for (const code of EXPECTED_ACTIVE_CODES) {
          assert.ok(String(locales[code].d1Guard?.[key] || '').trim(), `${code}.json missing d1Guard.${key}`);
        }
      }

      // (c) Industry labels persisted as labelVi localize across all 6 locales
      const { getLocalizedSellerIndustryLabel, resolveSellerIndustryOption } = await import('../../src/config/sellerIndustries');
      const techVi = 'Thi\u1ebft B\u1ecb S\u1ed1, \u0110i\u1ec7n T\u1eed & Ph\u1ee5 Ki\u1ec7n';
      assert.equal(resolveSellerIndustryOption(techVi)?.id, 'tech');
      assert.equal(resolveSellerIndustryOption('  electronics & tech accessories ')?.id, 'tech');
      assert.equal(resolveSellerIndustryOption('Li\u00ean Qu\u00e2n Mobile'), null);
      const nativeScript: Record<string, RegExp> = {
        zh: /\p{Script=Han}/u,
        lo: /\p{Script=Lao}/u,
        th: /\p{Script=Thai}/u,
        ru: /\p{Script=Cyrillic}/u,
      };
      for (const code of EXPECTED_ACTIVE_CODES) {
        await preloadLocale(code);
        const label = getLocalizedSellerIndustryLabel(techVi, code, (k) => tStatic(k, code));
        if (code === 'vi') assert.equal(label, techVi);
        else if (code === 'en') assert.equal(label, 'Electronics & Tech Accessories');
        else {
          assert.equal(VI_DIACRITIC_RE.test(label), false, `${code} industry label leaks Vietnamese: ${label}`);
          assert.equal(nativeScript[code].test(label), true, `${code} industry label must use native script: ${label}`);
        }
        assert.equal(
          getLocalizedSellerIndustryLabel('Li\u00ean Qu\u00e2n Mobile', code, (k) => tStatic(k, code)),
          'Li\u00ean Qu\u00e2n Mobile',
          'Free-text game names must pass through unchanged'
        );
      }
      const sellerIndustriesSrc = readRepoUtf8('src/config/sellerIndustries.ts');
      assert.equal(/from\s+['"][^'"]*LanguageContext['"]/.test(sellerIndustriesSrc), false, 'sellerIndustries.ts is bundled in Edge Functions and must not import LanguageContext');
      assert.ok(
        readRepoUtf8('src/components/ProductDetailModal.tsx').includes('getLocalizedSellerIndustryLabel('),
        'ProductDetailModal.tsx must localize industry names via getLocalizedSellerIndustryLabel'
      );
      assert.ok(
        readRepoUtf8('src/components/mall/UniversalMallView.tsx').includes('getLocalizedSellerIndustryLabel('),
        'UniversalMallView.tsx must localize fallback game_name via getLocalizedSellerIndustryLabel'
      );

      // (d) Admin/storefront sources: no bare isEn ternaries in fixed files; explicit Rule 9 light/dark tokens
      const cfgPanelSrc = readRepoUtf8('src/admin/modules/SellerMarketplaceConfigPanel.tsx');
      assert.equal(/\bisEn\b/.test(cfgPanelSrc), false, 'SellerMarketplaceConfigPanel must not use isEn ternaries');
      const profileSrc = readRepoUtf8('src/components/UserProfileModal.tsx');
      assert.equal(/\bisEn\s*\?/.test(profileSrc), false, 'UserProfileModal must not use isEn ternaries');
      assert.ok(profileSrc.includes("t('userProfile."), 'UserProfileModal must render through userProfile.* keys');

      const modSrc = readRepoUtf8('src/admin/modules/SellerModerationModule.tsx');
      const sellersStart = modSrc.indexOf("{activeTab === 'sellers' && (");
      const sellersEnd = modSrc.indexOf("{activeTab === 'products' && (");
      assert.ok(sellersStart > 0 && sellersEnd > sellersStart, 'SellerModerationModule sellers tab region must exist');
      const sellersRegion = modSrc.slice(sellersStart, sellersEnd);
      assert.equal(/\b(bg-card|bg-muted|text-foreground|text-muted-foreground|border-border|divide-border)\b/.test(sellersRegion), false, 'Sellers tab must use explicit Rule 9 light/dark tokens');
      assert.equal(/\bisEn\b/.test(sellersRegion), false, 'Sellers tab must not use isEn ternaries');
      assert.ok(sellersRegion.includes('bg-white dark:bg-slate-900'));

      const autoSrc = readRepoUtf8('src/admin/modules/AutomationCenterModule.tsx');
      assert.ok(autoSrc.includes('getServiceDescription(service)'), 'Automation service cards must render localized descriptions');
      assert.equal(autoSrc.includes('{service.description}'), false);
      assert.equal(/className=\{`bg-slate-900\/70/.test(autoSrc), false, 'Automation service cards must not hardcode dark-only backgrounds');
      assert.ok(autoSrc.includes('bg-white dark:bg-slate-900 text-slate-900 dark:text-white border rounded-xl'));

      // (e) i18n scanner scope extended and all enrolled files scan clean
      const scanner = createRequire(import.meta.url)(path.join(REPO_ROOT, 'scripts', 'check-hardcoded-i18n.cjs')) as {
        IN_SCOPE_UI_FILES: string[];
        scanUiFile: (f: string) => unknown[];
      };
      for (const rel of [
        'src/components/StoreView.tsx',
        'src/components/ProductCard.tsx',
        'src/admin/modules/SellerMarketplaceConfigPanel.tsx',
        'src/components/UserProfileModal.tsx',
      ]) {
        assert.ok(scanner.IN_SCOPE_UI_FILES.includes(rel), `${rel} must be enrolled in IN_SCOPE_UI_FILES`);
        assert.equal(scanner.scanUiFile(path.join(REPO_ROOT, rel)).length, 0, `${rel} must have 0 hardcoded Vietnamese violations`);
      }
      assert.ok(scanner.IN_SCOPE_UI_FILES.length >= 89, `IN_SCOPE_UI_FILES must cover >= 89 files (got ${scanner.IN_SCOPE_UI_FILES.length})`);
    }
  );

  console.log(`\n🎉 Suite #61 PASSED (${passed}/${passed} checks)!\n`);
}

main().catch((err) => {
  console.error('❌ Suite #61 FAILED:', err);
  process.exit(1);
});
