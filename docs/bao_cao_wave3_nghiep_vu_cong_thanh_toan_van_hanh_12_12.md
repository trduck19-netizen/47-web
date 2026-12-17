# Bao Cao Dot 3 (`Wave 3`): Cung Hoa Cong Thanh Toan Truc Tiep, Thu Phi Ngay, Van Don, NCC Ngoai, Dau Gia & Xac Thuc `BL-21` → `BL-27` (12/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Commit ma nguon & Bo Test `#74` Wave 3:** `9d28838` (`fix(business-logic): Wave 3 P1 gateways, billing, shipping, suppliers, auctions & auth (BL-21..BL-27, Suite #74)`)  
> **Thay doi Schema D1:** `0` migration D1 moi (giu nguyen `schema_migrations = 88/88` da dong bo tu Wave 1 `8277ded`)  
> **Mien live da trien khai:** [universal-mall-shop.pages.dev](https://universal-mall-shop.pages.dev) (`ea023579`, `X-Build-Id: 9d28838`), [admin-universal-mall.pages.dev](https://admin-universal-mall.pages.dev) (`2739f98f`, `X-Build-Id: 9d28838`)  
> **Pham vi du lieu & vung cam:** `0` chinh sua `apps/scamer/**` / `cart_service.ts` / `key_system_master`, giu nguyen `Pine Game Store` (`sel_1796908804351_w5l85`, `status = 'ACTIVE'`), giu nguyen `GEMINI.md` unstaged ngoai commit.

---

## 1. Nguyen Nhan Goc Re & Nhom Loi Da Xu Ly (`BL-21` → `BL-27`)

1. **`BL-21` (Cong Direct MoMo & SePay — Bat Dem `db.batch()`, Trang Thai `PAYING_CORE` & CAS Hoan Tien MoMo):**
   - `settleDirectGatewayOrders()` trong `seller_gateway_shared.ts` chua co rao `db.batch()` kiem `seller_orders.status = 'PENDING_PAYMENT'` + `seller_codes.status = 'RESERVED'` va ghi `HOLD` NCC tach khoi dieu kien khop don; xu ly bat dong bo co nguy co giao trung hoac ghi so cai lech khi don chuyen trang thai song song.
   - `seller_momo_service.ts` & `seller_sepay_service.ts` can ghi nhan giao dich truoc khi thoat `PAYING_CORE` (giu dau vet doi soat hoan tien khi webhook/tx den tre), con `seller/momo/transactions.ts` & `admin/seller-momo/index.ts` can khoa CAS trang thai `'REFUNDING'` kem ma bat bien `refund_request_id` (cot tu Migration `0088`) truoc khi goi API hoan MoMo ngoai de chong ban dup.
2. **`BL-22` (Thu Phi Ngay `billing_service.ts` — Moc Ky Don Dieu, Mo Lai Sau Cat & Ngoai Le Doi Soat):**
   - Khi tra nguoc thu tu ky cu hoac mo lai goi `POSTPAID_DAILY` sau cat, tinh moc ky tiep theo dua tren `next_due_at` hoac day `current_period_end` ve tuong lai gay lap ky hoac bo trong 1 ngay khong thu phi; `tryVerifyCycleViaSellerApiToken()` dung `INSERT OR REPLACE` lam ghi de ngoai le `RESOLVED_REFUNDED_BANK`; Admin bat `ACTIVE` tu `PAUSED`/`SUSPENDED` chua dong/mien ky qua han cu.
   - Da co dinh `pStart = MAX(period_end)`, dat `current_period_end = nowIso` khi mo lai `POSTPAID_DAILY` sau cat, bo qua `sepay_tx_id` da ghi & doi sang `INSERT OR IGNORE`, dong thoi mien ky qua han cu khi Admin kich hoat lai `ACTIVE`.
3. **`BL-23` (Chinh So Du Admin `adjust-balance.ts` & Chan Tranh Chap De Don Da Hoan Tat):**
   - `POST /api/admin/members/adjust-balance` truoc day cap nhat so du bang gia tri JS tuyet doi (`SET balance = ?`) va ghi `idempotencyKey` ngoai giao dich chinh (rui ro cong/tru lap hoac am vi khi goi dong thoi). Da chuyen sang cap nhat tuong doi `SET balance = balance + ?` (hoac `balance - ? WHERE balance >= ?`) cung ghi nhan `security_logs.id` theo `idempotencyKey` trong **1 `db.batch()`**.
   - `POST /api/seller-orders/:id/dispute` va `POST /api/seller-orders/:id/report` bo sung rao trang thai chi nhan don `IN ('PAID','PROCESSING','SHIPPING','DELIVERED')` va `released_at IS NULL`, chan mo tranh chap/bao loi len don da `COMPLETED`/`REFUNDED`.
4. **`BL-24` (Van Don Vat Ly — Quyen NCC Affiliate, Trang Thai Cuoi `RETURNED` & Khoa Chong Trung `POST /api/shipping`):**
   - `checkOrderAccess()` trong `order_shipping_service.ts` bo sung quyen cho `supplierSellerId` tren don dropship affiliate; webhook van don khoa `RETURNED` la trang thai cuoi khong the bi su kien tre `DELIVERED` ghi de (`downgrade_prevented`); `PATCH /api/shipping/:id` dong bo du `CANCELLED`/`RETURNED` voi don hang; `POST /api/shipping` ap khoa `SHIP_CREATE_OP_PREFIX` chong tao trung kien dong thoi trong khi van cho phep cap lai van don thay the sau khi van don cu da `CANCELLED`/`RETURNED`.
5. **`BL-25` (Nha Cung Cap Ngoai — Chan SSRF Redirect, Khoa Retry `DELIVERED` & Sua Lech Cot `refundSupplierOrder`):**
   - Ca 4 diem `fetch` ngoai trong `supplier_connector_service.ts` & `admin/suppliers/[id].ts` chuyen sang `validateOutboundHttpsUrlWithDns` + `redirect: 'manual'` (tu choi `3xx` redirect chong SSRF); chan retry webhook khi `delivery_status === 'DELIVERED'`; bo sung `'REFUNDED_SUPPLIER_ERROR'` vao bo loai tru giai ngan `escrow_service.ts` (`getEligibleOrders` & `releaseSellerOrderAtomic`).
   - Thong qua Suite `#74` chay tren `schema/d1_prod_schema.sql`, phat hien them loi thuc te trong `refundSupplierOrder()`: truoc day truy van cot khong ton tai `seller_orders.seller_receive_core` (bi `.catch(() => null)` nuot lang tren D1 that) va ghi `+heldCore` thay vi `-heldCore` vao `seller_ledger` `'REFUND'`. Da sua truy van dung `price_core, fee_core, payment_method, payment_channel` khong nuot loi schema va ghi `-sellerPendingReversal.heldCore`.
6. **`BL-26` (Dau Gia Slot Tai Tro `sponsored_slots_service.ts`):**
   - Gan `memberId` vao khoa `Idempotency-Key` chong ro ri gia thau kin giua cac nha ban; siet kiem tra ngay dau gia `auctionDate >= tomorrowVn` & gio chot + rao `AND status != 'COMPLETED'` tren settlement; kiem tra explicit `ZONE_MISMATCH` o nhanh `Case A` nang gia va doc dung `existing.zone_id`; chuan hoa `.toLowerCase()` cho `target_industry_id`; khoa `adminReviewCampaign` chi xu ly don `PENDING_REVIEW + SCHEDULED` con du `max_slots`, va loc bo domain dang bi `BLOCKED` trong `getActiveSponsoredSlots()`.
7. **`BL-27` (Xac Thuc OTP, `key_system_master`, User AI Key `wcg_ai_usr_*`, Google Step-Up & Thu Hoi Phien Khi Ban):**
   - `reset-password.ts` & `verify-email.ts`: gan rate limit IP/tai khoan, tang `otp_attempts` nguyen tu trong DB, va thu hoi `user_ai_api_keys` khi dat lai mat khau.
   - `auth_service.ts`, `login.ts` & `upload-icon.ts`: go duong tat tu nang quyen `key_system_master` khoi `authenticateAdmin()`, chon du cot `expires_at` o `upload-icon.ts`, va them helper `hasLocalPassword(hash)` bo qua sentinel `oauth_google_disabled_*` de khong khoa nham tai khoan Google OAuth tren nhanh Step-Up.
   - `user_ai_api_service.ts`, `user/ai-keys/*`, `seller/{sepay,momo}/transactions.ts`: khoa `wcg_ai_usr_*` khoi `/seller/webhooks` & thao tac ghi `/seller/telegram-bot`, va gan `enforceUserApiPaymentGuard` tren luong xu ly giao dich SePay/MoMo cua User AI Key.
   - `register.ts` & `admin/members/[id].ts`: thay `Math.random()` bang `crypto.randomUUID()`, bat dung do `idx_members_username_lower_unique`, va cap nhat `session_revoked_at` thu hoi JWT ngay khi khoa thanh vien qua `PUT /api/admin/members/:id`.

---

## 2. Danh Sach Tep Da Thay Doi (`9d28838`, `34` tep)

- **Backend Services & Edge APIs (`29` tep):**
  - [`functions/services/auth_service.ts`](functions/services/auth_service.ts), [`functions/services/billing_service.ts`](functions/services/billing_service.ts), [`functions/services/escrow_service.ts`](functions/services/escrow_service.ts), [`functions/services/marketplace_service.ts`](functions/services/marketplace_service.ts), [`functions/services/order_shipping_service.ts`](functions/services/order_shipping_service.ts), [`functions/services/seller_gateway_shared.ts`](functions/services/seller_gateway_shared.ts), [`functions/services/seller_momo_service.ts`](functions/services/seller_momo_service.ts), [`functions/services/seller_sepay_service.ts`](functions/services/seller_sepay_service.ts), [`functions/services/sponsored_slots_service.ts`](functions/services/sponsored_slots_service.ts), [`functions/services/supplier_connector_service.ts`](functions/services/supplier_connector_service.ts), [`functions/services/user_ai_api_service.ts`](functions/services/user_ai_api_service.ts)
  - [`functions/api/admin/members/[id].ts`](functions/api/admin/members/[id].ts), [`functions/api/admin/members/adjust-balance.ts`](functions/api/admin/members/adjust-balance.ts), [`functions/api/admin/seller-momo/index.ts`](functions/api/admin/seller-momo/index.ts), [`functions/api/admin/suppliers/[id].ts`](functions/api/admin/suppliers/[id].ts)
  - [`functions/api/auth/login.ts`](functions/api/auth/login.ts), [`functions/api/auth/register.ts`](functions/api/auth/register.ts), [`functions/api/auth/reset-password.ts`](functions/api/auth/reset-password.ts), [`functions/api/auth/verify-email.ts`](functions/api/auth/verify-email.ts), [`functions/api/games/upload-icon.ts`](functions/api/games/upload-icon.ts)
  - [`functions/api/seller-orders/[id]/dispute.ts`](functions/api/seller-orders/[id]/dispute.ts), [`functions/api/seller-orders/[id]/report.ts`](functions/api/seller-orders/[id]/report.ts), [`functions/api/seller/momo/transactions.ts`](functions/api/seller/momo/transactions.ts), [`functions/api/seller/sepay/transactions.ts`](functions/api/seller/sepay/transactions.ts)
  - [`functions/api/shipping/[id].ts`](functions/api/shipping/[id].ts), [`functions/api/shipping/index.ts`](functions/api/shipping/index.ts), [`functions/api/user/ai-keys/[id].ts`](functions/api/user/ai-keys/[id].ts), [`functions/api/user/ai-keys/index.ts`](functions/api/user/ai-keys/index.ts), [`functions/api/webhooks/shipping/[carrier].ts`](functions/api/webhooks/shipping/[carrier].ts)
- **Kiem Thu & Cau Hinh (`5` tep):**
  - [`package.json`](package.json) (dang ky `test:wave3-business-logic`)
  - [`scripts/tests/test_business_logic_wave3_gateways_ops.ts`](scripts/tests/test_business_logic_wave3_gateways_ops.ts) (**Suite `#74`**, `7/7` checks tren `schema/d1_prod_schema.sql` + Migration `0088`)
  - [`scripts/tests/test_post_audit_3aa639a_hardening.ts`](scripts/tests/test_post_audit_3aa639a_hardening.ts), [`scripts/tests/test_seller_momo_phase1.ts`](scripts/tests/test_seller_momo_phase1.ts), [`scripts/tests/test_seller_portal_standalone.ts`](scripts/tests/test_seller_portal_standalone.ts) (cap nhat fixture/khang dinh dong bo hop dong Wave 3)

---

## 3. Kiem Chung Truoc Phat Hanh (`10-Gate Clean-Worktree` Tren `9d28838`)

Nguon trich xuat tu dong: [`docs/release_metrics_9d28838.json`](docs/release_metrics_9d28838.json), [`docs/release_verification_summary.json`](docs/release_verification_summary.json).

- **10/10 cong Clean-Worktree (`DIRTY_FILES=0`, `0` skipped):**
  - `tscPass1` (`tsconfig.homepage.json`): `exitCode = 0`.
  - `tscPass2` (`tsconfig.json`, [`docs/tsc_ratchet_9d28838.log`](docs/tsc_ratchet_9d28838.log)): **`1,551`** loi (`<= 1,551` tran hien hanh, `delta = -50` vs `1,601`, `diffBaseSha = "b4b1a49"`, `checkedChangedTsFiles = 33`, `perFileDiffZeroPassed = true`, `0` hoi quy tung file, `canRatchetDown = false`).
  - `npm test`: **`74/74` bo test PASS** (`412` `✅` + `22` `✓` = `434` pass markers, `0` failed), gom **Suite `#74`** (`7/7` checks PASS cho `BL-21`..`BL-27`).
  - `check:rule10 = 0`, `check:i18n = 0` (`89/89` tep), `check:locale-parity = 0` (`5,900` khoa la tren `["vi","en","zh","lo","th","ru"]`), `cartRiskBrowser = PASS`, `check:report-integrity = 0`.
  - `check:lean`: `index-Bbh2J1To.js = 163,913 B (160.07 KiB)`, `AdminApp-DJC8dxwu.js = 263,309 B (257.14 KiB < 600 KiB, du 351,091 B / 342.86 KiB)`, `_worker.js = 8,534,310 B (8.14 MiB <= 10 MiB)`, `dist/ = 2,595 files (78,326,330 B / 74.7 MiB)`, **`leanMatchesDeployExact = true`**.
  - `utf8LogGuard`: `UTF8_LOG_GUARD_EXIT=0` (`checked=215, failed=0` o cong sach worktree, `checked=217, failed=0` luc deploy, va [`docs/log_hygiene_9d28838.log`](docs/log_hygiene_9d28838.log) ghi nhan `checked=223, failed=0`, `hygieneChecked=21`).

---

## 4. Ket Qua Trien Khai, Probes Live & Kiem Tra Trinh Duyet (`9d28838`)

1. **Deploy Build-Once Clean Worktree ([`docs/deploy_all_9d28838.log`](docs/deploy_all_9d28838.log)):**
   - Do tep `GEMINI.md` giu unstaged rieng o worktree chinh, trien khai chay `deploy-all.mjs --use-verified-dist dist` trong detached clean worktree cua `9d28838` (`DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true` `2,595/2,595`, `digest=ac1ba271485a56494e48a89013436ca7e60eb7eaa32e8e937576c5537d2c3106`, `D1_MIGRATE_VERIFY_EXIT=0` voi `88/88` migration, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`): Shop `ea023579` (`0` file tinh tai them, cap nhat Worker), Admin `2739f98f` (`0` file tinh tai them, cap nhat Worker), `DEPLOY_ALL_EXIT=0`.
2. **Hau kiem Live HTTP, Bao mat & D1 Remote ([`docs/verify_pages_release_9d28838.log`](docs/verify_pages_release_9d28838.log), [`docs/verify_policy_links_9d28838.log`](docs/verify_policy_links_9d28838.log), [`docs/live_security_probes_9d28838.log`](docs/live_security_probes_9d28838.log), [`docs/wave3_live_probes_9d28838.log`](docs/wave3_live_probes_9d28838.log)):**
   - `PRODUCTION_VERIFY_EXIT=0`: `X-Build-Id=9d28838` ca 2 mien (`shop_d1_ms: 0–11 ms`, `admin_d1_ms: 0–9 ms`).
   - `verify:policy-links`: `36/36 routes HTTP 200 OK | Failures: 0`, `/sitemap.xml` `14/14`, `/api/brand` `200`, Anti-Fake MOIT `PASS`.
   - `run-live-security-probes.mjs 9d28838`: `PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`.
   - Wave 3 live probes & D1 check (`WAVE3_LIVE_PROBES_EXIT=0`): `GET /api/health` Shop & Admin = `200`, `POST /api/admin/members/adjust-balance` (unauth) = `401`, `POST /api/shipping` (unauth) = `401`, `POST /api/seller/momo/transactions/probe_unauth/refund` (unauth) = `401`, `POST /api/auth/reset-password` (thieu username/email) = `400`, `GET /api/sponsored/active` = `200`, `Pine Game Store` (`sel_1796908804351_w5l85`) = `ACTIVE`.
3. **Kiem chung Trinh Duyet Live (phuong an du phong Headless Chrome CDP theo `GEMINI.md` Muc 1, [`docs/browser_qa_wave3_9d28838.log`](docs/browser_qa_wave3_9d28838.log)):**
   - *Ghi chu cong cu:* Phien hien tai chua ket noi MCP server `chrome-devtools` nen su dung Headless Chrome CDP (`chrome.exe`) tren `https://universal-mall-shop.pages.dev/` va `/en/` o Desktop `1366×768` (+ tai lai `F5`) & Mobile `390×844`: `4/4 PASS` (`WAVE3_CDP_CHECK_EXIT=0`, `lang=vi`/`en`, `overflowPx=0`, `imgs=12, broken=0`, `consoleErrors=0`, `badResponses=0`).

---

## 5. Commit ID

- **Commit code & Suite `#74` Wave 3:** `9d28838` (`fix(business-logic): Wave 3 P1 gateways, billing, shipping, suppliers, auctions & auth (BL-21..BL-27, Suite #74)`)

---

## 6. Lenh Khoi Phuc (`Rollback`)

```powershell
# Luu y: Wave 3 khong them migration D1 moi (88/88 giu nguyen). Hoan tac bang:
git revert 9d28838
cmd /c "set CLOUDFLARE_API_TOKEN=&& npm run build && node scripts/deploy-all.mjs"
```
