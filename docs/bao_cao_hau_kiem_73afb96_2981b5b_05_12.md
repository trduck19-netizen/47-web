# Bao Cao Dot Phat Hanh — Hau Kiem Hop Nhat `73afb96` & `2981b5b` (Anti `P1–P2` + Koda `§1–§5`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay thuc hien:** `05/12/2026`
- **Chuoi commit code tren `main`:** `f2d201a` → `0b5d13f` → **`8416483`** (tren nen `96fb949` gom `73afb96`, `2981b5b`, `b4aef6e`)
- **Moi truong dang phuc vu live (`X-Build-Id: 8416483`):**
  - **Web Khach (Client Storefront):** `https://universal-mall-shop.pages.dev` (Preview: `https://4e1c3cca.universal-mall-shop.pages.dev`)
  - **Web Quan Tri (Admin Console):** `https://admin-universal-mall.pages.dev` (Preview: `https://2a8487d4.admin-universal-mall.pages.dev`)
  - **Queue Consumer Worker (trien khai TRUOC Pages):** `https://scam-risk-queue-consumer.synqpe.workers.dev` (`Current Version ID: 54abf6f9-b325-4403-a33b-17bc2b7eff1f`, `worker_revision: "2026-12-05-lease-single-retry"`, `supports_atomic_lease: true`, `supports_resume_expire_recompute: true`)
  - **CSDL D1 dung chung (`47webdanganh`):** `schema_migrations total = 76` (`has_0076 = true`, `core_pay_attempts = true`, `shipping_wh_events = true`, `serj_lease_cols = true`)

### Cam Ket Bao Toan Pham Vi (`§0` & An Toan He Thong)
- **`apps/scamer/**`:** `0` chinh sua.
- **Khoa master D1 (`key_system_master`):** Khong xoay, khong thu hoi, khong cham khoa live.
- **Co Pilot Mua ban truc tiep 0 ₫:** Giu **TAT** (`enabled: false`, `allow_create: false`) theo dung yeu cau; da kiem chung live tren `/api/peer-market/config`.
- **A1 `504` & A3 edge-cache `500`:** Giu nguyen pham vi tach rieng theo chi dao cua Wilson.

---

## 1. Bang Doi Chieu Toan Bo Hang Muc Anti & Koda

