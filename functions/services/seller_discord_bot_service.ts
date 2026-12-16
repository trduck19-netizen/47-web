/**
 * Dual-Mode Serverless Discord Sales Bot Service (v1.2 Final — Gold Master)
 *
 * - Mode 1 (`PLATFORM_SHARED`): Single official Universal Mall Discord Bot supporting BOTH:
 *     (a) Linked Shop Mode (`/link-shop <code>` binds a guild to one ACTIVE seller)
 *     (b) Global Mall / DM Mode (unlinked community servers & 1-1 DMs browse/search all ACTIVE shops
 *         via `getPublicReadDb`, ranked by AUTO_VAULT stock + active direct gateway + reputation_score)
 * - Mode 2 (`BYO_BOT`): Per-Seller branded Discord Bot with RAM Isolate Cache (5m TTL for public_key)
 *     + Negative-Cache (60s) + RAM invalid-signature throttling (ZERO D1 writes on spoofed signatures),
 *     live D1 check for approval_status/admin_locked after Ed25519 pass (0s global lock effect),
 *     and PING (type: 1) passthrough even while PENDING/disabled so Discord Developer Portal Save succeeds.
 * - Zero VPS, zero discord.js/tweetnacl ($0 Cloudflare Pages Functions + D1).
 * - Multi-gateway P2P checkout (SePay VietQR, MoMo, Crypto X402_DIRECT with Modal type: 9 & 202 Recheck,
 *   Direct Alipay server-side payUrl), 15-minute hold expiry via `checkAndExpireSellerOrdersD1`,
 *   Ephemeral auto-delivery (works even with DMs disabled), DM fallback, and in-Discord 24h SLA Warranty Modal
 *   writing atomically to `seller_disputes`.
 */

import { bumpCatalogEpochCoalesced, checkAnyProductStockDepleted } from './cache_service';
import { computeDisputeSlaDeadlineIso } from './contract_sla_service';
import { getPublicReadDb } from './d1_read_replica_service';
import { checkAndExpireSellerOrdersD1, getSettingD1, syncSettingMemoryCacheAfterConfirmedWrite } from './d1_service';
import {
  DiscordBotLocale,
  hasDiscordGuildAdminPermission,
  isValidDiscordPublicKeyHex,
  isValidDiscordSnowflake,
  isValidDiscordWebhookUrl,
  maskDiscordToken,
  maskDiscordWebhookUrl,
  resolveDiscordLocale,
  sanitizeDiscordText,
} from './discord_crypto_utils';
import { convertVndToMinorUnits, getFxRates } from './fx_rate_service';
import { decryptCode, getMarketplaceConfig } from './marketplace_service';
import {
  SellerAlipayConfigRow,
  createAlipayPaymentSession,
  evaluateSellerAlipayEligibility,
} from './seller_alipay_service';
import {
  SellerCryptoConfigRow,
  buildX402PaymentChallenge,
  evaluateSellerCryptoEligibility,
  normalizeCryptoProvider,
  normalizeX402Network,
  verifyAndSettleX402DirectPayment,
} from './seller_crypto_service';
import {
  decryptGatewaySecret,
  encryptGatewaySecret,
  hashSecretSha256,
  timingSafeEqualStr,
} from './seller_gateway_shared';
import {
  SellerMomoConfigRow,
  createMomoPaymentSession,
  evaluateSellerMomoEligibility,
} from './seller_momo_service';
import {
  SellerSepayConfigRow,
  buildSepayQrUrl,
  evaluateSellerQrEligibility,
  generateShopQrGroupCode,
} from './seller_sepay_service';

export const SETTING_SELLER_DISCORD_GLOBAL_ENABLED = 'seller_discord_bot_global_enabled';
export const SETTING_SELLER_DISCORD_REQUIRE_APPROVAL = 'seller_discord_bot_require_approval';
export const SETTING_SELLER_DISCORD_BYO_REQUIRE_PRO = 'seller_discord_byo_require_pro';

export const MAX_PENDING_DISCORD_ORDERS_PER_USER = 2;
export const DISCORD_ORDER_HOLD_MINUTES = 15;
export const DISCORD_LINK_TOKEN_TTL_MINUTES = 10;
export const DISCORD_PRODUCTS_PER_PAGE = 6;
export const DISCORD_API_TIMEOUT_MS = 8000;
export const DISCORD_WEBHOOK_TIMEOUT_MS = 5000;
export const DISCORD_LOW_STOCK_THRESHOLD = 3;
export const DISCORD_EPHEMERAL_FLAG = 64;

const DISCORD_API_BASE = 'https://discord.com/api/v10';
const BYO_PUBKEY_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const BYO_NEGATIVE_CACHE_TTL_MS = 60 * 1000; // 60 seconds
const BYO_CACHE_MAX_ENTRIES = 1000;

export type SellerDiscordBotMode = 'PLATFORM_SHARED' | 'BYO_BOT' | 'BOTH';
export type SellerDiscordApprovalStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
export type ProductDiscordChannelMode = 'BOT_CHAT_DIRECT' | 'STORE_LINK_REDIRECT' | 'HIDDEN';
export type DiscordGatewayChoice = 'SEPAY' | 'MOMO' | 'X402_DIRECT' | 'ALIPAY';

export interface SellerDiscordServiceEnv {
  DB?: D1Database;
  JWT_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
  DISCORD_PLATFORM_APP_ID?: string;
  DISCORD_PLATFORM_PUBLIC_KEY?: string;
  DISCORD_PLATFORM_BOT_TOKEN?: string;
  [key: string]: unknown;
}

export interface SellerDiscordGlobalPolicy {
  global_enabled: boolean;
  require_approval: boolean;
  byo_require_pro: boolean;
  state: 'OK' | 'READ_ERROR';
}

export interface SellerDiscordBotRow {
  seller_id: string;
  mode: SellerDiscordBotMode;
  bot_public_id: string | null;
  application_id: string | null;
  public_key: string | null;
  bot_token_encrypted: string | null;
  bot_token_hash: string | null;
  bot_token_prefix: string | null;
  bot_username: string | null;
  is_enabled: number;
  approval_status: SellerDiscordApprovalStatus;
  approval_note: string | null;
  approved_by: string | null;
  approved_at: string | null;
  admin_locked: number;
  admin_lock_reason: string | null;
  admin_locked_by: string | null;
  admin_locked_at: string | null;
  default_lang: DiscordBotLocale;
  welcome_message_vi: string | null;
  welcome_message_en: string | null;
  support_contact: string | null;
  owner_webhook_url_encrypted: string | null;
  owner_webhook_prefix: string | null;
  notify_new_order: number;
  notify_low_stock: number;
  notify_new_dispute: number;
  commands_synced_at: string | null;
  last_interaction_at: string | null;
  last_error: string | null;
  total_bot_orders: number;
  total_bot_revenue_vnd: number;
  created_at: string;
  updated_at: string;
}

export interface SellerDiscordGuildLinkRow {
  id: string;
  seller_id: string;
  guild_id: string;
  guild_name: string | null;
  channel_id: string | null;
  panel_message_id: string | null;
  bot_mode: 'PLATFORM_SHARED' | 'BYO_BOT';
  linked_by_discord_user_id: string;
  linked_at: string;
  is_active: number;
}

export interface SellerDiscordSessionRow {
  id: string;
  seller_id: string;
  parent_order_id: string;
  order_id: string;
  order_code: string;
  bot_mode: 'PLATFORM_SHARED' | 'BYO_BOT';
  application_id: string;
  discord_user_id: string;
  guild_id: string | null;
  channel_id: string | null;
  interaction_token_encrypted: string | null;
  token_expires_at: string;
  x402_pending_tx_hash: string | null;
  dispute_id: string | null;
  delivery_status: 'PENDING' | 'DELIVERED_EPHEMERAL' | 'DELIVERED_DM' | 'EXPIRED_WEB_ONLY' | 'CANCELLED_EXPIRED';
  delivered_at: string | null;
  created_at: string;
}

export interface DiscordProductView {
  id: string;
  seller_id: string;
  seller_name: string;
  seller_slug: string;
  seller_reputation: number;
  name: string;
  price_core: number;
  product_type: string;
  fulfillment_mode: string;
  is_affiliate: number;
  variant_count: number;
  requires_buyer_note: number;
  in_stock_codes: number;
  channel_mode: ProductDiscordChannelMode;
  channel_reason: string;
  active_gateways: DiscordGatewayChoice[];
}

export interface DiscordCopyPack {
  globalDisabled: string;
  botInactive: string;
  shopNotActive: string;
  guildAdminOnly: string;
  linkCodeInvalid: string;
  linkSuccess: (shopName: string, guildName: string) => string;
  unlinkSuccess: string;
  unlinkNotLinked: string;
  noProducts: string;
  panelTitle: (shopName: string) => string;
  globalPanelTitle: string;
  panelDesc: string;
  selectProductPlaceholder: string;
  chooseGatewayTitle: (productName: string, priceVnd: number) => string;
  noDirectGateway: string;
  openWebStoreBtn: string;
  outOfStock: string;
  pendingLimitReached: string;
  orderCreatedTitle: (orderCode: string) => string;
  sepayPayDesc: (bank: string, acc: string, holder: string, amountVnd: number, memo: string) => string;
  momoPayDesc: (amountVnd: number) => string;
  alipayPayDesc: (amountVnd: number) => string;
  x402PayDesc: (chain: string, token: string, amountDisplay: string, wallet: string) => string;
  x402SubmitBtn: string;
  x402RecheckBtn: string;
  x402ModalTitle: string;
  x402ModalLabel: string;
  x402Confirming: string;
  deliveredTitle: (orderCode: string) => string;
  deliveredBody: (productName: string, codesBlock: string, slaUrl: string) => string;
  warrantyBtn: string;
  warrantyModalTitle: string;
  warrantyReasonLabel: string;
  warrantyDetailLabel: string;
  warrantyCreated: (disputeId: string, orderCode: string) => string;
  warrantyDuplicate: string;
  orderNotFound: string;
  orderPendingPayment: (orderCode: string) => string;
  orderCancelledOrExpired: (orderCode: string, status: string) => string;
  productNotInBoundShop: string;
  helpText: string;
}

const COPY_VI: DiscordCopyPack = {
  globalDisabled: 'Hệ thống Bot bán hàng Discord tạm thời đang bảo trì. Vui lòng mua trực tiếp trên website sàn.',
  botInactive: 'Bot của gian hàng hiện đang tạm tắt hoặc chờ quản trị viên duyệt.',
  shopNotActive: 'Gian hàng này hiện không ở trạng thái hoạt động (ACTIVE).',
  guildAdminOnly: 'Chỉ Quản trị viên máy chủ Discord (Administrator / Manage Server) mới có quyền dùng lệnh này.',
  linkCodeInvalid: 'Mã liên kết không hợp lệ, đã hết hạn (10 phút) hoặc đã được sử dụng.',
  linkSuccess: (shop, guild) =>
    `Đã liên kết máy chủ **${shop}** thành công với **${guild}**! Bạn có thể gõ \`/post-panel\` trong kênh bán hàng để ghim bảng sản phẩm.`,
  unlinkSuccess: 'Đã ngắt liên kết gian hàng khỏi máy chủ Discord này. Bot quay về chế độ Chợ Toàn Sàn.',
  unlinkNotLinked: 'Máy chủ này hiện chưa liên kết với gian hàng nào.',
  noProducts: 'Hiện chưa có sản phẩm khả dụng phù hợp với yêu cầu của bạn.',
  panelTitle: (shop) => `Gian hàng ${shop} — Mua Tự Động 24/7`,
  globalPanelTitle: 'Pine Universal Mall — Chợ Đa Ngành Tự Động 24/7',
  panelDesc: 'Chọn sản phẩm bên dưới để thanh toán riêng tư (chỉ mình bạn thấy) và nhận mã tức thì trong 0 giây.',
  selectProductPlaceholder: 'Chọn sản phẩm để xem hoặc mua ngay...',
  chooseGatewayTitle: (name, vnd) =>
    `Chọn phương thức thanh toán cho **${name}** (${vnd.toLocaleString('vi-VN')}đ):`,
  noDirectGateway: 'Gian hàng chưa bật cổng thanh toán trực tiếp cho sản phẩm này. Vui lòng mở trang gian hàng trên Web.',
  openWebStoreBtn: 'Mở Trang Gian Hàng',
  outOfStock: 'Sản phẩm hiện đã hết mã trong kho. Vui lòng chọn sản phẩm khác.',
  pendingLimitReached: 'Bạn đang có tối đa 2 đơn chờ thanh toán. Vui lòng hoàn tất hoặc chờ đơn cũ hết hạn (15 phút).',
  orderCreatedTitle: (code) => `Đơn hàng ${code} — Giữ kho 15 phút`,
  sepayPayDesc: (bank, acc, holder, vnd, memo) =>
    `Quét mã VietQR bên dưới hoặc chuyển khoản chính xác:\n• Ngân hàng: **${bank}**\n• STK: \`${acc}\` (${holder})\n• Số tiền: **${vnd.toLocaleString('vi-VN')}đ**\n• Nội dung: \`${memo}\`\n\nHệ thống tự động giao mã ngay trong tin nhắn riêng tư này sau khi nhận tiền.`,
  momoPayDesc: (vnd) =>
    `Bấm nút bên dưới để thanh toán **${vnd.toLocaleString('vi-VN')}đ** qua MoMo Direct. Mã sẽ tự động trả về ngay trong tin nhắn này.`,
  alipayPayDesc: (vnd) =>
    `Bấm nút bên dưới để thanh toán **${vnd.toLocaleString('vi-VN')}đ** qua Alipay Direct. Mã sẽ tự động trả về ngay trong tin nhắn này.`,
  x402PayDesc: (chain, token, amount, wallet) =>
    `Chuyển đúng **${amount} ${token}** trên mạng **${chain}** tới ví nhận của gian hàng:\n\`${wallet}\`\n\nSau khi chuyển xong, bấm nút **Nhập TxHash** bên dưới để xác minh on-chain & nhận mã tức thì.`,
  x402SubmitBtn: 'Tôi đã chuyển Crypto (Nhập TxHash)',
  x402RecheckBtn: 'Kiểm tra lại xác nhận on-chain',
  x402ModalTitle: 'Xác minh thanh toán Crypto X402',
  x402ModalLabel: 'Mã giao dịch TxHash (0x...)',
  x402Confirming: 'Giao dịch đã xuất hiện trên mạng nhưng chưa đủ block xác nhận. Vui lòng đợi 5 giây rồi bấm **Kiểm tra lại** bên dưới.',
  deliveredTitle: (code) => `Giao hàng thành công — Đơn ${code}`,
  deliveredBody: (name, codes, url) =>
    `Sản phẩm: **${name}**\nMã nhận được:\n\`\`\`\n${codes}\n\`\`\`\nHỗ trợ & Bảo hành SLA 24h: ${url}`,
  warrantyBtn: 'Báo lỗi / Bảo hành (SLA 24h)',
  warrantyModalTitle: 'Gửi yêu cầu bảo hành SLA 24h',
  warrantyReasonLabel: 'Lý do ngắn (ví dụ: Mã không dùng được)',
  warrantyDetailLabel: 'Chi tiết lỗi / ảnh bằng chứng (nếu có)',
  warrantyCreated: (id, code) =>
    `Đã tạo phiếu bảo hành **${id}** cho đơn **${code}** (cam kết phản hồi SLA 24h). Chủ shop đã nhận thông báo và sẽ xử lý sớm nhất.`,
  warrantyDuplicate: 'Đơn hàng này đã có phiếu bảo hành đang mở hoặc không đủ điều kiện khiếu nại.',
  orderNotFound: 'Không tìm thấy đơn hàng khớp với tài khoản Discord của bạn.',
  orderPendingPayment: (code) =>
    `Đơn hàng **${code}** đang chờ thanh toán (\`PENDING_PAYMENT\`). Mã sản phẩm chỉ được mở khóa và tự động giao ngay sau khi hệ thống xác nhận thanh toán thành công.`,
  orderCancelledOrExpired: (code, status) =>
    `Đơn hàng **${code}** đã kết thúc ở trạng thái \`${status}\` và không còn hiệu lực giao mã. Vui lòng tạo đơn mới nếu bạn vẫn muốn mua.`,
  productNotInBoundShop: 'Sản phẩm này không thuộc gian hàng được gắn với máy chủ/bot Discord hiện tại.',
  helpText:
    '**Hướng dẫn Bot Pine Universal Mall:**\n• `/search <từ khóa>` — Tìm sản phẩm trên toàn sàn / gian hàng\n• `/shop [slug]` — Xem danh mục & mua hàng tức thì\n• `/buy <mã_sp>` — Mua nhanh sản phẩm\n• `/my-order <mã_đơn>` — Xem lại mã đã mua & trạng thái bảo hành\n• `/link-shop <mã>` — (Admin Server) Gắn gian hàng vào máy chủ Discord\n• `/post-panel` — (Admin Server) Ghim bảng bán hàng công khai',
};

