# Bao Cao Hau Kiem & Sua Loi Dot `4b4e86c` / `6124f6c` → `a199188` (06/12/2026 — Giai Doan A)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

## 1. Tom Tat Phat Hanh & Ranh Gioi An Toan (Phuong An 1 — Giai Doan A)
- **Nen doi chieu:** `6124f6c` (ma live truoc do `4b4e86c`).
- **Chuoi 10 commit ma nguon (tach doc lap theo tung loi de `git revert` tung muc an toan):**
  1. `fe61ba7` — `fix(voucher): fail-closed on missing voucher tables in releasePlatformVoucherAtomic (Muse #3)`
  2. `7e64117` — `fix(digital-watch): classify post-batch read errors separately from deleted rules & pin cursor (Muse #4)`
  3. `6da9aaa` — `fix(storefront): preserve product/package & restore focus across auth cancel/success (Muse #5)`
  4. `44c0cea` — `fix(storefront): enforce server-backed product-seller trust badges & separate promo pills (Muse #6)`
  5. `41578b5` — `fix(storefront): update escrow protection shortcut & vault copy to 48h / 168h (Muse #7)`
  6. `2b78034` — `fix(admin): track independent config/sellers/reports states & lock Save until loaded in PeerMarketModule (Koda #7)`
  7. `c08db9c` — `chore(release): full-file dist manifest, strict tsc 1601 gate, UTF-8 guard, K2/K3 scripts & test suite (Koda #1-#6)`
  8. `2539cde` — `fix: hoist ProductDetailModal focus hooks above early return, wire language in CartDrawerModal & type SearchResultItem trust fields`
  9. `f40acdb` — `fix(deploy): pass space-safe relative dist path to wrangler pages deploy on Windows`
  10. `a199188` — `fix(sync-lite): project server-backed seller_status, seller_verified & is_official into public storeProducts (Muse #6)`
- **Trang thai CI truoc khi deploy (mot duong deploy duy nhat cho moi SHA):**
  - GitHub Actions run `47604828308` tren `a199188`: job `Test & Clean Build` (`ubuntu-latest`, `45/45` suites) **PASS**; job `Deploy Cloudflare Pages` dung dung o cong D1 `code: 7403` (muc §B2 cho chu so huu cap quyen D1 cho token CI — `0` upload Pages tu CI).
- **Moi truong Production (Cloudflare Pages — upload dung 1 goi `dist/` da xac minh qua manifest SHA-256 `8f72c0075b1b1f9ecce7dfcde747d6c40bce32a9f0df0eb67859e00e972edd38`):**
  - Web Khach: `https://universal-mall-shop.pages.dev` (ban `6b055167`, `X-Build-Id: a199188`, `shop_d1_ms: 8–9 ms`, mau `[9,8,8,8,8]`)
  - Web Quan Tri: `https://admin-universal-mall.pages.dev` (ban `84215df7`, `X-Build-Id: a199188`, `admin_d1_ms: 7–10 ms`, mau `[8,8,10,7,8]`)
  - Shared D1 (`47webdanganh`): `schema_migrations total=79` (**`0` migration D1 moi**, `D1_MIGRATE_VERIFY_EXIT=0`).
- **Ranh gioi an toan bao toan tuyet doi:**
  - `0` thay doi trong `apps/scamer/**` (tach khoi pham vi bang §C).
  - Khong xoay/thu hoi khoa chu D1 `key_system_master`.
  - Giu nguyen **TAT toan bo 7 co tinh nang hang so** va **TAT toan bo 3 cong tac P2P Pilot** tren production live.
  - **Giai doan A (`K2`):** `0` lenh ghi du lieu san pham len D1 production (`mutations_executed: 0`); chi xuat tep xem truoc `--dry-run` tai [`docs/k2_update_descriptions_06_12_preview.log`](k2_update_descriptions_06_12_preview.log) cho chu so huu chot cau chu.
  - Khong dung bat ky hang muc nhom §B nao cho chu so huu (`B1`–`B12`).

