/**
 * Seller MCP JSON-RPC 2.0 Server (Phase 2 Wave 2.2)
 * Route: POST / OPTIONS /api/mcp/seller
 * Auth: Store API Key (`wcg_sk_*` via X-Store-Key / Bearer) or Seller Owner/Staff Session.
 * Strictly FORBIDDEN for Personal User AI Keys (`wcg_uak_*`).
 * Supports Sandbox Mode (`X-Mall-Mode: sandbox`, `sbx_*`, zero production writes).
 */
import type { WorkerRouteContext } from './route_types';
import {
  MCP_CORS_HEADERS,
  type McpToolDefinition,
  dispatchMcpJsonRpc,
  evaluateAndSyncSellerMcpTrust,
  isSandboxRequest,
  jsonRpcError,
} from '../services/mcp_rpc_service';
import { insertSecurityAuditLog, verifyStoreApiAccess } from '../services/store_api_service';
import { encryptCode, hashCode } from '../services/marketplace_service';
import { bumpCatalogEpoch } from '../services/cache_service';
import { runDeterministicProductRules } from '../services/gemini_ai_service';
import { extractUserAiKeyFromRequest } from '../services/user_ai_api_service';
import { validateAndClassifyExternalUrl } from '../services/external_link_service';
import { configureSellerProductRfq } from '../services/auto_rfq_service';
import { evaluateSellerMcpMutationGuard } from '../services/agent_hitl_service';

export const SELLER_MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'list_my_products',
    description: 'List products owned by the authenticated seller store.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
    },
  },
  {
    name: 'create_product',
    description: 'Create a new digital or physical product listing for the authenticated store.',
    inputSchema: {
      type: 'object',
      required: ['name', 'price_core'],
      properties: {
        name: { type: 'string' },
        price_core: { type: 'number', minimum: 1000 },
        product_type: { type: 'string', enum: ['digital', 'physical'] },
        industry_id: { type: 'string' },
        description: { type: 'string' },
        warranty_hours: { type: 'integer', minimum: 1, maximum: 720 },
        fulfillment_mode: { type: 'string', enum: ['AUTO_VAULT', 'MANUAL_SERVICE', 'EXTERNAL_LINK', 'R2_FILE', 'REMOTE_MCP'] },
        external_url: { type: 'string' },
      },
    },
  },
  {
    name: 'update_product',
    description: 'Update price, pause flag, fulfillment mode, external URL, or description of an existing store product.',
    inputSchema: {
      type: 'object',
      required: ['product_id'],
      properties: {
        product_id: { type: 'string' },
        name: { type: 'string' },
        price_core: { type: 'number', minimum: 1000 },
        is_paused: { type: 'boolean' },
        description: { type: 'string' },
        fulfillment_mode: { type: 'string', enum: ['AUTO_VAULT', 'MANUAL_SERVICE', 'EXTERNAL_LINK', 'R2_FILE', 'REMOTE_MCP'] },
        external_url: { type: 'string' },
      },
    },
  },
  {
    name: 'seller_upsert_product',
    description: 'Create or update a store product (supports AUTO_VAULT, MANUAL_SERVICE, and EXTERNAL_LINK with SSRF/scam validation).',
    inputSchema: {
      type: 'object',
      properties: {
        product_id: { type: 'string' },
        name: { type: 'string' },
        price_core: { type: 'number', minimum: 1000 },
        product_type: { type: 'string', enum: ['digital', 'physical'] },
        industry_id: { type: 'string' },
        description: { type: 'string' },
        warranty_hours: { type: 'integer', minimum: 1, maximum: 720 },
        fulfillment_mode: { type: 'string', enum: ['AUTO_VAULT', 'MANUAL_SERVICE', 'EXTERNAL_LINK', 'R2_FILE', 'REMOTE_MCP'] },
        external_url: { type: 'string' },
        is_paused: { type: 'boolean' },
      },
    },
  },
  {
    name: 'push_vault_codes',
    description: 'Encrypt and push digital license codes into AUTO_VAULT stock for a store product.',
    inputSchema: {
      type: 'object',
      required: ['product_id', 'codes'],
      properties: {
        product_id: { type: 'string' },
        codes: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 200 },
      },
    },
  },
  {
    name: 'seller_sync_vault_codes',
    description: 'Encrypt and sync digital license codes into AUTO_VAULT stock for a store product (alias of push_vault_codes).',
    inputSchema: {
      type: 'object',
      required: ['product_id', 'codes'],
      properties: {
        product_id: { type: 'string' },
        codes: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 200 },
      },
    },
  },
  {
    name: 'seller_dynamic_pricing',
    description: 'Update product price_core (and optional original_price_core) respecting >= 1000 VND and MAP floor.',
    inputSchema: {
      type: 'object',
      required: ['product_id', 'price_core'],
      properties: {
        product_id: { type: 'string' },
        price_core: { type: 'number', minimum: 1000 },
        original_price_core: { type: 'number', minimum: 1000 },
      },
    },
  },
  {
    name: 'seller_affiliate_auto_resell',
    description: 'Configure resell_enabled, discount, commission, and MAP price floor for an eligible product.',
    inputSchema: {
      type: 'object',
      required: ['product_id', 'resell_enabled'],
      properties: {
        product_id: { type: 'string' },
        resell_enabled: { type: 'boolean' },
        resell_discount_pct: { type: 'number', minimum: 0, maximum: 100 },
        resell_commission_pct: { type: 'number', minimum: 0, maximum: 100 },
        resell_map_price: { type: 'number', minimum: 0 },
        resell_min_price_vnd: { type: 'number', minimum: 0 },
      },
    },
  },
  {
    name: 'list_orders',
    description: 'List recent orders for the authenticated seller store.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
    },
  },
  {
    name: 'fulfill_manual_order',
    description: 'Mark a PAID manual/physical order as fulfilled with tracking or delivery note.',
    inputSchema: {
      type: 'object',
      required: ['order_id'],
      properties: {
        order_id: { type: 'string' },
        fulfillment_note: { type: 'string' },
        tracking_code: { type: 'string' },
        shipping_carrier: { type: 'string' },
      },
    },
  },
  {
    name: 'seller_configure_rfq',
    description: 'Configure Standing Sealed-Floor Auto-RFQ settings (rfq_enabled, rfq_floor_price_core, rfq_min_qty) for a store product.',
    inputSchema: {
      type: 'object',
      required: ['product_id', 'rfq_enabled'],
      properties: {
        product_id: { type: 'string' },
        rfq_enabled: { type: 'boolean' },
        rfq_floor_price_core: { type: 'integer', minimum: 1000 },
        rfq_min_qty: { type: 'integer', minimum: 1, maximum: 1000 },
      },
    },
  },
  {
    name: 'get_shop_trust_status',
    description: 'Inspect current seller reputation score, MCP eligibility, and quarantine status.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
];

