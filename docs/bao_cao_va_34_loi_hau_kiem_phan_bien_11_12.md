# Bao Cao Khac Phuc Toan Dien 34 Hang Muc Hau Kiem Phan Bien Toi 11/12/2026 (`P0-1..2`, `P1-1..13`, `P2-1..16`, `LOW-1..3`, Migration `0087`, SHA `a62c624`, 11/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Commit ma nguon san xuat dang chay Live (`X-Build-Id`)**: **`a62c624`** (`a62c6243ef6e9831f183d0860bb5bc3ca48ae41c` — trien khai dong thoi tren `https://universal-mall-shop.pages.dev` [`54f98ac3`], `https://admin-universal-mall.pages.dev` [`93ce7061`], Cron Worker `https://d1-billing-guard-worker.synqpe.workers.dev` [Version `9f846ef7-bea0-4da0-8a76-35e38493152e`], va Migration D1 `0087_audit_hot_indexes_v1` [`87/87` migrations, `157` bang / `298` index]).
> **Bang chung dem may & kiem chung UTF-8 trong repo**: [`docs/release_metrics_a62c624.json`](release_metrics_a62c624.json) · [`docs/release_verification_summary.json`](release_verification_summary.json) · [`docs/cold_review_a62c624.md`](cold_review_a62c624.md) · [`docs/hot_query_plans_a62c624.log`](hot_query_plans_a62c624.log) · [`docs/d1_migration_verify.log`](d1_migration_verify.log) · [`docs/tsc_ratchet_a62c624.log`](tsc_ratchet_a62c624.log) · [`docs/log_hygiene_a62c624.log`](log_hygiene_a62c624.log) · [`docs/deploy_all_a62c624.log`](deploy_all_a62c624.log) · [`docs/deploy_worker_a62c624.log`](deploy_worker_a62c624.log) · [`docs/verify_pages_release_a62c624.log`](verify_pages_release_a62c624.log) · [`docs/verify_policy_links_a62c624.log`](verify_policy_links_a62c624.log) · [`docs/live_security_probes_a62c624.log`](live_security_probes_a62c624.log) · [`docs/live_api_audit_a62c624.log`](live_api_audit_a62c624.log) · [`docs/browser_qa_a62c624.log`](browser_qa_a62c624.log).

---

## 1. Nguyen Nhan Goc Re & Pham Vi Khac Phuc (`Root Cause & Scope`)

Dot hau kiem phan bien toi `11/12/2026` tren 6 cum phat hanh (`07713b0 → 00a5647`) da xac minh thuc te 34 hang muc can khac phuc (`2 P0`, `13 P1`, `16 P2`, `3 LOW`), duoc chia ranh gioi tep doc lap cho 3 nhom tac gia thuc hien song song (bao toan 100% `Pine Game Store` o trang thai `ACTIVE`, `0` chinh sua `apps/scamer/**`, `0` dung toi tep `GEMINI.md` co san):

1. **Cum 1 — Edge Guard, Cau Dao D1, Rate Limit & `/api/sync` (`P0-1`, `P0-2`, `P1-1..5`, `P2-4..8`):**
   - `isKillSwitchExemptRequest` mien tru vo dieu kien moi duong dan tren host `admin-*` va moi URL khop duoi file tinh (khong kiem `!lowerPath.startsWith('/api/')`), cho phep goi `GET /api/sync` qua mien Admin hoac `/api/products/probe.png` vuot Cau Dao D1 (`P0-1`); dong thoi chan `503` toan bo `POST` webhook thanh toan/van don/postback/Telegram khi cau dao bat (`P0-2`).
   - `edge_rate_limit_service.ts` dung chung 1 `Map` FIFO (`5.000` bucket) khien `X-Api-Key` gia day bay khoa `429` cua `POST /api/auth/login` va tin `X-Forwarded-For` khi thieu `CF-Connecting-IP` (`P1-1`); `/api/sync` mo tran kep cho header xac thuc gia kem `?fresh=1` (`P1-2`); `/api/health` nam truoc Edge Rate Limiter va goi D1 + KV truc tiep khong cache kem ro timer (`P1-3`).
   - `getD1GuardConfig` nuot loi doc KV ve `DEFAULT_D1_GUARD_CONFIG` (`AUTO`, tu tat cau dao `FORCE_ON`, `P1-4`); giao ky thang moi gap loi GraphQL lam ket `503` bang so dong thang cu va khoa cung `billing_cycle_day <= 28` (`P1-5`); nang nguong `AUTO` cham toi 15 phut (`P2-4`); Worker `/run-now` chap nhan `CRON_SECRET < 16` va tra `200` ca khi loi GraphQL (`P2-5`); thieu Edge Rate Limit cho cac tuyen ghi/xac thuc (`P2-6`); `/api/sync` thieu header `Vary` va gui `CDN-Cache-Control: public` (`P2-7`); `dataService`/`adminDataService` thieu bu `/api/games` khi `games_omitted: true` va khong xu ly ro `401/403` (`P2-8`).
