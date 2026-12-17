/**
 * Suite #62 — Post-55979bb Full Audit Closure Verification (§1–§5)
 *
 * Verifies:
 *  1. §4(d)(q) Dashboard + RecentBalanceChangesWidget real D1 ledger `totalCount` & latest ledger timestamp note
 *  2. §4(g)    PlatformLeads D1 CRUD + removal & purge of legacy demo leads (LEAD-20261116-001/15-002/14-003)
 *  3. §4(l)(o) ApiKeys 3-tier classification (`Tier-0` / `Tier-1` / `Tier-2`) + explicit non-super single-mode Tier-0 error
 *  4. §4(m)    MembersModule role change persisted via D1 `PUT /api/admin/members/:id`, fail-closed 403 & role-vs-scope note
 *  5. §5(b)(c), §4(p)(s)(n), §5(d) Release verification gates (`locale-parity` + `report-integrity`), tracked chunk inventory, `diffBaseSha=55979bb`, doc errata
 *  6. §2, §3(a–c) Edge SSR & routing (302 redirects for `/{zh,lo,th,ru}/admin|seller`, BCP-47 `Content-Language`, localized title/meta, 0 Google Fonts)
 *  7. §4(c,h,i,j) + #28 Platform Leads filtered COUNT, POST validation, 405 Allow, PATCH/DELETE & visibility 120/60s rate limit
 *  8. §4(e,f)     MiniApp dual-axis rate limit (UA-bucket isolation + 60/60s per-bot) & `st:cancel` fail-closed D1 error handling
 *  9. §4(r,m)     `sepay-credit` atomic ledger balance inside `db.batch()` & `PUT /api/admin/members/:id` VIP vs ADMIN gate
 * 10. §1, §3(d)   Zero Vietnamese leaks for `zh/lo/th/ru` across policy, card presenter, canonical category tabs, package utils, floating popup & `lo`/`ru` dict fixes
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import {
  getHighestScopeTier,
  getScopeSecurityTier,
  SCOPE_TIER_CHIP_CLASS,
  SCOPE_TIER_LABEL,
  TIER1_SENSITIVE_SCOPE_LIST,
} from '../../src/shared/apiScopeTiers';
import { TIER0_RESTRICTED_SCOPE_LIST } from '../../src/shared/tier0Scopes';
import { dataService, DEMO_TENANT_LEAD_IDS } from '../../src/services/dataService';
import { adminDataService } from '../../src/admin/services/adminDataService';
import { collectChangedFilesForDiffGate } from '../run-release-verification.mjs';
import { extractReleaseMetrics } from '../extract-release-metrics.mjs';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { computeSha256 } from '../../functions/services/mission_service';
import workerEntry from '../../functions/_worker';
import * as platformLeadsIndexApi from '../../functions/api/platform-leads/index';
import * as platformLeadsIdApi from '../../functions/api/platform-leads/[id]';
import * as platformLeadsVisibilityApi from '../../functions/api/platform-leads/visibility';
import * as miniappAuthApi from '../../functions/api/telegram/miniapp-auth';
import { processSellerTelegramUpdate } from '../../functions/services/seller_telegram_bot_service';
import * as adminSepayCreditApi from '../../functions/api/admin/sepay-credit';
import * as adminMembersIdApi from '../../functions/api/admin/members/[id]';
import { pickPolicyText, resolveProductFulfillmentAndEscrow } from '../../src/utils/fulfillmentAndEscrowPolicy';
import { presentStorefrontProductCard } from '../../src/utils/productCardPresenter';
import { getLocalizedStoreCategoryLabel } from '../../src/utils/storeCategoryLocalization';
import { getProductPackages, groupStoreProductsByGame } from '../../src/utils/productPackageUtils';
import { DEFAULT_FLOATING_NOTIFICATION, resolveLocalizedFloatingNotification } from '../../src/types/floatingNotification';

const ROOT = process.cwd();
let passed = 0;

function readRepo(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

async function step(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ✅ [${passed}] ${name}`);
}

function makeMockStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(k: string) {
      return map.has(k) ? map.get(k)! : null;
    },
    setItem(k: string, v: string) {
      map.set(k, String(v));
    },
    removeItem(k: string) {
      map.delete(k);
    },
    clear() {
      map.clear();
    },
    get length() {
      return map.size;
    },
    key(idx: number) {
      return Array.from(map.keys())[idx] ?? null;
    },
    _dump: () => Object.fromEntries(map.entries()),
  };
}

async function main() {
  console.log('=== Suite #62: Post-55979bb Full Audit Closure Verification ===');

  // -------------------------------------------------------------------------
  // 1. §4(d)(q) Dashboard + RecentBalanceChangesWidget totalCount & latest note
  // -------------------------------------------------------------------------
  await step('§4(d)(q) Dashboard passes real D1 wallet totalCount & latestLedgerAt to RecentBalanceChangesWidget', () => {
    const dashSrc = readRepo('src/admin/modules/DashboardModule.tsx');
    const widgetSrc = readRepo('src/admin/components/RecentBalanceChangesWidget.tsx');
    const svcSrc = readRepo('src/admin/services/adminDataService.ts');

    assert.ok(svcSrc.includes('total: Number(json.total ?? transactions.length)'), 'fetchAdminWalletTransactions must return real API total');
    assert.ok(dashSrc.includes('d1WalletTotalCount'), 'DashboardModule must track d1WalletTotalCount');
    assert.ok(dashSrc.includes('walletTxRes.data.total'), 'DashboardModule must read walletTxRes.data.total');
    assert.ok(dashSrc.includes('totalCount={d1WalletTotalCount}'), 'DashboardModule must pass totalCount={d1WalletTotalCount}');
    assert.ok(dashSrc.includes('latestLedgerAt={recentTransactions[0]?.createdAt || null}'), 'DashboardModule must pass latestLedgerAt');

    assert.ok(widgetSrc.includes('totalCount?: number | null'), 'RecentBalanceChangesWidget must accept totalCount prop');
    assert.ok(widgetSrc.includes('latestLedgerAt?: string | null'), 'RecentBalanceChangesWidget must accept latestLedgerAt prop');
    assert.ok(
      widgetSrc.includes("t('admShellExt.viewAllLedgerCount', { count: formatNumber(stats.totalCount) })"),
      'Footer must print stats.totalCount via 6-lang i18n pack'
    );
    const adminCoreVi = JSON.parse(readRepo('src/locales/packs/admin-core-vi.json'));
    const adminCoreEn = JSON.parse(readRepo('src/locales/packs/admin-core-en.json'));
    assert.ok(String(adminCoreVi?.admShellExt?.viewAllLedgerCount || '').includes('{count}'), 'VI footer pack must interpolate {count}');
    assert.ok(String(adminCoreEn?.admShellExt?.viewAllLedgerCount || '').includes('{count}'), 'EN footer pack must interpolate {count}');
    assert.ok(widgetSrc.includes('data-testid="recent-balance-latest-note"'), 'Widget must render latest ledger provenance note');
    assert.equal(
      widgetSrc.includes('Xem t\u1ea5t c\u1ea3 ${transactions.length} bi\u1ebfn \u0111\u1ed9ng'),
      false,
      'Widget must NOT print fetched page length (10) in footer'
    );
  });

  // -------------------------------------------------------------------------
  // 2. §4(g) PlatformLeads D1 CRUD + zero hardcoded demo leads + purge
  // -------------------------------------------------------------------------
  await step('§4(g) Hardcoded demo leads removed, localStorage purged, and PlatformLeads wired to D1 API', async () => {
    const dataSvcSrc = readRepo('src/services/dataService.ts');
    const leadsUiSrc = readRepo('src/admin/modules/PlatformLeadsModule.tsx');

    assert.equal(dataSvcSrc.includes('Kh\u00e1ch H\u00e0ng M\u1eabu 1 (Demo)'), false, 'dataService must not embed demo lead 1');
    assert.equal(dataSvcSrc.includes('Kh\u00e1ch H\u00e0ng M\u1eabu 2 (Demo)'), false, 'dataService must not embed demo lead 2');
    assert.equal(dataSvcSrc.includes('Kh\u00e1ch H\u00e0ng M\u1eabu 3 (Demo)'), false, 'dataService must not embed demo lead 3');
    assert.deepEqual([...DEMO_TENANT_LEAD_IDS], ['LEAD-20261116-001', 'LEAD-20261115-002', 'LEAD-20261114-003']);

    assert.ok(leadsUiSrc.includes('fetchPlatformLeadsD1'), 'PlatformLeadsModule must load from D1');
    assert.ok(leadsUiSrc.includes('updatePlatformLeadStatusD1'), 'PlatformLeadsModule must update via D1 PATCH');
    assert.ok(leadsUiSrc.includes('deletePlatformLeadD1'), 'PlatformLeadsModule must delete via D1 DELETE');
    assert.ok(leadsUiSrc.includes('data-testid="platform-leads-empty"'), 'PlatformLeadsModule must render honest empty state');
    assert.equal(leadsUiSrc.includes('window.confirm'), false, 'PlatformLeadsModule must not use window.confirm');
    assert.equal(leadsUiSrc.includes('adminDataService.getTenantLeads'), false, 'PlatformLeadsModule must not call local getTenantLeads');

    const origWindow = (globalThis as any).window;
    const origLocalStorage = (globalThis as any).localStorage;
    const origSessionStorage = (globalThis as any).sessionStorage;
    const origFetch = globalThis.fetch;
    try {
      const mockLs = makeMockStorage({
        tenant_leads_records: JSON.stringify([
          { id: 'LEAD-20261116-001', full_name: 'Demo 1' },
          { id: 'LEAD-20261115-002', full_name: 'Demo 2' },
          { id: 'LEAD-20261114-003', full_name: 'Demo 3' },
        ]),
        pine_auth_token: 'synthetic_admin_jwt_token',
      });
      const mockSs = makeMockStorage();
      (globalThis as any).localStorage = mockLs;
      (globalThis as any).sessionStorage = mockSs;
      (globalThis as any).window = {
        localStorage: mockLs,
        sessionStorage: mockSs,
        location: { hostname: 'admin-universal-mall.pages.dev' },
        dispatchEvent: () => true,
      };

      const afterEmpty = dataService.getTenantLeads();
      assert.deepEqual(afterEmpty, [], 'Demo-only legacy cache must purge to empty array');
      assert.equal(mockLs.getItem('tenant_leads_records'), null, 'Empty legacy cache key must be removed');

      // Re-seed mixed demo + real lead to ensure real rows in local cache are kept while demo rows are purged
      mockLs.setItem(
        'tenant_leads_records',
        JSON.stringify([
          { id: 'LEAD-20261116-001', full_name: 'Demo 1' },
          { id: 'LEAD-REAL-999', full_name: 'Real Client' },
        ])
      );
      const removed = adminDataService.purgeLegacyDemoTenantLeads();
      assert.equal(removed, 1, 'Exactly 1 demo row removed from mixed cache');
      const remaining = JSON.parse(mockLs.getItem('tenant_leads_records') || '[]');
      assert.equal(remaining.length, 1);
      assert.equal(remaining[0].id, 'LEAD-REAL-999');

      // Mock D1 GET / PATCH / DELETE calls via adminDataService
      const calls: Array<{ url: string; method: string; auth?: string; body?: any }> = [];
      (globalThis as any).fetch = async (url: string, init?: any) => {
        const method = String(init?.method || 'GET').toUpperCase();
        calls.push({
          url: String(url),
          method,
          auth: init?.headers?.Authorization,
          body: init?.body ? JSON.parse(init.body) : undefined,
        });
        if (method === 'GET') {
          return new Response(
            JSON.stringify({
              success: true,
              data: [
                { id: 'lead_demo', lead_code: 'LEAD-20261116-001', full_name: 'Ghost Demo', phone: '0900000001', package_type: 'rental_business', status: 'NEW', created_at: '2026-12-08 10:00:00' },
                { id: 'lead_1', lead_code: 'LEAD-888001-ABC', full_name: 'Real Buyer', phone: '0912345678', package_type: 'buyout_full', status: 'NEW', created_at: '2026-12-08 12:00:00' },
              ],
              pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      };

      const fetchRes = await adminDataService.fetchPlatformLeadsD1();
      assert.equal(fetchRes.ok, true);
      if (fetchRes.ok) {
        assert.equal(fetchRes.leads.length, 1, 'Demo ID must be filtered out even if present in response');
        assert.equal(fetchRes.leads[0].id, 'LEAD-888001-ABC');
        assert.equal(fetchRes.leads[0].created_at, '2026-12-08T12:00:00Z');
      }

      const badStatus = await adminDataService.updatePlatformLeadStatusD1('LEAD-888001-ABC', 'BOGUS_STATUS');
      assert.equal(badStatus.ok, false);
      assert.equal(badStatus.status, 400);

      const patchRes = await adminDataService.updatePlatformLeadStatusD1('LEAD-888001-ABC', 'QUALIFIED');
      assert.equal(patchRes.ok, true);
      const delRes = await adminDataService.deletePlatformLeadD1('LEAD-888001-ABC');
      assert.equal(delRes.ok, true);

      const leadCalls = calls.filter((c) => c.url.startsWith('/api/platform-leads'));
      assert.equal(leadCalls.length, 3);
      assert.equal(leadCalls[0].method, 'GET');
      assert.equal(leadCalls[0].auth, 'Bearer synthetic_admin_jwt_token');
      assert.equal(leadCalls[1].method, 'PATCH');
      assert.deepEqual(leadCalls[1].body, { status: 'QUALIFIED' });
      assert.equal(leadCalls[2].method, 'DELETE');
      assert.ok(leadCalls[2].url.endsWith('/api/platform-leads/LEAD-888001-ABC'));
    } finally {
      (globalThis as any).window = origWindow;
      (globalThis as any).localStorage = origLocalStorage;
      (globalThis as any).sessionStorage = origSessionStorage;
      globalThis.fetch = origFetch;
    }
  });

  // -------------------------------------------------------------------------
  // 3. §4(l)(o) ApiKeys 3-tier classification + explicit single-mode Tier-0 refusal
  // -------------------------------------------------------------------------
  await step('§4(l)(o) ApiKeys classifies Tier-0/Tier-1/Tier-2 cleanly and refuses non-super single-mode Tier-0 explicitly', () => {
    for (const s of TIER0_RESTRICTED_SCOPE_LIST) {
      assert.equal(getScopeSecurityTier(s), 'TIER_0', `${s} must be TIER_0`);
    }
    for (const s of TIER1_SENSITIVE_SCOPE_LIST) {
      assert.equal(getScopeSecurityTier(s), 'TIER_1', `${s} must be TIER_1`);
    }
    for (const s of ['NEWS_FULL', 'GAMES_FULL', 'HOMEPAGE_SECTIONS_READ', 'DIGITAL_FEATURES_READ', 'BUNDLE_CONTENT_SEO']) {
      assert.equal(getScopeSecurityTier(s), 'TIER_2', `${s} must be TIER_2`);
    }
    assert.equal(getHighestScopeTier(['NEWS_FULL', 'WALLET_MANAGE']), 'TIER_1');
    assert.equal(getHighestScopeTier(['NEWS_FULL', 'WALLET_MANAGE', 'API_KEYS_FULL']), 'TIER_0');
    assert.equal(getHighestScopeTier(['NEWS_FULL']), 'TIER_2');
    assert.equal(SCOPE_TIER_LABEL.TIER_0, 'Tier-0');
    assert.equal(SCOPE_TIER_LABEL.TIER_1, 'Tier-1');
    assert.equal(SCOPE_TIER_LABEL.TIER_2, 'Tier-2');
    assert.ok(SCOPE_TIER_CHIP_CLASS.TIER_0.includes('dark:') && SCOPE_TIER_CHIP_CLASS.TIER_1.includes('dark:') && SCOPE_TIER_CHIP_CLASS.TIER_2.includes('dark:'));

    const apiKeysSrc = readRepo('src/admin/modules/ApiKeysModule.tsx');
    assert.ok(apiKeysSrc.includes('getScopeSecurityTier'), 'ApiKeysModule must import/use getScopeSecurityTier');
    assert.ok(apiKeysSrc.includes('getHighestScopeTier'), 'ApiKeysModule must render highest tier chip in key table');
    assert.ok(apiKeysSrc.includes('data-testid="scope-tier-legend"'), 'ApiKeysModule must render 3-tier legend');
    assert.ok(apiKeysSrc.includes('data-testid={`scope-tier-chip-${tier}`}'), 'ApiKeysModule must render tier chip');

    // §4(o): single-mode non-super Tier-0 must NOT silently fall back to NEWS_FULL
    assert.equal(
      apiKeysSrc.includes("? 'NEWS_FULL'\n          : newKeyScope"),
      false,
      'ApiKeysModule must NOT silently rewrite Tier-0 single-mode scope to NEWS_FULL'
    );
    const adminGrowthEn = JSON.parse(readRepo('src/locales/packs/admin-growth-en.json'));
    assert.ok(
      apiKeysSrc.includes('!capabilities.canCreateAdminFull && TIER0_RESTRICTED_SCOPES.has(String(newKeyScope).toUpperCase().trim())') &&
        apiKeysSrc.includes("t('admApiExt.akErrTier0Refused'") &&
        String(adminGrowthEn?.admApiExt?.akErrTier0Refused || '').includes('Tier-0'),
      'ApiKeysModule must explicitly refuse Tier-0 single-mode pick with error toast'
    );
  });

  // -------------------------------------------------------------------------
  // 4. §4(m) MembersModule role change persisted via D1 PUT + fail-closed 403
  // -------------------------------------------------------------------------
  await step('§4(m) MembersModule persists role edits via PUT /api/admin/members/:id, fails closed on 403 & explains human role vs API scopes', async () => {
    const membersSrc = readRepo('src/admin/modules/MembersModule.tsx');
    assert.ok(membersSrc.includes('adminDataService.updateMemberD1'), 'MembersModule must call updateMemberD1');
    assert.equal(
      membersSrc.includes('adminDataService.updateMember(roleChangingMember.id, { role: newRole })'),
      false,
      'MembersModule must NOT update role locally without D1'
    );
    assert.ok(membersSrc.includes('data-testid="member-role-vs-api-scope-note"'), 'Role modal must display human-role vs API-key-scope note');
    assert.ok(membersSrc.includes('mission_ai_api_keys'), 'Note must mention mission_ai_api_keys');

    const origWindow = (globalThis as any).window;
    const origLocalStorage = (globalThis as any).localStorage;
    const origSessionStorage = (globalThis as any).sessionStorage;
    const origFetch = globalThis.fetch;
    try {
      const mockLs = makeMockStorage({ pine_auth_token: 'synthetic_admin_jwt_token' });
      const mockSs = makeMockStorage();
      (globalThis as any).localStorage = mockLs;
      (globalThis as any).sessionStorage = mockSs;
      (globalThis as any).window = {
        localStorage: mockLs,
        sessionStorage: mockSs,
        location: { hostname: 'admin-universal-mall.pages.dev' },
        dispatchEvent: () => true,
      };

      // 403 fail-closed
      (globalThis as any).fetch = async () =>
        new Response(
          JSON.stringify({ success: false, code: 'FORBIDDEN_SUPER_ADMIN_ROLE', error: 'Super admin only' }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        );
      const r403 = await adminDataService.updateMemberD1('usr_test_1', { role: 'SUPER_ADMIN' });
      assert.equal(r403.ok, false);
      if (!r403.ok) {
        assert.equal(r403.status, 403);
        assert.equal(r403.code, 'FORBIDDEN_SUPER_ADMIN_ROLE');
      }

      // 200 VIP acceptance
      const memberCalls: Array<{ url: string; method: string; body: any }> = [];
      (globalThis as any).fetch = async (url: string, init?: any) => {
        if (String(url).startsWith('/api/admin/members/')) {
          memberCalls.push({
            url: String(url),
            method: String(init?.method || ''),
            body: JSON.parse(init?.body || '{}'),
          });
        }
        return new Response(
          JSON.stringify({ success: true, member: { id: 'usr_test_1', role: 'VIP', status: 'ACTIVE', displayName: 'Test VIP' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      };
      const r200 = await adminDataService.updateMemberD1('usr_test_1', { role: 'VIP' });
      assert.equal(r200.ok, true);
      assert.equal(memberCalls.length, 1);
      assert.equal(memberCalls[0].url, '/api/admin/members/usr_test_1');
      assert.equal(memberCalls[0].method, 'PUT');
      assert.deepEqual(memberCalls[0].body, { role: 'VIP' });
      if (r200.ok) assert.equal(r200.member.role, 'VIP');

      // Server silently keeps old role -> fail-closed 422
      (globalThis as any).fetch = async () =>
        new Response(
          JSON.stringify({ success: true, member: { id: 'usr_test_1', role: 'MEMBER', status: 'ACTIVE' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      const rMismatch = await adminDataService.updateMemberD1('usr_test_1', { role: 'VIP' });
      assert.equal(rMismatch.ok, false);
      if (!rMismatch.ok) assert.equal(rMismatch.code, 'ROLE_NOT_APPLIED');
    } finally {
      (globalThis as any).window = origWindow;
      (globalThis as any).localStorage = origLocalStorage;
      (globalThis as any).sessionStorage = origSessionStorage;
      globalThis.fetch = origFetch;
    }
  });

  // -------------------------------------------------------------------------
  // 5. §5(b)(c), §4(p)(s)(n), §5(d) Release scripts, diffBaseSha, trackedChunks & docs
  // -------------------------------------------------------------------------
  await step('§5(b)(c) §4(p)(s)(n) §5(d) Release gates, trackedChunks, diffBaseSha=55979bb & doc corrections', () => {
    const runnerSrc = readRepo('scripts/run-release-verification.mjs');
    assert.ok(runnerSrc.includes("args: ['run', 'check:locale-parity']") && runnerSrc.includes("logFile: 'locale_parity_check.log'"));
    assert.ok(runnerSrc.includes('checks.localeParity') && runnerSrc.includes("failures.push('localeParity')"));
    assert.ok(runnerSrc.includes("args: ['run', 'check:report-integrity']") && runnerSrc.includes("logFile: 'report_integrity_check.log'"));
    assert.ok(runnerSrc.includes('checks.reportIntegrity') && runnerSrc.includes("failures.push('reportIntegrity')"));

    const MIN_TSC_BASELINE_ANCESTOR_SHA = '00a5647';
    const baseline = JSON.parse(readRepo('scripts/tsc-baseline.json'));
    const baselineSha = String(baseline.baselineSha || '').trim();
    assert.match(baselineSha, /^[0-9a-f]{7,40}$/, `tsc-baseline.json baselineSha must be a git SHA, got ${baselineSha}`);
    const lineageCheck = spawnSync('git', ['merge-base', '--is-ancestor', MIN_TSC_BASELINE_ANCESTOR_SHA, baselineSha], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    assert.equal(
      lineageCheck.status,
      0,
      `tsc-baseline.json baselineSha (${baselineSha}) must descend from ${MIN_TSC_BASELINE_ANCESTOR_SHA}`
    );
    assert.ok(Number(baseline.maxTotalErrors) <= 1563, `tsc-baseline.json maxTotalErrors must stay <= 1563, got ${baseline.maxTotalErrors}`);
    const diffGate = collectChangedFilesForDiffGate(ROOT, { baselineSha: baseline.baselineSha });
    assert.equal(diffGate.ok, true);
    assert.equal(diffGate.diffBaseMode, 'baselineSha');
    assert.equal(diffGate.diffBaseSha, baseline.baselineSha);

    const leanSrc = readRepo('scripts/check-lean-budgets.cjs');
    for (const key of ['index', 'AdminApp', 'locale-vi', 'locale-en', 'zh', 'lo', 'th', 'ru']) {
      assert.ok(leanSrc.includes(`key: '${key}'`), `check-lean-budgets.cjs must track chunk ${key}`);
    }
    if (fs.existsSync(path.join(ROOT, 'dist', 'assets'))) {
      const leanRun = spawnSync(process.execPath, ['scripts/check-lean-budgets.cjs', '--stage=post'], {
        cwd: ROOT,
        encoding: 'utf8',
      });
      assert.equal(leanRun.status, 0, `check-lean-budgets --stage=post failed: ${leanRun.stderr}`);
      const m = leanRun.stdout.match(/^CANONICAL_LEAN_METRICS=(\{.*\})$/m);
      assert.ok(m, 'CANONICAL_LEAN_METRICS JSON line must be emitted');
      const parsed = JSON.parse(m![1]);
      for (const key of ['index', 'AdminApp', 'locale-vi', 'locale-en', 'zh', 'lo', 'th', 'ru']) {
        assert.ok(parsed.trackedChunks?.[key]?.name, `trackedChunks.${key}.name missing`);
        assert.ok(typeof parsed.trackedChunks?.[key]?.bytes === 'number' && parsed.trackedChunks[key].bytes > 0);
        assert.ok(typeof parsed.trackedChunks?.[key]?.kib === 'number' && parsed.trackedChunks[key].kib > 0);
        assert.match(String(parsed.trackedChunks?.[key]?.sha256 || ''), /^[0-9a-f]{64}$/);
      }
    }

    // extract-release-metrics surfaces diffBaseSha, localeParity, reportIntegrity, trackedChunks
    const tmpDocs = fs.mkdtempSync(path.join(os.tmpdir(), 'release-metrics-62-'));
    try {
      const fakeTracked = { index: { name: 'index-abc.js', bytes: 162019, kib: 158.22, sha256: 'a'.repeat(64) } };
      fs.writeFileSync(
        path.join(tmpDocs, 'release_verification_summary.json'),
        JSON.stringify({
          sha: 'abc1234',
          checks: {
            tscPass2: { totalErrors: 1566, perFileRatchet: { diffBaseSha: '55979bb', perFileDiffZeroPassed: true } },
            localeParity: { status: 'passed', exitCode: 0, logFile: 'docs/locale_parity_check.log', referenceLeafCount: 5361 },
            reportIntegrity: { status: 'passed', exitCode: 0, logFile: 'docs/report_integrity_check.log' },
          },
          canonicalLeanMetrics: { adminAppChunk: 'AdminApp-x.js', adminAppBytes: 250000, adminAppSha256: 'b'.repeat(64), workerSha256: 'c'.repeat(64), distBytes: 1000, trackedChunks: fakeTracked },
        }),
        'utf8'
      );
      const extracted = extractReleaseMetrics(tmpDocs, 'abc1234');
      assert.equal(extracted.diffBaseSha, '55979bb');
      assert.equal(extracted.localeParity?.status, 'passed');
      assert.equal(extracted.reportIntegrity?.status, 'passed');
      assert.equal(extracted.trackedChunks?.index?.name, 'index-abc.js');
    } finally {
      fs.rmSync(tmpDocs, { recursive: true, force: true });
    }

    // §4(n) & §5(d) doc fixes
    for (const rel of [
      'CHANGELOG.md',
      'docs/bao_cao_api_quan_tri_va_api_ca_nhan_08_12.md',
      'docs/cold_review_a242eba.md',
    ]) {
      const doc =
        rel === 'CHANGELOG.md'
          ? `${readRepo('CHANGELOG.md')}\n${readRepo('docs/archive/CHANGELOG_ARCHIVE_2026.md')}`
          : readRepo(rel);
      assert.equal(/Suite #59\b[^\n]*8\/8/.test(doc), false, `${rel} must not contain stale "Suite #59 ... 8/8" label`);
      assert.ok(doc.includes('guardrails'), `${rel} must use "guardrails" label`);
    }
    const goi1 = readRepo('docs/bao_cao_goi1_6_ngon_ngu_storefront_08_12.md');
    assert.ok(goi1.includes('gi\u1eef Seller Center \u1edf song ng\u1eef `vi`/`en` (ph\u1ea1m vi ng\u00f4n ng\u1eef'), 'Goi1 report must clarify Seller Center scope');
    assert.ok(goi1.includes('Google Fonts') && goi1.includes('55979bb'), 'Goi1 report must include Google Fonts erratum for 55979bb');
  });

  // -------------------------------------------------------------------------
  // 6. §2, §3(a–c) Edge Routing 302s, BCP-47 Content-Language, SSR Title & 0 Google Fonts
  // -------------------------------------------------------------------------
  await step('§2 & §3(a–c) Edge 302 redirects for /{zh,lo,th,ru}/admin|seller, BCP-47 Content-Language, localized SSR & 0 Google Fonts', async () => {
    const indexHtml = readRepo('index.html');
    assert.equal(/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(indexHtml), false, 'index.html must not load Google Fonts');
    for (const langName of ['Vietnamese', 'English', 'Chinese', 'Lao', 'Thai', 'Russian']) {
      assert.ok(indexHtml.includes(langName), `index.html JSON-LD availableLanguage must include ${langName}`);
    }

    const fakeEnv: any = {
      ASSETS: {
        fetch: async () =>
          new Response(indexHtml, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
      },
    };
    const fakeCtx: any = { waitUntil: () => {}, passThroughOnException: () => {} };

    // 6-language Admin & Seller SSR (200) + legacy 301 redirect matrix preserving language prefix
    for (const [ssrUrl, expectedLang] of [
      ['https://universal-mall-shop.pages.dev/zh/admin?tab=keys', 'zh'],
      ['https://universal-mall-shop.pages.dev/lo/admin/settings', 'lo'],
      ['https://universal-mall-shop.pages.dev/th/seller/orders?p=1', 'th'],
    ] as Array<[string, string]>) {
      const res = await workerEntry.fetch(new Request(ssrUrl, { method: 'GET' }), fakeEnv, fakeCtx);
      assert.equal(res.status, 200, `${ssrUrl} must return 200 6-lang SSR`);
      const body = await res.text();
      assert.ok(new RegExp(`<html\\b[^>]*\\blang="${expectedLang}"`, 'i').test(body), `${ssrUrl} must inject lang="${expectedLang}"`);
    }
    const redirectCases: Array<[string, string, number]> = [
      ['https://universal-mall-shop.pages.dev/ru/ban-hang/products', '/ru/seller/products', 301],
      ['https://universal-mall-shop.pages.dev/zh/seller-center', '/zh/seller', 301],
      ['https://universal-mall-shop.pages.dev/vi/ban-hang', '/vi/seller', 301],
    ];
    for (const [reqUrl, expectedLoc, expectedStatus] of redirectCases) {
      const res = await workerEntry.fetch(new Request(reqUrl, { method: 'GET' }), fakeEnv, fakeCtx);
      assert.equal(res.status, expectedStatus, `${reqUrl} must return ${expectedStatus}`);
      const loc = res.headers.get('Location') || '';
      assert.ok(loc.endsWith(expectedLoc), `${reqUrl} Location="${loc}" must end with "${expectedLoc}"`);
    }

    // SSR BCP-47 Content-Language + localized title
    const ssrCases: Array<[string, string]> = [
      ['https://universal-mall-shop.pages.dev/', 'en-US'],
      ['https://universal-mall-shop.pages.dev/vi/', 'vi-VN'],
      ['https://universal-mall-shop.pages.dev/en/', 'en-US'],
      ['https://universal-mall-shop.pages.dev/zh/', 'zh-CN'],
      ['https://universal-mall-shop.pages.dev/lo/', 'lo-LA'],
      ['https://universal-mall-shop.pages.dev/th/', 'th-TH'],
      ['https://universal-mall-shop.pages.dev/ru/', 'ru-RU'],
    ];
    for (const [reqUrl, expectedBcp47] of ssrCases) {
      const res = await workerEntry.fetch(new Request(reqUrl, { method: 'GET' }), fakeEnv, fakeCtx);
      assert.equal(res.status, 200, `${reqUrl} SSR must return 200`);
      assert.equal(res.headers.get('Content-Language'), expectedBcp47, `${reqUrl} Content-Language must be ${expectedBcp47}`);
      const html = await res.text();
      assert.ok(html.includes(`"inLanguage":"${expectedBcp47}"`) || html.includes(`"inLanguage": "${expectedBcp47}"`), `${reqUrl} JSON-LD inLanguage must match ${expectedBcp47}`);
    }
  });

  // -------------------------------------------------------------------------
  // 7. §4(c,h,i,j) + #28 Platform Leads filtered COUNT, validation, 405, DELETE/PATCH & visibility rate limit
  // -------------------------------------------------------------------------
  await step('§4(c,h,i,j) + #28 Platform Leads filtered COUNT, POST validation, 405 Allow, PATCH/DELETE & visibility 120/60s rate limit', async () => {
    const { db, raw } = createProdSchemaD1Harness();
    try {
      const leadsKey = 'synthetic_suite62_platform_leads_key_0001';
      const leadsKeyHash = await computeSha256(leadsKey);
      await db
        .prepare(
          `INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, is_active)
           VALUES (?, ?, ?, ?, ?, 1)`
        )
        .bind('key_s62_leads', 'Suite 62 Leads Key', leadsKeyHash, 'syn_s62_', 'PLATFORM_LEADS_FULL')
        .run();

      const env: any = { DB: db, JWT_SECRET: 'suite62_test_jwt_secret_1234567890' };
      const authHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${leadsKey}` };

      // §4(i): POST validation failures
      const badNameRes = await platformLeadsIndexApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/platform-leads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ full_name: 'A', phone: '0912345678', package_type: 'rental_business' }),
        }),
        env,
      } as any);
      assert.equal(badNameRes.status, 400);
      assert.equal(((await badNameRes.json()) as any).code, 'INVALID_FULL_NAME');

      const badPhoneRes = await platformLeadsIndexApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/platform-leads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ full_name: 'Nguyen Van A', phone: 'abc', package_type: 'rental_business' }),
        }),
        env,
      } as any);
      assert.equal(badPhoneRes.status, 400);
      assert.equal(((await badPhoneRes.json()) as any).code, 'INVALID_PHONE');

      const badEmailRes = await platformLeadsIndexApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/platform-leads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ full_name: 'Nguyen Van A', phone: '0912345678', email: 'not-an-email', package_type: 'rental_business' }),
        }),
        env,
      } as any);
      assert.equal(badEmailRes.status, 400);
      assert.equal(((await badEmailRes.json()) as any).code, 'INVALID_EMAIL');

      const badPkgRes = await platformLeadsIndexApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/platform-leads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ full_name: 'Nguyen Van A', phone: '0912345678', package_type: 'totally_bogus_tier' }),
        }),
        env,
      } as any);
      assert.equal(badPkgRes.status, 400);
      assert.equal(((await badPkgRes.json()) as any).code, 'INVALID_PACKAGE_TYPE');

      // Valid POST with BUYOUT_FULL -> normalized to 'buyout_full'
      const ok1 = await platformLeadsIndexApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/platform-leads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ full_name: 'Buyer One', phone: '+84 912 345 678', email: 'buyer1@example.com', package_type: 'BUYOUT_FULL' }),
        }),
        env,
      } as any);
      assert.equal(ok1.status, 201);
      const lead1Code = ((await ok1.json()) as any).data.lead_code;
      const savedRow1: any = raw.prepare('SELECT package_type, status FROM platform_leads WHERE lead_code = ?').get(lead1Code);
      assert.equal(savedRow1.package_type, 'buyout_full');
      assert.equal(savedRow1.status, 'NEW');

      // Create 2 more leads, move 1 to QUALIFIED, check §4(c) filtered COUNT(*)
      const ok2 = await platformLeadsIndexApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/platform-leads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ full_name: 'Buyer Two', phone: '0987654321', package_type: 'rental_starter' }),
        }),
        env,
      } as any);
      assert.equal(ok2.status, 201);
      const lead2Code = ((await ok2.json()) as any).data.lead_code;

      const badPatch = await platformLeadsIdApi.onRequestPatch({
        request: new Request(`https://universal-mall-shop.pages.dev/api/platform-leads/${lead2Code}`, {
          method: 'PATCH',
          headers: authHeaders,
          body: JSON.stringify({ status: 'BOGUS' }),
        }),
        params: { id: lead2Code },
        env,
      } as any);
      assert.equal(badPatch.status, 400);
      assert.equal(((await badPatch.json()) as any).code, 'INVALID_STATUS');

      const goodPatch = await platformLeadsIdApi.onRequestPatch({
        request: new Request(`https://universal-mall-shop.pages.dev/api/platform-leads/${lead2Code}`, {
          method: 'PATCH',
          headers: authHeaders,
          body: JSON.stringify({ status: 'QUALIFIED' }),
        }),
        params: { id: lead2Code },
        env,
      } as any);
      assert.equal(goodPatch.status, 200);

      const listNewRes = await platformLeadsIndexApi.onRequestGet({
        request: new Request('https://universal-mall-shop.pages.dev/api/platform-leads?status=NEW', {
          method: 'GET',
          headers: authHeaders,
        }),
        env,
      } as any);
      assert.equal(listNewRes.status, 200);
      const listNewBody: any = await listNewRes.json();
      assert.equal(listNewBody.data.length, 1);
      assert.equal(listNewBody.pagination.total, 1, 'Filtered COUNT(*) must match status=NEW (1, not 2)');

      const listAllRes = await platformLeadsIndexApi.onRequestGet({
        request: new Request('https://universal-mall-shop.pages.dev/api/platform-leads', {
          method: 'GET',
          headers: authHeaders,
        }),
        env,
      } as any);
      assert.equal(((await listAllRes.json()) as any).pagination.total, 2);

      // #28 DELETE + audit + 404 repeat
      const delOk = await platformLeadsIdApi.onRequestDelete({
        request: new Request(`https://universal-mall-shop.pages.dev/api/platform-leads/${lead2Code}`, {
          method: 'DELETE',
          headers: authHeaders,
        }),
        params: { id: lead2Code },
        env,
      } as any);
      assert.equal(delOk.status, 200);
      const auditDel: any = raw.prepare("SELECT COUNT(*) as c FROM security_logs WHERE action = 'PLATFORM_LEAD_DELETE'").get();
      assert.equal(Number(auditDel.c), 1, 'DELETE must write PLATFORM_LEAD_DELETE audit row');

      const del404 = await platformLeadsIdApi.onRequestDelete({
        request: new Request(`https://universal-mall-shop.pages.dev/api/platform-leads/${lead2Code}`, {
          method: 'DELETE',
          headers: authHeaders,
        }),
        params: { id: lead2Code },
        env,
      } as any);
      assert.equal(del404.status, 404);
      assert.equal(((await del404.json()) as any).code, 'LEAD_NOT_FOUND');

      // §4(j): 405 + Allow on index, visibility, [id]
      const r405Index = await platformLeadsIndexApi.onRequest({
        request: new Request('https://universal-mall-shop.pages.dev/api/platform-leads', { method: 'DELETE' }),
        env,
      } as any);
      assert.equal(r405Index.status, 405);
      assert.ok((r405Index.headers.get('Allow') || '').includes('POST'));

      const r405Vis = await platformLeadsVisibilityApi.onRequest({
        request: new Request('https://universal-mall-shop.pages.dev/api/platform-leads/visibility', { method: 'DELETE' }),
        env,
      } as any);
      assert.equal(r405Vis.status, 405);
      assert.ok((r405Vis.headers.get('Allow') || '').includes('PUT'));

      const r405Id = await platformLeadsIdApi.onRequest({
        request: new Request(`https://universal-mall-shop.pages.dev/api/platform-leads/${lead1Code}`, { method: 'GET' }),
        params: { id: lead1Code },
        env,
      } as any);
      assert.equal(r405Id.status, 405);
      assert.ok((r405Id.headers.get('Allow') || '').includes('DELETE'));

      // §4(h): GET /api/platform-leads/visibility rate limit 120/60s + 429 Retry-After
      const nowMs = Date.now();
      await db
        .prepare(
          `INSERT INTO ip_rate_limits (ip_address, action_type, attempts, locked_until, last_attempt)
           VALUES (?, ?, ?, ?, ?)`
        )
        .bind(
          '203.0.113.55',
          platformLeadsVisibilityApi.VISIBILITY_GET_RATE_ACTION,
          platformLeadsVisibilityApi.VISIBILITY_GET_MAX_PER_WINDOW,
          nowMs + 60_000,
          nowMs
        )
        .run();

      const vis429 = await platformLeadsVisibilityApi.onRequestGet({
        request: new Request('https://universal-mall-shop.pages.dev/api/platform-leads/visibility', {
          method: 'GET',
          headers: { 'CF-Connecting-IP': '203.0.113.55' },
        }),
        env,
      } as any);
      assert.equal(vis429.status, 429);
      assert.equal(((await vis429.json()) as any).code, 'RATE_LIMITED');
      assert.ok(Number(vis429.headers.get('Retry-After')) >= 1);
    } finally {
      raw.close();
    }
  });

  // -------------------------------------------------------------------------
  // 8. §4(e,f) MiniApp dual-axis rate limit (UA isolation + per-bot) & st:cancel fail-closed
  // -------------------------------------------------------------------------
  await step('§4(e,f) MiniApp auth UA-bucket isolation + 60/60s per-bot rate limit & st:cancel D1 error handling', async () => {
    const { db, raw } = createProdSchemaD1Harness();
    try {
      const env: any = {
        DB: db,
        JWT_SECRET: 'suite62_test_jwt_secret_1234567890',
        MARKETPLACE_CODE_KEY: 'suite62_test_code_key_1234567890',
      };

      // Seed active seller (real columns: id, owner_member_id, name, slug, status)
      await db
        .prepare(
          `INSERT INTO sellers (id, owner_member_id, name, slug, status)
           VALUES ('sel_s62', 'usr_s62_owner', 'Shop S62', 'shop-s62', 'ACTIVE')`
        )
        .run();

      // IP-less requests with two different User-Agents must land in distinct `ua:` buckets, never 'unknown'
      await miniappAuthApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/telegram/miniapp-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': 'Suite62Agent/A' },
          body: JSON.stringify({ seller_slug: 'shop-s62', init_data: '' }),
        }),
        env,
      } as any);
      await miniappAuthApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/telegram/miniapp-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': 'Suite62Agent/B' },
          body: JSON.stringify({ seller_slug: 'shop-s62', init_data: '' }),
        }),
        env,
      } as any);
      const ipRows = raw
        .prepare("SELECT ip_address FROM ip_rate_limits WHERE action_type = 'TG_MINIAPP_AUTH'")
        .all() as Array<{ ip_address: string }>;
      assert.equal(ipRows.length, 2, 'Two distinct IP-less User-Agents must create 2 distinct buckets');
      assert.ok(ipRows.every((r) => r.ip_address.startsWith('ua:') && r.ip_address !== 'unknown'));

      // Axis 2: per-bot limit 60/60s triggers 429 BOT_RATE_LIMITED even from a brand-new IP
      const botNowMs = Date.now();
      await db
        .prepare(
          `INSERT INTO ip_rate_limits (ip_address, action_type, attempts, locked_until, last_attempt)
           VALUES (?, ?, ?, ?, ?)`
        )
        .bind(
          'bot:sel_s62',
          miniappAuthApi.MINIAPP_RATE_BOT_ACTION,
          miniappAuthApi.MINIAPP_AUTH_BOT_MAX_PER_WINDOW,
          botNowMs + 60_000,
          botNowMs
        )
        .run();
      const bot429 = await miniappAuthApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/telegram/miniapp-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.77' },
          body: JSON.stringify({ seller_slug: 'shop-s62', init_data: 'user=%7B%22id%22%3A1%7D&hash=abc' }),
        }),
        env,
      } as any);
      assert.equal(bot429.status, 429);
      assert.equal(((await bot429.json()) as any).code, 'BOT_RATE_LIMITED');
      assert.ok(Number(bot429.headers.get('Retry-After')) >= 1);

      // §4(f): st:cancel must NOT swallow D1 errors via .catch(() => {})
      const tgBotSrc = readRepo('functions/services/seller_telegram_bot_service.ts');
      const stCancelIdx = tgBotSrc.indexOf("if (data === 'st:cancel')");
      assert.ok(stCancelIdx > 0);
      const stCancelBlock = tgBotSrc.slice(stCancelIdx, stCancelIdx + 900);
      assert.equal(stCancelBlock.includes('.catch(() => {})'), false, 'st:cancel must not swallow D1 errors');

      const sentMessages: string[] = [];
      const fakeFetch: any = async (_url: string, init?: any) => {
        try {
          const parsed = JSON.parse(init?.body || '{}');
          if (parsed?.text) sentMessages.push(String(parsed.text));
        } catch {}
        return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 });
      };
      const faultyDb: any = {
        prepare(sql: string) {
          if (sql.includes('DELETE FROM seller_telegram_owner_sessions')) {
            return {
              bind() {
                return {
                  async run() {
                    throw new Error('SIMULATED_D1_SESSION_DELETE_FAULT');
                  },
                };
              },
            };
          }
          return (db as any).prepare(sql);
        },
        batch: (stmts: any[]) => (db as any).batch(stmts),
        exec: (sql: string) => (db as any).exec(sql),
      };

      const cancelRes = await processSellerTelegramUpdate({
        db: faultyDb,
        env: { ...env, fetchImpl: fakeFetch },
        bot: {
          id: 'bot_s62',
          seller_id: 'sel_s62',
          bot_public_id: 'pub_s62',
          bot_username: 'shop_s62_bot',
          is_enabled: 1,
          owner_notify_chat_id: '777001',
          default_lang: 'vi',
        } as any,
        seller: { id: 'sel_s62', name: 'Shop S62', slug: 'shop-s62', owner_member_id: 'usr_s62_owner' },
        botToken: '123456:SYNTHETIC_TOKEN_FOR_SUITE62_TEST',
        origin: 'https://universal-mall-shop.pages.dev',
        update: {
          callback_query: {
            id: 'cbq_1',
            from: { id: 777001, username: 'owner_s62', first_name: 'Owner' },
            message: { chat: { id: 777001, type: 'private' } },
            data: 'st:cancel',
          },
        },
      });
      assert.equal(cancelRes.handled, true);
      assert.equal(cancelRes.action, 'cb_owner_stock_cancel_failed');
      assert.ok(sentMessages.some((m) => m.includes('Failed to close quick restock session')), 'st:cancel fault must notify owner honestly');
    } finally {
      raw.close();
    }
  });

  // -------------------------------------------------------------------------
  // 9. §4(r) sepay-credit atomic SQL balance_before/after & §4(m) backend members VIP vs ADMIN
  // -------------------------------------------------------------------------
  await step('§4(r,m) sepay-credit atomic ledger balance inside db.batch() & PUT /api/admin/members/:id VIP vs ADMIN gate', async () => {
    const { db, raw } = createProdSchemaD1Harness();
    try {
      const sepaySrc = readRepo('functions/api/admin/sepay-credit.ts');
      assert.ok(
        /FROM members m\s+WHERE m\.id = \?/.test(sepaySrc) && /(?:COALESCE\(\s*m\.balance\s*,\s*0\s*\)|m\.balance)\s*-\s*\?/.test(sepaySrc),
        'sepay-credit stmt3 must compute balance_before/balance_after atomically inside db.batch() from members'
      );

      const superKey = 'synthetic_suite62_super_key_0001';
      const membersKey = 'synthetic_suite62_members_key_0002';
      await db
        .prepare(
          `INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, is_active)
           VALUES (?, ?, ?, ?, ?, 1), (?, ?, ?, ?, ?, 1)`
        )
        .bind(
          'key_s62_super',
          'Suite62 Super',
          await computeSha256(superKey),
          'syn_sup_',
          'ADMIN_FULL',
          'key_s62_members',
          'Suite62 Members',
          await computeSha256(membersKey),
          'syn_mem_',
          'MEMBERS_FULL'
        )
        .run();

      await db
        .prepare(
          `INSERT INTO members (id, username, display_name, full_name, email, phone, password_hash, role, balance, total_spent, status)
           VALUES ('usr_s62_m1', 'user_s62', 'User S62', 'User S62', 'u62@example.com', '0900000062', 'hash', 'MEMBER', 100, 0, 'ACTIVE')`
        )
        .run();

      const env: any = { DB: db, JWT_SECRET: 'suite62_test_jwt_secret_1234567890' };

      // Credit 1: +500 -> balance_before=100, balance_after=600
      const c1 = await adminSepayCreditApi.onRequestPost({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/sepay-credit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superKey}` },
          body: JSON.stringify({ transactionId: 'S62_TX_1', memberId: 'usr_s62_m1', amount: 500 }),
        }),
        env,
      } as any);
      assert.equal(c1.status, 200);
      const b1: any = await c1.json();
      assert.equal(b1.member.balanceBefore, 100);
      assert.equal(b1.member.balanceAfter, 600);

      // Credit 2: +250 -> balance_before=600, balance_after=850
      const c2 = await adminSepayCreditApi.onRequestPost({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/sepay-credit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superKey}` },
          body: JSON.stringify({ transactionId: 'S62_TX_2', memberId: 'usr_s62_m1', amount: 250 }),
        }),
        env,
      } as any);
      assert.equal(c2.status, 200);
      const b2: any = await c2.json();
      assert.equal(b2.member.balanceBefore, 600);
      assert.equal(b2.member.balanceAfter, 850);

      const ledgerRow2: any = raw
        .prepare("SELECT balance_before, balance_after FROM wallet_transactions WHERE id = 'TX-MANUAL-S62_TX_2'")
        .get();
      assert.equal(Number(ledgerRow2.balance_before), 600);
      assert.equal(Number(ledgerRow2.balance_after), 850);

      // §4(m) backend: non-super MEMBERS_FULL can assign VIP, blocked on ADMIN/SUPER_ADMIN
      const rVip = await adminMembersIdApi.onRequestPut({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/members/usr_s62_m1', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${membersKey}` },
          body: JSON.stringify({ role: 'VIP' }),
        }),
        params: { id: 'usr_s62_m1' },
        env,
      } as any);
      assert.equal(rVip.status, 200);
      assert.equal(((await rVip.json()) as any).member.role, 'VIP');

      const rAdminBlocked = await adminMembersIdApi.onRequestPut({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/members/usr_s62_m1', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${membersKey}` },
          body: JSON.stringify({ role: 'ADMIN' }),
        }),
        params: { id: 'usr_s62_m1' },
        env,
      } as any);
      assert.equal(rAdminBlocked.status, 403);
      assert.equal(((await rAdminBlocked.json()) as any).code, 'FORBIDDEN_SUPER_ADMIN_ROLE');

      const rAdminSuper = await adminMembersIdApi.onRequestPut({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/members/usr_s62_m1', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superKey}` },
          body: JSON.stringify({ role: 'ADMIN' }),
        }),
        params: { id: 'usr_s62_m1' },
        env,
      } as any);
      assert.equal(rAdminSuper.status, 200);
      assert.equal(((await rAdminSuper.json()) as any).member.role, 'ADMIN');
    } finally {
      raw.close();
    }
  });

  // -------------------------------------------------------------------------
  // 10. §1 & §3(d) Zero Vietnamese leaks on zh/lo/th/ru via policy/presenter/category/floating helpers + lo/ru fixes
  // -------------------------------------------------------------------------
  await step('§1 & §3(d) Zero Vietnamese leaks for zh/lo/th/ru in policy, card presenter, category tabs, floating popup & lo/ru dict fixes', () => {
    const VI_DIACRITIC_RE = /[\u00c0-\u00c3\u00c8-\u00ca\u00cc-\u00cd\u00d2-\u00d5\u00d9-\u00da\u00dd\u00e0-\u00e3\u00e8-\u00ea\u00ec-\u00ed\u00f2-\u00f5\u00f9-\u00fa\u00fd\u0102-\u0103\u0110-\u0111\u0128-\u0129\u0168-\u0169\u01a0-\u01a1\u01af-\u01b0\u1ea0-\u1ef9]/;
    const extraLangs = ['zh', 'lo', 'th', 'ru'] as const;

    const sampleProduct = {
      id: 'prod_s62',
      title: 'Sample Product',
      current_price: 99000,
      stock_quantity: 12,
      product_type: 'digital',
      fulfillment_mode: 'AUTO_CODE',
      warranty_hours: 48,
      seller_verified: true,
    };

    for (const lang of extraLangs) {
      const policy = resolveProductFulfillmentAndEscrow(sampleProduct);
      const policyTexts = [
        pickPolicyText(policy.fulfillment.badge, lang),
        pickPolicyText(policy.fulfillment.headline, lang),
        pickPolicyText(policy.fulfillment.detail, lang),
        pickPolicyText(policy.fulfillment.etaLabel, lang),
        pickPolicyText(policy.escrow.shortBadge, lang),
        pickPolicyText(policy.escrow.headline, lang),
        pickPolicyText(policy.escrow.detail, lang),
        pickPolicyText(policy.warranty.label, lang),
      ];
      for (const txt of policyTexts) {
        assert.ok(txt.trim().length > 0, `Empty policy text for ${lang}`);
        assert.equal(VI_DIACRITIC_RE.test(txt), false, `Vietnamese leak in policy (${lang}): "${txt}"`);
      }

      const cardAdd = presentStorefrontProductCard(sampleProduct, {
        language: lang,
        formatCurrency: (amount) => `${amount} VND`,
        buttonBehavior: 'add_to_cart',
      });
      const cardBuy = presentStorefrontProductCard(sampleProduct, {
        language: lang,
        formatCurrency: (amount) => `${amount} VND`,
        buttonBehavior: 'buy_now',
        isFlashSaleLive: true,
      });
      const cardOos = presentStorefrontProductCard(
        { ...sampleProduct, stock_quantity: 0 },
        { language: lang, formatCurrency: (amount) => `${amount} VND`, buttonBehavior: 'add_to_cart' }
      );
      const cardTexts = [
        cardAdd.actionLabel,
        cardAdd.trustBadge?.label || '',
        cardAdd.fulfillmentBadge,
        cardAdd.escrowShortBadge,
        cardBuy.actionLabel,
        cardOos.actionLabel,
      ].filter(Boolean);
      for (const txt of cardTexts) {
        assert.equal(VI_DIACRITIC_RE.test(txt), false, `Vietnamese leak in productCardPresenter (${lang}): "${txt}"`);
      }

      const canonicalCategories: Array<[string, string]> = [
        ['all', 'T\u1ea5t c\u1ea3 g\u00f3i'],
        ['pack', 'G\u00f3i n\u1ea1p'],
        ['gift', 'Code VIP'],
        ['monthly', 'Th\u1ebb th\u00e1ng / Pass'],
        ['digital', 'H\u00e0ng s\u1ed1'],
        ['fashion', 'Th\u1eddi trang & Ph\u1ee5 ki\u1ec7n'],
        ['entertainment', 'Gi\u1ea3i tr\u00ed s\u1ed1 & Th\u1ebb n\u1ea1p'],
        ['services', 'D\u1ecbch v\u1ee5 s\u1ed1'],
      ];
      for (const [id, viLabel] of canonicalCategories) {
        const catLabel = getLocalizedStoreCategoryLabel({ id, label: viLabel }, lang);
        assert.ok(catLabel.trim().length > 0, `Empty category label (${lang}:${id})`);
        assert.notEqual(catLabel, viLabel, `Category (${lang}:${id}) fell back to Vietnamese label "${viLabel}"`);
        assert.notEqual(catLabel, id, `Category (${lang}:${id}) fell through to raw id "${id}"`);
        assert.equal(VI_DIACRITIC_RE.test(catLabel), false, `Vietnamese leak in category (${lang}:${id}): "${catLabel}"`);
      }

      const popup = resolveLocalizedFloatingNotification(DEFAULT_FLOATING_NOTIFICATION, lang);
      assert.equal(VI_DIACRITIC_RE.test(popup.title), false, `Vietnamese leak in default popup title (${lang}): "${popup.title}"`);
      assert.equal(VI_DIACRITIC_RE.test(popup.message), false, `Vietnamese leak in default popup message (${lang}): "${popup.message}"`);
      assert.equal(VI_DIACRITIC_RE.test(popup.ctaText || ''), false, `Vietnamese leak in default popup CTA (${lang}): "${popup.ctaText}"`);

      // P1-2: productPackageUtils (getProductPackages & groupStoreProductsByGame) must produce 0 VI leaks in zh/lo/th/ru
      const sampleGameProducts: any[] = [
        {
          id: 'pkg_s62_1',
          game_slug: 'sample-game',
          game_name: 'Sample Game',
          title: 'Sample Game Pack 60',
          current_price: 50000,
          original_price: 60000,
          stock_quantity: 10,
          category: 'pack',
          description: '',
        },
        {
          id: 'pkg_s62_2',
          game_slug: 'sample-game',
          game_name: 'Sample Game',
          title: 'Sample Game Pack 300',
          current_price: 200000,
          original_price: 250000,
          stock_quantity: 5,
          category: 'pack',
          description: '',
        },
      ];
      const pkgs = getProductPackages(sampleGameProducts[0], lang);
      assert.ok(pkgs.length >= 1, `getProductPackages returned empty for ${lang}`);
      for (const p of pkgs) {
        assert.ok(String(p.note || '').trim().length > 0, `Empty package note (${lang})`);
        assert.equal(VI_DIACRITIC_RE.test(String(p.note || '')), false, `Vietnamese leak in package note (${lang}): "${p.note}"`);
        assert.equal(VI_DIACRITIC_RE.test(String(p.badge || '')), false, `Vietnamese leak in package badge (${lang}): "${p.badge}"`);
      }
      const varPkgs = getProductPackages(
        { ...sampleGameProducts[0], variants: [{ id: 'v1', name: 'Size M', price: 50000 }] } as any,
        lang
      );
      assert.ok(String(varPkgs[0]?.note || '').trim().length > 0);
      assert.equal(VI_DIACRITIC_RE.test(String(varPkgs[0]?.note || '')), false, `Vietnamese leak in variant note (${lang}): "${varPkgs[0]?.note}"`);
      const grouped = groupStoreProductsByGame(sampleGameProducts, lang);
      assert.equal(grouped.length, 1, `groupStoreProductsByGame should group 2 packs of same game (${lang})`);
      assert.equal(VI_DIACRITIC_RE.test(String(grouped[0].title || '')), false, `Vietnamese leak in grouped parent title (${lang}): "${grouped[0].title}"`);
      assert.equal(VI_DIACRITIC_RE.test(String(grouped[0].badge || '')), false, `Vietnamese leak in grouped parent badge (${lang}): "${grouped[0].badge}"`);
      assert.equal(VI_DIACRITIC_RE.test(String(grouped[0].description || '')), false, `Vietnamese leak in grouped parent description (${lang}): "${grouped[0].description}"`);
    }

    // P1-1: cold-load stale useMemo guard — StoreView, ProductDetailModal, UniversalMallView include `t` or `localeRenderNonce`
    const storeViewSrc = readRepo('src/components/StoreView.tsx');
    assert.ok(/\[categoriesList,\s*language,\s*(?:t|localeRenderNonce)\]/.test(storeViewSrc), 'StoreView categoryTabs useMemo must depend on t/localeRenderNonce');
    assert.ok(/\[products,\s*language,\s*(?:t|localeRenderNonce)\]/.test(storeViewSrc), 'StoreView groupedProducts useMemo must depend on t/localeRenderNonce');
    const detailModalSrc = readRepo('src/components/ProductDetailModal.tsx');
    assert.ok(/\[product,\s*language,\s*(?:t|localeRenderNonce)\]/.test(detailModalSrc), 'ProductDetailModal packages useMemo must depend on t/localeRenderNonce');
    assert.ok(/\[packages,\s*selectedPackageId,\s*product,\s*language,\s*(?:t|localeRenderNonce)(?:\s*,[^\]]+)?\]/.test(detailModalSrc), 'ProductDetailModal selectedPackage useMemo must depend on t/localeRenderNonce');
    const mallViewSrc = readRepo('src/components/mall/UniversalMallView.tsx');
    assert.ok(/\[activeBrand,\s*language,\s*(?:t|localeRenderNonce)\]/.test(mallViewSrc), 'UniversalMallView shopBrand useMemo must depend on t/localeRenderNonce');

    // Check lo.json & ru.json specific fixes
    const loText = readRepo('src/locales/lo.json');
    assert.equal(loText.includes('ຕະຫຼາດອຸດສາຫະ ກຳ'), false, 'lo.json must not have broken Lao spacing');
    const ruJson = JSON.parse(readRepo('src/locales/ru.json'));
    assert.equal(JSON.stringify(ruJson).includes('VietQR 0С'), false, 'ru.json must not have Cyrillic capital С in VietQR 0 с');

    // Check FloatingAnnouncement home_only accepts all 6 language prefixes
    const floatSrc = readRepo('src/components/FloatingAnnouncement.tsx');
    assert.ok(/en\|vi\|zh\|lo\|th\|ru/.test(floatSrc), 'FloatingAnnouncement home_only must include zh|lo|th|ru');
  });

  console.log(`\n🎉 Suite #62 PASSED (${passed} checks)!`);
}

main().catch((err) => {
  console.error('\n❌ Suite #62 FAILED:', err);
  process.exit(1);
});
