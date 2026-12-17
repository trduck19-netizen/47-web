# Bao Cao Trien Khai Wave 1 — Va Loi Song P0/P1 Toan San, Dong Bo So Cai Vi D1 & Thanh Dieu Huong Di Dong (`1a98cec`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay hoan tat**: 07/12/2026
- **Commits trien khai**: [`2d023c5`](https://github.com/trduck19-netizen/47-web/commit/2d023c5) → **`1a98cec`** (`1a98cec68fd4b603fa7a20206a311a3f1e85bdae`)
- **Pham vi bao toan**: `0` migration D1 moi (`schema_migrations = 79/79`), `0` chinh sua/truy van `apps/scamer/**` hay bang Scamer, giu nguyen `UTUYTU — tuutut` voucher & `3` demo SaaS leads tren live theo quyet dinh chu so huu, giu nguyen `key_system_master`, TAT `7/7` co Digital & `3` cong tac P2P Pilot (`enabled=false, allow_create=false, 24h`), `0` thay doi Billing Cloudflare.

---

## 1. Tom Tat Cac Hang Muc Da Xu Ly (Wave 1A + 1B + 1C + 1D)

### A. Backend & Edge Worker (`functions/`)
1. **`functions/_worker.ts` (`/game_icons/*`)**: Go header dieu kien (`If-None-Match` / `If-Modified-Since`) bang `new Request(cleanAssetUrl.toString(), { method: 'GET' })` truoc `env.ASSETS.fetch` de loai bo `304 → 404` gia tren 5 icon WebP (`ananta`, `bleach`, `petit-planet`, `palworld`, `tougen-anki`), dong thoi xu ly dung `HEAD` khong de ro ri tee'd `ReadableStream` trong `workerd`.
2. **`functions/api/orders/create.ts`**: Xoa han nhanh tu sinh ma ngau nhien (`seedPrefix-rand1-rand2`) khi `inventory_codes < qty`; tra fail-closed `400 OUT_OF_STOCK`, `0` ma gia duoc chen, giu nguyen so du vi.
3. **`functions/api/admin/wallets/transactions.ts`**: Tach `summaryWhereClause` (luoc loc `type`, ep `COALESCE(status, 'COMPLETED') = 'COMPLETED'` tru khi loc status tuong minh), tinh tong nap rong `DEPOSIT - DEPOSIT_REVERSAL` khop `dashboard/stats.ts`, gom `ORDER_PAYMENT` + `PURCHASE` bang `ABS(amount)` va giu nguyen auth `401` fail-closed.

### B. Web Khach (`universal-mall-shop.pages.dev`)
1. **Bo cuc Di Dong & Dinh Tuyen**:
   - `LegalDocumentShell.tsx`: Xep doc `flex-col md:flex-row` duoi breakpoint `md`, xoa hoan toan chong lan H1/nut PDF tren `/dieu-khoan` (`390×844`: khoang tach thuc te **`219.9 px`**, `0px` tran ngang).
   - `App.tsx`: Bo sung route alias `/tin-tuc`, `/tin-tuc/:slug` → `'news'` va `/tien-ich` → `'utilities'`; them rao `if (currentTab === 'admin') return;` chong de `pine_theme` cua Admin.
   - `UniversalMallView.tsx`, `QuickChatWidget.tsx`, `MallFooter.tsx`, `src/index.css`: Thu gon header di dong, ra mat **Thanh dieu huong di dong 5 tab kieu Shopee** (`data-testid="mall-mobile-bottom-nav"`, nut cham `74.4×48 px >= 44 px`, `aria-current="page"`, `scroll-padding-bottom` chong che focus), nang `QuickChatWidget` len `bottom-[76px] sm:bottom-4` (cach bottom nav **`17.2 px`**).
2. **Pheu Thuong Mai, Modal Top Layer & Trai Nghiem Tin Cay**:
   - `StoreView.tsx` & `ProductDetailModal.tsx` & `ProductReviewsSection.tsx`: Mo nut Them vao gio (`store-card-add-to-cart-btn`) & Yeu thich tren ca `/store` lan `ProductDetailModal` cho khach vang lai; truyen du lieu danh gia that (`averageRating`/`totalReviews`) tu `ProductReviewsSection` len tieu de modal thay cho nhan gia `"5.0 (Danh gia uy tin)"`; an mo ta lap tren desktop (`lg:hidden`); gan link `/gian-hang/<seller_slug>` chi khi co `seller_slug` that; nang cap nut `"Tim san pham tuong tu"` (`store-card-find-similar-btn`) thanh thao tac loc that kem xoa bo loc cheo (`onClearGameFilter?.()`).
   - `UserWalletModal.tsx` & `PublicStoreView.tsx` (`Ma QR Shop`): Nang cap len Top Layer `<AccessibleModalShell>` nen dac (`bg-white dark:bg-slate-900`), sua `id="user-wallet-modal-title"` day du moi nhanh, go `useLockBodyScroll` du thua va dong bo don vi gia `formatCurrency` (`9d`).
   - `UniversalMallView.tsx`, `AuthModal.tsx`, `CartDrawerModal.tsx`, `PackageShareModal.tsx`, `MallFooter.tsx`, `commercePoliciesData.ts`, `supportCenterData.ts`: Go so du gia `200d` cho khach vang lai, noi nut `"Thong Bao"` vao native `[popover="auto"]` (`#mall-notif-popover`), bo sung game khop trong dropdown tim kiem & an Flash Sale khi dang tim, them nut `"Quen mat khau?"` (`auth-forgot-password-btn`) tren tab Dang nhap, sua ty gia `1 Core = 1 d`, bo huy hieu COD dang hoat dong & neu trung thuc lo trinh COD, them breadcrumb `/peer-market` va semantic `<h1>` cho `/sap-ra-mat`, `/a-z`.

### C. Cong Quan Tri (`admin-universal-mall.pages.dev`)
1. **Dong Bo Vi D1 SSOT & Cham Dut `401` Crawler**:
   - `WalletModule.tsx` & `RecentBalanceChangesWidget.tsx`: Truy van truc tiep `GET /api/admin/wallets/transactions?limit=100` voi `reqSeqRef` + `AbortController` + `activeKvPullCountRef` chong race & khoa chet skeleton tu echo `KV_DATA_PULLED`, dong nhat 100% don vi `Core` (xoa toan bo `formatVnd`).
   - `CrawlerModule.tsx`: Doc bo sung `pine_auth_token`, khoa goi som khi `!hasSyncCredentials()` (giam `3× POST /api/sync 401` → **`0`**), doi `"486 game"` cung thanh `{games.length} game`.
2. **Dark/Light Mode, Combobox & Ve Sinh Production**:
   - `AdminApp.tsx` & `LanguageSelector.tsx`: Dong bo `pine_theme` voi `<meta name="color-scheme">` + su kien `storage`, them `'brand-identity'` vao `validTabs`, sua tuong phan nut doi ngon ngu o Light Mode.
   - `HomepageSectionsModule.tsx`: Thay toan bo `20` lop `bg-primary-600` khong ton tai sang `bg-indigo-600` (`role="switch"`, `aria-checked`).
   - `CodeInventoryModule.tsx`, `UtilitiesModule.tsx`, `PrivateCodesModule.tsx`, `SearchableGameSelect.tsx`, `codeUtils.ts`: Thay `<select>` 593 `<option>` sang `SearchableGameSelect` tren ca `#/code-inventory` & `#/private-codes`, mo rong `decodeHtmlEntities` giai ma hex `&#x27;` (`Girls' Frontline 2: Luu Day`), khu trung chip `Hang So`, va khoa toan bo nut/hien thi/modal so ao FOMO phia sau `isDevMode` (`0` lo tren Production).
   - `AdminSidebar.tsx`, `AdminTopbar.tsx`, `ContentCMSModule.tsx`, `ProfileModule.tsx`, `GrowthModule.tsx`, `AutomationCenterModule.tsx`, `ApiKeysModule.tsx`, `vi.json`, `en.json`: Ha `<h1>` thua, go link `#/news` trung, sua bo dem nhom thu gon, bo sung tieu de Topbar cho 4 module, chuan hoa danh so CMS `1..10`, xoa IP gia `118.69.182.44`, va don chuoi noi bo `"Rule 9"`/`wcg_peer_market_config_v1`.

---

## 2. Ket Qua Phan Bien Doc Lap & Kiem Chung Tu Dong (Trich Xuat Nguyen Van)

- **Phan bien ngu canh lanh (`Cold-Context Adversarial Review`)**: Qua 3 vong kiem duyet doc lap truoc khi phat hanh (`V1: 2 P0 / 5 P1 / 4 P2` → `V2: 1 P0 / 1 P1 / 2 P2` → `V3: 0 P0 / 1 P1 / 3 P2` → Re-check cuoi: **`SIGN-OFF PASS: 0 P0 / 0 P1 / 0 P2`**).
- **8-Gate Clean-Worktree ([`docs/release_metrics_1a98cec.json`](release_metrics_1a98cec.json), [`docs/release_verification_summary.json`](release_verification_summary.json))**:
  - `sha`: **`1a98cec`**, `dirtyFiles`: **`0`**, `cleanWorktree`: **`true`**, `8/8` cong PASS (`0` skipped).
  - `tscPass1Exit`: **`0`**; `tscPass2Errors`: **`1,582 <= 1,601`** (`perFileDiffZeroPassed: true`, `checkedChangedTsFiles: 41`, `perFileRegressions: []`, giam `-3` so voi moc truoc `1,585`).
  - `check:rule10`: **`0`** vi pham; `check:i18n`: **`0`** vi pham tren `75/75` file (`4,955/4,955` khoa khop doi xung VI/EN).
  - Lean Guard: **`AdminApp--TEni6yq.js = 248,084 B (242.27 KiB < 600 KiB, margin = 357.73 KiB / 366,316 B)`**, `_worker.js = 7,539,716 B (7.19 MiB)`, `dist/ = 2,573 files (74,752,470 B / 71.29 MiB)`.
  - **`npm test`**: **`55/55`** bo PASS (**`219`** checkmarks passed, **`0`** failed — gom **Suite #55** `test:wave1-fixes` `8/8 PASS`).
  - `cartRiskBrowser`: **PASS**; `utf8GateScratchCheckedFiles`: **`91 (failed=0)`**.

---

## 3. Trien Khai 1 Duong Duy Nhat & Hau Kiem Moi Truong Song

- **Dual-Pages Deploy ([`docs/deploy_all_1a98cec.log`](deploy_all_1a98cec.log))**:
  - `DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true` (`digest=39b5d8529e1995d0eccc7b9fb7cda92b9e332a82955cb2ad87e15ca77d86e616`), `leanMatchesDeployExact=true`, `utf8DeployDocsCheckedFiles=92 (failed=0)`.
  - `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations = 79/79`, `0` migration moi).
  - `universal-mall-shop`: `https://963e2cb2.universal-mall-shop.pages.dev` (`111` uploaded).
  - `admin-universal-mall`: `https://39edd78b.admin-universal-mall.pages.dev` (`111` uploaded).
  - `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`.
- **Live HTTP & CDP Probes**:
  - [`docs/verify_pages_release_1a98cec.log`](verify_pages_release_1a98cec.log): `PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=1a98cec` ca 2 mien (`shop_d1_ms: 11–16 ms`, `admin_d1_ms: 4–7 ms`).
  - [`docs/verify_policy_links_1a98cec.log`](verify_policy_links_1a98cec.log): `36/36` routes HTTP `200 OK`, `14/14` URL trong `/sitemap.xml`, Anti-Fake MOIT Guard PASS.
  - [`docs/public_test_artifacts_audit_1a98cec.log`](public_test_artifacts_audit_1a98cec.log): `0` suspected test artifacts.
  - Probe truc tiep Wave 1: 5/5 `/game_icons/*.webp` tra `200 image/webp` & `HEAD 200 len=0`; `/tin-tuc` & `/tien-ich` `200 text/html`; `/api/admin/wallets/transactions` unauth `401`.
  - [`docs/visual_cdp_verify_1a98cec.log`](visual_cdp_verify_1a98cec.log): `--fixture --live --sha=1a98cec` dat `VISUAL_CDP_VERIFY_EXIT=0`, `consoleErrors=[]`.
- **Kiem Duyet Trinh Duyet Truc Tiep Chi Doc (`universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`)**:
  - **Web Khach**: Desktop `1366×768` & Mobile `390×844` `0px` tran ngang, `0` loi console, `0` anh vo, `0` khoa i18n tho tren `/` & `/en/`; Notifications popover mo/dong `Escape` sach; guest `"Vi"` mo `<dialog>` nen dac `"Yeu Cau Dang Nhap"` (`0` so `200d` gia); AuthModal hien `"Quen mat khau?"` / `"Forgot password?"`; `/store` hien `[data-testid="store-card-find-similar-btn"]` (`2/2` hien thi & loc that), `Add-to-Cart` & `Wishlist`; `ProductDetailModal` hien `"Chua co danh gia"` trung thuc & link `anhlinh → /gian-hang/anhlinh`; `/gian-hang/anhlinh` hien `9d`/`90d` & `Ma QR Shop` Top-Layer `<dialog>`; Mobile `390×844` `/` co bottom nav 5 tab (`74.4×48px`, `aria-current="page"`) cach `QuickChatWidget` `17.2px`, va `/dieu-khoan` tach H1/PDF `219.9px`.
  - **Cong Quan Tri**: `#/wallet` tai **`67` giao dich D1** (khop Dashboard `80.000 Core` & Thanh vien `760 Core`, dong nhat `Core`, `0` loi API); `#/crawler` **`0` loi `POST /api/sync 401`** & hien thi dong `"593 game"`; Dark/Light ben qua `/en/admin ↔ /admin` voi nut ngon ngu tuong phan ro; `#/homepage-sections` hien thi switch indigo sac net; `#/code-inventory` & `#/private-codes` dung combobox `SearchableGameSelect`, giai ma chuan **`"Girls' Frontline 2: Luu Day"`** (`0` `&#x27;`) va `0` nut/nhan so ao tren Production; Sidebar/Topbar/CMS `1..10`/Profile/Vouchers/Peer Market sach toan bo.
  - **Bang chung WebP (`7` anh, `35.3–66.0 KB <= 350 KB`)**: [`docs/visual_evidence/wave1_1a98cec_07_12/`](visual_evidence/wave1_1a98cec_07_12/).

---

## 4. Lenh Khoi Phuc (`Rollback`)

```bash
git revert --no-edit 1a98cec 2d023c5
npm run build -- --require-clean
node scripts/deploy-all.mjs
```
*(Khong co migration D1 moi nen khong can hoan tac schema CSDL.)*
