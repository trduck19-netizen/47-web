# Bao Cao Sua Loi Thanh Toan Gio Hang Vat Ly & Khac Phuc Toan Bo Hau Kiem Doc Lap Sau `46b68df` (`3b6b28c`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay thuc hien**: `07/12/2026`
- **Commit goc truoc dot**: `e6d6646` (live truoc dot: `46b68df`)
- **Commit code/test phat hanh**: `c0afe48` → `c85e869` → **`3b6b28c`** (`3b6b28c14a0f0255f2da20295334f774d73df964`)
- **Moi truong phat hanh**: `https://universal-mall-shop.pages.dev` (`8ce7f6a3`) & `https://admin-universal-mall.pages.dev` (`0665a895`)
- **Ranh gioi bao toan**: `0` migration D1 moi (`schema_migrations = 79/79`), `0` chinh sua/truy van `apps/scamer/**` hay bang Scamer, KHONG chay `K2 --apply`, giu nguyen `key_system_master`, giu nguyen TAT `7/7` co Digital & `3` cong tac P2P Pilot (`enabled: false, allow_create: false, 24h`), `0` xoa hang loat bien lai `wcg_cart_*`.

---

## 1. Nguyen Nhan Goc Re (Root Cause)

1. **Loi nguoi dung bao truc tiep — Ngan gio hang (`CartDrawerModal.tsx`) & gian hang cong khai (`PublicStoreView.tsx`) thieu thong tin nhan hang vat ly (`HTTP 400 MISSING_PHYSICAL_SHIPPING_INFO`)**:
   - `CartDrawerModal.tsx` cho phep bam **Tien Hanh Thanh Toan** khi gio co san pham vat ly ma khong hien thi cac o nhap **ho ten nguoi nhan**, **so dien thoai**, **dia chi giao hang**, **don vi van chuyen** va **phi van chuyen**. Payload gui toi `POST /api/seller-orders/multi` thieu ca 3 truong nen bi backend tu choi `400`, chan hoan toan khach hang tai man hinh gio. `PublicStoreView.tsx` cung thieu 3 truong nay cho luong mua truc tiep san pham vat ly.
2. **Nhom `P0` bao mat & bat bien tai chinh phat hien qua tu hau kiem doc lap tren `46b68df`**:
   - **`[P0-1]` IDOR & xoa van don mo tren `GET/DELETE /api/shipping/[id]`**: Thieu xac thuc caller va kiem tra quyen so huu `checkOrderAccess`, cho phep doc/xoa van don khong kem token.
   - **`[P0-2]` Hoan tien thua tro gia ma giam gia san (`order_refund_service.ts`)**: Nhanh `MARKETPLACE` lay `price_core` (gross) lam `refundAmount` thay vi `buyerPaidCore = Math.max(0, price_core - platform_discount_core)`, lam hoan thua tien tro gia san cho nguoi mua.
   - **`[P0-3]` Phat hanh Core khong bao chung khi hoan don da giai ngan (`order_refund_service.ts`)**: Cau `UPDATE sellers SET available_balance_core = MAX(0, ...)` kep san ve `0` cho phep cong du tien vao vi nguoi mua du shop (hoac 2 shop affiliate) da rut het so du kha dung.
3. **Nhom `P1` nghiep vu van don, phi ship & Top Layer modal**:
   - **`[P1-1]`** Webhook `RETURNED`/`CANCELLED` va Admin huy van don tung chuyen don da thanh toan sang `status = 'CANCELLED'` khien don khong the hoan tien.
   - **`[P1-2]`** Ca 4 endpoint checkout vat ly (`multi.ts`, `seller-orders/index.ts`, `orders/create.ts`, `orders/create-qr.ts`) tung tin truong `shipping_fee` tu client (cho phep truyen `shipping_fee: 0`).
   - **`[P1-3]`** Buyer co the gui `carrier` override va `allow_retry_after_recheck: true` len `POST /api/shipping/order/:id`.
   - **`[P1-4]`** Huy hieu ma van don tren dong bang `OrdersModule.tsx` goi `ShippingTrackingModal` thieu `orderId` va backend chi tim theo `id`/`order_code`, gay `404 ORDER_NOT_FOUND`.
   - **`[P1-5]`** `ShopeeCouponModal.tsx` & `PackageShareModal.tsx` con dung `<div className="fixed inset-0 z-[60]">` nen bi chim/inert sau Top Layer `<dialog>`; ngoai ra Chromium CloseWatcher gop nhom cac `<dialog>` long nhau dong cung luc khi bam `Escape`.
   - **`[P1-6]`** Nhanh thanh toan `isSellerDirectQr` trong `ProductCheckoutModal.tsx` bo qua goi `shippingService.requestServerWaybill()`.
