# Báo Cáo Đợt Phát Hành #549 — Hệ Thống Vị Trí Tài Trợ Tự Phục Vụ & Đấu Giá Theo Ngày (05/12/2026)

- **Ngày phát hành**: `05/12/2026`
- **Commit mã nguồn đã triển khai live**: `3aa639a` (chuỗi 3 commit: `d732a04` → `aa249b4` → `3aa639a`)
- **Môi trường đã cập nhật**:
  - **Web Khách (Storefront + Cổng Đối Tác Ngoài + Cổng Người Bán)**: https://universal-mall-shop.pages.dev (deployment `https://6bc1b685.universal-mall-shop.pages.dev`, `X-Build-Id: 3aa639a`)
  - **Cổng Đối Tác Ngoài VI / EN**: https://universal-mall-shop.pages.dev/quang-cao và https://universal-mall-shop.pages.dev/en/ads
  - **Cổng Người Bán Tab Tài Trợ**: https://universal-mall-shop.pages.dev/seller#/sponsored và https://universal-mall-shop.pages.dev/en/seller#/sponsored
  - **Web Quản Trị (Admin Console)**: https://admin-universal-mall.pages.dev/#/sponsored-slots (deployment `https://70e52d17.admin-universal-mall.pages.dev`, `X-Build-Id: 3aa639a`)
- **Ranh giới bảo vệ tuyệt đối**: `0` thay đổi trong `apps/scamer/**`, giữ nguyên cờ Peer Market Pilot = TẮT (`enabled: false, allow_create: false`), không đụng khóa `key_system_master`.

---

## 1. Tóm Tắt 8 Quyết Định Kiến Trúc Đã Triển Khai Đầy Đủ (Giai Đoạn 1 + 2 + 3)

1. **3 Khu Vực Hiển Thị (Không bán Hero Banner)**:
   - `FLASH_SALE_TOP`: tối đa `4` slot ghim đầu dải Flash Sale Trang chủ (`60.000 Core/ngày`, sàn đấu giá `50.000 Core`).
   - `CATEGORY_SEARCH_TOP`: tối đa `4` slot ghim đầu Kệ Ngành Hàng & Tìm Kiếm (`45.000 Core/ngày`, sàn đấu giá `35.000 Core`).
   - `FEATURED_STORES_STRIP`: tối đa `6` thẻ ngang **"Gian Hàng & Đối Tác Nổi Bật"** (`50.000 Core/ngày`, sàn đấu giá `40.000 Core`), đã đăng ký trong `HOMEPAGE_SECTIONS_REGISTRY` để bật/tắt & sắp xếp vị trí trong Admin.
2. **Định Giá Lai (Hybrid Pricing)**:
   - **Gói Cố Định**: `1 / 3 / 7 / 30` ngày giảm `0% / 5% / 12% / 25%` + áp dụng **Voucher Quảng Cáo** (`sponsored_ad_vouchers`).
   - **Đấu Giá Theo Ngày**: Đấu giá Core/ngày, giá cao xếp trước, Top `N` thắng slot.
3. **Thanh Toán 2 Ví Nguyên Tử & Tự Gia Hạn**:
   - Hỗ trợ **Ví Core Cá Nhân** (`members.balance`) và **Số Dư Doanh Thu Khả Dụng Gian Hàng** (`sellers.available_balance_core`, điều khiển bởi công tắc Admin `allow_seller_revenue_wallet`), ghi sổ cái `seller_ledger` loại `'FEE'`/`'ADJUST'` giữ sai số đối soát `0.00` + tùy chọn **Tự gia hạn**.
4. **2 Nhóm Nhà Quảng Cáo Độc Lập**:
   - **Gian hàng nội bộ**: Tự đặt mua/đấu giá tại `/seller#/sponsored` (`/en/seller#/sponsored`).
   - **Đối tác ngoài**: Tự đặt mua/đấu giá tại `/quang-cao` (`/en/ads`) bằng tài khoản thành viên + Ví Core, không cần mở gian hàng, có trình nén ảnh WebP `<= 150 KB` phía trình duyệt và xem trước thẻ trực tiếp.
5. **Chốt Đấu Giá Tự Động & Hoàn Tiền 100% Miễn Phí**:
   - Tạm giữ Escrow Core khi đặt giá (chỉ trừ phần chênh lệch khi nâng giá) → Cron `/api/cron/billing-sweep` (hoặc nút chốt thủ công Admin) tự xếp hạng Top `N` thắng (hòa xét người đặt sớm hơn) và hoàn **100% Core miễn phí tức thì** về đúng ví gốc cho mọi người thua.
