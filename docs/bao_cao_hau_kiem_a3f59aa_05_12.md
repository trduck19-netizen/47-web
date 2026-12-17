# Bao Cao Dot Phat Hanh Hau Kiem Sau `a3f59aa` — Universal Mall (`05/12/2026`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Commit phat hanh live (Code & Tests)**: `66dfb63` (chuoi commit: `ffeb329` → `66dfb63`, cay Git sach `DIRTY=0` luc build & deploy)
> **Moi truong Production da xac minh live (`X-Build-Id: 66dfb63`)**:
> - Web Khach: `https://universal-mall-shop.pages.dev/` (preview: `https://dd1b2578.universal-mall-shop.pages.dev`)
> - Web Quan Tri: `https://admin-universal-mall.pages.dev/admin` (preview: `https://3a71d43e.admin-universal-mall.pages.dev`)
> **Pham vi bat bien da tuan thu tuyet doi**: `apps/scamer/**` = **`0` file thay doi**; khong xoay/thu hoi khoa API that; khong chen giao dich tai chinh gia tren D1 production; giu nguyen 6 HTML security headers, `/sync-bridge*` 1 CSP iframe, News `PUBLISHED`-only, 2 goi gian hang that (`1` & `2` ma `IN_STOCK`) va 18 tien ich VS Phone (`ut_vs_*`).

---

## 1. Ghi Nhan Xac Nhan Cua Chu So Huu (Owner Decisions — `05/12/2026`)

Chu so huu da chot ro rang ca 3 diem can xac nhan truoc khi thuc thi (*"1, de sau toi chua lam ngay. 2 Don. 3 Lam luon ban. Bao cao ghi ro la toi xac nhan nhe."*):

| # | Hang muc | Quyet dinh cua Chu so huu | Trang thai thuc te |
|---|---|---|---|
| **1** | Cap quyen `Account → D1 → Edit` hoac them GitHub Secret `CLOUDFLARE_D1_API_TOKEN` cho CI `deploy-pages` | **De sau — chua lam ngay** (*Deferred by Owner*) | **Blocked / Deferred by Owner tren GitHub Actions**: Ma nguon workflow, che bi mat, giu ma loi `PIPESTATUS[0]` va upload log `if: always()` da hoan tat va pass test co lap; tuy nhien buoc D1 tren GitHub Actions se tiep tuc dung an toan truoc buoc upload Pages voi loi Cloudflare `code: 7403` cho toi khi chu so huu cap quyen token. Ban live `66dfb63` da duoc trien khai truc tiep qua Wrangler OAuth cuc bo (`npm run deploy:all`, `DEPLOY_ALL_EXIT=0`). |
| **2** | Don du lieu test Muse con sot tren D1 `47webdanganh` theo Rule 7 (`phone-test-0501` / `TEST_SOURCE_B`) | **Da xac nhan don** (*Confirmed by Owner*) | **Hoan tat 100% (`RULE7_CLEANUP_EXIT=0`)**: Da xoa chinh xac dung `8` ban ghi test da xac minh, hau kiem `0` ban ghi test ton du va `100%` du lieu that nguyen ven (`docs/rule7_cleanup_muse_05_12.log`). |
| **3** | Bo sung thao tac danh dau het han don dinh danh co kiem toan (`EXPIRE`) trong Scam Risk | **Da duyet lam ngay** (*Approved by Owner*) | **Da phat hanh live (`66dfb63`)**: Endpoint `POST /api/admin/scam-risk/expire-identifier` + modal song ngu VI/EN trong `ScamRiskModule.tsx` (RBAC `SCAM_RISK_MANAGE`, bat buoc ly do, ghi nhat ky `IDENTIFIER_EXPIRED_MANUAL`, tu recompute diem shop lien ket, tuyet doi khong xoa cung). |

---

## 2. Ket Qua Xu Ly Tung Hang Muc (`P1.1–P1.3`, `P2.1–P2.4`)

### P1.1 — Cung hoa cong D1 trong CI/CD & minh bach trang thai `code: 7403`
- **Root Cause da xac minh truc tiep**: GitHub Check-Runs API tren job `145244942264` (`run 47391003718`) canh bao `CLOUDFLARE_D1_API_TOKEN is not configured separately; falling back to CLOUDFLARE_API_TOKEN`; kiem tra chi-doc `SELECT 1` voi `CLOUDFLARE_API_TOKEN` xac nhan Cloudflare tra **`code: 7403`**.
- **Thay doi da ap dung**:
  - `scripts/verify-and-apply-d1-migrations.mjs`: Bo sung `redactSensitiveText()`, `extractWranglerErrorSummary()`, khoi `try / catch / finally` luon ghi tep log kem `D1_MIGRATE_VERIFY_EXIT=0|1` ngay ca khi loi som.
  - `.github/workflows/ci-deploy-pages.yml`: Chan upload Pages qua `PIPESTATUS[0]` khi cong D1 fail va them buoc `if: always()` dung `actions/upload-artifact@v4` tai len log cong D1 (`d1-schema-gate-logs-*`).
