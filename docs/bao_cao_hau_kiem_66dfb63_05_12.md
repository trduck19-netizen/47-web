# Bao Cao Phat Hanh — Hau Kiem `66dfb63` (P1/P1/P2) & 9 Hang Muc Kiem Chung Koda (`§1–§9`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

**Ngay phat hanh:** `05/12/2026`  
**Ban build dang chay live (2 mien):** `X-Build-Id: ef82583` (gom 2 commit code/test `bf13762` → `ef82583` tren nen `5d32106`; giu nguyen `0` chinh sua tai `apps/scamer/**`)  
**Moi truong Live Production da xac minh sau deploy:**
- Web Khach: https://universal-mall-shop.pages.dev/ (`X-Build-Id: ef82583`, deployment `f8322e71`)
- Web Quan tri: https://admin-universal-mall.pages.dev/admin (`X-Build-Id: ef82583`, deployment `8706ae9c`)
- D1 Production: `47webdanganh` (`schema_migrations total = 74`, `has_0073 = true`, `has_0074 = true`, `expire_recompute_jobs = true`)
- Bao ve khoa Production: `key_system_master` (`wcg_adm_34b3••••••••••••••••••••e6eb`) **100% nguyen ven, khong xoay/khong thu hoi**.

---

## 1. Tom Tat Nguyen Nhan Goc Re & Thay Doi Ky Thuat

### 1.1. P1 — Scam Risk `EXPIRE` Nguyen Tu + Audit Log Bat Buoc + Recompute Tiep Tuc Duoc (Doc 1 P1 + Koda §2)
- **Nguyen nhan goc re:** `expireScamIdentifierReport()` (`functions/services/scam_risk_service.ts`) truoc day chay `UPDATE` khong kiem `meta.changes`, doc `shop_identifier_links` voi `.catch(() => ({ results: [] }))`, chay vong lap `assessShopRisk` roi moi goi `recordRiskDecisionLog()` (ham nay nuot loi ghi log). Neu 2 request song song hoac loi giua chung, trang thai co the doi sang `EXPIRED` nhung thieu `IDENTIFIER_EXPIRED_MANUAL`, ghi trung log, hoac bo sot shop chua tinh lai diem.
- **Giai phap ap dung:**
  - Tao Migration **`0074_scam_risk_expire_recompute_jobs`** ([`functions/migrations/0074_scam_risk_expire_recompute_jobs.sql`](../functions/migrations/0074_scam_risk_expire_recompute_jobs.sql), noi dong bo vao [`functions/services/d1_service.ts`](../functions/services/d1_service.ts), [`functions/services/scam_risk_service.ts`](../functions/services/scam_risk_service.ts) va [`scripts/verify-and-apply-d1-migrations.mjs`](../scripts/verify-and-apply-d1-migrations.mjs)): them cot `expire_audit_id`, `expired_at`, `expired_by`, `expire_reason` tren `scam_identifier_reports` va bang cong viec ben vung `scam_expire_recompute_jobs`.
  - Thuc thi `UPDATE` co dieu kien (`WHERE id = ? AND UPPER(COALESCE(status,'REPORTED')) != 'EXPIRED'`) + `INSERT INTO risk_decision_logs ... SELECT ... WHERE id = ? AND status = 'EXPIRED' AND expire_audit_id = ?` + `INSERT INTO scam_expire_recompute_jobs ... SELECT ... WHERE id = ? AND status = 'EXPIRED' AND expire_audit_id = ?` trong **1 `db.batch()` nguyen tu**. Request thua canh tranh co `changes = 0` tra `409 ALREADY_EXPIRED` voi `0` log trung; loi ghi audit tu rollback sach `status = 'REPORTED'`.
  - Bo nuot loi khi doc `shop_identifier_links`; luu trang thai recompute ben vung (`PENDING | RUNNING | COMPLETED | PARTIAL_FAILED | FAILED`, buoc `LINK_LOOKUP | REASSESS | DONE`, danh sach shop xong/cho/loi); mo rong `GET /api/admin/scam-risk/expire-identifier`, `POST` `action: 'resume_recompute'`, consumer `RESUME_EXPIRE_RECOMPUTE` trong `processScamRiskQueueBatch()`, route `GET` trong [`functions/_worker.ts`](../functions/_worker.ts) va banner/nut chay lai tren [`src/admin/modules/ScamRiskModule.tsx`](../src/admin/modules/ScamRiskModule.tsx). Khi chay lai, **chi tinh lai cac shop chua hoan tat** va **khong bao gio ghi trung `IDENTIFIER_EXPIRED_MANUAL`**.

