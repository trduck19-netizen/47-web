# Báo Cáo Phát Hành Đợt 548 — Chuẩn Hóa Pháp Lý Bộ Công Thương, SSOT Pháp Nhân, 6 Trang Chính Sách Giao Dịch Độc Lập & Khiên Chống Logo Giả (05/12/2026)

- **Commit code triển khai**: `c4e6d01` (`25 files changed, 3028 insertions(+), 88 deletions(-)`)
- **Môi trường Production**:
  - Web Khách: `https://universal-mall-shop.pages.dev` (`X-Build-Id: c4e6d01`, preview `a30c96a2`)
  - Web Quản Trị: `https://admin-universal-mall.pages.dev` (`X-Build-Id: c4e6d01`, preview `c8419759`)
- **Ranh giới bảo toàn**: `0` chỉnh sửa `apps/scamer/**`, `0` migration D1 mới (`schema_migrations = 76`), cờ Peer Market Pilot giữ **TẮT** (`enabled=false`, `allow_create=false`), khóa D1 `key_system_master` không đụng chạm.

---

## 1. Tóm Tắt 4 Hạng Mục Đã Triển Khai

1. **Chống 404 trên Server & Tự Động Hóa Kiểm Tra Link (`functions/_worker.ts`, `src/App.tsx`, `UniversalMallView.tsx`, `scripts/verify-policy-links.mjs`)**:
   - Đăng ký 100% đường dẫn chính sách mới & alias VI/EN (có/không dấu `/`) trong `isDynamicShellPath`, SSR `<title>`/`<meta description>`/JSON-LD (`WebPage` + `BreadcrumbList`) và `sitemap.xml`.
   - Bổ sung lệnh `npm run verify:policy-links` xác minh đồng thời **36 đường dẫn** HTTP `200 OK`, `X-Build-Id`, `<title>`, `/sitemap.xml` và khiên chống logo BCT giả.
2. **Nguồn Chuẩn Duy Nhất Pháp Nhân Doanh Nghiệp — SSOT (`brand_service.ts`, `brandRuntime.ts`, `LegalEntityIdentityBlock.tsx`, `BrandIdentityModule.tsx`, `ContentCMSModule.tsx`)**:
   - Bổ sung 6 trường pháp nhân (`legalEntityName`, `taxCode`, `businessLicenseIssuer`, `businessLicenseDate`, `legalAddress`, `legalRepresentative`) mặc định `""` (tuyệt đối không bịa dữ liệu giả khi chưa đăng ký).
   - Render duy nhất qua `LegalEntityIdentityBlock` tại `MallFooter`, `LegalDocumentShell`, `SupportCenterView` và file tải HTML offline để khớp từng ký tự giữa Chân trang — 6 trang chính sách — hộp **Sao chép chuẩn Tờ khai `online.gov.vn`** trong `BrandIdentityModule`.
   - Loại bỏ 4 ô nhập pháp nhân trùng lặp trong `ContentCMSModule` Tab 7 và chuyển thành thẻ dẫn về `BrandIdentityModule` SSOT.
3. **6 Trang Chính Sách Giao Dịch Độc Lập (`commercePoliciesData.ts`, `CommercePolicyView.tsx`, `MallFooter.tsx`, `SupportCenterView.tsx`, `terms-config.ts`, `terms-acceptance.ts`)**:
   - Tái sử dụng trang #6 đã có (`SupportCenterView` tại `/ho-tro`, mở rộng alias `/ho-tro-truc-tuyen`, `/online-support` + khối SSOT + 5 liên kết nhanh).
   - Triển khai 5 trang độc lập mới trong 1 chunk lazy (`CommercePolicyView`, `59.58 kB`):
     - `/chinh-sach-gia` (`/pricing-policy`, `/en/*`)
     - `/chinh-sach-thanh-toan` (`/payment-policy`, `/en/*`)
     - `/chinh-sach-cung-cap-hoan-tien` (`/delivery-refund-policy`, `/en/*`)
     - `/chinh-sach-khieu-nai` (`/complaint-policy`, `/en/*`)
     - `/dieu-kien-han-che-cung-cap` (`/service-restrictions`, `/en/*`)
   - Bổ sung dải ngang `<nav aria-label="Chính sách giao dịch...">` chứa đủ 6 liên kết `<a href>` tại `MallFooter` (giữ nguyên bố cục 4 cột tinh gọn ở Tầng 1).
