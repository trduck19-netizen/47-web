# Báo Cáo Cứng Hóa Bảo Mật Universal QR (`v1.2 Gold Master`) & 3 Tinh Chỉnh Giao Diện (`16/12/2026`)

- **Phạm vi thực hiện:** Lựa chọn 1 (khóa bảo mật Universal QR + chốt biên `B1–B3` + `Q1–Q5`) gộp Lựa chọn 2 (`3` tinh chỉnh UI `ProductDetailModal` & `MultiLineAnalyticsChart`).
- **Commit phát hành:** `bde8fb96` → **`6428232d`** (`0` migration D1 mới — giữ `109/109`, `0` thư viện `npm` mới, `0` binding Cloudflare trả phí theo Rule 15 [`$0`], giữ nguyên `ALL_SELLER_TABS.length === 17`, `src/App.tsx = 1,497 <= 1,500` dòng, `functions/_worker.ts <= 3,600` dòng, `+0 B` trên `src/locales/*.json`, và `Pine Game Store` nguyên vẹn `ACTIVE`).
- **Số liệu chuẩn hóa:** [`docs/release_metrics_6428232d.json`](release_metrics_6428232d.json) · [`docs/release_verification_summary.json`](release_verification_summary.json).

---

## 1. Nguyên Nhân Gốc Rễ (Root Cause)

1. **Chưa khóa cứng tiền tệ & cổng nguồn trên Webhook Universal QR (`seller_universal_qr_service.ts`, `[sellerId].ts`)**:
   - Webhook chưa đối chiếu `event.currency === intent.settlement_currency` và `gateway.id === intent.gateway_id` trước nhánh `isLate` / `UNDERPAID`, chưa khóa tiền tệ bản địa cố định cho các cổng single-currency khi lưu cấu hình, và chưa tách `evExponent` từ tiền tệ thực nhận trước `parseAmountToMinor`.
2. **Thiếu khóa tiền tệ & cửa sổ thời gian biên lai Thái trước khi tiêu thụ `transRef` (`verify-qr-slip.ts`, `seller_universal_qr_service.ts`)**:
   - EasySlip/SlipOK chưa xác thực tiền tệ `THB`/`764` và thời gian chuyển khoản nằm trong khung hợp lệ của đơn trước `recordUniversalQrEventAtomic`, khiến biên lai quá cũ hoặc sai tiền tệ có thể vừa bị lỗi vừa đốt vĩnh viễn `transRef` trong namespace `THAI_SLIP_OCR`.
3. **Đo giới hạn payload theo độ dài UTF-16 & trả `err?.message` ở lỗi `500` (`[sellerId].ts`, `verify-qr-slip.ts`)**:
   - Chuỗi đa byte UTF-8 (ví dụ 30.000 ký tự Nhật = `90.000` byte UTF-8) vượt `64 KiB` nhưng có `.length < 65.536`, đồng thời nhánh `catch` trên cả 2 route còn đưa trực tiếp `err?.message` vào phản hồi `500`.
4. **3 tinh chỉnh UI (`ProductDetailModal.tsx`, `MultiLineAnalyticsChart.tsx`, `src/locales/packs/storefront-*.json`)**:
   - Nút mua chính trên `ProductDetailModal` chưa vô hiệu hóa khi sản phẩm hết hàng (`isOutOfStock`) đối với khách chưa đăng nhập (`!currentUser`).
   - 9 nhãn thông số mặc định tiếng Việt chưa ánh xạ i18n 6 ngôn ngữ (và kiểm chứng live trên `bde8fb96` phát hiện `normalizeVietnamese()` đổi `/` thành khoảng trắng, khiến 4 khóa có `/` cần chuẩn hóa bỏ `/` để khớp chính xác như `'Kết nối / Chuẩn cắm'` → `'ket noi chuan cam'`).
   - Điểm điều khiển Bezier `cp1y`/`cp2y` trong `MultiLineAnalyticsChart.tsx` chưa kẹp trong `[paddingTop, paddingTop + chartHeight]`.

---

## 2. Danh Sách Tệp Đã Sửa

