# FINAL REVIEW OF STAGE 7 (`v1.3 Final Gold Master`): READY TO SAVE

> *Historical sign-off translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** `14/12/2026` (`HEAD 313312db`) | **Verdict:** **GOLD MASTER (`READY TO SAVE`)** -- zero remaining critical bugs or architectural conflicts across Phase A (`Templates 10A-10B`) and Phase B (`Templates 10C-10E`).

## 1. Confirmed All 4 `v1.2 -> v1.3` Fixes
1. **Batch 7.2 (`Template 10A`):** Direct `storeAuth.authType === 'STORE_API_KEY'` (`403 INTERACTIVE_SESSION_REQUIRED`) on `momo/crypto/alipay` & `store_api_service.ts`, `sellers.name`, `ALLOWED_SCAM_ID_TYPES` (`L17`), and `public/sw.js#L95` `/trust-badge.svg` bypass.
2. **Batch 7.3 (`Template 10B`):** `bounty_quote_token` wired directly to `functions/api/seller-orders/multi.ts` (single-item `quantity === 1`) and `functions/api/seller-orders/multi/[id]/pay-core.ts`.
3. **Batch 7.1 (`Template 10C`):** `PUT /api/seller/products/:id/trial-preview` placed ahead of `:id` in `seller_portal_routes.ts`, decoupled from Batch 7.5 `r2_used_bytes`.
4. **Batch 7.5 (`Template 10E`):** Exact function **`previewAdVoucher`** (`sponsored_slots_service.ts#L1710`, `L1910`, CAS `L1988-1997`) + `discount_pct = 100` (`finalCore === 0` through `prepareAtomicDebitParts` `L909` under `Platform Wallet OFF`).

## 2. 2 Minor Implementation Notes
- **Batch 7.3 (`seller_gateway_shared.ts#L760-764`):** `expireMatchedPendingOrders` delegates to `checkAndExpireSellerOrdersD1` (`d1_service.ts`); place the `MATCHED -> OPEN` revert hook inside `checkAndExpireSellerOrdersD1` to automatically cover SePay/cron expirations.
- **Batch 7.5 (`functions/api/sponsored/_router.ts#L189, L371`):** `previewAdVoucher` is also invoked at `_router.ts#L189, L371`; make `sellerId?: string | null` an optional 5th parameter and pass `sellerId` at both call sites.
