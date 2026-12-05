/**
 * Automated Verification Suite for Vietnam MOIT E-Commerce Compliance,
 * Legal Entity SSOT Parity, 6 Independent Policy Pages & Anti-Fake MOIT Badge Guard.
 *
 * Run: npm run test:moit-policies
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  ALL_COMMERCE_POLICY_TYPES,
  buildCommercePolicyDocument,
  buildCommercePolicyOfflineHtml,
  COMMERCE_POLICIES_CATALOG,
} from '../../src/data/commercePoliciesData';
import type { LegalBrandVars } from '../../src/data/legalTypes';
import {
  DEFAULT_BRAND_IDENTITY as SERVER_DEFAULT_BRAND,
  isValidMoitVerificationUrl as serverIsValidMoitUrl,
  normalizeBrandIdentity as serverNormalizeBrand,
  shouldRenderMoitBadge as serverShouldRenderMoit,
} from '../../functions/services/brand_service';
import {
  DEFAULT_BRAND_IDENTITY as CLIENT_DEFAULT_BRAND,
  formatMoitFilingCopyText,
  isValidMoitVerificationUrl as clientIsValidMoitUrl,
  normalizeBrandIdentityClient,
  shouldRenderMoitBadge as clientShouldRenderMoit,
} from '../../src/utils/brandRuntime';
import { onRequestGet as legalConfigGet } from '../../functions/api/legal/terms-config';
import { onRequestPost as legalAcceptancePost } from '../../functions/api/legal/terms-acceptance';
import { createSignedToken } from '../../functions/services/auth_service';

const REPO_ROOT = path.resolve(process.cwd());

function createMockD1(sqlite: DatabaseSync) {
  return {
    prepare(sql: string) {
      const bound: any[] = [];
      const stmtApi = {
        bind(...args: any[]) {
          bound.push(...args);
          return stmtApi;
        },
        async first<T = any>(): Promise<T | null> {
          const row = sqlite.prepare(sql).get(...bound);
          return (row as T) ?? null;
        },
        async all<T = any>(): Promise<{ results: T[] }> {
          const rows = sqlite.prepare(sql).all(...bound);
          return { results: rows as T[] };
        },
        async run() {
          const info = sqlite.prepare(sql).run(...bound);
          return { success: true, meta: { changes: Number(info.changes || 0) } };
        },
      };
      return stmtApi;
    },
  } as unknown as D1Database;
}

const SAMPLE_SSOT_VARS: LegalBrandVars = {
  brandName: 'Pine Universal Mall',
  coreUnitName: 'Core',
  hotline: '0900.000.001',
  supportEmail: 'legal.sample@example.com',
  zaloUrl: 'https://zalo.me/0900000001',
  telegramUrl: 'https://t.me/example',
  siteUrl: 'https://universal-mall-shop.pages.dev',
  legalEntityName: 'CONG TY TNHH MAU UNIVERSAL MALL',
  taxCode: '0109999999',
  businessLicenseIssuer: 'So KH&DT TP. Ho Chi Minh',
  businessLicenseDate: '05/12/2026',
  legalAddress: '123 Duong Mau, Quan 1, TP. Ho Chi Minh',
  legalRepresentative: 'Nguyen Van Mau',
};

const FORBIDDEN_BRAND_STRINGS = [
  'gcmmo',
  'ví gc',
  'gc wallet',
  'gc work',
  'codegame.shop',
  'codegame.store',
  'webcodegame',
];

let passed = 0;
async function runTest(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ✅ ${name}`);
}

async function main() {
  console.log('\n=== MOIT Compliance, Legal SSOT, 6 Independent Policy Pages & Anti-Fake Logo Guard Suite ===\n');

  await runTest('T1: All 5 new Commerce Policies VI/EN symmetry, real Universal Mall specs & SSOT offline HTML', () => {
    assert.equal(ALL_COMMERCE_POLICY_TYPES.length, 5);

    for (const policyType of ALL_COMMERCE_POLICY_TYPES) {
      const viDoc = buildCommercePolicyDocument(policyType, 'vi', SAMPLE_SSOT_VARS);
      const enDoc = buildCommercePolicyDocument(policyType, 'en', SAMPLE_SSOT_VARS);
      const spec = COMMERCE_POLICIES_CATALOG[policyType];

      assert.equal(viDoc.articles.length, enDoc.articles.length, `Article count mismatch in ${policyType}`);
      assert.ok(viDoc.articles.length >= 4, `${policyType} must have >= 4 articles`);
      assert.equal(viDoc.importantNotes.length, enDoc.importantNotes.length);
      assert.equal(viDoc.faqs.length, enDoc.faqs.length);

      for (let i = 0; i < viDoc.articles.length; i++) {
        assert.equal(viDoc.articles[i].id, enDoc.articles[i].id);
        assert.equal(viDoc.articles[i].clauses.length, enDoc.articles[i].clauses.length);
        assert.ok(viDoc.articles[i].clauses.length >= 2);
      }

      const serialized = JSON.stringify({ viDoc, enDoc });
      const lower = serialized.toLowerCase();
      for (const forbidden of FORBIDDEN_BRAND_STRINGS) {
        assert.ok(!lower.includes(forbidden), `Forbidden reference "${forbidden}" in ${policyType}`);
      }
      assert.ok(!serialized.includes('{brandName}') && !serialized.includes('{coreUnitName}'));
      assert.equal(viDoc.legalEntityName, SAMPLE_SSOT_VARS.legalEntityName);
      assert.equal(viDoc.taxCode, SAMPLE_SSOT_VARS.taxCode);
      assert.equal(viDoc.legalEntityAddress, SAMPLE_SSOT_VARS.legalAddress);

      const offlineVi = buildCommercePolicyOfflineHtml(policyType, 'vi', viDoc, {
        ...SAMPLE_SSOT_VARS,
        legalEntityName: 'CONG TY <script>alert(1)</script> MAU',
      });
      assert.ok(!offlineVi.includes('<script>alert(1)</script>'), `XSS not escaped in ${policyType}`);
      assert.ok(offlineVi.includes(spec.canonicalPathVi));
      assert.ok(offlineVi.includes(SAMPLE_SSOT_VARS.taxCode!));
      assert.ok(offlineVi.includes(SAMPLE_SSOT_VARS.legalAddress!));
      assert.ok(offlineVi.includes(SAMPLE_SSOT_VARS.hotline));
      assert.ok(offlineVi.includes(SAMPLE_SSOT_VARS.supportEmail));
    }
  });

  await runTest('T2: Legal Entity SSOT defaults stay empty (never fabricated) & server/client normalize + filing copy parity', () => {
    assert.equal(SERVER_DEFAULT_BRAND.legalEntityName, '');
    assert.equal(SERVER_DEFAULT_BRAND.taxCode, '');
    assert.equal(SERVER_DEFAULT_BRAND.legalAddress, '');
    assert.equal(SERVER_DEFAULT_BRAND.moitStatus, 'NONE');
    assert.equal(CLIENT_DEFAULT_BRAND.legalEntityName, '');
    assert.equal(CLIENT_DEFAULT_BRAND.taxCode, '');
    assert.equal(CLIENT_DEFAULT_BRAND.legalAddress, '');
    assert.equal(CLIENT_DEFAULT_BRAND.moitStatus, 'NONE');

    const rawInput = {
      brandName: 'Pine Universal Mall',
      legalEntityName: '  CONG TY TNHH DEMO <b>1</b>  ',
      taxCode: '0101234567',
      businessLicenseIssuer: 'So KH&DT Ha Noi',
      businessLicenseDate: '05/12/2026',
      legalAddress: '100 Duong Demo, Ha Noi',
      legalRepresentative: 'Tran Van Demo',
      supportHotline: '0900.000.001',
      supportEmail: 'demo@example.com',
    };

    const serverNorm = serverNormalizeBrand(rawInput);
    const clientNorm = normalizeBrandIdentityClient(rawInput);

    assert.equal(serverNorm.legalEntityName, clientNorm.legalEntityName);
    assert.equal(serverNorm.taxCode, clientNorm.taxCode);
    assert.equal(serverNorm.legalAddress, clientNorm.legalAddress);
    assert.equal(serverNorm.businessLicenseIssuer, clientNorm.businessLicenseIssuer);
    assert.equal(serverNorm.businessLicenseDate, clientNorm.businessLicenseDate);
    assert.equal(serverNorm.legalRepresentative, clientNorm.legalRepresentative);
    assert.ok(!serverNorm.legalEntityName.includes('<'));

    const filingCopy = formatMoitFilingCopyText(clientNorm);
    assert.ok(filingCopy.includes(clientNorm.legalEntityName));
    assert.ok(filingCopy.includes(clientNorm.taxCode));
    assert.ok(filingCopy.includes(clientNorm.legalAddress));
    assert.ok(filingCopy.includes(clientNorm.supportHotline));
    assert.ok(filingCopy.includes(clientNorm.supportEmail));
  });

  await runTest('T3: Strict Anti-Fake MOIT Badge Guard (fail-closed + zero unofficial BCT assets in repo)', () => {
    // 1. Default config MUST NOT render any MOIT badge
    assert.equal(serverShouldRenderMoit(SERVER_DEFAULT_BRAND), false);
    assert.equal(clientShouldRenderMoit(CLIENT_DEFAULT_BRAND), false);

    // 2. Accepts official online.gov.vn (https/http) and rejects spoofed/non-MOIT/unsafe URLs
    assert.equal(serverIsValidMoitUrl('https://online.gov.vn/Home/WebDetails/12345'), true);
    assert.equal(clientIsValidMoitUrl('https://www.online.gov.vn/Home/WebDetails/12345'), true);
    assert.equal(serverIsValidMoitUrl('http://online.gov.vn/Home/WebDetails/12345'), true);
    assert.equal(serverIsValidMoitUrl('ftp://online.gov.vn/Home/WebDetails/12345'), false);
    assert.equal(serverIsValidMoitUrl('https://fake-online.gov.vn.evil.com/badge'), false);
    assert.equal(clientIsValidMoitUrl('https://example.com/online.gov.vn'), false);
    assert.equal(clientIsValidMoitUrl('javascript:alert(1)'), false);

    // 3. Rejects inline SVG / fake self-drawn logo even when status is NOTIFIED
    const svgAttempt = serverNormalizeBrand({
      moitStatus: 'NOTIFIED',
      moitVerificationUrl: 'https://online.gov.vn/Home/WebDetails/99999',
      moitBadgeImageUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    });
    assert.equal(svgAttempt.moitBadgeImageUrl, '');
    assert.equal(serverShouldRenderMoit(svgAttempt), false);
    assert.equal(clientShouldRenderMoit(svgAttempt), false);

    // 4. Rejects missing verification URL when NOTIFIED
    const noUrlAttempt = normalizeBrandIdentityClient({
      moitStatus: 'NOTIFIED',
      moitVerificationUrl: 'https://evil.example.com/fake',
      moitBadgeImageUrl: '/api/homepage-images/official-bct.webp',
    });
    assert.equal(noUrlAttempt.moitVerificationUrl, '');
    assert.equal(clientShouldRenderMoit(noUrlAttempt), false);

    // 5. Accepts ONLY when ALL 3 fail-closed conditions pass
    const validOfficial = serverNormalizeBrand({
      moitStatus: 'REGISTERED',
      moitVerificationUrl: 'https://online.gov.vn/Home/WebDetails/54321',
      moitBadgeImageUrl: '/api/homepage-images/official-moit-registered.webp',
    });
    assert.equal(serverShouldRenderMoit(validOfficial), true);
    assert.equal(clientShouldRenderMoit(validOfficial), true);

    // 6. Verify public/ has ZERO fake BCT logo files
    const publicFiles = fs.readdirSync(path.join(REPO_ROOT, 'public'));
    for (const f of publicFiles) {
      const lower = f.toLowerCase();
      assert.ok(
        !lower.includes('bocongthuong') && !lower.includes('salenoti') && !lower.includes('dathongbao') && !lower.includes('dadangky'),
        `Found forbidden unofficial MOIT asset in public/: ${f}`
      );
    }
  });

  await runTest('T4: vi.json & en.json exact key parity for legalIdentity, commercePolicies, brandIdentity & mall.footer', () => {
    const viJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/locales/vi.json'), 'utf8'));
    const enJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/locales/en.json'), 'utf8'));

    const groups: Array<[string, any, any]> = [
      ['legalIdentity', viJson.legalIdentity, enJson.legalIdentity],
      ['commercePolicies', viJson.commercePolicies, enJson.commercePolicies],
      ['brandIdentity', viJson.brandIdentity, enJson.brandIdentity],
      ['mall.footer', viJson.mall.footer, enJson.mall.footer],
    ];

    for (const [label, viObj, enObj] of groups) {
      assert.ok(viObj && typeof viObj === 'object', `Missing vi ${label}`);
      assert.ok(enObj && typeof enObj === 'object', `Missing en ${label}`);
      assert.deepEqual(Object.keys(viObj).sort(), Object.keys(enObj).sort(), `Locale mismatch in ${label}`);
      for (const k of Object.keys(viObj)) {
        assert.ok(String(viObj[k]).trim().length > 0, `Empty vi ${label}.${k}`);
        assert.ok(String(enObj[k]).trim().length > 0, `Empty en ${label}.${k}`);
      }
    }
  });

  await runTest('T5: Legal APIs (terms-config & terms-acceptance) support all 5 new MOIT policy types', async () => {
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec(`
      CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE members (
        id TEXT PRIMARY KEY,
        username TEXT,
        display_name TEXT,
        email TEXT,
        role TEXT,
        status TEXT,
        session_token TEXT,
        balance REAL DEFAULT 0
      );
      CREATE TABLE security_logs (
        id TEXT PRIMARY KEY,
        actor_name TEXT,
        actor_email TEXT,
        action TEXT,
        target_id TEXT,
        ip_address TEXT,
        severity TEXT,
        details TEXT,
        created_at TEXT
      );
    `);

    const jwtSecret = 'test_moit_policy_acceptance_secret_32bytes';
    const token = await createSignedToken(
      { userId: 'usr_moit_1', role: 'USER', email: 'buyer.moit@example.com' },
      jwtSecret
    );
    sqlite
      .prepare("INSERT INTO members (id, username, display_name, email, role, status, session_token) VALUES (?, ?, ?, ?, 'USER', 'ACTIVE', ?)")
      .run('usr_moit_1', 'moitbuyer', 'MOIT Buyer', 'buyer.moit@example.com', token);

    const db = createMockD1(sqlite);

    const expectedActions: Record<string, string> = {
      pricing: 'PRICING_POLICY_ACCEPTED',
      payment: 'PAYMENT_POLICY_ACCEPTED',
      delivery_refund: 'DELIVERY_REFUND_POLICY_ACCEPTED',
      complaint: 'COMPLAINT_POLICY_ACCEPTED',
      service_restrictions: 'SERVICE_RESTRICTIONS_ACCEPTED',
    };

    for (const docType of ALL_COMMERCE_POLICY_TYPES) {
      const cfgRes = await legalConfigGet({
        request: new Request(`https://universal-mall-shop.pages.dev/api/legal/terms-config?doc=${docType}`),
        env: { DB: db },
      } as any);
      assert.equal(cfgRes.status, 200);
      const cfgBody: any = await cfgRes.json();
      assert.equal(cfgBody.success, true);
      assert.equal(cfgBody.doc, docType);

      const accRes = await legalAcceptancePost({
        request: new Request('https://universal-mall-shop.pages.dev/api/legal/terms-acceptance', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ doc_type: docType, version: 'v2.0', lang: 'vi' }),
        }),
        env: { DB: db, JWT_SECRET: jwtSecret },
      } as any);
      assert.equal(accRes.status, 200);
      const accBody: any = await accRes.json();
      assert.equal(accBody.success, true);
      assert.equal(accBody.doc_type, docType);
      assert.equal(accBody.action, expectedActions[docType]);
    }
  });

  await runTest('T6: Footer, LegalDocumentShell, SupportCenter, App & Admin UI wire SSOT + all 6 independent policy links', () => {
    const footerSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/mall/MallFooter.tsx'), 'utf8');
    const shellSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/legal/LegalDocumentShell.tsx'), 'utf8');
    const supportSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/legal/SupportCenterView.tsx'), 'utf8');
    const appSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/App.tsx'), 'utf8');
    const brandModSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/modules/BrandIdentityModule.tsx'), 'utf8');
    const cmsSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/modules/ContentCMSModule.tsx'), 'utf8');

    for (const href of [
      '/chinh-sach-gia',
      '/chinh-sach-thanh-toan',
      '/chinh-sach-cung-cap-hoan-tien',
      '/chinh-sach-khieu-nai',
      '/dieu-kien-han-che-cung-cap',
      '/ho-tro-truc-tuyen',
    ]) {
      assert.ok(footerSrc.includes(`href={\`\${langPrefix}${href}\`}`), `MallFooter missing link ${href}`);
    }
    assert.ok(footerSrc.includes('<LegalEntityIdentityBlock variant="footer" />'));
    assert.ok(shellSrc.includes('<LegalEntityIdentityBlock'));
    assert.ok(supportSrc.includes('<LegalEntityIdentityBlock variant="policy-page" />'));

    for (const routeToken of [
      "'/chinh-sach-gia'",
      "'/chinh-sach-thanh-toan'",
      "'/chinh-sach-cung-cap-hoan-tien'",
      "'/chinh-sach-khieu-nai'",
      "'/dieu-kien-han-che-cung-cap'",
      "'/ho-tro-truc-tuyen'",
      "'/online-support'",
    ]) {
      assert.ok(appSrc.includes(routeToken), `App.tsx missing route ${routeToken}`);
    }

    assert.ok(brandModSrc.includes('formatMoitFilingCopyText'));
    assert.ok(brandModSrc.includes('shouldRenderMoitBadge'));
    assert.ok(brandModSrc.includes('isValidMoitVerificationUrl'));
    assert.ok(cmsSrc.includes('#/brand-identity'), 'ContentCMSModule Tab 7 must point to BrandIdentityModule SSOT');
  });

  await runTest('T7: Edge Worker registers all 6 policy routes + aliases in SPA shell, SSR SEO & sitemap.xml', () => {
    const workerSrc = fs.readFileSync(path.join(REPO_ROOT, 'functions/_worker.ts'), 'utf8');
    for (const token of [
      "pathname === '/chinh-sach-gia'",
      "pathname === '/en/chinh-sach-gia'",
      "pathname === '/pricing-policy'",
      "pathname === '/chinh-sach-thanh-toan'",
      "pathname === '/en/chinh-sach-thanh-toan'",
      "pathname === '/payment-policy'",
      "pathname === '/chinh-sach-cung-cap-hoan-tien'",
      "pathname === '/en/chinh-sach-cung-cap-hoan-tien'",
      "pathname === '/delivery-refund-policy'",
      "pathname === '/chinh-sach-khieu-nai'",
      "pathname === '/en/chinh-sach-khieu-nai'",
      "pathname === '/complaint-policy'",
      "pathname === '/dieu-kien-han-che-cung-cap'",
      "pathname === '/en/dieu-kien-han-che-cung-cap'",
      "pathname === '/service-restrictions'",
      "pathname === '/ho-tro-truc-tuyen'",
      "pathname === '/en/ho-tro-truc-tuyen'",
      "pathname === '/online-support'",
      '`${BASE_URL}/chinh-sach-gia`',
      '`${BASE_URL}/en/chinh-sach-gia`',
      '`${BASE_URL}/chinh-sach-thanh-toan`',
      '`${BASE_URL}/en/chinh-sach-thanh-toan`',
      '`${BASE_URL}/chinh-sach-cung-cap-hoan-tien`',
      '`${BASE_URL}/en/chinh-sach-cung-cap-hoan-tien`',
      '`${BASE_URL}/chinh-sach-khieu-nai`',
      '`${BASE_URL}/en/chinh-sach-khieu-nai`',
      '`${BASE_URL}/dieu-kien-han-che-cung-cap`',
      '`${BASE_URL}/en/dieu-kien-han-che-cung-cap`',
      '`${BASE_URL}/ho-tro-truc-tuyen`',
      '`${BASE_URL}/en/ho-tro-truc-tuyen`',
    ]) {
      assert.ok(workerSrc.includes(token), `Edge Worker missing token: ${token}`);
    }
  });

  console.log(`\n🎉 ALL ${passed}/7 MOIT COMPLIANCE & 6 POLICY PAGES TESTS PASSED!\n`);
}

main().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
