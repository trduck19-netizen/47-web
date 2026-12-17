# Bao Cao Phat Hanh: Gioi Han Gian Hang 5 Trang Thai, Han Muc 5/4 & 20/9, Tu Kich Hoat Clock 7 Ngay, Tu Duyet Gia Han Promo Bang AI + Audit Hau Kiem 48h (12/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Ma phat hanh (Target SHA)**: `cedaf50` (tren chuoi `b4b1a49` → `2693ea6` → `a1e92cb` → `9434763` → `cedaf50`) · **So lieu chuan hoa**: [`docs/release_metrics_cedaf50.json`](release_metrics_cedaf50.json) · **Trang thai cong kiem tra**: `10/10` Clean-Worktree PASS (`DIRTY_FILES=0`, `0` skipped) · **Live**: `PRODUCTION_VERIFY_EXIT=0`

---

## 1. Nguyen nhan goc re & Pham vi nghiep vu (Root Cause & Scope)

Truoc ban phat hanh nay, san **Pine Universal Mall** chua co vong doi gian hang phan tang tu dong (`DORMANT` → `TRIAL` → `EXTENDED` → `EXPIRED` / `ACTIVE`), thieu co che cap san gian hang an `DORMANT` khi thanh vien moi dang ky (Email/OAuth) va kich hoat dem nguoc 7 ngay o lan mo ban hoac cau hinh nhan tien dau tien, cung nhu thieu quy trinh gia han thoi gian dung thu tu dong bang bai dang quang ba kem hau kiem chong gian lan sau 48 gio:

1. **Vong doi gian hang 5 trang thai & cap san `DORMANT` khong lam rac cho cong khai**:
   - Moi thanh vien moi dang ky qua Email (`POST /api/auth/register`) hoac Google OAuth (`authenticateWithGoogle` khi `auto_provision_default_shop_on_register=true`) can duoc tao san 1 gian hang `DORMANT` (`is_auto_provisioned=1`, `trial_clock_started_at=NULL`, `expires_at=NULL`) nhung **an tuyet doi** khoi `/api/products`, `/api/stores/:slug` va toan bo danh muc cong khai (`d1_service.ts` / SQL `status IN ('ACTIVE','APPROVED','TRIAL')`).
   - Khi nguoi ban nop ho so nang cap qua `POST /api/seller`, he thong phai nang cap tai cho chinh dong `DORMANT` do (`201`, giu duy nhat 1 `sellers.id` moi `owner_member_id`).
   - Khi nguoi ban thuc hien **them san pham dau tien** (`POST /api/seller/products`) hoac **cau hinh phuong thuc thanh toan dau tien** (`PUT /api/seller` co ngan hang, `POST /api/seller/sepay`, `POST /api/seller/momo`), `activateDormantSellerClockIfNeeded()` lat nguyen tu `DORMANT → TRIAL` va bat dau dong ho `default_trial_initial_days = 7` ngay (idempotent o cac lan goi sau).

2. **Han muc dong theo tang (`5/4` ↔ `20/9` ↔ `ACTIVE` khong gioi han san pham) & Go tran don dung thu (`default_trial_order_max = 0`)**:
   - Muc `TRIAL` co ban (`<= 30` ngay con lai): toi da **5 san pham**, **4 anh/san pham**, khong con tran don `200` (`default_trial_order_max = 0` — mua ban don `50,000 Core` binh thuong).
   - Tu dong mo khoa **tang `EXTENDED`** ngay khi `remaining_days > 30` (`trial_extended_threshold_days = 30`): **20 san pham**, **9 anh/san pham**.
   - Neu thoi han tut ve `<= 30` ngay (hoac Admin ha `max_products_override` / `max_images_per_product_override`), cac san pham va anh dang co van duoc giu nguyen (cho phep sua/giam anh), chi chan tao moi hoac them anh vuot qua han muc moi (`PRODUCT_LIMIT_REACHED`, `MAX_IMAGES_EXCEEDED`).
   - 4 gian hang `ACTIVE` hien huu — bao gom **Pine Game Store** (`sel_1796908804351_w5l85`) — giu nguyen `status='ACTIVE'`, `expires_at=NULL`, `is_auto_provisioned=0` (`max_products=0` khong gioi han, `max_images_per_product=10`).

