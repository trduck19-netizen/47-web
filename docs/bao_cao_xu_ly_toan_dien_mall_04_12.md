# Bao Cao Xu Ly Toan Dien Kiem Toan Cloudflare + Live & Hau Kiem Sau `2460494` — Universal Mall (04/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Du an**: Universal Mall (`c:\4 Antigravity all\47 web da nganh`)
- **Moi truong trien khai (Live)**:
  - Web Khach: https://universal-mall-shop.pages.dev/ (`/en/` cho tieng Anh)
  - Cong Quan Tri: https://admin-universal-mall.pages.dev/ (`/en/admin` tren mien khach dong bo peer-hop)
  - Queue Consumer Worker: https://scam-risk-queue-consumer.synqpe.workers.dev/health
  - Cloudflare D1: `47webdanganh` (`f1c32d22-9ad3-41a7-93a4-e9025240c6b2`)
  - Cloudflare Queues: `scam-risk-sync-queue` → Dead Letter Queue `scam-risk-sync-dlq`
- **Pham vi tuan thu**: Khong cham chuc nang `apps/scamer/`, khong them tai khoan ngan hang / SePay / van chuyen ao; giu che do fallback an toan cho `B14` (`GEMINI_API_KEY`, SMTP, ZaloPay/VNPay `SOON`).
- **Build ID dang chay live (Cay Git sach 100%)**: **`8fb594a`** (`8fb594ab72c7beda522d824bd8363a0bab8ac73f`; chuoi hau kiem: `2460494` → `a68f947` → `8fb594a`, kem kiem chung co lap CI `apps/scamer/**` tai `c1f977d`).
- **Bao cao chi tiet doi chieu tung muc hau kiem Koda (`§0`–`§11`)**: Xem [`docs/bao_cao_hau_kiem_2460494_04_12.md`](bao_cao_hau_kiem_2460494_04_12.md).

---

## 1. Bang Tong Hop Hang Muc Da Xu Ly & Chuan Hoa Trich Dan (`A1–A8`, `B1–B14`, `C-A2..C-B5`, `§1–§10`)