const COPY_EN: DiscordCopyPack = {
  globalDisabled: 'Discord sales bot is temporarily under maintenance. Please order on the web storefront.',
  botInactive: 'This store bot is currently disabled or pending admin approval.',
  shopNotActive: 'This store is not currently ACTIVE.',
  guildAdminOnly: 'Only Discord Server Administrators (Administrator / Manage Server) can run this command.',
  linkCodeInvalid: 'Invalid, expired (10m), or already-used link code.',
  linkSuccess: (shop, guild) =>
    `Linked **${shop}** to **${guild}**! Run \`/post-panel\` in your storefront channel to post a public buy panel.`,
  unlinkSuccess: 'Unlinked store from this Discord server. Bot switched back to Global Mall mode.',
  unlinkNotLinked: 'This server is not linked to any store.',
  noProducts: 'No matching products available right now.',
  panelTitle: (shop) => `${shop} — Instant Auto Store 24/7`,
  globalPanelTitle: 'Pine Universal Mall — Global Digital Store 24/7',
  panelDesc: 'Pick a product below for private Ephemeral checkout (visible only to you) and instant auto delivery.',
  selectProductPlaceholder: 'Select a product to view or buy...',
  chooseGatewayTitle: (name, vnd) =>
    `Select payment method for **${name}** (VND ${vnd.toLocaleString('en-US')}):`,
  noDirectGateway: 'No direct Discord checkout gateway is enabled for this item. Please open the web storefront.',
  openWebStoreBtn: 'Open Web Storefront',
  outOfStock: 'This product is currently out of stock.',
  pendingLimitReached: 'You already have 2 pending orders. Please complete or wait 15 minutes for expiration.',
  orderCreatedTitle: (code) => `Order ${code} — Reserved for 15 minutes`,
  sepayPayDesc: (bank, acc, holder, vnd, memo) =>
    `Scan the VietQR below or transfer the exact amount:\n• Bank: **${bank}**\n• Account: \`${acc}\` (${holder})\n• Amount: **VND ${vnd.toLocaleString('en-US')}**\n• Transfer Note: \`${memo}\`\n\nYour code will appear automatically in this private message once payment clears.`,
  momoPayDesc: (vnd) =>
    `Click below to pay **VND ${vnd.toLocaleString('en-US')}** via Direct MoMo. Delivery appears right here automatically.`,
  alipayPayDesc: (vnd) =>
    `Click below to pay **VND ${vnd.toLocaleString('en-US')}** via Direct Alipay. Delivery appears right here automatically.`,
  x402PayDesc: (chain, token, amount, wallet) =>
    `Send exact **${amount} ${token}** on **${chain}** to the seller wallet:\n\`${wallet}\`\n\nAfter sending, click **Submit TxHash** below for instant on-chain verification & delivery.`,
  x402SubmitBtn: 'I Sent Crypto (Submit TxHash)',
  x402RecheckBtn: 'Re-check On-chain Confirmation',
  x402ModalTitle: 'Verify X402 Crypto Payment',
  x402ModalLabel: 'Transaction Hash (0x...)',
  x402Confirming: 'Transaction detected on-chain, waiting for block confirmations. Wait 5s then click **Re-check** below.',
  deliveredTitle: (code) => `Delivered — Order ${code}`,
  deliveredBody: (name, codes, url) =>
    `Product: **${name}**\nYour digital code(s):\n\`\`\`\n${codes}\n\`\`\`\n24h SLA Warranty & Support: ${url}`,
  warrantyBtn: 'Report Issue / 24h SLA Warranty',
  warrantyModalTitle: 'Open 24h SLA Warranty Ticket',
  warrantyReasonLabel: 'Short reason (e.g. Invalid key)',
  warrantyDetailLabel: 'Details / proof link (optional)',
  warrantyCreated: (id, code) =>
    `Warranty ticket **${id}** created for order **${code}** (24h SLA). The seller has been notified.`,
  warrantyDuplicate: 'This order already has an open warranty dispute or is not eligible.',
  orderNotFound: 'No matching order found for your Discord account.',
  orderPendingPayment: (code) =>
    `Order **${code}** is still awaiting payment (\`PENDING_PAYMENT\`). Your digital code will only be unlocked and delivered once payment is confirmed.`,
  orderCancelledOrExpired: (code, status) =>
    `Order **${code}** is closed with status \`${status}\` and is no longer eligible for code delivery. Please create a new order if needed.`,
  productNotInBoundShop: 'This product does not belong to the store bound to this Discord bot or server.',
  helpText:
    '**Pine Universal Mall Discord Bot Commands:**\n• `/search <keyword>` — Search marketplace / store products\n• `/shop [slug]` — Browse catalog & buy instantly\n• `/buy <product_id>` — Quick checkout\n• `/my-order <order_code>` — View delivered code & warranty status\n• `/link-shop <code>` — (Server Admin) Link your store to this server\n• `/post-panel` — (Server Admin) Post a public storefront panel',
};

export function getDiscordCopy(locale: DiscordBotLocale): DiscordCopyPack {
  return locale === 'vi' ? COPY_VI : COPY_EN;
}

export function generateDiscordRandomHex(byteLen = 12): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

export function buildDiscordWebhookEndpointUrl(origin: string, botPublicId: string): string {
  return `${origin.replace(/\/+$/, '')}/api/webhooks/discord/seller/${encodeURIComponent(botPublicId)}`;
}

export function buildDiscordPlatformInviteUrl(appId?: string | null): string | null {
  const clean = String(appId || '').trim();
  if (!isValidDiscordSnowflake(clean)) return null;
  return `https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(clean)}&permissions=18432&scope=bot%20applications.commands`;
}

export function buildDiscordStoreWebUrl(
  origin: string,
  sellerSlug: string,
  productId?: string,
  lang: DiscordBotLocale = 'vi'
): string {
  const base = origin.replace(/\/+$/, '');
  const prefix = lang === 'en' ? '' : `/${lang}`;
  const path = `${prefix}/gian-hang/${encodeURIComponent(sellerSlug)}`;
  const qs = new URLSearchParams();
  if (productId) qs.set('product', productId);
  qs.set('src', 'discord_bot');
  return `${base}${path}?${qs.toString()}`;
}

// ── Mode 2 RAM Isolate Cache (public_key 5m TTL + Negative-Cache 60s, ZERO D1 write on spoof) ──

interface CachedByoPubKeyEntry {
  found: boolean;
  sellerId?: string;
  applicationId?: string;
  publicKey?: string;
  expiresAt: number;
}

const byoPubKeyCache = new Map<string, CachedByoPubKeyEntry>();

export function invalidateDiscordByoCache(botPublicId?: string | null): void {
  if (!botPublicId) {
    byoPubKeyCache.clear();
    return;
  }
  byoPubKeyCache.delete(String(botPublicId).trim());
}

export function resetDiscordBotCachesForTests(): void {
  byoPubKeyCache.clear();
}

export async function lookupByoBotPublicKeyCached(
  db: D1Database,
  botPublicId: string,
  nowMs = Date.now()
): Promise<{ found: boolean; sellerId?: string; applicationId?: string; publicKey?: string; fromCache: boolean }> {
  const key = String(botPublicId || '').trim();
  const cached = byoPubKeyCache.get(key);
  if (cached && cached.expiresAt > nowMs) {
    return {
      found: cached.found,
      sellerId: cached.sellerId,
      applicationId: cached.applicationId,
      publicKey: cached.publicKey,
      fromCache: true,
    };
  }
  if (byoPubKeyCache.size >= BYO_CACHE_MAX_ENTRIES) {
    const oldest = byoPubKeyCache.keys().next().value;
    if (oldest) byoPubKeyCache.delete(oldest);
  }
  const row = await db
    .prepare(
      `SELECT seller_id, application_id, public_key
       FROM seller_discord_bots
       WHERE bot_public_id = ? AND public_key IS NOT NULL
       LIMIT 1`
    )
    .bind(key)
    .first<{ seller_id: string; application_id: string | null; public_key: string | null }>()
    .catch(() => null);

  if (!row || !row.public_key) {
    byoPubKeyCache.set(key, { found: false, expiresAt: nowMs + BYO_NEGATIVE_CACHE_TTL_MS });
    return { found: false, fromCache: false };
  }
  const entry: CachedByoPubKeyEntry = {
    found: true,
    sellerId: row.seller_id,
    applicationId: row.application_id || undefined,
    publicKey: row.public_key,
    expiresAt: nowMs + BYO_PUBKEY_CACHE_TTL_MS,
  };
  byoPubKeyCache.set(key, entry);
  return { ...entry, fromCache: false };
}

// ── Global Policy (bypassCache = true, fail-safe) ──

function parseBoolSetting(raw: unknown, fallback: boolean): boolean {
  if (raw === true || raw === 'true' || raw === 1 || raw === '1') return true;
  if (raw === false || raw === 'false' || raw === 0 || raw === '0') return false;
  return fallback;
}

export async function getSellerDiscordBotGlobalPolicy(db: D1Database): Promise<SellerDiscordGlobalPolicy> {
  try {
    const [rawGlobal, rawApprove, rawPro] = await Promise.all([
      getSettingD1(db, SETTING_SELLER_DISCORD_GLOBAL_ENABLED, 'true', true),
      getSettingD1(db, SETTING_SELLER_DISCORD_REQUIRE_APPROVAL, 'true', true),
      getSettingD1(db, SETTING_SELLER_DISCORD_BYO_REQUIRE_PRO, 'false', true),
    ]);
    return {
      global_enabled: parseBoolSetting(rawGlobal, true),
      require_approval: parseBoolSetting(rawApprove, true),
      byo_require_pro: parseBoolSetting(rawPro, false),
      state: 'OK',
    };
  } catch {
    return {
      global_enabled: false,
      require_approval: true,
      byo_require_pro: false,
      state: 'READ_ERROR',
    };
  }
}

export async function setSellerDiscordBotGlobalPolicy(
  db: D1Database,
  patch: Partial<{ global_enabled: boolean; require_approval: boolean; byo_require_pro: boolean }>
): Promise<SellerDiscordGlobalPolicy> {
  const nowIso = new Date().toISOString();
  const pairs: Array<[string, string]> = [];
  if (typeof patch.global_enabled === 'boolean') {
    pairs.push([SETTING_SELLER_DISCORD_GLOBAL_ENABLED, patch.global_enabled ? 'true' : 'false']);
  }
  if (typeof patch.require_approval === 'boolean') {
    pairs.push([SETTING_SELLER_DISCORD_REQUIRE_APPROVAL, patch.require_approval ? 'true' : 'false']);
  }
  if (typeof patch.byo_require_pro === 'boolean') {
    pairs.push([SETTING_SELLER_DISCORD_BYO_REQUIRE_PRO, patch.byo_require_pro ? 'true' : 'false']);
  }
  if (pairs.length > 0) {
    await db.batch(
      pairs.map(([k, v]) =>
        db
          .prepare(
            `INSERT INTO system_settings (key, value, updated_at)
             VALUES (?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
          )
          .bind(k, v, nowIso)
      )
    );
    for (const [k, v] of pairs) {
      syncSettingMemoryCacheAfterConfirmedWrite(k, v);
    }
  }
  return getSellerDiscordBotGlobalPolicy(db);
}

// ── Platform Bot Hijack Protection ──

export async function isPlatformDiscordBotConflict(
  env: SellerDiscordServiceEnv,
  candidate: { applicationId?: string; publicKey?: string; botToken?: string }
): Promise<boolean> {
  const platAppId = String(env.DISCORD_PLATFORM_APP_ID || '').trim();
  const platPubKey = String(env.DISCORD_PLATFORM_PUBLIC_KEY || '').trim().toLowerCase();
  const platToken = String(env.DISCORD_PLATFORM_BOT_TOKEN || '').trim();

  if (platAppId && candidate.applicationId && candidate.applicationId.trim() === platAppId) return true;
  if (platPubKey && candidate.publicKey && candidate.publicKey.trim().toLowerCase() === platPubKey) return true;
  if (platToken && candidate.botToken) {
    const [h1, h2] = await Promise.all([hashSecretSha256(platToken), hashSecretSha256(candidate.botToken.trim())]);
    if (timingSafeEqualStr(h1, h2)) return true;
  }
  return false;
}

export function getPlatformDiscordConfigStatus(env: SellerDiscordServiceEnv): {
  configured: boolean;
  app_id: string | null;
  public_key_prefix: string | null;
  has_bot_token: boolean;
  invite_url: string | null;
} {
  const appId = String(env.DISCORD_PLATFORM_APP_ID || '').trim();
  const pubKey = String(env.DISCORD_PLATFORM_PUBLIC_KEY || '').trim();
  const botToken = String(env.DISCORD_PLATFORM_BOT_TOKEN || '').trim();
  const configured = isValidDiscordSnowflake(appId) && isValidDiscordPublicKeyHex(pubKey) && botToken.length >= 20;
  return {
    configured,
    app_id: isValidDiscordSnowflake(appId) ? appId : null,
    public_key_prefix: isValidDiscordPublicKeyHex(pubKey) ? `${pubKey.slice(0, 8)}••••${pubKey.slice(-4)}` : null,
    has_bot_token: botToken.length >= 20,
    invite_url: configured ? buildDiscordPlatformInviteUrl(appId) : null,
  };
}

// ── Discord REST API Helpers (Always allowed_mentions: { parse: [] }) ──

export function buildDiscordSlashCommandDefinitions(isPlatformBot: boolean): Array<Record<string, unknown>> {
  const common: Array<Record<string, unknown>> = [
    {
      name: 'shop',
      description: 'Browse products & buy instantly / Xem gian hàng và mua ngay',
      options: isPlatformBot
        ? [
            {
              type: 3,
              name: 'shop_slug',
              description: 'Optional store slug (leave blank for linked store or Global Mall)',
              required: false,
            },
          ]
        : [],
    },
    {
      name: 'search',
      description: 'Search products by keyword / Tìm sản phẩm theo từ khóa',
      options: [
        {
          type: 3,
          name: 'keyword',
          description: 'Search query / Từ khóa tìm kiếm',
          required: true,
        },
      ],
    },
    {
      name: 'buy',
      description: 'Quick buy a product by ID / Mua nhanh sản phẩm',
      options: [
        {
          type: 3,
          name: 'product_id',
          description: 'Product ID / Mã sản phẩm',
          required: true,
        },
      ],
    },
    {
      name: 'my-order',
      description: 'View your delivered order & warranty / Tra cứu đơn & bảo hành',
      options: [
        {
          type: 3,
          name: 'order_code',
          description: 'Order code (optional — omit for latest order)',
          required: false,
        },
      ],
    },
    {
      name: 'post-panel',
      description: '(Server Admin) Post public storefront buy panel in this channel',
      default_member_permissions: String(0x20),
    },
    {
      name: 'help',
      description: 'Show Discord store bot commands / Hướng dẫn lệnh Bot bán hàng',
    },
  ];
  if (isPlatformBot) {
    common.push(
      {
        name: 'link-shop',
        description: '(Server Admin) Link your Universal Mall store using a 10m code',
        default_member_permissions: String(0x20),
        options: [
          {
            type: 3,
            name: 'code',
            description: 'One-time link code from Seller Portal (e.g. PUM-XXXX-XXXX)',
            required: true,
          },
        ],
      },
      {
        name: 'unlink-shop',
        description: '(Server Admin) Unlink store from this Discord server',
        default_member_permissions: String(0x20),
      }
    );
  }
  return common;
}

async function discordRestJson(
  url: string,
  init: { method: string; botToken?: string; body?: Record<string, unknown>; timeoutMs?: number },
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; status: number; data: any; error?: string }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'PineUniversalMallBot (https://universal-mall-shop.pages.dev, 1.2)',
  };
  if (init.botToken) headers['Authorization'] = `Bot ${init.botToken}`;
  const payload = init.body ? { allowed_mentions: { parse: [] }, ...init.body } : undefined;
  try {
    const res = await fetchImpl(url, {
      method: init.method,
      headers,
      body: payload ? JSON.stringify(payload) : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(init.timeoutMs ?? DISCORD_API_TIMEOUT_MS),
    });
    const text = await res.text().catch(() => '');
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text.slice(0, 300) };
    }
    return {
      ok: res.ok,
      status: res.status,
      data,
      ...(res.ok ? {} : { error: String(data?.message || `Discord HTTP ${res.status}`) }),
    };
  } catch (err: any) {
    return { ok: false, status: 0, data: null, error: String(err?.message || 'Discord network error') };
  }
}

export async function discordRegisterGlobalCommands(
  appId: string,
  botToken: string,
  isPlatformBot: boolean,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; count: number; error?: string }> {
  const commands = buildDiscordSlashCommandDefinitions(isPlatformBot);
  try {
    const direct = await fetchImpl(`${DISCORD_API_BASE}/applications/${encodeURIComponent(appId)}/commands`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bot ${botToken}`,
        'User-Agent': 'PineUniversalMallBot (https://universal-mall-shop.pages.dev, 1.2)',
      },
      body: JSON.stringify(commands),
      redirect: 'manual',
      signal: AbortSignal.timeout(DISCORD_API_TIMEOUT_MS),
    });
    if (direct.ok) return { ok: true, count: commands.length };
    const errTxt = await direct.text().catch(() => '');
    return { ok: false, count: 0, error: `Discord HTTP ${direct.status}: ${errTxt.slice(0, 180)}` };
  } catch (e: any) {
    return { ok: false, count: 0, error: String(e?.message || 'Discord command sync failed') };
  }
}