---

## 2. Ket Qua Chi Tiet Tung Hang Muc (`M3–M7`, `K1–K7`)

| Ma | Hang muc | Commit & Tep chinh | Bang chung kiem chung thuc te |
|---|---|---|---|
| **Muse #3** | Fail-closed khi thieu bang `vouchers` / `voucher_redemptions` trong `releasePlatformVoucherAtomic` | `fe61ba7` — [`functions/services/voucher_helper.ts`](../functions/services/voucher_helper.ts), [`scripts/tests/test_post_84465ed_handoff_fixes.ts`](../scripts/tests/test_post_84465ed_handoff_fixes.ts) | Go bo hoan toan nhanh nuot `/no such table/i`; moi loi truy van kiem dinh deu tra `{ ok: false, released: false, error }` ma khong dong dau `voucher_released_at` / `COMPENSATED`. Test `M1.4` kiem ca thieu `vouchers` lan thieu `voucher_redemptions` qua helper, checkout `pay-core.ts` va `pay_core_reaper_service.ts`, sau do khoi phuc bang & chay lai 2 lan phan biet `released: true` vs `alreadyTerminal: true` (**PASS**). |
| **Muse #4** | Phan tach 3 huong doc hau batch & ghim con tro San ma khi loi doc+ghi dong thoi | `7e64117` — [`functions/services/digital_watch_service.ts`](../functions/services/digital_watch_service.ts), [`scripts/tests/test_post_84465ed_handoff_fixes.ts`](../scripts/tests/test_post_84465ed_handoff_fixes.ts) | Thay `.catch(() => null)` bang `try/catch` ro 3 nhanh: (a) da chuyen khop, (b) quy tac thuc su bi xoa (`curRule === null`), (c) loi doc hau kiem (`verifyReadFailed`) hoac van chua khop → `sawFailure = true`, `failedNotifications += 1`, giu con tro tai `lastCleanRuleId`, ma loi van hanh chuan hoa (`WATCH_NOTIFY_BATCH_AND_VERIFY_READ_FAILED` / `WATCH_NOTIFY_BATCH_FAILED`). Test `M5.2` (8 quy tac `> batch_limit=5`, tiem loi doc+ghi dong thoi, ghim con tro o `dwr_m4_02` & quay vong `dwr_m4_08 → dwr_m4_01`, xoa lanh tinh `dwr_m4_06`, 2 luong song song) **PASS** + Chrome CDP fixture hop thong bao San ma hien dung **1** thong bao. |
| **Muse #5** | Bao toan ngu canh san pham/goi & khoi phuc focus qua `AuthModal` (huy & dang nhap thanh cong) | `6da9aaa`, `2539cde` — [`src/utils/authReturnContext.ts`](../src/utils/authReturnContext.ts), [`src/components/ui/AccessibleModalShell.tsx`](../src/components/ui/AccessibleModalShell.tsx), [`src/components/AuthModal.tsx`](../src/components/AuthModal.tsx), [`src/components/ProductReviewsSection.tsx`](../src/components/ProductReviewsSection.tsx), [`src/components/ProductDetailModal.tsx`](../src/components/ProductDetailModal.tsx), [`src/App.tsx`](../src/App.tsx) | Bo dieu khien tieu thu 1 lan `createAuthReturnController` + `onClose('cancel' \| 'success')`, giu dung 1 `<dialog>` mo, `0` tu dong tao don, mo login tu header tu xoa ngu canh san pham. Fixture Chrome CDP xac nhan Desktop (`1366×768`) & Mobile (`390×844` VI/EN): chon goi 2 `Goi VIP Plus (180)` → mo `AuthModal` → `Escape`/nut `X`/dang nhap thanh cong deu quay lai dung san pham + goi 2 (`Sign In to Buy (VND 180)` / `Buy Now (VND 180)` / `Dang Nhap De Mua (180d)`), focus ve dung nut kich hoat (`desktop-buy` / `mobile-buy` / `reviews`, khong roi ve `BODY`), `0` don tu tao; live Chrome CDP (`a199188`) xac nhan Desktop & Mobile **PASS**. |
| **Muse #6** | Huy hieu tin cay san pham–shop co can cu may chu (`0` suy dien slug) & tach pill khuyen mai + chan chiem `Mall` o gio cu | `44c0cea`, `2539cde`, `a199188` — [`functions/services/d1_service.ts`](../functions/services/d1_service.ts), [`functions/api/products/index.ts`](../functions/api/products/index.ts), [`functions/api/products/[id].ts`](../functions/api/products/%5Bid%5D.ts), [`functions/api/stores/[slug]/products.ts`](../functions/api/stores/%5Bslug%5D/products.ts), [`functions/services/search_service.ts`](../functions/services/search_service.ts), [`functions/api/sync-lite.ts`](../functions/api/sync-lite.ts), [`functions/api/cart/index.ts`](../functions/api/cart/index.ts), [`src/utils/productCardPresenter.ts`](../src/utils/productCardPresenter.ts), `ProductCard.tsx`, `StoreView.tsx`, `UniversalMallView.tsx`, `ProductDetailModal.tsx`, `CartDrawerModal.tsx` | Bo sung `seller_status`, `seller_verified` (`!is_official && status==='ACTIVE'`), `is_official` (`seller_id==='seller_universal_mall' && status==='ACTIVE'`) tren toan bo API cong khai (gom ca `/api/sync-lite` bat duoc khi hau kiem live `f40acdb` → va tai `a199188`). Gio hang doi soat chu so huu that theo `productId` ma khong lam doi khoa gom nhom thanh toan. Test `M6.1`/`M6.2` + Chrome CDP fixture xac nhan du 5 truong hop (Chinh hang `Mall`, Doi tac `ACTIVE` `anhlinh` → `Verified`/`Da xac minh` + pill rieng `VIP Deal`, `TRIAL` → an, slug spoof `universal-mall-official` thieu status → an, gio cu mang fallback `seller_universal_mall` cua `anhlinh` → `Verified` khong `Mall`, mon khong ro chu → an). Live Chrome CDP (`a199188`) xac nhan `anhlinh` hien nhat quan `Verified` (EN) / `Da xac minh` (VI) tren Store & Modal (`0` chu `Mall` cung). |
| **Muse #7** | Dong bo loi tat bao ho & the Tu Ma sang `Bao ho 48h / 168h` / `48h / 168h Protection` | `41578b5` — [`src/locales/vi.json`](../src/locales/vi.json), [`src/locales/en.json`](../src/locales/en.json), [`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx) | Chuan hoa khoa dich + the Tu Ma/Bao chung; giu nguyen tieu de tuy chinh hop le tu Admin nhung tu chuan hoa chuoi cu khop dung `"Bao Ho 168H"` / `"168H Protection"`. Live Chrome CDP (`a199188`) xac nhan loi tat hien dung `Bao ho 48h / 168h` (VI) va `48h / 168h Protection` (EN), bam vao mo modal chinh sach 48h hang so / 168h hang vat ly qua Vi Core. |
| **Koda #1 & #6** | Build-once + manifest SHA-256 toan bo moi tep ngoai `dist/` + dong nhat byte/KiB/MiB + khoa `tscPass2 <= 1601` + UTF-8 Guard cong 8 | `c08db9c`, `f40acdb` — [`scripts/lib/dist-manifest.mjs`](../scripts/lib/dist-manifest.mjs), [`scripts/build.cjs`](../scripts/build.cjs), [`scripts/check-lean-budgets.cjs`](../scripts/check-lean-budgets.cjs), [`scripts/run-release-verification.mjs`](../scripts/run-release-verification.mjs), [`scripts/deploy-all.mjs`](../scripts/deploy-all.mjs), [`scripts/check-docs-logs-utf8.mjs`](../scripts/check-docs-logs-utf8.mjs), [`scripts/verify-pages-release.mjs`](../scripts/verify-pages-release.mjs), [`scripts/extract-release-metrics.mjs`](../scripts/extract-release-metrics.mjs) | `run-release-verification.mjs` chi truyen dung allowlist `VITE_TURNSTILE_SITE_KEY` (khong sao chep `.env.production`), khoa `tscPass2 <= 1601` (chan 1.602), chay cong `8/8 utf8LogGuard` truoc khi chot `finishedAt = timestamp`, va xuat `dist/` + `.verified-dist-manifest.json` ngoai `dist/`. `deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json` kiem SHA-256 toan bo `2.571/2.571` tep truoc khi upload (test `K1/K6` chan duoc gia mao cung do dai byte, tep thua, tep thieu, manifest nam trong `dist/`). Ket qua `extract-release-metrics.mjs a199188`: **`leanMatchesDeployExact: true`**! |
| **Koda #2** | Giai doan A: Script mo ta nguyen tu CAS (xu ly `store_products.seller_id IS NULL`) & ban xem truoc `--dry-run` (`0` ghi live) | `c08db9c` — [`scripts/update-real-products-descriptions.mjs`](../scripts/update-real-products-descriptions.mjs), [`docs/k2_update_descriptions_06_12_preview.log`](k2_update_descriptions_06_12_preview.log) | Test `K2.1` tren SQLite co lap mo phong dung cau truc D1 that (`store_products.seller_id IS NULL`): sua xen giua tren 1 dong → rollback 100% nguyen tu; apply sach cap nhat dung 3 noi (`seller_products`, `store_products`, `wcg_admin_store_products_v4`) + tang `catalog_epoch` rieng biet (gia `90/99` & `9/99` nguyen ven); rollback dao nguoc sach & tu huy neu seller sua sau apply. Tren production chi chay `--dry-run` (`mutations_executed: 0`, `all_targets_match_expected_state: true`). |
| **Koda #3** | Lam sach log dieu tra gia HKH (`0` PII / `0` dump JSON tho) + ket luan dung pham vi | `c08db9c` — [`scripts/audit-k3-hkh-forensics.mjs`](../scripts/audit-k3-hkh-forensics.mjs), [`docs/k3_hkh_price_d1_forensics.log`](k3_hkh_price_d1_forensics.log) | Ghi nguyen van 5 cau SQL chi doc, doi chieu gio VN↔UTC (`19:27–20:47 VN = 12:27–13:47 UTC`), chi in truong gia/nguon/loai su kien/moc gio (`OTHER_REDACTED`, `0` PII/email/snapshot tho), kem ket luan dung pham vi (khong ket luan tuyet doi hoa ngoai du lieu D1). |
| **Koda #4** | Do dung danh sach the danh muc cua `StoreView` tren `/en/store` & `/store` | [`docs/visual_cdp_verify_a199188.log`](visual_cdp_verify_a199188.log) | Dinh chinh pham vi `digitalCount: 0` cu (tung do nut sub-nav tren thanh dau trang). Log live moi `docs/visual_cdp_verify_a199188.log` ghi ro `storeCategoryTabLabels` cua `StoreView`: EN `digitalGoodsTabCount=1` (`"Digital Goods"`), VI `digitalGoodsTabCount=1` (`"Hang so"`). |
| **Koda #5** | Trich xuat tu dong so do tu log tho & dinh chinh so lieu bao cao 05/12 | [`scripts/extract-release-metrics.mjs`](../scripts/extract-release-metrics.mjs), [`docs/bao_cao_hau_kiem_84465ed_va_sua_loi_05_12.md`](bao_cao_hau_kiem_84465ed_va_sua_loi_05_12.md), [`CHANGELOG.md`](../CHANGELOG.md) | Da dinh chinh sai lech so D1 health cua ban `4b4e86c` (`15–21 ms` / `7–12 ms` theo `docs/verify_pages_release_4b4e86c.log`, khong phai `9–15 ms` / `8–18 ms`). Toan bo so lieu dot `a199188` trich xuat may moc truc tiep bang `extract-release-metrics.mjs`. |
| **Koda #7** | Tach 3 trang thai doc lap (`config`/`sellers`/`reports`) & khoa nut Luu khi chua tai xong trong `PeerMarketModule` | `2b78034` — [`src/admin/utils/peerMarketAdminState.ts`](../src/admin/utils/peerMarketAdminState.ts), [`src/admin/modules/PeerMarketModule.tsx`](../src/admin/modules/PeerMarketModule.tsx), `vi.json`, `en.json` | Khoa nut Luu + chan runtime `handleSaveConfig()` (`0` POST) tru khi CA `config` va `pilot-sellers` deu tai hop le theo schema; loi `reports` co lap trong bang bao cao khong chan luu cau hinh; phan biet ro `Syncing...` / loi / rong that (`0` nhay `0 / 0 selected`). Xac minh Chrome CDP fixture `1280×720` PASS ca 5 kich ban (tai tre `1200ms`, loi `config 500` + Retry, loi `sellers 500` + Retry, loi `reports 500` van sua/bat chip `1/2 → 2/2` & luu POST thanh cong, `overflowPx <= 0`). |