| Nhom | Ma | Van de trong bao cao kiem toan | Trang thai | Giai phap da trien khai & Kiem chung chuan xac |
| :--- | :--- | :--- | :---: | :--- |
| **A. Edge & CF** | **A1** | Bao `504` timeout tren cac request nen | ✅ Da xu ly | Gan `AbortSignal.timeout(12000)` cho fetch nen trong `src/services/dataService.ts` (luu y hieu chinh §10f: khong nam o `marketingService.ts` / `homepageSectionsService.ts`); tat polling `unread-summary` khi chua dang nhap trong `src/hooks/useAdaptiveMessaging.ts`. |
| **A. Edge & CF** | **A2** | `/api/auth/me` tra `500` khi D1 phu cham | ✅ Da xu ly | Fast-path tra `401` truoc khi cham D1 khi thieu token va bao ve truy van phu bang timeout trong `functions/api/auth/me.ts`. |
| **A. Edge & CF** | **A3** | `/__edge_cache_v/...` `500`, `no-store` & loi RAM cache `sitemap.xml` | ✅ Da xu ly | Go xoa danh sach URL synthetic `/__edge_cache_v/...` cross-domain trong `functions/services/cache_service.ts`, go `CDN-Cache-Control: no-store` trong `functions/_worker.ts` (hieu chinh §10f), sua RAM cache `sitemap.xml` + `X-Robots-Tag: noindex, nofollow` tren mien Admin. |
| **A. Edge & CF** | **A4** | Bao `4xx` (`401`/`403`/`404`) tren Pages Analytics | ✅ Da xu ly | Chan goi `/api/sync` khong xac thuc luc khoi tao (`src/admin/services/adminDataService.ts`), chuan hoa `GET /api/seller/media/upload` tra `405` + `Allow: POST, OPTIONS`. |
| **A. Edge & CF** | **A5 / §9** | Day code `apps/scamer/**` kich hoat deploy lai Mall | ✅ Da xu ly | `wrangler pages project list` xac nhan `Git Provider: No` (Direct Upload, khong bat auto-deploy Git goc cua Cloudflare Pages) tren ca 2 project Mall; `.github/workflows/ci-deploy-pages.yml` co `paths-ignore: ['apps/scamer/**', 'docs/**', '*.md']`. Kiem chung live commit `c1f977d` (chi cham `apps/scamer/docs/ci_paths_ignore_check.md`, khong gan `[skip ci]`): GitHub Actions `total_count: 0`, `0` ban deploy Pages moi, `X-Build-Id` giu nguyen `8fb594a` truoc & sau (`docs/live_a5_scamer_isolation.log`). |
| **A. Edge & CF** | **A6** | `scam-risk-queue-consumer` chua bat Observability | ✅ Da xu ly | Bat `[observability] enabled = true, head_sampling_rate = 1` trong `wrangler.queue.toml` (`docs/deploy_queue_worker.log`). |
| **A. Edge & CF** | **A7** | `scam-risk-sync-queue` chua co Dead Letter Queue | ✅ Da xu ly | Tao queue `scam-risk-sync-dlq` va gan `dead_letter_queue = "scam-risk-sync-dlq"` vao consumer (`EXIT=0`). |
| **A. Edge & CF** | **A8 / §10f** | Thieu endpoint kiem tra suc khoe `/api/health` | ✅ Da xu ly | `GET /api/health` tra `ok`, `build_id: "8fb594a"`, `d1_ok: true`, `d1_ms`. Do 5 mau live tu APAC/HKG POP (`docs/live_endpoints_verify.log`): `universal-mall-shop` `d1_ms = 22–32 ms` (`[32, 22, 25, 22, 24]`, `wall_ms = 94–1276 ms`), `admin-universal-mall` `d1_ms = 10–17 ms` (`[17, 16, 10, 16, 14]`, `wall_ms = 81–158 ms`). Khi goi tu POP xa vung D1 primary (EU/US), `d1_ms` phan anh RTT lien luc dia Worker→D1 (`~235–256 ms`). |
| **B. UX & Portal** | **B1 / §2** | Popup & Modal Thong bao khong dong bang `Escape` + che o Search | ✅ Da xu ly | Gan `useModalEscape` ngan xep LIFO phia tren moi early return cho `EmailSubscriptionModal.tsx`, `UserWalletModal.tsx` va toan bo 21 modal/drawer san; nang `.shopee-sticky-header` len `z-[70]`, ha `UserWalletModal`/`CodePlaygroundModal`/`UtilitiesView` ve `z-50` + click nen dong, dat `sm:items-start sm:pt-[180px]` (`sm:pt-[174px]` cho drawer) duoi `y = 173px` va tu dong modal khi focus Search. Live Chrome `1366×768`: `dialogCardTop = 185px > 173px`, `Escape` dong ngay, `searchInputUncovered = true`, `searchButtonUncovered = true`. |
| **B. UX & Portal** | **B2** | Chip goi y tim kiem nhanh chua tu khoa chet / san pham test | ✅ Da xu ly | `UniversalMallView.tsx` loc theo goi that (`normalizeVietnamese`) + go vong lap hoi sinh `savedStoreProductsRaw` trong `functions/api/sync.ts` & don sach `wcg_admin_store_products_v4` (`14 -> 2`). Live Chrome: chi hien dung 2 goi that (`Shadow Fight 4: Arena-VT...`, `Hiep Khach Hanh`). |
| **B. UX & Portal** | **B3** | Man hinh Scam Risk nhay do `PEPPER_SALT: Missing` | ✅ Da xu ly | State khoi tao `null` trong `ScamRiskModule.tsx`; live ca 2 domain xac nhan `pepper_salt_configured: true`, `pepper_fingerprint: "598598ed"`. |
| **B. UX & Portal** | **B4 / §3** | Cung tai khoan Admin bi tu choi tren `universal-mall-shop/en/admin` | ✅ Da xu ly | Bo sung xac thuc uy quyen noi bo co chu ky `X-Internal-Auth-Hop-Proof` (timeout `5s`, chong de quy `X-Internal-Auth-Hop: 1`, `0` log loi kep) cho `ADMIN`/`SUPER_ADMIN` trong `functions/api/auth/login.ts`. Kiem chung live API (`docs/live_b4_dual_admin_auth.log`) & UI Chrome: cung tai khoan Admin dang nhap `200 OK` tren CA `admin-universal-mall.pages.dev` va `universal-mall-shop.pages.dev/en/admin`. |
| **B. UX & Portal** | **B5 / §4** | Trang login Admin con 2 loi console CSP inline style | ✅ Da xu ly | Chuyen toan bo `style=` / `.style.*` trong `index.html` va `src/services/crossOriginSync.ts` sang class CSS trong `src/index.css`; gop 1 quy tac `/sync-bridge*` duy nhat kem `! X-Frame-Options`, `! Content-Security-Policy` va `style-src 'self'` trong `public/_headers`. Live Chrome: `cspHeaderCount = 1`, `cspViolations = []`, `consoleErrors = []`. |
| **B. UX & Portal** | **B6** | Bao loi console `401` tu `/api/sync` o trang dang nhap | ✅ Da xu ly | Chan `fetchFromCloudflareKV()` khi chua co phien Admin trong `adminDataService.ts`; live Chrome trang Admin: `failedHttp=[]`, `consoleErrors=[]`. |
| **B. UX & Portal** | **B7 / §1** | SePay nen tang luu san `TPBank 10004681879` khi chu san chua dien | ✅ Da xu ly | Xoa toan bo hang mac dinh `10004681879` / `TPBank` / `SEPAY_KEY_MUSE_ACTIVE`, sua `PUT /api/admin/sepay/config` cho phep xoa sach key & ep `isConnected: false` khi thieu thong tin, bo nhanh CORS fake-success trong `testSePayApiKey` (chuyen qua `/api/admin/automation/test`), chay Migration `0073`. Live Admin `#/sepay` & API ca 2 mien xac nhan trong hoan toan (`isConnected: false, bankName: "", accountNumber: "", hasApiKey: false`). |
| **B. UX & Portal** | **B8 / §5** | Cat chu (`…`) tai Sidebar, Legend bieu do & Bang Don hang | ✅ Da xu ly | Thay `truncate` bang `break-words` tai `AdminSidebar.tsx`, `MultiLineAnalyticsChart.tsx` va `OrdersModule.tsx` (`table-fixed w-full`, tong cot `18%+24%+28%+14%+16%=100%`). Live Chrome `1366×768`: `0` `.truncate`, `overflowPx = 0`. |
| **B. UX & Portal** | **B9** | Bang Don hang nhay `0` truoc khi tai xong | ✅ Da xu ly | Giu nguyen trang thai `...` / skeleton truoc khi tai xong trong `OrdersModule.tsx`. |
| **B. UX & Portal** | **B10** | Thanh tim kiem Sidebar Admin khong khop tu khoa EN | ✅ Da xu ly | Mo rong bo tu khoa tim kiem song ngu VI/EN trong `AdminSidebar.tsx`. |
| **B. UX & Portal** | **B11** | Nut `"Re-check Now"` bi vo hieu hoa khong ro ly do | ✅ Da xu ly | Ap dung `aria-disabled="true"` + `aria-describedby` va handler giai thich ly do trong `src/components/seller/SellerCenterView.tsx` (hieu chinh §10f: khong nam o `ScamRiskModule.tsx`). |
| **B. UX & Portal** | **B12** | Mo Gio hang bi tre spinner kiem tra rui ro | ✅ Da xu ly | `useShopRiskCheck.ts` chay SWR 60s co tai xac thuc nen + fail-closed `ShopRiskRetry`. |
| **B. UX & Portal** | **B13 / §7** | Gio hang con 2 thumbnail test `"600 x 600"` / khoi do & doi soat D1 | ✅ Da xu ly | Migration `0073` xoa `6` dong `cart_items` mo coi, `2` dong `seller_media_assets` mo coi, `1` dong `seller_sepay_configs` mo coi va `12` goi test cu trong `wcg_admin_store_products_v4`; `/api/cart` & `cartService.ts` tu tia san pham da xoa + dong bo anh that. Doi soat live D1 & UI: `members = 3`, `sellers = 2`, `seller_products = 2`, `signals = 0`, `queue = 0`, `cart_items = 0`. |
| **B. UX & Portal** | **B14** | Giu an toan dich vu chua gan key that | ✅ Bao toan | Giu che do fallback an toan cho `GEMINI_API_KEY`, SMTP va trang thai `SOON` cua ZaloPay/VNPay. |
| **C. Hardening** | **C-A2 / §6** | Bang chung live duong tu choi `PHONE`-only | ✅ Da xu ly | Kiem chung live E2E khep kin (`docs/live_ca2_phone_verify.log`): tao goi thu **`sprod_1796397750586_g0bn9`** voi mo ta dung `"SDT: 09012041235"` (khong kem STK) tren shop thu `sel_1796397744482_0aypb` → bi tu choi ngay **`status: "REJECTED"`** voi co `["SCAM_IDENTIFIER_MATCH_IN_LISTING", "SCAM_IDENTIFIER_MATCH_PHONE"]` (khong co `BANK_ACCOUNT`), sau do xoa sach trong `finally` (`0` ton du). |
| **C. Hardening** | **C-A5 / §7** | Xoa sach du lieu test ton du trong D1 `47webdanganh` | ✅ Da xu ly | D1 that giu dung **3** thanh vien that (`100%` PBKDF2 `hlen=127`), **2** gian hang that, **2** goi `seller_products` that, **0** `scam_identifier_reports`, **0** `risk_review_queue`, **0** `cart_items`, **0** `seller_sepay_configs` (`docs/d1_cleanup_and_counts.log`). |
| **C. Hardening** | **C-A8 / §8** | Go hoan toan nhanh fallback SHA-256 trong `login.ts` | ✅ Da xu ly | Xac nhan tren D1 that `legacy_sha256_cnt = 0` (`pbkdf2_cnt = 3`, `hlen = 127`), sau do go hoan toan nhanh fallback SHA-256 khoi `functions/api/auth/login.ts` (`19/19 PASS` trong `test_post_2460494_auth_csp.ts`, `LEGACY_PEPPER_MIGRATION_ONLY_MATCHES=0` trong `docs/rule10_scan.log`). |
| **C. Hardening** | **C-A10 / §10** | Xuat log tho truc tiep tren dung commit cuoi & cay sach | ✅ Da xu ly | Toan bo `docs/*.log` duoc xuat bang redirect pipe truc tiep tren checkout sach cua commit cuoi **`8fb594a`** (`0` canh bao dirty-tree trong `docs/deploy_all.log`). |
| **C. Hardening** | **C-B2** | Khang dinh `<html lang="vi|en">` trong release gate | ✅ Da xu ly | `renderSeoHtml` doi `<html lang="en">` tren `/en/` va khoa kiem tra tu dong trong `scripts/verify-pages-release.mjs` (`PRODUCTION_VERIFY_EXIT=0` tren `8fb594a`). |
| **C. Hardening** | **C-B3/B4** | Test retry hook & anh minh chung giao dien retry | ✅ Da xu ly | `test_shop_risk_retry_hook.ts` + `test_cart_risk_browser.mjs` (Chrome thuc VI & EN PASS tren `8fb594a`). |
| **C. Hardening** | **C-B5** | Test loi giua chung `db.batch` khi tat toan SePay | ✅ Da xu ly | Ca injection loi giua chung `db.batch` + rollback nguyen tu trong `test_seller_direct_sepay.ts` (**37/37 PASS**). |

