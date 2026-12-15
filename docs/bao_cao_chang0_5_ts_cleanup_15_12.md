# Báo Cáo Chặng 0.5 (`Mẫu 2`) — Dọn Sạch Nợ TypeScript Core/Routes/Seller/Disputes & Vá CRLF Clean-Worktree (`7358045f` → `a4dc3225` → `f0a35fa7`)

- **Ngày hoàn tất:** `15/12/2026` (`UTC: 2026-12-15T18:00:43Z`)
- **Commit mục tiêu / Live `X-Build-Id`:** `f0a35fa7` (`f0a35fa74058ce17d30303221d101a63f2ccd68d`)
- **Commit sửa TS & Ratchet baseline:** `a4dc3225` (`26` tệp `+93 / -133` dòng)
- **Commit vá CRLF `check:i18n` clean-worktree:** `f0a35fa7` (`2` tệp `+29 / -2` dòng)
- **Migration D1 mới:** `0` (`schema_migrations=92`, giữ nguyên `100%`) | **Gói npm mới:** `0`

---

## 1. Nguyên nhân gốc rễ & Hiện trạng trước khi sửa

1. **Khảo sát nợ TypeScript thực tế (`scripts/tsc-baseline.json` trước Chặng 0.5: `1,450` lỗi / `162` tệp):**
   - Kiểm tra trực tiếp trên cấu hình `tsconfig.json` cho thấy toàn bộ `7` tệp trong `functions/routes/*` và `9` tệp trong `functions/services/seller_*` đã ở mức **`0` lỗi TS**.
   - Nợ TS trong cụm mục tiêu thực chất tập trung ở `25` tệp thuộc `functions/**` với **`138` lỗi TS**:
     - `functions/_worker.ts`: `61` lời gọi `*.onRequestOptions()` không truyền `context` (`TS2554`), trong khi `3` handler `gameIconApi`, `uploadIconApi`, `ingestUpcomingGamesApi` khai báo `0` tham số.
     - `3` service lõi (`marketplace_service.ts`, `store_api_service.ts`, `giveaway_simulation_service.ts`): thiếu 2 cột có thật trên bảng `sellers` của `schema/d1_prod_schema.sql` (`available_balance_core`, `withdrawn_balance_core`), biến destructured/tham số dư thừa (`allowReadOnly`, `actor`), và import `@cloudflare/workers-types` không cần thiết.
     - `12` endpoint Seller/Orders: biến không dùng và **1 lỗi runtime thật** tại `functions/api/seller/codes/[id]/reveal.ts:70` truy cập `storeAuth.seller.member_id` (trường đúng theo `StoreAuth` / `SellerRecord` là `storeAuth.seller.owner_member_id`).
     - `9` endpoint Disputes/Ratings: import `PagesFunction` từ `@cloudflare/workers-types` che mất global `functions/env.d.ts`, thiếu `PublicSellerRatingRow` tại `stores/[slug]/ratings.ts`, và **4 lời gọi sai chữ ký `logAdminAudit`** tại `admin/seller-disputes/[id]/resolve.ts` (`3` điểm) + `admin/seller-ratings/[id]/moderate.ts` (`1` điểm) truyền `adminEmail` thay cho `actorEmail` và truyền `target_type` ngoài schema tùy chọn `details`.
2. **Sự cố clean-worktree trên Windows phát hiện trong lượt kiểm `task-2372`:**
   - Git trên Windows checkout worktree tách nhánh ở định dạng `CRLF`, trong khi `scripts/check-hardcoded-i18n.cjs` chỉ tách dòng theo `\n` dẫn đến `.replace(/\/\/.*$/, '')` cho ra số kết quả khác trên các dòng chứa URL `https://` (`3,293` trên CRLF so với `3,282` trên LF).

---

## 2. Các tệp & Hạng mục đã sửa