function toolErr(code: string, message: string, extra?: Record<string, any>) {
  return { __mcpToolError: true, code, message, ...(extra || {}) };
}

function generateId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now()}_${rand}`;
}

export async function handleSellerMcpRequest(routeCtx: WorkerRouteContext): Promise<Response> {
  const { request, env, method } = routeCtx;
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: MCP_CORS_HEADERS });
  }
  if (method !== 'POST') {
    return jsonRpcError(null, -32600, 'Method Not Allowed: Use POST JSON-RPC 2.0', undefined, 405);
  }
  if (!env.DB) {
    return jsonRpcError(null, -32603, 'Database unavailable', undefined, 503);
  }

  // Hard-block Personal User AI Keys (`wcg_uak_*`) on Seller MCP regardless of scopes
  if (extractUserAiKeyFromRequest(request)) {
    return jsonRpcError(
      null,
      -32003,
      'Forbidden: Personal User AI Keys cannot access /api/mcp/seller. Use a Store API Key (wcg_sk_*) or seller session.',
      { code: 'USER_API_KEY_FORBIDDEN_ON_SELLER_MCP' },
      403
    );
  }

  const db = env.DB;
  const auth = await verifyStoreApiAccess(request, env as any);
  if (!auth.authorized || !auth.seller) {
    return jsonRpcError(
      null,
      -32001,
      auth.error || 'Unauthorized: Requires Store API Key (wcg_sk_*) or authenticated seller session',
      { code: auth.errorCode || 'UNAUTHORIZED' },
      auth.status || 401
    );
  }
  if (auth.authType === 'USER_API_KEY') {
    return jsonRpcError(
      null,
      -32003,
      'Forbidden: Personal User AI Keys cannot access /api/mcp/seller.',
      { code: 'USER_API_KEY_FORBIDDEN_ON_SELLER_MCP' },
      403
    );
  }

  const seller = auth.seller;
  const sellerStatusUpper = String(seller.status || '').toUpperCase();
  if (
    Number((seller as any).fraud_banned || 0) === 1 ||
    sellerStatusUpper === 'SUSPENDED' ||
    sellerStatusUpper === 'BANNED' ||
    sellerStatusUpper === 'REJECTED'
  ) {
    return jsonRpcError(
      null,
      -32003,
      'Forbidden: Seller store is suspended or banned from Seller MCP access.',
      { code: 'SELLER_SUSPENDED_OR_BANNED' },
      403
    );
  }
  const rawScope = auth.scope ? String(auth.scope).toUpperCase() : auth.role === 'VIEW_ORDERS' ? 'READ_ONLY' : 'FULL';
  const scope = auth.role === 'VIEW_ORDERS' ? 'READ_ONLY' : rawScope;
  const sandbox = isSandboxRequest(request);
  const clientIp = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || null;

  return dispatchMcpJsonRpc(
    request,
    { name: 'universal-mall-seller-mcp', version: '1.0.0' },
    SELLER_MCP_TOOLS,
    async (toolName, args) =>
      executeSellerMcpToolDirect({
        db,
        env,
        seller,
        toolName,
        args,
        scope,
        sandbox,
        clientIp,
      })
  );
}

/**
 * Phase 10B: Direct SSOT executor for Seller MCP tools (shared by `/api/mcp/seller`
 * JSON-RPC handler and `seller_sourcing_bot_service.ts` publishing bridge).
 */
export async function executeSellerMcpToolDirect(params: {
  db: D1Database;
  env: any;
  seller: any;
  toolName: string;
  args: Record<string, any>;
  scope?: string;
  sandbox?: boolean;
  clientIp?: string | null;
}): Promise<any> {
  const { db, env, seller, toolName, args } = params;
  const scope = String(params.scope || 'FULL').toUpperCase();
  const sandbox = Boolean(params.sandbox);
  const clientIp = params.clientIp ?? null;

      const readOnlyTools = new Set(['list_my_products', 'list_orders', 'get_shop_trust_status']);
      if (scope === 'READ_ONLY' && !readOnlyTools.has(toolName)) {
        return toolErr('SCOPE_READ_ONLY', 'Store API key with READ_ONLY scope cannot execute mutating tools');
      }
      if (
        scope === 'ORDERS' &&
        [
          'create_product',
          'update_product',
          'seller_upsert_product',
          'push_vault_codes',
          'seller_sync_vault_codes',
          'seller_dynamic_pricing',
          'seller_affiliate_auto_resell',
          'seller_configure_rfq',
        ].includes(toolName)
      ) {
        return toolErr('SCOPE_ORDERS_ONLY', 'ORDERS scoped key cannot mutate products or vault codes');
      }
      if ((scope === 'PRODUCTS' || scope === 'CODES') && toolName === 'fulfill_manual_order') {
        return toolErr('SCOPE_PRODUCTS_ONLY', `${scope} scoped key cannot fulfill orders`);
      }

      if (toolName === 'get_shop_trust_status') {
        const trustEval = await evaluateAndSyncSellerMcpTrust(db, seller.id, { actorIp: clientIp });
        return {
          sandbox,
          seller_id: seller.id,
          seller_slug: seller.slug,
          status: seller.status,
          ...trustEval,
        };
      }

      if (toolName === 'list_my_products') {
        const limit = Math.min(100, Math.max(1, Number(args.limit) || 30));
        const statusFilter = String(args.status || '').trim().toUpperCase();
        const sql = statusFilter
          ? `SELECT id, name, game_slug, product_type, industry_id, price_core, stock_quantity, status, is_paused, fulfillment_mode, updated_at
             FROM seller_products WHERE seller_id = ? AND deleted_at IS NULL AND UPPER(status) = ?
             ORDER BY updated_at DESC LIMIT ?`
          : `SELECT id, name, game_slug, product_type, industry_id, price_core, stock_quantity, status, is_paused, fulfillment_mode, updated_at
             FROM seller_products WHERE seller_id = ? AND deleted_at IS NULL
             ORDER BY updated_at DESC LIMIT ?`;
        const rows = statusFilter
          ? await db.prepare(sql).bind(seller.id, statusFilter, limit).all<any>()
          : await db.prepare(sql).bind(seller.id, limit).all<any>();
        return { sandbox, products: rows.results || [] };
      }

      if (toolName === 'list_orders') {
        const limit = Math.min(100, Math.max(1, Number(args.limit) || 30));
        const statusFilter = String(args.status || '').trim().toUpperCase();
        const sql = statusFilter
          ? `SELECT id, order_code, product_id, product_name, price_core, status, payment_channel, product_type, tracking_code, created_at
             FROM seller_orders WHERE seller_id = ? AND deleted_at IS NULL AND UPPER(status) = ?
             ORDER BY created_at DESC LIMIT ?`
          : `SELECT id, order_code, product_id, product_name, price_core, status, payment_channel, product_type, tracking_code, created_at
             FROM seller_orders WHERE seller_id = ? AND deleted_at IS NULL
             ORDER BY created_at DESC LIMIT ?`;
        const rows = statusFilter
          ? await db.prepare(sql).bind(seller.id, statusFilter, limit).all<any>()
          : await db.prepare(sql).bind(seller.id, limit).all<any>();
        return { sandbox, orders: rows.results || [] };
      }

      // Check soft-quarantine before production mutations
      if (!sandbox) {
        const liveQuarantine = await db
          .prepare('SELECT mcp_quarantined_until FROM sellers WHERE id = ? LIMIT 1')
          .bind(seller.id)
          .first<{ mcp_quarantined_until?: string | null }>()
          .catch(() => null);
        if (
          liveQuarantine?.mcp_quarantined_until &&
          String(liveQuarantine.mcp_quarantined_until) > new Date().toISOString()
        ) {
          return toolErr(
            'SELLER_MCP_SOFT_QUARANTINED',
            `Seller is under MCP Soft-Quarantine until ${liveQuarantine.mcp_quarantined_until}`
          );
        }
      }

      if (toolName === 'create_product' || (toolName === 'seller_upsert_product' && !args.product_id)) {
        const name = String(args.name || '').trim().slice(0, 120);
        const priceCore = Math.round(Number(args.price_core || 0));
        const rawMode = String(args.fulfillment_mode || '').trim().toUpperCase();
        const fulfillmentMode =
          rawMode === 'EXTERNAL_LINK' ||
          rawMode === 'MANUAL_SERVICE' ||
          rawMode === 'R2_FILE' ||
          rawMode === 'REMOTE_MCP'
            ? rawMode
            : 'AUTO_VAULT';
        const productType =
          fulfillmentMode === 'EXTERNAL_LINK'
            ? 'digital'
            : args.product_type === 'physical'
              ? 'physical'
              : 'digital';
        const industryId = String(args.industry_id || (productType === 'physical' ? 'physical_goods' : 'digital_service')).trim().toLowerCase();
        const description = String(args.description || '').trim().slice(0, 2000);
        const warrantyHours = Math.max(1, Math.min(720, Math.floor(Number(args.warranty_hours) || 24)));

        if (!name || priceCore < 1000) {
          return toolErr('INVALID_PRODUCT', 'Product name and price_core (>= 1000) are required');
        }

        let externalUrlClean: string | null = null;
        let externalPlatformClean: string | null = null;
        let externalDomainClean: string | null = null;
        if (fulfillmentMode === 'EXTERNAL_LINK') {
          const sellerStatusUpper = String(seller.status || '').toUpperCase().trim();
          if (sellerStatusUpper === 'TRIAL' || sellerStatusUpper === 'DORMANT') {
            const extCountRow = await db
              .prepare("SELECT COUNT(*) as c FROM seller_products WHERE seller_id = ? AND UPPER(COALESCE(fulfillment_mode, '')) = 'EXTERNAL_LINK' AND deleted_at IS NULL")
              .bind(seller.id)
              .first<{ c: number }>();
            if (Number(extCountRow?.c || 0) >= 5) {
              return toolErr('TRIAL_EXTERNAL_LINK_LIMIT_EXCEEDED', 'Trial shops are limited to 5 EXTERNAL_LINK listings', { http_status: 400 });
            }
          }
          const extCheck = await validateAndClassifyExternalUrl({
            rawUrl: String(args.external_url || ''),
            db,
            env: env as any,
            sellerId: seller.id,
            actorName: seller.name,
          });
          if (!extCheck.ok) {
            return toolErr(extCheck.code, extCheck.error, { http_status: extCheck.status || 400 });
          }
          externalUrlClean = extCheck.externalUrl;
          externalPlatformClean = extCheck.externalPlatform;
          externalDomainClean = extCheck.externalDomain;
        }

        const ruleResult = runDeterministicProductRules({
          name,
          description,
          priceCore,
          productType,
          fulfillmentMode,
          externalPlatform: externalPlatformClean,
        });
        if (!ruleResult.passed || ruleResult.hardReject) {
          return toolErr(
            'DETERMINISTIC_RULE_REJECTED',
            ruleResult.reasonEn || ruleResult.reasonVi || 'Product rejected by deterministic moderation rules'
          );
        }

        if (sandbox) {
          return {
            sandbox: true,
            product: {
              id: generateId('sbx_prod'),
              seller_id: seller.id,
              name,
              price_core: priceCore,
              product_type: productType,
              fulfillment_mode: fulfillmentMode,
              external_platform: externalPlatformClean,
              external_domain: externalDomainClean,
              game_slug: productType === 'physical' ? industryId : 'universal-digital',
              status: 'PENDING_REVIEW',
            },
          };
        }

        const productId = generateId('sp');
        const coverUrl = productType === 'physical' ? '/game_icons/physical-default.webp?v=2' : '/package-placeholder.svg';
        const gameSlug = productType === 'physical' ? industryId : 'universal-digital';
        const deliveryType =
          fulfillmentMode === 'EXTERNAL_LINK' ? 'EXTERNAL' : fulfillmentMode === 'MANUAL_SERVICE' ? 'MANUAL' : 'AUTO';
        const digitalDeliveryMode =
          fulfillmentMode === 'EXTERNAL_LINK' ? 'EXTERNAL_LINK' : fulfillmentMode === 'MANUAL_SERVICE' ? 'MANUAL' : 'INVENTORY';
        const spColInfo = await db.prepare('PRAGMA table_info(seller_products)').all<{ name?: string }>().catch(() => ({ results: [] as any[] }));
        const hasRfqCol = (spColInfo?.results || []).some((c: any) => String(c?.name || '').toLowerCase() === 'rfq_enabled');
        const extraCols = hasRfqCol ? ', rfq_enabled' : '';
        const extraVals = hasRfqCol ? ', 0' : '';

        await db
          .prepare(
            `INSERT INTO seller_products (
              id, seller_id, game_slug, game_name, name, cover_url, description,
              price_core, warranty_type, warranty_hours, delivery_type, status,
              product_type, industry_id, fulfillment_mode, stock_quantity, resell_enabled,
              external_url, external_platform, external_domain${extraCols}, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_REVIEW', ?, ?, ?, 0, 0, ?, ?, ?${extraVals}, datetime('now'), datetime('now'))`
          )
          .bind(
            productId,
            seller.id,
            gameSlug,
            industryId,
            name,
            coverUrl,
            description || null,
            priceCore,
            `${warrantyHours}H`,
            warrantyHours,
            deliveryType,
            productType,
            industryId,
            fulfillmentMode,
            externalUrlClean,
            externalPlatformClean,
            externalDomainClean
          )
          .run();

        if (productType === 'digital') {
          await db
            .prepare(
              `INSERT INTO seller_product_digital_configs (
                product_id, seller_id, delivery_mode, warranty_hours, created_at, updated_at
              ) VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))
              ON CONFLICT(product_id) DO UPDATE SET
                delivery_mode = excluded.delivery_mode,
                updated_at = datetime('now')`
            )
            .bind(productId, seller.id, digitalDeliveryMode, warrantyHours)
            .run()
            .catch(() => {});
        }
        await bumpCatalogEpoch(db, '/api/mcp/seller:create_product').catch(() => {});

        return {
          sandbox: false,
          product: {
            id: productId,
            seller_id: seller.id,
            name,
            price_core: priceCore,
            game_slug: gameSlug,
            fulfillment_mode: fulfillmentMode,
            delivery_type: deliveryType,
            external_platform: externalPlatformClean,
            external_domain: externalDomainClean,
            status: 'PENDING_REVIEW',
          },
        };
      }

      if (toolName === 'update_product' || (toolName === 'seller_upsert_product' && args.product_id)) {
        const productId = String(args.product_id || '').trim();
        if (!productId) return toolErr('MISSING_PRODUCT_ID', 'product_id is required');
        const existing = await db
          .prepare('SELECT id, seller_id, name, price_core, is_paused, description, status, product_type, fulfillment_mode, delivery_type, external_url, external_platform, external_domain, warranty_hours FROM seller_products WHERE id = ? AND seller_id = ? AND deleted_at IS NULL LIMIT 1')
          .bind(productId, seller.id)
          .first<any>();
        if (!existing) return toolErr('PRODUCT_NOT_FOUND', 'Product not found in this store');

        const nextName = args.name !== undefined ? String(args.name).trim().slice(0, 120) : existing.name;
        const nextPrice = args.price_core !== undefined ? Math.round(Number(args.price_core)) : Number(existing.price_core);
        const nextPaused = args.is_paused !== undefined ? (args.is_paused ? 1 : 0) : Number(existing.is_paused || 0);
        const nextDesc = args.description !== undefined ? String(args.description).trim().slice(0, 2000) : existing.description;

        if (!nextName || nextPrice < 1000) return toolErr('INVALID_PRODUCT', 'Invalid name or price_core (< 1000)');

        const sellerStatusUpper = String(seller.status || '').toUpperCase().trim();
        const existingMode = String(existing.fulfillment_mode || 'AUTO_VAULT').toUpperCase();
        const reqMode = args.fulfillment_mode !== undefined ? String(args.fulfillment_mode).trim().toUpperCase() : existingMode;
        const nextMode =
          reqMode === 'EXTERNAL_LINK'
            ? 'EXTERNAL_LINK'
            : reqMode === 'MANUAL_SERVICE'
              ? 'MANUAL_SERVICE'
              : reqMode === 'SHIPPING'
                ? 'SHIPPING'
                : reqMode === 'R2_FILE'
                  ? 'R2_FILE'
                  : reqMode === 'REMOTE_MCP'
                    ? 'REMOTE_MCP'
                    : 'AUTO_VAULT';

        let nextExtUrl: string | null = existing.external_url || null;
        let nextExtPlatform: string | null = existing.external_platform || null;
        let nextExtDomain: string | null = existing.external_domain || null;
        let nextStatus = String(existing.status || 'PENDING_REVIEW');
        const nextDeliveryType =
          nextMode === 'EXTERNAL_LINK' ? 'EXTERNAL' : nextMode === 'MANUAL_SERVICE' ? 'MANUAL' : 'AUTO';

        if (nextMode === 'EXTERNAL_LINK') {
          if (existingMode !== 'EXTERNAL_LINK' && (sellerStatusUpper === 'TRIAL' || sellerStatusUpper === 'DORMANT')) {
            const extCountRow = await db
              .prepare(
                "SELECT COUNT(*) as c FROM seller_products WHERE seller_id = ? AND UPPER(COALESCE(fulfillment_mode, '')) = 'EXTERNAL_LINK' AND id != ? AND deleted_at IS NULL"
              )
              .bind(seller.id, productId)
              .first<{ c: number }>();
            if (Number(extCountRow?.c || 0) >= 5) {
              return toolErr('TRIAL_EXTERNAL_LINK_LIMIT_EXCEEDED', 'Trial shops are limited to 5 EXTERNAL_LINK listings', { http_status: 400 });
            }
          }
          const rawUrl = args.external_url !== undefined ? String(args.external_url || '') : String(existing.external_url || '');
          const extCheck = await validateAndClassifyExternalUrl({
            rawUrl,
            db,
            env: env as any,
            sellerId: seller.id,
            actorName: seller.name,
          });
          if (!extCheck.ok) {
            return toolErr(extCheck.code, extCheck.error, { http_status: extCheck.status || 400 });
          }
          nextExtUrl = extCheck.externalUrl;
          nextExtPlatform = extCheck.externalPlatform;
          nextExtDomain = extCheck.externalDomain;
          if (nextExtPlatform === 'OTHER_EXTERNAL' || (sellerStatusUpper !== 'ACTIVE' && sellerStatusUpper !== 'APPROVED')) {
            nextStatus = 'PENDING_REVIEW';
          }
        } else {
          nextExtUrl = null;
          nextExtPlatform = null;
          nextExtDomain = null;
        }

        if (sandbox) {
          return {
            sandbox: true,
            updated: {
              id: productId,
              name: nextName,
              price_core: nextPrice,
              is_paused: nextPaused === 1,
              status: nextStatus,
              fulfillment_mode: nextMode,
              external_platform: nextExtPlatform,
              external_domain: nextExtDomain,
            },
          };
        }

        // Wave 5.4 HITL Guard: deep discount > 30% or bulk edit > 20/min -> draft pending owner approval
        const sellerHitl = await evaluateSellerMcpMutationGuard({
          db,
          sellerId: String(seller.id),
          ownerMemberId: String(seller.owner_member_id || ''),
          productId,
          productName: nextName,
          oldPriceCore: Number(existing.price_core || 0),
          newPriceCore: nextPrice,
          draftPayload: { name: nextName, price_core: nextPrice, description: nextDesc, is_paused: nextPaused },
        });
        if (sellerHitl.requiresDraftApproval) {
          return {
            sandbox: false,
            status: 'DRAFT_PENDING_APPROVAL',
            code: sellerHitl.code,
            action_level: sellerHitl.action_level,
            approval_id: sellerHitl.approval_id,
            approval_url: sellerHitl.approval_url,
            discount_pct: sellerHitl.discount_pct,
            mutations_last_60s: sellerHitl.mutations_last_60s,
            expires_at: sellerHitl.expires_at,
          };
        }

        const spColInfo = await db.prepare('PRAGMA table_info(seller_products)').all<{ name?: string }>().catch(() => ({ results: [] as any[] }));
        const hasRfqCol = (spColInfo?.results || []).some((c: any) => String(c?.name || '').toLowerCase() === 'rfq_enabled');
        const rfqSetSql = nextMode === 'EXTERNAL_LINK' && hasRfqCol ? ', rfq_enabled = 0' : '';
        const extResellSql = nextMode === 'EXTERNAL_LINK' ? ', resell_enabled = 0, stock_quantity = 0' : '';

        await db
          .prepare(
            `UPDATE seller_products
             SET name = ?, price_core = ?, is_paused = ?, description = ?, status = ?,
                 fulfillment_mode = ?, delivery_type = ?,
                 external_url = ?, external_platform = ?, external_domain = ?${extResellSql}${rfqSetSql},
                 updated_at = datetime('now')
             WHERE id = ? AND seller_id = ?`
          )
          .bind(
            nextName,
            nextPrice,
            nextPaused,
            nextDesc,
            nextStatus,
            nextMode,
            nextDeliveryType,
            nextExtUrl,
            nextExtPlatform,
            nextExtDomain,
            productId,
            seller.id
          )
          .run();

        const digitalDeliveryMode =
          nextMode === 'EXTERNAL_LINK' ? 'EXTERNAL_LINK' : nextMode === 'MANUAL_SERVICE' ? 'MANUAL' : 'INVENTORY';
        if (String(existing.product_type || 'digital').toLowerCase() !== 'physical') {
          await db
            .prepare(
              `INSERT INTO seller_product_digital_configs (
                product_id, seller_id, delivery_mode, warranty_hours, created_at, updated_at
              ) VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))
              ON CONFLICT(product_id) DO UPDATE SET
                delivery_mode = excluded.delivery_mode,
                updated_at = datetime('now')`
            )
            .bind(productId, seller.id, digitalDeliveryMode, Number(existing.warranty_hours || 24))
            .run()
            .catch(() => {});
        }
        await bumpCatalogEpoch(db, '/api/mcp/seller:update_product').catch(() => {});

        return {
          sandbox: false,
          updated: {
            id: productId,
            name: nextName,
            price_core: nextPrice,
            is_paused: nextPaused === 1,
            status: nextStatus,
            fulfillment_mode: nextMode,
            delivery_type: nextDeliveryType,
            external_platform: nextExtPlatform,
            external_domain: nextExtDomain,
          },
        };
      }

      if (toolName === 'seller_dynamic_pricing') {
        const productId = String(args.product_id || '').trim();
        const nextPrice = Math.round(Number(args.price_core || 0));
        if (!productId || !Number.isFinite(nextPrice) || nextPrice < 1000) {
          return toolErr('INVALID_PRICE', 'product_id and price_core >= 1000 are required');
        }
        const existing = await db
          .prepare('SELECT id, seller_id, price_core, original_price_core, is_affiliate, resell_map_price FROM seller_products WHERE id = ? AND seller_id = ? AND deleted_at IS NULL LIMIT 1')
          .bind(productId, seller.id)
          .first<any>();
        if (!existing) return toolErr('PRODUCT_NOT_FOUND', 'Product not found in this store');
        if (Number(existing.is_affiliate || 0) === 1) {
          return toolErr('AFFILIATE_PRICE_LOCKED', 'Cannot override pricing on a resold affiliate product');
        }
        const mapFloor = Math.max(0, Math.round(Number(existing.resell_map_price || 0)));
        if (mapFloor > 0 && nextPrice < mapFloor) {
          return toolErr('PRICE_BELOW_MAP_FLOOR', `price_core ${nextPrice} is below configured MAP floor ${mapFloor}`);
        }
        const nextOriginalPrice =
          args.original_price_core !== undefined
            ? Math.max(nextPrice, Math.round(Number(args.original_price_core)))
            : existing.original_price_core;
        if (sandbox) {
          return {
            sandbox: true,
            updated: { id: productId, price_core: nextPrice, original_price_core: nextOriginalPrice },
          };
        }
        const pricingHitl = await evaluateSellerMcpMutationGuard({
          db,
          sellerId: String(seller.id),
          ownerMemberId: String(seller.owner_member_id || ''),
          productId,
          productName: String(existing.name || productId),
          oldPriceCore: Number(existing.price_core || 0),
          newPriceCore: nextPrice,
          draftPayload: { price_core: nextPrice, original_price_core: nextOriginalPrice ?? null },
        });
        if (pricingHitl.requiresDraftApproval) {
          return {
            sandbox: false,
            status: 'DRAFT_PENDING_APPROVAL',
            code: pricingHitl.code,
            action_level: pricingHitl.action_level,
            approval_id: pricingHitl.approval_id,
            approval_url: pricingHitl.approval_url,
            discount_pct: pricingHitl.discount_pct,
            mutations_last_60s: pricingHitl.mutations_last_60s,
            expires_at: pricingHitl.expires_at,
          };
        }
        await db
          .prepare(`UPDATE seller_products SET price_core = ?, original_price_core = ?, updated_at = datetime('now') WHERE id = ? AND seller_id = ?`)
          .bind(nextPrice, nextOriginalPrice ?? null, productId, seller.id)
          .run();
        await bumpCatalogEpoch(db, '/api/mcp/seller:seller_dynamic_pricing').catch(() => {});
        return {
          sandbox: false,
          updated: { id: productId, price_core: nextPrice, original_price_core: nextOriginalPrice ?? null },
        };
      }

      if (toolName === 'seller_affiliate_auto_resell') {
        const productId = String(args.product_id || '').trim();
        if (!productId) return toolErr('MISSING_PRODUCT_ID', 'product_id is required');
        const existing = await db
          .prepare('SELECT id, seller_id, fulfillment_mode, is_affiliate, resell_discount_pct, resell_commission_pct, resell_map_price FROM seller_products WHERE id = ? AND seller_id = ? AND deleted_at IS NULL LIMIT 1')
          .bind(productId, seller.id)
          .first<any>();
        if (!existing) return toolErr('PRODUCT_NOT_FOUND', 'Product not found in this store');
        if (String(existing.fulfillment_mode || '').toUpperCase() === 'EXTERNAL_LINK') {
          return toolErr('EXTERNAL_LINK_RESELL_FORBIDDEN', 'EXTERNAL_LINK products cannot be enabled for affiliate resell', { http_status: 400 });
        }
        if (Number(existing.is_affiliate || 0) === 1) {
          return toolErr('MULTI_TIER_RESELL_FORBIDDEN', 'Cannot enable multi-tier resell on an affiliate listing', { http_status: 400 });
        }
        const resellEnabled = args.resell_enabled ? 1 : 0;
        const discountPct = Math.max(0, Math.min(100, Number(args.resell_discount_pct ?? existing.resell_discount_pct ?? 0) || 0));
        const commissionPct = Math.max(0, Math.min(100, Number(args.resell_commission_pct ?? existing.resell_commission_pct ?? 0) || 0));
        const mapPrice = Math.max(
          0,
          Math.round(Number(args.resell_map_price ?? args.resell_min_price_vnd ?? existing.resell_map_price ?? 0) || 0)
        );
        if (sandbox) {
          return {
            sandbox: true,
            updated: {
              id: productId,
              resell_enabled: resellEnabled === 1,
              resell_discount_pct: discountPct,
              resell_commission_pct: commissionPct,
              resell_map_price: mapPrice,
            },
          };
        }
        await db
          .prepare(
            `UPDATE seller_products
             SET resell_enabled = ?, resell_discount_pct = ?, resell_commission_pct = ?, resell_map_price = ?, updated_at = datetime('now')
             WHERE id = ? AND seller_id = ?`
          )
          .bind(resellEnabled, discountPct, commissionPct, mapPrice, productId, seller.id)
          .run();
        await bumpCatalogEpoch(db, '/api/mcp/seller:seller_affiliate_auto_resell').catch(() => {});
        return {
          sandbox: false,
          updated: {
            id: productId,
            resell_enabled: resellEnabled === 1,
            resell_discount_pct: discountPct,
            resell_commission_pct: commissionPct,
            resell_map_price: mapPrice,
          },
        };
      }

      if (toolName === 'push_vault_codes' || toolName === 'seller_sync_vault_codes') {
        const productId = String(args.product_id || '').trim();
        const rawList = Array.isArray(args.codes) ? args.codes : [];
        if (!productId || rawList.length === 0) {
          return toolErr('INVALID_CODES_PAYLOAD', 'product_id and non-empty codes array are required');
        }

        const product = await db
          .prepare('SELECT id, seller_id FROM seller_products WHERE id = ? AND seller_id = ? AND deleted_at IS NULL LIMIT 1')
          .bind(productId, seller.id)
          .first<{ id: string; seller_id: string }>();
        if (!product) return toolErr('PRODUCT_NOT_FOUND', 'Product not found in this store');

        const normalized = rawList.map((c: any) => String(c ?? '').trim());
        const emptyCount = normalized.filter((c) => !c).length;
        const uniqueClean = Array.from(new Set(normalized.filter(Boolean)));
        const duplicateInPayload = normalized.filter(Boolean).length - uniqueClean.length;

        // Detect empty or duplicate code push abuse
        if (emptyCount > 0 || uniqueClean.length === 0 || duplicateInPayload > 0) {
          if (!sandbox) {
            await insertSecurityAuditLog(db, {
              actorName: seller.name || seller.id,
              action: 'SELLER_MCP_DUPLICATE_EMPTY_CODE',
              targetId: seller.id,
              severity: 'WARN',
              ipAddress: clientIp,
              details: { product_id: productId, empty_count: emptyCount, duplicate_count: duplicateInPayload },
            });
            const trustEval = await evaluateAndSyncSellerMcpTrust(db, seller.id, {
              forceDuplicateOrEmptyTrigger: false,
              actorIp: clientIp,
            });
            if (trustEval.quarantined) {
              return toolErr(
                'SELLER_MCP_SOFT_QUARANTINED',
                'Repeated duplicate/empty code pushes triggered MCP Soft-Quarantine'
              );
            }
          }
          if (uniqueClean.length === 0) {
            return toolErr('EMPTY_CODES_REJECTED', 'All submitted codes were empty');
          }
        }

        if (sandbox) {
          return {
            sandbox: true,
            product_id: productId,
            inserted_count: uniqueClean.length,
            skipped_empty: emptyCount,
            skipped_duplicate: duplicateInPayload,
          };
        }

        const existingHashesRows = await db
          .prepare('SELECT code_hash FROM seller_codes WHERE product_id = ? AND deleted_at IS NULL')
          .bind(productId)
          .all<{ code_hash?: string }>();
        const existingHashes = new Set((existingHashesRows.results || []).map((r) => String(r.code_hash || '')));

        let insertedCount = 0;
        let dbDupCount = 0;
        const stmts: D1PreparedStatement[] = [];
        for (const plain of uniqueClean) {
          const codeHash = await hashCode(plain);
          if (existingHashes.has(codeHash)) {
            dbDupCount++;
            continue;
          }
          existingHashes.add(codeHash);
          const encrypted = await encryptCode(plain, env.MARKETPLACE_CODE_KEY);
          const codeId = generateId('sc');
          stmts.push(
            db
              .prepare(
                `INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, code_hash, status, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, 'IN_STOCK', datetime('now'), datetime('now'))`
              )
              .bind(codeId, seller.id, productId, encrypted, codeHash)
          );
          insertedCount++;
        }

        if (dbDupCount > 0 && insertedCount === 0) {
          await insertSecurityAuditLog(db, {
            actorName: seller.name || seller.id,
            action: 'SELLER_MCP_DUPLICATE_EMPTY_CODE',
            targetId: seller.id,
            severity: 'WARN',
            ipAddress: clientIp,
            details: { product_id: productId, db_duplicates: dbDupCount },
          });
          const trustEval = await evaluateAndSyncSellerMcpTrust(db, seller.id, { actorIp: clientIp });
          if (trustEval.quarantined) {
            return toolErr(
              'SELLER_MCP_SOFT_QUARANTINED',
              'Repeated duplicate code pushes triggered MCP Soft-Quarantine'
            );
          }
        }

        if (stmts.length > 0) {
          stmts.push(
            db
              .prepare(
                `UPDATE seller_products
                 SET stock_quantity = (SELECT COUNT(*) FROM seller_codes WHERE product_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL),
                     updated_at = datetime('now')
                 WHERE id = ? AND seller_id = ?`
              )
              .bind(productId, productId, seller.id)
          );
          await db.batch(stmts);
          await bumpCatalogEpoch(db, '/api/mcp/seller:push_vault_codes').catch(() => {});
        }

        return {
          sandbox: false,
          product_id: productId,
          inserted_count: insertedCount,
          skipped_duplicate: duplicateInPayload + dbDupCount,
          skipped_empty: emptyCount,
        };
      }

      if (toolName === 'fulfill_manual_order') {
        const orderId = String(args.order_id || '').trim();
        const note = args.fulfillment_note ? String(args.fulfillment_note).trim().slice(0, 500) : null;
        const tracking = args.tracking_code ? String(args.tracking_code).trim().slice(0, 100) : null;
        const carrier = args.shipping_carrier ? String(args.shipping_carrier).trim().slice(0, 60) : null;
        if (!orderId) return toolErr('MISSING_ORDER_ID', 'order_id is required');

        const order = await db
          .prepare('SELECT id, seller_id, status FROM seller_orders WHERE id = ? AND seller_id = ? AND deleted_at IS NULL LIMIT 1')
          .bind(orderId, seller.id)
          .first<{ id: string; seller_id: string; status: string }>();
        if (!order) return toolErr('ORDER_NOT_FOUND', 'Order not found in this store');
        if (!['PAID', 'PROCESSING', 'SHIPPING'].includes(String(order.status || '').toUpperCase())) {
          return toolErr('INVALID_ORDER_STATE', `Order status ${order.status} cannot be fulfilled`);
        }

        if (sandbox) {
          return {
            sandbox: true,
            order_id: orderId,
            status: tracking ? 'SHIPPING' : 'COMPLETED',
            tracking_code: tracking,
          };
        }

        const nextStatus = tracking ? 'SHIPPING' : 'COMPLETED';
        await db
          .prepare(
            `UPDATE seller_orders
             SET status = ?,
                 fulfillment_note = COALESCE(?, fulfillment_note),
                 tracking_code = COALESCE(?, tracking_code),
                 shipping_carrier = COALESCE(?, shipping_carrier),
                 updated_at = datetime('now')
             WHERE id = ? AND seller_id = ?`
          )
          .bind(nextStatus, note, tracking, carrier, orderId, seller.id)
          .run();

        if (nextStatus === 'COMPLETED') {
          await evaluateAndSyncSellerMcpTrust(db, seller.id, { actorIp: clientIp }).catch(() => {});
        }

        return {
          sandbox: false,
          order_id: orderId,
          status: nextStatus,
          tracking_code: tracking,
        };
      }

      if (toolName === 'seller_configure_rfq') {
        const res = await configureSellerProductRfq({
          db,
          sellerId: seller.id,
          productId: String(args.product_id || '').trim(),
          rfqEnabled: Boolean(args.rfq_enabled),
          rfqFloorPriceCore:
            args.rfq_floor_price_core !== undefined && args.rfq_floor_price_core !== null
              ? Number(args.rfq_floor_price_core)
              : null,
          rfqMinQty: args.rfq_min_qty !== undefined ? Number(args.rfq_min_qty) : 1,
          sandbox,
        });
        if (!res.ok) {
          return toolErr(res.code, res.message, res.httpStatus ? { http_status: res.httpStatus } : undefined);
        }
        return {
          sandbox: res.sandbox,
          product_id: res.product_id,
          rfq_enabled: res.rfq_enabled,
          rfq_floor_price_core: res.rfq_floor_price_core,
          rfq_min_qty: res.rfq_min_qty,
        };
      }

      return toolErr('UNKNOWN_TOOL', `Unsupported tool: ${toolName}`);
}
