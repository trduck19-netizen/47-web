/**
 * Seller Daily / Cycle Billing & Multi-Channel Cut Alert Service
 * - Verifies incoming buyer payments straight into Seller bank accounts via Direct SePay (SUB-QR-...)
 * - Supports both PREPAID_CYCLE and POSTPAID_DAILY per product
 * - NEVER modifies original seller_orders or hides vault records; dispatches alerts + HMAC Webhooks
 *   so the Seller/Shop server cuts service immediately when overdue.
 */
import { ensureSchemaUpgrades } from './d1_service';
import { sendTelegramApiMessage } from './telegram_service';
import { dispatchSupplierFulfillmentWebhook } from './supplier_connector_service';
import { getMarketplaceConfig } from './marketplace_service';
import { applyPairCappedPositiveTrust, applyTrustScoreChange, logTrustHookFailure } from './trust_service';
import {
  type SellerCryptoConfigRow,
  isValidEvmWalletAddress,
  normalizeCryptoProvider,
  normalizeX402Network,
  verifyX402OnChainPaymentRpc,
} from './seller_crypto_service';
import { convertVndToMinorUnits, getFxRates } from './fx_rate_service';
import {
  type DirectSepaySettleResult,
  SellerSepayConfigError,
  SellerSepayConfigRow,
  buildSepayQrUrl,
  decryptSellerSepayToken,
  encryptSellerSepayToken,
  ensureSellerSepaySchema,
  fetchSepayRecentTransactions,
  maskSecretPrefix,
} from './seller_sepay_service';
import { secureRandomFloat } from './secure_random';

export type ProductBillingMode = 'ONE_TIME' | 'PREPAID_CYCLE' | 'POSTPAID_DAILY';

export type BillingEventType =
  | 'payment_verified'
  | 'payment_mismatch'
  | 'cycle_expiring_soon'
  | 'overdue_cut_required'
  | 'sepay_gateway_issue'
  | 'service_resumed';

export interface BillingAlertChannels {
  inApp: boolean;
  chat: boolean;
  telegram: boolean;
  webhook: boolean;
}

export interface BillingAlertEvents {
  payment_verified: boolean;
  payment_mismatch: boolean;
  cycle_expiring_soon: boolean;
  overdue_cut_required: boolean;
  sepay_gateway_issue: boolean;
}

export interface SellerBillingAlertSettingsView {
  seller_id: string;
  channels: BillingAlertChannels;
  events: BillingAlertEvents;
  telegram_chat_id: string;
  has_telegram_bot_token: boolean;
  telegram_bot_token_prefix: string;
  webhook_ids: string[];
  default_grace_minutes: number;
  default_remind_before_minutes: number;
  postpaid_max_unpaid_cycles: number;
  cooldown_minutes: number;
  updated_at?: string;
}

let billingSchemaEnsured = false;
let billingSchemaInflight: Promise<void> | null = null;

export function resetBillingSchemaReadyForTests(): void {
  billingSchemaEnsured = false;
  billingSchemaInflight = null;
}

function isUniqueConstraintError(err: any): boolean {
  return /unique|constraint/i.test(String(err?.message || err || ''));
}

export async function ensureBillingSchemaReady(db: D1Database): Promise<void> {
  if (billingSchemaEnsured) return;
  if (billingSchemaInflight) return billingSchemaInflight;

  billingSchemaInflight = (async () => {
    try {
      const fastCheck = await db
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'seller_billing_subscriptions' LIMIT 1")
        .first<any>()
        .catch(() => null);
      if (fastCheck) {
        const [colCheck, lockCheck, idxCheck] = await Promise.all([
          db.prepare("SELECT 1 FROM pragma_table_info('seller_products') WHERE name = 'billing_mode' LIMIT 1").first<any>().catch(() => null),
          db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'billing_sweep_locks' LIMIT 1").first<any>().catch(() => null),
          db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'uq_sbc_sub_one_pending' LIMIT 1").first<any>().catch(() => null),
        ]);
        if (colCheck && lockCheck && idxCheck) {
          billingSchemaEnsured = true;
          return;
        }
      }
      await ensureSchemaUpgrades(db);
      const afterCheck = await db
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'billing_sweep_locks' LIMIT 1")
        .first<any>()
        .catch(() => null);
      if (afterCheck) {
        billingSchemaEnsured = true;
      }
    } finally {
      billingSchemaInflight = null;
    }
  })();

  return billingSchemaInflight;
}

export async function acquireBillingSweepLock(
  db: D1Database,
  lockKey: string,
  ttlSeconds = 55,
  nowMs?: number
): Promise<{ acquired: boolean; ownerToken: string }> {
  await ensureBillingSchemaReady(db);
  const now = nowMs ?? Date.now();
  const nowIso = new Date(now).toISOString();
  const expiresIso = new Date(now + Math.max(5, ttlSeconds) * 1000).toISOString();
  const ownerToken = generateId('lck');
  const res: any = await db
    .prepare(`
      INSERT INTO billing_sweep_locks (lock_key, owner_token, expires_at, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(lock_key) DO UPDATE SET
        owner_token = excluded.owner_token,
        expires_at = excluded.expires_at,
        updated_at = excluded.updated_at
      WHERE billing_sweep_locks.expires_at <= ?
    `)
    .bind(lockKey, ownerToken, expiresIso, nowIso, nowIso)
    .run()
    .catch(() => null);
  const changes = Number(res?.meta?.changes ?? res?.changes ?? 0);
  return { acquired: changes === 1, ownerToken };
}

export async function releaseBillingSweepLock(
  db: D1Database,
  lockKey: string,
  ownerToken: string
): Promise<void> {
  await db
    .prepare('DELETE FROM billing_sweep_locks WHERE lock_key = ? AND owner_token = ?')
    .bind(lockKey, ownerToken)
    .run()
    .catch(() => {});
}

export function normalizeProductBillingMode(raw?: string | null): ProductBillingMode {
  const upper = String(raw || 'ONE_TIME').trim().toUpperCase();
  if (upper === 'PREPAID_CYCLE') return 'PREPAID_CYCLE';
  if (upper === 'POSTPAID_DAILY') return 'POSTPAID_DAILY';
  return 'ONE_TIME';
}

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `${prefix}_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 10)}`;
}

export function generateCycleMemoCode(): string {
  const bytes = new Uint8Array(5);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 5; i++) bytes[i] = Math.floor(secureRandomFloat() * 256);
  }
  const hex = Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `SUB-QR-${hex}`;
}

export function addHoursIso(baseIso: string, hours: number): string {
  const ms = Date.parse(baseIso);
  const start = Number.isFinite(ms) ? ms : Date.now();
  return new Date(start + Math.max(1, hours) * 3600 * 1000).toISOString();
}

export function addMinutesIso(baseIso: string, minutes: number): string {
  const ms = Date.parse(baseIso);
  const start = Number.isFinite(ms) ? ms : Date.now();
  return new Date(start + Math.max(0, minutes) * 60 * 1000).toISOString();
}

const DEFAULT_CHANNELS: BillingAlertChannels = {
  inApp: true,
  chat: true,
  telegram: false,
  webhook: true,
};

const DEFAULT_EVENTS: BillingAlertEvents = {
  payment_verified: true,
  payment_mismatch: true,
  cycle_expiring_soon: true,
  overdue_cut_required: true,
  sepay_gateway_issue: true,
};

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return { ...fallback, ...parsed };
    }
  } catch {}
  return fallback;
}

export async function getSellerBillingAlertSettings(
  db: D1Database,
  sellerId: string
): Promise<SellerBillingAlertSettingsView> {
  await ensureBillingSchemaReady(db);
  const row = await db
    .prepare('SELECT * FROM seller_billing_alert_settings WHERE seller_id = ? LIMIT 1')
    .bind(sellerId)
    .first<any>();

  let webhookIds: string[] = [];
  if (row?.webhook_ids_json) {
    try {
      const parsed = JSON.parse(row.webhook_ids_json);
      if (Array.isArray(parsed)) webhookIds = parsed.map(String).filter(Boolean);
    } catch {}
  }

  return {
    seller_id: sellerId,
    channels: parseJsonSafe<BillingAlertChannels>(row?.channels_json, DEFAULT_CHANNELS),
    events: parseJsonSafe<BillingAlertEvents>(row?.events_json, DEFAULT_EVENTS),
    telegram_chat_id: String(row?.telegram_chat_id || ''),
    has_telegram_bot_token: Boolean(row?.telegram_bot_token_encrypted),
    telegram_bot_token_prefix: row?.telegram_bot_token_encrypted ? 'tg_bot_••••••••••••' : '',
    webhook_ids: webhookIds,
    default_grace_minutes: Math.max(5, Math.min(4320, Number(row?.default_grace_minutes ?? 60))),
    default_remind_before_minutes: Math.max(5, Math.min(2880, Number(row?.default_remind_before_minutes ?? 120))),
    postpaid_max_unpaid_cycles: Math.max(1, Math.min(30, Number(row?.postpaid_max_unpaid_cycles ?? 1))),
    cooldown_minutes: Math.max(1, Math.min(1440, Number(row?.cooldown_minutes ?? 30))),
    updated_at: row?.updated_at,
  };
}

export async function updateSellerBillingAlertSettings(
  db: D1Database,
  env: { MARKETPLACE_CODE_KEY?: string },
  sellerId: string,
  input: {
    channels?: Partial<BillingAlertChannels>;
    events?: Partial<BillingAlertEvents>;
    telegram_chat_id?: string;
    telegram_bot_token?: string;
    clear_telegram_bot_token?: boolean;
    webhook_ids?: string[];
    default_grace_minutes?: number;
    default_remind_before_minutes?: number;
    postpaid_max_unpaid_cycles?: number;
    cooldown_minutes?: number;
  }
): Promise<SellerBillingAlertSettingsView> {
  await ensureBillingSchemaReady(db);
  const existingRow = await db
    .prepare('SELECT * FROM seller_billing_alert_settings WHERE seller_id = ? LIMIT 1')
    .bind(sellerId)
    .first<any>();

  const cur = await getSellerBillingAlertSettings(db, sellerId);
  const channels: BillingAlertChannels = {
    inApp: input.channels?.inApp ?? cur.channels.inApp,
    chat: input.channels?.chat ?? cur.channels.chat,
    telegram: input.channels?.telegram ?? cur.channels.telegram,
    webhook: input.channels?.webhook ?? cur.channels.webhook,
  };
  const events: BillingAlertEvents = {
    payment_verified: input.events?.payment_verified ?? cur.events.payment_verified,
    payment_mismatch: input.events?.payment_mismatch ?? cur.events.payment_mismatch,
    cycle_expiring_soon: input.events?.cycle_expiring_soon ?? cur.events.cycle_expiring_soon,
    overdue_cut_required: input.events?.overdue_cut_required ?? cur.events.overdue_cut_required,
    sepay_gateway_issue: input.events?.sepay_gateway_issue ?? cur.events.sepay_gateway_issue,
  };

  let botTokenEnc = existingRow?.telegram_bot_token_encrypted || null;
  if (input.clear_telegram_bot_token) {
    botTokenEnc = null;
  } else if (typeof input.telegram_bot_token === 'string' && input.telegram_bot_token.trim()) {
    // Reuses AES-256-GCM Fail-Closed encryption from seller_sepay_service
    botTokenEnc = await encryptSellerSepayToken(input.telegram_bot_token.trim(), env.MARKETPLACE_CODE_KEY);
  }

  const tgChatId = input.telegram_chat_id !== undefined ? String(input.telegram_chat_id).trim() : cur.telegram_chat_id;
  const webhookIds = Array.isArray(input.webhook_ids) ? input.webhook_ids.map(String).filter(Boolean) : cur.webhook_ids;
  const graceMinutes = Math.max(5, Math.min(4320, Math.round(Number(input.default_grace_minutes ?? cur.default_grace_minutes))));
  const remindMinutes = Math.max(5, Math.min(2880, Math.round(Number(input.default_remind_before_minutes ?? cur.default_remind_before_minutes))));
  const postpaidMax = Math.max(1, Math.min(30, Math.round(Number(input.postpaid_max_unpaid_cycles ?? cur.postpaid_max_unpaid_cycles))));
  const cooldown = Math.max(1, Math.min(1440, Math.round(Number(input.cooldown_minutes ?? cur.cooldown_minutes))));
  const nowIso = new Date().toISOString();

  await db
    .prepare(`
      INSERT INTO seller_billing_alert_settings (
        seller_id, channels_json, events_json, telegram_chat_id, telegram_bot_token_encrypted,
        webhook_ids_json, default_grace_minutes, default_remind_before_minutes,
        postpaid_max_unpaid_cycles, cooldown_minutes, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(seller_id) DO UPDATE SET
        channels_json = excluded.channels_json,
        events_json = excluded.events_json,
        telegram_chat_id = excluded.telegram_chat_id,
        telegram_bot_token_encrypted = excluded.telegram_bot_token_encrypted,
        webhook_ids_json = excluded.webhook_ids_json,
        default_grace_minutes = excluded.default_grace_minutes,
        default_remind_before_minutes = excluded.default_remind_before_minutes,
        postpaid_max_unpaid_cycles = excluded.postpaid_max_unpaid_cycles,
        cooldown_minutes = excluded.cooldown_minutes,
        updated_at = excluded.updated_at
    `)
    .bind(
      sellerId,
      JSON.stringify(channels),
      JSON.stringify(events),
      tgChatId || null,
      botTokenEnc,
      JSON.stringify(webhookIds),
      graceMinutes,
      remindMinutes,
      postpaidMax,
      cooldown,
      nowIso
    )
    .run();

  const settings = await getSellerBillingAlertSettings(db, sellerId);
  await ensureDefaultShopWebhooksSubscribedToBilling(db, sellerId, settings.webhook_ids);

  return settings;
}

/**
 * Auto-subscribes Shop webhooks to 'billing.*':
 * - For explicitWebhookIds (when Shop chooses specific webhooks in #/billing): appends 'billing.*' if missing.
 * - When explicitWebhookIds is empty/omitted: upgrades active default webhooks (still on initial ['order.paid'] or empty)
 *   to ['order.paid', 'billing.*'], while respecting webhooks where Shop customized a non-billing event list.
 */
export async function ensureDefaultShopWebhooksSubscribedToBilling(
  db: D1Database,
  sellerId: string,
  explicitWebhookIds?: string[]
): Promise<number> {
  const nowIso = new Date().toISOString();
  const explicitIds = Array.isArray(explicitWebhookIds)
    ? explicitWebhookIds.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  const isExplicit = explicitIds.length > 0;

  const hooksRes = isExplicit
    ? await db
        .prepare(
          `SELECT id, events_json FROM supplier_fulfillment_webhooks WHERE seller_id = ? AND id IN (${explicitIds.map(() => '?').join(', ')})`
        )
        .bind(sellerId, ...explicitIds)
        .all<{ id: string; events_json?: string | null }>()
        .catch(() => ({ results: [] }))
    : await db
        .prepare('SELECT id, events_json FROM supplier_fulfillment_webhooks WHERE seller_id = ? AND is_active = 1')
        .bind(sellerId)
        .all<{ id: string; events_json?: string | null }>()
        .catch(() => ({ results: [] }));

  let updated = 0;
  for (const hk of hooksRes?.results || []) {
    let evs: string[] = [];
    let hasRawCustom = false;
    try {
      const parsed = JSON.parse(String(hk.events_json || '[]'));
      if (Array.isArray(parsed)) {
        evs = parsed.map((e) => String(e || '').trim()).filter(Boolean);
        hasRawCustom = evs.length > 0;
      }
    } catch {}

    if (evs.includes('*') || evs.includes('billing.*')) continue;
    const isDefaultOrderOnly = !hasRawCustom || (evs.length === 1 && evs[0] === 'order.paid');
    if (!isExplicit && !isDefaultOrderOnly) continue;

    const baseEvs = evs.length > 0 ? evs : ['order.paid'];
    const nextEvs = Array.from(new Set([...baseEvs, 'billing.*']));
    await db
      .prepare('UPDATE supplier_fulfillment_webhooks SET events_json = ?, updated_at = ? WHERE id = ? AND seller_id = ?')
      .bind(JSON.stringify(nextEvs), nowIso, hk.id, sellerId)
      .run()
      .catch(() => {});
    updated++;
  }
  return updated;
}

