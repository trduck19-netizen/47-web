# Báo Cáo Tổng Hợp Triển Khai 3 Wave `$0` (Chặng 9, Chặng 10A, Chặng 10B) — `47-web` (16/12/2026)

> **Phạm vi kiểm chứng**: Kiểm chứng cục bộ đầy đủ trên mã nguồn & C-engine `node:sqlite` đối chiếu `schema/d1_prod_schema.sql` (3 vòng kiểm thử độc lập cho mỗi Wave, tổng cộng `117/117` bộ kiểm thử tự động, 7 cổng guardrail, TypeScript Auto-Ratchet và `npm run build -- --require-clean`). Báo cáo này **không** ghi nhận kiểm chứng HTTP live trên Cloudflare vì môi trường VM hiện tại chỉ thao tác Git/build/test cục bộ; bước áp Migration `0111` và deploy 2 site Pages sẽ chạy tự động trên GitHub Actions sau khi cấu hình đủ 4 GitHub Secrets/Variables bên dưới.
>
> **Tuân thủ Rule 15 (`$0` tuyệt đối)**: Không kích hoạt gói trả phí Cloudflare (`Workers Paid`, `R2`, `Vectorize`, `Workers AI`, `Queues`); tệp `wrangler.toml` giữ nguyên trạng, không thêm gói `npm` mới, không lộ khóa bí mật (`check:rule10 = 0`).

---

## 1. Bảng So Sánh Trước → Sau Toàn Bộ Trần & Chỉ Số Hệ Thống

| Chỉ số / Ngưỡng bảo vệ | Trước (HEAD `95e7fe9c`) | Sau 3 Wave (HEAD `main`) | Trần mục tiêu | Trạng thái |
| :--- | ---: | ---: | ---: | :---: |
| `src/locales/th-*.js` (bundle gốc) | `648.49 KiB` | **`554.61 KiB`** (`-93.88 KiB`) | `< 650.00 KiB` | ĐẠT |
| `src/locales/lo-*.js` (bundle gốc) | `621.27 KiB` | **`533.01 KiB`** (`-88.26 KiB`) | `< 650.00 KiB` | ĐẠT |
| `src/App.tsx` (số dòng) | `1,495` dòng | **`1,305` dòng** (`-190`) | `<= 1,500` dòng | ĐẠT |
| `functions/_worker.ts` (số dòng) | `3,550` dòng | **`3,120` dòng** (`-430`) | `<= 3,600` dòng | ĐẠT |
| `functions/services/d1_service.ts` | `10,881` dòng | **`6,365` dòng** (`-4,516`) | `<= 6,500` dòng | ĐẠT |
| `functions/api/sync.ts` | `6,391` dòng | **`3,377` dòng** (`-3,014`) | `<= 3,800` dòng | ĐẠT |
| `src/admin/modules/CrawlerModule.tsx` | `5,870` dòng | **`3,718` dòng** (`-2,152`) | `<= 3,800` dòng | ĐẠT |
| Nợ TypeScript (`scripts/tsc-baseline.json`) | `1,222` lỗi | **`814` lỗi** (`-408` lỗi) | `< 820` lỗi & `0` lỗi tệp mới | ĐẠT |
| `AdminApp` chunk | `237.28 KiB` | **`237.43 KiB`** (dư `362.57 KiB`) | `< 600.00 KiB` | ĐẠT |
| `dist/_worker.js` | `7.25 MiB` | **`7.31 MiB`** | `<= 8.20 MiB` (trần cứng `10 MiB`) | ĐẠT |
| Thư mục `dist/` | `78.47 MB` | **`77.97 MB`** | `<= 85.00 MB` | ĐẠT |
| `CHANGELOG.md` / `KNOWN_ISSUES.md` | `20/20` & `20/20` | **`18/20` & `18/20`** (`140` dòng) | `<= 20` mục & `<= 350` dòng | ĐẠT |
| `AGENTS.md + GEMINI.md` | `12,869 B` | **`<= 13,200 B`** | `<= 22,000 B` | ĐẠT |
| Tổng Migration D1 (`schema/d1_prod_schema.sql`) | `110` (`0069..0110`) | **`111`** (`0069..0111`) | Bộ 3 đồng bộ D1 | ĐẠT |
| Tổng Automated Test Suites | `114` suites | **`117` suites** (`+3`: `#115`, `#116`, `#117`) | `100%` PASS | ĐẠT |
| Quyền Tier-0 & Tab Seller bất biến | `28` & `17` | **`28` & `17`** | Không lệch hợp đồng | ĐẠT |

---

## 2. Tóm Tắt Chi Tiết Từng Wave

