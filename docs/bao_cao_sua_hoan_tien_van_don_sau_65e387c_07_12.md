# Bao Cao Trien Khai & Hau Kiem: Hoan Tien Nguyen Tu, Van Don That & Cac Hang Muc Sau `65e387c` (`46b68df` — 07/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Pham vi & Ranh gioi an toan da giu nguyen tuyet doi**:
> - **Muc tieu**: `c:\4 Antigravity all\47 web da nganh` (`universal-mall-shop.pages.dev`, `admin-universal-mall.pages.dev`, D1 `47webdanganh`).
> - **`0` migration D1 moi**: `schema_migrations = 79/79` (`D1_MIGRATE_VERIFY_EXIT=0`).
> - **`0` chinh sua/truy van** vao `apps/scamer/**` hoac bang Scamer; **KHONG** chay `K2 --apply`; giu nguyen `key_system_master`, giu nguyen **TAT** `7/7` co tinh nang hang so (`all7Off: true`) & `3` cong tac P2P Pilot (`enabled: false, allow_create: false, 24h`), giu nguyen nhom `§7` cho chu so huu (`CLOUDFLARE_D1_API_TOKEN`, phap nhan MOIT, cong SePay/MoMo/hang van chuyen that), va **`0` xoa hang loat** bien lai `wcg_cart_*`.

---

## 1. Nguyen Nhan Goc Re (Root Cause Analysis)

1. **`P1` — Luong Admin Hoan Tien (`OrdersModule.tsx`, `adminDataService.ts`, `functions/api/admin/orders/[id]/refund.ts`)**:
   - Truoc khi sua (tai hien doc lap tai [`docs/before_fix_repro_orders_shipping_65e387c.log`](before_fix_repro_orders_shipping_65e387c.log)), nut **Refund Now** chi cap nhat mang cuc bo roi day nen ma chua bat buoc xac nhan tu API nguyen tu tren D1, chua ho tro thong nhat ca `orders` (`PLATFORM`) lan `seller_orders` (`MARKETPLACE`: `CORE` escrow vs `DIRECT_SEPAY`/`DIRECT_MOMO` tru doi ung so du chu shop), co nguy co tra ma so `SOLD` da lo cho khach ve `AVAILABLE`/`IN_STOCK`, chua co co che doi soat mat phan hoi (`GET ?check_refund_op_id=`), chua lam moi che do **Query Full D1 Archive** (`serverPageMode`), va con thong bao chi tieng Viet o giao dien EN.
2. **`P1` — Luong Dat Hang Vat Ly & Tra Cuu Van Don Web Khach (`ProductCheckoutModal.tsx`, `ShippingTrackingModal.tsx`, `shippingService.ts`, `dataService.ts`)**:
   - Web Khach tung goi ham cuc bo tu sinh chuoi `GHTK.VN.*` gia kem nhan *"Ma Van Don Chinh Thuc"* ngay tren trinh duyet du may chu chua tao don van chuyen that; thieu khoa chong tao trung kien hang khi mang dut/timeout; `ShippingTrackingModal` dung `<div className="fixed inset-0 z-[60]">` nen khi mo chong len `ProductCheckoutModal` (Top Layer `<dialog>`) bi trinh duyet che khuat va gan `inert`; `shippingService.ts` thieu import `getActiveBrandIdentity` lam khoi `try/catch` roi vao `TIMEOUT_UNVERIFIED`.
3. **`P2` — Luong Admin Luu Van Don (`OrdersModule.tsx`, `adminDataService.ts`, `test_shipping_carriers_plug_and_play.ts`)**:
   - Nut **Save Tracking Update** chua di qua endpoint may chu chuyen biet co khoa don dieu chong ghi lui trang thai da tien qua webhook hang (`409 SHIPPING_STATE_ADVANCED_BY_WEBHOOK`), va bo test `test_shipping_carriers_plug_and_play.ts` truoc day dung bang SQLite tu tao thay vi `createProdSchemaD1Harness()`.
