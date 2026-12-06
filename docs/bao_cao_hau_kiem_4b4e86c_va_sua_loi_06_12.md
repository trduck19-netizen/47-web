# Báo Cáo Hậu Kiểm & Sửa Lỗi Đợt `4b4e86c` / `6124f6c` → `a199188` (06/12/2026 — Giai Đoạn A)

## 1. Tóm Tắt Phát Hành & Ranh Giới An Toàn (Phương Án 1 — Giai Đoạn A)
- **Nền đối chiếu:** `6124f6c` (mã live trước đó `4b4e86c`).
- **Chuỗi 10 commit mã nguồn (tách độc lập theo từng lỗi để `git revert` từng mục an toàn):**
  1. `fe61ba7` — `fix(voucher): fail-closed on missing voucher tables in releasePlatformVoucherAtomic (Muse #3)`
  2. `7e64117` — `fix(digital-watch): classify post-batch read errors separately from deleted rules & pin cursor (Muse #4)`
  3. `6da9aaa` — `fix(storefront): preserve product/package & restore focus across auth cancel/success (Muse #5)`
  4. `44c0cea` — `fix(storefront): enforce server-backed product-seller trust badges & separate promo pills (Muse #6)`
  5. `41578b5` — `fix(storefront): update escrow protection shortcut & vault copy to 48h / 168h (Muse #7)`
  6. `2b78034` — `fix(admin): track independent config/sellers/reports states & lock Save until loaded in PeerMarketModule (Koda #7)`
  7. `c08db9c` — `chore(release): full-file dist manifest, strict tsc 1601 gate, UTF-8 guard, K2/K3 scripts & test suite (Koda #1-#6)`
  8. `2539cde` — `fix: hoist ProductDetailModal focus hooks above early return, wire language in CartDrawerModal & type SearchResultItem trust fields`
  9. `f40acdb` — `fix(deploy): pass space-safe relative dist path to wrangler pages deploy on Windows`
  10. `a199188` — `fix(sync-lite): project server-backed seller_status, seller_verified & is_official into public storeProducts (Muse #6)`
- **Trạng thái CI trước khi deploy (một đường deploy duy nhất cho mỗi SHA):**
  - GitHub Actions run `47604828308` trên `a199188`: job `Test & Clean Build` (`ubuntu-latest`, `45/45` suites) **PASS**; job `Deploy Cloudflare Pages` dừng đúng ở cổng D1 `code: 7403` (mục §B2 chờ chủ sở hữu cấp quyền D1 cho token CI — `0` upload Pages từ CI).
- **Môi trường Production (Cloudflare Pages — upload đúng 1 gói `dist/` đã xác minh qua manifest SHA-256 `8f72c0075b1b1f9ecce7dfcde747d6c40bce32a9f0df0eb67859e00e972edd38`):**
  - Web Khách: `https://universal-mall-shop.pages.dev` (bản `6b055167`, `X-Build-Id: a199188`, `shop_d1_ms: 8–9 ms`, mẫu `[9,8,8,8,8]`)
  - Web Quản Trị: `https://admin-universal-mall.pages.dev` (bản `84215df7`, `X-Build-Id: a199188`, `admin_d1_ms: 7–10 ms`, mẫu `[8,8,10,7,8]`)
  - Shared D1 (`47webdanganh`): `schema_migrations total=79` (**`0` migration D1 mới**, `D1_MIGRATE_VERIFY_EXIT=0`).
- **Ranh giới an toàn bảo toàn tuyệt đối:**
  - `0` thay đổi trong `apps/scamer/**` (tách khỏi phạm vi bảng §C).
  - Không xoay/thu hồi khóa chủ D1 `key_system_master`.
  - Giữ nguyên **TẮT toàn bộ 7 cờ tính năng hàng số** và **TẮT toàn bộ 3 công tắc P2P Pilot** trên production live.
  - **Giai đoạn A (`K2`):** `0` lệnh ghi dữ liệu sản phẩm lên D1 production (`mutations_executed: 0`); chỉ xuất tệp xem trước `--dry-run` tại [`docs/k2_update_descriptions_06_12_preview.log`](k2_update_descriptions_06_12_preview.log) chờ chủ sở hữu chốt câu chữ.
  - Không đụng bất kỳ hạng mục nhóm §B nào chờ chủ sở hữu (`B1`–`B12`).

