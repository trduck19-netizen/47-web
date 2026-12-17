# Bao Cao Cung Hoa Bao Mat Universal QR (`v1.2 Gold Master`) & 3 Tinh Chinh Giao Dien (`16/12/2026`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Pham vi thuc hien:** Lua chon 1 (khoa bao mat Universal QR + chot bien `B1–B3` + `Q1–Q5`) gop Lua chon 2 (`3` tinh chinh UI `ProductDetailModal` & `MultiLineAnalyticsChart`).
- **Commit phat hanh:** `bde8fb96` → **`6428232d`** (`0` migration D1 moi — giu `109/109`, `0` thu vien `npm` moi, `0` binding Cloudflare tra phi theo Rule 15 [`$0`], giu nguyen `ALL_SELLER_TABS.length === 17`, `src/App.tsx = 1,497 <= 1,500` dong, `functions/_worker.ts <= 3,600` dong, `+0 B` tren `src/locales/*.json`, va `Pine Game Store` nguyen ven `ACTIVE`).
- **So lieu chuan hoa:** [`docs/release_metrics_6428232d.json`](release_metrics_6428232d.json) · [`docs/release_verification_summary.json`](release_verification_summary.json).

---

## 1. Nguyen Nhan Goc Re (Root Cause)

1. **Chua khoa cung tien te & cong nguon tren Webhook Universal QR (`seller_universal_qr_service.ts`, `[sellerId].ts`)**:
   - Webhook chua doi chieu `event.currency === intent.settlement_currency` va `gateway.id === intent.gateway_id` truoc nhanh `isLate` / `UNDERPAID`, chua khoa tien te ban dia co dinh cho cac cong single-currency khi luu cau hinh, va chua tach `evExponent` tu tien te thuc nhan truoc `parseAmountToMinor`.
2. **Thieu khoa tien te & cua so thoi gian bien lai Thai truoc khi tieu thu `transRef` (`verify-qr-slip.ts`, `seller_universal_qr_service.ts`)**:
   - EasySlip/SlipOK chua xac thuc tien te `THB`/`764` va thoi gian chuyen khoan nam trong khung hop le cua don truoc `recordUniversalQrEventAtomic`, khien bien lai qua cu hoac sai tien te co the vua bi loi vua dot vinh vien `transRef` trong namespace `THAI_SLIP_OCR`.
3. **Do gioi han payload theo do dai UTF-16 & tra `err?.message` o loi `500` (`[sellerId].ts`, `verify-qr-slip.ts`)**:
   - Chuoi da byte UTF-8 (vi du 30.000 ky tu Nhat = `90.000` byte UTF-8) vuot `64 KiB` nhung co `.length < 65.536`, dong thoi nhanh `catch` tren ca 2 route con dua truc tiep `err?.message` vao phan hoi `500`.
4. **3 tinh chinh UI (`ProductDetailModal.tsx`, `MultiLineAnalyticsChart.tsx`, `src/locales/packs/storefront-*.json`)**:
   - Nut mua chinh tren `ProductDetailModal` chua vo hieu hoa khi san pham het hang (`isOutOfStock`) doi voi khach chua dang nhap (`!currentUser`).
   - 9 nhan thong so mac dinh tieng Viet chua anh xa i18n 6 ngon ngu (va kiem chung live tren `bde8fb96` phat hien `normalizeVietnamese()` doi `/` thanh khoang trang, khien 4 khoa co `/` can chuan hoa bo `/` de khop chinh xac nhu `'Ket noi / Chuan cam'` → `'ket noi chuan cam'`).
   - Diem dieu khien Bezier `cp1y`/`cp2y` trong `MultiLineAnalyticsChart.tsx` chua kep trong `[paddingTop, paddingTop + chartHeight]`.

---

## 2. Danh Sach Tep Da Sua

