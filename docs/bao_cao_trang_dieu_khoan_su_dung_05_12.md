# Báo Cáo Phát Hành Trang Điều Khoản Sử Dụng 22 Điều Song Ngữ VI/EN (05/12/2026)

- **Ngày phát hành**: `2026-12-05`
- **Commit code chính**: `b4aef6e` (`main`) — `15 files changed, 3111 insertions(+), 39 deletions(-)`
- **URL môi trường Production đã triển khai (`X-Build-Id: b4aef6e`)**:
  - **Trang Điều Khoản (Tiếng Việt)**: `https://universal-mall-shop.pages.dev/dieu-khoan` (alias `/terms`)
  - **Terms of Service (English)**: `https://universal-mall-shop.pages.dev/en/dieu-khoan` (alias `/en/terms`)
  - **Web Khách (`universal-mall-shop`)**: `https://universal-mall-shop.pages.dev` (deployment `https://ec0a448e.universal-mall-shop.pages.dev`)
  - **Web Quản trị (`admin-universal-mall`)**: `https://admin-universal-mall.pages.dev` (deployment `https://ff46cb33.admin-universal-mall.pages.dev`)
- **Nguyên tắc bảo toàn tuân thủ**:
  - `apps/scamer/**`: `0` chỉnh sửa.
  - `key_system_master`: không chạm / không xoay / không thu hồi.
  - Cờ thí điểm Mua bán trực tiếp 0 ₫ (`wcg_peer_market_config_v1`): giữ nguyên **TẮT** (`enabled: false`, `allow_create: false`).
  - Lược đồ D1: **không cần migration mới** (`schema_migrations total = 75`).

---

## 1. Những Gì Đã Xây Dựng

1. **Bộ dữ liệu 22 Điều song ngữ 1:1 (`src/data/termsOfServiceData.ts`)**:
   - Đầy đủ 22 Điều (`#legal-section-1` → `#legal-section-22`, giữ slug thân thiện `#san-pham-cam-ban` cho Điều 09) + 6 Lưu ý quan trọng + 6 FAQ đối xứng Tiếng Việt và Tiếng Anh, không còn các đoạn văn cũ lỗi thời.
   - Phản ánh chính xác 100% cơ chế thực tế của Universal Mall: Hàng số `AUTO_VAULT` AES-GCM (48h / 5%), Hàng vật lý `GHTK`/`GHN`/`Viettel Post` (168h / 2%), Khu vực Mua bán trực tiếp 0 ₫ (`non-custodial`), Ví Core 3 pha nguyên tử (ngưỡng duyệt rút 500 Core), Direct SePay/MoMo (0% phí sàn), Gói thu phí định kỳ/trả sau (`PREPAID_CYCLE`/`POSTPAID_DAILY`, Điểm Uy Tín `>= 60`), Voucher 2 tầng Shopee-Style, Hàng cấm viện dẫn BLHS 2015 (Điều 174, 175, 291) / Luật An ninh mạng 2018 / NĐ 13/2023 / Luật BVDLCN 2025, Điểm Uy Tín (70/75, 5 hạng) & Scam Risk (`SHA-256 + Pepper`, 4 mức `SAFE/CAUTION/HIGH/BLOCKED`), Khóa API AI (`600 req/phút`, tối đa `3` thiết bị, tắt quyền ví mặc định), Kho Game G1/G234.
   - Hỗ trợ xuất bản HTML tự chứa đọc offline (đã thoát HTML chống XSS).
2. **Giao diện 3 cột nạp lười chuẩn Modern Web (`src/components/legal/TermsOfServiceView.tsx`, `src/index.css`)**:
   - Nạp lười độc lập (`104.60 kB / gzip 36.15 kB`), không làm tăng dung lượng trang chủ (`UniversalMallView` giảm từ `461.36 kB` → `460.17 kB`).
   - Bố cục 3 cột tại `>= 1280px` (`260px | 1fr | 300px`), `0px` tràn ngang trên `1366×768` và `1280×720`.
   - Custom Heading Accordion với `hidden="until-found"` (gán qua `ref` tránh ép kiểu boolean của React 18) + listener `beforematch` + fallback Safari giúp `Ctrl+F` và deep-link tiểu khoản hoạt động đầy đủ; native `<details>` không lồng heading cho 6 FAQ; Mục lục Scrollspy (`scroll-target-group: auto` + `:is(:target-current, .target-current)` + `aria-current` + fallback `IntersectionObserver`).
   - Có ô lọc từ khóa tức thì, nút Mở rộng / Thu gọn tất cả (`aria-expanded`), sao chép deep-link từng điều & từng khoản, nút **In / Lưu PDF** (`@media print` A4 tự mở 22 điều) + **Tải bản HTML**, và hộp **Chấp nhận Điều khoản** cuối trang.
