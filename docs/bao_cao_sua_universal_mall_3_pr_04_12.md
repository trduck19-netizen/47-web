# Bao Cao Dot Sua Toan Dien 3-PR Universal Mall (`A1–A8`, `B1–B5`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay phat hanh**: `04/12/2026`
- **Pham vi**: Universal Mall Storefront (`https://universal-mall-shop.pages.dev/`), Admin Portal (`https://admin-universal-mall.pages.dev/admin`), Backend Functions/D1 (`47webdanganh`) & CI GitHub Actions (`.github/workflows/ci-deploy-pages.yml`).
- **Ngoai pham vi (giu nguyen 100%)**: `apps/scamer/**` (`0` file thay doi), toan bo nhom **Dot C** (de rieng dot sau), va cac hang muc bac bo tai Muc 5 phuong an (khong xoa 20 dong `store_products` that, khong ep `CodeInventoryModule` chi doc `seller_products`, khong nhan doi scope `ALL_API_SCOPES`, khong doi `PASSWORD_PEPPER`/go `bcrypt`, khong xoa seed danh muc `0029`).
- **Moc nen (Baseline)**: `main@257f421` (`X-Build-Id: 8fb594a`).

---

## 1. Danh Sach Commit Theo Dung Thu Tu 3 PR

| PR / Dot | Commit | Noi dung chinh |
|---|---|---|
| **PR 1 (`A1–A4, A7, A8`)** | `f73db45` | Cung hoa webhook SePay & Telegram fail-closed (constant-time auth truoc khi doc body/ghi D1, gioi han `64 KB` -> `413`), ap bo HTML security headers cho toan bo response tu `_worker.ts` (bao toan 1 header CSP tren `/sync-bridge*`), go `VITE_PASSWORD_PEPPER` khoi Vite bundle & xoa `hashPassword` thua client, hop nhat bo loc hien thi tin tuc cong khai + cach ly cache admin/public (`A7`), loc allowlist giveaway & xoa sach ma tinh du phong khoi `src/data/giveaways.json` (`A8`). |
| **PR 2 (`A5, A6`)** | `517b55a` | Chuan hoa Migration `0073` thanh nguon chan ly duy nhat (`functions/migrations/migration_0073_spec.mjs`), chay nguyen tu qua `db.batch()` voi `INSERT INTO schema_migrations` dat cuoi cung (khong nuot loi `.catch(() => {})`, skip `0` ghi neu da ap dung), bo sung `--verify-only` cho `scripts/verify-and-apply-d1-migrations.mjs`, va khoa cong kiem D1 trong `.github/workflows/ci-deploy-pages.yml` truoc buoc upload Pages + mo rong buoc verify live headers & `/api/news?status=DRAFT`. |
| **PR 3 (`B1–B5`)** | `b022db5` | Thong nhat hop dong KPI (`functions/services/kpi_service.ts`, sua cot SQL thuc te tren `stats.ts` + HTTP `500` khi loi D1, tach `deposits` khoi `revenue`, `ordersAuthoritative: true` xoa cache don cu trong `adminDataService.ts`, bo `+14.8%` & `4.6k+`, bo sung `deposits` & `requestSeqRef` vao `MultiLineAnalyticsChart`), khop ton kho nghiem ngat theo `id`/`sku` qua `src/utils/inventoryStockReconcile.ts` (`B1`), bao toan san pham that co chu `"test"` trong ten (`B2`), dong bo quyen `capabilities` RBAC + canh bao co dieu kien Cloudflare Secret trong `ApiKeysModule.tsx` (`B4`), bo sung tai lieu `history`, thay `$\rightarrow$` -> `→`, chuan hoa Rule 9 `table-fixed w-full` tren `CrawlerModule` & `GamesModule`, go 17 hook `useModalEscape` trung o parent (`B5`). |
| **Hau kiem & Tinh chinh UI** | `8fb4f8a`, `0ea2ff9` | Dong bo ca assertion `B2` trong `test_post_2460494_sepay_cart.ts`, don 4 bien/import du o `sepay.ts` (giam `tsc` duoi moc nen 1.615), va bo `line-clamp-1` gay cat phu de nap vi tren `StatCard.tsx`. |

---

## 2. Doi Soat KPI & Nguyen Nhan Con So `137.189 ₫` (`B3.4`)