- **Backend Universal QR (`3` tep):**
  - `functions/services/seller_universal_qr_service.ts` — khoa tien te ban dia co dinh o `prepareSellerQrGatewayWrite` (`400 GATEWAY_CURRENCY_MISMATCH`), them `resolveWebhookEventCurrencyAndExponent` (`evExponent` tu `evCurrency`, ho tro `CUSTOM_WEBHOOK` doc `pubAcc.currency_path || preset.currency_path`, gan `missingCurrency: true` kem `verified: true` khong lam no nham `429` bad-sig shield), them `parseThaiSlipTimestampMs` (EasySlip ISO-8601 + SlipOK `transTimestamp` / `transDate` + `transTime` `+07:00`).
  - `functions/api/webhooks/qr/[slug]/seller/[sellerId].ts` — kiem UTF-8 byte that bang `new Uint8Array(await request.arrayBuffer()).byteLength > 65_536` (`413`), khoa thu tu uu tien chat `ALREADY_PAID`/`CANCELLED` → `MISSING_WEBHOOK_CURRENCY` → `CURRENCY_MISMATCH` (`intent → MANUAL_REVIEW`, bao toan `CHECK` `0108`, khong ghi de `paid_minor_amount`) → `GATEWAY_MISMATCH` (`intent → MANUAL_REVIEW`) → `isLate` → `UNDERPAID` → `SETTLED`, lam sach phan hoi `500`.
  - `functions/api/seller-orders/multi/[id]/verify-qr-slip.ts` — kiem `SLIP_CURRENCY_MISMATCH`, `SLIP_TIMESTAMP_MISSING`, `SLIP_TIMESTAMP_BEFORE_ORDER` (`< createdMs - 120s`), `SLIP_TIMESTAMP_INVALID` (`> now + 300s`) truoc `recordUniversalQrEventAtomic`, lam sach phan hoi `500`.
- **Giao dien & 6 goi Locale (`8` tep):**
  - `src/components/ProductDetailModal.tsx` — vo hieu hoa nut mua chinh khi `isOutOfStock` ke ca khi `!currentUser` (Desktop & Mobile, bao toan `flex-1 sm:flex-[1.55]` & `t('publicStore.loginToBuyBtn')`), them `SPEC_LABEL_I18N_MAP` thuan ASCII khop dau ra `normalizeVietnamese()` (khong dau `/`).
  - `src/admin/components/MultiLineAnalyticsChart.tsx` — kep `cp1y`/`cp2y` trong `[paddingTop, paddingTop + chartHeight]` o `buildSvgPath` cho ca duong ve lan vung to.
  - `src/locales/packs/storefront-{vi,en,zh,th,lo,ru}.json` — them doi xung `9` khoa `sfModulesExt.spec*` (`+0 B` trong `src/locales/*.json`).
- **Kiem thu & Tai lieu (`3` tep moi/cap nhat):**
  - `scripts/tests/test_universal_qr_payment_core_v1.ts` — mo rong **Suite `#108`** them Buoc 8 (`a..h`, tong `8/8` buoc) bao phu toan bo khoa bao mat + `normalizeVietnamese()` + 3 diem UI.
  - `docs/danh_gia_3_diem_va_universal_qr_16_12.md`, `docs/danh_gia_ke_hoach_universal_qr_v1_1_16_12.md`, `docs/danh_gia_bao_mat_f12_devtools_16_12.md`.

---

## 3. Kiem Thu Da Chay & Bang Chung Trong Repo (UTF-8)