---

## 3. Bang Chung 8-Gate Clean-Worktree & Trien Khai (`a199188` — 100% Trich Xuat Tu Dong)
- **8-Gate Clean-Worktree ([`docs/release_verification_summary.json`](release_verification_summary.json)):**
  - `SHA=a199188`, `cleanWorktree=true`, `publicEnvKeys=["VITE_TURNSTILE_SITE_KEY"]`, **`DIRTY_FILES=0` tren ca 8/8 cong (`0` skipped)**.
  - `startedAt`: `2026-12-06T03:45:23.793Z` → `finishedAt = timestamp`: `2026-12-06T03:48:52.735Z` (chot sau Gate 8 `03:48:46.541Z`).
  - `1/8 tscPass1`: `exitCode=0` ([`docs/tsc_check_success.log`](tsc_check_success.log))
  - `2/8 tscPass2`: `totalErrors=1601` (`baselineCurrent=1601`, `deltaVsCurrentBaseline=0`, `baselineGatePassed=true`, `tscFullExitCode=2`, `deltaVsA3f59aa=-11`; [`docs/tsc_full_check.log`](tsc_full_check.log)) — *pham vi*: bo kiem thu phat hanh dat 100%, kiem kieu toan repo giu nguyen moc no lich su `1.601` (`0` loi moi).
  - `3/8 check:rule10`: `exitCode=0`, `TOTAL_VIOLATIONS=0` ([`docs/rule10_secrets_check.log`](rule10_secrets_check.log))
  - `4/8 check:i18n`: `exitCode=0`, `73/73` file sach ([`docs/i18n_check.log`](i18n_check.log))
  - `5/8 check:lean`: `exitCode=0`, `9/9 PASS` — **`AdminApp-Bi25m7SO.js | 608743 B | 594.48 KiB`** (`sha256: 0e7c8dcd63f7...`), **`_worker.js | 7276803 B | 6.94 MiB`** (`sha256: cd873270c5d8...`), **`dist/ | 2571 files | 74283376 B | 70.84 MiB`** ([`docs/lean_check.log`](lean_check.log))
  - `6/8 npm test`: `exitCode=0`, **`45/45` suites (`184` checkmarks passed, `0` failed)** — gom `test:post-84465ed-handoff` (`10/10`) va bo moi `test:post-4b4e86c-handoff` (`8/8`) ([`docs/test_suite_full.log`](test_suite_full.log))
  - `7/8 cartRiskBrowser`: `exitCode=0`, `PASS vi` & `PASS en` ([`docs/cart_risk_browser.log`](cart_risk_browser.log))
  - `8/8 utf8LogGuard`: `exitCode=0`, `checked=51, failed=0`, `selfLogEncoding="UTF-8"` ([`docs/utf8_log_guard.log`](utf8_log_guard.log))
