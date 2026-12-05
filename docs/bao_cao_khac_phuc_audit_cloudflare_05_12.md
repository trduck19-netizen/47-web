# Báo Cáo Khắc Phục 3 Nhóm Ưu Tiên P0/P1/P2 Sau Kiểm Tra Cloudflare Chỉ Đọc (05/12/2026)

- **Ngày phát hành**: `2026-12-05`
- **Commit code chính**: `2981b5b` (`main`) — `29 files changed, 1249 insertions(+), 265 deletions(-)`
- **Môi trường đã triển khai & xác minh live**:
  - **Web Khách (`universal-mall-shop`)**: `https://universal-mall-shop.pages.dev` (deployment `https://1988fb0a.universal-mall-shop.pages.dev`, `X-Build-Id: 2981b5b`)
  - **Web Quản trị (`admin-universal-mall`)**: `https://admin-universal-mall.pages.dev` (deployment `https://604ed198.admin-universal-mall.pages.dev`, `X-Build-Id: 2981b5b`)
  - **Queue Worker (`scam-risk-queue-consumer`)**: `https://scam-risk-queue-consumer.synqpe.workers.dev` (`Current Version ID: 7f9fca1e-24f8-41c6-9169-15f6d943c0a8`, `worker_revision: "2026-12-05-resume-recompute"`, `supports_resume_expire_recompute: true`)
- **Nguyên tắc bảo toàn tuân thủ**:
  - `apps/scamer/**`: `0` chỉnh sửa.
  - `key_system_master`: không chạm / không xoay / không thu hồi.
  - Cờ thí điểm Mua bán trực tiếp 0 ₫ (`wcg_peer_market_config_v1`): giữ nguyên **TẮT** (`enabled: false`, `allow_create: false`).
  - Rule 10 bảo mật: `0` chuỗi bí mật trong mã nguồn, log, tài liệu hoặc lịch sử Git.

---

## 1. Tóm Tắt Nguyên Nhân Gốc Rễ & Giải Pháp Theo 3 Nhóm Ưu Tiên

### Ưu Tiên 1 (P0 Tài Chính, Mã Hóa & Phân Quyền)
1. **Lỗi nguyên tử & double-spend trên `POST /api/seller-orders/multi/:id/pay-core`** (`functions/api/seller-orders/multi/[id]/pay-core.ts`):
   - *Nguyên nhân gốc rễ*: Phiên bản cũ đặt câu `UPDATE members SET balance = balance - ? WHERE id = ? AND balance >= ?` chung batch với `UPDATE seller_parent_orders SET status = 'PAID'` và giao mã sau khi kiểm tra số dư không khóa, tạo rủi ro race-condition 2 yêu cầu đồng thời hoặc lệch trạng thái khi bước giao mã/ghi sổ thất bại.
   - *Giải pháp*: Tái cấu trúc thành giao dịch **3 pha**:
     - **Pha 1 (Lock)**: Chuyển có điều kiện `seller_parent_orders` từ `PENDING_PAYMENT` → `PAYING_CORE` (`WHERE id = ? AND buyer_id = ? AND status = 'PENDING_PAYMENT'`), kiểm tra `changes === 1` (`409` nếu xung đột).
     - **Pha 2 (Atomic Debit)**: Chạy câu `UPDATE members SET balance = balance - ? WHERE id = ? AND balance >= ?` độc lập, kiểm tra bắt buộc `changes === 1` **trước** mọi thao tác giải mã mã số hoặc đánh dấu `PAID`/`SOLD`. Nếu `changes === 0` thì hoàn tác khóa về `PENDING_PAYMENT` và trả `409`.
     - **Pha 3 (Fulfill & Finalize + Rollback)**: Giải mã mã số / cập nhật đơn con / ghi sổ cái và chốt `PAID`; nếu bất kỳ bước nào ném lỗi thì thực thi rollback đầy đủ (hoàn tiền Core vào `members`, nhả mã về `IN_STOCK`, đưa đơn cha về `PENDING_PAYMENT`) rồi trả `500`.
