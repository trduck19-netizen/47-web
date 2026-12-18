/**
 * PLAN-10 Universal Mall Guide Portal & AI Quick-Execute Hub — Catalog SSOT
 *
 * Single source of truth for:
 * - 5 Guide Tracks (`getting-started`, `buyer`, `seller`, `ai-hub`, `trust-support`)
 * - 22 Multilingual Guide Articles (synced 1:1 with `functions/routes/guide_routes.ts` & `src/locales/packs/guide-*.json`)
 * - 22 Live Buyer MCP Tools (`functions/routes/mcp_buyer_routes.ts`)
 * - 22 Live Seller MCP Tools (`functions/routes/mcp_seller_routes.ts`)
 * - 6 Built-in MCP Prompts (3 Buyer + 3 Seller)
 * - 4 Seller Outbound Event Webhook Types (`functions/services/seller_event_webhook_service.ts`)
 * - 6 Deterministic API/MCP Error Recovery Codes
 *
 * All sample credentials strictly use Rule 10 safe placeholders (`*_CHANGE_ME`).
 */

export type GuideTrackId = 'getting-started' | 'buyer' | 'seller' | 'ai-hub' | 'trust-support';
export type GuideBadgeTone = 'sky' | 'orange' | 'emerald' | 'violet' | 'amber';
export type GuideAudience = 'all' | 'buyer' | 'seller' | 'ai';
export type GuideBadgeType = 'POPULAR' | 'AI' | 'NEW';

export interface GuideTrackMeta {
  id: GuideTrackId;
  iconName: string;
  order: number;
  badgeTone: GuideBadgeTone;
}

export interface GuideCodeSnippet {
  lang: string;
  labelKey: string;
  content: string;
}

export interface GuideArticleMeta {
  id: string;
  slug: string;
  keyId: string;
  order: number;
  trackId: GuideTrackId;
  iconName: string;
  audience: GuideAudience;
  estimatedMinutes: number;
  badge?: GuideBadgeType;
  deepLinkPath: string;
  stepCount: number;
  troubleshootCount: number;
  relatedSlugs: string[];
  codeSnippet?: GuideCodeSnippet;
}

export interface AiMcpToolMeta {
  name: string;
  scope: string;
  hitl?: boolean;
  summaryKey: string;
  sampleArgs: Record<string, unknown>;
}

export interface AiMcpPromptMeta {
  name: string;
  role: 'buyer' | 'seller';
  summaryKey: string;
  arguments: readonly string[];
}

export interface AiWebhookEventMeta {
  event: 'order.paid' | 'order.disputed' | 'stock.low' | 'message.received';
  summaryKey: string;
  samplePayload: Record<string, unknown>;
}

export interface AiErrorCodeMeta {
  status: number;
  code: string;
  summaryKey: string;
  actionKey: string;
}

export interface AiDiscoveryEndpointMeta {
  id: string;
  method: 'GET' | 'POST';
  path: string;
  host: 'guide' | 'storefront';
  contentType: string;
  labelKey: string;
}

export const GUIDE_TRACKS: readonly GuideTrackMeta[] = [
  { id: 'getting-started', iconName: 'Compass', order: 1, badgeTone: 'sky' },
  { id: 'buyer', iconName: 'ShoppingBag', order: 2, badgeTone: 'orange' },
  { id: 'seller', iconName: 'Store', order: 3, badgeTone: 'emerald' },
  { id: 'ai-hub', iconName: 'Bot', order: 4, badgeTone: 'violet' },
  { id: 'trust-support', iconName: 'ShieldCheck', order: 5, badgeTone: 'amber' },
] as const;

const SNIPPET_DISCOVERY_CURL = `# 1. Fetch zero-fluff AI quickstart & deterministic task graph
curl -fsSL https://guide-universal-mall.pages.dev/ai.md
curl -fsSL https://guide-universal-mall.pages.dev/ai/playbook.json

# 2. Initialize Buyer MCP in safe Sandbox Mode (zero production writes)
curl -X POST https://universal-mall-shop.pages.dev/api/mcp/buyer \\
  -H "Content-Type: application/json" \\
  -H "X-User-AI-Key: wcg_ai_usr_CHANGE_ME" \\
  -H "X-Device-Id: agent-sandbox-01" \\
  -H "X-Mall-Mode: sandbox" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"my-agent","version":"1.0.0"}}}'`;

const SNIPPET_BUYER_MCP_CONFIG = `{
  "mcpServers": {
    "universal-mall-buyer": {
      "url": "https://universal-mall-shop.pages.dev/api/mcp/buyer",
      "headers": {
        "X-User-AI-Key": "wcg_ai_usr_CHANGE_ME",
        "X-Device-Id": "desktop-agent-01"
      }
    },
    "universal-mall-single-shop": {
      "url": "https://universal-mall-shop.pages.dev/api/mcp/stores/pine-game-store",
      "headers": {
        "X-User-AI-Key": "wcg_ai_usr_CHANGE_ME",
        "X-Device-Id": "desktop-agent-01"
      }
    }
  }
}`;

