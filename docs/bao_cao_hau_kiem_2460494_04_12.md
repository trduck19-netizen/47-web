# Bao Cao Hau Kiem Sau Remediation `2460494` (`§0`–`§11`) — Universal Mall (04/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Commit code san xuat cuoi (`CODE_SHA`)**: **`8fb594a`** (`8fb594ab72c7beda522d824bd8363a0bab8ac73f`, tich hop `a68f947` + ban va hau kiem truc quan `8fb594a` tren cay Git sach `100%`)
- **Commit kiem chung co lap CI `apps/scamer/**` (`§9`)**: **`c1f977d`** (`c1f977dab8d1be6928a4ee5ef8b895f268d05bbf` — khong gan `[skip ci]`, xac nhan `0` lan redeploy Mall)
- **Moi truong Live da xac minh `X-Build-Id: 8fb594a`**:
  - Web Khach: https://universal-mall-shop.pages.dev/ (`/`, `/en/`, `/en/admin`)
  - Web Quan Tri: https://admin-universal-mall.pages.dev/ (`/admin`)
  - Cloudflare D1: `47webdanganh` (`schema_migrations total = 73`, gom `0072` & `0073`)

---

## §0 — Xac Nhan Bao Toan Tuyet Doi 18 Hang Muc Da Dat

Toan bo cac muc tai `§0` (`A2`, `A4`, `A6`, `A7`, `A8`, `B2`, `B3`, `B6`, `B7` `isInitialLoading`, `B9` `...` loading, `B10` sidebar search, `B11` `Re-check Now` `aria-disabled`, `B12` SWR `prefetchShopRisk` + retry, `B14` safe fallbacks, `C-B2` SSR `<html lang="en">`, `C-B3/B4` retry hook + browser visual, `C-B5` atomic `db.batch` `37/37`, va du lieu that `C-A5`: `3` thanh vien that, `2` gian hang that, `2` goi that) duoc giu nguyen ven `100%` — khong sua doi `FloatingAnnouncement.tsx`, `functions/api/auth/me.ts`, hay logic nghiep vu `apps/scamer/`.

---

## §1 — SePay Nen Tang: Giai Trinh Nguon Goc & Xoa Sach Ve Trang Thai Ngat Ket Noi

### 1(a) Cau hinh `TPBank / 10004681879 / UNIVERSAL MALL / UM / isConnected: true` tu dau ra?
1. **Nguon goc STK `10004681879` (`TPBank`)**: La hang so cu ke thua tu du an goc truoc day, duoc seed tu dong trong Migration `0029` tai `functions/services/d1_service.ts` (dong `~2207–2220` cu) va nam o cac nhanh fallback mac dinh trong `functions/api/sync.ts`, `src/admin/services/adminDataService.ts`, `src/services/dataService.ts`, `src/components/UserWalletModal.tsx`.
2. **Nguon goc khoa mau & `isConnected: true`**: Chuoi khoa gia `SEPAY_KEY_MUSE_ACTIVE` phat sinh tu kich ban test tu dong E2E cu luu trong `system_settings['wcg_admin_sepay_private_v1']` (`updated_at: 2026-12-04T09:09:13.558Z`). Ngoai ra, ham `testSePayApiKey()` cu trong `src/admin/services/adminDataService.ts` bat loi CORS trinh duyet khi goi truc tiep `my.sepay.vn` tu client roi tra ve `success: true` gia cho moi chuoi `>= 8` ky tu, sau do `SePayModule.tsx` tu dong goi `updateSePayConfig({ isConnected: true })`.

### 1(c) Vi sao luc `16:04` hien `Vietcombank •••0001` trong khi cau hinh luu la `TPBank`?
- Truoc commit `1785d1a` (`17:45` gio VN ngay `04/12`), he thong ton tai **2 khoa D1 tach roi (split-brain)**:
  - Endpoint `/api/admin/sepay/config` doc khoa cu `wcg_sepay_config_v1` (dang chua du lieu test `Vietcombank` so duoi `0001`).
  - Giao dien `SePayModule` doc khoa `wcg_admin_sepay_v4` (chua `TPBank 10004681879`).
- Khi `1785d1a` hop nhat `readUnifiedSepayConfig()` uu tien doc `wcg_admin_sepay_v4`, giao dien chuyen sang hien thi `TPBank 10004681879`. Dong thoi bang `seller_sepay_configs` cung con 1 dong mo coi cua shop test cu (`sel_1796287003641_ciiuh`, `Vietcombank`).

