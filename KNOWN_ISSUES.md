# KNOWN_ISSUES.md — Danh Mục Lỗi Đã Biết, Bẫy Cần Tránh & Quy Trình Kiểm Thử

> **CẢNH BÁO BẮT BUỘC DÀNH CHO AI AGENT VÀ DEVELOPER**:
> Trước khi thực hiện bất kỳ thao tác sửa đổi nào:
> 1. **BẮT BUỘC ĐỌC** danh mục lỗi dưới đây để không bao giờ lặp lại các cách sửa đã thất bại.
> 2. Nếu vấn đề chưa rõ nguyên nhân: **ĐIỀU TRA & THU THẬP THÔNG TIN TRƯỚC**, tuyệt đối không sửa mò hoặc tự ý viết lại mã nguồn không liên quan.
> 3. Sau khi sửa: Thực hiện đầy đủ các bước trong **Post-flight Checklist** trước khi báo cáo hoàn thành.

---

## 1. DANH MỤC LỖI & CÁC BẪY ĐÃ THẤT BẠI (DO NOT REPEAT)

### ISSUE-393: Hậu Kiểm `a199188` (`387393f`, Mục 555) — Giữ Chờ Khôi Phục Focus Bất Đồng Bộ Ở `ProductReviewsSection`, Rào Vào/Ra `json('...')` Độc Lập Schema Trong `voucher_helper.ts`, Truyền Lỗi Con Trỏ Cron Săn Mã, Kiểm Định Đủ 6 Trường Cấu Hình P2P 3 Tầng, Khóa `wcg_catalog_epoch_v1` + Rào Snapshot Qua Wrangler `--file` & Tên Cột D1 Thật Của Bảng Khuyến Mãi (06/12/2026)
- **Nguyên nhân gốc rễ & Quy chuẩn phòng thủ bắt buộc**:
  1. *Khôi phục focus chạy trước khi khu vực bất đồng bộ tải xong (`Muse M5` — `ProductDetailModal.tsx`, `ProductReviewsSection.tsx`, `authReturnContext.ts`)*: `[data-auth-trigger="reviews"]` chỉ được gắn vào DOM sau khi `fetch('/api/products/:id/reviews')` hoàn tất (`reviewsLoadState !== 'loading'`). Nếu `getProductRestoreFocusSelectors('reviews', outcome)` giữ `desktop-buy`/`mobile-buy` làm dự phòng, focus sẽ rơi ngay về nút Mua lúc đang hiện skeleton. **Quy chuẩn bắt buộc**: Gỡ `desktop-buy`/`mobile-buy` khỏi danh sách chọn của `'reviews'`, báo trạng thái `'loading' | 'ready' | 'error'` từ `ProductReviewsSection` (kèm `AbortController` theo `productId`, nút `[data-auth-trigger="reviews-retry"]` và tiêu đề `[data-auth-trigger="reviews-heading"]` `tabIndex={-1}`), giữ chờ khôi phục focus theo `productId + nonce` cho tới khi rời `'loading'`, và dừng can thiệp nếu người dùng đã nhấn `Tab` hoặc bấm chuột trong lúc chờ.
  2. *`SET status = CASE ... ELSE NULL END` phụ thuộc gián tiếp `NOT NULL` & đọc xác minh hậu commit gây lỗi giả (`A2` — `voucher_helper.ts`)*: Trên bảng SQLite/D1 có cột cho phép `NULL` hoặc bản nâng cấp thiếu `NOT NULL`, `ELSE NULL` sẽ ghi đè `status = NULL` thay vì hoàn tác giao dịch; đồng thời đọc kiểm tra ngoài `db.batch()` sẽ báo lỗi giả nếu một worker khác chuyển trạng thái hợp lệ ngay sau commit. **Quy chuẩn bắt buộc**: Đặt cặp câu lệnh rào vào & ra `SELECT CASE WHEN (...) THEN 1 ELSE json('{"bad_invariant') END` ngay ở đầu và cuối cùng một `db.batch()` cho mọi nhánh tham số, tuyệt đối không gán `status = NULL` làm cơ chế hủy giao dịch.
  3. *`.catch(() => {})` nuốt lỗi đọc/lưu con trỏ Cron `digital_watch_cron_cursor_v1` (`A8` — `digital_watch_service.ts`)*: Phải tách bạch dòng chưa khởi tạo (`row === null` → `{ ok: true, cursor: '' }`) với lỗi đọc hoặc JSON hỏng (`WATCH_CURSOR_READ_FAILED` / `WATCH_CURSOR_CORRUPT` → trả `ok: false` trước khi quét), và nếu lưu con trỏ cuối vòng thất bại (`WATCH_CURSOR_SAVE_FAILED`) phải đánh dấu pha Cron `ok: false` trong khi vẫn giữ nguyên số `notified` đã commit.
  4. *Ép kiểu `Boolean("false") === true` & kiểm thiếu trường trong cấu hình P2P (`K7`, `A5` — `peer_trade_service.ts`, `peer-market/[[path]].ts`, `peerMarketAdminState.ts`)*: Luôn tách `UNINITIALIZED` vs `CORRUPT_DATA` vs `READ_ERROR`; luồng công khai fail-closed khi dữ liệu hỏng/lỗi đọc, Admin `GET /config` trả `500` để khóa nút Lưu trên UI, Admin `POST/PUT/PATCH /config` kiểm nghiêm ngặt kiểu và biên trên từng trường gửi lên (`400`, `0` ghi D1 khi vi phạm) mà vẫn giữ hợp đồng partial patch cho trường không gửi, còn `validatePeerConfigResponse` phía UI kiểm đủ cả 6 trường. Khi đổi hàm đọc D1 trong `functions/`, luôn kiểm tra import thừa (`TS6133` `getSettingD1`) để giữ cổng `tscPass2 <= 1601`.
  5. *Khóa epoch sai tên & thiếu rào `wcg_admin_store_products_v4` trong script `K2` (`A1` — `update-real-products-descriptions.mjs`)*: `cache_service.ts` đọc `wcg_catalog_epoch_v1` (KHÔNG phải `catalog_epoch`). Script cập nhật mô tả PHẢI chạy tệp `.sql` qua `wrangler d1 execute --file` (đã kiểm chứng thực nghiệm hoàn tác nguyên tử 100% trên Miniflare/workerd khi câu `SELECT CASE ... ELSE json('...')` cuối tệp nổ lỗi), kiểm tra sự tồn tại của từng ID trong `wcg_admin_store_products_v4`, và tách Mốc 1 (mô tả đã đổi) với Mốc 2 (`exit 3` + `--retry-cache` khi làm mới cache HTTP hậu commit gặp lỗi mạng).
  6. *Tên cột thật trên D1 của nhóm bảng khuyến mãi/chiến dịch & hành vi lưu ngôn ngữ `localStorage` trên `/store` (`K3`, `A6`)*: Trên D1 `47webdanganh`, `seller_vouchers` dùng `target_product_ids_json` (không phải `applicable_product_ids_json`), `digital_bundle_campaigns` dùng `discount_type` + `discount_value` (không phải `bundle_price_core`), `sponsored_campaigns` dùng `zone_id` + `purchase_mode` + `daily_rate_core` + `total_paid_core`, `wallet_transactions` dùng `member_id` (không phải `user_id`), và `sellers` lưu trạng thái trước tạm khóa ở cột `suspended_from_status`. Khi kiểm thử CDP chuyển từ `/en/store` về tiếng Việt trong cùng phiên trình duyệt, phải điều hướng tới `/vi/store` (vì `/store` không tiền tố sẽ ưu tiên ngôn ngữ `'en'` đã lưu trong `localStorage`).

### ISSUE-392: Hậu Kiểm `4b4e86c` (`a199188`, Mục 554) — Fail-Closed Thiếu Bảng Voucher, Phân Loại 3 Hướng Lỗi Đọc Săn Mã, Bảo Toàn Focus/Gói Qua `AuthModal`, Huy Hiệu Tin Cậy Từ Máy Chủ (Gồm Cả `/api/sync-lite` & Giỏ Cũ), Khóa Nút Lưu `PeerMarketModule`, Manifest SHA-256 Toàn Gói & Quoting Đường Dẫn Dấu Cách Trên Windows (06/12/2026)
- **Nguyên nhân gốc rễ & Quy chuẩn phòng thủ bắt buộc**:
  1. *Nuốt lỗi `/no such table/i` trong `releasePlatformVoucherAtomic` (`Muse #3`)*: Không được coi lỗi thiếu bảng `vouchers`/`voucher_redemptions` là đã nhả thành công. Mọi lỗi truy vấn bảng voucher PHẢI fail-closed (`{ ok: false, released: false, error }`), giữ nguyên attempt ở trạng thái có thể thử lại (không đóng dấu `voucher_released_at` / `COMPENSATED`).
  2. *`.catch(() => null)` gộp lỗi đọc D1 với quy tắc bị xóa trong `digital_watch_service.ts` (`Muse #4`)*: Sau khi `db.batch()` lỗi, truy vấn xác minh PHẢI bọc `try/catch` tách bạch 3 trạng thái: (a) đã chuyển khớp, (b) thực sự bị xóa (`curRule === null`), (c) lỗi đọc D1 (`verifyReadFailed`) hoặc vẫn chưa khớp → bắt buộc đặt `sawFailure = true`, tăng `failedNotifications`, và giữ con trỏ Cron tại `lastCleanRuleId` để không bỏ đói quy tắc gặp lỗi tạm thời.
  3. *Bẫy Hooks dưới `return null` trong `ProductDetailModal.tsx` & mất focus/gói khi đóng `AuthModal` (`Muse #5`)*: Mọi `useMemo`/`useEffect` khôi phục focus sau `isRiskChecking` PHẢI đặt phía trên `if (!product || !selectedPackage) return null;` (khóa kiểm tự động bởi `test:post-2460494-ui-polish`). Mọi luồng mở `AuthModal` từ `ProductDetailModal` dùng bộ điều khiển tiêu thụ 1 lần `createAuthReturnController` + `onClose('cancel' | 'success')`, giữ đúng 1 `<dialog>` mở và trả focus về nút kích hoạt nhìn thấy (`desktop-buy`/`mobile-buy`/`reviews`), đồng thời xóa ngữ cảnh nếu người dùng mở đăng nhập độc lập từ thanh đầu trang.
  4. *Huy hiệu `Mall` suy diễn từ `seller_slug` / fallback giỏ cũ & `/api/sync-lite` làm rớt trường trust (`Muse #6`)*: Tuyệt đối cấm suy diễn `Mall` từ `seller_slug`, `isPhysical` hay `sellerId = 'seller_universal_mall'` mặc định của giỏ cũ. Cả 5 đường dữ liệu công khai (`/api/products`, `/api/products/[id]`, `/api/stores/[slug]/products`, `/api/search`, **`/api/sync-lite`**) PHẢI truyền đủ `seller_status`, `seller_verified`, `is_official` từ join thật `seller_products ↔ sellers`. Giỏ hàng đối soát chủ sở hữu thật theo `productId` vào metadata trust mà không đổi `item.sellerId` dùng cho gom nhóm thanh toán. Trong `CartDrawerModal.tsx`, nhớ destructure `language` từ `useLanguage()` trước khi gọi `resolveCartStoreTrustBadge`.
  5. *`PeerMarketModule` mở nút Lưu khi API lỗi/đang tải (`Koda #7`)*: Luôn tách 3 trạng thái độc lập (`configSlice`, `sellersSlice`, `reportsSlice`), xác thực schema phản hồi, khóa nút Lưu cả ở DOM lẫn đầu `handleSaveConfig()` cho tới khi CẢ `config` và `pilot-sellers` đều `ready`, đồng thời cô lập lỗi `reports` riêng trong bảng báo cáo.
  6. *Đường dẫn `dist` có dấu cách trên Windows + early `return` bỏ qua `process.exit` trong `deploy-all.mjs` & Build-Once Manifest (`Koda #1, #5, #6`)*: Khi chạy `wrangler pages deploy` qua `cmd.exe /d /s /c`, luôn truyền đường dẫn tương đối không dấu cách (`dist`). Trong hàm có `try { return; } finally { ... }`, bắt buộc gán `process.exitCode = exitCode` trong khối `finally` để early `return` không trả về exit code `0` khi manifest lỗi. Luôn triển khai đúng gói `dist/` đã kiểm định với `--use-verified-dist dist --manifest .verified-dist-manifest.json` (manifest đặt NGOÀI `dist/`), khóa `tscPass2 <= 1601`, và trích xuất số liệu báo cáo máy móc qua `scripts/extract-release-metrics.mjs` thay vì gõ tay.

### ISSUE-391: Hậu Kiểm `84465ed` (`4b4e86c`, Mục 553) — Cấm Tách `DELETE voucher_redemptions` Khỏi `UPDATE vouchers.usage_count`, Khóa Rào `max_uses_per_buyer` Trong `db.batch()`, Chống Bỏ Đói Săn Mã Bằng Con Trỏ Quay Vòng + Batch Thông Báo Nguyên Tử, Menu Popover Top Layer, Cache Dashboard & Chốt Chặn Log UTF-8 (05/12/2026)
- **Nguyên nhân gốc rễ & Quy chuẩn phòng thủ bắt buộc**:
  1. *Tách `DELETE voucher_redemptions` trước `UPDATE vouchers.usage_count` gây split-brain không thể phục hồi & đóng sớm `COMPENSATED` khi nhả voucher lỗi (`M1`)*: Luôn dùng hàm dùng chung `releasePlatformVoucherAtomic()` (`functions/services/voucher_helper.ts`) chạy **1 `db.batch()` duy nhất**: kiểm rào `NOT NULL` ownership/status/tồn tại `vouchers` + chống TOCTOU, **giảm `vouchers.usage_count` theo `COUNT(1)` thực TRƯỚC rồi mới `DELETE voucher_redemptions`** trong cùng giao dịch, và chỉ chốt `COMPENSATED` + `PENDING_PAYMENT` khi cả batch thành công. Nếu thất bại, bắt buộc giữ attempt ở `LOCKED`/`COMPENSATING` với hạn lease mở cho Reaper thử lại (bảo toàn `compensated_at` & `alreadyRedeemed`).
  2. *Workflow Cron dùng `?.ok !== false` bỏ lọt pha thiếu & thiếu pha 5 `digital_watch_sweep` (`M2`)*: Trong `.github/workflows/billing-sweep-cron.yml`, phải kiểm tường minh đủ 5 pha bắt buộc (`typeof p.ok === 'boolean'`), phân biệt `skipped: true` với `missing`, và fail job khi thiếu pha hoặc HTTP != `200`.
  3. *Kiểm `max_uses_per_buyer` chỉ lúc tạo báo giá bị lách bởi nhiều báo giá `OPEN` song song (`M3`)*: Ràng buộc `(SELECT COUNT(1) ... CONVERTED) < COALESCE(c.max_uses_per_buyer, 5)` cùng `buyer_member_id`, `campaign_id`, `version`, `[starts_at, ends_at]`, `total_quota` phải nằm trực tiếp trong `CASE ... ELSE NULL END` của lệnh `UPDATE digital_bundle_quotes` bên trong `db.batch()` của `multi.ts`, rollback giữ mã và trả `409 BUNDLE_BUYER_LIMIT_REACHED` song ngữ VI/EN.
  4. *Quét Săn mã theo `last_notified_at`/`updated_at` bỏ đói nhóm sau & tách `UPDATE` khỏi `INSERT` thông báo làm mất cảnh báo (`M4`, `M5`)*: Cron Săn mã PHẢI gọi `evaluateDigitalWatchRules(db, { useCronCursor: true })` (không truyền cứng `limit: 50` đè `batch_limit` Admin), tiến bằng con trỏ `digital_watch_cron_cursor_v1` theo `r.id ASC` có quay vòng (tách biệt với hook sự kiện), và gộp CAS `digital_watch_rules` + `INSERT INTO digital_watch_notifications` vào **1 `db.batch()` nguyên tử** khi `notify_in_app = 1`.
  5. *Menu dropdown `z-50` nằm dưới sticky header `z-[70]` ở khung hẹp `668×519` (`M6`) & `DashboardModule` nháy số `2503` / đè giá trị `0` (`M7`)*: Nâng `LanguageSelector` lên `popover="auto"` (Top Layer) kèm `@supports (position-area: block-end)` + fallback tọa độ `position: fixed` trong sự kiện `toggle` (và đặt `focusgroup="menu nomemory"` trực tiếp lên container bao các `<button>`). Trong `DashboardModule`, tái sử dụng `adminDataService.getCachedServerDashboardStats()` khi quay lại module, hiển thị `'...'` ở lần tải đầu khi đang đồng bộ, và luôn dùng `Number.isFinite(...)` thay vì `> 0` để bảo toàn giá trị `0` hợp lệ từ máy chủ.
  6. *Toán tử `>` của Windows PowerShell 5.1 tạo log UTF-16LE phá hỏng `grep` RC-2 (`K1`) & timeout CDP `8000ms` flake tải lạnh Vite*: Tuyệt đối không dùng PowerShell `>` ghi log vào `docs/`; luôn chạy `node scripts/deploy-all.mjs --log-file docs/deploy_all_<sha>.log` hoặc `fs.writeFileSync(..., 'utf8')` và khóa bằng `npm run check:utf8-logs` (`scripts/check-docs-logs-utf8.mjs`). Giữ timeout mỗi lệnh CDP của `test_cart_risk_browser.mjs` ở `25000ms` cho detached worktree lạnh.

### ISSUE-390: Đồng Bộ Giao Diện Top Layer `<dialog>` & Làm Mới Cổng Quản Trị (`e698a7a`) — Bẫy Token Nền Tối Toàn Cục `bg-card` Ở Admin Light Mode, Fallback `"Standard processing"` Trong `productPackageUtils`, `ipv4first` Cho Fetch Windows & Ngưỡng Cold-Start Vite `test_cart_risk_browser.mjs` (05/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 552)**:
  1. *Biến CSS `--card`/`--background` trong `src/index.css` đang định nghĩa mặc định cho giao diện tối storefront*: Khi dùng `bg-card`/`bg-background`/`text-foreground` cho module Admin mới (`SellerMarketplaceConfigPanel.tsx`), chế độ **Admin Light Mode** sẽ bị giữ nền xanh đen tương phản xấu dù Sidebar & Topbar đã chuyển sáng. **Quy chuẩn bắt buộc**: Toàn bộ component và module Admin PHẢI dùng cặp lớp Tailwind tường minh `bg-white dark:bg-slate-900`, `bg-slate-50 dark:bg-slate-950`, `border-slate-200 dark:border-slate-800`, `text-slate-900 dark:text-white`, `text-slate-500 dark:text-slate-400`.
  2. *Ghi đè nhãn mặc định `"Standard processing"` / `"Xử lý tiêu chuẩn"` ở tầng hiển thị gói*: `productPackageUtils.ts:112` tự gán `note: pkgText('standardProcessing')` cho sản phẩm chưa có ghi chú riêng, khiến thẻ gói hàng số `AUTO_VAULT` từng hiển thị cùng lúc `"Instant (automated)"` ở đầu hộp thoại và `"Standard processing"` trong hộp chọn biến thể. Trong `ProductDetailModal.tsx`, mọi `pkg.note` rỗng hoặc trùng chuỗi mặc định tiêu chuẩn phải chuẩn hóa sang `pickPolicyText(productPolicy.fulfillment.badge, language)`.
  3. *Native `<dialog>` Top Layer + Toast Popover API (`AccessibleModalShell.tsx` + `Toast.tsx`)*: Khi chuyển modal sang `<dialog>` + `showModal()`, tuyệt đối không đặt `display: flex` trực tiếp lên thẻ `<dialog>` (phải giới hạn ở `.accessible-modal-dialog[open]`), không khóa cuộn bằng `position: fixed` trên `body` (dùng `dialog:modal { overscroll-behavior: contain; }`), dùng fallback `pointerdown`/`pointerup` + `getBoundingClientRect()` cho Safari light-dismiss, và đưa `ToastContainer` lên `popover="manual"` tái gọi `showPopover()` mỗi khi sự kiện `pine_top_layer_modal_change` bắn ra để toast không bị che dưới Top Layer.
  4. *IPv6 Happy Eyeballs & Cold-Start Vite trên Windows*: Script Node.js gọi nhiều endpoint Cloudflare Pages song song trên Windows có thể bị treo `fetch` nếu DNS ưu tiên IPv6 — luôn gọi `dns.setDefaultResultOrder('ipv4first')` kèm `AbortSignal.timeout(...)` (`scripts/audit-public-test-artifacts.mjs`). Trong `scripts/tests/test_cart_risk_browser.mjs`, đặt `waitFor` ở `40000 ms` để chịu tải lạnh Vite trong detached worktree `clean-worktree`.

### ISSUE-389: Hậu Kiểm Phòng Thủ `fb59add` & Ra Mắt Trung Tâm Công Tắc 7 Tính Năng Hàng Số (`84465ed`) — Hợp Đồng Lease `lease_owner_token` Đồng Bộ Giữa Reaper & `pay-core.ts`, Bảng Audit Thật Là `security_logs` (Không Có `admin_audit_logs` Trên D1 Live), Cột Thực `seller_products.name/cover_url/APPROVED` + `shop_risk_assessments.risk_tier`, & Thứ Tự `ALTER TABLE` Migration `0079` Trên D1 Mới (05/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 551)**:
  1. *Bảng audit thật trên Cloudflare D1 live (`47webdanganh`) là `security_logs` (KHÔNG tồn tại bảng `admin_audit_logs`)*: Các lời ghi vào `admin_audit_logs` trong `pay_core_reaper_service.ts` và `sponsored_slots_service.ts` trước đây bị trượt lặng lẽ trên production. **Quy chuẩn bắt buộc**: Mọi nhật ký vận hành/bảo mật mới (Pay-Core Reaper, Digital Features toggle & catalog moderation, ROAS sync error, Scam Risk forfeit fallback) PHẢI ghi trực tiếp vào `security_logs` (chỉ fallback `admin_audit_logs` trong mock unit test tối giản).
  2. *Hợp đồng quyền sở hữu lease `lease_owner_token` & `voucher_released_at` giữa `pay_core_reaper_service.ts` và `pay-core.ts`*: Cả Reaper lẫn retry `pay-core.ts` PHẢI chiếm quyền nguyên tử qua CAS `WHERE id = ? AND status = ? AND lease_expires_at = ? AND lease_expires_at <= ?` + gắn `lease_owner_token` ngẫu nhiên, đặt rào `NOT NULL` kiểm tra `lease_owner_token = ?` bên trong mọi `db.batch()`, tách nhả voucher bền vững (`voucher_released_at`) để retry không hoàn tiền 2 lần, và KHÔNG BAO GIỜ ghi đè trạng thái kết thúc `SETTLED`/`COMPENSATED`.
  3. *Tên cột & bảng thực tế trên D1 production cho các dịch vụ hàng số (`digital_offer_service`, `digital_watch_service`, `digital_bundle_service`)*: Bảng `seller_products` dùng `name`, `cover_url`, `status IN ('APPROVED', 'ACTIVE')`, `COALESCE(is_paused, 0) = 0`; bảng `sellers` dùng `reputation_score`, `status IN ('ACTIVE', 'TRIAL')`, `COALESCE(is_vacation, 0) = 0`; mức rủi ro gian hàng nằm trong bảng riêng `shop_risk_assessments.risk_tier` (KHÔNG phải cột `sellers.scam_risk_level`); kho mã thật bắt buộc lọc `seller_codes.status = 'IN_STOCK' AND deleted_at IS NULL`.
  4. *Thứ tự `ALTER TABLE` trong `scripts/verify-and-apply-d1-migrations.mjs` cho D1 mới khởi tạo*: Khi chạy trên D1 cục bộ mới tinh (`test:pr2-d1-ci`), `seller_core_payment_attempts` chưa tồn tại lúc đầu phiên (`corePayAttemptCols.size === 0`) mà chỉ được tạo ở câu `0076` ngay phía trên trong cùng `statementsToApply`. Do đó điều kiện `if (!corePayAttemptCols.has('lease_owner_token'))` KHÔNG được gác `corePayAttemptCols.size > 0`, bảo đảm cả D1 mới lẫn D1 live đều có đủ `attempt_lease_owner=true` (`79/79`).
  5. *Ngân sách `AdminApp < 600 KB` & kiểm tra chuỗi `isEn ?` của `check-hardcoded-i18n.cjs`*: Nhờ lazy-load hoàn toàn `DigitalFeaturesModule.tsx` (`React.lazy`) và tái sử dụng icon `SlidersHorizontal` đã có sẵn trong `AdminSidebar.tsx`, `AdminApp` chỉ ở mức `591.30 KB < 600 KB` (`docs/deploy_all_84465ed.log`). Trong các tệp UI dùng `t()`, dùng helper `pickLocaleText(en, vi)` thay cho toán tử 3 ngôi `isEn ? ... : ...` trong JSX để tuân thủ chặt chẽ `check-hardcoded-i18n.cjs` (`73/73` file `0` vi phạm).

### ISSUE-388: Hậu Kiểm `3aa639a` (`d2a027b` → `fb59add`) — Bẫy `e2e_wrangler_trust_visual.mjs` Làm Bẩn `clean-worktree` (`DIRTY_FILES=1`), Bẫy `id` vs `idempotencyId` Trong `recordLedgerTransaction`, `wcg_admin_free_codes_v5` Rỗng Trên Live D1 Khi Đồng Bộ `/api/stats` & Kiểm Tra `useModalEscape` Toàn Bộ Overlay Quản Trị (05/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 550)**:
  1. *`e2e_wrangler_trust_visual.mjs:21` ghi cứng `docs/trust_visual_check.log` vào `process.cwd()`*: Khi `run-release-verification.mjs --clean-worktree` chạy cổng `6/7` (`npm test`) trong temp worktree (`execRoot`), tệp log này làm thay đổi `git status` của worktree từ `0` sang `1` (`DIRTY_FILES=1` trên cả cổng `6/7` & `7/7`), mâu thuẫn với `dirtyFiles=0` ở đầu phiên. **Quy chuẩn bắt buộc**: Luôn đọc đường dẫn log qua biến môi trường `process.env.TRUST_E2E_LOG_PATH` và truyền `path.join(OUT_DOCS_DIR, 'trust_visual_check.log')` từ `run-release-verification.mjs` để giữ `DIRTY_FILES=0` xuyên suốt cả `7/7` cổng.
  2. *`recordLedgerTransaction` nhận `idempotencyId` (KHÔNG phải `id`)*: Khi viết `pay_core_reaper_service.ts` gọi `recordLedgerTransaction`, truyền `id: holdTxId` tạo lỗi `TS2353` và làm mất idempotency của bút toán `HOLD`. Luôn chạy kiểm tra `tsc --noEmit` trên từng tệp mới trước khi commit.
  3. *Đối soát dữ liệu thật trên live D1 (`wcg_admin_free_codes_v5` & SQL `codes` hiện rỗng `0` dòng)*: Kiểm tra live sau deploy `d2a027b` phát hiện `system_settings.wcg_admin_games_v5` chứa `593` game (kèm thuộc tính đếm mã `total_codes_count` tổng `14.370` / `active_codes_count` tổng `12.026`), trong khi `wcg_admin_free_codes_v5` chưa tồn tại và bảng `codes` có `0` dòng. Cần thống nhất logic 3 tầng SSOT cho cả `functions/api/stats.ts` lẫn `functions/api/admin/dashboard/stats.ts` (`wcg_admin_free_codes_v5` → `d1.codes` → `wcg_admin_games_v5.aggregated_counts`) thay vì trả `0` hoặc ghi cứng `469 / 6111`.
  4. *Tài chính tài trợ nguyên tử & Scam-Shield Fail-Closed*: Mọi thao tác trừ tiền (`purchaseFixedSponsoredSlot`, `placeOrRaiseAuctionBid`, `syncOosPauseAndAutoRenew`) và hoàn tiền (`settleDailyAuctions`, `adminReviewCampaign`, `adminCancelCampaignProRata`) PHẢI gom wallet update + ledger insert + trạng thái nghiệp vụ vào **1 `db.batch()` duy nhất** có rào `NOT NULL` (hoàn tiền trước, đổi trạng thái sau; tuyệt đối cấm `.catch(() => {})` nuốt lỗi sổ cái). Lớp kiểm tra `checkProductTextAgainstScamReports` trả `unavailable: 'MISSING_CONFIGURATION' | 'LOOKUP_FAILED'` — PHẢI xử lý fail-closed sang `PENDING_REVIEW` (`safetyScore = 0`) + ghi `admin_audit_logs`.
  5. *Phím `Escape` trên toàn bộ giao diện Quản Trị*: Mọi file `src/admin/**/*.tsx` có overlay `fixed inset-0` (30 tệp) + 3 dropdown của `AdminTopbar.tsx` BẮT BUỘC nối `useModalEscape` (được khóa chống thoái lui tự động bởi `test:post-audit-3aa639a` T1).
  6. *Trích dẫn tệp log bất biến vs tệp log rolling*: Các tệp `docs/lean_check.log`, `docs/test_suite_full.log`, `docs/release_verification_summary.json` bị ghi đè ở mỗi đợt phát hành; trong `CHANGELOG.md`/`KNOWN_ISSUES.md`, các số liệu lịch sử (như `AdminApp 589.05 KB`, `TermsOfServiceView 75.68 kB`) PHẢI trích dẫn theo tệp bất biến `docs/deploy_all_<sha>.log` tương ứng.

### ISSUE-387: Vị Trí Tài Trợ & Đấu Giá Theo Ngày (`3aa639a`) — Bẫy Tên Cột Thực `seller_products.name/cover_url` & `sellers.owner_member_id`, Tồn Kho Thật `seller_codes` Cho Sản Phẩm `AUTO_VAULT`, & Kiểm Tra Chữ Ký `gemini_ai_service.ts` Qua `tscPass2` (05/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 549)**:
  1. *Tên cột thực tế trên Cloudflare D1 production (`47webdanganh`) khác với bản SQLite mock tối giản*:
     - Bảng `seller_products` dùng **`name`** và **`cover_url`** (KHÔNG có `title` hay `image_url`), còn bảng `sellers` dùng **`owner_member_id`** (KHÔNG có `member_id`). Nếu bộ test unit chỉ khởi tạo DDL mock với `p.title` / `sellers.member_id`, bộ test vẫn PASS nhưng `GET /api/sponsored/active` trên live D1 sẽ trả `D1_ERROR: no such column: p.title`. **Quy chuẩn bắt buộc**: Mọi harness test SQLite mới PHẢI đối chiếu `SELECT sql FROM sqlite_master` từ D1 thật và dùng đúng tên cột sản xuất (`owner_member_id`, `name`, `cover_url`, `is_paused`, `seller_codes`).
  2. *Tồn kho thực tế của sản phẩm số `AUTO_VAULT` trong D1 production*:
     - Trên D1 live, các gói số giao mã tự động (như `sprod_1795767321621_14zva` Shadow Fight 4 VIP) có `seller_products.stock_quantity = 0` trong khi tồn kho thật là số bản ghi `status = 'IN_STOCK'` trong `seller_codes` (`2` mã). Mọi bộ lọc OOS / hiển thị sản phẩm tài trợ (`getActiveSponsoredSlots`, `syncOosPauseAndAutoRenew`, `/api/sponsored/my`, `/api/admin/sponsored/overview`) BẮT BUỘC tính tồn kho hiệu lực `EFFECTIVE_PRODUCT_STOCK_SQL` ưu tiên `seller_codes IN_STOCK` khi sản phẩm có kho mã và trả `0` khi `is_paused = 1`.
  3. *Đối soát chữ ký `runDeterministicProductRules` & `checkProductTextAgainstScamReports` qua `tscPass2`*:
     - `runDeterministicProductRules` yêu cầu `{ name, description, priceCore, productType }` và trả `flags`/`reasonVi`/`reasonEn` (không phải `title`/`code`/`reason`); `checkProductTextAgainstScamReports` yêu cầu `{ db, env, name, description }` (không phải `rawText`). `tscPass1` (`tsconfig.homepage.json`) không quét sâu `functions/services/`, nên luôn chạy đủ `run-release-verification.mjs` (`tscPass2`) để bắt triệt để lỗi kiểu trước khi triển khai.
  4. *Mọi bài test liên quan số lượng tab Seller Portal*: Khi thêm tab mới vào `ALL_SELLER_TABS` (`13 → 14` với tab `'sponsored'`), cần cập nhật đồng thời cả `hash_format_roundtrip_all_14_tabs` lẫn `rbac_owner_gets_all_14_tabs` trong `scripts/tests/test_seller_portal_standalone.ts`.

