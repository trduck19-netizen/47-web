/**
 * Suite #127 — PLAN-05: Seller "AI & API Connect" 4-Tier UX & 1-Tap Copy MCP
 *
 * Verifies:
 * 1. UserAiApprovalsCard supports compactWhenEmpty (1-line status bar when 0 pending) and keeps /api/user/ai-approvals.
 * 2. SellerRemoteMcpCard supports collapsible & defaultExpanded with live connection status badge.
 * 3. SellerCenterView organizes #/api-keys in 4 tiers (Compact HITL -> Quick AI & API Connect -> Keys Table -> Collapsible Advanced).
 * 4. SellerCenterView uses crypto-backed generateUniqueDeviceId(), RAM-only sessionActiveRawKey (0 storage writes),
 *    removes legacy pine_sk_ prefix, and wraps Create Key & Raw Key modals in AccessibleModalShell.
 * 5. 6-language parity for "AI & API Connect" sidebar/tab labels, agentHitl compact keys, sellerApiKeysExt,
 *    and ALL_SELLER_TABS.length === 17.
 * 6. Zero Vietnamese diacritics in code/test files.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ALL_SELLER_TABS } from '../../src/components/seller/sellerPortalTheme';

const REPO_ROOT = process.cwd();
const readRepo = (rel: string): string => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

const VI_DIACRITIC_RE =
  /[\u00c0-\u00c3\u00c8-\u00ca\u00cc-\u00cd\u00d2-\u00d5\u00d9-\u00da\u00dd\u00e0-\u00e3\u00e8-\u00ea\u00ec-\u00ed\u00f2-\u00f5\u00f9-\u00fa\u00fd\u0102-\u0103\u0110-\u0111\u0128-\u0129\u0168-\u0169\u01a0-\u01a1\u01af-\u01b0\u1ea0-\u1ef9]/;

let passed = 0;
let failed = 0;

function runCheck(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    console.error(err);
    failed++;
  }
}

console.log('=== Suite #127: PLAN-05 Seller AI & API Connect 4-Tier UX & 1-Tap MCP ===');

runCheck('T1: UserAiApprovalsCard supports compactWhenEmpty & preserves /api/user/ai-approvals', () => {
  const src = readRepo('src/components/shared/UserAiApprovalsCard.tsx');
  assert.ok(src.includes('compactWhenEmpty?: boolean'), 'Must accept compactWhenEmpty prop');
  assert.ok(src.includes('data-compact="true"'), 'Compact mode must expose data-compact="true"');
  assert.ok(src.includes('/api/user/ai-approvals'), 'Must keep /api/user/ai-approvals endpoint');
  assert.ok(src.includes("t('agentHitl.zeroPendingBadge')"), 'Must display localized zero pending badge');
});

runCheck('T2: SellerRemoteMcpCard supports collapsible mode with live status badge', () => {
  const src = readRepo('src/components/seller/SellerRemoteMcpCard.tsx');
  assert.ok(src.includes('collapsible?: boolean'), 'Must accept collapsible prop');
  assert.ok(src.includes('defaultExpanded?: boolean'), 'Must accept defaultExpanded prop');
  assert.ok(src.includes('/api/seller/mcp-endpoint'), 'Must preserve /api/seller/mcp-endpoint');
  assert.ok(src.includes("t('sellerApiKeysExt.remoteMcpAdvancedTag')"), 'Must display Advanced tag when collapsible');
});

runCheck('T3: SellerCenterView renders 4-tier AI & API Connect layout in order (HITL -> Quick Connect -> Keys -> Advanced)', () => {
  const src = readRepo('src/components/seller/SellerCenterView.tsx');
  const idxHitl = src.indexOf('<LazyUserAiApprovalsCard compactWhenEmpty />');
  const idxQuick = src.indexOf('data-testid="seller-ai-api-connect-card"');
  const idxTable = src.indexOf("{t('sellerApiKeys.tableTitle')}");
  const idxAdv = src.indexOf('data-testid="seller-advanced-integrations-card"');
  const idxRemote = src.indexOf('<SellerRemoteMcpCard getHeaders={getHeaders} collapsible defaultExpanded={false} />');

  assert.ok(idxHitl > 0 && idxQuick > idxHitl, 'Compact HITL bar must sit above Quick Connect card');
  assert.ok(idxTable > idxQuick, 'Keys table must sit below Quick Connect card');
  assert.ok(idxAdv > idxTable, 'Advanced Settings accordion must sit at bottom below Keys table');
  assert.ok(idxRemote > idxAdv, 'SellerRemoteMcpCard must sit inside collapsible Advanced Settings');
  assert.ok(src.includes('data-testid="quick-create-copy-mcp-btn"'), 'Must render 1-tap Create Key & Copy MCP button');
  assert.ok(src.includes('data-testid={`connect-method-tab-${item.id}`}'), 'Must render 3 method tabs (MCP / REST / Prompt)');
  assert.ok(src.includes("t('sellerApiKeysExt.rotateAndCopyMcpBtn')"), 'Must offer Rotate & Copy MCP action');
});

runCheck('T4: Rule 10 RAM-only session key, unique crypto X-Device-Id, zero pine_sk_ prefix & AccessibleModalShell modals', () => {
  const src = readRepo('src/components/seller/SellerCenterView.tsx');
  assert.ok(src.includes('function generateUniqueDeviceId()'), 'Must provide generateUniqueDeviceId helper');
  assert.ok(src.includes('crypto.getRandomValues'), 'generateUniqueDeviceId must use Web Crypto API');
  assert.equal(src.includes('pine_sk_YOUR_STORE_API_KEY_HERE'), false, 'Wrong pine_sk_ prefix must be removed');
  assert.ok(src.includes('wcg_sk_YOUR_SELLER_API_KEY'), 'Must use real wcg_sk_ placeholder prefix');
  assert.ok(src.includes('sessionActiveRawKey'), 'Must manage active raw key in React RAM state');
  assert.equal(/localStorage\.setItem\([^)]*rawKey|sessionStorage\.setItem\([^)]*rawKey/i.test(src), false, 'Must NEVER store rawKey in web storage');
  assert.ok(src.includes('labelledBy="seller-create-api-key-title"'), 'Create Key modal must use AccessibleModalShell');
  assert.ok(src.includes('labelledBy="seller-raw-api-key-title"'), 'Show Raw Key modal must use AccessibleModalShell');
  assert.ok(
    src.includes('flex flex-wrap items-center gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2.5'),
    '3 integration method tabs must flex-wrap to prevent mobile 390px right-edge clipping'
  );
  assert.ok(
    src.includes('flex flex-col sm:flex-row sm:items-center gap-2 pt-1'),
    'Raw key display input and Copy Key button must use non-overlapping flex layout'
  );
});

runCheck('T5: 6-language AI & API Connect parity, agentHitl compact keys & ALL_SELLER_TABS === 17', () => {
  assert.equal(ALL_SELLER_TABS.length, 17, 'ALL_SELLER_TABS must remain strictly 17');
  const expectedTabTitle: Record<string, string> = {
    vi: 'K\u1ebft N\u1ed1i AI & API',
    en: 'AI & API Connect',
    zh: 'AI \u4e0e API \u8fde\u63a5',
    th: '\u0e40\u0e0a\u0e37\u0e48\u0e2d\u0e21\u0e15\u0e48\u0e2d AI & API',
    lo: '\u0ec0\u0e8a\u0eb7\u0ec8\u0ead\u0ea1\u0e95\u0ecd\u0ec8 AI & API',
    ru: '\u041f\u043e\u0434\u043a\u043b\u044e\u0447\u0435\u043d\u0438\u0435 AI \u0438 API',
  };
  const viSellerPack = JSON.parse(readRepo('src/locales/packs/seller-vi.json'));
  const refExtKeys = Object.keys(viSellerPack.sellerApiKeysExt || {}).sort();
  assert.ok(refExtKeys.length >= 50, `Expected >= 50 sellerApiKeysExt keys, got ${refExtKeys.length}`);

  for (const [lang, expected] of Object.entries(expectedTabTitle)) {
    const base = JSON.parse(readRepo(`src/locales/${lang}.json`));
    assert.equal(base?.sellerPortal?.sidebar?.apiKeys, expected, `${lang}.json sellerPortal.sidebar.apiKeys mismatch`);
    for (const hitlKey of ['zeroPendingBadge', 'viewHistoryBtn', 'collapseBtn']) {
      assert.ok(String(base?.agentHitl?.[hitlKey] || '').trim().length > 0, `${lang}.json missing agentHitl.${hitlKey}`);
    }
    const pack = JSON.parse(readRepo(`src/locales/packs/seller-${lang}.json`));
    assert.equal(pack?.sellerApiKeys?.tabTitle, expected, `seller-${lang}.json sellerApiKeys.tabTitle mismatch`);
    assert.deepEqual(
      Object.keys(pack.sellerApiKeysExt || {}).sort(),
      refExtKeys,
      `seller-${lang}.json sellerApiKeysExt keys must match vi`
    );
  }
});

runCheck('T6: Zero Vietnamese diacritics in modified/created PLAN-05 TypeScript files', () => {
  for (const rel of [
    'src/components/shared/UserAiApprovalsCard.tsx',
    'src/components/seller/SellerRemoteMcpCard.tsx',
    'src/components/seller/SellerCenterView.tsx',
    'scripts/tests/test_plan05_seller_ai_mcp_connect_ux.ts',
  ]) {
    assert.equal(VI_DIACRITIC_RE.test(readRepo(rel)), false, `Unexpected Vietnamese diacritic in ${rel}`);
  }
});

console.log(`Suite #127 summary: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