### Wave 1 — Chặng 9 CI/CD Auto-Rollback, Giải Tỏa 5 Trần, TS `1,222 → 869` & Suite `#115` (`8bc20916`)
- **CI/CD & Auto-Rollback**: Cứng hóa `scripts/verify-pages-release.mjs` (`ipv4first`, so khớp `7/8/40`-char `X-Build-Id`, retry CDN propagation, phép thử `401 auth_me_unauth`) và `.github/workflows/ci-deploy-pages.yml` (6 cổng kiểm soát chất lượng, truyền `VITE_*`, chụp `prev_deployments`, tự động rollback 2 site Pages khi hậu kiểm thất bại kèm cảnh báo D1/Workers).
- **Giải tỏa 5 trần**: Rút gọn `functions/_worker.ts`, `src/App.tsx`, chuyển `11` namespace thuần Admin/Seller sang `src/locales/packs/{seller,admin-ops}-*.json` đủ 6 ngôn ngữ (giữ `5,760 >= 5,618` khóa gốc), xoay lịch sử `CHANGELOG.md`/`KNOWN_ISSUES.md` sang `docs/archive/`.
- **Fail-Closed & TS Ratchet**: Thêm `hasSqliteTableStrict()` trong `voucher_helper.ts`, siết nợ TS `1,222 → 869`, bổ sung **Suite `#115`**.
- **Kiểm thử 3 vòng**: `test:ch9-cicd-hardening` (`7/7` × 3), `npm run test:quiet` (`115/115` PASS), build clean-worktree `--require-clean` PASS.

### Wave 2 — Chặng 10A Tách 3 Siêu Tệp, Fail-Closed Tài Chính, Universal QR Pha 2, TS `869 → 814` & Suite `#116` (`a0c08a6d`)
- **Strangler-Facade 3 siêu tệp**: Tách `d1_service.ts` (`10,881 → 6,365`), `functions/api/sync.ts` (`6,391 → 3,377`), `src/admin/modules/CrawlerModule.tsx` (`5,870 → 3,718`, giữ đủ 4 bảng `table-fixed w-full` và `useModalEscape` cho mọi overlay).
- **Vá Fail-Closed tài chính**: `webhooks/sepay.ts` trả `503 SEPAY_CONFIG_READ_FAILED` khi D1 gặp lỗi IO; `casLockNextInStockCode` & `ensurePeerMarketSchemaReady` truyền tiếp lỗi D1 thay vì nuốt bằng `.catch(() => null)`.
- **Universal QR Pha 2 (`0` migration, `0` npm deps)**: Bổ sung `LAK` (22 tiền tệ FX), `LA: 'uqr_laoqr_lak'`, `LOCAL_LAOQR` (Tag 38 LAPNet AID `A0000005241010`, `53=418`, `58=LA`, CRC16), và 3 cổng Engine 2 có xác thực chữ ký webhook: `AIRWALLEX` (`x-signature` + cửa sổ `±300s`), `ABA_PAYWAY` (HMAC-SHA512 Base64), `SETU_UPI` (`x-setu-signature`).
- **Siết TS & Suite `#116`**: Hạ `tsc-baseline.json` xuống **`814`** (`-55` lỗi, `0` lỗi tệp mới), bổ sung **Suite `#116`**.
- **Kiểm thử 3 vòng**: `test:ch10a-refactor-qr-p2` (`7/7` × 3), `npm run test:quiet` (`116/116` PASS), build clean-worktree `--require-clean` PASS.

### Wave 3 — Chặng 10B Auto-Shop Anti-Spam, Bot Telegram API Sourcing → `/api/mcp/seller`, Migration `0111` & Suite `#117`
- **Migration `0111` Bộ 3 Đồng Bộ D1**: Tạo `functions/migrations/0111_ch10b_autoshop_and_sourcing_bot_v1.sql` (`seller_sourcing_configs`, `seller_sourcing_candidates`, `auto_shop_onboarding_logs`, 5 index tách riêng, 2 seed `system_settings`), đồng bộ `schema/d1_prod_schema.sql` và `scripts/verify-and-apply-d1-migrations.mjs`.
- **Auto-Shop Anti-Spam Guard**: `functions/services/auto_shop_guard_service.ts` + `functions/api/seller/index.ts` chặn slug bảo lưu/giả mạo (`400 RESERVED_SHOP_SLUG`), tài khoản tạm ngưng/khóa (`403 ACCOUNT_BLOCKED_FROM_SHOP`), giới hạn 24h IP (`<= 3`) & thiết bị (`<= 2`) (`429 SHOP_ONBOARDING_RATE_LIMIT`), đẩy tín hiệu rủi ro mềm sang `QUEUED_REVIEW` và ghi `auto_shop_onboarding_logs`.
- **Bot Telegram API Sourcing → `/api/mcp/seller` (2 chế độ tùy chỉnh)**:
  - Trích xuất `executeSellerMcpToolDirect()` từ `functions/routes/mcp_seller_routes.ts` làm cầu nối SSOT (`seller_upsert_product` + `seller_sync_vault_codes`).
  - `functions/services/seller_sourcing_bot_service.ts`: Chặn SSRF (`http://`, IP nội bộ/loopback/metadata, `redirect: 'manual'`), mã hóa AES-256-GCM khóa API nguồn, tính giá chống bán lỗ, hỗ trợ song song `APPROVAL_REQUIRED` (mặc định gửi Inline Keyboard `src_ok:`/`src_no:` cho chủ shop) và `AUTO_PUBLISH` (tự động đăng trong `daily_publish_limit`, phần vượt trần tự hạ về hàng chờ duyệt), khóa CAS chống duyệt trùng.
  - `functions/services/seller_telegram_bot_service.ts`: Lệnh chủ shop `/source_scan`, `/source_mode [approval|auto]` và callback `src_ok:<id>`/`src_no:<id>` (từ chối người ngoài với `sourcing_owner_only_denied`).
  - `functions/routes/sourcing_bot_routes.ts` (`+0` dòng `_worker.ts`): 5 endpoint Seller/Admin kiểm tra `MEMBER_SESSION`, chặn `wcg_sk_*` (`403 INTERACTIVE_SESSION_REQUIRED`), quản trị công tắc toàn sàn & `admin_locked` từng gian hàng.
