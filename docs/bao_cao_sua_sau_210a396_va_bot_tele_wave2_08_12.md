# Báo Cáo Triển Khai & Hậu Kiểm Sau `210a396` (§1–§7) + Seller Telegram Bot Wave 2 (Serverless \$0 VPS) — Release `8fd7b5d` (08/12/2026)

> **Tóm tắt ngắn gọn**: Hoàn thành trọn vẹn cả 2 luồng (1) Vá dứt điểm toàn bộ 7 hạng mục `§1`–`§7` của yêu cầu hậu kiểm sau `210a396` và (2) Ra mắt **Seller Telegram Bot Wave 2** (Mini App `initData` nhận diện khách không cần VPS, Chủ shop nạp kho `/stock` & `/stock_block` mã hóa AES-256-GCM ngay trên Telegram, Nút báo lỗi đơn `rp:`/`rpr:` 2 bước nguyên tử + Nút nhắc khi có hàng lại `w:on`/`w:off` + Migration D1 `0081`), qua **3 vòng + 1 phụ lục Phản biện ngữ cảnh lạnh (`PASS: 0 P0 / 0 P1 / 0 P2 / 0 LOW`)**, **8/8 cổng Clean-Worktree (`59/59` suite, `292` pass markers, `0` failed, `tscPass2=1,581/1,581` `0` regression, `leanMatchesDeployExact=true`)**, áp Migration D1 `0081` (`81/81`), triển khai đồng thời 2 miền Pages (`DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true`), và xác minh live bằng cả **Chromium CDP** lẫn **Browser QA thực tế** (`0` console errors, `0` CSP errors, `0px` tràn ngang).

---

## 1. Nguyên Nhân Gốc Rễ & Phạm Vi Triển Khai

- **Vùng Cấm & Bảo Toàn Hạng Mục Chủ Sở Hữu**:
  - `apps/scamer/**` và CSDL Scamer: **`0` tệp chỉnh sửa** (`git diff --name-only ebfc818..8fd7b5d -- apps/scamer` rỗng).
  - Mô tả sản phẩm / `K2` / `description_en`: giữ nguyên `0` sửa đổi.
  - Cờ P2P Pilot (`enabled=false, allow_create=false`), `7/7` cờ Digital OFF, `key_system_master`, dữ liệu thử live, và các mục thuộc chủ sở hữu (`GEMINI_API_KEY`, `CRON_SECRET`, CI D1 `7403`, phiên đăng nhập `muse3tesst`): giữ nguyên hoàn toàn.

### A. Luồng 1 — Sửa dứt điểm `§1`–`§7` sau `210a396`
1. **`§1` (P0) `/en/` nhảy về tiếng Việt khi đi `/en/news` → Back hoặc trình duyệt tự dịch đè DOM**:
   - *Nguyên nhân gốc*: Tuyến `/en/news` & các tuyến `/en/*` phụ chưa qua nhánh SSR `isDynamicShellPath` trong `functions/_worker.ts` nên trả `<html lang="vi">`; trang `/en/*` chưa có tín hiệu `notranslate` khoanh vùng theo EN; `setLanguage('en')` là no-op khi `language === 'en'` nên bấm lại `"English"` không ép React vẽ lại DOM bị Chrome Auto-Translate đè; `FloatingAnnouncement` kiểm tra `home_only` chưa tính `/en/`; `NewsView` `popstate` chạy cả trên tuyến không phải tin tức.
   - *Khắc phục*: Phủ SSR `<html lang="en" translate="no">`, `<meta name="google" content="notranslate" />`, `Content-Language: en` và `og:locale="en_US"` cho mọi tuyến `/en/*` (loại trừ `/en/admin*`, 301 `/en/ban-hang*`/`/en/seller-center*` và file tĩnh `/\.[a-zA-Z0-9]+$/`), đồng thời giữ `index.html` tiếng Việt sạch `0` global `notranslate` để bảo toàn bất biến `Suite #48 I1.1`; bổ sung `applyDocumentLocaleGuard` (EN-scoped) & `localeRenderNonce` trong `LanguageContext.tsx` + `App.tsx`; chuẩn hóa `/en/` trong `FloatingAnnouncement.tsx` và guard tuyến trong `NewsView.tsx`.