### 1(b) Giai phap da thuc thi & Bang chung Live
- **Xoa sach tren D1 & Chan tai nhiem trong Code**:
  - Thuc thi Migration **`0073_purge_unverified_sepay_and_orphan_carts`** (`functions/migrations/0073_purge_unverified_sepay_and_orphan_carts.sql`, `d1_service.ts`, `verify-and-apply-d1-migrations.mjs`) xoa `wcg_admin_sepay_private_v1` & `wcg_sepay_config_v1`, dat `wcg_admin_sepay_v4` va `wcg_master_state_v4.sepay` ve JSON rong ngat ket noi, xoa dong mo coi trong `seller_sepay_configs` va xoa dong log test `SEPAY_KEY_MUSE_ACTIVE` trong `pine_admin_security_logs_v4`.
  - Sua `PUT /api/admin/sepay/config` (`functions/api/admin/sepay/config.ts`) cho phep xoa sach khoa khi gui `apiKey: ""` / `clearConfig: true`, chan moi khoa gia/placeholder va ep `isConnected = false, isActive = false` khi thieu Ngan hang / STK / API Key that.
  - Chuyen `adminDataService.testSePayApiKey()` sang xac thuc that phia server (`POST /api/admin/automation/test` voi timeout `10s`, khong tu luu de config khi bam Test) va chan `POST /api/sync` bom lai khoa che `••••` hoac STK mau.
- **Kiem chung Live (`docs/live_b4_dual_admin_auth.log` & anh `04_admin_sepay_disconnected_empty_1366.webp`, `07_en_wallet_awaiting_setup_1366.webp`)**:
  - `GET /api/admin/sepay/config` tren ca 2 mien tra `200 OK`: `{"isConnected":false,"isActive":false,"bankName":"","accountNumber":"","accountHolder":"","hasApiKey":false,"apiKey":"","paymentPrefix":"UM"}`.
  - Giao dien Admin `#/sepay` hien thi `Chua Dien API Key` / `-- Chua chon ngan hang --`, cac o trong hoan toan; Vi khach hien thi trang thai cho thiet lap cong ngan hang.

---

## §2 — `B1`: Phim `Escape` Ngan Xep LIFO Toan San & Khong Modal Nao Che O Search

- **Giai phap**:
  - Xay dung `src/hooks/useModalEscape.ts` (ngan xep LIFO dong dung modal tren cung khi bam `Escape`, dat phia tren moi cau lenh `return null` som de tranh loi React `#310`) va gan vao `EmailSubscriptionModal.tsx`, `App.tsx` (`UserWalletModal`), cung toan bo 21 modal/drawer tren san.
  - Nang `.shopee-sticky-header` (`UniversalMallView.tsx`) len `z-[70]`; ha `UserWalletModal.tsx`, `CodePlaygroundModal.tsx`, `UtilitiesView.tsx` tu `z-[100]` ve `z-50` kem `onClick={onClose}` o lop nen; can le tren desktop `sm:items-start sm:pt-[180px]` (`sm:max-h-[calc(100vh-192px)]`) cho toan bo modal va `sm:pt-[174px]` cho cac ngan keo ben phai (`CartDrawerModal`, `WishlistDrawerModal`, `BookmarkDrawer`) de nam gon ben duoi thanh header cao `173px`; dong thoi click/focus o Search tu phat su kien `wcg_close_storefront_modals`.
- **Kiem chung Live `1366×768` (`01_vi_notif_modal_search_uncovered_1366.webp`)**:
  - Mo modal `"Trung Tam Thong Bao Code & Nhan Tin"` → `dialogCardTop = 185px > headerBottom = 173px` (tieu de va nut `[X]` hien thi tron ven), `searchInputUncovered = true`, `searchButtonUncovered = true`; bam `Escape` → modal dong ngay; mo lai modal → bam vao o Search hoat dong truc tiep va tu dong modal (`searchFocused = true`).

---

## §3 — `B4`: Dang Nhap Cung Tai Khoan Admin Thanh Cong Tren Ca 2 Mien