const SNIPPET_SELLER_MCP_CONFIG = `{
  "mcpServers": {
    "universal-mall-seller": {
      "url": "https://universal-mall-shop.pages.dev/api/mcp/seller",
      "headers": {
        "X-Store-Key": "wcg_sk_CHANGE_ME",
        "X-Device-Id": "seller-ops-agent-01"
      }
    }
  }
}`;

const SNIPPET_WEBHOOK_HMAC = `import crypto from 'node:crypto';

export function verifyMallWebhook(rawBody, signatureHeader, timestampHeader) {
  const secret = process.env.MALL_WEBHOOK_SECRET || 'whsec_CHANGE_ME';
  const ts = Number(timestampHeader);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) {
    return false;
  }
  const expected = 'sha256=' + crypto
    .createHmac('sha256', secret)
    .update(\`\${timestampHeader}.\${rawBody}\`)
    .digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signatureHeader || ''), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}`;

export const GUIDE_ARTICLES: readonly GuideArticleMeta[] = [
  // === Track 1: Getting Started (3) ===
  {
    id: 'guide-01',
    slug: 'platform-overview',
    keyId: 'platformOverview',
    order: 1,
    trackId: 'getting-started',
    iconName: 'LayoutGrid',
    audience: 'all',
    estimatedMinutes: 3,
    badge: 'POPULAR',
    deepLinkPath: '/',
    stepCount: 4,
    troubleshootCount: 2,
    relatedSlugs: ['register-login-passkey', 'global-checkout-payments', 'open-shop-studio-policies'],
  },
  {
    id: 'guide-02',
    slug: 'register-login-passkey',
    keyId: 'registerLoginPasskey',
    order: 2,
    trackId: 'getting-started',
    iconName: 'KeyRound',
    audience: 'all',
    estimatedMinutes: 4,
    badge: 'NEW',
    deepLinkPath: '/login',
    stepCount: 5,
    troubleshootCount: 2,
    relatedSlugs: ['account-profile-security', 'platform-overview', 'troubleshooting-faq'],
  },
  {
    id: 'guide-03',
    slug: 'account-profile-security',
    keyId: 'accountProfileSecurity',
    order: 3,
    trackId: 'getting-started',
    iconName: 'UserCog',
    audience: 'all',
    estimatedMinutes: 4,
    deepLinkPath: '/account',
    stepCount: 5,
    troubleshootCount: 2,
    relatedSlugs: ['register-login-passkey', 'ai-buyer-mcp-cookbook', 'warranty-disputes-reviews'],
  },

  // === Track 2: Buyer Guide (7) ===
  {
    id: 'guide-04',
    slug: 'search-filter-compare',
    keyId: 'searchFilterCompare',
    order: 4,
    trackId: 'buyer',
    iconName: 'Search',
    audience: 'buyer',
    estimatedMinutes: 4,
    badge: 'POPULAR',
    deepLinkPath: '/store',
    stepCount: 4,
    troubleshootCount: 2,
    relatedSlugs: ['product-trials-bundles', 'vouchers-deal-hunter-missions', 'global-checkout-payments'],
  },
  {
    id: 'guide-05',
    slug: 'product-trials-bundles',
    keyId: 'productTrialsBundles',
    order: 5,
    trackId: 'buyer',
    iconName: 'PackagePlus',
    audience: 'buyer',
    estimatedMinutes: 4,
    badge: 'NEW',
    deepLinkPath: '/store',
    stepCount: 4,
    troubleshootCount: 2,
    relatedSlugs: ['search-filter-compare', 'global-checkout-payments', 'order-history-instant-delivery'],
  },
  {
    id: 'guide-06',
    slug: 'vouchers-deal-hunter-missions',
    keyId: 'vouchersDealHunterMissions',
    order: 6,
    trackId: 'buyer',
    iconName: 'Ticket',
    audience: 'buyer',
    estimatedMinutes: 5,
    deepLinkPath: '/deal-hunter',
    stepCount: 5,
    troubleshootCount: 2,
    relatedSlugs: ['search-filter-compare', 'global-checkout-payments', 'bounties-p2p-chat-bots'],
  },
  {
    id: 'guide-07',
    slug: 'global-checkout-payments',
    keyId: 'globalCheckoutPayments',
    order: 7,
    trackId: 'buyer',
    iconName: 'QrCode',
    audience: 'buyer',
    estimatedMinutes: 5,
    badge: 'POPULAR',
    deepLinkPath: '/store',
    stepCount: 5,
    troubleshootCount: 2,
    relatedSlugs: ['order-history-instant-delivery', 'vouchers-deal-hunter-missions', 'warranty-disputes-reviews'],
  },
  {
    id: 'guide-08',
    slug: 'order-history-instant-delivery',
    keyId: 'orderHistoryInstantDelivery',
    order: 8,
    trackId: 'buyer',
    iconName: 'ReceiptText',
    audience: 'buyer',
    estimatedMinutes: 4,
    badge: 'POPULAR',
    deepLinkPath: '/account',
    stepCount: 5,
    troubleshootCount: 2,
    relatedSlugs: ['global-checkout-payments', 'warranty-disputes-reviews', 'ai-buyer-mcp-cookbook'],
  },
  {
    id: 'guide-09',
    slug: 'warranty-disputes-reviews',
    keyId: 'warrantyDisputesReviews',
    order: 9,
    trackId: 'buyer',
    iconName: 'ShieldAlert',
    audience: 'buyer',
    estimatedMinutes: 5,
    deepLinkPath: '/account',
    stepCount: 5,
    troubleshootCount: 2,
    relatedSlugs: ['order-history-instant-delivery', 'trust-safety-legal-overview', 'troubleshooting-faq'],
  },
  {
    id: 'guide-10',
    slug: 'bounties-p2p-chat-bots',
    keyId: 'bountiesP2pChatBots',
    order: 10,
    trackId: 'buyer',
    iconName: 'MessageSquare',
    audience: 'buyer',
    estimatedMinutes: 4,
    deepLinkPath: '/peer-market',
    stepCount: 4,
    troubleshootCount: 2,
    relatedSlugs: ['vouchers-deal-hunter-missions', 'telegram-discord-bots', 'trust-safety-legal-overview'],
  },

  // === Track 3: Seller Guide (6) ===
  {
    id: 'guide-11',
    slug: 'open-shop-studio-policies',
    keyId: 'openShopStudioPolicies',
    order: 11,
    trackId: 'seller',
    iconName: 'Store',
    audience: 'seller',
    estimatedMinutes: 5,
    badge: 'POPULAR',
    deepLinkPath: '/seller',
    stepCount: 5,
    troubleshootCount: 2,
    relatedSlugs: ['products-vault-r2-mcp', 'direct-payment-gateways', 'trust-safety-legal-overview'],
  },
  {
    id: 'guide-12',
    slug: 'products-vault-r2-mcp',
    keyId: 'productsVaultR2Mcp',
    order: 12,
    trackId: 'seller',
    iconName: 'Boxes',
    audience: 'seller',
    estimatedMinutes: 6,
    badge: 'POPULAR',
    deepLinkPath: '/seller#/products',
    stepCount: 5,
    troubleshootCount: 2,
    relatedSlugs: ['open-shop-studio-policies', 'orders-disputes-shipping', 'ai-seller-mcp-cookbook'],
  },
  {
    id: 'guide-13',
    slug: 'direct-payment-gateways',
    keyId: 'directPaymentGateways',
    order: 13,
    trackId: 'seller',
    iconName: 'Landmark',
    audience: 'seller',
    estimatedMinutes: 6,
    badge: 'NEW',
    deepLinkPath: '/seller#/sepay',
    stepCount: 5,
    troubleshootCount: 2,
    relatedSlugs: ['open-shop-studio-policies', 'global-checkout-payments', 'orders-disputes-shipping'],
  },
  {
    id: 'guide-14',
    slug: 'orders-disputes-shipping',
    keyId: 'ordersDisputesShipping',
    order: 14,
    trackId: 'seller',
    iconName: 'Truck',
    audience: 'seller',
    estimatedMinutes: 5,
    deepLinkPath: '/seller#/orders',
    stepCount: 5,
    troubleshootCount: 2,
    relatedSlugs: ['products-vault-r2-mcp', 'warranty-disputes-reviews', 'telegram-discord-bots'],
  },
  {
    id: 'guide-15',
    slug: 'growth-vouchers-ads-affiliate',
    keyId: 'growthVouchersAdsAffiliate',
    order: 15,
    trackId: 'seller',
    iconName: 'TrendingUp',
    audience: 'seller',
    estimatedMinutes: 5,
    deepLinkPath: '/seller#/vouchers',
    stepCount: 5,
    troubleshootCount: 2,
    relatedSlugs: ['products-vault-r2-mcp', 'vouchers-deal-hunter-missions', 'ai-seller-mcp-cookbook'],
  },
  {
    id: 'guide-16',
    slug: 'telegram-discord-bots',
    keyId: 'telegramDiscordBots',
    order: 16,
    trackId: 'seller',
    iconName: 'Send',
    audience: 'seller',
    estimatedMinutes: 6,
    badge: 'NEW',
    deepLinkPath: '/seller#/telegram-bot',
    stepCount: 5,
    troubleshootCount: 2,
    relatedSlugs: ['direct-payment-gateways', 'orders-disputes-shipping', 'webhooks-openapi-automation'],
  },

  // === Track 4: AI & Automation Hub (4) ===
  {
    id: 'guide-17',
    slug: 'ai-quick-execute-hub',
    keyId: 'aiQuickExecuteHub',
    order: 17,
    trackId: 'ai-hub',
    iconName: 'Cpu',
    audience: 'ai',
    estimatedMinutes: 4,
    badge: 'AI',
    deepLinkPath: '/ai',
    stepCount: 4,
    troubleshootCount: 2,
    relatedSlugs: ['ai-buyer-mcp-cookbook', 'ai-seller-mcp-cookbook', 'webhooks-openapi-automation'],
    codeSnippet: {
      lang: 'bash',
      labelKey: 'guidePortal.aiHub.snippets.discoveryCurl',
      content: SNIPPET_DISCOVERY_CURL,
    },
  },
  {
    id: 'guide-18',
    slug: 'ai-buyer-mcp-cookbook',
    keyId: 'aiBuyerMcpCookbook',
    order: 18,
    trackId: 'ai-hub',
    iconName: 'Sparkles',
    audience: 'ai',
    estimatedMinutes: 6,
    badge: 'AI',
    deepLinkPath: '/account',
    stepCount: 5,
    troubleshootCount: 2,
    relatedSlugs: ['ai-quick-execute-hub', 'order-history-instant-delivery', 'webhooks-openapi-automation'],
    codeSnippet: {
      lang: 'json',
      labelKey: 'guidePortal.aiHub.snippets.buyerMcpConfig',
      content: SNIPPET_BUYER_MCP_CONFIG,
    },
  },
  {
    id: 'guide-19',
    slug: 'ai-seller-mcp-cookbook',
    keyId: 'aiSellerMcpCookbook',
    order: 19,
    trackId: 'ai-hub',
    iconName: 'Terminal',
    audience: 'ai',
    estimatedMinutes: 6,
    badge: 'AI',
    deepLinkPath: '/seller#/api-keys',
    stepCount: 5,
    troubleshootCount: 2,
    relatedSlugs: ['ai-quick-execute-hub', 'products-vault-r2-mcp', 'webhooks-openapi-automation'],
    codeSnippet: {
      lang: 'json',
      labelKey: 'guidePortal.aiHub.snippets.sellerMcpConfig',
      content: SNIPPET_SELLER_MCP_CONFIG,
    },
  },
  {
    id: 'guide-20',
    slug: 'webhooks-openapi-automation',
    keyId: 'webhooksOpenapiAutomation',
    order: 20,
    trackId: 'ai-hub',
    iconName: 'Webhook',
    audience: 'ai',
    estimatedMinutes: 6,
    badge: 'AI',
    deepLinkPath: '/seller#/api-keys',
    stepCount: 5,
    troubleshootCount: 2,
    relatedSlugs: ['ai-seller-mcp-cookbook', 'ai-quick-execute-hub', 'telegram-discord-bots'],
    codeSnippet: {
      lang: 'javascript',
      labelKey: 'guidePortal.aiHub.snippets.webhookHmacVerify',
      content: SNIPPET_WEBHOOK_HMAC,
    },
  },

  // === Track 5: Trust, Safety & Support (2) ===
  {
    id: 'guide-21',
    slug: 'trust-safety-legal-overview',
    keyId: 'trustSafetyLegalOverview',
    order: 21,
    trackId: 'trust-support',
    iconName: 'Scale',
    audience: 'all',
    estimatedMinutes: 5,
    deepLinkPath: '/terms',
    stepCount: 4,
    troubleshootCount: 2,
    relatedSlugs: ['warranty-disputes-reviews', 'open-shop-studio-policies', 'troubleshooting-faq'],
  },
  {
    id: 'guide-22',
    slug: 'troubleshooting-faq',
    keyId: 'troubleshootingFaq',
    order: 22,
    trackId: 'trust-support',
    iconName: 'LifeBuoy',
    audience: 'all',
    estimatedMinutes: 4,
    deepLinkPath: '/support',
    stepCount: 4,
    troubleshootCount: 2,
    relatedSlugs: ['register-login-passkey', 'global-checkout-payments', 'warranty-disputes-reviews'],
  },
] as const;