4. **Cac Hang Muc Hau Kiem Sau `65e387c` (`§1`–`§6`)**:
   - **`§1`**: Trong `LanguageContext.tsx`, `handleStorage` chua mien nhiem cho tab dang dung o duong dan tuong minh `/en/*` hoac `/vi/*`, va `syncLanguageFromUrl` ghi `pine_language` ngay ca tren duong dan khong tien to; cac trang `LegalDocumentShell.tsx`, `SupportCenterView.tsx`, `SponsoredAdsPortalView.tsx` can lop khu tru `translate="no"` + `notranslate` + boc `<span>` quanh bieu thuc dong (tuyet doi khong gan `translate="no"` len `<html>`).
   - **`§2`–`§6`**: Can ghi log thuc te probe `DELETE /api/cart` chua dang nhap (`401 CART_UNAUTHORIZED`) tren live (`§2`); ghi ro so dong & so ISSUE cua `KNOWN_ISSUES.md` (`§3`); dong bo bieu thuc hep `isMissingVersion` tai `PeerMarketModule.tsx:263` & `:412` khop `:140` (`§4`); ghi chu ro ly do `dist/` tang `2,570 -> 2,571` tep tu `48ccb55` (`§5`); in dong doi xung tu dien `[LOCALE_KEY_PARITY]` trong `docs/i18n_check.log` (`§6.1`), sua nhan dem goi don theo `realStock` tren `ProductDetailModal.tsx` (`§6.2`), luu log tai hien truoc sua doi (`§6.3`), va dong `ProductDetailModal` trong `App.tsx` `handlePopState` khi nhan Back roi `?pkg=`/`?game=` (`§6.4`).

---

## 2. Danh Sach Tep Da Sua Doi & Tao Moi (`46` tep code/test/evidence)

- **Backend Hoan Tien & Van Don Nguyen Tu (`functions/`)**:
  - `[NEW]` [`functions/services/order_refund_service.ts`](../functions/services/order_refund_service.ts) — Hoan tien nguyen tu 1 `db.batch()` co rao `json('{"bad_invariant')` dau/cuoi, khoa `wcg_order_refund_op_v1:<refundOpId>`, thu hoi ma da lo sang `RECALLED`, ho tro `orders` & `seller_orders` (`CORE` + `DIRECT_SEPAY`/`DIRECT_MOMO`), va `reconcileAdminOrderRefund`.
  - `[MODIFY]` [`functions/api/admin/orders/[id]/refund.ts`](../functions/api/admin/orders/[id]/refund.ts) — Ho tro `POST` hoan tien va `GET ?check_refund_op_id=` doi soat mat phan hoi.
  - `[NEW]` [`functions/services/order_shipping_service.ts`](../functions/services/order_shipping_service.ts) — `getOrderShipmentStateAuthoritative`, `createOrderCarrierShipmentAuthoritative` (`wcg_ship_create_op_v1:<orderId>`), `updateAdminOrderShippingAuthoritative` (`wcg_admin_ship_op_v1:<shippingOpId>`, `409 SHIPPING_STATE_ADVANCED_BY_WEBHOOK`).
  - `[NEW]` [`functions/api/admin/orders/[id]/shipping.ts`](../functions/api/admin/orders/[id]/shipping.ts) & [`functions/api/shipping/order/[id].ts`](../functions/api/shipping/order/[id].ts).
  - `[MODIFY]` [`functions/services/shipping_carrier_service.ts`](../functions/services/shipping_carrier_service.ts), [`functions/api/webhooks/shipping/[carrier].ts`](../functions/api/webhooks/shipping/[carrier].ts) (`autoHealedFromTimeout`), [`functions/_worker.ts`](../functions/_worker.ts).
  - `[MODIFY]` [`functions/api/seller-orders/multi.ts`](../functions/api/seller-orders/multi.ts) (kiem tra thong tin nguoi nhan vat ly + phan bo phi ship + `WeakSet<object>` kiem cot `seller_orders` cho harness cu), [`functions/services/d1_service.ts`](../functions/services/d1_service.ts), [`functions/api/orders/create.ts`](../functions/api/orders/create.ts), [`functions/api/orders/create-qr.ts`](../functions/api/orders/create-qr.ts), [`functions/api/admin/orders/index.ts`](../functions/api/admin/orders/index.ts), [`functions/api/admin/orders/[id].ts`](../functions/api/admin/orders/[id].ts), [`functions/api/sync.ts`](../functions/api/sync.ts), [`functions/api/my-seller-orders.ts`](../functions/api/my-seller-orders.ts).
