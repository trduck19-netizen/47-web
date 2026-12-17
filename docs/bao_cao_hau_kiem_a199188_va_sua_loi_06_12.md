# Bao Cao Hau Kiem & Sua Loi Dot `a199188` / `d8e4994` → `387393f` (06/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

## 1. Tom Tat Phat Hanh, Quyet Dinh Da Chot & Ranh Gioi An Toan
- **Nen doi chieu:** `d8e4994` (ma live truoc do `a199188`).
- **Cac quyet dinh nghiep vu & ky thuat da khoa theo Ke hoach v2:**
  1. **Phuong an `1B` cho `K2` (`A1`):** Dong goi day du ban va ma nguon/CLI (`wcg_catalog_epoch_v1`, rao nguyen tu su ton tai trong `wcg_admin_store_products_v4`, chay qua Wrangler D1 `--file`, tach Moc 1 / Moc 2 `--retry-cache`) va kiem chung toan bo kich ban ghi/hoan tac tren **Cloudflare D1 cuc bo co lap (`--d1-local-persist`)**. Tren **D1 production**, giu nghiem o che do xem truoc `--dry-run` (`mutations_executed: 0`, mo ta live giu nguyen `'k'` va `'a'`).
  2. **Phuong an `2A` cho Huy hieu doi tac (`A5`):** Giu nguyen huy hieu chung nhan `"Da xac minh"` (VI) / `"Verified"` (EN) tren giao dien live; bao luu nguyen ven moi cho noi ve `diem uy tin` (`reputation_score`) va giu nguyen khong chinh sua cac bang chung lich su. Dong bo doi xung 1:1 nhan chip P2P trong Admin: EN `"Allowed"` / `"Not allowed"` ↔ VI `"Da cap quyen"` / `"Chua cap quyen"`.
  3. **Pham vi doi soat chi doc `§C` (Chi Mall & Admin — `0` truy van Scamer):** Chi kiem tra cac hang muc Mall & Admin (`C1–C10`, gom phan SePay cua `C5` cu, cot `sellers.suspended_from_status` cua `C7` cu, kiem tra tien to dung pham vi `sepayfix-buyer-20261204` cua `C8` cu va header CSP trang dang nhap Admin cua `C10` cu). **Khong thuc hien bat ky truy van hay chinh sua nao len `apps/scamer/**`, `shop_identifier_links`, `scam_identifier_reports` (`scamerQueriesExecuted = 0`).**
- **Chuoi 7 commit ma nguon nguyen tu tren nhanh `main` (`d8e4994` → `387393f`):**
  1. `e3be98c` — `fix(voucher): enforce schema-independent in-batch entry/exit invariants in releasePlatformVoucherAtomic (A2)`
  2. `69cb65d` — `fix(digital-watch): propagate cron cursor read/save errors, wrap outer try/catch & remove dead branch (A8)`
  3. `bff076e` — `fix(peer-market): enforce strict full-field config validation across D1/API/UI & align VI/EN badge meaning (K7, A5)`
  4. `f39ff8e` — `fix(storefront): hold async reviews focus restoration, guard manual Tab/pointer moves & add error retry (M5)`
  5. `012d739` — `fix(ui): add StoreView category tab testids & clarify Dashboard chart period vs all-time top-ups (A6, A7)`
  6. `b90cbc8` — `chore(release): harden K2 Wrangler --file CLI, expand Mall K3 forensics, write release_metrics JSON & add Suite #46`
  7. `387393f` — `fix(peer-market): remove unused getSettingD1 import to keep tscPass2 at 1601`