### ISSUE-386: Chuẩn Hóa Pháp Lý Bộ Công Thương & 6 Trang Chính Sách (`c4e6d01`) — Link Xác Minh `online.gov.vn` Hỗ Trợ Cả HTTP/HTTPS, Giữ Nguyên Đường Dẫn `/ho-tro` Song Song `/ho-tro-truc-tuyen` & Lưu Ý Tệp Untracked Khác Phiên Khi Chạy `--require-clean` (05/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 548)**:
  1. *Email duyệt chính thức của Bộ Công Thương (`online.gov.vn`) cấp mã nhúng có thể dùng `http://online.gov.vn/Home/WebDetails/...` hoặc `https://online.gov.vn/...`*: Do đó `isValidMoitVerificationUrl()` chấp nhận cả `http:` và `https:` nhưng khóa chặt hostname `=== 'online.gov.vn' || endsWith('.online.gov.vn')`, đồng thời chặn tuyệt đối `ftp:`, `javascript:`, tên miền giả mạo (`fake-online.gov.vn.evil.com`) và ảnh huy hiệu dạng `data:image/svg+xml`.
  2. *Tương thích ngược khi đổi nhãn & thêm alias đường dẫn cho mục Hỗ trợ*: `test_footer_and_policy_pages.ts` khóa kiểm tra liên kết `href={`${langPrefix}/ho-tro`}` ở Cột 4 Chân trang. Cách làm sạch là giữ `/ho-tro` ở Cột 4 và gắn `/ho-tro-truc-tuyen` vào vị trí #6 trên dải ngang 6 Chính sách giao dịch, đồng thời để cả `/ho-tro`, `/ho-tro-truc-tuyen`, `/support`, `/online-support` đều trả HTTP `200 OK` tại Edge Worker.
  3. *Giữ `AdminApp` không phình to khi thêm thẻ Cấu hình Pháp nhân SSOT & Khiên BCT*: Đặt toàn bộ UI mới trong chunk lazy `BrandIdentityModule.tsx` (không import vào `AdminApp.tsx`) giúp `AdminApp` duy trì `587.96 KB < 600 KB`, và toàn bộ chuỗi UI của `BrandIdentityModule.tsx` phải đi qua `t('brandIdentity.*')` vì file nằm trong danh sách quét của `check-hardcoded-i18n.cjs`.

### ISSUE-385: Tái Cấu Trúc Chân Trang & Hệ Thống Trang Chính Sách (`74df820`) — Bảo Toàn Fragment `#hash` Khi Chuyển SPA Trong `App.tsx`, Giữ Ngân Sách `AdminApp` (`+0 KB`) Bằng `LegalDocumentShell` & Tham Số Vị Trí Của `verify-pages-release.mjs` (05/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 547)**:
  1. *`handleSelectMallView` trong `src/App.tsx` mặc định xóa sạch `window.location.hash` khi đẩy URL mới (`window.history.pushState(null, '', targetPath)`)*: Khi bấm liên kết chân trang `Sản phẩm cấm bán` mở `/dieu-khoan#san-pham-cam-ban`, nếu không truyền `extra.hash` và tự phát `new HashChangeEvent('hashchange')`, trang `TermsOfServiceView` sẽ không nhận được sự kiện để tự bung & cuộn tới Điều 09. Luôn truyền `{ hash: 'san-pham-cam-ban' }` qua `onSubViewChange` / `handleSelectMallView`.
  2. *Tách lõi `LegalDocumentShell.tsx` & cập nhật CMS trong chunk lazy `ContentCMSModule.tsx` giữ `AdminApp` tăng đúng `0.00 KB` (`589.05 KB < 600 KB`, trích trực tiếp từ tệp log bất biến `docs/deploy_all_74df820.log:187`)*: Đồng thời giảm `TermsOfServiceView` từ `104.60 kB` xuống `75.68 kB` (`docs/deploy_all_74df820.log:151`) và bảo đảm 100% đồng nhất `modern-web-guidance` (`hidden="until-found"`, `beforematch`, Scrollspy, Breadcrumbs `<ol>`, không lồng heading trong `<summary>`) cho cả 3 trang pháp lý.
  3. *Tiêu đề `privacy_policy` trong D1 `wcg_admin_content_v4` ghi đè H1 bản Tiếng Việt của `/bao-mat`*: Nếu thấy H1 `/bao-mat` hiển thị `"Chính Sách Bảo Mật Quyền Riêng Tư"`, đó là giá trị CMS thật từ D1 đang có hiệu lực (có thể đổi bất cứ lúc nào trong Admin → Nội Dung & Giao Diện → Tab 7).
  4. *Cú pháp `scripts/verify-pages-release.mjs` nhận SHA là tham số vị trí (`node scripts/verify-pages-release.mjs <sha>`), KHÔNG nhận cờ `--expected-sha=<sha>`*.

### ISSUE-384: Hậu Kiểm `73afb96` & `2981b5b` (`8416483`) — Bẫy Tên Cột Thực `wallet_transactions` (`description` vs `note`), Bảo Vệ Nguyên Tử `seller_codes.status='RESERVED'` Trong `db.batch()`, Ghi Đè Bản Sao `store_products` Từ `seller_products` Trong `searchUnified`, & Cơ Chế In Marker `DIRTY_*` Trong `deploy-all.mjs` (05/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 546)**:
  1. *Bảng `wallet_transactions` thực tế trên D1 (`d1_service.ts:3135`) dùng các cột `NOT NULL`: `member_email`, `balance_before`, `balance_after`, `description` (KHÔNG có cột `note`)*: Khi viết câu `INSERT INTO wallet_transactions` mới trong `pay-core.ts`, nếu chỉ thử trên mock SQLite nhỏ có cột `note` sẽ gây `HTTP 500` ở bộ kiểm thử `test_shop_vouchers_phase2.ts` và trên D1 production! Phải tra `PRAGMA table_info(wallet_transactions)` (helper `buildWalletTxInsert`) để điền đầy đủ các cột thật và giữ lại các trường phản hồi cũ `total_paid`, `new_balance`, `child_orders` cho tương thích ngược.
  2. *Guard `WHERE id = ? AND status = 'RESERVED'` trong `db.batch()` KHÔNG tự hủy batch nếu `changes = 0`*: Khi `UPDATE seller_codes SET status = 'SOLD' ... WHERE id = ? AND status = 'RESERVED'` khớp 0 dòng (mã bị đổi trạng thái song song), các câu lệnh sau trong cùng `db.batch()` vẫn chạy tiếp trừ khi có kiểm tra ràng buộc! Phải vừa lọc `SELECT ... WHERE id = ? AND status = 'RESERVED'` trước khi giải mã, vừa đặt rào `NOT NULL` có điều kiện (`SET status = CASE WHEN EXISTS (SELECT 1 FROM seller_codes WHERE id = ? AND status = 'SOLD' AND order_id = ?) THEN 'FULFILLED' ELSE NULL END`) trên bảng `seller_core_payment_attempts` để SQLite/D1 tự rollback nguyên tử toàn bộ batch.
  3. *Lỗi Shadow Fight `0 ₫ / Hết hàng` khi mở từ gợi ý tìm kiếm có 2 tầng nguyên nhân*: (a) `search_service.ts` trả về DTO camelCase thiếu `game_slug`/`current_price`/`stock_quantity`, trong khi `UniversalMallView.tsx:2737` đẩy thẳng `prod as any` vào `ProductDetailModal.tsx:88` (vốn chỉ tra cứu `dataService.getStoreProducts()` nếu `'game_slug' in rawProduct`); (b) sản phẩm gian hàng `sprod_*` tồn tại đồng thời một bản sao cũ trong `store_products` (`stock_quantity = 0`) và bản gốc trong `seller_products` (`seller_codes IN_STOCK = 2`). Cần sửa đồng bộ cả 4 tầng (`search_service.ts` ưu tiên ghi đè từ `seller_products`, `products/[id].ts` bổ sung fallback `store_products`, `UniversalMallView.tsx` nạp sản phẩm đầy đủ/`onSelectProductById`, và `ProductDetailModal.tsx` bỏ rào `'game_slug' in rawProduct` + chuẩn hóa camelCase).
  4. *Cấm ghi con số `DIRTY_WARNINGS = 0` bằng lời nếu file `deploy_all_*.log` không có marker máy in trực tiếp*: Đã thay chuỗi `&&` trong `package.json:deploy:all` bằng `scripts/deploy-all.mjs` để mọi bản log triển khai luôn in nguyên văn `DIRTY_PRE`, `DIRTY_WARNINGS`, `DEPLOY_SHOP_UPLOADED`, `DEPLOY_ADMIN_UPLOADED`, `DIRTY_POST`, `DEPLOY_ALL_EXIT`.
  5. *Quyền triển khai Worker vs D1/Pages ở máy cục bộ*: `npm run deploy:queue` dùng `CLOUDFLARE_API_TOKEN` mặc định của môi trường cục bộ (có quyền `workers:write`), trong khi `d1:migrate-verify` và `npm run deploy:all` gỡ tạm `CLOUDFLARE_API_TOKEN` để chạy qua Wrangler OAuth (`d1:write` + `pages:write`). Trên GitHub Actions, workflow `ci-deploy-pages.yml` đã tách rõ `CLOUDFLARE_D1_API_TOKEN` và `CLOUDFLARE_WORKERS_API_TOKEN` kèm thứ tự bắt buộc `D1 gate → Queue Worker deploy & /health → Shop Pages → Admin Pages → Live verify`.

### ISSUE-383: Trang Điều Khoản Sử Dụng (`b4aef6e`) — Ép Kiểu Boolean `hidden="until-found"` Trong React 18 & Lỗi `TERNARY_IS_EN` Khi Đặt `isEn ? ...` Trong Thuộc Tính JSX (05/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 545)**:
  1. *React 18 (`react-dom` 18.3) ép thuộc tính `hidden="until-found"` thành boolean `hidden=""` nếu truyền trực tiếp qua JSX prop*: Khi đó trình duyệt ẩn cứng phần tử khỏi `Ctrl+F` (Find-in-Page) thay vì kích hoạt `beforematch`. Giải pháp chuẩn là giữ `ref` tới panel (không gắn padding/border trực tiếp lên phần tử mang `hidden`) và gọi `el.setAttribute('hidden', 'until-found')` / `el.removeAttribute('hidden')` trong `useLayoutEffect`, kèm listener `beforematch` và fallback kiểm tra `'onbeforematch' in HTMLElement.prototype` cho Safari.
  2. *Máy quét `scripts/check-hardcoded-i18n.cjs` chặn biểu thức `isEn ? ... : ...` (`TERNARY_IS_EN`) ngay cả trên thuộc tính đường dẫn `href`*: Trong các file cốt lõi thuộc phạm vi quét (như `AuthModal.tsx`), hãy dùng `language === 'en' ? '/en/dieu-khoan' : '/dieu-khoan'` thay cho `isEn ? ... : ...` để giữ sạch bộ quét i18n (`54/54` file PASS).
  3. *Giữ nguyên bộ đếm `CHANGELOG.md <= 20` mục hoạt động (Lean Step 1)*: Trước khi thêm mục mới (`#545`), phải chuyển mục cũ nhất (`#525`) sang `docs/archive/CHANGELOG_ARCHIVE_2026.md`.

### ISSUE-382: Khắc Phục Audit Cloudflare (`2981b5b`) — Trừ Tiền 3 Pha Trước Khi Giải Mã, Giữ `rawBodyText` Sau `readJsonBodyWithLimit` Ở MoMo Webhook & Đồng Bộ Caller `voucherService.ts` Khi Khóa `/api/admin/vouchers` (05/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 544)**:
  1. *Thanh toán đa gian hàng bằng ví Core (`pay-core.ts`) BẮT BUỘC tách 3 pha (Lock `PENDING_PAYMENT → PAYING_CORE` → Debit độc lập `WHERE balance >= ?` kiểm `changes === 1` → Fulfill + Rollback)*: Không gộp trừ số dư vào cùng batch chốt `PAID` hoặc giải mã mã số trước khi xác nhận `changes === 1`, tránh race-condition 2 yêu cầu đồng thời làm rò rỉ mã miễn phí. Khi test race bằng SQLite in-memory đồng bộ, cần tạo barrier 2 request tại bước đọc số dư để ép 2 luồng đụng nhau trực tiếp ở câu `UPDATE members ... WHERE balance >= ?`.
  2. *Khi thay `await request.text()` bằng `readJsonBodyWithLimit` trong `functions/api/webhooks/momo/seller/[sellerId].ts` phải giữ lại biến `rawBodyText`*: Hàm `processMomoIpnWebhook` yêu cầu tham số `rawBodyText` để lưu nhật ký IPN; việc xóa dòng `rawBodyText` khi thêm kiểm tra giới hạn `64 KB` từng làm `test:momo-p1` trượt 11/55 ca (lỗi `ReferenceError`) cho tới khi bổ sung `const rawBodyText = JSON.stringify(payload);`.
  3. *Khi siết nhánh công khai `GET /api/vouchers` chặn `active_only=false` và khóa `GET /api/admin/vouchers` bằng `401`/`403`, bắt buộc kiểm tra và cập nhật caller Admin*: `VouchersModule.tsx` gọi qua `src/services/voucherService.ts:fetchVouchersFromApi({ activeOnly: false })`; nếu không chuyển nhánh `activeOnly === false` sang `/api/admin/vouchers` kèm header xác thực thì danh sách voucher ẩn trên Admin sẽ mất dữ liệu.
  4. *Thứ tự kiểm tra của `POST /api/webhooks/sepay/seller/:sellerId`*: Kiểm tra tồn tại `seller_sepay_configs` trước (`404` fail-closed, `0` ghi D1 với `sellerId` không tồn tại), sau đó mới chặn `?api_key=` (`400 QUERY_KEY_FORBIDDEN`) và giới hạn body `64 KB` (`413`) cho gian hàng đã cấu hình. Không được ghi bản ghi giao dịch lỗi vào `seller_sepay_transactions` khi sai khóa (chỉ tăng `unauth_fail_count_1h` phục vụ chặn 429).

### ISSUE-381: Mua Bán Trực Tiếp 0 ₫ (`73afb96`) — Bắt Buộc `bypassCache = true` Cho Cờ Kill-Switch Pilot, Phân Biệt `401` vs `403` Khi Thành Viên Thường Gọi Admin API & Lưu Ý Tên Cột Bảng `sellers` Trong Test Harness (05/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 543)**:
  1. *Cờ kill-switch máy chủ (`wcg_peer_market_config_v1`) BẮT BUỘC đọc với `getSettingD1(db, key, null, true)` (`bypassCache = true`)*: `getSettingD1` mặc định lưu `settingMemoryCache` 30 giây ở cấp isolate; nếu không truyền `bypassCache = true`, khi Admin bấm tắt `allow_create` hoặc `enabled` để dừng khẩn cấp, isolate khác (hoặc harness test độc lập) có thể tiếp tục nhìn thấy cấu hình cũ trong tối đa 30 giây. Truyền `bypassCache = true` bảo đảm lệnh dừng có hiệu lực tức thì từ D1.
  2. *Phân biệt chuẩn HTTP `401` vs `403` trên Admin API (`functions/api/admin/peer-market/[[path]].ts`)*: `verifyAdminAuth` trả `401` khi Bearer token là tài khoản thành viên thường (`USER`) không phải `ADMIN`/`SUPER_ADMIN`. Khi `!adminAuth.authorized` và `Authorization` có mặt, gọi `verifyMemberAuth` để trả `403 FORBIDDEN_ADMIN_ROLE` cho thành viên đã đăng nhập thiếu vai trò Admin, giữ `401 ADMIN_UNAUTHORIZED` cho caller chưa xác thực hoặc token sai.
  3. *Tên cột bảng `sellers` trong D1 thực tế (`d1_service.ts:992`)*: Bảng `sellers` dùng cột `owner_member_id`, `name`, `slug`, `status`, `deleted_at` (KHÔNG phải `member_id`, `shop_name`, `shop_slug`); mọi test harness in-memory SQLite phải khớp đúng schema `sellers` này.

### ISSUE-380: Hậu Kiểm `66dfb63` (`P1/P1/P2` & Koda `§1–§9`) — Ràng Buộc Nguyên Tử `EXPIRE` + Audit Log Qua `db.batch()`, Tránh Thăng Cấp Trạng Thái Lạ / Đơn Giao Tay Thành `COMPLETED`, Đưa Phân Trang Đơn Về D1 SQL CTE & Tách Log Khỏi `deploy:all` (05/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 542)**:
  1. *Cấm tách `UPDATE` trạng thái `EXPIRED` khỏi ghi audit log `IDENTIFIER_EXPIRED_MANUAL` & cấm nuốt lỗi đọc liên kết (`scam_risk_service.ts`)*: Nếu chạy `UPDATE` rồi mới đọc `shop_identifier_links` (nuốt lỗi thành `[]`) và ghi log cuối cùng (nuốt lỗi), 2 request song song có thể ghi log trùng hoặc lỗi giữa chừng khiến trạng thái đổi sang `EXPIRED` không có audit log / thiếu recompute. Giải pháp chuẩn là đóng dấu `expire_audit_id` duy nhất và gộp `UPDATE` có điều kiện + `INSERT risk_decision_logs ... SELECT ... WHERE expire_audit_id = ?` + `INSERT scam_expire_recompute_jobs ... SELECT ... WHERE expire_audit_id = ?` vào **1 `db.batch()` nguyên tử** (Migration `0074`), lưu trạng thái từng shop để resume an toàn mà không bao giờ ghi trùng `IDENTIFIER_EXPIRED_MANUAL`.
  2. *Cấm rơi nhánh cuối ánh xạ đơn hàng về `COMPLETED` & bắt buộc xét `pending_manual_code = 1` (`order_status_service.ts`)*: Mọi trạng thái lạ phải về `'UNKNOWN'` (không tính doanh thu KPI), `'FAILED'` giữ nguyên `'FAILED'`, `'DELIVERED'` giữ nguyên `'DELIVERED'`, và đơn gian hàng `PAID` đang chờ giao mã thủ công (`pending_manual_code = 1` hoặc `fulfillment_mode = 'MANUAL'` chưa có mã) phải là `'PROCESSING'`. Khi đổi nội bộ `GET /api/admin/orders`, luôn giữ nguyên trường công khai cũ (`paymentStatus`, `shippingStatus`, `shippingCarrier`, `totalAmount`, `paymentMethod` cụ thể) và tách lọc `?paymentMethod=` (khớp chính xác) khỏi `?paymentGroup=VIETQR|WALLET`.
  3. *Phân trang ở D1 SQL + `OrdersRequestGuard` chống race (`OrdersModule.tsx`)*: Không kéo `SELECT *` toàn bảng hay cột nặng `delivered_codes` về Worker để `.slice()`; dùng SQL CTE có `NOT EXISTS` dedup, `ORDER BY REPLACE(created_at,' ','T') DESC, id DESC`, tách riêng câu `COUNT/SUM` KPI toàn bộ lọc và câu `LIMIT/OFFSET`; phía UI luôn hủy `AbortController` + tăng version khi đổi bộ lọc/trang/thoát chế độ phân trang máy chủ.
  4. *Mẹo kỹ thuật hạ tầng & test*: (a) `esbuild` trong `scripts/build.cjs` thêm `--minify-whitespace --minify-syntax` giảm `dist/_worker.js` từ `8.01 MB` xuống `6.35 MB` (`0` cảnh báo Lean Guard) mà vẫn giữ nguyên tên hàm trong stack trace; (b) `deploy:all` gọi `d1:migrate-verify:deploy` (không ghi file vào `docs/` giữa chừng) để đạt `DIRTY_WARNINGS=0` khi upload Pages; (c) Trong `verify-and-apply-d1-migrations.mjs`, các cột mới của Migration `0074` phải có mặt trong cả `CREATE TABLE IF NOT EXISTS scam_identifier_reports` (cho DB mới sạch) lẫn nhánh `ALTER TABLE` (cho DB cũ); (d) Khi test `test_cart_risk_browser.mjs` bên trong detached `git worktree` (junction `node_modules`), bắt buộc cấp `cacheDir` tạm riêng cho Vite để tránh kẹt re-optimize cache chung.

### ISSUE-379: Hậu Kiểm Sau `a3f59aa` (`P1.1–P1.3`, `P2.1–P2.4`) — Quyền Token D1 Trên GitHub Actions (`code: 7403`), Tách Sổ Cái Nạp Ví `Core` vs `SePay VNĐ`, Cấm Nuốt Lỗi Đồng Bộ Đơn Hàng, Tách 3 Phạm Vi Kho Code & Khai Báo `.d.mts` Cho Module `.mjs` (05/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 541)**:
  1. *Token CI Pages thiếu quyền D1 (`code: 7403` — Trạng thái: Deferred by Owner)*: GitHub Secret `CLOUDFLARE_API_TOKEN` chỉ có quyền Pages nên bước `verify-and-apply-d1-migrations.mjs` trong `deploy-pages` báo Cloudflare `code: 7403`. Chủ sở hữu đã xác nhận **để sau** việc cấp `CLOUDFLARE_D1_API_TOKEN` / `Account → D1 → Edit` (`05/12/2026`), vì vậy KHÔNG được báo cáo sai là GitHub Actions `deploy-pages` đã xanh ở bước D1 cho đến khi bổ sung quyền token; khi deploy cục bộ, luôn gỡ `CLOUDFLARE_API_TOKEN` trong env tiến trình con để dùng phiên Wrangler OAuth.
  2. *File khai báo TypeScript cho module `.mjs` dưới `moduleResolution: "bundler"` PHẢI có đuôi `.d.mts` (không phải `.d.ts`)*: Tạo `migration_0073_spec.d.ts` không triệt tiêu `TS7016` khi `d1_service.ts` import `../migrations/migration_0073_spec.mjs`; bắt buộc đặt tên `migration_0073_spec.d.mts` (`ts7016Migration0073 = 0`).
  3. *Cấm trộn `sepay_transactions` không liên kết vào KPI nạp ví (`P1.2`)*: Trong `sepay.ts`, nạp ví ghi `wallet_transactions(id='TX-DEP-<txId>', order_id=NULL)` còn thanh toán đơn hàng gian hàng cũng ghi `sepay_transactions(status='SUCCESS')`. Nguồn chuẩn duy nhất cho `totalCreditedCore` (`CORE`) là `wallet_transactions(DEPOSIT/COMPLETED)` (net `DEPOSIT_REVERSAL`); `sepayReceivedVnd` (`VND`) tách riêng chỉ tính các dòng `sepay_transactions` liên kết cấu trúc (`TX-DEP-*`/`TX-MANUAL-*`/`order_id`).
  4. *Cấm nuốt lỗi D1 thành mảng đơn rỗng `[]` trong `/api/sync` (`P1.3`)*: Thay `.catch(() => ({ results: [] }))` bằng thăm dò `LIMIT 501` và trả rõ `ordersSyncMeta.state` (`COMPLETE_EMPTY`/`COMPLETE_ALL`/`WINDOW_TRUNCATED`/`PARTIAL_ERROR`/`TOTAL_ERROR`); client giữ nguyên cache cũ khi lỗi và tự dọn `_pendingLocalSync` quá hạn 30 phút. Khi nâng cấp `sync.ts`, cần giữ fallback đơn giản cho `seller_orders` nếu schema cũ thiếu cột join `spo.parent_order_code`.
  5. *Tách rõ 3 phạm vi tồn kho trong Kho Code (`P2.1`) & không dùng `truncate` trong `OrdersModule.tsx`*: Phân tách `Kho Sàn (inventory_codes)` vs `Gian Hàng AUTO_VAULT (seller_codes IN_STOCK)` vs `Tồn Giao Tay / Vật Lý (SP)`, không gọi hàm không tồn tại `adminDataService.refreshFromServer()`. Mọi thông báo trong `OrdersModule.tsx` bắt buộc dùng `break-words whitespace-normal leading-snug` (không dùng `truncate`) và cột `Trạng Thái & Thao Tác` đặt `19%` để đạt `maxTableOverflow = 0px` ở `1280×720`.
  6. *Cấm dùng `cmd /c ... !ERRORLEVEL!` để sinh file log xác minh (`P2.3`)*: Không có `DelayedExpansion`, `cmd /c` ghi chuỗi chữ `!ERRORLEVEL!` thay vì mã thoát số. Bắt buộc chạy xác minh qua `node scripts/run-release-verification.mjs` để ghi mã thoát số thực (`PASS1_EXIT=0`, `FULL_SUITE_EXIT=0`, `CART_BROWSER_EXIT=0`).

### ISSUE-378: Khắc Phục Toàn Diện 3-PR (`A1–A8`, `B1–B5`) — Fail-Closed Webhook, HTML Security Headers Trên Edge Worker, Chặn Lộ `VITE_PASSWORD_PEPPER`, Migration `0073` Nguyên Tử, Đồng Nhất KPI (`137.189 ₫ -> 0 ₫`), Tồn Kho Theo SKU & RBAC Khóa API (04/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 540)**:
  1. *Cấm dùng `ADMIN_SYNC_SECRET` dự phòng cho webhook công khai & phải xác thực TRƯỚC khi đọc body / ghi D1 (`A1`, `A2`)*: `functions/api/webhooks/sepay.ts` từng rơi về `ADMIN_SYNC_SECRET`, đọc toàn bộ JSON và ghi D1/log trước khi kiểm tra khóa; `functions/api/telegram/webhook.ts` từng bỏ qua kiểm tra secret khi thiếu biến môi trường. Bắt buộc fail-closed (`503` khi chưa cấu hình, `401`/`403` khi sai khóa bằng so khớp hằng thời gian `timingSafeEqualStr` trước khi đọc body hay ghi D1, giới hạn body `64 KB` trả `413`, và giới hạn tần suất log cảnh báo).
  2. *Cloudflare Pages `_headers` KHÔNG áp dụng cho HTML trả từ `_worker.ts` (`A3`)*: Do `_routes.json` định tuyến `/*` qua `_worker.ts`, toàn bộ HTML trang chính/admin từng thiếu CSP/HSTS/XFO/COOP/Referrer-Policy/Permissions-Policy. Phải áp dụng tập trung qua `functions/services/html_security_headers.ts` bên trong `attachBuildHeaders`, chỉ xuất HSTS trên hostname production HTTPS và giữ đúng 1 header CSP `frame-ancestors` (gỡ `X-Frame-Options`) trên `/sync-bridge*`.
  3. *Cấm nhúng `VITE_PASSWORD_PEPPER` vào `vite.config.ts` (`A4`)*: Nhúng `define: { 'import.meta.env.VITE_PASSWORD_PEPPER': ... }` sẽ đưa chuỗi pepper máy chủ vào bundle JS công khai phía trình duyệt. Mật khẩu băm 100% ở backend; phải xóa định nghĩa `VITE_PASSWORD_PEPPER` và hàm `hashPassword` thừa ở client.
  4. *Migration `0073` phải nguyên tử bằng `db.batch()`, KHÔNG nuốt lỗi `.catch(() => {})` & CI phải kiểm D1 trước khi upload Pages (`A5`, `A6`)*: Định nghĩa duy nhất ở `functions/migrations/migration_0073_spec.mjs`, kiểm tra `schema_migrations` trước (đã chạy = 0 ghi), chạy gọn 1 `db.batch()` đặt câu `INSERT INTO schema_migrations` ở cuối cùng để lỗi giữa chừng tự rollback sạch; lưu ý trên D1 thật `47webdanganh` bảng tồn tại là `seller_media_assets` (không có `seller_product_media`) nên cần lọc theo `tableSet`.
  5. *Nguồn gốc con số `137.189 ₫` & đồng nhất công thức KPI (`B3`)*: D1 production có `orders = 0`, `seller_orders = 0`, `sepay_transactions = 0`, trong khi `wallet_transactions` giữ `29` dòng `ORDER_PAYMENT` cũ (`2026-10-12` → `2026-11-20`) cộng lại đúng `-137.189 ₫` từng bị Smart Merge trong `localStorage.pine_admin_orders_v4` giữ lại vĩnh viễn; đồng thời `stats.ts` cũ truy vấn sai cột không tồn tại (`price_paid`, `transfer_amount`, `transaction_date`) rồi `.catch(() => ({}))` trả `0` giả. Phải dùng chung `functions/services/kpi_service.ts` (`Asia/Ho_Chi_Minh` UTC+7, gộp `orders` + `seller_orders` loại `seller_parent_orders`, tách riêng hoàn toàn `deposits`), trả `HTTP 500` khi lỗi SQL và để `GET /api/sync` xuất `ordersAuthoritative: true` xóa cache đơn cũ (giữ lại `_pendingLocalSync`).
  6. *Tồn kho tự động chỉ khớp theo `id`/`sku`, cấm khớp theo `title` & cấm lọc sản phẩm bằng regex tiêu đề `%test%` (`B1`, `B2`)*: Dùng chung `src/utils/inventoryStockReconcile.ts` giữa `adminDataService.getStoreProducts()` và `CodeInventoryModule.tsx`; 2 gói trùng tên khác ID tuyệt đối không lẫn mã, chỉ đếm `AVAILABLE` (`0` mã → `0` tồn), tách riêng hàng gian hàng/vật lý/giao tay; bỏ hoàn toàn regex tiêu đề `STALE_TEST_STORE_PRODUCT_RE` và `LOWER(title) LIKE '%test%'` trong `d1_service.ts` (chỉ lọc mã định danh test rõ ràng `sp_test_1`, `__test_verify__`).
  7. *Lưu ý mô tả kỹ thuật `login.ts:35–41`*: Cổng ủy quyền liên miền `X-Internal-Auth-Hop-Proof` dùng băm **`SHA-256`** (`crypto.subtle.digest('SHA-256', ...)`), không phải HMAC.

### ISSUE-377: Hậu Kiểm Sau `2460494` — Seed Mặc Định `TPBank 10004681879` & Split-Brain SePay, Hồi Sinh `storeProducts` Đã Xóa Từ `wcg_admin_store_products_v4`, Che Header `173px` Bởi Modal `z-[100]` & Cảnh Báo Dirty-Tree Do `d1:migrate-verify` (04/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 539)**:
  1. *Cấm đặt STK/ngân hàng mẫu trong seed Migration hoặc fallback UI & cấm nuốt lỗi CORS thành `success: true`*: Hằng `TPBank / 10004681879` từ Migration `0029` cũ kết hợp khối `catch` CORS trong `adminDataService.testSePayApiKey()` trả `success: true` giả đã tự bật `isConnected: true` khi chủ sàn chưa nhập tài khoản; đồng thời tách 2 khóa `wcg_sepay_config_v1` và `wcg_admin_sepay_v4` gây hiện tượng lệch tên ngân hàng lúc kiểm tra kết nối. Bắt buộc khởi tạo rỗng (`isConnected: false`), kiểm chứng khóa qua server `/api/admin/automation/test`, và cho phép `PUT /api/admin/sepay/config` xóa sạch khóa khi gửi rỗng.
  2. *`GET /api/sync` không được tự nối thêm phần tử cũ từ `wcg_admin_store_products_v4` ngoài bảng quan hệ `store_products`/`seller_products`*: Khi đã xóa gói test khỏi bảng quan hệ mà vòng lặp `savedStoreProductsRaw` trong `functions/api/sync.ts` vẫn đẩy phần tử không thuộc `spList` vào response, 12 gói test cũ bị hồi sinh trên chip tìm kiếm Web Khách (đồng thời phải bỏ câu lệnh seed `sp_test_1` trong `ensureOrdersSchema`).
  3. *Khoảng lùi đỉnh `173px` cho Modal/Drawer Web Khách ở `1366×768` & Ngăn xếp LIFO `useModalEscape`*: Thanh topbar (`32px`) + `.shopee-sticky-header` (`141px`, `z-[70]`) cao tổng cộng `173px`. Mọi modal trên sàn phải dùng `z-40`/`z-50`/`z-[60]` (`< z-[70]`), `sm:items-start sm:pt-[180px]` (`sm:pt-[174px]` cho drawer) kèm `useModalEscape` đặt phía trên mọi câu lệnh `return null` sớm để tiêu đề và nút `[X]` không bị thanh Search che khuất và thanh Search luôn bấm được trực tiếp.
  4. *Xác thực Admin liên miền bằng `X-Internal-Auth-Hop-Proof` & `! Content-Security-Policy` trên `/sync-bridge*`*: Khi 2 project Cloudflare Pages giữ `PASSWORD_PEPPER` riêng, hop ủy quyền nội bộ cho `ADMIN`/`SUPER_ADMIN` bắt buộc ký `X-Internal-Auth-Hop-Proof` từ bản ghi D1 dùng chung (`<= 30s`, timeout `5s`, chống đệ quy, không ghi trùng `LOGIN_FAILED`), còn `/sync-bridge*` trong `public/_headers` phải có cả `! X-Frame-Options` và `! Content-Security-Policy` để không xếp chồng 2 header CSP.
  5. *Giữ cây Git sạch `100%` xuyên suốt `deploy:all` (`D1_MIGRATE_LOG_PATH`)*: Lệnh `npm run d1:migrate-verify` ghi timestamp mới vào `docs/d1_migration_verify.log` ngay trước `wrangler pages deploy` sẽ làm bẩn working tree; khi chạy clean-tree deploy cần trỏ `D1_MIGRATE_LOG_PATH` ra thư mục tạm ngoài Git rồi mới gom vào commit tài liệu `[skip ci]`.

