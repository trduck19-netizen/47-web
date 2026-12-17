# Bao Cao Dot 2 (`Wave 2`): Cung Hoa Hop Dong Thanh Toan, Cron, Schema Drift, Scam Risk & Affiliate Lien Shop `BL-13` → `BL-20` (12/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Commit ma nguon & Bo Test `#73` Wave 2:** `b4b1a49` (`fix(business-logic): Wave 2 P0/P1 contracts, cron & schema drift (BL-13..BL-20, Suite #73)`)  
> **Thay doi Schema D1:** `0` migration D1 moi (giu nguyen `schema_migrations = 88/88` da dong bo tu Wave 1 `8277ded`)  
> **Mien live da trien khai:** [universal-mall-shop.pages.dev](https://universal-mall-shop.pages.dev) (`246645df`, `X-Build-Id: b4b1a49`), [admin-universal-mall.pages.dev](https://admin-universal-mall.pages.dev) (`873ab490`, `X-Build-Id: b4b1a49`)  
> **Pham vi du lieu & vung cam:** `0` chinh sua `apps/scamer/**` / `cart_service.ts` / `key_system_master`, giu nguyen `Pine Game Store` (`sel_1796908804351_w5l85`, `status = 'ACTIVE'`), giu nguyen `GEMINI.md` unstaged ngoai commit.

---

## 1. Nguyen Nhan Goc Re & Nhom Loi Da Xu Ly (`BL-13` → `BL-20`)

1. **`BL-13` & `BL-14` (Thanh toan Voucher 0 Core, `/api/vouchers/redeem`, Alias `pine_`, Khoa Thanh Vien D1):**
   - `dataService.createOrder()` & `ProductCheckoutModal.tsx` can truyen tuong minh `expectedTotalPrice` (tranh nhan kep `qty²`), ho tro luong voucher giam ve `0 Core` khong can so du vi duong, gui du `voucherCode`/`variantId` tren `/api/orders/create-qr` va `voucher_code`/`payment_preference: 'QR'` tren `/api/seller-orders/multi`, dong thoi khong goi thua `voucherService.recordUsage()`.
   - `POST /api/vouchers/redeem` truoc day khong chan don chua thanh toan (`ORDER_NOT_PAID`) va chua chuan hoa `order_id` cua don con `seller_orders` ve `parent_order_id`.
   - `voucherService.ts` goi nham ham khong ton tai `buildVoucherAuthHeaders()` thay vi `getVoucherAuthHeaders()`; `functions/api/sync.ts` & `dataService.ts` can anh xa tien to cu `pine_` → `wcg_` cho `wcg_admin_submissions_v4`; `MembersModule.tsx` & `adminDataService.ts` can goi fail-closed endpoint D1 `/api/admin/members/:id/{ban,unban}` (`banMemberD1`/`unbanMemberD1`).
2. **`BL-15` (Escrow `SHIPPING`, Hang Rao Tu Giai Ngan & Cron 7 Pha + Het Han Don An Toan):**
   - `confirmReceivedAndRelease()` & `autoReleaseDueEscrow()` / `marketplace_service.ts` can bao gom trang thai `SHIPPING`, chan don co `report_reason` hoac tranh chap mo, va gioi han `LIMIT 50`.
   - `GET /api/orders/auto-release-escrow` tren `_worker.ts` phai khoa chi nhan `POST` (`405` cho `GET`) voi so khop an toan `timingSafeEqualStr` & `X-Cron-Secret`.
   - `billing-sweep.ts` va `.github/workflows/billing-sweep-cron.yml` bo sung 2 pha moi: Pha 6 `escrow_auto_release` va Pha 7 `unpaid_order_expiry` (co `PRAGMA table_info` tuong thich ca schema test rut gon); `checkAndExpireOrdersD1()` & `checkAndExpireSellerOrdersD1()` them rao nguyen tu `json('{"bad_...')`, bao ve don anh em `DIRECT_SEPAY`/`DIRECT_MOMO` hoac `pending_manual_code = 1`, bao toan trang thai `PARTIALLY_PAID`, khoi phuc ton kho `MANUAL_SERVICE` va khoi phuc `digital_bundle_quotes`.
3. **`BL-16` & `BL-17` (`_worker.ts` Routing/CORS, Doi Mat Khau & Dong Bo Cot D1 That):**
   - Noi tuyen `DELETE /api/admin/seller-products/:id` vao `_worker.ts`; mo rong `OPTIONS /api*` ho tro `PATCH` va cac header tuy bien (`X-Idempotency-Key`, `X-Cart-Expected-Version`, `X-Cron-Secret`, `X-Telegram-Notify-Key`); nang do dai mat khau toi thieu len `8` ky tu (6 ngon ngu `vi/en/zh/lo/th/ru`) va dang xuat sach khi `authService.updateProfile()` tra `passwordChanged: true`.
   - Sua dong bo ten cot/khoa D1 that tren `verify-email.ts` (bo `email_verified_at`), `scam_risk_service.ts` (dem `seller_disputes.status` thay vi cot `resolution`), `trust_service.ts` (`isSelfDealingPair` khong truy van cot `seller_subaccounts.status`), `soft_delete_service.ts` (`games.active_codes_count`/`total_codes_count`, `giveaways.game_name`/`cover_image_url`, bo sung `utility` vao `wcg_admin_utilities_v4` trong cung `db.batch()`), `admin/history.ts` (chuan hoa khoa settings & bo truy van bang `news`), va `pay-core.ts` (JOIN `seller_products` + `seller_product_digital_configs` lay `warranty_hours` & trang thai san pham an toan qua `PRAGMA table_info`).
4. **`BL-18` (Chong Vuot Khoa Scam Risk & Tach Nguon Link Dinh Danh):**
   - `linkShopIdentifier()` kiem tra link dang hoat dong tren toan bo nguon de tranh nhan doi dong khi chay `BACKFILL`/`SELLER_SELF_REFRESH` nhung chi vo hieu hoa link lech hash trong cung nhom nguon (`SEPAY` vs `PROFILE`); `assessShopRisk()` chan cac trigger tu shop (`SELLER_SELF_REFRESH`, `SELLER_REFRESH`, ...) tu ha bac `BLOCKED` hoac tu xoa hang cho `PENDING`/`APPEALED`; `submitSellerRiskAppeal()` chan shop `fraud_banned = 1` (`403 APPEAL_FORBIDDEN_FRAUD_BANNED`) va giu nguyen bat bien dong hang cho da `REJECTED`/`CLEARED`; `PUT /api/seller` & `PUT /api/seller/sepay` khoa sua SDT/STK khi shop dang o dien canh bao cao (`403 RISK_REVIEW_LOCKED_IDENTIFIERS`).
5. **`BL-19` & `BL-20` (Voucher Scope Fail-Closed, `PARTIALLY_PAID` Pay-Core, Hang Rao QR & Lien Ket Affiliate Chong Lo):**
   - `validatePlatformVoucher()` fail-closed khi `scope_type = 'category'` thieu `productCategory` hoac sai nganh; `multi.ts` & `pay-core.ts` loc pham vi voucher san chuan theo tung san pham hop le, goi gon Pha 1+1b `multi.ts` trong `try/catch` rollback sach, ho tro day du `PARTIALLY_PAID` va bao ve don anh em `DIRECT_SEPAY`/`DIRECT_MOMO` khi bu `compensateDebitedAttempt()` / `pay_core_reaper_service.ts` hoac `releasePlatformVoucherAtomic()`.
   - `createQrOrderD1()` & `completeQrOrderD1()` them rao vao/ra chong TOCTOU va `AND stock_quantity >= ?`.
   - Luong Affiliate (`multi.ts`, `pay-core.ts`, `seller-orders/index.ts`, `affiliate/listings/*`, `affiliate/requests*`, `affiliate/partners/[id].ts`, `seller_affiliate_service.ts`): kiem tra NCC dang hoat dong (`ACTIVE`/`TRIAL`, khong vacation) va san pham goc `APPROVED` khong `is_paused`; chan listing am loi nhuan/thap hon gia von; sao chep du `fulfillment_mode`, `industry_id`, `category_name`, `images_json`, `specs_json`, `buyer_note_prompt`; cam sua listing dang `ADMIN_SUSPENDED`/`SUPPLIER_DISABLED`; tinh lai `affiliate_breakdown` kem `shippingFee` va dung bieu phi tung kenh thanh toan; chan tu lien ket qua slug; khoa tu choi chi tu `PENDING` (`409`); xoa sach `api_key_hash`/`api_key_prefix`/`one_time_raw_key` khi thu hoi doi tac; xu ly chuan SQLite nhay don trong cau lenh SQL.

---

## 2. Danh Sach Tep Da Thay Doi (`b4b1a49`, `42` tep)

- **Backend Services & Edge Router/APIs (`25` tep):**
  - [`functions/_worker.ts`](functions/_worker.ts)
  - [`functions/services/d1_service.ts`](functions/services/d1_service.ts), [`functions/services/escrow_service.ts`](functions/services/escrow_service.ts), [`functions/services/marketplace_service.ts`](functions/services/marketplace_service.ts), [`functions/services/pay_core_reaper_service.ts`](functions/services/pay_core_reaper_service.ts), [`functions/services/scam_risk_service.ts`](functions/services/scam_risk_service.ts), [`functions/services/seller_affiliate_service.ts`](functions/services/seller_affiliate_service.ts), [`functions/services/soft_delete_service.ts`](functions/services/soft_delete_service.ts), [`functions/services/trust_service.ts`](functions/services/trust_service.ts), [`functions/services/voucher_helper.ts`](functions/services/voucher_helper.ts)
  - [`functions/api/admin/history.ts`](functions/api/admin/history.ts), [`functions/api/auth/verify-email.ts`](functions/api/auth/verify-email.ts), [`functions/api/cron/billing-sweep.ts`](functions/api/cron/billing-sweep.ts), [`functions/api/sync.ts`](functions/api/sync.ts), [`functions/api/vouchers/redeem.ts`](functions/api/vouchers/redeem.ts)
  - [`functions/api/seller/index.ts`](functions/api/seller/index.ts), [`functions/api/seller/sepay/index.ts`](functions/api/seller/sepay/index.ts), [`functions/api/seller-orders/index.ts`](functions/api/seller-orders/index.ts), [`functions/api/seller-orders/multi.ts`](functions/api/seller-orders/multi.ts), [`functions/api/seller-orders/multi/[id]/pay-core.ts`](functions/api/seller-orders/multi/[id]/pay-core.ts)
  - [`functions/api/seller/affiliate/listings/index.ts`](functions/api/seller/affiliate/listings/index.ts), [`functions/api/seller/affiliate/listings/[id].ts`](functions/api/seller/affiliate/listings/[id].ts), [`functions/api/seller/affiliate/partners/[id].ts`](functions/api/seller/affiliate/partners/[id].ts), [`functions/api/seller/affiliate/requests.ts`](functions/api/seller/affiliate/requests.ts), [`functions/api/seller/affiliate/requests/[id]/reject.ts`](functions/api/seller/affiliate/requests/[id]/reject.ts)
- **Frontend Storefront, Admin & 6 Bo Ngon Ngu (`13` tep):**
  - [`src/services/dataService.ts`](src/services/dataService.ts), [`src/services/voucherService.ts`](src/services/voucherService.ts), [`src/services/authService.ts`](src/services/authService.ts), [`src/admin/services/adminDataService.ts`](src/admin/services/adminDataService.ts)
  - [`src/components/ProductCheckoutModal.tsx`](src/components/ProductCheckoutModal.tsx), [`src/components/UserProfileModal.tsx`](src/components/UserProfileModal.tsx), [`src/admin/modules/MembersModule.tsx`](src/admin/modules/MembersModule.tsx)
  - [`src/locales/vi.json`](src/locales/vi.json), [`src/locales/en.json`](src/locales/en.json), [`src/locales/zh.json`](src/locales/zh.json), [`src/locales/lo.json`](src/locales/lo.json), [`src/locales/th.json`](src/locales/th.json), [`src/locales/ru.json`](src/locales/ru.json)
- **Cron Workflow & Kiem Thu (`4` tep):**
  - [`.github/workflows/billing-sweep-cron.yml`](.github/workflows/billing-sweep-cron.yml), [`package.json`](package.json), [`scripts/tests/test_post_84465ed_handoff_fixes.ts`](scripts/tests/test_post_84465ed_handoff_fixes.ts)
  - [`scripts/tests/test_business_logic_wave2_contracts_cron.ts`](scripts/tests/test_business_logic_wave2_contracts_cron.ts) (**Suite `#73`**, `8/8` checks tren `schema/d1_prod_schema.sql`)

---

## 3. Kiem Chung Truoc Phat Hanh (`10-Gate Clean-Worktree` Tren `b4b1a49`)

Nguon trich xuat tu dong: [`docs/release_metrics_b4b1a49.json`](docs/release_metrics_b4b1a49.json), [`docs/release_verification_summary.json`](docs/release_verification_summary.json).

- **10/10 cong Clean-Worktree (`DIRTY_FILES=0`, `0` skipped):**
  - `tscPass1` (`tsconfig.homepage.json`): `exitCode = 0`.
  - `tscPass2` (`tsconfig.json`, [`docs/tsc_ratchet_b4b1a49.log`](docs/tsc_ratchet_b4b1a49.log)): **`1,551`** loi (`<= 1,552` tran truoc do, `delta = -50` vs `1,601`, `diffBaseSha = "8277ded"`, `checkedChangedTsFiles = 34`, `perFileDiffZeroPassed = true`, `0` hoi quy tung file, **siet tran xuong `1,551`** trong [`scripts/tsc-baseline.json`](scripts/tsc-baseline.json)).
  - `npm test`: **`73/73` bo test PASS** (`412` `✅` + `22` `✓` = `434` pass markers, `0` failed), gom **Suite `#73`** (`8/8` checks PASS cho `BL-13`..`BL-20`).
  - `check:rule10 = 0`, `check:i18n = 0` (`89/89` tep), `check:locale-parity = 0` (`5,900` khoa la tren `["vi","en","zh","lo","th","ru"]`), `cartRiskBrowser = PASS`, `check:report-integrity = 0`.
  - `check:lean`: `index-Bbh2J1To.js = 163,913 B (160.07 KiB)`, `AdminApp-DJC8dxwu.js = 263,309 B (257.14 KiB < 600 KiB, du 351,091 B / 342.86 KiB)`, `_worker.js = 8,488,485 B (8.1 MiB <= 10 MiB)`, `dist/ = 2,595 files (78,280,505 B / 74.65 MiB)`, **`leanMatchesDeployExact = true`**.
  - `utf8LogGuard`: `UTF8_LOG_GUARD_EXIT=0` (`checked=208, failed=0` tren scratch, `checked=210, failed=0` luc deploy, va [`docs/log_hygiene_b4b1a49.log`](docs/log_hygiene_b4b1a49.log) ghi nhan `checked=216, failed=0`).

---

## 4. Ket Qua Trien Khai, Probes Live & Kiem Tra Trinh Duyet (`b4b1a49`)

1. **Deploy Build-Once Clean Worktree ([`docs/deploy_all_b4b1a49.log`](docs/deploy_all_b4b1a49.log)):**
   - Do tep `GEMINI.md` giu unstaged rieng o worktree chinh, trien khai chay `deploy-all.mjs --use-verified-dist dist` trong detached clean worktree cua `b4b1a49` (`DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true` `2,595/2,595`, `digest=9fc27e6adecb2c05a11ca4e054197b2838bcc7d2d6edf9ee38ee2b7f084787de`, `D1_MIGRATE_VERIFY_EXIT=0` voi `88/88` migration, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`): Shop `246645df` (`128` uploaded), Admin `873ab490` (`128` uploaded), `DEPLOY_ALL_EXIT=0`.
2. **Hau kiem Live HTTP, Bao mat & D1 Remote ([`docs/verify_pages_release_b4b1a49.log`](docs/verify_pages_release_b4b1a49.log), [`docs/verify_policy_links_b4b1a49.log`](docs/verify_policy_links_b4b1a49.log), [`docs/live_security_probes_b4b1a49.log`](docs/live_security_probes_b4b1a49.log), [`docs/wave2_live_probes_b4b1a49.log`](docs/wave2_live_probes_b4b1a49.log)):**
   - `PRODUCTION_VERIFY_EXIT=0`: `X-Build-Id=b4b1a49` ca 2 mien (`shop_d1_ms: 0–12 ms`, `admin_d1_ms: 0–17 ms`).
   - `verify:policy-links`: `36/36 routes HTTP 200 OK | Failures: 0`, `/sitemap.xml` `14/14`, `/api/brand` `200`, Anti-Fake MOIT `PASS`.
   - `run-live-security-probes.mjs b4b1a49`: `PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`.
   - Wave 2 live probes & D1 check (`WAVE2_LIVE_PROBES_EXIT=0`): `GET /api/health` Shop & Admin = `200`, `OPTIONS /api/seller-orders` = `204` (`methods` gom `PATCH`, `headers` gom `X-Idempotency-Key` & `X-Cart-Expected-Version`), `GET /api/orders/auto-release-escrow` = `405`, `POST /api/vouchers/redeem` (unauth) = `401`, `DELETE /api/admin/seller-products/probe_unauth` (unauth) = `401`, `Pine Game Store` (`sel_1796908804351_w5l85`) = `ACTIVE`.
3. **Kiem chung Trinh Duyet Live (phuong an du phong Headless Chrome CDP theo `GEMINI.md` Muc 1, [`docs/browser_qa_wave2_b4b1a49.log`](docs/browser_qa_wave2_b4b1a49.log)):**
   - *Ghi chu cong cu:* Phien hien tai chua ket noi MCP server `chrome-devtools` nen su dung Headless Chrome CDP (`chrome.exe`) tren `https://universal-mall-shop.pages.dev/` va `/en/` o Desktop `1366×768` (+ tai lai `F5`) & Mobile `390×844` (quet cuon tai anh lazy): `4/4 PASS` (`WAVE2_CDP_CHECK_EXIT=0`, `lang=vi`/`en`, `overflowPx=0`, `imgs=12, broken=0`, `consoleErrors=0`, `badResponses=0`).

---

## 5. Commit ID

- **Commit code & Suite `#73` Wave 2:** `b4b1a49` (`fix(business-logic): Wave 2 P0/P1 contracts, cron & schema drift (BL-13..BL-20, Suite #73)`)

---

## 6. Lenh Khoi Phuc (`Rollback`)

```powershell
# Luu y: Wave 2 khong them migration D1 moi (88/88 giu nguyen). Hoan tac bang:
git revert b4b1a49
cmd /c "set CLOUDFLARE_API_TOKEN=&& npm run build && node scripts/deploy-all.mjs"
```
