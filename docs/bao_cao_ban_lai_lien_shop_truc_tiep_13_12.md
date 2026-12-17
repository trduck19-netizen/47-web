# Bao Cao Trien Khai & Kiem Chung: Doi Soat Lien Shop Truc Tiep (Zero Platform Custody — Migration `0092`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay thuc hien (UTC+7)**: `13/12/2026`
- **Commit code da xac minh & trien khai**: `848ac330` (`848ac33005670f99b914da5a19ae8fbd60b08aa0`, hop nhat tu `de829ac1` + va audit `848ac330`)
- **D1 Database**: `47webdanganh` (`92/92` migrations — da ap dung & xac minh `0092_intershop_affiliate_direct_settlement_v1`)
- **Mien trien khai truc tiep**:
  - Storefront (`universal-mall-shop`): `https://universal-mall-shop.pages.dev` (Deployment moi: `https://9411aed6.universal-mall-shop.pages.dev`)
  - Admin Console (`admin-universal-mall`): `https://admin-universal-mall.pages.dev` (Deployment moi: `https://62f69db9.admin-universal-mall.pages.dev`)

---

## 1. Tom Tat Kien Truc & Thay Doi Chinh (`de829ac1` → `848ac330`)

1. **Migration D1 `0092` & Che Do Doi Soat 2 Chieu (`functions/migrations/0092_intershop_affiliate_direct_settlement_v1.sql`, `functions/services/seller_affiliate_service.ts`)**:
   - Mo rong `seller_affiliate_partnerships` them 5 cot (`settlement_mode`, `reseller_credit_limit_vnd`, `open_reseller_debt_vnd`, `open_supplier_commission_owed_vnd`, `settlement_paused`) va `seller_orders` them 4 cot (`gateway_payee_seller_id`, `affiliate_settlement_mode`, `affiliate_credit_reserved_vnd`, `affiliate_partnership_id`).
   - Tao bang so cai `seller_affiliate_settlements` + 4 index (`idx_sas_debtor_status`, `idx_sas_creditor_status`, `idx_sas_partnership`, `idx_so_gateway_payee_status`) va bat co `affiliate_direct_settlement_enabled = true` trong `system_settings` (`wcg_marketplace_config_v1`) ngay ca khi `platform_wallet_enabled = false`.
   - Ho tro day du 2 che do:
     - `SUPPLIER_DIRECT`: Nguoi mua thanh toan truc tiep qua 4 cong cua NCC Shop A (**SePay**, **MoMo**, **Crypto**, **Alipay**) voi `0%` phi san (`supplierPayout + resellerPayout === sellingPrice`), `0` cham Vi Core; tu dong xuat kho `AUTO_VAULT` tu Shop A va ghi 1 ban ghi so cai `OWED` (`debtor=Shop A`, `creditor=Shop B`) chong trung webhook.
     - `RESELLER_DIRECT`: Nguoi mua thanh toan qua cong cua Shop B trong han muc `reseller_credit_limit_vnd`; dat truoc han muc nguyen tu (`open_reseller_debt_vnd`), qua han muc tra `409 AFFILIATE_RESELLER_CREDIT_LIMIT_EXCEEDED`, het han don giai phong qua `checkAndExpireSellerOrdersD1`, khi thanh toan thanh cong khong cong dup no va tao so cai `OWED` (`debtor=Shop B`, `creditor=Shop A`).
   - Khoa RBAC 2 chieu (`mark-paid` chi danh cho `debtor`, `confirm` chi danh cho `creditor`, `403` cho vai tro sai hoac nguoi ngoai, Admin `void` giai phong cong no mo nguyen tu) va kill-switch Admin `affiliate_direct_settlement_enabled = false` fail-closed `403`.
2. **Dinh Tuyen SePay & Gio Hon Hop (`multi.ts`, `multi/[id].ts`, `gateway-init.ts`, `verify-sepay.ts`, `functions/api/seller/sepay/transactions.ts`, `seller_gateway_shared.ts`)**:
   - Gio hang hon hop tach sach theo `payee_seller_id = COALESCE(gateway_payee_seller_id, seller_id)`.
   - Khac phuc triet de trong commit `848ac330`: `verify-sepay.ts` va luong xu ly ngoai le thu cong `seller/sepay/transactions.ts` truy van don theo `COALESCE(gateway_payee_seller_id, seller_id)` va lay ma kho tu `(effectiveCodeSellerId, effectiveCodeProductId)` cua NCC thay vi `seller_id` cua reseller.
