# Bao Cao Sua Loi Gio Hang Da Tab, Hang Doi Thao Tac Ben IndexedDB & Bien Nhan `payload_hash` Sau `075637c` — SHA `48ccb55` (06/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Pham vi & Rang buoc an toan Production (`100%` tuan thu)**:
> - Chi tac dong **Universal Mall** (`universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`).
> - **`0` migration D1 moi** (`schema_migrations = 79/79` giu nguyen toan ven).
> - **`0` chinh sua/truy van `apps/scamer/**` hay bang Scamer**.
> - **KHONG chay `K2 --apply`** (giu nguyen mo ta that tren live).
> - Giu nguyen khoa D1 `key_system_master`, giu **TAT** 7/7 co tinh nang so (`/api/digital/features`) va 3 cong tac thi diem P2P (`/api/peer-market/config`: `enabled: false, allow_create: false, default_hold_hours: 24, default_offer_ttl_hours: 24`).
> - Khong dung nhom `§6` cho chu so huu (`GEMINI_API_KEY`, `CRON_SECRET`, CI D1 `7403`, `tomar@synqp.com`, scam v1.4, mo ta EN `B13`).
> - **Khong bao gio xoa hang loat bien lai `wcg_cart_*`** trong huong dan rollback.

---

## 1. Nguyen Nhan Goc Re (Root Cause)

1. **P1 #1 (Xoa Nham San Pham Chua Tung Thay Khi Bam "Xoa tat ca" O Tab A Trong Luc Tab B Thay Doi Gio — Tai Hien Doc Lap Tren `075637c`)**:
   - Trong `075637c`, `CartDrawerModal.tsx` doc `items` va `serverVersion` qua 2 duong roi nhau, nen khi Tab B xoa/them thay the san pham o nen (`v7 → v8`), `CartDrawerModal` o Tab A co the gan `expected_version = 8` (moi nhat) voi danh sach hien thi cu (`items@v7`), gui `DELETE /api/cart?expected_version=8` → HTTP `200`, xoa luon san pham moi chua tung xuat hien tren man hinh Tab A (`docs/before_fix_repro_075637c.log`: `sentVer=8, status=200, serverItemsAfterConfirm=[]`).
   - Dong thoi hop xac nhan dang mo o Tab A khong tu huy khi Tab B phat tin hieu cap nhat cheo tab, va phan hoi `GET` cham tu lan mo truoc co the ghi de phien moi sau khi dong/mo nhanh ngan gio.
2. **P1 #2 (Mat Vinh Vien Gio Khach A + B Khi Dang Nhap Roi Bam "Them vao gio" San Pham C Truoc Khi Mo Ngan Gio — Tai Hien Doc Lap Tren `075637c`)**:
   - Trong `075637c`, sau khi khach them A + B roi dang nhap, `App.tsx` goi `setActiveAccount()` nhung chua tu chay `syncWithServer()`; neu nguoi dung mo `ProductDetailModal` bam them C ngay, `addToCart()` gui `POST /api/cart/items` truc tiep va ghi de `ownerId` sang `member:<id>`, xoa mat dau vet gio khach A + B (`docs/before_fix_repro_075637c.log`: `guestSeededCount=2, mergeCalls=0, addCalls=1, badgeAfterOpen="1", serverItemsAfterOpen=["sprod_item_c_before_repro"]`).