---

## 2. Huong Dan Cam-La-Chay (Plug-and-Play) Khi Bat Dau Van Hanh That

He thong hien dang o trang thai **ngat ket noi sach 100%** cho cong thanh toan nen tang (khong chua bat ky STK hay khoa mau nao). Khi bat dau van hanh that, chu san chi can nhap thong tin that:

### 2.1. Ngan Hang & Cong Thanh Toan SePay (Tu Dong Xac Nhan Don & Nap Core)
1. **Qua giao dien Admin (`https://admin-universal-mall.pages.dev/admin#/sepay`)**:
   - Dien **Ngan hang**, **So tai khoan**, **Chu tai khoan**, **Tien to noi dung CK** (`UM`), **SePay API Key** that va bat **Kich hoat ket noi** → bam **Luu**.
   - Bam **Kiem tra API Key** de xac thuc truc tiep qua may chu (`/api/admin/automation/test`, khong tu y ghi de cau hinh khi chua bam Luu).
2. **Qua Cloudflare Pages Secrets (Tuy chon uu tien cao hon)**:
   - Thiet lap bien `SEPAY_API_KEY` trong cai dat bien moi truong cua `universal-mall-shop` va `admin-universal-mall`.
3. **URL Webhook dan vao bang dieu khien SePay**:
   - Webhook San: `https://universal-mall-shop.pages.dev/api/webhooks/sepay`
   - Webhook SePay truc tiep tung Gian hang: `https://universal-mall-shop.pages.dev/api/webhooks/sepay/seller/<sellerId>`