- **Kiem chung**: Test co lap `P1.1a` & `P1.1b` PASS (`verify-and-apply-d1-migrations` tra ma khac `0`, ghi `D1_MIGRATE_VERIFY_EXIT=1`, khong ro token); chay live qua Wrangler OAuth: `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations total=73`, `has_0073=true`).
- **Trang thai GitHub Actions**: **Blocked / Deferred by Owner** (cho chu so huu bo sung quyen `Account → D1 → Edit` hoac `CLOUDFLARE_D1_API_TOKEN`).

### P1.2 — Tach chi so tien nap vi: `totalCreditedCore` (`CORE`) vs `sepayReceivedVnd` (`VND`)
- **Root Cause**: Trong `functions/api/webhooks/sepay.ts`, nap vi tu dong chen `wallet_transactions` voi `id = 'TX-DEP-<transactionId>'`, `order_id = NULL`, dong thoi thanh toan don gian hang cung chen `sepay_transactions(status='SUCCESS')`. Tren D1 production hien co `0` `sepay_transactions` va `9` `wallet_transactions(DEPOSIT/COMPLETED)` tong **`80.000 Core`**.
- **Thay doi da ap dung**:
  - `functions/services/kpi_service.ts` & `functions/api/admin/dashboard/stats.ts`: Khoa nguon chuan duy nhat `totalCreditedCore` (don vi `CORE`) tu `wallet_transactions(DEPOSIT/COMPLETED)` (ho tro tru rong `DEPOSIT_REVERSAL`), va tinh tach biet `sepayReceivedVnd` (don vi `VND`) chi tu `sepay_transactions(SUCCESS)` lien ket cau truc (`TX-DEP-*` / `TX-MANUAL-*` / `order_id`).
  - `src/admin/types/adminTypes.ts`, `src/admin/modules/DashboardModule.tsx` (kem `lastServerStatsRef` chong race `KV_DATA_PULLED`), `src/admin/components/MultiLineAnalyticsChart.tsx`: Hien thi don vi `Core` chinh xac (`80.000 Core` / `80,000 Core`, nhan duong bieu do `Nap Vi (Core)` / `Wallet Deposits (Core)`), hien thi tach biet `SePay: ... ₫` khi co doi soat `> 0`.
- **Kiem chung**: Toan bo `7` kich ban thuc te trong `P1.2a` + `P1.2b` PASS (`order_id=NULL`, thanh toan don hang SePay khong doi nap vi, nap thu cong, `autoCreditRatio=1.2`, webhook retry, dao chieu, 2 giao dich cung so tien cung ngay).

### P1.3 — Hop dong trang thai dong bo don hang & `GET /api/admin/orders` phan trang
- **Bang chung phap chung ve moc lich su "8 don / 330 ₫"**: Doi soat `security_logs` tren D1 xac nhan 8 don / `330 Core` cu la 100% don kiem thu E2E (`muse-e2e-a-f9ok1r`, `3 × 110 Core = 330`, cung cac don test `momo-test-1202-*`, `ui-test-20261201-buyer01`) da duoc don o Dot 537 — khong that thoat don khach that.
- **Thay doi da ap dung**:
  - `functions/api/sync.ts`: Tham do `LIMIT 501` cho `orders`, `seller_orders` (kem fallback query khi thieu cot join cu) va `wallet_transactions`; xuat `ordersSyncMeta` (`COMPLETE_EMPTY` | `COMPLETE_ALL` | `WINDOW_TRUNCATED` | `PARTIAL_ERROR` | `TOTAL_ERROR`), chi danh dau `ordersAuthoritative = true` khi hoan tat khong loi, khong nuot loi D1 thanh `[]`.
  - `functions/api/admin/orders/index.ts`: Nang cap `GET /api/admin/orders` hop nhat phan trang ca `orders` va `seller_orders` (`deleted_at IS NULL`), loc theo `source`/`status`/`paymentMethod`/`orderType`/`q`, tra HTTP `500` khi loi DB.
  - `src/admin/services/adminDataService.ts` & `src/admin/modules/OrdersModule.tsx`: Bao toan tuyet doi cache don khi `PARTIAL_ERROR`/`TOTAL_ERROR`, tu don nhap `_pendingLocalSync` qua han 30 phut khi `COMPLETE_EMPTY`, bo sung thanh trang thai dong bo + che do `Phan Trang May Chu`, bo `truncate` (dung `break-words`) va chinh cot `Trang Thai & Thao Tac` `19%` dat `maxTableOverflow = 0px`.
