/**
 * Automated Verification Suite for Terms of Service (22 Articles, VI/EN, CMS, Modern Web & Legal APIs)
 * Run: npm run test:terms-page
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  buildTermsDocument,
  buildTermsOfflineHtml,
  type TermsBrandVars,
  type TermsCmsOverride,
} from '../../src/data/termsOfServiceData';
import { onRequestGet as termsConfigGet } from '../../functions/api/legal/terms-config';
import { onRequestPost as termsAcceptancePost } from '../../functions/api/legal/terms-acceptance';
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

const DEFAULT_VARS: TermsBrandVars = {
  brandName: 'Pine Universal Mall',
  coreUnitName: 'Core',
  hotline: '0386.767.888',
  supportEmail: 'legal@example.com',
  zaloUrl: 'https://zalo.me/0386767888',
  telegramUrl: 'https://t.me/example',
  siteUrl: 'https://universal-mall-shop.pages.dev',
};

let passed = 0;
async function runTest(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ✅ ${name}`);
}

async function main() {
  console.log('\n=== Terms of Service (22 Articles VI/EN, CMS, Modern Web & Legal APIs) ===\n');

  await runTest('T1: 22 articles VI/EN symmetry, unique anchors, #san-pham-cam-ban & zero forbidden domains', () => {
    const viDoc = buildTermsDocument('vi', DEFAULT_VARS);
    const enDoc = buildTermsDocument('en', DEFAULT_VARS);

    assert.equal(viDoc.articles.length, 22, 'VI must have 22 articles');
    assert.equal(enDoc.articles.length, 22, 'EN must have 22 articles');
    assert.equal(viDoc.importantNotes.length, 6, 'VI must have 6 important notes');
    assert.equal(enDoc.importantNotes.length, 6, 'EN must have 6 important notes');
    assert.equal(viDoc.faqs.length, 6, 'VI must have 6 FAQs');
    assert.equal(enDoc.faqs.length, 6, 'EN must have 6 FAQs');

    const seenIds = new Set<string>();
    for (let i = 0; i < 22; i++) {
      const aVi = viDoc.articles[i];
      const aEn = enDoc.articles[i];
      assert.equal(aVi.index, i + 1);
      assert.equal(aEn.index, i + 1);
      assert.equal(aVi.code, String(i + 1).padStart(2, '0'));
      assert.equal(aVi.id, aEn.id, `Anchor mismatch at article ${i + 1}`);
      assert.ok(!seenIds.has(aVi.id), `Duplicate anchor ID ${aVi.id}`);
      seenIds.add(aVi.id);

      assert.ok(aVi.title.length > 5 && aEn.title.length > 5);
      assert.ok(aVi.summary.length > 10 && aEn.summary.length > 10);
      assert.equal(
        aVi.clauses.length,
        aEn.clauses.length,
        `Clause count mismatch at article ${i + 1}`
      );
      assert.ok(aVi.clauses.length >= 2, `Article ${i + 1} must have >= 2 clauses`);
      for (let j = 0; j < aVi.clauses.length; j++) {
        assert.equal(aVi.clauses[j].id, aEn.clauses[j].id);
        assert.equal(aVi.clauses[j].number, `${i + 1}.${j + 1}`);
        assert.ok(aVi.clauses[j].text.length > 20 && aEn.clauses[j].text.length > 20);
      }
    }

    assert.equal(viDoc.articles[8].id, 'san-pham-cam-ban', 'Article 09 must keep #san-pham-cam-ban slug');

    const serializedAll = JSON.stringify({ viDoc, enDoc }).toLowerCase();
    for (const forbidden of ['gcmmo.net', 'codegame.shop', 'codegame.store', 'webcodegame']) {
      assert.ok(!serializedAll.includes(forbidden), `Forbidden reference found: ${forbidden}`);
    }
  });

  await runTest('T2: Brand interpolation, CMS overrides & XSS-safe offline HTML export', () => {
    const customVars: TermsBrandVars = {
      ...DEFAULT_VARS,
      brandName: 'Acme Mall <script>alert(1)</script>',
      coreUnitName: 'Coins',
      hotline: '0900.000.001',
    };
    const cms: TermsCmsOverride = {
      version: 'v2.5',
      effectiveDate: '2026-12-20',
      lastUpdatedLabelVi: 'Ng\u00e0y 20/12/2026',
      lastUpdatedLabelEn: 'December 20, 2026',
      legalEntityNameVi: 'C\u00f4ng ty TNHH M\u1eabu',
      legalEntityNameEn: 'Sample Commerce LLC',
      legalEntityAddress: 'TP. H\u1ed3 Ch\u00ed Minh',
      legalEmail: 'legal@sample.example.com',
      customNoticeVi: 'C\u1eadp nh\u1eadt m\u1ee5c v\u1eadn chuy\u1ec3n m\u1edbi.',
      customNoticeEn: 'Updated shipping section.',
      customAddendumVi: 'Ph\u1ee5 l\u1ee5c th\u1eed nghi\u1ec7m <img src=x onerror=alert(1)>',
      customAddendumEn: 'Test addendum <script>bad()</script>',
    };

    const viDoc = buildTermsDocument('vi', customVars, cms);
    const enDoc = buildTermsDocument('en', customVars, cms);
    assert.equal(viDoc.version, 'v2.5');
    assert.equal(enDoc.effectiveDate, '2026-12-20');
    assert.equal(viDoc.legalEntityName, 'C\u00f4ng ty TNHH M\u1eabu');
    assert.equal(enDoc.legalEntityName, 'Sample Commerce LLC');
    assert.ok(viDoc.articles[1].clauses.some((c) => c.text.includes('Coins')));
    assert.ok(enDoc.articles[21].clauses.some((c) => c.text.includes('0900.000.001')));

    const htmlVi = buildTermsOfflineHtml('vi', viDoc, customVars);
    const htmlEn = buildTermsOfflineHtml('en', enDoc, customVars);
    assert.ok(htmlVi.includes('lang="vi"') && htmlEn.includes('lang="en"'));
    assert.ok(!htmlVi.includes('<script>alert(1)</script>'), 'Must escape script tags in HTML export');
    assert.ok(!htmlEn.includes('<script>bad()</script>'), 'Must escape addendum script tags in HTML export');
    assert.ok(htmlVi.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(htmlVi.includes('id="san-pham-cam-ban"'));
  });

  await runTest('T3: Locale symmetry for termsPage.* keys across vi.json & en.json', () => {
    const viJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/locales/vi.json'), 'utf8'));
    const enJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/locales/en.json'), 'utf8'));
    assert.ok(viJson.termsPage && typeof viJson.termsPage === 'object');
    assert.ok(enJson.termsPage && typeof enJson.termsPage === 'object');

    const viKeys = Object.keys(viJson.termsPage).sort();
    const enKeys = Object.keys(enJson.termsPage).sort();
    assert.deepEqual(viKeys, enKeys, 'termsPage keys must match 1:1 between vi.json and en.json');
    assert.ok(viKeys.length >= 45, 'termsPage must define complete UI dictionary');
    for (const k of viKeys) {
      assert.ok(String(viJson.termsPage[k]).trim().length > 0, `Empty vi.json termsPage.${k}`);
      assert.ok(String(enJson.termsPage[k]).trim().length > 0, `Empty en.json termsPage.${k}`);
    }
  });

  await runTest('T4: Modern Web Guidance patterns, Print CSS & AuthModal clickable Terms link', () => {
    const termsViewSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'src/components/legal/TermsOfServiceView.tsx'),
      'utf8'
    );
    const viewSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'src/components/legal/LegalDocumentShell.tsx'),
      'utf8'
    );
    const cssSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/index.css'), 'utf8');
    const authSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/AuthModal.tsx'), 'utf8');

    assert.ok(termsViewSrc.includes('LegalDocumentShell'), 'TermsOfServiceView must delegate to LegalDocumentShell');
    // Custom heading accordion + hidden="until-found" + beforematch + Safari fallback
    assert.ok(viewSrc.includes("setAttribute('hidden', 'until-found')"));
    assert.ok(viewSrc.includes("addEventListener('beforematch'"));
    assert.ok(viewSrc.includes("'onbeforematch' in HTMLElement.prototype"));
    assert.ok(viewSrc.includes('aria-expanded={allVisibleExpanded}'));
    // Scrollspy + IntersectionObserver fallback + aria-current
    assert.ok(viewSrc.includes("CSS.supports('scroll-target-group: auto')"));
    assert.ok(viewSrc.includes('IntersectionObserver'));
    assert.ok(viewSrc.includes("setAttribute('aria-current'"));
    // No heading tags inside real JSX <summary> elements (strip comments first)
    const viewNoComments = viewSrc.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\/[^\n]*/g, '');
    const summaryBlocks = viewNoComments.match(/<summary\b[^>]*>[\s\S]*?<\/summary>/g) || [];
    assert.ok(summaryBlocks.length >= 2);
    for (const block of summaryBlocks) {
      assert.ok(!/<h[1-6]\b/i.test(block), 'Must NOT place heading tags inside <summary>');
    }
    // CSS rules
    assert.ok(cssSrc.includes('scroll-target-group: auto'));
    assert.ok(cssSrc.includes('.terms-toc-nav a:is(:target-current, .target-current)'));
    assert.ok(cssSrc.includes('@media print'));
    assert.ok(cssSrc.includes('[data-terms-panel]'));
    // AuthModal clickable link (English canonical /terms by default, /dieu-khoan on /vi/)
    assert.ok(authSrc.includes("${getStorefrontLangPrefix(language)}${language === 'vi' ? '/dieu-khoan' : '/terms'}"));
    assert.ok(authSrc.includes('target="_blank"'));
  });

  await runTest('T5: GET /api/legal/terms-config reads D1 CMS overrides with Cache-Control & strips HTML', async () => {
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec('CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT);');
    sqlite
      .prepare('INSERT INTO system_settings (key, value) VALUES (?, ?)')
      .run(
        'wcg_admin_content_v4',
        JSON.stringify([
          {
            key: 'terms_of_service',
            title: '\u0110i\u1ec1u Kho\u1ea3n S\u1eed D\u1ee5ng <b>Test</b>',
            extraData: {
              version: 'v2.3',
              effectiveDate: '2026-12-10',
              legalEntityNameVi: '\u0110\u01a1n v\u1ecb M\u1eabu',
              customNoticeVi: 'Th\u00f4ng b\u00e1o m\u1edbi',
              secretFieldShouldNotLeak: 'DO_NOT_RETURN',
            },
          },
        ])
      );

    const db = createMockD1(sqlite);
    const enRes = await termsConfigGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/legal/terms-config'),
      env: { DB: db },
    } as any);
    assert.equal(enRes.status, 200);
    const enBody: any = await enRes.json();
    assert.equal(enBody.success, true);
    assert.equal(enBody.data.version, 'v2.3');
    assert.equal(enBody.data.legalEntityNameVi, undefined, 'Default EN terms-config must omit legalEntityNameVi');
    assert.equal(enBody.data.customNoticeVi, undefined, 'Default EN terms-config must omit customNoticeVi');
    assert.equal(enBody.data.secretFieldShouldNotLeak, undefined, 'Projection must drop unknown fields');

    const res = await termsConfigGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/legal/terms-config?lang=vi'),
      env: { DB: db },
    } as any);

    assert.equal(res.status, 200);
    assert.ok((res.headers.get('cache-control') || '').includes('s-maxage=300'));
    const body: any = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.version, 'v2.3');
    assert.equal(body.data.effectiveDate, '2026-12-10');
    assert.equal(body.data.legalEntityNameVi, '\u0110\u01a1n v\u1ecb M\u1eabu');
    assert.equal(body.data.customNoticeVi, 'Th\u00f4ng b\u00e1o m\u1edbi');
    assert.ok(!body.data.title.includes('<'), 'Angle brackets must be stripped');
    assert.equal(body.data.secretFieldShouldNotLeak, undefined, 'Projection must drop unknown fields');
  });

  await runTest('T6: POST /api/legal/terms-acceptance enforces 401/413 and logs TERMS_ACCEPTED to security_logs', async () => {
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

    const jwtSecret = 'test_terms_acceptance_jwt_secret_key_32bytes';
    const token = await createSignedToken('usr_terms_1', jwtSecret);
    sqlite
      .prepare(
        "INSERT INTO members (id, username, display_name, email, role, status, session_token) VALUES (?, ?, ?, ?, 'USER', 'ACTIVE', ?)"
      )
      .run('usr_terms_1', 'buyer01', 'Buyer One', 'buyer@example.com', token);

    const db = createMockD1(sqlite);

    // 1. Unauthenticated -> 401
    const unauthRes = await termsAcceptancePost({
      request: new Request('https://universal-mall-shop.pages.dev/api/legal/terms-acceptance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: 'v2.0', lang: 'vi' }),
      }),
      env: { DB: db, JWT_SECRET: jwtSecret },
    } as any);
    assert.equal(unauthRes.status, 401);

    // 2. Oversized body (> 4 KB) -> 413
    const bigRes = await termsAcceptancePost({
      request: new Request('https://universal-mall-shop.pages.dev/api/legal/terms-acceptance', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ version: 'v2.0', padding: 'x'.repeat(5000) }),
      }),
      env: { DB: db, JWT_SECRET: jwtSecret },
    } as any);
    assert.equal(bigRes.status, 413);

    // 3. Valid authenticated acceptance -> 200 & security_logs row inserted
    const okRes = await termsAcceptancePost({
      request: new Request('https://universal-mall-shop.pages.dev/api/legal/terms-acceptance', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'cf-connecting-ip': '203.0.113.10',
        },
        body: JSON.stringify({ version: 'v2.0', effectiveDate: '2026-12-05', lang: 'en' }),
      }),
      env: { DB: db, JWT_SECRET: jwtSecret },
    } as any);
    assert.equal(okRes.status, 200);
    const okBody: any = await okRes.json();
    assert.equal(okBody.success, true);
    assert.equal(okBody.recorded, true);
    assert.ok(String(okBody.id).startsWith('terms_acc_'));

    const row = sqlite
      .prepare("SELECT action, target_id, actor_email, ip_address, details FROM security_logs WHERE id = ?")
      .get(okBody.id) as any;
    assert.equal(row.action, 'TERMS_ACCEPTED');
    assert.equal(row.target_id, 'usr_terms_1');
    assert.equal(row.actor_email, 'buyer@example.com');
    assert.equal(row.ip_address, '203.0.113.10');
    const details = JSON.parse(row.details);
    assert.equal(details.version, 'v2.0');
    assert.equal(details.lang, 'en');
  });

  await runTest('T7: Edge Worker wires /dieu-khoan, /terms, /en/* SSR SEO, sitemap & legal API routes', () => {
    const workerSrc = fs.readFileSync(path.join(REPO_ROOT, 'functions/_worker.ts'), 'utf8');
    assert.ok(workerSrc.includes("pathname === '/api/legal/terms-config'"));
    assert.ok(workerSrc.includes("pathname === '/api/legal/terms-acceptance'"));
    assert.ok(workerSrc.includes("pathname === '/dieu-khoan'"));
    assert.ok(workerSrc.includes("pathname === '/en/dieu-khoan'"));
    assert.ok(workerSrc.includes("pathname === '/terms'"));
    assert.ok(workerSrc.includes("pathname === '/en/terms'"));
    assert.ok(workerSrc.includes('`${BASE_URL}/dieu-khoan`'));
    assert.ok(workerSrc.includes('`${BASE_URL}/en/dieu-khoan`'));
    assert.ok(workerSrc.includes('termsVi:'));
    assert.ok(workerSrc.includes('Terms of Service (22 Articles)'));
  });

  console.log(`\n🎉 ALL ${passed}/7 TERMS OF SERVICE VERIFICATION TESTS PASSED!\n`);
}

main().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