- **Frontend Admin, Web Khach, Top Layer & Hang Muc `§1`–`§6` (`src/`)**:
  - `[MODIFY]` [`src/admin/services/adminDataService.ts`](../src/admin/services/adminDataService.ts), [`src/admin/modules/OrdersModule.tsx`](../src/admin/modules/OrdersModule.tsx), [`src/admin/modules/PeerMarketModule.tsx`](../src/admin/modules/PeerMarketModule.tsx) (`§4` dong `263` & `412`).
  - `[MODIFY]` [`src/services/dataService.ts`](../src/services/dataService.ts), [`src/services/shippingService.ts`](../src/services/shippingService.ts), [`src/components/ProductCheckoutModal.tsx`](../src/components/ProductCheckoutModal.tsx), [`src/components/shipping/ShippingTrackingModal.tsx`](../src/components/shipping/ShippingTrackingModal.tsx) (`<AccessibleModalShell>` Top Layer).
  - `[MODIFY]` [`src/context/LanguageContext.tsx`](../src/context/LanguageContext.tsx), [`src/components/legal/LegalDocumentShell.tsx`](../src/components/legal/LegalDocumentShell.tsx), [`src/components/legal/SupportCenterView.tsx`](../src/components/legal/SupportCenterView.tsx), [`src/components/sponsored/SponsoredAdsPortalView.tsx`](../src/components/sponsored/SponsoredAdsPortalView.tsx) (`§1`).
  - `[MODIFY]` [`src/components/ProductDetailModal.tsx`](../src/components/ProductDetailModal.tsx) (`§6.2`), [`src/App.tsx`](../src/App.tsx) (`§6.4`), [`src/locales/vi.json`](../src/locales/vi.json), [`src/locales/en.json`](../src/locales/en.json).