3. **Giao Dien Seller/Admin 6 Ngon Ngu & Suite `#81` (`SellerAffiliateManager.tsx`, `InterShopAffiliateModule.tsx`, `ProductCheckoutModal.tsx`, `CartDrawerModal.tsx`, `src/locales/*.json`, `scripts/tests/test_intershop_affiliate_direct_settlement.ts`)**:
   - Cap nhat dong bo `6,470/6,470` khoa tren `6` ngon ngu (`vi`, `en`, `zh`, `lo`, `th`, `ru`).
   - Cap nhat Suite `#77` & `#79` theo kill-switch `affiliate_direct_settlement_enabled: false` va bo sung Suite `#81` (`8/8` kich ban E2E tren `schema/d1_prod_schema.sql` + `0092`).

---

## 2. Ket Qua Cong Phat Hanh 10 Buoc (Clean-Worktree `848ac330`)

Trich xuat co hoc tu [`docs/release_verification_summary.json`](docs/release_verification_summary.json) & [`docs/release_metrics_848ac330.json`](docs/release_metrics_848ac330.json):

| Hang muc kiem chung | Ket qua thuc te tren `848ac330` | Nguon chung thuc |
|---|---|---|
| Clean Worktree & 10-Gate | **`10/10` PASS** (`dirtyFiles=0`, `0` skipped) | [`docs/release_verification_summary.json`](docs/release_verification_summary.json) |
| TypeScript Pass 1 & Pass 2 (Ratchet) | `tscPass1=0`; `tscPass2=1,543 <= 1,543` (`baselineCurrent=1,601`, `114` TS files checked, `perFileDiffZeroPassed=true`) | [`docs/tsc_check_success.log`](docs/tsc_check_success.log) · [`docs/tsc_full_check.log`](docs/tsc_full_check.log) |
| Kiem tra i18n, Parity & Rule 10 Secrets | `check:i18n=0`; `check:locale-parity=0` (`6,470` la × `6` ngon ngu); `check:rule10=0` (`0` lo secret) | [`docs/i18n_check.log`](docs/i18n_check.log) · [`docs/locale_parity_check.log`](docs/locale_parity_check.log) · [`docs/rule10_secrets_check.log`](docs/rule10_secrets_check.log) |
| Bo Test Tu Dong (`npm test`) | **`81/81` bo PASS** (`456` `✅` + `22` `✓` = `478` pass markers, **`0` fail**) | [`docs/test_suite_full.log`](docs/test_suite_full.log) |
| Lean Budget & Build Parity (`leanMatchesDeployExact`) | **`leanMatchesDeployExact=true`**: `index-od96_h5F.js` = `177,953 B` (`173.78 KiB`); `AdminApp-CsoRcC_E.js` = **`263,198 B` (`257.03 KiB`)** [du `342.97 KiB` < `600 KiB`]; `_worker.js` = `8,357,890 B` (`7.97 MiB`); `dist` = `2,601` files / `78,688,420 B` (`75.04 MiB`), digest `75620807...` | [`docs/lean_check.log`](docs/lean_check.log) · [`docs/release_metrics_848ac330.json`](docs/release_metrics_848ac330.json) |
| UTF-8 & Log Hygiene Guard | **`UTF8_LOG_GUARD_EXIT=0`**: `257/257` gate, `259/259` deploy, **`266/266` hau kiem (`22` strict hygiene, `0` failed)** | [`docs/utf8_log_guard.log`](docs/utf8_log_guard.log) |

---

## 3. Trien Khai D1, Cloudflare Pages & Kiem Thu Live (`848ac330`)

1. **D1 `92/92` & Chup Schema SSOT (`schema/d1_prod_schema.sql`)**:
   - [`docs/d1_migrate_0092_848ac330.log`](docs/d1_migrate_0092_848ac330.log): `D1_MIGRATE_VERIFY_EXIT=0`, `schema_migrations total=92`, `has_0092=true`, `sas_0092_tbl=true`, `sas_0092_idx=3/3`, `has_0092_state=true`.
   - Truy van chi doc live D1 (`47webdanganh`) xac nhan du bang/index `seller_affiliate_settlements`, 5 cot `0092` tren `seller_affiliate_partnerships`, cac cot `0092` tren `seller_orders`, cau hinh `wcg_marketplace_config_v1` (`platform_wallet_enabled: false`, `affiliate_direct_settlement_enabled: true`) va **`0` ban ghi `__TEST_VERIFY__`** tren ca 5 bang lien quan.
   - `npm run schema:export-d1` cap nhat [`schema/d1_prod_schema.sql`](schema/d1_prod_schema.sql) dat **`166` bang / `317` index** (`137,938 B`, `0` `INSERT INTO`).
2. **Dual-Pages Deploy (`build-once` tu clean worktree)**:
   - [`docs/deploy_all_848ac330.log`](docs/deploy_all_848ac330.log): `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true`, `DEPLOY_SHOP_UPLOADED=139`, `DEPLOY_ADMIN_UPLOADED=139`, `DEPLOY_ALL_EXIT=0`; worktree phu da duoc go sach sau khi trien khai.