| Hạng mục / Commit | Phạm vi tệp đã sửa | Thay đổi cốt lõi (tuyệt đối không dùng `@ts-ignore` / `any`) |
| :--- | :--- | :--- |
| **`a4dc3225`** (`_worker.ts`) | `functions/_worker.ts` | Bổ sung `(context)` cho đúng `61` lời gọi `*.onRequestOptions(context)`; giữ nguyên `3` handler `0` tham số (`gameIconApi`, `uploadIconApi`, `ingestUpcomingGamesApi`). |
| **`a4dc3225`** (Services lõi) | `functions/services/marketplace_service.ts`, `store_api_service.ts`, `giveaway_simulation_service.ts` | Thêm `available_balance_core?: number; withdrawn_balance_core?: number;` vào `SellerRecord` (khớp `schema/d1_prod_schema.sql:1967`); chuẩn hóa `_actor = 'system'`; dọn `allowReadOnly` thừa; thay `.catch((e: unknown) => ...)` chuẩn `Error`. |
| **`a4dc3225`** (12 API Seller/Orders) | `seller/codes/[id]/reveal.ts`, `seller/codes/[id].ts`, `seller/finance/{index,withdraw,withdrawals}.ts`, `seller/orders/{index,[id]/resolve-report}.ts`, `seller/products/[id]/codes.ts`, `seller/subaccounts/{index,[id]}.ts`, `my-seller-orders.ts`, `orders/create.ts` | Sửa lỗi thật `storeAuth.seller.member_id` → `storeAuth.seller.owner_member_id` tại `reveal.ts:70`; gỡ import/biến không sử dụng (`verifyMemberAuth`, `SellerRecord`, `logAdminAudit`, `isProductExcludedFromFirstPurchase`, `memberEmail`). |
| **`a4dc3225`** (9 API Disputes/Ratings) | `seller-orders/[id]/{dispute,rate}.ts`, `seller/disputes/{index,[id]/respond}.ts`, `admin/seller-disputes/{index,[id]/resolve}.ts`, `admin/seller-ratings/{index,[id]/moderate}.ts`, `stores/[slug]/ratings.ts` | Gỡ import `@cloudflare/workers-types` (`PagesFunction`) che `functions/env.d.ts`; khai báo `PublicSellerRatingRow`; sửa `4` lời gọi `logAdminAudit` dùng đúng `actorEmail` và đưa `target_type` vào `details`. |
| **`a4dc3225`** (TSC Ratchet) | `scripts/tsc-baseline.json` | Kéo trần nợ TS toàn repo xuống một chiều **`1,450 → 1,312` (`-138` lỗi TS)**, số tệp còn nợ **`162 → 137`**; giữ nguyên `TSC_PASS2_BASELINE_CURRENT = 1601` trong `scripts/run-release-verification.mjs`. |
| **`f0a35fa7`** (CRLF Clean-Worktree) | `scripts/check-hardcoded-i18n.cjs`, `scripts/tests/test_ch0_harness_upgrades.ts` | Chuẩn hóa `.replace(/\r\n?/g, '\n')` trong `scanUiFile` & `scanStrictNoTernary`; thêm test hồi quy `LF === CRLF` trong Suite `#84`. |

---

## 3. Kiểm thử đã chạy (`f0a35fa7`)

1. **Kiểm tra TS Ratchet (`cmd /c node scripts/update-tsc-baseline.mjs --verify-only --write-log` — [`docs/tsc_ratchet_f0a35fa7.log`](docs/tsc_ratchet_f0a35fa7.log)):**
   - `PREV_MAX_TOTAL=1312`, `CURRENT_TOTAL=1312`, `DELTA_VS_PREV=0`, `CHECKED_CHANGED_TS_FILES=26`, `PER_FILE_DIFF_ZERO_PASSED=true`, `RATCHET_GATE_PASSED=true`, `TSC_RATCHET_EXIT=0`.
   - `0` lỗi TS tại `functions/routes/*`, `functions/services/seller_*`, và toàn bộ `26` tệp TS trong dải `7358045f..f0a35fa7`.