### 1.2. P1 — Chuan Hoa Trang Thai Don Hang & Bao Toan Hop Dong API Cu (Doc 1 P1)
- **Nguyen nhan goc re:** `normalizeSellerOrder()` trong `functions/api/admin/orders/index.ts` roi nhanh cuoi ve `'COMPLETED'` (mat `DELIVERED`, bien `FAILED`/la thanh `COMPLETED`, khong xu ly don seller `PAID` cho giao tay `pending_manual_code = 1`); dong thoi lam mat cac truong cong khai cu (`paymentStatus`, `shippingStatus`, `shippingCarrier`, `totalAmount`, gia tri `paymentMethod` cu the) va gop moi bo loc `!= VIETQR` vao 1 nhanh.
- **Giai phap ap dung:**
  - Tao module chuan hoa duy nhat [`functions/services/order_status_service.ts`](../functions/services/order_status_service.ts) dung chung xuyen suot [`functions/services/kpi_service.ts`](../functions/services/kpi_service.ts), [`functions/api/admin/dashboard/stats.ts`](../functions/api/admin/dashboard/stats.ts), [`functions/api/sync.ts`](../functions/api/sync.ts), [`functions/api/admin/orders/index.ts`](../functions/api/admin/orders/index.ts) va [`functions/api/admin/orders/[id].ts`](../functions/api/admin/orders/%5Bid%5D.ts).
  - Tach bach `status`, `paymentStatus`, `shippingStatus`, `rawStatus`; bao toan `DELIVERED`; giu rieng `FAILED`; moi trang thai la map ve **`UNKNOWN`** (khong bao gio nang thanh `COMPLETED` hay cong doanh thu KPI); don seller `PAID` co `pending_manual_code = 1` hoac `fulfillment_mode = 'MANUAL'` chua co ma map ve **`PROCESSING`** (`paymentStatus = 'PAID'`, khong cong doanh thu hoan tat).
  - Bao toan day du truong cong khai cu (`totalAmount`, `subtotalAmount`, `discountAmount`, `paymentStatus`, `shippingStatus`, `shippingCarrier`, `productType`, `paymentMethod` cu the nhu `momo_direct`, `qr_sepay`, `vietqr`, `core`, `wallet`), giu loc chinh xac `?paymentMethod=<specific>` cho nguoi goi cu va bo sung `?paymentGroup=VIETQR|WALLET` tuong minh cho UI.

### 1.3. P2 — Phan Trang Tai D1 SQL, Dong Nhat Pham Vi KPI & Chong Race Tren `OrdersModule.tsx` (Doc 1 P2 + Koda §8)
- **Nguyen nhan goc re:** `GET /api/admin/orders` truoc day chay `SELECT *` nap toan bo bang vao Worker roi `.slice()`, `OrdersModule.tsx` tinh KPI tren mang trang hien tai du nhan ghi tong, va khong huy phan hoi cu khi doi bo loc/trang/che do nhanh.
- **Giai phap ap dung:**
  - Viet lai [`functions/api/admin/orders/index.ts`](../functions/api/admin/orders/index.ts) bang D1 SQL CTE (`unified_orders` → `filtered_orders`): projection toi gian (loai bo `delivered_codes` khoi danh sach, chi tra `hasDeliveredCodes`), dedup giua `orders` va `seller_orders` ngay trong SQL (`NOT EXISTS`), sap xep xac dinh `ORDER BY REPLACE(created_at, ' ', 'T') DESC, id DESC`, tach rieng cau tong hop `COUNT/SUM` KPI (`summary.scope = 'ALL_MATCHING_FILTER'`) va cau cat trang `LIMIT ? OFFSET ?` (Worker chi nhan toi da `<= limit` dong).
  - Nang cap [`functions/api/admin/orders/[id].ts`](../functions/api/admin/orders/%5Bid%5D.ts) ho tro tai chi tiet & ma giao on-demand cho ca `orders` lan `seller_orders`.
  - Tao [`src/admin/modules/ordersFetchGuard.ts`](../src/admin/modules/ordersFetchGuard.ts) (`OrdersRequestGuard` dung `AbortController` + monotonic version + mode check) va gan vao [`src/admin/modules/OrdersModule.tsx`](../src/admin/modules/OrdersModule.tsx) + [`src/admin/services/adminDataService.ts`](../src/admin/services/adminDataService.ts); KPI o che do phan trang may chu doc tu `serverSummary` (giu nguyen khi doi trang) kem phu de pham vi ro rang; bo sung loc/badge cho `DELIVERED`, `FAILED`, `UNKNOWN`, `Cho giao tay`.

