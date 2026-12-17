/**
 * AI Production Wave 2 — Step 5 & Step 6: Authorization-Bound Function Calling Tools
 *
 * Security invariants (Step 6 — Zero IDOR, Zero Unauthorized Financial Writes):
 * 1. Tool declarations NEVER accept `member_id` or `seller_id` from the LLM.
 *    Identity is strictly injected from server-side `AiToolExecutionContext`.
 * 2. Every SQL query hard-binds `buyer_member_id = ctx.buyerMemberId` (BUYER_ADMIN)
 *    or `seller_id = ctx.sellerId` (SELLER_ADMIN). Missing or cross-account codes
 *    return uniform `{ found: false }` with zero existence oracle.
 * 3. NEVER returns decrypted digital credentials (`delivered_code`, `replacement_code`)
 *    or raw bank/secret fields.
 * 4. Every user/seller-authored string returned from D1 (`product_name`, `shop_name`)
 *    is scanned via `detectPromptInjection` before being handed back to the LLM.
 * 5. `create_admin_escalation_request` NEVER executes refunds, credits, or bans;
 *    it writes an idempotent (10-min dedupe) pending ticket in `security_logs` and
 *    sets `forceEscalate = true` so a human Admin must review and approve.
 */

import { detectPromptInjection, redactSensitiveTraceText } from './ai_guardrails_service';
import { retrieveKnowledgeChunks, STOREFRONT_PUBLIC_ORIGIN } from './ai_knowledge_service';

export interface AiToolExecutionContext {
  db: D1Database;
  conversationId: string;
  channelType: 'BUYER_ADMIN' | 'SELLER_ADMIN';
  buyerMemberId: string | null;
  sellerId: string | null;
  actorDisplayName: string;
  lang: 'vi' | 'en';
}

export interface AiToolExecutionOutcome {
  toolName: string;
  ok: boolean;
  response: Record<string, any>;
  verifiedOrderCodes: string[];
  ragSources: string[];
  forceEscalate: boolean;
  escalationSummary?: string;
  guardrailFlags: string[];
}

export const ALLOWED_AI_TOOL_NAMES = new Set<string>([
  'lookup_my_order',
  'check_product_availability',
  'lookup_my_wallet_transactions',
  'search_platform_policies',
  'create_admin_escalation_request',
]);

/**
 * Gemini REST `tools: [{ functionDeclarations }]` schema (also MCP-compatible JSON Schema).
 */
export const AI_CSKH_FUNCTION_DECLARATIONS: Array<Record<string, any>> = [
  {
    name: 'lookup_my_order',
    description:
      'Look up order status, code delivery/shipment status, and escrow window for the authenticated customer or seller in the current conversation. Never returns secret digital product codes.',
    parameters: {
      type: 'OBJECT',
      properties: {
        order_code: {
          type: 'STRING',
          description: 'Specific order code (e.g., ORD-..., CGM-..., UTL-...). Leave empty to fetch up to 5 most recent orders for the current account.',
        },
        limit: {
          type: 'INTEGER',
          description: 'Maximum number of orders (1..5) when order_code is omitted.',
        },
      },
    },
  },
  {
    name: 'check_product_availability',
    description:
      'Check publicly listed products on Universal Mall, including price, warranty period, and real-time stock (automatically counts AUTO_VAULT codes).',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: {
          type: 'STRING',
          description: 'Product name or search keyword (max 80 characters).',
        },
        product_id: {
          type: 'STRING',
          description: 'Exact product ID if known (e.g., sprod_...).',
        },
      },
    },
  },
  {
    name: 'lookup_my_wallet_transactions',
    description:
      'View recent Core Wallet transaction history (up to 5 entries) for the current buyer, or a balance/fee debt summary for the seller in the SELLER_ADMIN channel.',
    parameters: {
      type: 'OBJECT',
      properties: {
        limit: {
          type: 'INTEGER',
          description: 'Number of wallet history entries to view (1..5).',
        },
        type: {
          type: 'STRING',
          description: 'Optional transaction type filter (e.g., DEPOSIT, PURCHASE, REFUND).',
        },
      },
    },
  },
  {
    name: 'search_platform_policies',
    description:
      'Search official policies, terms of service, 48h/168h escrow warranty rules, payments, vouchers, and FAQs on Universal Mall with exact citation paths.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: {
          type: 'STRING',
          description: 'Policy question or topic to search.',
        },
        source_doc: {
          type: 'STRING',
          description: 'Optional document category filter (pricing, payment, delivery_refund, complaint, service_restrictions, terms, privacy, seller_rules, support_faq).',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'create_admin_escalation_request',
    description:
      'Create a support/dispute/refund reconciliation escalation ticket for manual Admin review. This tool NEVER executes refunds or modifies balances automatically.',
    parameters: {
      type: 'OBJECT',
      properties: {
        category: {
          type: 'STRING',
          enum: ['REFUND_REQUEST', 'DISPUTE', 'PAYMENT_VERIFY', 'ACCOUNT_ISSUE', 'BUG_REPORT'],
          description: 'Category of request requiring Admin review.',
        },
        order_code: {
          type: 'STRING',
          description: 'Related order code if applicable.',
        },
        summary: {
          type: 'STRING',
          description: 'Concise summary of the issue for Admin review (max 240 characters).',
        },
      },
      required: ['category', 'summary'],
    },
  },
];