- **Trien khai & Hau kiem Live (`a199188`, 100% UTF-8):**
  - Deploy & Metrics: [`docs/deploy_all_a199188.log`](deploy_all_a199188.log) (`DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true`, `DIST_MANIFEST_DIGEST=8f72c0075b1b1f9ecce7dfcde747d6c40bce32a9f0df0eb67859e00e972edd38`, `UTF8_LOG_GUARD_EXIT=0`, `D1_MIGRATE_VERIFY_EXIT=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`) & doi chieu tu dong [`docs/release_metrics_a199188.json`](release_metrics_a199188.json) (`leanMatchesDeployExact=true`).
  - Release Verify: [`docs/verify_pages_release_a199188.log`](verify_pages_release_a199188.log) (`PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=a199188` ca 2 mien, `shop_d1_ms: 8–9 ms [9,8,8,8,8]`, `admin_d1_ms: 7–10 ms [8,8,10,7,8]`, Queue `/health` `200`).
  - Policy Links: [`docs/verify_policy_links_a199188.log`](verify_policy_links_a199188.log) (`36/36` HTTP `200 OK`).
  - Public Artifacts: [`docs/audit_public_test_artifacts_a199188.log`](audit_public_test_artifacts_a199188.log) (`0` san pham test cong khai).
  - Live Chrome CDP: [`docs/visual_cdp_verify_a199188.log`](visual_cdp_verify_a199188.log) (`VISUAL_CDP_VERIFY_EXIT=0`, `consoleErrors=[]`).

