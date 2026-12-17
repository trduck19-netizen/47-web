/**
 * Seller Telegram Bot Traditional Direct In-Chat Checkout Wizard (PLAN-07)
 *
 * Manages D1-backed checkout sessions in `seller_telegram_checkout_sessions` (TTL 15m):
 *   Steps: VARIANT -> QTY -> NOTE -> ADDRESS -> VOUCHER -> PAYMENT -> AWAIT_SLIP
 *
 * Security & Concurrency Guardrails:
 * - Every emitted callback_data is strictly <= 64 bytes UTF-8 (< 32B short keys).
 * - Hard cap <= 3 concurrent PENDING_PAYMENT orders per (seller_id, telegram_user_id).
 * - Live price, variant, stock, and shop voucher are ALWAYS recomputed from D1 at final
 *   order creation inside an atomic db.batch() bracketed by entry/exit invariant guards.
 * - Thai Slip OCR photo download enforces <= 1 MiB (Audit Fix #6), 5s timeout, strict
 *   https://api.telegram.org/file/bot<token>/... URL validation, THB currency guard, and
 *   timestamp guard (>= created_at - 120s) BEFORE burning transRef in THAI_SLIP_OCR.
 */

import {
  decryptCode,
  getMarketplaceConfig,
  readPlatformWalletEnabledStrict,
  recordLedgerTransaction,
} from './marketplace_service';
import { checkAndExpireSellerOrdersD1, logAdminAudit } from './d1_service';
import {
  SellerSepayConfigRow,
  buildSepayQrUrl,
  evaluateSellerQrEligibility,
  generateShopQrGroupCode,
} from './seller_sepay_service';
import {
  SellerMomoConfigRow,
  createMomoPaymentSession,
  evaluateSellerMomoEligibility,
} from './seller_momo_service';
import {
  SellerCryptoConfigRow,
  createCryptoPaymentSession,
  evaluateSellerCryptoEligibility,
  normalizeCryptoProvider,
  parseAcceptedCurrencies,
} from './seller_crypto_service';
import {
  SellerAlipayConfigRow,
  createAlipayPaymentSession,
  evaluateSellerAlipayEligibility,
  normalizeAlipayProviderMode,
  normalizeAlipaySettlementCurrency,
} from './seller_alipay_service';
import {
  SellerQrGatewayRow,
  SellerQrPaymentIntentRow,
  createOrReuseUniversalQrIntent,
  decryptGatewayCredentialsJson,
  recordUniversalQrEventAtomic,
  resolveUniversalQrEventNamespace,
  resolveUniversalQrWebhookSlug,
  settleUniversalQrIntentAtomic,
  verifyThaiSlipReceiver,
  verifyThaiSlipViaOcrProvider,
} from './seller_universal_qr_service';
import { convertCoreToMinorUnits, getFxRates } from './fx_rate_service';
import {
  getLatestActiveReleaseForProduct,
  prepareIssueDigitalFileGrantStatement,
} from './r2_digital_delivery_service';
import {
  releaseSellerVoucherRedemptionsByOrder,
  validateSellerVoucherForItems,
} from './voucher_helper';
import { normalizeWarrantyHours } from './contract_sla_service';
import {
  BotProductCategoryMode,
  ParsedProductVariant,
  SellerBotLang,
  assertSafeCallbackData,
  buildLocalizedMiniAppUrl,
  escapeBotHtml,
  formatBotCore,
  formatBotVnd,
  formatMinorCurrencyAmount,
  normalizeCheckoutMode,
  parseProductVariants,
  resolveBotInChatEligibility,
  resolveProductCategoryMode,
  tBot,
} from './telegram_bot_i18n';

export const WIZARD_SESSION_TTL_MS = 15 * 60 * 1000;
export const MAX_WIZARD_QTY = 20;
export const MAX_PENDING_WIZARD_ORDERS_PER_USER = 3;
export const WIZARD_ORDER_HOLD_MINUTES = 15;
export const THAI_SLIP_MAX_BYTES = 1_048_576;
export const TELEGRAM_FILE_FETCH_TIMEOUT_MS = 5000;

export type WizardStep =
  | 'VARIANT'
  | 'QTY'
  | 'NOTE'
  | 'ADDRESS'
  | 'VOUCHER'
  | 'PAYMENT'
  | 'AWAIT_SLIP';

export interface CheckoutSessionRow {
  seller_id: string;
  telegram_chat_id: string;
  telegram_user_id: string;
  step: WizardStep;
  product_id: string;
  variant_index: number | null;
  variant_label: string | null;
  quantity: number;
  buyer_note: string | null;
  shipping_address_json: string | null;
  voucher_code: string | null;
  pending_order_id: string | null;
  expires_at: string;
  updated_at: string;
}

export interface WizardCustomerContext {
  telegram_user_id: string;
  telegram_chat_id: string;
  telegram_username?: string | null;
  telegram_first_name?: string | null;
  linked_member_id?: string | null;
  saved_shipping_address_json?: string | null;
}

export interface WizardSellerContext {
  id: string;
  name: string;
  slug: string;
  owner_member_id: string;
}

export interface WizardBotContext {
  seller_id: string;
  bot_public_id: string;
  bot_username: string;
  owner_notify_chat_id?: string | null;
  checkout_mode?: string | null;
  lang_code?: string | null;
  default_lang?: string | null;
}

export interface WizardProductListItem {
  id: string;
  name: string;
  price_core: number;
  product_type: string;
  fulfillment_mode: string;
  billing_mode: string;
  real_stock: number;
  bot_visible: boolean;
  is_affiliate: boolean;
  has_variants: boolean;
  requires_buyer_note: boolean;
  game_slug: string | null;
}

export interface WizardTelegramSenders {
  sendMessage: (
    chatId: string,
    htmlText: string,
    replyMarkup?: Record<string, any>
  ) => Promise<{ ok: boolean; description?: string }>;
  sendPhoto: (
    chatId: string,
    photoUrl: string,
    captionHtml: string,
    replyMarkup?: Record<string, any>
  ) => Promise<{ ok: boolean; description?: string }>;
  onCoreOrdersSettled: (params: {
    orders: Array<{
      id: string;
      order_code: string;
      product_id: string;
      product_name: string;
      price_core: number;
      buyer_name?: string | null;
      delivered_code?: string | null;
    }>;
    paymentChannel: string;
  }) => Promise<void>;
}

export interface WizardGatewayOption {
  code: string;
  callbackData: string;
  label: string;
  gatewayRow?: SellerQrGatewayRow;
}

function generateWizardHex(byteLen = 4): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function clearCheckoutWizardSession(
  db: D1Database,
  sellerId: string,
  telegramChatId: string
): Promise<void> {
  await db
    .prepare('DELETE FROM seller_telegram_checkout_sessions WHERE seller_id = ? AND telegram_chat_id = ?')
    .bind(sellerId, telegramChatId)
    .run()
    .catch(() => {});
}

export async function getActiveCheckoutWizardSession(
  db: D1Database,
  sellerId: string,
  telegramChatId: string
): Promise<{ session: CheckoutSessionRow | null; expired: boolean }> {
  const row = await db
    .prepare(
      `SELECT seller_id, telegram_chat_id, telegram_user_id, step, product_id,
              variant_index, variant_label, quantity, buyer_note, shipping_address_json,
              voucher_code, pending_order_id, expires_at, updated_at
       FROM seller_telegram_checkout_sessions
       WHERE seller_id = ? AND telegram_chat_id = ? LIMIT 1`
    )
    .bind(sellerId, telegramChatId)
    .first<CheckoutSessionRow>()
    .catch(() => null);

  if (!row) return { session: null, expired: false };
  const expMs = Date.parse(String(row.expires_at || ''));
  if (!Number.isFinite(expMs) || expMs <= Date.now()) {
    await clearCheckoutWizardSession(db, sellerId, telegramChatId);
    return { session: null, expired: true };
  }
  return { session: row, expired: false };
}

export async function upsertCheckoutWizardSession(
  db: D1Database,
  session: Omit<CheckoutSessionRow, 'expires_at' | 'updated_at'> & { ttlMs?: number }
): Promise<CheckoutSessionRow> {
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + (session.ttlMs ?? WIZARD_SESSION_TTL_MS)).toISOString();
  await db
    .prepare(
      `INSERT INTO seller_telegram_checkout_sessions (
         seller_id, telegram_chat_id, telegram_user_id, step, product_id,
         variant_index, variant_label, quantity, buyer_note, shipping_address_json,
         voucher_code, pending_order_id, expires_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(seller_id, telegram_chat_id) DO UPDATE SET
         telegram_user_id = excluded.telegram_user_id,
         step = excluded.step,
         product_id = excluded.product_id,
         variant_index = excluded.variant_index,
         variant_label = excluded.variant_label,
         quantity = excluded.quantity,
         buyer_note = excluded.buyer_note,
         shipping_address_json = excluded.shipping_address_json,
         voucher_code = excluded.voucher_code,
         pending_order_id = excluded.pending_order_id,
         expires_at = excluded.expires_at,
         updated_at = excluded.updated_at`
    )
    .bind(
      session.seller_id,
      session.telegram_chat_id,
      session.telegram_user_id,
      session.step,
      session.product_id,
      session.variant_index,
      session.variant_label,
      Math.max(1, Math.min(MAX_WIZARD_QTY, Math.floor(session.quantity || 1))),
      session.buyer_note,
      session.shipping_address_json,
      session.voucher_code,
      session.pending_order_id,
      expiresAt,
      nowIso
    )
    .run();

  return {
    seller_id: session.seller_id,
    telegram_chat_id: session.telegram_chat_id,
    telegram_user_id: session.telegram_user_id,
    step: session.step,
    product_id: session.product_id,
    variant_index: session.variant_index,
    variant_label: session.variant_label,
    quantity: Math.max(1, Math.min(MAX_WIZARD_QTY, Math.floor(session.quantity || 1))),
    buyer_note: session.buyer_note,
    shipping_address_json: session.shipping_address_json,
    voucher_code: session.voucher_code,
    pending_order_id: session.pending_order_id,
    expires_at: expiresAt,
    updated_at: nowIso,
  };
}

export interface ParsedShippingAddress {
  name: string;
  phone: string;
  address: string;
  raw: string;
}

export function parseShippingAddressInput(
  rawInput: string
): { ok: true; parsed: ParsedShippingAddress; formatted: string } | { ok: false } {
  const clean = String(rawInput || '').replace(/\r\n/g, '\n').trim().slice(0, 500);
  if (clean.length < 10) return { ok: false };

  let parts: string[] = [];
  if (clean.includes('|')) {
    parts = clean.split('|').map((s) => s.trim()).filter(Boolean);
  } else if (clean.includes('\n')) {
    parts = clean.split('\n').map((s) => s.trim()).filter(Boolean);
  } else if (clean.split(',').length >= 3) {
    const commaParts = clean.split(',').map((s) => s.trim()).filter(Boolean);
    parts = [commaParts[0], commaParts[1], commaParts.slice(2).join(', ')];
  }

  let name = '';
  let phone = '';
  let address = '';
  if (parts.length >= 3) {
    name = parts[0].slice(0, 80);
    phone = parts[1].replace(/\s+/g, '').slice(0, 24);
    address = parts.slice(2).join(', ').slice(0, 320);
  } else {
    const phoneMatch = clean.match(/(?:\+?\d[\d\s-]{7,16}\d)/);
    if (!phoneMatch) return { ok: false };
    phone = phoneMatch[0].replace(/\s+/g, '').slice(0, 24);
    name = clean.slice(0, Math.min(40, clean.indexOf(phoneMatch[0]))).replace(/[,|\-:\s]+$/, '').trim() || 'Receiver';
    address = clean.slice(0, 320);
  }

  const digitsOnly = phone.replace(/\D/g, '');
  if (digitsOnly.length < 7 || address.length < 5) {
    return { ok: false };
  }

  const formatted = `${name} | ${phone} | ${address}`;
  return {
    ok: true,
    parsed: { name, phone, address, raw: formatted },
    formatted,
  };
}

export function formatSavedShippingAddress(rawJson: string | null | undefined): string {
  if (!rawJson) return '';
  try {
    const obj = JSON.parse(rawJson);
    if (obj && typeof obj === 'object') {
      if (typeof obj.raw === 'string' && obj.raw.trim()) return obj.raw.trim();
      const parts = [obj.name, obj.phone, obj.address].map((s) => String(s || '').trim()).filter(Boolean);
      if (parts.length > 0) return parts.join(' | ');
    }
  } catch {}
  return String(rawJson).trim();
}

interface LiveProductRecord {
  id: string;
  seller_id: string;
  name: string;
  price_core: number;
  product_type: string;
  fulfillment_mode: string;
  billing_mode: string;
  variants_json: string | null;
  buyer_note_prompt: string | null;
  stock_quantity: number;
  low_stock_threshold: number;
  warranty_hours: number;
  is_affiliate: number;
  game_slug: string | null;
  shop_category: string | null;
  category_name: string | null;
  status: string;
  is_paused: number;
  bot_visible: boolean;
  live_stock: number;
  variants: ParsedProductVariant[];
  category_mode: BotProductCategoryMode;
}