2. **`§2` (P1) Mâu thuẫn số bài viết (`3 ↔ 10 ↔ 253 ↔ 692`), thiếu ảnh đại diện & phân trang `/en/news` rò tiếng Việt**:
   - *Giải thích ground-truth các con số*:
     - **`10`**: Số bài viết đang lưu động trong bản ghi D1 `system_settings.wcg_news_articles_v1` (trả về bởi `GET /api/news?limit=1`).
     - **`3`**: Số thẻ xem trước hiển thị trên trang chủ (`homeNewsArticles = publishedNewsArticles.slice(0, 3)`).
     - **`253`**: Tổng số bài viết xuất bản hợp nhất trong `newsService.getPublishedArticles()` = **`10` bài D1 + `243` bài kho lưu trữ hợp nhất `DEFAULT_NEWS_ARTICLES`** (trên `/news` chia thành **`1` bài Hero nổi bật + `252` bài lưới phân trang = `42` trang × `6` bài**, hết lỗi trang 43 rỗng).
     - **`692`**: Tổng số mã giftcode đính kèm trong `253` bài viết đó (không phải tổng số bài viết).
   - *Khắc phục*: Thống nhất 1 nguồn đếm duy nhất `newsService.getPublishedArticles()` (`253`) trên cả Trang chủ (`"Showing 3 latest of 253 articles"` / `"Hiển thị 3 bài mới nhất trên 253 bài"`), nút `"View all 253 articles"` / `"Xem tất cả 253 bài viết"`, Breadcrumb và `/en/news` (`"Showing 1 - 6 of 252 articles • Page 1 / 42"`); gắn `<SafeNewsCover>` kèm `altText` song ngữ cho cả 3 thẻ tin trang chủ và Việt–Anh hóa 100% chuỗi phân trang `NewsView.tsx`.
3. **`§3` (P1) Nút `"Tìm sản phẩm tương tự"` trong dialog gian hàng `/gian-hang/:slug`**:
   - *Khắc phục*: Thêm nút `data-testid="public-store-find-similar-btn"` vào `PublicStoreView.tsx`, đóng `<dialog>` đồng bộ (`productDialogRef.current.close()`) trước khi chuyển giao `onFindSimilar(adaptedProduct)` lên `UniversalMallView.tsx` (chuyển effect đồng bộ `<dialog>` sang `useLayoutEffect`), bảo đảm **cú bấm #1** đóng gọn dialog gian hàng và mở ngay `SimilarProductsModal` không chồng Top Layer.
4. **`§4` (P1/P2) Hardening Seller Bot & CSP**:
   - **`§4(a)`**: Khóa chặt `test_owner_notify` theo đúng `bot.owner_notify_chat_id` đã lưu trong D1, yêu cầu chat cá nhân đã từng `/start` (`OWNER_CHAT_NOT_STARTED`, chặn giả mạo từ Mini App bằng giá trị `'miniapp_only'`), và giới hạn bền vững `5` lần / `10` phút lưu trên D1 `security_logs` (không dùng `Map` nội bộ isolate).
   - **`§4(b)`**: Đổi `bot_token` qua `PUT /api/seller/telegram-bot` xóa sạch `approved_by`, `approved_at`, `approval_note`, `webhook_synced_at` và xóa `seller_telegram_owner_sessions` cũ (kể cả khi `DELETE`).
   - **`§4(c)`**: Xóa `/gian-hang/*` không phân biệt host khỏi `public/_headers` (giao hoàn toàn cho Edge Worker `html_security_headers.ts` khóa `!isAdminHost` khớp 100% danh sách admin host của `_worker.ts:510`), gỡ `'unsafe-eval'` và `https://my.sepay.vn` thừa khỏi CSP.
   - **`§4(d)`**: Giới hạn tần suất theo từng chat trên D1 (`20` cập nhật / `60s`) bằng **1 câu SQL nguyên tử `UPDATE ... RETURNING rate_window_count`**, phát tối đa 1 thông báo ở mốc thứ 21 (`0` cuộc gọi Telegram API thừa khi flood callback hoặc tin nhắn).
   - **`§4(e)` (Minh bạch trạng thái `@BotFather` live)**: Đã xây dựng script tái sử dụng `0` bí mật [`scripts/tests/e2e_live_seller_telegram_bot.mjs`](../scripts/tests/e2e_live_seller_telegram_bot.mjs) (đã vá đúng đường dẫn Admin `POST /api/admin/seller-telegram-bots/:sellerId/approve`). **Chưa chạy live tới `api.telegram.org` trong đợt này** vì chưa có bot token thử tạm từ `@BotFather` do chủ sở hữu cung cấp — không bịa kết quả. Chủ sở hữu có thể chạy ngay bằng 1 lệnh:
     ```powershell
     $env:TEST_TG_BOT_TOKEN="<botfather_temp_token>"; $env:TEST_TG_OWNER_CHAT_ID="<numeric_chat_id>"; $env:TEST_SELLER_TOKEN="<seller_jwt>"; $env:TEST_ADMIN_TOKEN="<admin_jwt>"; $env:TEST_SELLER_ID="<seller_id>"; $env:E2E_LOG_OUT="docs/e2e_live_seller_bot.log"; node scripts/tests/e2e_live_seller_telegram_bot.mjs
     ```
