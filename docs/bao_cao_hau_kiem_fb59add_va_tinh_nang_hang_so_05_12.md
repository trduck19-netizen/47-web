# Báo Cáo Phát Hành Hợp Nhất: Hậu Kiểm Phòng Thủ `fb59add` & Ra Mắt Trung Tâm Công Tắc 7 Tính Năng Hàng Số (Đợt 1) — 05/12/2026

- **Commit mã nguồn triển khai live**: `84465ed` (gồm `a9acf9b` + `84465ed`, `X-Build-Id: 84465ed` trên cả 2 dự án Pages)
- **Môi trường live**:
  - Web Khách: https://universal-mall-shop.pages.dev (Deployment `44999408.universal-mall-shop.pages.dev`)
  - Web Quản trị: https://admin-universal-mall.pages.dev (Deployment `c5d602e1.admin-universal-mall.pages.dev`)
- **Ranh giới an toàn đã bảo toàn 100%**:
  - `0` tệp chỉnh sửa trong `apps/scamer/**`
  - Không xoay/thu hồi khóa D1 `key_system_master`
  - Giữ nguyên **Peer Market Pilot TẮT** (`enabled: false, allow_create: false`)
  - Toàn bộ **7 cờ tính năng hàng số mới TẮT mặc định** trên production (`enabled: false`), 4 tính năng Đợt 2 bị khóa ở cả API & UI
  - `0` dữ liệu test tồn dư trên CSDL D1 production; không chạm sản phẩm thật của shop `anhlinh`

---

## 1. Ma Trận Khắc Phục Hậu Kiểm `fb59add` (Koda `§1–§5`, Muse `P1/P2`, `A1–A5`, `C9`)

| Hạng mục | Nội dung đã triển khai | Tệp chính | Bằng chứng kiểm chứng |
| --- | --- | --- | --- |
| **Muse P1** | Hợp nhất hợp đồng quyền sở hữu lease `lease_owner_token` + CAS nguyên tử + rào `NOT NULL` trong `db.batch()` + nhả voucher bền vững (`voucher_released_at`) + guard không bao giờ ghi đè `SETTLED`/`COMPENSATED` + chuyển ghi audit sang bảng D1 thật `security_logs` | `functions/migrations/0079_post_fb59add_and_digital_features_v1.sql`, `functions/services/pay_core_reaper_service.ts`, `functions/api/seller-orders/multi/[id]/pay-core.ts` | `test:post-fb59add-digital` (`F1.1`, `F1.2`), `test:post-audit-2981b5b`, `test:post-audit-3aa639a` |
| **Koda §4 (A4)** | Bọc `try/catch` riêng cho Pha 2 `pay_core_reaper` trong `billing-sweep.ts` để trả cấu trúc HTTP `500` + `failed_phases: ['pay_core_reaper']` mà không đánh sập các pha sau | `functions/api/cron/billing-sweep.ts` | `test:post-fb59add-digital` (`F2`) |
| **Muse P2 + Koda §3 (A3)** | Hợp nhất logic thống kê game/giftcode vào helper SSOT `catalog_stats_service.ts` (timeout `2500ms`, tổng hợp SQL có điều kiện `ACTIVE`/`EXPIRED`, checkpoint chống nháy số `wcg_catalog_stats_checkpoint_v1`, `stale: true` + `Cache-Control: no-store` khi degraded) | `functions/services/catalog_stats_service.ts`, `functions/api/stats.ts`, `functions/api/admin/dashboard/stats.ts` | `test:post-fb59add-digital` (`F3`) + live `docs/live_api_audit_84465ed.log` (`593` game / `14.370` tổng / `12.026` active, `stale=false`) |
| **Koda §5 (A5)** | Loại bỏ `.catch(() => {})` im lặng ở fallback forfeit trong `scam_risk_service.ts` (`SPONSORED_FORFEIT_FAILED`) và 6 điểm gọi ROAS (`logSponsoredRoasSyncError` ghi `SPONSORED_ROAS_SYNC_ERROR` vào `security_logs`) | `functions/services/sponsored_slots_service.ts`, `functions/services/scam_risk_service.ts`, `pay-core.ts`, `seller_sepay_service.ts`, `seller_momo_service.ts`, `resolve-report.ts`, `admin/seller-disputes/[id]/resolve.ts`, `multi.ts` | `test:post-fb59add-digital` (`F4`) |
| **Koda §1–§2 (A1/A2)** | Đính chính `#546` trong `CHANGELOG.md` (bỏ số `37/37, 122` không có tệp log bất biến riêng) và siết chính xác mô tả phạm vi placeholder `/en/ads` trong `docs/bao_cao_hau_kiem_3aa639a_05_12.md` | `CHANGELOG.md`, `docs/bao_cao_hau_kiem_3aa639a_05_12.md` | Kiểm tra trực tiếp trong diff tài liệu & live `/en/ads` |
| **C9** | Sửa ngữ pháp số ít tiếng Anh `"1 scam report"` (thay vì `"1 scam reports"`) khi có đúng 1 báo cáo rủi ro | `src/components/ShopRiskBanner.tsx`, `src/locales/vi.json`, `src/locales/en.json`, `scripts/tests/test_cart_risk_browser.mjs` | `test:post-fb59add-digital` (`F4`) + `docs/cart_risk_browser.log` (`CART_BROWSER_EXIT=0`) |

