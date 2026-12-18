/**
 * WebMCP Storefront Registration & Automated Browser Agent Detection (Phase 3 Wave 3.2 / PLAN-11)
 * - Registers 7 strictly read-only discovery tools via navigator.modelContext (WebMCP) when available
 * - Exposes window.__PINE_WEBMCP__ lightweight bridge (0 external packages)
 * - Detects automated browser agents so welcome/marketing popups do not block agent DOM workflows
 */

export interface WebMcpToolAnnotations {
  title?: string;
  readOnlyHint: true;
  destructiveHint: false;
  idempotentHint: true;
  openWorldHint: false;
}

export interface WebMcpToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: WebMcpToolAnnotations;
  execute: (args: Record<string, unknown>) => Promise<unknown>;
}

const VALID_POLICY_TOPICS = [
  'terms',
  'privacy',
  'seller_rules',
  'support',
  'pricing',
  'payment',
  'delivery_refund',
  'complaint',
  'service_restrictions',
] as const;

type PolicyTopic = (typeof VALID_POLICY_TOPICS)[number];

const POLICY_CANONICAL_PATHS: Record<PolicyTopic, string> = {
  terms: '/en/terms',
  privacy: '/en/privacy',
  seller_rules: '/en/seller-rules',
  support: '/en/support',
  pricing: '/en/pricing-policy',
  payment: '/en/payment-policy',
  delivery_refund: '/en/delivery-refund-policy',
  complaint: '/en/complaint-policy',
  service_restrictions: '/en/service-restrictions',
};

const VALID_SEARCH_SORTS = new Set(['popular', 'price_asc', 'price_desc', 'rating', 'newest']);

function resolvePolicyTopic(rawTopic: unknown, rawQuery: unknown): PolicyTopic {
  const topicClean = String(rawTopic || '').trim().toLowerCase();
  if ((VALID_POLICY_TOPICS as readonly string[]).includes(topicClean)) {
    return topicClean as PolicyTopic;
  }
  const q = String(rawQuery || '').trim().toLowerCase();
  if (!q) return 'terms';
  if (/privacy|data|gdpr|personal|cookie|security/.test(q)) return 'privacy';
  if (/seller|merchant|shop|vendor|store|listing|affiliate/.test(q)) return 'seller_rules';
  if (/support|faq|help|contact|guide/.test(q)) return 'support';
  if (/price|pricing|fee|commission|voucher|discount/.test(q)) return 'pricing';
  if (/pay|payment|qr|crypto|wallet|sepay|momo|alipay|x402|currency|fx/.test(q)) return 'payment';
  if (/refund|deliver|escrow|warranty|shipping|vault|r2|download/.test(q)) return 'delivery_refund';
  if (/dispute|complaint|report|copyright|ip|scam|appeal/.test(q)) return 'complaint';
  if (/prohibit|restrict|ban|illegal|forbidden|blocked/.test(q)) return 'service_restrictions';
  return 'terms';
}

export function isAutomatedBrowserAgent(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  try {
    const navAny = navigator as Navigator & { modelContext?: unknown; webdriver?: boolean };
    if (navAny.modelContext) return true;
    if (navAny.webdriver === true) return true;
    const ua = String(navigator.userAgent || '');
    if (/ClaudeBot|ChatGPT-User|PerplexityBot|BrowserUse|MCP-Agent|OpenAI-Agent/i.test(ua)) {
      return true;
    }
    const qs = new URLSearchParams(window.location.search || '');
    if (qs.get('agent') === '1' || qs.get('webmcp') === '1') return true;
  } catch {}
  return false;
}

