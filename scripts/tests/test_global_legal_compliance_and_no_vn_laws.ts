/**
 * Suite #126 — Global EU & International Legal Compliance & Zero Vietnam-Law Lock-In Guard
 *
 * Verifies:
 * T1: Permanent `scripts/check-legal-neutrality.mjs` guardrail passes repo-wide (`violations.length === 0`)
 *     AND fails closed on synthetic Vietnam-law / MOIT / agency / geo violations (while preserving allowlisted keys).
 * T2: All 8 legal documents (Terms 22 arts, Privacy 9 secs, Seller Rules 8 secs, 5 Commerce Policies),
 *     Support Center (5 categories / 18 FAQs), all offline HTML exports, and all AI RAG knowledge chunks
 *     contain ZERO forbidden Vietnam-law/agency/exclusivity strings AND include 100% of required EU & Global
 *     Privacy, Marketplace, and Social/Messaging pillars.
 * T3: Strict HTTPS-only fail-closed Compliance Seal validator (`isValidMoitVerificationUrl` + `shouldRenderMoitBadge`)
 *     matches 1:1 between server (`brand_service.ts`) and client (`brandRuntime.ts`), rejecting HTTP/private/local/SVG
 *     and accepting valid public HTTPS regulatory portals + raster seals.
 * T4: Permanent guardrail wiring in `scripts/pre-commit-guard.mjs` (Gate #9), `.github/workflows/ci-deploy-pages.yml`,
 *     `scripts/run-release-verification.mjs`, and `package.json`.
 *
 * Run: npm run test:global-legal
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  runLegalNeutralityCheck,
  scanProseForLegalNeutrality,
} from '../check-legal-neutrality.mjs';
import { buildAllPlatformKnowledgeChunks } from '../sync-ai-knowledge-to-d1.mjs';

import {
  buildTermsDocument,
  buildTermsOfflineHtml,
} from '../../src/data/termsOfServiceData';
import {
  buildPrivacyPolicyDocument,
  buildPrivacyPolicyOfflineHtml,
} from '../../src/data/privacyPolicyData';
import {
  buildSellerRulesDocument,
  buildSellerRulesOfflineHtml,
} from '../../src/data/sellerRulesData';
import {
  ALL_COMMERCE_POLICY_TYPES,
  buildCommercePolicyDocument,
  buildCommercePolicyOfflineHtml,
} from '../../src/data/commercePoliciesData';
import { buildSupportCenterBundle } from '../../src/data/supportCenterData';
import type { LegalBrandVars } from '../../src/data/legalTypes';

import {
  DEFAULT_BRAND_IDENTITY as SERVER_DEFAULT_BRAND,
  isValidMoitVerificationUrl as serverIsValidUrl,
  normalizeBrandIdentity as serverNormalizeBrand,
  shouldRenderMoitBadge as serverShouldRenderBadge,
} from '../../functions/services/brand_service';
import {
  DEFAULT_BRAND_IDENTITY as CLIENT_DEFAULT_BRAND,
  isValidMoitVerificationUrl as clientIsValidUrl,
  normalizeBrandIdentityClient,
  shouldRenderMoitBadge as clientShouldRenderBadge,
} from '../../src/utils/brandRuntime';

const REPO_ROOT = process.cwd();

const NEUTRAL_TEST_VARS: LegalBrandVars = {
  brandName: 'Pine Universal Mall',
  coreUnitName: 'Core',
  hotline: '+1-800-555-0199',
  supportEmail: 'legal@example.com',
  zaloUrl: '',
  telegramUrl: 'https://t.me/example',
  siteUrl: 'https://universal-mall-shop.pages.dev',
  legalEntityName: 'Pine Universal Commerce Ltd.',
  taxCode: 'REG-2026-888888',
  businessLicenseIssuer: 'Official Corporate Registry',
  businessLicenseDate: '2026-12-17',
  legalAddress: '100 Commerce Plaza, Metro Center',
  legalRepresentative: 'Alex Morgan',
};

let passed = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ✅ ${name}`);
}

async function main() {
  console.log('\n=== Suite #126: Global EU & International Legal Compliance & Neutrality Guard ===\n');

  await runTest(
    'T1: runLegalNeutralityCheck() passes repo-wide with 0 violations AND fails closed on synthetic violations',
    () => {
      // 1. Live repository check (programmatic API)
      const report = runLegalNeutralityCheck({ rootDir: REPO_ROOT, scope: 'all' });
      assert.equal(
        report.violations.length,
        0,
        `Expected 0 legal-neutrality violations, found ${report.violations.length}:\n` +
          report.violations
            .slice(0, 15)
            .map((v: { file: string; line: number; key?: string; ruleId: string; match: string }) =>
              `  - ${v.file}:${v.line}${v.key ? ` [${v.key}]` : ''} (${v.ruleId}) "${v.match}"`
            )
            .join('\n')
      );
      assert.equal(report.ok, true);
      assert.ok(report.scannedFiles >= 60, `Expected >= 60 scanned files, got ${report.scannedFiles}`);

      // 2. CLI --json check
      const cliRes = spawnSync(process.execPath, ['scripts/check-legal-neutrality.mjs', '--json'], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        maxBuffer: 20 * 1024 * 1024,
      });
      assert.equal(cliRes.status, 0, `check-legal-neutrality CLI exited ${cliRes.status}: ${cliRes.stderr || cliRes.stdout}`);
      const cliJson = JSON.parse(cliRes.stdout) as { ok: boolean; totalViolations: number };
      assert.equal(cliJson.ok, true);
      assert.equal(cliJson.totalViolations, 0);

      // 3. Fail-closed synthetic fixture check (with guaranteed finally cleanup per Rule 7)
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'legal-neutrality-test-'));
      try {
        const badTs = path.join(tmpDir, 'bad_policy.ts');
        // Use Unicode escapes so this test file itself stays 100% ASCII per Rule 12
        fs.writeFileSync(
          badTs,
          [
            "export const note1 = 'Subject to Decree 13/2023/ND-CP and Penal Code Article 174.';",
            "export const note2 = 'Verify on online.gov.vn with MOIT and B\u1ed9 C\u00f4ng Th\u01b0\u01a1ng.';",
            "export const note3 = 'Registered in H\u1ed3 Ch\u00ed Minh, Vi\u1ec7t Nam.';",
          ].join('\n'),
          'utf8'
        );

        const badLocale = path.join(tmpDir, 'bad_locale.json');
        fs.writeFileSync(
          badLocale,
          JSON.stringify(
            {
              brandIdentity: {
                moitStatusLabel: 'Official Registry Status', // key has 'moit', clean value -> MUST PASS
                moitLegalWarning: 'Violation of Decree 98/2020 on online.gov.vn', // value violates -> MUST FAIL
              },
              sellerPanelsExt: {
                botLangVi: 'Vietnamese (VI)', // allowlisted language-selector key -> MUST PASS
              },
              admCommExt: {
                spBankVcb: 'Vietcombank (Foreign Trade Bank of Vietnam)', // allowlisted bank key -> MUST PASS
              },
              footer: {
                siteDesc: 'Leading marketplace in Vietnam', // footer key -> MUST FAIL
              },
            },
            null,
            2
          ),
          'utf8'
        );

        const tsScan = runLegalNeutralityCheck({ rootDir: tmpDir, scope: badTs });
        assert.equal(tsScan.ok, false, 'Synthetic TS file with Decree/MOIT/Vietnam must fail');
        assert.ok(tsScan.byGroup.laws_statutes >= 2, 'Must detect laws_statutes group');
        assert.ok(tsScan.byGroup.vn_agencies >= 2, 'Must detect vn_agencies group');
        assert.ok(tsScan.byGroup.vn_geo_claims >= 2, 'Must detect vn_geo_claims group');

        const jsonScan = runLegalNeutralityCheck({ rootDir: tmpDir, scope: badLocale });
        assert.equal(jsonScan.ok, false, 'Synthetic JSON locale with Decree/online.gov.vn/Vietnam in footer must fail');
        const hitKeys = new Set(jsonScan.violations.map((v: { key?: string }) => v.key));
        assert.ok(hitKeys.has('brandIdentity.moitLegalWarning'), 'Must catch violation in brandIdentity.moitLegalWarning');
        assert.ok(hitKeys.has('footer.siteDesc'), 'Must catch Vietnam in footer.siteDesc');
        assert.ok(!hitKeys.has('brandIdentity.moitStatusLabel'), 'Clean value under legacy moit* key must NOT false-positive');
        assert.ok(!hitKeys.has('sellerPanelsExt.botLangVi'), 'Allowlisted language key botLangVi must NOT false-positive');
        assert.ok(!hitKeys.has('admCommExt.spBankVcb'), 'Allowlisted bank key spBankVcb must NOT false-positive');
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }
  );

  await runTest(
    'T2: All 8 legal documents, Support Center, offline HTML exports & RAG chunks have 0 VN-law hits and 100% EU & Global pillars',
    () => {
      const renderedBundles: Array<{ label: string; text: string }> = [];

      // 1. Terms of Service (VI + EN + Offline HTML)
      const termsVi = buildTermsDocument('vi', NEUTRAL_TEST_VARS);
      const termsEn = buildTermsDocument('en', NEUTRAL_TEST_VARS);
      assert.equal(termsEn.articles.length, 22);
      assert.equal(termsEn.articles[8].id, 'san-pham-cam-ban');
      renderedBundles.push(
        { label: 'terms-vi', text: JSON.stringify(termsVi) },
        { label: 'terms-en', text: JSON.stringify(termsEn) },
        { label: 'terms-html-vi', text: buildTermsOfflineHtml('vi', termsVi, NEUTRAL_TEST_VARS) },
        { label: 'terms-html-en', text: buildTermsOfflineHtml('en', termsEn, NEUTRAL_TEST_VARS) }
      );

      // 2. Privacy Policy (VI + EN + Offline HTML)
      const privacyVi = buildPrivacyPolicyDocument('vi', NEUTRAL_TEST_VARS);
      const privacyEn = buildPrivacyPolicyDocument('en', NEUTRAL_TEST_VARS);
      assert.equal(privacyEn.articles.length, 9);
      renderedBundles.push(
        { label: 'privacy-vi', text: JSON.stringify(privacyVi) },
        { label: 'privacy-en', text: JSON.stringify(privacyEn) },
        { label: 'privacy-html-vi', text: buildPrivacyPolicyOfflineHtml('vi', privacyVi, NEUTRAL_TEST_VARS) },
        { label: 'privacy-html-en', text: buildPrivacyPolicyOfflineHtml('en', privacyEn, NEUTRAL_TEST_VARS) }
      );

      // 3. Seller Rules (VI + EN + Offline HTML)
      const rulesVi = buildSellerRulesDocument('vi', NEUTRAL_TEST_VARS);
      const rulesEn = buildSellerRulesDocument('en', NEUTRAL_TEST_VARS);
      assert.equal(rulesEn.articles.length, 8);
      renderedBundles.push(
        { label: 'seller-rules-vi', text: JSON.stringify(rulesVi) },
        { label: 'seller-rules-en', text: JSON.stringify(rulesEn) },
        { label: 'seller-rules-html-vi', text: buildSellerRulesOfflineHtml('vi', rulesVi, NEUTRAL_TEST_VARS) },
        { label: 'seller-rules-html-en', text: buildSellerRulesOfflineHtml('en', rulesEn, NEUTRAL_TEST_VARS) }
      );

      // 4. All 5 Commerce Policies (VI + EN + Offline HTML)
      const allCommerceDocs: unknown[] = [];
      for (const policyType of ALL_COMMERCE_POLICY_TYPES) {
        const docVi = buildCommercePolicyDocument(policyType, 'vi', NEUTRAL_TEST_VARS);
        const docEn = buildCommercePolicyDocument(policyType, 'en', NEUTRAL_TEST_VARS);
        allCommerceDocs.push(docVi, docEn);
        renderedBundles.push(
          { label: `policy-${policyType}-vi`, text: JSON.stringify(docVi) },
          { label: `policy-${policyType}-en`, text: JSON.stringify(docEn) },
          {
            label: `policy-${policyType}-html-vi`,
            text: buildCommercePolicyOfflineHtml(policyType, 'vi', docVi, NEUTRAL_TEST_VARS),
          },
          {
            label: `policy-${policyType}-html-en`,
            text: buildCommercePolicyOfflineHtml(policyType, 'en', docEn, NEUTRAL_TEST_VARS),
          }
        );
      }

      // 5. Support Center (VI + EN)
      const supportVi = buildSupportCenterBundle('vi', NEUTRAL_TEST_VARS);
      const supportEn = buildSupportCenterBundle('en', NEUTRAL_TEST_VARS);
      assert.equal(supportEn.categories.length, 5);
      renderedBundles.push(
        { label: 'support-vi', text: JSON.stringify(supportVi) },
        { label: 'support-en', text: JSON.stringify(supportEn) }
      );

      // 6. AI RAG Knowledge Chunks (from sync-ai-knowledge-to-d1.mjs)
      const ragChunks = buildAllPlatformKnowledgeChunks();
      assert.ok(Array.isArray(ragChunks) && ragChunks.length >= 60, `Expected >= 60 RAG chunks, got ${ragChunks.length}`);
      renderedBundles.push({ label: 'ai-rag-chunks', text: JSON.stringify(ragChunks) });

      // Assert ZERO forbidden Vietnam/statute/decree/MOIT/agency strings across 100% of rendered outputs
      for (const bundle of renderedBundles) {
        const hits = scanProseForLegalNeutrality(bundle.text, { label: bundle.label });
        assert.equal(
          hits.length,
          0,
          `Forbidden legal/country string in rendered "${bundle.label}": ${JSON.stringify(hits.slice(0, 5))}`
        );
      }

      // Assert PRESENCE of all required EU & Global Privacy pillars
      const privacyCorpus = JSON.stringify(privacyEn);
      const privacyPillars: Array<[string, RegExp]> = [
        ['lawful bases for processing', /lawful\s+bas(?:is|es)/i],
        ['data portability', /portability/i],
        ['erasure / right to be forgotten', /erasure|right\s+to\s+be\s+forgotten/i],
        ['restriction of processing', /restriction\s+of\s+processing|restrict/i],
        ['72-hour security incident / breach notice', /72[\s-]*hour/i],
        ['international / cross-border transfer safeguards', /cross-border|international\s+(?:data\s+)?transfer/i],
        ['cookie / consent / Global Privacy Control or opt-out', /(?:cookie|consent).*(?:global\s+privacy\s+control|opt-out)|(?:global\s+privacy\s+control|opt-out)/is],
        ['minor / child privacy protection', /minor|child(?:ren)?/i],
        ['human review of automated decisions', /human\s+review/i],
      ];
      for (const [pillar, re] of privacyPillars) {
        assert.match(privacyCorpus, re, `Privacy Policy missing required EU & Global pillar: ${pillar}`);
      }

      // Assert PRESENCE of all required EU & Global Marketplace & Social/Messaging pillars
      const marketplaceCorpus = JSON.stringify({ termsEn, rulesEn, allCommerceDocs });
      const marketplacePillars: Array<[string, RegExp]> = [
        ['Notice-and-Action mechanism', /notice-and-action|notice\s+and\s+action/i],
        ['written Statement of Reasons', /statement\s+of\s+reasons/i],
        ['internal appeal & out-of-court dispute resolution', /out-of-court|alternative\s+dispute\s+resolution|\bADR\b/i],
        ['internal appeal mechanism', /internal\s+appeal/i],
        ['KYBC / seller identity traceability', /KYBC|traceability|seller\s+identity/i],
        ['dark patterns prohibition', /dark\s+pattern/i],
        ['product safety & recall duties', /recall/i],
        ['social/messaging UGC safety (CSAM)', /CSAM|child\s+sexual/i],
        ['social/messaging UGC safety (harassment/hate speech/extremism)', /harassment|hate\s+speech|extremism/i],
        ['algorithmic ranking / sponsored transparency', /ranking|sponsored/i],
        ['sanctions / AML compliance', /sanctions|anti-money\s+laundering|\bAML\b/i],
        ['non-waivable statutory consumer rights', /non-waivable|statutory\s+consumer/i],
      ];
      for (const [pillar, re] of marketplacePillars) {
        assert.match(marketplaceCorpus, re, `Marketplace/Social Legal Docs missing required EU & Global pillar: ${pillar}`);
      }
    }
  );

  await runTest(
    'T3: Strict HTTPS-only fail-closed Compliance Seal validator parity (server brand_service & client brandRuntime)',
    () => {
      // Defaults must ALWAYS stay OFF (fail-closed)
      assert.equal(serverShouldRenderBadge(SERVER_DEFAULT_BRAND), false);
      assert.equal(clientShouldRenderBadge(CLIENT_DEFAULT_BRAND), false);

      // Rejected URLs (HTTP, unsafe protocols, localhost, loopback, private LAN IPv4, IPv6, credentials, single-label)
      const invalidUrls = [
        '',
        '   ',
        'http://registry.example.gov/verify/12345',
        'javascript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'ftp://registry.example.gov/verify/12345',
        'https://localhost/verify/12345',
        'https://localhost:8443/verify/12345',
        'https://sub.localhost/verify/12345',
        'https://127.0.0.1/verify/12345',
        'https://192.168.1.1/verify/12345',
        'https://10.0.0.5/verify/12345',
        'https://172.16.0.1/verify/12345',
        'https://169.254.169.254/latest/meta-data',
        'https://0.0.0.0/verify/12345',
        'https://[::1]/verify/12345',
        'https://service.local/verify/12345',
        'https://registry.internal/verify/12345',
        'https://intranet/verify/12345',
        'https://user:pass@registry.example.gov/verify/12345',
      ];
      for (const badUrl of invalidUrls) {
        assert.equal(serverIsValidUrl(badUrl), false, `Server MUST reject invalid compliance URL: "${badUrl}"`);
        assert.equal(clientIsValidUrl(badUrl), false, `Client MUST reject invalid compliance URL: "${badUrl}"`);
      }

      // Valid public HTTPS regulatory verification URLs
      const validUrls = [
        'https://registry.example.gov/verify/12345',
        'https://business-registry.europa.eu/entity/98765',
        'https://verify.official-portal.org/seal/abc',
      ];
      for (const okUrl of validUrls) {
        assert.equal(serverIsValidUrl(okUrl), true, `Server MUST accept public HTTPS URL: "${okUrl}"`);
        assert.equal(clientIsValidUrl(okUrl), true, `Client MUST accept public HTTPS URL: "${okUrl}"`);
      }

      // Inline SVG badge MUST be rejected even with REGISTERED + valid HTTPS URL
      const svgPayload = {
        moitStatus: 'REGISTERED' as const,
        moitVerificationUrl: 'https://registry.example.gov/verify/12345',
        moitBadgeImageUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
      };
      const normSrvSvg = serverNormalizeBrand(svgPayload);
      const normCliSvg = normalizeBrandIdentityClient(svgPayload);
      assert.equal(normSrvSvg.moitBadgeImageUrl, '');
      assert.equal(normCliSvg.moitBadgeImageUrl, '');
      assert.equal(serverShouldRenderBadge(normSrvSvg), false);
      assert.equal(clientShouldRenderBadge(normCliSvg), false);

      // Valid REGISTERED / NOTIFIED + public HTTPS URL + raster image -> ACCEPTED identically
      for (const status of ['REGISTERED', 'NOTIFIED'] as const) {
        const validPayload = {
          moitStatus: status,
          moitVerificationUrl: 'https://registry.example.gov/verify/12345',
          moitBadgeImageUrl: '/api/homepage-images/official-compliance-seal.webp',
        };
        const normSrv = serverNormalizeBrand(validPayload);
        const normCli = normalizeBrandIdentityClient(validPayload);
        assert.equal(serverShouldRenderBadge(normSrv), true, `Server must render badge for ${status}`);
        assert.equal(clientShouldRenderBadge(normCli), true, `Client must render badge for ${status}`);
      }
    }
  );

  await runTest(
    'T4: Permanent guardrail wiring in pre-commit-guard.mjs (Gate #9), ci-deploy-pages.yml, release verifier & package.json',
    () => {
      const preCommitSrc = fs.readFileSync(path.join(REPO_ROOT, 'scripts/pre-commit-guard.mjs'), 'utf8');
      const ciSrc = fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/ci-deploy-pages.yml'), 'utf8');
      const releaseVerifierSrc = fs.readFileSync(
        path.join(REPO_ROOT, 'scripts/run-release-verification.mjs'),
        'utf8'
      );
      const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
        scripts: Record<string, string>;
      };

      assert.ok(
        preCommitSrc.includes('check-legal-neutrality.mjs') && preCommitSrc.includes('legalNeutralityGuard'),
        'scripts/pre-commit-guard.mjs must include Gate #9 invoking check-legal-neutrality.mjs'
      );
      assert.ok(
        ciSrc.includes('npm run check:legal-neutrality'),
        '.github/workflows/ci-deploy-pages.yml must enforce npm run check:legal-neutrality'
      );
      assert.ok(
        releaseVerifierSrc.includes("args: ['run', 'check:legal-neutrality']") &&
          releaseVerifierSrc.includes('checks.legalNeutrality') &&
          releaseVerifierSrc.includes("failures.push('legalNeutrality')"),
        'scripts/run-release-verification.mjs must enforce check:legal-neutrality'
      );
      assert.equal(
        pkg.scripts['check:legal-neutrality'],
        'node scripts/check-legal-neutrality.mjs',
        'package.json must register check:legal-neutrality'
      );
      assert.equal(
        pkg.scripts['test:global-legal'],
        'node --import tsx scripts/tests/test_global_legal_compliance_and_no_vn_laws.ts',
        'package.json must register test:global-legal'
      );
      assert.ok(
        String(pkg.scripts.test || '').includes('npm run test:global-legal'),
        'package.json scripts.test must include npm run test:global-legal (Suite #126)'
      );
    }
  );

  await runTest(
    'T5: GET /api/legal/terms-config defaults to v3.0 (2026-12-17) and upgrades legacy v2.0 defaults while preserving custom overrides',
    async () => {
      const { onRequestGet: legalConfigGet } = await import('../../functions/api/legal/terms-config');

      // 1) No DB / empty DB returns v3.0 + 2026-12-17
      const resEmpty = await legalConfigGet({
        request: new Request('https://universal-mall-shop.pages.dev/api/legal/terms-config?doc=terms'),
        env: {},
      } as any);
      assert.equal(resEmpty.status, 200);
      const bodyEmpty: any = await resEmpty.json();
      assert.equal(bodyEmpty.data.version, 'v3.0', 'Empty DB terms-config must default to v3.0');
      assert.equal(bodyEmpty.data.effectiveDate, '2026-12-17', 'Empty DB terms-config must default to 2026-12-17');

      // 2) Legacy v2.0 / 2026-12-05 CMS row promotes cleanly to v3.0 / 2026-12-17, while custom v3.1 stays intact
      const mockDb = {
        prepare: () => ({
          first: async () => ({
            value: JSON.stringify([
              { key: 'terms_of_service', title: 'Terms', extraData: { version: 'v2.0', effectiveDate: '2026-12-05' } },
              { key: 'privacy_policy', title: 'Privacy', extraData: { version: 'v3.1', effectiveDate: '2027-01-01' } },
            ]),
          }),
        }),
      };
      const resLegacy = await legalConfigGet({
        request: new Request('https://universal-mall-shop.pages.dev/api/legal/terms-config?doc=terms'),
        env: { DB: mockDb },
      } as any);
      const bodyLegacy: any = await resLegacy.json();
      assert.equal(bodyLegacy.data.version, 'v3.0', 'Legacy v2.0 CMS default must promote to v3.0');
      assert.equal(bodyLegacy.data.effectiveDate, '2026-12-17', 'Legacy 2026-12-05 CMS default must promote to 2026-12-17');

      const resCustom = await legalConfigGet({
        request: new Request('https://universal-mall-shop.pages.dev/api/legal/terms-config?doc=privacy'),
        env: { DB: mockDb },
      } as any);
      const bodyCustom: any = await resCustom.json();
      assert.equal(bodyCustom.data.version, 'v3.1', 'Explicit custom version v3.1 must be preserved');
      assert.equal(bodyCustom.data.effectiveDate, '2027-01-01', 'Explicit custom effectiveDate must be preserved');

      const shellSrc = fs.readFileSync(
        path.join(REPO_ROOT, 'src/components/legal/LegalDocumentShell.tsx'),
        'utf8'
      );
      assert.ok(
        shellSrc.includes('resolveCanonicalAcceptanceKey') && shellSrc.includes("`pine_${storageKey.slice(4)}`"),
        'LegalDocumentShell must persist/read acceptance under canonical pine_* key so index.html wcg_->pine_ migration preserves acceptance across F5 reload'
      );
    }
  );

  console.log(`\n🎉 ALL ${passed}/5 SUITE #126 GLOBAL LEGAL COMPLIANCE & NEUTRALITY TESTS PASSED!\n`);
}

main().catch((err) => {
  console.error('❌ Suite #126 failed:', err);
  process.exit(1);
});