3. **5 Gia Co Ky Thuat Bat Buoc Sau Chot V2**:
   - **Luu tru ACID da tab khong le thuoc `navigator.locks`**: `localStorage` khong co giao dich nguyen tu; chuyen toan bo trang thai gio hang sang IndexedDB (`universal_mall_cart_v2`, store `cart_state`, key `'singleton'`) dung `IDBTransaction('readwrite')` thuan, kem guong `v1` don dieu 3 pha (`writing: true → v1 → writing: false` + `mirroredRevisionSeq`) de doc dong bo trong giao dich IDB khong xung dot voi tab v2 song song.
   - **Bien nhan may chu co `payload_hash` + `409` cho moi thao tac mon & gop khach**: Ngan tai su dung cung `op_id` / `merge_op_id` voi payload khac (kiem tra ca truoc giao dich lan sau va cham `UNIQUE`), dong thoi ho tro `GET /api/cart?check_item_op_id=...` + `cart_capabilities` (`item_op_receipts: true`) giup client tranh nhan doi so luong khi mat phan hoi tren ca mixed-version (`075637c` ↔ `v2`).
   - **Hang doi FIFO theo tai khoan + chot 3 lop phien song (`resolveLiveActiveOwnerId`)**: Doc ca `localStorage` lan `sessionStorage` + `accountSessionSeq`, co lap tuyet doi chuyen tai khoan A → B → A, tam dung khi `401/403`, huy thao tac phu thuoc khi loi `400/404/409/422` kem banner giai thich song ngu, va xu ly day du 3 nhanh di tru `075637c` (`legacyUnscopedPendingMerge` + `confirmLegacyMergeIntoCurrentAccount` xa xong merge dang chay truoc khi xac nhan, khong bao gio bo roi mon cu).
   - **San phien ban may chu toan cuc (`EFFECTIVE_VERSION_SQL_EXPR` + `raiseCartVersionFloor`)**: Dam bao neu phai rollback qua ban chua phien ban hoa `5b082f0` roi nang lai, moi tai khoan (ke ca tai khoan chua co dong `wcg_cart_state_v1:*`) deu co phien ban hieu luc `>= floor` ma khong can xoa bien lai.
   - **Chuan hoa bao cao & ngan sach chunk `index-*.js < 650 KB`**: Tach `cartService` & `cartStorage` sang chunk `cart-service` trong `vite.config.ts` de giu `index-*.js` duoi nguong `650 KB` cua Lean Guard; dinh chinh `confirmed_cleared` → `applied`, tach ro bo dem mo phong cua may chu gia fixture khoi `db.batch()` SQLite that, va go huong dan xoa hang loat `wcg_cart_*` khoi bao cao cu.

---

## 2. File Da Sua / Tao Moi

- **Server Gio Hang, Bien Nhan `payload_hash`, San Phien Ban & `cart_capabilities` (`f2088d0`)**:
  - [`functions/services/cart_service.ts`](../functions/services/cart_service.ts): Them `CART_ITEM_OP_KEY_PREFIX`, `CART_VERSION_FLOOR_KEY`, `CART_CAPABILITIES`, `EFFECTIVE_VERSION_SQL_EXPR` ap dong bo tren toan bo 6 duong doc/rao phien ban, SHA-256 thuan TS dong bo (`computeCanonicalSha256Hex`, `computeItemOpPayloadHash`, `computeMergeOpPayloadHash`), `CartOpPayloadMismatchError` (`409 CART_OP_ID_PAYLOAD_MISMATCH`), `CartOpInvalidError` (`400 CART_ITEM_OP_INVALID`), `raiseCartVersionFloor(db, { minStep, reason })`, va bien nhan thuan `INSERT` + kiem `payload_hash` truoc/sau va cham tren `syncCartForUser`, `addCartItem`, `updateCartItemQuantity`, `removeCartItem`.
  - [`functions/api/cart/index.ts`](../functions/api/cart/index.ts), [`functions/api/cart/sync.ts`](../functions/api/cart/sync.ts), [`functions/api/cart/items/index.ts`](../functions/api/cart/items/index.ts), [`functions/api/cart/items/[id].ts`](../functions/api/cart/items/%5Bid%5D.ts): Mo CORS `X-Idempotency-Key`, `check_item_op_id`, `item_op_status/applied_version/payload_hash`, `merge_op_payload_hash`, `cart_version_floor`, `cart_capabilities`, `409 CART_OP_ID_PAYLOAD_MISMATCH`, `400 CART_ITEM_OP_INVALID`, `idempotent_replay`, `batch_executed`.
