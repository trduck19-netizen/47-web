# Báo Cáo Đợt Phát Hành: Đồng Bộ Giao Diện Web Khách/Seller & Làm Mới Cổng Quản Trị (05/12/2026)

- **Ngày thực hiện:** 05/12/2026
- **Chuỗi Commit Mã Nguồn Đã Triển Khai:** `7bb7cff` → `6bc26b2` → **`e698a7a`** (trên nền `395e1d2`)
- **Môi trường Live Production:**
  - Web Khách (Storefront & Seller): `https://universal-mall-shop.pages.dev` (bản triển khai `https://4e935131.universal-mall-shop.pages.dev`, `X-Build-Id: e698a7a`)
  - Cổng Quản Trị (Admin Console): `https://admin-universal-mall.pages.dev` (bản triển khai `https://6d249bd9.admin-universal-mall.pages.dev`, `X-Build-Id: e698a7a`)
- **Ranh giới an toàn đã bảo toàn 100%:**
  - `0` tệp chỉnh sửa trong `apps/scamer/**`
  - `0` thay đổi schema/migration D1 (`79/79` giữ nguyên)
  - Không xoay khóa `key_system_master`, giữ nguyên 7 cờ tính năng hàng số & Peer Market Pilot ở trạng thái **TẮT** trên live
  - Ngân sách tinh gọn: `AdminApp` chunk `594.27 KB < 600 KB`, `dist/_worker.js` `6.92 MB <= 10 MB`, `dist/` `70.58 MB <= 85 MB`

---

## 1. Tổng Hợp Hạng Mục Đã Triển Khai

### A. Đồng Bộ Giao Diện Web Khách & Seller (`A1–A8`)
1. **A1 — Lõi `<dialog>` Top Layer, Toast Popover & Điều phối lớp:**
   - Tạo [`src/components/ui/AccessibleModalShell.tsx`](../src/components/ui/AccessibleModalShell.tsx) sử dụng native `<dialog>` + `showModal()`, khóa cuộn nền chuẩn CSS (`dialog:modal { overscroll-behavior: contain; }` trong [`src/index.css`](../src/index.css)), fallback light-dismiss bằng `getBoundingClientRect()` cho Safari, đóng `Escape` từng lớp, và trả focus về nút kích hoạt.
   - Chuyển 6 modal/drawer trọng yếu lên `AccessibleModalShell`: `ProductDetailModal`, `CartDrawerModal`, `AuthModal`, `ProductCheckoutModal` (gồm cả hộp xác nhận chênh lệch giá lồng nhau), `WishlistDrawerModal`, `MallGuaranteeModal`; điều phối đóng chéo trong [`src/App.tsx`](../src/App.tsx).
   - Nâng [`src/components/Toast.tsx`](../src/components/Toast.tsx) lên Popover API (`popover="manual"`) tự tái nổi phía trên `<dialog>` Top Layer; tự ẩn `MarketingNotificationToast` & `FloatingAnnouncement` khi modal đang mở.
2. **A2 — Trải nghiệm `ProductDetailModal` Di Động (`390×844`):**
   - Đảo khối tóm tắt mua hàng (giá, tồn kho, tốc độ giao, bảo chứng, chọn gói, số lượng) lên đầu trên màn hình `< lg` (`order-1 lg:order-2`) trước thư viện ảnh.
   - Ghim thanh CTA đáy `[data-testid="mobile-sticky-cta-bar"]` hỗ trợ `env(safe-area-inset-bottom)` và `scroll-padding-bottom`, đồng bộ hành động mua/đăng nhập/cuộn cảnh báo rủi ro.
