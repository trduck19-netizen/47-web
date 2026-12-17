# Bao Cao Phat Hanh: Nang Cap API Quan Tri Cho AI Ngoai (`OpenAPI 3.1`), Tinh Gon Giao Dien Moi Cap Nhat & Cao Vet Can Da Nguon Co Trich Dan Cho **Scamer** (04/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

## 1. Tong Quan Ket Qua Thuc Te Tren Production
- **Trang Khach (VI & EN)**: https://scamer.pages.dev/ & https://scamer.pages.dev/en/
- **Cong Quan Tri (Rule 9 Single-Screen)**: https://admin-scamer.pages.dev/
- **Dac Ta OpenAPI 3.1.0 Cho AI Ngoai**: https://scamer.pages.dev/api/v1/openapi.json
- **Tai Lieu Prompt Van Hanh AI Agent**: https://scamer.pages.dev/api/v1/ai-prompt.txt?lang=vi
- **Du lieu thuc te dang luu tru tren D1 `scamer-db`**:
  - **`1.130` ho so to cao cong khai (`APPROVED`)** + **`1` ho so cho xac minh (`PENDING`)**:
    - `admin.vn`: **`1.124` ho so** (da quet du `97/97` trang cong khai `/scams`, kem link bai goc `https://admin.vn/scams/*.html`).
    - `checkscam.com.vn`: **`6` ho so da kiem duyet** + **`10` goi y che sao (`scamer_masked_hints`)** + **`1` ho so `SOURCE_UNVERIFIED`**.
  - **`2.496` tai khoan / dinh danh khu trung lap** (STK 76 ngan hang NAPAS, SDT, Website, Facebook, Zalo, Telegram, Vi Crypto...).
  - **`18` bai canh bao / cam nang da xuat ban** kem duong dan trich dan nguon goc (`source_url` tu `admin.vn`, `checkscam.com.vn`, `adminvietnam.vn`); `0` bai mau tinh khong trich dan.
  - **`1` GDV doi chieu nguon ngoai (`AVN-1000`)** tu `adminvietnam.vn`.
  - **`0` tai khoan test / du lieu mau gia** tren ca CSDL lan giao dien cong khai.

## 2. Chi Tiet Cac Tep Da Tao Moi & Cap Nhat
- **Backend & OpenAPI 3.1**:
  - `apps/scamer/functions/services/openapi_spec.ts` (Moi)
  - `apps/scamer/functions/_worker.ts`
  - `apps/scamer/functions/services/connectors/registry.ts`
  - `apps/scamer/functions/services/report_service.ts`
- **Frontend Khach & Quan Tri (Song ngu VI/EN — Rule 9 & Rule 12)**:
  - `apps/scamer/src/admin/modules/TelegramBotApiModule.tsx`
  - `apps/scamer/src/admin/modules/SourceSyncImportModule.tsx`
  - `apps/scamer/src/components/public/HomePage.tsx`
  - `apps/scamer/src/components/public/ReportsListPage.tsx`
  - `apps/scamer/src/components/public/LookupPage.tsx`
  - `apps/scamer/src/components/public/WarningsAndInfoPages.tsx`
  - `apps/scamer/src/context/BrandContext.tsx`
  - `apps/scamer/src/locales/vi.json`, `apps/scamer/src/locales/en.json`
- **Scripts Van Hanh & Kiem Thu**:
  - `apps/scamer/scripts/clean-and-verify-real-data.mjs` (Moi)
  - `apps/scamer/scripts/full-backfill-sources.mjs` (Moi)
  - `apps/scamer/scripts/tests/test_telegram_and_api_keys.ts`
  - `apps/scamer/scripts/tests/test_connectors_and_import.ts`

## 3. Bang Chung Kiem Chung Tu Dong & Trinh Duyet (`1366×768`)
- `npm run check:rule10` (`docs/scamer_check_rule10.log`): `83` file, `TOTAL_VIOLATIONS=0`.
- `npm run check:i18n` (`docs/scamer_check_i18n.log`): `28/28` file sach, `0` chuoi tieng Viet ghi cung.
- `npx tsc --noEmit` (`docs/scamer_tsc_check.log`): `exit 0`.
- `npm test` (`docs/scamer_tests.log`): **5/5 suite — `92/92` checks PASS**.
- `npm run build` (`docs/scamer_build.log`): `exit 0`, `dist/_worker.js = 0.28 MB`, `dist/ = 0.87 MB`, Lean Guard `3/3 PASS`.
- Kiem chung truc quan trinh duyet (`docs/visual_evidence/scamer_ai_api_crawl_04_12/`, 8 anh WebP `25.21–60.95 KB`): `overflowPx = 0`, `tableOverflowPx = 0`, `consoleErrors = 0` tren ca Tieng Viet va Tieng Anh.
