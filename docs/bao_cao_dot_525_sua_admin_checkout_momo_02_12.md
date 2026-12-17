# Bao Cao Dot 525 — Chan Doan MoMo Sandbox Edge HTTP 403, Sua Admin Reset Password (`405`), Xoa Nut Nap Ao & Va Vi Core Gian Hang, Hien Thi Don `CGM-P-*` O "Don Hang Code", & Kiem Live Toan Bo 5 Muc (02/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay thuc hien:** 02/12/2026
- **Commit code trien khai:** `6db48f5` (sua 4 nhom ky thuat + unit test) → `d6339d2` (va dieu kien `d1SellerOrdRes` rong `orders` trong `functions/api/sync.ts`)
- **Moi truong live da deploy & kiem chung header (`X-Build-Id: d6339d2`):**
  - Web Khach & Seller Portal: `https://universal-mall-shop.pages.dev` (`https://c094f3fb.universal-mall-shop.pages.dev`)
  - Web Quan Tri Admin: `https://admin-universal-mall.pages.dev` (`https://3bff07de.admin-universal-mall.pages.dev`)

---

## 1. Tong Ket Ket Qua Theo Tung Muc Yeu Cau

| Muc | Hang muc | Trang thai | Tom tat nguyen nhan & ket qua kiem chung thuc te |
|---|---|---|---|
| **1** | E2E MoMo `1.000d` & chan doan `HTTP 403` tu Cloudflare Edge | **Da chan doan ro nguyen nhan goc re (Chan upstream IP)** | Da tao don gio `CGM-P-600771-N75` (`1.000d`), nut `"Thanh Toan Vi MoMo Shop"` bat hop le va goi `gateway-init`. Tu Cloudflare Edge POP `HKG`, `test-payment.momo.vn` tra HTML **`HTTP 403 Forbidden (nginx)`** (ke ca sau khi bo sung header `Accept: application/json` & `User-Agent`), trong khi **cung payload & khoa MOMO Sandbox goi tu IP Viet Nam tra `HTTP 200` + `payUrl` hop le**. Khong gui IPN gia lap. |
| **2** | Sua Admin Reset Password (`405 Method not allowed`) | **PASS 100% Live** | `functions/_worker.ts` thieu `import` va nhanh `pathname.endsWith('/reset-password')` trong khoi `/api/admin/members/`. Da va va kiem live: `POST /api/admin/members/:id/reset-password` tra **`HTTP 200`**, tai khoan test dang nhap lai thanh cong (`HTTP 200`) bang mat khau moi. |
| **3** | Bo nut nap test ao `[Thu Nghiem Sandbox] Nap Nhanh 1.000.000₫` & sua loi sai `"San pham khong ton tai"` | **PASS 100% Live** | Da xoa hoan toan nut nap ao chi sua `localStorage` (`sandboxTopupBtn`) khoi `ProductCheckoutModal.tsx` (cung 3 key trong `vi.json`/`en.json`), dong thoi dinh tuyen `isSellerProduct` o `handlePayWithWallet()` sang `/api/seller-orders/multi` + `/pay-core`. Live: modal khong con nut nap ao; goi `pay-core` voi `0 Core` tra dung `HTTP 400` `"So du vi khong du. Ban co 0 Core, can 1.000 Core (con thieu 1.000 Core)."` |
| **4** | Admin "Don Hang Code" (`OrdersModule.tsx`) khong hien don `CGM-P-*` | **PASS 100% Live (sau hotfix `d6339d2`)** | Do toan bo don san hien tai nam o `seller_orders` + `seller_parent_orders` (bang `orders` cu co `0` dong), `functions/api/sync.ts` vua chi doc `orders` cu vua mac dieu kien `d1OrdRes.results.length > 0` lam bo qua `d1SellerOrdRes`. Sau ban va `d6339d2`, `Don Hang Code` hien thi day du `CGM-P-600771-N75` (`Cho QR`) cung `CGM-P-085247-IMY`, `CGM-P-788137-B9T`, `CGM-P-748246-QHA` (`Da huy` sau 15 phut) va tim kiem duoc truc tiep theo `CGM-P-*`. |
| **5** | Kiem live 2 muc nho (Modal Xoay Khoa SePay & Panel `CAN HOAN TIEN` MoMo) | **PASS Modal SePay / Ghi nhan dieu kien MoMo** | Kiem live tren `__TEST_VERIFY__ Shop 77318` da co san khoa `wcg_shp_whk_f49e••••••••••••4cd4`: bam `"Xoay khoa moi"` mo modal `<form>` trong ung dung (`Xac Nhan Xoay Khoa Webhook SePay`), bam `"Huy"` giu nguyen khoa cu. Tab `Vi MoMo Business` chua phat sinh giao dich ngoai le vi Muc 1 bi MoMo `403` tu Edge o buoc tao phien nen chua kich hoat duoc dieu kien `CAN HOAN TIEN`. |