async function loadLiveProductForWizard(
  db: D1Database,
  sellerId: string,
  productId: string
): Promise<LiveProductRecord | null> {
  const [prod, ovRow] = await Promise.all([
    db
      .prepare(
        `SELECT id, seller_id, name, price_core, product_type, fulfillment_mode, billing_mode,
                variants_json, buyer_note_prompt, stock_quantity, low_stock_threshold,
                warranty_hours, is_affiliate, game_slug, shop_category, category_name,
                status, COALESCE(is_paused, 0) AS is_paused
         FROM seller_products
         WHERE id = ? AND seller_id = ?
           AND status IN ('APPROVED', 'ACTIVE')
           AND COALESCE(is_paused, 0) = 0
           AND deleted_at IS NULL
         LIMIT 1`
      )
      .bind(productId, sellerId)
      .first<any>(),
    db
      .prepare('SELECT bot_visible FROM seller_telegram_product_overrides WHERE seller_id = ? AND product_id = ? LIMIT 1')
      .bind(sellerId, productId)
      .first<{ bot_visible: number }>()
      .catch(() => null),
  ]);

  if (!prod) return null;
  const botVisible = ovRow ? Number(ovRow.bot_visible) !== 0 : true;
  const categoryMode = resolveProductCategoryMode(prod);
  let liveStock = Math.max(0, Math.floor(Number(prod.stock_quantity || 0)));

  if (categoryMode === 'AUTO_VAULT') {
    const cntRow = await db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM seller_codes
         WHERE seller_id = ? AND product_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL`
      )
      .bind(sellerId, productId)
      .first<{ cnt: number }>();
    liveStock = Number(cntRow?.cnt || 0);
  } else if (categoryMode === 'R2_FILE') {
    const rel = await getLatestActiveReleaseForProduct(db, productId);
    if (!rel) {
      liveStock = 0;
    } else if (liveStock <= 0) {
      // Digital file release is infinitely deliverable when seller did not set finite stock_quantity
      liveStock = MAX_WIZARD_QTY;
    }
  } else if (categoryMode === 'MANUAL_SERVICE' || categoryMode === 'REMOTE_MCP') {
    if (liveStock <= 0) {
      liveStock = Math.max(0, Math.floor(Number(prod.stock_quantity || 0)));
    }
  }

  const basePrice = Math.max(0, Math.round(Number(prod.price_core || 0)));
  const variants = parseProductVariants(prod.variants_json, basePrice);

  return {
    id: String(prod.id),
    seller_id: String(prod.seller_id),
    name: String(prod.name || ''),
    price_core: basePrice,
    product_type: String(prod.product_type || 'digital').toLowerCase(),
    fulfillment_mode: String(prod.fulfillment_mode || 'AUTO_VAULT').toUpperCase(),
    billing_mode: String(prod.billing_mode || 'ONE_TIME').toUpperCase(),
    variants_json: prod.variants_json ? String(prod.variants_json) : null,
    buyer_note_prompt: prod.buyer_note_prompt ? String(prod.buyer_note_prompt).trim() : null,
    stock_quantity: Math.max(0, Math.floor(Number(prod.stock_quantity || 0))),
    low_stock_threshold: Math.max(0, Number(prod.low_stock_threshold ?? 2)),
    warranty_hours: normalizeWarrantyHours(prod.warranty_hours, 24),
    is_affiliate: Number(prod.is_affiliate || 0),
    game_slug: prod.game_slug ? String(prod.game_slug) : null,
    shop_category: prod.shop_category ? String(prod.shop_category) : null,
    category_name: prod.category_name ? String(prod.category_name) : null,
    status: String(prod.status || ''),
    is_paused: Number(prod.is_paused || 0),
    bot_visible: botVisible,
    live_stock: liveStock,
    variants,
    category_mode: categoryMode,
  };
}

function resolveUnitPriceForSession(prod: LiveProductRecord, variantIndex: number | null): {
  unitPrice: number;
  variant: ParsedProductVariant | null;
  effectiveStock: number;
} {
  if (prod.variants.length > 0 && variantIndex !== null && variantIndex >= 0 && variantIndex < prod.variants.length) {
    const v = prod.variants[variantIndex];
    const effectiveStock =
      prod.category_mode === 'AUTO_VAULT'
        ? prod.live_stock
        : v.stock !== null
          ? Math.min(prod.live_stock, v.stock)
          : prod.live_stock;
    return { unitPrice: v.price_core, variant: v, effectiveStock };
  }
  return { unitPrice: prod.price_core, variant: null, effectiveStock: prod.live_stock };
}

export async function listAvailableWizardGateways(params: {
  db: D1Database;
  sellerId: string;
  totalCore: number;
  walletEnabled: boolean;
  hasLinkedMember: boolean;
}): Promise<{
  options: WizardGatewayOption[];
  sepayCfg: SellerSepayConfigRow | null;
  momoCfg: SellerMomoConfigRow | null;
  cryptoCfg: SellerCryptoConfigRow | null;
  alipayCfg: SellerAlipayConfigRow | null;
  qrGateways: SellerQrGatewayRow[];
}> {
  const { db, sellerId, totalCore, walletEnabled, hasLinkedMember } = params;
  const [mConfig, sepayCfg, momoCfg, cryptoCfg, alipayCfg, qrRes] = await Promise.all([
    getMarketplaceConfig(db),
    db.prepare('SELECT * FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1').bind(sellerId).first<SellerSepayConfigRow>().catch(() => null),
    db.prepare('SELECT * FROM seller_momo_config WHERE seller_id = ? LIMIT 1').bind(sellerId).first<SellerMomoConfigRow>().catch(() => null),
    db.prepare('SELECT * FROM seller_crypto_config WHERE seller_id = ? LIMIT 1').bind(sellerId).first<SellerCryptoConfigRow>().catch(() => null),
    db.prepare('SELECT * FROM seller_alipay_config WHERE seller_id = ? LIMIT 1').bind(sellerId).first<SellerAlipayConfigRow>().catch(() => null),
    db
      .prepare(
        `SELECT * FROM seller_qr_gateways
         WHERE seller_id = ? AND is_enabled = 1 AND admin_locked = 0
         ORDER BY priority_order ASC, created_at ASC
         LIMIT 8`
      )
      .bind(sellerId)
      .all<SellerQrGatewayRow>()
      .catch(() => ({ results: [] as SellerQrGatewayRow[] })),
  ]);

  const options: WizardGatewayOption[] = [];
  const qrGateways = qrRes?.results || [];

  if (evaluateSellerQrEligibility({ sepayConfig: sepayCfg, marketplaceConfig: mConfig }).eligible) {
    options.push({
      code: 'QR_SEPAY',
      callbackData: assertSafeCallbackData('bw:pm:sepay'),
      label: `🏦 VietQR SePay (${formatBotVnd(totalCore)})`,
    });
  }

  const usedSlugs = new Set<string>();
  for (let i = 0; i < qrGateways.length; i++) {
    const gw = qrGateways[i];
    const baseSlug = resolveUniversalQrWebhookSlug(gw.provider_code, gw.preset_code)
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '')
      .slice(0, 14);
    const shortKey = usedSlugs.has(baseSlug) || !baseSlug ? `g${i}` : baseSlug;
    usedSlugs.add(shortKey);
    const cb = assertSafeCallbackData(`bw:pm:uqr:${shortKey}`);
    const tag = gw.engine_type === 'SLIP_OCR' ? '📸' : '🌐';
    options.push({
      code: `UNIVERSAL_QR:${shortKey}`,
      callbackData: cb,
      label: `${tag} ${gw.display_label.slice(0, 26)} (${gw.settlement_currency})`,
      gatewayRow: gw,
    });
  }

  if (
    totalCore >= 1000 &&
    evaluateSellerMomoEligibility({ momoConfig: momoCfg, marketplaceConfig: mConfig }).eligible
  ) {
    options.push({
      code: 'MOMO_DIRECT',
      callbackData: assertSafeCallbackData('bw:pm:momo'),
      label: `💜 MoMo Direct (${formatBotVnd(totalCore)})`,
    });
  }

  if (evaluateSellerCryptoEligibility({ cryptoConfig: cryptoCfg, marketplaceConfig: mConfig }).eligible) {
    options.push({
      code: 'CRYPTO_USDT',
      callbackData: assertSafeCallbackData('bw:pm:crypto'),
      label: `🪙 Crypto USDT (${formatBotVnd(totalCore)})`,
    });
  }

  if (evaluateSellerAlipayEligibility({ alipayConfig: alipayCfg, marketplaceConfig: mConfig }).eligible) {
    options.push({
      code: 'ALIPAY',
      callbackData: assertSafeCallbackData('bw:pm:alipay'),
      label: `💙 Alipay (${formatBotVnd(totalCore)})`,
    });
  }

  if (walletEnabled && hasLinkedMember) {
    options.push({
      code: 'CORE',
      callbackData: assertSafeCallbackData('bw:pm:core'),
      label: `💎 Core Wallet (${formatBotCore(totalCore)})`,
    });
  }

  return {
    options,
    sepayCfg: sepayCfg || null,
    momoCfg: momoCfg || null,
    cryptoCfg: cryptoCfg || null,
    alipayCfg: alipayCfg || null,
    qrGateways,
  };
}

async function promptQuantityStep(params: {
  lang: SellerBotLang;
  prod: LiveProductRecord;
  variant: ParsedProductVariant | null;
  effectiveStock: number;
  senders: WizardTelegramSenders;
  chatId: string;
}): Promise<void> {
  const { lang, prod, variant, effectiveStock, senders, chatId } = params;
  const maxAllowed = Math.max(1, Math.min(MAX_WIZARD_QTY, effectiveStock));
  const unitPrice = variant ? variant.price_core : prod.price_core;
  const variantLine = variant ? `\n🎯 <b>${escapeBotHtml(variant.label)}</b>` : '';
  const quickRow: Array<{ text: string; callback_data: string }> = [];
  for (const q of [1, 2, 3, 5]) {
    if (q <= maxAllowed) {
      quickRow.push({ text: `${q}`, callback_data: assertSafeCallbackData(`bw:q:${q}`) });
    }
  }
  const rows: any[][] = [];
  if (quickRow.length > 0) rows.push(quickRow);
  if (maxAllowed > 1) {
    rows.push([{ text: tBot(lang, 'wizQtyCustomBtn'), callback_data: assertSafeCallbackData('bw:q:custom') }]);
  }
  rows.push([{ text: tBot(lang, 'btnCancel'), callback_data: assertSafeCallbackData('bw:cancel') }]);

  await senders.sendMessage(
    chatId,
    tBot(lang, 'wizSelectQty', {
      stock: effectiveStock,
      productName: escapeBotHtml(prod.name),
      variantLine,
      unitPrice: escapeBotHtml(formatBotVnd(unitPrice)),
    }),
    { inline_keyboard: rows }
  );
}

async function advanceAfterQuantityOrNote(params: {
  db: D1Database;
  lang: SellerBotLang;
  session: CheckoutSessionRow;
  prod: LiveProductRecord;
  customer: WizardCustomerContext;
  senders: WizardTelegramSenders;
  fromStep: 'QTY' | 'NOTE' | 'ADDRESS';
}): Promise<string> {
  const { db, lang, session, prod, customer, senders, fromStep } = params;
  const chatId = customer.telegram_chat_id;

  // Step NOTE when buyer_note_prompt is required (or manual service has prompt)
  if (fromStep === 'QTY' && prod.buyer_note_prompt && prod.buyer_note_prompt.trim().length > 0) {
    await upsertCheckoutWizardSession(db, { ...session, step: 'NOTE' });
    await senders.sendMessage(
      chatId,
      tBot(lang, 'wizEnterNote', {
        productName: escapeBotHtml(prod.name),
        qty: session.quantity,
        prompt: escapeBotHtml(prod.buyer_note_prompt),
      }),
      { inline_keyboard: [[{ text: tBot(lang, 'btnCancel'), callback_data: assertSafeCallbackData('bw:cancel') }]] }
    );
    return 'wiz_prompt_note';
  }

  // Step ADDRESS for physical products
  if ((fromStep === 'QTY' || fromStep === 'NOTE') && prod.category_mode === 'PHYSICAL') {
    await upsertCheckoutWizardSession(db, { ...session, step: 'ADDRESS' });
    const savedFormatted = formatSavedShippingAddress(customer.saved_shipping_address_json);
    if (savedFormatted) {
      await senders.sendMessage(
        chatId,
        tBot(lang, 'wizEnterAddressSaved', { savedAddress: escapeBotHtml(savedFormatted) }),
        {
          inline_keyboard: [
            [{ text: tBot(lang, 'wizUseSavedAddressBtn'), callback_data: assertSafeCallbackData('bw:addr:saved') }],
            [{ text: tBot(lang, 'wizEnterNewAddressBtn'), callback_data: assertSafeCallbackData('bw:addr:new') }],
            [{ text: tBot(lang, 'btnCancel'), callback_data: assertSafeCallbackData('bw:cancel') }],
          ],
        }
      );
      return 'wiz_prompt_address_saved';
    }
    await senders.sendMessage(chatId, tBot(lang, 'wizEnterAddressPrompt'), {
      inline_keyboard: [[{ text: tBot(lang, 'btnCancel'), callback_data: assertSafeCallbackData('bw:cancel') }]],
    });
    return 'wiz_prompt_address';
  }

  // Step VOUCHER
  await upsertCheckoutWizardSession(db, { ...session, step: 'VOUCHER' });
  const { unitPrice } = resolveUnitPriceForSession(prod, session.variant_index);
  const subtotal = unitPrice * session.quantity;
  await senders.sendMessage(
    chatId,
    tBot(lang, 'wizVoucherPrompt', {
      subtotal: escapeBotHtml(formatBotVnd(subtotal)),
      qty: session.quantity,
    }),
    {
      inline_keyboard: [
        [
          { text: tBot(lang, 'wizVoucherInputBtn'), callback_data: assertSafeCallbackData('bw:vch:input') },
          { text: tBot(lang, 'btnSkip'), callback_data: assertSafeCallbackData('bw:vch:skip') },
        ],
        [{ text: tBot(lang, 'btnCancel'), callback_data: assertSafeCallbackData('bw:cancel') }],
      ],
    }
  );
  return 'wiz_prompt_voucher';
}

async function promptPaymentStep(params: {
  db: D1Database;
  lang: SellerBotLang;
  session: CheckoutSessionRow;
  prod: LiveProductRecord;
  customer: WizardCustomerContext;
  walletEnabled: boolean;
  senders: WizardTelegramSenders;
}): Promise<string> {
  const { db, lang, session, prod, customer, walletEnabled, senders } = params;
  const chatId = customer.telegram_chat_id;
  const { unitPrice, variant } = resolveUnitPriceForSession(prod, session.variant_index);
  const subtotal = unitPrice * session.quantity;
  let discountCore = 0;

  if (session.voucher_code) {
    const vRes = await validateSellerVoucherForItems(db, {
      sellerId: prod.seller_id,
      code: session.voucher_code,
      memberId: customer.linked_member_id || `tg:${customer.telegram_user_id}`,
      items: [
        {
          product_id: prod.id,
          price_core: unitPrice,
          quantity: session.quantity,
          shop_category: prod.shop_category,
        },
      ],
    });
    if (vRes.valid) {
      discountCore = Math.max(0, Math.round(vRes.discountCore || 0));
    }
  }

  const finalTotal = Math.max(session.quantity, subtotal - discountCore);
  await upsertCheckoutWizardSession(db, { ...session, step: 'PAYMENT' });

  const gwList = await listAvailableWizardGateways({
    db,
    sellerId: prod.seller_id,
    totalCore: finalTotal,
    walletEnabled,
    hasLinkedMember: Boolean(customer.linked_member_id),
  });

  if (gwList.options.length === 0) {
    await senders.sendMessage(chatId, tBot(lang, 'wizNoGateways'), {
      inline_keyboard: [[{ text: tBot(lang, 'btnCancel'), callback_data: assertSafeCallbackData('bw:cancel') }]],
    });
    return 'wiz_no_gateways';
  }

  const variantLine = variant ? ` (${escapeBotHtml(variant.label)})` : '';
  const discountLine =
    discountCore > 0
      ? `\n🎟️ ${escapeBotHtml(session.voucher_code || '')}: -<b>${escapeBotHtml(formatBotVnd(discountCore))}</b>`
      : '';

  const rows: any[][] = gwList.options.map((opt) => [
    { text: opt.label, callback_data: opt.callbackData },
  ]);
  rows.push([{ text: tBot(lang, 'btnCancel'), callback_data: assertSafeCallbackData('bw:cancel') }]);

  await senders.sendMessage(
    chatId,
    tBot(lang, 'wizSelectPayment', {
      productName: escapeBotHtml(prod.name),
      variantLine,
      qty: session.quantity,
      subtotal: escapeBotHtml(formatBotVnd(subtotal)),
      discountLine,
      total: escapeBotHtml(formatBotVnd(finalTotal)),
    }),
    { inline_keyboard: rows }
  );
  return 'wiz_prompt_payment';
}

async function expireBuyerPendingOrders(
  db: D1Database,
  sellerId: string,
  telegramUserId: string
): Promise<void> {
  const oldPending = await db
    .prepare(
      `SELECT so.id FROM seller_telegram_bot_orders stbo
       JOIN seller_orders so ON so.id = stbo.order_id
       WHERE stbo.seller_id = ? AND stbo.telegram_user_id = ? AND so.status = 'PENDING_PAYMENT' AND so.deleted_at IS NULL`
    )
    .bind(sellerId, telegramUserId)
    .all<{ id: string }>()
    .catch(() => ({ results: [] as Array<{ id: string }> }));

  for (const row of oldPending?.results || []) {
    await checkAndExpireSellerOrdersD1(db, row.id).catch(() => {});
  }
}

async function rollbackWizardPendingParentOrder(
  db: D1Database,
  parentOrderId: string,
  childOrderIds: string[],
  reservedCodeIds: string[],
  stockDecrementProductId: string | null,
  stockDecrementQty: number
): Promise<void> {
  const nowIso = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [
    db
      .prepare("UPDATE seller_parent_orders SET status = 'CANCELLED', updated_at = ? WHERE id = ? AND status = 'PENDING_PAYMENT'")
      .bind(nowIso, parentOrderId),
    db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END`),
  ];
  for (const cid of childOrderIds) {
    stmts.push(
      db
        .prepare("UPDATE seller_orders SET status = 'CANCELLED', updated_at = ? WHERE id = ? AND status = 'PENDING_PAYMENT'")
        .bind(nowIso, cid)
    );
  }
  for (const codeId of reservedCodeIds) {
    stmts.push(
      db
        .prepare("UPDATE seller_codes SET status = 'IN_STOCK', order_id = NULL, updated_at = ? WHERE id = ? AND status = 'RESERVED'")
        .bind(nowIso, codeId)
    );
  }
  if (stockDecrementProductId && stockDecrementQty > 0) {
    stmts.push(
      db
        .prepare('UPDATE seller_products SET stock_quantity = stock_quantity + ?, updated_at = ? WHERE id = ?')
        .bind(stockDecrementQty, nowIso, stockDecrementProductId)
    );
  }
  let rolledBack = false;
  try {
    await db.batch(stmts);
    rolledBack = true;
  } catch {
    rolledBack = false;
  }
  if (rolledBack) {
    await releaseSellerVoucherRedemptionsByOrder(db, parentOrderId).catch(() => {});
  }
}

