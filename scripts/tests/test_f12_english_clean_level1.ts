import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  containsVietnameseDiacritics,
  isVerifiedAdminBilingualScope,
  resolvePublicApiLang,
  sanitizeMarketingConfigForNonVi,
  sanitizePublicCmsContentForNonVi,
  stripViFieldsDeep,
} from '../../functions/services/f12_locale_filter_service';
import {
  BRAND_IDENTITY_SETTING_KEY,
  buildDynamicManifestJson,
  invalidateBrandIdentityCache,
  normalizeBrandIdentity,
  serializeBrandForInlineScript,
} from '../../functions/services/brand_service';
import { onRequestGet as brandGet } from '../../functions/api/brand';
import { onRequestGet as homepageSectionsGet } from '../../functions/api/homepage-sections';
import { onRequestGet as syncLiteGet, resetSyncLiteInFlightForTests } from '../../functions/api/sync-lite';
import { onRequestGet as legalTermsConfigGet } from '../../functions/api/legal/terms-config';
import { handleAgentProtocolRoutes } from '../../functions/routes/agent_protocol_routes';
import { extractStoreSlugFromUrl, resolvePathForMallSubView } from '../../src/utils/appRoutingHelpers';
import { formatRelativeDate } from '../../src/utils/textUtils';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

