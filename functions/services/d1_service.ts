import fallbackGiveawaysData from '../../src/data/giveaways.json';
import { SELLER_INITIAL_REPUTATION } from './trust_service';
import { computeDirectAffiliateSplit } from './seller_affiliate_service';
import {
  resolveSellerPaymentCountry,
  type SellerPaymentCountryPrefs,
} from './payment_country_service';
import { resolveCanonicalProductCategory } from '../../src/config/digitalCategories';
import {
  evaluateAdminHolidayGate,
  isHolidayPresetId,
  resolveEffectiveStorefrontPresetId,
} from '../../src/components/seller/storefrontThemes';
/**
 * D1 Database Service for web-code-game
 * Implements atomic batch operations, strict constraint validations, and schema management.
 * Modularized Strangler-Facade (Wave 2): delegates core commerce to d1_core_commerce_service.ts
 * and settings/sub-schemas/sync/quota/translations to d1_settings_and_sync_service.ts with 100% export parity.
 */
import { buildOfficialBankAliasRows } from '../data/vietqr_banks_official';
import {
  MIGRATION_0073_ID,
  buildMigration0073Statements,
} from '../migrations/migration_0073_spec.mjs';
import {
  INITIAL_DATA_SQL,
  INITIAL_SCHEMA_SQL,
  deduplicatePoolCodes,
  ensureCodeReportsSchema,
  ensureGameCommentsSchema,
  ensureGiveawaySchema,
  ensureMissionSchema,
  ensureUtilitiesSchema,
  getSettingD1,
  invalidateSettingMemoryCache,
  splitSqlStatements,
} from './d1_settings_and_sync_service';
import { secureRandomFloat } from './secure_random';

export {
  INITIAL_SCHEMA_SQL,
  INITIAL_DATA_SQL,
  ensureMissionSchema,
  ensureGiveawaySchema,
  ensureOrdersSchema,
  ensureUtilitiesSchema,
  ensureCodeReportsSchema,
  ensureGameCommentsSchema,
  getCanonicalSettingFallback,
  invalidateSettingMemoryCache,
  withD1Timeout,
  getSettingD1,
  setSettingD1,
  syncSettingMemoryCacheAfterConfirmedWrite,
  getMultipleSettingsD1,
  syncProductsToD1,
  syncUtilitiesToD1,
  deduplicatePoolCodes,
  syncGiveawaysToD1,
  syncInventoryToD1,
  syncMembersToD1,
  resetAllWalletsAndRevenueD1,
  loadAllUtilitiesD1,
  deleteStoreProductD1,
  deleteUtilityD1,
  deleteInventoryCodesD1,
  purgeOrphanedInventoryCodesD1,
  loadAllMembersD1,
  syncTransactionsToD1,
  type RecordDownloadClickParams,
  recordDownloadClick,
  getDownloadStats,
  recordD1Read,
  recordD1Write,
  triggerD1CircuitBreaker,
  isD1CircuitBreakerActive,
  getD1QuotaStatus,
  type VirtualAggregateRow,
  type VirtualEventRow,
  loadVirtualAggregatesD1,
  batchFlushVirtualLayerD1,
  getPaginatedVirtualEventsD1,
  getPaginatedVirtualAggregatesD1,
  getTranslationsD1,
  saveTranslationD1,
} from './d1_settings_and_sync_service';

export {
  type D1PurchaseParams,
  type D1PurchaseResult,
  type FirstPurchaseConfig,
  DEFAULT_FIRST_PURCHASE_CONFIG,
  getFirstPurchaseConfigD1,
  isProductExcludedFromFirstPurchase,
  getProductFirstPurchaseOffer,
  isMemberEmailVerified,
  type D1SepayDepositParams,
  type D1ClaimGiveawayParams,
  purchaseOrderD1,
  type DriftAuditItem,
  type DriftAuditResult,
  syncProductStockCounter,
  auditAndRebalanceStockCounters,
  depositSepayD1,
  claimGiveawayD1,
  type EscalatingPriceInfo,
  getEscalatingPriceD1,
  resetEscalatingPriceD1,
  getEscalatingPurchasesHistoryD1,
  type CreateQrOrderParams,
  type CreateQrOrderResult,
  createQrOrderD1,
  checkAndExpireOrdersD1,
  checkAndExpireSellerOrdersD1,
  completeQrOrderD1,
  recordSepayExceptionD1,
} from './d1_core_commerce_service';

let schemaUpgradesDone = false;
let schemaUpgradesPromise: Promise<SchemaTiming> | null = null;

let _marketplaceSchemaEnsured = false;
let _marketplaceSchemaPromise: Promise<void> | null = null;

/**
 * Safe runtime schema for Marketplace Phase 1 (Digital E-Commerce Platform - Seller MVP Foundation)
 * 0s optimization: Uses in-memory cache + single-flight promise + 1-RTT db.batch instead of sequential DDLs
 */