### 1.4. Doi Chieu Du 9 Hang Muc Koda (`§1–§9`)
| Muc | Quyet dinh & Hien trang da trien khai tren `ef82583` |
| --- | --- |
| **§1(a)** Kho Code nhan snapshot | Da them nhan **`Ban chup (Snapshot · /api/sync)`** (VI) / **`Snapshot (/api/sync)`** (EN) ngay o **trang thai thuong** tai [`src/admin/modules/CodeInventoryModule.tsx`](../src/admin/modules/CodeInventoryModule.tsx) (xac minh live qua anh VI/EN). |
| **§1(b)** Catalog `stats.ts` | **Quyet dinh giu nguon `system_settings`** (`wcg_admin_games_v5` chua `593` game & `wcg_admin_free_codes_v5` chua `3.150` ma mien phi dang phuc vu storefront that, trong khi bang SQL `games` chi chua `7` dong crawler cu); da ghi ro chu thich kien truc tai [`functions/api/admin/dashboard/stats.ts`](../functions/api/admin/dashboard/stats.ts). |
| **§1(c)** Nguon ton kho shop & `stock_quantity = 0` | Storefront doc ton kho kha dung cua san pham gian hang `AUTO_VAULT` tu bang **`seller_codes`** (`status = 'IN_STOCK'`) qua cot tong hop **`in_stock_count`** (fallback `stock_quantity` chi cho hang vat ly/giao tay). Cot tho `seller_products.stock_quantity = 0` tren goi `AUTO_VAULT` duoc **giu nguyen co chu y** (da bao ve boi test `P2.1a`) vi nguon su that ton ma la `seller_codes`. |
| **§2** Kiem live nut `EXPIRE` & test `403` | Da bo sung test tu dong `HTTP 403` (`T5` trong [`test_hau_kiem_66dfb63.ts`](../scripts/tests/test_hau_kiem_66dfb63.ts)) **va** kiem chung bam truc tiep nut **`Danh dau het han`** tren Admin live `ef82583` voi tin hieu Rule 7 `TEST_EXPIRE_LIVE_0512` (xem §2.3 & anh live). |
| **§3** `POST /api/sync` & sua nhan `ADMIN_FULL` | Da bo sung buoc goi thuc te `POST /api/sync` bang khoa D1 `ADMIN_FULL` moi tao (`HTTP 200`) va doi nhan `"key_system_master"` sai thanh `"ADMIN_FULL"` trong [`scripts/tests/test_hau_kiem_a3f59aa.ts`](../scripts/tests/test_hau_kiem_a3f59aa.ts) (`P2.4`). |
| **§4** Go `DELETE seller_product_media` + bang chung orphan | Da go nhanh `DELETE FROM seller_product_media` chet khoi [`functions/migrations/migration_0073_spec.mjs`](../functions/migrations/migration_0073_spec.mjs) (giu file `.sql` lich su dong bang), cap nhat `test_pr2_d1_ci_gate.ts` & `test_post_2460494_sepay_cart.ts`, va commit log doc truc tiep D1 [`docs/d1_orphan_and_order_audit.log`](d1_orphan_and_order_audit.log) chung minh **`seller_media_assets`: `total = 0`, `orphans = 0`**. |
| **§5** Bang chung D1 cho `8 don / 330₫` | Da commit lenh + raw JSON output tu bang `security_logs` tren D1 `47webdanganh` tai [`docs/d1_orphan_and_order_audit.log`](d1_orphan_and_order_audit.log): toan bo don lich su deu la don kiem thu E2E (3 don `ORDER_QR_CREATED` `[TEST] San pham thu nghiem thanh toan SePay Universal Mall` ngay `2026-11-18`; 4 don `SELLER_ORDER_PURCHASE` `Muse E2E Test Pack` `110` Core ngay `2026-11-24`, gom 1 don sang `CGM-779120-C09` luc `08:42:59` va 3 don chieu `CGM-003214-ACH` `13:30:03`, `CGM-229217-D4S` `14:23:49`, `CGM-373958-YFI` `14:26:14` sau su kien `RELEASE_HELD_ORDERS_MANUAL` `processed: 1` luc `14:27:19` — ly giai `3 × 110 = 330` trong cua so hien thi truoc khi don; 1 don `[TEST] Sua Not Manh1 Vat Ly` `10` Core ngay `2026-11-26`; cac don parent E2E den `2026-12-02`). **Dinh chinh trung thuc (Koda §1.2):** log lenh `DELETE` tho truc tiep cua Dot 537 truoc day khong duoc luu tru thanh tep rieng trong repo nen khong the khoi phuc hoi to; bang chung con luu tai D1 la nhat ky `security_logs` neu tren cung trang thai hien tai `orders = 0`, `seller_orders = 0`, `seller_parent_orders = 0` (`0` don khach that bi an). |
| **§6** Seed `0029` | **Quyet dinh giu lai** khoi seed `0029_seed_multi_industry_categories_v1` tai [`functions/services/d1_service.ts`](../functions/services/d1_service.ts#L2190-L2300) va bo sung chu thich ly do ro trong code: khoi nay da sach hoan toan `TPBank`/`10004681879`, chi seed `20` danh muc da nganh chuan va cau hinh SePay rong `isConnected: false, paymentPrefix: 'UM'` kem `ON CONFLICT DO NOTHING` + cong `schema_migrations` phuc vu khoi tao D1 sach/local test. |
| **§7(a)-(d)** Ky luat bao cao, log & anh live | (a) Tach `d1:migrate-verify:deploy` trong [`package.json`](../package.json) giup **`deploy:all` chay voi `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`**; (b) Toan bo `8` anh WebP lan nay duoc chup **SAU khi deploy live `ef82583`** tren URL that; (c) Sua `meta.depositsSource` thanh `'wallet_transactions(DEPOSIT+DEPOSIT_REVERSAL/COMPLETED)'` va dem so suite tu dong trong [`scripts/run-release-verification.mjs`](../scripts/run-release-verification.mjs) (`33` suite); (d) Xac nhan viec xoay vong `CHANGELOG.md` o vong truoc (giu `<= 20` muc, luu muc cu vao `docs/archive/CHANGELOG_ARCHIVE_2026.md` theo Rule 6) la hoan toan co chu y. |
| **§8** Clean-worktree suite & giam `dist/_worker.js` | Nang cap `run-release-verification.mjs` them co `--clean-worktree` (chay tren detached `git worktree` sach cua `ef82583`). Them `--minify-whitespace --minify-syntax` vao [`scripts/build.cjs`](../scripts/build.cjs) dua **`dist/_worker.js` tu `8.01 MB` xuong `6.35 MB` (`-1.66 MB`, `0` canh bao Lean Guard)**. |
| **§9** Dong bo Scope `ORDERS_FULL` | Bo sung `'ORDERS_FULL'` vao `ADMIN_DEFAULT_OPERATIONAL_SCOPES` ([`functions/services/mission_service.ts`](../functions/services/mission_service.ts)), cap nhat mo ta & Mau 14 cURL hop nhat va them bo dem **`60 scope`** + o tim kiem tuc thi tren tab **Scope Catalog & Permissions** cua [`src/admin/modules/ApiKeysModule.tsx`](../src/admin/modules/ApiKeysModule.tsx). |

---

## 2. Ket Qua Kiem Chung Thuc Te (Trich Truc Tiep Tu Log Tho Gan SHA `ef82583`)

### 2.1. Cong Xac Minh Clean-Worktree (`docs/release_verification_summary.json` — `VERIFIED_SHA=ef82583`)
| Cong kiem tra | Tep log tho | Ket qua thuc te | `dirtyFiles` ghi nhan |
| --- | --- | --- | --- |
| Clean Build (`--require-clean`) | [`docs/build_success.log`](build_success.log) | **`BUILD_EXIT=0`** (`dist/_worker.js = 6.35 MB`) | `0` |
| `tsc` Pass 1 (`tsconfig.homepage.json`) | [`docs/tsc_check_success.log`](tsc_check_success.log) | **`PASS1_EXIT=0`** | `0` |
| `tsc` Pass 2 (full repo `tsconfig.json`) | [`docs/tsc_full_check.log`](tsc_full_check.log) | `totalErrors = 1,609` (`-3` so voi baseline `1,612`; **`ts7016Migration0073 = 0`**, **`ts2339CodeInventory = 0`**; `PASS2_EXIT=2` do loi legacy co san) | `0` |
| Rule 10 Secrets Scan | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) | **`RULE10_EXIT=0`** (`TOTAL_VIOLATIONS=0`) | `0` |
| i18n Hardcoded Guard | [`docs/i18n_check.log`](i18n_check.log) | **`I18N_EXIT=0`** (`50/50` file sach) | `0` |
| Lean Budget Guard | [`docs/lean_check.log`](lean_check.log) | **`LEAN_EXIT=0`** (`PASS: 9`, **`WARNINGS: 0`**, `FAILURES: 0`; `AdminApp 586.95 KB`, `dist/_worker.js 6.35 MB`, `dist/ 69.91 MB`) | `0` |
| Full Regression Suite (`npm test`) | [`docs/test_suite_full.log`](test_suite_full.log) | **`FULL_SUITE_EXIT=0`** — **33/33 suite PASS** (gom `test:hau-kiem-66dfb63` `9/9`, `test:hau-kiem-a3f59aa` `16/16`, `test:pr2-d1-ci` `23/23`, `test:pr3-business-ui`, `test:momo-p1` `55/55`, `test:scam-risk` `8/8`, `test:scam-risk-queues`, Wrangler E2E Messages & Trust) | `1` *(luu y minh bach: sau buoc Wrangler E2E cuc bo trong worktree tam co 1 file tam sinh ra trong qua trinh chay; truoc do tu buoc 1→5 la `0`)* |
| Real Chromium Cart Risk Browser | [`docs/cart_risk_browser.log`](cart_risk_browser.log) | **`CART_BROWSER_EXIT=0`** (VI & EN PASS) | `1` *(cung worktree tam)* |

