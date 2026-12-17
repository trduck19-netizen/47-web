# Bao Cao Dot Phat Hanh: Va Loi A1 Hai Chieu, Don Nhanh Cu `App.tsx`, Modal SePay, Hoan MoMo 1-Click Cho Chu Shop & Clean Build (`02/12/2026`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Commit phat hanh ma nguon**: `30de583` (`X-Build-Id: 30de583`, `X-Version: 1.0.0-30de583`)  
> **Web Khach & Seller Portal**: https://universal-mall-shop.pages.dev (Preview deployment: https://0d17e8d5.universal-mall-shop.pages.dev — HTTP `200 OK`, `X-Build-Id: 30de583`)  
> **Web Quan Tri (Admin Portal)**: https://admin-universal-mall.pages.dev (Preview deployment: https://d3425123.admin-universal-mall.pages.dev — HTTP `200 OK`, `X-Build-Id: 30de583`)  
> **CSDL D1 Production (`47webdanganh`)**: Da xac minh qua Cloudflare MCP (`v3-prod`, APAC/HKG): `67` migrations da ap dung day du (`seller_momo_config`, `seller_momo_payment_sessions`, `seller_momo_transactions` 15 cot).

---

## 1. Tom Tat Nguyen Nhan Goc Re & Thay Doi Da Ap Dung

### 1.1. A1 — Chuyen Doi Tai Khoan Buyer ↔ Seller Nguyen Tu & Loai Bo Timeout `/seller`
- **Nguyen nhan goc re**:
  1. `persistUserMultiTier()` trong [dataService.ts](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/services/dataService.ts) boc ca 3 tang `localStorage`, `sessionStorage` va `document.cookie` trong cung mot khoi `try/catch`, dong thoi ghi trung ban sao `pine_persistent_account`. Khi `localStorage` bao `QuotaExceededError`, phan ghi `sessionStorage`/`cookie` phia sau bi bo qua, khien khi F5 trinh duyet phuc hoi nham tai khoan cu.
  2. `getCurrentUser()` tu y goi lai `persistUserMultiTier()` moi lan doc, va luong dong bo nen `syncWithCloudflareKV()` / `refreshCurrentUserBalance()` chay ngay ca tren tuyen `/seller` / `/en/seller`, gay tranh chap ket noi va loi timeout khi tai Seller Portal.
  3. Cache gan theo tai khoan (`pine_orders`, `pine_claimed_giveaways`, `pine_admin_*`, `pine_my_mission_rewards_v1`) khong duoc lam sach khi dang xuat hoac doi phien.
- **Giai phap & Tep da sua**:
  - [dataService.ts](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/services/dataService.ts): Tach `try/catch` doc lap cho tung tang luu tru, bo ghi trung `pine_persistent_account`, tu don cache nang khong thiet yeu khi `QuotaExceededError`; bo sung `expireAuthCookies()`, `bumpSessionGeneration()`, xoa cache theo tai khoan trong `clearUserMultiTier()`, bo goi `persistUserMultiTier()` trong `getCurrentUser()`, va bo qua dong bo Mall tren tuyen Seller Portal.
  - [authService.ts](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/services/authService.ts): `saveSession()` goi `clearUserMultiTier({ keepExplicitLogout: false })` truoc khi luu token va thong tin tai khoan moi.
  - [App.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/App.tsx): Dong bo su kien `AUTH_LOGOUT` / `AUTH_UPDATED`, nang cap ham `syncUser` doi chieu `email`/`displayName`/`session_token` va bo qua tuyen `/seller`; xoa su kien phat trung trong `<AuthModal onSuccess>`.
  - [UserProfileModal.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/UserProfileModal.tsx): Rang buoc `freshUser.id === expectedUserId` trong callback lam moi so du.
  - [SellerPortalApp.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/seller/SellerPortalApp.tsx) & [SellerCenterView.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/seller/SellerCenterView.tsx): Tang timeout bootstrap tu `10000ms` len `15000ms` va gan `AbortSignal.timeout(15000)` + `cache: 'no-store'` cho 7 truy van du lieu Seller.