- **Kiem Thu, Cong Ky Thuat & Tai Lieu (`scripts/`, `package.json`, `docs/`)**:
  - `[NEW]` [`scripts/lib/d1-schema-test-helper.d.mts`](../scripts/lib/d1-schema-test-helper.d.mts), [`scripts/tests/test_post_65e387c_refund_shipping_fixes.ts`](../scripts/tests/test_post_65e387c_refund_shipping_fixes.ts) (**Suite #51**).
  - `[MODIFY]` [`scripts/tests/test_shipping_carriers_plug_and_play.ts`](../scripts/tests/test_shipping_carriers_plug_and_play.ts), [`scripts/tests/test_intershop_affiliate.ts`](../scripts/tests/test_intershop_affiliate.ts), [`scripts/tests/test_post_fb59add_and_digital_features.ts`](../scripts/tests/test_post_fb59add_and_digital_features.ts), [`scripts/tests/fixtures/post-a199188-browser-fixture.tsx`](../scripts/tests/fixtures/post-a199188-browser-fixture.tsx), [`scripts/verify-visual-cdp.mjs`](../scripts/verify-visual-cdp.mjs), [`scripts/check-hardcoded-i18n.cjs`](../scripts/check-hardcoded-i18n.cjs) (`74` file + `[LOCALE_KEY_PARITY]`), [`scripts/tsc-baseline.json`](../scripts/tsc-baseline.json) (ratchet `1601 -> 1586`), [`package.json`](../package.json).

---

## 3. Cac Bai Kiem Thu Da Chay (Phan Tach Ro 3 Moi Truong)

1. **Moi truong (A) — Handler That + SQLite `node:sqlite` Nap Schema That [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql) (`createProdSchemaD1Harness`)**:
   - Log tai hien truoc khi sua tren `65e387c`: [`docs/before_fix_repro_orders_shipping_65e387c.log`](before_fix_repro_orders_shipping_65e387c.log) (`BEFORE_FIX_REPRO_EXIT=0`).
   - **Suite #51** (`npm run test:post-65e387c-refund-shipping` — [`scripts/tests/test_post_65e387c_refund_shipping_fixes.ts`](../scripts/tests/test_post_65e387c_refund_shipping_fixes.ts)): `7/7` kich ban PASS (hoan tien `orders` + `RECALLED` ma da lo + doi soat `check_refund_op_id`, hoan tien `seller_orders` `CORE` escrow vs `DIRECT_SEPAY` doi ung so du chu shop + fail-closed khi thieu so du, rollback nguyen tu khi no rao giua `db.batch()`, tao don vat ly + chua cau hinh hang tra `202 MISSING_CARRIER_TOKEN` `0` ma gia, timeout cong hang bat khoa chong tao trung kien + tu khoi phuc qua webhook tre, `PATCH /api/admin/orders/:id/shipping` bat buoc ma van don & chan `409 SHIPPING_STATE_ADVANCED_BY_WEBHOOK`, va kiem chung ma nguon `§1`, `§4`, `§6`).
   - **Nang cap `test_shipping_carriers_plug_and_play.ts`**: Chay tren `createProdSchemaD1Harness()` voi `0` canh bao va schema.
   - **8-Gate Clean-Worktree** (`node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json`): chay toan bo `51/51` bo kiem thu hoi quy (`216` checkmarks).
2. **Moi truong (B) — Trinh Duyet Chromium CDP Thuc Tren May Chu Gia Vite Fixture (`--fixture` — KHONG phai SQLite `db.batch()`)**:
   - [`docs/visual_cdp_fixture_46b68df.log`](visual_cdp_fixture_46b68df.log): Kiem chung truc quan o `1366×768` & `1280×720` (VI & EN) cho Admin `OrdersModule` (503 giu nguyen `COMPLETED`, mat phan hoi → `Re-check from D1` `0` POST them + toast tieng Anh, `Save Tracking Update` 503 → 200 → `409` conflict banner), `ProductCheckoutModal` + Top Layer `ShippingTrackingModal` (`Awaiting Waybill Creation`, `0` ma `GHTK.VN.*` gia, `Refresh Status` nhan van don `S888.SG.261207.654321`), 4 tuyen `/en/*` duoi trang thai ban `pine_language='vi'` + ban `StorageEvent` cheo tab + cuon 2 man hinh, `§6.2` `"2 packages available"`, va `§6.4` `history.back()` dong `ProductDetailModal`.
3. **Moi truong (C) — Hau Kiem Chi Doc Tren Moi Truong Live Production (`46b68df` — `0` tao don/vi thu nghiem)**:
   - `verify-pages-release.mjs`, `verify-policy-links.mjs`, `audit-public-test-artifacts.mjs`, probe co chi doc + `DELETE /api/cart` unauth (`§2`), va Chromium CDP live (`--live --sha=46b68df`) kem ngam thuc te **`67,342 ms` (`> 65s`)** + cuon 2 man hinh tren `https://universal-mall-shop.pages.dev/en/dieu-khoan`.

---

## 4. Ket Qua Thuc Te (Trich Xuat Tu Dong Tu [`docs/release_metrics_46b68df.json`](release_metrics_46b68df.json))

- **8-Gate Clean-Worktree ([`docs/release_verification_summary.json`](release_verification_summary.json))**:
  - `sha = "46b68df"` (`fullSha = "46b68df83c4c6513942d9a509400d45b46ced511"`), `dirtyFiles = 0`, `cleanWorktree = true`, **`8/8` cong PASS (`0` skipped)**.
  - `tscPass1` ([`docs/tsc_check_success.log`](tsc_check_success.log)): `exitCode = 0`.
  - `tscPass2` ([`docs/tsc_full_check.log`](tsc_full_check.log)): **`totalErrors = 1,586`** (`baseline = 1,601`, `delta = -15`, siet tran banh coc `effectiveMaxTotal = 1,586`, `diffBaseMode = "baselineSha"`, `diffBaseSha = "d2117b7"`, `scopeLimited = false`, `checkedChangedTsFiles = 34`, **`perFileDiffZeroPassed = true`**, **`perFileRegressions = []`**).
  - `rule10` ([`docs/rule10_secrets_check.log`](rule10_secrets_check.log)): `exitCode = 0` (`0` lo khoa).
  - `i18n` ([`docs/i18n_check.log`](i18n_check.log) — `§6.1`): `exitCode = 0`, quet sach **`74/74` file UI**, doi xung tu dien nguyen van: **`[LOCALE_KEY_PARITY] vi=4903 en=4903 matched=4903/4903 missingInEn=0 missingInVi=0`**.
  - `lean` ([`docs/lean_check.log`](lean_check.log) — kem ghi chu `§5`):
    - `AdminApp-Ce5rCjRw.js`: **`612,307 B` (`597.96 KiB < 600 KiB`)**, SHA-256 `f6efa4e08c31719336bf6c12a533bab087098a53f3fd8c2cb67163f40f94519e`.
    - `_worker.js`: **`7,461,556 B` (`7.12 MiB`)**, SHA-256 `e74e838cb64a795101990348bd09047b0485c85125e808e370ed8c0da99aeef7`.
    - `dist/`: **`2,571` tep (`74,609,949 B` / `71.15 MiB`)**. *(Ghi chu minh bach `§5`: tong so tep `dist/` tang tu `2,570` len `2,571` tu dot `48ccb55` do cau hinh tach rieng chunk `cart-service-*.js` trong `vite.config.ts` de giu `index-*.js < 650 KB`, va tiep tuc giu nguyen dung `2,571` tep tren ban `46b68df`.)*
  - `fullTestSuite` ([`docs/test_suite_full.log`](test_suite_full.log)): **`51/51` bo PASS (`checkmarksPassed = 216`, `checkmarksFailed = 0`)**.
  - `cartRiskBrowser` ([`docs/cart_risk_browser.log`](cart_risk_browser.log)): `exitCode = 0`.
  - `utf8LogGuard` ([`docs/utf8_log_guard.log`](utf8_log_guard.log)): `0 (checked=80, failed=0)` luc chay cong; `checked=81, failed=0` luc deploy.
- **Trien Khai 1 Duong Duy Nhat ([`docs/deploy_all_46b68df.log`](deploy_all_46b68df.log))**:
  - GitHub Actions run `#47755751795`: Job 1 `Test & Clean Build` **PASS**; Job 2 dung tai Step 6 D1 (`code: 7403` cho chu so huu theo `§7`), Steps 11–12 upload Pages deu `skipped` (dam bao chi co duy nhat 1 duong upload).
  - `deploy-all.mjs --use-verified-dist dist`: `DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true` (`manifestDigest = 8de2f6627aa16fa69a28627d8ca85c5aaefe48b281ca04b5cbbd739df5e30c4e`), **`leanMatchesDeployExact = true`**, `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations = 79/79`), `DEPLOY_SHOP_UPLOADED=110` (`https://783455eb.universal-mall-shop.pages.dev`), `DEPLOY_ADMIN_UPLOADED=110` (`https://f7b7960f.admin-universal-mall.pages.dev`), `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`.
