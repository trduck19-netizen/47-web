# REVIEW OF GEMINI `MASTER PLAN v4.1` FOR `47-web`

> *Historical review translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** `13/12/2026` | **Scope:** Stages `0 -> 4` | **Score:** `~99%` -- Ready to save as `docs/MASTER_PLAN_47WEB.md`.

## 1. Confirmed v4.1 Fixes
- **Stages 0 -> 3:** Preserved `IN_SCOPE_UI_FILES` for 4 legacy i18n tests, retained `AGENTS.md §14.3`, aligned `dist/_worker.js` budgets (`7.97 / 8.20 / 10.00 MB`), and enforced `Template 0`.
- **Stage 4 (Batches 4.1 -> 4.4):** Matched `sellers.status = 'ACTIVE'` (`stores/[slug]/index.ts#L82`), atomic CAS reservation prior to Liveness Hook (`settleDirectGatewayOrders` `L480-670`) + single standard `ECDSA P-256`, corrected `delivery_mode = 'WEBHOOK'` (`seller/products/index.ts#L238`) + `agent.provision` / `agent.revoke`, and targeted `billing_service.ts` lines `L1346, L2123, L2126, L2184`.

## 2. 2 Additional Lines to Touch in `billing_service.ts` During Batch 4.4 (`Template 6D`)
1. **`billing_service.ts#L703` (`createOrActivateBillingSubscriptionFromOrder`):** Also update `Math.max(5, Math.round(Number(params.graceMinutes || 60)))` so `grace_minutes = 0` is not coerced back to `5`/`60`.
2. **`billing_service.ts#L1325` (`runBillingSweep`) & `#L785` (Cycle `#2+` Renewal):** Relax `requireSellerDirectSepayActive` at `L1325` alongside `L2126` for `X402_DIRECT`-only shops, and add an `X402_DIRECT` renewal settlement bridge alongside `settleSubscriptionCycleFromSepay` (`L785`).