5. **`§5` (RC-4 Vệ sinh báo cáo & `leanMatchesDeployExact=true`)**:
   - Lưu đầy đủ bản ghi Cold Review gốc tại [`docs/cold_review_8fd7b5d.md`](cold_review_8fd7b5d.md), log Browser QA live tại [`docs/browser_qa_8fd7b5d.log`](browser_qa_8fd7b5d.log), log CDP live tại [`docs/cdp_verify_8fd7b5d.log`](cdp_verify_8fd7b5d.log), và bằng chứng WebP (`42.85 KiB`) tại [`docs/visual_evidence/post_210a396_wave2_08_12/live_8fd7b5d_admin_seller_bots.webp`](visual_evidence/post_210a396_wave2_08_12/live_8fd7b5d_admin_seller_bots.webp).
   - Triển khai chuẩn **Build-Once** (`run-release-verification.mjs --clean-worktree --export-dist dist --manifest-out ...` → `deploy-all.mjs --use-verified-dist dist --manifest ...` → `extract-release-metrics.mjs 8fd7b5d --write --require-exact`), đạt **`leanMatchesDeployExact: true`** (trùng khớp tuyệt đối từng byte và mã băm SHA-256 trên toàn bộ `2,581` tệp `dist/`).
6. **`§6` (Trả lời thẳng banner ví + SePay lỗi đối soát)**:
   - **`§6(a)` (Đối chiếu chính xác file + dòng + điều kiện kích hoạt banner ví)**: Trong toàn bộ mã nguồn hiện tại **KHÔNG tồn tại** banner "lệch 2 nguồn ví" nào. Chỉ có đúng 2 banner lỗi đọc D1:
     1. `src/admin/modules/DashboardModule.tsx:390-401`: hiện khi `d1WalletState.status === 'error'` (`syncError`), tức `GET /api/admin/wallets/transactions` lỗi mạng hoặc HTTP != `200`.
     2. `src/admin/modules/WalletModule.tsx:527-550` (`data-testid="wallet-d1-error-banner"`): hiện khi `d1Error` khác rỗng (`GET /api/admin/wallets/transactions` lỗi).
     - Khi cả 2 API trả `HTTP 200`, cả 2 banner đều không kích hoạt — hoàn toàn trùng khớp quan sát live (`#/dashboard` & `#/wallet` đều hiển thị `80.000 Core`, `0` banner lỗi).
   - **`§6(b)`**: `functions/api/admin/wallets/transactions.ts` trả `sepayReceivedVnd: null` kèm `sepayReconciliationStatus: 'error'` khi truy vấn `sepay_transactions` gặp lỗi SQL thực tế (chỉ trả `0` + `'table_missing'` khi bảng chưa tồn tại), Dashboard hiển thị `SePay: — (lỗi đối soát)` / `SePay: — (reconcile error)`.
