# TECHNICAL REVIEW: 3 PAYMENT SECURITY FIXES & UNIVERSAL QR WEBHOOK HYGIENE (STAGE 8)

> *Historical technical review translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** `16/12/2026` | **Baseline:** `HEAD e755c972` (`X-Build-Id: 26c2faa4`, `110/110` suites PASS)
- **Verdict:** **All 3/3 audit findings confirmed 100%** against live source, plus **4 implementation traps** identified below.

---

## 1. Source Verification of All 3 Findings

1. **`[P1 HIGH]` Universal QR Webhook Currency Lock (CONFIRMED 100% -- Critical):**
   - `functions/services/seller_universal_qr_service.ts#L1538-L1585`: `findMatchingUniversalQrIntent` branches 1 (`external_intent_id`) and 2 (`payment_memo_code` `P47[A-Z0-9]{8}`) did not filter `settlement_currency` (only branch 3 `EXACT_AMOUNT_ONLY` at `L1574` did).
   - `functions/api/webhooks/qr/[slug]/seller/[sellerId].ts#L145-L205`: compared `ev.receivedMinorAmount < intent.payable_minor_amount` and invoked `settleUniversalQrIntentAtomic` without asserting `ev.currency === intent.settlement_currency.toUpperCase()`.
   - **Exploit vectors:** (a) On multi-currency gateways (`HITPAY`, `CUSTOM_WEBHOOK:CUSTOM`), paying `100.00 THB` (`10000` satang) settled a `$100.00 USD` (`10000` cents) intent; (b) cross-gateway replay between `HITPAY` (`USD`) and `CASSO` (`VND`) let a `10,000 VND` transfer settle a `$100 USD` order using the same `P47...` memo.
2. **`[P1 HIGH]` Block Pre-Order Legacy Slips in Thai Slip OCR (CONFIRMED 100%):**
   - `seller_universal_qr_service.ts#L1395-L1482` (`verifyThaiSlipViaOcrProvider`) only extracted `{ transRef, amountMinorThb, rawData }` without checking slip timestamp or slip currency (`THB` / `764`); `verify-qr-slip.ts#L173-L269` did not compare slip time against `intent.created_at` or enforce `intent.settlement_currency === 'THB'`.
3. **`[P2 LOW]` QR Webhook Hygiene (CONFIRMED 100%):**
   - `functions/api/webhooks/qr/[slug]/seller/[sellerId].ts#L76-L80` measured `rawBody.length` (UTF-16 code units) instead of real UTF-8 bytes (`new TextEncoder().encode(rawBody).byteLength > MAX_WEBHOOK_BYTES`).
   - `L214-L219` leaked raw `err?.message` in HTTP `500` catch responses.

---

## 2. 4 Additional Traps Guarded During Patching

1. **D1 `CHECK` Constraint on `seller_qr_payment_intents.status` (`0108_universal_qr_payment_core_v1.sql#L56`):** Record `'CURRENCY_MISMATCH'` in `seller_qr_webhook_events.process_result`, but transition `seller_qr_payment_intents.status` strictly to `'MANUAL_REVIEW'` (never `'CURRENCY_MISMATCH'`, which violates the `CHECK` constraint).
2. **`CUSTOM_WEBHOOK` `currency_path`, `HITPAY` Exponent & Early `normalizeFxCurrency` Throw:** Read `pubAcc.currency_path || preset.currency_path`; require payload `currency` on multi-currency gateways (`HITPAY`, `CUSTOM`), fallback to fixed native currency on single-currency presets (`MOOTA`/`CEKMUTASI`=`IDR`, `PAYACTION`/`POPBILL`=`KRW`, `VOMSIS`=`TRY`, `VMQ`=`CNY`, `ECPAY_VA`=`TWD`, `TPAY`=`PLN`, `SBP_TOCHKA`=`RUB`, `PAYOS`/`CASSO`=`VND`, `OPENPIX`=`BRL`), and compute `evExponent` from `evCurrency` without throwing `400` via `normalizeFxCurrency` before logging `CURRENCY_MISMATCH`.
3. **Timestamp Field Formats:** EasySlip v1 uses `data.date` (ISO-8601 with offset, e.g. `+07:00`); SlipOK uses `data.transTimestamp` or `data.transDate` (`YYYYMMDD`) + `data.transTime` (`HH:mm:ss` at `+07:00`). Reject `slipTimestampMs < Date.parse(intent.created_at) - 120_000` with `400 SLIP_TIMESTAMP_BEFORE_ORDER`, and route unparseable timestamps to `MANUAL_REVIEW`.
4. **Sanitize `500` Errors in Both Routes:** Mask unexpected `err?.message` in both `[sellerId].ts#L216` and `verify-qr-slip.ts#L289` (excluding typed `SellerGatewayConfigError`).

---

## 3. Execution Summary
- Apply all 3 fixes plus 3 regression test cases in `Suite #108` (`scripts/tests/test_universal_qr_payment_core_v1.ts`: HitPay/Custom THB-vs-USD mismatch, cross-gateway Casso VND-vs-USD mismatch, and 10-minute pre-order Thai slip rejection), verify `run-release-verification.mjs --clean-worktree` (`110/110`), deploy via `scripts/deploy-all.mjs`, and push to `main`.
