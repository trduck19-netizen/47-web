# Báo Cáo Xử Lý Hậu Kiểm Hợp Nhất `84465ed` / `395e1d2` Trên Nền `e698a7a` → `4b4e86c` (05/12/2026)

## 1. Tóm Tắt Phát Hành & Ranh Giới An Toàn
- **Commit mã đã xác minh & triển khai:** `b536537` → **`4b4e86c`** (đẩy lên `origin/main` TRƯỚC khi triển khai live).
- **Môi trường Production (Cloudflare Pages):**
  - Web Khách: `https://universal-mall-shop.pages.dev` (bản `be63536a`, `X-Build-Id: 4b4e86c`, `DEPLOY_SHOP_UPLOADED=104`, D1 health `15–21 ms` — *đính chính 06/12 theo đúng mẫu `[20,21,15,16,16]` trong `docs/verify_pages_release_4b4e86c.log`*)
  - Web Quản Trị: `https://admin-universal-mall.pages.dev` (bản `d522dc8f`, `X-Build-Id: 4b4e86c`, `DEPLOY_ADMIN_UPLOADED=104`, D1 health `7–12 ms` — *đính chính 06/12 theo đúng mẫu `[12,10,7,11,7]` trong `docs/verify_pages_release_4b4e86c.log`*)
  - D1 Shared: `schema_migrations total=79` (`0` migration D1 mới, `D1_MIGRATE_VERIFY_EXIT=0`)
- **Ranh giới an toàn được bảo toàn tuyệt đối:**
  - `0` chỉnh sửa trong `apps/scamer/**`.
  - Không xoay/thu hồi khóa D1 `key_system_master`.
  - Giữ nguyên **TẮT toàn bộ 7 cờ tính năng hàng số** (`/api/digital/features`: cả 7 `false`, `no-store`; `/api/digital/bundles` & `/api/digital/catalog/test/offers` trả `403 FEATURE_DISABLED`; `/api/admin/digital-features` unauth trả `401`).
  - Giữ nguyên **TẮT toàn bộ 3 công tắc P2P Pilot** (`/api/peer-market/config`: `enabled=false, allow_create=false`).
  - Không tự ý thay đổi bất kỳ hạng mục nhóm **§B** nào chờ quyết định chủ sở hữu.

---

## 2. Kết Quả Xử Lý Từng Hạng Mục (`M1–M7` + `K1–K4`)

