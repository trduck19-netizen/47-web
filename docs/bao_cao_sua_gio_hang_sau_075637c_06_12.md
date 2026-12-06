# Báo Cáo Sửa Lỗi Giỏ Hàng Đa Tab, Hàng Đợi Thao Tác Bền IndexedDB & Biên Nhận `payload_hash` Sau `075637c` — SHA `48ccb55` (06/12/2026)

> **Phạm vi & Ràng buộc an toàn Production (`100%` tuân thủ)**:
> - Chỉ tác động **Universal Mall** (`universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`).
> - **`0` migration D1 mới** (`schema_migrations = 79/79` giữ nguyên toàn vẹn).
> - **`0` chỉnh sửa/truy vấn `apps/scamer/**` hay bảng Scamer**.
> - **KHÔNG chạy `K2 --apply`** (giữ nguyên mô tả thật trên live).
> - Giữ nguyên khóa D1 `key_system_master`, giữ **TẮT** 7/7 cờ tính năng số (`/api/digital/features`) và 3 công tắc thí điểm P2P (`/api/peer-market/config`: `enabled: false, allow_create: false, default_hold_hours: 24, default_offer_ttl_hours: 24`).
> - Không đụng nhóm `§6` chờ chủ sở hữu (`GEMINI_API_KEY`, `CRON_SECRET`, CI D1 `7403`, `tomar@synqp.com`, scam v1.4, mô tả EN `B13`).
> - **Không bao giờ xóa hàng loạt biên lai `wcg_cart_*`** trong hướng dẫn rollback.

---

## 1. Nguyên Nhân Gốc Rễ (Root Cause)

1. **P1 #1 (Xóa Nhầm Sản Phẩm Chưa Từng Thấy Khi Bấm "Xóa tất cả" Ở Tab A Trong Lúc Tab B Thay Đổi Giỏ — Tái Hiện Độc Lập Trên `075637c`)**:
   - Trong `075637c`, `CartDrawerModal.tsx` đọc `items` và `serverVersion` qua 2 đường rời nhau, nên khi Tab B xóa/thêm thay thế sản phẩm ở nền (`v7 → v8`), `CartDrawerModal` ở Tab A có thể gắn `expected_version = 8` (mới nhất) với danh sách hiển thị cũ (`items@v7`), gửi `DELETE /api/cart?expected_version=8` → HTTP `200`, xóa luôn sản phẩm mới chưa từng xuất hiện trên màn hình Tab A (`docs/before_fix_repro_075637c.log`: `sentVer=8, status=200, serverItemsAfterConfirm=[]`).
   - Đồng thời hộp xác nhận đang mở ở Tab A không tự hủy khi Tab B phát tín hiệu cập nhật chéo tab, và phản hồi `GET` chậm từ lần mở trước có thể ghi đè phiên mới sau khi đóng/mở nhanh ngăn giỏ.
2. **P1 #2 (Mất Vĩnh Viễn Giỏ Khách A + B Khi Đăng Nhập Rồi Bấm "Thêm vào giỏ" Sản Phẩm C Trước Khi Mở Ngăn Giỏ — Tái Hiện Độc Lập Trên `075637c`)**:
   - Trong `075637c`, sau khi khách thêm A + B rồi đăng nhập, `App.tsx` gọi `setActiveAccount()` nhưng chưa tự chạy `syncWithServer()`; nếu người dùng mở `ProductDetailModal` bấm thêm C ngay, `addToCart()` gửi `POST /api/cart/items` trực tiếp và ghi đè `ownerId` sang `member:<id>`, xóa mất dấu vết giỏ khách A + B (`docs/before_fix_repro_075637c.log`: `guestSeededCount=2, mergeCalls=0, addCalls=1, badgeAfterOpen="1", serverItemsAfterOpen=["sprod_item_c_before_repro"]`).