### ISSUE-376: Đồng Bộ Xác Thực `authenticateAdmin()` Cho Khóa `ADMIN_API_KEY` Băm SHA-256 Trong D1, Chặn `SET raw_key = ?` Khi Xoay Khóa & Rào Đặc Quyền `SUPER_ADMIN` (04/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 538)**:
  1. *`authenticateAdmin()` (`functions/services/auth_service.ts`) phải kiểm tra cả `mission_ai_api_keys`*: Khi mở khóa tạo `ADMIN_API_KEY` trực tiếp từ Web Quản Trị (lưu băm SHA-256 trong D1), nếu chỉ `verifyAdminAuth()` kiểm tra `mission_ai_api_keys` thì các endpoint gọi `authenticateAdmin()` (`/api/db-status`, `/api/init-database`, `/api/admin/reviews/*`, `/api/admin/temporary-token`, `/api/admin/audit-counters`...) sẽ trả `401`/`403`. Bắt buộc đối chiếu SHA-256 trên cả 2 hàm xác thực quản trị.
  2. *Tuyệt đối không lưu `raw_key` thô khi xoay khóa (`functions/api/api-keys/[id].ts`)*: Mọi thao tác `INSERT` và `UPDATE` xoay khóa trong `mission_ai_api_keys` bắt buộc gán `raw_key = ''` (Rule 10.1), chỉ trả `raw_key` duy nhất 1 lần tại HTTP response để hiển thị trên Modal sao chép 1 lần của Admin.
  3. *Rào chống leo thang đặc quyền (`ADMIN` -> `ADMIN_FULL`)*: Mọi thao tác tạo mới, xoay, thu hồi `key_system_master` hoặc gán quyền `ADMIN_FULL` bắt buộc yêu cầu `SUPER_ADMIN`, `OWNER_MASTER` hoặc khóa `ADMIN_FULL` hợp lệ (`HTTP 403` với `ADMIN` thường).

### ISSUE-375: Bão `500`/`404`/`401` Trên Edge (`cache_service.ts`, `_worker.ts`, `adminDataService.init()`), Lỗi React #310 Đặt Hook Sau `return null` & Bẫy SWR Bỏ Qua Revalidate Rủi Ro (04/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 537)**:
  1. *Không gọi `caches.default.delete` bằng URL tổng hợp `/__edge_cache_v/...` (`cache_service.ts`) hoặc gắn `CDN-Cache-Control: no-store` (`functions/_worker.ts`) qua Cache API*: Trên Cloudflare Edge, các URL synthetic hoặc `no-store` đi qua Cache API cùng xóa chéo tên miền gây ra hàng loạt lỗi `500`/`404` trên log analytics. Chỉ lưu cache có `Cache-Control: public, max-age=...` hợp lệ và invalidation bằng epoch key thay vì gọi xóa danh sách URL chéo domain.
  2. *Cấm gọi `fetchFromCloudflareKV()` (`/api/sync`) ngay trong `adminDataService.init()` trước khi đăng nhập*: Việc gọi fetch lúc import module khiến trang Login Admin bắn bão `401` kèm `Authorization: Bearer ` rỗng tới nhiều domain. Luôn chặn bằng `hasActiveAdminCredentials()` và gom duy nhất endpoint cục bộ `/api/sync`.
  3. *Quy tắc Hooks React (`FloatingAnnouncement.tsx`) — Tuyệt đối không đặt `useEffect` phía dưới `if (!isVisible) return null;`*: Khi `isVisible` đổi từ `false` sang `true` sau bộ hẹn giờ, số lượng hook thay đổi giữa 2 lần render sẽ kích hoạt **React Error #310** làm sập ErrorBoundary toàn trang. Mọi `useEffect` phải đặt trước nhánh `return` sớm.
  4. *`useShopRiskCheck.ts` bắt buộc dùng SWR có tái xác thực thật (True Stale-While-Revalidate)*: Không dùng cache hit trả về sớm (`return`) mà bỏ qua request mạng, vì nếu gian hàng vừa chuyển trạng thái `CAUTION -> HIGH -> BLOCKED` hoặc API gặp lỗi `503` thì UI phải bắt được và kích hoạt fail-closed `ShopRiskRetry` thay vì giữ trạng thái cũ.
  5. *Phân quyền OAuth vs `CLOUDFLARE_API_TOKEN` cho Cloudflare Queues & Pages*: Token CI trong môi trường cục bộ chỉ có quyền `queues:write` + `workers:write` (dùng cho `wrangler queues create` và `wrangler deploy -c wrangler.queue.toml`), trong khi Wrangler OAuth (gỡ tạm biến `CLOUDFLARE_API_TOKEN`) giữ quyền `d1:write` + `pages:write` cho D1 & `npm run deploy:all`.

### ISSUE-374: Scamer Full Crawl & AI OpenAPI — Bẫy Khung Sidebar `"Người tố cáo"` Trên `admin.vn`, Thứ Tự Route `/api/v1/openapi.json` Trước Cổng Bearer Auth & Điều Hướng Thẻ Che Sao `***` Trên Trang Chủ (04/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 536)**:
  1. *Cắt bỏ khung `scammer-information_sidebar` (`Người tố cáo`) trước khi bóc tách HTML `admin.vn`*: Trên trang chi tiết `admin.vn/scams/*.html`, khung sidebar bên phải của người gửi đơn cũng dùng thẻ `.information-item_title` với nhãn `Họ và tên:` và `Zalo liên hệ:`. Nếu không cắt `html.split(/scammer-information_sidebar|>\s*Người tố cáo\s*</i)[0]` trước khi quét, khi trường `Chủ TK:` của kẻ lừa đảo để trống thì bộ phân tích sẽ đọc nhầm tên/Zalo của người tố cáo.
  2. *Đặt `/api/v1/openapi.json` & `/api/v1/ai-prompt.txt` TRƯỚC nhánh `pathname.startsWith('/api/v1/')` yêu cầu Bearer Token*: Các công cụ AI ngoài (ChatGPT Actions, Claude, n8n, Swagger) luôn tải schema OpenAPI không kèm `Authorization` ở bước nhận diện công cụ đầu tiên.
  3. *Lọc `id_type != 'NAME_ALIAS'` và điều hướng theo `latest_report_slug` khi `pii_mode = 'MASKED_LIST_EXACT_MATCH'`*: Ở chế độ che PII mặc định trên Trang chủ (`MBBank 08******34`), bấm vào thẻ tài khoản mới cập nhật phải mở thẳng `/scam/<latest_report_slug>` thay vì truyền chuỗi có dấu `*` vào ô tìm kiếm `/tra-cuu?q=...`.

### ISSUE-373: Scamer Crawler v2 — Bẫy Biên Từ `\b` Với Ký Tự Tiếng Việt (`tỷ`, `đ`), Bẫy Trùng STK 10 Số Đầu `09` Với SĐT & Tính Idempotent Của `ALTER TABLE` Trong Script D1 Migration (04/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 535)**:
  1. *Cấm dùng `\b` sau từ tiếng Việt có dấu trong JS Regex*: Trong JavaScript, `\b` chỉ tính `[A-Za-z0-9_]` là ký tự từ, nên `ỷ` (`tỷ`), `ệ`/`u` hoặc `đ` (`11.161.000đ`) đứng cuối chuỗi sẽ làm `\b` thất bại âm thầm. Phải luôn dùng `(?![a-zA-ZÀ-ỹ0-9])`.
  2. *Loại trừ STK 10 số đầu `09` khỏi nhánh quét SĐT tự do*: Nhiều ngân hàng Việt Nam (MBBank, ViettelMoney, MoMo...) dùng STK 10 số trùng định dạng `09xxxxxxxx`. Phải ghi nhận `capturedBankNumbers` trước và bỏ qua trong vòng lặp SĐT không nhãn (trừ khi có tiền tố tường minh `SĐT:` / `Phone:`).
  3. *Kiểm tra `schema_migrations` trước khi chạy tệp `.sql` có `ALTER TABLE`*: SQLite/D1 không có `ADD COLUMN IF NOT EXISTS`; `apply-d1-migrations.mjs` bắt buộc đọc `SELECT id FROM schema_migrations` để bỏ qua các tệp migration đã áp dụng trên `--remote`.

### ISSUE-372: Scamer (`apps/scamer/`) — Bẫy `PENDING` Bị Gán Nhầm `CLEARED` Khi Chưa Duyệt & Phân Tích Số Tiền Viết Tắt `"triệu"` / `"k"` Trên `admin.vn` (04/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 534)**:
  1. *Phân tách `PENDING` (0 đơn duyệt) khỏi `CLEARED` (giải oan thủ công của Admin)*: Khi người dùng gửi đơn cộng đồng ở trạng thái `PENDING`, `recomputeIdentifierMetrics` trước đó đặt `risk_status = 'CLEARED'` cho mọi định danh có `reportCount === 0`; sau đó khi Admin bấm `APPROVED`, điều kiện giữ nguyên `CLEARED` đã khóa định danh ở mức `0`. Bắt buộc gán `risk_status = 'PENDING'` khi `reportCount === 0` và chỉ giữ cứng `CLEARED` khi có cờ `cleared_note` giải oan tường minh từ Admin/Dispute.
  2. *Phân tích tiền tệ tiếng Việt & lọc SĐT che sao trên nguồn HTML (`admin.vn`)*: Không dùng `.replace(/[^\d]/g, '')` trần vì `"2 triệu"` bị biến thành `2 VNĐ` và `"300k"` thành `300 VNĐ`; phải dùng `parseVietnameseAmountVnd` và bỏ qua giá trị chứa `*` (`090500****`) hoặc trường `"Người tố cáo"`.
  3. *Quyền OAuth vs `CLOUDFLARE_API_TOKEN` cho D1 & Pages mới*: Trên máy cục bộ, `CLOUDFLARE_API_TOKEN` trong env chỉ cấp quyền Workers/Pages giới hạn; dùng Wrangler OAuth (`delete env.CLOUDFLARE_API_TOKEN`) để tạo/migrate D1 `scamer-db` & tạo Pages project mới, và dùng token mặc định cho `wrangler deploy -c wrangler.sync.toml` + `secret bulk`.

### Phân biệt lỗi ứng dụng với cấu hình Pages đang chạy

- Hai Pages cùng trỏ tới một D1 không chứng minh hai bản đang chạy dùng cùng cấu hình bí mật. Đối chiếu trong màn hình rủi ro có xác thực trên từng hostname, và kiểm chứng luồng đặt lại mật khẩu bằng tài khoản thử được chỉ định. Không ghi mật khẩu, khóa hay giá trị đối chiếu production trong repository public.
- Không dùng dữ liệu người dùng thật để kiểm thử rà soát hoặc giỏ hàng. Giữ ảnh Chromium có dữ liệu tổng hợp riêng với ảnh production.
- Không suy đoán trạng thái trước khi tạm khóa nếu D1 chưa ghi nhận nó. Chạy và xác minh migration 0072 trước khi xuất bản API mới.

### Tiến độ nhập tệp D1 xuất hiện trong đầu ra Wrangler

- Wrangler có thể in dòng tiến độ ngay cả khi bật `--json` cho `d1 execute --file`. Giữ kiểm tra mã thoát cho lệnh nhập tệp và đọc JSON ở truy vấn kiểm tra schema riêng.

### Direct SePay: đã thanh toán nhưng chờ giao mã và thông báo gửi đồng thời (04/12/2026)

- Khi nhận đủ tiền, trạng thái thanh toán và trạng thái giao mã phải được theo dõi riêng. Đơn chờ giao mã giữ kho đã đặt trước, không được hết hạn hay xác nhận hoàn tất.
- Kiểm tra giao dịch đã xử lý ở đầu hàm chỉ giúp trả về sớm. Ràng buộc cơ sở dữ liệu phải chặn cập nhật trùng trong cùng giao dịch với bản ghi SePay, đơn hàng và thống kê.
- Kết quả kiểm tra rủi ro bị thiếu hoặc lỗi mạng phải khóa thao tác mua và cho phép thử lại. Ca hồi quy cần bao gồm lỗi từ cơ sở dữ liệu và dữ liệu thiếu gian hàng trong phản hồi.

### ISSUE-371: Lệch `PEPPER_SALT` Giữa Pages Và Queue Worker Gây Chập Chờn Link & Rớt Điểm, Hở Cổng Mua Nhanh Trang Chủ & Bẫy Tie-Break/Cold Migration `0071` (03/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 532)**:
  1. *Bắt buộc đồng nhất `PEPPER_SALT` giữa Pages (`universal-mall-shop`, `admin-universal-mall`) và Worker (`scam-risk-queue-consumer`)*: Lệch secret khiến mỗi lần `RECOMPUTE_AFTER_CSV` trên Worker băm ra `id_hash` khác và `unlink` toàn bộ link do Pages tạo, sau đó `Backfill` trên Pages băm lại gây dao động điểm (`80 -> 0 -> 80`). Phải luôn kiểm tra `pepper_fingerprint` trên `/health` khớp 100% `/api/admin/scam-risk/config` và tuyệt đối **không tái băm/unlink** `shop_identifier_links` trong `RECOMPUTE_AFTER_CSV` (truy vấn thẳng `id_hash IN (...)`).
  2. *Khóa đủ 3 điểm vào Web Khách (`ProductDetailModal`, `UniversalMallView.handleAddProductToCart`, `search_service`)*: Phải truyền đủ `seller_id` trong kết quả tìm kiếm và giỏ hàng nhanh Trang Chủ (cấm fallback cứng `'admin_store'`), đồng thời dùng cờ `isRiskChecking` chặn double-click trước khi fetch `/api/marketplace/shop-risk` hoàn tất.
  3. *Giỏ hàng đa shop cách ly theo từng `seller_id`*: Không để 1 shop `BLOCKED` khóa toàn bộ nút thanh toán các shop `SAFE`/`HIGH` hợp lệ; chỉ vô hiệu hóa thẻ shop `BLOCKED`, loại khỏi tổng tiền/checkout và cung cấp nút xóa nhanh toàn bộ món của shop đó.
  4. *Tie-break `rowid DESC` & Cold D1 Verifier*: Mọi truy vấn `ORDER BY datetime(created_at) DESC LIMIT 1` (như `shop_risk_appeals`) phải thêm `, rowid DESC` để tránh lấy nhầm bản ghi cũ khi cùng timestamp; đồng thời `scripts/verify-and-apply-d1-migrations.mjs` phải tạo đủ cột `0070`/`0071` ngay trong `CREATE TABLE` và nhánh `ALTER TABLE` khi kiểm thử D1 lạnh (`e2e_wrangler_trust_visual.mjs`).
  5. *`order_risk_acknowledgements` chỉ ghi `HIGH`, `BLOCKED` chuẩn điểm `100`*: Không ghi `CAUTION` vào bảng miễn trừ (ghi `CAUTION_BANNER_SHOWN` vào `risk_decision_logs`), và không hiển thị banner/pill `SAFE` trên giao diện khách theo v1.4.

### ISSUE-370: Kiến Trúc Tách Pages Producer vs Worker Consumer Cho Cloudflare Queues, Hai Luồng Checkout `/api/seller-orders` vs `/multi` & Ràng Buộc `UNIQUE(owner_member_id)` Trên `sellers` (03/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 531)**:
  1. *Cloudflare Pages chỉ hỗ trợ Queue Producer, Consumer + Cron bắt buộc chạy Worker riêng*: Pages Functions (`wrangler.toml`) gắn được `[[queues.producers]]` (`SCAM_SYNC_QUEUE`), còn `queue(batch, env)` và `scheduled(event, env, ctx)` bắt buộc deploy qua `wrangler.queue.toml` + `workers/scam-sync-worker.ts` kèm đủ binding `DB` và secret `PEPPER_SALT`.
  2. *Khóa checkout ở CẢ HAI endpoint*: `PublicStoreView` thanh toán ví Core gọi `POST /api/seller-orders` (`index.ts`), còn Mua Ngay / Giỏ hàng / QR / MoMo gọi `POST /api/seller-orders/multi` (`multi.ts`). Nếu chỉ chặn ở `multi.ts` sẽ hở cổng đơn lẻ; phải dùng chung `enforceBuyerCheckoutRiskGate` + `buildOrderRiskAckStatements` cho cả 2.
  3. *Tuyến đường Gian hàng công khai là `/gian-hang/:slug` (và `/en/gian-hang/:slug`)*: Tuyến `/store` mở danh mục đa ngành chung, không phải gian hàng đơn lẻ.
  4. *Bảng `sellers` ràng buộc `UNIQUE(owner_member_id)`*: Khi tạo dữ liệu thử E2E nhiều gian hàng (`CAUTION`/`HIGH`/`BLOCKED`), mỗi gian hàng bắt buộc gắn 1 `owner_member_id` riêng biệt để `INSERT OR REPLACE` không ghi đè lẫn nhau.

### ISSUE-369: Bẫy `window.confirm` Ở Nút `Suspend`/`Unsuspend` (`SellerModerationModule`), Vòng Lặp Queue Khi Clear `INTERNAL_BAN_LINK` & Config Cũ Trong `system_settings` Đè Mặc Định Mới (03/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 530)**:
  1. *Không bao giờ dùng `window.confirm()` trong bảng Admin + kiểm đúng endpoint `:id/unsuspend`*: Nút `Unsuspend` từng dùng chung hàm gọi `/suspend`, khiến Unsuspend luôn thất bại âm thầm. Phải dùng Modal React in-app và phân biệt rõ `/suspend` (`fraud_ban`) vs `/unsuspend` (`clear_fraud_ban = true`), đồng thời kích hoạt tính lại điểm chéo qua `shop_identifier_links`.
  2. *Cấm clear thẳng `BLOCKED` do `INTERNAL_BAN_LINK`*: Nếu chưa gỡ `fraud_banned = 0`, mọi lệnh `CLEARED` phải bị chặn ở cả UI lẫn backend (`HTTP 409`); đồng thời luôn tính lại `assessShopRisk` TRƯỚC khi ghi `risk_decision_logs` để tier trong log khớp 100% UI.
  3. *Bảo vệ công thức mới khỏi JSON config phiên bản cũ trong D1*: Luôn gắn `schema_formula_version` cho JSON settings trong `system_settings` để khi nâng cấp thuật toán chấm điểm (`§5 v1.4: 20/40/+20`), config JSON cũ (nếu có) không ghi đè trọng số mới.

### ISSUE-368: Bẫy Schema `scam_sync_state.source_key`, Đặt Tên Trường Config Decay & Ngưỡng Queue Trên `HIGH/BLOCKED` (03/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 529)**:
  1. *Tên cột bảng `scam_sync_state` (`source_key`)*: Migration `0069` định nghĩa khóa chính là `source_key`, không phải `source_name`; truy vấn sai cột ở `config.ts` đã được bắt sớm qua kiểm tra chéo với `scam_risk_service.ts` trước khi deploy.
  2. *Khớp 1-1 tên khóa `ScamRiskConfig` giữa Backend và UI*: `scam_risk_service.ts` dùng `decay_half_months`, `decay_zero_months`, `internal_ban_link_enabled`, `community_base_weight=25`, `community_per_report_weight=12`. `ScamRiskModule.tsx` ban đầu đặt `decay_half_life_months` khiến form không lưu được mốc decay nếu không đồng bộ 1-1 từ type service.
  3. *Quy tắc đẩy `risk_review_queue` vs `INTERNAL_BAN_LINK`*: Chỉ `HIGH`/`BLOCKED` tự vào `risk_review_queue` (`CAUTION` cảnh báo nhẹ, không làm nghẽn hàng chờ Admin); báo cáo cộng đồng chỉ tính trên link `is_active = 1` trong khi `INTERNAL_BAN_LINK` bắt buộc quét toàn bộ lịch sử `is_active IN (0, 1)` của các shop `fraud_banned = 1`.
  4. *Lệnh kiểm tra TypeScript & SQLite mock schema*: `system_settings` dùng cột `(key, value)` (không phải `setting_key/setting_value`), luôn kiểm thử trên schema giống D1 thật.

### ISSUE-367: Bẫy Thiếu `AI_AUTOMATION_MANAGE` Cho `ADMIN`, Nút "Làm Mới" Quên Reload Nhật Ký AI & Lệch Tồn Kho `stock_quantity` Trên Admin (02/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 528)**:
  1. *Scope `ADMIN` vs `SUPER_ADMIN`*: Khi thêm endpoint mới trong module Admin vận hành thường nhật (`MessagesModule` / `SellerModerationModule`), bắt buộc kiểm tra `ADMIN_DEFAULT_OPERATIONAL_SCOPES` trong `mission_service.ts` để tài khoản role `'ADMIN'` không bị `403` âm thầm trong `try/catch {}`.
  2. *Reload đủ phụ thuộc trên nút Làm mới*: Mọi tab có nhiều card dữ liệu (`products` + `aiModLogs`) phải tải lại đồng bộ cả 2 trong nút Refresh và hiện toast lỗi khi HTTP `!res.ok`.
  3. *Đồng bộ công thức tồn kho qua 1 helper (`resolveSellerProductStockCount`)*: Sản phẩm `SHIPPING`/`MANUAL_SERVICE` đọc `stock_quantity`, chỉ `AUTO_VAULT`/`WEBHOOK` đọc `in_stock_count` — cấm tính khác nhau giữa Seller và Admin.

### ISSUE-366: Bẫy Bỏ Sót Rule Engine Ở Shop `ACTIVE`, `window.confirm` Hủy Xóa Sản Phẩm & Lọc `PENDING_REVIEW` Làm Tab Admin Hiện `(0)` (02/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 527)**:
  1. *Tách riêng luồng Fast-Path `ACTIVE` và Layer 1 Safety*: Shop `ACTIVE` không đi qua Tầng 2 giữ tay (`PENDING_REVIEW`), nhưng Tầng 1 Deterministic Rule Engine (`runDeterministicProductRules`) BẮT BUỘC phải chạy đồng bộ trên MỌI thao tác `POST`/`PUT` sản phẩm (cả `ACTIVE` lẫn `TRIAL`) để chặn ngay từ khóa lôi kéo ngoài sàn (Telegram/Zalo/Facebook/FB/Messenger), phishing, lừa đảo và ghi `ai_automation_logs` tức thì.
  2. *Cấm dùng `window.confirm` ở luồng Seller (`ISSUE-361` lặp lại)*: Trình duyệt tự động/Headless Chrome âm thầm hủy `window.confirm` -> nút Xóa bấm 5 lần vẫn im lặng. Phải dùng `<dialog>`/`fixed` modal React trong ứng dụng (`pendingDeleteProduct`).
  3. *Bộ đếm `<option>` dùng độ dài danh sách đã lọc*: Khi `productStatusFilter` mặc định `'PENDING_REVIEW'` và sàn có 0 sản phẩm chờ duyệt, render `Tất cả (${products.length})` gây hiểu nhầm nghiêm trọng thành `Tất cả (0)`. Phải mặc định `''` (Tất cả) và dùng `counts` tổng hợp từ SQL backend.
  4. *Không hardcode Chat ID cá nhân trong `telegram_service.ts`*: Chỉ đọc từ `env.TELEGRAM_CHAT_ID` / D1 và ghi trạng thái `[TG_UNCONFIGURED]` rõ ràng vào log leo thang thay vì fail-silent.

### ISSUE-365: Khóa Cột `chat_messages` (`sender_member_id`/`sender_display_name`) & Thứ Tự Match `/api/admin/messages/:id/ai-draft` Trong `_worker.ts` (02/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 526)**:
  1. *Tên cột bảng `chat_messages` (Migration `0059`)*: D1 lưu người gửi ở `sender_member_id` và `sender_display_name` (KHÔNG phải `sender_id`/`sender_name`). Nhờ test tích hợp mock `test_ai_dot2_automation.ts` mà phát hiện sớm 2 câu `SELECT` nhầm tên cột trước khi deploy.
  2. *Thứ tự prefix route trong `functions/_worker.ts`*: Khối `/api/admin/messages/*` gọi `pathname.startsWith('/api/admin/messages/')` nên mọi endpoint mở rộng như `/api/admin/messages/:id/ai-draft` BẮT BUỘC phải đặt **phía trước** khối router `messagesRouter`.
  3. *Dự phòng an toàn khi thiếu `GEMINI_API_KEY`*: Trong môi trường chưa gắn secret `GEMINI_API_KEY`, hệ thống AI phải trả trạng thái `gemini_configured: false` kèm mẫu dự phòng an toàn (Rule Engine + giữ nguyên `PENDING_REVIEW` / leo thang Admin), tuyệt đối không làm hỏng luồng chat hay duyệt tay.
  4. *Bảng `sellers` dùng `reputation_score`, KHÔNG phải `trust_score`*: Trên D1 thực tế, `members` mới có cột `trust_score`, còn bảng `sellers` lưu uy tín ở `reputation_score` (`sellerCols` đã đối soát bằng `PRAGMA table_info(sellers)`). Truy vấn nhầm `s.trust_score` khiến `POST /api/admin/seller-products/ai-scan-pending` lỗi `HTTP 500 SQLITE_ERROR` và phải đồng bộ mock test chặt theo schema thật.

### ISSUE-364: Bẫy Thiếu Route Worker `reset-password` (`405`), Nút Nạp Ví Ảo Client-Only & `OrdersModule` Bỏ Quên `seller_orders` (02/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 525)**:
  1. *Pages Function không tự hoạt động nếu `functions/_worker.ts` chưa import & match*: Dù `functions/api/admin/members/[id]/reset-password.ts` tồn tại, dự án dùng `_worker.ts` điều phối tập trung nên mọi file API mới hoặc route lồng nhau bắt buộc phải được import và gắn điều kiện trước khối `else` tổng quát (`/:id`).
  2. *Không dùng nút nạp thử chỉ sửa `localStorage` và luôn tách route checkout `sprod_*`*: Tuyệt đối không giữ nút sửa `wallet_balance` chỉ ở client; mọi thao tác ví Core với sản phẩm gian hàng (`isSellerProduct`) phải gọi `/api/seller-orders/multi` + `/pay-core` để D1 là nguồn chân lý duy nhất.
  3. *Kiểm tra cả `seller_orders` khi hợp nhất đơn cho Admin*: Khi toàn bộ giao dịch hiện tại đi qua gian hàng (`seller_orders` / `seller_parent_orders`), `/api/sync` phải gộp cả `orders` cũ lẫn `seller_orders` thay vì chỉ đọc bảng `orders` trống.

### ISSUE-363: Bẫy 3 Nhánh Sync Không Chắn Tuyến `/seller`, Thiếu `MOMO_DIRECT` Ở Modal "Mua Ngay" (`ProductCheckoutModal`) & Cờ SW Cache `v12` (02/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 524)**:
  1. *Chặn tuyến `/seller` ở MỌI điểm kích hoạt sync/balance*: Ngoài `setupSyncListeners()`, cả `BroadcastChannel('pine_data_sync')`, `checkUserDepositStatus()` trong `dataService.ts` và `subscribeCrossTabEvents()` trong `App.tsx` đều có thể kích hoạt `syncWithCloudflareKV()` / `refreshCurrentUserBalance()` nếu không kiểm tra `isSellerPortalRoute()` + kiểm tra `logoutEpoch`/`sessionGeneration`/`expectedUserId`. Thêm vào đó, `<AuthModal onSuccess>` không được phát đè `WALLET_UPDATED` ngay sau khi `saveSession()` đã phát `AUTH_UPDATED`, và `GET /api/auth/me` bắt buộc trả `Cache-Control: no-store, no-cache, must-revalidate, private`.
  2. *Đồng bộ kênh thanh toán MoMo cho cả "Mua ngay" lẫn "Giỏ hàng"*: Khi thêm cổng thanh toán mới cho gian hàng (`MOMO_DIRECT`), bắt buộc gắn cờ khả dụng (`seller_momo_available`) từ D1 (`loadAllStoreProductsD1`) qua `/api/sync-lite` vào cả **hai** luồng checkout: `CartDrawerModal`/`PublicStoreView` VÀ `ProductCheckoutModal` (kèm hiển thị nút bị vô hiệu + gợi ý tối thiểu `1.000đ` khi đơn `< 1.000đ`, tránh hiện nhầm thông báo "chỉ hỗ trợ Ví Core").
  3. *Đồng bộ tên cache SW trong test*: Khi tăng `CACHE_NAME` ở `public/sw.js` (`pine-mall-pwa-v13`) để trình duyệt cũ xả cache JS, đồng thời cập nhật assertion ở `test_seller_portal_standalone.ts`.

### ISSUE-362: Bẫy Chung `try/catch` 3 Tầng Storage A1, Ghi Ngược Trong `getCurrentUser()`, Sync Mall Chặn `/seller`, Thiếu CSP `worker-src blob:` & Build Bẩn Lệch `X-Build-Id` (02/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 523)**:
  1. *Cô lập từng tầng lưu trữ khi ghi/xóa phiên (`dataService.ts`)*: Đặt `localStorage`, `sessionStorage` và `document.cookie` trong cùng 1 `try/catch` khiến lỗi `QuotaExceededError` ở `localStorage` làm rớt luôn phần ghi `sessionStorage` và `cookie` phía sau — F5 lập tức phục hồi nhầm tài khoản cũ. Luôn bọc riêng `try/catch` từng tầng, bỏ bản sao thừa `pine_persistent_account`, tự dọn cache nặng khi gặp `QuotaExceededError` và xóa cả cache theo tài khoản (`pine_orders`, `pine_claimed_giveaways`, `pine_admin_*`, `pine_my_mission_rewards_v1`) khi đổi phiên/đăng xuất. Cấm tuyệt đối gọi hàm ghi lại storage bên trong hàm đọc `getCurrentUser()`.
  2. *Chặn đồng bộ Mall chạy đè trên Seller Portal (`/seller`)*: `syncWithCloudflareKV()` và `refreshCurrentUserBalance()` không được chạy khi `pathname` thuộc `/seller` hoặc `/en/seller`, tránh tranh chấp kết nối và ghi đè trạng thái với `/api/seller/me`.
  3. *Bắt buộc `worker-src 'self' blob:` trong `public/_headers`*: `canvas-confetti` mặc định bật `useWorker: true` (tạo Web Worker từ `blob:`). Nếu CSP không khai báo `worker-src`, Chrome fallback về `script-src` và chặn `blob:` kèm ConsoleError ngay sau khi đăng nhập thành công.
  4. *Clean Git Build (`--require-clean`)*: Mọi lệnh deploy `deploy`, `deploy:admin`, `deploy:all` phải chạy `build -- --require-clean` sau khi commit sạch toàn bộ mã nguồn + evidence/logs để `X-Build-Id` trên Edge phản ánh chính xác commit SHA thực.