| Mã | Hạng mục | Tệp đã sửa / bổ sung | Trạng thái & Bằng chứng xác minh |
|---|---|---|---|
| **M1 (P1)** | Nhả lượt dùng voucher nguyên tử trong 1 `db.batch()` + giữ attempt retryable khi lỗi | [`functions/services/voucher_helper.ts`](../functions/services/voucher_helper.ts), [`functions/services/pay_core_reaper_service.ts`](../functions/services/pay_core_reaper_service.ts), [`functions/api/seller-orders/multi/[id]/pay-core.ts`](../functions/api/seller-orders/multi/%5Bid%5D/pay-core.ts) | **ĐÃ XONG.** Hợp nhất `releasePlatformVoucherAtomic()` chạy 1 `db.batch()` (rào `NOT NULL` ownership/status/tồn tại voucher → giảm `usage_count` theo `COUNT(1)` thực → xóa `voucher_redemptions` → đóng `COMPENSATED` + mở lại `PENDING_PAYMENT`). Test `M1.1`, `M1.2`, `M1.3` PASS (tiêm lỗi tại `UPDATE vouchers.usage_count` ở Reaper & nhánh debit-fail checkout, thiếu voucher, `alreadyRedeemed`, 2 Reaper đồng thời & terminal guard). |
| **M2 (P1)** | Chuẩn hóa kiểm định đủ 5 pha trong workflow Cron (phân biệt `skipped` vs `missing`) | [`.github/workflows/billing-sweep-cron.yml`](../.github/workflows/billing-sweep-cron.yml) | **ĐÃ XONG PHẦN WORKFLOW.** Kiểm đủ 5 pha (`billing_sweep`, `pay_core_reaper`, `peer_market_sweep`, `sponsored_sweep`, `digital_watch_sweep`), fail khi thiếu pha hoặc HTTP != `200`. Test `M2` chạy trực tiếp đoạn parser trích từ file `.yml` trên 3 fixture (200 skipped, 200 thiếu pha, 500 lỗi pha 5) PASS. *(Cấu hình `CRON_SECRET` trên GitHub Secrets và token D1 CI `code: 7403` giữ nguyên ở nhóm §B chờ chủ sở hữu.)* |
| **M3** | Khóa nguyên tử `max_uses_per_buyer` + version/window lúc chốt đơn `pick_bundle` | [`functions/services/digital_bundle_service.ts`](../functions/services/digital_bundle_service.ts), [`functions/api/seller-orders/multi.ts`](../functions/api/seller-orders/multi.ts), [`src/services/digitalFeaturesService.ts`](../src/services/digitalFeaturesService.ts), [`src/components/digital/PickBundleModal.tsx`](../src/components/digital/PickBundleModal.tsx) | **ĐÃ XONG.** Rào `COUNT(CONVERTED) < max_uses_per_buyer` + `buyer_member_id` + `version` + `[starts_at, ends_at]` + `total_quota` nằm trong 1 `db.batch()`, hoàn toàn bộ giữ mã và trả **`409 BUNDLE_BUYER_LIMIT_REACHED`** song ngữ VI/EN. Test `M3` (tuần tự + đồng thời với `max_uses_per_buyer=1`, người mua thứ 2 thành công) PASS + Chrome CDP fixture `PickBundleModal` hiện lỗi `409` PASS. |
| **M4** | Con trỏ quay vòng Săn mã chống bỏ đói + Cron dùng đúng `batch_limit` Admin | [`functions/services/digital_watch_service.ts`](../functions/services/digital_watch_service.ts), [`functions/api/cron/billing-sweep.ts`](../functions/api/cron/billing-sweep.ts) | **ĐÃ XONG (0 migration D1).** Con trỏ `digital_watch_cron_cursor_v1` trong `system_settings` duyệt theo `r.id ASC` quay vòng; `billing-sweep.ts` bỏ cứng `50` và đọc `batch_limit` Admin; hook sự kiện không chạm con trỏ Cron. Test `M4` (12 quy tắc, `batch_limit=5 → 6`, 11 quy tắc đầu không khớp, quy tắc 12 nhận báo) PASS. |
| **M5** | Gộp chuyển trạng thái khớp + `INSERT` thông báo Săn mã trong 1 `db.batch()` | [`functions/services/digital_watch_service.ts`](../functions/services/digital_watch_service.ts) | **ĐÃ XONG.** CAS `last_condition_met = 0 → 1` (rào `NOT NULL`) + `INSERT INTO digital_watch_notifications` chạy 1 `db.batch()` khi `notify_in_app=1`. Test `M5` (tiêm lỗi `INSERT` rollback → retry đúng 1 bản tin, 2 luồng song song đúng 1 bản tin, khớp→hết khớp→khớp lại đúng 2 bản tin, quy tắc `notify_in_app=0` giữ nguyên) PASS + Chrome CDP hộp thông báo Săn mã hiện đúng 1 bản tin sau retry PASS. |
| **M6 (P2)** | Khắc phục menu đổi ngôn ngữ Web Khách bị thanh tìm kiếm đè ở `668×519` + kiểm chân trang | [`src/components/LanguageSelector.tsx`](../src/components/LanguageSelector.tsx), [`src/index.css`](../src/index.css) | **ĐÃ XONG.** Dùng Native Popover API (`popover="auto"`) Top Layer + CSS Anchor Positioning (`@supports (position-area: block-end)`) + fallback tọa độ `position: fixed` trong `toggle` + `focusgroup="menu nomemory"` + phím `ArrowDown`/`Enter`/`Escape`. Xác minh trực tiếp bằng Chrome CDP trên cả fixture lẫn **production live** (`668×519` & `1366×768`): bấm chuột vào `Tiếng Việt` đầu trang trúng trực tiếp nút (`hitSelf=true`, URL `/`, `lang=vi`, ô tìm kiếm rỗng), bấm chân trang `English` ↔ `Tiếng Việt` đổi chuẩn xác, `0px` tràn ngang, `0` lỗi console. |
| **M7 (P2)** | Khử nháy số cũ `2503` trên Admin Dashboard & bảo toàn giá trị `0` hợp lệ | [`src/admin/services/adminDataService.ts`](../src/admin/services/adminDataService.ts), [`src/admin/modules/DashboardModule.tsx`](../src/admin/modules/DashboardModule.tsx) | **ĐÃ XONG.** Lưu ảnh chụp máy chủ gần nhất trong `adminDataService.getCachedServerDashboardStats()`; tải đầu hiện `'...'` thay vì nháy `2503`; rời sang module khác rồi quay lại giữ ngay `14370 / 12.026` (`0` nháy `2503` dù API trễ `700ms`); dùng `Number.isFinite(...)` bảo toàn giá trị **`0`** hợp lệ; phân biệt rõ nguồn tươi / ảnh chụp cũ (`stale`) / lỗi tải cục bộ. Xác minh Chrome CDP PASS đủ 4 kịch bản. |
| **K1 / A1** | Khắc phục log UTF-16LE đợt `84465ed` & chốt chặn UTF-8 tự động | `docs/*_84465ed.log` (5 tệp), [`scripts/check-docs-logs-utf8.mjs`](../scripts/check-docs-logs-utf8.mjs), [`scripts/deploy-all.mjs`](../scripts/deploy-all.mjs) | **ĐÃ XONG.** Chuyển 5 log `84465ed` sang UTF-8 (`git grep` bắt đủ `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0` không cần `iconv`); thêm `--log-file` UTF-8 trực tiếp trong `deploy-all.mjs`; `npm run check:utf8-logs` đạt **`50/50`** tệp (`0` lỗi). |
| **K2 / A2** | Đối chiếu chính xác tệp nguồn cho số `AdminApp KB` | [`scripts/check-lean-budgets.cjs`](../scripts/check-lean-budgets.cjs), [`CHANGELOG.md`](../CHANGELOG.md) | **ĐÃ XONG.** `check-lean-budgets.cjs` in rõ tên chunk + dung lượng byte + KB nhị phân; đã đính chính trích nguồn khớp từng tệp cho `#551`, `#552` và đợt `#553`. |
| **K3 / A3** | Điều tra dữ liệu chỉ đọc giá gạch Hiệp Khách Hành (`99 → 199 → 99₫`) | [`docs/k3_hkh_price_d1_forensics.log`](k3_hkh_price_d1_forensics.log) | **ĐÃ ĐÓNG BẰNG DỮ LIỆU D1 THỰC.** Truy vấn chỉ đọc D1 xác nhận `seller_products` (`updated_at=2026-11-27T08:13:42.488Z`), `store_products` (`updated_at=null`), `wcg_admin_store_products_v4` (`updated_at=2026-12-04 15:19:37`) đều giữ nguyên `price=90, original_price=99`, `0` bản ghi sửa giá trong `security_logs` ngày 05/12, `0` code biến đổi `99→199`, và live `/api/products/sprod_1795767222488_bfar8` trả đúng `90 / 99₫`. |
| **K4 / A4** | Đồng bộ nhãn số đếm & chip ứng viên P2P trong `PeerMarketModule` | [`src/admin/modules/PeerMarketModule.tsx`](../src/admin/modules/PeerMarketModule.tsx), [`src/locales/vi.json`](../src/locales/vi.json), [`src/locales/en.json`](../src/locales/en.json) | **ĐÃ XONG.** Tiêu đề hiển thị rõ **`0 / 2 đã chọn`** (`0 / 2 selected`), thêm dòng giải thích khi chưa chọn shop nào, gắn `aria-pressed` & huy hiệu `Đã cấp quyền` / `Chưa chọn` trên từng chip ứng viên; giữ nguyên 3 công tắc P2P TẮT. Xác minh Chrome CDP `1280×720` PASS (`0px` tràn ngang). |

