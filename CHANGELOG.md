# CHANGELOG.md — Nhật Ký Thay Đổi & Lịch Sử Sửa Lỗi Dự Án

Toàn bộ các cập nhật, tính năng mới, và lịch sử sửa lỗi được ghi lại chi tiết tại đây.
Mỗi mục sửa lỗi đều ghi nhận **Nguyên nhân gốc rễ (Root Cause)**, **Giải pháp thành công (Solution)**, và **Giải pháp đã thất bại (Failed Attempts)** nhằm đảm bảo không bao giờ lặp lại sai lầm trong tương lai.

---

## [2026-12-01]

### 519. Đợt 1 Hệ Thống Mã Giảm Giá 2 Tầng: Đưa Mã Sàn Lên D1, Dọn Sạch `freeship` & 4 Mã Mẫu Cũ, Tạo Sổ Cái `platform_voucher_ledger` & Migration `0065` (01/12/2026)
- **Bối cảnh & Yêu cầu**:
  - Triển khai **Đợt 1** của kế hoạch 2 đợt đã duyệt (`ke_hoach_he_thong_ma_giam_gia_san_pham_so.md` v3): xóa bỏ hoàn toàn mã vận chuyển (`freeship`) và 4 mã mẫu tĩnh cũ, chuyển Admin & Web Khách sang lưu/đọc 100% Mã Sàn trên D1 (`vouchers`), ghi sổ cái trợ giá Sàn, chống race `per_user_limit`, và chuẩn hóa cấu trúc 2 tab (`Tab 1: Ưu Đãi Sàn & Sản Phẩm Số` + `Tab 2: Mã Gian Hàng`).
- **Giải pháp áp dụng (Solution)**:
  1. *Migration `0065_digital_voucher_ecosystem_v1` (`d1_service.ts`, `verify-and-apply-d1-migrations.mjs`, `schema.sql`, `migrate.ts`)*:
     - Mở rộng `vouchers` (`title`, `description`, `scope_type`, `target_category`, `per_user_limit`, `badge_text`, `updated_at`), mở rộng `voucher_redemptions` (`voucher_id`, `slot_no` + `UNIQUE INDEX idx_vr_voucher_member_slot`), tạo bảng sổ cái trợ giá Sàn **`platform_voucher_ledger`**, và chuẩn bị cột DDL cho Đợt 2 (`seller_vouchers.admin_status` kèm grandfather các dòng cũ đang `is_active = 1` sang `APPROVED`, `seller_voucher_redemptions`, `seller_orders`/`seller_parent_orders`). Khóa mềm `is_active = 0` với `v_free_01..v_disc_02` (chỉ xóa khi `0` tham chiếu để bảo toàn lịch sử đối soát).
  2. *Helper & Backend Mã Sàn (`functions/services/voucher_helper.ts`, `functions/api/vouchers/*`, `functions/api/orders/create.ts`, `functions/api/orders/create-qr.ts`)*:
     - Tạo `validatePlatformVoucher` (tính `min_order_amount` trên **giá gốc trước khi trừ mã giảm**), `claimPlatformVoucherSlot` (atomic quota + chống race `UNIQUE(voucher_id, member_id, slot_no)`), và **`recordPlatformVoucherSubsidy`** ghi tường minh vào `platform_voucher_ledger`.
     - Sửa `/api/vouchers` & `/api/vouchers/[id]` hỗ trợ đầy đủ trường mới và chặn tạo mã vận chuyển; tích hợp `validatePlatformVoucher` + `recordPlatformVoucherSubsidy` vào `orders/create.ts` & `orders/create-qr.ts`.
  3. *Dọn sạch toàn repo & Giao diện Tab 1 (`src/services/voucherService.ts`, `src/admin/modules/VouchersModule.tsx`, `src/components/voucher/ShopeeCouponModal.tsx`, `UniversalMallView.tsx`, `ProductCheckoutModal.tsx`, `vi.json`, `en.json`, `th.json`, `glossary.json`)*:
     - Xóa sạch `INITIAL_VOUCHERS` và toàn bộ từ khóa `freeship` trên 28+ file (kết quả `git grep -i freeship -- src/ functions/ schema.sql tests/` = `0`).
     - Nối `VouchersModule.tsx` vào D1 API thật (`/api/vouchers` & `/api/vouchers/:id`) thay cho lưu RAM tạm; thiết kế `ShopeeCouponModal.tsx` song ngữ 100% VI/EN với Tab 1 mặc định **Ưu Đãi Sàn & Sản Phẩm Số** + Tab 2 **Mã Gian Hàng (Shop)**.
- **Kiểm thử & Bằng chứng (đo trực tiếp từ `docs/*.log`)**:
  - `npm test` (`docs/test_full_check.log`, `23.100` B): **`exit 0` — 15/15 suite PASS** (gồm `test:vouchers-p1` **`19/19 PASS`**).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.584` B): **`46/46 PASSED`** (`0` chuỗi Việt cứng); `git grep -i freeship -- src/ functions/ schema.sql tests/`: **`0` kết quả**.
  - `tsc` (`docs/tsc_full_check.log`, `255.689` B): `tsconfig.homepage.json` `exit=0`; `tsconfig.json` tổng **`1.644` lỗi** (`0` lỗi trên các file sửa).
  - `npm run build` (`docs/build_success.log`, `22.140` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **`9` PASS, `0` warnings, `0` failures** (`AdminApp 571.29 KB`, `dist/_worker.js 7.41 MB`, `dist/ 70.00 MB`).
  - `npm run check:rule10` (`docs/rule10_scan.log`, `304` B): **`TOTAL_VIOLATIONS=0`, `RULE10_DONE`**.
  - Kiểm thử trực quan trình duyệt trên `http://127.0.0.1:8798` (`1366×768`, VI & EN): Admin tạo `TESTDIGI25` -> reload giữ nguyên từ D1 -> Web Khách mở Tab 1 mặc định thấy `TESTDIGI25` (`0` mã Freeship) -> xóa sạch `TESTDIGI25` qua UI (`overflowPx = 0`, `0` ảnh vỡ, `0` lỗi JS console); bằng chứng `5` ảnh WebP (`131.4 KB` tổng) & log máy Antigravity (`28.948` B) lưu tại `docs/visual_evidence/voucher_phase1/`.