- **Hau Kiem Live Production & Minh Chung WebP**:
  - [`docs/verify_pages_release_46b68df.log`](verify_pages_release_46b68df.log): `X-Build-Id = 46b68df` tren ca 2 mien; `shop_d1_ms: 8–9 ms` (`[8,8,9,8,8]`), `admin_d1_ms: 7–11 ms` (`[11,8,7,8,8]`), `PRODUCTION_VERIFY_EXIT=0`.
  - [`docs/verify_policy_links_46b68df.log`](verify_policy_links_46b68df.log): **`36/36` tuyen `200 OK`**, `/sitemap.xml` `14/14`, `0` huy hieu BCT gia, `VERIFY_POLICY_LINKS_EXIT=0`.
  - [`docs/public_test_artifacts_audit_46b68df.log`](public_test_artifacts_audit_46b68df.log): `0` san pham thu nghiem cong khai (`syncLiteStoreProductsCount = 2`), `PUBLIC_TEST_ARTIFACTS_EXIT=0`.
  - [`docs/live_readonly_flags_46b68df.log`](live_readonly_flags_46b68df.log) (`§2`): `7/7` co Digital `false`, P2P Pilot `enabled=false, allow_create=false, 24h`, probe thuc te **`DELETE https://universal-mall-shop.pages.dev/api/cart` chua dang nhap tra `status: 401, error_code: "CART_UNAUTHORIZED"`**, `GET /api/admin/orders/NONEXISTENT/refund` tra `401 ADMIN_UNAUTHORIZED`, `LIVE_READONLY_FLAGS_EXIT=0`.
  - [`docs/visual_cdp_live_46b68df.log`](visual_cdp_live_46b68df.log) (`§1`, `§6.2`, `§6.4`): Ca 4 tuyen `/en/dieu-khoan` (`28` muc hien thi), `/en/bao-mat` (`15` muc), `/en/ho-tro` (`12` muc), `/en/ads` (`5` muc) dat `htmlLang="en"`, `hasGlobalTranslateNo=false`, `hasScopedTranslateNo=true`, `hasVietnameseHeadingLeak=false`, `overflowPx=0`; ngam trang thai ban + cheo tab **`soakElapsedMs = 67,342 ms`** tren `/en/dieu-khoan` giu nguyen `100%` tieng Anh; `sf4TwoPackagesAvailableAligned=true`, `hkhOnePackageAvailableAligned=true`, `popstateClosedProductDetailModal=true`, `consoleErrors=[]`, `VISUAL_CDP_VERIFY_EXIT=0`.
  - **Minh chung hinh anh WebP (`<= 68 KB`/anh)**: [`docs/visual_evidence/hau_kiem_sau_65e387c_07_12/`](visual_evidence/hau_kiem_sau_65e387c_07_12/) (`admin_orders_refunded_en_1280x720.webp`, `admin_shipping_409_conflict_en_1366x768.webp`, `physical_checkout_awaiting_waybill_en_1366x768.webp`, `physical_tracking_confirmed_en_1366x768.webp`, `live_46b68df_a6_store_en.webp`, `live_46b68df_focus_ring_sf4_x_en_1366x768.webp`).
