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
 * - §13: First-class lazy Admin AI Center (`#/ai-control-center`), clean short-query sidebar search (no "Tài Trợ" noise for "AI"), and `#/automation-center` quick-access card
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
import {
  ensureInitialLocaleReady,
  isLocaleChunkLoaded,
} from '../../src/context/LanguageContext';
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

    assert.equal(vi.mall.products.physicalTab, '🚚 Hàng Vật Lý (Giao Hàng)');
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
    assert.equal(lo.sellerProductEditor.fulfillBtn, 'ຈັດສົ່ງ / ດຳເນີນການ');
    assert.equal(loRaw.includes('ລ່າສັດ'), false, 'lo.json must not contain ລ່າສັດ (hunt animals)');
    assert.equal(thRaw.includes('(เรือ)'), false, 'th.json must not contain (เรือ)');
    assert.equal(th.mall.categories.sectionSubtitle, '(5 หมวดหมู่หลัก)');

    // §2 zh 瞬间0 fixed across all 3 keys with 秒 unit
    assert.equal(zhRaw.includes('"瞬间0"'), false, 'zh.json must not contain truncated "瞬间0"');
    assert.equal(zh.mall.services.instantDelivery, '极速0秒');
    assert.equal(zh.mall.products.badgeInstant, '极速0秒');
    assert.equal(zh.shopeePhysical.instant0s, '极速0秒');

    // th/ru unit & concise label checks
    assert.equal(th.mall.hero.side2Badge, 'VietQR 0 วิ');
    assert.equal(th.mall.services.support247, 'ช่วยเหลือ 24/7');
    assert.ok(th.mall.services.support247.length <= 18);
    assert.equal(ru.store.instantDelivery, 'Мгновенная выдача 0с');
  });

  // 2. §3: Pre-paint anti-VI-flash bootstrap & preloader gate
  await step('§3: Pre-paint locale readiness in LanguageContext, main.tsx bootstrap & App.tsx preloader gate', async () => {
    const mainSrc = readRepo('src/main.tsx');
    const appSrc = readRepo('src/App.tsx');
    const ctxSrc = readRepo('src/context/LanguageContext.tsx');

    assert.ok(mainSrc.includes('ensureInitialLocaleReady'), 'main.tsx must await ensureInitialLocaleReady before mount');
    assert.ok(mainSrc.includes('await ensureInitialLocaleReady('), 'main.tsx must await ensureInitialLocaleReady');
    assert.ok(appSrc.includes('isLocaleReady'), 'App.tsx must read isLocaleReady');
    assert.ok(appSrc.includes('if (!isLocaleReady) return;'), 'App.tsx must gate preloader dismissal on isLocaleReady');
    assert.ok(ctxSrc.includes('langSwitchSeqRef'), 'LanguageContext must guard rapid runtime language switches');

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

    // 31st request with a brand-new User-Agent MUST be blocked by shared `noip:pool`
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
    assert.equal(poolRow?.attempts, 31);
  });

  // 4. §5: Log sanitizer & hygiene enforcement in check-docs-logs-utf8.mjs
  await step('§5: Log sanitizer strips ANSI & host user paths and check-docs-logs-utf8 flags hygiene violations', () => {
    const dirtySample =
      '\x1b[36mvite v5.4.21\x1b[39m built in C:\\Users\\farm2\\AppData\\Local\\Temp\\wcg-clean-verify-abc\\repo\n' +
      'Manifest: ../../Users/farm2/.gemini/antigravity/brain/xyz/scratch/manifest_802e12b.json\n' +
      `Repo: ${ROOT}\\docs\\build_success.log\n`;
    assert.equal(stripAnsi('\x1b[32mOK\x1b[39m'), 'OK');
    const clean = sanitizeLogText(dirtySample, { repoRoot: ROOT });
    const hygiene = inspectLogHygiene(clean);
    assert.equal(hygiene.ok, true, `Expected clean log, got ${JSON.stringify(hygiene)}`);
    assert.equal(hygiene.ansiCount, 0);
    assert.equal(hygiene.hostPathCount, 0);
    assert.equal(clean.toLowerCase().includes('farm2'), false);
    assert.ok(clean.includes('<REPO_ROOT>'));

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
    assert.equal(isPrivateOrReservedIp('64:ff9b::1'), true);
    assert.equal(isPrivateOrReservedIp('93.184.216.34'), false);
    assert.equal(isPrivateOrReservedIp('2606:4700:4700::1111'), false);
    assert.equal(validateSafeLangfuseBaseUrl('https://[::ffff:7f00:1]'), null);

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
        name: 'Liên hệ 0987654321 giao dịch riêng',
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

  // 8. §9: Migration 0082 & 0083 CREATE INDEX strictly inside table guard
  await step('§9: Migration verifier places idx_ai_logs_trace_id (0082) & idx_ai_logs_routing_tier (0083) inside ai_automation_logs guard', () => {
    const migSrc = readRepo('scripts/verify-and-apply-d1-migrations.mjs');

    const block0082Start = migSrc.indexOf('// Migration 0082:');
    const block0083Start = migSrc.indexOf('// Migration 0083:');
    const applyStart = migSrc.indexOf('// 2. Apply all missing DDL');
    assert.ok(block0082Start > 0 && block0083Start > block0082Start && applyStart > block0083Start);

    const s0082 = migSrc.slice(block0082Start, block0083Start);
    const guard0082Open = s0082.indexOf("if (tableSet.has('ai_automation_logs'))");
    const idx0082Pos = s0082.indexOf('idx_ai_logs_trace_id');
    const insert0082Pos = s0082.indexOf("'0082_ai_observability_and_guardrails_v1'");
    assert.ok(guard0082Open > 0 && idx0082Pos > guard0082Open && idx0082Pos < insert0082Pos);
    // Verify the closing brace of the guard comes AFTER idx_ai_logs_trace_id
    const betweenGuardAndIdx0082 = s0082.slice(guard0082Open, idx0082Pos);
    const openBraces82 = (betweenGuardAndIdx0082.match(/\{/g) || []).length;
    const closeBraces82 = (betweenGuardAndIdx0082.match(/\}/g) || []).length;
    assert.ok(openBraces82 > closeBraces82, 'idx_ai_logs_trace_id must sit INSIDE if (tableSet.has(ai_automation_logs))');

    const s0083 = migSrc.slice(block0083Start, applyStart);
    const guard0083Open = s0083.indexOf("if (tableSet.has('ai_automation_logs'))");
    const idx0083Pos = s0083.indexOf('idx_ai_logs_routing_tier');
    const insert0083Pos = s0083.indexOf("'0083_ai_rag_tools_cache_routing_v2'");
    assert.ok(guard0083Open > 0 && idx0083Pos > guard0083Open && idx0083Pos < insert0083Pos);
    const betweenGuardAndIdx0083 = s0083.slice(guard0083Open, idx0083Pos);
    const openBraces83 = (betweenGuardAndIdx0083.match(/\{/g) || []).length;
    const closeBraces83 = (betweenGuardAndIdx0083.match(/\}/g) || []).length;
    assert.ok(openBraces83 > closeBraces83, 'idx_ai_logs_routing_tier must sit INSIDE if (tableSet.has(ai_automation_logs))');
  });

  // 9. §13: Admin AI Control Center discoverability, lazy load & short-query search precision
  await step('§13: Admin AI Control Center mounted lazily (#/ai-control-center), sidebar search filters "AI" cleanly & AutomationCenter links directly', () => {
    assert.equal(
      matchesAdminSidebarQuery('AI', {
        id: 'ai-control-center',
        label: 'Trung Tâm AI & Kho RAG',
        keywords: ['ai', 'rag', 'gemini', 'router', 'cache'],
      }),
      true
    );
    assert.equal(
      matchesAdminSidebarQuery('AI', {
        id: 'sponsored-slots',
        label: 'Slot Tài Trợ & Đấu Giá',
        keywords: ['sponsored', 'slot', 'ads', 'quang cao', 'dau gia', 'tai tro'],
      }),
      false,
      'Searching "AI" must NOT match Vietnamese "Tài Trợ" substring'
    );
    assert.equal(
      matchesAdminSidebarQuery('RAG', {
        id: 'ai-control-center',
        label: 'Trung Tâm AI & Kho RAG',
        keywords: ['ai', 'rag', 'knowledge'],
      }),
      true
    );
    assert.equal(
      matchesAdminSidebarQuery('Cài đặt', {
        id: 'ai-control-center',
        label: 'Trung Tâm AI & Kho RAG',
        keywords: ['ai', 'rag', 'cai dat', 'settings'],
      }),
      true
    );

    const adminAppSrc = readRepo('src/admin/AdminApp.tsx');
    const sidebarSrc = readRepo('src/admin/components/AdminSidebar.tsx');
    const topbarSrc = readRepo('src/admin/components/AdminTopbar.tsx');
    const autoSrc = readRepo('src/admin/modules/AutomationCenterModule.tsx');
    const i18nGuardSrc = readRepo('scripts/check-hardcoded-i18n.cjs');

    assert.ok(adminAppSrc.includes("import('./modules/AiControlCenterModule')"), 'AiControlCenterModule must be React.lazy loaded');
    assert.ok(adminAppSrc.includes("'ai-control-center'"), 'AdminApp must register ai-control-center tab');
    assert.ok(sidebarSrc.includes("id: 'ai-control-center'"), 'AdminSidebar must include ai-control-center item');
    assert.ok(topbarSrc.includes("'ai-control-center'"), 'AdminTopbar must include ai-control-center title');
    assert.ok(autoSrc.includes('automation-ai-center-card') && autoSrc.includes('onOpenAiCenter'), 'AutomationCenterModule must expose quick-access AI card');
    assert.ok(i18nGuardSrc.includes("'src/admin/modules/AiControlCenterModule.tsx'"), 'AiControlCenterModule must be scanned by check-hardcoded-i18n');
  });

  console.log(`\nSummary: ${passed}/${passed + failed} checks passed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Suite #65 crashed:', err);
  process.exit(1);
});