2. **Cum 2 — Deal Hunter, Tu Duyet Gian Hang, RBAC & Migration `0087` (`P1-6..10`, `P2-1..2`, `P2-9..11`, `LOW-1..2`):**
   - Webhook Deal Hunter chan `409` tren postback 2 pha `PENDING → APPROVED/CANCELLED` va luu `CANCELLED` thanh `PENDING` (`P1-6`); `createPendingDealHunterConversion` bo qua trang thai be mat cua shop con `SELLER_CUSTOM` (`P1-7`); `GET /api/deal-hunter/my-cashback` thieu gioi han toc do (`P2-1`); doc than request & truy van D1 truoc khi kiem tra header chu ky/kich thuoc `64 KB` (`LOW-1`).
   - `POST /api/seller` cho phep lach `risk_score=0` khi bo trong SDT/STK hoac goi qua `USER_API_KEY`, va `assessShopRisk` fail-open khi D1 loi (`P1-8`); `mission_service.ts` nang cung `key_system_master` sang `OWNER_MASTER` bat chap scope bi ha va `seller-config.ts` ghi de tat co tu duyet khi loi doc D1 (`P1-9`); shop `SUSPENDED` tu gui lai ve `PENDING`, thieu giao dich nguyen tu chong trung STK/slug (`P1-10`); duyet tay giu nguyen nhan `AUTO` (`P2-2`).
   - `audit-hot-query-plans.mjs` luoc bo `COALESCE(sp.is_featured, 0) DESC` gay bao xanh gia (`P2-9`); thieu 5 composite index cho cac truy van nong Deal Hunter (`P2-10`, `LOW-2`); `verify-and-apply-d1-migrations.mjs` chup cot truoc batch nen de bo sot index khi nang cap gop (`P2-11`).
3. **Cum 3 — Storefront, Admin UI & 6 Ngon Ngu (`P1-11..13`, `P2-3`, `P2-12..16`, `LOW-3`):**
   - `StoreView.tsx` & `productPackageUtils.ts` dung `p.stock_quantity` tho cap cha thay vi `getProductTotalStock(p)` (`P1-11`) va thieu `max(created_at)` cua goi con (`P2-12`); `UserProfileModal.tsx` sot 23 bieu thuc `isEn ?` ro tieng Viet sang `/zh|/lo|/th|/ru` (`P1-12`); nut chuong Thong bao `mall-notifications-btn` bi an `hidden sm:flex` tren Mobile `390×844` (`P1-13`).
   - 4 tep UI moi chua ghi danh `IN_SCOPE_UI_FILES` va trung nhan `Suite #67` (`P2-3`); `ProductDetailModal.tsx` thieu chuan hoa `sellerId`/`sellerSlug` cho nut `Chat` (`P2-13`), 3 nut CTA Desktop `flex-1` thieu `min-w-0` va dung `realStock` thay `packages.length` (`P2-14`); `sellerIndustries.ts` ro tieng Viet tren `/zh|/lo|/th|/ru` va `zh.json` dich sai `"老虎机"`/`"0 年代"` (`P2-15`); `AutomationCenterModule` giu nen toi/mo ta VI va `/a-z` can chu cai nen chong o xam + dieu huong `/giveaways` khi game khong co san pham (`P2-16`); splash `#app-preloader` & `AdminSidebar` dung `/logo.webp`, `/san-gia` thieu `pb-20` va URL Shopee toan so lay so lam ten (`LOW-3`).

---

## 2. Danh Sach 55 Tep Da Can Thiep & Bien Ban Phan Bien Ngu Canh Lanh (`Modified Files`)

### 2.1. Ket Qua 2 Vong Phan Bien Doc Lap (`audit-reviewer`)

