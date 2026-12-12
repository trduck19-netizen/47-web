# Báo Cáo Đợt 1 (`Wave 1 P0`): Cứng Hóa Toàn Diện 12 Cụm Lỗi Nghiệp Vụ `BL-01` → `BL-12`, Migration D1 `0088` & Bộ Test `#72` (12/12/2026)

> **Commit mã nguồn Wave 1:** `61a7508` (`fix(business-logic): Wave 1 P0 hardening (BL-01..BL-12, Migration 0088, Suite #72)`)  
> **Commit schema SSOT sau Migration `0088`:** `8277ded` (`chore(d1): export remote schema after migration 0088`, `34d0b7c` → `8277ded`)  
> **Miền live đã triển khai:** [universal-mall-shop.pages.dev](https://universal-mall-shop.pages.dev) (`404f2a26`, `X-Build-Id: 8277ded`), [admin-universal-mall.pages.dev](https://admin-universal-mall.pages.dev) (`8de19b38`, `X-Build-Id: 8277ded`)  
> **Phạm vi dữ liệu & vùng cấm:** Migration D1 `0088_business_logic_hardening_v1` (`schema_migrations = 88/88`, `157` bảng / `301` index), `0` chỉnh sửa `apps/scamer/**` / `cart_service.ts` / `key_system_master`, giữ nguyên `Pine Game Store` (`sel_1796908804351_w5l85`, `status = 'ACTIVE'`), giữ nguyên `GEMINI.md` unstaged ngoài commit.

---

## 1. Nguyên Nhân Gốc Rễ & Nhóm Lỗi P0 Đã Xử Lý (`BL-01` → `BL-12`)

1. **`BL-01`, `BL-06` & `BL-08` (Sổ cái gian hàng, Rút tiền & Pay-Core Reaper):**
   - `recordLedgerTransaction()` ghi đè số dư tuyệt đối thay vì cập nhật SQL tương đối nguyên tử bên trong `db.batch()`; `confirmReceivedAndRelease()` và `releaseDueSellerOrders()` có nguy cơ giải ngân trùng khi tranh chấp đồng thời; quy trình rút tiền thiếu khóa chống gửi đúp/kiểm trạng thái `fraud_banned`/`BLOCKED` và CAS chống `reject`/`mark-paid` 2 lần; `pay_core_reaper_service.ts` thiếu chọn cột tương thích schema thật (`price_core`, `payment_channel`) và bảo vệ đơn vật lý `PROCESSING`/`SHIPPING`.
2. **`BL-02`, `BL-04` (Vận đơn `RETURNED`, xác nhận giao hàng & bảo lưu escrow):**
   - Webhook `RETURNED` cần giữ nguyên trạng thái `RETURNED` / `DISPUTED` và xóa `hold_until`, không để webhook `DELIVERED`/`CANCELLED` đến sau ghi đè; `confirmReceivedAndRelease()` & `autoReleaseDueEscrow()` cần chặn đơn `RETURNED` hoặc đang mở `seller_disputes`; `fileOrderDispute()` cần chạy `db.batch()` nguyên tử; Seller & Admin API vận chuyển cần từ chối đơn `DISPUTED`/`REPORTED`.
3. **`BL-03`, `BL-05` (Phân quyền Store API / App Token & Hoàn tiền báo lỗi / Khiếu nại Admin):**
   - Khóa cửa hàng phạm vi hẹp (`wcg_sk_*` / `wcg_app_tok_*`) có thể chạm `/api/seller/subaccounts` hoặc thực thi `REFUND_CORE`; hoàn tiền ở `resolve-report.ts` & `resolve.ts` chưa đồng bộ qua `resolveAdminDispute()` trừ `platform_discount_core` (`buyerPaidCore`), chặn `tg:*` buyer, fail-closed `SELLER_CORE_INSUFFICIENT_FOR_DIRECT_REFUND` thay vì kẹp `MAX(0, ...)`, và đóng đồng bộ `seller_disputes`; bot Telegram lệnh thu hồi `r:` cần hiển thị `replacement_code || delivered_code`.
4. **`BL-07` & `BL-08` (Affiliate đa shop, SePay & MoMo Direct):**
   - Khóa cặp `wcg_shop_*` cần bị chặn sửa giá/kho NCC (`403 PAIR_KEY_CANNOT_MUTATE_SUPPLIER_INVENTORY`); listing liên kết bị vượt trần `affiliate_max_markup_pct` hoặc tự chỉnh `moderation_status`/giá/kho qua `products/[id]`; cổng `DIRECT_MOMO` & `webhooks/sepay.ts` cần `db.batch()` kèm rào `/malformed JSON/i` chống nhân đôi bút toán.
5. **`BL-09` & `BL-10` (Tier-0 `SYNC_FULL`, `syncMembersToD1`, Thu hồi JWT tức thì & Seller Apps):**
   - `SYNC_FULL` chưa nằm trong danh sách Tier-0 SSOT (`src/shared/tier0Scopes.ts`); `syncMembersToD1()` & `/api/sync` `RESET_WALLET_AND_REVENUE` cần chặn leo thang quyền/mở khóa ban/ghi đè `session_token`; ban/reset mật khẩu cần ghi `members.session_revoked_at` (cột mới Migration `0088`) để thu hồi tức thì edge token via `isEdgeTokenRevoked()` & `verifyMemberAuth()`; `POST /api/seller/apps` cần khóa theo `OWNER` gian hàng mình và lưu `pending_*` `token_hash`.
6. **`BL-11` & `BL-12` (Đơn hàng/Biến thể/Voucher, Sponsored Pro-Rata, Missions, DealHunter, Giveaway & Bot Telegram):**
   - `/api/orders/create` & `create-qr` cần kiểm kho/giá `product_variants`, chặn voucher sai/`first_purchase` quá ngưỡng và giành slot nguyên tử; `sponsored_campaigns` thêm cột `current_term_paid_core` (Migration `0088`) cho hoàn Pro-Rata chính xác & chặn tự hủy `PAUSED_OOS`; `missions/ai/review` chặn `MANUAL_ONLY`, `missions/submit` kiểm chu kỳ `DAILY`/`WEEKLY` + `db.batch()` (`idx_mission_sub_user_mission_created`); `deal_hunter_service.ts` cập nhật `converted_amount_vnd` bản ghi `PENDING`; `giveaways/claim` dùng `INSERT OR IGNORE` kết hợp unique index `idx_giveaway_codes_unique_content`; Telegram Bot khóa chạm đúp `c:core:` qua `system_settings`.

---

## 2. Danh Sách Tệp Đã Thay Đổi (`61a7508` & `8277ded`)

- **D1 Migration & Schema SSOT (`3` tệp):**
  - [`functions/migrations/0088_business_logic_hardening_v1.sql`](functions/migrations/0088_business_logic_hardening_v1.sql) (`members.session_revoked_at`, `sponsored_campaigns.current_term_paid_core`, `seller_momo_transactions.refund_request_id`, `idx_members_username_lower_unique`, `idx_giveaway_codes_unique_content`, `idx_mission_sub_user_mission_created`)
  - [`scripts/verify-and-apply-d1-migrations.mjs`](scripts/verify-and-apply-d1-migrations.mjs), [`schema/d1_prod_schema.sql`](schema/d1_prod_schema.sql)
- **Backend Services & Edge API (`39` tệp):**
  - [`functions/services/marketplace_service.ts`](functions/services/marketplace_service.ts), [`functions/services/escrow_service.ts`](functions/services/escrow_service.ts), [`functions/services/pay_core_reaper_service.ts`](functions/services/pay_core_reaper_service.ts), [`functions/services/order_shipping_service.ts`](functions/services/order_shipping_service.ts), [`functions/services/store_api_service.ts`](functions/services/store_api_service.ts), [`functions/services/auth_service.ts`](functions/services/auth_service.ts), [`functions/services/d1_service.ts`](functions/services/d1_service.ts), [`functions/services/voucher_helper.ts`](functions/services/voucher_helper.ts), [`functions/services/sponsored_slots_service.ts`](functions/services/sponsored_slots_service.ts), [`functions/services/deal_hunter_service.ts`](functions/services/deal_hunter_service.ts), [`functions/services/seller_telegram_bot_service.ts`](functions/services/seller_telegram_bot_service.ts)
  - [`functions/api/seller/finance/withdraw.ts`](functions/api/seller/finance/withdraw.ts), [`functions/api/admin/withdrawals/[id]/approve.ts`](functions/api/admin/withdrawals/[id]/approve.ts), [`functions/api/admin/withdrawals/[id]/reject.ts`](functions/api/admin/withdrawals/[id]/reject.ts), [`functions/api/admin/withdrawals/[id]/mark-paid.ts`](functions/api/admin/withdrawals/[id]/mark-paid.ts), [`functions/api/webhooks/shipping/[carrier].ts`](functions/api/webhooks/shipping/[carrier].ts), [`functions/api/webhooks/sepay.ts`](functions/api/webhooks/sepay.ts), [`functions/api/webhooks/deal-hunter/[provider].ts`](functions/api/webhooks/deal-hunter/[provider].ts), [`functions/api/seller/orders/[id].ts`](functions/api/seller/orders/[id].ts), [`functions/api/seller/orders/[id]/resolve-report.ts`](functions/api/seller/orders/[id]/resolve-report.ts), [`functions/api/admin/seller-disputes/[id]/resolve.ts`](functions/api/admin/seller-disputes/[id]/resolve.ts), [`functions/api/seller/affiliate/inventory-push.ts`](functions/api/seller/affiliate/inventory-push.ts), [`functions/api/seller/affiliate/listings/index.ts`](functions/api/seller/affiliate/listings/index.ts), [`functions/api/seller/affiliate/listings/[id].ts`](functions/api/seller/affiliate/listings/[id].ts), [`functions/api/seller/products/[id].ts`](functions/api/seller/products/[id].ts), [`functions/api/seller-orders/index.ts`](functions/api/seller-orders/index.ts), [`functions/api/seller-orders/multi.ts`](functions/api/seller-orders/multi.ts), [`functions/api/seller-orders/multi/[id]/gateway-init.ts`](functions/api/seller-orders/multi/[id]/gateway-init.ts), [`functions/api/sync.ts`](functions/api/sync.ts), [`functions/api/admin/members/[id]/ban.ts`](functions/api/admin/members/[id]/ban.ts), [`functions/api/admin/members/[id]/reset-password.ts`](functions/api/admin/members/[id]/reset-password.ts), [`functions/api/auth/reset-password.ts`](functions/api/auth/reset-password.ts), [`functions/api/auth/me.ts`](functions/api/auth/me.ts), [`functions/api/auth/verify-email.ts`](functions/api/auth/verify-email.ts), [`functions/api/store/my-offer.ts`](functions/api/store/my-offer.ts), [`functions/api/seller/apps/index.ts`](functions/api/seller/apps/index.ts), [`functions/api/orders/create.ts`](functions/api/orders/create.ts), [`functions/api/orders/create-qr.ts`](functions/api/orders/create-qr.ts), [`functions/api/sponsored/_router.ts`](functions/api/sponsored/_router.ts), [`functions/api/missions/ai/review.ts`](functions/api/missions/ai/review.ts), [`functions/api/missions/submit.ts`](functions/api/missions/submit.ts), [`functions/api/giveaways/claim.ts`](functions/api/giveaways/claim.ts)
- **Shared SSOT & Kiểm thử (`9` tệp):**
  - [`src/shared/tier0Scopes.ts`](src/shared/tier0Scopes.ts), [`src/shared/apiScopeTiers.ts`](src/shared/apiScopeTiers.ts), [`package.json`](package.json)
  - [`scripts/tests/test_business_logic_wave1_p0.ts`](scripts/tests/test_business_logic_wave1_p0.ts) (**Suite `#72`**, `13/13` checks trên `schema/d1_prod_schema.sql`), [`scripts/tests/test_admin_and_user_api_rbac.ts`](scripts/tests/test_admin_and_user_api_rbac.ts), [`scripts/tests/test_intershop_affiliate.ts`](scripts/tests/test_intershop_affiliate.ts), [`scripts/tests/test_seller_direct_sepay.ts`](scripts/tests/test_seller_direct_sepay.ts), [`scripts/tests/test_post_55979bb_full_closure.ts`](scripts/tests/test_post_55979bb_full_closure.ts)

---

## 3. Kiểm Chứng Trước Phát Hành (`10-Gate Clean-Worktree` Trên `8277ded`)

Nguồn trích xuất tự động: [`docs/release_metrics_8277ded.json`](docs/release_metrics_8277ded.json), [`docs/release_verification_summary.json`](docs/release_verification_summary.json).

- **10/10 cổng Clean-Worktree (`DIRTY_FILES=0`, `0` skipped):**
  - `tscPass1` (`tsconfig.homepage.json`): `exitCode = 0`.
  - `tscPass2` (`tsconfig.json`, [`docs/tsc_ratchet_8277ded.log`](docs/tsc_ratchet_8277ded.log)): **`1,552`** lỗi (`<= 1,557` trần trước đó, `delta = -49` vs `1,601`, `diffBaseSha = "34d0b7c"`, `checkedChangedTsFiles = 49`, `perFileDiffZeroPassed = true`, `0` hồi quy từng file, **siết trần xuống `1,552`** trong [`scripts/tsc-baseline.json`](scripts/tsc-baseline.json)).
  - `npm test`: **`72/72` bộ test PASS** (`404` `✅` + `22` `✓` = `426` pass markers, `0` failed), gồm **Suite `#72`** (`13/13` checks PASS cho `BL-01`..`BL-12`).
  - `check:rule10 = 0`, `check:i18n = 0` (`89/89` tệp), `check:locale-parity = 0` (`5,900` khóa trên `["vi","en","zh","lo","th","ru"]`), `cartRiskBrowser = PASS`, `check:report-integrity = 0`.
  - `check:lean`: `index-ChugJuDy.js = 163,913 B (160.07 KiB)`, `AdminApp-B55k8O8G.js = 261,303 B (255.18 KiB < 600 KiB, dư 353,097 B / 344.82 KiB)`, `_worker.js = 8,445,608 B (8.05 MiB <= 10 MiB)`, `dist/ = 2,595 files (78,234,490 B / 74.61 MiB)`, **`leanMatchesDeployExact = true`**.
  - `utf8LogGuard`: `UTF8_LOG_GUARD_EXIT=0` (`checked=201, failed=0` trên scratch, `checked=203, failed=0` lúc deploy, và [`docs/log_hygiene_8277ded.log`](docs/log_hygiene_8277ded.log) ghi nhận `checked=209, failed=0`).

---

## 4. Kết Quả Triển Khai, Migration D1 `0088`, Probes Live & Trình Duyệt (`8277ded`)

1. **Migration D1 `0088` & Deploy Build-Once Clean Worktree ([`docs/deploy_all_8277ded.log`](docs/deploy_all_8277ded.log)):**
   - `verify-and-apply-d1-migrations.mjs --remote`: `schema_migrations total=88 has_0088=true has_0088_state=true`, `D1_MIGRATE_VERIFY_EXIT=0`; `schema:export-d1` xuất `157` bảng / `301` index (`126,979 B`).
   - Do tệp `GEMINI.md` giữ unstaged riêng ở worktree chính, triển khai chạy `deploy-all.mjs --use-verified-dist dist` bên trong detached clean worktree của `8277ded` (`DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true` `2,595/2,595` `digest=a376ccdb5dffa13377add291b62ce3315ea121cdf1e3e6508a9ca2e72a5ef843`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`): Shop `404f2a26` (`97` uploaded), Admin `8de19b38` (`97` uploaded), `DEPLOY_ALL_EXIT=0`.
2. **Hậu kiểm Live HTTP, Bảo mật & `EXPLAIN QUERY PLAN` D1 Remote ([`docs/verify_pages_release_8277ded.log`](docs/verify_pages_release_8277ded.log), [`docs/verify_policy_links_8277ded.log`](docs/verify_policy_links_8277ded.log), [`docs/live_security_probes_8277ded.log`](docs/live_security_probes_8277ded.log), [`docs/wave1_live_probes_and_eqp_8277ded.log`](docs/wave1_live_probes_and_eqp_8277ded.log)):**
   - `PRODUCTION_VERIFY_EXIT=0`: `X-Build-Id=8277ded` cả 2 miền (`shop_d1_ms: 0–6 ms`, `admin_d1_ms: 0–8 ms`).
   - `verify:policy-links`: `36/36 routes HTTP 200 OK | Failures: 0`, `/sitemap.xml` `14/14`, `/api/brand` `200`, Anti-Fake MOIT `PASS`.
   - `run-live-security-probes.mjs 8277ded`: `PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`.
   - Wave 1 live probes & remote D1 `EXPLAIN QUERY PLAN` (`WAVE1_LIVE_PROBES_AND_EQP_EXIT=0`): `GET /api/health` = `200`, `POST /api/seller/apps` (unauth) = `401`, `POST /api/seller/affiliate/inventory-push` (unauth) = `401`, `GET /api/auth/me` (unauth) = `401`, `Pine Game Store` (`sel_1796908804351_w5l85`) = `ACTIVE`, và 3/3 `EXPLAIN QUERY PLAN` cho các chỉ mục mới của `0088` dùng `SEARCH ... USING INDEX ...` (`0` full `SCAN`).
3. **Kiểm chứng Trình Duyệt Live (phương án dự phòng Headless Chrome CDP theo `GEMINI.md` Mục 1, [`docs/browser_qa_wave1_8277ded.log`](docs/browser_qa_wave1_8277ded.log)):**
   - *Ghi chú công cụ:* Phiên hiện tại chưa kết nối MCP server `chrome-devtools` nên sử dụng Headless Chrome CDP (`chrome.exe`) trên `https://universal-mall-shop.pages.dev/` và `/en/` ở Desktop `1366×768` (+ tải lại `F5`) & Mobile `390×844`: `4/4 PASS` (`WAVE1_CDP_CHECK_EXIT=0`, `lang=vi`/`en`, `overflowPx=0`, `imgs=12, broken=0`, `consoleErrors=0`, `badResponses=0`).

---

## 5. Commit ID

- **Commit code, Migration `0088` & Suite `#72`:** `61a7508`
- **Commit schema SSOT & bản deploy:** `8277ded`

---

## 6. Lệnh Khôi Phục (`Rollback`)

```powershell
# Lưu ý: Migration 0088 chỉ thêm cột NULLable và index (tương thích ngược). Nếu cần hoàn tác code Wave 1:
git revert 8277ded 61a7508
cmd /c "set CLOUDFLARE_API_TOKEN=&& npm run build && node scripts/deploy-all.mjs"
```