### 518. Tích Hợp 6 Mẫu Giao Diện Lễ Hội Thế Giới + `auto_holiday` (Opt-in Chủ Gian Hàng, Khung Thẻ Ngoài Sàn & Lịch Bật/Tắt Toàn Sàn Admin) — Migration `0064` (01/12/2026)
- **Bối cảnh & Yêu cầu**:
  - Thực hiện kế hoạch đã duyệt ([`ke_hoach_them_6_mau_le_hoi_the_gioi.md`](file:///C:/Users/farm2/.gemini/antigravity/brain/c58a85f1-825d-41a8-9289-bc4c2394c6f8/ke_hoach_them_6_mau_le_hoi_the_gioi.md)): đưa **6 mẫu giao diện Lễ Hội Thế Giới** (`lunar_tet`, `christmas_winter`, `black_friday`, `halloween_night`, `valentine_love`, `new_year_gala`) và chế độ tự đổi theo lịch **`auto_holiday`** vào sàn chính thức theo 3 nguyên tắc: (1) Sàn Tổng (`/`) giữ nguyên bố cục, chỉ đổi **khung viền & huy hiệu nổi bật trên thẻ sản phẩm** của shop bật lễ hội; (2) Mặc định TẮT — chỉ bật khi chủ gian hàng chủ động opt-in (`holiday_opt_in = 1`); (3) Admin có bảng bật/tắt toàn bộ và hẹn khung thời gian tự động Bật → Tắt trong `/admin#/marketplace`.
- **Giải pháp áp dụng (Solution)**:
  1. *CSDL `0064` & Cổng kiểm soát Admin (`d1_service.ts`, `verify-and-apply-d1-migrations.mjs`, `marketplace_service.ts`, `seller-config.ts`, `storefrontThemes.ts`)*:
     - Thêm Migration `0064_storefront_holiday_themes_v1` bổ sung `holiday_opt_in INTEGER NOT NULL DEFAULT 0`, `holiday_fx_enabled INTEGER NOT NULL DEFAULT 1`, `holiday_preset TEXT NOT NULL DEFAULT ''` trên `sellers`.
     - Mở rộng `wcg_marketplace_config_v1` & `PUT /api/admin/seller-config` (`holiday_themes_enabled`, `holiday_schedule_mode` `'always' | 'scheduled' | 'off'`, `holiday_active_from`, `holiday_active_until`, `holiday_allowed_presets`) kèm hàm dùng chung `evaluateAdminHolidayGate` & `resolveEffectiveStorefrontPresetId`. Khi Admin tắt hoặc ngoài lịch, giữ nguyên cấu hình Seller đã lưu trong DB và trả về Brand preset fallback (`sellers.banner_preset`).
  2. *API Đồng Bộ Sàn ↔ Shop & Seller Studio (`seller/index.ts`, `stores/[slug]/index.ts`, `sync-lite.ts`, `products/index.ts`, `SellerCenterView.tsx`, `SellerStorefrontStudio.tsx`)*:
     - Gắn `effective_banner_preset`, `holiday_opt_in`, `holiday_fx_enabled`, `holiday_active` vào `GET/PUT /api/seller` & `GET /api/stores/:slug`; bổ sung `seller_banner_preset` (đã qua Admin Gate + Seller Opt-in) vào `loadAllStoreProductsD1` (`/api/sync-lite` & `/api/products`).
     - Nâng cấp `SellerStorefrontStudio.tsx` với 2 nhóm chọn (6 Brand + 6 Lễ hội + `auto_holiday`), công tắc opt-in & FX, cảnh báo trạng thái Admin và khung xem trước kép (Thẻ ngoài Sàn Tổng `/` + Hero `/gian-hang`).
  3. *Giao Diện Admin, Sàn Tổng, Gian Hàng SVG/CSS & Song Ngữ (`SellerModerationModule.tsx`, `StorefrontHolidayFx.tsx`, `index.css`, `PublicStoreView.tsx`, `UniversalMallView.tsx`, `vi.json`, `en.json`)*:
     - Thêm thẻ Quản Lý Giao Diện Lễ Hội Toàn Sàn (kèm `datetime-local`, nút `Mở 7 ngày từ lúc này` / `Xóa mốc giờ` và trạng thái trực tiếp) trong `SellerModerationModule.tsx`.
     - Xây dựng `StorefrontHolidayFx.tsx` (`<HolidayEmblemSvg />` & `<HolidayParticlesLayer />`, 0 KB ảnh ngoài) và keyframe compositor-only trong `@media (prefers-reduced-motion: no-preference)` của `src/index.css`, tích hợp vào Hero/Cards `PublicStoreView.tsx` (kèm nút **Tạm dừng / Bật hiệu ứng** chuẩn WCAG) và viền thẻ + huy hiệu trên lưới Flash Sale / Sản phẩm `UniversalMallView.tsx`. Đồng bộ 100% `holidayThemes.*` trong `vi.json` & `en.json`.
- **Kiểm thử & Đo lường thực tế (đo từ `docs/*.log`)**:
  - `npm test` (`docs/test_full_check.log`, `21.325` B LF): **`exit 0` — 14/14 suite PASS** (`test:seller-portal 47/47 PASSED`, `test:e2e-wrangler-trust` 17/17 PASS tại [`docs/trust_visual_check.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/trust_visual_check.log) `909` B LF gồm test opt-in, Admin off fallback, và Admin scheduled auto-enable).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.584` B LF): **`46/46 PASSED`** (`0` chuỗi cứng).
  - `npm run check:rule10` (`docs/rule10_scan.log`, `304` B LF): **`TOTAL_VIOLATIONS=0`, `RULE10_DONE`**.
  - `npm run build` (`docs/build_success.log`, `22.140` B LF) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B LF): Pre `5/5` + Post `4/4 PASS` (`AdminApp 571.29 KB`, `dist/_worker.js 7.38 MB`, `dist/ 69.96 MB`).
  - `tsc` (`docs/tsc_full_check.log`, `239.956` B LF): tổng **`1.652` lỗi TS** (`0` lỗi mới).
  - Kiểm thử trực quan trình duyệt trên `http://127.0.0.1:8796` (`1366×768`, VI & EN): Admin Cấu Hình hẹn lịch `7 ngày`/`Luôn mở` & song ngữ EN; Seller Studio mặc định TẮT → bật `lunar_tet` + Live Preview + reload giữ nguyên; Sàn Tổng (`/` & `/en/`) giữ nguyên bố cục, thẻ SP Tết có khung viền & badge `TẾT VIP`; Gian Hàng (`/gian-hang/tet-vis-shop-17961` & `/en/...`) Hero lồng đèn, nút Pause/Play, Voucher `LIXI88` (`overflowPx = 0`, `0` ảnh vỡ, `0` lỗi JS console).

### 517. Khắc Phục Vòng Lặp Bào Điểm Chặn Chat, Idempotent Khóa SePay Admin, Migration D1 `0063` Chủ Động & 5 Vá Cứng Hệ Thống Uy Tín 2 Chiều (01/12/2026)
- **Bối cảnh & Yêu cầu**:
  - Xử lý triệt để toàn bộ vấn đề còn tồn đọng sau rà soát commit `ab621ec` ([`ke_hoach_khac_phuc_uy_tin_sau_ab621ec.md`](file:///C:/Users/farm2/.gemini/antigravity/brain/c58a85f1-825d-41a8-9289-bc4c2394c6f8/ke_hoach_khac_phuc_uy_tin_sau_ab621ec.md)): (High) chặn vòng lặp `block -> unblock -> block` bào điểm Buyer trong chat; (High) khóa SePay bởi Admin idempotent tuyệt đối tránh phạt `-15` nhiều lần; (Medium) script migration D1 `0063` chủ động trước khi deploy; và (Low) 5 điểm cứng hóa (ngưỡng `10.000` tùy chỉnh được trong Admin cho Đơn/Đánh giá & Daily Billing + fail-closed khi thiếu đơn, trần cặp 30 ngày nguyên tử 1 câu SQL, log thất bại hook uy tín có cấu trúc, chống tự đẩy điểm qua đối chiếu sở hữu/subaccount thực tế trong DB, và thống nhất biên điều chỉnh tay `[-50, 50]`).
- **Giải pháp áp dụng (Solution)**:
  1. *Chặn vòng lặp `CHAT_BLOCKED_BY_SELLER` & SePay Admin Lock idempotent (`trust_service.ts`, `messaging_service.ts`, `seller-sepay/index.ts`)*:
     - `applyTrustScoreChange` hỗ trợ `pairWindowLimit` nguyên tử qua 1 câu `INSERT OR IGNORE INTO trust_score_logs (...) SELECT ... WHERE (SELECT COUNT(*) ...) < ?` (đọc điểm DB trực tiếp và cập nhật tương đối `MAX(0, MIN(100, COALESCE(..., ?) + ?))`), áp dụng cửa sổ **`CHAT_BLOCK_COOLDOWN_DAYS = 30`** tối đa 1 lần phạt `-3` mỗi 30 ngày cho mỗi cặp `(buyer, seller)` và không chạy phạt khi phòng đã ở trạng thái `BLOCKED` (trả `trust_penalty_skipped`).
     - `POST /api/admin/seller-sepay/:sellerId/lock` thực hiện cập nhật có điều kiện `SET admin_locked = ?, ... WHERE seller_id = ? AND COALESCE(admin_locked, 0) = 0`, dùng `idempotencyKey = sepay_admin_locked:${targetSellerId}:lock_${lockSeq}` (bỏ timestamp `Date.now()`), chỉ phạt `-15` đúng 1 lần khi chuyển `0 -> 1` và ghi `ADMIN_SELLER_SEPAY_LOCK_DUPLICATE_SKIPPED` nếu đã khóa sẵn.
  2. *Migration `0063` chủ động & Tự phục hồi D1 (`d1_service.ts`, `trust_service.ts`, `scripts/verify-and-apply-d1-migrations.mjs`, `package.json`)*:
     - Bổ sung `reputation_updated_at TEXT NOT NULL DEFAULT ''` vào `CREATE TABLE IF NOT EXISTS sellers` gốc và kiểm tra/tự bù cột này trong `ensureTrustSchemaReady`.
     - Tạo `scripts/verify-and-apply-d1-migrations.mjs` (`npm run d1:migrate-verify`, gom DDL theo batch ít gọi CLI, hỗ trợ `--local`/`--remote`/`--log=`) và gắn tự động vào `deploy*` + bộ `test:e2e-wrangler-trust`.
  3. *5 điểm cứng hóa & Cấu hình ngưỡng trong Admin Song ngữ VI/EN (`marketplace_service.ts`, `seller-config.ts`, `moderate.ts`, `billing_service.ts`, `escrow_service.ts`, `resolve.ts`, `test-connection.ts`, `trust.ts`, `AdminTrustDrawer.tsx`, `SellerModerationModule.tsx`, `vi.json`, `en.json`)*:
     - Thêm `trust_min_order_core` (`10000`) & `trust_daily_billing_min_vnd` (`10000`) có thể chỉnh qua `PUT /api/admin/seller-config` và UI tab Cấu Hình / Configuration của `SellerModerationModule.tsx` (100% song ngữ VI/EN qua `trust.adminConfig.*`). `moderate.ts` fail-closed nếu thiếu đơn hàng (`seller_orders`/`orders`); `billing_service.ts` đọc ngưỡng động và chỉ cộng `+1` từ kỳ #2 nếu `expected >= minBillingVnd`.
     - Bổ sung `isSelfDealingPair()` (kiểm `sellers.owner_member_id` & `seller_subaccounts` hoạt động), bắt buộc `amountCore` dạng số, thay `.catch(() => {})` ở toàn bộ hook uy tín bằng `logTrustHookFailure()`, và thống nhất biên điều chỉnh tay **`[-50, 50]`** (`ADMIN_ADJUST_MIN_DELTA` / `ADMIN_ADJUST_MAX_DELTA`, gợi ý `trust.admin.deltaRangeHint`).
- **Kiểm thử & Đo lường thực tế (đo từ `docs/*.log`)**:
  - `npm test` (`docs/test_full_check.log`, `21.076` B LF): **`exit 0` — 14/14 suite PASS** (`test:trust 65/65 PASS`, `test:seller-sepay` exit `0`, `test:messaging 21/21 PASS`, `test:daily-billing 27/27 PASS`, `test:e2e-wrangler-messages 14/14 PASS`, `test:e2e-wrangler-trust` — `ALL E2E WRANGLER TRUST & MIGRATION CHECKS PASSED`, `docs/trust_visual_check.log`, `660` B LF).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.584` B LF): **`46/46 PASSED`** (`0` chuỗi tiếng Việt ghi cứng ngoài từ điển).
  - `npm run check:rule10` (`docs/rule10_scan.log`, `304` B LF): **`TOTAL_VIOLATIONS=0`, `RULE10_DONE`**.
  - `npm run build` (`docs/build_success.log`, `22.009` B LF) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B LF): Pre `5/5` + Post `4/4 PASS` (`AdminApp 571.25 KB`, `dist/_worker.js 7.34 MB`, `dist/ 69.88 MB`).
  - `tsc` (`docs/tsc_full_check.log`, `254.527` B LF): tổng **`1.652` lỗi TS** (`0` lỗi mới).
  - Kiểm thử trực quan trình duyệt trên `http://127.0.0.1:8795` (`1366×768`, VI & EN): Admin Cấu Hình đổi/reload/khôi phục ngưỡng `5000`/`10000` (`200`), `AdminTrustDrawer` hiển thị `min="-50" max="50"` + tăng `75 -> 85`, và Seller `/seller#/messages` + `/en/seller#/messages` thực hiện **Chặn → Mở khóa phòng → Chặn lại** giữ nguyên **`67/100 · Tiêu Chuẩn / Standard`** (`overflowPx <= 0`, `0` ảnh vỡ, `0` lỗi JS console nghiêm trọng).

### 516. Xây Dựng Hệ Thống Điểm Uy Tín 2 Chiều Gian Hàng & Người Mua (Event-Driven Trust & Reputation System, Migration `0063`, `TRUST_MANAGE`, Gate `POSTPAID_DAILY` & UI Song Ngữ VI/EN) (01/12/2026)
- **Bối cảnh & Yêu cầu**:
  - Triển khai theo kế hoạch đã duyệt ([`ke_hoach_he_thong_uy_tin_2_chieu_shop_va_nguoi_mua.md`](file:///C:/Users/farm2/.gemini/antigravity/brain/c58a85f1-825d-41a8-9289-bc4c2394c6f8/ke_hoach_he_thong_uy_tin_2_chieu_shop_va_nguoi_mua.md)): biến chỉ số `reputation_score` (`0–100`) của Gian hàng thành động cơ tính điểm thời gian thực theo sự kiện, đồng thời mở rộng Điểm Uy Tín Người Mua (`members.trust_score`, mặc định `70`) với chốt chặn `POSTPAID_DAILY >= 60`, chống cày điểm ảo (`>= 10.000 Core`, trần `<= 3` lần cộng/30 ngày mỗi cặp), phân quyền đặc biệt `TRUST_MANAGE` (chỉ `SUPER_ADMIN` / `OWNER_MASTER` / API Key được cấp), và vá lỗi `|| 100` biến điểm `0` thành `100` trên UI.
- **Giải pháp áp dụng (Solution)**:
  1. *CSDL & Động cơ lõi (`functions/services/d1_service.ts`, `functions/services/trust_service.ts`)*:
     - Thêm Migration `0063_trust_reputation_system_v1` (`members.trust_score DEFAULT 70`, `members.trust_updated_at`, `sellers.reputation_updated_at`, bảng `trust_score_logs` kèm `idempotency_key UNIQUE` & các index truy vấn lịch sử/trần 30 ngày).
     - Xây dựng `trust_service.ts` (`applyTrustScoreChange` idempotent & clamp `[0..100]`, `applyPairCappedPositiveTrust` với ngưỡng `10.000 Core` & trần `3` lần/30 ngày, `evaluatePostpaidTrustEligibility`, `getPartnerTrustSummary`, `getAdminTrustOverview`, `adminAdjustTrustScore`).
  2. *Gắn sự kiện nghiệp vụ & Chốt chặn (`seller/index.ts`, `escrow_service.ts`, `seller-ratings/[id]/moderate.ts`, `seller-disputes/[id]/resolve.ts`, `messaging_service.ts`, `billing_service.ts`, `seller-orders/index.ts`, `seller-orders/multi.ts`, `seller/sepay/test-connection.ts`, `admin/seller-sepay/index.ts`)*:
     - Shop đăng ký mới khởi tạo `75` điểm (giữ nguyên điểm shop cũ), xác minh Direct SePay `+3`, khóa khẩn cấp SePay `-15`, giải ngân Escrow hoàn tất `+1` cho cả Shop & Khách, duyệt đánh giá `4–5⭐` `+1` / `1–2⭐` `-3`, xử thua khiếu nại `REFUND` (`-6` + `-3` nếu thiếu phản hồi), `REPLACE` (`-2`), `REJECT` (`-5` cho Khách), chặn chat bởi Shop (`-3`), ẩn tin nhắn vi phạm (`-8`), gia hạn đúng hạn từ kỳ #2 (`+1`), quá hạn cắt dịch vụ (`-12`), và chặn `HTTP 403 POSTPAID_TRUST_THRESHOLD_REQUIRED` khi mua `POSTPAID_DAILY` nếu Khách `< 60` điểm hoặc còn nợ `OVERDUE_CUT_REQUIRED`.
  3. *API Quản trị, Rule 8 & Giao diện Song ngữ (`functions/api/admin/trust.ts`, `_worker.ts`, `mission_service.ts`, `ApiKeysModule.tsx`, `auth/me.ts`, `stores/[slug]/index.ts`, `trustTier.ts`, `PublicStoreView.tsx`, `SellerCenterView.tsx`, `SellerStorefrontStudio.tsx`, `UserProfileModal.tsx`, `useAdaptiveMessaging.ts`, `ConversationContextPanel.tsx`, `AdminTrustDrawer.tsx`, `SellerModerationModule.tsx`, `MembersModule.tsx`, `vi.json`, `en.json`)*:
     - Tạo `GET /api/admin/trust` & `POST /api/admin/trust/adjust`, đăng ký `TRUST_MANAGE` vào `ALL_API_SCOPES` (Rule 8) và `hasScope` (giữ tùy chọn A không đưa vào `ADMIN_DEFAULT_OPERATIONAL_SCOPES`), trả `trust_score`/`reputation_tier` ở `/api/auth/me`, `/api/stores/:slug`, và `partner_trust` ở ngữ cảnh phòng chat.
     - Vá toàn bộ `|| 100` → `?? 75` / `resolveTrustScore`, hiển thị hạng uy tín (`Kim Cương` → `Rủi Ro Cao`) và tạo `AdminTrustDrawer.tsx` tải lười (`React.lazy`) trên Admin Gian Hàng & Thành Viên.
- **Kiểm thử & Đo lường thực tế (đo từ `docs/*.log`)**:
  - `npm test` (`docs/test_full_check.log`, `19.316` B LF): **`exit 0` — 13/13 suite PASS** (`test:trust 51/51 PASS`, `test:messaging 21/21 PASS`, `test:daily-billing 27/27 PASS`, `test:e2e-wrangler-messages 14/14 PASS`).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.584` B LF): **`46/46 PASSED`** (đã bổ sung `AdminTrustDrawer.tsx`, `0` chuỗi ghi cứng).
  - `npm run check:rule10` (`docs/rule10_scan.log`, `304` B LF): **`TOTAL_VIOLATIONS=0`, `RULE10_DONE`**.
  - `docs/tsc_full_check.log` (`254.527` B LF — `homepage_exit=0` + `TOTAL_TS_ERRORS=1652`, **`0` lỗi mới**).
  - `npm run build` (`docs/build_success.log`, `22.009` B LF) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B LF): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.25 KB`, `dist/_worker.js 7.33 MB`, `dist/ 69.87 MB`).
  - **Kiểm thử trực quan trình duyệt (`1366×768` trên Wrangler D1 cục bộ `http://127.0.0.1:8793`, VI & EN)**:
    - Đã xác minh toàn bộ 5 bề mặt (`/gian-hang/visual-trust-shop` `75 -> 80/100`, `/gian-hang/zero-risk-shop` giữ nguyên `0/100 · Rủi Ro Cao / High Risk`, `UserProfileModal` `70/100 · Tiêu Chuẩn · Đủ chuẩn trả sau`, `/seller` `75/100`, `/seller#/messages` `Hồ Sơ Uy Tín Đối Tác`, và `/admin` `AdminTrustDrawer` `+5` cập nhật live `75 -> 80`); `overflowPx = 0`, `0` ảnh vỡ, `0` lỗi console JS.
    - Chính phiên kiểm trực quan này đã bắt được lệch ngưỡng `getTrustTierInfo` (`>= 70` vs `>= 75`, khiến `70/100` ở khung chat hiển thị `Tin Cậy` thay vì `Tiêu Chuẩn`), đã vá đồng bộ về `[90, 75, 60, 40]` trong `trust_service.ts`, bổ sung kiểm thử biên vào `test_trust_reputation.ts`, xác nhận lại trực quan cả VI/EN (`70/100 · Tiêu Chuẩn` / `Standard`), và bổ sung **Mục 16** vào `GEMINI.md` yêu cầu kiểm thử trực quan bắt buộc trước khi báo cáo.

## [2026-11-30]

### 515. Bổ Sung Nút Mở Khóa Phòng Chat Cho Bên Đã Khóa & Bảo Vệ Phân Quyền Mở Khóa (`messaging_service.ts`, `ChatThreadPane.tsx`, `MessagesCenterView.tsx`, `SellerMessagesTab.tsx`, `QuickChatWidget.tsx`, VI/EN) (30/11/2026)
- **Nguyên nhân gốc rễ (Root Cause)**:
  - Người mua (`/messages`, `QuickChatWidget`) và Gian hàng (`/seller#/messages`) đã có nút Chặn/Khóa hội thoại (`POST /api/messages/conversations/:id/block`), nhưng sau khi khóa lại không có nút Mở khóa và không thể tự mở lại do 3 điểm: (1) `unblockConversation` trong `messaging_service.ts` chặn `403 ADMIN_REQUIRED` cho mọi non-Admin; (2) `ChatThreadPane.tsx` chỉ hiện nút `<Unlock />` khi `viewerRole === 'ADMIN'` và thanh thông báo khóa bên dưới không có nút Mở khóa; (3) `MessagesCenterView.tsx`, `SellerMessagesTab.tsx`, `QuickChatWidget.tsx` chưa truyền prop `onUnblockConversation={thread.unblockThread}`.
- **Giải pháp áp dụng (Solution)**:
  1. *Backend phân quyền an toàn (`functions/services/messaging_service.ts`)*:
     - Ghi thêm `blocked_by_id` khi khóa phòng; mở rộng `unblockConversation` cho phép bên `BUYER`/`SELLER` **đã trực tiếp khóa phòng** (`conv.blocked_by_role === actor.role` sau `assertConversationAccess`) tự mở khóa lại (`200`, `status = 'OPEN'`).
     - Chặn cứng `HTTP 403`: `ADMIN_LOCK_CANNOT_BE_SELF_UNBLOCKED` nếu phòng do Quản trị viên khóa (`blocked_by_role === 'ADMIN'`), và `ONLY_BLOCKER_CAN_UNBLOCK` nếu đối phương tìm cách mở khóa hộ; Admin có quyền `canBlockUnblock` vẫn mở khóa được mọi phòng kèm Security Audit Log.
  2. *Giao diện 3 cổng & Song ngữ VI/EN (`ChatThreadPane.tsx`, `MessagesCenterView.tsx`, `SellerMessagesTab.tsx`, `QuickChatWidget.tsx`, `vi.json`, `en.json`)*:
     - Truyền `onUnblockConversation={thread.unblockThread}` trên cả 3 cổng Buyer/Widget/Seller.
     - Hiện nút **Mở khóa phòng** (`Unlock`) ở cả thanh tiêu đề lẫn **nút xanh nổi bật ngay trong khung thông báo khóa phía dưới** khi `canViewerUnblock` hợp lệ; khi bị Admin hoặc đối phương khóa thì hiển thị đúng thông báo giải thích song ngữ (`messaging.blockedByAdminNotice`, `messaging.blockedByPartnerNotice`).
  3. *Kiểm thử hồi quy (`scripts/tests/test_messaging_platform.ts`)*: Thêm Test #21 kiểm tra đủ 6 kịch bản khóa/mở khóa (`BUYER`, `SELLER`, `ADMIN` khóa & kiểm tra prop UI 4 tệp).
- **Kiểm thử & Đo lường thực tế (đo từ `docs/*.log`)**:
  - `npm test` (`docs/test_full_check.log`, `16.261` B): **`exit 0` — 12/12 suite PASS** (`test:messaging 21/21 PASS`, `test:daily-billing 27/27 PASS`, `test:e2e-wrangler-messages 14/14 PASS`).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.541` B): **`45/45 PASSED`**.
  - `npm run check:rule10` (`docs/rule10_scan.log`, `304` B): **`TOTAL_VIOLATIONS=0`, `RULE10_DONE`**.
  - `docs/tsc_full_check.log` (`254.683` B LF — `homepage_exit=0` + `full_tsc_exit=2`): tổng `1.652` lỗi cũ (**`0` lỗi mới**).
  - `npm run build` (`docs/build_success.log`, `21.702` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `dist/_worker.js 7.30 MB`, `dist/ 69.81 MB`).

### 514. Vá Nốt 4 Nhóm Sau #513 (HTTP `403` Cho 3 Route AI/Upload Homepage, Script Rule 10 Độc Lập `.git`, Migration `0062` `members.admin_scopes` + Parse JSON Fail-Closed, Khóa Lock 2 Chiều Global↔Scoped & Đính Chính Số Call Site `#513`) (30/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Khắc phục triệt để 4 nhóm nhỏ còn lại sau kiểm toán `#513` (`d894874`), giữ lựa chọn **(1)** của Chủ web (duy trì allowlist 22 scope vận hành cho `ADMIN` thường + mở cơ chế cấp riêng qua `members.admin_scopes` + chặn `403` các scope đặc quyền/mới). Đợt này **không thêm chuỗi UI mới**.
- **Giải pháp áp dụng (Solution)**:
  1. *Nhóm 1 (`functions/api/admin/homepage-sections/ai-generate-image.ts`, `ai-suggest.ts`, `upload-image.ts`)*:
     - Đổi `{ status: 401 }` sang `{ status: auth.statusCode || 401 }` tại 3 nhánh `!auth.authorized` (lệch scope/JWT `ADMIN` thường trả `403`, thiếu token vẫn trả `401`).
  2. *Nhóm 2 (`scripts/check-rule10-secrets.cjs`)*:
     - Viết lại thuần Node.js `fs` (bỏ `git grep`, bỏ qua `.git/`, `node_modules/`, `dist/`, `.wrangler/`), quét cả file untracked và chạy độc lập ngoài thư mục `.git` (đã xác minh `exit 0` trong thư mục sao chép không có `.git` và bắt `UNTRACKED_LEAK_EXIT=1` khi có file untracked vi phạm).
  3. *Nhóm 3 (`functions/services/d1_service.ts`, `functions/services/mission_service.ts`)*:
     - Bổ sung cột `admin_scopes TEXT NOT NULL DEFAULT ''` vào `members` và Migration `0062_member_admin_scopes_v1` (chạy lazy an toàn trong `ensureSchemaUpgrades`).
     - Thêm `parseMemberAdminScopes` và siết `parseScopes` để chuỗi JSON sai định dạng / không phải mảng chuỗi fail-closed trả `[]` (`403`, không fallback tách chuỗi).
  4. *Nhóm 4 (`functions/services/billing_service.ts`, `CHANGELOG.md`)*:
     - Loại bỏ race `TOCTOU` giữa `global_billing_sweep` và scoped sweep: scoped sweep lấy lock `lockKey` trước rồi mới kiểm tra lại `global_billing_sweep` (nếu global đang giữ thì release `lockKey` ngay trong `finally` và trả `skippedBecauseLocked: true`), đồng thời global sweep chủ động bỏ qua các `seller_id`/`buyer_member_id` đang có lock scoped còn hiệu lực.
     - Đính chính `"155 call site"` → `"149 call site"` ở `#513`.
- **Kiểm thử & Đo lường thực tế (đo từ `docs/*.log`)**:
  - `npm test` (`docs/test_full_check.log`, `16.148` B): **`exit 0` — 12/12 suite PASS** (`test:daily-billing 27/27 PASS` [+3 nhóm test `#25–#27`], `messaging 20/20`, `e2e-wrangler-messages 14/14`).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.541` B): **`45/45 PASSED`**.
  - `npm run check:rule10` (`docs/rule10_scan.log`, `304` B): **`TOTAL_VIOLATIONS=0`, `RULE10_DONE`** (chạy sạch cả trong repo và thư mục không `.git`).
  - `docs/tsc_full_check.log` (`254.683` B LF — `homepage_exit=0` + `full_tsc_exit=2`): tổng `1.652` lỗi cũ (**`0` lỗi mới**).
  - `npm run build` (`docs/build_success.log`, `21.702` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `dist/_worker.js 7.29 MB`, `dist/ 69.81 MB`).

## [2026-11-29]

### 513. Khắc Phục 4 Nhóm Còn Lại Sau Kiểm Toán Billing SePay (`verifyAdminAuth` Scope Gate `403`, Máy Trạng Thái Thuê Bao & `ack-cut`, Lock Cho Scoped Sweep, Script Rule 10 & Đính Chính Số Log `#507–#510`) (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Xử lý 4 nhóm còn lại sau kiểm toán 4 bản billing ngày 29/11/2026 (`4655439` → `cb3d07a` → `c1cee24` → `8c22d62`):
    - **Nhóm 1:** `verifyAdminAuth` bước 3 gán `scope: 'FULL'` cho mọi JWT `ADMIN` thường dù không có quyền `SELLER_SEPAY_MANAGE`, và route trả `401` thay vì `403` cho API Key/Admin JWT thiếu scope.
    - **Nhóm 2:** `adminSetBillingSubscriptionStatus` chưa chặn `CANCELLED` (trạng thái cuối) và nhánh resume về `ACTIVE` chưa xóa `shop_cut_acknowledged_at`; `acknowledgeShopCut` (#126) chưa kiểm `status === 'OVERDUE_CUT_REQUIRED'`; UI Admin/Seller chưa ẩn đúng nút thao tác.
    - **Nhóm 3:** `evaluateAndSweepBillingState` chỉ lấy lock D1 khi `isGlobalSweep`, khiến các lần quét có `scope` (`sellerId`/`buyerMemberId`) chạy song song có nguy cơ phát trùng cảnh báo.
    - **Nhóm 4 (Docs & Script):** `docs/rule10_scan.log` chỉ còn `RULE10_DONE` (`12` B) không có script sinh log trong repo, và `#507–#510` vẫn ghi `241.211` B (CRLF) thay vì `239.404` B (blob LF thật).
- **Giải pháp áp dụng (Solution)**:
  1. *Nhóm 1 — Phân quyền scope trong `verifyAdminAuth` (`functions/services/mission_service.ts`, `functions/api/admin/seller-sepay/index.ts`, `settings/index.ts`, `security-logs/index.ts`, `audit-log.ts`, `automation/*`, `homepage-sections.ts`)*:
     - Bổ sung `ADMIN_DEFAULT_OPERATIONAL_SCOPES` (danh sách an toàn cho Admin vận hành qua 149 call site đã rà soát) và từ chối **`statusCode: 403`** cho JWT `ADMIN` thường (chưa có grant riêng) khi chạm các scope đặc quyền (`SELLER_SEPAY_MANAGE`, `API_KEYS_FULL`, `SYSTEM_SETTINGS_FULL`, `SYSTEM_SETTINGS_UPDATE`, `AUTOMATION_CENTER_FULL`, `SECURITY_LOGS_FULL`, `ADMIN_FULL`, hoặc scope mới ngoài allowlist) cũng như API Key hợp lệ thiếu scope. `SUPER_ADMIN` JWT, Master Secret và API Key đủ scope vẫn qua bình thường.
  2. *Nhóm 2 — Máy trạng thái thuê bao & UI (`functions/services/billing_service.ts`, `functions/api/admin/seller-sepay/index.ts`, `functions/api/seller/billing/index.ts`, `AdminDailyBillingSubPanel.tsx`, `SellerDailyBillingManager.tsx`)*:
     - Chặn `HTTP 409` (`ALREADY_CANCELLED` / `INVALID_STATUS_TRANSITION`) mọi chuyển đổi rời khỏi `CANCELLED` hoặc sai chuyển tiếp; chỉ cho `PAUSED → ACTIVE` (và `ACTIVE | EXPIRING_SOON | OVERDUE_CUT_REQUIRED | SHOP_CONFIRMED_CUT → PAUSED | CANCELLED`), đặt `shop_cut_acknowledged_at = NULL` khi Admin mở lại `ACTIVE`.
     - Ràng buộc `acknowledgeShopCut` chỉ chấp nhận `status === 'OVERDUE_CUT_REQUIRED'` (`HTTP 409` cho trạng thái khác); cập nhật Admin UI không hiện nút Mở lại/Tạm dừng trên `CANCELLED` và Seller UI chỉ hiện nút `Xác nhận đã cắt` khi `status === 'OVERDUE_CUT_REQUIRED'`.
     - Đợt này **không thêm chuỗi UI mới** (dùng khóa VI/EN hiện có).
  3. *Nhóm 3 — Lock cho scoped sweep (`functions/services/billing_service.ts`)*:
     - Mở rộng lock D1 `billing_sweep_locks` cho mọi sweep theo từng key riêng (`seller_billing_sweep:<sellerId>`, `buyer_billing_sweep:<buyerMemberId>`, `scoped_billing_sweep:<sellerId>:<buyerMemberId>`) đồng thời nhường nếu `global_billing_sweep` đang chạy; lần gọi chồng chéo trả `skippedBecauseLocked: true` và không phát trùng cảnh báo.
  4. *Nhóm 4 — Script Rule 10 & Đính chính `CHANGELOG.md` (`scripts/check-rule10-secrets.cjs`, `package.json`, `docs/rule10_scan.log`, `CHANGELOG.md` #507–#510)*:
     - Tạo `scripts/check-rule10-secrets.cjs` (`npm run check:rule10`) chạy 3 pattern Rule 10 sinh log kiểm chứng vào `docs/rule10_scan.log` (`304` B); đính chính kích thước blob LF `239.404` B cho `#507–#510`.
- **Kiểm thử & Đo lường thực tế (đo đúng từ `docs/*.log`)**:
  - `npm test` (`docs/test_full_check.log`, `15.166` B): **`exit 0` (12/12 suite PASS: `daily-billing 24/24 PASS` [+3 nhóm test mới cho Nhóm 1–3], `messaging 20/20 PASS`, `e2e-wrangler-messages 14/14 PASS`)**.
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.541` B): **`45/45 PASSED`**.
  - `docs/tsc_full_check.log` (`254.687` B LF — `homepage_exit=0` + `full_tsc_exit=2`): tổng **`1.652` lỗi** (**`0` lỗi mới** trên toàn bộ tệp tạo/sửa).
  - `npm run build` (`docs/build_success.log`, `21.702` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `dist/_worker.js 7.29 MB`, `dist/ 69.81 MB`).
  - `npm run check:rule10` (`docs/rule10_scan.log`, `304` B): **`TOTAL_VIOLATIONS=0` (`RULE10_DONE`)**.
  - *(Chưa deploy / chưa `git push` theo đúng chỉ thị của Chủ web.)*

### 512. Khắc Phục Toàn Diện Nhóm 2, 3, 4, 5 & Lỗi Trả Muộn Kỳ Cũ (`billing.*` Auto-Upgrade Webhook Mặc Định, Chặn `409` Resume, Migration `0061` Chống Trùng Chu Kỳ + Lock Quét + GitHub Cron, Giữ Hạn Kỳ Mới Khi Trả Muộn Memo Cũ & Chuẩn Hóa Log `tsc_full_check.log`) (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Thực hiện kế hoạch `#512` đã duyệt (`ke_hoach_khac_phuc_toan_dien_nhom_2_3_4_5_va_tra_muon_29_11.md`) để xử lý triệt để 4 nhóm tồn đọng kiểm toán và lỗi trả muộn kỳ cũ làm lệch `next_due_at`:
    - Nhóm 2: Shop tạo sẵn webhook mặc định `["order.paid"]` nhưng chưa từng bấm lưu cài đặt `#/billing` vẫn chưa được nâng cấp `'billing.*'`.
    - Nhóm 3: `POST /api/seller/billing/subscriptions/:id/resume` không kiểm tra trạng thái, cho phép bấm trên thuê bao `ACTIVE` để gia hạn miễn phí 1 chu kỳ.
    - Nhóm 4: Thiếu `UNIQUE(subscription_id, cycle_no)`, thiếu ràng buộc chỉ 1 chu kỳ `PENDING`, thiếu lock khi quét đồng thời và chưa có lịch cron trong repo.
    - Lỗi mới: Trả muộn kỳ cũ bằng `memo` cũ (`settleSubscriptionCycleFromSepay`) ghi đè `next_due_at` vượt qua kỳ `PENDING`/`OVERDUE` mới hơn hoặc mở khóa `ACTIVE` dù còn kỳ quá hạn.
    - Nhóm 5 & Đính chính Rule 14 Chốt Chặn 2/3: Blob LF thực của `docs/tsc_full_check.log` tại `#509/#510` trên Git là **`239.404` B** (không phải `241.211` B kích thước CRLF Windows) và trước đó thiếu phần `tsconfig.homepage.json --noEmit --listFiles` + `full_tsc_exit=`.
- **Giải pháp áp dụng (Solution)**:
  1. *Nhóm 2 (`functions/services/billing_service.ts`)*: Thêm `ensureDefaultShopWebhooksSubscribedToBilling(db, sellerId, explicitWebhookIds?)` gọi tại cả `validateProductBillingConfig` (khi bật `billing_mode !== 'ONE_TIME'`) và `dispatchBillingAlert` (khi `channels.webhook` bật và `webhook_ids` rỗng), tự nâng cấp webhook mặc định `['order.paid']` sang `['order.paid', 'billing.*']` nhưng tôn trọng danh sách sự kiện tùy chỉnh của Shop.
  2. *Nhóm 3 (`functions/services/billing_service.ts`, `functions/api/seller/billing/index.ts`, `src/components/seller/SellerDailyBillingManager.tsx`)*: Tạo `resumeSellerBillingSubscription` chặn `409 Conflict` (`ALREADY_ACTIVE` / `ALREADY_CANCELLED`) với `ACTIVE` / `EXPIRING_SOON` / `CANCELLED`; khi mở lại từ `PAUSED` / `OVERDUE_CUT_REQUIRED` / `SHOP_CONFIRMED_CUT`, chuyển kỳ `OVERDUE` cũ thành `WAIVED` và bảo toàn nguyên `next_due_at` tương lai nếu còn (UI đồng bộ ẩn nút Mở lại khi `ACTIVE`/`EXPIRING_SOON`/`CANCELLED`).
  3. *Nhóm 4 (`functions/services/d1_service.ts`, `functions/services/billing_service.ts`, `.github/workflows/billing-sweep-cron.yml`)*: Thêm Migration `0061_billing_cycle_uniqueness_and_lock_v1` tạo bảng `billing_sweep_locks`, `uq_sbc_sub_cycle_no (subscription_id, cycle_no)` và partial unique index `uq_sbc_sub_one_pending (subscription_id) WHERE status = 'PENDING'`; thêm `acquireBillingSweepLock`/`releaseBillingSweepLock` (TTL `55s`) bọc `evaluateAndSweepBillingState` toàn sàn; bắt lỗi `UNIQUE` trả kết quả idempotent trong cả sweep lẫn `createManualNextCycleForSubscription`; thêm workflow GitHub Actions chạy mỗi 15 phút gọi `/api/cron/billing-sweep` với `secrets.CRON_SECRET`.
  4. *Lỗi trả muộn kỳ cũ (`functions/services/billing_service.ts`)*: Trong `settleSubscriptionCycleFromSepay`, kiểm tra các chu kỳ `PENDING`/`OVERDUE` còn lại (`ORDER BY cycle_no ASC`); nếu còn, neo `current_period_*` & `next_due_at` đúng theo chu kỳ nợ/chờ cũ nhất (`oldestRemaining.due_at`) và giữ nguyên trạng thái cắt / không phát `billing.service_resumed` nếu số kỳ `OVERDUE` vẫn chạm ngưỡng.
- **Kiểm thử & Đo lường thực tế (đo đúng theo Git LF blob)**:
  - `npm test` (`docs/test_full_check.log`, `14.582` B): **`exit 0` (12/12 suite PASS: `daily-billing 21/21 PASS`, `messaging 20/20 PASS`, `e2e-wrangler-messages 14/14 PASS`)**.
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.541` B): **`45/45 PASSED`**.
  - `docs/tsc_full_check.log` (`254.210` B LF — đã chuẩn hóa đủ Section 1 `npx tsc -p tsconfig.homepage.json --noEmit --listFiles` `homepage_exit=0` + Section 2 `npx tsc -p tsconfig.json --noEmit` `full_tsc_exit=2` + UTC timestamp): tổng `1.652` lỗi (**`0` lỗi mới**).
  - `npm run build` (`docs/build_success.log`, `21.702` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `dist/_worker.js 7.29 MB`, `dist/ 69.80 MB`); `docs/rule10_scan.log` (`12` B): `RULE10_DONE` (`0` vi phạm).

### 511. Cập Nhật Quy Tắc 7 (`GEMINI.md`, `AGENTS.md`): Cho Phép Tạo Dữ Liệu Thử Có Tiền Tố Định Danh & Bắt Buộc Xóa Sạch Ngay Sau Kiểm Chứng (`finally` + Zero-Residual Check) (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Chủ sở hữu yêu cầu làm rõ **Quy tắc 7** để tác nhân chủ động được phép tạo dữ liệu thử tạm thời phục vụ kiểm chứng E2E/giao diện (khi có quyền/phiên hợp lệ), đi kèm ràng buộc xóa sạch tức thì ngay sau khi kiểm chứng và đối soát 0 bản ghi tồn dư.
- **Thay đổi áp dụng**:
  - Cập nhật mục `### 🧹 7.` trong `GEMINI.md` và `AGENTS.md` theo chuẩn mới: cho phép tạo dữ liệu thử tạm gắn tiền tố nhận diện (`__TEST_VERIFY__`, `test_verify_`), bắt buộc xóa sạch trong khối `finally` / script dọn dẹp kể cả khi PASS hay FAIL, xóa cache liên quan nếu có, và đối soát 0 dữ liệu tồn dư trước khi báo cáo.
  - Xoay vòng mục `#491` sang `docs/archive/CHANGELOG_ARCHIVE_2026.md` để giữ `CHANGELOG.md` đúng `20` mục hoạt động (Rule 6 Step 1).

### 510. Bổ Sung Giám Sát Thu Tiền Theo Ngày & Cảnh Báo Cắt Dịch Vụ Toàn Sàn Trong Admin Console (`#/seller-sepay` → `AdminDailyBillingSubPanel`, `/api/admin/seller-sepay/billing*`, Quét Hạn Thủ Công & Tạm Dừng/Mở Lại Thuê Bao) (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Theo yêu cầu Chủ web (`ke_hoach_bo_sung_giam_sat_thu_tien_theo_ngay_admin_29_11.md`), bổ sung góc nhìn quản trị toàn sàn cho hệ thống Thu Tiền Theo Ngày trực tiếp bên trong **SePay Gian Hàng** (`#/seller-sepay`) mà không làm phình Sidebar hoặc tăng chunk `AdminApp`.
- **Giải pháp áp dụng (Solution)**:
  1. *Service & Admin Endpoints (`functions/services/billing_service.ts`, `functions/api/admin/seller-sepay/index.ts`, `cache_service.ts`, `ApiKeysModule.tsx`)*:
     - Thêm `getAdminBillingOverview` (tổng hợp KPI toàn sàn, danh sách `seller_billing_subscriptions` lọc theo `status`/`q` + `latest_cycle`, và tối đa `80` dòng `seller_billing_alert_logs`) cùng `adminSetBillingSubscriptionStatus` (`PAUSED`/`ACTIVE`/`CANCELLED`, giữ nguyên `seller_orders` gốc).
     - Nối `GET /api/admin/seller-sepay/billing`, `POST /api/admin/seller-sepay/billing/sweep` (quét hạn toàn sàn ngay), và `POST /api/admin/seller-sepay/billing/subscriptions/:id/status` dưới quyền `SELLER_SEPAY_MANAGE`, loại trừ khỏi `shouldBumpCatalogEpoch`, ghi Audit Log `admin_audit_logs` và cập nhật mô tả scope `SELLER_SEPAY_MANAGE` (Rule 8).
  2. *Giao Diện Admin Lazy-Load & Song Ngữ VI/EN (`AdminDailyBillingSubPanel.tsx`, `SellerSepayGatewayModule.tsx`, `vi.json`, `en.json`, `check-hardcoded-i18n.cjs`)*:
     - Tạo `AdminDailyBillingSubPanel.tsx` tải lười qua `React.lazy()` với 2 tab con trong `#/seller-sepay` (*Thuê bao Theo Ngày* & *Cảnh báo & Cắt Dịch Vụ*), bảng chuẩn Rule 9 `table-fixed w-full`, modal nhập lý do trong ứng dụng (không dùng `window.prompt`), đồng bộ `45/45` file i18n guard.
- **Kiểm thử & Đo lường thực tế**:
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.541` B): **`45/45 PASSED`**.
  - `tsc` (`docs/tsc_full_check.log`, `239.404` B): `HP_EXIT=0`, `TSC_TOTAL=1652` (**`0` lỗi mới**).
  - `npm run build` (`docs/build_success.log`, `21.702` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `dist/_worker.js 7.27 MB`, `dist/ 69.79 MB`).
  - `npm test` (`docs/test_full_check.log`, `14.170` B): **`exit 0` (12/12 suite PASS: `daily-billing 17/17 PASS`, `messaging 20/20 PASS`, `e2e-wrangler-messages 14/14 PASS`)**; `docs/rule10_scan.log` (`154` B): `TOTAL_VIOLATIONS=0`.

### 509. Sửa 6 Lỗi Tích Hợp Thực Chiến Luồng Thu Tiền Theo Ngày Direct SePay (`billing.*` Webhook Auto-Upgrade, `POSTPAID_DAILY` Chu Kỳ #2+, Projection `sync-lite`, `POST /api/seller-orders`, `MANUAL_SERVICE` & Nút Tạo QR Đóng Sớm) (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Thực hiện kế hoạch kiểm toán & sửa lỗi `#509` đã duyệt (`ke_hoach_sua_loi_thu_tien_theo_ngay_29_11.md`) sau khi đối chiếu báo cáo `#508` với mã nguồn thực tế `4655439`.
- **Nguyên nhân & Giải pháp áp dụng (Solution)**:
  1. *Tự động gán `billing.*` cho Webhook được chọn (`billing_service.ts`, `supplier_connector_service.ts`, `seller/billing/index.ts`, `SellerDailyBillingManager.tsx`, `SellerAffiliateManager.tsx`)*:
     - Webhook tạo từ `#/affiliate` mặc định `events: ['order.paid']` khiến `dispatchSupplierFulfillmentWebhook` bỏ qua `billing.*` và `billing.test_alert`. Đã hỗ trợ khớp prefix `'billing.*'` + `billing.test_alert` khi chỉ định `webhookId`; bổ sung selector chọn `webhook_ids` & ô `postpaid_max_unpaid_cycles` ngay trong `SellerDailyBillingManager.tsx`, và tự động bổ sung `'billing.*'` vào `events_json` khi Shop lưu cài đặt Webhook.
  2. *Sửa `POSTPAID_DAILY` & `PREPAID_CYCLE` tịnh tiến chu kỳ (`billing_service.ts`)*:
     - Đánh dấu Kỳ #1 `PAID` khi đơn gốc đã thanh toán (chống thu trùng ngày đầu) và đặt hạn kỳ #2 cuối ngày 2 (`t2`); sửa `settleSubscriptionCycleFromSepay` để không nhảy cóc thêm 1 kỳ khi trả đúng hạn `PREPAID_CYCLE` và không kẹt mốc `due_at` cũ ở `POSTPAID_DAILY`; bổ sung thực thi `postpaid_max_unpaid_cycles` và lọc `tx.transferType === 'in'` trong `tryVerifyCycleViaSellerApiToken`.
  3. *Projection `sync-lite`, Đơn Ví Core `/gian-hang/:slug`, `MANUAL_SERVICE` & Đóng Sớm (`d1_service.ts`, `sync-lite.ts`, `seller-orders/index.ts`, `multi.ts`, `pay-core.ts`, `seller_sepay_service.ts`, `billing/index.ts`, `MyReceivedCodesModal.tsx`)*:
     - Bổ sung 5 cột `billing_*` vào `loadAllStoreProductsD1` và whitelist của `/api/sync-lite` (`functions/api/sync-lite.ts`); gắn gate Direct SePay + `enrollPaidOrderIntoDailyBillingIfApplicable` cho `POST /api/seller-orders`; hỗ trợ `MANUAL_SERVICE` dùng `stock_quantity` xuyên suốt `multi.ts` → `pay-core.ts` → `seller_sepay_service.ts`; thêm `POST /api/billing/subscriptions/:id/next-cycle` (idempotent) và tự tải danh sách thuê bao ngay khi mở `MyReceivedCodesModal`.
- **Kiểm thử & Đo lường thực tế**:
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.492` B): **`44/44 PASSED`**.
  - `tsc` (`docs/tsc_full_check.log`, `239.404` B): `HP_EXIT=0`, `TSC_TOTAL=1652` (**`0` lỗi mới**).
  - `npm run build` (`docs/build_success.log`, `21.522` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `_worker.js 7.26 MB`, `dist/ 69.76 MB`).
  - `npm test` (`docs/test_full_check.log`, `13.976` B): **`exit 0` (12/12 suite PASS: `icons 12/12`, `products 10/10`, `suppliers 118/118`, `sync-epoch 93/93`, `intershop 21/21`, `seller-sepay 30/30`, `seller-portal 40/40`, `brand 12/12`, `seller-10img 18/18`, `messaging 20/20`, `daily-billing 15/15`, `e2e-wrangler-messages 14/14`)**; `docs/rule10_scan.log` (`154` B): `TOTAL_VIOLATIONS=0`.

### 508. Hệ Thống Thu Tiền Theo Ngày / Chu Kỳ Vào Thẳng STK Shop (`Direct SePay` `SUB-QR-...`, Linh Hoạt `PREPAID_CYCLE` / `POSTPAID_DAILY`, Cảnh Báo Đa Kênh + HMAC Webhook Chủ Động Cắt Dịch Vụ) (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Triển khai theo Implementation Plan đã duyệt (`ke_hoach_trien_khai_thu_tien_theo_ngay_sepay_29_11.md`): cho phép gian hàng bán dịch vụ bảo hành/thuê theo ngày ("dùng ngày nào thanh toán ngày đó") thu tiền thẳng vào STK Shop, Sàn tự động xác minh tiền về qua `Direct SePay` và phát cảnh báo + Webhook HMAC để Shop chủ động cắt dịch vụ ngay khi quá hạn (giữ nguyên vẹn đơn gốc `seller_orders` & Tủ mã).
- **Giải pháp áp dụng (Solution)**:
  1. *CSDL D1 Migration `0060_seller_daily_billing_v1` (`functions/services/d1_service.ts`)*:
     - Mở rộng `seller_products` thêm `billing_mode` (`ONE_TIME` | `PREPAID_CYCLE` | `POSTPAID_DAILY`), `billing_interval_hours`, `billing_unit_price_core`, `billing_deposit_core`, `billing_grace_minutes` (kèm cold guard trong `ensureMarketplaceSchema`).
     - Tạo 4 bảng mới: `seller_billing_subscriptions`, `seller_billing_cycles` (mã duy nhất `SUB-QR-...`), `seller_billing_alert_settings`, `seller_billing_alert_logs` và 4 index.
  2. *Lõi Đối Soát SePay & Cảnh Báo Đa Kênh (`functions/services/billing_service.ts`, `seller_sepay_service.ts`, `webhooks/sepay/seller/[sellerId].ts`)*:
     - `settleDirectSepayTransfer` bắt mã `SUB-QR-...` / `SUBQR...`, gọi `settleSubscriptionCycleFromSepay` khớp STK & số tiền (xử lý `UNDERPAID`, `ACCOUNT_MISMATCH`, `DUPLICATE_PAYMENT`, tự động gia hạn + `billing.service_resumed` khi khách trả bù).
     - `evaluateAndSweepBillingState` sinh kỳ tự động, chạy **chống cắt oan** qua `fetchSepayRecentTransactions` (API Token chỉ-xem của Shop) trước khi chốt `OVERDUE_CUT_REQUIRED`, rồi điều phối 4 kênh (`inApp`, `chat` `SELLER_ADMIN`, `telegram` `sendTelegramApiMessage`, `webhook` HMAC-SHA256 `dispatchSupplierFulfillmentWebhook` với `action: "CUT_SERVICE"`).
  3. *API Routes, Cron Fail-Closed & Nối Đơn (`functions/api/seller/billing/index.ts`, `functions/api/billing/index.ts`, `functions/api/cron/billing-sweep.ts`, `_worker.ts`, `cache_service.ts`, `multi.ts`, `pay-core.ts`, `seller/products/*`)*:
     - Thêm `POST /api/cron/billing-sweep` bảo vệ bằng `CRON_SECRET` (`503` Fail-Closed nếu thiếu/ngắn, `401` sai secret), `validateProductBillingConfig` bắt buộc `Direct SePay` đang bật trước khi mở bán thu tiền ngày, và `enrollPaidOrderIntoDailyBillingIfApplicable` nối đơn hoàn tất.
  4. *Giao Diện Seller & Khách Hàng Song Ngữ VI/EN (`SellerDailyBillingManager.tsx`, `SellerPortalSidebar.tsx`, `sellerPortalTheme.ts`, `SellerCenterView.tsx`, `SellerProductEditorModal.tsx`, `ProductDetailModal.tsx`, `MyReceivedCodesModal.tsx`, `vi.json`, `en.json`, `test_daily_billing_sepay.ts`, `test_seller_portal_standalone.ts`, `test_intershop_affiliate.ts`)*:
     - Thêm tab `#/billing` lazy-loaded (`ALL_SELLER_TABS` 12 → 13) chuẩn Rule 9 `table-fixed w-full`, form tùy chỉnh 4 kênh & 5 nhóm sự kiện + test alert 1 chạm; tab **Dịch vụ định kỳ** cho Khách xem VietQR & nút **Tôi đã chuyển khoản — Kiểm tra ngay**.
- **Kiểm thử & Đo lường thực tế**:
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.492` B): **`44/44 PASSED`**, `0` chuỗi cứng.
  - `tsc` (`docs/tsc_full_check.log`, `239.404` B): `hp=0`, `TSC_TOTAL_ERRS=1652` (**`0` lỗi mới** trên toàn repo & `0` lỗi trong toàn bộ tệp mới/sửa).
  - `npm run build` (`docs/build_success.log`, `21.520` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `_worker.js 7.25 MB`, `dist/ 69.74 MB`).
  - `npm test` (`docs/test_full_check.log`, `13.438` B): **`exit 0` (12/12 suite PASS: `icons 12/12`, `products 10/10`, `suppliers 118/118`, `sync-epoch 93/93`, `intershop 21/21`, `seller-sepay 30/30`, `seller-portal 40/40`, `brand 12/12`, `seller-10img 18/18`, `messaging 20/20`, `daily-billing 10/10`, `e2e-wrangler-messages 14/14`)**; `docs/rule10_scan.log` (`126` B): `TOTAL_VIOLATIONS=0`.

### 507. Clickable Thẻ Sản Phẩm Trong Tin Nhắn (Mở Ngay Mua Hàng + Fallback `seller_products`) & Làm Nổi Bật Danh Sách Hội Thoại Ở Kênh `Tất Cả` Trên 3 Cổng (29/11/2026)
- **Nguyên nhân gốc rễ (Root Cause)**:
  - Thẻ `meta.product` trong [`ChatThreadPane.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/chat/ChatThreadPane.tsx) và danh sách *"Sản phẩm của Shop"* trong [`ConversationContextPanel.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/chat/ConversationContextPanel.tsx) chỉ render `<div>` tĩnh, đồng thời `GET /api/products/:id` mới truy vấn bảng `products` mà chưa fallback sang `seller_products`.
  - Cột danh sách hội thoại ở tab `Tất cả` trên cả 3 cổng dùng dòng phẳng `divide-y` thiếu nhãn phân loại kênh và thiếu viền thẻ nổi, khiến các phòng trong Dark Mode hòa lẫn vào nền.
- **Giải pháp áp dụng (Solution)**:
  1. *API Fallback `seller_products` & Metadata (`functions/api/products/[id].ts`, `functions/services/messaging_service.ts`)*:
     - Mở rộng `GET /api/products/:id` tự động truy vấn fallback sang `seller_products` JOIN `sellers` (`APPROVED`, chưa ẩn/xóa) và chuẩn hóa đầy đủ trường `StoreProduct` / `variants` tương thích `ProductDetailModal` & `ProductCheckoutModal`; bổ sung `seller_slug` vào `resolveContextProductFromD1` và `getConversationContextItems`.
  2. *Resolver & Routing Mua Ngay (`src/App.tsx`, `src/components/mall/UniversalMallView.tsx`, `src/hooks/useAdaptiveMessaging.ts`, `ChatThreadPane.tsx`, `ConversationContextPanel.tsx`)*:
     - Nâng cấp `handleSelectProductById` và deep-link `?product=` trong `App.tsx` tự fallback gọi `/api/products/:id` rồi mở ngay `ProductDetailModal` tại chỗ cho Khách hàng (`/messages` và `QuickChatWidget`), hiện toast VI/EN nếu sản phẩm ngừng bán/xóa; thêm `openPublicProductPage` mở tab mới `/?product=<id>` cho Seller/Admin.
     - Biến thẻ sản phẩm trong bong bóng chat và panel Ngữ cảnh thành nút bấm tương tác kèm nhãn `Xem & Mua` / `View & Buy`.
  3. *Làm Nổi Bật Danh Sách Hội Thoại Ở Kênh `Tất cả` (`MessagesCenterView.tsx`, `QuickChatWidget.tsx`, `SellerMessagesTab.tsx`, `MessagesModule.tsx`, `vi.json`, `en.json`)*:
     - Trích helper `getConversationCardClassName` nâng cấp các dòng thành thẻ `rounded-xl` tách khối rõ ràng trên cả Sáng/Tối, viền trái dày + nền sáng nổi bật cho phòng đang chọn/chưa đọc, gắn nhãn kênh phân biệt màu (`Gian hàng`, `CSKH Sàn`, `Khách hàng`, `Khách ↔ CSKH`, `Shop ↔ CSKH`, `Giám sát`), huy hiệu `Đang xem`/`Đã khóa`, và bộ đếm số lượng trên từng tab lọc.
- **Kiểm thử & Đo lường thực tế**:
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.439` B): **`43/43 PASSED`**, `0` chuỗi cứng.
  - `tsc` (`docs/tsc_full_check.log`, `239.404` B): `hp=0`, **`1.652` lỗi** (`0` lỗi mới).
  - `npm run build` (`docs/build_success.log`, `21.335` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `_worker.js 7.15 MB`, `dist/ 69.60 MB`).
  - `npm test` (`docs/test_full_check.log`, `12.265` B): **`exit 0` (`test:messaging` `20/20 PASS`, `test:e2e-wrangler-messages` `14/14 PASS`)**; `docs/rule10_scan.log` (`126` B): `TOTAL_VIOLATIONS=0`.

### 506. Sửa Lỗi Cổng Admin Thiếu Số `(N)` Chưa Đọc Trên Tiêu Đề Tab & Kết Nối Công Tắc Cài Đặt (`AdminApp.tsx`, `MessagesModule.tsx`) (29/11/2026)
- **Nguyên nhân gốc rễ (Root Cause)**:
  - `src/admin/AdminApp.tsx` chưa gọi `useUnreadSummaryPolling` (`/api/admin/messages/unread-summary`) và `useChatNotificationSettings()`, nên `document.title` trong `AdminApp.tsx` bỏ sót tiền tố `(N) ` khi có tin nhắn chưa đọc và công tắc bật/tắt số tab trong `ChatSettingsPopover` không có tác dụng trên Admin Console; đồng thời `MessagesModule` chưa đẩy `onUnreadChanged` lên `AdminApp`.
- **Giải pháp áp dụng (Solution)**:
  - Bổ sung `getAdminPollingHeaders`, `useChatNotificationSettings()`, `useUnreadSummaryPolling({ enabled: isAuthenticated, apiPrefix: '/api/admin/messages', pausePolling: currentTab === 'messages', getHeaders: getAdminPollingHeaders })` trong `src/admin/AdminApp.tsx`, nối `(adminUnreadMessages > 0 && chatSettings.tabBadgeEnabled)` vào `document.title` và truyền `onUnreadChanged={setAdminUnreadMessages}` xuống `MessagesModule.tsx`.
- **Kiểm thử & Đo lường thực tế**:
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.439` B): **`43/43 PASSED`**, `0` chuỗi cứng.
  - `tsc` (`docs/tsc_full_check.log`, `241.237` B): `hp=0`, **`1.652` lỗi** (`0` lỗi mới).
  - `npm run build` (`docs/build_success.log`, `21.335` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS** (`AdminApp 571.17 KB`, `_worker.js 7.14 MB`, `dist/ 69.58 MB`).
  - `npm test` (`docs/test_full_check.log`, `12.168` B): **`exit 0` (11/11 suite PASS, `test:messaging` `19/19 PASS`, `test:e2e-wrangler-messages` `14/14 PASS`)**.

### 505. Toàn Quyền Chủ Web (`SUPER_ADMIN`) Giám Sát Tin Nhắn Toàn Sàn — Mặc Định Tắt, Tùy Chỉnh Quyền `ADMIN` Cấp Dưới, Mở Khóa Phòng (`Unblock`), Ẩn Tin Vi Phạm (`Moderate`) & Audit Log `security_logs` (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Thiết lập chế độ **Giám Sát Toàn Sàn (`Owner Messaging Oversight`)** cho Chủ Web tại `#/messages` theo kế hoạch đã duyệt (`ke_hoach_toan_quyen_chu_web_giam_sat_tin_nhan_29_11.md`): mặc định **TẮT**, chỉ **`SUPER_ADMIN`** (hoặc Master Key / API Key có `MESSAGES_OVERSIGHT` / `ADMIN_FULL`) được bật/tắt & tùy chỉnh 3 quyền con cho nhân sự `ADMIN` cấp dưới (mặc định đều tắt 100%), và giữ phòng `BUYER_SELLER` luôn ở chế độ **chỉ xem + Khóa/Mở khóa + Ẩn tin** (tuyệt đối không nhắn chen ngang vào phòng Khách ↔ Shop).
- **Giải pháp áp dụng (Solution)**:
  1. *Phân Quyền & Scope `MESSAGES_OVERSIGHT` (`functions/services/mission_service.ts`, `src/admin/modules/ApiKeysModule.tsx` — Rule 8)*:
     - Mở rộng `verifyAdminAuth` trả rõ `adminRole` (`'OWNER_MASTER' | 'SUPER_ADMIN' | 'ADMIN' | 'API_KEY'`) và `isSuperAdminOwner`; đăng ký scope `MESSAGES_OVERSIGHT` vào `hasScope` và `ALL_API_SCOPES`.
  2. *API Giám Sát, Mở Khóa & Kiểm Duyệt (`functions/services/messaging_service.ts`, `functions/api/messages/_router.ts`)*:
     - Lưu cấu hình tập trung `wcg_messaging_owner_oversight_v1` trong D1 `system_settings` (mặc định `{ enabled: false, adminPermissions: { canViewAllBuyerSeller: false, canBlockUnblock: false, canModerateHide: false } }`), thêm `GET/PUT /api/admin/messages/oversight-setting`, `POST /api/admin/messages/conversations/:id/unblock`, `POST /api/admin/messages/conversations/:id/messages/:msgId/moderate`.
     - Mọi thao tác Bật/Tắt/Phân quyền/Khóa/Mở khóa/Ẩn tin đều ghi Audit Log vào **`security_logs`**; giữ `POST .../messages` vào `BUYER_SELLER` trả cứng `403 DISPUTE_AUDIT_READONLY`.
  3. *Giao Diện Admin & Kiểm Duyệt (`src/admin/modules/MessagesModule.tsx`, `src/components/chat/ChatThreadPane.tsx`, `src/hooks/useAdaptiveMessaging.ts`)*:
     - Thêm công tắc `🛡️ Giám sát: Tắt/Bật` + popover tùy chỉnh quyền `ADMIN` dành riêng cho `SUPER_ADMIN`, banner nhắc tắt nhanh khi đang bật, tab `Khách ↔ Shop` (`ALL_BUYER_SELLER`), nút `🔓 Mở khóa phòng` và nút `Ẩn tin vi phạm` (có thanh xác nhận lý do trước khi ẩn).
  4. *Song Ngữ VI/EN & Mở Rộng Unit Test (`vi.json`, `en.json`, `test_messaging_platform.ts`)*:
     - Đồng bộ `vi.json` / `en.json` lên **`3.226 / 3.226`** khóa lá đối xứng (`check:i18n`: `43/43 PASSED`, `0` chuỗi cứng); bổ sung 3 bộ test mới (`Test 17–19`) nâng `test:messaging` từ `16/16` lên **`19/19 PASS`**.
- **Kiểm thử & Đo lường thực tế**:
  - `npm test` (`docs/test_full_check.log`, `12.168` B, **11/11 suite PASS, `exit 0`**): gồm `test:messaging` (**`19/19 PASS`**) và `test:e2e-wrangler-messages` (**`14/14 PASS`**, `docs/e2e_wrangler_messages.log`, `987` B).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.439` B): **`43/43 PASSED`**; `tsc` (`docs/tsc_full_check.log`, `241.237` B): `hp=0`, **`1.652`** lỗi (`0` lỗi mới).
  - `npm run build` (`docs/build_success.log`, `21.337` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES**; `docs/rule10_scan.log` (`53` B): `TOTAL_VIOLATIONS=0`.

### 504. Nâng Cấp Giao Diện Nhắn Tin App-Shell 1 Khung (`100dvh`) Đồng Bộ 3 Cổng, Bố Cục 3 Cột Ngữ Cảnh `/context`, `⚙️ Cài Đặt`, Câu Mẫu `⚡`, Emoji & Tiêu Đề Tab `(N)` (29/11/2026)
- **Nguyên nhân gốc rễ (Root Cause)**:
  - Trên màn hình laptop tiêu chuẩn (`1366×768` có bookmark bar, chiều cao khả dụng ~`630–660px`), `/messages` vẫn giữ nguyên Sticky Search + Sub-nav (`~115px`), Breadcrumb thiếu nhãn `'messages'`, Footer 5 cột (`~500px`), cùng `min-h-[520px]` trên `MessagesCenterView` / `SellerMessagesTab` (`min-h-[460px]` trên `MessagesModule`), đẩy ô nhập tin nhắn tràn xuống dưới mép màn hình và phát sinh thanh cuộn dọc ngoài.
  - Ngoài ra ở bản v1, mũi tên `<` mobile hiển thị cả trên Desktop, dải 3 nút câu mẫu chiếm `~38px` cố định, thiếu chọn Đơn hàng/Sản phẩm 1 chạm, chia ngày, nút Copy tin nhắn, `↓ Tin mới`, lọc `Chưa đọc`, âm báo và tiêu đề tab `(N)`.
- **Giải pháp áp dụng (Solution)**:
  1. *Backend API Ngữ Cảnh `/context` (`functions/services/messaging_service.ts`, `functions/api/messages/_router.ts`)*:
     - Bổ sung `getConversationContextItems(db, actor, conversationId)` cùng 3 tuyến `GET /api/messages/conversations/:id/context`, `/api/seller/messages/.../context`, `/api/admin/messages/.../context` kiểm tra quyền qua `assertConversationAccess(..., { write: false })` (anti-IDOR), trả selective projection tối đa 5 đơn `seller_orders` và 6 sản phẩm `APPROVED`.
  2. *App-Shell `100dvh` 1 Khung Đồng Bộ 3 Cổng (`src/App.tsx`, `UniversalMallView.tsx`, `SellerPortalApp.tsx`, `SellerCenterView.tsx`, `SellerMessagesTab.tsx`, `AdminLayout.tsx`, `MessagesModule.tsx`, `MessagesCenterView.tsx`)*:
     - Khách hàng (`/messages` & `/en/messages`): giữ Topbar gọn kèm nút **`← Về Sàn`**, ẩn Sticky Search/Sub-nav/Breadcrumb/Footer, khóa `h-dvh overflow-hidden flex flex-col`.
     - Seller Portal (`#/messages`) & Admin (`#/messages`): khóa `h-dvh overflow-hidden flex flex-col` + `flex-1 min-h-0`, gỡ bỏ toàn bộ `min-h-[520px]` / `min-h-[460px]`, giữ nguyên đáy an toàn Mobile Admin (`pb-20 sm:pb-3`) và thu gọn KPI bar Admin thành 1 dòng chuẩn Rule 9.
     - Bố cục 3 cột thông minh trên `>= 1280px` (`xl:` mở sẵn `ConversationContextPanel` ~`272–296px`, `< xl` trượt drawer qua nút `ⓘ`), thêm lọc **Chưa đọc (`unread`)**, chấm cam chưa đọc, và **1 nút `⚙️ Cài đặt` duy nhất** (`ChatSettingsPopover.tsx`) gom công tắc Âm báo Web Audio (`0 KB` tải file) & Tiêu đề tab `(N)` — giữ Header phòng chat sạch tinh.
  3. *Nâng Tầm Trải Nghiệm `ChatThreadPane.tsx` & Hooks (`src/hooks/useAdaptiveMessaging.ts`, `src/components/chat/ChatThreadPane.tsx`, `ConversationContextPanel.tsx`)*:
     - Ẩn nút `<` trên Desktop (`md:hidden`), bổ sung vạch chia ngày (`Hôm nay`/`Hôm qua`/`dd/MM/yyyy`), gom cụm tin liên tiếp 2 phút, nút Copy khi rê chuột, nút nổi **`↓ Tin mới`**, auto-focus ô nhập trên Desktop, và thanh soạn tin 1 dòng tự giãn với `paperclip` **`+ Đính kèm`**, `⚡ Câu mẫu` nổi, và `😊 Emoji`.
  4. *Song Ngữ VI/EN & Kiểm Thử Mở Rộng (`vi.json`, `en.json`, `check-hardcoded-i18n.cjs`, `test_messaging_platform.ts`, `e2e_wrangler_messages.mjs`)*:
     - Đồng bộ `vi.json` / `en.json` đạt **`3.205 / 3.205`** khóa lá đối xứng, đưa `ChatSettingsPopover.tsx` & `ConversationContextPanel.tsx` vào `IN_SCOPE_UI_FILES` (`43/43 PASSED`, `0` chuỗi cứng).
- **Kiểm thử & Đo lường thực tế**:
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.439` B): **`43/43 PASSED`**, `0` chuỗi cứng.
  - `tsc` (`docs/tsc_full_check.log`, `239.452` B): `homepage_exit=0`, `full_exit=2` tổng **`1.652` lỗi** (`0` lỗi mới, `TS6133 = 455`).
  - `npm run build` (`docs/build_success.log`, `21.336` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 570.58 KB`, `dist/_worker.js 7.12 MB`, `dist/ 69.54 MB`).
  - `npm test` (`docs/test_full_check.log`, `11.863` B, **11/11 suite PASS, `exit 0`**): gồm `test:messaging` (**`16/16 PASS`**) và `test:e2e-wrangler-messages` (**`14/14 PASS`** trong `docs/e2e_wrangler_messages.log`, `987` B).
  - `docs/rule10_scan.log` (`53` B): `TOTAL_VIOLATIONS=0`.

### 503. Tính Năng Nhắn Tin Web Động Phương Án A: D1 `chat_conversations` / `chat_messages` (Migration `0059`), 3 Cổng Khách (`/messages` + `QuickChatWidget`), Seller (`/seller#/messages`) & Admin (`#/messages`), Chặn/Báo Cáo, Scope `MESSAGES_MANAGE` (Rule 8) & Song Ngữ VI/EN (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Triển khai trọn vẹn hệ thống Nhắn tin web động theo **Phương án A** (D1 SQLite + Edge HTTP API + Smart Adaptive Polling + Cross-Tab `BroadcastChannel`) dựa trên kế hoạch chốt qua `/grill-me` và Mục bổ sung 6 (`ke_hoach_tinh_nang_nhan_tin_phuong_an_a_29_11.md`), giữ đúng 3 luồng giao dịch & hỗ trợ an toàn (`BUYER_SELLER`, `BUYER_ADMIN`, `SELLER_ADMIN`) — chưa mở `BUYER_BUYER`. Chốt 1 commit kèm log thô để người dùng kiểm tra trước khi deploy.
- **Giải pháp áp dụng (Solution)**:
  1. *CSDL D1 Migration `0059_platform_messaging_v1` & Lõi Nghiệp Vụ (`functions/services/d1_service.ts`, `functions/services/messaging_service.ts`, `functions/services/cache_service.ts`)*:
     - Tạo bảng `chat_conversations` (`participant_key` unique chống mở trùng phòng, `status`), `chat_messages` (`id AUTOINCREMENT`, `client_msg_id` idempotency) và 5 index.
     - `openOrCreateConversation` sinh UUID ở server (`crypto.randomUUID()`), chống tự chat gian hàng của mình, giới hạn tối đa **10 phòng mới / 60 phút / người gửi** (`HTTP 429` + `Retry-After: 3600`).
     - `sendChatMessage` lấy danh tính từ D1 xác thực, build thẻ `PRODUCT_CARD`/`ORDER_CARD` trực tiếp từ `seller_products`/`seller_orders`, chống spam **20 tin / 60 giây** (`429`), chèn đơn đọc `meta.last_row_id` và cập nhật `last_message_id` đơn điệu + cắt preview 120 ký tự, map chính xác 6 trường hợp `*_unread_count`.
     - Bổ sung `ensureMessagingSchemaReady(db)` (fast-path `SELECT 1` + single-flight `ensureSchemaUpgrades`), `blockConversation` / `reportConversation`, chế độ Admin `DISPUTE_AUDIT` chỉ đọc khi có `seller_disputes` / `seller_orders` `REPORTED`/`DISPUTED` / báo cáo `REPORTED`, và loại trừ `/api/messages/*`, `/api/seller/messages/*`, `/api/admin/messages/*` khỏi `shouldBumpCatalogEpoch`.
  2. *Edge Router, SSR & Rule 8 (`functions/api/messages/_router.ts`, `[[path]].ts`, `functions/_worker.ts`, `functions/services/mission_service.ts`, `src/admin/modules/ApiKeysModule.tsx`)*:
     - Toàn bộ API chat trả `Cache-Control: no-store, no-cache, must-revalidate, max-age=0`; tuyến Seller gọi `verifyStoreApiAccess(..., { requiredRole: 'ANY' })` và kiểm tra `storeAuth.role` (`OWNER` cả 2 kênh, `VIEW_ORDERS` chỉ `BUYER_SELLER`, `MANAGE_STOCK` bị `403`).
     - Bổ sung `/messages` & `/en/messages` vào `isDynamicShellPath` + `renderSeoHtml`; đăng ký scope `MESSAGES_MANAGE` vào `ALL_API_SCOPES` & `hasScope`.
  3. *Giao Diện Web Động & Cổng Seller/Admin (`useAdaptiveMessaging.ts`, `ChatThreadPane.tsx`, `MessagesCenterView.tsx`, `QuickChatWidget.tsx`, `UniversalMallView.tsx`, `App.tsx`, `PublicStoreView.tsx`, `ProductDetailModal.tsx`, `MallSupportModal.tsx`, `MyReceivedCodesModal.tsx`, `SellerMessagesTab.tsx`, `SellerPortalApp.tsx`, `SellerPortalSidebar.tsx`, `SellerCenterView.tsx`, `sellerPortalTheme.ts`, `MessagesModule.tsx`, `AdminSidebar.tsx`, `AdminApp.tsx`, `crossTabSync.ts`)*:
     - Trang web động `/messages` & `/en/messages` + `QuickChatWidget` lazy-loaded dùng chung **1 nguồn poll `unread-summary` (`12s`)** tại `App.tsx` + `BroadcastChannel` `'CHAT_UPDATED'` (0 poll cho khách vãng lai, 0 poll khi ẩn tab), gắn nút **"Chat Ngay" / "Chat với Shop" / "Chat CSKH Sàn"** trên Gian hàng, Sản phẩm, Hỗ trợ và Đơn mua.
     - Lazy-load `SellerMessagesTab` (`/seller#/messages`) và `MessagesModule` (`#/messages` chuẩn Rule 9); nâng `ALL_SELLER_TABS` lên `12` tab (`test_seller_portal_standalone.ts`).
  4. *Song Ngữ VI/EN & Kiểm Thử Tự Động (`vi.json`, `en.json`, `check-hardcoded-i18n.cjs`, `test_messaging_platform.ts`, `e2e_wrangler_messages.mjs`, `package.json`)*:
     - Đồng bộ `vi.json` / `en.json` lên **`3.176 / 3.176`** khóa lá, đưa 5 file UI mới vào `IN_SCOPE_UI_FILES` (`41/41 PASSED`, `0` chuỗi cứng), thêm `test:messaging` & `test:e2e-wrangler-messages` nối vào `npm test`.
- **Kiểm thử & Đo lường thực tế**:
  - `npm run build` (`docs/build_success.log`, `21.109` B, `Injected Build ID: 1f628a9`) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 570.31 KB`, `dist/_worker.js 7.12 MB`, `dist/ 69.50 MB`).
  - `npm test` (`docs/test_full_check.log`, `11.670` B, **toàn bộ 11 suite PASS, `exit 0`**): gồm `test:messaging` (**`15/15 PASS`**) & `test:e2e-wrangler-messages` (**`12/12 PASS`** trên `docs/e2e_wrangler_messages.log`, `894` B, `18` dòng `PASS |`).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.344` B): **`41/41 PASSED`**; `tsc` (`docs/tsc_full_check.log`, `254.233` B): `homepage_exit=0` (`HOMEPAGE_TSC_OK`), `full_tsc_exit=2` tổng **`1.652` lỗi** (**`0` lỗi mới** so với baseline `1f628a9`, `TS6133 = 455`).
  - `docs/rule10_scan.log` (`89` B): `TOTAL_VIOLATIONS=0`.

### 502. Sửa Nốt Đợt 5 Nhóm — Vòng 4 (`0b1dd88`, Docs-Only): Đưa Báo Cáo Tổng Kết Đã Đính Chính & Báo Cáo Vòng 3 Vào `docs/`, Đổi Tên Ảnh Brand Đúng Kích Thước `1024×576` (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Thực hiện trọn vẹn 2 nhóm thuần tài liệu từ kiểm chứng Vòng 3 trên `0b1dd88` theo kế hoạch đã duyệt (`ke_hoach_sua_not_5_nhom_vong4_0b1dd88_29_11.md`), không chỉnh sửa mã nguồn hay test logic, xoay vòng `#482` sang `docs/archive/CHANGELOG_ARCHIVE_2026.md` để giữ đúng 20 mục hiện hành (`#483–#502`).
- **Giải pháp áp dụng (Solution)**:
  1. *Nhóm 1 — Đưa 2 báo cáo vào `docs/` (`docs/bao_cao_sua_5_nhom_toan_dien_28_11.md`, `docs/bao_cao_sua_not_5_nhom_vong3_29_11.md`)*:
     - Đưa bản báo cáo tổng kết đã đính chính đầy đủ 2 điểm ETag/Edge Cache (`functions/api/brand.ts:34` dùng `W/"brand-${buildTag}-${epoch}"` không dùng `caches.default`, `functions/api/sync-lite.ts:88-90` dùng `W/"sync-lite-${buildTag}-${currentEpoch}"` kèm khóa `?_epoch=<epoch>&_b=<buildTag>`) và phạm vi dọn local URI (chỉ 3 tệp trong repo `CHANGELOG.md`, `KNOWN_ISSUES.md`, `docs/bao_cao_tong_hop_sua_loi_nho_9837e04_28_11.md`; 6 báo cáo artifact ngoài repo) vào `docs/bao_cao_sua_5_nhom_toan_dien_28_11.md` (`13.034` B pure LF).
     - Commit báo cáo chi tiết Vòng 3 nguyên vẹn vào `docs/bao_cao_sua_not_5_nhom_vong3_29_11.md` (`9.858` B pure LF).
  2. *Nhóm 2 — Đổi tên ảnh Brand đúng kích thước thật `1024×576` (`docs/browser_evidence/bf678b3-admin-brand-identity-1024x576.png`, `docs/bao_cao_doi_ten_san_dong_bo_nhan_hieu_28_11.md`)*:
     - Dùng `git mv` đổi tên tệp ảnh (`237.908` B, kích thước PNG thật `1024×576`) từ `bf678b3-admin-brand-identity-1366x768.png` sang `bf678b3-admin-brand-identity-1024x576.png`, đồng thời sửa tham chiếu tại dòng `94` của `docs/bao_cao_doi_ten_san_dong_bo_nhan_hieu_28_11.md` (`0` chuỗi `1366x768` còn sót cho ảnh này).
- **Kiểm thử & Đo lường thực tế**:
  - `npm test` (`docs/test_full_check.log`, `9.343` B): **`354/354 PASS`**; `npm run check:i18n` (`docs/i18n_full_check.log`, `2.136` B): **`36/36 PASSED`**; `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **Pre `5/5` + Post `4/4 PASS`**.

### 501. Sửa Nốt Đợt 5 Nhóm — Vòng 3 (`0f83887`): Chặn Bookmark Gọi `/api/games` Ở `/seller`, Song Ngữ Hóa `FloatingAnnouncement.tsx`, Đính Chính 4 Điểm + Bằng Chứng E2E SePay `429` & Đưa Báo Cáo Brand Vào Repo (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Xử lý triệt để 5 nhóm từ kiểm chứng độc lập trên commit `0f83887` theo kế hoạch Vòng 3 đã được duyệt (`ke_hoach_sua_not_5_nhom_vong3_0f83887_29_11.md`), xoay vòng `#481` sang `docs/archive/CHANGELOG_ARCHIVE_2026.md` để duy trì đúng 20 mục hiện hành (`#482–#501`).
- **Giải pháp áp dụng (Solution)**:
  1. *Nhóm 1 — Guard effect bookmark & rà soát `App.tsx` (`src/App.tsx`, `scripts/tests/test_seller_portal_standalone.ts`)*:
     - Bổ sung `isSellerPortalPathname(window.location.pathname.toLowerCase())` ngay đầu `useEffect` `[bookmarks]` (`src/App.tsx:975-983`) để trên route `/seller` luôn `setBookmarkedGamesList([])` và không gọi `dataService.getBookmarkedGames(bookmarks)` → `/api/games?slugs=...` dù trình duyệt đã lưu bookmark. Khóa hồi quy tại `test_seller_portal_standalone.ts` (`40/40 PASS`).
  2. *Nhóm 2 — Đính chính 4 điểm & Bằng chứng E2E SePay `429` (`scripts/tests/e2e_wrangler_sepay_429.mjs`, `package.json`, `docs/e2e_wrangler_sepay_429.log`, `CHANGELOG.md`, báo cáo)*:
     - Thêm script chạy 1 lệnh `npm run test:e2e-wrangler-sepay` dựng `wrangler pages dev` + SQLite D1 cô lập kiểm chứng `401×10 -> 429 (Retry-After: 3600, RATE_LIMITED) -> rotate-key 200 -> 401/200` trên `dist/_worker.js`, lưu log thô tại `docs/e2e_wrangler_sepay_429.log` (`1.366` B).
     - Đính chính lại `#500` kiểu chính xác `StoreAuthResult.member?: { id: string; username?: string; email?: string; role?: string; }` (`store_api_service.ts:53-58` & `:547-552`) và dung lượng thuần LF của `docs/tsc_full_check.log` (`252.439` B).
  3. *Nhóm 3 — Ghi chú giới hạn thu hồi JWT (docs-only)*:
     - Bổ sung đúng 1 dòng ghi chú chuẩn xác dưới Nhóm 5 trong mục `#500` về giới hạn token stateless 30 ngày trừ tài khoản `BANNED`.
  4. *Nhóm 4 — Song ngữ hóa nhãn UI trong `src/components/FloatingAnnouncement.tsx` (`vi.json`, `en.json`, `scripts/check-hardcoded-i18n.cjs`)*:
     - Thêm 13 khóa đối xứng nhóm `floatingAnnouncement.*` trong `vi.json` & `en.json`, chuyển toàn bộ nhãn UI cố định & fallback (modal giữa, top/bottom bar, thẻ góc nổi, spotlight) sang `t(...)` và đăng ký `FloatingAnnouncement.tsx` vào `IN_SCOPE_UI_FILES` (`36/36 PASSED`, `0` chuỗi cứng ở cả mặc định lẫn `--all`); giữ nguyên 100% nội dung động đọc từ D1 `wcg_admin_content_v4`.
  5. *Nhóm 5 — Ảnh §3.4 & Báo cáo Brand trong Repo (`docs/browser_evidence/bf678b3-admin-brand-identity-1366x768.png`, `docs/bao_cao_doi_ten_san_dong_bo_nhan_hieu_28_11.md`)*:
     - Lưu ảnh `bf678b3-admin-brand-identity-1366x768.png` (`237.908` B) vào `docs/browser_evidence/` và commit báo cáo brand đã bỏ hoàn toàn đường dẫn `C:/` / local URI vào `docs/bao_cao_doi_ten_san_dong_bo_nhan_hieu_28_11.md` (`18.846` B, giữ nguyên toàn bộ số liệu và câu Nhóm 3b).
- **Kiểm thử & Đo lường thực tế**:
  - `npm test` (`docs/test_full_check.log`, `9.343` B): **`354/354 PASS`** trên toàn bộ 9 bộ (`test:seller-portal`: `40/40 PASS`).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.136` B): **`36/36 PASSED`** (`0` vi phạm); `--all` (`docs/check_hardcoded_i18n_all.log`, `488.899` B): `0` dòng lỗi trong `FloatingAnnouncement.tsx`.
  - `npm run test:e2e-wrangler` (`docs/e2e_wrangler_10_images.log`, `1.451` B): **`26/26 PASS`**; `npm run test:e2e-wrangler-sepay` (`docs/e2e_wrangler_sepay_429.log`, `1.366` B): **`22/22 PASS`**.
  - `tsc` (`docs/tsc_full_check.log`, `252.439` B pure LF): `homepage_exit=0` (`HOMEPAGE_TSC_OK`), `full_tsc_exit=2` (`1.652` tổng lỗi, `TS6133 = 455`).
  - `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): Pre `5/5` + Post `4/4 PASS`; `docs/rule10_scan.log` (`130` B): `TOTAL_VIOLATIONS=0`.

## [2026-11-28]

### 500. Khắc Phục Toàn Diện 5 Nhóm: Đính Chính Tài Liệu `0fe1469`, Rate Limit `429` SePay 1 Giờ, Dọn 3 Chuỗi Kế Thừa & Lỗi `tsc`, Bổ Sung 5 Tuyến PA1 Epoch, Tối Ưu Tải Lạnh `/seller#/affiliate` & Modal Xóa Webhook Song Ngữ (28/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Thực hiện trọn vẹn 5 nhóm theo kế hoạch đã duyệt (`ke_hoach_sua_5_nhom_toan_dien_28_11.md` kèm Đ1–Đ4), xoay vòng `#480` sang `docs/archive/CHANGELOG_ARCHIVE_2026.md` để duy trì đúng 20 mục hiện hành (`#481–#500`). Không đụng 8 tệp logo/favicon tĩnh và không sửa `functions/api/seller/webhooks/*`.
- **Giải pháp áp dụng (Solution)**:
  1. *Nhóm 1 — Đính chính báo cáo & bằng chứng (`CHANGELOG.md`, `PROJECT_MEMORY.md`, `docs/bao_cao_tong_hop_sua_loi_nho_9837e04_28_11.md`, `docs/browser_evidence/0fe1469-admin-sidebar-1366x768.png`)*:
     - Đính chính mục `#499` (`27/27` → `26/26 PASS`), SHA đầy đủ `0fe1469301e465521847475d438e77c8e7e6f147`, `Injected Build ID: 055cc0a` trong log build `0fe1469`, lưu ảnh sidebar Admin `1366×768` trong repo (`165.920` bytes), đính chính mục `#491` & `PROJECT_MEMORY.md:23` (`69` → `91` bảng tại `8130471`; `94` hiện tại gồm `sqlite_sequence` / `93` bảng thực), và áp dụng Option B cho báo cáo `9837e04` (`L50-57`/`L59-65` và `L416`).
  2. *Nhóm 2 — Option A Rate Limit SePay Webhook (`functions/services/d1_service.ts`, `functions/services/seller_sepay_service.ts`, `functions/api/webhooks/sepay/seller/[sellerId].ts`, `functions/api/seller/sepay/rotate-key.ts`, `scripts/tests/test_seller_direct_sepay.ts`)*:
     - Thêm Migration `0057_seller_sepay_webhook_window_v1` (`unauth_fail_window_started_at TEXT`), giới hạn cửa sổ trượt 1 giờ (`SEPAY_WEBHOOK_FAIL_LIMIT_1H = 10`, `3.600s`) trả `HTTP 429` kèm header `Retry-After` khi vượt ngưỡng sai auth, tự reset về `0` khi hết cửa sổ, xác thực thành công hoặc xoay khóa SePay (`rotate-key.ts`); nâng `test:seller-sepay` từ `28` lên **`30/30 PASS`**.
  3. *Nhóm 3 — Dọn D1 `wcg_admin_content_v4` & Sửa 3 Lỗi `tsc` (`functions/services/d1_service.ts`, `src/utils/imageCompressor.ts`, `functions/services/store_api_service.ts`, `functions/api/seller/subaccounts/index.ts`, `docs/tsc_full_check.log`)*:
     - Migration `0058_clean_legacy_content_and_auth_indexes_v1`: chuyển 3 chuỗi `CodeGame.Shop`/`Web Code Game` sang `Pine Universal Mall` theo Option 3a-A (bảo toàn `t.me/webcodegame_vn` và `hotro@webcodegame.vn`) và tạo index `idx_members_session_token`.
     - Thêm `originalSizeFormatted`/`compressedSizeFormatted` vào `CompressionResult` (`ImageUploadInput.tsx:152` hết `TS2339`); thêm `member?: { id: string; username?: string; email?: string; role?: string }` vào `StoreAuthResult` (`store_api_service.ts:53-58` & `:547-552`, `subaccounts/index.ts:106,158,159` hết `TS2551`); khôi phục block tóm tắt cuối `docs/tsc_full_check.log`.
  4. *Nhóm 4 — PA1 Catalog Epoch (`functions/services/cache_service.ts`, `scripts/tests/test_catalog_epoch_sync.ts`)*:
     - Bổ sung 5 tuyến ghi còn thiếu vào `shouldBumpCatalogEpoch`: `POST /api/seller`, `POST /api/seller/orders/:id/resolve-report`, `POST /api/admin/orders/:id/refund`, `DELETE /api/seller/codes/:id`, `DELETE /api/seller/affiliate/partners/:id`; nâng `test:sync-epoch` từ `85` lên **`93/93 PASS`**.
  5. *Nhóm 5 — Tăng Tốc `/seller#/affiliate` & Modal Xóa Webhook Song Ngữ (`d1_service.ts`, `auth_service.ts`, `store_api_service.ts`, `seller/index.ts`, `affiliate/requests.ts`, `App.tsx`, `dataService.ts`, `SellerPortalApp.tsx`, `SellerAffiliateManager.tsx`, `vi.json`, `en.json`)*:
     - Tối ưu D1 RTT không đụng `functions/api/seller/webhooks/*`: `ensureMarketplaceSchema` single-flight + 1-RTT `db.batch` + đánh dấu hoàn tất sau `ensureSchemaUpgrades`; `authenticateCaller` ưu tiên kiểm tra chữ ký HMAC-SHA256 trước; `verifyStoreApiAccess` gộp 3 `SELECT` qua `db.batch` (kèm chốt kiểm tra `Array.isArray(memEntry?.results)` tương thích mock SQLite); `GET /api/seller` và `requests.ts` song song hóa bằng `db.batch`/`Promise.all`.
     - `App.tsx` và `dataService.ts` (`syncWithCloudflareKV`) bỏ qua tải `/api/sync-lite` (`~260 KB`) và `queryGames` trên route `/seller` (trừ khi `forceFresh`); `SellerPortalApp.tsx` & `SellerAffiliateManager.tsx` dùng `prefetchSellerAffiliateData` chạy song song 4 endpoint Affiliate với `GET /api/seller`.
     - Thay `window.confirm` ở `handleDeleteWebhook` bằng modal xác nhận trong ứng dụng (`role="dialog"`, khóa nút khi đang xóa, hỗ trợ `Escape`), bổ sung đối xứng `sellerAffiliate.whDeleteModalTitle` ở `vi.json` & `en.json`.
     - Không có endpoint logout phía server; sau khi đăng xuất hoặc đổi mật khẩu, JWT đã ký hợp lệ vẫn xác thực được tối đa 30 ngày (chỉ tài khoản `BANNED` mới bị chặn ngay). Revoke thật đưa vào Backlog.
- **Kiểm thử & Đo lường thực tế**:
  - `npm test` (`docs/test_full_check.log`, `9.343` B): **`353/353 PASS`** trên toàn bộ 9 bộ (`12` icons + `10` products + `118` suppliers + `93` sync-epoch + `21` intershop + `30` seller-sepay + `39` seller-portal + `12` brand + `18` seller-10img).
  - `npm run test:e2e-wrangler` (`docs/e2e_wrangler_10_images.log`, `1.451` B): **`26/26 PASS`** trên Worker + SQLite D1 cô lập.
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.095` B): **`35/35 PASSED`** (`0` chuỗi cứng); `docs/rule10_scan.log` (`130` B): `TOTAL_VIOLATIONS=0`.
  - `tsc` (`docs/tsc_full_check.log`, `252.439` B pure LF): `tsconfig.homepage.json` `homepage_exit=0` (`HOMEPAGE_TSC_OK`); `tsconfig.json` `full_tsc_exit=2` tổng **`1.652` lỗi** (giảm `11` lỗi so với `1.663` ở `0fe1469`, `TS6133 = 455`).
  - `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): Pre `5/5` + Post `4/4 PASS` (`AdminApp 569.88 KB`, `_worker.js 7.05 MB`, `dist/ 69.36 MB`).