---

## 2. Kết Quả Chi Tiết Từng Hạng Mục (`M3–M7`, `K1–K7`)

| Mã | Hạng mục | Commit & Tệp chính | Bằng chứng kiểm chứng thực tế |
|---|---|---|---|
| **Muse #3** | Fail-closed khi thiếu bảng `vouchers` / `voucher_redemptions` trong `releasePlatformVoucherAtomic` | `fe61ba7` — [`functions/services/voucher_helper.ts`](../functions/services/voucher_helper.ts), [`scripts/tests/test_post_84465ed_handoff_fixes.ts`](../scripts/tests/test_post_84465ed_handoff_fixes.ts) | Gỡ bỏ hoàn toàn nhánh nuốt `/no such table/i`; mọi lỗi truy vấn kiểm định đều trả `{ ok: false, released: false, error }` mà không đóng dấu `voucher_released_at` / `COMPENSATED`. Test `M1.4` kiểm cả thiếu `vouchers` lẫn thiếu `voucher_redemptions` qua helper, checkout `pay-core.ts` và `pay_core_reaper_service.ts`, sau đó khôi phục bảng & chạy lại 2 lần phân biệt `released: true` vs `alreadyTerminal: true` (**PASS**). |
| **Muse #4** | Phân tách 3 hướng đọc hậu batch & ghim con trỏ Săn mã khi lỗi đọc+ghi đồng thời | `7e64117` — [`functions/services/digital_watch_service.ts`](../functions/services/digital_watch_service.ts), [`scripts/tests/test_post_84465ed_handoff_fixes.ts`](../scripts/tests/test_post_84465ed_handoff_fixes.ts) | Thay `.catch(() => null)` bằng `try/catch` rõ 3 nhánh: (a) đã chuyển khớp, (b) quy tắc thực sự bị xóa (`curRule === null`), (c) lỗi đọc hậu kiểm (`verifyReadFailed`) hoặc vẫn chưa khớp → `sawFailure = true`, `failedNotifications += 1`, giữ con trỏ tại `lastCleanRuleId`, mã lỗi vận hành chuẩn hóa (`WATCH_NOTIFY_BATCH_AND_VERIFY_READ_FAILED` / `WATCH_NOTIFY_BATCH_FAILED`). Test `M5.2` (8 quy tắc `> batch_limit=5`, tiêm lỗi đọc+ghi đồng thời, ghim con trỏ ở `dwr_m4_02` & quay vòng `dwr_m4_08 → dwr_m4_01`, xóa lành tính `dwr_m4_06`, 2 luồng song song) **PASS** + Chrome CDP fixture hộp thông báo Săn mã hiển đúng **1** thông báo. |
| **Muse #5** | Bảo toàn ngữ cảnh sản phẩm/gói & khôi phục focus qua `AuthModal` (hủy & đăng nhập thành công) | `6da9aaa`, `2539cde` — [`src/utils/authReturnContext.ts`](../src/utils/authReturnContext.ts), [`src/components/ui/AccessibleModalShell.tsx`](../src/components/ui/AccessibleModalShell.tsx), [`src/components/AuthModal.tsx`](../src/components/AuthModal.tsx), [`src/components/ProductReviewsSection.tsx`](../src/components/ProductReviewsSection.tsx), [`src/components/ProductDetailModal.tsx`](../src/components/ProductDetailModal.tsx), [`src/App.tsx`](../src/App.tsx) | Bộ điều khiển tiêu thụ 1 lần `createAuthReturnController` + `onClose('cancel' \| 'success')`, giữ đúng 1 `<dialog>` mở, `0` tự động tạo đơn, mở login từ header tự xóa ngữ cảnh sản phẩm. Fixture Chrome CDP xác nhận Desktop (`1366×768`) & Mobile (`390×844` VI/EN): chọn gói 2 `Gói VIP Plus (180)` → mở `AuthModal` → `Escape`/nút `X`/đăng nhập thành công đều quay lại đúng sản phẩm + gói 2 (`Sign In to Buy (VND 180)` / `Buy Now (VND 180)` / `Đăng Nhập Để Mua (180đ)`), focus về đúng nút kích hoạt (`desktop-buy` / `mobile-buy` / `reviews`, không rơi về `BODY`), `0` đơn tự tạo; live Chrome CDP (`a199188`) xác nhận Desktop & Mobile **PASS**. |
| **Muse #6** | Huy hiệu tin cậy sản phẩm–shop có căn cứ máy chủ (`0` suy diễn slug) & tách pill khuyến mãi + chặn chiếm `Mall` ở giỏ cũ | `44c0cea`, `2539cde`, `a199188` — [`functions/services/d1_service.ts`](../functions/services/d1_service.ts), [`functions/api/products/index.ts`](../functions/api/products/index.ts), [`functions/api/products/[id].ts`](../functions/api/products/%5Bid%5D.ts), [`functions/api/stores/[slug]/products.ts`](../functions/api/stores/%5Bslug%5D/products.ts), [`functions/services/search_service.ts`](../functions/services/search_service.ts), [`functions/api/sync-lite.ts`](../functions/api/sync-lite.ts), [`functions/api/cart/index.ts`](../functions/api/cart/index.ts), [`src/utils/productCardPresenter.ts`](../src/utils/productCardPresenter.ts), `ProductCard.tsx`, `StoreView.tsx`, `UniversalMallView.tsx`, `ProductDetailModal.tsx`, `CartDrawerModal.tsx` | Bổ sung `seller_status`, `seller_verified` (`!is_official && status==='ACTIVE'`), `is_official` (`seller_id==='seller_universal_mall' && status==='ACTIVE'`) trên toàn bộ API công khai (gồm cả `/api/sync-lite` bắt được khi hậu kiểm live `f40acdb` → vá tại `a199188`). Giỏ hàng đối soát chủ sở hữu thật theo `productId` mà không làm đổi khóa gom nhóm thanh toán. Test `M6.1`/`M6.2` + Chrome CDP fixture xác nhận đủ 5 trường hợp (Chính hãng `Mall`, Đối tác `ACTIVE` `anhlinh` → `Verified`/`Đã xác minh` + pill riêng `VIP Deal`, `TRIAL` → ẩn, slug spoof `universal-mall-official` thiếu status → ẩn, giỏ cũ mang fallback `seller_universal_mall` của `anhlinh` → `Verified` không `Mall`, món không rõ chủ → ẩn). Live Chrome CDP (`a199188`) xác nhận `anhlinh` hiện nhất quán `Verified` (EN) / `Đã xác minh` (VI) trên Store & Modal (`0` chữ `Mall` cứng). |
| **Muse #7** | Đồng bộ lối tắt bảo hộ & thẻ Tủ Mã sang `Bảo hộ 48h / 168h` / `48h / 168h Protection` | `41578b5` — [`src/locales/vi.json`](../src/locales/vi.json), [`src/locales/en.json`](../src/locales/en.json), [`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx) | Chuẩn hóa khóa dịch + thẻ Tủ Mã/Bảo chứng; giữ nguyên tiêu đề tùy chỉnh hợp lệ từ Admin nhưng tự chuẩn hóa chuỗi cũ khớp đúng `"Bảo Hộ 168H"` / `"168H Protection"`. Live Chrome CDP (`a199188`) xác nhận lối tắt hiện đúng `Bảo hộ 48h / 168h` (VI) và `48h / 168h Protection` (EN), bấm vào mở modal chính sách 48h hàng số / 168h hàng vật lý qua Ví Core. |
| **Koda #1 & #6** | Build-once + manifest SHA-256 toàn bộ mọi tệp ngoài `dist/` + đồng nhất byte/KiB/MiB + khóa `tscPass2 <= 1601` + UTF-8 Guard cổng 8 | `c08db9c`, `f40acdb` — [`scripts/lib/dist-manifest.mjs`](../scripts/lib/dist-manifest.mjs), [`scripts/build.cjs`](../scripts/build.cjs), [`scripts/check-lean-budgets.cjs`](../scripts/check-lean-budgets.cjs), [`scripts/run-release-verification.mjs`](../scripts/run-release-verification.mjs), [`scripts/deploy-all.mjs`](../scripts/deploy-all.mjs), [`scripts/check-docs-logs-utf8.mjs`](../scripts/check-docs-logs-utf8.mjs), [`scripts/verify-pages-release.mjs`](../scripts/verify-pages-release.mjs), [`scripts/extract-release-metrics.mjs`](../scripts/extract-release-metrics.mjs) | `run-release-verification.mjs` chỉ truyền đúng allowlist `VITE_TURNSTILE_SITE_KEY` (không sao chép `.env.production`), khóa `tscPass2 <= 1601` (chặn 1.602), chạy cổng `8/8 utf8LogGuard` trước khi chốt `finishedAt = timestamp`, và xuất `dist/` + `.verified-dist-manifest.json` ngoài `dist/`. `deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json` kiểm SHA-256 toàn bộ `2.571/2.571` tệp trước khi upload (test `K1/K6` chặn được giả mạo cùng độ dài byte, tệp thừa, tệp thiếu, manifest nằm trong `dist/`). Kết quả `extract-release-metrics.mjs a199188`: **`leanMatchesDeployExact: true`**! |
| **Koda #2** | Giai đoạn A: Script mô tả nguyên tử CAS (xử lý `store_products.seller_id IS NULL`) & bản xem trước `--dry-run` (`0` ghi live) | `c08db9c` — [`scripts/update-real-products-descriptions.mjs`](../scripts/update-real-products-descriptions.mjs), [`docs/k2_update_descriptions_06_12_preview.log`](k2_update_descriptions_06_12_preview.log) | Test `K2.1` trên SQLite cô lập mô phỏng đúng cấu trúc D1 thật (`store_products.seller_id IS NULL`): sửa xen giữa trên 1 dòng → rollback 100% nguyên tử; apply sạch cập nhật đúng 3 nơi (`seller_products`, `store_products`, `wcg_admin_store_products_v4`) + tăng `catalog_epoch` riêng biệt (giá `90/99` & `9/99` nguyên vẹn); rollback đảo ngược sạch & tự hủy nếu seller sửa sau apply. Trên production chỉ chạy `--dry-run` (`mutations_executed: 0`, `all_targets_match_expected_state: true`). |
| **Koda #3** | Làm sạch log điều tra giá HKH (`0` PII / `0` dump JSON thô) + kết luận đúng phạm vi | `c08db9c` — [`scripts/audit-k3-hkh-forensics.mjs`](../scripts/audit-k3-hkh-forensics.mjs), [`docs/k3_hkh_price_d1_forensics.log`](k3_hkh_price_d1_forensics.log) | Ghi nguyên văn 5 câu SQL chỉ đọc, đối chiếu giờ VN↔UTC (`19:27–20:47 VN = 12:27–13:47 UTC`), chỉ in trường giá/nguồn/loại sự kiện/mốc giờ (`OTHER_REDACTED`, `0` PII/email/snapshot thô), kèm kết luận đúng phạm vi (không kết luận tuyệt đối hóa ngoài dữ liệu D1). |
| **Koda #4** | Đo đúng danh sách thẻ danh mục của `StoreView` trên `/en/store` & `/store` | [`docs/visual_cdp_verify_a199188.log`](visual_cdp_verify_a199188.log) | Đính chính phạm vi `digitalCount: 0` cũ (từng đo nút sub-nav trên thanh đầu trang). Log live mới `docs/visual_cdp_verify_a199188.log` ghi rõ `storeCategoryTabLabels` của `StoreView`: EN `digitalGoodsTabCount=1` (`"Digital Goods"`), VI `digitalGoodsTabCount=1` (`"Hàng số"`). |
| **Koda #5** | Trích xuất tự động số đo từ log thô & đính chính số liệu báo cáo 05/12 | [`scripts/extract-release-metrics.mjs`](../scripts/extract-release-metrics.mjs), [`docs/bao_cao_hau_kiem_84465ed_va_sua_loi_05_12.md`](bao_cao_hau_kiem_84465ed_va_sua_loi_05_12.md), [`CHANGELOG.md`](../CHANGELOG.md) | Đã đính chính sai lệch số D1 health của bản `4b4e86c` (`15–21 ms` / `7–12 ms` theo `docs/verify_pages_release_4b4e86c.log`, không phải `9–15 ms` / `8–18 ms`). Toàn bộ số liệu đợt `a199188` trích xuất máy móc trực tiếp bằng `extract-release-metrics.mjs`. |
| **Koda #7** | Tách 3 trạng thái độc lập (`config`/`sellers`/`reports`) & khóa nút Lưu khi chưa tải xong trong `PeerMarketModule` | `2b78034` — [`src/admin/utils/peerMarketAdminState.ts`](../src/admin/utils/peerMarketAdminState.ts), [`src/admin/modules/PeerMarketModule.tsx`](../src/admin/modules/PeerMarketModule.tsx), `vi.json`, `en.json` | Khóa nút Lưu + chặn runtime `handleSaveConfig()` (`0` POST) trừ khi CẢ `config` và `pilot-sellers` đều tải hợp lệ theo schema; lỗi `reports` cô lập trong bảng báo cáo không chặn lưu cấu hình; phân biệt rõ `Syncing...` / lỗi / rỗng thật (`0` nháy `0 / 0 selected`). Xác minh Chrome CDP fixture `1280×720` PASS cả 5 kịch bản (tải trễ `1200ms`, lỗi `config 500` + Retry, lỗi `sellers 500` + Retry, lỗi `reports 500` vẫn sửa/bật chip `1/2 → 2/2` & lưu POST thành công, `overflowPx <= 0`). |

