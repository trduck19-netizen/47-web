# REVIEW OF STAGE 7 PATCH (`v1.1 Gold Master`): 5 FINAL FIXES BEFORE LOCK

> *Historical review translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** `14/12/2026` (`HEAD 313312db`) | **Score:** `92%` (resolved Phase A/B split, `functions/migrations/`, `s-maxage=60` SVG badge, `digital_bundle_campaigns` reuse, `sponsored_ad_vouchers`, `billing_service.ts` decoupling, `starter v2.0.2`, `check:locale-parity`).

## 5 Remaining Codebase Fixes to Reach `v1.2 Final`

| # | Batch | Verified Codebase Discrepancy (`313312db`) | Required Fix |
| :---: | :--- | :--- | :--- |
| **1** | **Batch 7.2** (`Template 10A`) | `sellers` uses **`sellers.name`** (`d1_prod_schema.sql#L1941-1945`, no `store_name` column); `scam_risk_service.ts#L613` checks **`ALLOWED_SCAM_ID_TYPES` (`L17`)** in addition to `ScamIdType` (`L14`); `public/sw.js#L95` SWR-caches `.svg`. | Query `sellers.name`, add `'CRYPTO_WALLET'` to both `ScamIdType` (`L14`) & `ALLOWED_SCAM_ID_TYPES` (`L17`), exempt `/trust-badge.svg` in `public/sw.js#L95`. |
| **2** | **Batch 7.1** (`Template 10C`) | Prematurely referenced `sellers.r2_used_bytes` (only added in Batch 7.5) and placed it on Buyer `GET` instead of Seller `PUT` upload. | Drop `r2_used_bytes` from Batch 7.1 (enforce `15 MB` stream cap via `computeStreamSha256Hex` only); wire CAS `r2_used_bytes` across both main & preview uploads in Batch 7.5. |
| **3** | **Batch 7.3** (`Template 10B`) | Missing checkout file target & `seller_orders.bounty_id` column for `settleDirectGatewayOrders`/`expireMatchedPendingOrders`/`pay-core.ts`; `/api/bounties*` undeclared in `resolveUserAiEndpointPolicy` (`user_ai_api_service.ts#L160-254`, falling through to `PUBLIC` `L253`). | Specify checkout endpoint + `ALTER TABLE seller_orders ADD COLUMN bounty_id TEXT` / `bounty_proposal_id TEXT`; declare `/api/bounties*` explicitly in `resolveUserAiEndpointPolicy`. |
| **4** | **Batch 7.4** (`Template 10D`) | `digital_bundle_campaigns` enforces `CHECK (required_pick_count >= 2 AND required_pick_count <= 10)` (`L253`) & `digital_bundle_service.ts#L234-240` blocks `deliveryMode !== 'INVENTORY'`; missing `GET /api/user/push-subscriptions/vapid-public-key` + Push toggle UI. | Keep `FIXED_COMBO` 2-10 items; open `L234-240` for `R2_FILE`/`REMOTE_MCP`; expose `vapid-public-key` endpoint + PWA toggle UI. |
| **5** | **Batch 7.5** (`Template 10E`) + **All** | `sponsored_ad_vouchers` (`L2056-2068`) lacks `target_seller_id`; `_worker.ts` manually dispatches routes before `env.ASSETS.fetch(request)`; align referenced plan filename. | Add `ALTER TABLE sponsored_ad_vouchers ADD COLUMN target_seller_id TEXT DEFAULT NULL`; explicitly register all new routes in `functions/_worker.ts`. |