4. **Khiên Chống Logo Bộ Công Thương Giả Fail-Closed (`brand_service.ts`, `brandRuntime.ts`, `LegalEntityIdentityBlock.tsx`, `BrandIdentityModule.tsx`)**:
   - Mặc định `moitStatus: 'NONE'` (TẮT hoàn toàn, `0` huy hiệu giả trong kho mã và `public/`).
   - `shouldRenderMoitBadge()` chỉ cho hiển thị khi đủ 3 điều kiện đồng thời: trạng thái `NOTIFIED`/`REGISTERED`, link tra cứu hợp lệ thuộc tên miền `online.gov.vn` / `*.online.gov.vn`, và ảnh raster chính thức (chặn tuyệt đối `data:image/svg+xml`).

---

## 2. Bằng Chứng Kiểm Chứng Thực Tế (Trích Xuất Từ Log Thô)

| Hạng mục kiểm chứng | Nguồn log thô | Kết quả thực tế |
|---|---|---|
| Clean-worktree 7-Gate | [`docs/release_verification_summary.json`](release_verification_summary.json) | `sha=c4e6d01`, `dirtyFiles=0`, `cleanWorktree=true`, `7/7` PASS |
| TypeScript Pass 1 & 2 | [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_full_check.log`](tsc_full_check.log) | Pass 1 `exit=0`; Pass 2 `1,607` lỗi nền (`delta=-5` vs baseline `1,612`) |
| Bảo mật Rule 10 | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) | `TOTAL_VIOLATIONS=0` |
| Rào chắn i18n | [`docs/i18n_check.log`](i18n_check.log) | `62/62` tệp PASS, `0` chuỗi tiếng Việt ghi cứng |
| Lean Guard & Build | [`docs/build_success.log`](build_success.log), [`docs/lean_check.log`](lean_check.log) | `AdminApp 587.96 KB (< 600 KB)`, `_worker.js 6.60 MB (<= 10 MB)`, `dist/ 70.21 MB (<= 85 MB)` |
| Full Test Suite | [`docs/test_suite_full.log`](test_suite_full.log) | **`39/39` suites PASS** (`136` checkmarks passed, `0` failed, gồm `test:moit-policies` `7/7`) |
| Cart Risk Browser E2E | [`docs/cart_risk_browser.log`](cart_risk_browser.log) | `exit=0` |
| Deploy Production | [`docs/deploy_all_c4e6d01.log`](deploy_all_c4e6d01.log) | `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DEPLOY_SHOP_UPLOADED=107`, `DEPLOY_ADMIN_UPLOADED=107`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0` |
| Live Release Parity | [`docs/verify_pages_release_c4e6d01.log`](verify_pages_release_c4e6d01.log) | `PRODUCTION_VERIFY_EXIT=0`, `shop_health d1_ms: 5–7 ms`, `admin_health d1_ms: 7–9 ms` |
| Live 36-Link Anti-404 | [`docs/verify_policy_links_c4e6d01.log`](verify_policy_links_c4e6d01.log) | **`36/36` routes HTTP `200 OK`**, `/sitemap.xml` `14/14` URL chính sách, `moitStatus="NONE"`, `0` token BCT giả |
| Trình duyệt thật VI/EN | Phiên kiểm chứng `0793a7ee` (`1366×768` VI & `1280×720` EN) | **10/10 link chân trang bấm mở mượt (`0` 404, `0` console error, `0px` tràn ngang)**, SSOT khớp từng ký tự giữa Chân trang và mọi trang chính sách, `0` logo BCT giả, `0` rò rỉ tiếng Việt ở trang chính sách/chân trang EN |

---

## 3. Khôi Phục An Toàn (Nếu Cần)

- Hoàn tác không phá hủy lịch sử: `git revert c4e6d01` rồi chạy `npm run deploy:all`.
