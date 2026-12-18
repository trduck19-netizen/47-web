/**
 * Automated Verification Suite for Footer Redesign, 3-Step Safe Shopping Strip,
 * Seller Rules (8 sections), Privacy Policy (9 sections), Support Center (5 categories / 18 FAQs),
 * Prohibited Items deep-link, Multi-doc Legal APIs, SSR SEO, Sitemap & Accessibility.
 *
 * Run: npm run test:footer-policy-pages
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  buildSellerRulesDocument,
  buildSellerRulesOfflineHtml,
} from '../../src/data/sellerRulesData';
import {
  buildPrivacyPolicyDocument,
  buildPrivacyPolicyOfflineHtml,
} from '../../src/data/privacyPolicyData';
import {
  buildSupportCenterBundle,
  toSafeYoutubeEmbedUrl,
} from '../../src/data/supportCenterData';
import type { LegalBrandVars } from '../../src/data/legalTypes';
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

const DEFAULT_VARS: LegalBrandVars = {
  brandName: 'Pine Universal Mall',
  coreUnitName: 'Core',
  hotline: '0386.767.888',
  supportEmail: 'legal@example.com',
  zaloUrl: 'https://zalo.me/0386767888',
  telegramUrl: 'https://t.me/example',
  siteUrl: 'https://universal-mall-shop.pages.dev',
};

const FORBIDDEN_BRAND_STRINGS = [
  'gcmmo',
  'v\u00ed gc',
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
  console.log('\n=== Footer, 3-Step Strip, Seller Rules, Privacy Policy & Support Center Suite ===\n');

  await runTest('T1: Seller Rules (8 sections VI/EN symmetry, real Universal Mall specs, zero forbidden brands)', () => {
    const viDoc = buildSellerRulesDocument('vi', DEFAULT_VARS);
    const enDoc = buildSellerRulesDocument('en', DEFAULT_VARS);

    assert.equal(viDoc.articles.length, 8, 'VI Seller Rules must have 8 sections');
    assert.equal(enDoc.articles.length, 8, 'EN Seller Rules must have 8 sections');
    assert.equal(viDoc.importantNotes.length, 4);
    assert.equal(enDoc.importantNotes.length, 4);
    assert.equal(viDoc.faqs.length, 4);
    assert.equal(enDoc.faqs.length, 4);

    for (let i = 0; i < 8; i++) {
      assert.equal(viDoc.articles[i].id, enDoc.articles[i].id);
      assert.equal(viDoc.articles[i].clauses.length, enDoc.articles[i].clauses.length);
      assert.ok(viDoc.articles[i].clauses.length >= 3);
    }

    const serialized = JSON.stringify({ viDoc, enDoc });
    const lower = serialized.toLowerCase();
    for (const forbidden of FORBIDDEN_BRAND_STRINGS) {
      assert.ok(!lower.includes(forbidden), `Forbidden reference in Seller Rules: ${forbidden}`);
    }
    assert.ok(!serialized.includes('{brandName}') && !serialized.includes('{coreUnitName}'));
    assert.ok(serialized.includes('AUTO_VAULT') && serialized.includes('75') && serialized.includes('48') && serialized.includes('168'));

    const htmlVi = buildSellerRulesOfflineHtml('vi', viDoc, {
      ...DEFAULT_VARS,
      brandName: 'Mall <script>xss()</script>',
    });
    assert.ok(!htmlVi.includes('<script>xss()</script>'));
    assert.ok(htmlVi.includes('/quy-dinh-nguoi-ban'));
  });

  await runTest('T2: Privacy Policy (9 sections VI/EN symmetry, Global Privacy & Data Protection Pillars, XSS-safe export)', () => {
    const viDoc = buildPrivacyPolicyDocument('vi', DEFAULT_VARS);
    const enDoc = buildPrivacyPolicyDocument('en', DEFAULT_VARS);

    assert.equal(viDoc.articles.length, 9, 'VI Privacy Policy must have 9 sections');
    assert.equal(enDoc.articles.length, 9, 'EN Privacy Policy must have 9 sections');
    assert.equal(viDoc.importantNotes.length, 4);
    assert.equal(enDoc.importantNotes.length, 4);
    assert.equal(viDoc.faqs.length, 4);
    assert.equal(enDoc.faqs.length, 4);

    for (let i = 0; i < 9; i++) {
      assert.equal(viDoc.articles[i].id, enDoc.articles[i].id);
      assert.equal(viDoc.articles[i].clauses.length, enDoc.articles[i].clauses.length);
      assert.ok(viDoc.articles[i].clauses.length >= 3);
    }

    const serialized = JSON.stringify({ viDoc, enDoc });
    const lower = serialized.toLowerCase();
    for (const forbidden of FORBIDDEN_BRAND_STRINGS) {
      assert.ok(!lower.includes(forbidden), `Forbidden reference in Privacy Policy: ${forbidden}`);
    }
    assert.ok(!serialized.includes('{brandName}') && !serialized.includes('{hotline}'));
    assert.ok(serialized.includes('AES-256-GCM') && serialized.includes('SHA-256'));
    assert.ok(serialized.includes('72'), 'Privacy Policy must cover 72-hour incident notification');
    assert.ok(
      lower.includes('portability') && lower.includes('erasure'),
      'Privacy Policy must cover global data subject rights (portability & erasure)'
    );
    assert.ok(!serialized.includes('13/2023'), 'Privacy Policy must not hardcode Vietnam Decree 13/2023');

    const htmlEn = buildPrivacyPolicyOfflineHtml('en', enDoc, DEFAULT_VARS);
    const htmlVi = buildPrivacyPolicyOfflineHtml('vi', viDoc, DEFAULT_VARS);
    assert.ok(htmlEn.includes('lang="en"') && htmlEn.includes(`${DEFAULT_VARS.siteUrl}/bao-mat`));
    assert.ok(htmlVi.includes('lang="vi"') && htmlVi.includes(`${DEFAULT_VARS.siteUrl}/vi/bao-mat`));
  });

  await runTest('T3: Support Center (5 categories / 18 FAQs VI/EN parity & safe YouTube URL parser)', () => {
    const viBundle = buildSupportCenterBundle('vi', DEFAULT_VARS);
    const enBundle = buildSupportCenterBundle('en', DEFAULT_VARS);

    assert.equal(viBundle.categories.length, 5);
    assert.equal(enBundle.categories.length, 5);
    assert.equal(viBundle.quickSteps.length, 3);
    assert.equal(enBundle.quickSteps.length, 3);

    const totalVi = viBundle.categories.reduce((acc, c) => acc + c.items.length, 0);
    const totalEn = enBundle.categories.reduce((acc, c) => acc + c.items.length, 0);
    assert.equal(totalVi, 18);
    assert.equal(totalEn, 18);

    const lower = JSON.stringify({ viBundle, enBundle }).toLowerCase();
    for (const forbidden of FORBIDDEN_BRAND_STRINGS) {
      assert.ok(!lower.includes(forbidden), `Forbidden reference in Support Center: ${forbidden}`);
    }

    assert.equal(
      toSafeYoutubeEmbedUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0'
    );
    assert.equal(
      toSafeYoutubeEmbedUrl('https://youtu.be/dQw4w9WgXcQ'),
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0'
    );
    assert.equal(toSafeYoutubeEmbedUrl('javascript:alert(1)'), '');
    assert.equal(toSafeYoutubeEmbedUrl('https://evil.example.com/embed/abc'), '');
  });

  await runTest('T4: vi.json & en.json exact key parity for safeSteps, footer, sellerRulesPage, privacyPage & supportCenterPage', () => {
    const viJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/locales/vi.json'), 'utf8'));
    const enJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/locales/en.json'), 'utf8'));

    const groups: Array<[string, any, any]> = [
      ['mall.safeSteps', viJson.mall.safeSteps, enJson.mall.safeSteps],
      ['mall.footer', viJson.mall.footer, enJson.mall.footer],
      ['termsPage', viJson.termsPage, enJson.termsPage],
      ['sellerRulesPage', viJson.sellerRulesPage, enJson.sellerRulesPage],
      ['privacyPage', viJson.privacyPage, enJson.privacyPage],
      ['supportCenterPage', viJson.supportCenterPage, enJson.supportCenterPage],
    ];

    for (const [label, viObj, enObj] of groups) {
      assert.ok(viObj && typeof viObj === 'object', `Missing vi ${label}`);
      assert.ok(enObj && typeof enObj === 'object', `Missing en ${label}`);
      assert.deepEqual(
        Object.keys(viObj).sort(),
        Object.keys(enObj).sort(),
        `Locale key mismatch in ${label}`
      );
      for (const k of Object.keys(viObj)) {
        assert.ok(String(viObj[k]).trim().length > 0, `Empty vi ${label}.${k}`);
        assert.ok(String(enObj[k]).trim().length > 0, `Empty en ${label}.${k}`);
      }
    }
  });

  await runTest('T5: GET /api/legal/terms-config?doc=... supports privacy, seller_rules & support with operator inheritance', async () => {
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec('CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT);');
    sqlite
      .prepare('INSERT INTO system_settings (key, value) VALUES (?, ?)')
      .run(
        'wcg_admin_content_v4',
        JSON.stringify([
          {
            key: 'terms_of_service',
            title: 'Terms',
            extraData: {
              legalEntityNameVi: '\u0110\u01a1n v\u1ecb M\u1eabu VN',
              legalEntityNameEn: 'Sample Operator',
              legalEmail: 'legal@sample.example.com',
            },
          },
          {
            key: 'seller_rules',
            title: 'Quy \u0110\u1ecbnh Ng\u01b0\u1eddi B\u00e1n <b>Custom</b>',
            extraData: {
              version: 'v2.2',
              customNoticeVi: 'C\u1eadp nh\u1eadt quy \u0111\u1ecbnh t\u1ed3n kho',
            },
          },
          {
            key: 'support_center',
            title: 'Support',
            extraData: {
              videoGuideUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
              customNoticeEn: '24/7 Live Support Ready',
            },
          },
        ])
      );

    const db = createMockD1(sqlite);

    const rulesEnRes = await legalConfigGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/legal/terms-config?doc=seller_rules'),
      env: { DB: db },
    } as any);
    assert.equal(rulesEnRes.status, 200);
    const rulesEnBody: any = await rulesEnRes.json();
    assert.equal(rulesEnBody.doc, 'seller_rules');
    assert.equal(rulesEnBody.data.version, 'v2.2');
    assert.equal(rulesEnBody.data.legalEntityNameVi, undefined, 'Default EN response must omit legalEntityNameVi');
    assert.equal(rulesEnBody.data.legalEntityNameEn, 'Sample Operator');
    assert.ok(!String(rulesEnBody.data.title || '').includes('<'));

    const rulesRes = await legalConfigGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/legal/terms-config?doc=seller_rules&lang=vi'),
      env: { DB: db },
    } as any);
    assert.equal(rulesRes.status, 200);
    const rulesBody: any = await rulesRes.json();
    assert.equal(rulesBody.doc, 'seller_rules');
    assert.equal(rulesBody.data.version, 'v2.2');
    assert.equal(rulesBody.data.legalEntityNameVi, '\u0110\u01a1n v\u1ecb M\u1eabu VN');
    assert.ok(!rulesBody.data.title.includes('<'));

    const supportRes = await legalConfigGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/legal/terms-config?doc=support'),
      env: { DB: db },
    } as any);
    assert.equal(supportRes.status, 200);
    const supportBody: any = await supportRes.json();
    assert.equal(supportBody.doc, 'support');
    assert.equal(supportBody.data.videoGuideUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    assert.equal(supportBody.data.customNoticeEn, '24/7 Live Support Ready');
  });

  await runTest('T6: POST /api/legal/terms-acceptance records SELLER_RULES_ACCEPTED & PRIVACY_POLICY_ACCEPTED in security_logs', async () => {
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec(`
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

    const jwtSecret = 'test_legal_acceptance_multi_doc_secret_32bytes';
    const token = await createSignedToken('usr_legal_2', jwtSecret);
    sqlite
      .prepare(
        "INSERT INTO members (id, username, display_name, email, role, status, session_token) VALUES (?, ?, ?, ?, 'USER', 'ACTIVE', ?)"
      )
      .run('usr_legal_2', 'seller02', 'Seller Two', 'seller@example.com', token);

    const db = createMockD1(sqlite);

    for (const [docType, expectedAction, expectedPrefix] of [
      ['seller_rules', 'SELLER_RULES_ACCEPTED', 'rules_acc_'],
      ['privacy', 'PRIVACY_POLICY_ACCEPTED', 'priv_acc_'],
    ] as const) {
      const res = await legalAcceptancePost({
        request: new Request('https://universal-mall-shop.pages.dev/api/legal/terms-acceptance', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ doc_type: docType, version: 'v2.0', lang: 'vi' }),
        }),
        env: { DB: db, JWT_SECRET: jwtSecret },
      } as any);
      assert.equal(res.status, 200);
      const body: any = await res.json();
      assert.equal(body.success, true);
      assert.equal(body.doc_type, docType);
      assert.equal(body.action, expectedAction);
      assert.ok(String(body.id).startsWith(expectedPrefix));

      const row = sqlite
        .prepare('SELECT action, target_id FROM security_logs WHERE id = ?')
        .get(body.id) as any;
      assert.equal(row.action, expectedAction);
      assert.equal(row.target_id, 'usr_legal_2');
    }
  });

  await runTest('T7: Footer, Support Center, App routing & Edge Worker SSR/Sitemap compliance', () => {
    const footerSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/mall/MallFooter.tsx'), 'utf8');
    const supportSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/legal/SupportCenterView.tsx'), 'utf8');
    const appSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/App.tsx'), 'utf8');
    const workerSrc = fs.readFileSync(path.join(REPO_ROOT, 'functions/_worker.ts'), 'utf8');

    // Footer uses semantic <nav aria-label>, real <a href> links, legal disclaimer & gates peer-market behind showPeerMarketNav
    assert.ok(footerSrc.includes('aria-label={t(\'mall.footer.shoppingNavAria\')}'));
    assert.ok(footerSrc.includes('aria-label={t(\'mall.footer.sellersNavAria\')}'));
    assert.ok(footerSrc.includes('aria-label={t(\'mall.footer.supportNavAria\')}'));
    assert.ok(footerSrc.includes("language === 'vi' ? '/quy-dinh-nguoi-ban' : '/rules'"));
    assert.ok(footerSrc.includes("language === 'vi' ? '/dieu-khoan#san-pham-cam-ban' : '/prohibited-items'"));
    assert.ok(footerSrc.includes("language === 'vi' ? '/ho-tro' : '/support'"));
    assert.ok(footerSrc.includes("language === 'vi' ? '/bao-mat' : '/privacy'"));
    assert.ok(footerSrc.includes('{showPeerMarketNav && ('));
    assert.ok(footerSrc.includes("t('mall.footer.legalResponsibility')"));

    // Support Center accessibility: breadcrumbs <ol> + aria-current="page" + no heading tags inside <summary>
    assert.ok(supportSrc.includes('aria-current="page"'));
    const supportNoComments = supportSrc.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\/[^\n]*/g, '');
    const summaryBlocks = supportNoComments.match(/<summary\b[^>]*>[\s\S]*?<\/summary>/g) || [];
    assert.ok(summaryBlocks.length >= 1);
    for (const block of summaryBlocks) {
      assert.ok(!/<h[1-6]\b/i.test(block), 'SupportCenterView must NOT place heading tags inside <summary>');
    }

    // App.tsx routes
    assert.ok(appSrc.includes("'/quy-dinh-nguoi-ban'") && appSrc.includes("'/rules'"));
    assert.ok(appSrc.includes("'/ho-tro'") && appSrc.includes("'/support'"));
    assert.ok(appSrc.includes("'/san-pham-cam-ban'") && appSrc.includes("'/prohibited-items'"));
    assert.ok(appSrc.includes("t('privacyPage.browserTitle')"));
    assert.ok(appSrc.includes("t('sellerRulesPage.browserTitle')"));
    assert.ok(appSrc.includes("t('supportCenterPage.browserTitle')"));

    // Edge Worker SPA shell, SSR JSON-LD & Sitemap
    for (const routeToken of [
      "pathname === '/quy-dinh-nguoi-ban'",
      "pathname === '/en/quy-dinh-nguoi-ban'",
      "pathname === '/rules'",
      "pathname === '/ho-tro'",
      "pathname === '/en/ho-tro'",
      "pathname === '/support'",
      "pathname === '/san-pham-cam-ban'",
      "pathname === '/prohibited-items'",
      '`${BASE_URL}/quy-dinh-nguoi-ban`',
      '`${BASE_URL}/en/quy-dinh-nguoi-ban`',
      '`${BASE_URL}/ho-tro`',
      '`${BASE_URL}/en/ho-tro`',
      'sellerRulesVi:',
      'Seller & Platform Rules (8 Sections)',
      'supportVi:',
      'Support Center & FAQ',
      'privacyVi:',
      'Privacy Policy & Data Security (9 Sections)',
    ]) {
      assert.ok(workerSrc.includes(routeToken), `Missing Edge Worker token: ${routeToken}`);
    }
  });

  console.log(`\n🎉 ALL ${passed}/7 FOOTER & POLICY PAGES VERIFICATION TESTS PASSED!\n`);
}

main().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
