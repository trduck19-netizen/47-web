# Bao Cao Phat Hanh Trang Dieu Khoan Su Dung 22 Dieu Song Ngu VI/EN (05/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay phat hanh**: `2026-12-05`
- **Commit code chinh**: `b4aef6e` (`main`) — `15 files changed, 3111 insertions(+), 39 deletions(-)`
- **URL moi truong Production da trien khai (`X-Build-Id: b4aef6e`)**:
  - **Trang Dieu Khoan (Tieng Viet)**: `https://universal-mall-shop.pages.dev/dieu-khoan` (alias `/terms`)
  - **Terms of Service (English)**: `https://universal-mall-shop.pages.dev/en/dieu-khoan` (alias `/en/terms`)
  - **Web Khach (`universal-mall-shop`)**: `https://universal-mall-shop.pages.dev` (deployment `https://ec0a448e.universal-mall-shop.pages.dev`)
  - **Web Quan tri (`admin-universal-mall`)**: `https://admin-universal-mall.pages.dev` (deployment `https://ff46cb33.admin-universal-mall.pages.dev`)
- **Nguyen tac bao toan tuan thu**:
  - `apps/scamer/**`: `0` chinh sua.
  - `key_system_master`: khong cham / khong xoay / khong thu hoi.
  - Co thi diem Mua ban truc tiep 0 ₫ (`wcg_peer_market_config_v1`): giu nguyen **TAT** (`enabled: false`, `allow_create: false`).
  - Luoc do D1: **khong can migration moi** (`schema_migrations total = 75`).

---

## 1. Nhung Gi Da Xay Dung

1. **Bo du lieu 22 Dieu song ngu 1:1 (`src/data/termsOfServiceData.ts`)**:
   - Day du 22 Dieu (`#legal-section-1` → `#legal-section-22`, giu slug than thien `#san-pham-cam-ban` cho Dieu 09) + 6 Luu y quan trong + 6 FAQ doi xung Tieng Viet va Tieng Anh, khong con cac doan van cu loi thoi.
   - Phan anh chinh xac 100% co che thuc te cua Universal Mall: Hang so `AUTO_VAULT` AES-GCM (48h / 5%), Hang vat ly `GHTK`/`GHN`/`Viettel Post` (168h / 2%), Khu vuc Mua ban truc tiep 0 ₫ (`non-custodial`), Vi Core 3 pha nguyen tu (nguong duyet rut 500 Core), Direct SePay/MoMo (0% phi san), Goi thu phi dinh ky/tra sau (`PREPAID_CYCLE`/`POSTPAID_DAILY`, Diem Uy Tin `>= 60`), Voucher 2 tang Shopee-Style, Hang cam vien dan BLHS 2015 (Dieu 174, 175, 291) / Luat An ninh mang 2018 / ND 13/2023 / Luat BVDLCN 2025, Diem Uy Tin (70/75, 5 hang) & Scam Risk (`SHA-256 + Pepper`, 4 muc `SAFE/CAUTION/HIGH/BLOCKED`), Khoa API AI (`600 req/phut`, toi da `3` thiet bi, tat quyen vi mac dinh), Kho Game G1/G234.
   - Ho tro xuat ban HTML tu chua doc offline (da thoat HTML chong XSS).
2. **Giao dien 3 cot nap luoi chuan Modern Web (`src/components/legal/TermsOfServiceView.tsx`, `src/index.css`)**:
   - Nap luoi doc lap (`104.60 kB / gzip 36.15 kB`), khong lam tang dung luong trang chu (`UniversalMallView` giam tu `461.36 kB` → `460.17 kB`).
   - Bo cuc 3 cot tai `>= 1280px` (`260px | 1fr | 300px`), `0px` tran ngang tren `1366×768` va `1280×720`.
   - Custom Heading Accordion voi `hidden="until-found"` (gan qua `ref` tranh ep kieu boolean cua React 18) + listener `beforematch` + fallback Safari giup `Ctrl+F` va deep-link tieu khoan hoat dong day du; native `<details>` khong long heading cho 6 FAQ; Muc luc Scrollspy (`scroll-target-group: auto` + `:is(:target-current, .target-current)` + `aria-current` + fallback `IntersectionObserver`).
   - Co o loc tu khoa tuc thi, nut Mo rong / Thu gon tat ca (`aria-expanded`), sao chep deep-link tung dieu & tung khoan, nut **In / Luu PDF** (`@media print` A4 tu mo 22 dieu) + **Tai ban HTML**, va hop **Chap nhan Dieu khoan** cuoi trang.