3. **5 Gia Cố Kỹ Thuật Bắt Buộc Sau Chốt V2**:
   - **Lưu trữ ACID đa tab không lệ thuộc `navigator.locks`**: `localStorage` không có giao dịch nguyên tử; chuyển toàn bộ trạng thái giỏ hàng sang IndexedDB (`universal_mall_cart_v2`, store `cart_state`, key `'singleton'`) dùng `IDBTransaction('readwrite')` thuần, kèm gương `v1` đơn điệu 3 pha (`writing: true → v1 → writing: false` + `mirroredRevisionSeq`) để đọc đồng bộ trong giao dịch IDB không xung đột với tab v2 song song.
   - **Biên nhận máy chủ có `payload_hash` + `409` cho mọi thao tác món & gộp khách**: Ngăn tái sử dụng cùng `op_id` / `merge_op_id` với payload khác (kiểm tra cả trước giao dịch lẫn sau va chạm `UNIQUE`), đồng thời hỗ trợ `GET /api/cart?check_item_op_id=...` + `cart_capabilities` (`item_op_receipts: true`) giúp client tránh nhân đôi số lượng khi mất phản hồi trên cả mixed-version (`075637c` ↔ `v2`).
   - **Hàng đợi FIFO theo tài khoản + chốt 3 lớp phiên sống (`resolveLiveActiveOwnerId`)**: Đọc cả `localStorage` lẫn `sessionStorage` + `accountSessionSeq`, cô lập tuyệt đối chuyển tài khoản A → B → A, tạm dừng khi `401/403`, hủy thao tác phụ thuộc khi lỗi `400/404/409/422` kèm banner giải thích song ngữ, và xử lý đầy đủ 3 nhánh di trú `075637c` (`legacyUnscopedPendingMerge` + `confirmLegacyMergeIntoCurrentAccount` xả xong merge đang chạy trước khi xác nhận, không bao giờ bỏ rơi món cũ).
   - **Sàn phiên bản máy chủ toàn cục (`EFFECTIVE_VERSION_SQL_EXPR` + `raiseCartVersionFloor`)**: Đảm bảo nếu phải rollback qua bản chưa phiên bản hóa `5b082f0` rồi nâng lại, mọi tài khoản (kể cả tài khoản chưa có dòng `wcg_cart_state_v1:*`) đều có phiên bản hiệu lực `>= floor` mà không cần xóa biên lai.
   - **Chuẩn hóa báo cáo & ngân sách chunk `index-*.js < 650 KB`**: Tách `cartService` & `cartStorage` sang chunk `cart-service` trong `vite.config.ts` để giữ `index-*.js` dưới ngưỡng `650 KB` của Lean Guard; đính chính `confirmed_cleared` → `applied`, tách rõ bộ đếm mô phỏng của máy chủ giả fixture khỏi `db.batch()` SQLite thật, và gỡ hướng dẫn xóa hàng loạt `wcg_cart_*` khỏi báo cáo cũ.

---

## 2. File Đã Sửa / Tạo Mới

- **Server Giỏ Hàng, Biên Nhận `payload_hash`, Sàn Phiên Bản & `cart_capabilities` (`f2088d0`)**:
  - [`functions/services/cart_service.ts`](../functions/services/cart_service.ts): Thêm `CART_ITEM_OP_KEY_PREFIX`, `CART_VERSION_FLOOR_KEY`, `CART_CAPABILITIES`, `EFFECTIVE_VERSION_SQL_EXPR` áp đồng bộ trên toàn bộ 6 đường đọc/rào phiên bản, SHA-256 thuần TS đồng bộ (`computeCanonicalSha256Hex`, `computeItemOpPayloadHash`, `computeMergeOpPayloadHash`), `CartOpPayloadMismatchError` (`409 CART_OP_ID_PAYLOAD_MISMATCH`), `CartOpInvalidError` (`400 CART_ITEM_OP_INVALID`), `raiseCartVersionFloor(db, { minStep, reason })`, và biên nhận thuần `INSERT` + kiểm `payload_hash` trước/sau va chạm trên `syncCartForUser`, `addCartItem`, `updateCartItemQuantity`, `removeCartItem`.
  - [`functions/api/cart/index.ts`](../functions/api/cart/index.ts), [`functions/api/cart/sync.ts`](../functions/api/cart/sync.ts), [`functions/api/cart/items/index.ts`](../functions/api/cart/items/index.ts), [`functions/api/cart/items/[id].ts`](../functions/api/cart/items/%5Bid%5D.ts): Mở CORS `X-Idempotency-Key`, `check_item_op_id`, `item_op_status/applied_version/payload_hash`, `merge_op_payload_hash`, `cart_version_floor`, `cart_capabilities`, `409 CART_OP_ID_PAYLOAD_MISMATCH`, `400 CART_ITEM_OP_INVALID`, `idempotent_replay`, `batch_executed`.