Bien ban chi tiet 2 vong phan bien doc lap ngu canh lanh (`Zero-Edit Reviewer`) duoc luu tai [`docs/cold_review_a62c624.md`](cold_review_a62c624.md) — Vong 1 ghi nhan toan bo **8 diem (3 P0 / 3 P1 / 1 P2 / 1 LOW)** (`CR-P0-1` double-slash bypass `//api/*`, `CR-P0-2` unsigned webhook D1 burn khi Kill Switch bat, `CR-P0-3` tran gioi han 8,191 ky tu CLI Windows trong `verify-and-apply-d1-migrations.mjs`, `CR-P1-1..3` 6 bo test hoi quy cu lech hop dong moi, `CR-P2-1` ro nhan nganh tieng Viet trong `ProductDetailModal`/`UniversalMallView` tren `/zh/store`, `CR-LOW-1` `28` D1 prepares truoc khi tu choi thieu chu ky webhook Deal Hunter) va Vong 2 xac minh dong sach toan bo **8 diem (3 P0 / 3 P1 / 1 P2 / 1 LOW)**, chot **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`**.

### 2.2. Tom Tat 55 Tep Thay Doi Trong Commit `a62c624` (`54` sua + `1` moi)

1. **Cum Edge Guard / Rate Limit / Sync (`14` tep):**
   - [`functions/services/d1_billing_guard_service.ts`](../functions/services/d1_billing_guard_service.ts), [`workers/d1-billing-guard-worker.ts`](../workers/d1-billing-guard-worker.ts), [`functions/api/admin/d1-guard.ts`](../functions/api/admin/d1-guard.ts), [`functions/services/edge_rate_limit_service.ts`](../functions/services/edge_rate_limit_service.ts), [`functions/_worker.ts`](../functions/_worker.ts), [`functions/api/sync.ts`](../functions/api/sync.ts), [`src/services/dataService.ts`](../src/services/dataService.ts), [`src/admin/services/adminDataService.ts`](../src/admin/services/adminDataService.ts), [`src/admin/modules/D1BillingGuardCard.tsx`](../src/admin/modules/D1BillingGuardCard.tsx), cung 5 bo test: `test_d1_billing_kill_switch.ts` (`11/11`), `test_sync_ratelimit_health.ts` (`11/11`), `test_catalog_epoch_sync.ts` (`93/93`), `test_pr3_kpi_inventory_auth_ui.ts` (`18/18`), `test_hau_kiem_a3f59aa.ts` (`16/16`).
2. **Cum Deal Hunter / Seller Auto-Approve / RBAC / D1 Migration `0087` (`20` tep):**
   - [`functions/migrations/0087_audit_hot_indexes_v1.sql`](../functions/migrations/0087_audit_hot_indexes_v1.sql) *(NEW — 6 composite/expression index nong cho `seller_products` & 4 bang `deal_hunter_*`)*, [`functions/migrations/0085_seller_auto_approve_metadata.sql`](../functions/migrations/0085_seller_auto_approve_metadata.sql), [`functions/migrations/0086_hot_query_composite_indexes.sql`](../functions/migrations/0086_hot_query_composite_indexes.sql), [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql) (`157` bang / `298` index dong bo 100% D1 live), [`scripts/verify-and-apply-d1-migrations.mjs`](../scripts/verify-and-apply-d1-migrations.mjs), [`scripts/audit-hot-query-plans.mjs`](../scripts/audit-hot-query-plans.mjs).
   - [`functions/services/deal_hunter_service.ts`](../functions/services/deal_hunter_service.ts), [`functions/api/webhooks/deal-hunter/[provider].ts`](../functions/api/webhooks/deal-hunter/%5Bprovider%5D.ts), [`functions/api/deal-hunter/my-cashback.ts`](../functions/api/deal-hunter/my-cashback.ts), [`functions/api/seller/index.ts`](../functions/api/seller/index.ts), [`functions/services/scam_risk_service.ts`](../functions/services/scam_risk_service.ts), [`functions/services/mission_service.ts`](../functions/services/mission_service.ts), [`functions/services/marketplace_service.ts`](../functions/services/marketplace_service.ts), [`functions/api/admin/seller-config.ts`](../functions/api/admin/seller-config.ts), [`functions/api/admin/sellers/[id]/approve.ts`](../functions/api/admin/sellers/%5Bid%5D/approve.ts).
   - 5 bo test: `test_deal_hunter_multi_platform.ts` (`20/20`), `test_seller_auto_approve.ts` (`12/12`), `test_admin_and_user_api_rbac.ts` (`18/18`), `test_hau_kiem_66dfb63.ts` (`9/9`), `test_post_audit_73afb96_2981b5b.ts` (`16/16`).
3. **Cum Storefront / Admin UI / 6 Ngon Ngu (`21` tep):**
   - [`src/components/UserProfileModal.tsx`](../src/components/UserProfileModal.tsx), [`src/components/StoreView.tsx`](../src/components/StoreView.tsx), [`src/utils/productPackageUtils.ts`](../src/utils/productPackageUtils.ts), [`src/components/ProductDetailModal.tsx`](../src/components/ProductDetailModal.tsx), [`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx), [`src/config/sellerIndustries.ts`](../src/config/sellerIndustries.ts), [`index.html`](../index.html), [`src/admin/components/AdminSidebar.tsx`](../src/admin/components/AdminSidebar.tsx), [`src/admin/modules/AutomationCenterModule.tsx`](../src/admin/modules/AutomationCenterModule.tsx), [`src/admin/modules/SellerMarketplaceConfigPanel.tsx`](../src/admin/modules/SellerMarketplaceConfigPanel.tsx), [`src/admin/modules/SellerModerationModule.tsx`](../src/admin/modules/SellerModerationModule.tsx).
   - 6 tep tu dien `src/locales/{vi,en,zh,lo,th,ru}.json` (`5,618 → 5,900` khoa la doi xung `6/6`), [`scripts/check-hardcoded-i18n.cjs`](../scripts/check-hardcoded-i18n.cjs) (`85 → 89` tep UI), va 3 bo test: `test_shopee_ui_facelift.ts` (`Suite #70`, `10/10`), `test_storefront_6_languages.ts` (`8/8`), `test_post_65e387c_refund_shipping_fixes.ts` (`7/7`).

