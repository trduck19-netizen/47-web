# Báo Cáo Phát Hành: Nâng Cấp API Quản Trị Cho AI Ngoài (`OpenAPI 3.1`), Tinh Gọn Giao Diện Mới Cập Nhật & Cào Vét Cạn Đa Nguồn Có Trích Dẫn Cho **Scamer** (04/12/2026)

## 1. Tổng Quan Kết Quả Thực Tế Trên Production
- **Trang Khách (VI & EN)**: https://scamer.pages.dev/ & https://scamer.pages.dev/en/
- **Cổng Quản Trị (Rule 9 Single-Screen)**: https://admin-scamer.pages.dev/
- **Đặc Tả OpenAPI 3.1.0 Cho AI Ngoài**: https://scamer.pages.dev/api/v1/openapi.json
- **Tài Liệu Prompt Vận Hành AI Agent**: https://scamer.pages.dev/api/v1/ai-prompt.txt?lang=vi
- **Dữ liệu thực tế đang lưu trữ trên D1 `scamer-db`**:
  - **`1.130` hồ sơ tố cáo công khai (`APPROVED`)** + **`1` hồ sơ chờ xác minh (`PENDING`)**:
    - `admin.vn`: **`1.124` hồ sơ** (đã quét đủ `97/97` trang công khai `/scams`, kèm link bài gốc `https://admin.vn/scams/*.html`).
    - `checkscam.com.vn`: **`6` hồ sơ đã kiểm duyệt** + **`10` gợi ý che sao (`scamer_masked_hints`)** + **`1` hồ sơ `SOURCE_UNVERIFIED`**.
  - **`2.496` tài khoản / định danh khử trùng lặp** (STK 76 ngân hàng NAPAS, SĐT, Website, Facebook, Zalo, Telegram, Ví Crypto...).
  - **`18` bài cảnh báo / cẩm nang đã xuất bản** kèm đường dẫn trích dẫn nguồn gốc (`source_url` từ `admin.vn`, `checkscam.com.vn`, `adminvietnam.vn`); `0` bài mẫu tĩnh không trích dẫn.
  - **`1` GDV đối chiếu nguồn ngoài (`AVN-1000`)** từ `adminvietnam.vn`.
  - **`0` tài khoản test / dữ liệu mẫu giả** trên cả CSDL lẫn giao diện công khai.

## 2. Chi Tiết Các Tệp Đã Tạo Mới & Cập Nhật
- **Backend & OpenAPI 3.1**:
  - `apps/scamer/functions/services/openapi_spec.ts` (Mới)
  - `apps/scamer/functions/_worker.ts`
  - `apps/scamer/functions/services/connectors/registry.ts`
  - `apps/scamer/functions/services/report_service.ts`
- **Frontend Khách & Quản Trị (Song ngữ VI/EN — Rule 9 & Rule 12)**:
  - `apps/scamer/src/admin/modules/TelegramBotApiModule.tsx`
  - `apps/scamer/src/admin/modules/SourceSyncImportModule.tsx`
  - `apps/scamer/src/components/public/HomePage.tsx`
  - `apps/scamer/src/components/public/ReportsListPage.tsx`
  - `apps/scamer/src/components/public/LookupPage.tsx`
  - `apps/scamer/src/components/public/WarningsAndInfoPages.tsx`
  - `apps/scamer/src/context/BrandContext.tsx`
  - `apps/scamer/src/locales/vi.json`, `apps/scamer/src/locales/en.json`
- **Scripts Vận Hành & Kiểm Thử**:
  - `apps/scamer/scripts/clean-and-verify-real-data.mjs` (Mới)
  - `apps/scamer/scripts/full-backfill-sources.mjs` (Mới)
  - `apps/scamer/scripts/tests/test_telegram_and_api_keys.ts`
  - `apps/scamer/scripts/tests/test_connectors_and_import.ts`

## 3. Bằng Chứng Kiểm Chứng Tự Động & Trình Duyệt (`1366×768`)
- `npm run check:rule10` (`docs/scamer_check_rule10.log`): `83` file, `TOTAL_VIOLATIONS=0`.
- `npm run check:i18n` (`docs/scamer_check_i18n.log`): `28/28` file sạch, `0` chuỗi tiếng Việt ghi cứng.
- `npx tsc --noEmit` (`docs/scamer_tsc_check.log`): `exit 0`.
- `npm test` (`docs/scamer_tests.log`): **5/5 suite — `92/92` checks PASS**.
- `npm run build` (`docs/scamer_build.log`): `exit 0`, `dist/_worker.js = 0.28 MB`, `dist/ = 0.87 MB`, Lean Guard `3/3 PASS`.
- Kiểm chứng trực quan trình duyệt (`docs/visual_evidence/scamer_ai_api_crawl_04_12/`, 8 ảnh WebP `25.21–60.95 KB`): `overflowPx = 0`, `tableOverflowPx = 0`, `consoleErrors = 0` trên cả Tiếng Việt và Tiếng Anh.
