import { ensureMarketplaceSchema } from '../../../services/d1_service';
import {
  evaluateAdminHolidayGate,
  getMarketplaceConfig,
  isAffiliateDirectSettlementEnabled,
  readPlatformWalletEnabledStrict,
  resolveEffectiveStorefrontPresetId,
} from '../../../services/marketplace_service';
import {
  AffiliateSettlementMode,
  computeDirectAffiliateSplit,
} from '../../../services/seller_affiliate_service';
import { ensureSellerSepaySchema, evaluateSellerQrEligibility, SellerSepayConfigRow } from '../../../services/seller_sepay_service';
import { ensureSellerMomoSchema, evaluateSellerMomoEligibility, SellerMomoConfigRow } from '../../../services/seller_momo_service';
import {
  ensureSellerCryptoSchema,
  evaluateSellerCryptoEligibility,
  getCryptoMinOrderUsd,
  normalizeCryptoProvider,
  parseAcceptedCurrencies,
  SellerCryptoConfigRow,
} from '../../../services/seller_crypto_service';
import {
  ensureSellerAlipaySchema,
  evaluateSellerAlipayEligibility,
  normalizeAlipayProviderMode,
  normalizeAlipaySettlementCurrency,
  SellerAlipayConfigRow,
} from '../../../services/seller_alipay_service';
import { getFxRates } from '../../../services/fx_rate_service';
import { getTrustTierInfo, SELLER_INITIAL_REPUTATION } from '../../../services/trust_service';
import { getPublicShopRiskSummaries } from '../../../services/scam_risk_service';
import { getVoucherPolicy } from '../../../services/voucher_helper';
import {
  resolveSellerPaymentCountry,
  type SellerPaymentCountryPrefs,
} from '../../../services/payment_country_service';
import { isHolidayPresetId } from '../../../../src/components/seller/storefrontThemes';