7. **`§7` (Hoàn thiện tiểu tiết)**:
   - **`§7(a)`**: `popstate` deep-link `?pkg=` chờ `waitBounded(fetchShopRiskBatches(...), 600)` kèm chốt `popStateSeqRef` hủy ngay khi chuyển tuyến/mở sản phẩm khác/unmount (`src/App.tsx`).
   - **`§7(b)`**: Chip ví Dashboard xóa sạch số liệu cũ về `"—"` khi `d1WalletState.status === 'error'`.
   - **`§7(c)`**: Cập nhật bản sao VI thành `"Hiển thị {shown} bài mới nhất trên {total} bài"`.

### B. Luồng 2 — Seller Telegram Bot Wave 2 (100% Serverless \$0 VPS + Migration D1 `0081`)
1. **Migration D1 `0081_seller_telegram_bot_wave2.sql`** (`scripts/verify-and-apply-d1-migrations.mjs`, `schema/d1_prod_schema.sql`):
   - Bổ sung `rate_window_started_at`, `rate_window_count` vào `seller_telegram_customers`; tạo 2 bảng mới `seller_telegram_owner_sessions` và `seller_telegram_stock_watches` + 3 chỉ mục (`idx_stos_expires`, `idx_stsw_seller_product_status`, `idx_stsw_seller_user`).
2. **Wave 2.1 — Telegram Mini App `initData` nhận diện khách an toàn (`functions/api/telegram/miniapp-auth.ts`, `src/utils/telegramMiniApp.ts`, `PublicStoreView.tsx`)**:
   - Xác thực `HMAC-SHA256("WebAppData", botToken)` dạng timing-safe **trước** khi kiểm tra `auth_date` (`<= 24h`, future skew `<= 5m`), chặn trùng lặp tham số (`DUPLICATE_PARAM`), cấp phiên phạm vi riêng từng gian hàng `tgma_v1.*` (tuyệt đối không cấp Member JWT toàn sàn).
   - **Vá P0-1 từ Cold Review**: Cấm hoàn toàn `auto_link: true` (`403 DIRECT_AUTOLINK_DISABLED`) để ngăn kịch bản chủ shop độc hại tự ký `#tgWebAppData` chiếm Ví Core của khách; nút liên kết trên banner Mini App điều hướng qua luồng chuẩn do khách khởi phát từ ứng dụng Telegram (`POST /api/telegram/seller-link` → `https://t.me/<bot>?start=link_<token>`), đồng thời chặn chủ shop dùng `owner_notify_chat_id` chi tiêu Ví Core trong `createTelegramBotDirectOrder`.
3. **Wave 2.2 — Chủ shop nạp kho `/stock` & `/stock_block` ngay trên Telegram (`seller_telegram_bot_service.ts`)**:
   - Chỉ mở cho chat cá nhân trùng khớp tuyệt đối `bot.owner_notify_chat_id`; chỉ cho phép sản phẩm số giao tự động **`AUTO_VAULT`** không phải affiliate (vá P1-3 chống ghi đè tồn kho sản phẩm `MANUAL`); hỗ trợ tối đa `100` mục/tin (`1` dòng/mã với `/stock`, nhiều dòng ngăn bởi `|` hoặc `---` với `/stock_block`), mã hóa fail-closed AES-256-GCM qua `MARKETPLACE_CODE_KEY`, lọc trùng theo shop, ghi nguyên tử bằng `db.batch()`, kiểm toán vào `security_logs` (`0` mã gốc plaintext).