export const GUIDE_SLUGS: readonly string[] = GUIDE_ARTICLES.map((a) => a.slug);
export const GUIDE_SLUG_SET: ReadonlySet<string> = new Set(GUIDE_SLUGS);

export const GUIDE_ARTICLE_BY_SLUG: Readonly<Record<string, GuideArticleMeta>> = Object.freeze(
  GUIDE_ARTICLES.reduce<Record<string, GuideArticleMeta>>((acc, item) => {
    acc[item.slug] = item;
    return acc;
  }, {})
);

export function getGuideArticleBySlug(slug: string): GuideArticleMeta | undefined {
  const clean = String(slug || '').trim().toLowerCase();
  return GUIDE_ARTICLE_BY_SLUG[clean];
}

export function getGuideArticlesByTrack(trackId: GuideTrackId): GuideArticleMeta[] {
  return GUIDE_ARTICLES.filter((a) => a.trackId === trackId);
}

/**
 * Exact 16 live Buyer MCP tools from `functions/routes/mcp_buyer_routes.ts`
 */
export const AI_BUYER_MCP_TOOLS: readonly AiMcpToolMeta[] = [
  {
    name: 'search_products',
    scope: 'shopping',
    summaryKey: 'guidePortal.aiHub.buyerTools.search_products',
    sampleArgs: { query: 'cloud license', mcp_only: true, limit: 10 },
  },
  {
    name: 'get_product_detail',
    scope: 'shopping',
    summaryKey: 'guidePortal.aiHub.buyerTools.get_product_detail',
    sampleArgs: { product_id: 'sprod_demo_001' },
  },
  {
    name: 'get_store_info',
    scope: 'shopping',
    summaryKey: 'guidePortal.aiHub.buyerTools.get_store_info',
    sampleArgs: { seller_slug: 'pine-game-store' },
  },
  {
    name: 'submit_buy_intent',
    scope: 'shopping',
    summaryKey: 'guidePortal.aiHub.buyerTools.submit_buy_intent',
    sampleArgs: { query: 'annual seat', quantity: 5, max_unit_core: 120000 },
  },
  {
    name: 'create_direct_order',
    scope: 'shopping',
    hitl: true,
    summaryKey: 'guidePortal.aiHub.buyerTools.create_direct_order',
    sampleArgs: { product_id: 'sprod_demo_001', quantity: 1, max_total_core: 250000 },
  },
  {
    name: 'get_order_status',
    scope: 'shopping',
    summaryKey: 'guidePortal.aiHub.buyerTools.get_order_status',
    sampleArgs: { order_code: 'ORD_DEMO_001' },
  },
  {
    name: 'get_vault_item',
    scope: 'shopping',
    summaryKey: 'guidePortal.aiHub.buyerTools.get_vault_item',
    sampleArgs: { order_code: 'ORD_DEMO_001' },
  },
  {
    name: 'report_order',
    scope: 'shopping',
    summaryKey: 'guidePortal.aiHub.buyerTools.report_order',
    sampleArgs: { order_id: 'sord_demo_001', reason: 'INVALID_CODE', note: 'Activation failed' },
  },
  {
    name: 'request_product_trial',
    scope: 'shopping',
    summaryKey: 'guidePortal.aiHub.buyerTools.request_product_trial',
    sampleArgs: { product_id: 'sprod_demo_001' },
  },
  {
    name: 'list_digital_bundles',
    scope: 'shopping',
    summaryKey: 'guidePortal.aiHub.buyerTools.list_digital_bundles',
    sampleArgs: { seller_slug: 'pine-game-store' },
  },
  {
    name: 'create_bundle_direct_order',
    scope: 'shopping',
    hitl: true,
    summaryKey: 'guidePortal.aiHub.buyerTools.create_bundle_direct_order',
    sampleArgs: { campaign_id: 'bndl_demo_01', selections: [{ product_id: 'sprod_demo_001', quantity: 1 }] },
  },
  {
    name: 'list_my_orders',
    scope: 'shopping',
    summaryKey: 'guidePortal.aiHub.buyerTools.list_my_orders',
    sampleArgs: { status: 'PAID', limit: 10, offset: 0 },
  },
  {
    name: 'get_order_download_link',
    scope: 'shopping | digital',
    summaryKey: 'guidePortal.aiHub.buyerTools.get_order_download_link',
    sampleArgs: { order_code: 'ORD_DEMO_001' },
  },
  {
    name: 'confirm_order_received',
    scope: 'shopping',
    summaryKey: 'guidePortal.aiHub.buyerTools.confirm_order_received',
    sampleArgs: { order_code: 'ORD_DEMO_001' },
  },
  {
    name: 'rate_order',
    scope: 'reviews',
    summaryKey: 'guidePortal.aiHub.buyerTools.rate_order',
    sampleArgs: { order_id: 'sord_demo_001', stars: 5, comment: 'Fast automated delivery' },
  },
  {
    name: 'list_available_vouchers',
    scope: 'shopping',
    summaryKey: 'guidePortal.aiHub.buyerTools.list_available_vouchers',
    sampleArgs: { seller_slug: 'pine-game-store', limit: 10 },
  },
  {
    name: 'manage_cart_addresses_wishlist',
    scope: 'shopping | addresses_wishlist',
    summaryKey: 'guidePortal.aiHub.buyerTools.manage_cart_addresses_wishlist',
    sampleArgs: { action: 'cart_list' },
  },
  {
    name: 'bounty_board',
    scope: 'shopping',
    summaryKey: 'guidePortal.aiHub.buyerTools.bounty_board',
    sampleArgs: { action: 'list', limit: 10 },
  },
  {
    name: 'compare_and_watch_deals',
    scope: 'digital | shopping',
    summaryKey: 'guidePortal.aiHub.buyerTools.compare_and_watch_deals',
    sampleArgs: { action: 'compare_offers', query: 'annual seat', limit: 10 },
  },
  {
    name: 'shipping_and_disputes',
    scope: 'shopping | disputes',
    summaryKey: 'guidePortal.aiHub.buyerTools.shipping_and_disputes',
    sampleArgs: { action: 'track_shipment', order_code: 'ORD_DEMO_001' },
  },
  {
    name: 'customer_messages',
    scope: 'messages',
    summaryKey: 'guidePortal.aiHub.buyerTools.customer_messages',
    sampleArgs: { action: 'list_conversations', limit: 10 },
  },
  {
    name: 'member_hub_and_policies',
    scope: 'profile | rewards | notifications | peer_market',
    summaryKey: 'guidePortal.aiHub.buyerTools.member_hub_and_policies',
    sampleArgs: { action: 'search_policies_and_guides', query: 'warranty' },
  },
] as const;