---

## 2. Trung Tâm Công Tắc 7 Tính Năng Hàng Số & 3 Tính Năng Đợt 1

1. **Migration D1 `0079_post_fb59add_and_digital_features_v1.sql` (`79/79` trên remote D1 `47webdanganh`)**:
   - Khởi tạo 7 khóa `digital_feature.<key>` trong `system_settings` mặc định TẮT (`enabled: false, version: 1`).
   - Tạo 7 bảng mới: `digital_catalog_items`, `digital_offer_links`, `digital_watch_rules`, `digital_watch_notifications`, `digital_bundle_campaigns`, `digital_bundle_items`, `digital_bundle_quotes`.
   - Bổ sung cột `bundle_campaign_id`, `bundle_quote_id` trên `seller_orders` và `lease_owner_token`, `voucher_released_at` trên `seller_core_payment_attempts`.
2. **Kiến trúc Công Tắc Quản Trị (`digital_feature_service.ts`, `/api/admin/digital-features/*`, `/api/digital/features`)**:
   - Đọc trực tiếp từ D1 (`bypassCache`), fail-closed `false` khi thiếu/hỏng JSON hoặc chưa hỗ trợ.
   - `PATCH /api/admin/digital-features/:key` yêu cầu `expectedVersion`, cập nhật CAS + ghi `security_logs` (`DIGITAL_FEATURE_FLAG_UPDATED`) trong **1 `db.batch()`** duy nhất; trả `409 FEATURE_VERSION_CONFLICT` (+ trạng thái mới nhất) khi xung đột đồng thời; khóa 4 tính năng Đợt 2 bằng `409 FEATURE_NOT_IMPLEMENTED`.
   - Quyền RBAC tách biệt theo **Rule 8**: `DIGITAL_FEATURES_READ` (GET) & `DIGITAL_FEATURES_MANAGE` (POST/PATCH), đã đồng bộ `mission_service.ts` (`hasScope`, `ADMIN_DEFAULT_OPERATIONAL_SCOPES`) và `ApiKeysModule.tsx` (`ALL_API_SCOPES` + tài liệu Mẫu 14d).
   - Giao diện Admin `src/admin/modules/DigitalFeaturesModule.tsx` (`React.lazy` trong `AdminApp.tsx`, giữ `AdminApp` ở `591.30 KB < 600 KB`), bảng `table-fixed w-full` tổng 100% chuẩn Rule 9, đủ `useModalEscape` trên cả 3 modal.
3. **3 Tính Năng Đợt 1 Hoàn Chỉnh (Backend + UI Lazy VI/EN)**:
   - **A. So sánh người bán (`offer_compare`)**: `digital_offer_service.ts`, `GET /api/digital/catalog/:id/offers`, `OfferComparePanel.tsx` gắn lazy vào `ProductDetailModal.tsx` (chỉ hiển thị khi cờ BẬT & có >= 2 shop duyệt; tách riêng `Basic 7d` vs `VIP 7d`, `region`, `platform`, `duration_days` ≠ `warranty_hours`, loại shop `BLOCKED`, khử cộng tồn 2 lần cho reseller mirror, không lộ mã thô).
   - **B. Săn mã theo giá & tồn kho (`digital_watch`)**: `digital_watch_service.ts`, `/api/digital/watch*`, `GET /api/seller/digital-watch-summary` (ẩn danh 0 PII), hook sự kiện khi nạp kho (`seller/products/[id]/codes.ts`) / sửa giá (`seller/products/[id].ts`) + Pha 5 Cron (`billing-sweep.ts`, `limit=50`), `DigitalWatchModal.tsx` + tab Săn mã trong `WishlistDrawerModal.tsx` (xem/tạm dừng/xóa luôn khả dụng kể cả khi tắt cờ).
   - **C. Combo tự chọn (`pick_bundle`)**: `digital_bundle_service.ts`, `/api/seller/digital-bundles*`, `/api/digital/bundles*`, tích hợp nguyên tử `bundle_quote_id` vào `POST /api/seller-orders/multi` (phân bổ giá từng dòng Hamilton chính xác `SUM === total_payable_core`, chặn cộng dồn voucher, kiểm đổi giá `409 BUNDLE_QUOTE_STALE`, giữ mã toàn phần hoặc hoàn giữ chỗ `409 BUNDLE_INSUFFICIENT_STOCK`, rào `NOT NULL` kiểm cờ live lúc chốt đơn, đơn đã tạo vẫn giao mã & hoàn theo dòng khi tắt cờ sau đó), `PickBundleModal.tsx` + `SellerDigitalBundlesPanel.tsx`.