| Hang muc | Nguon | Trang thai | File chinh da sua / tao | Pham vi kiem chung (Trung thuc) |
|---|---|---|---|---|
| **Migration `0076_post_audit_durability.sql`** | Anti P1 #1/#2/#3 | ✅ Hoan tat | [`functions/migrations/0076_post_audit_durability.sql`](../functions/migrations/0076_post_audit_durability.sql), [`d1_service.ts`](../functions/services/d1_service.ts), [`verify-and-apply-d1-migrations.mjs`](../scripts/verify-and-apply-d1-migrations.mjs) | **Live D1** (`total=76`, `has_0076=true`, `docs/d1_migration_verify.log`) + **Local SQLite** |
| **Pay-Core 4 pha ben vung, phuc hoi crash, rollback `SOLD→RESERVED`, idempotent `HOLD` & guard `PAYING_CORE`** | Anti P1 #1 + Koda §2 | ✅ Hoan tat | [`pay-core.ts`](../functions/api/seller-orders/multi/%5Bid%5D/pay-core.ts), [`marketplace_service.ts`](../functions/services/marketplace_service.ts), [`d1_service.ts`](../functions/services/d1_service.ts), [`gateway-init.ts`](../functions/api/seller-orders/multi/%5Bid%5D/gateway-init.ts), [`verify-sepay.ts`](../functions/api/seller-orders/multi/%5Bid%5D/verify-sepay.ts), [`seller_sepay_service.ts`](../functions/services/seller_sepay_service.ts), [`seller_momo_service.ts`](../functions/services/seller_momo_service.ts) | **Fixture SQLite co lap** (`T1.1–T1.7` + `test:vouchers-p2 30/30` + `test:cf-audit-p0-p1 9/9`; chua chay nap/rut that tren live de tranh phat sinh giao dich that) |
| **Shipping Webhook nguyen tu, chong trung ben vung & thu hang don dieu khong ha `DELIVERED`** | Anti P1 #2 | ✅ Hoan tat | [`functions/api/webhooks/shipping/[carrier].ts`](../functions/api/webhooks/shipping/%5Bcarrier%5D.ts) | **Fixture SQLite co lap** (`T2.1–T2.4` + `test:shipping-carriers` + `test:cf-audit-p0-p1 P2.1`; chua goi webhook hang van chuyen live do khong gia lap ma van don that) |
| **Queue Worker lease nguyen tu (`lease_token`/`max_attempts`), 1 duong retry duy nhat & CI deploy Queue TRUOC Pages** | Anti P1 #3 | ✅ Hoan tat | [`scam_risk_service.ts`](../functions/services/scam_risk_service.ts), [`workers/scam-sync-worker.ts`](../workers/scam-sync-worker.ts), [`.github/workflows/ci-deploy-pages.yml`](../.github/workflows/ci-deploy-pages.yml), [`test_pr2_d1_ci_gate.ts`](../scripts/tests/test_pr2_d1_ci_gate.ts) | **Fixture SQLite co lap** (`T3.1–T3.4`, `test:pr2-d1-ci 23/23`) + **Live Queue Worker** (`Version ID: 54abf6f9-b325-4403-a33b-17bc2b7eff1f`, `/health` xac nhan `supports_atomic_lease: true` truoc khi upload Pages) |
| **P2P: `0` ghi D1 tren `GET /api/peer-market/listings`, sweep qua `/api/cron/billing-sweep`, rate-limit `429`, Scam Risk screening & khoa config `SUPER_ADMIN`** | Anti P2 + Koda §3 | ✅ Hoan tat (Pilot van **TAT**) | [`peer_trade_service.ts`](../functions/services/peer_trade_service.ts), [`peer-market/_router.ts`](../functions/api/peer-market/_router.ts), [`admin/peer-market/[[path]].ts`](../functions/api/admin/peer-market/%5B%5Bpath%5D%5D.ts), [`cron/billing-sweep.ts`](../functions/api/cron/billing-sweep.ts) | **Fixture SQLite co lap** (`T4.1–T4.4`, `test:peer-market 12/12`, `test:daily-billing 27/27`) + **Live Read-Only** (`GET /api/peer-market/config` tra `enabled: false, allow_create: false`; `GET /api/peer-market/listings` `200 OK`) |
| **Koda §1 (4 muc nho): comment `test_hau_kiem_a3f59aa.ts:23`, giai thich `3×110=330` & log `DELETE` Dot 537, bo `.catch` nuot loi `sync.ts:1211–1212`, co che `DIRTY_*` that o `deploy-all.mjs`** | Koda §1 | ✅ Hoan tat | [`scripts/deploy-all.mjs`](../scripts/deploy-all.mjs), [`package.json`](../package.json), [`functions/api/sync.ts`](../functions/api/sync.ts), [`test_hau_kiem_a3f59aa.ts`](../scripts/tests/test_hau_kiem_a3f59aa.ts), [`bao_cao_hau_kiem_66dfb63_05_12.md`](bao_cao_hau_kiem_66dfb63_05_12.md) | **Fixture SQLite** (`T5.1–T5.2`) + **Live `deploy:all` log** (`docs/deploy_all_8416483.log` chua nguyen van `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DEPLOY_SHOP_UPLOADED=0`, `DEPLOY_ADMIN_UPLOADED=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`) |
| **Koda §4: Hieu chinh so khoa `peerMarket` (`119` top-level / `192` flatten) & tach so file tai len `79`/`79` o `2981b5b`** | Koda §4 | ✅ Hoan tat | [`bao_cao_mua_ban_truc_tiep_05_12.md`](bao_cao_mua_ban_truc_tiep_05_12.md), [`CHANGELOG.md`](../CHANGELOG.md), [`bao_cao_khac_phuc_audit_cloudflare_05_12.md`](bao_cao_khac_phuc_audit_cloudflare_05_12.md) | **Do tu dong bang script Node** tu `src/locales/vi.json`, `en.json` va `docs/deploy_all_2981b5b.log` |
| **Koda §5: Va loi Shadow Fight mo tu goi y tim kiem hien `0 ₫ / Het hang / Nut vo hieu`** | Koda §5 | ✅ Hoan tat | [`search_service.ts`](../functions/services/search_service.ts), [`products/[id].ts`](../functions/api/products/%5Bid%5D.ts), [`UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx), [`ProductDetailModal.tsx`](../src/components/ProductDetailModal.tsx) | **Fixture SQLite** (`T5.3`) + **Live API** (`/api/search?q=Shadow` tra `current_price: 9, stock_quantity: 2`; `/api/products/sprod_1795767321621_14zva` tra `200 OK`) + **Trinh duyet that `1366×768`** (bam truc tiep dropdown `Shadow` mo modal hien thi `VND 9`, `-91%`, `In stock`, nut `Sign In to Buy (VND 9)` bat hoat dong, `0` loi console) |

---

## 2. Ket Qua Kiem Chung 7 Cong Tren Cay Sach (`SHA = 8416483`)

Tat ca log tho deu duoc pipe truc tiep tu `node scripts/run-release-verification.mjs --clean-worktree` va sao luu vao `docs/`:

| Cong | Lenh / Pham vi | Ket qua thuc te | File log tho |
|---|---|---|---|
| **1/7** | `tsc -p tsconfig.homepage.json --noEmit` | `exitCode = 0` (`0` loi) | [`docs/tsc_check_success.log`](tsc_check_success.log) |
| **2/7** | `tsc --noEmit` (toan repo) | `1,605` loi (`delta = -7` so voi baseline `1,612`; `ts7016Migration0073 = 0`, `ts2339CodeInventory = 0`) | [`docs/tsc_full_check.log`](tsc_full_check.log) |
| **3/7** | `npm run check:rule10` | `exitCode = 0` (`TOTAL_VIOLATIONS=0`, 3 regex = `0` matches) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| **4/7** | `npm run check:i18n` | `exitCode = 0` (`54/54` file giao dien cot loi PASS, `0` chuoi cung) | [`docs/i18n_check.log`](i18n_check.log) |
| **5/7** | `npm run check:lean` | `exitCode = 0` (`AdminApp 589.05 KB < 600 KB`, `dist/_worker.js 6.55 MB`, `dist/ 69.71 MB <= 85 MB`) | [`docs/lean_check.log`](lean_check.log) |
| **6/7** | `npm test` (toan bo bo hoi quy) | `exitCode = 0` (**`37/37` suite PASS**, gom `test:post-audit-2981b5b` `16/16`, `test:vouchers-p2` `30/30`, `test:peer-market` `12/12`, `test:pr2-d1-ci` `23/23`, `test:cf-audit-p0-p1` `9/9`, `checkmarksPassed=122, checkmarksFailed=0`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **7/7** | `npm run test:cart-risk-browser` | `exitCode = 0` (VI & EN PASS) | [`docs/cart_risk_browser.log`](cart_risk_browser.log) |

---

## 3. Bang Chung Trien Khai & Kiem Chung Live (`8416483`)

1. **D1 Migration `0076` (`docs/d1_migration_verify.log`):**
   - `PASS | schema_migrations total=76 ... has_0076=true`
   - `core_pay_attempts=true shipping_wh_events=true serj_lease_cols=true`
   - `D1_MIGRATE_VERIFY_EXIT=0`
2. **Queue Worker `scam-risk-queue-consumer` — Trien khai TRUOC Pages (`docs/deploy_queue_8416483.log`):**
   - `Total Upload: 246.13 KiB / gzip: 48.96 KiB`, `Current Version ID: 54abf6f9-b325-4403-a33b-17bc2b7eff1f`
   - `GET https://scam-risk-queue-consumer.synqpe.workers.dev/health` → `HTTP 200`, `ok: true`, `worker_revision: "2026-12-05-lease-single-retry"`, `supports_resume_expire_recompute: true`, `supports_atomic_lease: true`, `pepper_fingerprint: "598598ed"`, `queue_producer_bound: true`.
3. **Dual Cloudflare Pages `npm run deploy:all` (`docs/deploy_all_8416483.log`):**
   - Tom tat may in nguyen van (khop `grep DIRTY`):
     ```text
     === DEPLOY_ALL_MACHINE_SUMMARY ===
     DIRTY_PRE=0
     DIRTY_WARNINGS=0
     DEPLOY_SHOP_UPLOADED=0
     DEPLOY_ADMIN_UPLOADED=0
     DIRTY_POST=0
     DEPLOY_ALL_EXIT=0
     ```
   - *(Ghi chu ro: ban `0b5d13f` ngay truoc do da tai len `78` tep frontend moi / `2.473` tep san co cho moi mien; ban `8416483` chi cap nhat Edge Worker `search_service.ts` nen Wrangler tai lai `_worker.js` va bao `0` tep tinh moi / `2.551` tep da co cho ca `universal-mall-shop` `4e1c3cca` va `admin-universal-mall` `2a8487d4`.)*
4. **Live Endpoints, Security Headers & Trinh Duyet Thuc (`docs/verify_pages_release_8416483.log`, `docs/live_verify_8416483.log`):**
   - `PRODUCTION_VERIFY_EXIT=0`: `X-Build-Id=8416483` tren ca 2 mien; `shop_health d1_ms: 11–15 ms`, `admin_health d1_ms: 7–9 ms`.
   - `LIVE_VERIFY_EXIT=0` (`allPassed: true`, **`14/14` checks**):
     - 6 HTML security headers dat chuan tren `/`, `/en/`, `/dieu-khoan`, `/admin` (`X-Frame-Options: DENY`, `CSP`, `HSTS`, `COOP`, `nosniff`, `Referrer-Policy`); `/sync-bridge` khong phat `X-Frame-Options`.
     - `GET https://admin-universal-mall.pages.dev/api/admin/vouchers` (khong xac thuc) → `HTTP 401 ADMIN_UNAUTHORIZED`.
     - `GET https://universal-mall-shop.pages.dev/api/peer-market/config` → `HTTP 200`, `enabled: false`, `allow_create: false`, `platform_fee_vnd: 0`.
     - `GET https://universal-mall-shop.pages.dev/api/search?q=Shadow` → `HTTP 200`, `current_price: 9`, `stock_quantity: 2`, `game_slug: "shadow-fight-4-arena-vtc-game"`.
     - `GET https://universal-mall-shop.pages.dev/api/products/sprod_1795767321621_14zva` → `HTTP 200`, `current_price: 9`, `stock_quantity: 2`.
   - **Trinh duyet that `1366×768` (`universal-mall-shop.pages.dev`):** Go `Shadow` → bam truc tiep san pham `Bo Giftcode Shadow Fight 4: Arena-VTC Game VIP` trong dropdown goi y → modal mo ra hien thi **`VND 9`** (`VND 99`, `-91%`), **`In stock`**, nut **`Sign In to Buy (VND 9)`** bat hoat dong (`disabled: false`), `0` loi console; trang `/en/dieu-khoan` hien thi nguyen ven `Terms of Service v2.0` (`22` dieu, `0` loi console).

---

## 4. Diem Hoan & Huong Dan Khoi Phuc (Rollback)

- **Diem giu nguyen / hoan ngoai pham vi vong nay:**
  - GitHub Actions `CLOUDFLARE_D1_API_TOKEN` (`Account → D1 → Edit`) va `CLOUDFLARE_WORKERS_API_TOKEN` (`Workers Scripts → Edit`) tren repository secrets van giu trang thai cho chu so huu cau hinh khi mo lai deploy tu dong tren GitHub Actions (workflow da ho tro tach san 2 bien bi mat nay).
  - A1 `504` & A3 edge-cache `500` giu nguyen tach rieng theo chi dao cua Wilson.
  - Pilot P2P van o trang thai **TAT** (`enabled: false`, `allow_create: false`) cho den khi chu san chu dong bat bang tai khoan `SUPER_ADMIN` hoac khoa `ADMIN_FULL`.
- **Cach khoi phuc an toan (Zero Destructive Commands):**
  - Hoan tac code: `git revert 8416483 0b5d13f f2d201a --no-commit && git commit -m "revert: rollback post-audit 73afb96/2981b5b batch"` roi chay `npm run deploy:queue && npm run deploy:all`.
  - Migration `0076_post_audit_durability.sql` la thuan bo sung (2 bang moi + 3 cot nullable/default moi), an toan giu nguyen tren D1 khi rollback code ma khong anh huong du lieu san xuat.