/**
 * Exact 22 live Seller MCP tools from `functions/routes/mcp_seller_routes.ts`
 */
export const AI_SELLER_MCP_TOOLS: readonly AiMcpToolMeta[] = [
  {
    name: 'list_my_products',
    scope: 'READ_ONLY',
    summaryKey: 'guidePortal.aiHub.sellerTools.list_my_products',
    sampleArgs: { status: 'APPROVED', limit: 20 },
  },
  {
    name: 'create_product',
    scope: 'PRODUCTS',
    summaryKey: 'guidePortal.aiHub.sellerTools.create_product',
    sampleArgs: {
      name: 'Pro Workspace Seat 1Y',
      price_core: 150000,
      product_type: 'digital',
      fulfillment_mode: 'AUTO_VAULT',
      warranty_hours: 72,
    },
  },
  {
    name: 'update_product',
    scope: 'PRODUCTS',
    hitl: true,
    summaryKey: 'guidePortal.aiHub.sellerTools.update_product',
    sampleArgs: { product_id: 'sprod_demo_001', price_core: 145000, is_paused: false },
  },
  {
    name: 'seller_upsert_product',
    scope: 'PRODUCTS',
    hitl: true,
    summaryKey: 'guidePortal.aiHub.sellerTools.seller_upsert_product',
    sampleArgs: { name: 'Dev License Pack', price_core: 199000, fulfillment_mode: 'AUTO_VAULT' },
  },
  {
    name: 'push_vault_codes',
    scope: 'CODES',
    summaryKey: 'guidePortal.aiHub.sellerTools.push_vault_codes',
    sampleArgs: { product_id: 'sprod_demo_001', codes: ['KEY-DEMO-0001', 'KEY-DEMO-0002'] },
  },
  {
    name: 'seller_sync_vault_codes',
    scope: 'CODES',
    summaryKey: 'guidePortal.aiHub.sellerTools.seller_sync_vault_codes',
    sampleArgs: { product_id: 'sprod_demo_001', codes: ['KEY-DEMO-0003'] },
  },
  {
    name: 'seller_dynamic_pricing',
    scope: 'PRODUCTS',
    hitl: true,
    summaryKey: 'guidePortal.aiHub.sellerTools.seller_dynamic_pricing',
    sampleArgs: { product_id: 'sprod_demo_001', price_core: 140000, original_price_core: 180000 },
  },
  {
    name: 'seller_affiliate_auto_resell',
    scope: 'PRODUCTS',
    summaryKey: 'guidePortal.aiHub.sellerTools.seller_affiliate_auto_resell',
    sampleArgs: { product_id: 'sprod_demo_001', resell_enabled: true, resell_commission_pct: 10 },
  },
  {
    name: 'list_orders',
    scope: 'READ_ONLY',
    summaryKey: 'guidePortal.aiHub.sellerTools.list_orders',
    sampleArgs: { status: 'PAID', limit: 20 },
  },
  {
    name: 'fulfill_manual_order',
    scope: 'ORDERS',
    summaryKey: 'guidePortal.aiHub.sellerTools.fulfill_manual_order',
    sampleArgs: { order_id: 'sord_demo_001', fulfillment_note: 'Delivered via seller portal', tracking_code: 'TRK-9001' },
  },
  {
    name: 'seller_configure_rfq',
    scope: 'PRODUCTS',
    summaryKey: 'guidePortal.aiHub.sellerTools.seller_configure_rfq',
    sampleArgs: { product_id: 'sprod_demo_001', rfq_enabled: true, rfq_floor_price_core: 110000, rfq_min_qty: 5 },
  },
  {
    name: 'get_shop_trust_status',
    scope: 'READ_ONLY',
    summaryKey: 'guidePortal.aiHub.sellerTools.get_shop_trust_status',
    sampleArgs: {},
  },
  {
    name: 'get_shop_dashboard_summary',
    scope: 'READ_ONLY',
    summaryKey: 'guidePortal.aiHub.sellerTools.get_shop_dashboard_summary',
    sampleArgs: { days: 7 },
  },
  {
    name: 'list_customer_messages',
    scope: 'READ_ONLY',
    summaryKey: 'guidePortal.aiHub.sellerTools.list_customer_messages',
    sampleArgs: { unread_only: true, limit: 10 },
  },
  {
    name: 'reply_customer_message',
    scope: 'ORDERS',
    summaryKey: 'guidePortal.aiHub.sellerTools.reply_customer_message',
    sampleArgs: { conversation_id: 'conv_demo_001', body: 'Your digital license is ready in Order History.' },
  },
  {
    name: 'list_disputes',
    scope: 'READ_ONLY',
    summaryKey: 'guidePortal.aiHub.sellerTools.list_disputes',
    sampleArgs: { status: 'OPEN', limit: 10 },
  },
  {
    name: 'respond_dispute',
    scope: 'ORDERS',
    hitl: true,
    summaryKey: 'guidePortal.aiHub.sellerTools.respond_dispute',
    sampleArgs: { dispute_id: 'disp_demo_001', response_text: 'Reviewing activation logs now.' },
  },
  {
    name: 'manage_vouchers',
    scope: 'VOUCHERS',
    hitl: true,
    summaryKey: 'guidePortal.aiHub.sellerTools.manage_vouchers',
    sampleArgs: { action: 'list' },
  },
  {
    name: 'manage_product_and_vault_lifecycle',
    scope: 'PRODUCTS | CODES | ORDERS',
    summaryKey: 'guidePortal.aiHub.sellerTools.manage_product_and_vault_lifecycle',
    sampleArgs: { action: 'list_vault_codes', product_id: 'sprod_demo_001', limit: 20 },
  },
  {
    name: 'manage_digital_bundles',
    scope: 'BUNDLES',
    hitl: true,
    summaryKey: 'guidePortal.aiHub.sellerTools.manage_digital_bundles',
    sampleArgs: { action: 'list' },
  },
  {
    name: 'seller_bounty_desk',
    scope: 'BOUNTIES',
    summaryKey: 'guidePortal.aiHub.sellerTools.seller_bounty_desk',
    sampleArgs: { action: 'list_feed', limit: 10 },
  },
  {
    name: 'get_shop_intelligence_and_health',
    scope: 'READ_ONLY',
    summaryKey: 'guidePortal.aiHub.sellerTools.get_shop_intelligence_and_health',
    sampleArgs: { demand_limit: 10 },
  },
] as const;

