# Bao Cao Dot Phat Hanh: Chot Chan Tuyen `/seller` A1, Tich Hop MoMo Direct O Checkout "Mua Ngay" (`< 1.000d` Disabled + Hint) & Don `codegame.shop` (`c11a968`, `02/12/2026`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Commit phat hanh ma nguon**: `c11a968` (`X-Build-Id: c11a968`, `X-Version: 1.0.0-c11a968`)  
> **Web Khach & Seller Portal**: https://universal-mall-shop.pages.dev (Preview: https://996b5602.universal-mall-shop.pages.dev — HTTP `200 OK`, `X-Build-Id: c11a968`)  
> **Web Quan Tri (Admin Portal)**: https://admin-universal-mall.pages.dev (Preview: https://2ce1f44e.admin-universal-mall.pages.dev — HTTP `200 OK`, `X-Build-Id: c11a968`)  
> **CSDL D1 Production (`47webdanganh`)**: `67` migrations (khong thay doi DDL trong dot nay).

---

## 1. Xu Ly 4 Hang Muc Theo Ra Soat Thuc Te (`02/12/2026`)

### 1.1. A1 — Va 3 Nhanh Ro Ri Tuyen `/seller`, `no-store` Cho `/api/auth/me` & SW Cache `v13`
- **Tep da sua**:
  - [dataService.ts](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/services/dataService.ts): Trich xuat `isSellerPortalRoute()` dung chung; chan `syncWithCloudflareKV()` o `BroadcastChannel('pine_data_sync')` va chan `checkUserDepositStatus()` khi dang o `/seller` hoac `/en/seller`; khoa `checkUserDepositStatus()` theo `logoutEpoch` / `sessionGeneration` / `expectedUserId` truoc khi ghi `saveCurrentUser()`; mo rong danh sach xa cache `QuotaExceededError` trong `persistUserMultiTier()` them 4 khoa nang (`pine_admin_store_products_v4`, `pine_admin_utilities_v4`, `pine_admin_members_v4`, `pine_admin_orders_v4`); them `cache: 'no-store'` cho `/api/auth/me`; xoa them khoa di san (`pine_current_user`, `wcg_user`, `wcg_auth_user`, `wcg_auth_token`) trong `clearUserMultiTier()`.
  - [App.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/App.tsx): Chan `subscribeCrossTabEvents` goi `refreshCurrentUserBalance()` tren tuyen `/seller`; them doi chieu `email`/`username` o `handleUpdateUser`; truyen `{ broadcast: false }` tai 2 vi tri `<AuthModal onSuccess>` de tranh phat de su kien sau `saveSession()`.
  - [functions/api/auth/me.ts](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/auth/me.ts): Them `'Cache-Control': 'no-store, no-cache, must-revalidate, private'`.
  - [SellerPortalApp.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/seller/SellerPortalApp.tsx): Chuyen bootstrap timeout sang `AbortSignal.timeout(15000)` (`AbortSignal.any`).
  - [public/sw.js](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/public/sw.js) & [test_seller_portal_standalone.ts](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/tests/test_seller_portal_standalone.ts): Nang `CACHE_NAME` len `'pine-mall-pwa-v13'` de trinh duyet cu xa cache JS truoc do.

