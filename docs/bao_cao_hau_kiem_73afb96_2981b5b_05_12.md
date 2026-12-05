# Báo Cáo Đợt Phát Hành — Hậu Kiểm Hợp Nhất `73afb96` & `2981b5b` (Anti `P1–P2` + Koda `§1–§5`)

- **Ngày thực hiện:** `05/12/2026`
- **Chuỗi commit code trên `main`:** `f2d201a` → `0b5d13f` → **`8416483`** (trên nền `96fb949` gồm `73afb96`, `2981b5b`, `b4aef6e`)
- **Môi trường đang phục vụ live (`X-Build-Id: 8416483`):**
  - **Web Khách (Client Storefront):** `https://universal-mall-shop.pages.dev` (Preview: `https://4e1c3cca.universal-mall-shop.pages.dev`)
  - **Web Quản Trị (Admin Console):** `https://admin-universal-mall.pages.dev` (Preview: `https://2a8487d4.admin-universal-mall.pages.dev`)
  - **Queue Consumer Worker (triển khai TRƯỚC Pages):** `https://scam-risk-queue-consumer.synqpe.workers.dev` (`Current Version ID: 54abf6f9-b325-4403-a33b-17bc2b7eff1f`, `worker_revision: "2026-12-05-lease-single-retry"`, `supports_atomic_lease: true`, `supports_resume_expire_recompute: true`)
  - **CSDL D1 dùng chung (`47webdanganh`):** `schema_migrations total = 76` (`has_0076 = true`, `core_pay_attempts = true`, `shipping_wh_events = true`, `serj_lease_cols = true`)

### Cam Kết Bảo Toàn Phạm Vi (`§0` & An Toàn Hệ Thống)
- **`apps/scamer/**`:** `0` chỉnh sửa.
- **Khóa master D1 (`key_system_master`):** Không xoay, không thu hồi, không chạm khóa live.
- **Cờ Pilot Mua bán trực tiếp 0 ₫:** Giữ **TẮT** (`enabled: false`, `allow_create: false`) theo đúng yêu cầu; đã kiểm chứng live trên `/api/peer-market/config`.
- **A1 `504` & A3 edge-cache `500`:** Giữ nguyên phạm vi tách riêng theo chỉ đạo của Wilson.

---

## 1. Bảng Đối Chiếu Toàn Bộ Hạng Mục Anti & Koda