3. **Live HTTP Security Probes, Policy Links & Affiliate `curl.exe` Probes**:
   - **Live HTTP Security Probes `8/8 PASS`**: [`docs/live_security_probes_848ac330.log`](docs/live_security_probes_848ac330.log) (`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `SHOP_X_BUILD_ID=848ac330`, `ADMIN_X_BUILD_ID=848ac330`, `LIVE_SECURITY_PROBES_EXIT=0`).
   - **Policy Links & `/api/brand`**: [`docs/verify_policy_links_848ac330.log`](docs/verify_policy_links_848ac330.log) (`36/36` routes HTTP `200 OK`, `14/14` policy URLs trong `/sitemap.xml`, `Pine Universal Mall`, `Failures: 0`).
   - **Affiliate Direct `curl.exe` Probes**: [`docs/live_api_audit_affiliate_direct_848ac330.log`](docs/live_api_audit_affiliate_direct_848ac330.log) (moi phan hoi mang `X-Build-Id=848ac330`):
     - `GET /api/seller/portal-config` → **`HTTP 200`** (`platform_wallet_enabled: false`, `affiliate_direct_settlement_enabled: true`)
     - `GET /api/sync-lite` → **`HTTP 200`** (`features.platform_wallet_enabled: false`)
     - `GET /api/seller/affiliate/settlements` → **`HTTP 401`** (chan an danh)
     - `POST /api/seller/affiliate/settlements/fake/confirm` → **`HTTP 401`** (chan an danh)

---

## 4. Kiem Chung Trinh Duyet & Cac Diem Cong Khai Minh Bach (Rule 14.5 & Rule 17)

1. **Sai lech do dai SHA 7 vs 8 ky tu trong `scripts/verify-pages-release.mjs`**:
   - [`docs/verify_pages_release_848ac330.log`](docs/verify_pages_release_848ac330.log) ket thuc voi `PRODUCTION_VERIFY_EXIT=1` **chi vi dong 36 cua `scripts/verify-pages-release.mjs` cat cung `expectedBuild.slice(0, 7)` (`848ac33`)**, trong khi `git rev-parse --short HEAD` va header `X-Build-Id` thuc te tu server la **8 ky tu (`848ac330`)**. Toan bo cac kiem tra HTTP thanh phan deu dat tren `848ac330`: `/` (`200`, `en`), `/vi/` (`200`, `vi`), `/en/` (`200`, `en`), Admin `/` (`302`), `/api/health` 5 mau × 2 mien (`200`, `d1_ok=true`, Shop `0–7 ms`, Admin `0–6 ms`), Queue Worker (`200`). Khong sua script trong pha dong bang phat hanh cua `848ac330`.
2. **Visual QA (Headless Chrome CDP du phong theo `GEMINI.md §1`) & Kiem toan Pixel (`10/10` `.webp`)**:
   - Do phien swarm khong gan ket noi MCP `chrome-devtools`, kiem chung truc quan thuc hien qua Headless Chrome CDP + kiem toan pixel doc lap tren **10 anh `.webp`** (`17,818 B` – `84,640 B`, tat ca `<= 350 KiB`) tai [`docs/visual_evidence/intershop_direct_13_12/`](docs/visual_evidence/intershop_direct_13_12/) va [`docs/visual_evidence/intershop_direct_13_12/visual_qa_848ac330.log`](docs/visual_evidence/intershop_direct_13_12/visual_qa_848ac330.log):
     - `10/10` luot quet (`1366×768` & `390×844` tren `/`, `/vi/`, `/en/`, `/seller`, `https://admin-universal-mall.pages.dev/`): `overflowPx=0`, `brokenImgs=0` (da cuon kiem tra ca anh `loading="lazy"` o cuoi trang mobile), `consoleErr=0`, `runtimeExc=0`, `net4xx5xx=0`, `STRAY_QA_CHROME=0`.
     - **Ghi nhan hien trang & pham vi gioi han**:
       - Route `/` bi Geo-IP tu dong tu IP Viet Nam chuyen huong sang `/vi/` (`lang=vi`) la hanh vi du kien; `/en/` chuan hoa ve `/` (`lang=en`).
       - Tren khung nhin Mobile `390×844` (`storefront_*_390x844.webp`), nut Chat co dinh goc duoi phai co san tu truoc cham nhe len nhan `"Xem Tat Ca >"` / `"See All >"` cua dai Flash Sale o vi tri cuon `y=0`, kem vai nhan ngan bi cat dau `...` tren the nho.
       - Anh chup `/seller` va `admin-universal-mall.pages.dev` la man hinh cong dang nhap khi chua xac thuc; toan bo luong nghiep vu da dang nhap tren Tab Affiliate Seller (`#/affiliate`) va Admin (`#/intershop-affiliate`) duoc kiem chung day du qua **Suite `#81`** (`8/8` ca tren `schema/d1_prod_schema.sql` + `0092`) va ra soat ma nguon.
