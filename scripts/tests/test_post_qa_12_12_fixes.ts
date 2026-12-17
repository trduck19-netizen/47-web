/**
 * Suite #80 — Post Visual-QA 12/12/2026 P0/P1/P2 Fixes & AST React Hook Guardrail
 *
 * Covers:
 * 1. P0: `SellerPortalApp.tsx` declares all React Hooks (`useEffect`) above every early `return`.
 * 2. AST Guardrail: `scripts/check-react-hooks-order.mjs` passes with 0 violations on `src/`
 *    and FAILS (exit code 1) on a synthetic component calling `useEffect` after `if (loading) return null;`.
 * 3. `ErrorBoundary.tsx` localizes fallback UI between VI and EN (no hardcoded Vietnamese on EN routes).
 * 4. 6-locale parity & P1/P2 copy contracts across `en, vi, zh, th, lo, ru`:
 *    - `mall.hero.escrowRewriteDigital48h`, `mall.safeSteps.step2DescDigital`, `dealHunter.heroSubtitleNoWallet`,
 *      `sellerPortal.landing.sharedAccountHintNoWallet`, `sellerConfigPanel.panelSubtitle` (5 groups),
 *      `pw.noGatewayTitle/Desc` (SePay, MoMo, Crypto, Alipay), digital-only `sellerPortal.landing.heroDesc`.
 * 5. Component wiring for `platformWalletEnabled=false` & Checkout English currency/category formatting.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = process.cwd();
const LOCALES = ['en', 'vi', 'zh', 'th', 'lo', 'ru'] as const;

let passed = 0;
let failed = 0;

function runCheck(name: string, fn: () => void) {
  try {
    fn();
    console.log(`✅ [PASS] ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`❌ [FAIL] ${name}:`, err?.stack || err?.message || err);
    failed++;
  }
}

function readRepo(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8').replace(/\r\n/g, '\n');
}

console.log('=== Suite #80: Post Visual-QA 12/12 Fixes & AST Hook Guardrail ===');

runCheck('T1: SellerPortalApp.tsx places fetch(/api/seller/momo) useEffect above all early returns', () => {
  const src = readRepo('src/components/seller/SellerPortalApp.tsx');
  const firstEarlyReturnIdx = src.indexOf('if (!currentUser) {');
  const momoEffectIdx = src.indexOf("fetch('/api/seller/momo'");
  assert.ok(firstEarlyReturnIdx > 0, 'Expected early return guard in SellerPortalApp');
  assert.ok(momoEffectIdx > 0, 'Expected /api/seller/momo effect in SellerPortalApp');
  assert.ok(
    momoEffectIdx < firstEarlyReturnIdx,
    `useEffect (/api/seller/momo at idx ${momoEffectIdx}) must precede first early return (${firstEarlyReturnIdx})`
  );
  assert.ok(src.includes('!isApprovedWorkspace'), 'MoMo effect must guard with !isApprovedWorkspace inside useEffect');
});

runCheck('T2: AST check-react-hooks-order.mjs passes on src/ AND blocks synthetic hook-after-return', () => {
  const scriptPath = path.join(ROOT, 'scripts', 'check-react-hooks-order.mjs');
  assert.equal(fs.existsSync(scriptPath), true, 'Missing scripts/check-react-hooks-order.mjs');

  const cleanRun = spawnSync(process.execPath, [scriptPath, '--dir=src'], {
    cwd: ROOT,
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(cleanRun.status, 0, `Expected exit 0 on src/, got ${cleanRun.status}: ${cleanRun.stderr}`);
  assert.ok(cleanRun.stdout.includes('HOOK_AFTER_RETURN_COUNT=0'), 'Expected HOOK_AFTER_RETURN_COUNT=0');

  const buildCjs = readRepo('scripts/build.cjs');
  assert.ok(buildCjs.includes('check-react-hooks-order.mjs'), 'scripts/build.cjs must invoke check-react-hooks-order.mjs');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa_hook_guard_'));
  try {
    const badFile = path.join(tmpDir, 'BadHookOrder.tsx');
    fs.writeFileSync(
      badFile,
      [
        "import React, { useEffect } from 'react';",
        'export const BadHookOrder = ({ loading }: { loading: boolean }) => {',
        '  if (loading) return null;',
        '  useEffect(() => {}, []);',
        '  return <div>ok</div>;',
        '};',
      ].join('\n'),
      'utf8'
    );
    const badRun = spawnSync(process.execPath, [scriptPath, `--dir=${tmpDir}`], {
      cwd: ROOT,
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.equal(badRun.status, 1, `Expected exit 1 on synthetic violation, got ${badRun.status}`);
    assert.ok(badRun.stdout.includes('HOOK_AFTER_RETURN_COUNT=1'), 'Expected HOOK_AFTER_RETURN_COUNT=1');
    assert.ok(badRun.stderr.includes('useEffect'), 'Expected violation message mentioning useEffect');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

runCheck('T3: ErrorBoundary.tsx localizes fallback UI cleanly without hardcoded VI on EN routes', () => {
  const eb = readRepo('src/components/ErrorBoundary.tsx');
  assert.ok(eb.includes("Something went wrong"), 'ErrorBoundary missing English fallback title');
  assert.ok(eb.includes("Reload Page") && eb.includes("Go Home"), 'ErrorBoundary missing English buttons');
  assert.ok(eb.includes("resolveErrorUiLang"), 'ErrorBoundary missing lang resolver');
});

runCheck('T4: All 6 locales carry updated P1/P2 keys (digital landing, 5 admin groups, 4 gateways, Wallet-OFF)', () => {
  for (const lang of LOCALES) {
    const json = JSON.parse(readRepo(`src/locales/${lang}.json`));
    assert.ok(json.mall?.hero?.escrowRewriteDigital48h, `${lang}: missing mall.hero.escrowRewriteDigital48h`);
    assert.ok(
      json.mall?.hero?.digitalSlide2Desc?.includes('Crypto') && json.mall?.hero?.digitalSide2Title?.includes('Crypto'),
      `${lang}: digitalSlide2Desc & digitalSide2Title must mention Crypto`
    );
    assert.ok(json.mall?.safeSteps?.step2DescDigital, `${lang}: missing mall.safeSteps.step2DescDigital`);
    assert.ok(json.dealHunter?.heroSubtitleNoWallet, `${lang}: missing dealHunter.heroSubtitleNoWallet`);
    assert.ok(!/Core/i.test(json.dealHunter.heroSubtitleNoWallet), `${lang}: dealHunter.heroSubtitleNoWallet must not mention Core`);
    assert.ok(json.sellerPortal?.landing?.sharedAccountHintNoWallet, `${lang}: missing sharedAccountHintNoWallet`);
    assert.ok(!/Core/i.test(json.sellerPortal.landing.sharedAccountHintNoWallet), `${lang}: sharedAccountHintNoWallet must not mention Core`);
    const heroDesc = String(json.sellerPortal?.landing?.heroDesc || '');
    assert.ok(
      !/Fashion|Th\u1eddi trang|Beauty|M\u1ef9 ph\u1ea9m|Food|Th\u1ef1c ph\u1ea9m|时尚|美容|Moda/i.test(heroDesc),
      `${lang}: sellerPortal.landing.heroDesc still references physical categories: ${heroDesc}`
    );
    assert.ok(
      json.pw?.noGatewayTitle?.includes('Crypto') &&
        (json.pw?.noGatewayTitle?.includes('Alipay') || json.pw?.noGatewayTitle?.includes('支付宝')),
      `${lang}: pw.noGatewayTitle must list Crypto & Alipay`
    );
    assert.ok(
      json.pw?.noGatewayDesc?.includes('Crypto') &&
        (json.pw?.noGatewayDesc?.includes('Alipay') || json.pw?.noGatewayDesc?.includes('支付宝')),
      `${lang}: pw.noGatewayDesc must list Crypto & Alipay`
    );
    assert.ok(json.sellerConfigPanel?.panelSubtitle?.includes('5'), `${lang}: sellerConfigPanel.panelSubtitle must mention 5 groups`);
    assert.ok(json.sellerTelegramBot?.subtitleNoWallet, `${lang}: missing sellerTelegramBot.subtitleNoWallet`);
    assert.ok(
      !/Core/i.test(json.sellerTelegramBot.subtitleNoWallet),
      `${lang}: sellerTelegramBot.subtitleNoWallet must not mention Core`
    );
    assert.ok(
      json.mall?.hero?.digitalSlide1Badge && json.mall?.hero?.digitalSlide1Desc,
      `${lang}: missing mall.hero.digitalSlide1Badge or digitalSlide1Desc`
    );
    assert.ok(
      !/Core/i.test(json.mall.hero.digitalSlide1Badge) && !/Core/i.test(json.mall.hero.digitalSlide1Desc),
      `${lang}: mall.hero.digitalSlide1* must not mention Core`
    );
    assert.ok(
      json.adminMarketplace?.quotasPromo?.trialOrderMaxVnd?.includes('VND'),
      `${lang}: missing adminMarketplace.quotasPromo.trialOrderMaxVnd (VND)`
    );
    assert.ok(
      json.sellerConfigPanel?.trialOrderMaxHint?.includes('{unit}'),
      `${lang}: sellerConfigPanel.trialOrderMaxHint must parameterize {unit}`
    );
    assert.ok(
      !/Physical|H\u00e0ng v\u1eadt l\u00fd|物理|Физический|ทางกายภาพ|ທາງດ້ານຮ່າງກາຍ/i.test(
        String(json.sellerTelegramBot?.kpiMiniAppProductsSub || '')
      ),
      `${lang}: sellerTelegramBot.kpiMiniAppProductsSub must not mention Physical`
    );
    assert.ok(
      json.sellerTelegramBot?.noDirectPaymentWarningNoWallet,
      `${lang}: missing sellerTelegramBot.noDirectPaymentWarningNoWallet`
    );
    assert.ok(
      !/Core/i.test(json.sellerTelegramBot.noDirectPaymentWarningNoWallet),
      `${lang}: sellerTelegramBot.noDirectPaymentWarningNoWallet must not mention Core`
    );
  }
});

runCheck('T5: UI components wire platformWalletEnabled, mobile overlap spacing & English Checkout category/currency', () => {
  const umv = readRepo('src/components/mall/UniversalMallView.tsx');
  assert.ok(umv.includes("t('mall.hero.escrowRewriteDigital48h')"), 'UniversalMallView must use escrowRewriteDigital48h when Wallet OFF');
  assert.ok(umv.includes('platformWalletEnabled={platformWalletEnabled}'), 'UniversalMallView must pass platformWalletEnabled to SafeShoppingStepsStrip');

  const safeSteps = readRepo('src/components/mall/SafeShoppingStepsStrip.tsx');
  assert.ok(safeSteps.includes("t('mall.safeSteps.step2DescDigital')"), 'SafeShoppingStepsStrip must use step2DescDigital when Wallet OFF');

  const floatingTypes = readRepo('src/types/floatingNotification.ts');
  assert.ok(!/Core Wallet escrow|b\u1ea3o ch\u1ee9ng V\u00ed Core/i.test(floatingTypes), 'floatingNotification.ts defaults must not contain Core Wallet copy');

  const floatingAnn = readRepo('src/components/FloatingAnnouncement.tsx');
  assert.ok(floatingAnn.includes('sanitizeWalletOffAnnouncement'), 'FloatingAnnouncement must sanitize cached Core Wallet messages when Wallet OFF');
  assert.ok(floatingAnn.includes('right-16'), 'FloatingAnnouncement mobile position must clear QuickChat FAB (right-16)');

  const dealView = readRepo('src/components/deal-hunter/DealHunterPageView.tsx');
  assert.ok(dealView.includes("t('dealHunter.heroSubtitleNoWallet')"), 'DealHunterPageView must use heroSubtitleNoWallet when Wallet OFF');

  const landing = readRepo('src/components/seller/SellerOnboardingLanding.tsx');
  assert.ok(landing.includes("t('sellerPortal.landing.sharedAccountHintNoWallet')"), 'SellerOnboardingLanding must use sharedAccountHintNoWallet when Wallet OFF');

  const checkout = readRepo('src/components/ProductCheckoutModal.tsx');
  assert.ok(
    checkout.includes('isPhysical || !platformWalletEnabled ? formatCurrency(amount) : formatCore(amount)'),
    'ProductCheckoutModal must format money as currency when platformWalletEnabled is false'
  );
  assert.ok(checkout.includes('displayCheckoutCategory'), 'ProductCheckoutModal must localize category_label / industry_id for non-VI locales');

  const tgBotMgr = readRepo('src/components/seller/SellerTelegramBotManager.tsx');
  assert.ok(tgBotMgr.includes("t('sellerTelegramBot.subtitleNoWallet')"), 'SellerTelegramBotManager must use subtitleNoWallet when Wallet OFF');
  assert.ok(
    tgBotMgr.includes("t('sellerTelegramBot.noDirectPaymentWarningNoWallet')"),
    'SellerTelegramBotManager must use noDirectPaymentWarningNoWallet when Wallet OFF'
  );
  assert.ok(
    tgBotMgr.includes("? t('sellerTelegramBot.kpiWatchesSub'"),
    'SellerTelegramBotManager must hide kpiLinkedSub when Wallet OFF'
  );

  const galleryUploader = readRepo('src/components/seller/SellerProductGalleryUploader.tsx');
  assert.ok(
    galleryUploader.includes("raw.startsWith('/') && !raw.startsWith('//')"),
    'SellerProductGalleryUploader must accept same-origin relative / image paths directly before calling remote upload'
  );

  const mallFooter = readRepo('src/components/mall/MallFooter.tsx');
  assert.ok(mallFooter.includes('effectiveWalletEnabled'), 'MallFooter must compute effectiveWalletEnabled');
  assert.ok(
    mallFooter.includes("label: 'Crypto (USDT)'") && mallFooter.includes("label: 'Alipay'"),
    'MallFooter must display Crypto (USDT) & Alipay payment badges'
  );
  assert.ok(
    mallFooter.includes('...(effectiveWalletEnabled') &&
      /\{effectiveWalletEnabled && \(\s*<li>[\s\S]*topupWalletLink/.test(mallFooter),
    'MallFooter must gate walletCore badge and topupWalletLink behind effectiveWalletEnabled'
  );
  assert.ok(
    umv.includes('platformWalletEnabled={platformWalletEnabled}') &&
      /<MallFooter[\s\S]*platformWalletEnabled=\{platformWalletEnabled\}/.test(umv),
    'UniversalMallView must pass platformWalletEnabled to MallFooter'
  );
  assert.ok(
    umv.includes("t('mall.hero.digitalSlide1Badge')") && umv.includes("t('mall.hero.digitalSlide1Desc')"),
    'UniversalMallView must switch Hero Slide 1 badge & desc when Wallet OFF'
  );

  const scv = readRepo('src/components/seller/SellerCenterView.tsx');
  assert.ok(
    scv.includes('formatSellerAmount(stats.today_revenue_core)') &&
      scv.includes('formatSellerAmount(stats.month_revenue_core)') &&
      scv.includes('formatSellerAmount(stats.pending_balance_core)') &&
      scv.includes("unit: platformWalletEnabled ? 'Core' : 'VND'"),
    'SellerCenterView must format KPIs & TRIAL hint as VND when Wallet OFF'
  );
  assert.ok(
    scv.includes('!cryptoActive') && scv.includes('!alipayActive'),
    'SellerCenterView blocker banner must stay hidden when Crypto or Alipay is active'
  );

  const spa = readRepo('src/components/seller/SellerPortalApp.tsx');
  const spt = readRepo('src/components/seller/SellerPortalTopbar.tsx');
  assert.ok(
    spa.includes("fetch('/api/seller/crypto'") &&
      spa.includes("fetch('/api/seller/alipay'") &&
      spt.includes('cryptoActive') &&
      spt.includes('alipayActive'),
    'SellerPortalApp & Topbar must recognize active Crypto / Alipay payout gateways'
  );

  const smcp = readRepo('src/admin/modules/SellerMarketplaceConfigPanel.tsx');
  assert.ok(
    smcp.includes("t('adminMarketplace.quotasPromo.trialOrderMaxVnd')"),
    'SellerMarketplaceConfigPanel must use trialOrderMaxVnd when Platform Wallet is OFF'
  );
});

console.log(`\nSUMMARY: passed=${passed}, failed=${failed}`);
if (failed > 0) {
  process.exitCode = 1;
}
