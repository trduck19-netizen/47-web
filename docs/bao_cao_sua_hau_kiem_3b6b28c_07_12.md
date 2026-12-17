# Bao Cao Trien Khai & Hau Kiem Phan Bien 3 Vong + Live Browser Sau `3b6b28c` (`d700151`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay thuc hien**: `07/12/2026`
- **Release Code SHA**: [`d700151`](https://github.com/trduck19-netizen/47-web/commit/d70015198d93c1be1a8124c5105349575937ddbf) (chuoi commit phat hanh: `91d0455` → `57a09a0` → `d700151`, tu moc truoc `8e59671` / ban live truoc `3b6b28c`)
- **Mien trien khai**:
  - Storefront: `https://universal-mall-shop.pages.dev` (Deployment `dc2313ea`, `X-Build-Id=d700151`)
  - Admin Console: `https://admin-universal-mall.pages.dev` (Deployment `6ca5d9a5`, `X-Build-Id=d700151`)
- **Ranh gioi an toan da tuan thu 100%**:
  - `0` migration D1 moi (`schema_migrations total=79/79`, giu nguyen `7/7` bang & co Digital TAT).
  - `0` chinh sua/truy van `apps/scamer/**` hay bang Scamer.
  - Khong chay `K2 --apply`, giu nguyen `key_system_master`, giu TAT `3` cong tac P2P Pilot (`enabled: false, allow_create: false, default_hold_hours: 24`), `0` xoa bien lai `wcg_cart_*`.

---

## 1. Nguyen Nhan Goc Re (Root Cause)

Trien khai toan bo ke hoach khac phuc `2 P0 / 9 P1 / 8 P2 / 4 P3` tu dot tu hau kiem doc lap sau `3b6b28c`, dong thoi thuc hien **3 vong kiem tra phan bien ngu canh lanh (Cold-Context Adversarial Review)** truoc khi phat hanh va **1 vong hau kiem trinh duyet truc tiep** sau khi phat hanh, xu ly triet de cac nguyen nhan goc re sau:

1. **Gio hang vat ly & Gian hang (`[P0-1]`, `[P1-3]`, `[P1-4]`, `[P1-9]`, `[P2-5]`, `[P3-1]`)**:
   - `pay-core.ts` chi tra `child_order_id` ma thieu `id`, `seller_name`, `shipping_carrier`, `shipping_fee`, khien `CartDrawerModal` goi `POST/GET /api/shipping/order/undefined` (`404`) sau thanh toan Vi Core va khong tao duoc van don/mo theo doi don vat ly; `GET /api/seller-orders/multi/[id]` thieu `shipping_carrier`/`shipping_fee`; `PublicStoreView` chua tu dong kich hoat tao van don that sau thanh toan Core/SePay QR va co race phien modal.
   - `shipping_carrier_service.ts` dat san toi thieu VTP thap hon chuan lien tinh (`20000` thay vi `28000` o `CARRIER_MIN_FEE_FLOOR`), thieu alias `'hcmc'`, va chua tu choi `shipping_fee < minRequiredFee` (`standardFee - freeshipDiscount`) o muc `400 INVALID_SHIPPING_FEE`; `orders/create.ts` & `create-qr.ts` luu chuoi hang chua chuan hoa; `shippingService.ts` phia client thieu `foldVi()` bo dau/dau gach noi dong nhat voi backend.
2. **Toan ven tai chinh Hoan tien, Giai ngan Escrow & Co lap `DIRECT_MOMO` (`[P0-2]`, `[P1-2]`, `[P3-2]` + phat hien P0 Vong 2 & Vong 3)**:
   - `order_refund_service.ts` chua ghim trang thai giai ngan (`escrow_status`/`released_at`/`NOT EXISTS RELEASE`) trong Statement 0 & `UPDATE` cua `db.batch()`, tiem an race khi giai ngan xay ra giua pre-read va `db.batch()` lam tru nham `pending_balance_core` cua don khac; tru dup phi san tren don da giai ngan khong affiliate (hoac tru phi thong tin / cong phi ship ao tren don affiliate da giai ngan); dung `||` thay vi `??` tren `affiliate_wholesale_reserved_core = 0` o don `DIRECT_MOMO`/`DIRECT_SEPAY`; nuot loi doc `seller_ledger` thay vi fail-closed `500 SELLER_LEDGER_READ_FAILED`; va nhanh `orders` thieu fallback `DISPUTED`/`REPORTED`.
   - **Phat hien P0 o Vong Phan Bien 2 & 3**: `escrow_service.ts` (`confirmReceivedAndRelease`, `autoReleaseDueEscrow`, `resolveAdminDispute`), `marketplace_service.ts` (`releaseDueSellerOrders`), `seller-disputes/[id]/resolve.ts` va `seller/orders/[id]/resolve-report.ts` moi chi co lap `DIRECT_SEPAY` ma bo sot `DIRECT_MOMO` (Zero Platform Custody), gay nguy co phat hanh Core khong bao chung khi xac nhan nhan hang / cron giai ngan / hoan tien khieu nai; `releaseDueSellerOrders` chua kiem `changes === 1` + `idempotencyId` truoc khi tra `wholesaleCore` cho nha cung cap.
3. **May trang thai Van don, Webhook, Khoa CAS & Phan quyen RBAC (`[P1-5]`, `[P1-6]`, `[P1-7]`, `[P1-8]`, `[P2-2]`, `[P2-3]`, `[P2-4]`, `[P3-3]` + phat hien Vong 2 & 3)**:
   - Webhook van chuyen truoc day chua chan `DISPUTED`/`REPORTED`/`PENDING_PAYMENT`/`EXPIRED`, thieu khoa `tracking_code` dang hoat dong khi cap nhat `orders`/`seller_orders`, va khi `CANCELLED` den tre tu ma cu co the xoa nham lease `IN_FLIGHT`/`TIMEOUT_UNVERIFIED` hoac su kien `DELIVERED` cu hoi sinh ma da huy.
   - `order_shipping_service.ts` chua ghim CAS day du tren lease `wcg_ship_create_op_v1`, chua cho Admin cap lai van don thay the sau `CANCELLED` (hoac nguoc lai cho phep hoi sinh ma `CANCELLED` / don chua tra tien), chua bao ve chong race 2 yeu cau `PATCH` cap lai van don cung luc, va `buildShipmentPayload` bao nham van don `CANCELLED` da tach la `CONFIRMED`/`IN_TRANSIT` (dong thoi client `shippingService.ts` doc sai ten truong `shippingStatus`/`waybillState` thay vi `currentStatus`/`shipmentState`).
   - `PATCH /api/shipping/[id]` thieu kiem pham vi `SHIPPING_FULL`/`ORDERS_FULL`, chua chan lui hang hoac hoi sinh `CANCELLED`; `POST /api/shipping/order/[id]` chua chan subaccount `VIEW_ORDERS`; `PUT /api/admin/shipping/config` dung chung `SHIPPING_FULL` thay vi tach quyen `CARRIER_API_MANAGE`.
4. **Admin Orders, Live Toast, Modal Portal & Theme Boot (`[P1-1]`, `[P2-1]`, `[P2-6]`, `[P2-7]`, `[P2-8]`, `[P3-4]` + phat hien P1 Vong 2)**:
   - `order_status_service.ts` / `admin/orders/index.ts` / `OrdersModule.tsx` chua chuan hoa `DISPUTED`/`REPORTED` & `RETURNED` kem `paymentStatus = 'PAID'`, lam an nut Hoan tien tren don khieu nai/hoan tra.
   - `App.tsx` truyen sai chu ky callback toast sang `UniversalMallView` lam lo chu `"success"` tho tren toast live; dong modal tren Chromium 134+ (`closedby="any"`) co the kich hoat `history.back()` 2 lan; **Vong Phan Bien 2 phat hien** su kien React synthetic `onPointerDown`/`onPointerUp` tu `AccessibleModalShell` con (qua `createPortal`, nhu `ShippingTrackingModal` trong `CartDrawerModal`) noi bot sang `AccessibleModalShell` cha khien click nua trai modal con dong luon modal cha.
   - `AdminApp.tsx` & `MembersModule.tsx` con chuoi toast realtime tieng Viet co dinh va closure ngon ngu cu; `index.html` chua uu tien `pine_theme` (`dark` mac dinh) tren mien Admin gay FOUC.

---

## 2. Danh Sach Tep Da Sua (`39` tep qua `91d0455` → `57a09a0` → `d700151`)

- **Backend Tai chinh, Hoan tien & Escrow (`8` tep)**:
  - [`functions/services/order_refund_service.ts`](../functions/services/order_refund_service.ts)
  - [`functions/services/escrow_service.ts`](../functions/services/escrow_service.ts)
  - [`functions/services/marketplace_service.ts`](../functions/services/marketplace_service.ts)
  - [`functions/api/admin/seller-disputes/[id]/resolve.ts`](../functions/api/admin/seller-disputes/[id]/resolve.ts)
  - [`functions/api/seller/orders/[id]/resolve-report.ts`](../functions/api/seller/orders/[id]/resolve-report.ts)
  - [`functions/api/seller-orders/multi/[id]/pay-core.ts`](../functions/api/seller-orders/multi/[id]/pay-core.ts)
  - [`functions/api/seller-orders/multi/[id].ts`](../functions/api/seller-orders/multi/[id].ts)
  - [`functions/services/order_status_service.ts`](../functions/services/order_status_service.ts)
- **Backend Van don, Webhook, Phi ship & RBAC (`10` tep)**:
  - [`functions/services/order_shipping_service.ts`](../functions/services/order_shipping_service.ts)
  - [`functions/services/shipping_carrier_service.ts`](../functions/services/shipping_carrier_service.ts)
  - [`functions/api/webhooks/shipping/[carrier].ts`](../functions/api/webhooks/shipping/[carrier].ts)
  - [`functions/api/shipping/[id].ts`](../functions/api/shipping/[id].ts)
  - [`functions/api/shipping/order/[id].ts`](../functions/api/shipping/order/[id].ts)
  - [`functions/api/admin/shipping/config.ts`](../functions/api/admin/shipping/config.ts)
  - [`functions/api/admin/orders/index.ts`](../functions/api/admin/orders/index.ts)
  - [`functions/api/orders/create.ts`](../functions/api/orders/create.ts)
  - [`functions/api/orders/create-qr.ts`](../functions/api/orders/create-qr.ts)
  - [`functions/services/mission_service.ts`](../functions/services/mission_service.ts)
- **Frontend Web Khach, Admin, i18n & Boot (`13` tep)**:
  - [`src/components/cart/CartDrawerModal.tsx`](../src/components/cart/CartDrawerModal.tsx)
  - [`src/components/seller/PublicStoreView.tsx`](../src/components/seller/PublicStoreView.tsx)
  - [`src/components/ui/AccessibleModalShell.tsx`](../src/components/ui/AccessibleModalShell.tsx)
  - [`src/App.tsx`](../src/App.tsx)
  - [`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx)
  - [`src/services/shippingService.ts`](../src/services/shippingService.ts)
  - [`src/admin/AdminApp.tsx`](../src/admin/AdminApp.tsx)
  - [`src/admin/modules/OrdersModule.tsx`](../src/admin/modules/OrdersModule.tsx)
  - [`src/admin/modules/MembersModule.tsx`](../src/admin/modules/MembersModule.tsx)
  - [`src/admin/modules/ApiKeysModule.tsx`](../src/admin/modules/ApiKeysModule.tsx)
  - [`src/admin/components/ui/StatusBadge.tsx`](../src/admin/components/ui/StatusBadge.tsx)
  - [`src/locales/vi.json`](../src/locales/vi.json), [`src/locales/en.json`](../src/locales/en.json), [`index.html`](../index.html)
- **Kiem thu tu dong, Scanner & Baseline (`7` tep)**:
  - Tao moi **Suite #53**: [`scripts/tests/test_post_3b6b28c_adversarial_fixes.ts`](../scripts/tests/test_post_3b6b28c_adversarial_fixes.ts) (`8/8` nhom kiem thu tren `schema/d1_prod_schema.sql`)
  - Cap nhat: [`package.json`](../package.json), [`scripts/check-hardcoded-i18n.cjs`](../scripts/check-hardcoded-i18n.cjs), [`scripts/verify-visual-cdp.mjs`](../scripts/verify-visual-cdp.mjs), [`scripts/tsc-baseline.json`](../scripts/tsc-baseline.json) (siet tran tu `1586` → `1585`), [`scripts/tests/test_post_65e387c_refund_shipping_fixes.ts`](../scripts/tests/test_post_65e387c_refund_shipping_fixes.ts), [`scripts/tests/test_cloudflare_audit_p0_p1.ts`](../scripts/tests/test_cloudflare_audit_p0_p1.ts), [`scripts/tests/test_post_audit_73afb96_2981b5b.ts`](../scripts/tests/test_post_audit_73afb96_2981b5b.ts).

---

## 3. Kiem Thu & Phan Bien Da Chay

1. **Phan bien doc lap truoc phat hanh (3 vong ngu canh lanh) — Bang doi chieu tach bach nen ban dau vs 3 vong phan bien *(Dinh chinh `§8(c)` ngay `07/12/2026`)***:

   | Giai doan / Nguon phat hien | P0 | P1 | P2 | P3 | Trang thai sau va (`d700151`) |
   |---|---:|---:|---:|---:|---|
   | **Nen ban dau** (tu hau kiem doc lap tren `3b6b28c`) | `2` | `9` | `8` | `4` | Da va 100% (`91d0455` → `d700151`) |
   | **Vong Phan Bien 1** (2 tac nhan doc lap Backend + Frontend) | `0` | `5` | `10` | `6` | Da va 100% truoc Vong 2 |
   | **Vong Phan Bien 2** (tac nhan doc lap toan bo `git diff`) | `1` | `3` | `3` | `1` | Da va 100% (`DIRECT_MOMO`, Portal bubble, `CANCELLED` lease/GET) |
   | **Vong Phan Bien 3** (ra soat cuoi truoc ky duyet) | `1` | `2` | `1` | `0` | Da va 100% (`resolveAdminDispute`, `releaseDueSellerOrders`, `order_shipping_service`, `shippingService`) |
   | **Tong rieng 3 vong phan bien (`V1 + V2 + V3`)** | **`2`** | **`10`** | **`14`** | **`7`** | **Ky duyet cuoi truoc `d700151`: `0 P0 / 0 P1 / 0 P2` con ton** |

   - *Ghi chu pham vi chung minh*: Nhom **Nen ban dau (`2/9/8/4`)** la danh sach loi mo tu `3b6b28c`; tong **`2/10/14/7`** la cac phat hien bo sung duoc tim thay va va kin qua 3 vong phan bien ngu canh lanh truoc khi dong commit `d700151` (chung minh hau-fix bang `Suite #53` `8/8 PASS` tren `d1_prod_schema.sql`, `53/53` suites, `8/8` Clean-Worktree va CDP `--fixture --live`).
   - **Vong 1** (2 tac nhan doc lap Backend + Frontend): phat hien `0 P0, 5 P1, 10 P2, 6 P3` → da va 100%.
   - **Vong 2** (tac nhan doc lap toan bo `git diff`): phat hien them `1 P0` (`DIRECT_MOMO` escrow release) + `3 P1` (noi bot React Portal `AccessibleModalShell`, webhook `CANCELLED` xoa lease `IN_FLIGHT`, `GET /api/shipping/order/:id` & `GET /api/shipping/:id` cho van don huy) + `3 P2` + `1 P3` (cung 2 diem `DIRECT_MOMO` trong `seller-disputes` va `resolve-report`) → da va 100% va bo sung test Suite #53 (`R53.8`) + CDP click thuc te nua trai `ShippingTrackingModal`.
   - **Vong 3 & Ky duyet cuoi**: phat hien them `1 P0` (`resolveAdminDispute` `DIRECT_SEPAY`/`DIRECT_MOMO` + phan tach affiliate/seller debit tx), `2 P1` (`releaseDueSellerOrders` `changes === 1` + `idempotencyId`; `order_shipping_service.ts` chan hoi sinh ma `CANCELLED` & don `CANCELLED` chua tra tien), `1 P2` (`shippingService.ts` `waybillState` union) → da va 100%, xac minh toan bo SQL bind counts & cot khop `schema/d1_prod_schema.sql`, Suite #53 `8/8 PASS`.
2. **8-Gate Clean-Worktree (`run-release-verification.mjs --clean-worktree`)** tren SHA `d700151`.
3. **1 Duong Phat Hanh Duy Nhat (`deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json`)** voi `DIRTY_PRE=0`, `DIRTY_POST=0`.
4. **Hau kiem Live doc-chi + Bao mat `401` + Chromium CDP (`--fixture --live --sha=d700151`) + Kiem thu trinh duyet phan bien truc tiep (`browser` subagent)** tren ca `universal-mall-shop.pages.dev` va `admin-universal-mall.pages.dev`.

---

## 4. Ket Qua Thuc Te (Trich Xuat Tu Dong Tu [`docs/release_metrics_d700151.json`](release_metrics_d700151.json))

| Cong / Hang Muc Kiem Chung | Ket Qua Verbatim | Nguon Bang Chung Trong Repo |
|---|---|---|
| **8-Gate Clean-Worktree (`d700151`)** | **`8/8 PASS` (`0` failed, `0` skipped, `dirtyFiles=0`, `cleanWorktree=true`)** | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 & Pass 2 Ratchet** | `tscPass1Exit=0`; `tscPass2Errors=1585 <= 1585` (`delta=-16` vs `1601`, `checkedChangedTsFiles=33`, `perFileDiffZeroPassed=true`, `perFileRegressions=[]`) | [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_full_check.log`](tsc_full_check.log) |
| **Bao mat Rule 10 & i18n Guard** | `TOTAL_VIOLATIONS=0`; `check:i18n=0` vi pham tren `75/75` file (`4,928/4,928` khoa khop VI/EN) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/i18n_check.log`](i18n_check.log) |
| **Ngan sach Tinh gon (Lean Budgets)** | `AdminApp-DszW5ZG-.js = 613,350 B (598.97 KiB < 600 KiB)`; `_worker.js = 7,526,257 B (7.18 MiB < 7.5 MiB)`; `dist = 2,572 files (71.25 MiB)` *(dinh chinh `§8(e)` delta `dist/`: `46b68df: 2571` → `3b6b28c: 2573` `+2` chunk `addressService-*.js` & `shippingService-*.js` → `d700151: 2572` `-1` do Rollup gop lai `shippingService-*.js`)*; **`leanMatchesDeployExact=true`** | [`docs/lean_check.log`](lean_check.log), [`docs/release_metrics_d700151.json`](release_metrics_d700151.json) |
| **Toan bo Bo Kiem Thu Don Vi & E2E** | **`53/53` suites PASS (`218` checkmarks passed, `0` failed)**, `cartRiskBrowser` PASS, `utf8GateScratchCheckedFiles=86 (failed=0)` | [`docs/test_suite_full.log`](test_suite_full.log), [`docs/cart_risk_browser.log`](cart_risk_browser.log) |
| **Single-Path Dual-Pages Deploy** | `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`, `DIST_MANIFEST_VERIFIED=true` (`digest=df31d6656d9d6eb1...`), `D1_MIGRATE_VERIFY_EXIT=0 (79/79)`, Shop `dc2313ea` (`103` uploaded), Admin `6ca5d9a5` (`103` uploaded), `DEPLOY_ALL_EXIT=0` | [`docs/deploy_all_d700151.log`](deploy_all_d700151.log) |
| **Live Health, Policy & Artifacts** | `X-Build-Id=d700151` ca 2 mien (`shop_d1_ms: 7–10 ms`, `admin_d1_ms: 6–8 ms`, `queue_worker_health: 200`); `36/36` policy routes `200 OK` (`14/14` sitemap, `0` fake MOIT); `0` test artifacts | [`docs/verify_pages_release_d700151.log`](verify_pages_release_d700151.log), [`docs/verify_policy_links_d700151.log`](verify_policy_links_d700151.log), [`docs/audit_public_artifacts_d700151.log`](audit_public_artifacts_d700151.log) |
| **Live Security Probe (Read-Only)** | `8/8 PASS` (`GET/PATCH/DELETE /api/shipping/*`, `GET/POST /api/shipping/order/*`, `PUT /api/admin/shipping/config`, `DELETE /api/cart` deu tra **`401`**; `/api/peer-market/config` giu `enabled=false, allow_create=false, hold=24`) | [`docs/live_security_probe_d700151.log`](live_security_probe_d700151.log) |
| **Chromium CDP (`--fixture --live`)** | `VISUAL_CDP_VERIFY_EXIT=0`, `consoleErrors=[]`, `soakElapsedMs=67,162 ms` (`/en/dieu-khoan` `0` leak), nested `ShippingTrackingModal` left-click & backdrop click PASS, Focus Ring `1366×768` & `390×844` PASS | [`docs/visual_cdp_d700151.log`](visual_cdp_d700151.log) |
| **Live Browser Adversarial QA** | **5/5 nhom PASS** tren `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`: toast VI/EN **`0` chu `"success"` tho**; Cart Drawer so it `1 item`; `PackageShareModal` `1× Escape` giu `ProductDetailModal`, `1×` click nen tra `/en/store` sach `?pkg=` khong back kep, `goBack()` dong muot; Admin Dark boot `0` FOUC trang; `0` console error, `0` 4xx/5xx bat thuong, `0` anh vo nhin thay, `overflowPx <= 0` o `1366×768` & `390×844` | `6` anh WebP (`16.5–64.1 KB`) tai [`docs/visual_evidence/sua_hau_kiem_d700151_07_12/`](visual_evidence/sua_hau_kiem_d700151_07_12/) |

> **Pham vi kiem chung (Rule 14.5)**: Toan bo bai kiem thu ghi/tranh chap/hoan tien/van don/webhook (`Suites #51–#53`) chay tren handler Cloudflare Pages Function that ket noi `node:sqlite` nap DDL production tu [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql) (khong tao du lieu gia tren D1 live); kiem chung live tren `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev` thuc hien 100% o che do doc-chi (`0` tai khoan/don hang moi tren D1 live; gio khach cuc bo da don ve `0`).

---

## 5. Commit ID

- **Code & Test Commits (da day `origin/main` va trien khai live)**:
  - `91d0455` — `fix(cart,refund,shipping,escrow,admin,ui): resolve post-3b6b28c adversarial audit P0/P1/P2 findings and add Suite #53`
  - `57a09a0` — `test(shipping): align legacy cloudflare audit orders mock with prod tracking_code and payment_status columns`
  - **`d700151`** — `test(shipping): align legacy 73afb96 orders mock with prod payment_status/tracking_code and paid SHIPPING status` *(Release Build SHA)*
- **Docs & Evidence Commit**: commit `[skip ci]` ke tiep chua bao cao nay, `docs/release_metrics_d700151.json`, log UTF-8, `6` anh WebP, va luan chuyen `CHANGELOG.md` (`#563`) / `KNOWN_ISSUES.md` (`ISSUE-401`).

---

## 6. Lenh Khoi Phuc (`Rollback`)

> Khong co migration D1 moi (`schema_migrations=79/79`), vi vay hoan tac 100% an toan chi o tang ma nguon & Cloudflare Pages deployment (khong dung `git reset --hard`):

```bash
# 1. Hoan tac khong pha huy chuoi 3 commit code ve dung trang thai truoc dot (8e59671 / live 3b6b28c)
git revert --no-commit d700151 57a09a0 91d0455
git commit -m "revert: rollback post-3b6b28c adversarial fixes (91d0455..d700151)"
git push origin main

# 2. Hoac khoi phuc tuc thi tren Cloudflare Pages Dashboard (Rollback deployment ve 8ce7f6a3 / 0665a895)
# Hoac chay lai build & deploy sach sau khi revert:
node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json
cmd /c "set CLOUDFLARE_API_TOKEN=&& node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json"
```
