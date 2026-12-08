# Báo Cáo Triển Khai — Gian Hàng Bot Telegram Riêng Cho Người Bán (Serverless \$0 VPS) & Bảng Quản Trị Toàn Quyền (08/12/2026)

- **Chuỗi Commit Phát Hành**: `e47a3a1` (Lõi Backend, D1 Migration `0080`, Seller Portal, Admin Full-Governance, Mini App Deep-Link, Bộ Test #57 & 3 Vòng Phản Biện Ngữ Cảnh Lạnh) → `44b7e29` (Tách Chunk `locale-vi`/`locale-en` trong `vite.config.ts`) → **`dc76f1f`** (Mở Khung Telegram Web Mini App Trong `html_security_headers.ts` Chỉ Cho Storefront `/gian-hang/*` & `/en/gian-hang/*`).
- **Phạm Vi Bảo Toàn**: `0` chỉnh sửa/truy vấn `apps/scamer/**` hay bảng Scamer; giữ nguyên dữ liệu thử live (`UTUYTU`, 3 SaaS leads, 3 `seller_codes`), giữ nguyên khóa `key_system_master`, giữ nguyên TẮT `7/7` cờ Digital & `3` công tắc P2P Pilot (`enabled=false, allow_create=false`), không tạo VPS/chi phí phát sinh (`\$0`), chưa bật Broadcast (lùi sang Phase 2 theo thiết kế đã duyệt).

---

## 1. Kiến Trúc & Tính Năng Đã Triển Khai

### 1.1. CSDL Cloudflare D1 (`0080_seller_telegram_bot_v1`, `schema_migrations = 80/80`)
- Tạo mới **6 bảng** + **6 chỉ mục** (`scripts/verify-and-apply-d1-migrations.mjs`, đồng bộ bản chụp chuẩn `schema/d1_prod_schema.sql`):
  1. `seller_telegram_bots` (mỗi shop `ACTIVE` tối đa 1 bot; `bot_public_id` ngẫu nhiên chống đoán `seller_id`; `bot_token_encrypted` mã hóa AES-256-GCM fail-closed qua `MARKETPLACE_CODE_KEY`; `webhook_secret_hash` lưu SHA-256; trạng thái duyệt `PENDING_APPROVAL | APPROVED | REJECTED`, cờ khóa nóng `admin_locked`, chống chiếm quyền bot sàn `TELEGRAM_BOT_TOKEN`).
  2. `seller_telegram_product_overrides` (ghi đè ẩn/hiện kênh hiển thị từng sản phẩm).
  3. `seller_telegram_customers` (lưu định danh khách chat Telegram + liên kết tùy chọn `linked_member_id`).
  4. `seller_telegram_bot_orders` (ánh xạ đơn hàng tạo từ bot, trạng thái gửi mã `PENDING | SENDING | SENT | FAILED` chống gửi đúp/đếm trùng).
  5. `seller_telegram_webhook_dedup` (chống xử lý trùng `update_id` + dọn TTL 7 ngày).
  6. `seller_telegram_link_tokens` (mã liên kết 1 lần hết hạn 15 phút để nối Ví Core Web ↔ Telegram).
- Khởi tạo **2 công tắc mặc định** trong `system_settings`:
  - `seller_telegram_bot_global_enabled = true` (cho phép hệ thống hoạt động).
  - `seller_telegram_bot_require_approval = true` (người bán cấu hình & gửi duyệt; chỉ mở webhook sau khi Admin duyệt).

### 1.2. Mô Hình Lai 2-Trong-1 (`Hybrid Chat + Telegram Mini App`, `functions/services/seller_telegram_bot_service.ts`)
- **Phân loại kênh sản phẩm minh bạch (SSOT)**: Hàm dùng chung `classifyProductTelegramChannel()` gắn nhãn rõ ràng trên cả Seller Portal lẫn menu Bot:
  - `BOT_CHAT_DIRECT`: Hàng số `AUTO_VAULT` không có biến thể/ghi chú mua → chốt đơn & giao mã tự động trực tiếp ngay trong chat Telegram (VietQR SePay trực tiếp, MoMo trực tiếp, hoặc Ví Core 2 bước có bảo vệ giá `quotedPrice` và hợp đồng `HOLD` sổ cái gộp `fee_core = 0`).
  - `MINI_APP_REDIRECT`: Hàng vật lý, hàng có biến thể/ghi chú bắt buộc, giao tay, subscription hoặc sản phẩm affiliate → mở nút Telegram Web App / Mini App trỏ thẳng `/gian-hang/:slug?product=:id&src=tg_bot`.
  - `HIDDEN`: Sản phẩm bị shop ẩn khỏi kênh Telegram (chỉ bán Web).
- **Webhook & API Bảo Mật Fail-Closed**:
  - `POST /api/webhooks/telegram/seller/:botPublicId`: kiểm tra `X-Telegram-Bot-Api-Secret-Token` qua SHA-256 + `timingSafeEqualStr` và giới hạn tốc độ trước khi đọc body; hỗ trợ `/start` (thoát HTML chống injection), `/menu`, `/orders`, `/support`, `/unlink`, gửi lại/kiểm tra đơn, thông báo chủ shop khi có đơn mới & cảnh báo sắp hết kho (`cooldown` 6 giờ nguyên tử).
  - `GET/PUT/DELETE /api/seller/telegram-bot` & `POST /api/seller/telegram-bot/actions`: phân quyền RBAC (`OWNER` mới được cấu hình token/webhook/cài đặt; `MANAGE_STOCK`/`VIEW_ORDERS` chỉ đọc; chặn `DELETE` với `403 BOT_ADMIN_LOCKED` khi bị Admin khóa nóng).
  - `GET/POST /api/admin/seller-telegram-bots`: quản trị toàn quyền (2 công tắc tổng độc lập, lọc SQL trước `LIMIT 250`, Duyệt / Từ chối / Bật-Tắt / Khóa nóng `admin_locked` D1-first + `deleteWebhook` / kiểm tra `getWebhookInfo`, ghi nhật ký kiểm toán `security_logs` và đăng ký quyền Rule 8 `SELLER_TELEGRAM_BOT_MANAGE`).
  - `POST /api/telegram/seller-link`: sinh liên kết 1 lần 15 phút nối Ví Core (`ACTIVE`, `!fraud_banned`, `!is_vacation`).
- **Chính Sách CSP Khung Mini App (`functions/services/html_security_headers.ts` & `public/_headers`)**:
  - Mở `frame-ancestors 'self' https://web.telegram.org https://webk.telegram.org https://webz.telegram.org;` và gỡ `X-Frame-Options` **chỉ duy nhất** cho `/gian-hang/*` và `/en/gian-hang/*` trên miền Web Khách; giữ chặt `X-Frame-Options: DENY` + `frame-ancestors 'none'` ở toàn bộ phần còn lại (gồm `/`, `/seller`, `/admin`, và cả `/gian-hang/*` trên miền Admin).

### 1.3. Giao Diện Song Ngữ VI/EN, Nạp Lười & Chuẩn Modern Web
- **Cổng Người Bán (`src/components/seller/SellerTelegramBotManager.tsx`)**: Tab nạp lười `telegram_bot` trong `SellerCenterView` / `SellerPortalSidebar` (`15` tab, cập nhật `test_seller_portal_standalone.ts` `47/47 PASS`); bảng phân loại kênh sản phẩm `table-fixed w-full` trong `role="region" tabIndex={0}` chuẩn Rule 9; hướng dẫn 4 bước gắn `@BotFather` + kiểm tra webhook trực tiếp.
- **Cổng Quản Trị (`src/admin/modules/AdminSellerTelegramBotsModule.tsx`)**: Module nạp lười `seller-telegram-bots`, dùng lớp màu sáng/tối tường minh (`bg-white dark:bg-slate-900`), công tắc chuẩn `<input type="checkbox" switch>` + `accent-color`, modal chi tiết & từ chối/khóa nóng qua `<AccessibleModalShell>` (`<dialog>` Top Layer), giữ `AdminApp` chỉ `245.26 KiB < 600 KiB`.
- **Trang Gian Hàng Công Khai (`src/components/seller/PublicStoreView.tsx`)**: Tự mở nhanh modal sản phẩm từ Mini App deep-link (`?product=:id`) và hiển thị nút liên kết Ví Core ↔ `@bot` của gian hàng.
- **Tối Ưu Đóng Gói (`vite.config.ts`)**: Tách `locale-vi` (`247.54 kB`) và `locale-en` (`243.40 kB`) vào `manualChunks` riêng, đưa chunk lõi `index-CaepiE2e.js` từ `665.93 kB` xuống **`140.59 kB`** (`< 650 kB`).

---

## 2. Quá Trình Phản Biện Ngữ Cảnh Lạnh (3 Vòng Độc Lập)
- **Vòng 1 (`f2bbc065`)**: Phát hiện `4 P0 / 8 P1 / 4 P2` (lách `admin_locked` qua `DELETE`, hợp đồng `HOLD` gộp vs ròng, chặn `BANNED`/tự mua, thoát HTML `/start`, bảo vệ biến động giá Core 2 bước, lọc SQL trước `LIMIT`, phân loại affiliate, v.v.) → đã khắc phục `16/16`.
- **Vòng 2 (`d518c8e1`)**: Phát hiện `0 P0 / 2 P1 / 2 P2` (số tab trong `test_seller_portal_standalone.ts`, nối Suite #57 vào `package.json`, kiểm `fraud_banned`/`deleted_at`/`is_vacation`, chống đếm trùng `delivery_notify_status <> 'SENT'`, toast auto-dismiss) → đã khắc phục `4/4`.
- **Vòng 3 (`SIGN-OFF PASS`)**: **`0 P0 / 0 P1 / 0 P2`**.
- **Hậu kiểm Live phát hiện & vá ngay (`44b7e29` → `dc76f1f`)**: Probe sống phát hiện Worker `html_security_headers.ts` ghi đè `public/_headers` làm `/gian-hang/*` vẫn trả `X-Frame-Options: DENY` + `frame-ancestors 'none'` → đã vá trực tiếp trong `html_security_headers.ts`, thêm ca kiểm thử #10 vào Suite #57, chạy lại trọn bộ 8 cổng và tái triển khai sạch `dc76f1f`.

---

## 3. Bằng Chứng Kiểm Chứng Tự Động (Trích Nguyên Văn Từ Log Đã Commit)

Nguồn máy trích xuất: [`docs/release_metrics_dc76f1f.json`](release_metrics_dc76f1f.json), [`docs/release_verification_summary.json`](release_verification_summary.json), [`docs/deploy_all_dc76f1f.log`](deploy_all_dc76f1f.log), [`docs/verify_pages_release_dc76f1f.log`](verify_pages_release_dc76f1f.log), [`docs/live_invariants_dc76f1f.log`](live_invariants_dc76f1f.log).

| Hạng Mục Kiểm Chứng | Kết Quả Thực Tế Trên `dc76f1f` | Tệp Bằng Chứng UTF-8 |
| :--- | :--- | :--- |
| **8-Gate Clean Worktree** | **`8/8 PASS` (`0` skipped, `dirtyFiles=0`, `cleanWorktree=true`)** | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 & Pass 2** | `tscPass1=0`; `tscPass2=1,581 <= 1,581` (`delta=-20` vs `1,601`, `checkedChangedTsFiles=26`, `perFileDiffZeroPassed=true`, `perFileRegressions=[]`) | [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_full_check.log`](tsc_full_check.log) |
| **Rule 10 & i18n Guard** | `check:rule10=0`; `check:i18n=0` (`77/77` tệp sạch, **`5,157/5,157`** khóa khớp VI/EN) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/i18n_check.log`](i18n_check.log) |
| **Ngân Sách Tinh Gọn (Lean)** | `AdminApp-Cn3zwmdO.js = 251,151 B (245.26 KiB < 600 KiB, margin=354.74 KiB / 363,249 B, sha256=d8f12d11708a09f0...)`; `_worker.js = 7,703,472 B (7.35 MiB <= 10 MiB)`; `dist = 2,579 files` (`75,032,560 B` verify / `74,359,681 B` deploy) | [`docs/lean_check.log`](lean_check.log), [`docs/deploy_all_dc76f1f.log`](deploy_all_dc76f1f.log) |
| **Toàn Bộ Kiểm Thử Hồi Quy** | **`57/57` bộ PASS (`251` `✅` + `22` `✓` = `273` pass markers, `0` failed)**; Suite #57 `test_seller_telegram_bot.ts` `10/10 PASS` | [`docs/test_suite_full.log`](test_suite_full.log) |
| **Cart Risk Browser & UTF-8 Log** | `cartRiskBrowser=PASS`; `utf8LogGuard=PASS` (`98/98` verify, `99/99` deploy) | [`docs/cart_risk_browser.log`](cart_risk_browser.log), [`docs/utf8_log_guard.log`](docs/utf8_log_guard.log) |
| **D1 Remote Migration `0080`** | `D1_MIGRATE_VERIFY_EXIT=0`: `schema_migrations total=80`, `has_0080=true`, `seller_tg_tables=6/6`, `seller_tg_settings=2/2` | [`docs/deploy_all_dc76f1f.log`](deploy_all_dc76f1f.log) |
| **Dual Cloudflare Pages Deploy** | `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true` (`2,579/2,579`), Shop `28099542` (`0` static re-upload, đã có ở `44b7e29` + `_worker.js` mới), Admin `fd550720`, `DEPLOY_ALL_EXIT=0` | [`docs/deploy_all_dc76f1f.log`](deploy_all_dc76f1f.log) |
| **Hậu Kiểm Live 2 Miền** | `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=dc76f1f`, `shop_d1_ms: 6–10 ms`, `admin_d1_ms: 4–5 ms`); **`15/15` live invariants PASS** (`LIVE_INVARIANTS_EXIT=0`, khớp cả CSP Mini App & SHA-256 live `AdminApp`) | [`docs/verify_pages_release_dc76f1f.log`](verify_pages_release_dc76f1f.log), [`docs/live_invariants_dc76f1f.log`](live_invariants_dc76f1f.log) |

*(Minh bạch `leanMatchesDeployExact=false`: chênh lệch do `__BUILD_TIME__` của `_worker.js` giữa lần chạy 8 cổng `04:43:17Z` và lần đóng gói deploy `04:48:23Z` cùng chênh dung lượng `distBytes`; riêng `AdminApp-Cn3zwmdO.js` khớp tuyệt đối `251,151 B` và `sha256=d8f12d11708a09f0d69a5adbfa9c09824eee0eaa97a8a8ec0e59c44f4249f84e` trên cả 3 môi trường Verify, Deploy và Live.)*

---

## 4. Kiểm Thử Trực Quan Trình Duyệt (Host-Verified Read-Only) & Bằng Chứng WebP

Đã kiểm duyệt trực quan chỉ đọc qua trình duyệt thực trên `dc76f1f` (`af9df6bd`, `visited_origins: https://admin-universal-mall.pages.dev, https://universal-mall-shop.pages.dev`, `blocked_origins: none`) & `44b7e29` (`f26106a0`):
- **`/admin#/seller-telegram-bots` (`1366×768`, VI)** & **`/en/admin#/seller-telegram-bots` (`1366×768`, EN)**: HTTP `200`, `overflowPx <= 0`, `0` ảnh vỡ, `0` lỗi console; hiển thị sắc nét 2 công tắc tổng (`Global Switch = ON`, `Manual Approval = ON`), 4 thẻ KPI (`0 / 0 / 0 / 0`), bộ lọc và bảng 1 màn hình; bản EN `0` rò rỉ chữ Việt trong module.
- **`/gian-hang/*` (`1366×768` VI/EN & Mobile `390×844`)**, **`/`**, **`/en/`**, **`/seller`**: HTTP `200`, `overflowPx <= 0`, `0` ảnh vỡ, `0` lỗi console.
- **7 ảnh WebP (`19.5–70.5 KB`, `<= 350 KB`) lưu tại** [`docs/visual_evidence/seller_telegram_bot_dc76f1f_08_12/`](visual_evidence/seller_telegram_bot_dc76f1f_08_12/):
  - `01_admin_seller_tg_bots_vi_1366x768.webp` (`35.3 KB`)
  - `02_admin_seller_tg_bots_en_1366x768.webp` (`32.4 KB`)
  - `03_shop_mobile_vi_390x844.webp` (`46.6 KB`)
  - `04_shop_en_1366x768.webp` (`39.0 KB`)
  - `05_miniapp_mobile_390x844.webp` (`21.1 KB`)
  - `06_seller_center_1366x768.webp` (`70.5 KB`)
  - `07_miniapp_desktop_vi_1366x768.webp` (`19.5 KB`)

---

## 5. Phạm Vi Kiểm Thử Thủ Công Dành Cho Chủ Sở Hữu (Với Token `@BotFather` Thật)
Vì môi trường CI không chứa token bot Telegram thật của người bán:
- **Đã kiểm chứng tự động 100%**: mã hóa/giải mã token AES-256-GCM, chống chiếm quyền bot sàn, vòng đời duyệt/từ chối/khóa nóng Admin, webhook signature + dedup, phân loại kênh `BOT_CHAT_DIRECT`/`MINI_APP_REDIRECT`/`HIDDEN`, checkout Ví Core 2 bước + SePay + MoMo + giao mã + thông báo chủ shop + cảnh báo tồn kho thấp, và CSP khung Mini App live trên edge.
- **Chủ sở hữu kiểm tra trực tiếp 1 lượt (~3 phút)**:
  1. Tạo 1 bot thử bằng `@BotFather` (`/newbot`) → lấy token.
  2. Vào **Kênh Người Bán (`/seller#/telegram-bot`)** → dán token, điền lời chào `/start` và lưu cấu hình (trạng thái sẽ là *Chờ duyệt*).
  3. Vào **Admin (`https://admin-universal-mall.pages.dev/admin#/seller-telegram-bots`)** → bấm **Duyệt** (hệ thống sẽ tự đăng ký `setWebhook` với Telegram API và trả `getWebhookInfo` thành công).
  4. Mở bot trên Telegram gõ `/start`, xem danh mục sản phẩm, bấm thử nút Mini App mở `/gian-hang/<slug>` và kiểm tra thanh toán thử.

---

## 6. Lệnh Khôi Phục (`Rollback`)
```bash
git revert --no-edit dc76f1f 44b7e29 e47a3a1
npm run build
# Sau đó triển khai lại qua scripts/deploy-all.mjs (6 bảng mới của Migration 0080 không ảnh hưởng dữ liệu cũ, không cần DROP TABLE)
```