---

## 4. Bang Doi Soat Chi Doc §C (`C1–C10`, Tach `apps/scamer/**` Khoi Pham Vi)
Nguon trich xuat truc tiep tu [`docs/live_api_audit_a199188.log`](live_api_audit_a199188.log) (`LIVE_API_AUDIT_EXIT=0`, `allParityPassed: true`):

| Ma | Hang muc doi soat chi doc | Ket qua Live (`a199188`) | Trang thai |
|---|---|---|---|
| **C1** | Dong bo `X-Build-Id` & `/api/health` 2 mien Pages | `shop=a199188` (D1 `8–9 ms`), `admin=a199188` (D1 `7–10 ms`) | **PASS** |
| **C2** | Thong ke danh muc `/api/stats` | `593` game / `14.370` tong ma / `12.026` active (`stale=false`, `degraded=false`) | **PASS** |
| **C3** | San pham thu nghiem ton du cong khai (`/api/products`) | `2` san pham that, `0` san pham test cong khai | **PASS** |
| **C4** | 7 co tinh nang hang so (`/api/digital/features`) | Ca `7/7` deu `false` (`offer_compare`, `digital_watch`, `pick_bundle`, `renewal_reminder`, `gift_choice`, `group_buy`, `denomination_mix`) | **PASS** |
| **C5** | Cong tac P2P Pilot (`/api/peer-market/config`) | `enabled=false`, `allow_create=false` (`pilot_open_all_sellers` giu rieng tu phia admin, `false` tren D1) | **PASS** |
| **C6** | 2 san pham that (`anhlinh`) & Giai doan A `0` ghi D1 | Ca `bfar8` (`90/99`, desc `'a'`) va `14zva` (`9/99`, desc `'k'`) tra `seller_status="ACTIVE", seller_verified=true, is_official=false` o ca `/api/products`, `/api/products/:id` va `/api/sync-lite` | **PASS** |
| **C7** | Gian hang doi tac `/api/stores/anhlinh` | `id=sel_1795766960320_2612w`, `status=ACTIVE`, `reputation_score=100` | **PASS** |
| **C8** | Bo cuc trang chu & tai tro (`/api/homepage-sections`, `/api/sponsored/active`) | Ca 2 tra HTTP `200` | **PASS** |
| **C9** | Tuyen Cua hang song ngu (`/store`, `/en/store`) | Ca 2 tra HTTP `200`, co `<div id="root">`, `digitalGoodsTabCount=1` o ca VI va EN | **PASS** |
| **C10** | Tuyen phap ly & chinh sach (`/terms`, `/privacy`, `/policy/commerce`, 36 link) | `36/36` HTTP `200 OK` | **PASS** |