---

## 3. Bằng Chứng 8-Gate Clean-Worktree & Triển Khai (`a199188` — 100% Trích Xuất Tự Động)
- **8-Gate Clean-Worktree ([`docs/release_verification_summary.json`](release_verification_summary.json)):**
  - `SHA=a199188`, `cleanWorktree=true`, `publicEnvKeys=["VITE_TURNSTILE_SITE_KEY"]`, **`DIRTY_FILES=0` trên cả 8/8 cổng (`0` skipped)**.
  - `startedAt`: `2026-12-06T03:45:23.793Z` → `finishedAt = timestamp`: `2026-12-06T03:48:52.735Z` (chốt sau Gate 8 `03:48:46.541Z`).
  - `1/8 tscPass1`: `exitCode=0` ([`docs/tsc_check_success.log`](tsc_check_success.log))
  - `2/8 tscPass2`: `totalErrors=1601` (`baselineCurrent=1601`, `deltaVsCurrentBaseline=0`, `baselineGatePassed=true`, `tscFullExitCode=2`, `deltaVsA3f59aa=-11`; [`docs/tsc_full_check.log`](tsc_full_check.log)) — *phạm vi*: bộ kiểm thử phát hành đạt 100%, kiểm kiểu toàn repo giữ nguyên mốc nợ lịch sử `1.601` (`0` lỗi mới).
  - `3/8 check:rule10`: `exitCode=0`, `TOTAL_VIOLATIONS=0` ([`docs/rule10_secrets_check.log`](rule10_secrets_check.log))
  - `4/8 check:i18n`: `exitCode=0`, `73/73` file sạch ([`docs/i18n_check.log`](i18n_check.log))
  - `5/8 check:lean`: `exitCode=0`, `9/9 PASS` — **`AdminApp-Bi25m7SO.js | 608743 B | 594.48 KiB`** (`sha256: 0e7c8dcd63f7...`), **`_worker.js | 7276803 B | 6.94 MiB`** (`sha256: cd873270c5d8...`), **`dist/ | 2571 files | 74283376 B | 70.84 MiB`** ([`docs/lean_check.log`](lean_check.log))
  - `6/8 npm test`: `exitCode=0`, **`45/45` suites (`184` checkmarks passed, `0` failed)** — gồm `test:post-84465ed-handoff` (`10/10`) và bộ mới `test:post-4b4e86c-handoff` (`8/8`) ([`docs/test_suite_full.log`](test_suite_full.log))
  - `7/8 cartRiskBrowser`: `exitCode=0`, `PASS vi` & `PASS en` ([`docs/cart_risk_browser.log`](cart_risk_browser.log))
  - `8/8 utf8LogGuard`: `exitCode=0`, `checked=51, failed=0`, `selfLogEncoding="UTF-8"` ([`docs/utf8_log_guard.log`](utf8_log_guard.log))