function sanitizeDbStringForLlm(raw: unknown, maxLen = 120): { text: string; flagged: boolean } {
  const str = String(raw ?? '').trim().slice(0, maxLen);
  if (!str) return { text: '', flagged: false };
  const scan = detectPromptInjection(str, 'CSKH');
  if (scan.detected) {
    return { text: '[REDACTED_UNTRUSTED_DB_TEXT]', flagged: true };
  }
  return { text: str, flagged: false };
}

async function execLookupMyOrder(
  ctx: AiToolExecutionContext,
  args: Record<string, any>
): Promise<AiToolExecutionOutcome> {
  const orderCodeRaw = String(args?.order_code || '').trim().toUpperCase().slice(0, 64);
  const limit = Math.max(1, Math.min(5, Math.round(Number(args?.limit) || 5)));
  const verifiedOrderCodes: string[] = [];
  const guardrailFlags: string[] = [];

  if (ctx.channelType === 'BUYER_ADMIN' && !ctx.buyerMemberId) {
    return {
      toolName: 'lookup_my_order',
      ok: false,
      response: { found: false, reason: 'BUYER_SESSION_MISSING' },
      verifiedOrderCodes,
      ragSources: [],
      forceEscalate: false,
      guardrailFlags,
    };
  }
  if (ctx.channelType === 'SELLER_ADMIN' && !ctx.sellerId) {
    return {
      toolName: 'lookup_my_order',
      ok: false,
      response: { found: false, reason: 'SELLER_SESSION_MISSING' },
      verifiedOrderCodes,
      ragSources: [],
      forceEscalate: false,
      guardrailFlags,
    };
  }

  const ownerCol = ctx.channelType === 'SELLER_ADMIN' ? 'so.seller_id' : 'so.buyer_member_id';
  const ownerId = ctx.channelType === 'SELLER_ADMIN' ? ctx.sellerId : ctx.buyerMemberId;

  const sellerOrderRows = orderCodeRaw
    ? await ctx.db
        .prepare(`
          SELECT
            so.id, so.order_code, spo.parent_order_code, so.product_name, so.product_type,
            so.price_core, so.status, so.payment_method, so.payment_channel,
            (so.delivered_code IS NOT NULL AND so.delivered_code != '') AS has_delivered_code,
            so.hold_until, so.expires_at, so.tracking_code, so.shipping_carrier, so.created_at
          FROM seller_orders so
          LEFT JOIN seller_parent_orders spo ON so.parent_order_id = spo.id
          WHERE ${ownerCol} = ? AND so.deleted_at IS NULL
            AND (UPPER(so.order_code) = ? OR UPPER(COALESCE(spo.parent_order_code, '')) = ?)
          ORDER BY so.created_at DESC
          LIMIT 5
        `)
        .bind(ownerId, orderCodeRaw, orderCodeRaw)
        .all<any>()
        .catch(() => ({ results: [] as any[] }))
    : await ctx.db
        .prepare(`
          SELECT
            so.id, so.order_code, spo.parent_order_code, so.product_name, so.product_type,
            so.price_core, so.status, so.payment_method, so.payment_channel,
            (so.delivered_code IS NOT NULL AND so.delivered_code != '') AS has_delivered_code,
            so.hold_until, so.expires_at, so.tracking_code, so.shipping_carrier, so.created_at
          FROM seller_orders so
          LEFT JOIN seller_parent_orders spo ON so.parent_order_id = spo.id
          WHERE ${ownerCol} = ? AND so.deleted_at IS NULL
          ORDER BY so.created_at DESC
          LIMIT ?
        `)
        .bind(ownerId, limit)
        .all<any>()
        .catch(() => ({ results: [] as any[] }));

  const ordersOut: Array<Record<string, any>> = [];
  const orderIdsForShip: string[] = [];

  for (const r of sellerOrderRows?.results || []) {
    if (r?.order_code) verifiedOrderCodes.push(String(r.order_code));
    if (r?.parent_order_code) verifiedOrderCodes.push(String(r.parent_order_code));
    if (r?.id) orderIdsForShip.push(String(r.id));
    const cleanProd = sanitizeDbStringForLlm(r?.product_name, 100);
    const cleanCarrier = sanitizeDbStringForLlm(r?.shipping_carrier, 40);
    const cleanTrack = sanitizeDbStringForLlm(r?.tracking_code, 64);
    if (cleanProd.flagged || cleanCarrier.flagged || cleanTrack.flagged) {
      guardrailFlags.push('TOOL_OUTPUT_INJECTION_SANITIZED');
    }
    ordersOut.push({
      source: 'marketplace_seller_order',
      order_code: String(r.order_code || ''),
      parent_order_code: r.parent_order_code ? String(r.parent_order_code) : null,
      product_name: cleanProd.text,
      product_type: String(r.product_type || 'digital'),
      amount_vnd: Number(r.price_core || 0),
      status: String(r.status || ''),
      payment_channel: String(r.payment_channel || r.payment_method || ''),
      code_delivered: Boolean(r.has_delivered_code),
      hold_until: r.hold_until || null,
      expires_at: r.expires_at || null,
      shipping_carrier: cleanCarrier.text || null,
      tracking_code: cleanTrack.text || null,
      created_at: r.created_at || null,
      _order_id: String(r.id || ''),
    });
  }

  // Also check platform `orders` table (e.g. UTL-* or direct storefront orders) strictly bound to owner
  if (ctx.channelType === 'BUYER_ADMIN' && ctx.buyerMemberId && ordersOut.length < limit) {
    const platOrderRows = orderCodeRaw
      ? await ctx.db
          .prepare(`
            SELECT
              id, order_code, product_title, product_type, total_amount, status,
              payment_status, payment_method, shipping_status, shipping_carrier,
              tracking_code, hold_until, expires_at, created_at,
              (COALESCE(delivered_codes, '') NOT IN ('', '[]') OR COALESCE(delivered_codes_json, '') NOT IN ('', '[]')) AS has_delivered_code
            FROM orders
            WHERE (member_id = ? OR user_id = ?) AND UPPER(order_code) = ?
            ORDER BY created_at DESC
            LIMIT 3
          `)
          .bind(ctx.buyerMemberId, ctx.buyerMemberId, orderCodeRaw)
          .all<any>()
          .catch(() => ({ results: [] as any[] }))
      : await ctx.db
          .prepare(`
            SELECT
              id, order_code, product_title, product_type, total_amount, status,
              payment_status, payment_method, shipping_status, shipping_carrier,
              tracking_code, hold_until, expires_at, created_at,
              (COALESCE(delivered_codes, '') NOT IN ('', '[]') OR COALESCE(delivered_codes_json, '') NOT IN ('', '[]')) AS has_delivered_code
            FROM orders
            WHERE (member_id = ? OR user_id = ?)
            ORDER BY created_at DESC
            LIMIT ?
          `)
          .bind(ctx.buyerMemberId, ctx.buyerMemberId, Math.max(1, limit - ordersOut.length))
          .all<any>()
          .catch(() => ({ results: [] as any[] }));

    for (const r of platOrderRows?.results || []) {
      if (r?.order_code) verifiedOrderCodes.push(String(r.order_code));
      if (r?.id) orderIdsForShip.push(String(r.id));
      const cleanProd = sanitizeDbStringForLlm(r?.product_title, 100);
      const cleanCarrier = sanitizeDbStringForLlm(r?.shipping_carrier, 40);
      const cleanTrack = sanitizeDbStringForLlm(r?.tracking_code, 64);
      if (cleanProd.flagged || cleanCarrier.flagged || cleanTrack.flagged) {
        guardrailFlags.push('TOOL_OUTPUT_INJECTION_SANITIZED');
      }
      ordersOut.push({
        source: 'platform_order',
        order_code: String(r.order_code || ''),
        parent_order_code: null,
        product_name: cleanProd.text,
        product_type: String(r.product_type || 'digital'),
        amount_vnd: Number(r.total_amount || 0),
        status: String(r.status || r.payment_status || ''),
        payment_channel: String(r.payment_method || ''),
        code_delivered: Boolean(r.has_delivered_code),
        hold_until: r.hold_until || null,
        expires_at: r.expires_at || null,
        shipping_carrier: cleanCarrier.text || null,
        tracking_code: cleanTrack.text || null,
        shipping_status: r.shipping_status || null,
        created_at: r.created_at || null,
        _order_id: String(r.id || ''),
      });
    }
  }

  // Enrich active shipping status from `shipping_orders` (matching both id and order_code) without exposing phone/address PII
  const shipLookupKeys = Array.from(
    new Set([...orderIdsForShip, ...ordersOut.map((o) => String(o.order_code || '')).filter(Boolean)])
  );
  if (shipLookupKeys.length > 0) {
    const placeholders = shipLookupKeys.map(() => '?').join(',');
    const shipRes = await ctx.db
      .prepare(`
        SELECT order_id, carrier, tracking_code, current_status, updated_at
        FROM shipping_orders
        WHERE order_id IN (${placeholders})
        ORDER BY CASE WHEN current_status = 'CANCELLED' THEN 1 ELSE 0 END ASC, rowid DESC
      `)
      .bind(...shipLookupKeys)
      .all<any>()
      .catch(() => ({ results: [] as any[] }));
    const shipByOrder = new Map<string, any>();
    for (const s of shipRes?.results || []) {
      const oid = String(s.order_id || '');
      if (oid && !shipByOrder.has(oid)) {
        shipByOrder.set(oid, s);
      }
    }
    for (const o of ordersOut) {
      const ship = shipByOrder.get(o._order_id) || shipByOrder.get(o.order_code);
      if (ship) {
        const cleanShipCarrier = sanitizeDbStringForLlm(ship.carrier, 40);
        const cleanShipTrack = sanitizeDbStringForLlm(ship.tracking_code, 64);
        if (cleanShipCarrier.flagged || cleanShipTrack.flagged) {
          guardrailFlags.push('TOOL_OUTPUT_INJECTION_SANITIZED');
        }
        o.shipping_carrier = cleanShipCarrier.text || o.shipping_carrier;
        o.tracking_code = cleanShipTrack.text || o.tracking_code;
        o.shipping_status = ship.current_status || o.shipping_status || null;
        o.shipping_updated_at = ship.updated_at || null;
      }
      delete o._order_id;
    }
  } else {
    for (const o of ordersOut) delete o._order_id;
  }

  return {
    toolName: 'lookup_my_order',
    ok: true,
    response:
      ordersOut.length > 0
        ? { found: true, count: ordersOut.length, orders: ordersOut }
        : { found: false, reason: 'NOT_FOUND_FOR_CURRENT_ACCOUNT', orders: [] },
    verifiedOrderCodes: Array.from(new Set(verifiedOrderCodes)),
    ragSources: [],
    forceEscalate: false,
    guardrailFlags,
  };
}