---

## 3. Cac Lenh Kiem Thu & Quy Trinh Phat Hanh Da Thuc Thi (`Tests & Release Pipeline Executed`)

```bash
# 1. Ap dung Migration 0087 len D1 47webdanganh, do EXPLAIN QUERY PLAN 30 query nong & doi chieu schema
node scripts/verify-and-apply-d1-migrations.mjs --remote --log=docs/d1_migration_verify.log
node scripts/audit-hot-query-plans.mjs --out=docs/hot_query_plans_a62c624.log
node scripts/export-d1-schema.mjs

# 2. Chay 10-Gate Clean-Worktree Build-Once tren SHA a62c624
node scripts/run-release-verification.mjs --clean-worktree --out-dir <scratch>/verify_a62c624 --export-dist dist --manifest-out <scratch>/manifest_a62c624.json

# 3. Deploy dong thoi 2 mien Pages (tu clean detached worktree a62c624) + Deploy lai Cron Worker d1-billing-guard-worker
node scripts/deploy-all.mjs --use-verified-dist dist --manifest <scratch>/manifest_a62c624.json --log-file docs/deploy_all_a62c624.log
node node_modules/wrangler/bin/wrangler.js deploy --config wrangler.d1-guard.toml

# 4. Hau kiem Live HTTP, Policy Links, Security Probes, Contract Probes, Headless Chrome CDP & Integrity Gates
node scripts/verify-pages-release.mjs a62c624 --log-file docs/verify_pages_release_a62c624.log
node scripts/verify-policy-links.mjs --expected-sha=a62c624
node scripts/run-live-security-probes.mjs a62c624 --log-file=docs/live_security_probes_a62c624.log
node scripts/update-tsc-baseline.mjs --verify-only --write-log
node scripts/extract-release-metrics.mjs a62c624 --write --require-exact
node scripts/check-docs-logs-utf8.mjs --check-hygiene --sha a62c624 --log-file docs/log_hygiene_a62c624.log
node scripts/check-release-report-integrity.mjs
node scripts/check-rule10-secrets.cjs
```

---

## 4. Ket Qua Kiem Chung Thuc Te (`Verified Results`)

### 4.1. Chi So 10 Cong Clean-Worktree, D1 `0087`, Deploy & Live HTTP Probes (Trich Xuat Tu Dong Tu [`docs/release_metrics_a62c624.json`](release_metrics_a62c624.json))