Khao sat truc tiep (chi doc) tren D1 production `47webdanganh` truoc khi trien khai xac nhan:

| Bang / Nguon du lieu | Trang thai thuc te tren D1 `47webdanganh` | Cach xu ly theo hop dong KPI moi (`kpi_service.ts`) |
|---|---|---|
| `orders` | `0` ban ghi | Doanh thu don hang nen tang = `0 ₫` |
| `seller_orders` (`deleted_at IS NULL`) | `0` ban ghi | Doanh thu don gian hang = `0 ₫` (khong bao gio cong kep `seller_parent_orders`) |
| `sepay_transactions` | `0` ban ghi | Tien nap SePay = `0 ₫` |
| `wallet_transactions` (`type='ORDER_PAYMENT'`, `status='COMPLETED'`) | `29` ban ghi cu (`2026-10-12` → `2026-11-20`), tong `-137.189 ₫` | **Nguyen nhan goc re**: `29` don cu nay tung duoc luu dem trong `localStorage.pine_admin_orders_v4` va bi co che Smart Merge cu giu lai vo thoi han du `orders` D1 da ve `0`. Nay `GET /api/sync` tra `orders: []`, `ordersAuthoritative: true` de xoa sach bo dem cu (chi bao toan don co `_pendingLocalSync: true`), dua Dashboard ve dung **`0 ₫`**. |
| `wallet_transactions` (`type='DEPOSIT'`, `status='COMPLETED'`) | Tach rieng hoan toan khoi doanh thu don hang | Hien thi thanh chuoi rieng **`Tien Nap Vi` (`deposits`)** tren `MultiLineAnalyticsChart` va phu de the Doanh Thu (`Asia/Ho_Chi_Minh`, UTC+7). |

---

## 3. Phan Loai 20 Dong `store_products` Tren D1 That (`B2`)

Kiem tra chi doc tren D1 `47webdanganh` xac nhan toan bo `20` dong `store_products` deu la du lieu that — **`0` dong test, `0` dong bi xoa**:

| Nhom san pham | So luong | Ma dinh danh / Vi du | Trang thai kho hien tai |
|---|---:|---|---|
| Goi so cua gian hang da duyet | `2` | `sprod_1795767321621_14zva` (*Bo Giftcode Shadow Fight 4: Arena-VTC Game VIP*), `sprod_1795767222488_bfar8` (*Bo Giftcode Hiep Khach Hanh VIP*) | `stock_quantity = 0`, `ic_total = 0` |
| Goi tien ich VS Phone chinh thuc | `18` | `ut_vs_01_basic_1d` → `ut_vs_18_mvip_30d` (tao `2026-11-19 16:50:15`, gia `11.240 ₫`–`472.086 ₫`, `is_active = 1`) | `stock_quantity = 0` |
| San pham test con sot | `0` | — | Khong xoa dong nao |

---

## 4. Ghi Chu Bao Mat & Van Hanh Quan Trong Cho Chu San

1. **Khuyen nghi xoay ma Giveaway cu (`A8`)**: Dot PR 1 da loai bo hoan toan cac truong `codes_pool` / `claim_history` tinh khoi `src/data/giveaways.json` (3 chien dich mau cu tung chua 19, 18 va 30 ma tinh; toan bo da go khoi ma nguon va khong ghi ma tho trong log). Neu bat ky dot phat nao trong 3 chien dich cu do van con ma that chua thu hoi, chu san nen xoay ma moi truc tiep trong Admin.
2. **Mo ta chinh xac cong uy quyen Admin lien mien (`login.ts:35–41`)**: Header `X-Internal-Auth-Hop-Proof` trong `functions/api/auth/login.ts` dung bam **`SHA-256`** (`crypto.subtle.digest('SHA-256', ...)`), khong phai HMAC.
3. **Bi mat CI cho cong kiem D1 (`A6`)**: Workflow `.github/workflows/ci-deploy-pages.yml` tu dong chay `verify-and-apply-d1-migrations.mjs --remote` truoc khi upload Pages bang `CLOUDFLARE_D1_API_TOKEN` (du phong sang `CLOUDFLARE_API_TOKEN`). Neu `CLOUDFLARE_API_TOKEN` hien tai tren GitHub Secrets chi co quyen `Cloudflare Pages: Edit`, chu san can them Secret `CLOUDFLARE_D1_API_TOKEN` co quyen `Account → D1 → Edit` tren GitHub Repository Settings de workflow CI tu chay migration D1 khong loi quyen.
4. **D1 `47webdanganh` sau kiem tra `A5`**: Bang ton tai thuc te la `seller_media_assets` (`0` dong), khong co `seller_product_media`; cau hinh `wcg_admin_sepay_v4` va `wcg_master_state_v4.sepay` deu sach trang thai ngat ket noi nen **khong can them Migration bu `0074`**.