- **Phoi hop mot duong trien khai duy nhat voi GitHub Actions CI (`Muse §5`):**
  - Day `387393f` len `origin/main` truoc khi upload Pages.
  - Theo doi GitHub Actions `.github/workflows/ci-deploy-pages.yml` run **`47616269701`** tren `387393f`:
    - Job `Test & Clean Build` (`ubuntu-latest`, Node 24, 46 bo test): **`completed / success`**.
    - Job `Deploy Cloudflare Pages & Verify X-Build-Id`: dung dung tai buoc cong D1 truoc upload (`Apply & Verify Shared D1 Schema`, `code: 7403`, thuoc muc `§B2` cho chu so huu), ca 2 buoc upload Pages deu `skipped` (**`0` upload Pages tu CI**).
  - Kiem tra trang thai `.github/workflows/billing-sweep-cron.yml`: run gan nhat **`47587449968`** (`2026-12-06T00:22:57Z`) van `failure` tai buoc goi endpoint Cron do muc `§B6` (`CRON_SECRET` khop giua GitHub Secrets va Cloudflare Pages) dang cho chu so huu cau hinh.
- **Moi truong Production sau khi trien khai goi `dist/` duy nhat da xac thuc (manifest SHA-256 `de1eec0c8cf3721b375919de769d85e6761bb51e8c3325a64b5811f407cf8b2e`):**
  - Web Khach: `https://universal-mall-shop.pages.dev` (ban `85ce14a2`, `X-Build-Id: 387393f`, `shop_d1_ms: 8–11 ms`, mau `[11,11,8,9,8]`)
  - Web Quan Tri: `https://admin-universal-mall.pages.dev` (ban `e2a9d3c5`, `X-Build-Id: 387393f`, `admin_d1_ms: 7–8 ms`, mau `[7,7,7,8,7]`)
  - Shared D1 (`47webdanganh`): `schema_migrations total=79` (**`0` migration D1 moi**, `D1_MIGRATE_VERIFY_EXIT=0`).
- **Ranh gioi an toan bao toan tuyet doi:**
  - `0` thay doi trong `apps/scamer/**` va `0` truy van bang tin hieu Scamer.
  - Khong xoay/thu hoi khoa chu D1 `key_system_master`.
  - Giu nguyen **TAT toan bo 7 co tinh nang hang so** va **TAT toan bo 3 cong tac P2P Pilot** tren production live.
  - Phuong an `1B`: `mutations_executed = 0` tren D1 live cho `K2`.
  - Khong tu dung bat ky hang muc nhom `§B` nao cho chu so huu (`B1`–`B12`).

---

## 2. Ket Qua Chi Tiet Tung Hang Muc (`M5`, `K2/A1`, `A2`, `K3/A3`, `A4`, `K7`, `A5`, `A6`, `A7`, `A8`)

