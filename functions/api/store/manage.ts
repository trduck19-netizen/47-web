import {
  CORS_HEADERS,
  Env,
  verifyAiKeyAuth,
  verifyAdminAuth,
  hasScope,
} from '../../services/mission_service';
import {
  loadAllStoreProductsD1,
  deleteStoreProductD1,
  deleteInventoryCodesD1,
  syncProductStockCounter,
  getSettingD1,
  setSettingD1,
  invalidateSettingMemoryCache,
  ensureSchemaUpgrades,
  getEscalatingPriceD1,
  logAdminAudit,
} from '../../services/d1_service';
import { recordSoftDelete } from '../../services/soft_delete_service';
import { invalidateCatalogEdgeCache } from '../../services/cache_service';
import { secureRandomFloat } from '../../services/secure_random';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * Verify Store & Inventory admin authorization (accepts STORE_FULL, STORE_PRODUCTS_FULL, ADMIN_FULL, FULL scope or Master Admin Secret)
 */
async function authorizeStoreRequest(
  request: Request,
  env: Env
): Promise<{
  authorized: boolean;
  keyRecord?: any;
  actor: string;
  adminRole?: string;
  isSuperAdminOwner?: boolean;
  actorEmail?: string;
  error?: string;
}> {
  // 1. Check Admin Cookie / Bearer JWT / Scoped Key (STORE_FULL)
  const adminCheck = await verifyAdminAuth(request, env, 'STORE_FULL');
  if (adminCheck.authorized) {
    return {
      authorized: true,
      keyRecord: {
        id: adminCheck.adminId || 'admin_session',
        key_name: adminCheck.adminName || 'Administrator (Admin Session)',
        scope: adminCheck.scope || 'ADMIN_FULL',
      },
      actor: adminCheck.adminName || 'Super Admin',
      adminRole: adminCheck.adminRole,
      isSuperAdminOwner: adminCheck.adminRole === 'SUPER_ADMIN' || adminCheck.adminRole === 'OWNER_MASTER',
      actorEmail: adminCheck.adminId || adminCheck.adminName || '',
    };
  }

  // 2. Check API key from headers (Authorization: Bearer <key>, X-Api-Key, X-Admin-Key, X-Sync-Key)
  if (env.DB) {
    const aiKeyCheck = await verifyAiKeyAuth(request, env.DB, env, 'STORE_FULL');
    if (aiKeyCheck.authorized && aiKeyCheck.keyRecord) {
      const scope = aiKeyCheck.keyRecord.scope;
      if (
        hasScope(scope, 'STORE_FULL') ||
        hasScope(scope, 'STORE_PRODUCTS_FULL') ||
        hasScope(scope, 'INVENTORY_FULL') ||
        hasScope(scope, 'ADMIN_FULL')
      ) {
        return {
          authorized: true,
          keyRecord: aiKeyCheck.keyRecord,
          actor: aiKeyCheck.keyRecord.key_name || 'Store API Key',
        };
      }
      return {
        authorized: false,
        actor: '',
        error: `API key '${aiKeyCheck.keyRecord.key_name}' does not have STORE_FULL / STORE_PRODUCTS_FULL permission (current scope: ${scope || 'NONE'}).`,
      };
    }
    if (aiKeyCheck.error) {
      return { authorized: false, actor: '', error: aiKeyCheck.error };
    }
  }

  return {
    authorized: false,
    actor: '',
    error: 'Access denied. Requires X-Api-Key or Authorization: Bearer header with STORE_FULL or STORE_PRODUCTS_FULL permission.',
  };
}

/**
 * Write Audit Log entry
 */
async function logStoreAudit(
  db: D1Database | undefined,
  productId: string,
  productTitle: string,
  action: string,
  actor: string,
  details: string
) {
  if (!db) return;
  try {
    const id = `store_audit_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 6)}`;
    const nowIso = new Date().toISOString();
    await db
      .prepare(`
        INSERT INTO mission_audit_logs (id, mission_id, mission_title, submission_id, user_id, action, actor, details, created_at)
        VALUES (?, ?, ?, '', '', ?, ?, ?, ?)
      `)
      .bind(id, productId, productTitle, action, actor, details, nowIso)
      .run()
      .catch(() => {});
  } catch {}
}

/**
 * Normalize incoming code list (accepts string array, object array, or multiline text)
 */
function normalizeIncomingCodes(rawInput: any): string[] {
  if (!rawInput) return [];
  const set = new Set<string>();

  if (Array.isArray(rawInput)) {
    for (const item of rawInput) {
      if (typeof item === 'string') {
        const trimmed = item.trim();
        if (trimmed) set.add(trimmed);
      } else if (item && typeof item === 'object') {
        const codeVal = String(item.code || item.code_content || item.codeValue || '').trim();
        if (codeVal) set.add(codeVal);
      }
    }
  } else if (typeof rawInput === 'string') {
    const lines = rawInput.split(/[\r\n,;]+/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed) set.add(trimmed);
    }
  }

  return Array.from(set);
}

/**
 * Sync comprehensively into wcg_admin_store_products_v4, wcg_master_state_v4 and purge edge cache
 */
async function syncPublicStoreState(env: Env, context: any): Promise<void> {
  if (!env.DB) return;
  try {
    const freshProducts = await loadAllStoreProductsD1(env.DB);
    await setSettingD1(env.DB, 'wcg_admin_store_products_v4', freshProducts).catch(() => {});
    invalidateSettingMemoryCache('wcg_admin_store_products_v4');

    const currentMaster: any = (await getSettingD1(env.DB, 'wcg_master_state_v4', null, true).catch(() => null)) || {};
    currentMaster.storeProducts = freshProducts;
    currentMaster.timestamp = Date.now();
    await setSettingD1(env.DB, 'wcg_master_state_v4', currentMaster).catch(() => {});
    invalidateSettingMemoryCache('wcg_master_state_v4');

    // Purge Edge Cache on Cloudflare CDN
    invalidateCatalogEdgeCache(
      context,
      new Request('https://universal-mall-shop.pages.dev/api/sync'),
      env,
      ['https://universal-mall-shop.pages.dev/api/sync']
    );
  } catch {}
}

