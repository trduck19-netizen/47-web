/**
 * Suite #65 — Post-802e12b Audit Closure (§1–§15, excluding §12 @BotFather awaiting owner token)
 *
 * Covers:
 * - §1: Polysemous "ship"->boat fixes across vi/en/zh/lo/th (incl. lo shippingFrom/specShipsFrom/fulfillBtn) while keeping ru intact
 * - §2: zh "瞬间0" -> "极速0秒" (with 秒 unit) & th/lo/ru unit/length fixes
 * - §3: Pre-paint anti-VI-flash bootstrap (`ensureInitialLocaleReady` in main.tsx + `isLocaleReady` preloader gate in App.tsx)
 * - §4: Anti-UA-rotation `noip:pool` ceiling in `d1_ip_rate_limit.ts` (31 distinct UAs blocked with 429; CF-Connecting-IP untouched)
 * - §5: Log sanitizer (`stripAnsi`, `sanitizeLogText`, `formatLogPathLabel`, `inspectLogHygiene`) & strict hygiene in `check-docs-logs-utf8.mjs`
 * - §6: `MallFooter` single render site & anchor correction in `docs/bao_cao_hau_kiem_55979bb_08_12.md`
 * - §7: Langfuse SSRF / DNS rebinding (DoH pre-fetch fail-closed, `redirect: 'manual'`, IPv4-mapped IPv6 hex `::ffff:7f00:1`)
 * - §8 & §14: Zero silent `.catch(() => {})` on `ensureAiLogsTable`, scam REJECT (`auditLogFailed` + `security_logs` fallback), 6 `logAdminAudit`/Langfuse sites, `ensureAiKnowledgeTable`, `bumpAiKnowledgeEpoch`
 * - §9: Migration 0082 & 0083 `CREATE INDEX` strictly inside `if (tableSet.has('ai_automation_logs'))` guard
 * - §13: First-class lazy Admin AI Center (`#/ai-control-center`), clean short-query sidebar search (no Vietnamese sponsor-label substring noise for "AI"), and `#/automation-center` quick-access card
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  formatLogPathLabel,
  inspectLogHygiene,
  sanitizeLogText,
  stripAnsi,
} from '../lib/log-sanitizer.mjs';
import { scanDocsLogEncodings } from '../check-docs-logs-utf8.mjs';
import { buildTscRatchetLogText, listCommitsInRange } from '../update-tsc-baseline.mjs';
import { listKnowledgeChunksAdmin } from '../../functions/services/ai_knowledge_service';
import {
  ensureInitialLocaleReady,
  IN_APP_LOCALE_SWITCH_TIMEOUT_MS,
  isLocaleChunkLoaded,
} from '../../src/context/LanguageContext';
import {
  applyStorefrontThemeToDocument,
  DEFAULT_STOREFRONT_THEME,
  LEGACY_STOREFRONT_THEME_STORAGE_KEY,
  persistStorefrontTheme,
  readStorefrontThemePreference,
  STOREFRONT_THEME_EVENT,
  STOREFRONT_THEME_STORAGE_KEY,
  subscribeStorefrontThemeChanges,
} from '../../src/utils/storefrontTheme';
import {
  consumeD1RateBucket,
  isIpLessRateLimitKey,
  resolveRateLimitClientKey,
} from '../../functions/services/d1_ip_rate_limit';
import {
  isPrivateOrReservedIp,
  OFFICIAL_LANGFUSE_HOSTS,
  resolveAndVerifyPublicDns,
  sendLangfuseTraceIfConfigured,
  validateSafeLangfuseBaseUrl,
} from '../../functions/services/ai_guardrails_service';
import { checkProductTextAgainstScamReports } from '../../functions/services/gemini_ai_service';
import { hashNormalizedIdentifier, normalizeScamIdentifier } from '../../functions/services/scam_risk_service';
import { matchesAdminSidebarQuery } from '../../src/admin/components/AdminSidebar';
import { resolveAiCenterTabFromHash } from '../../src/admin/modules/AiControlCenterModule';

const ROOT = process.cwd();
const readRepo = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

let passed = 0;
let failed = 0;

async function step(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ✅ [${passed}] ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  ❌ [FAIL] ${name}:`, err?.message || err);
  }
}

async function main() {
  console.log('\n=== Suite #65: Post-802e12b Audit Closure (§1–§15) ===');

  // 1. §1 & §2: 6-locale polysemous ship/boat fixes, ru untouched, zh 极速0秒 & unit fixes
  await step('§1 & §2: 6-locale ship/boat mistranslations fixed, ru physicalTab intact, zh 极速0秒 & th/lo/ru units clean', () => {
    const vi = JSON.parse(readRepo('src/locales/vi.json'));
    const en = JSON.parse(readRepo('src/locales/en.json'));
    const zhRaw = readRepo('src/locales/zh.json');
    const zh = JSON.parse(zhRaw);
    const loRaw = readRepo('src/locales/lo.json');
    const lo = JSON.parse(loRaw);
    const thRaw = readRepo('src/locales/th.json');
    const th = JSON.parse(thRaw);
    const ru = JSON.parse(readRepo('src/locales/ru.json'));

    assert.equal(vi.mall.products.physicalTab, '🚚 H\u00e0ng V\u1eadt L\u00fd (Giao H\u00e0ng)');
    assert.equal(en.mall.products.physicalTab, '🚚 Physical Goods (Delivery)');
    assert.equal(zh.mall.products.physicalTab, '🚚 实物商品（快递配送）');
    assert.equal(lo.mall.products.physicalTab, '🚚 ສິນຄ້າວັດຖຸ (ຈັດສົ່ງ)');
    assert.equal(th.mall.products.physicalTab, '🚚 สินค้าจริง (จัดส่ง)');
    // ru MUST remain untouched!
    assert.equal(ru.mall.products.physicalTab, '🚚 С доставкой');

    // Zero boat/ship mistranslations across zh/lo/th
    assert.equal(zhRaw.includes('船舶'), false, 'zh.json must not contain 船舶');
    assert.equal(/ເຮືອ(?!ນ)/.test(loRaw), false, 'lo.json must not contain standalone ເຮືອ (boat)');
    assert.equal(lo.shopeePhysical.shippingFrom, 'ຈັດສົ່ງຈາກ');
    assert.equal(lo.publicStore.specShipsFrom, 'ຈັດສົ່ງຈາກ');
    const loSellerPack = JSON.parse(readRepo('src/locales/packs/seller-lo.json'));
    assert.equal((loSellerPack.sellerProductEditor || lo.sellerProductEditor).fulfillBtn, 'ຈັດສົ່ງ / ດຳເນີນການ');
    assert.equal(loRaw.includes('ລ່າສັດ'), false, 'lo.json must not contain ລ່າສັດ (hunt animals)');
    assert.equal(thRaw.includes('(เรือ)'), false, 'th.json must not contain (เรือ)');
    assert.equal(th.mall.categories.sectionSubtitle, '(5 หมวดหมู่หลัก)');

    // §2 zh 瞬间0 fixed across all 3 keys with 秒 unit
    assert.equal(zhRaw.includes('"瞬间0"'), false, 'zh.json must not contain truncated "瞬间0"');
    assert.equal(zh.mall.services.instantDelivery, '极速0秒');
    assert.equal(zh.mall.products.badgeInstant, '极速0秒');
    assert.equal(zh.shopeePhysical.instant0s, '极速0秒');
    assert.equal(zh.shopeePhysical.filterInstant0s, '极速0秒数字');

    // th/ru unit & concise label checks
    assert.equal(th.mall.hero.side2Badge, 'VietQR 0 วิ');
    assert.equal(th.mall.services.support247, 'ช่วยเหลือ 24/7');
    assert.ok(th.mall.services.support247.length <= 18);
    assert.equal(ru.store.instantDelivery, 'Мгновенная выдача 0с');
    assert.equal(ru.shopeePhysical.filterInstant0s, 'Мгновенные цифровые (0с)');
    assert.equal(/\b0s\b/.test(readRepo('src/locales/ru.json')), false, 'ru.json must standardize on Cyrillic 0с (no Latin 0s)');
  });

  // 2. §3: Pre-paint anti-VI-flash bootstrap & preloader gate
  await step('§3: Pre-paint locale readiness in LanguageContext, main.tsx bootstrap & App.tsx preloader gate', async () => {
    const mainSrc = readRepo('src/main.tsx');
    const appSrc = readRepo('src/App.tsx');
    const ctxSrc = readRepo('src/context/LanguageContext.tsx');
    const htmlSrc = readRepo('index.html');

    assert.ok(mainSrc.includes('ensureInitialLocaleReady'), 'main.tsx must await ensureInitialLocaleReady before mount');
    assert.ok(mainSrc.includes('await ensureInitialLocaleReady('), 'main.tsx must await ensureInitialLocaleReady');
    assert.ok(htmlSrc.includes('__PINE_LOCALE_BOOT_PENDING__'), 'index.html must gate window.load preloader hide on locale boot flag');
    assert.ok(appSrc.includes('isLocaleReady'), 'App.tsx must read isLocaleReady');
    assert.ok(appSrc.includes('if (!isLocaleReady) return;'), 'App.tsx must gate preloader dismissal on isLocaleReady');
    assert.ok(appSrc.includes('if (!isInitialLoadDone || !isLocaleReady) return;'), 'App.tsx URL-sync must not clobber popped URL before locale ready');
    assert.ok(ctxSrc.includes('langSwitchSeqRef') && ctxSrc.includes('isMountedRef'), 'LanguageContext must guard rapid switches & unmount');

    assert.equal(isLocaleChunkLoaded('vi'), true);
    assert.equal(await ensureInitialLocaleReady(500, { pathname: '/' }), true);
    assert.equal(await ensureInitialLocaleReady(500, { pathname: '/zh/' }), true);
    assert.equal(isLocaleChunkLoaded('zh'), true);
  });

  // 3. §4: Anti-UA-rotation `noip:pool` ceiling on real D1 schema
  await step('§4: Rotating 31 distinct User-Agents without IP triggers 429 via noip:pool while CF-Connecting-IP stays isolated', async () => {
    const { db, raw } = createProdSchemaD1Harness();
    const nowMs = Date.now();

    for (let i = 1; i <= 30; i++) {
      const req = new Request('https://universal-mall-shop.pages.dev/api/telegram/miniapp-auth', {
        method: 'POST',
        headers: { 'User-Agent': `RotateBot/${i}.0` },
      });
      const key = await resolveRateLimitClientKey(req);
      assert.ok(key.startsWith('ua:'), `Expected ua: bucket key, got ${key}`);
      assert.equal(isIpLessRateLimitKey(key), true);
      const res = await consumeD1RateBucket(db as any, key, 'TG_MINIAPP_AUTH', 30, 60, nowMs);
      assert.equal(res.ok, true, `Request #${i} should be allowed within 30/60s`);
    }

    // 31st request with a brand-new User-Agent MUST be blocked by shared `noip:pool` WITHOUT inserting a 31st ua: row
    const req31 = new Request('https://universal-mall-shop.pages.dev/api/telegram/miniapp-auth', {
      method: 'POST',
      headers: { 'User-Agent': 'RotateBot/31-fresh-ua' },
    });
    const key31 = await resolveRateLimitClientKey(req31);
    const res31 = await consumeD1RateBucket(db as any, key31, 'TG_MINIAPP_AUTH', 30, 60, nowMs);
    assert.equal(res31.ok, false, '31st rotated UA must be rejected by shared noip:pool');
    if (!res31.ok) {
      assert.equal(res31.status, 429);
      assert.equal(res31.code, 'RATE_LIMITED');
    }

    // Spoofed X-Forwarded-For & True-Client-IP without CF-Connecting-IP MUST also be capped by noip:pool (P1-1)
    const spoofXffReq = new Request('https://universal-mall-shop.pages.dev/api/telegram/miniapp-auth', {
      method: 'POST',
      headers: { 'X-Forwarded-For': '198.51.100.99', 'User-Agent': 'SpoofXff/1' },
    });
    const spoofXffKey = await resolveRateLimitClientKey(spoofXffReq);
    assert.ok(spoofXffKey.startsWith('xff:'), `Untrusted XFF must be hashed xff:, got ${spoofXffKey}`);
    assert.equal(isIpLessRateLimitKey(spoofXffKey), true);
    const spoofXffRes = await consumeD1RateBucket(db as any, spoofXffKey, 'TG_MINIAPP_AUTH', 30, 60, nowMs);
    assert.equal(spoofXffRes.ok, false, 'Spoofed XFF without CF-Connecting-IP must be rejected when noip:pool is full');

    const spoofTrueReq = new Request('https://universal-mall-shop.pages.dev/api/telegram/miniapp-auth', {
      method: 'POST',
      headers: { 'True-Client-IP': '198.51.100.100' },
    });
    const spoofTrueKey = await resolveRateLimitClientKey(spoofTrueReq);
    assert.ok(spoofTrueKey.startsWith('xff:'));
    const spoofTrueRes = await consumeD1RateBucket(db as any, spoofTrueKey, 'TG_MINIAPP_AUTH', 30, 60, nowMs);
    assert.equal(spoofTrueRes.ok, false, 'Spoofed True-Client-IP without CF-Connecting-IP must be rejected');

    // Rejected flood must NOT bloat TG_MINIAPP_AUTH with junk rows beyond the 30 allowed
    const uaRowCount = (raw.prepare("SELECT COUNT(*) AS cnt FROM ip_rate_limits WHERE action_type = 'TG_MINIAPP_AUTH'").get() as { cnt: number }).cnt;
    assert.equal(uaRowCount, 30, 'Rejected noip:pool flood must not create extra per-key rows in D1');

    // Real Cloudflare Edge traffic with CF-Connecting-IP is unaffected by `noip:pool`
    const realReq = new Request('https://universal-mall-shop.pages.dev/api/telegram/miniapp-auth', {
      method: 'POST',
      headers: { 'CF-Connecting-IP': '203.0.113.42', 'User-Agent': 'RealBrowser/1.0' },
    });
    const realKey = await resolveRateLimitClientKey(realReq);
    assert.equal(realKey, '203.0.113.42');
    assert.equal(isIpLessRateLimitKey(realKey), false);
    const realRes = await consumeD1RateBucket(db as any, realKey, 'TG_MINIAPP_AUTH', 30, 60, nowMs);
    assert.equal(realRes.ok, true, 'CF-Connecting-IP client must not be impacted by noip:pool');

    // Confirm noip:pool row recorded on separate pool action
    const poolRow = raw
      .prepare("SELECT ip_address, attempts FROM ip_rate_limits WHERE action_type = 'TG_MINIAPP_AUTH:NOIP_POOL'")
      .get() as { ip_address?: string; attempts?: number } | undefined;
    assert.equal(poolRow?.ip_address, 'noip:pool');
    assert.equal(poolRow?.attempts, 33);
  });

  // 4. §5: Log sanitizer & hygiene enforcement in check-docs-logs-utf8.mjs
  await step('§5: Log sanitizer strips ANSI & host user paths and check-docs-logs-utf8 flags hygiene violations', () => {
    const dirtySample =
      '\x1b[36mvite v5.4.21\x1b[39m built in C:\\Users\\farm2\\AppData\\Local\\Temp\\wcg-clean-verify-abc\\repo\n' +
      '(!) C:/Users/farm2/tmp/src/a.ts is dynamically imported by C:/Users/farm2/tmp/src/b.tsx\n' +
      'Lower: c:\\users\\farm2\\secret\\x.log | Json: {"p":"C:\\\\Users\\\\farm2\\\\scratch\\\\m.json"}\n' +
      'Manifest: ../../Users/farm2/.gemini/antigravity/brain/xyz/scratch/manifest_802e12b.json (files=10/10)\n' +
      `Repo: ${ROOT}\\docs\\build_success.log\n`;
    assert.equal(stripAnsi('\x1b[32mOK\x1b[39m'), 'OK');
    const clean = sanitizeLogText(dirtySample, { repoRoot: ROOT });
    const hygiene = inspectLogHygiene(clean);
    assert.equal(hygiene.ok, true, `Expected clean log, got ${JSON.stringify(hygiene)}`);
    assert.equal(hygiene.ansiCount, 0);
    assert.equal(hygiene.hostPathCount, 0);
    assert.equal(clean.toLowerCase().includes('farm2'), false);
    assert.ok(clean.includes('<REPO_ROOT>'));
    assert.ok(clean.includes('is dynamically imported by'), 'Non-greedy sanitizer must preserve prose between paths');
    assert.ok(clean.includes('(files=10/10)'), 'Non-greedy sanitizer must preserve trailing (files=10/10)');
    assert.equal(inspectLogHygiene('c:\\users\\farm2\\x.txt').ok, false, 'Lowercase Windows user path must be flagged');
    assert.equal(inspectLogHygiene('{"p":"C:\\\\Users\\\\farm2\\\\x.json"}').ok, false, 'JSON-escaped Windows path must be flagged');
    const bareHomeRedacted = sanitizeLogText('HOME=C:\\Users\\farm2 (done)', { repoRoot: ROOT });
    assert.equal(bareHomeRedacted.toLowerCase().includes('farm2'), false, 'Bare home dir must not leak username');
    assert.ok(bareHomeRedacted.includes('(done)'), 'Bare home dir redaction must preserve trailing punctuation');

    const externalManifest = formatLogPathLabel(
      path.resolve(ROOT, '../../Users/farm2/scratch/manifest_test.json'),
      ROOT,
      'EXTERNAL_MANIFEST'
    );
    assert.equal(externalManifest, '<EXTERNAL_MANIFEST>/manifest_test.json');
    assert.equal(formatLogPathLabel(path.join(ROOT, 'docs'), ROOT), 'docs');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'suite65-log-hygiene-'));
    try {
      fs.writeFileSync(path.join(tmpDir, 'build_success.log'), '\x1b[36mANSI\x1b[39m C:\\Users\\farm2\\x.log\n', 'utf8');
      const failScan = scanDocsLogEncodings(tmpDir, [], { checkHygiene: true });
      assert.equal(failScan.ok, false, 'Hygiene scanner must reject ANSI & host paths');

      fs.writeFileSync(path.join(tmpDir, 'build_success.log'), 'vite clean build in <CLEAN_WORKTREE>\n', 'utf8');
      const passScan = scanDocsLogEncodings(tmpDir, [], { checkHygiene: true });
      assert.equal(passScan.ok, true, 'Hygiene scanner must pass clean UTF-8 log');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  // 5. §6: MallFooter single render site & corrected report anchor
  await step('§6: MallFooter renders once in UniversalMallView.tsx and report 55979bb uses corrected anchor (no :4583)', () => {
    const mallSrc = readRepo('src/components/mall/UniversalMallView.tsx');
    const matches = mallSrc.match(/<MallFooter\b/g) || [];
    assert.equal(matches.length, 1, 'MallFooter must render at exactly 1 location');
    const reportSrc = readRepo('docs/bao_cao_hau_kiem_55979bb_08_12.md');
    assert.equal(reportSrc.includes('UniversalMallView.tsx:4583'), false, 'Outdated :4583 citation must be removed');
    assert.ok(reportSrc.includes('<MallFooter'), 'Report must cite <MallFooter symbol anchor');
  });

  // 6. §7: Langfuse SSRF / DNS rebinding / Redirect blocking
  await step('§7: Langfuse bridge blocks IPv4-mapped IPv6 hex, DNS rebinding to private IP, unresolved DNS & 302 redirects', async () => {
    assert.equal(OFFICIAL_LANGFUSE_HOSTS.has('cloud.langfuse.com'), true);
    assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
    assert.equal(isPrivateOrReservedIp('10.0.0.1'), true);
    assert.equal(isPrivateOrReservedIp('100.64.0.1'), true);
    assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
    assert.equal(isPrivateOrReservedIp('198.18.0.1'), true);
    assert.equal(isPrivateOrReservedIp('::1'), true);
    assert.equal(isPrivateOrReservedIp('fc00::1'), true);
    assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
    assert.equal(isPrivateOrReservedIp('::ffff:7f00:1'), true);
    assert.equal(isPrivateOrReservedIp('::127.0.0.1'), true);
    assert.equal(isPrivateOrReservedIp('::7f00:1'), true);
    assert.equal(isPrivateOrReservedIp('::a9fe:a9fe'), true);
    assert.equal(isPrivateOrReservedIp('2002:a9fe:a9fe::1'), true);
    assert.equal(isPrivateOrReservedIp('100::1'), true);
    assert.equal(isPrivateOrReservedIp('fec0::1'), true);
    assert.equal(isPrivateOrReservedIp('2001:0::1'), true);
    assert.equal(isPrivateOrReservedIp('0064:ff9b::1'), true);
    assert.equal(isPrivateOrReservedIp('not:an:ip'), true, 'Malformed colon string must fail CLOSED');
    assert.equal(isPrivateOrReservedIp('64:ff9b::1'), true);
    assert.equal(isPrivateOrReservedIp('93.184.216.34'), false);
    assert.equal(isPrivateOrReservedIp('2606:4700:4700::1111'), false);
    assert.equal(validateSafeLangfuseBaseUrl('https://[::ffff:7f00:1]'), null);
    assert.equal(validateSafeLangfuseBaseUrl('https://[::127.0.0.1]'), null);
    assert.equal(validateSafeLangfuseBaseUrl('https://[2002:a9fe:a9fe::1]'), null);
    assert.equal(validateSafeLangfuseBaseUrl('https://localhost.'), null);
    assert.equal(validateSafeLangfuseBaseUrl('https://foo.internal.'), null);
    assert.equal(validateSafeLangfuseBaseUrl('https://cloud.langfuse.com:8443'), null);

    // Case A0: Partial DoH failure (A returns public IP, AAAA returns SERVFAIL/500) -> fail-closed (P1-2)
    const partialDohFail = await resolveAndVerifyPublicDns('partial.attacker.example', {
      fetchImpl: (async (url: any) => {
        const u = String(url);
        if (u.includes('type=AAAA')) return new Response('err', { status: 503 });
        return new Response(JSON.stringify({ Status: 0, Answer: [{ type: 1, data: '93.184.216.34' }] }), { status: 200 });
      }) as any,
    });
    assert.equal(partialDohFail.ok, false, 'Partial DoH HTTP 503 on AAAA must fail closed');

    const nullStatusDoh = await resolveAndVerifyPublicDns('nullstatus.attacker.example', {
      fetchImpl: (async (url: any) => {
        const u = String(url);
        if (u.includes('type=AAAA')) return new Response(JSON.stringify({ Status: null, Answer: [] }), { status: 200 });
        return new Response(JSON.stringify({ Status: 0, Answer: [{ type: 1, data: '93.184.216.34' }] }), { status: 200 });
      }) as any,
    });
    assert.equal(nullStatusDoh.ok, false, 'DoH payload with Status:null must fail closed (not coerce to 0)');

    const baseTrace = {
      traceId: 'tr_ssrf_1',
      name: 'TEST',
      module: 'CSKH',
      targetId: 't1',
      model: 'gemini-3.5-flash-lite',
      input: 'hi',
      output: 'ok',
      promptTokens: 10,
      outputTokens: 5,
      cachedTokens: 0,
      totalTokens: 15,
      latencyMs: 50,
      score: 90,
      decision: 'AUTO_REPLIED',
      escalated: false,
      guardrailFlags: [],
      policyFlags: [],
      startedAtIso: new Date().toISOString(),
      endedAtIso: new Date().toISOString(),
    };

    // Case A: Custom host DNS rebinding to 127.0.0.1 -> blocked BEFORE fetch
    let fetchCalled = 0;
    const rebindRes = await sendLangfuseTraceIfConfigured({
      env: {
        LANGFUSE_PUBLIC_KEY: 'pk-test',
        LANGFUSE_SECRET_KEY: 'sk-test',
        LANGFUSE_BASE_URL: 'https://rebind.attacker.example',
      },
      trace: baseTrace,
      dnsResolveImpl: async () => ['93.184.216.34', '127.0.0.1'],
      fetchImpl: (async () => {
        fetchCalled++;
        return new Response('ok', { status: 200 });
      }) as any,
    });
    assert.equal(rebindRes.sent, false);
    assert.equal(rebindRes.error, 'LANGFUSE_DNS_PRIVATE_OR_UNRESOLVED');
    assert.equal(fetchCalled, 0, 'Must never POST when any resolved IP is private');

    // Case B: Empty DNS resolution -> fail-closed
    const emptyDns = await resolveAndVerifyPublicDns('nx.attacker.example', {
      dnsResolveImpl: async () => [],
    });
    assert.equal(emptyDns.ok, false);

    // Case C: Official host returning 302 redirect -> blocked via redirect:'manual'
    let capturedRedirect: RequestRedirect | undefined;
    const redirRes = await sendLangfuseTraceIfConfigured({
      env: {
        LANGFUSE_PUBLIC_KEY: 'pk-test',
        LANGFUSE_SECRET_KEY: 'sk-test',
        LANGFUSE_BASE_URL: 'https://cloud.langfuse.com',
      },
      trace: baseTrace,
      fetchImpl: (async (_url: any, init: any) => {
        capturedRedirect = init?.redirect;
        return new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254/latest' } });
      }) as any,
    });
    assert.equal(capturedRedirect, 'manual');
    assert.equal(redirRes.sent, false);
    assert.equal(redirRes.error, 'LANGFUSE_REDIRECT_BLOCKED');

    // Case D: Custom host resolving purely to public IP -> succeeds
    const okRes = await sendLangfuseTraceIfConfigured({
      env: {
        LANGFUSE_PUBLIC_KEY: 'pk-test',
        LANGFUSE_SECRET_KEY: 'sk-test',
        LANGFUSE_BASE_URL: 'https://selfhost.langfuse.example',
      },
      trace: baseTrace,
      dnsResolveImpl: async () => ['93.184.216.34'],
      fetchImpl: (async () => new Response(JSON.stringify({ ok: true }), { status: 207 })) as any,
    });
    assert.equal(okRes.sent, true);
    assert.equal(okRes.status, 207);
  });

  // 7. §8 & §14: Zero silent audit/schema swallowing + runtime scam REJECT fallback
  await step('§8 & §14: Zero silent catch in ensureAiLogsTable/scam-reject/logAdminAudit/ai_knowledge & runtime fallback audit works', async () => {
    const geminiSrc = readRepo('functions/services/gemini_ai_service.ts');
    const kbSrc = readRepo('functions/services/ai_knowledge_service.ts');

    // Check targeted functions no longer swallow errors silently
    const ensureLogsBlock = geminiSrc.slice(
      geminiSrc.indexOf('async function ensureAiLogsTable'),
      geminiSrc.indexOf('async function logAdminAuditWithWarn')
    );
    assert.equal(ensureLogsBlock.includes('.catch(() => {})'), false, 'ensureAiLogsTable must not silently swallow errors');
    assert.equal(/catch\s*\{\s*\}/.test(ensureLogsBlock), false, 'ensureAiLogsTable must not have empty catch {}');

    const scamBlock = geminiSrc.slice(
      geminiSrc.indexOf('export async function checkProductTextAgainstScamReports'),
      geminiSrc.indexOf('export async function recordLayer1ProductPassForActiveShop')
    );
    assert.equal(scamBlock.includes('.catch(() => {})'), false, 'checkProductTextAgainstScamReports must not swallow logAiAutomationDecision');
    assert.ok(scamBlock.includes('auditLogFailed'), 'checkProductTextAgainstScamReports must surface auditLogFailed');

    assert.equal(/logAdminAudit\([\s\S]{0,400}\)\.catch\(\(\)\s*=>\s*\{\}\)/.test(geminiSrc), false, 'Zero silent logAdminAudit().catch(() => {})');
    const kbEnsureBlock = kbSrc.slice(
      kbSrc.indexOf('export async function ensureAiKnowledgeTable'),
      kbSrc.indexOf('function mapKnowledgeRow')
    );
    assert.equal(kbEnsureBlock.includes('.catch(() => {})'), false, 'ensureAiKnowledgeTable/bumpAiKnowledgeEpoch must not silently swallow errors');
    assert.equal(/catch\s*\{\s*\}/.test(kbEnsureBlock), false);

    // Runtime test: force ai_automation_logs INSERT failure while scam_identifier_reports matches
    const { db, raw } = createProdSchemaD1Harness();
    const pepper = 'test_pepper_salt_suite_65_minimum_32_chars';
    const norm = await normalizeScamIdentifier({ db: db as any, idType: 'PHONE', rawValue: '0987654321' });
    assert.equal(norm.ok, true);
    const idHash = await hashNormalizedIdentifier(norm.normalizedValue, pepper);
    raw
      .prepare(
        `INSERT INTO scam_identifier_reports (id, id_type, id_hash, source, raw_preview, last_reported_at, status, created_at)
         VALUES ('sir_s65_1', 'PHONE', ?, 'COMMUNITY', '098***321', datetime('now'), 'REPORTED', datetime('now'))`
      )
      .run(idHash);

    // Wrap db.prepare so INSERT INTO ai_automation_logs throws while scam lookup + security_logs succeed
    const failingLogsDb = {
      prepare(sql: string) {
        if (/INSERT\s+INTO\s+ai_automation_logs/i.test(sql)) {
          return {
            bind() {
              return {
                async run() {
                  throw new Error('SIMULATED_AI_LOGS_WRITE_FAIL');
                },
              };
            },
          };
        }
        return (db as any).prepare(sql);
      },
      batch: (db as any).batch?.bind(db),
    };

    const origErr = console.error;
    const capturedErrs: string[] = [];
    console.error = (...args: any[]) => capturedErrs.push(args.map(String).join(' '));
    try {
      const scamRes = await checkProductTextAgainstScamReports({
        db: failingLogsDb as any,
        env: { PEPPER_SALT: pepper },
        productId: 'sprod_scam_65',
        sellerId: 'sel_scam_65',
        name: 'Li\u00ean h\u1ec7 0987654321 giao d\u1ecbch ri\u00eang',
      });
      assert.equal(scamRes.matched, true, 'Scam product MUST still be rejected when audit log write fails');
      assert.equal(scamRes.auditLogFailed, true, 'auditLogFailed flag MUST be true');
      assert.ok(
        capturedErrs.some((line) => line.includes('[ai_scam_reject]') && line.includes('SIMULATED_AI_LOGS_WRITE_FAIL')),
        'Error MUST be logged via console.error'
      );
      const fallbackAudit = raw
        .prepare("SELECT action, target_id FROM security_logs WHERE action = 'AI_SCAM_REJECT_AUDIT_FALLBACK' AND target_id = 'sprod_scam_65'")
        .get() as { action?: string; target_id?: string } | undefined;
      assert.equal(fallbackAudit?.action, 'AI_SCAM_REJECT_AUDIT_FALLBACK');
    } finally {
      console.error = origErr;
    }
  });

  // 8. §9: Migration 0082 & 0083 guarded index/stamp creation (works on BOTH fresh DBs and legacy pre-0082 DBs)
  await step('§9: Migration verifier guards idx_ai_logs_trace_id (0082) & idx_ai_logs_routing_tier (0083) via aiLogsTableEnsuredInBatch (fresh & legacy safe)', () => {
    const migSrc = readRepo('scripts/verify-and-apply-d1-migrations.mjs');

    const createAiLogsPos = migSrc.indexOf('CREATE TABLE IF NOT EXISTS ai_automation_logs');
    const block0082Start = migSrc.indexOf('// Migration 0082:');
    const block0083Start = migSrc.indexOf('// Migration 0083:');
    const applyStart = migSrc.indexOf('// 2. Apply all missing DDL');
    assert.ok(createAiLogsPos > 0 && block0082Start > createAiLogsPos && block0083Start > block0082Start && applyStart > block0083Start);
    assert.ok(migSrc.includes('aiLogsTableEnsuredInBatch'), 'Must explicitly track whether ai_automation_logs is guaranteed in batch');

    const s0082 = migSrc.slice(block0082Start, block0083Start);
    const guard0082Idx = s0082.indexOf("if (tableSet.has('ai_automation_logs') || aiLogsTableEnsuredInBatch)");
    const alter0082End = s0082.indexOf('ALTER TABLE ai_automation_logs ADD COLUMN http_status');
    const idx0082Pos = s0082.indexOf('idx_ai_logs_trace_id');
    const insert0082Pos = s0082.indexOf("'0082_ai_observability_and_guardrails_v1'");
    assert.ok(guard0082Idx > alter0082End && idx0082Pos > guard0082Idx && insert0082Pos > idx0082Pos);

    const s0083 = migSrc.slice(block0083Start, applyStart);
    const guard0083Idx = s0083.indexOf("if (tableSet.has('ai_automation_logs') || aiLogsTableEnsuredInBatch)");
    const alter0083End = s0083.indexOf('ALTER TABLE ai_automation_logs ADD COLUMN cache_mode');
    const idx0083Pos = s0083.indexOf('idx_ai_logs_routing_tier');
    const insert0083Pos = s0083.indexOf("'0083_ai_rag_tools_cache_routing_v2'");
    assert.ok(guard0083Idx > alter0083End && idx0083Pos > guard0083Idx && insert0083Pos > idx0083Pos);
  });

  // 9. §13: Admin AI Control Center discoverability, lazy load & short-query search precision
  await step('§13: Admin AI Control Center mounted lazily (#/ai-control-center), sidebar search filters "AI" cleanly & AutomationCenter links directly', () => {
    assert.equal(
      matchesAdminSidebarQuery('AI', {
        id: 'ai-control-center',
        label: 'Trung T\u00e2m AI & Kho RAG',
        keywords: ['ai', 'rag', 'gemini', 'router', 'cache'],
      }),
      true
    );
    assert.equal(
      matchesAdminSidebarQuery('AI', {
        id: 'sponsored-slots',
        label: 'Slot T\u00e0i Tr\u1ee3 & \u0110\u1ea5u Gi\u00e1',
        keywords: ['sponsored', 'slot', 'ads', 'quang cao', 'dau gia', 'tai tro'],
      }),
      false,
      'Searching "AI" must NOT match Vietnamese sponsor label substring'
    );
    assert.equal(
      matchesAdminSidebarQuery('RAG', {
        id: 'ai-control-center',
        label: 'Trung T\u00e2m AI & Kho RAG',
        keywords: ['ai', 'rag', 'knowledge'],
      }),
      true
    );
    assert.equal(
      matchesAdminSidebarQuery('C\u00e0i \u0111\u1eb7t', {
        id: 'ai-control-center',
        label: 'Trung T\u00e2m AI & Kho RAG',
        keywords: ['ai', 'rag', 'cai dat', 'settings'],
      }),
      true
    );

    assert.equal(
      matchesAdminSidebarQuery('se', {
        id: 'sepay',
        label: 'C\u1ed5ng Thanh To\u00e1n SePay',
        keywords: ['sepay', 'vietqr'],
      }),
      true,
      '2-char type-ahead "se" must still match SePay'
    );
    assert.equal(
      matchesAdminSidebarQuery('ИИ', {
        id: 'sponsored-slots',
        label: 'Slot T\u00e0i Tr\u1ee3',
        keywords: ['sponsored'],
      }),
      false,
      'Non-Latin query must NOT return every sidebar item unfiltered'
    );
    assert.equal(resolveAiCenterTabFromHash('#/ai-rag'), 'knowledge');
    assert.equal(resolveAiCenterTabFromHash('#/ai-control-center?tab=config'), 'config');
    assert.equal(resolveAiCenterTabFromHash('#/ai-center?tab=knowledge'), 'knowledge');

    const adminAppSrc = readRepo('src/admin/AdminApp.tsx');
    const sidebarSrc = readRepo('src/admin/components/AdminSidebar.tsx');
    const topbarSrc = readRepo('src/admin/components/AdminTopbar.tsx');
    const autoSrc = readRepo('src/admin/modules/AutomationCenterModule.tsx');
    const i18nGuardSrc = readRepo('scripts/check-hardcoded-i18n.cjs');
    const appSrc = readRepo('src/App.tsx');

    assert.ok(adminAppSrc.includes("import('./modules/AiControlCenterModule')"), 'AiControlCenterModule must be React.lazy loaded');
    assert.ok(adminAppSrc.includes("'ai-control-center'"), 'AdminApp must register ai-control-center tab');
    assert.ok(adminAppSrc.includes("currentBase === 'ai-rag' ? '?tab=knowledge'"), 'AdminApp must preserve ?tab=knowledge on #/ai-rag alias');
    assert.ok(appSrc.includes("'#/ai-control-center'") && appSrc.includes("'#/ai-rag'"), 'App.tsx ADMIN_HASH_PREFIXES must include AI Center routes');
    assert.ok(sidebarSrc.includes("id: 'ai-control-center'"), 'AdminSidebar must include ai-control-center item');
    const adminCoreEn = JSON.parse(readRepo('src/locales/packs/admin-core-en.json'));
    assert.ok(
      topbarSrc.includes('admShellExt.tab_') && Boolean(adminCoreEn?.admShellExt?.tab_ai_control_center),
      'AdminTopbar must include ai-control-center title via 6-lang admShellExt pack'
    );
    assert.ok(autoSrc.includes('automation-ai-center-card') && autoSrc.includes('onOpenAiCenter'), 'AutomationCenterModule must expose quick-access AI card');
    assert.ok(i18nGuardSrc.includes("'src/admin/modules/AiControlCenterModule.tsx'"), 'AiControlCenterModule must be scanned by check-hardcoded-i18n');
    assert.ok(i18nGuardSrc.includes("'src/admin/modules/AutomationCenterModule.tsx'"), 'AutomationCenterModule must be scanned by check-hardcoded-i18n');
  });

  // 10. Post-c03f233 §2 (INFO-2): Slow-network in-app locale switch defers commit until chunk resolves (zero VI flash)
  await step('INFO-2 (§2): In-app locale switch defers commit until target chunk loads with 8000ms busy cap (zero 1500ms premature VI commit)', () => {
    assert.ok(
      IN_APP_LOCALE_SWITCH_TIMEOUT_MS >= 8000,
      `IN_APP_LOCALE_SWITCH_TIMEOUT_MS must be >= 8000ms, got ${IN_APP_LOCALE_SWITCH_TIMEOUT_MS}`
    );
    const langCtxSrc = readRepo('src/context/LanguageContext.tsx');
    const langSelSrc = readRepo('src/components/LanguageSelector.tsx');

    assert.equal(
      langCtxSrc.includes('setTimeout(resolve, 1500)'),
      false,
      'Must remove premature 1500ms race-and-commit that flashed VI dict on slow networks'
    );
    assert.ok(
      langCtxSrc.includes('if (loadedDict && isLocaleChunkLoaded(targetLang, reqPacks)) {\n            commitLangSwitch();\n          }'),
      'setLanguage must commit ONLY after loadedDict resolves and target chunk + domain packs are loaded'
    );
    assert.ok(
      langCtxSrc.includes('if (loadedDict && isLocaleChunkLoaded(nextLang, reqPacks)) {\n            commitUrlSync();\n          }'),
      'syncLanguageFromUrl must also defer commit until loadedDict + domain packs resolve'
    );
    assert.equal(
      langCtxSrc.includes('finalizeUrlSync'),
      false,
      'syncLanguageFromUrl must NOT prematurely commit on timeout or failed load'
    );
    const ariaBusyCount = (langSelSrc.match(/aria-busy=\{isSwitchingLocale \|\| undefined\}/g) || []).length;
    assert.equal(ariaBusyCount, 2, 'LanguageSelector must reflect isSwitchingLocale via aria-busy on BOTH dropdown and pill/footer variants');
  });

  // 11. Post-c03f233 §3 (INFO-4) & §4 (INFO-5): Per-commit tsc ratchet log & direct monitored log count in hygiene guard
  await step('INFO-4 & INFO-5 (§3/§4): update-tsc-baseline writes clean per-commit audit log & check-docs-logs-utf8 auto-discovers + prints exact totals', () => {
    const sampleLog = buildTscRatchetLogText({
      timestampUtc: '2026-12-09T11:10:00.000Z',
      mode: 'verify-only',
      headSha: 'abc1234',
      prevBaselineSha: '640b8a0',
      commitsInRange: ['abc1234 fix: sample commit'],
      prevMaxTotal: 1564,
      currentTotal: 1564,
      newMaxTotal: 1564,
      ratchetEval: {
        checkedChangedTsFiles: 2,
        checkedChangedTsFileList: ['src/App.tsx', 'src/utils/storefrontTheme.ts'],
        perFileDiffZeroPassed: true,
        ratchetGatePassed: true,
        canRatchetDown: false,
        perFileRegressions: [],
      },
      prevByFile: { 'src/App.tsx': 3 },
      currentByFile: { 'src/App.tsx': 3, 'src/utils/storefrontTheme.ts': 0 },
      exitCode: 0,
    });
    assert.ok(sampleLog.includes('COMMIT_RANGE=640b8a0..abc1234'));
    assert.ok(sampleLog.includes('CHECKED_CHANGED_TS_FILES=2'));
    assert.ok(sampleLog.includes('- src/App.tsx: 3 -> 3 (delta=+0, inBaseline=true)'));
    assert.ok(sampleLog.includes('- src/utils/storefrontTheme.ts: 0 -> 0 (delta=+0, inBaseline=false)'));
    assert.ok(sampleLog.includes('TSC_RATCHET_EXIT=0'));
    assert.equal(inspectLogHygiene(sampleLog).ok, true, 'Generated tsc ratchet log must be ANSI-free and host-path-free');
    assert.ok(
      readRepo('scripts/update-tsc-baseline.mjs').includes("formatLogPathLabel(resolvedLogPath, rootDir, 'EXTERNAL_LOG')"),
      'update-tsc-baseline stdout JSON must sanitize external --log-file paths via formatLogPathLabel'
    );

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wcg-log-info5-'));
    try {
      fs.writeFileSync(path.join(tmpDir, 'build_success.log'), 'BUILD_EXIT=0\n', 'utf8');
      fs.writeFileSync(path.join(tmpDir, 'deploy_all_abc1234.log'), 'DEPLOY_ALL_EXIT=0\n', 'utf8');
      fs.writeFileSync(path.join(tmpDir, 'browser_qa_abc1234.log'), 'BROWSER_QA_EXIT=0\n', 'utf8');
      fs.writeFileSync(path.join(tmpDir, 'live_security_probes_abc1234.log'), 'LIVE_SECURITY_PROBES_EXIT=0\n', 'utf8');
      fs.writeFileSync(path.join(tmpDir, 'tsc_ratchet_abc1234.log'), sampleLog, 'utf8');
      fs.writeFileSync(path.join(tmpDir, 'ai_logs_pre0082_count_abc1234.log'), 'AI_LOGS_COUNT_EXIT=0\n', 'utf8');
      const scanClean = scanDocsLogEncodings(tmpDir, [], { checkHygiene: true, hygieneSha: 'abc1234' });
      assert.equal(scanClean.ok, true);
      assert.equal(scanClean.checked.length, 6, 'Must auto-discover all 6 monitored release log families');
      assert.equal(scanClean.hygieneCheckedCount, 6, 'All 6 files matching MONITORED_EXACT or --sha must be hygiene-checked');

      // Inject a host path in a SHA-scoped log and verify --sha hygiene catches it
      fs.writeFileSync(path.join(tmpDir, 'browser_qa_abc1234.log'), 'PATH=C:\\Users\\alice\\secret.log\n', 'utf8');
      const scanDirty = scanDocsLogEncodings(tmpDir, [], { checkHygiene: true, hygieneSha: 'abc1234' });
      assert.equal(scanDirty.ok, false, 'Must fail when a SHA-scoped log leaks host path');
      assert.equal(scanDirty.failures.length, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  // 12. Post-c03f233 §5: Locale-agnostic unified Storefront theme SSOT (Light default across vi/en/zh/lo/th/ru + cross-surface sync)
  await step('§5: Storefront theme SSOT defaults identically to Light across all 6 locales, syncs same-tab/cross-tab, and fixes App/SellerPortal desync', () => {
    assert.equal(DEFAULT_STOREFRONT_THEME, 'light');

    const origWindow = (globalThis as any).window;
    const origDocument = (globalThis as any).document;
    const origCustomEvent = (globalThis as any).CustomEvent;
    try {
      const store = new Map<string, string>();
      const listeners = new Map<string, Set<(ev: any) => void>>();
      const classes = new Set<string>(['dark']);
      const metaAttrs: Record<string, string> = { content: 'dark' };
      const htmlEl = {
        classList: {
          add: (c: string) => classes.add(c),
          remove: (c: string) => classes.delete(c),
        },
        style: { colorScheme: '' },
      };

      (globalThis as any).CustomEvent = class MockCustomEvent {
        type: string;
        detail: any;
        constructor(type: string, init?: { detail?: any }) {
          this.type = type;
          this.detail = init?.detail;
        }
      };
      (globalThis as any).document = {
        documentElement: htmlEl,
        head: { appendChild: () => {} },
        querySelector: (sel: string) =>
          sel === 'meta[name="color-scheme"]'
            ? { setAttribute: (k: string, v: string) => { metaAttrs[k] = v; } }
            : null,
      };
      (globalThis as any).window = {
        localStorage: {
          getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
          setItem: (k: string, v: string) => { store.set(k, String(v)); },
        },
        addEventListener: (t: string, fn: (ev: any) => void) => {
          if (!listeners.has(t)) listeners.set(t, new Set());
          listeners.get(t)!.add(fn);
        },
        removeEventListener: (t: string, fn: (ev: any) => void) => {
          listeners.get(t)?.delete(fn);
        },
        dispatchEvent: (ev: any) => {
          listeners.get(ev.type)?.forEach((fn) => fn(ev));
          return true;
        },
      };

      // Fresh profile with empty storage MUST resolve to 'light' regardless of locale pathname (/zh/, /lo/, /th/, /ru/, /en/, /)
      for (const localePath of ['/', '/en/', '/zh/', '/lo/', '/th/', '/ru/']) {
        (globalThis as any).window.location = { pathname: localePath };
        assert.equal(readStorefrontThemePreference(), 'light', `${localePath} must default to light`);
      }

      applyStorefrontThemeToDocument('light');
      assert.equal(classes.has('light'), true);
      assert.equal(classes.has('dark'), false);
      assert.equal(htmlEl.style.colorScheme, 'light');
      assert.equal(metaAttrs.content, 'light');

      const observed: string[] = [];
      const unsub = subscribeStorefrontThemeChanges((t) => observed.push(t));
      persistStorefrontTheme('dark');
      assert.equal(store.get(STOREFRONT_THEME_STORAGE_KEY), 'dark');
      assert.equal(store.get(LEGACY_STOREFRONT_THEME_STORAGE_KEY), 'dark');
      assert.equal(classes.has('dark'), true);
      assert.equal(classes.has('light'), false);
      assert.equal(htmlEl.style.colorScheme, 'dark');
      assert.equal(metaAttrs.content, 'dark');
      assert.deepEqual(observed, ['dark']);

      // Simulate storage event from another tab switching back to light
      (globalThis as any).window.dispatchEvent({
        type: 'storage',
        key: STOREFRONT_THEME_STORAGE_KEY,
        newValue: 'light',
      });
      assert.deepEqual(observed, ['dark', 'light']);

      // Simulate cross-tab localStorage.clear() (key === null, newValue === null) -> resets cleanly to light default
      store.clear();
      (globalThis as any).window.dispatchEvent({
        type: 'storage',
        key: null,
        newValue: null,
      });
      assert.deepEqual(observed, ['dark', 'light', 'light']);
      unsub();

      // Restricted storage (throwing setItem) must still update DOM cleanly
      (globalThis as any).window.localStorage.setItem = () => {
        throw new Error('QuotaExceededError');
      };
      persistStorefrontTheme('light');
      assert.equal(classes.has('light'), true);
      assert.equal(classes.has('dark'), false);
      assert.equal(metaAttrs.content, 'light');
    } finally {
      (globalThis as any).window = origWindow;
      (globalThis as any).document = origDocument;
      (globalThis as any).CustomEvent = origCustomEvent;
    }

    const appSrc = readRepo('src/App.tsx');
    const mallSrc = readRepo('src/components/mall/UniversalMallView.tsx');
    const sellerSrc = readRepo('src/components/seller/SellerPortalApp.tsx');
    const cssSrc = readRepo('src/index.css');
    const htmlSrc = readRepo('index.html');

    assert.equal(appSrc.includes('useState(true)'), false, 'App.tsx must NOT default isDarkMode to true on storefront');
    assert.ok(appSrc.includes("if (currentTab === 'admin') return;\n    if (currentTab === 'seller') return;"), 'App.tsx must isolate BOTH admin and seller tabs from storefront theme DOM overrides (preserving allow_dark_mode=false)');
    assert.equal(
      /setIsDarkMode\(\(prev\)\s*=>[\s\S]{0,120}persistStorefrontTheme/.test(appSrc),
      false,
      'App.tsx handleToggleTheme must NOT call impure persistStorefrontTheme inside setState updater'
    );
    assert.equal(
      /setIsDarkMode\(\(prev\)\s*=>[\s\S]{0,120}persistStorefrontTheme/.test(sellerSrc),
      false,
      'SellerPortalApp handleToggleTheme must NOT call impure persistStorefrontTheme inside setState updater'
    );
    assert.ok(appSrc.includes("readStorefrontThemePreference() === 'dark'"), 'App.tsx must initialize isDarkMode via storefrontTheme SSOT');
    assert.ok(appSrc.includes('subscribeStorefrontThemeChanges'), 'App.tsx must subscribe to storefront theme changes');
    assert.ok(mallSrc.includes('subscribeStorefrontThemeChanges'), 'UniversalMallView must subscribe to storefront theme changes');
    assert.ok(mallSrc.includes('persistStorefrontTheme'), 'UniversalMallView must persist theme via storefrontTheme SSOT');
    assert.ok(sellerSrc.includes('applyStorefrontThemeToDocument'), 'SellerPortalApp must keep light/dark classes & meta color-scheme symmetric');
    assert.ok(cssSrc.includes(':root:has(> head > meta[name="color-scheme"][content="light"])'), 'index.css must map meta color-scheme override into CSS');
    assert.ok(htmlSrc.includes("metaCs.setAttribute('content', 'light')") && !htmlSrc.includes('.style.'), 'index.html anti-FOUC script must update meta color-scheme cleanly with 0 CSP-violating .style.* assignments');
    assert.ok(STOREFRONT_THEME_EVENT === 'pine_storefront_theme_changed');
  });

  // 13. Post-eff5f21 nit closure: Action-clear theme button labels (6 langs), zero-falsy KB stats & explicit git log errors
  await step('Post-eff5f21: Non-inverted UserProfileModal & clear topbar theme labels (6 langs), RAG ?? 0 activeCount & explicit git log error in tsc:ratchet', async () => {
    const mallSrc = readRepo('src/components/mall/UniversalMallView.tsx');
    const profileSrc = readRepo('src/components/UserProfileModal.tsx');

    assert.ok(
      mallSrc.includes("isShopeeDark ? t('mall.footer.switchToLight') : t('mall.footer.switchToDark')"),
      'UniversalMallView topbar theme toggle must use explicit action labels (switchToLight / switchToDark)'
    );
    assert.equal(profileSrc.includes("'Chuy\u1ec3n T\u1ed1i'"), false, 'UserProfileModal must not contain inverted hardcoded VI dark-switch label');
    assert.equal(profileSrc.includes("'Chuy\u1ec3n S\u00e1ng'"), false, 'UserProfileModal must not contain inverted hardcoded VI light-switch label');
    assert.ok(
      profileSrc.includes("isDarkMode ? t('userProfileTheme.darkTitle') : t('userProfileTheme.lightTitle')") &&
        profileSrc.includes("isDarkMode ? t('userProfileTheme.switchToLightBtn') : t('userProfileTheme.switchToDarkBtn')"),
      'UserProfileModal must display matching current theme title and opposite target action button via i18n'
    );
    assert.equal(
      profileSrc.includes('<div className="shrink-0">\n                      <LanguageSelector'),
      false,
      'UserProfileModal must NOT wrap LanguageSelector inside bare shrink-0 without max-w-full (prevents pill clipping)'
    );
    assert.ok(
      profileSrc.includes('<LanguageSelector variant="pill" className="max-w-full min-w-0" />'),
      'UserProfileModal must let LanguageSelector variant="pill" wrap within max-w-full min-w-0'
    );

    for (const lang of ['vi', 'en', 'zh', 'lo', 'th', 'ru']) {
      const json = JSON.parse(readRepo(`src/locales/${lang}.json`));
      const footer = json?.mall?.footer || {};
      const up = json?.userProfileTheme || {};
      assert.ok(footer.switchToLight && footer.switchToDark, `${lang}.json must define mall.footer.switchToLight/Dark`);
      assert.notEqual(footer.switchToLight, footer.switchToDark, `${lang} switchToLight and switchToDark must differ`);
      for (const k of ['heading', 'subtitle', 'darkTitle', 'darkDesc', 'lightTitle', 'lightDesc', 'switchToLightBtn', 'switchToDarkBtn', 'languageTitle', 'languageDesc']) {
        assert.ok(typeof up[k] === 'string' && up[k].trim().length > 0, `${lang}.json missing userProfileTheme.${k}`);
      }
      assert.notEqual(up.darkTitle, up.lightTitle);
      assert.notEqual(up.switchToLightBtn, up.switchToDarkBtn);
    }

    // Verify listKnowledgeChunksAdmin never falls back with || when statsRes.active_cnt === 0 (or empty table NULL)
    const { db, raw } = createProdSchemaD1Harness();
    const emptyRes = await listKnowledgeChunksAdmin(db as any, { includeInactive: true, limit: 50 });
    assert.equal(emptyRes.total, 0, 'empty table must report total=0');
    assert.equal(emptyRes.activeCount, 0, 'empty table SUM(NULL) must report activeCount=0');
    assert.equal(emptyRes.customCount, 0, 'empty table SUM(NULL) must report customCount=0');

    const kbNow = new Date().toISOString();
    raw
      .prepare(
        `INSERT INTO ai_knowledge_chunks (
          id, source_doc, section_code, canonical_path_vi, canonical_path_en,
          title_vi, title_en, content_vi, content_en, keywords_ascii,
          priority, is_active, is_custom, content_hash, updated_by, created_at, updated_at
        ) VALUES (?, 'custom', 'S1', '/ho-tro', '/en/support', ?, ?, ?, ?, 'test', 80, 0, 1, ?, 'test', ?, ?)`
      )
      .run('kb_zero_active_1', 'Inactive 1 (VI)', 'Off 1', 'Noi dung 1', 'Body 1', 'hash_z1', kbNow, kbNow);
    const kbZeroRes = await listKnowledgeChunksAdmin(db as any, { includeInactive: true, limit: 50 });
    assert.equal(kbZeroRes.total, 1, 'total must count 1 row');
    assert.equal(kbZeroRes.activeCount, 0, 'activeCount MUST remain 0 when SUM(is_active=1)=0 (must not fallback to chunks.length)');

    // Also test mocked D1 where a stale chunk list has active=true while statsRes authoritatively returns active_cnt=0
    const mockDbZero = {
      prepare(sql: string) {
        return {
          bind() {
            return this;
          },
          async all() {
            return {
              results: [
                {
                  id: 'kb_stub',
                  source_doc: 'custom',
                  section_code: 'S1',
                  canonical_path_vi: '/ho-tro',
                  canonical_path_en: '/en/support',
                  title_vi: 'A',
                  title_en: 'A',
                  content_vi: 'B',
                  content_en: 'B',
                  keywords_ascii: 'a',
                  priority: 50,
                  is_active: 1,
                  is_custom: 0,
                  content_hash: 'h',
                  updated_by: 'test',
                  created_at: kbNow,
                  updated_at: kbNow,
                },
              ],
            };
          },
          async first() {
            if (sql.includes('active_cnt')) {
              return { total: 2, active_cnt: 0, custom_cnt: 0 };
            }
            return null;
          },
          async run() {
            return { success: true };
          },
        };
      },
    };
    const mockZeroRes = await listKnowledgeChunksAdmin(mockDbZero as any, { includeInactive: true, limit: 50 });
    assert.equal(mockZeroRes.total, 2);
    assert.equal(mockZeroRes.activeCount, 0, 'activeCount MUST trust statsRes.active_cnt=0 via nullish/explicit check, not ||');
    assert.equal(mockZeroRes.customCount, 0);

    // Verify listCommitsInRange reports errors explicitly instead of silently returning []
    const leakedHostPath = `${process.platform === 'win32' ? 'C:\\Users\\alice\\repo' : '/home/alice/repo'}`;
    const errRange = listCommitsInRange(ROOT, 'aaa1111', 'bbb2222', () => ({
      status: 128,
      stdout: '',
      stderr: `fatal: bad revision '${leakedHostPath}'\nmore details here`,
    }));
    assert.equal(errRange.ok, false);
    assert.deepEqual(errRange.commits, []);
    assert.ok(errRange.error && errRange.error.includes('fatal: bad revision'), 'git log failure must surface error message');
    assert.equal(errRange.error.includes('\n'), false, 'git log error must flatten multiline stderr into single line');
    assert.equal(inspectLogHygiene(errRange.error).hostPathCount, 0, 'git log error must sanitize host paths');

    const errLogText = buildTscRatchetLogText({
      timestampUtc: '2026-12-09T12:00:00.000Z',
      mode: 'verify-only',
      headSha: 'abc1234',
      prevBaselineSha: '640b8a0',
      commitsInRange: [],
      gitLogError: errRange.error,
      prevMaxTotal: 1564,
      currentTotal: 1564,
      newMaxTotal: 1564,
      ratchetEval: {
        checkedChangedTsFiles: 0,
        checkedChangedTsFileList: [],
        perFileDiffZeroPassed: true,
        ratchetGatePassed: true,
        canRatchetDown: false,
        perFileRegressions: [],
      },
      prevByFile: {},
      currentByFile: {},
      exitCode: 0,
    });
    assert.ok(errLogText.includes('COMMITS_IN_RANGE=ERROR'));
    assert.ok(errLogText.includes('GIT_LOG_ERROR=fatal: bad revision'));
    assert.equal(inspectLogHygiene(errLogText).ok, true);
  });

  console.log(`\nSummary: ${passed}/${passed + failed} checks passed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Suite #65 crashed:', err);
  process.exit(1);
});