3. **A3 — Nguồn Sự Thật Duy Nhất (SSOT) Giao Hàng & Bảo Chứng `48H–168H`:**
   - Tạo [`src/utils/fulfillmentAndEscrowPolicy.ts`](../src/utils/fulfillmentAndEscrowPolicy.ts) tách bạch: (1) tốc độ giao (`AUTO_VAULT` / `MANUAL_ON_DEMAND` / `SUPPLIER_API` / `PHYSICAL_COURIER`), (2) thời hạn/bảo hành gói, và (3) khung giữ tiền Ví Core (`48h` hàng số / `168h` hàng vật lý, `0₫` với Direct SePay/MoMo/Peer).
   - Loại bỏ hoàn toàn mâu thuẫn `"Standard processing"` bên dưới `"Instant (automated)"` trong `ProductDetailModal.tsx`, đồng bộ Hero Banner + thẻ phụ `48H–168H` trong `UniversalMallView.tsx`, `vi.json`, `en.json`.
4. **A4 — Kiểm Toán Sản Phẩm Test Công Khai & Chống Rò Rỉ Cache Cũ:**
   - Tạo [`scripts/audit-public-test-artifacts.mjs`](../scripts/audit-public-test-artifacts.mjs) kiểm tra chỉ đọc 5 endpoint công khai (`/api/sync-lite`, `/api/products`, `/api/search?q=Test`, `/api/search?q=Gói`, `/api/sponsored/active`) — xác nhận **`0` sản phẩm test công khai** (chỉ còn 2 gói thật `anhlinh`).
   - Bổ sung kiểm soát phiên bản cache `pine_catalog_epoch_v1` trong [`src/services/dataService.ts`](../src/services/dataService.ts).
5. **A5 — Song Ngữ Danh Mục `/en/store` & Popup Chào Mừng:**
   - Tạo [`src/utils/storeCategoryLocalization.ts`](../src/utils/storeCategoryLocalization.ts) ánh xạ 100% ID danh mục sang tiếng Anh sạch và gộp mục trùng `other` ("Hàng Số") vào `digital` ("Digital Goods") → còn duy nhất 1 thẻ `"Digital Goods"`, `0` nhãn tiếng Việt lọt sang `/en/store`.
   - Mở rộng [`src/types/floatingNotification.ts`](../src/types/floatingNotification.ts), [`src/components/FloatingAnnouncement.tsx`](../src/components/FloatingAnnouncement.tsx), và [`src/admin/modules/FloatingNotificationModule.tsx`](../src/admin/modules/FloatingNotificationModule.tsx) hỗ trợ đầy đủ `title_en`/`message_en`/`ctaText_en`/`secondaryButtonText_en`, tự dịch mẫu chào mừng mặc định, và gắn `lang="vi"` cho thông báo tùy biến chưa có bản dịch EN.
6. **A6 — Thống Nhất Thẻ Sản Phẩm Trên Toàn Sàn:**
   - Tạo [`src/utils/productCardPresenter.ts`](../src/utils/productCardPresenter.ts) thống nhất huy hiệu tin cậy (`Mall` / `Verified`), nhãn giao hàng, định dạng tiền tệ và nhãn CTA trung thực xuyên suốt Trang chủ, Flash Sale, Store Grid/List và `ProductCard.tsx`.
7. **A7 & A8 — Vùng Chạm Di Động, Đăng Nhập Admin & Gỡ FOMO Toast Khỏi Admin:**
   - Nâng nút Tìm kiếm / Yêu thích / Giỏ hàng trên header di động lên `44×44px` có `aria-label` VI/EN.
   - Mở rộng nút ẩn/hiện mật khẩu tại [`src/admin/components/AdminLoginGuard.tsx`](../src/admin/components/AdminLoginGuard.tsx) lên `40×40px` (`touch-target-44`) kèm `aria-pressed` & `<label htmlFor>`.
   - Gỡ hoàn toàn import và render `MarketingNotificationToast` khỏi [`src/admin/AdminApp.tsx`](../src/admin/AdminApp.tsx).