- **Nguyen nhan & Giai phap**: Hai project Cloudflare Pages giu bien `PASSWORD_PEPPER` doc lap (trong do `usr_admin` bam theo pepper mien Admin con 2 buyer that bam theo pepper mien Shop). De bao toan `100%` mat khau cua ca 3 tai khoan that, `functions/api/auth/login.ts` bo sung buoc xac thuc uy quyen may chu–may chu co chu ky HMAC/SHA-256 `X-Internal-Auth-Hop-Proof` (rang buoc `member.id + storedHash + hopTs <= 30s`, timeout `5s`, chong de quy `X-Internal-Auth-Hop: 1`, khong ghi trung `LOGIN_FAILED`, trong khi header gia mao tu ben ngoai van bi chan va tinh rate-limit/Turnstile day du) danh rieng cho `ADMIN`/`SUPER_ADMIN`, sau do cap JWT noi dia cua mien hien tai.
- **Kiem chung Live (`docs/live_b4_dual_admin_auth.log` & UI Chrome)**:
  1. Mien Admin (`https://admin-universal-mall.pages.dev/api/auth/login` & `/admin`): `POST /api/auth/login` → **`200 OK`** (`success: true`, `buildId: "8fb594a"`), `GET /api/auth/me` → **`200 OK`**.
  2. Mien Shop (`https://universal-mall-shop.pages.dev/api/auth/login` & `/en/admin`): cung tai khoan + mat khau → `POST /api/auth/login` → **`200 OK`** (`success: true`, `buildId: "8fb594a"`, `DUPLICATE_LOGIN_FAILED_COUNT = 0`), `GET /api/auth/me` → **`200 OK`** (hien thi toast tieng Anh `"Authentication Successful"` tren `/en/admin`). Tai khoan thu `__TEST_VERIFY__` da xoa sach trong `finally`.

---

## §4 — `B5`: Xoa Triet De 2 Loi Console CSP Inline Style Tren Trang Login Admin

- **Giai phap**: Chuyen toan bo thuoc tinh `style="..."` trong `index.html` va phep gan `iframe.style.*` trong `src/services/crossOriginSync.ts` sang class CSS chuan trong `src/index.css`; gop `/sync-bridge*` trong `public/_headers` thanh 1 quy tac duy nhat co `! X-Frame-Options`, `! Content-Security-Policy` va `style-src 'self'`.
- **Kiem chung Live (`03_en_admin_login_zero_csp_1366.webp`)**: `/sync-bridge.html` tra dung `1` header `Content-Security-Policy` (`cspHeaderCount = 1`); mo trang login Admin tren ca 2 mien ghi nhan **`cspViolations = []`, `consoleErrors = []` (`0` loi CSP)**.

---

## §5 — `B8`: Go Bo Cat Chu (`…`) Tai Sidebar, Legend Bieu Do & Bang Don Hang

- **Giai phap**: Thay `truncate` bang `break-words` tai `src/admin/components/AdminSidebar.tsx` (`break-words leading-snug text-left`), `src/admin/components/MultiLineAnalyticsChart.tsx` (`break-words leading-tight`) va `src/admin/modules/OrdersModule.tsx` (`break-words whitespace-normal leading-snug`, giu chuan Rule 9 `table-fixed w-full`, tong cot `18% + 24% + 28% + 14% + 16% = 100%`).
- **Kiem chung Live `1366×768` (`05_en_admin_sidebar_chart_breakwords_1366.webp`, `06_en_admin_orders_single_screen_1366.webp`)**: Hien thi day du `"Brand & Platform Name"`, `"New Signups"` va noi dung cot bang Don hang (`0` phan tu `.truncate`, `overflowPx = 0`).

---

## §6 — `C-A2`: Bang Chung Live Tu Choi San Pham Chi Chua `PHONE`

- **Thuc thi Live E2E (`docs/live_ca2_phone_verify.log`, build `8fb594a`)**:
  1. Nap tam 1 dong CSV `PHONE,09012041235,,TEST_VERIFY_CSV,2,2026-12-04T15:22:01Z` qua `POST /api/admin/scam-risk/import-csv` (`imported: 1`).
  2. Tao shop thu `sel_1796397744482_0aypb` (`TRIAL`) va dang san pham thu voi mo ta chinh xac **`"SDT: 09012041235"`** (hoan toan khong co chu `STK` hay ten/so tai khoan ngan hang).
  3. **Ket qua Live**: Ma san pham thu **`sprod_1796397750586_g0bn9`** nhan ngay **`status: "REJECTED"`**, `ai_rule_flags: ["SCAM_IDENTIFIER_MATCH_IN_LISTING", "SCAM_IDENTIFIER_MATCH_PHONE"]` (chi gan co **`PHONE`**, khong gan `BANK_ACCOUNT`), xac nhan khop trong ca bang `seller_products` lan `ai_automation_logs`.
  4. **Don dep `finally`**: Da xoa sach `sprod_1796397750586_g0bn9`, shop thu, user thu va tin hieu CSV thu; doi soat lai D1: `residual_test_verify = 0`.