3. **Tích hợp Admin CMS, `AuthModal`, API Pháp lý & Edge SSR SEO**:
   - Nâng cấp Tab 7 Admin CMS (`src/admin/modules/ContentCMSModule.tsx`) cho phép chỉnh phiên bản, ngày hiệu lực, nhãn cập nhật VI/EN, đơn vị vận hành/pháp nhân, địa chỉ, email pháp lý, thông báo cập nhật ghim đầu trang và phụ lục bổ sung VI/EN, kèm nút mở xem trực tiếp VI/EN.
   - Nâng cấp `src/components/AuthModal.tsx`: biến dòng *"Điều khoản dịch vụ"* trong form đăng ký thành link thật mở tab mới (`/dieu-khoan` / `/en/dieu-khoan`).
   - Thêm 2 endpoint tinh gọn: `GET /api/legal/terms-config` (`Cache-Control: public, max-age=60, s-maxage=300, stale-while-revalidate=600`, không chạy migration) và `POST /api/legal/terms-acceptance` (xác thực `verifyMemberAuth`, chặn `401`/`413`, ghi `TERMS_ACCEPTED` vào `security_logs` dùng `crypto.getRandomValues`).
   - Nối SSR SEO song ngữ trong `functions/_worker.ts` (`<html lang>`, `<title>`, `canonical`, `hreflang` 2 chiều, `WebPage` + `BreadcrumbList` + `FAQPage` JSON-LD) và đưa `/dieu-khoan`, `/en/dieu-khoan`, `/bao-mat`, `/en/bao-mat` vào `sitemap.xml`.

---

## 2. Bằng Chứng Kiểm Chứng 7-Gate Trên Cây Sạch (`SHA=b4aef6e`)

Trích xuất nguyên văn từ [`docs/release_verification_summary.json`](release_verification_summary.json) (`timestamp: 2026-12-05T06:11:45.436Z`, `sha: b4aef6e`, `dirtyFiles: 0`, `cleanWorktree: true`):

| Cổng Kiểm Chứng | Tệp Log Thô | Kết Quả Thực Tế |
|---|---|---|
| `tsc` Pass 1 (`tsconfig.homepage.json`) | [`docs/tsc_check_success.log`](tsc_check_success.log) | `exitCode = 0` |
| `tsc` Pass 2 (full `tsconfig.json`) | [`docs/tsc_full_check.log`](tsc_full_check.log) | `totalErrors = 1608` (`deltaVsA3f59aa = -4`, `0` lỗi mới) |
| Rule 10 Security Scan | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) | `exitCode = 0` (`TOTAL_VIOLATIONS = 0`) |
| i18n Hardcoded String Guard | [`docs/i18n_check.log`](i18n_check.log) | `exitCode = 0` (`54/54` file giao diện cốt lõi PASS) |
| Lean Budget Guard | [`docs/lean_check.log`](lean_check.log) | `exitCode = 0` (`9/9 PASS`, `0` cảnh báo, `AdminApp = 587.96 KB`, `dist/_worker.js = 6.50 MB`, `dist/ = 69.87 MB`) |
| Full Automated Test Suite (`npm test`) | [`docs/test_suite_full.log`](test_suite_full.log) | `exitCode = 0` (**`36/36` suite PASS**, `checkmarksPassed = 106`, `checkmarksFailed = 0`, gồm `test:terms-page` **`7/7 PASS`**) |
| Cart Risk Chromium E2E | [`docs/cart_risk_browser.log`](cart_risk_browser.log) | `exitCode = 0` |

