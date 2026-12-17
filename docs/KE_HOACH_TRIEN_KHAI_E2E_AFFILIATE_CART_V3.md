# NEXT-PHASE IMPLEMENTATION PLAN (v3.0)
## Incorporating 2 Critical Fixes + 4 Minor Adjustments

> *Historical plan translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*
>
> **Project:** Universal Mall Platform (`universal-mall-shop.pages.dev`)  
> **Version:** 3.0 (21:00, 24/11/2026, grounded at commit `039640e`)

---

## 0. DEFERRED MINOR BACKLOG
- `src/components/AuthModal.tsx:548, 718`: hardcoded VI/EN ternary for missing Turnstile sitekey; deferred for later migration into `t()` + `IN_SCOPE_UI_FILES`.

---

## STEP 0 -- FIX 2 CRITICAL BUGS & DEPLOY BEFORE PACKAGE A (MANDATORY)

1. **Bug 1 -- Missing Supplier Dispute Row in `db.batch` (`functions/api/seller-orders/[id]/dispute.ts:152-177`):**
   - Check `order.is_affiliate_order === 1 && order.supplier_seller_id`.
   - Append a second `INSERT INTO seller_disputes` for `order.supplier_seller_id` inside the same `env.DB.batch(batchStatements)` alongside the reseller dispute and `UPDATE seller_orders SET status = 'DISPUTED'`.
2. **Bug 2 -- Wrong Column Name in Affiliate Rate Limit Query (`functions/services/seller_affiliate_service.ts:143`):**
   - Change `WHERE api_key_prefix = ?` to `WHERE key_prefix = ?` on `seller_affiliate_call_logs` (fixing deterministic HTTP 500 crashes on catalog requests).
3. **Build & Deploy Step 0:** Run `npm run build`, deploy `dist` to both `universal-mall-shop` and `admin-universal-mall`, and confirm new `X-Build-Id` before executing Package A.

---

## PACKAGE A -- LIVE E2E ACCEPTANCE TESTING

```mermaid
flowchart TD
    A1["A1. Re-approve sap_mwug5g1i_7cixz<br/>Claim One-Time Raw Key"] --> A2["A2. Send ~620 catalog reqs<br/>Measure 429 around req ~601"]
    A2 --> A3["A3. Place Order #2 (110 Core)<br/>Open dispute -> DISPUTED<br/>Verify 2 seller_disputes rows"]
    A3 --> A4["A4. Top up +100 Core for A<br/>Test REFUND & RELEASE branches<br/>Verify AI log response_time_ms > 0"]
```

- **A1 (One-Time Raw Key):** Supplier B (`sel_1795509244037_dtr8h`) re-approves `sap_mwug5g1i_7cixz` via `POST /api/seller/affiliate/requests/sap_mwug5g1i_7cixz/approve` -> HTTP 200 returning masked `key_prefix` only; Shop C reads `GET /api/seller/affiliate/requests` -> call 1 returns full `one_time_raw_key`, call 2 returns `null`.
- **A2 (Rate Limit 600 req/min):** Send ~620 burst requests to `GET /api/seller/affiliate/catalog` using A1 `raw_key`; verify HTTP `429 Too Many Requests` around request 601 and `status_code = 429` rows in `seller_affiliate_call_logs`.
- **A3 (3-Party Dispute):** Buyer A (`muse-e2e-a-f9ok1r`, 140 Core) buys 110 Core affiliate listing (`PAID`) and opens dispute via `POST /api/seller-orders/:id/dispute`; verify order status = `DISPUTED` and exactly 2 rows in `seller_disputes` (Shop C `sel_1795509245919_q4daj` + Supplier B `sel_1795509244037_dtr8h`).
- **A4 (Admin Dispute Resolution & AI Key Logs):** Top up `+100 Core` to Buyer A (`usr_1795509089494_4024`) via `POST /api/admin/members/adjust-balance`; resolve Order A3 with `REFUND` (+110 Core to A) and Order A4 with `RELEASE` (3-way split: Supplier 80 / Reseller 25 / Platform 5 Core); call Personal AI API (`profile` scope) 3 times and verify `user_ai_api_call_logs.response_time_ms > 0` + `user_ai_api_devices`.

---

## PACKAGE B -- MULTI-CART AFFILIATE SUPPORT
- **Files:** `functions/api/seller-orders/multi.ts` (L300 `INSERT INTO seller_orders`), `functions/services/orderService.ts` (L41), `functions/_worker.ts:395-396`.
- **D1 State:** `seller_orders` already has `is_affiliate_order`, `affiliate_breakdown`, and `supplier_seller_id` (0 new migrations needed).
- **Plan:** Persist `affiliate_listing_id` on cart items; invoke `calculate3WaySplit` in `multi.ts` for affiliate sub-orders, populate all 3 columns, and regression-test mixed carts.

---

## PACKAGE C -- LEDGER RECONCILIATION FOR TEST ORDER 1
- Test Order 1 (`sord_1795509779120_fg0d4`) settled early on 24/11 (`released_at = 2026-11-24T12:15:57.920Z`) via `confirm-received`.
- Verify on live D1: `seller_orders.status = 'COMPLETED'` and exactly 4 `seller_ledger` entries matching `110/80/25/5` (`HOLD` 110 Core Reseller C, `RELEASE` 25 Core Reseller C, `RELEASE` 80 Core Supplier B, `FEE` 5 Core Platform).

---

## 6-STEP EXECUTION SEQUENCE
1. **Step 0 (15-20m):** Fix `dispute.ts` + `seller_affiliate_service.ts:143` -> build & deploy Pages.
2. **Step 1 (15-20m):** Execute Package A1 + A2 (200 approve, one-time key null on 2nd read, 429 around req 601).
3. **Step 2 (20-25m):** Top up +100 Core -> Execute A3 + A4 (2 dispute rows, `REFUND`/`RELEASE`, AI log `response_time_ms > 0`).
4. **Step 3 (25-30m):** Implement Package B (Multi-Cart Affiliate in `multi.ts` & `orderService.ts`).
5. **Step 4 (5m):** Reconcile Package C ledger rows (`110/80/25/5`).
6. **Step 5 (10m):** Run fresh `tsc`, `check:i18n`, `check:lean` (9/9 PASS), deploy & publish live acceptance report.