2. **Cơ chế mã hóa/giải mã kho mã AES-GCM fail-closed** (`functions/services/marketplace_service.ts`):
   - *Nguyên nhân gốc rễ*: `encryptCode`/`decryptCode` từng rơi về chuỗi bí mật tĩnh `'wcg_marketplace_code_aes_key_default_32'` và dòng 178 gọi `secretKeyStr.padEnd(...)` thay vì `effectiveKey.padEnd(...)` (vi phạm Rule 10.2).
   - *Giải pháp*: Xóa hoàn toàn fallback tĩnh, buộc kiểm tra độ dài khóa `effectiveKey.length >= 16` và ném lỗi cấu hình máy chủ (`500`) ngay nếu thiếu hoặc ngắn hơn 16 ký tự; sửa `secretKeyStr.padEnd` → `effectiveKey.padEnd`.
3. **Khóa xác thực `/api/admin/vouchers` & giới hạn public `/api/vouchers`** (`functions/api/vouchers/index.ts`, `functions/api/vouchers/[id].ts`, `src/services/voucherService.ts`, `functions/_worker.ts`):
   - *Nguyên nhân gốc rễ*: Route `/api/admin/vouchers` và `/api/admin/vouchers/:id` dùng chung handler công khai thiếu xác thực Admin/AI key; đồng thời caller không đăng nhập có thể gửi `active_only=false` hoặc `include_archived=true` để đọc voucher ẩn/nháp.
   - *Giải pháp*: Yêu cầu `verifyAdminAuth` hoặc `verifyAiKeyAuth` (scope `VOUCHERS_MANAGE`) trên toàn bộ route `/api/admin/vouchers*` (trả `401`/`403`); khóa nhánh công khai `GET /api/vouchers` chỉ trả voucher đang hoạt động và ẩn voucher inactive trên `GET /api/vouchers/:id`; gắn `Cache-Control: public, max-age=30, s-maxage=60, stale-while-revalidate=120`; cập nhật `src/services/voucherService.ts` gọi `/api/admin/vouchers` kèm header xác thực khi `activeOnly === false`.
4. **Loại bỏ so khớp định danh cứng Rule 10.3** (`functions/services/auth_service.ts`, `functions/api/giveaways/claim.ts`):
   - *Nguyên nhân gốc rễ*: Còn nhánh kiểm tra `username === 'admin'` (`auth_service.ts:534`) và danh sách định danh cứng `'admin'`, `'admin290200'`, `'usr_admin'` (`giveaways/claim.ts:212–214`).
   - *Giải pháp*: Gỡ bỏ hoàn toàn kiểm tra định danh cứng, chỉ xét vai trò `role === 'admin' || role === 'SUPER_ADMIN'` từ phiên/JWT hợp lệ.

### Ưu Tiên 2 (P1 Trôi Bản Triển Khai Worker, Webhook & Cron)
5. **Đồng bộ triển khai Queue Worker `scam-risk-queue-consumer` & bật Traces** (`wrangler.queue.toml`, `workers/scam-sync-worker.ts`, `package.json`, `.github/workflows/ci-deploy-pages.yml`):
   - *Nguyên nhân gốc rễ*: Bản Queue Worker đang chạy trên Cloudflare trước đợt này cũ hơn nhánh `main` (chưa có handler `RESUME_EXPIRE_RECOMPUTE`), thiếu `[observability.traces]` và chưa có lệnh/bước deploy tự động.
   - *Giải pháp*: Bật `[observability.traces]` (`enabled = true`, `head_sampling_rate = 0.2`), xuất `worker_revision: "2026-12-05-resume-recompute"` và `supports_resume_expire_recompute: true` tại `/health`, bổ sung script `"deploy:queue"` trong `package.json`, chèn bước deploy Queue Worker vào `.github/workflows/ci-deploy-pages.yml` (sau bước verify Pages để giữ nguyên thứ tự cổng D1 trong `test_pr2_d1_ci_gate.ts`), và triển khai trực tiếp lên production (`Current Version ID: 7f9fca1e-24f8-41c6-9169-15f6d943c0a8`).
6. **Cứng hóa Webhook Vận chuyển** (`functions/api/webhooks/shipping/[carrier].ts`):
   - *Giải pháp*: Giới hạn payload `64 KB` qua `readJsonBodyWithLimit` (`413`), bổ sung chống trùng lặp sự kiện theo `event_key` (trả `idempotent: true`), và đồng bộ trạng thái sang cả bảng `seller_orders` bên cạnh `orders`.
