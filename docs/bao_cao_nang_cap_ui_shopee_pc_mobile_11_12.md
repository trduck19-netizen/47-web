# Bao Cao Nang Cap Toan Dien Giao Dien Storefront Chuan Shopee (`PC 1366×768` & `Mobile 390×844`, 6 Ngon Ngu, SHA `00a5647`, 11/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Commit ma nguon san xuat dang chay Live (`X-Build-Id`)**: **`00a5647`** (`00a56479fab29ec0a638f9bfd3a50ea734511f61` — trien khai dong thoi tren `https://universal-mall-shop.pages.dev` [`bc612964`] & `https://admin-universal-mall.pages.dev` [`7b649724`], `0` migration D1 moi [`86/86`]).
> **Bang chung dem may & kiem chung UTF-8 trong repo**: [`docs/release_metrics_00a5647.json`](release_metrics_00a5647.json) · [`docs/release_verification_summary.json`](release_verification_summary.json) · [`docs/cold_review_00a5647.md`](cold_review_00a5647.md) · [`docs/tsc_ratchet_00a5647.log`](tsc_ratchet_00a5647.log) · [`docs/log_hygiene_00a5647.log`](log_hygiene_00a5647.log) · [`docs/deploy_all_00a5647.log`](deploy_all_00a5647.log) · [`docs/verify_pages_release_00a5647.log`](verify_pages_release_00a5647.log) · [`docs/verify_policy_links_00a5647.log`](verify_policy_links_00a5647.log) · [`docs/live_security_probes_00a5647.log`](live_security_probes_00a5647.log) · [`docs/browser_qa_00a5647.log`](browser_qa_00a5647.log).

---

## 1. Nguyen Nhan Goc Re & Pham Vi Nang Cap (`Root Cause & Scope`)