### 2.2. Trien Khai Sach & Xac Minh 2 Mien Live (`ef82583`)
- **Deploy (`docs/deploy_all.log`):** `DEPLOY_ALL_EXIT=0`, **`DIRTY_PRE=0`**, **`DIRTY_POST=0`**, **`DIRTY_WARNINGS=0`** (0 canh bao dirty-tree tu Wrangler cho ca 2 project).
- **D1 Remote Migration (`docs/d1_migration_verify.log`):** `D1_MIGRATE_VERIFY_EXIT=0`, `schema_migrations total=74`, `has_0073=true`, `has_0074=true`, `expire_recompute_jobs=true`.
- **Live Release Verification (`docs/live_verify_ef82583.log`):** `LIVE_VERIFY_EXIT=0`, `PRODUCTION_VERIFY_EXIT=0` — ca `universal-mall-shop.pages.dev` (`/` `200 vi`, `/en/` `200 en`, `/api/health` D1 `7–16 ms`) va `admin-universal-mall.pages.dev` (`/` `302`, `/api/health` D1 `7–11 ms`) deu phuc vu **`X-Build-Id: ef82583`**; `scam-risk-queue-consumer.synqpe.workers.dev/health` `200 OK`.

### 2.3. Kiem Chung Live Nut `EXPIRE` & Anh Truc Quan Hau Deploy (`docs/live_ui_expire_verification_ef82583.log`)
Thuc thi tren Chrome headless that tro truc tiep vao **`https://admin-universal-mall.pages.dev/admin`** (`X-Build-Id: ef82583`) sau deploy bang tai khoan tam Rule 7 (`testverify0512`, tuyet doi khong cham `key_system_master`):
- **Live API check:** `GET /api/admin/dashboard/stats` (`200`, `depositsSource = wallet_transactions(DEPOSIT+DEPOSIT_REVERSAL/COMPLETED)`), `GET /api/admin/orders?page=1&limit=25` (`200`, `engine = D1_SQL_CTE`, `summary.scope = ALL_MATCHING_FILTER`), `GET /api/admin/scam-risk/expire-identifier` (`200`).
- **Live UI `EXPIRE` Button Test (Koda §2):**
  1. Seed tin hieu test `PHONE 0900051299` (`source = TEST_EXPIRE_LIVE_0512`, `id = sir_mx9wqjk5_0_64l7`, `REPORTED`) qua `POST /api/admin/scam-risk/import-csv` (dung `PEPPER_SALT` that) va lien ket gian hang test `sel_test_expire_live_0512` o `CAUTION (40)`.
  2. Bam truc tiep nut **`Danh dau het han`** tren giao dien live → nhap ly do → xac nhan:
     - D1 xac nhan `report.status = EXPIRED`, `expire_audit_id = rlog_exp_mx9wqvnq_1wbqy95`, `active_reported_cnt = 0`.
     - `risk_decision_logs`: dung **`1`** ban ghi `IDENTIFIER_EXPIRED_MANUAL`.
     - `scam_expire_recompute_jobs`: **`status = COMPLETED`**, `phase = DONE`, `completed = ["sel_test_expire_live_0512"]`.
     - `shop_risk_assessments`: `sel_test_expire_live_0512` chuyen tu `CAUTION (40)` → **`SAFE (0)`** (UI dem `SAFE: 3, CAUTION: 0`).
  3. **Don sach Rule 7 (`finally`):** Xoa toan bo ban ghi tam qua cac lenh `DELETE` don le → **`totalResiduals = 0`** tren toan bo 7 bang (`test_members: 0, test_reports: 0, test_jobs: 0, test_rlogs: 0, test_links: 0, test_assess: 0, test_sellers: 0`) va **`key_system_master unchanged = true`**.