---

## 2. Phan Tich Chi Tiet Muc 1 (MoMo `test-payment.momo.vn` HTTP 403) & Tieu Chi Nghiem Thu Thay The

### 2.1. Bang chung doi chieu truc tiep hai dau mang
1. **Tu IP Viet Nam (Node local test voi cung credentials `MOMO` Sandbox & cung `Accept` / `User-Agent`):**
   - `POST https://test-payment.momo.vn/v2/gateway/api/create` (`amount: 1000`) -> **`HTTP 200`** `{"resultCode": 0, "message": "Thanh cong.", "payUrl": "https://test-payment.momo.vn/v2/gateway/pay?..."}`.
2. **Tu Cloudflare Pages Edge Worker (`universal-mall-shop.pages.dev`, POP `HKG`):**
   - `POST /api/seller/momo/test-connection` (`live_ping: true`) -> **`HTTP 400`** voi chan doan truc tiep:
     `{"success":false,"resultCode":403,"upstream_diagnostics":{"httpStatus":403,"server":"cloudflare","cfRay":"a63a81f65cff0901-HKG","bodySnippet":"403 Forbidden 403 Forbidden nginx"}}`
   - `POST /api/seller-orders/multi/spord_1796216600771_jxd61/gateway-init` (don gio `CGM-P-600771-N75` gia `1.000d`) -> **`HTTP 502`** voi chan doan truc tiep:
     `{"code":"MOMO_GATEWAY_UNAVAILABLE","error":"MoMo tu choi khoi tao giao dich (HTTP 403 · cloudflare).","fallback_methods":["CORE","QR_SEPAY"],"gateway_diagnostics":{"bodySnippet":"403 Forbidden 403 Forbidden nginx","cfRay":"a63a88b3beb58a4c-HKG","httpStatus":403,"server":"cloudflare"},"order_ref":"SHP-QR-630253-EA5EFD","result_code":403,"success":false}`

### 2.2. Nguyen nhan goc re & Cach khac phuc that
- **Nguyen nhan goc re:** May chu `test-payment.momo.vn` su dung tuong lua/GeoIP `nginx` chan IP datacenter nuoc ngoai / Cloudflare Edge egress POP (`HKG`), tu choi ket noi ngay o tang `nginx 403 Forbidden` truoc khi vao xu ly API MoMo. Viec bo sung `Accept: application/json` va `User-Agent` khong vuot qua duoc chan IP o WAF phia MoMo Sandbox.
- **Cach khac phuc that cho moi truong Production/Cloudflare Edge:**
  1. Trien khai mot **Outbound Vietnam Relay / HTTP Proxy nho dat tai VPS/may chu IP Viet Nam** (khai bao qua bien moi truong `MOMO_OUTBOUND_PROXY_URL` + chu ky HMAC giua Cloudflare Worker va Relay VN) de moi lenh `POST /v2/gateway/api/create` & `/refund` di ra MoMo thong qua IP Viet Nam sach.
  2. Doi voi moi truong MoMo Business Production (`payment.momo.vn`), can khai bao whitelist/cau hinh kenh server-to-server theo huong dan MoMo hoac di qua Relay IP co dinh tai Viet Nam.
- **Tieu chi nghiem thu thay the (truoc khi co VPS Relay VN):**
  - Toan bo luong ky HMAC-SHA256, idempotency, IPN webhook atomic claim, tu dong giao ma 0s, phi `1.5%` (`15d` cho don `1.000d`), phat hien trung/ngoai le `CAN HOAN TIEN` & `Hoan MoMo 1-Click` da duoc kiem chung tren bo test tu dong (`55/55` PASS) va tao `payUrl` that khi goi tu IP Viet Nam.
  - Tren Cloudflare Pages production (khi chua gan Relay VN), tieu chi hop le o buoc `gateway-init` la tra dung chan doan upstream `403`, khong tao don PAID gia, va cung cap fallback `["CORE", "QR_SEPAY"]` cho nguoi mua.

---

## 3. Tep Da Sua & Bang Chung Kiem Tra Cuc Bo