3. **Tu duyet gia han bang bai dang quang ba (`PUM-XXXXXX`) + AI cham diem + Rolling Cap 60 ngay + Audit hau kiem 48 gio**:
   - Cung cap `GET/POST /api/seller/promo-extensions` sinh ma xac thuc `PUM-XXXXXX`, tao 3 mau bai dang mau theo ngon ngu (`vi`/`en`), tiep nhan URL TikTok (oEmbed), YouTube (metadata + trang chi tiet) va bai viet Blog/Web.
   - Tang 1 chan som: thieu ma `PUM-XXXXXX`, tu tro domain san, Facebook/Instagram login wall (`PLATFORM_LOGIN_WALL_UNSUPPORTED`), trung URL (`normalized_url_hash`), vuot gioi han gian hang moi tac gia (`promo_max_shops_per_author = 2`, `AUTHOR_SHOP_CAP_EXCEEDED`), va nghi ngo prompt injection (`PROMPT_INJECTION_DETECTED`).
   - Tang 2 cham diem lai (`HYBRID_AI` qua Gemini + `RULE_FALLBACK` tat dinh khi thieu khoa AI): tu choi bai `< 40` diem, quy doi `3 / 5 / 7 / 10 / 14` ngay theo nguong diem, cong don nguyen tu va chan tran cuon `now + 60 ngay` (`promo_max_cap_days = 60`).
   - Khi het han (`expires_at <= now`), `POST /api/seller-orders`, `POST /api/seller-orders/multi` va `pay-core` chan don moi bang `403 SELLER_TRIAL_EXPIRED`, cron `/api/cron/billing-sweep` chuyen `TRIAL → EXPIRED` (giu nguyen rut tien & `autoReleaseDueEscrow`), va nop bai promo hop le tu mo khoa lai `EXPIRED → TRIAL`.
   - Cron 48 gio `auditApprovedPromoSubmissions()` hau kiem lien ket da duyet: tra `404` hoac mat ma `PUM-XXXXXX` se thu hoi so ngay da cong va cong gay (`promo_abuse_strikes`, gay thu 3 khoa vinh vien tinh nang promo `promo_extension_banned=1`); loi tam thoi `503` duoc len lich thu lai khong phat oan; canh bao `3d`, `24h`, `downgrade_30d`, `expired` chong gui trung qua `seller_billing_alert_logs`.

4. **Pham vi bao toan**: Khong chinh sua `apps/scamer/**`, `functions/services/cart_service.ts`, `key_system_master`, bang Scamer hay `GEMINI.md` (giu nguyen trang unstaged tren workspace).

---

## 2. Tep da sua & Bo sung (`42` tep qua `2693ea6`, `a1e92cb`, `9434763`, `cedaf50`)