### 2.2. Don Vi Van Chuyen (GHTK / GHN / Viettel Post)
1. **Qua giao dien Admin (`https://admin-universal-mall.pages.dev/admin#/orders` → `GET/PUT /api/admin/shipping/config`)** hoac **Cloudflare Pages Secrets** (`GHTK_API_TOKEN`, `GHN_API_TOKEN`, `GHN_SHOP_ID`, `VIETTEL_POST_TOKEN`, `SHIPPING_WEBHOOK_SECRET`).
2. **URL Webhook Doi tac Van chuyen**:
   - GHTK: `https://universal-mall-shop.pages.dev/api/webhooks/shipping/ghtk`
   - GHN: `https://universal-mall-shop.pages.dev/api/webhooks/shipping/ghn`
   - Viettel Post: `https://universal-mall-shop.pages.dev/api/webhooks/shipping/vtp`

---

## 3. Bang Chung Kiem Chung Thuc Te Tren Commit Cuoi `8fb594a` (Trich Xuat Tu Dong Tu Log Tho)

### 3.1. Bo Kiem Thu & Chot Chan Chat Luong (Chay Sau Commit `8fb594a` Luc `15:16:27Z`)
- **Toan bo 28 Suite `npm test` + Browser `test_cart_risk_browser.mjs`** ([`docs/test_suite_full.log`](test_suite_full.log), chay `15:17:12.521Z`–`15:18:20.993Z` tren `HEAD = 8fb594ab72c7beda522d824bd8363a0bab8ac73f`): **`exit 0` — 28/28 suite PASS + Chrome VI/EN PASS**, gom:
  - `test:post-2460494-sepay-cart`: **`27/27` PASS** (§1 SePay purge & hardening, Migration `0073`, §7 cart pruning & chan hoi sinh `storeProducts`)
  - `test:post-2460494-auth-csp`: **`19/19` PASS** (§8 go SHA-256 fallback, §3 signed `X-Internal-Auth-Hop-Proof`, §4 zero inline style & single `/sync-bridge*` CSP)
  - `test:post-2460494-ui-polish`: **`5/5` PASS** (§2 LIFO `useModalEscape` + `z-[70]` header + `sm:pt-[180px]`/`sm:pt-[174px]`, §5 `break-words` & Rule 9 `100%`)
  - `test:seller-sepay` (`37/37`), `test:scam-risk` (`8/8`), `test:scam-risk-queues` (PASS), `test:shipping-carriers` (PASS), `test:master-api-key` (`8/8`), `test:e2e-wrangler-messages` (`14/14`), `test:e2e-wrangler-trust` (PASS).