// =============================================================================
// GET HANDLER
// =============================================================================
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const auth = await authorizeStoreRequest(request, env);
  if (!auth.authorized) {
    return new Response(
      JSON.stringify({ success: false, error: auth.error || 'Unauthorized' }),
      { status: 401, headers: CORS_HEADERS }
    );
  }

  if (!env.DB) {
    return new Response(
      JSON.stringify({ success: false, error: 'D1 Database is not configured.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }

  await ensureSchemaUpgrades(env.DB);
  const urlObj = new URL(request.url);
  const action = (urlObj.searchParams.get('action') || 'list_products').toLowerCase().trim();

  try {
    // 1. Overview Statistics (Summary / Stats)
    if (action === 'summary' || action === 'stats') {
      const products = await loadAllStoreProductsD1(env.DB);
      const totalProducts = products.length;
      const activeProducts = products.filter((p) => p.is_active).length;

      const codeStatsRes: any = await env.DB.prepare(`
        SELECT 
          COUNT(*) AS total_codes,
          SUM(CASE WHEN status = 'AVAILABLE' THEN 1 ELSE 0 END) AS available_codes,
          SUM(CASE WHEN status = 'SOLD' THEN 1 ELSE 0 END) AS sold_codes,
          SUM(CASE WHEN status = 'RESERVED' THEN 1 ELSE 0 END) AS reserved_codes
        FROM inventory_codes
        WHERE product_id NOT LIKE 'ut_%'
      `).first();

      return new Response(
        JSON.stringify({
          success: true,
          action: 'summary',
          summary: {
            total_products: totalProducts,
            active_products: activeProducts,
            total_codes: Number(codeStatsRes?.total_codes || 0),
            available_codes: Number(codeStatsRes?.available_codes || 0),
            sold_codes: Number(codeStatsRes?.sold_codes || 0),
            reserved_codes: Number(codeStatsRes?.reserved_codes || 0),
          },
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 2. Single Product Details (Get Product)
    if (action === 'get_product' || action === 'product') {
      const id = String(urlObj.searchParams.get('id') || urlObj.searchParams.get('product_id') || '').trim();
      if (!id) {
        return new Response(
          JSON.stringify({ success: false, error: 'Missing product id parameter.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const products = await loadAllStoreProductsD1(env.DB);
      const product = products.find((p) => p.id === id || p.sku === id);
      if (!product) {
        return new Response(
          JSON.stringify({ success: false, error: `Product package not found with ID '${id}'.` }),
          { status: 404, headers: CORS_HEADERS }
        );
      }

      if (product && String(product.sale_mode || '').toLowerCase() === 'escalating') {
        const escInfo = await getEscalatingPriceD1(env.DB, product);
        product.escalating_current_price = escInfo.current_price;
        product.escalating_completed_count = escInfo.completed_count;
        product.escalating_next_price = escInfo.next_price;
      }

      // Fetch 50 most recent codes in stock
      const codesRes = await env.DB.prepare(`
        SELECT id, product_id, code_content, status, order_id, sold_at, created_at
        FROM inventory_codes
        WHERE product_id = ?
        ORDER BY created_at DESC
        LIMIT 50
      `).bind(id).all();

      return new Response(
        JSON.stringify({
          success: true,
          action: 'get_product',
          product,
          recent_codes: codesRes.results || [],
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 3. Inventory Codes List (List Codes)
    if (action === 'list_codes' || action === 'codes') {
      const productId = String(urlObj.searchParams.get('product_id') || urlObj.searchParams.get('sku') || urlObj.searchParams.get('id') || '').trim();
      const statusFilter = String(urlObj.searchParams.get('status') || 'ALL').toUpperCase().trim();
      const limit = Math.min(1000, Math.max(1, Number(urlObj.searchParams.get('limit')) || 100));
      const offset = Math.max(0, Number(urlObj.searchParams.get('offset')) || 0);

      let sql = 'SELECT id, product_id, code_content, status, order_id, sold_at, created_at FROM inventory_codes WHERE 1=1';
      const params: any[] = [];

      if (productId) {
        sql += ' AND product_id = ?';
        params.push(productId);
      }
      if (statusFilter && statusFilter !== 'ALL') {
        sql += ' AND status = ?';
        params.push(statusFilter);
      }

      sql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
      params.push(limit, offset);

      const codesRes = await env.DB.prepare(sql).bind(...params).all();

      // Count total records
      let countSql = 'SELECT COUNT(*) as total FROM inventory_codes WHERE 1=1';
      const countParams: any[] = [];
      if (productId) {
        countSql += ' AND product_id = ?';
        countParams.push(productId);
      }
      if (statusFilter && statusFilter !== 'ALL') {
        countSql += ' AND status = ?';
        countParams.push(statusFilter);
      }
      const countRes: any = await env.DB.prepare(countSql).bind(...countParams).first();

      return new Response(
        JSON.stringify({
          success: true,
          action: 'list_codes',
          product_id: productId || 'ALL',
          status_filter: statusFilter,
          total: Number(countRes?.total || 0),
          limit,
          offset,
          codes: codesRes.results || [],
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 4. Store Categories List (List Categories)
    if (action === 'list_categories' || action === 'categories') {
      const cats = (await getSettingD1<any[]>(env.DB, 'wcg_admin_store_categories_v4', [])) || [];
      return new Response(
        JSON.stringify({ success: true, action: 'list_categories', categories: cats }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 5. Default: Store Products List (List Products)
    const gameSlugFilter = String(urlObj.searchParams.get('game_slug') || '').trim().toLowerCase();
    const categoryFilter = String(urlObj.searchParams.get('category') || '').trim();
    const statusFilter = String(urlObj.searchParams.get('status') || 'ALL').toUpperCase().trim();

    let products = await loadAllStoreProductsD1(env.DB);

    if (gameSlugFilter) {
      products = products.filter((p) => String(p.game_slug || '').toLowerCase() === gameSlugFilter);
    }
    if (categoryFilter && categoryFilter !== 'ALL') {
      products = products.filter((p) => (p.category || p.package_type) === categoryFilter);
    }
    if (statusFilter === 'ACTIVE') {
      products = products.filter((p) => p.is_active === 1 || p.is_active === true);
    } else if (statusFilter === 'INACTIVE') {
      products = products.filter((p) => p.is_active === 0 || p.is_active === false);
    }

    return new Response(
      JSON.stringify({
        success: true,
        action: 'list_products',
        total: products.length,
        products,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Error processing GET Store API request.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

// =============================================================================
// POST HANDLER (Create, Update, Delete Store Products & Import / Delete Stock Codes)
// =============================================================================
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const auth = await authorizeStoreRequest(request, env);
  if (!auth.authorized) {
    return new Response(
      JSON.stringify({ success: false, error: auth.error || 'Unauthorized' }),
      { status: 401, headers: CORS_HEADERS }
    );
  }

  if (!env.DB) {
    return new Response(
      JSON.stringify({ success: false, error: 'D1 Database is not configured.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }

  await ensureSchemaUpgrades(env.DB);

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return new Response(
      JSON.stringify({ success: false, error: 'Invalid JSON payload.' }),
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const action = String(body.action || '').toLowerCase().trim();
  if (!action) {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Missing required action field. Valid actions: create_product, update_product, delete_product, import_codes, delete_codes, update_code_status, adjust_fomo.',
      }),
      { status: 400, headers: CORS_HEADERS }
    );
  }

  try {
    // -------------------------------------------------------------------------
    // ACTION: CREATE_PRODUCT (Create a new store product)
    // -------------------------------------------------------------------------
    if (action === 'create_product') {
      const title = String(body.title || '').trim();
      if (!title) {
        return new Response(
          JSON.stringify({ success: false, error: 'Missing product title.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const gameSlug = String(body.game_slug || body.gameSlug || '').trim().toLowerCase();
      const gameName = String(body.game_name || body.gameName || title).trim();
      const currentPrice = Math.max(0, Number(body.current_price ?? body.currentPrice ?? body.price ?? 0));
      const originalPrice = Math.max(currentPrice, Number(body.original_price ?? body.originalPrice ?? currentPrice));
      const discountPercent = originalPrice > 0 ? Math.round(((originalPrice - currentPrice) / originalPrice) * 100) : 0;
      const category = String(body.category || body.package_type || 'pack').trim();
      const categoryLabel = String(body.category_label || body.categoryLabel || 'Top-up Pack').trim();
      const badge = String(body.badge || '').trim();
      const description = String(body.description || '').trim();
      const coverImageUrl = String(body.cover_image_url || body.coverImageUrl || body.image || '').trim();
      const gameIconUrl = String(body.game_icon_url || body.gameIconUrl || coverImageUrl || `/game_icons/${gameSlug || 'default'}.webp`).trim();
      const isActive = body.is_active !== undefined ? (body.is_active ? 1 : 0) : 1;
      const virtualSoldCount = Math.max(0, Number(body.virtual_sold_count ?? body.virtualSoldCount ?? 0));
      const showSoldCount = body.show_sold_count !== false ? 1 : 0;
      const rawSaleMode = String(body.sale_mode || body.saleMode || 'normal').trim().toLowerCase();
      const isEscalatingReq = rawSaleMode === 'escalating';
      const saleMode = isEscalatingReq ? 'escalating' : 'normal';
      const escalatingBasePrice = saleMode === 'escalating' ? Math.max(0, Number(body.escalating_base_price ?? body.escalatingBasePrice ?? currentPrice)) : null;
      const escalatingStep = saleMode === 'escalating' ? Math.max(0, Number(body.escalating_step ?? body.escalatingStep ?? 0)) : null;
      const escalatingMaxPrice = saleMode === 'escalating' && body.escalating_max_price !== undefined && body.escalating_max_price !== null && String(body.escalating_max_price).trim() !== ''
        ? Math.max(0, Number(body.escalating_max_price ?? body.escalatingMaxPrice))
        : null;

      // Per-package first-purchase promo: enabling Escalating Pricing automatically sets first_purchase_enabled = 0
      const firstPurchaseEnabled = isEscalatingReq
        ? 0
        : (body.first_purchase_enabled !== undefined ? (body.first_purchase_enabled ? 1 : 0) : 1);
      const firstPurchasePrice = (firstPurchaseEnabled === 1 && body.first_purchase_price !== undefined && body.first_purchase_price !== null && String(body.first_purchase_price).trim() !== '')
        ? Math.max(1, Number(body.first_purchase_price))
        : null;
      const firstPurchaseMaxPrice = (firstPurchaseEnabled === 1 && body.first_purchase_max_price !== undefined && body.first_purchase_max_price !== null && String(body.first_purchase_max_price).trim() !== '')
        ? Math.max(1, Number(body.first_purchase_max_price))
        : null;

      // Generate unique product ID
      const customId = String(body.id || body.product_id || '').trim();
      const cleanSlugPart = gameSlug ? gameSlug.replace(/[^a-z0-9]+/g, '-') : 'prod';
      const productId = customId || `sp_${cleanSlugPart}_${Date.now().toString(36)}`;

      const nowIso = new Date().toISOString();

      await env.DB.prepare(`
        INSERT INTO store_products (
          id, title, game_slug, game_name, original_price, discount_percent, current_price,
          stock_quantity, sold_count, is_active, package_type, category, category_label,
          cover_image_url, game_icon_url, description, badge, virtual_sold_count, show_sold_count,
          sale_mode, escalating_base_price, escalating_step, escalating_max_price,
          first_purchase_enabled, first_purchase_price, first_purchase_max_price,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          game_slug = excluded.game_slug,
          game_name = excluded.game_name,
          original_price = excluded.original_price,
          discount_percent = excluded.discount_percent,
          current_price = excluded.current_price,
          is_active = excluded.is_active,
          package_type = excluded.package_type,
          category = excluded.category,
          category_label = excluded.category_label,
          cover_image_url = excluded.cover_image_url,
          game_icon_url = excluded.game_icon_url,
          description = excluded.description,
          badge = excluded.badge,
          virtual_sold_count = excluded.virtual_sold_count,
          show_sold_count = excluded.show_sold_count,
          sale_mode = excluded.sale_mode,
          escalating_base_price = excluded.escalating_base_price,
          escalating_step = excluded.escalating_step,
          escalating_max_price = excluded.escalating_max_price,
          first_purchase_enabled = excluded.first_purchase_enabled,
          first_purchase_price = excluded.first_purchase_price,
          first_purchase_max_price = excluded.first_purchase_max_price,
          updated_at = excluded.updated_at
      `).bind(
        productId,
        title,
        gameSlug,
        gameName,
        originalPrice,
        discountPercent,
        currentPrice,
        isActive,
        category,
        category,
        categoryLabel,
        coverImageUrl,
        gameIconUrl,
        description,
        badge,
        virtualSoldCount,
        showSoldCount,
        saleMode,
        escalatingBasePrice,
        escalatingStep,
        escalatingMaxPrice,
        firstPurchaseEnabled,
        firstPurchasePrice,
        firstPurchaseMaxPrice,
        nowIso,
        nowIso
      ).run();

      // Update extended metadata (guide_links, product_images, etc.) in wcg_admin_store_products_v4
      const existingMetaList = (await getSettingD1<any[]>(env.DB, 'wcg_admin_store_products_v4', [])) || [];
      const productMeta = {
        id: productId,
        title,
        game_slug: gameSlug,
        game_name: gameName,
        original_price: originalPrice,
        discount_percent: discountPercent,
        current_price: currentPrice,
        stock_quantity: 0,
        sold_count: 0,
        is_active: isActive === 1,
        package_type: category,
        category,
        category_label: categoryLabel,
        badge,
        description,
        cover_image_url: coverImageUrl,
        game_icon_url: gameIconUrl,
        product_images: Array.isArray(body.product_images) && body.product_images.length > 0 ? body.product_images : (coverImageUrl ? [coverImageUrl] : []),
        guide_links: Array.isArray(body.guide_links) ? body.guide_links : (body.guide_url ? [{ id: 'guide_1', text: body.guide_text || 'View guide', url: body.guide_url }] : []),
        guide_url: body.guide_url || '',
        guide_text: body.guide_text || '',
        show_guide_link: body.show_guide_link !== false,
        virtual_sold_count: virtualSoldCount,
        show_sold_count: showSoldCount === 1,
        show_stock_count: body.show_stock_count !== false,
        sale_mode: saleMode,
        escalating_base_price: escalatingBasePrice,
        escalating_step: escalatingStep,
        escalating_max_price: escalatingMaxPrice,
        first_purchase_enabled: firstPurchaseEnabled === 1,
        first_purchase_price: firstPurchasePrice,
        first_purchase_max_price: firstPurchaseMaxPrice,
        created_at: nowIso,
        updated_at: nowIso,
      };

      const metaIdx = existingMetaList.findIndex((m) => m && m.id === productId);
      if (metaIdx !== -1) {
        existingMetaList[metaIdx] = { ...existingMetaList[metaIdx], ...productMeta };
      } else {
        existingMetaList.unshift(productMeta);
      }
      await setSettingD1(env.DB, 'wcg_admin_store_products_v4', existingMetaList);

      // If initial stock codes (initial_codes) are included
      let initialCodesImported = 0;
      const initialCodes = normalizeIncomingCodes(body.initial_codes || body.codes);
      if (initialCodes.length > 0) {
        const insertStmts: D1PreparedStatement[] = [];
        for (const codeStr of initialCodes) {
          const codeId = `inv_${productId}_${encodeURIComponent(codeStr)}`;
          insertStmts.push(
            env.DB.prepare(`
              INSERT OR IGNORE INTO inventory_codes (id, product_id, code_content, status, created_at)
              VALUES (?, ?, ?, 'AVAILABLE', ?)
            `).bind(codeId, productId, codeStr, nowIso)
          );
        }
        if (insertStmts.length > 0) {
          await env.DB.batch(insertStmts);
          initialCodesImported = insertStmts.length;
        }
      }

      await syncProductStockCounter(env.DB, productId);
      await syncPublicStoreState(env, context);
      await logStoreAudit(env.DB, productId, title, 'CREATE_STORE_PRODUCT', auth.actor, `Created store product ${title} (${productId}) successfully. Imported ${initialCodesImported} initial code(s).`);

      return new Response(
        JSON.stringify({
          success: true,
          action: 'create_product',
          message: `Created store product '${title}' successfully!`,
          product: { ...productMeta, stock_quantity: initialCodesImported },
          initial_codes_imported: initialCodesImported,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // -------------------------------------------------------------------------
    // ACTION: UPDATE_PRODUCT (Update store product)
    // -------------------------------------------------------------------------
    if (action === 'update_product') {
      const productId = String(body.id || body.product_id || '').trim();
      if (!productId) {
        return new Response(
          JSON.stringify({ success: false, error: 'Missing product ID to update (id or product_id).' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const existingRow: any = await env.DB.prepare('SELECT * FROM store_products WHERE id = ? LIMIT 1').bind(productId).first();
      if (!existingRow) {
        return new Response(
          JSON.stringify({ success: false, error: `Product package not found with ID '${productId}'.` }),
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const title = body.title !== undefined ? String(body.title).trim() : existingRow.title;
      const gameSlug = body.game_slug !== undefined ? String(body.game_slug).trim().toLowerCase() : existingRow.game_slug;
      const gameName = body.game_name !== undefined ? String(body.game_name).trim() : existingRow.game_name;
      const currentPrice = body.current_price !== undefined ? Math.max(0, Number(body.current_price)) : existingRow.current_price;
      const originalPrice = body.original_price !== undefined ? Math.max(currentPrice, Number(body.original_price)) : existingRow.original_price;
      const discountPercent = originalPrice > 0 ? Math.round(((originalPrice - currentPrice) / originalPrice) * 100) : 0;
      const category = body.category !== undefined ? String(body.category).trim() : existingRow.category;
      const categoryLabel = body.category_label !== undefined ? String(body.category_label).trim() : existingRow.category_label;
      const badge = body.badge !== undefined ? String(body.badge).trim() : existingRow.badge;
      const description = body.description !== undefined ? String(body.description).trim() : existingRow.description;
      const coverImageUrl = body.cover_image_url !== undefined ? String(body.cover_image_url).trim() : existingRow.cover_image_url;
      const gameIconUrl = body.game_icon_url !== undefined ? String(body.game_icon_url).trim() : existingRow.game_icon_url;
      const isActive = body.is_active !== undefined ? (body.is_active ? 1 : 0) : existingRow.is_active;
      const virtualSoldCount = body.virtual_sold_count !== undefined ? Math.max(0, Number(body.virtual_sold_count)) : existingRow.virtual_sold_count;
      const showSoldCount = body.show_sold_count !== undefined ? (body.show_sold_count ? 1 : 0) : existingRow.show_sold_count;
      // 1. Resolve pricing mode (Normal / First Purchase / Escalating - mutually exclusive per package)
      let finalSaleMode = existingRow.sale_mode || 'normal';
      let finalFpEnabled = existingRow.first_purchase_enabled !== undefined && existingRow.first_purchase_enabled !== null
        ? (existingRow.first_purchase_enabled === 1 || existingRow.first_purchase_enabled === true || String(existingRow.first_purchase_enabled) === '1' ? 1 : 0)
        : 1;

      // If client sent sale_mode
      if (body.sale_mode !== undefined || body.saleMode !== undefined) {
        const rawSale = String(body.sale_mode || body.saleMode || 'normal').trim().toLowerCase();
        if (rawSale === 'escalating') {
          finalSaleMode = 'escalating';
          finalFpEnabled = 0; // Enabling Escalating Pricing automatically disables First Purchase promo
        } else {
          finalSaleMode = 'normal';
        }
      }

      // If client sent first_purchase_enabled
      if (body.first_purchase_enabled !== undefined) {
        finalFpEnabled = body.first_purchase_enabled ? 1 : 0;
        if (finalFpEnabled === 1) {
          finalSaleMode = 'normal'; // Enabling First Purchase promo automatically disables Escalating Pricing
        }
      }

      const saleMode = finalSaleMode;
      const escalatingBasePrice = saleMode === 'escalating'
        ? (body.escalating_base_price !== undefined || body.escalatingBasePrice !== undefined
            ? Math.max(0, Number(body.escalating_base_price ?? body.escalatingBasePrice ?? currentPrice))
            : (existingRow.escalating_base_price !== null && existingRow.escalating_base_price !== undefined ? Number(existingRow.escalating_base_price) : currentPrice))
        : null;
      const escalatingStep = saleMode === 'escalating'
        ? (body.escalating_step !== undefined || body.escalatingStep !== undefined
            ? Math.max(0, Number(body.escalating_step ?? body.escalatingStep ?? 0))
            : (existingRow.escalating_step !== null && existingRow.escalating_step !== undefined ? Number(existingRow.escalating_step) : 0))
        : null;
      const rawMax = body.escalating_max_price !== undefined ? body.escalating_max_price : (body.escalatingMaxPrice !== undefined ? body.escalatingMaxPrice : existingRow.escalating_max_price);
      const escalatingMaxPrice = saleMode === 'escalating' && rawMax !== null && rawMax !== undefined && String(rawMax).trim() !== ''
        ? Math.max(0, Number(rawMax))
        : null;

      // Per-package first-purchase promo: custom price and cap
      const firstPurchasePrice = (finalFpEnabled === 1 && body.first_purchase_price !== undefined)
        ? (body.first_purchase_price !== null && String(body.first_purchase_price).trim() !== '' ? Math.max(1, Number(body.first_purchase_price)) : null)
        : (finalFpEnabled === 1 ? existingRow.first_purchase_price : null);

      const firstPurchaseMaxPrice = (finalFpEnabled === 1 && body.first_purchase_max_price !== undefined)
        ? (body.first_purchase_max_price !== null && String(body.first_purchase_max_price).trim() !== '' ? Math.max(1, Number(body.first_purchase_max_price)) : null)
        : (finalFpEnabled === 1 ? existingRow.first_purchase_max_price : null);

      const nowIso = new Date().toISOString();

      await env.DB.prepare(`
        UPDATE store_products SET
          title = ?,
          game_slug = ?,
          game_name = ?,
          original_price = ?,
          discount_percent = ?,
          current_price = ?,
          is_active = ?,
          package_type = ?,
          category = ?,
          category_label = ?,
          cover_image_url = ?,
          game_icon_url = ?,
          description = ?,
          badge = ?,
          virtual_sold_count = ?,
          show_sold_count = ?,
          sale_mode = ?,
          escalating_base_price = ?,
          escalating_step = ?,
          escalating_max_price = ?,
          first_purchase_enabled = ?,
          first_purchase_price = ?,
          first_purchase_max_price = ?,
          updated_at = ?
        WHERE id = ?
      `).bind(
        title,
        gameSlug,
        gameName,
        originalPrice,
        discountPercent,
        currentPrice,
        isActive,
        category,
        category,
        categoryLabel,
        coverImageUrl,
        gameIconUrl,
        description,
        badge,
        virtualSoldCount,
        showSoldCount,
        saleMode,
        escalatingBasePrice,
        escalatingStep,
        escalatingMaxPrice,
        finalFpEnabled,
        firstPurchasePrice,
        firstPurchaseMaxPrice,
        nowIso,
        productId
      ).run();

      // Update settings metadata
      const existingMetaList = (await getSettingD1<any[]>(env.DB, 'wcg_admin_store_products_v4', [])) || [];
      const metaIdx = existingMetaList.findIndex((m) => m && m.id === productId);
      const updatedMeta = {
        ...(metaIdx !== -1 ? existingMetaList[metaIdx] : {}),
        id: productId,
        title,
        game_slug: gameSlug,
        game_name: gameName,
        original_price: originalPrice,
        discount_percent: discountPercent,
        current_price: currentPrice,
        is_active: isActive === 1,
        package_type: category,
        category,
        category_label: categoryLabel,
        badge,
        description,
        cover_image_url: coverImageUrl,
        game_icon_url: gameIconUrl,
        sale_mode: saleMode,
        escalating_base_price: escalatingBasePrice,
        escalating_step: escalatingStep,
        escalating_max_price: escalatingMaxPrice,
        first_purchase_enabled: finalFpEnabled === 1,
        first_purchase_price: firstPurchasePrice,
        first_purchase_max_price: firstPurchaseMaxPrice,
        product_images: body.product_images !== undefined ? body.product_images : (existingMetaList[metaIdx]?.product_images || [coverImageUrl]),
        guide_links: body.guide_links !== undefined ? body.guide_links : (existingMetaList[metaIdx]?.guide_links || []),
        guide_url: body.guide_url !== undefined ? body.guide_url : (existingMetaList[metaIdx]?.guide_url || ''),
        guide_text: body.guide_text !== undefined ? body.guide_text : (existingMetaList[metaIdx]?.guide_text || ''),
        show_guide_link: body.show_guide_link !== undefined ? Boolean(body.show_guide_link) : (existingMetaList[metaIdx]?.show_guide_link !== false),
        virtual_sold_count: virtualSoldCount,
        show_sold_count: showSoldCount === 1,
        show_stock_count: body.show_stock_count !== undefined ? Boolean(body.show_stock_count) : true,
        updated_at: nowIso,
      };

      if (metaIdx !== -1) {
        existingMetaList[metaIdx] = updatedMeta;
      } else {
        existingMetaList.push(updatedMeta);
      }
      await setSettingD1(env.DB, 'wcg_admin_store_products_v4', existingMetaList);

      await syncProductStockCounter(env.DB, productId);
      await syncPublicStoreState(env, context);
      await logStoreAudit(env.DB, productId, title, 'UPDATE_STORE_PRODUCT', auth.actor, `Updated store product ${title} (${productId}).`);

      return new Response(
        JSON.stringify({
          success: true,
          action: 'update_product',
          message: `Updated store product '${title}' successfully!`,
          product: updatedMeta,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // -------------------------------------------------------------------------
    // ACTION: DELETE_PRODUCT (Delete store product)
    // -------------------------------------------------------------------------
    if (action === 'delete_product') {
      const productId = String(body.id || body.product_id || '').trim();
      if (!productId) {
        return new Response(
          JSON.stringify({ success: false, error: 'Missing product ID to delete (id or product_id).' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const existingRow: any = await env.DB.prepare('SELECT * FROM store_products WHERE id = ? LIMIT 1').bind(productId).first();
      const productTitle = existingRow?.title || productId;

      // 1. Delete in D1 (remove unsold codes; hard-delete or soft-delete if order FKs exist)
      await deleteStoreProductD1(env.DB, productId);

      // 2. Record tombstone to prevent resurrection
      await recordSoftDelete(env.DB, {
        recordType: 'store_product',
        recordId: productId,
        title: productTitle,
        actor: auth.actor,
        originalData: existingRow || { id: productId, title: productTitle },
        env,
        request,
        context,
      });
      const delStoreList = (await getSettingD1<string[]>(env.DB, 'wcg_deleted_store_products', [])) || [];
      if (!delStoreList.includes(productId)) {
        delStoreList.push(productId);
        await setSettingD1(env.DB, 'wcg_deleted_store_products', delStoreList);
      }

      // 3. Remove from wcg_admin_store_products_v4 setting
      const existingMetaList = (await getSettingD1<any[]>(env.DB, 'wcg_admin_store_products_v4', [])) || [];
      const filteredMeta = existingMetaList.filter((m) => m && m.id !== productId);
      await setSettingD1(env.DB, 'wcg_admin_store_products_v4', filteredMeta);

      await syncPublicStoreState(env, context);
      await logStoreAudit(env.DB, productId, productTitle, 'DELETE_STORE_PRODUCT', auth.actor, `Deleted store product ${productTitle} (${productId}) and all remaining stock codes.`);

      return new Response(
        JSON.stringify({
          success: true,
          action: 'delete_product',
          product_id: productId,
          message: `Deleted store product '${productTitle}' from the platform!`,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // -------------------------------------------------------------------------
    // ACTION: IMPORT_CODES / ADD_CODES (Import stock codes)
    // -------------------------------------------------------------------------
    if (action === 'import_codes' || action === 'add_codes') {
      const productId = String(body.product_id || body.sku || body.id || '').trim();
      if (!productId) {
        return new Response(
          JSON.stringify({ success: false, error: 'Missing product_id (or sku) to import codes into.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const productRow: any = await env.DB.prepare('SELECT title FROM store_products WHERE id = ? LIMIT 1').bind(productId).first();
      if (!productRow) {
        return new Response(
          JSON.stringify({ success: false, error: `Product package '${productId}' does not exist.` }),
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const incomingCodes = normalizeIncomingCodes(body.codes || body.codes_text || body.code_list);
      if (incomingCodes.length === 0) {
        return new Response(
          JSON.stringify({ success: false, error: 'Code list is empty or invalid. Please pass a string array (codes) or text string (codes_text).' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      // Fetch existing stock codes for this product to filter duplicates
      const existingCodesRes = await env.DB.prepare(`
        SELECT code_content FROM inventory_codes WHERE product_id = ?
      `).bind(productId).all();
      const existingSet = new Set((existingCodesRes.results || []).map((r: any) => String(r.code_content).trim().toUpperCase()));

      const nowIso = new Date().toISOString();
      const toInsert: string[] = [];
      let duplicateCount = 0;

      for (const c of incomingCodes) {
        if (existingSet.has(c.toUpperCase())) {
          duplicateCount++;
        } else {
          toInsert.push(c);
          existingSet.add(c.toUpperCase());
        }
      }

      let insertedCount = 0;
      const BATCH_SIZE = 50;
      for (let i = 0; i < toInsert.length; i += BATCH_SIZE) {
        const slice = toInsert.slice(i, i + BATCH_SIZE);
        const stmts: D1PreparedStatement[] = [];
        for (const codeStr of slice) {
          const itemId = `inv_${productId}_${encodeURIComponent(codeStr)}`;
          stmts.push(
            env.DB.prepare(`
              INSERT INTO inventory_codes (id, product_id, code_content, status, created_at)
              VALUES (?, ?, ?, 'AVAILABLE', ?)
              ON CONFLICT(id) DO UPDATE SET
                status = CASE WHEN inventory_codes.status = 'SOLD' THEN 'SOLD' ELSE 'AVAILABLE' END
            `).bind(itemId, productId, codeStr, nowIso)
          );
        }
        if (stmts.length > 0) {
          await env.DB.batch(stmts);
          insertedCount += stmts.length;
        }
      }

      await syncProductStockCounter(env.DB, productId);
      await syncPublicStoreState(env, context);

      // Reload updated stock count
      const updatedProduct: any = await env.DB.prepare('SELECT stock_quantity, sold_count FROM store_products WHERE id = ?').bind(productId).first();
      const newStock = Number(updatedProduct?.stock_quantity || 0);

      await logStoreAudit(
        env.DB,
        productId,
        productRow.title,
        'IMPORT_INVENTORY_CODES',
        auth.actor,
        `Imported ${insertedCount} new code(s) into '${productRow.title}'. Skipped ${duplicateCount} duplicate(s). New stock: ${newStock}.`
      );

      return new Response(
        JSON.stringify({
          success: true,
          action: 'import_codes',
          product_id: productId,
          product_title: productRow.title,
          imported_count: insertedCount,
          duplicate_ignored_count: duplicateCount,
          total_stock_now: newStock,
          message: `Imported ${insertedCount} code(s) into '${productRow.title}'! (Skipped ${duplicateCount} duplicate(s))`,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // -------------------------------------------------------------------------
    // ACTION: DELETE_CODES (Delete specific codes or bulk-delete unsold codes)
    // -------------------------------------------------------------------------
    if (action === 'delete_codes') {
      const productId = String(body.product_id || body.sku || '').trim();
      const codeIds = Array.isArray(body.code_ids) ? body.code_ids : [];
      const codes = Array.isArray(body.codes) ? body.codes : (typeof body.code === 'string' ? [body.code] : []);
      const deleteAllUnsold = Boolean(body.delete_all_unsold);

      let deletedCount = 0;

      if (deleteAllUnsold && productId) {
        const delRes: any = await env.DB.prepare(`
          DELETE FROM inventory_codes WHERE product_id = ? AND status != 'SOLD'
        `).bind(productId).run();
        deletedCount = delRes?.meta?.changes || 0;
      } else if (codeIds.length > 0) {
        await deleteInventoryCodesD1(env.DB, codeIds);
        deletedCount = codeIds.length;
      } else if (codes.length > 0) {
        const BATCH_SIZE = 50;
        for (let i = 0; i < codes.length; i += BATCH_SIZE) {
          const slice = codes.slice(i, i + BATCH_SIZE);
          const placeholders = slice.map(() => '?').join(',');
          const query = productId
            ? `DELETE FROM inventory_codes WHERE product_id = ? AND code_content IN (${placeholders}) AND status != 'SOLD'`
            : `DELETE FROM inventory_codes WHERE code_content IN (${placeholders}) AND status != 'SOLD'`;
          const bindParams = productId ? [productId, ...slice] : slice;
          const res: any = await env.DB.prepare(query).bind(...bindParams).run();
          deletedCount += res?.meta?.changes || 0;
        }
      } else {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Please provide code_ids, codes, or delete_all_unsold: true along with product_id.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      if (productId) {
        await syncProductStockCounter(env.DB, productId);
      } else {
        await syncProductStockCounter(env.DB);
      }
      await syncPublicStoreState(env, context);

      await logStoreAudit(
        env.DB,
        productId || 'MULTIPLE',
        'Store Code Vault',
        'DELETE_INVENTORY_CODES',
        auth.actor,
        `Deleted ${deletedCount} unsold code(s) from stock.`
      );

      return new Response(
        JSON.stringify({
          success: true,
          action: 'delete_codes',
          deleted_count: deletedCount,
          product_id: productId || null,
          message: `Deleted ${deletedCount} code(s) from stock!`,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // -------------------------------------------------------------------------
    // ACTION: UPDATE_CODE_STATUS (Update code status: AVAILABLE, RESERVED, SOLD)
    // -------------------------------------------------------------------------
    if (action === 'update_code_status') {
      const codeId = String(body.code_id || body.id || '').trim();
      const codeContent = String(body.code || body.code_content || '').trim();
      const newStatus = String(body.status || '').toUpperCase().trim();

      if (!['AVAILABLE', 'RESERVED', 'SOLD'].includes(newStatus)) {
        return new Response(
          JSON.stringify({ success: false, error: "Invalid new status. Only 'AVAILABLE', 'RESERVED', or 'SOLD' are accepted." }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      let targetRow: any = null;
      if (codeId) {
        targetRow = await env.DB.prepare('SELECT id, product_id, status FROM inventory_codes WHERE id = ? LIMIT 1').bind(codeId).first();
      } else if (codeContent) {
        targetRow = await env.DB.prepare('SELECT id, product_id, status FROM inventory_codes WHERE code_content = ? LIMIT 1').bind(codeContent).first();
      }

      if (!targetRow) {
        return new Response(
          JSON.stringify({ success: false, error: 'Code not found for status update.' }),
          { status: 404, headers: CORS_HEADERS }
        );
      }

      await env.DB.prepare(`
        UPDATE inventory_codes SET status = ? WHERE id = ?
      `).bind(newStatus, targetRow.id).run();

      await syncProductStockCounter(env.DB, targetRow.product_id);
      await syncPublicStoreState(env, context);

      return new Response(
        JSON.stringify({
          success: true,
          action: 'update_code_status',
          code_id: targetRow.id,
          product_id: targetRow.product_id,
          previous_status: targetRow.status,
          new_status: newStatus,
          message: `Updated code status to '${newStatus}' successfully!`,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // -------------------------------------------------------------------------
    // ACTION: ADJUST_FOMO (Adjust virtual metrics and FOMO display settings)
    // -------------------------------------------------------------------------
    if (action === 'adjust_fomo') {
      const productId = String(body.id || body.product_id || '').trim();
      if (!productId) {
        return new Response(
          JSON.stringify({ success: false, error: 'Missing product ID for FOMO adjustment.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const virtualSoldCount = body.virtual_sold_count !== undefined ? Math.max(0, Number(body.virtual_sold_count)) : undefined;
      const showSoldCount = body.show_sold_count !== undefined ? (body.show_sold_count ? 1 : 0) : undefined;
      const showStockCount = body.show_stock_count !== undefined ? Boolean(body.show_stock_count) : undefined;

      const updates: string[] = [];
      const params: any[] = [];
      if (virtualSoldCount !== undefined) {
        updates.push('virtual_sold_count = ?');
        params.push(virtualSoldCount);
      }
      if (showSoldCount !== undefined) {
        updates.push('show_sold_count = ?');
        params.push(showSoldCount);
      }
      if (updates.length > 0) {
        params.push(productId);
        await env.DB.prepare(`UPDATE store_products SET ${updates.join(', ')} WHERE id = ?`).bind(...params).run();
      }

      // Update metadata
      const existingMetaList = (await getSettingD1<any[]>(env.DB, 'wcg_admin_store_products_v4', [])) || [];
      const metaIdx = existingMetaList.findIndex((m) => m && m.id === productId);
      if (metaIdx !== -1) {
        if (virtualSoldCount !== undefined) existingMetaList[metaIdx].virtual_sold_count = virtualSoldCount;
        if (showSoldCount !== undefined) existingMetaList[metaIdx].show_sold_count = showSoldCount === 1;
        if (showStockCount !== undefined) existingMetaList[metaIdx].show_stock_count = showStockCount;
        await setSettingD1(env.DB, 'wcg_admin_store_products_v4', existingMetaList);
      }

      await syncPublicStoreState(env, context);

      return new Response(
        JSON.stringify({
          success: true,
          action: 'adjust_fomo',
          product_id: productId,
          virtual_sold_count: virtualSoldCount,
          show_sold_count: showSoldCount,
          show_stock_count: showStockCount,
          message: 'FOMO metrics updated successfully!',
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // -------------------------------------------------------------------------
    // ACTION: RECONCILE_MEMBER_BALANCE (Reconcile and normalize member wallet balance)
    // -------------------------------------------------------------------------
    if (action === 'reconcile_member_balance') {
      const clientIp =
        request.headers.get('CF-Connecting-IP') ||
        request.headers.get('X-Forwarded-For') ||
        'cloudflare-edge';
      const isSuperAdminActor =
        auth.isSuperAdminOwner === true &&
        (auth.adminRole === 'SUPER_ADMIN' || auth.adminRole === 'OWNER_MASTER');

      if (!isSuperAdminActor) {
        await logAdminAudit(env.DB, {
          actorName: auth.actor || 'Admin',
          action: 'RECONCILE_MEMBER_BALANCE_DENIED',
          targetId: String(body.member_id || body.memberId || body.userId || body.email || body.member_email || '').trim() || undefined,
          severity: 'CRITICAL',
          ipAddress: clientIp,
          details: {
            admin_role: auth.adminRole || 'API_KEY',
            key_id: auth.keyRecord?.id || null,
            attempted_balance: body.balance ?? body.wallet_balance ?? null,
          },
        });
        return new Response(
          JSON.stringify({
            success: false,
            code: 'SUPER_ADMIN_REQUIRED',
            error: 'Only SUPER_ADMIN or OWNER_MASTER may adjust member wallet balances.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }

      const email = String(body.email || body.member_email || '').trim().toLowerCase();
      const memberId = String(body.member_id || body.memberId || body.userId || '').trim();
      const newBal = Number(body.balance ?? body.wallet_balance);
      const totalSpent = body.total_spent !== undefined ? Number(body.total_spent) : undefined;

      if (!email && !memberId) {
        return new Response(
          JSON.stringify({ success: false, error: 'Missing email or member_id to reconcile.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      if (isNaN(newBal) || newBal < 0) {
        return new Response(
          JSON.stringify({ success: false, error: 'Invalid new balance.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const member = await env.DB.prepare(
        'SELECT id, username, email, balance, total_spent FROM members WHERE email = ? COLLATE NOCASE OR id = ? LIMIT 1'
      ).bind(email || memberId, memberId || email).first<any>();

      if (!member) {
        return new Response(
          JSON.stringify({ success: false, error: 'Member not found in database.' }),
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const stmts: D1PreparedStatement[] = [];
      if (totalSpent !== undefined) {
        stmts.push(env.DB.prepare('UPDATE members SET balance = ?, total_spent = ? WHERE id = ?').bind(newBal, totalSpent, member.id));
      } else {
        stmts.push(env.DB.prepare('UPDATE members SET balance = ? WHERE id = ?').bind(newBal, member.id));
      }

      // Normalize timestamps of this member's transactions to ISO 8601 UTC
      const allTxRes = await env.DB.prepare(
        'SELECT id, created_at, type, amount, balance_before, balance_after FROM wallet_transactions WHERE member_id = ?'
      ).bind(member.id).all<any>();

      for (const t of (allTxRes.results || [])) {
        const rawTime = String(t.created_at || '');
        if (rawTime && !rawTime.includes('T')) {
          const isoTime = rawTime.replace(' ', 'T') + '.000Z';
          stmts.push(env.DB.prepare('UPDATE wallet_transactions SET created_at = ? WHERE id = ?').bind(isoTime, t.id));
        }
      }

      // If specific update provided for the 2nd transaction of a 1-Core order
      if (body.update_tx_id && body.tx_balance_before !== undefined && body.tx_balance_after !== undefined) {
        stmts.push(env.DB.prepare(
          'UPDATE wallet_transactions SET balance_before = ?, balance_after = ? WHERE id = ?'
        ).bind(Number(body.tx_balance_before), Number(body.tx_balance_after), String(body.update_tx_id)));
      }

      // Write immutable audit log entry to security_logs table in D1
      const secLogId = `sec_rec_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 7)}`;
      const logDetails = JSON.stringify({
        member_id: member.id,
        email: member.email,
        previous_balance: member.balance,
        new_balance: newBal,
        total_spent: totalSpent !== undefined ? totalSpent : member.total_spent,
        reason: body.reason || 'Reconcile balance via Store Manage API'
      });
      stmts.push(env.DB.prepare(
        'INSERT INTO security_logs (id, actor_name, actor_email, action, details, ip_address, created_at) VALUES (?, ?, ?, ?, ?, ?, strftime(\'%Y-%m-%dT%H:%M:%fZ\', \'now\'))'
      ).bind(
        secLogId,
        auth.actor || 'Super Admin',
        auth.actorEmail || 'super_admin@codegame.shop',
        'RECONCILE_MEMBER_BALANCE',
        logDetails,
        clientIp
      ));

      await env.DB.batch(stmts);

      return new Response(
        JSON.stringify({
          success: true,
          action: 'reconcile_member_balance',
          member_id: member.id,
          email: member.email,
          previous_balance: member.balance,
          new_balance: newBal,
          total_spent: totalSpent !== undefined ? totalSpent : member.total_spent,
          message: 'Member wallet balance and transaction history reconciled successfully!',
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({
        success: false,
        error: `Action '${action}' is not supported. Valid actions: create_product, update_product, delete_product, import_codes, delete_codes, update_code_status, adjust_fomo, reconcile_member_balance.`,
      }),
      { status: 400, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Error processing Store API action.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