1. **Migration D1 & Loi nghiep vu Backend (`22` tep trong `9434763`)**:
   - [`functions/migrations/0089_seller_quotas_and_promo_extension_v1.sql`](../functions/migrations/0089_seller_quotas_and_promo_extension_v1.sql): Bo sung 7 cot tren bang `sellers` (`is_auto_provisioned`, `trial_clock_started_at`, `expires_at`, `max_products_override`, `max_images_per_product_override`, `promo_abuse_strikes`, `promo_extension_banned`), `idx_sellers_status_expires`, bang `seller_promo_codes` va `seller_promo_submissions` kem 4 chi muc & ban ghi `schema_migrations`.
   - [`functions/services/seller_lifecycle_service.ts`](../functions/services/seller_lifecycle_service.ts) (`997` dong) & [`functions/services/seller_promo_extension_service.ts`](../functions/services/seller_promo_extension_service.ts) (`2,406` dong): Toan bo may trang thai vong doi, han muc dong, canh bao chong trung, xac thuc URL 2 tang, cham diem lai + `RULE_FALLBACK`, gia han `now + 60d`, va audit hau kiem 48 gio.
   - [`functions/services/marketplace_service.ts`](../functions/services/marketplace_service.ts), [`functions/services/google_auth_service.ts`](../functions/services/google_auth_service.ts), [`functions/api/auth/register.ts`](../functions/api/auth/register.ts), [`functions/api/cron/billing-sweep.ts`](../functions/api/cron/billing-sweep.ts), [`functions/_worker.ts`](../functions/_worker.ts): Tich hop cau hinh mac dinh moi (`default_trial_order_max=0`), cap san `DORMANT`, sweep het han + audit 48h va dinh tuyen API moi.
   - Endpoints Seller/Admin/Order (`13` tep): [`functions/api/seller/index.ts`](../functions/api/seller/index.ts), [`functions/api/seller/products/index.ts`](../functions/api/seller/products/index.ts), [`functions/api/seller/products/[id].ts`](../functions/api/seller/products/%5Bid%5D.ts), [`functions/api/seller/sepay/index.ts`](../functions/api/seller/sepay/index.ts), [`functions/api/seller/momo/index.ts`](../functions/api/seller/momo/index.ts), [`functions/api/seller/promo-extensions/index.ts`](../functions/api/seller/promo-extensions/index.ts), [`functions/api/seller-orders/index.ts`](../functions/api/seller-orders/index.ts), [`functions/api/seller-orders/multi.ts`](../functions/api/seller-orders/multi.ts), [`functions/api/seller-orders/multi/[id]/pay-core.ts`](../functions/api/seller-orders/multi/%5Bid%5D/pay-core.ts), [`functions/api/admin/seller-config.ts`](../functions/api/admin/seller-config.ts), [`functions/api/admin/sellers/[id]/quotas.ts`](../functions/api/admin/sellers/%5Bid%5D/quotas.ts), [`functions/api/admin/promo-extensions/index.ts`](../functions/api/admin/promo-extensions/index.ts), cung [`scripts/verify-and-apply-d1-migrations.mjs`](../scripts/verify-and-apply-d1-migrations.mjs) & [`src/config/sellerIndustries.ts`](../src/config/sellerIndustries.ts).

2. **Giao dien Seller Portal, Admin & Tu dien 6 Ngon Ngu (`16` tep trong `2693ea6` & `a1e92cb`)**:
   - [`src/components/seller/SellerPromoExtensionPanel.tsx`](../src/components/seller/SellerPromoExtensionPanel.tsx), [`src/components/seller/SellerCenterView.tsx`](../src/components/seller/SellerCenterView.tsx), [`src/components/seller/SellerPortalSidebar.tsx`](../src/components/seller/SellerPortalSidebar.tsx), [`src/components/seller/sellerPortalTheme.ts`](../src/components/seller/sellerPortalTheme.ts) (`ALL_SELLER_TABS` 16 → `17` voi `'promo_extension'`), [`src/components/seller/SellerProductEditorModal.tsx`](../src/components/seller/SellerProductEditorModal.tsx), [`src/components/seller/SellerProductGalleryUploader.tsx`](../src/components/seller/SellerProductGalleryUploader.tsx).
   - [`src/admin/modules/AdminPromoExtensionsPanel.tsx`](../src/admin/modules/AdminPromoExtensionsPanel.tsx), [`src/admin/modules/SellerMarketplaceConfigPanel.tsx`](../src/admin/modules/SellerMarketplaceConfigPanel.tsx), [`src/admin/modules/SellerModerationModule.tsx`](../src/admin/modules/SellerModerationModule.tsx), [`scripts/check-hardcoded-i18n.cjs`](../scripts/check-hardcoded-i18n.cjs) (nang danh sach quet len `91` file UI).
   - `src/locales/{vi,en,zh,lo,th,ru}.json`: Them `110` khoa doi xung `sellerPromo`, sidebar & `adminMarketplace.quotasPromo` (`6,010` khoa la dong bo `6/6` ngon ngu).