### 1.2. Ket Luan & Sua Loi Checkout **"Mua Ngay"** (`ProductCheckoutModal.tsx` & `PublicStoreView.tsx`)
- **Ket luan ky thuat**: Cong MoMo Direct **bat buoc** phai hien thi dong nhat o ca **3** luong checkout (**Gio hang** `CartDrawerModal`, **Gian hang** `PublicStoreView`, va **"Mua ngay" tu San** `ProductCheckoutModal`) khi shop bat MoMo Direct; khi don duoi `1.000d` phai **hien thi nut o trang thai vo hieu kem goi y `MoMo yeu cau toi thieu 1.000d`** (thay vi an nut hoac bao nham *"chi ho tro Vi Core"*).
- **Giai phap da trien khai**:
  - [d1_service.ts](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/d1_service.ts) & [sync-lite.ts](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/sync-lite.ts): Truy van `seller_momo_config` + `direct_momo_global_enabled` + doi ung affiliate de truyen co `seller_momo_available` ra storefront.
  - [ProductCheckoutModal.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/ProductCheckoutModal.tsx), [PublicStoreView.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/seller/PublicStoreView.tsx), [vi.json](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/locales/vi.json), [en.json](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/locales/en.json): Ho tro tron ven `MOMO_DIRECT` (`POST /api/seller-orders/multi` -> `gateway-init` -> `startQrPolling` 0s) trong "Mua ngay" va vo hieu hoa nut MoMo kem goi y `sellerMomo.momoMinAmountHint` khi don `< 1.000d` tren ca `ProductCheckoutModal` lan `PublicStoreView`.

### 1.3. Don Sach Tan Du Ten Cu Trong `public/_headers` & `public/sync-bridge.html`
- [public/_headers](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/public/_headers) & [public/sync-bridge.html](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/public/sync-bridge.html): Xoa toan bo `https://*.codegame.shop`, `.web-code-game.pages.dev`, `.admin-code-game-shop.pages.dev` va cac domain trung lap. Header `content-security-policy` live tai `https://universal-mall-shop.pages.dev/tai-khoan` da xac nhan 0 tan du `codegame.shop` va giu `worker-src 'self' blob:`.

---

## 2. Ket Qua Kiem Thu Tu Dong & Dong Goi (`c11a968`)

| Hang muc | Ket qua | Tep log tho |
|---|---|---|
| MoMo & A1–A6 Suite (`npm run test:momo-p1`) | **`51/51 checks passed`** | [docs/momo_p1_test.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/momo_p1_test.log) |
| Toan bo 17 Suite (`npm test`) | **Exit `0`** | [docs/test_full_check.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/test_full_check.log) |
| I18N (`npm run check:i18n`) & Rule 10 (`npm run check:rule10`) | **`48/48` PASS**, **`TOTAL_VIOLATIONS=0`** | [docs/i18n_full_check.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/i18n_full_check.log) / [docs/rule10_scan.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/rule10_scan.log) |
| Build `--require-clean` & Lean Guard | **`9 PASS, 0 WARNINGS, 0 FAILURES`** (`dist/_worker.js 7.61 MB`, `dist/ 70.34 MB`) | [docs/build_success.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/build_success.log) / [docs/lean_guard_check_success.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/lean_guard_check_success.log) |
| TypeScript (`npx tsc --noEmit`) | `TOTAL_TS_ERRORS=1640` baseline (`0` loi moi) | [docs/tsc_full_check.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/tsc_full_check.log) |

---

## 3. Kiem Chung Live Tren Production (`https://universal-mall-shop.pages.dev`, `c11a968`)

Thuc thi thuc te tren Chromium `1366×768` voi tai khoan & shop tam tien to `__TEST_VERIFY__` (`overflowPx=0`, `consoleErrors=0` JS/CSP/React, `nativeDialogTriggered=false`), luu **9 anh WebP (`19.53 KB – 65.25 KB`)** + log tu thuat tung buoc tai [antigravity_visual_check.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_prod_fix_02_12/antigravity_visual_check.log):

1. **A1 hai chieu tren Production + Reload**:
   - Buyer (`__TEST_VERIFY__ Buyer 464638`) -> Dang xuat -> Seller (`__TEST_VERIFY__ Seller 464638`) -> Reload `/tai-khoan`: hien thi & giu dung **`__TEST_VERIFY__ Seller 464638`** (`__test_verify_prod_s01_464638@example.com`), vao `/seller` len dung dashboard **`__TEST_VERIFY__ MoMo Shop 464638`** ([01_prod_a1_buyer_before_switch.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_prod_fix_02_12/01_prod_a1_buyer_before_switch.webp), [02_prod_a1_seller_after_reload_portal.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_prod_fix_02_12/02_prod_a1_seller_after_reload_portal.webp)).
   - Chieu nguoc Seller -> Dang xuat -> Buyer -> Reload `/tai-khoan`: giu dung **`__TEST_VERIFY__ Buyer 464638`** ([07_prod_a1_buyer_reverse_reload.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_prod_fix_02_12/07_prod_a1_buyer_reverse_reload.webp)).