| Ma | Hang muc | Commit & Tep chinh | Bang chung kiem chung thuc te |
|---|---|---|---|
| **Muse M5** | Giu cho khoi phuc focus bat dong bo khu vuc Danh gia, chong cuop focus khi nhan `Tab`/chuot thu cong & them nut Thu lai khi loi API | `f39ff8e` — [`src/utils/authReturnContext.ts`](../src/utils/authReturnContext.ts), [`src/App.tsx`](../src/App.tsx), [`src/components/ProductReviewsSection.tsx`](../src/components/ProductReviewsSection.tsx), [`src/components/ProductDetailModal.tsx`](../src/components/ProductDetailModal.tsx), `vi.json`, `en.json` | Gan `productId + nonce` vao `ProductRestoreFocusRequest`, bo `desktop-buy`/`mobile-buy` khoi danh sach chon cua `'reviews'`, bao trang thai `'loading' \| 'ready' \| 'error'` kem `AbortController`, them `[data-auth-trigger="reviews-retry"]` va `[data-auth-trigger="reviews-heading"]` (`tabIndex={-1}`), toan bo hook dat phia tren `return null`. Chrome CDP fixture (`VISUAL_CDP_VERIFY_EXIT=0`) xac nhan du 8 kich ban (tre 700ms VI `1366×768` dong `X` + `Shift+Tab`, EN `390×844` `Escape` + `Tab`, dang nhap co quyen danh gia → `reviews-input`, khong quyen → `reviews-heading`, nhan `Tab` thu cong luc dang tai khong bi cuop focus, loi `500` → `reviews-retry` → phuc hoi ve `reviews`, doi nhanh san pham `pA → pB` khong nhieu, nut Mua giu nguyen). Chrome CDP **live** tren `387393f` xac nhan VI `1366×768` & EN `390×844` tra focus dung ve `[data-auth-trigger="reviews"]` (`0` roi ve nut Mua). |
| **Koda K2 / A1** | Dung khoa `wcg_catalog_epoch_v1`, rao nguyen tu `wcg_admin_store_products_v4`, chay qua Wrangler `--file` & tach Moc 1 / Moc 2 (`Phuong an 1B`) | `b90cbc8` — [`scripts/update-real-products-descriptions.mjs`](../scripts/update-real-products-descriptions.mjs), [`scripts/tests/test_post_a199188_handoff_fixes.ts`](../scripts/tests/test_post_a199188_handoff_fixes.ts), [`docs/k2_update_descriptions_06_12_preview.log`](k2_update_descriptions_06_12_preview.log) | Kiem chung truc tiep tren **Cloudflare D1 cuc bo co lap (`--d1-local-persist`)** qua dung duong CLI `wrangler d1 execute --local --file` (`K2.1` + `K2.2`): (a) thieu muc trong `wcg_admin_store_products_v4` → hoan tac nguyen tu 100%, (b) sua xen giua 1 dong → hoan tac 100%, (c) apply sach cap nhat ca 3 noi + doi `wcg_catalog_epoch_v1` lam mat hieu luc ETag `/api/sync-lite` & cap nhat `/api/products/[id]` trong khi giu nguyen gia `90/99` & `9/99`, (d) loi mang lam moi cache tra `exit 3` ma khong bao sai Moc 1 roi chay `--retry-cache` tra `exit 0`, (e) `--rollback` dao nguoc sach & tu huy neu seller sua sau apply. Tren D1 live chi chay `--dry-run` (`mutations_executed: 0`, giu `'k'` va `'a'`). |
| **A2** | Rao bat bien vao/ra doc lap schema ngay trong `db.batch()` cua `releasePlatformVoucherAtomic` | `e3be98c` — [`functions/services/voucher_helper.ts`](../functions/services/voucher_helper.ts), [`functions/services/pay_core_reaper_service.ts`](../functions/services/pay_core_reaper_service.ts) | Thay toan bo `SET status = CASE ... ELSE NULL END` bang rao vao & ra `SELECT CASE WHEN ... THEN 1 ELSE json('...') END` tren ca 5 nhanh tham so; bo doc xac minh ngoai batch tranh bao loi gia sau commit; bo sung `voucherReleased=${vr.released}` vao log Reaper. Test `A2.1` kiem chung tren bang SQLite cho phep `status NULL` + tiem TOCTOU giua `SELECT` va `BEGIN IMMEDIATE` → hoan tac 100%, `status` giu nguyen `'COMPENSATING'` (khong bao gio bien thanh `NULL`) (**PASS**). |
| **Koda K3 / A3** | Mo rong dieu tra D1 chi doc cho gia gach Hiep Khach Hanh len 11 nhom bang Mall (`0` Scamer, `0` PII) | `b90cbc8` + cap nhat ten cot doc D1 — [`scripts/audit-k3-hkh-forensics.mjs`](../scripts/audit-k3-hkh-forensics.mjs), [`docs/k3_hkh_price_d1_forensics.log`](k3_hkh_price_d1_forensics.log) | In nguyen van cau lenh SQL ngay tren tung ket qua cho ca **11 nhom nguon Mall** (`Q1` `seller_products`, `Q2` `store_products`, `Q3` `wcg_admin_store_products_v4`, `Q4–Q5` `security_logs` quy doi gio VN↔UTC, `Q6` `seller_vouchers`, `Q7` `vouchers`, `Q8` `digital_bundle_campaigns`/`items` & `digital_offer_links`, `Q9` `sponsored_campaigns`, `Q10` `escalating_price_resets`/`first_purchase_resets`/`products`/`product_variants`, `Q11` cau hinh marketing `system_settings`). Xac nhan `hkh_price_override = null` va ghi ket luan dung pham vi du lieu D1 da kiem (`K3_D1_FORENSICS_EXIT=0`). |
| **A4** | Xuat tep JSON `docs/release_metrics_<sha>.json` lam can cu doi chieu `leanMatchesDeployExact` | `b90cbc8` — [`scripts/extract-release-metrics.mjs`](../scripts/extract-release-metrics.mjs), [`docs/release_metrics_a199188.json`](release_metrics_a199188.json), [`docs/release_metrics_387393f.json`](release_metrics_387393f.json) | Bo sung co `--write` xuat tep UTF-8 JSON luu trong repo; cap nhat chu thich nguon cho dot `a199188` tai [`docs/bao_cao_hau_kiem_4b4e86c_va_sua_loi_06_12.md`](bao_cao_hau_kiem_4b4e86c_va_sua_loi_06_12.md) va [`CHANGELOG.md`](../CHANGELOG.md) tro thang toi [`docs/release_metrics_a199188.json`](release_metrics_a199188.json) (`leanMatchesDeployExact: true`), dong thoi sinh [`docs/release_metrics_387393f.json`](release_metrics_387393f.json) (`leanMatchesDeployExact: true`). |
| **Koda K7 & A5** | Kiem dinh schema day du 6 truong cau hinh P2P o ca 3 tang (D1/API/UI) & dong bo nhan chip VI/EN + giu `"Da xac minh"` (`Phuong an 2A`) | `bff076e`, `387393f` — [`functions/services/peer_trade_service.ts`](../functions/services/peer_trade_service.ts), [`functions/api/admin/peer-market/[[path]].ts`](../functions/api/admin/peer-market/%5B%5Bpath%5D%5D.ts), [`src/admin/utils/peerMarketAdminState.ts`](../src/admin/utils/peerMarketAdminState.ts), [`src/admin/modules/PeerMarketModule.tsx`](../src/admin/modules/PeerMarketModule.tsx), `vi.json` | Tach `UNINITIALIZED` vs `CORRUPT_DATA` vs `READ_ERROR`; luong cong khai fail-closed (khong bao gio ep `"false"` thanh `true`); Admin `GET /config` tra `500` khi hong du lieu; Admin `POST/PUT/PATCH /config` tra `400` voi `0` ghi D1 khi bat ky truong gui len nao sai kieu/bien nhung van cho phep partial patch hop le; UI kiem du 6 truong. Chip P2P dong bo `"Allowed"` / `"Not allowed"` ↔ `"Da cap quyen"` / `"Chua cap quyen"`. Test `K7.1`/`K7.2` + Chrome CDP `1280×720` (`0` POST khi loi schema, `1` POST sau Retry hop le, `overflowPx = 0`) **PASS**. |
| **A6** | Gan `data-testid` on dinh cho dai the danh muc `StoreView` & xac minh bam loc tren `/en/store` va `/vi/store` | `012d739` — [`src/components/StoreView.tsx`](../src/components/StoreView.tsx), [`docs/visual_cdp_verify_387393f.log`](visual_cdp_verify_387393f.log) | Bo sung `data-testid="store-category-tabs"`, `data-testid="store-category-tab"`, `data-category-id`. Chrome CDP tren live `387393f` xac nhan `/en/store` & `/vi/store` khop 1:1 `9` the (`enDigitalGoodsTabCount = 1`, `viDigitalGoodsTabCount = 1`), bam the dat `aria-pressed="true"` va hien thi dung cac goi hang so that. |
| **A7** | Tach ro nhan `"Nap vi (luy ke)"` dau trang Dashboard voi `"Tong 7/14/30 ngay"` tren the chi so bieu do | `012d739` — [`src/admin/modules/DashboardModule.tsx`](../src/admin/modules/DashboardModule.tsx), [`src/admin/components/MultiLineAnalyticsChart.tsx`](../src/admin/components/MultiLineAnalyticsChart.tsx) | Chip dau trang ghi ro `"Nap vi (luy ke): ..."` / `"Wallet Top-ups (all-time): ..."`; the chi so bieu do ghi `"Tong 7 ngay"` / `"Tong 14 ngay"` / `"Tong 30 ngay"` (`7d/14d/30d Total`) thay vi `"Tong ky"`. Chrome CDP fixture xac nhan `80.000 Core` luy ke dau trang doi chieu chinh xac voi `0 Core` (`7d`), `15.000 Core` (`14d`), `80.000 Core` (`30d`). |
| **A8** | Truyen loi doc/luu con tro Cron San ma, boc `try/catch` ngoai cung & don nhanh chet | `69cb65d` — [`functions/services/digital_watch_service.ts`](../functions/services/digital_watch_service.ts), [`scripts/tests/test_post_a199188_handoff_fixes.ts`](../scripts/tests/test_post_a199188_handoff_fixes.ts) | Tach chua khoi tao con tro voi loi doc/JSON hong (`WATCH_CURSOR_READ_FAILED` / `WATCH_CURSOR_CORRUPT`), truyen loi luu con tro `WATCH_CURSOR_SAVE_FAILED` ra `ok: false` ma van giu so `notified` da commit, boc `try/catch` ngoai cung va xoa nhanh `if/else` trung lap. Test `A8.1` kiem du ca 4 kich ban loi/khoi tao (**PASS**). |

