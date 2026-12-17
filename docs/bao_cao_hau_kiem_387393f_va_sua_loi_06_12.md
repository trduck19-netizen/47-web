# Bao Cao Hau Kiem Dot `387393f` / `b8f7b2d` & Phat Hanh Ban Sua Loi `5b082f0` — Universal Mall (06/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Pham vi tuyet doi**: Chi tac dong trong **Universal Mall** (`universal-mall-shop.pages.dev`, `admin-universal-mall.pages.dev`, D1 `47webdanganh`).
> - **`0` migration D1 moi** (`schema_migrations = 79/79`).
> - **`0` chinh sua hoac truy van** tren `apps/scamer/**` hay cac bang Scamer.
> - **Giu nguyen** khoa D1 `key_system_master`, giu nguyen **TAT** toan bo **7 co tinh nang hang so** & **3 cong tac P2P Pilot** tren live (`0` POST toi `/api/admin/peer-market/config` tren production), giu nguyen nhom §6 cho chu so huu (`GEMINI_API_KEY`, `CRON_SECRET`, CI D1 `7403`, `tomar@synqp.com`).
> - **`K2` theo lua chon `A`**: Chi chay xem truoc `--dry-run` (`mutations_executed = 0` tren D1 live).

---

## 1. Nguyen Nhan Goc Re (Root Cause)

1. **`Muse P1` — Luu cau hinh P2P thieu duong ghi nghiem ngat & OCC chong ghi de**:
   - `updatePeerMarketConfig` tai `functions/services/peer_trade_service.ts:705` truoc day goi `setSettingD1()`, von bat va nuot loi ghi D1, khong co co che kiem soat phien ban lac quan (`config_version` / CAS so khop gia tri goc) giua nhieu tab Admin, khong phan tach giua loi ghi (`500`), ghi xong nhung truy van xac nhan loi (`503` chua xac nhan) va xung dot phien ban (`409`).
   - `PeerMarketModule.tsx` chua co khoa chan bam lien tiep trong luc gui luu/kiem tra lai va chua co nut **Kiem tra lai tu D1** (`0` POST lai) hoac **Tai ban hien hanh**.
2. **`Koda §3` & `Muse §2` — Xoa toan bo gio hang dung `window.confirm`, DELETE nen & race voi `syncWithServer`**:
   - `CartDrawerModal.tsx` dung hop thoai `window.confirm` goc trinh duyet.
   - `cartService.ts:263` xoa `localStorage` truoc, ban su kien ve `0` roi gui `DELETE /api/cart` nen ma khong cho ket qua hay bao loi khi D1 tu choi; dong thoi `syncWithServer` den tre co the ghi lai mon cu vao `localStorage` va `syncCartForUser` (`functions/services/cart_service.ts:165`) co the gop lai mon cu vao D1.
3. **`Koda §1` & `Muse §3` — Vien focus sau dong dang nhap bang chuot `X` & loi nguon ngon ngu / race `popstate` Back/Forward**:
   - Dong `AuthModal` bang chuot `X` khong kich `:focus-visible` cua trinh duyet nen nut `desktop-buy` / `reviews` / `mobile-buy` co computed `outline: none` du dang giu `document.activeElement`; dong thoi class `transition-all` cua nut gay chuyen dan mau/do rong o khung dau tien va effect cleanup cu cua `ProductDetailModal.tsx` go thuoc tinh focus ring ngay khi `onRestoreFocusApplied()` tieu thu `restoreFocusRequest`.
   - Khi kiem live Back/Forward thuc tren `6dbd180` tu `/en/bao-mat` ve `/dieu-khoan`, `App.tsx` chay `history.replaceState` bang `language='en'` cu truoc khi `LanguageContext` xu ly `popstate` (vi listener cu dang ky lai theo `[language]`), lam URL bi viet nguoc thanh `/en/dieu-khoan`.
   - `getProductPackages`/`groupStoreProductsByGame`/`formatCore` can nhan `language` tuong minh tu nguon UI ma khong dat `translate="no"` toan cuc tren `<html>` hay `<meta name="google" content="notranslate">`.