/**
 * Post a concise system alert message into Shop <-> Admin thread if Seller already has one or open one cleanly.
 */
async function postBillingChatNotice(db: D1Database, sellerId: string, bodyText: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const convKey = `SELLER_ADMIN:${sellerId}`;
    let conv = await db
      .prepare('SELECT id, seller_unread_count FROM chat_conversations WHERE participant_key = ? LIMIT 1')
      .bind(convKey)
      .first<{ id: string; seller_unread_count: number }>();
    const nowIso = new Date().toISOString();
    if (!conv) {
      const seller = await db.prepare('SELECT name FROM sellers WHERE id = ? LIMIT 1').bind(sellerId).first<{ name?: string }>();
      const newConvId = generateId('conv');
      await db
        .prepare(`
          INSERT INTO chat_conversations (
            id, channel_type, buyer_member_id, seller_id, participant_key, subject,
            last_message_id, last_message_preview, last_sender_role, last_message_at,
            buyer_unread_count, seller_unread_count, admin_unread_count, status, created_at, updated_at
          ) VALUES (?, 'SELLER_ADMIN', NULL, ?, ?, ?, 0, '', 'ADMIN', ?, 0, 0, 0, 'OPEN', ?, ?)
        `)
        .bind(newConvId, sellerId, convKey, `${seller?.name || 'Shop'} ↔ Admin`, nowIso, nowIso, nowIso)
        .run();
      conv = { id: newConvId, seller_unread_count: 0 };
    }

    const preview = bodyText.slice(0, 118);
    const ins: any = await db
      .prepare(`
        INSERT INTO chat_messages (
          conversation_id, sender_member_id, sender_role, sender_display_name,
          message_type, body, metadata_json, is_read_by_recipient, created_at
        ) VALUES (?, 'system_billing_bot', 'ADMIN', 'SePay Reconciliation System', 'SYSTEM', ?, '{}', 0, ?)
      `)
      .bind(conv.id, bodyText, nowIso)
      .run();
    const lastId = Number(ins?.meta?.last_row_id || 0);
    await db
      .prepare(`
        UPDATE chat_conversations
        SET last_message_id = CASE WHEN ? > last_message_id THEN ? ELSE last_message_id END,
            last_message_preview = ?,
            last_sender_role = 'ADMIN',
            last_message_at = ?,
            seller_unread_count = seller_unread_count + 1,
            updated_at = ?
        WHERE id = ?
      `)
      .bind(lastId, lastId, preview, nowIso, nowIso, conv.id)
      .run();
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Chat notice failed' };
  }
}

export async function dispatchBillingAlert(
  db: D1Database,
  env: { MARKETPLACE_CODE_KEY?: string; TELEGRAM_BOT_TOKEN?: string; [k: string]: any },
  params: {
    sellerId: string;
    subscriptionId?: string | null;
    cycleId?: string | null;
    eventType: BillingEventType;
    webhookEventName: string;
    title: string;
    message: string;
    payloadData?: Record<string, any>;
    bypassEventToggle?: boolean;
    bypassCooldown?: boolean;
    fetchImpl?: typeof fetch;
  }
): Promise<{ sentChannels: string[]; failedChannels: string[]; skipped: boolean }> {
  await ensureBillingSchemaReady(db);
  const settings = await getSellerBillingAlertSettings(db, params.sellerId);
  const settingsRow = await db
    .prepare('SELECT telegram_bot_token_encrypted FROM seller_billing_alert_settings WHERE seller_id = ? LIMIT 1')
    .bind(params.sellerId)
    .first<{ telegram_bot_token_encrypted?: string | null }>();

  const eventKeyMap: Record<BillingEventType, keyof BillingAlertEvents | null> = {
    payment_verified: 'payment_verified',
    service_resumed: 'payment_verified',
    payment_mismatch: 'payment_mismatch',
    cycle_expiring_soon: 'cycle_expiring_soon',
    overdue_cut_required: 'overdue_cut_required',
    sepay_gateway_issue: 'sepay_gateway_issue',
  };
  const toggleKey = eventKeyMap[params.eventType];
  if (!params.bypassEventToggle && toggleKey && !settings.events[toggleKey]) {
    return { sentChannels: [], failedChannels: [], skipped: true };
  }

  // Cooldown guard for noisy alerts (never suppresses payment_verified / overdue_cut_required with distinct cycle)
  if (!params.bypassCooldown && params.eventType === 'sepay_gateway_issue') {
    const cutoffIso = new Date(Date.now() - settings.cooldown_minutes * 60 * 1000).toISOString();
    const recent = await db
      .prepare(
        `SELECT id FROM seller_billing_alert_logs
         WHERE seller_id = ? AND event_type = ? AND created_at > ?
         LIMIT 1`
      )
      .bind(params.sellerId, params.eventType, cutoffIso)
      .first<any>();
    if (recent) {
      return { sentChannels: [], failedChannels: [], skipped: true };
    }
  }

  const nowIso = new Date().toISOString();
  const payloadJson = JSON.stringify({
    event: params.webhookEventName,
    seller_id: params.sellerId,
    subscription_id: params.subscriptionId || null,
    cycle_id: params.cycleId || null,
    ...(params.payloadData || {}),
    timestamp: nowIso,
  });

  const sentChannels: string[] = [];
  const failedChannels: string[] = [];

  const logChannel = async (channel: string, deliveryStatus: string, errorMsg?: string) => {
    await db
      .prepare(`
        INSERT INTO seller_billing_alert_logs (
          id, seller_id, subscription_id, cycle_id, event_type, channel,
          delivery_status, title, message, payload_json, error_message, is_read, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
      `)
      .bind(
        generateId('bal'),
        params.sellerId,
        params.subscriptionId || null,
        params.cycleId || null,
        params.eventType,
        channel,
        deliveryStatus,
        params.title,
        params.message,
        payloadJson,
        errorMsg || null,
        nowIso
      )
      .run()
      .catch(() => {});
  };

  if (settings.channels.inApp) {
    await logChannel('in_app', 'SENT');
    sentChannels.push('in_app');
  }

  if (settings.channels.chat) {
    const chatRes = await postBillingChatNotice(db, params.sellerId, `[${params.title}] ${params.message}`);
    await logChannel('chat', chatRes.ok ? 'SENT' : 'FAILED', chatRes.error);
    if (chatRes.ok) sentChannels.push('chat');
    else failedChannels.push('chat');
  }

  if (settings.channels.telegram) {
    let botToken = String(env.TELEGRAM_BOT_TOKEN || '').trim();
    if (settingsRow?.telegram_bot_token_encrypted) {
      try {
        botToken = await decryptSellerSepayToken(settingsRow.telegram_bot_token_encrypted, env.MARKETPLACE_CODE_KEY);
      } catch (e: any) {
        await logChannel('telegram', 'FAILED', e?.message || 'Decrypt bot token failed');
        failedChannels.push('telegram');
        botToken = '';
      }
    }
    if (botToken && settings.telegram_chat_id) {
      const tgText = `<b>${params.title}</b>\n${params.message}`;
      const tgRes = await sendTelegramApiMessage(botToken, settings.telegram_chat_id, tgText, {
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      });
      await logChannel('telegram', tgRes.ok ? 'SENT' : 'FAILED', tgRes.error);
      if (tgRes.ok) sentChannels.push('telegram');
      else failedChannels.push('telegram');
    } else if (!failedChannels.includes('telegram')) {
      await logChannel('telegram', 'FAILED', 'Telegram Chat ID or Bot Token is not configured.');
      failedChannels.push('telegram');
    }
  }

  if (settings.channels.webhook) {
    try {
      if (settings.webhook_ids.length === 0) {
        await ensureDefaultShopWebhooksSubscribedToBilling(db, params.sellerId).catch(() => {});
      }
      const hookIds = settings.webhook_ids.length > 0 ? settings.webhook_ids : [undefined];
      let matchedTotal = 0;
      let deliveredTotal = 0;
      for (const hookId of hookIds) {
        const res = await dispatchSupplierFulfillmentWebhook(db, env as any, {
          sellerIds: [params.sellerId],
          orderId: params.subscriptionId || params.cycleId || params.sellerId,
          orderCode: String(params.payloadData?.invoice_memo_code || params.payloadData?.origin_order_code || params.subscriptionId || 'BILLING'),
          eventType: params.webhookEventName,
          webhookId: hookId,
          payloadData: {
            subscription_id: params.subscriptionId || null,
            cycle_id: params.cycleId || null,
            alert_title: params.title,
            alert_message: params.message,
            ...(params.payloadData || {}),
          },
          fetchImpl: params.fetchImpl,
        });
        matchedTotal += res.totalMatched;
        deliveredTotal += res.delivered;
      }
      if (matchedTotal > 0) {
        const ok = deliveredTotal > 0;
        await logChannel('webhook', ok ? 'SENT' : 'FAILED', ok ? undefined : 'Webhook endpoint returned an error or timed out.');
        if (ok) sentChannels.push('webhook');
        else failedChannels.push('webhook');
      } else {
        await logChannel('webhook', 'SKIPPED_NO_WEBHOOK', 'No active webhook is subscribed to this event.');
      }
    } catch (e: any) {
      await logChannel('webhook', 'FAILED', e?.message || 'Dispatch webhook failed');
      failedChannels.push('webhook');
    }
  }

  return { sentChannels, failedChannels, skipped: false };
}

export const HOURLY_BANK_MIN_BATCH_VND = 10000;

/**
 * Resolves grace_minutes cleanly using nullish coalescing (fixes `0 || 60` trap).
 * Allows `0` minutes for `PREPAID_CYCLE` hourly leases (`intervalHours < 24`) for exact second-0 revocation.
 */
export function resolveBillingGraceMinutes(
  rawGrace: unknown,
  mode: ProductBillingMode | string,
  intervalHours: number
): number {
  const num = rawGrace === undefined || rawGrace === null || rawGrace === '' ? 60 : Number(rawGrace);
  const safe = Number.isFinite(num) ? Math.round(num) : 60;
  const isHourlyPrepaid = String(mode || '').toUpperCase() === 'PREPAID_CYCLE' && intervalHours < 24;
  const minGrace = isHourlyPrepaid ? 0 : 5;
  return Math.max(minGrace, Math.min(4320, safe));
}

/**
 * Enforces minimum batch hours so bank/e-wallet renewals stay >= 10,000 VND,
 * while X402_DIRECT micro-settlement allows single-hour renewals.
 */
export function buildHourlyRenewalBatchInfo(
  unitPriceCore: number,
  intervalHours: number,
  channel: 'X402_DIRECT' | 'DIRECT_SEPAY' | 'DIRECT_MOMO' | 'DIRECT_ALIPAY'
): {
  minBatchCycles: number;
  minBatchHours: number;
  batchAmountVnd: number;
} {
  const safeUnit = Math.max(1000, Math.round(Number(unitPriceCore || 1000)));
  const safeHours = Math.max(1, Math.round(Number(intervalHours || 1)));
  if (channel === 'X402_DIRECT' || safeHours >= 24 || safeUnit >= HOURLY_BANK_MIN_BATCH_VND) {
    return {
      minBatchCycles: 1,
      minBatchHours: safeHours,
      batchAmountVnd: safeUnit,
    };
  }
  const minBatchCycles = Math.ceil(HOURLY_BANK_MIN_BATCH_VND / safeUnit);
  return {
    minBatchCycles,
    minBatchHours: minBatchCycles * safeHours,
    batchAmountVnd: minBatchCycles * safeUnit,
  };
}

/**
 * Checks whether a shop has EITHER active Direct SePay OR active X402_DIRECT configured
 * for daily / hourly cycle billing (Wave 4.4).
 */
export async function requireSellerDirectBillingGatewayActive(
  db: D1Database,
  sellerId: string
): Promise<{
  ok: boolean;
  channels: Array<'DIRECT_SEPAY' | 'X402_DIRECT'>;
  x402Config: SellerCryptoConfigRow | null;
  error?: string;
}> {
  const channels: Array<'DIRECT_SEPAY' | 'X402_DIRECT'> = [];
  const sepayCheck = await requireSellerDirectSepayActive(db, sellerId);
  if (sepayCheck.ok) {
    channels.push('DIRECT_SEPAY');
  }

  let x402Config: SellerCryptoConfigRow | null = null;
  try {
    const cryptoRow = await db
      .prepare(
        `SELECT * FROM seller_crypto_config
         WHERE seller_id = ? AND is_active = 1 AND admin_locked = 0
         LIMIT 1`
      )
      .bind(sellerId)
      .first<SellerCryptoConfigRow>();
    if (
      cryptoRow &&
      normalizeCryptoProvider(cryptoRow.provider) === 'X402_DIRECT' &&
      isValidEvmWalletAddress(cryptoRow.x402_wallet_address) &&
      normalizeX402Network(cryptoRow.x402_network)
    ) {
      x402Config = cryptoRow;
      channels.push('X402_DIRECT');
    }
  } catch {}

  if (channels.length === 0) {
    return {
      ok: false,
      channels,
      x402Config: null,
      error:
        sepayCheck.error ||
        'Direct SePay or X402_DIRECT (EVM wallet) must be activated before enabling cyclic/hourly billing.',
    };
  }
  return { ok: true, channels, x402Config };
}

/**
 * Checks whether a shop has active Direct SePay configured and enabled before enabling daily/cycle billing.
 */