interface Env {
  DB: D1Database;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// GET: Public store details (§6.1)
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, params, request } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const slug = (params.slug as string || '').toLowerCase().trim();
    const requestedProductId = new URL(request.url).searchParams.get('product_id')?.trim() || '';

    let seller = await env.DB
      .prepare(`
        SELECT 
          id, name, slug, owner_member_id, avatar_url, cover_url, description,
          support_hours, warranty_policy, refund_policy, payment_guarantee_policy, reputation_score,
          status, is_vacation, COALESCE(fraud_banned, 0) AS fraud_banned, banner_preset, pinned_notice, shop_categories_json,
          COALESCE(holiday_opt_in, 0) AS holiday_opt_in,
          COALESCE(holiday_fx_enabled, 1) AS holiday_fx_enabled,
          COALESCE(holiday_preset, '') AS holiday_preset,
          created_at
        FROM sellers
        WHERE slug = ? AND deleted_at IS NULL
        LIMIT 1
      `)
      .bind(slug)
      .first<any>()
      .catch(async () =>
        await env.DB
          .prepare(`
            SELECT 
              id, name, slug, owner_member_id, avatar_url, cover_url, description,
              support_hours, warranty_policy, refund_policy, reputation_score,
              status, is_vacation, COALESCE(fraud_banned, 0) AS fraud_banned, banner_preset, pinned_notice, shop_categories_json,
              COALESCE(holiday_opt_in, 0) AS holiday_opt_in,
              COALESCE(holiday_fx_enabled, 1) AS holiday_fx_enabled,
              COALESCE(holiday_preset, '') AS holiday_preset,
              created_at
            FROM sellers
            WHERE slug = ? AND deleted_at IS NULL
            LIMIT 1
          `)
          .bind(slug)
          .first<any>()
      );

    if (!seller) {
      return new Response(
        JSON.stringify({ success: false, error: 'Store does not exist or is no longer active.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (seller.status !== 'TRIAL' && seller.status !== 'ACTIVE') {
      return new Response(
        JSON.stringify({ success: false, error: 'Store is not currently public or is temporarily suspended.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    await ensureSellerSepaySchema(env.DB);
    await ensureSellerMomoSchema(env.DB);
    await ensureSellerCryptoSchema(env.DB);
    await ensureSellerAlipaySchema(env.DB);
    const [availableProdCount, totalProdCount, completedOrdersCount, sepayCfg, momoCfg, mConfig, walletGate, directSettlementEnabled, cryptoCfg, alipayCfg, fxRates, vouchersRes, voucherPolicy, affListingsRes] = await Promise.all([
      env.DB.prepare(`
        SELECT COUNT(DISTINCT sp.id) as count
        FROM seller_products sp
        LEFT JOIN seller_codes sc ON sp.id = sc.product_id AND sc.status = 'IN_STOCK' AND sc.deleted_at IS NULL
        WHERE sp.seller_id = ? AND sp.status = 'APPROVED' AND COALESCE(sp.is_paused, 0) = 0 AND sp.deleted_at IS NULL
          AND (
            ((LOWER(COALESCE(sp.product_type, '')) = 'physical' OR UPPER(COALESCE(sp.fulfillment_mode, '')) = 'MANUAL_SERVICE') AND COALESCE(sp.stock_quantity, 0) > 0)
            OR sc.id IS NOT NULL
          )
      `)
        .bind(seller.id)
        .first<{ count: number }>(),
      env.DB.prepare(`
        SELECT COUNT(*) as count
        FROM seller_products sp
        WHERE sp.seller_id = ? AND sp.status = 'APPROVED' AND COALESCE(sp.is_paused, 0) = 0 AND sp.deleted_at IS NULL
      `)
        .bind(seller.id)
        .first<{ count: number }>()
        .catch(() => ({ count: 0 })),
      env.DB.prepare(`
        SELECT COUNT(*) as count
        FROM seller_orders
        WHERE seller_id = ? AND status IN ('PAID', 'DELIVERED', 'COMPLETED')
      `)
        .bind(seller.id)
        .first<{ count: number }>()
        .catch(() => ({ count: 0 })),
      env.DB.prepare(
        `SELECT seller_id, is_enabled, admin_locked, bank_name, account_number, account_holder,
                payment_prefix, fee_debt_core,
                CASE WHEN webhook_key_hash IS NOT NULL AND webhook_key_hash != '' THEN '1' ELSE '' END AS webhook_key_hash
         FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1`
      )
        .bind(seller.id)
        .first<SellerSepayConfigRow>()
        .catch(() => null),
      env.DB.prepare(
        `SELECT seller_id, is_active, admin_locked, partner_code, environment, fee_debt_core,
                CASE WHEN access_key_encrypted IS NOT NULL AND access_key_encrypted != '' THEN '1' ELSE '' END AS access_key_encrypted,
                CASE WHEN secret_key_encrypted IS NOT NULL AND secret_key_encrypted != '' THEN '1' ELSE '' END AS secret_key_encrypted
         FROM seller_momo_config WHERE seller_id = ? LIMIT 1`
      )
        .bind(seller.id)
        .first<SellerMomoConfigRow>()
        .catch(() => null),
      getMarketplaceConfig(env.DB),
      readPlatformWalletEnabledStrict(env.DB),
      isAffiliateDirectSettlementEnabled(env.DB),
      env.DB.prepare(
        `SELECT seller_id, is_active, admin_locked, provider, accepted_currencies, settlement_currency,
                min_order_usd, environment, x402_wallet_address, x402_network,
                CASE WHEN api_key_encrypted IS NOT NULL AND api_key_encrypted != '' THEN '1' ELSE '' END AS api_key_encrypted,
                CASE WHEN ipn_secret_encrypted IS NOT NULL AND ipn_secret_encrypted != '' THEN '1' ELSE '' END AS ipn_secret_encrypted,
                CASE WHEN public_key_encrypted IS NOT NULL AND public_key_encrypted != '' THEN '1' ELSE '' END AS public_key_encrypted
         FROM seller_crypto_config WHERE seller_id = ? LIMIT 1`
      )
        .bind(seller.id)
        .first<SellerCryptoConfigRow>()
        .catch(() =>
          env.DB.prepare(
            `SELECT seller_id, is_active, admin_locked, provider, accepted_currencies, settlement_currency,
                    min_order_usd, environment,
                    CASE WHEN api_key_encrypted IS NOT NULL AND api_key_encrypted != '' THEN '1' ELSE '' END AS api_key_encrypted,
                    CASE WHEN ipn_secret_encrypted IS NOT NULL AND ipn_secret_encrypted != '' THEN '1' ELSE '' END AS ipn_secret_encrypted,
                    CASE WHEN public_key_encrypted IS NOT NULL AND public_key_encrypted != '' THEN '1' ELSE '' END AS public_key_encrypted
             FROM seller_crypto_config WHERE seller_id = ? LIMIT 1`
          )
            .bind(seller.id)
            .first<SellerCryptoConfigRow>()
            .catch(() => null)
        ),
      env.DB.prepare(
        `SELECT seller_id, is_active, admin_locked, provider_mode, app_id, settlement_currency, environment,
                CASE WHEN private_key_encrypted IS NOT NULL AND private_key_encrypted != '' THEN '1' ELSE '' END AS private_key_encrypted,
                CASE WHEN public_key_encrypted IS NOT NULL AND public_key_encrypted != '' THEN '1' ELSE '' END AS public_key_encrypted,
                CASE WHEN webhook_secret_encrypted IS NOT NULL AND webhook_secret_encrypted != '' THEN '1' ELSE '' END AS webhook_secret_encrypted
         FROM seller_alipay_config WHERE seller_id = ? LIMIT 1`
      )
        .bind(seller.id)
        .first<SellerAlipayConfigRow>()
        .catch(() => null),
      getFxRates(env.DB),
      env.DB.prepare(`
        SELECT id, code, title, description, discount_type, discount_value, max_discount_core,
               min_order_core, usage_limit, used_count, per_user_limit, min_qty,
               first_shop_order_only, scope_mode, target_product_ids_json, target_shop_category,
               is_featured_on_mall, starts_at, expires_at
        FROM seller_vouchers
        WHERE seller_id = ? AND admin_status = 'APPROVED' AND is_active = 1
          AND COALESCE(is_public, 1) = 1 AND used_count < usage_limit
          AND (starts_at IS NULL OR starts_at = '' OR datetime(starts_at) <= datetime('now'))
          AND (expires_at IS NULL OR expires_at = '' OR datetime(expires_at) > datetime('now'))
        ORDER BY COALESCE(is_featured_on_mall, 0) DESC, created_at DESC
        LIMIT 20
      `)
        .bind(seller.id)
        .all<any>()
        .catch(() => ({ results: [] })),
      getVoucherPolicy(env.DB),
      env.DB.prepare(`
        SELECT sal.reseller_product_id, sal.supplier_seller_id, sal.partnership_id,
               sp_res.price_core AS selling_price_vnd,
               sp_orig.price_core AS origin_price_vnd,
               COALESCE(sp_orig.resell_discount_pct, 0) AS resell_discount_pct,
               COALESCE(sp_orig.resell_commission_pct, 0) AS resell_commission_pct,
               COALESCE(sp_orig.resell_enabled, 0) AS resell_enabled,
               sp_orig.status AS origin_status,
               COALESCE(sp_orig.is_paused, 0) AS origin_is_paused,
               sp_orig.deleted_at AS origin_deleted_at,
               sap.status AS partnership_status,
               COALESCE(sap.settlement_mode, 'SUPPLIER_DIRECT') AS settlement_mode,
               COALESCE(sap.reseller_credit_limit_vnd, 0) AS reseller_credit_limit_vnd,
               COALESCE(sap.open_reseller_debt_vnd, 0) AS open_reseller_debt_vnd,
               COALESCE(sap.settlement_paused, 0) AS settlement_paused,
               s_sup.name AS supplier_name,
               s_sup.status AS supplier_status,
               COALESCE(s_sup.is_vacation, 0) AS supplier_is_vacation,
               s_sup.deleted_at AS supplier_deleted_at
        FROM seller_affiliate_listings sal
        JOIN seller_products sp_res ON sal.reseller_product_id = sp_res.id
        JOIN seller_products sp_orig ON sal.supplier_product_id = sp_orig.id
        JOIN seller_affiliate_partnerships sap ON sal.partnership_id = sap.id
        JOIN sellers s_sup ON sal.supplier_seller_id = s_sup.id
        WHERE sal.reseller_seller_id = ?
          AND sal.status = 'ACTIVE'
          AND sp_res.deleted_at IS NULL
          AND sp_res.status = 'APPROVED'
          AND COALESCE(sp_res.is_paused, 0) = 0
        LIMIT 200
      `)
        .bind(seller.id)
        .all<any>()
        .catch(() => ({ results: [] })),
    ]);

    const walletEnabled = walletGate.enabled;
    const affRows = affListingsRes?.results || [];
    const supplierIds: string[] = Array.from(
      new Set<string>(affRows.map((r: any) => String(r.supplier_seller_id || '')).filter((id: string) => Boolean(id) && id !== seller.id))
    );
    const supSepayMap = new Map<string, SellerSepayConfigRow | null>([[seller.id, sepayCfg || null]]);
    const supMomoMap = new Map<string, SellerMomoConfigRow | null>([[seller.id, momoCfg || null]]);
    const supCryptoMap = new Map<string, SellerCryptoConfigRow | null>([[seller.id, cryptoCfg || null]]);
    const supAlipayMap = new Map<string, SellerAlipayConfigRow | null>([[seller.id, alipayCfg || null]]);
    const supUqrCurrenciesMap = new Map<string, string[]>();
    const supPaymentPrefsMap = new Map<string, SellerPaymentCountryPrefs | null>();

    const chunkIds = (ids: string[], size = 50): string[][] => {
      const out: string[][] = [];
      for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
      return out;
    };

    const allPayeeLookupIds = Array.from(new Set<string>([seller.id, ...supplierIds]));
    for (const chunk of chunkIds(allPayeeLookupIds, 50)) {
      const ph = chunk.map(() => '?').join(', ');
      const [uqrCurRes, prefRowsRes] = await Promise.all([
        env.DB.prepare(
          `SELECT seller_id, settlement_currency FROM seller_qr_gateways
           WHERE seller_id IN (${ph}) AND is_enabled = 1 AND COALESCE(admin_locked, 0) = 0`
        )
          .bind(...chunk)
          .all<{ seller_id?: string; settlement_currency?: string }>()
          .catch(() => ({ results: [] })),
        env.DB.prepare(
          `SELECT id, payment_country_mode, payment_country_primary, payment_country_admin_lock
           FROM sellers WHERE id IN (${ph}) AND deleted_at IS NULL`
        )
          .bind(...chunk)
          .all<SellerPaymentCountryPrefs & { id?: string }>()
          .catch(() => ({ results: [] })),
      ]);
      for (const r of (uqrCurRes as any)?.results || []) {
        const sid = String(r?.seller_id || '');
        const cur = String(r?.settlement_currency || '').trim().toUpperCase();
        if (!sid || !cur) continue;
        const arr = supUqrCurrenciesMap.get(sid) || [];
        if (!arr.includes(cur)) arr.push(cur);
        supUqrCurrenciesMap.set(sid, arr);
      }
      for (const r of (prefRowsRes as any)?.results || []) {
        if (r?.id) supPaymentPrefsMap.set(String(r.id), r);
      }
    }

    for (const supChunk of chunkIds(supplierIds, 50)) {
      const ph = supChunk.map(() => '?').join(', ');
      const [sepayBatch, momoBatch, cryptoBatch, alipayBatch] = await Promise.all([
        env.DB.prepare(
          `SELECT seller_id, is_enabled, admin_locked, bank_name, account_number, account_holder,
                  payment_prefix, fee_debt_core,
                  CASE WHEN webhook_key_hash IS NOT NULL AND webhook_key_hash != '' THEN '1' ELSE '' END AS webhook_key_hash
           FROM seller_sepay_configs WHERE seller_id IN (${ph})`
        )
          .bind(...supChunk)
          .all<SellerSepayConfigRow>()
          .catch(() => ({ results: [] })),
        env.DB.prepare(
          `SELECT seller_id, is_active, admin_locked, partner_code, environment, fee_debt_core,
                  CASE WHEN access_key_encrypted IS NOT NULL AND access_key_encrypted != '' THEN '1' ELSE '' END AS access_key_encrypted,
                  CASE WHEN secret_key_encrypted IS NOT NULL AND secret_key_encrypted != '' THEN '1' ELSE '' END AS secret_key_encrypted
           FROM seller_momo_config WHERE seller_id IN (${ph})`
        )
          .bind(...supChunk)
          .all<SellerMomoConfigRow>()
          .catch(() => ({ results: [] })),
        env.DB.prepare(
          `SELECT seller_id, is_active, admin_locked, provider, accepted_currencies, settlement_currency,
                  min_order_usd, environment, x402_wallet_address, x402_network,
                  CASE WHEN api_key_encrypted IS NOT NULL AND api_key_encrypted != '' THEN '1' ELSE '' END AS api_key_encrypted,
                  CASE WHEN ipn_secret_encrypted IS NOT NULL AND ipn_secret_encrypted != '' THEN '1' ELSE '' END AS ipn_secret_encrypted,
                  CASE WHEN public_key_encrypted IS NOT NULL AND public_key_encrypted != '' THEN '1' ELSE '' END AS public_key_encrypted
           FROM seller_crypto_config WHERE seller_id IN (${ph})`
        )
          .bind(...supChunk)
          .all<SellerCryptoConfigRow>()
          .catch(() =>
            env.DB.prepare(
              `SELECT seller_id, is_active, admin_locked, provider, accepted_currencies, settlement_currency,
                      min_order_usd, environment,
                      CASE WHEN api_key_encrypted IS NOT NULL AND api_key_encrypted != '' THEN '1' ELSE '' END AS api_key_encrypted,
                      CASE WHEN ipn_secret_encrypted IS NOT NULL AND ipn_secret_encrypted != '' THEN '1' ELSE '' END AS ipn_secret_encrypted,
                      CASE WHEN public_key_encrypted IS NOT NULL AND public_key_encrypted != '' THEN '1' ELSE '' END AS public_key_encrypted
               FROM seller_crypto_config WHERE seller_id IN (${ph})`
            )
              .bind(...supChunk)
              .all<SellerCryptoConfigRow>()
              .catch(() => ({ results: [] }))
          ),
        env.DB.prepare(
          `SELECT seller_id, is_active, admin_locked, provider_mode, app_id, settlement_currency, environment,
                  CASE WHEN private_key_encrypted IS NOT NULL AND private_key_encrypted != '' THEN '1' ELSE '' END AS private_key_encrypted,
                  CASE WHEN public_key_encrypted IS NOT NULL AND public_key_encrypted != '' THEN '1' ELSE '' END AS public_key_encrypted,
                  CASE WHEN webhook_secret_encrypted IS NOT NULL AND webhook_secret_encrypted != '' THEN '1' ELSE '' END AS webhook_secret_encrypted
           FROM seller_alipay_config WHERE seller_id IN (${ph})`
        )
          .bind(...supChunk)
          .all<SellerAlipayConfigRow>()
          .catch(() => ({ results: [] })),
      ]);
      for (const supId of supChunk) {
        if (!supSepayMap.has(supId)) supSepayMap.set(supId, null);
        if (!supMomoMap.has(supId)) supMomoMap.set(supId, null);
        if (!supCryptoMap.has(supId)) supCryptoMap.set(supId, null);
        if (!supAlipayMap.has(supId)) supAlipayMap.set(supId, null);
      }
      for (const r of sepayBatch?.results || []) if (r?.seller_id) supSepayMap.set(String(r.seller_id), r);
      for (const r of momoBatch?.results || []) if (r?.seller_id) supMomoMap.set(String(r.seller_id), r);
      for (const r of cryptoBatch?.results || []) if (r?.seller_id) supCryptoMap.set(String(r.seller_id), r);
      for (const r of alipayBatch?.results || []) if (r?.seller_id) supAlipayMap.set(String(r.seller_id), r);
    }

    let resellerOwnerCoreBalance = 0;
    if (walletEnabled && affRows.length > 0 && seller.owner_member_id) {
      const ownerRow = await env.DB.prepare('SELECT COALESCE(balance, 0) AS balance FROM members WHERE id = ? LIMIT 1')
        .bind(seller.owner_member_id)
        .first<{ balance?: number }>()
        .catch(() => null);
      resellerOwnerCoreBalance = Number(ownerRow?.balance || 0);
    }

    const affiliateListingGateways: Record<string, any> = {};
    for (const row of affRows) {
      const settlementMode: AffiliateSettlementMode =
        String(row.settlement_mode || 'SUPPLIER_DIRECT').toUpperCase() === 'RESELLER_DIRECT'
          ? 'RESELLER_DIRECT'
          : 'SUPPLIER_DIRECT';
      const isDirectAff = !walletEnabled && directSettlementEnabled;
      const payeeSellerId = isDirectAff && settlementMode === 'SUPPLIER_DIRECT'
        ? String(row.supplier_seller_id)
        : seller.id;
      const payeeSellerName = isDirectAff && settlementMode === 'SUPPLIER_DIRECT'
        ? String(row.supplier_name || '')
        : seller.name;

      const baseOriginPrice = Number(row.origin_price_vnd || 0);
      const discPct = Math.min(100, Math.max(0, Number(row.resell_discount_pct || 0)));
      const commPct = Math.min(100, Math.max(0, Number(row.resell_commission_pct || 0)));
      const wholesalePriceVnd = Math.max(0, Math.round(baseOriginPrice * (1 - discPct / 100)));
      const directSplit = computeDirectAffiliateSplit({
        sellingPriceVnd: Number(row.selling_price_vnd || 0),
        wholesalePriceVnd,
        commissionRatePct: commPct,
        platformWalletEnabled: walletEnabled,
        platformFeePct: walletEnabled ? mConfig.affiliate_digital_fee_pct : 0,
      });
      const supplierPayoutVnd = Math.max(0, Math.round(Number(directSplit.supplierPayoutVnd || 0)));

      const supplierOperational =
        !row.origin_deleted_at &&
        Number(row.resell_enabled || 0) === 1 &&
        (!row.origin_status || row.origin_status === 'APPROVED') &&
        Number(row.origin_is_paused || 0) === 0 &&
        !row.supplier_deleted_at &&
        (row.supplier_status === 'ACTIVE' || row.supplier_status === 'TRIAL') &&
        Number(row.supplier_is_vacation || 0) === 0;

      const partnershipOk =
        mConfig.affiliate_enabled !== false &&
        row.partnership_status === 'APPROVED' &&
        (walletEnabled || directSettlementEnabled) &&
        supplierOperational;

      let directHeadroomOk = true;
      if (isDirectAff) {
        if (Number(row.settlement_paused || 0) === 1) {
          directHeadroomOk = false;
        } else if (settlementMode === 'RESELLER_DIRECT') {
          const headroom = Number(row.reseller_credit_limit_vnd || 0) - Number(row.open_reseller_debt_vnd || 0);
          if (headroom < supplierPayoutVnd) {
            directHeadroomOk = false;
          }
        }
      }

      const pSepayCfg = supSepayMap.get(payeeSellerId) || null;
      const pMomoCfg = supMomoMap.get(payeeSellerId) || null;
      const pCryptoCfg = supCryptoMap.get(payeeSellerId) || null;
      const pAlipayCfg = supAlipayMap.get(payeeSellerId) || null;

      const allowEval = partnershipOk && directHeadroomOk;
      const qrOk = allowEval
        ? evaluateSellerQrEligibility({
            sepayConfig: pSepayCfg,
            marketplaceConfig: mConfig,
            isAffiliate: true,
            wholesaleNeededCore: isDirectAff ? 0 : supplierPayoutVnd,
            sellerOwnerCoreBalance: isDirectAff ? 0 : resellerOwnerCoreBalance,
            skipCoreWholesaleCheck: isDirectAff,
            directSettlementMode: isDirectAff ? settlementMode : null,
          }).eligible
        : false;
      const momoOk = allowEval
        ? evaluateSellerMomoEligibility({
            momoConfig: pMomoCfg,
            marketplaceConfig: mConfig,
            isAffiliate: true,
            wholesaleNeededCore: isDirectAff ? 0 : supplierPayoutVnd,
            sellerOwnerCoreBalance: isDirectAff ? 0 : resellerOwnerCoreBalance,
            skipCoreWholesaleCheck: isDirectAff,
            directSettlementMode: isDirectAff ? settlementMode : null,
          }).eligible
        : false;
      const cryptoOk = allowEval
        ? evaluateSellerCryptoEligibility({
            cryptoConfig: pCryptoCfg,
            marketplaceConfig: mConfig,
            isAffiliate: true,
            wholesaleNeededCore: isDirectAff ? 0 : supplierPayoutVnd,
            sellerOwnerCoreBalance: isDirectAff ? 0 : resellerOwnerCoreBalance,
            skipCoreWholesaleCheck: isDirectAff,
            directSettlementMode: isDirectAff ? settlementMode : null,
          }).eligible
        : false;
      const alipayOk = allowEval
        ? evaluateSellerAlipayEligibility({
            alipayConfig: pAlipayCfg,
            marketplaceConfig: mConfig,
            isAffiliate: true,
            wholesaleNeededCore: isDirectAff ? 0 : supplierPayoutVnd,
            sellerOwnerCoreBalance: isDirectAff ? 0 : resellerOwnerCoreBalance,
            skipCoreWholesaleCheck: isDirectAff,
            directSettlementMode: isDirectAff ? settlementMode : null,
          }).eligible
        : false;

      const pUqrCurrencies = allowEval ? (supUqrCurrenciesMap.get(payeeSellerId) || []) : [];
      const pIsX402 = Boolean(pCryptoCfg) && normalizeCryptoProvider(pCryptoCfg?.provider) === 'X402_DIRECT';
      const pPaymentRes = resolveSellerPaymentCountry(
        {
          qrOk,
          momoOk,
          cryptoOk: cryptoOk && !pIsX402,
          x402Ok: cryptoOk && pIsX402,
          alipayOk,
          uqrCurrencies: pUqrCurrencies,
        },
        supPaymentPrefsMap.get(payeeSellerId) || null
      );

      affiliateListingGateways[String(row.reseller_product_id)] = {
        product_id: String(row.reseller_product_id),
        payee_seller_id: payeeSellerId,
        payee_seller_name: payeeSellerName,
        affiliate_settlement_mode: isDirectAff ? settlementMode : null,
        seller_qr_available: qrOk,
        seller_momo_available: momoOk,
        seller_crypto_available: cryptoOk,
        seller_alipay_available: alipayOk,
        payment_display_country: pPaymentRes.payment_display_country,
        payment_countries: pPaymentRes.payment_countries,
        payment_country_mode: pPaymentRes.payment_country_mode,
        payment_country_verified: pPaymentRes.payment_country_verified,
        payment_active_gateways: pPaymentRes.payment_active_gateways,
        available_gateways: {
          core: walletEnabled,
          sepay: qrOk,
          momo: momoOk,
          crypto: cryptoOk,
          alipay: alipayOk,
          universal_qr: pUqrCurrencies.length > 0,
        },
        crypto_accepted_currencies: pCryptoCfg ? parseAcceptedCurrencies(pCryptoCfg.accepted_currencies) : [],
        alipay_settlement_currency: pAlipayCfg
          ? normalizeAlipaySettlementCurrency(pAlipayCfg.settlement_currency, normalizeAlipayProviderMode(pAlipayCfg.provider_mode))
          : 'CNY',
        crypto_min_usd: getCryptoMinOrderUsd(pCryptoCfg),
        crypto_min_vnd: Math.ceil(getCryptoMinOrderUsd(pCryptoCfg) * fxRates.vnd_per_usd),
      };
    }

    let shopCategories: string[] = [];
    try {
      if (seller.shop_categories_json) {
        const parsed = JSON.parse(seller.shop_categories_json);
        if (Array.isArray(parsed)) {
          shopCategories = parsed.filter((c: any) => typeof c === 'string' && c.trim()).slice(0, 15);
        }
      }
    } catch {}

    const hasAvailableProducts = (availableProdCount?.count || 0) > 0;
    const qrEligibility = evaluateSellerQrEligibility({
      sepayConfig: sepayCfg || null,
      marketplaceConfig: mConfig,
    });
    const momoEligibility = evaluateSellerMomoEligibility({
      momoConfig: momoCfg || null,
      marketplaceConfig: mConfig,
    });
    const cryptoEligibility = evaluateSellerCryptoEligibility({
      cryptoConfig: cryptoCfg || null,
      marketplaceConfig: mConfig,
    });
    const alipayEligibility = evaluateSellerAlipayEligibility({
      alipayConfig: alipayCfg || null,
      marketplaceConfig: mConfig,
    });
    const cryptoMinUsd = getCryptoMinOrderUsd(cryptoCfg || null);
    const cryptoMinVnd = Math.ceil(cryptoMinUsd * fxRates.vnd_per_usd);
    const alipayMode = alipayCfg ? normalizeAlipayProviderMode(alipayCfg.provider_mode) : 'STRIPE_ALIPAY';
    const alipayCurrency = alipayCfg
      ? normalizeAlipaySettlementCurrency(alipayCfg.settlement_currency, alipayMode)
      : 'CNY';
    const alipayMinCny = 1;
    const alipayMinVnd =
      alipayCurrency === 'USD'
        ? Math.ceil(1 * fxRates.vnd_per_usd)
        : Math.ceil(alipayMinCny * fxRates.vnd_per_cny);
    const adminHolidayGate = evaluateAdminHolidayGate(mConfig);
    const sellerHolidayOptIn = Number(seller.holiday_opt_in || 0) === 1;
    const effectiveBannerPreset = resolveEffectiveStorefrontPresetId({
      bannerPreset: sellerHolidayOptIn ? (seller.holiday_preset || seller.banner_preset) : seller.banner_preset,
      holidayOptIn: sellerHolidayOptIn,
      fallbackBrandPreset: seller.banner_preset,
      adminGate: adminHolidayGate,
    });
    const isHolidayActive = isHolidayPresetId(effectiveBannerPreset);
    const riskSummaryMap = await getPublicShopRiskSummaries(env.DB, [seller.id]).catch(() => ({}));
    const storeRiskSummary = (riskSummaryMap as Record<string, any>)[seller.id] || null;
    let telegramBotPublic: { active: boolean; bot_username: string | null } = {
      active: false,
      bot_username: null,
    };
    if (seller.status === 'ACTIVE' && !seller.is_vacation && Number(seller.fraud_banned || 0) === 0) {
      try {
        const { getSellerTelegramBotGlobalPolicy } = await import('../../../services/seller_telegram_bot_service');
        const tgPolicy = await getSellerTelegramBotGlobalPolicy(env.DB);
        if (tgPolicy.global_enabled) {
          const tgRow = await env.DB.prepare(
            `SELECT bot_username FROM seller_telegram_bots
             WHERE seller_id = ? AND approval_status = 'APPROVED' AND is_enabled = 1 AND admin_locked = 0 LIMIT 1`
          )
            .bind(seller.id)
            .first<{ bot_username: string }>();
          if (tgRow?.bot_username) {
            telegramBotPublic = { active: true, bot_username: tgRow.bot_username };
          }
        }
      } catch {}
    }

    const requestedAff = requestedProductId ? affiliateListingGateways[requestedProductId] : null;
    const effectivePayeeSellerId = requestedAff ? requestedAff.payee_seller_id : seller.id;
    let universalQrGateways: Array<Record<string, any>> = [];
    const sellerEligibleForQr =
      (String(seller.status || '').toUpperCase() === 'ACTIVE' || String(seller.status || '').toUpperCase() === 'TRIAL') &&
      Number(seller.fraud_banned || 0) === 0;
    if (sellerEligibleForQr && (!requestedAff || requestedAff.available_gateways?.universal_qr)) {
      try {
        const uqrRows = await env.DB.prepare(`
          SELECT id, seller_id, provider_code, preset_code, engine_type, display_label,
                 settlement_currency, match_mode, public_account_json, priority_order
          FROM seller_qr_gateways
          WHERE seller_id = ? AND is_enabled = 1 AND admin_locked = 0
          ORDER BY priority_order ASC, created_at ASC
        `)
          .bind(effectivePayeeSellerId)
          .all<any>();
        universalQrGateways = (uqrRows?.results || []).map((g: any) => {
          let pubAcc: Record<string, any> = {};
          try { pubAcc = JSON.parse(g.public_account_json || '{}'); } catch {}
          const curr = String(g.settlement_currency || 'VND').toUpperCase();
          const exp = ['VND', 'IDR', 'KRW', 'JPY', 'KHR', 'LAK'].includes(curr) ? 0 : 2;
          return {
            id: g.id,
            provider_code: g.provider_code,
            preset_code: g.preset_code || '',
            engine_type: g.engine_type,
            display_label: g.display_label,
            settlement_currency: curr,
            currency_exponent: exp,
            match_mode: g.match_mode,
            public_account: pubAcc,
            priority_order: Number(g.priority_order || 100),
          };
        });
      } catch {}
    }
    const effectiveSepayAvailable = requestedAff ? requestedAff.seller_qr_available : qrEligibility.eligible;
    const effectiveMomoAvailable = requestedAff ? requestedAff.seller_momo_available : momoEligibility.eligible;
    const effectiveCryptoAvailable = requestedAff ? requestedAff.seller_crypto_available : cryptoEligibility.eligible;
    const effectiveAlipayAvailable = requestedAff ? requestedAff.seller_alipay_available : alipayEligibility.eligible;
    const effectiveCryptoAccepted = requestedAff ? requestedAff.crypto_accepted_currencies : (cryptoCfg ? parseAcceptedCurrencies(cryptoCfg.accepted_currencies) : []);
    const effectiveAlipayCurrency = requestedAff ? requestedAff.alipay_settlement_currency : alipayCurrency;
    const effectiveCryptoMinUsd = requestedAff ? requestedAff.crypto_min_usd : cryptoMinUsd;
    const effectiveCryptoMinVnd = requestedAff ? requestedAff.crypto_min_vnd : cryptoMinVnd;
    const effectiveCryptoCfg = supCryptoMap.get(effectivePayeeSellerId) || cryptoCfg || null;
    const effectiveIsX402 =
      Boolean(effectiveCryptoCfg) &&
      normalizeCryptoProvider(effectiveCryptoCfg?.provider) === 'X402_DIRECT';
    const effectiveUqrCurrencies = universalQrGateways
      .map((g) => String(g.settlement_currency || '').trim().toUpperCase())
      .filter(Boolean);
    const storePaymentResolution = requestedAff
      ? {
          payment_display_country: requestedAff.payment_display_country ?? null,
          payment_countries: requestedAff.payment_countries ?? [],
          payment_country_mode: requestedAff.payment_country_mode ?? null,
          payment_country_verified: Boolean(requestedAff.payment_country_verified),
          payment_active_gateways: requestedAff.payment_active_gateways ?? [],
        }
      : resolveSellerPaymentCountry(
          { qrOk: effectiveSepayAvailable, momoOk: effectiveMomoAvailable, cryptoOk: effectiveCryptoAvailable && !effectiveIsX402, x402Ok: effectiveCryptoAvailable && effectiveIsX402, alipayOk: effectiveAlipayAvailable, uqrCurrencies: effectiveUqrCurrencies },
          supPaymentPrefsMap.get(effectivePayeeSellerId) || null
        );

    return new Response(
      JSON.stringify({
        success: true,
        store: {
          id: seller.id,
          name: seller.name,
          slug: seller.slug,
          status: seller.status,
          avatar_url: seller.avatar_url,
          cover_url: seller.cover_url,
          banner_preset: seller.banner_preset || 'aurora_indigo',
          effective_banner_preset: effectiveBannerPreset,
          holiday_opt_in: sellerHolidayOptIn,
          holiday_active: isHolidayActive,
          holiday_fx_enabled: seller.holiday_fx_enabled === undefined ? true : Number(seller.holiday_fx_enabled) !== 0,
          pinned_notice: seller.pinned_notice || '',
          shop_categories: shopCategories,
          vouchers: vouchersRes?.results || [],
          voucher_policy: voucherPolicy,
          description: seller.description,
          support_hours: seller.support_hours,
          warranty_policy: seller.warranty_policy ?? '',
          refund_policy: seller.refund_policy ?? '',
          payment_guarantee_policy: seller.payment_guarantee_policy ?? '',
          reputation_score:
            seller.reputation_score !== undefined && seller.reputation_score !== null
              ? Number(seller.reputation_score)
              : SELLER_INITIAL_REPUTATION,
          reputation_tier: getTrustTierInfo(
            seller.reputation_score !== undefined && seller.reputation_score !== null
              ? Number(seller.reputation_score)
              : SELLER_INITIAL_REPUTATION,
            SELLER_INITIAL_REPUTATION
          ).tier,
          risk_summary: storeRiskSummary,
          is_vacation: Boolean(seller.is_vacation),
          total_products: Number(totalProdCount?.count || 0),
          completed_orders_count: Number(completedOrdersCount?.count || 0),
          has_available_products: hasAvailableProducts,
          platform_wallet_enabled: walletEnabled,
          affiliate_direct_settlement_enabled: directSettlementEnabled,
          payee_seller_id: requestedAff ? requestedAff.payee_seller_id : seller.id,
          payee_seller_name: requestedAff ? requestedAff.payee_seller_name : seller.name,
          affiliate_settlement_mode: requestedAff ? requestedAff.affiliate_settlement_mode : null,
          sepay_qr_available: effectiveSepayAvailable,
          seller_qr_available: effectiveSepayAvailable,
          telegram_bot: telegramBotPublic,
          momo_available: effectiveMomoAvailable,
          seller_momo_available: effectiveMomoAvailable,
          crypto_available: effectiveCryptoAvailable,
          seller_crypto_available: effectiveCryptoAvailable,
          alipay_available: effectiveAlipayAvailable,
          seller_alipay_available: effectiveAlipayAvailable,
          crypto_accepted_currencies: effectiveCryptoAccepted,
          alipay_settlement_currency: effectiveAlipayCurrency,
          crypto_min_usd: effectiveCryptoMinUsd,
          alipay_min_cny: alipayMinCny,
          crypto_min_vnd: effectiveCryptoMinVnd,
          alipay_min_vnd: alipayMinVnd,
          fx_rates: fxRates,
          universal_qr_gateways: universalQrGateways,
          payment_display_country: storePaymentResolution.payment_display_country,
          payment_countries: storePaymentResolution.payment_countries,
          payment_country_mode: storePaymentResolution.payment_country_mode,
          payment_country_verified: storePaymentResolution.payment_country_verified,
          payment_active_gateways: storePaymentResolution.payment_active_gateways,
          available_gateways: {
            core: walletEnabled,
            sepay: effectiveSepayAvailable,
            momo: effectiveMomoAvailable,
            crypto: effectiveCryptoAvailable,
            alipay: effectiveAlipayAvailable,
            universal_qr: universalQrGateways.length > 0,
          },
          affiliate_listing_gateways: affiliateListingGateways,
          created_at: seller.created_at,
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