---

## 5. Bang Chung Kiem Chung Tu Dong & Truc Quan (Trich Truc Tiep Tu Log Tho)

| Hang muc kiem chung | File log / Bang chung trong repo | Ket qua thuc te |
|---|---|---|
| **Full Test Suite (`npm test`)** | [`docs/test_suite_full.log`](test_suite_full.log) | **`FULL_SUITE_EXIT=0` — `31/31` suite PASS** (gom `test:pr1-security` `80/80`, `test:pr2-d1-ci` `23/23`, `test:pr3-business-ui` `18/18`, `test:post-2460494-sepay-cart` `27/27`, `test:post-2460494-auth-csp` `19/19`, `test:post-2460494-ui-polish` `5/5`, Wrangler E2E Messages & Trust) |
| **Cart Risk Browser E2E (Chrome thuc)** | [`docs/cart_risk_browser.log`](cart_risk_browser.log) | **`CART_BROWSER_EXIT=0`** — PASS ca `vi` va `en` |
| **Rule 10 Security Scan** | [`docs/rule10_scan.log`](rule10_scan.log) | **`TOTAL_VIOLATIONS=0`** (0 khoa `wcg_*`, 0 token Telegram, 0 private key) |
| **i18n Guard Scanner** | [`docs/i18n_full_check.log`](i18n_full_check.log) | **`50/50` file giao dien PASS**, `apiKeys` doi xung `95/95` khoa VI/EN |
| **Two-Pass TypeScript Check** | [`docs/tsc_full_check.log`](tsc_full_check.log) | Pass 1 (`tsconfig.homepage.json --listFiles`): **`exit 0`**; Pass 2 (`tsconfig.json`): **`1.612`** dong `error TS` (giam rong **`-3`** so voi moc nen `1.615`; **`0` loi** tren toan bo 7 file moi + `sepay.ts`, `telegram/webhook.ts`, `DashboardModule.tsx`, `MultiLineAnalyticsChart.tsx`, `ApiKeysModule.tsx`) |
| **Build & Lean Guard** | [`docs/build_success.log`](build_success.log), [`docs/lean_guard_check_success.log`](lean_guard_check_success.log) | **`9/9 PASS`, 0 canh bao, 0 loi**: `AdminApp 580.52 KB` (`< 600 KB`), `dist/_worker.js 7.98 MB` (`<= 10 MB`), `dist/ 70.87 MB` (`<= 85 MB`) |
| **Headless Chrome Visual (`1280×720` & `1366×768`, VI/EN)** | [`docs/visual_evidence/remediation_3pr_04_12/`](visual_evidence/remediation_3pr_04_12/) (`9` anh WebP `23.6–74.7 KB`) | **`VISUAL_VERIFICATION_PASS=1`**: `CSP_VIOLATIONS=0`, `CONSOLE_EXCEPTIONS=0`, `docOverflow=0`, `maxTableOverflow=0` o ca `1280×720` va `1366×768` voi sidebar mo rong; xac nhan Dashboard hien thi `0 ₫` (khong sot `137.189 ₫`, `+14.8%`, `4.6k+`), Modal Rotate Master hien canh bao Cloudflare Secret co dieu kien, tab `history` hien thi `/api/admin/history`, Crawler 0 `$\rightarrow$` |

---

## 6. Huong Dan Khoi Phuc An Toan (Zero Destructive Commands)

Neu can hoan tac bat ky PR nao, uu tien dung `git revert` (tuyet doi khong dung `git reset --hard`):

```bash
# Hoan tac rieng PR 3 (va 2 commit tinh chinh di kem)
git revert 0ea2ff9 8fb4f8a b022db5

# Hoan tac rieng PR 2
git revert 517b55a

# Hoan tac rieng PR 1
git revert f73db45
```