- **Luu Tru IndexedDB ACID & `CartService` v3 (`9d910df`, `48ccb55`)**:
  - [`src/services/cartStorage.ts`](../src/services/cartStorage.ts) *(tao moi)*: `IndexedDbCartStorage` (`universal_mall_cart_v2`, store `cart_state`, key `'singleton'`, `0` phu thuoc `navigator.locks`), `MemoryCartStorage` co hook loi kiem thu, `computeCartItemsDigest`, `computeClientItemOpPayloadHash`, `computeClientMergeOpPayloadHash`, `projectEffectiveCartItems`, di tru 1 lan tu `075637c`, guong `v1` don dieu 3 pha.
  - [`src/utils/crossTabSync.ts`](../src/utils/crossTabSync.ts): Them su kien `'CART_UPDATED'` mang `revisionSeq`, `cartV1External`, va goi `BroadcastChannel.unref?.()` tranh treo tien trinh Node 24.
  - [`src/services/cartService.ts`](../src/services/cartService.ts): Chuyen toan bo thao tac sang giao dich ben (`addToCartDurable`, `updateQuantityDurable`, `removeFromCartDurable`, `setActiveAccountDurable`, `clearGuestCartIfMatching`), chot 3 lop phien song `resolveLiveActiveOwnerId()`, chup nguyen tu 1-snapshot 1-`mergeOpId`, xa hang doi FIFO dau hang co reconcile-and-pop nguyen tu (`0` nhan doi), chan fallback nhan doi khi backend thieu `item_op_receipts`, huy thao tac phu thuoc khi loi `400/404/409/422`, tam dung `401/403`, va xa xong merge dang chay truoc khi xac nhan `confirmLegacyMergeIntoCurrentAccount()` (`48ccb55`).