6. **An Toàn Tuyệt Đối Cho Web Ngoài**:
   - Công tắc Admin chọn chế độ kiểm duyệt (`HYBRID` / `AI_AUTO` `>= 90` điểm / `MANUAL_ONLY`) riêng cho nội bộ & đối tác ngoài; bộ lọc URL bắt buộc `https://`, chặn rút gọn link (`bit.ly`, `tinyurl.com`, ...) và IP nội bộ/SSRF (`127.0.0.1`, `192.168.x.x`, `localhost`); thẻ gắn nhãn minh bạch **`Tài trợ • Web ngoài ↗`** và hộp thoại native `<dialog>` cảnh báo **không thuộc Bảo chứng 168 giờ** trước khi mở `target="_blank" rel="noopener noreferrer nofollow sponsored"`.
7. **Điều Kiện, Chống Độc Quyền, Tự Tạm Dừng Hết Hàng & Xử Lý Vi Phạm**:
   - Shop nội bộ bắt buộc tầng rủi ro `SAFE` & Uy tín `>= 60` (tùy chỉnh + công tắc `allow_trial_sellers`); giới hạn tối đa `2` slot/nhà quảng cáo/khu vực; tự động tạm dừng (`PAUSED_OOS`) & ẩn tức thì khi sản phẩm hết hàng (tính chuẩn tồn kho thực `seller_codes` cho hàng số `AUTO_VAULT` và `stock_quantity` cho hàng vật lý) và tự khôi phục khi nạp lại hàng; vi phạm / khóa shop / rủi ro `HIGH`–`BLOCKED` bị gỡ trong `0s` hoàn `0đ` (`FORFEITED_VIOLATION`); hủy vận hành từ Admin hoàn tỷ lệ thời gian còn lại (`CANCELLED_REFUNDED`).
8. **Tăng Trưởng & Đo Lường ROAS**:
   - Admin có nút **Tặng Slot 0đ** 2 cú nhấp (`ADMIN_GRANT`) + quản lý Voucher Quảng Cáo; chống spam F5 `30` phút cho lượt hiển thị & lượt bấm (`sponsored_click_dedup_logs`); gắn attribution đơn hàng & doanh thu vào chiến dịch.

---

## 2. Bằng Chứng Kiểm Chứng Tự Động (Trích Trực Tiếp Từ Log Thô Trên Clean Worktree `3aa639a`)

| Cổng Kiểm Chứng | Kết Quả Thực Tế | Tệp Log Thô Trong Repo |
| --- | --- | --- |
| Clean Worktree & Git Status | `dirtyFiles=0` ở đầu phiên (`cleanWorktree=true`, `SHA=3aa639a`). *Đính chính hậu kiểm §3 #5*: tại `3aa639a`, cổng 6/7 & 7/7 ghi `DIRTY_FILES=1` do `e2e_wrangler_trust_visual.mjs` ghi `docs/trust_visual_check.log` vào temp worktree — đã vá triệt để ở Đợt #550 (`fb59add`, đạt `DIRTY_FILES=0` xuyên suốt 7/7 cổng). | `docs/release_verification_summary.json` |
| TypeScript Pass 1 (`tsconfig.homepage.json`) | `exitCode=0` (`0` lỗi) | `docs/tsc_check_success.log` |
| TypeScript Pass 2 (`tsconfig.json`) | `1,610` lỗi vs mốc `1,612` (`delta=-2`, `0` lỗi ở tệp Sponsored) | `docs/tsc_full_check.log` |
| Rule 10 Security Scan | `exitCode=0`, `TOTAL_VIOLATIONS=0` | `docs/rule10_secrets_check.log` |
| i18n Hardcoded Guard (`check:i18n`) | `exitCode=0`, **`68/68` tệp PASS** (`0` chuỗi cứng) | `docs/i18n_check.log` |
| Lean Architecture Guard (`check:lean`) | `exitCode=0`, **`9/9 PASS`**, `0` cảnh báo (`AdminApp 588.99 KB < 600 KB`, `dist/_worker.js 6.71 MB <= 10 MB`, `dist/ 70.43 MB <= 85 MB`) | `docs/deploy_all_3aa639a.log` |
| Full Regression Suite (`npm test`) | `exitCode=0`, **`40/40` suite PASS** (`146` checkmarks passed, `0` failed; gồm `test:sponsored-slots` `10/10 PASS`, `test:seller-portal` `47/47 PASS`) | `docs/test_suite_full.log` (rolling) |
| Cart Risk Browser Smoke | `exitCode=0` | `docs/cart_risk_browser.log` (rolling) |
| Remote D1 Migration `0077` & Deploy All | `schema_migrations total=77`, `has_0077=true`, `sponsored_tables=6/6`, `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`. *Giải thích §5.6*: `DEPLOY_SHOP_UPLOADED=0`/`DEPLOY_ADMIN_UPLOADED=0` trên `3aa639a` là do toàn bộ **`109` tệp frontend mới** (nâng tổng lên `2561` tệp) đã được tải lên 8 phút trước ở commit `aa249b4` (`docs/deploy_all_aa249b4.log`, deployments `7301c87c` / `f8d33e45`), còn `3aa639a` chỉ sửa 3 tệp backend Worker `.ts` + 1 tệp test nên Wrangler chỉ biên dịch & triển khai `_worker.js` mới (`6bc1b685` / `70e52d17`). *Ghi chú minh bạch §6*: `GEMINI_API_KEY` hiện chưa cấu hình trên Cloudflare Pages nên lớp AI kiểm duyệt mặc định dùng các lớp xác định (allowlist + rule engine + scam DB). | `docs/deploy_all_aa249b4.log`, `docs/deploy_all_3aa639a.log` |
| Production Health & Policy Links Audit | `PRODUCTION_VERIFY_EXIT=0` (D1 Shop `7–10 ms`, Admin `7–8 ms`); **`36/36` route chính sách HTTP `200 OK`** (`X-Build-Id=3aa639a`); `/sitemap.xml` có `/quang-cao` & `/en/ads` | `docs/prod_verify_3aa639a.log`, `docs/policy_links_verify_3aa639a.log` |