export async function requireSellerDirectSepayActive(db: D1Database, sellerId: string): Promise<{ ok: boolean; error?: string }> {
  await ensureSellerSepaySchema(db);
  const cfg = await db
    .prepare('SELECT seller_id, is_enabled, admin_locked, account_number, webhook_key_hash FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
    .bind(sellerId)
    .first<SellerSepayConfigRow>();

  if (!cfg || !cfg.webhook_key_hash || !cfg.account_number) {
    return { ok: false, error: 'Bank account and Direct SePay Webhook secret must be configured before enabling daily billing.' };
  }
  if (Number(cfg.admin_locked) === 1) {
    return { ok: false, error: 'Shop Direct SePay gateway is currently suspended by an Administrator.' };
  }
  if (Number(cfg.is_enabled) !== 1) {
    return { ok: false, error: 'Please enable the shop Direct SePay gateway before activating daily billing.' };
  }
  return { ok: true };
}

/**
 * Creates (idempotently) a daily/cycle billing subscription when a buyer initiates/pays an order
 * for a product whose billing_mode is PREPAID_CYCLE or POSTPAID_DAILY.
 * Never mutates the originating seller_orders row.
 */
export async function createOrActivateBillingSubscriptionFromOrder(
  db: D1Database,
  params: {
    sellerId: string;
    buyerMemberId: string;
    productId: string;
    originOrderId?: string | null;
    originOrderCode?: string | null;
    billingMode: ProductBillingMode;
    intervalHours: number;
    unitPriceCore: number;
    depositCore?: number;
    graceMinutes?: number;
    remindBeforeMinutes?: number;
    externalServiceRef?: string | null;
    initialPeriodPaid: boolean;
    sepayTxId?: string | null;
  }
): Promise<{ subscriptionId: string; cycleId: string; memoCode: string }> {
  await ensureBillingSchemaReady(db);
  if (params.originOrderId) {
    const existing = await db
      .prepare('SELECT id FROM seller_billing_subscriptions WHERE origin_order_id = ? LIMIT 1')
      .bind(params.originOrderId)
      .first<{ id: string }>();
    if (existing) {
      const cyc = await db
        .prepare('SELECT id, invoice_memo_code FROM seller_billing_cycles WHERE subscription_id = ? ORDER BY cycle_no DESC LIMIT 1')
        .bind(existing.id)
        .first<{ id: string; invoice_memo_code: string }>();
      return {
        subscriptionId: existing.id,
        cycleId: cyc?.id || '',
        memoCode: cyc?.invoice_memo_code || '',
      };
    }
  }

  const nowIso = new Date().toISOString();
  const intervalH = Math.max(1, Math.round(Number(params.intervalHours || 24)));
  if (params.billingMode === 'POSTPAID_DAILY' && intervalH < 24) {
    throw new Error('POSTPAID_FORBIDDEN_UNDER_24H: Rentals under 24 hours must use PREPAID_CYCLE.');
  }
  const unitPrice = Math.max(1000, Math.round(Number(params.unitPriceCore || 0)));
  const graceMin = resolveBillingGraceMinutes(params.graceMinutes, params.billingMode, intervalH);
  const remindMin = Math.max(5, Math.round(Number(params.remindBeforeMinutes ?? (intervalH < 24 ? 15 : 120))));

  const periodEndIso = addHoursIso(nowIso, intervalH);
  const isPaidCycle1 = Boolean(params.initialPeriodPaid);
  // Optimal POSTPAID_DAILY: initial checkout already covers Cycle #1 ([t0, t1]) so customer is never double-charged on Day 1.
  // Cycle #2 ([t1, t2]) becomes due at the end of Day 2 (t2), whereas PREPAID_CYCLE Cycle #2 is due before Day 2 starts (t1).
  const nextDueAtIso =
    params.billingMode === 'POSTPAID_DAILY'
      ? isPaidCycle1
        ? addHoursIso(periodEndIso, intervalH)
        : periodEndIso
      : periodEndIso;
  const subId = generateId('sub');
  const cycId = generateId('cyc');
  const memoCode = generateCycleMemoCode();

  await db
    .prepare(`
      INSERT INTO seller_billing_subscriptions (
        id, seller_id, buyer_member_id, product_id, origin_order_id, origin_order_code,
        billing_mode, interval_hours, unit_price_core, deposit_core, grace_minutes, remind_before_minutes,
        external_service_ref, status, current_period_start, current_period_end, next_due_at,
        last_paid_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?, ?)
    `)
    .bind(
      subId,
      params.sellerId,
      params.buyerMemberId,
      params.productId,
      params.originOrderId || null,
      params.originOrderCode || null,
      params.billingMode,
      intervalH,
      unitPrice,
      Math.max(0, Math.round(Number(params.depositCore || 0))),
      graceMin,
      remindMin,
      params.externalServiceRef || params.originOrderCode || null,
      nowIso,
      periodEndIso,
      nextDueAtIso,
      isPaidCycle1 ? nowIso : null,
      nowIso,
      nowIso
    )
    .run();

  await db
    .prepare(`
      INSERT INTO seller_billing_cycles (
        id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd,
        invoice_memo_code, period_start, period_end, due_at, status,
        matched_sepay_tx_id, paid_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .bind(
      cycId,
      subId,
      params.sellerId,
      params.buyerMemberId,
      unitPrice,
      memoCode,
      nowIso,
      periodEndIso,
      params.billingMode === 'POSTPAID_DAILY' ? periodEndIso : nowIso,
      isPaidCycle1 ? 'PAID' : 'PENDING',
      isPaidCycle1 ? params.sepayTxId || null : null,
      isPaidCycle1 ? nowIso : null,
      nowIso,
      nowIso
    )
    .run();

  return { subscriptionId: subId, cycleId: cycId, memoCode };
}

/**
 * Verifies & settles an incoming X402_DIRECT on-chain micro-settlement for Cycle #2+ renewal (Wave 4.4).
 * Dispatches signed HMAC `agent.provision` carrying exact Unix `expires_at` so Seller revokes at second 0.
 */
export async function settleSubscriptionCycleFromX402Direct(
  db: D1Database,
  env: { MARKETPLACE_CODE_KEY?: string; JWT_SECRET?: string; fetchImpl?: typeof fetch; [k: string]: any },
  input: {
    sellerId: string;
    cycleId?: string;
    invoiceMemoCode?: string;
    txHash: string;
    network: string;
    amountVnd: number;
  }
): Promise<{
  ok: boolean;
  code?: string;
  cycleId?: string;
  subscriptionId?: string;
  expiresAtUnix?: number;
  periodEnd?: string;
}> {
  await ensureBillingSchemaReady(db);
  const txHashClean = String(input.txHash || '').trim().toLowerCase();
  if (!/^0x[0-9a-f]{64}$/.test(txHashClean)) {
    return { ok: false, code: 'INVALID_X402_TX_HASH' };
  }

  const gw = await requireSellerDirectBillingGatewayActive(db, input.sellerId);
  if (!gw.ok || !gw.channels.includes('X402_DIRECT')) {
    return { ok: false, code: 'X402_DIRECT_NOT_ACTIVE' };
  }

  const cryptoCfg = await db
    .prepare('SELECT * FROM seller_crypto_config WHERE seller_id = ? LIMIT 1')
    .bind(input.sellerId)
    .first<SellerCryptoConfigRow>()
    .catch(() => null);
  const cfgNetwork = cryptoCfg ? normalizeX402Network(cryptoCfg.x402_network) : null;
  const sellerWallet = String(cryptoCfg?.x402_wallet_address || '').trim();
  if (!cryptoCfg || normalizeCryptoProvider(cryptoCfg.provider) !== 'X402_DIRECT' || !cfgNetwork || !isValidEvmWalletAddress(sellerWallet)) {
    return { ok: false, code: 'X402_DIRECT_NOT_CONFIGURED' };
  }
  const reqNetwork = normalizeX402Network(input.network);
  if (!reqNetwork || reqNetwork !== cfgNetwork) {
    return { ok: false, code: 'X402_NETWORK_MISMATCH' };
  }

  const cycle = input.cycleId
    ? await db
        .prepare(
          `SELECT c.*, s.billing_mode, s.interval_hours, s.grace_minutes, s.status AS sub_status,
                  s.product_id, s.origin_order_id, s.origin_order_code, s.external_service_ref
           FROM seller_billing_cycles c
           INNER JOIN seller_billing_subscriptions s ON s.id = c.subscription_id
           WHERE c.id = ? AND c.seller_id = ? LIMIT 1`
        )
        .bind(input.cycleId, input.sellerId)
        .first<any>()
    : await db
        .prepare(
          `SELECT c.*, s.billing_mode, s.interval_hours, s.grace_minutes, s.status AS sub_status,
                  s.product_id, s.origin_order_id, s.origin_order_code, s.external_service_ref
           FROM seller_billing_cycles c
           INNER JOIN seller_billing_subscriptions s ON s.id = c.subscription_id
           WHERE c.seller_id = ?
             AND REPLACE(REPLACE(UPPER(c.invoice_memo_code), '-', ''), ' ', '') = ?
           LIMIT 1`
        )
        .bind(input.sellerId, String(input.invoiceMemoCode || '').toUpperCase().replace(/[^A-Z0-9]/g, ''))
        .first<any>();

  if (!cycle) {
    return { ok: false, code: 'BILLING_CYCLE_NOT_FOUND' };
  }

  const existingTxTag = `x402:${cfgNetwork}:${txHashClean}`;
  const existingTxTagLower = existingTxTag.toLowerCase();
  if (cycle.status === 'PAID') {
    const expUnix = Math.floor(Date.parse(String(cycle.period_end || new Date().toISOString())) / 1000);
    return {
      ok: true,
      cycleId: cycle.id,
      subscriptionId: cycle.subscription_id,
      expiresAtUnix: expUnix,
      periodEnd: cycle.period_end,
    };
  }

  const [replayRow, crossOrderReplay] = await Promise.all([
    db
      .prepare("SELECT id FROM seller_billing_cycles WHERE LOWER(COALESCE(matched_sepay_tx_id, '')) = ? LIMIT 1")
      .bind(existingTxTagLower)
      .first<{ id?: string }>()
      .catch(() => null),
    db
      .prepare('SELECT id FROM seller_crypto_transactions WHERE pay_currency = ? AND LOWER(tx_hash) = ? LIMIT 1')
      .bind(cfgNetwork, txHashClean)
      .first<{ id?: string }>()
      .catch(() => null),
  ]);
  if (replayRow?.id || crossOrderReplay?.id) {
    return { ok: false, code: 'X402_TX_REPLAY_DETECTED' };
  }

  const expectedAmount = Math.round(Number(cycle.amount_vnd || 0));
  if (Math.round(Number(input.amountVnd || 0)) < expectedAmount) {
    return { ok: false, code: 'X402_AMOUNT_UNDERPAID' };
  }

  // Enforce real on-chain verification via EVM JSON-RPC (prevents forged txHash without real funds — HIGH-03)
  const fxRates = await getFxRates(db);
  const expectedUsdCents = convertVndToMinorUnits(expectedAmount, 'USD', fxRates).amountMinor;
  const rawCreated = String(cycle.created_at || '').trim();
  const normalizedCreated =
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(rawCreated) && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(rawCreated)
      ? `${rawCreated.replace(' ', 'T')}Z`
      : rawCreated;
  const cycleCreatedMs = Date.parse(normalizedCreated);
  const minCycleSec = Number.isFinite(cycleCreatedMs) ? Math.floor(cycleCreatedMs / 1000) : null;

  let rpcVerify: Awaited<ReturnType<typeof verifyX402OnChainPaymentRpc>>;
  try {
    rpcVerify = await verifyX402OnChainPaymentRpc({
      network: cfgNetwork,
      sellerWallet,
      txHash: txHashClean,
      expectedUsdCents,
      minBlockTimestampSec: minCycleSec,
      fetchImpl: env.fetchImpl,
    });
  } catch (err: any) {
    return { ok: false, code: String(err?.code || 'X402_RPC_VERIFY_FAILED') };
  }
  if (!rpcVerify.ok) {
    return { ok: false, code: rpcVerify.result.code || 'X402_ONCHAIN_VERIFY_FAILED' };
  }

  const nowIso = new Date().toISOString();
  const intervalH = Math.max(1, Number(cycle.interval_hours || 1));
  const rawPeriodEndMs = cycle.period_end ? Date.parse(cycle.period_end) : NaN;
  const isOverduePastPeriod = Number.isFinite(rawPeriodEndMs) && rawPeriodEndMs < Date.now();
  const nextPeriodStart = isOverduePastPeriod ? nowIso : (cycle.period_start || nowIso);
  const nextPeriodEnd = isOverduePastPeriod
    ? addHoursIso(nowIso, intervalH)
    : (cycle.period_end || addHoursIso(nextPeriodStart, intervalH));
  const nextDueAt = cycle.billing_mode === 'POSTPAID_DAILY' ? addHoursIso(nextPeriodEnd, intervalH) : nextPeriodEnd;

  // Atomic cross-endpoint claim: record tx_hash in seller_crypto_transactions + settle billing cycle + subscription in ONE db.batch()
  const subTxClaimId = `sx402_sub_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 7)}`;
  const subGatewayTransId = `${cfgNetwork}:${txHashClean}`;
  const paidUsdCents = Number(rpcVerify.paidUsdCents || expectedUsdCents || 0);
  const paidCryptoText = (paidUsdCents / 100).toFixed(2);
  const hasCryptoTxTableRow = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'seller_crypto_transactions' LIMIT 1")
    .first<{ name?: string }>()
    .catch(() => null);
  const hasCryptoTxTable = Boolean(hasCryptoTxTableRow?.name);

  try {
    const settleBatch: D1PreparedStatement[] = [
      db
        .prepare(
          hasCryptoTxTable
            ? `SELECT CASE
                 WHEN EXISTS (
                   SELECT 1 FROM seller_billing_cycles WHERE id = ? AND status IN ('PENDING', 'OVERDUE')
                 )
                 AND NOT EXISTS (
                   SELECT 1 FROM seller_billing_cycles WHERE LOWER(COALESCE(matched_sepay_tx_id, '')) = ?
                 )
                 AND NOT EXISTS (
                   SELECT 1 FROM seller_crypto_transactions WHERE pay_currency = ? AND LOWER(COALESCE(tx_hash, '')) = ?
                 )
                 THEN 1
                 ELSE json('{"bad_x402_sub_entry_invariant')
               END`
            : `SELECT CASE
                 WHEN EXISTS (
                   SELECT 1 FROM seller_billing_cycles WHERE id = ? AND status IN ('PENDING', 'OVERDUE')
                 )
                 AND NOT EXISTS (
                   SELECT 1 FROM seller_billing_cycles WHERE LOWER(COALESCE(matched_sepay_tx_id, '')) = ?
                 )
                 THEN 1
                 ELSE json('{"bad_x402_sub_entry_invariant')
               END`
        )
        .bind(...(hasCryptoTxTable ? [cycle.id, existingTxTagLower, cfgNetwork, txHashClean] : [cycle.id, existingTxTagLower])),
    ];

    if (hasCryptoTxTable) {
      settleBatch.push(
        db
          .prepare(
            `INSERT INTO seller_crypto_transactions (
               id, order_id, parent_order_id, shop_id, buyer_member_id,
               provider, amount_vnd, expected_usd_cents, paid_usd_cents,
               pay_currency, pay_amount_crypto, tx_hash, gateway_trans_id,
               gateway_fee_vnd, status, exception_code, raw_payload_hash, seller_resolution_note, created_at
             ) VALUES (?, ?, NULL, ?, ?, 'X402_DIRECT', ?, ?, ?, ?, ?, ?, ?, 0, 'SUCCESS', NULL, NULL, ?, ?)`
          )
          .bind(
            subTxClaimId,
            String(cycle.id),
            input.sellerId,
            cycle.buyer_member_id ? String(cycle.buyer_member_id) : null,
            expectedAmount,
            expectedUsdCents,
            paidUsdCents,
            cfgNetwork,
            paidCryptoText,
            txHashClean,
            subGatewayTransId,
            `X402_SUBSCRIPTION_CYCLE:${cycle.subscription_id}`,
            nowIso
          )
      );
    }

    settleBatch.push(
      db
        .prepare(
          `UPDATE seller_billing_cycles
           SET status = 'PAID',
               matched_sepay_tx_id = ?,
               paid_at = ?,
               updated_at = ?
           WHERE id = ? AND status IN ('PENDING', 'OVERDUE')`
        )
        .bind(existingTxTagLower, nowIso, nowIso, cycle.id),
      db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_x402_sub_cycle_invariant') END`),
      db
        .prepare(
          `UPDATE seller_billing_subscriptions
           SET status = 'ACTIVE',
               current_period_start = ?,
               current_period_end = ?,
               next_due_at = ?,
               last_paid_at = ?,
               overdue_since = NULL,
               updated_at = ?
           WHERE id = ?`
        )
        .bind(nextPeriodStart, nextPeriodEnd, nextDueAt, nowIso, nowIso, cycle.subscription_id),
      db
        .prepare(
          `SELECT CASE
             WHEN EXISTS (
               SELECT 1 FROM seller_billing_cycles
               WHERE id = ? AND status = 'PAID' AND LOWER(COALESCE(matched_sepay_tx_id, '')) = ?
             )
             THEN 1
             ELSE json('{"bad_x402_sub_exit_invariant')
           END`
        )
        .bind(cycle.id, existingTxTagLower)
    );

    await db.batch(settleBatch);
  } catch (err: any) {
    const errMsg = String(err?.message || err || '');
    if (/(?:bad_x402_sub_|malformed JSON|UNIQUE constraint failed)/i.test(errMsg)) {
      const recheckCycle = await db
        .prepare('SELECT status FROM seller_billing_cycles WHERE id = ? LIMIT 1')
        .bind(cycle.id)
        .first<{ status?: string }>()
        .catch(() => null);
      if (recheckCycle?.status === 'PAID') {
        return { ok: false, code: 'CYCLE_ALREADY_SETTLED' };
      }
      return { ok: false, code: 'X402_TX_REPLAY_DETECTED' };
    }
    throw err;
  }

  const expiresAtUnix = Math.floor(Date.parse(nextPeriodEnd) / 1000);
  if (intervalH < 24) {
    await dispatchSupplierFulfillmentWebhook(db, env as any, {
      sellerIds: [input.sellerId],
      orderId: String(cycle.origin_order_id || cycle.subscription_id),
      orderCode: String(cycle.origin_order_code || cycle.invoice_memo_code),
      eventType: 'agent.provision',
      payloadData: {
        subscription_id: cycle.subscription_id,
        cycle_id: cycle.id,
        cycle_no: Number(cycle.cycle_no || 2),
        product_id: cycle.product_id,
        buyer_member_id: cycle.buyer_member_id,
        interval_hours: intervalH,
        expires_at: expiresAtUnix,
        expires_at_iso: nextPeriodEnd,
        payment_channel: 'X402_DIRECT',
        tx_hash: txHashClean,
        external_service_ref: cycle.external_service_ref || null,
      },
      fetchImpl: env.fetchImpl,
      skipDnsCheck: Boolean(env.fetchImpl),
    }).catch(() => {});
  }

  return {
    ok: true,
    cycleId: cycle.id,
    subscriptionId: cycle.subscription_id,
    expiresAtUnix,
    periodEnd: nextPeriodEnd,
  };
}

