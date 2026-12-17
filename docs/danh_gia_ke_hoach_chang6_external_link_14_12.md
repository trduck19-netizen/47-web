# CODEBASE AUDIT REVIEW: STAGE 6 PLAN (`EXTERNAL_LINK`) FOR `47-web`

> *Historical multi-round review translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*
>
> **Date:** `14/12/2026` | **Scope:** Audit of Stage 6 (`v1.0 -> v1.1 -> v1.2 Final`) against real `schema/d1_prod_schema.sql`, `functions/*`, `src/*`, and `src/locales/*`.

---

## 1. Round 1 Audit (`v1.0`): 6 Source Mismatches + 4 Operational Traps Found
1. **Mismatch 1 (P0 -- 100% `404`):** `seller_products.status` uses **`'APPROVED'`** (`d1_prod_schema.sql#L1669`), NOT `'ACTIVE'` (which belongs to `sellers.status`). Require `UPPER(sp.status) = 'APPROVED' AND COALESCE(sp.is_paused, 0) = 0 AND sp.deleted_at IS NULL` + `UPPER(s.status) IN ('ACTIVE', 'TRIAL') AND COALESCE(s.fraud_banned, 0) = 0 AND COALESCE(s.is_vacation, 0) = 0`.
2. **Mismatch 2 (P0 -- Compile Error):** `functions/services/ssrf_service.ts` exports `isSafeExternalUrl` (`L235`) and `resolveAndValidateHostDns` (`L279`), whereas `validateOutboundHttpsUrlWithDns` lives in `supplier_connector_service.ts#L283` (and permits port `8443`). Lock port strictly to `443`.
3. **Mismatch 3 (P0 -- Storefront Plumbing & `stock_quantity = 0`):** Storefront reads `/api/sync-lite` -> `loadAllStoreProductsD1` (`d1_service.ts#L7881-8029`), and `dataService.ts#L3157-3162` demotes `stock_quantity = 0` to the bottom. Dual-write `seller_products.fulfillment_mode = 'EXTERNAL_LINK'` + `seller_product_digital_configs.delivery_mode = 'EXTERNAL_LINK'`, omit raw `external_url` from `/api/sync-lite` (~49 KB Lean budget), and sort `EXTERNAL_LINK` alongside in-stock items.
4. **Mismatch 4 (P0 -- Live Checkout & Cart Routes):** Live Non-Custodial orders use `seller-orders/multi.ts` (`L385`) & `seller-orders/index.ts` (`L230`), not legacy `orders/create.ts`; also block `cart/index.ts`, `cart/sync.ts`, `seller/products/[id]/resell.ts#L40`, and `seller/deal-hunter/offers.ts`.
5. **Mismatch 5 (`price_core > 0` & AI Moderation):** Keep `price_core > 0` mandatory; exempt target marketplace mentions from `OFF_PLATFORM_LURE` (`gemini_ai_service.ts#L1463`) while continuing to block personal phone/Zalo/Telegram/bank numbers.
6. **Mismatch 6 (Stage 5 Independence & Missing `bumpCatalogEpoch`):** Decouple from unbuilt Stage 5 features (`R2_FILE`, `hybrid_search_service.ts`) and add `bumpCatalogEpoch(env.DB)` to `admin/sellers/[id]/suspend.ts`, `unsuspend.ts`, and `admin/seller-products/[id]/reject.ts`.
7. **4 Security Traps Addressed:** (a) Soft-fallback on CDN `403`/timeout for `OFFICIAL_MARKETPLACE_SHORTENERS`; (b) filter `HEAD`, `Purpose/Sec-Purpose: prefetch`, and bot UAs before incrementing `outbound_click_count` + enforce `Referrer-Policy: strict-origin`; (c) scan domains via `scam_risk_service.ts` (`DOMAIN`) & require manual Admin `PENDING_REVIEW` on `OTHER_EXTERNAL` and `TRIAL` shops; (d) enforce `is_paused = 0 AND deleted_at IS NULL` everywhere.

---

## 2. Round 2 Audit (`v1.1 Final`): 4 Precision Micro-Fixes
1. **`lookupIdentifierRisk` Signature & `PEPPER_SALT` Guard (`scam_risk_service.ts#L1963-1982`):** Takes a single params object `{ db, env, idType: 'DOMAIN', rawValue }` and throws `ScamRiskConfigError` if `PEPPER_SALT` is unset -> wrap in `if (isPepperSaltConfigured(env))`.
2. **Real Cart Add/Update Filenames:** `POST` add-to-cart is `functions/api/cart/items/index.ts` and `PUT` is `functions/api/cart/items/[id].ts` (while `cart/index.ts` handles `GET`/`DELETE` and `loadLiveProductsMap` `L50`).
3. **`snake_case` Preservation in `dataService.ts#L3150-3166` & Edit Form Restore:** Check `a.fulfillment_mode || a.fulfillmentMode` in `.sort()`; restore `'EXTERNAL_LINK'` + `external_url` on edit in `SellerProductEditorModal.tsx#L137-L140`.
4. **Secondary SQL Query & `approve.ts` Epoch:** Update both primary (`L7955-8029`) and fallback (`L8147-8158`) queries in `loadAllStoreProductsD1`, plus add `bumpCatalogEpoch(env.DB)` to `admin/seller-products/[id]/approve.ts`.

---

## 3. Final Sign-Off (`v1.2 Final` -- 100% Gold Master)
`v1.2 Final` resolved all 4 Round-2 micro-fixes plus clearing `external_* = NULL` when reverting to on-platform modes (inspecting `risk.reports.some(r => r.status === 'ACTIVE' && Number(r.report_count || 0) > 0)` at `L2022-2031`). Approved for canonical storage at `docs/PLAN_CH6_EXTERNAL_LINKS.md`.