- **Triển khai & Hậu kiểm Live (`a199188`, 100% UTF-8):**
  - Deploy & Metrics: [`docs/deploy_all_a199188.log`](deploy_all_a199188.log) (`DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true`, `DIST_MANIFEST_DIGEST=8f72c0075b1b1f9ecce7dfcde747d6c40bce32a9f0df0eb67859e00e972edd38`, `UTF8_LOG_GUARD_EXIT=0`, `D1_MIGRATE_VERIFY_EXIT=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`) & đối chiếu tự động [`docs/release_metrics_a199188.json`](release_metrics_a199188.json) (`leanMatchesDeployExact=true`).
  - Release Verify: [`docs/verify_pages_release_a199188.log`](verify_pages_release_a199188.log) (`PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=a199188` cả 2 miền, `shop_d1_ms: 8–9 ms [9,8,8,8,8]`, `admin_d1_ms: 7–10 ms [8,8,10,7,8]`, Queue `/health` `200`).
  - Policy Links: [`docs/verify_policy_links_a199188.log`](verify_policy_links_a199188.log) (`36/36` HTTP `200 OK`).
  - Public Artifacts: [`docs/audit_public_test_artifacts_a199188.log`](audit_public_test_artifacts_a199188.log) (`0` sản phẩm test công khai).
  - Live Chrome CDP: [`docs/visual_cdp_verify_a199188.log`](visual_cdp_verify_a199188.log) (`VISUAL_CDP_VERIFY_EXIT=0`, `consoleErrors=[]`).