/**
 * Exact 6 MCP built-in prompts (3 Buyer + 3 Seller)
 */
export const AI_MCP_PROMPTS: readonly AiMcpPromptMeta[] = [
  {
    name: 'check_my_recent_orders',
    role: 'buyer',
    summaryKey: 'guidePortal.aiHub.prompts.check_my_recent_orders',
    arguments: [],
  },
  {
    name: 'find_verified_digital_deal',
    role: 'buyer',
    summaryKey: 'guidePortal.aiHub.prompts.find_verified_digital_deal',
    arguments: ['query'],
  },
  {
    name: 'check_best_vouchers',
    role: 'buyer',
    summaryKey: 'guidePortal.aiHub.prompts.check_best_vouchers',
    arguments: ['seller_slug'],
  },
  {
    name: 'today_shop_briefing',
    role: 'seller',
    summaryKey: 'guidePortal.aiHub.prompts.today_shop_briefing',
    arguments: ['days'],
  },
  {
    name: 'check_low_stock_and_disputes',
    role: 'seller',
    summaryKey: 'guidePortal.aiHub.prompts.check_low_stock_and_disputes',
    arguments: [],
  },
  {
    name: 'reply_unread_buyers_safely',
    role: 'seller',
    summaryKey: 'guidePortal.aiHub.prompts.reply_unread_buyers_safely',
    arguments: [],
  },
] as const;