3. **Tich hop Admin CMS, `AuthModal`, API Phap ly & Edge SSR SEO**:
   - Nang cap Tab 7 Admin CMS (`src/admin/modules/ContentCMSModule.tsx`) cho phep chinh phien ban, ngay hieu luc, nhan cap nhat VI/EN, don vi van hanh/phap nhan, dia chi, email phap ly, thong bao cap nhat ghim dau trang va phu luc bo sung VI/EN, kem nut mo xem truc tiep VI/EN.
   - Nang cap `src/components/AuthModal.tsx`: bien dong *"Dieu khoan dich vu"* trong form dang ky thanh link that mo tab moi (`/dieu-khoan` / `/en/dieu-khoan`).
   - Them 2 endpoint tinh gon: `GET /api/legal/terms-config` (`Cache-Control: public, max-age=60, s-maxage=300, stale-while-revalidate=600`, khong chay migration) va `POST /api/legal/terms-acceptance` (xac thuc `verifyMemberAuth`, chan `401`/`413`, ghi `TERMS_ACCEPTED` vao `security_logs` dung `crypto.getRandomValues`).
   - Noi SSR SEO song ngu trong `functions/_worker.ts` (`<html lang>`, `<title>`, `canonical`, `hreflang` 2 chieu, `WebPage` + `BreadcrumbList` + `FAQPage` JSON-LD) va dua `/dieu-khoan`, `/en/dieu-khoan`, `/bao-mat`, `/en/bao-mat` vao `sitemap.xml`.

---

## 2. Bang Chung Kiem Chung 7-Gate Tren Cay Sach (`SHA=b4aef6e`)

Trich xuat nguyen van tu [`docs/release_verification_summary.json`](release_verification_summary.json) (`timestamp: 2026-12-05T06:11:45.436Z`, `sha: b4aef6e`, `dirtyFiles: 0`, `cleanWorktree: true`):

| Cong Kiem Chung | Tep Log Tho | Ket Qua Thuc Te |
|---|---|---|
| `tsc` Pass 1 (`tsconfig.homepage.json`) | [`docs/tsc_check_success.log`](tsc_check_success.log) | `exitCode = 0` |
| `tsc` Pass 2 (full `tsconfig.json`) | [`docs/tsc_full_check.log`](tsc_full_check.log) | `totalErrors = 1608` (`deltaVsA3f59aa = -4`, `0` loi moi) |
| Rule 10 Security Scan | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) | `exitCode = 0` (`TOTAL_VIOLATIONS = 0`) |
| i18n Hardcoded String Guard | [`docs/i18n_check.log`](i18n_check.log) | `exitCode = 0` (`54/54` file giao dien cot loi PASS) |
| Lean Budget Guard | [`docs/lean_check.log`](lean_check.log) | `exitCode = 0` (`9/9 PASS`, `0` canh bao, `AdminApp = 587.96 KB`, `dist/_worker.js = 6.50 MB`, `dist/ = 69.87 MB`) |
| Full Automated Test Suite (`npm test`) | [`docs/test_suite_full.log`](test_suite_full.log) | `exitCode = 0` (**`36/36` suite PASS**, `checkmarksPassed = 106`, `checkmarksFailed = 0`, gom `test:terms-page` **`7/7 PASS`**) |
| Cart Risk Chromium E2E | [`docs/cart_risk_browser.log`](cart_risk_browser.log) | `exitCode = 0` |