- **8 anh bang chung WebP hau deploy (`docs/visual_evidence/hau_kiem_ef82583_05_12/` — tat ca `<= 81.8 KB`, `0px` tran ngang):**
  - `code_inventory_live_vi_1280x720.webp` (`70.4 KB`, `0px`) & `code_inventory_live_en_1280x720.webp` (`70.5 KB`, `0px`)
  - `orders_live_server_vi_1280x720.webp` (`53.5 KB`, `0px`) & `orders_live_server_en_1280x720.webp` (`52.3 KB`, `0px`)
  - `apikeys_scope_catalog_orders_full_vi_1280x720.webp` (`69.3 KB`, `0px`)
  - `scam_risk_live_before_expire_vi_1366x768.webp` (`81.8 KB`, `0px`), `scam_risk_live_expire_modal_vi_1366x768.webp` (`50.8 KB`), `scam_risk_live_after_expire_vi_1366x768.webp` (`81.8 KB`, `0px`)

---

## 3. Pham Vi Chua Xac Minh & Trang Thai CI
- **GitHub Actions `deploy-pages` buoc cong D1 (Deferred by Owner):** Khac voi `npm run deploy:all` cuc bo (chay bang Wrangler OAuth va da thanh cong `100%` voi Migration `0074`), workflow CI tu dong tren GitHub van dung o buoc D1 vi quyen token `code: 7403` dang duoc chu san hoan cap. Chi chay nghiem thu CI day du sau khi chu san mo lai quyen `Account → D1 → Edit` hoac cau hinh `CLOUDFLARE_D1_API_TOKEN`.
- **Du lieu don hang tren D1 Production:** Bang `orders` va `seller_orders` tren live hien deu co `0` ban ghi, nen cac kich ban phan trang `> 500` don/nguon, timestamp trung nhau, dedup, trang thai `DELIVERED`/`FAILED`/`UNKNOWN`/`pending_manual_code`, va race condition phan hoi cham duoc xac minh day du bang fixture co lap trong [`scripts/tests/test_hau_kiem_66dfb63.ts`](../scripts/tests/test_hau_kiem_66dfb63.ts) (`T6–T9`).

---

## 4. Cach Khoi Phuc An Toan (Zero Destructive Commands)
- Neu can hoan tac ma nguon ung dung ma van bao toan du lieu D1 (Migration `0074` chi them cot/bang moi, tuong thich nguoc hoan toan voi ban cu):
  ```bash
  git revert --no-commit ef82583 bf13762
  git commit -m "revert: rollback hau kiem 66dfb63 (bf13762..ef82583)"
  npm run deploy:all
  ```
- Khong can xoa bang `scam_expire_recompute_jobs` hoac cac cot `0074` khi hoan tac; du lieu kiem toan va lich su `EXPIRED` van giu nguyen ven.