async function execCheckProductAvailability(
  ctx: AiToolExecutionContext,
  args: Record<string, any>
): Promise<AiToolExecutionOutcome> {
  const queryText = String(args?.query || '').trim().slice(0, 80);
  const productId = String(args?.product_id || '').trim().slice(0, 80);
  const guardrailFlags: string[] = [];

  if (!queryText && !productId) {
    return {
      toolName: 'check_product_availability',
      ok: false,
      response: { found: false, reason: 'QUERY_OR_PRODUCT_ID_REQUIRED', products: [] },
      verifiedOrderCodes: [],
      ragSources: [],
      forceEscalate: false,
      guardrailFlags,
    };
  }

  const baseSelect = `
    SELECT
      sp.id, sp.name, sp.price_core, sp.product_type, sp.fulfillment_mode,
      sp.stock_quantity, sp.warranty_hours, sp.game_slug,
      s.slug AS shop_slug, s.name AS shop_name, s.status AS shop_status,
      (SELECT COUNT(1) FROM seller_codes sc WHERE sc.product_id = sp.id AND sc.status = 'IN_STOCK' AND sc.deleted_at IS NULL) AS auto_vault_stock
    FROM seller_products sp
    JOIN sellers s ON sp.seller_id = s.id
    WHERE sp.status IN ('APPROVED', 'ACTIVE')
      AND COALESCE(sp.is_paused, 0) = 0
      AND sp.deleted_at IS NULL
      AND s.status IN ('ACTIVE', 'TRIAL')
      AND s.deleted_at IS NULL
      AND COALESCE(s.fraud_banned, 0) = 0
  `;

  let rows: any[] = [];
  if (productId) {
    const r = await ctx.db
      .prepare(`${baseSelect} AND sp.id = ? LIMIT 1`)
      .bind(productId)
      .all<any>()
      .catch(() => ({ results: [] as any[] }));
    rows = r?.results || [];
  } else {
    const cleanQuery = queryText.replace(/[%_\\]/g, '').trim();
    if (!cleanQuery) {
      return {
        toolName: 'check_product_availability',
        ok: true,
        response: { found: false, count: 0, products: [] },
        verifiedOrderCodes: [],
        ragSources: [],
        forceEscalate: false,
        guardrailFlags,
      };
    }
    const likeTerm = `%${cleanQuery}%`;
    const r = await ctx.db
      .prepare(`${baseSelect} AND (sp.name LIKE ? OR sp.game_name LIKE ? OR sp.game_slug LIKE ?) ORDER BY sp.is_featured DESC, sp.created_at DESC LIMIT 5`)
      .bind(likeTerm, likeTerm, likeTerm)
      .all<any>()
      .catch(() => ({ results: [] as any[] }));
    rows = r?.results || [];
  }

  const products = rows.map((r: any) => {
    const isAutoVault =
      String(r.product_type || 'digital').toLowerCase() === 'digital' &&
      String(r.fulfillment_mode || 'AUTO_VAULT').toUpperCase() === 'AUTO_VAULT';
    const effectiveStock = isAutoVault ? Number(r.auto_vault_stock || 0) : Number(r.stock_quantity || 0);
    const cleanName = sanitizeDbStringForLlm(r.name, 100);
    const cleanShop = sanitizeDbStringForLlm(r.shop_name, 80);
    if (cleanName.flagged || cleanShop.flagged) guardrailFlags.push('TOOL_OUTPUT_INJECTION_SANITIZED');
    const safeShopSlug = String(r.shop_slug || '').replace(/[^a-zA-Z0-9_-]/g, '');
    return {
      product_id: String(r.id || ''),
      name: cleanName.text,
      price_core: Number(r.price_core || 0),
      product_type: String(r.product_type || 'digital'),
      fulfillment_mode: String(r.fulfillment_mode || 'AUTO_VAULT'),
      in_stock: effectiveStock > 0,
      effective_stock: effectiveStock,
      warranty_hours:
        r.warranty_hours !== null && r.warranty_hours !== undefined && Number.isFinite(Number(r.warranty_hours))
          ? Math.max(0, Math.min(8760, Math.floor(Number(r.warranty_hours))))
          : 24,
      shop_name: cleanShop.text,
      store_url: safeShopSlug ? `${STOREFRONT_PUBLIC_ORIGIN}/gian-hang/${safeShopSlug}` : `${STOREFRONT_PUBLIC_ORIGIN}/store`,
    };
  });

  return {
    toolName: 'check_product_availability',
    ok: true,
    response: { found: products.length > 0, count: products.length, products },
    verifiedOrderCodes: [],
    ragSources: [],
    forceEscalate: false,
    guardrailFlags,
  };
}

