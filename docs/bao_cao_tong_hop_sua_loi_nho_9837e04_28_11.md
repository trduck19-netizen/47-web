# Bao Cao Nghiem Thu Dot Sua Tong Hop Loi Nho Tam Hoan & Dinh Chinh Kiem Chung (`8ce261d` + `9837e04`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Ban Dinh Chinh Chinh Thuc Trong Repo (28/11/2026):** Tep bao cao nay da cap nhat day du **6 muc sua bat buoc (Viec 1–6)** va cac ghi chu pham vi/Backlog theo ket qua kiem chung doc lap, dong thoi duoc commit truc tiep vao [`docs/bao_cao_tong_hop_sua_loi_nho_9837e04_28_11.md`](./bao_cao_tong_hop_sua_loi_nho_9837e04_28_11.md) (cung [`docs/bao_cao_sua_not_shopee_7770896_27_11.md`](./bao_cao_sua_not_shopee_7770896_27_11.md)) tren nhanh `main`. Khong thay doi bat ky tep ma nguon nao va khong deploy lai de giu nguyen `X-Build-Id: 9837e04` dang chay live.

## §1. Chuoi Commit, Pham Vi, Giai Trinh `8ce261d` & Moi Truong Trien Khai Live

- **Chuoi Commit Tach Bach Tren `origin/main`:**
  1. **Commit 1 (Hoan tat log `--all` cua vong `7770896`):** [`8ce261d`](https://github.com/trduck19-netizen/47-web/commit/8ce261dfd91b0f2005bc431af61250cafdbe7f13) (`8ce261dfd91b0f2005bc431af61250cafdbe7f13`, parent `7770896d7e669610033957883c958be4267e1972`)
     - Noi dung trong Git diff `8ce261d`: Chay moi `node scripts/check-hardcoded-i18n.cjs --all` bang script da nang cap lookback ternary tach dong, luu `docs/check_hardcoded_i18n_all.log` (`119` file, `2.959` vi pham tai thoi diem `7770896`, `502.273 B` LF) kem `docs/build_success.log` (`18.966 B` LF, `Injected Build ID: 7770896`).
     - **Dinh chinh minh bach Viec 6 (3 trich dan vong `7770896`/`8ce261d`):** Tai thoi diem `8ce261d`, ban bao cao `bao_cao_sua_not_shopee_7770896_27_11.md` moi chi duoc sua o thu muc Artifact cuc bo ngoai Git nen khong kiem tra duoc tu repo. Nay ban da dinh chinh du 3 trich dan — gom (i) duong dan dung `src/components/ProductDetailModal.tsx`, (ii) dong in danh sach 23 file quet trong `scripts/check-hardcoded-i18n.cjs` la `L234`, va (iii) kich thuoc UTF-8 do that cua 2 chunk live vong `7770896` la `96.095 B` (`ProductCheckoutModal-DnwYdIyt.js`) / `75.305 B` (`ProductDetailModal-DQaUjQFt.js`) — da duoc commit truc tiep vao repo tai [`docs/bao_cao_sua_not_shopee_7770896_27_11.md`](./bao_cao_sua_not_shopee_7770896_27_11.md).
  2. **Commit 2 (Hop nhat 4 nhanh Swarm xu ly toan bo 43 muc / 44 hang muc con loi nho `47-web`):** [`9837e04`](https://github.com/trduck19-netizen/47-web/commit/9837e04351f537497c1a4e4f1854ccd0000cdbd0) (`9837e04351f537497c1a4e4f1854ccd0000cdbd0`, parent `8ce261dfd91b0f2005bc431af61250cafdbe7f13`)
     - Diff stats: **`41 files changed, 4250 insertions(+), 1901 deletions(-)`** (gop day du 33 tep code/tu dien + `CHANGELOG.md` `#490` + `CHANGELOG_ARCHIVE_2026.md` + `KNOWN_ISSUES.md` `ISSUE-342` + cac file log chuan LF trong 1 commit duy nhat theo Phuong an A).
  3. **Commit 3 (Chi bo sung 2 tep bao cao da dinh chinh vao `docs/`):** Commit tai lieu ngay tren dau `9837e04` (0 thay doi ma nguon, khong deploy lai).
- **Giai trinh nguon goc so lieu hoi quy `"partners 220/5"` (Viec 6):**
  - Endpoint tra ra cap so **`220 / 5`** la **`GET /api/seller/affiliate/partners`** (`functions/api/seller/affiliate/partners/index.ts:16-80`; subquery `total_revenue_core` o `L50-57`, `total_orders_count` o `L59-65`, khong dung `:28-55`) — tuyen API danh rieng cho **Chu gian hang nguon (Supplier Store Owner, Shop B)** xac thuc qua `verifyStoreApiAccess(request, env, { requiredRole: 'OWNER' })` bang Bearer session token hoac Store API key cua chu Shop B.
  - Tren dong quan he doi tac `APPROVED` `sap_mwug5g1i_7cixz`, cau truy van SQL tong hop truc tiep tu bang `seller_orders` (`is_affiliate_order = 1 AND deleted_at IS NULL`) tra ve 2 truong JSON:
    - `total_revenue_core: 220` (`SELECT COALESCE(SUM(o.price_core), 0) FROM seller_orders o WHERE ... AND o.status = 'COMPLETED'`).
    - `total_orders_count: 5` (`SELECT COUNT(*) FROM seller_orders o WHERE ... AND o.is_affiliate_order = 1 AND o.deleted_at IS NULL` — gom **2 don COMPLETED + 1 don PAID + 2 don REFUNDED**, moi don 110 Core).
  - Cac endpoint `GET /api/admin/affiliate` (chi tra 3 dong `partnerships` va the KPI `3/1/0/1/0`), `/api/sync` va `/api/sync-lite` khong tinh 2 subquery nay, do do truy van tu ben ngoai khong co token chu Shop B se khong xuat hien chuoi `220`.
- **URL Trien Khai Live (`X-Build-Id: 9837e04`, HTTP `200` tren toan bo cac endpoint kiem tra):**
  - Web Khach: `https://universal-mall-shop.pages.dev/` (`/`, `/en/`, `/store`, `/en/store`, `/news`, `/en/news`, `/ban-hang`, `/en/ban-hang`) — preview: `https://62a90c0b.universal-mall-shop.pages.dev`
  - Cong Quan tri: `https://admin-universal-mall.pages.dev/admin` — preview: `https://efffde5b.admin-universal-mall.pages.dev`

---

## §2. Phan Loai Day Du 82 Muc & Chi Tiet 43 Muc (44 Hang Muc Con) Da Sua Tai `9837e04`

> **Dinh chinh phep dem §2 (Viec 1):** Ho so `LOI NHO TAM HOAN` goc co **`82` muc** (`grep -c "^## "` = `82`; trong do so hieu `#4` xuat hien 2 lan: `#4-ticker` GNN + `#4-toast` mall; so hieu `#5` xuat hien 2 lan: `#5-Monbiot` GNN + `#5-HeroBanner` mall). Loai tru **`39` muc** (`26` muc thuoc du an bao chi GNN + `13` muc ghi chu thong tin / chu y / da dong) con **`43` muc da sua tai `9837e04`**, tuong ung **`44` hang muc con** (do `#33` tach thanh `#33-sw` o Nhom 3 va `#33-d1` o Nhom 4; tong theo nhom: **`12 + 10 + 11 + 11 = 44` hang muc con**).

### 2.1. Nhom 39 Muc Khong Thuoc Repo `47-web` Hoac Da Dong Truoc Do (`26` GNN + `13` Ghi Chu / Da Dong)
- **`26` muc thuoc du an bao chi doc lap `global-news-network.pages.dev` / `admin-news-network.pages.dev` (ngoai repo nay):** `#2`, `#3`, `#4 (ticker Reuters)`, `#5 (avatar Monbiot)`, `#6 (/api/v1/images)`, `#7`, `#8`, `#9`, `#11`, `#12`, `#13`, `#24`, `#25`, `#26`, `#31`, `#36`, `#37`, `#38`, `#39`, `#40`, `#41`, `#42`, `#55`, `#57`, `#58`, `#59`.
- **`13` muc ghi chu thong tin / hanh vi thiet ke co chu y / da dong tu cac dot truoc:** `#5 (HeroBanner scrim — da xu ly tai a779653)`, `#14` (quy uoc trich so dong sau sua), `#17` (ghi nhan `baseline_unconditional_ddl_v1`), `#23` (preset thoang hien truoc `sync-lite`), `#49` (`partial-update` co chu y), `#51` (`OUT_OF_STOCK` hop le), `#52` (`events_json` + `events`), `#53` (summary loai don hoan tien), `#62` (`/en/ban-hang` — da dong o `8e5f4b0`), `#63` (`AdminLayout` `sm:hidden` — da dong o `8e5f4b0`), `#64` (`kB` vs `KB`), `#70` (quy trinh log LF 1 commit — da ap dung), `#73` (`StoreView` banner contrast — da dong o `a779653`).

### 2.2. Nhom 1 (`mall-ui`) — Shell, Cua Hang, Tin Tuc, Auth, Toast & Package Utils (12 Hang Muc Con)
1. **`#1` (`src/components/AuthModal.tsx`):** Chuyen canh bao thieu sitekey Turnstile o ca 2 tab Dang nhap/Dang ky va toan bo ternary `isEn ?` con lai sang khoa doi xung `t('auth.*')`.
2. **`#4-toast` (`src/components/MarketingNotificationToast.tsx`):** Dua toan bo mau toast hoat dong (`STATS_COPY`, `COPY_CODE`, `BUY_PRODUCT`, `DEPOSIT_WALLET`, `CLAIM_GIVEAWAY`, `RESTOCK_PRODUCT`), tien to vai tro, don vi `VND` va moc thoi gian qua `t('mall.socialToast.*')`.
3. **`#22` (`src/utils/productPackageUtils.ts`):** Dich dong cac ghi chu/nhan goi mac dinh (`'Xu ly tieu chuan'` → `'Standard processing'`, `'Chinh hang'` → `'Official'`, `'Goi nap game'`, `'Giao tai khoan tu dong trong 0 giay'`...) qua `productPackage.*` theo ngon ngu hien hanh.
4. **`#32` (`src/App.tsx`, `src/components/StoreView.tsx`, `src/components/mall/UniversalMallView.tsx`, `src/components/NewsDetailModal.tsx`):** Thay toan bo bieu thuc dung URL tran `` `/game_icons/${...}.webp` `` bang `safeGameIconUrl` / `resolveProductCoverImage` (**`0` hit tran trong 4 file thuoc pham vi sua**; `70` hit tran con lai ngoai helper o cac file `src/` khac duoc ghi nhan vao §5 Backlog — Viec 2).
5. **`#67` (`src/App.tsx` + `src/context/LanguageContext.tsx` — ham `syncUrlWithLanguage` tai `L185`):** Bo sung `stripLangPrefix` / `withLangPrefix` va dong bo `syncUrlWithLanguage` giup doi ngon ngu VI ↔ EN tu ca topbar lan footer giu nguyen duong dan con hien tai (`/store` ↔ `/en/store`, `/ban-hang` ↔ `/en/ban-hang`, `/news` ↔ `/en/news`) *(dinh chinh trich dan Viec 3: `NewsView.tsx` khong chua cac helper nay)*.
6. **`#69` (`src/App.tsx`):** Dua tieu de `'Seller Center & Store Management | Pine Universal Mall'` va cac sub-route vao `t('mall.pageTitles.*')` (`14` khoa doi xung), chan `useEffect` trang chu ghi de tieu de trang con.
7. **`#72` (`src/components/NewsDetailModal.tsx`, `src/components/NewsView.tsx`):** Sua loi tieu de bai tin chu toi tren nen toi o Light theme (`bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100`, the bai nen trang chu `#0f172a`).
8. **`#74` (`src/components/StoreView.tsx:271`, `src/components/mall/UniversalMallView.tsx`):** Noi `onFilteredCountChange?.(filtered.length)` de tieu de breadcrumb `"CUA HANG DA NGANH (X SAN PHAM)"` cap nhat tuc thoi theo bo loc va tu khoa tim kiem (ke ca `0 SAN PHAM`) *(dinh chinh trich dan Viec 3: truyen `filtered.length` tai `StoreView.tsx:271`, khong phai `groupedProducts.length`)*.
9. **`#75` (`src/components/mall/UniversalMallView.tsx`):** Tang do dam nen ranh thanh tien do `FLASH SALE` (`bg-[#b33012]/90`) + `drop-shadow` giup chu trang `🔥 DANG BAN CHAY / SELLING FAST` ro net toan dai.
10. **`#76` (`src/components/mall/UniversalMallView.tsx`):** Tinh chinh khau hieu EN `"Multi-Industry & Digital Marketplace"` kem `whitespace-nowrap` de khong bi cat cut tren desktop.
11. **`#77` (`src/App.tsx`):** Gioi han `<FloatingAnnouncement>` chi tu mo tren `mallSubView === 'home'`, cham dut tinh trang che bo loc khi vao `/store` lan dau.
12. **`#78` (`src/components/StoreView.tsx`):** Mo rong o tim kiem (`sm:w-64 md:w-72`) va gon hoa placeholder EN `"Search codes & packages..."` khong con bi cat chu cuoi.

### 2.3. Nhom 2 (`modals-ui`) — Chi Tiet, Thanh Toan, Chia Se & Gio Hang (10 Hang Muc Con / 9 Cum Sua)
1. **`#18` & `#19` (`src/components/ProductCheckoutModal.tsx` — 2 hang muc):** Gate man hinh yeu cau dang nhap theo `isPhysical` (`#18`: don vat ly hien thi dat giao van & theo doi van don thay vi nhan ma qua tang) va dua toan bo chuoi JS/ternary con lai vao `t('checkoutModal.*')` (`#19`: `169` lan goi `t('checkoutModal.*')`, `0` ternary `isEn ?`).
2. **`#20` (`src/components/ProductDetailModal.tsx`):** Them `aspect-square max-w-[360px] max-h-[360px] sm:max-w-[420px] sm:max-h-[420px]` cho khung anh san pham → khung vuong chuan tren desktop.
3. **`#21` (`src/components/ProductDetailModal.tsx`):** Gate the bao chung thu 2 theo `isPhysicalProduct` (`GIAO HANG TOAN QUOC` / `1–3 ngay lam viec` voi icon `Truck` cho hang vat ly).
4. **`#27` (`src/components/ProductDetailModal.tsx`, `src/components/ProductCheckoutModal.tsx`):** Thong nhat don vi tien hang vat ly qua `formatCurrency` (`d` o VI / `VND` o EN), xoa bo tinh trang lan `"100 d"` va `"100 Core"`.
5. **`#28` (`src/components/ProductCheckoutModal.tsx`):** Hien thi ro kho gui (`warehouse_address` / `origin`) va tong khoi luong (`weight_grams × so luong`) ngay trong khoi chon don vi van chuyen.
6. **`#29` (`src/locales/en.json`):** Thay ky hieu `"₫"` bi lan trong 3 khoa tieng Anh (`shippingDelayVoucher`, `freeShippingLabel`, `sandboxTopupBtn`) sang chuan `"VND"`.
7. **`#30` (`src/components/PackageShareModal.tsx`):** Gate nhan loai san pham (`San Pham Vat Ly` / `Physical Item`) va gia (`formatCurrency`) cho hang vat ly thay vi `"GOI CODE"` + `Core`.
8. **`#79` (`src/components/cart/CartDrawerModal.tsx`):** Sua chia so it/nhieu ban EN (`"1 item"` / `"Total (1 item):"` khi so luong = 1).
9. **`#80` (`src/components/cart/CartDrawerModal.tsx`):** Tinh dong bo `totalItemCount`, `totalCore`, `groupedStores` bang `useMemo` tu cung 1 snapshot `cartItems` va chi goi `syncWithServer()` khi gio local rong kem khoa nut `isSyncingCart`, ngan nhan doi so luong thoang qua.

### 2.4. Nhom 3 (`seller-admin`) — Seller Center, Admin, Cache Tinh & Kiem Thu Lien Shop (11 Hang Muc Con / 7 Cum Sua)
1. **`#10` (`AGENTS.md`):** Cap nhat dong 70–71 phan anh dung co che Turnstile `siteverify` Fail-Closed thuc te (bo mo ta placeholder `'cf_turnstile_verified'` cu).
2. **`#33-sw` (`public/sw.js`) & `#34` (`public/_headers`) — 2 hang muc con:** Nang `codegame-pwa-v10`, kiem tra MIME bang `isValidStaticAssetResponse` truoc khi `cache.put` o nhanh SWR chung (`#33-sw`); doi 8 file goc dat ten co dinh (`/logo.webp`, `/og-image-thumb.webp`...) sang `max-age=86400, stale-while-revalidate=604800`, chi giu `immutable` cho `/assets/*` co hash (`#34`).
3. **`#54`, `#60`, `#61` (`scripts/tests/test_intershop_affiliate.ts`) — 3 hang muc:** Tra ban sao nong `{ ...row }` o toan bo nhanh `SELECT` cua mock D1 (`#54`); mo rong Test 19 kiem tra ep san `locked_price < MAP`, luu `show_supplier === 0`, `GET /webhooks`, `POST /:id/test` va `POST .../retry` (`#60`); them Test 21 kiem tra ma nguon `partners/index.ts` bat buoc co `>= 2` truy van `FROM seller_orders` va `0` `FROM orders` (`#61`, nang suite lien shop `20 → 21` bai).
4. **`#56` (`src/admin/modules/InterShopAffiliateModule.tsx`):** Gan `cache: 'no-store'` va hien thi trang thai dang tai cho 5 the KPI toi khi lan tai dau hoan tat.
5. **`#65` (`src/locales/vi.json`):** Dich `sellerAffiliate.whPingBtn` sang `"Kiem tra Ping"` o tieng Viet.
6. **`#68` & `#71` (`src/components/seller/SellerCenterView.tsx`) — 2 hang muc:** Dua thong bao loi 404 khong co gian hang vao `t('sellerCenter.noStoreAccessError')` (`#68`); bo sung o nhap `stock_quantity` cho form tao/sua Hang Vat Ly (`#71a`), nap phan trang `/api/games?page=1..totalPages&limit=100&sort=name_asc` voi tran an toan `15` trang / `1.500` game (du tron `593` game hien tai kem o loc nhanh — `#71b`), va noi nut Xoa san pham (`DELETE /api/seller/products/:id`) giu chuan bang 1 man hinh Rule 9 (`#71c`).
7. **`#43` (`src/admin/modules/ApiKeysModule.tsx`):** Song ngu hoa khung tieu de, thanh preset, tab, bo loc, header bang va cac nut thao tac chinh qua `t('apiKeys.*')` (`91` lan goi; phan chuoi modal/toast con lai ghi nhan o §5 Backlog).

### 2.5. Nhom 4 (`edge-backend`) — Cloudflare Edge Worker & Dich Vu D1 (11 Hang Muc Con / 9 Cum Sua)
1. **`#15` (`functions/services/d1_service.ts`):** Cap nhat `lastSchemaTiming` ngay truoc khi resolve `schemaUpgradesPromise` va tra `Promise<SchemaTiming>` de cac request dong thoi khong doc nham so do cu (them `1` check da dong `d1_concurrent_schema_timing_shared_run` tai `test_supplier_connectors.ts:352`).
2. **`#16` (`functions/api/sync-lite.ts`):** Dua `() => getMultipleSettingsD1(...)` truc tiep vao trong `timed(...)` de `settings;dur` do tu dung thoi diem khoi chay truy van D1 (`1` check da dong `reg16_sync_lite_server_timing_settings`).
3. **`#33-d1` (`functions/game_icons/[file].ts`, `functions/_worker.ts`) & `#35` (`functions/api/products/index.ts`) — 2 hang muc con:** Kiem tra `row.content_type` khop `^image/` kem `X-Content-Type-Options: nosniff` (`#33-d1`: `4` check `reg33d1_*`); chuan hoa fallback anh vat ly o ca 3 nhanh thanh `'/game_icons/physical-default.webp?v=2'` (`#35`: `1` check da dong `reg35_products_physical_cover_v2`).
4. **`#44` (`functions/services/supplier_connector_service.ts`):** Phan tach ro 4 ly do (`SUPPLIER_NOT_FOUND`, `SUPPLIER_INACTIVE`, `SUPPLIER_NOT_POSTPAID_MODE`, `CREDIT_LIMIT_EXCEEDED`) trong `reserveSupplierCreditAtomic` *(dinh chinh Viec 5: rieng `#44` co **`3` check `reg44_*`** tai `test_supplier_connectors.ts:1044,1054,1073`; toan suite `test_supplier_connectors.ts` tang `112 → 118` = `+6` check do cong them `2` check `reg66_*` cua `#66` va `1` check da dong `d1_concurrent_schema_timing_shared_run` cua `#15`)*.
5. **`#45` & `#48` (`functions/_worker.ts`, `functions/services/d1_service.ts`) — 2 hang muc:** Gan du `ETag` va `X-Catalog-Epoch` cho moi nhanh `/api/sync` ke ca `?nocache=1` (`#45`: `1` check da dong `reg45_*`), dong nhat truong `icon_verified`/`icon_source` cua `upcomingGames` va clone memory cache ca chieu doc lan chieu ghi tranh dot bien cheo (`#48`: `1` check da dong `reg48_*`).
6. **`#46` (`functions/api/giveaways/claim.ts`, `simulate.ts`, `functions/_worker.ts`):** Chan double-bump catalog epoch bang `WeakSet bumpedRequests` o 2 tuyen giveaways va khong bump khi `simulate` tra loi hoac `0` ban ghi *(dinh chinh Viec 5: rieng `#46` co **`3` check `reg46_*`** tai `test_catalog_epoch_sync.ts:540,551,561`; toan suite `test_catalog_epoch_sync.ts` tang `71 → 85` = `+14` check trong PART 6 do dung chung cho 8 muc: `1` `#16` + `4` `#33-d1` + `1` `#35` + `1` `#45` + `1` `#48` + `3` `#46` + `1` `#47` + `2` `#50`, gom `4` loi goi `check(...)` da dong)*.
7. **`#47` (`functions/api/orders/status.ts`, `functions/services/d1_service.ts`):** Tu dong bump catalog epoch khi `checkAndExpireOrdersD1` / `checkAndExpireSellerOrdersD1` thu hoi ≥ 1 don qua han ve kho (`1` check `reg47_order_expiry_bumps_catalog_epoch_once`; luu y co che het han chay lazy khi co trigger doc/kiem trang thai).
8. **`#50` (`functions/api/admin/affiliate/index.ts`):** Chi ghi `revoked_at = nowIso` khi trang thai la `'REVOKED'`, giu nguyen bang `COALESCE` khi `'SUSPENDED'` (`2` check `reg50_*`).
9. **`#66` (`functions/services/supplier_connector_service.ts`):** Thuc thi `webhook.retry_max` (toi da `1..3` lan thu tren loi mang/timeout/HTTP `>= 500` hoac `429`, dung ngay o lan 1 voi `4xx` nhu `404`/`405` de khong treo Ping) va ghi dung so `attempts` thuc te (`2` check `reg66_*`).

---

## §3. Bang Chung 6 File Log Chuan LF Trong Repo (`9837e04` — `disk` == `git cat-file -s`) & Do Doc Lap Tu Dien

| Hang muc | Ket qua do truc tiep tu chinh file log | File log trong repo | Kich thuoc (`fs.statSync` == `git cat-file -s`) |
|---|---|---|---|
| **Bo test (`npm test`)** | Tong cong **`246/246` PASS** qua 5 suite (`12` icons + `10` products + `118` suppliers + `85` sync-epoch + `21` intershop; moi suite in `passed == total`) | `docs/test_full_check.log` | **`7.016` B** (`7016 == 7016`) |
| **I18N Guard (`check:i18n`)** | **`23/23` PASS (`0` vi pham)**, timestamp `2026-11-27T18:15:54.134Z` *(log khong in tong so khoa tu dien — xem dong do doc lap ben duoi)* | `docs/i18n_full_check.log` | **`1.521` B** (`1521 == 1521`) |
| **Audit `--all` 119 file** | Quet **`119` file `.tsx`**, tong vi pham giam tu `2.959` (`8ce261d`) xuong **`2.895` (`-64` vi pham)** | `docs/check_hardcoded_i18n_all.log` | **`493.009` B** (`493009 == 493009`) |
| **TypeScript (`tsc`)** | `homepage_exit=0` (`HOMEPAGE_TSC_OK`); `full_tsc_exit=2`, tong loi giam xuong **`1.692`** (`-25` so voi `1.717` o `7770896`, `0` loi moi); `TS6133 = 467` (`-16` so voi `483`, `0` moi vs `75fa59b`) | `docs/tsc_full_check.log` | **`243.068` B** (`243068 == 243068`) |
| **Bao mat Rule 10** | `ZERO_RULE10_VIOLATIONS` (`0` khoa `wcg_*`, `0` Telegram token, `0` private key; noi dung khong doi so voi `7770896`) | `docs/rule10_scan.log` | **`78` B** (`78 == 78`) |
| **Build & Lean Guard** | Pre **`5/5`** + Post **`4/4` PASS**; `Injected Build ID: 8ce261d` *(hash cha theo Phuong an A; ban deploy live mang `X-Build-Id: 9837e04`)*; `AdminApp`: **`567.02 KB`**; `UniversalMallView`: **`591.23 kB`**; `_worker.js`: **`6.75 MB`**; `dist/`: **`68.74 MB`** | `docs/build_success.log` | **`18.965` B** (`18965 == 18965`) |

- **Do doc lap doi xung tu dien (dinh chinh nguon Viec 4):** Dem flatten truc tiep cac khoa la trong 2 tep `src/locales/vi.json` va `src/locales/en.json` dat **`2.498 / 2.498` khoa la (`0` thieu o ca 2 chieu `vi → en` va `en → vi`)** — con so nay do truc tiep tren 2 file JSON tu dien, khong phai trich tu `docs/i18n_full_check.log`.

---

## §4. Kiem Chung Live Trinh Duyet That & API (`X-Build-Id: 9837e04`)

- **Header & Hop dong API live:**
  - `GET /api/sync?nocache=1` → `200`, `X-Build-Id: 9837e04`, `ETag: W/"sync-1795798936409_cmrl"`, `X-Catalog-Epoch: 1795798936409_cmrl`, `upcomingGames` (`37` muc) khop `icon_verified`/`icon_source` voi `/api/sync`.
  - `GET /logo.webp` → `Cache-Control: public, max-age=86400, stale-while-revalidate=604800` (da bo `immutable` 1 nam).
- **Trinh duyet that (Light theme, `consoleErrors = 0`, `overflowX = false`):**
  - Da kiem truc tiep bo dem dong `/store` (`4 → 1 → 0 → 4`, khong popup chan — `#74, #77`), tieu de bai tin `/news` nen trang chu `#0f172a` (`#72`), phu de EN & o tim kiem `/en/store` khong cat chu (`#76, #78`), doi ngon ngu footer giu nguyen `/en/store` & `/en/ban-hang` (`#67`), thanh tien do Flash Sale cam dam ro net (`#75`), khung anh san pham so vuong & nhan `"Standard processing"` (`#20, #22`), va gio EN `"1 item"` / `"Total (1 item):"` (`#79, #80`, da xoa sach gio ve `0` sau kiem thu).
  - **Gioi han kiem chung bang mat doi voi hang vat ly:** Ke live hien tai co `0` san pham vat ly dang mo ban (`Physical Goods (Ship) 0`), nen cac nhanh gate hang vat ly cua `#18, #20, #21, #28, #30` trong dot nay moi xac minh o cap ma nguon; kiem bang mat can co 1 san pham vat ly that tren ke (ngoai pham vi dot nay).

---

## §5. Backlog Con Lai (Khong Sua Code Dot Nay), Blocked & Khoi Phuc An Toan

- **Backlog da ghi nhan ro pham vi:**
  1. **Duong dan anh `` `/game_icons/${...}` `` tran ngoai 4 file pham vi `#32` (Viec 2):** Quet `git grep -n "/game_icons/\${" -- src/` tren toan `src/` con **`72` hit** tren `21` file (`41` hit trong `src/admin/` tren `10` file + `31` hit ngoai `src/admin/` tren `11` file — nhieu nhat o `GiveawaysView.tsx` `10` hit, `AdminView.tsx` `4` hit, `newsService.ts` `3` hit); tru `2` hit hop le trong chinh helper `src/utils/safeImageUrl.ts:38,50` con **`70` hit tran thuc te tren `20` file trong `src/`** can chuyen sang `safeGameIconUrl` o dot sau. Ngoai ra phia `functions/` con `70` hit tren `14` file (dung chuoi duong dan phia server).
  2. **Chuoi ghi cung con lai trong `ApiKeysModule.tsx` ngoai phan khung `#43`:** Tieu de ben trong modal `"Danh sach quyen co the cap (... quyen da chon)"` (`src/admin/modules/ApiKeysModule.tsx:3733`), mo ta chi tiet tung scope va mot so chuoi toast/confirm van ghi cung tieng Viet (nam trong `2.895` vi pham cua `docs/check_hardcoded_i18n_all.log`).
  3. **Ternary ghi cung o nhanh `catch` cua `SellerCenterView.tsx` (`#71c`):** Tai commit `ee88279`, 5 dong (`L201, L470, L494, L629, L662`) dung `isEn ? 'Cannot connect to server.' : 'Loi ket noi may chu.'`, rieng dong **`L416` dung `'Khong the ket noi den may chu.'`** thay vi qua khoa `t()`.
  4. **Tran phan trang `#71b` (`SellerCenterView.tsx:228`):** Dang nap toi da `15` trang (`1.500` game) — du cho catalog hien tai (`593` game), se can nang tran hoac tim kiem server-side neu catalog vuot `1.500` game trong tuong lai.
  5. **Chuoi loi phia server & Dot 2 NCC ngoai:** Mot so `data.error` tra truc tiep tu API backend (`/api/seller-orders/multi`) van viet bang tieng Viet phia server; Dot 2 ket noi nha cung cap ngoai van cho thong tin API doi tac.
- **Blocked:** Khong co.
- **Khoi phuc an toan (khi can):**
  ```bash
  git revert 9837e04 8ce261d --no-edit && git push origin main && npm run deploy:all
  ```
