/**
 * Suite #122 — Wave 5 (P3 Polish, 0 Native Browser Dialogs, CSS @layer, Backend Hardening,
 * Dead Code Cleanup & TypeScript Debt Ratchet < 700):
 *  1. [P3-01] Zero native window.confirm / window.alert / window.prompt calls across src/;
 *             Promise-based appDialog controller + AppDialogHost (AccessibleModalShell Top Layer)
 *             mounted in App.tsx, AdminApp.tsx, and SellerPortalApp.tsx.
 *  2. [P3-02] CSS cascade hygiene: src/index.css wraps mobile img.object-cover (no !important),
 *             table:not(.table-fixed), and header/.site-header inside @layer base.
 *  3. [P3-03] & [P3-04] Preloader & SEO/i18n polish: index.html keeps __PINE_LOCALE_BOOT_PENDING__ = true,
 *             appRoutingHelpers preserves unread badge prefix on document.title, and zero stray
 *             Vietnamese currency suffixes (đ/₫) remain in non-VI locale packs.
 *  4. [P3-05] Admin & Telegram polish: FirstPurchaseModule removes hardcoded prod URL fallback,
 *             LuckyWheelAdminManager uses Rule 9 table-fixed w-full, telegram/admin.ts honors & escapes
 *             custom body.message on send_test.
 *  5. [P3-06] Runtime backend security hardening:
 *             - /api/auth/me rejects javascript:/data:/protocol-relative avatar_url (400 INVALID_AVATAR_URL)
 *               while accepting https:// and relative / paths.
 *             - /api/auth/login checks BANNED status AFTER password verification (no unauth oracle).
 *             - /api/auth/passkey/login/options returns empty allowCredentials (no email/role oracle).
 *             - /api/admin/history accepts X-Admin-Key with constantTimeStringEqual.
 *             - edge_rate_limit_service matches mcp_store_rpc for /api/mcp/stores/*.
 *             - user_ai_api_service escapes HTML in device-limit emails; sync_crawler_actions_service
 *               sets AbortSignal.timeout(8000) on all 3 external fetches; web_push_vapid_service
 *               strips PEM headers/whitespace before decoding VAPID private key.
 *  6. [P3-07] Payment/DB/Dead-code hygiene & TS Ratchet < 700:
 *             - seller_alipay_service livePing rejects HTTP 200 code=40002/isv.invalid-signature
 *               and accepts 40004/ACQ.TRADE_NOT_EXIST.
 *             - seller_momo_service falls back from transId="0" to MMREQ_<requestId>.
 *             - seller_universal_qr_service credits sponsored ROAS (no duplicate Discord call).
 *             - billing_service selects s.product_id; d1_settings_and_sync_service uses constant-safe
 *               ALTER TABLE orders ADD COLUMN updated_at TEXT; d1_service removes obsolete codes.game_name;
 *               sync_repair_and_maintenance_service removes duplicate get_d1_quota_status branch;
 *               dead functions/services/orderService.ts is deleted;
 *               scripts/tsc-baseline.json maxTotalErrors < 700.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  appAlert,
  appConfirm,
  appPrompt,
  resolveActiveAppDialog,
  subscribeAppDialog,
  type AppDialogRequest,
} from '../../src/utils/appDialog';
import * as authMeApi from '../../functions/api/auth/me';
import * as authLoginApi from '../../functions/api/auth/login';
import { handlePasskeyRoutes } from '../../functions/routes/passkey_routes';
import * as adminHistoryApi from '../../functions/api/admin/history';
import { matchEdgeRateLimitPolicy } from '../../functions/services/edge_rate_limit_service';
import { createSignedToken, hashPasswordPBKDF2 } from '../../functions/services/auth_service';
import { testAlipayConnection } from '../../functions/services/seller_alipay_service';
import { encryptGatewaySecret } from '../../functions/services/seller_gateway_shared';
import { signVapidEs256Jwt } from '../../functions/services/web_push_vapid_service';

const ROOT = process.cwd();
const ORIGIN = 'https://universal-mall-shop.pages.dev';
const JWT_SECRET = 'synthetic_wave5_jwt_secret_key_for_unit_test_05!';
const PEPPER_SALT = 'synthetic_wave5_pepper_salt_key_for_unit_test!!';
const ADMIN_KEY = 'synthetic_wave5_admin_master_key_32chars_long!!';
const GATEWAY_MASTER_KEY = 'synthetic_wave5_gateway_master_key_32chars_ok!!';

let passed = 0;

async function step(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✅ ${name}`);
  } catch (err) {
    console.error(`  ❌ ${name}`);
    throw err;
  }
}

function readRepo(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function walkSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkSourceFiles(full, out);
    else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function arrayBufferToPem(buf: ArrayBuffer, label: string): string {
  const b64 = Buffer.from(buf).toString('base64');
  const lines = b64.match(/.{1,64}/g) || [];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----`;
}

async function main() {
  console.log('=== Suite #122: Wave 5 (0 Native Dialogs, CSS @layer, Backend Hardening, Dead Code & TS < 700) ===');

  // 1. [P3-01] Native dialog elimination + appDialog controller runtime
  await step('1. [P3-01] Zero native browser dialogs remain in src/ and appDialog controller queues FIFO safely', async () => {
    const nativeDialogRe =
      /\b(?:(?:window|globalThis|self|top|parent)\.(?:confirm|alert|prompt)|(?<![.\w$])(?:confirm|alert|prompt))\s*\(/g;
    const violations: string[] = [];
    for (const file of walkSourceFiles(path.join(ROOT, 'src'))) {
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return;
        if (nativeDialogRe.test(line)) {
          violations.push(`${path.relative(ROOT, file)}:${idx + 1}: ${trimmed}`);
        }
        nativeDialogRe.lastIndex = 0;
      });
    }
    assert.deepEqual(violations, [], `Found native browser dialogs in src/: ${violations.join('\n')}`);

    // Host mounts & Top Layer AccessibleModalShell
    const hostSrc = readRepo('src/components/ui/AppDialogHost.tsx');
    assert.ok(hostSrc.includes('AccessibleModalShell'), 'AppDialogHost uses AccessibleModalShell');
    assert.ok(hostSrc.includes('bg-white dark:bg-slate-900'), 'AppDialogHost defines explicit Light/Dark classes');
    assert.ok(readRepo('src/App.tsx').includes('<AppDialogHost />'), 'App.tsx mounts AppDialogHost');
    assert.ok(readRepo('src/admin/AdminApp.tsx').includes('<AppDialogHost />'), 'AdminApp.tsx mounts AppDialogHost');
    assert.ok(
      readRepo('src/components/seller/SellerPortalApp.tsx').includes('<AppDialogHost />'),
      'SellerPortalApp.tsx mounts AppDialogHost'
    );

    // Runtime fail-closed when no host is mounted
    assert.equal(await appConfirm('No host confirm'), false, 'appConfirm fails closed without host');
    assert.equal(await appPrompt('No host prompt', 'abc'), null, 'appPrompt fails closed without host');
    assert.equal(await appAlert('No host alert'), undefined, 'appAlert resolves cleanly without host');

    // Runtime FIFO queue + single-owner host stack
    const seenPrimary: Array<AppDialogRequest | null> = [];
    const seenSecondary: Array<AppDialogRequest | null> = [];
    const unsub1 = subscribeAppDialog((r) => seenPrimary.push(r));
    const unsub2 = subscribeAppDialog((r) => seenSecondary.push(r));
    try {
      const p1 = appConfirm('First confirm');
      const p2 = appPrompt('Second prompt', 'default-val');
      const active1 = seenSecondary[seenSecondary.length - 1];
      assert.ok(active1 && active1.kind === 'confirm' && active1.message === 'First confirm');
      assert.equal(seenPrimary[seenPrimary.length - 1], null, 'Only topmost host receives active dialog');

      resolveActiveAppDialog(active1.id, true);
      assert.equal(await p1, true);

      const active2 = seenSecondary[seenSecondary.length - 1];
      assert.ok(active2 && active2.kind === 'prompt' && active2.defaultValue === 'default-val');
      resolveActiveAppDialog(active2.id, 'entered-value');
      assert.equal(await p2, 'entered-value');
    } finally {
      unsub2();
      unsub1();
    }
  });

  // 2. [P3-02] CSS cascade hygiene
  await step('2. [P3-02] src/index.css wraps mobile media/table & global header rules inside @layer base', () => {
    const css = readRepo('src/index.css');
    assert.ok(!/img\.object-cover\s*\{[^}]*!important/s.test(css), 'No !important override on img.object-cover');
    assert.ok(
      /@layer base\s*\{[\s\S]*?table:not\(\.table-fixed\)\s*\{[\s\S]*?min-width:\s*580px/.test(css),
      'Mobile table rule lives inside @layer base'
    );
    assert.ok(
      /@layer base\s*\{[\s\S]*?header,\s+\.site-header\s*\{/.test(css),
      'Global header/.site-header rule lives inside @layer base'
    );
  });

  // 3. [P3-03] & [P3-04] Preloader, unread title badge preservation, and non-VI currency purity
  await step('3. [P3-03][P3-04] Boot preloader enabled on /, title preserves unread badge, 0 stray đ/₫ in non-VI packs', () => {
    const indexHtml = readRepo('index.html');
    assert.ok(
      indexHtml.includes('window.__PINE_LOCALE_BOOT_PENDING__ = true;'),
      'index.html waits for locale chunk on default / (EN) too'
    );

    const routingHelpers = readRepo('src/utils/appRoutingHelpers.ts');
    assert.ok(
      routingHelpers.includes('preservedUnreadPrefix'),
      'appRoutingHelpers preserves unread badge prefix on document.title'
    );

    for (const pack of [
      'src/locales/packs/storefront-zh.json',
      'src/locales/packs/storefront-th.json',
      'src/locales/packs/storefront-lo.json',
      'src/locales/packs/storefront-ru.json',
      'src/locales/packs/admin-ops-zh.json',
      'src/locales/packs/admin-ops-th.json',
      'src/locales/packs/admin-ops-lo.json',
      'src/locales/packs/admin-ops-ru.json',
      'src/locales/packs/admin-core-ru.json',
    ]) {
      const text = readRepo(pack);
      assert.ok(
        !/(\{amount\}|\{fee\}|[0-9])\s*[đĐ₫]/.test(text),
        `Stray Vietnamese currency symbol found in ${pack}`
      );
    }
  });

  // 4. [P3-05] Admin & Telegram polish
  await step('4. [P3-05] FirstPurchaseModule relative API only, LuckyWheel Rule 9 table-fixed, Telegram custom send_test', () => {
    const fpSrc = readRepo('src/admin/modules/FirstPurchaseModule.tsx');
    assert.ok(
      !fpSrc.includes('https://universal-mall-shop.pages.dev/api/admin/first-purchase'),
      'FirstPurchaseModule no longer hardcodes production fallback URL'
    );
    const lwSrc = readRepo('src/admin/components/LuckyWheelAdminManager.tsx');
    assert.ok(lwSrc.includes('table-fixed w-full'), 'LuckyWheelAdminManager uses Rule 9 table-fixed w-full');
    assert.ok(!lwSrc.includes('min-w-[750px]'), 'LuckyWheelAdminManager removed min-w-[750px] horizontal overflow');

    const tgSrc = readRepo('functions/api/telegram/admin.ts');
    assert.ok(
      tgSrc.includes('body?.message') && tgSrc.includes('escHtml('),
      'telegram/admin.ts honors and escapes custom body.message on send_test'
    );
  });

  // 5. [P3-06] Runtime backend security hardening (/api/auth/me, /login, passkey, admin/history, edge_rate_limit, vapid, crawler, ai email)
  await step('5. [P3-06] Auth avatar_url, BANNED oracle, passkey enumeration, admin/history X-Admin-Key, MCP rate-limit & VAPID PEM', async () => {
    const harness = createProdSchemaD1Harness();
    try {
      const db = harness.db as unknown as D1Database;
      const nowIso = new Date().toISOString();
      const pwHash = await hashPasswordPBKDF2('CorrectPass123!', 'w5_test_salt_16b', PEPPER_SALT);

      await db
        .prepare(
          `INSERT INTO members (id, username, full_name, email, password_hash, role, status, balance, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind('mem_w5_active', 'w5active', 'Wave 5 Active User', 'w5active@example.com', pwHash, 'USER', 'ACTIVE', 0, nowIso, nowIso)
        .run();
      await db
        .prepare(
          `INSERT INTO members (id, username, full_name, email, password_hash, role, status, balance, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind('mem_w5_banned', 'w5banned', 'Wave 5 Banned User', 'w5banned@example.com', pwHash, 'USER', 'BANNED', 0, nowIso, nowIso)
        .run();

      const env = {
        DB: db,
        JWT_SECRET,
        PEPPER_SALT,
        PASSWORD_PEPPER: PEPPER_SALT,
        ADMIN_API_KEY: ADMIN_KEY,
        ADMIN_SYNC_KEY: ADMIN_KEY,
        ADMIN_SYNC_SECRET: ADMIN_KEY,
        ADMIN_TURNSTILE_ENABLED: 'false',
        GUEST_TURNSTILE_ENABLED: 'false',
      } as any;

      // 5a. /api/auth/me rejects malicious avatar_url schemes and accepts safe URLs
      const token = await createSignedToken('mem_w5_active', JWT_SECRET);
      await db
        .prepare('UPDATE members SET session_token = ? WHERE id = ?')
        .bind(token, 'mem_w5_active')
        .run();
      for (const badAvatar of ['javascript:alert(1)', 'data:text/html,<svg/onload=alert(1)>', '//evil.example/a.png', 'vbscript:msgbox(1)']) {
        const res = await authMeApi.onRequestPut({
          request: new Request(`${ORIGIN}/api/auth/me`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ avatar_url: badAvatar }),
          }),
          env,
        } as any);
        const body: any = await res.json();
        assert.equal(res.status, 400, `Expected 400 for avatar_url=${badAvatar}, got ${res.status}`);
        assert.equal(body.code, 'INVALID_AVATAR_URL');
      }
      for (const safeAvatar of ['https://cdn.example.com/u/avatar.webp', '/assets/avatar.png', '']) {
        const res = await authMeApi.onRequestPut({
          request: new Request(`${ORIGIN}/api/auth/me`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ avatar_url: safeAvatar }),
          }),
          env,
        } as any);
        assert.equal(res.status, 200, `Expected 200 for safe avatar_url=${safeAvatar}, got ${res.status}`);
      }

      // 5b. /api/auth/login does NOT leak BANNED status on wrong password, DOES return 403 on valid password
      const wrongPassBanned = await authLoginApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: 'w5banned@example.com', password: 'WrongPassword999' }),
        }),
        env,
      } as any);
      assert.equal(wrongPassBanned.status, 401, 'Wrong password on BANNED account must return generic 401 (no BANNED oracle)');

      const rightPassBanned = await authLoginApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: 'w5banned@example.com', password: 'CorrectPass123!' }),
        }),
        env,
      } as any);
      assert.equal(rightPassBanned.status, 403, 'Correct password on BANNED account returns 403');

      // 5c. Passkey /login/options returns empty allowCredentials (no email/admin enumeration oracle)
      const passkeyRes = await handlePasskeyRoutes({
        request: new Request(`${ORIGIN}/api/auth/passkey/login/options`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: 'w5active@example.com' }),
        }),
        url: new URL(`${ORIGIN}/api/auth/passkey/login/options`),
        pathname: '/api/auth/passkey/login/options',
        method: 'POST',
        env,
        ctx: { waitUntil: () => {} } as any,
      });
      assert.ok(passkeyRes && passkeyRes.status === 200);
      const passkeyData: any = await passkeyRes.json();
      assert.deepEqual(passkeyData.options?.allowCredentials, [], 'Passkey login/options must not disclose allowCredentials');

      // 5d. /api/admin/history accepts X-Admin-Key via constantTimeStringEqual
      const histRes = await adminHistoryApi.onRequestGet({
        request: new Request(`${ORIGIN}/api/admin/history`, {
          method: 'GET',
          headers: { 'X-Admin-Key': ADMIN_KEY },
        }),
        env,
      } as any);
      assert.equal(histRes.status, 200, 'admin/history accepts valid X-Admin-Key');
      const histBadRes = await adminHistoryApi.onRequestGet({
        request: new Request(`${ORIGIN}/api/admin/history`, {
          method: 'GET',
          headers: { 'X-Admin-Key': 'wrong_key' },
        }),
        env,
      } as any);
      assert.equal(histBadRes.status, 401, 'admin/history rejects invalid X-Admin-Key');
      assert.ok(
        readRepo('functions/api/admin/history.ts').includes('constantTimeStringEqual'),
        'admin/history uses constantTimeStringEqual'
      );

      // 5e. Edge rate-limit matches /api/mcp/stores/*
      const mcpStorePolicy = matchEdgeRateLimitPolicy(
        '/api/mcp/stores/demo-shop',
        'POST',
        new Request(`${ORIGIN}/api/mcp/stores/demo-shop`, { method: 'POST' })
      );
      assert.ok(mcpStorePolicy && mcpStorePolicy.bucketName === 'mcp_store_rpc', 'Edge rate-limiter covers /api/mcp/stores/*');

      // 5f. VAPID private key PEM stripping works at runtime
      const ecKeyPair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      const pkcs8Buf = await crypto.subtle.exportKey('pkcs8', ecKeyPair.privateKey);
      const rawPubBuf = await crypto.subtle.exportKey('raw', ecKeyPair.publicKey);
      const pemPriv = arrayBufferToPem(pkcs8Buf, 'PRIVATE KEY');
      const pubB64Url = Buffer.from(rawPubBuf).toString('base64url');
      const vapidJwt = await signVapidEs256Jwt({
        audienceOrigin: 'https://fcm.googleapis.com',
        subject: 'mailto:ops@universal-mall.test',
        vapidPublicKeyB64: pubB64Url,
        vapidPrivateKeyRaw: pemPriv,
      });
      assert.equal(vapidJwt.split('.').length, 3, 'VAPID signer cleanly strips PEM headers/newlines and signs ES256 JWT');

      // 5g. Static checks for HTML escaping in device-limit emails & AbortSignal.timeout in crawler
      const aiApiSrc = readRepo('functions/services/user_ai_api_service.ts');
      assert.ok(aiApiSrc.includes('escHtml('), 'user_ai_api_service escapes HTML in device-limit emails');
      const crawlerSrc = readRepo('functions/services/sync_crawler_actions_service.ts');
      const timeoutMatches = crawlerSrc.match(/AbortSignal\.timeout\(8000\)/g) || [];
      assert.ok(timeoutMatches.length >= 3, `Expected >= 3 AbortSignal.timeout(8000) in sync_crawler_actions_service, got ${timeoutMatches.length}`);
    } finally {
      harness.raw.close();
    }
  });

  // 6. [P3-07] Alipay livePing validation, MoMo transId="0", Universal QR ROAS, D1/SQL/Dead-code & TS < 700
  await step('6. [P3-07] Alipay livePing checks code/sub_code, MoMo transId="0", dead orderService deleted, TS < 700', async () => {
    // 6a. Real RSA2 keypair test for ALIPAY_CN livePing
    const rsaPair = await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify']
    );
    const privPem = arrayBufferToPem(await crypto.subtle.exportKey('pkcs8', rsaPair.privateKey), 'PRIVATE KEY');
    const pubPem = arrayBufferToPem(await crypto.subtle.exportKey('spki', rsaPair.publicKey), 'PUBLIC KEY');
    const cfg = {
      seller_id: 'seller_w5_test',
      provider_mode: 'ALIPAY_CN',
      environment: 'sandbox',
      app_id: '2021000000000001',
      private_key_encrypted: await encryptGatewaySecret(privPem, GATEWAY_MASTER_KEY),
      public_key_encrypted: await encryptGatewaySecret(pubPem, GATEWAY_MASTER_KEY),
    } as any;

    // HTTP 200 with code=40002 / isv.invalid-signature MUST FAIL
    await assert.rejects(
      () =>
        testAlipayConnection({
          cfg,
          secretKeyMaster: GATEWAY_MASTER_KEY,
          livePing: true,
          fetchImpl: (async () =>
            new Response(
              JSON.stringify({
                alipay_trade_query_response: {
                  code: '40002',
                  msg: 'Invalid Arguments',
                  sub_code: 'isv.invalid-signature',
                  sub_msg: 'Signature verification failed',
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            )) as typeof fetch,
        }),
      /ALIPAY_PING_FAILED|isv\.invalid-signature|Signature verification failed/,
      'ALIPAY_CN livePing must reject 40002/isv.invalid-signature even on HTTP 200'
    );

    // HTTP 200 with code=40004 / ACQ.TRADE_NOT_EXIST MUST PASS (proves signature & app_id accepted by Alipay)
    const okRes = await testAlipayConnection({
      cfg,
      secretKeyMaster: GATEWAY_MASTER_KEY,
      livePing: true,
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            alipay_trade_query_response: {
              code: '40004',
              msg: 'Business Failed',
              sub_code: 'ACQ.TRADE_NOT_EXIST',
              sub_msg: 'Trade does not exist',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as typeof fetch,
    });
    assert.equal(okRes.success, true, 'ALIPAY_CN livePing accepts 40004/ACQ.TRADE_NOT_EXIST');

    // 6b. MoMo transId="0" collision guard
    const momoSrc = readRepo('functions/services/seller_momo_service.ts');
    assert.ok(
      momoSrc.includes("rawTransId !== '0'"),
      'seller_momo_service treats transId === "0" as absent to avoid UNIQUE collisions'
    );

    // 6c. Universal QR ROAS attribution (and no duplicate Discord call)
    const uqrSrc = readRepo('functions/services/seller_universal_qr_service.ts');
    assert.ok(uqrSrc.includes('creditOrderSponsoredAttribution'), 'Universal QR credits sponsored ROAS');
    assert.ok(
      !uqrSrc.includes('await notifySellerDiscordBotOrderSettled'),
      'Universal QR removed duplicate malformed Discord notification block'
    );

    // 6d. Billing, D1 schema & duplicate maintenance branch cleanup
    const billingSrc = readRepo('functions/services/billing_service.ts');
    assert.ok(billingSrc.includes('s.product_id'), 'billing_service selects s.product_id in SePay cycle settle');
    const settingsSrc = readRepo('functions/services/d1_settings_and_sync_service.ts');
    assert.ok(
      !settingsSrc.includes("ADD COLUMN updated_at TEXT DEFAULT (datetime('now'))"),
      'd1_settings_and_sync_service removed non-constant ALTER TABLE DEFAULT'
    );
    const d1Src = readRepo('functions/services/d1_service.ts');
    assert.ok(!d1Src.includes('UPDATE codes SET game_name ='), 'd1_service removed obsolete UPDATE codes SET game_name SQL');
    const repairSrc = readRepo('functions/services/sync_repair_and_maintenance_service.ts');
    const quotaBranches = repairSrc.match(/body\.action\s*===\s*'get_d1_quota_status'/g) || [];
    assert.equal(quotaBranches.length, 1, `Expected exactly 1 get_d1_quota_status branch, found ${quotaBranches.length}`);

    // 6e. Dead orderService.ts deleted
    assert.equal(
      fs.existsSync(path.join(ROOT, 'functions/services/orderService.ts')),
      false,
      'Dead functions/services/orderService.ts must be deleted'
    );

    // 6f. TypeScript baseline strictly < 700
    const tscBaseline = JSON.parse(readRepo('scripts/tsc-baseline.json'));
    assert.ok(
      typeof tscBaseline.maxTotalErrors === 'number' && tscBaseline.maxTotalErrors < 700,
      `Expected tsc-baseline maxTotalErrors < 700, got ${tscBaseline.maxTotalErrors}`
    );
  });

  console.log(`\n🎉 Suite #122 PASS (${passed}/${passed} checks)`);
}

main().catch((err) => {
  console.error('\n❌ Suite #122 FAILED:', err);
  process.exit(1);
});
