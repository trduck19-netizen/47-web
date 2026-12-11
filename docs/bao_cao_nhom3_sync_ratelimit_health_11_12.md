# Báo Cáo Triển Khai Nhóm 3 — Giảm Tải `/api/sync`, Rate Limit Tại Edge & Nâng Cấp `/api/health` + Cảnh Báo (11/12/2026)

> **Commit phát hành:** `3497934` (`c55d49b` → `3497934`)  
> **Miền live đã triển khai:** [universal-mall-shop.pages.dev](https://universal-mall-shop.pages.dev) (`04dc1dbb`, `X-Build-Id: 3497934`), [admin-universal-mall.pages.dev](https://admin-universal-mall.pages.dev) (`24f78a3c`, `X-Build-Id: 3497934`), Cron Worker `d1-billing-guard-worker.synqpe.workers.dev` (Version `56b5b398-9a1b-4c52-909b-ba213a29a6bf`).  
> **Cam kết toàn vẹn dữ liệu:** Không đụng `Pine Game Store` (`sel_1796908804351_w5l85`, giữ nguyên `ACTIVE`), không rò rỉ khóa/secret, `0` migration D1 mới (`85/85`), `0` D1 query phát sinh từ bộ chặn Edge Rate Limit.

---

## 1. Nguyên Nhân Gốc Rễ & Kiến Trúc Áp Dụng

1. **`/api/sync` nặng `~1,08 MiB` và mất cache tại CDN Edge:**
   - Đo thực tế trước sửa trên production (`universal-mall-shop.pages.dev/api/sync`): tổng kích thước `1,105,417 B` (`1,079.51 KiB`), cold `1,334 ms`, trả kèm `CDN-Cache-Control: no-store`. Trong đó ~`912,866 B` (~`82.6%`) đến từ mảng `games` (`593` game lấy từ KV/D1), khiến mỗi request sync không xác thực đều kéo gần `1,1 MB` qua Worker và không được cache biên với SWR.
   - Client storefront (`src/services/dataService.ts:725`) đã có điều kiện `if (json.games.length > 0)` nên việc tách `games` khỏi payload công khai mặc định (`games: []`, `games_omitted: true`, `games_endpoint: '/api/games'`) vẫn an toàn tuyệt đối và giữ nguyên dữ liệu game trên client qua `/api/games` & `compact_games_fallback`. Đồng thời hỗ trợ `?include_games=1` và phiên Admin để giữ tương thích ngược 100%.
   - Bổ sung tách key Edge cache theo `epoch` và cờ `g=0|1` trên cả `__wcg_public_sync_cache` (`sync.ts`) và `caches.default` (`_worker.ts`), gắn `Cache-Control: public, max-age=60, stale-while-revalidate=300` & `CDN-Cache-Control: public, max-age=60, stale-while-revalidate=300`.
2. **Thiếu Rate Limit tại cổng Edge (`_worker.ts`):**
   - Trước Nhóm 3, cổng chung chưa có bộ đếm sliding-window theo IP / API key nên crawler hoặc burst request đánh thẳng vào các endpoint nặng (`/api/sync`, `/api/sync-lite`, `/api/games`, `/api/search`, `/api/products`, `/api/stores/*`, `/api/auth/login`).
   - Xây dựng `edge_rate_limit_service.ts` dùng bộ đếm sliding-window 2 cửa sổ trong bộ nhớ isolate (`<= 5.000` bucket, `0` D1 row read & `0` KV write):
     - `GET /api/sync` (công khai): `30 req/phút` theo IP (`60 req/phút` nếu có bearer/API key).
     - `GET /api/sync-lite`, `/api/games`, `/api/search`, `/api/marketplace/search*`, `/api/products*`, `/api/stores/*`: `60 req/phút` theo IP, `120 req/phút` theo API key SHA-256 prefix.
     - `POST /api/auth/login`: `15 req/phút` theo IP, `30 req/phút` theo API key.
     - Trả `429` JSON song ngữ (`EDGE_RATE_LIMIT_EXCEEDED`), header `Retry-After`, `X-RateLimit-Limit`, `X-RateLimit-Remaining: 0`, `X-RateLimit-Reset`, `X-RateLimit-Scope` (`ip` | `api_key`). Tuyệt đối **miễn trừ** `/api/health`, `/api/admin/*`, `/api/webhooks/*`, `OPTIONS`, và tài nguyên tĩnh.
     - *Lưu ý thực tế Cloudflare PoP:* Do bộ nhớ nằm theo từng isolate (Zero-D1/KV), trong môi trường thực tế khi một PoP (ví dụ `HKG`) điều phối qua hơn 1 isolate, mỗi isolate giữ trần riêng (`30 req/phút`), nên probe tuần tự thực tế chạm `429` ở lần thứ `44`–`66` mà không tốn bất kỳ lượt đọc D1/KV nào.
3. **Nâng cấp `/api/health` & Cảnh báo sự cố liên tục (`d1_billing_guard_service.ts` + `d1-billing-guard-worker.ts`):**
   - `/api/health` kiểm song song D1 (`SELECT 1`) và `D1_GUARD_KV` (`timeout 2.000 ms`), trả `200 healthy` hoặc `503 degraded` kèm `checks.d1`, `checks.kv_guard` (không lộ `databaseId` hay `accountId`).
   - Cron Worker `*/15 * * * *` gọi `evaluateHealthMonitorTick`: chỉ bắn cảnh báo Telegram & ghi audit `HEALTH_CHECK_DEGRADED` khi lỗi liên tục `>= 2` chu kỳ (chống nhiễu), và gửi thông báo `HEALTH_CHECK_RECOVERED` khi hồi phục.

---

## 2. Danh Sách Tệp Đã Thay Đổi (`3497934`)

| Thành phần | Đường dẫn | Vai trò |
|---|---|---|
| Bộ giới hạn Edge Rate Limit | [`functions/services/edge_rate_limit_service.ts`](functions/services/edge_rate_limit_service.ts) | Sliding-window `0` D1 read theo IP & SHA-256 API key, trả `429` + `Retry-After`, miễn trừ Admin/Health/Webhooks |
| Nén `/api/sync` & SWR Cache | [`functions/api/sync.ts`](functions/api/sync.ts) | Tách mảng `games` khỏi public default (`?include_games=1` giữ full), cache key `epoch:g=0\|1`, `max-age=60, stale-while-revalidate=300` |
| Cổng Edge `/api/health` & Rate Limit | [`functions/_worker.ts`](functions/_worker.ts) | Gắn `enforceEdgeRateLimit`, nâng cấp `/api/health` đo D1 + `D1_GUARD_KV`, tách cache key `_g=0\|1` trên `caches.default` |
| Giám sát Health liên tục | [`functions/services/d1_billing_guard_service.ts`](functions/services/d1_billing_guard_service.ts) | Bổ sung `evaluateHealthMonitorTick` đếm lỗi liên tiếp `>= 2` và ghi `HEALTH_CHECK_DEGRADED` / `RECOVERED` |
| Cron Worker 15 phút | [`workers/d1-billing-guard-worker.ts`](workers/d1-billing-guard-worker.ts) | Tích hợp theo dõi `/api/health` của `universal-mall-shop` & `admin-universal-mall` vào chu kỳ cron `*/15 * * * *` |
| Unit Test Suite `#69` | [`scripts/tests/test_sync_ratelimit_health.ts`](scripts/tests/test_sync_ratelimit_health.ts) | Kiểm 4 kịch bản cốt lõi: giảm tải sync + `include_games=1`, Edge 429 IP/API key + miễn trừ, `/api/health` D1+KV, alert lỗi `>= 2` kỳ |
| Báo cáo & Bằng chứng | [`docs/`](docs/nhom3_live_verify_11_12.log) | Lưu log UTF-8 không BOM của 10-gate, deploy, verify, security probes, `tsc:ratchet`, log hygiene & nghiệm thu live |

---

## 3. Kiểm Thử & Cổng Chất Lượng Đã Chạy

1. **10-Gate Clean-Worktree trên `3497934` ([`docs/release_verification_summary.json`](docs/release_verification_summary.json), `DIRTY_FILES=0`, `10/10` PASS):**
   - `npm test`: **`69/69` bộ test PASS** (`351` checkmarks passed, `22` subCheckmarksPassed, `373` totalPassMarkers, `0` failed), gồm Suite `#69` (`test_sync_ratelimit_health.ts`, `4/4 PASS`).
   - TypeScript Auto-Ratchet ([`docs/tsc_ratchet_3497934.log`](docs/tsc_ratchet_3497934.log)): `tscPass1=0`, `tscPass2=1,563 <= 1,563`, `checkedChangedTsFiles=24`, `perFileDiffZeroPassed=true`, `perFileRegressions=[]`.
   - `localeParity`: **`5,607/5,607` khóa khớp** trên 6 ngôn ngữ (`vi`, `en`, `zh`, `lo`, `th`, `ru`).
   - Ngân sách Lean ([`docs/lean_check.log`](docs/lean_check.log), [`docs/release_metrics_3497934.json`](docs/release_metrics_3497934.json)): `AdminApp-Dh65sO7W.js = 260,113 B (254.02 KiB)`, margin `345.98 KiB`; `_worker.js = 8,307,864 B (7.92 MiB)`; `dist/ = 2,593 files (77,956,802 B / 74.35 MiB)`; `leanMatchesDeployExact=true`.
   - Bảo mật & Nhật ký: `check:rule10=0`, [`docs/utf8_log_guard.log`](docs/utf8_log_guard.log) `failed=0`, [`docs/log_hygiene_3497934.log`](docs/log_hygiene_3497934.log) (`179` tệp giám sát / `19` tệp hygiene SHA `3497934`, `failed=0`).
2. **Triển khai & Hậu kiểm HTTP ([`docs/deploy_all_3497934.log`](docs/deploy_all_3497934.log), [`docs/verify_pages_release_3497934.log`](docs/verify_pages_release_3497934.log), [`docs/live_security_probes_3497934.log`](docs/live_security_probes_3497934.log)):**
   - `DEPLOY_ALL_EXIT=0` (`universal-mall-shop` `04dc1dbb`, `admin-universal-mall` `24f78a3c`, D1 `85/85`).
   - `PRODUCTION_VERIFY_EXIT=0`: `X-Build-Id=3497934` trên cả 2 miền (`shop_d1_ms: 5–8 ms`, `admin_d1_ms: 10–17 ms`).
   - `PROBES_PASSED=8/8` (`LIVE_SECURITY_PROBES_EXIT=0`).

---

## 4. Kết Quả Đo Thực Tế Trước / Sau & Nghiệm Thu Live

Nguồn đối chiếu nguyên văn: [`docs/nhom3_live_verify_11_12.log`](docs/nhom3_live_verify_11_12.log) (`NHOM3_LIVE_VERIFY_EXIT=0`).

### 4.1. So Sánh Hiệu Năng & Payload `/api/sync` (Live Production)

| Chỉ số đo live (`universal-mall-shop.pages.dev/api/sync`) | Trước Nhóm 3 (Baseline) | Sau Nhóm 3 (`3497934`) | Mức cải thiện / Mục tiêu |
|---|---:|---:|---|
| Kích thước payload mặc định | `1,105,417 B` (`1,079.51 KiB`) | **`192,604 B` (`188.09 KiB`)** | **Giảm 82.58%** (`< 300 KB` ✅) |
| Số `games` trong payload mặc định | `593` (`~912,866 B`) | `0` (`games_omitted: true`, `/api/games`) | Tách đúng phần `games` ✅ |
| Tương thích ngược `?include_games=1` | `1,105,417 B` (`593` game) | `1,105,469 B` (`593` game) | Bảo toàn đủ cho Admin/API ✅ |
| Thời gian gọi lần đầu (cold) | `1,334 ms` | `1,184 ms` | Nhanh hơn `-150 ms` |
| Thời gian gọi lặp lại (warm cache) | `149 ms` (chỉ khi khớp ETag) | **`115 ms` (warm1) / `143 ms` (warm2)** | `< 1,000 ms` + `X-Sync-Cache: HIT` ✅ |
| Header Cache biên | `max-age=0`, `CDN-Cache-Control: no-store` | `public, max-age=60, stale-while-revalidate=300` | Bật Edge SWR `60s / 300s` ✅ |

### 4.2. Nghiệm Thu `/api/health`, Rate Limit `429`, UI VI/EN & Dữ Liệu Thật

- **Health Check cả 2 miền & Worker:**
  - `GET https://universal-mall-shop.pages.dev/api/health` → **`200`** (`d1Ms=10`, `kvMs=7`, `build=3497934`).
  - `GET https://admin-universal-mall.pages.dev/api/health` → **`200`** (`d1Ms=10`, `kvMs=4`, `build=3497934`).
  - Cron Worker `/health` → **`200`**. Không lộ `databaseId` hay `accountId`.
- **Rate Limit `429` & Miễn trừ:**
  - Burst tuần tự vào `/api/sync?_rl_probe=...` → kích hoạt **`429`** (`attempts=66`, `limit=30`, `scope=ip`, `Retry-After=8`, `code=EDGE_RATE_LIMIT_EXCEEDED`).
  - Ngay sau khi bị chặn IP `429`, gọi `GET /api/health` → vẫn trả **`200`** (`HEALTH_EXEMPT_AFTER_BURST=PASS`).
  - *Cảnh báo sức khỏe liên tục (`>= 2` lần lỗi):* Đã kiểm chứng logic trong Suite `#69` (`test_sync_ratelimit_health.ts`) và deploy trên `d1-billing-guard-worker`; việc gửi tin Telegram live phụ thuộc chủ sở hữu điền `TELEGRAM_BOT_TOKEN` & `TELEGRAM_CHAT_ID` trên Cloudflare Worker (giống Nhóm 2).
- **Trình duyệt Chrome CDP `1366×768` Song Ngữ VI/EN:**
  - Storefront `/` (VI): `overflowPx=0`, `consoleErrors=0` (`STOREFRONT_CDP_VI=PASS`).
  - Storefront `/en/` (EN): `overflowPx=0`, `consoleErrors=0` (`STOREFRONT_CDP_EN=PASS`).
- **Gian hàng thật `Pine Game Store` (`sel_1796908804351_w5l85`):** Giữ nguyên `ACTIVE`, không bị chỉnh sửa hoặc thử nghiệm.

---

## 5. Commit & Lệnh Khôi Phục (Rollback)

- **Commit code & verification:** `3497934` (`perf(edge): trim public /api/sync payload with SWR cache, add Zero-D1 Edge rate limiter, and upgrade /api/health (Suite #69)`)
- **Lệnh hoàn tác nhanh nếu cần:**
  ```powershell
  git revert 3497934
  cmd /c npm run build
  node scripts/deploy-all.mjs --use-verified-dist dist
  node node_modules/wrangler/bin/wrangler.js deploy --config wrangler.d1-guard.toml
  ```