3. **Kiem thu tich hop, Schema SSOT & Dang ky Suite `#76` (`4` tep trong `cedaf50`)**:
   - [`scripts/tests/test_seller_quotas_and_promo_extension.ts`](../scripts/tests/test_seller_quotas_and_promo_extension.ts) (**Suite #76**, `T1..T9` tren `createProdSchemaD1Harness()`), [`scripts/tests/test_seller_portal_standalone.ts`](../scripts/tests/test_seller_portal_standalone.ts) (cap nhat `17` tab + roundtrip `#/promo-extension` / `#/gia-han`), [`package.json`](../package.json) (`test:seller-quotas-promo` trong chuoi `test`), [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql) (xuat moi tu remote D1 `47webdanganh`: `159` bang / `307` chi muc / `129,556 B` / `0` `INSERT INTO` leaks).

---

## 3. Kiem thu da chay

1. **Chuoi kiem thu don vi, tich hop & Wrangler E2E cuc bo (`npm test`: `76/76` bo PASS)**:
   - Chay **Suite #76** (`npm run test:seller-quotas-promo`, `9/9` checks `T1..T9` kiem chung ca truoc va sau khi xuat lai `schema/d1_prod_schema.sql`) va toan bo `76` suite (`421` `✅` + `22` `✓` = `443` pass markers, `0` failed), gom ca `test:e2e-wrangler-messages` (`14/14` PASS) va `test:e2e-wrangler-trust` (`SUMMARY: ALL E2E WRANGLER TRUST & MIGRATION CHECKS PASSED`).
2. **10 Cong Xac Minh Phat Hanh Clean-Worktree (`run-release-verification.mjs --clean-worktree --ratchet` tren `cedaf50`)**:
   - Chay tren worktree git tach roi sach (`DIRTY_FILES=0`) qua 10 cong: `tscPass1`, `tscPass2` + `--ratchet`, `check:rule10`, `check:i18n`, `check:locale-parity`, `check:lean` + `build --require-clean`, `npm test` (`76/76`), `test:cart-risk-browser`, `check:report-integrity`, `check:utf8-logs`.
3. **Ap dung D1 `0089`, Build-Once Dual Deploy & Kiem chung Production Live chi doc (`0` ghi du lieu thu len D1 live)**:
   - Chay `node scripts/verify-and-apply-d1-migrations.mjs --remote` (`89/89`), doi chieu `wcg_marketplace_config_v1` & `Pine Game Store`, xuat `schema/d1_prod_schema.sql`.
   - Deploy Build-Once qua `--use-verified-dist` + `--manifest` tu worktree sach `cedaf50`.
   - Chay `verify-pages-release.mjs cedaf50`, `verify-policy-links.mjs --expected-sha=cedaf50`, `run-live-security-probes.mjs cedaf50`, `promo_quotas_live_probes` (`HTTP` + remote D1 chi doc), va **Headless Chrome CDP** (phuong an du phong minh bach theo `GEMINI.md §1` do MCP `chrome-devtools` chua duoc mount trong phien) tren `/`, `/en/`, `/seller`, `/en/seller` (Desktop `1366×768` + `F5` & Mobile `390×844`).

---

## 4. Ket qua thuc te

Toan bo so lieu duoi day duoc trich xuat truc tiep tu [`docs/release_metrics_cedaf50.json`](release_metrics_cedaf50.json) va cac log UTF-8 luu trong `docs/`:

- **10/10 Cong Clean-Worktree tren `cedaf50` ([`docs/release_verification_summary.json`](release_verification_summary.json), `DIRTY_FILES=0`, `0` skipped)**:
  - **TypeScript**: `tscPass1=0`; `tscPass2=1,550 <= 1,601` (`delta=-51` so voi `1,601`, `delta=-62` so voi `1,612`; `diffBaseSha="b4b1a49"`, `checkedChangedTsFiles=78`, `perFileDiffZeroPassed=true`, `0` hoi quy, siet tran `1,551 → 1,550`, [`docs/tsc_ratchet_cedaf50.log`](tsc_ratchet_cedaf50.log)).
  - **An toan khoa & Da ngon ngu**: `check:rule10=0` (`TOTAL_VIOLATIONS=0`, [`docs/rule10_secrets_check.log`](rule10_secrets_check.log)); `check:i18n=0` (`91` file UI quet sach, `0` chuoi tieng Viet ghi cung ngoai tu dien, [`docs/i18n_check.log`](i18n_check.log)); `check:locale-parity=0` (`6,010/6,010` khoa la doi xung qua `vi, en, zh, lo, th, ru`, `0` loi, [`docs/locale_parity_check.log`](locale_parity_check.log)).
  - **Lean Budget & Parity (`leanMatchesDeployExact=true`)**: `index-Cau_M45_.js = 163,913 B / 160.07 KiB`, `AdminApp-BlbX-Au4.js = 263,309 B / 257.14 KiB < 600 KiB` (du `351,091 B / 342.86 KiB`), `locale-vi-CoXb0BNo.js = 344,446 B / 336.37 KiB`, `locale-en-mbGaiJrD.js = 288,553 B / 281.79 KiB`, `zh-BYN_-3Yf.js = 284,980 B / 278.3 KiB`, `lo-YSYjM0Zf.js = 578,486 B / 564.93 KiB`, `th-BNqsQjiX.js = 604,306 B / 590.14 KiB`, `ru-DoD1H-3N.js = 499,658 B / 487.95 KiB`, `_worker.js = 8,705,603 B / 8.3 MiB`, `dist = 2,597 files / 78,627,155 B / 74.98 MiB` (SHA-256 manifest digest `dce5e48e795da140d72f5c0d5ef50dd65306bb1fd3798956d371e76b96ccff85`, [`docs/lean_check.log`](lean_check.log), [`docs/build_success.log`](build_success.log)).
  - **Regression & Guardrails**: `npm test` `76/76` bo PASS (`421` `✅` + `22` `✓` = `443` pass markers, `0` failed, [`docs/test_suite_full.log`](test_suite_full.log)), `cartRiskBrowser=PASS` ([`docs/cart_risk_browser.log`](cart_risk_browser.log)), `trust_visual_check=PASS` ([`docs/trust_visual_check.log`](trust_visual_check.log)), `check:report-integrity=0` ([`docs/report_integrity_check.log`](report_integrity_check.log)), `utf8LogGuard=0` (`checked=11, failed=0` cong verify trong [`docs/utf8_log_guard.log`](utf8_log_guard.log); `checked=237, failed=0` trong [`docs/log_hygiene_cedaf50.log`](log_hygiene_cedaf50.log)).
- **Dual-Pages Deploy & Remote D1 `89/89` ([`docs/deploy_all_cedaf50.log`](deploy_all_cedaf50.log))**:
  - `DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true`, `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations total=89`, `has_0089=true`, `has_0089_state=true`), `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`.
  - `universal-mall-shop`: `https://7e13516f.universal-mall-shop.pages.dev` (`Uploaded 130 files`, `2464 already uploaded`).
  - `admin-universal-mall`: `https://0bb43c31.admin-universal-mall.pages.dev` (`Uploaded 130 files`, `2464 already uploaded`).