2. **Bộ kiểm thử mục tiêu & Toàn sàn:**
   - Trước commit CRLF, `6` bộ kiểm thử mục tiêu (`test:seller-portal` `48/48`, `test:modularization-readme` `4/4`, `test:admin-user-api-rbac` `18/18`, `test:trust` `65/65`, `test:wave1-business-logic` `13/13`, `test:wave3-business-logic` `7/7`) đều đạt `6/6 PASS`, và `npm run test:quiet` đạt `84/84` bộ (`0` thất bại).
   - Lưu ý sự cố Windows cục bộ ở lượt clean-worktree `task-2418`: tiến trình `workerd` trong `e2e_wrangler_messages.mjs` thoát với mã native `3221226505` (`0xC0000409`); chạy lại trực tiếp `npm run test:e2e-wrangler-messages` đạt `14/14 PASS`, và chạy lại toàn bộ clean-worktree ở `task-2505` đạt **`10/10` cổng PASS**.
3. **Chạy trọn vẹn 10 Cổng Clean-Worktree trên `f0a35fa7` (`node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json`):**

| Cổng / Hạng mục | Kết quả đo thực tế (`release_metrics_f0a35fa7.json`) | Tệp bằng chứng |
| :--- | :--- | :--- |
| Clean Worktree & Gates | `DIRTY_FILES=0`, `cleanWorktree=true`, **`10/10` PASS (`0` skipped)** | [`docs/release_verification_summary.json`](docs/release_verification_summary.json) |
| TypeScript Pass 1 (`functions`) | Exit **`0`** | [`docs/tsc_check_success.log`](docs/tsc_check_success.log) |
| TypeScript Pass 2 + Ratchet | **`1,312 <= 1,601`** (delta `-289`), `checkedChangedTsFiles=26`, `perFileDiffZeroPassed=true` | [`docs/tsc_ratchet_f0a35fa7.log`](docs/tsc_ratchet_f0a35fa7.log) |
| Quét bí mật Rule 10 | `TOTAL_VIOLATIONS=0`, `RULE10_EXIT=0` | [`docs/rule10_secrets_check.log`](docs/rule10_secrets_check.log) |
| Đa ngôn ngữ `check:i18n` | `IN_SCOPE 96/96` (`0` vi phạm), ratchet `3,282/3,282` (`191` tệp, `0` hồi quy) | [`docs/i18n_check.log`](docs/i18n_check.log) |
| Đối xứng Từ điển `localeParity` | **`6,470` khóa × `6` ngôn ngữ (`vi/en/zh/lo/th/ru`)**, thiếu `0` | [`docs/locale_parity_check.log`](docs/locale_parity_check.log) |
| Ngân sách Tinh gọn (`Lean`) | `AdminApp-B7k7L19g.js=263,293 B (257.12 KiB)`, margin `342.88 KiB`, `_worker.js=8,381,406 B (7.99 MiB)`, `dist=2,601 files (75.08 MiB)` | [`docs/lean_check.log`](docs/lean_check.log) |
| Toàn bộ Test Suite | **`84/84` bộ PASS (`479 ✅ + 22 ✓ = 501` pass markers, `0` thất bại)** | [`docs/test_suite_full.log`](docs/test_suite_full.log) |
| Cổng Visual Cart Risk / Integrity / UTF-8 | `cartRiskBrowser=PASS`, `reportIntegrity=PASS (92 reports, 29 probes, 15 reviews)`, `utf8LogGuard=PASS (279/279)` | [`docs/report_integrity_check.log`](docs/report_integrity_check.log) |
| Hygiene Log Phát Hành | `checked=285, failed=0, hygieneChecked=19` | [`docs/log_hygiene_f0a35fa7.log`](docs/log_hygiene_f0a35fa7.log) |

---

## 4. Kết quả thực tế & Đối soát Live (`f0a35fa7`)