### ISSUE-361: Bẫy `AbortError` Nuốt `loading: false` Trên `/seller`, Tràn Cookie `pine_auth_user` > 4 KB, Claim IPN Không Nguyên Tử & Nhầm `settledCount === 0` Với `anyManualCode` (02/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 522)**:
  1. *`SellerPortalApp.tsx` thoát sớm khi `ctrl.abort()` hết giờ 10s*: Nhánh `catch` kiểm tra `if (err?.name === 'AbortError') return;` mà không phân biệt abort do timeout với abort do unmount/chuyển tab, khiến `sellerSnapshot.loading` kẹt `true` vĩnh viễn. Luôn dùng cờ `didTimeout` riêng để hạ `loading = false` và hiển thị `bootstrapError` + nút Thử Lại.
  2. *Cookie `pine_auth_user` chứa mảng `orderHistory`/`transactions` vượt giới hạn 4096 bytes*: Khi vượt ngưỡng cookie, trình duyệt bỏ qua bản ghi cookie mới khi đổi tài khoản, dễ giữ phiên tài khoản cũ. Luôn chỉ lưu payload rút gọn (< 1 KB) trong `pine_auth_user` (`buildCompactCookieUser`), đồng thời xóa nguyên tử 3 tầng lưu trữ trước khi ghi `saveSession`, gắn `sessionGeneration` chặn `refreshCurrentUserBalance()` ghi đè ngược, và theo dõi `session_token` trong `App.tsx`.
  3. *Atomic claim `processMomoIpnWebhook` & phân biệt `anyManualCode`*: Kiểm tra idempotency bằng `SELECT` trước khi tất toán dễ bị race khi 2 IPN trùng tới cùng lúc — phải `INSERT OR IGNORE ... VALUES (..., 'PROCESSING', ...)` ăn theo `UNIQUE INDEX idx_smt_gateway_trans_id` trước tiên. Khi `outcome.settledCount === 0`, CHỈ đánh dấu `DUPLICATE_PAYMENT`/`REFUND_REQUIRED` khi `!outcome.anyManualCode` (vì đơn chờ cấp mã thủ công `anyManualCode = true` cũng có `settledCount = 0` dù khách đã thanh toán hợp lệ).
  4. *Tránh dùng `window.prompt`/`window.confirm` ở panel Admin/Seller*: Hộp thoại native hay bị auto-dismiss trên trình duyệt tự động; luôn dùng `<dialog>`/`fixed` modal song ngữ trong ứng dụng.

### ISSUE-360: Bẫy `tsconfig.homepage.json` Chỉ Quét 4 File Gây Lọt Lỗi Import Icon `Zap` & Lệch Cột `orders` Khi Khởi Tạo Từ `schema.sql` (01/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 519)**:
  1. *Phạm vi hẹp của `tsconfig.homepage.json`*: File này chỉ `include` 4 tệp cấu hình trang chủ; không kiểm tra `UniversalMallView.tsx`, `VouchersModule.tsx` hay `ShopeeCouponModal.tsx`. Khi thêm icon `<Zap />` vào `UniversalMallView.tsx`, `tsconfig.homepage.json` báo exit `0` nhưng trình duyệt văng `ReferenceError: Zap is not defined`. **Khắc phục:** Sau mọi chỉnh sửa frontend, luôn chạy kèm `npx tsc --noEmit` kiểm tra lỗi trong đúng các file đã sửa VÀ kiểm thử trình duyệt thật trước khi báo cáo.
  2. *Khởi tạo D1 local từ `schema.sql` thiếu cột `orders.status` / `orders.delivered_codes`*: `functions/api/auth/me.ts` truy vấn trực tiếp `orders.status` & `orders.delivered_codes` trong khi `schema.sql` cũ thiếu 2 cột này (chỉ `ensureOrdersSchema` thêm khi tạo đơn). **Khắc phục:** Đã bổ sung cột vào `schema.sql` và ghi nhận kiểm tra trước khi chạy E2E trên D1 mới.

### ISSUE-359: Bẫy Nhầm `/api/products` Với `/api/sync-lite` Cho Thẻ Sản Phẩm Sàn Tổng & Cold DB Thiếu Cột `holiday_opt_in` (01/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 518)**:
  1. *Nguồn dữ liệu thật của `UniversalMallView`*: Lưới Flash Sale và Sản phẩm đa ngành trên `/` đồng bộ từ `GET /api/sync-lite` (`loadAllStoreProductsD1` trong `functions/services/d1_service.ts`), KHÔNG dùng `/api/products`. Nếu chỉ gắn `seller_banner_preset` ở `/api/products` thì ngoài trang chủ `/` sẽ không hiện khung thẻ lễ hội. Luôn cập nhật đồng bộ cả `loadAllStoreProductsD1` + `sync-lite.ts` lẫn `/api/products`.
  2. *Tách `banner_preset` (Brand fallback) khỏi `holiday_preset` + `holiday_opt_in`*: Không ghi đè trực tiếp ID lễ hội vào `sellers.banner_preset` mà lưu riêng `holiday_preset`, `holiday_opt_in`, `holiday_fx_enabled` (Migration `0064_storefront_holiday_themes_v1`) để khi Admin tạm tắt toàn sàn hoặc ngoài khung giờ hẹn, shop tự động rơi về chính chủ đề thương hiệu đã chọn mà không làm mất thiết lập của Seller.
  3. *Bảo vệ cold DB trong `loadAllStoreProductsD1`*: Vì `sync-lite` truyền `skipSchemaCheck: true`, nếu `sellerPromise` trả `null` trên D1 chưa chạy Migration `0064`, bắt buộc gọi `ensureMarketplaceSchema(db)` và truy vấn lại một lần để không bao giờ trả rỗng sản phẩm gian hàng.

### ISSUE-358: Bẫy Lặp Chặn/Mở Chat Bào Điểm Buyer, Khóa SePay Admin Lặp Phạt Theo Timestamp, TOCTOU Pair Cap & Thiếu `sellers.reputation_updated_at` Trên Cold DB (01/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 517)**:
  1. *Vòng lặp `block -> unblock -> block` trong chat (`CHAT_BLOCKED_BY_SELLER`)*: Trước đây chỉ kiểm khóa theo `blockCount` hoặc từng lần gọi `blockConversation`, nên Seller có thể bấm Chặn → Mở khóa phòng → Chặn lại liên tiếp để trừ `-3` điểm Buyer không giới hạn. Bắt buộc dùng cửa sổ cặp âm **`CHAT_BLOCK_COOLDOWN_DAYS = 30`** trong `applyTrustScoreChange` (tối đa 1 lần `-3`/30 ngày/cặp) và bỏ qua trừ điểm khi phòng đã `BLOCKED`.
  2. *Khóa SePay bởi Admin (`POST /api/admin/seller-sepay/:sellerId/lock`) dùng timestamp trong `idempotencyKey`*: Tạo khóa mới mỗi lần gọi khiến admin bấm khóa 2 lần trừ `-15` đến 2 lần (`75 -> 60 -> 45`). Phải chuyển sang cập nhật nguyên tử `SET admin_locked = ?, ... WHERE seller_id = ? AND COALESCE(admin_locked, 0) = 0` (với tham số `seller_id` ở vị trí cuối tương thích cả D1 lẫn regex mock test) và chỉ phạt 1 lần trên chuyển trạng thái `0 -> 1` với key cố định `sepay_admin_locked:${sellerId}:lock_${lockSeq}`.
  3. *TOCTOU pair cap, silent `.catch(() => {})` & sai lệch biên điều chỉnh `[-50, 50]`*: Kiểm tra đếm cặp trước rồi mới `UPDATE` dễ trượt khi chạy song song 5 request cùng lúc — bắt buộc gộp đếm trần vào chính câu `INSERT OR IGNORE INTO trust_score_logs (...) SELECT ... WHERE (SELECT COUNT(*) ...) < ?` và đọc/cộng điểm tương đối trong DB; luôn dùng `logTrustHookFailure` thay `.catch(() => {})`; kiểm tự giao dịch qua `sellers.owner_member_id` & `seller_subaccounts` (`isSelfDealingPair`); và khóa chung hằng `ADMIN_ADJUST_MIN_DELTA = -50` / `ADMIN_ADJUST_MAX_DELTA = 50`.
  4. *Cold DB & Wrangler Windows CLI*: Base `CREATE TABLE IF NOT EXISTS sellers` trong `d1_service.ts` thiếu cột `reputation_updated_at` nên phải thêm vào schema gốc lẫn `ensureTrustSchemaReady`; ngoài ra `cmd /c npx wrangler d1 execute --command` trên Windows ngắt chuỗi tại `\n`, vì vậy `scripts/verify-and-apply-d1-migrations.mjs` luôn gom DDL thành batch qua file `--file=`.

### ISSUE-357: Bẫy `reputation_score || 100` Ẩn Điểm `0`, Độ Lệch Return Shape `adminAdjustTrustScore` (`ok` vs `applied`) & Thiếu `partner_trust` Trên `ConversationContextPayload` (01/12/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 516)**:
  1. *Dùng `reputation_score || 100` trên UI*: Giá trị `0` (falsy trong JavaScript) bị ép hiển thị thành `100 / 100`. Bắt buộc dùng `??` hoặc `resolveTrustScore()` (`src/utils/trustTier.ts`) để bảo toàn đúng số `0` (`HIGH_RISK`).
  2. *Lệch tên trường kết quả giữa `adminAdjustTrustScore` (`{ ok, scoreBefore, scoreAfter }`) và handler `POST /api/admin/trust/adjust` (`!result.applied`)*: Dẫn tới trả sai HTTP `404` ngay cả khi cập nhật DB thành công. Luôn kiểm tra `result.ok` kèm kiểm thử tích hợp thực tế cho cả `GET` và `POST`.
  3. *Quyền hạn `TRUST_MANAGE`*: Chỉ cấp qua `SUPER_ADMIN`, `OWNER_MASTER`, API Key có `TRUST_MANAGE`/`ADMIN_FULL`, hoặc `members.admin_scopes`; tuyệt đối không đưa vào `ADMIN_DEFAULT_OPERATIONAL_SCOPES` để ngăn Admin thường tự nâng điểm uy tín.
  4. *Lệch ngưỡng phân hạng `getTrustTierInfo` (`functions/services/trust_service.ts`) so với `getClientTrustTier` (`src/utils/trustTier.ts`)*: Backend từng dùng `[90, 70, 50, 30]` làm điểm `70` (mặc định của Buyer) hiển thị `Tin Cậy / Trusted` trong khung chat thay vì `Tiêu Chuẩn / Standard`. Đã đồng bộ về `[90, 75, 60, 40]` và khóa test tại mọi điểm biên (`90, 75, 70, 60, 59, 40, 39, 0`).

### ISSUE-356: Khóa Phòng Chat Từ Buyer/Seller Không Có Nút Mở Khóa Vì `unblockConversation` & `ChatThreadPane` Chỉ Cho `ADMIN` (30/11/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 515)**:
  - `ChatThreadPane` đã gắn nút Chặn/Khóa (`Ban`) cho cả Buyer và Seller, nhưng `unblockConversation` chặn `403 ADMIN_REQUIRED` cho mọi non-Admin, còn `MessagesCenterView` / `SellerMessagesTab` / `QuickChatWidget` không truyền `onUnblockConversation` và `ChatThreadPane` giới hạn `viewerRole === 'ADMIN'`.
  - Quy tắc chuẩn: Chỉ bên trực tiếp khóa phòng (`conv.blocked_by_role === actor.role`) hoặc `ADMIN` có `canBlockUnblock` mới được mở khóa; khóa từ `ADMIN` hoặc đối phương luôn trả `403` (`ADMIN_LOCK_CANNOT_BE_SELF_UNBLOCKED` / `ONLY_BLOCKER_CAN_UNBLOCK`). Trên UI, nút `Mở khóa phòng` phải hiện ở cả tiêu đề lẫn ngay trong khung banner đỏ phía dưới để người khóa dễ thấy ngay.

### ISSUE-355: 3 Route `SYSTEM_SETTINGS_UPDATE` Còn Trả `401`, `git grep` Thiếu Quét Untracked, Thiếu Cột `members.admin_scopes` (0062) & Race Hai Chiều Global↔Scoped Sweep (30/11/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 514)**:
  1. *Nhánh `!auth.authorized` trả cứng `401`*: `ai-generate-image.ts`, `ai-suggest.ts`, `upload-image.ts` phải trả `auth.statusCode || 401` để thiếu quyền trả `403` và thiếu token trả `401`.
  2. *`scripts/check-rule10-secrets.cjs` dùng `git grep`*: Bị lỗi ngoài `.git` và bỏ sót file untracked; luôn quét thẳng bằng Node `fs` (loại `.git`, `node_modules`, `dist`, binary).
  3. *`verifyAdminAuth` đọc `members.admin_scopes` khi chưa có Migration `0062` & fallback `parseScopes`*: Phải có Migration `0062_member_admin_scopes_v1` (`admin_scopes TEXT NOT NULL DEFAULT ''`) và `parseMemberAdminScopes` fail-closed `[]` cho JSON sai định dạng.
  4. *TOCTOU giữa `global_billing_sweep` và scoped sweep*: Scoped sweep phải lấy lock `lockKey` trước rồi kiểm tra lại `global_billing_sweep` (release trong `finally` nếu global đang giữ), và global sweep chủ động bỏ qua các seller/buyer đang có lock scoped hoạt động.