---

## 3. Bang Chung 8-Gate Clean-Worktree & Trien Khai (`387393f` — 100% Trich Xuat Tu Dong)
Nguon trich xuat truc tiep tu [`docs/release_verification_summary.json`](release_verification_summary.json) va [`docs/release_metrics_387393f.json`](release_metrics_387393f.json):
- **8-Gate Clean-Worktree (`SHA=387393f`, `fullSha=387393ff7317b9f8914aedc9cdc7e78e084630ee`):**
  - `cleanWorktree=true`, `publicEnvKeys=["VITE_TURNSTILE_SITE_KEY"]`, **`DIRTY_FILES=0` tren ca `8/8` cong (`passedGatesCount=8`, `failedGatesCount=0`, `skippedGatesCount=0`)**.
  - `startedAt`: `2026-12-06T06:02:05.635Z` → `finishedAt = timestamp`: `2026-12-06T06:06:09.240Z` (sau Gate 8 `06:06:03.823Z`).
  - `1/8 tscPass1`: `exitCode=0` ([`docs/tsc_check_success.log`](tsc_check_success.log))
  - `2/8 tscPass2`: `totalErrors=1601` (`baselineCurrent=1601`, `deltaVsCurrentBaseline=0`, `baselineGatePassed=true`, `tscFullExitCode=2`, `deltaVsA3f59aa=-11`; [`docs/tsc_full_check.log`](tsc_full_check.log)) — *pham vi*: bo kiem thu phat hanh dat 100%, kiem kieu toan repo giu nguyen moc no lich su `1.601` (`0` loi moi; o lan chay thu tren `b90cbc8` cong nay da bat chinh xac `+1` bien `getSettingD1` khong dung va da duoc don tai `387393f`).
  - `3/8 check:rule10`: `exitCode=0`, `TOTAL_VIOLATIONS=0` ([`docs/rule10_secrets_check.log`](rule10_secrets_check.log))
  - `4/8 check:i18n`: `exitCode=0`, `73/73` file sach ([`docs/i18n_check.log`](i18n_check.log))
  - `5/8 check:lean`: `exitCode=0`, `9/9 PASS` — **`AdminApp-mAUkFJOY.js | 608743 B | 594.48 KiB`** (`sha256: 1c15f722972e...`), **`_worker.js | 7286323 B | 6.95 MiB`** (`sha256: ea9586c80fa5...`), **`dist/ | 2571 files | 74298909 B | 70.86 MiB`** ([`docs/lean_check.log`](lean_check.log))
  - `6/8 npm test`: `exitCode=0`, **`46/46` suites (`191` checkmarks passed, `0` failed)** — gom `test:post-84465ed-handoff` (`10/10`), `test:post-4b4e86c-handoff` (`8/8`) va bo moi `test:post-a199188-handoff` (`7/7`) ([`docs/test_suite_full.log`](test_suite_full.log))
  - `7/8 cartRiskBrowser`: `exitCode=0`, `PASS vi` & `PASS en` ([`docs/cart_risk_browser.log`](cart_risk_browser.log))
  - `8/8 utf8LogGuard`: `exitCode=0`, `selfLogEncoding="UTF-8"` ([`docs/utf8_log_guard.log`](utf8_log_guard.log))
