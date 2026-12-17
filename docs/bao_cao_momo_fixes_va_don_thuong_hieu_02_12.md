# Bao Cao Dot Va Loi MoMo Gateway & Phien Seller (`A1–A6`), Nang Cap Modal Admin/Seller & Don Dau Vet Thuong Hieu Cu (`B1–B4`, Migration `0067`) — 02/12/2026

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Commit ma nguon tren `origin/main`:** `bf2157e1d1c38876923f2304b2cac42153a9a0c6` (`60 files changed, 1994 insertions(+), 585 deletions(-)`)
- **Database D1 Production (`47webdanganh`):** Da ap dung & xac minh **Migration `0067`** (`schema_migrations total=67, has_0067=1`, tao bang `seller_momo_payment_sessions` + index `idx_smps_expires`).
- **Moi truong Production dang chay (`HTTP/1.1 200 OK` xac minh truc tiep):**
  - **Web Khach:** https://universal-mall-shop.pages.dev/ (deploy preview: https://7cd4079f.universal-mall-shop.pages.dev)
  - **Web Quan Tri:** https://admin-universal-mall.pages.dev/admin (deploy preview: https://22b52b8f.admin-universal-mall.pages.dev)
  - **API Thuong Hieu (`/api/brand`):** `"brandName": "Pine Universal Mall"`, `"telegramUrl": ""`, `"supportEmail": ""` (da loai bo fallback `webcodegame_vn` & `hotro@webcodegame.vn` cu).

---

## 1. Nguyen Nhan Goc Re (Root Cause)

1. **A1 — Tut phien Seller ve Buyer & Ket skeleton vo han tren `/seller`:**
   - `src/components/seller/SellerPortalApp.tsx` thoat som o nhanh `if (err?.name === 'AbortError') return;` khi het gio `10s`, bo sot viec dat `loading = false` nen giao dien ket skeleton vo han thay vi hien loi + nut Thu Lai.
   - Cookie `pine_auth_user` truoc day luu ca mang `orderHistory`/`transactions` vuot gioi han `4096 bytes`, dan toi trinh duyet bo qua ban ghi cookie moi khi doi tai khoan; dong thoi `refreshCurrentUserBalance()` khong co `sessionGeneration` nen request dang bay co the ghi de phien tai khoan moi.
2. **A2–A3 — Loi nguong `< 1.000d` MoMo, trung phien `gateway-init` & race IPN:**
   - `createMomoPaymentSession` truoc day tu nang so tien `< 1.000d` len `1.000d` thay vi fail-closed; giao dien gio hang cung chua khoa san nut MoMo khi tong nhom `< 1.000d`.
   - `gateway-init` chua co bang giu phien 15 phut (`seller_momo_payment_sessions`), va `processMomoIpnWebhook` kiem tra idempotency bang `SELECT` truoc khi tat toan thay vi chiem slot nguyen tu; dong thoi can phan biet don cho giao ma thu cong (`anyManualCode = true`) voi don trung thanh toan thuc su (`REFUND_REQUIRED`).
3. **A4–A6 & Dialog Native Admin/Seller:**
   - 4 panel cong thanh toan thieu `AbortSignal.timeout(15000)` va reload toan trang khi luu; modal Nap Ma Kho chua dem live so ma tach theo tung dong / dau phay; hop thoai Khoa/Mo Khoa o Admin & Seller con dung `window.prompt`/`window.confirm`.
4. **B1–B4 — Ton du thuong hieu cu (`CodeGame Shop` / `webcodegame`):**
   - Fallback `https://t.me/webcodegame_vn`, `hotro@webcodegame.vn`, email log noi bo `@webcodegame.vn` / `@codegame.shop`, domain `admin-code-game-shop` va cache Service Worker cu (`v11`) con sot rai rac trong code va JSON du phong.

---

## 2. Tong Hop Cac Tep Da Sua Theo Nhom (`60` files trong commit `bf2157e1d1c38876923f2304b2cac42153a9a0c6`)

### Nhom A1 — Session Atomicity, `/seller` Timeout & Dong Bo Da Tab
- `src/components/seller/SellerPortalApp.tsx`: Tach co `didTimeout` de ha `loading = false` khi het `10s`, hien thi `bootstrapError` + nut Thu Lai / Dang Nhap Lai, xoa cache shop neu `owner_member_id !== currentUserId`, fetch `cache: 'no-store'`.
- `src/services/dataService.ts`: Them `buildCompactCookieUser` (`< 1 KB`), co che `sessionGeneration`, va `AbortSignal.timeout(12000)` + race guard cho `refreshCurrentUserBalance()`.
- `src/services/authService.ts`: `saveSession()` xoa nguyen tu ca 3 tang (`localStorage`, `sessionStorage`, `cookie`) truoc khi ghi phien moi va phat `AUTH_UPDATED`; `logout()` phat `AUTH_LOGOUT`.
- `src/App.tsx`: Kiem tra `prev.session_token !== u.session_token` & `prev.email !== u.email`, phat `AUTH_UPDATED` o `<AuthModal>`, dong bo nhan su kien da tab.
- `src/components/seller/SellerCenterView.tsx`: Xoa cache `sellerData`/`products`/`orders` khi `currentUserId` doi; bo sung `fetchSellerInfoSilent` khi luu cau hinh tai cho.