/**
 * Exact 4 Seller Outbound Event Webhook types (`functions/services/seller_event_webhook_service.ts`)
 */
export const AI_WEBHOOK_EVENTS: readonly AiWebhookEventMeta[] = [
  {
    event: 'order.paid',
    summaryKey: 'guidePortal.aiHub.webhooks.orderPaid',
    samplePayload: { event: 'order.paid', order_id: 'sord_demo_001', amount_core: 150000, status: 'PAID' },
  },
  {
    event: 'order.disputed',
    summaryKey: 'guidePortal.aiHub.webhooks.orderDisputed',
    samplePayload: { event: 'order.disputed', dispute_id: 'disp_demo_001', order_id: 'sord_demo_001', reason: 'INVALID_CODE' },
  },
  {
    event: 'stock.low',
    summaryKey: 'guidePortal.aiHub.webhooks.stockLow',
    samplePayload: { event: 'stock.low', product_id: 'sprod_demo_001', remaining_stock: 2, threshold: 3 },
  },
  {
    event: 'message.received',
    summaryKey: 'guidePortal.aiHub.webhooks.messageReceived',
    samplePayload: { event: 'message.received', conversation_id: 'conv_demo_001', unread_count: 1 },
  },
] as const;

/**
 * Exact 6 deterministic API/MCP error recovery codes
 */