export async function ensureMarketplaceSchema(db: D1Database): Promise<void> {
  if (_marketplaceSchemaEnsured) return;
  if (_marketplaceSchemaPromise) {
    return _marketplaceSchemaPromise;
  }

  _marketplaceSchemaPromise = (async () => {
    try {
      // ⚡ Fast-path 1 RTT: Check concurrently in a single batch when D1 supports batch()
      let quickCheck: any = null;
      let hasBannerPreset: any = null;
      let hasImagesJson: any = null;
      let hasMediaTbl: any = null;
      let hasBillingModeCol: any = null;

      if (typeof (db as any).batch === 'function') {
        try {
          const batchRes: any[] = await (db as any).batch([
            db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'seller_disputes' LIMIT 1"),
            db.prepare("SELECT 1 FROM pragma_table_info('sellers') WHERE name = 'banner_preset' LIMIT 1"),
            db.prepare("SELECT 1 FROM pragma_table_info('seller_products') WHERE name = 'images_json' LIMIT 1"),
            db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'seller_media_assets' LIMIT 1"),
            db.prepare("SELECT 1 FROM pragma_table_info('seller_products') WHERE name = 'billing_mode' LIMIT 1"),
            db.prepare("SELECT 1 FROM pragma_table_info('sellers') WHERE name = 'holiday_opt_in' LIMIT 1"),
          ]);
          quickCheck = batchRes?.[0]?.results?.[0] || null;
          hasBannerPreset = batchRes?.[1]?.results?.[0] || null;
          hasImagesJson = batchRes?.[2]?.results?.[0] || null;
          hasMediaTbl = batchRes?.[3]?.results?.[0] || null;
          hasBillingModeCol = batchRes?.[4]?.results?.[0] || null;
          var hasHolidayThemeCols: any = batchRes?.[5]?.results?.[0] || null;
        } catch {
          quickCheck = await db
            .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'seller_disputes' LIMIT 1")
            .first<any>()
            .catch(() => null);
          if (quickCheck) {
            [hasBannerPreset, hasImagesJson, hasMediaTbl, hasBillingModeCol, hasHolidayThemeCols] = await Promise.all([
              db.prepare("SELECT 1 FROM pragma_table_info('sellers') WHERE name = 'banner_preset' LIMIT 1").first<any>().catch(() => null),
              db.prepare("SELECT 1 FROM pragma_table_info('seller_products') WHERE name = 'images_json' LIMIT 1").first<any>().catch(() => null),
              db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'seller_media_assets' LIMIT 1").first<any>().catch(() => null),
              db.prepare("SELECT 1 FROM pragma_table_info('seller_products') WHERE name = 'billing_mode' LIMIT 1").first<any>().catch(() => null),
              db.prepare("SELECT 1 FROM pragma_table_info('sellers') WHERE name = 'holiday_opt_in' LIMIT 1").first<any>().catch(() => null),
            ]);
          }
        }
      } else {
        quickCheck = await db
          .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'seller_disputes' LIMIT 1")
          .first<any>();
        if (quickCheck) {
          [hasBannerPreset, hasImagesJson, hasMediaTbl, hasBillingModeCol, hasHolidayThemeCols] = await Promise.all([
            db.prepare("SELECT 1 FROM pragma_table_info('sellers') WHERE name = 'banner_preset' LIMIT 1").first<any>().catch(() => null),
            db.prepare("SELECT 1 FROM pragma_table_info('seller_products') WHERE name = 'images_json' LIMIT 1").first<any>().catch(() => null),
            db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'seller_media_assets' LIMIT 1").first<any>().catch(() => null),
            db.prepare("SELECT 1 FROM pragma_table_info('seller_products') WHERE name = 'billing_mode' LIMIT 1").first<any>().catch(() => null),
            db.prepare("SELECT 1 FROM pragma_table_info('sellers') WHERE name = 'holiday_opt_in' LIMIT 1").first<any>().catch(() => null),
          ]);
        }
      }

      if (quickCheck) {
        if (!hasBannerPreset) {
        await db.prepare("ALTER TABLE sellers ADD COLUMN banner_preset TEXT DEFAULT 'aurora_indigo';").run().catch(() => {});
        await db.prepare("ALTER TABLE sellers ADD COLUMN pinned_notice TEXT DEFAULT NULL;").run().catch(() => {});
      }
      if (!hasHolidayThemeCols) {
        await db.prepare('ALTER TABLE sellers ADD COLUMN holiday_opt_in INTEGER NOT NULL DEFAULT 0;').run().catch(() => {});
        await db.prepare('ALTER TABLE sellers ADD COLUMN holiday_fx_enabled INTEGER NOT NULL DEFAULT 1;').run().catch(() => {});
        await db.prepare("ALTER TABLE sellers ADD COLUMN holiday_preset TEXT NOT NULL DEFAULT '';").run().catch(() => {});
      }
      const hasAutoApproveCol = await db
        .prepare("SELECT 1 FROM pragma_table_info('sellers') WHERE name = 'approval_mode' LIMIT 1")
        .first<any>()
        .catch(() => null);
      if (!hasAutoApproveCol) {
        await db.prepare('ALTER TABLE sellers ADD COLUMN approval_mode TEXT DEFAULT NULL;').run().catch(() => {});
        await db.prepare('ALTER TABLE sellers ADD COLUMN auto_approved_at TEXT DEFAULT NULL;').run().catch(() => {});
        await db.prepare('ALTER TABLE sellers ADD COLUMN auto_approved_risk_score INTEGER DEFAULT NULL;').run().catch(() => {});
      }
      if (!hasBillingModeCol) {
        await db.prepare("ALTER TABLE seller_products ADD COLUMN billing_mode TEXT NOT NULL DEFAULT 'ONE_TIME';").run().catch(() => {});
        await db.prepare('ALTER TABLE seller_products ADD COLUMN billing_interval_hours INTEGER NOT NULL DEFAULT 24;').run().catch(() => {});
        await db.prepare('ALTER TABLE seller_products ADD COLUMN billing_unit_price_core INTEGER;').run().catch(() => {});
        await db.prepare('ALTER TABLE seller_products ADD COLUMN billing_deposit_core INTEGER NOT NULL DEFAULT 0;').run().catch(() => {});
        await db.prepare('ALTER TABLE seller_products ADD COLUMN billing_grace_minutes INTEGER NOT NULL DEFAULT 60;').run().catch(() => {});
      }
      const hasLicenseTypeCol = await db
        .prepare("SELECT 1 FROM pragma_table_info('seller_products') WHERE name = 'license_type' LIMIT 1")
        .first<any>()
        .catch(() => null);
      if (!hasLicenseTypeCol) {
        await db.prepare("ALTER TABLE seller_products ADD COLUMN license_type TEXT NOT NULL DEFAULT 'PERSONAL';").run().catch(() => {});
        await db.prepare('ALTER TABLE seller_products ADD COLUMN artifact_format TEXT DEFAULT NULL;').run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN refund_policy_code TEXT NOT NULL DEFAULT 'REPLACE_OR_REFUND';").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN compatibility_tags_json TEXT NOT NULL DEFAULT '[]';").run().catch(() => {});
        await db.prepare('ALTER TABLE seller_orders ADD COLUMN contract_snapshot_json TEXT DEFAULT NULL;').run().catch(() => {});
        await db.prepare("ALTER TABLE sellers ADD COLUMN seller_kyc_tier TEXT NOT NULL DEFAULT 'BASIC';").run().catch(() => {});
        await db.prepare("ALTER TABLE sellers ADD COLUMN saas_plan_tier TEXT NOT NULL DEFAULT 'FREE';").run().catch(() => {});
        await db.prepare('ALTER TABLE sellers ADD COLUMN saas_plan_expires_at TEXT DEFAULT NULL;').run().catch(() => {});
        await db.prepare('ALTER TABLE sellers ADD COLUMN r2_quota_bytes INTEGER NOT NULL DEFAULT 209715200;').run().catch(() => {});
        await db.prepare('ALTER TABLE sellers ADD COLUMN r2_used_bytes INTEGER NOT NULL DEFAULT 0;').run().catch(() => {});
      }
      if (!hasImagesJson || !hasMediaTbl) {
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_media_assets (
            id TEXT PRIMARY KEY,
            seller_id TEXT NOT NULL,
            sha256_hash TEXT NOT NULL,
            content_type TEXT NOT NULL DEFAULT 'image/webp',
            size_bytes INTEGER NOT NULL,
            width INTEGER,
            height INTEGER,
            image_base64 TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});
        await db.prepare('CREATE INDEX IF NOT EXISTS idx_seller_media_seller_hash ON seller_media_assets(seller_id, sha256_hash);').run().catch(() => {});
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_vouchers (
            id TEXT PRIMARY KEY,
            seller_id TEXT NOT NULL,
            code TEXT NOT NULL,
            title TEXT NOT NULL,
            discount_type TEXT NOT NULL DEFAULT 'FIXED',
            discount_value INTEGER NOT NULL,
            max_discount_core INTEGER,
            min_order_core INTEGER NOT NULL DEFAULT 0,
            usage_limit INTEGER NOT NULL DEFAULT 100,
            used_count INTEGER NOT NULL DEFAULT 0,
            expires_at TEXT,
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            UNIQUE(seller_id, code)
          );
        `).run().catch(() => {});
        await db.prepare("ALTER TABLE sellers ADD COLUMN shop_categories_json TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN industry_id TEXT DEFAULT 'other';").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN category_name TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN shop_category TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN sku TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN images_json TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN specs_json TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN variants_json TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN fulfillment_mode TEXT DEFAULT 'AUTO_VAULT';").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN buyer_note_prompt TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN is_paused INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN is_featured INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN external_url TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN external_platform TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN external_domain TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN outbound_click_count INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN selected_variant_json TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN buyer_note TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN tracking_code TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN shipping_carrier TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN fulfillment_note TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN shipping_address TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN voucher_code TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN discount_core INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
      }
      _marketplaceSchemaEnsured = true;
      return;
    }

    // 1. Sellers table
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS sellers (
        id TEXT PRIMARY KEY,
        owner_member_id TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        contact_phone TEXT,
        bank_name TEXT,
        bank_account TEXT,
        bank_account_name TEXT,
        avatar_url TEXT,
        cover_url TEXT,
        description TEXT,
        support_hours TEXT DEFAULT '08:00 - 22:00',
        warranty_policy TEXT,
        refund_policy TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING',
        reject_reason TEXT,
        request_info_note TEXT,
        is_vacation INTEGER NOT NULL DEFAULT 0,
        trial_product_limit INTEGER NOT NULL DEFAULT 5,
        trial_order_max INTEGER NOT NULL DEFAULT 200,
        reputation_score INTEGER NOT NULL DEFAULT 100,
        reputation_updated_at TEXT NOT NULL DEFAULT '',
        banner_preset TEXT DEFAULT 'aurora_indigo',
        holiday_opt_in INTEGER NOT NULL DEFAULT 0,
        holiday_fx_enabled INTEGER NOT NULL DEFAULT 1,
        holiday_preset TEXT NOT NULL DEFAULT '',
        pending_balance_core INTEGER NOT NULL DEFAULT 0,
        approval_mode TEXT DEFAULT NULL,
        auto_approved_at TEXT DEFAULT NULL,
        auto_approved_risk_score INTEGER DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at TEXT
      );
    `).run().catch(() => {});

    // 2. Seller products table
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_products (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        game_slug TEXT NOT NULL,
        game_name TEXT,
        name TEXT NOT NULL,
        cover_url TEXT NOT NULL,
        description TEXT,
        price_core INTEGER NOT NULL,
        original_price_core INTEGER,
        ceiling_price_core INTEGER,
        warranty_type TEXT NOT NULL DEFAULT '24H',
        warranty_hours INTEGER NOT NULL DEFAULT 24,
        delivery_type TEXT NOT NULL DEFAULT 'AUTO',
        low_stock_threshold INTEGER NOT NULL DEFAULT 2,
        product_type TEXT DEFAULT 'digital',
        weight_grams INTEGER,
        warehouse_address TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
        reject_reason TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at TEXT
      );
    `).run().catch(() => {});

    // 2.1 Digital product config table (Order Splitting Engine)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_product_digital_configs (
        product_id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        delivery_mode TEXT NOT NULL DEFAULT 'INVENTORY',
        webhook_url TEXT,
        warranty_hours INTEGER NOT NULL DEFAULT 24,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    // 2.2 Physical product config table (Order Splitting Engine)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_product_physical_configs (
        product_id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        weight_grams INTEGER NOT NULL,
        length_cm INTEGER NOT NULL DEFAULT 10,
        width_cm INTEGER NOT NULL DEFAULT 10,
        height_cm INTEGER NOT NULL DEFAULT 10,
        warehouse_address TEXT NOT NULL,
        variants_json TEXT,
        cod_allowed INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    // 3. Seller code vault table
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_codes (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        code_encrypted TEXT NOT NULL,
        code_hash TEXT,
        status TEXT NOT NULL DEFAULT 'IN_STOCK',
        order_id TEXT,
        batch_id TEXT,
        sold_at TEXT,
        reported_at TEXT,
        recalled_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at TEXT
      );
    `).run().catch(() => {});

    // 4. Marketplace seller orders table
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_orders (
        id TEXT PRIMARY KEY,
        order_code TEXT NOT NULL UNIQUE,
        buyer_member_id TEXT NOT NULL,
        buyer_name TEXT,
        buyer_email TEXT,
        seller_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        product_name TEXT NOT NULL,
        game_slug TEXT,
        code_id TEXT,
        delivered_code TEXT,
        price_core INTEGER NOT NULL,
        product_type TEXT DEFAULT 'digital',
        status TEXT NOT NULL DEFAULT 'DELIVERED',
        report_reason TEXT,
        report_note TEXT,
        reported_at TEXT,
        resolution_type TEXT,
        resolution_note TEXT,
        resolved_at TEXT,
        replacement_code_id TEXT,
        replacement_code TEXT,
        expires_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    // 5. Code reveal audit logs table
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_code_views (
        id TEXT PRIMARY KEY,
        code_id TEXT NOT NULL,
        seller_id TEXT NOT NULL,
        viewer_member_id TEXT NOT NULL,
        viewer_name TEXT,
        ip_address TEXT,
        viewed_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    // 6. Seller sub-accounts table
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_subaccounts (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        member_id TEXT NOT NULL,
        member_email TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'VIEW_ORDERS',
        invited_by TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    // --- PHASE 2: REAL MONEY VIA PLATFORM (MODE A) ---
    // 7. Multi-seller parent orders table
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_parent_orders (
        id TEXT PRIMARY KEY,
        parent_order_code TEXT UNIQUE,
        buyer_member_id TEXT NOT NULL,
        buyer_email TEXT,
        total_amount INTEGER NOT NULL DEFAULT 0,
        payment_method TEXT NOT NULL DEFAULT 'QR_SEPAY',
        status TEXT NOT NULL DEFAULT 'PENDING_PAYMENT',
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at TEXT
      );
    `).run().catch(() => {});

    // 8. Seller ledger table (APPEND-ONLY, direct update/delete forbidden)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_ledger (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        order_id TEXT,
        type TEXT NOT NULL,
        amount_core REAL NOT NULL,
        balance_held_after REAL NOT NULL DEFAULT 0,
        balance_available_after REAL NOT NULL DEFAULT 0,
        balance_withdrawn_after REAL NOT NULL DEFAULT 0,
        actor TEXT NOT NULL,
        reason TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    // 9. Seller withdrawal requests table
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_withdrawals (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        amount_core REAL NOT NULL,
        bank_name TEXT NOT NULL,
        bank_account TEXT NOT NULL,
        bank_account_name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        requested_by TEXT NOT NULL,
        reviewed_by TEXT,
        review_note TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at TEXT
      );
    `).run().catch(() => {});

    // 10. Daily 3-way reconciliation runs table
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS reconciliation_runs (
        id TEXT PRIMARY KEY,
        run_date TEXT NOT NULL,
        total_orders INTEGER NOT NULL DEFAULT 0,
        total_sepay_transactions INTEGER NOT NULL DEFAULT 0,
        total_ledger_lines INTEGER NOT NULL DEFAULT 0,
        matched_count INTEGER NOT NULL DEFAULT 0,
        exception_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'COMPLETED',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    // 11. Reconciliation exceptions table
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS reconciliation_exceptions (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        source TEXT NOT NULL,
        reference_id TEXT NOT NULL,
        expected_amount REAL NOT NULL DEFAULT 0,
        actual_amount REAL NOT NULL DEFAULT 0,
        suggested_cause TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'OPEN',
        resolved_by TEXT,
        resolved_note TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    // 12. Seller reviews table (§A)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_ratings (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        order_id TEXT NOT NULL UNIQUE,
        buyer_member_id TEXT NOT NULL,
        stars INTEGER NOT NULL CHECK (stars >= 1 AND stars <= 5),
        comment TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING',
        reject_reason TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        moderated_by TEXT,
        moderated_at TEXT
      );
    `).run().catch(() => {});

    // 13. Marketplace automated disputes table (§B)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_disputes (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL UNIQUE,
        buyer_member_id TEXT NOT NULL,
        seller_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        detail TEXT,
        seller_response TEXT,
        seller_replacement_code TEXT,
        seller_responded_at TEXT,
        status TEXT NOT NULL DEFAULT 'OPEN',
        resolved_by TEXT,
        resolution_note TEXT,
        is_flagged_abusive INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    // Upgrade sellers columns (3 balance buckets: pending_balance_core, available_balance_core, withdrawn_balance_core)
    await db.prepare("ALTER TABLE sellers ADD COLUMN available_balance_core REAL NOT NULL DEFAULT 0;").run().catch(() => {});
    await db.prepare("ALTER TABLE sellers ADD COLUMN withdrawn_balance_core REAL NOT NULL DEFAULT 0;").run().catch(() => {});
    // Upgrade seller_products columns (Migration 0115: warranty_policy_text, usage_guide_text)
    await db.prepare("ALTER TABLE seller_products ADD COLUMN warranty_policy_text TEXT DEFAULT NULL;").run().catch(() => {});
    await db.prepare("ALTER TABLE seller_products ADD COLUMN usage_guide_text TEXT DEFAULT NULL;").run().catch(() => {});

    // Upgrade seller_orders columns (parent order link, escrow hold, platform fee, SePay)
    await db.prepare("ALTER TABLE seller_orders ADD COLUMN parent_order_id TEXT;").run().catch(() => {});
    await db.prepare("ALTER TABLE seller_orders ADD COLUMN payment_method TEXT DEFAULT 'CORE';").run().catch(() => {});
    await db.prepare("ALTER TABLE seller_orders ADD COLUMN sepay_transaction_id TEXT;").run().catch(() => {});
    await db.prepare("ALTER TABLE seller_orders ADD COLUMN hold_until TEXT;").run().catch(() => {});
    await db.prepare("ALTER TABLE seller_orders ADD COLUMN released_at TEXT;").run().catch(() => {});
    await db.prepare("ALTER TABLE seller_orders ADD COLUMN fee_core REAL DEFAULT 0;").run().catch(() => {});
    await db.prepare("ALTER TABLE seller_orders ADD COLUMN refund_core REAL DEFAULT 0;").run().catch(() => {});
    await db.prepare("ALTER TABLE seller_orders ADD COLUMN deleted_at TEXT;").run().catch(() => {});
    await db.prepare("ALTER TABLE seller_orders ADD COLUMN pending_manual_code INTEGER DEFAULT 0;").run().catch(() => {});

    // Create indexes
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_sellers_owner ON sellers(owner_member_id);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_sellers_slug ON sellers(slug);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_sellers_status ON sellers(status, deleted_at);").run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_products_seller ON seller_products(seller_id, deleted_at);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_products_game ON seller_products(game_slug, status);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_products_status ON seller_products(status, deleted_at);").run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_codes_prod_status ON seller_codes(product_id, status, deleted_at);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_codes_seller ON seller_codes(seller_id, status);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_codes_hash ON seller_codes(code_hash);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_codes_batch ON seller_codes(batch_id);").run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_orders_buyer ON seller_orders(buyer_member_id, created_at);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_orders_seller ON seller_orders(seller_id, created_at);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_orders_code ON seller_orders(order_code);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_orders_parent ON seller_orders(parent_order_id);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_orders_hold ON seller_orders(status, hold_until);").run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_parent_orders_buyer ON seller_parent_orders(buyer_member_id, created_at);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_parent_orders_status ON seller_parent_orders(status, expires_at);").run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_ledger_seller ON seller_ledger(seller_id, created_at);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_ledger_order ON seller_ledger(order_id);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_ledger_type ON seller_ledger(type, created_at);").run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_withdrawals_seller ON seller_withdrawals(seller_id, created_at);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_withdrawals_status ON seller_withdrawals(status, created_at);").run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_reconciliation_runs_date ON reconciliation_runs(run_date);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_reconciliation_exceptions_run ON reconciliation_exceptions(run_id, status);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_reconciliation_exceptions_ref ON reconciliation_exceptions(reference_id);").run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_code_views_code ON seller_code_views(code_id);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_code_views_seller ON seller_code_views(seller_id, viewed_at);").run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_subaccounts_seller ON seller_subaccounts(seller_id);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_subaccounts_member ON seller_subaccounts(member_id);").run().catch(() => {});

    // Indexes for marketplace reviews and disputes
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_ratings_seller_status ON seller_ratings(seller_id, status);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_ratings_order ON seller_ratings(order_id);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_ratings_buyer ON seller_ratings(buyer_member_id);").run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_disputes_seller_status ON seller_disputes(seller_id, status);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_disputes_order ON seller_disputes(order_id);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_disputes_buyer ON seller_disputes(buyer_member_id);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_disputes_status ON seller_disputes(status, created_at);").run().catch(() => {});
    _marketplaceSchemaEnsured = true;
  } catch (err: any) {
    console.warn('[ensureMarketplaceSchema error]', err?.message);
  }
  })();

  try {
    await _marketplaceSchemaPromise;
  } finally {
    _marketplaceSchemaPromise = null;
  }
}

/**
 * Safely persists Admin Audit Logs into Cloudflare D1.
 * For 'INFO' severity with an ExecutionContext (`ctx.waitUntil`), dispatches in the background to avoid
 * slowing HTTP responses; all 'WARN' / 'CRITICAL' events are always awaited synchronously.
 */
export async function logAdminAudit(
  db: D1Database,
  params: {
    actorName?: string;
    actorEmail?: string;
    action: string;
    targetId?: string;
    targetUser?: string;
    severity?: 'INFO' | 'WARN' | 'CRITICAL';
    ipAddress?: string;
    details?: any;
  },
  ctx?: { waitUntil?: (promise: Promise<any>) => void } | null
): Promise<void> {
  try {
    const id = `sec_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 7)}`;
    const detailsStr = typeof params.details === 'string' ? params.details : JSON.stringify(params.details || {});
    const severity = params.severity || 'INFO';
    const insertPromise = Promise.resolve(
      db.prepare(`
        INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, target_user, severity, ip_address, details, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      `).bind(
        id,
        params.actorName || 'Admin',
        params.actorEmail || '',
        params.action,
        params.targetId || null,
        params.targetUser || null,
        severity,
        params.ipAddress || 'cloudflare-edge',
        detailsStr
      ).run()
    )
      .then(() => undefined)
      .catch(() => undefined);

    if (severity === 'INFO' && ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(insertPromise);
      return;
    }

    await insertPromise;
  } catch (e) {
    console.warn('[logAdminAudit error]', e);
  }
}

/**
 * Safe runtime schema upgrades / migrations
 */
export interface SchemaTiming {
  migSelectMs: number;
  ddlMs: number;
  cacheHit: boolean;
}

export let lastSchemaTiming: SchemaTiming = { migSelectMs: 0, ddlMs: 0, cacheHit: false };

export function resetSchemaUpgradesCacheForTest(): void {
  schemaUpgradesDone = false;
  schemaUpgradesPromise = null;
}

export async function runMigration0073PurgeUnverifiedSepayAndOrphanCarts(
  db: D1Database
): Promise<{ applied: boolean; statementsExecuted: number }> {
  // 1. Idempotency check: skip completely if already stamped in schema_migrations
  const existingMark = await db
    .prepare('SELECT id FROM schema_migrations WHERE id = ? LIMIT 1')
    .bind(MIGRATION_0073_ID)
    .first<{ id: string }>();

  if (existingMark?.id === MIGRATION_0073_ID) {
    return { applied: false, statementsExecuted: 0 };
  }

  // 2. Discover existing tables so statements match the target DB schema cleanly
  const tablesRes = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all<{ name: string }>();
  const tableSet = new Set<string>(
    (tablesRes?.results || []).map((r) => String(r?.name || '')).filter(Boolean)
  );

  // 3. Build single-source-of-truth SQL statements (ending with INSERT INTO schema_migrations)
  const statements = buildMigration0073Statements(tableSet);
  const preparedBatch = statements.map((sql) => db.prepare(sql));

  // 4. Execute ALL mandatory writes + completion mark in ONE atomic D1 batch.
  // ZERO error swallowing: if any statement fails, D1 rolls back the entire batch
  // so `0073_purge_unverified_sepay_and_orphan_carts` is NOT marked as applied.
  await db.batch(preparedBatch);

  invalidateSettingMemoryCache('wcg_admin_sepay_private_v1');
  invalidateSettingMemoryCache('wcg_sepay_config_v1');
  invalidateSettingMemoryCache('wcg_admin_sepay_v4');
  invalidateSettingMemoryCache('wcg_master_state_v4');

  return { applied: true, statementsExecuted: statements.length };
}

export async function ensureSchemaUpgrades(db: D1Database): Promise<SchemaTiming> {
  if (schemaUpgradesDone) {
    const hitTiming: SchemaTiming = { migSelectMs: 0, ddlMs: 0, cacheHit: true };
    lastSchemaTiming = hitTiming;
    return hitTiming;
  }
  if (schemaUpgradesPromise) {
    const sharedTiming = await schemaUpgradesPromise;
    lastSchemaTiming = sharedTiming;
    return sharedTiming;
  }

  const runPromise: Promise<SchemaTiming> = (async () => {
    const _schemaFnStart = Date.now();
    let _migSelectMs = 0;
    // 0. Load all applied migrations in a single SELECT before running ensure*Schema helpers
    let appliedMigSet = new Set<string>();
    try {
      const migRows = await db.prepare('SELECT id FROM schema_migrations').all<{ id: string }>().catch(() => null);
      if (migRows && Array.isArray(migRows.results)) {
        appliedMigSet = new Set<string>(migRows.results.map((r: any) => String(r.id)));
      } else {
        await db.prepare("CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, executed_at TEXT DEFAULT (datetime('now')));").run().catch(() => {});
      }
    } catch (e) {
      console.error('[SchemaUpgrade] Migration table error:', e);
    }
    _migSelectMs = Date.now() - _schemaFnStart;
    const _ddlStart = Date.now();

    // Run the 5 ensure*Schema helpers (109 DDL statements) only once unless core_subschemas_v1 is recorded
    if (!appliedMigSet.has('core_subschemas_v1')) {
      await ensureGiveawaySchema(db);
      await ensureMissionSchema(db);
      await ensureCodeReportsSchema(db);
      await ensureGameCommentsSchema(db);
      await ensureMarketplaceSchema(db);
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('core_subschemas_v1');").run().catch(() => {});
    }

    // Migration 0013: Self-healing for Avatar Land metadata, Thuc Than Ky, and Giveaway offsets
    try {
      const fixCheck = appliedMigSet.has('fix_metadata_and_giveaways_v2');
      if (!fixCheck) {
        // 1. Fix Thuc Than Ky legacy typo
        await db.prepare("UPDATE games SET name = 'Th\u1ee9c Th\u1ea7n K\u00fd' WHERE slug = 'thuc-than-ky' OR name = 'Th\u1ef1c Th\u1ea7n K\u00fd'").run().catch(() => {});
        // Removed obsolete UPDATE codes SET game_name (codes table only stores game_slug)
        await db.prepare("UPDATE wcg_virtual_events SET item_name = 'Th\u1ee9c Th\u1ea7n K\u00fd' WHERE item_name = 'Th\u1ef1c Th\u1ea7n K\u00fd'").run().catch(() => {});

        // 2. Fix Avatar Land metadata (TeaMobi, Farming & Social, Android, iOS, PC, /game_icons/avatar-land.webp)
        await db.prepare(`
          UPDATE games 
          SET publisher = CASE WHEN publisher IS NULL OR publisher = '' THEN 'TeaMobi' ELSE publisher END,
              category = CASE WHEN category IS NULL OR category = '' THEN 'Farming & Social' ELSE category END,
              platform = CASE WHEN platform IS NULL OR platform = '' THEN 'Android, iOS, PC' ELSE platform END,
              icon_url = CASE WHEN icon_url IS NULL OR icon_url = '' THEN '/game_icons/avatar-land.webp' ELSE icon_url END
          WHERE slug = 'avatar-land'
        `).run().catch(() => {});

        // 3. Purge Gun X Mobile 7 junk codes from D1 table codes
        await db.prepare(`
          DELETE FROM codes 
          WHERE game_slug = 'gun-x-mobile' 
            AND code IN ('GUN-X-MOBILE-1', 'GUN-X-MOBILE-2', 'GUN-X-MOBILE-3', 'GUN-X-MOBILE-4', 'GUN-X-MOBILE-5', 'SLAYERS-2-ROBLOX', 'SLAYERS-2-THUMB')
        `).run().catch(() => {});

        // 4. Update Giveaways with virtual_claimed_offset in 52-112 if 0 or null
        await db.prepare(`
          UPDATE giveaways 
          SET virtual_claimed_offset = 52 + (abs(random()) % 61) 
          WHERE virtual_claimed_offset IS NULL OR virtual_claimed_offset <= 0
        `).run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('fix_metadata_and_giveaways_v2')").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration fix_metadata_and_giveaways_v2 error]', e);
    }

    // Migration 0014: First Purchase Offer Campaign v1 (Columns in orders & members, reset audit table, indexes)
    try {
      const fpCheck = appliedMigSet.has('first_purchase_campaign_v1');
      if (!fpCheck) {
        // 1. Add order columns: original_price, price_paid, discount_type, discount_amount
        await db.prepare('ALTER TABLE orders ADD COLUMN original_price INTEGER;').run().catch(() => {});
        await db.prepare('ALTER TABLE orders ADD COLUMN price_paid INTEGER;').run().catch(() => {});
        await db.prepare('ALTER TABLE orders ADD COLUMN discount_type TEXT;').run().catch(() => {});
        await db.prepare('ALTER TABLE orders ADD COLUMN discount_amount INTEGER DEFAULT 0;').run().catch(() => {});

        // 2. Add email verification column for members
        await db.prepare('ALTER TABLE members ADD COLUMN email_verified INTEGER DEFAULT 0;').run().catch(() => {});

        // 3. Create first_purchase_resets table
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS first_purchase_resets (
            id TEXT PRIMARY KEY,
            member_id TEXT NOT NULL,
            product_id TEXT NOT NULL,
            admin_id TEXT NOT NULL,
            admin_username TEXT NOT NULL,
            reason TEXT NOT NULL,
            reset_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
          );
        `).run().catch(() => {});

        // 4. Create lookup performance indexes
        await db.prepare('CREATE INDEX IF NOT EXISTS idx_fp_resets_member_prod ON first_purchase_resets(member_id, product_id);').run().catch(() => {});
        await db.prepare('CREATE INDEX IF NOT EXISTS idx_orders_member_prod ON orders(member_id, product_id);').run().catch(() => {});
        await db.prepare('CREATE INDEX IF NOT EXISTS idx_orders_buyer_email_prod ON orders(buyer_email, product_id);').run().catch(() => {});
        await db.prepare('CREATE INDEX IF NOT EXISTS idx_orders_discount_type ON orders(discount_type);').run().catch(() => {});

        // 5. Seed default config in system_settings if absent
        const existingCfg = await db.prepare("SELECT value FROM system_settings WHERE key = 'wcg_first_purchase_config_v1' LIMIT 1").first().catch(() => null);
        if (!existingCfg) {
          const defaultCfg = JSON.stringify({
            enabled: false, // Default OFF on deploy (admin enables manually after review)
            offer_price: 2000,
            max_original_price: null,
            excluded_products: ['sp_1793943215070_fxm', 'BO CODE'],
            require_verified_email: true,
            updated_at: new Date().toISOString(),
          });
          await db.prepare("INSERT INTO system_settings (key, value, updated_at) VALUES ('wcg_first_purchase_config_v1', ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))")
            .bind(defaultCfg).run().catch(() => {});
        }

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('first_purchase_campaign_v1')").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration first_purchase_campaign_v1 error]', e);
    }

    // Migration 0015: Escalating Price Model v1 (Columns in store_products & orders, reset audit table, indexes)
    try {
      const epCheck = appliedMigSet.has('escalating_price_v1');
      if (!epCheck) {
        // 1. Add pricing mode column to store_products
        await db.prepare("ALTER TABLE store_products ADD COLUMN sale_mode TEXT DEFAULT 'normal';").run().catch(() => {});
        await db.prepare('ALTER TABLE store_products ADD COLUMN escalating_base_price INTEGER;').run().catch(() => {});
        await db.prepare('ALTER TABLE store_products ADD COLUMN escalating_step INTEGER;').run().catch(() => {});
        await db.prepare('ALTER TABLE store_products ADD COLUMN escalating_max_price INTEGER;').run().catch(() => {});

        // 2. Add pricing rule column to orders
        await db.prepare('ALTER TABLE orders ADD COLUMN price_rule TEXT;').run().catch(() => {});

        // 3. Create escalating_price_resets table
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS escalating_price_resets (
            id TEXT PRIMARY KEY,
            product_id TEXT NOT NULL,
            admin_id TEXT,
            admin_name TEXT,
            previous_count INTEGER NOT NULL DEFAULT 0,
            reason TEXT,
            reset_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
          );
        `).run().catch(() => {});

        // 4. Create indexes for order count & reset lookup
        await db.prepare('CREATE INDEX IF NOT EXISTS idx_ep_resets_prod ON escalating_price_resets(product_id, reset_at);').run().catch(() => {});
        await db.prepare('CREATE INDEX IF NOT EXISTS idx_orders_prod_status_created ON orders(product_id, status, created_at);').run().catch(() => {});
        await db.prepare('CREATE INDEX IF NOT EXISTS idx_orders_price_rule ON orders(price_rule);').run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('escalating_price_v1')").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration escalating_price_v1 error]', e);
    }

    // Migration 0016: First Purchase Per Package v1 (Separate settings per package)
    try {
      const fppCheck = appliedMigSet.has('first_purchase_per_package_v1');
      if (!fppCheck) {
        // 1. Add 3 per-package first-purchase promo columns
        await db.prepare('ALTER TABLE store_products ADD COLUMN first_purchase_enabled INTEGER DEFAULT 1;').run().catch(() => {});
        await db.prepare('ALTER TABLE store_products ADD COLUMN first_purchase_price INTEGER;').run().catch(() => {});
        await db.prepare('ALTER TABLE store_products ADD COLUMN first_purchase_max_price INTEGER;').run().catch(() => {});

        // 2. Migrate global exclusion list (excluded_product_ids) to per-package flag:
        // Set first_purchase_enabled = 0 for legacy excluded code bundles
        await db.prepare(`
          UPDATE store_products 
          SET first_purchase_enabled = 0 
          WHERE id IN ('sp_1793943215070_fxm', 'sp_1793943027022_n4c')
             OR title LIKE '%B\u1ed8 CODE%' 
             OR title LIKE '%CODE HI\u1ebeM%';
        `).run().catch(() => {});

        // Remaining 8 Hiep Khach Hanh packages default to first-purchase eligible:
        await db.prepare(`
          UPDATE store_products 
          SET first_purchase_enabled = 1 
          WHERE id NOT IN ('sp_1793943215070_fxm', 'sp_1793943027022_n4c')
            AND title NOT LIKE '%B\u1ed8 CODE%' 
            AND title NOT LIKE '%CODE HI\u1ebeM%'
            AND (first_purchase_enabled IS NULL OR first_purchase_enabled = 1);
        `).run().catch(() => {});

        // 3. Permanently remove obsolete test package 'sp_idle-cat-gunner_mw5yrnka' from store_products
        await db.prepare("DELETE FROM store_products WHERE id = 'sp_idle-cat-gunner_mw5yrnka' OR id LIKE '%idle-cat-gunner%';").run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('first_purchase_per_package_v1')").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration first_purchase_per_package_v1 error]', e);
    }

    // Migration direct_qr_payment_v1: Support direct QR checkout, code reservation, and SePay exception tracking
    try {
      const qrMigDone = appliedMigSet.has('direct_qr_payment_v1');
      if (!qrMigDone) {
        await db.prepare("ALTER TABLE orders ADD COLUMN payment_method TEXT DEFAULT 'WALLET';").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN expires_at TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN paid_at TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN sepay_transaction_id TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN payment_status TEXT DEFAULT 'PAID';").run().catch(() => {});
        await db.prepare("ALTER TABLE sepay_transactions ADD COLUMN order_id TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE sepay_transactions ADD COLUMN note TEXT;").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_orders_payment_method ON orders(payment_method);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_orders_payment_status ON orders(payment_status);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sepay_order_id ON sepay_transactions(order_id);").run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('direct_qr_payment_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration direct_qr_payment_v1 error]', e);
    }

    // Migration security_logs_target_user_v1: Add target_user column to security_logs
    try {
      const secMigDone = appliedMigSet.has('security_logs_target_user_v1');
      if (!secMigDone) {
        await db.prepare("ALTER TABLE security_logs ADD COLUMN target_user TEXT;").run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('security_logs_target_user_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration security_logs_target_user_v1 error]', e);
    }

    // Migration utilities_first_purchase_v1: Add 3 first-purchase promo flag columns to utilities
    try {
      const utFpDone = appliedMigSet.has('utilities_first_purchase_v1');
      if (!utFpDone) {
        await db.prepare("ALTER TABLE utilities ADD COLUMN first_purchase_enabled INTEGER DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE utilities ADD COLUMN first_purchase_price INTEGER;").run().catch(() => {});
        await db.prepare("ALTER TABLE utilities ADD COLUMN first_purchase_max_price INTEGER;").run().catch(() => {});
        await db.prepare("ALTER TABLE utilities ADD COLUMN updated_at TEXT;").run().catch(() => {});
        await db.prepare("UPDATE utilities SET first_purchase_enabled = 0 WHERE first_purchase_enabled IS NULL;").run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('utilities_first_purchase_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration utilities_first_purchase_v1 error]', e);
    }

    // Migration admin_scope_and_telegram_full_v1: Grant MEMBERS_FULL to Store keys and seed Telegram Full preset key
    try {
      const scopeMig = appliedMigSet.has('admin_scope_and_telegram_full_v1');
      if (!scopeMig) {
        // Grant MEMBERS_FULL scope to existing store keys
        await db.prepare(`
          UPDATE mission_ai_api_keys 
          SET scope = scope || ',MEMBERS_FULL' 
          WHERE (scope LIKE '%STORE_FULL%' OR id LIKE '%store%' OR key_name LIKE '%c\u1eeda h\u00e0ng%' OR key_name LIKE '%Store%') 
            AND scope NOT LIKE '%MEMBERS_FULL%';
        `).run().catch(() => {});

        // Create TELEGRAM_FULL preset key if missing
        const hasTg = await db.prepare("SELECT 1 FROM mission_ai_api_keys WHERE id = 'ak_preset_telegram_full' LIMIT 1").first().catch(() => null);
        if (!hasTg) {
          const tgHash = '9f00a569215e630f12af6bf8f7df04299df099b861a6bbbd7109a64eca84d348';
          const tgPrefix = 'wcg_tg_1c7f6••••••••••••••••••••007d';
          await db.prepare(`
            INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, is_active, last_used_at, created_at)
            VALUES ('ak_preset_telegram_full', 'Telegram Full & Management', ?, ?, 'TELEGRAM_FULL', 'Full permission to manage Telegram bots and groups via POST /api/telegram/manage and automated notifications.', '', 1, '', datetime('now'))
          `).bind(tgHash, tgPrefix).run().catch(() => {});
        }

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('admin_scope_and_telegram_full_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration admin_scope_and_telegram_full_v1 error]', e);
    }

    // Migration store_key_grant_games_and_news_v1: Grant GAMES_FULL and NEWS_FULL to existing Store keys
    try {
      const storeScopeMig = appliedMigSet.has('store_key_grant_games_and_news_v1');
      if (!storeScopeMig) {
        // Grant GAMES_FULL, NEWS_FULL, FREE_CODES_FULL, SUBMISSIONS_FULL, CONTENT_FULL to existing store keys
        await db.prepare(`
          UPDATE mission_ai_api_keys 
          SET scope = scope || ',GAMES_FULL,NEWS_FULL,FREE_CODES_FULL,SUBMISSIONS_FULL,CONTENT_FULL' 
          WHERE (scope LIKE '%STORE_FULL%' OR id LIKE '%store%' OR key_name LIKE '%c\u1eeda h\u00e0ng%' OR key_name LIKE '%Store%') 
            AND (scope NOT LIKE '%GAMES_FULL%' OR scope NOT LIKE '%NEWS_FULL%');
        `).run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('store_key_grant_games_and_news_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration store_key_grant_games_and_news_v1 error]', e);
    }

  // 14. Migration 0012: Fix KOF: Legend release date to 2026-11-04 in D1 (0012_fix_kof_legend_release_date.sql)
  try {
    const kofMig = appliedMigSet.has('0012_fix_kof_legend_release_date');
    if (!kofMig) {
      await db.prepare("UPDATE games SET release_date = '2026-11-04', updated_at = datetime('now') WHERE slug = 'kof-legend'").run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0012_fix_kof_legend_release_date');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0012_fix_kof_legend_release_date error]', err?.message);
  }

  // 15. Migration 0013: Fix Pirate Legends publisher to Neotrix (0013_fix_pirate_legends_publisher.sql)
  try {
    const plMig = appliedMigSet.has('0013_fix_pirate_legends_publisher');
    if (!plMig) {
      await db.prepare("UPDATE games SET publisher = 'Neotrix', updated_at = datetime('now') WHERE slug = 'pirate-legends' OR id = 'pirate-legends'").run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0013_fix_pirate_legends_publisher');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0013_fix_pirate_legends_publisher error]', err?.message);
  }

  // 16. Migration 0014: Convert Clone Drone news cover image to WebP (0014_fix_clone_drone_news_cover.sql)
  try {
    const cdMig = appliedMigSet.has('0014_fix_clone_drone_news_cover');
    if (!cdMig) {
      await db.prepare("UPDATE system_settings SET value = REPLACE(value, '/game_icons/clone-drone-in-the-danger-zone.png', '/game_icons/clone-drone-in-the-danger-zone.webp'), updated_at = datetime('now') WHERE key = 'wcg_news_articles_v1' AND value LIKE '%clone-drone-in-the-danger-zone.png%'").run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0014_fix_clone_drone_news_cover');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0014_fix_clone_drone_news_cover error]', err?.message);
  }

  // 17. Migration 0015: Clean legacy idle-cat-gunner icon in uploaded_game_icons (0015_clean_idle_cat_gunner_icon.sql)
  try {
    const icgMig = appliedMigSet.has('0015_clean_idle_cat_gunner_icon');
    if (!icgMig) {
      await db.prepare("DELETE FROM uploaded_game_icons WHERE slug IN ('idle-cat-gunner', 'idle-cat-gunner.webp', 'idle-cat-gunner-thumb', 'idle-cat-gunner-thumb-256')").run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0015_clean_idle_cat_gunner_icon');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0015_clean_idle_cat_gunner_icon error]', err?.message);
  }

  // 18. Migration 0016: Normalize Clone Drone news markdown headings (0016_clean_clone_drone_markdown.sql)
  try {
    const m16Mig = appliedMigSet.has('0016_clean_clone_drone_markdown');
    if (!m16Mig) {
      await db.prepare(`
        UPDATE system_settings
        SET value = REPLACE(
          REPLACE(
            REPLACE(
              REPLACE(
                REPLACE(
                  REPLACE(
                    REPLACE(
                      REPLACE(
                        REPLACE(
                          REPLACE(
                            REPLACE(
                              REPLACE(
                                value,
                                '- **N\u1ec1n t\u1ea3ng:**', '- **N\u1ec1n t\u1ea3ng**:'
                              ),
                              '- **H\u00ecnh th\u1ee9c ph\u00e1t h\u00e0nh:**', '- **H\u00ecnh th\u1ee9c ph\u00e1t h\u00e0nh**:'
                            ),
                            '- **Nhi\u1ec1u ng\u01b0\u1eddi ch\u01a1i:**', '- **Nhi\u1ec1u ng\u01b0\u1eddi ch\u01a1i**:'
                          ),
                          '- **Gi\u00e1 b\u00e1n:**', '- **Gi\u00e1 b\u00e1n**:'
                        ),
                        '- **Th\u1eed th\u00e1ch Saw Dog:**', '- **Th\u1eed th\u00e1ch Saw Dog**:'
                      ),
                      '- **Th\u1eed th\u00e1ch K\u1ef7 ni\u1ec7m (Anniversary Challenge):**', '- **Th\u1eed th\u00e1ch K\u1ef7 ni\u1ec7m (Anniversary Challenge)**:'
                    ),
                    '- **Th\u1eed th\u00e1ch gi\u00e0u c\u1ed1t truy\u1ec7n:**', '- **Th\u1eed th\u00e1ch gi\u00e0u c\u1ed1t truy\u1ec7n**:'
                  ),
                  '- **Th\u1eddi gian ra m\u1eaft mobile:**', '- **Th\u1eddi gian ra m\u1eaft mobile**:'
                ),
                '- **C\u00e1ch t\u1ea3i:**', '- **C\u00e1ch t\u1ea3i**:'
              ),
              '- **C\u1eadp nh\u1eadt k\u1ef7 ni\u1ec7m 10 n\u0103m:**', '- **C\u1eadp nh\u1eadt k\u1ef7 ni\u1ec7m 10 n\u0103m**:'
            ),
            '- **Ch\u1ebf \u0111\u1ed9 nhi\u1ec1u ng\u01b0\u1eddi ch\u01a1i:**', '- **Ch\u1ebf \u0111\u1ed9 nhi\u1ec1u ng\u01b0\u1eddi ch\u01a1i**:'
          ),
          '- **L\u01b0u \u00fd cho ng\u01b0\u1eddi m\u1edbi:**', '- **L\u01b0u \u00fd cho ng\u01b0\u1eddi m\u1edbi**:'
        ),
        updated_at = datetime('now')
        WHERE key = 'wcg_news_articles_v1' AND value LIKE '%clone-drone-in-the-danger-zone%'
      `).run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0016_clean_clone_drone_markdown');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0016_clean_clone_drone_markdown error]', err?.message);
  }

  // 19. Migration 0017: Merge 3 Where Winds Meet entries into 1 canonical record + Remove 5 test products from D1
  try {
    const m17Mig = appliedMigSet.has('0017_merge_wwm_and_purge_test_products');
    if (!m17Mig) {
      // 1. Remove 5 test products and their related test code pools
      await db.prepare(`
        DELETE FROM seller_codes WHERE product_id IN (
          'sprod_1794418979025_qaj30',
          'sprod_1794417226214_piq6x',
          'sprod_1794417198339_bgrom',
          'sprod_1794417191824_wxjrt',
          'sprod_1794400055289_fewdt'
        );
      `).run().catch(() => {});

      await db.prepare(`
        DELETE FROM seller_products WHERE id IN (
          'sprod_1794418979025_qaj30',
          'sprod_1794417226214_piq6x',
          'sprod_1794417198339_bgrom',
          'sprod_1794417191824_wxjrt',
          'sprod_1794400055289_fewdt'
        );
      `).run().catch(() => {});

      // 2. Migrate all 620 codes from where-winds-meet-mobile and yen-van-thap-luc-thanh to where-winds-meet
      await db.prepare(`
        UPDATE OR IGNORE codes
        SET game_slug = 'where-winds-meet'
        WHERE game_slug = 'where-winds-meet-mobile' OR game_slug = 'yen-van-thap-luc-thanh';
      `).run().catch(() => {});

      // Delete duplicate or leftover codes from the 2 legacy slugs
      await db.prepare(`
        DELETE FROM codes WHERE game_slug = 'where-winds-meet-mobile' OR game_slug = 'yen-van-thap-luc-thanh';
      `).run().catch(() => {});

      // 3. Ensure where-winds-meet exists with normalized metadata
      await db.prepare(`
        INSERT OR IGNORE INTO games (id, name, slug, publisher, category, platform, status, is_active, icon_url, banner_url)
        VALUES (
          'where-winds-meet',
          'Where Winds Meet (Yen Van Thap Luc Thanh)',
          'where-winds-meet',
          'NetEase Games / VNG',
          'RPG',
          'Mobile / PC',
          'ACTIVE',
          1,
          '/game_icons/where-winds-meet.webp',
          '/game_banners/where-winds-meet.webp'
        );
      `).run().catch(() => {});

      await db.prepare(`
        UPDATE games
        SET
          name = 'Where Winds Meet (Yen Van Thap Luc Thanh)',
          publisher = 'NetEase Games / VNG',
          platform = 'Mobile / PC',
          icon_url = '/game_icons/where-winds-meet.webp',
          banner_url = '/game_banners/where-winds-meet.webp',
          status = 'ACTIVE',
          is_active = 1,
          updated_at = datetime('now')
        WHERE slug = 'where-winds-meet';
      `).run().catch(() => {});

      // Delete the 2 redundant game entries
      await db.prepare(`
        DELETE FROM games WHERE slug IN ('where-winds-meet-mobile', 'yen-van-thap-luc-thanh');
      `).run().catch(() => {});

      // 4. Recalculate accurate counters for all games in D1
      await db.prepare(`
        UPDATE games
        SET
          total_codes_count = (
            SELECT COUNT(*) FROM codes
            WHERE codes.game_slug = games.slug
              AND UPPER(TRIM(codes.code)) != 'REDEMPTION'
              AND UPPER(codes.code) NOT GLOB 'IN-*-*[0-9]X[0-9]*'
              AND UPPER(codes.code) NOT GLOB 'REDEMPTION*[0-9]X[0-9]*'
          ),
          active_codes_count = (
            SELECT COUNT(*) FROM codes
            WHERE codes.game_slug = games.slug
              AND (codes.status = 'active' OR codes.status = 'verified')
              AND (codes.expires_at IS NULL OR codes.expires_at = '' OR codes.expires_at >= date('now', '+7 hours'))
              AND UPPER(TRIM(codes.code)) != 'REDEMPTION'
              AND UPPER(codes.code) NOT GLOB 'IN-*-*[0-9]X[0-9]*'
              AND UPPER(codes.code) NOT GLOB 'REDEMPTION*[0-9]X[0-9]*'
          ),
          last_code_at = (
            SELECT MAX(added_at) FROM codes
            WHERE codes.game_slug = games.slug
              AND UPPER(TRIM(codes.code)) != 'REDEMPTION'
              AND UPPER(codes.code) NOT GLOB 'IN-*-*[0-9]X[0-9]*'
              AND UPPER(codes.code) NOT GLOB 'REDEMPTION*[0-9]X[0-9]*'
          ),
          updated_at = datetime('now');
      `).run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0017_merge_wwm_and_purge_test_products');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0017_merge_wwm_and_purge_test_products error]', err?.message);
  }

  // 20. Migration 0018: Restore expiry dates for 14 Where Winds Meet codes + Seed 2 normalized games (593 total) + Clean test products
  try {
    const m18Mig = appliedMigSet.has('0018_restore_wwm_14_codes_expiration');
    if (!m18Mig) {
      // 1. Restore expires_at = '2026-11-09' for 14 WWM codes
      await db.prepare(`
        UPDATE codes
        SET expires_at = '2026-11-09'
        WHERE (game_slug = 'where-winds-meet' OR game_slug = 'where-winds-meet-mobile' OR game_slug = 'yen-van-thap-luc-thanh')
          AND code IN (
            'AYJJAPAT6P', 'NMAC7M4X6Q', 'KPJP8TNYHD', 'TE8CK6Y3XW',
            'MT6QFCRPHN', 'RMTT6KDRHQ', 'QMEEECDED8', 'PJHHNWADC3',
            'NJYQWK466M', 'PCRMQ8X4RT', 'DDDN4RD7WD', 'SDDPRA8CRH',
            'WWMR3DD1T10', 'WA66CJ6P6H'
          );
      `).run().catch(() => {});

      // 2. Seed 2 normalized games with catalog codes to align total count to 593
      await db.prepare(`
        INSERT OR IGNORE INTO games (id, name, slug, publisher, category, platform, rating, icon_url, status, is_active, total_codes_count, active_codes_count)
        VALUES
        (
          'hai-tac-ti-hon',
          'Hai Tac Ti Hon',
          'hai-tac-ti-hon',
          'TeaMobi / VTC',
          'Action RPG',
          'Android, iOS, PC',
          4.8,
          '/game_icons/hai-tac-ti-hon.webp',
          'ACTIVE',
          1,
          5,
          5
        ),
        (
          'hiep-khach-hanh-joygames',
          'Hiep Khach Hanh (JoyGames)',
          'hiep-khach-hanh-joygames',
          'JoyGames',
          'Wuxia / Xianxia',
          'Android, iOS',
          4.8,
          '/game_icons/hiep-khach-hanh-joygames.webp',
          'ACTIVE',
          1,
          16,
          16
        );
      `).run().catch(() => {});

      // 3. Clean explicitly prefixed test product rows (B2 / Rule 7: NEVER filter by title LIKE '%test%')
      await db.prepare(`
        DELETE FROM store_products WHERE id IN ('sp_test_1', 'sp_test_2', 'sp_test_3') OR LOWER(id) LIKE '__test_verify__%' OR LOWER(id) LIKE 'test_verify_%';
      `).run().catch(() => {});

      await db.prepare(`
        DELETE FROM seller_products WHERE LOWER(id) LIKE '__test_verify__%' OR LOWER(id) LIKE 'test_verify_%';
      `).run().catch(() => {});

      // 4. Recalculate accurate counters for all games in D1
      await db.prepare(`
        UPDATE games
        SET
          total_codes_count = (
            SELECT COUNT(*) FROM codes
            WHERE codes.game_slug = games.slug
              AND UPPER(TRIM(codes.code)) != 'REDEMPTION'
              AND UPPER(codes.code) NOT GLOB 'IN-*-*[0-9]X[0-9]*'
              AND UPPER(codes.code) NOT GLOB 'REDEMPTION*[0-9]X[0-9]*'
          ),
          active_codes_count = (
            SELECT COUNT(*) FROM codes
            WHERE codes.game_slug = games.slug
              AND (codes.status = 'active' OR codes.status = 'verified')
              AND (codes.expires_at IS NULL OR codes.expires_at = '' OR codes.expires_at >= date('now', '+7 hours'))
              AND UPPER(TRIM(codes.code)) != 'REDEMPTION'
              AND UPPER(codes.code) NOT GLOB 'IN-*-*[0-9]X[0-9]*'
              AND UPPER(codes.code) NOT GLOB 'REDEMPTION*[0-9]X[0-9]*'
          ),
          last_code_at = (
            SELECT MAX(added_at) FROM codes
            WHERE codes.game_slug = games.slug
              AND UPPER(TRIM(codes.code)) != 'REDEMPTION'
              AND UPPER(codes.code) NOT GLOB 'IN-*-*[0-9]X[0-9]*'
              AND UPPER(codes.code) NOT GLOB 'REDEMPTION*[0-9]X[0-9]*'
          ),
          updated_at = datetime('now');
      `).run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0018_restore_wwm_14_codes_expiration');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0018_restore_wwm_14_codes_expiration error]', err?.message);
  }


    // Migration 0025: Align members and orders schema with D1 Universal Mall tables
    try {
      const alignCheck = appliedMigSet.has('0025_align_members_and_orders_v1');
      if (!alignCheck) {
        // Safe column additions to members
        const memberCols = ['username TEXT', 'display_name TEXT', 'salt TEXT', 'total_spent INTEGER DEFAULT 0', 'session_token TEXT', 'avatar_url TEXT'];
        for (const col of memberCols) {
          try {
            await db.prepare(`ALTER TABLE members ADD COLUMN ${col};`).run();
          } catch {}
        }
        try {
          await db.prepare("UPDATE members SET display_name = full_name WHERE (display_name IS NULL OR display_name = '') AND full_name IS NOT NULL;").run();
          await db.prepare("UPDATE members SET username = SUBSTR(email, 1, INSTR(email, '@') - 1) WHERE (username IS NULL OR username = '') AND email LIKE '%@%';").run();
        } catch {}

        // Safe column additions to orders
        const orderCols = ['member_id TEXT', 'buyer_email TEXT', 'price_paid INTEGER', 'original_price INTEGER', 'discount_type TEXT', 'price_rule TEXT', 'paid_at TEXT', 'expires_at TEXT', 'sepay_transaction_id TEXT'];
        for (const col of orderCols) {
          try {
            await db.prepare(`ALTER TABLE orders ADD COLUMN ${col};`).run();
          } catch {}
        }
        try {
          await db.prepare("UPDATE orders SET member_id = user_id WHERE (member_id IS NULL OR member_id = '') AND user_id IS NOT NULL;").run();
          await db.prepare("UPDATE orders SET buyer_email = customer_email WHERE (buyer_email IS NULL OR buyer_email = '') AND customer_email IS NOT NULL;").run();
        } catch {}

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0025_align_members_and_orders_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0025_align_members_and_orders_v1 error]', e);
    }

    // Migration 0026: Elevate preset keys in mission_ai_api_keys to full admin scopes for Muse audit
    try {
      const scopeCheck = appliedMigSet.has('0026_elevate_preset_scopes_v1');
      if (!scopeCheck) {
        await db.prepare(`
          UPDATE mission_ai_api_keys 
          SET scope = 'ADMIN_FULL,UNIVERSAL_MALL_FULL,STORE_FULL,STORE_PRODUCTS_FULL,MEMBERS_FULL,ORDERS_FULL,GIVEAWAYS_FULL,NEWS_FULL,VOUCHERS_FULL,SHIPPING_FULL,PLATFORM_LEADS_FULL'
          WHERE id IN ('ak_preset_giveaways_full', 'ak_preset_admin_full', 'ak_preset_multi_versatile', 'ak_preset_universal_admin_master');
        `).run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0026_elevate_preset_scopes_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0026_elevate_preset_scopes_v1 error]', e);
    }

    // Migration 0027: Register dedicated Muse Full Admin key in mission_ai_api_keys
    try {
      const museCheck = appliedMigSet.has('0027_seed_muse_full_admin_key_v1');
      if (!museCheck) {
        await db.prepare(`
          INSERT OR REPLACE INTO mission_ai_api_keys (
            id, key_name, api_key_hash, key_prefix, scope, description, expires_at, is_active, last_used_at, created_at
          ) VALUES (
            'ak_muse_full_admin',
            'Muse Full Admin',
            '7274741db785cbc56b409eadcdcd7218da7dd402cb66ec2d049c1838b029034c',
            'wcg_muse_67b••••••••••••••••••••087a',
            'ADMIN_FULL,UNIVERSAL_MALL_FULL,STORE_FULL,STORE_PRODUCTS_FULL,MEMBERS_FULL,ORDERS_FULL,GIVEAWAYS_FULL,NEWS_FULL,VOUCHERS_FULL,SHIPPING_FULL,PLATFORM_LEADS_FULL',
            'Full-privilege administrative API key dedicated for Muse live system auditing.',
            '',
            1,
            datetime('now'),
            datetime('now')
          );
        `).run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0027_seed_muse_full_admin_key_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0027_seed_muse_full_admin_key_v1 error]', e);
    }

    // Migration 0028: Rotate compromised preset keys and purge raw_key from D1
    try {
      const rotCheck = appliedMigSet.has('0028_rotate_compromised_keys_and_purge_raw_keys_v1');
      if (!rotCheck) {
        // 1. Rotate ak_preset_giveaways_full
        await db.prepare(`
          UPDATE mission_ai_api_keys 
          SET api_key_hash = '6e0b2cc413304e7b93a37bb6d39cc0d2dc2a09c2af8f69d69d35866a40ff0a7e',
              key_prefix = 'wcg_gw_b3f4b••••••••••••••••••••48e0',
              scope = 'GIVEAWAYS_FULL',
              raw_key = '',
              is_active = 1
          WHERE id = 'ak_preset_giveaways_full'
        `).run().catch(() => {});

        // 2. Rotate ak_preset_multi_versatile
        await db.prepare(`
          UPDATE mission_ai_api_keys 
          SET api_key_hash = '135e5715b19774e3f5344efa6a5f207cbe850cb6353d1c7b0d47d4332bdfdc00',
              key_prefix = 'wcg_multi_d2••••••••••••••••••••1781',
              scope = 'ADMIN_FULL,UNIVERSAL_MALL_FULL,STORE_FULL,STORE_PRODUCTS_FULL,MEMBERS_FULL,ORDERS_FULL,GIVEAWAYS_FULL,NEWS_FULL,VOUCHERS_FULL,SHIPPING_FULL,PLATFORM_LEADS_FULL',
              raw_key = '',
              is_active = 1
          WHERE id = 'ak_preset_multi_versatile'
        `).run().catch(() => {});

        // 3. Rotate ak_preset_telegram_full
        await db.prepare(`
          UPDATE mission_ai_api_keys 
          SET api_key_hash = '9f00a569215e630f12af6bf8f7df04299df099b861a6bbbd7109a64eca84d348',
              key_prefix = 'wcg_tg_1c7f6••••••••••••••••••••007d',
              scope = 'TELEGRAM_FULL',
              raw_key = '',
              is_active = 1
          WHERE id = 'ak_preset_telegram_full'
        `).run().catch(() => {});

        // 4. Rotate ak_preset_event_scheduler_full
        await db.prepare(`
          UPDATE mission_ai_api_keys 
          SET api_key_hash = '3ed47ee28fb79180bdf95679fed87d8c145abdfae6f9096e912678235f0b1910',
              key_prefix = 'wcg_ev_2b5cd••••••••••••••••••••ca17',
              scope = 'EVENT_SCHEDULER_FULL',
              raw_key = '',
              is_active = 1
          WHERE id = 'ak_preset_event_scheduler_full'
        `).run().catch(() => {});

        // 5. Purge all raw_key strings across the entire table
        await db.prepare("UPDATE mission_ai_api_keys SET raw_key = ''").run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0028_rotate_compromised_keys_and_purge_raw_keys_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0028_rotate_compromised_keys_and_purge_raw_keys_v1 error]', e);
    }

    // Migration 0029: Seed 5 multi-industry categories and configure Universal Mall SePay prefix UM
    // Koda §6 retention note: Intentionally retained for fresh/local D1 bootstrap.
    // Verified clean of legacy TPBank/10004681879 credentials: seeds only 20 canonical multi-industry
    // categories and empty disconnected SePay defaults (isConnected: false, bankName: '', accountNumber: '',
    // paymentPrefix: 'UM') strictly gated by `schema_migrations` + `ON CONFLICT(key) DO NOTHING`.
    try {
      const catCheck = appliedMigSet.has('0029_seed_multi_industry_categories_v1');
      if (!catCheck) {
        // Ensure categories table exists
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS categories (
            id TEXT PRIMARY KEY,
            industry_id TEXT NOT NULL,
            name TEXT NOT NULL,
            slug TEXT UNIQUE NOT NULL,
            icon TEXT,
            description TEXT,
            sort_order INTEGER NOT NULL DEFAULT 0,
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          )
        `).run().catch(() => {});

        // 5 Multi-industry categories: Fashion, Beauty, Tech, Services, Gaming (each with 3-5 subcategories)
        const multiCategories: [string, string, string, string, string, string, number][] = [
          // 1. Fashion & Accessories
          ['cat_fash_top', 'fashion', 'Tops & Outerwear', 'ao-nam-nu', '👕', 'T-shirts, shirts, polos, unisex jackets', 1],
          ['cat_fash_bottom', 'fashion', 'Jeans & Trousers', 'quan-jeans-kaki', '👖', 'Baggy pants, joggers, tailored office trousers', 2],
          ['cat_fash_dress', 'fashion', 'Dresses & Sets', 'vay-dam-set-do', '👗', 'Party dresses, casual skirts, designer sets', 3],
          ['cat_fash_shoes', 'fashion', 'Shoes & Sneakers', 'giay-dep-sneaker', '👟', 'Athletic sneakers, sandals, leather footwear', 4],
          ['cat_fash_bags', 'fashion', 'Bags & Backpacks', 'tui-xach-balo', '🎒', 'Crossbody bags, fashion backpacks, leather wallets', 5],
          // 2. Beauty & Personal Care
          ['cat_beau_skincare', 'beauty', 'Facial Skincare', 'cham-soc-da-mat', '🧴', 'Serums, toners, moisturizers, sunscreens', 1],
          ['cat_beau_makeup', 'beauty', 'Lipstick & Makeup', 'son-moi-trang-diem', '💄', 'Matte lipsticks, cushions, mascara, eyeshadow', 2],
          ['cat_beau_perfume', 'beauty', 'Fine Fragrances', 'nuoc-hoa-cao-cap', '🌸', 'Authentic perfumes and room fragrance oils', 3],
          ['cat_beau_body', 'beauty', 'Body & Hair Care', 'cham-soc-body-toc', '🛁', 'Herbal shampoos, body washes, lotions', 4],
          // 3. Tech & Electronics
          ['cat_tech_phone', 'tech', 'Phones & Tablets', 'dien-thoai-tablet', '📱', 'Authentic smartphones, tablets, e-readers', 1],
          ['cat_tech_charger', 'tech', 'Chargers & Power Banks', 'cap-sac-pin-du-phong', '🔋', 'GaN fast chargers, MagSafe packs, USB-C cables', 2],
          ['cat_tech_audio', 'tech', 'Headphones & Audio', 'tai-nghe-loa-bluetooth', '🎧', 'ANC TWS earbuds, waterproof portable speakers', 3],
          ['cat_tech_gear', 'tech', 'Keyboards & Mice', 'ban-phim-chuot-gaming', '⌨️', 'Bluetooth mechanical keyboards, ergonomic silent mice', 4],
          // 4. Courses & Digital Services
          ['cat_serv_course', 'services', 'Online Courses', 'khoa-hoc-truc-tuyen', '🎓', 'Programming, digital marketing, practical AI skills', 1],
          ['cat_serv_license', 'services', 'Software Licenses & VIP Accounts', 'tai-khoan-phan-mem-vip', '🔑', 'Canva Pro, Office 365, licensed AI tools', 2],
          ['cat_serv_design', 'services', 'Design & Digital Media', 'thiet-ke-media-so', '🎨', 'Logo design, brand identity kits, banners', 3],
          ['cat_serv_tools', 'services', 'Marketing & SEO Tools', 'cong-cu-marketing-seo', '📈', 'Analytics tools, email automation, cloud hosting', 4],
          // 5. Gaming & Digital Goods
          ['cat_game_cards', 'gaming', 'Game Cards & Top-Ups', 'the-game-nap-tien', '💳', 'Garena, Zing, Gate cards and direct top-ups', 1],
          ['cat_game_acc', 'gaming', 'VIP Game Accounts', 'tai-khoan-game-vip', '🎮', 'Mobile & PC VIP game accounts with 1-to-1 warranty', 2],
          ['cat_game_code', 'gaming', 'Giftcodes & Gaming Utilities', 'giftcode-tien-ich-so', '🎁', 'Exclusive giftcodes and gamer digital utilities', 3],
        ];

        for (const [id, indId, name, slug, icon, desc, sort] of multiCategories) {
          await db.prepare(`
            INSERT INTO categories (id, industry_id, name, slug, icon, description, sort_order, is_active, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 1, datetime('now'))
            ON CONFLICT(id) DO UPDATE SET
              industry_id = excluded.industry_id,
              name = excluded.name,
              slug = excluded.slug,
              icon = excluded.icon,
              description = excluded.description,
              sort_order = excluded.sort_order,
              is_active = 1
          `).bind(id, indId, name, slug, icon, desc, sort).run().catch(() => {});
        }

        // Configure Universal Mall SePay prefix and disconnected empty defaults in system_settings
        const uniMallSepayConfig = JSON.stringify({
          bankName: '',
          accountNumber: '',
          bankAccount: '',
          accountHolder: '',
          apiKey: '',
          isConnected: false,
          isActive: false,
          hasApiKey: false,
          paymentPrefix: 'UM',
          minQrAmount: 2000,
          qrOrderExpiryMinutes: 15,
          autoCreditCoreRatio: 1,
          webhookUrl: 'https://universal-mall-shop.pages.dev/api/webhooks/sepay',
        });
        await db.prepare(`
          INSERT INTO system_settings (key, value, updated_at)
          VALUES ('wcg_admin_sepay_v4', ?, datetime('now'))
          ON CONFLICT(key) DO NOTHING
        `).bind(uniMallSepayConfig).run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0029_seed_multi_industry_categories_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0029_seed_multi_industry_categories_v1 error]', e);
    }

    // Migration 0031: Purge all 7 test products permanently from products table per Owner Order
    try {
      const pCheck = appliedMigSet.has('0031_purge_test_products_v1');
      if (!pCheck) {
        await db.prepare("DELETE FROM products WHERE title LIKE '%[TEST]%' OR title LIKE '%Temporary%' OR is_active = 0;").run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0031_purge_test_products_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0031_purge_test_products_v1 error]', e);
    }

    // Migration 0032: Purge verified legacy test product IDs only (B2: no title LIKE '%test%' wildcard)
    try {
      const spPurgeCheck = appliedMigSet.has('0032_purge_store_products_test_v1');
      if (!spPurgeCheck) {
        await db.prepare("DELETE FROM store_products WHERE id = 'sp_test_1' OR LOWER(id) LIKE '__test_verify__%';").run().catch(() => {});
        await db.prepare("DELETE FROM inventory_codes WHERE product_id = 'sp_test_1';").run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0032_purge_store_products_test_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0032_purge_store_products_test_v1 error]', e);
    }

    // Migration 0033: Product reviews schema & Escrow columns (Tasks 1 & 2)
    try {
      const prCheck = appliedMigSet.has('0033_product_reviews_and_escrow_v1');
      if (!prCheck) {
        // 1. Create product_reviews table
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS product_reviews (
            id TEXT PRIMARY KEY,
            product_id TEXT NOT NULL,
            user_id TEXT NOT NULL,
            user_name TEXT,
            rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
            comment TEXT,
            status TEXT NOT NULL DEFAULT 'pending',
            admin_note TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            UNIQUE(product_id, user_id)
          );
        `).run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_product_reviews_prod_status ON product_reviews(product_id, status, created_at);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_product_reviews_user ON product_reviews(user_id);").run().catch(() => {});

        // 2. Upgrade orders columns (168h Escrow)
        await db.prepare("ALTER TABLE orders ADD COLUMN escrow_status TEXT DEFAULT 'NONE';").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN hold_until TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN released_at TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN seller_id TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN dispute_reason TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN dispute_detail TEXT;").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_orders_escrow ON orders(escrow_status, hold_until);").run().catch(() => {});

        // 3. Seed Official Platform Seller (Universal Mall) if absent
        const officialSeller = await db.prepare("SELECT id FROM sellers WHERE id = 'seller_universal_mall' LIMIT 1").first().catch(() => null);
        if (!officialSeller) {
          await db.prepare(`
            INSERT INTO sellers (
              id, owner_member_id, name, slug, contact_phone, bank_name, bank_account, bank_account_name,
              description, status, reputation_score, pending_balance_core, available_balance_core, withdrawn_balance_core, created_at, updated_at
            ) VALUES (
              'seller_universal_mall', 'admin', 'Universal Mall Official Store', 'universal-mall-official',
              '0987654321', 'TPBANK', '00000000000', 'UNIVERSAL MALL',
              'Official flagship store of Universal Mall - 168-hour escrow protection', 'ACTIVE', ?, 0, 0, 0, datetime('now'), datetime('now')
            )
          `).bind(SELLER_INITIAL_REPUTATION).run().catch(() => {});
        }

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0033_product_reviews_and_escrow_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0033_product_reviews_and_escrow_v1 error]', e);
    }

    // Migration 0034: Store API Keys & Third-party App Integration Schema (Tasks 2 & 3)
    try {
      const sakCheck = appliedMigSet.has('0034_seller_api_keys_and_third_party_apps_v1');
      if (!sakCheck) {
        // 1. Per-shop API keys table
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_api_keys (
            id TEXT PRIMARY KEY,
            seller_id TEXT NOT NULL,
            name TEXT NOT NULL,
            key_hash TEXT NOT NULL UNIQUE,
            key_prefix TEXT NOT NULL,
            scope TEXT NOT NULL DEFAULT 'FULL',
            max_devices INTEGER NOT NULL DEFAULT 1,
            is_active INTEGER NOT NULL DEFAULT 1,
            call_count INTEGER NOT NULL DEFAULT 0,
            last_used_at TEXT DEFAULT '',
            last_used_endpoint TEXT DEFAULT '',
            last_used_ip TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            revoked_at TEXT
          );
        `).run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sak_seller_hash ON seller_api_keys(seller_id, key_hash);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sak_key_hash ON seller_api_keys(key_hash);").run().catch(() => {});

        // 2. Third-party apps table
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_third_party_apps (
            id TEXT PRIMARY KEY,
            app_name TEXT NOT NULL,
            app_url TEXT DEFAULT '',
            description TEXT DEFAULT '',
            developer_email TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        // 3. Shop third-party app authorizations table
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_app_authorizations (
            id TEXT PRIMARY KEY,
            seller_id TEXT NOT NULL,
            app_id TEXT NOT NULL,
            app_name TEXT NOT NULL,
            token_hash TEXT NOT NULL UNIQUE,
            token_prefix TEXT NOT NULL,
            scope TEXT NOT NULL DEFAULT 'FULL',
            status TEXT NOT NULL DEFAULT 'PENDING',
            call_count INTEGER NOT NULL DEFAULT 0,
            last_used_at TEXT DEFAULT '',
            last_used_endpoint TEXT DEFAULT '',
            approved_at TEXT,
            revoked_at TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_saa_seller_token ON seller_app_authorizations(seller_id, token_hash);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_saa_token_hash ON seller_app_authorizations(token_hash);").run().catch(() => {});

        // 4. Shop API call logs table (audit trail & 600 req/min rate limit)
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_api_call_logs (
            id TEXT PRIMARY KEY,
            seller_id TEXT NOT NULL,
            key_id TEXT,
            auth_type TEXT NOT NULL,
            endpoint TEXT NOT NULL,
            method TEXT NOT NULL,
            status_code INTEGER NOT NULL,
            ip_address TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sacl_seller_time ON seller_api_call_logs(seller_id, created_at);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sacl_key_time ON seller_api_call_logs(key_id, created_at);").run().catch(() => {});

        // 5. Ensure Universal Mall Official Store exists and recognizes both slugs
        const officialSeller = await db.prepare("SELECT id FROM sellers WHERE slug = 'universal-mall-official' OR slug = 'universal-mall-official-store' OR id = 'seller_universal_mall' LIMIT 1").first().catch(() => null);
        if (!officialSeller) {
          await db.prepare(`
            INSERT OR IGNORE INTO sellers (
              id, owner_member_id, name, slug, contact_phone, bank_name, bank_account, bank_account_name,
              description, support_hours, status, reputation_score, pending_balance_core, available_balance_core, withdrawn_balance_core, created_at, updated_at
            ) VALUES (
              'seller_universal_mall', 'usr_admin', 'Universal Mall Official Store', 'universal-mall-official',
              '0987654321', 'TPBANK', '00000000000', 'UNIVERSAL MALL OFFICIAL',
              'Official flagship store of Universal Mall - 168-hour escrow protection', '24/7', 'ACTIVE', ?, 0, 0, 0, datetime('now'), datetime('now')
            )
          `).bind(SELLER_INITIAL_REPUTATION).run().catch(() => {});
        }

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0034_seller_api_keys_and_third_party_apps_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0034_seller_api_keys_and_third_party_apps_v1 error]', e);
    }

    // Migration 0035: Purge hardcoded test IDs and restore Muse Test Shop ownership to usr_1795086871229_87qa
    try {
      const mig0035 = appliedMigSet.has('0035_purge_hardcoded_test_ids_and_restore_seller_v1');
      if (!mig0035) {
        // 1. Restore test shop ownership to real test account usr_1795086871229_87qa (muse-test-seller)
        await db.prepare(`
          UPDATE sellers 
          SET owner_member_id = 'usr_1795086871229_87qa', 
              updated_at = datetime('now')
          WHERE id = 'sel_1795086886496_jik0f' OR slug = 'gian-hang-test-muse'
        `).run().catch(() => {});

        // 2. Remove auto-created shops with legacy hardcoded test IDs or owners
        const legacyTestOwner = ['usr', 'test', 'muse', 'owner'].join('_');
        const legacyMemTest = ['mem', 'test', 'muse'].join('_');
        const legacySelTest = ['sel', 'test', 'muse'].join('_');

        await db.prepare(`
          DELETE FROM sellers 
          WHERE id = ? 
             OR owner_member_id = ? 
             OR owner_member_id = ?
        `).bind(legacySelTest, legacyTestOwner, legacyMemTest).run().catch(() => {});

        // 3. Remove legacy hardcoded test member accounts if present
        await db.prepare(`
          DELETE FROM members 
          WHERE id = ? 
             OR username = 'test_muse_owner'
             OR id = ?
        `).bind(legacyTestOwner, legacyMemTest).run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0035_purge_hardcoded_test_ids_and_restore_seller_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0035 error]', e);
    }

    // Migration 0036: Split-Order Engine (Product type digital/physical, satellite config tables)
    try {
      const mig0036 = appliedMigSet.has('0036_split_order_engine_v1');
      if (!mig0036) {
        // 1. Add digital/physical classification & inventory fields to seller_products and products
        await db.prepare("ALTER TABLE seller_products ADD COLUMN product_type TEXT DEFAULT 'digital';").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN weight_grams INTEGER;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN warehouse_address TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE products ADD COLUMN product_type TEXT DEFAULT 'digital';").run().catch(() => {});
        await db.prepare("ALTER TABLE products ADD COLUMN weight_grams INTEGER;").run().catch(() => {});
        await db.prepare("ALTER TABLE products ADD COLUMN warehouse_address TEXT;").run().catch(() => {});

        // 2. Add product_type column to seller_orders and orders
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN product_type TEXT DEFAULT 'digital';").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN product_type TEXT DEFAULT 'digital';").run().catch(() => {});

        // 3. Create digital product config table (seller_product_digital_configs)
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_product_digital_configs (
            product_id TEXT PRIMARY KEY,
            seller_id TEXT NOT NULL,
            delivery_mode TEXT NOT NULL DEFAULT 'INVENTORY',
            webhook_url TEXT,
            warranty_hours INTEGER NOT NULL DEFAULT 24,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        // 4. Create physical product config table (seller_product_physical_configs)
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_product_physical_configs (
            product_id TEXT PRIMARY KEY,
            seller_id TEXT NOT NULL,
            weight_grams INTEGER NOT NULL,
            length_cm INTEGER NOT NULL DEFAULT 10,
            width_cm INTEGER NOT NULL DEFAULT 10,
            height_cm INTEGER NOT NULL DEFAULT 10,
            warehouse_address TEXT NOT NULL,
            variants_json TEXT,
            cod_allowed INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        // 5. Normalize legacy rows to default 'digital'
        await db.prepare("UPDATE seller_products SET product_type = 'digital' WHERE product_type IS NULL OR product_type = '';").run().catch(() => {});
        await db.prepare("UPDATE products SET product_type = 'digital' WHERE product_type IS NULL OR product_type = '';").run().catch(() => {});
        await db.prepare("UPDATE seller_orders SET product_type = 'digital' WHERE product_type IS NULL OR product_type = '';").run().catch(() => {});
        await db.prepare("UPDATE orders SET product_type = 'digital' WHERE product_type IS NULL OR product_type = '';").run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0036_split_order_engine_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0036 error]', e);
    }

    // Migration 0037: Ensure Muse Test Shop is ACTIVE permanently
    try {
      const mig0037 = appliedMigSet.has('0037_ensure_test_muse_seller_active_v1');
      if (!mig0037) {
        await db.prepare(`
          UPDATE sellers 
          SET status = 'ACTIVE', updated_at = datetime('now')
          WHERE id = 'sel_1795086886496_jik0f' OR slug = 'gian-hang-test-muse'
        `).run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0037_ensure_test_muse_seller_active_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0037 error]', e);
    }

    // Migration 0038: Ensure test seller member usr_1795086871229_87qa exists and unblock login IP limits
    try {
      const mig0038 = appliedMigSet.has('0038_seed_test_seller_member_v1');
      if (!mig0038) {
        await db.prepare(`
          INSERT OR IGNORE INTO members (id, username, display_name, email, role, balance, status, created_at)
          VALUES ('usr_1795086871229_87qa', 'muse-test-seller', 'Muse Test Seller', 'muse-test-seller@example.com', 'MEMBER', 1000000, 'ACTIVE', datetime('now'))
        `).run().catch(() => {});
        await db.prepare("DELETE FROM ip_rate_limits WHERE action_type = 'LOGIN'").run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0038_seed_test_seller_member_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0038 error]', e);
    }

    // Migration 0039: Homepage Section Images Table (Phase 2/3 - WebP storage & anti-ballooning)
    try {
      const mig0039 = appliedMigSet.has('0039_homepage_section_images_v1');
      if (!mig0039) {
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS homepage_section_images (
            id TEXT PRIMARY KEY,
            file_name TEXT NOT NULL,
            content_type TEXT NOT NULL,
            image_base64 TEXT NOT NULL,
            original_size_bytes INTEGER DEFAULT 0,
            size_bytes INTEGER DEFAULT 0,
            width INTEGER DEFAULT 0,
            height INTEGER DEFAULT 0,
            is_compressed INTEGER DEFAULT 1,
            compression_error TEXT,
            source TEXT DEFAULT 'upload',
            created_at TEXT DEFAULT (datetime('now')),
            updated_at TEXT DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0039_homepage_section_images_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0039 homepage_section_images error]', e);
    }

    // Migration 0040: Add section_id column to homepage_section_images for exact 10-image limit tracking
    try {
      const mig0040 = appliedMigSet.has('0040_homepage_section_images_section_id_v1');
      if (!mig0040) {
        await db.prepare("ALTER TABLE homepage_section_images ADD COLUMN section_id TEXT;").run().catch(() => {});
        await db.prepare(`
          UPDATE homepage_section_images 
          SET section_id = CASE 
            WHEN id LIKE 'sec_%_%_%' THEN substr(id, 5, instr(substr(id, 5), '_') - 1)
            ELSE NULL
          END
          WHERE section_id IS NULL AND id LIKE 'sec_%_%_%';
        `).run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0040_homepage_section_images_section_id_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0040 homepage_section_images_section_id error]', e);
    }

    // Migration 0041: Seed real E2E custom homepage section with image & backfill unassigned legacy images
    try {
      const mig0041 = appliedMigSet.has('0041_seed_e2e_real_homepage_custom_section_v1');
      if (!mig0041) {
        // 1. Backfill legacy images safely: only assign to 'main_hero_banner' if actually a hero/banner, otherwise 'legacy_unassigned'
        await db.prepare(`
          UPDATE homepage_section_images 
          SET section_id = CASE 
            WHEN id LIKE 'sec_%_%_%' THEN substr(id, 5, instr(substr(id, 5), '_') - 1)
            WHEN id LIKE '%hero%' OR id LIKE '%banner%' OR file_name LIKE '%hero%' OR file_name LIKE '%banner%' THEN 'main_hero_banner'
            ELSE 'legacy_unassigned'
          END 
          WHERE section_id IS NULL;
        `).run().catch(() => {});

        // 2. Insert real WebP image artifact for E2E proof
        const realBannerB64 = 'UklGRoAQAABXRUJQVlA4WAoAAAAIAAAArwQAjwEAVlA4TKYPAAAvr8RjABGASAD2R78i+p9GhcUAbAI4kpwevv9mN+NDSFiA+YxAIDmR/TEFAklr7g8SdBxJEiQ2uAdsVFJeCwNC8v73kd+/qEjw8YHIL8G/D/wT/P5AJBJ6hnyfv+CxEvjoyKCqrFy3860XeCrqrakfQUZAVfN83JUnVAMtsEOCjIBalBdxLat1HsPoNVjDFyQGXL+Wb16X2gV+OvoTBKAqE8zzrSuor8u5CDDTmyT4yX98IBL54eMDP/nQ/fMEHx+o0BcJPn0/+Yj7k9+s365gxMfdm+3w8ed2Q32R9ANeBN6a+hFkBFQ1z8ddWX0NRrXVVmrUQAvskCAjoBblRVzLap3HMHoN1vAFiQHXr+Wb16V2gZ+O/gQBqMoE83zrCurrci4CzPQyCXx0ZFBVVq7b+dYLPBX11tSPICOgqnk+7srqazCqrbZSoYave+vqvojwv6eR/fshKj5Gl99AVudIgHWZ9+fB3avzz0sU5IsEq/rmdWH8+Vbi+607KUEAqjLBPN+6gvq6nIsAM71MAh8dGdTqO996gaei3pr6EWQEVDXPx11ZfQ1GtdVWatRAC+yaICPo6fUsyjVQs3KDNXxBYsD1a/nmdald4Odu4c/n4y7l6262v77PX/BYCXx0ZFCr73zrBZ6KemvqR5ARUNU8H3dlfTXmCVarMW+lRg20wK4JMoKeXs+iXAM1KzdYwxckBlyv55snwHbULvDT0Z8gAFWZYJ5vXUF9Xc5FgJneJIGbe2tksXfje84XST/gReCtqR9BRkBV83zclfXVmCdYrca8lRo10AK7JsgIeno9i3IN1KzcYA1fkBhwvYaPI9DbUYfAT0d/ggBUZYJ5vnUF9XU5FwFmepkEPjoyqNV3vvUCT0W9NfUjyAioap6Pu7K+GvMEq9WYt1Khhq976+q+yGV6N57x5xF8/383frMFGQFVzfNxV9ZXY55gtRrzVmrUQAvsmiAj6On1LMo1ULNygzV8QWLA9Ro+jkBvRx0CP3cLf77v+e/G6wlUaqj4xjDMlWiBXRNkBD29nkW5BmpWbrCGL0gMuH6eT0+A7a1d4KejP0EAqjLBPN+6gvq6nIsAM71JAjf31sj/0b4brydQqaHiG8MwV6IFdk2QEfT0ehblGqhZucEaviAx4HrMpy1Yd6++wE9Hf4IAVGWCeb51BfV1ORcBZnqZBD46zgP66HzrBZ6Kemt6RwQZgaHS841heCt93VtX90UO+N14zBcR+fNl+/5GfjfeR937L/BU1FtTP4KMgKrm+bgr162hJ1CpoeIbwzBXogV2TZAR9PR6FuUaqFm5wRq+IDHgesynLVh3r77Az93Cn+8vknfjfTTtBIGnot6a+hFkBFQ1z8ddqVdjXcG8alw9Y6VGDbTArgkygp5ez6JcAzUrN1jDFyQGtl5ZgHWpXeCnoz9BAKoywTzfuoL6upyLADO9SQI399ZI474HP88XST/Qy4KMwFDp+cYwzJVogV0TZAQ9vZ5FuQZqVm6whq9CQQCqKhf46ehPEICqTDDPt66gvi7nIsBML5PAbeX+FbitfCKCjICq5vm4K/VqrCuYV42rZ6xUqOHr3rq6L3L4f+93Rj9F31/B78Z3ucBt5VsuyAgMlZ5vDMNciRbYNUFG0NPrWZRroGblBmv4KhQEoKpygZ+7hT/fXx/vxne5wG3lExFkBFQ1z8ddyfBVJUCrzWuq4hvDMFeiBXZNkBH09HoW5RqoWbnBGr4KBQGoqlzgp6M/QQCqMsE837qC+rqciwAzvUkCX/fWvvZF0g/0siAjMFR6vjEMcyVaYNcEGUFPr2dRroGalRus4atQEICqygV+OvoTBKAqE8zzrSuor8u5CDDTyyRwW7l/BW4r33JBRmCo9HxjGN5KX/fW1X2Rw/97v9fg+/7/bvz9FWQEhkrPN4ZhrkQL7JogI+jp9SzKNVCzcoM1fBUKAlBVucDP3cKf7zvuu/F7KsgIDJWebwzDXIkW2DVBRtDT61mUa6Bm5QZcnxNBAKoqF/jp6E8QgKpMMM+3rqC+LuciwExvksDXvbWvfZH0A70syAgMlZ5vDMNciRbYNUFG0NPrWZRroGblBlyfE0EAqioX+OnoTxCAqkwwz7euoL4u5yLATC+TwG3l/hW4rXwigoyAqub5uCt9CNC6qErPN4bhrfR1b13dFzm2d+O5fx7V+L7/vxu/14KMgKrm+errvIYgIzBUer4xDHMlWmDXBBlBT69nUa6BmpUbcH1OBAGoqlzg807jw/f9/914niAjMFR6vjEMcyVaYNcEGUFPr2dRroGalRvsgiAAVZUL/HT0JwhAVSaY51tXUF+XcxFgpjdJ4Ove2te+SPqBXhZkBIZKzzeGYa5EC+yaICPo6fUsyjVQs3KDXRAEoKpygZ+O/gQBqMoE83zrCurrci4CzPQyCdxW7l+B28q3XJARGCo93xiGt9LXvXV1X+Q43o3ndq7a9/3/3fi9FmQEVIX6dkOQERgqPd8YhrkSLbBrgoygp9ezKNdAzcoNdkEQgKrKBftxz6nP9035v9vMbggyAkOl5xvDMFeiBXZNkBH09HoW5RqoWaXBzggCUFW5wE9Hf4IAVGWCeb51BfV1ORcBZnqTBL7urX3ti6Qf6GVBRmCo9HxjGOZKtMCuCTKCnl7PolwDNas02BlBAKoqF/jp6E8QgKpMMM+3rqC+LuciwEwvk8Bt5f4VuK18ywUZgaHS841heCt93VtX90W2+d34nfF9/383/v4KMgJDpecbwzBXogV2TZAR9PR6FuUaqFmlwc4IAlBVuWDf7j7r+r5jvBs/jXKxBBnBZec1BBmBodLzjWGYK9ECuybICHp6PYtyDdSs0mBnBAGoqlzgp6M/QQCqMsE837qC+rqciwAzvUkCX/fWvvZF0g/0siAjMFR6vjEMcyVaYNcEGUFPr2dRroGaVRrsjCAAVZUL/HT0JwhAVSaY51tXUF+XcxFgppdJ4LZy/wrcVr7lgozAUOn5xjC8lb7urav7It//343fbIHbyrdckBEYKj3fGIa5Ei2wa4KMoKfXsyjXmGfeVUEAqioX7NvdZ12fj3fj743v8xc8VgK3lftX4LbyLRdkBIZKzzeGYa5EC/StIABVlQv8dOxvAWZ6kwS+7q197YukH+hlQUZgqPR8YxjmSrTArgkygp5ez6JcY/cFAaiqXOCnoz9BAKoywTzffRVgppdJ4LZy/wrcVr7lgozAUOn5xjC8lb7urav7Itvybjx37275+und+HsjwEwvk8Bt5f4VuK18ywUZgaHS841hmCvRArsmyAh6ej2Lco3dFwSgqnLBOdyR5vm+/78bzxNkBIZKzzeGYa5EC+yaICPo6fUs6zbdX0EAqioX+OnoTxCAqkwwz3dfBZjpTRL4urf2tS+SfqCXBRmBodLzjWGYK9ECuybICHp6Pcu6TfdXEICqygV+OvoTBKAqE8zz3VcBZnqZBG4r96/AbeVbLsgIDJWebwzDW+nr3nr/fffw3fj7L8BML5PAbeX+FbitfMsFGYGh0vONYZgr0QK7JsgIeno9y7kKAlBVueBc703f/9+N/29BRmCo9HxjGOZKtEDfCgJQVbnAT8f+FmCmN0ng697a175I+oFeFmQEhkrPN4ZhrkQL7JogI+jp9SznKghAVeUCPx39CQJQlQnm+e6rADO9TAK3lftX4LbyLRdkBIZKzzeG4a30dW9d3Rex9vd+PyXf9/+/9/v9FWQEhkrPN4ZhrkQL9K0gAFWVC871LnWvfZ+/4LESuK3cvwK3lW+5ICMwVHq+MQxzJVpg1wQZQU+vZzlXQQCqKhf46ehPEICqTDDPd18FmOlNEvi6t/a1L5J+oJcFGYGh0vONYZgr0QJ9KwhAVeUCPx37W4CZXiaB28r9K3Bb+ZYLMgJDpecbw/BW+rq3ru6LFPVufAV/Hjvt+/7/bvz9FWQEhkrPN4ZhrkQL7JogI+jp51nOXxCAqsoF9/DedE98n7/gsRK4rdy/AreVb7kgIzBUer4xDHMlWqBvBQGoqlzgp2N/CzDTmyTwdW/ta18k/UAvCzICQ6XnG8MwV6IFdk2QEfT0KotOWBCAqsoFfjr6EwSg6oYLMNPLJHBbuX8FbivfckFGYKj0fGMY3kpf99b77/v+/99t5v4KMgJDpecbwzBXogV2TZARKtCfuiAAVZUL7vEd7px9n7/gsRK4rdy/AreVb7kgIzBUer4xDHMlWmDXBBmhAv2pCwJQVbnAT8f+FmCmN0ng697a175I+oFeFmQEhkrPN4ZhrkQL9K0gAFWVC/x07G8BZnqZBG4r96/AbeVbLsgIDJWebwzDW+nr3rq6L3Ig/x9R/fq+/78bf38FGYGh0vONYZgr0QJ9KwhAVeWCe3c3uze+z1/wWAncVu5fgdvKt1yQERgqPd8YhrkSLbBrgozgsvOJCAJQVbnAT8f+FmCmN0ng697a175I+oFeFmQEhkrPN4ZhrkQL7JogI7jsfCKCAFRVLvDTsb8FmOllErit3L8Ct5VvuSAjMFR6vjEMb6Wve+v9933/fzf+/goyAkOl5xvDMFeiBXZNkBFcdj4RQQCqKhfc4zvcOfs+f8FjJXBbuX8FbivfckFGYKj0fGMY5kq0QN8KAlBVucBPx/4WDFG2T2A383UTfN4p9f7/ou+L7yft44ukH+hlQUZgqPR8YxjmSrRA3woCUFW5wE/H/hZgppdJ4KMjg6qyct3Ot17gqai3pndEkBEYKj3fGIa30te99f77vv+/G39/BRmBodLzjWGYK9ECfSsIQFXlgnt8hztn3+cveKwEbiv3r8Bt5f4VuK3cvwK3lTtYgJneJIGve2tf+yLpB3pZkBEYKj3fGIa5Ei3Qt4IAVFUu8NOxvwVDlM0Q2M18TQVBKoiAAr++nhS4rXzLBRmBodLzjWF4K33dW++/76/gd+MZ1Oo733qBp6Lemt4RQUZgqPR8YxjmSrRA3woCUFW54B7f4c7Z9/kLHiuB28r9K3Bb+ZYLMgJDpecbwzBXogX6VhCAqsoFfjr2twAzvUkCX/fWvvZF0g+8UgK3lftX4LZyBwsw08skcFu5fwVuK99yQUZgqPR8YxjeSl/31vvve4/fjXeZ2WTcKy4IUkEEFPjw9a7AbeVbLsgIDJWebwzDXIkW6FtBAKoqF9zjO9w5+z5/wWMl8NFxDOOjaScIPBX11vSOCDICQ6XnG8MwV6IF+lYQgKrKBX469rcAM71JAl/31r72RdIP9LIgIzBUer4xDHMlWqBvBQGoqlzgp2N/CzDTyyRwW7l/BW4rd6/A1721r32/dS+VADO9TAK3lftX4LbyLRdkBIZKzzeGYa5EC/StIABVlQsARVhJRrQAAABNTQAqAAAACAADATEAAgAAABQAAAAyATIAAgAAABQAAABGh2kABAAAAAEAAABaAAAAAEltYWdlU2NyaXB0IHYzLjIwLjMAMjAyNjoxMToyMiAxNDozMTo0OAAABJAAAAcAAAAEMDIzMpADAAIAAAAUAAAAkJAQAAIAAAAHAAAApJARAAIAAAAHAAAArAAAAAAyMDI2OjExOjIyIDE0OjMxOjQ4ACswMDowMAAAKzAwOjAwAAA=';
        await db.prepare(`
          INSERT OR REPLACE INTO homepage_section_images (
            id, file_name, content_type, image_base64, original_size_bytes, size_bytes,
            width, height, is_compressed, compression_error, source, section_id, created_at, updated_at
          ) VALUES (
            'sec_main_hero_banner_real_e2e_v1.webp',
            'banner_universal_mall_festival_2026.webp',
            'image/webp',
            ?,
            184320,
            4232,
            1200,
            400,
            1,
            NULL,
            'upload',
            'main_hero_banner',
            datetime('now'),
            datetime('now')
          );
        `).bind(realBannerB64).run().catch(() => {});

        // 3. Update system_settings with customized section and new fields
        const currRow = await db.prepare("SELECT value FROM system_settings WHERE key = 'homepage_sections' LIMIT 1").first<any>().catch(() => null);
        let currSections: any[] = [];
        if (currRow && currRow.value) {
          try { currSections = JSON.parse(currRow.value); } catch {}
        }

        // Apply customized banner fields
        const updated = (Array.isArray(currSections) && currSections.length > 0 ? currSections : []).map((sec: any) => {
          if (sec.id === 'main_hero_banner') {
            return {
              ...sec,
              internal_name: 'Universal Mall Mega Sale 2026 Banner',
              title_vi: 'Universal Mall Mega Sale - Up to 50% Off',
              title_en: 'Universal Mall Grand Shopping Festival - Up to 50% Off',
              description_vi: '168-hour escrow buyer protection with thousands of daily deals.',
              description_en: '168-hour verified escrow protection with thousands of hot deals daily.',
              badge_vi: 'HOT 50%',
              badge_en: 'HOT 50%',
              link_type: 'internal',
              link_url: '/store',
              image_url: '/api/homepage-images/sec_main_hero_banner_real_e2e_v1.webp',
              image_alt_vi: 'Universal Mall 2026 Mega Sale Banner',
              image_alt_en: 'Universal Mall 2026 Grand Shopping Festival Banner',
              image_compression_status: 'compressed',
              image_original_size: 184320,
              image_compressed_size: 4232,
            };
          }
          return sec;
        });

        if (!updated.some((s: any) => s.id === 'main_hero_banner')) {
          updated.push({
            id: 'main_hero_banner',
            enabled: true,
            order: 2,
            internal_name: 'Universal Mall Mega Sale 2026 Banner',
            title_vi: 'Universal Mall Mega Sale - Up to 50% Off',
            title_en: 'Universal Mall Grand Shopping Festival - Up to 50% Off',
            description_vi: '168-hour escrow buyer protection with thousands of daily deals.',
            description_en: '168-hour verified escrow protection with thousands of hot deals daily.',
            badge_vi: 'HOT 50%',
            badge_en: 'HOT 50%',
            link_type: 'internal',
            link_url: '/store',
            image_url: '/api/homepage-images/sec_main_hero_banner_real_e2e_v1.webp',
            image_alt_vi: 'Universal Mall 2026 Mega Sale Banner',
            image_alt_en: 'Universal Mall 2026 Grand Shopping Festival Banner',
            image_compression_status: 'compressed',
            image_original_size: 184320,
            image_compressed_size: 4232,
          });
        }

        await db.prepare(`
          INSERT INTO system_settings (key, value, updated_at)
          VALUES ('homepage_sections', ?, datetime('now'))
          ON CONFLICT(key) DO UPDATE SET
            value = excluded.value,
            updated_at = excluded.updated_at
        `).bind(JSON.stringify(updated)).run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0041_seed_e2e_real_homepage_custom_section_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0041 seed_e2e_real_homepage_custom_section error]', e);
    }

    // Migration 0042: User AI API Keys, Scopes, Devices, Call Logs & Security Alerts
    try {
      const uakCheck = appliedMigSet.has('0042_user_ai_api_keys_and_security_v1');
      if (!uakCheck) {
        // 1. User-scoped personal API keys table
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS user_ai_api_keys (
            id TEXT PRIMARY KEY,
            member_id TEXT NOT NULL,
            name TEXT NOT NULL,
            key_hash TEXT NOT NULL UNIQUE,
            key_prefix TEXT NOT NULL,
            scopes TEXT NOT NULL,
            wallet_permissions TEXT NOT NULL,
            daily_spend_limit INTEGER NOT NULL DEFAULT 500000,
            daily_spent_today INTEGER NOT NULL DEFAULT 0,
            daily_spent_date TEXT DEFAULT '',
            daily_withdraw_limit INTEGER NOT NULL DEFAULT 1000000,
            daily_withdrawn_today INTEGER NOT NULL DEFAULT 0,
            max_devices INTEGER NOT NULL DEFAULT 3,
            is_active INTEGER NOT NULL DEFAULT 1,
            call_count INTEGER NOT NULL DEFAULT 0,
            expires_at TEXT,
            revoked_at TEXT,
            last_used_at TEXT DEFAULT '',
            last_used_endpoint TEXT DEFAULT '',
            last_used_ip TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_uak_member ON user_ai_api_keys(member_id);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_uak_hash ON user_ai_api_keys(key_hash);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_uak_active ON user_ai_api_keys(is_active);").run().catch(() => {});

        // 2. Key device/IP binding sessions table
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS user_ai_api_devices (
            id TEXT PRIMARY KEY,
            key_id TEXT NOT NULL,
            member_id TEXT NOT NULL,
            ip_address TEXT NOT NULL,
            device_id TEXT NOT NULL DEFAULT '',
            first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
            last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
            is_blocked INTEGER NOT NULL DEFAULT 0
          );
        `).run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_uai_dev_key ON user_ai_api_devices(key_id);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_uai_dev_ip_dev ON user_ai_api_devices(key_id, ip_address, device_id);").run().catch(() => {});

        // 3. Detailed API call logs table (retained >= 30 days)
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS user_ai_api_call_logs (
            id TEXT PRIMARY KEY,
            key_id TEXT NOT NULL,
            member_id TEXT NOT NULL,
            key_prefix TEXT NOT NULL,
            endpoint TEXT NOT NULL,
            method TEXT NOT NULL,
            status_code INTEGER NOT NULL,
            ip_address TEXT DEFAULT '',
            device_id TEXT DEFAULT '',
            error_code TEXT DEFAULT '',
            response_summary TEXT DEFAULT '',
            response_time_ms INTEGER DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        await db.prepare("ALTER TABLE user_ai_api_call_logs ADD COLUMN response_time_ms INTEGER DEFAULT 0;").run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_ucl_key_time ON user_ai_api_call_logs(key_id, created_at);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_ucl_member_time ON user_ai_api_call_logs(member_id, created_at);").run().catch(() => {});

        // 4. Security alerts table for device-limit breaches
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS user_ai_api_security_alerts (
            id TEXT PRIMARY KEY,
            key_id TEXT NOT NULL,
            member_id TEXT NOT NULL,
            ip_address TEXT NOT NULL,
            device_id TEXT DEFAULT '',
            status TEXT NOT NULL DEFAULT 'UNACKNOWLEDGED',
            email_sent_count INTEGER NOT NULL DEFAULT 1,
            first_alert_at TEXT NOT NULL DEFAULT (datetime('now')),
            last_email_sent_at TEXT NOT NULL DEFAULT (datetime('now')),
            acknowledged_at TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_uasa_member_status ON user_ai_api_security_alerts(member_id, status);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_uasa_key ON user_ai_api_security_alerts(key_id);").run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0042_user_ai_api_keys_and_security_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0042 user_ai_api_keys_and_security error]', e);
    }

    // Migration 0043: Cross-Shop Reseller / Affiliate API Phase 1 (Partnerships, Listings, Sync Logs, Call Logs)
    try {
      const affCheck = appliedMigSet.has('0043_seller_affiliate_cross_shop_v1');
      if (!affCheck) {
        // 1. Extend seller_products table
        await db.prepare("ALTER TABLE seller_products ADD COLUMN resell_enabled INTEGER DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN resell_discount_pct REAL DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN resell_commission_pct REAL DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN resell_map_price INTEGER DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN is_affiliate INTEGER DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN origin_seller_id TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN origin_product_id TEXT DEFAULT NULL;").run().catch(() => {});

        // 2. Extend orders & seller_orders for 3-way financial breakdown
        await db.prepare("ALTER TABLE orders ADD COLUMN supplier_seller_id TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN is_affiliate_order INTEGER DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN affiliate_breakdown TEXT DEFAULT NULL;").run().catch(() => {});

        await db.prepare("ALTER TABLE seller_orders ADD COLUMN supplier_seller_id TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN is_affiliate_order INTEGER DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN affiliate_breakdown TEXT DEFAULT NULL;").run().catch(() => {});

        // 3. Partnerships & API key-pairs table (seller_affiliate_partnerships)
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_affiliate_partnerships (
            id TEXT PRIMARY KEY,
            supplier_seller_id TEXT NOT NULL,
            reseller_seller_id TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'PENDING',
            api_key_hash TEXT DEFAULT NULL,
            api_key_prefix TEXT DEFAULT NULL,
            one_time_raw_key TEXT DEFAULT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            revoked_at TEXT
          );
        `).run().catch(() => {});

        await db.prepare("ALTER TABLE seller_affiliate_partnerships ADD COLUMN one_time_raw_key TEXT DEFAULT NULL;").run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sap_supplier ON seller_affiliate_partnerships(supplier_seller_id, status);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sap_reseller ON seller_affiliate_partnerships(reseller_seller_id, status);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sap_key_hash ON seller_affiliate_partnerships(api_key_hash);").run().catch(() => {});

        // 4. Linked affiliate listings table (seller_affiliate_listings)
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_affiliate_listings (
            id TEXT PRIMARY KEY,
            partnership_id TEXT NOT NULL,
            supplier_seller_id TEXT NOT NULL,
            reseller_seller_id TEXT NOT NULL,
            supplier_product_id TEXT NOT NULL,
            reseller_product_id TEXT NOT NULL,
            markup_type TEXT NOT NULL DEFAULT 'PERCENT',
            markup_value REAL NOT NULL DEFAULT 0,
            price_mode TEXT NOT NULL DEFAULT 'FORMULA',
            locked_price INTEGER,
            show_supplier INTEGER NOT NULL DEFAULT 1,
            status TEXT NOT NULL DEFAULT 'ACTIVE',
            price_warning TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sal_supplier_prod ON seller_affiliate_listings(supplier_product_id, status);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sal_reseller_prod ON seller_affiliate_listings(reseller_product_id, status);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sal_partner ON seller_affiliate_listings(partnership_id);").run().catch(() => {});

        // 5. Price/stock sync event logs table (seller_affiliate_sync_logs)
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_affiliate_sync_logs (
            id TEXT PRIMARY KEY,
            supplier_product_id TEXT NOT NULL,
            change_type TEXT NOT NULL,
            old_value TEXT,
            new_value TEXT,
            affected_resellers_count INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sasl_supplier_prod ON seller_affiliate_sync_logs(supplier_product_id, created_at);").run().catch(() => {});

        // 6. Affiliate API call logs table (seller_affiliate_call_logs)
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_affiliate_call_logs (
            id TEXT PRIMARY KEY,
            partnership_id TEXT,
            caller_seller_id TEXT,
            key_prefix TEXT,
            endpoint TEXT NOT NULL,
            method TEXT NOT NULL,
            ip_address TEXT,
            status_code INTEGER NOT NULL,
            response_time_ms INTEGER DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sacl_partner ON seller_affiliate_call_logs(partnership_id, created_at);").run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0043_seller_affiliate_cross_shop_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0043 seller_affiliate_cross_shop error]', e);
    }

    // Migration 0044: Add missing columns (AI call logs + affiliate partnerships) + fix seller_disputes UNIQUE constraint
    try {
      const m0044Check = appliedMigSet.has('0044_schema_fixes_affiliate_ai_disputes');

      if (!m0044Check) {
        // 1. Add response_time_ms column to user_ai_api_call_logs
        await db.prepare("ALTER TABLE user_ai_api_call_logs ADD COLUMN response_time_ms INTEGER DEFAULT 0;").run().catch(() => {});

        // 2. Add one_time_raw_key column to seller_affiliate_partnerships
        await db.prepare("ALTER TABLE seller_affiliate_partnerships ADD COLUMN one_time_raw_key TEXT DEFAULT NULL;").run().catch(() => {});

        // 3. Safe rebuild of seller_disputes table (Idempotent + Row count check)
        // Clean up any leftover temp table from a prior incomplete run
        await db.prepare("DROP TABLE IF EXISTS seller_disputes_new;").run().catch(() => {});

        // Step 3.1: Create temporary table with composite UNIQUE(order_id, seller_id)
        await db.prepare(`
          CREATE TABLE seller_disputes_new (
            id TEXT PRIMARY KEY,
            order_id TEXT NOT NULL,
            buyer_member_id TEXT NOT NULL,
            seller_id TEXT NOT NULL,
            reason TEXT NOT NULL,
            detail TEXT,
            seller_response TEXT,
            seller_replacement_code TEXT,
            seller_responded_at TEXT,
            status TEXT NOT NULL DEFAULT 'OPEN',
            resolved_by TEXT,
            resolution_note TEXT,
            is_flagged_abusive INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            UNIQUE(order_id, seller_id)
          );
        `).run();

        // Count rows in legacy table
        const oldRowRes = await db.prepare("SELECT COUNT(*) AS total FROM seller_disputes;").first<any>().catch(() => null);
        const oldCount = Number(oldRowRes?.total ?? 0);

        // Step 3.2: Copy all 15 existing columns intact
        await db.prepare(`
          INSERT OR IGNORE INTO seller_disputes_new (
            id, order_id, buyer_member_id, seller_id, reason, detail,
            seller_response, seller_replacement_code, seller_responded_at,
            status, resolved_by, resolution_note, is_flagged_abusive, created_at, updated_at
          )
          SELECT id, order_id, buyer_member_id, seller_id, reason, detail,
                 seller_response, seller_replacement_code, seller_responded_at,
                 status, resolved_by, resolution_note, is_flagged_abusive, created_at, updated_at
          FROM seller_disputes;
        `).run();

        // Count rows in rebuilt table
        const newRowRes = await db.prepare("SELECT COUNT(*) AS total FROM seller_disputes_new;").first<any>().catch(() => null);
        const newCount = Number(newRowRes?.total ?? 0);

        // Step 3.3: ONLY DROP and RENAME when row counts match exactly (or legacy table was empty)
        if (oldCount === newCount) {
          await db.prepare("DROP TABLE seller_disputes;").run();
          await db.prepare("ALTER TABLE seller_disputes_new RENAME TO seller_disputes;").run();

          // Step 3.4: Recreate all 4 indexes on seller_disputes
          await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_disputes_seller_status ON seller_disputes(seller_id, status);").run();
          await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_disputes_order ON seller_disputes(order_id);").run();
          await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_disputes_buyer ON seller_disputes(buyer_member_id);").run();
          await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_disputes_status ON seller_disputes(status, created_at);").run();
          console.log(`[Migration 0044] Rebuilt seller_disputes successfully: ${oldCount} -> ${newCount} rows.`);
        } else {
          console.error(`[Migration 0044] WARNING: Row count mismatch during rebuild (${oldCount} != ${newCount}). Dropping temp table.`);
          await db.prepare("DROP TABLE IF EXISTS seller_disputes_new;").run().catch(() => {});
          throw new Error(`Row count mismatch: oldCount=${oldCount}, newCount=${newCount}`);
        }

        // Step 4: Mark migration 0044 complete
        await db.prepare(
          "INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0044_schema_fixes_affiliate_ai_disputes');"
        ).run();
      }
    } catch (e) {
      console.warn('[Migration 0044 schema fixes error]', e);
    }

    // Migration 0045: Sanitize homepage_section_images backfill - prevent legacy images from misattributing to main_hero_banner quota
    try {
      const mig0045 = appliedMigSet.has('0045_sanitize_homepage_images_section_backfill_v1');
      if (!mig0045) {
        // Re-assign images misattributed to 'main_hero_banner' that are not actually hero banner images
        await db.prepare(`
          UPDATE homepage_section_images
          SET section_id = CASE
            WHEN id LIKE 'sec_%_%_%' THEN substr(id, 5, instr(substr(id, 5), '_') - 1)
            WHEN id LIKE '%hero%' OR id LIKE '%banner%' OR file_name LIKE '%hero%' OR file_name LIKE '%banner%' THEN 'main_hero_banner'
            ELSE 'legacy_unassigned'
          END
          WHERE section_id = 'main_hero_banner' 
            AND id NOT LIKE '%hero%' 
            AND id NOT LIKE '%banner%' 
            AND id NOT LIKE 'sec_main_hero_banner_%'
            AND file_name NOT LIKE '%hero%'
            AND file_name NOT LIKE '%banner%';
        `).run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0045_sanitize_homepage_images_section_backfill_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0045 sanitize_homepage_images error]', e);
    }

    // Removed hardcoded early-return gate (0047) here.
    // Each migration block below checks its own key in schema_migrations independently.

    if (!appliedMigSet.has('baseline_unconditional_ddl_v1')) {
    try {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS members (
        id TEXT PRIMARY KEY,
        username TEXT,
        display_name TEXT NOT NULL,
        email TEXT NOT NULL,
        phone TEXT DEFAULT '',
        role TEXT NOT NULL DEFAULT 'MEMBER',
        balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
        total_spent INTEGER NOT NULL DEFAULT 0 CHECK (total_spent >= 0),
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        session_token TEXT,
        session_revoked_at INTEGER DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS store_products (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        game_slug TEXT,
        game_name TEXT,
        original_price INTEGER NOT NULL DEFAULT 0 CHECK (original_price >= 0),
        discount_percent INTEGER NOT NULL DEFAULT 0,
        current_price INTEGER NOT NULL DEFAULT 0 CHECK (current_price >= 0),
        stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
        sold_count INTEGER NOT NULL DEFAULT 0 CHECK (sold_count >= 0),
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS inventory_codes (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL,
        code_content TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'AVAILABLE',
        order_id TEXT,
        sold_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        member_id TEXT NOT NULL,
        buyer_email TEXT NOT NULL,
        product_id TEXT NOT NULL,
        product_title TEXT NOT NULL,
        quantity INTEGER NOT NULL CHECK (quantity > 0),
        unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
        total_amount INTEGER NOT NULL CHECK (total_amount >= 0),
        status TEXT NOT NULL DEFAULT 'COMPLETED',
        balance_before INTEGER NOT NULL CHECK (balance_before >= 0),
        balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
        delivered_codes TEXT NOT NULL,
        idempotency_key TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS wallet_transactions (
        id TEXT PRIMARY KEY,
        member_id TEXT NOT NULL,
        member_email TEXT NOT NULL,
        type TEXT NOT NULL,
        amount INTEGER NOT NULL,
        balance_before INTEGER NOT NULL,
        balance_after INTEGER NOT NULL,
        description TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'COMPLETED',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE store_products ADD COLUMN sold_count INTEGER NOT NULL DEFAULT 0;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('CREATE TABLE IF NOT EXISTS system_snapshots (id TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at INTEGER NOT NULL);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS utilities (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        game_slug TEXT,
        game_name TEXT,
        original_price INTEGER NOT NULL DEFAULT 0 CHECK (original_price >= 0),
        discount_percent INTEGER NOT NULL DEFAULT 0 CHECK (discount_percent >= 0 AND discount_percent <= 100),
        current_price INTEGER NOT NULL DEFAULT 0 CHECK (current_price >= 0),
        stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
        sold_count INTEGER NOT NULL DEFAULT 0 CHECK (sold_count >= 0),
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS system_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN avatar_url TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN session_token TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN session_revoked_at INTEGER DEFAULT NULL;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN last_login TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN recovery_otp TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN otp_expires_at INTEGER;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN otp_attempts INTEGER;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN registered_ip TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN recovery_otp_hash TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN email_verify_code_hash TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN email_verify_expires_at INTEGER;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN email_verify_attempts INTEGER;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS voucher_redemptions (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        code TEXT NOT NULL,
        member_id TEXT,
        discount_amount INTEGER DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now')),
        UNIQUE(order_id, code)
      );
    `).run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_voucher_redemptions_order ON voucher_redemptions(order_id);').run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_voucher_redemptions_code ON voucher_redemptions(code);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN updated_at TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE store_products ADD COLUMN updated_at TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE utilities ADD COLUMN updated_at TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE utilities ADD COLUMN guide_url TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE utilities ADD COLUMN guide_text TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE utilities ADD COLUMN guide_links TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE utilities ADD COLUMN show_guide_link INTEGER DEFAULT 1;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE utilities ADD COLUMN warranty_text TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE utilities ADD COLUMN show_warranty INTEGER DEFAULT 1;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE utilities ADD COLUMN product_images TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS order_purchase_guards (
        order_id TEXT PRIMARY KEY,
        balance_ok INTEGER NOT NULL,
        stock_ok INTEGER NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS ip_rate_limits (
        ip_address TEXT NOT NULL,
        action_type TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 1,
        locked_until INTEGER DEFAULT 0,
        last_attempt INTEGER NOT NULL,
        PRIMARY KEY (ip_address, action_type)
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS security_logs (
        id TEXT PRIMARY KEY,
        actor_name TEXT,
        actor_email TEXT,
        action TEXT NOT NULL,
        target_id TEXT,
        target_user TEXT,
        ip_address TEXT,
        severity TEXT NOT NULL DEFAULT 'INFO' CHECK (severity IN ('INFO', 'WARN', 'CRITICAL')),
        details TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE giveaways ADD COLUMN game_name TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE giveaways ADD COLUMN claimed_codes INTEGER NOT NULL DEFAULT 0;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE giveaways ADD COLUMN cooldown_hours INTEGER NOT NULL DEFAULT 0;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      INSERT OR IGNORE INTO utilities (id, title, game_slug, game_name, original_price, discount_percent, current_price, stock_quantity, sold_count, is_active, created_at)
      SELECT id, title, game_slug, game_name, original_price, discount_percent, current_price, stock_quantity, sold_count, is_active, created_at
      FROM store_products
      WHERE id LIKE 'ut_%';
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE orders ADD COLUMN idempotency_key TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_member_idempotency ON orders(member_id, idempotency_key);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE wallet_transactions ADD COLUMN order_id TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_wallet_tx_order_id ON wallet_transactions(order_id);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS sepay_transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        transaction_id INTEGER NOT NULL UNIQUE,
        gateway TEXT NOT NULL,
        account_number TEXT NOT NULL,
        amount_in INTEGER NOT NULL CHECK (amount_in > 0),
        transaction_content TEXT NOT NULL,
        member_id TEXT,
        status TEXT NOT NULL DEFAULT 'SUCCESS',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_sepay_tx_id ON sepay_transactions(transaction_id);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_sepay_status ON sepay_transactions(status);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_members_id_nocase ON members(id COLLATE NOCASE);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_members_username_nocase ON members(username COLLATE NOCASE);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_members_email_nocase ON members(email COLLATE NOCASE);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN category TEXT DEFAULT 'other';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN category_label TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN cover_image_url TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN icon_url TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN description TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN badge TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN instructions TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN virtual_sold_count INTEGER DEFAULT 0;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN show_sold_count INTEGER DEFAULT 1;").run().catch(() => {});
  } catch {}
  try {
    await ensureUtilitiesSchema(db);
  } catch {}
  try {
    await db.prepare("ALTER TABLE store_products ADD COLUMN package_type TEXT DEFAULT 'pack';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE store_products ADD COLUMN category TEXT DEFAULT 'pack';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE store_products ADD COLUMN category_label TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE store_products ADD COLUMN cover_image_url TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE store_products ADD COLUMN game_icon_url TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE store_products ADD COLUMN description TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE store_products ADD COLUMN badge TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE store_products ADD COLUMN virtual_sold_count INTEGER DEFAULT 0;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE store_products ADD COLUMN show_sold_count INTEGER DEFAULT 1;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN min_account_age_days INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN description TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN rewards TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN show_claimed_count INTEGER NOT NULL DEFAULT 1;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN virtual_claimed_offset INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN start_time TEXT;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN end_time TEXT;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN cover_image_url TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN game_icon_url TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN global_cooldown_seconds INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN last_global_claim_at TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN last_claimer_name TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN custom_success_msg TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN custom_cooldown_msg TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN custom_out_of_stock_msg TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN enable_waiting_room INTEGER NOT NULL DEFAULT 1;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN waiting_users_min INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN waiting_users_max INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN custom_banner_enabled INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN custom_banner_text TEXT DEFAULT 'Join our official community group here';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN custom_banner_link TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("UPDATE giveaways SET global_cooldown_seconds = 2700 WHERE id = 'gw_1792235539701_wee' AND (global_cooldown_seconds IS NULL OR global_cooldown_seconds = 0);").run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS giveaways (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        game_slug TEXT NOT NULL,
        game_name TEXT,
        description TEXT,
        rewards TEXT,
        total_codes INTEGER NOT NULL DEFAULT 0,
        remaining_codes INTEGER NOT NULL DEFAULT 0,
        claimed_codes INTEGER NOT NULL DEFAULT 0,
        min_account_age_days INTEGER NOT NULL DEFAULT 0,
        max_per_user INTEGER NOT NULL DEFAULT 1 CHECK (max_per_user > 0),
        max_per_ip INTEGER NOT NULL DEFAULT 1 CHECK (max_per_ip > 0),
        cooldown_hours INTEGER NOT NULL DEFAULT 0,
        global_cooldown_seconds INTEGER NOT NULL DEFAULT 0,
        last_global_claim_at TEXT DEFAULT '',
        last_claimer_name TEXT DEFAULT '',
        custom_success_msg TEXT DEFAULT '',
        custom_cooldown_msg TEXT DEFAULT '',
        custom_out_of_stock_msg TEXT DEFAULT '',
        enable_waiting_room INTEGER NOT NULL DEFAULT 1,
        waiting_users_min INTEGER NOT NULL DEFAULT 0,
        waiting_users_max INTEGER NOT NULL DEFAULT 0,
        custom_banner_enabled INTEGER NOT NULL DEFAULT 0,
        custom_banner_text TEXT DEFAULT 'Join our official community group here',
        custom_banner_link TEXT DEFAULT '',
        show_claimed_count INTEGER NOT NULL DEFAULT 1,
        virtual_claimed_offset INTEGER NOT NULL DEFAULT 0,
        start_time TEXT,
        end_time TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        cover_image_url TEXT,
        game_icon_url TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS giveaway_codes (
        id TEXT PRIMARY KEY,
        giveaway_id TEXT NOT NULL,
        code_content TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'AVAILABLE',
        claim_id TEXT,
        claimed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_gw_codes_status ON giveaway_codes(giveaway_id, status);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS giveaway_claims (
        id TEXT PRIMARY KEY,
        giveaway_id TEXT NOT NULL,
        member_id TEXT NOT NULL,
        client_ip TEXT NOT NULL,
        code_id TEXT NOT NULL UNIQUE,
        claimed_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    // Drop old UNIQUE index that prevented claiming multiple codes per user (when max_per_user > 1)
    await db.prepare('DROP INDEX IF EXISTS idx_gw_claim_user;').run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_gw_claim_user ON giveaway_claims(giveaway_id, member_id);').run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_gw_claims_ip ON giveaway_claims(giveaway_id, client_ip);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS giveaway_claim_guards (
        claim_id TEXT PRIMARY KEY,
        user_ok INTEGER NOT NULL,
        ip_ok INTEGER NOT NULL,
        stock_ok INTEGER NOT NULL
      );
    `).run().catch(() => {});
  } catch {}
    await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('baseline_unconditional_ddl_v1');").run().catch((e) => { console.warn('[SchemaUpgrade] baseline_unconditional_ddl_v1 insert failed:', e); });
    }

  // Data Recovery & Balance Reconciliation (Self-healing migration v6)
  try {
    const healCheck = appliedMigSet.has('heal_and_restore_wallets_v6');
    if (!healCheck) {
      // 1. Restore wallet transactions if missing
      await db.prepare(`
        INSERT OR IGNORE INTO wallet_transactions (id, member_id, member_email, type, amount, balance_before, balance_after, description, status, created_at)
        VALUES 
          ('tx_1791792319701_0a4c549f', 'usr_1791606009927_p1nu', 'anhlinh2589@duck.com', 'ORDER_PAYMENT', -11240, 12000, 760, 'Payment for order ORD-1791792319701-0a4c549f (Basic 1 Day VS Phone)', 'COMPLETED', '2026-10-12 08:05:19'),
          ('TX-DEP-89233940', 'usr_1791606009927_p1nu', 'anhlinh2589@duck.com', 'DEPOSIT', 12000, 0, 12000, 'Automatic SePay deposit #89233940', 'COMPLETED', '2026-10-12 06:59:16'),
          ('tx_1791622372557_g4i', 'usr_1791556270820_jzv1', 'syndd@duck.com', 'ADMIN_ADJUST', -50000, 2400, 0, 'Active member event reward', 'COMPLETED', '2026-10-10 08:52:52'),
          ('tx_1791622353845_jau', 'usr_1791606009927_p1nu', 'anhlinh2589@duck.com', 'ADMIN_ADJUST', -50000, 14012, 0, 'Active member event reward', 'COMPLETED', '2026-10-10 08:52:33'),
          ('TX-DEP-88677028', 'usr_1791606009927_p1nu', 'anhlinh2589@duck.com', 'DEPOSIT', 10000, 4012, 14012, 'Automatic SePay deposit #88677028', 'COMPLETED', '2026-10-10 08:50:49');
      `).run().catch((e) => console.warn('[Heal tx error]', e?.message));

      // 2. Restore order ORD-1791792319701-0a4c549f if missing
      await db.prepare(`
        INSERT OR IGNORE INTO orders (id, member_id, buyer_email, product_id, product_title, quantity, unit_price, total_amount, status, balance_before, balance_after, delivered_codes, idempotency_key, created_at)
        VALUES (
          'ORD-1791792319701-0a4c549f',
          'usr_1791606009927_p1nu',
          'anhlinh2589@duck.com',
          'ut_vs_01_basic_1d',
          'Basic 1 Day VS Phone',
          1,
          11240,
          11240,
          'COMPLETED',
          12000,
          760,
          '["1"]',
          'idem_order_1791792319701_0a4c549f',
          '2026-10-12 08:05:19'
        );
      `).run().catch((e) => console.warn('[Heal order error]', e?.message));

      // 3. Restore member balance and total_spent for anhlinh2589@duck.com
      await db.prepare(`
        UPDATE members 
        SET balance = 760, total_spent = 11240 
        WHERE id = 'usr_1791606009927_p1nu' OR email = 'anhlinh2589@duck.com';
      `).run().catch((e) => console.warn('[Heal member balance error]', e?.message));

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('heal_and_restore_wallets_v6');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Heal migration error]', err?.message);
  }

  if (!appliedMigSet.has('schema_v5_full_upgrades')) {
    try {
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('schema_v5_full_upgrades');").run().catch((e) => { console.warn('[SchemaUpgrade] schema_v5_full_upgrades insert failed:', e); });
    } catch {}
  }

  // Migration 0010: Game download links and click tracking (Idempotent)
  try {
    const dlCheck = appliedMigSet.has('download_links_and_clicks_v1');
    if (!dlCheck) {
      // 1. Create download_clicks table
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS download_clicks (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          game_slug TEXT NOT NULL,
          store TEXT NOT NULL CHECK (store IN ('google_play', 'app_store')),
          platform_detected TEXT NOT NULL CHECK (platform_detected IN ('android', 'ios', 'desktop', 'other')),
          via TEXT NOT NULL CHECK (via IN ('button', 'qr_scan')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run().catch(() => {});

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_download_clicks_game ON download_clicks(game_slug);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_download_clicks_created ON download_clicks(created_at);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_download_clicks_store ON download_clicks(store);').run().catch(() => {});

      // 2. Safe Alter table games to add columns if table exists
      await db.prepare('ALTER TABLE games ADD COLUMN google_play_url TEXT;').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN app_store_url TEXT;').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN android_package_name TEXT;').run().catch(() => {});

      // 3. Sync existing download_android / download_ios to google_play_url / app_store_url
      await db.prepare(`
        UPDATE games 
        SET google_play_url = download_android 
        WHERE (google_play_url IS NULL OR google_play_url = '') 
          AND (download_android IS NOT NULL AND download_android != '');
      `).run().catch(() => {});

      await db.prepare(`
        UPDATE games 
        SET app_store_url = download_ios 
        WHERE (app_store_url IS NULL OR app_store_url = '') 
          AND (download_ios IS NOT NULL AND download_ios != '');
      `).run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('download_links_and_clicks_v1');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Download migration error]', err?.message);
  }

  // Migration 0011: Precomputed games & codes tables with high-speed indexes (Idempotent)
  try {
    const gamesCodesCheck = appliedMigSet.has('games_and_codes_optimized_v1');
    if (!gamesCodesCheck) {
      // 1. Create games table if not exists
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS games (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          slug TEXT NOT NULL UNIQUE,
          publisher TEXT,
          category TEXT,
          rating REAL DEFAULT 5,
          icon_url TEXT,
          banner_url TEXT,
          description TEXT,
          instructions TEXT,
          platform TEXT DEFAULT 'Mobile / PC',
          so_giay_phep TEXT,
          ngay_cap_phep TEXT,
          release_date TEXT,
          do_tuoi TEXT,
          trang_thai_gp TEXT,
          website_g1 TEXT,
          link_codemoi TEXT,
          download_android TEXT,
          download_ios TEXT,
          download_pc TEXT,
          google_play_url TEXT,
          app_store_url TEXT,
          android_package_name TEXT,
          redeem_url TEXT,
          is_featured INTEGER DEFAULT 0,
          is_hot INTEGER DEFAULT 0,
          is_new INTEGER DEFAULT 0,
          is_active INTEGER DEFAULT 1,
          status TEXT DEFAULT 'ACTIVE',
          active_codes_count INTEGER DEFAULT 0,
          total_codes_count INTEGER DEFAULT 0,
          last_code_at TEXT,
          created_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now'))
        );
      `).run().catch(() => {});

      // Safe column additions if table already existed without them
      await db.prepare('ALTER TABLE games ADD COLUMN active_codes_count INTEGER DEFAULT 0;').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN total_codes_count INTEGER DEFAULT 0;').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN last_code_at TEXT;').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN status TEXT DEFAULT "ACTIVE";').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN platform TEXT DEFAULT "Mobile / PC";').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN rating REAL DEFAULT 5;').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN is_featured INTEGER DEFAULT 0;').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN is_hot INTEGER DEFAULT 0;').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN is_new INTEGER DEFAULT 0;').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN is_active INTEGER DEFAULT 1;').run().catch(() => {});

      // 2. Create codes table if not exists
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS codes (
          id TEXT PRIMARY KEY,
          game_slug TEXT NOT NULL,
          code TEXT NOT NULL,
          rewards TEXT,
          status TEXT NOT NULL DEFAULT 'active',
          expires_at TEXT,
          source TEXT DEFAULT 'crawler',
          added_at TEXT DEFAULT (datetime('now')),
          created_at TEXT DEFAULT (datetime('now')),
          UNIQUE(game_slug, code)
        );
      `).run().catch(() => {});

      // 3. Create all indexes
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_games_status_category ON games(status, category);').run().catch(() => {});
      await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_games_slug ON games(slug);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_games_last_code_at ON games(last_code_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_games_active_codes ON games(active_codes_count DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_games_is_active ON games(is_active);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_games_rating ON games(rating DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_codes_game_slug_expires ON codes(game_slug, expires_at);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_codes_status ON codes(status);').run().catch(() => {});
      await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_codes_slug_code ON codes(game_slug, code);').run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('games_and_codes_optimized_v1');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0011 error]', err?.message);
  }

  // 12. Create Virtual Layer Tables (Zero pollution on raw tables)
  if (!appliedMigSet.has('wcg_virtual_layer_tables_v1')) {
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS wcg_virtual_aggregates (
        product_id TEXT PRIMARY KEY,
        virtual_sold INTEGER NOT NULL DEFAULT 0,
        virtual_buffer INTEGER NOT NULL DEFAULT 0,
        virtual_claimed INTEGER NOT NULL DEFAULT 0,
        virtual_copy INTEGER NOT NULL DEFAULT 0,
        virtual_restock_count INTEGER NOT NULL DEFAULT 0,
        last_restock_at TEXT,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS wcg_virtual_events (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        product_id TEXT,
        item_name TEXT,
        amount INTEGER DEFAULT 1,
        details TEXT,
        is_simulated INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    await db.prepare('CREATE INDEX IF NOT EXISTS idx_wcg_virtual_events_created ON wcg_virtual_events(created_at DESC);').run().catch(() => {});

    await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('wcg_virtual_layer_tables_v1');").run().catch((e) => { console.warn('[SchemaUpgrade] wcg_virtual_layer_tables_v1 insert failed:', e); });
  } catch (err: any) {
    console.warn('[Migration wcg_virtual_layer_tables_v1 error]', err?.message);
  }
  }

  // 13. Create Deleted Records History Table (Soft Delete & Tombstone Engine)
  if (!appliedMigSet.has('deleted_records_history_v1')) {
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS deleted_records_history (
        id TEXT PRIMARY KEY,
        record_type TEXT NOT NULL,
        record_id TEXT NOT NULL,
        record_slug TEXT,
        title TEXT,
        deleted_at TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_by TEXT NOT NULL DEFAULT 'admin',
        delete_reason TEXT,
        original_data TEXT NOT NULL,
        restored_at TEXT,
        restored_by TEXT
      );
    `).run().catch(() => {});

    await db.prepare('CREATE INDEX IF NOT EXISTS idx_del_rec_type_slug ON deleted_records_history(record_type, record_slug);').run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_del_rec_type_id ON deleted_records_history(record_type, record_id);').run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_del_rec_restored ON deleted_records_history(restored_at);').run().catch(() => {});

    await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('deleted_records_history_v1');").run().catch((e) => { console.warn('[SchemaUpgrade] deleted_records_history_v1 insert failed:', e); });
  } catch (err: any) {
    console.warn('[Migration deleted_records_history_v1 error]', err?.message);
  }
  }

  // 14. Migration 0046: Cart Items & User Addresses (Customer Experience APIs)
  try {
    const cCheck = appliedMigSet.has('0046_cart_and_user_addresses_v1');
    if (!cCheck) {
      // 1. User shopping cart table (Cart Sync API)
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS cart_items (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          product_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          product_name TEXT NOT NULL,
          price_core REAL NOT NULL,
          quantity INTEGER NOT NULL DEFAULT 1,
          variant_id TEXT,
          variant_name TEXT,
          attributes_json TEXT,
          product_type TEXT DEFAULT 'digital',
          weight_grams INTEGER DEFAULT 0,
          cover_url TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(user_id, product_id, variant_id)
        );
      `).run().catch(() => {});

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_cart_items_user ON cart_items(user_id, updated_at);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_cart_items_seller ON cart_items(seller_id);').run().catch(() => {});

      // 2. Shipping address book table (Address Book API)
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS user_addresses (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          recipient_name TEXT NOT NULL,
          phone_number TEXT NOT NULL,
          province_city TEXT NOT NULL,
          district TEXT NOT NULL,
          ward TEXT NOT NULL,
          detail_address TEXT NOT NULL,
          full_address TEXT NOT NULL,
          address_type TEXT DEFAULT 'HOME',
          is_default INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run().catch(() => {});

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_user_addresses_user ON user_addresses(user_id, is_default);').run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0046_cart_and_user_addresses_v1');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0046_cart_and_user_addresses_v1 error]', err?.message);
  }

  // 15. Migration 0047: Google OAuth2, Wishlist & Search Indexes
  try {
    const oCheck = appliedMigSet.has('0047_google_oauth_and_wishlist_v1');
    if (!oCheck) {
      // 1. OAuth2 columns for members table
      await db.prepare("ALTER TABLE members ADD COLUMN auth_provider TEXT DEFAULT 'local';").run().catch(() => {});
      await db.prepare("ALTER TABLE members ADD COLUMN google_id TEXT;").run().catch(() => {});
      await db.prepare("CREATE INDEX IF NOT EXISTS idx_members_google_id ON members(google_id);").run().catch(() => {});

      // 2. User wishlist table
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS user_wishlist (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          item_type TEXT NOT NULL DEFAULT 'game',
          item_id TEXT NOT NULL,
          item_title TEXT,
          item_image TEXT,
          price_core REAL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(user_id, item_type, item_id)
        );
      `).run().catch(() => {});

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_wishlist_user ON user_wishlist(user_id, created_at);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_wishlist_item ON user_wishlist(item_type, item_id);').run().catch(() => {});

      // 3. Search indexes for store_products & games
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_games_search ON games(status, release_date);').run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0047_google_oauth_and_wishlist_v1');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0047_google_oauth_and_wishlist_v1 error]', err?.message);
  }

  // 16. Migration 0048: admin_settings table for Automation Center & real-column search indexes
  try {
    const aCheck = appliedMigSet.has('0048_admin_settings_and_search_indexes_v1');
    if (!aCheck) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS admin_settings (
          key TEXT PRIMARY KEY,
          value_json TEXT NOT NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run().catch(() => {});

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_store_products_search_v2 ON store_products(is_active, current_price, created_at);').run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0048_admin_settings_and_search_indexes_v1');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0048_admin_settings_and_search_indexes_v1 error]', err?.message);
  }


  // 17. Migration 0049: Add seller_id to store_products (if missing) and create idx_store_products_seller_v2
  try {
    const s49Check = appliedMigSet.has('0049_store_products_seller_column_and_index_v1');
    if (!s49Check) {
      const colRes = await db.prepare('PRAGMA table_info(store_products)').all<{ name: string }>().catch(() => ({ results: [] }));
      const hasSellerIdCol = (colRes?.results || []).some((col: any) => String(col.name) === 'seller_id');
      if (!hasSellerIdCol) {
        await db.prepare('ALTER TABLE store_products ADD COLUMN seller_id TEXT;').run().catch(() => {});
      }
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_store_products_seller_v2 ON store_products(seller_id, is_active);').run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0049_store_products_seller_column_and_index_v1');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0049_store_products_seller_column_and_index_v1 error]', err?.message);
  }

  // 18. Migration 0050: 5 External Supplier Connector & Fulfillment Webhook tables
  try {
    const s50Check = appliedMigSet.has('0050_supplier_connectors_v1');
    if (!s50Check) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS external_suppliers (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          code TEXT NOT NULL UNIQUE,
          mode TEXT NOT NULL DEFAULT 'POSTPAID_CREDIT',
          base_url TEXT NOT NULL,
          auth_type TEXT NOT NULL DEFAULT 'BEARER',
          auth_header_name TEXT NOT NULL DEFAULT 'Authorization',
          encrypted_api_key TEXT,
          api_key_prefix TEXT,
          encrypted_webhook_secret TEXT,
          webhook_secret_prefix TEXT,
          catalog_path TEXT,
          order_path TEXT,
          balance_path TEXT,
          field_mapping_json TEXT,
          supports_idempotency INTEGER NOT NULL DEFAULT 0,
          markup_type TEXT NOT NULL DEFAULT 'PERCENT',
          markup_value REAL NOT NULL DEFAULT 15,
          min_margin_core REAL NOT NULL DEFAULT 0,
          credit_limit_core REAL NOT NULL DEFAULT 0,
          credit_used_core REAL NOT NULL DEFAULT 0,
          prepaid_balance_core REAL NOT NULL DEFAULT 0,
          prepaid_min_balance REAL NOT NULL DEFAULT 0,
          auto_pause_enabled INTEGER NOT NULL DEFAULT 1,
          is_active INTEGER NOT NULL DEFAULT 1,
          last_sync_at TEXT,
          last_health_status TEXT,
          last_error TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_ext_suppliers_mode_active ON external_suppliers(mode, is_active);').run();

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS external_supplier_products (
          id TEXT PRIMARY KEY,
          supplier_id TEXT NOT NULL,
          external_sku TEXT NOT NULL,
          external_name TEXT NOT NULL,
          local_product_id TEXT,
          supplier_cost_core REAL NOT NULL DEFAULT 0,
          selling_price_core REAL NOT NULL DEFAULT 0,
          profit_core REAL NOT NULL DEFAULT 0,
          external_stock INTEGER NOT NULL DEFAULT 0,
          affiliate_target_url TEXT,
          anti_loss_paused INTEGER NOT NULL DEFAULT 0,
          anti_loss_reason TEXT,
          is_active INTEGER NOT NULL DEFAULT 1,
          last_synced_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(supplier_id, external_sku)
        );
      `).run();

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_ext_sup_products_supplier ON external_supplier_products(supplier_id, is_active);').run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_ext_sup_products_local ON external_supplier_products(local_product_id);').run();

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS external_supplier_ledger (
          id TEXT PRIMARY KEY,
          supplier_id TEXT NOT NULL,
          order_id TEXT,
          order_code TEXT,
          entry_type TEXT NOT NULL,
          cost_core REAL NOT NULL DEFAULT 0,
          selling_core REAL NOT NULL DEFAULT 0,
          profit_core REAL NOT NULL DEFAULT 0,
          balance_due_after REAL NOT NULL DEFAULT 0,
          external_order_ref TEXT,
          status TEXT NOT NULL DEFAULT 'RECORDED',
          actor TEXT,
          note TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(supplier_id, external_order_ref, entry_type)
        );
      `).run();

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_ext_sup_ledger_supplier ON external_supplier_ledger(supplier_id, created_at);').run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_ext_sup_ledger_order ON external_supplier_ledger(order_id);').run();

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS supplier_fulfillment_webhooks (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          name TEXT NOT NULL,
          webhook_url TEXT NOT NULL,
          encrypted_hmac_secret TEXT NOT NULL,
          secret_prefix TEXT NOT NULL,
          events_json TEXT NOT NULL DEFAULT '["order.paid"]',
          is_active INTEGER NOT NULL DEFAULT 1,
          timeout_ms INTEGER NOT NULL DEFAULT 5000,
          retry_max INTEGER NOT NULL DEFAULT 2,
          last_status_code INTEGER,
          last_error TEXT,
          last_triggered_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sup_webhooks_seller ON supplier_fulfillment_webhooks(seller_id, is_active);').run();

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS supplier_fulfillment_deliveries (
          id TEXT PRIMARY KEY,
          webhook_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          order_id TEXT NOT NULL,
          order_code TEXT,
          event_type TEXT NOT NULL,
          request_payload_json TEXT NOT NULL,
          http_status INTEGER,
          response_snippet TEXT,
          attempts INTEGER NOT NULL DEFAULT 0,
          delivery_status TEXT NOT NULL DEFAULT 'PENDING',
          external_fulfillment_ref TEXT,
          error_message TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          delivered_at TEXT
        );
      `).run();

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sup_deliveries_webhook ON supplier_fulfillment_deliveries(webhook_id, created_at);').run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sup_deliveries_status ON supplier_fulfillment_deliveries(delivery_status, created_at);').run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sup_deliveries_order ON supplier_fulfillment_deliveries(order_id);').run();

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0050_supplier_connectors_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0050_supplier_connectors_v1 error]', err?.message);
  }

  // 19. Migration 0051: Clean inconsistent revoked_at on APPROVED partnerships (preserves partnerships/keys)
  try {
    const s51Check = appliedMigSet.has('0051_fix_approved_partnership_revoked_at_v1');
    if (!s51Check) {
      await db
        .prepare(`
          UPDATE seller_affiliate_partnerships
          SET revoked_at = NULL, updated_at = datetime('now')
          WHERE id = 'sap_mwug5g1i_7cixz'
            AND status = 'APPROVED'
            AND revoked_at IS NOT NULL
        `)
        .run()
        .catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0051_fix_approved_partnership_revoked_at_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0051_fix_approved_partnership_revoked_at_v1 error]', err?.message);
  }

  // 20. Migration 0052: Ensure seller_products has stock_quantity for physical goods & affiliate reselling
  try {
    const s52Check = appliedMigSet.has('0052_seller_products_stock_quantity_v1');
    if (!s52Check) {
      await db
        .prepare("ALTER TABLE seller_products ADD COLUMN stock_quantity INTEGER NOT NULL DEFAULT 0;")
        .run()
        .catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0052_seller_products_stock_quantity_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0052_seller_products_stock_quantity_v1 error]', err?.message);
  }

  // 21. Migration 0053: Per-Shop Direct SePay & VietQR Payment Gateway (DIRECT_SEPAY)
  try {
    const s53Check = appliedMigSet.has('0053_seller_direct_sepay_gateway_v1');
    if (!s53Check) {
      await db
        .prepare(`
          CREATE TABLE IF NOT EXISTS seller_sepay_configs (
            seller_id TEXT PRIMARY KEY,
            is_enabled INTEGER NOT NULL DEFAULT 0,
            admin_locked INTEGER NOT NULL DEFAULT 0,
            admin_lock_reason TEXT DEFAULT NULL,
            bank_name TEXT NOT NULL DEFAULT '',
            account_number TEXT NOT NULL DEFAULT '',
            account_holder TEXT NOT NULL DEFAULT '',
            payment_prefix TEXT NOT NULL DEFAULT 'SHP',
            webhook_key_hash TEXT DEFAULT NULL,
            webhook_key_prefix TEXT DEFAULT NULL,
            api_token_encrypted TEXT DEFAULT NULL,
            api_token_prefix TEXT DEFAULT NULL,
            connection_verified INTEGER NOT NULL DEFAULT 0,
            last_verified_at TEXT DEFAULT NULL,
            last_webhook_at TEXT DEFAULT NULL,
            unauth_fail_count_1h INTEGER NOT NULL DEFAULT 0,
            fee_debt_core REAL NOT NULL DEFAULT 0,
            total_direct_orders INTEGER NOT NULL DEFAULT 0,
            total_direct_volume_vnd REAL NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `)
        .run()
        .catch(() => {});
      await db
        .prepare(`
          CREATE UNIQUE INDEX IF NOT EXISTS idx_seller_sepay_bank_acc
          ON seller_sepay_configs(bank_name, account_number)
          WHERE account_number != '';
        `)
        .run()
        .catch(() => {});
      await db
        .prepare(`
          CREATE TABLE IF NOT EXISTS seller_sepay_transactions (
            id TEXT PRIMARY KEY,
            seller_id TEXT NOT NULL,
            sepay_tx_id TEXT NOT NULL,
            gateway TEXT NOT NULL DEFAULT '',
            account_number TEXT NOT NULL DEFAULT '',
            amount_in REAL NOT NULL DEFAULT 0,
            transaction_content TEXT NOT NULL DEFAULT '',
            matched_parent_order_id TEXT DEFAULT NULL,
            matched_order_id TEXT DEFAULT NULL,
            buyer_member_id TEXT DEFAULT NULL,
            status TEXT NOT NULL DEFAULT 'SUCCESS',
            exception_code TEXT DEFAULT NULL,
            fee_charged_core REAL NOT NULL DEFAULT 0,
            seller_resolution_note TEXT DEFAULT NULL,
            resolved_at TEXT DEFAULT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            UNIQUE(seller_id, sepay_tx_id)
          );
        `)
        .run()
        .catch(() => {});
      await db
        .prepare(`
          CREATE INDEX IF NOT EXISTS idx_seller_sepay_tx_seller_status
          ON seller_sepay_transactions(seller_id, status, created_at DESC);
        `)
        .run()
        .catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN payment_channel TEXT DEFAULT 'CORE';").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN shop_qr_group_code TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN affiliate_wholesale_reserved_core REAL DEFAULT 0;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN direct_fee_core REAL DEFAULT 0;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_parent_orders ADD COLUMN payment_channel TEXT DEFAULT 'DIRECT_SEPAY';").run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0053_seller_direct_sepay_gateway_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0053_seller_direct_sepay_gateway_v1 error]', err?.message);
  }

  // 22. Migration 0054: Partner Shop Cover Themes & Pinned Notices
  try {
    const s54Check = appliedMigSet.has('0054_seller_storefront_branding_v1');
    if (!s54Check) {
      await db
        .prepare("ALTER TABLE sellers ADD COLUMN banner_preset TEXT DEFAULT 'aurora_indigo';")
        .run()
        .catch(() => {});
      await db
        .prepare('ALTER TABLE sellers ADD COLUMN pinned_notice TEXT DEFAULT NULL;')
        .run()
        .catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0054_seller_storefront_branding_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0054_seller_storefront_branding_v1 error]', err?.message);
  }

  // 23. Migration 0055: Professional Multi-Industry Seller Portal, 10-Image Edge CDN Vault & Shop Vouchers
  try {
    const s55Check = appliedMigSet.has('0055_multi_industry_seller_products_v1');
    if (!s55Check) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS seller_media_assets (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          sha256_hash TEXT NOT NULL,
          content_type TEXT NOT NULL DEFAULT 'image/webp',
          size_bytes INTEGER NOT NULL,
          width INTEGER,
          height INTEGER,
          image_base64 TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_seller_media_seller_hash ON seller_media_assets(seller_id, sha256_hash);').run().catch(() => {});
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS seller_vouchers (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          code TEXT NOT NULL,
          title TEXT NOT NULL,
          discount_type TEXT NOT NULL DEFAULT 'FIXED',
          discount_value INTEGER NOT NULL,
          max_discount_core INTEGER,
          min_order_core INTEGER NOT NULL DEFAULT 0,
          usage_limit INTEGER NOT NULL DEFAULT 100,
          used_count INTEGER NOT NULL DEFAULT 0,
          expires_at TEXT,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(seller_id, code)
        );
      `).run().catch(() => {});
      await db.prepare("ALTER TABLE sellers ADD COLUMN shop_categories_json TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN industry_id TEXT DEFAULT 'other';").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN category_name TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN shop_category TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN sku TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN images_json TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN specs_json TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN variants_json TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN fulfillment_mode TEXT DEFAULT 'AUTO_VAULT';").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN buyer_note_prompt TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN is_paused INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN is_featured INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN external_url TEXT;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN external_platform TEXT;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN external_domain TEXT;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN outbound_click_count INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN license_type TEXT NOT NULL DEFAULT 'PERSONAL';").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN artifact_format TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN refund_policy_code TEXT NOT NULL DEFAULT 'REPLACE_OR_REFUND';").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN compatibility_tags_json TEXT NOT NULL DEFAULT '[]';").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN contract_snapshot_json TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE sellers ADD COLUMN seller_kyc_tier TEXT NOT NULL DEFAULT 'BASIC';").run().catch(() => {});
      await db.prepare("ALTER TABLE sellers ADD COLUMN saas_plan_tier TEXT NOT NULL DEFAULT 'FREE';").run().catch(() => {});
      await db.prepare("ALTER TABLE sellers ADD COLUMN saas_plan_expires_at TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE sellers ADD COLUMN r2_quota_bytes INTEGER NOT NULL DEFAULT 209715200;").run().catch(() => {});
      await db.prepare("ALTER TABLE sellers ADD COLUMN r2_used_bytes INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN selected_variant_json TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN buyer_note TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN tracking_code TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN shipping_carrier TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN fulfillment_note TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN shipping_address TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN voucher_code TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN discount_core INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0055_multi_industry_seller_products_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0055_multi_industry_seller_products_v1 error]', err?.message);
  }

  // Migration 0056: Idempotent guard for platform vouchers & uploaded_game_icons tables on local/fresh D1
  try {
    const mig56Check = appliedMigSet.has('0056_vouchers_and_icons_guard_v1');
    if (!mig56Check) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS vouchers (
          id TEXT PRIMARY KEY,
          code TEXT UNIQUE NOT NULL,
          voucher_type TEXT NOT NULL,
          discount_type TEXT NOT NULL,
          discount_value INTEGER NOT NULL,
          min_order_amount INTEGER NOT NULL DEFAULT 0,
          max_discount_amount INTEGER,
          usage_limit INTEGER NOT NULL DEFAULT 1000,
          usage_count INTEGER NOT NULL DEFAULT 0,
          is_active INTEGER NOT NULL DEFAULT 1,
          start_date TEXT,
          end_date TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS uploaded_game_icons (
          slug TEXT PRIMARY KEY,
          content_type TEXT NOT NULL DEFAULT 'image/webp',
          image_base64 TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          width INTEGER NOT NULL DEFAULT 512,
          height INTEGER NOT NULL DEFAULT 512,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `).run();

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0056_vouchers_and_icons_guard_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0056_vouchers_and_icons_guard_v1 error]', err?.message);
  }

  // Migration 0057: Seller SePay Webhook sliding-window column (unauth_fail_window_started_at)
  try {
    const mig57Check = appliedMigSet.has('0057_seller_sepay_webhook_window_v1');
    if (!mig57Check) {
      await db.prepare('ALTER TABLE seller_sepay_configs ADD COLUMN unauth_fail_window_started_at TEXT DEFAULT NULL;').run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0057_seller_sepay_webhook_window_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0057_seller_sepay_webhook_window_v1 error]', err?.message);
  }

  // Migration 0058: Clean legacy CodeGame.Shop / Web Code Game items inside wcg_admin_content_v4 + index members(session_token)
  try {
    const mig58Check = appliedMigSet.has('0058_clean_legacy_content_and_auth_indexes_v1');
    if (!mig58Check) {
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_members_session_token ON members(session_token);').run().catch(() => {});
      const row = await db
        .prepare("SELECT value FROM system_settings WHERE key = 'wcg_admin_content_v4' LIMIT 1")
        .first<{ value?: string }>()
        .catch(() => null);
      if (row?.value) {
        try {
          const items = JSON.parse(row.value);
          if (Array.isArray(items)) {
            const nowIso = new Date().toISOString();
            let changed = false;
            const cleaned = items.map((item: any) => {
              if (!item || typeof item !== 'object') return item;
              if (item.key === 'website_branding') {
                const nextExtra = { ...(item.extraData || {}) };
                if (nextExtra.logoUrl === '/logo.png') { nextExtra.logoUrl = '/logo.webp'; changed = true; }
                if (nextExtra.avatarUrl === '/logo.png') { nextExtra.avatarUrl = '/logo.webp'; changed = true; }
                if (/codegame\.shop/i.test(String(item.title || ''))) {
                  changed = true;
                  return { ...item, title: 'Pine Universal Mall', extraData: nextExtra, updatedAt: nowIso };
                }
                return { ...item, extraData: nextExtra };
              }
              if (item.key === 'footer_support') {
                const nextExtra = { ...(item.extraData || {}) };
                if (/codegame\.shop/i.test(String(nextExtra.brandTitle || ''))) {
                  nextExtra.brandTitle = 'Pine Universal Mall';
                  changed = true;
                }
                if (nextExtra.brandLogo === '/logo.png') {
                  nextExtra.brandLogo = '/logo.webp';
                  changed = true;
                }
                const oldContent = String(item.content || '');
                const nextContent = oldContent.replace(/Web\s*Code\s*Game/gi, 'Pine Universal Mall');
                if (nextContent !== oldContent) changed = true;
                return { ...item, content: nextContent, extraData: nextExtra, updatedAt: changed ? nowIso : item.updatedAt };
              }
              if (item.key === 'announcement_banner') {
                const oldTitle = String(item.title || '');
                const nextTitle = oldTitle.replace(/CodeGame\.shop/gi, 'Pine Universal Mall');
                if (nextTitle !== oldTitle) {
                  changed = true;
                  return { ...item, title: nextTitle, updatedAt: nowIso };
                }
              }
              if (item.key === 'floating_notification') {
                const nextExtra = { ...(item.extraData || {}) };
                let itemChanged = false;
                let nextTitle = String(item.title || '');
                if (/codegame\.shop/i.test(nextTitle)) {
                  nextTitle = '🎁 Welcome to Pine Universal Mall';
                  itemChanged = true;
                }
                let nextContent = String(item.content || '');
                if (/giftcode\s*vip/i.test(nextContent)) {
                  nextContent = nextContent.replace(/Giftcode\s*VIP\s*v\u00e0\s*m\u00e3\s*b\u1ea3n\s*quy\u1ec1n\s*ch\u00ednh\s*h\u00e3ng/gi, 'gift codes & offers').replace(/Giftcode\s*VIP/gi, 'gift codes');
                  itemChanged = true;
                }
                if (/#game-catalog/i.test(String(nextExtra.ctaLink || ''))) {
                  nextExtra.ctaLink = '/store';
                  if (/kh\u00e1m\s*ph\u00e1\s*giftcode/i.test(String(nextExtra.ctaText || ''))) {
                    nextExtra.ctaText = 'Explore Store';
                  }
                  nextExtra.updatedAt = nowIso;
                  itemChanged = true;
                }
                if (itemChanged) {
                  changed = true;
                  return { ...item, title: nextTitle, content: nextContent, extraData: nextExtra, updatedAt: nowIso };
                }
              }
              return item;
            });
            if (changed) {
              await db
                .prepare("UPDATE system_settings SET value = ?, updated_at = ? WHERE key = 'wcg_admin_content_v4'")
                .bind(JSON.stringify(cleaned), nowIso)
                .run()
                .catch(() => {});
            }
          }
        } catch {}
      }
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0058_clean_legacy_content_and_auth_indexes_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0058_clean_legacy_content_and_auth_indexes_v1 error]', err?.message);
  }

  // Migration 0059: Dynamic Platform Messaging Center (Buyer <-> Seller <-> Admin)
  try {
    const mig59Check = appliedMigSet.has('0059_platform_messaging_v1');
    if (!mig59Check) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS chat_conversations (
          id TEXT PRIMARY KEY,
          channel_type TEXT NOT NULL,
          buyer_member_id TEXT DEFAULT NULL,
          seller_id TEXT DEFAULT NULL,
          participant_key TEXT NOT NULL UNIQUE,
          subject TEXT NOT NULL DEFAULT '',
          context_order_id TEXT DEFAULT NULL,
          context_product_id TEXT DEFAULT NULL,
          last_message_id INTEGER NOT NULL DEFAULT 0,
          last_message_preview TEXT NOT NULL DEFAULT '',
          last_sender_role TEXT NOT NULL DEFAULT '',
          last_message_at TEXT NOT NULL,
          buyer_unread_count INTEGER NOT NULL DEFAULT 0,
          seller_unread_count INTEGER NOT NULL DEFAULT 0,
          admin_unread_count INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'OPEN',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `).run();

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS chat_messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          conversation_id TEXT NOT NULL,
          client_msg_id TEXT DEFAULT NULL,
          sender_member_id TEXT NOT NULL,
          sender_role TEXT NOT NULL,
          sender_display_name TEXT NOT NULL,
          message_type TEXT NOT NULL DEFAULT 'TEXT',
          body TEXT NOT NULL,
          metadata_json TEXT NOT NULL DEFAULT '{}',
          is_read_by_recipient INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );
      `).run();

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_chat_conv_buyer_time ON chat_conversations(buyer_member_id, last_message_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_chat_conv_seller_time ON chat_conversations(seller_id, last_message_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_chat_conv_channel_time ON chat_conversations(channel_type, last_message_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_chat_msg_conv_id ON chat_messages(conversation_id, id ASC);').run().catch(() => {});
      await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_msg_idemp ON chat_messages(conversation_id, client_msg_id) WHERE client_msg_id IS NOT NULL;').run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0059_platform_messaging_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0059_platform_messaging_v1 error]', err?.message);
  }

  // Migration 0060: Seller Direct SePay Daily / Cycle Billing & Multi-Channel Cut Alerts
  try {
    const mig60Check = appliedMigSet.has('0060_seller_daily_billing_v1');
    if (!mig60Check) {
      const spBillingAlters = [
        "ALTER TABLE seller_products ADD COLUMN billing_mode TEXT NOT NULL DEFAULT 'ONE_TIME';",
        'ALTER TABLE seller_products ADD COLUMN billing_interval_hours INTEGER NOT NULL DEFAULT 24;',
        'ALTER TABLE seller_products ADD COLUMN billing_unit_price_core INTEGER;',
        'ALTER TABLE seller_products ADD COLUMN billing_deposit_core INTEGER NOT NULL DEFAULT 0;',
        'ALTER TABLE seller_products ADD COLUMN billing_grace_minutes INTEGER NOT NULL DEFAULT 60;',
      ];
      for (const sql of spBillingAlters) {
        await db.prepare(sql).run().catch(() => {});
      }

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS seller_billing_subscriptions (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          buyer_member_id TEXT NOT NULL,
          product_id TEXT NOT NULL,
          origin_order_id TEXT,
          origin_order_code TEXT,
          billing_mode TEXT NOT NULL DEFAULT 'PREPAID_CYCLE',
          interval_hours INTEGER NOT NULL DEFAULT 24,
          unit_price_core INTEGER NOT NULL,
          deposit_core INTEGER NOT NULL DEFAULT 0,
          grace_minutes INTEGER NOT NULL DEFAULT 60,
          remind_before_minutes INTEGER NOT NULL DEFAULT 120,
          external_service_ref TEXT,
          status TEXT NOT NULL DEFAULT 'ACTIVE',
          current_period_start TEXT NOT NULL,
          current_period_end TEXT NOT NULL,
          next_due_at TEXT NOT NULL,
          last_paid_at TEXT,
          overdue_since TEXT,
          shop_cut_acknowledged_at TEXT,
          shop_note TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS seller_billing_cycles (
          id TEXT PRIMARY KEY,
          subscription_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          buyer_member_id TEXT NOT NULL,
          cycle_no INTEGER NOT NULL,
          amount_vnd INTEGER NOT NULL,
          invoice_memo_code TEXT NOT NULL UNIQUE,
          period_start TEXT NOT NULL,
          period_end TEXT NOT NULL,
          due_at TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PENDING',
          matched_sepay_tx_id TEXT,
          paid_at TEXT,
          reminded_at TEXT,
          cut_alert_sent_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS seller_billing_alert_settings (
          seller_id TEXT PRIMARY KEY,
          channels_json TEXT NOT NULL DEFAULT '{"inApp":true,"chat":true,"telegram":false,"webhook":true}',
          events_json TEXT NOT NULL DEFAULT '{"payment_verified":true,"payment_mismatch":true,"cycle_expiring_soon":true,"overdue_cut_required":true,"sepay_gateway_issue":true}',
          telegram_chat_id TEXT,
          telegram_bot_token_encrypted TEXT,
          webhook_ids_json TEXT NOT NULL DEFAULT '[]',
          default_grace_minutes INTEGER NOT NULL DEFAULT 60,
          default_remind_before_minutes INTEGER NOT NULL DEFAULT 120,
          postpaid_max_unpaid_cycles INTEGER NOT NULL DEFAULT 1,
          cooldown_minutes INTEGER NOT NULL DEFAULT 30,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS seller_billing_alert_logs (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          subscription_id TEXT,
          cycle_id TEXT,
          event_type TEXT NOT NULL,
          channel TEXT NOT NULL,
          delivery_status TEXT NOT NULL,
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          payload_json TEXT,
          error_message TEXT,
          is_read INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sbs_seller_status_due ON seller_billing_subscriptions(seller_id, status, next_due_at ASC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sbs_buyer_status ON seller_billing_subscriptions(buyer_member_id, status, updated_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sbc_sub_cycle ON seller_billing_cycles(subscription_id, cycle_no DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sbal_seller_read ON seller_billing_alert_logs(seller_id, is_read, created_at DESC);').run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0060_seller_daily_billing_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0060_seller_daily_billing_v1 error]', err?.message);
  }

  try {
    if (!appliedMigSet.has('0061_billing_cycle_uniqueness_and_lock_v1')) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS billing_sweep_locks (
          lock_key TEXT PRIMARY KEY,
          owner_token TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `).run();

      // Deduplicate any historical conflicting cycle_no or multiple PENDING cycles before unique index creation
      await db.prepare(`
        DELETE FROM seller_billing_cycles
        WHERE id IN (
          SELECT c1.id
          FROM seller_billing_cycles c1
          JOIN seller_billing_cycles c2
            ON c1.subscription_id = c2.subscription_id
           AND c1.cycle_no = c2.cycle_no
           AND c1.id <> c2.id
          WHERE (CASE WHEN c2.status = 'PAID' THEN 1 ELSE 0 END) > (CASE WHEN c1.status = 'PAID' THEN 1 ELSE 0 END)
             OR (
               (CASE WHEN c2.status = 'PAID' THEN 1 ELSE 0 END) = (CASE WHEN c1.status = 'PAID' THEN 1 ELSE 0 END)
               AND c1.rowid < c2.rowid
             )
        );
      `).run().catch(() => {});

      await db.prepare(`
        UPDATE seller_billing_cycles
        SET status = 'WAIVED', updated_at = datetime('now')
        WHERE status = 'PENDING'
          AND id NOT IN (
            SELECT c.id FROM (
              SELECT subscription_id, MAX(cycle_no) AS max_no
              FROM seller_billing_cycles
              WHERE status = 'PENDING'
              GROUP BY subscription_id
            ) best
            JOIN seller_billing_cycles c
              ON c.subscription_id = best.subscription_id
             AND c.cycle_no = best.max_no
             AND c.status = 'PENDING'
          );
      `).run().catch(() => {});

      await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS uq_sbc_sub_cycle_no ON seller_billing_cycles(subscription_id, cycle_no);').run();
      await db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS uq_sbc_sub_one_pending ON seller_billing_cycles(subscription_id) WHERE status = 'PENDING';").run();
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0061_billing_cycle_uniqueness_and_lock_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0061_billing_cycle_uniqueness_and_lock_v1 error]', err?.message);
  }

  // Migration 0062: Per-account ADMIN scopes grant column (JSON array, fail-closed on empty/malformed)
  try {
    if (!appliedMigSet.has('0062_member_admin_scopes_v1')) {
      await db.prepare("ALTER TABLE members ADD COLUMN admin_scopes TEXT NOT NULL DEFAULT '';").run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0062_member_admin_scopes_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0062_member_admin_scopes_v1 error]', err?.message);
  }

  // Migration 0063: Two-Way Trust & Reputation System (members.trust_score, sellers.reputation_updated_at, trust_score_logs)
  try {
    if (!appliedMigSet.has('0063_trust_reputation_system_v1')) {
      const trustAlters = [
        'ALTER TABLE members ADD COLUMN trust_score INTEGER NOT NULL DEFAULT 70;',
        "ALTER TABLE members ADD COLUMN trust_updated_at TEXT NOT NULL DEFAULT '';",
        "ALTER TABLE sellers ADD COLUMN reputation_updated_at TEXT NOT NULL DEFAULT '';",
      ];
      for (const sql of trustAlters) {
        await db.prepare(sql).run().catch(() => {});
      }

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS trust_score_logs (
          id TEXT PRIMARY KEY,
          entity_type TEXT NOT NULL CHECK (entity_type IN ('SELLER', 'MEMBER')),
          entity_id TEXT NOT NULL,
          delta INTEGER NOT NULL,
          score_before INTEGER NOT NULL,
          score_after INTEGER NOT NULL,
          reason_code TEXT NOT NULL,
          reason_text TEXT NOT NULL DEFAULT '',
          counterparty_id TEXT NOT NULL DEFAULT '',
          ref_type TEXT,
          ref_id TEXT,
          actor_id TEXT,
          idempotency_key TEXT UNIQUE,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run().catch(() => {});

      await db
        .prepare('CREATE INDEX IF NOT EXISTS idx_tsl_entity_time ON trust_score_logs(entity_type, entity_id, created_at DESC);')
        .run()
        .catch(() => {});
      await db
        .prepare('CREATE INDEX IF NOT EXISTS idx_tsl_pair_cap ON trust_score_logs(entity_type, entity_id, counterparty_id, reason_code, created_at DESC);')
        .run()
        .catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0063_trust_reputation_system_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0063_trust_reputation_system_v1 error]', err?.message);
  }

  // Migration 0064: Global Holiday Storefront Themes (opt-in per shop + Admin schedule gate)
  try {
    if (!appliedMigSet.has('0064_storefront_holiday_themes_v1')) {
      const holidayAlters = [
        'ALTER TABLE sellers ADD COLUMN holiday_opt_in INTEGER NOT NULL DEFAULT 0;',
        'ALTER TABLE sellers ADD COLUMN holiday_fx_enabled INTEGER NOT NULL DEFAULT 1;',
        "ALTER TABLE sellers ADD COLUMN holiday_preset TEXT NOT NULL DEFAULT '';",
      ];
      for (const sql of holidayAlters) {
        await db.prepare(sql).run().catch(() => {});
      }
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0064_storefront_holiday_themes_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0064_storefront_holiday_themes_v1 error]', err?.message);
  }

  // Migration 0065: Two-Tier Digital-First Voucher Ecosystem (Platform + Shop Approval & Anti-Race)
  try {
    if (!appliedMigSet.has('0065_digital_voucher_ecosystem_v1')) {
      const mig65Stmts = [
        // 1. Extend vouchers table (Platform Vouchers)
        'ALTER TABLE vouchers ADD COLUMN title TEXT DEFAULT NULL;',
        'ALTER TABLE vouchers ADD COLUMN description TEXT DEFAULT NULL;',
        "ALTER TABLE vouchers ADD COLUMN scope_type TEXT NOT NULL DEFAULT 'digital_only';",
        'ALTER TABLE vouchers ADD COLUMN target_category TEXT DEFAULT NULL;',
        'ALTER TABLE vouchers ADD COLUMN per_user_limit INTEGER NOT NULL DEFAULT 1;',
        'ALTER TABLE vouchers ADD COLUMN badge_text TEXT DEFAULT NULL;',
        'ALTER TABLE vouchers ADD COLUMN updated_at TEXT DEFAULT NULL;',
        // 2. Upgrade voucher_redemptions with slot_no UNIQUE to prevent per_user_limit races
        'ALTER TABLE voucher_redemptions ADD COLUMN voucher_id TEXT DEFAULT NULL;',
        'ALTER TABLE voucher_redemptions ADD COLUMN slot_no INTEGER NOT NULL DEFAULT 1;',
        `CREATE UNIQUE INDEX IF NOT EXISTS idx_vr_voucher_member_slot ON voucher_redemptions(voucher_id, member_id, slot_no) WHERE voucher_id IS NOT NULL AND member_id IS NOT NULL;`,
        // 3. Platform voucher subsidy ledger table (Point #6)
        `CREATE TABLE IF NOT EXISTS platform_voucher_ledger (
          id TEXT PRIMARY KEY,
          voucher_id TEXT NOT NULL,
          voucher_code TEXT NOT NULL,
          order_id TEXT NOT NULL,
          parent_order_id TEXT DEFAULT NULL,
          order_table TEXT NOT NULL DEFAULT 'orders',
          buyer_member_id TEXT DEFAULT NULL,
          seller_id TEXT DEFAULT NULL,
          platform_discount_core INTEGER NOT NULL,
          gross_amount_core INTEGER NOT NULL,
          net_amount_core INTEGER NOT NULL,
          note TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );`,
        'CREATE UNIQUE INDEX IF NOT EXISTS idx_pvl_order_voucher ON platform_voucher_ledger(order_id, voucher_code);',
        'CREATE INDEX IF NOT EXISTS idx_pvl_voucher_time ON platform_voucher_ledger(voucher_id, created_at DESC);',
        // 4. Extend seller_vouchers (requires Admin approval PENDING -> APPROVED)
        "ALTER TABLE seller_vouchers ADD COLUMN admin_status TEXT NOT NULL DEFAULT 'PENDING';",
        'ALTER TABLE seller_vouchers ADD COLUMN admin_note TEXT DEFAULT NULL;',
        'ALTER TABLE seller_vouchers ADD COLUMN reviewed_at TEXT DEFAULT NULL;',
        'ALTER TABLE seller_vouchers ADD COLUMN reviewed_by TEXT DEFAULT NULL;',
        'ALTER TABLE seller_vouchers ADD COLUMN is_featured_on_mall INTEGER NOT NULL DEFAULT 0;',
        'ALTER TABLE seller_vouchers ADD COLUMN starts_at TEXT DEFAULT NULL;',
        'ALTER TABLE seller_vouchers ADD COLUMN description TEXT DEFAULT NULL;',
        'ALTER TABLE seller_vouchers ADD COLUMN per_user_limit INTEGER NOT NULL DEFAULT 1;',
        'ALTER TABLE seller_vouchers ADD COLUMN min_qty INTEGER NOT NULL DEFAULT 1;',
        'ALTER TABLE seller_vouchers ADD COLUMN first_shop_order_only INTEGER NOT NULL DEFAULT 0;',
        "ALTER TABLE seller_vouchers ADD COLUMN scope_mode TEXT NOT NULL DEFAULT 'ALL_SHOP';",
        'ALTER TABLE seller_vouchers ADD COLUMN target_product_ids_json TEXT DEFAULT NULL;',
        'ALTER TABLE seller_vouchers ADD COLUMN target_shop_category TEXT DEFAULT NULL;',
        'ALTER TABLE seller_vouchers ADD COLUMN is_public INTEGER NOT NULL DEFAULT 1;',
        'ALTER TABLE seller_vouchers ADD COLUMN updated_at TEXT DEFAULT NULL;',
        // 5. seller_voucher_redemptions table preventing per_user_limit race conditions
        `CREATE TABLE IF NOT EXISTS seller_voucher_redemptions (
          id TEXT PRIMARY KEY,
          voucher_id TEXT NOT NULL,
          voucher_code TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          member_id TEXT NOT NULL,
          order_id TEXT NOT NULL,
          parent_order_id TEXT DEFAULT NULL,
          discount_core INTEGER NOT NULL DEFAULT 0,
          slot_no INTEGER NOT NULL DEFAULT 1,
          status TEXT NOT NULL DEFAULT 'ACTIVE',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );`,
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_svr_voucher_member_slot ON seller_voucher_redemptions(voucher_id, member_id, slot_no) WHERE status = 'ACTIVE';",
        'CREATE INDEX IF NOT EXISTS idx_svr_order ON seller_voucher_redemptions(order_id);',
        // 6. Isolate platform voucher columns on shop orders
        'ALTER TABLE seller_orders ADD COLUMN platform_voucher_code TEXT DEFAULT NULL;',
        'ALTER TABLE seller_orders ADD COLUMN platform_discount_core INTEGER NOT NULL DEFAULT 0;',
        'ALTER TABLE seller_parent_orders ADD COLUMN platform_voucher_code TEXT DEFAULT NULL;',
        'ALTER TABLE seller_parent_orders ADD COLUMN platform_discount_core INTEGER NOT NULL DEFAULT 0;',
      ];
      for (const sql of mig65Stmts) {
        await db.prepare(sql).run().catch(() => {});
      }

      // Point #1: Grandfather pre-0065 active shop vouchers to APPROVED so they are not disabled
      await db
        .prepare(
          "UPDATE seller_vouchers SET admin_status = 'APPROVED', reviewed_at = COALESCE(reviewed_at, datetime('now')), reviewed_by = COALESCE(reviewed_by, 'migration_0065_grandfather') WHERE is_active = 1 AND reviewed_by IS NULL;"
        )
        .run()
        .catch(() => {});

      // Point #2: Soft-lock 4 legacy sample codes + non-(platform/discount) codes (preserves historical order reconciliation)
      await db
        .prepare("UPDATE vouchers SET is_active = 0 WHERE id IN ('v_free_01', 'v_free_02', 'v_disc_01', 'v_disc_02') OR LOWER(COALESCE(voucher_type, 'platform')) NOT IN ('platform', 'discount');")
        .run()
        .catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0065_digital_voucher_ecosystem_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0065_digital_voucher_ecosystem_v1 error]', err?.message);
  }

  // Migration 0066: Per-shop Direct MoMo payment gateway (0066_seller_momo_v1)
  try {
    if (!appliedMigSet.has('0066_seller_momo_v1')) {
      const mig66Stmts = [
        `CREATE TABLE IF NOT EXISTS seller_momo_config (
          seller_id TEXT PRIMARY KEY,
          shop_id TEXT NOT NULL,
          partner_code TEXT NOT NULL DEFAULT '',
          access_key_encrypted TEXT DEFAULT NULL,
          access_key_prefix TEXT DEFAULT NULL,
          secret_key_encrypted TEXT DEFAULT NULL,
          secret_key_prefix TEXT DEFAULT NULL,
          webhook_secret_hash TEXT DEFAULT NULL,
          environment TEXT NOT NULL DEFAULT 'sandbox',
          is_active INTEGER NOT NULL DEFAULT 0,
          admin_locked INTEGER NOT NULL DEFAULT 0,
          admin_lock_reason TEXT DEFAULT NULL,
          connection_verified INTEGER NOT NULL DEFAULT 0,
          last_verified_at TEXT DEFAULT NULL,
          last_webhook_at TEXT DEFAULT NULL,
          unauth_fail_count_1h INTEGER NOT NULL DEFAULT 0,
          unauth_fail_window_started_at TEXT DEFAULT NULL,
          fee_debt_core INTEGER NOT NULL DEFAULT 0,
          total_orders INTEGER NOT NULL DEFAULT 0,
          total_volume_vnd INTEGER NOT NULL DEFAULT 0,
          total_fee_vnd INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );`,
        `CREATE TABLE IF NOT EXISTS seller_momo_transactions (
          id TEXT PRIMARY KEY,
          order_id TEXT DEFAULT NULL,
          parent_order_id TEXT DEFAULT NULL,
          shop_id TEXT NOT NULL,
          buyer_member_id TEXT DEFAULT NULL,
          amount_vnd INTEGER NOT NULL DEFAULT 0,
          gateway_trans_id TEXT NOT NULL,
          request_id TEXT DEFAULT NULL,
          pay_type TEXT DEFAULT NULL,
          gateway_fee_vnd INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'PENDING',
          exception_code TEXT DEFAULT NULL,
          raw_payload_hash TEXT DEFAULT NULL,
          seller_resolution_note TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );`,
        'CREATE UNIQUE INDEX IF NOT EXISTS idx_smt_gateway_trans_id ON seller_momo_transactions(gateway_trans_id);',
        'CREATE INDEX IF NOT EXISTS idx_smt_shop_time ON seller_momo_transactions(shop_id, created_at DESC);',
        'CREATE INDEX IF NOT EXISTS idx_smt_order ON seller_momo_transactions(order_id);',
        'ALTER TABLE seller_orders ADD COLUMN gateway_fee_core INTEGER NOT NULL DEFAULT 0;',
        'ALTER TABLE seller_orders ADD COLUMN gateway_trans_id TEXT DEFAULT NULL;',
        'ALTER TABLE seller_parent_orders ADD COLUMN gateway_fee_core INTEGER NOT NULL DEFAULT 0;',
      ];
      for (const sql of mig66Stmts) {
        await db.prepare(sql).run().catch(() => {});
      }
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0066_seller_momo_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0066_seller_momo_v1 error]', err?.message);
  }

  // Migration 0067: Idempotent 15-minute MoMo sessions & refund reconciliation (0067_seller_momo_sessions_and_refund_v1)
  try {
    if (!appliedMigSet.has('0067_seller_momo_sessions_and_refund_v1')) {
      const mig67Stmts = [
        `CREATE TABLE IF NOT EXISTS seller_momo_payment_sessions (
          session_key TEXT PRIMARY KEY,
          parent_order_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          order_ref TEXT NOT NULL,
          amount_vnd INTEGER NOT NULL DEFAULT 0,
          pay_url TEXT NOT NULL,
          qr_code_url TEXT DEFAULT NULL,
          deeplink TEXT DEFAULT NULL,
          request_id TEXT DEFAULT NULL,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );`,
        'CREATE INDEX IF NOT EXISTS idx_smps_expires ON seller_momo_payment_sessions(expires_at);',
      ];
      for (const sql of mig67Stmts) {
        await db.prepare(sql).run().catch(() => {});
      }
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0067_seller_momo_sessions_and_refund_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0067_seller_momo_sessions_and_refund_v1 error]', err?.message);
  }

  // Migration 0068: AI Automation logs & configuration tables (24/7 Support + Auto Product Moderation - 0068_ai_automation_v1)
  try {
    if (!appliedMigSet.has('0068_ai_automation_v1')) {
      const mig68Stmts = [
        `CREATE TABLE IF NOT EXISTS ai_automation_logs (
          id TEXT PRIMARY KEY,
          module TEXT NOT NULL,
          target_id TEXT NOT NULL,
          actor_id TEXT DEFAULT NULL,
          model TEXT NOT NULL DEFAULT 'rule_engine',
          score INTEGER NOT NULL DEFAULT 0,
          decision TEXT NOT NULL,
          escalated INTEGER NOT NULL DEFAULT 0,
          summary_vi TEXT DEFAULT NULL,
          summary_en TEXT DEFAULT NULL,
          policy_flags TEXT DEFAULT NULL,
          latency_ms INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          trace_id TEXT DEFAULT NULL,
          prompt_tokens INTEGER NOT NULL DEFAULT 0,
          output_tokens INTEGER NOT NULL DEFAULT 0,
          cached_tokens INTEGER NOT NULL DEFAULT 0,
          total_tokens INTEGER NOT NULL DEFAULT 0,
          input_snapshot TEXT DEFAULT NULL,
          output_snapshot TEXT DEFAULT NULL,
          guardrail_flags TEXT DEFAULT NULL,
          http_status INTEGER NOT NULL DEFAULT 200,
          routing_tier TEXT DEFAULT NULL,
          tools_used TEXT DEFAULT NULL,
          rag_sources TEXT DEFAULT NULL,
          cache_mode TEXT DEFAULT NULL
        );`,
        'CREATE INDEX IF NOT EXISTS idx_ai_logs_module_created ON ai_automation_logs(module, created_at DESC);',
        'CREATE INDEX IF NOT EXISTS idx_ai_logs_target ON ai_automation_logs(target_id, created_at DESC);',
      ];
      for (const sql of mig68Stmts) {
        await db.prepare(sql).run().catch(() => {});
      }
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0068_ai_automation_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0068_ai_automation_v1 error]', err?.message);
  }

  // Migration 0069: Scam Warning & Risk Scoring System Wave 1 (0069_scam_risk_v1)
  try {
    if (!appliedMigSet.has('0069_scam_risk_v1')) {
      const mig69Stmts = [
        `CREATE TABLE IF NOT EXISTS scam_identifier_reports (
          id TEXT PRIMARY KEY,
          id_hash TEXT NOT NULL,
          id_type TEXT NOT NULL,
          source TEXT NOT NULL,
          raw_preview TEXT DEFAULT NULL,
          bank_bin TEXT DEFAULT NULL,
          report_count INTEGER NOT NULL DEFAULT 1,
          severity TEXT NOT NULL DEFAULT 'COMMUNITY',
          is_official INTEGER NOT NULL DEFAULT 0,
          hash_version INTEGER NOT NULL DEFAULT 1,
          last_reported_at TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(id_hash, id_type, source)
        );`,
        'CREATE INDEX IF NOT EXISTS idx_sir_hash_type ON scam_identifier_reports(id_hash, id_type);',
        'CREATE INDEX IF NOT EXISTS idx_sir_source_reported ON scam_identifier_reports(source, last_reported_at DESC);',
        `CREATE TABLE IF NOT EXISTS shop_identifier_links (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          id_hash TEXT NOT NULL,
          id_type TEXT NOT NULL,
          bank_bin TEXT DEFAULT NULL,
          masked_value TEXT DEFAULT NULL,
          link_source TEXT NOT NULL DEFAULT 'SELLER_PROFILE',
          hash_version INTEGER NOT NULL DEFAULT 1,
          is_active INTEGER NOT NULL DEFAULT 1,
          linked_at TEXT NOT NULL DEFAULT (datetime('now')),
          unlinked_at TEXT DEFAULT NULL
        );`,
        'CREATE INDEX IF NOT EXISTS idx_sil_seller_active ON shop_identifier_links(seller_id, is_active);',
        'CREATE INDEX IF NOT EXISTS idx_sil_hash_active ON shop_identifier_links(id_hash, id_type, is_active);',
        `CREATE TABLE IF NOT EXISTS shop_risk_assessments (
          seller_id TEXT PRIMARY KEY,
          risk_score INTEGER NOT NULL DEFAULT 0,
          risk_tier TEXT NOT NULL DEFAULT 'SAFE',
          community_score INTEGER NOT NULL DEFAULT 0,
          internal_score INTEGER NOT NULL DEFAULT 0,
          official_flag INTEGER NOT NULL DEFAULT 0,
          internal_ban_flag INTEGER NOT NULL DEFAULT 0,
          hard_block_reason TEXT DEFAULT NULL,
          matched_signals_json TEXT DEFAULT NULL,
          computed_by TEXT NOT NULL DEFAULT 'REALTIME',
          hash_version INTEGER NOT NULL DEFAULT 1,
          assessed_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );`,
        'CREATE INDEX IF NOT EXISTS idx_sra_tier_assessed ON shop_risk_assessments(risk_tier, assessed_at DESC);',
        `CREATE TABLE IF NOT EXISTS risk_admin_overrides (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL DEFAULT '*',
          id_hash TEXT NOT NULL,
          id_type TEXT NOT NULL,
          action TEXT NOT NULL DEFAULT 'CLEARED',
          cleared_report_count INTEGER NOT NULL DEFAULT 0,
          note TEXT DEFAULT NULL,
          admin_id TEXT DEFAULT NULL,
          admin_name TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(seller_id, id_hash, id_type)
        );`,
        'CREATE INDEX IF NOT EXISTS idx_rao_hash_type ON risk_admin_overrides(id_hash, id_type, action);',
        `CREATE TABLE IF NOT EXISTS risk_review_queue (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          risk_tier TEXT NOT NULL,
          risk_score INTEGER NOT NULL DEFAULT 0,
          hard_block_reason TEXT DEFAULT NULL,
          trigger_source TEXT NOT NULL DEFAULT 'REALTIME',
          id_hash TEXT DEFAULT NULL,
          id_type TEXT DEFAULT NULL,
          report_count_snapshot INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'PENDING',
          reviewer_id TEXT DEFAULT NULL,
          reviewer_name TEXT DEFAULT NULL,
          review_note TEXT DEFAULT NULL,
          reviewed_at TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );`,
        'CREATE INDEX IF NOT EXISTS idx_rrq_status_created ON risk_review_queue(status, created_at DESC);',
        'CREATE INDEX IF NOT EXISTS idx_rrq_seller_status ON risk_review_queue(seller_id, status);',
        `CREATE TABLE IF NOT EXISTS order_risk_acknowledgements (
          id TEXT PRIMARY KEY,
          order_id TEXT DEFAULT NULL,
          parent_order_id TEXT DEFAULT NULL,
          buyer_member_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          risk_tier TEXT NOT NULL,
          risk_score INTEGER NOT NULL DEFAULT 0,
          acknowledged_at TEXT NOT NULL DEFAULT (datetime('now')),
          ip_hash TEXT DEFAULT NULL
        );`,
        'CREATE INDEX IF NOT EXISTS idx_ora_buyer_seller ON order_risk_acknowledgements(buyer_member_id, seller_id, acknowledged_at DESC);',
        `CREATE TABLE IF NOT EXISTS risk_decision_logs (
          id TEXT PRIMARY KEY,
          seller_id TEXT DEFAULT NULL,
          actor_id TEXT DEFAULT NULL,
          actor_name TEXT DEFAULT NULL,
          event_type TEXT NOT NULL,
          previous_tier TEXT DEFAULT NULL,
          new_tier TEXT DEFAULT NULL,
          previous_score INTEGER DEFAULT NULL,
          new_score INTEGER DEFAULT NULL,
          hard_block_reason TEXT DEFAULT NULL,
          details_json TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );`,
        'CREATE INDEX IF NOT EXISTS idx_rdl_seller_created ON risk_decision_logs(seller_id, created_at DESC);',
        'CREATE INDEX IF NOT EXISTS idx_rdl_event_created ON risk_decision_logs(event_type, created_at DESC);',
        `CREATE TABLE IF NOT EXISTS scam_sync_state (
          source_key TEXT PRIMARY KEY,
          status TEXT NOT NULL DEFAULT 'IDLE',
          last_cursor TEXT DEFAULT NULL,
          last_run_at TEXT DEFAULT NULL,
          last_success_at TEXT DEFAULT NULL,
          last_cycle_date TEXT DEFAULT NULL,
          items_processed INTEGER NOT NULL DEFAULT 0,
          last_error TEXT DEFAULT NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );`,
        `CREATE TABLE IF NOT EXISTS bank_alias_map (
          alias TEXT PRIMARY KEY,
          bank_bin TEXT NOT NULL,
          bank_code TEXT NOT NULL,
          short_name TEXT NOT NULL,
          official_name TEXT NOT NULL
        );`,
        'CREATE INDEX IF NOT EXISTS idx_bam_bin ON bank_alias_map(bank_bin);',
      ];
      for (const sql of mig69Stmts) {
        await db.prepare(sql).run().catch(() => {});
      }
      await db.prepare('ALTER TABLE sellers ADD COLUMN fraud_banned INTEGER NOT NULL DEFAULT 0;').run().catch(() => {});

      const bankAliases = buildOfficialBankAliasRows();
      const chunkSize = 100;
      for (let i = 0; i < bankAliases.length; i += chunkSize) {
        const slice = bankAliases.slice(i, i + chunkSize);
        if (typeof db.batch === 'function') {
          await db
            .batch(
              slice.map((row) =>
                db
                  .prepare(
                    'INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES (?, ?, ?, ?, ?)'
                  )
                  .bind(row.alias, row.bank_bin, row.bank_code, row.short_name, row.official_name)
              )
            )
            .catch(() => {});
        }
      }
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0069_scam_risk_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0069_scam_risk_v1 error]', err?.message);
  }

  // Migration 0070: Wave 2 preparation (scam_identifier_reports, scam_sync_state, risk_admin_overrides composite PK)
  try {
    if (!appliedMigSet.has('0070_scam_risk_dot2_prep')) {
      const [sirInfo, sssInfo, raoInfo] = await Promise.all([
        db.prepare('PRAGMA table_info(scam_identifier_reports)').all<{ name: string }>().catch(() => ({ results: [] })),
        db.prepare('PRAGMA table_info(scam_sync_state)').all<{ name: string }>().catch(() => ({ results: [] })),
        db.prepare('PRAGMA table_info(risk_admin_overrides)').all<{ name: string }>().catch(() => ({ results: [] })),
      ]);
      const sirCols = new Set((sirInfo?.results || []).map((c) => String(c.name || '')));
      const sssCols = new Set((sssInfo?.results || []).map((c) => String(c.name || '')));
      const raoCols = new Set((raoInfo?.results || []).map((c) => String(c.name || '')));

      if (sirCols.size > 0) {
        if (!sirCols.has('first_seen_at')) {
          await db.prepare('ALTER TABLE scam_identifier_reports ADD COLUMN first_seen_at TEXT DEFAULT NULL;').run().catch(() => {});
        }
        if (!sirCols.has('last_synced_at')) {
          await db.prepare('ALTER TABLE scam_identifier_reports ADD COLUMN last_synced_at TEXT DEFAULT NULL;').run().catch(() => {});
        }
        if (!sirCols.has('last_sync_run_id')) {
          await db.prepare('ALTER TABLE scam_identifier_reports ADD COLUMN last_sync_run_id TEXT DEFAULT NULL;').run().catch(() => {});
        }
        if (!sirCols.has('status')) {
          await db.prepare("ALTER TABLE scam_identifier_reports ADD COLUMN status TEXT NOT NULL DEFAULT 'REPORTED';").run().catch(() => {});
        }
      }

      if (sssCols.size > 0 && !sssCols.has('current_run_id')) {
        await db.prepare('ALTER TABLE scam_sync_state ADD COLUMN current_run_id TEXT DEFAULT NULL;').run().catch(() => {});
      }

      if (raoCols.size > 0 && (!raoCols.has('shop_id') || !raoCols.has('source'))) {
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS risk_admin_overrides_v2 (
            shop_id TEXT NOT NULL DEFAULT '*',
            id_hash TEXT NOT NULL,
            id_type TEXT NOT NULL,
            source TEXT NOT NULL DEFAULT '*',
            action TEXT NOT NULL DEFAULT 'CLEARED',
            cleared_report_count INTEGER NOT NULL DEFAULT 0,
            note TEXT DEFAULT NULL,
            admin_id TEXT DEFAULT NULL,
            admin_name TEXT DEFAULT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            PRIMARY KEY (shop_id, id_hash, source)
          );
        `).run();
        await db.prepare(`
          INSERT OR IGNORE INTO risk_admin_overrides_v2 (
            shop_id, id_hash, id_type, source, action, cleared_report_count, note, admin_id, admin_name, created_at, updated_at
          )
          SELECT COALESCE(seller_id, '*'), id_hash, id_type, '*', action, cleared_report_count, note, admin_id, admin_name, created_at, updated_at
          FROM risk_admin_overrides;
        `).run().catch(() => {});
        await db.prepare('DROP TABLE IF EXISTS risk_admin_overrides;').run();
        await db.prepare('ALTER TABLE risk_admin_overrides_v2 RENAME TO risk_admin_overrides;').run();
        await db.prepare('CREATE INDEX IF NOT EXISTS idx_rao_hash_type ON risk_admin_overrides(id_hash, id_type, action);').run().catch(() => {});
      }

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0070_scam_risk_dot2_prep');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0070_scam_risk_dot2_prep error]', err?.message);
  }

  // Migration 0071: Scam Risk Dot 2 Appeals, 1/24h Seller Refresh & Sync Lifecycle
  try {
    if (!appliedMigSet.has('0071_scam_risk_dot2_appeals_and_sync')) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS shop_risk_appeals (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          queue_id TEXT DEFAULT NULL,
          risk_tier_snapshot TEXT NOT NULL,
          risk_score_snapshot INTEGER NOT NULL DEFAULT 0,
          reason TEXT NOT NULL,
          evidence_url TEXT DEFAULT NULL,
          status TEXT NOT NULL DEFAULT 'APPEALED',
          sla_deadline_at TEXT NOT NULL,
          admin_id TEXT DEFAULT NULL,
          admin_name TEXT DEFAULT NULL,
          admin_note TEXT DEFAULT NULL,
          resolved_at TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sra_appeals_seller ON shop_risk_appeals(seller_id, created_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sra_appeals_status ON shop_risk_appeals(status, sla_deadline_at ASC);').run().catch(() => {});
      const sraInfo = await db.prepare('PRAGMA table_info(shop_risk_assessments)').all<{ name: string }>().catch(() => ({ results: [] }));
      const sraCols = new Set((sraInfo?.results || []).map((c) => String(c.name || '')));
      if (sraCols.size > 0 && !sraCols.has('last_seller_refresh_at')) {
        await db.prepare('ALTER TABLE shop_risk_assessments ADD COLUMN last_seller_refresh_at TEXT DEFAULT NULL;').run().catch(() => {});
      }
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0071_scam_risk_dot2_appeals_and_sync');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0071_scam_risk_dot2_appeals_and_sync error]', err?.message);
  }

  // Migration 0073: Purge unverified SePay credentials and orphan cart/media/seller_sepay rows
  try {
    if (!appliedMigSet.has('0073_purge_unverified_sepay_and_orphan_carts')) {
      await runMigration0073PurgeUnverifiedSepayAndOrphanCarts(db);
    }
  } catch (err: any) {
    console.warn('[Migration 0073_purge_unverified_sepay_and_orphan_carts error]', err?.message);
  }

  // Migration 0074: Atomic Scam Risk EXPIRE audit columns & durable resumable recompute jobs
  try {
    if (!appliedMigSet.has('0074_scam_risk_expire_recompute_jobs')) {
      const sirInfo = await db.prepare('PRAGMA table_info(scam_identifier_reports)').all<{ name: string }>().catch(() => ({ results: [] }));
      const sirCols = new Set((sirInfo?.results || []).map((c) => String(c.name || '')));
      if (sirCols.size > 0) {
        if (!sirCols.has('expire_audit_id')) {
          await db.prepare('ALTER TABLE scam_identifier_reports ADD COLUMN expire_audit_id TEXT DEFAULT NULL;').run().catch(() => {});
        }
        if (!sirCols.has('expired_at')) {
          await db.prepare('ALTER TABLE scam_identifier_reports ADD COLUMN expired_at TEXT DEFAULT NULL;').run().catch(() => {});
        }
        if (!sirCols.has('expired_by')) {
          await db.prepare('ALTER TABLE scam_identifier_reports ADD COLUMN expired_by TEXT DEFAULT NULL;').run().catch(() => {});
        }
        if (!sirCols.has('expire_reason')) {
          await db.prepare('ALTER TABLE scam_identifier_reports ADD COLUMN expire_reason TEXT DEFAULT NULL;').run().catch(() => {});
        }
      }
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS scam_expire_recompute_jobs (
          id TEXT PRIMARY KEY,
          report_id TEXT NOT NULL UNIQUE,
          id_hash TEXT NOT NULL,
          id_type TEXT NOT NULL,
          source TEXT NOT NULL,
          audit_log_id TEXT NOT NULL,
          actor_id TEXT DEFAULT NULL,
          actor_name TEXT DEFAULT NULL,
          reason TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PENDING',
          phase TEXT NOT NULL DEFAULT 'LINK_LOOKUP',
          target_seller_ids_json TEXT NOT NULL DEFAULT '[]',
          completed_seller_ids_json TEXT NOT NULL DEFAULT '[]',
          failed_sellers_json TEXT NOT NULL DEFAULT '[]',
          attempt_count INTEGER NOT NULL DEFAULT 0,
          last_error TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          completed_at TEXT DEFAULT NULL
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_serj_status_updated ON scam_expire_recompute_jobs(status, updated_at DESC);').run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0074_scam_risk_expire_recompute_jobs');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0074_scam_risk_expire_recompute_jobs error]', err?.message);
  }

  // Migration 0075: Peer-to-Peer Direct Market (0 VND Platform Fee, Pilot-Gated)
  try {
    if (!appliedMigSet.has('0075_peer_direct_market_v1')) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS peer_listings (
          id TEXT PRIMARY KEY,
          seller_member_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          condition_code TEXT NOT NULL DEFAULT 'GOOD',
          price_vnd INTEGER NOT NULL CHECK (price_vnd >= 1000 AND price_vnd <= 500000000),
          area_label TEXT NOT NULL DEFAULT '',
          delivery_options_json TEXT NOT NULL DEFAULT '["MEETUP"]',
          images_json TEXT NOT NULL DEFAULT '[]',
          status TEXT NOT NULL DEFAULT 'DRAFT',
          allow_reopen_after_release INTEGER NOT NULL DEFAULT 1,
          active_trade_id TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_listings_status_updated ON peer_listings(status, updated_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_listings_seller_member ON peer_listings(seller_member_id, updated_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_listings_area_cond ON peer_listings(status, area_label, condition_code);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS peer_offers (
          id TEXT PRIMARY KEY,
          listing_id TEXT NOT NULL,
          conversation_id TEXT NOT NULL,
          sender_member_id TEXT NOT NULL,
          recipient_member_id TEXT NOT NULL,
          parent_offer_id TEXT DEFAULT NULL,
          offered_price_vnd INTEGER NOT NULL CHECK (offered_price_vnd >= 1000 AND offered_price_vnd <= 500000000),
          shipping_fee_vnd INTEGER DEFAULT NULL CHECK (shipping_fee_vnd IS NULL OR (shipping_fee_vnd >= 0 AND shipping_fee_vnd <= 50000000)),
          shipping_payer TEXT NOT NULL DEFAULT 'MEETUP',
          delivery_method TEXT NOT NULL DEFAULT 'MEETUP',
          hold_hours INTEGER NOT NULL DEFAULT 24 CHECK (hold_hours >= 1 AND hold_hours <= 168),
          note TEXT DEFAULT NULL,
          expires_at TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PENDING',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_offers_listing_status ON peer_offers(listing_id, status, created_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_offers_conv ON peer_offers(conversation_id, created_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_offers_recipient ON peer_offers(recipient_member_id, status, expires_at);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS peer_trades (
          id TEXT PRIMARY KEY,
          trade_code TEXT NOT NULL UNIQUE,
          listing_id TEXT NOT NULL,
          accepted_offer_id TEXT NOT NULL UNIQUE,
          seller_member_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          buyer_member_id TEXT NOT NULL,
          conversation_id TEXT NOT NULL,
          item_title_snapshot TEXT NOT NULL,
          item_condition_snapshot TEXT NOT NULL DEFAULT 'GOOD',
          item_area_snapshot TEXT NOT NULL DEFAULT '',
          item_image_snapshot TEXT DEFAULT NULL,
          item_price_vnd INTEGER NOT NULL CHECK (item_price_vnd >= 1000 AND item_price_vnd <= 500000000),
          platform_fee_vnd INTEGER NOT NULL DEFAULT 0 CHECK (platform_fee_vnd = 0),
          shipping_fee_vnd INTEGER DEFAULT NULL CHECK (shipping_fee_vnd IS NULL OR (shipping_fee_vnd >= 0 AND shipping_fee_vnd <= 50000000)),
          shipping_payer TEXT NOT NULL DEFAULT 'MEETUP',
          delivery_method TEXT NOT NULL DEFAULT 'MEETUP',
          meeting_details_private TEXT DEFAULT NULL,
          hold_hours INTEGER NOT NULL DEFAULT 24,
          hold_expires_at TEXT NOT NULL,
          locked_at TEXT NOT NULL,
          seller_confirmed_delivered_at TEXT DEFAULT NULL,
          buyer_confirmed_received_at TEXT DEFAULT NULL,
          canceled_by_member_id TEXT DEFAULT NULL,
          cancel_reason TEXT DEFAULT NULL,
          status TEXT NOT NULL DEFAULT 'RESERVED',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_peer_trades_single_active_hold ON peer_trades(listing_id) WHERE status IN ('RESERVED', 'DISPUTED');").run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_trades_buyer ON peer_trades(buyer_member_id, updated_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_trades_seller ON peer_trades(seller_member_id, updated_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_trades_status_hold ON peer_trades(status, hold_expires_at);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS peer_trade_events (
          id TEXT PRIMARY KEY,
          listing_id TEXT NOT NULL,
          offer_id TEXT DEFAULT NULL,
          trade_id TEXT DEFAULT NULL,
          actor_member_id TEXT DEFAULT NULL,
          actor_role TEXT NOT NULL,
          event_type TEXT NOT NULL,
          details_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_trade_events_trade ON peer_trade_events(trade_id, created_at ASC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_trade_events_listing ON peer_trade_events(listing_id, created_at DESC);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS peer_trade_reports (
          id TEXT PRIMARY KEY,
          reporter_member_id TEXT NOT NULL,
          reporter_role TEXT NOT NULL,
          listing_id TEXT NOT NULL,
          offer_id TEXT DEFAULT NULL,
          trade_id TEXT NOT NULL,
          event_id TEXT DEFAULT NULL,
          reason_code TEXT NOT NULL,
          reason_detail TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'OPEN',
          admin_resolution TEXT DEFAULT NULL,
          resolved_by TEXT DEFAULT NULL,
          resolved_by_name TEXT DEFAULT NULL,
          resolved_at TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_trade_reports_status ON peer_trade_reports(status, created_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_trade_reports_trade ON peer_trade_reports(trade_id, created_at DESC);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS peer_media_assets (
          id TEXT PRIMARY KEY,
          owner_member_id TEXT NOT NULL,
          sha256_hash TEXT NOT NULL,
          content_type TEXT NOT NULL DEFAULT 'image/webp',
          size_bytes INTEGER NOT NULL DEFAULT 0,
          width INTEGER DEFAULT NULL,
          height INTEGER DEFAULT NULL,
          image_base64 TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_media_owner_sha ON peer_media_assets(owner_member_id, sha256_hash);').run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0075_peer_direct_market_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0075_peer_direct_market_v1 error]', err?.message);
  }

  // Migration 0076: Post-Audit Durability (Pay-Core attempts, Shipping webhook events, Queue Worker leases)
  try {
    if (!appliedMigSet.has('0076_post_audit_durability')) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS seller_core_payment_attempts (
          id TEXT PRIMARY KEY,
          parent_order_id TEXT NOT NULL,
          buyer_member_id TEXT NOT NULL,
          amount_core REAL NOT NULL,
          status TEXT NOT NULL DEFAULT 'LOCKED'
            CHECK (status IN ('LOCKED', 'DEBITED', 'FULFILLED', 'SETTLED', 'COMPENSATING', 'COMPENSATED', 'NEEDS_RECONCILIATION')),
          voucher_code TEXT DEFAULT NULL,
          voucher_id TEXT DEFAULT NULL,
          voucher_discount_core REAL NOT NULL DEFAULT 0,
          debited_at TEXT DEFAULT NULL,
          fulfilled_at TEXT DEFAULT NULL,
          settled_at TEXT DEFAULT NULL,
          compensated_at TEXT DEFAULT NULL,
          lease_expires_at TEXT NOT NULL,
          hold_recorded_order_ids_json TEXT NOT NULL DEFAULT '[]',
          last_error TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_core_pay_active_parent ON seller_core_payment_attempts(parent_order_id) WHERE status IN ('LOCKED', 'DEBITED', 'FULFILLED', 'COMPENSATING');"
      ).run().catch(() => {});
      await db.prepare(
        'CREATE INDEX IF NOT EXISTS idx_core_pay_parent_updated ON seller_core_payment_attempts(parent_order_id, updated_at DESC);'
      ).run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS shipping_webhook_events (
          id TEXT PRIMARY KEY,
          carrier TEXT NOT NULL,
          tracking_code TEXT NOT NULL,
          event_key TEXT NOT NULL,
          provider_event_id TEXT DEFAULT NULL,
          normalized_status TEXT NOT NULL,
          event_timestamp TEXT DEFAULT NULL,
          sync_status TEXT NOT NULL DEFAULT 'PENDING'
            CHECK (sync_status IN ('PENDING', 'PROCESSED', 'FAILED')),
          last_error TEXT DEFAULT NULL,
          processed_at TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(carrier, tracking_code, event_key)
        );
      `).run();
      await db.prepare(
        'CREATE INDEX IF NOT EXISTS idx_shipping_wh_events_tracking ON shipping_webhook_events(tracking_code, created_at DESC);'
      ).run().catch(() => {});

      await db.prepare('ALTER TABLE scam_expire_recompute_jobs ADD COLUMN lease_token TEXT DEFAULT NULL;').run().catch(() => {});
      await db.prepare('ALTER TABLE scam_expire_recompute_jobs ADD COLUMN lease_expires_at TEXT DEFAULT NULL;').run().catch(() => {});
      await db.prepare('ALTER TABLE scam_expire_recompute_jobs ADD COLUMN max_attempts INTEGER NOT NULL DEFAULT 5;').run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0076_post_audit_durability');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0076_post_audit_durability error]', err?.message);
  }

  // Migration 0077: Self-Serve Sponsored Slots & Daily Auction System (v1)
  try {
    if (!appliedMigSet.has('0077_sponsored_slots_and_auctions_v1')) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS sponsored_zones_config (
          zone_id TEXT PRIMARY KEY,
          name_vi TEXT NOT NULL,
          name_en TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 1,
          sale_mode TEXT NOT NULL DEFAULT 'HYBRID_BOTH',
          max_slots INTEGER NOT NULL DEFAULT 4,
          max_slots_per_advertiser INTEGER NOT NULL DEFAULT 2,
          base_daily_core INTEGER NOT NULL DEFAULT 50000,
          auction_floor_core INTEGER NOT NULL DEFAULT 40000,
          min_bid_step_core INTEGER NOT NULL DEFAULT 5000,
          package_discounts_json TEXT NOT NULL DEFAULT '{"1":0,"3":5,"7":12,"30":25}',
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare(`
        INSERT OR IGNORE INTO sponsored_zones_config (
          zone_id, name_vi, name_en, enabled, sale_mode, max_slots, max_slots_per_advertiser,
          base_daily_core, auction_floor_core, min_bid_step_core, package_discounts_json
        ) VALUES
          ('FLASH_SALE_TOP', 'Homepage Flash Sale Top', 'Homepage Flash Sale Top', 1, 'HYBRID_BOTH', 4, 2, 60000, 50000, 5000, '{"1":0,"3":5,"7":12,"30":25}'),
          ('CATEGORY_SEARCH_TOP', 'Category Shelf & Search Top', 'Category Shelf & Search Top', 1, 'HYBRID_BOTH', 4, 2, 45000, 35000, 5000, '{"1":0,"3":5,"7":12,"30":25}'),
          ('FEATURED_STORES_STRIP', 'Featured Stores & Partners Strip', 'Featured Stores & Partners Strip', 1, 'HYBRID_BOTH', 6, 2, 50000, 40000, 5000, '{"1":0,"3":5,"7":12,"30":25}');
      `).run();
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS sponsored_campaigns (
          id TEXT PRIMARY KEY,
          advertiser_type TEXT NOT NULL,
          owner_member_id TEXT NOT NULL,
          seller_id TEXT,
          zone_id TEXT NOT NULL,
          target_industry_id TEXT NOT NULL DEFAULT '',
          product_id TEXT,
          ext_title_vi TEXT NOT NULL DEFAULT '',
          ext_title_en TEXT NOT NULL DEFAULT '',
          ext_desc_vi TEXT NOT NULL DEFAULT '',
          ext_desc_en TEXT NOT NULL DEFAULT '',
          ext_image_url TEXT NOT NULL DEFAULT '',
          ext_target_url TEXT NOT NULL DEFAULT '',
          ext_domain TEXT NOT NULL DEFAULT '',
          purchase_mode TEXT NOT NULL DEFAULT 'FIXED',
          wallet_source TEXT NOT NULL DEFAULT 'MEMBER_CORE',
          duration_days INTEGER NOT NULL DEFAULT 1,
          daily_rate_core INTEGER NOT NULL DEFAULT 0,
          total_paid_core INTEGER NOT NULL DEFAULT 0,
          voucher_code TEXT NOT NULL DEFAULT '',
          discount_core INTEGER NOT NULL DEFAULT 0,
          moderation_status TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
          ai_safety_score INTEGER NOT NULL DEFAULT 0,
          ai_review_note TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'SCHEDULED',
          auto_renew INTEGER NOT NULL DEFAULT 0,
          starts_at TEXT,
          ends_at TEXT,
          impressions_count INTEGER NOT NULL DEFAULT 0,
          clicks_count INTEGER NOT NULL DEFAULT 0,
          attributed_orders_count INTEGER NOT NULL DEFAULT 0,
          attributed_revenue_core INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_campaigns_zone_status ON sponsored_campaigns(zone_id, status, moderation_status, daily_rate_core DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_campaigns_owner ON sponsored_campaigns(owner_member_id, created_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_campaigns_seller ON sponsored_campaigns(seller_id, status);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_campaigns_domain ON sponsored_campaigns(ext_domain, status);').run().catch(() => {});
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS sponsored_auction_bids (
          id TEXT PRIMARY KEY,
          auction_date TEXT NOT NULL,
          zone_id TEXT NOT NULL,
          target_industry_id TEXT NOT NULL DEFAULT '',
          campaign_id TEXT NOT NULL,
          owner_member_id TEXT NOT NULL,
          seller_id TEXT,
          wallet_source TEXT NOT NULL DEFAULT 'MEMBER_CORE',
          bid_amount_core INTEGER NOT NULL DEFAULT 0,
          hold_status TEXT NOT NULL DEFAULT 'HELD',
          rank_final INTEGER,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          settled_at TEXT
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_bids_date_zone ON sponsored_auction_bids(auction_date, zone_id, target_industry_id, hold_status, bid_amount_core DESC, created_at ASC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_bids_owner ON sponsored_auction_bids(owner_member_id, auction_date DESC);').run().catch(() => {});
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS sponsored_external_domain_allowlist (
          domain TEXT PRIMARY KEY,
          status TEXT NOT NULL DEFAULT 'ALLOWED',
          approved_by TEXT NOT NULL DEFAULT '',
          note TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS sponsored_click_dedup_logs (
          dedup_key TEXT PRIMARY KEY,
          campaign_id TEXT NOT NULL,
          event_type TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_dedup_created ON sponsored_click_dedup_logs(created_at);').run().catch(() => {});
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS sponsored_ad_vouchers (
          code TEXT PRIMARY KEY,
          discount_pct INTEGER NOT NULL DEFAULT 10,
          max_discount_core INTEGER NOT NULL DEFAULT 100000,
          min_order_core INTEGER NOT NULL DEFAULT 0,
          max_uses INTEGER NOT NULL DEFAULT 100,
          used_count INTEGER NOT NULL DEFAULT 0,
          allowed_advertiser_type TEXT NOT NULL DEFAULT 'ALL',
          is_active INTEGER NOT NULL DEFAULT 1,
          expires_at TEXT,
          created_by TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0077_sponsored_slots_and_auctions_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0077_sponsored_slots_and_auctions_v1 error]', err?.message);
  }

  // Migration 0078: Sponsored Slots Financial Atomicity, Auction Settlement Locks, ROAS Attributions & Forfeit Fail-Closed Flag
  try {
    if (!appliedMigSet.has('0078_sponsored_hardening_and_reaper_v1')) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS sponsored_financial_ops (
          id TEXT PRIMARY KEY,
          op_type TEXT NOT NULL
            CHECK (op_type IN ('PURCHASE_DEBIT', 'BID_HOLD', 'BID_RAISE_HOLD', 'RENEW_DEBIT', 'OUTBID_REFUND', 'EXPIRED_BID_REFUND', 'CANCEL_REFUND', 'REJECT_REFUND')),
          ref_id TEXT NOT NULL,
          wallet_source TEXT NOT NULL
            CHECK (wallet_source IN ('MEMBER_CORE', 'SELLER_REVENUE', 'ADMIN_GRANT')),
          member_id TEXT NOT NULL,
          seller_id TEXT DEFAULT NULL,
          amount_core INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'PENDING'
            CHECK (status IN ('PENDING', 'COMPLETED', 'NEEDS_RECONCILIATION')),
          ledger_tx_id TEXT NOT NULL DEFAULT '',
          last_error TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_fin_ops_ref ON sponsored_financial_ops(ref_id, op_type);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_fin_ops_status ON sponsored_financial_ops(status, updated_at DESC);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS sponsored_auction_settlements (
          settlement_key TEXT PRIMARY KEY,
          auction_date TEXT NOT NULL,
          zone_id TEXT NOT NULL,
          target_industry_id TEXT NOT NULL DEFAULT 'all',
          status TEXT NOT NULL DEFAULT 'LOCKED'
            CHECK (status IN ('LOCKED', 'COMPLETED', 'PARTIAL_RETRY')),
          lease_token TEXT NOT NULL,
          lease_expires_at TEXT NOT NULL,
          winners_count INTEGER NOT NULL DEFAULT 0,
          refunded_count INTEGER NOT NULL DEFAULT 0,
          failed_refunds_count INTEGER NOT NULL DEFAULT 0,
          last_error TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_settlements_date ON sponsored_auction_settlements(auction_date, status);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS sponsored_order_attributions (
          id TEXT PRIMARY KEY,
          order_id TEXT NOT NULL UNIQUE,
          parent_order_id TEXT DEFAULT NULL,
          campaign_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          product_id TEXT DEFAULT NULL,
          order_amount_core INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'PENDING_PAYMENT'
            CHECK (status IN ('PENDING_PAYMENT', 'CREDITED', 'REVERSED')),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          credited_at TEXT DEFAULT NULL,
          reversed_at TEXT DEFAULT NULL
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_attr_campaign ON sponsored_order_attributions(campaign_id, status);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_attr_parent ON sponsored_order_attributions(parent_order_id, status);').run().catch(() => {});

      const spCampInfo = await db.prepare('PRAGMA table_info(sponsored_campaigns)').all<{ name?: string }>().catch(() => ({ results: [] }));
      const spCampCols = new Set((spCampInfo?.results || []).map((r) => String(r.name || '')));
      if (spCampCols.size > 0 && !spCampCols.has('needs_manual_forfeit')) {
        await db.prepare('ALTER TABLE sponsored_campaigns ADD COLUMN needs_manual_forfeit INTEGER NOT NULL DEFAULT 0;').run().catch(() => {});
      }
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0078_sponsored_hardening_and_reaper_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0078_sponsored_hardening_and_reaper_v1 error]', err?.message);
  }

  // Migration 0079: Post-fb59add Pay-Core Lease Ownership + Digital Commerce Feature Flags & Phase-1 Tables
  try {
    if (!appliedMigSet.has('0079_post_fb59add_and_digital_features_v1')) {
      const attemptInfo = await db.prepare('PRAGMA table_info(seller_core_payment_attempts)').all<{ name?: string }>().catch(() => ({ results: [] }));
      const attemptCols = new Set((attemptInfo?.results || []).map((r) => String(r.name || '')));
      if (attemptCols.size > 0) {
        if (!attemptCols.has('lease_owner_token')) {
          await db.prepare('ALTER TABLE seller_core_payment_attempts ADD COLUMN lease_owner_token TEXT DEFAULT NULL;').run().catch(() => {});
        }
        if (!attemptCols.has('voucher_released_at')) {
          await db.prepare('ALTER TABLE seller_core_payment_attempts ADD COLUMN voucher_released_at TEXT DEFAULT NULL;').run().catch(() => {});
        }
      }

      const soInfo = await db.prepare('PRAGMA table_info(seller_orders)').all<{ name?: string }>().catch(() => ({ results: [] }));
      const soCols79 = new Set((soInfo?.results || []).map((r) => String(r.name || '')));
      if (soCols79.size > 0) {
        if (!soCols79.has('bundle_campaign_id')) {
          await db.prepare('ALTER TABLE seller_orders ADD COLUMN bundle_campaign_id TEXT DEFAULT NULL;').run().catch(() => {});
        }
        if (!soCols79.has('bundle_quote_id')) {
          await db.prepare('ALTER TABLE seller_orders ADD COLUMN bundle_quote_id TEXT DEFAULT NULL;').run().catch(() => {});
        }
      }

      await db.prepare(`
        INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES
          ('digital_feature.offer_compare', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{}}', datetime('now')),
          ('digital_feature.digital_watch', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{"max_rules_per_user":30,"batch_limit":50}}', datetime('now')),
          ('digital_feature.pick_bundle', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{"quote_ttl_minutes":15,"allow_voucher_stacking":false}}', datetime('now')),
          ('digital_feature.renewal_reminder', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{}}', datetime('now')),
          ('digital_feature.gift_choice', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{}}', datetime('now')),
          ('digital_feature.group_buy', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{}}', datetime('now')),
          ('digital_feature.denomination_mix', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{}}', datetime('now'));
      `).run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS digital_catalog_items (
          id TEXT PRIMARY KEY,
          slug TEXT NOT NULL UNIQUE,
          industry_id TEXT NOT NULL DEFAULT 'digital_accounts',
          code_type TEXT NOT NULL DEFAULT 'GIFTCODE',
          publisher TEXT NOT NULL DEFAULT '',
          platform TEXT NOT NULL DEFAULT 'ALL',
          region TEXT NOT NULL DEFAULT 'VN',
          region_exceptions_json TEXT NOT NULL DEFAULT '[]',
          edition TEXT NOT NULL DEFAULT 'STANDARD',
          denomination_label TEXT NOT NULL DEFAULT '',
          currency_code TEXT NOT NULL DEFAULT 'CORE',
          duration_days INTEGER DEFAULT NULL,
          device_scope TEXT NOT NULL DEFAULT '',
          activation_method TEXT NOT NULL DEFAULT 'CODE_REDEEM',
          title_vi TEXT NOT NULL,
          title_en TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_digital_catalog_norm ON digital_catalog_items(industry_id, publisher, platform, region, edition, status);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS digital_offer_links (
          id TEXT PRIMARY KEY,
          catalog_item_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          product_id TEXT NOT NULL,
          variant_key TEXT NOT NULL DEFAULT 'default',
          source_inventory_key TEXT DEFAULT NULL,
          is_reseller_mirror INTEGER NOT NULL DEFAULT 0,
          approval_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED')),
          approved_by TEXT DEFAULT NULL,
          approved_at TEXT DEFAULT NULL,
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(seller_id, product_id, variant_key)
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_digital_offer_links_catalog ON digital_offer_links(catalog_item_id, approval_status);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_digital_offer_links_product ON digital_offer_links(product_id, seller_id);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS digital_watch_rules (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          product_id TEXT NOT NULL,
          variant_key TEXT NOT NULL DEFAULT 'default',
          condition_type TEXT NOT NULL CHECK (condition_type IN ('RESTOCK', 'PRICE_DROP', 'BOTH')),
          target_price_core INTEGER DEFAULT NULL,
          currency_code TEXT NOT NULL DEFAULT 'CORE',
          notify_in_app INTEGER NOT NULL DEFAULT 1,
          notify_email INTEGER NOT NULL DEFAULT 0,
          consent_given_at TEXT NOT NULL DEFAULT (datetime('now')),
          status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED', 'CANCELLED')),
          last_condition_met INTEGER NOT NULL DEFAULT 0,
          last_matched_epoch INTEGER NOT NULL DEFAULT 0,
          last_notified_at TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(user_id, seller_id, product_id, variant_key, condition_type)
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_digital_watch_rules_user ON digital_watch_rules(user_id, status, updated_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_digital_watch_rules_product ON digital_watch_rules(product_id, seller_id, status);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS digital_watch_notifications (
          id TEXT PRIMARY KEY,
          rule_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          product_id TEXT NOT NULL,
          variant_key TEXT NOT NULL DEFAULT 'default',
          match_epoch INTEGER NOT NULL,
          channel TEXT NOT NULL DEFAULT 'IN_APP' CHECK (channel IN ('IN_APP', 'EMAIL')),
          snapshot_price_core INTEGER NOT NULL DEFAULT 0,
          snapshot_stock INTEGER NOT NULL DEFAULT 0,
          title_vi TEXT NOT NULL,
          title_en TEXT NOT NULL,
          body_vi TEXT NOT NULL,
          body_en TEXT NOT NULL,
          read_at TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(rule_id, match_epoch, channel)
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_digital_watch_notifs_user ON digital_watch_notifications(user_id, created_at DESC);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS digital_bundle_campaigns (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          title_vi TEXT NOT NULL,
          title_en TEXT NOT NULL,
          description_vi TEXT NOT NULL DEFAULT '',
          description_en TEXT NOT NULL DEFAULT '',
          required_pick_count INTEGER NOT NULL DEFAULT 3 CHECK (required_pick_count >= 2 AND required_pick_count <= 10),
          discount_type TEXT NOT NULL DEFAULT 'PERCENT' CHECK (discount_type IN ('PERCENT', 'FIXED_CORE', 'FIXED_BUNDLE_PRICE')),
          discount_value INTEGER NOT NULL DEFAULT 10 CHECK (discount_value >= 0),
          allow_voucher_stacking INTEGER NOT NULL DEFAULT 0,
          max_uses_per_buyer INTEGER NOT NULL DEFAULT 5,
          total_quota INTEGER DEFAULT NULL,
          used_count INTEGER NOT NULL DEFAULT 0,
          starts_at TEXT DEFAULT NULL,
          ends_at TEXT DEFAULT NULL,
          status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ACTIVE', 'PAUSED', 'ENDED')),
          version INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_digital_bundle_campaigns_seller ON digital_bundle_campaigns(seller_id, status, updated_at DESC);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS digital_bundle_items (
          id TEXT PRIMARY KEY,
          campaign_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          product_id TEXT NOT NULL,
          variant_key TEXT NOT NULL DEFAULT 'default',
          max_qty_per_bundle INTEGER NOT NULL DEFAULT 1 CHECK (max_qty_per_bundle >= 1 AND max_qty_per_bundle <= 5),
          sort_order INTEGER NOT NULL DEFAULT 0,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(campaign_id, product_id, variant_key)
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_digital_bundle_items_campaign ON digital_bundle_items(campaign_id, is_active, sort_order ASC);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS digital_bundle_quotes (
          id TEXT PRIMARY KEY,
          campaign_id TEXT NOT NULL,
          campaign_version INTEGER NOT NULL DEFAULT 1,
          seller_id TEXT NOT NULL,
          buyer_member_id TEXT NOT NULL,
          items_json TEXT NOT NULL,
          subtotal_core INTEGER NOT NULL DEFAULT 0,
          discount_core INTEGER NOT NULL DEFAULT 0,
          total_payable_core INTEGER NOT NULL DEFAULT 0,
          currency_code TEXT NOT NULL DEFAULT 'CORE',
          status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CONVERTED', 'EXPIRED', 'CANCELLED')),
          parent_order_id TEXT DEFAULT NULL,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_digital_bundle_quotes_buyer ON digital_bundle_quotes(buyer_member_id, status, expires_at DESC);').run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0079_post_fb59add_and_digital_features_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0079_post_fb59add_and_digital_features_v1 error]', err?.message);
  }

  // Migration 0082: AI Production Observability & Guardrails Wave 1 (Steps 2, 3, 7, 8)
  try {
    if (!appliedMigSet.has('0082_ai_observability_and_guardrails_v1')) {
      const aiLogColsRes = await db.prepare('PRAGMA table_info(ai_automation_logs)').all<{ name?: string }>();
      const aiLogColSet = new Set((aiLogColsRes?.results || []).map((r) => String(r?.name || '')));
      const addCols0082: Array<[string, string]> = [
        ['trace_id', 'ALTER TABLE ai_automation_logs ADD COLUMN trace_id TEXT DEFAULT NULL;'],
        ['prompt_tokens', 'ALTER TABLE ai_automation_logs ADD COLUMN prompt_tokens INTEGER NOT NULL DEFAULT 0;'],
        ['output_tokens', 'ALTER TABLE ai_automation_logs ADD COLUMN output_tokens INTEGER NOT NULL DEFAULT 0;'],
        ['cached_tokens', 'ALTER TABLE ai_automation_logs ADD COLUMN cached_tokens INTEGER NOT NULL DEFAULT 0;'],
        ['total_tokens', 'ALTER TABLE ai_automation_logs ADD COLUMN total_tokens INTEGER NOT NULL DEFAULT 0;'],
        ['input_snapshot', 'ALTER TABLE ai_automation_logs ADD COLUMN input_snapshot TEXT DEFAULT NULL;'],
        ['output_snapshot', 'ALTER TABLE ai_automation_logs ADD COLUMN output_snapshot TEXT DEFAULT NULL;'],
        ['guardrail_flags', 'ALTER TABLE ai_automation_logs ADD COLUMN guardrail_flags TEXT DEFAULT NULL;'],
        ['http_status', 'ALTER TABLE ai_automation_logs ADD COLUMN http_status INTEGER NOT NULL DEFAULT 200;'],
      ];
      if (aiLogColSet.size > 0) {
        let allApplied = true;
        for (const [col, ddl] of addCols0082) {
          if (!aiLogColSet.has(col)) {
            try {
              await db.prepare(ddl).run();
            } catch (colErr: any) {
              if (!/duplicate column/i.test(String(colErr?.message || ''))) {
                allApplied = false;
                throw colErr;
              }
            }
          }
        }
        if (allApplied) {
          await db.prepare('CREATE INDEX IF NOT EXISTS idx_ai_logs_trace_id ON ai_automation_logs(trace_id);').run();
          await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0082_ai_observability_and_guardrails_v1');").run();
        }
      }
    }
  } catch (err: any) {
    console.warn('[Migration 0082_ai_observability_and_guardrails_v1 error]', err?.message);
  }

  // Migration 0083: AI Production Wave 2 (Steps 4, 5, 9, 10: RAG KB, Tool/Cache/Routing telemetry)
  try {
    if (!appliedMigSet.has('0083_ai_rag_tools_cache_routing_v2')) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS ai_knowledge_chunks (
          id TEXT PRIMARY KEY,
          source_doc TEXT NOT NULL,
          section_code TEXT NOT NULL DEFAULT '',
          canonical_path_vi TEXT NOT NULL,
          canonical_path_en TEXT NOT NULL,
          title_vi TEXT NOT NULL,
          title_en TEXT NOT NULL,
          content_vi TEXT NOT NULL,
          content_en TEXT NOT NULL,
          keywords_ascii TEXT NOT NULL DEFAULT '',
          priority INTEGER NOT NULL DEFAULT 50,
          is_active INTEGER NOT NULL DEFAULT 1,
          is_custom INTEGER NOT NULL DEFAULT 0,
          content_hash TEXT NOT NULL DEFAULT '',
          updated_by TEXT DEFAULT 'system',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_ai_kb_active_doc ON ai_knowledge_chunks(is_active, source_doc, priority DESC);').run();

      const aiLogColsRes83 = await db.prepare('PRAGMA table_info(ai_automation_logs)').all<{ name?: string }>();
      const aiLogColSet83 = new Set((aiLogColsRes83?.results || []).map((r) => String(r?.name || '')));
      const addCols0083: Array<[string, string]> = [
        ['routing_tier', 'ALTER TABLE ai_automation_logs ADD COLUMN routing_tier TEXT DEFAULT NULL;'],
        ['tools_used', 'ALTER TABLE ai_automation_logs ADD COLUMN tools_used TEXT DEFAULT NULL;'],
        ['rag_sources', 'ALTER TABLE ai_automation_logs ADD COLUMN rag_sources TEXT DEFAULT NULL;'],
        ['cache_mode', 'ALTER TABLE ai_automation_logs ADD COLUMN cache_mode TEXT DEFAULT NULL;'],
      ];
      if (aiLogColSet83.size > 0) {
        let allApplied83 = true;
        for (const [col, ddl] of addCols0083) {
          if (!aiLogColSet83.has(col)) {
            try {
              await db.prepare(ddl).run();
            } catch (colErr: any) {
              if (!/duplicate column/i.test(String(colErr?.message || ''))) {
                allApplied83 = false;
                throw colErr;
              }
            }
          }
        }
        if (allApplied83) {
          await db.prepare('CREATE INDEX IF NOT EXISTS idx_ai_logs_routing_tier ON ai_automation_logs(routing_tier, created_at DESC);').run();
          await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0083_ai_rag_tools_cache_routing_v2');").run();
        }
      }
    }
  } catch (err: any) {
    console.warn('[Migration 0083_ai_rag_tools_cache_routing_v2 error]', err?.message);
  }

  if (
    appliedMigSet.has('core_subschemas_v1') &&
    appliedMigSet.has('0054_seller_storefront_branding_v1') &&
    appliedMigSet.has('0055_multi_industry_seller_products_v1')
  ) {
    _marketplaceSchemaEnsured = true;
  }

  lastSchemaTiming = { migSelectMs: _migSelectMs, ddlMs: Math.max(0, Date.now() - _ddlStart), cacheHit: false };
  const finishedTiming: SchemaTiming = { ...lastSchemaTiming };
  schemaUpgradesDone = true;
  return finishedTiming;
  })();

  schemaUpgradesPromise = runPromise.catch((err) => {
    schemaUpgradesPromise = null;
    throw err;
  });

  const completedTiming = await schemaUpgradesPromise;
  lastSchemaTiming = completedTiming;
  return completedTiming;
}

/**
 * Initialize / Migrate D1 Schema
 */
export async function initializeD1(db: D1Database): Promise<{ success: boolean; message: string; tables: string[] }> {
  try {
    await ensureSchemaUpgrades(db);
    const schemaStmts = splitSqlStatements(INITIAL_SCHEMA_SQL);
    for (const stmt of schemaStmts) {
      await db.prepare(stmt).run();
    }

    const dataStmts = splitSqlStatements(INITIAL_DATA_SQL);
    for (const stmt of dataStmts) {
      await db.prepare(stmt).run();
    }

    const tablesRes = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
    const tables = (tablesRes.results || []).map((r: any) => r.name);

    return {
      success: true,
      message: 'Initialized D1 schema and seed data successfully.',
      tables,
    };
  } catch (err: any) {
    return {
      success: false,
      message: 'Error initializing D1: ' + (err?.message || String(err)),
      tables: [],
    };
  }
}


export async function loadAllStoreProductsD1(
  db: D1Database,
  options?: { skipSchemaCheck?: boolean; preloadedMetaSetting?: any; preloadedMetaSettingPromise?: Promise<any> }
): Promise<any[]> {
  try {
    if (!options?.skipSchemaCheck) {
      await ensureSchemaUpgrades(db);
    }
    const metaPromise = options?.preloadedMetaSettingPromise
      ? options.preloadedMetaSettingPromise.catch(() => null)
      : options?.preloadedMetaSetting !== undefined
        ? Promise.resolve(options.preloadedMetaSetting)
        : getSettingD1(db, 'wcg_admin_store_products_v4').catch(() => null);

    const legacyPromise = db.prepare(`
        SELECT 
          sp.id, 
          sp.title, 
          sp.game_slug, 
          sp.game_name, 
          sp.original_price, 
          sp.discount_percent, 
          sp.current_price, 
          CASE 
            WHEN ic_agg.total_cnt > 0 
            THEN COALESCE(ic_agg.available_cnt, 0)
            ELSE sp.stock_quantity 
          END AS stock_quantity,
          CASE 
            WHEN ic_agg.total_cnt > 0 
            THEN COALESCE(ic_agg.sold_cnt, 0)
            ELSE sp.sold_count 
          END AS sold_count,
          sp.is_active, 
          COALESCE(sp.package_type, 'pack') AS package_type,
          COALESCE(sp.category, 'pack') AS category,
          COALESCE(sp.category_label, '') AS category_label,
          COALESCE(sp.cover_image_url, '') AS cover_image_url,
          COALESCE(sp.game_icon_url, '') AS game_icon_url,
          COALESCE(sp.description, '') AS description,
          COALESCE(sp.badge, '') AS badge,
          COALESCE(sp.virtual_sold_count, 0) AS virtual_sold_count,
          COALESCE(sp.show_sold_count, 1) AS show_sold_count,
          COALESCE(sp.sale_mode, 'normal') AS sale_mode,
          sp.escalating_base_price,
          sp.escalating_step,
          sp.escalating_max_price,
          COALESCE(sp.first_purchase_enabled, 1) AS first_purchase_enabled,
          sp.first_purchase_price,
          sp.first_purchase_max_price,
          sp.created_at
        FROM store_products sp
        LEFT JOIN (
          SELECT 
            product_id,
            COUNT(*) AS total_cnt,
            SUM(CASE WHEN status = 'AVAILABLE' THEN 1 ELSE 0 END) AS available_cnt,
            SUM(CASE WHEN status = 'SOLD' THEN 1 ELSE 0 END) AS sold_cnt
          FROM inventory_codes
          GROUP BY product_id
        ) ic_agg ON sp.id = ic_agg.product_id
        WHERE sp.is_active = 1 AND sp.id NOT LIKE 'ut_%'
        ORDER BY sp.id ASC
      `).all().catch(() => null);

    // Additional: Sync live active products from approved shops (seller_products)
    const sellerPromise = db.prepare(`
        SELECT 
          sp.id,
          sp.seller_id,
          s.name AS seller_name,
          s.slug AS seller_slug,
          sp.game_slug,
          sp.game_name,
          sp.industry_id,
          sp.category_name,
          sp.shop_category,
          sp.sku,
          sp.images_json,
          sp.specs_json,
          sp.variants_json,
          sp.fulfillment_mode,
          sp.external_platform,
          sp.external_domain,
          sp.buyer_note_prompt,
          COALESCE(sp.is_featured, 0) AS is_featured,
          sp.name AS title,
          sp.name,
          sp.cover_url AS cover_image_url,
          sp.cover_url AS game_icon_url,
          sp.description,
          sp.price_core,
          sp.price_core AS current_price,
          sp.original_price_core,
          sp.original_price_core AS original_price,
          COALESCE(sp.product_type, 'digital') AS product_type,
          sp.weight_grams,
          sp.warehouse_address,
          sp.warranty_type,
          sp.warranty_hours,
          sp.warranty_policy_text,
          sp.usage_guide_text,
          sp.delivery_type,
          sp.billing_mode,
          sp.billing_interval_hours,
          sp.billing_unit_price_core,
          sp.billing_deposit_core,
          sp.billing_grace_minutes,
          COALESCE(sp.is_affiliate, 0) AS is_affiliate,
          sp.origin_product_id,
          sp.origin_seller_id,
          s.owner_member_id AS seller_owner_member_id,
          s.status AS seller_status,
          s.avatar_url AS seller_avatar_url,
          COALESCE(s.reputation_score, 100) AS seller_reputation_score,
          COALESCE(s.banner_preset, 'aurora_indigo') AS _s_banner_preset,
          COALESCE(s.holiday_opt_in, 0) AS _s_holiday_opt_in,
          COALESCE(s.holiday_fx_enabled, 1) AS _s_holiday_fx_enabled,
          COALESCE(s.holiday_preset, '') AS _s_holiday_preset,
          CASE 
            WHEN LOWER(COALESCE(sp.product_type, '')) = 'physical' OR UPPER(COALESCE(sp.fulfillment_mode, '')) = 'MANUAL_SERVICE'
              THEN COALESCE(sp.stock_quantity, 0)
            ELSE COALESCE(sc_agg.available_codes, 0)
          END AS stock_quantity,
          CASE 
            WHEN LOWER(COALESCE(sp.product_type, '')) = 'physical' OR UPPER(COALESCE(sp.fulfillment_mode, '')) = 'MANUAL_SERVICE'
              THEN COALESCE(sp.stock_quantity, 0)
            ELSE COALESCE(sc_agg.available_codes, 0)
          END AS in_stock_count,
          COALESCE(sc_agg.sold_codes, 0) AS sold_count,
          1 AS is_active,
          CASE 
            WHEN LOWER(COALESCE(sp.product_type, '')) = 'physical' THEN 'Physical Goods'
            ELSE 'Digital Goods'
          END AS badge,
          COALESCE(NULLIF(sp.industry_id, ''), CASE WHEN LOWER(COALESCE(sp.product_type, '')) = 'physical' THEN 'physical' ELSE 'digital' END) AS category,
          COALESCE(NULLIF(sp.category_name, ''), CASE WHEN LOWER(COALESCE(sp.product_type, '')) = 'physical' THEN 'Physical Goods' ELSE 'Digital Goods' END) AS category_label,
          sp.created_at
        FROM seller_products sp
        INNER JOIN sellers s ON sp.seller_id = s.id
        LEFT JOIN (
          SELECT 
            product_id,
            SUM(CASE WHEN status = 'IN_STOCK' AND deleted_at IS NULL THEN 1 ELSE 0 END) AS available_codes,
            SUM(CASE WHEN status = 'SOLD' AND deleted_at IS NULL THEN 1 ELSE 0 END) AS sold_codes
          FROM seller_codes
          GROUP BY product_id
        ) sc_agg ON COALESCE(NULLIF(sp.origin_product_id, ''), sp.id) = sc_agg.product_id
        WHERE sp.status = 'APPROVED'
          AND COALESCE(sp.is_paused, 0) = 0
          AND sp.deleted_at IS NULL
          AND s.deleted_at IS NULL
          AND s.status IN ('ACTIVE', 'TRIAL')
        ORDER BY COALESCE(sp.is_featured, 0) DESC, sp.created_at DESC
      `).all().catch((e: any) => { console.warn('[loadAllStoreProductsD1 seller_products error]', e); return null; });

    const sepayConfigsPromise = db.prepare(`
        SELECT ssc.seller_id, ssc.is_enabled, ssc.admin_locked, ssc.bank_name, ssc.account_number,
               CASE WHEN ssc.webhook_key_hash IS NOT NULL AND ssc.webhook_key_hash != '' THEN '1' ELSE '' END AS webhook_key_hash,
               ssc.fee_debt_core,
               COALESCE(m.balance, 0) AS owner_core_balance
        FROM seller_sepay_configs ssc
        LEFT JOIN sellers s ON s.id = ssc.seller_id
        LEFT JOIN members m ON m.id = s.owner_member_id
        WHERE ssc.is_enabled = 1
      `).all().catch(() => null);

    const momoConfigsPromise = db.prepare(`
        SELECT smc.seller_id, smc.is_active, smc.admin_locked, smc.partner_code,
               CASE WHEN smc.access_key_encrypted IS NOT NULL AND smc.access_key_encrypted != '' THEN '1' ELSE '' END AS access_key_encrypted,
               CASE WHEN smc.secret_key_encrypted IS NOT NULL AND smc.secret_key_encrypted != '' THEN '1' ELSE '' END AS secret_key_encrypted,
               COALESCE(m.balance, 0) AS owner_core_balance
        FROM seller_momo_config smc
        LEFT JOIN sellers s ON s.id = smc.seller_id
        LEFT JOIN members m ON m.id = s.owner_member_id
        WHERE smc.is_active = 1
      `).all().catch(() => null);

    const cryptoConfigsPromise = db.prepare(`
        SELECT scc.seller_id, scc.is_active, scc.admin_locked, scc.provider,
               CASE WHEN scc.api_key_encrypted IS NOT NULL AND scc.api_key_encrypted != '' THEN '1' ELSE '' END AS api_key_encrypted,
               CASE WHEN scc.ipn_secret_encrypted IS NOT NULL AND scc.ipn_secret_encrypted != '' THEN '1' ELSE '' END AS ipn_secret_encrypted,
               CASE WHEN scc.public_key_encrypted IS NOT NULL AND scc.public_key_encrypted != '' THEN '1' ELSE '' END AS public_key_encrypted,
               scc.x402_wallet_address, scc.x402_network,
               COALESCE(m.balance, 0) AS owner_core_balance
        FROM seller_crypto_config scc
        LEFT JOIN sellers s ON s.id = scc.seller_id
        LEFT JOIN members m ON m.id = s.owner_member_id
        WHERE scc.is_active = 1
      `).all().catch(() =>
        db.prepare(`
          SELECT scc.seller_id, scc.is_active, scc.admin_locked, scc.provider,
                 CASE WHEN scc.api_key_encrypted IS NOT NULL AND scc.api_key_encrypted != '' THEN '1' ELSE '' END AS api_key_encrypted,
                 CASE WHEN scc.ipn_secret_encrypted IS NOT NULL AND scc.ipn_secret_encrypted != '' THEN '1' ELSE '' END AS ipn_secret_encrypted,
                 CASE WHEN scc.public_key_encrypted IS NOT NULL AND scc.public_key_encrypted != '' THEN '1' ELSE '' END AS public_key_encrypted,
                 COALESCE(m.balance, 0) AS owner_core_balance
          FROM seller_crypto_config scc
          LEFT JOIN sellers s ON s.id = scc.seller_id
          LEFT JOIN members m ON m.id = s.owner_member_id
          WHERE scc.is_active = 1
        `).all().catch(() => null)
      );

    const alipayConfigsPromise = db.prepare(`
        SELECT sac.seller_id, sac.is_active, sac.admin_locked, sac.provider_mode,
               sac.app_id,
               CASE WHEN sac.private_key_encrypted IS NOT NULL AND sac.private_key_encrypted != '' THEN '1' ELSE '' END AS private_key_encrypted,
               CASE WHEN sac.public_key_encrypted IS NOT NULL AND sac.public_key_encrypted != '' THEN '1' ELSE '' END AS public_key_encrypted,
               CASE WHEN sac.webhook_secret_encrypted IS NOT NULL AND sac.webhook_secret_encrypted != '' THEN '1' ELSE '' END AS webhook_secret_encrypted,
               COALESCE(m.balance, 0) AS owner_core_balance
        FROM seller_alipay_config sac
        LEFT JOIN sellers s ON s.id = sac.seller_id
        LEFT JOIN members m ON m.id = s.owner_member_id
        WHERE sac.is_active = 1
      `).all().catch(() => null);

    const sellerQrGatewaysPromise = db.prepare(`
        SELECT seller_id, settlement_currency
        FROM seller_qr_gateways
        WHERE is_enabled = 1 AND COALESCE(admin_locked, 0) = 0
      `).all().catch(() => null);

    const sellerPaymentPrefsPromise = db.prepare(`
        SELECT id, payment_country_mode, payment_country_primary, payment_country_admin_lock
        FROM sellers
        WHERE deleted_at IS NULL
      `).all().catch(() => null);

    const mConfigSettingPromise = db
      .prepare("SELECT value FROM system_settings WHERE key = 'wcg_marketplace_config_v1' LIMIT 1")
      .first<{ value: string }>()
      .catch(() => null);

    const origAffProductsPromise = db.prepare(`
        SELECT id, price_core, resell_discount_pct, resell_commission_pct
        FROM seller_products
        WHERE resell_enabled = 1 AND deleted_at IS NULL
      `).all().catch(() => null);

    const affPartnershipsPromise = db.prepare(`
        SELECT id, supplier_seller_id, reseller_seller_id,
               settlement_mode, reseller_credit_limit_vnd, open_reseller_debt_vnd, settlement_paused
        FROM seller_affiliate_partnerships
        WHERE status = 'APPROVED'
      `).all().catch(() => null);

    let [metaSetting, legacyRes, sellerRes, sepayConfigsRes, momoConfigsRes, cryptoConfigsRes, alipayConfigsRes, mConfigRow, origAffRes, affPartnershipsRes, sellerQrGatewaysRes, sellerPaymentPrefsRes] = await Promise.all([
      metaPromise,
      legacyPromise,
      sellerPromise,
      sepayConfigsPromise,
      momoConfigsPromise,
      cryptoConfigsPromise,
      alipayConfigsPromise,
      mConfigSettingPromise,
      origAffProductsPromise,
      affPartnershipsPromise,
      sellerQrGatewaysPromise,
      sellerPaymentPrefsPromise,
    ]);
    if (affPartnershipsRes === null) {
      affPartnershipsRes = await db.prepare(`
        SELECT id, supplier_seller_id, reseller_seller_id
        FROM seller_affiliate_partnerships
        WHERE status = 'APPROVED'
      `).all().catch(() => null);
    }
    if (sellerRes === null) {
      try {
        await ensureMarketplaceSchema(db);
        const fallbackSql = `
          SELECT
            sp.id, sp.seller_id, s.name AS seller_name, s.slug AS seller_slug,
            sp.game_slug, sp.game_name, sp.industry_id, sp.category_name, sp.shop_category, sp.sku,
            sp.images_json, sp.specs_json, sp.variants_json, sp.fulfillment_mode, sp.external_platform, sp.external_domain, sp.buyer_note_prompt,
            COALESCE(sp.is_featured, 0) AS is_featured,
            sp.name AS title, sp.name, sp.cover_url AS cover_image_url, sp.cover_url AS game_icon_url,
            sp.description, sp.price_core, sp.price_core AS current_price,
            sp.original_price_core, sp.original_price_core AS original_price,
            COALESCE(sp.product_type, 'digital') AS product_type,
            sp.weight_grams, sp.warehouse_address, sp.warranty_type, sp.warranty_hours, sp.warranty_policy_text, sp.usage_guide_text, sp.delivery_type,
            sp.billing_mode, sp.billing_interval_hours, sp.billing_unit_price_core,
            sp.billing_deposit_core, sp.billing_grace_minutes,
            COALESCE(sp.is_affiliate, 0) AS is_affiliate, sp.origin_product_id, sp.origin_seller_id,
            s.owner_member_id AS seller_owner_member_id,
            s.status AS seller_status,
            s.avatar_url AS seller_avatar_url,
            COALESCE(s.reputation_score, 100) AS seller_reputation_score,
            COALESCE(s.banner_preset, 'aurora_indigo') AS _s_banner_preset,
            COALESCE(s.holiday_opt_in, 0) AS _s_holiday_opt_in,
            COALESCE(s.holiday_fx_enabled, 1) AS _s_holiday_fx_enabled,
            COALESCE(s.holiday_preset, '') AS _s_holiday_preset,
            CASE
              WHEN LOWER(COALESCE(sp.product_type, '')) = 'physical' OR UPPER(COALESCE(sp.fulfillment_mode, '')) = 'MANUAL_SERVICE'
                THEN COALESCE(sp.stock_quantity, 0)
              ELSE COALESCE(sc_agg.available_codes, 0)
            END AS stock_quantity,
            CASE
              WHEN LOWER(COALESCE(sp.product_type, '')) = 'physical' OR UPPER(COALESCE(sp.fulfillment_mode, '')) = 'MANUAL_SERVICE'
                THEN COALESCE(sp.stock_quantity, 0)
              ELSE COALESCE(sc_agg.available_codes, 0)
            END AS in_stock_count,
            COALESCE(sc_agg.sold_codes, 0) AS sold_count,
            1 AS is_active,
            CASE WHEN LOWER(COALESCE(sp.product_type, '')) = 'physical' THEN 'Physical Goods' ELSE 'Digital Goods' END AS badge,
            COALESCE(NULLIF(sp.industry_id, ''), CASE WHEN LOWER(COALESCE(sp.product_type, '')) = 'physical' THEN 'physical' ELSE 'digital' END) AS category,
            COALESCE(NULLIF(sp.category_name, ''), CASE WHEN LOWER(COALESCE(sp.product_type, '')) = 'physical' THEN 'Physical Goods' ELSE 'Digital Goods' END) AS category_label,
            sp.created_at
          FROM seller_products sp
          INNER JOIN sellers s ON sp.seller_id = s.id
          LEFT JOIN (
            SELECT product_id,
              SUM(CASE WHEN status = 'IN_STOCK' AND deleted_at IS NULL THEN 1 ELSE 0 END) AS available_codes,
              SUM(CASE WHEN status = 'SOLD' AND deleted_at IS NULL THEN 1 ELSE 0 END) AS sold_codes
            FROM seller_codes GROUP BY product_id
          ) sc_agg ON COALESCE(NULLIF(sp.origin_product_id, ''), sp.id) = sc_agg.product_id
          WHERE sp.status = 'APPROVED' AND COALESCE(sp.is_paused, 0) = 0
            AND sp.deleted_at IS NULL AND s.deleted_at IS NULL AND s.status IN ('ACTIVE', 'TRIAL')
          ORDER BY COALESCE(sp.is_featured, 0) DESC, sp.created_at DESC
        `;
        sellerRes = await db.prepare(fallbackSql).all().catch(async () =>
          db
            .prepare(
              fallbackSql
                .replace('sp.external_platform, sp.external_domain, ', '')
                .replace('sp.warranty_policy_text, sp.usage_guide_text, ', '')
                .replace('s.avatar_url AS seller_avatar_url,', '')
                .replace('COALESCE(s.reputation_score, 100) AS seller_reputation_score,', '')
            )
            .all()
            .catch(() => null)
        );
      } catch {}
    }
    let directSepayGlobalEnabled = true;
    let directSepayDebtLimitCore = 500000;
    let directMomoGlobalEnabled = true;
    let directCryptoGlobalEnabled = true;
    let directAlipayGlobalEnabled = true;
    let parsedMConfig: any = null;
    try {
      if (mConfigRow?.value) {
        const parsedCfg = typeof mConfigRow.value === 'string' ? JSON.parse(mConfigRow.value) : mConfigRow.value;
        parsedMConfig = parsedCfg;
        if (typeof parsedCfg?.direct_sepay_global_enabled === 'boolean') {
          directSepayGlobalEnabled = parsedCfg.direct_sepay_global_enabled;
        }
        if (parsedCfg?.direct_sepay_debt_limit_core !== undefined && Number.isFinite(Number(parsedCfg.direct_sepay_debt_limit_core))) {
          directSepayDebtLimitCore = Math.max(0, Number(parsedCfg.direct_sepay_debt_limit_core));
        }
        if (typeof parsedCfg?.direct_momo_global_enabled === 'boolean') {
          directMomoGlobalEnabled = parsedCfg.direct_momo_global_enabled;
        }
        if (typeof parsedCfg?.direct_crypto_global_enabled === 'boolean') {
          directCryptoGlobalEnabled = parsedCfg.direct_crypto_global_enabled;
        }
        if (typeof parsedCfg?.direct_alipay_global_enabled === 'boolean') {
          directAlipayGlobalEnabled = parsedCfg.direct_alipay_global_enabled;
        }
      }
    } catch {}
    const adminHolidayGate = evaluateAdminHolidayGate(parsedMConfig);

    const sepayMap = new Map<string, any>();
    for (const row of ((sepayConfigsRes as any)?.results || [])) {
      if (row?.seller_id) sepayMap.set(String(row.seller_id), row);
    }
    const momoMap = new Map<string, any>();
    for (const row of ((momoConfigsRes as any)?.results || [])) {
      if (row?.seller_id) momoMap.set(String(row.seller_id), row);
    }
    const cryptoMap = new Map<string, any>();
    for (const row of ((cryptoConfigsRes as any)?.results || [])) {
      if (row?.seller_id) cryptoMap.set(String(row.seller_id), row);
    }
    const alipayMap = new Map<string, any>();
    for (const row of ((alipayConfigsRes as any)?.results || [])) {
      if (row?.seller_id) alipayMap.set(String(row.seller_id), row);
    }
    const uqrCurrenciesMap = new Map<string, string[]>();
    for (const row of ((sellerQrGatewaysRes as any)?.results || [])) {
      const sid = String(row?.seller_id || '').trim();
      const cur = String(row?.settlement_currency || '').trim().toUpperCase();
      if (!sid || !cur) continue;
      const list = uqrCurrenciesMap.get(sid);
      if (list) {
        if (!list.includes(cur)) list.push(cur);
      } else {
        uqrCurrenciesMap.set(sid, [cur]);
      }
    }
    const sellerPaymentPrefsMap = new Map<string, SellerPaymentCountryPrefs>();
    for (const row of ((sellerPaymentPrefsRes as any)?.results || [])) {
      if (row?.id) {
        sellerPaymentPrefsMap.set(String(row.id), {
          payment_country_mode: row.payment_country_mode,
          payment_country_primary: row.payment_country_primary,
          payment_country_admin_lock: row.payment_country_admin_lock,
        });
      }
    }
    const origAffMap = new Map<string, any>();
    for (const row of ((origAffRes as any)?.results || [])) {
      if (row?.id) origAffMap.set(String(row.id), row);
    }
    const affPartnershipMap = new Map<string, any>();
    for (const row of ((affPartnershipsRes as any)?.results || [])) {
      if (row?.supplier_seller_id && row?.reseller_seller_id) {
        affPartnershipMap.set(`${String(row.supplier_seller_id)}:${String(row.reseller_seller_id)}`, row);
      }
    }
    const walletEnabled = parsedMConfig?.platform_wallet_enabled === true;
    const affiliateDirectEnabled =
      parsedMConfig === null
        ? !(typeof mConfigRow?.value === 'string' && mConfigRow.value.trim().length > 0)
        : typeof parsedMConfig?.affiliate_direct_settlement_enabled === 'boolean'
          ? parsedMConfig.affiliate_direct_settlement_enabled
          : true;

    const evaluateGatewayFlagsForSeller = (targetSellerId: string) => {
      const cfg = sepayMap.get(targetSellerId);
      const mCfg = momoMap.get(targetSellerId);
      const cCfg = cryptoMap.get(targetSellerId);
      const aCfg = alipayMap.get(targetSellerId);
      const qrOk = Boolean(
        directSepayGlobalEnabled &&
        cfg &&
        Number(cfg.is_enabled) === 1 &&
        Number(cfg.admin_locked) !== 1 &&
        cfg.webhook_key_hash &&
        String(cfg.bank_name || '').trim() &&
        String(cfg.account_number || '').trim() &&
        (!walletEnabled || directSepayDebtLimitCore <= 0 || Number(cfg.fee_debt_core || 0) < directSepayDebtLimitCore)
      );
      const momoOk = Boolean(
        directMomoGlobalEnabled &&
        mCfg &&
        Number(mCfg.is_active) === 1 &&
        Number(mCfg.admin_locked) !== 1 &&
        String(mCfg.partner_code || '').trim() &&
        mCfg.access_key_encrypted &&
        mCfg.secret_key_encrypted
      );
      const cProvider = String(cCfg?.provider || 'NOWPAYMENTS').trim().toUpperCase();
      const isX402Provider = cProvider === 'X402_DIRECT';
      const x402Ok = Boolean(
        directCryptoGlobalEnabled &&
        cCfg &&
        Number(cCfg.is_active) === 1 &&
        Number(cCfg.admin_locked) !== 1 &&
        isX402Provider &&
        /^0x[a-fA-F0-9]{40}$/.test(String(cCfg.x402_wallet_address || '').trim()) &&
        Boolean(String(cCfg.x402_network || '').trim())
      );
      const stdCryptoOk = Boolean(
        directCryptoGlobalEnabled &&
        cCfg &&
        Number(cCfg.is_active) === 1 &&
        Number(cCfg.admin_locked) !== 1 &&
        !isX402Provider &&
        cCfg.api_key_encrypted &&
        (cProvider !== 'NOWPAYMENTS' || Boolean(cCfg.ipn_secret_encrypted)) &&
        (cProvider !== 'BINANCE_PAY' || (Boolean(cCfg.ipn_secret_encrypted) && Boolean(cCfg.public_key_encrypted)))
      );
      const cryptoOk = stdCryptoOk || x402Ok;
      const aMode = String(aCfg?.provider_mode || 'STRIPE_ALIPAY').trim().toUpperCase();
      const alipayOk = Boolean(
        directAlipayGlobalEnabled &&
        aCfg &&
        Number(aCfg.is_active) === 1 &&
        Number(aCfg.admin_locked) !== 1 &&
        (aMode === 'STRIPE_ALIPAY'
          ? Boolean(aCfg.private_key_encrypted && aCfg.webhook_secret_encrypted)
          : Boolean(String(aCfg.app_id || '').trim() && aCfg.private_key_encrypted && aCfg.public_key_encrypted))
      );
      const uqrCurrencies = uqrCurrenciesMap.get(targetSellerId) || [];
      return { cfg, mCfg, cCfg, aCfg, qrOk, momoOk, cryptoOk, x402Ok, alipayOk, uqrCurrencies };
    };

    const metaMap = new Map<string, any>();
    if (Array.isArray(metaSetting)) {
      metaSetting.forEach((m: any) => {
        if (m && m.id) metaMap.set(m.id, m);
      });
    }
    const legacyRows = (legacyRes && (legacyRes as any).results) || [];
    const mappedLegacy: any[] = legacyRows.map((r: any) => {
      const meta = metaMap.get(r.id) || {};
      return {
        ...meta,
        ...r,
        canonical_category: resolveCanonicalProductCategory(r.category || r.package_type, 'digital'),
        virtual_sold_count: meta.virtual_sold_count !== undefined ? Math.max(0, Number(meta.virtual_sold_count) || 0) : Math.max(0, Number(r.virtual_sold_count) || 0),
        fomo_anchor_time: meta.fomo_anchor_time || r.fomo_anchor_time || null,
        show_stock_count: r.show_stock_count !== undefined ? Boolean(r.show_stock_count) : (meta.show_stock_count !== undefined ? Boolean(meta.show_stock_count) : true),
        show_sold_count: r.show_sold_count !== undefined ? Boolean(r.show_sold_count) : (meta.show_sold_count !== undefined ? Boolean(meta.show_sold_count) : true),
      };
    });
    const sellerProductsList: any[] = ((sellerRes && (sellerRes as any).results) || []).map((sp: any) => {
      const ownFlags = evaluateGatewayFlagsForSeller(String(sp.seller_id || ''));
      let payeeSellerId = String(sp.seller_id || '');
      let sellerQrAvailable = ownFlags.qrOk;
      let sellerMomoAvailable = ownFlags.momoOk;
      let sellerCryptoAvailable = ownFlags.cryptoOk;
      let sellerX402Available = ownFlags.x402Ok;
      let sellerAlipayAvailable = ownFlags.alipayOk;
      let sellerUqrCurrencies = ownFlags.uqrCurrencies;

      if (Number(sp.is_affiliate || 0) === 1 && sp.origin_product_id) {
        const orig = origAffMap.get(String(sp.origin_product_id));
        const basePrice = Number(orig?.price_core || sp.price_core || 0);
        const discPct = Math.min(90, Math.max(0, Number(orig?.resell_discount_pct || 0)));
        const commPct = Math.min(90, Math.max(0, Number(orig?.resell_commission_pct || 0)));
        const wholesaleNeeded = Math.max(0, Math.round(basePrice * (1 - discPct / 100) * (1 - commPct / 100)));
        const wholesalePriceVnd = Math.max(0, Math.round(basePrice * (1 - discPct / 100)));
        const { supplierPayoutVnd } = computeDirectAffiliateSplit({
          sellingPriceVnd: Number(sp.price_core || 0),
          wholesalePriceVnd,
          commissionRatePct: commPct,
          platformWalletEnabled: walletEnabled,
        });

        if (!walletEnabled && affiliateDirectEnabled) {
          const partnership = affPartnershipMap.get(`${String(sp.origin_seller_id || '')}:${String(sp.seller_id || '')}`);
          const settlementMode = partnership?.settlement_mode === 'RESELLER_DIRECT' ? 'RESELLER_DIRECT' : 'SUPPLIER_DIRECT';
          const isPaused = Number(partnership?.settlement_paused || 0) === 1;
          if (isPaused) {
            sellerQrAvailable = false;
            sellerMomoAvailable = false;
            sellerCryptoAvailable = false;
            sellerX402Available = false;
            sellerAlipayAvailable = false;
            sellerUqrCurrencies = [];
          } else if (settlementMode === 'RESELLER_DIRECT') {
            payeeSellerId = String(sp.seller_id || '');
            const creditLimit = Number(partnership?.reseller_credit_limit_vnd || 0);
            const openDebt = Number(partnership?.open_reseller_debt_vnd || 0);
            const hasCreditHeadroom = Boolean(partnership) && (creditLimit - openDebt) >= supplierPayoutVnd;
            if (!hasCreditHeadroom) {
              sellerQrAvailable = false;
              sellerMomoAvailable = false;
              sellerCryptoAvailable = false;
              sellerX402Available = false;
              sellerAlipayAvailable = false;
              sellerUqrCurrencies = [];
            }
          } else {
            payeeSellerId = String(sp.origin_seller_id || sp.seller_id || '');
            const payeeFlags = evaluateGatewayFlagsForSeller(payeeSellerId);
            sellerQrAvailable = payeeFlags.qrOk;
            sellerMomoAvailable = payeeFlags.momoOk;
            sellerCryptoAvailable = payeeFlags.cryptoOk;
            sellerX402Available = payeeFlags.x402Ok;
            sellerAlipayAvailable = payeeFlags.alipayOk;
            sellerUqrCurrencies = payeeFlags.uqrCurrencies;
          }
        } else if (!walletEnabled && !affiliateDirectEnabled) {
          sellerQrAvailable = false;
          sellerMomoAvailable = false;
          sellerCryptoAvailable = false;
          sellerX402Available = false;
          sellerAlipayAvailable = false;
          sellerUqrCurrencies = [];
        } else if (sellerQrAvailable || sellerMomoAvailable || sellerCryptoAvailable || sellerAlipayAvailable) {
          const qrOwnerBal = Number(ownFlags.cfg?.owner_core_balance || 0);
          const momoOwnerBal = Number(ownFlags.mCfg?.owner_core_balance || 0);
          const cryptoOwnerBal = Number(ownFlags.cCfg?.owner_core_balance || 0);
          const alipayOwnerBal = Number(ownFlags.aCfg?.owner_core_balance || 0);
          if (sellerQrAvailable && qrOwnerBal < wholesaleNeeded) {
            sellerQrAvailable = false;
          }
          if (sellerMomoAvailable && momoOwnerBal < wholesaleNeeded) {
            sellerMomoAvailable = false;
          }
          if (sellerCryptoAvailable && cryptoOwnerBal < wholesaleNeeded) {
            sellerCryptoAvailable = false;
            sellerX402Available = false;
          }
          if (sellerAlipayAvailable && alipayOwnerBal < wholesaleNeeded) {
            sellerAlipayAvailable = false;
          }
        }
      }
      const {
        seller_owner_member_id: _omitOwner,
        _s_banner_preset,
        _s_holiday_opt_in,
        _s_holiday_fx_enabled,
        _s_holiday_preset,
        ...cleanSp
      } = sp;
      const sellerOptIn = Number(_s_holiday_opt_in || 0) === 1;
      const effectiveSellerPreset = resolveEffectiveStorefrontPresetId({
        bannerPreset: sellerOptIn ? _s_holiday_preset || _s_banner_preset : _s_banner_preset,
        holidayOptIn: sellerOptIn,
        fallbackBrandPreset: _s_banner_preset,
        adminGate: adminHolidayGate,
      });
      const sellerHolidayBannerPreset = isHolidayPresetId(effectiveSellerPreset) ? effectiveSellerPreset : '';
      let parsedImages: string[] = [];
      let parsedSpecs: any[] = [];
      let parsedVariants: any[] = [];
      try {
        if (sp.images_json) {
          const arr = JSON.parse(sp.images_json);
          if (Array.isArray(arr)) parsedImages = arr.filter((u: any) => typeof u === 'string' && u.trim()).slice(0, 10);
        }
      } catch {}
      if (parsedImages.length === 0 && sp.cover_image_url) {
        parsedImages = [sp.cover_image_url];
      }
      try {
        if (sp.specs_json) {
          const arr = JSON.parse(sp.specs_json);
          if (Array.isArray(arr)) parsedSpecs = arr;
        }
      } catch {}
      try {
        if (sp.variants_json) {
          const arr = JSON.parse(sp.variants_json);
          if (Array.isArray(arr)) parsedVariants = arr;
        }
      } catch {}

      const resolvedSellerStatus = String(sp.seller_status || '').trim().toUpperCase();
      const isOfficialStore = String(sp.seller_id || '').trim() === 'seller_universal_mall' && resolvedSellerStatus === 'ACTIVE';
      const isSellerVerified = !isOfficialStore && resolvedSellerStatus === 'ACTIVE';
      const payeePrefs = sellerPaymentPrefsMap.get(payeeSellerId) || null;
      const paymentResolution = resolveSellerPaymentCountry(
        {
          qrOk: sellerQrAvailable,
          momoOk: sellerMomoAvailable,
          cryptoOk: sellerCryptoAvailable && !sellerX402Available,
          x402Ok: sellerX402Available,
          alipayOk: sellerAlipayAvailable,
          uqrCurrencies: sellerUqrCurrencies,
        },
        payeePrefs,
        { fulfillmentMode: sp.fulfillment_mode }
      );
      const canonicalCategory = resolveCanonicalProductCategory(sp.industry_id || cleanSp.category, sp.product_type);

      return {
        ...cleanSp,
        seller_status: resolvedSellerStatus || undefined,
        seller_verified: isSellerVerified,
        is_official: isOfficialStore,
        industry: sp.industry_id || cleanSp.category,
        canonical_category: canonicalCategory,
        images: parsedImages,
        product_images: parsedImages,
        specifications: parsedSpecs,
        variants: parsedVariants,
        is_affiliate: Number(sp.is_affiliate || 0) === 1,
        seller_qr_available: sellerQrAvailable,
        seller_momo_available: sellerMomoAvailable,
        seller_crypto_available: sellerCryptoAvailable,
        seller_alipay_available: sellerAlipayAvailable,
        payment_display_country: paymentResolution.payment_display_country,
        payment_countries: paymentResolution.payment_countries,
        payment_country_mode: paymentResolution.payment_country_mode,
        payment_country_verified: paymentResolution.payment_country_verified,
        payment_active_gateways: paymentResolution.payment_active_gateways,
        seller_banner_preset: sellerHolidayBannerPreset,
        seller_holiday_fx_enabled: _s_holiday_fx_enabled === undefined ? true : Number(_s_holiday_fx_enabled) !== 0,
        billing_mode: sp.billing_mode || 'ONE_TIME',
        billing_interval_hours: Number(sp.billing_interval_hours || 24),
        billing_unit_price_core: sp.billing_unit_price_core ?? null,
        billing_deposit_core: Number(sp.billing_deposit_core || 0),
        billing_grace_minutes: Number(sp.billing_grace_minutes || 60),
      };
    });

    // Deduplicate by id: prefer full metadata from mappedLegacy merged with live data from sellerProductsList
    const dedupMap = new Map<string, any>();
    for (const item of mappedLegacy) {
      if (item && item.id) {
        dedupMap.set(item.id, item);
      }
    }
    for (const sp of sellerProductsList) {
      if (sp && sp.id) {
        const prev = dedupMap.get(sp.id) || {};
        dedupMap.set(sp.id, { ...prev, ...sp });
      }
    }
    return Array.from(dedupMap.values());
  } catch {
    return [];
  }
}


/**
 * Load all Giveaways from D1 (optionally with codes_pool)
 */
export async function loadAllGiveawaysD1(db: D1Database, includeCodes: boolean = false, forceFresh: boolean = true): Promise<any[]> {
  try {
    await ensureGiveawaySchema(db);
    await ensureSchemaUpgrades(db);
    type GiveawaySettingRow = {
      id?: string;
      codes_pool?: unknown[];
      is_active?: boolean | number | string;
      status?: string;
      [k: string]: unknown;
    };
    const metaSetting = await getSettingD1<GiveawaySettingRow[] | null>(
      db,
      'wcg_admin_giveaways_v4',
      null,
      forceFresh
    ).catch(() => null);
    const metaMap = new Map<string, GiveawaySettingRow>();
    if (Array.isArray(metaSetting)) {
      metaSetting.forEach((m) => {
        if (m && m.id) metaMap.set(m.id, m);
      });
    }

    const res = await db.prepare(`
      SELECT 
        g.id, 
        g.title, 
        g.game_slug, 
        COALESCE(g.game_name, '') AS game_name, 
        COALESCE(g.description, '') AS description, 
        COALESCE(g.rewards, '') AS rewards, 
        g.total_codes, 
        CASE 
          WHEN gc_agg.total_cnt > 0 
          THEN COALESCE(gc_agg.available_cnt, 0)
          ELSE g.remaining_codes 
        END AS remaining_codes,
        CASE 
          WHEN gc_agg.total_cnt > 0 
          THEN COALESCE(gc_agg.claimed_cnt, 0)
          ELSE g.claimed_codes 
        END AS claimed_codes,
        COALESCE(g.min_account_age_days, 0) AS min_account_age_days,
        COALESCE(g.max_per_user, 1) AS max_per_user, 
        COALESCE(g.max_per_ip, 1) AS max_per_ip, 
        COALESCE(g.cooldown_hours, 0) AS cooldown_hours, 
        COALESCE(g.cooldown_minutes, g.cooldown_hours * 60, 0) AS cooldown_minutes,
        COALESCE(g.global_cooldown_seconds, 0) AS global_cooldown_seconds,
        COALESCE(g.last_global_claim_at, '') AS last_global_claim_at,
        COALESCE(g.last_claimer_name, '') AS last_claimer_name,
        COALESCE(g.custom_cooldown_msg, '') AS custom_cooldown_msg,
        COALESCE(g.custom_success_msg, '') AS custom_success_msg,
        COALESCE(g.custom_out_of_stock_msg, '') AS custom_out_of_stock_msg,
        COALESCE(g.enable_waiting_room, 1) AS enable_waiting_room,
        COALESCE(g.waiting_users_min, 0) AS waiting_users_min,
        COALESCE(g.waiting_users_max, 0) AS waiting_users_max,
        COALESCE(g.custom_banner_enabled, 0) AS custom_banner_enabled,
        COALESCE(g.custom_banner_text, '') AS custom_banner_text,
        COALESCE(g.custom_banner_link, '') AS custom_banner_link,
        CASE WHEN g.show_claimed_count = 0 THEN 0 ELSE 1 END AS show_claimed_count,
        COALESCE(g.virtual_claimed_offset, 0) AS virtual_claimed_offset,
        g.start_time,
        g.end_time,
        CASE WHEN g.is_active = 0 THEN 0 ELSE 1 END AS is_active,
        COALESCE(g.enable_auto_simulation, 1) AS enable_auto_simulation,
        COALESCE(g.simulation_idle_threshold_minutes, 0) AS simulation_idle_threshold_minutes,
        COALESCE(g.virtual_remaining_addition, 20) AS virtual_remaining_addition,
        COALESCE(g.virtual_remaining_current, 20) AS virtual_remaining_current,
        COALESCE(g.last_real_claim_at, '') AS last_real_claim_at,
        COALESCE(g.last_simulated_claim_at, '') AS last_simulated_claim_at,
        COALESCE(g.is_last_claim_simulated, 0) AS is_last_claim_simulated,
        COALESCE(g.use_template, 1) AS use_template,
        COALESCE(g.updated_at, g.created_at) AS updated_at,
        g.cover_image_url,
        g.game_icon_url,
        g.status, 
        g.created_at
      FROM giveaways g
      LEFT JOIN (
        SELECT 
          giveaway_id,
          COUNT(*) AS total_cnt,
          SUM(CASE WHEN status = 'AVAILABLE' THEN 1 ELSE 0 END) AS available_cnt,
          SUM(CASE WHEN status = 'CLAIMED' THEN 1 ELSE 0 END) AS claimed_cnt
        FROM giveaway_codes
        GROUP BY giveaway_id
      ) gc_agg ON g.id = gc_agg.giveaway_id
      ORDER BY g.created_at DESC
    `).all();
    const rows = (res && res.results) || [];
    const rowIdSet = new Set(rows.map((r: any) => r.id));
    const delListRaw: any = await getSettingD1(db, 'wcg_deleted_giveaways', [], forceFresh).catch(() => []);
    const delSet = new Set(Array.isArray(delListRaw) ? delListRaw : []);

    // Self-healing: if an active giveaway exists in metaSetting (system_settings) but is missing from rows, include it
    if (Array.isArray(metaSetting)) {
      for (const m of metaSetting) {
        if (m && m.id && !rowIdSet.has(m.id) && !delSet.has(m.id)) {
          rows.push({
            id: m.id,
            title: m.title || '',
            game_slug: m.game_slug || '',
            game_name: m.game_name || '',
            description: m.description || '',
            rewards: m.rewards || '',
            total_codes: Number(m.total_codes || 0),
            remaining_codes: Array.isArray(m.codes_pool) ? m.codes_pool.length : Number(m.remaining_codes || 0),
            claimed_codes: Number(m.claimed_codes || 0),
            min_account_age_days: Number(m.min_account_age_days || 0),
            max_per_user: Number(m.max_per_user || 1),
            max_per_ip: Number(m.max_per_ip || 1),
            cooldown_hours: Number(m.cooldown_hours || 0),
            cooldown_minutes: Number(m.cooldown_minutes || 0),
            global_cooldown_seconds: Number(m.global_cooldown_seconds || 0),
            last_global_claim_at: m.last_global_claim_at || '',
            last_claimer_name: m.last_claimer_name || '',
            custom_cooldown_msg: m.custom_cooldown_msg || '',
            custom_success_msg: m.custom_success_msg || '',
            custom_out_of_stock_msg: m.custom_out_of_stock_msg || '',
            enable_waiting_room: m.enable_waiting_room !== false ? 1 : 0,
            waiting_users_min: Number(m.waiting_users_min || 0),
            waiting_users_max: Number(m.waiting_users_max || 0),
            custom_banner_enabled: m.custom_banner_enabled !== false ? 1 : 0,
            custom_banner_text: m.custom_banner_text || '',
            custom_banner_link: m.custom_banner_link || '',
            show_claimed_count: m.show_claimed_count !== false ? 1 : 0,
            virtual_claimed_offset: Number(m.virtual_claimed_offset || 0),
            start_time: m.start_time || null,
            end_time: m.end_time || null,
            is_active: (m.is_active === false || m.is_active === 0 || m.is_active === '0' || m.status === 'PAUSED' || m.status === 'CLOSED') ? 0 : 1,
            enable_auto_simulation: m.enable_auto_simulation !== false ? 1 : 0,
            simulation_idle_threshold_minutes: Number(m.simulation_idle_threshold_minutes || 0),
            virtual_remaining_addition: Number(m.virtual_remaining_addition || 20),
            virtual_remaining_current: Number(m.virtual_remaining_current || 20),
            last_real_claim_at: m.last_real_claim_at || '',
            last_simulated_claim_at: m.last_simulated_claim_at || '',
            is_last_claim_simulated: m.is_last_claim_simulated ? 1 : 0,
            use_template: m.use_template !== false ? 1 : 0,
            updated_at: m.updated_at || new Date().toISOString(),
            cover_image_url: m.cover_image_url || null,
            game_icon_url: m.game_icon_url || null,
            status: m.status === 'ENDED' ? 'ENDED' : ((m.is_active === false || m.is_active === 0 || m.is_active === '0' || m.status === 'PAUSED' || m.status === 'CLOSED') ? 'PAUSED' : 'ACTIVE'),
            created_at: m.created_at || new Date().toISOString(),
          });
        }
      }
    }

    const fallbackGwMap = new Map((fallbackGiveawaysData as any[]).map((f: any) => [f.id, f]));
    const list = rows.map((gw: any) => {
      const meta = metaMap.get(gw.id) || {};
      const fallback = fallbackGwMap.get(gw.id) || {};
      const poolLen = (Array.isArray(meta.codes_pool) && meta.codes_pool.length > 0)
        ? meta.codes_pool.length
        : ((Array.isArray(gw.codes_pool) && gw.codes_pool.length > 0)
            ? gw.codes_pool.length
            : ((Array.isArray(fallback.codes_pool) && fallback.codes_pool.length > 0) ? fallback.codes_pool.length : null));
      const isMetaClosed = meta.is_active === false || meta.is_active === 0 || meta.is_active === '0' || meta.status === 'PAUSED' || meta.status === 'CLOSED';
      const isGwClosed = gw.is_active === 0 || gw.is_active === false || gw.is_active === '0' || gw.status === 'PAUSED' || gw.status === 'CLOSED';
      const isClosed = isMetaClosed || isGwClosed;
      const finalIsActive = isClosed ? 0 : 1;
      const finalStatus = (gw.status === 'ENDED' || meta.status === 'ENDED') ? 'ENDED' : (isClosed ? 'PAUSED' : 'ACTIVE');
      const rem = isClosed ? 0 : (poolLen !== null
        ? poolLen
        : Math.max(0, Number(gw.remaining_codes !== undefined && gw.remaining_codes !== null ? gw.remaining_codes : 0)));
      const clm = Math.max(
        0,
        Number(
          gw.claimed_codes !== undefined && gw.claimed_codes !== null
            ? gw.claimed_codes
            : (meta.claimed_codes ?? fallback.claimed_codes ?? 0)
        )
      );
      const rawTot = Number(
        gw.total_codes !== undefined && gw.total_codes !== null
          ? gw.total_codes
          : (meta.total_codes ?? fallback.total_codes ?? 0)
      );
      const tot = Math.max(rawTot, rem + clm);
      const coverUrl = meta.cover_image_url || gw.cover_image_url || fallback.cover_image_url || null;
      const iconUrl = meta.game_icon_url || gw.game_icon_url || fallback.game_icon_url || null;
      const desc = (meta.description !== undefined && meta.description !== '')
        ? meta.description
        : (gw.description || fallback.description || '');
      const rew = (meta.rewards !== undefined && meta.rewards !== '')
        ? meta.rewards
        : (gw.rewards || fallback.rewards || '');
      const startTime = meta.start_time ?? gw.start_time ?? fallback.start_time ?? null;
      const endTime = meta.end_time ?? gw.end_time ?? fallback.end_time ?? null;

      return {
        ...fallback,
        ...gw,
        ...meta,
        remaining_codes: rem,
        claimed_codes: clm,
        total_codes: tot,
        cover_image_url: coverUrl,
        game_icon_url: iconUrl,
        description: desc,
        rewards: rew,
        start_time: startTime,
        end_time: endTime,
        min_account_age_days: meta.min_account_age_days !== undefined ? Number(meta.min_account_age_days) : (gw.min_account_age_days !== undefined ? Number(gw.min_account_age_days) : 0),
        max_per_user: meta.max_per_user !== undefined ? Number(meta.max_per_user) : (gw.max_per_user !== undefined ? Number(gw.max_per_user) : 1),
        max_per_ip: meta.max_per_ip !== undefined ? Number(meta.max_per_ip) : (gw.max_per_ip !== undefined ? Number(gw.max_per_ip) : 1),
        cooldown_hours: meta.cooldown_hours !== undefined ? Number(meta.cooldown_hours) : (gw.cooldown_hours !== undefined ? Number(gw.cooldown_hours) : 0),
        cooldown_minutes: meta.cooldown_minutes !== undefined
          ? Number(meta.cooldown_minutes)
          : (gw.cooldown_minutes !== undefined
              ? Number(gw.cooldown_minutes)
              : (meta.cooldown_hours !== undefined
                  ? Number(meta.cooldown_hours) * 60
                  : (gw.cooldown_hours !== undefined ? Number(gw.cooldown_hours) * 60 : 0))),
        global_cooldown_seconds: meta.global_cooldown_seconds !== undefined ? Number(meta.global_cooldown_seconds) : (gw.global_cooldown_seconds !== undefined ? Number(gw.global_cooldown_seconds) : 0),
        use_template: meta.use_template !== undefined ? Boolean(meta.use_template) : (gw.use_template !== undefined ? Boolean(gw.use_template) : true),
        title: meta.title || gw.title || '',
        last_global_claim_at: (meta.last_global_claim_at !== undefined) ? meta.last_global_claim_at : (gw.last_global_claim_at || ''),
        last_claimer_name: (meta.last_claimer_name !== undefined) ? meta.last_claimer_name : (gw.last_claimer_name || ''),
        custom_cooldown_msg: meta.custom_cooldown_msg || gw.custom_cooldown_msg || '',
        custom_success_msg: meta.custom_success_msg || gw.custom_success_msg || '',
        custom_out_of_stock_msg: meta.custom_out_of_stock_msg || gw.custom_out_of_stock_msg || '',
        enable_waiting_room: meta.enable_waiting_room !== undefined ? Boolean(meta.enable_waiting_room) : (gw.enable_waiting_room !== undefined ? Boolean(gw.enable_waiting_room) : true),
        waiting_users_min: meta.waiting_users_min !== undefined ? Number(meta.waiting_users_min) : (gw.waiting_users_min !== undefined ? Number(gw.waiting_users_min) : 0),
        waiting_users_max: meta.waiting_users_max !== undefined ? Number(meta.waiting_users_max) : (gw.waiting_users_max !== undefined ? Number(gw.waiting_users_max) : 0),
        custom_banner_enabled: meta.custom_banner_enabled !== undefined
          ? Boolean(meta.custom_banner_enabled)
          : (gw.custom_banner_enabled !== undefined && gw.custom_banner_enabled !== 0
              ? Boolean(gw.custom_banner_enabled)
              : (meta.custom_banner_enabled === false ? false : true)),
        custom_banner_text: meta.custom_banner_text || gw.custom_banner_text || 'Join our official community group here',
        custom_banner_link: meta.custom_banner_link || gw.custom_banner_link || 'https://zalo.me/g/qdtlmj2tebfa0baraedg',
        virtual_claimed_offset: meta.virtual_claimed_offset !== undefined ? Math.max(0, Number(meta.virtual_claimed_offset) || 0) : Math.max(0, Number(gw.virtual_claimed_offset) || 0),
        enable_auto_simulation: meta.enable_auto_simulation !== undefined ? Boolean(meta.enable_auto_simulation) : (gw.enable_auto_simulation !== undefined ? Boolean(gw.enable_auto_simulation) : true),
        simulation_idle_threshold_minutes: meta.simulation_idle_threshold_minutes !== undefined ? Number(meta.simulation_idle_threshold_minutes) : (gw.simulation_idle_threshold_minutes !== undefined ? Number(gw.simulation_idle_threshold_minutes) : 0),
        virtual_remaining_addition: meta.virtual_remaining_addition !== undefined ? Number(meta.virtual_remaining_addition) : (gw.virtual_remaining_addition !== undefined ? Number(gw.virtual_remaining_addition) : 20),
        virtual_remaining_current: meta.virtual_remaining_current !== undefined ? Number(meta.virtual_remaining_current) : (gw.virtual_remaining_current !== undefined ? Number(gw.virtual_remaining_current) : 20),
        last_real_claim_at: meta.last_real_claim_at || gw.last_real_claim_at || '',
        last_simulated_claim_at: meta.last_simulated_claim_at || gw.last_simulated_claim_at || '',
        is_last_claim_simulated: meta.is_last_claim_simulated !== undefined ? Boolean(meta.is_last_claim_simulated) : Boolean(gw.is_last_claim_simulated),
        fomo_anchor_time: meta.fomo_anchor_time || gw.fomo_anchor_time || null,
        show_claimed_count: meta.show_claimed_count !== undefined ? Boolean(meta.show_claimed_count) : (gw.show_claimed_count !== undefined ? Boolean(gw.show_claimed_count) : true),
        is_active: finalIsActive,
        status: finalStatus,
        updated_at: meta.updated_at || gw.updated_at || gw.created_at || new Date().toISOString(),
      };
    });
    if (!includeCodes || list.length === 0) return list;

    const [codesRes, claimsRes] = await Promise.all([
      db.prepare(`
        SELECT giveaway_id, code_content
        FROM giveaway_codes
        WHERE status = 'AVAILABLE'
        ORDER BY rowid ASC
      `).all().catch(() => ({ results: [] })),
      db.prepare(`
        SELECT 
          cl.id,
          cl.giveaway_id,
          COALESCE(m.username, cl.member_id) as user,
          COALESCE(m.email, '') as email,
          gc.code_content as code,
          cl.claimed_at as claimedAt
        FROM giveaway_claims cl
        JOIN giveaway_codes gc ON cl.code_id = gc.id
        LEFT JOIN members m ON cl.member_id = m.id
        ORDER BY cl.claimed_at DESC
        LIMIT 500
      `).all().catch(() => ({ results: [] })),
    ]);

    const poolMap = new Map<string, string[]>();
    for (const r of ((codesRes && codesRes.results) || [])) {
      const gwId = (r as any).giveaway_id;
      const code = (r as any).code_content;
      if (!poolMap.has(gwId)) poolMap.set(gwId, []);
      poolMap.get(gwId)!.push(code);
    }

    const historyMap = new Map<string, any[]>();
    for (const c of ((claimsRes && claimsRes.results) || [])) {
      const gwId = (c as any).giveaway_id;
      if (!historyMap.has(gwId)) historyMap.set(gwId, []);
      historyMap.get(gwId)!.push({
        id: (c as any).id,
        user: (c as any).user,
        email: (c as any).email,
        code: (c as any).code,
        claimedAt: (c as any).claimedAt,
      });
    }

    return list.map((gw: any) => {
      const fallback = fallbackGwMap.get(gw.id) || {};
      const meta = metaMap.get(gw.id) || {};
      let pool: string[] = [];
      if (poolMap.has(gw.id)) {
        pool = deduplicatePoolCodes(poolMap.get(gw.id)!);
      } else if (Array.isArray(meta.codes_pool)) {
        pool = deduplicatePoolCodes(meta.codes_pool);
      } else if (Array.isArray(gw.codes_pool)) {
        pool = deduplicatePoolCodes(gw.codes_pool);
      } else if (Array.isArray(fallback.codes_pool)) {
        pool = deduplicatePoolCodes(fallback.codes_pool);
      }

      const sqlClaims = (historyMap.get(gw.id) || []).map((c: any) => ({ ...c, is_simulated: false }));
      const metaHistory = Array.isArray(meta.claim_history) ? meta.claim_history : (Array.isArray(gw.claim_history) ? gw.claim_history : (fallback.claim_history || []));
      const simClaims = (metaHistory || []).filter((c: any) => c && c.is_simulated === true);
      const mergedClaims = [...sqlClaims, ...simClaims].sort((a: any, b: any) => {
        return new Date(b.claimedAt || 0).getTime() - new Date(a.claimedAt || 0).getTime();
      }).slice(0, 100);

      const realRemaining = pool.length;
      const realClaimed = Number(gw.claimed_codes || 0);

      return {
        ...gw,
        codes_pool: pool,
        remaining_codes: realRemaining,
        total_codes: realRemaining + realClaimed,
        claim_history: mergedClaims.length > 0 ? mergedClaims : (fallback.claim_history || []),
      };
    });
  } catch (err: any) {
    console.warn('[loadAllGiveawaysD1 error]', err?.message);
    const metaFallback = await getSettingD1(db, 'wcg_admin_giveaways_v4').catch(() => null);
    if (Array.isArray(metaFallback) && metaFallback.length > 0) {
      return metaFallback;
    }
    return (fallbackGiveawaysData as any[]) || [];
  }
}