---

## 4. Bảng Đối Soát Chỉ Đọc §C (`C1–C10`, Tách `apps/scamer/**` Khỏi Phạm Vi)
Nguồn trích xuất trực tiếp từ [`docs/live_api_audit_a199188.log`](live_api_audit_a199188.log) (`LIVE_API_AUDIT_EXIT=0`, `allParityPassed: true`):

| Mã | Hạng mục đối soát chỉ đọc | Kết quả Live (`a199188`) | Trạng thái |
|---|---|---|---|
| **C1** | Đồng bộ `X-Build-Id` & `/api/health` 2 miền Pages | `shop=a199188` (D1 `8–9 ms`), `admin=a199188` (D1 `7–10 ms`) | **PASS** |
| **C2** | Thống kê danh mục `/api/stats` | `593` game / `14.370` tổng mã / `12.026` active (`stale=false`, `degraded=false`) | **PASS** |
| **C3** | Sản phẩm thử nghiệm tồn dư công khai (`/api/products`) | `2` sản phẩm thật, `0` sản phẩm test công khai | **PASS** |
| **C4** | 7 cờ tính năng hàng số (`/api/digital/features`) | Cả `7/7` đều `false` (`offer_compare`, `digital_watch`, `pick_bundle`, `renewal_reminder`, `gift_choice`, `group_buy`, `denomination_mix`) | **PASS** |
| **C5** | Công tắc P2P Pilot (`/api/peer-market/config`) | `enabled=false`, `allow_create=false` (`pilot_open_all_sellers` giữ riêng tư phía admin, `false` trên D1) | **PASS** |
| **C6** | 2 sản phẩm thật (`anhlinh`) & Giai đoạn A `0` ghi D1 | Cả `bfar8` (`90/99`, desc `'a'`) và `14zva` (`9/99`, desc `'k'`) trả `seller_status="ACTIVE", seller_verified=true, is_official=false` ở cả `/api/products`, `/api/products/:id` và `/api/sync-lite` | **PASS** |
| **C7** | Gian hàng đối tác `/api/stores/anhlinh` | `id=sel_1795766960320_2612w`, `status=ACTIVE`, `reputation_score=100` | **PASS** |
| **C8** | Bố cục trang chủ & tài trợ (`/api/homepage-sections`, `/api/sponsored/active`) | Cả 2 trả HTTP `200` | **PASS** |
| **C9** | Tuyến Cửa hàng song ngữ (`/store`, `/en/store`) | Cả 2 trả HTTP `200`, có `<div id="root">`, `digitalGoodsTabCount=1` ở cả VI và EN | **PASS** |
| **C10** | Tuyến pháp lý & chính sách (`/terms`, `/privacy`, `/policy/commerce`, 36 link) | `36/36` HTTP `200 OK` | **PASS** |