4. **Nhom `P2` & `P3` dong bo UI, doi soat mat phan hoi, History Back & da ngon ngu**:
   - **`[P2-1]`** `adminDataService.ts` phan loai HTTP `502/503/504` la that bai xac nhan (`unverified: false`) va `handleReloadShippingState` xoa nhap Admin khi D1 chua ghi; dong/mo lai modal mat `opId`.
   - **`[P2-2]`, `[P2-3]`, `[P2-4]`, `[P2-5]`, `[P2-6]`, `[P2-7]`**: `shippingService.ts` bo sot `sessionStorage` token; webhook mac dinh map trang thai la sang `IN_TRANSIT`; don co van don `CANCELLED` khong tao lai duoc van don thay the do `wcg_ship_create_op_v1` con trang thai `CONFIRMED`; hoan tien chua che `delivered_code`/`replacement_code` tren `/api/my-seller-orders` & chua dao thuoc tinh `sponsored`; `GET /api/shipping/order/:id` kiem tra don truoc khi tra `401` (lo `404` vs `401`) va thieu kiem tra `ambiguousPhysicalChildCount > 1`; thieu scope `SHIPPING_FULL` trong `ADMIN_DEFAULT_OPERATIONAL_SCOPES` & Rule 8 `ALL_API_SCOPES`.
   - **`[P2-8]`, `[P2-9]`, `[P3-1]`**: `ProductDetailModal.tsx` de `selectedPackage.stock_quantity` tinh che `liveStock`; `App.tsx` khong tu day `?pkg=` vao History nen nut Back that khong dong modal; the tin tuc EN tren `UniversalMallView.tsx` hien `"Tin tuc"`, `SponsoredAdsPortalView.tsx` cung `'vi-VN'`, mot so `showToast`/`onShowToast` tieng Viet lot qua `check-hardcoded-i18n.cjs`; huy hieu van don Light Mode trong `OrdersModule.tsx` tuong phan thap (`text-emerald-400`).

---

## 2. Cac Tep Da Sua & Tao Moi

- **Backend Van Chuyen, Phi Ship, Webhook, Hoan Tien & RBAC (`16` tep)**:
  - `functions/services/shipping_carrier_service.ts`, `functions/services/order_shipping_service.ts`, `functions/services/order_refund_service.ts`, `functions/services/mission_service.ts`, `functions/_worker.ts`
  - `functions/api/shipping/[id].ts`, `functions/api/shipping/order/[id].ts`, `functions/api/webhooks/shipping/[carrier].ts`
  - `functions/api/admin/orders/[id].ts`, `functions/api/admin/orders/[id]/shipping.ts`, `functions/api/admin/orders/index.ts`, `functions/api/sync.ts`
  - `functions/api/seller-orders/multi.ts`, `functions/api/seller-orders/index.ts`, `functions/api/orders/create.ts`, `functions/api/orders/create-qr.ts`
- **Frontend Gio Hang, Gian Hang, Top Layer Modal, Admin Orders & Song Ngu (`19` tep)**:
  - `src/components/cart/CartDrawerModal.tsx`, `src/components/seller/PublicStoreView.tsx`, `src/components/ProductCheckoutModal.tsx`, `src/components/ProductDetailModal.tsx`
  - `src/components/ui/AccessibleModalShell.tsx`, `src/components/voucher/ShopeeCouponModal.tsx`, `src/components/PackageShareModal.tsx`, `src/components/shipping/ShippingTrackingModal.tsx`, `src/services/shippingService.ts`
  - `src/admin/services/adminDataService.ts`, `src/admin/modules/OrdersModule.tsx`, `src/admin/modules/MembersModule.tsx`, `src/admin/modules/ApiKeysModule.tsx`
  - `src/App.tsx`, `src/components/mall/UniversalMallView.tsx`, `src/components/sponsored/SponsoredAdsPortalView.tsx`, `src/locales/vi.json`, `src/locales/en.json`, `scripts/check-hardcoded-i18n.cjs`
- **Kiem Thu & Cong Cu (`9` tep)**:
  - Tao moi **Suite #52**: `scripts/tests/test_post_46b68df_cart_physical_and_audit_fixes.ts` (`7/7` nhom kiem thu P0/P1/P2 tren `schema/d1_prod_schema.sql`).
  - Cap nhat `package.json`, `scripts/tsc-baseline.json`, `scripts/tests/test_post_65e387c_refund_shipping_fixes.ts`, `scripts/tests/test_intershop_affiliate.ts`, `scripts/tests/test_multi_industry_seller_10_images.ts`, `scripts/tests/test_cloudflare_audit_p0_p1.ts`, `scripts/tests/test_post_audit_73afb96_2981b5b.ts`, `scripts/tests/fixtures/post-a199188-browser-fixture.tsx`, `scripts/verify-visual-cdp.mjs`.

