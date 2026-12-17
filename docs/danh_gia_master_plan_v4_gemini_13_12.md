# REVIEW OF GEMINI `MASTER PLAN v4` (ADDING STAGE 4 LEAPFROG PILLARS)

> *Historical review translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** `13/12/2026` | **Scope:** Audit of Stage 4 additions (`4.1 -> 4.4`) atop verified Stages `0 -> 3`.
- **Strategic Assessment:** Strong product & `$0` cost architecture -- `Standing Sealed-Floor Auto-RFQ < 50ms` reuses `digital_offer_service.ts` (`digital_catalog_items`, `digital_offer_links`, `source_inventory_key`, `is_reseller_mirror`) avoiding Durable Objects and D1 polling (`realtime-events.ts#L32` `s-maxage=10`); `Per-Shop MCP` matches `stores/[slug]/index.ts#L58-71`; `Liveness Hook` `'RECALLED'` matches `seller_codes` (`d1_prod_schema.sql#L1348-1363`, already has `recalled_at` and no `CHECK` lock on `status`).

## 4 Stage-4 Codebase Corrections Required Before Locking `v4.1`

| # | Batch | Real Codebase Finding | Required Correction |
| :--- | :--- | :--- | :--- |
| **1** | **Batch 4.4 (`delivery_mode`)** | `0` occurrences of `'WEBHOOK_PROVISION'` in `functions/`; real value is **`'WEBHOOK'`** (`seller/products/index.ts#L238`, `[id].ts#L478`). | Use `delivery_mode = 'WEBHOOK'` and define new HMAC events `agent.provision` & `agent.revoke` in `supplier_connector_service.ts`. |
| **2** | **Batch 4.4 (`grace_minutes = 0` & SePay Lock)** | `billing_service.ts` lines `L1346`, `L2123`, `L2184` use `|| 60` + `Math.max(5, ...)`, coercing `0` to `60`/`5`; `L2125-2129` hard-requires Direct SePay. | Switch to `?? 60`, permit `graceMinutes = 0` for `< 24h` `PREPAID_CYCLE`, and relax `L2126` for active `X402_DIRECT` shops. |
| **3** | **Batch 4.1 (`sellers.status` & Geo-IP)** | `stores/[slug]/index.ts#L82` & `products/index.ts#L153` use `sellers.status = 'ACTIVE'` / `'TRIAL'` (`'APPROVED'` is for `seller_products`). | Require `sellers.status = 'ACTIVE'` and exempt all `*/llms.txt` paths from `resolveEdgeGeoLanguageRedirect` (`_worker.ts#L2716`). |
| **4** | **Batch 4.2 (Liveness Race & ECDSA)** | `settleDirectGatewayOrders` (`seller_gateway_shared.ts#L508, L659`) queried `IN_STOCK` before `runOrderBatch()`. | Atomically CAS-reserve codes (`RESERVED`/`CHECKING` with `order_id`) BEFORE probing Liveness Hook, and standardize exclusively on **ECDSA P-256 (SHA-256)**. |
