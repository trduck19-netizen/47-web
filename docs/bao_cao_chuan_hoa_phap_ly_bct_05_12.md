# Bao Cao Phat Hanh Dot 548 — Chuan Hoa Phap Ly Bo Cong Thuong, SSOT Phap Nhan, 6 Trang Chinh Sach Giao Dich Doc Lap & Khien Chong Logo Gia (05/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Commit code trien khai**: `c4e6d01` (`25 files changed, 3028 insertions(+), 88 deletions(-)`)
- **Moi truong Production**:
  - Web Khach: `https://universal-mall-shop.pages.dev` (`X-Build-Id: c4e6d01`, preview `a30c96a2`)
  - Web Quan Tri: `https://admin-universal-mall.pages.dev` (`X-Build-Id: c4e6d01`, preview `c8419759`)
- **Ranh gioi bao toan**: `0` chinh sua `apps/scamer/**`, `0` migration D1 moi (`schema_migrations = 76`), co Peer Market Pilot giu **TAT** (`enabled=false`, `allow_create=false`), khoa D1 `key_system_master` khong dung cham.

---

## 1. Tom Tat 4 Hang Muc Da Trien Khai

1. **Chong 404 tren Server & Tu Dong Hoa Kiem Tra Link (`functions/_worker.ts`, `src/App.tsx`, `UniversalMallView.tsx`, `scripts/verify-policy-links.mjs`)**:
   - Dang ky 100% duong dan chinh sach moi & alias VI/EN (co/khong dau `/`) trong `isDynamicShellPath`, SSR `<title>`/`<meta description>`/JSON-LD (`WebPage` + `BreadcrumbList`) va `sitemap.xml`.
   - Bo sung lenh `npm run verify:policy-links` xac minh dong thoi **36 duong dan** HTTP `200 OK`, `X-Build-Id`, `<title>`, `/sitemap.xml` va khien chong logo BCT gia.
2. **Nguon Chuan Duy Nhat Phap Nhan Doanh Nghiep — SSOT (`brand_service.ts`, `brandRuntime.ts`, `LegalEntityIdentityBlock.tsx`, `BrandIdentityModule.tsx`, `ContentCMSModule.tsx`)**:
   - Bo sung 6 truong phap nhan (`legalEntityName`, `taxCode`, `businessLicenseIssuer`, `businessLicenseDate`, `legalAddress`, `legalRepresentative`) mac dinh `""` (tuyet doi khong bia du lieu gia khi chua dang ky).
   - Render duy nhat qua `LegalEntityIdentityBlock` tai `MallFooter`, `LegalDocumentShell`, `SupportCenterView` va file tai HTML offline de khop tung ky tu giua Chan trang — 6 trang chinh sach — hop **Sao chep chuan To khai `online.gov.vn`** trong `BrandIdentityModule`.
   - Loai bo 4 o nhap phap nhan trung lap trong `ContentCMSModule` Tab 7 va chuyen thanh the dan ve `BrandIdentityModule` SSOT.
3. **6 Trang Chinh Sach Giao Dich Doc Lap (`commercePoliciesData.ts`, `CommercePolicyView.tsx`, `MallFooter.tsx`, `SupportCenterView.tsx`, `terms-config.ts`, `terms-acceptance.ts`)**:
   - Tai su dung trang #6 da co (`SupportCenterView` tai `/ho-tro`, mo rong alias `/ho-tro-truc-tuyen`, `/online-support` + khoi SSOT + 5 lien ket nhanh).
   - Trien khai 5 trang doc lap moi trong 1 chunk lazy (`CommercePolicyView`, `59.58 kB`):
     - `/chinh-sach-gia` (`/pricing-policy`, `/en/*`)
     - `/chinh-sach-thanh-toan` (`/payment-policy`, `/en/*`)
     - `/chinh-sach-cung-cap-hoan-tien` (`/delivery-refund-policy`, `/en/*`)
     - `/chinh-sach-khieu-nai` (`/complaint-policy`, `/en/*`)
     - `/dieu-kien-han-che-cung-cap` (`/service-restrictions`, `/en/*`)
   - Bo sung dai ngang `<nav aria-label="Chinh sach giao dich...">` chua du 6 lien ket `<a href>` tai `MallFooter` (giu nguyen bo cuc 4 cot tinh gon o Tang 1).