2. **Checkout "Mua ngay" (`ProductCheckoutModal`) 200d & 1.000d + IPN 0s Production**:
   - Don `200d` (`__TEST_VERIFY__ Pass 200d 464638`): Nut `Vi MoMo Shop (200d)` hien thi o trang thai **disabled** kem goi y `"MoMo yeu cau toi thieu 1.000d — vui long chon Vi Core cho don duoi 1.000d."` ([08_prod_mua_ngay_200d_momo_disabled.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_prod_fix_02_12/08_prod_mua_ngay_200d_momo_disabled.webp)).
   - Don `1.000d` (`__TEST_VERIFY__ Pass 1K 464638`): Tao thanh cong don `spord_1796203947408_ptg5m` (`SHP-QR-947408-E5D519`). **Ghi nhan thuc te o buoc goi ra ngoai**: `gateway-init` tu Cloudflare Edge (HKG) toi `https://test-payment.momo.vn/v2/gateway/api/create` nhan `HTTP 403` tu `nginx` upstream MoMo Sandbox va tra phan hoi cau truc fallback `["CORE"]` an toan (`HTTP 502`) ([09_prod_mua_ngay_1k_momo_403_upstream.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_prod_fix_02_12/09_prod_mua_ngay_1k_momo_403_upstream.webp); viec sinh `payUrl` that `test-payment.momo.vn` da xac minh thanh cong tu IP Viet Nam qua `127.0.0.1:8798` tai [06_buyer_1k_momo_sandbox_ready.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_and_seller_refund_02_12/06_buyer_1k_momo_sandbox_ready.webp)).
   - Gui IPN ky HMAC-SHA256 hop le (`amount=1000`, `transId=9046463899`) toi endpoint production `/api/webhooks/momo/seller/sel_1796203466586_1azls` tra **`HTTP 200 OK`** (`status: "COMPLETED"`, `gateway_fee_vnd: 15`), don `sord_1796203947408_0_wy44` tat toan **`PAID`**, giao ma **`TV1K-464638-01`** tai 0 giay va ghi so Seller MoMo (`smmtx_1796204138055_y828q`, phi `15d`).
3. **Seller Panel, SePay Modal, A6 & EN `/en/seller#/sepay`**:
   - Modal SePay trong ung dung (`Xac Nhan Xoay Khoa Webhook SePay`, `nativeDialogTriggered: false`) ([03_prod_sepay_modal.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_prod_fix_02_12/03_prod_sepay_modal.webp)); badge `CAN HOAN TIEN` & modal `Hoan Tien MoMo Business 1-Click` ([04_prod_seller_momo_refund_modal.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_prod_fix_02_12/04_prod_seller_momo_refund_modal.webp)); dan 3 ma A6 (`He thong se nap 3 ma`, HTTP `201`, ton kho `1 -> 4`) ([05_prod_a6_3code_preview.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_prod_fix_02_12/05_prod_a6_3code_preview.webp)); `/en/seller#/sepay` `overflowPx: 0` ([06_prod_en_seller_momo.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_prod_fix_02_12/06_prod_en_seller_momo.webp)).
4. **Don sach du lieu thu (`Rule 7`)**: Toan bo tai khoan, shop, san pham, ma kho, don hang, log bao mat `__TEST_VERIFY__` / `__test_verify_prod_` tren D1 production da xoa sach (`m_cnt=0`, `s_cnt=0`, `p_cnt=0`, `tx_cnt=0`), `0` san pham test tren `/api/sync-lite?fresh=1`.

---

## 4. Khoi Phuc An Toan (Rollback)
- `git revert c11a968` (khong dung `git reset --hard`, khong sua DDL D1).