- **Kiem soat ngan sach [`KNOWN_ISSUES.md`](../KNOWN_ISSUES.md) (`§3`)**: Hien tai `KNOWN_ISSUES.md` co chinh xac **`198` dong** (`<= 350` dong) va **`20` ISSUE hoat dong** (`ISSUE-399` → `ISSUE-380`, `<= 20` ISSUE; lich su `ISSUE-379` tro ve truoc da chuyen vao [`docs/archive/KNOWN_ISSUES_ARCHIVE_2026.md`](archive/KNOWN_ISSUES_ARCHIVE_2026.md)).

---

## 5. Commit IDs & Dinh Danh Trien Khai

- **Commit ma nguon san xuat**: `13497fc` → **`46b68df`** (`46b68df83c4c6513942d9a509400d45b46ced511`).
- **GitHub Actions CI**: Run `#47755751795` (`Test & Clean Build`: `success`).
- **Cloudflare Pages Deployments**:
  - Storefront (`universal-mall-shop`): `https://783455eb.universal-mall-shop.pages.dev` (`X-Build-Id: 46b68df`).
  - Admin (`admin-universal-mall`): `https://f7b7960f.admin-universal-mall.pages.dev` (`X-Build-Id: 46b68df`).

---

## 6. Lenh Khoi Phuc An Toan (`Rollback` — Zero Destructive Git & Zero Bulk Receipt Deletion)

Do dot nay co **`0` migration D1 moi** (`schema_migrations` giu nguyen `79/79`) va toan bo khoa chong lap (`wcg_order_refund_op_v1:*`, `wcg_ship_create_op_v1:*`, `wcg_admin_ship_op_v1:*`, `wcg_cart_*`) deu luu bo sung an toan trong `system_settings` (**tuyet doi khong chay lenh xoa hang loat `DELETE FROM system_settings WHERE key LIKE 'wcg_cart_%'`**):

```powershell
# Khoi phuc nguyen tu 2 commit ma nguon cua dot 46b68df tren nhanh main (khong dung git reset --hard):
git revert --no-edit 46b68df 13497fc
node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json
Remove-Item Env:CLOUDFLARE_API_TOKEN -ErrorAction SilentlyContinue
node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json
```