4. **`Koda §4` & `Muse §4` — Chuan hoa bang chung fixture vs live, baseline theo file & 1 duong phat hanh**:
   - Can tach bach so lieu synthetic cua fixture `A7` (`0 / 15.000 / 80.000 Core`) khoi so lieu live UI/API, tach ro so file UTF-8 cua thu muc kiem thu (`9`) voi thu muc `docs/` (`65`), kiem dinh Suite #48 tren DDL D1 that (`schema/d1_prod_schema.sql`), va bao dam chi 1 duong upload Pages cho moi SHA.

---

## 2. Cac Tep Da Sua

| Nhom | Commit | Tep thay doi |
|---|---|---|
| **P1 — P2P Strict Write, OCC/CAS & 5-Outcome Admin UI** | `2a77637` | `functions/services/d1_service.ts`, `functions/services/peer_trade_service.ts`, `functions/api/admin/peer-market/[[path]].ts`, `src/admin/utils/peerMarketAdminState.ts`, `src/admin/modules/PeerMarketModule.tsx`, `src/locales/vi.json`, `src/locales/en.json` |
| **Cart Clear Server-Verified + Anti-Race Sync Guard** | `d9369ad` | `functions/services/cart_service.ts`, `functions/api/cart/index.ts`, `functions/api/cart/sync.ts`, `src/services/cartService.ts`, `src/components/cart/CartDrawerModal.tsx`, `src/locales/vi.json`, `src/locales/en.json` |
| **Post-Auth Focus Ring & Source i18n (No Global `translate="no"`)** | `4a6058b`, `6dbd180` | `src/utils/authReturnContext.ts`, `src/components/ui/AccessibleModalShell.tsx`, `src/components/ProductDetailModal.tsx`, `src/index.css`, `src/context/LanguageContext.tsx`, `src/App.tsx`, `src/components/LanguageSelector.tsx`, `src/utils/productPackageUtils.ts`, `src/components/StoreView.tsx`, `src/components/mall/UniversalMallView.tsx` |
| **Real Back/Forward `popstate` Race Fix** | `5b082f0` | `src/context/LanguageContext.tsx`, `src/App.tsx` |
| **Suite #48 (Real D1 Schema) & Evidence Harnesses** | `6dbd180`, `5b082f0`, commit tai lieu | `scripts/tests/test_post_387393f_handoff_fixes.ts`, `package.json`, `scripts/tests/fixtures/post-a199188-browser-fixture.tsx`, `scripts/verify-visual-cdp.mjs`, `scripts/extract-release-metrics.mjs` |

---

## 3. Kiem Thu Da Chay