### Nhom A2–A3 — MoMo Fail-Closed, Luy Dang 15 Phut, Atomic IPN & Hoan Tien 1-Click
- `functions/services/seller_momo_service.ts`: Fail-closed `< 1.000d` (`SellerGatewayConfigError('MOMO_MIN_AMOUNT', ..., 400)`), them `seller_momo_payment_sessions`, atomic claim `INSERT OR IGNORE ... VALUES (..., 'PROCESSING', ...)` theo `UNIQUE INDEX idx_smt_gateway_trans_id`, chi tinh phi/doanh so khi `settledCount > 0 || anyManualCode`, gan `DUPLICATE_PAYMENT` + `REFUND_REQUIRED` + `security_logs` (`system@pine-mall.internal`), them `refundMomoTransaction` goi MoMo v2 `/v2/gateway/api/refund`.
- `functions/services/seller_gateway_shared.ts`: Bao ve `if (parentOrderId && settledCount > 0)` truoc khi cong `gateway_fee_core`.
- `functions/api/seller-orders/multi/[id]/gateway-init.ts`: Tai su dung `pay_url` con han 15 phut (`reused: true`) tu `seller_momo_payment_sessions`.
- `functions/api/admin/seller-momo/index.ts`: Bo sung `POST /api/admin/seller-momo/transactions/:txId/refund` & `:txId/resolve` (quyen `SELLER_GATEWAYS_MANAGE`).
- `functions/services/d1_service.ts` & `scripts/verify-and-apply-d1-migrations.mjs`: Bo sung Migration **`0067_seller_momo_sessions_and_refund_v1`**.

### Nhom A4–A6 & Modal Song Ngu VI/EN
- `src/components/seller/SellerMomoPanel.tsx`, `src/components/seller/SellerSepayManager.tsx`, `src/admin/modules/AdminMomoGatewayPanel.tsx`, `src/admin/modules/SellerSepayGatewayModule.tsx`: Gan `AbortSignal.timeout(15000)`, man loi + nut Thu Lai, thay toan bo `window.prompt`/`window.confirm` sang modal dialog trong ung dung song ngu, bo sung badge `CAN HOAN TIEN` (`REFUND_REQUIRED`), nut `Hoan MoMo 1-Click` va `Danh dau da hoan`.
- `src/components/cart/CartDrawerModal.tsx`: Khoa nut MoMo khi tong nhom `< 1.000d` kem goi y `sellerMomo.momoMinAmountHint`, bo nhap nhay hop canh bao vang khi dang gui hoac chua xac dinh `momo_allowed`.
- `src/components/seller/SellerCenterView.tsx`: Them dem live *"He thong se nap N ma"* + danh sach chip xem truoc theo `/[\r\n,]+/` o modal Nap Ma Kho.
- `src/locales/vi.json` & `src/locales/en.json`: Bo sung day du cac khoa VI/EN doi xung cho `sellerMomo`, `adminSellerMomo`, `adminSellerSepay`.

### Nhom B1–B4 — Don Thuong Hieu Cu & Nang Cache PWA
- Go bo fallback `https://t.me/webcodegame_vn` va `hotro@webcodegame.vn` (an nut nhom Telegram cu ngoai UI khi chua co link Pine moi; khong ghi de du lieu that trong D1): `index.html`, `functions/_worker.ts`, `functions/services/brand_service.ts`, `src/utils/brandRuntime.ts`, `functions/services/telegram_service.ts`, `src/components/TelegramView.tsx`, `src/components/TelegramHomeBanner.tsx`, `src/components/mall/MallSupportModal.tsx`, `src/components/UserProfileModal.tsx`, `src/admin/modules/ContentCMSModule.tsx`, `src/admin/services/adminDataService.ts`, `functions/data/compact_canonical_state.json`, `functions/data/canonical_backup_state.json`, `src/data/canonical_backup_state.json`.
- Chuyen email he thong/log sang `@pine-mall.internal` / `@member.pine-mall.internal`: `functions/services/d1_service.ts`, `src/services/dataService.ts`, `functions/api/webhooks/sepay.ts`, `functions/api/admin/orders/[id]/refund.ts`, `functions/api/admin/sepay-credit.ts`, `src/components/SubmitCodeModal.tsx`.
- Xoa nhanh domain `admin-code-game-shop` / `admin-test-code-game-shop`: `src/App.tsx`, `src/admin/AdminApp.tsx`.
- Nang PWA Service Worker cache `public/sw.js` len `pine-mall-pwa-v12` (va cap nhat test lien quan `scripts/tests/test_seller_portal_standalone.ts`).

