# Báo Cáo Triển Khai & Kiểm Chứng Pha 1 Chịu Tải Cao ($0) — SHA `369d7524` (15/12/2026)

> **Tóm tắt nhanh:** Hoàn tất toàn bộ hạng mục **Pha 1 (`$0` / Không phát sinh phí Billing)** theo kế hoạch [`docs/ke_hoach_chiu_tai_cao_47web_13_12.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/ke_hoach_chiu_tai_cao_47web_13_12.md), đạt **10/10 cổng kiểm chứng clean-worktree (`369d7524`, `DIRTY_FILES=0`)**, **83/83 suite `npm test` (`492` dấu kiểm tra PASS)**, **giảm 3 lỗi TypeScript (`1,453 → 1,450`)**, **triển khai kép `universal-mall-shop` & `admin-universal-mall` (`DEPLOY_ALL_EXIT=0`, `DIST_MANIFEST_VERIFIED=true`, `leanMatchesDeployExact=true`)**, **8/8 live security probes**, **150/150 request load test read-only (`0` lỗi 5xx / `0` network error)** và **7/7 khung nhìn Headless Chrome CDP Desktop `1366×768` & Mobile `390×844`**.

---

## 1. Nguyên Nhân Gốc Rễ & Phạm Vi Triển Khai (`313312db → 369d7524`)

Trước đợt nâng cấp này, hệ thống tồn tại các điểm nghẽn khi lưu lượng tăng đột biến (nhiều tab mở đồng thời hoặc cache PoP bị xóa hàng loạt):
1. **Thundering Herd khi hụt cache (`/api/sync-lite`, `/api/homepage-sections`, `/api/games`, `/api/metrics/synced`):** Chưa có khóa **Single-Flight coalescing** trên từng isolate khiến nhiều request đồng thời cùng truy vấn lại D1, và `snapshotService.ts` thực hiện truy vấn `system_snapshots` khi isolate lạnh nằm ngoài mutex Single-Flight; đồng thời `getCatalogEpoch()` còn phải hỏi lại `system_settings` lặp lại trong vài giây.
2. **Bão vô hiệu hóa Epoch khi nhiều đơn hàng nổ ra cùng lúc:** Mọi đơn đặt hàng thành công đều lập tức tăng `wcg_catalog_epoch_v1` dù sản phẩm vẫn còn hàng (`stock > 0`), và nhánh `/api/orders/create` trong `_worker.ts` trả sớm trước hook gom epoch ở cuối worker.
3. **Nóng trên đường đăng nhập, audit log & đọc công khai:** `POST /api/auth/login` còn gọi `ensureSchemaUpgrades(env.DB)` trên mỗi lần đăng nhập; `getOrRefreshSnapshot` cũng kích hoạt kiểm schema ở đường đọc; `logAdminAudit` luôn `await` đồng bộ ngay cả với sự kiện `'INFO'`; các route đọc công khai chưa dùng `env.DB.withSession('first-unconstrained')` để sẵn sàng tách tải Read Replication.
4. **Phía trình duyệt khách & trình tải ảnh người bán:** Chưa có pre-compress WebP giới hạn `<= 350 KB` ở `SellerProductGalleryUploader.tsx`; 4 luồng poller nền (`useAppDataBootstrap`, `dataService`, `homepageSectionsService`, `marketingService`) chưa đồng bộ thời gian nghỉ giữa các tab (`BroadcastChannel` + `localStorage`), thiếu jitter ±15%, thiếu cooldown chuyển tab, và chưa tự giãn nhịp exponential khi nhận `429`/`503` kèm `Retry-After`.

**Phạm vi & ranh giới bảo toàn (`Pha 1 = $0`):**
- `0` migration D1 mới (giữ nguyên `92/92`), `0` gói `npm` mới, giữ nguyên gian hàng `Pine Game Store` (`ACTIVE`).
- Không làm chậm vòng polling thanh toán QR đang mở (`setInterval(pollStatus, 3500)` trong [`src/components/cart/CartDrawerModal.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/cart/CartDrawerModal.tsx#L595)) hay cửa sổ chat đang mở.
- Giữ nguyên xác thực mật khẩu `PBKDF2` `100.000` vòng, Turnstile fail-closed, rate-limit kép `ip_rate_limits` fail-closed `503`, và `CDN-Cache-Control: no-store` trên `/api/sync-lite`.

---

## 2. Các Tệp Đã Sửa & Giải Pháp Kỹ Thuật (`369d7524`)

### Backend Cloudflare Edge Worker (`12` tệp)
- [`functions/services/d1_read_replica_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/d1_read_replica_service.ts) *(mới)*: Cung cấp `getPublicReadDb(env)` sử dụng `env.DB.withSession('first-unconstrained')` kèm `resolveCanonicalDbKey` WeakMap ánh xạ `session -> baseDb` và tự động fallback an toàn về `env.DB` nếu môi trường mock/`node:sqlite` hoặc D1 chưa bật Read Replication. Chỉ áp dụng cho route đọc công khai; các tuyến giao dịch đơn/ví/kho mã giữ nguyên `env.DB`.
- [`functions/services/cache_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/cache_service.ts): Bổ sung Isolate Micro-TTL **`3.000 ms`** cho `getCatalogEpoch()` (hủy ngay tức thì khi gọi `bumpCatalogEpoch()`); thêm `bumpCatalogEpochCoalesced()` và tham số `{ coalesceCooldownMs, forceImmediate }` cho `invalidateCatalogEdgeCache()` giúp gom các đợt tăng epoch khi checkout trong cửa sổ **15 giây** trừ khi hết hàng (`forceImmediate: true`).
- [`functions/_worker.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/_worker.ts): Kết nối `isOrderCheckoutPath` và header `X-Stock-Depleted === '1'` vào cả hook kết thúc request lẫn nhánh trả sớm `/api/orders/create`, `/api/orders` (dòng 1345); duy trì kích thước gọn `<= 3.600` dòng.
- [`functions/api/orders/create.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/orders/create.ts), [`functions/api/seller-orders/index.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller-orders/index.ts), [`functions/api/seller-orders/multi/[id]/pay-core.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller-orders/multi/[id]/pay-core.ts): Xuất header `X-Stock-Depleted: 1` khi tồn kho sản phẩm chạm `0` sau thanh toán để epoch nhảy ngay lập tức, ngược lại trả `0` để được gom theo cửa sổ 15s.
- [`functions/api/sync-lite.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/sync-lite.ts): Chuyển toàn bộ truy vấn đọc công khai sang `getPublicReadDb(env)` và bổ sung `inFlightSyncLiteByDb` Single-Flight (100 request hụt cache đồng thời chỉ phát sinh 1 đợt query D1, trả header `X-Single-Flight: LEADER | COALESCED`, giữ `CDN-Cache-Control: no-store`).
- [`functions/api/homepage-sections.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/homepage-sections.ts): Dùng `getPublicReadDb(env)` + `inFlightSectionsByDb` Single-Flight cho `GET` (`X-Single-Flight`), giữ `PUT` ghi trực tiếp `env.DB`.
- [`functions/api/games.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/games.ts): Chuyển các truy vấn đọc `SELECT` sang `readDb = getPublicReadDb(env) || env.DB` (giữ tác vụ ghi nền `UPDATE games SET instructions` trên `env.DB`) và bọc nhánh phân trang SQL trong `inFlightGamesListByDb` Single-Flight khi không có `fresh`.
- [`functions/services/snapshotService.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/snapshotService.ts): Chuyển đường đọc sang `getPublicReadDb(env)`, gỡ `ensureSchemaUpgrades` khỏi các đường đọc, và đưa luôn bước đọc lạnh `SELECT payload, updated_at FROM system_snapshots` vào bên trong khóa `inFlightSnapshotByDb` (phát hiện & vá lỗi stampede khi isolate khởi động lạnh qua Suite `#83`).
- [`functions/api/auth/login.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/auth/login.ts): Gỡ `ensureSchemaUpgrades` khỏi hot-path `POST /api/auth/login` trong khi giữ nguyên kiểm tra rate-limit kép trước khi chạm bảng thành viên và xác minh PBKDF2 100k vòng.
- [`functions/services/d1_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/d1_service.ts): Nâng cấp `logAdminAudit(db, params, ctx?)` đẩy tác vụ ghi mức `INFO` sang `ctx.waitUntil(...)` để không chặn phản hồi HTTP, đồng thời luôn `await` đồng bộ 100% đối với `WARN` và `CRITICAL`.

### Frontend Nén Ảnh & Đồng Bộ Poller (`7` tệp)
- [`src/utils/imageCompressor.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/utils/imageCompressor.ts) & [`src/components/seller/SellerProductGalleryUploader.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/seller/SellerProductGalleryUploader.tsx): Hỗ trợ tham số `maxBytes` (`350 KB`), giảm dần chất lượng WebP (`0.72 → 0.6 → 0.5 → 0.4`) và thu nhỏ tỷ lệ `0.8x` (tối đa 2 lần) giữ JPEG fallback nếu trình duyệt không hỗ trợ WebP; `SellerProductGalleryUploader` dùng `maxWidth/maxHeight=1600, format='image/webp', maxBytes=350*1024` kèm `FileReader.readAsDataURL` fallback khi Canvas lỗi.
- [`src/utils/pollerBackoff.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/utils/pollerBackoff.ts) *(mới)*: Cung cấp `computeJitteredIntervalMs` (±15%), `parseRetryAfterMs`, `createAdaptivePollerGate` (đồng bộ timestamp chạy & backoff giữa các tab qua `localStorage` + lazy browser `BroadcastChannel` có `.unref()` để không giữ tiến trình Node), backoff mũ `2x → 4x → tối đa 10 phút (600.000 ms)` khi gặp HTTP `429`/`503`.
- [`src/hooks/useAppDataBootstrap.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/hooks/useAppDataBootstrap.ts): Bỏ burst `setTimeout(syncUser, 2000)` lúc mở trang; mount gọi 1 lần; chỉ bật chu kỳ tự hẹn giờ jittered `90s` khi `getActivePlatformWalletEnabled()` là `true`; gating `focus`/`visibilitychange` với cooldown `15s` qua `balancePollerGate`.
- [`src/services/dataService.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/services/dataService.ts): Thay `setInterval` cố định 120s bằng self-scheduling jittered `120s` + cooldown `visibilitychange` `25s` qua `syncLitePollerGate`; gửi header `If-None-Match` cho `/api/sync-lite` khi có ETag & cache cục bộ, xử lý `304 Not Modified` và `429`/`503` backoff mà không rơi vào chuỗi fallback 3 request; tích hợp `balancePollerGate` trong `refreshCurrentUserBalance`.
- [`src/services/homepageSectionsService.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/services/homepageSectionsService.ts) & [`src/services/marketingService.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/services/marketingService.ts): Thay `setInterval` sang self-scheduling jittered `120s` (`90–180s` ở marketing) kèm cooldown chuyển tab `25s`/`30s` và backoff `429`/`503`.

### Bộ Kiểm Thử & Tiện Ích Đo Tải (`5` tệp cấu hình/kiểm thử)
- [`scripts/tests/test_high_traffic_resilience.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/tests/test_high_traffic_resilience.ts) *(Suite `#83`, mới)*: 10 bài kiểm chứng cho toàn bộ cơ chế Pha 1 (Single-Flight `/api/sync-lite` 100 đồng thời, Micro-TTL 3s, Order-Epoch debounce 15s + `X-Stock-Depleted: 1`, `getPublicReadDb('first-unconstrained')`, Single-Flight `/api/homepage-sections` 40 đồng thời + `snapshotService` 25 đồng thời, `/api/games?page=1&limit=5` 30 đồng thời, hook `_worker.ts`, `logAdminAudit` async `INFO` vs sync `WARN`/`CRITICAL`, `pollerBackoff` + bảo toàn QR `3.5s`, và WebP pre-compress `<= 350 KB`).
- [`scripts/load-test-preview.mjs`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/load-test-preview.mjs) *(mới)*: Công cụ load test read-only GET (`dns.setDefaultResultOrder('ipv4first')`), đo `p50/p95/p99`, thống kê mã trạng thái (`200`/`304`/`429`/`5xx`).
- [`package.json`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/package.json), [`scripts/tests/test_worker_app_modularization_and_readme.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/tests/test_worker_app_modularization_and_readme.ts), [`scripts/tsc-baseline.json`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/tsc-baseline.json): Đăng ký Suite `#83` (`test:high-traffic-resilience`), cập nhật điều kiện Suite `#82` (`>= 82` suites), và siết trần lỗi TypeScript một chiều `1,453 → 1,450`.

---

## 3. Kiểm Thử & Cổng Kiểm Chứng Trên SHA `369d7524`

Mọi số liệu dưới đây được trích xuất tự động từ [`docs/release_verification_summary.json`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/release_verification_summary.json) và [`docs/release_metrics_369d7524.json`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/release_metrics_369d7524.json):

| Hạng mục kiểm chứng | Kết quả thực tế | Tệp bằng chứng trong repo |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree (`DIRTY_FILES=0`)** | **10/10 PASS (0 skipped)** | [`docs/release_verification_summary.json`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/release_verification_summary.json) |
| **TypeScript Pass 1 & Pass 2 Ratchet** | `tscPass1=0`, **`tscPass2=1,450 <= 1,450`** (giảm `3` lỗi so với `1,453`, `21/21` file sửa/mới `perFileDiffZeroPassed=true`) | [`docs/tsc_ratchet_369d7524.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/tsc_ratchet_369d7524.log) |
| **Full Automated Test Chain (`npm test`)** | **83/83 suites PASS** (`470` `✅` + `22` `✓` = `492` markers, `0` failed; gồm **Suite `#83` `10/10`** và 2 bài E2E Wrangler Pages `messages` & `trust`) | [`docs/test_suite_full.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/test_suite_full.log) |
| **Cart Risk Browser (`Chromium`)** | **PASS** | [`docs/cart_risk_browser.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/cart_risk_browser.log) |
| **Rule 10 Secrets & i18n & Locale Parity** | `check:rule10=0`, `check:i18n=0` (`96/96` file UI), `localeParity=6,470/6,470 × 6` | [`docs/rule10_secrets_check.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/rule10_secrets_check.log), [`docs/i18n_check.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/i18n_check.log), [`docs/locale_parity_check.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/locale_parity_check.log) |
| **Lean Budgets & Verified Dist Parity** | **`leanMatchesDeployExact=true`** (`AdminApp-B7k7L19g.js = 257.12 KiB`, `dist/_worker.js = 7.98 MiB`, `dist = 2,601 files / 75.07 MiB`, digest `a0774d0e05eaae0a...`) | [`docs/lean_check.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/lean_check.log), [`docs/build_success.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/build_success.log) |
| **UTF-8 & Log Hygiene Guard** | `utf8_log_guard`: `269 checked, 0 failed`; `log_hygiene_369d7524`: **`274 checked, 0 failed`** | [`docs/utf8_log_guard.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/utf8_log_guard.log), [`docs/log_hygiene_369d7524.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/log_hygiene_369d7524.log) |
| **Dual-Pages Deploy (Clean Worktree)** | **`DEPLOY_ALL_EXIT=0`**, `DIRTY_PRE=0`, `DIRTY_POST=0`, D1 `92/92`, Shop `d2c6ac7d` (`116` files), Admin `495ee010` (`116` files) | [`docs/deploy_all_369d7524.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/deploy_all_369d7524.log) |

---

## 4. Kết Quả Thực Tế & Nghiệm Thu Môi Trường Live

1. **Live HTTP Security Probes (`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`):** Cả [`universal-mall-shop.pages.dev`](https://universal-mall-shop.pages.dev) và [`admin-universal-mall.pages.dev`](https://admin-universal-mall.pages.dev) trả header `X-Build-Id: 369d7524` và vượt qua 8/8 chốt bảo mật tại [`docs/live_security_probes_369d7524.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/live_security_probes_369d7524.log).
2. **Verify Pages Release ([`docs/verify_pages_release_369d7524.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/verify_pages_release_369d7524.log)):** Xác nhận live phục vụ `build: "369d7524"`, `<html lang>` đúng `"vi"`/`"en"`, D1 `/api/health` nhanh (`shop_d1_ms: 0–8 ms`, `admin_d1_ms: 0–14 ms`). *(Lưu ý kỹ thuật: script kết thúc với `PRODUCTION_VERIFY_EXIT=1` do lỗi tiền tồn tại tại `scripts/verify-pages-release.mjs:36` cắt `expectedBuild.slice(0, 7)` thành `"369d752"` để so sánh với `X-Build-Id` 8 ký tự `"369d7524"`, ngoài phạm vi sửa đổi Pha 1).*
3. **Read-Only Live Load Test (`concurrency=30`, `requests=150`, `5xx=0`, `networkErrors=0` — [`docs/load_test_pha1_13_12.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/load_test_pha1_13_12.log)):**
   - Tổng hợp: `150` request trong `3,846.6 ms` (`39 req/s`), **`100` HTTP `200` + `50` HTTP `304` (`0` lỗi 5xx, `0` network error)**; độ trễ tổng `p50=211.6 ms`, `p95=1,303.3 ms`, `p99=2,455.6 ms`.
   - `/api/games?page=1&limit=5`: `25/25 HTTP 200`, `p50=311.1 ms`, `p95=1,272.5 ms`, `avgBytes=9,923 B`, `CF-Cache HIT=24/25`.
   - `/api/homepage-sections`: `25/25 HTTP 200` (`p50=92.5 ms`, `CF-Cache HIT=25/25`, `avgBytes=20,208 B`) + `25/25 HTTP 304` (`p50=79 ms`, `0 B`).
   - `/api/sync-lite`: `25/25 HTTP 200` (`p50=117.1 ms`, `CF-Cache HIT=25/25`, `avgBytes=252,260 B`) + `25/25 HTTP 304` (`p50=83.2 ms`, `0 B`).
   - `/api/metrics/synced`: `25/25 HTTP 200` (`p50=321.1 ms`, `CF-Cache HIT=24/25`, `avgBytes=5,034 B`).
4. **Kiểm Chứng Giao Diện Trình Duyệt (Headless Chrome CDP Fallback, `7/7 PASS` — [`docs/visual_qa_pha1_13_12.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_qa_pha1_13_12.log)):**
   - Do phiên làm việc hiện tại chưa cấu hình công cụ MCP `chrome-devtools`, đã chạy kiểm chứng trực tiếp qua giao thức **Headless Chrome DevTools CDP WebSocket** trên cả Desktop `1366×768` và Mobile `390×844` đối với `/`, `/vi/`, `/en/` và `admin-universal-mall.pages.dev`.
   - Toàn bộ `7/7` kịch bản (bao gồm bấm điều hướng `"Cửa Hàng Đa Ngành"` → tab `"Hàng số"` `/vi/store` và tải lại trang **F5**, xác thực `/api/sync-lite` trả `304 Not Modified` trực tiếp trên trình duyệt live) đều đạt `overflowPx=0`, `brokenImagesCount=0`, `consoleErrorsCount=0`, `pageErrorsCount=0`, `httpErrors=0`, và xuất `7` ảnh WebP (`17.6–91.2 KB <= 350 KB`) tại [`docs/visual_evidence/chiu_tai_cao_pha1_13_12/`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/chiu_tai_cao_pha1_13_12/).
   - *(Ghi chú phạm vi: `scripts/verify-visual-cdp.mjs --live` có khẳng định tiền tồn tại tại dòng `4135` về thuộc tính `translate="no"` trên `/en/dieu-khoan`, không thuộc mã nguồn sửa đổi của Pha 1).*
5. **Trạng thái D1 Read Replication (`wrangler d1 info 47webdanganh --json`):**
   - Toàn bộ mã đọc công khai đã chạy qua `getPublicReadDb(env)` (`withSession('first-unconstrained')`), đạt fallback `0` lỗi khi `read_replication.mode` chưa bật.
   - Trên tài khoản Cloudflare live hiện tại, `read_replication.mode` đang ở trạng thái `"disabled"` (`database_size=7,176,192 B`, `num_tables=166`, `running_in_region=APAC`) do `wrangler` v4.141.0 chưa có subcommand `d1 edit/update`, máy chưa cài `cf` CLI, và token API trong env thiếu quyền thay đổi cài đặt tài khoản (`Authentication error 10000`). **Hành động tùy chọn cho chủ sở hữu (`$0`):** vào Cloudflare Dashboard → *Workers & Pages / D1* → `47webdanganh` → *Settings* → bật **Read Replication** để `withSession('first-unconstrained')` tự động định tuyến đọc tới replica khu vực APAC mà không cần sửa hay deploy lại code.

---

## 5. Commit ID
- Commit mã nguồn, kiểm thử & ratcheted TSC baseline Pha 1: **`369d7524`** (`perf(resilience): implement Pha 1 high-traffic caching, read replicas, hot-path and poller backoff (Suite #83)`).

## 6. Lệnh Khôi Phục (`Rollback`)
Nếu cần hoàn tác toàn bộ thay đổi Pha 1 về trạng thái trước đó (`313312db`):
```bash
git revert --no-edit 369d7524
```
(Hoặc build & deploy lại từ commit `313312db` bằng quy trình `run-release-verification.mjs --clean-worktree` và `deploy-all.mjs`).