---

## 3. Bằng Chứng 7-Gate Clean-Worktree & Hậu Kiểm Production (`4b4e86c`)

- **7-Gate Clean-Worktree (`docs/release_verification_summary.json`):**
  - `SHA=4b4e86c`, `cleanWorktree=true`, **`DIRTY_FILES=0` cả 7/7 cổng**:
  - `1/7 tscPass1`: `exitCode=0` ([`docs/tsc_check_success.log`](tsc_check_success.log))
  - `2/7 tscPass2`: `1,601` lỗi nền (`delta=-11` so với mốc `1,612`, `0` lỗi mới trên các tệp sửa; [`docs/tsc_full_check.log`](tsc_full_check.log)) — *lưu ý phạm vi*: bộ test phát hành đạt 100%, kiểm kiểu toàn dự án vẫn còn 1.601 lỗi nền lịch sử.
  - `3/7 check:rule10`: `exitCode=0`, `TOTAL_VIOLATIONS=0` ([`docs/rule10_secrets_check.log`](rule10_secrets_check.log))
  - `4/7 check:i18n`: `exitCode=0`, `73/73` file sạch ([`docs/i18n_check.log`](i18n_check.log))
  - `5/7 check:lean`: `exitCode=0`, `9/9 PASS`, `0` cảnh báo — `AdminApp 593.38 KB | AdminApp-Q3lV25Ys.js | 607624 B` (< 600 KB), `dist/_worker.js 6.94 MB`, `dist/ 70.82 MB` ([`docs/lean_check.log`](lean_check.log))
  - `6/7 npm test`: `exitCode=0`, **`44/44` suites PASS (`174` checkmarks passed, `0` failed)** ([`docs/test_suite_full.log`](test_suite_full.log))
  - `7/7 cartRiskBrowser`: `exitCode=0`, `PASS vi` & `PASS en` ([`docs/cart_risk_browser.log`](cart_risk_browser.log))