export async function discordPatchOriginalInteraction(
  appId: string,
  interactionToken: string,
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; status: number; error?: string }> {
  return discordRestJson(
    `${DISCORD_API_BASE}/webhooks/${encodeURIComponent(appId)}/${encodeURIComponent(interactionToken)}/messages/@original`,
    { method: 'PATCH', body: payload },
    fetchImpl
  );
}

export async function discordSendFollowup(
  appId: string,
  interactionToken: string,
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; status: number; error?: string }> {
  return discordRestJson(
    `${DISCORD_API_BASE}/webhooks/${encodeURIComponent(appId)}/${encodeURIComponent(interactionToken)}`,
    { method: 'POST', body: payload },
    fetchImpl
  );
}

export async function discordPostChannelPanel(
  botToken: string,
  channelId: string,
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const res = await discordRestJson(
    `${DISCORD_API_BASE}/channels/${encodeURIComponent(channelId)}/messages`,
    { method: 'POST', botToken, body: payload },
    fetchImpl
  );
  return { ok: res.ok, messageId: res.data?.id ? String(res.data.id) : undefined, error: res.error };
}

export async function discordSendDmFallback(
  botToken: string,
  discordUserId: string,
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; error?: string }> {
  const dmChan = await discordRestJson(
    `${DISCORD_API_BASE}/users/@me/channels`,
    { method: 'POST', botToken, body: { recipient_id: discordUserId } },
    fetchImpl
  );
  if (!dmChan.ok || !dmChan.data?.id) {
    return { ok: false, error: dmChan.error || 'Cannot open Discord DM channel' };
  }
  // Discord /channels/{id}/messages rejects interaction-only ephemeral flags (64) with HTTP 400.
  const sanitizedPayload: Record<string, unknown> = { ...payload };
  if (typeof sanitizedPayload.flags === 'number') {
    const cleanedFlags = sanitizedPayload.flags & ~DISCORD_EPHEMERAL_FLAG;
    if (cleanedFlags === 0) {
      delete sanitizedPayload.flags;
    } else {
      sanitizedPayload.flags = cleanedFlags;
    }
  } else if ('flags' in sanitizedPayload) {
    delete sanitizedPayload.flags;
  }
  const sent = await discordRestJson(
    `${DISCORD_API_BASE}/channels/${encodeURIComponent(String(dmChan.data.id))}/messages`,
    { method: 'POST', botToken, body: sanitizedPayload },
    fetchImpl
  );
  return { ok: sent.ok, error: sent.error };
}

export async function discordSendOwnerWebhook(
  webhookUrl: string,
  embed: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; status: number; error?: string }> {
  if (!isValidDiscordWebhookUrl(webhookUrl)) {
    return { ok: false, status: 400, error: 'INVALID_DISCORD_WEBHOOK_URL' };
  }
  return discordRestJson(
    webhookUrl.trim(),
    { method: 'POST', body: { embeds: [embed] }, timeoutMs: DISCORD_WEBHOOK_TIMEOUT_MS },
    fetchImpl
  );
}

// ── Link Tokens & Guild Binding (Mode 1) ──