---

## 3. Kiem Thu Da Chay

1. **8-Gate Clean-Worktree tren `3b6b28c`** (`node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json`):
   - Gate 1 `tscPass1` (`tsconfig.homepage.json`), Gate 2 `tscPass2` (`tsconfig.json` + Per-File Diff-Zero Auto-Ratchet tren `39` tep TS thay doi so voi `e6d6646`), Gate 3 `check:rule10`, Gate 4 `check:i18n` (`75/75` tep + `[LOCALE_KEY_PARITY]`), Gate 5 `check:lean`, Gate 6 `npm test` (`52/52` bo kiem thu gom **Suite #52** moi), Gate 7 `test:cart-risk-browser`, Gate 8 `check:utf8-logs`.
2. **GitHub Actions CI (`run #47772203981`)**: Job 1 `Test & Clean Build` tren runner Linux; Job 2 xac nhan dung o buoc D1 `7403` va bo qua (`skipped`) buoc upload Pages de bao toan **Single-Path Deploy**.
3. **Trien khai 1 duong duy nhat (`deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json`)**: Xac minh SHA-256 tung tep (`2,573/2,573`), `check:utf8-logs`, `d1:migrate-verify:deploy`, tai len dong thoi `universal-mall-shop` & `admin-universal-mall`.
4. **Hau kiem Live & Chromium CDP (`--fixture` + `--live --sha=3b6b28c`)**:
   - `verify-pages-release.mjs 3b6b28c`, `verify-policy-links.mjs`, `audit-public-test-artifacts.mjs`, Live Security Probe `401` (`GET /api/shipping/ORD_PROBE_LIVE`, `GET /api/shipping/order/ORD_PROBE_LIVE`, `DELETE /api/cart`, `/api/peer-market/config`).
   - Chromium CDP `--fixture --live --sha=3b6b28c` gom 9 nhom fixture (ca Gio hang vat ly tren `CartDrawerModal`, `OrdersModule` P1-4/P2-1, Top Layer long nhau P1-5, nut Back that P2-8 voi `0` synthetic `pushState`) va kiem tra live (gom ngam `66.8s` tren `/en/dieu-khoan`), xuat `6` anh bang chung WebP (`<= 64.2 KB`).

---

## 4. Ket Qua Thuc Te (Trich Tu Dong Tu [`docs/release_metrics_3b6b28c.json`](release_metrics_3b6b28c.json))

| Hang muc | Ket qua thuc te | Bang chung UTF-8 trong repo |
| :--- | :--- | :--- |
| **8-Gate Clean-Worktree (`3b6b28c`)** | **`8/8 PASS` (`0` failed, `0` skipped, `DIRTY_FILES=0`)** | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 & Pass 2** | `tscPass1Exit = 0`; `tscPass2Errors = 1,586 <= 1,586` (`39` tep TS kiem tra, `perFileDiffZeroPassed = true`, `perFileRegressions = []`) | [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_full_check.log`](tsc_full_check.log) |
| **Toan bo Regression Suites** | **`52/52` suites PASS (`217` checkmarks passed, `0` failed)** | [`docs/test_suite_full.log`](test_suite_full.log) |
| **i18n, Rule 10 & UTF-8 Log Guard** | `check:i18n` `75/75` file (`4,920/4,920` khoa khop, `0` vi pham); `check:rule10 = 0`; `utf8GateScratchCheckedFiles = 83 (failed = 0)` | [`docs/i18n_check.log`](i18n_check.log), [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/utf8_log_guard.log`](utf8_log_guard.log) |
| **Ngan sach Lean (`leanMatchesDeployExact = true`)** | `AdminApp-SH_nM2eK.js = 612,841 B (598.48 KiB < 600 KiB)`, `_worker.js = 7,497,432 B (7.15 MiB)`, `dist/ = 2,573 files (74,672,130 B / 71.21 MiB)` | [`docs/lean_check.log`](lean_check.log), [`docs/release_metrics_3b6b28c.json`](release_metrics_3b6b28c.json) |
| **Single-Path Deploy (`deploy-all.mjs`)** | `DEPLOY_ALL_EXIT = 0`, `DIRTY_PRE = 0`, `DIRTY_POST = 0`, `DIRTY_WARNINGS = 0`, `DIST_MANIFEST_VERIFIED = true`, `D1_MIGRATE_VERIFY_EXIT = 0 (79/79)`, `shop = 105 uploaded (8ce7f6a3)`, `admin = 105 uploaded (0665a895)` | [`docs/deploy_all_3b6b28c.log`](deploy_all_3b6b28c.log) |
| **Live Production Verify & 36 Policy Links** | `PRODUCTION_VERIFY_EXIT = 0`, `X-Build-Id = 3b6b28c` ca 2 mien (`shop_d1_ms: 11–12 ms`, `admin_d1_ms: 9–12 ms`, Queue Worker `/health = 200`); `36/36` route `200 OK`; `0` test artifacts (`syncLiteStoreProductsCount = 2`) | [`docs/verify_pages_release_3b6b28c.log`](verify_pages_release_3b6b28c.log), [`docs/verify_policy_links_3b6b28c.log`](verify_policy_links_3b6b28c.log), [`docs/audit_public_artifacts_3b6b28c.log`](audit_public_artifacts_3b6b28c.log) |
| **Live Security Probe (`[P0-1]` & `[P2-6]`)** | `GET /api/shipping/ORD_PROBE_LIVE` → **`401 SHIPMENT_UNAUTHORIZED`**; `GET /api/shipping/order/ORD_PROBE_LIVE` → **`401 SHIPMENT_UNAUTHORIZED`**; `DELETE /api/cart` → **`401 CART_UNAUTHORIZED`**; P2P Pilot `enabled: false, allow_create: false, 24h` | [`docs/live_security_probe_3b6b28c.log`](live_security_probe_3b6b28c.log) |
| **Chromium CDP Fixture + Live (`1366×768` & `390×844`)** | **`VISUAL_CDP_VERIFY_EXIT = 0`**, `consoleErrors = []`, `soakElapsedMs = 66,888 ms` tren `/en/dieu-khoan`, toan bo `8/8` co `post46b68dfFixtureProofs` (`CartDrawerModal` vat ly chan gui rong + gui du 3 truong `200 OK` + Core Pay + Top Layer `ShippingTrackingModal`, `OrdersModule` P1-4/P2-1, `ShopeeCouponModal` P1-5, Back that P2-8) deu `true`; `6` anh WebP (`25.3–64.2 KB`) | [`docs/visual_cdp_3b6b28c.log`](visual_cdp_3b6b28c.log), [`docs/visual_evidence/sua_gio_hang_va_hau_kiem_3b6b28c_07_12/`](visual_evidence/sua_gio_hang_va_hau_kiem_3b6b28c_07_12/) |

*Pham vi trung thuc (`Rule 14.5`)*:
- Toan bo kich ban giao dich co ghi (`CartDrawerModal` vat ly tao don/Core pay, `OrdersModule` hoan tien/van don 503/409, hoan tien don da giai ngan 2-party affiliate, webhook `RETURNED`/replacement waybill) duoc xac minh tren handler backend that + SQLite nap `schema/d1_prod_schema.sql` (`Suite #52`) va may chu fixture Chromium CDP (`--fixture`), giu nguyen `0` du lieu ghi thu tren D1 production live.
- Cac hang muc kiem chung truc tiep tren live production (`3b6b28c`) deu la chi doc: `X-Build-Id`, D1 `/api/health`, `36/36` trang chinh sach, `401` khong xac thuc tren `/api/shipping/*` va `/api/cart`, trang thai co P2P/Digital, `0` ban ghi test cong khai, va hanh vi trinh duyet live VI/EN (`1366×768` & `390×844`).

---

## 5. Commit ID

- Code & kiem thu phat hanh len Production: `c0afe48`, `c85e869`, **`3b6b28c`** (nhanh `main`, da day len `origin/main` va trien khai len ca 2 project Cloudflare Pages).
- Tai lieu, log UTF-8 & anh WebP hau kiem: commit `[skip ci]` ke tiep ngay sau `3b6b28c`.

---

## 6. Lenh Khoi Phuc (Rollback)

```bash
# Khoi phuc an toan (Zero Destructive Git) ve trang thai code truoc dot (46b68df / e6d6646):
git revert --no-commit 3b6b28c c85e869 c0afe48
git commit -m "revert: rollback post-46b68df cart physical shipping & audit fixes"
npm run build -- --require-clean
cmd /c "set CLOUDFLARE_API_TOKEN=&& node scripts/deploy-all.mjs"
```
*(Ghi chu: Dot nay co `0` migration D1 moi (`79/79`) nen rollback khong can hoan tac cau truc CSDL va tuyet doi khong xoa bang `system_settings` hay bien lai `wcg_cart_*`.)*