- **Backend Universal QR (`3` tệp):**
  - `functions/services/seller_universal_qr_service.ts` — khóa tiền tệ bản địa cố định ở `prepareSellerQrGatewayWrite` (`400 GATEWAY_CURRENCY_MISMATCH`), thêm `resolveWebhookEventCurrencyAndExponent` (`evExponent` từ `evCurrency`, hỗ trợ `CUSTOM_WEBHOOK` đọc `pubAcc.currency_path || preset.currency_path`, gắn `missingCurrency: true` kèm `verified: true` không làm nổ nhầm `429` bad-sig shield), thêm `parseThaiSlipTimestampMs` (EasySlip ISO-8601 + SlipOK `transTimestamp` / `transDate` + `transTime` `+07:00`).
  - `functions/api/webhooks/qr/[slug]/seller/[sellerId].ts` — kiểm UTF-8 byte thật bằng `new Uint8Array(await request.arrayBuffer()).byteLength > 65_536` (`413`), khóa thứ tự ưu tiên chặt `ALREADY_PAID`/`CANCELLED` → `MISSING_WEBHOOK_CURRENCY` → `CURRENCY_MISMATCH` (`intent → MANUAL_REVIEW`, bảo toàn `CHECK` `0108`, không ghi đè `paid_minor_amount`) → `GATEWAY_MISMATCH` (`intent → MANUAL_REVIEW`) → `isLate` → `UNDERPAID` → `SETTLED`, làm sạch phản hồi `500`.
  - `functions/api/seller-orders/multi/[id]/verify-qr-slip.ts` — kiểm `SLIP_CURRENCY_MISMATCH`, `SLIP_TIMESTAMP_MISSING`, `SLIP_TIMESTAMP_BEFORE_ORDER` (`< createdMs - 120s`), `SLIP_TIMESTAMP_INVALID` (`> now + 300s`) trước `recordUniversalQrEventAtomic`, làm sạch phản hồi `500`.
- **Giao diện & 6 gói Locale (`8` tệp):**
  - `src/components/ProductDetailModal.tsx` — vô hiệu hóa nút mua chính khi `isOutOfStock` kể cả khi `!currentUser` (Desktop & Mobile, bảo toàn `flex-1 sm:flex-[1.55]` & `t('publicStore.loginToBuyBtn')`), thêm `SPEC_LABEL_I18N_MAP` thuần ASCII khớp đầu ra `normalizeVietnamese()` (không dấu `/`).
  - `src/admin/components/MultiLineAnalyticsChart.tsx` — kẹp `cp1y`/`cp2y` trong `[paddingTop, paddingTop + chartHeight]` ở `buildSvgPath` cho cả đường vẽ lẫn vùng tô.
  - `src/locales/packs/storefront-{vi,en,zh,th,lo,ru}.json` — thêm đối xứng `9` khóa `sfModulesExt.spec*` (`+0 B` trong `src/locales/*.json`).
- **Kiểm thử & Tài liệu (`3` tệp mới/cập nhật):**
  - `scripts/tests/test_universal_qr_payment_core_v1.ts` — mở rộng **Suite `#108`** thêm Bước 8 (`a..h`, tổng `8/8` bước) bao phủ toàn bộ khóa bảo mật + `normalizeVietnamese()` + 3 điểm UI.
  - `docs/danh_gia_3_diem_va_universal_qr_16_12.md`, `docs/danh_gia_ke_hoach_universal_qr_v1_1_16_12.md`, `docs/danh_gia_bao_mat_f12_devtools_16_12.md`.

---

## 3. Kiểm Thử Đã Chạy & Bằng Chứng Trong Repo (UTF-8)