4. **Wave 2.3 — Nút báo lỗi đơn `rp:`/`rpr:` & Nhắc khi có hàng lại `w:on`/`w:off` (`seller_telegram_bot_service.ts`, `codes.ts`, `SellerTelegramBotManager.tsx`)**:
   - Đơn đã giao trong hạn bảo hành (`warranty_hours`, mặc định `24h`, kiểm tra chặt ở cả bước 1 `rp:` lẫn bước 2 `rpr:` — vá P1-2) hiển thị nút `🛠️ Báo lỗi / Hỗ trợ đơn` → chọn lý do → cập nhật nguyên tử `REPORTED` trên cả `seller_orders` & `seller_codes`, gọi `checkAndFreezeBatchIfHighErrorRate`, và báo ngay về `owner_notify_chat_id`.
   - Hàng số `BOT_CHAT_DIRECT` hết kho hiển thị nút `🔔 Báo tôi khi có hàng` (`tối đa 10`/khách/shop); khi chủ shop nạp hàng qua `/stock` hoặc Seller Portal `POST /api/seller/products/[id]/codes`, `notifySellerTelegramRestockWatchers()` truy vấn chuẩn `status IN ('APPROVED', 'ACTIVE') AND COALESCE(is_paused, 0) = 0` (vá P1-1), giành quyền nguyên tử `ACTIVE → NOTIFIED` (tối đa 25 khách/đợt, tự hoàn `'ACTIVE'` nếu gặp lỗi mạng tạm thời 429/5xx).

---

## 2. Danh Sách Tệp Đã Tạo / Sửa Đổi (`ebfc818..8fd7b5d` — `33` tệp, `+3,758 / -210` dòng)

- **Backend, Migration & Schema (11 tệp)**:
  - `functions/_worker.ts`, `functions/services/html_security_headers.ts`, `functions/services/seller_telegram_bot_service.ts`, `functions/api/telegram/miniapp-auth.ts` *(mới)*, `functions/api/seller/telegram-bot/index.ts`, `functions/api/seller/telegram-bot/actions.ts`, `functions/api/seller/products/[id]/codes.ts`, `functions/api/admin/wallets/transactions.ts`, `functions/migrations/0081_seller_telegram_bot_wave2.sql` *(mới)*, `schema/d1_prod_schema.sql`, `public/_headers`.
- **Frontend & i18n (15 tệp)**:
  - `index.html`, `src/App.tsx`, `src/context/LanguageContext.tsx`, `src/components/FloatingAnnouncement.tsx`, `src/components/NewsView.tsx`, `src/components/mall/UniversalMallView.tsx`, `src/components/seller/PublicStoreView.tsx`, `src/components/seller/SellerTelegramBotManager.tsx`, `src/utils/newsImageUtils.tsx`, `src/utils/telegramMiniApp.ts` *(mới)*, `src/admin/modules/DashboardModule.tsx`, `src/admin/modules/WalletModule.tsx`, `src/admin/services/adminDataService.ts`, `src/locales/vi.json`, `src/locales/en.json`.