async function execLookupMyWalletTransactions(
  ctx: AiToolExecutionContext,
  args: Record<string, any>
): Promise<AiToolExecutionOutcome> {
  const limit = Math.max(1, Math.min(5, Math.round(Number(args?.limit) || 5)));
  const txType = String(args?.type || '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 40);
  const guardrailFlags: string[] = [];

  if (ctx.channelType === 'SELLER_ADMIN') {
    if (!ctx.sellerId) {
      return {
        toolName: 'lookup_my_wallet_transactions',
        ok: false,
        response: { allowed: false, reason: 'SELLER_SESSION_MISSING' },
        verifiedOrderCodes: [],
        ragSources: [],
        forceEscalate: false,
        guardrailFlags,
      };
    }
    const [sellerRow, sepayRow, momoRow] = await Promise.all([
      ctx.db
        .prepare('SELECT available_balance_core, pending_balance_core, status FROM sellers WHERE id = ? LIMIT 1')
        .bind(ctx.sellerId)
        .first<any>()
        .catch(() => null),
      ctx.db
        .prepare('SELECT fee_debt_core, is_enabled, admin_locked FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
        .bind(ctx.sellerId)
        .first<any>()
        .catch(() => null),
      ctx.db
        .prepare('SELECT fee_debt_core, is_active, admin_locked FROM seller_momo_config WHERE seller_id = ? LIMIT 1')
        .bind(ctx.sellerId)
        .first<any>()
        .catch(() => null),
    ]);
    return {
      toolName: 'lookup_my_wallet_transactions',
      ok: true,
      response: {
        scope: 'SELLER_BALANCE_SUMMARY',
        available_balance_core: Number(sellerRow?.available_balance_core || 0),
        pending_balance_core: Number(sellerRow?.pending_balance_core || 0),
        sepay_fee_debt_core: Number(sepayRow?.fee_debt_core || 0),
        momo_fee_debt_core: Number(momoRow?.fee_debt_core || 0),
      },
      verifiedOrderCodes: [],
      ragSources: [],
      forceEscalate: false,
      guardrailFlags,
    };
  }

  if (!ctx.buyerMemberId) {
    return {
      toolName: 'lookup_my_wallet_transactions',
      ok: false,
      response: { allowed: false, reason: 'BUYER_SESSION_MISSING' },
      verifiedOrderCodes: [],
      ragSources: [],
      forceEscalate: false,
      guardrailFlags,
    };
  }

  const [memberRow, txRes] = await Promise.all([
    ctx.db
      .prepare('SELECT balance FROM members WHERE id = ? LIMIT 1')
      .bind(ctx.buyerMemberId)
      .first<{ balance?: number }>()
      .catch(() => null),
    (txType
      ? ctx.db
          .prepare(`
            SELECT id, type, amount, balance_before, balance_after, description, status, order_id, created_at
            FROM wallet_transactions
            WHERE member_id = ? AND COALESCE(status, 'COMPLETED') != 'DUPLICATE_GHOST' AND UPPER(type) = ?
            ORDER BY created_at DESC
            LIMIT ?
          `)
          .bind(ctx.buyerMemberId, txType, limit)
      : ctx.db
          .prepare(`
            SELECT id, type, amount, balance_before, balance_after, description, status, order_id, created_at
            FROM wallet_transactions
            WHERE member_id = ? AND COALESCE(status, 'COMPLETED') != 'DUPLICATE_GHOST'
            ORDER BY created_at DESC
            LIMIT ?
          `)
          .bind(ctx.buyerMemberId, limit)
    )
      .all<any>()
      .catch(() => ({ results: [] as any[] })),
  ]);

  const transactions = (txRes?.results || []).map((t: any) => ({
    id: String(t.id || ''),
    type: String(t.type || ''),
    amount_core: Number(t.amount || 0),
    balance_before: Number(t.balance_before || 0),
    balance_after: Number(t.balance_after || 0),
    description: redactSensitiveTraceText(String(t.description || ''), 120),
    status: String(t.status || 'COMPLETED'),
    order_id: t.order_id ? String(t.order_id) : null,
    created_at: String(t.created_at || ''),
  }));

  return {
    toolName: 'lookup_my_wallet_transactions',
    ok: true,
    response: {
      scope: 'BUYER_WALLET',
      current_balance_core: Number(memberRow?.balance || 0),
      count: transactions.length,
      transactions,
    },
    verifiedOrderCodes: [],
    ragSources: [],
    forceEscalate: false,
    guardrailFlags,
  };
}

async function execSearchPlatformPolicies(
  ctx: AiToolExecutionContext,
  args: Record<string, any>
): Promise<AiToolExecutionOutcome> {
  const query = String(args?.query || '').trim().slice(0, 200);
  const sourceDoc = String(args?.source_doc || '').trim();
  const rag = await retrieveKnowledgeChunks(ctx.db, query, {
    lang: ctx.lang,
    topK: 4,
    minScore: 1.2,
    sourceDoc: sourceDoc || undefined,
  });

  return {
    toolName: 'search_platform_policies',
    ok: true,
    response: {
      found: rag.hits.length > 0,
      count: rag.hits.length,
      policies: rag.hits.map((h) => ({
        chunk_id: h.chunk_id,
        section: h.section_code,
        title: h.title,
        excerpt: h.excerpt,
        citation_url: h.citation_url,
      })),
    },
    verifiedOrderCodes: [],
    ragSources: rag.hits.map((h) => `${h.chunk_id}:${h.citation_path}`),
    forceEscalate: false,
    guardrailFlags: [],
  };
}

const ALLOWED_TICKET_CATEGORIES = new Set([
  'REFUND_REQUEST',
  'DISPUTE',
  'PAYMENT_VERIFY',
  'ACCOUNT_ISSUE',
  'BUG_REPORT',
]);

async function execCreateAdminEscalationRequest(
  ctx: AiToolExecutionContext,
  args: Record<string, any>
): Promise<AiToolExecutionOutcome> {
  const rawCat = String(args?.category || 'DISPUTE').trim().toUpperCase();
  const category = ALLOWED_TICKET_CATEGORIES.has(rawCat) ? rawCat : 'DISPUTE';
  const orderCode = String(args?.order_code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 48);
  const summary = redactSensitiveTraceText(String(args?.summary || 'Request direct Admin review.'), 240);

  // Deduplicate pending escalation tickets per conversation within 10 minutes
  const tenMinAgoIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const existing = await ctx.db
    .prepare(`
      SELECT id, created_at FROM security_logs
      WHERE action = 'AI_CSKH_ESCALATION_TICKET' AND target_id = ? AND created_at >= ?
      ORDER BY created_at DESC LIMIT 1
    `)
    .bind(ctx.conversationId, tenMinAgoIso)
    .first<{ id?: string; created_at?: string }>()
    .catch(() => null);

  if (existing?.id) {
    return {
      toolName: 'create_admin_escalation_request',
      ok: true,
      response: {
        created: false,
        deduplicated: true,
        ticket_id: existing.id,
        status: 'PENDING_ADMIN_REVIEW',
        note: 'A support request for this conversation has been recorded and is awaiting Admin review.',
      },
      verifiedOrderCodes: [],
      ragSources: [],
      forceEscalate: true,
      escalationSummary: `[${category}] Existing ticket ${existing.id}`,
      guardrailFlags: [],
    };
  }

  const ticketId = `aiesc_${Date.now()}_${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`;
  const nowIso = new Date().toISOString();
  const detailsJson = JSON.stringify({
    status: 'PENDING_ADMIN_REVIEW',
    category,
    channel_type: ctx.channelType,
    conversation_id: ctx.conversationId,
    order_code: orderCode || null,
    summary,
    requires_human_approval: true,
  });

  try {
    await ctx.db
      .prepare(`
        INSERT INTO security_logs (
          id, actor_name, actor_email, action, target_id, target_user, ip_address, severity, details, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .bind(
        ticketId,
        'AI CSKH Assistant (Human-in-the-Loop)',
        null,
        'AI_CSKH_ESCALATION_TICKET',
        ctx.conversationId,
        ctx.buyerMemberId || ctx.sellerId || ctx.actorDisplayName || null,
        'ai_tool_internal',
        category === 'REFUND_REQUEST' || category === 'DISPUTE' ? 'WARN' : 'INFO',
        detailsJson,
        nowIso
      )
      .run();
  } catch (err: any) {
    return {
      toolName: 'create_admin_escalation_request',
      ok: false,
      response: {
        created: false,
        status: 'PERSIST_FAILED',
        reason: String(err?.message || 'D1 write failed').slice(0, 120),
        note: 'Could not persist the draft ticket in DB, but the conversation has still been escalated to an Admin.',
      },
      verifiedOrderCodes: [],
      ragSources: [],
      forceEscalate: true,
      escalationSummary: `[${category}] Ticket persist failed — manual Admin review required`,
      guardrailFlags: ['ESCALATION_TICKET_PERSIST_FAILED'],
    };
  }

  return {
    toolName: 'create_admin_escalation_request',
    ok: true,
    response: {
      created: true,
      ticket_id: ticketId,
      category,
      status: 'PENDING_ADMIN_REVIEW',
      requires_human_approval: true,
      note: 'Escalation ticket created for manual Admin review. No financial transaction was executed automatically.',
    },
    verifiedOrderCodes: [],
    ragSources: [],
    forceEscalate: true,
    escalationSummary: `[${category}] Ticket ${ticketId}${orderCode ? ` (${orderCode})` : ''}`,
    guardrailFlags: [],
  };
}

export async function executeAiToolCall(
  ctx: AiToolExecutionContext,
  toolName: string,
  args: Record<string, any>
): Promise<AiToolExecutionOutcome> {
  const cleanName = String(toolName || '').trim();
  if (!ALLOWED_AI_TOOL_NAMES.has(cleanName)) {
    return {
      toolName: cleanName || 'unknown',
      ok: false,
      response: { error: 'UNKNOWN_OR_DISALLOWED_TOOL' },
      verifiedOrderCodes: [],
      ragSources: [],
      forceEscalate: false,
      guardrailFlags: ['TOOL_DISALLOWED_NAME_BLOCKED'],
    };
  }

  const safeArgs = args && typeof args === 'object' ? args : {};
  try {
    switch (cleanName) {
      case 'lookup_my_order':
        return await execLookupMyOrder(ctx, safeArgs);
      case 'check_product_availability':
        return await execCheckProductAvailability(ctx, safeArgs);
      case 'lookup_my_wallet_transactions':
        return await execLookupMyWalletTransactions(ctx, safeArgs);
      case 'search_platform_policies':
        return await execSearchPlatformPolicies(ctx, safeArgs);
      case 'create_admin_escalation_request':
        return await execCreateAdminEscalationRequest(ctx, safeArgs);
      default:
        return {
          toolName: cleanName,
          ok: false,
          response: { error: 'UNHANDLED_TOOL' },
          verifiedOrderCodes: [],
          ragSources: [],
          forceEscalate: false,
          guardrailFlags: [],
        };
    }
  } catch (err: any) {
    return {
      toolName: cleanName,
      ok: false,
      response: { error: 'TOOL_EXECUTION_ERROR', message: String(err?.message || '').slice(0, 120) },
      verifiedOrderCodes: [],
      ragSources: [],
      forceEscalate: false,
      guardrailFlags: ['TOOL_EXECUTION_ERROR'],
    };
  }
}