- **Live Read-Only Probes & Headless Chrome CDP**:
  - [`docs/verify_pages_release_cedaf50.log`](verify_pages_release_cedaf50.log): `PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=cedaf50`, `shop_d1_ms: 0–8 ms`, `admin_d1_ms: 0–9 ms`, `queue_worker_health = 200`.
  - [`docs/verify_policy_links_cedaf50.log`](verify_policy_links_cedaf50.log): `36/36 routes HTTP 200 OK`, `/sitemap.xml` `14/14`, `/api/brand` `200`, Anti-Fake MOIT `0` unofficial BCT badge tokens.
  - [`docs/live_security_probes_cedaf50.log`](live_security_probes_cedaf50.log): `PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`.
  - [`docs/promo_quotas_live_probes_cedaf50.log`](promo_quotas_live_probes_cedaf50.log): `PROMO_QUOTAS_LIVE_PROBES_PASSED=10/10`, `PROMO_QUOTAS_LIVE_PROBES_EXIT=0` (Shop/Admin `/api/health` `200`, 5 tuyen promo/quotas tra `401` khi chua dang nhap; D1 live xac nhan `active_count=4`, `Pine Game Store` `sel_1796908804351_w5l85` o trang thai `ACTIVE`, `expires_at=null`, `is_auto_provisioned=0`; `migrations_total=89`; `default_trial_order_max=0`, `trial_products=5`, `trial_imgs=4`, `trial_days=7`, `ext_threshold=30`, `ext_products=20`, `ext_imgs=9`, `promo_cap=60`).
  - [`docs/browser_qa_promo_quotas_cedaf50.log`](browser_qa_promo_quotas_cedaf50.log): `BROWSER_QA_PASSED=6/6`, `BROWSER_QA_EXIT=0` tren `/` (PC `1366×768` + `F5`, Mobile `390×844`), `/en/` (PC `1366×768` + `F5`, Mobile `390×844`), `/seller` & `/en/seller` (PC `1366×768`); tat ca `overflowPx=0`, `broken=0`, `consoleErrors=0`, `pageErrors=0`, `badResponses=0`. *(Luu y pham vi: trinh duyet headless kiem chung tren man hinh cong khai va vo `/seller` chua dang nhap; toan bo luong nghiep vu co xac thuc `DORMANT`/`TRIAL`/`EXTENDED`/`EXPIRED`, AI promo scoring & audit 48h duoc xac minh day du qua Suite `#76` `9/9` tren `d1_prod_schema.sql` that).*