- **Kiem chung**: `P1.3a`–`P1.3f` PASS 100%; live unauth `GET /api/admin/orders` tra `HTTP 401`.

### P2.1 — Tach 3 pham vi ton kho Kho Code & sua loi `refreshFromServer()`
- **Thay doi da ap dung**:
  - `src/utils/inventoryStockReconcile.ts`: Them `computeInventoryScopeBreakdown()` phan tach `Kho San (inventory_codes)` vs `Gian Hang AUTO_VAULT (seller_codes IN_STOCK)` vs `Ton Giao Tay / Vat Ly (SP)` khong cong don, khong sua raw `stock_quantity`, loai tru san pham tam dung/xoa va ma `RESERVED`/`SOLD`.
  - `src/admin/modules/CodeInventoryModule.tsx`: Hien thi 5 the KPI tach bach (`Kho San: 0 ma`, `Gian Hang AUTO_VAULT: 3 ma` khop `1 + 2`, `Ton Giao Tay / Vat Ly: 0 SP`), moc dong bo kho rieng `lastInventoryLoadedAt`, va thay `adminDataService.refreshFromServer()` -> `adminDataService.fetchFromCloudflareKV()` (loai bo `TS2339`).
  - `src/admin/modules/DashboardModule.tsx`: Ghi ro pham vi danh muc `Catalog (7 SQL)` tren the `Kho Game Quan Ly` va doi nhan `Giftcode Cong Khai` / `Free Giftcodes`.

### P2.2 — Don sach 8 ban ghi test Muse theo xac nhan Chu so huu & Them thao tac `EXPIRE` co kiem toan
- **Don du lieu test (Rule 7 — Chu so huu xac nhan muc 2)**:
  - Chay `scripts/cleanup-muse-test-0501.mjs --execute` tren D1 `47webdanganh` (log tho: `docs/rule7_cleanup_muse_05_12.log`).
  - Xoa chinh xac: `scam_identifier_reports` (`sir_mx9auelw_0_n4vb`, `1`), `seller_media_assets` (`smed_mx9avy8x_zkv1y1`, `1`), `shop_identifier_links` (`sil_1796407857245_jt8cn`, `1`), `shop_risk_assessments` (`sel_1796407857090_8vave`, `sel_1796394313091_2yq4l`, `2`), `seller_products` (`sprod_1796407918868_tt9ij`, `1`), `sellers` (`sel_1796407857090_8vave`, `1`), `members` (`usr_1796407828252_vi56`, `1`).
  - Hau kiem: **`RESIDUAL_TEST_RECORDS=0`**, du lieu that nguyen ven (`3` thanh vien that, `2` gian hang that, `2` goi `AUTO_VAULT` that con `1` & `2` ma `IN_STOCK`, `18` tien ich VS Phone).
- **Tinh nang `EXPIRE` co kiem toan (Chu so huu duyet muc 3)**:
  - `functions/services/scam_risk_service.ts` (`expireScamIdentifierReport`), `functions/api/admin/scam-risk/expire-identifier.ts`, `functions/_worker.ts`, `src/admin/modules/ScamRiskModule.tsx`, `src/locales/vi.json`, `src/locales/en.json`: Chuyen trang thai `REPORTED → EXPIRED`, bat buoc RBAC `SCAM_RISK_MANAGE` + ly do (`3–500` ky tu), ghi `IDENTIFIER_EXPIRED_MANUAL` vao `risk_decision_logs`, tu recompute diem rui ro moi gian hang lien ket, tra `409` neu goi lai, khong co nut xoa cung.

### P2.3 — Khai bao `.d.mts` cho Migration `0073` & chuan hoa log xac minh ma thoat so thuc
- Tao `functions/migrations/migration_0073_spec.d.mts` xoa dut diem `TS7016` tai `d1_service.ts(19,8)`.
- Danh dau ro `0073_purge_unverified_sepay_and_orphan_carts.sql` la artifact lich su, ghi ro phan biet bang `seller_media_assets(seller_id)` vs `seller_product_media` cu (khong can migration bu `0074` vi `seller_media_assets` da con `0` dong mo coi).
- Xay dung `scripts/run-release-verification.mjs` chay truc tiep tu Node ghi ma thoat so thuc vao tat ca `docs/*.log` (**`0` chuoi `!ERRORLEVEL!`**) cung thong ke loi `tsc` theo tep va theo ma loi.

### P2.4 — Dong bo xac thuc `env.ADMIN_API_KEY` tren `/api/sync` & kiem chung khoa Master D1 co lap
- Bo sung nhanh so khop hang thoi gian `env.ADMIN_API_KEY` (`>= 16` ky tu) vao `functions/api/sync.ts:isAuthorized`, dong nhat thu tu uu tien voi `mission_service.ts`/`auth_service.ts`.
- Sua 2 nhan tieng Viet con sot trong Modal hien thi khoa 1 lan o che do EN (`src/admin/modules/ApiKeysModule.tsx`).
- Kiem chung vong khep kin tao `key_system_master` D1 bang `SUPER_ADMIN` tren D1 co lap (`P2.4` PASS, khong cham khoa production).