| Hang Muc Kiem Chung | Ket Qua Thuc Te (`a62c624`) | Tep Bang Chung |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** | **`10/10 PASS`** (`0` failed, `0` skipped, `dirtyFiles=0`, `cleanWorktree=true`) | [`release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1, Pass 2 & Diff-Zero** | `tscPass1=0`; **`tscPass2=1,558 <= 1,558`** (`delta=-43` vs `1,601`, `diffBaseSha="00a5647"`, **`checkedChangedTsFiles=42`**, `perFileDiffZeroPassed=true`, `0` regressions) | [`tsc_check_success.log`](tsc_check_success.log), [`tsc_full_check.log`](tsc_full_check.log), [`tsc_ratchet_a62c624.log`](tsc_ratchet_a62c624.log) |
| **Rule 10 / i18n (`89/89`) / 6-Lang / Hygiene** | `check:rule10=0` (`TOTAL_VIOLATIONS=0`); `check:i18n=0` (**`89/89` tep UI**, `0` vi pham); `check:locale-parity=0` (**`5,900/5,900 × 6`** `vi,en,zh,lo,th,ru`); `check:report-integrity=0`; log hygiene **`checked=196, failed=0`** (`HYGIENE_STRICT_CHECKED=22`, `sha=a62c624`) | [`rule10_secrets_check.log`](rule10_secrets_check.log), [`i18n_check.log`](i18n_check.log), [`locale_parity_check.log`](locale_parity_check.log), [`report_integrity_check.log`](report_integrity_check.log), [`log_hygiene_a62c624.log`](log_hygiene_a62c624.log) |
| **Lean Budgets & Exact Artifact Match** | **`leanMatchesDeployExact=true`**: `index-CW5peUAc.js = 163,913 B (160.07 KiB < 650 KiB)`, **`AdminApp-B-r6D_U2.js = 261,303 B (255.18 KiB < 600 KiB`, du `344.82 KiB`)**, `locale-vi = 329.44 KiB`, `locale-en = 276 KiB`, `zh = 272.43 KiB`, `lo = 553.44 KiB`, `th = 578.53 KiB`, `ru = 479.07 KiB`, **`_worker.js = 8,370,022 B (7.98 MiB <= 10 MiB)`**, `dist = 2,595 files / 78,158,237 B (74.54 MiB)` | [`lean_check.log`](lean_check.log), [`release_metrics_a62c624.json`](release_metrics_a62c624.json) |
| **Full Regression Suites (`70/70`)** | **`70/70` bo PASS** (**`385` `✅` + `22` `✓` = `407` pass markers**, `0` failed) + `cartRiskBrowser` PASS | [`test_suite_full.log`](test_suite_full.log), [`cart_risk_browser.log`](cart_risk_browser.log) |
| **Remote D1 Migration `0087` & Hot Queries** | **`schema_migrations total=87`** (`has_0087=true`, `hot_idx_0086=28/28`, **`hot_idx_0087=6/6`**, `D1_MIGRATE_VERIFY_EXIT=0`); `schema/d1_prod_schema.sql` khop 100% D1 live (`157` bang / `298` index); **`EXPLAIN QUERY PLAN` 30 query nong**: **`FULL_SCAN=0`**, `TEMP_BTREE=1` (chi `MULTI-INDEX OR` cu tren `seller_orders`), **`INDEX_OPTIMIZED=29/30`** (`6/6` query moi `0087` dat `INDEX_OPTIMIZED`) | [`d1_migration_verify.log`](d1_migration_verify.log), [`hot_query_plans_a62c624.log`](hot_query_plans_a62c624.log) |
| **Dual Pages + Cron Worker Deploy** | `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true` (`2,595/2,595`, `digest=391e41b80a3bf158...`), Shop `https://54f98ac3.universal-mall-shop.pages.dev`, Admin `https://93ce7061.admin-universal-mall.pages.dev` (`130` uploaded), **`DEPLOY_ALL_EXIT=0`**; Cron Worker `d1-billing-guard-worker` Version **`9f846ef7-bea0-4da0-8a76-35e38493152e`** (`42.29 KiB / gzip 11.43 KiB`, `*/15 * * * *`, `WORKER_DEPLOY_EXIT=0`) | [`deploy_all_a62c624.log`](deploy_all_a62c624.log), [`deploy_worker_a62c624.log`](deploy_worker_a62c624.log) |
| **Live Pages, Policy, Security & API Probes** | `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=a62c624` ca 2 mien, `shop_d1_ms: 0–7 ms [7,0,0,0,0]`, `admin_d1_ms: 0–9 ms [9,0,0,0,0]` — 4s healthy memoization hoat dong live); **`36/36`** policy routes `200 OK`; Live HTTP Security Probes **`8/8 PASS`** (`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `SHOP_X_BUILD_ID=a62c624`, `ADMIN_X_BUILD_ID=a62c624`, `LIVE_SECURITY_PROBES_EXIT=0`); Live API Contract Probes **`9/9 PASS`** (Cron Worker `/health` `200 OK`, `/api/sync` co du `Vary` + `CDN-Cache-Control: no-store` + `public, max-age=60, stale-while-revalidate=300` + `192,604 B`, `X-Api-Key` sai tra `HTTP 401` + `private, no-cache, no-store, must-revalidate`, Deal Hunter unsigned POST tra `401`, `/mall-logo.svg` `1,174 B`, `0` `.style.*` trong `index.html`) | [`verify_pages_release_a62c624.log`](verify_pages_release_a62c624.log), [`verify_policy_links_a62c624.log`](verify_policy_links_a62c624.log), [`live_security_probes_a62c624.log`](live_security_probes_a62c624.log), [`live_api_audit_a62c624.log`](live_api_audit_a62c624.log) |

### 4.2. Kiem Chung Truc Quan Live Headless Chrome CDP (`13/13 PASS`, `CONSOLE_ERRORS=0`)

> **Ghi chu minh bach cong cu trinh duyet (`GEMINI.md` Rule 1)**: Phien worker phat hanh khong gan MCP server `chrome-devtools`, do do toan bo kiem chung live duoc chay truc tiep bang **Headless Chrome CDP (`chrome.exe`)** tren `https://universal-mall-shop.pages.dev` va `https://admin-universal-mall.pages.dev` qua `1366×768`, `1280×720`, `390×844` va du `6` ngon ngu (`vi, en, zh, lo, th, ru`); dong thoi `UserProfileModal` (5 tab × 5 ngon ngu quoc te) va Admin `#/automation-center` Light Mode + `D1BillingGuardCard` `503` da duoc xac minh truc tiep tren Chrome CDP boi `audit-reviewer` ([`docs/cold_review_a62c624.md`](cold_review_a62c624.md)).

- **Ket qua do live ([`docs/browser_qa_a62c624.log`](browser_qa_a62c624.log))**: **`13/13 PASS`, `CONSOLE_ERRORS=0`, `BROWSER_QA_EXIT=0`**:
  - **Mobile `390×844` `/` (`P1-13`)**: `[data-testid="mall-notifications-btn"]` hien thi `32×32px` voi vung cham mo rong `44×44px` (`hitMatch=true`), click chuot that mo `#mall-notif-popover` (`popoverOpened=true`), `overflowPx=0`, `0` anh vo.
  - **Mobile `390×844` `/store` (`P1-11`)**: Bo loc `Con hang` (`inStockOnly`) loc truc tiep tren the san pham (`beforeCards=3`, `afterCards=3`), `overflowPx=0`, `0` anh vo.
  - **Desktop `1366×768` `ProductDetailModal` (`P2-14`)**: Hien thi chinh xac `"1 goi co san"`, 3 nut CTA `flex-1 min-w-0` dat `maxBtnOverflowPx=0`, `pageOverflowPx=0`.
  - **Desktop `1366×768` `/zh/store` & `ProductDetailModal` (`P2-15`, `CR-P2-1`)**: `0` `"老虎机"`, `0` `"0 年代"`, nhan nganh hien thi `"数码电子与配件"` ca tren the lan ben trong modal (`modalLeaksViIndustry=false`, `modalHasZhIndustry=true`), chunk CDN live `zh-BPDlD7dV.js` (`278,967 B`) chua du `userProfile` (`P1-12`) va `sellerIndustries`.
  - **Desktop `1366×768` `/en/store`, `/lo/store`, `/th/store`, `/ru/store`**: `overflowPx=0`, `0` anh vo, `0` ro nhan nganh VI, `0` `"0С"`.
  - **Desktop `1366×768` `/san-gia` (`LOW-3`)**: `[data-testid="deal-hunter-shell"]` dat `paddingBottomPx=80` (`pb-20`), URL `https://shopee.vn/product/123456/7890123` khong hien thi ten thuan so `"123456"`, `overflowPx=0`.
  - **Desktop `1366×768` `/a-z` (`P2-16`)**: `593` the game hien thi muot (`0` anh vo, `overflowPx=0`).
  - **Laptop `1280×720` `admin-universal-mall.pages.dev/admin`**: `overflowPx=0`, `0` anh vo, `0` `/logo.webp`.

### 4.3. Bo Bang Chung Truc Quan WebP Da Nen (`<= 350 KB`, Luu Trong Repo)

- [`live_a62c624_mobile_bell_popover_390x844.webp`](visual_evidence/remediation_34_findings_11_12/live_a62c624_mobile_bell_popover_390x844.webp) (`94,652 B` / `92.43 KiB` — Mobile `390×844` `/` hien nut chuong Thong bao `44×44px` & mo `#mall-notif-popover`)
- [`live_a62c624_modal_cta_pc_1366x768.webp`](visual_evidence/remediation_34_findings_11_12/live_a62c624_modal_cta_pc_1366x768.webp) (`53,552 B` / `52.30 KiB` — Desktop `1366×768` `ProductDetailModal` hien `"1 goi co san"` & 3 nut CTA `min-w-0` `0px` tran)
- [`live_a62c624_zh_store_pc_1366x768.webp`](visual_evidence/remediation_34_findings_11_12/live_a62c624_zh_store_pc_1366x768.webp) (`75,140 B` / `73.38 KiB` — Desktop `1366×768` `/zh/store` hien `"数码电子与配件"`, `0` `"老虎机"` / `"0 年代"`)
- [`live_a62c624_zh_modal_1366x768.webp`](visual_evidence/remediation_34_findings_11_12/live_a62c624_zh_modal_1366x768.webp) (`50,866 B` / `49.67 KiB` — Desktop `1366×768` `/zh/store` `ProductDetailModal` dich sach `"数码电子与配件"`, `0` ro VI)
- [`live_a62c624_ru_store_1366x768.webp`](visual_evidence/remediation_34_findings_11_12/live_a62c624_ru_store_1366x768.webp) (`77,098 B` / `75.29 KiB` — Desktop `1366×768` `/ru/store` hien thi tieng Nga sach, `0px` tran)
- [`live_a62c624_san_gia_pc_1366x768.webp`](visual_evidence/remediation_34_findings_11_12/live_a62c624_san_gia_pc_1366x768.webp) (`64,140 B` / `62.64 KiB` — Desktop `1366×768` `/san-gia` co `pb-20` & giai ma URL Shopee sach)
- [`live_a62c624_az_directory_pc_1366x768.webp`](visual_evidence/remediation_34_findings_11_12/live_a62c624_az_directory_pc_1366x768.webp) (`77,278 B` / `75.47 KiB` — Desktop `1366×768` `/a-z` `593` the game sac net, `0` anh vo)
- [`live_a62c624_admin_gate_1280x720.webp`](visual_evidence/remediation_34_findings_11_12/live_a62c624_admin_gate_1280x720.webp) (`20,318 B` / `19.84 KiB` — Laptop `1280×720` `admin-universal-mall.pages.dev/admin`, `0px` tran, `0` `/logo.webp`)

---

## 5. Commit ID & Thong Diep Luu Trang Thai On Dinh (`Commit Hash`)

- **Commit ma nguon san xuat dang chay Live (`X-Build-Id`)**: **`a62c624`** (`a62c6243ef6e9831f183d0860bb5bc3ca48ae41c`) — `fix(audit): remediate 34 platform findings + 8 cold-review items across Edge guard, D1/DealHunter/Seller, Migration 0087 & 6-locale UI`

---

## 6. Lenh Khoi Phuc An Toan (`Rollback Method`)

> Migration `0087_audit_hot_indexes_v1` chi bo sung `6` chi muc phu tang toc (`CREATE INDEX IF NOT EXISTS`, hoan toan khong sua/xoa bang hay du lieu), vi vay hoan tac ma nguon ung dung va Worker an toan tuyet doi ma khong can dung toi du lieu D1 `47webdanganh`:

```bash
git revert a62c624
git push origin main
cmd /c "set CLOUDFLARE_API_TOKEN=&& npm run deploy:all"
node node_modules/wrangler/bin/wrangler.js deploy --config wrangler.d1-guard.toml
```