| Cổng kiểm chứng | Kết quả thực tế (`6428232d`) | Tệp bằng chứng trong repo |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** (`DIRTY_FILES=0`) | **`10/10 PASS`**, `0` skipped | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 & Pass 2 Ratchet** | Pass 1: `0`; Pass 2: **`1,222 <= 1,224`** (`perFileDiffZeroPassed=true`, `204` files) | [`docs/tsc_ratchet_6428232d.log`](tsc_ratchet_6428232d.log) |
| **Toàn bộ bộ kiểm thử tự động** | **`110/110` suites PASS** (`561 ✅ + 22 ✓ = 583` markers, `0` fail; Suite `#108` `8/8`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **Rule 10 Secrets / i18n / Parity / Hooks** | `rule10=0`, `i18n=0/0` (`187/187`, `209/209`), `parity=0` (`6,729 × 6` + `6 × 6` packs), `hooks=0` | [`docs/i18n_check.log`](i18n_check.log) · [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| **Lean Budget & Exact Artifact Match** | `th-CaTs5ft3.js = 648.49 KiB (< 650)`, `AdminApp = 237.05 KiB`, `_worker.js = 7.19 MiB (<= 8.20)`, **`leanMatchesDeployExact=true`** | [`docs/release_metrics_6428232d.json`](release_metrics_6428232d.json) |
| **Dual Cloudflare Pages Deploy (`dist` xác minh)** | `DEPLOY_ALL_EXIT=0`, `DIRTY_PRE/POST=0`, `D1 109/109`, Shop `b4a2f042` (`120`), Admin `e42ad192` (`120`) | [`docs/deploy_all_6428232d.log`](deploy_all_6428232d.log) |
| **Live Security & Policy Probes (`X-Build-Id=6428232d`)** | Security **`8/8 PASS`**, Policy **`36/36 HTTP 200`**, `/api/health` `200`, Edge UTF-8 **`413`**, `Pine Game Store` **`ACTIVE`** | [`docs/live_security_probes_6428232d.log`](live_security_probes_6428232d.log) · [`docs/live_policy_links_6428232d.log`](live_policy_links_6428232d.log) |
| **Live Visual QA (Headless Chrome CDP fallback `GEMINI.md §1`)** | **`7/7 PASS`** (`en_desktop_product_modal`: `untranslatedViSpecs=false`, `hasEnSpecLabels=true`, `outOfStockDisabled=true`; `0` console/net/overflow/brokenImg/glyph) + **`VISUAL_INSPECTION: PASS`** (`8/8` WebP `19.2–89.2 KiB <= 350 KB`) | [`docs/visual_qa_6428232d.log`](visual_qa_6428232d.log) · [`docs/visual_evidence/universal_qr_v1_2_16_12/`](visual_evidence/universal_qr_v1_2_16_12/) |

> **Ghi chú minh bạch (`GEMINI.md §1`):** Phiên hiện tại chưa kết nối trực tiếp MCP `chrome-devtools`, nên kiểm thử trực quan trình duyệt đã sử dụng **Headless Chrome CDP** trực tiếp trên bản live `6428232d` (cả Desktop `1366×768` & Mobile `390×844`, `/` VI & `/en/` EN, thao tác mở `ProductDetailModal` + tải lại `F5` giữ ngôn ngữ) kết hợp thẩm định pixel độc lập bởi subagent `research` trên toàn bộ `8/8` ảnh WebP (`VISUAL_INSPECTION: PASS`).

---

## 4. Kết Quả Thực Tế Trên Production

- **Client Storefront:** `https://universal-mall-shop.pages.dev` (deployment `https://b4a2f042.universal-mall-shop.pages.dev`, `X-Build-Id: 6428232d`, `/api/health` `200 OK`, `d1_ms: 27ms`).
- **Admin Console:** `https://admin-universal-mall.pages.dev` (deployment `https://e42ad192.admin-universal-mall.pages.dev`, `X-Build-Id: 6428232d`, `/api/health` `200 OK`, `d1_ms: 15ms`).
- **Kiểm chứng thực tế khóa bảo mật & UI trên live:**
  - `GET /api/webhooks/qr/casso/seller/probe_nonexistent` → `200 {"ok":true,"status":"ready"}`.
  - `POST /api/webhooks/qr/casso/seller/probe_nonexistent` với `90.000` byte UTF-8 (`'あ'.repeat(30000)`) → **`413 {"ok":false,"error":"Payload too large (max 64 KB)"}`**.
  - `POST /api/seller-orders/multi/probe_none/verify-qr-slip` ẩn danh → `401` sạch không lộ lỗi nội bộ.
  - `GET /api/stores/pine-game-store` → `200`, `status: "ACTIVE"` nguyên vẹn.
  - Mở `ProductDetailModal` của sản phẩm `"Test"` trên `/en/` (`1366×768`): hiển thị đủ nhãn thông số tiếng Anh (`Brand:`, `Connectivity / Interface:`, `Warranty:`, `untranslatedViSpecs=false`), nút `Out of stock` & `Add to Cart` ở trạng thái vô hiệu hóa (`disabled: true`) và không bị cắt chữ (`truncated: false`).

---

## 5. Commit ID & Khôi Phục (`Rollback`)

- **Code commits:** `bde8fb96` (Universal QR `v1.2` security + 3 UI fixes + Suite `#108`), `6428232d` (khớp khóa `SPEC_LABEL_I18N_MAP` theo đầu ra không dấu `/` của `normalizeVietnamese()`).
- **Lệnh khôi phục an toàn (`Zero Destructive Git`):**
  ```bash
  git revert --no-commit 6428232d bde8fb96
  git commit -m "revert: rollback Universal QR v1.2 security & 3 UI fixes"
  # Sau đó deploy lại bằng gói sạch đã kiểm chứng hoặc Rollback deployment trên Cloudflare Pages về bản 26c2faa4
  ```