---

## 3. Bằng Chứng Kiểm Chứng Thực Tế (Trích Từ Log Thô Trên `84465ed`)

| Cổng / Kiểm chứng | Kết quả | Tệp bằng chứng thô |
| --- | --- | --- |
| **Clean-Worktree 7-Gate** | `DIRTY_FILES=0` ở cả **7/7 cổng** (`cleanWorktree=true`, `sha=84465ed`) | `docs/release_verification_summary.json` |
| **TypeScript Pass 1 & 2** | `tscPass1`: `EXIT 0`; `tscPass2`: `1,610` lỗi (`delta = -2` so với mốc `1,612`; `0` lỗi mới ở 49 tệp sửa/tạo) | `docs/tsc_check_success.log`, `docs/tsc_full_check.log` |
| **Rule 10 Secrets & i18n Guard** | `TOTAL_VIOLATIONS=0`; `check:i18n`: **`73/73` file PASS (`0` chuỗi tiếng Việt ghi cứng)** | `docs/rule10_secrets_check.log`, `docs/i18n_check.log` |
| **Build & Lean Guard** | `9/9 PASS`: `AdminApp 591.30 KB (< 600 KB)`, `dist/_worker.js 6.92 MB (<= 10 MB)`, `dist/ 70.52 MB (<= 85 MB)` | `docs/build_success.log`, `docs/lean_check.log` |
| **Toàn bộ Test Suite (`npm test`)** | **`42/42` bộ PASS (`166` checkmarks passed, `0` failed)**, gồm `test:post-fb59add-digital` (`11/11 PASS`) & `test:pr2-d1-ci` (`23/23 PASS`) | `docs/test_suite_full.log` |
| **E2E Trình duyệt Cart Risk VI/EN** | `CART_BROWSER_EXIT=0` (xác nhận hiển thị đúng `"1 scam report"` số ít trên bản EN) | `docs/cart_risk_browser.log` |
| **Triển khai D1 & Pages (`deploy:all`)** | Remote D1 `79/79` (`has_0079=true, digital_tables=7/7, digital_flags=7/7, attempt_lease_owner=true, so_bundle_cols=true`); `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DEPLOY_SHOP_UPLOADED=101`, `DEPLOY_ADMIN_UPLOADED=101`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0` | `docs/deploy_all_84465ed.log` |
| **Live Production & 36 Policy Links** | `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=84465ed` cả 2 miền, D1 `9–11 ms` / `7–12 ms`, Queue `/health` `200`); `36/36` liên kết chính sách `200 OK`, `moitStatus="NONE"` | `docs/verify_pages_release_84465ed.log`, `docs/verify_policy_links_84465ed.log` |
| **Live API Ground-Truth Audit** | `/api/stats`: `593` game / `14.370` tổng / `12.026` active (`stale=false`); `/api/digital/features`: đủ 7 cờ `false` (`no-store`); `/api/digital/bundles` & `/catalog/test/offers`: `403 FEATURE_DISABLED`; `/api/admin/digital-features`: unauth `401`; Peer Market Pilot: `enabled=false, allow_create=false` | `docs/live_api_audit_84465ed.log` |
| **Trình duyệt thực (Live + Chrome CDP)** | Live Storefront `/` (`1366×768`), `/en/` & `/en/ads` (`1280×720`), Admin (`1366×768`): `0px` tràn ngang, `0` lỗi console, `/en/ads` hiển thị đúng placeholder EN; Chrome CDP kiểm `DigitalFeaturesModule` ở `1280×720` & `1366×768` (VI & EN): `0px` tràn ngang (`1270<=1280`, `1356<=1366`), 7 công tắc (4 nút Đợt 2 khóa), bấm `Escape` đóng modal cài đặt sạch sẽ, `0` lỗi | `docs/admin_digital_ui_cdp_84465ed.log` |

---

## 4. Nhóm Mục Thuộc Quyết Định Chủ Sở Hữu (Giữ Nguyên Chưa Tự Thay Đổi)

Các mục thuộc **Nhóm B** trong danh sách tổng hợp vẫn được giữ nguyên đúng hiện trạng vận hành, chờ chủ sàn quyết định khi sẵn sàng:
1. Bật thử nghiệm từng công tắc trong 3 tính năng Đợt 1 (`offer_compare`, `digital_watch`, `pick_bundle`) trực tiếp tại **Quản trị → Bán hàng → Tính năng hàng số** (sau khi chuẩn bị nhóm shop/SKU thử nghiệm).
2. Cấu hình `GEMINI_API_KEY`, đặt `CRON_SECRET` trong GitHub Actions Secrets, nâng quyền token D1 cho CI (`7403`), và các hạng mục vận hành/đối tác ngoài (`MOIT` hồ sơ BCT `online.gov.vn`, MoMo relay, cấu hình giao diện từng shop, tài khoản `tomar@synqp.com`, xoay mật khẩu `B11`).