---

## 5. Commit ID

- **i18n 6 ngon ngu (`110` khoa)**: `2693ea6` — `feat(i18n): add 110 symmetric sellerPromo, sidebar & adminMarketplace.quotasPromo keys across 6 locales`
- **Giao dien Seller Portal & Admin (`10` tep)**: `a1e92cb` — `feat(seller-admin-ui): add dynamic quotas, lifecycle banners, and promo auto-extension UI`
- **Backend Migration `0089`, Vong doi, Quotas & AI Promo (`22` tep)**: `9434763` — `feat(seller): add D1 0089 lifecycle quotas, DORMANT auto-provision, and AI promo auto-extension`
- **Suite `#76`, Schema SSOT & Tich hop (`4` tep — Build/Deploy Target)**: `cedaf50` — `test(seller): Suite #76, Migration 0089 schema SSOT & integration`

---

## 6. Lenh khoi phuc (Rollback)

Khi can hoan tac an toan (khong pha huy lich su Git, khong dong toi du lieu 4 shop `ACTIVE` hien huu va giu nguyen `GEMINI.md`):

```bash
# 1. Tao commit dao nguoc sach ca 4 commit tinh nang theo thu tu nguoc lai
git revert --no-commit cedaf50 9434763 a1e92cb 2693ea6
git commit -m "revert(seller): rollback 0089 lifecycle quotas & promo auto-extension"

# 2. (Tuy chon tren D1 neu can tat hanh vi tuc thi ma khong DROP cot 0089)
# Tat auto_provision_default_shop_on_register=false & promo_auto_approve_enabled=false qua /admin#/seller-config
# hoac trien khai lai ma nguon ban hoan tac bang Build-Once:
node scripts/run-release-verification.mjs --clean-worktree --out-dir docs --export-dist .verified-dist-rollback --manifest-out .verified-dist-manifest.rollback.json
node scripts/deploy-all.mjs --use-verified-dist .verified-dist-rollback --manifest .verified-dist-manifest.rollback.json --log-file docs/deploy_all_rollback.log
```