4. **Khien Chong Logo Bo Cong Thuong Gia Fail-Closed (`brand_service.ts`, `brandRuntime.ts`, `LegalEntityIdentityBlock.tsx`, `BrandIdentityModule.tsx`)**:
   - Mac dinh `moitStatus: 'NONE'` (TAT hoan toan, `0` huy hieu gia trong kho ma va `public/`).
   - `shouldRenderMoitBadge()` chi cho hien thi khi du 3 dieu kien dong thoi: trang thai `NOTIFIED`/`REGISTERED`, link tra cuu hop le thuoc ten mien `online.gov.vn` / `*.online.gov.vn`, va anh raster chinh thuc (chan tuyet doi `data:image/svg+xml`).

---

## 2. Bang Chung Kiem Chung Thuc Te (Trich Xuat Tu Log Tho)

| Hang muc kiem chung | Nguon log tho | Ket qua thuc te |
|---|---|---|
| Clean-worktree 7-Gate | [`docs/release_verification_summary.json`](release_verification_summary.json) | `sha=c4e6d01`, `dirtyFiles=0`, `cleanWorktree=true`, `7/7` PASS |
| TypeScript Pass 1 & 2 | [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_full_check.log`](tsc_full_check.log) | Pass 1 `exit=0`; Pass 2 `1,607` loi nen (`delta=-5` vs baseline `1,612`) |
| Bao mat Rule 10 | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) | `TOTAL_VIOLATIONS=0` |
| Rao chan i18n | [`docs/i18n_check.log`](i18n_check.log) | `62/62` tep PASS, `0` chuoi tieng Viet ghi cung |
| Lean Guard & Build | [`docs/build_success.log`](build_success.log), [`docs/lean_check.log`](lean_check.log) | `AdminApp 587.96 KB (< 600 KB)`, `_worker.js 6.60 MB (<= 10 MB)`, `dist/ 70.21 MB (<= 85 MB)` |
| Full Test Suite | [`docs/test_suite_full.log`](test_suite_full.log) | **`39/39` suites PASS** (`136` checkmarks passed, `0` failed, gom `test:moit-policies` `7/7`) |
| Cart Risk Browser E2E | [`docs/cart_risk_browser.log`](cart_risk_browser.log) | `exit=0` |
| Deploy Production | [`docs/deploy_all_c4e6d01.log`](deploy_all_c4e6d01.log) | `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DEPLOY_SHOP_UPLOADED=107`, `DEPLOY_ADMIN_UPLOADED=107`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0` |
| Live Release Parity | [`docs/verify_pages_release_c4e6d01.log`](verify_pages_release_c4e6d01.log) | `PRODUCTION_VERIFY_EXIT=0`, `shop_health d1_ms: 5–7 ms`, `admin_health d1_ms: 7–9 ms` |
| Live 36-Link Anti-404 | [`docs/verify_policy_links_c4e6d01.log`](verify_policy_links_c4e6d01.log) | **`36/36` routes HTTP `200 OK`**, `/sitemap.xml` `14/14` URL chinh sach, `moitStatus="NONE"`, `0` token BCT gia |
| Trinh duyet that VI/EN | Phien kiem chung `0793a7ee` (`1366×768` VI & `1280×720` EN) | **10/10 link chan trang bam mo muot (`0` 404, `0` console error, `0px` tran ngang)**, SSOT khop tung ky tu giua Chan trang va moi trang chinh sach, `0` logo BCT gia, `0` ro ri tieng Viet o trang chinh sach/chan trang EN |

---

## 3. Khoi Phuc An Toan (Neu Can)

- Hoan tac khong pha huy lich su: `git revert c4e6d01` roi chay `npm run deploy:all`.
