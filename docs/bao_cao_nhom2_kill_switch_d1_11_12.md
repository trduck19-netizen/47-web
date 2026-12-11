# Báo Cáo Nhóm 2 — Kill Switch Chống Hóa Đơn D1 (`D1 Billing Guard Worker & KV Edge Gate`)

- **Ngày thực hiện:** `11/12/2026`
- **Commit code & kiểm thử:** [`46e370a`](https://github.com/synqpe-jpg/web-code-game/commit/46e370abd7380e5bbb1af3424cc05e29041430d0) (`46e370a`)
- **Cron Worker Cloudflare:** `d1-billing-guard-worker` (`https://d1-billing-guard-worker.synqpe.workers.dev`, lịch `*/15 * * * *`)
- **KV Namespace chuyên dụng:** `d1-billing-guard-kv` (`id=1c5de505482449d7b0ce2097d9e8028c`, binding `D1_GUARD_KV`)
- **Gian hàng thật giữ nguyên tuyệt đối:** `Pine Game Store` (`id=sel_1796908804351_w5l85`, `status=ACTIVE`)

---

## 1. Nguyên Nhân Gốc Rễ & Kiến Trúc Đã Triển Khai

1. **Rủi ro trước bản vá:** Tài khoản Cloudflare đang dùng gói Workers Paid với hạn mức chung `25 tỷ` rows read/tháng (không có trần tự ngắt từ Cloudflare). Toàn tài khoản đã phát sinh `238.835.187` rows read từ đầu kỳ `2026-12-01` (đo trực tiếp từ GraphQL Analytics lúc kiểm live). Cần một van ngắt tự động tại Edge trước khi chạm D1.
2. **Thiết kế Nhóm 2 (Zero-D1-Read tại Edge & Không tự khóa Admin):**
   - **KV chuyên dụng (`D1_GUARD_KV`):** Gắn đồng thời vào Worker Cron (`wrangler.d1-guard.toml`) và 2 Pages project (`universal-mall-shop`, `admin-universal-mall`) qua Cloudflare Pages API mà không làm rơi `DB` hay `SCAM_SYNC_QUEUE`. Lưu cờ ngắt `d1_kill_switch_v1`, cấu hình `d1_guard_config_v1`, và trạng thái chống lặp cảnh báo `d1_guard_alert_state_v1`.
   - **Worker Cron 15 phút (`workers/d1-billing-guard-worker.ts`):** Truy vấn `d1AnalyticsAdaptiveGroups` qua Cloudflare GraphQL API bằng Secret `CF_ANALYTICS_API_TOKEN` (từ `billing_cycle_day` 1–28, mặc định ngày `1`), so với `warn_rows_read` (`5.000.000.000`) và `trip_rows_read` (`20.000.000.000`). Vượt ngưỡng ngắt → bật `active=true`; usage tụt dưới ngưỡng → tự tắt `active=false`; lỗi GraphQL nhất thời trong chế độ `AUTO` giữ nguyên trạng thái trước đó (fail-safe).
   - **Cổng chặn trước D1 tại `functions/_worker.ts`:** Kiểm tra `readCachedKillSwitchState(env.D1_GUARD_KV)` trước `/manifest.json` và mọi route D1. Khi `active=true`, trả ngay **HTTP `503`** kèm `Retry-After: 900`, `X-D1-Kill-Switch: active` và thông báo bảo trì song ngữ Việt/Anh (`JSON` cho `/api/*`, `HTML` cho trang web) với **`0` truy vấn D1**.
   - **Danh sách miễn trừ bất biến (`isKillSwitchExemptRequest`):** Tuyệt đối không chặn `/api/health`, `/admin*`, `/vi/admin*`, `/en/admin*`, tên miền `admin-universal-mall.pages.dev`, `/api/admin/*`, `/api/auth/*`, `OPTIONS`, và tài nguyên tĩnh (`/assets/*`, JS/CSS/ảnh/font).
   - **Quản trị, RBAC Tier-0, Audit & Cảnh báo Telegram:** Mở rộng danh sách Tier-0 SSOT với quyền `D1_GUARD_MANAGE` (`25/25` scope khớp backend & UI), API `GET/PUT/POST /api/admin/d1-guard`, thẻ điều khiển `D1BillingGuardCard` trên `AutomationCenterModule` (chế độ `AUTO`/`FORCE_ON`/`FORCE_OFF`, ngưỡng cảnh báo/ngắt, nút `Kiểm tra ngay`, bảng nhật ký `table-fixed w-full` song ngữ `6` ngôn ngữ). Mỗi lần bật/tắt/cảnh báo đều ghi `security_logs` và gọi `sendD1GuardTelegramAlert`.

---

## 2. Danh Sách Tệp Đã Tạo / Sửa (`46e370a` + Bằng Chứng)

- **Worker & Cấu Hình Hạ Tầng:**
  - `wrangler.toml`, `wrangler.d1-guard.toml`, `workers/d1-billing-guard-worker.ts`
- **Backend Edge Gate, Service & Admin API:**
  - `functions/services/d1_billing_guard_service.ts`
  - `functions/api/admin/d1-guard.ts`
  - `functions/_worker.ts`
- **RBAC Tier-0 (`D1_GUARD_MANAGE`, Rule 8):**
  - `src/shared/tier0Scopes.ts`, `functions/services/mission_service.ts`, `src/admin/modules/ApiKeysModule.tsx`, `scripts/tests/test_admin_and_user_api_rbac.ts`
- **Giao Diện Quản Trị & Đa Ngôn Ngữ (`6` ngôn ngữ):**
  - `src/admin/modules/D1BillingGuardCard.tsx`, `src/admin/modules/AutomationCenterModule.tsx`, `scripts/check-hardcoded-i18n.cjs`
  - `src/locales/vi.json`, `src/locales/en.json`, `src/locales/zh.json`, `src/locales/lo.json`, `src/locales/th.json`, `src/locales/ru.json` (`5,607` leaf keys đối xứng 6/6)
- **Kiểm Thử & Bằng Chứng UTF-8 Trong Repo:**
  - `scripts/tests/test_d1_billing_kill_switch.ts` (Suite `#68`) & `package.json`
  - [`docs/release_verification_summary.json`](docs/release_verification_summary.json) & [`docs/release_metrics_46e370a.json`](docs/release_metrics_46e370a.json)
  - [`docs/tsc_ratchet_46e370a.log`](docs/tsc_ratchet_46e370a.log)
  - [`docs/deploy_all_46e370a.log`](docs/deploy_all_46e370a.log)
  - [`docs/verify_pages_release_46e370a.log`](docs/verify_pages_release_46e370a.log)
  - [`docs/live_security_probes_46e370a.log`](docs/live_security_probes_46e370a.log)
  - [`docs/nhom2_live_verify_11_12.log`](docs/nhom2_live_verify_11_12.log)
  - [`docs/log_hygiene_46e370a.log`](docs/log_hygiene_46e370a.log)

---

## 3. Kiểm Thử Đã Chạy

1. **Unit & Integration Test Suite `#68` (`test_d1_billing_kill_switch.ts`):** `5/5` kiểm tra tính chu kỳ billing, warn/trip/preserve-on-error/auto-recover qua mock GraphQL & mock Telegram, chặn `503` với `0` lần `DB.prepare`, miễn trừ `/api/health`/`/admin*`/Auth, RBAC Tier-0 `D1_GUARD_MANAGE`, và xác thực `CRON_SECRET` trên Worker.
2. **Kiểm tra RBAC Tier-0 & Parity:** `test_admin_and_user_api_rbac.ts` (`17/17`), `test_post_55979bb_full_closure.ts` (`10/10`), `check:i18n` (`85/85` file UI), `check:locale-parity` (`5,607` khóa × `6` ngôn ngữ).
3. **10 Cổng Clean-Worktree (`46e370a`):** Chạy đủ 10 cổng (`0` skipped), gồm cả toàn bộ `68` bộ test (`npm test`).
4. **Triển Khai & Nghiệm Thu Live:**
   - Triển khai `d1-billing-guard-worker` (`cron: */15 * * * *`, `GET /health` `200 OK`) và 2 Pages project (`universal-mall-shop` & `admin-universal-mall`).
   - Chạy `verify-pages-release.mjs 46e370a`, `run-live-security-probes.mjs 46e370a`, và kịch bản live `scratch/verify_nhom2_live.mjs` (hạ ngưỡng `1,000` -> `/run-now` -> `503` -> nâng lại `5B/20B` -> `/run-now` -> `200` -> kiểm `security_logs` + Chrome CDP `1366×768` `VI/EN`).

---

## 4. Kết Quả Thực Tế Đã Kiểm Chứng

- **10 Cổng Clean-Worktree & TSC Bánh Cóc (`docs/release_verification_summary.json`, `docs/release_metrics_46e370a.json`, `docs/tsc_ratchet_46e370a.log`):**
  - `DIRTY_FILES=0`, `10/10` cổng `PASS`.
  - `tscPass1=0`, `tscPass2=1,563 <= 1,563` (`checkedChangedTsFiles=21`, `perFileDiffZeroPassed=true`, `0` lỗi trên toàn bộ tệp mới).
  - `check:rule10=0`, `check:i18n=0` (`85/85`), `localeParity=5,607/5,607` (`6` ngôn ngữ).
  - `AdminApp-Dh65sO7W.js = 260,113 B (254.02 KiB < 600 KiB)`, `_worker.js = 8,300,876 B (7.92 MiB)`, `dist/ = 2,593 files (77,949,814 B / 74.34 MiB)`, `leanMatchesDeployExact=true`.
  - `npm test`: **`68/68` bộ PASS (`347 + 22 = 369` pass markers, `0` failed)**.
- **Triển Khai & Hậu Kiểm Phát Hành (`docs/deploy_all_46e370a.log`, `docs/verify_pages_release_46e370a.log`, `docs/live_security_probes_46e370a.log`):**
  - `universal-mall-shop` (`e23a7bbc.universal-mall-shop.pages.dev`, `128` uploaded) & `admin-universal-mall` (`c685457e.admin-universal-mall.pages.dev`, `128` uploaded), `DEPLOY_ALL_EXIT=0`.
  - `X-Build-Id=46e370a` cả 2 miền (`shop_d1_ms: 10–19 ms`, `admin_d1_ms: 6–7 ms`, `PRODUCTION_VERIFY_EXIT=0`).
  - Live HTTP Security Probes: **`PROBES_PASSED=8/8, PROBES_FAILED=0, LIVE_SECURITY_PROBES_EXIT=0`**.
- **Nghiệm Thu Live Đủ Kịch Bản & CDP Song Ngữ (`docs/nhom2_live_verify_11_12.log`):**
  - Đọc usage thật từ Cloudflare GraphQL Analytics: `rows_read=238,835,187` (chu kỳ từ `2026-12-01`).
  - Hạ ngưỡng xuống `1,000` + kích hoạt Worker: `TRIP_TEST=PASS transitioned=TRIPPED`.
  - Khi cờ BẬT: `GET /api/sync -> HTTP 503` (`D1_BILLING_KILL_SWITCH_ACTIVE`, `Retry-After: 900`), `GET / -> HTTP 503` HTML song ngữ (`X-D1-Kill-Switch: active`); trong lúc đó `GET /api/health -> 200`, `GET admin-universal-mall.pages.dev/admin -> 200`, `GET /api/admin/d1-guard -> 200`.
  - Khôi phục ngưỡng `5.000.000.000 / 20.000.000.000` + kích hoạt Worker: `RECOVERY_TEST=PASS transitioned=RECOVERED`, `GET /api/sync -> 200`, `GET / -> 200`.
  - Audit `security_logs`: đủ 2 chiều `D1_KILL_SWITCH_TRIPPED` & `D1_KILL_SWITCH_RECOVERED` (ghi nhận trung thực kết quả Telegram live trả `sent=false` do `TELEGRAM_BOT_TOKEN` & `TELEGRAM_CHAT_ID` chưa nạp secret lên Worker; luồng gửi Telegram thật đã kiểm qua mock ở Suite `#68`).
  - Chrome CDP `1366×768`: `UI_CDP_VI=PASS (overflowPx=0, badge="AN TOÀN", rows=8, consoleErrors=0)` & `UI_CDP_EN=PASS (overflowPx=0, badge="STANDBY OK", rows=8, consoleErrors=0)`.
  - `Pine Game Store` giữ nguyên `ACTIVE`, hệ thống khôi phục an toàn ở ngưỡng mặc định `5 tỷ / 20 tỷ` (`NHOM2_LIVE_VERIFY_EXIT=0`).
- **Vệ Sinh Log UTF-8 (`docs/log_hygiene_46e370a.log`):** `UTF8_LOG_GUARD_EXIT=0`.

---

## 5. Commit ID

- Commit mã nguồn, Worker, KV/UI/i18n & Suite `#68`: **`46e370a`** (`feat(guard): add D1 billing kill switch cron worker, KV 503 gate, Tier-0 scope and Admin controls (Suite #68)`).
- Commit hồ sơ nghiệm thu live & báo cáo Nhóm 2: tạo sau bước hoàn tất `docs/bao_cao_nhom2_kill_switch_d1_11_12.md` & `CHANGELOG.md` `#581`.

---

## 6. Lệnh Khôi Phục (`Rollback`) & Bàn Giao Secret

1. **Tắt khẩn cấp không cần deploy:** Vào Admin → *Trung tâm tự động hóa* → thẻ *Bảo vệ hạn mức D1* → chọn `FORCE_OFF` hoặc tắt công tắc `Bảo vệ tự động` → Lưu.
2. **Hoàn tác mã nguồn:**
   ```powershell
   git revert 46e370a
   ```
3. **Bàn giao Secret cho chủ sở hữu (tùy chọn):**
   - Nạp `TELEGRAM_BOT_TOKEN` và `TELEGRAM_ADMIN_CHAT_ID` vào Worker `d1-billing-guard-worker` qua `wrangler secret put ... --config wrangler.d1-guard.toml` để nhận tin Telegram live ngay khi vượt ngưỡng.
   - Đổi `CF_ANALYTICS_API_TOKEN` sang token có quyền tối thiểu `Account Analytics: Read`.