---

## 3. Kiểm Chứng Trực Quan Trình Duyệt Thật & Dọn Sạch Rule 7

- **Dữ liệu kiểm thử tạm thời (`__TEST_VERIFY__`)**: Đã mở tạm 4 chiến dịch gắn tiền tố `__TEST_VERIFY__` (`sp_test_verify_z1` ở `FLASH_SALE_TOP`, `sp_test_verify_z2` ở `CATEGORY_SEARCH_TOP`, `sp_test_verify_z3_shop` & `sp_test_verify_z3_ext` ở `FEATURED_STORES_STRIP`) dùng 2 sản phẩm số `AUTO_VAULT` thật trên D1 (`stock_quantity=0`, tồn kho `seller_codes` thật `2` & `1`).
- **Kết quả kiểm tra trực quan Chromium trên `https://universal-mall-shop.pages.dev`**:
  1. **Trang chủ VI (`1366×768`)**: Hiển thị đủ cả 3 khu vực tài trợ, đúng nhãn `Tài trợ` và `Tài trợ • Web ngoài ↗`; bấm thẻ đối tác ngoài mở đúng native `<dialog data-sponsored-leave-dialog="true">` (`open=""`, `role=null`, `aria-modal=null`, cảnh báo Bảo chứng 168 giờ, `rel="noopener noreferrer nofollow sponsored"`), bấm **"Quay lại Sàn"** đóng sạch; tràn ngang `0px`, `0` lỗi console/page.
  2. **Trang `/quang-cao` VI (`1366×768`)**: Mở được từ liên kết chân trang **"Quảng cáo & Đặt Slot Top"**, hiển thị đủ 3 thẻ khu vực & slot trống (`3/4`, `3/4`, `4/6`), bộ tạo thẻ + xem trước trực tiếp; bấm **"Thử hộp thoại cảnh báo rời sàn"** mở và đóng `<dialog>` chính xác; tràn ngang `0px`, `0` lỗi console/page.
  3. **Trang chủ EN (`/en/`, `1280×720`)**: Đúng nhãn `Sponsored`, `Sponsored • External Site ↗`, tiêu đề `Featured Stores & Partners`, `0` chuỗi tiếng Việt sót trong thành phần tài trợ, tràn ngang `0px`.
  4. **Trang `/en/ads` EN (`1280×720`)**: Toàn bộ tiêu đề, 3 khu vực (`Homepage Flash Sale Top`, `Category Shelf & Search Top`, `Featured Stores & Partners Strip`), trình tạo thẻ & xem trước hiển thị chuẩn tiếng Anh, `0px` tràn ngang, `0` lỗi console/page.
- **Đối soát dọn sạch Rule 7 sau khi chụp kiểm chứng**:
  - Đã xóa sạch `4` bản ghi `sponsored_campaigns` và `5` bản ghi `sponsored_click_dedup_logs` mang tiền tố `sp_test_verify_%` trên remote D1.
  - Xác nhận trực tiếp: `residual_test_campaigns = 0`, `residual_test_logs = 0`, và `GET https://universal-mall-shop.pages.dev/api/sponsored/active` trả `{"success":true,"enabled":true,"zones":{"FLASH_SALE_TOP":[],"CATEGORY_SEARCH_TOP":[],"FEATURED_STORES_STRIP":[]}}`.

---

## 4. Quy Trình Khôi Phục An Toàn (Rollback)
- Khôi phục không phá hủy lịch sử:
  ```bash
  git revert 3aa639a aa249b4 d732a04 --no-edit
  npm run deploy:all
  ```
- Hoặc tắt khẩn cấp toàn bộ tính năng mà không cần rollback code: vào **Admin → Vị Trí Tài Trợ (`/#/sponsored-slots`) → Tắt công tắc hệ thống** (`PUT /api/admin/sponsored/config` với `{"enabled": false}`).
