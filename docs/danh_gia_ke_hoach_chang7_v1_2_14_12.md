# REVIEW OF STAGE 7 PATCH (`v1.2 Final`): 2 CRITICAL CHECKOUT & SPONSORED FINDINGS (`313312db`)

> *Historical review translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** `14/12/2026` (`HEAD 313312db`) | **Score:** `96%` (all 5 `v1.1` items resolved; deep audit of Checkout & Sponsored Slots surfaced 2 critical bugs + 2 routing refinements for `v1.3 Final`).

## 4 Fixes for `v1.2 -> v1.3 Final`

| # | Batch | Verified Codebase Bug (`313312db`) | Required Fix |
| :---: | :--- | :--- | :--- |
| **1** | **Batch 7.3** (`Template 10B`) | **CRITICAL -- Wrong checkout file for `Platform Wallet OFF`:** `functions/api/seller-orders/index.ts#L61-62` calls `assertPlatformWalletEnabled` (Core Wallet only); live Non-Custodial direct orders run on **`POST /api/seller-orders/multi`** (`functions/api/seller-orders/multi.ts`), and `pay-core` lives at `functions/api/seller-orders/multi/[id]/pay-core.ts`. | Wire `bounty_quote_token` directly into **`functions/api/seller-orders/multi.ts`** (`items.length === 1 && quantity === 1`, else `409 BOUNTY_SINGLE_ITEM_ONLY`), and fix path `seller-orders/multi/[id]/pay-core.ts`. |
| **2** | **Batch 7.5** (`Template 10E`) | **Wrong helper name & Core Wallet trap in `sponsored_slots_service.ts`:** Real function is **`previewAdVoucher`** (`L1710`, called `L1910`, CAS `L1988-1997`), not `validateSponsoredVoucher`; `prepareAtomicDebitParts` (`L909`) skips Core debit only when `finalCore === 0`. | Enforce `target_seller_id` inside **`previewAdVoucher` (`L1710`)** + CAS `L1988-1997`; set `PRO` voucher **`discount_pct = 100`** (capped by `max_discount_core`) so `finalCore === 0` works under `Platform Wallet OFF`. |
| **3** | **Batch 7.2** (`Template 10A`) | `HEAD 313312db` precedes Stage 1.3, so `wcg_sk_*` (`FULL`) could still hit `PUT /api/seller/(momo\|crypto\|alipay)`. | Add direct `if (storeAuth.authType === 'STORE_API_KEY')` -> `403 INTERACTIVE_SESSION_REQUIRED` inside `momo/crypto/alipay` and `store_api_service.ts`. |
| **4** | **Batch 7.1 & 7.5** | Sub-routers `seller_portal_routes.ts` & `seller_gateways_routes.ts` handle `/api/seller/products/*` and webhooks. | Register `PUT /api/seller/products/:id/trial-preview` **before** `:id` in `seller_portal_routes.ts`, and register `POST /api/webhooks/sepay/platform-saas` before `:sellerId`. |
