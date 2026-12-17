# Bao Cao Dot 1 (`Wave 1 P0`): Cung Hoa Toan Dien 12 Cum Loi Nghiep Vu `BL-01` → `BL-12`, Migration D1 `0088` & Bo Test `#72` (12/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Commit ma nguon Wave 1:** `61a7508` (`fix(business-logic): Wave 1 P0 hardening (BL-01..BL-12, Migration 0088, Suite #72)`)  
> **Commit schema SSOT sau Migration `0088`:** `8277ded` (`chore(d1): export remote schema after migration 0088`, `34d0b7c` → `8277ded`)  
> **Mien live da trien khai:** [universal-mall-shop.pages.dev](https://universal-mall-shop.pages.dev) (`404f2a26`, `X-Build-Id: 8277ded`), [admin-universal-mall.pages.dev](https://admin-universal-mall.pages.dev) (`8de19b38`, `X-Build-Id: 8277ded`)  
> **Pham vi du lieu & vung cam:** Migration D1 `0088_business_logic_hardening_v1` (`schema_migrations = 88/88`, `157` bang / `301` index), `0` chinh sua `apps/scamer/**` / `cart_service.ts` / `key_system_master`, giu nguyen `Pine Game Store` (`sel_1796908804351_w5l85`, `status = 'ACTIVE'`), giu nguyen `GEMINI.md` unstaged ngoai commit.

---

## 1. Nguyen Nhan Goc Re & Nhom Loi P0 Da Xu Ly (`BL-01` → `BL-12`)

1. **`BL-01`, `BL-06` & `BL-08` (So cai gian hang, Rut tien & Pay-Core Reaper):**
   - `recordLedgerTransaction()` ghi de so du tuyet doi thay vi cap nhat SQL tuong doi nguyen tu ben trong `db.batch()`; `confirmReceivedAndRelease()` va `releaseDueSellerOrders()` co nguy co giai ngan trung khi tranh chap dong thoi; quy trinh rut tien thieu khoa chong gui dup/kiem trang thai `fraud_banned`/`BLOCKED` va CAS chong `reject`/`mark-paid` 2 lan; `pay_core_reaper_service.ts` thieu chon cot tuong thich schema that (`price_core`, `payment_channel`) va bao ve don vat ly `PROCESSING`/`SHIPPING`.
2. **`BL-02`, `BL-04` (Van don `RETURNED`, xac nhan giao hang & bao luu escrow):**
   - Webhook `RETURNED` can giu nguyen trang thai `RETURNED` / `DISPUTED` va xoa `hold_until`, khong de webhook `DELIVERED`/`CANCELLED` den sau ghi de; `confirmReceivedAndRelease()` & `autoReleaseDueEscrow()` can chan don `RETURNED` hoac dang mo `seller_disputes`; `fileOrderDispute()` can chay `db.batch()` nguyen tu; Seller & Admin API van chuyen can tu choi don `DISPUTED`/`REPORTED`.
3. **`BL-03`, `BL-05` (Phan quyen Store API / App Token & Hoan tien bao loi / Khieu nai Admin):**
   - Khoa cua hang pham vi hep (`wcg_sk_*` / `wcg_app_tok_*`) co the cham `/api/seller/subaccounts` hoac thuc thi `REFUND_CORE`; hoan tien o `resolve-report.ts` & `resolve.ts` chua dong bo qua `resolveAdminDispute()` tru `platform_discount_core` (`buyerPaidCore`), chan `tg:*` buyer, fail-closed `SELLER_CORE_INSUFFICIENT_FOR_DIRECT_REFUND` thay vi kep `MAX(0, ...)`, va dong dong bo `seller_disputes`; bot Telegram lenh thu hoi `r:` can hien thi `replacement_code || delivered_code`.
4. **`BL-07` & `BL-08` (Affiliate da shop, SePay & MoMo Direct):**
   - Khoa cap `wcg_shop_*` can bi chan sua gia/kho NCC (`403 PAIR_KEY_CANNOT_MUTATE_SUPPLIER_INVENTORY`); listing lien ket bi vuot tran `affiliate_max_markup_pct` hoac tu chinh `moderation_status`/gia/kho qua `products/[id]`; cong `DIRECT_MOMO` & `webhooks/sepay.ts` can `db.batch()` kem rao `/malformed JSON/i` chong nhan doi but toan.
5. **`BL-09` & `BL-10` (Tier-0 `SYNC_FULL`, `syncMembersToD1`, Thu hoi JWT tuc thi & Seller Apps):**
   - `SYNC_FULL` chua nam trong danh sach Tier-0 SSOT (`src/shared/tier0Scopes.ts`); `syncMembersToD1()` & `/api/sync` `RESET_WALLET_AND_REVENUE` can chan leo thang quyen/mo khoa ban/ghi de `session_token`; ban/reset mat khau can ghi `members.session_revoked_at` (cot moi Migration `0088`) de thu hoi tuc thi edge token via `isEdgeTokenRevoked()` & `verifyMemberAuth()`; `POST /api/seller/apps` can khoa theo `OWNER` gian hang minh va luu `pending_*` `token_hash`.
6. **`BL-11` & `BL-12` (Don hang/Bien the/Voucher, Sponsored Pro-Rata, Missions, DealHunter, Giveaway & Bot Telegram):**
   - `/api/orders/create` & `create-qr` can kiem kho/gia `product_variants`, chan voucher sai/`first_purchase` qua nguong va gianh slot nguyen tu; `sponsored_campaigns` them cot `current_term_paid_core` (Migration `0088`) cho hoan Pro-Rata chinh xac & chan tu huy `PAUSED_OOS`; `missions/ai/review` chan `MANUAL_ONLY`, `missions/submit` kiem chu ky `DAILY`/`WEEKLY` + `db.batch()` (`idx_mission_sub_user_mission_created`); `deal_hunter_service.ts` cap nhat `converted_amount_vnd` ban ghi `PENDING`; `giveaways/claim` dung `INSERT OR IGNORE` ket hop unique index `idx_giveaway_codes_unique_content`; Telegram Bot khoa cham dup `c:core:` qua `system_settings`.

---

## 2. Danh Sach Tep Da Thay Doi (`61a7508` & `8277ded`)

- **D1 Migration & Schema SSOT (`3` tep):**
  - [`functions/migrations/0088_business_logic_hardening_v1.sql`](functions/migrations/0088_business_logic_hardening_v1.sql) (`members.session_revoked_at`, `sponsored_campaigns.current_term_paid_core`, `seller_momo_transactions.refund_request_id`, `idx_members_username_lower_unique`, `idx_giveaway_codes_unique_content`, `idx_mission_sub_user_mission_created`)
  - [`scripts/verify-and-apply-d1-migrations.mjs`](scripts/verify-and-apply-d1-migrations.mjs), [`schema/d1_prod_schema.sql`](schema/d1_prod_schema.sql)
- **Backend Services & Edge API (`39` tep):**
  - [`functions/services/marketplace_service.ts`](functions/services/marketplace_service.ts), [`functions/services/escrow_service.ts`](functions/services/escrow_service.ts), [`functions/services/pay_core_reaper_service.ts`](functions/services/pay_core_reaper_service.ts), [`functions/services/order_shipping_service.ts`](functions/services/order_shipping_service.ts), [`functions/services/store_api_service.ts`](functions/services/store_api_service.ts), [`functions/services/auth_service.ts`](functions/services/auth_service.ts), [`functions/services/d1_service.ts`](functions/services/d1_service.ts), [`functions/services/voucher_helper.ts`](functions/services/voucher_helper.ts), [`functions/services/sponsored_slots_service.ts`](functions/services/sponsored_slots_service.ts), [`functions/services/deal_hunter_service.ts`](functions/services/deal_hunter_service.ts), [`functions/services/seller_telegram_bot_service.ts`](functions/services/seller_telegram_bot_service.ts)
  - [`functions/api/seller/finance/withdraw.ts`](functions/api/seller/finance/withdraw.ts), [`functions/api/admin/withdrawals/[id]/approve.ts`](functions/api/admin/withdrawals/[id]/approve.ts), [`functions/api/admin/withdrawals/[id]/reject.ts`](functions/api/admin/withdrawals/[id]/reject.ts), [`functions/api/admin/withdrawals/[id]/mark-paid.ts`](functions/api/admin/withdrawals/[id]/mark-paid.ts), [`functions/api/webhooks/shipping/[carrier].ts`](functions/api/webhooks/shipping/[carrier].ts), [`functions/api/webhooks/sepay.ts`](functions/api/webhooks/sepay.ts), [`functions/api/webhooks/deal-hunter/[provider].ts`](functions/api/webhooks/deal-hunter/[provider].ts), [`functions/api/seller/orders/[id].ts`](functions/api/seller/orders/[id].ts), [`functions/api/seller/orders/[id]/resolve-report.ts`](functions/api/seller/orders/[id]/resolve-report.ts), [`functions/api/admin/seller-disputes/[id]/resolve.ts`](functions/api/admin/seller-disputes/[id]/resolve.ts), [`functions/api/seller/affiliate/inventory-push.ts`](functions/api/seller/affiliate/inventory-push.ts), [`functions/api/seller/affiliate/listings/index.ts`](functions/api/seller/affiliate/listings/index.ts), [`functions/api/seller/affiliate/listings/[id].ts`](functions/api/seller/affiliate/listings/[id].ts), [`functions/api/seller/products/[id].ts`](functions/api/seller/products/[id].ts), [`functions/api/seller-orders/index.ts`](functions/api/seller-orders/index.ts), [`functions/api/seller-orders/multi.ts`](functions/api/seller-orders/multi.ts), [`functions/api/seller-orders/multi/[id]/gateway-init.ts`](functions/api/seller-orders/multi/[id]/gateway-init.ts), [`functions/api/sync.ts`](functions/api/sync.ts), [`functions/api/admin/members/[id]/ban.ts`](functions/api/admin/members/[id]/ban.ts), [`functions/api/admin/members/[id]/reset-password.ts`](functions/api/admin/members/[id]/reset-password.ts), [`functions/api/auth/reset-password.ts`](functions/api/auth/reset-password.ts), [`functions/api/auth/me.ts`](functions/api/auth/me.ts), [`functions/api/auth/verify-email.ts`](functions/api/auth/verify-email.ts), [`functions/api/store/my-offer.ts`](functions/api/store/my-offer.ts), [`functions/api/seller/apps/index.ts`](functions/api/seller/apps/index.ts), [`functions/api/orders/create.ts`](functions/api/orders/create.ts), [`functions/api/orders/create-qr.ts`](functions/api/orders/create-qr.ts), [`functions/api/sponsored/_router.ts`](functions/api/sponsored/_router.ts), [`functions/api/missions/ai/review.ts`](functions/api/missions/ai/review.ts), [`functions/api/missions/submit.ts`](functions/api/missions/submit.ts), [`functions/api/giveaways/claim.ts`](functions/api/giveaways/claim.ts)
- **Shared SSOT & Kiem thu (`9` tep):**
  - [`src/shared/tier0Scopes.ts`](src/shared/tier0Scopes.ts), [`src/shared/apiScopeTiers.ts`](src/shared/apiScopeTiers.ts), [`package.json`](package.json)
  - [`scripts/tests/test_business_logic_wave1_p0.ts`](scripts/tests/test_business_logic_wave1_p0.ts) (**Suite `#72`**, `13/13` checks tren `schema/d1_prod_schema.sql`), [`scripts/tests/test_admin_and_user_api_rbac.ts`](scripts/tests/test_admin_and_user_api_rbac.ts), [`scripts/tests/test_intershop_affiliate.ts`](scripts/tests/test_intershop_affiliate.ts), [`scripts/tests/test_seller_direct_sepay.ts`](scripts/tests/test_seller_direct_sepay.ts), [`scripts/tests/test_post_55979bb_full_closure.ts`](scripts/tests/test_post_55979bb_full_closure.ts)

---

## 3. Kiem Chung Truoc Phat Hanh (`10-Gate Clean-Worktree` Tren `8277ded`)

Nguon trich xuat tu dong: [`docs/release_metrics_8277ded.json`](docs/release_metrics_8277ded.json), [`docs/release_verification_summary.json`](docs/release_verification_summary.json).

- **10/10 cong Clean-Worktree (`DIRTY_FILES=0`, `0` skipped):**
  - `tscPass1` (`tsconfig.homepage.json`): `exitCode = 0`.
  - `tscPass2` (`tsconfig.json`, [`docs/tsc_ratchet_8277ded.log`](docs/tsc_ratchet_8277ded.log)): **`1,552`** loi (`<= 1,557` tran truoc do, `delta = -49` vs `1,601`, `diffBaseSha = "34d0b7c"`, `checkedChangedTsFiles = 49`, `perFileDiffZeroPassed = true`, `0` hoi quy tung file, **siet tran xuong `1,552`** trong [`scripts/tsc-baseline.json`](scripts/tsc-baseline.json)).
  - `npm test`: **`72/72` bo test PASS** (`404` `✅` + `22` `✓` = `426` pass markers, `0` failed), gom **Suite `#72`** (`13/13` checks PASS cho `BL-01`..`BL-12`).
  - `check:rule10 = 0`, `check:i18n = 0` (`89/89` tep), `check:locale-parity = 0` (`5,900` khoa tren `["vi","en","zh","lo","th","ru"]`), `cartRiskBrowser = PASS`, `check:report-integrity = 0`.
  - `check:lean`: `index-ChugJuDy.js = 163,913 B (160.07 KiB)`, `AdminApp-B55k8O8G.js = 261,303 B (255.18 KiB < 600 KiB, du 353,097 B / 344.82 KiB)`, `_worker.js = 8,445,608 B (8.05 MiB <= 10 MiB)`, `dist/ = 2,595 files (78,234,490 B / 74.61 MiB)`, **`leanMatchesDeployExact = true`**.
  - `utf8LogGuard`: `UTF8_LOG_GUARD_EXIT=0` (`checked=201, failed=0` tren scratch, `checked=203, failed=0` luc deploy, va [`docs/log_hygiene_8277ded.log`](docs/log_hygiene_8277ded.log) ghi nhan `checked=209, failed=0`).

---

## 4. Ket Qua Trien Khai, Migration D1 `0088`, Probes Live & Trinh Duyet (`8277ded`)

1. **Migration D1 `0088` & Deploy Build-Once Clean Worktree ([`docs/deploy_all_8277ded.log`](docs/deploy_all_8277ded.log)):**
   - `verify-and-apply-d1-migrations.mjs --remote`: `schema_migrations total=88 has_0088=true has_0088_state=true`, `D1_MIGRATE_VERIFY_EXIT=0`; `schema:export-d1` xuat `157` bang / `301` index (`126,979 B`).
   - Do tep `GEMINI.md` giu unstaged rieng o worktree chinh, trien khai chay `deploy-all.mjs --use-verified-dist dist` ben trong detached clean worktree cua `8277ded` (`DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true` `2,595/2,595` `digest=a376ccdb5dffa13377add291b62ce3315ea121cdf1e3e6508a9ca2e72a5ef843`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`): Shop `404f2a26` (`97` uploaded), Admin `8de19b38` (`97` uploaded), `DEPLOY_ALL_EXIT=0`.
2. **Hau kiem Live HTTP, Bao mat & `EXPLAIN QUERY PLAN` D1 Remote ([`docs/verify_pages_release_8277ded.log`](docs/verify_pages_release_8277ded.log), [`docs/verify_policy_links_8277ded.log`](docs/verify_policy_links_8277ded.log), [`docs/live_security_probes_8277ded.log`](docs/live_security_probes_8277ded.log), [`docs/wave1_live_probes_and_eqp_8277ded.log`](docs/wave1_live_probes_and_eqp_8277ded.log)):**
   - `PRODUCTION_VERIFY_EXIT=0`: `X-Build-Id=8277ded` ca 2 mien (`shop_d1_ms: 0–6 ms`, `admin_d1_ms: 0–8 ms`).
   - `verify:policy-links`: `36/36 routes HTTP 200 OK | Failures: 0`, `/sitemap.xml` `14/14`, `/api/brand` `200`, Anti-Fake MOIT `PASS`.
   - `run-live-security-probes.mjs 8277ded`: `PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`.
   - Wave 1 live probes & remote D1 `EXPLAIN QUERY PLAN` (`WAVE1_LIVE_PROBES_AND_EQP_EXIT=0`): `GET /api/health` = `200`, `POST /api/seller/apps` (unauth) = `401`, `POST /api/seller/affiliate/inventory-push` (unauth) = `401`, `GET /api/auth/me` (unauth) = `401`, `Pine Game Store` (`sel_1796908804351_w5l85`) = `ACTIVE`, va 3/3 `EXPLAIN QUERY PLAN` cho cac chi muc moi cua `0088` dung `SEARCH ... USING INDEX ...` (`0` full `SCAN`).
3. **Kiem chung Trinh Duyet Live (phuong an du phong Headless Chrome CDP theo `GEMINI.md` Muc 1, [`docs/browser_qa_wave1_8277ded.log`](docs/browser_qa_wave1_8277ded.log)):**
   - *Ghi chu cong cu:* Phien hien tai chua ket noi MCP server `chrome-devtools` nen su dung Headless Chrome CDP (`chrome.exe`) tren `https://universal-mall-shop.pages.dev/` va `/en/` o Desktop `1366×768` (+ tai lai `F5`) & Mobile `390×844`: `4/4 PASS` (`WAVE1_CDP_CHECK_EXIT=0`, `lang=vi`/`en`, `overflowPx=0`, `imgs=12, broken=0`, `consoleErrors=0`, `badResponses=0`).

---

## 5. Commit ID

- **Commit code, Migration `0088` & Suite `#72`:** `61a7508`
- **Commit schema SSOT & ban deploy:** `8277ded`

---

## 6. Lenh Khoi Phuc (`Rollback`)

```powershell
# Luu y: Migration 0088 chi them cot NULLable va index (tuong thich nguoc). Neu can hoan tac code Wave 1:
git revert 8277ded 61a7508
cmd /c "set CLOUDFLARE_API_TOKEN=&& npm run build && node scripts/deploy-all.mjs"
```