7. **Cứng hóa Webhook SePay & MoMo của Gian hàng** (`functions/api/webhooks/sepay/seller/[sellerId].ts`, `functions/api/webhooks/momo/seller/[sellerId].ts`):
   - *Giải pháp*: Chặn truyền khóa qua query string (`?api_key=`/`?apiKey=`/`?key=`) trả `400 QUERY_KEY_FORBIDDEN` với gian hàng đã cấu hình; áp dụng giới hạn body `64 KB` (`413`); ngừng chèn payload chưa xác thực vào `seller_sepay_transactions` (vẫn giữ bộ đếm `unauth_fail_count_1h` cho rate limit 429); bảo toàn `rawBodyText` cho `processMomoIpnWebhook`.
8. **Chống im lặng bỏ qua lỗi khi thiếu `CRON_SECRET`** (`.github/workflows/billing-sweep-cron.yml`):
   - *Giải pháp*: Chuyển từ `exit 0` im lặng sang `::error::` + `exit 1` để GitHub Actions báo lỗi rõ ràng khi thiếu secret vận hành.

### Ưu Tiên 3 (P1/P2 Chi Phí Worker, Tốc Độ LCP, Quyền Riêng Tư & SEO Admin)
9. **Gỡ `client_ip` khỏi phản hồi công khai có cache** (`functions/api/stats.ts`):
   - *Giải pháp*: Loại trường `client_ip` khỏi JSON trả về của `GET /api/stats` để tránh rò rỉ IP người gọi trước qua Edge Cache.
10. **Edge Cache cho `/game_icons/*`, bỏ qua Worker cho `/logo.webp` & cache `/api/categories`** (`functions/_worker.ts`, `functions/game_icons/[file].ts`, `public/_routes.json`, `functions/api/categories/index.ts`):
    - *Giải pháp*: Gắn `cache.put()` (`Cache-Control: public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400`) cho nhánh fallback static-asset trên cả `_worker.ts` và `game_icons/[file].ts`; thêm `/logo.webp` vào `exclude` của `public/_routes.json` (0 Worker hit); định tuyến `/robots.txt` qua `_worker.ts`; áp dụng selective SQL projection + `Cache-Control: public, max-age=60, s-maxage=300, stale-while-revalidate=600` cho `GET /api/categories`.
11. **Tối ưu LCP & dọn ảnh thừa/trùng phần mở rộng** (`index.html`, `src/components/CyberLoader.tsx`, `public/manifest.json`, `functions/services/brand_service.ts`, `public/_headers`, `scripts/check-lean-budgets.cjs`):
    - *Giải pháp*: Xóa `public/brand_loader_logo.jpg` (`404.185 B`) và bản trùng `public/logo.png` (`32.773 B`); chuyển toàn bộ tham chiếu về `/logo.webp` (`6.452 B`); gỡ thẻ preload ảnh thừa và gỡ độ trễ preloader `600 ms` trong `index.html`; bổ sung `hreflang="en"`.
12. **Khóa SEO miền Admin & `hreflang` hai chiều cho Web Khách** (`functions/_worker.ts`):
    - *Giải pháp*: Trả `User-agent: *\nDisallow: /` + `X-Robots-Tag: noindex, nofollow` tại `https://admin-universal-mall.pages.dev/robots.txt`; chèn `X-Robots-Tag: noindex, nofollow` + `<meta name="robots" content="noindex, nofollow">` và gỡ thẻ `<link rel="canonical">` trỏ về miền Shop trên HTML miền Admin; bổ sung cặp `hreflang="vi"`, `hreflang="en"` và `x-default` hai chiều trong `renderSeoHtml`.

---

## 2. Bằng Chứng Kiểm Chứng 7-Gate Trên Cây Sạch (`SHA=2981b5b`)

Nguồn trích xuất nguyên văn: [`docs/release_verification_summary.json`](release_verification_summary.json) (`timestamp: 2026-12-05T05:38:59.399Z`, `sha: 2981b5b`, `dirtyFiles: 0`, `cleanWorktree: true`):