1. **8 Cong Phat Hanh Clean-Worktree (`scripts/run-release-verification.mjs --clean-worktree` tren `5b082f0`)**:
   - `tsc Pass 1` (`tsconfig.homepage.json`), `tsc Pass 2` (toan repo kem `Per-File Diff-Zero` & `Auto-Ratchet` doi chieu `scripts/tsc-baseline.json`), `check:rule10`, `check:i18n`, `check:lean`, `npm test` (`48/48` bo, gom Suite #48 `test:post-387393f-handoff` chay tren `createProdSchemaD1Harness()` nap truc tiep `schema/d1_prod_schema.sql`), `test:cart-risk-browser` (Chrome VI & EN), va `UTF-8 Log Guard`.
2. **Chrome CDP Fixture (`scripts/verify-visual-cdp.mjs --fixture`)**:
   - P1 Admin VI & EN o `1280×720` (`overflowPx = 0`): cau hinh loi khoa Luu (`0` POST), loi ghi `500` giu nhap `36h` & D1 giu `24h`, rot mang (`offline: true`) + bam 3 lan lien tiep gui dung `1` POST, `503 unverified` → bam **Re-check from D1** nhan ra `36h` voi `0` POST trung, `409 conflict` chan tab cu de cong tac cua tab khac, phan tach `403` & `400`, reload giu nguyen trang thai.
   - Gio hang khach & tai khoan fixture: huy xac nhan noi bo (0 `window.confirm`), xoa thanh cong + reload `0`, `DELETE 500` giu nguyen mon + hien banner loi, phan hoi sync den tre bi huy + reload `0`.
   - Focus ring `X`-close vs `Escape` tren `desktop-buy`, `reviews`, `mobile-buy`, click rat nhanh trong modal moi duoc ton trong ngay lap tuc, dang nhap thanh cong (da mua / chua mua), retry khi reviews `500`, chuyen ngon ngu ngay khi modal dang mo, giu nguyen ten rieng shop & Back/Forward `popstate`.
3. **Hau Kiem Live Chi Doc Tren Production `5b082f0`**:
   - `verify-pages-release.mjs 5b082f0`, `verify-policy-links.mjs`, `audit-public-test-artifacts.mjs`, kiem co `/api/digital/features` & `/api/peer-market/config`, `update-real-products-descriptions.mjs --dry-run` (`K2` lua chon `A`), va `verify-visual-cdp.mjs --live --sha=5b082f0`.

---

## 4. Ket Qua Thuc Te Da Kiem Chung (Trich Xuat Tu Dong Tu [`docs/release_metrics_5b082f0.json`](release_metrics_5b082f0.json))

### 4.1. Cong 8-Gate Clean-Worktree & Baseline TypeScript (`SHA = 5b082f0`)
- **Trang thai cong**: **`8/8` PASS (`0` skipped, `dirtyFiles = 0`, `cleanWorktree = true`)**, chay tu `2026-12-06T08:36:15.605Z` den `2026-12-06T08:40:33.120Z` ([`release_verification_summary.json`](release_verification_summary.json)).
- **TypeScript & Per-File Diff-Zero**:
  - `tscPass1Exit = 0` ([`tsc_check_success.log`](tsc_check_success.log)).
  - `tscPass2Errors = 1,601` (`baselineCurrent = 1,601`, `delta = 0`, `tscPass2RawExit = 2`, [`tsc_full_check.log`](tsc_full_check.log)).
  - `perFileRatchet`: `effectiveMaxTotal = 1601`, `totalCeilingPassed = true`, `checkedChangedTsFiles = 2`, **`perFileDiffZeroPassed = true`**, `perFileRegressions = []`, `ratchetGatePassed = true`.
- **Bao mat, i18n, Bo test & Lean Guard**:
  - `check:rule10` = `exit 0` ([`rule10_secrets_check.log`](rule10_secrets_check.log)), `check:i18n` = `exit 0` ([`i18n_check.log`](i18n_check.log)).
  - `npm test`: **`48/48` bo PASS (`204` checkmarks passed, `0` failed)** ([`test_suite_full.log`](test_suite_full.log)); `cartRiskBrowser` PASS ([`cart_risk_browser.log`](cart_risk_browser.log)).
  - **Canonical Lean Metrics (`leanMatchesDeployExact = true`)**:
    - `AdminApp-CllZFTqI.js`: **`608,743 B` (`594.48 KiB < 600 KiB`)**, sha256 `db26a353bb429472...`
    - `_worker.js`: **`7,300,761 B` (`6.96 MiB`)**, sha256 `1a81e7e0f8606164...`
    - `dist/`: **`2,571` tep (`74,330,923 B` / `70.89 MiB`)**, manifest digest `f36369f16ff1daa62181e583da0afb668da0b53bed8683fb2067df811670be0c`.
- **Phan tach kiem tra UTF-8 (Muse §4)**:
  - Thu muc log sinh ra trong dot chay 8 cong (`utf8GateScratchCheckedFiles`): **`9` tep kiem tra, `0` loi (`UTF-8`)** ([`utf8_log_guard.log`](utf8_log_guard.log)).
  - Thu muc `docs/` truoc buoc upload Pages (`utf8DeployDocsCheckedFiles`): **`65` tep kiem tra, `0` loi (`UTF-8`)** ([`deploy_all_5b082f0.log`](deploy_all_5b082f0.log)).

### 4.2. Mot Duong Phat Hanh Duy Nhat Cho SHA `5b082f0`
1. **GitHub Actions CI run `47629162966`** (`5b082f07135ab715a2156a062fac2b77447364fd`):
   - Job `Test & Clean Build` (`146017447914`): **`completed / success`** (12/12 buoc PASS).
   - Job `Deploy Cloudflare Pages & Verify X-Build-Id` (`146018238343`): dung truoc buoc upload Pages tai cong D1 CI (`7403`, thuoc §6 cho chu so huu); ca 2 buoc `"Deploy universal-mall-shop"` va `"Deploy admin-universal-mall"` deu `skipped`.
   - Doi chieu pre-deploy: ca 2 mien live luc do van dang phuc vu `X-Build-Id: 6dbd180`.
2. **Trien khai goi verified dist (`deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json`, [`deploy_all_5b082f0.log`](deploy_all_5b082f0.log))**:
   - `DIRTY_PRE = 0`, `DIST_MANIFEST_VERIFIED = true` (`2,571/2,571` tep), `D1_MIGRATE_VERIFY_EXIT = 0` (`schema_migrations = 79/79`), `DIRTY_WARNINGS = 0`, `DIRTY_POST = 0`, `DEPLOY_ALL_EXIT = 0`.
   - `universal-mall-shop`: `https://90583e9e.universal-mall-shop.pages.dev` (`103` tep upload).
   - `admin-universal-mall`: `https://4b1084d9.admin-universal-mall.pages.dev` (`103` tep upload).

### 4.3. Hau Kiem Production Live (`5b082f0`) vs Du Lieu Fixture (Tach Bach Theo Muse §4)
- **So lieu Production Live thuc do (`period = live_point_in_time_readonly`, `locales = vi, en`, `sha = 5b082f0`, `2026-12-06T08:46:54Z–08:52:49Z`)**:
  - [`verify_pages_release_5b082f0.log`](verify_pages_release_5b082f0.log): `X-Build-Id: 5b082f0` tren ca 2 mien, `shop_d1_ms = 7–9 ms [9, 8, 7, 9, 7]`, `admin_d1_ms = 6–7 ms [7, 6, 7, 6, 6]`.
  - [`verify_policy_links_5b082f0.log`](verify_policy_links_5b082f0.log): **`36/36` tuyen chinh sach `200 OK`**, `14/14` URL trong `/sitemap.xml`, `0` huy hieu BCT gia.
  - [`audit_public_test_artifacts_5b082f0.log`](audit_public_test_artifacts_5b082f0.log): **`0`** san pham test cong khai.
  - **Co Production Live**: `/api/digital/features` xac nhan **7/7 co `false`**; `/api/peer-market/config` xac nhan `enabled: false, allow_create: false, platform_fee_vnd: 0, default_hold_hours: 24, default_offer_ttl_hours: 24`.
  - **Live CDP ([`visual_cdp_verify_5b082f0.log`](visual_cdp_verify_5b082f0.log), `VISUAL_CDP_VERIFY_EXIT=0`, `consoleErrors = []`)**:
    - `liveProductionApiNumbers`: `syncLiteStoreProductsCount = 2`, `guestCartItemCount = 0`, `adminLoginCspPresent = true`.
    - **4 URL EN** (`/en/dieu-khoan`, `/en/bao-mat`, `/en/ho-tro`, `/en/ads`): deu `html.lang = "en"`, `hasGlobalTranslateNo = false`, tieu de H1 tieng Anh chuan, `overflowPx = 0`; **SPA Back/Forward `popstate`** `/dieu-khoan` ↔ `/en/bao-mat` dat **`popstateBackForwardSynced = true`**.
    - **Vien focus live tren Shadow Fight 4 VIP & Hiep Khach Hanh VIP**:
      - EN `1366×768` `desktop-buy` dong bang chuot `X`: `activeTrigger = "desktop-buy"`, `hasFocusRestoredAttr = true`, `outlineStyle = "solid"`, `outlineColor = "rgb(124, 58, 237)"` khop chinh xac `primaryTokenColor = "rgb(124, 58, 237)"` (`outlineMatchesPrimaryToken = true`).
      - EN `1366×768` `desktop-buy` dong bang `Escape`: `outlineStyle = "solid"`, `outlineColor = "rgb(124, 58, 237)"` (`outlineMatchesPrimaryToken = true`).
      - VI `1366×768` `reviews` dong bang `X` & EN Mobile `390×844` `mobile-buy` dong bang `X`: deu `outlineStyle = "solid"`, `outlineMatchesPrimaryToken = true`.
    - **A6 & M6**: `/vi/store` & `/en/store` khop `9/9` tab (`1` `Hang so` / `1` `Digital Goods`, `aria-pressed = true`); huy hieu shop `Da xac minh` / `Verified`.
- **So lieu Synthetic thuoc rieng phan Fixture ([`visual_cdp_fixture_5b082f0.log`](visual_cdp_fixture_5b082f0.log), `VISUAL_CDP_VERIFY_EXIT=0`, `consoleErrors = []`)**:
  - `a7FixtureSyntheticData` (`fixtureGeneratedData = true`, nguon `fixture_synthetic_deposits_15k_65k` tu 2 khoan nap gia lap `15.000` va `65.000` Core trong `verify-visual-cdp.mjs`): `days7Core = 0`, `days14Core = 15000`, `days30Core = 80000`, `cumulativeAllTimeCore = 80000` (KHONG phai so nap vi production live).
  - Toan bo ca P1 (`write500`, `networkDropDoubleClickSentExactOnePost`, `unverified503RecheckZeroDuplicatePosts`, `conflict409BlockedStaleOverwrite`, `forbidden403AndValidation400Distinct`, `overflowPxVi1280 = 0`), Gio hang (`guestCancel/Confirm`, `loggedInDelete500`, `loggedInLateSyncDiscarded`) va M5 (`8/8` ca) deu **PASS**.
  - **Danh sach day du `8` ten kich ban M5 trong [`visual_cdp_fixture_5b082f0.log`](visual_cdp_fixture_5b082f0.log) (bo sung minh bach theo Koda §3)**: `reviews_x_close_vi_1366x768`, `desktop_buy_x_close_en_1366x768`, `desktop_buy_escape_en_1366x768`, `mobile_buy_x_close_en_390x844`, `fast_click_in_new_modal_honored_immediately`, `login_success_purchased_reviews_input`, `login_success_unpurchased_reviews_heading`, `reviews_500_retry_recovery`.

### 4.4. Hien Trang `K2` (Lua Chon `A` — `--dry-run`, `0` Ghi D1 Live)
- Log [`k2_update_descriptions_06_12_preview.log`](k2_update_descriptions_06_12_preview.log) (`2026-12-06T08:47:01.144Z`, `K2_PREVIEW_EXIT=0`, `mutations_executed = 0`):
  - Doi chieu truc tiep tren D1 live `47webdanganh` cho thay **ca 2 san pham that** (`sprod_1795767321621_14zva` — Shadow Fight 4 VIP va `sprod_1795767222488_bfar8` — Hiep Khach Hanh VIP) **deu da co san doan mo ta tieng Viet day du** dong bo tren ca `seller_products`, `store_products` va `wcg_admin_store_products_v4` (snapshot `updated_at: 2026-12-06T07:39:31.143Z`, `wcg_catalog_epoch_v1 = 1796543794195_6c8e`).
  - Do hien trang live khong con la chuoi ngan `'k'`/`'a'`, lenh `--dry-run` tra `all_targets_match_expected_state: false` va giu **`0` lenh ghi**.
  - **Quy trinh bat buoc neu chu san duyet sua cau chu o dot khac (Muse §4)**: Truoc khi chay `--apply` tren D1 production, phai nghiem thu dung duong `wrangler d1 execute --remote --file=...` tren mot **D1 remote co lap** (kiem tra ca ca rollback khi cau cuoi giao dich loi va duong `--retry-cache`).

### 4.5. Bang Chung Truc Quan WebP (`docs/visual_evidence/hau_kiem_5b082f0_06_12/`)
| Tep WebP | Kich thuoc | Khung nhin | Noi dung da xac minh |
|---|---:|---|---|
| [`live_5b082f0_focus_ring_sf4_x_en_1366x768.webp`](visual_evidence/hau_kiem_5b082f0_06_12/live_5b082f0_focus_ring_sf4_x_en_1366x768.webp) | `56.8 KiB` | `1366×768` | Live EN SF4 VIP dong AuthModal bang `X`: vien tim `--color-primary` quanh `Sign In to Buy (VND 9)` |
| [`live_5b082f0_focus_ring_sf4_x_en_390x844.webp`](visual_evidence/hau_kiem_5b082f0_06_12/live_5b082f0_focus_ring_sf4_x_en_390x844.webp) | `27.7 KiB` | `390×844` | Live EN Mobile dong `X`: vien tim `--color-primary` quanh `Sign In to Buy (VND 9)` |
| [`live_5b082f0_m5_reviews_vi_1366x768.webp`](visual_evidence/hau_kiem_5b082f0_06_12/live_5b082f0_m5_reviews_vi_1366x768.webp) | `54.9 KiB` | `1366×768` | Live VI Hiep Khach Hanh VIP dong `X`: vien tim `--color-primary` quanh nut `Dang nhap` khu danh gia |
| [`live_5b082f0_a6_store_en.webp`](visual_evidence/hau_kiem_5b082f0_06_12/live_5b082f0_a6_store_en.webp) | `67.1 KiB` | `1366×768` | Live `/en/store` tab `Digital Goods` duy nhat, `aria-pressed="true"` |
| [`fixture_p1_unverified_en_1280x720.webp`](visual_evidence/hau_kiem_5b082f0_06_12/fixture_p1_unverified_en_1280x720.webp) | `57.8 KiB` | `1280×720` | P1 `503 unverified` EN: khoa Save, giu nhap `36h`, nut `Re-check from D1`, `0px` overflow |
| [`fixture_p1_conflict_vi_1280x720.webp`](visual_evidence/hau_kiem_5b082f0_06_12/fixture_p1_conflict_vi_1280x720.webp) | `57.9 KiB` | `1280×720` | P1 `409 conflict` VI: chan ghi de tab cu, nut `Tai ban hien hanh`, `0px` overflow |
| [`fixture_cart_clear_confirm_1366x768.webp`](visual_evidence/hau_kiem_5b082f0_06_12/fixture_cart_clear_confirm_1366x768.webp) | `32.2 KiB` | `1366×768` | Xac nhan xoa gio noi bo trong CartDrawerModal (`Huy` / `Xac nhan xoa`), `0` `window.confirm` |
| [`fixture_m5_desktop_buy_x_en_1366x768.webp`](visual_evidence/hau_kiem_5b082f0_06_12/fixture_m5_desktop_buy_x_en_1366x768.webp) | `32.5 KiB` | `1366×768` | Fixture M5 dong `X` tren `desktop-buy` EN voi vien focus khop `--color-primary` |

---

## 5. Ma Commit (Commit IDs)

- `2a77637` — P1 P2P strict CAS write, `config_version` OCC & 5-outcome Admin UI recovery
- `d9369ad` — Server-verified cart clear-all + client/server D1 anti-race sync guard
- `4a6058b` — Scoped post-auth focus ring (`X`/Escape) & source i18n fixes (zero global `translate="no"`)
- `6dbd180` — Suite #48 on real D1 schema, CDP fixture/live harness & unlayered focus-ring polish
- `5b082f0` — **Production live SHA** (real SPA Back/Forward `popstate` race fix in `LanguageContext.tsx` & `App.tsx`)

---

## 6. Lenh Khoi Phuc (Rollback)

```bash
# Khoi phuc an toan bang git revert (khong dung reset --hard)
git revert --no-commit 5b082f0 6dbd180 4a6058b d9369ad 2a77637
git commit -m "revert: rollback post-387393f handoff fixes to b8f7b2d"
# Sau do chay lai 8-gate clean-worktree va deploy goi verified dist len ca 2 Pages
```