### 1.2. Don Sach 4 Nhanh Thuong Hieu Cu (`App.tsx`) & 4 Hop Thoai Native SePay (`SellerSepayManager.tsx`)
- [App.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/App.tsx): Xoa triet de kiem tra slug cu `admin-code-game-shop` / `admin-test-code-game-shop`, bo loc `'WEB CODE GAME'` / `'WEB CODE'`, va bien `isLegacyCodeGamePopup`.
- [SellerSepayManager.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/seller/SellerSepayManager.tsx): Thay toan bo 4 hop thoai trinh duyet `window.confirm` / `window.prompt` (xoay khoa Webhook, go token API, thanh toan cong no 1-click, danh dau ngoai le da xu ly) bang modal `<form role="dialog">` trong ung dung song ngu VI/EN ([vi.json](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/locales/vi.json), [en.json](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/locales/en.json)) kem `AbortSignal.timeout(15000)`.

### 1.3. Badge `CAN HOAN TIEN` & Nut Hoan MoMo 1-Click Cho Chu Gian Hang (`OWNER`)
- [functions/api/seller/momo/transactions.ts](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller/momo/transactions.ts) & [functions/_worker.ts](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/_worker.ts): Them API `POST /api/seller/momo/transactions/:txId/refund` (`handleRefundSellerMomoTx`, chi cho phep `OWNER` tren dung giao dich ngoai le thuoc shop), goi API MoMo `/v2/gateway/api/refund`, cap nhat `status = 'REFUNDED'`, `exception_code = 'REFUNDED_BY_SELLER'` va ghi log `SELLER_MOMO_TRANSACTION_REFUNDED`; bo sung `'REFUNDED'` vao bo loc `success`.
- [SellerMomoPanel.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/seller/SellerMomoPanel.tsx): Hien thi badge `CAN HOAN TIEN` / `REFUND REQUIRED`, nut `Hoan MoMo 1-Click` / `1-Click MoMo Refund`, va modal xac nhan 2 che do (`refund` | `resolve`).

### 1.4. Ep Clean Build Truoc Deploy (`--require-clean`) & Sua CSP `worker-src 'self' blob:`
- [scripts/build.cjs](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/build.cjs) & [package.json](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/package.json): Bo sung co `--require-clean` / `STRICT_CLEAN_BUILD=1` va tich hop `-- --require-clean` vao `deploy`, `deploy:admin`, `deploy:all` de khoa `X-Build-Id` dung voi commit sach.
- [public/_headers](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/public/_headers): Them `worker-src 'self' blob:` vao `Content-Security-Policy` de `canvas-confetti` chay muot khong phat sinh loi CSP console tren Chromium.

---

## 2. Ket Qua Kiem Thu Tu Dong & Dong Goi (Trich Xuat Tu Log Tho)

| Hang muc kiem tra | Ket qua thuc te | Bang chung log |
|---|---|---|
| MoMo Phase 1 & A1–A6 Suite (`npm run test:momo-p1`) | **`47/47 checks passed`** (exit `0`) | [docs/momo_p1_test.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/momo_p1_test.log) |
| Full Suite (`npm test` — toan bo 17 suite ke ca Messaging `14/14` & Trust/Holiday) | **Exit `0`** | [docs/test_full_check.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/test_full_check.log) |
| Quet chuoi I18N (`npm run check:i18n`) | **`48/48` file PASS, 0 chuoi cung** | [docs/i18n_full_check.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/i18n_full_check.log) |
| Quet bao mat bi mat (`npm run check:rule10`) | **`TOTAL_VIOLATIONS=0`** | [docs/rule10_scan.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/rule10_scan.log) |
| Build & Lean Guard (`npm run build` + `npm run check:lean`) | **`9 PASS, 0 WARNINGS, 0 FAILURES`** (`AdminApp 570.58 KB`, `dist/_worker.js 7.61 MB`, `dist/ 70.33 MB`) | [docs/build_success.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/build_success.log) / [docs/lean_guard_check_success.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/lean_guard_check_success.log) |
| Kiem tra kieu (`npx tsc --noEmit`) | `TOTAL_TS_ERRORS=1640` baseline (`SellerPortalApp.tsx=0`, `SellerSepayManager.tsx=0`, `SellerMomoPanel.tsx=0`, `transactions.ts=0`) | [docs/tsc_full_check.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/tsc_full_check.log) |
| Xac minh D1 Production & Deploy 2 Pages | D1 `schema_migrations = 67` (Cloudflare MCP); 2 du an Pages deploy sach tu `30de583` | [docs/d1_migration_verify.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/d1_migration_verify.log) / [docs/deploy_all.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/deploy_all.log) |