let passed = 0;
async function runTest(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

const VI_SAMPLE_TAGLINE = 'S\u00e0n Th\u01b0\u01a1ng M\u1ea1i \u0110i\u1ec7n T\u1eed \u0110a Ng\u00e0nh Ch\u00ednh H\u00e3ng';
const VI_SAMPLE_LEGAL_TITLE = 'Ch\u00ednh S\u00e1ch B\u1ea3o M\u1eadt Quy\u1ec1n Ri\u00eang T\u01b0';
const VI_SAMPLE_ENTITY = 'C\u00f4ng ty M\u1eabu Vi\u1ec7t Nam';

async function main() {
  console.log('\n=== Suite #136: F12 English-Clean Level 1 (Zero VI Leaks on Default Routes, 6 Languages Intact) ===\n');

  await runTest('T1: f12_locale_filter_service resolves lang, strips *_vi/*Vi recursively, sanitizes CMS & fails closed on forged admin scope', async () => {
    assert.equal(resolvePublicApiLang(new Request('https://example.com/api/sync-lite')), 'en');
    assert.equal(resolvePublicApiLang(new Request('https://example.com/api/sync-lite?lang=en')), 'en');
    assert.equal(resolvePublicApiLang(new Request('https://example.com/api/sync-lite?lang=th')), 'en');
    assert.equal(resolvePublicApiLang(new Request('https://example.com/api/sync-lite?lang=vi')), 'vi');
    assert.equal(resolvePublicApiLang(new Request('https://example.com/api/sync-lite?lang=vi-VN')), 'vi');

    const stripped = stripViFieldsDeep({
      id: 'sec_1',
      title_en: 'Featured',
      title_vi: VI_SAMPLE_TAGLINE,
      descriptionVi: VI_SAMPLE_LEGAL_TITLE,
      nested: [{ nameEn: 'Ok', nameVi: VI_SAMPLE_ENTITY, badge_vi: 'M\u1edbi' }],
    }) as any;
    assert.equal(stripped.title_en, 'Featured');
    assert.equal(stripped.title_vi, undefined);
    assert.equal(stripped.descriptionVi, undefined);
    assert.equal(stripped.nested[0].nameEn, 'Ok');
    assert.equal(stripped.nested[0].nameVi, undefined);
    assert.equal(stripped.nested[0].badge_vi, undefined);

    const cmsClean = sanitizePublicCmsContentForNonVi([
      {
        key: 'privacy_policy',
        title: VI_SAMPLE_LEGAL_TITLE,
        content: VI_SAMPLE_TAGLINE,
        extraData: { legalEntityNameVi: VI_SAMPLE_ENTITY, legalEntityNameEn: 'Global Corp' },
      },
    ]);
    assert.equal(cmsClean[0].title, '');
    assert.equal(cmsClean[0].content, '');
    assert.equal(cmsClean[0].extraData.legalEntityNameVi, undefined);
    assert.equal(cmsClean[0].extraData.legalEntityNameEn, 'Global Corp');

    const mktClean = sanitizeMarketingConfigForNonVi({
      enabled: true,
      bannerVi: VI_SAMPLE_TAGLINE,
      customMessages: [VI_SAMPLE_TAGLINE, 'New verified offer available'],
      virtualAccounts: [VI_SAMPLE_ENTITY],
    });
    assert.equal(mktClean.bannerVi, undefined);
    assert.deepEqual(mktClean.customMessages, ['New verified offer available']);
    assert.equal(containsVietnameseDiacritics(JSON.stringify(mktClean.virtualAccounts)), false);

    const { db } = createProdSchemaD1Harness();
    const forgedAdmin = await isVerifiedAdminBilingualScope(
      new Request('https://example.com/api/sync-lite?scope=admin'),
      { DB: db, ADMIN_API_KEY: 'super_secret_admin_key_1234567890' }
    );
    assert.equal(forgedAdmin, false, 'Unauthenticated ?scope=admin must fail closed');
  });

  await runTest('T2: serializeBrandForInlineScript & buildDynamicManifestJson emit zero Vietnamese by default while supporting VI SSR', () => {
    const brand = normalizeBrandIdentity({
      brandName: 'Pine Universal Mall',
      shortName: 'Pine Mall',
      taglineVi: VI_SAMPLE_TAGLINE,
      taglineEn: 'Official Multi-Industry E-Commerce Marketplace',
    });

    const manifest = buildDynamicManifestJson(brand);
    const manifestJson = JSON.stringify(manifest);
    assert.equal(containsVietnameseDiacritics(manifestJson), false, 'manifest.json must contain zero Vietnamese diacritics');
    assert.ok(manifest.name.includes('Official Multi-Industry E-Commerce Marketplace'));

    const defaultInline = serializeBrandForInlineScript(brand);
    assert.equal(containsVietnameseDiacritics(defaultInline), false, 'Default inline brand payload must have zero VI diacritics');
    assert.ok(!defaultInline.includes('taglineVi'), 'Default inline brand payload must omit taglineVi');

    const viInline = serializeBrandForInlineScript(brand, { includeVi: true });
    assert.ok(viInline.includes('taglineVi'), 'VI SSR inline brand payload must keep taglineVi');
    assert.equal(containsVietnameseDiacritics(viInline), true, 'VI SSR inline brand payload must preserve Vietnamese tagline');
  });

  await runTest('T3: Public APIs (/api/brand, /api/homepage-sections, /api/sync-lite, /api/legal/terms-config) strip VI by default & serve full VI on ?lang=vi', async () => {
    invalidateBrandIdentityCache();
    (globalThis as any).__wcg_sync_lite_cache = null;
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    resetSyncLiteInFlightForTests(db);

    const nowIso = new Date().toISOString();
    const upsertSetting = sqlite.prepare(
      'INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)'
    );
    upsertSetting.run(
      BRAND_IDENTITY_SETTING_KEY,
      JSON.stringify({
        brandName: 'Pine Universal Mall',
        taglineVi: VI_SAMPLE_TAGLINE,
        taglineEn: 'Official Multi-Industry E-Commerce Marketplace',
      }),
      nowIso
    );
    upsertSetting.run(
      'wcg_admin_content_v4',
      JSON.stringify([
        {
          key: 'terms_of_service',
          title: VI_SAMPLE_LEGAL_TITLE,
          content: VI_SAMPLE_TAGLINE,
          extraData: {
            version: 'v3.0',
            legalEntityNameVi: VI_SAMPLE_ENTITY,
            legalEntityNameEn: 'Global Operator Ltd.',
            customNoticeVi: VI_SAMPLE_TAGLINE,
            customNoticeEn: 'Global Terms Active',
          },
        },
      ]),
      nowIso
    );
    upsertSetting.run(
      'homepage_sections',
      JSON.stringify([
        {
          id: 'hero_slider',
          enabled: true,
          order: 1,
          title_vi: VI_SAMPLE_TAGLINE,
          title_en: 'Hero Showcase',
          description_vi: VI_SAMPLE_LEGAL_TITLE,
          description_en: 'Global Showcase',
        },
      ]),
      nowIso
    );

    const env: any = { DB: db, ADMIN_API_KEY: 'test_admin_secret_f12_level1_suite_136' };
    const noopWaitUntil = (_p: Promise<any>) => {};

    // 1) /api/brand
    const brandEnRes = await brandGet({ request: new Request('https://universal-mall-shop.pages.dev/api/brand'), env } as any);
    assert.equal(brandEnRes.status, 200);
    const brandEnText = await brandEnRes.text();
    assert.equal(containsVietnameseDiacritics(brandEnText), false, '/api/brand default must have 0 VI diacritics');
    assert.ok(!brandEnText.includes('taglineVi'), '/api/brand default must omit taglineVi');

    const brandViRes = await brandGet({ request: new Request('https://universal-mall-shop.pages.dev/api/brand?lang=vi'), env } as any);
    assert.equal(brandViRes.status, 200);
    const brandViJson: any = await brandViRes.json();
    assert.equal(brandViJson.brand.taglineVi, VI_SAMPLE_TAGLINE);
    assert.notEqual(brandEnRes.headers.get('ETag'), brandViRes.headers.get('ETag'), '/api/brand EN and VI ETags must differ');

    // 2) /api/homepage-sections
    const secEnRes = await homepageSectionsGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/homepage-sections'),
      env,
      waitUntil: noopWaitUntil,
    } as any);
    assert.equal(secEnRes.status, 200);
    const secEnText = await secEnRes.text();
    assert.equal(containsVietnameseDiacritics(secEnText), false, '/api/homepage-sections default must have 0 VI diacritics');
    assert.ok(!secEnText.includes('title_vi') && !secEnText.includes('nameVi'), '/api/homepage-sections default must omit *_vi/*Vi keys');

    const secViRes = await homepageSectionsGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/homepage-sections?lang=vi'),
      env,
      waitUntil: noopWaitUntil,
    } as any);
    assert.equal(secViRes.status, 200);
    const secViText = await secViRes.text();
    assert.ok(secViText.includes('nameVi') && secViText.includes('descriptionVi'), '/api/homepage-sections?lang=vi must preserve nameVi and descriptionVi');
    assert.notEqual(secEnRes.headers.get('ETag'), secViRes.headers.get('ETag'));

    // 3) /api/sync-lite (verify isolate cache isolation between EN and VI)
    const syncEnRes = await syncLiteGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/sync-lite'),
      env,
      waitUntil: noopWaitUntil,
    } as any);
    assert.equal(syncEnRes.status, 200);
    const syncEnText = await syncEnRes.text();
    assert.equal(containsVietnameseDiacritics(syncEnText), false, '/api/sync-lite default must have 0 VI diacritics');
    assert.ok(!syncEnText.includes('taglineVi') && !syncEnText.includes('legalEntityNameVi'), '/api/sync-lite default must omit VI fields');

    const syncViRes = await syncLiteGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/sync-lite?lang=vi'),
      env,
      waitUntil: noopWaitUntil,
    } as any);
    assert.equal(syncViRes.status, 200);
    const syncViJson: any = await syncViRes.json();
    assert.equal(syncViJson.brandIdentity.taglineVi, VI_SAMPLE_TAGLINE);
    assert.notEqual(syncEnRes.headers.get('ETag'), syncViRes.headers.get('ETag'));

    // Second EN call hits isolate cache and stays strictly English-clean
    const syncEnCachedRes = await syncLiteGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/sync-lite'),
      env,
      waitUntil: noopWaitUntil,
    } as any);
    const syncEnCachedText = await syncEnCachedRes.text();
    assert.equal(containsVietnameseDiacritics(syncEnCachedText), false, 'Cached /api/sync-lite EN must never be poisoned by VI bucket');

    // 4) /api/legal/terms-config
    const legalEnRes = await legalTermsConfigGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/legal/terms-config?doc=terms'),
      env,
    } as any);
    const legalEnText = await legalEnRes.text();
    assert.equal(containsVietnameseDiacritics(legalEnText), false, '/api/legal/terms-config default must have 0 VI diacritics');
    assert.ok(!legalEnText.includes('legalEntityNameVi') && !legalEnText.includes('customNoticeVi'));

    const legalViRes = await legalTermsConfigGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/legal/terms-config?doc=terms&lang=vi'),
      env,
    } as any);
    const legalViJson: any = await legalViRes.json();
    assert.equal(legalViJson.data.legalEntityNameVi, VI_SAMPLE_ENTITY);
  });

  await runTest('T4: Wave 1 compiled-escape audit (CSS/JS source free of VI escape leaks & Intl.RelativeTimeFormat works)', () => {
    const cssSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/index.css'), 'utf8');
    assert.ok(!cssSrc.includes('\\000110') && !cssSrc.includes('\\001ea3') && !cssSrc.includes('\\000103'), 'src/index.css must not contain Vietnamese CSS escapes');

    const textUtilsSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/utils/textUtils.ts'), 'utf8');
    assert.ok(!textUtilsSrc.includes('V\\u1eeba') && textUtilsSrc.includes('Intl.RelativeTimeFormat'), 'textUtils.ts must use Intl.RelativeTimeFormat instead of escaped VI literals');
    const relEn = formatRelativeDate(null, 'en');
    const relVi = formatRelativeDate(null, 'vi');
    assert.ok(relEn.length > 0 && relVi.length > 0, 'formatRelativeDate must format both en and vi cleanly');

    const floatingSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/FloatingAnnouncement.tsx'), 'utf8');
    assert.ok(!floatingSrc.includes('S\\u1ed1 d\\u01b0'), 'FloatingAnnouncement must not embed Vietnamese unicode escapes');

    const guideBannerSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/GuideLinksBanner.tsx'), 'utf8');
    assert.ok(!guideBannerSrc.includes('t\\u1ea1i \\u0111\\u00e2y'), 'GuideLinksBanner must not hardcode escaped VI fallback');

    const fpSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/modules/FirstPurchaseModule.tsx'), 'utf8');
    assert.ok(!fpSrc.includes('&#7896;'), 'FirstPurchaseModule must not embed Vietnamese HTML numeric entities');
  });

  await runTest('T5: Wave 3 English canonical slugs, SEO robots/llms, backward-compat VI aliases & line ceilings', async () => {
    const robotsTxt = fs.readFileSync(path.join(REPO_ROOT, 'public/robots.txt'), 'utf8');
    assert.ok(!robotsTxt.includes('/vi/huong-dan') && !robotsTxt.includes('/vi/tinh-nang-san'));
    assert.ok(robotsTxt.includes('Allow: /guide') && robotsTxt.includes('Allow: /features'));

    // Routing helpers emit English canonical slugs for non-VI, VI slugs for vi, and parse both /shop/ & /gian-hang/
    assert.equal(extractStoreSlugFromUrl('/shop/pine-store'), 'pine-store');
    assert.equal(extractStoreSlugFromUrl('/en/shop/pine-store/'), 'pine-store');
    assert.equal(extractStoreSlugFromUrl('/vi/gian-hang/pine-store/'), 'pine-store');
    assert.equal(resolvePathForMallSubView('terms', 'en', ''), '/terms');
    assert.equal(resolvePathForMallSubView('privacy', 'en', ''), '/privacy');
    assert.equal(resolvePathForMallSubView('support', 'en', ''), '/support');
    assert.equal(resolvePathForMallSubView('seller-rules', 'en', ''), '/rules');
    assert.equal(resolvePathForMallSubView('missions', 'en', ''), '/missions');
    assert.equal(resolvePathForMallSubView('deal-hunter', 'en', ''), '/deals');
    assert.equal(resolvePathForMallSubView('policy-pricing', 'en', ''), '/pricing-policy');
    assert.equal(resolvePathForMallSubView('store-detail', 'en', 'alpha-shop'), '/shop/alpha-shop');
    assert.equal(resolvePathForMallSubView('terms', 'vi', ''), '/vi/dieu-khoan');
    assert.equal(resolvePathForMallSubView('store-detail', 'vi', 'alpha-shop'), '/vi/gian-hang/alpha-shop');

    // Agent protocol /llms.txt uses English /shop/:slug & /features while legacy /gian-hang/:slug/llms.txt still returns 200
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    const nowIso = new Date().toISOString();
    sqlite
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, reputation_score, mcp_eligible, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'ACTIVE', 92, 1, ?, ?)`
      )
      .run('seller_f12_test', 'usr_f12_test', 'Alpha Global Shop', 'alpha-global-shop', nowIso, nowIso);

    const env: any = { DB: db };
    const noopCtx: any = { waitUntil: (_p: Promise<any>) => {}, passThroughOnException: () => {} };
    const rootLlmsUrl = new URL('https://universal-mall-shop.pages.dev/llms.txt');
    const rootLlmsRes = await handleAgentProtocolRoutes({
      request: new Request(rootLlmsUrl.toString()),
      env,
      ctx: noopCtx,
      url: rootLlmsUrl,
      pathname: '/llms.txt',
      method: 'GET',
    } as any);
    assert.ok(rootLlmsRes && rootLlmsRes.status === 200);
    const rootLlmsBody = await rootLlmsRes!.text();
    assert.ok(!rootLlmsBody.includes('/vi/tinh-nang-san') && !rootLlmsBody.includes('/gian-hang/'), '/llms.txt must use English /shop/:slug & /features');
    assert.ok(rootLlmsBody.includes('/shop/alpha-global-shop/llms.txt'));

    for (const aliasPath of ['/shop/alpha-global-shop/llms.txt', '/gian-hang/alpha-global-shop/llms.txt', '/stores/alpha-global-shop/llms.txt']) {
      const aliasUrl = new URL(`https://universal-mall-shop.pages.dev${aliasPath}`);
      const r = await handleAgentProtocolRoutes({
        request: new Request(aliasUrl.toString()),
        env,
        ctx: noopCtx,
        url: aliasUrl,
        pathname: aliasPath,
        method: 'GET',
      } as any);
      assert.ok(r && r.status === 200, `${aliasPath} must resolve with HTTP 200`);
    }

    // Structural ceilings preserved
    const appLines = fs.readFileSync(path.join(REPO_ROOT, 'src/App.tsx'), 'utf8').replace(/\r?\n$/, '').split(/\r?\n/).length;
    const workerLines = fs.readFileSync(path.join(REPO_ROOT, 'functions/_worker.ts'), 'utf8').replace(/\r?\n$/, '').split(/\r?\n/).length;
    assert.ok(appLines <= 1350, `src/App.tsx lines=${appLines} must stay <= 1350`);
    assert.ok(workerLines <= 3200, `functions/_worker.ts lines=${workerLines} must stay <= 3200`);
  });

  console.log(`\nALL ${passed}/5 F12 ENGLISH-CLEAN LEVEL 1 TESTS PASSED!\n`);
}

main().catch((err) => {
  console.error('Suite #136 failed:', err);
  process.exit(1);
});