---

## 3. Bang Chung Trien Khai & Kiem Chung Live (`b4aef6e`)

- **Trien khai sach (`docs/deploy_all_b4aef6e.log`)**: `DIRTY_BEFORE_DEPLOY = 0`, `DIRTY_WARNINGS = 0`, `DEPLOY_ALL_EXIT = 0`, `D1_MIGRATE_VERIFY_EXIT = 0` (`schema_migrations total = 75`).
- **Xac minh Release 2 mien (`docs/verify_pages_release_b4aef6e.log`)**: `PRODUCTION_VERIFY_EXIT = 0`, `EXPECTED_BUILD_ID = b4aef6e`, Shop D1 health `7–9 ms`, Admin D1 health `9–12 ms`.
- **Xac minh SSR, API & Sitemap live (`docs/live_verify_terms_b4aef6e.log`, `verifiedAtUtc: 2026-12-05T06:18:37.837Z`)**:
  - `GET /dieu-khoan`: `HTTP 200`, `build = b4aef6e`, `htmlLangVi = true`, `hasTitleVi = true`, `hasCanonicalVi = true`, `hasHreflangEn = true`, `hasFaqJsonLd = true`, `hasBreadcrumbJsonLd = true`.
  - `GET /en/dieu-khoan`: `HTTP 200`, `build = b4aef6e`, `htmlLangEn = true`, `hasTitleEn = true`, `hasCanonicalEn = true`, `hasHreflangVi = true`, `hasFaqJsonLd = true`.
  - Alias `/terms` & `/en/terms`: ca 2 tra `HTTP 200`.
  - `GET /api/legal/terms-config`: `HTTP 200`, `Cache-Control: public, max-age=60, s-maxage=300, stale-while-revalidate=600`, `version = "v2.0"`, `effectiveDate = "2026-12-05"`.
  - `POST /api/legal/terms-acceptance` (chua dang nhap): `HTTP 401`.
  - `GET /sitemap.xml`: chua du 4 URL `/dieu-khoan`, `/en/dieu-khoan`, `/bao-mat`, `/en/bao-mat`.
  - `GET /api/peer-market/config`: bao toan `enabled = false`, `allow_create = false`.
- **Kiem chung truc quan tren trinh duyet thuc (`https://universal-mall-shop.pages.dev`)**:
  - **Tieng Viet (`/dieu-khoan` @ `1366×768`)**: `22/22` dieu, `22/22` lien ket muc luc, `6` luu y, `6` FAQ `<details>`, `0 px` tran ngang, `0` loi console; bam `Mo rong tat ca` mo du `22/22`, tim `"168"` tra `Khop 6/22 dieu`, hop chap nhan bat nut khi tick va hien huy hieu `Da xac nhan`; truy cap `#san-pham-cam-ban` tu bung Dieu 09.
  - **Tieng Anh (`/en/dieu-khoan` @ `1280×720`)**: tieu de `Terms of Service`, du `22` dieu & muc luc & FAQ tieng Anh, `0` chuoi tieng Viet ro ri trong `.terms-page-root`, `0 px` tran ngang, `0` loi console; link trong tab Dang ky cua `AuthModal` tro chuan `href="/en/dieu-khoan"`.
- **Pham vi da kiem chung cuc bo nhung chua tao tai khoan that tren live (Rule 14)**:
  - Luong `POST /api/legal/terms-acceptance` khi da dang nhap thanh vien (ghi dong `TERMS_ACCEPTED` vao `security_logs`) duoc xac minh day du qua test SQLite `T6` trong `test_terms_of_service_page.ts` (`PASS`); tren live da xac nhan cong chan `401` cho caller khong co phien.

---

## 4. Cach Khoi Phuc An Toan Neu Can

- Dot phat hanh `b4aef6e` khong them migration SQL D1 (`schema_migrations = 75`).
- Khoi phuc nhanh ve ban truoc: `git revert b4aef6e && npm run deploy:all`.