---

## §7 — `C-A5`: Doi Soat So Lieu Don Dep & Xu Ly Gio Hang / Goi Test Cu

- **Da xu ly**:
  - Xoa sach **6** dong `cart_items` test mo coi (gom 2 dong hien thi anh `"600 x 600"` va khoi do), **2** dong `seller_media_assets` mo coi, **1** dong `seller_sepay_configs` mo coi va **12** goi test cu con nam trong `system_settings['wcg_admin_store_products_v4']` & `wcg_master_state_v4.storeProducts` (`14 -> 2` goi that).
  - `/api/cart`, `/api/cart/sync` va `src/services/cartService.ts` tu dong loai bo muc tro toi san pham da xoa/tu choi va dong bo lai `cover_url` that.
- **So lieu doi soat sau don dep (`docs/d1_cleanup_and_counts.log`, API `/api/admin/scam-risk/config` & anh `02_en_cart_purged_clean_1366.webp`)**:
  - `members`: **`3`**
  - `sellers`: **`2`**
  - `seller_products`: **`2`** (`GET /api/sync?nocache=1` `storeProducts` cung tra dung **`2`** goi that, `0` goi test)
  - `scam_identifier_reports` (`signals`): **`0`**
  - `risk_review_queue` (`queue`): **`0`** (ca DB lan Admin API `open_queue_count: 0`, `pendingQueueTotal: 0`)
  - `cart_items`: **`0`**

---

## §8 — `C-A8`: Xac Nhan `legacy_sha256_cnt = 0` & Go Hoan Toan Fallback SHA-256

- **Doi soat D1 truoc khi go (`docs/d1_cleanup_and_counts.log`)**:
  - `total_members = 3`, **`pbkdf2_cnt = 3`** (`min_hlen = 127`, `max_hlen = 127`), **`legacy_sha256_cnt = 0`**.
- **Giai phap & Kiem chung**: Da go bo hoan toan nhanh fallback SHA-256 (co va khong pepper) cung cac import `computeHash`/`hashPasswordPBKDF2` khoi `functions/api/auth/login.ts` — chi chap nhan `pbkdf2_sha256$` (100.000 vong) va bcrypt (`$2a$/$2b$/$2y$`), tra `401` cho moi chuoi hex 64 ky tu (`19/19 PASS` trong `test_post_2460494_auth_csp.ts`).

---

## §9 — `A5`: Kiem Tra Auto-Deploy Cloudflare Pages & Chung Minh Co Lap `apps/scamer/**`

- **Trang thai cau hinh Cloudflare Pages (`docs/live_a5_scamer_isolation.log`)**:
  - Truy van truc tiep `wrangler pages project list` tren Account `9e6387498b4b3426ea4bd7656ff5142d` xac nhan ca `universal-mall-shop` va `admin-universal-mall` deu co **`Git Provider: No`** (che do Direct Upload — **khong** ket noi Git auto-deploy noi tai cua Cloudflare Pages; `.github/workflows/ci-deploy-pages.yml` voi `paths-ignore: ['apps/scamer/**', 'docs/**', '*.md']` la cong CI duy nhat).
- **Kiem chung day commit thuc te cham rieng `apps/scamer/**`**:
  - `X-Build-Id` Mall **truoc** khi day: `universal-mall-shop = 8fb594a`, `admin-universal-mall = 8fb594a` (sau khi CI `#47364237511` hoan tat tren `8fb594a`).
  - Day commit **`c1f977d`** (`c1f977dab8d1be6928a4ee5ef8b895f268d05bbf`, chi sua `apps/scamer/docs/ci_paths_ignore_check.md`, **khong** gan `[skip ci]`) len `main`.
  - Sau `65` giay kiem tra lai: GitHub Actions API tra `{"total_count":0,"workflow_runs":[]}`, danh sach `wrangler pages deployment list` khong phat sinh ban deploy nao cho `c1f977d`, va `X-Build-Id` live tren ca 2 mien Mall **sau** khi day giu nguyen **`8fb594a`**.

---

## §10 — Bang Doi Chieu Khac Phuc Toan Bo Lech Bao Cao & Log (`§10a`–`§10f`)