export async function generateDiscordShopLinkToken(params: {
  db: D1Database;
  sellerId: string;
  memberId: string;
}): Promise<{ code: string; prefix: string; expires_at: string }> {
  const rawPart = generateDiscordRandomHex(4).toUpperCase();
  const code = `PUM-${rawPart.slice(0, 4)}-${rawPart.slice(4, 8)}`;
  const tokenHash = await hashSecretSha256(code);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + DISCORD_LINK_TOKEN_TTL_MINUTES * 60 * 1000).toISOString();

  await params.db
    .prepare(
      `INSERT INTO seller_discord_link_tokens (token_hash, token_prefix, seller_id, created_by_member_id, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(tokenHash, code.slice(0, 8), params.sellerId, params.memberId, expiresAt, now.toISOString())
    .run();

  return { code, prefix: code.slice(0, 8), expires_at: expiresAt };
}

export async function redeemDiscordShopLinkToken(params: {
  db: D1Database;
  rawCode: string;
  guildId: string;
  guildName: string;
  discordUserId: string;
}): Promise<{ ok: boolean; sellerId?: string; shopName?: string; errorCode?: string }> {
  const cleanCode = String(params.rawCode || '').trim().toUpperCase();
  if (!cleanCode || !isValidDiscordSnowflake(params.guildId)) {
    return { ok: false, errorCode: 'INVALID_CODE_OR_GUILD' };
  }
  const tokenHash = await hashSecretSha256(cleanCode);
  const nowIso = new Date().toISOString();

  const tokenRow = await params.db
    .prepare(
      `SELECT t.token_hash, t.seller_id, t.expires_at, t.used_at, s.name AS shop_name, s.status AS seller_status, COALESCE(s.fraud_banned, 0) AS fraud_banned
       FROM seller_discord_link_tokens t
       JOIN sellers s ON s.id = t.seller_id AND s.deleted_at IS NULL
       WHERE t.token_hash = ?
       LIMIT 1`
    )
    .bind(tokenHash)
    .first<{
      token_hash: string;
      seller_id: string;
      expires_at: string;
      used_at: string | null;
      shop_name: string;
      seller_status: string;
      fraud_banned: number;
    }>();

  if (!tokenRow || tokenRow.used_at || tokenRow.expires_at <= nowIso) {
    return { ok: false, errorCode: 'TOKEN_INVALID_OR_EXPIRED' };
  }
  if (tokenRow.seller_status !== 'ACTIVE' || Number(tokenRow.fraud_banned) === 1) {
    return { ok: false, errorCode: 'SELLER_NOT_ACTIVE' };
  }

  const linkId = `sdgl_${Date.now()}_${generateDiscordRandomHex(4)}`;
  try {
    await params.db.batch([
      params.db
        .prepare(
          `SELECT CASE WHEN (
             SELECT COUNT(*) FROM seller_discord_link_tokens
             WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?
           ) = 1 THEN 1 ELSE json('{"bad_invariant') END`
        )
        .bind(tokenHash, nowIso),
      params.db
        .prepare(
          `UPDATE seller_discord_link_tokens
           SET used_at = ?, used_guild_id = ?
           WHERE token_hash = ? AND used_at IS NULL`
        )
        .bind(nowIso, params.guildId, tokenHash),
      params.db
        .prepare(
          `INSERT INTO seller_discord_guild_links (
             id, seller_id, guild_id, guild_name, bot_mode, linked_by_discord_user_id, linked_at, is_active
           ) VALUES (?, ?, ?, ?, 'PLATFORM_SHARED', ?, ?, 1)
           ON CONFLICT(guild_id) DO UPDATE SET
             seller_id = excluded.seller_id,
             guild_name = excluded.guild_name,
             bot_mode = 'PLATFORM_SHARED',
             linked_by_discord_user_id = excluded.linked_by_discord_user_id,
             linked_at = excluded.linked_at,
             is_active = 1`
        )
        .bind(linkId, tokenRow.seller_id, params.guildId, sanitizeDiscordText(params.guildName, 100), params.discordUserId, nowIso),
      params.db
        .prepare(
          `INSERT OR IGNORE INTO seller_discord_bots (seller_id, mode, is_enabled, approval_status, created_at, updated_at)
           VALUES (?, 'PLATFORM_SHARED', 1, 'APPROVED', ?, ?)`
        )
        .bind(tokenRow.seller_id, nowIso, nowIso),
    ]);
  } catch (err: any) {
    if (/malformed JSON/i.test(String(err?.message || ''))) {
      return { ok: false, errorCode: 'TOKEN_ALREADY_USED' };
    }
    throw err;
  }

  return { ok: true, sellerId: tokenRow.seller_id, shopName: tokenRow.shop_name };
}

// ── Active Direct Gateways & Channel Classifier ──

export async function getSellerActiveDiscordGateways(
  db: D1Database,
  sellerId: string
): Promise<{
  gateways: DiscordGatewayChoice[];
  sepayCfg: SellerSepayConfigRow | null;
  momoCfg: SellerMomoConfigRow | null;
  cryptoCfg: SellerCryptoConfigRow | null;
  alipayCfg: SellerAlipayConfigRow | null;
  hasUniversalQr: boolean;
}> {
  const [marketplaceConfig, sepayCfg, momoCfg, cryptoCfg, alipayCfg, uqrCountRow] = await Promise.all([
    getMarketplaceConfig(db),
    db.prepare('SELECT * FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1').bind(sellerId).first<SellerSepayConfigRow>().catch(() => null),
    db.prepare('SELECT * FROM seller_momo_config WHERE seller_id = ? LIMIT 1').bind(sellerId).first<SellerMomoConfigRow>().catch(() => null),
    db.prepare('SELECT * FROM seller_crypto_config WHERE seller_id = ? LIMIT 1').bind(sellerId).first<SellerCryptoConfigRow>().catch(() => null),
    db.prepare('SELECT * FROM seller_alipay_config WHERE seller_id = ? LIMIT 1').bind(sellerId).first<SellerAlipayConfigRow>().catch(() => null),
    db
      .prepare('SELECT COUNT(*) AS cnt FROM seller_qr_gateways WHERE seller_id = ? AND is_enabled = 1 AND admin_locked = 0')
      .bind(sellerId)
      .first<{ cnt: number }>()
      .catch(() => ({ cnt: 0 })),
  ]);

  const gateways: DiscordGatewayChoice[] = [];
  if (evaluateSellerQrEligibility({ sepayConfig: sepayCfg, marketplaceConfig }).eligible) {
    gateways.push('SEPAY');
  }
  if (evaluateSellerMomoEligibility({ momoConfig: momoCfg, marketplaceConfig }).eligible) {
    gateways.push('MOMO');
  }
  if (
    cryptoCfg &&
    normalizeCryptoProvider(cryptoCfg.provider) === 'X402_DIRECT' &&
    evaluateSellerCryptoEligibility({ cryptoConfig: cryptoCfg, marketplaceConfig }).eligible
  ) {
    gateways.push('X402_DIRECT');
  }
  if (evaluateSellerAlipayEligibility({ alipayConfig: alipayCfg, marketplaceConfig }).eligible) {
    gateways.push('ALIPAY');
  }
  return { gateways, sepayCfg, momoCfg, cryptoCfg, alipayCfg, hasUniversalQr: Number(uqrCountRow?.cnt || 0) > 0 };
}

function countVariantsJson(raw: unknown): number {
  const s = String(raw || '').trim();
  if (!s || s === '[]' || s === '{}') return 0;
  try {
    const parsed = JSON.parse(s);
    if (Array.isArray(parsed)) return parsed.length;
    if (parsed && typeof parsed === 'object') return Object.keys(parsed).length;
  } catch {}
  return 0;
}

export function classifyProductForDiscord(row: {
  product_type?: string | null;
  fulfillment_mode?: string | null;
  is_affiliate?: number | null;
  variant_count?: number | null;
  variants_json?: string | null;
  requires_buyer_note?: number | null;
  buyer_note_prompt?: string | null;
  billing_mode?: string | null;
  has_active_gateway: boolean;
}): { mode: ProductDiscordChannelMode; reason: string } {
  const fm = String(row.fulfillment_mode || 'AUTO_VAULT').toUpperCase();
  const pt = String(row.product_type || 'digital').toLowerCase();
  if (fm === 'EXTERNAL_LINK') return { mode: 'STORE_LINK_REDIRECT', reason: 'EXTERNAL_LINK' };
  if (Number(row.is_affiliate || 0) === 1) return { mode: 'STORE_LINK_REDIRECT', reason: 'AFFILIATE_PRODUCT' };
  if (pt === 'physical' || fm === 'SHIPPING') return { mode: 'STORE_LINK_REDIRECT', reason: 'PHYSICAL_PRODUCT' };
  const vCount = Number(row.variant_count || 0) || countVariantsJson(row.variants_json);
  if (vCount > 0) return { mode: 'STORE_LINK_REDIRECT', reason: 'HAS_VARIANTS' };
  const reqNote = Number(row.requires_buyer_note || 0) === 1 || Boolean(String(row.buyer_note_prompt || '').trim());
  if (reqNote) return { mode: 'STORE_LINK_REDIRECT', reason: 'REQUIRES_BUYER_NOTE' };
  if (fm !== 'AUTO_VAULT') return { mode: 'STORE_LINK_REDIRECT', reason: 'NON_AUTO_VAULT' };
  const bm = String(row.billing_mode || 'ONE_TIME').toUpperCase();
  if (bm !== 'ONE_TIME') return { mode: 'STORE_LINK_REDIRECT', reason: 'SUBSCRIPTION_BILLING' };
  if (!row.has_active_gateway) return { mode: 'STORE_LINK_REDIRECT', reason: 'NO_DIRECT_GATEWAY' };
  return { mode: 'BOT_CHAT_DIRECT', reason: 'AUTO_VAULT_READY' };
}

export async function listSellerProductsWithDiscordChannels(
  db: D1Database,
  sellerId: string
): Promise<DiscordProductView[]> {
  const { gateways } = await getSellerActiveDiscordGateways(db, sellerId);
  const res = await db
    .prepare(
      `SELECT sp.id, sp.seller_id, sp.name, sp.price_core,
              COALESCE(sp.product_type, 'digital') AS product_type,
              COALESCE(sp.fulfillment_mode, 'AUTO_VAULT') AS fulfillment_mode,
              COALESCE(sp.is_affiliate, 0) AS is_affiliate,
              CASE WHEN TRIM(COALESCE(sp.buyer_note_prompt, '')) != '' THEN 1 ELSE 0 END AS requires_buyer_note,
              COALESCE(sp.billing_mode, 'ONE_TIME') AS billing_mode,
              sp.variants_json,
              s.name AS seller_name, s.slug AS seller_slug, COALESCE(s.reputation_score, 100) AS seller_reputation,
              (SELECT COUNT(*) FROM seller_codes sc WHERE sc.product_id = sp.id AND sc.status = 'IN_STOCK' AND sc.deleted_at IS NULL) AS in_stock_codes
       FROM seller_products sp
       JOIN sellers s ON s.id = sp.seller_id AND s.deleted_at IS NULL
       WHERE sp.seller_id = ?
         AND sp.status IN ('APPROVED', 'ACTIVE')
         AND COALESCE(sp.is_paused, 0) = 0
         AND sp.deleted_at IS NULL
       ORDER BY in_stock_codes DESC, sp.created_at DESC
       LIMIT 30`
    )
    .bind(sellerId)
    .all<any>();

  return (res.results || []).map((r) => {
    const cls = classifyProductForDiscord({ ...r, has_active_gateway: gateways.length > 0 });
    return {
      id: String(r.id),
      seller_id: String(r.seller_id),
      seller_name: String(r.seller_name || ''),
      seller_slug: String(r.seller_slug || ''),
      seller_reputation: Number(r.seller_reputation || 100),
      name: String(r.name || ''),
      price_core: Number(r.price_core || 0),
      product_type: String(r.product_type || 'digital'),
      fulfillment_mode: String(r.fulfillment_mode || 'AUTO_VAULT'),
      is_affiliate: Number(r.is_affiliate || 0),
      variant_count: countVariantsJson(r.variants_json),
      requires_buyer_note: Number(r.requires_buyer_note || 0),
      in_stock_codes: Number(r.in_stock_codes || 0),
      channel_mode: cls.mode,
      channel_reason: cls.reason,
      active_gateways: gateways,
    };
  });
}

/**
 * Mode 1 Global Mall / DM Discovery (reads via `getPublicReadDb` replica).
 * Ranks ALL ACTIVE products of ACTIVE shops, prioritizing:
 *   1. AUTO_VAULT in-stock + active direct payment gateway
 *   2. Higher seller `reputation_score`
 *   3. Newest listings
 */
export async function searchGlobalMallDiscordProducts(
  env: SellerDiscordServiceEnv,
  options: { keyword?: string; sellerId?: string; shopSlug?: string; limit?: number }
): Promise<DiscordProductView[]> {
  const baseDb = env.DB;
  if (!baseDb) return [];
  const readDb = getPublicReadDb(env) || baseDb;
  const kw = String(options.keyword || '').trim().toLowerCase();
  const limit = Math.min(30, Math.max(1, options.limit || 24));

  const conditions: string[] = [
    `s.status = 'ACTIVE'`,
    `COALESCE(s.fraud_banned, 0) = 0`,
    `COALESCE(s.is_vacation, 0) = 0`,
    `s.deleted_at IS NULL`,
    `sp.status IN ('APPROVED', 'ACTIVE')`,
    `COALESCE(sp.is_paused, 0) = 0`,
    `sp.deleted_at IS NULL`,
  ];
  const binds: unknown[] = [];
  if (options.sellerId) {
    conditions.push(`sp.seller_id = ?`);
    binds.push(options.sellerId);
  }
  if (options.shopSlug) {
    conditions.push(`LOWER(s.slug) = ?`);
    binds.push(options.shopSlug.trim().toLowerCase());
  }
  if (kw) {
    conditions.push(`(LOWER(sp.name) LIKE ? OR LOWER(COALESCE(sp.description, '')) LIKE ? OR LOWER(s.name) LIKE ?)`);
    const like = `%${kw}%`;
    binds.push(like, like, like);
  }

  const res = await readDb
    .prepare(
      `SELECT sp.id, sp.seller_id, sp.name, sp.price_core,
              COALESCE(sp.product_type, 'digital') AS product_type,
              COALESCE(sp.fulfillment_mode, 'AUTO_VAULT') AS fulfillment_mode,
              COALESCE(sp.is_affiliate, 0) AS is_affiliate,
              CASE WHEN TRIM(COALESCE(sp.buyer_note_prompt, '')) != '' THEN 1 ELSE 0 END AS requires_buyer_note,
              COALESCE(sp.billing_mode, 'ONE_TIME') AS billing_mode,
              sp.variants_json,
              s.name AS seller_name, s.slug AS seller_slug, COALESCE(s.reputation_score, 100) AS seller_reputation,
              (SELECT COUNT(*) FROM seller_codes sc WHERE sc.product_id = sp.id AND sc.status = 'IN_STOCK' AND sc.deleted_at IS NULL) AS in_stock_codes,
              (
                CASE WHEN EXISTS (SELECT 1 FROM seller_sepay_configs x WHERE x.seller_id = sp.seller_id AND x.is_enabled = 1 AND COALESCE(x.admin_locked, 0) = 0 AND x.webhook_key_hash IS NOT NULL AND x.bank_name != '' AND x.account_number != '') THEN 1 ELSE 0 END
                + CASE WHEN EXISTS (SELECT 1 FROM seller_momo_config x WHERE x.seller_id = sp.seller_id AND x.is_active = 1 AND COALESCE(x.admin_locked, 0) = 0) THEN 1 ELSE 0 END
                + CASE WHEN EXISTS (SELECT 1 FROM seller_crypto_config x WHERE x.seller_id = sp.seller_id AND x.is_active = 1 AND COALESCE(x.admin_locked, 0) = 0 AND UPPER(COALESCE(x.provider,'')) = 'X402_DIRECT') THEN 1 ELSE 0 END
                + CASE WHEN EXISTS (SELECT 1 FROM seller_alipay_config x WHERE x.seller_id = sp.seller_id AND x.is_active = 1 AND COALESCE(x.admin_locked, 0) = 0) THEN 1 ELSE 0 END
              ) AS active_gateway_count
       FROM seller_products sp
       JOIN sellers s ON s.id = sp.seller_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY
         (CASE WHEN COALESCE(sp.fulfillment_mode, 'AUTO_VAULT') = 'AUTO_VAULT'
                AND COALESCE(sp.is_affiliate, 0) = 0
                AND (SELECT COUNT(*) FROM seller_codes sc WHERE sc.product_id = sp.id AND sc.status = 'IN_STOCK' AND sc.deleted_at IS NULL) > 0
                AND active_gateway_count > 0
               THEN 1 ELSE 0 END) DESC,
         COALESCE(s.reputation_score, 100) DESC,
         in_stock_codes DESC,
         sp.created_at DESC
       LIMIT ?`
    )
    .bind(...binds, limit)
    .all<any>();

  return (res.results || []).map((r) => {
    const hasGw = Number(r.active_gateway_count || 0) > 0;
    const cls = classifyProductForDiscord({ ...r, has_active_gateway: hasGw });
    return {
      id: String(r.id),
      seller_id: String(r.seller_id),
      seller_name: String(r.seller_name || ''),
      seller_slug: String(r.seller_slug || ''),
      seller_reputation: Number(r.seller_reputation || 100),
      name: String(r.name || ''),
      price_core: Number(r.price_core || 0),
      product_type: String(r.product_type || 'digital'),
      fulfillment_mode: String(r.fulfillment_mode || 'AUTO_VAULT'),
      is_affiliate: Number(r.is_affiliate || 0),
      variant_count: countVariantsJson(r.variants_json),
      requires_buyer_note: Number(r.requires_buyer_note || 0),
      in_stock_codes: Number(r.in_stock_codes || 0),
      channel_mode: cls.mode,
      channel_reason: cls.reason,
      active_gateways: [],
    };
  });
}

// ── 15-Minute Hold Expiry (Reuses checkAndExpireSellerOrdersD1) ──

export async function releaseExpiredDiscordBotHolds(db: D1Database): Promise<{ expiredOrders: number; expiredSessions: number }> {
  const expiredOrders = await checkAndExpireSellerOrdersD1(db).catch(() => 0);
  const nowIso = new Date().toISOString();

  // 1) Mark Discord session CANCELLED_EXPIRED ONLY when the underlying order is EXPIRED or CANCELLED
  const sessRes = await db
    .prepare(
      `UPDATE seller_discord_bot_sessions
       SET delivery_status = 'CANCELLED_EXPIRED',
           interaction_token_encrypted = NULL
       WHERE delivery_status = 'PENDING'
         AND EXISTS (
           SELECT 1 FROM seller_orders so
           WHERE so.id = seller_discord_bot_sessions.order_id
             AND so.status IN ('EXPIRED', 'CANCELLED')
         )
         AND NOT EXISTS (
           SELECT 1 FROM seller_orders so
           WHERE so.id = seller_discord_bot_sessions.order_id
             AND so.status IN ('PAID', 'DELIVERED', 'COMPLETED', 'DISPUTED')
         )`
    )
    .run()
    .catch(() => ({ meta: { changes: 0 } }));

  // 2) When only the 15-minute Discord interaction token expires while the order is NOT expired/cancelled,
  //    wipe interaction_token_encrypted ONLY and keep delivery_status = 'PENDING' so DM fallback still works.
  await db
    .prepare(
      `UPDATE seller_discord_bot_sessions
       SET interaction_token_encrypted = NULL
       WHERE delivery_status = 'PENDING'
         AND token_expires_at <= ?
         AND interaction_token_encrypted IS NOT NULL`
    )
    .bind(nowIso)
    .run()
    .catch(() => ({ meta: { changes: 0 } }));

  return { expiredOrders, expiredSessions: Number(sessRes?.meta?.changes || 0) };
}

// ── Direct Checkout Order Creation (SePay / MoMo / X402_DIRECT / Alipay) ──

export async function createDiscordDirectOrder(params: {
  db: D1Database;
  env: SellerDiscordServiceEnv;
  origin: string;
  productId: string;
  gateway: DiscordGatewayChoice;
  botMode: 'PLATFORM_SHARED' | 'BYO_BOT';
  applicationId: string;
  discordUserId: string;
  discordUsername: string;
  boundSellerId?: string | null;
  guildId?: string | null;
  channelId?: string | null;
  interactionToken: string;
  locale: DiscordBotLocale;
  ctx?: { waitUntil?: (p: Promise<any>) => void } | null;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; payload: Record<string, unknown>; orderId?: string; parentOrderId?: string; orderCode?: string }> {
  const { db, env, origin, productId, gateway, botMode, applicationId, discordUserId, discordUsername, boundSellerId, interactionToken, locale, ctx, fetchImpl = fetch } = params;
  const copy = getDiscordCopy(locale);

  // Lazy expire stale 15-minute holds before checking pending cap
  await releaseExpiredDiscordBotHolds(db);

  const product = await db
    .prepare(
      `SELECT sp.id, sp.seller_id, sp.name, sp.price_core, sp.game_slug,
              COALESCE(sp.product_type, 'digital') AS product_type,
              COALESCE(sp.fulfillment_mode, 'AUTO_VAULT') AS fulfillment_mode,
              COALESCE(sp.is_affiliate, 0) AS is_affiliate,
              CASE WHEN TRIM(COALESCE(sp.buyer_note_prompt, '')) != '' THEN 1 ELSE 0 END AS requires_buyer_note,
              COALESCE(sp.billing_mode, 'ONE_TIME') AS billing_mode,
              sp.variants_json,
              s.name AS seller_name, s.slug AS seller_slug, s.status AS seller_status,
              COALESCE(s.fraud_banned, 0) AS fraud_banned, COALESCE(s.is_vacation, 0) AS is_vacation
       FROM seller_products sp
       JOIN sellers s ON s.id = sp.seller_id AND s.deleted_at IS NULL
       WHERE sp.id = ? AND sp.status IN ('APPROVED', 'ACTIVE') AND COALESCE(sp.is_paused, 0) = 0 AND sp.deleted_at IS NULL
       LIMIT 1`
    )
    .bind(productId)
    .first<any>();

  if (!product || product.seller_status !== 'ACTIVE' || Number(product.fraud_banned) === 1 || Number(product.is_vacation) === 1) {
    return { ok: false, payload: { flags: DISCORD_EPHEMERAL_FLAG, content: copy.shopNotActive } };
  }
  if (boundSellerId && String(product.seller_id) !== String(boundSellerId)) {
    return { ok: false, payload: { flags: DISCORD_EPHEMERAL_FLAG, content: copy.productNotInBoundShop } };
  }

  const gwInfo = await getSellerActiveDiscordGateways(db, String(product.seller_id));
  const cls = classifyProductForDiscord({ ...product, has_active_gateway: gwInfo.gateways.length > 0 });
  if (cls.mode !== 'BOT_CHAT_DIRECT' || !gwInfo.gateways.includes(gateway)) {
    const storeUrl = buildDiscordStoreWebUrl(origin, String(product.seller_slug), String(product.id), locale);
    return {
      ok: false,
      payload: {
        flags: DISCORD_EPHEMERAL_FLAG,
        content: copy.noDirectGateway,
        components: [{ type: 1, components: [{ type: 2, style: 5, label: copy.openWebStoreBtn, url: storeUrl }] }],
      },
    };
  }

  const codeRow = await db
    .prepare(
      `SELECT id FROM seller_codes
       WHERE seller_id = ? AND product_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL
       ORDER BY created_at ASC LIMIT 1`
    )
    .bind(product.seller_id, product.id)
    .first<{ id: string }>();

  if (!codeRow) {
    return { ok: false, payload: { flags: DISCORD_EPHEMERAL_FLAG, content: copy.outOfStock } };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresIso = new Date(nowMs + DISCORD_ORDER_HOLD_MINUTES * 60 * 1000).toISOString();
  const orderId = `dcb_${nowMs}_${generateDiscordRandomHex(4)}`;
  const parentOrderId = `dcpo_${nowMs}_${generateDiscordRandomHex(4)}`;
  const orderCode = `ORD-DC-${String(nowMs).slice(-6)}-${generateDiscordRandomHex(2).toUpperCase()}`;
  const parentOrderCode = `PO-DC-${String(nowMs).slice(-6)}-${generateDiscordRandomHex(3).toUpperCase()}`;
  const groupCode = generateShopQrGroupCode(nowMs);
  const buyerMemberId = `discord:${discordUserId}`;
  const buyerEmail = `discord_${discordUserId}@discord.local`;
  const priceVnd = Math.max(0, Math.round(Number(product.price_core || 0)));

  const paymentMethodMap: Record<DiscordGatewayChoice, { method: string; channel: string }> = {
    SEPAY: { method: 'SEPAY_DIRECT', channel: 'DIRECT_SEPAY' },
    MOMO: { method: 'MOMO_DIRECT', channel: 'DIRECT_MOMO' },
    X402_DIRECT: { method: 'CRYPTO_DIRECT', channel: 'DIRECT_CRYPTO' },
    ALIPAY: { method: 'ALIPAY_DIRECT', channel: 'DIRECT_ALIPAY' },
  };
  const pm = paymentMethodMap[gateway];

  const encryptedToken = await encryptGatewaySecret(interactionToken, env.MARKETPLACE_CODE_KEY);
  const sessionId = `sdbs_${nowMs}_${generateDiscordRandomHex(4)}`;

  try {
    await db.batch([
      db
        .prepare(
          `SELECT CASE WHEN (
             (SELECT status FROM seller_codes WHERE id = ? AND deleted_at IS NULL) = 'IN_STOCK'
             AND (
               SELECT COUNT(*) FROM seller_discord_bot_sessions s
               JOIN seller_orders so ON so.id = s.order_id
               WHERE s.discord_user_id = ?
                 AND so.status = 'PENDING_PAYMENT' AND so.deleted_at IS NULL
             ) < ?
           ) THEN 1 ELSE json('{"bad_invariant') END`
        )
        .bind(codeRow.id, discordUserId, MAX_PENDING_DISCORD_ORDERS_PER_USER),
      db
        .prepare(`UPDATE seller_codes SET status = 'RESERVED', order_id = ?, updated_at = ? WHERE id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL`)
        .bind(orderId, nowIso, codeRow.id),
      db
        .prepare(
          `INSERT INTO seller_parent_orders (
             id, parent_order_code, buyer_member_id, buyer_email, total_amount,
             payment_method, payment_channel, status, expires_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING_PAYMENT', ?, ?, ?)`
        )
        .bind(parentOrderId, parentOrderCode, buyerMemberId, buyerEmail, priceVnd, pm.method, pm.channel, expiresIso, nowIso, nowIso),
      db
        .prepare(
          `INSERT INTO seller_orders (
             id, order_code, parent_order_id, buyer_member_id, buyer_name, buyer_email,
             seller_id, product_id, product_name, game_slug, code_id,
             price_core, status, payment_method, payment_channel, shop_qr_group_code,
             product_type, expires_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_PAYMENT', ?, ?, ?, 'digital', ?, ?, ?)`
        )
        .bind(
          orderId,
          orderCode,
          parentOrderId,
          buyerMemberId,
          sanitizeDiscordText(discordUsername || buyerMemberId, 80),
          buyerEmail,
          product.seller_id,
          product.id,
          product.name,
          product.game_slug || 'universal-mall',
          codeRow.id,
          priceVnd,
          pm.method,
          pm.channel,
          groupCode,
          expiresIso,
          nowIso,
          nowIso
        ),
      db
        .prepare(
          `INSERT INTO seller_discord_bot_sessions (
             id, seller_id, parent_order_id, order_id, order_code, bot_mode, application_id,
             discord_user_id, guild_id, channel_id, interaction_token_encrypted, token_expires_at,
             delivery_status, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`
        )
        .bind(
          sessionId,
          product.seller_id,
          parentOrderId,
          orderId,
          orderCode,
          botMode,
          applicationId,
          discordUserId,
          params.guildId || null,
          params.channelId || null,
          encryptedToken,
          expiresIso,
          nowIso
        ),
      db
        .prepare(
          `SELECT CASE WHEN (
             (SELECT status FROM seller_codes WHERE id = ?) = 'RESERVED'
             AND (SELECT order_id FROM seller_codes WHERE id = ?) = ?
           ) THEN 1 ELSE json('{"bad_invariant') END`
        )
        .bind(codeRow.id, codeRow.id, orderId),
    ]);
  } catch (err: any) {
    if (/malformed JSON/i.test(String(err?.message || ''))) {
      return { ok: false, payload: { flags: DISCORD_EPHEMERAL_FLAG, content: copy.pendingLimitReached } };
    }
    throw err;
  }

  const depleted = await checkAnyProductStockDepleted(db, [String(product.id)]).catch(() => false);
  if (depleted) {
    await bumpCatalogEpochCoalesced(db, 'discord_bot_last_code_reserved', { forceImmediate: true, ctx }).catch(() => {});
  }

  const cleanOrigin = origin.replace(/\/+$/, '');
  const webStoreUrl = buildDiscordStoreWebUrl(cleanOrigin, String(product.seller_slug), String(product.id), locale);

  if (gateway === 'SEPAY' && gwInfo.sepayCfg) {
    const memo = `${String(gwInfo.sepayCfg.payment_prefix || 'SHP').trim()} ${groupCode}`.trim();
    const qrUrl = buildSepayQrUrl({
      bankName: gwInfo.sepayCfg.bank_name,
      accountNumber: gwInfo.sepayCfg.account_number,
      accountHolder: gwInfo.sepayCfg.account_holder,
      amount: priceVnd,
      description: memo,
    });
    return {
      ok: true,
      orderId,
      parentOrderId,
      orderCode,
      payload: {
        flags: DISCORD_EPHEMERAL_FLAG,
        embeds: [
          {
            title: copy.orderCreatedTitle(orderCode),
            description: copy.sepayPayDesc(
              gwInfo.sepayCfg.bank_name,
              gwInfo.sepayCfg.account_number,
              gwInfo.sepayCfg.account_holder || product.seller_name,
              priceVnd,
              memo
            ),
            color: 0x10b981,
            image: { url: qrUrl },
            footer: { text: `${product.seller_name} · ${orderCode}` },
          },
        ],
      },
    };
  }

  const releaseDiscordReservedOrder = async (reasonText: string) => {
    const cancelIso = new Date().toISOString();
    await db
      .batch([
        db
          .prepare(
            `UPDATE seller_codes
             SET status = 'IN_STOCK', order_id = NULL, reserved_at = NULL, updated_at = ?
             WHERE id = ? AND order_id = ? AND status = 'RESERVED'`
          )
          .bind(cancelIso, codeRow.id, orderId),
        db
          .prepare(
            `UPDATE seller_orders
             SET status = 'CANCELLED', updated_at = ?
             WHERE id = ? AND status = 'PENDING_PAYMENT'`
          )
          .bind(cancelIso, orderId),
        db
          .prepare(
            `UPDATE seller_parent_orders
             SET status = 'CANCELLED', updated_at = ?
             WHERE id = ? AND status = 'PENDING_PAYMENT'`
          )
          .bind(cancelIso, parentOrderId),
        db
          .prepare(`UPDATE seller_discord_bot_sessions SET delivery_status = 'CANCELLED' WHERE id = ?`)
          .bind(sessionId),
      ])
      .catch(() => {});
    return {
      ok: false as const,
      payload: {
        flags: DISCORD_EPHEMERAL_FLAG,
        content: reasonText,
        components: [{ type: 1, components: [{ type: 2, style: 5, label: copy.openWebStoreBtn, url: webStoreUrl }] }],
      },
    };
  };

  if (gateway === 'MOMO' && gwInfo.momoCfg) {
    const ipnUrl = `${cleanOrigin}/api/webhooks/momo/seller/${encodeURIComponent(String(product.seller_id))}`;
    const momoRes = await createMomoPaymentSession({
      cfg: gwInfo.momoCfg,
      secretKeyMaster: env.MARKETPLACE_CODE_KEY,
      orderId: groupCode,
      amountVnd: priceVnd,
      orderInfo: `${product.name}`.slice(0, 120),
      redirectUrl: webStoreUrl,
      ipnUrl,
      fetchImpl,
    }).catch((e: any) => ({ success: false, payUrl: undefined, qrCodeUrl: undefined, message: String(e?.message || '') }));

    if (!momoRes.success || (!momoRes.payUrl && !momoRes.qrCodeUrl)) {
      return await releaseDiscordReservedOrder(copy.noDirectGateway);
    }
    const targetUrl = momoRes.payUrl || webStoreUrl;
    return {
      ok: true,
      orderId,
      parentOrderId,
      orderCode,
      payload: {
        flags: DISCORD_EPHEMERAL_FLAG,
        embeds: [
          {
            title: copy.orderCreatedTitle(orderCode),
            description: copy.momoPayDesc(priceVnd),
            color: 0xd946ef,
            ...(momoRes.qrCodeUrl ? { image: { url: momoRes.qrCodeUrl } } : {}),
            footer: { text: `${product.seller_name} · ${orderCode}` },
          },
        ],
        components: [{ type: 1, components: [{ type: 2, style: 5, label: 'MoMo Direct', url: targetUrl }] }],
      },
    };
  }

  if (gateway === 'X402_DIRECT' && gwInfo.cryptoCfg) {
    const network = normalizeX402Network(gwInfo.cryptoCfg.x402_network);
    const fxRates = await getFxRates(db);
    const conv = convertVndToMinorUnits(priceVnd, 'USD', fxRates);
    const challenge = buildX402PaymentChallenge({
      sellerId: String(product.seller_id),
      walletAddress: String(gwInfo.cryptoCfg.x402_wallet_address || ''),
      network: network!,
      orderRef: groupCode,
      amountVnd: priceVnd,
      amountUsdCents: conv.amountMinor,
      resource: `${cleanOrigin}/api/seller-orders/multi/${encodeURIComponent(parentOrderId)}/x402-verify`,
    });
    return {
      ok: true,
      orderId,
      parentOrderId,
      orderCode,
      payload: {
        flags: DISCORD_EPHEMERAL_FLAG,
        embeds: [
          {
            title: copy.orderCreatedTitle(orderCode),
            description: copy.x402PayDesc(
              challenge.chain_name,
              challenge.asset_symbol,
              challenge.amount_token_display,
              challenge.pay_to
            ),
            color: 0x3b82f6,
            footer: { text: `${product.seller_name} · ${orderCode}` },
          },
        ],
        components: [
          {
            type: 1,
            components: [
              {
                type: 2,
                style: 1,
                custom_id: `dc:x402_modal:${parentOrderId}`,
                label: copy.x402SubmitBtn,
              },
            ],
          },
        ],
      },
    };
  }

  if (gateway === 'ALIPAY' && gwInfo.alipayCfg) {
    const ipnUrl = `${cleanOrigin}/api/webhooks/alipay/seller/${encodeURIComponent(String(product.seller_id))}`;
    const currencyForeign: 'CNY' | 'USD' =
      String(gwInfo.alipayCfg.settlement_currency || 'CNY').toUpperCase() === 'USD' ? 'USD' : 'CNY';
    const fxRates = await getFxRates(db);
    const conv = convertVndToMinorUnits(priceVnd, currencyForeign, fxRates);
    const aliRes = await createAlipayPaymentSession({
      cfg: gwInfo.alipayCfg,
      secretKeyMaster: env.MARKETPLACE_CODE_KEY,
      orderId: groupCode,
      amountVnd: priceVnd,
      amountMinorUnits: conv.amountMinor,
      currencyForeign,
      orderDescription: `${product.name}`.slice(0, 120),
      redirectUrl: webStoreUrl,
      ipnUrl,
      fetchImpl,
    }).catch(() => ({ success: false, payUrl: undefined, qrCodeUrl: undefined }));

    if (!aliRes.success || (!aliRes.payUrl && !aliRes.qrCodeUrl)) {
      return await releaseDiscordReservedOrder(copy.noDirectGateway);
    }
    const targetUrl = aliRes.payUrl || webStoreUrl;
    return {
      ok: true,
      orderId,
      parentOrderId,
      orderCode,
      payload: {
        flags: DISCORD_EPHEMERAL_FLAG,
        embeds: [
          {
            title: copy.orderCreatedTitle(orderCode),
            description: copy.alipayPayDesc(priceVnd),
            color: 0x0ea5e9,
            ...(aliRes.qrCodeUrl ? { image: { url: aliRes.qrCodeUrl } } : {}),
            footer: { text: `${product.seller_name} · ${orderCode}` },
          },
        ],
        components: [{ type: 1, components: [{ type: 2, style: 5, label: 'Alipay Direct', url: targetUrl }] }],
      },
    };
  }

  return {
    ok: false,
    payload: {
      flags: DISCORD_EPHEMERAL_FLAG,
      content: copy.noDirectGateway,
      components: [{ type: 1, components: [{ type: 2, style: 5, label: copy.openWebStoreBtn, url: webStoreUrl }] }],
    },
  };
}

