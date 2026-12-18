import { ensureMarketplaceSchema, logAdminAudit } from '../../../../services/d1_service';
import { encryptCode, decryptCode, hashCode, maskCode } from '../../../../services/marketplace_service';
import { verifyStoreApiAccess } from '../../../../services/store_api_service';
import { syncAffiliatePriceAndStock } from '../../../../services/seller_affiliate_service';
import { evaluateDigitalWatchRules } from '../../../../services/digital_watch_service';
import { notifySellerTelegramRestockWatchers } from '../../../../services/seller_telegram_bot_service';
import { secureRandomFloat } from '../../../../services/secure_random';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// GET: List inventory codes for a product
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'ANY' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Please sign in or provide a valid API key.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const productId = params.id as string;
    const sellerId = storeAuth.seller.id;

    // Verify ownership
    const product = await env.DB
      .prepare(`
        SELECT sp.id, sp.seller_id, sp.name as product_name
        FROM seller_products sp
        WHERE sp.id = ? AND sp.seller_id = ? AND sp.deleted_at IS NULL
        LIMIT 1
      `)
      .bind(productId, sellerId)
      .first<any>();

    if (!product) {
      return new Response(
        JSON.stringify({ success: false, error: 'Product does not exist or you do not have access.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    const statusFilter = url.searchParams.get('status') || '';
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
    const limit = Math.min(200, Math.max(10, parseInt(url.searchParams.get('limit') || '50', 10)));
    const offset = (page - 1) * limit;

    let query = `
      SELECT id, status, batch_id, code_encrypted, sold_at, reported_at, created_at, updated_at
      FROM seller_codes
      WHERE product_id = ? AND deleted_at IS NULL
    `;
    const binds: any[] = [productId];

    if (statusFilter) {
      query += ` AND status = ?`;
      binds.push(statusFilter);
    }

    query += ` ORDER BY created_at DESC LIMIT ? OFFSET ?`;
    binds.push(limit, offset);

    const codesResult = await env.DB.prepare(query).bind(...binds).all<any>();

    // Count total codes
    let countQuery = `SELECT COUNT(*) as total FROM seller_codes WHERE product_id = ? AND deleted_at IS NULL`;
    const countBinds: any[] = [productId];
    if (statusFilter) {
      countQuery += ` AND status = ?`;
      countBinds.push(statusFilter);
    }
    const countResult = await env.DB.prepare(countQuery).bind(...countBinds).first<{ total: number }>();

    const getSecretKey = (env.MARKETPLACE_CODE_KEY || env.JWT_SECRET || '').trim();

    // Mask codes via maskCode (§5.2: masked display ••••••)
    const items = await Promise.all(
      (codesResult.results || []).map(async (row) => {
        let plainCode = '';
        if (getSecretKey && getSecretKey.length >= 16) {
          try {
            plainCode = await decryptCode(row.code_encrypted, getSecretKey);
          } catch {
            plainCode = 'CODE_MASKED';
          }
        } else {
          plainCode = 'CODE_MASKED';
        }
        return {
          id: row.id,
          masked_code: maskCode(plainCode),
          status: row.status,
          batch_id: row.batch_id,
          sold_at: row.sold_at,
          reported_at: row.reported_at,
          created_at: row.created_at,
        };
      })
    );

    return new Response(
      JSON.stringify({
        success: true,
        product: { id: product.id, name: product.product_name },
        codes: items,
        pagination: {
          page,
          limit,
          total: countResult?.total || 0,
          totalPages: Math.ceil((countResult?.total || 0) / limit),
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'System error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

// POST: Import codes into inventory (§5.2)
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'MANAGE_STOCK' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Please sign in or provide a valid API key.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const productId = params.id as string;
    const sellerId = storeAuth.seller.id;

    // Verify inventory import permissions
    const product = await env.DB
      .prepare(`
        SELECT sp.id, sp.seller_id, sp.name as product_name
        FROM seller_products sp
        WHERE sp.id = ? AND sp.seller_id = ? AND sp.deleted_at IS NULL
        LIMIT 1
      `)
      .bind(productId, sellerId)
      .first<any>();

    if (!product) {
      return new Response(
        JSON.stringify({ success: false, error: 'Product does not exist or you do not have permission to import stock.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const rawCodesInput = body.codes;

    let codeList: string[] = [];
    if (Array.isArray(rawCodesInput)) {
      codeList = rawCodesInput.map((c) => String(c || '').trim()).filter((c) => c.length > 0);
    } else if (typeof rawCodesInput === 'string') {
      codeList = rawCodesInput
        .split(/[\r\n,]+/)
        .map((c) => c.trim())
        .filter((c) => c.length > 0);
    }

    if (codeList.length === 0) {
      return new Response(
        JSON.stringify({ success: false, error: 'Please enter a valid list of codes.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // Limit each import batch to at most 1,000 codes
    if (codeList.length > 1000) {
      return new Response(
        JSON.stringify({ success: false, error: 'Maximum 1,000 codes per import batch.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const codeSecretKey = (env.MARKETPLACE_CODE_KEY || env.JWT_SECRET || '').trim();
    if (!codeSecretKey || codeSecretKey.length < 16) {
      return new Response(
        JSON.stringify({ success: false, error: 'Secure encryption key (MARKETPLACE_CODE_KEY or JWT_SECRET of at least 16 characters) is not configured on the server.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const batchId = `bat_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 7)}`;
    const nowIso = new Date().toISOString();

    // Prepare duplicate detection
    let addedCount = 0;
    let duplicateShopCount = 0;
    let warningFloorDuplicateCount = 0;

    // Load existing code hashes in this store
    const existingHashesRows = await env.DB
      .prepare("SELECT code_hash FROM seller_codes WHERE seller_id = ? AND deleted_at IS NULL")
      .bind(product.seller_id)
      .all<{ code_hash: string }>();

    const existingHashSet = new Set(
      (existingHashesRows.results || []).map((r) => r.code_hash).filter(Boolean)
    );

    // Set to deduplicate codes within the submitted payload
    const currentInputHashSet = new Set<string>();

    const insertStatements: D1PreparedStatement[] = [];

    for (const rawCode of codeList) {
      const codeHash = await hashCode(rawCode);

      // If duplicated in the submission or already in this store inventory -> skip automatically
      if (currentInputHashSet.has(codeHash) || existingHashSet.has(codeHash)) {
        duplicateShopCount++;
        continue;
      }

      currentInputHashSet.add(codeHash);

      // Check for cross-store duplicates (warning only)
      const floorCheck = await env.DB
        .prepare("SELECT id FROM seller_codes WHERE code_hash = ? AND seller_id != ? AND deleted_at IS NULL LIMIT 1")
        .bind(codeHash, product.seller_id)
        .first<any>();

      if (floorCheck) {
        warningFloorDuplicateCount++;
      }

      const encrypted = await encryptCode(rawCode, codeSecretKey);
      const codeId = `scd_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 9)}`;

      insertStatements.push(
        env.DB.prepare(`
          INSERT INTO seller_codes (
            id, seller_id, product_id, code_encrypted, code_hash,
            status, batch_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'IN_STOCK', ?, ?, ?)
        `).bind(
          codeId,
          product.seller_id,
          product.id,
          encrypted,
          codeHash,
          batchId,
          nowIso,
          nowIso
        )
      );

      addedCount++;
    }

    // Run batch insert if there are new codes
    if (insertStatements.length > 0) {
      // D1 allows at most 128 statements per batch; split into safe chunks
      const chunkSize = 100;
      for (let i = 0; i < insertStatements.length; i += chunkSize) {
        const chunk = insertStatements.slice(i, i + chunkSize);
        await env.DB.batch(chunk);
      }

      // Group 3: Sync stock restoration to linked affiliate listings when new codes are added
      if (addedCount > 0) {
        const totalStockRes = await env.DB
          .prepare("SELECT COUNT(*) as cnt FROM seller_codes WHERE product_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL")
          .bind(product.id)
          .first<{ cnt: number }>();
        const totalStock = Number(totalStockRes?.cnt) || 0;
        await syncAffiliatePriceAndStock(env.DB, product.id, 'STOCK_CHANGE', { newStock: totalStock });
        await evaluateDigitalWatchRules(env.DB, { productId: product.id, sellerId: product.seller_id, limit: 50 }).catch((err) =>
          console.warn('[DigitalWatch] Restock evaluate warning:', err?.message || err)
        );
        await notifySellerTelegramRestockWatchers(
          env.DB,
          env as any,
          product.seller_id,
          product.id,
          addedCount,
          new URL(request.url).origin
        ).catch((err) => console.warn('[SellerTgRestock] Notify warning:', err?.message || err));
      }
    }

    // Ghi audit log
    const actorName = storeAuth.authType === 'STORE_API_KEY' 
      ? `API_KEY:${storeAuth.keyName || 'StoreKey'}`
      : storeAuth.authType === 'THIRD_PARTY_TOKEN'
      ? `APP:${storeAuth.keyName || 'AppToken'}`
      : (storeAuth.member?.username || storeAuth.seller?.name || 'Seller');
    const actorEmail = storeAuth.member?.email || (storeAuth.seller?.slug ? `${storeAuth.seller.slug}@store.local` : 'seller@store.local');

    await logAdminAudit(env.DB, {
      actorName,
      actorEmail,
      action: 'SELLER_RESTOCK_CODES',
      targetId: product.id,
      details: {
        product_name: product.product_name,
        batch_id: batchId,
        added_count: addedCount,
        duplicate_shop_count: duplicateShopCount,
        warning_floor_duplicate_count: warningFloorDuplicateCount,
      },
    });

    return new Response(
      JSON.stringify({
        success: true,
        message: `Successfully imported ${addedCount} code(s) into inventory. Automatically skipped ${duplicateShopCount} duplicate(s).`,
        added_count: addedCount,
        duplicate_count: duplicateShopCount,
        warning_floor_duplicate_count: warningFloorDuplicateCount,
        batch_id: batchId,
      }),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'System error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