*Ghi chu pham vi:* `apps/scamer/**` duoc giu tach biet hoan toan ngoai bang §C theo dung Ke hoach v2 da chot (`0` chinh sua trong `apps/scamer/**`).

---

## 5. Giai Doan B (`K2` — Cho Chu So Huu Chot Cau Chu Mo Ta) & Nhom §B Cho Chu So Huu
- **Giai doan B (`K2` — Ban xem truoc khong ghi D1 trong [`docs/k2_update_descriptions_06_12_preview.log`](k2_update_descriptions_06_12_preview.log)):**
  1. `sprod_1795767321621_14zva` (*Bo Giftcode Shadow Fight 4: Arena-VTC Game VIP*, hien tai `'k'`, gia giu nguyen `9/99`):
     > *"Bo Giftcode VIP danh cho Shadow Fight 4: Arena (VTC Game) do gian hang anhlinh cung cap. Ma duoc giao tu dong vao Tu Ma sau khi thanh toan thanh cong, ho tro bao hanh 24 gio va ap dung chinh sach bao ho Vi Core 48 gio doi voi hang so."*
  2. `sprod_1795767222488_bfar8` (*Bo Giftcode Hiep Khach Hanh VIP*, hien tai `'a'`, gia giu nguyen `90/99`):
     > *"Bo Giftcode VIP danh cho game Hiep Khach Hanh do gian hang anhlinh cung cap. Ma duoc giao tu dong vao Tu Ma sau khi thanh toan thanh cong, ho tro bao hanh 24 gio va ap dung chinh sach bao ho Vi Core 48 gio doi voi hang so."*
  - Chi chay ghi D1 khi chu so huu duyet chinh xac cau chu (hoac gui cau chu chinh sua rieng).