// ── X402 Modal Submit & 202 Recheck ──

export async function handleDiscordX402Verification(params: {
  db: D1Database;
  env: SellerDiscordServiceEnv;
  origin: string;
  parentOrderId: string;
  discordUserId: string;
  txHashInput?: string;
  locale: DiscordBotLocale;
  ctx?: { waitUntil?: (p: Promise<any>) => void } | null;
  fetchImpl?: typeof fetch;
}): Promise<Record<string, unknown>> {
  const { db, env, origin, parentOrderId, discordUserId, locale, ctx, fetchImpl = fetch } = params;
  const copy = getDiscordCopy(locale);

  const session = await db
    .prepare(
      `SELECT * FROM seller_discord_bot_sessions
       WHERE parent_order_id = ? AND discord_user_id = ?
       LIMIT 1`
    )
    .bind(parentOrderId, discordUserId)
    .first<SellerDiscordSessionRow>();

  if (!session) {
    return { flags: DISCORD_EPHEMERAL_FLAG, content: copy.orderNotFound };
  }
  const txHash = String(params.txHashInput || session.x402_pending_tx_hash || '').trim();
  if (!txHash) {
    return { flags: DISCORD_EPHEMERAL_FLAG, content: 'Missing tx_hash.' };
  }

  const [cryptoCfg, pendingRes] = await Promise.all([
    db.prepare('SELECT * FROM seller_crypto_config WHERE seller_id = ? LIMIT 1').bind(session.seller_id).first<SellerCryptoConfigRow>(),
    db
      .prepare(`SELECT * FROM seller_orders WHERE parent_order_id = ? AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL`)
      .bind(parentOrderId)
      .all<any>(),
  ]);

  if (!cryptoCfg) {
    return { flags: DISCORD_EPHEMERAL_FLAG, content: copy.noDirectGateway };
  }
  const result = await verifyAndSettleX402DirectPayment({
    db,
    env: env as any,
    cfg: cryptoCfg,
    parentOrderId,
    pendingOrders: pendingRes.results || [],
    txHash,
    fetchImpl,
    ctx,
  });

  if (result.httpStatus === 202) {
    await db
      .prepare(`UPDATE seller_discord_bot_sessions SET x402_pending_tx_hash = ? WHERE id = ?`)
      .bind(txHash, session.id)
      .run()
      .catch(() => {});
    return {
      flags: DISCORD_EPHEMERAL_FLAG,
      content: copy.x402Confirming,
      components: [
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 2,
              custom_id: `dc:x402_recheck:${parentOrderId}`,
              label: copy.x402RecheckBtn,
            },
          ],
        },
      ],
    };
  }

  if (result.httpStatus >= 200 && result.httpStatus < 300) {
    const delivered = await loadDeliveredCodesForSession(db, env, session);
    const slaUrl = `${origin.replace(/\/+$/, '')}/ho-tro`;
    return buildDeliveredOrderEphemeralPayload({
      copy,
      orderCode: session.order_code,
      productName: delivered.productName,
      codes: delivered.codes,
      slaUrl,
      disputeId: session.dispute_id,
    });
  }

  return {
    flags: DISCORD_EPHEMERAL_FLAG,
    content: sanitizeDiscordText(result.message || result.code || 'X402 verification failed.', 400),
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 1,
            custom_id: `dc:x402_modal:${parentOrderId}`,
            label: copy.x402SubmitBtn,
          },
        ],
      },
    ],
  };
}