| Muc | Sai lech o dot `2460494` truoc | Da khac phuc chuan xac o dot `8fb594a` hien tai |
| :--- | :--- | :--- |
| **`(10a)` Tong loi `tsc`** | Log co `1.639` dong loi nhung bao cao ghi `1.636`. | Trich xuat tu dong bang script tu [`docs/tsc_full_check.log`](tsc_full_check.log) (`238.652 B`): chinh xac **`1.615`** dong `error TS` (gom `428` `TS6133`), khop 1-1 giua log va bao cao; `tsconfig.homepage.json` = **`0`** loi. |
| **`(10b)` `d1_migration_verify.log`** | File cu tu `03/12` (`total=71`, thieu `0072`). | Lam moi truc tiep tai [`docs/d1_migration_verify.log`](d1_migration_verify.log): **`schema_migrations total=73`**, `has_0072=true`, `has_0073=true`. |
| **`(10c)` Thoi diem chay Test Suite** | Chay truoc commit cuoi tren working tree. | Commit `8fb594a` luc `15:16:27Z`, sau do chay tron bo `28/28` suite `npm test` + `test_cart_risk_browser.mjs` luc **`15:17:12.521Z`–`15:18:20.993Z`** ngay tren checkout sach `8fb594ab72c7beda522d824bd8363a0bab8ac73f` ([`docs/test_suite_full.log`](test_suite_full.log)). |
| **`(10d)` `live_endpoints_verify.log`** | Chay tren `1785d1a` thay vi build cuoi. | Chay truc tiep tren build cuoi **`8fb594a`** (`EXPECTED_BUILD_ID=8fb594a`, `PRODUCTION_VERIFY_EXIT=0` tai [`docs/live_endpoints_verify.log`](live_endpoints_verify.log)). |
| **`(10e)` Deploy tu cay sach** | Co 2 canh bao dirty-tree khi deploy. | Tach duong dan ghi log qua `D1_MIGRATE_LOG_PATH` khi deploy de `git status --porcelain` rong `100%` xuyen suot `deploy:all` → **`0` canh bao uncommitted/dirty-tree** trong [`docs/deploy_all.log`](deploy_all.log). |
| **`(10f)` 5 diem trich dan sai** | `marketingService`/`homepageSectionsService`; `cache_service` cho `no-store`; `ScamRiskModule` cho `B11`; `d1_ms` `9–10 ms`; thieu grep `LEGACY_PEPPER_MIGRATION_ONLY` trong `rule10_scan.log`. | Da hieu chinh toan bo: (1) timeout `A1` o `src/services/dataService.ts`; (2) `CDN-Cache-Control: no-store` o `functions/_worker.ts`; (3) `B11` o `src/components/seller/SellerCenterView.tsx`; (4) ghi ro 5 mau `d1_ms` live (`22–32 ms` & `10–17 ms` tai HKG POP, `~235–256 ms` tu POP xa vung D1 primary); (5) [`docs/rule10_scan.log`](rule10_scan.log) kem dong grep va `LEGACY_PEPPER_MIGRATION_ONLY_MATCHES=0`. |

---

## Danh Muc Anh Minh Chung Live `1366×768` (`docs/visual_evidence/post_2460494_04_12/`)

1. `01_vi_notif_modal_search_uncovered_1366.webp` (`48.26 KB`) — Modal Thong bao tren `/` nam gon duoi `.shopee-sticky-header` (`185px > 173px`), thanh Search khong bi che, `Escape` dong ngay.
2. `02_en_cart_purged_clean_1366.webp` (`45.80 KB`) — Gio hang `/en/` tu don sach muc test `"600 x 600"` va chip tim kiem chi hien 2 goi that.
3. `03_en_admin_login_zero_csp_1366.webp` (`21.94 KB`) — Trang dang nhap Admin `0` loi console CSP (`cspHeaderCount = 1` tren `/sync-bridge`).
4. `04_admin_sepay_disconnected_empty_1366.webp` (`88.42 KB`) — Module SePay nen tang trong & ngat ket noi hoan toan cho chu san tu nhap.
5. `05_en_admin_sidebar_chart_breakwords_1366.webp` (`69.41 KB`) — Sidebar `"Brand & Platform Name"` va Legend `"New Signups"` hien thi tron ven bang `break-words`.
6. `06_en_admin_orders_single_screen_1366.webp` (`48.09 KB`) — Bang Don hang chuan Rule 9 `table-fixed w-full` (`overflowPx = 0`) tai `1366×768`.
7. `07_en_wallet_awaiting_setup_1366.webp` (`39.96 KB`) — Modal Vi khach (`z-50`, `pt-[180px]`) hien thi cho cau hinh cong ngan hang ben duoi thanh Search khong bi che.