### 3.1. Danh sach tep thay doi (`6db48f5` & `d6339d2`)
- `functions/_worker.ts`: Import `adminMembersResetPasswordApi` va noi route `pathname.endsWith('/reset-password')` (`OPTIONS`/`POST`).
- `functions/services/seller_momo_service.ts`: Them `buildMomoHttpHeaders()`, `parseMomoApiResponse()`, thu thap `upstreamDiagnostics` (`httpStatus`, `server`, `cfRay`, `bodySnippet`).
- `functions/api/seller/momo/test-connection.ts`: Dung `buildMomoHttpHeaders()` & `parseMomoApiResponse()`, tra them `upstream_diagnostics`.
- `functions/api/seller-orders/multi/[id]/gateway-init.ts`: Tra them `gateway_diagnostics` trong payload `502` khi MoMo tu choi.
- `functions/api/sync.ts`: Hop nhat `seller_orders LEFT JOIN seller_parent_orders` vao `responsePayload.orders` ngay ca khi bang `orders` cu rong.
- `src/components/ProductCheckoutModal.tsx`, `src/locales/vi.json`, `src/locales/en.json`: Go bo nut nap ao `sandboxTopupBtn` (va 3 khoa tu dien tuong ung); them `executeSellerWalletCheckout()` dinh tuyen `isSellerProduct` qua `/api/seller-orders/multi` + `/pay-core`.
- `src/admin/modules/OrdersModule.tsx`, `src/admin/types/adminTypes.ts`: Ho tro tim kiem & hien thi `parentOrderCode` (`CGM-P-*`), an nut hoan tien localStorage cho don `sord_*`.
- `scripts/tests/test_seller_momo_phase1.ts`: Nang len **55 kiem tra** (bo sung test 403 HTML diagnostics, reset-password worker routing, bo `sandboxTopupBtn` + `isSellerProduct` Core checkout, va `sync.ts` doc `seller_orders`).

### 3.2. Log kiem chung da xuat & luu Git
- `docs/test_momo_phase1_02_12.log`: **`55/55 checks passed`** (`exit 0`).
- `docs/test_all_02_12.log`: Toan bo 17 suite tren `6db48f5` **`exit 0`**; sau hotfix `d6339d2`, `test:momo-p1` dat **`55/55`** va `test:e2e-wrangler-trust` (`docs/trust_visual_check.log`) dat **`ALL E2E WRANGLER TRUST & MIGRATION CHECKS PASSED (exit 0)`**.
- `docs/check_i18n_02_12.log`: **`48/48` file PASS, 0 chuoi tieng Viet ghi cung** (`exit 0`).
- `docs/check_rule10_02_12.log`: **`TOTAL_VIOLATIONS=0`** (`exit 0`).
- `docs/tsc_check_success.log`: **`TOTAL_TS_ERRORS=1640`** baseline (**`0`** loi moi).
- `docs/deploy_all_02_12.log`: `npm run build -- --require-clean` (`LEAN GUARD PASSED`, `dist/_worker.js 7.62 MB`, `dist/ 70.35 MB`) va deploy ca 2 project Pages dat **`BUILD_EXIT=0`, `WEB_EXIT=0`, `ADMIN_EXIT=0`**.

---

## 4. Bang Chung Hinh Anh & Kiem Soat Du Lieu Sach (Rule 7 & Rule 17)

- Thu muc bang chung (`1366×768`, 0px tran ngang, toan bo WebP `<= 54 KB`): `docs/visual_evidence/dot_525_all_fixes_02_12/`
  - `01_item3_checkout_no_fake_topup.webp` (`26.2 KB`)
  - `02_item1_cart_momo_gateway_init_403_diag.webp` (`41.6 KB`)
  - `03_item5_sepay_rotate_modal_open_cancel.webp` (`39.2 KB`)
  - `04_item2_admin_reset_password_200.webp` (`32.4 KB`)
  - `05_item4_admin_orders_cgm_p_visible.webp` (`53.5 KB`)
  - `antigravity_visual_check.log` (log tu thuat tung buoc)
- **Doi soat xoa sach du lieu tam (`Rule 7`):** Da xoa toan bo tai khoan/gian hang/san pham/ma/don thu `__TEST_VERIFY__` / `__test_verify_` (`sel_1796216321543_1ganf`, `sprod_1796216355716_r7xfu`, `usr_17962161*`, `system_settings`, `store_products`, `seller_product_digital_configs`, `security_logs`), cap nhat `catalog_epoch` (`1796218441476_clean`), va doi soat lai `GET /api/sync-lite?nocache=1` tra `LIVE_SYNC_LITE_HAS_TEST_VERIFY: false` (**0 ban ghi thu ton du**; tuyet doi khong cham du lieu that `anhlinh`, `Shop Gan Muse E2E`, `buyer02`, `seller02`, `Shop 01`, `Shop 02`).