const WEBMCP_TOOLS: WebMcpToolSpec[] = [
  {
    name: 'search_digital_goods',
    description:
      'Search approved digital products and agent consumables on Universal Mall with optional payment country, price range, fulfillment mode, sorting, and pagination.',
    annotations: {
      title: 'Search Digital Goods',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        category: { type: 'string' },
        payment_country: {
          type: 'string',
          description: 'Optional ISO-2 payment country code or GLOBAL (e.g. VN, US, TH, SG, GLOBAL).',
        },
        min_price: { type: 'number', minimum: 0 },
        max_price: { type: 'number', minimum: 0 },
        fulfillment_mode: {
          type: 'string',
          enum: ['AUTO_VAULT', 'R2_FILE', 'REMOTE_MCP', 'EXTERNAL_LINK', 'MANUAL_SERVICE'],
        },
        sort: {
          type: 'string',
          enum: ['popular', 'price_asc', 'price_desc', 'rating', 'newest'],
        },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
        offset: { type: 'integer', minimum: 0 },
      },
    },
    execute: async (args) => {
      const qs = new URLSearchParams();
      qs.set('type', 'products');
      qs.set('product_type', 'digital');

      const q = String(args?.query || '').trim();
      const cat = String(args?.category || '').trim();
      const paymentCountry = String(args?.payment_country || '').trim().toUpperCase();
      const fulfillmentMode = String(args?.fulfillment_mode || '').trim().toUpperCase();
      const rawSort = String(args?.sort || '').trim().toLowerCase();
      const limit = Math.max(1, Math.min(50, Math.floor(Number(args?.limit || 12) || 12)));
      const offset = Math.max(0, Math.floor(Number(args?.offset || 0) || 0));
      const page = Math.floor(offset / limit) + 1;

      if (q) qs.set('q', q);
      if (cat) qs.set('category', cat);
      if (args?.min_price !== undefined && args?.min_price !== null && args?.min_price !== '') {
        const minP = Number(args.min_price);
        if (Number.isFinite(minP) && minP >= 0) qs.set('min_price', String(Math.floor(minP)));
      }
      if (args?.max_price !== undefined && args?.max_price !== null && args?.max_price !== '') {
        const maxP = Number(args.max_price);
        if (Number.isFinite(maxP) && maxP >= 0) qs.set('max_price', String(Math.floor(maxP)));
      }
      if (VALID_SEARCH_SORTS.has(rawSort)) qs.set('sort', rawSort);
      if (paymentCountry) qs.set('payment_country', paymentCountry);
      if (fulfillmentMode) {
        qs.set('fulfillment_mode', fulfillmentMode);
        if (fulfillmentMode === 'EXTERNAL_LINK') {
          qs.set('external_platform', 'EXTERNAL_LINK');
        }
      }
      qs.set('limit', String(limit));
      qs.set('page', String(page));
      if (offset > 0) qs.set('offset', String(offset));

      const res = await fetch(`/api/search?${qs.toString()}`, {
        headers: { Accept: 'application/json' },
      });
      const payload = (await res.json()) as Record<string, any>;
      if (payload?.results && Array.isArray(payload.results.products)) {
        let filtered = payload.results.products;
        if (fulfillmentMode && fulfillmentMode !== 'EXTERNAL_LINK') {
          filtered = filtered.filter((item: any) => {
            const mode = String(item?.fulfillment_mode || '').trim().toUpperCase();
            return !mode || mode === fulfillmentMode;
          });
        }
        if (paymentCountry && paymentCountry !== 'ALL') {
          filtered = filtered.filter((item: any) => {
            const display = String(item?.payment_display_country || '').trim().toUpperCase();
            const list = Array.isArray(item?.payment_countries)
              ? item.payment_countries.map((c: unknown) => String(c || '').trim().toUpperCase())
              : [];
            if (!display && list.length === 0) return true;
            return display === paymentCountry || display === 'GLOBAL' || list.includes(paymentCountry);
          });
        }
        payload.results = { ...payload.results, products: filtered };
      }
      return payload;
    },
  },
  {
    name: 'get_product_details',
    description: 'Fetch detailed product specification, pricing, stock, warranty, and seller trust info.',
    annotations: {
      title: 'Get Product Details',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['product_id'],
      properties: { product_id: { type: 'string' } },
    },
    execute: async (args) => {
      const pid = encodeURIComponent(String(args?.product_id || '').trim());
      if (!pid) return { success: false, error: 'product_id is required' };
      const res = await fetch(`/api/products/${pid}`, { headers: { Accept: 'application/json' } });
      return res.json();
    },
  },
  {
    name: 'check_seller_trust',
    description: 'Check public store profile, reputation score, and trust badge status by slug.',
    annotations: {
      title: 'Check Seller Trust',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['seller_slug'],
      properties: { seller_slug: { type: 'string' } },
    },
    execute: async (args) => {
      const slug = encodeURIComponent(String(args?.seller_slug || '').trim());
      if (!slug) return { success: false, error: 'seller_slug is required' };
      const res = await fetch(`/api/stores/${slug}`, { headers: { Accept: 'application/json' } });
      return res.json();
    },
  },
  {
    name: 'list_bounties',
    description: 'List open buyer bounty requests for digital goods on the marketplace.',
    annotations: {
      title: 'List Buyer Bounties',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
      },
    },
    execute: async (args) => {
      const cat = encodeURIComponent(String(args?.category || '').trim());
      const limit = Math.max(1, Math.min(50, Number(args?.limit || 20) || 20));
      const res = await fetch(`/api/bounties?category=${cat}&limit=${limit}`, {
        headers: { Accept: 'application/json' },
      });
      return res.json();
    },
  },
  {
    name: 'list_digital_bundles',
    description: 'List active digital pick-your-own bundle campaigns or fetch a single bundle campaign by ID.',
    annotations: {
      title: 'List Digital Bundles',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        campaign_id: { type: 'string', description: 'Optional bundle campaign ID to fetch a single campaign.' },
        seller_id: { type: 'string', description: 'Optional seller ID filter.' },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
      },
    },
    execute: async (args) => {
      const campaignId = String(args?.campaign_id || '').trim();
      if (campaignId) {
        const res = await fetch(`/api/digital/bundles/${encodeURIComponent(campaignId)}`, {
          headers: { Accept: 'application/json' },
        });
        return res.json();
      }
      const qs = new URLSearchParams();
      const sellerId = String(args?.seller_id || '').trim();
      const limit = Math.max(1, Math.min(50, Math.floor(Number(args?.limit || 20) || 20)));
      if (sellerId) qs.set('seller_id', sellerId);
      qs.set('limit', String(limit));
      const res = await fetch(`/api/digital/bundles?${qs.toString()}`, {
        headers: { Accept: 'application/json' },
      });
      return res.json();
    },
  },
  {
    name: 'compare_product_offers',
    description:
      'Compare verified multi-seller offers, real stock, delivery mode, warranty hours, and pricing for a normalized digital catalog item or product ID.',
    annotations: {
      title: 'Compare Product Offers',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['product_id'],
      properties: {
        product_id: {
          type: 'string',
          description: 'Product ID, digital catalog item ID, or catalog slug.',
        },
        variant_key: { type: 'string' },
        region: { type: 'string' },
        platform: { type: 'string' },
      },
    },
    execute: async (args) => {
      const lookupId = String(args?.product_id || args?.catalog_id || '').trim();
      if (!lookupId) return { success: false, error: 'product_id is required' };
      const qs = new URLSearchParams();
      const variantKey = String(args?.variant_key || '').trim();
      const region = String(args?.region || '').trim();
      const platform = String(args?.platform || '').trim();
      if (variantKey) qs.set('variant_key', variantKey);
      if (region) qs.set('region', region);
      if (platform) qs.set('platform', platform);
      const queryStr = qs.toString();
      const res = await fetch(
        `/api/digital/catalog/${encodeURIComponent(lookupId)}/offers${queryStr ? `?${queryStr}` : ''}`,
        { headers: { Accept: 'application/json' } }
      );
      return res.json();
    },
  },
  {
    name: 'search_platform_policies',
    description:
      'Retrieve public Universal Mall legal and operational policy metadata (Terms v3.0, Privacy, Seller Rules, Pricing, Payment, Delivery/Refund, Complaint, Restrictions, Support).',
    annotations: {
      title: 'Search Platform Policies',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        topic: {
          type: 'string',
          enum: [...VALID_POLICY_TOPICS],
          description: 'Specific policy document identifier.',
        },
        query: {
          type: 'string',
          description: 'Optional keyword query mapped to the closest platform policy document.',
        },
      },
    },
    execute: async (args) => {
      const topic = resolvePolicyTopic(args?.topic, args?.query);
      const res = await fetch(`/api/legal/terms-config?doc=${encodeURIComponent(topic)}`, {
        headers: { Accept: 'application/json' },
      });
      const payload = (await res.json()) as Record<string, any>;
      return {
        ...payload,
        resolved_topic: topic,
        canonical_path: POLICY_CANONICAL_PATHS[topic],
      };
    },
  },
];