- **Bao mat Rule 10 & Grep `LEGACY_PEPPER_MIGRATION_ONLY`** ([`docs/rule10_scan.log`](rule10_scan.log), `253 B`): **`TOTAL_VIOLATIONS=0`**, **`LEGACY_PEPPER_MIGRATION_ONLY_MATCHES=0`**.
- **Song ngu i18n Guard** ([`docs/i18n_full_check.log`](i18n_full_check.log), `2.656 B`): **`50/50` file PASS, `0` chuoi tieng Viet ghi cung**.
- **TypeScript (Ghi ro pham vi theo Rule 14 Gate 4 & §10a)**:
  - `npx tsc -p tsconfig.homepage.json --noEmit` ([`docs/tsc_homepage_check.log`](tsc_homepage_check.log)): **`0` loi (`exit 0`, `0 B`)**.
  - `tsc --noEmit` ([`docs/tsc_full_check.log`](tsc_full_check.log), `238.652 B`): chinh xac **`1.615` dong `error TS`** toan repo (giam tu **`1.639`** dong thuc te o `2460494`; gom **`428`** dong `TS6133` bien/import cu chua dung o cac module lich su, **`0` loi** tren toan bo cac file sua moi).
- **Build Sach & Lean Guard** ([`docs/build_full_check.log`](build_full_check.log) & [`docs/lean_guard_check_success.log`](lean_guard_check_success.log)): **`exit 0`**, `Injected Build ID: 8fb594a`, **Pre `5/5` + Post `4/4` = `9/9 PASS` (`0` warnings, `0` failures)** — `AdminApp 575.92 KB` (`< 600 KB`), `dist/_worker.js 7.97 MB` (`<= 10.00 MB`), `dist/ 70.85 MB` (`<= 85.00 MB`).