| Cổng Kiểm Chứng | Tệp Log Thô | Kết Quả Thực Tế |
|---|---|---|
| `tsc` Pass 1 (`tsconfig.homepage.json`) | [`docs/tsc_check_success.log`](tsc_check_success.log) | `exitCode = 0` |
| `tsc` Pass 2 (toàn repo `tsconfig.json`) | [`docs/tsc_full_check.log`](tsc_full_check.log) | `totalErrors = 1608` (so với mốc `a3f59aa = 1612`: `delta = -4`; `ts7016Migration0073 = 0`, `ts2339CodeInventory = 0`) |
| Rule 10 Secret & Security Scan | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) | `exitCode = 0` (`TOTAL_VIOLATIONS = 0`) |
| i18n Hardcoded String Guard | [`docs/i18n_check.log`](i18n_check.log) | `exitCode = 0` (`53/53` file giao diện cốt lõi PASS) |
| Lean Budget Guard (Pre + Post) | [`docs/lean_check.log`](lean_check.log) | `exitCode = 0` (`9/9 PASS`, `0` cảnh báo, `AdminApp = 587.96 KB`, `dist/_worker.js = 6.48 MB`, `dist/ = 69.73 MB`) |
| Full Automated Test Suite (`npm test`) | [`docs/test_suite_full.log`](test_suite_full.log) | `exitCode = 0` (**`35/35` suite PASS**, `checkmarksPassed = 99`, `checkmarksFailed = 0`), gồm `test:cf-audit-p0-p1` **`9/9 PASS`** |
| Cart Risk Real Chromium Browser E2E | [`docs/cart_risk_browser.log`](cart_risk_browser.log) | `exitCode = 0` |

---

## 3. Bằng Chứng Triển Khai & Kiểm Chứng Live Production (`2981b5b`)

- **Triển khai Pages (`docs/deploy_all_2981b5b.log`)**: `DIRTY_WARNINGS = 0`, `D1_MIGRATE_VERIFY_EXIT = 0` (`schema_migrations total = 75`, `has_0075 = true`, `peer_market_tables = 6/6`, `peer_hold_idx = true`), `dist/_worker.js = 6.48 MB`, `dist/ = 69.51 MB`; cụ thể từng miền: `universal-mall-shop` (`1988fb0a`, dòng 222) tải lên `79` file mới (`2.471` file đã có sẵn, `3.33s`) và `admin-universal-mall` (`604ed198`, dòng 237) tải lên `79` file mới (`2.471` file đã có sẵn, `3.03s`).
- **Triển khai Queue Worker (`docs/deploy_queue_2981b5b.log`)**: `Total Upload: 239.09 KiB / gzip: 47.80 KiB`, `Current Version ID: 7f9fca1e-24f8-41c6-9169-15f6d943c0a8`, gắn `env.DB (47webdanganh)`, `env.SCAM_SYNC_QUEUE`, `schedule: 0 */6 * * *`.
- **Xác minh Release 2 miền (`docs/verify_pages_release_2981b5b.log`)**: `PRODUCTION_VERIFY_EXIT = 0`, `EXPECTED_BUILD_ID = 2981b5b`; Shop D1 health `6–11 ms` (5 mẫu), Admin D1 health `7–10 ms` (5 mẫu).
- **Xác minh 12 hạng mục Audit trực tiếp trên live (`docs/live_verify_cf_audit_2981b5b.log`, `verifiedAtUtc: 2026-12-05T05:43:27.301Z`)**:
  1. `GET /api/admin/vouchers` (không auth): `HTTP 401`, `X-Build-Id: 2981b5b`.
  2. `GET /api/vouchers?active_only=false`: `HTTP 200`, `Cache-Control: public, max-age=30, s-maxage=60, stale-while-revalidate=120`.
  3. `GET /api/categories`: `HTTP 200`, `Cache-Control: public, max-age=60, s-maxage=300, stale-while-revalidate=600`.
  4. `GET https://scam-risk-queue-consumer.synqpe.workers.dev/health`: `HTTP 200`, `ok: true`, `worker_revision: "2026-12-05-resume-recompute"`, `supports_resume_expire_recompute: true`, `pepper_configured: true`, `pepper_fingerprint: "598598ed"`, `queue_producer_bound: true`.
  5. `GET /api/stats?nocache=1`: `HTTP 200`, `hasClientIp: false`.
  6. `GET https://admin-universal-mall.pages.dev/robots.txt`: `HTTP 200`, `X-Robots-Tag: noindex, nofollow`, nội dung chính xác `User-agent: *\nDisallow: /`.
  7. `GET https://universal-mall-shop.pages.dev/robots.txt`: `HTTP 200`, `hasAllowAndSitemap: true`.
  8. `GET https://admin-universal-mall.pages.dev/admin`: `HTTP 200`, `X-Build-Id: 2981b5b`, `X-Robots-Tag: noindex, nofollow`, `hasMetaNoindex: true`, `hasShopCanonical: false`.
  9. `GET /` & `/en/`: `HTTP 200`, `X-Build-Id: 2981b5b`, `hasHreflangEn: true`, `hasBrandLoaderPreload: false`, `has600msPreloaderDelay: false`.
  10. `GET /logo.webp`: `HTTP 200`, `image/webp`, `workerBypassed: true` (`71 ms`, phục vụ thẳng từ Pages CDN).
  11. `GET /game_icons/lien-quan-mobile.webp`: `HTTP 200`, `X-Icon-Source: static-asset`, `Cache-Control: public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400`, độ trễ giảm `340 ms → 77 ms` ở lượt gọi kế tiếp.
  12. `GET /api/peer-market/config`: `HTTP 200`, `enabled: false`, `allow_create: false` (bảo toàn cờ pilot TẮT).

