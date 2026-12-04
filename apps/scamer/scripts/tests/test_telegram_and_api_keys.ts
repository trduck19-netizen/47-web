import { createScamerApiKey, verifyScamerApiKey } from '../../functions/services/api_key_service';
import { handleTelegramWebhookUpdate, verifyTelegramWebhookSecret } from '../../functions/services/telegram_bot_service';
import { upsertNormalizedReport } from '../../functions/services/report_service';
import { upsertTrustedAdmin } from '../../functions/services/gdv_service';
import { handleApiRequest } from '../../functions/_worker';
import { assert, createTestEnv } from './_sqlite_d1_harness';

async function main() {
  let passed = 0;
  const check = (cond: unknown, label: string) => {
    assert(cond, label);
    passed++;
    console.log(`  PASS [${passed}] ${label}`);
  };

  console.log('=== Suite 5: Telegram Bot Check Webhook & Scoped SHA-256 API Keys (Rule 8 & Rule 10) ===');
  const { env } = createTestEnv();

  // Seed 1 scam report & 1 GDV
  await upsertNormalizedReport(env, {
    sourceKey: 'ADMIN_VN',
    sourceExternalId: 'tg_scam_1',
    title: 'Scammer tested by Telegram Bot',
    amountVnd: 4500000,
    description: 'Fake seller',
    status: 'APPROVED',
    identifiers: [{ idType: 'PHONE', value: '0900444555' }],
  });
  await upsertTrustedAdmin(
    env,
    {
      gdvCode: 'GDV-777',
      displayName: 'Admin Bao Hiem Bot Test',
      tier: 'GOLD',
      insuranceFundVnd: 50000000,
      status: 'ACTIVE',
      identifiers: [{ idType: 'PHONE', value: '0900777999' }],
    },
    { actorName: 'super_admin' }
  );

  // 1. Webhook secret check
  const badWebhookReq = new Request('https://scamer.pages.dev/api/telegram/webhook', {
    method: 'POST',
    headers: { 'x-telegram-bot-api-secret-token': 'wrong_secret' },
  });
  check(!verifyTelegramWebhookSecret(badWebhookReq, env), 'Rejects invalid Telegram webhook secret');

  const okWebhookReq = new Request('https://scamer.pages.dev/api/telegram/webhook', {
    method: 'POST',
    headers: { 'x-telegram-bot-api-secret-token': env.TELEGRAM_WEBHOOK_SECRET! },
  });
  check(verifyTelegramWebhookSecret(okWebhookReq, env), 'Accepts matching Telegram webhook secret');

  // 2. Bot /check scam & /check GDV responses
  const botScam = await handleTelegramWebhookUpdate(
    env,
    { message: { chat: { id: 12345 }, text: '/check 0900444555' } },
    { sendReply: false }
  );
  check(botScam.handled && Boolean(botScam.replyText?.includes('4.500.000')), 'Telegram /check warns about scam phone with loss amount');

  const botGdv = await handleTelegramWebhookUpdate(
    env,
    { message: { chat: { id: 12345 }, text: '/check 0900777999' } },
    { sendReply: false }
  );
  check(botGdv.handled && Boolean(botGdv.replyText?.includes('GDV-777')), 'Telegram /check confirms verified GDV-777 Insurance Fund');

  // 3. API Keys: SHA-256 only, zero raw_key in DB, scope isolation
  const readKey = await createScamerApiKey(env.DB, {
    name: 'Lookup Partner',
    scopes: ['LOOKUP_READ'],
    actorName: 'super_admin',
  });
  const storedRow = await env.DB.prepare('SELECT key_prefix, key_hash FROM scamer_api_keys WHERE id = ?')
    .bind(readKey.id)
    .first<any>();
  check(storedRow.key_hash !== readKey.rawKey && storedRow.key_prefix.includes('••••'), 'API key stored as SHA-256 hash only with masked prefix');

  const verified = await verifyScamerApiKey(env.DB, readKey.rawKey);
  check(verified.valid && verified.scopes?.includes('LOOKUP_READ'), 'Valid API key verifies cleanly');

  // Lookup endpoint allowed (200), Ingest endpoint forbidden (403)
  const v1LookupRes = await handleApiRequest(
    new Request('https://scamer.pages.dev/api/v1/lookup?q=0900444555', {
      headers: { Authorization: `Bearer ${readKey.rawKey}` },
    }),
    env
  );
  check(v1LookupRes.status === 200, 'LOOKUP_READ API key can call GET /api/v1/lookup (200)');

  const v1IngestForbidden = await handleApiRequest(
    new Request('https://scamer.pages.dev/api/v1/ingest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${readKey.rawKey}` },
      body: JSON.stringify({ rows: [] }),
    }),
    env
  );
  check(v1IngestForbidden.status === 403, 'LOOKUP_READ API key is blocked (403) from POST /api/v1/ingest');

  // 4. OpenAPI 3.1 Spec & AI Agent System Prompt public discovery (CORS-open, zero auth required)
  const openApiRes = await handleApiRequest(
    new Request('https://scamer.pages.dev/api/v1/openapi.json'),
    env
  );
  const openApiJson: any = await openApiRes.json();
  check(
    openApiRes.status === 200 &&
      openApiJson.openapi === '3.1.0' &&
      openApiRes.headers.get('Access-Control-Allow-Origin') === '*' &&
      Array.isArray(openApiJson['x-scamer-scopes']) &&
      openApiJson['x-scamer-scopes'].length === 8,
    'GET /api/v1/openapi.json serves OpenAPI 3.1.0 with all 8 scopes & CORS without auth'
  );

  const aiPromptRes = await handleApiRequest(
    new Request('https://scamer.pages.dev/api/v1/ai-prompt.txt?lang=vi'),
    env
  );
  const aiPromptText = await aiPromptRes.text();
  check(
    aiPromptRes.status === 200 &&
      aiPromptText.includes('/api/v1/openapi.json') &&
      aiPromptText.includes('CHANGE_ME_SCM_API_KEY'),
    'GET /api/v1/ai-prompt.txt serves external AI operations guide with safe Rule 10 placeholder'
  );

  // 5. PATCH /api/admin/api-keys/:id updates scopes & rate limit dynamically (Rule 8)
  const patchKeyRes = await handleApiRequest(
    new Request(`https://scamer.pages.dev/api/admin/api-keys/${readKey.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-key': env.ADMIN_API_KEY!,
      },
      body: JSON.stringify({
        name: 'External AI Sync Agent',
        scopes: ['LOOKUP_READ', 'ADMIN_SYNC'],
        rate_limit_per_min: 300,
      }),
    }),
    env
  );
  const patchKeyJson: any = await patchKeyRes.json();
  check(
    patchKeyRes.status === 200 &&
      patchKeyJson.name === 'External AI Sync Agent' &&
      patchKeyJson.rate_limit_per_min === 300 &&
      patchKeyJson.scopes.includes('ADMIN_SYNC'),
    'PATCH /api/admin/api-keys/:id updates key name, scopes, and rate limit cleanly'
  );

  // Upgraded key can now read /api/admin/dashboard (ADMIN_SYNC) but still cannot list /api/admin/api-keys (ADMIN_FULL)
  const dashAllowed = await handleApiRequest(
    new Request('https://scamer.pages.dev/api/admin/dashboard', {
      headers: { Authorization: `Bearer ${readKey.rawKey}` },
    }),
    env
  );
  check(dashAllowed.status === 200, 'Upgraded ADMIN_SYNC API key can read GET /api/admin/dashboard (200)');

  const keysStillForbidden = await handleApiRequest(
    new Request('https://scamer.pages.dev/api/admin/api-keys', {
      headers: { Authorization: `Bearer ${readKey.rawKey}` },
    }),
    env
  );
  check(keysStillForbidden.status === 403, 'ADMIN_SYNC API key remains blocked (403) from ADMIN_FULL /api/admin/api-keys');

  // 6. GET /api/bootstrap includes recent_identifiers masked by default with latest_report_slug
  const bootRes = await handleApiRequest(
    new Request('https://scamer.pages.dev/api/bootstrap'),
    env
  );
  const bootJson: any = await bootRes.json();
  check(
    bootRes.status === 200 &&
      bootJson.pii_mode === 'MASKED_LIST_EXACT_MATCH' &&
      Array.isArray(bootJson.recent_identifiers) &&
      bootJson.recent_identifiers.length >= 1 &&
      String(bootJson.recent_identifiers[0].value).includes('*') &&
      Boolean(bootJson.recent_identifiers[0].latest_report_slug),
    'GET /api/bootstrap returns masked recent_identifiers with latest_report_slug for homepage'
  );

  console.log(`=== Suite 5 PASSED (${passed}/${passed}) ===`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