---

## 3. Kiem Chung Chromium Thuc (`1366×768`) & MoMo Sandbox 1.000d + IPN 0 Giay

Thuc thi tren Wrangler cuc bo co lap `http://127.0.0.1:8798` (`overflowPx=0`, `consoleErrors=0`, `brokenImages=0`, `nativeDialogTriggered=false`), luu toan bo **8 anh WebP (12 KB – 57.71 KB)** va nhat ky tai [antigravity_visual_check.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_and_seller_refund_02_12/antigravity_visual_check.log):

1. **A1 hai chieu + Reload**: Buyer -> Dang xuat -> Seller (`MoMo Test Seller 02`, `WCG-213886UA`) -> Reload giu dung Seller ([01_a1_seller_after_switch_reload.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_and_seller_refund_02_12/01_a1_seller_after_switch_reload.webp)); chieu nguoc Seller -> Dang xuat -> Buyer (`MoMo Test Buyer 02`) -> Reload giu dung Buyer ([08_a1_buyer_reverse_switch_reload.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_and_seller_refund_02_12/08_a1_buyer_reverse_switch_reload.webp)).
2. **Modal SePay trong ung dung**: Bam `Xoay khoa moi` mo modal `Xac Nhan Xoay Khoa Webhook SePay` (`nativeDialogTriggered: false`) ([02_sepay_rotate_key_modal.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_and_seller_refund_02_12/02_sepay_rotate_key_modal.webp)).
3. **Seller MoMo `CAN HOAN TIEN` & Hoan MoMo 1-Click**: Giao dich `90011223344` (`ORD-DUP-VIS-01`) hien thi badge `CAN HOAN TIEN` va mo modal `Hoan Tien MoMo Business 1-Click` ([03_seller_momo_refund_required_badge.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_and_seller_refund_02_12/03_seller_momo_refund_required_badge.webp), [04_seller_momo_1click_refund_modal.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_and_seller_refund_02_12/04_seller_momo_1click_refund_modal.webp)). Endpoint hoan tien da goi MoMo Sandbox API v2 va xu ly phan hoi cau truc an toan (giao dich gia lap `90011223344` tra HTTP `502` `result_code: 43`).
4. **A6 Dan 3 ma nhieu dong**: Modal nap kho hien thi dung *"He thong se nap 3 ma"* + 3 chip xem truoc va nap `201 Created` ([05_a6_codes_paste_preview.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_and_seller_refund_02_12/05_a6_codes_paste_preview.webp)).
5. **Song ngu `/en/seller#/sepay`**: `REFUND REQUIRED` / `1-Click MoMo Refund` hien thi dung tieng Anh voi `overflowPx: 0` ([07_en_seller_momo_bilingual.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_and_seller_refund_02_12/07_en_seller_momo_bilingual.webp)). *Ghi chu pham vi*: 4 nhan so tien dinh dang so giu ky hieu don vi `d`.
6. **Checkout 1.000d MoMo Sandbox & IPN 0 giay**: Tai modal `Mua Ngay` cua `MoMo 1K Pass` sinh lien ket `https://test-payment.momo.vn/v2/gateway/pay?...` cho nhom `SHP-QR-598350-DF0B9D` ([06_buyer_1k_momo_sandbox_ready.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_and_seller_refund_02_12/06_buyer_1k_momo_sandbox_ready.webp)); gui IPN ky HMAC-SHA256 hop le tra HTTP `200 OK` (`status: "COMPLETED"`, `gateway_fee_vnd: 15`), don `sord_1796199598350_0_ev2f` tat toan `PAID` va giao tuc thi ma `MOMO-SANDBOX-001` cho nguoi mua.

---

## 4. Khoi Phuc An Toan (Rollback)
- Khoi phuc ma nguon ung dung ve trang thai truoc dot: `git revert 30de583` (khong dung `git reset --hard`).
- Ban phat hanh khong thay doi DDL CSDL D1 (van su dung 67 migrations hien hanh).