- **Triển khai & Hậu kiểm Live (100% log UTF-8):**
  - Deploy: [`docs/deploy_all_4b4e86c.log`](deploy_all_4b4e86c.log) (`DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DEPLOY_SHOP_UPLOADED=104`, `DEPLOY_ADMIN_UPLOADED=104`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`, `AdminApp 594.48 KB | AdminApp-B0JsFxMs.js | 608743 B`, `dist/_worker.js 6.94 MB`, `dist/ 70.60 MB`, `D1_MIGRATE_VERIFY_EXIT=0`)
  - Release Verify: [`docs/verify_pages_release_4b4e86c.log`](verify_pages_release_4b4e86c.log) (`PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=4b4e86c`, `shop_health` D1 `15–21 ms [20,21,15,16,16]`, `admin_health` D1 `7–12 ms [12,10,7,11,7]` *(đính chính 06/12)*, Queue `/health` `200`)
  - *Đính chính phạm vi 06/12 (K3 & K4):* (a) Kết luận `K3` chỉ khẳng định chưa thấy bằng chứng sửa giá `99 → 199` trong các bảng D1 đã kiểm (`seller_products`, `store_products`, `wcg_admin_store_products_v4`, `security_logs` — đã làm sạch PII trong bản cập nhật 06/12 của `docs/k3_hkh_price_d1_forensics.log`); (b) trường `digitalCount: 0` trong `docs/visual_cdp_verify_e698a7a.log` đo thanh sub-nav đầu trang, không phải danh sách thẻ danh mục của `StoreView` (đã khắc phục bằng phép đo trực tiếp `storeCategoryTabLabels` / `digitalGoodsTabCount=1` trong `docs/visual_cdp_verify_a199188.log`).
  - Policy Links: [`docs/verify_policy_links_4b4e86c.log`](verify_policy_links_4b4e86c.log) (`36/36` HTTP `200 OK`)
  - Public Artifacts Audit: [`docs/audit_public_test_artifacts_4b4e86c.log`](audit_public_test_artifacts_4b4e86c.log) (`0` sản phẩm test công khai)
  - Live API Ground-Truth: [`docs/live_api_audit_4b4e86c.log`](live_api_audit_4b4e86c.log) (`LIVE_API_AUDIT_ALL_OK=true`, `LIVE_API_AUDIT_EXIT=0`)
  - Live Chrome CDP: [`docs/visual_cdp_verify_4b4e86c.log`](visual_cdp_verify_4b4e86c.log) (`VISUAL_CDP_VERIFY_EXIT=0`, `LIVE_CONSOLE_ERRORS=0`)
  - UTF-8 Guard: `npm run check:utf8-logs` → `UTF8_LOG_GUARD_EXIT=0 (checked=50, failed=0)`

---

## 4. Các Mục Nhóm §B Còn Chờ Chủ Sở Hữu (Không Tự Thực Hiện)
- **B12 (`CRON_SECRET`) & B2 (Token CI D1 `code: 7403`):** Chủ sở hữu đối chiếu `CRON_SECRET` trong GitHub Actions Secrets khớp Cloudflare Pages production, sau đó chạy thử 1 lần `workflow_dispatch` + 1 lần lịch `*/15` của `Daily Billing Sweep Cron` để lấy bằng chứng HTTP 200 đủ 5 pha; đồng thời cấp quyền D1 cho token CI khi sẵn sàng.
- **B1 (`GEMINI_API_KEY`), B3 (`A1 504 / A3 500`), B4 (Công thức điểm lừa đảo), B5 (P2P giữ TẮT), B6–B9, B11:** Giữ nguyên chờ quyết định chủ sở hữu.
- **B10 (`tomar@synqp.com`):** Ghi nhận từ `docs/k3_hkh_price_d1_forensics.log` rằng bản ghi đăng ký ngày `2026-12-05 05:56:48 UTC` mang `actor_name = "Gem"` (`usr_1796450208760_lxqm`) — không phải do Anti tạo; giữ nguyên chờ chủ sở hữu quyết định.

---

## 5. Hướng Dẫn Khôi Phục An Toàn (Rollback)
- Do bản phát hành có **0 migration D1 mới** và giữ nguyên 7 cờ hàng số + 3 công tắc P2P TẮT:
  1. Nếu cần khôi phục mã nguồn: chạy `git revert 4b4e86c b536537` (không dùng `git reset --hard`) rồi triển khai lại bằng `node scripts/deploy-all.mjs`.
  2. Riêng nhánh thanh toán Ví Core: kiểm tra trước `SELECT id, status FROM seller_core_payment_attempts WHERE status NOT IN ('SETTLED', 'COMPENSATED')` trước khi đổi phiên bản.
  3. Riêng từng tính năng hàng số (khi bật về sau): tắt riêng cờ trong Admin → Trung Tâm Tính Năng Hàng Số (bảo toàn toàn bộ đơn đã tạo và lượt dùng đã ghi).