---

## 3. Bang Chung Kiem Chung Thuc Te Trich Xuat Truc Tiep Tu Log (`66dfb63`)

| Hang muc kiem chung | Tep bang chung tho | Ket qua do thuc te tren `66dfb63` |
|---|---|---|
| Clean Build (`--require-clean`) | [`docs/build_success.log`](build_success.log) | **`BUILD_EXIT=0`**, `Injected Build ID: 66dfb63`, `0` canh bao dirty tree |
| D1 Schema Gate (Wrangler OAuth) | [`docs/d1_migration_verify.log`](d1_migration_verify.log) | **`D1_MIGRATE_VERIFY_EXIT=0`**, `schema_migrations total=73`, `has_0073=true` |
| Deploy 2 du an Pages (`deploy:all`) | [`docs/deploy_all.log`](deploy_all.log) | **`DEPLOY_ALL_EXIT=0`** (`dd1b2578` shop + `3a71d43e` admin) |
| Live Headers & Endpoints | [`docs/live_endpoints_verify.log`](live_endpoints_verify.log) | **`PRODUCTION_VERIFY_EXIT=0`**, **`LIVE_VERIFY_EXIT=0`**, `X-Build-Id=66dfb63`, D1 `6–8 ms`, 6 header HTML, News `10/10 PUBLISHED`, `sync-lite` `p1=1, p2=2, test=false`, unauth `401` |
| TypeScript Pass 1 (`homepage`) | [`docs/tsc_check_success.log`](tsc_check_success.log) | **`PASS1_EXIT=0`** (`0` loi) |
| TypeScript Pass 2 (Full repo) | [`docs/tsc_full_check.log`](tsc_full_check.log) | **`PASS2_EXIT=2`**, tong **`1.609`** loi (giam **`-3`** so voi moc `1.612` cua `a3f59aa`; **`ts7016Migration0073=0`**, **`ts2339CodeInventory=0`**; scoped — ton dong legacy tap trung o `seedNews.ts=291`, `_worker.ts=130`, `SellerCenterView.tsx=83`) |
| Full Automated Test Suite | [`docs/test_suite_full.log`](test_suite_full.log) | **`FULL_SUITE_EXIT=0`** — **32/32 suite PASS** (gom `test:hau-kiem-a3f59aa` `16/16`, `test:pr3-business-ui` `18/18`, `test:momo-p1` `55/55`, `test:pr1-security` `80/80`, `test:pr2-d1-ci` `23/23`, E2E Wrangler Messages & Trust) |
| Real Chromium Browser Test | [`docs/cart_risk_browser.log`](cart_risk_browser.log) | **`CART_BROWSER_EXIT=0`** (Chrome thuc VI/EN PASS) |
| Rule 10 Secret Scan | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) | **`RULE10_EXIT=0`** (`0` vi pham) |
| Rule 12 Bilingual i18n Guard | [`docs/i18n_check.log`](i18n_check.log) | **`I18N_EXIT=0`** (`50/50` file cot loi PASS) |
| Lean Architecture Guard | [`docs/lean_check.log`](lean_check.log) | **`LEAN_EXIT=0`** (`AdminApp 586.32 KB`, `dist/_worker.js 8.01 MB`, `dist/ 70.92 MB`) |
| Rule 7 Muse Test Cleanup | [`docs/rule7_cleanup_muse_05_12.log`](rule7_cleanup_muse_05_12.log) | **`RULE7_CLEANUP_EXIT=0`**, **`RESIDUAL_TEST_RECORDS=0`**, du lieu that `100%` nguyen ven |
| Headless Chrome Visual Evidence | [`docs/visual_evidence/hau_kiem_a3f59aa_05_12/visual_metrics.json`](visual_evidence/hau_kiem_a3f59aa_05_12/visual_metrics.json) | **`13` anh WebP** VI/EN (`1280×720` & `1366×768`, toi da `81.6 KB`), **`maxDocOverflow=0`**, **`maxTableOverflow=0`**, **`consoleErrorsCount=0`**, **`pageErrorsCount=0`** |

---

## 4. Huong Dan Khoi Phuc An Toan (Neu Can)

- Khong dung lenh huy lich su (`git reset --hard`, `git clean -fd`).
- Khoi phuc bang `git revert` tren cac commit code `66dfb63` va `ffeb329`, sau do chay lai `npm run deploy:all`.
- Luu y: 8 ban ghi test Muse da duoc xoa vinh vien theo yeu cau don dep Rule 7 co xac nhan cua chu so huu (khong anh huong bat ky du lieu that nao).
