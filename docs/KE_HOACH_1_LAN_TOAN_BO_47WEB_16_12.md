# KẾ HOẠCH TỔNG THỂ TRIỂN KHAI 1 LẦN TOÀN BỘ (`47-WEB` — `$0` STRICT, 3 WAVE NỐI TIẾP)

> **Ngày lập & duyệt triển khai:** `16/12/2026`  
> **Mốc nền trên `main`:** `HEAD 6782561` (`X-Build-Id: 2b967c6c`, `110/110` D1 migrations, `114/114` test suites).  
> **Nguyên tắc bất biến (`AGENTS.md` Rules 1–19):** Giữ tuyệt đối **`$0` (Rule 15 — KHÔNG bật Workers Paid/R2/Vectorize/AI/Queues trả phí)**, `0` gói `npm` mới, `ALL_SELLER_TABS.length === 17`, kiểm thử **3 lần** độc lập mỗi Wave trước khi hoàn thành, và commit nguyên tử từng Wave để `git revert` an toàn.

## 1. Lộ Trình 3 Wave Nguyên Tử Nối Tiếp
1. **Wave 1 (`0` migration, `Suite #115`):**
   - Chặng 9: Cứng hóa `scripts/verify-pages-release.mjs` (`ipv4first`, khớp `X-Build-Id` 7–8–40 ký tự, CDN propagation retry) & `.github/workflows/ci-deploy-pages.yml` (đủ cổng guardrails/i18n/parity/tsc, truyền `VITE_*`, lưu `prev_deployments`, gọi `verify-pages-release.mjs`, auto-rollback cả 2 site Pages kèm cảnh báo D1/Workers).
   - Giải tỏa đủ 5 trần sát ngưỡng: `src/App.tsx` (`<= 1,350`), `functions/_worker.ts` (`<= 3,200`), tách 11 namespace thuần Admin/Seller từ `src/locales/*.json` sang `src/locales/packs/{seller,admin-ops}-*.json` hạ `th-*.js <= 565 KiB` & `lo-*.js <= 540 KiB`, xoay vòng `CHANGELOG.md` & `KNOWN_ISSUES.md` (`<= 18/20`), đồng bộ `GEMINI.md §3` & `README.md`.
   - Giảm nợ TypeScript (`1,222 → < 900`, `perFileDiffZeroPassed = true`) & thay `.catch(() => null)` trên `functions/services/voucher_helper.ts` bằng `hasSqliteTableStrict()` fail-closed.
2. **Wave 2 (`0` migration, `Suite #116`):**
   - Chặng 10A sâu: Tách Strangler-Facade 3 siêu tệp (`functions/services/d1_service.ts <= 6,500`, `functions/api/sync.ts <= 3,800`, `src/admin/modules/CrawlerModule.tsx <= 3,800`) giữ nguyên 100% export; vá `.catch(() => null)` trên các nhánh tài chính cốt lõi; thống nhất quy ước Resource ID (`wrangler.toml` SSOT, `README.md` `0` raw ID).
   - Universal QR Pha 2 (`0` npm, `0` migration): `LOCAL_LAOQR` (`LAK` + `LA` EMVCo Tag 38), `AIRWALLEX` (OAuth2 + HMAC-SHA256 webhook), `ABA_PAYWAY` (HMAC-SHA512 KHQR + pushback), `SETU_UPI` (OAuth2 + HMAC-SHA256 webhook), SSRF allowlist + `d1_billing_guard_service.ts` + Seller UI & 6 gói `src/locales/packs/seller-*.json`.
3. **Wave 3 (`Migration 0111` Bộ 3 Đồng Bộ D1, `Suite #117`):**
   - Chặng 10B: **Auto-Shop chống spam đa lớp** (`auto_shop_guard_service.ts` + `auto_shop_onboarding_logs`) và **Bot Telegram săn nguồn hàng API → `/api/mcp/seller`** (`seller_sourcing_configs`, `seller_sourcing_candidates`, `seller_sourcing_bot_service.ts`) hỗ trợ **tùy chỉnh linh hoạt cả 2 chế độ**: `APPROVAL_REQUIRED` (duyệt 1 chạm qua Telegram — mặc định an toàn) ↔ `AUTO_PUBLISH` (tự đăng qua `seller_upsert_product` + `seller_sync_vault_codes` với trần `daily_publish_limit`, `min_margin_pct`, `max_unit_price_core` & nút khóa nóng Admin), kèm Rule 8 Auto-Register Scope `SELLER_SOURCING_BOT_MANAGE` và UI gọn trong tab Telegram Bot sẵn có (`ALL_SELLER_TABS.length === 17`).

## 2. Chặng 10C & Cấu Hình Ngoài VM (Chủ Dự Án Thực Hiện Sau Khi Push)
- Thêm 4 GitHub Secrets/Variables (`CLOUDFLARE_D1_API_TOKEN`, `CRON_SECRET`, `VITE_TURNSTILE_SITE_KEY`, `VITE_GOOGLE_CLIENT_ID`) để GitHub Actions tự động áp Migration `0111`, deploy & auto-rollback Pages, và kích hoạt `Daily Billing Sweep Cron`.
- Chặng 10C (`Workers Paid $5/tháng`, `R2`, `Vectorize`, `Workers AI`, `Queues` batch) giữ nguyên chờ xác nhận Billing theo **Rule 15**.