| Cong kiem chung | Ket qua thuc te (`6428232d`) | Tep bang chung trong repo |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** (`DIRTY_FILES=0`) | **`10/10 PASS`**, `0` skipped | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 & Pass 2 Ratchet** | Pass 1: `0`; Pass 2: **`1,222 <= 1,224`** (`perFileDiffZeroPassed=true`, `204` files) | [`docs/tsc_ratchet_6428232d.log`](tsc_ratchet_6428232d.log) |
| **Toan bo bo kiem thu tu dong** | **`110/110` suites PASS** (`561 ✅ + 22 ✓ = 583` markers, `0` fail; Suite `#108` `8/8`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **Rule 10 Secrets / i18n / Parity / Hooks** | `rule10=0`, `i18n=0/0` (`187/187`, `209/209`), `parity=0` (`6,729 × 6` + `6 × 6` packs), `hooks=0` | [`docs/i18n_check.log`](i18n_check.log) · [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| **Lean Budget & Exact Artifact Match** | `th-CaTs5ft3.js = 648.49 KiB (< 650)`, `AdminApp = 237.05 KiB`, `_worker.js = 7.19 MiB (<= 8.20)`, **`leanMatchesDeployExact=true`** | [`docs/release_metrics_6428232d.json`](release_metrics_6428232d.json) |
| **Dual Cloudflare Pages Deploy (`dist` xac minh)** | `DEPLOY_ALL_EXIT=0`, `DIRTY_PRE/POST=0`, `D1 109/109`, Shop `b4a2f042` (`120`), Admin `e42ad192` (`120`) | [`docs/deploy_all_6428232d.log`](deploy_all_6428232d.log) |
| **Live Security & Policy Probes (`X-Build-Id=6428232d`)** | Security **`8/8 PASS`**, Policy **`36/36 HTTP 200`**, `/api/health` `200`, Edge UTF-8 **`413`**, `Pine Game Store` **`ACTIVE`** | [`docs/live_security_probes_6428232d.log`](live_security_probes_6428232d.log) · [`docs/live_policy_links_6428232d.log`](live_policy_links_6428232d.log) |
| **Live Visual QA (Headless Chrome CDP fallback `GEMINI.md §1`)** | **`7/7 PASS`** (`en_desktop_product_modal`: `untranslatedViSpecs=false`, `hasEnSpecLabels=true`, `outOfStockDisabled=true`; `0` console/net/overflow/brokenImg/glyph) + **`VISUAL_INSPECTION: PASS`** (`8/8` WebP `19.2–89.2 KiB <= 350 KB`) | [`docs/visual_qa_6428232d.log`](visual_qa_6428232d.log) · [`docs/visual_evidence/universal_qr_v1_2_16_12/`](visual_evidence/universal_qr_v1_2_16_12/) |

> **Ghi chu minh bach (`GEMINI.md §1`):** Phien hien tai chua ket noi truc tiep MCP `chrome-devtools`, nen kiem thu truc quan trinh duyet da su dung **Headless Chrome CDP** truc tiep tren ban live `6428232d` (ca Desktop `1366×768` & Mobile `390×844`, `/` VI & `/en/` EN, thao tac mo `ProductDetailModal` + tai lai `F5` giu ngon ngu) ket hop tham dinh pixel doc lap boi subagent `research` tren toan bo `8/8` anh WebP (`VISUAL_INSPECTION: PASS`).

---

## 4. Ket Qua Thuc Te Tren Production

- **Client Storefront:** `https://universal-mall-shop.pages.dev` (deployment `https://b4a2f042.universal-mall-shop.pages.dev`, `X-Build-Id: 6428232d`, `/api/health` `200 OK`, `d1_ms: 27ms`).
- **Admin Console:** `https://admin-universal-mall.pages.dev` (deployment `https://e42ad192.admin-universal-mall.pages.dev`, `X-Build-Id: 6428232d`, `/api/health` `200 OK`, `d1_ms: 15ms`).
- **Kiem chung thuc te khoa bao mat & UI tren live:**
  - `GET /api/webhooks/qr/casso/seller/probe_nonexistent` → `200 {"ok":true,"status":"ready"}`.
  - `POST /api/webhooks/qr/casso/seller/probe_nonexistent` voi `90.000` byte UTF-8 (`'あ'.repeat(30000)`) → **`413 {"ok":false,"error":"Payload too large (max 64 KB)"}`**.
  - `POST /api/seller-orders/multi/probe_none/verify-qr-slip` an danh → `401` sach khong lo loi noi bo.
  - `GET /api/stores/pine-game-store` → `200`, `status: "ACTIVE"` nguyen ven.
  - Mo `ProductDetailModal` cua san pham `"Test"` tren `/en/` (`1366×768`): hien thi du nhan thong so tieng Anh (`Brand:`, `Connectivity / Interface:`, `Warranty:`, `untranslatedViSpecs=false`), nut `Out of stock` & `Add to Cart` o trang thai vo hieu hoa (`disabled: true`) va khong bi cat chu (`truncated: false`).

---

## 5. Commit ID & Khoi Phuc (`Rollback`)

- **Code commits:** `bde8fb96` (Universal QR `v1.2` security + 3 UI fixes + Suite `#108`), `6428232d` (khop khoa `SPEC_LABEL_I18N_MAP` theo dau ra khong dau `/` cua `normalizeVietnamese()`).
- **Lenh khoi phuc an toan (`Zero Destructive Git`):**
  ```bash
  git revert --no-commit 6428232d bde8fb96
  git commit -m "revert: rollback Universal QR v1.2 security & 3 UI fixes"
  # Sau do deploy lai bang goi sach da kiem chung hoac Rollback deployment tren Cloudflare Pages ve ban 26c2faa4
  ```