export const AI_ERROR_CODES: readonly AiErrorCodeMeta[] = [
  {
    status: 401,
    code: 'UNAUTHORIZED',
    summaryKey: 'guidePortal.aiHub.errors.e401',
    actionKey: 'guidePortal.aiHub.errors.e401Action',
  },
  {
    status: 403,
    code: 'DEVICE_LIMIT_EXCEEDED',
    summaryKey: 'guidePortal.aiHub.errors.e403Device',
    actionKey: 'guidePortal.aiHub.errors.e403DeviceAction',
  },
  {
    status: 403,
    code: 'INTERACTIVE_SESSION_REQUIRED',
    summaryKey: 'guidePortal.aiHub.errors.e403Interactive',
    actionKey: 'guidePortal.aiHub.errors.e403InteractiveAction',
  },
  {
    status: 409,
    code: 'CONFLICT',
    summaryKey: 'guidePortal.aiHub.errors.e409',
    actionKey: 'guidePortal.aiHub.errors.e409Action',
  },
  {
    status: 429,
    code: 'RATE_LIMITED',
    summaryKey: 'guidePortal.aiHub.errors.e429',
    actionKey: 'guidePortal.aiHub.errors.e429Action',
  },
  {
    status: 503,
    code: 'SERVICE_UNAVAILABLE',
    summaryKey: 'guidePortal.aiHub.errors.e503',
    actionKey: 'guidePortal.aiHub.errors.e503Action',
  },
] as const;