/**
 * Verifies & settles an incoming Direct SePay transfer against seller_billing_cycles (SUB-QR-...).
 * Called from settleDirectSepayTransfer so all Webhook & API Token verification paths share one SSOT.
 */
export async function settleSubscriptionCycleFromSepay(
  db: D1Database,
  env: { MARKETPLACE_CODE_KEY?: string; TELEGRAM_BOT_TOKEN?: string; [k: string]: any },
  config: SellerSepayConfigRow,
  input: { sellerId: string; sepayTxId: string; gateway: string; accountNumber: string; amount: number; content: string },
  matchedMemoNormalized: string
): Promise<{
  handled: boolean;
  result: DirectSepaySettleResult;
}> {
  await ensureBillingSchemaReady(db);
  const nowIso = new Date().toISOString();

  // Match exact or compact (dash-stripped by bank) invoice_memo_code
  const compactTarget = matchedMemoNormalized.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const cycle = await db
    .prepare(`
      SELECT c.*, s.product_id, s.billing_mode, s.interval_hours, s.grace_minutes, s.status AS sub_status,
             s.current_period_start, s.current_period_end, s.overdue_since,
             s.shop_cut_acknowledged_at, s.origin_order_code, s.external_service_ref, p.name AS product_name
      FROM seller_billing_cycles c
      INNER JOIN seller_billing_subscriptions s ON s.id = c.subscription_id
      LEFT JOIN seller_products p ON p.id = s.product_id
      WHERE c.seller_id = ?
        AND REPLACE(REPLACE(UPPER(c.invoice_memo_code), '-', ''), ' ', '') = ?
      LIMIT 1
    `)
    .bind(input.sellerId, compactTarget)
    .first<any>();

  const insertTx = async (status: string, exceptionCode: string | null, note: string, buyerId?: string | null) => {
    const txId = `ssptx_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 7)}`;
    await db
      .prepare(`
        INSERT OR IGNORE INTO seller_sepay_transactions (
          id, seller_id, sepay_tx_id, gateway, account_number, amount_in, transaction_content,
          matched_order_id, buyer_member_id, status, exception_code, fee_charged_core, seller_resolution_note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
      `)
      .bind(
        txId,
        input.sellerId,
        input.sepayTxId,
        input.gateway,
        input.accountNumber || config.account_number,
        input.amount,
        input.content,
        cycle?.id || null,
        buyerId || cycle?.buyer_member_id || null,
        status,
        exceptionCode,
        note,
        nowIso
      )
      .run()
      .catch(() => {});
  };

  if (!cycle) {
    return { handled: false, result: { success: true, status: 'UNMATCHED', message: 'Not found', sepayTxId: input.sepayTxId } };
  }

  if (cycle.status === 'PAID' || cycle.status === 'WAIVED') {
    const dupNote = `Duplicate transfer (+${input.amount.toLocaleString('en-US')} VND) for cycle #${cycle.cycle_no} (${cycle.invoice_memo_code}) which was already paid.`;
    await insertTx('DUPLICATE_PAYMENT', 'DUPLICATE_PAYMENT', dupNote);
    await dispatchBillingAlert(db, env, {
      sellerId: input.sellerId,
      subscriptionId: cycle.subscription_id,
      cycleId: cycle.id,
      eventType: 'payment_mismatch',
      webhookEventName: 'billing.payment_mismatch',
      title: `Duplicate transfer for cycle #${cycle.cycle_no} (${cycle.invoice_memo_code})`,
      message: dupNote,
      payloadData: {
        exception_code: 'DUPLICATE_PAYMENT',
        amount_in_vnd: input.amount,
        expected_vnd: Number(cycle.amount_vnd),
        invoice_memo_code: cycle.invoice_memo_code,
      },
      fetchImpl: env.fetchImpl,
    }).catch(() => {});
    return {
      handled: true,
      result: { success: true, status: 'DUPLICATE_PAYMENT', message: dupNote, sepayTxId: input.sepayTxId },
    };
  }

  const expected = Math.max(0, Number(cycle.amount_vnd || 0));
  if (input.amount < expected) {
    const underNote = `Underpayment for cycle #${cycle.cycle_no} (${cycle.invoice_memo_code}): received ${input.amount.toLocaleString('en-US')} VND / required ${expected.toLocaleString('en-US')} VND.`;
    await insertTx('UNDERPAID', 'UNDERPAID', underNote);
    await dispatchBillingAlert(db, env, {
      sellerId: input.sellerId,
      subscriptionId: cycle.subscription_id,
      cycleId: cycle.id,
      eventType: 'payment_mismatch',
      webhookEventName: 'billing.payment_mismatch',
      title: `Underpayment received for cycle #${cycle.cycle_no}`,
      message: underNote,
      payloadData: {
        exception_code: 'UNDERPAID',
        amount_in_vnd: input.amount,
        expected_vnd: expected,
        invoice_memo_code: cycle.invoice_memo_code,
        external_service_ref: cycle.external_service_ref || null,
      },
      fetchImpl: env.fetchImpl,
    }).catch(() => {});
    return {
      handled: true,
      result: { success: true, status: 'UNDERPAID', message: underNote, sepayTxId: input.sepayTxId },
    };
  }

  // Exact or overpaid -> settle cycle atomically & advance subscription schedule
  const updRes: any = await db
    .prepare(`
      UPDATE seller_billing_cycles
      SET status = 'PAID', matched_sepay_tx_id = ?, paid_at = ?, updated_at = ?
      WHERE id = ? AND status IN ('PENDING', 'OVERDUE')
    `)
    .bind(input.sepayTxId, nowIso, nowIso, cycle.id)
    .run();

  if (Number(updRes?.meta?.changes ?? updRes?.changes ?? 0) === 0) {
    return {
      handled: true,
      result: { success: true, status: 'DUPLICATE_IDEMPOTENT', message: 'Billing cycle has already been processed.', sepayTxId: input.sepayTxId },
    };
  }

  const wasCut = cycle.sub_status === 'OVERDUE_CUT_REQUIRED' || cycle.sub_status === 'SHOP_CONFIRMED_CUT';
  const intervalH = Math.max(1, Number(cycle.interval_hours || 24));
  const nowMs = Date.now();
  const cycleEndMs = Date.parse(cycle.period_end || nowIso);

  const remainingRes = await db
    .prepare(`
      SELECT id, cycle_no, status, period_start, period_end, due_at
      FROM seller_billing_cycles
      WHERE subscription_id = ? AND status IN ('PENDING', 'OVERDUE')
      ORDER BY cycle_no ASC
    `)
    .bind(cycle.subscription_id)
    .all<any>();
  const remainingUnpaid = remainingRes?.results || [];

  const maxCycleRow = await db
    .prepare('SELECT MAX(period_end) AS max_end FROM seller_billing_cycles WHERE subscription_id = ?')
    .bind(cycle.subscription_id)
    .first<{ max_end?: string | null }>()
    .catch(() => null);

  const pickLatestIso = (...isos: Array<string | null | undefined>): string => {
    let bestMs = -Infinity;
    let bestIso = '';
    for (const candidate of isos) {
      if (!candidate) continue;
      const ms = Date.parse(candidate);
      if (Number.isFinite(ms) && ms > bestMs) {
        bestMs = ms;
        bestIso = candidate;
      }
    }
    return bestIso || nowIso;
  };

  let nextStatus = 'ACTIVE';
  let nextPeriodStart = cycle.period_start || nowIso;
  let nextPeriodEnd = pickLatestIso(cycle.current_period_end, cycle.period_end, maxCycleRow?.max_end);
  let nextDueAt = nextPeriodEnd;
  let nextOverdueSince: string | null = null;
  let nextCutAckAt: string | null = null;
  let shouldEmitResumed = wasCut;

  if (remainingUnpaid.length > 0) {
    // Customer paid a later cycle out of order while older PENDING/OVERDUE cycles remain:
    // anchor next_due_at to the oldest unpaid cycle, but NEVER regress current_period_end backward!
    const oldestRemaining = remainingUnpaid[0];
    nextPeriodStart = oldestRemaining.period_start || nextPeriodStart;
    nextPeriodEnd = pickLatestIso(cycle.current_period_end, cycle.period_end, maxCycleRow?.max_end);
    nextDueAt = oldestRemaining.due_at || oldestRemaining.period_end || nextPeriodEnd;

    const remainingOverdueCount = remainingUnpaid.filter((r: any) => r.status === 'OVERDUE').length;
    const sellerSettings = await getSellerBillingAlertSettings(db, input.sellerId);
    const maxUnpaidAllowed =
      cycle.billing_mode === 'POSTPAID_DAILY' ? Math.max(1, Number(sellerSettings.postpaid_max_unpaid_cycles || 1)) : 1;

    if (remainingOverdueCount >= maxUnpaidAllowed) {
      nextStatus = cycle.sub_status === 'SHOP_CONFIRMED_CUT' ? 'SHOP_CONFIRMED_CUT' : 'OVERDUE_CUT_REQUIRED';
      nextOverdueSince = cycle.overdue_since || nowIso;
      nextCutAckAt = cycle.shop_cut_acknowledged_at || null;
      shouldEmitResumed = false;
    } else if (remainingOverdueCount > 0) {
      nextStatus = 'EXPIRING_SOON';
      nextOverdueSince = cycle.overdue_since || nowIso;
      nextCutAckAt = null;
      shouldEmitResumed = wasCut;
    } else {
      nextStatus = 'ACTIVE';
      nextOverdueSince = null;
      nextCutAckAt = null;
      shouldEmitResumed = wasCut;
    }
  } else {
    if (wasCut && cycle.billing_mode === 'POSTPAID_DAILY') {
      // POSTPAID_DAILY service restarted right at nowIso: begin a fresh billable cycle immediately (no free day!)
      nextPeriodStart = nowIso;
      nextPeriodEnd = nowIso;
      nextDueAt = addHoursIso(nowIso, intervalH);
    } else if (wasCut || (Number.isFinite(cycleEndMs) && nowMs > cycleEndMs && cycle.billing_mode !== 'POSTPAID_DAILY')) {
      nextPeriodStart = nowIso;
      nextPeriodEnd = addHoursIso(nowIso, intervalH);
      nextDueAt = nextPeriodEnd;
    } else {
      nextPeriodEnd = pickLatestIso(cycle.current_period_end, cycle.period_end, maxCycleRow?.max_end);
      nextDueAt =
        cycle.billing_mode === 'POSTPAID_DAILY'
          ? addHoursIso(nextPeriodEnd, intervalH)
          : nextPeriodEnd;
    }
  }

  await db
    .prepare(`
      UPDATE seller_billing_subscriptions
      SET status = ?,
          current_period_start = ?,
          current_period_end = ?,
          next_due_at = ?,
          last_paid_at = ?,
          overdue_since = ?,
          shop_cut_acknowledged_at = ?,
          updated_at = ?
      WHERE id = ?
    `)
    .bind(
      nextStatus,
      nextPeriodStart,
      nextPeriodEnd,
      nextDueAt,
      nowIso,
      nextOverdueSince,
      nextCutAckAt,
      nowIso,
      cycle.subscription_id
    )
    .run();

  await db
    .prepare(`
      UPDATE seller_sepay_configs
      SET total_direct_orders = total_direct_orders + 1,
          total_direct_volume_vnd = total_direct_volume_vnd + ?,
          last_webhook_at = ?,
          updated_at = ?
      WHERE seller_id = ?
    `)
    .bind(expected, nowIso, nowIso, input.sellerId)
    .run()
    .catch(() => {});

  const okNote = `Verified receipt of ${input.amount.toLocaleString('en-US')} VND into Shop Account (${config.account_number}) for cycle #${cycle.cycle_no} (${cycle.invoice_memo_code}).`;
  await insertTx('SUCCESS', input.amount > expected ? 'OVERPAID' : null, okNote);

  if (Number(cycle.cycle_no || 0) >= 2 && cycle.buyer_member_id && input.sellerId) {
    const mConfig = await getMarketplaceConfig(db).catch(() => null);
    const minBillingVnd =
      mConfig && typeof mConfig.trust_daily_billing_min_vnd === 'number'
        ? Math.max(0, mConfig.trust_daily_billing_min_vnd)
        : 10000;
    await applyPairCappedPositiveTrust(db, {
      entityType: 'MEMBER',
      entityId: String(cycle.buyer_member_id),
      counterpartyId: String(input.sellerId),
      delta: 1,
      reasonCode: 'DAILY_BILLING_PAID',
      reasonText: `On-time payment for cycle #${cycle.cycle_no} (${cycle.invoice_memo_code})`,
      amountCore: expected,
      minAmountThreshold: minBillingVnd,
      refType: 'BILLING_CYCLE',
      refId: String(cycle.id),
      idempotencyKey: `billing_paid:${cycle.id}`,
    }).catch((err) => logTrustHookFailure('billingCyclePaid', err, { cycleId: cycle.id, buyerId: cycle.buyer_member_id }));
  }

  await dispatchBillingAlert(db, env, {
    sellerId: input.sellerId,
    subscriptionId: cycle.subscription_id,
    cycleId: cycle.id,
    eventType: 'payment_verified',
    webhookEventName: 'billing.payment_verified',
    title: `Received ${input.amount.toLocaleString('en-US')} VND — Cycle #${cycle.cycle_no}`,
    message: okNote,
    payloadData: {
      invoice_memo_code: cycle.invoice_memo_code,
      amount_in_vnd: input.amount,
      expected_vnd: expected,
      cycle_no: cycle.cycle_no,
      product_id: cycle.product_id,
      product_name: cycle.product_name || '',
      buyer_member_id: cycle.buyer_member_id,
      external_service_ref: cycle.external_service_ref || null,
      origin_order_code: cycle.origin_order_code || null,
      sepay_tx_id: input.sepayTxId,
      next_due_at: nextDueAt,
    },
    bypassCooldown: true,
    fetchImpl: env.fetchImpl,
  }).catch(() => {});

  if (shouldEmitResumed) {
    await dispatchBillingAlert(db, env, {
      sellerId: input.sellerId,
      subscriptionId: cycle.subscription_id,
      cycleId: cycle.id,
      eventType: 'service_resumed',
      webhookEventName: 'billing.service_resumed',
      title: `Resume Service — Customer settled cycle #${cycle.cycle_no}`,
      message: `Customer completed transfer of ${input.amount.toLocaleString('en-US')} VND (${cycle.invoice_memo_code}). The shop system may now reactivate the service.`,
      payloadData: {
        invoice_memo_code: cycle.invoice_memo_code,
        external_service_ref: cycle.external_service_ref || null,
        action: 'RESUME_SERVICE',
      },
      bypassCooldown: true,
      fetchImpl: env.fetchImpl,
    }).catch(() => {});
  }

  return {
    handled: true,
    result: {
      success: true,
      status: 'COMPLETED',
      message: okNote,
      sepayTxId: input.sepayTxId,
      matchedOrderIds: [cycle.id],
    },
  };
}