### ISSUE-354: Bẫy `verifyAdminAuth` Bước 3 Cho JWT `ADMIN` Qua `SELLER_SEPAY_MANAGE`, Hồi Sinh Thuê Bao `CANCELLED`, `ack-cut` Trên `ACTIVE` & Scoped Sweep Thiếu Lock (29/11/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 513)**:
  1. *`verifyAdminAuth` bước 3 từng cấp `scope: 'FULL'` cho cả `ADMIN` thường*: Mọi endpoint truyền `requiredScope` nhạy cảm như `SELLER_SEPAY_MANAGE` không chặn được JWT `ADMIN` thường và trả nhầm `401` thay vì `403` cho API Key/Admin thiếu quyền. Bắt buộc kiểm `ADMIN_DEFAULT_OPERATIONAL_SCOPES` (allowlist 22 scope vận hành đã rà soát qua 155 call site) và trả `statusCode: 403` khi `ADMIN` thường (hoặc API Key thiếu scope) gọi các scope đặc quyền/tài chính (`SELLER_SEPAY_MANAGE`, `API_KEYS_FULL`, `SYSTEM_SETTINGS_FULL`, `SYSTEM_SETTINGS_UPDATE`, `AUTOMATION_CENTER_FULL`, `SECURITY_LOGS_FULL`, `ADMIN_FULL`, `MESSAGES_OVERSIGHT`) hoặc scope mới chưa được cấp phép.
  2. *Thiếu máy trạng thái cuối `CANCELLED` & trạng thái `acknowledgeShopCut` (#126)*: `adminSetBillingSubscriptionStatus` không kiểm trạng thái gốc, nhánh `ACTIVE` quên xóa `shop_cut_acknowledged_at`, và `AdminDailyBillingSubPanel` gộp `PAUSED || CANCELLED` hiện nút Mở lại. Đồng thời `acknowledgeShopCut` & `SellerDailyBillingManager` cho phép đánh dấu cắt ngay trên `ACTIVE`/`EXPIRING_SOON`. Bắt buộc chặn `HTTP 409` khi thoát `CANCELLED`, chỉ cho phép `ack-cut` ở `OVERDUE_CUT_REQUIRED`, xóa `shop_cut_acknowledged_at = NULL` khi mở lại `ACTIVE`, và ẩn nút tương ứng trên UI.
  3. *Scoped sweep (`{sellerId}`/`{buyerMemberId}`) bỏ qua `acquireBillingSweepLock`*: Khóa theo key phân vùng (`seller_billing_sweep:<sellerId>`, `buyer_billing_sweep:<buyerMemberId>`, `scoped_billing_sweep:<sellerId>:<buyerMemberId>`) + kiểm tra `global_billing_sweep` đang chạy để loại bỏ race gửi trùng cảnh báo khi nhiều tab mở đồng thời.
  4. *Bằng chứng Rule 10 phải tái lập được từ script trong repo*: Không xuất log chỉ chứa chữ tĩnh `RULE10_DONE`; phải giữ `scripts/check-rule10-secrets.cjs` (`npm run check:rule10`) sinh ra `docs/rule10_scan.log` với đầy đủ kết quả quét 3 pattern.

### ISSUE-353: Bẫy `resume` Miễn Phí Trên `ACTIVE`, Webhook Mặc Định Chưa Lưu Cài Đặt, Trùng Chu Kỳ Thiếu `UNIQUE`, Trả Muộn Memo Cũ & Sai Lệch CRLF/LF Trong `tsc_full_check.log` (29/11/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 512)**:
  1. *Webhook mặc định `["order.paid"]` chỉ auto-upgrade khi Shop lưu `#/billing`*: Nếu Shop có webhook Affiliate mặc định nhưng chưa từng lưu cài đặt `#/billing`, `dispatchBillingAlert` bị `dispatchSupplierFulfillmentWebhook` bỏ qua (`continue`). Phải tự nâng cấp `['order.paid']` → `['order.paid', 'billing.*']` tại cả `validateProductBillingConfig` và `dispatchBillingAlert` khi `webhook_ids` rỗng, trong khi vẫn tôn trọng webhook tùy chỉnh khác.
  2. *`POST /api/seller/billing/subscriptions/:id/resume` thiếu kiểm tra `status`*: Bấm `resume` trên `ACTIVE` trước đây tự cộng thêm 1 chu kỳ miễn phí. Bắt buộc chặn `409 Conflict` đối với `ACTIVE`, `EXPIRING_SOON`, `CANCELLED` và bảo toàn hạn tương lai / đánh dấu `OVERDUE` cũ thành `WAIVED` khi Shop mở lại từ `PAUSED` hoặc đã cắt.
  3. *Chống trùng chu kỳ ở DB & Lock quét trên Cloudflare Pages*: Thiếu `UNIQUE(subscription_id, cycle_no)` và partial unique index `WHERE status = 'PENDING'` cho phép race condition giữa Cron sweep và `/next-cycle` tạo trùng kỳ. Bổ sung Migration `0061_billing_cycle_uniqueness_and_lock_v1`, bảng `billing_sweep_locks` + `acquireBillingSweepLock`, bắt lỗi `UNIQUE` idempotent và thêm `.github/workflows/billing-sweep-cron.yml` (`CRON_SECRET` trên GitHub Secrets khớp Cloudflare Pages env) do Pages không hỗ trợ `[triggers] crons` trong `wrangler.toml`.
  4. *Trả muộn kỳ cũ bằng `invoice_memo_code` cũ làm vống `next_due_at`*: Khi đã có kỳ `PENDING`/`OVERDUE` mới hơn mà khách trả kỳ cũ, `settleSubscriptionCycleFromSepay` trước đó vẫn nhảy `next_due_at` tới tương lai khiến hiển thị lệch với hạn bị sweep dùng để chốt cắt. Phải neo `next_due_at` & `current_period_*` đúng theo kỳ chưa trả cũ nhất còn lại (`remainingUnpaid[0]`) và không phát `service_resumed` nếu vẫn còn kỳ quá hạn chạm ngưỡng cắt.
  5. *Xuất `docs/tsc_full_check.log` trên Windows*: Tuyệt đối không dùng `%ERRORLEVEL%` trong 1 lệnh `&` không bật `cmd /v:on` (làm ghi nhầm `exit=0`), phải kèm Section 1 `--listFiles` + UTC + `full_tsc_exit=2`, và luôn đọc kích thước blob LF trong Git (`git cat-file -s :docs/...`) thay vì kích thước CRLF working copy Windows.

### ISSUE-352: Bẫy `events: ["order.paid"]` Trên Webhook Mặc Định, Nhảy Cóc/Kẹt `due_at` Trong `POSTPAID_DAILY` & Thiếu `billing_*` Trong `loadAllStoreProductsD1` (29/11/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 509)**:
  1. *Webhook mặc định chỉ đăng ký `order.paid` khiến `dispatchBillingAlert` bị `SKIPPED`*: `dispatchSupplierFulfillmentWebhook` (`supplier_connector_service.ts:677`) lọc bỏ mọi event không có trong `events_json` (và không có `'*'`). Vì `SellerAffiliateManager.tsx` tạo webhook mặc định `['order.paid']` và `SellerDailyBillingManager.tsx` thiếu selector `webhook_ids`, cảnh báo cắt dịch vụ `billing.cycle_overdue_cut_required` lẫn `billing.test_alert` bị bỏ qua. Phải hỗ trợ khớp `'billing.*'`, tự động gán `'billing.*'` vào `events_json` khi lưu cài đặt Webhook trong `#/billing`, và cho phép chọn `webhook_ids` trực tiếp trên UI.
  2. *Tính `next_due_at` & `newDueAt` sai khi trả đúng hạn cho `PREPAID_CYCLE` / `POSTPAID_DAILY`*: Ở bản `4655439`, trả kỳ #2 đúng hạn trong `PREPAID_CYCLE` bị cộng dư thêm `intervalH` lên cuối kỳ #3, còn `POSTPAID_DAILY` giữ `current_period_end` kỳ #1 khiến kỳ #2 sinh ra đã có `due_at` ở quá khứ. Luôn tịnh tiến đúng 1 chu kỳ mỗi kỳ thanh toán, ghi nhận kỳ #1 `PAID` khi đơn gốc đã trả tiền, và kiểm đếm `postpaid_max_unpaid_cycles` trước khi chốt `OVERDUE_CUT_REQUIRED`.
  3. *Đồng bộ projection `sync-lite` (`loadAllStoreProductsD1`), `POST /api/seller-orders` & `MANUAL_SERVICE`*: Khi thêm trường hiển thị sản phẩm mới bắt buộc cập nhật cả 3 nguồn (`GET /api/products/:id`, `GET /api/stores/:slug/products`, và `loadAllStoreProductsD1` tại `d1_service.ts`); mọi luồng mua đơn shop (`/api/seller-orders` và `/api/seller-orders/multi`) đều phải hỗ trợ `MANUAL_SERVICE` (`stock_quantity`) và `enrollPaidOrderIntoDailyBillingIfApplicable`.

### ISSUE-351: Bẫy `min-h-[520px]` Tràn Khung Nhắn Tin Trên Laptop `1366×768`, Đứt Chuỗi `flex-1 min-h-0` & Narrowing TS2367 Trong JSX (29/11/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 504)**:
  1. *Đặt cứng `min-h-[520px]` kết hợp Sticky Header + Breadcrumb + Footer (`~195px`)*: Trên trình duyệt laptop `1366×768` mở thanh bookmark (~`630–660px` viewport thực), `min-h-[520px]` làm khung chat cao hơn cửa sổ và cắt mất thanh soạn tin bên dưới. Giải pháp chuẩn là chuyển `/messages`, `/seller#/messages` và Admin `#/messages` sang App-Shell `h-dvh overflow-hidden flex flex-col` với chuỗi `flex-1 min-h-0` xuyên suốt từ gốc đến khung chat, đồng thời ẩn Sticky Search/Sub-nav/Breadcrumb/Footer ở `/messages`.
  2. *TS narrowing `TS2367` khi kiểm tra `subView === 'messages'` bên trong nhánh `!isMessagesAppShell`*: TypeScript thu hẹp union `subView` ngay khi guard phủ định ở ngoài, báo lỗi `TS2367` nếu nhánh con vẫn so sánh `subView === 'messages'`. Cần loại bỏ nhánh thừa ở bên trong guard phủ định.

### ISSUE-350: Bẫy `so.escrow_status` Không Tồn Tại Trên `seller_orders`, Tham Số `requiredRole` Của `verifyStoreApiAccess` & Cờ `--d1` Ghi Đè Binding Ở Wrangler E2E (29/11/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 503)**:
  1. *`seller_orders` không có cột `escrow_status` (`d1_service.ts:1066`)*: `escrow_status` chỉ nằm trên bảng `orders` (sàn cũ), còn `seller_orders` dùng cột `status` (`REPORTED`, `DISPUTED`) kết hợp bảng `seller_disputes`. Truy vấn `so.escrow_status` trong `messaging_service.ts` gây lỗi `SQLITE_ERROR: no such column: so.escrow_status`. Đã sửa về `UPPER(so.status) IN ('REPORTED', 'DISPUTED')`.
  2. *`verifyStoreApiAccess` chỉ nhận `requiredRole?: 'ANY' | 'MANAGE_STOCK' | 'OWNER'` (`store_api_service.ts:106`)*: Tuyệt đối không truyền `requiredRole: 'VIEW_ORDERS'` — phải truyền `'ANY'` rồi kiểm tra `storeAuth.role` bên trong `messaging_service.ts` (`OWNER`: cả `BUYER_SELLER` & `SELLER_ADMIN`; `VIEW_ORDERS`: chỉ `BUYER_SELLER`; `MANAGE_STOCK`: chặn `403`).
  3. *Truyền `--d1 DB=47webdanganh` vào `wrangler pages dev` khi test E2E cục bộ*: `wrangler.toml` đã khai báo `database_id = "f1c32d22-9ad3-41a7-93a4-e9025240c6b2"`; thêm `--d1 DB=47webdanganh` làm `pages dev` tạo file SQLite local khác với `wrangler d1 execute 47webdanganh --local`. Cần bỏ `--d1` khi chạy chung `--persist-to`.

### ISSUE-349: Bẫy `d1.batch()` Trong Mock Unit Test Thiếu `.results`, Sliding Window Rate Limit SePay & Tải Chéo Trang Chủ Trên `/seller` (28/11/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 500)**:
  1. *Mock `D1Database.batch()` trong `test_multi_industry_seller_10_images.ts` gọi `.run()` thay vì `.all()`*: Khi tối ưu `verifyStoreApiAccess` (`functions/services/store_api_service.ts`) gộp 3 câu `SELECT` (`members`, `sellers owner`, `seller_subaccounts`) vào 1 RTT `env.DB.batch([...])`, Cloudflare D1 thật trả `[{ results: [...] }]`, còn mock SQLite trong test chỉ trả `{ success: true, meta }` không có mảng `.results`. Nếu kiểm `if (!memRow)` ngay mà không kiểm `Array.isArray(memEntry?.results)`, test fail `401`. Phải luôn kiểm `if (memEntry && Array.isArray(memEntry.results))` rồi fallback cleanly sang `verifyMemberAuth`.
  2. *Gói trang chủ `/api/sync-lite` + `queryGames` chạy ngầm trên `/seller`*: `App.tsx` chạy `syncBrandingAndContentOnly()` (tải `~260 KB`) và `queryGames()` đồng thời với bootstrap của `/seller`, làm nghẽn băng thông và tăng tải cold load của `/seller#/affiliate` ngoài PoP HKG. Phải nhánh `isSellerPortalPathname()` thoát sớm trước các fetch trang chủ và prefetch song song 4 endpoint Affiliate cùng `GET /api/seller`.
  3. *Cửa sổ trượt SePay & Xóa Webhook UI*: SePay webhook từng dùng bộ đếm `unauth_fail_count_1h` mà chưa lưu mốc bắt đầu cửa sổ (`unauth_fail_window_started_at`) và chưa trả HTTP `429` + `Retry-After`; đồng thời `SellerAffiliateManager.tsx` dùng `window.confirm` dễ bị trình duyệt/tự động hóa chặn. Phải dùng `unauth_fail_window_started_at` + modal xác nhận song ngữ (`role="dialog"`) trong ứng dụng.

### ISSUE-348: Bẫy `validateImageMagicBytes().mime`, Clone Draft Có `id: undefined`, `GET /api/vouchers` Trên D1 Lạnh & Khôi Phục Bootstrap `/seller` Khi Đăng Nhập Lại (28/11/2026)
- **Nguyên nhân gốc rễ & Bài học (Mục 497)**:
  1. *Lỗi gán object `{ mime, ext }` ở `upload.ts` & `[file].ts`*: `validateImageMagicBytes()` trả `{ mime, ext }` thay vì chuỗi `string`; gán trực tiếp vào `verifiedMime` gây crash `.split('/')`. Phải dùng `magic.mime` và `magic.ext`.
  2. *Thiếu `CREATE TABLE IF NOT EXISTS vouchers` & `uploaded_game_icons` trong `ensureSchemaUpgrades`*: `functions/api/vouchers/index.ts` không gọi `ensureSchemaUpgrades`, và `d1_service.ts` chưa tự tạo bảng `vouchers` (chỉ nằm trong `/api/migrate`), khiến `GET /api/vouchers` ném `HTTP 500 D1_ERROR: no such table: vouchers` trên D1 mới. Đã bổ sung Migration `0056_vouchers_and_icons_guard_v1` và gọi `ensureSchemaUpgrades(env.DB)` ngay trong `vouchers/index.ts`.
  3. *Phân biệt Clone Draft vs Edit trong `SellerProductEditorModal.tsx`*: Khi nhân bản sản phẩm (`{ ...p, id: undefined }`), tuyệt đối dùng `Boolean(editingProduct?.id)` cho `isEditMode` (không dùng `Boolean(editingProduct)`) để submit tạo mới (`POST`) thay vì gọi nhầm `PUT /api/seller/products/undefined`.
  4. *Phục hồi Token & Bootstrap ở `/seller`*: `App.tsx` `handleUpdateUser` phải so khớp cả `prev.session_token !== usr.session_token`, và `SellerPortalApp.tsx` cần lắng nghe `pine_auth_state_changed` (`loggedIn: true`) cùng fallback token đa nguồn (`localStorage`/`sessionStorage`/cookie/`currentUser.session_token`) để tái đồng bộ ngay sau khi đăng nhập lại.
- **Giải pháp chuẩn (Đã khóa hồi quy trong `test_multi_industry_seller_10_images.ts` — `17/17 PASS` & E2E trình duyệt 10 ảnh `0` lỗi)**:

### ISSUE-347: Vòng Lặp Tử Thần Mount–Unmount Gây Đơ Trình Duyệt Tại `/seller`, Dội Vòng Đa Tab `WALLET_UPDATED`, Nhãn `{COUNT}` Trên `/gian-hang/*`, Thiếu Xử Lý HTTP `404` & Cold-Isolate D1 Column Guard (28/11/2026)
- **Nguyên nhân gốc rễ (Root Cause — Mục 495)**:
  1. *Vòng lặp Mount–Unmount gây đơ trình duyệt trên `/seller`*: Trước Mục 495, `SellerPortalApp.tsx` gắn `<SellerCenterView>` bên trong nhánh `<SellerOnboardingLanding>` khi `isApprovedWorkspace === false`. Khi `GET /api/seller` trả `has_seller: true`, `SellerPortalApp` đổi nhánh JSX sang không gian làm việc toàn màn hình → React gỡ bỏ bản thể #1 và gắn mới bản thể #2 với state mặc định `sellerData = null, loading = true`. Ngay tại commit `0ms`, `useEffect` của bản thể #2 gọi `onPortalContextChange({ hasSeller: false, seller: null })` → `isApprovedWorkspace` sập lại về `false` → lặp vô hạn 20–30 FPS kèm bão request `GET /api/seller` làm treo cứng trình duyệt.
  2. *Xử lý thiếu HTTP `404` cho thành viên chưa mở shop*: Khi thành viên đã đăng nhập nhưng chưa có gian hàng, `GET /api/seller` trả HTTP `404` (không phải `200 { has_seller: false }`). Bootstrap trong `SellerPortalApp.tsx` bắt buộc xử lý rõ `else if (res.status === 404)` chuyển sang `hasSeller: false` mà không hiện lỗi mạng.
  3. *Bẫy dội vòng đa tab `WALLET_UPDATED` trong `App.tsx`*: `handleUpdateUser` trước đây luôn gọi `broadcastCrossTabEvent('WALLET_UPDATED')` kể cả khi được kích hoạt bị động từ `pine_user_updated` hoặc `subscribeCrossTabEvents`, gây bóng bàn đồng bộ liên tục khi mở song song tab `/seller` và `/gian-hang/*`.
  4. *Hiển thị `{COUNT}` thô, thương hiệu cũ `CodeGame.Shop` và icon 404 trên `/gian-hang/:slug`*: `UniversalMallView.tsx:2791` đọc Proxy `t.mall?.breadcrumb?.store` thiếu `{ count }` → hiển thị `CỬA HÀNG ĐA NGÀNH ({COUNT} SẢN PHẨM)`; `public/sw.js` (`v10`) pre-cache tĩnh `'/'` và `'/logo.png'`; `functions/_worker.ts` chưa có `/gian-hang/*` trong `isDynamicShellPath`; và ảnh game 404 không có fallback monogram.
  5. *Bẫy fast-path `ensureMarketplaceSchema` trên isolate lạnh*: Nếu isolate Cloudflare Worker lạnh nhận request trực tiếp vào `/api/stores/:slug` trước khi chạy `ensureSchemaUpgrades`, fast-path trả sớm khi bảng `seller_disputes` đã tồn tại sẽ bỏ qua cột mới `banner_preset`/`pinned_notice` trên bảng `sellers`.
- **Giải pháp chuẩn (Đã khóa hồi quy trong `test_seller_portal_standalone.ts` — `39/39 PASS`)**:
  - **Single-Source Bootstrap**: Chỉ `SellerPortalApp.tsx` gọi duy nhất 1 lần `GET /api/seller` theo chuỗi nguyên thủy `currentUserId` (có `AbortController` + timeout 10s + xử lý `404`/`401`), hiển thị khung skeleton sạch khi đang tải và truyền `initialBootstrap={sellerSnapshot}` xuống `SellerCenterView.tsx` (kèm chốt chặn `if (loading && !sellerData) return;` và `if (snapshot.loading && !snapshot.hasSeller && prev.hasSeller) return prev;`).
  - **Opt-In Broadcast**: `handleUpdateUser(usr, { broadcast?: boolean })` chỉ phát `WALLET_UPDATED` khi `options?.broadcast === true` (các listener bị động truyền `{ broadcast: false }`).
  - **Storefront SSR + SW v11 + Cold Guard**: Đổi breadcrumb sang `t('mall.breadcrumb.partnerStore')`, thêm `/gian-hang/*` & `/en/gian-hang/*` vào SSR `_worker.ts`, nâng `sw.js` lên `codegame-pwa-v11`, thêm kiểm tra `pragma_table_info('sellers')` ngay trong `ensureMarketplaceSchema`, và dùng `resolveProductCoverImage` + `onError` monogram fallback trên `PublicStoreView.tsx`.

### ISSUE-346: Bẫy Xung Đột Prefix `wcg_*` Với `storageMigration.ts`, Ghim Edge Cache `s-maxage=3600` Ở SSR HTML & Bảo Vệ Tính Từ Tiếng Anh `"6 Core Pillars"` Khi Đổi Đơn Vị Tiền `coreUnitName` (28/11/2026)
- **Nguyên tắc & Bẫy cần tránh (Mục 494)**:
  1. *Xung đột tên khóa `localStorage` với cơ chế tự động đổi tên `wcg_* -> pine_*`*: Script khởi động trong `index.html` và `src/utils/storageMigration.ts` quét và di trú toàn bộ khóa `localStorage` bắt đầu bằng `wcg_` sang `pine_*`. Vì vậy khóa cache thương hiệu phía trình duyệt **bắt buộc dùng tên `pine_brand_identity_cache_v1`** (trong khi khóa SSOT trong D1 `system_settings` giữ chuẩn hệ thống `wcg_brand_identity_v1`).
  2. *Ghim cache SSR HTML làm chậm cập nhật tên sàn trên `<title>`/OG/JSON-LD*: Trước Mục 494, `renderSeoHtml` trong `functions/_worker.ts` trả `Cache-Control: public, max-age=300, s-maxage=3600` khiến đổi tên sàn trong Admin có thể bị kẹt tới 1 giờ ở CDN PoP. Đã đổi sang `Cache-Control: public, max-age=0, must-revalidate` + `CDN-Cache-Control: no-store` + `X-Catalog-Epoch` kèm tiêm tức thì `window.__WCG_BRAND__` (Zero-FOUC) cho cả trang khách và `/admin`.
  3. *Bảo vệ tuyệt đối tính từ tiếng Anh `"Core"` và tên cột/route/enum kỹ thuật*: Khi người dùng đổi đơn vị tiền tệ ví từ `"Core"` sang `"Xu"`/`"Point"`/`"Coin"`, chỉ nội suy khóa hiển thị qua `{coreUnit}` và `formatCore()`. Tuyệt đối giữ nguyên cột D1 (`price_core`, `fee_debt_core`), đường dẫn API (`/pay-core`), giá trị enum (`currencyMode: 'VND' | 'CORE'`), và chuỗi tiếng Anh `en.solutions.pillarsTitle = "6 Core Pillars of Our Architecture"` (đã khóa hồi quy bởi bộ test `scripts/tests/test_brand_identity_sync.ts`).
  4. *Loại trừ tĩnh `/manifest.json` trong `public/_routes.json` & Bản ghi kế thừa `CodeGame.Shop` trên D1 live*: Nếu giữ `"/manifest.json"` trong danh sách `exclude` của `public/_routes.json`, Cloudflare Pages phục vụ file tĩnh `dist/manifest.json` và bỏ qua `_worker.ts`; tương tự nếu `wcg_brand_identity_v1` chưa từng được lưu, `extractBrandFromSettingsMap` phải lọc các tiêu đề kế thừa cũ (`CodeGame.Shop`, `/logo.png`) trong `wcg_admin_content_v4` để không làm hồi sinh thương hiệu cũ. Đã khóa hồi quy bằng test #10 & #11 trong `test_brand_identity_sync.ts`.
  5. *Bẫy `ETag` trùng giữa 2 bản deploy khác nhau khi `CatalogEpoch` không đổi*: Nếu `/api/brand` và `/api/sync-lite` chỉ tạo `ETag` từ `${epoch}` mà không gắn `${__BUILD_ID__}`, trình duyệt cũ sẽ gửi `If-None-Match` khớp với bản build cũ → nhận `304 Not Modified` và dùng lại JSON thương hiệu cũ dù bản build mới đã đổi logic đọc. Đã gắn `__BUILD_ID__` vào cả `ETag` lẫn `epochCacheKey` (`&_b=...`) khi build production (khóa hồi quy bằng test #12).

### ISSUE-345: Lỗi `D1_TYPE_ERROR` Ở `POST /api/seller/subaccounts`, Chặn Báo Lỗi Đơn `PAID` Ở `/report` & Thiếu `PATCH /api/seller` Trong `shouldBumpCatalogEpoch` (28/11/2026)
- **Triệu chứng & Nguyên nhân (Bắt được qua E2E Worker + SQLite D1 thật — Mục 493)**:
  1. `functions/api/seller/subaccounts/index.ts:106` đọc `storeAuth.seller.member_id` (thuộc tính không tồn tại, cột thật là `owner_member_id`) nên `currentMemberId` bị `undefined` khi `storeAuth.member` vắng mặt → `INSERT INTO seller_subaccounts` ném `HTTP 500 D1_TYPE_ERROR: Type 'undefined'`.
  2. `functions/api/seller-orders/[id]/report.ts:69` chỉ cho phép `order.status === 'DELIVERED'`, trong khi đơn mua qua Ví Core giao mã tức thì (`POST /api/seller-orders`) có trạng thái `'PAID'` → khách hàng không thể gửi báo lỗi (`HTTP 400`).
  3. `functions/services/cache_service.ts` chưa nhận diện `PUT/PATCH /api/seller` trong `shouldBumpCatalogEpoch`, khiến thao tác bật/tắt **Nghỉ Bán 1 Chạm (`is_vacation`)** không làm mới `X-Catalog-Epoch` cho `/api/sync-lite`.
- **Giải pháp chuẩn (Đã khóa hồi quy trong `test_seller_portal_standalone.ts`)**:
  - Dùng `storeAuth.member?.id || storeAuth.memberId || storeAuth.seller.owner_member_id || null` tại `subaccounts/index.ts`.
  - Cho phép cả `'PAID'` và `'DELIVERED'` trong `seller-orders/[id]/report.ts`.
  - Bật `shouldBumpCatalogEpoch` cho `PUT`/`PATCH` trên `/api/seller`.

### ISSUE-344: Bẫy Va Chạm `ADMIN_HASH_PREFIXES` Với Hash `/seller#/dashboard`, `/seller#/orders`, `/seller#/sepay` & Phình Bundle Trang Chủ Khi Import Tĩnh `SellerCenterView` (28/11/2026)
- **Nguyên tắc & Bẫy cần tránh (Mục 492)**:
  1. *Va chạm hash giữa Cổng Người Bán (`/seller`) và `AdminApp`*: Trong `src/App.tsx`, `ADMIN_HASH_PREFIXES` chứa `#/dashboard`, `#/orders`, `#/sepay`, `#/profile` tại **3 vị trí độc lập** (khởi tạo `useState`, `loadInitialData -> parseHash`, và `handlePopState`). Nếu bỏ sót bất kỳ vị trí nào trong 3 chỗ này, `/seller#/sepay` sẽ bị định tuyến nhầm sang `AdminApp` và `/seller` sẽ bị `parseHash` đẩy về `/` hoặc `/en/`. **Bắt buộc** luôn kiểm tra `!isAdminDomain && isSellerPortalPathname(path)` TRƯỚC mọi lần gọi `ADMIN_HASH_PREFIXES.some(...)` ở cả 3 vị trí (đã khóa hồi quy bởi kiểm tra vết quét toàn bộ file `app_guards_all_admin_hash_sites_with_seller_path` trong `test_seller_portal_standalone.ts`).
  2. *Cấm import tĩnh `SellerCenterView` / `SellerPortalApp` vào `UniversalMallView.tsx`*: Import tĩnh khiến gói JS trang chủ khách mua phình lên `619.10 KB` (sát trần `650 KB` Lean Guard). Tách qua `React.lazy(() => import('./components/seller/SellerPortalApp'))` trong `src/App.tsx` giúp giảm tức thì `-204.29 KB` (`619.10 KB -> 414.81 KB`) cho trang chủ khách mua.
  3. *Đồng bộ đa tab khi mở `/seller` ở tab mới (`target="_blank"`)*: Mọi thay đổi đăng nhập, đăng xuất, nạp Ví Core hoặc đổi Sáng/Tối phải gọi `broadcastCrossTabEvent` (`src/utils/crossTabSync.ts`) để đồng bộ tức thì giữa tab `/` và tab `/seller` trên cùng origin mà không vi phạm Single-Domain Auth.

### ISSUE-343: Cách Ly Tài Chính `DIRECT_SEPAY` (Cấm Phát Hành Core Sàn), Fail-Closed AES-256-GCM Token SePay, Tạm Giữ Vốn Sỉ Affiliate & Bẫy Chữ Ký `invalidateCatalogEdgeCache` (28/11/2026)
- **Nguyên tắc & Bẫy cần tránh (Mục 491)**:
  1. *Nguy cơ phát hành Core ảo trên đơn chuyển thẳng về STK Gian hàng (`payment_channel = 'DIRECT_SEPAY'`)*: Vì khách chuyển tiền thẳng vào tài khoản ngân hàng của chủ gian hàng (không đi qua STK Sàn), sàn **TUYỆT ĐỐI KHÔNG** cộng `pending_balance_core`/`available_balance_core` cho shop bán (chỉ cộng giá sỉ cho Shop B khi đã trích trước `affiliate_wholesale_reserved_core` từ Ví Core thật của chủ Shop A), đồng thời khóa cứng `resolve-report.ts` và `admin/seller-disputes/[id]/resolve.ts` chỉ cho `REFUND_CORE`/`REFUND` khi trừ nguyên tử thành công từ Ví Core thật của chủ shop (`WHERE balance >= ?`, `changes === 1`); nếu không đủ phải trả HTTP `400 SELLER_CORE_INSUFFICIENT_FOR_DIRECT_REFUND`.
  2. *Fail-Closed cho `api_token_encrypted` (Rule 10.2)*: `encryptSellerSepayToken` / `decryptSellerSepayToken` trong `functions/services/seller_sepay_service.ts` bắt buộc dùng `env.MARKETPLACE_CODE_KEY` (`>= 16` ký tự), ném `SellerSepayConfigError(503)` nếu thiếu hoặc quá ngắn, tuyệt đối không fallback chuỗi tĩnh.
  3. *Hoàn trả nguyên tử `affiliate_wholesale_reserved_core`*: Khi tạo đơn Liên Shop `DIRECT_SEPAY` trong `multi.ts`, vốn sỉ được trừ nguyên tử khỏi Ví Core chủ Shop A. Bắt buộc hoàn lại đầy đủ tại cả 3 điểm thoát: `rollbackReservedItems()` (khi `STOCK_RACE_CONFLICT` / lỗi batch), `checkAndExpireSellerOrdersD1` (khi đơn quá hạn 15 phút), và `pay-core.ts` (khi khách chuyển sang trả bằng Ví Core).
  4. *Chữ ký tham số thứ 4 của `invalidateCatalogEdgeCache` & phá hủy `request` ở `multi/[id].ts`*: `invalidateCatalogEdgeCache(ctx, request, env, extraUrls: string[] = [])` nhận mảng `string[]` (không phải chuỗi nhãn lý do); đồng thời `multi/[id].ts` trước Mục 491 từng bỏ sót `request` khi destructure `context`, đã sửa triệt để và khóa bằng `tsc` (`0` lỗi mới).

### ISSUE-342: Giới Hạn Phân Trang 100 Game/Trang Ở `/api/games`, Lệch Tổng Số Lượng vs Số Dòng Giỏ Hàng Ở `CartDrawerModal`, Thiếu `ETag`/Clone RAM Cache Ở `/api/sync?nocache=1` & Mã Lỗi Chi Tiết `reserveSupplierCreditAtomic` (27/11/2026)
- **Triệu chứng & Nguyên nhân**:
  1. *Giới hạn 100 bản ghi mỗi trang trên `/api/games`*: `GET /api/games` giới hạn cứng tối đa `100` game/trang ở phía server, nên nếu `SellerCenterView.tsx` chỉ gọi 1 lần `/api/games?limit=1000` thì danh mục chọn game khi đăng sản phẩm số vẫn bị cắt ở 100 game đầu thay vì nạp đủ toàn bộ `593` game.
  2. *Đếm `cartItems.length` thay vì tổng `quantity` & nhân đôi số lượng khi mở `CartDrawerModal`*: Dùng `cartItems.length` khiến giỏ có 1 mặt hàng với `quantity > 1` hiển thị sai tổng số món (kèm ngữ pháp `"1 items"`), đồng thời gọi `cartService.syncWithServer()` vô điều kiện mỗi lần mở ngăn kéo khiến `POST /api/cart/sync` cộng dồn lặp lại số lượng local đã đồng bộ.
  3. *Bất đối xứng `ETag` và đột biến in-place bộ nhớ đệm ở `/api/sync?nocache=1`*: Nhánh bypass `?nocache=1` trước đó chưa đính kèm `ETag` (`W/"sync-<epoch>"`) / `X-Catalog-Epoch` và chưa chuẩn hóa đồng nhất `icon_verified`/`icon_source` của `upcomingGames`; ngoài ra `settingMemoryCache` và `getCanonicalSettingFallback` trả trực tiếp tham chiếu object trong RAM isolate nên sửa đổi in-place ở một request có thể rò rỉ sang request kế tiếp.
  4. *Gộp chung mã lỗi ở `reserveSupplierCreditAtomic` & retry thừa trên HTTP `4xx`*: Khi câu lệnh batch giữ hạn mức không chèn được dòng sổ cái, trả cứng `CREDIT_LIMIT_EXCEEDED` làm che khuất trường hợp NCC không tồn tại, đang tạm tắt hoặc đang ở chế độ trả trước; đồng thời webhook fulfillment không nên retry trên lỗi cấu hình phía nhận `4xx` (`404`/`405`).
- **Giải pháp chuẩn đã kiểm chứng (Mục 490)**:
  - Phân trang tuần tự trang 1 rồi `Promise.all` các trang `2..totalPages` (`/api/games?page=1..totalPages&limit=100&sort=name_asc`, trần an toàn `15` trang, khóa `catalogFetchedRef`) tại `SellerCenterView.tsx:215-252` để hợp nhất đủ `593` game.
  - Tính nguyên tử `totalItemCount` (tổng `item.quantity`), `totalCore` và `groupedStores` qua `useMemo` từ cùng một snapshot `cartItems`, tách khóa số ít/số nhiều (`cart.*Singular`/`cart.*Plural`), và chỉ gọi `cartService.syncWithServer()` khi `cartService.getCart().length === 0` (`CartDrawerModal.tsx:52-123`).
  - Trả đầy đủ `ETag: W/"sync-<epoch>"` và `X-Catalog-Epoch` trên `/api/sync?nocache=1` (giữ nguyên `Cache-Control: no-cache, no-store, must-revalidate`), chuẩn hóa `normalizeSyncUpcomingGamesJson`, gắn `&_b=<buildTag>` vào Edge Cache key (`functions/_worker.ts:320-353, 726-818`), và nhân bản sâu bằng `cloneSettingValue` tại `settingMemoryCache` / `getCanonicalSettingFallback` (`functions/services/d1_service.ts:4652-4681, 4736-4784, 4817-4849`).
  - Phân biệt tường minh `SUPPLIER_NOT_FOUND`, `SUPPLIER_INACTIVE`, `SUPPLIER_NOT_POSTPAID_MODE` với `CREDIT_LIMIT_EXCEEDED` trong `reserveSupplierCreditAtomic`, và chỉ retry webhook (`1..3` lần) khi lỗi mạng/timeout hoặc HTTP `>= 500` / `429` (`functions/services/supplier_connector_service.ts:760-858, 1269-1293`).

### ISSUE-341: Chi Tiết Cơ Chế `createRecursiveProxy` (`LanguageContext.tsx`), Đính Chính Dương Tính Giả `sellerApiKeys.noKeys`, Lookback Ternary Tách Dòng & Giới Hạn Guard I18N (27/11/2026)
- **Bài học kỹ thuật & Đính chính**:
  - Tại `src/context/LanguageContext.tsx:305-321`, `createRecursiveProxy` dùng `const finalVal = val !== undefined ? val : prop;` — khi khóa vắng mặt trong từ điển, Proxy trả về chính tên thuộc tính (chuỗi khác rỗng / truthy) nên mọi biểu thức fallback kiểu `t.nav.notifications || 'Thông Báo'` đều không bao giờ chạy tới vế phải. Bắt buộc luôn khai báo khóa thật đối xứng trong `vi.json` & `en.json` (lưu ý đính chính: khóa `sellerApiKeys.noKeys` từng nghi ngờ ở vòng trước thực tế ĐÃ CÓ đủ trong cả 2 từ điển, là dương tính giả).
  - Trong `scripts/check-hardcoded-i18n.cjs`, lookback 4 dòng kiểu từng dòng riêng lẻ sẽ bỏ sót ternary `isEn` tách dòng (`isEn` ở dòng trên, `?` ở dòng dưới, `:` ở dòng thứ 3 như `CartDrawerModal.tsx:616-618`); cần nối cửa sổ 4 dòng trước (`lines.slice(Math.max(0, idx - 4), idx).join(' ')`) trước khi kiểm regex. Đồng thời lưu ý giới hạn đã biết: guard chỉ quét 3 mẫu JSX (text, attr, template literal), không quét chuỗi thuần truyền vào hàm JS (`throw new Error(...)`, `setCheckoutError(...)`), và `data.error` trả về từ `/api/seller-orders/multi` hiện vẫn là tiếng Việt phía server.
  - Để kích thước file log trên đĩa (`ls -l` / `fs.statSync`) trùng khớp tuyệt đối với Git blob (`git cat-file -s`), cấu hình `docs/*.log text eol=lf` trong `.gitattributes` và ghi log chuẩn LF.

### ISSUE-340: Bẫy Proxy `LanguageContext` Trả Key Thô (`||` Fallback Vô Hiệu), CSS Mobile Ghi Đè `.scrollbar-none`, Cắt Header 390px, Tương Phản Nền Sáng & 404 `/game_icons/test-game.webp` (27/11/2026)
- **Triệu chứng & Nguyên nhân**:
  - `LanguageContext` dùng `Proxy` trả về chính tên thuộc tính (truthy string) khi thiếu khóa trong `vi.json`/`en.json`, khiến biểu thức `t.nav.notifications || 'Thông Báo'` hiển thị nguyên chữ `"notifications"`, `"support"`, `"login"` trên topbar live.
  - `@media (max-width: 768px) { .overflow-x-auto { scrollbar-width: thin; } }` trong `src/index.css` ghi đè `.scrollbar-none`, làm lộ thanh cuộn xám trên thanh danh mục mobile.
  - Trên viewport `390px`, cụm logo + tìm kiếm + yêu thích + giỏ hàng nằm chung 1 hàng thiếu `min-w-0` khiến ô tìm kiếm bị bóp còn `24px` và biểu tượng giỏ hàng tràn ra `x=388..416px`; thanh thông báo đầu trang thiếu `min-w-0 flex-1` gây tràn `754px`.
  - Nhiều class thiết kế chỉ cho dark-mode (`text-slate-300`, `text-amber-300`, `text-indigo-300`, `text-rose-300`, `text-primary-light`, `bg-slate-900/80`) trong `StoreView`, `ProductDetailModal`, `ProductCheckoutModal` bị chìm chữ hoàn toàn khi chạy giao diện nền sáng mặc định.
  - Bản ghi sản phẩm chứa ảnh bìa `/game_icons/test-game.webp` không tồn tại gây 6 lỗi HTTP 404 mỗi lần tải trang chủ.
- **Giải pháp chuẩn đã kiểm chứng (Mục 488)**:
  - Khai báo đầy đủ khóa đối xứng trong `vi.json` & `en.json` (`2.093 / 2.093`, tuyệt đối không dựa vào `||` sau Proxy `t.x.y`).
  - Đổi selector trong `src/index.css` thành `.overflow-x-auto:not(.scrollbar-none)` và khóa `.scrollbar-none { scrollbar-width: none !important; }`.
  - Bố cục header mobile 2 tầng trong `UniversalMallView.tsx`, phân tầng z-index (`z-30` cho sticky header/theme switcher, `z-[110]` cho modals), lọc `/game_icons/test-game.webp` sang `/package-placeholder.svg` kèm `onError`, và bổ sung cặp màu chuẩn nền sáng/tối (`text-amber-700 dark:text-amber-300`, `bg-amber-50 dark:bg-amber-500/10`, ...) trên toàn bộ cụm thương mại.

### ISSUE-339: Stale `selectedCategory` Khi Đồng Bộ 1 Chiều Từ `App.tsx` Xuống `UniversalMallView` & `StoreView` (27/11/2026)
- **Triệu chứng & Nguyên nhân**:
  - `App.tsx` giữ `storeCategoryFilter` và đẩy xuống `UniversalMallView` qua `controlledStoreCategory`, nhưng khi người dùng thao tác nội bộ (`handleFilterGameToStore`, xóa chip `#game ✕` trong `StoreView`, reset/chọn category pill) thì `UniversalMallView` chỉ đổi state cục bộ `selectedCategory` mà không báo ngược về `App.tsx`. Hệ quả: chuỗi bấm `A (modal tầng App) → B (nội bộ sàn) → A (lại từ modal)` bị React bỏ qua `useEffect([controlledStoreCategory])` do `A === A`, giữ stale game B trên kệ.
- **Giải pháp chuẩn đã kiểm chứng (Mục 487)**:
  - Mở rộng `extra` của `onSubViewChange` (`UniversalMallView.tsx`) & `handleSelectMallView` (`App.tsx`) thêm `storeCategory?: string`; `handleFilterGameToStore` gọi `setSubView('store', { storeCategory: nextCategory })`, và đồng bộ các thao tác đổi/xóa category nội bộ + nút `✕` trong `StoreView.tsx` qua `onStoreCategoryChange` (khai báo rõ kiểu `(cat: string)` tránh `TS7006`).
  - Gỡ import thừa `isCodeExpired` ở `functions/_worker.ts:264` (`0` `TS6133` mới so với `75fa59b`), xuất `docs/tsc_full_check.log` kèm đủ marker `homepage_exit=0` / `HOMEPAGE_TSC_OK` / `full_tsc_exit=2` ngay trong commit code.

### ISSUE-338: Hợp Nhất Sàn `UniversalMallView` — Chặn Hồi Sinh `Game Zone` Từ D1 Cũ & Bẫy Chuyển Đổi Component Legacy (27/11/2026)
- **Triệu chứng & Bẫy cần tránh**:
  - Sau khi xóa nhánh `'game-zone'` khỏi code giao diện (`013718d`), dữ liệu bảng D1 `homepage_sections` cũ vẫn có thể chứa `nav_game_zone: true` / `shortcut_game_zone: true`, và `PUT /api/admin/homepage-sections` yêu cầu gửi trọn payload JSON `sections` mới cập nhật sạch.
  - Khi gộp toàn bộ trang độc lập vào `UniversalMallView` và xóa `src/components/*` cũ (`GameDetailModal.tsx`, `Header.tsx`, `Footer.tsx`, `src/i18n/translations.ts`), `WishlistDrawerModal` vẫn còn callback `handleOpenStoreProduct` dễ dính `TS2304` nếu không nối về `handleSelectProductById` + `handleFilterStoreByGame`.
- **Giải pháp chuẩn đã kiểm chứng (`013718d`)**:
  - Đặt bộ lọc phòng thủ `sub.id !== 'nav_game_zone' && sub.id !== 'shortcut_game_zone'` tại cả 2 mảng cấu hình, `renderShortcutItem` và `renderNavButton` trong `src/components/mall/UniversalMallView.tsx`, đồng thời tắt cả 2 mục trong Admin `#/homepage-sections` (`PUT` `200`).
  - Xử lý HTTP `301` (cả `GET` và `HEAD`) ở `functions/_worker.ts` trước SEO gate cho `/test1*`, `/game/*`, `/g/*`, `/?game=`, `/?g=` → `${url.origin}/`, và giữ thống nhất khóa `localStorage` `wcg_shopee_theme`.

### ISSUE-337: Truyền Hàm `getHeaders()` Không Memoize Vào `SellerAffiliateManager` Gây Vòng Lặp Refetch, Tải Chậm & Chết Nút Xóa Webhook Qua UI (27/11/2026)
- **Triệu chứng & Nguyên nhân**:
  - `SellerCenterView.tsx:165` tạo hàm `getHeaders` mới mỗi lần render; `SellerAffiliateManager.tsx` đưa `[getHeaders]` vào `useCallback` của 4 hàm fetch và `useEffect` mount, khiến mỗi lần component cha re-render đều tái kích hoạt 4 request + đặt `loadingWebhooks = true`, tháo bỏ bảng `<table>` thay bằng `"Đang tải dữ liệu..."` → bấm Xóa webhook rơi vào DOM stale (`0` `window.confirm` trong 10 lần bấm) và kẹt tải `13,4s–19,5s`.
- **Giải pháp chuẩn đã kiểm chứng (`8e5f4b0` + `9360d21`)**:
  - Memoize `getHeaders` bằng `useCallback(..., [])` tại `SellerCenterView.tsx`, giữ `getHeadersRef = useRef(getHeaders)` trong `SellerAffiliateManager.tsx` (và `ResellSettingsModal`) để `useEffect` mount không phụ thuộc `[getHeaders]`, giữ DOM bảng khi `list.length > 0`, và khóa cả 4 nút dòng Webhook + nút Retry theo `loadingWebhooks`.

### ISSUE-336: Đua Tranh Trừ Kho/Mã Trong Batch Checkout Không Hoàn Tác, Thiếu Đường Ghi `stock_quantity` & Chữ Hoa/Thường `escrow_service.ts` (26/11/2026)
- **Triệu chứng & Rủi ro**:
  - Gộp `UPDATE members` + `UPDATE seller_products/seller_codes` + `INSERT seller_orders` vào chung 1 `db.batch` rồi kiểm `meta.changes === 0` sau khi commit khiến buyer thua đua tranh nhận `409` nhưng tiền/pending/HOLD/đơn `PAID` vẫn đã ghi; `multi.ts` bỏ qua kết quả `batch` nên có thể tạo đơn QR vượt kho.
  - `seller_products` có cột `stock_quantity` nhưng `POST/PUT /api/seller/products` chưa nhận ghi cột này; `escrow_service.ts` còn so khớp strict `=== 'physical'` và phí cứng `0.02`/`0.05`; `approve.ts` chưa chặn trạng thái `REJECTED`/`REVOKED`/`SUSPENDED`.
- **Giải pháp chuẩn đã kiểm chứng (26/11/2026 - Mục 481)**:
  - Áp dụng mô hình Reserve-First có hoàn tác rõ ràng trên cả `seller-orders/index.ts` (3 pha) và `seller-orders/multi.ts` (giữ từng món + `rollbackReservedItems`), bổ sung hoàn kho đúng về `origin_product_id` qua `LEFT JOIN seller_products` trong `checkAndExpireSellerOrdersD1`, thêm đường ghi `stock_quantity` trên `POST/PUT /api/seller/products`, bỏ hẳn `=== 'physical'` strict & `0.02`/`0.05` trong `escrow_service.ts`, chặn `approve.ts` chỉ nhận `PENDING`, và khóa hồi quy bằng 5 test case mới (`test:intershop` `12/12`, `npm test` `215/215`).

### ISSUE-335: 3 Lỗi Ẩn Trong Lõi Liên Shop Nội Bộ & Thiếu Cột `stock_quantity` Trên `seller_products` (26/11/2026)
- **Triệu chứng & Rủi ro**:
  - `calculate3WaySplit` ghi cứng `isPhysical ? 0.02 : 0.05` bỏ qua cấu hình Admin; `resell.ts` so khớp `'PHYSICAL'` viết hoa trong khi D1 lưu `'physical'` viết thường; `resell.ts` gọi `syncAffiliatePriceAndStock(..., 'RESELL_PARAM_CHANGE', ...)` nhưng hàm đồng bộ không có nhánh xử lý `'RESELL_PARAM_CHANGE'` nên thay đổi MAP/hoa hồng bị bỏ qua âm thầm.
  - `seller_products` thiếu cột `stock_quantity` và `seller-orders/index.ts` chỉ lấy mã trong `seller_codes` (chưa chặn `ANTI_LOSS_PAUSED` và chưa trừ tồn kho gốc cho hàng vật lý liên shop).
- **Giải pháp chuẩn đã kiểm chứng (26/11/2026 - Mục 480)**:
  - Mở rộng `wcg_marketplace_config_v1` thêm 7 tham số liên shop động (mặc định `affiliate_require_admin_approval: true`), nối phí sàn động vào `calculate3WaySplit` + `escrow_service.ts`, sửa lowercase `'physical'`, xử lý đầy đủ `'RESELL_PARAM_CHANGE'` (kèm tự khóa/phục hồi `ANTI_LOSS_PAUSED`), thêm migration `0052_seller_products_stock_quantity_v1` và bảo vệ checkout + trừ kho vật lý nguyên tử trong `seller-orders/index.ts` & `multi.ts`. Khóa hồi quy bằng `scripts/tests/test_intershop_affiliate.ts`.

### ISSUE-334: Bằng Chứng `tsc` / Test / Build Lưu Ở `scratch/` Ngoài Repo Hoặc File Log 0 Byte (26/11/2026)
- **Triệu chứng & Rủi ro**:
  - `tsc --noEmit` khi pass xuất 0 byte (làm `docs/tsc_check_success.log` trống), còn file log full `tsc` và 2 file test được đặt trong thư mục `scratch/` ngoài Git (lặp 3 đợt `6b8c654`, `4f90677`, `4a6235b`), khiến bên kiểm chứng độc lập không thể tải qua `raw.githubusercontent.com` hoặc chạy lại test.
- **Giải pháp chuẩn đã kiểm chứng (26/11/2026 - Mục 474)**:
  - Đưa test thật vào `scripts/tests/` kèm `tsx` + `npm test` trong `package.json`.
  - Dùng tên file duy nhất `docs/tsc_full_check.log` với `--listFiles` cho `tsconfig.homepage.json` và raw output đầy đủ cho `tsconfig.json` (kèm timestamp UTC + `exit=`).
  - Cập nhật `docs/build_success.log` bằng output build khớp `X-Build-Id` live và khóa quy tắc bắt buộc trong `AGENTS.md` (Chốt Chặn 3).

### ISSUE-333: Bẫy Đầu Độc Cache 3 Tầng Cho `/game_icons/*` (SPA Fallback `200 text/html` + `_headers` `immutable` 1 Năm + `sw.js` Cache-First Không Kiểm `image/*`) (26/11/2026)
- **Triệu chứng & Rủi ro**:
  - Khi một icon mới chưa tồn tại ở đợt deploy trước (như `/game_icons/physical-default.webp` trước `6b8c654`), `env.ASSETS.fetch` trong `functions/game_icons/[file].ts` trả SPA `index.html` với `HTTP 200` + `text/html`, lại bị `public/_headers` gắn `Cache-Control: public, max-age=31536000, immutable` và bị `public/sw.js` (`codegame-pwa-v8`) lưu vĩnh viễn vào Cache Storage vì chỉ check `status === 200`.
  - Sau khi thêm file ảnh thật, các trình duyệt cũ vẫn bị SW và HTTP `immutable` trả về HTML → `<img>` lỗi giải mã → `onError` rơi sang `/game_icons/physical_goods.webp` (cũng trả `200 text/html`) hoặc `/og-image.jpg` / `/package-placeholder.svg`.
- **Giải pháp chuẩn đã kiểm chứng (26/11/2026 - Mục 473)**:
  - Bắt buộc kiểm `content-type` bắt đầu bằng `image/` ở cả `functions/game_icons/[file].ts` (trả `404` + `no-store` nếu không phải ảnh) lẫn `public/sw.js` (nâng `codegame-pwa-v9` xóa sạch `v8`).
  - Bỏ `immutable` 1 năm trên `/game_icons/*` trong `public/_headers`, gắn `?v=2` cho `/game_icons/physical-default.webp` trong `safeImageUrl.ts`, và bỏ hẳn fallback dựng từ `gameSlug` trong `onError` của modal.

### ISSUE-332: Race Condition `ShopeeTestView` Gọi `/api/products` Ghi Đè `/api/sync-lite` Gây `/game_icons/undefined.webp` & Mất Thông Số Vật Lý Khi Chưa Đăng Nhập + `setErrorMessaget` + Fallback `: 2000` Ở `PackageShareModal` (26/11/2026)
- **Triệu chứng & Rủi ro**:
  - `ShopeeTestView.tsx:388–398` gọi `GET /api/products?limit=100&_t=...` (không cache, về sau `/api/sync-lite`) rồi ghi đè `currentStoreProducts` và `localStorage['pine_admin_store_products_v4']` bằng object thiếu `cover_image_url`, `game_slug`, `weight_grams`, `warehouse_address`, `warranty_hours`. Khi render tiếp, `dataService.ts:3083–3084` dựng `/game_icons/undefined.webp` (404), kệ chính rơi về `📦`, modal khi chưa đăng nhập mất `500g`/`24 giờ`/kho gửi thật.
  - `PackageShareModal.tsx:232` dùng fallback ternary `: 2000` lọt qua regex chỉ quét `??`/`||`.
  - `AuthModal.tsx` còn 13 lời gọi `setErrorMessaget('authStrict.kX')` gây `ReferenceError` tại runtime khi guard submit kích hoạt (đặc biệt khi bật lại `GUEST_TURNSTILE_ENABLED=true`).
- **Giải pháp chuẩn đã kiểm chứng (26/11/2026 - Mục 472)**:
  - Gỡ hẳn ghi đè `/api/products` khỏi `ShopeeTestView.tsx`, dùng chung 1 nguồn chuẩn `/api/sync-lite` cho cả Kệ chính & Flash Sale, đồng thời bổ sung đủ field vật lý vào `functions/api/products/index.ts`.
  - Tạo `src/utils/safeImageUrl.ts` (`sanitizeImageUrl`, `safeGameIconUrl`, `resolveProductCoverImage`), tự chữa lành cache bẩn trong `dataService.getStoreProducts()` và thay toàn bộ đường dựng `/game_icons/${slug}.webp` không kiểm tra slug.
  - Chặn badge `PackageShareModal` bằng `firstPurchaseOfferPrice > 0 && firstPurchaseOfferPrice < currentPrice` (xóa `: 2000`) và sửa 13 chỗ `setErrorMessaget(...)` thành `setErrorMessage(t(...))`.

### ISSUE-331: Ưu Đãi Mua Lần Đầu Đẩy Giá Thấp (`100đ`) Lên `2.000đ`, Ảnh `/game_icons/physical-default.webp` 404 & Cờ Tạm Tắt Turnstile Đăng Nhập Khách (26/11/2026)
- **Triệu chứng & Rủi ro**:
  - `GET /api/store/my-offer` chỉ đọc `store_products` nên các sản phẩm từ `seller_products` có `selectedOffer === undefined`, rơi vào `defaultEligible = true` và lấy `offer_price: 2000` dù chiến dịch `wcg_first_purchase_config_v1` đang `enabled: false`, làm sản phẩm 100đ bị hiển thị thành `2.000đ` trong `ProductDetailModal`.
  - `functions/api/seller/products/index.ts` dùng fallback `/game_icons/physical-default.webp` nhưng tệp chưa tồn tại trong `public/game_icons/`, gây HTTP 404.
  - Bật/tắt Turnstile chung làm ảnh hưởng cả form đăng ký; khi cần tạm mở khóa đăng nhập khách để test nhưng vẫn bảo vệ đăng ký chống bot, bắt buộc tách cờ riêng.
- **Giải pháp chuẩn đã kiểm chứng (26/11/2026 - Mục 471)**:
  - Chặn bắt buộc `candidateOfferPrice > 0 && candidateOfferPrice < currentPrice` và gỡ fallback cứng `2000` khỏi `ProductDetailModal.tsx`, `ProductCheckoutModal.tsx` (giữ `minQrAmount || 2000`), `ShopeeTestView.tsx`.
  - Bổ sung ảnh `public/game_icons/physical-default.webp` (`512×512`, `3.198 bytes`, chỉ có `.webp`).
  - Tách cờ `GUEST_TURNSTILE_ENABLED` (mặc định `false`) riêng cho đăng nhập khách trong `turnstile_service.ts`, `turnstile-config.ts`, `login.ts`, `AuthModal.tsx`; giữ nguyên Turnstile bắt buộc trên `register.ts` và tab Đăng ký. **Bắt buộc bật `GUEST_TURNSTILE_ENABLED=true` trên Cloudflare Pages Environment Variables và kiểm chứng live trước khi mở bán chính thức.**

### ISSUE-330: `sync-lite.ts` Lược Bỏ `product_type` Khi `.map()` & `ProductCheckoutModal.tsx` Sót 5 Chỗ VietQR "Giao Mã" + Ngoài Phạm Vi I18N Guard (26/11/2026)
- **Triệu chứng & Rủi ro**:
  - Kệ hàng live dùng nguồn `GET /api/sync-lite`, nhưng `.map()` tường minh trong `functions/api/sync-lite.ts` thiếu `product_type`, `weight_grams`, `warehouse_address`, `warranty_hours`, `seller_name`, khiến `isPhysical` luôn `false` trên kệ hàng, `ProductDetailModal` và `ProductCheckoutModal`.
  - 5 vị trí trong luồng VietQR/ví của `ProductCheckoutModal.tsx` chưa gate theo `isPhysical`, và file chưa nằm trong `IN_SCOPE_UI_FILES` của `check-hardcoded-i18n.cjs` (64 violations tiếng Việt ghi cứng).
- **Giải pháp chuẩn đã kiểm chứng (26/11/2026 - Mục 470)**:
  - Bổ sung 5 field nguồn + 2 field dẫn xuất (`brand`, `origin`) vào `sync-lite.ts` (không thêm field thừa/`shipping_fee`).
  - Gate đủ 5 chỗ VietQR/ví theo `isPhysical`, bổ sung 77 khóa `checkoutModal` song ngữ VI/EN, dọn sạch 64 violations và thêm `ProductCheckoutModal.tsx` vào `IN_SCOPE_UI_FILES` (20 file, 0 lỗi).

### ISSUE-329: ~110 Lệnh DDL Vô Điều Kiện Trong `ensureSchemaUpgrades` Chạy Lại Trên Mọi Isolate Lạnh (17–28s Ngoài HKG) (25/11/2026)
- **Triệu chứng & Rủi ro**:
  - Dù `appliedMigSet` đã bỏ qua các migration cũ và 5 hàm `ensure*Schema`, `ensureSchemaUpgrades` vẫn chứa ~110 lệnh DDL/seed nằm trực tiếp trong executor (4 vị trí không có guard `appliedMigSet.has()`), khiến mọi isolate lạnh của `search`, `automation/status`, `automation/config`, `/api/auth/me` chạy lại ~110 round-trip tuần tự (17–28 giây ở các POP Mỹ, gây abort timeout 3,5 giây ở lần đăng nhập admin đầu tiên nếu rơi vào isolate lạnh).
- **Giải pháp chuẩn đã kiểm chứng (25/11/2026 - Mục 468)**:
  - Bọc đủ 4 vị trí bằng guard `appliedMigSet.has(...)` (`baseline_unconditional_ddl_v1`, `schema_v5_full_upgrades`, `wcg_virtual_layer_tables_v1`, `deleted_records_history_v1`), ghi ledger ở câu cuối cùng kèm `console.warn`.
  - Xuất `schema_mig_select` / `schema_ddl` vào `Server-Timing`, nối dây `preloadedMetaSettingPromise` không tuần tự hóa, sửa nhãn `probe`/`settings` trong `status.ts`, và bypass 16 key có điều kiện `isNoCache` trong `sync-lite.ts`.

### ISSUE-328: Độ Trễ `loadAllStoreProductsD1` Tuần Tự, `X-Timing-D1-Ms` Không Đồng Nhất & Fail-Open `AdminLoginGuard` (25/11/2026)
- **Triệu chứng & Rủi ro**:
  - `Server-Timing` trên isolate lạnh (`e31773c`) cho thấy nhánh `products` (`loadAllStoreProductsD1`) tốn `1.540 ms` trong khi `tombstones` (`43 ms`) và `settings` (`42 ms`) rất nhanh, do gọi lặp `ensureSchemaUpgrades` + `getSettingD1` và chạy tuần tự `store_products` rồi `seller_products`.
  - `status.ts` trước đó chỉ đo `SELECT 1` vào `X-Timing-D1-Ms` và chạy 5 bước D1 tuần tự; `search` & `config` chưa có timing headers.
  - `AdminLoginGuard.tsx` dùng `.catch(() => setIsTurnstileEnabled(false))` (fail-open khi lỗi mạng).
- **Giải pháp chuẩn đã kiểm chứng (25/11/2026 - Mục 467)**:
  - Chuẩn hóa `X-Timing-D1-Ms` (tổng thời gian D1 trong handler), `X-Timing-Total-Ms`, và `Server-Timing` kèm `colo` trên cả 4 endpoint.
  - Chạy song song `Promise.all` trong `loadAllStoreProductsD1` (với `skipSchemaCheck`), `status.ts` (gộp `WHERE key IN`), và `search_service.ts` (`products` + `games`), giữ `?nocache=1` luôn bypass mọi tầng cache.
  - Đổi `AdminLoginGuard.tsx` `.catch()` sang `setIsTurnstileEnabled(true)` (fail-closed).

### ISSUE-327: Chặn Hồi Sinh Phiên Qua `pine_explicit_logout`, Bắt Buộc Role Admin Khi Bỏ Turnstile Admin & Đọc `metadata` Trong `toggleWishlistItem` (25/11/2026)
- **Triệu chứng & Rủi ro**:
  - Người dùng đăng xuất nhưng session vẫn có thể bị ghi lại bởi `persistUserMultiTier`/`saveCurrentUser`/`refreshCurrentUserBalance` nếu có tab khác hoặc event ngầm kích hoạt.
  - `toggleWishlistItem()` nhận dữ liệu từ `params.metadata` của client nhưng chỉ đọc top-level `params.item_title`/`params.price_core`, gây lưu `0 Core` và fallback ID thô trong D1.
  - Mở khóa Admin Login không cần Turnstile có thể bị client thường lạm dụng nếu backend không xác minh `member.role` là `ADMIN`/`SUPER_ADMIN`.
- **Giải pháp chuẩn đã kiểm chứng (25/11/2026 - Mục 466)**:
  - Dùng chốt `localStorage['pine_explicit_logout'] = '1'` tại `clearUserMultiTier()`, chỉ xóa tại `authService.saveSession()`.
  - Tách riêng `ADMIN_TURNSTILE_ENABLED` (mặc định `false`) và `/api/auth/turnstile-config?scope=admin`; backend chỉ bỏ qua Turnstile khi `isAdminLogin` và tài khoản thực tế có role `ADMIN` hoặc `SUPER_ADMIN`.
  - Cập nhật `toggleWishlistItem()` đọc fallback từ `params.metadata`, bổ sung RAM cache cho `ensureCodeReportsSchema`/`ensureGameCommentsSchema` và header `X-Timing-D1-Ms`/`X-Timing-Total-Ms`.

### ISSUE-326: Bẫy Race Condition `/api/auth/me` Hồi Sinh Phiên Đã Đăng Xuất, 5 Hàm `ensure*Schema` Chạy Trước `appliedMigSet` & Magic-String Turnstile
- **Triệu chứng & Rủi ro**:
  - Sau khi bấm Đăng xuất, nếu request `/api/auth/me` đang chạy ngầm trả về muộn thì `persistUserMultiTier(user)` hồi sinh lại toàn bộ 4 tầng session + 2 cookie, đồng thời `pine_admin_members_v4` còn sót `session_token`.
  - `WishlistDrawerModal` chỉ đọc `record.metadata` trong khi D1 trả cột phẳng (`item_title`, `price_core`), làm tiêu đề bị mất và hiện `"0 Core"`.
  - 5 hàm `ensure*Schema` (~109 lệnh DDL) chạy trước `appliedMigSet` gây độ trễ cold start 23–37 giây.
  - Magic-string `cf_turnstile_verified` và cờ `TURNSTILE_ENABLED=false` cho phép vượt qua xác minh chống bot khi đăng ký.
- **Giải pháp chuẩn đã kiểm chứng (25/11/2026 - Mục 465)**:
  - Dùng `logoutEpoch` trong `dataService`, xóa `session_token` ở `pine_admin_members_v4`, và kiểm tra token (gồm cả `user.session_token`) trong `getCurrentUser()`.
  - Chuẩn hóa đọc cột phẳng D1 và trạng thái loading `t('wishlist.loading')` trong `WishlistDrawerModal`.
  - Nạp `appliedMigSet` lên đầu `ensureSchemaUpgrades` và bọc 5 hàm `ensure*Schema` bằng `core_subschemas_v1`.
  - Xóa hẳn `cf_turnstile_verified` và nhánh bypass `TURNSTILE_ENABLED` khỏi `turnstile_service.ts`.

### ISSUE-325: Bẫy Lệch Key Đồng Bộ `pine_admin_sepay_v4` vs `wcg_admin_sepay_v4`, `totalProducts` Tính Trên Lát Cắt Phân Trang & Chưa Phát Sự Kiện Đăng Xuất Cho Wishlist
- **Triệu chứng & Rủi ro**:
  - `saveSePay()` gửi `{ key: 'pine_admin_sepay_v4' }` lên `/api/sync` trong khi `status.ts` đọc `wcg_admin_sepay_v4`; đồng thời `executeSaveConfig` tự đặt `isConnected: Boolean(apiKey.trim())` không qua test.
  - `search_service.ts` gán `totalProducts = results.products.length` sau khi đã `LIMIT/OFFSET` khi có `rating`, làm `totalPages` bị kẹt ở 1.
  - `authService.logout()` không xóa `pine_user_wishlist_local` và không phát `pine_auth_state_changed` sau khi xóa token.
  - `ensureSchemaUpgrades` chạy ~42 truy vấn `SELECT 1 FROM schema_migrations` tuần tự làm cold start mất 33–48s.
- **Giải pháp chuẩn đã kiểm chứng (25/11/2026 - Mục 464)**:
  - `saveSePay()` đồng bộ đúng key `wcg_admin_sepay_v4`; chỉ set `isConnected: true` sau khi test thành công.
  - `totalProducts` tính bằng `COUNT(*)` có điều kiện `AVG(product_reviews)` (`status = 'approved'`) trước phân trang.
  - `logout()` xóa sạch token + `pine_user_wishlist_local` rồi phát `pine_auth_state_changed`.
  - Gộp 1 câu `SELECT id FROM schema_migrations` vào `appliedMigSet` trong RAM và thêm Migration `0049` bổ sung `seller_id` + `idx_store_products_seller_v2`.

### ISSUE-324: Bẫy Checkpoint Early-Return 1 Key Cứng Nuốt Migration Mới & Trùng Lặp Sản Phẩm Khi Merge 2 Bảng (`store_products` + `seller_products`)
- **Triệu chứng & Rủi ro**:
  - Checkpoint thoát sớm ở `d1_service.ts` kiểm tra 1 key đơn lẻ (`0047_google_oauth_and_wishlist_v1`) khiến mọi migration bổ sung phía sau (`0048`) không bao giờ chạy trên D1 live, làm `POST /api/admin/automation/config` lỗi `500 no such table: admin_settings`.
  - `loadAllStoreProductsD1` nối thẳng `[...mappedLegacy, ...sellerProductsList]` không khử trùng lặp `id`, làm 7 sản phẩm của seller bị nhân đôi thành 14 phần tử (tổng 15) và khiến React reconciliation nhân đôi DOM node trong `.grid` lên 28 thẻ.
  - `isValidApiKey()` chỉ kiểm tra độ dài và thiếu blocklist không phân biệt hoa/thường nên chuỗi giữ chỗ `SEPAY_KEY_MUSE_ACTIVE` gây báo `connected` giả.
- **Giải pháp chuẩn đã kiểm chứng (25/11/2026 - Mục 463)**:
  - Gỡ bỏ hoàn toàn early-return 1 key cứng ở `d1_service.ts`; để từng migration tự kiểm tra key của chính nó trong `schema_migrations`.
  - Khử trùng lặp theo `id` bằng `Map` trong `loadAllStoreProductsD1` và `ShopeeTestView.tsx`.
  - Chặn chuỗi giữ chỗ không phân biệt hoa/thường (`active`, `api_key`, ...) và yêu cầu cờ `isConnected === true` cho `sepayConnected`.

### ISSUE-323: Bẫy Ghi Vào Bảng Chưa Tạo (`admin_settings`), Đọc Nhầm Bảng Cấu Hình (`sepay_config`), Độ Trễ Giả Lập & Lệch Bộ Đếm Tìm Kiếm UI
- **Triệu chứng & Rủi ro**:
  - Bấm công tắc Bật/Tắt trong Automation Center gọi `POST /api/admin/automation/config` bị lỗi 500 do bảng `admin_settings` chưa tồn tại trong D1.
  - `status.ts` và `test.ts` truy vấn `sepay_config` / `telegram_config` không tồn tại, đồng thời trả về độ trễ ghi cứng (`42, 68, 55, 80, 38`) gây sai lệch thông tin giám sát thực tế.
  - Trên Web Khách, nhấn Enter tìm kiếm không reset `selectedProductType` dẫn tới dòng `paginationSummary` hiển thị `"Trang 1 / 1 • Tổng 0 gói"` dù lưới vẫn có kết quả.
  - `removeVietnameseTones` được khai báo nhưng không nối vào truy vấn tìm kiếm; `idx_store_products_search` tạo bằng tên cột sai (`status, price_core`).
- **Cạm bẫy đã thất bại (Failed Attempts)**:
  - Để `.catch(() => null)` hoặc `.catch(() => {})` nuốt im lỗi thiếu bảng/thiếu cột trong migration và API, dẫn đến lỗi âm thầm không phát hiện khi kiểm thử bề mặt.
- **Giải pháp chuẩn đã kiểm chứng (25/11/2026 - Mục 462)**:
  - Tạo bảng `admin_settings` và index đúng cột (`is_active, current_price, created_at`) trong Migration `0048_admin_settings_and_search_indexes_v1`.
  - Đọc đúng cấu hình từ `system_settings` (`wcg_admin_sepay_v4`, `telegram_settings_v1`), xóa bỏ hoàn toàn độ trễ giả lập, chỉ báo số đo thực tế.
  - Reset `selectedProductType` & `selectedCategory` về `'all'` khi submit tìm kiếm trên `ShopeeTestView.tsx` và nối `removeVietnameseTones` vào `search_service.ts`.

### ISSUE-322: Bẫy Đăng Nhập Mạng Xã Hội Thiếu Cơ Chế Fail-Closed JWT Secret & Tìm Kiếm / Danh Sách Yêu Thích Không Đồng Bộ Đám Mây
- **Triệu chứng & Rủi ro**:
  - Khi tích hợp đăng nhập Google OAuth2, nếu code backend fallback về khóa bí mật mặc định dạng tĩnh khi thiếu `JWT_SECRET` sẽ vi phạm nghiêm trọng Rule 10 bảo mật Cloudflare Edge.
  - Tìm kiếm sản phẩm chỉ thực hiện phía client-side trên mảng tĩnh khiến người dùng không tìm được sản phẩm mới nhập trong CSDL D1.
  - Danh sách yêu thích chỉ lưu ở bộ nhớ trình duyệt khiến khách hàng mất hết sản phẩm đã lưu khi xóa cookie hoặc chuyển thiết bị.
- **Nguyên nhân gốc rễ (Root Cause)**:
  1. Thiếu bảng D1 `user_wishlist` và các route API đồng bộ `/api/user/wishlist/*`.
  2. Thiếu endpoint server-side search `/api/search` hỗ trợ tìm kiếm đa tầng và lọc trực tiếp trên CSDL D1 `store_products` và `games`.
  3. Thiếu endpoint xác thực Google ID Token `/api/auth/oauth/google`.
- **Cạm bẫy đã thất bại (Failed Attempts)**:
  - Sử dụng khóa bí mật fallback tĩnh `wcg_edge_sec_salt_2026`: Vi phạm Rule 10 Fail-Closed. Đã loại bỏ hoàn toàn, bắt buộc kiểm tra `JWT_SECRET` từ Cloudflare Environment.
- **Giải pháp chuẩn đã kiểm chứng (25/11/2026 - Mục 461)**:
  - Triển khai Migration 0035 tạo bảng `user_wishlist`, mở rộng cột `auth_provider` và `google_id` trên `members`.
  - Xây dựng `google_auth_service.ts` kết nối với Google tokeninfo endpoint, sinh JWT token an toàn chuẩn Fail-Closed.
  - Xây dựng `search_service.ts` tìm kiếm D1 không dấu và có dấu, phân trang linh hoạt.
  - Xây dựng `wishlist_service.ts` và `wishlistService.ts` kết hợp `WishlistDrawerModal.tsx` đồng bộ 2 chiều localStorage & D1.

### ISSUE-321: Bẫy Giỏ Hàng & Sổ Địa Chỉ Chỉ Lưu Trình Duyệt Cục Bộ (LocalStorage Isolation) Khi Khách Đổi Thiết Bị & Khuyết Tuyến Route Public Cho Đánh Giá Sản Phẩm D1
- **Triệu chứng & Rủi ro**:
  - Khách hàng thêm sản phẩm vào giỏ hoặc nhập địa chỉ giao hàng trên điện thoại, khi chuyển sang máy tính hoặc đổi trình duyệt thì giỏ hàng trống trơn và phải nhập lại toàn bộ địa chỉ.
  - Bảng D1 `product_reviews` và service `review_service.ts` đã viết sẵn từ trước nhưng thiếu các route API public `/api/products/[id]/reviews` và admin `/api/admin/reviews`, khiến giao diện Web Khách gọi API bị 404.
- **Nguyên nhân gốc rễ (Root Cause)**:
  1. `cartService.ts` và form thanh toán chỉ đọc/ghi trực tiếp vào `localStorage` (`pine_marketplace_cart_v1`, `pine_shipping_info`), chưa có cơ chế đồng bộ lên CSDL D1.
  2. Chưa khai báo các Pages Function route file tương ứng trong `functions/api/` để đón nhận request từ client.
- **Cạm bẫy đã thất bại (Failed Attempts)**:
  - Chỉ lưu giỏ hàng trên D1 mà không lưu fallback ở localStorage: Làm gián đoạn trải nghiệm của khách vãng lai khi chưa đăng nhập.
- **Giải pháp chuẩn đã kiểm chứng (25/11/2026 - Mục 460)**:
  - Áp dụng kiến trúc Hybrid Offline-First / Cloud-Synced: Giỏ hàng lưu trữ đồng thời ở cả localStorage và CSDL D1 (`cart_items`). Khi khách đăng nhập, tự động kích hoạt `/api/cart/sync` gộp toàn bộ sản phẩm khách đã chọn vào tài khoản D1.
  - Bổ sung bảng D1 `user_addresses` và phân hệ API CRUD sổ địa chỉ hoàn chỉnh. Tích hợp picker chọn địa chỉ 1-chạm vào modal thanh toán.
  - Mở toàn bộ 5 route API cho Đánh Giá Sản Phẩm (`functions/api/products/[id]/reviews/` và `functions/api/admin/reviews/`), kết nối với `review_service.ts` và bảo vệ bằng điều kiện đã mua hàng thành công.

### ISSUE-320: Bẫy Ghi Cứng Số Liệu Catalog/Pending Codes Trong Kiểm Tra Toàn Vẹn Tầng Dữ Liệu & Nhầm Lẫn Substring Automation
- **Triệu chứng & Rủi ro**:
  - Trang Crawler (`#/crawler`) liên tục báo động đỏ `🚨 LỆCH TẦNG DỮ LIỆU` dù hệ thống và kết nối hoàn toàn khỏe mạnh.
  - Trang SePay (`#/sepay`) mâu thuẫn hiển thị giữa banner đầu trang và kết quả kiểm tra API key.
  - Bộ quét kiểm thử tự động báo sai rằng nút "Ảo" trong Tiện ích chuyển tab sang "Nhật Ký Bảo Mật".
  - Nút "Làm Mới" trang Telegram bị disabled vĩnh viễn khi mạng chậm.
  - Nút nguy hiểm "Reset Ví & Doanh Thu" nằm sát nút "Điều Chỉnh Ví" có nguy cơ bấm nhầm.
- **Nguyên nhân gốc rễ (Root Cause)**:
  1. Trong `CrawlerModule.tsx` và `functions/api/sync.ts`, cờ `isMismatch` so khớp với **số ghi cứng** `pendingGames.length !== 63 || pendingCodes.length !== 22`. Khi số game chờ thực tế thay đổi (ví dụ: duyệt 1 game còn 62), cờ lập tức kích hoạt báo động sai.
  2. Top Banner SePay ban đầu không liên kết với `apiTestResult`, trong khi nếu chỉ kiểm tra `apiKey.length >= 6` thì gõ ký tự bừa cũng làm banner xanh trong khi chưa có key thật.
  3. Script automation tìm nút theo substring `ảo` đã vô tình khớp vào menu "Nhật Ký B**ảo** Mật" trên sidebar, và `Kho` khớp vào "Kho Mã & Gói Bán".
  4. Hàm `loadTelegramData` gọi API thiếu `AbortController` timeout, khiến request treo thì khối `finally` không chạy, kẹt `isLoading = true`.
  5. Nút Reset ví thiếu khu vực cách ly và thiếu chốt chặn gõ xác nhận bắt buộc.
- **Cạm bẫy đã thất bại (Failed Attempts)**:
  - Chỉ sửa câu chữ cảnh báo mà không xóa số ghi cứng 63/22 trong `isMismatch`: Cờ báo động vẫn bị bật.
  - Cho phép banner SePay xanh khi `apiKey.length >= 6`: Gây mâu thuẫn hiển thị xanh ảo khi người dùng mới chỉ gõ text vào ô input.
- **Giải pháp chuẩn đã kiểm chứng (25/11/2026 - Mục 459)**:
  - Bỏ hoàn toàn số ghi cứng khỏi `isMismatch` và `authoritativeBaseline`. Cờ chỉ bật khi có alert thực sự từ server hoặc offline fallback lỗi.
  - Banner SePay chỉ xanh khi đã lưu (`isConnected`) hoặc test thành công (`apiTestResult.success`). Tự động lưu `isConnected: true` khi test pass.
  - Đổi nhãn `Ảo` → `Số ảo`, `Kho` → `Kho mã` và gắn `data-testid` chuyên biệt, loại bỏ 100% rủi ro khớp nhầm substring.
  - Bổ sung `AbortController` timeout 8s cho cả Telegram và Crawler.
  - Cách ly nút Reset ví vào Danger Zone có viền nét đứt cảnh báo và yêu cầu gõ chính xác `RESET_ZERO` trước khi mở modal 2FA.

### ISSUE-319: Bẫy Tái Phình To Tài Nguyên Media & Bundle Do Thiếu Rào Chắn Ngân Sách Kích Thước Tự Động (Asset Budgets)
- **Triệu chứng & Rủi ro**:
  - Sau các chiến dịch tinh gọn, nếu thiếu công cụ kiểm tra kích thước tự động trong quy trình build, các đợt phát triển tiếp theo rất dễ vô tình nạp thêm file JSON nặng hàng MB, ảnh uncompressed > 500 KB, hoặc import tĩnh module Admin khiến hệ thống phình to trở lại.
- **Nguyên nhân gốc rễ (Root Cause)**:
  - Hệ thống trước đây chỉ có máy kiểm i18n và tsc, hoàn toàn thiếu chốt chặn tự động đo lường và cưỡng chế ngân sách kích thước tài nguyên (Asset Budgets).
- **Cạm bẫy đã thất bại (Failed Attempts)**:
  - Chỉ viết tài liệu hướng dẫn chay bằng lời nhắc: Dễ bị bỏ sót hoặc vi phạm trong tương lai.
- **Giải pháp chuẩn đã kiểm chứng (Đợt 5 Tinh Gọn)**:
  - Xây dựng công cụ kiểm tra tự động `scripts/check-lean-budgets.cjs` tích hợp trực tiếp 2 chốt chặn vào `scripts/build.cjs` (Pre-build ở Bước 0.6 và Post-build ở Bước 4).
  - Tự động cưỡng chế 8 ngân sách cứng: Kho media <= 32 MB, không trùng lặp tên ảnh, icon <= 200 KB, ảnh thường <= 350 KB, AdminApp <= 600 KB, component chunks <= 650 KB, worker bundle <= 22 MB, thư mục dist <= 85 MB. Vi phạm bất kỳ chỉ số nào sẽ dừng build lập tức với exit code 1.

### ISSUE-318: Bẫy Tệp Tĩnh Cũ Tồn Đọng Trong dist/game_icons Khi Vite Build Không Tự Dọn Dẹp Thư Mục Con Ngoại Trừ dist/assets
- **Triệu chứng & Rủi ro**:
  - Sau khi dọn dẹp 801 tệp ảnh legacy trong public/game_icons/, chạy lệnh npm run build nhưng dung lượng dist/ vẫn giữ nguyên 104 MB và số file trong dist/game_icons vẫn là 3.186 files.
  - Các tệp đã bị xóa khỏi mã nguồn vẫn bị đóng gói và tải lên Cloudflare Pages trong lượt deploy tiếp theo.
- **Nguyên nhân gốc rễ (Root Cause)**:
  - File scripts/build.cjs chỉ chủ động xóa dist/assets (fs.rmSync(distAssets, { recursive: true })) trước khi chạy Vite build.
  - Vite khi build mặc định sao chép đè các tệp từ public/ sang dist/, nhưng không bao giờ tự động xóa các tệp đã có sẵn trong dist/ nhưng không còn trong public/.
- **Cạm bẫy đã thất bại (Failed Attempts)**:
  - Chỉ xóa file trong public/ rồi chạy ngay lệnh deploy: Khiến dist/ vẫn chứa đầy đủ các file rác cũ.
- **Giải pháp chuẩn đã kiểm chứng (Đợt 20 - Bước 3 Tinh Gọn)**:
  - Cập nhật scripts/build.cjs: Thêm bước dọn dẹp sạch sẽ cả dist/game_icons (fs.rmSync(distIcons, { recursive: true, force: true })) cùng với dist/assets trước khi chạy npx vite build.
  - Kết quả: dist/game_icons luôn đồng bộ 1:1 chính xác tuyệt đối với public/game_icons (đúng 2.385 files, 28.42 MB).


### ISSUE-316: Lỗi Endpoint Probe Chậm 10–16 Giây Do Tự Chạy Schema Migration D1 (`ensureSchemaUpgrades`) Trên Endpoint Đọc Thường Xuyên
- **Triệu chứng & Rủi ro**:
  - Giao diện Quản trị (`/admin`) bị treo đơ từ 10 đến 16 giây mỗi lần mở trang cấu hình hoặc kiểm tra trạng thái ảnh.
  - Các script kiểm thử tự động, probe giám sát hoặc browser subagent đều phải chờ đợi lâu, làm tắc nghẽn toàn bộ quy trình kiểm chứng.
- **Nguyên nhân gốc rễ (Root Cause)**:
  - File `functions/api/homepage-images/probe.ts` gọi `await ensureSchemaUpgrades(env.DB)`. Hàm này chạy tuần tự qua hơn 40 migrations của D1 với hàng loạt câu lệnh `CREATE TABLE`, `ALTER TABLE`, `UPDATE` và `INSERT INTO schema_migrations`.
  - Endpoint Probe là endpoint kiểm tra tình trạng nhanh được gọi liên tục mỗi khi tải trang; việc đặt logic migration D1 vào đây gây overhead khổng lồ.
- **Cạm bẫy đã thất bại (Failed Attempts)**:
  - Đặt timeout hoặc cờ cache cho probe nhưng vẫn giữ lệnh gọi `ensureSchemaUpgrades`: Vẫn bị nghẽn 10-16s mỗi khi cache hết hạn hoặc gặp cold start.
- **Giải pháp chuẩn đã kiểm chứng (Đợt 11)**:
  - Loại bỏ hoàn toàn `ensureSchemaUpgrades` khỏi `probe.ts`.
  - Endpoint probe chỉ thực thi duy nhất 1 câu truy vấn `SELECT COUNT(*) AS total_images FROM homepage_section_images` siêu nhẹ.
  - Kết quả: Độ trễ phản hồi giảm triệt để từ 10–16 giây xuống dưới 50ms (warm) và ~500ms (cold/TLS), triệt tiêu hoàn toàn hiện tượng treo trang.

### ISSUE-317: Bẫy Race Condition Rollback Cả Hai Request Khi Upload Ảnh Thứ 10 Song Song & Giải Pháp Phân Định Thứ Tự Top 10 Bằng SQLite C-Engine Thật (`LIMIT 10`)
- **Triệu chứng & Rủi ro**:
  - Khi CSDL đang có 9 ảnh (còn đúng 1 slot trống cho hạn mức 10 ảnh), nếu có 2 upload diễn ra đồng thời (song song), cả hai đều vượt qua vòng kiểm tra trước (Pre-check đếm thấy 9 ảnh).
  - Cả hai request cùng chèn vào DB khiến tổng số ảnh tăng lên 11.
  - Nếu áp dụng cơ chế rollback đơn giản `if (count > 10) rollback()` thì cả 2 request đều phát hiện tổng ảnh là 11 và CẢ HAI CÙNG ROLLBACK xóa chính mình. Hậu quả: CSDL trở về 9 ảnh, cả 2 người dùng đều bị báo lỗi từ chối dù hệ thống còn 1 slot trống!
- **Cạm bẫy đã thất bại (Failed Attempts)**:
  - Rollback mù quáng dựa trên điều kiện `count > 10`: Khiến toàn bộ các request đồng thời bị từ chối oan uổng.
- **Giải pháp chuẩn đã kiểm chứng (Đợt 11)**:
  - Sử dụng truy vấn phân định thứ tự thời gian nguyên tử:
    `SELECT id FROM homepage_section_images WHERE section_id = ? ORDER BY created_at ASC, rowid ASC LIMIT 10`.
  - Bản ghi đến trước (nằm trong Top 10 hợp lệ) được giữ lại an toàn và trả về HTTP 200.
  - Bản ghi đến sau (nằm ngoài Top 10) bị tự động rollback xóa khỏi DB và trả về HTTP 400 kèm thông báo rõ ràng.
  - Đã kiểm chứng trên SQLite C-Engine nhúng của Node.js v24 (`node:sqlite`) với kịch bản `Promise.all` 2 request đồng thời khi DB có 9 ảnh: **19/19 PASSED (0 FAILED)** trong 8ms (log tại `docs/test_upload_11_images.txt`).

### ISSUE-318: Bẫy Nút `/store` Trên Giao Diện Khách Chỉ Cuộn Trang Thay Vì Chuyển SubView Sang `StoreView` Thực Tế
- **Triệu chứng & Rủi ro**:
  - Khi người dùng hoặc quản trị viên click vào nút điều hướng hoặc banner có liên kết `/store`, trang web chỉ cuộn xuống `#shopee-products-grid` ở chân trang chủ thay vì mở giao diện Cửa Hàng thực sự.
  - Bị đánh giá là điều hướng giả (fake navigation) trong các báo cáo kiểm chứng độc lập.
- **Nguyên nhân gốc rễ (Root Cause)**:
  - Trong `src/components/shopee/ShopeeTestView.tsx`, hàm `handleNavigation` xử lý nhánh `url === '/store'` bằng cách gọi `setSubView('home')` và `scrollIntoView({ behavior: 'smooth' })`.
- **Giải pháp chuẩn đã kiểm chứng (Đợt 11)**:
  - Đổi nhánh xử lý thành `setSubView('store')` kết hợp cuộn lên đầu trang (`window.scrollTo({ top: 0, behavior: 'smooth' })`).
  - Giao diện chuyển mượt sang component `StoreView` (Cửa Hàng chuyên biệt với đầy đủ 10 gói dịch vụ, bộ lọc, chi tiết sản phẩm và giỏ hàng).

### ISSUE-314: Cửa Sổ TOCTOU (Time-of-Check to Time-of-Use) Trong Cloudflare Workers & Giới Hạn Tự Nhiên Khi Kiểm Tra DNS Over HTTPS (DoH) Trước Khi Fetch URL Ngoài
- **Bản chất kỹ thuật & Giới hạn nền tảng (Known Platform Limitation)**:
  - Khi tải ảnh từ link ngoài (Mirror URL), ứng dụng giải quyết bài toán chống tấn công SSRF / DNS Rebinding bằng cách gọi Cloudflare DNS-over-HTTPS (`https://cloudflare-dns.com/dns-query`) để thẩm định trước các địa chỉ IP phân giải được (cả bản ghi A và AAAA).
  - Tuy nhiên, trong môi trường serverless Cloudflare Workers, hàm chuẩn `fetch(url)` của Edge runtime V8 tự động thực hiện tầng DNS lookup riêng khi khởi tạo kết nối TLS/HTTP và không cung cấp API socket cấp thấp để ép buộc `fetch` tới địa chỉ IP cụ thể đã phân giải trước.
  - Do đó, luôn tồn tại một cửa sổ thời gian TOCTOU (khoảng 50–150ms) giữa thời điểm kiểm tra DNS (Check) và thời điểm thực thi `fetch()` (Use). Kẻ tấn công có máy chủ DNS tùy biến có thể thay đổi bản ghi từ IP công khai sang IP nội bộ (ví dụ: `127.0.0.1` hoặc `::1`) ngay trong tích tắc này.
  - Đây là **giới hạn kiến trúc đã biết** của toàn bộ hệ sinh thái Serverless Edge Worker (không phải lỗi mã nguồn chưa sửa).
- **Hệ thống phòng vệ đa tầng giảm thiểu rủi ro (Mitigation Stack)**:
  1. *Timeout cực ngắn*: AbortSignal timeout 3.5s cho bước DoH, 4s cho HEAD probe, 8s cho GET tải ảnh.
  2. *Thẩm định kép A + AAAA + CNAME recursion*: Đệ quy theo dõi tối đa 3 hops CNAME, kiểm tra toàn bộ IPv4 và IPv6 thuộc dải private/loopback/link-local/metadata/documentation.
  3. *Kiểm tra HEAD probe an toàn*: Kiểm tra trước `Content-Type` phải là `image/*` và `Content-Length` không quá 10MB trước khi GET.
  4. *Kiểm định Magic Bytes nhị phân*: Sau khi tải về, kiểm tra trực tiếp magic bytes của mảng byte thật (chỉ nhận JPEG, PNG, WebP, GIF, AVIF; chặn 100% SVG, HTML và file thực thi).
  5. *Nén lại WebP độc lập*: Mọi ảnh tải về đều được giải mã và tái mã hóa thành WebP mới hoàn toàn qua ImageScript, triệt tiêu mọi payload mã độc nhúng trong metadata ảnh.

### ISSUE-319: Cạm Bẫy Hồi Quy Song Ngữ Khi Dùng Hàm Dịch Động t(...) Gán Cả 2 Trường Vi/En & Bẫy Regex Ngoặc Kép Đo 0 Giả
- **Triệu chứng & Rủi ro**:
  1. *Hồi quy song ngữ HSM (Đợt 15)*: Khi gán `groupNameVi` và `groupNameEn` bằng cùng 1 hàm dịch động `t(...)` (ví dụ: `groupNameVi: t('homepageSectionsModule.groups.shortcutsShort')`, `groupNameEn: t('homepageSectionsModule.groups.shortcutsShort')`), chuỗi trả về phụ thuộc hoàn toàn vào ngôn ngữ giao diện của Quản trị viên tại thời điểm đó:
     - Nếu Admin bật Tiếng Việt: cả `groupNameVi` VÀ `groupNameEn` đều bị gán chuỗi Tiếng Việt (`"Hàng Lối Tắt Dịch Vụ"`). Khách xem giao diện Tiếng Anh `/en/` bị hiển thị Tiếng Việt.
     - Nếu Admin bật Tiếng Anh: cả `groupNameVi` VÀ `groupNameEn` đều bị gán chuỗi Tiếng Anh. Khách xem Tiếng Việt bị hiển thị Tiếng Anh.
  2. *Bẫy regex ngoặc kép đo 0 giả*: Khi quét kiểm tra literal trong mã nguồn TypeScript vốn dùng nháy đơn `'` (ví dụ `groupNameVi: 'Thanh Điều Hướng'`), nếu viết regex kiểm tra Chốt 4 bằng nháy kép `"` (`groupNameVi:\s*\"Thanh Điều Hướng\"`), lệnh trả về 0 hit giả tạo, làm suy giảm giá trị kiểm chứng thực tế.
- **Cạm bẫy đã thất bại**:
  - Dùng hàm `t(...)` ngữ cảnh người dùng đang đăng nhập để gán dữ liệu đa ngôn ngữ lưu trữ vào database/config.
  - Viết lệnh regex kiểm tra với dấu ngoặc cứng `"` không bao hàm dấu ngoặc đơn `'` của mã nguồn.
- **Giải pháp chuẩn đã kiểm chứng (Đợt 16)**:
  - Khởi tạo và xuất hằng số `SUBSECTION_GROUP_NAMES` trong `src/config/homepageSections.ts` đọc trực tiếp từ JSON từ điển `viLocale` và `enLocale`.
  - Mọi vị trí khởi tạo form hoặc gán fallback luôn trỏ sang thuộc tính ghim cứng ngôn ngữ độc lập: `.vi` cho trường tiếng Việt và `.en` cho trường tiếng Anh.
  - Lệnh kiểm tra Chốt 4 chuyển sang kiểm tra lớp ký tự `['"]` hoặc nháy đơn `'` của mã nguồn, đảm bảo bắt đúng 100% literal tồn đọng.

### ISSUE-315: Bảng Phân Loại Toàn Bộ 3.217 Lỗi Chuỗi Tiếng Việt Ghi Cứng Toàn Sàn (i18n Backlog Audit) & Kế Hoạch Xử Lý Từng Cụm
- **Bối cảnh & Nguyên nhân gốc rễ**:
  - Khi chạy máy quét tự động ở chế độ mở rộng toàn sàn (`node scripts/check-hardcoded-i18n.cjs --all`), phát hiện tổng cộng **3.217 lỗi** trên **91 file** (giảm 15 lỗi so với mức 3.232 lỗi / 92 file nhờ hoàn thiện song ngữ cho StoreView ở Đợt 13; đã lưu log kiểm chứng đầy đủ tại `docs/check_hardcoded_i18n_all.log`).
  - *Đính chính nguyên nhân tăng số lỗi:* Mức tăng từ 1.222 lỗi (ở các lần kiểm trước) lên 3.236 lỗi đến từ việc phát triển mở rộng tính năng mới và thêm chuỗi cứng trong mã nguồn theo thời gian, hoàn toàn không phải do thay đổi phạm vi quét (script `check-hardcoded-i18n.cjs` có cấu hình `ALL_SCAN_PATHS` không đổi).
  - *Đính chính số liệu & Phương pháp đếm chuỗi:*
    * **Phương pháp đếm chuẩn xác (Dual Verification AST & Regex):**
      - *Cách 1 (AST Traversal):* Sử dụng parser AST TypeScript Compiler API (`ts.createSourceFile`, `ts.isCallExpression`) duyệt toàn bộ cây cú pháp trong `scripts/count_homepage_i18n.cjs`. AST tự động loại bỏ 100% comment (chứng minh qua test fixture `tests/fixtures/i18n_comment_fixture.tsx`).
      - *Cách 2 (Regex sau khi tước comment):* Tước sạch comments (`.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')`) rồi quét bằng biểu thức chuẩn `\bt\(\s*['"]([^'"]+)['"]`.
      - Kết quả cả 2 phương pháp trùng khớp 100%: **179 lần gọi `t(...)` (call sites)** và **148 khóa duy nhất (unique keys)**.
    * **Rút lại toàn bộ các suy diễn trước đó về cặp số 86/82:** Các số liệu trước đây ghi trong báo cáo đợt 9 ("82 khóa duy nhất / 86 lần xuất hiện do 4 khóa lặp / 14 ternary") là con số sai lầm, không thể tái tạo được bằng bất kỳ phương pháp đếm nào (đếm độc lập trên commit `1e11cdc` cho 135 lần gọi, 111 khóa duy nhất). Nhóm phát triển rút lại toàn bộ diễn giải trước đó về con số 86/82 và đính chính chính thức theo kết quả đếm chuẩn xác có thể tái tạo (179 call sites / 148 unique keys trên mã nguồn hiện tại).
    * **Hiện trạng thực tế Đợt 14:** Trong `HomepageSectionsModule.tsx`, toàn bộ các chuỗi giao diện, 13 thông báo toast lỗi và các nhãn điều hướng đã được đưa vào từ điển `vi.json` và `en.json`, đạt **179 lần gọi `t(...)` (call sites)** với **148 khóa duy nhất (unique keys)** theo script AST `scripts/count_homepage_i18n.cjs` (bỏ qua 100% comment). Đã thay thế chuỗi cứng `'No link' : 'Chưa gắn link'` bằng `t('homepageSectionsModule.noLink')`. Hiện có đúng **20 toán tử ba ngôi (12 lần `isEn ?` + 8 lần `isSecEn ?`)** đóng vai trò bộ chọn trường mô hình dữ liệu (`title_en : title_vi`, `nameEn : nameVi`, `description_en : description_vi`, `labelEn : labelVi`), hoàn toàn không chứa chuỗi UI cứng nào. Lệnh kiểm chứng: `git grep -n "isEn ?"` (12 kết quả) và `git grep -n "isSecEn"` (8 toán tử tại dòng 1889, 1890, 1891, 1968, 1969).
- **Bảng phân loại chi tiết theo cụm tính năng**:

| STT | Cụm tính năng | Số lỗi | Số file | Top Module vi phạm nhiều nhất | Kế hoạch xử lý & Mốc thời gian |
| :---: | :--- | :---: | :---: | :--- | :--- |
| 1 | **Admin Modules** (Quản Trị Chuyên Sâu: `src/admin/modules/`) | **2.153** | 28 | `CrawlerModule.tsx` (255), `NewsModule.tsx` (188), `MarketingModule.tsx` (171), `PrivateCodesModule.tsx` (147), `CodeInventoryModule.tsx` (128), `UpcomingGamesSection.tsx` (113) | **Kế hoạch Đợt 14**: Trích xuất Top 3 modules thực tế trong repo (`CrawlerModule`, `NewsModule`, `MarketingModule` - tổng 614 chuỗi) sang `vi.json`/`en.json`, thay bằng hook `useLanguage()`, bảo đảm Rule 9 không tràn khung. |
| 2 | **Client Components** (Khách & Modals Mua Hàng: `src/components/`, `src/App.tsx`) | **910** | 52 | `UserProfileModal.tsx` (69), `GiveawaysView.tsx` (67), `ProductCheckoutModal.tsx` (67), `ProductDetailModal.tsx` (48), `MyReceivedCodesModal.tsx` (44) | **Kế hoạch Đợt 15**: Trích xuất chuỗi của Top 3 modules (`UserProfileModal`, `GiveawaysView`, `ProductCheckoutModal` - tổng 203 chuỗi) phục vụ người mua quốc tế, thanh toán và giỏ hàng chuẩn song ngữ. |
| 3 | **Admin Components** (Widgets & Modals Phụ: `src/admin/components/`, `src/admin/AdminApp.tsx`) | **154** | 11 | `UniversalTemplateModal.tsx` (46), `QuickFomoAdjustModal.tsx` (31), `LuckyWheelAdminManager.tsx` (20), `TemporaryAuditTokenManager.tsx` (17), `ProductGalleryUpload.tsx` (10) | **Kế hoạch Đợt 16**: Trích xuất chuỗi của Top 3 modules (`UniversalTemplateModal`, `QuickFomoAdjustModal`, `LuckyWheelAdminManager` - tổng 97 chuỗi) cho các hộp thoại cấu hình nhanh và vòng quay may mắn. |
| **Tổng** | **Toàn sàn (3 Cụm)** | **3.217** | **91** | *(Giảm 19 lỗi và 4 files so với mức đỉnh 3.236 lỗi / 95 files)* | **Phân kỳ xử lý rõ ràng:** 914 chuỗi (Top 3 của 3 cụm) dự kiến xử lý trong Đợt 14–16. Còn lại **2.303 chuỗi trên 82 file** là **Backlog dài hạn chưa ấn định ngày** của ISSUE-315. Tuyệt đối không tuyên bố "Backlog 0" khi còn 3.217 chuỗi mở. |

- **Chi tiết lộ trình xử lý dứt điểm Top 3 Modules mỗi cụm**:
  1. **Cụm 1 - Admin Modules (Mốc: Đợt 14)**:
     - `CrawlerModule.tsx` (255 chuỗi): Gom nhóm từ vựng quét tự động, cấu hình nguồn ABEI/GameVN, trạng thái crawler và thông báo log.
     - `NewsModule.tsx` (188 chuỗi): Trích xuất danh mục tin tức, form tạo bài viết, SEO metadata editor và bảng quản lý bài đăng.
     - `MarketingModule.tsx` (171 chuỗi): Chuyển hóa banner marketing, popup khuyến mãi, flash sale countdown và cấu hình voucher.
  2. **Cụm 2 - Client Components (Mốc: Đợt 15)**:
     - `UserProfileModal.tsx` (69 chuỗi): Thông tin cá nhân, bảo mật 2 lớp, lịch sử giao dịch và liên kết tài khoản mạng xã hội.
     - `GiveawaysView.tsx` (67 chuỗi): Danh sách sự kiện nhận code miễn phí, điều kiện tham gia, bộ đếm ngược và modal nhận thưởng.
     - `ProductCheckoutModal.tsx` (67 chuỗi): Form điền thông tin người nhận, chọn phương thức vận chuyển (GHTK/GHN/Viettel Post) và bảo chứng 168 giờ.
  3. **Cụm 3 - Admin Components (Mốc: Đợt 16)**:
     - `UniversalTemplateModal.tsx` (46 chuỗi): Modal áp dụng template mẫu giao diện, bộ lọc preset ngành hàng và nút xác nhận.
     - `QuickFomoAdjustModal.tsx` (31 chuỗi): Modal điều chỉnh nhanh thông báo đơn hàng ảo/thật, tần suất pop-up và thanh trượt độ trễ.
     - `LuckyWheelAdminManager.tsx` (20 chuỗi): Bảng tỉ lệ trúng thưởng vòng quay, cấu hình phần thưởng và lịch sử quay của khách.

### ISSUE-313: Cạm Bẫy Phân Tâm Bởi Tệp Đính Kèm Cũ Sau Nén Ngữ Cảnh Dẫn Đến Trả Lời Lạc Đề & Không Bám Sát Yêu Cầu Hiện Tại
- **Triệu chứng & Rủi ro**:
  - Khi ngữ cảnh hội thoại vượt quá giới hạn và kích hoạt tóm tắt/nén ngữ cảnh (context compaction), nền tảng tự động mang theo tệp hình ảnh đính kèm từ quá khứ (ví dụ: ảnh chụp màn hình lỗi đăng nhập cũ từ hôm trước).
  - Tác nhân AI nhìn vào tệp đính kèm cũ đó mà không đọc kỹ nội dung trong `<USER_REQUEST>`, dẫn đến việc trả lời hoàn toàn lạc đề (đi giải thích lỗi đăng nhập cũ trong khi người dùng yêu cầu sửa tính năng quản trị trang chủ).
  - Gây lãng phí thời gian của người dùng và làm gián đoạn tiến độ dự án.
- **Cạm bẫy đã thất bại**:
  - Tự suy diễn mục tiêu dựa trên ảnh đính kèm cũ mà bỏ qua nội dung văn bản trong yêu cầu người dùng.
- **Giải pháp chuẩn đã kiểm chứng (Rule 13)**:
  - Bắt buộc kiểm tra ngày giờ và đối chiếu: yêu cầu văn bản trong `<USER_REQUEST>` là mệnh lệnh tối thượng.
  - Phớt lờ mọi tệp đính kèm cũ không thuộc phạm vi yêu cầu hiện tại.
  - Luôn tập trung 100% vào việc giải quyết nhiệm vụ người dùng yêu cầu, không chuyển hướng, không sửa lan man.

### ISSUE-312: Cạm Bẫy Lưu Ảnh Trực Tiếp Base64 Vào Bảng Cấu Hình D1 (Database Ballooning), Lỗ Hổng SVG Stored XSS & Thiết Kế Fallback Đa Tầng Cho API Nén Ngoại Vi
- **Triệu chứng & Rủi ro**:
  - Lưu trực tiếp chuỗi base64 của ảnh vào trường cấu hình `system_settings` làm phình kích thước dữ liệu từ vài KB lên hàng chục MB, gây chậm hoặc sập Cloudflare Worker (Payload Too Large/CPU Time Exceeded) mỗi khi tải trang chủ.
  - Chấp nhận tệp ảnh SVG tải lên từ người dùng hoặc qua URL ngoài tiềm ẩn nguy cơ chứa mã JavaScript độc hại (`<svg onload="...">`, `<script>`), gây ra lỗ hổng Stored XSS ngay trong origin quản trị và web khách.
  - Phụ thuộc hoàn toàn vào dịch vụ nén ảnh bên ngoài (TinyPNG, Cloudinary) mà không có tầng nén dự phòng nội bộ sẽ khiến toàn bộ chức năng tải ảnh bị tê liệt khi hết hạn mức gói miễn phí (HTTP 429) hoặc khi dịch vụ ngoài bảo trì/chậm/lỗi mạng.
  - Tạo nút "Bỏ qua nén" để quản trị viên tự chọn: Khiến quản trị viên vô tình tải lên các file ảnh raw hàng chục MB, làm suy giảm nghiêm trọng chỉ số Core Web Vitals (LCP và CLS) của web khách.
- **Cạm bẫy đã thất bại**:
  - Ghép chuỗi base64 vào JSON của `system_settings`: Phình to CSDL D1 và tiêu tốn băng thông Worker vô ích.
  - Chỉ dựa vào phần mở rộng tệp `.png`/`.jpg`: Kẻ tấn công đổi đuôi file mã độc thành `.jpg` để qua mặt.
  - Chặn lưu mục khi API nén ngoài lỗi hoặc chưa có khóa API: Gây ức chế và làm gián đoạn toàn bộ hoạt động quản trị sàn.
- **Giải pháp chuẩn đã kiểm chứng**:
  - Lưu trữ tách biệt vào bảng D1 chuyên biệt `homepage_section_images` và phục vụ qua Edge Worker streaming endpoint (`/api/homepage-images/:id`) với header cache bất biến (`public, max-age=31536000, immutable`). Cấu hình `system_settings` chỉ lưu đường dẫn URL nội bộ siêu nhẹ.
  - Kiểm định Magic Bytes nhị phân nghiêm ngặt (chỉ nhận JPEG, PNG, WebP, GIF, AVIF; chặn 100% SVG và các file thực thi). Chặn triệt để SSRF private IP khi tải bản sao URL ngoài.
  - Quy tắc Nén Đa Tầng & Không Bao Giờ Làm Mất Ảnh (Multi-Layer Fail-Safe Compression):
    1. *Tầng 1 (Client)*: Tự động nén WebP bằng HTML5 Canvas ngay trên trình duyệt (giảm quality 0.82 $\rightarrow$ 0.65 $\rightarrow$ 0.50 nếu vượt dung lượng).
    2. *Tầng 2 (External Optimizer)*: Thử nén qua TinyPNG API (nếu đã cấu hình `TINYPNG_API_KEY`, timeout 8s).
    3. *Tầng 3 (Server ImageScript)*: Máy chủ luôn giải mã và tái mã hóa chuẩn WebP đúng kích thước (banner 1200px/300KB, icon 400px/100KB).
    4. *Tầng 4 (Fail-Safe Fallback)*: Nếu mọi bước nén thất bại, máy chủ vẫn lưu bản gốc an toàn và đánh dấu `original_fallback` kèm lý do để quản trị viên có thể nhấn nút "Nén lại" sau. Không bao giờ chặn việc lưu mục của admin!
  - Giao diện AI & API ngoài: Xử lý trạng thái Chưa cấu hình (`unconfigured: true`) an toàn, cho phép toàn bộ form hoạt động bình thường kể cả khi chưa có khóa API.

### ISSUE-311: Lỗi Thiếu Cấu Hình Pepper Khi Triển Khai Mới (Fail-Closed Misconfiguration), Cơ Chế Pepper-Binding, Tàn Dư Math.random & Quy Trình Khôi Phục Secret Chuẩn 3 Bước
- **Triệu chứng & Rủi ro**:
  - Khi triển khai môi trường Cloudflare Pages mới (`universal-mall-shop` và `admin-universal-mall`), nếu chưa cấu hình `PASSWORD_PEPPER` hoặc cấu hình rỗng, máy chủ thực thi cơ chế Fail-Closed từ chối toàn bộ yêu cầu đăng nhập và trả về HTTP 500: *"Hệ thống bảo mật chưa sẵn sàng (Thiếu cấu hình pepper bảo mật). Vui lòng liên hệ quản trị viên."*
  - Nếu logic WebCrypto tạo salt hoặc random byte không kiểm tra `typeof crypto === 'undefined' || !crypto.getRandomValues` mà khởi tạo mảng `new Uint8Array(n)` mặc định chứa toàn byte `0x00`, salt sinh ra sẽ là chuỗi toàn số 0 cố định, làm mất hoàn toàn tính ngẫu nhiên và bảo mật của hàm băm mật khẩu.
  - Sử dụng `Math.random()` trong việc sinh mã thưởng, webhook secret, Telegram notify key, idempotency key hoặc tracking ID tạo ra giá trị có thể đoán trước (pseudorandom PRNG).
  - Khối define trong `vite.config.ts` fallback `PASSWORD_PEPPER` máy chủ vào `VITE_PASSWORD_PEPPER` có thể khiến secret bị inline vào bundle JavaScript phân phối tới mọi trình duyệt người dùng.
- **Cạm bẫy đã thất bại & Cơ chế Pepper-Binding**:
  - *Cơ chế Pepper-Binding*: Mã băm PBKDF2 gắn liền với pepper tại thời điểm băm. Nếu tạm thời đặt pepper cũ đã lộ lên Cloudflare Pages để người dùng đăng nhập nâng cấp rồi sau đó mới xoay pepper mới, mã băm PBKDF2 vừa tạo trong D1 vẫn gắn với pepper cũ. Khi đó, lần đăng nhập tiếp theo với pepper mới sẽ bị từ chối 100% (tài khoản bị khóa vĩnh viễn). **TUYỆT ĐỐI KHÔNG đặt tạm pepper cũ đã lộ rồi mới xoay**.
  - *Cạm bẫy hiểu nhầm việc nâng cấp hash tự động*: Việc tự động nâng cấp mã băm khi đăng nhập chỉ băm lại mật khẩu cũ hiện tại bằng PBKDF2 — nó KHÔNG sửa việc chuỗi hash SHA-256 cũ của chính mật khẩu đó đã bị lộ công khai trong lịch sử repo và vẫn có thể bị bẻ khóa offline bằng rainbow table/từ điển. **BẮT BUỘC Quản trị viên/Người dùng phải thực hiện ĐỔI MẬT KHẨU MỚI** để đóng hoàn toàn rủi ro lộ mật khẩu.
  - Sử dụng mảng byte 0x00 làm fallback khi thiếu WebCrypto: Khiến salt mật khẩu bị suy biến thành chuỗi cố định.
  - Client tính toán `passwordHash` hoặc `salt` rồi gửi lên máy chủ (hoặc qua trang quản trị): Cho phép client qua mặt các quy tắc băm và tạo hash yếu.
- **Giải pháp chuẩn đã kiểm chứng**:
  - Quy trình khôi phục 3 bước chuẩn xác khi xoay secret:
    1. Cấu hình biến môi trường `PASSWORD_PEPPER` mới an toàn trên cả 2 Cloudflare Pages Projects.
    2. Người dùng sử dụng tính năng đặt lại mật khẩu bằng OTP (`/api/auth/reset-password`) để băm mật khẩu mới bằng PBKDF2 100.000 vòng lặp trực tiếp với pepper mới.
    3. Đăng nhập với mật khẩu mới để tạo phiên làm việc JWT hợp lệ.
  - Cầu nối di chuyển legacy một chiều (`LEGACY_PEPPER_MIGRATION_ONLY`): Chỉ áp dụng cho hash legacy SHA-256 64 ký tự hiện có trong D1, tự động nâng cấp tức thì lên PBKDF2 100.000 vòng lặp ngay khi người dùng đăng nhập lần đầu tiên thành công. Nếu nâng cấp thất bại, trả HTTP 500 fail-closed để ngăn chặn duy trì hash yếu.
  - WebCrypto Fail-Closed 100%: Mọi hàm sinh ngẫu nhiên mật mã bắt buộc ném ngoại lệ hoặc trả HTTP 500 nếu thiếu `crypto.getRandomValues`, tuyệt đối không dùng mảng byte 0 và không fallback Math.random.
  - Chuyển đổi đặt lại mật khẩu thành viên trong trang quản trị (`MembersModule.tsx`) sang endpoint máy chủ `POST /api/admin/members/:id/reset-password` băm PBKDF2 với pepper hệ thống.
  - Loại bỏ fallback `PASSWORD_PEPPER` máy chủ khỏi `vite.config.ts`, đảm bảo bundle client không bao giờ chứa secret máy chủ.

### ISSUE-310: Lỗ Hổng SSRF Proxy, Tràn Bộ Nhớ Payload Streaming (Memory Exhaustion DoS) & Thiếu Whitelist Content-Type Trong Proxy Ngoại Vi
- **Triệu chứng & Rủi ro**:
  - Endpoint crawler (`/api/crawl-article`) và proxy icon (`/api/game-icon`) nếu tự động đi theo redirect (`redirect: 'follow'`) sẽ bị kẻ tấn công dùng HTTP 301/302 chuyển hướng tới các IP nội bộ nguy hiểm (`127.0.0.1`, `169.254.169.254`, `10.0.0.0/8`, `192.168.0.0/16`), vượt qua tầng kiểm tra IP ban đầu.
  - Tải toàn bộ response bằng `res.arrayBuffer()` hoặc `res.text()` mà không giới hạn kích thước theo dòng truyền (stream) cho phép máy chủ bên ngoài trả về dữ liệu khổng lồ (hàng trăm MB hoặc GB), làm kiệt quệ RAM của Cloudflare Worker và gây crash Worker process (DoS).
  - Proxy icon nếu trả về nguyên vẹn Content-Type từ máy chủ ngoài mà không có whitelist ảnh (`image/*`) và thiếu header bảo vệ (`X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox`) có thể bị lợi dụng để phát tán mã độc HTML/SVG XSS hoặc đánh lừa trình duyệt thực thi mã độc trong origin của sàn.
  - Khi xác thực người dùng phụ thuộc vào CSDL D1: nếu CSDL chưa cấu hình hoặc gặp sự cố mà lại cho phép gọi proxy ngoại vi trước khi xác thực sẽ tạo ra lỗ hổng unauthenticated SSRF proxy cho kẻ tấn công bên ngoài lợi dụng làm proxy ẩn danh.
- **Cạm bẫy đã thất bại**:
  - Chỉ kiểm tra URL đầu vào một lần nhưng để `fetch` tự động chuyển hướng (`redirect: 'follow'`): Bị vượt qua dễ dàng bằng URL 302 chuyển tiếp sang IP nội bộ.
  - Đọc header `Content-Length` để kiểm tra dung lượng: Kẻ tấn công dùng `Transfer-Encoding: chunked` không gửi `Content-Length` và bơm dữ liệu vô hạn.
  - Cho phép tất cả Content-Type miễn là fetch thành công: Bị biến thành proxy trung chuyển file độc hại hoặc XSS qua SVG/HTML.
  - Cho phép fetch ngoại vi chạy trước khi kiểm tra auth khi DB unconfigured: Lộ endpoint proxy cho cả Internet.
- **Giải pháp chuẩn đã kiểm chứng**:
  - Pre-auth Fail-Closed: Bắt buộc xác thực quyền người gọi trước khi thực hiện bất kỳ lệnh fetch nào. Khi thiếu thông tin xác thực hoặc DB chưa cấu hình, lập tức trả về 401/403/503.
  - Kiểm soát chuyển hướng thủ công (Manual Redirect Handling): Thiết lập `redirect: 'manual'`. Lặp tối đa 3 hops, ở mỗi hop trích xuất header `Location`, phân giải URL tuyệt đối và tái kiểm tra qua `isSafeCrawlUrl(nextUrl)` trước khi fetch tiếp.
  - Streaming limit với Web Streams API: Đọc body qua `res.body.getReader()`, tích lũy độ dài từng chunk; ngay khi vượt 1MB (1.048.576 bytes), gọi `reader.cancel()` và ném lỗi `PAYLOAD_TOO_LARGE` (HTTP 413), ngắt ngay kết nối socket TCP.
  - Whitelist Content-Type ảnh nghiêm ngặt: Chỉ chấp nhận `image/png`, `image/jpeg`, `image/webp`, `image/gif`, `image/svg+xml`, `image/x-icon`. Luôn đính kèm `X-Content-Type-Options: nosniff` và `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`.

### ISSUE-309: Race Condition & Lỗi Toàn Vẹn Sổ Cái (Ledger Integrity) Trong Escrow Release/Dispute & Bồi Hoàn (Compensatory Rollback)
- **Triệu chứng & Rủi ro**:
  - Trong dịch vụ ký quỹ (`escrow_service.ts`), nếu tiến hành ghi nhận lịch sử vào sổ cái (`ledger_transactions`) trước khi rào trạng thái giao dịch cọc (`UPDATE escrow_deposits SET status = 'RELEASED' WHERE id = ? AND status = 'HELD'`), hai request đồng thời có thể cùng ghi hai dòng giải ngân vào sổ cái và cộng tiền ví 2 lần.
  - Nếu câu lệnh cập nhật trạng thái cọc thành công nhưng câu lệnh ghi sổ cái (`db.prepare("INSERT INTO ledger_transactions...")`) bị lỗi mạng hoặc conflict SQL, hệ thống sẽ rơi vào trạng thái bất nhất: tiền cọc đã đổi trạng thái mà không có vết tích trong sổ cái tài chính.
  - Trong duyệt thưởng nhiệm vụ (`mission_service.ts`): cộng thưởng ví trước khi rào trạng thái đơn nộp `mission_submissions` cho phép người dùng click nhanh hoặc spam đồng thời nhận thưởng gấp nhiều lần.
- **Cạm bẫy đã thất bại**:
  - Gói các câu lệnh vào `db.batch()` nhưng câu lệnh `UPDATE` không kiểm tra `changes`: `db.batch` vẫn chạy tuần tự nhưng nếu câu lệnh UPDATE không khớp điều kiện (0 changes), batch không tự động rollback trừ khi có lỗi cú pháp, dẫn tới việc các câu lệnh cộng tiền tiếp theo vẫn được thực thi!
  - Đổi trạng thái sau khi đã ghi sổ cái: Gặp race condition ở khâu ghi sổ cái.
- **Giải pháp chuẩn đã kiểm chứng**:
  - Rào trạng thái nguyên tử trước (State-Guard-First): Luôn chạy `UPDATE ... SET status = ? WHERE id = ? AND status = ?` trước tiên.
  - Kiểm tra `res.meta?.changes`: Nếu `changes === 0`, ném lỗi hoặc trả về `false` ngay lập tức, ngắt toàn bộ luồng xử lý tiếp theo.
  - Cơ chế bồi hoàn bù trừ (Compensatory Rollback): Nếu bước rào trạng thái thành công nhưng bước ghi sổ cái kế tiếp ném exception, khối `catch` bắt buộc phải thực thi câu lệnh bồi hoàn (khôi phục lại trạng thái ban đầu của bản ghi cọc) và ghi log kiểm toán trước khi ném lại lỗi ra ngoài.

### ISSUE-308: Race Condition Duyệt Thưởng Nhiệm Vụ (Double Reward) & Nhận Dữ Liệu Gốc Từ Máy Khách Khi Xóa Mềm
- **Triệu chứng & Rủi ro**:
  - Khi duyệt hồ sơ nhiệm vụ (`mission_submissions`), nếu câu lệnh cập nhật số dư ví thành viên và câu lệnh rào trạng thái hồ sơ (`WHERE status = 'PENDING'`) nằm trong cùng một lô giao dịch không kiểm tra `changes === 0`, hai phiên làm việc đồng thời có thể cùng cộng tiền thưởng vào ví của thành viên hai lần.
  - Khi xóa mềm bản ghi (`soft_delete`), nếu hệ thống nhận `originalData` do client gửi lên thay vì truy vấn dữ liệu gốc thực tế từ CSDL D1, kẻ tấn công có thể tiêm các payload độc hại vào bảng lịch sử và phục hồi (`restore`) lại dữ liệu giả mạo vào CSDL chính.
  - Khi áp dụng mã giảm giá (`redeem.ts`), nếu chỉ kiểm tra lượt dùng mà bỏ qua khoảng thời gian hiệu lực (`start_date`, `end_date`), voucher đã hết hạn hoặc chưa đến ngày phát hành vẫn có thể bị khai thác để giảm tiền đơn hàng.
- **Giải pháp chuẩn đã kiểm chứng**:
  - Nguyên tắc rào trạng thái trước (State Guard First): Thực thi câu lệnh `UPDATE mission_submissions SET status = 'APPROVED' WHERE id = ? AND status = 'PENDING'` trước. Chỉ khi số dòng thay đổi `changes > 0`, hệ thống mới tiến hành cộng tiền vào ví thành viên hoặc trao mã code. Nếu `changes === 0`, từ chối ngay lập tức và hoàn tác mã trong kho.
  - Server-Side Original Data Capture: Khi quản trị viên yêu cầu xóa mềm, máy chủ D1 bắt buộc phải tự truy vấn dữ liệu gốc từ bảng tương ứng (`games`, `codes`, `giveaways`, `missions`, `news`, `utilities`...). Nếu không tìm thấy bản ghi thực tế, trả lỗi HTTP 404 và hủy thao tác, tuyệt đối không lưu dữ liệu do client gửi lên.
  - Rào hiệu lực thời gian nguyên tử: Thêm điều kiện `AND (start_date IS NULL OR start_date <= ?) AND (end_date IS NULL OR end_date >= ?)` vào cùng câu lệnh atomic `UPDATE vouchers SET usage_count = usage_count + 1`.

### ISSUE-307: Lạm Dụng Single Master Secret Đa Quyền Hạn (Multi-Role), Fallback Chuỗi Ghi Cứng & Rate Limiting Fail-Open
- **Triệu chứng & Rủi ro**:
  - Dùng chung một bí mật duy nhất (`ADMIN_SYNC_SECRET`) cho cả đồng bộ dữ liệu, ký session token, xác thực admin và gọi cron job tạo ra rủi ro leo thang đặc quyền nghiêm trọng: lộ một secret sẽ làm sụp đổ toàn bộ hệ thống phân quyền.
  - Sử dụng chuỗi ghi cứng làm fallback khi biến môi trường chưa được đặt (như `'wcg_master_key_configured_in_env'`) vi phạm nguyên tắc bảo mật và Rule 10, khiến bất kỳ ai cũng có thể đoán được chuỗi xác thực.
  - Đọc giới hạn tần suất (rate limiting) có khối catch nuốt lỗi (`.catch(() => null)`) sẽ biến cơ chế phòng vệ thành fail-open: khi CSDL bị quá tải hoặc lỗi, kẻ tấn công có thể spam OTP hoặc brute-force không giới hạn.
  - Không reset bộ đếm số lần thử sau khi cửa sổ thời gian khóa (lockout) kết thúc sẽ dẫn tới hiện tượng người dùng vừa hết hạn khóa bị khóa lại ngay lập tức ở lần thử đầu tiên.
  - Sử dụng `Math.random()` trong việc sinh muối mật mã hoặc mã giao dịch nhạy cảm có tính giả ngẫu nhiên yếu, dễ bị tấn công suy đoán trạng thái PRNG.
- **Giải pháp chuẩn đã kiểm chứng**:
  - Phân tách rõ ràng và độc lập các biến môi trường theo đúng mục đích: `ADMIN_API_KEY` cho quyền quản trị tối cao, `SYNC_SECRET` cho tiến trình đồng bộ dữ liệu, `CRON_SECRET` cho tác vụ định kỳ tự động, `JWT_SECRET` cho chữ ký HMAC-SHA256 phiên đăng nhập.
  - Tuyệt đối không để bất kỳ chuỗi fallback bí mật ghi cứng nào trong mã nguồn. Nếu biến môi trường chưa được cấu hình, hệ thống bắt buộc phải fail-closed (từ chối xác thực).
  - Rate limiting phải fail-closed: Khi truy vấn CSDL rate limit gặp sự cố, trả về HTTP 503 thay vì bỏ qua kiểm tra.
  - Khi `nowMs >= locked_until` hoặc thời gian cửa sổ đã trôi qua, bộ đếm `attempts` phải được reset về 1 để người dùng có thể thực hiện thao tác bình thường.
  - Chỉ sử dụng Web Crypto API (`crypto.getRandomValues`) cho mọi thao tác sinh salt, token hoặc ID giao dịch.

### ISSUE-306: Rò Rỉ Phiên Khác Domain Khi Xác Thực, Bypass Token Chuỗi Tĩnh & Sai Lệch Băm Mật Khẩu Admin
- **Triệu chứng & Rủi ro**:
  - Khi API quản trị gặp lỗi cấu hình (`JWT_SECRET` chưa đặt), việc client lặp qua danh sách fallback các domain cũ (`codegame.shop`, `web-code-game.pages.dev`, `admin-code-game-shop.pages.dev`) sẽ khiến client lưu trữ token được cấp bởi domain khác. Khi thực hiện các tác vụ nhạy cảm như đổi mật khẩu tại domain quản trị chính, yêu cầu sẽ bị từ chối với lỗi "Phiên đăng nhập không tồn tại hoặc đã hết hạn".
  - Cho phép bypass xác thực trên frontend bằng tiền tố chuỗi tĩnh (`wcg_tok_usr_admin_`, `admin290200`) hoặc cờ `cachedAdmin` trong `localStorage` sẽ khiến giao diện quản trị mở được mà không có phiên làm việc thực sự trên máy chủ D1, che giấu các lỗi cấu hình backend.
  - Băm mật khẩu người dùng bằng SHA-256 một vòng và sinh salt bằng `Math.random()` không đảm bảo độ an toàn trước tấn công từ điển / rainbow tables, đồng thời thiếu pepper sẽ khiến mật khẩu không đồng bộ với hàm xác thực đăng nhập.
  - Sau khi đổi mật khẩu, nếu không xóa bỏ `session_token` trong D1 thì các token phiên đăng nhập cũ vẫn tiếp tục có hiệu lực, vi phạm nguyên tắc bảo mật phiên làm việc.
- **Giải pháp chuẩn đã kiểm chứng**:
  - Giới hạn xác thực Single-Domain: Client chỉ giao tiếp duy nhất với các endpoint nội bộ cùng domain (`/api/auth/login`, `/api/auth/register`, `/api/auth/me`). Dừng ngay lập tức và hiển thị mã lỗi khi máy chủ gặp sự cố, tuyệt đối không gửi thông tin đăng nhập sang domain khác.
  - Triệt tiêu 100% logic bypass chuỗi tĩnh trên frontend. Mọi phiên đăng trị bắt buộc phải được máy chủ xác nhận qua `GET /api/auth/me`. Khi phiên không hợp lệ, lập tức xóa sạch flags và tokens trong bộ nhớ trình duyệt, đưa người dùng về form đăng nhập.
  - Chuẩn hóa thuật toán băm mật khẩu: Sử dụng PBKDF2 100.000 vòng kèm pepper bí mật của hệ thống (`PASSWORD_PEPPER`). Sinh muối ngẫu nhiên bằng `crypto.getRandomValues(new Uint8Array(16))`.
  - Hủy phiên cũ tự động: Đặt `session_token = NULL` trong CSDL D1 ngay khi lệnh đổi mật khẩu thành công.
  - Bắt lỗi cấu hình fail-closed: Khi thiếu `JWT_SECRET` (dưới 16 ký tự), API trả về HTTP 503 `SERVER_MISCONFIGURED` kèm thông báo hướng dẫn quản trị viên cấu hình trên Cloudflare Dashboard.

### ISSUE-305: Cờ Bộ Nhớ Tạm Runtime Reset Trạng Thái D1, Biến isEn Chưa Khai Báo Trong Component & Nguồn Đếm Sản Phẩm Trang Chủ
- **Triệu chứng & Rủi ro**:
  - Dùng cờ trong bộ nhớ JavaScript (`let _flag = false`) để bảo vệ các câu lệnh `UPDATE sellers SET status = 'TRIAL'` khi khởi động máy chủ Worker sẽ khiến câu lệnh bị chạy lại sau mỗi lần deploy mới (vì Worker tái khởi động làm mất cờ trong RAM), ghi đè trạng thái `ACTIVE` của gian hàng người dùng.
  - Sử dụng biến `isEn` trong các nhánh render điều kiện JSX mà quên khai báo `const isEn = language === 'en'` ở đầu component sẽ làm sập hoàn toàn phân hệ khi người dùng bấm vào tab tương ứng với lỗi `isEn is not defined`.
  - Khóa dịch truy cập qua Proxy `t.cart.key` nếu không tồn tại trong từ điển sẽ trả về chính tên khóa (`key`), làm lộ các chuỗi thô như `multiStoreTitle` hay `clearAll` trên giao diện người dùng.
  - Trang chủ sàn TMĐT nếu chỉ đọc sản phẩm từ bảng cũ `store_products` thay vì liên kết với các sản phẩm đã được duyệt (`status = 'APPROVED'`) trong `seller_products` sẽ khiến bộ đếm trang chủ báo `0 sản phẩm` trong khi các gian hàng vẫn có sản phẩm đang bán.
- **Giải pháp chuẩn đã kiểm chứng**:
  - Tuyệt đối không đặt bất kỳ câu lệnh nào tự ý cập nhật trạng thái dữ liệu người dùng (`status = 'TRIAL'`) trong các hàm chạy khi khởi động Worker (`ensureMarketplaceSchema`). Các tác vụ migration chỉ chạy 1 lần duy nhất và ghi nhận vào bảng `schema_migrations`.
  - Luôn khai báo tường minh `const isEn = language === 'en'` ngay dưới hook `const { t, language } = useLanguage()` trong component.
  - Bổ sung đầy đủ các khóa dịch song ngữ đối xứng trong `vi.json` và `en.json`.
  - Trong `loadAllStoreProductsD1`, tự động nạp kết hợp các sản phẩm đã duyệt từ `seller_products` của các gian hàng đang hoạt động (`status IN ('ACTIVE', 'TRIAL')`), đếm tồn kho khả dụng từ `seller_codes`.

### ISSUE-304: Vị Trí D1 Migration Fast-Path Cache, Thanh Toán Giỏ Hàng Hỗn Hợp (Multi-Item Mixed Carts) & Graceful Carrier Degrade
- **Triệu chứng & Rủi ro**:
  - Khi thêm migration schema mới trong `d1_service.ts`, nếu đặt bên dưới khối kiểm tra fast-path cache (`wcg_virtual_layer_tables_v1`), ứng dụng đang chạy sẽ bỏ qua migration mới và không thực thi các câu lệnh `ALTER TABLE` / `CREATE TABLE`, dẫn tới lỗi thiếu cột (`no column named product_type`) trên môi trường production.
  - Khi thanh toán giỏ hàng hỗn hợp (có cả hàng số và hàng vật lý) qua `/api/seller-orders/multi`, nếu logic máy chủ bắt buộc mọi mặt hàng đều phải có mã khả dụng trong `seller_codes`, giao dịch sẽ bị từ chối với lỗi `OUT_OF_STOCK` vì hàng vật lý quản lý theo số lượng tồn kho chứ không có mã số trong bảng `seller_codes`.
  - Khi gọi API tính phí vận chuyển bưu chính (`/api/shipping/calculate-fee`), nếu chưa cấu hình API token mà trả về HTTP 500 sẽ làm gián đoạn luồng đặt hàng trên giao diện giỏ hàng.
- **Giải pháp chuẩn đã kiểm chứng**:
  - Đặt migration mới (như `0036_split_order_engine_v1`) trước khối kiểm tra cache fast-path trong `ensureSchemaUpgrades`, đảm bảo các lệnh `ALTER TABLE ADD COLUMN` chạy tự động ngay lần khởi chạy đầu tiên.
  - Phân tách nhánh kiểm tra tồn kho trong `functions/api/seller-orders/multi.ts`: Chỉ kiểm tra và giữ mã trong `seller_codes` đối với sản phẩm có `product_type !== 'physical'`, đối với hàng vật lý chỉ ghi nhận đơn hàng với trạng thái `PROCESSING` (Chờ lấy hàng).
  - API tính cước vận chuyển đối với hãng chưa cấu hình token (như Viettel Post `VIETTEL_POST_TOKEN`) phải trả về HTTP 200 kèm `configured: false`, thông báo hướng dẫn cấu hình và mức cước ước tính tiêu chuẩn (`standardEstimateFee: 28000`), không ném ngoại lệ 500.

### ISSUE-303: Xóa Vật Lý Sản Phẩm Test (Hard Delete vs Soft Delete), Deploy Sạch commit_dirty=false & Chuẩn Hóa Danh Mục Đa Ngành
- **Triệu chứng & Rủi ro**:
  - Khi xóa sản phẩm bằng lệnh `UPDATE products SET is_active = 0` (soft delete), các dòng dữ liệu thử nghiệm vẫn tồn tại trong CSDL D1. Báo cáo "đã xóa" sẽ bị kiểm toán độc lập đánh giá là chưa xóa vì số dòng trong bảng `products` không về 0.
  - Chạy lệnh triển khai Cloudflare Pages (`wrangler pages deploy`) khi trong thư mục dự án còn file sửa đổi chưa commit sẽ khiến bản build mang cờ `commit_dirty: True`, gây khó khăn cho việc truy vết phiên bản mã nguồn chính xác.
  - Cấu hình danh mục mặc định nếu fallback về `'gaming'` hoặc giữ cache `localStorage` cũ sẽ khiến trang chủ sàn TMĐT hiển thị các tab thể loại game (Kiếm Hiệp, Tiên Hiệp...) thay vì các ngành hàng đa ngành.
  - Tính phí ship bằng công thức ước lượng nội bộ mà không có endpoint backend gọi API mạng của hãng bưu chính (GHTK, GHN) hoặc ghi cứng token giả vào mã nguồn vi phạm bảo mật Rule 10.
- **Giải pháp chuẩn đã kiểm chứng**:
  - Áp dụng lệnh vật lý `DELETE FROM products WHERE id = ?` trong `functions/api/products/[id].ts` và Migration 0031 trong `functions/services/d1_service.ts` để xóa sạch 100% dòng sản phẩm test trong D1 về đúng 0 dòng.
  - Tuân thủ quy trình Git chuyên nghiệp: Commit toàn bộ thay đổi với working tree sạch sẽ trước khi build và deploy với cờ `--commit-dirty=false`.
  - Thiết lập preset danh mục mặc định là `'universal'` với 6 ngành hàng đa ngành (`all`, `fashion`, `beauty`, `tech`, `services`, `gaming`), tự động ghi đè preset gaming cũ nếu phát hiện trong bộ nhớ trình duyệt.
  - Xây dựng endpoint backend `/api/shipping/calculate-fee` kết nối mạng trực tiếp tới bưu cục GHTK và GHN, quản lý token qua biến môi trường Cloudflare (`GHTK_API_TOKEN`, `GHN_API_TOKEN`), trả hướng dẫn rõ ràng khi chưa có token.

### ISSUE-302: Căn Chỉnh Schema Đơn Hàng D1 (orders table), Định Tuyến DELETE Edge Worker & Phân Tách Kho Hàng Đa Ngành
- **Triệu chứng & Rủi ro**:
  - Khi tạo đơn VietQR qua `POST /api/orders/create-qr` cho sản phẩm đa ngành (vật lý), nếu hàm xử lý giả định mọi sản phẩm đều có mã trong bảng `inventory_codes` sẽ dẫn đến lỗi trả về `400 OUT_OF_STOCK` hoặc lỗi máy chủ `500 table orders has no column named status: SQLITE_ERROR`.
  - Trong kiến trúc Edge Worker Pages (`_worker.ts`), nếu không khai báo ủy quyền cho phương thức `DELETE` của module `adminOrdersIdApi`, lệnh `DELETE /api/admin/orders/:id` sẽ bị chặn ở cấp độ Worker trả về mã lỗi `405 Method not allowed`, cản trở việc dọn dẹp đơn test tự động per Rule 7.
- **Giải pháp chuẩn đã kiểm chứng**:
  - Viết hàm `ensureOrdersSchema(db)` kiểm tra `PRAGMA table_info(orders)` và tự động bổ sung mọi cột tương thích (`status`, `order_code`, `user_id`, `member_id`, `buyer_email`, `customer_email`, `customer_name`, `customer_phone`, `product_type`, `subtotal_amount`, v.v.) đảm bảo 100% không bao giờ gặp lỗi thiếu cột.
  - Phân tách logic kiểm tra kho trong `createQrOrderD1`: Nếu sản phẩm thuộc bảng `products` (đa ngành), kiểm tra trực tiếp `stock_quantity >= qty`, không bắt buộc `inventory_codes`. Hàng vật lý chỉ trừ tồn kho mà không yêu cầu mã số.
  - Khai báo xử lý method `DELETE` trong `_worker.ts` cho tuyến `/api/admin/orders/:id` kết nối tới `adminOrdersIdApi.onRequestDelete`.
  - Thực thi kiểm thử mua thật áp voucher thành công và dọn sạch 100% dữ liệu test trong D1 per Rule 7.

### ISSUE-301: Đồng Bộ Tuyệt Đối Số Đếm Catalog 593 Game, Ngày Hết Hạn WWM (587/55/642), Tab Tin Tức SSOT & Xóa Dữ Liệu Mẫu Đa Ngành
- **Triệu chứng & Rủi ro**:
  - Khi gộp hoặc đồng bộ dữ liệu nếu vô tình để ngày hết hạn `expires_at` về `null`, mã quá hạn sẽ bị tính thành còn hạn (WWM bị thành 601 còn hạn thay vì 587 còn hạn).
  - Sử dụng hai nguồn dữ liệu không đồng bộ (file JSON tĩnh 591 game vs D1 593 game) khiến mục lục A-Z và Hero trang chính lệch nhau (A-Z báo WWM 598, Honkai 185, Genshin 106 trong khi modal live báo WWM 587, Honkai 182, Genshin 105).
  - Thẻ đếm số bài viết (Tab Tin Tức) nếu vừa đọc API vừa lắng nghe event rồi fallback về `newsService.getPublishedArticles().length` (lưu cache cũ 274 bài) sẽ gây hiện tượng số nhảy giật cục (276 -> 274 -> 275) khi người dùng ở lại trang.
  - Tồn tại dữ liệu demo mẫu đa ngành `INDUSTRY_PRESET_PRODUCTS` với các số bán giả (3270, 2010...) trên trang `/store` gây nhầm lẫn với sản phẩm thật trong D1.
- **Giải pháp chuẩn đã kiểm chứng**:
  - Migration 0018: Khôi phục `expires_at = '2026-11-09'` cho 14 mã WWM; bổ sung `hai-tac-ti-hon` (5 mã) và `hiep-khach-hanh-joygames` (16 mã) nâng catalog lên đúng 593 game; tính toán lại số đếm D1 `total_codes_count` và `active_codes_count`.
  - Đồng bộ `games188.json` (src và public) với D1: đúng 593 game, WWM 587 active / 55 expired / 642 total, Honkai 182/8/190, Genshin 105/68/173.
  - Hero trang chính: Xóa hoàn toàn số ghi cứng `11,700+`, đếm động theo tổng mã thật D1 (~15.050 mã) và hiển thị đúng `593+ Tựa Game`.
  - Tab Tin Tức trên `/test1`: Thiết lập `/api/news?limit=1` làm SSOT duy nhất, loại bỏ việc đọc từ `newsService.getPublishedArticles()`, đảm bảo số tab luôn khớp 100% với API (277 bài) và ổn định tuyệt đối trong 90s+.
  - Xóa 100% dữ liệu mẫu demo trong `src/data/industryPresetProducts.ts` (mảng rỗng), trang `/store` chỉ hiển thị 10 gói thật Hiệp Khách Hành từ D1.

### ISSUE-300: Ngày Hết Hạn Thắng Trạng Thái D1 Trong isCodeExpired & Gộp Where Winds Meet SSOT
- **Triệu chứng & Rủi ro**:
  - Khi ưu tiên trạng thái `status: 'active'` của D1 trước `expires_at`, các mã đã quá hạn (Avatar Land 20/10, 31/10; Where Winds Meet 09/11...) vẫn bị tính là còn hạn làm lệch số lượng mã active so với thực tế và gây hiểu nhầm cho người dùng.
  - Việc duy trì nhiều slug cho cùng 1 game (`where-winds-meet`, `where-winds-meet-mobile`, `yen-van-thap-luc-thanh`) làm phân tán mã code, gây trùng lặp danh mục và buộc lập trình viên phải viết các nhánh kiểm tra ghi cứng (`isYenVan ? 579 : 41`).
  - Sử dụng số tĩnh cứng trong JSON offline fallback khác với D1 làm xuất hiện hiện tượng nhảy số lúc tải (185 -> 182 -> 185 ở Honkai Star Rail).
- **Giải pháp chuẩn đã kiểm chứng**:
  - Thứ tự ưu tiên bất biến trong `isCodeExpired`:
    1. Mã test `ATNGAY1` / `ATNGAY2` -> trả về hết hạn (`true`).
    2. Trạng thái đóng sớm từ NPH/D1 (`expired`, `hết hạn`, `inactive`, `disabled`, `is_active === 0`) -> trả về hết hạn (`true`).
    3. Ngày hết hạn đọc được: nếu `parsed.isExpired` -> trả về hết hạn (`true`) BẤT KỂ status D1 ghi gì; nếu `parsed.dateObj` và chưa qua -> trả về còn hạn (`false`), giữ nguyên quy tắc mã hết hạn hôm nay vẫn dùng được đến 23:59:59 hết ngày.
    4. Chỉ khi mã không có ngày hết hạn mới dùng status D1 (`active`, `còn hạn`, `is_active === 1` -> trả về `false`).
  - Gộp toàn bộ mã và thông tin của 3 bản WWM thành 1 bản chính duy nhất `where-winds-meet` (642 mã: 598 active + 44 expired), loại bỏ 2 slug alias khỏi bảng `games` D1 và `games188.json`.
  - Bỏ 100% số ghi cứng trong codebase.
  - Đồng bộ `games188.json` (Honkai 185/190, Genshin 106/173, WWM 598/642) triệt tiêu hoàn toàn hiện tượng nhảy số lúc tải trang.


---

> [!NOTE] Lưu trữ lỗi lịch sử (Historical Archive)
> Các mục lỗi và bẫy đã thất bại từ ISSUE-01 đến ISSUE-299 (hơn 5.700 dòng) đã được lưu trữ an toàn tại docs/archive/KNOWN_ISSUES_ARCHIVE_2026.md theo chuẩn **Lean Framework**.

---

## 2. QUY TRÌNH BẮT BUỘC TRƯỚC KHI SỬA CODE (PRE-FLIGHT CHECKLIST)

Mọi nhà phát triển hoặc AI Agent khi nhận yêu cầu sửa đổi mã nguồn **PHẢI** thực hiện đủ 4 bước sau:

1. **[ ] Đọc tài liệu ghi nhớ**:
   - Mở và đọc `PROJECT_MEMORY.md`, `CHANGELOG.md`, `KNOWN_ISSUES.md`.
2. **[ ] Phân tích nguyên nhân gốc rễ (Root Cause)**:
   - Xác định chính xác file, hàm, dòng mã gây lỗi.
   - Không đoán mò. Nếu cần, in log hoặc tạo script test nhỏ để kiểm chứng giả thuyết trước khi sửa code chính.
3. **[ ] Đánh giá phạm vi ảnh hưởng (Impact Scope)**:
   - Thay đổi này ảnh hưởng đến những component, service hay API nào?
   - Có vi phạm **Quy tắc vàng kho hàng** hoặc **Quy tắc đồng bộ nguyên tử 1 - 1** không?
4. **[ ] Kiểm tra danh mục giải pháp thất bại**:
   - Đối chiếu giải pháp định làm với danh mục `⛔ CÁCH SỬA ĐÃ THẤT BẠI` ở trên. Nếu trùng, phải dừng lại và tìm giải pháp khác.

---

## 3. QUY TRÌNH BẮT BUỘC SAU KHI SỬA CODE (POST-FLIGHT CHECKLIST)

Sau khi hoàn tất chỉnh sửa mã nguồn:

1. **[ ] Kiểm thử hồi quy chức năng (Regression Testing)**:
   - Kiểm tra chức năng vừa sửa có hoạt động đúng kỳ vọng không.
   - Kiểm tra các chức năng liên quan (ví dụ: sửa kho hàng $\rightarrow$ kiểm tra cả Tiện ích, Cửa hàng, và Modal thanh toán).
2. **[ ] Kiểm tra TypeScript / Build**:
   - Đảm bảo mã nguồn không phát sinh lỗi biên dịch hoặc lỗi linting.
3. **[ ] Cập nhật tài liệu ghi nhớ**:
   - Ghi lại thay đổi vào `CHANGELOG.md`.
   - Nếu phát hiện lỗi mới hoặc bẫy mới, cập nhật ngay vào `KNOWN_ISSUES.md`.
4. **[ ] Báo cáo súc tích**:
   - Báo cáo rõ: Nguyên nhân gốc rễ, Cách đã sửa, Kết quả kiểm thử hồi quy.