let _webMcpRegistered = false;

export function registerStorefrontWebMcp(): { registered: boolean; toolNames: string[] } {
  const toolNames = WEBMCP_TOOLS.map((t) => t.name);
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { registered: false, toolNames };
  }
  if (_webMcpRegistered) return { registered: true, toolNames };

  const winAny = window as Window & {
    __PINE_WEBMCP__?: {
      version: string;
      tools: WebMcpToolSpec[];
      invoke: (name: string, args?: Record<string, unknown>) => Promise<unknown>;
    };
  };
  winAny.__PINE_WEBMCP__ = {
    version: '1.1',
    tools: WEBMCP_TOOLS,
    invoke: async (name: string, args: Record<string, unknown> = {}) => {
      const found = WEBMCP_TOOLS.find((t) => t.name === name);
      if (!found) throw new Error(`WEBMCP_TOOL_NOT_FOUND:${name}`);
      return found.execute(args);
    },
  };

  try {
    const mc = (navigator as Navigator & { modelContext?: { registerTool?: (tool: WebMcpToolSpec) => void } }).modelContext;
    if (mc && typeof mc.registerTool === 'function') {
      for (const tool of WEBMCP_TOOLS) {
        mc.registerTool(tool);
      }
    }
  } catch {}

  _webMcpRegistered = true;
  return { registered: true, toolNames };
}