/**
 * Polls Shop's configured SePay Read-Only API Token (anti-false-cut safety net) to see if a transfer arrived.
 */
async function tryVerifyCycleViaSellerApiToken(
  db: D1Database,
  env: { MARKETPLACE_CODE_KEY?: string; TELEGRAM_BOT_TOKEN?: string; [k: string]: any },
  sellerId: string,
  cycleId: string
): Promise<{ matched: boolean; checked: boolean; message: string }> {
  const cfg = await db
    .prepare('SELECT * FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
    .bind(sellerId)
    .first<SellerSepayConfigRow>();

  if (!cfg || !cfg.api_token_encrypted || Number(cfg.admin_locked) === 1) {
    return { matched: false, checked: false, message: 'Shop has not configured a fallback SePay API Token.' };
  }

  let plainToken = '';
  try {
    plainToken = await decryptSellerSepayToken(cfg.api_token_encrypted, env.MARKETPLACE_CODE_KEY);
  } catch (e: any) {
    if (e instanceof SellerSepayConfigError) {
      return { matched: false, checked: false, message: e.message };
    }
    return { matched: false, checked: false, message: 'Unable to decrypt API Token.' };
  }

  const cycle = await db
    .prepare('SELECT id, invoice_memo_code FROM seller_billing_cycles WHERE id = ? LIMIT 1')
    .bind(cycleId)
    .first<{ id: string; invoice_memo_code: string }>();
  if (!cycle) return { matched: false, checked: true, message: 'Billing cycle invoice not found.' };

  const txRes = await fetchSepayRecentTransactions(plainToken, cfg.account_number, 30, env.fetchImpl);
  if (!txRes.success) {
    return { matched: false, checked: true, message: txRes.error || 'Error querying SePay API.' };
  }

  const compactTarget = cycle.invoice_memo_code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  for (const tx of txRes.transactions) {
    const rawContent = String(tx.content || '').toUpperCase();
    const compactContent = rawContent.replace(/[^A-Z0-9]/g, '');
    const amountIn = Math.round(Number(tx.transferAmount || 0));
    if (String(tx.transferType || 'in').toLowerCase() !== 'in' || amountIn <= 0 || !compactContent.includes(compactTarget)) {
      continue;
    }

    const candidateTxId = String(tx.id || `api_${Date.now()}`);
    const alreadySeenTx = await db
      .prepare('SELECT id FROM seller_sepay_transactions WHERE seller_id = ? AND sepay_tx_id = ? LIMIT 1')
      .bind(sellerId, candidateTxId)
      .first<{ id?: string }>()
      .catch(() => null);
    if (alreadySeenTx?.id) {
      continue;
    }

    const settled = await settleSubscriptionCycleFromSepay(
      db,
      env,
      cfg,
      {
        sellerId,
        sepayTxId: candidateTxId,
        gateway: String(tx.gateway || cfg.bank_name || 'SEPAY_API'),
        accountNumber: String(tx.accountNumber || cfg.account_number || ''),
        amount: amountIn,
        content: rawContent,
      },
      cycle.invoice_memo_code
    );
    if (settled.handled && settled.result.status === 'COMPLETED') {
      return { matched: true, checked: true, message: settled.result.message };
    }
  }

  return { matched: false, checked: true, message: 'No matching transaction found yet on SePay statement.' };
}

/**
 * Evaluates due dates, mints upcoming daily/cycle bills, enforces anti-false-cut verification,
 * and dispatches multi-channel cut alerts + HMAC Webhooks when overdue past grace_minutes.
 */
export async function evaluateAndSweepBillingState(
  db: D1Database,
  env: { MARKETPLACE_CODE_KEY?: string; TELEGRAM_BOT_TOKEN?: string; [k: string]: any },
  scope?: { sellerId?: string; buyerMemberId?: string; nowMs?: number }
): Promise<{
  sweptSubscriptions: number;
  createdCycles: number;
  remindedCycles: number;
  overdueCutAlertsSent: number;
  autoVerifiedByApi: number;
  skippedBecauseLocked?: boolean;
}> {
  await ensureBillingSchemaReady(db);
  const nowMs = scope?.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const isGlobalSweep = !scope?.sellerId && !scope?.buyerMemberId;
  const lockKey = isGlobalSweep
    ? 'global_billing_sweep'
    : scope?.sellerId && scope?.buyerMemberId
      ? `scoped_billing_sweep:${scope.sellerId}:${scope.buyerMemberId}`
      : scope?.sellerId
        ? `seller_billing_sweep:${scope.sellerId}`
        : `buyer_billing_sweep:${scope?.buyerMemberId}`;
  let activeLockToken = '';

  const lock = await acquireBillingSweepLock(db, lockKey, 55, nowMs);
  if (!lock.acquired) {
    return {
      sweptSubscriptions: 0,
      createdCycles: 0,
      remindedCycles: 0,
      overdueCutAlertsSent: 0,
      autoVerifiedByApi: 0,
      skippedBecauseLocked: true,
    };
  }
  activeLockToken = lock.ownerToken;

  try {
    // Re-check global lock AFTER acquiring scoped lock to avoid TOCTOU overlap
    // (finally block always releases activeLockToken if we yield to global sweep).
    if (isGlobalSweep) {
      try {
        const { releaseExpiredDiscordBotHolds } = await import('./seller_discord_bot_service');
        await releaseExpiredDiscordBotHolds(db);
      } catch {}
    }
    if (!isGlobalSweep) {
      let globalHeld: any = null;
      try {
        globalHeld = await db
          .prepare("SELECT 1 FROM billing_sweep_locks WHERE lock_key = 'global_billing_sweep' AND expires_at > ? LIMIT 1")
          .bind(nowIso)
          .first<any>();
      } catch (lockCheckErr: any) {
        if (!/no such table/i.test(String(lockCheckErr?.message || ''))) {
          throw lockCheckErr;
        }
        globalHeld = null;
      }
      if (globalHeld) {
        return {
          sweptSubscriptions: 0,
          createdCycles: 0,
          remindedCycles: 0,
          overdueCutAlertsSent: 0,
          autoVerifiedByApi: 0,
          skippedBecauseLocked: true,
        };
      }
    }

    // Conversely, when global sweep runs, skip any seller/buyer currently locked by an active scoped sweep
    const activeLockedSellers = new Set<string>();
    const activeLockedBuyers = new Set<string>();
    if (isGlobalSweep) {
      let scopedLocksRes: { results?: Array<{ lock_key: string }> } | null = null;
      try {
        scopedLocksRes = await db
          .prepare("SELECT lock_key FROM billing_sweep_locks WHERE lock_key != 'global_billing_sweep' AND expires_at > ?")
          .bind(nowIso)
          .all<{ lock_key: string }>();
      } catch (scopedLockErr: any) {
        if (!/no such table/i.test(String(scopedLockErr?.message || ''))) {
          throw scopedLockErr;
        }
        scopedLocksRes = { results: [] };
      }
      for (const row of scopedLocksRes?.results || []) {
        const lk = String(row.lock_key || '');
        if (lk.startsWith('seller_billing_sweep:')) {
          activeLockedSellers.add(lk.slice('seller_billing_sweep:'.length));
        } else if (lk.startsWith('buyer_billing_sweep:')) {
          activeLockedBuyers.add(lk.slice('buyer_billing_sweep:'.length));
        } else if (lk.startsWith('scoped_billing_sweep:')) {
          const rest = lk.slice('scoped_billing_sweep:'.length);
          const sepIdx = rest.indexOf(':');
          if (sepIdx > 0) activeLockedSellers.add(rest.slice(0, sepIdx));
        }
      }
    }

    const whereParts = [`status IN ('ACTIVE', 'EXPIRING_SOON')`];
    const binds: any[] = [];
    if (scope?.sellerId) {
      whereParts.push('seller_id = ?');
      binds.push(scope.sellerId);
    }
    if (scope?.buyerMemberId) {
      whereParts.push('buyer_member_id = ?');
      binds.push(scope.buyerMemberId);
    }

    const subsRes = await db
      .prepare(
        `SELECT * FROM seller_billing_subscriptions WHERE ${whereParts.join(' AND ')} ORDER BY next_due_at ASC LIMIT 100`
      )
      .bind(...binds)
      .all<any>();

    const subs = subsRes?.results || [];
    let createdCycles = 0;
    let remindedCycles = 0;
    let overdueCutAlertsSent = 0;
    let autoVerifiedByApi = 0;
    const checkedGatewaySellers = new Set<string>();

    for (const sub of subs) {
      if (isGlobalSweep && (activeLockedSellers.has(sub.seller_id) || activeLockedBuyers.has(sub.buyer_member_id))) {
        continue;
      }
      // 1. Check Direct SePay OR X402_DIRECT health for Shop (with cooldown)
      if (!checkedGatewaySellers.has(sub.seller_id)) {
        checkedGatewaySellers.add(sub.seller_id);
        const gwCheck = await requireSellerDirectBillingGatewayActive(db, sub.seller_id);
        if (!gwCheck.ok) {
          await dispatchBillingAlert(db, env, {
            sellerId: sub.seller_id,
            subscriptionId: sub.id,
            eventType: 'sepay_gateway_issue',
            webhookEventName: 'billing.sepay_gateway_issue',
            title: 'Recurring billing payment gateway alert',
            message: gwCheck.error || 'Direct SePay / X402_DIRECT gateway is not ready for automatic reconciliation.',
            payloadData: { reason: gwCheck.error || 'GATEWAY_INACTIVE' },
            fetchImpl: env.fetchImpl,
          }).catch(() => {});
        }
      }

      const latestCycle = await db
        .prepare('SELECT * FROM seller_billing_cycles WHERE subscription_id = ? ORDER BY cycle_no DESC LIMIT 1')
        .bind(sub.id)
        .first<any>();

      const subIntervalH = Math.max(1, Number(sub.interval_hours || 24));
      const remindLeadMs = Math.max(5, Number(sub.remind_before_minutes ?? (subIntervalH < 24 ? 15 : 120))) * 60 * 1000;
      const graceMs = resolveBillingGraceMinutes(sub.grace_minutes, sub.billing_mode, subIntervalH) * 60 * 1000;

      // 2. Ensure upcoming/current due cycle invoice exists (concurrency-safe via UNIQUE indexes)
      // Anchor exclusively from MAX(period_end) across all existing cycles + sub.current_period_end (never regress backward!)
      const maxCycleEndRow = await db
        .prepare('SELECT MAX(period_end) AS max_end FROM seller_billing_cycles WHERE subscription_id = ?')
        .bind(sub.id)
        .first<{ max_end?: string | null }>()
        .catch(() => null);
      let effectivePeriodEnd = sub.current_period_end || nowIso;
      let effectiveEndMs = Date.parse(effectivePeriodEnd);
      for (const cand of [maxCycleEndRow?.max_end, latestCycle?.period_end]) {
        if (!cand) continue;
        const candMs = Date.parse(cand);
        if (Number.isFinite(candMs) && (!Number.isFinite(effectiveEndMs) || candMs > effectiveEndMs)) {
          effectivePeriodEnd = cand;
          effectiveEndMs = candMs;
        }
      }
      const shouldMintNextCycle =
        sub.billing_mode === 'POSTPAID_DAILY'
          ? Number.isFinite(effectiveEndMs) && nowMs >= effectiveEndMs
          : Number.isFinite(effectiveEndMs) && nowMs >= effectiveEndMs - remindLeadMs;

      let activePendingCycle = latestCycle && latestCycle.status === 'PENDING' ? latestCycle : null;
      if (!activePendingCycle) {
        activePendingCycle = await db
          .prepare("SELECT * FROM seller_billing_cycles WHERE subscription_id = ? AND status = 'PENDING' ORDER BY cycle_no DESC LIMIT 1")
          .bind(sub.id)
          .first<any>();
      }

      if (!activePendingCycle && shouldMintNextCycle) {
        const nextNo = Number(latestCycle?.cycle_no || 0) + 1;
        const intervalH = Math.max(1, Number(sub.interval_hours || 24));
        const pStart = effectivePeriodEnd || nowIso;
        const pEnd = addHoursIso(pStart, intervalH);
        const newDueAt = sub.billing_mode === 'POSTPAID_DAILY' ? pEnd : pStart;
        const newCycId = generateId('cyc');
        const newMemo = generateCycleMemoCode();

        let inserted = false;
        try {
          await db
            .prepare(`
              INSERT INTO seller_billing_cycles (
                id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd,
                invoice_memo_code, period_start, period_end, due_at, status, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)
            `)
            .bind(
              newCycId,
              sub.id,
              sub.seller_id,
              sub.buyer_member_id,
              nextNo,
              Number(sub.unit_price_core || 0),
              newMemo,
              pStart,
              pEnd,
              newDueAt,
              nowIso,
              nowIso
            )
            .run();
          inserted = true;
        } catch (insertErr: any) {
          if (!isUniqueConstraintError(insertErr)) throw insertErr;
          activePendingCycle = await db
            .prepare("SELECT * FROM seller_billing_cycles WHERE subscription_id = ? AND status = 'PENDING' ORDER BY cycle_no DESC LIMIT 1")
            .bind(sub.id)
            .first<any>();
        }

        if (inserted) {
          if (sub.billing_mode === 'POSTPAID_DAILY') {
            await db
              .prepare(`
                UPDATE seller_billing_subscriptions
                SET current_period_start = ?, current_period_end = ?, next_due_at = ?, updated_at = ?
                WHERE id = ?
              `)
              .bind(pStart, pEnd, newDueAt, nowIso, sub.id)
              .run();
            sub.current_period_start = pStart;
            sub.current_period_end = pEnd;
            sub.next_due_at = newDueAt;
          }

          createdCycles++;
          activePendingCycle = await db
            .prepare('SELECT * FROM seller_billing_cycles WHERE id = ? LIMIT 1')
            .bind(newCycId)
            .first<any>();
        }
      }

      if (!activePendingCycle) continue;

      // 3. Reminder check before overdue cut
      const cycleDueMs = Date.parse(activePendingCycle.due_at || sub.next_due_at);
      if (!activePendingCycle.reminded_at && Number.isFinite(cycleDueMs) && nowMs >= cycleDueMs - remindLeadMs && nowMs < cycleDueMs + graceMs) {
        await db
          .prepare("UPDATE seller_billing_cycles SET reminded_at = ?, updated_at = ? WHERE id = ?")
          .bind(nowIso, nowIso, activePendingCycle.id)
          .run();
        await db
          .prepare("UPDATE seller_billing_subscriptions SET status = 'EXPIRING_SOON', updated_at = ? WHERE id = ? AND status = 'ACTIVE'")
          .bind(nowIso, sub.id)
          .run();

        remindedCycles++;
        await dispatchBillingAlert(db, env, {
          sellerId: sub.seller_id,
          subscriptionId: sub.id,
          cycleId: activePendingCycle.id,
          eventType: 'cycle_expiring_soon',
          webhookEventName: 'billing.cycle_due_soon',
          title: `Upcoming billing due for cycle #${activePendingCycle.cycle_no} (${activePendingCycle.invoice_memo_code})`,
          message: `Customer needs to transfer ${Number(activePendingCycle.amount_vnd || 0).toLocaleString('en-US')} VND for cycle #${activePendingCycle.cycle_no}. QR Memo: ${activePendingCycle.invoice_memo_code}.`,
          payloadData: {
            invoice_memo_code: activePendingCycle.invoice_memo_code,
            amount_due_vnd: Number(activePendingCycle.amount_vnd || 0),
            cycle_no: activePendingCycle.cycle_no,
            due_at: activePendingCycle.due_at,
            external_service_ref: sub.external_service_ref || null,
          },
          fetchImpl: env.fetchImpl,
        }).catch(() => {});
        continue;
      }

      // 4. Overdue past grace period -> Anti-False-Cut SePay API verify -> check postpaid_max_unpaid_cycles -> Cut Alert + Webhook
      if (Number.isFinite(cycleDueMs) && nowMs >= cycleDueMs + graceMs) {
        const apiVerify = await tryVerifyCycleViaSellerApiToken(db, env, sub.seller_id, activePendingCycle.id);
        if (apiVerify.matched) {
          autoVerifiedByApi++;
          continue;
        }

        const sellerSettings = await getSellerBillingAlertSettings(db, sub.seller_id);
        const maxUnpaidAllowed =
          sub.billing_mode === 'POSTPAID_DAILY' ? Math.max(1, Number(sellerSettings.postpaid_max_unpaid_cycles || 1)) : 1;

        const overdueRes: any = await db
          .prepare("UPDATE seller_billing_cycles SET status = 'OVERDUE', updated_at = ? WHERE id = ? AND status = 'PENDING'")
          .bind(nowIso, activePendingCycle.id)
          .run();
        if (Number(overdueRes?.meta?.changes ?? overdueRes?.changes ?? 0) !== 1) {
          // Cycle was concurrently settled (PAID) or cancelled during SePay API check -> abort cut!
          continue;
        }

        const unpaidRes = await db
          .prepare("SELECT COUNT(*) AS cnt FROM seller_billing_cycles WHERE subscription_id = ? AND status = 'OVERDUE'")
          .bind(sub.id)
          .first<{ cnt: number }>();
        const overdueCyclesCount = Number(unpaidRes?.cnt || 1);

        if (overdueCyclesCount < maxUnpaidAllowed) {
          await db
            .prepare("UPDATE seller_billing_subscriptions SET status = 'EXPIRING_SOON', updated_at = ? WHERE id = ? AND status IN ('ACTIVE', 'EXPIRING_SOON')")
            .bind(nowIso, sub.id)
            .run();
          await dispatchBillingAlert(db, env, {
            sellerId: sub.seller_id,
            subscriptionId: sub.id,
            cycleId: activePendingCycle.id,
            eventType: 'cycle_expiring_soon',
            webhookEventName: 'billing.cycle_due_soon',
            title: `Soft overdue for cycle #${activePendingCycle.cycle_no} (${overdueCyclesCount}/${maxUnpaidAllowed} allowed unpaid cycles)`,
            message: `Cycle #${activePendingCycle.cycle_no} (${activePendingCycle.invoice_memo_code}) is overdue. The shop allows up to ${maxUnpaidAllowed} unpaid postpaid cycle(s) before termination.`,
            payloadData: {
              invoice_memo_code: activePendingCycle.invoice_memo_code,
              amount_due_vnd: Number(activePendingCycle.amount_vnd || 0),
              cycle_no: activePendingCycle.cycle_no,
              overdue_cycles: overdueCyclesCount,
              max_unpaid_cycles: maxUnpaidAllowed,
              external_service_ref: sub.external_service_ref || null,
            },
            fetchImpl: env.fetchImpl,
          }).catch(() => {});
          continue;
        }

        await db
          .prepare("UPDATE seller_billing_cycles SET cut_alert_sent_at = ?, updated_at = ? WHERE id = ? AND status = 'OVERDUE'")
          .bind(nowIso, nowIso, activePendingCycle.id)
          .run();
        await db
          .prepare(`
            UPDATE seller_billing_subscriptions
            SET status = 'OVERDUE_CUT_REQUIRED',
                overdue_since = COALESCE(overdue_since, ?),
                updated_at = ?
            WHERE id = ? AND status IN ('ACTIVE', 'EXPIRING_SOON')
          `)
          .bind(nowIso, nowIso, sub.id)
          .run();

        if (sub.buyer_member_id) {
          await applyTrustScoreChange(db, {
            entityType: 'MEMBER',
            entityId: String(sub.buyer_member_id),
            delta: -12,
            reasonCode: 'BILLING_OVERDUE_CUT',
            reasonText: `Overdue payment for cycle #${activePendingCycle.cycle_no} (${activePendingCycle.invoice_memo_code}) — Service cut required`,
            counterpartyId: String(sub.seller_id || ''),
            refType: 'BILLING_CYCLE',
            refId: String(activePendingCycle.id),
            actorId: 'system_billing_sweep',
            idempotencyKey: `billing_overdue_cut:${activePendingCycle.id}`,
          }).catch((err) => logTrustHookFailure('billingOverdueCut', err, { cycleId: activePendingCycle.id, buyerId: sub.buyer_member_id }));
        }

        overdueCutAlertsSent++;
        await dispatchBillingAlert(db, env, {
          sellerId: sub.seller_id,
          subscriptionId: sub.id,
          cycleId: activePendingCycle.id,
          eventType: 'overdue_cut_required',
          webhookEventName: 'billing.cycle_overdue_cut_required',
          title: `CUT SERVICE NOW — Overdue cycle #${activePendingCycle.cycle_no}`,
          message: `Customer has not transferred ${Number(activePendingCycle.amount_vnd || 0).toLocaleString('en-US')} VND (${activePendingCycle.invoice_memo_code}) past due + ${sub.grace_minutes}m grace period. Shop system should terminate service immediately (original platform order remains intact).`,
          payloadData: {
            action: 'CUT_SERVICE',
            invoice_memo_code: activePendingCycle.invoice_memo_code,
            amount_due_vnd: Number(activePendingCycle.amount_vnd || 0),
            cycle_no: activePendingCycle.cycle_no,
            due_at: activePendingCycle.due_at,
            overdue_since: nowIso,
            buyer_member_id: sub.buyer_member_id,
            product_id: sub.product_id,
            origin_order_code: sub.origin_order_code || null,
            external_service_ref: sub.external_service_ref || null,
          },
          bypassCooldown: true,
          fetchImpl: env.fetchImpl,
        }).catch(() => {});

        if (subIntervalH < 24) {
          await dispatchSupplierFulfillmentWebhook(db, env as any, {
            sellerIds: [String(sub.seller_id)],
            orderId: String(sub.origin_order_id || sub.id),
            orderCode: String(sub.origin_order_code || activePendingCycle.invoice_memo_code),
            eventType: 'agent.revoke',
            payloadData: {
              subscription_id: sub.id,
              cycle_id: activePendingCycle.id,
              product_id: sub.product_id,
              buyer_member_id: sub.buyer_member_id,
              reason: 'LEASE_EXPIRED',
              expires_at: Math.floor(cycleDueMs / 1000),
              revoked_at: nowIso,
              external_service_ref: sub.external_service_ref || null,
            },
            fetchImpl: env.fetchImpl,
            skipDnsCheck: Boolean(env.fetchImpl),
          }).catch(() => {});
        }
      }
    }

    return {
      sweptSubscriptions: subs.length,
      createdCycles,
      remindedCycles,
      overdueCutAlertsSent,
      autoVerifiedByApi,
    };
  } finally {
    if (activeLockToken) {
      await releaseBillingSweepLock(db, lockKey, activeLockToken);
    }
  }
}

export async function getSellerBillingOverview(
  db: D1Database,
  env: { MARKETPLACE_CODE_KEY?: string; TELEGRAM_BOT_TOKEN?: string; [k: string]: any },
  sellerId: string
) {
  await ensureBillingSchemaReady(db);
  await evaluateAndSweepBillingState(db, env, { sellerId }).catch(() => {});

  const [subsRes, alertsRes, settings, sepayCfg, webhooksRes, unreadAlertsRow] = await Promise.all([
    db
      .prepare(`
        SELECT s.*, p.name AS product_name, p.cover_url AS product_cover_url,
               m.username AS buyer_username, m.display_name AS buyer_display_name, m.email AS buyer_email
        FROM seller_billing_subscriptions s
        LEFT JOIN seller_products p ON p.id = s.product_id
        LEFT JOIN members m ON m.id = s.buyer_member_id
        WHERE s.seller_id = ?
        ORDER BY
          CASE s.status
            WHEN 'OVERDUE_CUT_REQUIRED' THEN 0
            WHEN 'EXPIRING_SOON' THEN 1
            WHEN 'ACTIVE' THEN 2
            ELSE 3
          END,
          s.next_due_at ASC
        LIMIT 100
      `)
      .bind(sellerId)
      .all<any>(),
    db
      .prepare('SELECT * FROM seller_billing_alert_logs WHERE seller_id = ? ORDER BY created_at DESC LIMIT 40')
      .bind(sellerId)
      .all<any>(),
    getSellerBillingAlertSettings(db, sellerId),
    db
      .prepare('SELECT is_enabled, admin_locked, bank_name, account_number, account_holder, api_token_encrypted, webhook_key_hash FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
      .bind(sellerId)
      .first<any>(),
    db
      .prepare('SELECT id, name, webhook_url, events_json, is_active FROM supplier_fulfillment_webhooks WHERE seller_id = ? ORDER BY created_at DESC')
      .bind(sellerId)
      .all<any>(),
    db
      .prepare('SELECT COUNT(*) AS cnt FROM seller_billing_alert_logs WHERE seller_id = ? AND is_read = 0')
      .bind(sellerId)
      .first<{ cnt: number }>(),
  ]);

  const subs = subsRes?.results || [];
  const subIds = subs.map((s: any) => s.id);
  const cyclesBySub = new Map<string, any[]>();
  if (subIds.length > 0) {
    const placeholders = subIds.map(() => '?').join(', ');
    const cycRes = await db
      .prepare(
        `SELECT * FROM seller_billing_cycles WHERE subscription_id IN (${placeholders}) ORDER BY cycle_no DESC`
      )
      .bind(...subIds)
      .all<any>();
    for (const c of cycRes?.results || []) {
      const arr = cyclesBySub.get(c.subscription_id) || [];
      if (arr.length < 6) arr.push(c);
      cyclesBySub.set(c.subscription_id, arr);
    }
  }

  const enrichedSubs = subs.map((s: any) => {
    const cycles = cyclesBySub.get(s.id) || [];
    const latestCycle = cycles[0] || null;
    return {
      ...s,
      cycles,
      latest_cycle: latestCycle,
    };
  });

  const kpis = {
    activeCount: enrichedSubs.filter((s: any) => s.status === 'ACTIVE').length,
    expiringSoonCount: enrichedSubs.filter((s: any) => s.status === 'EXPIRING_SOON').length,
    overdueCutRequiredCount: enrichedSubs.filter((s: any) => s.status === 'OVERDUE_CUT_REQUIRED').length,
    confirmedCutCount: enrichedSubs.filter((s: any) => s.status === 'SHOP_CONFIRMED_CUT').length,
    unreadAlertsCount: Number(unreadAlertsRow?.cnt || 0),
  };

  const mappedWebhooks = (webhooksRes?.results || []).map((hk: any) => {
    let evs: string[] = ['order.paid'];
    try {
      const parsed = JSON.parse(hk.events_json || '["order.paid"]');
      if (Array.isArray(parsed) && parsed.length > 0) evs = parsed.map(String);
    } catch {}
    return {
      id: hk.id,
      name: hk.name,
      webhook_url: hk.webhook_url,
      is_active: hk.is_active,
      events: evs,
    };
  });

  return {
    subscriptions: enrichedSubs,
    alerts: alertsRes?.results || [],
    settings,
    webhooks: mappedWebhooks,
    sepay_status: {
      configured: Boolean(sepayCfg?.webhook_key_hash && sepayCfg?.account_number),
      is_enabled: Boolean(sepayCfg && Number(sepayCfg.is_enabled) === 1),
      admin_locked: Boolean(sepayCfg && Number(sepayCfg.admin_locked) === 1),
      has_api_token: Boolean(sepayCfg?.api_token_encrypted),
      bank_name: sepayCfg?.bank_name || '',
      account_number_masked: sepayCfg?.account_number ? maskSecretPrefix(sepayCfg.account_number) : '',
    },
    kpis,
  };
}

export async function getBuyerBillingSubscriptions(
  db: D1Database,
  env: { MARKETPLACE_CODE_KEY?: string; [k: string]: any },
  buyerMemberId: string
) {
  await ensureBillingSchemaReady(db);
  await evaluateAndSweepBillingState(db, env, { buyerMemberId }).catch(() => {});

  const subsRes = await db
    .prepare(`
      SELECT s.*, p.name AS product_name, p.cover_url AS product_cover_url,
             sh.name AS seller_name, sh.slug AS seller_slug,
             cfg.bank_name, cfg.account_number, cfg.account_holder
      FROM seller_billing_subscriptions s
      LEFT JOIN seller_products p ON p.id = s.product_id
      LEFT JOIN sellers sh ON sh.id = s.seller_id
      LEFT JOIN seller_sepay_configs cfg ON cfg.seller_id = s.seller_id
      WHERE s.buyer_member_id = ?
      ORDER BY s.updated_at DESC
      LIMIT 50
    `)
    .bind(buyerMemberId)
    .all<any>();

  const subs = subsRes?.results || [];
  const enriched = [];
  for (const s of subs) {
    const cycRes = await db
      .prepare('SELECT * FROM seller_billing_cycles WHERE subscription_id = ? ORDER BY cycle_no DESC LIMIT 5')
      .bind(s.id)
      .all<any>();
    const cycles = (cycRes?.results || []).map((c: any) => ({
      ...c,
      qr_url:
        c.status !== 'PAID' && s.bank_name && s.account_number
          ? buildSepayQrUrl({
              bankName: s.bank_name,
              accountNumber: s.account_number,
              accountHolder: s.account_holder || s.seller_name || '',
              amount: Number(c.amount_vnd || 0),
              description: c.invoice_memo_code,
            })
          : null,
    }));
    enriched.push({
      ...s,
      cycles,
      current_cycle: cycles[0] || null,
    });
  }

  return enriched;
}

export async function acknowledgeShopCut(
  db: D1Database,
  sellerId: string,
  subscriptionId: string,
  note?: string
): Promise<{ ok: boolean; httpStatus?: number; code?: string; error?: string }> {
  await ensureBillingSchemaReady(db);
  const existing = await db
    .prepare('SELECT id, seller_id, status FROM seller_billing_subscriptions WHERE id = ? AND seller_id = ? LIMIT 1')
    .bind(subscriptionId, sellerId)
    .first<any>();

  if (!existing) {
    return {
      ok: false,
      httpStatus: 404,
      code: 'NOT_FOUND',
      error: 'Subscription contract not found for this shop.',
    };
  }

  const currentStatus = String(existing.status || '').toUpperCase();
  if (currentStatus !== 'OVERDUE_CUT_REQUIRED') {
    return {
      ok: false,
      httpStatus: 409,
      code: 'INVALID_STATUS_FOR_ACK_CUT',
      error: `Service termination can only be confirmed when subscription status is OVERDUE_CUT_REQUIRED (current: ${currentStatus}).`,
    };
  }

  const nowIso = new Date().toISOString();
  const res: any = await db
    .prepare(`
      UPDATE seller_billing_subscriptions
      SET status = 'SHOP_CONFIRMED_CUT',
          shop_cut_acknowledged_at = ?,
          shop_note = COALESCE(?, shop_note),
          updated_at = ?
      WHERE id = ? AND seller_id = ? AND status = 'OVERDUE_CUT_REQUIRED'
    `)
    .bind(nowIso, note ? note.trim() : null, nowIso, subscriptionId, sellerId)
    .run();

  if (Number(res?.meta?.changes ?? res?.changes ?? 0) === 0) {
    return {
      ok: false,
      httpStatus: 409,
      code: 'INVALID_STATUS_FOR_ACK_CUT',
      error: 'Subscription status changed concurrently; cannot confirm service termination.',
    };
  }
  return { ok: true };
}

export async function verifyCycleWithSepayApi(
  db: D1Database,
  env: { MARKETPLACE_CODE_KEY?: string; TELEGRAM_BOT_TOKEN?: string; [k: string]: any },
  params: { cycleId?: string; subscriptionId?: string; sellerId?: string; buyerMemberId?: string }
): Promise<{ ok: boolean; matched: boolean; checked: boolean; message: string }> {
  await ensureBillingSchemaReady(db);
  const whereParts: string[] = [];
  const binds: any[] = [];
  if (params.cycleId) {
    whereParts.push('id = ?');
    binds.push(params.cycleId);
  }
  if (params.subscriptionId) {
    whereParts.push('subscription_id = ?');
    binds.push(params.subscriptionId);
  }
  if (params.sellerId) {
    whereParts.push('seller_id = ?');
    binds.push(params.sellerId);
  }
  if (params.buyerMemberId) {
    whereParts.push('buyer_member_id = ?');
    binds.push(params.buyerMemberId);
  }

  if (whereParts.length === 0) {
    return { ok: false, matched: false, checked: false, message: 'Missing billing cycle parameter.' };
  }

  const cyc = await db
    .prepare(
      `SELECT id, seller_id, status FROM seller_billing_cycles
       WHERE ${whereParts.join(' AND ')}
       ORDER BY cycle_no DESC LIMIT 1`
    )
    .bind(...binds)
    .first<{ id: string; seller_id: string; status: string }>();

  if (!cyc) {
    return { ok: false, matched: false, checked: false, message: 'Billing cycle to verify was not found.' };
  }
  if (cyc.status === 'PAID') {
    return { ok: true, matched: true, checked: false, message: 'Billing cycle has already been confirmed as paid.' };
  }

  const res = await tryVerifyCycleViaSellerApiToken(db, env, cyc.seller_id, cyc.id);
  return { ok: true, matched: res.matched, checked: res.checked, message: res.message };
}

/**
 * Safely resumes a PAUSED or CUT billing subscription without granting free cycle extensions to ACTIVE ones.
 */
export async function resumeSellerBillingSubscription(
  db: D1Database,
  sellerId: string,
  subscriptionId: string
): Promise<{ ok: boolean; httpStatus: number; code?: string; error?: string; status?: string; next_due_at?: string }> {
  await ensureBillingSchemaReady(db);
  const sub = await db
    .prepare(
      'SELECT id, seller_id, billing_mode, interval_hours, status, current_period_start, current_period_end, next_due_at FROM seller_billing_subscriptions WHERE id = ? AND seller_id = ? LIMIT 1'
    )
    .bind(subscriptionId, sellerId)
    .first<any>();

  if (!sub) {
    return { ok: false, httpStatus: 404, code: 'NOT_FOUND', error: 'Subscription not found.' };
  }

  const curStatus = String(sub.status || '').toUpperCase();
  if (curStatus === 'ACTIVE' || curStatus === 'EXPIRING_SOON') {
    return {
      ok: false,
      httpStatus: 409,
      code: 'ALREADY_ACTIVE',
      error: 'Subscription is already active and cannot be extended for free via reactivation.',
    };
  }
  if (curStatus === 'CANCELLED') {
    return {
      ok: false,
      httpStatus: 409,
      code: 'ALREADY_CANCELLED',
      error: 'Cancelled subscription cannot be reopened directly.',
    };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const intervalH = Math.max(1, Number(sub.interval_hours || 24));

  await db
    .prepare("UPDATE seller_billing_cycles SET status = 'WAIVED', updated_at = ? WHERE subscription_id = ? AND status = 'OVERDUE'")
    .bind(nowIso, sub.id)
    .run();

  const pendingCycle = await db
    .prepare("SELECT id, period_start, period_end, due_at FROM seller_billing_cycles WHERE subscription_id = ? AND status = 'PENDING' ORDER BY cycle_no DESC LIMIT 1")
    .bind(sub.id)
    .first<any>();

  let nextPeriodStart = sub.current_period_start || nowIso;
  let nextPeriodEnd = sub.current_period_end || addHoursIso(nowIso, intervalH);
  let nextDueAt = sub.next_due_at;

  const pendingDueMs = pendingCycle ? Date.parse(pendingCycle.due_at || '') : NaN;
  const existingDueMs = Date.parse(sub.next_due_at || '');

  if (pendingCycle && Number.isFinite(pendingDueMs) && pendingDueMs > nowMs) {
    nextPeriodStart = pendingCycle.period_start;
    nextPeriodEnd = pendingCycle.period_end;
    nextDueAt = pendingCycle.due_at;
  } else if (curStatus === 'PAUSED' && Number.isFinite(existingDueMs) && existingDueMs > nowMs) {
    nextDueAt = sub.next_due_at;
  } else {
    if (pendingCycle) {
      await db
        .prepare("UPDATE seller_billing_cycles SET status = 'WAIVED', updated_at = ? WHERE id = ? AND status = 'PENDING'")
        .bind(nowIso, pendingCycle.id)
        .run();
    }
    nextPeriodStart = nowIso;
    nextPeriodEnd = addHoursIso(nowIso, intervalH);
    nextDueAt = nextPeriodEnd;
  }

  await db
    .prepare(`
      UPDATE seller_billing_subscriptions
      SET status = 'ACTIVE',
          current_period_start = ?,
          current_period_end = ?,
          next_due_at = ?,
          overdue_since = NULL,
          shop_cut_acknowledged_at = NULL,
          updated_at = ?
      WHERE id = ? AND seller_id = ?
    `)
    .bind(nextPeriodStart, nextPeriodEnd, nextDueAt, nowIso, sub.id, sellerId)
    .run();

  return { ok: true, httpStatus: 200, status: 'ACTIVE', next_due_at: nextDueAt };
}

/**
 * Allows the authenticated buyer to pre-create (idempotently) the next billing cycle QR invoice
 * when the current latest cycle is already PAID and the subscription is ACTIVE / EXPIRING_SOON.
 */
export async function createManualNextCycleForSubscription(
  db: D1Database,
  subscriptionId: string,
  buyerMemberId: string
): Promise<{ ok: boolean; cycle?: any; created?: boolean; error?: string }> {
  await ensureBillingSchemaReady(db);
  const sub = await db
    .prepare(`
      SELECT s.*, cfg.bank_name, cfg.account_number, cfg.account_holder, sh.name AS seller_name
      FROM seller_billing_subscriptions s
      LEFT JOIN seller_sepay_configs cfg ON cfg.seller_id = s.seller_id
      LEFT JOIN sellers sh ON sh.id = s.seller_id
      WHERE s.id = ? AND s.buyer_member_id = ?
      LIMIT 1
    `)
    .bind(subscriptionId, buyerMemberId)
    .first<any>();

  if (!sub) {
    return { ok: false, error: 'Recurring service contract not found.' };
  }

  const latestCycle = await db
    .prepare('SELECT * FROM seller_billing_cycles WHERE subscription_id = ? ORDER BY cycle_no DESC LIMIT 1')
    .bind(sub.id)
    .first<any>();

  const attachQr = (cyc: any) => ({
    ...cyc,
    qr_url:
      cyc.status !== 'PAID' && sub.bank_name && sub.account_number
        ? buildSepayQrUrl({
            bankName: sub.bank_name,
            accountNumber: sub.account_number,
            accountHolder: sub.account_holder || sub.seller_name || '',
            amount: Number(cyc.amount_vnd || 0),
            description: cyc.invoice_memo_code,
          })
        : null,
  });

  if (latestCycle && latestCycle.status !== 'PAID' && latestCycle.status !== 'WAIVED') {
    return { ok: true, created: false, cycle: attachQr(latestCycle) };
  }

  if (sub.status === 'CANCELLED' || sub.status === 'PAUSED') {
    return { ok: false, error: 'Service contract is paused or cancelled.' };
  }

  const existingPending = await db
    .prepare("SELECT * FROM seller_billing_cycles WHERE subscription_id = ? AND status = 'PENDING' ORDER BY cycle_no DESC LIMIT 1")
    .bind(sub.id)
    .first<any>();
  if (existingPending) {
    return { ok: true, created: false, cycle: attachQr(existingPending) };
  }

  const nowIso = new Date().toISOString();
  const nextNo = Number(latestCycle?.cycle_no || 0) + 1;
  const intervalH = Math.max(1, Number(sub.interval_hours || 24));
  const pStart = latestCycle?.period_end || sub.current_period_end || nowIso;
  const pEnd = addHoursIso(pStart, intervalH);
  const newDueAt = sub.billing_mode === 'POSTPAID_DAILY' ? pEnd : pStart;
  const newCycId = generateId('cyc');
  const newMemo = generateCycleMemoCode();

  try {
    await db
      .prepare(`
        INSERT INTO seller_billing_cycles (
          id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd,
          invoice_memo_code, period_start, period_end, due_at, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)
      `)
      .bind(
        newCycId,
        sub.id,
        sub.seller_id,
        sub.buyer_member_id,
        nextNo,
        Number(sub.unit_price_core || 0),
        newMemo,
        pStart,
        pEnd,
        newDueAt,
        nowIso,
        nowIso
      )
      .run();
  } catch (insertErr: any) {
    if (!isUniqueConstraintError(insertErr)) throw insertErr;
    const concurrentCycle = await db
      .prepare("SELECT * FROM seller_billing_cycles WHERE subscription_id = ? AND status IN ('PENDING', 'OVERDUE') ORDER BY cycle_no DESC LIMIT 1")
      .bind(sub.id)
      .first<any>();
    if (concurrentCycle) {
      return { ok: true, created: false, cycle: attachQr(concurrentCycle) };
    }
    throw insertErr;
  }

  if (sub.billing_mode === 'POSTPAID_DAILY') {
    await db
      .prepare('UPDATE seller_billing_subscriptions SET current_period_start = ?, current_period_end = ?, next_due_at = ?, updated_at = ? WHERE id = ?')
      .bind(pStart, pEnd, newDueAt, nowIso, sub.id)
      .run();
  }

  const createdRow = await db.prepare('SELECT * FROM seller_billing_cycles WHERE id = ? LIMIT 1').bind(newCycId).first<any>();
  return { ok: true, created: true, cycle: attachQr(createdRow) };
}

/**
 * Shared validator for product daily/cycle billing settings (POST & PUT seller/products).
 */
export async function validateProductBillingConfig(
  db: D1Database,
  sellerId: string,
  body: any,
  fallbackPriceCore: number,
  existing?: any
): Promise<{
  ok: boolean;
  error?: string;
  code?: string;
  values?: {
    billing_mode: ProductBillingMode;
    billing_interval_hours: number;
    billing_unit_price_core: number | null;
    billing_deposit_core: number;
    billing_grace_minutes: number;
  };
}> {
  const mode = normalizeProductBillingMode(
    body.billing_mode !== undefined ? body.billing_mode : existing?.billing_mode
  );
  const rawHours =
    body.billing_interval_hours !== undefined ? body.billing_interval_hours : existing?.billing_interval_hours ?? 24;
  const intervalHours = Math.max(1, Math.min(8760, Math.round(Number(rawHours || 24))));
  const rawUnitPrice =
    body.billing_unit_price_core !== undefined
      ? body.billing_unit_price_core
      : existing?.billing_unit_price_core;
  const unitPrice =
    rawUnitPrice !== null && rawUnitPrice !== undefined && rawUnitPrice !== ''
      ? Math.max(1000, Math.round(Number(rawUnitPrice)))
      : null;
  const rawDeposit =
    body.billing_deposit_core !== undefined ? body.billing_deposit_core : existing?.billing_deposit_core ?? 0;
  const depositCore = Math.max(0, Math.round(Number(rawDeposit || 0)));
  const rawGrace =
    body.billing_grace_minutes !== undefined ? body.billing_grace_minutes : existing?.billing_grace_minutes ?? 60;
  const graceMinutes = resolveBillingGraceMinutes(rawGrace, mode, intervalHours);

  if (mode !== 'ONE_TIME') {
    if (mode === 'POSTPAID_DAILY' && intervalHours < 24) {
      return {
        ok: false,
        error: 'Hourly rental plans (< 24 hours) only support PREPAID_CYCLE mode (POSTPAID_DAILY is forbidden).',
        code: 'POSTPAID_FORBIDDEN_UNDER_24H',
      };
    }
    if (intervalHours < 24) {
      const resolvedDelivery = String(
        body.delivery_mode || body.fulfillment_mode || existing?.delivery_mode || existing?.fulfillment_mode || ''
      )
        .trim()
        .toUpperCase();
      if (resolvedDelivery !== 'WEBHOOK' && resolvedDelivery !== 'REMOTE_MCP') {
        return {
          ok: false,
          error:
            'Hourly digital rentals (< 24 hours) require delivery_mode = WEBHOOK or REMOTE_MCP (static INVENTORY is forbidden).',
          code: 'HOURLY_BILLING_REQUIRES_WEBHOOK_OR_REMOTE_MCP',
        };
      }
    }
    const check = await requireSellerDirectBillingGatewayActive(db, sellerId);
    if (!check.ok) {
      return { ok: false, error: check.error, code: 'DIRECT_SEPAY_REQUIRED_FOR_DAILY_BILLING' };
    }
    if ((unitPrice ?? fallbackPriceCore) < 1000) {
      return { ok: false, error: 'Minimum daily / cycle billing price is 1,000 VND.', code: 'INVALID_BILLING_PRICE' };
    }
    await ensureDefaultShopWebhooksSubscribedToBilling(db, sellerId).catch(() => {});
  }

  return {
    ok: true,
    values: {
      billing_mode: mode,
      billing_interval_hours: intervalHours,
      billing_unit_price_core: unitPrice,
      billing_deposit_core: depositCore,
      billing_grace_minutes: graceMinutes,
    },
  };
}

/**
 * Shared order-to-subscription bridge invoked once initial order settlement completes.
 */
export async function enrollPaidOrderIntoDailyBillingIfApplicable(
  db: D1Database,
  order: {
    id: string;
    order_code?: string;
    seller_id: string;
    buyer_member_id: string;
    product_id: string;
    price_core?: number;
  },
  sepayTxId?: string | null
): Promise<void> {
  if (!order?.product_id || !order?.seller_id || !order?.buyer_member_id) return;
  const prod = await db
    .prepare(
      'SELECT billing_mode, billing_interval_hours, billing_unit_price_core, billing_deposit_core, billing_grace_minutes, price_core FROM seller_products WHERE id = ? LIMIT 1'
    )
    .bind(order.product_id)
    .first<any>()
    .catch(() => null);
  const mode = normalizeProductBillingMode(prod?.billing_mode);
  if (mode === 'ONE_TIME') return;

  await createOrActivateBillingSubscriptionFromOrder(db, {
    sellerId: order.seller_id,
    buyerMemberId: order.buyer_member_id,
    productId: order.product_id,
    originOrderId: order.id,
    originOrderCode: order.order_code || order.id,
    billingMode: mode,
    intervalHours: Number(prod?.billing_interval_hours || 24),
    unitPriceCore: Number(prod?.billing_unit_price_core || prod?.price_core || order.price_core || 0),
    depositCore: Number(prod?.billing_deposit_core || 0),
    graceMinutes: resolveBillingGraceMinutes(
      prod?.billing_grace_minutes,
      mode,
      Number(prod?.billing_interval_hours || 24)
    ),
    initialPeriodPaid: true,
    sepayTxId: sepayTxId || null,
  });
}

/**
 * Platform-wide daily/cycle billing overview for Admin Console (#/seller-sepay).
 * Never exposes encrypted tokens; returns selective columns & aggregate KPIs.
 */
export async function getAdminBillingOverview(
  db: D1Database,
  options?: { status?: string; eventType?: string; sellerId?: string; q?: string; limit?: number }
): Promise<{
  kpi: {
    totalSubscriptions: number;
    activeCount: number;
    expiringSoonCount: number;
    overdueCutRequiredCount: number;
    confirmedCutCount: number;
    pausedCount: number;
    cancelledCount: number;
    paidCyclesCount: number;
    paidRevenueVnd: number;
    failedAlertsCount: number;
  };
  subscriptions: any[];
  alerts: any[];
}> {
  await ensureBillingSchemaReady(db);
  const limit = Math.min(200, Math.max(20, Number(options?.limit || 100)));
  const statusFilter = String(options?.status || 'all').trim().toUpperCase();
  const eventFilter = String(options?.eventType || 'all').trim();
  const sellerFilter = String(options?.sellerId || '').trim();
  const searchClean = String(options?.q || '').trim().toLowerCase();

  const subWhere: string[] = [];
  const subBinds: any[] = [];
  if (statusFilter && statusFilter !== 'ALL') {
    subWhere.push('s.status = ?');
    subBinds.push(statusFilter);
  }
  if (sellerFilter) {
    subWhere.push('s.seller_id = ?');
    subBinds.push(sellerFilter);
  }
  if (searchClean) {
    const like = `%${searchClean}%`;
    subWhere.push(`(
      LOWER(COALESCE(sh.name, '')) LIKE ? OR
      LOWER(COALESCE(p.name, '')) LIKE ? OR
      LOWER(COALESCE(m.username, '')) LIKE ? OR
      LOWER(COALESCE(m.email, '')) LIKE ? OR
      LOWER(COALESCE(s.origin_order_code, '')) LIKE ? OR
      LOWER(s.id) LIKE ? OR
      EXISTS (
        SELECT 1 FROM seller_billing_cycles sc_q
        WHERE sc_q.subscription_id = s.id AND LOWER(sc_q.invoice_memo_code) LIKE ?
      )
    )`);
    subBinds.push(like, like, like, like, like, like, like);
  }
  const subWhereSql = subWhere.length > 0 ? `WHERE ${subWhere.join(' AND ')}` : '';

  const alertWhere: string[] = [];
  const alertBinds: any[] = [];
  if (eventFilter && eventFilter !== 'all') {
    alertWhere.push('l.event_type = ?');
    alertBinds.push(eventFilter);
  }
  if (sellerFilter) {
    alertWhere.push('l.seller_id = ?');
    alertBinds.push(sellerFilter);
  }
  const alertWhereSql = alertWhere.length > 0 ? `WHERE ${alertWhere.join(' AND ')}` : '';

  const [kpiSubRow, kpiCycleRow, kpiAlertRow, subsRes, alertsRes] = await Promise.all([
    db
      .prepare(`
        SELECT
          COUNT(*) AS total_subscriptions,
          SUM(CASE WHEN status = 'ACTIVE' THEN 1 ELSE 0 END) AS active_count,
          SUM(CASE WHEN status = 'EXPIRING_SOON' THEN 1 ELSE 0 END) AS expiring_soon_count,
          SUM(CASE WHEN status = 'OVERDUE_CUT_REQUIRED' THEN 1 ELSE 0 END) AS overdue_cut_count,
          SUM(CASE WHEN status = 'SHOP_CONFIRMED_CUT' THEN 1 ELSE 0 END) AS confirmed_cut_count,
          SUM(CASE WHEN status = 'PAUSED' THEN 1 ELSE 0 END) AS paused_count,
          SUM(CASE WHEN status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled_count
        FROM seller_billing_subscriptions
      `)
      .first<any>(),
    db
      .prepare(`
        SELECT
          COUNT(*) AS paid_cycles_count,
          COALESCE(SUM(amount_vnd), 0) AS paid_revenue_vnd
        FROM seller_billing_cycles
        WHERE status = 'PAID'
      `)
      .first<any>(),
    db
      .prepare(`
        SELECT COUNT(*) AS failed_alerts_count
        FROM seller_billing_alert_logs
        WHERE delivery_status = 'FAILED'
      `)
      .first<any>(),
    db
      .prepare(`
        SELECT s.*, sh.name AS seller_name, sh.slug AS seller_slug,
               p.name AS product_name,
               m.username AS buyer_username, m.display_name AS buyer_display_name, m.email AS buyer_email
        FROM seller_billing_subscriptions s
        LEFT JOIN sellers sh ON sh.id = s.seller_id
        LEFT JOIN seller_products p ON p.id = s.product_id
        LEFT JOIN members m ON m.id = s.buyer_member_id
        ${subWhereSql}
        ORDER BY
          CASE s.status
            WHEN 'OVERDUE_CUT_REQUIRED' THEN 0
            WHEN 'EXPIRING_SOON' THEN 1
            WHEN 'ACTIVE' THEN 2
            WHEN 'SHOP_CONFIRMED_CUT' THEN 3
            WHEN 'PAUSED' THEN 4
            ELSE 5
          END,
          s.next_due_at ASC
        LIMIT ?
      `)
      .bind(...subBinds, limit)
      .all<any>(),
    db
      .prepare(`
        SELECT l.id, l.seller_id, l.subscription_id, l.cycle_id, l.event_type, l.channel,
               l.delivery_status, l.title, l.message, l.error_message, l.is_read, l.created_at,
               sh.name AS seller_name, sh.slug AS seller_slug
        FROM seller_billing_alert_logs l
        LEFT JOIN sellers sh ON sh.id = l.seller_id
        ${alertWhereSql}
        ORDER BY l.created_at DESC
        LIMIT 80
      `)
      .bind(...alertBinds)
      .all<any>(),
  ]);

  const subs = subsRes?.results || [];
  const subIds = subs.map((s: any) => s.id);
  const latestCycleMap = new Map<string, any>();
  if (subIds.length > 0) {
    const placeholders = subIds.map(() => '?').join(', ');
    const cycRes = await db
      .prepare(
        `SELECT id, subscription_id, cycle_no, amount_vnd, invoice_memo_code, due_at, status, paid_at
         FROM seller_billing_cycles
         WHERE subscription_id IN (${placeholders})
         ORDER BY cycle_no DESC`
      )
      .bind(...subIds)
      .all<any>();
    for (const c of cycRes?.results || []) {
      if (!latestCycleMap.has(c.subscription_id)) {
        latestCycleMap.set(c.subscription_id, c);
      }
    }
  }

  return {
    kpi: {
      totalSubscriptions: Number(kpiSubRow?.total_subscriptions || 0),
      activeCount: Number(kpiSubRow?.active_count || 0),
      expiringSoonCount: Number(kpiSubRow?.expiring_soon_count || 0),
      overdueCutRequiredCount: Number(kpiSubRow?.overdue_cut_count || 0),
      confirmedCutCount: Number(kpiSubRow?.confirmed_cut_count || 0),
      pausedCount: Number(kpiSubRow?.paused_count || 0),
      cancelledCount: Number(kpiSubRow?.cancelled_count || 0),
      paidCyclesCount: Number(kpiCycleRow?.paid_cycles_count || 0),
      paidRevenueVnd: Number(kpiCycleRow?.paid_revenue_vnd || 0),
      failedAlertsCount: Number(kpiAlertRow?.failed_alerts_count || 0),
    },
    subscriptions: subs.map((s: any) => ({
      ...s,
      latest_cycle: latestCycleMap.get(s.id) || null,
    })),
    alerts: alertsRes?.results || [],
  };
}

/**
 * Allows Admin/Owner with SELLER_SEPAY_MANAGE scope to pause, resume, or cancel a billing subscription
 * without altering original seller_orders or hiding vault data.
 */
export async function adminSetBillingSubscriptionStatus(
  db: D1Database,
  subscriptionId: string,
  nextStatus: 'ACTIVE' | 'PAUSED' | 'CANCELLED',
  note?: string
): Promise<{ ok: boolean; httpStatus?: number; code?: string; subscription?: any; error?: string }> {
  await ensureBillingSchemaReady(db);
  const existing = await db
    .prepare('SELECT id, seller_id, interval_hours, billing_mode, status, current_period_end, next_due_at FROM seller_billing_subscriptions WHERE id = ? LIMIT 1')
    .bind(subscriptionId)
    .first<any>();

  if (!existing) {
    return { ok: false, httpStatus: 404, code: 'NOT_FOUND', error: 'Daily billing subscription contract not found.' };
  }

  const currentStatus = String(existing.status || '').toUpperCase();
  if (currentStatus === 'CANCELLED') {
    return {
      ok: false,
      httpStatus: 409,
      code: 'ALREADY_CANCELLED',
      error: 'CANCELLED is a terminal subscription state and cannot be reopened or transitioned.',
    };
  }

  const allowedTransitions: Record<string, Set<'ACTIVE' | 'PAUSED' | 'CANCELLED'>> = {
    ACTIVE: new Set(['PAUSED', 'CANCELLED']),
    EXPIRING_SOON: new Set(['PAUSED', 'CANCELLED']),
    OVERDUE_CUT_REQUIRED: new Set(['PAUSED', 'CANCELLED']),
    SHOP_CONFIRMED_CUT: new Set(['PAUSED', 'CANCELLED']),
    PAUSED: new Set(['ACTIVE', 'CANCELLED']),
  };

  if (!allowedTransitions[currentStatus]?.has(nextStatus)) {
    return {
      ok: false,
      httpStatus: 409,
      code: 'INVALID_STATUS_TRANSITION',
      error: `Subscription transition from ${currentStatus} to ${nextStatus} is not allowed.`,
    };
  }

  const nowIso = new Date().toISOString();
  const cleanNote = String(note || '').trim().slice(0, 400);

  if (nextStatus === 'ACTIVE') {
    const existingDueMs = Date.parse(existing.next_due_at || '');
    const existingPeriodEndMs = Date.parse(existing.current_period_end || '');
    const intervalH = Math.max(1, Number(existing.interval_hours || 24));
    const isPostpaid = String(existing.billing_mode || '').toUpperCase() === 'POSTPAID_DAILY';
    const nextEnd =
      Number.isFinite(existingDueMs) && existingDueMs > Date.now()
        ? existing.next_due_at
        : addHoursIso(nowIso, intervalH);
    const reactivatedPeriodEnd = isPostpaid
      ? Number.isFinite(existingPeriodEndMs) && existingPeriodEndMs > Date.now()
        ? existing.current_period_end
        : nowIso
      : Number.isFinite(existingPeriodEndMs) && existingPeriodEndMs > Date.parse(nextEnd)
        ? existing.current_period_end
        : nextEnd;

    await db.batch([
      db
        .prepare(`
          UPDATE seller_billing_cycles
          SET status = 'WAIVED', updated_at = ?
          WHERE subscription_id = ?
            AND (status = 'OVERDUE' OR (status = 'PENDING' AND due_at <= ?))
        `)
        .bind(nowIso, subscriptionId, nowIso),
      db
        .prepare(`
          UPDATE seller_billing_subscriptions
          SET status = 'ACTIVE',
              current_period_end = ?,
              next_due_at = ?,
              overdue_since = NULL,
              shop_cut_acknowledged_at = NULL,
              shop_note = COALESCE(NULLIF(?, ''), shop_note),
              updated_at = ?
          WHERE id = ? AND status = 'PAUSED'
        `)
        .bind(reactivatedPeriodEnd, nextEnd, cleanNote, nowIso, subscriptionId),
    ]);
  } else {
    await db
      .prepare(`
        UPDATE seller_billing_subscriptions
        SET status = ?,
            shop_note = COALESCE(NULLIF(?, ''), shop_note),
            updated_at = ?
        WHERE id = ? AND status = ?
      `)
      .bind(nextStatus, cleanNote, nowIso, subscriptionId, currentStatus)
      .run();
  }

  const updated = await db
    .prepare('SELECT * FROM seller_billing_subscriptions WHERE id = ? LIMIT 1')
    .bind(subscriptionId)
    .first<any>();

  return { ok: true, subscription: updated };
}