---

## 4. Phạm Vi Đã Kiểm Chứng vs Hạng Mục Ngoài Phạm Vi Mã Nguồn (Rule 14 Chốt Chặn 4)

- **Đã kiểm chứng thực tế trên live production**: 12/12 đầu mục trong `docs/live_verify_cf_audit_2981b5b.log` và `docs/verify_pages_release_2981b5b.log` (riêng probe `POST /api/webhooks/sepay/seller/<id-gia>?api_key=...` trả `HTTP 404` fail-closed không ghi D1 do ID giả không tồn tại; luồng `400 QUERY_KEY_FORBIDDEN`, `413` và không ghi bảng giao dịch khi sai khóa trên gian hàng có cấu hình được xác minh qua `test_cloudflare_audit_p0_p1.ts` `P2.2` và `test:seller-sepay`).
- **Đã kiểm chứng cục bộ qua in-memory SQLite / mock Workers runtime**: race-condition song song 2 đơn trên `pay-core.ts` (`[200, 409]`, `balance = 20`, `0` mã rò rỉ), fail-closed `encryptCode`/`decryptCode`, webhook shipping/SePay/MoMo (`test_cloudflare_audit_p0_p1.ts` `9/9 PASS` + `35/35` suite).
- **Chưa thể kiểm chứng live do thuộc cấu hình/môi trường ngoài mã nguồn**:
  1. `SEPAY_WEBHOOK_SECRET` (webhook nạp sàn) và `CLOUDFLARE_D1_API_TOKEN` trên GitHub Actions CI (Chủ sở hữu đã xác nhận **để sau** ở đợt `05/12`).
  2. Tải thật đa người dùng (concurrency load test) và sandbox carrier thật (GHTK/GHN/Viettel Post) trên môi trường staging riêng.
  3. Tệp `public/logo.jpg` (`404 KB`) vẫn đang được giữ theo danh sách ngoại lệ trong `scripts/check-lean-budgets.cjs` để tránh phá liên kết cũ ngoài web; `public/brand_loader_logo.jpg` và `public/logo.png` đã được xóa sạch.

---

## 5. Cách Khôi Phục An Toàn Nếu Cần

- **Khôi phục mã nguồn (không phá lịch sử)**: `git revert 2981b5b` rồi chạy `npm run deploy:all`.
- **Khôi phục Queue Worker về phiên bản trước**: `npx wrangler rollback --config wrangler.queue.toml`.
- **Lưu ý dữ liệu**: Đợt `2981b5b` **không** thêm migration SQL mới (`schema_migrations` giữ nguyên `75`), nên có thể revert mã nguồn sạch 100% mà không ảnh hưởng lược đồ D1.