| Hạng mục | Nguồn | Trạng thái | File chính đã sửa / tạo | Phạm vi kiểm chứng (Trung thực) |
|---|---|---|---|---|
| **Migration `0076_post_audit_durability.sql`** | Anti P1 #1/#2/#3 | ✅ Hoàn tất | [`functions/migrations/0076_post_audit_durability.sql`](../functions/migrations/0076_post_audit_durability.sql), [`d1_service.ts`](../functions/services/d1_service.ts), [`verify-and-apply-d1-migrations.mjs`](../scripts/verify-and-apply-d1-migrations.mjs) | **Live D1** (`total=76`, `has_0076=true`, `docs/d1_migration_verify.log`) + **Local SQLite** |
| **Pay-Core 4 pha bền vững, phục hồi crash, rollback `SOLD→RESERVED`, idempotent `HOLD` & guard `PAYING_CORE`** | Anti P1 #1 + Koda §2 | ✅ Hoàn tất | [`pay-core.ts`](../functions/api/seller-orders/multi/%5Bid%5D/pay-core.ts), [`marketplace_service.ts`](../functions/services/marketplace_service.ts), [`d1_service.ts`](../functions/services/d1_service.ts), [`gateway-init.ts`](../functions/api/seller-orders/multi/%5Bid%5D/gateway-init.ts), [`verify-sepay.ts`](../functions/api/seller-orders/multi/%5Bid%5D/verify-sepay.ts), [`seller_sepay_service.ts`](../functions/services/seller_sepay_service.ts), [`seller_momo_service.ts`](../functions/services/seller_momo_service.ts) | **Fixture SQLite cô lập** (`T1.1–T1.7` + `test:vouchers-p2 30/30` + `test:cf-audit-p0-p1 9/9`; chưa chạy nạp/rút thật trên live để tránh phát sinh giao dịch thật) |
| **Shipping Webhook nguyên tử, chống trùng bền vững & thứ hạng đơn điệu không hạ `DELIVERED`** | Anti P1 #2 | ✅ Hoàn tất | [`functions/api/webhooks/shipping/[carrier].ts`](../functions/api/webhooks/shipping/%5Bcarrier%5D.ts) | **Fixture SQLite cô lập** (`T2.1–T2.4` + `test:shipping-carriers` + `test:cf-audit-p0-p1 P2.1`; chưa gọi webhook hãng vận chuyển live do không giả lập mã vận đơn thật) |
| **Queue Worker lease nguyên tử (`lease_token`/`max_attempts`), 1 đường retry duy nhất & CI deploy Queue TRƯỚC Pages** | Anti P1 #3 | ✅ Hoàn tất | [`scam_risk_service.ts`](../functions/services/scam_risk_service.ts), [`workers/scam-sync-worker.ts`](../workers/scam-sync-worker.ts), [`.github/workflows/ci-deploy-pages.yml`](../.github/workflows/ci-deploy-pages.yml), [`test_pr2_d1_ci_gate.ts`](../scripts/tests/test_pr2_d1_ci_gate.ts) | **Fixture SQLite cô lập** (`T3.1–T3.4`, `test:pr2-d1-ci 23/23`) + **Live Queue Worker** (`Version ID: 54abf6f9-b325-4403-a33b-17bc2b7eff1f`, `/health` xác nhận `supports_atomic_lease: true` trước khi upload Pages) |
| **P2P: `0` ghi D1 trên `GET /api/peer-market/listings`, sweep qua `/api/cron/billing-sweep`, rate-limit `429`, Scam Risk screening & khóa config `SUPER_ADMIN`** | Anti P2 + Koda §3 | ✅ Hoàn tất (Pilot vẫn **TẮT**) | [`peer_trade_service.ts`](../functions/services/peer_trade_service.ts), [`peer-market/_router.ts`](../functions/api/peer-market/_router.ts), [`admin/peer-market/[[path]].ts`](../functions/api/admin/peer-market/%5B%5Bpath%5D%5D.ts), [`cron/billing-sweep.ts`](../functions/api/cron/billing-sweep.ts) | **Fixture SQLite cô lập** (`T4.1–T4.4`, `test:peer-market 12/12`, `test:daily-billing 27/27`) + **Live Read-Only** (`GET /api/peer-market/config` trả `enabled: false, allow_create: false`; `GET /api/peer-market/listings` `200 OK`) |
| **Koda §1 (4 mục nhỏ): comment `test_hau_kiem_a3f59aa.ts:23`, giải thích `3×110=330` & log `DELETE` Đợt 537, bỏ `.catch` nuốt lỗi `sync.ts:1211–1212`, cơ chế `DIRTY_*` thật ở `deploy-all.mjs`** | Koda §1 | ✅ Hoàn tất | [`scripts/deploy-all.mjs`](../scripts/deploy-all.mjs), [`package.json`](../package.json), [`functions/api/sync.ts`](../functions/api/sync.ts), [`test_hau_kiem_a3f59aa.ts`](../scripts/tests/test_hau_kiem_a3f59aa.ts), [`bao_cao_hau_kiem_66dfb63_05_12.md`](bao_cao_hau_kiem_66dfb63_05_12.md) | **Fixture SQLite** (`T5.1–T5.2`) + **Live `deploy:all` log** (`docs/deploy_all_8416483.log` chứa nguyên văn `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DEPLOY_SHOP_UPLOADED=0`, `DEPLOY_ADMIN_UPLOADED=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`) |
| **Koda §4: Hiệu chỉnh số khóa `peerMarket` (`119` top-level / `192` flatten) & tách số file tải lên `79`/`79` ở `2981b5b`** | Koda §4 | ✅ Hoàn tất | [`bao_cao_mua_ban_truc_tiep_05_12.md`](bao_cao_mua_ban_truc_tiep_05_12.md), [`CHANGELOG.md`](../CHANGELOG.md), [`bao_cao_khac_phuc_audit_cloudflare_05_12.md`](bao_cao_khac_phuc_audit_cloudflare_05_12.md) | **Đo tự động bằng script Node** từ `src/locales/vi.json`, `en.json` và `docs/deploy_all_2981b5b.log` |
| **Koda §5: Vá lỗi Shadow Fight mở từ gợi ý tìm kiếm hiện `0 ₫ / Hết hàng / Nút vô hiệu`** | Koda §5 | ✅ Hoàn tất | [`search_service.ts`](../functions/services/search_service.ts), [`products/[id].ts`](../functions/api/products/%5Bid%5D.ts), [`UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx), [`ProductDetailModal.tsx`](../src/components/ProductDetailModal.tsx) | **Fixture SQLite** (`T5.3`) + **Live API** (`/api/search?q=Shadow` trả `current_price: 9, stock_quantity: 2`; `/api/products/sprod_1795767321621_14zva` trả `200 OK`) + **Trình duyệt thật `1366×768`** (bấm trực tiếp dropdown `Shadow` mở modal hiển thị `VND 9`, `-91%`, `In stock`, nút `Sign In to Buy (VND 9)` bật hoạt động, `0` lỗi console) |

---

## 2. Kết Quả Kiểm Chứng 7 Cổng Trên Cây Sạch (`SHA = 8416483`)

Tất cả log thô đều được pipe trực tiếp từ `node scripts/run-release-verification.mjs --clean-worktree` và sao lưu vào `docs/`:

| Cổng | Lệnh / Phạm vi | Kết quả thực tế | File log thô |
|---|---|---|---|
| **1/7** | `tsc -p tsconfig.homepage.json --noEmit` | `exitCode = 0` (`0` lỗi) | [`docs/tsc_check_success.log`](tsc_check_success.log) |
| **2/7** | `tsc --noEmit` (toàn repo) | `1,605` lỗi (`delta = -7` so với baseline `1,612`; `ts7016Migration0073 = 0`, `ts2339CodeInventory = 0`) | [`docs/tsc_full_check.log`](tsc_full_check.log) |
| **3/7** | `npm run check:rule10` | `exitCode = 0` (`TOTAL_VIOLATIONS=0`, 3 regex = `0` matches) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| **4/7** | `npm run check:i18n` | `exitCode = 0` (`54/54` file giao diện cốt lõi PASS, `0` chuỗi cứng) | [`docs/i18n_check.log`](i18n_check.log) |
| **5/7** | `npm run check:lean` | `exitCode = 0` (`AdminApp 589.05 KB < 600 KB`, `dist/_worker.js 6.55 MB`, `dist/ 69.71 MB <= 85 MB`) | [`docs/lean_check.log`](lean_check.log) |
| **6/7** | `npm test` (toàn bộ bộ hồi quy) | `exitCode = 0` (**`37/37` suite PASS**, gồm `test:post-audit-2981b5b` `16/16`, `test:vouchers-p2` `30/30`, `test:peer-market` `12/12`, `test:pr2-d1-ci` `23/23`, `test:cf-audit-p0-p1` `9/9`, `checkmarksPassed=122, checkmarksFailed=0`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **7/7** | `npm run test:cart-risk-browser` | `exitCode = 0` (VI & EN PASS) | [`docs/cart_risk_browser.log`](cart_risk_browser.log) |

---

## 3. Bằng Chứng Triển Khai & Kiểm Chứng Live (`8416483`)

1. **D1 Migration `0076` (`docs/d1_migration_verify.log`):**
   - `PASS | schema_migrations total=76 ... has_0076=true`
   - `core_pay_attempts=true shipping_wh_events=true serj_lease_cols=true`
   - `D1_MIGRATE_VERIFY_EXIT=0`
2. **Queue Worker `scam-risk-queue-consumer` — Triển khai TRƯỚC Pages (`docs/deploy_queue_8416483.log`):**
   - `Total Upload: 246.13 KiB / gzip: 48.96 KiB`, `Current Version ID: 54abf6f9-b325-4403-a33b-17bc2b7eff1f`
   - `GET https://scam-risk-queue-consumer.synqpe.workers.dev/health` → `HTTP 200`, `ok: true`, `worker_revision: "2026-12-05-lease-single-retry"`, `supports_resume_expire_recompute: true`, `supports_atomic_lease: true`, `pepper_fingerprint: "598598ed"`, `queue_producer_bound: true`.
3. **Dual Cloudflare Pages `npm run deploy:all` (`docs/deploy_all_8416483.log`):**
   - Tóm tắt máy in nguyên văn (khớp `grep DIRTY`):
     ```text
     === DEPLOY_ALL_MACHINE_SUMMARY ===
     DIRTY_PRE=0
     DIRTY_WARNINGS=0
     DEPLOY_SHOP_UPLOADED=0
     DEPLOY_ADMIN_UPLOADED=0
     DIRTY_POST=0
     DEPLOY_ALL_EXIT=0
     ```
   - *(Ghi chú rõ: bản `0b5d13f` ngay trước đó đã tải lên `78` tệp frontend mới / `2.473` tệp sẵn có cho mỗi miền; bản `8416483` chỉ cập nhật Edge Worker `search_service.ts` nên Wrangler tải lại `_worker.js` và báo `0` tệp tĩnh mới / `2.551` tệp đã có cho cả `universal-mall-shop` `4e1c3cca` và `admin-universal-mall` `2a8487d4`.)*
4. **Live Endpoints, Security Headers & Trình Duyệt Thực (`docs/verify_pages_release_8416483.log`, `docs/live_verify_8416483.log`):**
   - `PRODUCTION_VERIFY_EXIT=0`: `X-Build-Id=8416483` trên cả 2 miền; `shop_health d1_ms: 11–15 ms`, `admin_health d1_ms: 7–9 ms`.
   - `LIVE_VERIFY_EXIT=0` (`allPassed: true`, **`14/14` checks**):
     - 6 HTML security headers đạt chuẩn trên `/`, `/en/`, `/dieu-khoan`, `/admin` (`X-Frame-Options: DENY`, `CSP`, `HSTS`, `COOP`, `nosniff`, `Referrer-Policy`); `/sync-bridge` không phát `X-Frame-Options`.
     - `GET https://admin-universal-mall.pages.dev/api/admin/vouchers` (không xác thực) → `HTTP 401 ADMIN_UNAUTHORIZED`.
     - `GET https://universal-mall-shop.pages.dev/api/peer-market/config` → `HTTP 200`, `enabled: false`, `allow_create: false`, `platform_fee_vnd: 0`.
     - `GET https://universal-mall-shop.pages.dev/api/search?q=Shadow` → `HTTP 200`, `current_price: 9`, `stock_quantity: 2`, `game_slug: "shadow-fight-4-arena-vtc-game"`.
     - `GET https://universal-mall-shop.pages.dev/api/products/sprod_1795767321621_14zva` → `HTTP 200`, `current_price: 9`, `stock_quantity: 2`.
   - **Trình duyệt thật `1366×768` (`universal-mall-shop.pages.dev`):** Gõ `Shadow` → bấm trực tiếp sản phẩm `Bộ Giftcode Shadow Fight 4: Arena-VTC Game VIP` trong dropdown gợi ý → modal mở ra hiển thị **`VND 9`** (`VND 99`, `-91%`), **`In stock`**, nút **`Sign In to Buy (VND 9)`** bật hoạt động (`disabled: false`), `0` lỗi console; trang `/en/dieu-khoan` hiển thị nguyên vẹn `Terms of Service v2.0` (`22` điều, `0` lỗi console).

---

## 4. Điểm Hoãn & Hướng Dẫn Khôi Phục (Rollback)

- **Điểm giữ nguyên / hoãn ngoài phạm vi vòng này:**
  - GitHub Actions `CLOUDFLARE_D1_API_TOKEN` (`Account → D1 → Edit`) và `CLOUDFLARE_WORKERS_API_TOKEN` (`Workers Scripts → Edit`) trên repository secrets vẫn giữ trạng thái chờ chủ sở hữu cấu hình khi mở lại deploy tự động trên GitHub Actions (workflow đã hỗ trợ tách sẵn 2 biến bí mật này).
  - A1 `504` & A3 edge-cache `500` giữ nguyên tách riêng theo chỉ đạo của Wilson.
  - Pilot P2P vẫn ở trạng thái **TẮT** (`enabled: false`, `allow_create: false`) cho đến khi chủ sàn chủ động bật bằng tài khoản `SUPER_ADMIN` hoặc khóa `ADMIN_FULL`.
- **Cách khôi phục an toàn (Zero Destructive Commands):**
  - Hoàn tác code: `git revert 8416483 0b5d13f f2d201a --no-commit && git commit -m "revert: rollback post-audit 73afb96/2981b5b batch"` rồi chạy `npm run deploy:queue && npm run deploy:all`.
  - Migration `0076_post_audit_durability.sql` là thuần bổ sung (2 bảng mới + 3 cột nullable/default mới), an toàn giữ nguyên trên D1 khi rollback code mà không ảnh hưởng dữ liệu sản xuất.