### B. Làm Mới Giao Diện Cổng Quản Trị (`B1–B6`)
1. **B1 — Vỏ Admin (`AdminTopbar.tsx`, `AdminSidebar.tsx`):** Ưu tiên độ rộng tiêu đề (`flex-1 min-w-0`), gom công cụ phụ (Tạo nhanh, Đồng bộ D1, Trang khách, PSEUDO) vào menu `"Thêm ⋯ / More ⋯"`; thêm `aria-current="page"` & tự cuộn mục active trên Sidebar.
2. **B2 — Hộp Thoại Dùng Chung & Tính Năng Hàng Số (`FormModal.tsx`, `ConfirmModal.tsx`, `DigitalFeaturesModule.tsx`):** Nâng `FormModal` & `ConfirmModal` lên `AccessibleModalShell` (mặc định `autoFocus` nút Hủy với `danger`/`warning`); chuyển cả 3 modal của `DigitalFeaturesModule` sang `FormModal`, mở rộng vùng bấm `role="switch"` lên `48×36px` kèm `aria-describedby` giải thích khóa GĐ2, bổ sung banner lỗi kèm nút tải lại.
3. **B3 — Dashboard & Nhật Ký (`StatCard.tsx`, `DashboardModule.tsx`, `MultiLineAnalyticsChart.tsx`, `RecentBalanceChangesWidget.tsx`):** KPI đồng đều chiều cao (`h-full`), chế độ `compact`, xóa `'so với hôm qua'` ghi cứng; tách bạch VNĐ doanh thu đơn và Core nạp ví; gộp tiêu đề ngày trên danh sách biến động số dư tránh lặp ngày từng dòng.
4. **B4 — Đơn Hàng, Kho Mã & Duyệt Sản Phẩm (`ordersSyncFormat.ts`, `OrdersModule.tsx`, `DataTable.tsx`, `StatusBadge.tsx`, `CodeInventoryModule.tsx`, `SellerModerationModule.tsx`):** Thay mã kỹ thuật `COMPLETE_EMPTY` bằng nhãn vận hành VI/EN; thu gọn 3 KPI đơn hàng (`StatCard compact`) và chuyển bộ lọc phụ sang panel `"Bộ lọc nâng cao / Advanced Filters"` có badge đếm; đưa modal cấu hình API vận chuyển lên `FormModal`; căn phải số tiền/tồn kho `tabular-nums` và thống nhất `StatusBadge`.
5. **B5 — Tách Lazy Cấu Hình Sàn TMĐT 4 Nhóm (`SellerMarketplaceConfigPanel.tsx`):** Tách tab `config` thành chunk lazy `React.lazy`, chia 4 nhóm điều hướng bàn phím (`role="tablist"`), gắn đơn vị cạnh ô nhập (`Core`, `VNĐ`, `giờ`, `SP`, `%`), đếm số thay đổi chưa lưu theo từng nhóm, giữ nguyên giá trị chưa lưu khi chuyển tab, validation tự focus ô lỗi đầu tiên, thanh lưu dính duy nhất kèm nút Hoàn tác, hỗ trợ đủ Light Mode & Dark Mode chuẩn Admin.

---

## 2. Kết Quả Kiểm Định Tự Động & Đo Lường Thực Tế (`e698a7a`)