### 3.2. Trien Khai Cay Sach, D1 Migration `0073` & Kiem Chung Live (`8fb594a`)
- **D1 Remote Migration Verify** ([`docs/d1_migration_verify.log`](d1_migration_verify.log)): **`schema_migrations total=73`**, `has_0072=true`, `has_0073=true`.
- **D1 Ground Truth & Hygiene** ([`docs/d1_cleanup_and_counts.log`](d1_cleanup_and_counts.log)): `legacy_sha256_cnt = 0`, `pbkdf2_cnt = 3` (`hlen = 127`), `members = 3`, `sellers = 2`, `seller_products = 2`, `scam_identifier_reports = 0`, `risk_review_queue = 0`, `cart_items = 0`, `seller_sepay_configs = 0`, `wcg_admin_store_products_v4 = 2` goi that (`0` goi test).
- **Clean-Tree Pages Deploy** ([`docs/deploy_all.log`](deploy_all.log)): **`exit 0`, `0` canh bao uncommitted/dirty-tree**; GitHub Actions CI run `#47364237511` tren `8fb594a` dat `conclusion: "success"`.
- **Release Gate & 5-Sample Health Latency** ([`docs/live_endpoints_verify.log`](live_endpoints_verify.log)): **`PRODUCTION_VERIFY_EXIT=0`** (`X-Build-Id: 8fb594a`, `/` `htmlLang="vi"`, `/en/` `htmlLang="en"`, `shop_health d1_ms = 22–32 ms`, `admin_health d1_ms = 10–17 ms`).
- **Live E2E Proofs**:
  - [`docs/live_b4_dual_admin_auth.log`](live_b4_dual_admin_auth.log): SePay ca 2 mien trong/ngat ket noi; dang nhap Admin thanh cong `200 OK` tren ca 2 mien (`0` log `LOGIN_FAILED` kep).
  - [`docs/live_ca2_phone_verify.log`](live_ca2_phone_verify.log): goi thu `sprod_1796397750586_g0bn9` (`"SDT: 09012041235"`) bi `REJECTED` voi co `SCAM_IDENTIFIER_MATCH_PHONE` va xoa sach ve `0` trong `finally`.
  - [`docs/live_a5_scamer_isolation.log`](live_a5_scamer_isolation.log): commit `c1f977d` chi cham `apps/scamer/**` kich hoat `0` workflow GitHub Actions va `0` lan deploy lai Mall (`X-Build-Id` giu nguyen `8fb594a`).
- **Kiem chung truc quan Chrome `1366×768`** ([`docs/visual_evidence/post_2460494_04_12/`](visual_evidence/post_2460494_04_12/)): `7` anh WebP (`21.94–88.42 KB`, tat ca `<= 350 KB`) + `phase2_live_audit_results.json` xac nhan `overflowPx = 0`, `consoleErrors = []`, `cspViolations = []`.

---

## 4. Huong Dan Khoi Phuc An Toan (Neu Can)

```bash
git revert --no-commit 8fb594a a68f947
git commit -m "revert: rollback post-2460494 mall hardening (04/12)"
npm run deploy:all
```
