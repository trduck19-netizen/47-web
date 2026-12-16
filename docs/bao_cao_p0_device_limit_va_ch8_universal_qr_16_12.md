# Báo Cáo Triển Khai Đợt P0 (Migration `0107`, Suite `#107`) & Chặng 8 — Universal QR Payment Core `v1.2 Final` (Migration `0108`, Suite `#108`)

- **Ngày hoàn tất:** `16/12/2026`
- **Commit mã nguồn đã xác minh (`HEAD`):** `a384d728` (`a384d728ce82d45b899a9e27c486347f11742430`)
- **Chuỗi commit nguyên tử (từ `origin/main` `4051bb87`):**
  - `d849f6a1` — Đồng bộ `GEMINI.md` và lộ trình `docs/KE_HOACH_TONG_THE_47WEB_TIEP_THEO_16_12.md`
  - `abbcc9ee` — **Đợt P0 (`0107`, Suite `#107`)**: giới hạn mặc định `1` thiết bị linh hoạt `1..50` (ưu tiên `X-Device-Id` theo Q1) cho cả Buyer & Seller API/MCP, vá copy `raw_key` Create/Rotate, API & Modal quản lý thiết bị Seller, khung Copy Seller MCP JSON 1 chạm
  - `a2301552` — **Chặng 8.1 (`0108`)**: bộ ba DDL D1 Universal QR (`3` bảng, `7` chỉ mục, `CHECK(preset_code)`), `fx_rate_service.ts` `21` tiền tệ `BigInt` (`60s` RAM cache), Admin `GET/PUT /api/admin/fx-rates`
  - `f1137f25` — **Chặng 8.2**: xuất helper SSOT EMVCo, `emvco_qr_builder.ts` (`8` chuẩn QR `0 npm`), `seller_universal_qr_service.ts` (`4` engine, thuần-TS RFC-1321 `md5Hex`, `9` preset + `CUSTOM`, chống SSRF & Prototype Pollution, `verifyThaiSlipReceiver`, RAM bad-sig/cache `60s`)
  - `51d0fff4` — **Chặng 8.3**: API Seller/Admin/Webhook/Verify-Slip, `universal_qr_routes.ts` (`+0` dòng `_worker.ts`), quyết toán nhóm đơn `DIRECT_UNIVERSAL_QR` + `directPendingSoExpr`, khóa `wcg_sk_*` 403, miễn trừ Cầu Dao D1 có điều kiện (Q2), `billing-sweep.ts`, `gateway-init.ts`, `stores/[slug]/index.ts`
  - `9699e3ea` — **Chặng 8.4**: `UniversalQrPaymentBox.tsx` gắn vào cả `ProductCheckoutModal` & `CartDrawerModal`, lazy `SellerUniversalQrPanel.tsx` (sub-tab #5 giữ `ALL_SELLER_TABS.length === 17`), lazy `AdminUniversalQrPanel.tsx` (sub-tab #5), đồng bộ Bot Telegram/Discord, gói ngôn ngữ tải lười `6` ngôn ngữ (`+0` byte `src/locales/th.json`)
  - `21840953` — **Chặng 8.5 (`Suite #108`)**: bộ kiểm chứng `test_universal_qr_payment_core_v1.ts` (`7/7 PASS`) + mở luồng tạo đơn `DIRECT_UNIVERSAL_QR` trong `functions/api/seller-orders/multi.ts`
  - `412ec79d` — Thu hẹp regex khóa `USER_API_KEY` trong `store_api_service.ts` để giữ `/api/seller/sepay/pay-debt` (`Suite #60` `18/18 PASS`)
  - `1b520ce4` — Ghi nhận cổng Universal QR đang bật trong `SellerPortalApp`, `SellerPortalTopbar` và banner `seller-no-gateway-blocker` của `SellerCenterView`
  - `a384d728` — Bổ sung `storeUniversalQrGateways` / `canUseUniversalQr` vào nhánh fallback & guard của `ProductCheckoutModal` và `CartDrawerModal` khi Ví Sàn TẮT
- **Phạm vi dừng theo cam kết:** Hoàn tất trọn vẹn **Đợt P0** và **Chặng 8**, triển khai production, kiểm chứng live + trực quan + Linux CI xanh, **KHÔNG tự cắt tag `v*`** và **DỪNG SẠCH trước Chặng 9 & Chặng 10**.

---

## 1. Các Quyết Định Đã Chốt (`/grill-me` Q1–Q4) & Tính Toàn Vẹn Bất Biến

| Hạng mục | Quy chuẩn đã chốt & kiểm chứng thực tế |
| :--- | :--- |
| **Q1 — Giới hạn thiết bị API Key** | Mặc định `max_devices = 1`, chỉnh linh hoạt `1..50` cho cả Buyer (`user_ai_api_keys`) & Seller (`seller_api_keys`). Nếu có `X-Device-Id`, đối chiếu ưu tiên theo `device_id` (roaming Wi-Fi ↔ 4G giữ 1 slot; 2 `X-Device-Id` chung NAT bị chặn `403 DEVICE_LIMIT_EXCEEDED`); thiếu `X-Device-Id` dùng fallback `dev_<sha256(UA)>` + IP; `is_blocked = 1` chặn trên `ipMatch \|\| deviceMatch`. |
| **Q2 — Cầu Dao D1 Webhook QR** | `POST /api/webhooks/qr/:slug/seller/:sellerId` chỉ miễn trừ tại Edge khi có header chữ ký/xác thực hợp lệ HOẶC payload JSON/form hợp lệ `<= 64 KB`; rác không chữ ký trả `503` tại Edge với `0` D1 reads/writes; tầng ứng dụng khóa thêm RAM bad-sig flood `> 8/60s → 429` (`Retry-After`). |
| **Q3 — Đối tượng mở Universal QR** | Mở cho cả shop `ACTIVE` và `TRIAL`, chặn `PENDING` / `DORMANT` / `SUSPENDED` / `REJECTED` / `fraud_banned`. `Pine Game Store` (`ACTIVE`) giữ nguyên trạng thái gốc (`0` bản ghi sửa đổi). |
| **Bất biến kiến trúc & Rule 15** | `0` gói `npm` mới, `0` binding trả phí (`\$0`, `wrangler.toml` nguyên vẹn), `ALL_SELLER_TABS.length === 17`, `i18n-baseline = 0/0` đủ `6` ngôn ngữ (`vi, en, zh, th, lo, ru`), `check:rule10 = 0`, `th-CaTs5ft3.js = 648.49 KiB < 650 KiB`, `dist/_worker.js = 7.17 MiB <= 8.20 MiB`. |

---

## 2. Kết Quả 10-Gate Clean-Worktree & Số Liệu Tự Động (`docs/release_metrics_a384d728.json`)

Toàn bộ số liệu dưới đây trích xuất trực tiếp từ [`docs/release_metrics_a384d728.json`](release_metrics_a384d728.json) và [`docs/release_verification_summary.json`](release_verification_summary.json) (chạy trên detached clean worktree `HEAD a384d728`, `DIRTY_FILES = 0`, `10/10` cổng PASS, `0` skipped):

| Cổng kiểm chứng | Kết quả | Chi tiết đo thực tế | Tệp bằng chứng |
| :--- | :---: | :--- | :--- |
| **1. `tscPass1`** | PASS | `exitCode = 0` (`0` lỗi) | [`docs/tsc_check_success.log`](tsc_check_success.log) |
| **2. `tscPass2` + Ratchet** | PASS | **`1,223 <= 1,224`** (`delta = -378` vs `1,601`, `157` tệp TS/TSX kiểm `perFileDiffZeroPassed = true`, `0` hồi quy) | [`docs/tsc_ratchet_a384d728.log`](tsc_ratchet_a384d728.log) |
| **3. `check:rule10`** | PASS | `0` lộ bí mật (`exitCode = 0`) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| **4. `check:i18n`** | PASS | `IN_SCOPE 183/183`, toàn sàn `206/206` = **`0/0`** vi phạm | [`docs/i18n_check.log`](i18n_check.log) |
| **5. `check:locale-parity`** | PASS | `6,729 × 6` gốc + `6` gói phân khu × `6` ngôn ngữ khớp `100%` | [`docs/locale_parity_check.log`](locale_parity_check.log) |
| **6. `check:lean`** | PASS | `AdminApp-B4tyYmrg.js = 236.26 KiB` (`241,926 B`, dư `363.74 KiB`), `th-CaTs5ft3.js = 648.49 KiB`, `_worker.js = 7,517,866 B (7.17 MiB)`, `dist = 2,651 files / 78.12 MiB`, **`leanMatchesDeployExact = true`** | [`docs/lean_check.log`](lean_check.log) |
| **7. `fullTestSuite`** | PASS | **`108/108` suites PASS** (`549` `✅` + `22` `✓` = `571` pass markers, `0` failed; Suite `#107` `8/8`, Suite `#108` `7/7`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **8. `cartRiskBrowser`** | PASS | `exitCode = 0` | [`docs/cart_risk_browser.log`](cart_risk_browser.log) |
| **9. `reportIntegrity`** | PASS | `exitCode = 0` | [`docs/report_integrity_check.log`](report_integrity_check.log) |
| **10. `utf8LogGuard`** | PASS | `313/313` file verify sạch UTF-8 (`0` failed); `315/315` file lúc deploy | [`docs/utf8_log_guard.log`](utf8_log_guard.log) |

---

## 3. Triển Khai Production & Hậu Kiểm Live (`HEAD a384d728`)

- **Build-Once Deploy ([`docs/deploy_all_a384d728.log`](deploy_all_a384d728.log)):**
  - `DIRTY_PRE = 0`, `DIRTY_POST = 0`, `DIRTY_WARNINGS = 0`, `DIST_MANIFEST_VERIFIED = true` (`2,651/2,651` tệp, digest `1363703661217824fb4c5d243026544c6c02c4a8919533966539000779c939ec`), `DEPLOY_ALL_EXIT = 0`.
  - **D1 `47webdanganh` (`108/108`):** `has_0107=true`, `sak_0107_col=true`, `sak_0107_tbl=true`, `sak_0107_idx=2/2`, `has_0107_state=true`, `has_0108=true`, `uqr_0108_tbl=3/3`, `uqr_0108_idx=7/7`, `has_0108_state=true`.
  - **Cloudflare Pages:**
    - `universal-mall-shop`: `https://33f0bce0.universal-mall-shop.pages.dev` (`120` tệp tải lên)
    - `admin-universal-mall`: `https://f473c695.admin-universal-mall.pages.dev` (`120` tệp tải lên)
- **Live Probes:**
  - [`docs/live_security_probes_a384d728.log`](live_security_probes_a384d728.log): **`LIVE_SECURITY_PROBES_EXIT=0`** (`8/8` PASS).
  - [`docs/live_policy_links_a384d728.log`](live_policy_links_a384d728.log): **`36/36 HTTP 200`**, `14/14` sitemap, Anti-Fake MOIT PASS.
  - [`docs/live_p0_ch8_probes_a384d728.log`](live_p0_ch8_probes_a384d728.log): **`9/9 PASS`** — `/api/health` trả `200` + `X-Build-Id=a384d728` trên cả 2 tên miền; `/api/webhooks/qr/{payos,moota}/seller/*` trả `200 { ok: true, status: "ready" }`; 4 tuyến quản trị/seller chưa đăng nhập trả `401`; `GET /api/stores/pine-game-store` trả `200` (`status=ACTIVE`, `uqr_count=0`, không động chạm dữ liệu thật).

---

## 4. Kiểm Chứng Trực Quan Headless Chrome CDP & Bằng Chứng WebP

- **Minh bạch công cụ kiểm thử (`GEMINI.md §1`):** Phiên làm việc hiện tại chưa gắn MCP `chrome-devtools`, nên toàn bộ kiểm thử trực quan được thực hiện bằng **Headless Chrome CDP** trên cả live production (`/` & `/en/`, Desktop `1366×768` & Mobile `390×844`) lẫn máy chủ xem trước cục bộ phục vụ đúng gói `dist/` đã xác minh (`HEAD a384d728`) với mock API có trạng thái (kiểm cả thao tác bấm thật + F5 reload), kết hợp **subagent `research` độc lập** kiểm định trực tiếp toàn bộ `14` ảnh WebP.
- **Kết quả đo tự động ([`docs/visual_cdp_p0_ch8_a384d728.log`](visual_cdp_p0_ch8_a384d728.log)):** `VISUAL_CDP_P0_CH8_EXIT=0` — `14/14` ảnh WebP (`17.5–94.0 KB <= 350 KB`) lưu tại [`docs/visual_evidence/p0_ch8_universal_qr_16_12/`](visual_evidence/p0_ch8_universal_qr_16_12/), `0px` tràn ngang (`overflowPx=0`), `0` ảnh vỡ, `0` ký tự lỗi font `▯`/`☐`, `0` lỗi console/pageerror:
  - Live Storefront (`live_home_{vi,en}_{desktop,mobile}.webp`): `4/4 PASS`.
  - Đợt P0 Seller `#/api-keys` (`p0_seller_apikeys_{desktop,rawkey_modal,mobile}.webp`): xác minh khung Copy MCP 1 chạm (`/api/mcp/seller`), modal hiển thị khóa thật `wcg_sk_...` + nút Copy Key & Copy MCP JSON, và F5 reload giữ nguyên khóa vừa tạo.
  - Chặng 8 Seller `#/sepay -> Universal QR` (`ch8_seller_uqr_{desktop,mobile}.webp`): xác minh Topbar hiện huy hiệu **`Universal QR Global`** (đã vá lỗi báo đỏ giả `No payout gateway`), thanh `5` sub-tab 1 hàng không rớt dòng, bảng `table-fixed` (`tabIndex="0"`) hiện đủ 2 cổng (`PromptPay Thailand (EasySlip)` & `Moota Bank BCA (IDR)`).
  - Chặng 8 Admin `#/seller-sepay -> Universal QR` (`ch8_admin_uqr_{dark,light,gateways_light}_desktop.webp`): xác minh Dark Mode & **Light Mode thật** (qua nút chuyển theme Topbar), đủ 21 tiền tệ FX, 0 ảnh avatar vỡ, và bảng kiểm duyệt `Hot Lock` 2 cổng Universal QR.
  - Chặng 8 Buyer Checkout (`ch8_checkout_uqr_{desktop,mobile}.webp`): xác minh `ProductCheckoutModal` mở được trực tiếp cho shop chỉ dùng Universal QR lúc Ví Sàn TẮT và hiển thị `UniversalQrPaymentBox` kèm mã QR quét thật + đồng hồ đếm ngược + ghi chú `P47QA108XYZ` + số tiền `135.82 THB`.
- **Ghi nhận tối ưu nhỏ không chặn phát hành (để gom vào đợt UI polish kế tiếp):** Trên Mobile `390×844` trong `UniversalQrPaymentBox`, chuỗi `135.82 THB` ở dòng số tiền có thể xuống dòng giữa `TH` / `B` (chỉ cần thêm `whitespace-nowrap shrink-0` ở lượt dọn UI tiếp theo).

---

## 5. Lệnh Khôi Phục An Toàn (`Rollback`)

- **Rollback Cloudflare Pages (tức thì qua Dashboard / Wrangler):** Chọn deployment liền trước `a384d728` (hoặc redeploy commit `7ac4206b` / `4051bb87` trên `universal-mall-shop` & `admin-universal-mall`).
- **Rollback mã nguồn Git (không destructive):**
  ```bash
  git revert --no-commit 4051bb87..a384d728 && git commit -m "revert: rollback P0 device limits and Ch8 Universal QR"
  ```
- **Ghi chú D1:** Migration `0107` & `0108` chỉ dùng thao tác cộng thêm (`ADD COLUMN`, `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`), tương thích ngược hoàn toàn với phiên bản code trước đó — không cần `DROP TABLE` gây mất dữ liệu.
