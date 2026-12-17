# REVIEW OF UNIVERSAL QR SECURITY PATCH PLAN (`v1.1 Final` + 3 UI Polish Items)

> *Historical review translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** `16/12/2026` | **Baseline:** `HEAD e755c972` (`X-Build-Id: 26c2faa4`, `110/110` suites PASS) | **Score:** **`95/100`** (all 3 edge locks **B1-B3** + 3 Option-2 UI bugs verified 100%, plus 5 micro-guards to lock `100/100`).

## 1. Verified B1-B3 & Option-2 UI Bugs
- **B1 (`verify-qr-slip.ts#L201`):** Checking `THB` currency + `-120s..+300s` timestamp window **before** `recordUniversalQrEventAtomic` prevents burning a genuine `transRef` when submitted on the wrong order tab.
- **B2 (`parseThaiSlipTimestampMs`):** Accepting `YYYYMMDD`/`YYYY-MM-DD` and `HH:mm:ss`/`HH:mm`/`HHmmss` `+07:00` covers SCB/KPlus EasySlip/SlipOK formats.
- **B3 (`[sellerId].ts#L76-79`):** Measuring `new Uint8Array(await request.arrayBuffer()).byteLength` + `TextDecoder` enforces real UTF-8 byte limits with half the RAM.
- **Option-2 UI Bugs Confirmed:** (1) `ProductDetailModal.tsx#L2109` (Desktop) & `L2720` (Mobile) omitted `isOutOfStock` on `!currentUser` CTA `disabled`; (2) Vietnamese spec labels in `sellerIndustries.ts#L202-299` & `universalProducts.ts`; (3) `MultiLineAnalyticsChart.tsx#L118-124` Bezier control points `cp1y`/`cp2y` dipped below `0%` axis.

## 2. 5 Additional Micro-Guards for `100/100`
1. **Strict Priority & Never Write Foreign `paid_minor_amount` (`[sellerId].ts#L145-194`):** Check `ALREADY_PAID/CANCELLED` -> **`CURRENCY_MISMATCH`** -> `isLate` -> `UNDERPAID` -> `SETTLED`; on `CURRENCY_MISMATCH`, never update `paid_minor_amount` (only transition `PENDING|EXPIRED` -> `MANUAL_REVIEW`); flag same-currency cross-gateway hits as `GATEWAY_MISMATCH` (`MANUAL_REVIEW`).
2. **Avoid False `429` Bad-Sig Penalty on Missing Currency (`[sellerId].ts#L110-118`):** When HMAC is valid but a non-ping multi-currency event lacks `currency`, keep `verified: true` + `missingCurrency: true` so valid test pings and missing-currency events don't trip the 5-min `429` ban.
3. **Single Behavior for Missing OCR Timestamp:** Return **`400 SLIP_TIMESTAMP_MISSING`** prior to `recordUniversalQrEventAtomic`.
4. **Update 2 Happy-Path Mocks in `Suite #108` (`test_universal_qr_payment_core_v1.ts#L646-680`):** Add current `date`/`transTimestamp` to `mockEasySlipFetch` (`L646`) & `mockSlipOkFetch` (`L673`) so `THSLIP_CROSS_SHOP_0001` stays green.
5. **Option-2 Guardrails:** Keep `publicStore.loginToBuyBtn` & `flex-1 sm:flex-[1.55]` (`Suite #70/#105`); store all spec label keys strictly in `src/locales/packs/storefront-{vi,en,zh,th,lo,ru}.json` (`+0 B` in `src/locales/*.json` keeping `th-*.js = 648.49 KiB < 650 KiB`, `check:i18n = 0/0`); clamp `cp1y`/`cp2y` within `[paddingTop, paddingTop + chartHeight]`.

## 3. Execution Recommendation
- Bundle Option 1 + Option 2 + 5 micro-guards into a single atomic wave (~6-8 files, `0` migrations, ~`12-20 min`).