- **Lưu Trữ IndexedDB ACID & `CartService` v3 (`9d910df`, `48ccb55`)**:
  - [`src/services/cartStorage.ts`](../src/services/cartStorage.ts) *(tạo mới)*: `IndexedDbCartStorage` (`universal_mall_cart_v2`, store `cart_state`, key `'singleton'`, `0` phụ thuộc `navigator.locks`), `MemoryCartStorage` có hook lỗi kiểm thử, `computeCartItemsDigest`, `computeClientItemOpPayloadHash`, `computeClientMergeOpPayloadHash`, `projectEffectiveCartItems`, di trú 1 lần từ `075637c`, gương `v1` đơn điệu 3 pha.
  - [`src/utils/crossTabSync.ts`](../src/utils/crossTabSync.ts): Thêm sự kiện `'CART_UPDATED'` mang `revisionSeq`, `cartV1External`, và gọi `BroadcastChannel.unref?.()` tránh treo tiến trình Node 24.
  - [`src/services/cartService.ts`](../src/services/cartService.ts): Chuyển toàn bộ thao tác sang giao dịch bền (`addToCartDurable`, `updateQuantityDurable`, `removeFromCartDurable`, `setActiveAccountDurable`, `clearGuestCartIfMatching`), chốt 3 lớp phiên sống `resolveLiveActiveOwnerId()`, chụp nguyên tử 1-snapshot 1-`mergeOpId`, xả hàng đợi FIFO đầu hàng có reconcile-and-pop nguyên tử (`0` nhân đôi), chặn fallback nhân đôi khi backend thiếu `item_op_receipts`, hủy thao tác phụ thuộc khi lỗi `400/404/409/422`, tạm dừng `401/403`, và xả xong merge đang chạy trước khi xác nhận `confirmLegacyMergeIntoCurrentAccount()` (`48ccb55`).