export const AI_DISCOVERY_ENDPOINTS: readonly AiDiscoveryEndpointMeta[] = [
  { id: 'ai-md', method: 'GET', path: '/ai.md', host: 'guide', contentType: 'text/markdown', labelKey: 'guidePortal.aiHub.epAiMd' },
  { id: 'ai-playbook', method: 'GET', path: '/ai/playbook.json', host: 'guide', contentType: 'application/json', labelKey: 'guidePortal.aiHub.epPlaybook' },
  { id: 'ai-buyer-md', method: 'GET', path: '/ai/buyer-mcp.md', host: 'guide', contentType: 'text/markdown', labelKey: 'guidePortal.aiHub.epBuyerMd' },
  { id: 'ai-seller-md', method: 'GET', path: '/ai/seller-mcp.md', host: 'guide', contentType: 'text/markdown', labelKey: 'guidePortal.aiHub.epSellerMd' },
  { id: 'llms-txt', method: 'GET', path: '/llms.txt', host: 'storefront', contentType: 'text/plain', labelKey: 'guidePortal.aiHub.epLlmsTxt' },
  { id: 'ucp-json', method: 'GET', path: '/.well-known/ucp', host: 'storefront', contentType: 'application/json', labelKey: 'guidePortal.aiHub.epUcp' },
  { id: 'openapi-buyer', method: 'GET', path: '/openapi/buyer.json', host: 'storefront', contentType: 'application/json', labelKey: 'guidePortal.aiHub.epOpenApiBuyer' },
  { id: 'openapi-seller', method: 'GET', path: '/openapi/seller.json', host: 'storefront', contentType: 'application/json', labelKey: 'guidePortal.aiHub.epOpenApiSeller' },
  { id: 'mcp-buyer', method: 'POST', path: '/api/mcp/buyer', host: 'storefront', contentType: 'application/json', labelKey: 'guidePortal.aiHub.epMcpBuyer' },
  { id: 'mcp-seller', method: 'POST', path: '/api/mcp/seller', host: 'storefront', contentType: 'application/json', labelKey: 'guidePortal.aiHub.epMcpSeller' },
] as const;

export const AI_MCP_CONFIG_TEMPLATES = {
  discoveryCurl: SNIPPET_DISCOVERY_CURL,
  buyerMcpConfig: SNIPPET_BUYER_MCP_CONFIG,
  sellerMcpConfig: SNIPPET_SELLER_MCP_CONFIG,
  webhookHmacVerify: SNIPPET_WEBHOOK_HMAC,
} as const;
