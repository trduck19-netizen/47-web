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

  console.log(`=== Suite 5 PASSED (${passed}/${passed}) ===`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