---

## 3. Kiem Thu Da Chay & Bang Chung Thuc Te

| Hang muc kiem tra | Tep Log / Bang chung | Ket qua ghi nhan |
| :--- | :--- | :--- |
| Unit/Integration MoMo & Migration `0067` | `docs/momo_p1_test.log` | **`42/42 checks passed`** (exit `0`) |
| Toan bo Test Suite (`17` suites) | `docs/test_full_check.log` | **Exit `0`** (`ALL E2E WRANGLER TRUST & MIGRATION CHECKS PASSED`) |
| Kiem tra Da ngon ngu (`48` files UI) | `docs/i18n_full_check.log` | **`48/48` PASS**, `0` chuoi tieng Viet ghi cung |
| Quet Bao Mat Rule 10 | `docs/rule10_scan.log` | **`TOTAL_VIOLATIONS=0`** |
| Build & Lean Guard Budget | `docs/build_success.log`, `docs/lean_guard_check_success.log` | **`9 PASS, 0 WARNINGS, 0 FAILURES`** (`AdminApp 570.58 KB`, `dist/_worker.js 7.60 MB`, `dist/ 70.32 MB`) |
| TypeScript Baseline (`npx tsc --noEmit`) | `docs/tsc_full_check.log` | Tong `1.641` loi baseline (giam tu `1.646`; `0` loi moi o cac file da sua) |
| Remote D1 Migration `0067` | `docs/d1_migration_verify.log` | `schema_migrations total=67, has_0067=1`, `seller_momo_payment_sessions=true` |
| Deploy Cloudflare Pages | `docs/deploy_all.log` | Thanh cong 2 project (`universal-mall-shop` & `admin-universal-mall`), HTTP `200 OK` |

### Bang Chung Trinh Duyet That (Chromium `1366×768`, `http://127.0.0.1:8797`, `overflowPx=0`, `consoleErrors=0`)
- **Log may tong hop:** `docs/visual_evidence/momo_fixes_and_brand_cleanup/antigravity_visual_check.log`
- **7 anh WebP luu tru trong repo:**
  1. `docs/visual_evidence/momo_fixes_and_brand_cleanup/01_a1_seller_sepay_after_switch.webp` (`59.54 KB`) — Chuyen tu Buyer -> Logout -> Seller -> `/seller#/sepay` giu nguyen phien Seller.
  2. `docs/visual_evidence/momo_fixes_and_brand_cleanup/02_a4_seller_momo_inplace_save.webp` (`45.21 KB`) — Luu cau hinh MoMo tai cho (`HTTP 200`).
  3. `docs/visual_evidence/momo_fixes_and_brand_cleanup/03_a6_paste_3_codes_preview.webp` (`11.85 KB`) — Dan 3 dong hien *"He thong se nap 3 ma"* + chip xem truoc.
  4. `docs/visual_evidence/momo_fixes_and_brand_cleanup/04_a5_cart_200_core_disabled.webp` (`36.23 KB`) — Don `200d` khoa nut MoMo + goi y `< 1.000d`.
  5. `docs/visual_evidence/momo_fixes_and_brand_cleanup/05_a5_cart_1000_momo_payurl_ready.webp` (`38.82 KB`) — Don `1.000d` tao `payUrl` Sandbox that `test-payment.momo.vn`, `reused=true` va IPN giao ma `PASTE-LINE-02` trong `0s`.
  6. `docs/visual_evidence/momo_fixes_and_brand_cleanup/06_admin_momo_lock_modal_and_refund.webp` (`29.44 KB`) — Modal khoa trong ung dung + badge `CAN HOAN TIEN` + nut `Hoan MoMo 1-Click`.
  7. `docs/visual_evidence/momo_fixes_and_brand_cleanup/07_en_seller_momo_bilingual.webp` (`17.32 KB`) — Giao dien `/en/seller#/sepay` khong ro ri chuoi tieng Viet.

---

## 4. Khoi Phuc An Toan & Diem Cho Cau Hinh Tu Chu San

- **Lenh khoi phuc code khi can (khong xoa du lieu):**
  ```bash
  git revert bf2157e1d1c38876923f2304b2cac42153a9a0c6
  ```
  *(Migration `0067` chi tao moi bang `seller_momo_payment_sessions` nen tuong thich nguoc an toan).*
- **Gioi han & hang muc cho thong tin chinh thuc cua ban:**
  - Kenh **Telegram** va **Email ho tro** fallback mac dinh dang de trong (`""`) nham giu nguyen du lieu live trong D1 va khong tro ve kenh `webcodegame` cu; `EMAIL_FROM` du phong o handler gui mail giu nguyen cho domain gui mail da xac thuc cua Pine.
  - Tinh nang hoan tien MoMo `POST /v2/gateway/api/refund` da kiem chung voi Sandbox & mock unit test; tren production that can tai khoan MoMo Merchant Business co quyen Refund API hoat dong.