- **Hang muc nhom §B cho chu so huu (giu nguyen khong tu y sua):**
  - **Muse #1 / `B12` (`CRON_SECRET`)**: Dong bo `CRON_SECRET` tren GitHub Actions Secrets khop Cloudflare Pages production va chay thu 1 luot `Daily Billing Sweep Cron` de lay bang chung HTTP 200 du 5 pha.
  - **Muse #2 / `B2` (`CLOUDFLARE_D1_API_TOKEN` `code: 7403`)**: Bo sung quyen `Account → D1 → Edit` cho token CI cua `ci-deploy-pages.yml` de luong deploy CI chay qua cong D1.
  - **`B1` (`GEMINI_API_KEY`) & `B3`–`B11`**: Giu nguyen cho quyet dinh van hanh cua chu so huu.

---

## 6. Huong Dan Khoi Phuc An Toan (Tach Rieng Rollback Pages & Rollback Du Lieu `K2`)
1. **Khoi phuc ma nguon / Cloudflare Pages (0 migration D1 moi):**
   - Khoi phuc tung loi doc lap bang `git revert <sha>` (vi du `git revert a199188 44c0cea` cho rieng Muse #6, hoac `git revert fe61ba7` cho rieng Muse #3 — tuyet doi khong dung `git reset --hard`), sau do kiem dinh lai va trien khai bang `node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json`.
   - Rieng truoc khi hoan tac nhanh Vi Core (`fe61ba7`), kiem tra truoc `SELECT id, status FROM seller_core_payment_attempts WHERE status NOT IN ('SETTLED', 'COMPENSATED')`.
2. **Khoi phuc rieng du lieu mo ta `K2` (neu sau nay Giai doan B duoc duyet va can quay lai):**
   - Dung co che CAS dao nguoc `executeK2AtomicDescriptionTransition(..., { mode: 'rollback' })` — chi khoi phuc ve `'k'`/`'a'` neu mo ta van khop dung van ban Giai doan B; neu seller da chinh sua tay sau do, giao dich tu huy nguyen tu de khong ghi de noi dung cua seller.