| Cổng / Hạng Mục | Kết Quả | Số Liệu Thực Tế Từ Log Thô | Tệp Log Bằng Chứng |
|---|---|---|---|
| **1. `tsc` Pass 1 (`tsconfig.homepage.json`)** | PASS | Exit code `0`, `DIRTY_FILES=0` | [`docs/tsc_check_success.log`](tsc_check_success.log) |
| **2. `tsc` Pass 2 (Full Repo)** | PASS | `1,601` lỗi vs mốc `1,612` (**giảm `-11` lỗi**), `ts7016=0`, `ts2339CodeInv=0` | [`docs/tsc_full_check.log`](tsc_full_check.log) |
| **3. Rule 10 Secrets Scan** | PASS | `TOTAL_VIOLATIONS=0`, `DIRTY_FILES=0` | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| **4. i18n Hardcoded Scanner** | PASS | `73/73` tệp sạch `0` chuỗi tiếng Việt cứng | [`docs/i18n_check.log`](i18n_check.log) |
| **5. Lean Guard & Build** | PASS | `AdminApp 594.27 KB < 600 KB`, `_worker.js 6.92 MB`, `dist/ 70.58 MB`, `0` warnings | [`docs/lean_check.log`](lean_check.log), [`docs/deploy_all_e698a7a.log`](deploy_all_e698a7a.log) |
| **6. Full Test Suite (`npm test`)** | PASS | **`43/43` suite PASS (`166` checkmarks passed, `0` failed)**, gồm `test:ui-sync-admin` `8/8` | [`docs/test_suite_full.log`](test_suite_full.log) |
| **7. Cart Risk Browser (Chromium)** | PASS | PASS `vi` + PASS `en` trên native `<dialog>` Top Layer | [`docs/cart_risk_browser.log`](cart_risk_browser.log) |
| **8. Deploy Cloudflare Pages (`deploy:all`)** | PASS | `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, Shop `102` tệp (`4e935131`), Admin `102` tệp (`6d249bd9`), `DIRTY_POST=0` | [`docs/deploy_all_e698a7a.log`](deploy_all_e698a7a.log) |
| **9. Live Release Parity & Health** | PASS | `X-Build-Id=e698a7a` cả 2 miền; D1 `shop 7–8 ms`, `admin 4–6 ms`; Queue `/health` `200` | [`docs/verify_pages_release_e698a7a.log`](verify_pages_release_e698a7a.log) |
| **10. 36 Route Chính Sách & MOIT Guard** | PASS | `36/36` HTTP `200 OK`, `14/14` sitemap URLs, `0` huy hiệu BCT giả | [`docs/verify_policy_links_e698a7a.log`](verify_policy_links_e698a7a.log) |
| **11. Kiểm Toán Sản Phẩm Test Công Khai** | PASS | `0` sản phẩm test trên 5 endpoint công khai (`2` gói thật `anhlinh`) | [`docs/audit_public_test_artifacts_e698a7a.log`](audit_public_test_artifacts_e698a7a.log) |
| **12. Chrome CDP Trực Quan & Tương Tác** | PASS | `0` console errors, `0px` tràn ngang mọi viewport (`390×844`, `1280×720`, `1366×768`) | [`docs/visual_cdp_verify_e698a7a.log`](visual_cdp_verify_e698a7a.log) |

### Bảng So Sánh Đo Đạc Trước → Sau (Chrome CDP Thực Tế)
| Chỉ Số UI/UX | Trước | Sau (`e698a7a`) |
|---|---|---|
| Mobile Header Touch Targets (`390×844`) | Search `28px`, Cart/Wishlist `36px` | **Search `44×44px`, Wishlist `44×44px`, Cart `44×44px`** |
| Mobile `ProductDetailModal` CTA (`390×844`) | Bị đẩy dưới 3–4 màn cuộn, header đè | **Native `<dialog>` Top Layer (`top=0`), thanh CTA ghim đáy `97px` (`747→844px`)** |
| `/en/store` danh mục tiếng Việt / trùng `"Digital Goods"` | Lọt nhãn VI + 2 thẻ `"Digital Goods"` | **`0` nhãn VI, đúng `1` `"Digital Goods"`** |
| Admin Login (`1280×720`) | FOMO toast xuất hiện, mắt mật khẩu `16×16px` | **`0` FOMO toast, mắt mật khẩu `40×40px` + `aria-pressed`** |
| Admin Topbar độ rộng tiêu đề (`1280×720`, mở sidebar) | `213px` (bị cắt chữ) | **`567px` (hiển thị trọn tiêu đề)** |
| Admin Orders vị trí đầu bảng `<thead>` (`1280×720`) | `y = 441px`, lộ `COMPLETE_EMPTY` | **`y = 281px` (`< 320px`), `0` `COMPLETE_EMPTY`** |
| Admin Digital Features Switch & Modal Focus | `fixed inset-0`, chưa trả focus | **Switch `48×36px`, `<dialog>` trả focus về đúng nút `Chi tiết` khi bấm `Escape`** |
| Admin Platform Config (`1280×720` Light Mode) | 1 form dài, nền tối lệch Light Mode | **4 nhóm `role="tablist"`, Light/Dark chuẩn, giữ thay đổi chưa lưu giữa các tab** |