// ── In-Discord 24h SLA Warranty Modal -> Atomic `seller_disputes` ──

export async function handleDiscordWarrantySubmit(params: {
  db: D1Database;
  env: SellerDiscordServiceEnv;
  orderCode: string;
  discordUserId: string;
  reason: string;
  detail: string;
  locale: DiscordBotLocale;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; disputeId?: string; payload: Record<string, unknown> }> {
  const { db, env, orderCode, discordUserId, locale, fetchImpl = fetch } = params;
  const copy = getDiscordCopy(locale);
  const buyerId = `discord:${discordUserId}`;
  const cleanReason = sanitizeDiscordText(params.reason, 180) || 'Product code issue (Discord)';
  const cleanDetail = sanitizeDiscordText(params.detail, 1200) || null;

  const order = await db
    .prepare(
      `SELECT so.id, so.order_code, so.seller_id, so.product_name, so.status, so.released_at, s.id AS session_id
       FROM seller_orders so
       LEFT JOIN seller_discord_bot_sessions s ON s.order_id = so.id
       WHERE so.order_code = ? AND so.buyer_member_id = ? AND so.deleted_at IS NULL
       LIMIT 1`
    )
    .bind(orderCode.trim(), buyerId)
    .first<{
      id: string;
      order_code: string;
      seller_id: string;
      product_name: string;
      status: string;
      released_at: string | null;
      session_id: string | null;
    }>();

  if (!order) {
    return { ok: false, payload: { flags: DISCORD_EPHEMERAL_FLAG, content: copy.orderNotFound } };
  }

  const disputeId = `sdisp_${Date.now()}_${generateDiscordRandomHex(4)}`;
  const nowIso = new Date().toISOString();
  const slaDeadlineIso = computeDisputeSlaDeadlineIso(nowIso);

  try {
    await db.batch([
      db
        .prepare(
          `SELECT CASE
             WHEN EXISTS (
               SELECT 1 FROM seller_orders
               WHERE id = ? AND buyer_member_id = ?
                 AND status IN ('PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'REPORTED')
                 AND released_at IS NULL
             )
             AND NOT EXISTS (
               SELECT 1 FROM seller_disputes
               WHERE order_id = ? AND status IN ('OPEN', 'WAITING_SELLER')
             )
             THEN 1 ELSE json('{"bad_invariant') END`
        )
        .bind(order.id, buyerId, order.id),
      db
        .prepare(
          `INSERT INTO seller_disputes (
             id, order_id, buyer_member_id, seller_id, reason, detail,
             status, is_flagged_abusive, seller_sla_deadline_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, 'OPEN', 0, ?, ?, ?)`
        )
        .bind(disputeId, order.id, buyerId, order.seller_id, cleanReason, cleanDetail, slaDeadlineIso, nowIso, nowIso),
      db
        .prepare(
          `UPDATE seller_orders
           SET status = 'DISPUTED', report_reason = ?, reported_at = ?, updated_at = ?
           WHERE id = ? AND status IN ('PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'REPORTED') AND released_at IS NULL`
        )
        .bind(cleanReason, nowIso, nowIso, order.id),
      db
        .prepare(`UPDATE seller_discord_bot_sessions SET dispute_id = ? WHERE order_id = ?`)
        .bind(disputeId, order.id),
    ]);
  } catch (err: any) {
    if (/malformed JSON/i.test(String(err?.message || ''))) {
      return { ok: false, payload: { flags: DISCORD_EPHEMERAL_FLAG, content: copy.warrantyDuplicate } };
    }
    throw err;
  }

  await notifyOwnerDiscordWebhookIfEnabled(
    db,
    env,
    order.seller_id,
    'DISPUTE',
    {
      title: `Phiếu bảo hành SLA 24h mới — ${order.order_code}`,
      description: `Mã phiếu: **${disputeId}**\nSản phẩm: **${sanitizeDiscordText(order.product_name, 120)}**\nLý do: ${cleanReason}`,
      color: 0xef4444,
      timestamp: nowIso,
    },
    fetchImpl
  ).catch(() => {});

  return {
    ok: true,
    disputeId,
    payload: {
      flags: DISCORD_EPHEMERAL_FLAG,
      content: copy.warrantyCreated(disputeId, order.order_code),
    },
  };
}

// ── Settlement Auto-Delivery Hook + Owner Webhook Alerts ──

async function loadDeliveredCodesForSession(
  db: D1Database,
  env: SellerDiscordServiceEnv,
  session: SellerDiscordSessionRow
): Promise<{ productName: string; codes: string[] }> {
  const orderRow = await db
    .prepare(
      `SELECT so.product_name, sc.code_encrypted
       FROM seller_orders so
       LEFT JOIN seller_codes sc ON sc.id = so.code_id
       WHERE so.id = ?
         AND so.status IN ('PAID', 'DELIVERED', 'COMPLETED')
         AND sc.status = 'SOLD'
       LIMIT 1`
    )
    .bind(session.order_id)
    .first<{ product_name: string; code_encrypted: string | null }>();
  const codes: string[] = [];
  if (orderRow?.code_encrypted && env.MARKETPLACE_CODE_KEY) {
    try {
      const plain = await decryptCode(orderRow.code_encrypted, env.MARKETPLACE_CODE_KEY);
      if (plain) codes.push(plain);
    } catch {}
  }
  return { productName: String(orderRow?.product_name || 'Digital Item'), codes };
}

function buildDeliveredOrderEphemeralPayload(params: {
  copy: DiscordCopyPack;
  orderCode: string;
  productName: string;
  codes: string[];
  slaUrl: string;
  disputeId?: string | null;
}): Record<string, unknown> {
  const codesBlock = params.codes.length > 0 ? params.codes.join('\n') : '(Check Seller Portal / /my-order)';
  const components: Array<Record<string, unknown>> = [];
  if (!params.disputeId) {
    components.push({
      type: 1,
      components: [
        {
          type: 2,
          style: 4,
          custom_id: `dc:warranty_modal:${params.orderCode}`,
          label: params.copy.warrantyBtn,
        },
      ],
    });
  }
  return {
    flags: DISCORD_EPHEMERAL_FLAG,
    embeds: [
      {
        title: params.copy.deliveredTitle(params.orderCode),
        description: params.copy.deliveredBody(params.productName, codesBlock, params.slaUrl),
        color: 0x22c55e,
        ...(params.disputeId ? { footer: { text: `SLA 24h Ticket: ${params.disputeId}` } } : {}),
      },
    ],
    components,
  };
}

export async function notifyOwnerDiscordWebhookIfEnabled(
  db: D1Database,
  env: SellerDiscordServiceEnv,
  sellerId: string,
  eventType: 'ORDER' | 'LOW_STOCK' | 'DISPUTE',
  embed: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch
): Promise<{ sent: boolean; reason?: string }> {
  const bot = await db
    .prepare(
      `SELECT owner_webhook_url_encrypted, notify_new_order, notify_low_stock, notify_new_dispute
       FROM seller_discord_bots WHERE seller_id = ? LIMIT 1`
    )
    .bind(sellerId)
    .first<{
      owner_webhook_url_encrypted: string | null;
      notify_new_order: number;
      notify_low_stock: number;
      notify_new_dispute: number;
    }>()
    .catch(() => null);

  if (!bot || !bot.owner_webhook_url_encrypted) return { sent: false, reason: 'NO_WEBHOOK' };
  if (eventType === 'ORDER' && Number(bot.notify_new_order) !== 1) return { sent: false, reason: 'OPT_OUT' };
  if (eventType === 'LOW_STOCK' && Number(bot.notify_low_stock) !== 1) return { sent: false, reason: 'OPT_OUT' };
  if (eventType === 'DISPUTE' && Number(bot.notify_new_dispute) !== 1) return { sent: false, reason: 'OPT_OUT' };

  const webhookUrl = await decryptGatewaySecret(bot.owner_webhook_url_encrypted, env.MARKETPLACE_CODE_KEY).catch(() => '');
  if (!isValidDiscordWebhookUrl(webhookUrl)) return { sent: false, reason: 'INVALID_URL' };
  const sent = await discordSendOwnerWebhook(webhookUrl, embed, fetchImpl);
  return { sent: sent.ok, reason: sent.error };
}

export async function notifySellerDiscordBotOrderSettled(
  db: D1Database,
  env: SellerDiscordServiceEnv,
  params: {
    sellerId: string;
    orders: Array<{ id: string; parent_order_id?: string; product_id?: string; product_name?: string; price_core?: number; order_code?: string }>;
    deliveredCodes?: Array<{ orderId?: string; order_id?: string; code?: string; plainCode?: string; productName?: string }>;
    paymentChannel?: string;
    origin?: string;
    fetchImpl?: typeof fetch;
  }
): Promise<{ deliveredCount: number; dmFallbackCount: number }> {
  const fetchImpl = params.fetchImpl || fetch;
  const orderIds = (params.orders || []).map((o) => String(o.id || '')).filter(Boolean);
  if (orderIds.length === 0) return { deliveredCount: 0, dmFallbackCount: 0 };

  const placeholders = orderIds.map(() => '?').join(', ');
  const sessRes = await db
    .prepare(
      `SELECT * FROM seller_discord_bot_sessions
       WHERE order_id IN (${placeholders}) AND delivery_status = 'PENDING'`
    )
    .bind(...orderIds)
    .all<SellerDiscordSessionRow>()
    .catch(() => ({ results: [] as SellerDiscordSessionRow[] }));

  const sessions = sessRes.results || [];
  if (sessions.length === 0) return { deliveredCount: 0, dmFallbackCount: 0 };

  const botRow = await db
    .prepare('SELECT * FROM seller_discord_bots WHERE seller_id = ? LIMIT 1')
    .bind(params.sellerId)
    .first<SellerDiscordBotRow>()
    .catch(() => null);

  const locale: DiscordBotLocale = botRow?.default_lang || 'vi';
  const copy = getDiscordCopy(locale);
  const slaUrl = `${String(params.origin || 'https://universal-mall-shop.pages.dev').replace(/\/+$/, '')}/ho-tro`;

  let deliveredCount = 0;
  let dmFallbackCount = 0;

  for (const sess of sessions) {
    const nowIso = new Date().toISOString();
    const matchedOrder = params.orders.find((o) => String(o.id) === sess.order_id);
    const matchingCodes = (params.deliveredCodes || [])
      .filter((c) => String(c.orderId || c.order_id || '') === sess.order_id)
      .map((c) => String(c.code || c.plainCode || ''))
      .filter(Boolean);

    let finalCodes = matchingCodes;
    let productName = String(matchedOrder?.product_name || '');
    if (finalCodes.length === 0 || !productName) {
      const loaded = await loadDeliveredCodesForSession(db, env, sess);
      if (finalCodes.length === 0) finalCodes = loaded.codes;
      if (!productName) productName = loaded.productName;
    }

    const payload = buildDeliveredOrderEphemeralPayload({
      copy,
      orderCode: sess.order_code,
      productName,
      codes: finalCodes,
      slaUrl,
      disputeId: sess.dispute_id,
    });

    const claim = await db
      .prepare(
        `UPDATE seller_discord_bot_sessions
         SET delivery_status = 'DELIVERED_EPHEMERAL', delivered_at = ?, interaction_token_encrypted = NULL
         WHERE id = ? AND delivery_status = 'PENDING'`
      )
      .bind(nowIso, sess.id)
      .run();
    if (Number(claim?.meta?.changes || 0) === 0) continue;

    let deliveredViaEphemeral = false;
    if (sess.interaction_token_encrypted && sess.token_expires_at > nowIso) {
      const plainToken = await decryptGatewaySecret(sess.interaction_token_encrypted, env.MARKETPLACE_CODE_KEY).catch(() => '');
      if (plainToken) {
        const patchRes = await discordPatchOriginalInteraction(sess.application_id, plainToken, payload, fetchImpl);
        deliveredViaEphemeral = patchRes.ok;
      }
    }

    if (deliveredViaEphemeral) {
      deliveredCount++;
    } else {
      const botToken =
        sess.bot_mode === 'PLATFORM_SHARED'
          ? String(env.DISCORD_PLATFORM_BOT_TOKEN || '').trim()
          : botRow?.bot_token_encrypted
            ? await decryptGatewaySecret(botRow.bot_token_encrypted, env.MARKETPLACE_CODE_KEY).catch(() => '')
            : '';
      let dmOk = false;
      if (botToken) {
        const { flags: _omitEphemeralFlag, ...dmPayload } = payload as Record<string, unknown>;
        const dmRes = await discordSendDmFallback(botToken, sess.discord_user_id, dmPayload, fetchImpl);
        dmOk = dmRes.ok;
      }
      const nextStatus = dmOk ? 'DELIVERED_DM' : 'EXPIRED_WEB_ONLY';
      await db
        .prepare(`UPDATE seller_discord_bot_sessions SET delivery_status = ? WHERE id = ?`)
        .bind(nextStatus, sess.id)
        .run()
        .catch(() => {});
      if (dmOk) dmFallbackCount++;
    }

    const orderRevenue = Math.max(0, Math.round(Number(matchedOrder?.price_core || 0)));
    await db
      .prepare(
        `UPDATE seller_discord_bots
         SET total_bot_orders = total_bot_orders + 1,
             total_bot_revenue_vnd = total_bot_revenue_vnd + ?,
             updated_at = ?
         WHERE seller_id = ?`
      )
      .bind(orderRevenue, nowIso, sess.seller_id)
      .run()
      .catch(() => {});

    await notifyOwnerDiscordWebhookIfEnabled(
      db,
      env,
      sess.seller_id,
      'ORDER',
      {
        title: `Đơn Discord mới đã thanh toán — ${sess.order_code}`,
        description: `Sản phẩm: **${sanitizeDiscordText(productName, 120)}**\nGiá trị: **${orderRevenue.toLocaleString('vi-VN')}đ**\nKênh: ${params.paymentChannel || 'DIRECT'}`,
        color: 0x10b981,
        timestamp: nowIso,
      },
      fetchImpl
    ).catch(() => {});

    if (matchedOrder?.product_id) {
      const stockRow = await db
        .prepare(`SELECT COUNT(*) AS cnt FROM seller_codes WHERE product_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL`)
        .bind(matchedOrder.product_id)
        .first<{ cnt: number }>()
        .catch(() => null);
      const remaining = Number(stockRow?.cnt ?? -1);
      if (remaining >= 0 && remaining <= DISCORD_LOW_STOCK_THRESHOLD) {
        await notifyOwnerDiscordWebhookIfEnabled(
          db,
          env,
          sess.seller_id,
          'LOW_STOCK',
          {
            title: `Cảnh báo sắp hết kho — ${sanitizeDiscordText(productName, 100)}`,
            description: `Kho mã \`AUTO_VAULT\` chỉ còn **${remaining}** mã. Vui lòng nạp thêm mã tại Seller Portal.`,
            color: 0xf59e0b,
            timestamp: nowIso,
          },
          fetchImpl
        ).catch(() => {});
      }
    }
  }

  return { deliveredCount, dmFallbackCount };
}

// ── Unified Interaction Router (Sync ACK + Deferred waitUntil) ──

function buildCatalogEmbedAndComponents(params: {
  products: DiscordProductView[];
  page: number;
  title: string;
  copy: DiscordCopyPack;
  ephemeral: boolean;
  pagePrefix: string;
}): Record<string, unknown> {
  const { products, page, title, copy, ephemeral, pagePrefix } = params;
  const totalPages = Math.max(1, Math.ceil(products.length / DISCORD_PRODUCTS_PER_PAGE));
  const safePage = Math.max(0, Math.min(totalPages - 1, page));
  const slice = products.slice(safePage * DISCORD_PRODUCTS_PER_PAGE, (safePage + 1) * DISCORD_PRODUCTS_PER_PAGE);

  if (slice.length === 0) {
    return { ...(ephemeral ? { flags: DISCORD_EPHEMERAL_FLAG } : {}), content: copy.noProducts };
  }

  const fields = slice.map((p) => ({
    name: `${sanitizeDiscordText(p.name, 90)} — ${p.price_core.toLocaleString('vi-VN')}đ`,
    value:
      p.channel_mode === 'BOT_CHAT_DIRECT'
        ? `⚡ Auto (${p.in_stock_codes} in stock) · ${sanitizeDiscordText(p.seller_name, 40)} ★${p.seller_reputation}`
        : `🌐 Web Store · ${sanitizeDiscordText(p.seller_name, 40)} ★${p.seller_reputation}`,
    inline: false,
  }));

  const components: Array<Record<string, unknown>> = [
    {
      type: 1,
      components: [
        {
          type: 3,
          custom_id: 'dc:pick_product',
          placeholder: copy.selectProductPlaceholder,
          options: slice.map((p) => ({
            label: sanitizeDiscordText(p.name, 85),
            value: p.id,
            description: `${p.price_core.toLocaleString('vi-VN')}đ · ${sanitizeDiscordText(p.seller_name, 40)}`.slice(0, 95),
          })),
        },
      ],
    },
  ];

  if (totalPages > 1) {
    components.push({
      type: 1,
      components: [
        { type: 2, style: 2, custom_id: `${pagePrefix}:${safePage - 1}`, label: '◀ Prev', disabled: safePage <= 0 },
        { type: 2, style: 2, custom_id: `${pagePrefix}:${safePage + 1}`, label: 'Next ▶', disabled: safePage >= totalPages - 1 },
      ],
    });
  }

  return {
    ...(ephemeral ? { flags: DISCORD_EPHEMERAL_FLAG } : {}),
    embeds: [
      {
        title: sanitizeDiscordText(title, 200),
        description: copy.panelDesc,
        color: 0xee4d2d,
        fields,
        footer: { text: `Page ${safePage + 1}/${totalPages} · Pine Universal Mall` },
      },
    ],
    components,
  };
}

function getCommandOptionString(interaction: any, name: string): string {
  const opts = Array.isArray(interaction?.data?.options) ? interaction.data.options : [];
  const found = opts.find((o: any) => o?.name === name);
  return String(found?.value ?? '').trim();
}

function getModalFieldValue(interaction: any, customId: string): string {
  const rows = Array.isArray(interaction?.data?.components) ? interaction.data.components : [];
  for (const row of rows) {
    const comps = Array.isArray(row?.components) ? row.components : [];
    for (const c of comps) {
      if (c?.custom_id === customId) return String(c?.value ?? '').trim();
    }
  }
  return '';
}

export async function handleDiscordInteraction(params: {
  db: D1Database;
  env: SellerDiscordServiceEnv;
  origin: string;
  mode: 'PLATFORM_SHARED' | 'BYO_BOT';
  byoSellerId?: string;
  interaction: any;
  ctx?: { waitUntil?: (p: Promise<any>) => void } | null;
  fetchImpl?: typeof fetch;
}): Promise<{ status: number; body: Record<string, unknown>; asyncTask?: Promise<void> }> {
  const { db, env, origin, mode, byoSellerId, interaction, ctx, fetchImpl = fetch } = params;
  const type = Number(interaction?.type || 0);

  // 1. PING (type === 1): ALWAYS return 200 { type: 1 } once Ed25519 signature has passed
  if (type === 1) {
    return { status: 200, body: { type: 1 } };
  }

  const locale = resolveDiscordLocale(interaction?.locale, 'vi');
  const copy = getDiscordCopy(locale);

  // 2. Global Kill-Switch check
  const policy = await getSellerDiscordBotGlobalPolicy(db);
  if (!policy.global_enabled) {
    return { status: 200, body: { type: 4, data: { flags: DISCORD_EPHEMERAL_FLAG, content: copy.globalDisabled } } };
  }

  // 3. Mode 2 LIVE D1 status check (0s global lock effect!)
  let byoBot: SellerDiscordBotRow | null = null;
  if (mode === 'BYO_BOT') {
    if (!byoSellerId) {
      return { status: 200, body: { type: 4, data: { flags: DISCORD_EPHEMERAL_FLAG, content: copy.botInactive } } };
    }
    byoBot = await db
      .prepare('SELECT * FROM seller_discord_bots WHERE seller_id = ? LIMIT 1')
      .bind(byoSellerId)
      .first<SellerDiscordBotRow>();
    if (!byoBot || Number(byoBot.is_enabled) !== 1 || Number(byoBot.admin_locked) === 1 || byoBot.approval_status !== 'APPROVED') {
      return { status: 200, body: { type: 4, data: { flags: DISCORD_EPHEMERAL_FLAG, content: copy.botInactive } } };
    }
  }

  const resolvedLocale = resolveDiscordLocale(interaction?.locale, byoBot?.default_lang || 'vi');
  const locCopy = getDiscordCopy(resolvedLocale);
  const customId = String(interaction?.data?.custom_id || '').trim();

  // 4. Synchronous Modal opens (type === 3 -> type: 9 immediately)
  if (type === 3 && customId.startsWith('dc:x402_modal:')) {
    const parentOrderId = customId.slice('dc:x402_modal:'.length);
    return {
      status: 200,
      body: {
        type: 9,
        data: {
          custom_id: `dc:x402_submit:${parentOrderId}`,
          title: locCopy.x402ModalTitle,
          components: [
            {
              type: 1,
              components: [
                {
                  type: 4,
                  custom_id: 'tx_hash',
                  label: locCopy.x402ModalLabel,
                  style: 1,
                  min_length: 66,
                  max_length: 130,
                  required: true,
                  placeholder: '0x...',
                },
              ],
            },
          ],
        },
      },
    };
  }

  if (type === 3 && customId.startsWith('dc:warranty_modal:')) {
    const orderCode = customId.slice('dc:warranty_modal:'.length);
    return {
      status: 200,
      body: {
        type: 9,
        data: {
          custom_id: `dc:warranty_submit:${orderCode}`,
          title: locCopy.warrantyModalTitle,
          components: [
            {
              type: 1,
              components: [
                {
                  type: 4,
                  custom_id: 'reason',
                  label: locCopy.warrantyReasonLabel,
                  style: 1,
                  min_length: 3,
                  max_length: 160,
                  required: true,
                },
              ],
            },
            {
              type: 1,
              components: [
                {
                  type: 4,
                  custom_id: 'detail',
                  label: locCopy.warrantyDetailLabel,
                  style: 2,
                  max_length: 1000,
                  required: false,
                },
              ],
            },
          ],
        },
      },
    };
  }

  // 5. Deduplicate interaction.id (INSERT OR IGNORE)
  const interactionId = String(interaction?.id || '').trim();
  const botScopeKey = mode === 'PLATFORM_SHARED' ? 'platform' : `byo:${byoBot?.bot_public_id || byoSellerId}`;
  if (interactionId) {
    const dedup = await db
      .prepare(`INSERT OR IGNORE INTO seller_discord_bot_updates (bot_scope_key, interaction_id, received_at) VALUES (?, ?, ?)`)
      .bind(botScopeKey, interactionId, new Date().toISOString())
      .run()
      .catch(() => ({ meta: { changes: 1 } }));
    if (Number(dedup?.meta?.changes || 0) === 0) {
      return { status: 200, body: { type: 4, data: { flags: DISCORD_EPHEMERAL_FLAG, content: '...' } } };
    }
  }

  const appId = String(interaction?.application_id || (mode === 'PLATFORM_SHARED' ? env.DISCORD_PLATFORM_APP_ID : byoBot?.application_id) || '').trim();
  const interactionToken = String(interaction?.token || '').trim();
  const discordUser = interaction?.member?.user || interaction?.user || {};
  const discordUserId = String(discordUser?.id || '').trim();
  const discordUsername = String(discordUser?.global_name || discordUser?.username || discordUserId).trim();
  const guildId = interaction?.guild_id ? String(interaction.guild_id) : null;
  const channelId = interaction?.channel_id ? String(interaction.channel_id) : null;
  const memberPerms = interaction?.member?.permissions;

  const cmdName = type === 2 ? String(interaction?.data?.name || '').toLowerCase() : '';
  if (type === 2 && cmdName === 'help') {
    return { status: 200, body: { type: 4, data: { flags: DISCORD_EPHEMERAL_FLAG, content: locCopy.helpText } } };
  }

  // 6. Immediate Deferred Ephemeral ACK (< 100ms) + Heavy Processing in waitUntil
  const asyncTask = (async () => {
    const replyPatch = async (payload: Record<string, unknown>) => {
      if (appId && interactionToken) {
        await discordPatchOriginalInteraction(appId, interactionToken, payload, fetchImpl).catch(() => {});
      }
    };

    try {
      let boundSellerId: string | null = mode === 'BYO_BOT' ? byoSellerId || null : null;
      let boundShopName: string | null = null;
      if (mode === 'PLATFORM_SHARED' && guildId) {
        const link = await db
          .prepare(
            `SELECT gl.seller_id, s.name AS shop_name
             FROM seller_discord_guild_links gl
             JOIN sellers s ON s.id = gl.seller_id AND s.status = 'ACTIVE' AND s.deleted_at IS NULL
             WHERE gl.guild_id = ? AND gl.is_active = 1
             LIMIT 1`
          )
          .bind(guildId)
          .first<{ seller_id: string; shop_name: string }>();
        if (link) {
          boundSellerId = link.seller_id;
          boundShopName = link.shop_name;
        }
      } else if (boundSellerId) {
        const sRow = await db
          .prepare(`SELECT name FROM sellers WHERE id = ? AND status = 'ACTIVE' AND deleted_at IS NULL LIMIT 1`)
          .bind(boundSellerId)
          .first<{ name: string }>();
        boundShopName = sRow?.name || null;
      }

      if (byoBot) {
        await db
          .prepare(`UPDATE seller_discord_bots SET last_interaction_at = ? WHERE seller_id = ?`)
          .bind(new Date().toISOString(), byoBot.seller_id)
          .run()
          .catch(() => {});
      }

      if (type === 2) {
        if (cmdName === 'link-shop' && mode === 'PLATFORM_SHARED') {
          if (!guildId || !hasDiscordGuildAdminPermission(memberPerms)) {
            await replyPatch({ flags: DISCORD_EPHEMERAL_FLAG, content: locCopy.guildAdminOnly });
            return;
          }
          const code = getCommandOptionString(interaction, 'code');
          const redeemed = await redeemDiscordShopLinkToken({
            db,
            rawCode: code,
            guildId,
            guildName: String(interaction?.guild?.name || guildId),
            discordUserId,
          });
          if (!redeemed.ok) {
            await replyPatch({ flags: DISCORD_EPHEMERAL_FLAG, content: locCopy.linkCodeInvalid });
            return;
          }
          await replyPatch({
            flags: DISCORD_EPHEMERAL_FLAG,
            content: locCopy.linkSuccess(redeemed.shopName || 'Shop', String(interaction?.guild?.name || guildId)),
          });
          return;
        }

        if (cmdName === 'unlink-shop' && mode === 'PLATFORM_SHARED') {
          if (!guildId || !hasDiscordGuildAdminPermission(memberPerms)) {
            await replyPatch({ flags: DISCORD_EPHEMERAL_FLAG, content: locCopy.guildAdminOnly });
            return;
          }
          const res = await db
            .prepare(`UPDATE seller_discord_guild_links SET is_active = 0 WHERE guild_id = ? AND is_active = 1`)
            .bind(guildId)
            .run();
          await replyPatch({
            flags: DISCORD_EPHEMERAL_FLAG,
            content: Number(res?.meta?.changes || 0) > 0 ? locCopy.unlinkSuccess : locCopy.unlinkNotLinked,
          });
          return;
        }

        if (cmdName === 'post-panel') {
          if (!guildId || !channelId || !hasDiscordGuildAdminPermission(memberPerms)) {
            await replyPatch({ flags: DISCORD_EPHEMERAL_FLAG, content: locCopy.guildAdminOnly });
            return;
          }
          const products = await searchGlobalMallDiscordProducts(env, { sellerId: boundSellerId || undefined, limit: 24 });
          const panelPayload = buildCatalogEmbedAndComponents({
            products,
            page: 0,
            title: boundShopName ? locCopy.panelTitle(boundShopName) : locCopy.globalPanelTitle,
            copy: locCopy,
            ephemeral: false,
            pagePrefix: boundSellerId ? `dc:page:s:${boundSellerId}` : 'dc:page:g',
          });
          const botToken =
            mode === 'PLATFORM_SHARED'
              ? String(env.DISCORD_PLATFORM_BOT_TOKEN || '').trim()
              : byoBot?.bot_token_encrypted
                ? await decryptGatewaySecret(byoBot.bot_token_encrypted, env.MARKETPLACE_CODE_KEY).catch(() => '')
                : '';
          if (botToken) {
            const posted = await discordPostChannelPanel(botToken, channelId, panelPayload, fetchImpl);
            if (posted.ok && boundSellerId && guildId) {
              await db
                .prepare(`UPDATE seller_discord_guild_links SET channel_id = ?, panel_message_id = ? WHERE guild_id = ?`)
                .bind(channelId, posted.messageId || null, guildId)
                .run()
                .catch(() => {});
            }
            await replyPatch({
              flags: DISCORD_EPHEMERAL_FLAG,
              content: posted.ok ? 'Panel posted to channel.' : `${posted.error || 'Failed to post panel.'}`,
            });
            return;
          }
          await replyPatch(panelPayload);
          return;
        }

        if (cmdName === 'search') {
          const keyword = getCommandOptionString(interaction, 'keyword');
          const products = await searchGlobalMallDiscordProducts(env, {
            keyword,
            sellerId: boundSellerId || undefined,
            limit: 24,
          });
          await replyPatch(
            buildCatalogEmbedAndComponents({
              products,
              page: 0,
              title: boundShopName ? `${boundShopName} — "${keyword}"` : `Search: "${keyword}"`,
              copy: locCopy,
              ephemeral: true,
              pagePrefix: boundSellerId ? `dc:page:s:${boundSellerId}` : 'dc:page:g',
            })
          );
          return;
        }

        if (cmdName === 'shop') {
          const slugArg = mode === 'PLATFORM_SHARED' ? getCommandOptionString(interaction, 'shop_slug') : '';
          const products = await searchGlobalMallDiscordProducts(env, {
            sellerId: slugArg ? undefined : boundSellerId || undefined,
            shopSlug: slugArg || undefined,
            limit: 24,
          });
          const title = slugArg
            ? locCopy.panelTitle(products[0]?.seller_name || slugArg)
            : boundShopName
              ? locCopy.panelTitle(boundShopName)
              : locCopy.globalPanelTitle;
          await replyPatch(
            buildCatalogEmbedAndComponents({
              products,
              page: 0,
              title,
              copy: locCopy,
              ephemeral: true,
              pagePrefix: boundSellerId && !slugArg ? `dc:page:s:${boundSellerId}` : 'dc:page:g',
            })
          );
          return;
        }

        if (cmdName === 'buy') {
          const productId = getCommandOptionString(interaction, 'product_id');
          await handleProductCheckoutEntry({
            db,
            env,
            origin,
            productId,
            botMode: mode,
            applicationId: appId,
            discordUserId,
            discordUsername,
            boundSellerId,
            guildId,
            channelId,
            interactionToken,
            locale: resolvedLocale,
            replyPatch,
            ctx,
            fetchImpl,
          });
          return;
        }

        if (cmdName === 'my-order') {
          const orderCodeArg = getCommandOptionString(interaction, 'order_code');
          const sess = orderCodeArg
            ? await db
                .prepare(`SELECT * FROM seller_discord_bot_sessions WHERE order_code = ? AND discord_user_id = ? LIMIT 1`)
                .bind(orderCodeArg, discordUserId)
                .first<SellerDiscordSessionRow>()
            : await db
                .prepare(`SELECT * FROM seller_discord_bot_sessions WHERE discord_user_id = ? ORDER BY created_at DESC LIMIT 1`)
                .bind(discordUserId)
                .first<SellerDiscordSessionRow>();
          if (!sess) {
            await replyPatch({ flags: DISCORD_EPHEMERAL_FLAG, content: locCopy.orderNotFound });
            return;
          }
          const orderMeta = await db
            .prepare(`SELECT status, product_name FROM seller_orders WHERE id = ? LIMIT 1`)
            .bind(sess.order_id)
            .first<{ status: string | null; product_name: string | null }>();
          const orderStatus = String(orderMeta?.status || '').toUpperCase();
          if (orderStatus === 'PENDING_PAYMENT' || orderStatus === 'PENDING' || orderStatus === 'RESERVED') {
            await replyPatch({
              flags: DISCORD_EPHEMERAL_FLAG,
              content: locCopy.orderPendingPayment(sess.order_code),
            });
            return;
          }
          if (orderStatus !== 'PAID' && orderStatus !== 'DELIVERED' && orderStatus !== 'COMPLETED') {
            await replyPatch({
              flags: DISCORD_EPHEMERAL_FLAG,
              content: locCopy.orderCancelledOrExpired(sess.order_code, orderStatus || 'EXPIRED'),
            });
            return;
          }
          const loaded = await loadDeliveredCodesForSession(db, env, sess);
          const slaUrl = `${origin.replace(/\/+$/, '')}/ho-tro`;
          await replyPatch(
            buildDeliveredOrderEphemeralPayload({
              copy: locCopy,
              orderCode: sess.order_code,
              productName: String(orderMeta?.product_name || loaded.productName || 'Digital Item'),
              codes: loaded.codes,
              slaUrl,
              disputeId: sess.dispute_id,
            })
          );
          return;
        }
      }

      if (type === 3) {
        if (customId === 'dc:pick_product') {
          const pickedProductId = String(interaction?.data?.values?.[0] || '').trim();
          await handleProductCheckoutEntry({
            db,
            env,
            origin,
            productId: pickedProductId,
            botMode: mode,
            applicationId: appId,
            discordUserId,
            discordUsername,
            boundSellerId,
            guildId,
            channelId,
            interactionToken,
            locale: resolvedLocale,
            replyPatch,
            ctx,
            fetchImpl,
          });
          return;
        }

        if (customId.startsWith('dc:pay:')) {
          const parts = customId.split(':');
          const productId = parts[2] || '';
          const gw = (parts[3] || 'SEPAY') as DiscordGatewayChoice;
          const res = await createDiscordDirectOrder({
            db,
            env,
            origin,
            productId,
            gateway: gw,
            botMode: mode,
            applicationId: appId,
            discordUserId,
            discordUsername,
            boundSellerId,
            guildId,
            channelId,
            interactionToken,
            locale: resolvedLocale,
            ctx,
            fetchImpl,
          });
          await replyPatch(res.payload);
          return;
        }

        if (customId.startsWith('dc:x402_recheck:')) {
          const parentOrderId = customId.slice('dc:x402_recheck:'.length);
          const payload = await handleDiscordX402Verification({
            db,
            env,
            origin,
            parentOrderId,
            discordUserId,
            locale: resolvedLocale,
            ctx,
            fetchImpl,
          });
          await replyPatch(payload);
          return;
        }

        if (customId.startsWith('dc:page:')) {
          const parts = customId.split(':');
          const isSeller = parts[2] === 's';
          const sellerScope = boundSellerId ? boundSellerId : isSeller ? parts[3] : undefined;
          const nextPage = Math.max(0, Number(isSeller ? parts[4] : parts[3]) || 0);
          const products = await searchGlobalMallDiscordProducts(env, { sellerId: sellerScope, limit: 24 });
          await replyPatch(
            buildCatalogEmbedAndComponents({
              products,
              page: nextPage,
              title: boundShopName ? locCopy.panelTitle(boundShopName) : locCopy.globalPanelTitle,
              copy: locCopy,
              ephemeral: true,
              pagePrefix: sellerScope ? `dc:page:s:${sellerScope}` : 'dc:page:g',
            })
          );
          return;
        }
      }

      if (type === 5) {
        if (customId.startsWith('dc:x402_submit:')) {
          const parentOrderId = customId.slice('dc:x402_submit:'.length);
          const txHash = getModalFieldValue(interaction, 'tx_hash');
          const payload = await handleDiscordX402Verification({
            db,
            env,
            origin,
            parentOrderId,
            discordUserId,
            txHashInput: txHash,
            locale: resolvedLocale,
            ctx,
            fetchImpl,
          });
          await replyPatch(payload);
          return;
        }

        if (customId.startsWith('dc:warranty_submit:')) {
          const orderCode = customId.slice('dc:warranty_submit:'.length);
          const reason = getModalFieldValue(interaction, 'reason');
          const detail = getModalFieldValue(interaction, 'detail');
          const wRes = await handleDiscordWarrantySubmit({
            db,
            env,
            orderCode,
            discordUserId,
            reason,
            detail,
            locale: resolvedLocale,
            fetchImpl,
          });
          await replyPatch(wRes.payload);
          return;
        }
      }
    } catch (err: any) {
      await replyPatch({
        flags: DISCORD_EPHEMERAL_FLAG,
        content: `Error: ${sanitizeDiscordText(err?.message || 'Unexpected error', 180)}`,
      });
    }
  })();

  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(asyncTask);
  }

  return {
    status: 200,
    body: { type: 5, data: { flags: DISCORD_EPHEMERAL_FLAG } },
    asyncTask,
  };
}