- **Quyền Rule 8 & Giao diện 6 ngôn ngữ**: Đăng ký `SELLER_SOURCING_BOT_MANAGE` ở Tier-1 (`apiScopeTiers.ts`, `ApiKeysModule.tsx`, `mission_service.ts`, 6 gói `admin-growth-*.json`); bổ sung sub-tab `'sourcing'` (`SellerSourcingBotPanel.tsx`, `AdminSourcingBotsPanel.tsx`) chuẩn Rule 9 (`table-fixed w-full`, Light/Dark tường minh) & 18 tệp gói ngôn ngữ (`+0 B` trong `src/locales/*.json`).
- **Kiểm thử 3 vòng**:
  - Vòng 1: `npm run test:ch10b-autoshop-sourcing` (`6/6` × 3 lần), 6 bộ hồi quy liên quan (`#67`, `#57`, `seller-portal`, `#60`, `ch2-mcp`, `#40`), 5 cổng guardrail, `tsc:ratchet --verify-only` (`814 <= 814`, `perFileDiffZeroPassed = true`), `npm run build` PASS.
  - Vòng 2: `npm run test:quiet` → **`117/117` PASS (`failed = 0`, `elapsedMs = 335518`)**.
  - Vòng 3 (hậu commit clean-worktree): `npm run build -- --require-clean`, `test:ch10b-autoshop-sourcing`, `check:guardrails`, `check:rule10`, `tsc:ratchet --verify-only` PASS.

---

## 3. Hướng Dẫn Cấu Hình 4 GitHub Secrets/Variables Để Kích Hoạt Auto-Deploy & Auto-Rollback

Vào **GitHub Repository → Settings → Secrets and variables → Actions** và cấu hình bổ sung 4 mục sau (bên cạnh `CLOUDFLARE_API_TOKEN` & `CLOUDFLARE_ACCOUNT_ID` đã có):

1. **Repository Secret `CLOUDFLARE_D1_API_TOKEN`**: Cloudflare API Token có quyền `D1:Edit` để workflow tự chạy `npm run d1:migrate-verify:deploy` (áp Migration `0111` an toàn trước khi deploy Pages).
2. **Repository Secret `CRON_SECRET`**: Chuỗi bí mật khớp với Worker `CRON_SECRET` trên Cloudflare để các workflow định kỳ (`billing-sweep`, đối soát) xác thực thành công.
3. **Repository Variable `VITE_TURNSTILE_SITE_KEY`**: Site Key công khai của Cloudflare Turnstile (đưa vào lúc build Vite cho Storefront/Admin).
4. **Repository Variable `VITE_GOOGLE_CLIENT_ID`**: OAuth 2.0 Web Client ID công khai của Google Sign-In.

> **Lưu ý vận hành**: Giữ nguyên quy trình deploy cục bộ trong `AGENTS.md §6` cho tới khi lần chạy đầu tiên của `.github/workflows/ci-deploy-pages.yml` trên `main` cho kết quả xanh hoàn toàn sau khi bổ sung 4 mục trên.

---

## 4. Hạng Mục Bảo Lưu Theo Rule 15 (Chờ Xác Nhận Billing)

- **Chặng 10C (Hạ tầng trả phí Cloudflare — ước tính từ `$5`/tháng `Workers Paid`)**: Chưa bật `[[r2_buckets]]`, `[[vectorize]]`, `[ai]` (Workers AI), và chưa đẩy thêm paid Queues trong `wrangler.toml`. Toàn bộ mã nguồn 3 Wave trên đều vận hành 100% ở mức **`$0`** trên Cloudflare Free Tier.