function allocateOrderUnitPrices(totalPayable: number, qty: number): number[] {
  const safeQty = Math.max(1, qty);
  const safeTotal = Math.max(safeQty, Math.round(totalPayable));
  const base = Math.floor(safeTotal / safeQty);
  let remainder = safeTotal - base * safeQty;
  const out: number[] = [];
  for (let i = 0; i < safeQty; i++) {
    const extra = remainder > 0 ? 1 : 0;
    if (remainder > 0) remainder--;
    out.push(base + extra);
  }
  return out;
}

async function finalizeWizardOrderAndPay(params: {
  db: D1Database;
  env: any;
  bot: WizardBotContext;
  seller: WizardSellerContext;
  customer: WizardCustomerContext;
  session: CheckoutSessionRow;
  prod: LiveProductRecord;
  pmToken: string;
  lang: SellerBotLang;
  origin: string;
  walletEnabled: boolean;
  senders: WizardTelegramSenders;
}): Promise<string> {
  const { db, env, bot, seller, customer, session, prod, pmToken, lang, origin, walletEnabled, senders } = params;
  const fetchImpl = env?.fetchImpl || fetch;
  const chatId = customer.telegram_chat_id;
  const qty = Math.max(1, Math.min(MAX_WIZARD_QTY, Math.floor(session.quantity || 1)));

  // Enforce strict state-machine & required checkout prerequisites (defense-in-depth against stale button replays)
  if (session.step !== 'PAYMENT') {
    return 'wiz_pay_step_mismatch';
  }

  // Re-verify live eligibility from D1
  const checkoutMode = normalizeCheckoutMode(bot.checkout_mode);
  const elig = resolveBotInChatEligibility(prod, checkoutMode);
  if (!elig.in_chat_eligible) {
    await clearCheckoutWizardSession(db, seller.id, chatId);
    await senders.sendMessage(chatId, tBot(lang, 'wizProductChanged'));
    return 'wiz_pay_ineligible';
  }

  // Recompute live unit price, variant & stock from D1
  const { unitPrice, variant, effectiveStock } = resolveUnitPriceForSession(prod, session.variant_index);
  if (prod.variants.length > 0 && !variant) {
    await senders.sendMessage(chatId, tBot(lang, 'wizProductChanged'));
    return 'wiz_pay_variant_required';
  }
  const shippingAddressText =
    prod.category_mode === 'PHYSICAL' ? formatSavedShippingAddress(session.shipping_address_json) || null : null;
  if (prod.category_mode === 'PHYSICAL' && !shippingAddressText) {
    await senders.sendMessage(chatId, tBot(lang, 'wizEnterAddressPrompt'));
    return 'wiz_pay_address_required';
  }
  if (Boolean(prod.buyer_note_prompt) && !String(session.buyer_note || '').trim()) {
    await senders.sendMessage(
      chatId,
      tBot(lang, 'wizEnterNote', {
        productName: escapeBotHtml(prod.name),
        qty,
        prompt: escapeBotHtml(prod.buyer_note_prompt || ''),
      })
    );
    return 'wiz_pay_note_required';
  }
  if (unitPrice <= 0) {
    await clearCheckoutWizardSession(db, seller.id, chatId);
    await senders.sendMessage(chatId, tBot(lang, 'wizProductChanged'));
    return 'wiz_pay_invalid_price';
  }
  if (effectiveStock < qty) {
    await senders.sendMessage(chatId, tBot(lang, 'wizOutOfStock', { available: effectiveStock }));
    return 'wiz_pay_oos';
  }

  const subtotal = unitPrice * qty;
  let totalDiscountCore = 0;
  let validatedVoucherRow: any = null;
  const buyerMemberId = customer.linked_member_id || `tg:${customer.telegram_user_id}`;
  const buyerEmail = customer.linked_member_id ? '' : `tg_${customer.telegram_user_id}@telegram.local`;
  const buyerDisplayName = customer.telegram_username
    ? `@${customer.telegram_username} (Telegram)`
    : `${customer.telegram_first_name || 'Telegram'} (${customer.telegram_user_id})`;

  if (session.voucher_code) {
    const vRes = await validateSellerVoucherForItems(db, {
      sellerId: seller.id,
      code: session.voucher_code,
      memberId: buyerMemberId,
      items: [
        {
          product_id: prod.id,
          price_core: unitPrice,
          quantity: qty,
          shop_category: prod.shop_category,
        },
      ],
    });
    if (!vRes.valid || !vRes.voucher) {
      await senders.sendMessage(chatId, tBot(lang, 'wizVoucherInvalid', { reason: escapeBotHtml(vRes.error || 'Invalid') }));
      return 'wiz_pay_voucher_invalid';
    }
    totalDiscountCore = Math.max(0, Math.round(vRes.discountCore || 0));
    validatedVoucherRow = vRes.voucher;
  }

  const finalPayableCore = Math.max(qty, subtotal - totalDiscountCore);
  const unitPrices = allocateOrderUnitPrices(finalPayableCore, qty);
  const unitDiscounts = allocateOrderUnitPrices(totalDiscountCore + qty, qty).map((n) => Math.max(0, n - 1));
  if (totalDiscountCore === 0) unitDiscounts.fill(0);

  // Resolve chosen gateway dynamically
  const gwCtx = await listAvailableWizardGateways({
    db,
    sellerId: seller.id,
    totalCore: finalPayableCore,
    walletEnabled,
    hasLinkedMember: Boolean(customer.linked_member_id),
  });
  const chosenOption = gwCtx.options.find((opt) => opt.callbackData === `bw:pm:${pmToken}`);
  if (!chosenOption) {
    await senders.sendMessage(chatId, tBot(lang, 'wizNoGateways'));
    return 'wiz_pay_gw_unavailable';
  }

  await expireBuyerPendingOrders(db, seller.id, customer.telegram_user_id);

  // Enforce hard cap <= 3 concurrent PENDING_PAYMENT parent orders per (seller_id, telegram_user_id)
  if (chosenOption.code !== 'CORE') {
    const pendingRow = await db
      .prepare(
        `SELECT COUNT(DISTINCT COALESCE(stbo.parent_order_id, stbo.order_id)) AS cnt
         FROM seller_telegram_bot_orders stbo
         JOIN seller_orders so ON so.id = stbo.order_id
         WHERE stbo.seller_id = ? AND stbo.telegram_user_id = ?
           AND so.status = 'PENDING_PAYMENT' AND so.deleted_at IS NULL`
      )
      .bind(seller.id, customer.telegram_user_id)
      .first<{ cnt: number }>();

    if (Number(pendingRow?.cnt || 0) >= MAX_PENDING_WIZARD_ORDERS_PER_USER) {
      await clearCheckoutWizardSession(db, seller.id, chatId);
      await senders.sendMessage(
        chatId,
        tBot(lang, 'wizPendingCapReached', { max: MAX_PENDING_WIZARD_ORDERS_PER_USER })
      );
      return 'wiz_pay_err_MAX_PENDING_ORDERS_REACHED';
    }
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const holdMinutes = chosenOption.code === 'CRYPTO_USDT' ? 30 : WIZARD_ORDER_HOLD_MINUTES;
  const expiresIso = new Date(nowMs + holdMinutes * 60 * 1000).toISOString();
  const parentOrderId = `tgpo_${nowMs}_${generateWizardHex(4)}`;
  const parentOrderCode = `PO-TG-${String(nowMs).slice(-6)}-${generateWizardHex(3).toUpperCase()}`;
  const groupCode = generateShopQrGroupCode(nowMs);
  const selectedVariantJson = variant
    ? JSON.stringify({ id: variant.id, name: variant.label, label: variant.label, price_core: variant.price_core })
    : null;

  // Prepare codes (for AUTO_VAULT) or release (for R2_FILE)
  let pickedCodes: Array<{ id: string; code_encrypted: string }> = [];
  if (prod.category_mode === 'AUTO_VAULT') {
    const codesRes = await db
      .prepare(
        `SELECT id, code_encrypted FROM seller_codes
         WHERE seller_id = ? AND product_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL
         ORDER BY created_at ASC LIMIT ?`
      )
      .bind(seller.id, prod.id, qty)
      .all<{ id: string; code_encrypted: string }>();
    pickedCodes = codesRes?.results || [];
    if (pickedCodes.length < qty) {
      await senders.sendMessage(chatId, tBot(lang, 'wizOutOfStock', { available: pickedCodes.length }));
      return 'wiz_pay_oos';
    }
  }

  let r2ReleaseId: string | null = null;
  if (prod.category_mode === 'R2_FILE') {
    const rel = await getLatestActiveReleaseForProduct(db, prod.id);
    if (!rel) {
      await senders.sendMessage(chatId, tBot(lang, 'wizOutOfStock', { available: 0 }));
      return 'wiz_pay_oos';
    }
    r2ReleaseId = rel.id;
  }

  const tracksFiniteStockQuantity =
    prod.category_mode === 'PHYSICAL' ||
    (prod.category_mode === 'MANUAL_SERVICE' && prod.stock_quantity > 0);

  // Determine voucher slot if shop voucher applied
  let voucherNextSlot = 0;
  if (validatedVoucherRow) {
    const perUserLimit = Math.max(1, Number(validatedVoucherRow.per_user_limit || 1));
    const slotRes = await db
      .prepare(
        `SELECT slot_no FROM seller_voucher_redemptions
         WHERE voucher_id = ? AND member_id = ? AND status = 'ACTIVE'`
      )
      .bind(validatedVoucherRow.id, buyerMemberId)
      .all<{ slot_no?: number }>()
      .catch(() => ({ results: [] as Array<{ slot_no?: number }> }));
    const usedSlots = new Set<number>((slotRes?.results || []).map((r) => Number(r.slot_no || 0)));
    for (let s = 1; s <= perUserLimit; s++) {
      if (!usedSlots.has(s)) {
        voucherNextSlot = s;
        break;
      }
    }
    if (voucherNextSlot <= 0) {
      await senders.sendMessage(chatId, tBot(lang, 'wizVoucherInvalid', { reason: 'Per-user limit reached' }));
      return 'wiz_pay_voucher_limit';
    }
  }

  // =========================================================================
  // Branch 1: CORE WALLET (Instant Atomic Debit + Settlement)
  // =========================================================================
  if (chosenOption.code === 'CORE') {
    const walletGate = await readPlatformWalletEnabledStrict(db);
    if (!walletGate.enabled || !customer.linked_member_id) {
      await senders.sendMessage(chatId, tBot(lang, 'wizNoGateways'));
      return 'wiz_pay_core_disabled';
    }
    if (
      String(customer.linked_member_id) === String(seller.owner_member_id) ||
      (bot.owner_notify_chat_id && String(chatId) === String(bot.owner_notify_chat_id).trim())
    ) {
      await senders.sendMessage(chatId, tBot(lang, 'wizNoGateways'));
      return 'wiz_pay_self_purchase';
    }

    const memberRow = await db
      .prepare('SELECT id, email, balance, status FROM members WHERE id = ? LIMIT 1')
      .bind(customer.linked_member_id)
      .first<{ id: string; email: string; balance: number; status: string | null }>();
    if (!memberRow || String(memberRow.status || '').toUpperCase() === 'BANNED') {
      await senders.sendMessage(chatId, tBot(lang, 'wizNoGateways'));
      return 'wiz_pay_member_blocked';
    }
    const balanceBefore = Math.round(Number(memberRow.balance || 0));
    if (balanceBefore < finalPayableCore) {
      await senders.sendMessage(chatId, tBot(lang, 'wizProductChanged'));
      return 'wiz_pay_insufficient_core';
    }

    const plainCodes: string[] = [];
    if (prod.category_mode === 'AUTO_VAULT') {
      if (!env?.MARKETPLACE_CODE_KEY || String(env.MARKETPLACE_CODE_KEY).trim().length < 16) {
        await senders.sendMessage(chatId, tBot(lang, 'wizNoGateways'));
        return 'wiz_pay_missing_key';
      }
      for (const c of pickedCodes) {
        plainCodes.push(await decryptCode(c.code_encrypted, env.MARKETPLACE_CODE_KEY));
      }
    }

    const holdUntil = new Date(nowMs + prod.warranty_hours * 3600 * 1000).toISOString();
    const balanceAfter = balanceBefore - finalPayableCore;
    const childOrdersMeta: Array<{
      id: string;
      order_code: string;
      product_id: string;
      product_name: string;
      price_core: number;
      buyer_name: string;
      delivered_code: string | null;
    }> = [];

    const entryConds: string[] = [
      '(SELECT balance FROM members WHERE id = ?) = ?',
      '(SELECT balance FROM members WHERE id = ?) >= ?',
      "UPPER(COALESCE((SELECT status FROM members WHERE id = ?), '')) <> 'BANNED'",
      "(SELECT status FROM seller_products WHERE id = ? AND deleted_at IS NULL) IN ('APPROVED', 'ACTIVE')",
      'COALESCE((SELECT is_paused FROM seller_products WHERE id = ?), 0) = 0',
    ];
    const entryBinds: any[] = [
      memberRow.id,
      balanceBefore,
      memberRow.id,
      finalPayableCore,
      memberRow.id,
      prod.id,
      prod.id,
    ];
    for (const c of pickedCodes) {
      entryConds.push("(SELECT status FROM seller_codes WHERE id = ? AND deleted_at IS NULL) = 'IN_STOCK'");
      entryBinds.push(c.id);
    }
    if (tracksFiniteStockQuantity) {
      entryConds.push('(SELECT stock_quantity FROM seller_products WHERE id = ?) >= ?');
      entryBinds.push(prod.id, qty);
    }
    if (validatedVoucherRow) {
      entryConds.push(
        "(SELECT is_active FROM seller_vouchers WHERE id = ?) = 1 AND (SELECT admin_status FROM seller_vouchers WHERE id = ?) = 'APPROVED' AND (SELECT used_count FROM seller_vouchers WHERE id = ?) < (SELECT usage_limit FROM seller_vouchers WHERE id = ?)"
      );
      entryBinds.push(validatedVoucherRow.id, validatedVoucherRow.id, validatedVoucherRow.id, validatedVoucherRow.id);
    }

    const stmts: D1PreparedStatement[] = [
      db.prepare(`SELECT CASE WHEN (${entryConds.join(' AND ')}) THEN 1 ELSE json('{"bad_invariant') END`).bind(...entryBinds),
      db
        .prepare('UPDATE members SET balance = balance - ? WHERE id = ? AND balance = ? AND balance >= ?')
        .bind(finalPayableCore, memberRow.id, balanceBefore, finalPayableCore),
      db
        .prepare(
          `INSERT INTO seller_parent_orders (
             id, parent_order_code, buyer_member_id, buyer_email, total_amount,
             payment_method, payment_channel, status, expires_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, 'CORE', 'CORE', 'PAID', ?, ?, ?)`
        )
        .bind(parentOrderId, parentOrderCode, memberRow.id, memberRow.email, finalPayableCore, expiresIso, nowIso, nowIso),
    ];

    if (tracksFiniteStockQuantity) {
      stmts.push(
        db
          .prepare('UPDATE seller_products SET stock_quantity = stock_quantity - ?, updated_at = ? WHERE id = ? AND stock_quantity >= ?')
          .bind(qty, nowIso, prod.id, qty)
      );
    }

    const firstChildId = `tgb_${nowMs}_0_${generateWizardHex(3)}`;
    for (let i = 0; i < qty; i++) {
      const childOrderId = i === 0 ? firstChildId : `tgb_${nowMs}_${i}_${generateWizardHex(3)}`;
      const childOrderCode = `ORD-TG-${String(nowMs).slice(-6)}-${i + 1}-${generateWizardHex(2).toUpperCase()}`;
      const codeObj = pickedCodes[i] || null;
      const plainCode = plainCodes[i] || null;
      const pType = prod.category_mode === 'PHYSICAL' ? 'physical' : 'digital';

      if (codeObj) {
        stmts.push(
          db
            .prepare(
              `UPDATE seller_codes SET status = 'SOLD', order_id = ?, sold_at = ?, updated_at = ?
               WHERE id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL`
            )
            .bind(childOrderId, nowIso, nowIso, codeObj.id)
        );
      }

      stmts.push(
        db
          .prepare(
            `INSERT INTO seller_orders (
               id, order_code, parent_order_id, buyer_member_id, buyer_name, buyer_email,
               seller_id, product_id, product_name, game_slug, code_id, delivered_code,
               price_core, fee_core, status, payment_method, payment_channel, product_type,
               selected_variant_json, buyer_note, shipping_address, voucher_code, discount_core,
               hold_until, expires_at, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'PAID', 'CORE', 'CORE', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            childOrderId,
            childOrderCode,
            parentOrderId,
            memberRow.id,
            buyerDisplayName,
            memberRow.email,
            seller.id,
            prod.id,
            prod.name,
            prod.game_slug || 'universal-mall',
            codeObj ? codeObj.id : null,
            plainCode,
            unitPrices[i],
            pType,
            selectedVariantJson,
            session.buyer_note || null,
            shippingAddressText,
            validatedVoucherRow ? String(validatedVoucherRow.code).toUpperCase() : null,
            unitDiscounts[i],
            holdUntil,
            expiresIso,
            nowIso,
            nowIso
          ),
        db
          .prepare(
            `INSERT INTO seller_telegram_bot_orders (
               order_id, parent_order_id, seller_id, bot_public_id,
               telegram_user_id, telegram_chat_id,
               delivery_notify_status, owner_notify_status, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, 'PENDING', 'PENDING', ?, ?)`
          )
          .bind(childOrderId, parentOrderId, seller.id, bot.bot_public_id, customer.telegram_user_id, chatId, nowIso, nowIso)
      );

      if (r2ReleaseId) {
        const grantPrep = prepareIssueDigitalFileGrantStatement({
          db,
          orderId: childOrderId,
          productId: prod.id,
          sellerId: seller.id,
          buyerMemberId: memberRow.id,
          releaseId: r2ReleaseId,
          nowIso,
        });
        stmts.push(grantPrep.statement);
      }

      childOrdersMeta.push({
        id: childOrderId,
        order_code: childOrderCode,
        product_id: prod.id,
        product_name: prod.name,
        price_core: unitPrices[i],
        buyer_name: buyerDisplayName,
        delivered_code: plainCode,
      });
    }

    if (validatedVoucherRow) {
      const svRedId = `svred_${nowMs.toString(36)}_${generateWizardHex(4)}`;
      stmts.push(
        db
          .prepare(
            `UPDATE seller_vouchers SET used_count = used_count + 1
             WHERE id = ? AND is_active = 1 AND admin_status = 'APPROVED' AND used_count < usage_limit`
          )
          .bind(validatedVoucherRow.id),
        db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END`),
        db
          .prepare(
            `INSERT INTO seller_voucher_redemptions (
               id, voucher_id, voucher_code, seller_id, member_id, order_id, parent_order_id,
               discount_core, slot_no, status, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`
          )
          .bind(
            svRedId,
            validatedVoucherRow.id,
            String(validatedVoucherRow.code).toUpperCase(),
            seller.id,
            memberRow.id,
            firstChildId,
            parentOrderId,
            totalDiscountCore,
            voucherNextSlot,
            nowIso
          )
      );
    }

    const wtId = `wt_tg_${nowMs}_${generateWizardHex(4)}`;
    stmts.push(
      db
        .prepare(
          `INSERT INTO wallet_transactions (
             id, member_id, member_email, type, amount, balance_before, balance_after,
             order_id, description, status, created_at
           ) VALUES (?, ?, ?, 'PURCHASE', ?, ?, ?, ?, ?, 'COMPLETED', ?)`
        )
        .bind(
          wtId,
          memberRow.id,
          memberRow.email,
          -finalPayableCore,
          balanceBefore,
          balanceAfter,
          firstChildId,
          `Telegram Bot @${bot.bot_username}: ${prod.name} x${qty} (${parentOrderCode})`,
          nowIso
        ),
      db
        .prepare(
          `SELECT CASE WHEN (
             (SELECT status FROM seller_parent_orders WHERE id = ?) = 'PAID'
             AND (SELECT balance FROM members WHERE id = ?) = ?
           ) THEN 1 ELSE json('{"bad_invariant') END`
        )
        .bind(parentOrderId, memberRow.id, balanceAfter)
    );

    try {
      await db.batch(stmts);
    } catch {
      await senders.sendMessage(chatId, tBot(lang, 'wizProductChanged'));
      return 'wiz_pay_core_conflict';
    }

    await clearCheckoutWizardSession(db, seller.id, chatId);

    for (const co of childOrdersMeta) {
      await recordLedgerTransaction(db, {
        sellerId: seller.id,
        orderId: co.id,
        type: 'HOLD',
        amountCore: co.price_core,
        actor: 'telegram_bot_wizard_core',
        reason: `Telegram Bot Wizard order ${co.order_code} (Core Wallet)`,
        idempotencyId: `ledg_hold_${co.id}`,
      }).catch((err: any) => {
        logAdminAudit(db, {
          actorName: 'telegram_bot_wizard_core',
          action: 'TELEGRAM_BOT_CORE_LEDGER_HOLD_FAILED',
          targetId: co.id,
          severity: 'CRITICAL',
          details: { error: String(err?.message || err) },
        }).catch(() => {});
      });
    }

    await senders.onCoreOrdersSettled({
      orders: childOrdersMeta,
      paymentChannel: 'CORE',
    });

    return 'wiz_pay_core_ok';
  }

  // =========================================================================
  // Branch 2: Direct Gateways (QR_SEPAY, UNIVERSAL_QR, MOMO_DIRECT, CRYPTO_USDT, ALIPAY)
  // =========================================================================
  const paymentMethodDb =
    chosenOption.code === 'QR_SEPAY'
      ? 'QR_SEPAY'
      : chosenOption.code === 'MOMO_DIRECT'
        ? 'MOMO_DIRECT'
        : chosenOption.code === 'CRYPTO_USDT'
          ? 'CRYPTO_USDT'
          : chosenOption.code === 'ALIPAY'
            ? 'ALIPAY'
            : 'UNIVERSAL_QR';
  const paymentChannelDb =
    chosenOption.code === 'QR_SEPAY'
      ? 'DIRECT_SEPAY'
      : chosenOption.code === 'MOMO_DIRECT'
        ? 'DIRECT_MOMO'
        : chosenOption.code === 'CRYPTO_USDT'
          ? 'DIRECT_CRYPTO'
          : chosenOption.code === 'ALIPAY'
            ? 'DIRECT_ALIPAY'
            : 'DIRECT_UNIVERSAL_QR';

  const entryConds: string[] = [
    `(SELECT COUNT(DISTINCT COALESCE(stbo.parent_order_id, stbo.order_id))
      FROM seller_telegram_bot_orders stbo
      JOIN seller_orders so ON so.id = stbo.order_id
      WHERE stbo.seller_id = ? AND stbo.telegram_user_id = ?
        AND so.status = 'PENDING_PAYMENT' AND so.deleted_at IS NULL) < ?`,
    "(SELECT status FROM seller_products WHERE id = ? AND deleted_at IS NULL) IN ('APPROVED', 'ACTIVE')",
    'COALESCE((SELECT is_paused FROM seller_products WHERE id = ?), 0) = 0',
  ];
  const entryBinds: any[] = [
    seller.id,
    customer.telegram_user_id,
    MAX_PENDING_WIZARD_ORDERS_PER_USER,
    prod.id,
    prod.id,
  ];
  for (const c of pickedCodes) {
    entryConds.push("(SELECT status FROM seller_codes WHERE id = ? AND deleted_at IS NULL) = 'IN_STOCK'");
    entryBinds.push(c.id);
  }
  if (tracksFiniteStockQuantity) {
    entryConds.push('(SELECT stock_quantity FROM seller_products WHERE id = ?) >= ?');
    entryBinds.push(prod.id, qty);
  }
  if (validatedVoucherRow) {
    entryConds.push(
      "(SELECT is_active FROM seller_vouchers WHERE id = ?) = 1 AND (SELECT admin_status FROM seller_vouchers WHERE id = ?) = 'APPROVED' AND (SELECT used_count FROM seller_vouchers WHERE id = ?) < (SELECT usage_limit FROM seller_vouchers WHERE id = ?)"
    );
    entryBinds.push(validatedVoucherRow.id, validatedVoucherRow.id, validatedVoucherRow.id, validatedVoucherRow.id);
  }

  const batchStmts: D1PreparedStatement[] = [
    db.prepare(`SELECT CASE WHEN (${entryConds.join(' AND ')}) THEN 1 ELSE json('{"bad_invariant') END`).bind(...entryBinds),
    db
      .prepare(
        `INSERT INTO seller_parent_orders (
           id, parent_order_code, buyer_member_id, buyer_email, total_amount,
           payment_method, payment_channel, status, expires_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING_PAYMENT', ?, ?, ?)`
      )
      .bind(
        parentOrderId,
        parentOrderCode,
        buyerMemberId,
        buyerEmail,
        finalPayableCore,
        paymentMethodDb,
        paymentChannelDb,
        expiresIso,
        nowIso,
        nowIso
      ),
  ];

  if (tracksFiniteStockQuantity) {
    batchStmts.push(
      db
        .prepare('UPDATE seller_products SET stock_quantity = stock_quantity - ?, updated_at = ? WHERE id = ? AND stock_quantity >= ?')
        .bind(qty, nowIso, prod.id, qty)
    );
  }

  const childOrderIds: string[] = [];
  const childOrderCodes: string[] = [];
  const reservedCodeIds: string[] = [];

  for (let i = 0; i < qty; i++) {
    const childOrderId = `tgb_${nowMs}_${i}_${generateWizardHex(3)}`;
    const childOrderCode = `ORD-QR-S-${String(nowMs).slice(-6)}-${i + 1}-${generateWizardHex(2).toUpperCase()}`;
    childOrderIds.push(childOrderId);
    childOrderCodes.push(childOrderCode);
    const codeObj = pickedCodes[i] || null;
    const pType = prod.category_mode === 'PHYSICAL' ? 'physical' : 'digital';

    if (codeObj) {
      reservedCodeIds.push(codeObj.id);
      batchStmts.push(
        db
          .prepare(
            `UPDATE seller_codes SET status = 'RESERVED', order_id = ?, updated_at = ?
             WHERE id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL`
          )
          .bind(childOrderId, nowIso, codeObj.id)
      );
    }

    batchStmts.push(
      db
        .prepare(
          `INSERT INTO seller_orders (
             id, order_code, parent_order_id, buyer_member_id, buyer_name, buyer_email,
             seller_id, product_id, product_name, game_slug, code_id,
             price_core, status, payment_method, payment_channel, shop_qr_group_code,
             product_type, selected_variant_json, buyer_note, shipping_address,
             voucher_code, discount_core, expires_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_PAYMENT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          childOrderId,
          childOrderCode,
          parentOrderId,
          buyerMemberId,
          buyerDisplayName,
          buyerEmail,
          seller.id,
          prod.id,
          prod.name,
          prod.game_slug || 'universal-mall',
          codeObj ? codeObj.id : null,
          unitPrices[i],
          paymentMethodDb,
          paymentChannelDb,
          groupCode,
          pType,
          selectedVariantJson,
          session.buyer_note || null,
          shippingAddressText,
          validatedVoucherRow ? String(validatedVoucherRow.code).toUpperCase() : null,
          unitDiscounts[i],
          expiresIso,
          nowIso,
          nowIso
        ),
      db
        .prepare(
          `INSERT INTO seller_telegram_bot_orders (
             order_id, parent_order_id, seller_id, bot_public_id,
             telegram_user_id, telegram_chat_id,
             delivery_notify_status, owner_notify_status, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, 'PENDING', 'PENDING', ?, ?)`
        )
        .bind(childOrderId, parentOrderId, seller.id, bot.bot_public_id, customer.telegram_user_id, chatId, nowIso, nowIso)
    );
  }

  if (validatedVoucherRow) {
    const svRedId = `svred_${nowMs.toString(36)}_${generateWizardHex(4)}`;
    batchStmts.push(
      db
        .prepare(
          `UPDATE seller_vouchers SET used_count = used_count + 1
           WHERE id = ? AND is_active = 1 AND admin_status = 'APPROVED' AND used_count < usage_limit`
        )
        .bind(validatedVoucherRow.id),
      db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END`),
      db
        .prepare(
          `INSERT INTO seller_voucher_redemptions (
             id, voucher_id, voucher_code, seller_id, member_id, order_id, parent_order_id,
             discount_core, slot_no, status, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`
        )
        .bind(
          svRedId,
          validatedVoucherRow.id,
          String(validatedVoucherRow.code).toUpperCase(),
          seller.id,
          buyerMemberId,
          childOrderIds[0],
          parentOrderId,
          totalDiscountCore,
          voucherNextSlot,
          nowIso
        )
    );
  }

  const exitConds: string[] = [
    "(SELECT status FROM seller_parent_orders WHERE id = ?) = 'PENDING_PAYMENT'",
  ];
  const exitBinds: any[] = [parentOrderId];
  for (let i = 0; i < reservedCodeIds.length; i++) {
    exitConds.push("(SELECT status FROM seller_codes WHERE id = ?) = 'RESERVED' AND (SELECT order_id FROM seller_codes WHERE id = ?) = ?");
    exitBinds.push(reservedCodeIds[i], reservedCodeIds[i], childOrderIds[i]);
  }
  batchStmts.push(
    db.prepare(`SELECT CASE WHEN (${exitConds.join(' AND ')}) THEN 1 ELSE json('{"bad_invariant') END`).bind(...exitBinds)
  );

  try {
    await db.batch(batchStmts);
  } catch {
    await senders.sendMessage(chatId, tBot(lang, 'wizProductChanged'));
    return 'wiz_pay_reserve_conflict';
  }

  const firstOrderId = childOrderIds[0];
  const displayOrderCode = childOrderIds.length > 1 ? parentOrderCode : childOrderCodes[0];
  const checkCancelRow = [
    { text: tBot(lang, 'payBtnCheck'), callback_data: assertSafeCallbackData(`r:${firstOrderId}`) },
    { text: tBot(lang, 'payBtnCancel'), callback_data: assertSafeCallbackData(`x:${firstOrderId}`) },
  ];
  const cleanOrigin = origin.replace(/\/+$/, '');
  const redirectUrl = buildLocalizedMiniAppUrl(cleanOrigin, seller.slug, lang);

  // 2A. QR_SEPAY
  if (chosenOption.code === 'QR_SEPAY' && gwCtx.sepayCfg) {
    await clearCheckoutWizardSession(db, seller.id, chatId);
    const qrUrl = buildSepayQrUrl({
      accountNumber: gwCtx.sepayCfg.account_number,
      bankName: gwCtx.sepayCfg.bank_name,
      accountHolder: gwCtx.sepayCfg.account_holder,
      amount: finalPayableCore,
      description: groupCode,
    });
    const caption = tBot(lang, 'payVietQrCaption', {
      minutes: WIZARD_ORDER_HOLD_MINUTES,
      productName: escapeBotHtml(prod.name),
      qty,
      amount: escapeBotHtml(formatBotVnd(finalPayableCore)),
      bankName: escapeBotHtml(gwCtx.sepayCfg.bank_name || ''),
      accountNumber: escapeBotHtml(gwCtx.sepayCfg.account_number || ''),
      memo: escapeBotHtml(groupCode),
    });
    const markup = { inline_keyboard: [checkCancelRow] };
    const photoRes = await senders.sendPhoto(chatId, qrUrl, caption, markup);
    if (!photoRes.ok) {
      await senders.sendMessage(chatId, caption, markup);
    }
    return 'wiz_pay_sepay_ok';
  }

  // 2B. UNIVERSAL_QR (PromptPay / EasySlip / SlipOK / PayOS / Airwallex / ABA / LaoQR / Setu / etc.)
  if (chosenOption.code.startsWith('UNIVERSAL_QR:') && chosenOption.gatewayRow) {
    let intent: SellerQrPaymentIntentRow;
    try {
      const intentRes = await createOrReuseUniversalQrIntent({
        db,
        env,
        parentOrderId,
        payeeSellerId: seller.id,
        orderIds: childOrderIds,
        orderCode: displayOrderCode,
        amountCore: finalPayableCore,
        gateway: chosenOption.gatewayRow,
        origin: cleanOrigin,
        orderExpiresAtIso: expiresIso,
        fetchImpl,
      });
      intent = intentRes.intent;
    } catch {
      await rollbackWizardPendingParentOrder(
        db,
        parentOrderId,
        childOrderIds,
        reservedCodeIds,
        tracksFiniteStockQuantity ? prod.id : null,
        qty
      );
      await clearCheckoutWizardSession(db, seller.id, chatId);
      await senders.sendMessage(chatId, tBot(lang, 'wizNoGateways'));
      return 'wiz_pay_uqr_failed';
    }

    const isSlipOcr = chosenOption.gatewayRow.engine_type === 'SLIP_OCR';
    if (isSlipOcr) {
      await upsertCheckoutWizardSession(db, {
        ...session,
        step: 'AWAIT_SLIP',
        pending_order_id: intent.id,
      });
    } else {
      await clearCheckoutWizardSession(db, seller.id, chatId);
    }

    const amountForeign = formatMinorCurrencyAmount(
      intent.payable_minor_amount,
      intent.settlement_currency,
      intent.currency_exponent
    );
    const caption =
      tBot(lang, 'payUniversalQrCaption', {
        gatewayLabel: escapeBotHtml(chosenOption.gatewayRow.display_label),
        minutes: WIZARD_ORDER_HOLD_MINUTES,
        productName: escapeBotHtml(prod.name),
        qty,
        orderCode: escapeBotHtml(displayOrderCode),
        amountForeign: escapeBotHtml(amountForeign),
        amountVnd: escapeBotHtml(formatBotVnd(finalPayableCore)),
        memo: escapeBotHtml(intent.payment_memo_code),
      }) + (isSlipOcr ? tBot(lang, 'payUniversalQrSlipHint') : '');

    const rows: any[][] = [];
    if (intent.checkout_url) {
      rows.push([{ text: tBot(lang, 'payUniversalQrOpenBtn'), url: intent.checkout_url }]);
    }
    rows.push(checkCancelRow);
    const markup = { inline_keyboard: rows };

    if (intent.qr_image_url) {
      const pRes = await senders.sendPhoto(chatId, intent.qr_image_url, caption, markup);
      if (!pRes.ok) {
        await senders.sendMessage(chatId, caption, markup);
      }
    } else {
      await senders.sendMessage(chatId, caption, markup);
    }
    return isSlipOcr ? 'wiz_pay_uqr_slip_await' : 'wiz_pay_uqr_ok';
  }

  // 2C. MOMO_DIRECT
  if (chosenOption.code === 'MOMO_DIRECT' && gwCtx.momoCfg) {
    try {
      const momoRes = await createMomoPaymentSession({
        cfg: gwCtx.momoCfg,
        secretKeyMaster: env?.MARKETPLACE_CODE_KEY,
        orderId: groupCode,
        amountVnd: finalPayableCore,
        orderInfo: `Pay ${groupCode} - ${seller.name.slice(0, 32)}`,
        redirectUrl,
        ipnUrl: `${cleanOrigin}/api/webhooks/momo/seller/${encodeURIComponent(seller.id)}`,
        extraData: btoa(JSON.stringify({ parent_order_id: parentOrderId, seller_id: seller.id, source: 'telegram_bot' })),
        fetchImpl,
      });
      if (!momoRes.success || !momoRes.payUrl) {
        throw new Error(momoRes.message || 'MoMo failed');
      }
      await db
        .prepare(
          `INSERT INTO seller_momo_payment_sessions (
             session_key, parent_order_id, seller_id, order_ref, amount_vnd,
             pay_url, qr_code_url, deeplink, request_id, expires_at, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(session_key) DO UPDATE SET
             order_ref = excluded.order_ref, amount_vnd = excluded.amount_vnd,
             pay_url = excluded.pay_url, qr_code_url = excluded.qr_code_url,
             deeplink = excluded.deeplink, request_id = excluded.request_id,
             expires_at = excluded.expires_at, created_at = excluded.created_at`
        )
        .bind(
          `${parentOrderId}:${seller.id}`,
          parentOrderId,
          seller.id,
          groupCode,
          finalPayableCore,
          momoRes.payUrl,
          momoRes.qrCodeUrl || null,
          momoRes.deeplink || null,
          momoRes.requestId || null,
          expiresIso,
          nowIso
        )
        .run()
        .catch(() => {});
      await clearCheckoutWizardSession(db, seller.id, chatId);
      await senders.sendMessage(
        chatId,
        tBot(lang, 'payMomoBody', {
          minutes: WIZARD_ORDER_HOLD_MINUTES,
          productName: escapeBotHtml(prod.name),
          qty,
          orderCode: escapeBotHtml(displayOrderCode),
          amount: escapeBotHtml(formatBotVnd(finalPayableCore)),
        }),
        {
          inline_keyboard: [[{ text: tBot(lang, 'payMomoBtn'), url: momoRes.payUrl }], checkCancelRow],
        }
      );
      return 'wiz_pay_momo_ok';
    } catch {
      await rollbackWizardPendingParentOrder(
        db,
        parentOrderId,
        childOrderIds,
        reservedCodeIds,
        tracksFiniteStockQuantity ? prod.id : null,
        qty
      );
      await clearCheckoutWizardSession(db, seller.id, chatId);
      await senders.sendMessage(chatId, tBot(lang, 'wizNoGateways'));
      return 'wiz_pay_momo_failed';
    }
  }

  // 2D. CRYPTO_USDT
  if (chosenOption.code === 'CRYPTO_USDT' && gwCtx.cryptoCfg) {
    try {
      const fxRates = await getFxRates(db);
      const usdConv = convertCoreToMinorUnits(finalPayableCore, 'USD', fxRates);
      const accepted = parseAcceptedCurrencies(gwCtx.cryptoCfg.accepted_currencies);
      const payCurrency = accepted[0] || 'USDTTRC20';
      const cryptoRes = await createCryptoPaymentSession({
        cfg: gwCtx.cryptoCfg,
        secretKeyMaster: env?.MARKETPLACE_CODE_KEY,
        orderId: groupCode,
        amountVnd: finalPayableCore,
        amountUsdCents: usdConv.amountMinor,
        payCurrency,
        orderDescription: `Order ${displayOrderCode} - ${seller.name.slice(0, 32)}`,
        redirectUrl,
        ipnUrl: `${cleanOrigin}/api/webhooks/crypto/seller/${encodeURIComponent(seller.id)}`,
        fetchImpl,
      });
      if (!cryptoRes.success || !cryptoRes.payUrl) {
        throw new Error(cryptoRes.message || 'Crypto failed');
      }
      await db
        .prepare(
          `INSERT INTO seller_crypto_payment_sessions (
             session_key, parent_order_id, seller_id, provider, order_ref,
             amount_vnd, amount_usd_cents, fx_rate_vnd_per_usd, fx_spread_pct,
             pay_currency, pay_amount_crypto, pay_address, pay_url, qr_code_url,
             deeplink, provider_payment_id, expires_at, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(session_key) DO UPDATE SET
             order_ref = excluded.order_ref, amount_vnd = excluded.amount_vnd,
             amount_usd_cents = excluded.amount_usd_cents, pay_url = excluded.pay_url,
             expires_at = excluded.expires_at, created_at = excluded.created_at`
        )
        .bind(
          `${parentOrderId}:${seller.id}`,
          parentOrderId,
          seller.id,
          normalizeCryptoProvider(gwCtx.cryptoCfg.provider),
          groupCode,
          finalPayableCore,
          usdConv.amountMinor,
          usdConv.baseRate,
          usdConv.spreadPct,
          cryptoRes.payCurrency || payCurrency,
          cryptoRes.payAmountCrypto || null,
          cryptoRes.payAddress || null,
          cryptoRes.payUrl,
          cryptoRes.qrCodeUrl || null,
          cryptoRes.deeplink || null,
          cryptoRes.providerPaymentId || null,
          expiresIso,
          nowIso
        )
        .run()
        .catch(() => {});
      await clearCheckoutWizardSession(db, seller.id, chatId);
      const rows: any[][] = [];
      if (/^https:\/\//i.test(cryptoRes.payUrl)) {
        rows.push([{ text: tBot(lang, 'payUniversalQrOpenBtn'), url: cryptoRes.payUrl }]);
      }
      rows.push(checkCancelRow);
      await senders.sendMessage(
        chatId,
        tBot(lang, 'payCryptoBody', {
          minutes: holdMinutes,
          productName: escapeBotHtml(prod.name),
          qty,
          orderCode: escapeBotHtml(displayOrderCode),
          amount: escapeBotHtml(formatBotVnd(finalPayableCore)),
        }) + (cryptoRes.payAddress ? `\n<code>${escapeBotHtml(cryptoRes.payAddress)}</code>` : ''),
        { inline_keyboard: rows }
      );
      return 'wiz_pay_crypto_ok';
    } catch {
      await rollbackWizardPendingParentOrder(
        db,
        parentOrderId,
        childOrderIds,
        reservedCodeIds,
        tracksFiniteStockQuantity ? prod.id : null,
        qty
      );
      await clearCheckoutWizardSession(db, seller.id, chatId);
      await senders.sendMessage(chatId, tBot(lang, 'wizNoGateways'));
      return 'wiz_pay_crypto_failed';
    }
  }

  // 2E. ALIPAY
  if (chosenOption.code === 'ALIPAY' && gwCtx.alipayCfg) {
    try {
      const fxRates = await getFxRates(db);
      const currencyForeign = normalizeAlipaySettlementCurrency(
        gwCtx.alipayCfg.settlement_currency,
        normalizeAlipayProviderMode(gwCtx.alipayCfg.provider_mode)
      );
      const conv = convertCoreToMinorUnits(finalPayableCore, currencyForeign, fxRates);
      const alipayRes = await createAlipayPaymentSession({
        cfg: gwCtx.alipayCfg,
        secretKeyMaster: env?.MARKETPLACE_CODE_KEY,
        orderId: groupCode,
        amountVnd: finalPayableCore,
        amountMinorUnits: conv.amountMinor,
        currencyForeign,
        orderDescription: `Order ${displayOrderCode} - ${seller.name.slice(0, 32)}`,
        redirectUrl,
        ipnUrl: `${cleanOrigin}/api/webhooks/alipay/seller/${encodeURIComponent(seller.id)}`,
        fetchImpl,
      });
      if (!alipayRes.success || !alipayRes.payUrl) {
        throw new Error(alipayRes.message || 'Alipay failed');
      }
      await db
        .prepare(
          `INSERT INTO seller_alipay_payment_sessions (
             session_key, parent_order_id, seller_id, provider_mode, order_ref,
             amount_vnd, currency_foreign, amount_minor_units, fx_rate_vnd, fx_spread_pct,
             pay_url, qr_code_url, deeplink, provider_session_id, expires_at, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(session_key) DO UPDATE SET
             order_ref = excluded.order_ref, amount_vnd = excluded.amount_vnd,
             pay_url = excluded.pay_url, expires_at = excluded.expires_at, created_at = excluded.created_at`
        )
        .bind(
          `${parentOrderId}:${seller.id}`,
          parentOrderId,
          seller.id,
          normalizeAlipayProviderMode(gwCtx.alipayCfg.provider_mode),
          groupCode,
          finalPayableCore,
          currencyForeign,
          conv.amountMinor,
          conv.baseRate,
          conv.spreadPct,
          alipayRes.payUrl,
          alipayRes.qrCodeUrl || null,
          alipayRes.deeplink || null,
          alipayRes.providerSessionId || null,
          expiresIso,
          nowIso
        )
        .run()
        .catch(() => {});
      await clearCheckoutWizardSession(db, seller.id, chatId);
      await senders.sendMessage(
        chatId,
        tBot(lang, 'payAlipayBody', {
          minutes: WIZARD_ORDER_HOLD_MINUTES,
          productName: escapeBotHtml(prod.name),
          qty,
          orderCode: escapeBotHtml(displayOrderCode),
          amount: escapeBotHtml(formatBotVnd(finalPayableCore)),
        }),
        {
          inline_keyboard: [[{ text: tBot(lang, 'payUniversalQrOpenBtn'), url: alipayRes.payUrl }], checkCancelRow],
        }
      );
      return 'wiz_pay_alipay_ok';
    } catch {
      await rollbackWizardPendingParentOrder(
        db,
        parentOrderId,
        childOrderIds,
        reservedCodeIds,
        tracksFiniteStockQuantity ? prod.id : null,
        qty
      );
      await clearCheckoutWizardSession(db, seller.id, chatId);
      await senders.sendMessage(chatId, tBot(lang, 'wizNoGateways'));
      return 'wiz_pay_alipay_failed';
    }
  }

  await rollbackWizardPendingParentOrder(
    db,
    parentOrderId,
    childOrderIds,
    reservedCodeIds,
    tracksFiniteStockQuantity ? prod.id : null,
    qty
  );
  await clearCheckoutWizardSession(db, seller.id, chatId);
  await senders.sendMessage(chatId, tBot(lang, 'wizNoGateways'));
  return 'wiz_pay_unsupported';
}

export async function handleCheckoutWizardCallback(params: {
  db: D1Database;
  env: any;
  bot: WizardBotContext;
  seller: WizardSellerContext;
  customer: WizardCustomerContext;
  visibleProducts: WizardProductListItem[];
  data: string;
  lang: SellerBotLang;
  origin: string;
  walletEnabled: boolean;
  senders: WizardTelegramSenders;
}): Promise<{ handled: boolean; action: string }> {
  const { db, env, bot, seller, customer, visibleProducts, data, lang, origin, walletEnabled, senders } = params;
  const chatId = customer.telegram_chat_id;

  if (!data.startsWith('bw:')) {
    return { handled: false, action: 'not_wizard' };
  }

  if (data === 'bw:cancel') {
    await clearCheckoutWizardSession(db, seller.id, chatId);
    await senders.sendMessage(chatId, tBot(lang, 'wizCancelDone'), {
      inline_keyboard: [[{ text: tBot(lang, 'btnHome'), callback_data: 'm:home' }]],
    });
    return { handled: true, action: 'wiz_cancelled' };
  }

  // Enforce AWAIT_SLIP lock BEFORE bw:start: so tapping an old Buy button while awaiting
  // a slip photo cannot overwrite pending_order_id (only bw:cancel above or x:<orderId> exits).
  const activeSessionRes = await getActiveCheckoutWizardSession(db, seller.id, chatId);
  if (activeSessionRes.session?.step === 'AWAIT_SLIP') {
    await senders.sendMessage(chatId, tBot(lang, 'payUniversalQrSlipHint').trim() || tBot(lang, 'wizExpired'), {
      inline_keyboard: [[{ text: tBot(lang, 'btnCancel'), callback_data: assertSafeCallbackData('bw:cancel') }]],
    });
    return { handled: true, action: 'wiz_await_slip_locked' };
  }

  // bw:start:<idx> (or direct short productId fallback)
  if (data.startsWith('bw:start:')) {
    const token = data.slice(9).trim();
    let targetProductId = '';
    if (/^\d+$/.test(token)) {
      const idx = Number.parseInt(token, 10);
      if (idx >= 0 && idx < visibleProducts.length) {
        targetProductId = visibleProducts[idx].id;
      }
    } else {
      const byId = visibleProducts.find((p) => p.id === token);
      if (byId) targetProductId = byId.id;
    }

    if (!targetProductId) {
      await senders.sendMessage(chatId, tBot(lang, 'productUnavailable'));
      return { handled: true, action: 'wiz_start_missing' };
    }

    const prod = await loadLiveProductForWizard(db, seller.id, targetProductId);
    const checkoutMode = normalizeCheckoutMode(bot.checkout_mode);
    if (!prod || !resolveBotInChatEligibility(prod, checkoutMode).in_chat_eligible) {
      await senders.sendMessage(chatId, tBot(lang, 'productUnavailable'));
      return { handled: true, action: 'wiz_start_ineligible' };
    }
    if (prod.live_stock <= 0) {
      await senders.sendMessage(chatId, tBot(lang, 'wizOutOfStock', { available: 0 }));
      return { handled: true, action: 'wiz_start_oos' };
    }

    if (prod.variants.length > 0) {
      await upsertCheckoutWizardSession(db, {
        seller_id: seller.id,
        telegram_chat_id: chatId,
        telegram_user_id: customer.telegram_user_id,
        step: 'VARIANT',
        product_id: prod.id,
        variant_index: null,
        variant_label: null,
        quantity: 1,
        buyer_note: null,
        shipping_address_json: null,
        voucher_code: null,
        pending_order_id: null,
      });

      const rows: any[][] = prod.variants.slice(0, 12).map((v) => [
        {
          text: `🎯 ${v.label.slice(0, 28)} — ${formatBotVnd(v.price_core)}`,
          callback_data: assertSafeCallbackData(`bw:v:${v.index}`),
        },
      ]);
      rows.push([{ text: tBot(lang, 'btnCancel'), callback_data: assertSafeCallbackData('bw:cancel') }]);

      await senders.sendMessage(
        chatId,
        tBot(lang, 'wizSelectVariant', { productName: escapeBotHtml(prod.name) }),
        { inline_keyboard: rows }
      );
      return { handled: true, action: 'wiz_step_variant' };
    }

    await upsertCheckoutWizardSession(db, {
      seller_id: seller.id,
      telegram_chat_id: chatId,
      telegram_user_id: customer.telegram_user_id,
      step: 'QTY',
      product_id: prod.id,
      variant_index: null,
      variant_label: null,
      quantity: 1,
      buyer_note: null,
      shipping_address_json: null,
      voucher_code: null,
      pending_order_id: null,
    });
    await promptQuantityStep({ lang, prod, variant: null, effectiveStock: prod.live_stock, senders, chatId });
    return { handled: true, action: 'wiz_step_qty' };
  }

  // All subsequent bw:* callbacks require an active unexpired session
  const { session, expired } = activeSessionRes;
  if (!session) {
    await senders.sendMessage(chatId, tBot(lang, expired ? 'wizExpired' : 'wizCancelDone'), {
      inline_keyboard: [[{ text: tBot(lang, 'btnHome'), callback_data: 'm:home' }]],
    });
    return { handled: true, action: expired ? 'wiz_expired' : 'wiz_no_session' };
  }

  const prod = await loadLiveProductForWizard(db, seller.id, session.product_id);
  if (!prod) {
    await clearCheckoutWizardSession(db, seller.id, chatId);
    await senders.sendMessage(chatId, tBot(lang, 'productUnavailable'));
    return { handled: true, action: 'wiz_product_missing' };
  }

  // bw:v:<vIdx>
  if (data.startsWith('bw:v:')) {
    if (session.step !== 'VARIANT') {
      return { handled: true, action: 'wiz_step_mismatch' };
    }
    const vIdx = Number.parseInt(data.slice(5).trim(), 10);
    if (!Number.isFinite(vIdx) || vIdx < 0 || vIdx >= prod.variants.length) {
      await senders.sendMessage(chatId, tBot(lang, 'wizProductChanged'));
      return { handled: true, action: 'wiz_variant_invalid' };
    }
    const chosen = prod.variants[vIdx];
    const { effectiveStock } = resolveUnitPriceForSession(prod, vIdx);
    if (effectiveStock <= 0) {
      await senders.sendMessage(chatId, tBot(lang, 'wizOutOfStock', { available: 0 }));
      return { handled: true, action: 'wiz_variant_oos' };
    }
    await upsertCheckoutWizardSession(db, {
      ...session,
      step: 'QTY',
      variant_index: vIdx,
      variant_label: chosen.label,
    });
    await promptQuantityStep({ lang, prod, variant: chosen, effectiveStock, senders, chatId });
    return { handled: true, action: 'wiz_variant_selected' };
  }

  // bw:q:<1|2|3|5|custom>
  if (data.startsWith('bw:q:')) {
    if (session.step !== 'QTY' || (prod.variants.length > 0 && session.variant_index === null)) {
      return { handled: true, action: 'wiz_step_mismatch' };
    }
    const qArg = data.slice(5).trim();
    const { effectiveStock } = resolveUnitPriceForSession(prod, session.variant_index);
    const maxAllowed = Math.max(1, Math.min(MAX_WIZARD_QTY, effectiveStock));

    if (qArg === 'custom') {
      await upsertCheckoutWizardSession(db, { ...session, step: 'QTY' });
      await senders.sendMessage(chatId, tBot(lang, 'wizQtyCustomPrompt', { maxQty: maxAllowed }), {
        inline_keyboard: [[{ text: tBot(lang, 'btnCancel'), callback_data: assertSafeCallbackData('bw:cancel') }]],
      });
      return { handled: true, action: 'wiz_qty_custom_prompt' };
    }

    const qty = Number.parseInt(qArg, 10);
    if (!Number.isFinite(qty) || qty < 1 || qty > maxAllowed) {
      await senders.sendMessage(chatId, tBot(lang, 'wizQtyInvalid', { maxQty: maxAllowed }));
      return { handled: true, action: 'wiz_qty_invalid' };
    }

    const updated = await upsertCheckoutWizardSession(db, { ...session, quantity: qty });
    const nextAction = await advanceAfterQuantityOrNote({
      db,
      lang,
      session: updated,
      prod,
      customer,
      senders,
      fromStep: 'QTY',
    });
    return { handled: true, action: nextAction };
  }

  // bw:addr:<saved|new>
  if (data === 'bw:addr:saved' || data === 'bw:addr:new') {
    if (session.step !== 'ADDRESS') {
      return { handled: true, action: 'wiz_step_mismatch' };
    }
    if (data === 'bw:addr:new') {
      await upsertCheckoutWizardSession(db, { ...session, step: 'ADDRESS' });
      await senders.sendMessage(chatId, tBot(lang, 'wizEnterAddressPrompt'), {
        inline_keyboard: [[{ text: tBot(lang, 'btnCancel'), callback_data: assertSafeCallbackData('bw:cancel') }]],
      });
      return { handled: true, action: 'wiz_addr_prompt_new' };
    }
    const saved = formatSavedShippingAddress(customer.saved_shipping_address_json);
    if (!saved) {
      await senders.sendMessage(chatId, tBot(lang, 'wizEnterAddressPrompt'), {
        inline_keyboard: [[{ text: tBot(lang, 'btnCancel'), callback_data: assertSafeCallbackData('bw:cancel') }]],
      });
      return { handled: true, action: 'wiz_addr_saved_empty' };
    }
    const updated = await upsertCheckoutWizardSession(db, {
      ...session,
      shipping_address_json: customer.saved_shipping_address_json || JSON.stringify({ raw: saved }),
    });
    const nextAction = await advanceAfterQuantityOrNote({
      db,
      lang,
      session: updated,
      prod,
      customer,
      senders,
      fromStep: 'ADDRESS',
    });
    return { handled: true, action: `wiz_addr_saved_${nextAction}` };
  }

  // bw:vch:<skip|input>
  if (data === 'bw:vch:skip' || data === 'bw:vch:input') {
    if (session.step !== 'VOUCHER') {
      return { handled: true, action: 'wiz_step_mismatch' };
    }
    if (data === 'bw:vch:input') {
      await upsertCheckoutWizardSession(db, { ...session, step: 'VOUCHER' });
      await senders.sendMessage(chatId, tBot(lang, 'wizVoucherInputPrompt'), {
        inline_keyboard: [
          [{ text: tBot(lang, 'btnSkip'), callback_data: assertSafeCallbackData('bw:vch:skip') }],
          [{ text: tBot(lang, 'btnCancel'), callback_data: assertSafeCallbackData('bw:cancel') }],
        ],
      });
      return { handled: true, action: 'wiz_voucher_prompt_input' };
    }
    const updated = await upsertCheckoutWizardSession(db, { ...session, voucher_code: null });
    const nextAction = await promptPaymentStep({
      db,
      lang,
      session: updated,
      prod,
      customer,
      walletEnabled,
      senders,
    });
    return { handled: true, action: nextAction };
  }

  // bw:pm:<codeOrSlug>
  if (data.startsWith('bw:pm:')) {
    if (session.step !== 'PAYMENT') {
      return { handled: true, action: 'wiz_step_mismatch' };
    }
    const pmToken = data.slice(6).trim();
    const action = await finalizeWizardOrderAndPay({
      db,
      env,
      bot,
      seller,
      customer,
      session,
      prod,
      pmToken,
      lang,
      origin,
      walletEnabled,
      senders,
    });
    return { handled: true, action };
  }

  return { handled: true, action: 'wiz_unknown_cb' };
}

export async function handleCheckoutWizardTextInput(params: {
  db: D1Database;
  seller: WizardSellerContext;
  customer: WizardCustomerContext;
  text: string;
  lang: SellerBotLang;
  walletEnabled: boolean;
  senders: WizardTelegramSenders;
}): Promise<{ handled: boolean; action: string }> {
  const { db, seller, customer, text, lang, walletEnabled, senders } = params;
  const chatId = customer.telegram_chat_id;

  const { session, expired } = await getActiveCheckoutWizardSession(db, seller.id, chatId);
  if (!session) {
    if (expired) {
      await senders.sendMessage(chatId, tBot(lang, 'wizExpired'), {
        inline_keyboard: [[{ text: tBot(lang, 'btnHome'), callback_data: 'm:home' }]],
      });
      return { handled: true, action: 'wiz_text_expired' };
    }
    return { handled: false, action: 'no_wizard_session' };
  }

  if (session.step === 'VARIANT' || session.step === 'PAYMENT' || session.step === 'AWAIT_SLIP') {
    return { handled: false, action: 'wiz_step_not_text' };
  }

  const prod = await loadLiveProductForWizard(db, seller.id, session.product_id);
  if (!prod) {
    await clearCheckoutWizardSession(db, seller.id, chatId);
    await senders.sendMessage(chatId, tBot(lang, 'productUnavailable'));
    return { handled: true, action: 'wiz_text_product_missing' };
  }

  if (session.step === 'QTY') {
    const { effectiveStock } = resolveUnitPriceForSession(prod, session.variant_index);
    const maxAllowed = Math.max(1, Math.min(MAX_WIZARD_QTY, effectiveStock));
    if (!/^\d+$/.test(text.trim())) {
      await senders.sendMessage(chatId, tBot(lang, 'wizQtyInvalid', { maxQty: maxAllowed }));
      return { handled: true, action: 'wiz_qty_text_invalid' };
    }
    const qty = Number.parseInt(text.trim(), 10);
    if (qty < 1 || qty > maxAllowed) {
      await senders.sendMessage(chatId, tBot(lang, 'wizQtyInvalid', { maxQty: maxAllowed }));
      return { handled: true, action: 'wiz_qty_text_invalid' };
    }
    const updated = await upsertCheckoutWizardSession(db, { ...session, quantity: qty });
    const nextAction = await advanceAfterQuantityOrNote({
      db,
      lang,
      session: updated,
      prod,
      customer,
      senders,
      fromStep: 'QTY',
    });
    return { handled: true, action: nextAction };
  }

  if (session.step === 'NOTE') {
    const cleanNote = text.trim();
    if (!cleanNote || cleanNote.length > 500) {
      await senders.sendMessage(chatId, tBot(lang, 'wizNoteInvalid'));
      return { handled: true, action: 'wiz_note_invalid' };
    }
    const updated = await upsertCheckoutWizardSession(db, { ...session, buyer_note: cleanNote });
    const nextAction = await advanceAfterQuantityOrNote({
      db,
      lang,
      session: updated,
      prod,
      customer,
      senders,
      fromStep: 'NOTE',
    });
    return { handled: true, action: nextAction };
  }

  if (session.step === 'ADDRESS') {
    const parsedAddr = parseShippingAddressInput(text);
    if (!parsedAddr.ok) {
      await senders.sendMessage(chatId, tBot(lang, 'wizAddressInvalid'));
      return { handled: true, action: 'wiz_addr_invalid' };
    }
    const addrJson = JSON.stringify(parsedAddr.parsed);
    // Persist address to customer profile for future 1-tap bw:addr:saved
    await db
      .prepare(
        `UPDATE seller_telegram_customers
         SET saved_shipping_address_json = ?, last_seen_at = ?
         WHERE seller_id = ? AND telegram_user_id = ?`
      )
      .bind(addrJson, new Date().toISOString(), seller.id, customer.telegram_user_id)
      .run()
      .catch(() => {});

    const updated = await upsertCheckoutWizardSession(db, { ...session, shipping_address_json: addrJson });
    const nextAction = await advanceAfterQuantityOrNote({
      db,
      lang,
      session: updated,
      prod,
      customer: { ...customer, saved_shipping_address_json: addrJson },
      senders,
      fromStep: 'ADDRESS',
    });
    return { handled: true, action: nextAction };
  }

  if (session.step === 'VOUCHER') {
    const cleanCode = text.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const { unitPrice } = resolveUnitPriceForSession(prod, session.variant_index);
    const vRes = await validateSellerVoucherForItems(db, {
      sellerId: seller.id,
      code: cleanCode,
      memberId: customer.linked_member_id || `tg:${customer.telegram_user_id}`,
      items: [
        {
          product_id: prod.id,
          price_core: unitPrice,
          quantity: session.quantity,
          shop_category: prod.shop_category,
        },
      ],
    });
    if (!vRes.valid) {
      await senders.sendMessage(
        chatId,
        tBot(lang, 'wizVoucherInvalid', { reason: escapeBotHtml(vRes.error || 'Invalid voucher') }),
        {
          inline_keyboard: [
            [{ text: tBot(lang, 'btnSkip'), callback_data: assertSafeCallbackData('bw:vch:skip') }],
            [{ text: tBot(lang, 'btnCancel'), callback_data: assertSafeCallbackData('bw:cancel') }],
          ],
        }
      );
      return { handled: true, action: 'wiz_voucher_invalid' };
    }

    const updated = await upsertCheckoutWizardSession(db, { ...session, voucher_code: cleanCode });
    await senders.sendMessage(
      chatId,
      tBot(lang, 'wizVoucherApplied', {
        code: escapeBotHtml(cleanCode),
        discount: escapeBotHtml(formatBotVnd(vRes.discountCore)),
      })
    );
    const nextAction = await promptPaymentStep({
      db,
      lang,
      session: updated,
      prod,
      customer,
      walletEnabled,
      senders,
    });
    return { handled: true, action: nextAction };
  }

  return { handled: false, action: 'wiz_text_unhandled' };
}

// ===========================================================================
// Audit Fix #6 — Thai Slip OCR Photo Selection & Bounded Telegram Download
// ===========================================================================

export interface TelegramPhotoSize {
  file_id: string;
  file_unique_id?: string;
  width?: number;
  height?: number;
  file_size?: number;
}

/**
 * Audit Fix #6: Select the largest Telegram photo[] entry whose file_size <= 1 MiB
 * (matching verifyThaiSlipViaOcrProvider's 1 MiB ceiling). If no entry reports
 * file_size <= 1 MiB, fall back to the smallest entry (still verifying downloaded
 * byteLength <= 1 MiB afterwards).
 */
export function selectBestTelegramPhotoForSlip(
  photos: TelegramPhotoSize[],
  maxBytes = THAI_SLIP_MAX_BYTES
): TelegramPhotoSize | null {
  if (!Array.isArray(photos) || photos.length === 0) return null;
  const valid = photos.filter((p) => p && typeof p.file_id === 'string' && p.file_id.trim().length > 0);
  if (valid.length === 0) return null;

  const withinLimit = valid.filter(
    (p) => typeof p.file_size === 'number' && Number.isFinite(p.file_size) && p.file_size > 0 && p.file_size <= maxBytes
  );
  if (withinLimit.length > 0) {
    withinLimit.sort((a, b) => {
      const sizeDiff = Number(b.file_size || 0) - Number(a.file_size || 0);
      if (sizeDiff !== 0) return sizeDiff;
      return Number(b.width || 0) * Number(b.height || 0) - Number(a.width || 0) * Number(a.height || 0);
    });
    return withinLimit[0];
  }

  // Fallback: smallest photo by reported file_size (or pixel area)
  const sortedSmallest = [...valid].sort((a, b) => {
    const aSize = typeof a.file_size === 'number' && a.file_size > 0 ? a.file_size : Number.MAX_SAFE_INTEGER;
    const bSize = typeof b.file_size === 'number' && b.file_size > 0 ? b.file_size : Number.MAX_SAFE_INTEGER;
    if (aSize !== bSize) return aSize - bSize;
    return Number(a.width || 0) * Number(a.height || 0) - Number(b.width || 0) * Number(b.height || 0);
  });
  return sortedSmallest[0];
}

export async function downloadTelegramFileBounded(params: {
  botToken: string;
  fileId: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
}): Promise<
  | { ok: true; bytes: ArrayBuffer; contentType: string; fileUrl: string }
  | { ok: false; code: 'TOO_LARGE' | 'INVALID_FILE_PATH' | 'DOWNLOAD_FAILED' }
> {
  const {
    botToken,
    fileId,
    fetchImpl = fetch,
    timeoutMs = TELEGRAM_FILE_FETCH_TIMEOUT_MS,
    maxBytes = THAI_SLIP_MAX_BYTES,
  } = params;

  try {
    const metaRes = await fetchImpl(`https://api.telegram.org/bot${botToken}/getFile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file_id: fileId }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const metaJson: any = await metaRes.json().catch(() => null);
    const filePath = String(metaJson?.result?.file_path || '').trim();
    const reportedSize = Number(metaJson?.result?.file_size || 0);

    if (!metaRes.ok || !metaJson?.ok || !filePath) {
      return { ok: false, code: 'DOWNLOAD_FAILED' };
    }
    if (reportedSize > maxBytes) {
      return { ok: false, code: 'TOO_LARGE' };
    }
    // Strict file_path sanitization: relative safe path only, zero traversal or scheme injection
    if (
      filePath.startsWith('/') ||
      filePath.includes('..') ||
      filePath.includes('://') ||
      !/^[A-Za-z0-9_./-]{1,256}$/.test(filePath)
    ) {
      return { ok: false, code: 'INVALID_FILE_PATH' };
    }

    const fileUrl = `https://api.telegram.org/file/bot${botToken}/${filePath}`;
    const parsedUrl = new URL(fileUrl);
    if (
      parsedUrl.protocol !== 'https:' ||
      parsedUrl.hostname !== 'api.telegram.org' ||
      !parsedUrl.pathname.startsWith('/file/bot')
    ) {
      return { ok: false, code: 'INVALID_FILE_PATH' };
    }

    const fileRes = await fetchImpl(fileUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!fileRes.ok || (fileRes.status >= 300 && fileRes.status < 400)) {
      return { ok: false, code: 'DOWNLOAD_FAILED' };
    }
    const contentLen = Number(fileRes.headers.get('content-length') || 0);
    if (contentLen > maxBytes) {
      return { ok: false, code: 'TOO_LARGE' };
    }

    const bytes = await fileRes.arrayBuffer();
    if (bytes.byteLength <= 0) {
      return { ok: false, code: 'DOWNLOAD_FAILED' };
    }
    if (bytes.byteLength > maxBytes) {
      return { ok: false, code: 'TOO_LARGE' };
    }

    const rawCt = String(fileRes.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
    const contentType = rawCt.startsWith('image/') ? rawCt : 'image/jpeg';
    return { ok: true, bytes, contentType, fileUrl };
  } catch {
    return { ok: false, code: 'DOWNLOAD_FAILED' };
  }
}

export async function handleTelegramSlipPhotoUpload(params: {
  db: D1Database;
  env: any;
  seller: WizardSellerContext;
  customer: WizardCustomerContext;
  botToken: string;
  photos: TelegramPhotoSize[];
  lang: SellerBotLang;
  senders: WizardTelegramSenders;
}): Promise<{ handled: boolean; action: string }> {
  const { db, env, seller, customer, botToken, photos, lang, senders } = params;
  const fetchImpl = env?.fetchImpl || fetch;
  const chatId = customer.telegram_chat_id;
  const nowIso = new Date().toISOString();

  // Locate buyer's pending SLIP_OCR intent (via active AWAIT_SLIP wizard session OR latest pending Telegram bot order)
  const { session } = await getActiveCheckoutWizardSession(db, seller.id, chatId);
  let intent: SellerQrPaymentIntentRow | null = null;

  if (session?.step === 'AWAIT_SLIP' && session.pending_order_id) {
    intent = await db
      .prepare(
        `SELECT * FROM seller_qr_payment_intents
         WHERE (id = ? OR parent_order_id = ?) AND seller_id = ? AND engine_type = 'SLIP_OCR' AND status = 'PENDING' AND expires_at > ?
         ORDER BY created_at DESC LIMIT 1`
      )
      .bind(session.pending_order_id, session.pending_order_id, seller.id, nowIso)
      .first<SellerQrPaymentIntentRow>()
      .catch(() => null);
  }

  if (!intent) {
    intent = await db
      .prepare(
        `SELECT qpi.*
         FROM seller_qr_payment_intents qpi
         JOIN seller_telegram_bot_orders stbo ON stbo.parent_order_id = qpi.parent_order_id
         WHERE stbo.seller_id = ? AND stbo.telegram_user_id = ?
           AND qpi.engine_type = 'SLIP_OCR' AND qpi.status = 'PENDING' AND qpi.expires_at > ?
         ORDER BY qpi.created_at DESC LIMIT 1`
      )
      .bind(seller.id, customer.telegram_user_id, nowIso)
      .first<SellerQrPaymentIntentRow>()
      .catch(() => null);
  }

  if (!intent) {
    return { handled: false, action: 'photo_no_pending_slip_intent' };
  }

  const gateway = await db
    .prepare('SELECT * FROM seller_qr_gateways WHERE id = ? AND seller_id = ? LIMIT 1')
    .bind(intent.gateway_id, seller.id)
    .first<SellerQrGatewayRow>()
    .catch(() => null);
  if (!gateway || gateway.is_enabled !== 1 || gateway.admin_locked === 1 || gateway.engine_type !== 'SLIP_OCR') {
    await senders.sendMessage(chatId, tBot(lang, 'slipInvalidOrRejected', { reason: 'Gateway unavailable' }));
    return { handled: true, action: 'photo_slip_gateway_unavailable' };
  }

  // Enforce max 5 OCR verification attempts per intent (atomic RETURNING, fail-closed on D1 errors, matching verify-qr-slip.ts)
  const MAX_SLIP_OCR_ATTEMPTS_PER_INTENT = 5;
  const ocrKey = `qr_ocr:${intent.id}`;
  const nowSec = Math.floor(Date.now() / 1000);
  const attemptRow = await db
    .prepare(
      `INSERT INTO ip_rate_limits (ip_address, action_type, attempts, locked_until, last_attempt)
       VALUES (?, 'SLIP_OCR_INTENT', 1, 0, ?)
       ON CONFLICT(ip_address, action_type) DO UPDATE SET
         attempts = ip_rate_limits.attempts + 1,
         last_attempt = excluded.last_attempt
       RETURNING attempts`
    )
    .bind(ocrKey, nowSec)
    .first<{ attempts?: number }>();
  if (!attemptRow || typeof attemptRow.attempts !== 'number') {
    await senders.sendMessage(chatId, tBot(lang, 'slipInvalidOrRejected', { reason: 'Verification service temporarily unavailable' }));
    return { handled: true, action: 'photo_slip_rate_limit_unavailable' };
  }
  if (Number(attemptRow.attempts) > MAX_SLIP_OCR_ATTEMPTS_PER_INTENT) {
    await senders.sendMessage(chatId, tBot(lang, 'slipInvalidOrRejected', { reason: 'Too many attempts (max 5)' }));
    return { handled: true, action: 'photo_slip_rate_limited' };
  }

  // Audit Fix #6: Pick largest <= 1 MiB photo (or smallest fallback), validate strict Telegram URL & downloaded byteLength <= 1 MiB
  const pickedPhoto = selectBestTelegramPhotoForSlip(photos, THAI_SLIP_MAX_BYTES);
  if (!pickedPhoto) {
    await senders.sendMessage(chatId, tBot(lang, 'slipDownloadFailed'));
    return { handled: true, action: 'photo_slip_missing_file' };
  }

  const dlRes = await downloadTelegramFileBounded({
    botToken,
    fileId: pickedPhoto.file_id,
    fetchImpl,
    timeoutMs: TELEGRAM_FILE_FETCH_TIMEOUT_MS,
    maxBytes: THAI_SLIP_MAX_BYTES,
  });
  if (!dlRes.ok) {
    await senders.sendMessage(
      chatId,
      tBot(lang, dlRes.code === 'TOO_LARGE' ? 'slipTooLarge' : 'slipDownloadFailed')
    );
    return {
      handled: true,
      action: dlRes.code === 'TOO_LARGE' ? 'photo_slip_too_large' : 'photo_slip_download_failed',
    };
  }

  let ocrResult: Awaited<ReturnType<typeof verifyThaiSlipViaOcrProvider>>;
  try {
    const creds = await decryptGatewayCredentialsJson(gateway.credentials_encrypted, env?.MARKETPLACE_CODE_KEY);
    ocrResult = await verifyThaiSlipViaOcrProvider({
      gateway,
      creds,
      imageBytes: dlRes.bytes,
      imageContentType: dlRes.contentType,
      fetchImpl,
    });
  } catch (err: any) {
    await senders.sendMessage(
      chatId,
      tBot(lang, 'slipInvalidOrRejected', { reason: escapeBotHtml(String(err?.message || 'OCR rejected').slice(0, 120)) })
    );
    return { handled: true, action: 'photo_slip_ocr_rejected' };
  }

  const pubAcc = (() => {
    try {
      return JSON.parse(gateway.public_account_json || '{}');
    } catch {
      return {};
    }
  })();
  const receiverCheck = verifyThaiSlipReceiver(ocrResult.rawData, pubAcc);
  if (receiverCheck.status === 'MISMATCH') {
    await senders.sendMessage(chatId, tBot(lang, 'slipInvalidOrRejected', { reason: 'Recipient account mismatch' }));
    return { handled: true, action: 'photo_slip_receiver_mismatch' };
  }

  // Validate currency & transaction timestamp BEFORE claiming transRef in THAI_SLIP_OCR
  const intentCurrency = String(intent.settlement_currency || '').trim().toUpperCase();
  const ocrCurrency = ocrResult.currency ? String(ocrResult.currency).trim().toUpperCase() : null;
  if (intentCurrency !== 'THB' || (ocrCurrency && ocrCurrency !== 'THB' && ocrCurrency !== '764')) {
    await senders.sendMessage(chatId, tBot(lang, 'slipCurrencyMismatch'));
    return { handled: true, action: 'photo_slip_currency_mismatch' };
  }

  if (ocrResult.transTimestampMs === null || !Number.isFinite(ocrResult.transTimestampMs)) {
    await senders.sendMessage(chatId, tBot(lang, 'slipStaleTimestamp'));
    return { handled: true, action: 'photo_slip_timestamp_missing' };
  }

  const intentCreatedMs = Date.parse(String(intent.created_at || ''));
  if (Number.isFinite(intentCreatedMs) && ocrResult.transTimestampMs < intentCreatedMs - 120_000) {
    await senders.sendMessage(chatId, tBot(lang, 'slipStaleTimestamp'));
    return { handled: true, action: 'photo_slip_stale_timestamp' };
  }
  if (ocrResult.transTimestampMs > Date.now() + 300_000) {
    await senders.sendMessage(chatId, tBot(lang, 'slipStaleTimestamp'));
    return { handled: true, action: 'photo_slip_future_timestamp' };
  }

  const namespace = resolveUniversalQrEventNamespace(gateway.provider_code, gateway.id);
  const evRec = await recordUniversalQrEventAtomic({
    db,
    eventNamespace: namespace,
    externalTxId: ocrResult.transRef,
    sellerId: intent.seller_id,
    intentId: intent.id,
    receivedMinorAmount: ocrResult.amountMinorThb,
    currency: intent.settlement_currency,
    processResult: receiverCheck.status === 'MANUAL_REVIEW' ? 'MANUAL_REVIEW' : 'SLIP_OCR_VERIFIED',
    rawPayloadForDigest: JSON.stringify(ocrResult.rawData),
  });

  if (evRec.duplicate) {
    await senders.sendMessage(chatId, tBot(lang, 'slipAlreadyUsed'));
    return { handled: true, action: 'photo_slip_duplicate' };
  }

  if (receiverCheck.status === 'MANUAL_REVIEW') {
    await db
      .prepare(
        "UPDATE seller_qr_payment_intents SET status = 'MANUAL_REVIEW', paid_minor_amount = ?, buyer_proof_ref = ?, updated_at = ? WHERE id = ? AND status = 'PENDING'"
      )
      .bind(ocrResult.amountMinorThb, ocrResult.transRef, nowIso, intent.id)
      .run();
    await clearCheckoutWizardSession(db, seller.id, chatId);
    await senders.sendMessage(chatId, tBot(lang, 'slipManualReview'));
    return { handled: true, action: 'photo_slip_manual_review' };
  }

  if (ocrResult.amountMinorThb < intent.payable_minor_amount) {
    await db
      .prepare(
        "UPDATE seller_qr_payment_intents SET status = 'UNDERPAID', paid_minor_amount = ?, buyer_proof_ref = ?, updated_at = ? WHERE id = ? AND status = 'PENDING'"
      )
      .bind(ocrResult.amountMinorThb, ocrResult.transRef, nowIso, intent.id)
      .run();
    await clearCheckoutWizardSession(db, seller.id, chatId);
    await senders.sendMessage(chatId, tBot(lang, 'slipUnderpaid'));
    return { handled: true, action: 'photo_slip_underpaid' };
  }

  // Audit Fix #4: settleUniversalQrIntentAtomic -> settleDirectGatewayOrders ALREADY triggers
  // notifySellerTelegramBotOrderSettled at seller_gateway_shared.ts:1498 (zero duplicate send!).
  const settleRes = await settleUniversalQrIntentAtomic({
    db,
    env,
    intent,
    paidMinorAmount: ocrResult.amountMinorThb,
    gatewayTransId: `${namespace}:${ocrResult.transRef}`,
    actorTag: `tg_bot_slip_ocr:${gateway.provider_code.toLowerCase()}`,
  });

  await clearCheckoutWizardSession(db, seller.id, chatId);

  if (!settleRes.settled && !settleRes.alreadyPaid) {
    await senders.sendMessage(chatId, tBot(lang, 'slipInvalidOrRejected', { reason: 'Order could not be settled' }));
    return { handled: true, action: 'photo_slip_settle_failed' };
  }

  return { handled: true, action: 'photo_slip_settled' };
}