async function handleProductCheckoutEntry(params: {
  db: D1Database;
  env: SellerDiscordServiceEnv;
  origin: string;
  productId: string;
  botMode: 'PLATFORM_SHARED' | 'BYO_BOT';
  applicationId: string;
  discordUserId: string;
  discordUsername: string;
  boundSellerId?: string | null;
  guildId?: string | null;
  channelId?: string | null;
  interactionToken: string;
  locale: DiscordBotLocale;
  replyPatch: (payload: Record<string, unknown>) => Promise<void>;
  ctx?: { waitUntil?: (p: Promise<any>) => void } | null;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const { db, env, origin, productId, boundSellerId, locale, replyPatch } = params;
  const copy = getDiscordCopy(locale);

  const product = await db
    .prepare(
      `SELECT sp.id, sp.seller_id, sp.name, sp.price_core,
              COALESCE(sp.product_type, 'digital') AS product_type,
              COALESCE(sp.fulfillment_mode, 'AUTO_VAULT') AS fulfillment_mode,
              COALESCE(sp.is_affiliate, 0) AS is_affiliate,
              CASE WHEN TRIM(COALESCE(sp.buyer_note_prompt, '')) != '' THEN 1 ELSE 0 END AS requires_buyer_note,
              COALESCE(sp.billing_mode, 'ONE_TIME') AS billing_mode,
              sp.variants_json,
              s.slug AS seller_slug, s.status AS seller_status
       FROM seller_products sp
       JOIN sellers s ON s.id = sp.seller_id AND s.deleted_at IS NULL
       WHERE sp.id = ? AND sp.status IN ('APPROVED', 'ACTIVE') AND COALESCE(sp.is_paused, 0) = 0 AND sp.deleted_at IS NULL
       LIMIT 1`
    )
    .bind(productId)
    .first<any>();

  if (!product || product.seller_status !== 'ACTIVE') {
    await replyPatch({ flags: DISCORD_EPHEMERAL_FLAG, content: copy.shopNotActive });
    return;
  }
  if (boundSellerId && String(product.seller_id) !== String(boundSellerId)) {
    await replyPatch({ flags: DISCORD_EPHEMERAL_FLAG, content: copy.productNotInBoundShop });
    return;
  }

  const gwInfo = await getSellerActiveDiscordGateways(db, String(product.seller_id));
  const cls = classifyProductForDiscord({ ...product, has_active_gateway: gwInfo.gateways.length > 0 });
  if (cls.mode !== 'BOT_CHAT_DIRECT' || gwInfo.gateways.length === 0) {
    const storeUrl = buildDiscordStoreWebUrl(origin, String(product.seller_slug), String(product.id), locale);
    await replyPatch({
      flags: DISCORD_EPHEMERAL_FLAG,
      content: copy.noDirectGateway,
      components: [{ type: 1, components: [{ type: 2, style: 5, label: copy.openWebStoreBtn, url: storeUrl }] }],
    });
    return;
  }

  if (gwInfo.gateways.length === 1) {
    const orderRes = await createDiscordDirectOrder({
      db,
      env,
      origin,
      productId: String(product.id),
      gateway: gwInfo.gateways[0],
      botMode: params.botMode,
      applicationId: params.applicationId,
      discordUserId: params.discordUserId,
      discordUsername: params.discordUsername,
      boundSellerId,
      guildId: params.guildId,
      channelId: params.channelId,
      interactionToken: params.interactionToken,
      locale,
      ctx: params.ctx,
      fetchImpl: params.fetchImpl,
    });
    await replyPatch(orderRes.payload);
    return;
  }

  const labels: Record<DiscordGatewayChoice, string> = {
    SEPAY: 'VietQR SePay',
    MOMO: 'MoMo Direct',
    X402_DIRECT: 'Crypto X402',
    ALIPAY: 'Alipay Direct',
  };
  await replyPatch({
    flags: DISCORD_EPHEMERAL_FLAG,
    content: copy.chooseGatewayTitle(sanitizeDiscordText(product.name, 90), Math.round(Number(product.price_core || 0))),
    components: [
      {
        type: 1,
        components: gwInfo.gateways.map((g) => ({
          type: 2,
          style: g === 'SEPAY' ? 3 : 1,
          custom_id: `dc:pay:${product.id}:${g}`,
          label: labels[g],
        })),
      },
    ],
  });
}

// ── Safe View Helpers for Seller/Admin APIs (Rule 10: ZERO raw secrets) ──

export function buildSafeSellerDiscordBotView(params: {
  seller: { id: string; slug?: string | null; status?: string | null };
  bot: SellerDiscordBotRow | null;
  guildLinks: SellerDiscordGuildLinkRow[];
  origin: string;
  env: SellerDiscordServiceEnv;
}) {
  const { seller, bot, guildLinks, origin, env } = params;
  const plat = getPlatformDiscordConfigStatus(env);
  return {
    platform_bot: plat,
    configured: Boolean(bot),
    mode: bot?.mode || 'PLATFORM_SHARED',
    byo_configured: Boolean(bot?.bot_public_id && bot?.application_id && bot?.public_key),
    bot_public_id: bot?.bot_public_id || null,
    interactions_endpoint_url: bot?.bot_public_id ? buildDiscordWebhookEndpointUrl(origin, bot.bot_public_id) : null,
    application_id: bot?.application_id || null,
    public_key_prefix: bot?.public_key ? `${bot.public_key.slice(0, 8)}••••${bot.public_key.slice(-4)}` : null,
    bot_token_prefix: bot?.bot_token_prefix || null,
    bot_username: bot?.bot_username || null,
    is_enabled: bot ? Number(bot.is_enabled) === 1 : true,
    approval_status: bot?.approval_status || 'APPROVED',
    approval_note: bot?.approval_note || null,
    admin_locked: bot ? Number(bot.admin_locked) === 1 : false,
    admin_lock_reason: bot?.admin_lock_reason || null,
    default_lang: (bot?.default_lang || 'vi') as DiscordBotLocale,
    welcome_message_vi: bot?.welcome_message_vi || '',
    welcome_message_en: bot?.welcome_message_en || '',
    support_contact: bot?.support_contact || '',
    has_owner_webhook: Boolean(bot?.owner_webhook_url_encrypted),
    owner_webhook_prefix: bot?.owner_webhook_prefix || null,
    notify_new_order: bot ? Number(bot.notify_new_order) === 1 : true,
    notify_low_stock: bot ? Number(bot.notify_low_stock) === 1 : true,
    notify_new_dispute: bot ? Number(bot.notify_new_dispute) === 1 : true,
    commands_synced_at: bot?.commands_synced_at || null,
    last_interaction_at: bot?.last_interaction_at || null,
    last_error: bot?.last_error || null,
    total_bot_orders: Number(bot?.total_bot_orders || 0),
    total_bot_revenue_vnd: Number(bot?.total_bot_revenue_vnd || 0),
    guild_links: guildLinks.map((g) => ({
      id: g.id,
      guild_id: g.guild_id,
      guild_name: g.guild_name || g.guild_id,
      channel_id: g.channel_id || null,
      panel_message_id: g.panel_message_id || null,
      bot_mode: g.bot_mode,
      linked_at: g.linked_at,
      is_active: Number(g.is_active) === 1,
    })),
    seller_active_for_global_mall: String(seller.status || '').toUpperCase() === 'ACTIVE',
  };
}

export { maskDiscordToken, maskDiscordWebhookUrl };