*Ghi chú phạm vi:* `apps/scamer/**` được giữ tách biệt hoàn toàn ngoài bảng §C theo đúng Kế hoạch v2 đã chốt (`0` chỉnh sửa trong `apps/scamer/**`).

---

## 5. Giai Đoạn B (`K2` — Chờ Chủ Sở Hữu Chốt Câu Chữ Mô Tả) & Nhóm §B Chờ Chủ Sở Hữu
- **Giai đoạn B (`K2` — Bản xem trước không ghi D1 trong [`docs/k2_update_descriptions_06_12_preview.log`](k2_update_descriptions_06_12_preview.log)):**
  1. `sprod_1795767321621_14zva` (*Bộ Giftcode Shadow Fight 4: Arena-VTC Game VIP*, hiện tại `'k'`, giá giữ nguyên `9/99`):
     > *"Bộ Giftcode VIP dành cho Shadow Fight 4: Arena (VTC Game) do gian hàng anhlinh cung cấp. Mã được giao tự động vào Tủ Mã sau khi thanh toán thành công, hỗ trợ bảo hành 24 giờ và áp dụng chính sách bảo hộ Ví Core 48 giờ đối với hàng số."*
  2. `sprod_1795767222488_bfar8` (*Bộ Giftcode Hiệp Khách Hành VIP*, hiện tại `'a'`, giá giữ nguyên `90/99`):
     > *"Bộ Giftcode VIP dành cho game Hiệp Khách Hành do gian hàng anhlinh cung cấp. Mã được giao tự động vào Tủ Mã sau khi thanh toán thành công, hỗ trợ bảo hành 24 giờ và áp dụng chính sách bảo hộ Ví Core 48 giờ đối với hàng số."*
  - Chỉ chạy ghi D1 khi chủ sở hữu duyệt chính xác câu chữ (hoặc gửi câu chữ chỉnh sửa riêng).