- **Scripts & Kiểm Thử (7 tệp)**:
  - `package.json`, `scripts/verify-and-apply-d1-migrations.mjs`, `scripts/extract-release-metrics.mjs`, `scripts/tests/test_post_dc76f1f_8_fixes.ts`, `scripts/tests/test_post_210a396_and_tg_wave2.ts` *(mới — Suite #59)*, `scripts/tests/cdp_verify_post_210a396.mjs` *(mới)*, `scripts/tests/e2e_live_seller_telegram_bot.mjs` *(mới)*.

---

## 3. Kiểm Thử & Phản Biện Đã Chạy

1. **Phản biện ngữ cảnh lạnh độc lập (Cold-Context Adversarial Review — [`docs/cold_review_8fd7b5d.md`](cold_review_8fd7b5d.md))**:
   - Vòng 1 (`ebfc818..6362e31`): bắt và vá sạch **1 P0 (`P0-1`), 3 P1 (`P1-1..P1-3`), 8 P2 (`P2-1..P2-8`), 6 LOW (`LOW-1..LOW-6`)**.
   - Vòng 2 (`6362e31..7cef911`): bắt thêm `NEW-P1-1` (redirect `/en/ban-hang*`/`/en/seller-center*`), `NEW-P2-1` (loại trừ đuôi file tĩnh dưới `/en/*`), `LOW-4` (`admin-code-game-shop`), `NEW-LOW-1..3`.
   - Vòng 3 (`c1a6a8b`) + Phụ lục (`9fe891b`): **`PASS` (`0` P0, `0` P1, `0` P2, `0` LOW)**.
2. **8-Gate Clean-Worktree Build-Once trên `8fd7b5d`** ([`docs/release_verification_summary.json`](release_verification_summary.json), [`docs/release_metrics_8fd7b5d.json`](release_metrics_8fd7b5d.json)):
   - `tscPass1` (`tsconfig.homepage.json`), `tscPass2` (`tsconfig.json` + Per-File Diff-Zero Auto-Ratchet), `check:rule10`, `check:i18n`, `check:lean`, `npm test` (`59` suite gồm Suite `#48`, `#57`, `#58`, `#59`), `test:cart-risk-browser`, `utf8LogGuard`.
3. **Triển khai Dual-Pages & Migration D1 `0081`** ([`docs/deploy_all_8fd7b5d.log`](deploy_all_8fd7b5d.log)):
   - Áp remote D1 `verify-and-apply-d1-migrations.mjs --remote` + tải gói `dist/` đã xác minh manifest lên `universal-mall-shop` và `admin-universal-mall`.
4. **Hậu kiểm Live Production**:
   - `scripts/verify-pages-release.mjs 8fd7b5d` ([`docs/verify_pages_release_8fd7b5d.log`](verify_pages_release_8fd7b5d.log)).
   - Live Headless Chromium CDP (`scripts/tests/cdp_verify_post_210a396.mjs`) trên `https://universal-mall-shop.pages.dev` & `https://admin-universal-mall.pages.dev` ([`docs/cdp_verify_8fd7b5d.log`](cdp_verify_8fd7b5d.log)).
   - Live Read-Only Browser QA (`1366×768` & Mobile `390×844`) trên cả 2 miền ([`docs/browser_qa_8fd7b5d.log`](browser_qa_8fd7b5d.log) + WebP [`live_8fd7b5d_admin_seller_bots.webp`](visual_evidence/post_210a396_wave2_08_12/live_8fd7b5d_admin_seller_bots.webp)).

---

## 4. Kết Quả Thực Tế (Trích Xuất Tự Động Từ JSON & Log UTF-8)

| Hạng mục kiểm chứng | Kết quả thực tế (`8fd7b5d`) | Tệp bằng chứng |
| :--- | :--- | :--- |
| **8-Gate Clean-Worktree** | **`8/8` PASS** (`0` failed, `0` skipped, `dirtyFiles=0`, `cleanWorktree=true`) | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 / Pass 2** | `tscPass1=0`; **`tscPass2=1,581 <= 1,581`** (`delta=-20` vs `1,601`, `51` TS files checked, **`perFileDiffZeroPassed=true`**, `0` regressions) | [`docs/release_metrics_8fd7b5d.json`](release_metrics_8fd7b5d.json) |
| **Regression Suites (`npm test`)** | **`59/59` PASS** (`270` `✅` + `22` `✓` = **`292` pass markers**, **`0` failed**) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **Rule 10 & i18n** | `check:rule10` = **`0` rò rỉ**; `check:i18n` = **`77/77` tệp sạch** (`5,183 / 5,183` khóa VI/EN đối xứng) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/i18n_check.log`](i18n_check.log) |
| **Lean Budgets & Exact Parity** | **`leanMatchesDeployExact=true`** (`AdminApp-MjotiWoj.js = 251,582 B / 245.69 KiB < 600 KiB`, dư `354.31 KiB`; `_worker.js = 7,764,570 B / 7.40 MiB`; `dist = 2,581 files / 75,145,970 B / 71.66 MiB`; SHA-256 & manifest digest `4ae36efdbec46e26...` khớp tuyệt đối) | [`docs/release_metrics_8fd7b5d.json`](release_metrics_8fd7b5d.json) |
| **D1 Migration `0081` & Deploy** | `D1_MIGRATE_VERIFY_EXIT=0` (**`schema_migrations total=81`**, `has_0081=true`, `seller_tg_wave2_tables=2/2`, `stc_rate_cols=true`); `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true`, Shop `a7ef11aa` (`110` files), Admin `a2fe4fbc` (`110` files), `DEPLOY_ALL_EXIT=0` | [`docs/deploy_all_8fd7b5d.log`](deploy_all_8fd7b5d.log) |
| **Live Production Verify** | `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=8fd7b5d` cả 2 miền, `shop_d1_ms: 7–8 ms`, `admin_d1_ms: 8–10 ms`, Queue worker `/health` `200`) | [`docs/verify_pages_release_8fd7b5d.log`](verify_pages_release_8fd7b5d.log) |
| **Live Chromium CDP** | `CDP_VERIFY_POST_210A396_PASS=1`: `/en/` & `/en/news` SSR `lang=en` + `notranslate` + CSP không `'unsafe-eval'`/`my.sepay.vn`, 3 thumbnail tin nạp sạch (`253` bài thống nhất), `/en/` → `/en/news` → Back → bấm lại English → reload giữ 100% EN, `/gian-hang/anhlinh` click #1 mở `SimilarProductsModal`, `0` lỗi CSP/runtime | [`docs/cdp_verify_8fd7b5d.log`](cdp_verify_8fd7b5d.log) |
| **Live Browser QA (Host-Verified)** | `BROWSER_QA_EXIT=0`: `/` VI (`"Hiển thị 3 bài mới nhất trên 253 bài"`), `/en/` & `/en/news` (`"Showing 1 - 6 of 252 articles • Page 1 / 42"`, Back + Reload giữ EN), `/gian-hang/anhlinh` Desktop `1366×768` & Mobile `390×844` (`overflowPx=0`, click #1 mở `SimilarProductsModal`), Admin `#/dashboard` (`80.000 Core`), `#/wallet` (`80.000 Core`, `0` banner lỗi), `#/seller-telegram-bots` (`200 OK`, `overflowPx=0`), `0` console/CSP errors | [`docs/browser_qa_8fd7b5d.log`](browser_qa_8fd7b5d.log) |

---

## 5. Danh Sách Commit ID

1. `5514ea3` — `fix(post-210a396): EN SSR+notranslate locale lock, unified news count/pagination/thumbs, PublicStore Find Similar, Bot LOWs, SePay error badge & exact-metrics guard (§1-§7)`
2. `6362e31` — `feat(telegram-bot-wave2): Mini App initData auth, owner /stock import, order report and restock watch, migration 0081, Suite 59, CDP verifier`
3. `7cef911` — `fix(security-hardening): resolve all cold-review P0/P1/P2/LOW findings across Mini App auth, /stock AUTO_VAULT guard, restock APPROVED query, rpr warranty, atomic rate-limit and EN SSR`
4. `c1a6a8b` — `fix(cold-review-r2): exclude /en/ban-hang, /en/seller-center and static extensions from dynamic shell, align admin hosts, clear owner sessions on DELETE, harden popstate and fallback altText`
5. `9fe891b` — `fix(i18n-guard): scope notranslate guard strictly to /en/* SSR and EN runtime to preserve Suite 48 I1.1 zero-global-notranslate invariant`
6. **`8fd7b5d`** *(SHA phát hành sản xuất)* — `test(suite59): normalize CRLF in readRepo helper for Windows clean-worktree portability`

---

## 6. Lệnh Khôi Phục An Toàn (`Rollback`)

- **Hoàn tác mã nguồn không phá hủy lịch sử (`git revert`)**:
  ```bash
  git revert --no-commit 5514ea3^..a2319da
  git commit -m "revert(post-210a396-wave2): rollback 5514ea3..a2319da to pre-release state ebfc818"
  ```
- **Triển khai lại bản đã hoàn tác (không cần xóa bảng Migration `0081` — các cột/bảng mới hoàn toàn additive & tương thích ngược với code cũ)**:
  ```bash
  node scripts/run-release-verification.mjs --clean-worktree --export-dist dist --manifest-out .verified-dist-manifest.json
  node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json --log-file docs/deploy_all_rollback.log
  ```

---

## 7. Phụ Lục Đợt Hoàn Thiện Sau Hậu Kiểm `8fd7b5d` → `a2319da` (`0adf7b4` → `a2319da`)

- **4 hạng mục hoàn thiện đã triển khai & xác minh live**:
  1. **Rate Limit IP nguyên tử cho `POST /api/telegram/miniapp-auth`** (`functions/api/telegram/miniapp-auth.ts`, `functions/api/auth/login.ts`): Bổ sung chốt `30` lượt / `60` giây theo IP (`CF-Connecting-IP`) dùng 1 câu SQL `INSERT ... ON CONFLICT DO UPDATE ... RETURNING` trên `ip_rate_limits` (`action_type='TG_MINIAPP_AUTH'`) lưu mốc **mili-giây** khớp `login.ts`/`reset-password.ts`, chạy trước truy vấn `sellers`/`seller_telegram_bots`/giải mã AES, trả `429 RATE_LIMITED` + `Retry-After` (`Access-Control-Expose-Headers: Retry-After`), fail-closed `503 RATE_LIMIT_UNAVAILABLE` khi D1 lỗi; đồng thời khoanh vùng câu dọn `login.ts:133` chỉ xóa `WHERE action_type = 'LOGIN'` để không xóa nhầm action khác (vá phát hiện **P1-1 Cold Review**).
  2. **Làm rõ nhãn phân trang `/news` & `/en/news`** (`NewsView.tsx`, `vi.json`, `en.json` — `5,184 / 5,184` khóa): Khi có Hero Banner (`1` bài mới nhất), hiển thị `"Hiển thị 1 - 6 trên 252 bài tiếp theo (tổng 253 bài gồm bài nổi bật)"` / `"Showing 1 - 6 of 252 more articles (253 total with featured)"`.
  3. **Hiển thị luôn SePay trên chip Ví đầu trang Dashboard** (`DashboardModule.tsx:299`): Đổi điều kiện sang `sepayVnd !== null` để chip `[data-testid="dashboard-deposits-alltime-chip"]` luôn hiển thị rõ `"Nạp ví (lũy kế): 80.000 Core · SePay: 0 ₫"` kể cả khi SePay bằng `0 ₫` (vẫn hiện màu vàng `· SePay: — (lỗi đối soát)` khi lỗi SQL thật).
  4. **Chuẩn hóa tên biến môi trường `TEST_*` cho script E2E `@BotFather`** (khớp 100% `scripts/tests/e2e_live_seller_telegram_bot.mjs:23-30`).
- **Bằng chứng xác minh `a2319da`**:
  - Cold Review 2 vòng (`PASS: 0 P0 / 0 P1 / 0 P2 / 0 LOW`): [`docs/cold_review_a2319da.md`](cold_review_a2319da.md)
  - 8-Gate Clean-Worktree (`8/8` PASS, `59/59` suite, `292` pass markers, `tscPass2=1,581/1,581`, **`leanMatchesDeployExact=true`**, `AdminApp-1CTfyHmG.js=251,582 B`, `_worker.js=7,767,905 B`, `dist=2,581 files / 75,149,698 B`): [`docs/release_metrics_a2319da.json`](release_metrics_a2319da.json)
  - Dual-Pages Deploy (`DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true`, D1 `81/81`, Shop `9a84026a`, Admin `54b73038`) & Live Verify (`X-Build-Id=a2319da`, `shop_d1_ms: 8–10 ms`, `admin_d1_ms: 7–9 ms`): [`docs/deploy_all_a2319da.log`](deploy_all_a2319da.log), [`docs/verify_pages_release_a2319da.log`](verify_pages_release_a2319da.log)
  - Live CDP (`CDP_VERIFY_POST_210A396_PASS=1`) & Live Browser QA (`BROWSER_QA_EXIT=0`, `0` console errors, `0px` overflow, xác nhận sống `"Showing 1 - 6 of 252 more articles (253 total with featured)"`, bản VI tương ứng, và chip `"Nạp ví (lũy kế): 80.000 Core · SePay: 0 ₫"`): [`docs/cdp_verify_a2319da.log`](cdp_verify_a2319da.log), [`docs/browser_qa_a2319da.log`](browser_qa_a2319da.log), [`live_a2319da_dashboard_sepay_chip.webp`](visual_evidence/post_210a396_wave2_08_12/live_a2319da_dashboard_sepay_chip.webp) (`41.47 KiB`).