1. **Header 3 tang lech mau (`165px`) & ke san pham nam duoi nep gap dau tien (`y = 765px` tren PC `1366×768`, `y = 1116px` tren Mobile `390×844`):**
   - [`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx) truoc day gan cung `bg-[#ee4d2d]` tren dai Topbar trong khi than Sticky Header dung `currentAccent.headerGradient` (xanh ngoc/teal) kem Sub-Nav day (`165px` tong), dong thoi Hero cao, 8 nut dich vu xep khoi 2×4 va luoi 6 danh muc xep 2 hang (`grid-cols-3`) tren Mobile day toan bo san pham `Flash Sale` xuong duoi man hinh dau tien.
   - Logo mac dinh nap `/logo.webp` chua chu den neon `CODE GAME` va dai chip goi y duoi thanh tim kiem con hien thi tieu de nhap `"Test"`.
2. **The san pham `/store` tren Mobile `390×844` bi bop con `149.2px`, vo nhan de nut Tim & lap o tim kiem thu 2:**
   - 3 lop padding long nhau (`UniversalMallView.tsx` `px-2` + khung boc `<StoreView />` `p-4` + `StoreView.tsx` `px-2.5`) chiem mat `73.6px` be ngang man hinh `390px`; ben trong anh `1:1`, nhan `fulfillmentBadge` (`Giao ma tu dong` / `Giao toan quoc`) dat de o day anh nen gay 2 dong va va cham truc tiep voi nut Tim Yeu thich; thanh cong cu cua `StoreView` lap lai `<input type="search">` thu 2 nhung thieu **Thanh Sap Xep ghim dinh chuan Shopee (`Pho bien | Moi nhat | Ban chay | Gia ↑↓`)**.
3. **`ProductDetailModal` nguoc thu tu mua hang chuan Shopee tren Mobile & thieu nut `Chat` o thanh ghim day:**
   - Bo cuc 2 cot cu dat cot Gallery anh o `order-2 lg:order-1` khien khach mo tren Mobile `390×844` bi day anh san pham xuong day trang, dong thoi khoi chon phan loai/goi san pham (`product-detail-package-selector`) nam duoi khoi CTA Mua hang va thanh ghim day Mobile chua co nut `Chat` nhanh voi shop.
4. **Tong mau `FloatingAnnouncement` & Vung cham cam ung WCAG `>= 44×44px`:**
   - Chu de mac dinh `'cyber'` cua `FloatingAnnouncement.tsx` hien thi hop tim-den toi tren nen Storefront Light Mode, nut noi `Chat Nhanh` xuat hien tren `/san-gia` Mobile, va mot so nut icon nho co vung cham `< 44×44px` tren man hinh cam ung.

---

## 2. Danh Sach 16 Tep Da Can Thiep & Chu Trinh Cold-Context Review (`Modified Files`)

Toan bo bien ban phan bien doc lap 2 vong boi `ui-reviewer` (`0` chinh sua ma nguon boi reviewer, ket hop do pixel Chromium CDP tren `1366×768` & `390×844` qua ca `6` ngon ngu) duoc luu tai [`docs/cold_review_00a5647.md`](cold_review_00a5647.md) — Vong 1 ghi nhan toan bo **6 diem (0 P0 / 3 P1 / 3 P2)** (`P1-1` go xung dot `absolute` + `relative` tren nut `✕` `FloatingAnnouncement.tsx`, `P1-2` bo `sm:overflow-hidden` tren vo `<StoreView />` + can `sticky top-[104px] sm:top-[86px]` cho thanh sap xep, `P1-3` chuyen 6 danh muc Mobile sang 1 hang `snap-x` + tinh gon Header PC xuong `112px`, `P2-1` toi uu `List View` Mobile & `onClearExternalSearch` trong `handleFindSimilar`, `P2-2` chuan hoa vung cham `>= 44×44px` khong chong lan, `P2-3` siet lat cat kiem tra Topbar & rao tinh CSS position trong Suite `#67`) va Vong 2 xac minh dong sach toan bo **6 diem (0 P0 / 3 P1 / 3 P2)**, chot **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`**:

1. **Slice 1 — Header 2 Tang Dong Mau, Man Hinh Dau (`y = 0`), Nhan Dien Da Nganh & Popup Sang:**
   - [`public/mall-logo.svg`](../public/mall-logo.svg) *(NEW — `1,174 B < 2 KB`)*: Bieu tuong tui mua sam da nganh vector sac net (`0` chu `CODE GAME`).
   - [`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx): Dong bo dai Topbar theo `currentAccent.headerGradient` (`112px` tong tren PC `1366×768`), an cac nut Topbar Mobile trung thanh 5 tab day (giu nguyen `mall-notifications-btn`, `topbar-login-btn` va du `5` nut `mall-mobile-bottom-nav` dung thu tu `0..4`), nap `/mall-logo.svg` thay `/logo.webp` mac dinh, loc tieu de nhap `/^(test|demo|sample)(\s*\d*)?$/i` khoi chip goi y hot & xep cuoi ke mac dinh (`0` cau lenh xoa D1), chuyen 8 icon Dich vu & 6 Danh muc tren Mobile sang dai cuon ngang 1 hang `snap-x`, go vo `p-4` + `sm:overflow-hidden` quanh `<StoreView />`, noi `externalSearchQuery={searchKeyword}`, mo rong vung cham `>= 44×44px` va an pill `Chat Nhanh` tren `/san-gia` Mobile.
   - [`src/components/FloatingAnnouncement.tsx`](../src/components/FloatingAnnouncement.tsx): Chuyen theme `'cyber'` sang giao dien sang thuong mai dien tu (`bg-white/95`, `border-orange-200`, diem nhan `#ee4d2d`) khi Storefront o Light Mode, giu `position: absolute` goc phai tren cho nut `✕` va nang vung cham CTA Mobile `>= 44px`.
2. **Slice 2 — The San Pham `/store` `181px`, Thanh Sap Xep Ghim Dinh & Tu Dien 6 Ngon Ngu:**
   - [`src/components/StoreView.tsx`](../src/components/StoreView.tsx) & [`src/components/ProductCard.tsx`](../src/components/ProductCard.tsx): Go o `<input type="search">` lap thu 2 (dong bo truc tiep voi thanh tim kiem Header kem chip `store-active-keyword-chip`), tach bo loc 2 tang (Nganh hang chinh vs chip phu Loai goi so), bo sung **Thanh Sap Xep ghim dinh chuan Shopee** (`data-testid="store-shopee-sort-bar"`, `sticky top-[104px] sm:top-[86px]`: `Pho bien | Moi nhat | Ban chay | Gia ↑↓` + `Con hang` + `Grid/List`), dua nhan `fulfillmentBadge` (`data-testid="product-fulfillment-tag"`) ra khoi anh `1:1` xuong duoi tieu de (`0` va cham voi nut Tim), dung nut Gio hang tron `34×34px` (`>= 44×44px` vung cham, `data-testid="store-card-add-to-cart-btn"`) va giu thanh chan the `data-testid="store-card-find-similar-btn"` luon hien thi manh (`25px`) de tuong thich 100% click chuot that CDP.
   - [`src/locales/vi.json`](../src/locales/vi.json), [`en.json`](../src/locales/en.json), [`zh.json`](../src/locales/zh.json), [`lo.json`](../src/locales/lo.json), [`th.json`](../src/locales/th.json), [`ru.json`](../src/locales/ru.json): Bo sung doi xung `+11` khoa moi (`store.sort*`, `store.inStockOnly`, `store.packageSubFilterLabel`, `store.activeKeywordChip`, `productDetailModal.chatWithShopShort`), nang tong tu dien len **`5,618/5,618 × 6` ngon ngu**.
3. **Slice 3 — Grid 3 Khoi `ProductDetailModal`, Thanh Ghim Day `Chat` & Kiem Thu Tu Dong:**
   - [`src/components/ProductDetailModal.tsx`](../src/components/ProductDetailModal.tsx): Tai cau truc than modal sang CSS Grid 3 khoi voi dung **`1` Gallery duy nhat** (`0` nhan doi `<img fetchPriority="high">`, `100%` React Hooks giu tren early `return null`): Khoi 1 Gallery anh (`order-1 lg:col-span-7`, `max-w-[260px]` can giua tren Mobile) ➔ Khoi 2 Khung Mua hang Shopee (`order-2 lg:col-span-5 lg:row-span-2`: Gia/Giam gia ➔ Dai cam ket 1 dong ➔ **Chon goi `product-detail-package-selector`** ➔ **So luong `product-detail-quantity-selector`** ➔ Canh bao rui ro & CTA Desktop) ➔ Khoi 3 Thong so, Chinh sach & Danh gia (`order-3 lg:col-span-7`); bo sung nut **`Chat`** (`data-testid="product-detail-mobile-chat-btn"`, `48×44px`) vao thanh ghim day Mobile (`Chat | Wishlist | Them Gio | Mua Ngay`, `0px` tran ngang tren ca 6 ngon ngu).
   - [`scripts/tests/test_shopee_ui_facelift.ts`](../scripts/tests/test_shopee_ui_facelift.ts) *(NEW — bo kiem thu thu `70` trong `npm test`, `5/5 PASS`)*, [`scripts/tests/test_storefront_6_languages.ts`](../scripts/tests/test_storefront_6_languages.ts) (`>= 5,618` khoa), [`scripts/tests/test_ui_sync_and_admin_refresh.ts`](../scripts/tests/test_ui_sync_and_admin_refresh.ts), [`package.json`](../package.json).
   - *(Cap nhat kem theo o commit ho so phat hanh)* [`scripts/tsc-baseline.json`](../scripts/tsc-baseline.json) & [`scripts/tests/test_post_55979bb_full_closure.ts`](../scripts/tests/test_post_55979bb_full_closure.ts): Siet tran loi TypeScript mot chieu tu `1,563` xuong **`1,558`** (`-5` loi TS trong `StoreView.tsx`, `baselineSha: "00a5647"`).

---

## 3. Cac Lenh Kiem Thu & Trien Khai Da Thuc Thi (`Tests & Release Pipeline Executed`)

```bash
# 1. Cong bao mat Rule 10 & 10-Gate Clean-Worktree Build-Once tren SHA 00a5647
node scripts/check-rule10-secrets.cjs
node scripts/run-release-verification.mjs --clean-worktree --out-dir <scratch>/verify_docs_00a5647 --export-dist dist --manifest-out <scratch>/manifest_00a5647.json

# 2. Deploy goi dist da kiem dinh len dong thoi ca 2 mien Cloudflare Pages tu Clean-Worktree (Wrangler OAuth)
node scripts/deploy-all.mjs --use-verified-dist dist --manifest <scratch>/manifest_00a5647.json --log-file docs/deploy_all_00a5647.log

# 3. Hau kiem Live HTTP, Policy Routes, Security Probes, TSC Ratchet (1563 -> 1558), Log Hygiene & 6-Locale Headless Chrome CDP
node scripts/verify-pages-release.mjs 00a5647 --log-file docs/verify_pages_release_00a5647.log
node scripts/extract-release-metrics.mjs 00a5647 --write --require-exact
node scripts/verify-policy-links.mjs --expected-sha=00a5647
node scripts/run-live-security-probes.mjs 00a5647 --log-file=docs/live_security_probes_00a5647.log
node scripts/update-tsc-baseline.mjs --write-log
node scripts/check-docs-logs-utf8.mjs --check-hygiene --sha 00a5647 --log-file docs/log_hygiene_00a5647.log
node --import tsx scripts/tests/test_post_55979bb_full_closure.ts
node scripts/check-release-report-integrity.mjs
```

---

## 4. Ket Qua Thuc Te & Bang Do Pixel Truc Tiep Truoc / Sau (`Verified Results`)

### 4.1. Chi So 10 Cong Phat Hanh, Deploy & Bao Mat Live (Trich Xuat Tu Dong Tu [`docs/release_metrics_00a5647.json`](release_metrics_00a5647.json))

| Hang Muc Kiem Chung | Ket Qua Thuc Te (`00a5647`) | Tep Bang Chung |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** | **`10/10 PASS`** (`0` failed, `0` skipped, `dirtyFiles=0`, `cleanWorktree=true`) | [`release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1, Pass 2 & Auto-Ratchet** | `tscPass1=0`; **`tscPass2=1,558 <= 1,563`** (`delta=-43` vs `1,601`, `diffBaseSha="726d6bc"`, **`checkedChangedTsFiles=32`**, `perFileDiffZeroPassed=true`, `0` regressions; da ha tran `tsc-baseline.json` **`1,563 → 1,558`** tai `baselineSha="00a5647"` + Suite `#62` `10/10 PASS`) | [`tsc_check_success.log`](tsc_check_success.log), [`tsc_full_check.log`](tsc_full_check.log), [`tsc_ratchet_00a5647.log`](tsc_ratchet_00a5647.log) |
| **Rule 10 / i18n (`85/85`) / 6-Lang / Hygiene** | `check:rule10=0` (`TOTAL_VIOLATIONS=0`); `check:i18n=0` (**`85/85` tep UI**, `0` vi pham); `check:locale-parity=0` (**`5,618/5,618 × 6`** `vi,en,zh,lo,th,ru`); `check:report-integrity=0`; log hygiene **`checked=188, failed=0`** (`HYGIENE_STRICT_CHECKED=21`, `sha=00a5647`) | [`rule10_secrets_check.log`](rule10_secrets_check.log), [`i18n_check.log`](i18n_check.log), [`locale_parity_check.log`](locale_parity_check.log), [`report_integrity_check.log`](report_integrity_check.log), [`log_hygiene_00a5647.log`](log_hygiene_00a5647.log) |
| **Lean Budgets & Exact Artifact Match** | **`leanMatchesDeployExact=true`**: `index-BmCZBLqL.js = 163,267 B (159.44 KiB < 650 KiB)`, **`AdminApp-C_BNvzYf.js = 260,113 B (254.02 KiB < 600 KiB`, du `345.98 KiB`)**, `locale-vi = 314.58 KiB`, `locale-en = 263.59 KiB`, `zh = 260.24 KiB`, `lo = 528.70 KiB`, `th = 553.60 KiB`, `ru = 460.05 KiB` (tat ca `< 650 KiB`), **`_worker.js = 8,308,564 B (7.92 MiB <= 10 MiB)`**, `dist = 2,594 files / 77,981,459 B (74.37 MiB)` | [`lean_check.log`](lean_check.log), [`release_metrics_00a5647.json`](release_metrics_00a5647.json) |
| **Full Regression Suites (`70/70`)** | **`70/70` bo PASS** (**`356` `✅` + `22` `✓` = `378` pass markers**, `0` failed; gom **Suite `test_shopee_ui_facelift` `5/5`**, **Suite `#61` 6-Lang `7/7`**, **Suite `#62` `10/10`**, **Suite `#55` `8/8`**, **Suite `#56` `7/7`**, **Suite `#58` `8/8`**, `test_ui_sync_and_admin_refresh` `8/8`, Seller Portal `48/48`) + `cartRiskBrowser` PASS | [`test_suite_full.log`](test_suite_full.log), [`cart_risk_browser.log`](cart_risk_browser.log) |
| **D1 `86/86` & Dual-Pages Deploy** | `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true` (`2,594/2,594`, `digest=18bb0dde0490c12f...`), `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations total=86`, `hot_idx_0086=28/28`), Shop `https://bc612964.universal-mall-shop.pages.dev` (`134` uploaded), Admin `https://7b649724.admin-universal-mall.pages.dev` (`134` uploaded), **`DEPLOY_ALL_EXIT=0`** | [`deploy_all_00a5647.log`](deploy_all_00a5647.log) |
| **Live Pages, Policy & Security Probes** | `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=00a5647` ca 2 mien, `shop_d1_ms: 7–11 ms [9,8,7,11,7]`, `admin_d1_ms: 6–8 ms [6,8,6,6,8]`); **`36/36`** policy routes `200 OK`; Live HTTP Security Probes **`8/8 PASS`** (`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `SHOP_X_BUILD_ID=00a5647`, `ADMIN_X_BUILD_ID=00a5647`, `LIVE_SECURITY_PROBES_EXIT=0`) | [`verify_pages_release_00a5647.log`](verify_pages_release_00a5647.log), [`verify_policy_links_00a5647.log`](verify_policy_links_00a5647.log), [`live_security_probes_00a5647.log`](live_security_probes_00a5647.log) |
| **Live 6-Locale Headless Chrome CDP (`1366×768` & `390×844`)** | **`25/25 PASS` (`BROWSER_QA_EXIT=0`, `CONSOLE_ERRORS=0`)**: Do pixel truc tiep tren `https://universal-mall-shop.pages.dev` qua `/`, `/store`, `ProductDetailModal`, `/san-gia` va ca `6` ngon ngu (`vi, en, zh, lo, th, ru`) | [`browser_qa_00a5647.log`](browser_qa_00a5647.log), [`visual_evidence/shopee_ui_facelift_11_12/`](visual_evidence/shopee_ui_facelift_11_12/) |

### 4.2. Bang Doi Chieu So Do Pixel Truc Tiep Truoc & Sau Nang Cap (`Live Chrome CDP Ground Truth`)

| Chi So Truc Quan & Trai Nghiem | Truoc Nang Cap | Muc Tieu Chuan Shopee | Do Thuc Te Live (`00a5647`) | Danh Gia |
| :--- | :--- | :--- | :--- | :--- |
| **Chieu cao Header PC (`1366×768`)** | `165px` (3 dai lech mau Do/Teal) | `<= 122px` (2 tang dong mau) | **`112px`** (`Topbar 27px + Sticky 85px`, dong mau gradient) | **PASS (`-53px`)** |
| **Dinh ke / the dau `Flash Sale` PC (`1366×768`)** | `y = 765px` (chim sat day man hinh) | `y <= 630px` | **`y = 551px` (khung) / `y = 622px` (the dau)** | **PASS (`-143px`)** |
| **Dinh ke / the dau `Flash Sale` Mobile (`390×844`)** | `y = 1116px` (khuat han duoi man dau) | `y <= 680px` | **`y = 603px` (khung) / `y = 670px` (the dau)** | **PASS (`-446px`)** |
| **Be rong the san pham 2 cot `/store` (`390×844`)** | `149.2px` (bi bop boi `p-4` long) | `>= 174px` | **`181.0px`** (`0` va cham nhan giao hang & nut Tim) | **PASS (`+31.8px`)** |
| **Thanh Sap Xep ghim dinh `/store` (`scrollY = 500`)** | Chua co (lap o search thu 2) | Dinh khit duoi Sticky Header | **PC `top = 86px` (duoi `85px`) · Mobile `top = 104px` (`gap = 0px`)** | **PASS (`0` search lap)** |
| **Click chuot that `store-card-find-similar-btn`** | Nut day chiem chieu cao the | Thanh chan `25px`, mo Top-Layer modal | **Click `(245, 444)` (`202×25px`) ➔ mo `SimilarProductsModal` (`2` the)** | **PASS (`100%` E2E)** |
| **Thu tu `ProductDetailModal` Mobile (`390×844`)** | Anh `order-2` o day, Mua truoc Chon goi | Anh `1:1` o dau, Chon goi truoc Mua | **`Gallery y=164px (260px)` < `Panel y=440px` < `Goi y=642px` < `Mua y=788px`** | **PASS (`1` anh LCP)** |
| **Thanh ghim day Modal Mobile (`390×844` × 6 tieng)** | Thieu nut `Chat` nhanh voi shop | `Chat \| Them Gio \| Mua Ngay`, `0px` tran | **`Chat (48×44px)` (`Chat`/`客服`/`ແຊັດ`/`แชท`/`Чат`), `stickyOverflowPx = 0`** | **PASS (`6/6` ngon ngu)** |
| **Nhan dien Da Nganh & Ve sinh mat tien** | `/logo.webp` `CODE GAME` + chip `"Test"` | `/mall-logo.svg` + `0` chip `"Test"` | **`/mall-logo.svg` (`1,174 B`, `200 OK`), `hasSyntheticTestChip = false`** | **PASS (`0` xoa D1)** |
| **Tran ngang, Anh vo, Ro chu Viet & Console** | Popup tim toi + `Chat Nhanh` de `/san-gia` | `overflowPx = 0`, `0` loi, `0` ro VI | **`overflowPx = 0`, `brokenImages = 0`, `hasViLeak = false`, `CONSOLE_ERRORS = 0`** | **PASS (`25/25`)** |

### 4.3. Bo Bang Chung Truc Quan WebP Da Nen (`<= 350 KB`, Luu Trong Repo)
- [`live_00a5647_home_vi_pc_1366x768.webp`](visual_evidence/shopee_ui_facelift_11_12/live_00a5647_home_vi_pc_1366x768.webp) (`79,822 B` / `77.95 KiB` — Trang chu `/` PC `1366×768`: Header 2 tang `112px`, `/mall-logo.svg`, ke `Flash Sale` hien ro ngay o `y = 551px`)
- [`live_00a5647_store_vi_pc_1366x768.webp`](visual_evidence/shopee_ui_facelift_11_12/live_00a5647_store_vi_pc_1366x768.webp) (`76,176 B` / `74.39 KiB` — Cua hang `/store` PC `1366×768`: Bo loc 2 tang, Thanh Sap Xep chuan Shopee, the gon kem thanh chan `Tim san pham tuong tu`)
- [`live_00a5647_modal_vi_pc_1366x768.webp`](visual_evidence/shopee_ui_facelift_11_12/live_00a5647_modal_vi_pc_1366x768.webp) (`54,428 B` / `53.15 KiB` — `ProductDetailModal` PC `1366×768`: Chon goi `y = 363px` nam phia tren nut `Them vao gio` `y = 590px`)
- [`live_00a5647_home_vi_mobile_390x844.webp`](visual_evidence/shopee_ui_facelift_11_12/live_00a5647_home_vi_mobile_390x844.webp) (`99,362 B` / `97.03 KiB` — Trang chu `/` Mobile `390×844`: Dai icon & danh muc 1 hang truot ngang, san pham `Flash Sale` lo dien ngay o `y = 603px` + Bottom Nav 5 tab)
- [`live_00a5647_store_vi_mobile_390x844.webp`](visual_evidence/shopee_ui_facelift_11_12/live_00a5647_store_vi_mobile_390x844.webp) (`110,266 B` / `107.68 KiB` — Cua hang `/store` Mobile `390×844`: The 2 cot rong `181px`, nhan giao hang tach duoi tieu de `0` de nut Tim)
- [`live_00a5647_modal_vi_mobile_390x844.webp`](visual_evidence/shopee_ui_facelift_11_12/live_00a5647_modal_vi_mobile_390x844.webp) (`73,238 B` / `71.52 KiB` — `ProductDetailModal` Mobile `390×844`: Anh Gallery `260×260px` ngay tren dau + thanh ghim day `Chat | Wishlist | Them Gio | Mua Ngay`)
- [`live_00a5647_store_en_pc_1366x768.webp`](visual_evidence/shopee_ui_facelift_11_12/live_00a5647_store_en_pc_1366x768.webp) (`76,326 B` / `74.54 KiB` — `/en/store` Tieng Anh PC `1366×768`: `Sort by Popular | Latest | Top Sales | Price | In Stock`, `0` ro tieng Viet)
- [`live_00a5647_store_zh_mobile_390x844.webp`](visual_evidence/shopee_ui_facelift_11_12/live_00a5647_store_zh_mobile_390x844.webp) (`107,596 B` / `105.07 KiB` — `/zh/store` Tieng Trung Mobile `390×844`: `排序方式 综合推荐 | 最新上架 | 最热销 | 价格`, `overflowPx = 0`, `0` ro tieng Viet)

---

## 5. Commit ID & Thong Diep Luu Trang Thai On Dinh (`Commit Hash`)

- **Commit ma nguon san xuat dang chay Live (`X-Build-Id`)**: **`00a5647`** (`00a56479fab29ec0a638f9bfd3a50ea734511f61`) — `feat(storefront): Shopee-standard UI facelift across PC 1366x768 & Mobile 390x844 (2-tier header, above-the-fold, 181px cards, sticky sort bar, 3-block modal, 6 locales & Suite #67)`

---

## 6. Lenh Khoi Phuc An Toan (`Rollback Method`)

> Dot nang cap nay la thuan giao dien Frontend & tu dien 6 ngon ngu (**`0` migration D1 moi**, `0` thay doi schema/du lieu tren `47webdanganh`). Neu can quay lai giao dien truoc `00a5647` ma khong pha huy lich su Git:

```bash
git revert 00a5647
git push origin main
cmd /c "set CLOUDFLARE_API_TOKEN=&& npm run deploy:all"
```