---

## 3. Bằng Chứng Triển Khai & Kiểm Chứng Live (`b4aef6e`)

- **Triển khai sạch (`docs/deploy_all_b4aef6e.log`)**: `DIRTY_BEFORE_DEPLOY = 0`, `DIRTY_WARNINGS = 0`, `DEPLOY_ALL_EXIT = 0`, `D1_MIGRATE_VERIFY_EXIT = 0` (`schema_migrations total = 75`).
- **Xác minh Release 2 miền (`docs/verify_pages_release_b4aef6e.log`)**: `PRODUCTION_VERIFY_EXIT = 0`, `EXPECTED_BUILD_ID = b4aef6e`, Shop D1 health `7–9 ms`, Admin D1 health `9–12 ms`.
- **Xác minh SSR, API & Sitemap live (`docs/live_verify_terms_b4aef6e.log`, `verifiedAtUtc: 2026-12-05T06:18:37.837Z`)**:
  - `GET /dieu-khoan`: `HTTP 200`, `build = b4aef6e`, `htmlLangVi = true`, `hasTitleVi = true`, `hasCanonicalVi = true`, `hasHreflangEn = true`, `hasFaqJsonLd = true`, `hasBreadcrumbJsonLd = true`.
  - `GET /en/dieu-khoan`: `HTTP 200`, `build = b4aef6e`, `htmlLangEn = true`, `hasTitleEn = true`, `hasCanonicalEn = true`, `hasHreflangVi = true`, `hasFaqJsonLd = true`.
  - Alias `/terms` & `/en/terms`: cả 2 trả `HTTP 200`.
  - `GET /api/legal/terms-config`: `HTTP 200`, `Cache-Control: public, max-age=60, s-maxage=300, stale-while-revalidate=600`, `version = "v2.0"`, `effectiveDate = "2026-12-05"`.
  - `POST /api/legal/terms-acceptance` (chưa đăng nhập): `HTTP 401`.
  - `GET /sitemap.xml`: chứa đủ 4 URL `/dieu-khoan`, `/en/dieu-khoan`, `/bao-mat`, `/en/bao-mat`.
  - `GET /api/peer-market/config`: bảo toàn `enabled = false`, `allow_create = false`.
- **Kiểm chứng trực quan trên trình duyệt thực (`https://universal-mall-shop.pages.dev`)**:
  - **Tiếng Việt (`/dieu-khoan` @ `1366×768`)**: `22/22` điều, `22/22` liên kết mục lục, `6` lưu ý, `6` FAQ `<details>`, `0 px` tràn ngang, `0` lỗi console; bấm `Mở rộng tất cả` mở đủ `22/22`, tìm `"168"` trả `Khớp 6/22 điều`, hộp chấp nhận bật nút khi tick và hiện huy hiệu `Đã xác nhận`; truy cập `#san-pham-cam-ban` tự bung Điều 09.
  - **Tiếng Anh (`/en/dieu-khoan` @ `1280×720`)**: tiêu đề `Terms of Service`, đủ `22` điều & mục lục & FAQ tiếng Anh, `0` chuỗi tiếng Việt rò rỉ trong `.terms-page-root`, `0 px` tràn ngang, `0` lỗi console; link trong tab Đăng ký của `AuthModal` trỏ chuẩn `href="/en/dieu-khoan"`.
- **Phạm vi đã kiểm chứng cục bộ nhưng chưa tạo tài khoản thật trên live (Rule 14)**:
  - Luồng `POST /api/legal/terms-acceptance` khi đã đăng nhập thành viên (ghi dòng `TERMS_ACCEPTED` vào `security_logs`) được xác minh đầy đủ qua test SQLite `T6` trong `test_terms_of_service_page.ts` (`PASS`); trên live đã xác nhận cổng chặn `401` cho caller không có phiên.

---

## 4. Cách Khôi Phục An Toàn Nếu Cần

- Đợt phát hành `b4aef6e` không thêm migration SQL D1 (`schema_migrations = 75`).
- Khôi phục nhanh về bản trước: `git revert b4aef6e && npm run deploy:all`.