- **Giao Diện Giỏ Hàng, Callers Thêm Giỏ, Song Ngữ VI/EN & Chunk Build (`ffc73a3`, `346ab7b`)**:
  - [`src/components/cart/CartDrawerModal.tsx`](../src/components/cart/CartDrawerModal.tsx): 1 nguồn snapshot nguyên tử `renderedCart`, dùng `tRef` tránh kích sync thừa khi đổi VI ↔ EN, khóa `drawerSessionSeqRef` + `clearIntentNonceRef`, tự hủy xác nhận xóa khi tab khác đổi giỏ, gắn chặt `(itemsDigest, ownerId, serverVersion)` vào `DELETE`, thêm `data-reconcile-status`, `cart-rejected-ops-banner`, `cart-legacy-merge-review-banner`.
  - [`src/App.tsx`](../src/App.tsx), [`src/components/ProductDetailModal.tsx`](../src/components/ProductDetailModal.tsx), [`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx), [`src/components/seller/PublicStoreView.tsx`](../src/components/seller/PublicStoreView.tsx), [`src/components/wishlist/WishlistDrawerModal.tsx`](../src/components/wishlist/WishlistDrawerModal.tsx): Nâng cấp toàn bộ điểm bấm thêm giỏ sang `await cartService.addToCartDurable(...)` kèm khóa chống bấm kép `addingToCartRef` & thông báo lỗi lưu trữ; `App.tsx` nối `setActiveAccountDurable().then(() => syncWithServer())`.
  - [`src/locales/vi.json`](../src/locales/vi.json), [`src/locales/en.json`](../src/locales/en.json): Thêm 12 cặp khóa `cart.*` đối xứng (`138/138` khóa khớp, `0` vi phạm `check:i18n`).
  - [`vite.config.ts`](../vite.config.ts): Tách `cartService` & `cartStorage` sang chunk `'cart-service'` giữ `index-*.js < 650 KB` đạt Lean Guard.
- **Kiểm Thử Schema D1 Thật (#50) & 2-Tab Chromium CDP (`b4a0b14`, `48ccb55`)**:
  - [`scripts/tests/test_post_075637c_cart_fixes.ts`](../scripts/tests/test_post_075637c_cart_fixes.ts) *(tạo mới, Suite #50 đăng ký trong [`package.json`](../package.json))*, [`scripts/tests/test_post_5b082f0_handoff_fixes.ts`](../scripts/tests/test_post_5b082f0_handoff_fixes.ts), [`scripts/tests/fixtures/post-a199188-browser-fixture.tsx`](../scripts/tests/fixtures/post-a199188-browser-fixture.tsx), [`scripts/verify-visual-cdp.mjs`](../scripts/verify-visual-cdp.mjs).

---

## 3. Kiểm Thử Đã Chạy

1. **Tái hiện độc lập BEFORE trên `075637c`** ([`before_fix_repro_075637c.log`](before_fix_repro_075637c.log)): Xác nhận lỗi thật của cả P1 #1 và P1 #2 trước khi sửa.
2. **Suite #50 — Handler thật + SQLite trên `schema/d1_prod_schema.sql`** (`npm run test:post-075637c-cart`): `4/4 PASS` (`C50.1`, `C50.2`, `C50.3`, `C50.4`), kiểm chứng trực tiếp `db.batch()`, `payload_hash` `409`, `raiseCartVersionFloor` 2 lần liên tiếp (cả tài khoản có dòng & chưa có dòng), mixed-version `075637c ↔ v2`, FIFO đa tab, `sessionStorage`-only, `QuotaExceeded`, `R1→R2→R1` dedup và 3 nhánh di trú `075637c`.
3. **Suite #49 (`test:post-5b082f0-handoff`, `5/5 PASS`), Suite #48 (`test:post-387393f-handoff`, `7/7 PASS`), toàn bộ `50/50` suite trong `npm test` (`214` passed, `0` failed)**.
4. **8 Cổng Clean Detached Worktree trên `48ccb55`** (`run-release-verification.mjs --clean-worktree`, `DIRTY_FILES = 0`): `8/8` PASS (`0` skipped).
5. **Chromium CDP Fixture 2 Tab Thật (máy chủ giả lập hợp đồng API fixture — tách bạch khỏi SQLite `db.batch()`)** ([`visual_cdp_fixture_48ccb55.log`](visual_cdp_fixture_48ccb55.log)): Kiểm 2 tab Chrome thật cùng origin/profile/IndexedDB/`BroadcastChannel`, tắt `navigator.locks`, `3A–3L` (gồm bấm nút `<ProductDetailModal>` thật, mất phản hồi, bấm kép, đồng bộ đa tab, chuyển tài khoản, di trú lạnh `075637c` sau đóng Tab 2), M5, P1/K7, i18n, A6, A7 — `VISUAL_CDP_VERIFY_EXIT = 0`, `consoleErrors = []`.
6. **Hậu kiểm Production Live chỉ đọc trên `48ccb55`** ([`verify_pages_release_48ccb55.log`](verify_pages_release_48ccb55.log), [`verify_policy_links_48ccb55.log`](verify_policy_links_48ccb55.log), [`public_test_artifacts_audit_48ccb55.log`](public_test_artifacts_audit_48ccb55.log), [`live_readonly_flags_48ccb55.log`](live_readonly_flags_48ccb55.log), [`visual_cdp_live_48ccb55.log`](visual_cdp_live_48ccb55.log)).

---

## 4. Kết Quả Thực Tế (Trích Xuất Tự Động Từ `docs/release_metrics_48ccb55.json` & Log Đã Commit)

### 4.1. Đối Chiếu BEFORE (`075637c`) vs AFTER (`48ccb55`)

| Kịch bản kiểm chứng | BEFORE (`075637c`, [`before_fix_repro_075637c.log`](before_fix_repro_075637c.log)) | AFTER (`48ccb55`, [`visual_cdp_fixture_48ccb55.log`](visual_cdp_fixture_48ccb55.log) & Suite #50) |
|---|---|---|
| **P1 #1 — Xóa giỏ Tab A khi Tab B đổi món ở nền** | Tab A hiển thị 2 món cũ (`showsNewUnseenItem=false`) nhưng gửi `DELETE expected_version=8` → **HTTP `200`**, xóa sạch món mới (`serverItemsAfterConfirm=[]`, `v9`). | **Tiền xác nhận:** Tab A tự hủy xác nhận ngay khi nhận sự kiện chéo tab (`crossTabAutoInvalidatedZeroDeletes=true`, `0` DELETE) & hiện banner VI/EN. **Hậu xác nhận:** Gửi `expected_version=21` so với server `v22` → **HTTP `409`**, **`postConfirmSimulatedDeleteOpsDelta=0`**, món mới của Tab B bảo toàn 100%. |
| **P1 #2 — Khách A+B → Đăng nhập → Bấm nút `ProductDetailModal` thêm C ngay** | `guestSeededCount=2`, `mergeCalls=0`, `addCalls=1`, `badgeAfterOpen="1"`, `serverItemsAfterOpen=["sprod_item_c_before_repro"]` — **mất vĩnh viễn A + B**. | Chụp nguyên tử 1-snapshot 1-`mergeOpId` + xếp FIFO cho C → xả đủ `[A, B, C]` (`qty=1` cả 3, `219 Core`, `realProductDetailModalAddCWithGuestAB=true`, `fastDoubleClickStayedQty1=true`, `lostResponseCReloadZeroRePostQty1=true`). |
| **2 tab thật tắt `navigator.locks` cùng thêm món khách** | Dễ mất 1 món do read-modify-write `localStorage` không ACID. | IndexedDB `readwrite` ACID (`storageBackendKind="indexeddb"`), reload cả 2 tab còn đủ cả 2 sản phẩm (`webLocksDisabledConcurrent2TabGuestAdd.pass=true`). |
| **2 tab thật đăng nhập đồng thời trên `[A, B]`** | Nguy cơ gộp 2 lần nhân đôi số lượng. | `twoTabSimultaneousLoginExactOneMergeOp=true` (đúng `1` thao tác merge mô phỏng trên fixture; `1` `db.batch()` trên Suite #50 SQLite), `A=1, B=1`. |
| **Di trú `075637c` không rõ chủ (`candidateOwnerId=null`)** | Không kiểm soát sở hữu hoặc tự gộp nhầm tài khoản. | Không tự gộp (`0` merge tự động), hiện `cart-legacy-merge-review-banner`, xác nhận thủ công giữ nguyên `merge_legacy_cdp_01` (`legacy075637cUnscopedManualConfirmPreservedOpId=true`). |
| **Tách rõ bộ đếm fixture vs SQLite `db.batch()`** | Chưa tách tên trường trong log fixture. | Fixture gắn nhãn tường minh `mockContractEnvironment="vite_fixture_mock_server_not_sqlite_d1_batch"` (`fixtureServerHttpDeleteCalls=13`, `fixtureServerSimulatedDeleteOps=6`, `fixtureServerHttpGetCalls=35`, `fixtureServerHttpSyncCalls=7`, `fixtureServerSimulatedMergeOps=6`, `fixtureServerHttpItemCalls=6`, `fixtureServerSimulatedItemOps=5`); `db.batch()` thật kiểm trên `schema/d1_prod_schema.sql` trong Suite #50 (`4/4 PASS`). |

### 4.2. Cổng 8-Gate Clean-Worktree & TSC `baselineSha` (`docs/release_metrics_48ccb55.json`)
- **SHA phát hành**: `48ccb55` (`48ccb55fdbda5b4b3a01d28086341d79561cbdee`), `dirtyFiles = 0`, `cleanWorktree = true`, thời điểm `2026-12-06T16:02:45.776Z` → `2026-12-06T16:13:07.628Z`.
- **8/8 Cổng PASS (`0` failed, `0` skipped)**:
  - `tscPass1Exit = 0` ([`tsc_check_success.log`](tsc_check_success.log)).
  - `tscPass2Errors = 1600 <= baselineCurrent = 1601` (`deltaVsCurrentBaseline = -1`, `deltaVsA3f59aa = -12`, `tscPass2RawExit = 2`, [`tsc_full_check.log`](tsc_full_check.log)).
  - **`perFileRatchet`**: `diffBaseMode = "baselineSha"`, `diffBaseSha = "b8f7b2d"`, `scopeLimited = false`, **`checkedChangedTsFiles = 32`**, **`perFileDiffZeroPassed = true`**, **`perFileRegressions = []`**, `ratchetGatePassed = true`, `canRatchetDown = true`.
  - `check:rule10 = 0` ([`rule10_secrets_check.log`](rule10_secrets_check.log)), `check:i18n = 0` (`73/73` file, [`i18n_check.log`](i18n_check.log)).
  - **`npm test`**: **`50/50` bộ PASS (`214` checkmarks passed, `0` failed)** ([`test_suite_full.log`](test_suite_full.log)); `cartRiskBrowser` PASS ([`cart_risk_browser.log`](cart_risk_browser.log)); `utf8GateScratchCheckedFiles = 9 (failed = 0)`.
  - **Canonical Lean Metrics (`leanMatchesDeployExact = true`)**:
    - `AdminApp-UCSVH11x.js`: **`608,891 B` (`594.62 KiB < 600 KiB`)**, sha256 `43f584c5bc0b332ed1837c797b85cbbc9e58c12b550172c0751798f4286e4a87`.
    - `_worker.js`: **`7,348,247 B` (`7.01 MiB <= 10 MiB`)**, sha256 `5a0afc90598f4e4b095b05da09ee0377d2578be9ddac9aa0b9a105affebed5f3`.
    - `dist/`: **`2,571` tệp (`74,468,729 B` / `71.02 MiB <= 85 MiB`)**, manifest digest `92f2d5d5046f3b86b7c8e50b137d91c846895585ee2a6b4b26bf8c31bd6b3fcc`.

### 4.3. Một Đường Phát Hành Duy Nhất & Hậu Kiểm Live (`48ccb55`)
1. **GitHub Actions CI run `#47671717089`** (`48ccb55fdbda5b4b3a01d28086341d79561cbdee`):
   - Job `Test & Clean Build` (`146152139037`): **`completed / success`** (Rule 10, Clean Build + Lean Guard, 50 suite hồi quy, Upload artifact `dist`).
   - Job `Deploy Cloudflare Pages & Verify X-Build-Id` (`146153148151`): dừng tại **Step 6** (cổng D1 CI `7403`, thuộc §6 chờ chủ sở hữu); cả Step 11 (`universal-mall-shop`) & Step 12 (`admin-universal-mall`) đều **`skipped`**.
2. **Triển khai gói verified dist ([`deploy_all_48ccb55.log`](deploy_all_48ccb55.log))**:
   - `DIRTY_PRE = 0`, `DIST_MANIFEST_VERIFIED = true` (`2,571/2,571` tệp), `utf8DeployDocsCheckedFiles = 75 (failed = 0)`, `D1_MIGRATE_VERIFY_EXIT = 0` (`schema_migrations = 79/79`), `DIRTY_WARNINGS = 0`, `DIRTY_POST = 0`, `DEPLOY_ALL_EXIT = 0`.
   - `universal-mall-shop`: `https://cd8abf25.universal-mall-shop.pages.dev` (`DEPLOY_SHOP_UPLOADED = 104`).
   - `admin-universal-mall`: `https://0b12ffd2.admin-universal-mall.pages.dev` (`DEPLOY_ADMIN_UPLOADED = 104`).
3. **Hậu kiểm Production Live chỉ đọc (`2026-12-06T16:20:36Z–16:20:58Z`)**:
   - [`verify_pages_release_48ccb55.log`](verify_pages_release_48ccb55.log): `EXPECTED_BUILD_ID = 48ccb55`, `PRODUCTION_VERIFY_EXIT = 0`, `shop_d1_ms = 7–15 ms [13, 7, 7, 7, 15]`, `admin_d1_ms = 6–7 ms [7, 7, 7, 6, 6]`, Queue Worker `/health = 200`.
   - [`verify_policy_links_48ccb55.log`](verify_policy_links_48ccb55.log): **`36/36` routes HTTP `200 OK`**, `14/14` sitemap URLs, `0` failures.
   - [`public_test_artifacts_audit_48ccb55.log`](public_test_artifacts_audit_48ccb55.log): **`0` sản phẩm test công khai** (`syncLiteStoreProductsCount = 2`, `apiProductsCount = 2`).
   - [`live_readonly_flags_48ccb55.log`](live_readonly_flags_48ccb55.log): `/api/digital/features` (`200`, `48ccb55`) **7/7 cờ `false`**; `/api/peer-market/config` (`200`, `48ccb55`) `enabled=false, allow_create=false, platform_fee_vnd=0, default_hold_hours=24, default_offer_ttl_hours=24`; `GET /api/cart` unauth trả `401` (`48ccb55`).
   - [`visual_cdp_live_48ccb55.log`](visual_cdp_live_48ccb55.log): `VISUAL_CDP_VERIFY_EXIT = 0`, `consoleErrors = []`, `adminLoginCspPresent = true`, `guestCartItemCount = 0`, 4 route EN `html.lang="en"` (`hasGlobalTranslateNo=false`, `overflowPx=0`, `popstateBackForwardSynced=true`), A6 `9/9` tab VI/EN, M5 focus ring `solid 2px rgb(124, 58, 237)` khớp `--color-primary` & `descExpanded` bảo toàn cả `X` lẫn `Escape`, M6 `Đã xác minh` / `Verified`.

### 4.4. Bằng Chứng Trực Quan WebP (`docs/visual_evidence/sua_gio_hang_48ccb55_06_12/`)

| Tệp WebP | Dung lượng | Khung nhìn & Ngôn ngữ | Nội dung xác minh (`48ccb55`) |
|---|---:|---|---|
| [`fixture_after_p1_2tab_clear_blocked_vi_1366x768.webp`](visual_evidence/sua_gio_hang_48ccb55_06_12/fixture_after_p1_2tab_clear_blocked_vi_1366x768.webp) | `31.3 KiB` | `1366×768` VI (Fixture 2-Tab) | P1 #1 AFTER: Chặn xóa nhầm khi Tab B vừa đổi giỏ (`409` / tự hủy xác nhận), hiện banner cảnh báo VI và giữ nguyên cả 2 món gồm món mới thay thế (`99 Core`) |
| [`fixture_after_p2_real_modal_add_c_vi_1366x768.webp`](visual_evidence/sua_gio_hang_48ccb55_06_12/fixture_after_p2_real_modal_add_c_vi_1366x768.webp) | `31.7 KiB` | `1366×768` VI (Fixture 2-Tab) | P1 #2 AFTER: Khách có A+B → đăng nhập → bấm nút thêm C thật trên `<ProductDetailModal>` → giữ trọn đủ `3 món` (`A=1, B=1, C=1`, `219 Core`) |
| [`fixture_cart_lost_response_recheck_vi_1366x768.webp`](visual_evidence/sua_gio_hang_48ccb55_06_12/fixture_cart_lost_response_recheck_vi_1366x768.webp) | `33.6 KiB` | `1366×768` VI (Fixture) | Xóa giỏ mất phản hồi sau commit: banner hổ phách `Kiểm tra lại giỏ hàng`, khóa `Xóa tất cả`, `0` Retry mù |
| [`fixture_cart_clear_confirm_1366x768.webp`](visual_evidence/sua_gio_hang_48ccb55_06_12/fixture_cart_clear_confirm_1366x768.webp) | `32.5 KiB` | `1366×768` VI (Fixture) | Hộp xác nhận xóa nội bộ (`Hủy` autofocus an toàn, không đẩy nút dưới trỏ chuột) |
| [`live_48ccb55_focus_ring_sf4_x_en_1366x768.webp`](visual_evidence/sua_gio_hang_48ccb55_06_12/live_48ccb55_focus_ring_sf4_x_en_1366x768.webp) | `59.5 KiB` | `1366×768` EN (Live) | Live `48ccb55` SF4 VIP đóng `AuthModal` bằng chuột `X`: viền focus `--color-primary` rõ nét quanh `Sign In to Buy (VND 9)` + giữ nguyên mô tả đang mở |
| [`live_48ccb55_focus_ring_sf4_x_en_390x844.webp`](visual_evidence/sua_gio_hang_48ccb55_06_12/live_48ccb55_focus_ring_sf4_x_en_390x844.webp) | `28.0 KiB` | `390×844` EN (Live) | Live Mobile `48ccb55` SF4 VIP đóng `X`: viền focus `--color-primary` |
| [`live_48ccb55_m5_reviews_vi_1366x768.webp`](visual_evidence/sua_gio_hang_48ccb55_06_12/live_48ccb55_m5_reviews_vi_1366x768.webp) | `55.7 KiB` | `1366×768` VI (Live) | Live `48ccb55` Hiệp Khách Hành VIP đóng `X`: viền focus `--color-primary` quanh nút `Đăng nhập` khu đánh giá |
| [`live_48ccb55_a6_store_en.webp`](visual_evidence/sua_gio_hang_48ccb55_06_12/live_48ccb55_a6_store_en.webp) | `68.4 KiB` | `1366×768` EN (Live) | Live `48ccb55` `/en/store` khớp `9/9` tab, duy nhất `1` `Digital Goods` (`aria-pressed="true"`) |

---

## 5. Mã Commit (Commit IDs)

- `f2088d0` — Server cart item-op `payload_hash` receipts, `409 CART_OP_ID_PAYLOAD_MISMATCH`, `EFFECTIVE_VERSION_SQL_EXPR`, `raiseCartVersionFloor` & `cart_capabilities`
- `9d910df` — IndexedDB ACID cross-tab cart storage (`src/services/cartStorage.ts`), `crossTabSync.ts` (`CART_UPDATED` + `unref()`), & `CartService` v3 (`src/services/cartService.ts`)
- `ffc73a3` — Atomic clear-confirm binding in `CartDrawerModal.tsx`, `addToCartDurable` across all callers (`App.tsx`, `ProductDetailModal.tsx`, `UniversalMallView.tsx`, `PublicStoreView.tsx`, `WishlistDrawerModal.tsx`) & 12 symmetric VI/EN keys
- `b4a0b14` — Suite #50 (`scripts/tests/test_post_075637c_cart_fixes.ts`) on real `schema/d1_prod_schema.sql`, Suite #49 FIFO update & real 2-tab Chromium CDP fixture (`verify-visual-cdp.mjs`)
- `346ab7b` — Split `cartService` + `cartStorage` into `cart-service` Vite chunk keeping `index-*.js < 650 KB`
- `48ccb55` — **Production live SHA**: drain active merge before `confirmLegacyMergeIntoCurrentAccount()` and close Tab 2 before cold `075637c` L7 upgrade test

---

## 6. Lệnh Khôi Phục (Rollback An Toàn — 0 Xóa Biên Lai `wcg_cart_*`)

> **Quy tắc bắt buộc khi rollback**:
> - **TUYỆT ĐỐI KHÔNG xóa hàng loạt các khóa `wcg_cart_*` (`wcg_cart_state_v1:*`, `wcg_cart_clear_op_v1:*`, `wcg_cart_merge_op_v1:*`, `wcg_cart_item_op_v1:*`) trong `system_settings`**, nhằm bảo toàn 100% bằng chứng chống nhân đôi/chống xóa lặp.
> - Đợt này có **`0` migration D1 mới** (`schema_migrations = 79/79`).

### Phương án A — Lùi về mốc phiên bản hóa gần nhất (`075637c` / `8726938`)
```bash
git revert --no-commit 48ccb55 346ab7b b4a0b14 ffc73a3 9d910df f2088d0
git commit -m "revert: rollback post-075637c cart fixes to 075637c"
# Chạy lại 8-gate clean-worktree và deploy gói verified dist lên cả 2 Pages.
# Lưu ý: 075637c không có cart_capabilities.item_op_receipts; bản client 48ccb55 vẫn tương thích ngược,
# còn sau khi lùi toàn bộ về 075637c thì giữ nguyên 100% khóa wcg_cart_* trên D1.
```

### Phương án B — Lùi sâu về mốc chưa phiên bản hóa (`5b082f0`) rồi nâng cấp lại sau này
```bash
# 1. Revert cả đợt 48ccb55 và đợt 075637c bằng git revert (không dùng git reset --hard)
# 2. GIỮ NGUYÊN 100% biên lai wcg_cart_* trong system_settings (0 DELETE hàng loạt)
# 3. Khi nâng cấp trở lại bản phiên bản hóa (>= 48ccb55), gọi raiseCartVersionFloor(db, { minStep: 1000, reason: 'post_5b082f0_reupgrade' })
#    để nâng sàn wcg_cart_version_floor_v1 toàn cục — mọi expected_version cũ trước rollback (cả tài khoản có/chưa có dòng state)
#    đều tự động bị chặn 409 mà vẫn giữ trọn 100% biên lai idempotency cũ.
```