- **Giao Dien Gio Hang, Callers Them Gio, Song Ngu VI/EN & Chunk Build (`ffc73a3`, `346ab7b`)**:
  - [`src/components/cart/CartDrawerModal.tsx`](../src/components/cart/CartDrawerModal.tsx): 1 nguon snapshot nguyen tu `renderedCart`, dung `tRef` tranh kich sync thua khi doi VI ↔ EN, khoa `drawerSessionSeqRef` + `clearIntentNonceRef`, tu huy xac nhan xoa khi tab khac doi gio, gan chat `(itemsDigest, ownerId, serverVersion)` vao `DELETE`, them `data-reconcile-status`, `cart-rejected-ops-banner`, `cart-legacy-merge-review-banner`.
  - [`src/App.tsx`](../src/App.tsx), [`src/components/ProductDetailModal.tsx`](../src/components/ProductDetailModal.tsx), [`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx), [`src/components/seller/PublicStoreView.tsx`](../src/components/seller/PublicStoreView.tsx), [`src/components/wishlist/WishlistDrawerModal.tsx`](../src/components/wishlist/WishlistDrawerModal.tsx): Nang cap toan bo diem bam them gio sang `await cartService.addToCartDurable(...)` kem khoa chong bam kep `addingToCartRef` & thong bao loi luu tru; `App.tsx` noi `setActiveAccountDurable().then(() => syncWithServer())`.
  - [`src/locales/vi.json`](../src/locales/vi.json), [`src/locales/en.json`](../src/locales/en.json): Them 12 cap khoa `cart.*` doi xung (`138/138` khoa khop, `0` vi pham `check:i18n`).
  - [`vite.config.ts`](../vite.config.ts): Tach `cartService` & `cartStorage` sang chunk `'cart-service'` giu `index-*.js < 650 KB` dat Lean Guard.
- **Kiem Thu Schema D1 That (#50) & 2-Tab Chromium CDP (`b4a0b14`, `48ccb55`)**:
  - [`scripts/tests/test_post_075637c_cart_fixes.ts`](../scripts/tests/test_post_075637c_cart_fixes.ts) *(tao moi, Suite #50 dang ky trong [`package.json`](../package.json))*, [`scripts/tests/test_post_5b082f0_handoff_fixes.ts`](../scripts/tests/test_post_5b082f0_handoff_fixes.ts), [`scripts/tests/fixtures/post-a199188-browser-fixture.tsx`](../scripts/tests/fixtures/post-a199188-browser-fixture.tsx), [`scripts/verify-visual-cdp.mjs`](../scripts/verify-visual-cdp.mjs).

---

## 3. Kiem Thu Da Chay

1. **Tai hien doc lap BEFORE tren `075637c`** ([`before_fix_repro_075637c.log`](before_fix_repro_075637c.log)): Xac nhan loi that cua ca P1 #1 va P1 #2 truoc khi sua.
2. **Suite #50 — Handler that + SQLite tren `schema/d1_prod_schema.sql`** (`npm run test:post-075637c-cart`): `4/4 PASS` (`C50.1`, `C50.2`, `C50.3`, `C50.4`), kiem chung truc tiep `db.batch()`, `payload_hash` `409`, `raiseCartVersionFloor` 2 lan lien tiep (ca tai khoan co dong & chua co dong), mixed-version `075637c ↔ v2`, FIFO da tab, `sessionStorage`-only, `QuotaExceeded`, `R1→R2→R1` dedup va 3 nhanh di tru `075637c`.
3. **Suite #49 (`test:post-5b082f0-handoff`, `5/5 PASS`), Suite #48 (`test:post-387393f-handoff`, `7/7 PASS`), toan bo `50/50` suite trong `npm test` (`214` passed, `0` failed)**.
4. **8 Cong Clean Detached Worktree tren `48ccb55`** (`run-release-verification.mjs --clean-worktree`, `DIRTY_FILES = 0`): `8/8` PASS (`0` skipped).
5. **Chromium CDP Fixture 2 Tab That (may chu gia lap hop dong API fixture — tach bach khoi SQLite `db.batch()`)** ([`visual_cdp_fixture_48ccb55.log`](visual_cdp_fixture_48ccb55.log)): Kiem 2 tab Chrome that cung origin/profile/IndexedDB/`BroadcastChannel`, tat `navigator.locks`, `3A–3L` (gom bam nut `<ProductDetailModal>` that, mat phan hoi, bam kep, dong bo da tab, chuyen tai khoan, di tru lanh `075637c` sau dong Tab 2), M5, P1/K7, i18n, A6, A7 — `VISUAL_CDP_VERIFY_EXIT = 0`, `consoleErrors = []`.
6. **Hau kiem Production Live chi doc tren `48ccb55`** ([`verify_pages_release_48ccb55.log`](verify_pages_release_48ccb55.log), [`verify_policy_links_48ccb55.log`](verify_policy_links_48ccb55.log), [`public_test_artifacts_audit_48ccb55.log`](public_test_artifacts_audit_48ccb55.log), [`live_readonly_flags_48ccb55.log`](live_readonly_flags_48ccb55.log), [`visual_cdp_live_48ccb55.log`](visual_cdp_live_48ccb55.log)).

---

## 4. Ket Qua Thuc Te (Trich Xuat Tu Dong Tu `docs/release_metrics_48ccb55.json` & Log Da Commit)

### 4.1. Doi Chieu BEFORE (`075637c`) vs AFTER (`48ccb55`)

| Kich ban kiem chung | BEFORE (`075637c`, [`before_fix_repro_075637c.log`](before_fix_repro_075637c.log)) | AFTER (`48ccb55`, [`visual_cdp_fixture_48ccb55.log`](visual_cdp_fixture_48ccb55.log) & Suite #50) |
|---|---|---|
| **P1 #1 — Xoa gio Tab A khi Tab B doi mon o nen** | Tab A hien thi 2 mon cu (`showsNewUnseenItem=false`) nhung gui `DELETE expected_version=8` → **HTTP `200`**, xoa sach mon moi (`serverItemsAfterConfirm=[]`, `v9`). | **Tien xac nhan:** Tab A tu huy xac nhan ngay khi nhan su kien cheo tab (`crossTabAutoInvalidatedZeroDeletes=true`, `0` DELETE) & hien banner VI/EN. **Hau xac nhan:** Gui `expected_version=21` so voi server `v22` → **HTTP `409`**, **`postConfirmSimulatedDeleteOpsDelta=0`**, mon moi cua Tab B bao toan 100%. |
| **P1 #2 — Khach A+B → Dang nhap → Bam nut `ProductDetailModal` them C ngay** | `guestSeededCount=2`, `mergeCalls=0`, `addCalls=1`, `badgeAfterOpen="1"`, `serverItemsAfterOpen=["sprod_item_c_before_repro"]` — **mat vinh vien A + B**. | Chup nguyen tu 1-snapshot 1-`mergeOpId` + xep FIFO cho C → xa du `[A, B, C]` (`qty=1` ca 3, `219 Core`, `realProductDetailModalAddCWithGuestAB=true`, `fastDoubleClickStayedQty1=true`, `lostResponseCReloadZeroRePostQty1=true`). |
| **2 tab that tat `navigator.locks` cung them mon khach** | De mat 1 mon do read-modify-write `localStorage` khong ACID. | IndexedDB `readwrite` ACID (`storageBackendKind="indexeddb"`), reload ca 2 tab con du ca 2 san pham (`webLocksDisabledConcurrent2TabGuestAdd.pass=true`). |
| **2 tab that dang nhap dong thoi tren `[A, B]`** | Nguy co gop 2 lan nhan doi so luong. | `twoTabSimultaneousLoginExactOneMergeOp=true` (dung `1` thao tac merge mo phong tren fixture; `1` `db.batch()` tren Suite #50 SQLite), `A=1, B=1`. |
| **Di tru `075637c` khong ro chu (`candidateOwnerId=null`)** | Khong kiem soat so huu hoac tu gop nham tai khoan. | Khong tu gop (`0` merge tu dong), hien `cart-legacy-merge-review-banner`, xac nhan thu cong giu nguyen `merge_legacy_cdp_01` (`legacy075637cUnscopedManualConfirmPreservedOpId=true`). |
| **Tach ro bo dem fixture vs SQLite `db.batch()`** | Chua tach ten truong trong log fixture. | Fixture gan nhan tuong minh `mockContractEnvironment="vite_fixture_mock_server_not_sqlite_d1_batch"` (`fixtureServerHttpDeleteCalls=13`, `fixtureServerSimulatedDeleteOps=6`, `fixtureServerHttpGetCalls=35`, `fixtureServerHttpSyncCalls=7`, `fixtureServerSimulatedMergeOps=6`, `fixtureServerHttpItemCalls=6`, `fixtureServerSimulatedItemOps=5`); `db.batch()` that kiem tren `schema/d1_prod_schema.sql` trong Suite #50 (`4/4 PASS`). |

### 4.2. Cong 8-Gate Clean-Worktree & TSC `baselineSha` (`docs/release_metrics_48ccb55.json`)
- **SHA phat hanh**: `48ccb55` (`48ccb55fdbda5b4b3a01d28086341d79561cbdee`), `dirtyFiles = 0`, `cleanWorktree = true`, thoi diem `2026-12-06T16:02:45.776Z` → `2026-12-06T16:13:07.628Z`.
- **8/8 Cong PASS (`0` failed, `0` skipped)**:
  - `tscPass1Exit = 0` ([`tsc_check_success.log`](tsc_check_success.log)).
  - `tscPass2Errors = 1600 <= baselineCurrent = 1601` (`deltaVsCurrentBaseline = -1`, `deltaVsA3f59aa = -12`, `tscPass2RawExit = 2`, [`tsc_full_check.log`](tsc_full_check.log)).
  - **`perFileRatchet`**: `diffBaseMode = "baselineSha"`, `diffBaseSha = "b8f7b2d"`, `scopeLimited = false`, **`checkedChangedTsFiles = 32`**, **`perFileDiffZeroPassed = true`**, **`perFileRegressions = []`**, `ratchetGatePassed = true`, `canRatchetDown = true`.
  - `check:rule10 = 0` ([`rule10_secrets_check.log`](rule10_secrets_check.log)), `check:i18n = 0` (`73/73` file, [`i18n_check.log`](i18n_check.log)).
  - **`npm test`**: **`50/50` bo PASS (`214` checkmarks passed, `0` failed)** ([`test_suite_full.log`](test_suite_full.log)); `cartRiskBrowser` PASS ([`cart_risk_browser.log`](cart_risk_browser.log)); `utf8GateScratchCheckedFiles = 9 (failed = 0)`.
  - **Canonical Lean Metrics (`leanMatchesDeployExact = true`)**:
    - `AdminApp-UCSVH11x.js`: **`608,891 B` (`594.62 KiB < 600 KiB`)**, sha256 `43f584c5bc0b332ed1837c797b85cbbc9e58c12b550172c0751798f4286e4a87`.
    - `_worker.js`: **`7,348,247 B` (`7.01 MiB <= 10 MiB`)**, sha256 `5a0afc90598f4e4b095b05da09ee0377d2578be9ddac9aa0b9a105affebed5f3`.
    - `dist/`: **`2,571` tep (`74,468,729 B` / `71.02 MiB <= 85 MiB`)**, manifest digest `92f2d5d5046f3b86b7c8e50b137d91c846895585ee2a6b4b26bf8c31bd6b3fcc`.

### 4.3. Mot Duong Phat Hanh Duy Nhat & Hau Kiem Live (`48ccb55`)
1. **GitHub Actions CI run `#47671717089`** (`48ccb55fdbda5b4b3a01d28086341d79561cbdee`):
   - Job `Test & Clean Build` (`146152139037`): **`completed / success`** (Rule 10, Clean Build + Lean Guard, 50 suite hoi quy, Upload artifact `dist`).
   - Job `Deploy Cloudflare Pages & Verify X-Build-Id` (`146153148151`): dung tai **Step 6** (cong D1 CI `7403`, thuoc §6 cho chu so huu); ca Step 11 (`universal-mall-shop`) & Step 12 (`admin-universal-mall`) deu **`skipped`**.
2. **Trien khai goi verified dist ([`deploy_all_48ccb55.log`](deploy_all_48ccb55.log))**:
   - `DIRTY_PRE = 0`, `DIST_MANIFEST_VERIFIED = true` (`2,571/2,571` tep), `utf8DeployDocsCheckedFiles = 75 (failed = 0)`, `D1_MIGRATE_VERIFY_EXIT = 0` (`schema_migrations = 79/79`), `DIRTY_WARNINGS = 0`, `DIRTY_POST = 0`, `DEPLOY_ALL_EXIT = 0`.
   - `universal-mall-shop`: `https://cd8abf25.universal-mall-shop.pages.dev` (`DEPLOY_SHOP_UPLOADED = 104`).
   - `admin-universal-mall`: `https://0b12ffd2.admin-universal-mall.pages.dev` (`DEPLOY_ADMIN_UPLOADED = 104`).
3. **Hau kiem Production Live chi doc (`2026-12-06T16:20:36Z–16:20:58Z`)**:
   - [`verify_pages_release_48ccb55.log`](verify_pages_release_48ccb55.log): `EXPECTED_BUILD_ID = 48ccb55`, `PRODUCTION_VERIFY_EXIT = 0`, `shop_d1_ms = 7–15 ms [13, 7, 7, 7, 15]`, `admin_d1_ms = 6–7 ms [7, 7, 7, 6, 6]`, Queue Worker `/health = 200`.
   - [`verify_policy_links_48ccb55.log`](verify_policy_links_48ccb55.log): **`36/36` routes HTTP `200 OK`**, `14/14` sitemap URLs, `0` failures.
   - [`public_test_artifacts_audit_48ccb55.log`](public_test_artifacts_audit_48ccb55.log): **`0` san pham test cong khai** (`syncLiteStoreProductsCount = 2`, `apiProductsCount = 2`).
   - [`live_readonly_flags_48ccb55.log`](live_readonly_flags_48ccb55.log): `/api/digital/features` (`200`, `48ccb55`) **7/7 co `false`**; `/api/peer-market/config` (`200`, `48ccb55`) `enabled=false, allow_create=false, platform_fee_vnd=0, default_hold_hours=24, default_offer_ttl_hours=24`; `GET /api/cart` unauth tra `401` (`48ccb55`).
   - [`visual_cdp_live_48ccb55.log`](visual_cdp_live_48ccb55.log): `VISUAL_CDP_VERIFY_EXIT = 0`, `consoleErrors = []`, `adminLoginCspPresent = true`, `guestCartItemCount = 0`, 4 route EN `html.lang="en"` (`hasGlobalTranslateNo=false`, `overflowPx=0`, `popstateBackForwardSynced=true`), A6 `9/9` tab VI/EN, M5 focus ring `solid 2px rgb(124, 58, 237)` khop `--color-primary` & `descExpanded` bao toan ca `X` lan `Escape`, M6 `Da xac minh` / `Verified`.

### 4.4. Bang Chung Truc Quan WebP (`docs/visual_evidence/sua_gio_hang_48ccb55_06_12/`)

| Tep WebP | Dung luong | Khung nhin & Ngon ngu | Noi dung xac minh (`48ccb55`) |
|---|---:|---|---|
| [`fixture_after_p1_2tab_clear_blocked_vi_1366x768.webp`](visual_evidence/sua_gio_hang_48ccb55_06_12/fixture_after_p1_2tab_clear_blocked_vi_1366x768.webp) | `31.3 KiB` | `1366×768` VI (Fixture 2-Tab) | P1 #1 AFTER: Chan xoa nham khi Tab B vua doi gio (`409` / tu huy xac nhan), hien banner canh bao VI va giu nguyen ca 2 mon gom mon moi thay the (`99 Core`) |
| [`fixture_after_p2_real_modal_add_c_vi_1366x768.webp`](visual_evidence/sua_gio_hang_48ccb55_06_12/fixture_after_p2_real_modal_add_c_vi_1366x768.webp) | `31.7 KiB` | `1366×768` VI (Fixture 2-Tab) | P1 #2 AFTER: Khach co A+B → dang nhap → bam nut them C that tren `<ProductDetailModal>` → giu tron du `3 mon` (`A=1, B=1, C=1`, `219 Core`) |
| [`fixture_cart_lost_response_recheck_vi_1366x768.webp`](visual_evidence/sua_gio_hang_48ccb55_06_12/fixture_cart_lost_response_recheck_vi_1366x768.webp) | `33.6 KiB` | `1366×768` VI (Fixture) | Xoa gio mat phan hoi sau commit: banner ho phach `Kiem tra lai gio hang`, khoa `Xoa tat ca`, `0` Retry mu |
| [`fixture_cart_clear_confirm_1366x768.webp`](visual_evidence/sua_gio_hang_48ccb55_06_12/fixture_cart_clear_confirm_1366x768.webp) | `32.5 KiB` | `1366×768` VI (Fixture) | Hop xac nhan xoa noi bo (`Huy` autofocus an toan, khong day nut duoi tro chuot) |
| [`live_48ccb55_focus_ring_sf4_x_en_1366x768.webp`](visual_evidence/sua_gio_hang_48ccb55_06_12/live_48ccb55_focus_ring_sf4_x_en_1366x768.webp) | `59.5 KiB` | `1366×768` EN (Live) | Live `48ccb55` SF4 VIP dong `AuthModal` bang chuot `X`: vien focus `--color-primary` ro net quanh `Sign In to Buy (VND 9)` + giu nguyen mo ta dang mo |
| [`live_48ccb55_focus_ring_sf4_x_en_390x844.webp`](visual_evidence/sua_gio_hang_48ccb55_06_12/live_48ccb55_focus_ring_sf4_x_en_390x844.webp) | `28.0 KiB` | `390×844` EN (Live) | Live Mobile `48ccb55` SF4 VIP dong `X`: vien focus `--color-primary` |
| [`live_48ccb55_m5_reviews_vi_1366x768.webp`](visual_evidence/sua_gio_hang_48ccb55_06_12/live_48ccb55_m5_reviews_vi_1366x768.webp) | `55.7 KiB` | `1366×768` VI (Live) | Live `48ccb55` Hiep Khach Hanh VIP dong `X`: vien focus `--color-primary` quanh nut `Dang nhap` khu danh gia |
| [`live_48ccb55_a6_store_en.webp`](visual_evidence/sua_gio_hang_48ccb55_06_12/live_48ccb55_a6_store_en.webp) | `68.4 KiB` | `1366×768` EN (Live) | Live `48ccb55` `/en/store` khop `9/9` tab, duy nhat `1` `Digital Goods` (`aria-pressed="true"`) |

---

## 5. Ma Commit (Commit IDs)

- `f2088d0` — Server cart item-op `payload_hash` receipts, `409 CART_OP_ID_PAYLOAD_MISMATCH`, `EFFECTIVE_VERSION_SQL_EXPR`, `raiseCartVersionFloor` & `cart_capabilities`
- `9d910df` — IndexedDB ACID cross-tab cart storage (`src/services/cartStorage.ts`), `crossTabSync.ts` (`CART_UPDATED` + `unref()`), & `CartService` v3 (`src/services/cartService.ts`)
- `ffc73a3` — Atomic clear-confirm binding in `CartDrawerModal.tsx`, `addToCartDurable` across all callers (`App.tsx`, `ProductDetailModal.tsx`, `UniversalMallView.tsx`, `PublicStoreView.tsx`, `WishlistDrawerModal.tsx`) & 12 symmetric VI/EN keys
- `b4a0b14` — Suite #50 (`scripts/tests/test_post_075637c_cart_fixes.ts`) on real `schema/d1_prod_schema.sql`, Suite #49 FIFO update & real 2-tab Chromium CDP fixture (`verify-visual-cdp.mjs`)
- `346ab7b` — Split `cartService` + `cartStorage` into `cart-service` Vite chunk keeping `index-*.js < 650 KB`
- `48ccb55` — **Production live SHA**: drain active merge before `confirmLegacyMergeIntoCurrentAccount()` and close Tab 2 before cold `075637c` L7 upgrade test

---

## 6. Lenh Khoi Phuc (Rollback An Toan — 0 Xoa Bien Lai `wcg_cart_*`)

> **Quy tac bat buoc khi rollback**:
> - **TUYET DOI KHONG xoa hang loat cac khoa `wcg_cart_*` (`wcg_cart_state_v1:*`, `wcg_cart_clear_op_v1:*`, `wcg_cart_merge_op_v1:*`, `wcg_cart_item_op_v1:*`) trong `system_settings`**, nham bao toan 100% bang chung chong nhan doi/chong xoa lap.
> - Dot nay co **`0` migration D1 moi** (`schema_migrations = 79/79`).

### Phuong an A — Lui ve moc phien ban hoa gan nhat (`075637c` / `8726938`)
```bash
git revert --no-commit 48ccb55 346ab7b b4a0b14 ffc73a3 9d910df f2088d0
git commit -m "revert: rollback post-075637c cart fixes to 075637c"
# Chay lai 8-gate clean-worktree va deploy goi verified dist len ca 2 Pages.
# Luu y: 075637c khong co cart_capabilities.item_op_receipts; ban client 48ccb55 van tuong thich nguoc,
# con sau khi lui toan bo ve 075637c thi giu nguyen 100% khoa wcg_cart_* tren D1.
```

### Phuong an B — Lui sau ve moc chua phien ban hoa (`5b082f0`) roi nang cap lai sau nay
```bash
# 1. Revert ca dot 48ccb55 va dot 075637c bang git revert (khong dung git reset --hard)
# 2. GIU NGUYEN 100% bien lai wcg_cart_* trong system_settings (0 DELETE hang loat)
# 3. Khi nang cap tro lai ban phien ban hoa (>= 48ccb55), goi raiseCartVersionFloor(db, { minStep: 1000, reason: 'post_5b082f0_reupgrade' })
#    de nang san wcg_cart_version_floor_v1 toan cuc — moi expected_version cu truoc rollback (ca tai khoan co/chua co dong state)
#    deu tu dong bi chan 409 ma van giu tron 100% bien lai idempotency cu.
```