- **Trien khai & Hau kiem Live (`387393f`, 100% UTF-8):**
  - Deploy: [`docs/deploy_all_387393f.log`](deploy_all_387393f.log) & [`docs/release_metrics_387393f.json`](release_metrics_387393f.json) (`DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true`, `DIST_MANIFEST_DIGEST=de1eec0c8cf3721b375919de769d85e6761bb51e8c3325a64b5811f407cf8b2e`, **`leanMatchesDeployExact=true`**, `UTF8_LOG_GUARD_EXIT=0`, `D1_MIGRATE_VERIFY_EXIT=0`, `DEPLOY_SHOP_UPLOADED=102`, `DEPLOY_ADMIN_UPLOADED=102`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`).
  - Release Verify: [`docs/verify_pages_release_387393f.log`](verify_pages_release_387393f.log) (`PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=387393f` ca 2 mien, `shop_d1_ms: 8–11 ms [11,11,8,9,8]`, `admin_d1_ms: 7–8 ms [7,7,7,8,7]`, Queue `/health` `200`).
  - Policy Links: [`docs/verify_policy_links_387393f.log`](verify_policy_links_387393f.log) (`36/36` HTTP `200 OK`).
  - Public Artifacts: [`docs/audit_public_test_artifacts_387393f.log`](audit_public_test_artifacts_387393f.log) (`0` san pham test cong khai).
  - Live & Fixture Chrome CDP: [`docs/visual_cdp_verify_387393f.log`](visual_cdp_verify_387393f.log) (`VISUAL_CDP_VERIFY_EXIT=0`, `consoleErrors=[]`).

---

## 4. Bang Doi Soat Chi Doc §C (`C1–C10`, Chi Mall & Admin — `0` Truy Van Scamer)
Nguon trich xuat truc tiep tu [`docs/live_api_audit_387393f.log`](live_api_audit_387393f.log) (`LIVE_API_AUDIT_EXIT=0`, `allParityPassed: true`, `scamerQueriesExecuted: 0`):

| Ma | Hang muc doi soat chi doc (Mall & Admin) | Ket qua Live (`387393f`) | Trang thai |
|---|---|---|---|
| **C1** | Dong bo `X-Build-Id` & `/api/health` 2 mien Pages | `shop=387393f` (D1 `8–11 ms`), `admin=387393f` (D1 `7–8 ms`) | **PASS** |
| **C2** | Thong ke danh muc `/api/stats` | `593` game / `14.370` tong ma / `12.026` active (`stale=false`, `degraded=false`) | **PASS** |
| **C3** | San pham thu nghiem ton du cong khai (`/api/products`) | `2` san pham that, `0` san pham test cong khai | **PASS** |
| **C4** | 7 co tinh nang hang so (`/api/digital/features`) | Ca `7/7` deu `false` (`offer_compare`, `digital_watch`, `pick_bundle`, `renewal_reminder`, `gift_choice`, `group_buy`, `denomination_mix`) | **PASS** |
| **C5** | 3 cong tac P2P Pilot (`/api/peer-market/config` + D1 `wcg_peer_market_config_v1`) | `enabled=false`, `allow_create=false`, `d1PilotOpenAllSellers=false` | **PASS** |
| **C6** | 2 san pham that (`anhlinh`) & Phuong an `1B` (`0` ghi D1) | Ca `bfar8` (`90/99`, desc `'a'`) va `14zva` (`9/99`, desc `'k'`) tra `seller_status="ACTIVE", seller_verified=true, is_official=false` tren `/api/products`, `/api/products/:id` va `/api/sync-lite` | **PASS** |
| **C7** | Gian hang doi tac `/api/stores/anhlinh` | `id=sel_1795766960320_2612w`, `status=ACTIVE`, `reputation_score=100` | **PASS** |
| **C8** | Bo cuc trang chu & tai tro (`/api/homepage-sections`, `/api/sponsored/active`) | Ca 2 tra HTTP `200` | **PASS** |
| **C9** | Tuyen Cua hang song ngu (`/store`, `/en/store`, `/vi/store`) | HTTP `200`, `9` the danh muc khop 1:1 (`enDigitalGoodsTabCount=1`, `viDigitalGoodsTabCount=1`) | **PASS** |
| **C10** | Hau kiem cac ban va Mall/Admin truoc (SePay fail-closed, `sellers.suspended_from_status`, tien to `sepayfix-buyer-20261204`, CSP trang dang nhap Admin) | `POST /api/webhooks/sepay` khong khoa tra `503` fail-closed; bang `sellers` co cot `suspended_from_status=true`; trang dang nhap Admin co header `Content-Security-Policy` hoat dong; truy van tien to **`sepayfix-buyer-20261204`** (pham vi dung tien to nay tren `members`, `seller_orders`, `wallet_transactions`) tra `0 / 0 / 0` ban ghi | **PASS** |

*Ghi chu pham vi bat buoc:* Toan bo hang muc tin hieu/bao cao/banner Scamer (`apps/scamer/**`, `shop_identifier_links`, `scam_identifier_reports`, `C6`/`C9` cu va phan rui ro shop cua `C5` cu) duoc loai tru hoan toan khoi dot hau kiem nay (`0` truy van). Ket luan ve `sepayfix-buyer-20261204` chi ap dung dung cho tien to da truy van tren 3 bang Mall neu tren.

---

## 5. Trang Thai Nhom §B Cho Chu So Huu (`B1–B12` — Giu Nguyen Khong Tu Y Tac Dong)
- Toan bo nhom `§B` (`B1` don khoa/tai khoan test cu co xac nhan chu so huu, `B2` cap quyen D1 cho `CLOUDFLARE_API_TOKEN` cua GitHub Actions, `B3` bat tinh nang hang so theo tung co, `B4` mo P2P Pilot, `B5` xoay khoa rieng le ngoai `key_system_master`, `B6` dong bo `CRON_SECRET` cho `billing-sweep-cron.yml`, `B7–B12` cong thanh toan/van chuyen/OCR/thuong hieu/duyet cau chu mo ta `K2` tren live) duoc giu nguyen trang 100% cho quyet dinh rieng cua chu so huu.

---

## 6. Huong Dan Khoi Phuc An Toan (Zero Destructive Commands)
- Moi ban sua da duoc tach thanh commit nguyen tu doc lap (`e3be98c`, `69cb65d`, `bff076e`, `f39ff8e`, `012d739`, `b90cbc8`, `387393f`). Neu can hoan tac rieng bat ky ban sua nao ma khong anh huong cac ban sua khac:
  ```bash
  git revert --no-edit <commit_sha>
  node scripts/run-release-verification.mjs --clean-worktree --export-dist dist --manifest-out .verified-dist-manifest.json
  git push origin main
  node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json --log-file docs/deploy_all_<new_sha>.log
  ```