- **Hạng mục nhóm §B chờ chủ sở hữu (giữ nguyên không tự ý sửa):**
  - **Muse #1 / `B12` (`CRON_SECRET`)**: Đồng bộ `CRON_SECRET` trên GitHub Actions Secrets khớp Cloudflare Pages production và chạy thử 1 lượt `Daily Billing Sweep Cron` để lấy bằng chứng HTTP 200 đủ 5 pha.
  - **Muse #2 / `B2` (`CLOUDFLARE_D1_API_TOKEN` `code: 7403`)**: Bổ sung quyền `Account → D1 → Edit` cho token CI của `ci-deploy-pages.yml` để luồng deploy CI chạy qua cổng D1.
  - **`B1` (`GEMINI_API_KEY`) & `B3`–`B11`**: Giữ nguyên chờ quyết định vận hành của chủ sở hữu.

---

## 6. Hướng Dẫn Khôi Phục An Toàn (Tách Riêng Rollback Pages & Rollback Dữ Liệu `K2`)
1. **Khôi phục mã nguồn / Cloudflare Pages (0 migration D1 mới):**
   - Khôi phục từng lỗi độc lập bằng `git revert <sha>` (ví dụ `git revert a199188 44c0cea` cho riêng Muse #6, hoặc `git revert fe61ba7` cho riêng Muse #3 — tuyệt đối không dùng `git reset --hard`), sau đó kiểm định lại và triển khai bằng `node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json`.
   - Riêng trước khi hoàn tác nhánh Ví Core (`fe61ba7`), kiểm tra trước `SELECT id, status FROM seller_core_payment_attempts WHERE status NOT IN ('SETTLED', 'COMPENSATED')`.
2. **Khôi phục riêng dữ liệu mô tả `K2` (nếu sau này Giai đoạn B được duyệt và cần quay lại):**
   - Dùng cơ chế CAS đảo ngược `executeK2AtomicDescriptionTransition(..., { mode: 'rollback' })` — chỉ khôi phục về `'k'`/`'a'` nếu mô tả vẫn khớp đúng văn bản Giai đoạn B; nếu seller đã chỉnh sửa tay sau đó, giao dịch tự hủy nguyên tử để không ghi đè nội dung của seller.