1. **Triển khai Cloudflare Pages qua OAuth worktree sạch (`docs/deploy_all_f0a35fa7.log`):**
   - Lần chạy đầu gặp lỗi `cf_codes=7403` từ biến môi trường `CLOUDFLARE_API_TOKEN` theo đúng `KNOWN_ISSUES.md §D.3`; sau khi bỏ biến env cục bộ để dùng Wrangler OAuth (`d1 write` + `pages write`), `deploy:all` hoàn tất sạch:
     - `DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true` (`2,601/2,601` tệp, digest `62e76428ef5ade43ff7c67b938b1c5d7b8e294d51757e5bd13618f57e3198c6e`), `leanMatchesDeployExact=true`.
     - `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations=92`), `UTF8_LOG_GUARD_EXIT=0 (checked=281, failed=0)`.
     - **Shop:** `https://ce34f674.universal-mall-shop.pages.dev` (`DEPLOY_SHOP_UPLOADED=0`).
     - **Admin:** `https://7749b21f.admin-universal-mall.pages.dev` (`DEPLOY_ADMIN_UPLOADED=0`).
     - `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`.
2. **Kiểm chứng Live Endpoints sau Deploy (`X-Build-Id: f0a35fa7`):**
   - **Probes Bảo mật ([`docs/live_security_probes_f0a35fa7.log`](docs/live_security_probes_f0a35fa7.log)):** `SHOP_X_BUILD_ID=f0a35fa7`, `ADMIN_X_BUILD_ID=f0a35fa7`, **`PROBES_PASSED=8/8` (`PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`)**.
   - **Chính sách & Sitemap & Brand SSOT ([`docs/verify_policy_links_f0a35fa7.log`](docs/verify_policy_links_f0a35fa7.log)):** **`36/36` route HTTP 200** với `X-Build-Id=f0a35fa7`, `/sitemap.xml` HTTP 200 (`14/14` URL), `/api/brand` HTTP 200 (`moitStatus="NONE"`), Anti-Fake MOIT sạch (`0` badge giả).
   - **API Trực tiếp qua Node `fetch`:**
     - `GET /api/health` → `200`, `x-build-id: "f0a35fa7"`, `d1_ok: true` (`d1_ms: 22`), `kv_ok: true` (`kv_ms: 175`).
     - `GET /api/sync-lite` → `200` (`etag: W/"sync-lite-f0a35fa7-1797322241954_z4ov"`), gửi lại với `If-None-Match` → `304`, `x-build-id: "f0a35fa7"`.
     - `OPTIONS /api/homepage-sections` → `204`, `allow: "GET, POST, PUT, PATCH, DELETE, OPTIONS"`, `x-build-id: "f0a35fa7"`.

---

## 5. Mã Commit & Tệp Bằng Chứng Trong Repo

- **Commit dọn nợ TS & Ratchet baseline:** `a4dc3225`
- **Commit vá CRLF `check:i18n` & Deploy Live:** `f0a35fa7`
- **Các tệp bằng chứng trích xuất & log đính kèm:**
  - [`docs/release_metrics_f0a35fa7.json`](release_metrics_f0a35fa7.json)
  - [`docs/release_verification_summary.json`](release_verification_summary.json)
  - [`docs/tsc_ratchet_f0a35fa7.log`](tsc_ratchet_f0a35fa7.log)
  - [`docs/deploy_all_f0a35fa7.log`](deploy_all_f0a35fa7.log)
  - [`docs/live_security_probes_f0a35fa7.log`](live_security_probes_f0a35fa7.log)
  - [`docs/verify_policy_links_f0a35fa7.log`](verify_policy_links_f0a35fa7.log)
  - [`docs/log_hygiene_f0a35fa7.log`](log_hygiene_f0a35fa7.log)
  - [`docs/i18n_check.log`](i18n_check.log)
  - [`docs/rule10_secrets_check.log`](rule10_secrets_check.log)

---

## 6. Lệnh Khôi phục (`Rollback`)

- Hoàn tác an toàn cả 2 commit code/script bằng Git (tạo commit đảo ngược, không xóa lịch sử):
  ```bash
  git revert f0a35fa7 a4dc3225
  ```
- Sau khi revert và xác minh clean worktree 10 cổng, triển khai lại cả 2 dự án Pages qua `node scripts/deploy-all.mjs` (đảm bảo gỡ biến `CLOUDFLARE_API_TOKEN` khỏi shell cục bộ trên Windows nếu dùng OAuth).
